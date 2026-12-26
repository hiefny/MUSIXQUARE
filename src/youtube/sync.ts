import {
  registerYouTubeNativeControlSyncOwnerQuery,
  setYouTubeNativeControlHostAdActive,
} from './native-control-authority.ts';
/**
 * MUSIXQUARE — YouTube Sync
 *
 * Manages: YouTube state broadcasting (Host), sync reception (Guest),
 * sub-index tracking, drift correction.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { t } from '../i18n/index.ts';
import { getState, setState } from '../core/state.ts';
import { MANUAL_SYNC_OFFSET_LIMIT_SEC, MSG } from '../core/constants.ts';
import { setManagedTimer, clearManagedTimer, getManagedTimer } from '../core/timers.ts';
import {
  getClockCorrectionQuality,
  getHostNow,
  isClockCalibrated,
} from '../network/shared-clock.ts';
import { getRoomContext, subscribeRoomAuthorityLifecycle } from '../rooms/authority.ts';
import { fmtTime } from '../player/transport.ts';
import {
  getPlaybackSelectionTrackMeta,
  isPlaybackModeYouTube,
  setPlaybackYouTubePaused,
  updatePlaybackTrackDetails,
  updatePlaybackTrackTitle,
} from '../player/ownership.ts';
import { getCurrentQueueItemId, getQueueItemById } from '../player/queue-model.ts';
import { forgetTrackLoadFailureNotice } from '../player/track-load-notice.ts';
import { broadcast } from '../network/peer.ts';
import { registerHandlers } from '../network/protocol.ts';
import {
  getYouTubePlayer,
  getCurrentSessionId,
  setYouTubeSubIndex,
  updateSubItemIds,
  updateSubItemTitle,
  updateSubItemTitlesBulk,
  setSubItemsData,
  setYtAutoplayIntent,
  isLocalYouTubePaused,
  setLocalYouTubePaused,
} from './_state.ts';
import type { YouTubePlayerInstance } from './_state.ts';
import {
  prepareYouTubeMediaReplacementFromSync,
  expectYouTubeMetadataVideoIdFromSync,
  cancelGuestEndedFallbackFromSync,
  hideYouTubeTapToPlayGateFromSync,
  invalidateYtDurationCacheFromSync,
} from './iframe-runtime-bridge.ts';
import { fetchPlaylistSubTitles } from './search.ts';
import { showToast } from '../ui/toast.ts';
import type { DataConnection, QueueItemId } from '../types/index.ts';
import {
  clearProCoordinatorYouTubeNudgeAnchor,
  isCanonicalYouTubeManualOffsetEndpoint,
  isProCoordinatorYouTubeEndpoint,
  isStandardHostYouTubeManualOffsetEndpoint,
  isStandardHostYouTubeEndHoldActive,
  isStandardHostYouTubeLocalStartPending,
  PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER,
  shouldNeutralizeStandardHostYouTubeOffsetAtEnd,
  toCanonicalYouTubeTime,
} from './local-offset.ts';
import {
  forgetGuestSeek,
  getGuestMarginSec,
  hasGuestLoaded,
  hasGuestPlayedOn,
  isGuestSeekLoading,
  noteGuestRelease,
  noteGuestSeek,
  resetGuestLoadTime,
} from './guest-load-time.ts';
import {
  isYouTubeLive,
  knowsYouTubeTimeline,
  reachYouTubePosition,
  readYouTubeLength,
} from './live-start.ts';
import {
  DRIFT_SEEK_THRESHOLD_SEC,
  HOST_AD_STALE_THRESHOLD,
  HOST_AD_STALE_DIFF_SEC,
  POST_SCHEDULED_ACTION_COOLDOWN_MS,
  IMMEDIATE_ACTION_COOLDOWN_MS,
  LOAD_DRIFT_SUPPRESS_MS,
  SHORT_WAIT_THRESHOLD_MS,
  AUTO_SYNC_MAX_WAIT_MS,
  SEEK_PLAY_GAP_MS,
  RENDEZVOUS_MARGIN_SEC,
  RENDEZVOUS_SNAPSHOT_MAX_AGE_MS,
  RENDEZVOUS_COOLDOWN_MS,
  MANUAL_RENDEZVOUS_RETRY_MS,
  MANUAL_RENDEZVOUS_RETRY_MAX_MS,
  RENDEZVOUS_BUFFER_CHECK_INTERVAL_MS,
  RENDEZVOUS_BUFFER_MAX_CHECKS,
  RENDEZVOUS_BUFFER_DEADLINE_OFFSET_MS,
  RENDEZVOUS_CALIBRATE_DELAY_MS,
  RENDEZVOUS_DRIFT_SUPPRESS_MS,
  SEEK_LANDING_TOLERANCE_SEC,
  STANDARD_RENDEZVOUS_FOLLOW_UP_DELAY_MS,
  STANDARD_AUTO_REALIGN_DRIFT_THRESHOLD_MS,
  STANDARD_AUTO_REALIGN_CONFIRMATIONS,
  STANDARD_AUTO_REALIGN_COOLDOWN_MS,
  STANDARD_AUTO_REALIGN_MAX_PER_OCCURRENCE,
  STANDARD_AUTO_REALIGN_MIN_POSITION_SEC,
  STANDARD_AUTO_REALIGN_MIN_REMAINING_SEC,
  YOUTUBE_PAUSE_REPORT_MS,
} from './constants.ts';
import {
  getEffectiveYouTubePlayLatencyMs,
  getLocalYouTubeAudibleOutputDelayMs,
} from './play-latency.ts';
import { captureRendezvousClock, createRendezvousCalibration } from './rendezvous-calibration.ts';
import {
  captureRendezvousClockLease,
  type RendezvousClockLease,
} from './rendezvous-clock-lease.ts';
import {
  recordAutomaticRealignObservation,
  resetAutomaticRealignObservations,
} from './automatic-realign-observations.ts';
import { isYouTubePauseUnreported } from './native-control-origin.ts';
import { isYouTubeStartSyncOwned, isYouTubeStartTimelineHeld } from './start-ownership.ts';
import {
  cancelPendingYouTubeStartFromSync,
  isYouTubeAutoSyncPending,
  isYouTubeLoadStatePending,
} from './player-runtime-bridge.ts';
import {
  cancelStandardHostManualOffsetTransaction,
  isStandardHostManualOffsetTransactionPending,
  repairStandardHostManualOffsetTransaction,
  requestStandardHostManualOffsetTransaction,
  requestUserStandardHostManualOffsetTransaction,
  resetStandardHostManualOffsetTransaction,
} from './standard-host-manual-offset-gate.ts';

export { cancelStandardHostManualOffsetTransaction, isStandardHostManualOffsetTransactionPending };

// ─── Broadcast YouTube Sync (Host) ────────────────────────────────

/**
 * Timestamp of the last manual broadcast (e.g. from the sub-video-advance
 * hijack path). The scheduled heartbeat loop can fire ~100ms later with the
 * same subIndex but a stale currentTime (the player is still buffering the
 * freshly loaded video), which makes guests rewind. Skip non-manual
 * broadcasts briefly after a manual one to let the player settle.
 */
const MANUAL_BROADCAST_DEDUP_MS = 500;
const RENDEZVOUS_LOADING_OWNER = 'rendezvous' as const;
const CLOCK_ACTION_LOADING_OWNER = 'clock-action' as const;
let _lastManualBroadcastAt = -Infinity;
type ManualOffsetEndpointIdentity = 'pro' | `standard-host:${string}` | null;
let _manualOffsetEndpointIdentity: ManualOffsetEndpointIdentity = null;
let guestStateActionGeneration = 0;

/**
 * A scheduled host-clock action owns only its own loading projection. Releasing
 * it must not hide an overlapping manual rendezvous or zero-start barrier.
 */
function cancelClockAction(): void {
  guestStateActionGeneration += 1;
  clearManagedTimer('yt-clock-action');
  bus.emit('youtube:sync-loading', false, CLOCK_ACTION_LOADING_OWNER);
}

function getYouTubeManualOffsetSec(): number {
  const offset = getState('sync.youtubeLocalOffset') || 0;
  return Number.isFinite(offset) ? offset : 0;
}

function getPromotedCoordinatorAppliedOffset(requestedOffset: number): number {
  const snapshot = _rt.lastHostSnapshot;
  const player = getYouTubePlayer();
  if (!snapshot || !player?.getCurrentTime) return requestedOffset;

  try {
    const snapshotAgeMs = getHostNow() - snapshot.hostClockAt;
    if (!Number.isFinite(snapshotAgeMs) || snapshotAgeMs > RENDEZVOUS_SNAPSHOT_MAX_AGE_MS) {
      return requestedOffset;
    }

    const snapshotVideoId = snapshot._videoId || '';
    const currentVideoId = player.getVideoData?.()?.video_id || '';
    if (snapshotVideoId && currentVideoId && snapshotVideoId !== currentVideoId) {
      return requestedOffset;
    }

    const duration = readYouTubeLength(player);
    const elapsedSeconds = snapshot.hostState === 1 ? Math.max(0, snapshotAgeMs) / 1000 : 0;
    const canonicalTime = clampYouTubeTime(snapshot.hostPosition + elapsedSeconds, duration);
    const localTime = clampYouTubeTime(player.getCurrentTime(), duration);
    // This is the verified physical residual, not a new manual setting. It
    // includes local output compensation and can exceed the manual limit.
    return localTime - canonicalTime;
  } catch {
    return requestedOffset;
  }
}

function getManualOffsetEndpointIdentity(): ManualOffsetEndpointIdentity {
  if (isProCoordinatorYouTubeEndpoint()) return 'pro';
  if (isCanonicalYouTubeManualOffsetEndpoint()) {
    const room = getRoomContext();
    return `standard-host:${getState('network.sessionCode')}:${room.roomId ?? ''}:${room.epoch}`;
  }
  return null;
}

function reconcileCanonicalManualOffsetEndpoint(): void {
  const nextIdentity = getManualOffsetEndpointIdentity();
  const previousIdentity = _manualOffsetEndpointIdentity;
  if (nextIdentity === previousIdentity) {
    // Page-wide timer cleanup can briefly remove the gate before lifecycle
    // reconciliation. Re-arm the exact transaction; clearing its applied
    // boundary here could expose a fire-and-forget iframe command later.
    if (
      isStandardHostManualOffsetTransactionPending() &&
      !getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER)
    ) {
      repairStandardHostManualOffsetTransaction();
    }
    return;
  }
  const nextIsStandardHost = nextIdentity?.startsWith('standard-host:') === true;
  const previousWasStandardHost = previousIdentity?.startsWith('standard-host:') === true;

  resetStandardHostManualOffsetTransaction();

  if (nextIdentity === 'pro') {
    // An endpoint entering PRO may already carry its personal iframe offset.
    // Prefer the actual local-vs-canonical delta from the last trusted snapshot:
    // near the start/end of a video the requested offset may have been
    // clamped, so copying the request would corrupt the first PRO-local
    // snapshot. Fall back to the request when no compatible snapshot exists.
    const requestedOffset = getYouTubeManualOffsetSec();
    setState(
      'sync.youtubeCoordinatorAppliedOffset',
      getPromotedCoordinatorAppliedOffset(requestedOffset),
    );
  } else if (nextIsStandardHost) {
    // A standard host begins a new authority boundary. Do not inherit a guest
    // iframe offset as room-owner state before it has been explicitly applied
    // through the host-local setter.
    setState('sync.youtubeLocalOffset', 0);
    setState('sync.youtubeCoordinatorAppliedOffset', 0);
  } else {
    if (previousWasStandardHost) {
      // A host-only local seek must not follow this browser across a room-end
      // or role transition. Session teardown also resets both fields; doing it
      // here closes the earlier lifecycle window before teardown completes.
      setState('sync.youtubeLocalOffset', 0);
    }
    setState('sync.youtubeCoordinatorAppliedOffset', 0);
  }
  _manualOffsetEndpointIdentity = nextIdentity;
}

function clampYouTubeTime(time: number, duration: number): number {
  if (!Number.isFinite(time)) return 0;
  if (duration > 0) return Math.max(0, Math.min(time, duration));
  return Math.max(0, time);
}

/** At or past the end of the video. A `duration` of 0 has none: a live, or not known yet. */
function isAtYouTubeEnd(time: number, duration: number): boolean {
  return duration > 0 && time >= duration;
}

function applyYouTubeManualOffset(
  time: number,
  duration: number,
  manualOffsetSec = getYouTubeManualOffsetSec(),
): number {
  return clampYouTubeTime(time + manualOffsetSec, duration);
}

function guestAudibleLeadMs(): number {
  // Incoming positions use the room's canonical timeline. Each speaker owns
  // its output compensation independently of the host's hardware.
  return getLocalYouTubeAudibleOutputDelayMs();
}

function guestAudibleLeadAtTargetMs(time: number, duration: number): number {
  const lead = guestAudibleLeadMs();
  // Output compensation must not manufacture ENDED by seeking the last
  // fraction of a still-playing occurrence to its exact end. Only the fixed
  // component is neutralized; the user's manual setting remains unchanged.
  return lead > 0 && duration > 0 && time + lead / 1000 >= duration ? 0 : lead;
}

function resolveGuestPlayingTarget(time: number, duration: number) {
  const canonicalTime = clampYouTubeTime(time, duration);
  // The manual limit constrains user input, never the independent output
  // correction. Adding it before the manual clamp loses 250ms at the limit.
  const manual = Math.max(
    -MANUAL_SYNC_OFFSET_LIMIT_SEC,
    Math.min(MANUAL_SYNC_OFFSET_LIMIT_SEC, getYouTubeManualOffsetSec()),
  );
  const manualTarget = canonicalTime + manual;
  const requestedTime = manualTarget + guestAudibleLeadAtTargetMs(manualTarget, duration) / 1000;
  return {
    localTime: clampYouTubeTime(requestedTime, duration),
    localStartDelayMs: Math.max(0, -requestedTime * 1000),
  };
}

function resolveGuestScheduledTarget(time: number, duration: number, delayMs: number) {
  const manual = Math.max(
    -MANUAL_SYNC_OFFSET_LIMIT_SEC,
    Math.min(MANUAL_SYNC_OFFSET_LIMIT_SEC, getYouTubeManualOffsetSec()),
  );
  const rawTarget = clampYouTubeTime(time, duration) + manual;
  const plannedWaitMs =
    delayMs + Math.max(0, -rawTarget * 1000) - guestAudibleLeadAtTargetMs(rawTarget, duration);
  return {
    localTime: clampYouTubeTime(
      Math.max(0, rawTarget) + Math.max(0, -plannedWaitMs) / 1000,
      duration,
    ),
    waitMs: Math.max(0, plannedWaitMs),
  };
}

function makeGuestStateAction(player: YouTubePlayerInstance): GuestStateAction {
  return {
    generation: guestStateActionGeneration,
    player,
    sessionId: getCurrentSessionId(),
    hostConn: getState('network.hostConn'),
    queueItemId: getCurrentQueueItemId(),
  };
}

function loadGuestPlayingVideo(
  player: YouTubePlayerInstance,
  videoId: string,
  time: number,
  action: GuestStateAction,
  scheduleDelayMs = 0,
): void {
  const target =
    scheduleDelayMs > 0
      ? resolveGuestScheduledTarget(time, 0, scheduleDelayMs)
      : (() => {
          const immediate = resolveGuestPlayingTarget(
            time + Math.max(0, -scheduleDelayMs) / 1000,
            0,
          );
          return { localTime: immediate.localTime, waitMs: immediate.localStartDelayMs };
        })();
  const waitMs = target.waitMs;
  forgetGuestSeek();
  if (waitMs <= 0) {
    player.loadVideoById(videoId, target.localTime);
    return;
  }
  // A negative manual target at zero is a real hold, not a seek
  // that can be clamped away. Keep a replacement iframe silent until release.
  if (player.cueVideoById) player.cueVideoById(videoId, target.localTime);
  else {
    player.loadVideoById(videoId, target.localTime);
    player.pauseVideo?.();
  }
  _rt.autoSyncUntil = performance.now() + waitMs + LOAD_DRIFT_SUPPRESS_MS;
  setStateActionTimer(
    'yt-clock-action',
    action,
    (p) => {
      setYtAutoplayIntent(true);
      p.playVideo();
      if (isCurrentStateAction(action))
        bus.emit('youtube:sync-loading', false, CLOCK_ACTION_LOADING_OWNER);
    },
    waitMs,
  );
}

export function broadcastYouTubeSync(isManual = false, stateOverride?: number): void {
  const player = getYouTubePlayer();
  const hostConn = getState('network.hostConn');
  const queueItemId = getCurrentQueueItemId();
  if (
    !player ||
    hostConn ||
    getState('room.context').kind === 'pro' ||
    !player.getCurrentTime ||
    !queueItemId
  ) {
    return;
  }

  // Zero-start has its own bounded prepare/commit/timeline protocol. Do not
  // let either the periodic legacy heartbeat or an incidental manual legacy
  // projection publish the hard-muted warm-up position. Explicit user
  // actions cancel zero-start before reaching this broadcaster, so the
  // established seek/pause path remains unchanged once the controller is no
  // longer in flight.
  if (isYouTubeStartSyncOwned()) return;

  // While the selected video's load still owes its start, the iframe can go on
  // reporting the outgoing video: its id, position and state would take guests
  // back to it. The start sends the next position. A load that never gets ready
  // ends the wait at its own time limit and leaves YouTube mode.
  if (isYouTubeLoadStatePending()) return;

  // A Standard-host local seek is not authoritative until the iframe reports
  // the exact target (and, for playlists, confirms native auto-advance is
  // detached). Manual Sync clicks must not bypass this gate either.
  if (isStandardHostManualOffsetTransactionPending()) return;

  // Dedup heartbeats that immediately follow a manual broadcast. Manual
  // broadcasts always pass through (the caller explicitly asked for a
  // fresh sync).
  if (!isManual && performance.now() - _lastManualBroadcastAt < MANUAL_BROADCAST_DEDUP_MS) return;

  // A still-settling local nudge can make the iframe report transient BUFFERING
  // and PLAYING states. Neither those states nor the settling heartbeat are
  // room actions, so keep them local until the iframe has stabilized.
  if (
    isStandardHostYouTubeManualOffsetEndpoint() &&
    getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER)
  ) {
    return;
  }
  if (!isManual && getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER)) return;

  // Suppress heartbeat while the 2-stage rendezvous is in-flight.
  // During the stage-2 delay the host just seeked — getCurrentTime()
  // may return a stale (pre-seek) value. Broadcasting that stale position
  // causes ALL guests' drift correction to undo the seek, even though
  // they already received the correct position via YOUTUBE_STATE.
  // Manual broadcasts (isManual=true) bypass this gate — they are the
  // intentional rendezvous signal, not background drift correction.
  // Stage 2's callback fires this broadcast inside the timer body when
  // the slot has already been cleared, so the bypass is mostly insurance
  // for non-Stage-2 manual call sites (e.g. native auto-advance) that
  // happen to run while a prior yt-auto-sync window is still pending.
  if (!isManual && isYouTubeAutoSyncPending()) return;

  try {
    const currentTime = player.getCurrentTime();
    const duration = readYouTubeLength(player);
    const canonicalTime = toCanonicalYouTubeTime(currentTime, duration);
    if (
      shouldNeutralizeStandardHostYouTubeOffsetAtEnd(
        currentTime,
        canonicalTime,
        duration,
        getState('sync.youtubeCoordinatorAppliedOffset') || 0,
      )
    ) {
      // The 500ms UI poll is the primary boundary guard. Repeat it here so a
      // throttled/background UI loop still cannot publish a host-local end as
      // the room timeline. The setter is synchronous; the next heartbeat will
      // read the neutralized canonical iframe position.
      bus.emit('youtube:set-coordinator-manual-offset', 0);
      return;
    }
    // Prefer caller-supplied INTENT state when provided. scheduleYtAutoSync's
    // Stage 2 callback uses this so a transient BUFFERING (3) state on slow
    // networks doesn't poison guests' lastHostSnapshot.hostState and trip
    // guestRendezvousSync's "host paused" branch. Periodic heartbeats (no
    // override) read the live iframe state because they describe actual
    // ongoing playback, not a freshly issued action.
    // A speaker-local start or tail hold does not pause the room timeline.
    // Preserve PLAYING while that owned hold runs; explicit pause wins.
    const state =
      stateOverride === 2
        ? 2
        : isStandardHostYouTubeEndHoldActive() || isStandardHostYouTubeLocalStartPending()
          ? 1
          : (stateOverride ?? (player.getPlayerState ? player.getPlayerState() : -1));

    // Sub-index tracking for playlists
    if (player.getPlaylistIndex) {
      const sIdx = player.getPlaylistIndex();
      const currentYouTubeSubIndex = getState('youtube.currentSubIndex') ?? -1;

      // Only trust the IFrame's index if it's NOT -1 (single video mode).
      // When we use loadVideoById, the iframe loses its playlist context and
      // returns -1 or undefined. Overwriting our managed index with undefined would break navigation.
      if (typeof sIdx === 'number' && sIdx !== -1 && sIdx !== currentYouTubeSubIndex) {
        setYouTubeSubIndex(sIdx);

        const currentItem = getQueueItemById(queueItemId);

        if (currentItem?.playlistId) {
          const pid = currentItem.playlistId as string;

          // Only update IDs if the player returns a substantial list (> 1).
          // Prevents the "1-item list poison" when in single-video mode.
          if (player.getPlaylist) {
            try {
              const ids = player.getPlaylist();
              if (Array.isArray(ids) && ids.length > 1) {
                const subMap = getState('youtube.subItemsMap') || {};
                if (!subMap[pid] || subMap[pid].ids.length !== ids.length) {
                  updateSubItemIds(pid, ids);
                }
              }
            } catch {
              /* noop */
            }
          }

          // Get current video title
          if (player.getVideoData) {
            const vData = player.getVideoData();
            if (vData?.title) {
              const subMap = getState('youtube.subItemsMap') || {};
              const existingTitle = subMap[pid]?.titles?.[sIdx];
              if (existingTitle !== vData.title) {
                updateSubItemTitle(pid, sIdx, vData.title);
                broadcast({
                  type: MSG.YOUTUBE_SUB_TITLE_UPDATE,
                  playlistId: pid,
                  updates: [{ index: sIdx, title: vData.title }],
                });
              }
            }
          }
        }
      }
    }

    // Include current video ID for Mix playlist sync
    const videoId = player.getVideoData?.()?.video_id || '';

    broadcast({
      type: MSG.YOUTUBE_SYNC,
      queueItemId,
      time: canonicalTime,
      state,
      subIndex: getState('youtube.currentSubIndex') ?? -1,
      videoId,
      // Host-side clock at the moment currentTime was read. Guests use
      // this for snapshot extrapolation instead of their own getHostNow()
      // at receive time, which is one-way-latency later and causes the
      // extrapolated position to be consistently behind by that latency.
      hostClock: getHostNow(),
      isManual,
      title: getState('player.currentTrackMeta')?.title,
    });
    if (isManual) _lastManualBroadcastAt = performance.now();
    log.debug(
      `[YouTube] Broadcast sync: t=${canonicalTime}, s=${state}${isManual ? ' (Manual)' : ''}`,
    );
  } catch (e) {
    log.error('[YouTube Sync] broadcast error:', e);
  }
}

// ─── Guest-side Sync Runtime State ────────────────────────────────
// All mutable guest-side state in one place. Previously scattered as
// individual module-level `let` bindings — consolidated so that
// resetYouTubeSyncState() has a single source of truth, and new fields
// can be added without hunting through the file.

interface HostPositionSnapshot {
  hostClockAt: number; // host-clock ms when snapshot was taken
  hostPosition: number; // video position (seconds)
  hostState: number; // YT PlayerState (1=playing, 2=paused, ...)
  _videoId?: string; // video ID at snapshot time (for calibration cross-check)
  _subIndex?: number;
}

interface PendingManualRendezvous {
  until: number;
  hostConn: DataConnection;
  queueItemId: string;
  videoId: string | undefined;
  subIndex: number | undefined;
}

/** One silent precision retry owed to a buffer-gate fallback start. */
interface PendingRendezvousFollowUp {
  /** The fallback attempt's identity; the retry belongs to that occurrence only. */
  occurrence: GuestRendezvousAttempt;
  until: number;
}

/** Comparable heartbeats whose small projected drift kept one sign. */
interface SmallDriftStreak {
  occurrenceKey: string;
  sign: 1 | -1;
  count: number;
  clockEpoch: number;
  clockOffsetMs: number;
}

/** A heartbeat drift measurement that an automatic realign may act on. */
interface SmallDriftSample {
  occurrenceKey: string;
  driftMs: number;
  clockEpoch: number;
  clockOffsetMs: number;
  clockPrecisionMs: number;
  clockLease: RendezvousClockLease;
  clockQuality: ReturnType<typeof getClockCorrectionQuality>;
  action: GuestStateAction;
  snapshot: HostPositionSnapshot;
}

interface GuestRendezvousAttempt {
  /** Automatic corrections only; explicit actions retain their existing policy. */
  clockLease?: RendezvousClockLease;
  automaticEvidence?: SmallDriftSample;
  interruptedPosition?: number;
  interruptedAtMs?: number;
  pausedByAttempt?: boolean;
  /** Whoever waits for this attempt to play again, late or on time. */
  completions?: Array<() => void>;
  /** Playback is released; only the calibration sample is still due. */
  released?: true;
  player: YouTubePlayerInstance;
  hostConn: DataConnection;
  queueItemId: string | null;
  sessionId: number;
  videoId: string;
  subIndex: number | null;
}

interface GuestStateAction {
  generation: number;
  player: YouTubePlayerInstance;
  sessionId: number;
  hostConn: DataConnection | null;
  queueItemId: string | null;
}

function isCurrentStateAction(action: GuestStateAction): boolean {
  return (
    action.generation === guestStateActionGeneration &&
    getYouTubePlayer() === action.player &&
    getCurrentSessionId() === action.sessionId &&
    getState('network.hostConn') === action.hostConn &&
    !!action.hostConn?.open &&
    getCurrentQueueItemId() === action.queueItemId &&
    isPlaybackModeYouTube() &&
    !isYouTubeStartSyncOwned()
  );
}

function setStateActionTimer(
  name: 'yt-clock-action' | 'yt-seek-play',
  action: GuestStateAction,
  callback: (player: YouTubePlayerInstance) => void,
  delayMs: number,
): void {
  if (!isCurrentStateAction(action)) return;
  setManagedTimer(
    name,
    () => {
      if (isCurrentStateAction(action)) callback(action.player);
    },
    delayMs,
  );
}

// Local cooldowns and intent lifetimes use the monotonic clock. Host snapshots
// and scheduled room instants stay on getHostNow(), which can be recalibrated.
interface GuestSyncRuntime {
  /** Last host position seen in a PLAYING heartbeat (null if host is paused). */
  lastHostSyncTime: number | null;
  /** Count of consecutive heartbeats with near-identical hostTime — used for ad detection. */
  hostTimeStaleCount: number;
  /** True while the guest is paused in response to a host-side ad. */
  hostAdPauseActive: boolean;
  /** performance.now() expiry: until this moment, drift correction is suppressed. */
  autoSyncUntil: number;
  /** Freshest host position snapshot — consumed by rendezvous extrapolation. */
  lastHostSnapshot: HostPositionSnapshot | null;
  /** Exact owner from buffer preparation through scheduled play/calibration. */
  rendezvous: GuestRendezvousAttempt | null;
  /** Cooldown timestamp to prevent rapid-fire rendezvous (YouTube API crash). */
  lastRendezvousAt: number;
  /** Latest host precision request waiting on iframe readiness or the cooldown. */
  pendingManualRendezvous: PendingManualRendezvous | null;
  /** Single silent re-alignment owed to a buffer-gate fallback start. */
  rendezvousFollowUp: PendingRendezvousFollowUp | null;
  /** Consecutive heartbeats confirming one small drift (automatic realign). */
  smallDriftStreak: SmallDriftStreak | null;
  /** Automatic realigns already spent on one occurrence. */
  autoRealignBudget: { occurrenceKey: string; count: number } | null;
  /** performance.now() of the last automatic realign (its cooldown anchor). */
  lastAutoRealignAt: number;
}

const _rt: GuestSyncRuntime = {
  lastHostSyncTime: null,
  hostTimeStaleCount: 0,
  hostAdPauseActive: false,
  autoSyncUntil: 0,
  lastHostSnapshot: null,
  rendezvous: null,
  lastRendezvousAt: -Infinity,
  pendingManualRendezvous: null,
  rendezvousFollowUp: null,
  smallDriftStreak: null,
  autoRealignBudget: null,
  lastAutoRealignAt: -Infinity,
};

const RENDEZVOUS_FOLLOW_UP_TIMER = 'yt-rendezvous-follow-up';

const MANUAL_OFFSET_APPLY_RETRY_MS = 250;

interface PendingManualOffsetApply extends GuestRendezvousAttempt {
  until: number;
  requestedOffset: number;
  locallyPaused: boolean;
  /** This edit released the participant's own pause; put it back if nothing starts. */
  releasedLocalPause: boolean;
  /** The caller's own toast stays up instead of the rendezvous's progress. */
  suppressProgressToast: boolean;
  waitingForSnapshot: boolean;
}

let _pendingManualOffsetApply: PendingManualOffsetApply | null = null;

export function isGuestYouTubeTransitionPending(): boolean {
  return !!(
    _rt.rendezvous ||
    isYouTubeStartSyncOwned() ||
    _rt.pendingManualRendezvous ||
    _pendingManualOffsetApply ||
    getManagedTimer('yt-clock-action') ||
    getManagedTimer('yt-seek-play')
  );
}

/** Same iframe, connection, queue occurrence, video and sub-index as `attempt`. */
function matchesRendezvousOccurrence(attempt: GuestRendezvousAttempt): boolean {
  const player = attempt.player;
  try {
    const videoId = player.getVideoData?.()?.video_id || '';
    return (
      getYouTubePlayer() === player &&
      getCurrentSessionId() === attempt.sessionId &&
      getState('network.hostConn') === attempt.hostConn &&
      attempt.hostConn.open &&
      getCurrentQueueItemId() === attempt.queueItemId &&
      getState('youtube.currentSubIndex') === attempt.subIndex &&
      videoId === attempt.videoId &&
      isPlaybackModeYouTube() &&
      !isYouTubeStartSyncOwned()
    );
  } catch {
    // A replaced/rebuilding iframe no longer owns this delayed command.
    return false;
  }
}

function isCurrentRendezvous(attempt: GuestRendezvousAttempt): boolean {
  if (_rt.rendezvous !== attempt) return false;
  if (matchesRendezvousOccurrence(attempt) && _rt.rendezvous === attempt) return true;
  finishRendezvous(attempt);
  return false;
}

/**
 * A confirmed epoch/local clock discontinuity invalidates this automatic plan.
 * If it already paused playback, restore the prior local media timeline rather
 * than guessing a new host position from the now-invalid clock. This preserves
 * liveness, not precision. A newer command/occurrence owns recovery instead.
 */
function checkRendezvousClockLease(attempt: GuestRendezvousAttempt): boolean {
  if (!isCurrentRendezvous(attempt)) return false;
  const lease = attempt.clockLease;
  if (!lease || lease.isContinuous()) return true;
  restoreInterruptedRendezvous(attempt);
  return false;
}

/** Bounded liveness recovery; neither a new precision attempt nor permission to supersede a command. */
function restoreInterruptedRendezvous(
  attempt: GuestRendezvousAttempt,
  reason = 'clock-changed',
): void {
  if (!isCurrentRendezvous(attempt)) return;
  try {
    const player = attempt.player;
    if (
      attempt.pausedByAttempt &&
      attempt.interruptedPosition !== undefined &&
      attempt.interruptedAtMs !== undefined &&
      !isLocalYouTubePaused() &&
      _rt.lastHostSnapshot?.hostState === 1
    ) {
      const position =
        attempt.interruptedPosition +
        Math.max(0, performance.now() - attempt.interruptedAtMs) / 1000;
      if (
        Number.isFinite(position) &&
        knowsYouTubeTimeline(player) &&
        !isAtYouTubeEnd(position, readYouTubeLength(player)) &&
        position >= 0 &&
        isCurrentRendezvous(attempt) &&
        !isLocalYouTubePaused() &&
        _rt.lastHostSnapshot?.hostState === 1
      ) {
        player.seekTo(position, true);
        noteGuestSeek();
        if (!isCurrentRendezvous(attempt)) return;
        if (!isLocalYouTubePaused() && _rt.lastHostSnapshot?.hostState === 1) {
          setYtAutoplayIntent(true);
          player.playVideo();
          if (attempt.automaticEvidence) {
            observeAutomaticDecision(attempt.automaticEvidence, 'recovery', reason);
          }
        }
      }
    }
  } catch (error) {
    log.warn('[Rendezvous] Could not restore interrupted local timeline:', error);
  }
  if (!isCurrentRendezvous(attempt)) return;
  finishRendezvous(attempt);
  completeRendezvous(attempt);
}

/** A host snapshot describes the same video/sub-index as the guest occurrence. */
function snapshotMatchesOccurrence(
  snapshot: HostPositionSnapshot,
  videoId: string,
  subIndex: number | null,
): boolean {
  return (
    !(snapshot._videoId && videoId && snapshot._videoId !== videoId) &&
    !(
      snapshot._subIndex != null &&
      snapshot._subIndex >= 0 &&
      subIndex != null &&
      subIndex >= 0 &&
      snapshot._subIndex !== subIndex
    )
  );
}

export function resetAdDetection(): void {
  _rt.lastHostSyncTime = null;
  _rt.hostTimeStaleCount = 0;
  _rt.hostAdPauseActive = false;
  setYouTubeNativeControlHostAdActive(false);
}

/** Suppress drift correction + state sync for the given duration.
 *  Called from iframe.ts after loadVideoById/loadPlaylist to prevent
 *  heartbeat state-sync from waking the guest prematurely. */
export function suppressDriftUntil(ms: number): void {
  // Math.max never shortens an existing suppression window — handleYouTubeState
  // may have set a longer window (waitMs + POST_SCHEDULED_ACTION_COOLDOWN_MS)
  // that this async call from iframe.ts must not overwrite.
  _rt.autoSyncUntil = Math.max(_rt.autoSyncUntil, performance.now() + ms);
}

// Updated on every MSG.YOUTUBE_SYNC heartbeat (~HEARTBEAT_INTERVAL_MS).
// Consumed by guestRendezvousSync() to extrapolate host's current position
// using the shared clock. hostClockAt is in host-clock milliseconds so
// extrapolation composes directly with getHostNow().
function updateHostSnapshot(
  hostTime: number,
  hostState: number,
  hostClock: number,
  hostVideoId?: string,
  hostSubIndex?: number,
): void {
  const player = getYouTubePlayer();
  _rt.lastHostSnapshot = {
    hostClockAt: hostClock,
    hostPosition: hostTime,
    hostState,
    _videoId: hostVideoId || player?.getVideoData?.()?.video_id || '',
    _subIndex: hostSubIndex,
  };
}

// Manual rendezvous retry helpers.
function isManualRendezvousReady(player: YouTubePlayerInstance | null): boolean {
  return (
    !!player &&
    isPlaybackModeYouTube() &&
    !!player.getCurrentTime &&
    !!player.seekTo &&
    !!player.pauseVideo &&
    !!player.playVideo
  );
}

function clearPendingManualRendezvous(): void {
  _rt.pendingManualRendezvous = null;
  clearManagedTimer('yt-manual-rendezvous-retry');
}

function matchesPendingManualRendezvousSnapshot(pending: PendingManualRendezvous): boolean {
  const snapshot = _rt.lastHostSnapshot;
  return (
    !(pending.videoId && snapshot?._videoId && snapshot._videoId !== pending.videoId) &&
    !(
      pending.subIndex !== undefined &&
      snapshot?._subIndex !== undefined &&
      snapshot._subIndex !== pending.subIndex
    )
  );
}

function runPendingManualRendezvous(): void {
  const pending = _rt.pendingManualRendezvous;
  if (!pending) return;

  const now = performance.now();
  if (now > pending.until) {
    clearPendingManualRendezvous();
    log.debug('[YouTube Sync] Pending manual rendezvous expired before it could start');
    return;
  }

  const hostConn = getState('network.hostConn') as DataConnection | null;
  if (
    hostConn !== pending.hostConn ||
    !hostConn.open ||
    isLocalYouTubePaused() ||
    getCurrentQueueItemId() !== pending.queueItemId ||
    !matchesPendingManualRendezvousSnapshot(pending)
  ) {
    clearPendingManualRendezvous();
    return;
  }

  const player = getYouTubePlayer();
  let retryAfterMs = MANUAL_RENDEZVOUS_RETRY_MS;
  const hostState = _rt.lastHostSnapshot?.hostState;
  // BUFFERING/CUED feedback after Stage 2 is not a new pause intent. Wait for
  // a settled host snapshot instead of completing via the paused-host branch.
  if (isManualRendezvousReady(player) && hostState !== 3 && hostState !== 5) {
    const result = guestRendezvousSync();
    // Player commands may synchronously publish a newer state command.
    if (_rt.pendingManualRendezvous !== pending) return;
    if (result.status !== 'busy' && result.status !== 'not-ready') {
      clearPendingManualRendezvous();
      return;
    }
    retryAfterMs = result.retryAfterMs ?? retryAfterMs;
  }

  setManagedTimer('yt-manual-rendezvous-retry', runPendingManualRendezvous, retryAfterMs);
}

function deferManualRendezvousUntilReady(
  reason: string,
  retryAfterMs = MANUAL_RENDEZVOUS_RETRY_MS,
): void {
  const hostConn = getState('network.hostConn');
  const queueItemId = getCurrentQueueItemId();
  if (!hostConn?.open || !queueItemId) return;
  _rt.pendingManualRendezvous = {
    until: performance.now() + MANUAL_RENDEZVOUS_RETRY_MAX_MS,
    hostConn,
    queueItemId,
    videoId: _rt.lastHostSnapshot?._videoId,
    subIndex: _rt.lastHostSnapshot?._subIndex,
  };
  log.debug(`[YouTube Sync] Deferring manual rendezvous (${reason})`);
  setManagedTimer('yt-manual-rendezvous-retry', runPendingManualRendezvous, retryAfterMs);
}

/**
 * The Sync press of a guest whose YouTube load failed: `load` gets the video
 * the host's last heartbeat named, and the guest then joins the host's
 * position as after a host Sync press. False when no recent heartbeat shows
 * that the host still plays the guest's current track.
 */
export function rejoinHostYouTube(load: (videoId: string, subIndex: number) => void): boolean {
  const snapshot = _rt.lastHostSnapshot;
  if (!snapshot?._videoId || getHostNow() - snapshot.hostClockAt > RENDEZVOUS_SNAPSHOT_MAX_AGE_MS) {
    return false;
  }
  load(snapshot._videoId, Math.max(0, snapshot._subIndex ?? 0));
  // The load's teardown forgot the heartbeat it was started from.
  _rt.lastHostSnapshot ??= snapshot;
  deferManualRendezvousUntilReady('load-again');
  return true;
}

// Self-started re-alignment helpers (fallback follow-up, small-drift realign).
/**
 * A newly admitted precision attempt re-anchors this guest: it fulfils or
 * supersedes an owed follow-up, and drift sampled before it no longer counts.
 */
function noteRendezvousAdmitted(): void {
  clearRendezvousFollowUp();
  _rt.smallDriftStreak = null;
}

/** Keeps a self-started realign's brief pause inside the occurrence on both timelines. */
function hasAutoRealignRunway(
  player: YouTubePlayerInstance,
  hostTime: number,
  localTime: number,
  duration: number,
): boolean {
  const latest = Math.max(hostTime, localTime);
  return (
    knowsYouTubeTimeline(player) &&
    Math.min(hostTime, localTime) > STANDARD_AUTO_REALIGN_MIN_POSITION_SEC &&
    !isAtYouTubeEnd(latest + STANDARD_AUTO_REALIGN_MIN_REMAINING_SEC, duration)
  );
}

function clearRendezvousFollowUp(): void {
  _rt.rendezvousFollowUp = null;
  clearManagedTimer(RENDEZVOUS_FOLLOW_UP_TIMER);
}

/**
 * A buffer-gate fallback joins the live position with a plain seek+play,
 * which starts late by YouTube's own seek->play latency. Owe that occurrence
 * one silent precision rendezvous once the live position has buffered. Unlike
 * a retained host request it is not a pending transition: host frames keep
 * their usual handling, and any rendezvous cancellation, explicit host command,
 * newer precision attempt or occurrence change retires it.
 */
function scheduleRendezvousFollowUp(
  occurrence: GuestRendezvousAttempt,
  liveHostTime: number,
  duration: number,
): void {
  // Standard rooms only. A retained host precision request already re-aligns
  // after the cooldown, so a follow-up would only repeat it.
  if (getState('room.context').kind === 'pro' || _rt.pendingManualRendezvous) return;
  const hostTimeAtFollowUp = liveHostTime + STANDARD_RENDEZVOUS_FOLLOW_UP_DELAY_MS / 1000;
  if (
    !hasAutoRealignRunway(
      occurrence.player,
      hostTimeAtFollowUp,
      hostTimeAtFollowUp + getYouTubeManualOffsetSec(),
      duration,
    )
  ) {
    log.debug('[Rendezvous] Fallback too close to a media edge for a follow-up');
    return;
  }
  _rt.rendezvousFollowUp = {
    occurrence,
    until:
      performance.now() + STANDARD_RENDEZVOUS_FOLLOW_UP_DELAY_MS + MANUAL_RENDEZVOUS_RETRY_MAX_MS,
  };
  log.debug('[Rendezvous] Buffer fallback started late; scheduling one follow-up');
  setManagedTimer(
    RENDEZVOUS_FOLLOW_UP_TIMER,
    runRendezvousFollowUp,
    STANDARD_RENDEZVOUS_FOLLOW_UP_DELAY_MS,
  );
}

function runRendezvousFollowUp(): void {
  const followUp = _rt.rendezvousFollowUp;
  if (!followUp) return;
  const { occurrence } = followUp;
  const snapshot = _rt.lastHostSnapshot;
  // The retry belongs to one host timeline on one occurrence. A host ad keeps
  // the host clock frozen, so extrapolating it would fight the ad pause.
  if (
    performance.now() > followUp.until ||
    isLocalYouTubePaused() ||
    _rt.hostAdPauseActive ||
    !matchesRendezvousOccurrence(occurrence) ||
    !snapshot ||
    getHostNow() - snapshot.hostClockAt > RENDEZVOUS_SNAPSHOT_MAX_AGE_MS ||
    !snapshotMatchesOccurrence(snapshot, occurrence.videoId, occurrence.subIndex) ||
    (snapshot.hostState !== 1 && snapshot.hostState !== 3 && snapshot.hostState !== 5)
  ) {
    clearRendezvousFollowUp();
    log.debug('[Rendezvous] Follow-up dropped: its occurrence or host timeline moved on');
    return;
  }

  let retryAfterMs = MANUAL_RENDEZVOUS_RETRY_MS;
  // Host BUFFERING/CUED feedback is not a new timeline; wait for it to settle.
  if (snapshot.hostState === 1) {
    const result = guestRendezvousSync({
      silent: true,
      suppressProgressToast: true,
      realign: 'follow-up',
    });
    // Admission retires the follow-up, and so may a reentrant player command.
    if (_rt.rendezvousFollowUp !== followUp) return;
    if (result.status !== 'busy') {
      clearRendezvousFollowUp();
      return;
    }
    retryAfterMs = result.retryAfterMs ?? retryAfterMs;
  }
  setManagedTimer(RENDEZVOUS_FOLLOW_UP_TIMER, runRendezvousFollowUp, retryAfterMs);
}

function clearPendingManualOffsetApply(): void {
  _pendingManualOffsetApply = null;
  clearManagedTimer('yt-manual-offset-apply-retry');
}

function isCurrentManualOffsetApply(pending: PendingManualOffsetApply): boolean {
  try {
    return (
      _pendingManualOffsetApply === pending &&
      pending.player === getYouTubePlayer() &&
      pending.sessionId === getCurrentSessionId() &&
      pending.hostConn === getState('network.hostConn') &&
      pending.hostConn.open &&
      pending.queueItemId === getCurrentQueueItemId() &&
      pending.subIndex === getState('youtube.currentSubIndex') &&
      pending.videoId === (pending.player.getVideoData?.()?.video_id || '') &&
      pending.requestedOffset === getYouTubeManualOffsetSec() &&
      pending.locallyPaused === isLocalYouTubePaused() &&
      isPlaybackModeYouTube() &&
      !isYouTubeStartSyncOwned()
    );
  } catch {
    return false;
  }
}

function queueManualOffsetApplyRetry(): void {
  clearManagedTimer('yt-manual-offset-apply-retry');
  setManagedTimer(
    'yt-manual-offset-apply-retry',
    runManualOffsetApplyRendezvous,
    MANUAL_OFFSET_APPLY_RETRY_MS,
  );
}

function requestManualOffsetApplyRendezvous(
  options: { suppressProgressToast?: boolean } = {},
): void {
  const suppressProgressToast = options.suppressProgressToast === true;
  const releasedLocalPause =
    isLocalYouTubePaused() || _pendingManualOffsetApply?.releasedLocalPause === true;
  clearPendingManualOffsetApply();
  const player = getYouTubePlayer();
  const hostConn = getState('network.hostConn');
  const queueItemId = getCurrentQueueItemId();
  if (!player || !hostConn?.open || !queueItemId || !isPlaybackModeYouTube()) {
    guestRendezvousSync({ suppressProgressToast });
    return;
  }
  let videoId: string;
  try {
    videoId = player.getVideoData?.()?.video_id || '';
  } catch {
    guestRendezvousSync({ suppressProgressToast });
    return;
  }
  // Applying the edit plays the video again, so the own pause ends with it.
  setLocalYouTubePaused(false);
  _pendingManualOffsetApply = {
    player,
    hostConn,
    queueItemId,
    sessionId: getCurrentSessionId(),
    subIndex: getState('youtube.currentSubIndex'),
    videoId,
    requestedOffset: getYouTubeManualOffsetSec(),
    locallyPaused: false,
    releasedLocalPause,
    suppressProgressToast,
    // A negatively offset host may still be in its bounded zero-start hold
    // after this guest has started. Its first ordinary heartbeat can arrive
    // later than the usual readiness/cooldown allowance.
    until:
      performance.now() +
      MANUAL_RENDEZVOUS_RETRY_MAX_MS +
      RENDEZVOUS_COOLDOWN_MS +
      MANUAL_SYNC_OFFSET_LIMIT_SEC * 1000,
    waitingForSnapshot: false,
  };
  runManualOffsetApplyRendezvous();
}

function runManualOffsetApplyRendezvous(): void {
  const pending = _pendingManualOffsetApply;
  if (!pending) return;
  if (!isCurrentManualOffsetApply(pending)) {
    clearPendingManualOffsetApply();
    return;
  }
  if (performance.now() >= pending.until) {
    clearPendingManualOffsetApply();
    if (pending.releasedLocalPause) setLocalYouTubePaused(true);
    if (pending.waitingForSnapshot) showToast(t('toast.yt_rendezvous_no_data'));
    return;
  }

  // Zero-start retires the legacy snapshot, and its timeline calibration does
  // not seed one. Preserve an already accepted edit until the next ordinary
  // heartbeat, without repeating the no-data toast every 250ms. UI preflight
  // still reports no-data immediately; only this owned, bounded intent waits.
  const result = guestRendezvousSync({
    deferMissingHostSnapshot: true,
    suppressProgressToast: pending.suppressProgressToast,
  });
  // An iframe command may synchronously cancel this run or accept a new edit.
  if (_pendingManualOffsetApply !== pending) return;
  if (result.status === 'busy' || result.status === 'awaiting-snapshot') {
    pending.waitingForSnapshot = result.status === 'awaiting-snapshot';
    queueManualOffsetApplyRetry();
    return;
  }

  clearPendingManualOffsetApply();
  if (pending.releasedLocalPause && !didGuestRendezvousStart(result)) setLocalYouTubePaused(true);
}

function setCoordinatorManualYouTubeOffset(
  requestedOffsetSeconds: number,
  inputMode?: 'debounced' | 'committed',
): void {
  if (
    isYouTubeStartSyncOwned() ||
    !isCanonicalYouTubeManualOffsetEndpoint() ||
    !Number.isFinite(requestedOffsetSeconds) ||
    !isPlaybackModeYouTube()
  ) {
    return;
  }
  const player = getYouTubePlayer();
  if (!player?.getCurrentTime || !player.seekTo) return;
  if (inputMode) {
    requestUserStandardHostManualOffsetTransaction(player, requestedOffsetSeconds, inputMode);
  } else {
    requestStandardHostManualOffsetTransaction(player, requestedOffsetSeconds);
  }
}

// Spoofing defense helper: only accept host broadcasts from hostConn.
function isHostBroadcast(conn: DataConnection | undefined): boolean {
  const hostConn = getState('network.hostConn');
  return !!hostConn?.open && conn === hostConn;
}

// ─── Automatic Small-Drift Realign (Guest) ────────────────────────
// The heartbeat seek only fixes drift above DRIFT_SEEK_THRESHOLD_SEC, so a
// few hundred ms (e.g. a late fallback start) otherwise persists until someone
// presses Sync. A confirmed, stable offset earns one silent precision
// rendezvous. Each one briefly pauses the iframe, so a cooldown and a
// per-occurrence budget keep the cure rarer than the drift.

// Timer-level cross-check of the ownership records consulted below: an
// automatic realign must never land on a scheduled or in-flight action. The
// native-control owner query (NATIVE_CONTROL_PROTECTED_TIMERS, end of file)
// is this list without the follow-up realign, which must not hold a native
// PLAY or PAUSE for its whole wait.
const SMALL_DRIFT_BUSY_TIMERS = [
  'yt-clock-action',
  'yt-seek-play',
  'yt-rendezvous-buffer',
  'yt-rendezvous-play',
  'yt-rendezvous-calibrate',
  RENDEZVOUS_FOLLOW_UP_TIMER,
] as const;

/** Keep every correction on the same present-time canonical position. */
function projectPlayingHeartbeatTime(
  hostTime: number,
  hostState: number,
  hostClock: number,
): number {
  // An uncalibrated clock keeps the raw position.
  if (hostState !== 1 || !isClockCalibrated()) return hostTime;
  const elapsedMs = getHostNow() - hostClock;
  // A timestamp just ahead of our estimate must never project playback backward.
  return Number.isFinite(elapsedMs) ? hostTime + Math.max(0, elapsedMs) / 1000 : hostTime;
}

/** Measures projected heartbeat drift only when an automatic realign may act on it. */
function sampleSmallHeartbeatDrift(
  player: YouTubePlayerInstance,
  hostTime: number,
  hostState: number,
  hostClock: number,
  duration: number,
  action: GuestStateAction,
  snapshot: HostPositionSnapshot | null,
): SmallDriftSample | null {
  const now = performance.now();
  // A frozen host clock (ad onset) reads as growing guest lead before the ad
  // detector confirms it, so any stale-frame suspicion disqualifies a sample.
  if (
    !snapshot ||
    !isCurrentStateAction(action) ||
    _rt.lastHostSnapshot !== snapshot ||
    hostState !== 1 ||
    !isClockCalibrated() ||
    getState('room.context').kind === 'pro' ||
    _rt.hostAdPauseActive ||
    _rt.hostTimeStaleCount > 0 ||
    isLocalYouTubePaused() ||
    isYouTubeStartTimelineHeld() ||
    isGuestYouTubeTransitionPending() ||
    _rt.rendezvousFollowUp ||
    SMALL_DRIFT_BUSY_TIMERS.some((name) => getManagedTimer(name) !== null) ||
    now < _rt.autoSyncUntil ||
    now - _rt.lastAutoRealignAt < STANDARD_AUTO_REALIGN_COOLDOWN_MS
  ) {
    return null;
  }

  const clock = getClockCorrectionQuality();
  const clockLease = captureRendezvousClockLease();
  const projectedHostTime = hostTime + Math.max(0, clockLease.hostNow() - hostClock) / 1000;

  let guestState: number | undefined;
  let currentTime: number;
  let videoId: string;
  try {
    guestState = player.getPlayerState?.();
    currentTime = player.getCurrentTime();
    videoId = player.getVideoData?.()?.video_id || '';
  } catch {
    return null;
  }
  if (guestState !== 1 || !Number.isFinite(currentTime)) return null;

  const subIndex = getState('youtube.currentSubIndex') ?? -1;
  const occurrenceKey = `${getCurrentQueueItemId() ?? ''}|${videoId}|${subIndex}`;
  const budget = _rt.autoRealignBudget;
  if (
    budget?.occurrenceKey === occurrenceKey &&
    budget.count >= STANDARD_AUTO_REALIGN_MAX_PER_OCCURRENCE
  ) {
    return null;
  }

  const expectedManualTime = projectedHostTime + getYouTubeManualOffsetSec();
  const expectedLocalTime =
    expectedManualTime + guestAudibleLeadAtTargetMs(expectedManualTime, duration) / 1000;
  if (!hasAutoRealignRunway(player, projectedHostTime, expectedLocalTime, duration)) return null;

  const driftMs = (currentTime - expectedLocalTime) * 1000;
  const magnitudeMs = Math.abs(driftMs);
  // A full correction using an uncertain midpoint can make an aligned player
  // worse. Retain the 150ms trigger and also require |drift| > 2U: under the fixed-clock bound,
  // even the worst correction residual is smaller than the smallest true drift.
  // This bounds clock error only, not iframe observation or audio output error.
  // This gates optional auto precision only: explicit controls, recovery and
  // the separate large-drift policy retain their existing behavior.
  if (
    !Number.isFinite(driftMs) ||
    magnitudeMs < STANDARD_AUTO_REALIGN_DRIFT_THRESHOLD_MS ||
    magnitudeMs >= DRIFT_SEEK_THRESHOLD_SEC * 1000
  )
    return null;
  if (!clock.eligible || clock.uncertaintyMs === null || magnitudeMs <= 2 * clock.uncertaintyMs) {
    recordAutomaticRealignObservation({
      occurrenceKey,
      stage: 'blocked',
      reason: clock.eligible ? 'uncertainty' : clock.reason,
      driftMs,
      triggerMs: STANDARD_AUTO_REALIGN_DRIFT_THRESHOLD_MS,
      clock,
    });
    return null;
  }
  return {
    occurrenceKey,
    driftMs,
    clockEpoch: clock.epoch,
    clockOffsetMs: clock.offsetMs,
    clockPrecisionMs: clock.precisionMs,
    clockLease,
    clockQuality: clock,
    action,
    snapshot,
  };
}

function observeAutomaticDecision(
  sample: SmallDriftSample,
  stage: 'blocked' | 'admitted' | 'recovery',
  reason: string,
): void {
  recordAutomaticRealignObservation({
    occurrenceKey: sample.occurrenceKey,
    stage,
    reason,
    driftMs: sample.driftMs,
    triggerMs: STANDARD_AUTO_REALIGN_DRIFT_THRESHOLD_MS,
    clock: sample.clockQuality,
  });
}

/** Admission and execution must refer to the same measurement and command. */
function isAutomaticAdmissionCurrent(sample: SmallDriftSample): boolean {
  const clock = getClockCorrectionQuality();
  return (
    isCurrentStateAction(sample.action) &&
    _rt.lastHostSnapshot === sample.snapshot &&
    !isLocalYouTubePaused() &&
    sample.clockLease.isContinuous() &&
    clock.eligible &&
    clock.epoch === sample.clockEpoch &&
    clock.offsetMs === sample.clockOffsetMs
  );
}

/** Extends the same-sign streak and acts once it is confirmed. */
function confirmSmallHeartbeatDrift(
  sample: SmallDriftSample,
  prior: SmallDriftStreak | null,
): void {
  if (
    !isCurrentStateAction(sample.action) ||
    _rt.lastHostSnapshot !== sample.snapshot ||
    isLocalYouTubePaused()
  )
    return;
  if (!isAutomaticAdmissionCurrent(sample)) {
    observeAutomaticDecision(sample, 'blocked', 'clock-changed');
    return;
  }
  const sign = sample.driftMs > 0 ? 1 : -1;
  const count =
    prior?.occurrenceKey === sample.occurrenceKey &&
    prior.sign === sign &&
    prior.clockEpoch === sample.clockEpoch &&
    Math.abs(prior.clockOffsetMs - sample.clockOffsetMs) <= sample.clockPrecisionMs
      ? prior.count + 1
      : 1;
  if (count < STANDARD_AUTO_REALIGN_CONFIRMATIONS) {
    _rt.smallDriftStreak = {
      occurrenceKey: sample.occurrenceKey,
      sign,
      count,
      clockEpoch: sample.clockEpoch,
      clockOffsetMs: sample.clockOffsetMs,
    };
    return;
  }

  log.debug(
    `[YouTube Sync] Drift ${sample.driftMs.toFixed(0)}ms held for ${count} heartbeats. Automatic precision rendezvous`,
  );
  // Admission resets the streak. A buffer-gate fallback here owes no follow-up;
  // fresh heartbeats must confirm any remaining drift again.
  const result = guestRendezvousSync({
    silent: true,
    suppressProgressToast: true,
    realign: 'automatic',
    automaticAdmission: sample,
  });
  if (result.status !== 'started') return;
  observeAutomaticDecision(sample, 'admitted', 'admitted');
  _rt.lastAutoRealignAt = performance.now();
  const budget = _rt.autoRealignBudget;
  _rt.autoRealignBudget = {
    occurrenceKey: sample.occurrenceKey,
    count: budget?.occurrenceKey === sample.occurrenceKey ? budget.count + 1 : 1,
  };
}

/**
 * A seek to the room's place makes the iframe load anew. On a slow network the
 * room is over the threshold ahead again by the time that has played a little,
 * so heartbeats alone would send such a guest on for good, silent most of the
 * time. It loads further ahead instead, and plays when the room gets there.
 */
function waitAheadOfRoom(
  player: YouTubePlayerInstance,
  guestState: number | undefined,
  roomTime: number,
): boolean {
  if (guestState !== 3 && !hasGuestPlayedOn(guestState, player.getCurrentTime())) return false;
  return (
    getGuestMarginSec(player, guestState, roomTime) > RENDEZVOUS_MARGIN_SEC &&
    guestRendezvousSync({ silent: true, realign: 'catch-up' }).status === 'started'
  );
}

// ─── Handle YouTube Sync (Guest) ──────────────────────────────────

function handleYouTubeSync(data: Record<string, unknown>, conn?: DataConnection): void {
  // Drop YOUTUBE_SYNC frames not arriving via hostConn. Without this, a
  // malicious peer can send {videoId:'X',
  // time:0, state:1}; when the guest is in PLAYING_YOUTUBE, the
  // videoId-mismatch branch calls player.loadVideoById('X'), forcing
  // arbitrary content onto the guest. Even outside PLAYING_YOUTUBE the
  // pre-guard updateHostSnapshot below would poison _rt.lastHostSnapshot,
  // breaking the next legitimate rendezvous calibration. Apply the same
  // trust-boundary guard to both YOUTUBE_SYNC and YOUTUBE_STATE.
  if (!isHostBroadcast(conn)) return;
  if (data.queueItemId !== getCurrentQueueItemId()) return;

  // Small-drift confirmation needs consecutive comparable heartbeats. Only a
  // heartbeat that reaches the drift sample below can extend the streak, so
  // every early return in between resets it.
  const priorSmallDriftStreak = _rt.smallDriftStreak;
  _rt.smallDriftStreak = null;

  const player = getYouTubePlayer();
  const sessionId = getCurrentSessionId();
  const heartbeatAction = player ? makeGuestStateAction(player) : null;

  // Record the host snapshot BEFORE the YouTube-mode guard. Late-join
  // bootstrap frames arrive while the guest is still inside
  // loadYouTubeVideo (not yet in YouTube playback mode), so dropping the frame
  // here leaves lastHostSnapshot null and the user hits "No host playback
  // data" when trying to rendezvous — especially when joining while the
  // host is on the 2nd/3rd sub-video and the next heartbeat is seconds
  // away. The snapshot is pure data (no side effects), safe to persist
  // pre-guard. The autoSyncUntil cooldown below still suppresses drift
  // *correction*, and the guard still protects every side-effectful path.
  const hostTime = Number(data.time) || 0;
  const hostState = Number(data.state);
  const hostSubIndex = data.subIndex as number | undefined;
  const hostClock = data.hostClock as number;
  updateHostSnapshot(hostTime, hostState, hostClock, (data.videoId as string) || '', hostSubIndex);
  const heartbeatSnapshot = _rt.lastHostSnapshot;

  // This speaker may still be waiting for its negative manual offset after
  // the host has resumed ordinary heartbeats. Keep those snapshots fresh,
  // but leave iframe and play-intent ownership with its scheduled release or
  // bounded fallback. Otherwise the legacy PLAYING projection starts it
  // early. Explicit YOUTUBE_STATE/PLAY/STOP commands retain their separate
  // cancellation paths and can supersede this local wait immediately.
  if (isYouTubeStartTimelineHeld()) return;

  // A paused/stopped canonical snapshot carries no scripted-play intent.
  // Clear both pieces before the player/mode readiness guard so a paused
  // late-join bootstrap cannot inherit the load's iOS watchdog or recreate a
  // tap gate while its iframe is still UNSTARTED.
  if (hostState === 2 || hostState === 0 || hostState === -1) {
    setYtAutoplayIntent(false);
    hideYouTubeTapToPlayGateFromSync();
  }

  const isManual = !!data.isManual;
  if (isManual) setLocalYouTubePaused(false);
  if (!player || !isPlaybackModeYouTube() || !player.getCurrentTime) {
    if (isManual) deferManualRendezvousUntilReady('player-or-app-state-not-ready');
    return;
  }

  // Host is alive — cancel any pending guest-ENDED fallback. The 5s fallback
  // would otherwise drop the guest out of YouTube mode even though the host
  // is still broadcasting heartbeats for a freshly loaded next track.
  cancelGuestEndedFallbackFromSync();

  // Manual sync (Host clicks Sync button) ALWAYS bypasses the cooldown.
  // This gate is also what protects the videoId-mismatch block below from
  // interrupting an in-progress loadVideoById (handleYouTubeState raises
  // autoSyncUntil when it initiates a load). Explicit state commands use
  // last-action-wins, but periodic sync must keep this gate. No writer
  // runs between here and the mismatch block within one invocation — the
  // function has no awaits, so no inner re-check is needed. Restore one if
  // this gate is ever relaxed.
  if (!isManual && performance.now() < _rt.autoSyncUntil) return;

  let resumeAfterHostAd = false;
  try {
    // If this is a manual sync request from the host, trigger precision rendezvous immediately
    if (isManual) {
      if (!isManualRendezvousReady(player)) {
        deferManualRendezvousUntilReady('player-api-not-ready');
        return;
      }
      clearPendingManualRendezvous();
      log.info('[YouTube Sync] Received manual sync request. Triggering precision rendezvous');
      const result = guestRendezvousSync();
      if (result.status === 'busy') {
        // A new seek cancels the prior countdown, but must retain the iframe's
        // cooldown. Its mandatory Stage 2 is an intent to finish precision
        // alignment, so retry it instead of silently falling back to drift sync.
        deferManualRendezvousUntilReady('rendezvous-busy', result.retryAfterMs);
      }
      return;
    }

    // Apply the host title so late joiners receive complete track metadata.
    const hostTitle = data.title as string | undefined;
    if (hostTitle) {
      updatePlaybackTrackTitle(hostTitle);
    }

    // ── Host ad detection ──
    if (hostState === 1) {
      if (
        _rt.lastHostSyncTime !== null &&
        Math.abs(hostTime - _rt.lastHostSyncTime) < HOST_AD_STALE_DIFF_SEC
      ) {
        _rt.hostTimeStaleCount++;
        if (_rt.hostTimeStaleCount >= HOST_AD_STALE_THRESHOLD) {
          if (!_rt.hostAdPauseActive) {
            _rt.hostAdPauseActive = true;
            setYouTubeNativeControlHostAdActive(true);
            if (player.pauseVideo) player.pauseVideo();
            showToast(t('toast.host_ad'));
            log.debug('[YouTube Sync] Host ad detected. Pausing guest');
          }
          _rt.lastHostSyncTime = hostTime;
          return; // Skip drift correction while ad is playing
        }
      } else {
        // Host time is moving again
        if (_rt.hostAdPauseActive) {
          _rt.hostAdPauseActive = false;
          setYouTubeNativeControlHostAdActive(false);
          resumeAfterHostAd = true;
          // The ordinary state-recovery path below restores the audible target.
          log.debug('[YouTube Sync] Host ad ended');
        }
        _rt.hostTimeStaleCount = 0;
      }
      _rt.lastHostSyncTime = hostTime;
    } else {
      // Host explicitly paused — reset ad detection
      _rt.hostTimeStaleCount = 0;
      _rt.lastHostSyncTime = null;
      if (_rt.hostAdPauseActive) {
        _rt.hostAdPauseActive = false;
        setYouTubeNativeControlHostAdActive(false);
      }
    }

    // Heartbeats can observe ENDED/UNSTARTED before the host's iframe callback
    // advances the queue. They carry no permission to load or resume a video.
    // An ENDED or CUED iframe is already stopped, so repeating the call on
    // every heartbeat only churns it. UNSTARTED is still stopped: a load in
    // flight would autoplay, audibly, before the pause-back guard caught it.
    if (hostState === 0 || hostState === -1) {
      const guestState = player.getPlayerState?.();
      if (guestState !== 0 && guestState !== 5) player.stopVideo?.();
      return;
    }

    // Keep the guest video ID aligned across Mix ordering and sub-video advances.
    // Single-video mode: always drive guest via loadVideoById. We never call
    // playVideoAt / loadPlaylist so the iframe's native playlist engine
    // stays dormant and the guest stays on one video at a time.
    const hostVideoId = (data.videoId as string) || '';
    if (hostVideoId && player.getVideoData) {
      const guestVideoId = player.getVideoData()?.video_id || '';
      if (guestVideoId && hostVideoId !== guestVideoId) {
        log.info(
          `[YouTube Sync] Video mismatch: guest=${guestVideoId}, host=${hostVideoId}. Loading by video ID`,
        );
        if (hostState === 2) {
          // A paused host can change videos before this guest finishes its
          // outgoing load. Loading autoplays; cue the authoritative position
          // without borrowing the outgoing video's duration or play intent.
          if (player.cueVideoById) {
            if (
              !prepareYouTubeMediaReplacementFromSync(player, {
                videoId: hostVideoId,
                subIndex: hostSubIndex ?? 0,
                autoplay: false,
                queueItemId: data.queueItemId as QueueItemId,
                sessionId,
              })
            )
              return;
            updatePlaybackTrackDetails({ artist: null });
            expectYouTubeMetadataVideoIdFromSync(hostVideoId);
            player.cueVideoById(hostVideoId, applyYouTubeManualOffset(hostTime, 0));
            invalidateYtDurationCacheFromSync();
            if (hostSubIndex !== undefined && hostSubIndex !== -1) {
              setYouTubeSubIndex(hostSubIndex);
            }
          } else {
            player.pauseVideo?.();
          }
          return;
        }
        if (typeof player.loadVideoById === 'function') {
          if (
            !prepareYouTubeMediaReplacementFromSync(player, {
              videoId: hostVideoId,
              subIndex: hostSubIndex ?? 0,
              autoplay: true,
              queueItemId: data.queueItemId as QueueItemId,
              sessionId,
            })
          )
            return;
          updatePlaybackTrackDetails({ artist: null });
          expectYouTubeMetadataVideoIdFromSync(hostVideoId);
          cancelClockAction();
          clearManagedTimer('yt-seek-play');
          loadGuestPlayingVideo(player, hostVideoId, hostTime, makeGuestStateAction(player));
          // The new video's duration isn't reported until the iframe buffers
          // it. Invalidate the cache now so the seekbar doesn't keep showing
          // the previous video's total time during the load window.
          invalidateYtDurationCacheFromSync();
          if (hostSubIndex !== undefined && hostSubIndex !== -1) {
            setYouTubeSubIndex(hostSubIndex);
          }
        }
        _rt.autoSyncUntil = Math.max(_rt.autoSyncUntil, performance.now() + LOAD_DRIFT_SUPPRESS_MS);
        return;
      }
    }

    // Sub-index state alignment — videoId already matched above, so if the
    // subIndex tracked in state still differs we just need to update state
    // (no player call needed; iframe is already on the right videoId).
    const currentSubIndex = getState('youtube.currentSubIndex') ?? -1;
    if (hostSubIndex !== undefined && hostSubIndex !== -1 && hostSubIndex !== currentSubIndex) {
      log.debug(`[YouTube Sync] Sub-index state alignment: ${currentSubIndex} -> ${hostSubIndex}`);
      setYouTubeSubIndex(hostSubIndex);
    }

    if (isLocalYouTubePaused()) {
      log.debug('[YouTube Sync] Local pause active; skipping heartbeat drift/play correction');
      return;
    }

    // Drift correction includes the guest's YouTube-specific manual offset.
    // YouTube manual offset is separate from the local-file Web Audio offset.
    // Drift correction (skip if duration not loaded yet)
    const duration = readYouTubeLength(player);
    // A delayed heartbeat describes where the host was when it was sent.
    // Coarse seeks and buffering recovery must use the same age compensation
    // as small-drift sampling, or the correction itself rewinds an aligned guest.
    const projectedHostTime = projectPlayingHeartbeatTime(hostTime, hostState, hostClock);
    const rawManualTime = projectedHostTime + getYouTubeManualOffsetSec();
    const rawCompensatedTime =
      rawManualTime +
      (hostState === 1 ? guestAudibleLeadAtTargetMs(rawManualTime, duration) / 1000 : 0);
    if (
      hostState === 1 &&
      player.getPlayerState?.() === 0 &&
      (guestAudibleLeadMs() > 0 || getYouTubeManualOffsetSec() > 0) &&
      duration > 0 &&
      rawManualTime + guestAudibleLeadMs() / 1000 >= duration
    ) {
      // A speaker running ahead, by its output lead or its manual offset, can
      // naturally end before the host. Wait for its next occurrence instead of
      // playing an ended iframe, which restarts the video from its beginning.
      // Keep holding when a delayed PLAYING snapshot projects to/past the end;
      // the elapsed time does not authorize restarting the completed occurrence.
      return;
    }
    // Sampled before either correction below touches the iframe.
    const smallDrift = resumeAfterHostAd
      ? null
      : sampleSmallHeartbeatDrift(
          player,
          hostTime,
          hostState,
          hostClock,
          duration,
          heartbeatAction!,
          heartbeatSnapshot,
        );
    if (!isCurrentStateAction(heartbeatAction!) || _rt.lastHostSnapshot !== heartbeatSnapshot)
      return;
    let seekCorrected = false;
    // The iframe is about to play the room's place.
    let stillLoads = false;
    if (knowsYouTubeTimeline(player)) {
      const compensatedTime = reachYouTubePosition(
        player,
        clampYouTubeTime(rawCompensatedTime, duration),
      );
      const currentTime = player.getCurrentTime();
      const drift = Math.abs(currentTime - compensatedTime);
      const guestState = player.getPlayerState?.();
      const isOff = drift > DRIFT_SEEK_THRESHOLD_SEC;
      if (isOff) {
        const isAhead = currentTime > compensatedTime;
        // A host that waits for data stands still. Going back to it now would repeat
        // the same seconds until it plays on, and this guest is aligned then anyway.
        if (isAhead && hostState === 3 && guestState === 1) return;
        if (!isAhead && hostState === 1 && waitAheadOfRoom(player, guestState, compensatedTime))
          return;
      } else if (guestState === 1) {
        forgetGuestSeek();
      } else {
        stillLoads = !resumeAfterHostAd && isGuestSeekLoading(guestState);
      }

      const outputRecovery =
        hostState === 1 && (resumeAfterHostAd || guestState !== 1) && guestAudibleLeadMs() !== 0;
      if (isOff && player.seekTo && !outputRecovery) {
        log.debug(
          `[YouTube Sync] Drift ${drift.toFixed(1)}s, seeking to ${compensatedTime.toFixed(1)}s`,
        );
        player.seekTo(compensatedTime, true);
        // An ad ignores the seek, and its end would count as a load.
        if (guestState !== 1 || hasGuestPlayedOn(guestState, currentTime)) noteGuestSeek();
        else forgetGuestSeek();
        seekCorrected = true;
      }
    }

    // State sync (always applied, even when duration not loaded)
    if (player.getPlayerState && player.playVideo && player.pauseVideo) {
      const ytState = player.getPlayerState();
      if (hostState === 1 && (resumeAfterHostAd || ytState !== 1)) {
        if (guestAudibleLeadMs() !== 0) {
          // This start seeks, too, so it would load the same place once more.
          if (stillLoads) return;
          cancelClockAction();
          clearManagedTimer('yt-seek-play');
          executeImmediate(player, 1, projectedHostTime, duration, makeGuestStateAction(player));
        } else {
          setYtAutoplayIntent(true);
          player.playVideo();
        }
      } else if (hostState === 2 && ytState !== 2) {
        player.pauseVideo();
        settleSilentYouTubePause(player);
      }
    }

    // A sample implies both sides were already PLAYING, so the state sync above
    // left the iframe alone. The coarse seek owns anything it just corrected.
    if (smallDrift && !seekCorrected) confirmSmallHeartbeatDrift(smallDrift, priorSmallDriftStreak);
  } catch (e) {
    log.error('[YouTube Sync] Error:', e);
  }
}

// ─── Guest Rendezvous Sync ────────────────────────────────────────
/**
 * Guest-initiated precise re-alignment, SMPTE slave-sync style.
 *
 * Unlike the host-side 2-stage broadcast (`scheduleYtAutoSync`), this does NOT
 * disturb the host or other guests. The guest pre-seeks to a future host
 * position (host_pos_now + margin), pauses until buffer is ready, then
 * fires `playVideo()` at precisely the moment that guest's audible output
 * will coincide with the canonical room timeline reaching that position.
 *
 * Timing math:
 *   target_pos  = host_pos_extrapolated(now) + margin
 *   T_host_reach_target = hostClockAt_snapshot
 *                       + (target_pos - hostPosition_snapshot) * 1000
 *   playCallAt  = T_host_reach_target - guestPlayLatency
 *   -> guest_audible = playCallAt + guestPlayLatency = T_host_reach_target
 *      which is exactly when the room timeline reaches target_pos.
 *
 * After play starts, drift vs. extrapolated host position is measured
 * and `youtube.guestPlayLatency` is nudged via EMA for next-call convergence.
 *
 * Called by the sync button handler when role=guest in YouTube mode.
 */
interface GuestRendezvousOptions {
  silent?: boolean;
  suppressProgressToast?: boolean;
  /** A bounded manual-apply owner may wait for the next ordinary heartbeat. */
  deferMissingHostSnapshot?: boolean;
  /**
   * The participant tapped the play prompt, which is gone now. Where a running
   * start or the next heartbeat will play this iframe, report progress instead
   * of asking for another try.
   */
  playPrompt?: true;
  /**
   * Marks a re-alignment this module started on its own. Such an attempt never
   * owes a follow-up after a buffer-gate fallback, so each chain stays bounded.
   */
  realign?: 'follow-up' | 'automatic' | 'catch-up';
  automaticAdmission?: SmallDriftSample;
  /**
   * The participant pressed Sync: it also ends their own pause, as a media-key
   * PLAY does. Automatic alignments leave that pause alone.
   */
  releaseLocalPause?: true;
  /** Playback runs again, precisely or late. A press during a running attempt waits for that one. */
  onComplete?: () => void;
}

type GuestRendezvousStatus =
  'started' | 'completed' | 'busy' | 'not-ready' | 'no-data' | 'awaiting-snapshot';

interface GuestRendezvousResult {
  status: GuestRendezvousStatus;
  retryAfterMs?: number;
  /** Busy only until a newer host snapshot: the host was BUFFERING/CUED, or
   *  its snapshot names another occurrence. Polling cannot change that. */
  awaitHostSnapshot?: true;
  /** Busy because of another alignment: 'running' will call `onComplete`,
   *  'recent' already played within the cooldown. */
  alignment?: 'running' | 'recent';
}

function didGuestRendezvousStart(result: GuestRendezvousResult): boolean {
  return result.status === 'started' || result.status === 'completed';
}

export function guestRendezvousSync(opts: GuestRendezvousOptions = {}): GuestRendezvousResult {
  // The person asked for this video, so a player that still refuses it says so again.
  if (opts.releaseLocalPause) forgetTrackLoadFailureNotice();
  if (!opts.releaseLocalPause || !isLocalYouTubePaused()) return startGuestRendezvous(opts);
  setLocalYouTubePaused(false);
  const result = startGuestRendezvous(opts);
  // Busy keeps the wish to play: retry once the cooldown or the host allows it.
  // A running attempt plays by itself.
  if (result.status === 'busy') {
    if (result.alignment !== 'running')
      deferManualRendezvousUntilReady('local-play', result.retryAfterMs);
  } else if (!didGuestRendezvousStart(result)) setLocalYouTubePaused(true);
  return result;
}

function startGuestRendezvous(opts: GuestRendezvousOptions): GuestRendezvousResult {
  if (
    opts.realign === 'automatic' &&
    (!opts.automaticAdmission || !isAutomaticAdmissionCurrent(opts.automaticAdmission))
  ) {
    return { status: 'not-ready' };
  }
  const notify = (message: string): void => {
    if (!opts.silent) showToast(message);
  };
  const notifyProgress = (message: string): void => {
    if (!opts.suppressProgressToast) notify(message);
  };
  if (isYouTubeStartSyncOwned()) {
    if (opts.playPrompt) notifyProgress(t('toast.yt_rendezvous_start'));
    else notify(t('toast.sync_not_ready'));
    return { status: 'not-ready' };
  }
  const player = getYouTubePlayer();
  if (!player || !isPlaybackModeYouTube()) {
    notify(t('toast.sync_not_ready'));
    return { status: 'not-ready' };
  }
  const hostConn = getState('network.hostConn');
  if (!hostConn?.open) {
    notify(t('toast.sync_not_ready'));
    return { status: 'not-ready' };
  }
  if (!player.getCurrentTime || !player.seekTo || !player.pauseVideo || !player.playVideo) {
    notify(t('toast.yt_rendezvous_no_data'));
    return { status: 'no-data' };
  }

  // Debounce: cooldown prevents rapid-fire calls that crash YouTube iframe
  const now = performance.now();
  const running = _rt.rendezvous;
  if (running) {
    log.debug('[Rendezvous] Debounced: in progress');
    if (opts.onComplete && !running.released) (running.completions ??= []).push(opts.onComplete);
    return {
      status: 'busy',
      retryAfterMs: MANUAL_RENDEZVOUS_RETRY_MS,
      ...(opts.onComplete
        ? { alignment: running.released ? ('recent' as const) : ('running' as const) }
        : {}),
    };
  }
  const cooldownRemaining = RENDEZVOUS_COOLDOWN_MS - (now - _rt.lastRendezvousAt);
  if (cooldownRemaining > 0) {
    log.debug('[Rendezvous] Debounced: cooldown');
    return { status: 'busy', retryAfterMs: cooldownRemaining + 10, alignment: 'recent' };
  }

  // Need a fresh-enough host snapshot
  if (
    !_rt.lastHostSnapshot ||
    getHostNow() - _rt.lastHostSnapshot.hostClockAt > RENDEZVOUS_SNAPSHOT_MAX_AGE_MS
  ) {
    if (opts.playPrompt) notifyProgress(t('toast.yt_rendezvous_start'));
    if (opts.playPrompt || opts.deferMissingHostSnapshot) return { status: 'awaiting-snapshot' };
    notify(t('toast.yt_rendezvous_no_data'));
    return { status: 'no-data' };
  }

  const snapshot = _rt.lastHostSnapshot;
  const manualOffsetSec = getYouTubeManualOffsetSec();
  if (snapshot.hostState === 3 || snapshot.hostState === 5) {
    return { status: 'busy', retryAfterMs: MANUAL_RENDEZVOUS_RETRY_MS, awaitHostSnapshot: true };
  }
  if (snapshot.hostState !== 1 && snapshot.hostState !== 2) {
    notify(t('toast.sync_not_ready'));
    return { status: 'not-ready' };
  }
  let duration: number;
  let timelineKnown: boolean;
  let videoId: string;
  let marginSec: number;
  try {
    duration = readYouTubeLength(player);
    timelineKnown = knowsYouTubeTimeline(player);
    videoId = player.getVideoData?.()?.video_id || '';
    marginSec = getGuestMarginSec(
      player,
      player.getPlayerState?.(),
      snapshot.hostPosition + (getHostNow() - snapshot.hostClockAt) / 1000 + manualOffsetSec,
    );
  } catch (error) {
    log.debug('[Rendezvous] Player identity is not ready:', error);
    return { status: 'not-ready' };
  }
  // Nobody asked for these two, and the difference is small: silence that long is
  // worse. Once this iframe holds enough, the usual margin will do.
  if (
    marginSec > RENDEZVOUS_MARGIN_SEC &&
    (opts.realign === 'automatic' || opts.realign === 'follow-up')
  ) {
    return { status: 'not-ready' };
  }
  const subIndex = getState('youtube.currentSubIndex');
  if (!snapshotMatchesOccurrence(snapshot, videoId, subIndex)) {
    return { status: 'busy', retryAfterMs: MANUAL_RENDEZVOUS_RETRY_MS, awaitHostSnapshot: true };
  }
  const attempt: GuestRendezvousAttempt = {
    player,
    hostConn,
    queueItemId: getCurrentQueueItemId(),
    sessionId: getCurrentSessionId(),
    videoId,
    subIndex,
    ...(opts.onComplete ? { completions: [opts.onComplete] } : {}),
    ...(opts.automaticAdmission
      ? {
          clockLease: opts.automaticAdmission.clockLease,
          automaticEvidence: opts.automaticAdmission,
        }
      : {}),
  };
  if (opts.automaticAdmission && !isAutomaticAdmissionCurrent(opts.automaticAdmission)) {
    return { status: 'not-ready' };
  }

  // If host is paused, there's no playback to rendezvous with — just align position
  if (snapshot.hostState === 2) {
    _rt.rendezvous = attempt;
    noteRendezvousAdmitted();
    cancelClockAction();
    clearManagedTimer('yt-seek-play');
    if (!isCurrentRendezvous(attempt)) return { status: 'not-ready' };
    try {
      player.seekTo(
        applyYouTubeManualOffset(snapshot.hostPosition, duration, manualOffsetSec),
        true,
      );
      if (!isCurrentRendezvous(attempt)) return { status: 'not-ready' };
      player.pauseVideo();
    } catch {
      /* noop */
    }
    if (!isCurrentRendezvous(attempt)) return { status: 'not-ready' };
    notifyProgress(t('toast.yt_rendezvous_host_paused'));
    completeRendezvous(attempt);
    finishRendezvous(attempt);
    return { status: 'completed' };
  }

  // Clear any lingering timers from a prior attempt
  clearManagedTimer('yt-rendezvous-buffer');
  clearManagedTimer('yt-rendezvous-play');
  clearManagedTimer('yt-rendezvous-calibrate');

  const localPlayLatency = getEffectiveYouTubePlayLatencyMs();

  // Extrapolate host's current position
  const plannedClock = attempt.clockLease?.clock ?? captureRendezvousClock();
  const nowHost = plannedClock.hostMs;
  const hostPosNow = snapshot.hostPosition + (nowHost - snapshot.hostClockAt) / 1000;
  // A rendezvous must stay within this occurrence on BOTH timelines. Clamping
  // an out-of-range seek to the end would still schedule play after the host
  // has repeated/advanced. Keep the final intent queued without touching the
  // iframe until a new host snapshot/action supplies a playable target, or
  // until this iframe holds the part of a live that the room is about to play.
  const isPlayableTarget = (sec: number): boolean => {
    const target = hostPosNow + sec + manualOffsetSec;
    return (
      Number.isFinite(target) &&
      timelineKnown &&
      target >= 0 &&
      !isAtYouTubeEnd(target, duration) &&
      !isAtYouTubeEnd(hostPosNow + sec, duration) &&
      reachYouTubePosition(player, target) === target
    );
  };
  while (marginSec > RENDEZVOUS_MARGIN_SEC && !isPlayableTarget(marginSec)) {
    marginSec = Math.max(RENDEZVOUS_MARGIN_SEC, marginSec - 1);
  }
  if (!isPlayableTarget(marginSec)) {
    return { status: 'busy', retryAfterMs: MANUAL_RENDEZVOUS_RETRY_MS };
  }
  const targetPosition = hostPosNow + marginSec + manualOffsetSec;
  const audibleLeadMs = guestAudibleLeadAtTargetMs(targetPosition, duration);
  const guestPlayLatency = localPlayLatency - getLocalYouTubeAudibleOutputDelayMs() + audibleLeadMs;

  // Shared-clock instant when the canonical room reaches targetPosition.
  const tHostReachTarget = nowHost + marginSec * 1000;
  // Guest should call playVideo() guestPlayLatency ms before that
  const playCallAtHostClock = tHostReachTarget - guestPlayLatency;
  const calibration = createRendezvousCalibration(
    plannedClock,
    playCallAtHostClock,
    guestPlayLatency,
    manualOffsetSec,
    audibleLeadMs,
    getLocalYouTubeAudibleOutputDelayMs(),
  );

  log.debug(
    `[Rendezvous] Start: hostPosNow=${hostPosNow.toFixed(2)}s target=${targetPosition.toFixed(2)}s L_play=${guestPlayLatency}ms`,
  );

  _rt.rendezvous = attempt;
  noteRendezvousAdmitted();
  // Precision owns the physical pause/seek/release only after admission. An
  // earlier rough STATE countdown must not wake its newly prepared iframe.
  cancelClockAction();
  clearManagedTimer('yt-seek-play');
  if (!isCurrentRendezvous(attempt)) return { status: 'not-ready' };
  _rt.lastRendezvousAt = performance.now();
  // Suppress drift fighter for MARGIN + RENDEZVOUS_DRIFT_SUPPRESS_MS
  _rt.autoSyncUntil = performance.now() + marginSec * 1000 + RENDEZVOUS_DRIFT_SUPPRESS_MS;
  bus.emit('youtube:sync-loading', true, RENDEZVOUS_LOADING_OWNER);
  notifyProgress(t('toast.yt_rendezvous_start'));
  if (!isCurrentRendezvous(attempt)) return { status: 'not-ready' };

  // Step 1: seek to target + pause (stays paused while buffer fills)
  if (!checkRendezvousClockLease(attempt)) return { status: 'not-ready' };
  try {
    if (attempt.clockLease) {
      const interruptedPosition = player.getCurrentTime();
      if (!checkRendezvousClockLease(attempt)) return { status: 'not-ready' };
      const clock = getClockCorrectionQuality();
      if (
        !Number.isFinite(interruptedPosition) ||
        interruptedPosition < 0 ||
        !clock.eligible ||
        clock.offsetMs !== attempt.clockLease.clock.offsetMs ||
        isLocalYouTubePaused() ||
        _rt.lastHostSnapshot?.hostState !== 1
      ) {
        finishRendezvous(attempt);
        return { status: 'not-ready' };
      }
      attempt.interruptedPosition = interruptedPosition;
      attempt.interruptedAtMs = performance.now();
      attempt.pausedByAttempt = true;
    }
    player.pauseVideo();
    if (!checkRendezvousClockLease(attempt)) return { status: 'not-ready' };
    player.seekTo(targetPosition, true);
    noteGuestSeek(true);
    if (!checkRendezvousClockLease(attempt)) return { status: 'not-ready' };
  } catch (e) {
    log.warn('[Rendezvous] seek/pause threw:', e);
    finishRendezvous(attempt);
    return { status: 'not-ready' };
  }

  // Step 2: buffer gate — poll player state until PAUSED (2) or CUED (5)
  // YT states: -1=unstarted 0=ended 1=playing 2=paused 3=buffering 5=cued
  const operationHostNow = (): number => attempt.clockLease?.hostNow() ?? getHostNow();
  const bufferDeadline = attempt.clockLease
    ? tHostReachTarget - RENDEZVOUS_BUFFER_DEADLINE_OFFSET_MS
    : operationHostNow() + marginSec * 1000 - RENDEZVOUS_BUFFER_DEADLINE_OFFSET_MS;
  const maxBufferChecks = Math.max(
    RENDEZVOUS_BUFFER_MAX_CHECKS,
    (marginSec * 1000) / RENDEZVOUS_BUFFER_CHECK_INTERVAL_MS,
  );
  let bufferChecks = 0;
  let isScheduled = false;
  let hasLanded = false;

  const checkBuffer = (): void => {
    if (!checkRendezvousClockLease(attempt)) return;
    const p = attempt.player;
    bufferChecks++;
    let pState = -1;
    let hasLoaded = false;
    try {
      pState = p.getPlayerState?.() ?? -1;
      hasLoaded = hasGuestLoaded(p, targetPosition);
      const landedOff = hasLoaded ? Math.abs(p.getCurrentTime() - targetPosition) : 0;
      if (!checkRendezvousClockLease(attempt)) return;
      // It loads whole parts, and lands at the start of the one it was sent into:
      // up to 2 s before the target, in a live up to 5 s. Now that it holds the
      // target, the same seek lands on it.
      if (landedOff > SEEK_LANDING_TOLERANCE_SEC && !hasLanded) {
        hasLanded = true;
        p.seekTo(targetPosition, true);
      }
    } catch {
      /* noop */
    }

    if (!checkRendezvousClockLease(attempt)) return;

    // One that was paused while it loaded stays BUFFERING although it has the place.
    const bufferReady = pState === 2 || pState === 5 || (pState === 3 && hasLoaded);
    const outOfTime = operationHostNow() > bufferDeadline;

    if (bufferReady && !isScheduled) {
      log.debug(`[Rendezvous] Buffer ready after ${bufferChecks} checks (state=${pState})`);
      isScheduled = true;
      scheduleRendezvousPlay(
        attempt,
        playCallAtHostClock,
        targetPosition,
        snapshot,
        manualOffsetSec,
        calibration,
        opts,
      );
    }
    if (!isScheduled && (outOfTime || bufferChecks > maxBufferChecks)) {
      log.warn(`[Rendezvous] Buffer gate timeout after ${bufferChecks} checks. Aborting`);
      // If the host is playing, fall back to a plain playVideo() so the
      // guest doesn't sit paused for up to one heartbeat (≤3s) waiting for
      // drift-correction to unpause it. Position will converge on the next
      // heartbeat's drift math — we just need to avoid the visible stall
      // and the misleading "Sync failed" toast when recovery is automatic.
      if (snapshot.hostState === 1 && pState !== 0 && isCurrentRendezvous(attempt)) {
        try {
          // Join the live audible position after preparation timed out. Reusing
          // the old future seek would lose both elapsed time and output lead.
          const liveHostTime =
            snapshot.hostPosition + (operationHostNow() - snapshot.hostClockAt) / 1000;
          // The room is just getting to the place a slow guest still loads, and
          // another seek would start that over.
          const keepsPlace =
            marginSec > RENDEZVOUS_MARGIN_SEC &&
            operationHostNow() - tHostReachTarget < DRIFT_SEEK_THRESHOLD_SEC * 1000;
          joinLiveHostPosition(attempt, liveHostTime, duration, opts, keepsPlace);
          return;
        } catch (e) {
          log.warn('[Rendezvous] fallback playVideo threw:', e);
        }
      } else {
        notify(t('toast.yt_rendezvous_timeout'));
      }
      finishRendezvous(attempt);
      return;
    }

    setManagedTimer('yt-rendezvous-buffer', checkBuffer, RENDEZVOUS_BUFFER_CHECK_INTERVAL_MS);
  };

  setManagedTimer('yt-rendezvous-buffer', checkBuffer, RENDEZVOUS_BUFFER_CHECK_INTERVAL_MS);
  return { status: 'started' };
}

/** Playback runs again: tell the attempt's own caller and everyone who joined it. */
function completeRendezvous(attempt: GuestRendezvousAttempt): void {
  attempt.released = true;
  const completions = attempt.completions ?? [];
  attempt.completions = [];
  for (const complete of completions) complete();
}

/** The planned release cannot happen: play from the host's present position now. */
function joinLiveHostPosition(
  attempt: GuestRendezvousAttempt,
  liveHostTime: number,
  duration: number,
  opts: GuestRendezvousOptions,
  /** The iframe already loads a place near enough to it. */
  keepsPlace = false,
): void {
  finishRendezvous(attempt);
  const fallback = makeGuestStateAction(attempt.player);
  if (keepsPlace) {
    noteGuestRelease();
    setYtAutoplayIntent(true);
    attempt.player.playVideo();
  } else {
    executeImmediate(attempt.player, 1, liveHostTime, duration, fallback);
  }
  if (!isCurrentStateAction(fallback)) return;
  // That start is late by YouTube's own seek->play latency, and drift
  // correction ignores anything under DRIFT_SEEK_THRESHOLD_SEC. Owe one
  // silent precision retry once the live position has buffered. A
  // module-started re-alignment never owes another (one per chain).
  if (!opts.realign) scheduleRendezvousFollowUp(attempt, liveHostTime, duration);
  completeRendezvous(attempt);
}

/**
 * The host's present position for a release that came too late, or null when
 * it must not play: no fresh PLAYING snapshot of this occurrence, or a
 * position at the end of the video on either timeline.
 */
function readLateReleaseHostTime(attempt: GuestRendezvousAttempt, duration: number): number | null {
  const snapshot = _rt.lastHostSnapshot;
  if (
    snapshot?.hostState !== 1 ||
    !snapshotMatchesOccurrence(snapshot, attempt.videoId, attempt.subIndex)
  )
    return null;
  const ageMs = getHostNow() - snapshot.hostClockAt;
  if (ageMs > RENDEZVOUS_SNAPSHOT_MAX_AGE_MS) return null;
  const hostTime = snapshot.hostPosition + Math.max(0, ageMs) / 1000;
  return isAtYouTubeEnd(hostTime, duration) ||
    isAtYouTubeEnd(resolveGuestPlayingTarget(hostTime, duration).localTime, duration)
    ? null
    : hostTime;
}

function scheduleRendezvousPlay(
  attempt: GuestRendezvousAttempt,
  playCallAtHostClock: number,
  targetPosition: number,
  snapshot: HostPositionSnapshot,
  manualOffsetSec: number,
  calibration: ReturnType<typeof createRendezvousCalibration>,
  opts: GuestRendezvousOptions = {},
): void {
  const notify = (message: string): void => {
    if (!opts.silent) showToast(message);
  };
  const notifyProgress = (message: string): void => {
    if (!opts.suppressProgressToast) notify(message);
  };
  if (!checkRendezvousClockLease(attempt)) return;
  const schedulingClock = captureRendezvousClock();
  calibration.schedule(schedulingClock);
  const operationHostNow = (): number => attempt.clockLease?.hostNow() ?? getHostNow();
  const waitMs = Math.max(0, playCallAtHostClock - operationHostNow());
  log.debug(`[Rendezvous] Scheduling playVideo in ${waitMs.toFixed(0)}ms`);

  setManagedTimer(
    'yt-rendezvous-play',
    () => {
      if (!checkRendezvousClockLease(attempt)) return;
      const p = attempt.player;
      try {
        const duration = readYouTubeLength(p);
        const timelineKnown = knowsYouTubeTimeline(p);
        if (!checkRendezvousClockLease(attempt)) return;
        const playerState = p.getPlayerState?.();
        if (!checkRendezvousClockLease(attempt)) return;
        if (
          attempt.clockLease &&
          operationHostNow() - playCallAtHostClock > RENDEZVOUS_BUFFER_DEADLINE_OFFSET_MS
        ) {
          restoreInterruptedRendezvous(attempt, 'late-release');
          return;
        }
        if (playerState === 0 || !timelineKnown || isAtYouTubeEnd(targetPosition, duration)) {
          finishRendezvous(attempt);
          return;
        }
        if (operationHostNow() - playCallAtHostClock > RENDEZVOUS_BUFFER_DEADLINE_OFFSET_MS) {
          // Never the old target. Staying paused would leave this guest silent
          // until the next heartbeat.
          const liveHostTime = readLateReleaseHostTime(attempt, duration);
          if (liveHostTime === null) finishRendezvous(attempt);
          else joinLiveHostPosition(attempt, liveHostTime, duration, opts);
          return;
        }
        setYtAutoplayIntent(true); // authorize this play past pause-back guard
        calibration.release();
        clearManagedTimer('yt-rendezvous-buffer');
        noteGuestRelease();
        p.playVideo();
      } catch (e) {
        log.warn('[Rendezvous] playVideo threw:', e);
        finishRendezvous(attempt);
        return;
      }
      if (!isCurrentRendezvous(attempt)) return;
      bus.emit('youtube:sync-loading', false, RENDEZVOUS_LOADING_OWNER);
      if (!isCurrentRendezvous(attempt)) return;
      notifyProgress(t('toast.yt_rendezvous_done'));
      completeRendezvous(attempt);
      if (!isCurrentRendezvous(attempt)) return;

      // Step 3: self-calibrate guestPlayLatency from measured drift (~800ms later)
      setManagedTimer(
        'yt-rendezvous-calibrate',
        () => {
          if (!isCurrentRendezvous(attempt)) return;

          // Defense: bail if state has changed since this timer was scheduled.
          // Host disconnect, mobile background+resume, or sleep/wake all leave
          // the snapshot stale or the connection broken — calibrating against
          // stale data would poison the persisted guestPlayLatency (it's
          // persisted to localStorage and inherited by future hard-reset
          // rejoins). Each guard catches a distinct trigger; any one is enough
          // to skip a corrupting update.
          // Retire only this exact attempt after sampling; a reentrant state
          // update must never clear a successor's timers or busy ownership.
          try {
            const snapshotAge = getHostNow() - snapshot.hostClockAt;
            if (snapshotAge > RENDEZVOUS_SNAPSHOT_MAX_AGE_MS) {
              calibration.skip('stale-snapshot');
              log.debug(
                `[Rendezvous] Calibration skipped: snapshot ${snapshotAge.toFixed(0)}ms stale`,
              );
              return;
            }
            if (typeof document !== 'undefined' && document.hidden) {
              calibration.skip('hidden');
              log.debug('[Rendezvous] Calibration skipped: page hidden (mobile background)');
              return;
            }

            const pCal = attempt.player;
            try {
              // Guard: skip calibration if the video changed during rendezvous.
              // A different video means guestPos and hostPosNowMeasured are from
              // different timelines — the resulting driftMs would be wildly wrong,
              // corrupting guestPlayLatency (EMA) for all future rendezvous.
              const currentVideoId = pCal.getVideoData?.()?.video_id || '';
              const snapshotVideoId = snapshot._videoId || '';
              // An empty snapshotVideoId means the snapshot was captured before the
              // guest's player initialized (late-join window). We can't prove the
              // host hasn't moved to a different video, so skip rather than risk
              // poisoning the EMA on a cross-timeline drift sample.
              if (!snapshotVideoId) {
                calibration.skip('video-mismatch');
                log.debug('[Rendezvous] Calibration skipped: snapshot has no videoId (late-join)');
                return;
              }
              if (currentVideoId !== snapshotVideoId) {
                calibration.skip('video-mismatch');
                log.debug('[Rendezvous] Calibration skipped: video changed during rendezvous');
                return;
              }
              // A live starts when its newest parts arrive, so its drift teaches
              // no lead, and the saved one is every other video's too.
              if (isYouTubeLive(pCal)) {
                calibration.skip('live');
                return;
              }

              const guestPos = pCal.getCurrentTime?.() ?? 0;
              // Re-extrapolate host position using the SAME snapshot (drift-free baseline)
              const hostPosNowMeasured =
                snapshot.hostPosition + (getHostNow() - snapshot.hostClockAt) / 1000;
              const duration = readYouTubeLength(pCal);
              const timelineKnown = knowsYouTubeTimeline(pCal);
              const playerState = pCal.getPlayerState?.();
              // Player reads (including the ownership check) can retire this
              // attempt. Fence them before recording an eligible learning sample.
              if (!isCurrentRendezvous(attempt) || _rt.rendezvous !== attempt) return;
              if (
                ![guestPos, hostPosNowMeasured, duration, manualOffsetSec].every(Number.isFinite)
              ) {
                calibration.skip('invalid-sample');
                return;
              }
              if (
                playerState !== 1 ||
                !timelineKnown ||
                isAtYouTubeEnd(guestPos, duration) ||
                isAtYouTubeEnd(hostPosNowMeasured, duration) ||
                isAtYouTubeEnd(hostPosNowMeasured + manualOffsetSec, duration)
              ) {
                calibration.skip(playerState !== 1 ? 'not-playing' : 'near-end');
                return;
              }
              const driftSec = guestPos - hostPosNowMeasured; // + = guest ahead, − = guest behind
              const driftMs = (driftSec - manualOffsetSec) * 1000;

              const current = getEffectiveYouTubePlayLatencyMs();
              // Learn media startup only: remove this attempt's uncorrected
              // callback lateness, and reject a changed clock or invalid sample.
              const next = calibration.learn(driftMs, current);
              if (next === null) return;
              if (next !== current) {
                setState('youtube.guestPlayLatency', next);
                try {
                  localStorage.setItem('musixquare-yt-play-latency', String(next));
                } catch {
                  /* storage unavailable — in-memory only is fine */
                }
              }

              log.debug(
                `[Rendezvous] Calibrate: drift=${driftMs.toFixed(0)}ms, L_play ${current} → ${next} (target=${targetPosition.toFixed(2)}s measured=${guestPos.toFixed(2)}s)`,
              );
            } catch (e) {
              calibration.skip('player-read-failed');
              log.debug('[Rendezvous] Calibration skipped:', e);
            }
          } finally {
            finishRendezvous(attempt, false);
          }
        },
        RENDEZVOUS_CALIBRATE_DELAY_MS,
      );
    },
    waitMs,
  );
}

function finishRendezvous(attempt: GuestRendezvousAttempt, releaseDrift = true): void {
  if (_rt.rendezvous !== attempt) return;
  _rt.rendezvous = null;
  if (releaseDrift) _rt.autoSyncUntil = 0;
  clearManagedTimer('yt-rendezvous-buffer');
  clearManagedTimer('yt-rendezvous-play');
  clearManagedTimer('yt-rendezvous-calibrate');
  bus.emit('youtube:sync-loading', false, RENDEZVOUS_LOADING_OWNER);
}

/**
 * Cancel any in-progress rendezvous sync. Called when the host takes a
 * disruptive action (pause/seek/video-change) during the guest's wait.
 */
export function cancelGuestRendezvous(): void {
  // An iframe that is paused while it loads says nothing more, so the pause
  // would count as a long load.
  forgetGuestSeek();
  // A newer pause/seek also retires work waiting for readiness or cooldown,
  // before that work has entered the active rendezvous phase.
  clearPendingManualRendezvous();
  clearPendingManualOffsetApply();
  clearRendezvousFollowUp();
  const attempt = _rt.rendezvous;
  if (!attempt) return;
  log.debug('[Rendezvous] Cancelled');
  clearManagedTimer('yt-rendezvous-calibrate');
  finishRendezvous(attempt);
}

/** A new playback run can reuse the same video and queue occurrence. */
export function invalidateGuestYouTubeTimeline(): void {
  cancelClockAction();
  clearManagedTimer('yt-seek-play');
  cancelGuestRendezvous();
  cancelGuestEndedFallbackFromSync();
  _rt.lastHostSnapshot = null;
  // A new run of the same occurrence (repeat-one) gets a fresh realign budget.
  _rt.smallDriftStreak = null;
  _rt.autoRealignBudget = null;
  resetAdDetection();
}

/**
 * Full reset of all guest-side YouTube sync module state. Called from
 * stopYouTubeMode so a mid-sync mode exit (user navigated away, mode
 * switch, session leave) doesn't leave stale flags/timers/snapshots
 * that could block the next YouTube session's first rendezvous or let
 * drift correction fight a countdown that no longer exists.
 *
 * What gets reset:
 *   - _rt.rendezvous → null (unblocks guestRendezvousSync re-entry)
 *   - _rt.autoSyncUntil → 0 (re-enables drift correction immediately on next load)
 *   - _rt.lastHostSnapshot → null (next rendezvous must wait for a fresh host pong)
 *   - resetAdDetection() for host-ad pause tracking
 *   - all yt-rendezvous-* timers cleared (buffer / play / calibrate / follow-up)
 *   - automatic-realign streak, budget and cooldown
 *   - youtube:sync-loading overlay hidden
 */
export function resetYouTubeSyncState(): void {
  resetAutomaticRealignObservations();
  cancelClockAction();
  clearManagedTimer('yt-seek-play');
  _rt.rendezvous = null;
  _rt.lastRendezvousAt = -Infinity;
  _rt.autoSyncUntil = 0;
  _rt.lastHostSnapshot = null;
  resetGuestLoadTime();
  _rt.pendingManualRendezvous = null;
  clearRendezvousFollowUp();
  _rt.smallDriftStreak = null;
  _rt.autoRealignBudget = null;
  _rt.lastAutoRealignAt = -Infinity;
  clearPendingManualOffsetApply();
  resetStandardHostManualOffsetTransaction();
  setState('sync.youtubeCoordinatorAppliedOffset', 0);
  setLocalYouTubePaused(false);
  resetAdDetection();
  clearManagedTimer('yt-manual-rendezvous-retry');
  clearManagedTimer('yt-manual-offset-apply-retry');
  clearManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER);
  clearProCoordinatorYouTubeNudgeAnchor();
  clearManagedTimer('yt-rendezvous-buffer');
  clearManagedTimer('yt-rendezvous-play');
  clearManagedTimer('yt-rendezvous-calibrate');
  bus.emit('youtube:sync-loading', false);
}

// ─── Handle YouTube State (Host→Guest broadcast) ──────────────────

function handleYouTubeState(data: Record<string, unknown>, conn?: DataConnection): void {
  // Drop YOUTUBE_STATE frames not arriving via hostConn. Same threat
  // model as handleYouTubeSync — see isHostBroadcast comment block.
  // updateHostSnapshot below would corrupt _rt.lastHostSnapshot pre-guard,
  // and the videoId-mismatch branch calls player.loadVideoById on
  // attacker-supplied content. Guard placed at function entry so the
  // snapshot is also protected.
  if (!isHostBroadcast(conn)) return;
  if (data.queueItemId !== getCurrentQueueItemId()) return;

  const player = getYouTubePlayer();

  // Any host state frame can move either timeline, so heartbeats on either
  // side of it are not comparable small-drift confirmations.
  _rt.smallDriftStreak = null;

  // Validate state first so the pre-guard snapshot update below has a
  // finite value. Number(undefined) → NaN, and `NaN === 1/2/0/-1` is
  // always false, so a malformed message is dropped entirely here.
  const state = Number(data.state);
  if (!Number.isFinite(state)) {
    log.warn('[YouTube State] Dropping message with invalid state:', data.state);
    return;
  }

  // Explicit play/seek commands include hostPlayAt (zero for immediate Stage
  // 1); raw iframe feedback omits it. A newer transport action owns its own
  // final sync, while BUFFERING/CUED/PLAYING feedback must retain that intent.
  const isExplicitTransportAction =
    state === 2 || state === 0 || state === -1 || (state === 1 && data.hostPlayAt !== undefined);
  if (isExplicitTransportAction) {
    clearPendingManualRendezvous();
    clearPendingManualOffsetApply();
    // The command (and its own Stage 2) replaces the late fallback start.
    clearRendezvousFollowUp();
    if (isYouTubeStartSyncOwned()) {
      // The host can have retired its own zero-start barrier while this
      // speaker still waits. Its new command then arrives without ABORT.
      // Retire the local release/fallback before applying that newer intent.
      cancelPendingYouTubeStartFromSync();
    }
  }

  // Record the host snapshot BEFORE the YouTube-mode guard. Late-join
  // bootstrap YOUTUBE_STATE arrives while the guest is still loading the
  // iframe (not yet in YouTube playback mode), and without a saved snapshot
  // the guest is stuck on "No host playback data" when they try to
  // rendezvous. Snapshot is pure data — no side effects pre-guard, and
  // every action-scheduling branch below still runs under the guard.
  //
  // The frame's hostClock anchors hostClockAt in host-clock ms. A guest-side
  // getHostNow() stamp would be raw Date.now() on a freshly joined guest
  // (offset 0 until the first pong lands); after calibration its age would
  // read as the offset itself, easily > 10s, and the guest would see "No host
  // playback data" until the next heartbeat replaced the snapshot.
  const time = Number(data.time) || 0;
  const hostClock = data.hostClock as number;
  const hostPlayAt = Number(data.hostPlayAt) || 0;
  // A frame describes the host's position *when sent*, while hostPlayAt is a
  // future guest admission deadline.
  const deadlineTargetTime =
    state === 1 && hostPlayAt > 0 ? time + Math.max(0, hostPlayAt - hostClock) / 1000 : time;
  updateHostSnapshot(
    time,
    state,
    hostClock,
    (data.videoId as string) || '',
    data.subIndex as number | undefined,
  );

  if (!isExplicitTransportAction && isYouTubeStartTimelineHeld()) return;

  const pending = _rt.pendingManualRendezvous;
  if (pending) {
    if (!matchesPendingManualRendezvousSnapshot(pending)) {
      clearPendingManualRendezvous();
    } else if (!isExplicitTransportAction && (state === 1 || state === 3 || state === 5)) {
      // The pending precision request now has the freshest timeline. Do not
      // let an auxiliary state start rough playback or retire that request.
      return;
    }
  }

  const activeRendezvous = _rt.rendezvous;
  if (
    activeRendezvous &&
    !isExplicitTransportAction &&
    (state === 1 || state === 3 || state === 5) &&
    (!data.videoId || data.videoId === activeRendezvous.videoId) &&
    (data.subIndex == null ||
      activeRendezvous.subIndex == null ||
      data.subIndex === activeRendezvous.subIndex) &&
    isCurrentRendezvous(activeRendezvous)
  ) {
    // Once precision has started, the host iframe's late buffer-completion
    // feedback still belongs to that action; it cannot replace the release.
    return;
  }

  if (state === 2 || state === 0 || state === -1) {
    setYtAutoplayIntent(false);
    hideYouTubeTapToPlayGateFromSync();
  }

  if (!player || !isPlaybackModeYouTube()) return;

  // Host sent a new command — cancel the guest ENDED fallback timer.
  // (Guest defers IDLE transition on video end to wait for this message.)
  cancelGuestEndedFallbackFromSync();

  // The host iframe's own BUFFERING/PLAYING feedback is not a host action. It
  // must not start a guest that paused itself; a new video still does.
  if (
    !isExplicitTransportAction &&
    isLocalYouTubePaused() &&
    _rt.lastHostSnapshot &&
    snapshotMatchesOccurrence(
      _rt.lastHostSnapshot,
      player.getVideoData?.()?.video_id || '',
      getState('youtube.currentSubIndex'),
    )
  ) {
    return;
  }
  setLocalYouTubePaused(false);

  // PAUSE/STOP always takes priority — cancel any pending auto-sync
  if (state === 2 || state === 0 || state === -1) {
    _rt.autoSyncUntil = 0;
    clearPendingManualRendezvous();
    cancelClockAction();
    bus.emit('youtube:sync-loading', false);
    cancelGuestRendezvous(); // Host paused/stopped while guest was rendezvousing
  }

  // "Last action wins": ALWAYS cancel any pending scheduled action from a
  // previous host command before processing this one. Without this, a rapid
  // seek / play / seek sequence on the host would get processed as the very
  // first command on the guest while subsequent commands fall into an early
  // return. YOUTUBE_STATE must never be gated by _rt.autoSyncUntil because
  // that would preserve the earliest scheduled play and drop later commands.
  //
  // The _rt.autoSyncUntil cooldown is kept ONLY for handleYouTubeSync (the 3s
  // periodic drift-correction broadcast) — its intent was to prevent drift
  // correction from fighting a scheduled play, not to block explicit host
  // actions. Explicit host actions (YOUTUBE_STATE) should always override.
  cancelClockAction();
  clearManagedTimer('yt-seek-play');

  const action = makeGuestStateAction(player);

  // Cancel any in-progress guest rendezvous when a new host PLAY arrives.
  // Without this, a pending yt-rendezvous-play timer fires alongside the
  // yt-clock-action timer, causing a double playVideo() desync.
  if (state === 1 && _rt.rendezvous) {
    cancelGuestRendezvous();
  }

  // Skip state sync while host is likely watching an ad
  if (_rt.hostAdPauseActive) return;

  try {
    // `time` and `state` already validated + snapshotted pre-guard above.

    // Apply the host title while loading so track metadata remains complete.
    const hostTitle = data.title as string | undefined;
    if (hostTitle) {
      updatePlaybackTrackTitle(hostTitle);
    }

    // Terminal commands must win before media reconciliation. A different
    // video ID is not permission to autoplay after Stop.
    if (state === 0 || state === -1) {
      player.stopVideo?.();
      return;
    }

    // In Mix playlists, a new sub-index can identify a different video.
    const hostVideoId = (data.videoId as string) || '';
    const subIndex = data.subIndex as number | undefined;

    if (hostVideoId && player.getVideoData) {
      const guestVideoId = player.getVideoData()?.video_id || '';
      if (guestVideoId && hostVideoId !== guestVideoId) {
        // Single-video mode: loadVideoById directly. No playlist engine,
        // no escalation tiers — one videoId at a time.
        log.info(
          `[YouTube State] Video mismatch: guest=${guestVideoId}, host=${hostVideoId}. Loading by video ID`,
        );
        if (state === 2) {
          if (player.cueVideoById) {
            if (
              !prepareYouTubeMediaReplacementFromSync(player, {
                videoId: hostVideoId,
                subIndex: subIndex ?? 0,
                autoplay: false,
                queueItemId: action.queueItemId,
                sessionId: action.sessionId,
              })
            )
              return;
            updatePlaybackTrackDetails({ artist: null });
            expectYouTubeMetadataVideoIdFromSync(hostVideoId);
            player.cueVideoById(hostVideoId, applyYouTubeManualOffset(time, 0));
            if (!isCurrentStateAction(action)) return;
            invalidateYtDurationCacheFromSync();
            if (subIndex !== undefined && subIndex !== -1) setYouTubeSubIndex(subIndex);
          } else {
            player.pauseVideo?.();
          }
          return;
        }
        if (typeof player.loadVideoById === 'function') {
          if (
            !prepareYouTubeMediaReplacementFromSync(player, {
              videoId: hostVideoId,
              subIndex: subIndex ?? 0,
              autoplay: true,
              queueItemId: action.queueItemId,
              sessionId: action.sessionId,
            })
          )
            return;
          updatePlaybackTrackDetails({ artist: null });
          expectYouTubeMetadataVideoIdFromSync(hostVideoId);
          const mismatchHostPlayAt = Number(data.hostPlayAt) || 0;
          const waitForPlay =
            mismatchHostPlayAt > 0 && isClockCalibrated() ? mismatchHostPlayAt - getHostNow() : 0;
          loadGuestPlayingVideo(player, hostVideoId, deadlineTargetTime, action, waitForPlay);
          invalidateYtDurationCacheFromSync();
          if (subIndex !== undefined && subIndex !== -1) {
            setYouTubeSubIndex(subIndex);
          }
        }
        // Schedule a delayed play using hostPlayAt so the guest starts at
        // the same time as the host, even though the video is reloading.
        // Without this, the guest only plays when heartbeat state-sync
        // wakes it 5+ seconds later with no countdown alignment.
        if (getManagedTimer('yt-clock-action') !== null) {
          bus.emit('youtube:sync-loading', true, CLOCK_ACTION_LOADING_OWNER);
        } else {
          _rt.autoSyncUntil = performance.now() + LOAD_DRIFT_SUPPRESS_MS;
        }
        return;
      }
    }

    // The same video can occupy adjacent playlist entries. Align the logical
    // index, then still apply the new occurrence's time to the resident video.
    if (subIndex !== undefined && subIndex >= 0) {
      const currentTrack = getQueueItemById(getCurrentQueueItemId());
      const isPlaylistTrack = !!currentTrack?.playlistId;
      const currentSubIndex = getState('youtube.currentSubIndex') ?? -1;
      if (isPlaylistTrack && currentSubIndex !== subIndex) {
        setYouTubeSubIndex(subIndex);
      }
    }

    // SharedClock: schedule YouTube action at host-specified time
    const duration = readYouTubeLength(player);

    if (hostPlayAt > 0 && isClockCalibrated()) {
      const waitMs = Math.max(0, hostPlayAt - getHostNow());

      if (state === 1 && waitMs > 0 && waitMs < AUTO_SYNC_MAX_WAIT_MS) {
        // Use available future time before spending any media position. In
        // particular, zero-position Android starts must retain their first note.
        const plan = resolveGuestScheduledTarget(deadlineTargetTime, duration, waitMs);
        player.pauseVideo?.();
        if (!isCurrentStateAction(action)) return;
        player.seekTo?.(plan.localTime, true);
        noteGuestSeek(true);
        if (!isCurrentStateAction(action)) return;
        _rt.autoSyncUntil = performance.now() + plan.waitMs + POST_SCHEDULED_ACTION_COOLDOWN_MS;
        bus.emit('youtube:sync-loading', true, CLOCK_ACTION_LOADING_OWNER);
        setStateActionTimer(
          'yt-clock-action',
          action,
          (p) => {
            noteGuestRelease();
            setYtAutoplayIntent(true);
            p.playVideo();
            if (isCurrentStateAction(action))
              bus.emit('youtube:sync-loading', false, CLOCK_ACTION_LOADING_OWNER);
          },
          plan.waitMs,
        );
        return;
      }

      if (waitMs > 0 && waitMs <= SHORT_WAIT_THRESHOLD_MS) {
        // Short wait (≤SHORT_WAIT_THRESHOLD_MS) for a non-playing state (a
        // playing one was scheduled above) — apply it at the deadline. Clamp
        // to [0, duration] to avoid seeking past the end, which triggers a
        // premature ENDED event and track-advance on the guest.
        const rawCompensated = time + getYouTubeManualOffsetSec();
        const compensatedTime =
          duration > 0 ? Math.max(0, Math.min(rawCompensated, duration)) : rawCompensated;
        if (compensatedTime >= 0 && duration >= 0) {
          bus.emit(
            'ui:time-update',
            fmtTime(compensatedTime),
            fmtTime(duration),
            compensatedTime,
            duration,
          );
        }
        _rt.autoSyncUntil = performance.now() + IMMEDIATE_ACTION_COOLDOWN_MS;
        setStateActionTimer(
          'yt-clock-action',
          action,
          (p) => {
            if (state === 2 && p.pauseVideo) {
              p.pauseVideo();
              settleSilentYouTubePause(p);
              if (!isCurrentStateAction(action)) return;
              if (p.seekTo) p.seekTo(compensatedTime, true);
            }
          },
          waitMs,
        );
      } else {
        // No wait or out of range — execute immediately at the host's present
        // position.
        executeImmediate(
          player,
          state,
          time + (state === 1 ? Math.max(0, getHostNow() - hostClock) / 1000 : 0),
          duration,
          action,
        );
      }
    } else {
      // No hostPlayAt, or clock uncalibrated (late-join, no pongs yet) — execute immediately.
      // An uncalibrated clock means getHostNow() returns raw Date.now() with zero offset,
      // making hostPlayAt-based countdown inaccurate. Immediate play is safe because the
      // periodic sync pong (1s interval) will calibrate and correct drift shortly after.
      if (hostPlayAt > 0) {
        log.warn(
          '[YouTube State] SharedClock uncalibrated. Ignoring hostPlayAt, executing immediately',
        );
      }
      executeImmediate(player, state, time, duration, action);
    }
  } catch (e) {
    log.error('[YouTube State] Error:', e);
  }
}

/**
 * Sees a pause that the app just gave through. A video that is paused while it
 * buffers stays BUFFERING and never reports it, so the button would go on
 * offering Pause, and could not start the video again. One that had just begun
 * to play still reports both, so the iframe gets the time for that. An iPhone
 * keeps the iframe when the room leaves the video, and pauses it for that, too.
 */
export function settleSilentYouTubePause(player: YouTubePlayerInstance): void {
  setManagedTimer(
    'yt-silent-pause',
    () => {
      if (!isPlaybackModeYouTube() || getYouTubePlayer() !== player) return;
      if (player.getPlayerState?.() !== 3 || !isYouTubePauseUnreported(player)) return;
      setPlaybackYouTubePaused();
      bus.emit('ui:update-play-state', false);
    },
    YOUTUBE_PAUSE_REPORT_MS,
  );
}

/** Immediate action helper (no SharedClock delay).
 *  Suppresses drift correction briefly so the next heartbeat
 *  doesn't overwrite the seek with a stale position. */
function executeImmediate(
  player: YouTubePlayerInstance,
  state: number,
  time: number,
  duration: number,
  action: GuestStateAction,
): void {
  if (!isCurrentStateAction(action)) return;
  const target = resolveGuestPlayingTarget(time, duration);
  const manualTargetTime =
    state === 1 ? target.localTime : applyYouTubeManualOffset(time, duration);
  if (manualTargetTime >= 0 && duration >= 0) {
    bus.emit(
      'ui:time-update',
      fmtTime(manualTargetTime),
      fmtTime(duration),
      manualTargetTime,
      duration,
    );
  }
  if (!isCurrentStateAction(action)) return;

  // Suppress drift correction while YouTube buffers the seek.
  _rt.autoSyncUntil =
    performance.now() + (state === 1 ? target.localStartDelayMs : 0) + IMMEDIATE_ACTION_COOLDOWN_MS;

  if (state === 1 && player.playVideo) {
    if (player.seekTo) {
      // Pause-seek-play: seek while paused, then play after SEEK_PLAY_GAP_MS.
      // Uses a dedicated timer name (yt-seek-play) so paths that must cancel a
      // pending delayed play independently of the clock action can target it —
      // e.g. the YT→YT reuse branch in iframe.ts and stopYouTubeMode.
      // The top of handleYouTubeState clears BOTH yt-clock-action and
      // yt-seek-play, so a new YOUTUBE_STATE during the gap cancels this pending
      // play and reschedules it here only if the new state warrants.
      player.pauseVideo?.();
      if (!isCurrentStateAction(action)) return;
      player.seekTo(manualTargetTime, true);
      setStateActionTimer(
        'yt-seek-play',
        action,
        (p) => {
          if (p?.playVideo) {
            noteGuestSeek();
            setYtAutoplayIntent(true);
            p.playVideo();
          }
        },
        Math.max(SEEK_PLAY_GAP_MS, target.localStartDelayMs),
      );
    } else {
      setYtAutoplayIntent(true);
      player.playVideo();
    }
  } else if (state === 2 && player.pauseVideo) {
    player.pauseVideo();
    settleSilentYouTubePause(player);
    if (!isCurrentStateAction(action)) return;
    if (player.seekTo) player.seekTo(manualTargetTime, true);
  }
}

// ─── Handle Sub Title Update ───────────────────────────────────────

function handleSubTitleUpdate(data: Record<string, unknown>, conn?: DataConnection): void {
  // Drop YOUTUBE_SUB_TITLE_UPDATE frames not arriving via hostConn.
  // Without this, a malicious peer can send {playlistId:<active>, updates:[{index:0,
  // title:'<phishing text>'}]}, and the state update below writes the
  // attacker's title into player.currentTrackMeta.title — escapeHtml
  // protects against XSS, but social-engineering text passes through.
  if (!isHostBroadcast(conn)) return;

  const playlistId = data.playlistId as string;
  if (!playlistId) return;
  const updates = (data.updates as { index: number; title: string }[]).filter(
    (update) => update.title,
  );

  // One write for the whole message: each one makes the playlist check every
  // row of its open list.
  updateSubItemTitlesBulk(playlistId, updates);

  const currentItem = getQueueItemById(getCurrentQueueItemId());
  const currentSubIndex = getState('youtube.currentSubIndex') ?? -1;
  const current = updates.find((update) => update.index === currentSubIndex);
  if (current && currentItem?.playlistId === playlistId) {
    updatePlaybackTrackTitle(current.title, getPlaybackSelectionTrackMeta(currentItem));
  }
}

// ─── Handle YouTube Playlist Info (Host→Guest) ────────────────────

/**
 * Guest receives playlist sub-item data from Host.
 * Stores IDs and titles, then triggers background title fetcher
 * for any missing titles.
 */
function handleYouTubePlaylistInfo(data: Record<string, unknown>, conn?: DataConnection): void {
  // Drop YOUTUBE_PLAYLIST_INFO frames not arriving via hostConn. Without
  // this, a malicious peer can poison subItemsMap[playlistId] with
  // attacker-supplied videoIds that a later sub-track selection resolves
  // through the canonical playlist loader. Indirect arbitrary-video injection.
  if (!isHostBroadcast(conn)) return;

  const playlistId = data.playlistId as string;
  const ids = (data.ids as string[]) || [];
  const titles = (data.titles as string[]) || [];

  if (!playlistId) return;

  setSubItemsData(playlistId, ids, titles);

  // Guest can also fetch missing titles in background
  if (ids && ids.length > 0) {
    fetchPlaylistSubTitles(playlistId, ids).catch((error) => {
      log.warn(`[YouTube Sync] Background title fetch failed for ${playlistId}`, error);
    });
  }
}

// ─── Handle YouTube Stop ──────────────────────────────────────────

function handleYouTubeStop(data: Record<string, unknown>, conn?: DataConnection): void {
  // Drop YOUTUBE_STOP frames not arriving via hostConn. Without this, a
  // single raw frame from any peer forces a guest in PLAYING_YOUTUBE out of
  // YouTube mode via the bus emissions below — a single-frame DoS on the
  // target's YouTube session.
  if (!isHostBroadcast(conn)) return;
  if (data.queueItemId !== getState('player.currentTrackMeta')?.queueItemId) return;

  _rt.autoSyncUntil = 0;
  // A guest that is not in YouTube mode skips the teardown below that forgets
  // it, and its Sync press must not load a track the host has stopped.
  _rt.lastHostSnapshot = null;
  clearPendingManualRendezvous();
  clearRendezvousFollowUp();
  _rt.smallDriftStreak = null;
  log.debug('[Guest] Received youtube-stop, switching to local mode');
  resetAdDetection();
  cancelClockAction();
  cancelGuestEndedFallbackFromSync();
  bus.emit('youtube:sync-loading', false);
  if (isPlaybackModeYouTube()) {
    bus.emit('youtube:stop-mode');
    bus.emit('player:stop-all-media');
  }
}

// ─── Init ──────────────────────────────────────────────────────────

export function initYouTubeSync(): void {
  registerHandlers({
    [MSG.YOUTUBE_SYNC]: handleYouTubeSync,
    [MSG.YOUTUBE_STATE]: handleYouTubeState,
    [MSG.YOUTUBE_SUB_TITLE_UPDATE]: handleSubTitleUpdate,
    [MSG.YOUTUBE_PLAYLIST_INFO]: handleYouTubePlaylistInfo,
    [MSG.YOUTUBE_STOP]: handleYouTubeStop,
  });

  // Reset ad detection when guest reconnects (receives new YouTube session)
  bus.on('youtube:load', () => {
    _rt.autoSyncUntil = 0;
    forgetGuestSeek();
    resetAdDetection();
  });

  bus.on('youtube:player-ready', runPendingManualRendezvous);
  bus.on('youtube:apply-manual-sync', requestManualOffsetApplyRendezvous);
  bus.on('youtube:set-coordinator-manual-offset', setCoordinatorManualYouTubeOffset);
  subscribeRoomAuthorityLifecycle(reconcileCanonicalManualOffsetEndpoint);
  reconcileCanonicalManualOffsetEndpoint();

  log.info('[YouTube Sync] Initialized');
}

// The guest timers the native-control authority counts as protected
// transitions: both state actions and the three rendezvous stages, not the
// follow-up realign (SMALL_DRIFT_BUSY_TIMERS is this list plus the follow-up).
// That authority cannot import this module, which imports it, so this module
// answers for its own timers through the owner query it registers there.
const NATIVE_CONTROL_PROTECTED_TIMERS = [
  'yt-clock-action',
  'yt-seek-play',
  'yt-rendezvous-buffer',
  'yt-rendezvous-play',
  'yt-rendezvous-calibrate',
] as const;

registerYouTubeNativeControlSyncOwnerQuery(() =>
  NATIVE_CONTROL_PROTECTED_TIMERS.some((name) => getManagedTimer(name) !== null),
);
