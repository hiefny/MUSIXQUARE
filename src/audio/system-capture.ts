/**
 * MUSIXQUARE — System Audio Capture
 *
 * Captures host system audio via getDisplayMedia and exposes the original
 * audio track for every Standard and PRO delivery transport.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { getState, setState } from '../core/state.ts';
import {
  MAX_SYSTEM_AUDIO_DEVICES,
  MSG,
  SYSTEM_AUDIO_SHARE_LIMIT_MS,
  SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_MS,
  type PlaybackActivityValue,
  type PlaybackModeValue,
} from '../core/constants.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import {
  DEFAULT_SYSTEM_AUDIO_SURFACE,
  normalizeSystemAudioSurface,
  type SystemAudioSurface,
} from '../core/system-audio-profile.ts';
import { t } from '../i18n/index.ts';
import { getAudioContext } from './context.ts';
import { initAudio, getAnalyser, getMasterGain } from './engine.ts';
import { createStereoGain } from './helpers.ts';
import { getTrackPosition, isSelectedFileReady, stopAllMediaAsync } from '../player/transport.ts';
import { getCurrentLoadEpoch, isLatestLoadChoice } from '../player/_state.ts';
import {
  claimPlaybackOwner,
  createSystemAudioTrackMeta,
  getPlaybackModeActivitySnapshot,
  setPlaybackFilePaused,
  setPlaybackIdle,
  setPlaybackTrackMeta,
} from '../player/ownership.ts';
import { broadcast } from '../network/peer.ts';
import { createSystemAudioStartFrame } from '../network/system-audio-start.ts';
import { getSystemAudioShareDeliverySnapshot } from '../network/system-audio-delivery.ts';
import { broadcastSystemMessage } from '../chat/protocol.ts';
import { getQueueItemById } from '../player/queue-model.ts';
import { getStandardHostManualOffsetPlaybackIntent } from '../youtube/standard-host-manual-offset-gate.ts';
import {
  beginPendingBroadcastSuspension,
  discardPendingBroadcastSuspension,
  holdCurrentFileTransfers,
  resumePendingBroadcastSuspension,
} from '../storage/transfer.ts';
import { getRoomContext, isCoordinator } from '../rooms/authority.ts';
import {
  configureSystemAudioCaptureActivityProbe,
  configureSystemAudioCapturedStartProbe,
  configureSystemAudioCaptureStartProbe,
  hasSystemAudioDeviceCapacity,
} from './system-audio-policy.ts';
import type { QueueItemId, SystemAudioStopReason, TrackMeta } from '../types/index.ts';
import {
  beginLocalProSystemAudioLeaseAttempt,
  canPublishProSystemAudioWithCurrentCoordinator,
  getProSystemAudioOwnerDisplayName,
  getProSystemAudioViewState,
  holdProPlaybackRepairForLocalShare,
  oweProPlaybackAfterFailedShareStart,
  publishLocalProSystemAudio,
  releaseLocalProSystemAudioLease,
  restoreProPlaybackAfterSystemAudioRelease,
  type ProSystemAudioLeaseAttempt,
} from '../pro-room/system-audio-bridge.ts';
import { armProRoomDeadline, msUntilProRoomDeadline } from '../pro-room/server-deadline.ts';

// ─── Module State ─────────────────────────────────────────────────

type SystemAudioRoomIdentity = Readonly<{
  kind: 'standard' | 'pro';
  roomId: string | null;
  epoch: number;
  standardPeerId: string | null;
}>;

let _capturedStream: MediaStream | null = null;
let _sourceNode: MediaStreamAudioSourceNode | null = null;
// Retain intermediate graph nodes so cleanupCapture can disconnect every
// connection created by a capture session.
let _stereoUpmix: GainNode | null = null;
let _debugLastCaptureStartedAt = 0;
let _debugLastCaptureStoppedAt = 0;
let _debugLastStartBroadcastAt = 0;
let _debugLastStopBroadcastAt = 0;
let _debugLastStreamsReadyAt = 0;

interface PreSystemAudioState {
  room: SystemAudioRoomIdentity;
  playback: {
    mode: PlaybackModeValue;
    activity: PlaybackActivityValue;
  };
  positionSeconds: number;
  currentTrackMeta: TrackMeta | null;
  claimedSystemAudioTrackMeta: TrackMeta | null;
  queueItemId: QueueItemId | null;
  /** The selection once the replaced media stopped; a change after that is the room's. */
  selectedDuringShare: QueueItemId | null;
  subIndex: number;
}

let _preSysAudioState: PreSystemAudioState | null = null;
// The one start attempt, from the click until it settles. It resolves true
// only once the share is on for the room.
let _captureStartPromise: Promise<boolean> | null = null;
// The surface that attempt captured live audio from, set once the browser's
// share window returns audio and cleared with the slot above.
let _captureStartSurface: SystemAudioSurface | null = null;
// The load epoch the attempt started in, kept with that surface until the
// attempt's own STOP starts a new one. A newer choice before then supersedes
// the attempt, which can then only end once its wait returns, so from that
// moment the surface is no longer reported.
let _captureStartSurfaceLoadEpoch: number | null = null;
let _captureStartEpoch = 0;
let _captureRestoreEpoch = 0;
let _captureRoomKind: 'standard' | 'pro' | null = null;
let _standardMeteredRouteExpiresAt: number | null = null;
let _captureTrackEndedCleanup: (() => void) | null = null;
const SYSTEM_AUDIO_SHARE_LIMIT_TIMER = 'system-audio-host-share-limit';
const SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_TIMER = 'system-audio-host-share-limit-notice';
/** The deadline that needs no other notice: every route change sets the limit again. */
let _shareLimitNoticeDeadline: number | null = null;

function captureSystemAudioRoomIdentity(): SystemAudioRoomIdentity {
  const room = getRoomContext();
  return Object.freeze({
    kind: room.kind,
    roomId:
      room.kind === 'standard'
        ? (room.roomId ?? (getState('network.sessionCode') || null))
        : room.roomId,
    epoch: room.epoch,
    standardPeerId: room.kind === 'standard' ? getState('network.myId') : null,
  });
}

// A start that a stop, a newer playback choice, a room change or an ended
// track supersedes ends without a toast, because the newer state is what the
// person sees. Its info line names the stage and every reason that holds, so
// a shared log shows the ending instead of a gap where the share should be
// (2026-11-18). Some stages check in the same condition that the start is
// still allowed, and a refusal there logs this line too: "device limit" for a
// standard room over its device limit, otherwise "no longer allowed" (a host
// that is no longer the coordinator, or a PRO coordinator that needs an
// update). Such a refusal can show its own toast, which the log does not hold.
// A share window cancelled or failing after a supersession passes the
// browser's error too, and the line carries it in place of the warning.
// After this attempt's own STOP the load epoch moved by its own hand, so the
// stages from there on pass null and leave it out.
function logSupersededStart(
  stage: string,
  startEpoch: number,
  startLoadEpoch: number | null,
  startRoom: Readonly<SystemAudioRoomIdentity>,
  isTrackLive?: () => boolean,
  failure?: unknown,
): void {
  const newerPlayback = startLoadEpoch !== null && !isLatestLoadChoice(startLoadEpoch);
  const reasons: string[] = [];
  if (startEpoch !== _captureStartEpoch) reasons.push('stopped');
  if (newerPlayback) reasons.push('newer playback');
  if (!isCurrentSystemAudioRoom(startRoom)) reasons.push('room changed');
  if (isTrackLive && !isTrackLive()) reasons.push('track ended');
  // A PRO room's lease enforces its device limit, never this local count.
  if (startRoom.kind === 'standard' && !hasSystemAudioDeviceCapacity()) {
    reasons.push('device limit');
  }
  log.info(
    `[SystemAudio] Capture start superseded ${stage}:`,
    reasons.length > 0 ? reasons.join(', ') : 'no longer allowed',
    ...(failure === undefined ? [] : [failure]),
  );
}

function isCurrentSystemAudioRoom(expected: Readonly<SystemAudioRoomIdentity>): boolean {
  const current = getRoomContext();
  const currentRoomId =
    current.kind === 'standard'
      ? (current.roomId ?? (getState('network.sessionCode') || null))
      : current.roomId;
  return (
    current.kind === expected.kind &&
    currentRoomId === expected.roomId &&
    current.epoch === expected.epoch &&
    (expected.kind !== 'standard' || getState('network.myId') === expected.standardPeerId)
  );
}

function restoreRejectedPendingCapture(snapshot: Readonly<PreSystemAudioState>): boolean {
  if (
    _preSysAudioState !== snapshot ||
    snapshot.room.kind !== 'standard' ||
    !isCurrentSystemAudioRoom(snapshot.room) ||
    !isCoordinator()
  ) {
    return false;
  }

  const selectedQueueItemId = getState('playlist.currentQueueItemId');
  const currentTrackMeta = getState('player.currentTrackMeta');
  const capturedMetaQueueItemId = snapshot.currentTrackMeta?.queueItemId;
  if (
    selectedQueueItemId !== snapshot.queueItemId ||
    (capturedMetaQueueItemId !== undefined &&
      currentTrackMeta?.queueItemId !== undefined &&
      currentTrackMeta.queueItemId !== capturedMetaQueueItemId)
  ) {
    // A successor already owns the visible selection.
    return false;
  }

  restorePreSystemAudioPlaybackState(snapshot);
  return true;
}

/**
 * A PRO start that ends without a share after its own STOP. The room went on
 * playing, so its checkpoint is owed to this device; until that is applied, a
 * file shows as after a share's end: its title, paused where it stopped.
 */
function returnToProRoomPlayback(snapshot: Readonly<PreSystemAudioState>): void {
  const attemptOwnedMeta =
    snapshot.claimedSystemAudioTrackMeta ?? snapshot.currentTrackMeta ?? null;
  // A successor already owns the visible selection.
  if (getState('player.currentTrackMeta') !== attemptOwnedMeta) return;
  setPlaybackTrackMeta(null);
  if (!isCurrentSystemAudioRoom(snapshot.room)) {
    setPlaybackIdle();
    return;
  }
  oweProPlaybackAfterFailedShareStart();
  restorePreSystemAudioPlaybackState(snapshot);
}

interface ProLeaseAttempt {
  owner: ProSystemAudioLeaseAttempt;
  result: Promise<{ ok: true } | { ok: false; error: unknown }>;
  /**
   * The release this start began, if it began one. It settles once the room
   * has answered it, or the request has failed, and never rejects.
   */
  released: Promise<void> | null;
}

function showSystemAudioDeviceLimit(): void {
  bus.emit('ui:show-toast', t('system_audio.device_limit', { count: MAX_SYSTEM_AUDIO_DEVICES }));
}

function discardPendingCapture(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

function beginProLeaseAttempt(): ProLeaseAttempt {
  const owner = beginLocalProSystemAudioLeaseAttempt();
  // Convert rejection to data immediately. The native picker can remain open
  // after the request finishes, and an unobserved rejected Promise would
  // otherwise surface as a browser-level unhandled rejection.
  return {
    owner,
    result: owner.result.then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    ),
    released: null,
  };
}

/** The lease this start goes on with: taken again when the share window outlasted it. */
async function confirmProLease(
  attempt: ProLeaseAttempt,
): Promise<Awaited<ProLeaseAttempt['result']>> {
  const result = await attempt.result;
  if (!result.ok) return result;
  try {
    await attempt.owner.confirmClaim();
    return result;
  } catch (error) {
    releaseProLeaseAttempt(attempt);
    return { ok: false, error };
  }
}

function releaseProLeaseAttempt(attempt: ProLeaseAttempt | null): void {
  if (!attempt) return;
  // releaseIfCurrent is one flight per attempt; keep its end for the start.
  attempt.released ??= attempt.owner.releaseIfCurrent().then(
    () => undefined,
    () => undefined,
  );
}

/**
 * The browser rejects with NotAllowedError both when the person closes the
 * share window and when the operating system blocks screen capture; Chromium
 * tells the second one apart only in its message. Every other rejection is a
 * failure, never a choice.
 */
function isShareWindowCancelled(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    error.name === 'NotAllowedError' &&
    !/\bby system\b/i.test(error.message)
  );
}

function showSystemAudioStartFailed(): void {
  bus.emit('ui:show-toast', t('system_audio.pro_publish_failed'));
}

/** Without an error, the lease the room already holds refused the start. */
function showProLeaseFailure(error?: unknown): void {
  const view = getProSystemAudioViewState();
  // This device can hold the lease itself: a start that just failed, or a share
  // the room has not heard the end of yet. Never name this person as the sharer.
  const ownerName = view.isLocalOwner ? null : getProSystemAudioOwnerDisplayName();
  if (view.phase === 'live' && ownerName) {
    bus.emit('ui:show-toast', t('system_audio.owner_active', { name: ownerName }));
    return;
  }
  if (view.phase === 'preparing' && ownerName) {
    bus.emit('ui:show-toast', t('system_audio.owner_preparing', { name: ownerName }));
    return;
  }
  if (error === undefined && view.isLocalOwner) {
    bus.emit('ui:show-toast', t('system_audio.pro_releasing'));
    return;
  }
  const code = error instanceof Error ? error.message : String(error ?? '');
  if (code.includes('DEVICE_LIMIT')) {
    showSystemAudioDeviceLimit();
    return;
  }
  showSystemAudioStartFailed();
}

function stopShareAtLimit(): void {
  if (!_capturedStream) return;
  log.info('[SystemAudio] Host share duration limit reached');
  bus.emit('system-audio:stop', { reason: 'duration-limit' });
}

function showShareLimitNotice(lateMs: number): void {
  // After the computer slept, the time the notice names is no longer true.
  if (!_capturedStream || lateMs > 60_000) return;
  bus.emit('ui:show-toast', t('system_audio.duration_limit_soon'));
}

function startStandardSystemAudioShareLimitTimer(expiresAt: number): void {
  const remainingMs = Math.max(0, Math.min(SYSTEM_AUDIO_SHARE_LIMIT_MS, expiresAt - Date.now()));
  setManagedTimer(SYSTEM_AUDIO_SHARE_LIMIT_TIMER, stopShareAtLimit, remainingMs);
  if (_shareLimitNoticeDeadline === expiresAt) return;
  _shareLimitNoticeDeadline = expiresAt;
  clearManagedTimer(SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_TIMER);
  const noticeDelayMs = remainingMs - SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_MS;
  if (noticeDelayMs <= 0) return;
  const noticeAt = Date.now() + noticeDelayMs;
  setManagedTimer(
    SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_TIMER,
    () => showShareLimitNotice(Date.now() - noticeAt),
    noticeDelayMs,
  );
}

/** The PRO room server sets this deadline, so its clock measures it and the notice before it. */
function startProSystemAudioShareLimitTimer(liveExpiresAt: number): void {
  armProRoomDeadline(
    SYSTEM_AUDIO_SHARE_LIMIT_TIMER,
    liveExpiresAt,
    SYSTEM_AUDIO_SHARE_LIMIT_MS,
    stopShareAtLimit,
  );
  if (_shareLimitNoticeDeadline === liveExpiresAt) return;
  const noticeAt = liveExpiresAt - SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_MS;
  armProRoomDeadline(
    SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_TIMER,
    noticeAt,
    SYSTEM_AUDIO_SHARE_LIMIT_MS - SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_MS,
    () => {
      _shareLimitNoticeDeadline = liveExpiresAt;
      showShareLimitNotice(-(msUntilProRoomDeadline(noticeAt) ?? 0));
    },
  );
}

function clearSystemAudioShareLimitTimer(): void {
  clearManagedTimer(SYSTEM_AUDIO_SHARE_LIMIT_TIMER);
  clearManagedTimer(SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_TIMER);
  _shareLimitNoticeDeadline = null;
}

function syncProSystemAudioShareLimitTimer(): void {
  if (_captureRoomKind !== 'pro' || !_capturedStream) return;
  const view = getProSystemAudioViewState();
  const publication = view.publication;
  if (
    view.phase === 'live' &&
    view.isLocalOwner &&
    publication &&
    'sessionId' in publication &&
    view.liveExpiresAt !== null
  ) {
    startProSystemAudioShareLimitTimer(view.liveExpiresAt);
    return;
  }
  // PRO LAN-direct uses Cloudflare only for authority/signaling and carries
  // no metered media packets, so it has no fixed sharing-duration timer.
  clearSystemAudioShareLimitTimer();
}

function syncStandardSystemAudioShareLimitTimer(): void {
  if (_captureRoomKind !== 'standard' || !_capturedStream) return;
  const connectedPeers = getState('network.connectedPeers').filter(
    (peer) => peer.status === 'connected' && peer.conn?.open === true,
  );
  const connectedPeerIds = new Set(connectedPeers.map((peer) => peer.id));
  const hasMeteredOrUnresolvedRoute =
    getSystemAudioShareDeliverySnapshot().sfuPeerIds.some((peerId) =>
      connectedPeerIds.has(peerId),
    ) || connectedPeers.some((peer) => peer.connectionType !== 'local');
  if (hasMeteredOrUnresolvedRoute) {
    _standardMeteredRouteExpiresAt ??= Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS;
    startStandardSystemAudioShareLimitTimer(_standardMeteredRouteExpiresAt);
    return;
  }
  // A LAN-only direct share never sends media through Cloudflare. Keep the
  // safety cutoff for remote/unknown routes, but do not stop an unmetered LAN
  // session merely because the compatibility timestamp elapsed.
  _standardMeteredRouteExpiresAt = null;
  clearSystemAudioShareLimitTimer();
}

// ─── Public API ───────────────────────────────────────────────────

export function isSystemAudioActive(): boolean {
  return _capturedStream !== null && _capturedStream.active;
}

/** The captured surface while the attempt holding it can still become the share. */
function getCapturedStartSurface(): SystemAudioSurface | null {
  // The attempt makes the same check once its wait returns. No event marks
  // the newer load: the newer track's metadata refreshes the play tab.
  if (
    _captureStartSurfaceLoadEpoch !== null &&
    !isLatestLoadChoice(_captureStartSurfaceLoadEpoch)
  ) {
    return null;
  }
  return _captureStartSurface;
}

// Keep capture state and listener ownership in this module while exposing the
// exact predicate through the acyclic audio-policy boundary.
configureSystemAudioCaptureActivityProbe(isSystemAudioActive);
// The media source picker shows its preparing state from this slot alone and
// hears its end through system-audio:start-settled, emitted only where the
// slot is cleared. Once the attempt holds live audio, the play tab reads its
// surface (cleared with the slot, and no longer reported once a newer load
// supersedes the attempt) and hears that moment through
// system-audio:start-captured.
configureSystemAudioCaptureStartProbe(() => _captureStartPromise !== null);
configureSystemAudioCapturedStartProbe(getCapturedStartSurface);

/**
 * What this device's running share replaced, for a flow that ends the share
 * with a force-stop and puts the previous playback back itself (the demo).
 */
export function getSystemAudioReplacedPlayback(): Readonly<PreSystemAudioState> | null {
  return _capturedStream ? _preSysAudioState : null;
}

/** Return a stream containing the original captured audio track. */
export function getCapturedAudioStream(): MediaStream | null {
  const track = _capturedStream?.getAudioTracks()[0];
  if (!track) return null;
  // Every network transport is a one-original-track contract. Keep that
  // invariant even if a future browser unexpectedly exposes more than one
  // audio track for a display-capture stream.
  return new MediaStream([track]);
}

function describeTrack(track: MediaStreamTrack | undefined): string {
  if (!track) return 'none';
  return `${track.id.slice(0, 8)}:${track.readyState}${track.muted ? ':muted' : ''}`;
}

export function getSystemAudioCaptureDebugSnapshot(): Record<string, unknown> {
  const capturedTracks = _capturedStream?.getAudioTracks() || [];

  return {
    active: isSystemAudioActive(),
    capturedStreamActive: _capturedStream?.active ?? false,
    capturedTracks: capturedTracks.map(describeTrack),
    sourceNode: !!_sourceNode,
    stereoUpmix: !!_stereoUpmix,
    lastCaptureStartedAt: _debugLastCaptureStartedAt,
    lastCaptureStoppedAt: _debugLastCaptureStoppedAt,
    lastStartBroadcastAt: _debugLastStartBroadcastAt,
    lastStopBroadcastAt: _debugLastStopBroadcastAt,
    lastStreamsReadyAt: _debugLastStreamsReadyAt,
  };
}

/**
 * Start system audio capture.
 * MUST be called from a user gesture handler (click event).
 */
export async function startSystemAudioCapture(): Promise<void> {
  if (isSystemAudioActive()) {
    log.warn('[SystemAudio] Already capturing');
    return;
  }
  if (_captureStartPromise) {
    log.warn('[SystemAudio] Capture start already pending');
    return;
  }
  const startRoom = captureSystemAudioRoomIdentity();
  const isProRoom = startRoom.kind === 'pro';
  if (!isProRoom && !isCoordinator()) {
    log.warn('[SystemAudio] Capture start ignored on a non-coordinator device');
    return;
  }

  if (isProRoom) {
    const view = getProSystemAudioViewState();
    if (view.initialized && view.phase !== 'idle') {
      showProLeaseFailure();
      return;
    }
    if (!canPublishProSystemAudioWithCurrentCoordinator()) {
      showSystemAudioStartFailed();
      return;
    }
  }

  // The sharing device counts as one. Refuse before opening the native picker
  // when five devices are already in the room. A PRO room's own lease answer
  // still decides for a list this device believes to be small enough.
  if (!hasSystemAudioDeviceCapacity()) {
    showSystemAudioDeviceLimit();
    return;
  }

  // RO-21 (2026-11-18): this press holds the room's checkpoint re-apply on
  // this device until the start settles, and while the share it starts is
  // live (src/pro-room/runtime.ts). A re-apply that is preparing now is
  // cancelled here, before the load epoch is read below: the new epoch its
  // cancel starts would otherwise come after the read and drop the capture as
  // a newer playback choice when the share window returns.
  if (isProRoom) holdProPlaybackRepairForLocalShare();

  // Both calls begin in this user-activation turn. Waiting for the server
  // before getDisplayMedia would lose the browser's trusted click gesture.
  const proLeaseAttempt = isProRoom ? beginProLeaseAttempt() : null;
  const startEpoch = ++_captureStartEpoch;
  ++_captureRestoreEpoch;
  const startLoadEpoch = getCurrentLoadEpoch();
  const attempt = performSystemAudioCaptureStart(
    startRoom,
    proLeaseAttempt,
    startEpoch,
    startLoadEpoch,
  );
  // Set in the same turn as getDisplayMedia, so the click that emitted the
  // start reads the attempt as soon as the emit returns.
  _captureStartPromise = attempt;
  let started = false;
  try {
    started = await attempt;
  } catch (error) {
    // The share window already closed on a chosen surface, so a setup that
    // throws needs a word. The stop its caller emits says nothing once the
    // capture is gone; a stop or a newer start owns the message instead.
    if (startEpoch === _captureStartEpoch && !_capturedStream) showSystemAudioStartFailed();
    throw error;
  } finally {
    // A PRO start that did not go live released the lease it asked for, and
    // the room holds that lease as preparing until it answers. A press before
    // then would only meet the lease and open nothing, so the attempt, and
    // the picker's preparing label, last until the answer: normally one
    // round trip, each request bounded by the control request deadline.
    if (!started && _captureStartPromise === attempt && proLeaseAttempt?.released) {
      await proLeaseAttempt.released;
    }
    // A stop that cleared the slot already settled this attempt; settle only
    // while it is still ours, so the picker hears each attempt end once.
    if (_captureStartPromise === attempt) {
      _captureStartPromise = null;
      _captureStartSurface = null;
      _captureStartSurfaceLoadEpoch = null;
      bus.emit('system-audio:start-settled', { started });
    }
  }
}

async function performSystemAudioCaptureStart(
  startRoom: Readonly<SystemAudioRoomIdentity>,
  proLeaseAttempt: ProLeaseAttempt | null,
  startEpoch: number,
  startLoadEpoch: number,
): Promise<boolean> {
  // Freeze the file debounce before the native picker opens. The picker can
  // remain open for seconds, far longer than the 300 ms transfer debounce.
  // A rejected pre-teardown start resumes the latest valid payload. After the
  // previous media stop commits, keep the payload parked until the transition
  // either owns system audio or explicitly restores standard-room playback.
  const pendingBroadcastSuspension = beginPendingBroadcastSuspension();
  const pendingBroadcastDisposition = { shouldResume: true };
  try {
    return await performSystemAudioCaptureStartWithSuspendedBroadcast(
      startRoom,
      proLeaseAttempt,
      startEpoch,
      startLoadEpoch,
      () => {
        pendingBroadcastDisposition.shouldResume = false;
      },
      () => {
        pendingBroadcastDisposition.shouldResume = true;
      },
    );
  } finally {
    const canResumeForCurrentAuthority =
      isCurrentSystemAudioRoom(startRoom) &&
      (startRoom.kind === 'pro'
        ? canPublishProSystemAudioWithCurrentCoordinator()
        : isCoordinator());
    if (pendingBroadcastDisposition.shouldResume && canResumeForCurrentAuthority) {
      resumePendingBroadcastSuspension(pendingBroadcastSuspension);
    } else {
      discardPendingBroadcastSuspension(pendingBroadcastSuspension);
    }
  }
}

async function performSystemAudioCaptureStartWithSuspendedBroadcast(
  startRoom: Readonly<SystemAudioRoomIdentity>,
  proLeaseAttempt: ProLeaseAttempt | null,
  startEpoch: number,
  startLoadEpoch: number,
  onPreviousMediaStopped: () => void,
  onPreviousMediaRestored: () => void,
): Promise<boolean> {
  // Resolves true only when the share is on; every other ending is false.
  const isProRoom = startRoom.kind === 'pro';
  let authoritativeSfuLiveExpiresAt: number | null = null;
  // 1. Capture FIRST (user gesture must be synchronous call stack)
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {
        channelCount: 2,
        sampleRate: 48000,
        autoGainControl: false,
        noiseSuppression: false,
        echoCancellation: false,
      },
    });
  } catch (e) {
    releaseProLeaseAttempt(proLeaseAttempt);
    if (startEpoch !== _captureStartEpoch || !isLatestLoadChoice(startLoadEpoch)) {
      logSupersededStart(
        'after the share window was cancelled or failed',
        startEpoch,
        startLoadEpoch,
        startRoom,
        undefined,
        e,
      );
      return false;
    }
    log.warn('[SystemAudio] getDisplayMedia denied or failed:', e);
    if (isShareWindowCancelled(e)) bus.emit('ui:show-toast', t('system_audio.capture_denied'));
    else showSystemAudioStartFailed();
    return false;
  }

  // getDisplayMedia itself is not abortable. stop/leave invalidates the epoch;
  // when the native picker eventually resolves, discard its tracks and release
  // any lease instead of resurrecting a capture after teardown.
  if (startEpoch !== _captureStartEpoch || !isLatestLoadChoice(startLoadEpoch)) {
    logSupersededStart('after the share window', startEpoch, startLoadEpoch, startRoom);
    releaseProLeaseAttempt(proLeaseAttempt);
    discardPendingCapture(stream);
    return false;
  }
  if (!isCurrentSystemAudioRoom(startRoom)) {
    logSupersededStart('after the share window', startEpoch, startLoadEpoch, startRoom);
    releaseProLeaseAttempt(proLeaseAttempt);
    discardPendingCapture(stream);
    return false;
  }

  // Read only the coarse, standardized surface class before stopping video.
  // Never retain the track label, device id, window title, or picker text.
  const videoTracks = stream.getVideoTracks();
  let selectedSurface: SystemAudioSurface = DEFAULT_SYSTEM_AUDIO_SURFACE;
  try {
    const settings = videoTracks[0]?.getSettings() as
      (MediaTrackSettings & { displaySurface?: unknown }) | undefined;
    selectedSurface = normalizeSystemAudioSurface(settings?.displaySurface);
  } catch (error) {
    // Legacy engines and test doubles may reject getSettings(). Surface
    // metadata is optional, but ending every video track is not.
    log.debug('[SystemAudio] Display surface class unavailable:', error);
  }
  // Discard video as soon as the native picker completes. Only the captured
  // audio track belongs in the product graph. One broken track must not leave
  // another capture indicator alive.
  for (const videoTrack of videoTracks) {
    try {
      videoTrack.stop();
    } catch (error) {
      log.debug('[SystemAudio] Failed to stop discarded video track:', error);
    }
  }

  const audioTracks = stream.getAudioTracks();
  if (audioTracks.length === 0) {
    releaseProLeaseAttempt(proLeaseAttempt);
    discardPendingCapture(stream);
    log.warn('[SystemAudio] No audio track');
    // A window may offer no audio switch at all, so asking for it would only
    // repeat the same failure.
    bus.emit(
      'ui:show-toast',
      t(
        selectedSurface === 'window'
          ? 'system_audio.no_audio_window'
          : 'system_audio.no_audio_track',
      ),
    );
    return false;
  }

  const audioTrack = audioTracks[0];
  try {
    audioTrack.contentHint = 'music';
  } catch {
    // Older capture implementations may expose contentHint as read-only.
  }
  let captureTrackEnded = false;
  let trackEndLifecycleCommitted = false;
  let trackEndedListenerAttached = false;
  const detachTrackEndedListener = (): void => {
    if (trackEndedListenerAttached) {
      audioTrack.removeEventListener('ended', onTrackEnded);
      trackEndedListenerAttached = false;
    }
    if (_captureTrackEndedCleanup === detachTrackEndedListener) {
      _captureTrackEndedCleanup = null;
    }
  };
  const onTrackEnded = (): void => {
    captureTrackEnded = true;
    if (!trackEndLifecycleCommitted) return;
    detachTrackEndedListener();
    log.info('[SystemAudio] Audio track ended (user stopped sharing)');
    // Enter the same room-wide lifecycle as the in-app Stop button. Calling
    // stopSystemAudioCapture() directly would leave host media calls, the SFU
    // publication, retry timers, and the frozen delivery policy alive.
    bus.emit('system-audio:stop');
  };
  audioTrack.addEventListener('ended', onTrackEnded);
  trackEndedListenerAttached = true;
  // The track can end after getDisplayMedia resolves but before this
  // continuation attaches its listener. Re-reading readyState closes that
  // otherwise unobservable gap.
  if (audioTrack.readyState === 'ended') onTrackEnded();

  const isSelectedCaptureTrackLive = (): boolean =>
    !captureTrackEnded && audioTrack.readyState === 'live';
  const discardSelectedCapture = (): void => {
    detachTrackEndedListener();
    discardPendingCapture(stream);
  };

  if (!isSelectedCaptureTrackLive()) {
    // Nothing is committed yet, so the track-ended handler logged nothing.
    logSupersededStart(
      'after the share window',
      startEpoch,
      startLoadEpoch,
      startRoom,
      isSelectedCaptureTrackLive,
    );
    releaseProLeaseAttempt(proLeaseAttempt);
    discardSelectedCapture();
    return false;
  }

  // The capture holds live audio and this attempt still owns the slot (the
  // epoch was checked above, with no wait since). The media source picker
  // closes now and the play tab shows the share preparing, while the attempt
  // goes on: the PRO lease and publication, or the standard start. A newer
  // choice before this attempt's own STOP shows the newer track at once, and a
  // later ending settles it as before (owner decision 2026-11-17).
  _captureStartSurface = selectedSurface;
  _captureStartSurfaceLoadEpoch = startLoadEpoch;
  bus.emit('system-audio:start-captured');

  if (isProRoom) {
    const leaseResult = await confirmProLease(proLeaseAttempt!);
    if (
      startEpoch !== _captureStartEpoch ||
      !isLatestLoadChoice(startLoadEpoch) ||
      !isCurrentSystemAudioRoom(startRoom) ||
      !isSelectedCaptureTrackLive()
    ) {
      logSupersededStart(
        'after the room lease',
        startEpoch,
        startLoadEpoch,
        startRoom,
        isSelectedCaptureTrackLive,
      );
      discardSelectedCapture();
      if (leaseResult.ok) releaseProLeaseAttempt(proLeaseAttempt);
      return false;
    }
    if (!leaseResult.ok) {
      discardSelectedCapture();
      await refreshProLeaseFailure(leaseResult.error);
      return false;
    }
    if (!canPublishProSystemAudioWithCurrentCoordinator()) {
      discardSelectedCapture();
      releaseProLeaseAttempt(proLeaseAttempt);
      showSystemAudioStartFailed();
      return false;
    }
  }

  // A fifth device can connect while the browser's native picker is open.
  // Standard rooms enforce locally; PRO rooms use the authoritative lease.
  if (
    !isCurrentSystemAudioRoom(startRoom) ||
    (!isProRoom && (!isCoordinator() || !hasSystemAudioDeviceCapacity()))
  ) {
    logSupersededStart('before audio setup', startEpoch, startLoadEpoch, startRoom);
    discardSelectedCapture();
    if (isProRoom) releaseProLeaseAttempt(proLeaseAttempt);
    if (!isProRoom && !hasSystemAudioDeviceCapacity()) showSystemAudioDeviceLimit();
    return false;
  }

  // Initialize before snapshotting/stopping the current track. This leaves
  // the existing playback untouched if audio setup fails or capacity changes
  // during the asynchronous initialization step.
  try {
    await initAudio();
  } catch (error) {
    discardSelectedCapture();
    if (isProRoom) releaseProLeaseAttempt(proLeaseAttempt);
    if (
      startEpoch !== _captureStartEpoch ||
      !isLatestLoadChoice(startLoadEpoch) ||
      !isCurrentSystemAudioRoom(startRoom)
    ) {
      logSupersededStart('during audio setup', startEpoch, startLoadEpoch, startRoom);
      return false;
    }
    throw error;
  }

  // The picker may already be closed while audio initialization is still
  // waiting for the context. A newer playlist/demo choice owns playback even
  // though no captured stream exists yet for transport's force-stop probe. A
  // standard queue that moved on by itself is no such choice: the STOP below
  // ends that load, and the share starts.
  // Check the shared load epoch only before our own STOP advances it.
  if (
    startEpoch !== _captureStartEpoch ||
    !isLatestLoadChoice(startLoadEpoch) ||
    !isCurrentSystemAudioRoom(startRoom) ||
    !isSelectedCaptureTrackLive()
  ) {
    logSupersededStart(
      'after audio setup',
      startEpoch,
      startLoadEpoch,
      startRoom,
      isSelectedCaptureTrackLive,
    );
    discardSelectedCapture();
    if (isProRoom) releaseProLeaseAttempt(proLeaseAttempt);
    return false;
  }

  if (!isProRoom && (!isCoordinator() || !hasSystemAudioDeviceCapacity())) {
    discardSelectedCapture();
    if (!hasSystemAudioDeviceCapacity()) showSystemAudioDeviceLimit();
    return false;
  }
  if (isProRoom && !canPublishProSystemAudioWithCurrentCoordinator()) {
    discardSelectedCapture();
    releaseProLeaseAttempt(proLeaseAttempt);
    showSystemAudioStartFailed();
    return false;
  }

  // 2. Save previous state
  // Capture stable identity instead of an array position: the occurrence may
  // move while system audio is active, while stopAllMedia preserves its ID.
  const playback = getPlaybackModeActivitySnapshot();
  if (!isProRoom && playback.mode === 'youtube') {
    // A local manual-sync rendezvous temporarily pauses the iframe while the
    // room still plays. Preserve its current user intent before teardown
    // retires the transaction; PRO restoration uses the server checkpoint.
    const playing = getStandardHostManualOffsetPlaybackIntent();
    if (playing !== null) playback.activity = playing ? 'playing' : 'paused';
  }
  // A loaded file that waits for its first Play comes back like a paused one.
  if (playback.mode === 'file' && playback.activity === 'pending' && isSelectedFileReady()) {
    playback.activity = 'paused';
  }
  const rawPositionSeconds =
    playback.activity === 'playing' || playback.activity === 'paused'
      ? getTrackPosition()
      : getState('player.pausedAt');
  const preSysAudioState: PreSystemAudioState = {
    room: startRoom,
    playback,
    positionSeconds: Number.isFinite(rawPositionSeconds) ? Math.max(0, rawPositionSeconds) : 0,
    currentTrackMeta: getState('player.currentTrackMeta'),
    claimedSystemAudioTrackMeta: null,
    queueItemId: getState('playlist.currentQueueItemId'),
    selectedDuringShare: getState('playlist.currentQueueItemId'),
    subIndex: getState('youtube.currentSubIndex'),
  };
  _preSysAudioState = preSysAudioState;

  const discardPendingStart = (): void => {
    // A force-stop can release the pending-start slot and allow a newer start
    // while this teardown is still awaiting. Never erase that successor's
    // snapshot when the stale continuation eventually settles.
    if (_preSysAudioState === preSysAudioState) _preSysAudioState = null;
    discardSelectedCapture();
    if (isProRoom) releaseProLeaseAttempt(proLeaseAttempt);
  };
  const abortPreparedStart = (): void => {
    if (abortPreparedCapture(preSysAudioState)) onPreviousMediaRestored();
  };

  // 3. Stop all current media
  // This STOP starts a new load epoch itself, and once the capture holds the
  // stream a newer load force-stops it, so the surface stops following the
  // epoch the attempt started in. The attempt still owns the slot (checked
  // above after audio initialization, with no wait since).
  _captureStartSurfaceLoadEpoch = null;
  let stoppedPreviousMedia: boolean;
  try {
    stoppedPreviousMedia = await stopAllMediaAsync({
      silent: true,
      cancelInFlight: true,
    });
  } catch (error) {
    // The STOP contract did not commit. Release the native picker stream and
    // any PRO preparing lease while leaving the parked file eligible to
    // resume under the still-current room authority.
    discardPendingStart();
    throw error;
  }
  if (!stoppedPreviousMedia) {
    discardPendingStart();
    return false;
  }
  // The previous media transition committed, so the parked file payload must
  // remain held while system audio prepares. Settlement is deferred because
  // a same-room standard rejection can still restore this exact file.
  onPreviousMediaStopped();
  // Stopping a video can report its end and clear the selection by itself.
  preSysAudioState.selectedDuringShare = getState('playlist.currentQueueItemId');

  // stopAllMediaAsync can wait for a renderer teardown. During that boundary
  // the user may cancel sharing, leave/switch rooms, lose coordinator
  // authority, or exceed the standard-room device limit. Revalidate every
  // start precondition before publishing any graph or playback ownership.
  const roomStillCurrent = isCurrentSystemAudioRoom(startRoom);
  const standardStillAuthorized = isProRoom || (isCoordinator() && hasSystemAudioDeviceCapacity());
  const proStillAuthorized = !isProRoom || canPublishProSystemAudioWithCurrentCoordinator();
  const captureTrackStillLive = isSelectedCaptureTrackLive();
  if (
    startEpoch !== _captureStartEpoch ||
    !roomStillCurrent ||
    !standardStillAuthorized ||
    !proStillAuthorized ||
    !captureTrackStillLive
  ) {
    logSupersededStart(
      'after stopping the previous media',
      startEpoch,
      null,
      startRoom,
      isSelectedCaptureTrackLive,
    );
    // A force-stop, room transition or coordinator change transfers ownership
    // and must not resurrect local media. A same-room standard coordinator
    // rejected solely by the device limit can safely repair the exact STOP it
    // already published, and a PRO room's checkpoint is owed to this device.
    const restoreRejectedStart =
      !isProRoom &&
      startEpoch === _captureStartEpoch &&
      roomStillCurrent &&
      isCoordinator() &&
      (!hasSystemAudioDeviceCapacity() || !captureTrackStillLive);
    if (restoreRejectedStart) {
      if (restoreRejectedPendingCapture(preSysAudioState)) onPreviousMediaRestored();
    } else if (isProRoom && _preSysAudioState === preSysAudioState) {
      returnToProRoomPlayback(preSysAudioState);
    }
    discardPendingStart();
    if (startEpoch === _captureStartEpoch && roomStillCurrent) {
      if (!isProRoom && !hasSystemAudioDeviceCapacity()) {
        showSystemAudioDeviceLimit();
      } else if (isProRoom && !proStillAuthorized) {
        showSystemAudioStartFailed();
      }
    }
    return false;
  }

  // Claim cleanup ownership before constructing the graph. WebAudio node
  // factories and connect() may still throw (for example after a device or
  // context transition), and that failure must stop the native track and
  // repair the exact standard-room STOP that already committed.
  _capturedStream = stream;
  _captureTrackEndedCleanup = detachTrackEndedListener;
  _captureRoomKind = isProRoom ? 'pro' : 'standard';
  _standardMeteredRouteExpiresAt = null;
  _debugLastCaptureStartedAt = Date.now();

  try {
    // 3.5 UI only: the settings screen shows Center (channelMode unchanged)
    bus.emit('system-audio:capture-changed');

    // 4. Audio was initialized before changing the previous playback state.
    const ctx = getAudioContext();
    _sourceNode = ctx.createMediaStreamSource(stream);

    // 5. Local graph: local output stays muted (step 6), so the capture only
    // feeds the visualizer analyser. Bypassing the widener leaves the effects
    // chain without input, so it flushes and idles for the whole share, while
    // every network transport still sends the untouched native capture track.
    // The 0.5 gain matches the level the default-width widener delivered.
    _stereoUpmix = createStereoGain();
    const stereoUpmix = _stereoUpmix;
    stereoUpmix.gain.value = 0.5;
    _sourceNode.connect(stereoUpmix);

    const analyser = getAnalyser();
    if (!analyser) {
      log.error('[SystemAudio] No analyser found');
      abortPreparedStart();
      if (isProRoom) releaseProLeaseAttempt(proLeaseAttempt);
      showSystemAudioStartFailed();
      return false;
    }
    stereoUpmix.connect(analyser);
  } catch (error) {
    abortPreparedStart();
    if (isProRoom) releaseProLeaseAttempt(proLeaseAttempt);
    throw error;
  }

  // 6. Host mute local (always mute — avoid double audio)
  muteLocalOutput(true);

  // 7. Update state
  // System audio is a real playback experience. Once it has successfully
  // started, later playlist clicks should behave like post-first-use actions
  // instead of falling back to the initial "ready, press Play" cue flow.
  setState('player.isFirstTrackLoad', false);
  const systemAudioTrackMeta = createSystemAudioTrackMeta('sharing', undefined, selectedSurface);
  preSysAudioState.claimedSystemAudioTrackMeta = systemAudioTrackMeta;
  claimPlaybackOwner('system-audio', { currentTrackMeta: systemAudioTrackMeta });

  // No dead native track may become observable as an active room share. This
  // is the final common check after graph preparation and immediately before
  // either publication path commits.
  if (
    startEpoch !== _captureStartEpoch ||
    !isCurrentSystemAudioRoom(startRoom) ||
    !isSelectedCaptureTrackLive()
  ) {
    logSupersededStart(
      'before publication',
      startEpoch,
      null,
      startRoom,
      isSelectedCaptureTrackLive,
    );
    abortPreparedStart();
    if (isProRoom) releaseProLeaseAttempt(proLeaseAttempt);
    return false;
  }
  // 8. Standard rooms keep their bounded direct/SFU hybrid. PRO rooms publish
  // role-independently: prepare LAN-direct when eligible, otherwise SFU, and
  // commit the selected route through the server-authoritative lease state.
  if (isProRoom) {
    try {
      if (!canPublishProSystemAudioWithCurrentCoordinator()) {
        throw new Error('PRO_SYSTEM_AUDIO_COORDINATOR_UPDATE_REQUIRED');
      }
      const track = _capturedStream?.getAudioTracks()[0];
      if (!track) throw new Error('PRO_SYSTEM_AUDIO_TRACK_UNAVAILABLE');
      const liveState = await publishLocalProSystemAudio(track);
      if (startEpoch !== _captureStartEpoch) {
        logSupersededStart('during publication', startEpoch, null, startRoom);
        releaseProLeaseAttempt(proLeaseAttempt);
        return false;
      }
      if (
        !isCurrentSystemAudioRoom(startRoom) ||
        !isSelectedCaptureTrackLive() ||
        !canPublishProSystemAudioWithCurrentCoordinator()
      ) {
        logSupersededStart(
          'during publication',
          startEpoch,
          null,
          startRoom,
          isSelectedCaptureTrackLive,
        );
        abortPreparedStart();
        releaseProLeaseAttempt(proLeaseAttempt);
        return false;
      }
      trackEndLifecycleCommitted = true;
      authoritativeSfuLiveExpiresAt =
        liveState.status === 'live' && 'sessionId' in liveState.publication
          ? liveState.liveExpiresAt
          : null;
    } catch (error) {
      if (startEpoch !== _captureStartEpoch) {
        logSupersededStart('during publication', startEpoch, null, startRoom);
        releaseProLeaseAttempt(proLeaseAttempt);
        return false;
      }
      if (!isCurrentSystemAudioRoom(startRoom) || !isSelectedCaptureTrackLive()) {
        logSupersededStart(
          'during publication',
          startEpoch,
          null,
          startRoom,
          isSelectedCaptureTrackLive,
        );
        abortPreparedStart();
        releaseProLeaseAttempt(proLeaseAttempt);
        return false;
      }
      log.warn('[SystemAudio] PRO publication failed:', error);
      abortPreparedStart();
      releaseProLeaseAttempt(proLeaseAttempt);
      showProLeaseFailure(error);
      return false;
    }
  } else {
    if (!isCoordinator() || !hasSystemAudioDeviceCapacity() || !isSelectedCaptureTrackLive()) {
      logSupersededStart(
        'during publication',
        startEpoch,
        null,
        startRoom,
        isSelectedCaptureTrackLive,
      );
      abortPreparedStart();
      return false;
    }
    trackEndLifecycleCommitted = true;
    _debugLastStartBroadcastAt = Date.now();
    broadcast(createSystemAudioStartFrame(selectedSurface));
    holdCurrentFileTransfers();
    _debugLastStreamsReadyAt = Date.now();
    bus.emit('system-audio:streams-ready');
    broadcastSystemMessage('chat.system_audio_started_system_message');
  }
  if (!isProRoom) {
    syncStandardSystemAudioShareLimitTimer();
  } else if (authoritativeSfuLiveExpiresAt !== null) {
    startProSystemAudioShareLimitTimer(authoritativeSfuLiveExpiresAt);
  } else {
    clearSystemAudioShareLimitTimer();
  }

  // 9. Advisory toast — latency is unavoidable, and the host's
  // desktop speakers would otherwise drown out the distributed feed.
  bus.emit('ui:show-toast', t('system_audio.started'));

  // 10. Start visualizer
  bus.emit('visualizer:start');

  log.info('[SystemAudio] Capture started (stereo-stream)');
  return true;
}

/**
 * Stop system audio capture.
 *
 * `restore` controls whether the pre-share playback snapshot is restored.
 * Explicit user stops and error cleanup restore by default. Transition and
 * teardown callers pass `restore:false` because another playback flow already
 * owns the target state; restoring the snapshot would overwrite that flow.
 */
function stopSystemAudioCapture(opts?: {
  restore?: boolean;
  reason?: SystemAudioStopReason;
}): void {
  clearSystemAudioShareLimitTimer();
  const startWasPending = _captureStartPromise !== null;
  const shouldRestore = opts?.restore ?? true;
  if (startWasPending && shouldRestore && _preSysAudioState?.room.kind === 'pro') {
    // A Stop while the start prepares, after its own STOP of the media. With
    // the capture held, the restore below shows what was stopped.
    if (_capturedStream) oweProPlaybackAfterFailedShareStart();
    else returnToProRoomPlayback(_preSysAudioState);
  }
  if (isSystemAudioActive() || _capturedStream || startWasPending) ++_captureRestoreEpoch;
  ++_captureStartEpoch;
  _captureStartPromise = null;
  _captureStartSurface = null;
  _captureStartSurfaceLoadEpoch = null;
  // Clearing the slot ends the attempt for the picker now, even though its
  // native picker or PRO request may settle later; that late result is thrown
  // away and its own finally no longer owns the slot, so it stays quiet.
  if (startWasPending) bus.emit('system-audio:start-settled', { started: false });
  if (!isSystemAudioActive() && !_capturedStream) {
    // A pending start may already have snapshotted the previous owner while
    // awaiting renderer teardown. Its local snapshot remains identity-guarded,
    // so clearing this global slot cannot clobber a later start.
    _preSysAudioState = null;
    return;
  }
  const captureRoomKind = _captureRoomKind;

  _debugLastStopBroadcastAt = Date.now();
  if (captureRoomKind === 'pro') {
    if (shouldRestore && _preSysAudioState) {
      const room = _preSysAudioState.room;
      const restoreEpoch = _captureRestoreEpoch;
      restoreProPlaybackAfterSystemAudioRelease(
        () => restoreEpoch === _captureRestoreEpoch && isCurrentSystemAudioRoom(room),
      );
    }
    void releaseLocalProSystemAudioLease().catch((error) => {
      log.debug('[SystemAudio] PRO lease release failed:', error);
    });
  } else {
    broadcast({ type: MSG.SYSTEM_AUDIO_STOP });
    broadcastSystemMessage('chat.system_audio_stopped_system_message');
  }
  cleanupCapture();
  _captureRoomKind = null;
  muteLocalOutput(false);

  const resumes = _preSysAudioState !== null && resumesPlaybackAfterShare(_preSysAudioState);
  if (shouldRestore && _preSysAudioState) {
    restorePreSystemAudioPlaybackState(_preSysAudioState);
  } else if (shouldRestore) {
    setPlaybackTrackMeta(null);
    setPlaybackIdle();
  } else {
    // Transition teardown: release system-audio ownership so the caller's
    // flow (play()/youtube:load) can claim the next mode — but do NOT touch
    // currentTrackMeta: the in-progress selection (e.g. playTrack) already
    // set the new track's meta before reaching us.
    setPlaybackIdle();
  }
  // Discard the snapshot in every path — a stale snapshot surviving a
  // transition would leak into a later explicit stop.
  _preSysAudioState = null;

  // No toast on a force-stop transition: another flow's own UI takes over
  // immediately. Only a video that really goes on is announced as playing.
  if (shouldRestore) {
    const message =
      opts?.reason === 'device-limit'
        ? t('system_audio.device_limit_stopped', { count: MAX_SYSTEM_AUDIO_DEVICES })
        : opts?.reason === 'duration-limit'
          ? t('system_audio.duration_limit_stopped')
          : opts?.reason === 'owner-lost'
            ? t('system_audio.owner_only_stopped')
            : opts?.reason === 'connection-lost'
              ? t('system_audio.connection_lost_stopped')
              : t(resumes ? 'system_audio.stopped' : 'system_audio.ended');
    bus.emit('ui:show-toast', message);
  }
  _debugLastCaptureStoppedAt = Date.now();
  log.info('[SystemAudio] Capture stopped');
}

/**
 * Whether the restore below starts playback by itself. Only a YouTube item that
 * was playing goes on; a file comes back paused in every room.
 */
function resumesPlaybackAfterShare(snapshot: PreSystemAudioState): boolean {
  const { mode, activity } = snapshot.playback;
  return (
    mode === 'youtube' &&
    activity === 'playing' &&
    snapshot.selectedDuringShare === getState('playlist.currentQueueItemId')
  );
}

export function restorePreSystemAudioPlaybackState(snapshot: PreSystemAudioState): void {
  if (snapshot.selectedDuringShare !== getState('playlist.currentQueueItemId')) {
    // The replaced track left the selection during the share.
    setState('player.pausedAt', 0);
    setPlaybackTrackMeta(null);
    setPlaybackIdle();
    return;
  }

  if (snapshot.room.kind === 'pro' && snapshot.playback.mode === 'youtube') {
    // The server checkpoint (not this pre-share position) owns PRO YouTube.
    // Resume through participant-local reconciliation after confirmed release.
    setPlaybackIdle();
    return;
  }

  setState('player.pausedAt', snapshot.positionSeconds);
  setPlaybackTrackMeta(snapshot.currentTrackMeta ?? null);

  // YouTube was playing: restore through the room-wide YouTube command path.
  if (snapshot.playback.mode === 'youtube') {
    const meta = snapshot.currentTrackMeta;
    const queueItemId = snapshot.queueItemId ?? meta?.queueItemId ?? null;
    const item = getQueueItemById(queueItemId);
    const videoId = meta?.videoId || item?.videoId || null;
    const playlistId = meta?.playlistId || item?.playlistId || null;
    if (queueItemId && (videoId || playlistId)) {
      bus.emit('youtube:restore-room-playback', {
        videoId,
        playlistId,
        name: meta?.name || meta?.title || item?.name || item?.title || null,
        queueItemId,
        autoplay: snapshot.playback.activity === 'playing',
        positionSeconds: snapshot.positionSeconds,
        subIndex: snapshot.subIndex,
      });
    } else {
      setPlaybackFilePaused();
    }
    return;
  }

  if (snapshot.playback.activity === 'playing' || snapshot.playback.activity === 'paused') {
    setPlaybackFilePaused();
    if (
      snapshot.room.kind === 'standard' &&
      isCurrentSystemAudioRoom(snapshot.room) &&
      isCoordinator() &&
      snapshot.queueItemId
    ) {
      // Guests were transitioned to 0 before system audio took ownership.
      // Restore the exact live checkpoint captured immediately before STOP.
      broadcast({
        type: MSG.PAUSE,
        time: snapshot.positionSeconds,
        queueItemId: snapshot.queueItemId,
        reason: 'seek',
      });
    }
  } else {
    setPlaybackIdle();
  }
}

function muteLocalOutput(mute: boolean): void {
  try {
    const masterGain = getMasterGain();
    if (!masterGain) return;
    const ctx = getAudioContext();
    if (mute) masterGain.disconnect(ctx.destination);
    else masterGain.connect(ctx.destination);
  } catch (e) {
    log.debug('[SystemAudio] mute/unmute error:', e);
  }
}

// ─── Internals ────────────────────────────────────────────────────

function cleanupCapture(): void {
  _standardMeteredRouteExpiresAt = null;
  // Detach before stopping the native track so cleanup cannot recursively
  // re-enter the shared stop lifecycle in browsers that report stop as ended.
  const cleanupTrackEnded = _captureTrackEndedCleanup;
  _captureTrackEndedCleanup = null;
  cleanupTrackEnded?.();
  if (_sourceNode) {
    try {
      _sourceNode.disconnect();
    } catch {
      /* noop */
    }
    _sourceNode = null;
  }
  // Disconnect every intermediate node retained for this capture session,
  // including the upmix's visualizer connection to the analyser.
  if (_stereoUpmix) {
    try {
      _stereoUpmix.disconnect();
    } catch {
      /* noop */
    }
    _stereoUpmix = null;
  }
  if (_capturedStream) {
    for (const track of _capturedStream.getTracks()) track.stop();
    _capturedStream = null;
    // Every ending passes here, a transition's force-stop included.
    bus.emit('system-audio:capture-changed');
  }
}

function abortPreparedCapture(snapshot: Readonly<PreSystemAudioState>): boolean {
  let restoredPreviousMedia = false;
  clearSystemAudioShareLimitTimer();
  cleanupCapture();
  _captureRoomKind = null;
  muteLocalOutput(false);
  if (_preSysAudioState === snapshot) {
    if (snapshot.room.kind === 'pro') {
      // PRO playback truth is server-authoritative: a local-only rollback
      // (file or YouTube) would fork this device from the room, so it is no
      // restored media of this start.
      returnToProRoomPlayback(snapshot);
    } else {
      restorePreSystemAudioPlaybackState(snapshot);
      restoredPreviousMedia = true;
    }
    _preSysAudioState = null;
  } else if (!isSystemAudioActive()) {
    setPlaybackIdle();
  }
  return restoredPreviousMedia;
}

async function refreshProLeaseFailure(error: unknown): Promise<void> {
  // Acquisition errors may carry the winner only in the next authoritative
  // read. The controller already refreshes best-effort; yield once so its
  // resolved view can produce a useful owner-specific message.
  await Promise.resolve();
  showProLeaseFailure(error);
}

// ─── Bus Listeners ────────────────────────────────────────────────

export function registerSystemCaptureListeners(): void {
  const stopAfterCoordinatorAuthorityLoss = (): void => {
    if (!_capturedStream || _captureRoomKind === 'pro' || isCoordinator()) return;
    log.info('[SystemAudio] Coordinator authority lost; force-stopping active share');
    bus.emit('system-audio:force-stop');
  };

  bus.on('system-audio:start', () => {
    startSystemAudioCapture().catch((e) => {
      log.error('[SystemAudio] Unhandled error in startSystemAudioCapture:', e);
      // A late setup failure can happen after streams-ready. Route every
      // failure through the shared stop lifecycle so direct/SFU resources and
      // the frozen delivery policy are not left behind.
      bus.emit('system-audio:stop');
    });
  });
  bus.on('system-audio:stop', (options) => {
    stopSystemAudioCapture(options);
  });
  // force-stop is transition/teardown semantics: another flow is taking over,
  // so the pre-share snapshot must not be restored.
  bus.on('system-audio:force-stop', () => {
    stopSystemAudioCapture({ restore: false });
  });
  bus.on('network:peer-connected', () => {
    if (_captureRoomKind === 'pro') return;
    if (!isCoordinator()) return;
    if (!_capturedStream || hasSystemAudioDeviceCapacity()) return;
    log.info('[SystemAudio] Device limit exceeded; stopping active share');
    bus.emit('system-audio:stop', { reason: 'device-limit' });
  });
  bus.on('network:peer-connected', syncStandardSystemAudioShareLimitTimer);
  bus.on('network:peer-disconnected', syncStandardSystemAudioShareLimitTimer);
  bus.on('state:network.connectedPeers', syncStandardSystemAudioShareLimitTimer);
  bus.on('orchestrator:peer-joined', syncStandardSystemAudioShareLimitTimer);
  bus.on('orchestrator:peer-evaluated', syncStandardSystemAudioShareLimitTimer);
  bus.on('system-audio:sfu-peer-needed', syncStandardSystemAudioShareLimitTimer);
  bus.on('state:room.context', stopAfterCoordinatorAuthorityLoss);
  bus.on('state:network.appRole', stopAfterCoordinatorAuthorityLoss);
  bus.on('state:network.hostConn', stopAfterCoordinatorAuthorityLoss);
  // A live PRO publication can promote one-way from LAN-direct to SFU after a
  // late/non-local participant arrives. Arm the two-hour host cutoff only
  // from that authenticated route state, and disarm it for direct.
  bus.on('pro-system-audio:state-changed', syncProSystemAudioShareLimitTimer);
  bus.on('pro-system-audio:lease-lost', (reason) => {
    if (_captureRoomKind !== 'pro' || !_capturedStream) return;
    log.info(`[SystemAudio] PRO lease lost (${reason}); stopping local capture`);
    if (reason === 'reset' || reason === 'session-changed') {
      bus.emit('system-audio:force-stop');
    } else {
      // The share ended while this room remains active. Resume the exact
      // pre-share item instead of leaving the former owner on an idle screen.
      bus.emit(
        'system-audio:stop',
        reason === 'authoritative-revocation' || reason === 'publisher-failed'
          ? undefined
          : { reason },
      );
    }
  });
}
