/**
 * Role-independent Cloudflare Realtime transport for persistent PRO-room
 * system audio.
 *
 * Unlike `system-audio-sfu.ts`, this module has no host/guest or active
 * DataConnection assumptions.  A PRO-room controller owns publication
 * discovery and hands the public descriptor to every participant.  The
 * Cloudflare session owner capabilities never leave this module.
 */

import { fetchWithCapability, isCapabilityChallengeCancelled } from '../core/capability.ts';
import { log } from '../core/log.ts';
import { SYSTEM_AUDIO_SHARE_LIMIT_MS } from '../core/constants.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { armProRoomDeadline, msUntilProRoomDeadline } from '../pro-room/server-deadline.ts';
import { forceStereoSdp, sdpPrefersOpusStereo } from './opus-stereo-sdp.ts';
import {
  cancelResponseBody,
  readBoundedJsonResponse,
  withRequestDeadline,
} from '../core/request-lifetime.ts';
import { localFirstApiEndpoints } from './api-endpoints.ts';
import {
  BASE_SFU_ICE_SERVERS,
  SFU_CONTROL_REQUEST_TIMEOUT_MS,
  SFU_CONTROL_RESPONSE_MAX_BYTES,
  applySystemAudioPlayoutDelay,
  tuneSystemAudioMusicSender,
} from './system-audio-media.ts';

const MAX_SESSION_ID_LENGTH = 128;
const MAX_TRACK_NAME_LENGTH = 160;
const MAX_ROOM_ID_LENGTH = 64;
const PUBLISHER_EXPIRY_TIMER = 'pro-system-audio-sfu:publisher-expiry';
const SUBSCRIBER_EXPIRY_TIMER = 'pro-system-audio-sfu:subscriber-expiry';

interface ProSystemAudioSfuTrackDescriptor {
  trackName: string;
  mid?: string;
}

/** Safe to persist in PRO room state and broadcast to every participant. */
export interface ProSystemAudioSfuPublicationDescriptor {
  version: 2;
  sessionId: string;
  track: ProSystemAudioSfuTrackDescriptor;
  generation: number;
  expiresAt: number;
}

interface PublishProSystemAudioSfuOptions {
  track: MediaStreamTrack;
  /** Controller-issued publication generation. Must increase on replacement. */
  generation: number;
  /**
   * Absolute device time in milliseconds after which the publication is invalid,
   * until the room's commit replaces it with the server's deadline.
   */
  expiresAt: number;
  /** Used only to make correlation and track names recognizable in diagnostics. */
  roomId?: string;
  /**
   * Negotiate with the sender holding no track: the share's SFU fallback,
   * prepared beside its LAN-direct attempt (9.0.28). While held it reports no
   * publication (no `published` event, no descriptor in its `failed` or
   * `stopped` event); releaseProSystemAudioSfuPublisherHold attaches the
   * track after a LAN-direct failure, and it reports `published` only when
   * reportProSystemAudioSfuPublisherCommitted says the room committed it.
   */
  holdMedia?: boolean;
}

/**
 * Opaque, one-shot preparation for a possible SFU publisher fallback.
 * This only fetches capability/TURN configuration and allocates no Cloudflare
 * Realtime session. The publish that consumes it starts beside the LAN-direct
 * attempt with its sender held (holdMedia), so a share whose LAN-direct proves
 * usually asks for one publisher session that never carries media and closes
 * it, using one admission of the Worker's per-capability new-session limit
 * (owner decision 2026-10-31).
 */
export interface ProSystemAudioSfuPublisherPreflight {
  readonly kind: 'pro-system-audio-sfu-publisher-preflight';
}

type PublisherPreflightResult =
  { ok: true; rtcConfig: RTCConfiguration } | { ok: false; error: unknown };

interface PublisherPreflightState {
  controller: AbortController;
  result: Promise<PublisherPreflightResult>;
}

const publisherPreflights = new WeakMap<
  ProSystemAudioSfuPublisherPreflight,
  PublisherPreflightState
>();

type ProSystemAudioSfuEvent =
  | {
      type: 'publisher-state';
      state: 'publishing' | 'published' | 'stopped' | 'failed';
      descriptor: ProSystemAudioSfuPublicationDescriptor | null;
      message?: string;
    }
  | {
      type: 'subscriber-state';
      state: 'subscribing' | 'subscribed' | 'disconnected' | 'stopped' | 'failed';
      descriptor: ProSystemAudioSfuPublicationDescriptor | null;
      message?: string;
      /** On `stopped`: the subscriber ended itself at its descriptor's deadline. */
      expired?: true;
    }
  | {
      type: 'subscriber-track';
      descriptor: ProSystemAudioSfuPublicationDescriptor;
      track: MediaStreamTrack;
      receiver: RTCRtpReceiver;
      /** Exact native subscriber owner, including across asynchronous audio setup. */
      isCurrent: () => boolean;
    };

type ProSystemAudioSfuEventListener = (event: ProSystemAudioSfuEvent) => void;

/** Explicit test seam for asserting the transport's emitted event contract. */
export type ProSystemAudioSfuEventForTests = ProSystemAudioSfuEvent;

interface RealtimeSessionDescription {
  type: 'offer' | 'answer';
  sdp: string;
}

interface RealtimeTrack {
  location?: 'local' | 'remote';
  sessionId?: string;
  trackName?: string;
  mid?: string;
  errorCode?: string;
  errorDescription?: string;
}

interface RealtimeResponse {
  errorCode?: string;
  errorDescription?: string;
  sessionId?: string;
  sessionOwnerToken?: string;
  sessionDescription?: RealtimeSessionDescription;
  tracks?: RealtimeTrack[];
}

interface TurnConfigResponse {
  provider?: unknown;
  iceServers?: unknown;
}

interface OwnedRealtimeTracks {
  sessionId: string;
  sessionOwnerToken: string;
  mids: string[];
}

class ProSystemAudioSfuSupersededError extends Error {
  constructor() {
    super('PRO system-audio SFU operation was superseded');
    this.name = 'AbortError';
  }
}

const eventListeners = new Set<ProSystemAudioSfuEventListener>();

let publisherEpoch = 0;
let publisherPc: RTCPeerConnection | null = null;
let publisherOwnedTracks: OwnedRealtimeTracks | null = null;
let publisherDescriptor: ProSystemAudioSfuPublicationDescriptor | null = null;
let publisherPromise: Promise<ProSystemAudioSfuPublicationDescriptor> | null = null;
let publisherAbortController: AbortController | null = null;

/**
 * The singleton publisher's record while it is the share's held fallback: the
 * capture track its sender does not carry until the release, then, released,
 * the publication not reported yet. Set by a holdMedia publish; cleared by the
 * commit report, by its failure, and by the one teardown
 * (stopPublisherInternal). Times and flags are diagnostic only, except
 * `releasedAt`, which ends the hold.
 */
interface PublisherHold {
  readonly track: MediaStreamTrack;
  readonly generation: number;
  readonly startedAt: number;
  sender: RTCRtpSender | null;
  /** The Realtime new-session request went out (a session may exist upstream). */
  sessionRequested: boolean;
  preparedAt: number | null;
  /** Set by the release: the sender carries the track, the commit is not reported yet. */
  releasedAt: number | null;
}

/** Still holding media: before its release, a held fallback names no publication. */
function isHolding(hold: PublisherHold | null): hold is PublisherHold {
  return hold !== null && hold.releasedAt === null;
}

let publisherHold: PublisherHold | null = null;

let subscriberEpoch = 0;
let subscriberPc: RTCPeerConnection | null = null;
let subscriberOwnedTracks: OwnedRealtimeTracks | null = null;
let subscriberDescriptor: ProSystemAudioSfuPublicationDescriptor | null = null;
let subscriberPromise: Promise<void> | null = null;
let subscriberAbortController: AbortController | null = null;
let subscriberKey: string | null = null;

export function onProSystemAudioSfuEvent(listener: ProSystemAudioSfuEventListener): () => void {
  eventListeners.add(listener);
  return () => eventListeners.delete(listener);
}

function emitEvent(event: ProSystemAudioSfuEvent): void {
  for (const listener of [...eventListeners]) {
    try {
      listener(event);
    } catch (error) {
      log.debug('[ProSysAudioSFU] Event listener failed:', error);
    }
  }
}

function getRealtimeEndpoints(): string[] {
  return localFirstApiEndpoints('/api/cloudflare-realtime');
}

function getTurnConfigEndpoints(): string[] {
  return localFirstApiEndpoints('/api/get-turn-config');
}

function normalizeIceServerUrls(value: unknown): string[] {
  const urls = Array.isArray(value) ? value : [value];
  return urls.filter(
    (url): url is string => typeof url === 'string' && /^(stun|turn|turns):/i.test(url),
  );
}

function normalizeRemoteIceServers(value: unknown): RTCIceServer[] {
  if (!Array.isArray(value)) return [];
  const result: RTCIceServer[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    const urls = normalizeIceServerUrls(candidate.urls);
    if (urls.length === 0) continue;
    const server: RTCIceServer = { urls: urls.length === 1 ? urls[0] : urls };
    if (typeof candidate.username === 'string' && candidate.username) {
      server.username = candidate.username;
    }
    if (typeof candidate.credential === 'string' && candidate.credential) {
      server.credential = candidate.credential;
    }
    result.push(server);
  }
  return result;
}

async function loadSfuRtcConfig(signal?: AbortSignal): Promise<RTCConfiguration> {
  const iceServers = [...BASE_SFU_ICE_SERVERS];
  for (const endpoint of getTurnConfigEndpoints()) {
    try {
      const body = await withRequestDeadline(
        async (requestSignal) => {
          const response = await fetchWithCapability(endpoint, 'turn', { signal: requestSignal });
          if (!response.ok) {
            await cancelResponseBody(response);
            return null;
          }
          return (await readBoundedJsonResponse(
            response,
            SFU_CONTROL_RESPONSE_MAX_BYTES,
            requestSignal,
          )) as TurnConfigResponse;
        },
        {
          signal,
          timeoutMs: SFU_CONTROL_REQUEST_TIMEOUT_MS,
          timeoutReason: 'PRO_SFU_TURN_CONFIG_TIMEOUT',
        },
      );
      if (!body) continue;
      if (body.provider !== 'cloudflare') continue;
      const remote = normalizeRemoteIceServers(body.iceServers);
      if (remote.length === 0) continue;
      iceServers.push(...remote);
      break;
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      if (isCapabilityChallengeCancelled(error)) throw error;
      // Cloudflare's public STUN entry is enough for the initial attempt.
    }
  }
  return { iceServers, bundlePolicy: 'max-bundle' };
}

export function beginProSystemAudioSfuPublisherPreflight(): ProSystemAudioSfuPublisherPreflight {
  const handle = Object.freeze({
    kind: 'pro-system-audio-sfu-publisher-preflight' as const,
  });
  const controller = new AbortController();
  // Convert rejection to data immediately: a direct success may cancel and
  // discard this handle without ever awaiting the preflight.
  const result = loadSfuRtcConfig(controller.signal).then(
    (rtcConfig): PublisherPreflightResult => ({ ok: true, rtcConfig }),
    (error): PublisherPreflightResult => ({ ok: false, error }),
  );
  publisherPreflights.set(handle, { controller, result });
  return handle;
}

export function cancelProSystemAudioSfuPublisherPreflight(
  handle: ProSystemAudioSfuPublisherPreflight | null | undefined,
): void {
  if (!handle) return;
  const state = publisherPreflights.get(handle);
  if (!state) return;
  publisherPreflights.delete(handle);
  state.controller.abort(new ProSystemAudioSfuSupersededError());
}

async function consumePublisherPreflight(
  handle: ProSystemAudioSfuPublisherPreflight,
  signal: AbortSignal,
): Promise<RTCConfiguration> {
  const state = publisherPreflights.get(handle);
  if (!state) throw new ProSystemAudioSfuSupersededError();
  publisherPreflights.delete(handle);
  const abort = () => state.controller.abort(signal.reason);
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });
  try {
    const result = await state.result;
    if (result.ok) return result.rtcConfig;
    throw result.error;
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

async function callRealtime(
  action: string,
  options: {
    sessionId?: string;
    sessionOwnerToken?: string;
    payload?: Record<string, unknown>;
    correlationId?: string;
    signal?: AbortSignal;
  } = {},
): Promise<RealtimeResponse> {
  let lastError: unknown = null;
  for (const endpoint of getRealtimeEndpoints()) {
    try {
      const { response, body } = await withRequestDeadline(
        async (requestSignal) => {
          const response = await fetchWithCapability(endpoint, 'realtime', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action,
              sessionId: options.sessionId,
              sessionOwnerToken: options.sessionOwnerToken,
              correlationId: options.correlationId,
              payload: options.payload || {},
            }),
            signal: requestSignal,
          });
          const body = (await readBoundedJsonResponse(
            response,
            SFU_CONTROL_RESPONSE_MAX_BYTES,
            requestSignal,
          )) as RealtimeResponse;
          return { response, body };
        },
        {
          signal: options.signal,
          timeoutMs: SFU_CONTROL_REQUEST_TIMEOUT_MS,
          timeoutReason: 'PRO_SFU_REALTIME_REQUEST_TIMEOUT',
        },
      );
      if (response.ok) return body;
      lastError = new Error(
        body.errorDescription ||
          (typeof (body as { error?: unknown }).error === 'string'
            ? String((body as { error: string }).error)
            : `HTTP ${response.status}`),
      );
    } catch (error) {
      if (options.signal?.aborted) throw options.signal.reason ?? error;
      if (isCapabilityChallengeCancelled(error)) throw error;
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError || 'PRO system-audio SFU request failed'));
}

function assertRealtimeOk(response: RealtimeResponse, expectedTrackCount = 0): void {
  if (response.errorCode) {
    throw new Error(
      `${response.errorCode}: ${response.errorDescription || 'Cloudflare Realtime request failed'}`,
    );
  }
  if (expectedTrackCount === 0) return;
  if ((response.tracks || []).length < expectedTrackCount) {
    throw new Error('Cloudflare Realtime returned fewer tracks than requested');
  }
  const failed = response.tracks?.find((track) => track.errorCode);
  if (failed) {
    throw new Error(
      `${failed.errorCode}: ${failed.errorDescription || 'Cloudflare Realtime track failed'}`,
    );
  }
}

function sessionDescriptionFromInit(
  description: RTCSessionDescriptionInit,
): RealtimeSessionDescription {
  if (!description?.sdp || (description.type !== 'offer' && description.type !== 'answer')) {
    throw new Error('Missing SDP');
  }
  return { type: description.type, sdp: description.sdp };
}

function publicErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function randomSuffix(): string {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : String(Date.now());
}

function safeRoomFragment(value?: string): string {
  const normalized = String(value || 'pro-room')
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .slice(0, MAX_ROOM_ID_LENGTH);
  return normalized || 'pro-room';
}

function buildCorrelationId(prefix: string, roomId?: string): string {
  return `${prefix}-${safeRoomFragment(roomId)}-${randomSuffix()}`.slice(0, 128);
}

function buildTrackName(roomId?: string): string {
  return `mxqr-pro-system-audio-${safeRoomFragment(roomId)}-stereo-${randomSuffix()}`.slice(
    0,
    MAX_TRACK_NAME_LENGTH,
  );
}

function validateAudioTrack(track: MediaStreamTrack, label: string): void {
  if (!track || track.kind !== 'audio') throw new TypeError(`${label} must be an audio track`);
  if (track.readyState === 'ended') throw new TypeError(`${label} has already ended`);
}

function normalizeTrackDescriptor(value: unknown): ProSystemAudioSfuTrackDescriptor | null {
  if (!value || typeof value !== 'object') return null;
  const track = value as Record<string, unknown>;
  if (
    typeof track.trackName !== 'string' ||
    track.trackName.length === 0 ||
    track.trackName.length > MAX_TRACK_NAME_LENGTH ||
    (track.mid !== undefined &&
      (typeof track.mid !== 'string' || track.mid.length === 0 || track.mid.length > 64))
  ) {
    return null;
  }
  return Object.freeze({
    trackName: track.trackName,
    ...(typeof track.mid === 'string' ? { mid: track.mid } : {}),
  });
}

/** Parse untrusted persisted/controller state into the public SFU contract. */
function parseProSystemAudioSfuPublicationDescriptor(
  value: unknown,
): ProSystemAudioSfuPublicationDescriptor | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  const track = normalizeTrackDescriptor(candidate.track);
  if (
    candidate.version !== 2 ||
    typeof candidate.sessionId !== 'string' ||
    candidate.sessionId.length === 0 ||
    candidate.sessionId.length > MAX_SESSION_ID_LENGTH ||
    !Number.isSafeInteger(candidate.generation) ||
    Number(candidate.generation) < 0 ||
    typeof candidate.expiresAt !== 'number' ||
    !Number.isFinite(candidate.expiresAt) ||
    candidate.expiresAt <= 0 ||
    !track
  ) {
    return null;
  }
  return Object.freeze({
    version: 2,
    sessionId: candidate.sessionId,
    track,
    generation: Number(candidate.generation),
    expiresAt: candidate.expiresAt,
  });
}

/** Explicit test seam for validating the untrusted descriptor boundary. */
export const parseProSystemAudioSfuPublicationDescriptorForTests =
  parseProSystemAudioSfuPublicationDescriptor;

function descriptorKey(descriptor: ProSystemAudioSfuPublicationDescriptor): string {
  return `${descriptor.generation}:${descriptor.sessionId}:${descriptor.track.trackName}`;
}

function closePeerConnection(pc: RTCPeerConnection | null): void {
  if (!pc) return;
  try {
    pc.close();
  } catch {
    /* already closed */
  }
}

function closeOwnedTracks(owned: OwnedRealtimeTracks | null, label: string): void {
  if (!owned || owned.mids.length === 0) return;
  const mids = [...new Set(owned.mids.filter(Boolean))];
  if (mids.length === 0) return;
  void callRealtime('tracks-close', {
    sessionId: owned.sessionId,
    sessionOwnerToken: owned.sessionOwnerToken,
    payload: { tracks: mids.map((mid) => ({ mid })), force: true },
  }).catch((error) => log.debug(`[ProSysAudioSFU] ${label}:`, error));
}

function clearPublisherExpiryTimer(): void {
  clearManagedTimer(PUBLISHER_EXPIRY_TIMER);
}

function clearSubscriberExpiryTimer(): void {
  clearManagedTimer(SUBSCRIBER_EXPIRY_TIMER);
}

function expirePublisher(descriptor: ProSystemAudioSfuPublicationDescriptor): void {
  if (!publisherDescriptor || descriptorKey(publisherDescriptor) !== descriptorKey(descriptor))
    return;
  stopProSystemAudioSfuPublisher();
}

/** Before the commit the deadline is this device's own, in its own time. */
function scheduleProvisionalPublisherExpiry(
  descriptor: ProSystemAudioSfuPublicationDescriptor,
): void {
  setManagedTimer(
    PUBLISHER_EXPIRY_TIMER,
    () => expirePublisher(descriptor),
    Math.min(SYSTEM_AUDIO_SHARE_LIMIT_MS, Math.max(0, descriptor.expiresAt - Date.now())),
  );
}

function scheduleSubscriberExpiry(descriptor: ProSystemAudioSfuPublicationDescriptor): void {
  armProRoomDeadline(
    SUBSCRIBER_EXPIRY_TIMER,
    descriptor.expiresAt,
    SYSTEM_AUDIO_SHARE_LIMIT_MS,
    () => {
      if (
        !subscriberDescriptor ||
        descriptorKey(subscriberDescriptor) !== descriptorKey(descriptor)
      )
        return;
      stopSubscriberInternal(true, true);
    },
  );
}

/**
 * The held fallback's lines carry the service's prefix, never
 * `[ProSysAudioSFU]`: committed device criteria read any `[ProSysAudioSFU]`
 * line as "this share used the SFU", and a fallback only did once the room
 * committed it (then `[ProSysAudioSFU] Published generation N`).
 */
const HELD_FALLBACK_LINE = '[PRO SystemAudio]';

/** The held fallback's one failed line: by error name or connection state, never a message. */
function logHeldFallbackFailure(hold: PublisherHold, cause: string): void {
  log.info(
    `${HELD_FALLBACK_LINE} SFU fallback for generation ${hold.generation} failed after ` +
      `${Date.now() - hold.startedAt} ms (${cause})`,
  );
}

/**
 * The held fallback's closed line when a teardown ends it (a proven
 * LAN-direct, a stop or a superseding publish). Times count from the held
 * publish's start. Before its new-session request it opened nothing; with
 * that request out a session may exist upstream even when the client never
 * read its answer (left to Realtime to reap); a released one carried media
 * but its commit was never reported.
 */
function logHeldFallbackClosed(hold: PublisherHold): void {
  const elapsed = Date.now() - hold.startedAt;
  const generation = hold.generation;
  let line: string;
  if (hold.releasedAt !== null) {
    line = `Closed released SFU fallback for generation ${generation} without a reported commit (open ${elapsed} ms)`;
  } else if (hold.preparedAt !== null) {
    line = `Closed unused SFU fallback for generation ${generation} (open ${elapsed} ms)`;
  } else if (hold.sessionRequested) {
    line = `Closed unused SFU fallback for generation ${generation} (before it was prepared, ${elapsed} ms after the start)`;
  } else {
    line = `Cancelled SFU fallback for generation ${generation} before any Realtime session was requested (${elapsed} ms after the start)`;
  }
  log.info(`${HELD_FALLBACK_LINE} ${line}`);
}

function stopPublisherInternal(emitStopped: boolean): void {
  publisherEpoch += 1;
  publisherAbortController?.abort();
  publisherAbortController = null;
  const descriptor = publisherDescriptor;
  const hold = publisherHold;
  const hadState = !!publisherPc || !!publisherOwnedTracks || !!publisherPromise || !!descriptor;
  const pc = publisherPc;
  const owned = publisherOwnedTracks;
  publisherPc = null;
  publisherOwnedTracks = null;
  publisherDescriptor = null;
  publisherPromise = null;
  publisherHold = null;
  clearPublisherExpiryTimer();
  closePeerConnection(pc);
  closeOwnedTracks(owned, 'Publisher tracks-close failed');
  if (hold) logHeldFallbackClosed(hold);
  if (emitStopped && hadState) {
    // A fallback still holding media was never a publication: its stop names none.
    emitEvent({
      type: 'publisher-state',
      state: 'stopped',
      descriptor: isHolding(hold) ? null : descriptor,
    });
  }
}

function stopSubscriberInternal(emitStopped: boolean, expired = false): void {
  subscriberEpoch += 1;
  subscriberAbortController?.abort();
  subscriberAbortController = null;
  const descriptor = subscriberDescriptor;
  const hadState = !!subscriberPc || !!subscriberOwnedTracks || !!subscriberPromise || !!descriptor;
  const pc = subscriberPc;
  const owned = subscriberOwnedTracks;
  subscriberPc = null;
  subscriberOwnedTracks = null;
  subscriberDescriptor = null;
  subscriberPromise = null;
  subscriberKey = null;
  clearSubscriberExpiryTimer();
  closePeerConnection(pc);
  closeOwnedTracks(owned, 'Subscriber tracks-close failed');
  if (emitStopped && hadState) {
    emitEvent({
      type: 'subscriber-state',
      state: 'stopped',
      descriptor,
      ...(expired ? { expired } : {}),
    });
  }
}

export function stopProSystemAudioSfuPublisher(): void {
  stopPublisherInternal(true);
}

/** Align the publisher safety timer with the authoritative committed lease. */
export function updateProSystemAudioSfuPublisherExpiry(expiresAt: number): void {
  if (!publisherDescriptor) return;
  if (!Number.isFinite(expiresAt)) {
    stopProSystemAudioSfuPublisher();
    return;
  }
  const descriptor = Object.freeze({ ...publisherDescriptor, expiresAt });
  publisherDescriptor = descriptor;
  armProRoomDeadline(PUBLISHER_EXPIRY_TIMER, expiresAt, SYSTEM_AUDIO_SHARE_LIMIT_MS, () =>
    expirePublisher(descriptor),
  );
}

export function stopProSystemAudioSfuSubscriber(): void {
  stopSubscriberInternal(true);
}

export function stopProSystemAudioSfu(): void {
  stopPublisherInternal(true);
  stopSubscriberInternal(true);
}

function ensurePublisherCurrent(epoch: number, pc: RTCPeerConnection): void {
  if (epoch !== publisherEpoch || publisherPc !== pc) {
    throw new ProSystemAudioSfuSupersededError();
  }
}

async function performPublish(
  input: PublishProSystemAudioSfuOptions,
  epoch: number,
  signal: AbortSignal,
  hold: PublisherHold | null,
  preflight?: ProSystemAudioSfuPublisherPreflight,
): Promise<ProSystemAudioSfuPublicationDescriptor> {
  const requestSession = () =>
    callRealtime('new-session', {
      correlationId: buildCorrelationId('pro-system-audio-publisher', input.roomId),
      signal,
    });
  // The session does not depend on the TURN configuration, so both start
  // together. The held fallback alone still asks after it: a LAN-direct proven
  // before then has opened no session.
  const earlySession = hold ? null : requestSession();
  // Its failure is read where it is awaited below.
  if (earlySession) void earlySession.catch(() => undefined);
  const rtcConfig = preflight
    ? await consumePublisherPreflight(preflight, signal)
    : await loadSfuRtcConfig(signal);
  if (epoch !== publisherEpoch) throw new ProSystemAudioSfuSupersededError();
  const pc = new RTCPeerConnection(rtcConfig);
  publisherPc = pc;
  pc.addEventListener('connectionstatechange', () => {
    if (publisherPc !== pc || publisherDescriptor === null) return;
    if (pc.connectionState !== 'failed') return;
    const descriptor = publisherDescriptor;
    const heldFallback = publisherHold;
    if (heldFallback) {
      // Its failed line replaces the closed line of the stop below.
      logHeldFallbackFailure(heldFallback, 'connection-failed');
      publisherHold = null;
    }
    emitEvent({
      type: 'publisher-state',
      state: 'failed',
      // A fallback still holding media must never name its session to the
      // service. A released one does, as a publish always did between its
      // publish and its commit, so the commit's recheck recovers it.
      descriptor: isHolding(heldFallback) ? null : descriptor,
      message: 'PRO system-audio SFU publisher connection failed',
    });
    stopPublisherInternal(false);
  });

  let localOwned: OwnedRealtimeTracks | null = null;
  try {
    if (hold) hold.sessionRequested = true;
    const session = await (earlySession ?? requestSession());
    ensurePublisherCurrent(epoch, pc);
    assertRealtimeOk(session);
    if (!session.sessionId || !session.sessionOwnerToken) {
      throw new Error('Cloudflare Realtime did not return publisher ownership credentials');
    }

    const sourceStream = new MediaStream([input.track]);
    const transceiver = pc.addTransceiver(input.track, {
      direction: 'sendonly',
      streams: [sourceStream],
    });
    if (hold) {
      // The held fallback carries no audio until a LAN-direct failure releases
      // it, as the LAN-direct sender holds its own until proof. Before
      // negotiation replaceTrack(null) needs no renegotiation; the release
      // tunes the sender, so a LAN-direct success never touches the capture
      // track here.
      hold.sender = transceiver.sender;
      await transceiver.sender.replaceTrack(null);
      ensurePublisherCurrent(epoch, pc);
    } else {
      tuneSystemAudioMusicSender(transceiver.sender);
    }
    const rawOffer = sessionDescriptionFromInit(await pc.createOffer());
    const offer = { ...rawOffer, sdp: forceStereoSdp(rawOffer.sdp) };
    ensurePublisherCurrent(epoch, pc);
    await pc.setLocalDescription(offer);
    ensurePublisherCurrent(epoch, pc);

    const trackName = buildTrackName(input.roomId);
    const requested: RealtimeTrack[] = [
      { location: 'local', mid: transceiver.mid || '0', trackName },
    ];
    localOwned = {
      sessionId: session.sessionId,
      sessionOwnerToken: session.sessionOwnerToken,
      // The sender mids are enough to close a request whose success response
      // was lost after the edge accepted it.
      mids: requested.map((track) => track.mid || '').filter(Boolean),
    };

    const tracksResponse = await callRealtime('tracks-new', {
      sessionId: session.sessionId,
      sessionOwnerToken: session.sessionOwnerToken,
      payload: { sessionDescription: offer, tracks: requested },
      signal,
    });
    const responseTracks = tracksResponse.tracks || [];
    const track: ProSystemAudioSfuTrackDescriptor = Object.freeze({
      trackName,
      mid:
        responseTracks.find((candidate) => candidate.trackName === trackName)?.mid ||
        transceiver.mid ||
        '0',
    });
    localOwned.mids = track.mid ? [track.mid] : [];
    ensurePublisherCurrent(epoch, pc);
    assertRealtimeOk(tracksResponse, requested.length);
    const answer = tracksResponse.sessionDescription;
    if (!answer || answer.type !== 'answer') {
      throw new Error('Cloudflare Realtime did not return a publisher answer');
    }
    if (!sdpPrefersOpusStereo(answer.sdp)) {
      throw new Error('SFU_STEREO_NOT_NEGOTIATED');
    }
    // Keep Cloudflare's answer authoritative. Only client-generated SDP is
    // munged; rewriting the remote transcript can invalidate negotiation.
    await pc.setRemoteDescription(answer);
    ensurePublisherCurrent(epoch, pc);

    const descriptor: ProSystemAudioSfuPublicationDescriptor = Object.freeze({
      version: 2,
      sessionId: session.sessionId,
      track,
      generation: input.generation,
      expiresAt: input.expiresAt,
    });
    publisherOwnedTracks = localOwned;
    publisherDescriptor = descriptor;
    scheduleProvisionalPublisherExpiry(descriptor);
    if (hold) {
      hold.preparedAt = Date.now();
      log.info(
        `${HELD_FALLBACK_LINE} Prepared SFU fallback for generation ${descriptor.generation} ` +
          `in ${hold.preparedAt - hold.startedAt} ms`,
      );
      return descriptor;
    }
    log.info(`[ProSysAudioSFU] Published generation ${descriptor.generation}`);
    emitEvent({ type: 'publisher-state', state: 'published', descriptor });
    return descriptor;
  } catch (error) {
    closeOwnedTracks(localOwned, 'Incomplete publisher tracks-close failed');
    if (publisherPc === pc) publisherPc = null;
    closePeerConnection(pc);
    throw error;
  }
}

export function publishProSystemAudioSfu(
  input: PublishProSystemAudioSfuOptions,
  preflight?: ProSystemAudioSfuPublisherPreflight,
): Promise<ProSystemAudioSfuPublicationDescriptor> {
  validateAudioTrack(input.track, 'track');
  if (!Number.isSafeInteger(input.generation) || input.generation < 0) {
    throw new TypeError('generation must be a non-negative safe integer');
  }
  if (!Number.isFinite(input.expiresAt) || input.expiresAt <= Date.now()) {
    throw new TypeError('expiresAt must be a future Unix timestamp in milliseconds');
  }

  stopPublisherInternal(false);
  const epoch = publisherEpoch;
  const abortController = new AbortController();
  publisherAbortController = abortController;
  const hold: PublisherHold | null = input.holdMedia
    ? {
        track: input.track,
        generation: input.generation,
        startedAt: Date.now(),
        sender: null,
        sessionRequested: false,
        preparedAt: null,
        releasedAt: null,
      }
    : null;
  publisherHold = hold;
  emitEvent({ type: 'publisher-state', state: 'publishing', descriptor: null });
  const promise = performPublish(input, epoch, abortController.signal, hold, preflight)
    .catch((error) => {
      if (epoch === publisherEpoch && !(error instanceof ProSystemAudioSfuSupersededError)) {
        if (hold && publisherHold === hold) {
          // Its failed line replaces the closed line of the stop below.
          logHeldFallbackFailure(hold, failureCause(error));
          publisherHold = null;
        }
        emitEvent({
          type: 'publisher-state',
          state: 'failed',
          descriptor: null,
          message: publicErrorMessage(error),
        });
        stopPublisherInternal(false);
      }
      throw error;
    })
    .finally(() => {
      if (epoch === publisherEpoch && publisherPromise === promise) {
        publisherPromise = null;
        if (publisherAbortController === abortController) publisherAbortController = null;
      }
    });
  publisherPromise = promise;
  return promise;
}

/**
 * The held fallback `descriptor` names while it is the current prepared,
 * unreleased one, with what its release attaches through; null for any other
 * (stopped, failed, its connection lost while held, superseded, released,
 * still in flight, or an ordinary publish, which never held).
 */
function readyHeldFallback(descriptor: ProSystemAudioSfuPublicationDescriptor): {
  hold: PublisherHold;
  sender: RTCRtpSender;
  pc: RTCPeerConnection;
  preparedAt: number;
} | null {
  const hold = publisherHold;
  const pc = publisherPc;
  const current = publisherDescriptor;
  const sender = hold?.sender;
  if (
    !isHolding(hold) ||
    !sender ||
    hold.preparedAt === null ||
    !pc ||
    !current ||
    descriptorKey(current) !== descriptorKey(descriptor)
  ) {
    return null;
  }
  return { hold, sender, pc, preparedAt: hold.preparedAt };
}

/**
 * Whether `descriptor` still names the current prepared, unreleased held
 * fallback, the one releaseProSystemAudioSfuPublisherHold would attach: the
 * release's own entry check, read without touching anything. False once its
 * connection failed while held (9.0.28: the service then makes 9.0.27's one
 * ordinary publish at the LAN-direct failure instead of releasing it).
 */
export function isProSystemAudioSfuPublisherHoldReady(
  descriptor: ProSystemAudioSfuPublicationDescriptor,
): boolean {
  return readyHeldFallback(descriptor) !== null;
}

/**
 * Attaches the capture track to the prepared held fallback `descriptor` names,
 * after the share's LAN-direct attempt failed: its sender carries audio from
 * here, tuned once like any SFU sender. It reports no publication: the caller
 * commits the descriptor, then reportProSystemAudioSfuPublisherCommitted.
 * Refuses (PRO_SFU_FALLBACK_UNAVAILABLE) a fallback that is not the current
 * prepared, unreleased one (stopped, failed, superseded, released or still in
 * flight) without touching it, so it never touches another publisher's
 * sender. A failure after that check (an ended capture track, a rejected
 * attach) fails this fallback: its failed line, `failed` with no descriptor,
 * and the one teardown. A teardown during the attach rejects as superseded.
 */
export async function releaseProSystemAudioSfuPublisherHold(
  descriptor: ProSystemAudioSfuPublicationDescriptor,
): Promise<void> {
  const ready = readyHeldFallback(descriptor);
  if (!ready) throw new Error('PRO_SFU_FALLBACK_UNAVAILABLE');
  const { hold, sender, pc, preparedAt } = ready;
  const epoch = publisherEpoch;
  const isCurrent = () => epoch === publisherEpoch && publisherHold === hold && publisherPc === pc;
  try {
    validateAudioTrack(hold.track, 'track');
    await sender.replaceTrack(hold.track);
  } catch (error) {
    if (!isCurrent()) throw new ProSystemAudioSfuSupersededError();
    logHeldFallbackFailure(
      hold,
      hold.track.readyState === 'ended' ? 'track-ended' : failureCause(error),
    );
    publisherHold = null;
    emitEvent({
      type: 'publisher-state',
      state: 'failed',
      descriptor: null,
      message: publicErrorMessage(error),
    });
    stopPublisherInternal(false);
    throw error;
  }
  if (!isCurrent()) throw new ProSystemAudioSfuSupersededError();
  hold.releasedAt = Date.now();
  tuneSystemAudioMusicSender(sender);
  log.info(
    `${HELD_FALLBACK_LINE} Released SFU fallback for generation ${hold.generation} ` +
      `(held ${hold.releasedAt - preparedAt} ms)`,
  );
}

/**
 * Reports the released held fallback `descriptor` names as published, once
 * the room committed it (9.0.28): `[ProSysAudioSFU] Published generation N`
 * and the `published` event name only a committed SFU publication. A no-op
 * for any other publisher (still holding, stopped, failed, superseded, an
 * ordinary publish that reported itself, or a repeated call).
 */
export function reportProSystemAudioSfuPublisherCommitted(
  descriptor: ProSystemAudioSfuPublicationDescriptor,
): void {
  const hold = publisherHold;
  const current = publisherDescriptor;
  if (
    !hold ||
    hold.releasedAt === null ||
    !current ||
    descriptorKey(current) !== descriptorKey(descriptor)
  ) {
    return;
  }
  publisherHold = null;
  log.info(`[ProSysAudioSFU] Published generation ${current.generation}`);
  emitEvent({ type: 'publisher-state', state: 'published', descriptor: current });
}

function ensureSubscriberCurrent(epoch: number, pc: RTCPeerConnection): void {
  if (epoch !== subscriberEpoch || subscriberPc !== pc) {
    throw new ProSystemAudioSfuSupersededError();
  }
}

/**
 * Error names a failure line (a subscription's or the held fallback's) may
 * carry: never a message, which can hold ids.
 */
const FAILURE_NAMES: ReadonlySet<string> = new Set([
  'TimeoutError',
  'AbortError',
  'InvalidStateError',
  'InvalidAccessError',
  'OperationError',
  'NotSupportedError',
  'SyntaxError',
  'TypeError',
  'ControlResponseTooLargeError',
]);

function failureCause(error: unknown): string {
  if (isCapabilityChallengeCancelled(error)) return 'capability-cancelled';
  const name =
    typeof error === 'object' && error !== null ? (error as { name?: unknown }).name : null;
  return typeof name === 'string' && FAILURE_NAMES.has(name) ? name : 'Error';
}

/** The step a subscription is in, named in its failure line. */
type SubscribeStage = 'config' | 'session' | 'tracks' | 'offer' | 'answer' | 'renegotiate';

/**
 * One subscription's stage times, counted from when the listener learned of
 * the share (`origin` 'share notice'), or from the subscribe call when no
 * notice came with it. They are read at the steps the subscription already
 * awaits: no timer of their own. `settled` once its ready or failed line is out.
 */
interface SubscribeProgress {
  noticeAt: number;
  origin: 'share notice' | 'subscribe call';
  stage: SubscribeStage;
  marks: string[];
  settled: boolean;
}

function markSubscribe(progress: SubscribeProgress, name: string, next?: SubscribeStage): void {
  progress.marks.push(`${name} ${Date.now() - progress.noticeAt}`);
  if (next) progress.stage = next;
}

/** The one failed line of an attempt that has not settled yet. */
function logSubscribeFailure(
  descriptor: ProSystemAudioSfuPublicationDescriptor,
  progress: SubscribeProgress,
  cause: string,
): void {
  if (progress.settled) return;
  progress.settled = true;
  log.info(
    `[ProSysAudioSFU] Subscription to generation ${descriptor.generation} failed at ` +
      `${progress.stage} ${Date.now() - progress.noticeAt} ms after the ${progress.origin} ` +
      `(${cause}; ${progress.marks.join(', ')})`,
  );
}

/** A subscription refused before its attempt starts: one short line, no ids. */
function refuseSubscribe(generation: number | null, reason: string, message: string): never {
  const subject = generation === null ? 'Subscription' : `Subscription to generation ${generation}`;
  log.info(`[ProSysAudioSFU] ${subject} failed before start (${reason})`);
  throw new TypeError(message);
}

async function performSubscribe(
  descriptor: ProSystemAudioSfuPublicationDescriptor,
  epoch: number,
  signal: AbortSignal,
  progress: SubscribeProgress,
): Promise<void> {
  markSubscribe(progress, 'start');
  // The session does not depend on the TURN configuration, so both start
  // together and the first sound waits only for the slower one.
  const sessionPromise = callRealtime('new-session', {
    correlationId: buildCorrelationId('pro-system-audio-subscriber'),
    signal,
  });
  // Its failure is read where it is awaited below.
  void sessionPromise.catch(() => undefined);
  const rtcConfig = await loadSfuRtcConfig(signal);
  if (epoch !== subscriberEpoch) throw new ProSystemAudioSfuSupersededError();
  markSubscribe(progress, 'config', 'session');
  const pc = new RTCPeerConnection(rtcConfig);
  subscriberPc = pc;
  let disconnected = false;
  pc.addEventListener('connectionstatechange', () => {
    if (subscriberPc !== pc || subscriberDescriptor === null) return;
    if (pc.connectionState === 'disconnected') {
      if (disconnected) return;
      disconnected = true;
      emitEvent({
        type: 'subscriber-state',
        state: 'disconnected',
        descriptor: subscriberDescriptor,
        message: 'PRO system-audio SFU subscriber connection interrupted',
      });
      return;
    }
    if (pc.connectionState === 'connected' && disconnected) {
      disconnected = false;
      emitEvent({
        type: 'subscriber-state',
        state: 'subscribed',
        descriptor: subscriberDescriptor,
      });
      return;
    }
    if (pc.connectionState !== 'failed') return;
    const active = subscriberDescriptor;
    // While the attempt is still in progress its own rejection is silent
    // (the stop below supersedes it), so its failed line is logged here.
    logSubscribeFailure(descriptor, progress, 'connection-failed');
    emitEvent({
      type: 'subscriber-state',
      state: 'failed',
      descriptor: active,
      message: 'PRO system-audio SFU subscriber connection failed',
    });
    stopSubscriberInternal(false);
  });

  const emittedTracks = new Set<string>();

  const emitTrack = (track: MediaStreamTrack, receiver: RTCRtpReceiver, mid?: string | null) => {
    if (track.kind !== 'audio' || subscriberPc !== pc) return;
    const key = track.id;
    if (emittedTracks.has(key)) return;
    if (emittedTracks.size === 0) markSubscribe(progress, 'track');
    emittedTracks.add(key);
    applySystemAudioPlayoutDelay(receiver);
    emitEvent({
      type: 'subscriber-track',
      descriptor,
      track,
      receiver,
      isCurrent: () => epoch === subscriberEpoch && subscriberPc === pc,
    });
    log.info(`[ProSysAudioSFU] Received stereo track (mid=${mid || 'none'})`);
  };

  const emitExistingTracks = () => {
    pc.getTransceivers().forEach((transceiver) => {
      const track = transceiver.receiver.track;
      if (!track || track.kind !== 'audio') return;
      emitTrack(track, transceiver.receiver, transceiver.mid);
    });
  };

  pc.ontrack = (event) => {
    emitTrack(event.track, event.receiver, event.transceiver.mid);
  };

  let localOwned: OwnedRealtimeTracks | null = null;
  try {
    const session = await sessionPromise;
    ensureSubscriberCurrent(epoch, pc);
    assertRealtimeOk(session);
    if (!session.sessionId || !session.sessionOwnerToken) {
      throw new Error('Cloudflare Realtime did not return subscriber ownership credentials');
    }
    markSubscribe(progress, 'session', 'tracks');

    const requested: RealtimeTrack[] = [
      {
        location: 'remote',
        sessionId: descriptor.sessionId,
        trackName: descriptor.track.trackName,
      },
    ];
    const tracksResponse = await callRealtime('tracks-new', {
      sessionId: session.sessionId,
      sessionOwnerToken: session.sessionOwnerToken,
      payload: { tracks: requested },
      signal,
    });
    const mids = (tracksResponse.tracks || [])
      .map((track) => track.mid)
      .filter((mid): mid is string => typeof mid === 'string' && mid.length > 0);
    localOwned = {
      sessionId: session.sessionId,
      sessionOwnerToken: session.sessionOwnerToken,
      mids,
    };
    ensureSubscriberCurrent(epoch, pc);
    assertRealtimeOk(tracksResponse, requested.length);
    const offer = tracksResponse.sessionDescription;
    if (!offer || offer.type !== 'offer') {
      throw new Error('Cloudflare Realtime did not return a subscriber offer');
    }
    markSubscribe(progress, 'tracks', 'offer');
    // Keep Cloudflare's offer authoritative and advertise stereo in the local
    // answer sent back below.
    await pc.setRemoteDescription(offer);
    ensureSubscriberCurrent(epoch, pc);
    markSubscribe(progress, 'offer', 'answer');
    emitExistingTracks();
    const rawAnswer = sessionDescriptionFromInit(await pc.createAnswer());
    const answer = { ...rawAnswer, sdp: forceStereoSdp(rawAnswer.sdp) };
    ensureSubscriberCurrent(epoch, pc);
    await pc.setLocalDescription(answer);
    ensureSubscriberCurrent(epoch, pc);
    markSubscribe(progress, 'answer', 'renegotiate');
    const renegotiate = await callRealtime('renegotiate', {
      sessionId: session.sessionId,
      sessionOwnerToken: session.sessionOwnerToken,
      payload: { sessionDescription: answer },
      signal,
    });
    ensureSubscriberCurrent(epoch, pc);
    assertRealtimeOk(renegotiate);
    emitExistingTracks();

    subscriberOwnedTracks = localOwned;
    subscriberDescriptor = descriptor;
    scheduleSubscriberExpiry(descriptor);
    emitEvent({ type: 'subscriber-state', state: 'subscribed', descriptor });
    log.info(`[ProSysAudioSFU] Subscribed to generation ${descriptor.generation}`);
    markSubscribe(progress, 'subscribed');
    progress.settled = true;
    log.info(
      `[ProSysAudioSFU] Subscription to generation ${descriptor.generation} ready ` +
        `${Date.now() - progress.noticeAt} ms after the ${progress.origin} ` +
        `(${progress.marks.join(', ')})`,
    );
  } catch (error) {
    closeOwnedTracks(localOwned, 'Incomplete subscriber tracks-close failed');
    if (subscriberPc === pc) subscriberPc = null;
    closePeerConnection(pc);
    throw error;
  }
}

/**
 * `timing.noticeAt` is when this listener learned of the share (the service's
 * reception start for the publication; its retries before the first
 * subscription keep it). The subscription's stage line counts from there;
 * without it, from this call, and the line says which.
 */
export function subscribeProSystemAudioSfu(
  value: unknown,
  timing: { noticeAt?: number } = {},
): Promise<void> {
  const descriptor = parseProSystemAudioSfuPublicationDescriptor(value);
  if (!descriptor) {
    refuseSubscribe(null, 'invalid', 'Invalid PRO system-audio SFU publication descriptor');
  }
  const nextKey = descriptorKey(descriptor);
  // A running subscription ends at its own timer. For a new one an unknown
  // server clock is no reason to refuse: the server ends an expired share.
  const isRunning =
    subscriberPc !== null &&
    subscriberDescriptor !== null &&
    descriptorKey(subscriberDescriptor) === nextKey;
  if (!isRunning && (msUntilProRoomDeadline(descriptor.expiresAt) ?? 1) <= 0) {
    refuseSubscribe(
      descriptor.generation,
      'expired',
      'PRO system-audio SFU publication has expired',
    );
  }
  if (subscriberDescriptor) {
    if (descriptor.generation < subscriberDescriptor.generation) {
      refuseSubscribe(
        descriptor.generation,
        'stale-generation',
        'Stale PRO system-audio SFU publication generation',
      );
    }
    const currentKey = descriptorKey(subscriberDescriptor);
    if (descriptor.generation === subscriberDescriptor.generation && nextKey !== currentKey) {
      refuseSubscribe(
        descriptor.generation,
        'conflicting-generation',
        'Conflicting PRO system-audio SFU publication generation',
      );
    }
    if (nextKey === currentKey && subscriberPc) {
      scheduleSubscriberExpiry(descriptor);
      return subscriberPromise || Promise.resolve();
    }
  }
  if (subscriberKey === nextKey && subscriberPromise) return subscriberPromise;

  stopSubscriberInternal(false);
  const epoch = subscriberEpoch;
  const abortController = new AbortController();
  subscriberAbortController = abortController;
  subscriberKey = nextKey;
  subscriberDescriptor = descriptor;
  emitEvent({ type: 'subscriber-state', state: 'subscribing', descriptor });
  const now = Date.now();
  const noticed =
    typeof timing.noticeAt === 'number' &&
    Number.isFinite(timing.noticeAt) &&
    timing.noticeAt <= now;
  const progress: SubscribeProgress = {
    noticeAt: noticed ? (timing.noticeAt as number) : now,
    origin: noticed ? 'share notice' : 'subscribe call',
    stage: 'config',
    marks: [],
    settled: false,
  };
  const promise = performSubscribe(descriptor, epoch, abortController.signal, progress)
    .catch((error) => {
      // Only the attempt that reports `failed`: a stopped or superseded one is silent.
      if (epoch === subscriberEpoch && !(error instanceof ProSystemAudioSfuSupersededError)) {
        logSubscribeFailure(descriptor, progress, failureCause(error));
        emitEvent({
          type: 'subscriber-state',
          state: 'failed',
          descriptor,
          message: publicErrorMessage(error),
        });
        stopSubscriberInternal(false);
      }
      throw error;
    })
    .finally(() => {
      if (epoch === subscriberEpoch && subscriberPromise === promise) {
        subscriberPromise = null;
        if (subscriberAbortController === abortController) subscriberAbortController = null;
      }
    });
  subscriberPromise = promise;
  return promise;
}
