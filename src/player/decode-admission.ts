/**
 * RAM accounting for Web Audio file decoding.
 *
 * The metadata-only HTMLAudioElement below is never played or connected to
 * the graph. Its duration estimates also let the hybrid file player choose
 * bounded PCM decoding before a high-memory track is expanded in full.
 * Both playback engines use the same AudioContext sample clock. No media
 * bytes are persisted to OPFS or IndexedDB.
 *
 * Nothing here refuses a file or waits for memory. The browser's own
 * allocation and decode failures decide what a device can play, so a careful
 * estimate never turns away a file that would have played. The ledger names
 * the decodes, transfers and received files that still hold memory; a received
 * file's entry also says that the stored-file registry owns its Blob.
 */

import { probeAudioChannelCount } from './audio-header.ts';
import { log } from '../core/log.ts';

const PCM_BYTES_PER_SAMPLE = Float32Array.BYTES_PER_ELEMENT;
const EXPECTED_SAMPLE_RATE = 48_000;
const EXPECTED_CHANNELS = 2;
const UNKNOWN_CHANNELS = 32;
const DURATION_ESTIMATE_HEADROOM = 1.25;
const UNKNOWN_DURATION_EXPANSION = 64;
const ENCODED_PEAK_COPIES = 2;
const ENCODED_RECEIVE_PEAK_COPIES = 2;
// Whole-object upload/download can overlap the source/response bytes with one
// browser-owned request or File backing, so reserve two representations.
const REMOTE_TRANSPORT_PEAK_COPIES = 2;
const METADATA_TIMEOUT_MS = 2_000;

export type DecodeMemoryTier = 'ios' | 'constrained' | 'standard' | 'high-memory';

interface DecodeRuntimeProfile {
  readonly userAgent?: string;
  readonly deviceMemoryGiB?: number;
  readonly platform?: string;
  readonly maxTouchPoints?: number;
}

type NavigatorWithDeviceMemory = Navigator & { deviceMemory?: number };

function readRuntimeProfile(): DecodeRuntimeProfile {
  if (typeof navigator === 'undefined') return {};
  const runtimeNavigator = navigator as NavigatorWithDeviceMemory;
  return {
    userAgent: runtimeNavigator.userAgent,
    deviceMemoryGiB: runtimeNavigator.deviceMemory,
    platform: runtimeNavigator.platform,
    maxTouchPoints: runtimeNavigator.maxTouchPoints,
  };
}

function resolveDecodeMemoryTier(): DecodeMemoryTier {
  const profile = readRuntimeProfile();
  const userAgent = profile.userAgent ?? '';
  const desktopUaIpad =
    /MacIntel/i.test(profile.platform ?? '') && (profile.maxTouchPoints ?? 0) > 1;
  const ios = /iPad|iPhone|iPod/i.test(userAgent) || desktopUaIpad;
  const mobile = ios || /Android|Mobile/i.test(userAgent);
  const deviceMemory = profile.deviceMemoryGiB;
  const constrainedMemory =
    typeof deviceMemory === 'number' && Number.isFinite(deviceMemory) && deviceMemory <= 4;
  const highMemoryDesktop =
    !mobile &&
    typeof deviceMemory === 'number' &&
    Number.isFinite(deviceMemory) &&
    deviceMemory >= 8;

  if (ios) return 'ios';
  if (mobile || constrainedMemory) return 'constrained';
  return highMemoryDesktop ? 'high-memory' : 'standard';
}

export function estimateDecodedPcmBytes(
  durationSeconds: number,
  outputSampleRate = EXPECTED_SAMPLE_RATE,
  channelCount = EXPECTED_CHANNELS,
): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  const safeSampleRate =
    Number.isFinite(outputSampleRate) && outputSampleRate > 0
      ? outputSampleRate
      : EXPECTED_SAMPLE_RATE;
  const safeChannels =
    Number.isFinite(channelCount) && channelCount > 0 ? Math.ceil(channelCount) : UNKNOWN_CHANNELS;
  return Math.ceil(
    durationSeconds *
      safeSampleRate *
      safeChannels *
      PCM_BYTES_PER_SAMPLE *
      DURATION_ESTIMATE_HEADROOM,
  );
}

function estimateUnknownDurationPcmBytes(encodedBytes: number): number {
  if (!Number.isFinite(encodedBytes) || encodedBytes <= 0) return 0;
  const estimatedBytes = Math.ceil(encodedBytes * UNKNOWN_DURATION_EXPANSION);
  return Number.isSafeInteger(estimatedBytes) ? estimatedBytes : 0;
}

function probeAudioDuration(blob: Blob): Promise<number | null> {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const media = document.createElement('audio');
    let objectUrl: string;
    try {
      objectUrl = URL.createObjectURL(blob);
    } catch {
      resolve(null);
      return;
    }

    let settled = false;

    const finish = (duration: number | null): void => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timeoutId);
      media.removeEventListener('loadedmetadata', onLoadedMetadata);
      media.removeEventListener('error', onError);
      try {
        media.pause();
        media.removeAttribute('src');
        media.load();
      } catch {
        // The element is already detached; cleanup remains best-effort.
      }
      URL.revokeObjectURL(objectUrl);
      resolve(duration);
    };

    const onLoadedMetadata = (): void => {
      const duration = media.duration;
      finish(Number.isFinite(duration) && duration > 0 ? duration : null);
    };
    const onError = (): void => finish(null);

    const timeoutId = globalThis.setTimeout(() => finish(null), METADATA_TIMEOUT_MS);
    media.preload = 'metadata';
    media.muted = true;
    media.addEventListener('loadedmetadata', onLoadedMetadata, { once: true });
    media.addEventListener('error', onError, { once: true });
    media.src = objectUrl;
    try {
      media.load();
    } catch {
      finish(null);
    }
  });
}

const durationCache = new WeakMap<Blob, Promise<number | null>>();
const channelCountCache = new WeakMap<Blob, Promise<number | null>>();

function getProbedDuration(blob: Blob): Promise<number | null> {
  const cached = durationCache.get(blob);
  if (cached) return cached;
  const pending = probeAudioDuration(blob);
  durationCache.set(blob, pending);
  pending
    .then((duration) => {
      // A timeout/error is not authoritative. Let a later user retry probe the
      // same local File instead of pinning the conservative fallback forever.
      if (duration === null && durationCache.get(blob) === pending) durationCache.delete(blob);
    })
    .catch((error) => {
      if (durationCache.get(blob) === pending) durationCache.delete(blob);
      log.warn('[DecodeAdmission] Duration probe failed', error);
    });
  return pending;
}

function getProbedChannelCount(blob: Blob): Promise<number | null> {
  const cached = channelCountCache.get(blob);
  if (cached) return cached;
  const pending = probeAudioChannelCount(blob);
  channelCountCache.set(blob, pending);
  pending.catch((error) => {
    if (channelCountCache.get(blob) === pending) channelCountCache.delete(blob);
    log.warn('[DecodeAdmission] Channel-count probe failed', error);
  });
  return pending;
}

interface DecodeEstimateOptions {
  readonly durationProbe?: (blob: Blob) => Promise<number | null>;
  readonly channelCountProbe?: (blob: Blob) => Promise<number | null>;
  /** decodeAudioData resamples into this AudioContext output rate. */
  readonly outputSampleRate?: number;
}

export interface DecodeMemoryEstimate {
  readonly durationSeconds: number | null;
  readonly probedChannelCount: number | null;
  /** True when bounded metadata plus safe accounting defaults support the estimate. */
  readonly hasReliableMetadata: boolean;
  readonly channelCount: number;
  readonly outputSampleRate: number;
  readonly estimatedPcmBytes: number;
  readonly ownDecodeFootprintBytes: number;
  readonly tier: DecodeMemoryTier;
}

interface DecodeMemoryReservation {
  update(actualBytes: number): void;
  release(): void;
}

export interface EncodedReceiveMemoryReservation {
  readonly id: number;
  readonly encodedBytes: number;
  /** Shrink the two-copy assembly peak to the retained finalized Blob. */
  markFinalized(): void;
  release(): void;
}

export interface RemoteTransportMemoryReservation {
  /**
   * Atomically replace the two-copy whole-object transport peak with one retained
   * encoded-file lease. The returned lease must be owned by the published
   * Blob/File until that resident object is discarded.
   */
  handoffToRetainedEncoded(blob: Blob, encodedBytes?: number): EncodedReceiveMemoryReservation;
  release(): void;
}

const inFlightDecodeReservations = new Map<number, number>();
let nextDecodeReservationId = 1;
const inFlightRemoteTransportReservations = new Map<number, number>();
let nextRemoteTransportReservationId = 1;
const encodedReceiveReservations = new Map<number, number>();
const encodedReceiveReservationByBlob = new WeakMap<Blob, number>();
let nextEncodedReceiveReservationId = 1;

/** Enter a native decode in the ledger until its Promise settles. */
export function reserveDecodeMemory(bytes: number): DecodeMemoryReservation {
  const id = nextDecodeReservationId++;
  let released = false;
  inFlightDecodeReservations.set(id, Math.max(0, bytes));
  return {
    update(actualBytes) {
      if (!released) inFlightDecodeReservations.set(id, Math.max(0, actualBytes));
    },
    release() {
      if (released) return;
      released = true;
      inFlightDecodeReservations.delete(id);
    },
  };
}

export function bindEncodedReceiveReservationToBlob(blob: Blob, reservationId: number): void {
  if (encodedReceiveReservations.has(reservationId)) {
    encodedReceiveReservationByBlob.set(blob, reservationId);
  }
}

export function encodedReceiveReservationIdForBlob(blob: Blob): number | undefined {
  const reservationId = encodedReceiveReservationByBlob.get(blob);
  return reservationId !== undefined && encodedReceiveReservations.has(reservationId)
    ? reservationId
    : undefined;
}

function createEncodedReceiveReservation(
  encodedBytes: number,
  initialBytes: number,
): EncodedReceiveMemoryReservation {
  const id = nextEncodedReceiveReservationId++;
  let released = false;
  encodedReceiveReservations.set(id, initialBytes);
  return {
    id,
    encodedBytes,
    markFinalized() {
      if (!released) encodedReceiveReservations.set(id, encodedBytes);
    },
    release() {
      if (released) return;
      released = true;
      encodedReceiveReservations.delete(id);
    },
  };
}

/**
 * Enter a RAM-only P2P receive before the first payload chunk is accepted.
 * Keep a conservative two-representation allowance for received buffers,
 * incremental Blob snapshots and browser reclamation lag. This accounting is
 * not a physical-memory measurement. Finalization retains one encoded Blob;
 * its lease stays live until storage cleanup/reset releases it.
 */
export function reserveEncodedReceiveMemory(encodedBytes: number): EncodedReceiveMemoryReservation {
  return createEncodedReceiveReservation(encodedBytes, encodedBytes * ENCODED_RECEIVE_PEAK_COPIES);
}

/** Enter a whole-object remote upload/download before it starts allocating. */
export function reserveRemoteTransportMemory(
  encodedBytes: number,
): RemoteTransportMemoryReservation {
  const id = nextRemoteTransportReservationId++;
  let released = false;
  inFlightRemoteTransportReservations.set(
    id,
    Math.max(0, encodedBytes) * REMOTE_TRANSPORT_PEAK_COPIES,
  );
  return {
    handoffToRetainedEncoded(blob, retainedBytes = encodedBytes) {
      if (released) throw new Error('REMOTE_TRANSPORT_RESERVATION_RELEASED');
      if (
        !Number.isSafeInteger(retainedBytes) ||
        retainedBytes <= 0 ||
        retainedBytes > encodedBytes
      ) {
        throw new Error('INVALID_RETAINED_ENCODED_SIZE');
      }

      // Enter the retained copy first, so the materialized File is never
      // missing from both ledgers.
      const retained = createEncodedReceiveReservation(retainedBytes, retainedBytes);
      bindEncodedReceiveReservationToBlob(blob, retained.id);
      released = true;
      inFlightRemoteTransportReservations.delete(id);
      return retained;
    },
    release() {
      if (released) return;
      released = true;
      inFlightRemoteTransportReservations.delete(id);
    },
  };
}

/**
 * Inspect one Blob before it is copied into an ArrayBuffer or handed to the
 * native decoder. Metadata/parser failures resolve to the conservative
 * fallback.
 */
export async function estimateBlobDecodeMemory(
  blob: Blob,
  options: DecodeEstimateOptions = {},
): Promise<DecodeMemoryEstimate> {
  const settleProbe = async (
    label: 'duration' | 'channel-count',
    start: () => Promise<number | null>,
  ): Promise<number | null> => {
    return await new Promise((resolve) => {
      let settled = false;
      const finish = (value: number | null): void => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timeoutId);
        resolve(value);
      };
      const timeoutId = globalThis.setTimeout(() => {
        log.debug(`[DecodeAdmission] ${label} metadata probe timed out`);
        finish(null);
      }, METADATA_TIMEOUT_MS);

      let pending: Promise<number | null>;
      try {
        pending = start();
      } catch (error) {
        log.warn(`[DecodeAdmission] ${label} metadata probe failed`, error);
        finish(null);
        return;
      }
      pending.then(finish, (error: unknown) => {
        // Metadata is best-effort. A platform parser failure must not prevent
        // the native decoder from trying the original Blob.
        log.warn(`[DecodeAdmission] ${label} metadata probe failed`, error);
        finish(null);
      });
    });
  };
  const [duration, probedChannels] = await Promise.all([
    settleProbe('duration', () =>
      options.durationProbe ? options.durationProbe(blob) : getProbedDuration(blob),
    ),
    settleProbe('channel-count', () =>
      options.channelCountProbe ? options.channelCountProbe(blob) : getProbedChannelCount(blob),
    ),
  ]);
  const hasProbedDuration =
    typeof duration === 'number' && Number.isFinite(duration) && duration > 0;
  const hasProbedChannelCount =
    typeof probedChannels === 'number' && Number.isInteger(probedChannels) && probedChannels > 0;
  // A supported container (for example WebM) can have duration metadata but no
  // bounded channel parser; it counts as the common stereo layout.
  const channelCount = hasProbedChannelCount ? (probedChannels as number) : EXPECTED_CHANNELS;
  const outputSampleRate =
    typeof options.outputSampleRate === 'number' &&
    Number.isFinite(options.outputSampleRate) &&
    options.outputSampleRate > 0
      ? Math.max(EXPECTED_SAMPLE_RATE, options.outputSampleRate)
      : EXPECTED_SAMPLE_RATE;

  const metadataEstimatedPcmBytes = hasProbedDuration
    ? estimateDecodedPcmBytes(duration as number, outputSampleRate, channelCount)
    : 0;
  const hasSafeMetadataEstimate =
    hasProbedDuration &&
    Number.isSafeInteger(metadataEstimatedPcmBytes) &&
    metadataEstimatedPcmBytes > 0;
  const estimatedPcmBytes = hasSafeMetadataEstimate
    ? metadataEstimatedPcmBytes
    : estimateUnknownDurationPcmBytes(blob.size);

  // During decode, a RAM-backed Blob, its ArrayBuffer copy, decoded PCM, and
  // any native buffers WebKit has not reclaimed can coexist.
  const ownDecodeFootprintBytes = estimatedPcmBytes + blob.size * ENCODED_PEAK_COPIES;

  return {
    durationSeconds: duration,
    probedChannelCount: hasProbedChannelCount ? (probedChannels as number) : null,
    hasReliableMetadata: hasSafeMetadataEstimate && Number.isSafeInteger(ownDecodeFootprintBytes),
    channelCount,
    outputSampleRate,
    estimatedPcmBytes,
    ownDecodeFootprintBytes,
    tier: resolveDecodeMemoryTier(),
  };
}

/** The browser decoded the file into a buffer without any sound. */
class EmptyDecodeError extends Error {
  constructor() {
    super('DECODED_AUDIO_EMPTY');
    this.name = 'EmptyDecodeError';
  }
}

export function isEmptyDecodeError(error: unknown): boolean {
  return error instanceof EmptyDecodeError;
}

/** Measure a finished native decode, so its ledger entry holds the real size. */
export function decodedAudioBufferFootprintBytes(
  audioBuffer: Pick<AudioBuffer, 'length' | 'numberOfChannels'> &
    Partial<Pick<AudioBuffer, 'duration' | 'sampleRate'>>,
  encodedBytes: number,
): number {
  const sampleRate =
    Number.isFinite(audioBuffer.sampleRate) && (audioBuffer.sampleRate ?? 0) > 0
      ? (audioBuffer.sampleRate as number)
      : EXPECTED_SAMPLE_RATE;
  const channels =
    Number.isFinite(audioBuffer.numberOfChannels) && audioBuffer.numberOfChannels > 0
      ? audioBuffer.numberOfChannels
      : EXPECTED_CHANNELS;
  const frames =
    Number.isFinite(audioBuffer.length) && audioBuffer.length > 0
      ? audioBuffer.length
      : typeof audioBuffer.duration === 'number' &&
          Number.isFinite(audioBuffer.duration) &&
          audioBuffer.duration > 0
        ? audioBuffer.duration * sampleRate
        : Number.POSITIVE_INFINITY;
  const decodedPcmBytes = frames * channels * PCM_BYTES_PER_SAMPLE;

  // A decoder answer without any sound cannot play.
  if (!Number.isFinite(decodedPcmBytes)) throw new EmptyDecodeError();

  return decodedPcmBytes + Math.max(0, encodedBytes) * ENCODED_PEAK_COPIES;
}

/** @internal Test-only snapshot of the global memory ledger. */
export function memoryReservationStatsForTests(): {
  decodeBytes: number;
  remoteTransportBytes: number;
  encodedReceiveBytes: number;
  encodedReceiveCount: number;
} {
  const total = (entries: ReadonlyMap<number, number>): number =>
    [...entries.values()].reduce((sum, bytes) => sum + bytes, 0);
  return {
    decodeBytes: total(inFlightDecodeReservations),
    remoteTransportBytes: total(inFlightRemoteTransportReservations),
    encodedReceiveBytes: total(encodedReceiveReservations),
    encodedReceiveCount: encodedReceiveReservations.size,
  };
}
