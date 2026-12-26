/**
 * MUSIXQUARE — YouTube Player
 *
 * Module coordinator: stopYouTubeMode, initYouTube (bus event wiring),
 * and re-exports from sub-modules.
 *
 * Sub-modules:
 *   _state.ts    — Shared module state (getters/setters)
 *   iframe.ts    — IFrame API loading, player creation, UI loop
 *   handlers.ts  — Protocol message handlers
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { t, type I18nKey } from '../i18n/index.ts';
import { getState, setState } from '../core/state.ts';
import {
  getPlaylistSubItems,
  getPlaylistSubItemsKey,
  playlistInfoMessages,
} from './queue-manifest.ts';
import { MSG } from '../core/constants.ts';
import { OrderedCommitLane } from '../core/ordered-commit-lane.ts';
import { SessionScope } from '../core/session-scope.ts';
import {
  createStandardPlaylistScope,
  resolveCompleteStandardPlaylist,
  cancelStandardPlaylistSelection,
  prepareStandardPlaylistSelection,
} from './standard-playlist.ts';
import { clearManagedTimer, delay, setManagedTimer, getManagedTimer } from '../core/timers.ts';
import { IS_ANDROID, IS_IOS } from '../core/platform.ts';
import {
  getPlaybackSelectionTrackMeta,
  isPlaybackIdleCompat,
  isPlaybackModeYouTube,
  isPlaybackPlayingYouTube,
  setPlaybackIdle,
  setPlaybackYouTubePaused,
  setPlaybackYouTubePlaying,
  setPlaybackTrackMeta,
  updatePlaybackTrackTitle,
} from '../player/ownership.ts';
import { getAdjacentPlaylistVideoIndex } from '../player/playlist-video-order.ts';
import { schedulePreload } from '../storage/preload.ts';
import { broadcast, safeSend, sendToHost } from '../network/peer.ts';
import { getClockOffset, getHostNow, isClockCalibrated } from '../network/shared-clock.ts';
import { getRoomContext, hasRoomCapability, verifyPeerCapability } from '../rooms/authority.ts';
import { showRoomCapabilityRequired } from '../rooms/permission-feedback.ts';
import {
  broadcastTracksAdded,
  localQueueActorName,
  queueActorNameForConnection,
} from '../chat/queue-events.ts';
import {
  acceptStandardQueueMutationRequest,
  recordStandardQueueMutationSettlement,
  onStandardQueueMutationEnd,
  sendStandardQueueMutationRequest,
  settleStandardQueueMutationRequest,
  type StandardQueueMutationResultCode,
} from '../network/queue-mutation-authority.ts';
import {
  captureProRoomMediaHookSession,
  handleProRoomTrackMetadataForSession,
  handleProRoomYouTubeForSession,
  isProRoomMediaHookSessionCurrent,
  type ProRoomMediaHookSession,
} from '../pro-room/media-hooks.ts';
import {
  getProPlaybackAuthorityKey,
  isReapplyingProPlaybackCheckpoint,
  routeProPlaybackCommand,
  type ProPlaybackCommitRequest,
  type ProPlaybackTimingMode,
} from '../pro-room/playback-authority-hooks.ts';
import {
  YT_AUTO_SYNC_MS,
  STAGE2_RENDEZVOUS_BROADCAST_MS,
  TRACK_TRANSITION_RENDEZVOUS_MS,
  PREV_TRACK_RESTART_THRESHOLD_SEC,
  BROADCAST_SYNC_MIN_INTERVAL_MS,
  IMMEDIATE_ACTION_COOLDOWN_MS,
  SCRIPT_LOAD_TIMEOUT_MS,
  YOUTUBE_PRIME_VIDEO_ID,
  YOUTUBE_FRESH_START_MAX_SEC,
  YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_SEC,
} from './constants.ts';
import {
  applyYouTubeAudio,
  clearYouTubePauseGate,
  enforceYouTubePauseGate,
  holdYouTubePauseGate,
  isYouTubePauseGateHeld,
  readYouTubeAppAudio,
  registerYouTubeAudioHolds,
  releaseYouTubePauseGate,
} from './iframe-audio.ts';
import {
  instrumentYouTubeStableControls,
  isYouTubePauseUnreported,
} from './native-control-origin.ts';
import {
  configureYouTubePlayerRuntimeHooks,
  type PendingAutoSyncOptions,
} from './player-runtime-bridge.ts';

/** How often a pending autoplay intent asks whether its video is ready. */
const PENDING_AUTO_SYNC_POLL_MS = 50;

// YouTube rendezvous-autoplay intent: set by any caller that loaded a track
// with autoplay=false but wants playback to start once the player (or its
// async load) is ready. Consumed by two paths:
//   1. 'youtube:player-ready' (new player instance just initialized)
//   2. iframe.ts onStateChange PLAYING branch (existing player, async
//      loadPlaylist/loadVideoById completed)
// Both route through 'youtube:auto-play' → scheduleYtAutoSync so host and
// guests use the same two-stage rendezvous instead of independent autoplay.
let _pendingAutoSyncOnReady = false;
let _pendingAutoSyncOptions: PendingAutoSyncOptions | null = null;
let _pendingAutoSyncOwner: {
  generation: number;
  queueItemId: QueueItemId | null;
  youtubeSessionId: number;
} | null = null;
let _pendingAutoSyncGeneration = 0;
let _proPlaylistResolutionSequence = 0;
let _explicitYouTubeStopPending = false;

function youtubeZeroStartOwnsHardMute(): boolean {
  const phase = getYouTubeZeroStartSnapshot()?.phase;
  return phase === 'muting' || phase === 'warming' || phase === 'settling';
}

function clearPendingAutoSync(): void {
  _pendingAutoSyncOnReady = false;
  _pendingAutoSyncOptions = null;
  _pendingAutoSyncOwner = null;
  clearManagedTimer('yt-pending-auto-sync-ready');
}

function pendingAutoSyncMatchesCurrentOwner(): boolean {
  const owner = _pendingAutoSyncOwner;
  if (!owner) return false;
  return (
    owner.queueItemId === getCurrentQueueItemId() &&
    owner.youtubeSessionId === getCurrentSessionId()
  );
}

function getPendingAutoSyncState(): 1 | 2 | null {
  if (!_pendingAutoSyncOnReady || !pendingAutoSyncMatchesCurrentOwner()) return null;
  return _pendingAutoSyncOptions?.state ?? 1;
}

/**
 * A press during a load changes the state stored for the video, so a Pause is
 * kept and the later readiness cannot start it. A first video is loaded without
 * a stored start and waits for Play. False when no load is left to wait for.
 */
function applyToPendingYouTubeStart(playing: boolean): boolean {
  if (getPendingAutoSyncState() !== null) {
    _pendingAutoSyncOptions = { ..._pendingAutoSyncOptions, state: playing ? 1 : 2 };
  } else {
    if (!isYtLoadInProgress()) return false;
    if (!playing) return true;
    setPendingAutoSyncOnReady(true, {
      isTrackTransition: false,
      zeroStart: true,
      targetTime: 0,
      subIndex: getState('youtube.currentSubIndex') ?? undefined,
      skipSeek: true,
    });
  }
  if (playing) setPlaybackYouTubePlaying();
  else setPlaybackYouTubePaused();
  bus.emit('ui:update-play-state', playing);
  return true;
}

/**
 * Whether this Standard host's room plays or its shared start is under way.
 * The iframe alone cannot say: it rests while the start is prepared, and it
 * can buffer or wait for this speaker's own offset while the room plays.
 */
function isStandardHostRoomPlaying(): boolean {
  const pendingState = getPendingAutoSyncState();
  if (pendingState !== null) return pendingState === 1;
  if (
    isYouTubeStartTimelineHeld() ||
    isStandardHostYouTubeLocalStartPending() ||
    isStandardHostYouTubeEndHoldActive()
  ) {
    return true;
  }
  let state: number;
  try {
    state = getYouTubePlayer()?.getPlayerState?.() ?? -1;
  } catch {
    return false;
  }
  return (
    isYouTubeRoomPlaying(state) ||
    readProCoordinatorYouTubeNudgePlaying() === true ||
    (isPlaybackPlayingYouTube() &&
      isCanonicalYouTubeManualOffsetEndpoint() &&
      !!getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER))
  );
}

/** The room was paused, but shows playing until the iframe reports it. */
function isStandardHostYouTubePausing(): boolean {
  if (getRoomContext().kind === 'pro' || getState('network.hostConn')) return false;
  const player = getYouTubePlayer();
  return (
    player !== null &&
    isPlaybackPlayingYouTube() &&
    isYouTubePauseUnreported(player) &&
    !isStandardHostRoomPlaying()
  );
}

/**
 * The room is shown as playing, but the browser refused to start this video. It
 * is still cued or unstarted, so it never reports PAUSED for a pause.
 */
function isShownPlayingYouTubeUnstarted(player: YouTubePlayerInstance): boolean {
  if (!isPlaybackPlayingYouTube()) return false;
  const state = player.getPlayerState?.();
  return state === -1 || state === 5;
}

function retargetPendingAutoSync(targetTime: number): boolean {
  if (!_pendingAutoSyncOnReady || !pendingAutoSyncMatchesCurrentOwner()) return false;
  // Keep the original readiness/identity fence. A new seek can be accepted
  // before the cue command or its notification arrives; both must converge
  // on this latest canonical target, never the earlier zero-second intent.
  _pendingAutoSyncOptions = {
    ..._pendingAutoSyncOptions,
    targetTime,
    zeroStart: false,
    skipSeek: false,
  };
  return true;
}

function pollPendingAutoSyncReady(generation: number, attempt = 0): void {
  setManagedTimer(
    'yt-pending-auto-sync-ready',
    () => {
      if (
        !_pendingAutoSyncOnReady ||
        _pendingAutoSyncOwner?.generation !== generation ||
        !pendingAutoSyncMatchesCurrentOwner()
      ) {
        if (_pendingAutoSyncOnReady && _pendingAutoSyncOwner?.generation === generation) {
          clearPendingAutoSync();
        }
        return;
      }

      const player = getYouTubePlayer();
      let ready: boolean;
      try {
        const state = player?.getPlayerState?.() ?? -1;
        ready = !isYtLoadInProgress() && (state === 1 || state === 2 || state === 5);
      } catch {
        ready = false;
      }

      if (ready) {
        const pending = consumePendingAutoSyncOnReadyOwned();
        if (pending) {
          bus.emit('youtube:auto-play', pending);
          return;
        }
      }

      // A slow load may use its whole time limit, so the intent lasts as long:
      // a video that gets ready just in time still starts, and a load that
      // fails ends the intent itself. Keep a bounded identity-aware watchdog so
      // a synchronous/missed CUED event cannot strand the next track, while
      // stale B→C events can never consume C's intent.
      if (attempt < SCRIPT_LOAD_TIMEOUT_MS / PENDING_AUTO_SYNC_POLL_MS)
        pollPendingAutoSyncReady(generation, attempt + 1);
      else clearPendingAutoSync();
    },
    PENDING_AUTO_SYNC_POLL_MS,
  );
}

export function setPendingAutoSyncOnReady(
  v: boolean,
  options: PendingAutoSyncOptions | null = null,
): void {
  _pendingAutoSyncGeneration += 1;
  if (!v) {
    clearPendingAutoSync();
    return;
  }
  _pendingAutoSyncOnReady = true;
  _pendingAutoSyncOptions = options;
  _pendingAutoSyncOwner = {
    generation: _pendingAutoSyncGeneration,
    queueItemId: getCurrentQueueItemId(),
    youtubeSessionId: getCurrentSessionId(),
  };
  pollPendingAutoSyncReady(_pendingAutoSyncGeneration);
}
function getPendingAutoSyncOnReady(): boolean {
  return _pendingAutoSyncOnReady;
}
export { getPendingAutoSyncOnReady as getPendingAutoSyncOnReadyForTests };
function consumePendingAutoSyncOnReadyOwned(): PendingAutoSyncOptions | null {
  if (!_pendingAutoSyncOnReady) return null;
  if (!pendingAutoSyncMatchesCurrentOwner()) {
    clearPendingAutoSync();
    return null;
  }
  // A facade can expose target metadata or CUED before its own onReady.
  // Keep the current owner's intent for that readiness boundary.
  if (!isYtPlayerReady()) return null;

  const expectedVideoId = _pendingAutoSyncOptions?.videoId;
  if (expectedVideoId) {
    try {
      const liveVideoId = getYouTubePlayer()?.getVideoData?.()?.video_id || '';
      // An old iframe event can arrive after a new load session was armed.
      // Retain the new intent until the expected video's own CUED/PLAYING
      // transition (or the watchdog) observes matching identity.
      if (liveVideoId && liveVideoId !== expectedVideoId) return null;
    } catch {
      return null;
    }
  }

  const options = _pendingAutoSyncOptions ?? {};
  clearPendingAutoSync();
  return options;
}

/**
 * Whether a host's selected video plays or its start is wanted, also when it
 * failed and its iframe never plays. The playback activity cannot say so alone:
 * every load reports playing, and a video that stays cued never reports PAUSED.
 */
export function isYouTubePlaybackIntended(): boolean {
  const pendingState = getPendingAutoSyncState();
  if (pendingState !== null) return pendingState === 1;
  return (
    isYouTubeAutoSyncPendingOwned() ||
    (isPlaybackPlayingYouTube() && getYtAutoplayIntent() && !isStandardHostYouTubePausing()) ||
    isStandardHostRoomPlaying()
  );
}

function isCompatIdle(): boolean {
  return isPlaybackIdleCompat();
}

function routeProYouTubeToggleIntent(): boolean {
  const queueItemId = getCurrentQueueItemId();
  const player = getYouTubePlayer();
  let positionSeconds = 0;
  try {
    if (player) positionSeconds = readCanonicalYouTubeTime(player);
  } catch {
    /* use zero; the server's revisioned timeline remains authoritative */
  }
  return routeProPlaybackCommand({
    kind: isPlaybackPlayingYouTube() ? 'pause' : 'play',
    queueItemId,
    positionSeconds,
  });
}

/**
 * Hand native YouTube-playlist traversal to the PRO room authority.
 *
 * The iframe can expose the boundary twice: once through the 0.8s pre-empt
 * path and again after its native playlist engine changes index. Both calls
 * are stamped with the same locally committed revision by the playback seam,
 * so the room server's existing CAS accepts at most one `next` transition.
 */
function routeProYouTubeSubVideoAdvance(): boolean {
  const queueItemId = getCurrentQueueItemId();
  // A PRO room must never fall back to local iframe traversal. If its local
  // projection is temporarily incomplete, consume the native boundary and
  // let the next canonical server snapshot repair it.
  if (!queueItemId) return getRoomContext().kind === 'pro';
  const player = getYouTubePlayer();
  let positionSeconds = 0;
  try {
    if (player) positionSeconds = readCanonicalYouTubeTime(player);
  } catch {
    /* the exact playback revision remains the authoritative observation fence */
  }
  return routeProPlaybackCommand({
    kind: 'advance-sub-video',
    queueItemId,
    positionSeconds,
  });
}

import { registerHandlers } from '../network/protocol.ts';
import {
  fetchYouTubePreview,
  extractYouTubeVideoId,
  extractYouTubePlaylistId,
  getYouTubeInputIntent,
  getPrefetchedYouTubePlaylistManifest,
  getSelectedYouTubeSearchResult,
  isPreviewedYouTubePlaylistRefused,
  searchYouTubeFromInput,
  resolveYouTubePlaylistManifest,
  fetchPlaylistSubTitles,
  cancelSubTitleFetch,
} from './search.ts';
import type { YouTubePlaylistManifest } from './search.ts';
import { fetchOEmbedTitle } from './oembed.ts';
import { getPlaylistAddFailureKey, getPlaylistLookupFailureKey } from './lookup-failure.ts';
import {
  getAddablePlaylistId,
  getYouTubeSourceUrl,
  YouTubePlaylistRefusedError,
  YouTubePlaylistTooLongError,
} from './playlist-source.ts';
import type {
  DataConnection,
  NextTrackOptions,
  PlaylistItem,
  QueueItemId,
  YouTubeZeroStartPlatform,
} from '../types/index.ts';
import {
  canAppendPlaylistItems,
  commitPlaylistItems,
  createPlaylistSnapshot,
  createQueueItemId,
  findQueueItemIndex,
  getCurrentQueueItemId,
  getQueueItemById,
  selectQueueItemById,
} from '../player/queue-model.ts';
import {
  addToInactivePlaylist,
  canAppendToPlaylistSlot,
  getActivePlaylistSlot,
  updateInactivePlaylistItems,
} from '../player/playlist-slots.ts';
import { forgetTrackLoadFailureNotice } from '../player/track-load-notice.ts';

// ─── Sub-module imports ────────────────────────────────────────────

import {
  getYouTubePlayer,
  notePressedRow,
  setYouTubePlayer,
  isYtPlayerReady,
  getCurrentSessionId,
  isYtLoadInProgress,
  setYtLoadInProgress,
  getYtAutoplayIntent,
  getYtScope,
  setYtScope,
  setCachedYtDuration,
  setLocalYouTubePaused,
  setYtAutoplayIntent,
  setYouTubeSubIndex,
  setSubItemsLoadError,
  updateSubItemIds,
  isYtIndexing,
  clearYtIndexingSession,
  isYtPrimed,
  setYtPrimed,
  setYtPriming,
  setYtPrimeReady,
  setYtPrimeBouncePending,
} from './_state.ts';

import {
  loadYouTubeVideo,
  prepareYouTubeZeroStartSelection,
  resetPersistedTitleAttempts,
  refreshYouTubeDisplay,
  markYtStateBroadcast,
  clearSnapshotRetries,
  clearYouTubeCallbackSelection,
  hideYouTubeTapToPlayGate,
  ensureRetainedYouTubePlayerHardMuted,
  isRetainedYouTubePlayerParked,
  parkRetainedYouTubePlayer,
  forgetRetainedYouTubePlayer,
  precreateYouTubePlayer,
  cancelYouTubeAuthorityPreparation,
  commitYouTubeAuthorityOccurrence,
  getProYouTubeAuthorityPreparationGeneration,
  proYouTubeAuthorityOwnsHardMute,
  updateProYouTubeAuthorityDesiredAudioState,
  paceYouTubeUILoop,
  endYouTubePlaybackRequest,
} from './iframe.ts';
import { showLoader } from '../ui/toast.ts';

import {
  configureYouTubeHandlerRuntimeHooks,
  handleYouTubePlay,
  handleRequestYouTubePlay,
  handleRequestYouTubePause,
  handleRequestYouTubeToggle,
  handleRequestYouTubeSubSeek,
  handleRequestYouTubePlaylistInfo,
  type YouTubeAutoSyncOverrides,
} from './handlers.ts';
import {
  broadcastYouTubeSync,
  cancelGuestRendezvous,
  invalidateGuestYouTubeTimeline,
  resetYouTubeSyncState,
  settleSilentYouTubePause,
} from './sync.ts';
import {
  adoptPendingManualOffsetInput,
  cancelStandardHostManualOffsetTransaction,
  deferPastStandardHostManualOffset,
  isStandardHostManualOffsetTransactionPending,
} from './standard-host-manual-offset-gate.ts';
import {
  clearProCoordinatorYouTubeNudgeAnchor,
  clearStandardHostYouTubeEndHold,
  getStandardHostYouTubeAutomaticOffset,
  isCanonicalYouTubeManualOffsetEndpoint,
  isStandardHostYouTubeManualOffsetEndpoint,
  isStandardHostYouTubeEndHoldActive,
  isStandardHostYouTubeLocalStartPending,
  PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER,
  readProCoordinatorYouTubeNudgePlaying,
  rebaseProCoordinatorYouTubeNudgeAnchor,
  recordStandardHostYouTubeAutomaticOffset,
  setStandardHostYouTubeLocalStartTimelineReader,
  resolveProCoordinatorYouTubeTarget,
  resolveYouTubeAudiblePlaybackTarget,
  resolveYouTubePlaybackStartTarget,
  setYouTubeScheduledStartTimelineReader,
  shouldNeutralizeStandardHostYouTubeOffsetAtEnd,
  toCanonicalYouTubeTime,
} from './local-offset.ts';
import { showToast } from '../ui/toast.ts';
import {
  advertiseYouTubeZeroStartCapability,
  beginYouTubeZeroStart,
  cancelYouTubeZeroStart,
  canUseYouTubeZeroStart,
  handleYouTubeZeroStartAbort,
  handleYouTubeZeroStartArmed,
  handleYouTubeZeroStartCapability,
  handleYouTubeZeroStartCommit,
  handleYouTubeZeroStartPeerDisconnected,
  handleYouTubeZeroStartPeerConnectionReplaced,
  handleYouTubeZeroStartPrepare,
  handleYouTubeZeroStartTimeline,
  initYouTubeZeroStart,
  getYouTubeZeroStartSnapshot,
  getYouTubeZeroStartPendingCanonicalPosition,
  isYouTubeZeroStartAwaitingCommit,
  isYouTubeZeroStartInFlight,
  isYouTubeZeroStartProtocolActive,
  resetYouTubeZeroStart,
  updateYouTubeZeroStartDesiredAudioState,
  type YouTubeZeroStartPlayer,
  type YouTubeZeroStartTargetContext,
  type YouTubeZeroStartWireMessage,
} from './zero-start.ts';
import {
  isYouTubeStartSyncOwned,
  isYouTubeStartTimelineHeld,
  registerYouTubeStartClaim,
} from './start-ownership.ts';
import {
  GuestZeroStartRecovery,
  HostZeroStartRecovery,
  type HostRecoveryTarget,
} from './zero-start-recovery.ts';
import { recordProStartObservation } from '../diagnostics/pro-start-observations.ts';
import {
  PRO_YOUTUBE_LEAD_SAMPLE_EARLY_MS,
  PRO_YOUTUBE_LEAD_SAMPLE_LATE_MS,
  ProYouTubeLeadSession,
  type ProYouTubeLeadPlatform,
  type ProYouTubeLeadSample,
} from './pro-lead-learner.ts';
import {
  isFreshYouTubeStart,
  isYouTubeLive,
  isYouTubeLivePresent,
  isYouTubeLivePresentUnheard,
  limitYouTubeSeek,
  readYouTubeLength,
  readYouTubeLiveTimeline,
  resolveYouTubeLiveStart,
  setUnresolvedFreshYouTubeStart,
} from './live-start.ts';
import { getYouTubeAudibleOutputDelayMs } from './output-latency.ts';

import type { YTNamespace, YouTubePlayerInstance } from './_state.ts';
declare const YT: YTNamespace;

let invalidateYouTubeZeroStartPendingIntegration = (_transferPlayerState = false): void => {};
let youtubeZeroStartExternalFallbackOwnsPlayerState = false;
let zeroStartExternalFallbackHasPlayerState = false;
let zeroStartReadinessNotificationQueued = false;

function notifyZeroStartRecoveryReadiness(): void {
  if (zeroStartReadinessNotificationQueued) return;
  zeroStartReadinessNotificationQueued = true;
  // Publish after cleanup/transfer finishes. A synchronous UI listener must
  // not reenter between releasing the token and restoring the old iframe.
  void Promise.resolve()
    .then(() => {
      zeroStartReadinessNotificationQueued = false;
      // The run's loading mark ends when it hands its start over; the recovery
      // keeps one of its own until its video plays or it gives up.
      bus.emit(
        'youtube:sync-loading',
        isYouTubeZeroStartExternalFallbackPendingOwned(),
        'start-recovery',
      );
      bus.emit('youtube:zero-start-readiness-changed');
    })
    .catch((error: unknown) => {
      log.debug('[YouTube ZeroStart] Recovery readiness notification:', error);
    });
}

function isYouTubeZeroStartExternalFallbackPendingOwned(): boolean {
  return youtubeZeroStartExternalFallbackOwnsPlayerState || zeroStartExternalFallbackHasPlayerState;
}

function setZeroStartExternalFallbackOwnership(owned: boolean): void {
  const wasPending = isYouTubeZeroStartExternalFallbackPendingOwned();
  youtubeZeroStartExternalFallbackOwnsPlayerState = owned;
  if (wasPending !== isYouTubeZeroStartExternalFallbackPendingOwned()) {
    notifyZeroStartRecoveryReadiness();
  }
}

function setZeroStartExternalFallbackPlayerState(retained: boolean): void {
  const wasPending = isYouTubeZeroStartExternalFallbackPendingOwned();
  zeroStartExternalFallbackHasPlayerState = retained;
  if (wasPending !== isYouTubeZeroStartExternalFallbackPendingOwned()) {
    notifyZeroStartRecoveryReadiness();
  }
}

/**
 * While a guest recovery owner is adopting a slow zero-start load, transient
 * IFrame events belong to that exact recovery rather than the ordinary player
 * projection. The successful release clears this flag before playVideo(), so
 * the real PLAYING event still reaches the normal UI/runtime path.
 */
function isYouTubeZeroStartExternalFallbackActiveOwned(): boolean {
  return youtubeZeroStartExternalFallbackOwnsPlayerState;
}

// ─── Re-exports ────────────────────────────────────────────────────
// External modules (e.g. sync.ts) import { getYouTubePlayer } from './player.ts'

export { getYouTubePlayer } from './_state.ts';
export {
  loadYouTubeVideo,
  primeYouTubePlayer,
  precreateYouTubePlayer,
  isYouTubePrimeReadyForGesture,
  waitForYouTubePrimeReady,
} from './iframe.ts';
// Preserve the player facade while the implementation binding remains owned
// by this module and iframe.ts consumes only the neutral bridge leaf.
export { consumePendingAutoSyncOnReadyFromIframe as consumePendingAutoSyncOnReady } from './player-runtime-bridge.ts';

function getYouTubeDuration(player: YouTubePlayerInstance): number {
  try {
    return readYouTubeLength(player);
  } catch {
    return 0;
  }
}

function readCanonicalYouTubeTime(player: YouTubePlayerInstance): number {
  return toCanonicalYouTubeTime(player.getCurrentTime?.() || 0, getYouTubeDuration(player));
}

function resolveCoordinatorLocalTarget(
  player: YouTubePlayerInstance,
  canonicalTime: number,
  playing = false,
): { canonicalTime: number; localTime: number; localStartDelayMs?: number } {
  if (!isCanonicalYouTubeManualOffsetEndpoint()) {
    return { canonicalTime, localTime: canonicalTime };
  }

  // A room-level play/pause/seek supersedes a still-settling local nudge.
  // Its explicit canonical target is now the source of truth.
  clearProCoordinatorYouTubeNudgeAnchor();
  clearStandardHostYouTubeEndHold();
  adoptPendingManualOffsetInput();
  const duration = getYouTubeDuration(player);
  const outputSeconds =
    playing && isStandardHostYouTubeManualOffsetEndpoint()
      ? getYouTubeAudibleOutputDelayMs(getYouTubeZeroStartPlatform()) / 1000
      : 0;
  const resolveTarget = (manualOffset: number) =>
    playing
      ? resolveYouTubeAudiblePlaybackTarget(canonicalTime, manualOffset, duration, outputSeconds)
      : {
          ...resolveProCoordinatorYouTubeTarget(canonicalTime, manualOffset, duration),
          automaticOffset: 0,
          localStartDelayMs: 0,
        };
  const requestedTarget = resolveTarget(getState('sync.youtubeLocalOffset') || 0);
  const shouldNeutralize = shouldNeutralizeStandardHostYouTubeOffsetAtEnd(
    requestedTarget.localTime,
    requestedTarget.canonicalTime,
    duration,
    requestedTarget.effectiveOffset,
    requestedTarget.automaticOffset,
  );
  // Only this target ignores the setting; the next track applies it again.
  const target = shouldNeutralize ? resolveTarget(0) : requestedTarget;
  setState('sync.youtubeCoordinatorAppliedOffset', target.effectiveOffset);
  recordStandardHostYouTubeAutomaticOffset(target.automaticOffset);
  return target;
}

function getYouTubeZeroStartPlatform(): YouTubeZeroStartPlatform {
  if (IS_IOS) return 'ios';
  if (IS_ANDROID) return 'android';
  return 'other';
}

function getYouTubeZeroStartRole(): 'host' | 'guest' {
  const room = getRoomContext();
  if (room.kind === 'pro') return room.role === 'coordinator' ? 'host' : 'guest';
  return getState('network.appRole') === 'guest' ? 'guest' : 'host';
}

function getZeroStartPlayer(): YouTubeZeroStartPlayer | null {
  const player = getYouTubePlayer();
  if (
    !isYtPlayerReady() ||
    !player?.loadVideoById ||
    !player.playVideo ||
    !player.pauseVideo ||
    !player.seekTo ||
    !player.mute ||
    !player.unMute ||
    !player.isMuted ||
    !player.setVolume ||
    !player.getVolume ||
    !player.getCurrentTime ||
    !player.getPlayerState ||
    !player.getVideoLoadedFraction ||
    !player.getVideoData
  ) {
    return null;
  }
  return player as YouTubeZeroStartPlayer;
}

function getLiveYouTubeGuestPeerIds(): string[] {
  if (getYouTubeZeroStartRole() !== 'host') return [];
  const active = getState('network.activeHostConnByPeerId');
  const ids: string[] = [];
  for (const [peerId, conn] of active) {
    if (peerId && conn?.open === true) ids.push(peerId);
  }
  return ids;
}

function sendYouTubeZeroStartToPeer(peerId: string, message: YouTubeZeroStartWireMessage): boolean {
  const conn = getState('network.activeHostConnByPeerId').get(peerId);
  return !!conn?.open && safeSend(conn, message);
}

function sendYouTubeZeroStartToHost(message: YouTubeZeroStartWireMessage): boolean {
  const conn = getState('network.hostConn');
  if (getRoomContext().kind === 'standard' && getState('network.isConnecting')) return false;
  return !!conn?.open && safeSend(conn, message);
}

function clampZeroStartTarget(seconds: number, duration: number): number {
  if (!Number.isFinite(seconds)) return 0;
  if (Number.isFinite(duration) && duration > 0) {
    return Math.max(0, Math.min(seconds, duration));
  }
  return Math.max(0, seconds);
}

let youtubeAutoSyncGeneration = 0;

// ─── The Standard host's local start wait ─────────────────────────
// When this Standard host's local target lies before 0:00 (a negative manual
// offset larger than the start position, less its platform's output lead),
// its speaker starts after the room: it waits paused at 0:00 while the room
// time runs. One primitive owns that wait: its start instant and the room
// time it holds, the reader it installs for toCanonicalYouTubeTime and the
// pending-start predicate (local-offset.ts), the 'yt-host-local-start' timer
// that releases the speaker, and the retire of both. Only the legacy
// rendezvous begins it (scheduleYtAutoSync), and its own retire
// (retireYouTubeAutoSync) retires it with the Stage-2 wait. The PRO direct
// COMMIT, a guest recovery, the zero-start run and the PRO arm keep their own
// waits.

/** Retire the local start wait, if one waits: its release timer and its reader. */
function retireStandardHostLocalStart(): void {
  clearManagedTimer('yt-host-local-start');
  setStandardHostYouTubeLocalStartTimelineReader(null);
}

/**
 * Begin a local start wait of `delayMs` now, at the room time `canonicalTime`:
 * while `isCurrent` holds, the room time is `canonicalTime` plus the time
 * since. The caller then pauses and positions the speaker, and arms the
 * release with the step this returns. When its timer fires and the wait is
 * still current, the release seeks the speaker forward if it runs more than
 * the catch-up tolerance late (else that lateness goes into the applied and
 * automatic offsets) and, still current after that seek, ends the reader and
 * plays.
 */
function beginStandardHostLocalStart(
  player: YouTubePlayerInstance,
  canonicalTime: number,
  delayMs: number,
  isCurrent: () => boolean,
): () => void {
  const startedAtMs = performance.now();
  setStandardHostYouTubeLocalStartTimelineReader(() =>
    isCurrent() ? canonicalTime + Math.max(0, performance.now() - startedAtMs) / 1000 : null,
  );
  return () =>
    setManagedTimer(
      'yt-host-local-start',
      () => {
        if (!isCurrent()) return;
        const elapsedSeconds = Math.max(0, performance.now() - startedAtMs) / 1000;
        const releaseTarget = Math.max(0, elapsedSeconds - delayMs / 1000);
        const automaticOffset = getStandardHostYouTubeAutomaticOffset();
        if (releaseTarget > YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_SEC)
          player.seekTo(releaseTarget, true);
        if (!isCurrent()) return;
        setState(
          'sync.youtubeCoordinatorAppliedOffset',
          (releaseTarget > YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_SEC ? releaseTarget : 0) -
            canonicalTime -
            elapsedSeconds,
        );
        recordStandardHostYouTubeAutomaticOffset(
          automaticOffset -
            (releaseTarget > YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_SEC ? 0 : releaseTarget),
        );
        setStandardHostYouTubeLocalStartTimelineReader(null);
        player.playVideo?.();
      },
      delayMs,
    );
}

function retireYouTubeAutoSync(): void {
  youtubeAutoSyncGeneration += 1;
  clearManagedTimer('yt-auto-sync');
  retireStandardHostLocalStart();
}

/**
 * Start the bounded 0-second barrier only when every live participant has
 * advertised support on its current connection. Until a newly connected guest
 * has advertised, the room uses the rendezvous path as one cohort.
 */
function tryBeginYouTubeZeroStart(videoId: string, subIndex: number | null): boolean {
  const queueItemId = getCurrentQueueItemId();
  if (!queueItemId || !videoId || getYouTubeZeroStartRole() !== 'host') return false;
  // Until the selected cue is ready, getVideoData/currentTime may still be
  // from its predecessor. The pending start will enter here after consumption.
  if (_pendingAutoSyncOnReady && pendingAutoSyncMatchesCurrentOwner()) return false;
  // Let the ordinary scheduleYtAutoSync fallback below supersede an
  // unverified local edit; zero-start must never inherit its iframe command.
  if (isStandardHostManualOffsetTransactionPending()) return false;
  if (!canUseYouTubeZeroStart()) return false;

  retireYouTubeAutoSync();
  clearManagedTimer('yt-clock-action');
  clearManagedTimer('yt-seek-play');
  setYtAutoplayIntent(true);
  adoptPendingManualOffsetInput();
  setUnresolvedFreshYouTubeStart(getYouTubePlayer());
  return beginYouTubeZeroStart({ queueItemId, videoId, subIndex });
}

/**
 * A fence for this YouTube occurrence that holds until a newer room action, or
 * another iframe, session, queue item or host connection.
 */
function captureYouTubeAutoSyncFence(player: YouTubePlayerInstance): () => boolean {
  const generation = youtubeAutoSyncGeneration;
  const sessionId = getCurrentSessionId();
  const queueItemId = getCurrentQueueItemId();
  const hostConnection = getState('network.hostConn');
  return () =>
    generation === youtubeAutoSyncGeneration &&
    player === getYouTubePlayer() &&
    sessionId === getCurrentSessionId() &&
    queueItemId === getCurrentQueueItemId() &&
    hostConnection === getState('network.hostConn') &&
    getRoomContext().kind === 'standard';
}

/**
 * A start sent before the iframe knew its video was a live plays from wherever
 * the stream began. Send the room to the current point instead, once. False
 * when the video stays where it is.
 */
function moveLateNamedLive(
  player: YouTubePlayerInstance,
  isCurrent: () => boolean,
  overrides: YouTubeAutoSyncOverrides & { videoId: string },
): boolean {
  const playedTo = player.getCurrentTime();
  const lateLiveStart = resolveYouTubeLiveStart(player, playedTo, overrides.videoId);
  // Not named yet: the mark stays, and the UI loop asks again.
  if (lateLiveStart === null) return false;
  setUnresolvedFreshYouTubeStart(null);
  if (lateLiveStart === playedTo) return false;
  const restart = (): void => {
    if (!isCurrent()) return;
    scheduleYtAutoSync(lateLiveStart, { ...overrides, skipSeek: false, freshStart: false });
  };
  if (!deferPastStandardHostManualOffset(restart)) restart();
  return true;
}

/** The UI loop's answer to a live the iframe names after its start's own check. */
function joinLateNamedLive(): void {
  const player = getYouTubePlayer();
  if (!player || getRoomContext().kind !== 'standard' || getState('network.hostConn')) return;
  moveLateNamedLive(player, captureYouTubeAutoSyncFence(player), {
    videoId: player.getVideoData?.()?.video_id || '',
    subIndex: getState('youtube.currentSubIndex') ?? undefined,
  });
}

// ─── YouTube Auto-Sync (SharedClock) ──────────────────────────────
// Host actions run immediately, then a two-stage broadcast aligns guests.

/**
 * Host action + 2-stage broadcast for guest sync.
 *
 * 1. Execute the action locally (seekTo + play/pause).
 * 2. Stage 1 — broadcast YOUTUBE_STATE so guests run a rough seek+play
 *    immediately (handleYouTubeState's executeImmediate path).
 * 3. Stage 2 — after `rendezvousDelayMs` (default STAGE2_RENDEZVOUS_BROADCAST_MS,
 *    2s) broadcast YOUTUBE_SYNC{isManual:true}. Guests' handleYouTubeSync
 *    routes manual syncs to guestRendezvousSync for precision alignment
 *    using a host snapshot that has had time to settle past the iframe's
 *    seek-buffer window.
 *
 * Do not fire the precision rendezvous immediately for same-video PLAY/SEEK.
 * Skipping Stage 1 exposes the iframe's getPlayerState()/getCurrentTime() race
 * and variable seek-buffer window (150ms-2s+ depending on device/network),
 * made the broadcast carry stale state or position too often. The 2-stage
 * delay always-on is slower but predictable across device + network mixes.
 */
export function scheduleYtAutoSync(targetTime: number, overrides?: YouTubeAutoSyncOverrides): void {
  if (getRoomContext().kind === 'pro') {
    // Coordinator-free PRO playback is owned exclusively by the server
    // PREPARE/COMMIT timeline. A delayed legacy autoplay event from the
    // retained iframe must not seek locally or emit either rendezvous stage.
    retireYouTubeAutoSync();
    return;
  }
  // An unverified Standard-host local command may still arrive late from the
  // iframe. Keep room actions fail-closed for this bounded settle window.
  if (isStandardHostManualOffsetTransactionPending()) return;
  if (
    (overrides?.state ?? 1) === 1 &&
    _pendingAutoSyncOnReady &&
    pendingAutoSyncMatchesCurrentOwner()
  ) {
    // The iframe can still report the preceding video's state. Let the
    // selected video's readiness own playback. Explicit seeks replace its
    // target in seekYouTubeFromApp; a play's sampled old time cannot do so.
    _pendingAutoSyncOptions = { ..._pendingAutoSyncOptions, state: 1 };
    return;
  }
  const pausesSharedStart = overrides?.state === 2 && isYouTubeStartTimelineHeld();
  const player = getYouTubePlayer();
  // A pause changes nothing on an iframe that already rests, so no PAUSED event
  // follows: the video never started, or the start owner that rested it for
  // the release consumed that event. Asked before the cancel below pauses it.
  const pausesAtRest =
    overrides?.state === 2 &&
    player !== null &&
    (isShownPlayingYouTubeUnstarted(player) ||
      (isPlaybackPlayingYouTube() && player.getPlayerState?.() === 2));
  invalidateYouTubeZeroStartPendingIntegration();
  // Any ordinary play/pause/seek supersedes a zero-start barrier or its short
  // post-release calibration window. The legacy rendezvous then remains the
  // sole owner of player timers and room broadcasts.
  cancelYouTubeZeroStart('superseded', true);
  if (!player) return;
  const queueItemId = getCurrentQueueItemId();
  if (!queueItemId) return;
  // This accepted room action replaces any earlier cue/readiness intent for
  // the occurrence. A delayed CUED event must not restart it after a pause
  // or reassert a previous position after a play/seek.
  clearPendingAutoSync();
  retireYouTubeAutoSync();
  const isCurrent = captureYouTubeAutoSyncFence(player);

  const targetState = overrides?.state ?? 1; // Default to PLAYING
  const subIndex = overrides?.subIndex ?? getState('youtube.currentSubIndex') ?? -1;
  const videoId = (overrides?.videoId ?? player.getVideoData?.()?.video_id) || '';
  // Pausing a shared start leaves a live where that start would have begun.
  const isFreshStart = overrides?.freshStart === true || pausesSharedStart;
  const roomTime = isFreshStart ? toCanonicalYouTubeTime(player.getCurrentTime?.() ?? 0) : 0;
  const liveStart = isFreshStart ? resolveYouTubeLiveStart(player, roomTime, videoId) : null;
  // Any other pause keeps the mark: it chooses no position either.
  if (isFreshStart || targetState !== 2)
    setUnresolvedFreshYouTubeStart(isFreshStart && liveStart === null ? player : null);
  // 0:00 of a live is hours back. One whose iframe has not heard of its present
  // gets as near as it can and hears by that seek; the mark sends the room on.
  const freshTarget =
    liveStart ??
    (isFreshStart && isYouTubeLive(player, videoId)
      ? (readYouTubeLiveTimeline(player)?.head ?? roomTime)
      : null);
  const skipSeek = freshTarget === null ? overrides?.skipSeek : freshTarget === roomTime;
  const resolvedTarget = resolveCoordinatorLocalTarget(
    player,
    freshTarget ?? targetTime,
    targetState === 1,
  );
  const canonicalTargetTime = resolvedTarget.canonicalTime;
  const localTargetTime = resolvedTarget.localTime;
  const localStartDelayMs = targetState === 1 ? (resolvedTarget.localStartDelayMs ?? 0) : 0;
  // A negative start holds this speaker before its pause, so the pause's own
  // state event already finds the hold (the state router's legacy decision).
  const armLocalStart =
    localStartDelayMs > 0
      ? beginStandardHostLocalStart(player, canonicalTargetTime, localStartDelayMs, isCurrent)
      : null;
  if (armLocalStart) {
    player.pauseVideo?.();
    if (!isCurrent()) return;
  }

  // 1. Host: Execute action immediately
  const localOffsetRequiresSeek =
    isCanonicalYouTubeManualOffsetEndpoint() &&
    Math.abs(localTargetTime - canonicalTargetTime) > Number.EPSILON;
  if ((!skipSeek || localOffsetRequiresSeek || localStartDelayMs > 0) && canonicalTargetTime >= 0) {
    player.seekTo(localTargetTime, true);
    if (!isCurrent()) return;
  }
  if (targetState === 1) {
    setYtAutoplayIntent(true);
    if (armLocalStart) armLocalStart();
    else player.playVideo?.();
  } else if (targetState === 2) {
    endYouTubePlaybackRequest();
    player.pauseVideo?.();
    settleSilentYouTubePause(player);
    if (pausesAtRest) {
      setYtAutoplayIntent(false);
      hideYouTubeTapToPlayGate();
      setPlaybackYouTubePaused();
      bus.emit('ui:update-play-state', false);
    }
  }
  if (!isCurrent()) return;

  // 2. Stage 1: rough state broadcast — guests do executeImmediate to
  // catch up to roughly the right place while Stage 2's wait elapses.
  markYtStateBroadcast();
  broadcast({
    type: MSG.YOUTUBE_STATE,
    queueItemId,
    state: targetState,
    time: canonicalTargetTime,
    subIndex,
    videoId,
    hostPlayAt: 0,
    hostClock: getHostNow(),
    title: player.getVideoData?.()?.title || '',
  });
  if (!isCurrent()) return;

  // 3. Stage 2: precision rendezvous after a fixed delay — by then the
  // iframe has had time to settle past its seek-buffer window so
  // getCurrentTime() reflects real playback, and guest-side
  // guestRendezvousSync can extrapolate accurately.
  //
  // Skip Stage 2 entirely when the target is paused: position alignment
  // already happened via the Stage-1 YOUTUBE_STATE message, and the
  // guest's rendezvous handler short-circuits with seek+pause anyway.
  // Firing Stage 2 here would surface as a redundant "host paused,
  // matched position" toast ~2s after the user's pause action. The
  // host's manual Sync button (also isManual=true) bypasses this path
  // entirely — it calls broadcastYouTubeSync directly — so guests still
  // get the rendezvous toast on user-initiated syncs.
  // A PAUSE must also cancel a previously armed PLAY rendezvous. Leaving the
  // old stage-2 timer alive would make guests receive a delayed PLAY snapshot
  // after the host had already paused.
  if (targetState !== 1) return;
  const waitMs =
    localStartDelayMs + (overrides?.rendezvousDelayMs ?? STAGE2_RENDEZVOUS_BROADCAST_MS);
  setManagedTimer(
    'yt-auto-sync',
    () => {
      // A repeat/seek can reuse every media identity. Only the newest action
      // may send the precision stage, even if an older callback was queued.
      if (!isCurrent()) return;

      if (
        isFreshStart &&
        liveStart === null &&
        moveLateNamedLive(player, isCurrent, { ...overrides, videoId })
      ) {
        return;
      }

      markYtStateBroadcast();
      // Pass targetState as the intent state. Even after the 2s wait, the
      // iframe can briefly land in BUFFERING (3) on slow networks; without
      // the override, broadcastYouTubeSync would read getPlayerState()=3
      // and guests' lastHostSnapshot.hostState would trip
      // guestRendezvousSync's "host paused" branch.
      broadcastYouTubeSync(true, targetState);
      log.debug(`[YouTube] Sync: Mandatory precision rendezvous sent after ${waitMs}ms`);
    },
    waitMs,
  );
}

/**
 * The legacy rendezvous's Stage-2 wait, from this module's own 'yt-auto-sync'
 * timer: the start ledger's legacy claim and the runtime bridge's
 * isYouTubeAutoSyncPending both read it.
 */
function isYouTubeAutoSyncPendingOwned(): boolean {
  return getManagedTimer('yt-auto-sync') !== null;
}

/** Cancel any pending auto-sync (e.g. user paused during rendezvous). */
export function cancelYtAutoSync(transferPlayerState = false): void {
  retireYouTubeAutoSync();
  clearPendingAutoSync();
  invalidateYouTubeZeroStartPendingIntegration(transferPlayerState);
  clearManagedTimer('yt-zero-start-external-fallback');
  clearManagedTimer('yt-zero-start-host-fallback');
  clearManagedTimer('yt-zero-start-replacement-fallback');
  cancelYouTubeZeroStart('cancelled', true, transferPlayerState);
  bus.emit('youtube:sync-loading', false);
}

// Two of the four PRO start tokens; the other two are iframe.ts's preparation
// generation and the pause gate's token in iframe-audio.ts. Each counts its
// own event and revokes only what that event must; none is merged with
// another (registry RO-03):
// - the COMMIT generation: every non-idle COMMIT that carries a queue item,
//   and teardown (stopYouTubeMode), move it; a waiting COMMIT and a
//   release's lead samples compare it;
// - the local-pause generation: only a participant-local PRO pause moves it.
//   It records that pause and fences nothing: a waiting COMMIT that finds it
//   moved reports itself handled without starting audio, so the PRO
//   controller does not undo the pause. A COMMIT's own preparation cancel
//   does not move it, or every direct play would read as paused.
let proAuthorityYouTubeCommitGeneration = 0;
let proYouTubeLocalPauseGeneration = 0;
let cancelProYouTubeCommitWait: (() => void) | null = null;

/** A local PAUSE, newer commit or teardown must not leave an older release wait queued. */
function waitForProYouTubeCommit(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      globalThis.clearTimeout(timer);
      if (cancelProYouTubeCommitWait === finish) cancelProYouTubeCommitWait = null;
      resolve();
    };
    const timer = globalThis.setTimeout(finish, ms);
    cancelProYouTubeCommitWait = finish;
  });
}

const proYouTubeLeadSession = new ProYouTubeLeadSession();
const proYouTubeLeadCalibrationTimers = new Map<
  ReturnType<typeof globalThis.setTimeout>,
  {
    commitGeneration: number;
    timingMode: ProPlaybackTimingMode;
    path: 'prepared' | 'direct';
    checkpointMs: number;
    plannedSampleAtMs: number;
  }
>();
let proYouTubeLeadSessionKey: string | null = null;
let proYouTubeLeadVisibilityGeneration = 0;

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    proYouTubeLeadVisibilityGeneration += 1;
    // Showing or hiding the page restores the UI loop's normal cadence at
    // once; its next tick decides whether the hidden idle cadence applies.
    paceYouTubeUILoop();
  });
}

function clearProYouTubeLeadCalibrationTimers(): void {
  for (const [timer, observation] of proYouTubeLeadCalibrationTimers) {
    globalThis.clearTimeout(timer);
    recordProStartObservation('youtube-observation-skipped', {
      ...observation,
      reason: 'cancelled-pending',
    });
  }
  proYouTubeLeadCalibrationTimers.clear();
}

function proYouTubeLeadState(roomId: string, roomEpoch: number, platform: ProYouTubeLeadPlatform) {
  const sessionKey = `${roomId}:${roomEpoch}`;
  if (proYouTubeLeadSessionKey !== sessionKey) {
    proYouTubeLeadSession.clear();
    proYouTubeLeadSessionKey = sessionKey;
  }
  return { sessionKey, state: proYouTubeLeadSession.get(platform) };
}

function scheduleProYouTubeLeadCalibration(input: {
  generation: number;
  sessionKey: string;
  platform: ProYouTubeLeadPlatform;
  player: YouTubePlayerInstance;
  queueItemId: QueueItemId;
  videoId: string;
  subIndex: number | null;
  canonicalStartSeconds: number;
  canonicalExecuteAtMs: number;
  preparationGeneration: number;
  localOffsetSeconds: number;
  timingMode: ProPlaybackTimingMode;
  path: 'prepared' | 'direct';
  learningEnabled: boolean;
  /** Only callback delay not already added to the release target is removed from learning. */
  uncorrectedCallbackLatenessMs: number;
  /** Automatic timeline delta removed by local-to-canonical UI conversion. */
  automaticOffsetSeconds: number;
}): void {
  let earlySample: ProYouTubeLeadSample | null = null;
  const visibilityGeneration = proYouTubeLeadVisibilityGeneration;

  const scheduleSample = (
    checkpointMs: typeof PRO_YOUTUBE_LEAD_SAMPLE_EARLY_MS | typeof PRO_YOUTUBE_LEAD_SAMPLE_LATE_MS,
  ) => {
    const targetAtMs = input.canonicalExecuteAtMs + checkpointMs;
    const timer = globalThis.setTimeout(
      () => {
        proYouTubeLeadCalibrationTimers.delete(timer);
        const sampledAtMs = performance.now();
        const elapsedSinceStartMs = sampledAtMs - input.canonicalExecuteAtMs;
        const predictedCanonical =
          input.canonicalStartSeconds + Math.max(0, elapsedSinceStartMs) / 1_000;
        const room = getState('room.context');
        const currentPlayer = getYouTubePlayer();
        let liveVideoId = '';
        let playerReadFailed = false;
        try {
          liveVideoId = currentPlayer?.getVideoData?.()?.video_id || '';
        } catch {
          playerReadFailed = true;
        }
        const liveSubIndex = getState('youtube.currentSubIndex') ?? 0;
        const revisionMatches = input.generation === proAuthorityYouTubeCommitGeneration;
        const offsetMatches =
          Math.abs((getState('sync.youtubeLocalOffset') || 0) - input.localOffsetSeconds) < 0.001;
        const visible =
          (typeof document === 'undefined' || document.visibilityState !== 'hidden') &&
          visibilityGeneration === proYouTubeLeadVisibilityGeneration;
        const identityMatches = !!(
          room.kind === 'pro' &&
          `${room.roomId}:${room.epoch}` === input.sessionKey &&
          proYouTubeLeadSessionKey === input.sessionKey &&
          revisionMatches &&
          input.preparationGeneration === getProYouTubeAuthorityPreparationGeneration() &&
          currentPlayer === input.player &&
          getCurrentQueueItemId() === input.queueItemId &&
          isPlaybackModeYouTube() &&
          liveVideoId === input.videoId &&
          (input.subIndex === null || liveSubIndex === input.subIndex) &&
          offsetMatches &&
          !isYtLoadInProgress() &&
          !getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER)
        );

        let playerState = -1;
        let timelineDriftMs = Number.NaN;
        let rawPositionSeconds = Number.NaN;
        let normalizedPositionSeconds = Number.NaN;
        let nearEnd = false;
        try {
          // An invalidated observation must not inspect a replacement renderer.
          if (currentPlayer && identityMatches) {
            playerState = currentPlayer.getPlayerState?.() ?? -1;
            // Read the raw media clock once. Display-oriented normalization
            // turns invalid values into zero and cannot validate a sample.
            rawPositionSeconds = currentPlayer.getCurrentTime?.();
            const duration = getYouTubeDuration(currentPlayer);
            nearEnd = duration > 0 && duration - predictedCanonical < 3;
            if (Number.isFinite(rawPositionSeconds)) {
              normalizedPositionSeconds = toCanonicalYouTubeTime(rawPositionSeconds, duration);
              if (!nearEnd) {
                timelineDriftMs = (normalizedPositionSeconds - predictedCanonical) * 1_000;
              }
            }
          }
        } catch {
          playerReadFailed = true;
        }

        const reason = playerReadFailed
          ? 'player-read-failed'
          : !visible
            ? 'hidden'
            : !identityMatches
              ? 'identity-mismatch'
              : playerState !== 1
                ? 'not-playing'
                : !Number.isFinite(rawPositionSeconds)
                  ? 'invalid-position'
                  : nearEnd
                    ? 'near-end'
                    : 'eligible';
        // Late callbacks left within the no-seek tolerance make measured drift
        // more negative. Add only that uncorrected part back; a >40ms catch-up
        // already moved the target and must never be counted a second time.
        const learningDriftMs = playerReadFailed
          ? Number.NaN
          : timelineDriftMs +
            input.automaticOffsetSeconds * 1000 +
            input.uncorrectedCallbackLatenessMs;
        const finiteMetric = (value: number) => (Number.isFinite(value) ? value : null);
        recordProStartObservation('youtube-sample', {
          commitGeneration: input.generation,
          timingMode: input.timingMode,
          path: input.path,
          platform: input.platform,
          checkpointMs,
          plannedSampleAtMs: targetAtMs,
          sampledAtMs,
          elapsedSinceStartMs,
          checkpointLatenessMs: Math.max(0, sampledAtMs - targetAtMs),
          canonicalExecuteAtMs: input.canonicalExecuteAtMs,
          canonicalStartSeconds: input.canonicalStartSeconds,
          predictedCanonicalSeconds: predictedCanonical,
          rawPositionSeconds: finiteMetric(rawPositionSeconds),
          normalizedPositionSeconds: finiteMetric(normalizedPositionSeconds),
          timelineDriftMs: finiteMetric(timelineDriftMs),
          learningDriftMs: input.learningEnabled ? finiteMetric(learningDriftMs) : null,
          manualOffsetSeconds: input.localOffsetSeconds,
          appliedOffsetSeconds: getState('sync.youtubeCoordinatorAppliedOffset'),
          automaticOffsetSeconds: input.automaticOffsetSeconds,
          uncorrectedCallbackLatenessMs: input.uncorrectedCallbackLatenessMs,
          learningEnabled: input.learningEnabled,
          visible,
          identityMatches,
          revisionMatches,
          offsetMatches,
          playerState,
          nearEnd,
          playerReadFailed,
          adStateKnown: false,
          eligible: reason === 'eligible',
          reason,
        });

        const sample: ProYouTubeLeadSample = {
          checkpointMs,
          elapsedSinceStartMs,
          timelineDriftMs: learningDriftMs,
          visible,
          // Only a normally advancing iframe is a valid timing reference.
          buffering: playerState !== 1,
          // IFrame API does not expose a reliable ad flag. A replaced ad/video
          // identity is still rejected by the exact video fence above.
          adActive: false,
          identityMatches,
          revisionMatches,
        };
        if (checkpointMs === PRO_YOUTUBE_LEAD_SAMPLE_EARLY_MS) {
          earlySample = sample;
          return;
        }
        if (!earlySample) return;

        if (!input.learningEnabled) {
          recordProStartObservation('youtube-learning', {
            commitGeneration: input.generation,
            timingMode: input.timingMode,
            path: input.path,
            learningEnabled: false,
            reason:
              input.timingMode === 'scheduled-control'
                ? 'scheduled-control-observation-only'
                : 'lead-clipped',
            sampleGapMs: elapsedSinceStartMs - earlySample.elapsedSinceStartMs,
            accepted: false,
            updated: false,
          });
          return;
        }

        const learned = proYouTubeLeadSession.learn(input.platform, {
          early: earlySample,
          late: sample,
        });
        recordProStartObservation('youtube-learning', {
          commitGeneration: input.generation,
          timingMode: input.timingMode,
          path: input.path,
          learningEnabled: true,
          reason: learned.reason,
          sampleGapMs: elapsedSinceStartMs - earlySample.elapsedSinceStartMs,
          accepted: learned.accepted,
          updated: learned.updated,
          nextTimelineLeadMs: learned.state.timelineLeadMs,
        });
        if (learned.accepted) {
          log.debug('[PRO YouTube] Updated participant-local start timing', {
            updated: learned.updated,
            timelineLeadMs: learned.state.timelineLeadMs,
            totalLeadMs: learned.state.totalLeadMs,
            stableTimelineDriftMs: learned.stableTimelineDriftMs,
          });
        }
      },
      Math.max(0, targetAtMs - performance.now()),
    );
    proYouTubeLeadCalibrationTimers.set(timer, {
      commitGeneration: input.generation,
      timingMode: input.timingMode,
      path: input.path,
      checkpointMs,
      plannedSampleAtMs: targetAtMs,
    });
  };

  scheduleSample(PRO_YOUTUBE_LEAD_SAMPLE_EARLY_MS);
  scheduleSample(PRO_YOUTUBE_LEAD_SAMPLE_LATE_MS);
}

/**
 * Apply a canonical PRO commit to this participant's already-prepared iframe.
 * The server/runtime owns barrier membership and revision checks; this endpoint
 * only schedules one local media action and never creates a browser cohort.
 */
export async function applyProPlaybackYouTubeCommit(
  request: Readonly<ProPlaybackCommitRequest>,
): Promise<boolean> {
  if (request.state === 'idle') {
    hideYouTubeTapToPlayGate();
    return false;
  }
  if (!request.queueItemId) return false;
  const generation = ++proAuthorityYouTubeCommitGeneration;
  cancelProYouTubeCommitWait?.();
  const localPauseGeneration = proYouTubeLocalPauseGeneration;
  const requestedPlayer = getYouTubePlayer();
  // A newer local PAUSE consumes this exact canonical frame without starting
  // audio. Report it as handled: reporting media failure would make the PRO
  // controller prepare/catch up the same frame and undo the participant's pause.
  const consumedByLocalPause = (): boolean => {
    const room = getState('room.context');
    return (
      request.state === 'playing' &&
      localPauseGeneration !== proYouTubeLocalPauseGeneration &&
      generation === proAuthorityYouTubeCommitGeneration &&
      request.isCurrent?.() !== false &&
      room.kind === 'pro' &&
      room.roomId === request.authority.roomId &&
      room.epoch === request.authority.roomEpoch &&
      getYouTubePlayer() === requestedPlayer &&
      requestedPlayer !== null &&
      getCurrentQueueItemId() === request.queueItemId &&
      isPlaybackModeYouTube() &&
      (!request.youtubeVideoId ||
        requestedPlayer.getVideoData?.()?.video_id === request.youtubeVideoId)
    );
  };
  clearProYouTubeLeadCalibrationTimers();
  cancelYtAutoSync();

  if (
    request.state === 'playing' &&
    request.authority.transitionId !== null &&
    request.youtubeVideoId
  ) {
    if (
      request.isCurrent?.() === false ||
      getState('room.context').kind !== 'pro' ||
      getCurrentQueueItemId() !== request.queueItemId ||
      !isPlaybackModeYouTube()
    ) {
      return false;
    }
    const player = getYouTubePlayer();
    if (!player) return false;
    try {
      if ((player.getVideoData?.()?.video_id || '') !== request.youtubeVideoId) return false;
      const target = resolveYouTubePlaybackStartTarget(
        Number.isFinite(request.positionSeconds) ? Math.max(0, request.positionSeconds) : 0,
        getState('sync.youtubeLocalOffset') || 0,
        getYouTubeDuration(player),
      );
      if (request.youtubeSubIndex !== undefined && request.youtubeSubIndex !== null) {
        setYouTubeSubIndex(request.youtubeSubIndex);
      }
      setYtAutoplayIntent(true);
      const platform = getYouTubeZeroStartPlatform();
      const lead = proYouTubeLeadState(
        request.authority.roomId,
        request.authority.roomEpoch,
        platform,
      );
      const canonicalExecuteAtMs =
        performance.now() +
        Math.max(0, Number.isFinite(request.scheduleDelayMs) ? request.scheduleDelayMs : 0);
      const committed = await commitYouTubeAuthorityOccurrence({
        authorityKey: getProPlaybackAuthorityKey(request.authority),
        queueItemId: request.queueItemId,
        videoId: request.youtubeVideoId,
        subIndex: request.youtubeSubIndex ?? null,
        targetSeconds: target.localTime,
        executeDelayMs: request.scheduleDelayMs,
        localStartDelayMs: target.localStartDelayMs,
        timingMode: request.timingMode,
        timelineLeadMs: request.timingMode === 'zero-start' ? lead.state.timelineLeadMs : undefined,
      });
      if (consumedByLocalPause()) return true;
      if (
        committed.status !== 'applied' ||
        request.isCurrent?.() === false ||
        generation !== proAuthorityYouTubeCommitGeneration
      ) {
        return false;
      }
      setState(
        'sync.youtubeCoordinatorAppliedOffset',
        committed.targetSeconds -
          target.canonicalTime -
          target.localStartDelayMs / 1000 -
          committed.releaseLatenessMs / 1000 +
          committed.scheduledLeadMs / 1000,
      );
      setPlaybackYouTubePlaying();
      bus.emit('ui:update-play-state', true);
      const positiveLeadWasFullyScheduled =
        request.scheduleDelayMs + target.localStartDelayMs >= Math.max(0, committed.releaseLeadMs);
      const uncorrectedCallbackLatenessMs = Math.max(
        0,
        committed.rawReleaseLatenessMs - committed.releaseLatenessMs,
      );
      recordProStartObservation('youtube-release', {
        commitGeneration: generation,
        revision: request.committedPlaybackRevision,
        timingMode: request.timingMode,
        path: 'prepared',
        platform,
        originalCanonicalExecuteAtMs: canonicalExecuteAtMs,
        canonicalExecuteAtMs: canonicalExecuteAtMs + target.localStartDelayMs,
        canonicalStartSeconds: target.canonicalTime + target.localStartDelayMs / 1000,
        scheduleDelayMs: request.scheduleDelayMs,
        requestedTargetSeconds: target.localTime,
        releasedTargetSeconds: committed.targetSeconds,
        manualOffsetSeconds: getState('sync.youtubeLocalOffset') || 0,
        appliedOffsetSeconds: getState('sync.youtubeCoordinatorAppliedOffset'),
        playCallAtMs: committed.playCallAtMs,
        playingAckAtMs: committed.playingAtMs,
        callToPlayingAckMs: committed.callToPlayingMs,
        acknowledgementOnly: true,
        platformLeadMs: committed.platformLeadMs,
        timelineLeadMs: committed.timelineLeadMs,
        releaseLeadMs: committed.releaseLeadMs,
        scheduledLeadMs: committed.scheduledLeadMs,
        outputPositionAdvanceMs: committed.outputPositionAdvanceMs,
        ignoredOutputPositionAdvanceMs: committed.ignoredOutputPositionAdvanceMs,
        localStartDelayMs: committed.localStartDelayMs,
        rawReleaseLatenessMs: committed.rawReleaseLatenessMs,
        appliedReleaseLatenessMs: committed.releaseLatenessMs,
        uncorrectedCallbackLatenessMs,
        catchUpSeconds: committed.catchUpSeconds,
        positiveLeadWasFullyScheduled,
      });
      if (request.timingMode === 'zero-start') {
        log.debug('[PRO YouTube] Zero-start playback released', {
          platform,
          canonicalExecuteAtMs,
          ...committed,
        });
      }
      // Use the original execution instant even when PLAYING acknowledgement
      // arrives after a checkpoint. Scheduled controls are observed only; they
      // never train the zero-start lead or alter the current renderer.
      scheduleProYouTubeLeadCalibration({
        generation,
        sessionKey: lead.sessionKey,
        platform,
        player,
        queueItemId: request.queueItemId,
        videoId: request.youtubeVideoId,
        subIndex: request.youtubeSubIndex ?? null,
        canonicalStartSeconds: target.canonicalTime + target.localStartDelayMs / 1000,
        canonicalExecuteAtMs: canonicalExecuteAtMs + target.localStartDelayMs,
        preparationGeneration: getProYouTubeAuthorityPreparationGeneration(),
        localOffsetSeconds: getState('sync.youtubeLocalOffset') || 0,
        timingMode: request.timingMode,
        // A live settles where its broadcast lets it, so its drift teaches no lead.
        learningEnabled:
          request.timingMode === 'zero-start' &&
          positiveLeadWasFullyScheduled &&
          !isYouTubeLive(player),
        path: 'prepared',
        uncorrectedCallbackLatenessMs,
        automaticOffsetSeconds:
          (committed.scheduledLeadMs + committed.outputPositionAdvanceMs) / 1000,
      });
      return true;
    } catch (error) {
      log.warn('[PRO Playback] Failed to release prepared YouTube occurrence', error);
      return false;
    }
  }

  // Direct pause/stop/paused-seek frames supersede any prior arm that may
  // still own mute or a scheduled release.
  cancelYouTubeAuthorityPreparation();

  const delayMs = Number.isFinite(request.scheduleDelayMs)
    ? Math.max(0, Math.min(30_000, request.scheduleDelayMs))
    : 0;
  const scheduleDeadlineMs = performance.now() + delayMs;
  if (delayMs > 0) {
    if (request.state === 'playing') await waitForProYouTubeCommit(delayMs);
    else await delay(delayMs);
  }
  if (consumedByLocalPause()) return true;
  if (request.isCurrent?.() === false || generation !== proAuthorityYouTubeCommitGeneration) {
    return false;
  }
  if (
    getState('room.context').kind !== 'pro' ||
    getCurrentQueueItemId() !== request.queueItemId ||
    !isPlaybackModeYouTube()
  ) {
    return false;
  }

  const player = getYouTubePlayer();
  if (!player) return false;
  try {
    const liveVideoId = player.getVideoData?.()?.video_id || '';
    if (request.youtubeVideoId && liveVideoId !== request.youtubeVideoId) return false;

    const duration = getYouTubeDuration(player);
    const platform = getYouTubeZeroStartPlatform();
    const outputDelayMs =
      request.state === 'playing' ? getYouTubeAudibleOutputDelayMs(platform) : 0;
    let localWait = 0;
    if (request.state === 'playing') {
      const initialPosition =
        (Number.isFinite(request.positionSeconds) ? Math.max(0, request.positionSeconds) : 0) +
        Math.max(0, performance.now() - scheduleDeadlineMs) / 1000;
      const initialTarget = resolveYouTubePlaybackStartTarget(
        initialPosition,
        getState('sync.youtubeLocalOffset') || 0,
        duration,
      );
      localWait = Math.max(0, initialTarget.localStartDelayMs - outputDelayMs);
      if (localWait > 0) {
        setYtAutoplayIntent(false);
        player.pauseVideo?.();
        player.seekTo?.(0, true);
        await waitForProYouTubeCommit(localWait);
        if (consumedByLocalPause()) return true;
        if (
          request.isCurrent?.() === false ||
          generation !== proAuthorityYouTubeCommitGeneration ||
          getState('room.context').kind !== 'pro' ||
          getYouTubePlayer() !== player ||
          getCurrentQueueItemId() !== request.queueItemId ||
          !isPlaybackModeYouTube() ||
          (request.youtubeVideoId &&
            (player.getVideoData?.()?.video_id || '') !== request.youtubeVideoId)
        )
          return false;
      }
    }
    const setupLatenessSeconds =
      request.state === 'playing' ? Math.max(0, performance.now() - scheduleDeadlineMs) / 1_000 : 0;
    const manualTarget = resolveProCoordinatorYouTubeTarget(
      (Number.isFinite(request.positionSeconds) ? Math.max(0, request.positionSeconds) : 0) +
        setupLatenessSeconds,
      getState('sync.youtubeLocalOffset') || 0,
      duration,
    );
    // Direct catch-up has no earlier release slot. Advance only the fixed
    // output delay; a negative manual offset may consume part of that advance
    // before media zero. Keep the requested manual value separate from the
    // actual physical-to-canonical delta used by UI and native controls.
    const compensatedTime = Math.max(
      0,
      manualTarget.canonicalTime + manualTarget.requestedOffset + outputDelayMs / 1000,
    );
    const outputCeiling =
      duration > 0 ? Math.max(manualTarget.localTime, duration - 0.05) : Number.POSITIVE_INFINITY;
    const localTime = Math.min(compensatedTime, outputCeiling, duration > 0 ? duration : Infinity);
    const target = {
      ...manualTarget,
      localTime,
      effectiveOffset: localTime - manualTarget.canonicalTime,
    };
    const automaticOffsetSeconds = target.effectiveOffset - manualTarget.requestedOffset;
    setState('sync.youtubeCoordinatorAppliedOffset', target.effectiveOffset);
    if (request.youtubeSubIndex !== undefined && request.youtubeSubIndex !== null) {
      setYouTubeSubIndex(request.youtubeSubIndex);
    }
    if (request.isCurrent?.() === false) return false;
    player.seekTo?.(target.localTime, true);

    // The direct commit's write: the app audio, muted while the pause gate holds.
    applyYouTubeAudio(player, readYouTubeAppAudio(), 2);

    if (request.state === 'playing') {
      setYtAutoplayIntent(true);
      const playCallAtMs = performance.now();
      player.playVideo?.();
      const lead = proYouTubeLeadState(
        request.authority.roomId,
        request.authority.roomEpoch,
        platform,
      );
      const canonicalStartSeconds = Number.isFinite(request.positionSeconds)
        ? Math.max(0, request.positionSeconds)
        : 0;
      const callbackLatenessMs = Math.max(0, setupLatenessSeconds * 1000 - localWait);
      // Direct controls have no PLAYING acknowledgement owner. Observe their
      // media position against the original deadline without treating command
      // return as acknowledgement or training zero-start compensation.
      recordProStartObservation('youtube-release', {
        commitGeneration: generation,
        revision: request.committedPlaybackRevision,
        timingMode: request.timingMode,
        path: 'direct',
        platform,
        originalCanonicalExecuteAtMs: scheduleDeadlineMs,
        canonicalExecuteAtMs: scheduleDeadlineMs,
        canonicalStartSeconds,
        scheduleDelayMs: delayMs,
        requestedTargetSeconds: request.positionSeconds,
        releasedTargetSeconds: target.localTime,
        manualOffsetSeconds: getState('sync.youtubeLocalOffset') || 0,
        appliedOffsetSeconds: target.effectiveOffset,
        playCallAtMs,
        playingAckAtMs: null,
        callToPlayingAckMs: null,
        acknowledgementOnly: true,
        platformLeadMs: outputDelayMs,
        timelineLeadMs: 0,
        releaseLeadMs: outputDelayMs,
        scheduledLeadMs: 0,
        outputPositionAdvanceMs: automaticOffsetSeconds * 1000,
        localStartDelayMs: localWait,
        rawReleaseLatenessMs: callbackLatenessMs,
        appliedReleaseLatenessMs: callbackLatenessMs,
        uncorrectedCallbackLatenessMs: 0,
        catchUpSeconds: setupLatenessSeconds,
      });
      setPlaybackYouTubePlaying();
      bus.emit('ui:update-play-state', true);
      scheduleProYouTubeLeadCalibration({
        generation,
        sessionKey: lead.sessionKey,
        platform,
        player,
        queueItemId: request.queueItemId,
        videoId: liveVideoId,
        subIndex: request.youtubeSubIndex ?? null,
        canonicalStartSeconds,
        canonicalExecuteAtMs: scheduleDeadlineMs,
        preparationGeneration: getProYouTubeAuthorityPreparationGeneration(),
        localOffsetSeconds: getState('sync.youtubeLocalOffset') || 0,
        timingMode: 'scheduled-control',
        path: 'direct',
        learningEnabled: false,
        uncorrectedCallbackLatenessMs: 0,
        automaticOffsetSeconds,
      });
    } else {
      setYtAutoplayIntent(false);
      hideYouTubeTapToPlayGate();
      player.pauseVideo?.();
      setPlaybackYouTubePaused();
      bus.emit('ui:update-play-state', false);
    }
    return true;
  } catch (error) {
    log.warn('[PRO Playback] Failed to apply YouTube commit', error);
    return false;
  }
}

/**
 * The playing room's position for one device that already holds the video: a
 * Play from an operator whose own output is silent. Nobody else is realigned.
 */
function sendRunningYouTubeStateTo(conn: DataConnection): void {
  const player = getYouTubePlayer();
  const queueItemId = getCurrentQueueItemId();
  // A shared start being prepared already includes this device.
  if (!player || !queueItemId || isYouTubeStartSyncOwned() || getPendingAutoSyncState() !== null)
    return;
  const subIndex = getState('youtube.currentSubIndex') ?? -1;
  const videoId = player.getVideoData?.()?.video_id || '';
  safeSend(conn, {
    type: MSG.YOUTUBE_STATE,
    queueItemId,
    state: 1,
    time: readCanonicalYouTubeTime(player),
    subIndex,
    videoId,
    hostPlayAt: 0,
    hostClock: getHostNow(),
  });
  scheduleLateJoinRendezvousSync(conn, queueItemId, subIndex, videoId);
}

function scheduleLateJoinRendezvousSync(
  conn: DataConnection,
  queueItemId: QueueItemId,
  fallbackSubIndex: number,
  fallbackVideoId: string,
): void {
  const peerId = conn.peer || 'unknown';
  setManagedTimer(
    `yt-late-join-rendezvous-${peerId}`,
    () => {
      if (!conn.open || getState('network.hostConn')) return;
      if (!isPlaybackModeYouTube()) return;
      if (queueItemId !== getCurrentQueueItemId()) return;
      // The host has gone on to another video since, whose start includes this device.
      if (getPendingAutoSyncState() !== null) return;

      // A still-settling local nudge changes the iframe position before that
      // position is reliably observable. Do not combine an old currentTime
      // with the newly-applied offset in the second late-join snapshot.
      if (getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER)) {
        scheduleLateJoinRendezvousSync(conn, queueItemId, fallbackSubIndex, fallbackVideoId);
        return;
      }

      const player = getYouTubePlayer();
      if (!player?.getCurrentTime) return;

      try {
        const liveState = player.getPlayerState?.() ?? 1;
        if (liveState === 2 || liveState === 0 || liveState === -1) return;
        const currentSubIndex = getState('youtube.currentSubIndex');

        safeSend(conn, {
          type: MSG.YOUTUBE_SYNC,
          queueItemId,
          time: toCanonicalYouTubeTime(player.getCurrentTime(), getYouTubeDuration(player)),
          state: 1,
          subIndex:
            currentSubIndex !== undefined && currentSubIndex >= 0
              ? currentSubIndex
              : fallbackSubIndex,
          videoId: player.getVideoData?.()?.video_id || fallbackVideoId,
          hostClock: getHostNow(),
          isManual: true,
          title: getState('player.currentTrackMeta')?.title,
        });
        log.debug(`[YouTube] Late-join rendezvous sync sent to ${peerId}`);
      } catch (e) {
        log.debug('[YouTube] late-join rendezvous sync skipped:', e);
      }
    },
    STAGE2_RENDEZVOUS_BROADCAST_MS,
  );
}

// ─── Stop YouTube Mode ─────────────────────────────────────────────

export function stopYouTubeMode(opts?: { silent?: boolean }): void {
  clearStandardHostYouTubeEndHold();
  recordStandardHostYouTubeAutomaticOffset(0);
  const ownerQueueItemId =
    getState('player.currentTrackMeta')?.queueItemId ?? getCurrentQueueItemId();
  // A participant-local pause proposal cannot settle against an iframe after
  // mode ownership has moved on. Revoke before any asynchronous server result
  // can reopen the physical output gate on the parked/replacement player.
  clearYouTubePauseGate();
  // Teardown invalidates a pending direct commit even if the same iframe and
  // queue item are reclaimed before its cancelled wait resumes.
  proAuthorityYouTubeCommitGeneration++;
  cancelProYouTubeCommitWait?.();
  clearProYouTubeLeadCalibrationTimers();
  cancelYouTubeAuthorityPreparation(true);
  getYtScope()?.dispose();
  setYtScope(null);
  setYtLoadInProgress(false);
  setCachedYtDuration(0); // Reset duration cache
  const wasInYouTube = isPlaybackModeYouTube();
  // Preservation: do not reset sub-index to -1 if we are or will be in YouTube mode.
  // This prevents clobbering the sub-index 0 set during the indexing callback.
  if (!wasInYouTube && !isCompatIdle() && !isYtIndexing() && !isYtLoadInProgress()) {
    setYouTubeSubIndex(-1);
  }
  // Unconditionally clear any in-flight indexing session. stopYouTubeMode is
  // the teardown owner for indexing: every real mode exit (stop button, track
  // switch, load timeout, API-script failure) routes through here, and the
  // arming load re-arms its own session AFTER its transient stop
  // (clear-then-arm inside loadYouTubeVideo), so there is no session this
  // could legitimately spare. Placed after the sub-index preservation check
  // above so that check's isYtIndexing() term keeps its read-before-clear
  // semantics within this function.
  if (isYtIndexing()) {
    clearYtIndexingSession();
    // Hide the loader the cleared session showed; gated on an actual clear so
    // a plain track switch can't stomp the incoming flow's loader.
    showLoader(false);
  }
  setPendingAutoSyncOnReady(false); // Clear pending URL-input sync if any

  // Only leave YouTube mode when we're actually
  // leaving — avoids spurious transitions from stopAllMedia→stopYouTubeMode
  // inside loadYouTubeVideo which would kill the guest's YouTube player
  // right after YOUTUBE_PLAY.
  //
  // opts.silent: caller is about to claim a non-idle playback mode immediately
  // (e.g. stopAllMedia({silent:true}) inside YT→Local track switch — the
  // host's _internalPlay claims file playback right after). Skipping the
  // IDLE bounce here keeps body.mode-youtube → body.mode-audio in lockstep
  // with the audio takeover and prevents the brief blank-mode UI flash.
  if (wasInYouTube && !opts?.silent) {
    setPlaybackIdle();
  }

  clearManagedTimer('youtubeUILoop');
  clearManagedTimer('youtubeSyncLoop');
  clearManagedTimer('yt-first-track-fisher');
  clearManagedTimer('yt-playlist-snapshot');
  // Teardown immediately parks or destroys this exact player below. Transfer
  // its hard-mute state instead of scheduling a detached audio restore that
  // could unmute the offscreen occurrence after parking.
  cancelYtAutoSync(true); // Clear pending auto-sync timer + loading state

  // Clear the guest-side yt-clock-action timer (scheduled by
  // handleYouTubeState for delayed play/pause). Without this, the timer
  // fires after the player is destroyed and calls playVideo/pauseVideo
  // on a null player, producing console errors and orphaned toasts.
  clearManagedTimer('yt-clock-action');
  clearManagedTimer('yt-seek-play');
  clearManagedTimer('yt-guest-ended-fallback');

  clearManagedTimer('yt-load-timeout');
  clearYouTubeCallbackSelection();
  clearManagedTimer('yt-refresh-display');
  clearManagedTimer('yt-prime-bounce-timeout');
  setYtPriming(false);
  setYtPrimeBouncePending(false);
  setYtAutoplayIntent(false);
  // Scope disposal at the top owns the namespaced indexing poll. Clear the
  // page-global scrape timers separately.
  clearManagedTimer('yt-scrape-poll');
  clearManagedTimer('yt-scrape-safety');
  clearSnapshotRetries();

  // Full reset of guest-side sync module state (rendezvous flag, host
  // snapshot, drift-correction cooldown, ad detection, rendezvous timers).
  // Without this, a mid-rendezvous mode exit would leak timers, leave
  // rendezvousInProgress=true (blocking next rendezvous), leave
  // autoSyncUntil pinned to a future timestamp (blocking drift correction),
  // and leave lastHostSnapshot pointing to stale host-clock data.
  // Static import is safe: sync.ts does not import from player.ts.
  resetYouTubeSyncState();

  const player = getYouTubePlayer();
  // Preserve a proven iOS gesture only after moving the exact iframe away
  // from room media. Merely pausing before the UI hides it is racy with a
  // pending native playlist transition; parking replaces the resident media
  // with MUSIXQUARE's owned silent occurrence. Destruction is the fallback
  // only when that policy-safe cue cannot be established.
  const explicitStop = _explicitYouTubeStopPending;
  _explicitYouTubeStopPending = false;
  let residentVideoId = '';
  try {
    residentVideoId = player?.getVideoData?.()?.video_id || '';
  } catch {
    /* unreadable players fall back to the explicit/mode ownership signals */
  }
  const ownerItem = ownerQueueItemId ? getQueueItemById(ownerQueueItemId) : null;
  // Two callers intentionally write IDLE before stop-mode: explicit Stop and
  // the guest ENDED fallback. Recover that just-lost ownership from the
  // selected YouTube occurrence plus the resident non-prime video. A new load
  // starting from file/idle has the silent prime resident and is therefore not
  // mistaken for terminal media.
  const inactiveRoomOccurrence =
    !wasInYouTube &&
    ownerItem?.type === 'youtube' &&
    !!residentVideoId &&
    residentVideoId !== YOUTUBE_PRIME_VIDEO_ID;
  const shouldQuiesceRoomOccurrence = wasInYouTube || explicitStop || inactiveRoomOccurrence;
  let shouldCreateFreshPrime = false;
  let retainPlayer = !!player && (IS_IOS || isYtPrimed());
  if (player) {
    if (retainPlayer && shouldQuiesceRoomOccurrence) {
      log.debug('[YouTube] Parking retained player on the silent prime video...');
      retainPlayer = parkRetainedYouTubePlayer(player);
      shouldCreateFreshPrime = !retainPlayer && IS_IOS;
    } else if (retainPlayer) {
      // A pre-existing silent/parked iframe can pass through stop-all-media
      // while a new YouTube load is taking ownership from file/idle mode.
      // Keep its parking handoff identity intact, but still converge any
      // stray native state before loadVideoById/cueVideoById replaces it.
      try {
        player.pauseVideo?.();
      } catch (error) {
        log.debug('[YouTube] Failed to pause inactive retained player:', error);
      }
    }

    if (!retainPlayer) {
      forgetRetainedYouTubePlayer(player);
      log.debug('[YouTube] Muting and destroying player instance...');
      // Every command is independently best-effort. A broken mute method must
      // never prevent the definitive destroy fallback from removing the
      // hidden iframe's audio owner.
      for (const command of [
        () => player.mute?.(),
        () => player.pauseVideo?.(),
        () => player.stopVideo?.(),
        () => player.destroy?.(),
      ]) {
        try {
          command();
        } catch (e: unknown) {
          log.debug('[YouTube] Cleanup error (non-critical):', (e as Error).message);
        }
      }
      setYouTubePlayer(null);
      setYtPrimed(false);
      setYtPrimeReady(false);
    }
  }

  const container = document.getElementById('youtube-player-container');
  if (container && !retainPlayer) container.replaceChildren();

  if (shouldCreateFreshPrime) precreateYouTubePlayer();

  // A non-iOS teardown destroys the runtime that the latest capability
  // described. Publish the downgrade immediately so the next transition's
  // bounded wait starts from an accurate readiness snapshot.
  advertiseYouTubeZeroStartCapability();

  // Remove iOS sync overlay if present (prevents orphaned overlay on mode exit)
  const iosOverlay = document.getElementById('youtube-ios-sync-overlay');
  if (iosOverlay) iosOverlay.remove();

  // Notify guests to stop YouTube (Host only) — only when actually leaving YouTube mode
  if (wasInYouTube) {
    const hostConn = getState('network.hostConn');
    if (!hostConn && ownerQueueItemId) {
      broadcast({ type: MSG.YOUTUBE_STOP, queueItemId: ownerQueueItemId });
    }
  }

  log.debug('[YouTube] Mode stopped');
}

// ─── Sub-Video Navigation Helper ───────────────────────────────────

/**
 * Single-video navigation using the host-snapshotted subItemsMap.
 * The resolved occurrence is handed back to playlist.ts so manual navigation
 * uses the same retained-player handoff as row selection and natural advance.
 * Calling loadVideoById here bypasses that handoff and lets stale iframe
 * callbacks alternate between a playable video and a black frame.
 *
 * Legacy partial caches are repaired from the complete server manifest before
 * deciding whether Next leaves the current playlist.
 */
function navigateSubVideo(
  direction: 1 | -1,
  callback: (success: boolean) => void,
  options: NextTrackOptions = {},
): void {
  if (isStandardHostManualOffsetTransactionPending()) {
    callback(false);
    return;
  }
  try {
    const currentTrack = getQueueItemById(getCurrentQueueItemId());
    const pid = currentTrack?.playlistId as string;
    if (!currentTrack || !pid) {
      callback(false);
      return;
    }

    const subData = getPlaylistSubItems(currentTrack);
    if (
      getRoomContext().kind === 'standard' &&
      !getState('network.hostConn') &&
      subData?.manifestComplete !== true
    ) {
      // The outer queue tests this callback synchronously. Own the intent now,
      // then re-enter the whole navigation once complete so its true boundary
      // (including leaving this playlist) is evaluated exactly once.
      callback(true);
      void prepareStandardPlaylistSelection(currentTrack.queueItemId, () => {
        if (direction === 1) bus.emit('playlist:next-track', options);
        else bus.emit('playlist:prev-track');
      }).catch((error) => {
        log.warn('[YouTube] Playlist navigation failed:', error);
      });
      return;
    }

    const targetIdx = subData?.ids
      ? getAdjacentPlaylistVideoIndex(
          currentTrack.queueItemId,
          subData.ids.length,
          getState('youtube.currentSubIndex') ?? -1,
          direction,
        )
      : null;

    if (targetIdx !== null) {
      if (!subData?.ids[targetIdx]) {
        callback(false);
        return;
      }
      bus.emit('playlist:play-track', currentTrack.queueItemId, targetIdx, {
        ...options,
        continuesVideoOrder: true,
      });
      callback(true);
      return;
    }
  } catch (e) {
    log.debug(`[YouTube] navigate ${direction === 1 ? 'next' : 'prev'} error:`, e);
  }
  callback(false);
}

// ─── Init ──────────────────────────────────────────────────────────

/**
 * Restart sub-item population from the queue item's durable playlist identity.
 * Complete manifests are intentionally loaded into the iframe as one concrete
 * video (`playlistId=null`), so a physical load command is not a reliable
 * source of the playlist ID.
 */
function populateSubItemsForQueueItem(queueItemId: QueueItemId): void {
  const item = getQueueItemById(queueItemId);
  const playlistId = item?.playlistId;
  if (!playlistId) return;
  // This helper puts the titles still missing from this list first; it must not
  // ask the current iframe to invent an ID snapshot for a stale or
  // not-yet-indexed row.
  const entry = getPlaylistSubItems(item);
  if (entry?.ids.some((_, index) => !entry.titles?.[index])) {
    bus.emit('youtube:populate-sub-items', playlistId, queueItemId);
  }
}

type YouTubeFallbackAudioIntent = { muted: boolean; volume: number };

/**
 * A buffering iframe can still represent a playing room. A paused one also
 * buffers for a moment after a seek, so the room's own state decides. A pause
 * counts before the iframe reports it, unless a shared start only passes through it.
 */
function isYouTubeRoomPlaying(playerState: number): boolean {
  const player = getYouTubePlayer();
  if (player && isYouTubePauseUnreported(player) && !isYouTubeAutoSyncPendingOwned()) return false;
  return playerState === 1 || (playerState === 3 && isPlaybackPlayingYouTube());
}

function seekYouTubeFromApp(player: YouTubePlayerInstance, requestedSeconds: number): void {
  // The room takes a live's position from this device, so one that others may
  // not hold yet becomes the live's present here.
  const seconds = isYouTubeLive(player)
    ? limitYouTubeSeek(player, requestedSeconds)
    : requestedSeconds;
  const hostConn = getState('network.hostConn');
  if (!hostConn) {
    if (isStandardHostManualOffsetTransactionPending()) return;
    if (retargetPendingAutoSync(seconds)) {
      // Preview locally, then let readiness publish the selected video's
      // identity/target. Its preceding native state must neither turn a
      // paused restore into PLAY nor broadcast the old video to guests.
      player.seekTo(resolveCoordinatorLocalTarget(player, seconds).localTime, true);
      return;
    }
    const state = player.getPlayerState?.() ?? -1;
    // A live goes on while its room rests or plays an old part.
    const asksPresent = isYouTubeLivePresent(player, requestedSeconds);
    // A speaker-local hold can report PAUSED or ENDED while the room plays.
    // Both relative skip and absolute seek must replace that pending target.
    const midSync =
      isYouTubeStartSyncOwned() ||
      isStandardHostYouTubeLocalStartPending() ||
      isStandardHostYouTubeEndHoldActive() ||
      !!getManagedTimer('yt-auto-sync') ||
      isStandardHostManualOffsetTransactionPending();
    if (isYouTubeRoomPlaying(state) || midSync) {
      // A bare seek would leave the old Stage-2 PLAY rendezvous armed.
      // Rescheduling clears it before setting up the new rendezvous.
      // An iframe that has not heard of the present yet lands early, at the
      // last part it knows, and the room goes on to it as soon as it has.
      const landsEarly = asksPresent && isYouTubeLivePresentUnheard(player);
      scheduleYtAutoSync(seconds);
      if (landsEarly) setUnresolvedFreshYouTubeStart(player);
    } else {
      // The next PLAY looks for the present again.
      setUnresolvedFreshYouTubeStart(asksPresent ? player : null);
      const resolvedTarget = resolveCoordinatorLocalTarget(player, seconds);
      markYtStateBroadcast();
      const queueItemId = getCurrentQueueItemId();
      if (queueItemId) {
        broadcast({
          type: MSG.YOUTUBE_STATE,
          queueItemId,
          state: 2,
          time: resolvedTarget.canonicalTime,
          subIndex: getState('youtube.currentSubIndex') ?? -1,
          videoId: player.getVideoData?.()?.video_id || '',
          hostClock: getHostNow(),
        });
      }
      player.seekTo(resolvedTarget.localTime, true);
      markYtStateBroadcast();
    }
  } else {
    player.seekTo(seconds, true);
  }
}

export function initYouTube(): void {
  // Retire the preceding integration before replacing its closure-owned
  // timers/cleanup; its pending release must not survive reinitialization.
  invalidateYouTubeZeroStartPendingIntegration();
  configureYouTubeHandlerRuntimeHooks({
    applyToPendingYouTubeStart,
    cancelYtAutoSync,
    isStandardHostRoomPlaying,
    scheduleYtAutoSync,
    sendRoomPlaybackTo: (conn, needsVideo) => {
      if (needsVideo) bootstrapYouTubePeer(conn);
      else sendRunningYouTubeStateTo(conn);
    },
    tryBeginYouTubeZeroStart,
  });

  interface ProPlaylistResolutionAttempt {
    readonly session: ProRoomMediaHookSession;
    readonly roomId: string;
    readonly roomEpoch: number;
    readonly playlistId: string;
    readonly loaderId: string;
    readonly abort: AbortController;
  }
  const resolvingProPlaylists = new Map<
    ProRoomMediaHookSession,
    Map<string, ProPlaylistResolutionAttempt>
  >();
  let zeroStartAppliedGuestOffset = 0;
  // A very short video: this start leaves the setting out, from its first
  // neutralized target to its release. The setting itself stays.
  let zeroStartHostOffsetNeutralized = false;
  const getZeroStartRequestedOffset = (): number =>
    zeroStartHostOffsetNeutralized ? 0 : getState('sync.youtubeLocalOffset') || 0;
  let zeroStartAuthoritySignature = '';
  let zeroStartHostConnection = getState('network.hostConn');
  // The guest's local recovery (zero-start-recovery.ts, registry RO-33): its
  // waits are this module's managed timer, and its claim this module's flags.
  const guestRecovery = new GuestZeroStartRecovery(
    (callback, delayMs) => setManagedTimer('yt-zero-start-external-fallback', callback, delayMs),
    () => clearManagedTimer('yt-zero-start-external-fallback'),
    setZeroStartExternalFallbackOwnership,
    setZeroStartExternalFallbackPlayerState,
    () => zeroStartExternalFallbackHasPlayerState,
  );

  let pendingTransferredPrepareAudioIntent: { muted: boolean; volume: number } | null = null;
  let zeroStartFallbackAudioIntent: YouTubeFallbackAudioIntent | null = null;
  const captureFallbackAudioIntent = (
    target: Pick<HostRecoveryTarget, 'desiredMuted' | 'desiredVolume'>,
  ): YouTubeFallbackAudioIntent => {
    const appAudio = readYouTubeAppAudio();
    // Each fallback keeps its own object. Slider updates follow the current
    // owner without turning the temporary hard mute into the user's intent.
    return (zeroStartFallbackAudioIntent = {
      muted: target.desiredMuted ?? appAudio.muted,
      volume: target.desiredVolume ?? appAudio.volume,
    });
  };
  let pendingReplacementFallback: (HostRecoveryTarget & { peerId: string; token: number }) | null =
    null;
  // The replacement fallback's own token: never the host recovery's, which
  // the stage keeps, nor the guest recovery's.
  let replacementFallbackToken = 0;

  const isCurrentZeroStartLegacyTarget = (target: HostRecoveryTarget): boolean => {
    if (getYouTubeZeroStartRole() !== 'host') return false;
    if (!isPlaybackModeYouTube()) return false;
    if (getCurrentQueueItemId() !== target.queueItemId) return false;
    if (
      target.subIndex !== null &&
      (getState('youtube.currentSubIndex') ?? null) !== target.subIndex
    ) {
      return false;
    }
    return true;
  };

  // The host's legacy recovery (zero-start-recovery.ts): its waits are this
  // module's managed timer, its claim the recovery's active flag, and its
  // hand-off the legacy two-stage rendezvous, which retires it first.
  const hostRecovery = new HostZeroStartRecovery(
    (callback, delayMs) => setManagedTimer('yt-zero-start-host-fallback', callback, delayMs),
    () => clearManagedTimer('yt-zero-start-host-fallback'),
    setZeroStartExternalFallbackOwnership,
    isCurrentZeroStartLegacyTarget,
    getZeroStartPlayer,
    captureFallbackAudioIntent,
    (target) =>
      scheduleYtAutoSync(0, {
        videoId: target.videoId,
        subIndex: target.subIndex ?? undefined,
        skipSeek: true,
        freshStart: true,
        rendezvousDelayMs: TRACK_TRANSITION_RENDEZVOUS_MS,
      }),
  );

  const clearPendingReplacementFallback = (): void => {
    replacementFallbackToken += 1;
    pendingReplacementFallback = null;
    clearManagedTimer('yt-zero-start-replacement-fallback');
  };

  invalidateYouTubeZeroStartPendingIntegration = (transferPlayerState = false) => {
    guestRecovery.clear(transferPlayerState);
    clearPendingReplacementFallback();
    // A host-side prepare failure may be polling for a rebuilt iframe before
    // it hands the transition to the legacy rendezvous. Any newer user action
    // owns that same player, so it must revoke the retry as well as the guest
    // and replacement fallbacks above.
    hostRecovery.cancel();
  };

  const runPendingReplacementFallback = (
    pending: NonNullable<typeof pendingReplacementFallback>,
  ): void => {
    if (pendingReplacementFallback !== pending || pending.token !== replacementFallbackToken) {
      return;
    }
    pendingReplacementFallback = null;
    clearManagedTimer('yt-zero-start-replacement-fallback');
    hostRecovery.start(pending, 'peer-connection-replaced');
  };

  const resolveZeroStartDelay = (canonicalPositionSec: number): number => {
    const player = getYouTubePlayer();
    const duration = player ? getYouTubeDuration(player) : 0;
    const target = resolveYouTubePlaybackStartTarget(
      canonicalPositionSec,
      getZeroStartRequestedOffset(),
      duration,
    );
    if (
      shouldNeutralizeStandardHostYouTubeOffsetAtEnd(
        target.localTime,
        target.canonicalTime + target.localStartDelayMs / 1000,
        duration,
        target.effectiveOffset,
      )
    ) {
      zeroStartHostOffsetNeutralized = true;
      return 0;
    }
    return target.localStartDelayMs;
  };

  const resolveZeroStartLocalTarget = (
    canonicalPositionSec: number,
    context: YouTubeZeroStartTargetContext,
  ): number => {
    const player = getYouTubePlayer();
    const duration = player ? getYouTubeDuration(player) : 0;
    if (context.role === 'host' && isCanonicalYouTubeManualOffsetEndpoint()) {
      const requestedTarget = resolveProCoordinatorYouTubeTarget(
        canonicalPositionSec,
        getZeroStartRequestedOffset(),
        duration,
      );
      const shouldNeutralize = shouldNeutralizeStandardHostYouTubeOffsetAtEnd(
        requestedTarget.localTime,
        requestedTarget.canonicalTime,
        duration,
        requestedTarget.effectiveOffset,
      );
      const target = shouldNeutralize
        ? resolveProCoordinatorYouTubeTarget(canonicalPositionSec, 0, duration)
        : requestedTarget;
      if (shouldNeutralize) zeroStartHostOffsetNeutralized = true;
      setState('sync.youtubeCoordinatorAppliedOffset', target.effectiveOffset);
      return target.localTime;
    }
    if (context.role === 'guest') {
      const requestedOffset = getState('sync.youtubeLocalOffset') || 0;
      const localTarget = clampZeroStartTarget(canonicalPositionSec + requestedOffset, duration);
      zeroStartAppliedGuestOffset = localTarget - canonicalPositionSec;
      return localTarget;
    }
    return clampZeroStartTarget(canonicalPositionSec, duration);
  };

  setYouTubeScheduledStartTimelineReader(getYouTubeZeroStartPendingCanonicalPosition);
  initYouTubeZeroStart({
    getRole: getYouTubeZeroStartRole,
    getLocalPeerId: () => getState('network.myId') || 'local',
    getHostPeerId: () => getState('network.hostConn')?.peer ?? null,
    getLiveGuestPeerIds: getLiveYouTubeGuestPeerIds,
    getPlayer: getZeroStartPlayer,
    isPlayerReady: isYtPlayerReady,
    isAudioUnlocked: () => !IS_IOS || isYtPrimed(),
    isClockCalibrated,
    getHostNow,
    getClockOffsetMs: getClockOffset,
    getLocalPlatform: getYouTubeZeroStartPlatform,
    getDesiredAudioState: readYouTubeAppAudio,
    sendToPeer: sendYouTubeZeroStartToPeer,
    sendToHost: sendYouTubeZeroStartToHost,
    resolveLocalTargetSec: resolveZeroStartLocalTarget,
    getLocalStartDelayMs: resolveZeroStartDelay,
    toCanonicalPositionSec: (localPositionSec, context) => {
      const player = getYouTubePlayer();
      const duration = player ? getYouTubeDuration(player) : 0;
      if (context.role === 'host' && isCanonicalYouTubeManualOffsetEndpoint()) {
        return toCanonicalYouTubeTime(localPositionSec, duration);
      }
      if (context.role === 'guest') {
        return clampZeroStartTarget(localPositionSec - zeroStartAppliedGuestOffset, duration);
      }
      return clampZeroStartTarget(localPositionSec, duration);
    },
    onPrepareSelection: (selection) => {
      // Repeat-one reuses the queue item, video and iframe. An accepted PREPARE
      // still starts a new timeline, so retire the outgoing rendezvous and its
      // snapshot before the controller can reposition that same player.
      invalidateGuestYouTubeTimeline();
      retireYouTubeAutoSync();
      clearStandardHostYouTubeEndHold();
      recordStandardHostYouTubeAutomaticOffset(0);
      const queueItemId = selection.queueItemId;
      const videoId = selection.videoId;
      const subIndex = selection.subIndex;
      const transferredFallback = guestRecovery.clear(true);
      pendingTransferredPrepareAudioIntent = transferredFallback ? readYouTubeAppAudio() : null;
      clearPendingReplacementFallback();
      hostRecovery.cancel();
      zeroStartAppliedGuestOffset = 0;
      zeroStartHostOffsetNeutralized = false;
      clearManagedTimer('yt-clock-action');
      clearManagedTimer('yt-seek-play');
      setLocalYouTubePaused(false);
      setYtAutoplayIntent(true);

      const residentPlayer = getZeroStartPlayer();
      let residentVideoData: ReturnType<NonNullable<YouTubePlayerInstance['getVideoData']>> | null =
        null;
      let isSameResidentVideo = false;
      let livePresent: number | undefined;
      try {
        residentVideoData = getYouTubePlayer()?.getVideoData?.() ?? null;
        isSameResidentVideo = Boolean(
          residentPlayer && (residentVideoData?.video_id ?? '') === videoId,
        );
        if (residentPlayer && isYouTubeLive(residentPlayer, videoId)) {
          livePresent = readYouTubeLiveTimeline(residentPlayer)?.head;
        }
      } catch {
        /* a not-yet-ready iframe is handled by the replacement path below */
      }
      // The live already here starts at its present, where its bar waits for it.
      bus.emit('ui:seek-reset', livePresent);

      const item = getQueueItemById(queueItemId as QueueItemId);
      if (item?.type === 'youtube') {
        selectQueueItemById(item.queueItemId);
        const currentTrackMeta = getState('player.currentTrackMeta');
        const selectionTrackMeta = getPlaybackSelectionTrackMeta(item);
        const nextTrackMeta = isSameResidentVideo
          ? {
              ...selectionTrackMeta,
              title:
                residentVideoData?.title?.trim() ||
                currentTrackMeta?.title ||
                selectionTrackMeta.title,
              ...(residentVideoData?.author?.trim() || currentTrackMeta?.artist
                ? { artist: residentVideoData?.author?.trim() || currentTrackMeta?.artist }
                : {}),
            }
          : selectionTrackMeta;
        if (
          currentTrackMeta?.queueItemId !== nextTrackMeta.queueItemId ||
          currentTrackMeta?.title !== nextTrackMeta.title ||
          currentTrackMeta?.artist !== nextTrackMeta.artist
        ) {
          setPlaybackTrackMeta(nextTrackMeta);
        }
        if (subIndex !== null) {
          setYouTubeSubIndex(subIndex);
          const title = item.playlistId ? getPlaylistSubItems(item)?.titles?.[subIndex] : undefined;
          if (title) updatePlaybackTrackTitle(title, item);
        }
      }

      // A legacy PREPARE may be the only descriptor for a newer sub-video.
      // Preserve an exact pending target, or supersede it through the loader.
      const replacementPlayer = getYouTubePlayer();
      if (getYouTubeZeroStartRole() === 'guest' && replacementPlayer) {
        const replacementRequest = {
          videoId,
          subIndex: subIndex ?? 0,
          autoplay: true,
          queueItemId: queueItemId as QueueItemId,
          sessionId: getCurrentSessionId(),
        };
        if (!prepareYouTubeZeroStartSelection(replacementPlayer, replacementRequest)) return false;
      }

      // A zero-start run is a timeline boundary, not necessarily a media
      // replacement. Keep an exact resident video attached to the persistent
      // iframe and let the controller warm/reposition it under hard mute. Each
      // participant decides independently because a late/cold guest may still
      // need the established load path while the host reuses its buffer.
      try {
        if (
          residentPlayer &&
          isYtPlayerReady() &&
          !isYtLoadInProgress() &&
          (residentPlayer.getVideoData().video_id ?? '') === videoId
        ) {
          return 'resident-reposition' as const;
        }
      } catch {
        // A transient iframe replacement falls through to the safe load path.
      }
      return 'replace-media' as const;
    },
    onBusyChange: (busy) => {
      if (busy && pendingTransferredPrepareAudioIntent) {
        updateYouTubeZeroStartDesiredAudioState(pendingTransferredPrepareAudioIntent);
        pendingTransferredPrepareAudioIntent = null;
      }
      bus.emit('youtube:sync-loading', busy, 'zero-start');
    },
    // Busy closes at the real PLAYING release, while protocol identity remains
    // active through timeline calibration. Publish every phase boundary so UI
    // consumers can independently project iframe ownership (inFlight) and
    // room-wide rendezvous safety (protocolActive), including the final idle
    // transition where mode/activity may otherwise remain unchanged.
    onPhaseChange: () => {
      bus.emit('youtube:zero-start-readiness-changed');
    },
    onPlaybackStarted: (event) => {
      if (getYouTubeZeroStartRole() === 'host') {
        // A Standard room follows its host's speaker, as after a seek. Remove
        // only the advance this release applied on purpose (manual offset and
        // output lead). Media startup lateness stays in the published room
        // position; measuring it into this offset would publish a timeline the
        // host never plays, and every guest Sync would re-align away from it.
        const scheduledAdvance = (getYouTubeZeroStartSnapshot()?.releaseLeadMs ?? 0) / 1000;
        const appliedOffset =
          (getState('sync.youtubeCoordinatorAppliedOffset') || 0) + scheduledAdvance;
        setState('sync.youtubeCoordinatorAppliedOffset', appliedOffset);
        recordStandardHostYouTubeAutomaticOffset(appliedOffset - getZeroStartRequestedOffset());
      }
      log.debug('[YouTube ZeroStart] Playback released', {
        role: getYouTubeZeroStartRole(),
        platform: getYouTubeZeroStartPlatform(),
        releaseLeadMs: getYouTubeZeroStartSnapshot()?.releaseLeadMs,
        ...event,
      });
      setLocalYouTubePaused(false);
    },
    // The run asked for a live only while it prepared; the iframe can name one
    // later. A room paused meanwhile keeps the mark for its next Play.
    onHostStartSettled: (videoId) => {
      const player = getYouTubePlayer();
      if (!player || getRoomContext().kind !== 'standard' || !isStandardHostRoomPlaying()) return;
      moveLateNamedLive(player, captureYouTubeAutoSyncFence(player), {
        videoId,
        subIndex: getState('youtube.currentSubIndex') ?? undefined,
      });
    },
    onFallbackRequired: (event) => {
      if (getYouTubeZeroStartRole() !== 'guest') return;
      guestRecovery.clear();
      // Recovery keeps this device's fixed baseline even when there is no time left
      // for an early call; startup learning is deliberately not carried over.
      const audibleLeadMs = getYouTubeZeroStartSnapshot()?.audibleBaseLeadMs ?? 0;
      const hostConn = getState('network.hostConn');
      const youtubeSessionId = getCurrentSessionId();
      const context: YouTubeZeroStartTargetContext = {
        role: 'guest',
        queueItemId: event.queueItemId,
        videoId: event.videoId,
        subIndex: getState('youtube.currentSubIndex') ?? null,
      };
      // The recovery's fence, asked at each attempt: this guest's role, host
      // connection, YouTube session, queue item and run.
      const isCurrent = (): boolean => {
        const snapshot = getYouTubeZeroStartSnapshot();
        return (
          getYouTubeZeroStartRole() === 'guest' &&
          getState('network.hostConn') === hostConn &&
          !!hostConn?.open &&
          getCurrentSessionId() === youtubeSessionId &&
          getCurrentQueueItemId() === event.queueItemId &&
          snapshot?.runId === event.runId &&
          snapshot.videoId === event.videoId
        );
      };
      guestRecovery.start(
        event,
        isCurrent,
        audibleLeadMs,
        captureFallbackAudioIntent,
        getZeroStartPlayer,
        (canonicalPositionSec) => resolveZeroStartLocalTarget(canonicalPositionSec, context),
        resolveZeroStartDelay,
      );
    },
    onHostFallbackRequired: ({
      queueItemId,
      videoId,
      mediaAction,
      subIndex,
      reason,
      desiredMuted,
      desiredVolume,
      targetLoadIssued,
      handedOffPlayer,
    }) => {
      hostRecovery.start(
        {
          queueItemId: queueItemId as QueueItemId,
          videoId,
          mediaAction,
          subIndex,
          desiredMuted,
          desiredVolume,
          targetLoadIssued,
          handedOffPlayer,
        },
        reason,
      );
    },
    onLearnedTimelineLeadMs: (update) => {
      log.debug('[YouTube ZeroStart] Learned platform lead', update);
    },
    onError: (reason, error) => {
      log.warn(`[YouTube ZeroStart] ${reason}`, error);
    },
    onDebug: (message, detail) => {
      log.debug(`[YouTube ZeroStart] ${message}`, detail);
    },
  });

  const getZeroStartAuthoritySignature = (): string => {
    const room = getRoomContext();
    return [
      room.kind,
      room.roomId ?? '',
      room.role,
      room.coordinatorId ?? '',
      room.epoch,
      getState('network.appRole') ?? '',
      getState('network.hostConn')?.peer ?? '',
    ].join('|');
  };

  const reconcileZeroStartAuthority = (): void => {
    const nextSignature = getZeroStartAuthoritySignature();
    const nextHostConnection = getState('network.hostConn');
    if (
      zeroStartAuthoritySignature &&
      (nextSignature !== zeroStartAuthoritySignature ||
        nextHostConnection !== zeroStartHostConnection)
    ) {
      guestRecovery.clear();
      clearPendingReplacementFallback();
      resetYouTubeZeroStart();
    }
    zeroStartAuthoritySignature = nextSignature;
    zeroStartHostConnection = nextHostConnection;
    // A raw hostConn transition precedes the standard-room queue-authority
    // handshake. Advertising here can overtake JOIN_BOOTSTRAP_HELLO and must
    // not define application readiness. network:peer-connected below sends the
    // capability once the exact connection has crossed that boundary.
  };

  const advertiseZeroStartRuntimeReadiness = (): void => {
    const hostConnection = getState('network.hostConn');
    if (getYouTubeZeroStartRole() !== 'guest' || !hostConnection?.open) return;
    advertiseYouTubeZeroStartCapability();
  };
  zeroStartAuthoritySignature = getZeroStartAuthoritySignature();

  function requestStandardOperatorYouTubeAdd(sourceUrl: string, title: string): boolean {
    const hostConn = getState('network.hostConn');
    if (!hostConn || getRoomContext().kind !== 'standard') return false;
    // A standard guest must never fall through to the local commit path, even
    // if its operator capability is revoked between opening and submitting.
    if (!hasRoomCapability('media.add')) {
      showRoomCapabilityRequired('media.add');
      return true;
    }
    if (sourceUrl.length > 2048) {
      showToast(t('youtube.invalid_link'));
      return true;
    }
    const normalizedTitle = (title.trim() || sourceUrl).slice(0, 512);
    const requestId = createQueueItemId();
    sendStandardQueueMutationRequest(
      {
        type: MSG.REQUEST_PLAYLIST_ADD_YOUTUBE,
        requestId,
        baseRevision: getState('playlist.revision'),
        sourceUrl,
        title: normalizedTitle,
      },
      {
        onApplied: (code) => {
          const refused = code === 'playlist-refused';
          showToast(
            t(refused ? 'youtube.playlist_refused_video_added' : 'youtube.added_to_playlist'),
            { afterWindow: () => true },
          );
        },
      },
    );
    // The host reads a whole list before it answers. Its one video is added
    // at once and needs no waiting sign.
    if (
      getAddablePlaylistId(extractYouTubeVideoId(sourceUrl), extractYouTubePlaylistId(sourceUrl))
    ) {
      const loaderId = `youtube-operator-playlist:${requestId}`;
      showLoader(true, () => t('youtube.fetching_info'), loaderId);
      onStandardQueueMutationEnd(requestId, () => showLoader(false, undefined, loaderId));
    }
    return true;
  }

  function isLiveStandardOperatorConnection(conn: DataConnection, roomCode: string): boolean {
    return (
      getRoomContext().kind === 'standard' &&
      getState('network.appRole') === 'host' &&
      !getState('network.hostConn') &&
      getState('network.sessionCode') === roomCode &&
      conn.open === true &&
      getState('network.activeHostConnByPeerId').get(conn.peer) === conn &&
      verifyPeerCapability(conn, 'media.add')
    );
  }

  function sendStandardQueueRequestFailure(
    conn: DataConnection,
    roomCode: string,
    requestId: string,
    code: StandardQueueMutationResultCode,
  ): void {
    if (!isLiveStandardOperatorConnection(conn, roomCode)) return;
    safeSend(conn, {
      type: MSG.PLAYLIST_UPDATE,
      ...createPlaylistSnapshot(),
      refresh: true,
    });
    settleStandardQueueMutationRequest(conn, requestId, {
      outcome: 'rejected',
      code,
    });
  }

  type StandardOperatorYouTubeRequest = {
    requestId: string;
    baseRevision: number;
    sourceUrl: string;
    title: string;
  };

  type PreparedStandardOperatorYouTubeAdd =
    | {
        ok: true;
        videoId: string;
        playlistId: string | null;
        title: string;
        videoIds?: string[];
        titles?: readonly string[];
        playlistRefused?: true;
      }
    | {
        ok: false;
        code: 'invalid-source' | 'resolution-failed' | 'playlist-refused' | 'playlist-too-long';
      }
    | {
        ok: false;
        code: 'cancelled';
      };

  type StandardOperatorYouTubeConnectionScope = {
    conn: DataConnection;
    scope: SessionScope;
  };

  let standardOperatorYouTubeMutationScope: SessionScope | null = null;
  let standardOperatorYouTubeMutationLane: OrderedCommitLane | null = null;
  let standardOperatorYouTubeMutationRoomCode: string | null = null;
  const standardOperatorYouTubeConnectionScopes = new Map<
    string,
    StandardOperatorYouTubeConnectionScope
  >();

  function disposeStandardOperatorYouTubeMutationLane(): void {
    standardOperatorYouTubeMutationScope?.dispose();
    standardOperatorYouTubeMutationScope = null;
    standardOperatorYouTubeMutationLane = null;
    standardOperatorYouTubeMutationRoomCode = null;
    standardOperatorYouTubeConnectionScopes.clear();
  }

  function getStandardOperatorYouTubeMutationLane(roomCode: string): OrderedCommitLane {
    if (
      standardOperatorYouTubeMutationRoomCode !== roomCode ||
      !standardOperatorYouTubeMutationScope ||
      standardOperatorYouTubeMutationScope.aborted ||
      !standardOperatorYouTubeMutationLane
    ) {
      standardOperatorYouTubeMutationScope = SessionScope.replace(
        standardOperatorYouTubeMutationScope,
      );
      standardOperatorYouTubeMutationLane = new OrderedCommitLane(
        standardOperatorYouTubeMutationScope,
      );
      standardOperatorYouTubeMutationRoomCode = roomCode;
      standardOperatorYouTubeConnectionScopes.clear();
    }
    return standardOperatorYouTubeMutationLane;
  }

  function getStandardOperatorYouTubeConnectionScope(conn: DataConnection): SessionScope {
    const current = standardOperatorYouTubeConnectionScopes.get(conn.peer);
    if (current?.conn === conn && !current.scope.aborted) return current.scope;

    current?.scope.dispose();
    const scope = standardOperatorYouTubeMutationScope!.child();
    standardOperatorYouTubeConnectionScopes.set(conn.peer, { conn, scope });
    return scope;
  }

  function disposeStandardOperatorYouTubeConnectionScope(peerId: string): void {
    const current = standardOperatorYouTubeConnectionScopes.get(peerId);
    if (!current) return;
    current.scope.dispose();
    standardOperatorYouTubeConnectionScopes.delete(peerId);
  }

  function prepareStandardOperatorYouTubeAdd(
    data: StandardOperatorYouTubeRequest,
    signal: AbortSignal,
  ): Promise<PreparedStandardOperatorYouTubeAdd> {
    const videoId = extractYouTubeVideoId(data.sourceUrl);
    const playlistId = getAddablePlaylistId(videoId, extractYouTubePlaylistId(data.sourceUrl));
    if (!videoId && !playlistId) {
      log.warn('[YouTube] Rejected operator queue request with a non-YouTube source');
      return Promise.resolve({ ok: false, code: 'invalid-source' });
    }

    if (playlistId) {
      return resolveCompleteStandardPlaylist(playlistId, signal)
        .then((entry) => ({
          ok: true as const,
          videoId: videoId && entry.videoIds.includes(videoId) ? videoId : entry.videoId,
          playlistId,
          title: data.title === data.sourceUrl ? entry.title : data.title,
          videoIds: [...entry.videoIds],
          ...(entry.titles ? { titles: entry.titles } : {}),
        }))
        .catch(async (error): Promise<PreparedStandardOperatorYouTubeAdd> => {
          if (signal.aborted) return { ok: false, code: 'cancelled' };
          log.warn('[YouTube] Standard operator playlist resolution failed:', error);
          if (!(error instanceof YouTubePlaylistRefusedError)) {
            return { ok: false, code: 'resolution-failed' };
          }
          if (videoId) {
            // The title that came with the request can name the list.
            const videoTitle = await fetchOEmbedTitle(getYouTubeSourceUrl(videoId, null));
            if (signal.aborted) return { ok: false, code: 'cancelled' };
            return {
              ok: true,
              videoId,
              playlistId: null,
              title: videoTitle ?? data.title,
              playlistRefused: true,
            };
          }
          return {
            ok: false,
            code:
              error instanceof YouTubePlaylistTooLongError
                ? 'playlist-too-long'
                : 'playlist-refused',
          };
        });
    }

    return Promise.resolve({
      ok: true,
      videoId: videoId!,
      playlistId,
      title: data.title,
    });
  }

  function applyStandardOperatorYouTubeAdd(
    data: StandardOperatorYouTubeRequest,
    conn: DataConnection,
    roomCode: string,
    targetSlot: number,
    resolved: PreparedStandardOperatorYouTubeAdd,
  ): void {
    if (!isLiveStandardOperatorConnection(conn, roomCode)) return;
    if (!resolved.ok) {
      if (resolved.code === 'cancelled') return;
      sendStandardQueueRequestFailure(conn, roomCode, data.requestId, resolved.code);
      return;
    }
    if (!canAppendToPlaylistSlot(targetSlot)) {
      sendStandardQueueRequestFailure(conn, roomCode, data.requestId, 'queue-full');
      return;
    }
    try {
      const actorName = queueActorNameForConnection(conn);
      if (!actorName) {
        sendStandardQueueRequestFailure(conn, roomCode, data.requestId, 'unauthorized');
        return;
      }
      if (resolved.playlistId && resolved.videoIds) {
        updateSubItemIds(resolved.playlistId, resolved.videoIds, {
          manifestComplete: true,
          titles: resolved.titles,
        });
      }
      _addYouTubeToPlaylist(
        resolved.videoId,
        resolved.playlistId,
        resolved.title,
        getYouTubeSourceUrl(resolved.videoId, resolved.playlistId),
        actorName,
        resolved.videoIds,
        undefined,
        // For a refused list, the title that came with the request can name the list.
        resolved.playlistRefused ? resolved.title : data.title,
        undefined,
        targetSlot,
      );
      if (!isLiveStandardOperatorConnection(conn, roomCode)) return;
      settleStandardQueueMutationRequest(conn, data.requestId, {
        outcome: 'applied',
        code: resolved.playlistRefused && 'playlist-refused',
      });
    } catch (error) {
      log.warn('[YouTube] Standard operator queue commit failed:', error);
      sendStandardQueueRequestFailure(conn, roomCode, data.requestId, 'internal-error');
    }
  }

  function enqueueStandardOperatorYouTubeAdd(
    data: StandardOperatorYouTubeRequest,
    conn: DataConnection,
    roomCode: string,
  ): void {
    // Resolve playlist metadata immediately and concurrently. Only the commit
    // is serialized, preserving request arrival order without multiplying the
    // resolver's bounded timeout by the number of queued requests. Cancelling
    // the room or exact-connection scope aborts cooperative resolution. A
    // non-cooperative resolver may finish later, but can no longer commit.
    const lane = getStandardOperatorYouTubeMutationLane(roomCode);
    const connectionScope = getStandardOperatorYouTubeConnectionScope(conn);
    const signal = connectionScope.signal;
    // The room can switch playlists while this request waits.
    const targetSlot = getActivePlaylistSlot();
    const recordOwnershipLoss = (): void => {
      recordStandardQueueMutationSettlement(conn, data.requestId, {
        outcome: 'rejected',
        code: 'unauthorized',
      });
    };
    if (signal.aborted) recordOwnershipLoss();
    else signal.addEventListener('abort', recordOwnershipLoss, { once: true });

    void lane
      .enqueue({
        prepare: () => prepareStandardOperatorYouTubeAdd(data, signal),
        commit: (resolved) => {
          if (connectionScope.aborted) return;
          applyStandardOperatorYouTubeAdd(data, conn, roomCode, targetSlot, resolved);
        },
      })
      .catch((error) => {
        log.warn('[YouTube] Standard operator mutation failed:', error);
        sendStandardQueueRequestFailure(conn, roomCode, data.requestId, 'internal-error');
      })
      .finally(() => {
        signal.removeEventListener('abort', recordOwnershipLoss);
        recordStandardQueueMutationSettlement(conn, data.requestId, {
          outcome: 'rejected',
          code:
            signal.aborted || !isLiveStandardOperatorConnection(conn, roomCode)
              ? 'unauthorized'
              : 'internal-error',
        });
      });
  }

  function handleRequestPlaylistAddYouTube(
    data: StandardOperatorYouTubeRequest,
    conn: DataConnection,
  ): void {
    const fingerprint = JSON.stringify([
      MSG.REQUEST_PLAYLIST_ADD_YOUTUBE,
      data.baseRevision,
      data.sourceUrl,
      data.title,
    ]);
    const outcome = acceptStandardQueueMutationRequest({
      conn,
      requestId: data.requestId,
      requestName: MSG.REQUEST_PLAYLIST_ADD_YOUTUBE,
      fingerprint,
    });
    if (outcome !== 'accepted') {
      if (outcome !== 'unauthorized') {
        safeSend(conn, {
          type: MSG.PLAYLIST_UPDATE,
          ...createPlaylistSnapshot(),
          refresh: true,
        });
      }
      return;
    }
    enqueueStandardOperatorYouTubeAdd(data, conn, getState('network.sessionCode'));
  }

  registerHandlers({
    [MSG.YOUTUBE_PLAY]: handleYouTubePlay,
    [MSG.REQUEST_YOUTUBE_PLAY]: handleRequestYouTubePlay,
    [MSG.REQUEST_YOUTUBE_PAUSE]: handleRequestYouTubePause,
    [MSG.REQUEST_YOUTUBE_TOGGLE]: handleRequestYouTubeToggle,
    [MSG.REQUEST_YOUTUBE_SUB_SEEK]: handleRequestYouTubeSubSeek,
    [MSG.REQUEST_YOUTUBE_PLAYLIST_INFO]: handleRequestYouTubePlaylistInfo,
    [MSG.REQUEST_PLAYLIST_ADD_YOUTUBE]: handleRequestPlaylistAddYouTube,
    [MSG.YOUTUBE_ZERO_START_CAPABILITY]: (data, conn) => {
      if (conn.peer) handleYouTubeZeroStartCapability(conn.peer, data);
    },
    [MSG.YOUTUBE_ZERO_START_PREPARE]: (data, conn) => {
      if (conn.peer) handleYouTubeZeroStartPrepare(conn.peer, data);
    },
    [MSG.YOUTUBE_ZERO_START_ARMED]: (data, conn) => {
      if (conn.peer) handleYouTubeZeroStartArmed(conn.peer, data);
    },
    [MSG.YOUTUBE_ZERO_START_COMMIT]: (data, conn) => {
      if (conn.peer) handleYouTubeZeroStartCommit(conn.peer, data);
    },
    [MSG.YOUTUBE_ZERO_START_ABORT]: (data, conn) => {
      if (conn.peer && handleYouTubeZeroStartAbort(conn.peer, data)) {
        guestRecovery.clear();
      }
    },
    [MSG.YOUTUBE_ZERO_START_TIMELINE]: (data, conn) => {
      if (conn.peer) handleYouTubeZeroStartTimeline(conn.peer, data);
    },
  });

  bus.on('state:room.context', () => {
    reconcileZeroStartAuthority();
    if (getRoomContext().kind !== 'standard') disposeStandardOperatorYouTubeMutationLane();
  });
  bus.on('state:network.appRole', (role) => {
    reconcileZeroStartAuthority();
    if (role !== 'host') disposeStandardOperatorYouTubeMutationLane();
  });
  bus.on('state:network.hostConn', reconcileZeroStartAuthority);
  bus.on('state:network.sessionCode', (roomCode) => {
    if (!roomCode) cancelSubTitleFetch();
    if (
      standardOperatorYouTubeMutationRoomCode !== null &&
      roomCode !== standardOperatorYouTubeMutationRoomCode
    ) {
      disposeStandardOperatorYouTubeMutationLane();
    }
  });
  bus.on('state:network.signalingHealth', () => {
    if (getState('network.signalingHealth').status === 'recovered') resetPersistedTitleAttempts();
  });
  bus.on('youtube:player-ready', advertiseZeroStartRuntimeReadiness);
  bus.on('youtube:zero-start-readiness-changed', advertiseZeroStartRuntimeReadiness);
  bus.on('sync:latency-update', advertiseZeroStartRuntimeReadiness);
  bus.on('network:peer-connection-replaced', (peerId) => {
    disposeStandardOperatorYouTubeConnectionScope(peerId);
    const snapshot = getYouTubeZeroStartSnapshot();
    const target =
      getYouTubeZeroStartRole() === 'host' &&
      snapshot?.inFlight &&
      snapshot.expectedGuestIds.includes(peerId) &&
      snapshot.queueItemId &&
      snapshot.videoId
        ? {
            queueItemId: snapshot.queueItemId as QueueItemId,
            videoId: snapshot.videoId,
            subIndex: getState('youtube.currentSubIndex') ?? null,
            peerId,
            token: ++replacementFallbackToken,
          }
        : null;
    handleYouTubeZeroStartPeerConnectionReplaced(peerId);
    if (target && getYouTubeZeroStartSnapshot()?.runId !== snapshot?.runId) {
      pendingReplacementFallback = target;
      setManagedTimer(
        'yt-zero-start-replacement-fallback',
        () => runPendingReplacementFallback(target),
        1_500,
      );
    }
  });
  bus.on('state:network.connectedPeers', () => {
    const roomCode = standardOperatorYouTubeMutationRoomCode;
    if (roomCode === null) return;
    for (const [peerId, current] of standardOperatorYouTubeConnectionScopes) {
      if (!isLiveStandardOperatorConnection(current.conn, roomCode)) {
        disposeStandardOperatorYouTubeConnectionScope(peerId);
      }
    }
  });
  bus.on('network:peer-disconnected', (peerId) => {
    disposeStandardOperatorYouTubeConnectionScope(peerId);
    handleYouTubeZeroStartPeerDisconnected(peerId);
    const hostConn = getState('network.hostConn');
    if (getYouTubeZeroStartRole() === 'guest' && hostConn?.peer === peerId) {
      guestRecovery.clear();
      cancelYouTubeZeroStart('authority-changed', false);
    }
  });

  // Bus event handlers from other modules
  bus.on('youtube:stop-mode', (opts) => stopYouTubeMode(opts));

  bus.on('youtube:restore-room-playback', async (payload) => {
    const hostConn = getState('network.hostConn');
    if (hostConn) return;

    cancelStandardPlaylistSelection();
    const restoreItem = getQueueItemById(payload.queueItemId);
    if (
      getRoomContext().kind === 'standard' &&
      restoreItem?.playlistId &&
      getPlaylistSubItems(restoreItem)?.manifestComplete !== true
    ) {
      await prepareStandardPlaylistSelection(payload.queueItemId, () => {
        bus.emit('youtube:restore-room-playback', payload);
      });
      return;
    }

    const playlistId = payload.playlistId ?? null;
    const subIndex = Math.max(0, payload.subIndex ?? 0);
    const entry = getPlaylistSubItems(getQueueItemById(payload.queueItemId));
    const hostIds = entry?.ids;
    const titles = entry?.titles || [];
    const videoId = (hostIds && hostIds[subIndex]) || payload.videoId || null;

    if (!videoId && !playlistId) {
      log.warn('[YouTube] restore-room-playback skipped: no videoId or playlistId');
      return;
    }

    const queueItemId = payload.queueItemId as QueueItemId;
    const playlistItem = getQueueItemById(queueItemId);
    if (!playlistItem || playlistItem.type !== 'youtube') return;
    if (!selectQueueItemById(queueItemId)) return;
    setPlaybackTrackMeta(getPlaybackSelectionTrackMeta(playlistItem));

    const autoplay = payload.autoplay ?? true;
    const positionSeconds =
      typeof payload.positionSeconds === 'number' &&
      Number.isFinite(payload.positionSeconds) &&
      payload.positionSeconds >= 0
        ? payload.positionSeconds
        : 0;
    broadcast({
      type: MSG.YOUTUBE_PLAY,
      videoId,
      playlistId,
      name: payload.name || playlistItem?.name || playlistItem?.title,
      queueItemId,
      // Restore always cues first. The shared-clock action below seeks to the
      // persisted position and applies the final playing/paused state once the
      // iframe is ready, avoiding an audible flash from time zero.
      autoplay: false,
      subIndex,
    });

    if (playlistId && hostIds && hostIds.length > 0) {
      broadcast(playlistInfoMessages(playlistId, hostIds, titles)[0]);
    }

    if (getState('player.isFirstTrackLoad')) setState('player.isFirstTrackLoad', false);
    // A parked player can take the load later. Until then the sub-index must
    // already name the video this restore is about.
    setYouTubeSubIndex(subIndex);
    bus.emit(
      'youtube:load',
      videoId || payload.videoId || null,
      playlistId,
      queueItemId,
      false,
      subIndex,
      true,
    );
    // Every load reports playing, and a video that stays cued never reports
    // PAUSED. A load that failed at once has already left YouTube mode.
    if (!autoplay && isPlaybackModeYouTube()) setPlaybackYouTubePaused();
    setPendingAutoSyncOnReady(true, {
      isTrackTransition: false,
      targetTime: positionSeconds,
      subIndex,
      videoId: videoId || payload.videoId || undefined,
      skipSeek: positionSeconds === 0,
      state: autoplay ? 1 : 2,
    });
    schedulePreload();
  });

  bus.on('youtube:load', (videoId, playlistId, queueItemId, autoplay, subIndex, restored) => {
    if (queueItemId !== getCurrentQueueItemId()) return;
    // The iframe is reused, so a start of its last video says nothing here.
    setUnresolvedFreshYouTubeStart(null);
    const playlistIdStr = playlistId as string | null;
    const cachedEntry = playlistIdStr
      ? getPlaylistSubItems(getQueueItemById(queueItemId))
      : undefined;
    const cachedIds = cachedEntry?.ids || [];
    const hasIndexedManifest = !!playlistIdStr && cachedEntry?.manifestComplete === true;
    if (
      playlistIdStr &&
      !hasIndexedManifest &&
      getRoomContext().kind === 'standard' &&
      !getState('network.hostConn')
    ) {
      // Defensive internal/restore seam. Ordinary playTrack repairs before
      // selecting, and all new additions already carry a complete manifest.
      void prepareStandardPlaylistSelection(queueItemId, () => {
        if (queueItemId !== getCurrentQueueItemId()) return;
        const pending =
          _pendingAutoSyncOnReady && pendingAutoSyncMatchesCurrentOwner()
            ? (_pendingAutoSyncOptions ?? {})
            : null;
        bus.emit('youtube:load', videoId, playlistId, queueItemId, autoplay, subIndex, restored);
        if (pending) {
          const ids = getPlaylistSubItems(getQueueItemById(queueItemId))?.ids || [];
          const resolvedSubIndex = ids[subIndex ?? 0] ? (subIndex ?? 0) : 0;
          setPendingAutoSyncOnReady(true, {
            ...pending,
            videoId: ids[resolvedSubIndex],
            subIndex: resolvedSubIndex,
          });
        }
      }).catch((error) => log.warn('[YouTube] Deferred playlist selection failed:', error));
      return;
    }

    // A PRO room comes back to its video by re-applying the checkpoint that
    // this device had applied before the interruption.
    const loadOptions = { restored: restored || isReapplyingProPlaybackCheckpoint() };
    if (hasIndexedManifest) {
      const requestedSubIndex =
        typeof subIndex === 'number' && Number.isInteger(subIndex) && subIndex >= 0 ? subIndex : 0;
      const targetSubIndex = cachedIds[requestedSubIndex] ? requestedSubIndex : 0;
      const targetVideoId = cachedIds[targetSubIndex] ?? (videoId as string | null);
      // playlistId remains attached to the queue item/playback metadata. At
      // the physical iframe boundary, however, a complete manifest is always
      // loaded as one concrete video so the host follows the same fast path as
      // guests and never re-resolves the native playlist asynchronously.
      loadYouTubeVideo(targetVideoId, null, autoplay as boolean, targetSubIndex, loadOptions);
      populateSubItemsForQueueItem(queueItemId);
      return;
    }

    loadYouTubeVideo(
      videoId as string,
      playlistIdStr,
      autoplay as boolean,
      subIndex ?? 0,
      loadOptions,
    );
    populateSubItemsForQueueItem(queueItemId);
  });

  bus.on('youtube:toggle-play', (desiredPlaying) => {
    if (routeProYouTubeToggleIntent()) return;

    const hostConn = getState('network.hostConn');
    const canControlPlayback = hasRoomCapability('playback.control');

    if (hostConn && canControlPlayback) {
      // Without a target, a device whose own video still loads cannot know
      // whether the press would pause the playing room.
      if (desiredPlaying === undefined && isYtLoadInProgress()) return;
      // A video that still cannot play here is told again after a Play.
      if (desiredPlaying !== false) forgetTrackLoadFailureNotice();
      // Explicit targets use existing play/pause messages so a stale operator
      // view cannot toggle a host that already reached the requested state.
      const queueItemId = getCurrentQueueItemId();
      const type =
        desiredPlaying === undefined
          ? MSG.REQUEST_YOUTUBE_TOGGLE
          : desiredPlaying
            ? MSG.REQUEST_YOUTUBE_PLAY
            : MSG.REQUEST_YOUTUBE_PAUSE;
      if (queueItemId) safeSend(hostConn, { type, queueItemId });
      return;
    }

    // Non-OP guest: no toggle permission
    if (hostConn) return;

    // Host direct. The target is what was asked when the button was pressed.
    const playing = isStandardHostRoomPlaying();
    const targetPlaying = desiredPlaying ?? !playing;
    if (
      deferPastStandardHostManualOffset(
        () => bus.emit('youtube:toggle-play', targetPlaying),
        targetPlaying ? 'play' : 'pause',
      )
    ) {
      return;
    }
    if (applyToPendingYouTubeStart(targetPlaying)) return;

    const player = getYouTubePlayer();
    if (!player) return;
    try {
      const currentTime = readCanonicalYouTubeTime(player);
      const virtualHostPlaying =
        isYouTubeStartTimelineHeld() ||
        isStandardHostYouTubeLocalStartPending() ||
        isStandardHostYouTubeEndHoldActive();
      if (targetPlaying === playing) {
        // Neither a refused video nor one that still buffers for the last Play
        // reads as playing, yet the room is on its way: a Pause must end that.
        if (
          !targetPlaying &&
          (isShownPlayingYouTubeUnstarted(player) || isYouTubeAutoSyncPendingOwned())
        ) {
          scheduleYtAutoSync(currentTime, { state: 2, skipSeek: true });
        }
        return;
      }
      if (playing) {
        if (virtualHostPlaying || readProCoordinatorYouTubeNudgePlaying() !== null) {
          // Its iframe rests before the start, has already reached ENDED, or
          // stands wherever a sync edit left it when this pause ended it.
          // Resolve a real paused position before releasing the virtual clock.
          scheduleYtAutoSync(currentTime, { state: 2 });
          return;
        }
        // PAUSE: immediate, no delay
        cancelYtAutoSync();
        markYtStateBroadcast();
        const queueItemId = getCurrentQueueItemId();
        if (queueItemId) {
          broadcast({
            type: MSG.YOUTUBE_STATE,
            queueItemId,
            state: 2, // PAUSED
            time: currentTime,
            subIndex: getState('youtube.currentSubIndex') ?? -1,
            videoId: player.getVideoData?.()?.video_id || '',
            hostClock: getHostNow(),
          });
        }
        endYouTubePlaybackRequest();
        player.pauseVideo();
        settleSilentYouTubePause(player);
        rebaseProCoordinatorYouTubeNudgeAnchor(currentTime, getYouTubeDuration(player), false);
        markYtStateBroadcast();
      } else {
        // The first deliberate 0-second play can use the same bounded barrier
        // as a track transition. Resume/seek remains on the mature legacy
        // rendezvous path.
        const videoId = player.getVideoData?.()?.video_id || '';
        const freshStart = isFreshYouTubeStart(player, currentTime);
        if (
          freshStart &&
          tryBeginYouTubeZeroStart(videoId, getState('youtube.currentSubIndex') ?? null)
        ) {
          return;
        }
        scheduleYtAutoSync(currentTime, { freshStart });
      }
    } catch (e) {
      log.error('[YouTube] Toggle play error:', e);
    }
  });

  bus.on('youtube:set-local-paused', (paused, reason) => {
    // Desired endpoint-local state: PAUSE must never behave like a toggle and
    // accidentally start a paused iframe.
    const player = getYouTubePlayer();
    try {
      if (paused) {
        cancelYtAutoSync();
        cancelGuestRendezvous();
        setLocalYouTubePaused(true);
        if (getState('room.context').kind === 'pro') {
          proYouTubeLocalPauseGeneration += 1;
          cancelYouTubeAuthorityPreparation();
          cancelProYouTubeCommitWait?.();
          clearProYouTubeLeadCalibrationTimers();
          setYtAutoplayIntent(false);
        }
        if (player && player.getPlayerState() !== YT.PlayerState.PAUSED) {
          player.pauseVideo();
          settleSilentYouTubePause(player);
        }
        return;
      }
      // Resume never calls playVideo early. The common local rejoin seam
      // queries the standard host or PRO server for the current position.
      bus.emit('playback:local-output-rejoin', {
        reason: reason ?? 'media-session-play',
        mode: 'youtube',
      });
    } catch (e) {
      log.error('[YouTube] Local media-state error:', e);
    }
  });

  bus.on('youtube:auto-play', (intent?: boolean | PendingAutoSyncOptions) => {
    const player = getYouTubePlayer();
    if (!player?.playVideo) return;

    const options: PendingAutoSyncOptions =
      typeof intent === 'object' && intent !== null
        ? intent
        : { isTrackTransition: intent === true };
    // A pause kept from the load has no transition to run: it only holds the video.
    const isTrackTransition = options.isTrackTransition === true && options.state !== 2;
    const zeroStartTarget = options.targetTime ?? 0;
    const zeroStartVideoId = options.videoId || player.getVideoData?.()?.video_id || '';
    const freshStart =
      options.zeroStart !== false &&
      zeroStartTarget >= 0 &&
      zeroStartTarget <= YOUTUBE_FRESH_START_MAX_SEC;

    if (
      options.zeroStart === true &&
      (options.state ?? 1) === 1 &&
      freshStart &&
      tryBeginYouTubeZeroStart(
        zeroStartVideoId,
        options.subIndex ?? getState('youtube.currentSubIndex') ?? null,
      )
    ) {
      return;
    }

    if (isTrackTransition) {
      // Block-to-block YT-to-YT track switch (system-playlist navigation
      // between distinct YouTube entries). autoplay=true bypassed the
      // pause-back guard in iframe.ts onStateChange, so without this branch
      // _pendingAutoSyncOnReady would never be consumed and the rendezvous
      // would be skipped entirely — guests would drift relative to the
      // host. Pause + 4s TRACK_TRANSITION mirrors youtube:sub-video-advanced
      // so cross-block transitions match the rendezvous UX users already
      // expect from sub-video transitions inside a single playlist.
      const currentTime = options.targetTime ?? readCanonicalYouTubeTime(player);
      try {
        player.pauseVideo?.();
      } catch {
        /* noop */
      }
      setYtAutoplayIntent(true);
      scheduleYtAutoSync(currentTime, {
        subIndex: options.subIndex,
        videoId: options.videoId,
        skipSeek: options.skipSeek ?? true,
        rendezvousDelayMs: options.rendezvousDelayMs ?? TRACK_TRANSITION_RENDEZVOUS_MS,
        freshStart,
      });
      return;
    }

    // First-time URL-input load or pause-back path: the player is ready when
    // this handler runs, so use the standard Stage 2 allowance.
    // Flip intent BEFORE scheduleYtAutoSync so its final playVideo()
    // doesn't get caught by onStateChange's pause-back guard (the guard
    // was armed by loadYouTubeVideo's autoplay=false default).
    const targetState = options.state ?? 1;
    if (targetState === 1) setYtAutoplayIntent(true);
    // Use scheduleYtAutoSync instead of raw playVideo so this path
    // (auto-play after track load or end-of-video auto-advance) goes
    // through the same 2-stage rendezvous broadcast as every other
    // host-initiated YouTube play, keeping guests aligned instead of
    // forcing drift correction to clean up afterwards.
    //
    // skipSeek:true — the freshly loaded video is already at position 0,
    // so seekTo(0) would be a wasted round-trip (and may trigger an
    // unwanted BUFFERING transition on CUED players).
    scheduleYtAutoSync(options.targetTime ?? 0, {
      subIndex: options.subIndex,
      videoId: options.videoId,
      skipSeek: options.skipSeek ?? true,
      rendezvousDelayMs: options.rendezvousDelayMs ?? STAGE2_RENDEZVOUS_BROADCAST_MS,
      state: targetState,
      freshStart,
    });
  });

  // YouTube sub-video auto-advance inside a playlist: iframe.ts's
  // updateYouTubeUI detects the sub-index transition and emits this event
  // (ENDED does not fire for intra-playlist boundaries, so the normal
  // playlist:next-track path is bypassed). Re-apply the transition rendezvous
  // here so guests stay aligned across the sub-video boundary.
  bus.on('youtube:sub-video-advanced', () => {
    if (routeProYouTubeSubVideoAdvance()) return;

    const player = getYouTubePlayer();
    if (!player?.playVideo) return;

    // Native auto-advance has already entered a different video's timeline.
    // The previous video's settling anchor/applied boundary cannot describe
    // this new video; start from the raw new-video position and re-resolve the
    // participant's requested local offset below.
    if (isCanonicalYouTubeManualOffsetEndpoint()) {
      cancelStandardHostManualOffsetTransaction();
      clearProCoordinatorYouTubeNudgeAnchor();
      setState('sync.youtubeCoordinatorAppliedOffset', 0);
    }

    // Force-pause the host regardless of current state. At the moment of
    // detection the player may be in BUFFERING or PLAYING; we want it
    // paused so the transition rendezvous has a deterministic starting point.
    // pauseVideo on a non-playing player is a safe no-op per YT IFrame API.
    try {
      player.pauseVideo?.();
    } catch {
      /* noop */
    }

    // Capture the position the new sub-video has reached so guests seek
    // to the same spot instead of jumping back to 0. getCurrentTime on a
    // just-advanced sub-video is usually a very small value but not always
    // exactly 0 (YouTube may have buffered a few frames ahead).
    const currentTime = (() => {
      try {
        const rawTime = player.getCurrentTime?.() || 0;
        return Number.isFinite(rawTime) && rawTime >= 0 ? rawTime : 0;
      } catch {
        return 0;
      }
    })();

    // Explicitly extract the new videoId from the playlist array instead of
    // relying on player.getVideoData() inside scheduleYtAutoSync. The IFrame API
    // updates getPlaylistIndex() slightly before getVideoData(), causing the host
    // to accidentally broadcast the OLD video's ID with the NEW subIndex. Guests
    // receiving the old ID interpret it as a mismatch, explicitly load the OLD
    // video via loadVideoById(), and wait through a rendezvous on the wrong track.
    let nextIdx = -1;
    let nextVideoId: string | undefined;
    try {
      nextIdx = player.getPlaylistIndex?.() ?? -1;
      const pList = player.getPlaylist?.() || [];
      if (nextIdx >= 0 && nextIdx < pList.length) {
        nextVideoId = pList[nextIdx];
      }
    } catch {
      /* noop */
    }

    // Fallback: the native IFrame API occasionally returns an empty list
    // from getPlaylist() when idle. Pull the cached IDs from our scraped map.
    if (!nextVideoId && nextIdx > 0) {
      const currentTrack = getQueueItemById(getCurrentQueueItemId());
      const pid = currentTrack?.playlistId;
      if (pid) {
        nextVideoId = getPlaylistSubItems(currentTrack)?.ids?.[nextIdx];
        log.debug(`[YouTube] Auto-advance cache fallback for index ${nextIdx} -> ${nextVideoId}`);
      }
    }

    // Hijack native auto-advance into single-video mode, send Stage 1
    // immediately, then follow with the usual precision rendezvous.
    if (nextVideoId && nextIdx > 0) {
      log.debug('[YouTube] Hijacking native auto-advance');
      setYouTubeSubIndex(nextIdx); // update highlight immediately
      if (tryBeginYouTubeZeroStart(nextVideoId, nextIdx)) return;
      player.loadVideoById?.(nextVideoId);

      // Reapply the requested local nudge against this new
      // video's boundaries; Stage 1 still broadcasts without a delay.
      scheduleYtAutoSync(currentTime, {
        subIndex: nextIdx,
        videoId: nextVideoId,
        rendezvousDelayMs: TRACK_TRANSITION_RENDEZVOUS_MS,
        freshStart: true,
      });
      return;
    }

    setYtAutoplayIntent(true); // avoid pause-back guard firing post-sync
    // skipSeek:true — host is already at currentTime after the force-pause,
    // re-seeking would only introduce an extra BUFFERING round-trip.
    // Track transitions use the longer rendezvous allowance so guests can load
    // the new video via loadVideoById before precision synchronization.
    scheduleYtAutoSync(currentTime, {
      subIndex: nextIdx !== -1 ? nextIdx : undefined,
      videoId: nextVideoId,
      skipSeek: true,
      rendezvousDelayMs: TRACK_TRANSITION_RENDEZVOUS_MS,
      freshStart: true,
    });
  });

  // URL-input path: once the player initializes, a pending playlist add starts
  // the standard two-stage rendezvous so guests align on first load.
  bus.on('youtube:player-ready', () => {
    const pending = consumePendingAutoSyncOnReadyOwned();
    if (!pending) return;
    // A seek can start a video that is only cued. The native-control listener
    // meets a new player on this same event, after the commands below, and
    // would take that start for a press on the iframe. Record them from the first.
    const player = getYouTubePlayer();
    if (pending.state === 2 && player) instrumentYouTubeStableControls(player);
    // Route through youtube:auto-play so we share the same code path as
    // the post-load flow in playTrack (scheduleYtAutoSync with
    // skipSeek + autoplayIntent flip).
    bus.emit('youtube:auto-play', pending);
  });

  bus.on('youtube:get-position', (callback) => {
    if (typeof callback === 'function') {
      // Until the player is ready, a load that will seek is already at its target.
      const target =
        _pendingAutoSyncOnReady && pendingAutoSyncMatchesCurrentOwner()
          ? (_pendingAutoSyncOptions?.targetTime ?? 0)
          : 0;
      if (Number.isFinite(target) && target > 0) {
        callback(target);
        return;
      }
      try {
        const player = getYouTubePlayer();
        const pos = player ? readCanonicalYouTubeTime(player) : 0;
        callback(Number.isFinite(pos) && pos >= 0 ? pos : 0);
      } catch {
        callback(0);
      }
    }
  });

  bus.on('youtube:stop-playback', () => {
    // transport.stopPlayback writes IDLE before emitting this event to fence
    // stopVideo()->ENDED auto-advance. Carry the just-lost ownership across
    // the immediately-following youtube:stop-mode call so teardown still
    // parks the exact audible occurrence (or destroys it if parking fails)
    // instead of mistaking it for an already-inactive silent prime.
    _explicitYouTubeStopPending = true;
    const player = getYouTubePlayer();
    if (player?.pauseVideo) {
      const time = readCanonicalYouTubeTime(player);
      scheduleYtAutoSync(time, { state: 2 });
    }
  });

  bus.on('youtube:skip-time', (seconds) => {
    if (deferPastStandardHostManualOffset(() => bus.emit('youtube:skip-time', seconds))) return;
    const player = getYouTubePlayer();
    if (!player) return;
    try {
      const duration = getYouTubeDuration(player);
      const current = toCanonicalYouTubeTime(player.getCurrentTime(), duration);
      const target = Math.max(0, current + seconds);

      seekYouTubeFromApp(player, duration > 0 ? Math.min(target, duration) : target);
    } catch (e) {
      log.error('[YouTube] Skip time error:', e);
    }
  });

  // YouTube seek from seek bar
  bus.on('youtube:seek-to', (seconds) => {
    if (deferPastStandardHostManualOffset(() => bus.emit('youtube:seek-to', seconds))) return;
    const player = getYouTubePlayer();
    if (!player?.seekTo || !Number.isFinite(seconds)) return;
    try {
      seekYouTubeFromApp(player, seconds);
    } catch (e) {
      log.error('[YouTube] Seek error:', e);
    }
  });

  bus.on('youtube:try-next-internal', (callback, options) => {
    if (typeof callback !== 'function') return;
    if (routeProYouTubeSubVideoAdvance()) {
      callback(true);
      return;
    }
    navigateSubVideo(1, callback, options);
  });

  bus.on('youtube:try-prev-internal', (callback) => {
    if (typeof callback !== 'function') return;
    const player = getYouTubePlayer();
    if (!player) {
      callback(false);
      return;
    }

    // Special "restart" case: if we've played past the threshold, prev
    // restarts the current track instead of jumping to the previous sub-video.
    try {
      if (readCanonicalYouTubeTime(player) > PREV_TRACK_RESTART_THRESHOLD_SEC) {
        scheduleYtAutoSync(0, { freshStart: true });
        callback(true);
        return;
      }
    } catch (e) {
      log.debug('[YouTube] try-prev time read error:', e);
    }

    navigateSubVideo(-1, callback);
  });

  // Broadcast throttle: prevents spam if the event is ever emitted rapidly.
  // The heartbeat loop already self-throttles at HEARTBEAT_INTERVAL_MS (3s),
  // but this floor defends against manual/programmatic emits.
  let _lastBroadcastSyncAt = 0;
  bus.on('youtube:broadcast-sync', () => {
    const now = Date.now();
    if (now - _lastBroadcastSyncAt < BROADCAST_SYNC_MIN_INTERVAL_MS) {
      log.debug('[YouTube] broadcast-sync throttled');
      return;
    }
    _lastBroadcastSyncAt = now;
    broadcastYouTubeSync(false);
  });

  // YouTube preview (from URL input)
  bus.on('youtube:preview', (url) => {
    fetchYouTubePreview(url || '');
  });

  /**
   * Titles that arrived in this PRO session, by the name their track was added
   * with, mostly its link. The room can only rename tracks of its active
   * playlist, so a track that was moved, copied or left behind by a switch
   * gets its title when its playlist is the active one again. A track whose
   * add the room has not answered yet gets it when the track appears.
   */
  const arrivedProTitles = new Map<
    string,
    {
      session: ProRoomMediaHookSession;
      queueItemId: QueueItemId;
      videoId: string | null;
      playlistId: string | null;
      metadata: Pick<PlaylistItem, 'name' | 'title' | 'artist'>;
      written: Set<QueueItemId>;
    }
  >();
  const ARRIVED_PRO_TITLES_MAX = 32;

  function writeArrivedProTitles(): void {
    if (arrivedProTitles.size === 0 || getRoomContext().kind !== 'pro') return;
    // The room lets only its owner rename a listed track.
    if (!hasRoomCapability('room.configure')) return;
    for (const item of getState('playlist.items')) {
      const arrived = item.type === 'youtube' ? arrivedProTitles.get(item.name) : undefined;
      if (
        !arrived ||
        arrived.written.has(item.queueItemId) ||
        // The added track itself may still lack its channel name.
        (arrived.metadata.name === item.name && arrived.queueItemId !== item.queueItemId) ||
        arrived.videoId !== item.videoId ||
        arrived.playlistId !== item.playlistId
      ) {
        continue;
      }
      if (!isProRoomMediaHookSessionCurrent(arrived.session)) {
        arrivedProTitles.delete(item.name);
        continue;
      }
      arrived.written.add(item.queueItemId);
      handleProRoomTrackMetadataForSession(arrived.session, item.queueItemId, arrived.metadata);
    }
  }
  bus.on('state:playlist.items', writeArrivedProTitles);

  function _refreshYouTubeTitle(
    queueItemId: QueueItemId,
    addedName: string,
    expectedVideoId: string | null,
    expectedPlaylistId: string | null,
    proMediaHookSession?: ProRoomMediaHookSession,
  ): void {
    let fetchedAuthor = '';
    fetchOEmbedTitle(getYouTubeSourceUrl(expectedVideoId, expectedPlaylistId), (metadata) => {
      fetchedAuthor = metadata.authorName;
    })
      .then((fetchedTitle) => {
        if (!fetchedTitle) return;

        if (proMediaHookSession) {
          // A PRO add and this background lookup share one exact hook lease.
          // Never let a predecessor's title tail borrow a successor account,
          // even when both sessions use the same room ID and epoch.
          if (
            !isProRoomMediaHookSessionCurrent(proMediaHookSession) ||
            getRoomContext().kind !== 'pro' ||
            !hasRoomCapability('media.add')
          ) {
            return;
          }
          const metadata = {
            name: fetchedTitle,
            title: fetchedTitle,
            ...(fetchedAuthor ? { artist: fetchedAuthor } : {}),
          };
          const written = new Set<QueueItemId>();
          arrivedProTitles.delete(addedName);
          arrivedProTitles.set(addedName, {
            session: proMediaHookSession,
            queueItemId,
            videoId: expectedVideoId,
            playlistId: expectedPlaylistId,
            metadata,
            written,
          });
          if (arrivedProTitles.size > ARRIVED_PRO_TITLES_MAX) {
            arrivedProTitles.delete(arrivedProTitles.keys().next().value!);
          }
          const isListed = getQueueItemById(queueItemId) !== null;
          if (isListed) written.add(queueItemId);
          writeArrivedProTitles();
          if (!isListed) return;
          const handled = handleProRoomTrackMetadataForSession(
            proMediaHookSession,
            queueItemId,
            metadata,
          );
          if (!handled) {
            if (!isProRoomMediaHookSessionCurrent(proMediaHookSession)) {
              return;
            }
            log.warn('[YouTube] PRO title metadata bridge unavailable');
          }
          return;
        }

        // This lookup originated in a standard/local add. If the tab entered
        // PRO before it settled, it owns no PRO lease and must not cross over
        // to the newly installed persistent-room hook.
        if (getRoomContext().kind === 'pro') return;

        // The added row itself, wherever a playlist switch left it, and rows of
        // the same video still named as it was added: a copied or moved track
        // has a queue item ID of its own.
        const isAwaitingTitle = (item: PlaylistItem): boolean =>
          item.type === 'youtube' &&
          item.videoId === expectedVideoId &&
          item.playlistId === expectedPlaylistId &&
          (item.queueItemId === queueItemId || item.name === addedName);
        const withTitle = (item: PlaylistItem): PlaylistItem =>
          isAwaitingTitle(item)
            ? {
                ...item,
                name: fetchedTitle,
                title: fetchedTitle,
                ...(fetchedAuthor ? { artist: fetchedAuthor } : {}),
              }
            : item;
        updateInactivePlaylistItems(withTitle);

        const currentPlaylist = getState('playlist.items') || [];
        if (currentPlaylist.some(isAwaitingTitle)) {
          const updated = currentPlaylist.map(withTitle);
          const titleSnapshot = commitPlaylistItems(updated);
          // Demo/system-audio can retain the selected queue row while owning
          // the player. A background title refresh may update that row, but
          // must not replace the active source's now-playing metadata.
          const currentIndex = findQueueItemIndex(getCurrentQueueItemId(), updated);
          const current = updated[currentIndex];
          if (isPlaybackModeYouTube() && current && current !== currentPlaylist[currentIndex]) {
            const currentTrackMeta = getState('player.currentTrackMeta');
            if (!current.playlistId || currentTrackMeta?.queueItemId !== current.queueItemId) {
              setPlaybackTrackMeta(getPlaybackSelectionTrackMeta(current));
            }
          }

          // Broadcast updated title to peers (Host only)
          if (!getState('network.hostConn')) {
            broadcast({ type: MSG.PLAYLIST_UPDATE, ...titleSnapshot });
          }
        }
      })
      .catch((e) => log.warn('[YouTube] Title fetch handler error:', e));
  }

  // Each lookup starts at once and has its own deadline (oembed.ts); only the
  // adds wait for one another, so tracks enter the room in the order chosen.
  let proDetailedAddTail: Promise<void> = Promise.resolve();
  function addProYouTubeWithDetails(
    track: PlaylistItem,
    url: string,
    session: ProRoomMediaHookSession,
    completeManifestVideoIds: readonly string[] | undefined,
    onAdded: () => void,
    targetSlot: number | undefined,
  ): void {
    const loaderId = `youtube-track-details:${track.queueItemId}`;
    const hideLoader = (): void => {
      session.signal.removeEventListener('abort', hideLoader);
      showLoader(false, undefined, loaderId);
    };
    showLoader(true, () => t('youtube.fetching_info'), loaderId);
    session.signal.addEventListener('abort', hideLoader, { once: true });

    let artist = '';
    const sourceUrl = getYouTubeSourceUrl(track.videoId ?? null, track.playlistId ?? null);
    const lookup = fetchOEmbedTitle(sourceUrl, (metadata) => {
      artist = metadata.authorName;
    }).catch((error) => {
      log.warn('[YouTube] Title fetch handler error:', error);
      return null;
    });
    proDetailedAddTail = proDetailedAddTail
      .then(() => lookup)
      .then((title) => {
        hideLoader();
        if (
          !isProRoomMediaHookSessionCurrent(session) ||
          getRoomContext().kind !== 'pro' ||
          !hasRoomCapability('media.add')
        ) {
          return;
        }
        // Without an answer the track still goes in, under the name it has.
        const detailed = title
          ? { ...track, name: title, title, ...(artist ? { artist } : {}) }
          : track;
        if (
          !handleProRoomYouTubeForSession(
            session,
            detailed,
            url,
            completeManifestVideoIds,
            onAdded,
            targetSlot,
          )
        ) {
          showToast(t('youtube.fetch_failed'));
        }
      })
      .catch((error) => log.warn('[YouTube] PRO add failed:', error));
  }

  /** The playlist a track added now belongs to; PRO rooms learn it from the server. */
  function activePlaylistSlot(): number | undefined {
    return getRoomContext().kind === 'pro'
      ? getState('playlist.slots')?.activeSlot
      : getActivePlaylistSlot();
  }

  function broadcastCompleteManifest(
    playlistId: string | null,
    videoIds: readonly string[] | undefined,
  ): void {
    if (!playlistId || !videoIds?.length) return;
    const titles = getState('youtube.subItemsMap')[playlistId]?.titles || [];
    for (const message of playlistInfoMessages(playlistId, videoIds, titles)) broadcast(message);
  }

  /**
   * Shared helper: add a YouTube entry to the playlist, broadcast, load, and fetch title.
   * Used by both `youtube:load-from-input` and `youtube:load-from-chat`.
   * `operatorName` names the operator whose request the host is carrying out;
   * without it, this device adds the entry itself.
   */
  function _addYouTubeToPlaylist(
    videoId: string | null,
    playlistId: string | null,
    title: string,
    url: string,
    operatorName?: string,
    completeManifestVideoIds?: readonly string[],
    proMediaHookSession?: ProRoomMediaHookSession,
    // A playlist row may start with a stand-in: its first video's title or its
    // ID. The chat line is never corrected, so it gets only a title known now.
    announcedTitle = title,
    // Said in place of the plain "added" notice.
    addedNotice?: I18nKey,
    // The playlist that was active when the add was asked for.
    targetSlot = activePlaylistSlot(),
  ): QueueItemId {
    const playlist = getState('playlist.items') || [];
    const manifestSelectedIndex =
      videoId && completeManifestVideoIds ? completeManifestVideoIds.indexOf(videoId) : -1;
    const initialSubIndex = manifestSelectedIndex >= 0 ? manifestSelectedIndex : 0;

    // Safety: If this is a playlist load but we have a videoId (resolved from indexing),
    // force single-video mode so the iframe's native playlist engine never runs.
    const finalVideoId = videoId;
    let finalPlaylistId = playlistId;
    if (finalVideoId && finalPlaylistId) {
      finalPlaylistId = null;
      log.debug(
        `[YouTube Index-Add] Forcing single-video mode for playlist ${playlistId} starting with ${videoId}`,
      );
    }

    // Only auto-expand the row when sub-items are actually indexed (length > 1).
    // The deferred-add path pre-populates subMap with a single-item placeholder
    // [entryVideoId]; before this guard, those rows auto-expanded into a
    // sub-list of 1 row with no title, which renders as "불러오는 중..." via
    // playlist-view's video_fallback string. Guests don't auto-expand at all
    // (PLAYLIST_UPDATE doesn't carry isExpanded), so the result was a visible
    // host/guest mismatch where the host showed a "loading…" sub-item and the
    // guest showed just the playlist row title. Holding the row collapsed
    // until indexing actually populates the full list keeps both sides in sync.
    const subMapForExpand = getState('youtube.subItemsMap') || {};
    const hasIndexedSubItems = !!playlistId && (subMapForExpand[playlistId]?.ids?.length || 0) > 1;
    const playlistWasEmpty = playlist.length === 0;
    const isIdle = (isCompatIdle() && playlistWasEmpty) || isYtIndexing();
    const queueItemId = createQueueItemId();
    // The first link starts by itself, like a pressed row.
    if (isIdle && operatorName === undefined) notePressedRow(queueItemId);
    const newTrack: PlaylistItem = {
      queueItemId,
      type: 'youtube',
      name: title,
      title: title,
      videoId: finalVideoId || null,
      // Preserve original playlistId in state so the playlist UI can still
      // show the sub-item list even when single-video mode is enforced for
      // iframe load. finalPlaylistId (null) is used only for broadcast/load.
      playlistId: playlistId || null,
      isExpanded: hasIndexedSubItems,
    };

    if (playlistId) {
      const subMap = getState('youtube.subItemsMap') || {};
      const existingIds = subMap[playlistId]?.ids || [];
      // Preserve already-indexed source data while an async PRO mutation
      // publishes the projected playlist row.
      if (videoId && existingIds.length <= 1) {
        updateSubItemIds(playlistId, [videoId]);
      }
    }

    if (getState('room.context').kind === 'pro') {
      if (!hasRoomCapability('media.add')) {
        showRoomCapabilityRequired('media.add');
        return queueItemId;
      }
      const acceptedSession = proMediaHookSession ?? captureProRoomMediaHookSession();
      if (!acceptedSession || !isProRoomMediaHookSessionCurrent(acceptedSession)) {
        if (proMediaHookSession) return queueItemId;
        showToast(t('youtube.fetch_failed'));
        return queueItemId;
      }
      const confirmAdded = (): void => {
        if (addedNotice) {
          showToast(t(addedNotice), { afterWindow: () => true });
          return;
        }
        // An entry that starts playing right away is told by its playback.
        // Only a device that may control playback starts the first entry.
        if (!isIdle || !hasRoomCapability('playback.control')) {
          showToast(t('youtube.added_to_playlist'), { afterWindow: () => true });
        }
      };
      // The room lets only its owner change a track that is already listed, so
      // an administrator's track is added with the details it will keep.
      if (!hasRoomCapability('room.configure')) {
        addProYouTubeWithDetails(
          newTrack,
          url,
          acceptedSession,
          completeManifestVideoIds,
          confirmAdded,
          targetSlot,
        );
        return queueItemId;
      }
      const handled = handleProRoomYouTubeForSession(
        acceptedSession,
        newTrack,
        url,
        completeManifestVideoIds,
        confirmAdded,
        targetSlot,
      );
      if (handled) {
        _refreshYouTubeTitle(queueItemId, title, videoId, playlistId, acceptedSession);
        return queueItemId;
      }

      if (!isProRoomMediaHookSessionCurrent(acceptedSession)) {
        return queueItemId;
      }

      // A playlist-only link added while another track is active may not yet
      // have a concrete entry video. Never leak that row into the ephemeral
      // legacy queue: it would disappear on refresh and diverge from peers.
      showToast(t('youtube.fetch_failed'));
      return queueItemId;
    }

    // The room switched playlists while this link was looked up. The track
    // still goes where it was meant to, and nothing starts playing from there.
    if (targetSlot !== undefined && targetSlot !== getActivePlaylistSlot()) {
      if (!addToInactivePlaylist(targetSlot, [{ ...newTrack, isExpanded: false }])) {
        showToast(t('playlist.queue_full'));
        return queueItemId;
      }
      bus.emit('playlist:inactive-items-added');
      if (operatorName === undefined) {
        showToast(t(addedNotice ?? 'youtube.added_to_playlist'), { afterWindow: () => true });
      }
      broadcastTracksAdded(operatorName ?? localQueueActorName(), 1, announcedTitle);
      broadcastCompleteManifest(playlistId, completeManifestVideoIds);
      _refreshYouTubeTitle(queueItemId, title, videoId, playlistId);
      return queueItemId;
    }

    const updatedPlaylist = [...playlist, newTrack];
    const playlistSnapshot = commitPlaylistItems(updatedPlaylist, {
      currentQueueItemId: isIdle ? queueItemId : getCurrentQueueItemId(),
    });
    bus.emit('playlist:items-added', [queueItemId]);

    // Auto-play only when this YouTube entry really IS the first track —
    // i.e. the playlist was empty before this add. The previous idle-only
    // condition misfired when the user had already loaded local tracks but
    // hadn't pressed play yet, so
    // adding a YouTube link jumped playback to it instead of queuing.
    // isYtIndexing keeps its original behavior (mid-index re-add path).
    if (isIdle) {
      setState('player.isFirstTrackLoad', false);
      setPlaybackTrackMeta(getPlaybackSelectionTrackMeta(newTrack));
      setYouTubeSubIndex(initialSubIndex); // Initialize only a newly active track.

      // Load YouTube with autoplay=FALSE for sync coordination.
      loadYouTubeVideo(finalVideoId, finalPlaylistId, false, initialSubIndex);
      // Adding a YT entry while IDLE = fresh other-to-yt scenario: host and
      // guests both go through iframe init + first BUFFERING/CUED together,
      // so STAGE2 (2s) is enough. Mark explicitly so we don't fall into the
      // iframe.ts onStateChange `?? true` conservative-fallback path.
      setPendingAutoSyncOnReady(true, {
        isTrackTransition: false,
        zeroStart: true,
        targetTime: 0,
        subIndex: initialSubIndex,
        videoId: finalVideoId || undefined,
        skipSeek: true,
      });
      selectQueueItemById(queueItemId);
    } else if (operatorName === undefined && !addedNotice) {
      // The first YouTube track also opens the keep-open window.
      showToast(t('youtube.added_to_playlist'), { afterWindow: () => true });
    }
    // Last, so that the notices of the load above do not cover it.
    if (addedNotice) showToast(t(addedNotice), { afterWindow: () => true });

    // The titles that did not come with the list.
    populateSubItemsForQueueItem(queueItemId);

    // Broadcast playlist update + YouTube command to peers (Host only)
    const hostConn = getState('network.hostConn');
    if (!hostConn) {
      broadcast({ type: MSG.PLAYLIST_UPDATE, ...playlistSnapshot });
      broadcastTracksAdded(operatorName ?? localQueueActorName(), 1, announcedTitle);

      broadcastCompleteManifest(playlistId, completeManifestVideoIds);

      if (isIdle) {
        broadcast({
          type: MSG.YOUTUBE_PLAY,
          // Use the single-video-mode-forced IDs so guests receive the same
          // playlist intent host is operating under. handlers.ts reapplies
          // the safeguard, but broadcasting the authoritative pair keeps
          // the payload self-consistent for debugging and future fanout paths.
          videoId: finalVideoId,
          playlistId: finalPlaylistId,
          queueItemId,
          // autoplay=false: guest also loads without iframe auto-start and
          // waits for host's hostPlayAt broadcast from scheduleYtAutoSync.
          autoplay: false,
          subIndex: initialSubIndex,
        });
      }
    }

    // Fetch title in background and update — capture the expected videoId/playlistId
    // to guard against stale playlist index if the playlist changes before fetch resolves
    _refreshYouTubeTitle(queueItemId, title, videoId, playlistId);

    return queueItemId;
  }

  /** A list YouTube refuses still leaves the link's own video to add. */
  async function addVideoOfRefusedPlaylist(
    videoId: string,
    targetSlot: number | undefined,
    isCurrent: () => boolean,
    proMediaHookSession?: ProRoomMediaHookSession,
  ): Promise<void> {
    const videoUrl = getYouTubeSourceUrl(videoId, null);
    // The title at hand can name the list.
    const videoTitle = await fetchOEmbedTitle(videoUrl);
    if (!isCurrent()) return;
    if (targetSlot !== undefined && !proMediaHookSession && !canAppendToPlaylistSlot(targetSlot)) {
      showToast(t('playlist.queue_full'));
      return;
    }
    _addYouTubeToPlaylist(
      videoId,
      null,
      videoTitle ?? videoUrl,
      videoUrl,
      undefined,
      undefined,
      proMediaHookSession,
      undefined,
      'youtube.playlist_refused_video_added',
      targetSlot,
    );
  }

  const resolvingStandardPlaylists = new Map<string, SessionScope>();
  function resolveAndAddStandardPlaylist(
    playlistId: string,
    title: string,
    sourceUrl: string,
    requestedVideoId: string | null,
  ): void {
    if (!canAppendPlaylistItems()) {
      showToast(t('playlist.queue_full'));
      return;
    }
    const targetSlot = getActivePlaylistSlot();
    const attemptKey = `${targetSlot}:${playlistId}`;
    if (resolvingStandardPlaylists.has(attemptKey)) return;
    const scope = createStandardPlaylistScope();
    if (scope.aborted) return;
    resolvingStandardPlaylists.set(attemptKey, scope);
    const loaderId = `youtube-standard-playlist:${++_proPlaylistResolutionSequence}`;
    showLoader(true, () => t('youtube.fetching_info'), loaderId);
    scope.own(() => {
      if (resolvingStandardPlaylists.get(attemptKey) === scope) {
        resolvingStandardPlaylists.delete(attemptKey);
      }
      showLoader(false, undefined, loaderId);
    });
    void resolveCompleteStandardPlaylist(playlistId, scope.signal)
      .then((manifest) => {
        if (scope.aborted) return;
        if (!canAppendToPlaylistSlot(targetSlot)) {
          showToast(t('playlist.queue_full'));
          return;
        }
        _addPrefetchedPlaylistFromGesture(
          playlistId,
          requestedVideoId,
          title,
          sourceUrl,
          manifest,
          () => !scope.aborted,
          targetSlot,
        );
      })
      .catch((error) => {
        if (scope.aborted) return;
        log.warn('[YouTube] Standard playlist manifest resolution failed:', error);
        if (requestedVideoId && error instanceof YouTubePlaylistRefusedError) {
          return addVideoOfRefusedPlaylist(requestedVideoId, targetSlot, () => !scope.aborted);
        }
        showToast(t(getPlaylistAddFailureKey(error)));
      })
      .finally(() => scope.dispose());
  }

  function _resolveAndAddProPlaylist(
    playlistId: string,
    title: string,
    sourceUrl: string,
    requestedVideoId?: string | null,
  ): boolean {
    const context = getState('room.context');
    if (context.kind !== 'pro' || !context.roomId || !hasRoomCapability('media.add')) return false;

    const session = captureProRoomMediaHookSession();
    if (!session) {
      log.warn('[YouTube] PRO playlist media bridge unavailable');
      showToast(t('youtube.fetch_failed'));
      return true;
    }

    const targetSlot = activePlaylistSlot();
    const attemptKey = `${targetSlot}:${playlistId}`;
    let sessionAttempts = resolvingProPlaylists.get(session);
    if (sessionAttempts?.has(attemptKey)) return true;
    if (!sessionAttempts) {
      sessionAttempts = new Map();
      resolvingProPlaylists.set(session, sessionAttempts);
    }

    const abort = new AbortController();
    const loaderId = `youtube-playlist-entry:${++_proPlaylistResolutionSequence}`;
    const attempt: ProPlaylistResolutionAttempt = {
      session,
      roomId: context.roomId,
      roomEpoch: context.epoch,
      playlistId,
      loaderId,
      abort,
    };
    sessionAttempts.set(attemptKey, attempt);

    const ownsAttempt = (): boolean =>
      resolvingProPlaylists.get(session)?.get(attemptKey) === attempt;
    const attemptStillCurrent = (): boolean => {
      if (!ownsAttempt() || abort.signal.aborted || !isProRoomMediaHookSessionCurrent(session)) {
        return false;
      }
      const currentContext = getState('room.context');
      return (
        currentContext.kind === 'pro' &&
        currentContext.roomId === attempt.roomId &&
        currentContext.epoch === attempt.roomEpoch &&
        hasRoomCapability('media.add')
      );
    };
    showLoader(true, () => t('youtube.fetching_info'), loaderId);
    let stopWatchingRoom: (() => void) | null = null;
    const settleAttempt = (): void => {
      session.signal.removeEventListener('abort', abortForSessionReplacement);
      stopWatchingRoom?.();
      stopWatchingRoom = null;
      if (!ownsAttempt()) return;
      const ownedSessionAttempts = resolvingProPlaylists.get(session);
      ownedSessionAttempts?.delete(attemptKey);
      if (ownedSessionAttempts?.size === 0) resolvingProPlaylists.delete(session);
      showLoader(false, undefined, loaderId);
    };
    const abortAttempt = (reason?: unknown): void => {
      if (!abort.signal.aborted) abort.abort(reason);
      // Fetch normally rejects promptly on abort, but settle ownership now so
      // a non-cooperative dependency cannot leave its loader behind or block a
      // same-generation retry forever.
      settleAttempt();
    };
    const abortForSessionReplacement = (): void => {
      abortAttempt(session.signal.reason);
    };
    if (session.signal.aborted) abortForSessionReplacement();
    else session.signal.addEventListener('abort', abortForSessionReplacement, { once: true });
    stopWatchingRoom = bus.on('state:room.context', () => {
      const currentContext = getState('room.context');
      if (
        currentContext.kind !== 'pro' ||
        currentContext.roomId !== attempt.roomId ||
        currentContext.epoch !== attempt.roomEpoch ||
        !hasRoomCapability('media.add')
      ) {
        abortAttempt();
      }
    });

    void resolveYouTubePlaylistManifest(playlistId, abort.signal)
      .then((manifest) => {
        if (!attemptStillCurrent()) return;

        const videoIds = [...manifest.videoIds];
        const videoId =
          requestedVideoId && manifest.videoIds.includes(requestedVideoId)
            ? requestedVideoId
            : manifest.videoId;
        updateSubItemIds(playlistId, videoIds, {
          manifestComplete: true,
          titles: manifest.titles,
        });
        if (!attemptStillCurrent()) return;
        const resolvedTitle = title && title !== sourceUrl ? title : manifest.title;
        _addYouTubeToPlaylist(
          videoId,
          playlistId,
          resolvedTitle,
          sourceUrl,
          undefined,
          videoIds,
          session,
          undefined,
          undefined,
          targetSlot,
        );
      })
      .catch((error) => {
        if (!attemptStillCurrent()) return;
        log.warn('[YouTube] PRO playlist entry resolution failed:', error);
        if (requestedVideoId && error instanceof YouTubePlaylistRefusedError) {
          return addVideoOfRefusedPlaylist(
            requestedVideoId,
            targetSlot,
            attemptStillCurrent,
            session,
          );
        }
        showToast(t(getPlaylistAddFailureKey(error)));
      })
      .finally(() => {
        settleAttempt();
      });
    return true;
  }

  /**
   * Consume a preview-prefetched manifest synchronously in the submit
   * gesture. This is the critical iOS path: the iframe receives one concrete
   * video immediately, just like a pasted single-video URL, while the queue
   * retains the playlist metadata and complete sub-item order.
   */
  function _addPrefetchedPlaylistFromGesture(
    playlistId: string,
    requestedVideoId: string | null,
    title: string,
    sourceUrl: string,
    manifest: YouTubePlaylistManifest,
    isCurrent: () => boolean = () => true,
    targetSlot?: number,
  ): boolean {
    if (manifest.playlistId !== playlistId || manifest.videoIds.length === 0) {
      return false;
    }

    const videoIds = [...manifest.videoIds];
    const concreteVideoId =
      requestedVideoId && videoIds.includes(requestedVideoId) ? requestedVideoId : manifest.videoId;
    if (!concreteVideoId || !videoIds.includes(concreteVideoId)) return false;

    updateSubItemIds(playlistId, videoIds, { manifestComplete: true, titles: manifest.titles });
    if (!isCurrent()) return false;
    const resolvedTitle = title && title !== sourceUrl ? title : manifest.title;
    _addYouTubeToPlaylist(
      concreteVideoId,
      playlistId,
      resolvedTitle,
      sourceUrl,
      undefined,
      videoIds,
      undefined,
      title,
      undefined,
      targetSlot,
    );
    return true;
  }

  // YouTube load from input field
  bus.on('youtube:search-from-input', () => {
    const roomContext = getRoomContext();
    if (
      (roomContext.kind === 'pro' || getState('network.hostConn')) &&
      !hasRoomCapability('media.add')
    ) {
      showRoomCapabilityRequired('media.add');
      return;
    }
    const input = document.getElementById('youtube-url-input');
    if (!input) return;
    searchYouTubeFromInput(input.textContent || '').catch((error) => {
      log.warn('[YouTube] Search submission failed', error);
    });
  });

  bus.on('youtube:load-from-input', () => {
    const roomContext = getRoomContext();
    if (
      (roomContext.kind === 'pro' || getState('network.hostConn')) &&
      !hasRoomCapability('media.add')
    ) {
      showRoomCapabilityRequired('media.add');
      return;
    }
    const input = document.getElementById('youtube-url-input') as HTMLElement | null;
    if (!input) return;
    const rawInput = (input.textContent || '').trim();
    if (!rawInput) {
      showToast(t('youtube.enter_source_toast'));
      return;
    }

    const intent = getYouTubeInputIntent(rawInput);
    let videoId = intent.videoId;
    let playlistId = intent.playlistId;
    let sourceUrl: string;
    let titleText: string;

    if (intent.kind === 'search-query') {
      const selected = getSelectedYouTubeSearchResult(rawInput);
      if (!selected) {
        searchYouTubeFromInput(rawInput).catch((error) => {
          log.warn('[YouTube] Search result submission failed', error);
        });
        return;
      }
      videoId = selected.videoId;
      playlistId = null;
      sourceUrl = selected.url;
      titleText = selected.title || rawInput;
    } else if (intent.kind === 'invalid-url' || intent.kind === 'empty') {
      showToast(t('youtube.invalid_link'));
      return;
    } else {
      playlistId = getAddablePlaylistId(videoId, playlistId);
      // The sheet has already said that it adds only the video.
      if (videoId && playlistId && isPreviewedYouTubePlaylistRefused(playlistId)) playlistId = null;
      // The field can hold words around the link; the row keeps the link.
      sourceUrl = getYouTubeSourceUrl(videoId, playlistId);
      const previewTitle = document.getElementById('youtube-preview-title');
      titleText = previewTitle?.textContent?.trim() || sourceUrl;
    }

    if (!videoId && !playlistId) {
      showToast(t('youtube.invalid_link'));
      return;
    }

    // Read the cache before closing the overlay. Closing aborts in-flight
    // preview work, while completed manifests intentionally remain available
    // through this synchronous cache seam.
    const prefetchedManifest = playlistId ? getPrefetchedYouTubePlaylistManifest(playlistId) : null;

    // Admission belongs before consuming the draft; the queue model's final
    // limit check cannot restore the closed overlay or selected search result.
    if (
      roomContext.kind === 'standard' &&
      !getState('network.hostConn') &&
      !canAppendPlaylistItems()
    ) {
      showToast(t('playlist.queue_full'));
      return;
    }

    // The sheet closes as Cancel closes it (ui/player-controls.ts), which
    // empties the box now. The add goes on in this call stack: iOS starts
    // playback only from inside the press.
    bus.emit('youtube:input-accepted');

    if (requestStandardOperatorYouTubeAdd(sourceUrl, titleText)) return;

    if (playlistId && prefetchedManifest) {
      if (
        _addPrefetchedPlaylistFromGesture(
          playlistId,
          videoId,
          titleText,
          sourceUrl,
          prefetchedManifest,
        )
      ) {
        return;
      }
    }

    // A persistent PRO playlist needs one concrete entry video. Resolve it
    // without borrowing the hidden iframe indexer, which stops active media.
    if (playlistId && _resolveAndAddProPlaylist(playlistId, titleText, sourceUrl, videoId)) {
      return;
    }

    if (playlistId) {
      resolveAndAddStandardPlaylist(playlistId, titleText, sourceUrl, videoId);
      return;
    }
    _addYouTubeToPlaylist(videoId, null, titleText, sourceUrl);
  });

  // YouTube refresh display (from tab switch)
  bus.on('youtube:refresh-display', () => {
    refreshYouTubeDisplay();
  });

  // YouTube set volume (from audio engine). The iframe audio owner writes it
  // through its holds (iframe-audio.ts): volume remains a desired app setting
  // while the persistent iframe is parked or handing off from the silent
  // prime occurrence, so a slider or settings update never physically
  // unmutes offscreen media (the first proven state for the intended next
  // video clears that fence and reapplies the desired volume through
  // audio:apply-youtube-volume). iOS ignores the iframe's software volume in
  // many playback states, but the IFrame API's binary mute state remains
  // effective after audio has been unlocked, so the ordinary MUSIXQUARE mute
  // toggle stays in lockstep with that hard mute. While a start owner holds
  // the hard mute (zero-start warming the next track, for example), only an
  // unmute is deferred; its controller restores the latest desired state
  // pushed here before arming. Once audio restoration begins, direct changes
  // are safe again and are included in the controller's verification poll.
  bus.on('youtube:set-volume', (volumePercent) => {
    if (!Number.isFinite(volumePercent)) return;
    const clampedVolume = Math.max(0, Math.min(100, Math.round(volumePercent)));
    const shouldMute = clampedVolume === 0;
    if (zeroStartFallbackAudioIntent) {
      zeroStartFallbackAudioIntent.muted = shouldMute;
      zeroStartFallbackAudioIntent.volume = clampedVolume;
    }
    const audio = { muted: shouldMute, volume: clampedVolume };
    updateYouTubeZeroStartDesiredAudioState(audio);
    updateProYouTubeAuthorityDesiredAudioState({
      muted: shouldMute || isYouTubePauseGateHeld(),
      volume: clampedVolume,
    });
    applyYouTubeAudio(getYouTubePlayer(), audio, 0);
  });

  // Match the WebAudio output gate: pause feels immediate on the initiating
  // PRO participant without changing iframe playback state before the server's
  // revisioned commit. Volume changes remain stored but cannot open the gate.
  // The gate is part of the desired audio that a PRO authority arm restores
  // after warm-up or failure, so another transition cannot reopen it early.
  bus.on('pro-playback:ui-control-pending', (event) => {
    if (event.kind !== 'pause') return;
    holdYouTubePauseGate(event.token);
    updateProYouTubeAuthorityDesiredAudioState({ muted: true });
    enforceYouTubePauseGate(getYouTubePlayer());
  });

  bus.on('pro-playback:ui-control-settled', (event) => {
    if (event.kind !== 'pause' || !releaseYouTubePauseGate(event.token)) return;
    const audio = readYouTubeAppAudio();
    updateProYouTubeAuthorityDesiredAudioState(audio);
    applyYouTubeAudio(getYouTubePlayer(), audio, 1);
  });

  // YouTube sub-item seek (from playlist-view sub-item click)
  bus.on('youtube:sub-seek', (queueItemId, subIdx) => {
    const requestedTrack = getQueueItemById(queueItemId);
    const requestedVideoId = requestedTrack?.playlistId
      ? (getPlaylistSubItems(requestedTrack)?.ids?.[subIdx] ?? requestedTrack.videoId ?? null)
      : (requestedTrack?.videoId ?? null);
    if (
      routeProPlaybackCommand({
        kind: 'select',
        queueItemId,
        positionSeconds: 0,
        youtubeSubIndex: subIdx,
        youtubeVideoId: requestedVideoId,
      })
    ) {
      return;
    }
    // Route both same-playlist and cross-media selections through playTrack.
    // The old player guard made a YouTube sub-row a no-op while a local file
    // owned playback; its raw load path also bypassed retained iframe fencing.
    // playTrack also keeps the choice while a manual offset edit settles.
    bus.emit('playlist:play-track', queueItemId, subIdx);
  });

  const resolvingStandardSubItems = new Map<QueueItemId, SessionScope>();
  // Populate sub-items when expanding a YouTube playlist entry
  bus.on('youtube:populate-sub-items', (playlistId, queueItemId, opened) => {
    if (!playlistId) return;

    const currentItem = getQueueItemById(queueItemId);

    // A persisted PRO snapshot already supplies the complete immutable list.
    // Refill an evicted title cache from it, never from a retained iframe or
    // another occurrence of the same external playlist.
    if (currentItem?.playlistId === playlistId && currentItem.youtubeVideoIds) {
      const key = getPlaylistSubItemsKey(currentItem)!;
      if (!getState('youtube.subItemsMap')[key]) {
        updateSubItemIds(key, currentItem.youtubeVideoIds, {
          manifestComplete: true,
          titleSourceKey: playlistId,
        });
      }
      fetchPlaylistSubTitles(playlistId, currentItem.youtubeVideoIds, {
        queueItemId,
        ...(opened ? { askServer: true } : {}),
      }).catch((error) => {
        log.warn(`[YouTube] Background title fetch failed for ${playlistId}`, error);
      });
      return;
    }

    if (
      getRoomContext().kind === 'standard' &&
      !getState('network.hostConn') &&
      currentItem?.playlistId === playlistId &&
      getPlaylistSubItems(currentItem)?.manifestComplete !== true
    ) {
      if (resolvingStandardSubItems.has(queueItemId)) return;
      const scope = createStandardPlaylistScope();
      if (scope.aborted) return;
      resolvingStandardSubItems.set(queueItemId, scope);
      scope.own(() => {
        if (resolvingStandardSubItems.get(queueItemId) === scope)
          resolvingStandardSubItems.delete(queueItemId);
      });
      scope.own(
        bus.on('state:playlist.items', () => {
          if (getQueueItemById(queueItemId)?.playlistId !== playlistId) scope.dispose();
        }),
      );
      void resolveCompleteStandardPlaylist(playlistId, scope.signal)
        .then((manifest) => {
          if (scope.aborted || getQueueItemById(queueItemId)?.playlistId !== playlistId) return;
          updateSubItemIds(playlistId, manifest.videoIds, {
            manifestComplete: true,
            titles: manifest.titles,
          });
          for (const message of playlistInfoMessages(
            playlistId,
            manifest.videoIds,
            getState('youtube.subItemsMap')[playlistId]?.titles || [],
          )) {
            broadcast(message);
          }
          bus.emit('youtube:populate-sub-items', playlistId, queueItemId);
        })
        .catch((error) => {
          if (scope.aborted) return;
          log.warn('[YouTube] Complete sub-item acquisition failed:', error);
          // The open list says so too, and offers another try.
          if (!getPlaylistSubItems(currentItem)?.ids.length) setSubItemsLoadError(playlistId, true);
          showToast(t(getPlaylistLookupFailureKey(error)));
        })
        .finally(() => scope.dispose());
      return;
    }

    // 3. Trigger background title fetcher (All roles; a guest defers to the host)
    const currentSubMap = getState('youtube.subItemsMap') || {};
    if (currentSubMap[playlistId]?.ids?.length > 0) {
      fetchPlaylistSubTitles(playlistId, currentSubMap[playlistId].ids).catch((error) => {
        log.warn(`[YouTube] Background title fetch failed for ${playlistId}`, error);
      });
    }

    // 4. Guest: Request info from Host if sub-item data is missing
    const hostConn = getState('network.hostConn');
    if (hostConn) {
      if (
        !currentSubMap[playlistId] ||
        !currentSubMap[playlistId].ids ||
        currentSubMap[playlistId].ids.length === 0
      ) {
        sendToHost({ type: MSG.REQUEST_YOUTUBE_PLAYLIST_INFO, playlistId });
      }
    }
  });

  function addYouTubeLink(url: string, fromChat: boolean, knownTitle?: string): void {
    if (!url) return;

    // Only participants with the explicit media-management capability can
    // mutate either room kind. PRO endpoints intentionally have no hostConn.
    const hostConn = getState('network.hostConn');
    if ((getRoomContext().kind === 'pro' || hostConn) && !hasRoomCapability('media.add')) {
      showRoomCapabilityRequired('media.add');
      return;
    }

    const videoId = extractYouTubeVideoId(url);
    const playlistId = getAddablePlaylistId(videoId, extractYouTubePlaylistId(url));

    if (!videoId && !playlistId) {
      showToast(t('youtube.invalid_link'));
      return;
    }

    // The host answers an administrator's request, and a PRO room its member's.
    if (getRoomContext().kind === 'standard' && !hostConn && !canAppendPlaylistItems()) {
      showToast(t('playlist.queue_full'));
      return;
    }

    if (fromChat) bus.emit('ui:close-chat-drawer');

    const title = knownTitle || url;
    if (requestStandardOperatorYouTubeAdd(url, title)) return;

    if (playlistId && _resolveAndAddProPlaylist(playlistId, title, url, videoId)) return;

    if (playlistId) {
      resolveAndAddStandardPlaylist(playlistId, title, url, videoId);
      return;
    }
    _addYouTubeToPlaylist(videoId, null, title, url);
  }
  bus.on('youtube:load-from-chat', (url, title) => addYouTubeLink(url, true, title));
  bus.on('youtube:queue-video', (videoId) =>
    addYouTubeLink(getYouTubeSourceUrl(videoId, null), false),
  );

  // Host: Send YouTube state to newly connected peer (late-join bootstrap)
  const bootstrapYouTubePeer = (conn: DataConnection): void => {
    if (!conn?.open) return;

    // Only Host bootstraps guests
    const hostConn = getState('network.hostConn');
    if (hostConn) return;

    // The iframe can report transient PLAYING while zero-start is warming it
    // under a hard mute. A late joiner is outside the frozen cohort, so defer
    // its ordinary canonical bootstrap until the short protocol/calibration
    // window ends instead of exposing that transient state.
    if (isYouTubeStartSyncOwned()) {
      const peerId = conn.peer || 'unknown';
      setManagedTimer(
        `yt-zero-start-deferred-bootstrap-${peerId}`,
        () => {
          if (conn.open && getState('network.activeHostConnByPeerId').get(peerId) === conn) {
            bootstrapYouTubePeer(conn);
          }
        },
        100,
      );
      return;
    }

    if (!isPlaybackModeYouTube()) return;

    // seekTo may take a moment to become observable through getCurrentTime().
    // A participant arriving inside that window must not receive a snapshot
    // calculated from the old local position and the new applied offset.
    if (getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER)) {
      const peerId = conn.peer || 'unknown';
      setManagedTimer(
        `yt-late-join-pro-nudge-${peerId}`,
        () => bootstrapYouTubePeer(conn),
        IMMEDIATE_ACTION_COOLDOWN_MS,
      );
      return;
    }

    const queueItemId = getCurrentQueueItemId();
    const item = getQueueItemById(queueItemId);

    if (!item || item.type !== 'youtube') return;

    const player = getYouTubePlayer();

    try {
      let ytTime = 0;
      let ytState = 2; // paused

      try {
        if (player?.getCurrentTime) ytTime = readCanonicalYouTubeTime(player);
        if (player?.getPlayerState) ytState = player.getPlayerState();
      } catch (e) {
        log.debug('[YouTube] late-join state read:', e);
      }

      const currentSubIndex = getState('youtube.currentSubIndex') ?? -1;
      const subIdx = currentSubIndex >= 0 ? currentSubIndex : 0;

      // Single-video bootstrap: resolve the videoId the host is currently
      // playing and send THAT as the videoId. Never send the full ID array
      // as playlistId — the guest must load by videoId only so its native
      // playlist engine stays dormant. The original playlistId (string) is
      // still sent for UI context (so the guest knows this video belongs to
      // a playlist), and the host follows up with YOUTUBE_PLAYLIST_INFO to
      // populate the guest's subItemsMap for navigation.
      const subMap = getState('youtube.subItemsMap') || {};
      const hostIds = subMap[item.playlistId as string]?.ids;
      const selectedVideoId = item.playlistId ? hostIds?.[subIdx] : item.videoId;
      const liveVideoId = player?.getVideoData?.()?.video_id;
      const resolvedVideoId = selectedVideoId || liveVideoId || item.videoId || null;
      const currentVideoId = resolvedVideoId || '';
      if (selectedVideoId && liveVideoId && liveVideoId !== selectedVideoId) {
        // During a switch the iframe still reports the outgoing video, whose
        // position and state say nothing about the selected one. Let the
        // newcomer load it paused now, in time to take part in the start.
        ytTime = 0;
        ytState = 2;
      }
      const autoplay = isYouTubeRoomPlaying(ytState);

      safeSend(conn, {
        type: MSG.YOUTUBE_PLAY,
        videoId: resolvedVideoId,
        // Pass the playlistId string (PL/RD) for UI context only — the guest
        // does NOT load by it. handleYouTubePlay treats videoId as primary
        // when both are present (single-video mode).
        playlistId: item.playlistId || null,
        name: item.name || item.title,
        queueItemId: item.queueItemId,
        autoplay,
        subIndex: subIdx,
      });

      // Also send YOUTUBE_PLAYLIST_INFO so the guest has the sub-items map
      // for navigation (next/prev/sub-seek) and title display.
      const [playlistInfo, ...restOfTitles] =
        item.playlistId && hostIds?.length
          ? playlistInfoMessages(item.playlistId, hostIds, subMap[item.playlistId]?.titles || [])
          : [];
      if (playlistInfo) safeSend(conn, playlistInfo);

      // Send sync frame immediately. Single-video mode means the guest does
      // a quick loadVideoById (no async playlist engine load), so there's no
      // need to delay. Use YOUTUBE_STATE (with hostPlayAt) whenever host is
      // playing — even at ytTime === 0 — so the guest's scheduled play
      // handles pause → seek → timed play correctly for a rendezvous-aligned
      // start. YOUTUBE_SYNC suffices only when host is paused.
      // NOTE: only the late-joining conn receives this — existing guests are
      // NOT disturbed (no broadcast, no host pause).
      if (autoplay) {
        safeSend(conn, {
          type: MSG.YOUTUBE_STATE,
          queueItemId: item.queueItemId,
          state: 1,
          time: ytTime,
          subIndex: subIdx,
          videoId: currentVideoId,
          hostPlayAt: getHostNow() + YT_AUTO_SYNC_MS,
          hostClock: getHostNow(),
        });
        scheduleLateJoinRendezvousSync(conn, item.queueItemId, subIdx, currentVideoId);
      } else {
        // Host paused — simple sync frame is fine
        safeSend(conn, {
          type: MSG.YOUTUBE_SYNC,
          queueItemId: item.queueItemId,
          time: ytTime,
          state: ytState,
          subIndex: subIdx,
          videoId: currentVideoId,
          hostClock: getHostNow(),
        });
      }

      // After what starts the playback: a very long list has many.
      for (const message of restOfTitles) safeSend(conn, message);

      log.debug('[YouTube] Bootstrap: sent YouTube state to new peer');
    } catch (e) {
      log.warn('[YouTube] Bootstrap send failed:', e);
    }
  };
  bus.on('network:peer-connected', bootstrapYouTubePeer);
  bus.on('network:peer-connected', (conn) => {
    const hostConn = getState('network.hostConn');
    if (getYouTubeZeroStartRole() === 'guest' && hostConn === conn && conn.open) {
      advertiseYouTubeZeroStartCapability();
    }
  });
  bus.on('network:peer-connected', (conn) => {
    const pending = pendingReplacementFallback;
    if (!pending || conn.peer !== pending.peerId) return;
    setManagedTimer(
      'yt-zero-start-replacement-fallback',
      () => runPendingReplacementFallback(pending),
      0,
    );
  });
  reconcileZeroStartAuthority();

  log.info('[YouTube] Player initialized');
}

// Player owns these mutable rendezvous seams. Configure the neutral leaf only
// after this module has initialized every backing binding; iframe.ts can then
// consume them without a static back-edge into this coordinator.
configureYouTubePlayerRuntimeHooks({
  cancelPendingAutoSync: cancelYtAutoSync,
  consumePendingAutoSyncOnReady: consumePendingAutoSyncOnReadyOwned,
  getPendingAutoSyncState,
  isYouTubeAutoSyncPending: isYouTubeAutoSyncPendingOwned,
  isYouTubeStartAwaitingCommit: () => isYouTubeZeroStartAwaitingCommit(),
  isStandardHostYouTubePausing,
  isYouTubePlaybackIntended,
  joinLateNamedLive,
});

// The start owners' live queries, which the start ledger calls each time it
// is asked (it keeps no answer of its own); every start-ownership reader asks
// the ledger. An imported query stays behind a closure, so it reads its
// module's live binding at call time and this module still loads where a
// suite mocks that owner module without it.
registerYouTubeStartClaim('standard-run', [
  () => isYouTubeZeroStartInFlight(),
  () => isYouTubeZeroStartProtocolActive(),
  youtubeZeroStartOwnsHardMute,
]);
registerYouTubeStartClaim('standard-recovery', [
  isYouTubeZeroStartExternalFallbackActiveOwned,
  isYouTubeZeroStartExternalFallbackPendingOwned,
]);
registerYouTubeStartClaim('legacy-rendezvous', [isYouTubeAutoSyncPendingOwned]);
registerYouTubeStartClaim('pro-arm', [() => proYouTubeAuthorityOwnsHardMute()]);

// The parking hold the iframe audio owner asks at an app write, which the
// retained player controller answers and enforces with its verified hard
// mute (RO-14, through iframe.ts). Behind closures, like the claims above. A
// start owner's hard mute the owner asks the start ledger itself.
registerYouTubeAudioHolds(
  (player) => isRetainedYouTubePlayerParked(player),
  (player) => ensureRetainedYouTubePlayerHardMuted(player),
);
