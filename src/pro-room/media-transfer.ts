import { PRO_ROOM_MEDIA_MAX_DURATION_SECONDS } from '../../cloudflare/pro-room-session-contract.ts';
import type {
  CompleteProRoomMediaInput,
  CreateProRoomMediaReservationInput,
  DeleteProRoomMediaInput,
  ProRoomMediaDownload,
  ProRoomMediaReservation,
} from './api.ts';
import { parseProRoomMediaTransferUrl } from './api.ts';
import {
  effectiveMime,
  isProRoomUploadSizeAllowed,
  MIME_RE,
  OPAQUE_ID_RE,
  sameR2Source,
  SHA256_RE,
} from './asset-rules.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  type ProRoomQuotaSnapshot,
  type ProRoomR2Source,
} from './contracts.ts';
import { createProRoomIdempotencyKey } from './idempotency.ts';
import { ProRoomAssetCache } from './media-cache.ts';
import { probeProRoomUploadDuration } from './upload-duration.ts';
import {
  cancelResponseBody,
  createIdleWatchdog,
  createLinkedAbortScope,
  raceWithAbortSignal,
} from '../core/request-lifetime.ts';

export type ProRoomMediaProgress = (fraction: number) => void;

interface ProRoomMediaApi {
  readonly endpoint?: string;
  createMediaReservation(
    input: CreateProRoomMediaReservationInput,
    signal?: AbortSignal,
  ): Promise<ProRoomMediaReservation>;
  completeMedia(
    input: CompleteProRoomMediaInput,
    signal?: AbortSignal,
  ): Promise<{ asset: ProRoomR2Source; quota: ProRoomQuotaSnapshot }>;
  getMediaDownload(
    code: string,
    assetId: string,
    signal?: AbortSignal,
  ): Promise<ProRoomMediaDownload>;
  deleteMedia(
    input: DeleteProRoomMediaInput,
    signal?: AbortSignal,
  ): Promise<{ assetId: string; quota: ProRoomQuotaSnapshot }>;
}

export type { ProRoomMediaApi as ProRoomMediaApiForTests };

export interface UploadProRoomMediaInput {
  code: string;
  file: File;
  sha256?: string;
  onProgress?: ProRoomMediaProgress;
  signal?: AbortSignal;
  retryState?: ProRoomMediaUploadRetryState;
}

/** Owned by one queued file until that task is committed, dismissed or retired. */
export interface ProRoomMediaUploadRetryState {
  completion?: {
    readonly file: File;
    readonly sha256: string | undefined;
    readonly input: CompleteProRoomMediaInput;
    readonly expectedSource: ProRoomR2Source;
    result?: ProRoomMediaUploadResult;
  };
  /** The failed attempt's reservation or asset, until the room confirms its release. */
  unreleasedAssetId?: string;
}

interface DownloadProRoomMediaInput {
  code: string;
  name: string;
  source: ProRoomR2Source;
  onProgress?: ProRoomMediaProgress;
  signal?: AbortSignal;
  /** Encoded bytes still owned by active playback but no longer bounded by this LRU. */
  retainedEncodedBytes?: number;
}

export interface ProRoomMediaUploadResult {
  asset: ProRoomR2Source;
  quota: ProRoomQuotaSnapshot;
}

interface DeleteTransferredProRoomMediaInput {
  code: string;
  assetId: string;
  signal?: AbortSignal;
}

class ProRoomMediaTransferError extends Error {
  readonly code: string;

  constructor(code: string, options?: ErrorOptions) {
    super(code, options);
    this.name = 'ProRoomMediaTransferError';
    this.code = code;
  }
}

type XhrFactory = () => XMLHttpRequest;
type IdempotencyKeyFactory = () => string;
type DurationProbe = (file: Blob, signal?: AbortSignal) => Promise<number | null>;
// A transfer may take arbitrarily long while bytes keep moving. Only a fully
// idle connection is abandoned; there is deliberately no total-size deadline.
const PRO_ROOM_MEDIA_IDLE_TIMEOUT_MS = 60_000;

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_ABORTED');
}

function cancelReaderBestEffort<T>(reader: ReadableStreamDefaultReader<T>, reason?: unknown): void {
  try {
    void Promise.resolve(reader.cancel(reason)).catch(() => undefined);
  } catch {
    // Cleanup must not replace the transfer's authoritative error code.
  }
}

function readWithAbort<T>(
  reader: ReadableStreamDefaultReader<T>,
  signal?: AbortSignal,
): Promise<ReadableStreamReadResult<T>> {
  if (!signal) return reader.read();
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      signal.removeEventListener('abort', onAbort);
      reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    reader.read().then(
      (result) => {
        signal.removeEventListener('abort', onAbort);
        resolve(result);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function reportProgress(callback: ProRoomMediaProgress | undefined, fraction: number): void {
  try {
    callback?.(Math.max(0, Math.min(1, fraction)));
  } catch {
    // Progress is an observer; it must never decide transfer integrity.
  }
}

function createProgressReporter(callback?: ProRoomMediaProgress): ProRoomMediaProgress {
  let previousPercent = -1;
  return (fraction): void => {
    const normalized = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
    const percent = normalized >= 1 ? 100 : Math.floor(normalized * 100);
    if (percent === previousPercent) return;
    previousPercent = percent;
    reportProgress(callback, percent / 100);
  };
}

function validateSource(source: ProRoomR2Source): void {
  if (
    source.kind !== 'pro-r2' ||
    !OPAQUE_ID_RE.test(source.assetId) ||
    !Number.isSafeInteger(source.byteLength) ||
    source.byteLength <= 0 ||
    source.byteLength > PRO_ROOM_MAX_ASSET_BYTES ||
    !Number.isSafeInteger(source.version) ||
    source.version <= 0 ||
    !MIME_RE.test(source.mime) ||
    (source.sha256 !== undefined && !SHA256_RE.test(source.sha256))
  ) {
    throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_INVALID_SOURCE');
  }
}

function validateReservation(reservation: ProRoomMediaReservation, expectedBytes: number): void {
  if (
    !OPAQUE_ID_RE.test(reservation.assetId) ||
    !Number.isSafeInteger(reservation.version) ||
    reservation.version <= 0 ||
    reservation.byteLength !== expectedBytes ||
    reservation.upload.method !== 'PUT'
  ) {
    throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_RESERVATION_MISMATCH');
  }
}

function assertMediaTransferUrl(rawUrl: string, endpoint?: string): URL {
  const parsed = parseProRoomMediaTransferUrl(rawUrl, endpoint);
  if (!parsed) throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_URL_INVALID');
  return new URL(parsed);
}

function sameUrl(left: string, right: string): boolean {
  try {
    return new URL(left).toString() === new URL(right).toString();
  } catch {
    return false;
  }
}

function directPut(
  reservation: ProRoomMediaReservation,
  file: File,
  xhrFactory: XhrFactory,
  endpoint?: string,
  onProgress?: ProRoomMediaProgress,
  signal?: AbortSignal,
): Promise<void> {
  const requestUrl = assertMediaTransferUrl(reservation.upload.url, endpoint).toString();
  return new Promise((resolve, reject) => {
    let settled = false;
    let lastLoaded = 0;
    let xhr: XMLHttpRequest;
    let idleExpired = false;
    let idleWatchdog: ReturnType<typeof createIdleWatchdog> | null = null;

    const settle = (error?: ProRoomMediaTransferError): void => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', handleAbort);
      idleWatchdog?.cleanup();
      if (error) reject(error);
      else resolve();
    };
    const handleAbort = (): void => {
      try {
        xhr.abort();
      } catch {
        // The abort outcome below remains authoritative.
      }
      settle(
        new ProRoomMediaTransferError(
          idleExpired ? 'PRO_ROOM_MEDIA_UPLOAD_NETWORK' : 'PRO_ROOM_MEDIA_ABORTED',
        ),
      );
    };

    try {
      xhr = xhrFactory();
      xhr.open('PUT', requestUrl, true);
      xhr.withCredentials = false;
      for (const [name, value] of Object.entries(reservation.upload.headers)) {
        xhr.setRequestHeader(name, value);
      }
    } catch (error) {
      settle(new ProRoomMediaTransferError('PRO_ROOM_MEDIA_UPLOAD_NETWORK', { cause: error }));
      return;
    }

    if (signal?.aborted) {
      handleAbort();
      return;
    }
    signal?.addEventListener('abort', handleAbort, { once: true });
    idleWatchdog = createIdleWatchdog(() => {
      idleExpired = true;
      try {
        xhr.abort();
      } catch {
        // settle() below owns the observable outcome.
      }
      settle(new ProRoomMediaTransferError('PRO_ROOM_MEDIA_UPLOAD_NETWORK'));
    }, PRO_ROOM_MEDIA_IDLE_TIMEOUT_MS);

    xhr.upload.onprogress = (event): void => {
      if (settled) return;
      if (
        event.loaded < lastLoaded ||
        event.loaded > file.size ||
        (event.lengthComputable && event.total !== file.size)
      ) {
        const error = new ProRoomMediaTransferError('PRO_ROOM_MEDIA_UPLOAD_SIZE_MISMATCH');
        settle(error);
        try {
          xhr.abort();
        } catch {
          // Ignore; the settled integrity error is authoritative.
        }
        return;
      }
      // Browsers and intermediaries may emit duplicate/zero-progress events.
      // Only real byte progress may renew the idle lease; otherwise a stalled
      // upload could remain pending forever while producing empty callbacks.
      if (event.loaded > lastLoaded) {
        lastLoaded = event.loaded;
        idleWatchdog?.touch();
        reportProgress(onProgress, event.loaded / file.size);
      }
    };
    xhr.onload = (): void => {
      if (settled) return;
      if (xhr.status < 200 || xhr.status >= 300) {
        settle(new ProRoomMediaTransferError(`PRO_ROOM_MEDIA_UPLOAD_HTTP_${xhr.status}`));
        return;
      }
      if (!xhr.responseURL || !sameUrl(xhr.responseURL, requestUrl)) {
        settle(new ProRoomMediaTransferError('PRO_ROOM_MEDIA_UPLOAD_REDIRECTED'));
        return;
      }
      settle();
    };
    xhr.onerror = (): void =>
      settle(new ProRoomMediaTransferError('PRO_ROOM_MEDIA_UPLOAD_NETWORK'));
    xhr.onabort = (): void =>
      settle(
        new ProRoomMediaTransferError(
          signal?.aborted ? 'PRO_ROOM_MEDIA_ABORTED' : 'PRO_ROOM_MEDIA_UPLOAD_NETWORK',
        ),
      );

    try {
      xhr.send(file);
    } catch (error) {
      settle(
        new ProRoomMediaTransferError(
          signal?.aborted ? 'PRO_ROOM_MEDIA_ABORTED' : 'PRO_ROOM_MEDIA_UPLOAD_NETWORK',
          { cause: error },
        ),
      );
    }
  });
}

function parseExpectedContentLength(response: Response, expectedBytes: number): void {
  const rawLength = response.headers.get('content-length');
  if (rawLength === null || !/^\d+$/.test(rawLength)) {
    throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_LENGTH_MISSING');
  }
  const length = Number(rawLength);
  if (
    !Number.isSafeInteger(length) ||
    length !== expectedBytes ||
    length > PRO_ROOM_MAX_ASSET_BYTES
  ) {
    throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_SIZE_MISMATCH');
  }
  const contentEncoding = response.headers.get('content-encoding');
  if (contentEncoding !== null && contentEncoding.trim().toLowerCase() !== 'identity') {
    throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_ENCODING_UNSUPPORTED');
  }
  if (response.headers.has('content-range')) {
    throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_RANGE_UNEXPECTED');
  }
}

/**
 * Network reads can be tiny, and a Blob for each would slow the download. They
 * are gathered into pieces of this size, so that page memory holds one piece
 * and not a second copy of the whole file.
 */
const DOWNLOAD_PIECE_BYTES = 4 * 1024 * 1024;

async function readExactBody(
  response: Response,
  expectedBytes: number,
  onProgress?: ProRoomMediaProgress,
  signal?: AbortSignal,
  onProgressBytes?: () => void,
): Promise<Blob[]> {
  if (!response.body) {
    throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_BODY_MISSING');
  }
  const reader = response.body.getReader();
  const pieces: Blob[] = [];
  const piece = new Uint8Array(new ArrayBuffer(Math.min(DOWNLOAD_PIECE_BYTES, expectedBytes)));
  let pieceBytes = 0;
  let offset = 0;
  try {
    while (true) {
      throwIfAborted(signal);
      const { done, value } = await readWithAbort(reader, signal);
      if (done) break;
      // A zero-length chunk is legal but is not network progress. In
      // particular it must not keep an otherwise stalled response alive.
      if (!value || value.byteLength === 0) continue;
      if (
        offset + value.byteLength > expectedBytes ||
        offset + value.byteLength > PRO_ROOM_MAX_ASSET_BYTES
      ) {
        cancelReaderBestEffort(reader, 'PRO_ROOM_MEDIA_DOWNLOAD_SIZE_MISMATCH');
        throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_SIZE_MISMATCH');
      }
      for (let taken = 0; taken < value.byteLength;) {
        const part = value.subarray(taken, taken + piece.byteLength - pieceBytes);
        piece.set(part, pieceBytes);
        taken += part.byteLength;
        pieceBytes += part.byteLength;
        if (pieceBytes < piece.byteLength) continue;
        // The Blob takes its own copy, so the buffer is free for the next piece.
        pieces.push(new Blob([piece]));
        pieceBytes = 0;
      }
      offset += value.byteLength;
      onProgressBytes?.();
      reportProgress(onProgress, offset / expectedBytes);
    }
  } catch (error) {
    if (signal?.aborted) {
      cancelReaderBestEffort(reader, signal.reason);
      throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_ABORTED', { cause: error });
    }
    if (error instanceof ProRoomMediaTransferError) throw error;
    throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_NETWORK', { cause: error });
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // An implementation may retain a pending read while cancellation is
      // propagating. The abort still owns this transfer's observable lifetime.
    }
  }

  throwIfAborted(signal);
  if (offset !== expectedBytes) {
    throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_SIZE_MISMATCH');
  }
  if (pieceBytes > 0) pieces.push(new Blob([piece.subarray(0, pieceBytes)]));
  return pieces;
}

export class ProRoomMediaTransfer {
  readonly #api: ProRoomMediaApi;
  readonly #cache: ProRoomAssetCache;
  readonly #fetch: typeof fetch;
  readonly #xhrFactory: XhrFactory;
  readonly #createIdempotencyKey: IdempotencyKeyFactory;
  readonly #probeDuration: DurationProbe;

  constructor(options: {
    api: ProRoomMediaApi;
    cache?: ProRoomAssetCache;
    fetch?: typeof fetch;
    xhrFactory?: XhrFactory;
    createIdempotencyKey?: IdempotencyKeyFactory;
    probeDuration?: DurationProbe;
  }) {
    this.#api = options.api;
    this.#cache = options.cache ?? new ProRoomAssetCache();
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.#xhrFactory = options.xhrFactory ?? (() => new XMLHttpRequest());
    this.#createIdempotencyKey = options.createIdempotencyKey ?? createProRoomIdempotencyKey;
    this.#probeDuration = options.probeDuration ?? probeProRoomUploadDuration;
  }

  get cache(): ProRoomAssetCache {
    return this.#cache;
  }

  async upload(input: UploadProRoomMediaInput): Promise<ProRoomMediaUploadResult> {
    throwIfAborted(input.signal);
    const report = createProgressReporter(input.onProgress);
    if (!isProRoomUploadSizeAllowed(input.file.size)) {
      throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_UPLOAD_SIZE_INVALID');
    }

    const retryState = input.retryState ?? {};
    if (retryState.completion) {
      const checkpoint = retryState.completion;
      if (
        checkpoint.file !== input.file ||
        checkpoint.input.code !== input.code ||
        checkpoint.sha256 !== input.sha256
      ) {
        throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_UPLOAD_RETRY_MISMATCH');
      }
      report(1);
      return this.#completeUpload(checkpoint, input.signal);
    }

    if (retryState.unreleasedAssetId !== undefined) {
      // The release usually fails with the upload it follows (no network, a
      // lapsed presence). The file must not count twice against the quota.
      await this.#releaseReservation(
        input.code,
        retryState.unreleasedAssetId,
        retryState,
        input.signal,
      );
      throwIfAborted(input.signal);
    }

    const mime = effectiveMime(input.file.name, input.file.type);
    const reservation = await this.#api.createMediaReservation(
      {
        code: input.code,
        byteLength: input.file.size,
        name: input.file.name,
        mime,
        ...(input.sha256 === undefined ? {} : { sha256: input.sha256 }),
        idempotencyKey: this.#createIdempotencyKey(),
      },
      input.signal,
    );
    validateReservation(reservation, input.file.size);

    const metadataScope = createLinkedAbortScope(input.signal, 5000);
    const metadataResult: { settled: boolean; value: number | null } = {
      settled: false,
      value: null,
    };
    // Metadata work overlaps the upload and never owns its success. Even an
    // unsupported file or a stuck metadata reader must still complete its PUT.
    const metadata = Promise.resolve()
      .then(() => this.#probeDuration(input.file, metadataScope.signal))
      .catch(() => null)
      .then((value) => {
        metadataResult.settled = true;
        metadataResult.value = value;
        return value;
      });
    let durationSeconds: number | null;
    try {
      throwIfAborted(input.signal);
      await directPut(
        reservation,
        input.file,
        this.#xhrFactory,
        this.#api.endpoint,
        report,
        input.signal,
      );
      // A tiny file can finish before its metadata. Give it a short tail, not
      // the full probe budget, then leave unknown duration to server/READY.
      const tailScope = createLinkedAbortScope(metadataScope.signal, 250);
      try {
        durationSeconds = metadataResult.settled
          ? metadataResult.value
          : await raceWithAbortSignal(metadata, tailScope.signal).catch(() => null);
      } finally {
        tailScope.cleanup();
      }
    } catch (error) {
      // A failed PUT cannot have a trusted completed asset. Ask the server to
      // release the reservation, without delaying the caller's cancellation.
      this.#releaseReservation(input.code, reservation.assetId, retryState).catch(() => undefined);
      throw error;
    } finally {
      metadataScope.abort();
      metadataScope.cleanup();
    }

    const checkpoint: NonNullable<ProRoomMediaUploadRetryState['completion']> = {
      file: input.file,
      sha256: input.sha256,
      input: {
        code: input.code,
        assetId: reservation.assetId,
        idempotencyKey: this.#createIdempotencyKey(),
        ...(typeof durationSeconds === 'number' &&
        Number.isFinite(durationSeconds) &&
        durationSeconds > 0 &&
        durationSeconds <= PRO_ROOM_MEDIA_MAX_DURATION_SECONDS
          ? { durationSeconds }
          : {}),
      },
      expectedSource: {
        kind: 'pro-r2',
        assetId: reservation.assetId,
        version: reservation.version,
        byteLength: input.file.size,
        mime,
        ...(input.sha256 === undefined ? {} : { sha256: input.sha256 }),
      },
    };
    retryState.completion = checkpoint;
    report(1);
    return this.#completeUpload(checkpoint, input.signal);
  }

  async #releaseReservation(
    code: string,
    assetId: string,
    retryState: ProRoomMediaUploadRetryState,
    signal?: AbortSignal,
  ): Promise<void> {
    retryState.unreleasedAssetId = assetId;
    try {
      const input = { code, assetId, idempotencyKey: this.#createIdempotencyKey() };
      await (signal ? this.#api.deleteMedia(input, signal) : this.#api.deleteMedia(input));
    } catch (error) {
      const failure = error as { code?: unknown } | null;
      if (failure?.code !== 'ASSET_NOT_FOUND') return;
    }
    if (retryState.unreleasedAssetId === assetId) delete retryState.unreleasedAssetId;
  }

  async #completeUpload(
    checkpoint: NonNullable<ProRoomMediaUploadRetryState['completion']>,
    signal?: AbortSignal,
  ): Promise<ProRoomMediaUploadResult> {
    throwIfAborted(signal);
    if (checkpoint.result) return checkpoint.result;
    // Keep this exact body/key after an ambiguous response. Retrying a new PUT
    // would duplicate bytes, while deleting could destroy a committed asset.
    const completed = await this.#api.completeMedia(checkpoint.input, signal);
    throwIfAborted(signal);
    if (!sameR2Source(completed.asset, checkpoint.expectedSource)) {
      throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_COMPLETE_MISMATCH');
    }
    checkpoint.result = completed;
    if (checkpoint.file.size <= this.#cache.maxTotalBytes) {
      this.#cache.putUploadedOriginal(completed.asset, checkpoint.file);
    }
    return completed;
  }

  async download(input: DownloadProRoomMediaInput): Promise<File> {
    validateSource(input.source);
    throwIfAborted(input.signal);
    const report = createProgressReporter(input.onProgress);
    const cached = this.#cache.get(input.source, input.name);
    if (cached) {
      report(1);
      return cached;
    }

    const descriptor = await this.#api.getMediaDownload(
      input.code,
      input.source.assetId,
      input.signal,
    );
    if (!sameR2Source(descriptor.asset, input.source)) {
      throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_ASSET_MISMATCH');
    }
    const url = assertMediaTransferUrl(descriptor.url, this.#api.endpoint).toString();

    const transferScope = createLinkedAbortScope(input.signal, 0);
    let idleExpired = false;
    const idleWatchdog = createIdleWatchdog(() => {
      idleExpired = true;
      transferScope.abort(new Error('PRO_ROOM_MEDIA_DOWNLOAD_IDLE_TIMEOUT'));
    }, PRO_ROOM_MEDIA_IDLE_TIMEOUT_MS);
    try {
      const requestInit: RequestInit = {
        method: 'GET',
        headers: { Accept: 'application/octet-stream' },
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        mode: 'cors',
        signal: transferScope.signal,
      };
      const response = await raceWithAbortSignal(
        this.#fetch(url, requestInit),
        transferScope.signal,
        cancelResponseBody,
      );
      idleWatchdog.touch();
      if (response.redirected || (response.url !== '' && !sameUrl(response.url, url))) {
        await cancelResponseBody(response);
        throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_REDIRECTED');
      }
      if (!response.ok || response.status !== 200) {
        await cancelResponseBody(response);
        throw new ProRoomMediaTransferError(`PRO_ROOM_MEDIA_DOWNLOAD_HTTP_${response.status}`);
      }
      try {
        parseExpectedContentLength(response, input.source.byteLength);
        // Pre-evict after validating the response and before allocating body
        // bytes. Cancel the unread body if retained encoded RAM blocks admission.
        this.#cache.prepareForIncoming(input.source.byteLength, input.retainedEncodedBytes ?? 0);
      } catch (error) {
        await cancelResponseBody(response);
        throw error;
      }
      const pieces = await readExactBody(
        response,
        input.source.byteLength,
        report,
        transferScope.signal,
        () => idleWatchdog.touch(),
      );
      const file = new File(pieces, input.name, {
        type: effectiveMime(input.name, input.source.mime),
      });
      if (file.size <= this.#cache.maxTotalBytes) this.#cache.put(input.source, file);
      report(1);
      return file;
    } catch (error) {
      if (error instanceof ProRoomMediaTransferError) {
        if (idleExpired && error.code === 'PRO_ROOM_MEDIA_ABORTED') {
          throw new ProRoomMediaTransferError('PRO_ROOM_MEDIA_DOWNLOAD_NETWORK', { cause: error });
        }
        throw error;
      }
      throw new ProRoomMediaTransferError(
        input.signal?.aborted ? 'PRO_ROOM_MEDIA_ABORTED' : 'PRO_ROOM_MEDIA_DOWNLOAD_NETWORK',
        { cause: error },
      );
    } finally {
      idleWatchdog.cleanup();
      transferScope.cleanup();
    }
  }

  /**
   * Delete a completed or staged object through the authenticated room API.
   * The server refuses assets still referenced by the canonical playlist, so
   * this is also safe after an ambiguous snapshot response.
   */
  async deleteAsset(
    input: DeleteTransferredProRoomMediaInput,
  ): Promise<{ assetId: string; quota: ProRoomQuotaSnapshot }> {
    throwIfAborted(input.signal);
    const result = await this.#api.deleteMedia(
      {
        code: input.code,
        assetId: input.assetId,
        idempotencyKey: this.#createIdempotencyKey(),
      },
      input.signal,
    );
    this.#cache.deleteAsset(result.assetId);
    return result;
  }
}
