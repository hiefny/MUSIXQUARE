#!/usr/bin/env node

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEVELOPER_ROOMS_PREFIX, apiVersionHeader } from '../cloudflare/developer-api-catalog.ts';

const API_ORIGIN = 'https://api.musixquare.com';
// Cloudflare can report a 100% deployment before every custom-domain edge
// serves that version. Keep the exact version fence, but use the same bounded
// convergence window as the PRO Worker smoke instead of rolling back healthy
// code after only fifteen seconds.
export const DEVELOPER_API_READINESS_RETRY_DELAYS_MS = Object.freeze([
  0, 1_000, 2_000, 4_000, 8_000, 15_000, 20_000, 20_000, 20_000, 20_000, 20_000, 20_000,
]);
// The exact API version can become healthy before its Worker-to-Worker and
// Durable Object dependencies converge at the edge. The first read-only canary
// request spends this narrower window on those failures. During the V1 cutover
// the same window, shared by the whole run, also covers a later request that an
// edge still running the previous public Worker answered: that Worker rejects
// /rooms in its router, before authentication or any room call, so the request
// was never executed and is sent again unchanged. No other mutation is replayed.
export const DEVELOPER_API_CANARY_RETRY_DELAYS_MS = Object.freeze([
  0, 1_000, 2_000, 4_000, 8_000, 15_000, 20_000,
]);
const REQUEST_TIMEOUT_MS = 30_000;
const DEVELOPER_API_CANARY_CONVERGENCE_CODES = new Set([
  'API_NOT_CONFIGURED',
  'BACKEND_UNAVAILABLE',
]);
const DEVELOPER_API_REQUEST_ID_RE = /^req_[A-Za-z0-9_-]{22}$/;
const DEVELOPER_API_VERSION_HEADER = 'x-mxqr-developer-api-version';
const DEVELOPER_API_FACADE_VERSION_HEADER = 'x-mxqr-developer-api-facade-version';
const CANARY_INITIAL_REQUEST_TIMEOUT_MS = 10_000;

type JsonObject = Record<string, unknown>;
type Wait = (milliseconds: number) => Promise<void>;

interface QueueProjection extends JsonObject {
  view: 'queue';
  roomCode: string;
  playlistRevision: number;
  items: unknown[];
}

interface DeveloperApiHealth {
  service?: string;
  workerVersionId?: string;
}

export interface DeveloperApiReadiness {
  service?: string;
  expectedVersion: string | null;
  actualVersion: string | null;
}

interface DeveloperApiCanaryOptions {
  expectedWorkerVersion?: string;
  expectedFacadeVersion?: string;
  retryDelaysMs?: readonly number[];
  wait?: Wait;
}

interface DeveloperApiReadinessOptions {
  read?: () => Promise<DeveloperApiHealth>;
  retryDelaysMs?: readonly number[];
  wait?: Wait;
}

interface DeveloperApiSmokeOptions {
  env?: Readonly<Record<string, string | undefined>>;
  stdout?: { write(chunk: string): unknown };
}

function isJsonObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stringField(value: unknown, key: string): string | null {
  if (!isJsonObject(value)) return null;
  const field = value[key];
  return typeof field === 'string' ? field : null;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isJsonObject(value) && Object.values(value).every((item) => typeof item === 'string');
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

interface CanaryRetryWindow {
  /** Attempts the run has taken from the schedule, the first one included. */
  readonly attempts: number;
  /** Waits for the next delay. False once the bounded window is spent. */
  next(): Promise<boolean>;
}

// One bounded window for the whole canary run. Every tolerated retry, whatever
// its reason, takes the next delay, so the run cannot outlast the schedule.
function createCanaryRetryWindow(delaysMs: readonly number[], wait: Wait): CanaryRetryWindow {
  let attempts = 1;
  return {
    get attempts() {
      return attempts;
    },
    async next() {
      if (attempts >= delaysMs.length) return false;
      const waitMs = delaysMs[attempts];
      attempts += 1;
      if (waitMs !== undefined && waitMs > 0) await wait(waitMs);
      return true;
    },
  };
}

function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  return fetch(input, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

function idempotencyKey(operation: string): string {
  return `smoke.${operation}.${crypto.randomUUID()}`;
}

function authorizationHeaders(apiKey: string, extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('Accept', 'application/json');
  headers.set('Authorization', `Bearer ${apiKey}`);
  headers.set(apiVersionHeader.name, apiVersionHeader.value);
  return headers;
}

function assertControlVersion(response: Response): void {
  if (response.headers.get(apiVersionHeader.name) !== apiVersionHeader.value) {
    throw new Error(`Developer API expected ${apiVersionHeader.name}: ${apiVersionHeader.value}`);
  }
}

class PreviousWorkerStillServing extends Error {}

// Sends one canary request. An edge that still runs the previous public Worker
// never executed it, so the identical request, idempotency key included, goes
// out again while the shared window lasts. Every other answer is returned as is.
async function canaryFetch(
  path: string,
  init: RequestInit,
  retryWindow: CanaryRetryWindow,
): Promise<Response> {
  for (;;) {
    const response = await fetchWithTimeout(`${API_ORIGIN}${path}`, {
      cache: 'no-store',
      ...init,
    });
    if (response.status !== 404) return response;
    let payload: unknown;
    try {
      payload = await response.clone().json();
    } catch {
      return response;
    }
    if (!isPreviousWorkerNotFound(response.status, payload)) return response;
    if (!(await retryWindow.next())) {
      throw new PreviousWorkerStillServing(
        `Developer API ${path} still reached the previous public Worker after the shared window of ${retryWindow.attempts} attempts: HTTP 404 (NOT_FOUND)`,
      );
    }
  }
}

async function apiJson(
  path: string,
  apiKey: string,
  retryWindow: CanaryRetryWindow,
  init: RequestInit = {},
  expectedStatus = 200,
): Promise<{ response: Response; payload: unknown }> {
  const response = await canaryFetch(
    path,
    { ...init, headers: authorizationHeaders(apiKey, init.headers) },
    retryWindow,
  );
  const payload = await readJson(response, `Developer API ${path}`);
  if (response.status !== expectedStatus) {
    const error = isJsonObject(payload) && isJsonObject(payload.error) ? payload.error : null;
    const code = error && typeof error.code === 'string' ? error.code : '<missing>';
    throw new Error(`Developer API ${path} returned HTTP ${response.status} (${code})`);
  }
  const name = path.split('/commands/')[1];
  return {
    response,
    payload: unwrapControlResult(
      payload,
      name?.startsWith('cmd_') ? 'commands.get' : (name ?? 'queue.get'),
    ),
  };
}

function jsonWrite(method: string, apiKey: string, operation: string, body: unknown): RequestInit {
  return {
    method,
    headers: authorizationHeaders(apiKey, {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey(operation),
    }),
    body: JSON.stringify(body),
  };
}

function unwrapControlResult(value: unknown, command: string): unknown {
  if (
    !hasExactKeys(value, ['ok', 'command', 'data']) ||
    value.ok !== true ||
    value.command !== command ||
    !isJsonObject(value.data) ||
    'schemaVersion' in value.data ||
    (isJsonObject(value.data.asset) && 'version' in value.data.asset)
  )
    throw new Error('Invalid V2 response for ' + command);
  return value.data;
}

function smokeWav(): Uint8Array {
  // 46-byte PCM WAV: mono, 8 kHz, 16-bit, one silent sample.
  return Uint8Array.from([
    0x52, 0x49, 0x46, 0x46, 0x26, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20,
    0x10, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x40, 0x1f, 0x00, 0x00, 0x80, 0x3e, 0x00, 0x00,
    0x02, 0x00, 0x10, 0x00, 0x64, 0x61, 0x74, 0x61, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
}

function assertQueueProjection(payload: unknown, roomCode: string, label: string): QueueProjection {
  if (
    !isJsonObject(payload) ||
    payload.view !== 'queue' ||
    payload.roomCode !== roomCode ||
    typeof payload.playlistRevision !== 'number' ||
    !Number.isSafeInteger(payload.playlistRevision) ||
    !Array.isArray(payload.items)
  ) {
    throw new Error(`${label} returned an invalid queue projection`);
  }
  assertNoPrivateFields(payload, label);
  return {
    ...payload,
    view: 'queue',
    roomCode,
    playlistRevision: payload.playlistRevision,
    items: payload.items,
  };
}

function assertEffectsProjection(payload: unknown, roomCode: string, label: string): JsonObject {
  const inRange = (value: unknown, minimum: number, maximum: number): boolean =>
    typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum;
  const effects = isJsonObject(payload) && isJsonObject(payload.effects) ? payload.effects : null;
  const reverb = effects && isJsonObject(effects.reverb) ? effects.reverb : null;
  const equalizer = effects && isJsonObject(effects.equalizer) ? effects.equalizer : null;
  const virtualBass = effects && isJsonObject(effects.virtualBass) ? effects.virtualBass : null;
  const virtualSurround =
    effects && isJsonObject(effects.virtualSurround) ? effects.virtualSurround : null;
  const virtualTreble =
    effects && isJsonObject(effects.virtualTreble) ? effects.virtualTreble : null;
  if (
    !isJsonObject(payload) ||
    payload.view !== 'effects' ||
    payload.roomCode !== roomCode ||
    typeof payload.revision !== 'number' ||
    !Number.isSafeInteger(payload.revision) ||
    typeof payload.updatedAtMs !== 'number' ||
    !Number.isSafeInteger(payload.updatedAtMs) ||
    !inRange(reverb?.mixPercent, 0, 100) ||
    !inRange(reverb?.decaySeconds, 0.1, 10) ||
    !inRange(reverb?.preDelaySeconds, 0, 1) ||
    !inRange(reverb?.lowCutPercent, 0, 100) ||
    !inRange(reverb?.highCutPercent, 0, 100) ||
    !Array.isArray(equalizer?.bandsDb) ||
    equalizer.bandsDb.length !== 5 ||
    !equalizer.bandsDb.every((value: unknown) => inRange(value, -12, 12)) ||
    !inRange(virtualBass?.strengthPercent, 0, 100) ||
    !inRange(virtualSurround?.widthPercent, 0, 200) ||
    typeof virtualTreble?.enabled !== 'boolean'
  ) {
    throw new Error(`${label} returned an invalid effects projection`);
  }
  assertNoPrivateFields(payload, label);
  return payload;
}

function assertQueueModeProjection(payload: unknown, roomCode: string, label: string): JsonObject {
  if (
    !isJsonObject(payload) ||
    payload.view !== 'queue-mode' ||
    payload.roomCode !== roomCode ||
    typeof payload.revision !== 'number' ||
    !Number.isSafeInteger(payload.revision) ||
    typeof payload.playlistRevision !== 'number' ||
    !Number.isSafeInteger(payload.playlistRevision) ||
    typeof payload.updatedAtMs !== 'number' ||
    !Number.isSafeInteger(payload.updatedAtMs) ||
    typeof payload.repeatMode !== 'string' ||
    !['off', 'all', 'one'].includes(payload.repeatMode) ||
    typeof payload.shuffleEnabled !== 'boolean'
  ) {
    throw new Error(`${label} returned an invalid queue-mode projection`);
  }
  assertNoPrivateFields(payload, label);
  return payload;
}

async function deleteQueueItem(
  apiKey: string,
  roomCode: string,
  queueItemId: string,
  operation: string,
  retryWindow: CanaryRetryWindow,
): Promise<QueueProjection> {
  const { payload } = await apiJson(
    `${DEVELOPER_ROOMS_PREFIX}${roomCode}/commands/queue.remove`,
    apiKey,
    retryWindow,
    jsonWrite('POST', apiKey, operation, { queueItemId }),
  );
  return assertQueueProjection(payload, roomCode, `Developer API ${operation}`);
}

async function readHealth(): Promise<DeveloperApiHealth> {
  const response = await fetchWithTimeout(`${API_ORIGIN}/health`, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Developer API health HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('Developer API health returned invalid JSON');
  }
  if (
    !isJsonObject(payload) ||
    payload.ok !== true ||
    payload.service !== 'musixquare-developer-api' ||
    (payload.workerVersionId !== undefined && typeof payload.workerVersionId !== 'string')
  ) {
    throw new Error('Developer API health returned an invalid service envelope');
  }
  return {
    service: payload.service,
    ...(typeof payload.workerVersionId === 'string'
      ? { workerVersionId: payload.workerVersionId }
      : {}),
  };
}

async function readJson(response: Response, label: string): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} returned invalid JSON`);
  }
}

function hasExactKeys(value: unknown, keys: readonly string[]): value is JsonObject {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}

function isCanaryError(error: unknown): error is { code: string; retryable: boolean } {
  return (
    hasExactKeys(error, ['code', 'message', 'requestId', 'retryable']) &&
    typeof error.code === 'string' &&
    typeof error.message === 'string' &&
    typeof error.requestId === 'string' &&
    DEVELOPER_API_REQUEST_ID_RE.test(error.requestId) &&
    typeof error.retryable === 'boolean'
  );
}

// Before the V1 cutover the public Worker knew no /rooms route and answered
// with exactly this body from its router. A current NOT_FOUND includes ok:false
// and must fail immediately, even on read one.
function isPreviousWorkerNotFound(status: number, payload: unknown): boolean {
  return (
    status === 404 &&
    hasExactKeys(payload, ['error']) &&
    isCanaryError(payload.error) &&
    payload.error.code === 'NOT_FOUND' &&
    !payload.error.retryable
  );
}

function canaryConvergenceFailure(response: Response, payload: unknown): string {
  if (isPreviousWorkerNotFound(response.status, payload)) return 'HTTP 404 (NOT_FOUND)';
  if (response.status !== 503) return '';
  if (
    hasExactKeys(payload, ['ok', 'error']) &&
    payload.ok === false &&
    isCanaryError(payload.error) &&
    DEVELOPER_API_CANARY_CONVERGENCE_CODES.has(payload.error.code) &&
    payload.error.retryable === true
  ) {
    return `HTTP 503 (${payload.error.code})`;
  }
  if (
    hasExactKeys(payload, ['error', 'maintenance', 'revision', 'activatedAt', 'settlesAt']) &&
    payload.error === 'SERVICE_MAINTENANCE_STATUS_UNAVAILABLE' &&
    payload.maintenance === true &&
    typeof payload.revision === 'number' &&
    Number.isSafeInteger(payload.revision) &&
    payload.revision >= 0 &&
    (payload.activatedAt === null || Number.isSafeInteger(payload.activatedAt)) &&
    (payload.settlesAt === null || Number.isSafeInteger(payload.settlesAt))
  ) {
    return 'HTTP 503 (SERVICE_MAINTENANCE_STATUS_UNAVAILABLE)';
  }
  return '';
}

// A lost response can follow a durable write. Clean up once in either case,
// keeping the original failure visible even if the row was never committed.
async function withCanaryCleanup(
  run: () => Promise<void>,
  cleanup: () => Promise<unknown>,
): Promise<void> {
  try {
    await run();
  } catch (failure) {
    try {
      await cleanup();
    } catch (cleanupFailure) {
      const message = failure instanceof Error ? failure.message : 'Developer API canary failed';
      throw new AggregateError([failure, cleanupFailure], `${message} (cleanup also failed)`);
    }
    throw failure;
  }
  await cleanup();
}

function assertNoPrivateFields(value: unknown, label: string): void {
  const forbidden = new Set([
    'assetId',
    'objectKey',
    'stagingObjectKey',
    'source',
    'mime',
    'participants',
    'participantId',
    'displayName',
    'ownerMemberId',
    'sessionHash',
  ]);
  const visit = (candidate: unknown): void => {
    if (!candidate || typeof candidate !== 'object') return;
    for (const [key, child] of Object.entries(candidate)) {
      if (forbidden.has(key)) throw new Error(`${label} exposed private field ${key}`);
      visit(child);
    }
  };
  visit(value);
}

export async function assertDeveloperApiOff(): Promise<void> {
  const response = await fetchWithTimeout(`${API_ORIGIN}${DEVELOPER_ROOMS_PREFIX}000000`, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  const payload = await readJson(response, 'Developer API closed-mode probe');
  const error = isJsonObject(payload) && isJsonObject(payload.error) ? payload.error : null;
  if (response.status !== 503 || error?.code !== 'API_DISABLED') {
    throw new Error(`Developer API was expected to be off, received HTTP ${response.status}`);
  }
  if (response.headers.has('access-control-allow-origin')) {
    throw new Error('Developer API closed-mode probe unexpectedly enabled CORS');
  }
}

export async function assertDeveloperApiCanary(
  apiKey: string,
  roomCode = '000001',
  {
    expectedWorkerVersion = '',
    expectedFacadeVersion = '',
    retryDelaysMs = DEVELOPER_API_CANARY_RETRY_DELAYS_MS,
    wait = delay,
  }: DeveloperApiCanaryOptions = {},
): Promise<void> {
  if (!/^mxqr_live_[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/.test(apiKey)) {
    throw new Error('MXQR_DEVELOPER_API_SMOKE_KEY has an invalid format');
  }
  const headers = authorizationHeaders(apiKey);
  const retryWindow = createCanaryRetryWindow(retryDelaysMs, wait);
  const initialDelayMs = retryDelaysMs[0];
  if (initialDelayMs !== undefined && initialDelayMs > 0) await wait(initialDelayMs);
  let roomEtag = '';
  let room: JsonObject | null = null;
  let playback: JsonObject | null = null;
  let queue: QueueProjection | null = null;
  let effects: JsonObject | null = null;
  let queueMode: JsonObject | null = null;
  let effectsEtag = '';
  for (const [suffix, command] of Object.entries({
    '': 'room.get',
    '/playback': 'playback.get',
    '/queue': 'queue.get',
    '/effects': 'audio.getEffects',
    '/queue-mode': 'queue.getMode',
  })) {
    let response = null;
    let payload = null;
    let lastRetryableFailure = '';
    let converged = false;
    // Only the first read loops here, on convergence failures. A later read is
    // sent once; canaryFetch alone resends it past an edge on the previous Worker.
    for (let attempt = true; attempt; attempt = !suffix && (await retryWindow.next())) {
      try {
        response = suffix
          ? await canaryFetch(
              `${DEVELOPER_ROOMS_PREFIX}${roomCode}${suffix}`,
              { headers },
              retryWindow,
            )
          : await fetchWithTimeout(`${API_ORIGIN}${DEVELOPER_ROOMS_PREFIX}${roomCode}`, {
              cache: 'no-store',
              headers,
              signal: AbortSignal.timeout(CANARY_INITIAL_REQUEST_TIMEOUT_MS),
            });
      } catch (error) {
        if (!suffix) {
          lastRetryableFailure = `request failed (${error instanceof Error ? error.name : 'unknown error'})`;
          continue;
        }
        if (error instanceof PreviousWorkerStillServing) throw error;
        throw new Error(
          `Developer API ${suffix || '/room'} smoke request failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      payload = await readJson(response, `Developer API ${suffix || '/room'} smoke`);
      if (response.status === 200) {
        if (!suffix) {
          const actualWorkerVersion =
            response.headers.get(DEVELOPER_API_VERSION_HEADER)?.trim() || '';
          const actualFacadeVersion =
            response.headers.get(DEVELOPER_API_FACADE_VERSION_HEADER)?.trim() || '';
          if (
            (expectedWorkerVersion && actualWorkerVersion !== expectedWorkerVersion) ||
            (expectedFacadeVersion && actualFacadeVersion !== expectedFacadeVersion)
          ) {
            lastRetryableFailure =
              `data-plane version mismatch (worker ${actualWorkerVersion || '<missing>'}, ` +
              `facade ${actualFacadeVersion || '<missing>'})`;
            continue;
          }
        }
        converged = true;
        break;
      }
      const convergenceFailure = !suffix ? canaryConvergenceFailure(response, payload) : '';
      if (convergenceFailure) {
        lastRetryableFailure = convergenceFailure;
        continue;
      }
      const payloadError = isJsonObject(payload) ? payload.error : undefined;
      const code =
        typeof payloadError === 'string'
          ? payloadError
          : isJsonObject(payloadError) && typeof payloadError.code === 'string'
            ? payloadError.code
            : '<missing>';
      throw new Error(
        `Developer API ${suffix || '/room'} smoke returned HTTP ${response.status} (${code})`,
      );
    }
    if (!converged || response?.status !== 200 || !payload) {
      throw new Error(
        `Developer API /room smoke remained unavailable after ${retryWindow.attempts} attempts: ${lastRetryableFailure || '<unknown>'}`,
      );
    }
    assertControlVersion(response);
    payload = unwrapControlResult(payload, command);
    assertNoPrivateFields(payload, `Developer API ${suffix || '/room'} smoke`);
    if (!isJsonObject(payload) || payload.roomCode !== roomCode) {
      throw new Error('Developer API returned the wrong room');
    }
    if (!suffix) {
      roomEtag = response.headers.get('etag') || '';
      room = payload;
    } else if (suffix === '/playback') {
      playback = payload;
    } else if (suffix === '/queue') {
      queue = assertQueueProjection(payload, roomCode, 'Developer API queue smoke');
    } else if (suffix === '/effects') {
      effects = assertEffectsProjection(payload, roomCode, 'Developer API effects smoke');
      effectsEtag = response.headers.get('etag') || '';
    } else {
      queueMode = assertQueueModeProjection(payload, roomCode, 'Developer API queue-mode smoke');
    }
  }
  if (!roomEtag) throw new Error('Developer API room response omitted ETag');
  if (!effects || !effectsEtag) throw new Error('Developer API effects response omitted ETag');
  if (!queueMode) throw new Error('Developer API queue-mode response was not observed');
  const notModified = await canaryFetch(
    `${DEVELOPER_ROOMS_PREFIX}${roomCode}`,
    { headers: authorizationHeaders(apiKey, { 'If-None-Match': roomEtag }) },
    retryWindow,
  );
  if (notModified.status !== 304 || notModified.body !== null) {
    throw new Error(`Developer API ETag smoke returned HTTP ${notModified.status}`);
  }
  assertControlVersion(notModified);
  const browserOrigin = await canaryFetch(
    `${DEVELOPER_ROOMS_PREFIX}${roomCode}`,
    { headers: authorizationHeaders(apiKey, { Origin: 'https://example.invalid' }) },
    retryWindow,
  );
  if (browserOrigin.status !== 403 || browserOrigin.headers.has('access-control-allow-origin')) {
    throw new Error('Developer API browser-origin boundary smoke failed');
  }
  const otherRoom = roomCode === '000000' ? '000001' : '000000';
  // An edge on the previous Worker also answers 404 here. canaryFetch resends past
  // it, so this status is the current Worker's room binding.
  const mismatch = await canaryFetch(
    `${DEVELOPER_ROOMS_PREFIX}${otherRoom}`,
    { headers },
    retryWindow,
  );
  if (mismatch.status !== 404) throw new Error('Developer API room binding smoke failed');

  const playbackCommand =
    room?.controlAvailable === true && playback?.state === 'playing'
      ? { type: 'play' }
      : room?.controlAvailable === true && playback?.state === 'paused'
        ? { type: 'pause' }
        : null;
  if (playbackCommand) {
    const { payload: command } = await apiJson(
      `${DEVELOPER_ROOMS_PREFIX}${roomCode}/commands/playback.${playbackCommand.type}`,
      apiKey,
      retryWindow,
      jsonWrite('POST', apiKey, 'playback-same-state', {}),
      202,
    );
    if (
      !isJsonObject(command) ||
      typeof command.commandId !== 'string' ||
      !/^cmd_[A-Za-z0-9_-]{22}$/.test(command.commandId)
    ) {
      throw new Error('Developer API command smoke returned an invalid command id');
    }
    await apiJson(
      `${DEVELOPER_ROOMS_PREFIX}${roomCode}/commands/${encodeURIComponent(command.commandId)}`,
      apiKey,
      retryWindow,
    );
  }

  if (!queue) throw new Error('Developer API queue response was not observed');
  const beforeYouTubeIds = new Set<string | null>(
    queue.items.map((item) => stringField(item, 'queueItemId')),
  );
  const youtubeSmokeName = `MUSIXQUARE API smoke ${crypto.randomUUID()}`;
  const ownYouTubeItemId = (projection: QueueProjection): string | null => {
    const matches = projection.items.filter(
      (item) =>
        isJsonObject(item) &&
        item.kind === 'youtube' &&
        item.name === youtubeSmokeName &&
        item.addedBy === 'current_api_key' &&
        typeof item.queueItemId === 'string' &&
        !beforeYouTubeIds.has(item.queueItemId),
    );
    if (matches.length > 1) {
      throw new Error('Developer API YouTube smoke cleanup identity is ambiguous');
    }
    return stringField(matches[0], 'queueItemId');
  };
  let youtubeQueueItemId: string | null = null;
  await withCanaryCleanup(
    async () => {
      const { payload: addedPayload } = await apiJson(
        `${DEVELOPER_ROOMS_PREFIX}${roomCode}/commands/queue.add`,
        apiKey,
        retryWindow,
        jsonWrite('POST', apiKey, 'youtube-add', {
          videoId: 'dQw4w9WgXcQ',
          name: youtubeSmokeName,
          title: 'MUSIXQUARE API smoke',
        }),
        201,
      );
      const added = assertQueueProjection(addedPayload, roomCode, 'Developer API YouTube add');
      youtubeQueueItemId = ownYouTubeItemId(added);
      if (!youtubeQueueItemId) {
        throw new Error('Developer API YouTube add did not create exactly one queue item');
      }
      const { payload: reorderedPayload } = await apiJson(
        `${DEVELOPER_ROOMS_PREFIX}${roomCode}/commands/queue.reorder`,
        apiKey,
        retryWindow,
        jsonWrite('POST', apiKey, 'queue-order', {
          basePlaylistRevision: added.playlistRevision,
          queueItemIds: added.items.map((item) => stringField(item, 'queueItemId')),
        }),
      );
      assertQueueProjection(reorderedPayload, roomCode, 'Developer API queue reorder');
    },
    async () => {
      if (!youtubeQueueItemId) {
        // The add may already be durable when its response is lost. Recover only
        // this invocation's item through a read; never replay the mutation or
        // infer ownership from every item added since the initial snapshot.
        const { payload } = await apiJson(
          `${DEVELOPER_ROOMS_PREFIX}${roomCode}/queue`,
          apiKey,
          retryWindow,
        );
        youtubeQueueItemId = ownYouTubeItemId(
          assertQueueProjection(payload, roomCode, 'Developer API YouTube cleanup lookup'),
        );
      }
      if (youtubeQueueItemId) {
        await deleteQueueItem(apiKey, roomCode, youtubeQueueItemId, 'youtube-cleanup', retryWindow);
      }
    },
  );

  const wav = smokeWav();
  const { payload: reservation } = await apiJson(
    `${DEVELOPER_ROOMS_PREFIX}${roomCode}/commands/media.beginUpload`,
    apiKey,
    retryWindow,
    jsonWrite('POST', apiKey, 'media-reserve', {
      name: 'musixquare-api-smoke.wav',
      byteLength: wav.byteLength,
      mime: 'audio/wav',
      title: 'MUSIXQUARE API smoke',
    }),
    201,
  );
  const reservationUpload =
    isJsonObject(reservation) && isJsonObject(reservation.upload) ? reservation.upload : null;
  if (
    !isJsonObject(reservation) ||
    reservation.roomCode !== roomCode ||
    typeof reservation.assetId !== 'string' ||
    !/^asset_[A-Za-z0-9_-]{24,64}$/.test(reservation.assetId) ||
    typeof reservation.queueItemId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      reservation.queueItemId,
    ) ||
    reservation.byteLength !== wav.byteLength ||
    typeof reservation.uploadExpiresAtMs !== 'number' ||
    !Number.isSafeInteger(reservation.uploadExpiresAtMs) ||
    typeof reservation.completionExpiresAtMs !== 'number' ||
    !Number.isSafeInteger(reservation.completionExpiresAtMs) ||
    reservation.completionExpiresAtMs < reservation.uploadExpiresAtMs ||
    reservationUpload?.method !== 'PUT' ||
    typeof reservationUpload.url !== 'string' ||
    !isStringRecord(reservationUpload.headers)
  ) {
    throw new Error('Developer API media reservation returned an invalid envelope');
  }
  // The reservation fixes both identities before completion begins. Treat its
  // queueItemId as the cleanup authority rather than waiting for the completion
  // response: the Worker may commit the append even when that response times
  // out or is damaged in transit.
  const { queueItemId: uploadedQueueItemId, assetId } = reservation;
  const uploadUrl = new URL(reservationUpload.url);
  if (uploadUrl.protocol !== 'https:') {
    throw new Error('Developer API media reservation returned an unsafe upload URL');
  }
  const uploadResponse = await fetchWithTimeout(uploadUrl, {
    method: 'PUT',
    headers: reservationUpload.headers,
    body: Buffer.from(wav),
  });
  if (!uploadResponse.ok) {
    throw new Error(`Developer API direct media upload returned HTTP ${uploadResponse.status}`);
  }
  await withCanaryCleanup(
    async () => {
      const { payload: completed } = await apiJson(
        `${DEVELOPER_ROOMS_PREFIX}${roomCode}/commands/media.completeUpload`,
        apiKey,
        retryWindow,
        jsonWrite('POST', apiKey, 'media-complete', { assetId }),
        201,
      );
      const completedAsset =
        isJsonObject(completed) && isJsonObject(completed.asset) ? completed.asset : null;
      const completedQueueItem =
        isJsonObject(completed) && isJsonObject(completed.queueItem) ? completed.queueItem : null;
      if (
        !isJsonObject(completed) ||
        completed.roomCode !== roomCode ||
        completedAsset?.assetId !== assetId ||
        completedAsset.kind !== 'pro-r2' ||
        completedAsset.byteLength !== wav.byteLength ||
        completedAsset.mime !== 'audio/wav' ||
        completedQueueItem?.kind !== 'audio' ||
        typeof completedQueueItem.queueItemId !== 'string' ||
        completedQueueItem.queueItemId !== uploadedQueueItemId ||
        typeof completed.playlistRevision !== 'number' ||
        !Number.isSafeInteger(completed.playlistRevision)
      ) {
        throw new Error('Developer API media completion returned an invalid envelope');
      }
    },
    () => deleteQueueItem(apiKey, roomCode, uploadedQueueItemId, 'media-cleanup', retryWindow),
  );
}

export async function waitForDeveloperApiReady(
  expectedVersion: string,
  {
    read = readHealth,
    retryDelaysMs = DEVELOPER_API_READINESS_RETRY_DELAYS_MS,
    wait = delay,
  }: DeveloperApiReadinessOptions = {},
): Promise<DeveloperApiReadiness> {
  let lastVersion = '';
  let lastError = null;
  for (const waitMs of retryDelaysMs) {
    if (waitMs > 0) await wait(waitMs);
    try {
      const health = await read();
      lastError = null;
      lastVersion = typeof health.workerVersionId === 'string' ? health.workerVersionId.trim() : '';
      if (!expectedVersion || lastVersion === expectedVersion) {
        return {
          ...(health.service === undefined ? {} : { service: health.service }),
          expectedVersion: expectedVersion || null,
          actualVersion: lastVersion || null,
        };
      }
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) {
    throw new Error(
      `Developer API health remained unavailable: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
  }
  throw new Error(
    `Developer API Worker version mismatch: expected ${expectedVersion}, received ${lastVersion || '<missing>'}`,
  );
}

export async function runDeveloperApiSmoke({
  env = process.env,
  stdout = process.stdout,
}: DeveloperApiSmokeOptions = {}): Promise<void> {
  const expectedVersion = env.MXQR_EXPECTED_DEVELOPER_API_VERSION?.trim() || '';
  const smokeKey = env.MXQR_DEVELOPER_API_SMOKE_KEY?.trim() || '';
  const expectedFacadeVersion = env.MXQR_EXPECTED_DEVELOPER_API_FACADE_VERSION?.trim() || '';
  if (smokeKey && (!expectedVersion || !expectedFacadeVersion)) {
    throw new Error('Developer API canary smoke requires exact public and facade Worker versions');
  }
  const readiness = await waitForDeveloperApiReady(expectedVersion);
  if (smokeKey) {
    await assertDeveloperApiCanary(
      smokeKey,
      env.MXQR_DEVELOPER_API_SMOKE_ROOM?.trim() || '000001',
      {
        expectedWorkerVersion: expectedVersion,
        expectedFacadeVersion,
      },
    );
  } else {
    await assertDeveloperApiOff();
  }
  stdout.write(
    `${JSON.stringify({ ok: true, mode: smokeKey ? 'canary' : 'off', ...readiness })}\n`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await runDeveloperApiSmoke();
}
