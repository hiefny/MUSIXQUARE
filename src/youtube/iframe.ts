/**
 * MUSIXQUARE — YouTube IFrame API
 *
 * Manages: IFrame API script loading, player creation/destruction,
 * player event callbacks, UI update loop, iOS sync overlay,
 * display refresh workaround.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { t } from '../i18n/index.ts';
import { getState, setState } from '../core/state.ts';
import { MSG } from '../core/constants.ts';
import { clearManagedTimer, delay, setManagedTimer, getManagedTimer } from '../core/timers.ts';
import { isBrowserReportedOffline } from '../core/browser-offline.ts';
import { broadcast } from '../network/peer.ts';
import { broadcastSystemMessage } from '../chat/protocol.ts';
import { IS_ANDROID, IS_IOS } from '../core/platform.ts';
import { fmtTime } from '../player/transport.ts';
import { setEngineMode, setYouTubeWrapperParked } from '../player/video.ts';
import {
  commitPlaylistItems,
  getCurrentQueueItemId,
  getQueueItemById,
} from '../player/queue-model.ts';
import {
  claimTrackLoadFailureNotice,
  forgetTrackLoadFailureNotice,
  isTrackLoadFailureNoticed,
} from '../player/track-load-notice.ts';
import { getRoomContext, hasRoomCapability, isStandardRoomMember } from '../rooms/authority.ts';
import { handleProRoomTrackMetadata } from '../pro-room/media-hooks.ts';
import {
  routeProPlaybackCommand,
  type ProPlaybackRoomStart,
} from '../pro-room/playback-authority-hooks.ts';
import { captureProRoomLocalPlaybackTimeline } from '../pro-room/local-playback-timeline.ts';
import {
  isPlaybackModeYouTube,
  isPlaybackPlayingYouTube,
  setPlaybackIdle,
  setPlaybackYouTubePaused,
  setPlaybackYouTubePlaying,
  updatePlaybackTrackDetails,
  updatePlaybackTrackTitle,
} from '../player/ownership.ts';
import {
  getYouTubePlayer,
  setYouTubePlayer,
  markYtPlayerReady,
  isYtPlayerReady,
  getCurrentSessionId,
  incrementSessionId,
  isYtScriptLoading,
  setYtScriptLoading,
  getYtIOSWatchdog,
  setYtIOSWatchdog,
  replaceYtScope,
  getYtScope,
  isYtLoadInProgress,
  setYtLoadInProgress,
  isLocalYouTubePaused,
  isYtIndexing,
  getYtIndexingSession,
  beginYtIndexingSession,
  clearYtIndexingSession,
  isYtPrimed,
  setYtPrimed,
  isYtPriming,
  setYtPriming,
  isYtPrimeReady,
  setYtPrimeReady,
  isYtPrimeBouncePending,
  setYtPrimeBouncePending,
  getYtAutoplayIntent,
  getYtPlayRequest,
  setYtAutoplayIntent,
  getCachedYtDuration,
  setCachedYtDuration,
  getCachedYtPlaylistIdx,
  setCachedYtPlaylistIdx,
  setYouTubeSubIndex,
  updateSubItemIds,
} from './_state.ts';
import { showToast, showLoader } from '../ui/toast.ts';
import { fetchPlaylistSubTitles } from './search.ts';
import { getPlaylistSubItems } from './queue-manifest.ts';
import { forgetRefusedVideos, isEveryTrackRefused, noteRefusedVideo } from './refused-videos.ts';
import { configureYouTubeIframeRuntimeHooks } from './iframe-runtime-bridge.ts';
import {
  guestRendezvousSync,
  isGuestYouTubeTransitionPending,
  resetYouTubeSyncState,
  suppressDriftUntil,
} from './sync.ts';
import {
  afterStandardHostManualOffsetTransaction,
  isStandardHostManualOffsetTransactionPending,
} from './standard-host-manual-offset-gate.ts';
import {
  beginStandardHostYouTubeEndHold,
  clearStandardHostYouTubeEndHold,
  getStandardHostYouTubeAutomaticOffset,
  getYouTubeManualOffsetEndpointIdentity,
  isStandardHostYouTubeEndHoldActive,
  isStandardHostYouTubeLocalStartPending,
  isStandardHostYouTubeManualOffsetEndpoint,
  PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER,
  recordStandardHostYouTubeAutomaticOffset,
  resolveProCoordinatorYouTubeTarget,
  shouldNeutralizeStandardHostYouTubeOffsetAtEnd,
  STANDARD_HOST_YOUTUBE_END_HOLD_TIMER,
  toCanonicalYouTubeTime,
} from './local-offset.ts';
import {
  YouTubeAuthorityArmController,
  type YouTubeAuthorityArmCommitResult,
  type YouTubeAuthorityArmPlayer,
  type YouTubeAuthorityTimingMode,
} from './authority-arm.ts';
import {
  cancelPendingYouTubeStartFromSync,
  consumePendingAutoSyncOnReadyFromIframe,
  isYouTubeAutoSyncPending,
  isYouTubeLoadPaused,
  isYouTubeStartUnderWay,
  joinLateNamedYouTubeLive,
} from './player-runtime-bridge.ts';
import { isYouTubePauseGateHeld, readYouTubeAppAudio } from './iframe-audio.ts';
import {
  observeYouTubeNativeControlState,
  observeYouTubeNativeControlPosition,
  preserveNativeControllerPlayBeforeAutoplayGuard,
} from './native-control-authority.ts';
import { consumeYouTubeStartOwnedState } from './native-control-origin.ts';
import { applyYouTubeCaptionPolicy } from './caption-policy.ts';
import {
  isUnresolvedFreshYouTubeStart,
  isYouTubeLive,
  readYouTubeLiveWindow,
} from './live-start.ts';
import {
  RetainedYouTubePlayerController,
  type RetainedPlayerHandoffRequest,
  type RetainedPlayerSyncHandoffRequest,
} from './retained-player-controller.ts';
import { handleYouTubeZeroStartPlayerState } from './zero-start.ts';
import {
  isYouTubeStartArmBusy,
  isYouTubeStartRecoveryActive,
  isYouTubeStartRoomStateHeld,
} from './start-ownership.ts';
import { getHostNow } from '../network/shared-clock.ts';
import { hiddenPageTimeouts } from '../network/sync-worker.ts';
import {
  UI_LOOP_INTERVAL_MS,
  HEARTBEAT_INTERVAL_MS,
  STATE_BROADCAST_DEDUP_MS,
  LOAD_DRIFT_SUPPRESS_MS,
  IOS_WATCHDOG_MS,
  UNAVAILABLE_STUCK_THRESHOLD_MS,
  SCRIPT_LOAD_TIMEOUT_MS,
  REFRESH_DISPLAY_DELAY_MS,
  GUEST_ENDED_FALLBACK_MS,
  YOUTUBE_PRIME_VIDEO_ID,
  YOUTUBE_PRIME_MODE,
  YOUTUBE_PRIME_BOUNCE_TIMEOUT_MS,
  PLAYLIST_SNAPSHOT_DELAY_MS,
  FIRST_TRACK_FISHER_INTERVAL_MS,
  FIRST_TRACK_FISHER_MAX_POLLS,
  VIDEO_DATA_POLL_EVERY_NTH_TICK,
  DURATION_CACHE_EPSILON,
  PRO_YOUTUBE_BARRIERED_PREPARE_TIMEOUT_MS,
  PRO_YOUTUBE_UNBARRIERED_PREPARE_TIMEOUT_MS,
} from './constants.ts';

import type { PlaylistItem, QueueItemId } from '../types/index.ts';
import type {
  YouTubePlayerInstance,
  YTNamespace,
  YTPlayerConfig,
  YtIndexingSession,
} from './_state.ts';
import type { YouTubeStartClaimKind } from './start-ownership.ts';
declare const YT: YTNamespace;
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
    isYouTubeAPIReady?: boolean;
  }
}

const PRO_TITLE_PERSIST_RETRY_MS = 5_000;
const PRO_TITLE_PERSIST_MAX_ATTEMPTS = 3;
const SAME_VIDEO_OCCURRENCE_HANDOFF_TIMER = 'yt-same-video-occurrence-handoff';
const SAME_VIDEO_OCCURRENCE_PAUSE_POLL_MS = 20;
const SAME_VIDEO_OCCURRENCE_PAUSE_TIMEOUT_MS = 500;
const REUSED_FEEDBACK_TIMEOUT_TIMER = 'yt-reused-feedback-timeout';
const STANDARD_HOST_MANUAL_REPEAT_ONE_TIMER = 'yt-standard-host-manual-repeat-one';
const STANDARD_HOST_MANUAL_REPEAT_ONE_POLL_MS = 100;
const STANDARD_HOST_MANUAL_REPEAT_ONE_METADATA_TIMEOUT_MS = 2_000;
/** UI poll interval while the page is hidden and the player is paused, or
 *  CUED/UNSTARTED without play intent. Any player state or visibility change
 *  restores UI_LOOP_INTERVAL_MS (see paceYouTubeUILoop). */
const UI_LOOP_IDLE_INTERVAL_MS = 2_000;
let guestEndedFallbackGeneration = 0;
let retriedProEndedTimeline: {
  player: YouTubePlayerInstance;
  sessionId: number;
  isCurrent: () => boolean;
} | null = null;
let consumedStandardHostRepeatOneEnd: {
  player: YouTubePlayerInstance;
  sessionId: number;
  queueItemId: QueueItemId | null;
  subIndex: number;
  videoId: string;
} | null = null;

function consumeStandardHostRepeatOneEnd(player: YouTubePlayerInstance, videoId: string): boolean {
  const occurrence = {
    player,
    sessionId: getCurrentSessionId(),
    queueItemId: getCurrentQueueItemId(),
    subIndex: getState('youtube.currentSubIndex') ?? -1,
    videoId,
  };
  const consumed = consumedStandardHostRepeatOneEnd;
  if (
    consumed &&
    consumed.player === occurrence.player &&
    consumed.sessionId === occurrence.sessionId &&
    consumed.queueItemId === occurrence.queueItemId &&
    consumed.subIndex === occurrence.subIndex &&
    consumed.videoId === occurrence.videoId
  )
    return false;
  consumedStandardHostRepeatOneEnd = occurrence;
  return true;
}

function cancelGuestEndedFallback(): void {
  guestEndedFallbackGeneration += 1;
  clearManagedTimer('yt-guest-ended-fallback');
}

function armGuestEndedFallback(player: YouTubePlayerInstance): void {
  cancelGuestEndedFallback();
  const room = getRoomContext();
  const hostConn = getState('network.hostConn');
  const queueItemId = getCurrentQueueItemId();
  const subIndex = getState('youtube.currentSubIndex') ?? -1;
  const videoId = queueItemId ? getExpectedYouTubeVideoId(queueItemId, subIndex) : '';
  if (
    room.kind !== 'standard' ||
    !hostConn ||
    !queueItemId ||
    !videoId ||
    isGuestYouTubeTransitionPending()
  )
    return;
  const generation = guestEndedFallbackGeneration;
  const sessionId = getCurrentSessionId();
  setManagedTimer(
    'yt-guest-ended-fallback',
    () => {
      if (generation !== guestEndedFallbackGeneration) return;
      cancelGuestEndedFallback();
      const currentRoom = getRoomContext();
      if (
        !isPlaybackModeYouTube() ||
        getYouTubePlayer() !== player ||
        getCurrentSessionId() !== sessionId ||
        getState('network.hostConn') !== hostConn ||
        currentRoom.kind !== 'standard' ||
        currentRoom.roomId !== room.roomId ||
        currentRoom.epoch !== room.epoch ||
        getCurrentQueueItemId() !== queueItemId ||
        (getState('youtube.currentSubIndex') ?? -1) !== subIndex ||
        getExpectedYouTubeVideoId(queueItemId, subIndex) !== videoId ||
        isGuestYouTubeTransitionPending()
      )
        return;
      try {
        if (
          player.getPlayerState() !== YT.PlayerState.ENDED ||
          player.getVideoData?.()?.video_id !== videoId
        )
          return;
      } catch {
        return;
      }
      // Only this still-ended occurrence can exhaust its host-wait deadline.
      clearManagedTimer('youtubeUILoop');
      log.debug(
        '[YouTube] Guest: current ended occurrence received no host continuation. Going IDLE',
      );
      setPlaybackIdle();
      bus.emit('youtube:stop-mode');
    },
    GUEST_ENDED_FALLBACK_MS,
  );
}

interface DeferredStandardHostRepeatOne {
  token: number;
  player: YouTubePlayerInstance;
  queueItemId: QueueItemId;
  subIndex: number;
  videoId: string;
  sessionId: number;
  sessionCode: string;
  roomId: string | null;
  roomEpoch: number;
  metadataDeadlineAt: number | null;
}

let deferredStandardHostRepeatOne: DeferredStandardHostRepeatOne | null = null;
let deferredStandardHostRepeatOneToken = 0;

function getExpectedYouTubeVideoId(queueItemId: QueueItemId, subIndex: number): string {
  const item = getQueueItemById(queueItemId);
  if (!item || item.type !== 'youtube') return '';
  if (item.playlistId) {
    const indexedVideoId = getPlaylistSubItems(item)?.ids?.[subIndex];
    if (indexedVideoId) return indexedVideoId;
  }
  return item.videoId || '';
}

function emitRepeatOneAutoPlay(): void {
  bus.emit('youtube:auto-play', {
    targetTime: 0,
    skipSeek: false,
    isTrackTransition: false,
    zeroStart: true,
  });
}

function pollDeferredStandardHostRepeatOne(token: number): void {
  const deferred = deferredStandardHostRepeatOne;
  if (!deferred || deferred.token !== token) return;

  const room = getRoomContext();
  const hardIdentityMatches =
    isPlaybackModeYouTube() &&
    room.kind === 'standard' &&
    room.roomId === deferred.roomId &&
    room.epoch === deferred.roomEpoch &&
    !getState('network.hostConn') &&
    !isStandardRoomMember() &&
    getState('playlist.repeatMode') === 2 &&
    getCurrentSessionId() === deferred.sessionId &&
    getState('network.sessionCode') === deferred.sessionCode &&
    getYouTubePlayer() === deferred.player &&
    getCurrentQueueItemId() === deferred.queueItemId &&
    (getState('youtube.currentSubIndex') ?? -1) === deferred.subIndex &&
    getExpectedYouTubeVideoId(deferred.queueItemId, deferred.subIndex) === deferred.videoId;
  if (!hardIdentityMatches) {
    deferredStandardHostRepeatOne = null;
    log.debug('[YouTube] Dropping deferred repeat-one: source media identity changed');
    return;
  }

  if (isStandardHostManualOffsetTransactionPending()) {
    afterStandardHostManualOffsetTransaction(() => pollDeferredStandardHostRepeatOne(token));
    return;
  }

  let liveVideoId = '';
  try {
    if (deferred.player.getPlayerState() !== YT.PlayerState.ENDED) {
      deferredStandardHostRepeatOne = null;
      return;
    }
    liveVideoId = deferred.player.getVideoData?.()?.video_id || '';
  } catch {
    // A transient iframe metadata gap stays behind the transaction fence.
  }

  if (liveVideoId && liveVideoId !== deferred.videoId) {
    deferredStandardHostRepeatOne = null;
    log.debug('[YouTube] Dropping deferred repeat-one: live video identity changed');
    return;
  }

  if (!liveVideoId) {
    deferred.metadataDeadlineAt ??=
      Date.now() + STANDARD_HOST_MANUAL_REPEAT_ONE_METADATA_TIMEOUT_MS;
    if (Date.now() >= deferred.metadataDeadlineAt) {
      deferredStandardHostRepeatOne = null;
      return;
    }
    setManagedTimer(
      STANDARD_HOST_MANUAL_REPEAT_ONE_TIMER,
      () => pollDeferredStandardHostRepeatOne(token),
      STANDARD_HOST_MANUAL_REPEAT_ONE_POLL_MS,
    );
    return;
  }

  deferredStandardHostRepeatOne = null;
  emitRepeatOneAutoPlay();
}

function restartRepeatOneAfterStandardHostManualOffsetSettles(player: YouTubePlayerInstance): void {
  if (!isStandardHostManualOffsetTransactionPending()) {
    deferredStandardHostRepeatOne = null;
    clearManagedTimer(STANDARD_HOST_MANUAL_REPEAT_ONE_TIMER);
    emitRepeatOneAutoPlay();
    return;
  }

  const queueItemId = getCurrentQueueItemId();
  const subIndex = getState('youtube.currentSubIndex') ?? -1;
  const videoId = queueItemId ? getExpectedYouTubeVideoId(queueItemId, subIndex) : '';
  if (!queueItemId || !videoId) return;

  const token = ++deferredStandardHostRepeatOneToken;
  const room = getRoomContext();
  deferredStandardHostRepeatOne = {
    token,
    player,
    queueItemId,
    subIndex,
    videoId,
    sessionId: getCurrentSessionId(),
    sessionCode: getState('network.sessionCode'),
    roomId: room.roomId,
    roomEpoch: room.epoch,
    metadataDeadlineAt: null,
  };
  afterStandardHostManualOffsetTransaction(() => pollDeferredStandardHostRepeatOne(token));
}
/**
 * A persistent iframe cannot distinguish two queue occurrences that point to
 * the same YouTube video: cueVideoById(sameId) may be coalesced and any late
 * CUED event is indistinguishable from the outgoing occurrence. Keep the
 * exact load generation here so playlist.ts can hand the freshly armed
 * zero-start intent directly to the rendezvous owner without waiting for an
 * iframe event that may never arrive.
 */
let pendingSameVideoOccurrenceRestart: {
  sessionId: number;
  queueItemId: QueueItemId | null;
  videoId: string;
  handoffRequested: boolean;
  handoffDeadlineAt: number;
} | null = null;
let preparedSameVideoOccurrenceRestart: {
  player: YouTubePlayerInstance;
  queueItemId: QueueItemId;
  videoId: string;
} | null = null;

/**
 * The controller owns every retained-player phase, generation, and confirmation
 * timer. Player creation and normal state/UI callbacks stay in this module.
 */
const retainedPlayerController = new RetainedYouTubePlayerController({
  loadTarget({ videoId, playlistId, autoplay, subIndex }) {
    createYouTubePlayer(videoId, playlistId, autoplay, subIndex);
  },
  dispatchStableState(player, state) {
    onYouTubePlayerStateChange({ data: state, target: player });
  },
  invalidateDurationCache() {
    invalidateYtDurationCache();
  },
  hideSyncOverlay() {
    showYouTubeSyncOverlay(false);
    setYtIOSWatchdog(null);
  },
  finalizeDestroy({ resetHost, recreatePrime }) {
    if (resetHost) {
      const container = document.getElementById('youtube-player-container');
      if (container) resetYouTubePlayerHost(container);
      bus.emit('youtube:zero-start-readiness-changed');
    }
    if (recreatePrime) precreateYouTubePlayer();
  },
});

function sanitizeRetainedPlaylistIndex(subIndex: number): number {
  return retainedPlayerController.sanitizePlaylistIndex(subIndex);
}

function resolveRetainedCommandPlaylistId(
  videoId: string | null,
  playlistId: string | null,
  indexingRequested: boolean,
): string | null {
  return retainedPlayerController.resolveCommandPlaylistId(videoId, playlistId, indexingRequested);
}

function armRetainedPlayerHandoff(
  player: YouTubePlayerInstance | null,
  request: RetainedPlayerHandoffRequest,
): 'ready' | 'deferred' | 'rebuilt' {
  return retainedPlayerController.armHandoff(player, request);
}

function markRetainedPlayerLoadCommand(
  player: YouTubePlayerInstance,
  videoId: string | null,
  playlistId: string | null,
  subIndex: number,
  releaseLoadInProgressOnTargetProof: boolean,
): boolean {
  return retainedPlayerController.markLoadCommand(
    player,
    videoId,
    playlistId,
    subIndex,
    releaseLoadInProgressOnTargetProof,
  );
}

export function ensureRetainedYouTubePlayerHardMuted(player: YouTubePlayerInstance): boolean {
  return retainedPlayerController.ensureHardMuted(player);
}

function shouldIgnoreRetainedPlayerCallback(
  player: YouTubePlayerInstance,
  state?: number,
): boolean {
  return retainedPlayerController.shouldIgnoreCallback(player, state);
}

/** Whether volume policy must keep this exact inactive/handoff player muted. */
export function isRetainedYouTubePlayerParked(player: YouTubePlayerInstance | null): boolean {
  return retainedPlayerController.isParked(player);
}

function isRetainedPlayerTargetHandoffPending(player: YouTubePlayerInstance | null): boolean {
  return retainedPlayerController.isTargetHandoffPending(player);
}

function rebindRetainedPlayerActiveTargetToVideo(
  player: YouTubePlayerInstance,
  videoId: string,
): void {
  retainedPlayerController.rebindActiveTargetToVideo(player, videoId);
}

/**
 * Move an exact retained player away from room media before its iframe is
 * hidden. Muting still precedes every asynchronous player command.
 */
export function parkRetainedYouTubePlayer(player: YouTubePlayerInstance): boolean {
  return retainedPlayerController.park(player);
}

/** Release parking metadata when stopYouTubeMode destroys the exact player. */
export function forgetRetainedYouTubePlayer(player: YouTubePlayerInstance): void {
  retainedPlayerController.forget(player);
}

function routeCurrentProYouTubeObservation(kind: 'ended' | 'unavailable'): boolean {
  const queueItemId = getCurrentQueueItemId();
  if (!queueItemId) return false;
  const player = getYouTubePlayer();
  const youtubeSubIndex = getState('youtube.currentSubIndex') ?? 0;
  let positionSeconds = 0;
  let durationSeconds: number | null = null;
  let youtubeVideoId: string | null = null;
  try {
    positionSeconds = Math.max(0, player?.getCurrentTime?.() || 0);
    const observedDuration = player?.getDuration?.();
    // A live's length is only how long it has run, and its room follows a few
    // seconds behind it: the server judges its end without one.
    durationSeconds =
      typeof observedDuration === 'number' &&
      Number.isFinite(observedDuration) &&
      observedDuration > 0 &&
      !_ifr.liveStreamToastShown &&
      !(player && isYouTubeLive(player))
        ? observedDuration
        : null;
    youtubeVideoId = player?.getVideoData?.()?.video_id || null;
  } catch {
    /* fall through to the canonical queue occurrence identity below */
  }
  if (!youtubeVideoId) {
    const item = getQueueItemById(queueItemId);
    if (item?.type === 'youtube') {
      youtubeVideoId = item.playlistId
        ? getPlaylistSubItems(item)?.ids?.[youtubeSubIndex] || null
        : item.videoId;
    }
  }
  return routeProPlaybackCommand({
    kind,
    queueItemId,
    positionSeconds,
    observedPositionSeconds: positionSeconds,
    durationSeconds,
    mediaKind: 'youtube',
    youtubeSubIndex,
    youtubeVideoId,
  });
}

function retryProEndedAtCanonicalBoundary(
  player: YouTubePlayerInstance,
  localTime: number,
  duration: number,
): void {
  if (
    getRoomContext().kind !== 'pro' ||
    isLocalYouTubePaused() ||
    !hasRoomCapability('playback.control') ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    localTime < duration - 0.05
  )
    return;
  const timeline = captureProRoomLocalPlaybackTimeline();
  if (
    !timeline?.playing ||
    !timeline.isCurrent() ||
    timeline.positionSeconds < duration ||
    timeline.queueItemId !== getCurrentQueueItemId() ||
    timeline.subIndex !== (getState('youtube.currentSubIndex') ?? 0) ||
    timeline.videoId !== player.getVideoData?.()?.video_id
  )
    return;
  const sessionId = getCurrentSessionId();
  if (
    retriedProEndedTimeline?.player === player &&
    retriedProEndedTimeline.sessionId === sessionId &&
    retriedProEndedTimeline.isCurrent()
  )
    return;
  // A positive personal offset can end the iframe before the server accepts
  // ENDED. That event will not fire again when canonical time catches up.
  // Retry once for this exact applied revision; a late response cannot create
  // another request on every UI tick, or advance a successor occurrence.
  retriedProEndedTimeline = { player, sessionId, isCurrent: timeline.isCurrent };
  routeCurrentProYouTubeObservation('ended');
}

interface StandardHostAutomaticEnd {
  player: YouTubePlayerInstance;
  sessionId: number;
  endpoint: string | null;
  queueItemId: string | null;
  subIndex: number;
  videoId: string;
  phase: 'holding' | 'releasing' | 'consumed';
}

let standardHostAutomaticEnd: StandardHostAutomaticEnd | null = null;

function clearStandardHostAutomaticEnd(): void {
  standardHostAutomaticEnd = null;
  clearStandardHostYouTubeEndHold();
}

function isCurrentStandardHostAutomaticEnd(end: StandardHostAutomaticEnd): boolean {
  try {
    return (
      standardHostAutomaticEnd === end &&
      getYouTubePlayer() === end.player &&
      getCurrentSessionId() === end.sessionId &&
      getYouTubeManualOffsetEndpointIdentity() === end.endpoint &&
      isStandardHostYouTubeManualOffsetEndpoint() &&
      isPlaybackPlayingYouTube() &&
      getCurrentQueueItemId() === end.queueItemId &&
      (getState('youtube.currentSubIndex') ?? -1) === end.subIndex &&
      end.player.getVideoData?.()?.video_id === end.videoId &&
      end.player.getPlayerState() === YT.PlayerState.ENDED
    );
  } catch {
    return false;
  }
}

/** Drain this speaker's output lead without retiring the room timeline early. */
function consumeStandardHostAutomaticEnd(
  player: YouTubePlayerInstance,
  canonicalTime: number,
  duration: number,
): boolean {
  const previous = standardHostAutomaticEnd;
  if (previous) {
    if (!isCurrentStandardHostAutomaticEnd(previous)) clearStandardHostAutomaticEnd();
    else if (previous.phase === 'releasing') {
      previous.phase = 'consumed';
      return false;
    } else if (previous.phase === 'consumed' || isStandardHostYouTubeEndHoldActive()) {
      return true;
    } else clearStandardHostAutomaticEnd();
  }
  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    getStandardHostYouTubeAutomaticOffset() <= 0 ||
    canonicalTime >= duration - 0.001
  )
    return false;
  const end: StandardHostAutomaticEnd = {
    player,
    sessionId: getCurrentSessionId(),
    endpoint: getYouTubeManualOffsetEndpointIdentity(),
    queueItemId: getCurrentQueueItemId(),
    subIndex: getState('youtube.currentSubIndex') ?? -1,
    videoId: player.getVideoData?.()?.video_id || '',
    phase: 'holding',
  };
  standardHostAutomaticEnd = end;
  beginStandardHostYouTubeEndHold(canonicalTime, duration, () =>
    isCurrentStandardHostAutomaticEnd(end),
  );
  const release = (): void => {
    if (end.phase !== 'holding') return;
    if (!isCurrentStandardHostAutomaticEnd(end) || !isStandardHostYouTubeEndHoldActive()) {
      if (standardHostAutomaticEnd === end) clearStandardHostAutomaticEnd();
      return;
    }
    const remainingMs =
      (duration - toCanonicalYouTubeTime(player.getCurrentTime(), duration)) * 1000;
    if (remainingMs > 1) {
      setManagedTimer(STANDARD_HOST_YOUTUBE_END_HOLD_TIMER, release, Math.ceil(remainingMs));
      return;
    }
    clearStandardHostYouTubeEndHold();
    recordStandardHostYouTubeAutomaticOffset(0);
    setState('sync.youtubeCoordinatorAppliedOffset', 0);
    end.phase = 'releasing';
    onYouTubePlayerStateChange({ data: YT.PlayerState.ENDED, target: player });
  };
  setManagedTimer(
    STANDARD_HOST_YOUTUBE_END_HOLD_TIMER,
    release,
    Math.ceil((duration - canonicalTime) * 1000),
  );
  return true;
}

function clearSameVideoOccurrenceRestart(): void {
  pendingSameVideoOccurrenceRestart = null;
  clearManagedTimer(SAME_VIDEO_OCCURRENCE_HANDOFF_TIMER);
}

function releaseSameVideoOccurrenceRestart(
  restart: NonNullable<typeof pendingSameVideoOccurrenceRestart>,
): void {
  if (pendingSameVideoOccurrenceRestart !== restart) return;
  pendingSameVideoOccurrenceRestart = null;
  clearManagedTimer(SAME_VIDEO_OCCURRENCE_HANDOFF_TIMER);
  if (restart.sessionId === getCurrentSessionId()) setYtLoadInProgress(false);
}

function isCurrentSameVideoOccurrenceRestart(
  restart: NonNullable<typeof pendingSameVideoOccurrenceRestart>,
): boolean {
  return (
    pendingSameVideoOccurrenceRestart === restart &&
    restart.sessionId === getCurrentSessionId() &&
    restart.queueItemId === getCurrentQueueItemId()
  );
}

function completeSameVideoOccurrenceHandoff(
  restart: NonNullable<typeof pendingSameVideoOccurrenceRestart>,
): boolean {
  if (!isCurrentSameVideoOccurrenceRestart(restart)) return false;
  const pending = consumePendingAutoSyncOnReadyFromIframe();
  if (!pending || (pending.videoId && pending.videoId !== restart.videoId)) {
    releaseSameVideoOccurrenceRestart(restart);
    return false;
  }

  clearSameVideoOccurrenceRestart();
  settleReusedCallbackSelection(getYouTubePlayer());
  setYtLoadInProgress(false);
  bus.emit('youtube:auto-play', pending);
  return true;
}

function continueSameVideoOccurrenceHandoff(
  restart: NonNullable<typeof pendingSameVideoOccurrenceRestart>,
): void {
  if (!isCurrentSameVideoOccurrenceRestart(restart) || !restart.handoffRequested) {
    releaseSameVideoOccurrenceRestart(restart);
    return;
  }

  const player = getYouTubePlayer();
  if (!player) {
    releaseSameVideoOccurrenceRestart(restart);
    return;
  }
  let state = -1;
  try {
    state = player.getPlayerState?.() ?? -1;
  } catch {
    // The bounded retry below owns recovery from a transient unreadable state.
  }

  if (state === 0 || state === 2 || state === 5 || Date.now() >= restart.handoffDeadlineAt) {
    completeSameVideoOccurrenceHandoff(restart);
    return;
  }

  try {
    player.pauseVideo?.();
  } catch {
    // The timeout still hands control to zero-start, whose hard-mute/load path
    // has its own bounded failure recovery.
  }
  setManagedTimer(
    SAME_VIDEO_OCCURRENCE_HANDOFF_TIMER,
    () => continueSameVideoOccurrenceHandoff(restart),
    SAME_VIDEO_OCCURRENCE_PAUSE_POLL_MS,
  );
}
const persistedResolvedTitleByQueueItem = new Map<
  QueueItemId,
  {
    authorityIdentity: string;
    writeIdentity: string;
    attemptedAtMs: number;
    attempts: number;
  }
>();
const PERSISTED_TITLE_ATTEMPT_MAX_ITEMS = 256;

/** A save handed to the room tells nothing of its failure. Tries that ran out
 *  while the connection was down count again once it is back. */
export function resetPersistedTitleAttempts(): void {
  persistedResolvedTitleByQueueItem.clear();
}

function rememberPersistedTitleAttempt(
  queueItemId: QueueItemId,
  attempt: {
    authorityIdentity: string;
    writeIdentity: string;
    attemptedAtMs: number;
    attempts: number;
  },
): void {
  // Map insertion order gives us a tiny LRU without another long-lived index.
  // Refreshing an existing item moves it to the back; deleted/old queue items
  // can therefore never accumulate for the lifetime of a persistent iframe.
  persistedResolvedTitleByQueueItem.delete(queueItemId);
  persistedResolvedTitleByQueueItem.set(queueItemId, attempt);
  while (persistedResolvedTitleByQueueItem.size > PERSISTED_TITLE_ATTEMPT_MAX_ITEMS) {
    const oldest = persistedResolvedTitleByQueueItem.keys().next().value as QueueItemId | undefined;
    if (oldest === undefined) break;
    persistedResolvedTitleByQueueItem.delete(oldest);
  }
}

/** Whether a track is still named by its video ID or the link it was added from. */
function isPlaceholderYouTubeName(name: string, item: PlaylistItem, videoId: string): boolean {
  if (name === videoId) return true;
  // The title of one video is not the title of a playlist link.
  return !item.playlistId && name.includes('/') && name.includes(videoId) && !/\s/u.test(name);
}

function persistResolvedProYouTubeTitle(
  queueItemId: QueueItemId | null,
  videoId: string,
  resolvedTitle: string,
): boolean {
  if (!queueItemId) return false;

  const roomContext = getState('room.context');
  // The room lets only its owner change a track that is already listed.
  if (roomContext.kind !== 'pro' || !hasRoomCapability('room.configure')) return false;

  const item = getQueueItemById(queueItemId);
  if (!item || item.type !== 'youtube' || item.videoId !== videoId) {
    persistedResolvedTitleByQueueItem.delete(queueItemId);
    return false;
  }

  const name = item.name.trim();
  const title = item.title?.trim();
  const isPlaceholder = (value: string): boolean => isPlaceholderYouTubeName(value, item, videoId);
  if (!isPlaceholder(name) || (title !== undefined && !isPlaceholder(title))) {
    persistedResolvedTitleByQueueItem.delete(queueItemId);
    return false;
  }

  const nextTitle = resolvedTitle.trim();
  if (!nextTitle || nextTitle === videoId || nextTitle === name) return false;
  const authorityIdentity = `${roomContext.roomId ?? ''}\n${roomContext.epoch}\n${roomContext.coordinatorId ?? ''}`;
  const writeIdentity = `${videoId}\n${nextTitle}`;
  const nowMs = Date.now();
  const previousAttempt = persistedResolvedTitleByQueueItem.get(queueItemId);
  const isSameAttemptSeries =
    previousAttempt?.authorityIdentity === authorityIdentity &&
    previousAttempt.writeIdentity === writeIdentity;
  if (isSameAttemptSeries) {
    if (previousAttempt.attempts >= PRO_TITLE_PERSIST_MAX_ATTEMPTS) return false;
    if (
      nowMs >= previousAttempt.attemptedAtMs &&
      nowMs - previousAttempt.attemptedAtMs < PRO_TITLE_PERSIST_RETRY_MS
    ) {
      return false;
    }
  }

  const accepted = handleProRoomTrackMetadata(queueItemId, {
    name: nextTitle,
    title: nextTitle,
  });
  if (accepted) {
    rememberPersistedTitleAttempt(queueItemId, {
      authorityIdentity,
      writeIdentity,
      attemptedAtMs: nowMs,
      attempts: isSameAttemptSeries ? previousAttempt.attempts + 1 : 1,
    });
  }
  return accepted;
}

export const persistResolvedProYouTubeTitleForTests = persistResolvedProYouTubeTitle;

/** Name a track whose title lookup never answered by the title it plays with. */
function persistResolvedYouTubeTitle(
  queueItemId: QueueItemId | null,
  videoId: string,
  resolvedTitle: string,
): void {
  if (getRoomContext().kind === 'pro') {
    persistResolvedProYouTubeTitle(queueItemId, videoId, resolvedTitle);
    return;
  }
  const title = resolvedTitle.trim();
  const item = getQueueItemById(queueItemId);
  if (
    !title ||
    title === videoId ||
    title === item?.name ||
    item?.type !== 'youtube' ||
    item.videoId !== videoId ||
    !isPlaceholderYouTubeName(item.name.trim(), item, videoId)
  ) {
    return;
  }
  const snapshot = commitPlaylistItems(
    getState('playlist.items').map((candidate) =>
      candidate.queueItemId === queueItemId ? { ...candidate, name: title, title } : candidate,
    ),
  );
  broadcast({ type: MSG.PLAYLIST_UPDATE, ...snapshot });
}
export const persistResolvedYouTubeTitleForTests = persistResolvedYouTubeTitle;

function resetYouTubePlayerHost(container: HTMLElement): void {
  const playerHost = document.createElement('div');
  playerHost.id = 'youtube-player';
  container.replaceChildren(playerHost);
}

type YouTubeApiReadyTask = {
  onReady: () => void;
  onError?: (reason: 'error' | 'timeout') => void;
};

type YouTubeApiLoadAttempt = {
  id: number;
  script: HTMLScriptElement;
  /** The player code the first file inserts and loads by itself. */
  widgetScript: HTMLScriptElement | null;
  tasks: YouTubeApiReadyTask[];
  timeoutId: number;
  scriptLoaded: boolean;
  settled: boolean;
  onLoad: () => void;
  onError: () => void;
};

let _ytApiLoadAttempt: YouTubeApiLoadAttempt | null = null;
let _ytApiLoadAttemptId = 0;

function settleYouTubeApiLoadAttempt(
  attempt: YouTubeApiLoadAttempt,
  outcome: 'ready' | 'error' | 'timeout',
): void {
  if (_ytApiLoadAttempt !== attempt || attempt.settled) return;
  attempt.settled = true;
  window.clearTimeout(attempt.timeoutId);
  attempt.script.removeEventListener('load', attempt.onLoad);
  attempt.script.removeEventListener('error', attempt.onError);
  attempt.widgetScript?.removeEventListener('error', attempt.onError);
  if (outcome !== 'ready') attempt.script.remove();
  _ytApiLoadAttempt = null;
  setYtScriptLoading(false);

  const tasks = attempt.tasks.splice(0);
  if (outcome === 'ready') {
    window.isYouTubeAPIReady = true;
    for (const task of tasks) task.onReady();
    return;
  }

  window.isYouTubeAPIReady = false;
  for (const task of tasks) task.onError?.(outcome);
}

function handleYouTubeIframeApiReady(): void {
  const attempt = _ytApiLoadAttempt;
  // The API invokes this global callback once its second file, the player
  // code, has run. Wait for this attempt's own load boundary so a late
  // callback from a timed-out predecessor cannot flush a retry's task queue.
  if (!attempt || !attempt.scriptLoaded || !window.YT?.Player) return;
  settleYouTubeApiLoadAttempt(attempt, 'ready');
}

function armYouTubeApiLoadTimeout(attempt: YouTubeApiLoadAttempt): void {
  window.clearTimeout(attempt.timeoutId);
  attempt.timeoutId = window.setTimeout(() => {
    if (_ytApiLoadAttempt !== attempt || attempt.settled) return;
    log.warn(`[YouTube] API script load attempt ${attempt.id} timed out`);
    settleYouTubeApiLoadAttempt(attempt, 'timeout');
  }, SCRIPT_LOAD_TIMEOUT_MS);
}

/**
 * Fetch the player code while the person is still choosing a video. A failure
 * stays silent: the video's own load starts the request again and reports it.
 */
export function preloadYouTubeApi(): void {
  if (!window.YT?.Player && !_ytApiLoadAttempt) runWhenYouTubeApiReady();
}

function runWhenYouTubeApiReady(
  onReady?: () => void,
  onError?: (reason: 'error' | 'timeout') => void,
): void {
  if (window.YT?.Player) {
    const pendingAttempt = _ytApiLoadAttempt;
    if (pendingAttempt) settleYouTubeApiLoadAttempt(pendingAttempt, 'ready');
    onReady?.();
    return;
  }

  const tasks = onReady ? [{ onReady, onError }] : [];
  if (_ytApiLoadAttempt) {
    // The attempt object is authoritative; heal an independently-reset UI
    // flag instead of allowing observers to report that its request is idle.
    if (!isYtScriptLoading()) setYtScriptLoading(true);
    // The first video to join a preload gets the whole time limit, not what
    // the preload left of it.
    if (!_ytApiLoadAttempt.tasks.length) armYouTubeApiLoadTimeout(_ytApiLoadAttempt);
    _ytApiLoadAttempt.tasks.push(...tasks);
    return;
  }

  if (isYtScriptLoading()) {
    // A true flag without an owned attempt cannot ever settle. Reconcile it
    // before replacing any poisoned/untracked script node below.
    setYtScriptLoading(false);
  }

  // An untracked node may be a prior attempt whose load/error event already
  // fired, or an old page version left alive by HMR. It cannot provide a fresh
  // completion signal, so replace it instead of waiting forever.
  document
    .querySelectorAll<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"], script[src*="/www-widgetapi"]',
    )
    .forEach((script) => script.remove());
  // The first file marks window.YT as loading and never requests the player
  // code again while that mark is there, so a half-loaded namespace has to go
  // too. It is a global `var`, which cannot be deleted. Code that still
  // arrives from the old request defines YT.Player by itself and is used.
  if (window.YT) window.YT = undefined;

  setYtScriptLoading(true);
  window.isYouTubeAPIReady = false;
  window.onYouTubeIframeAPIReady = handleYouTubeIframeApiReady;
  const tag = document.createElement('script');
  tag.src = 'https://www.youtube.com/iframe_api';
  tag.async = true;
  const attempt: YouTubeApiLoadAttempt = {
    id: ++_ytApiLoadAttemptId,
    script: tag,
    widgetScript: null,
    tasks,
    timeoutId: 0,
    scriptLoaded: false,
    settled: false,
    onLoad: () => undefined,
    onError: () => undefined,
  };
  attempt.onLoad = () => {
    if (_ytApiLoadAttempt !== attempt || attempt.settled) return;
    attempt.scriptLoaded = true;
    log.debug('[YouTube] API script loaded');
    if (window.YT?.Player) {
      settleYouTubeApiLoadAttempt(attempt, 'ready');
      return;
    }
    // Losing the player code fails the attempt at once, as losing the first
    // file does, instead of leaving it to the time limit.
    attempt.widgetScript = document.querySelector('script[src*="/www-widgetapi"]');
    attempt.widgetScript?.addEventListener('error', attempt.onError);
  };
  attempt.onError = () => {
    if (_ytApiLoadAttempt !== attempt || attempt.settled) return;
    log.error('[YouTube] Failed to load API script');
    settleYouTubeApiLoadAttempt(attempt, 'error');
  };
  armYouTubeApiLoadTimeout(attempt);
  _ytApiLoadAttempt = attempt;
  tag.addEventListener('load', attempt.onLoad);
  tag.addEventListener('error', attempt.onError);
  document.head.appendChild(tag);
}

function ensureYouTubePlayerContainer(): HTMLElement | null {
  const wrapper = document.querySelector('.video-wrapper');
  if (!wrapper) {
    log.warn('[YouTube] .video-wrapper not found');
    return null;
  }

  let container = document.getElementById('youtube-player-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'youtube-player-container';
    container.style.cssText = 'width:100%; height:100%; position:relative;';
    wrapper.appendChild(container);
  }

  if (!container.querySelector('#youtube-player')) {
    resetYouTubePlayerHost(container);
  }

  return container;
}

function hideYouTubeContainerResident(container: HTMLElement): void {
  const wrapper = container.closest('.video-wrapper') as HTMLElement | null;
  if (wrapper) {
    wrapper.style.display = 'flex';
    wrapper.style.position = 'fixed';
    wrapper.style.left = '-9999px';
    wrapper.style.top = '0';
    wrapper.style.width = '1px';
    wrapper.style.height = '1px';
    wrapper.style.maxWidth = 'none';
    wrapper.style.margin = '0';
    wrapper.style.opacity = '0';
    wrapper.style.visibility = 'visible';
    wrapper.style.pointerEvents = 'none';
    wrapper.style.overflow = 'hidden';
    // The iOS pre-created player parks here while playback.mode is still
    // null, before the mode listener in player/video.ts can run.
    setYouTubeWrapperParked(wrapper, true);
  }

  container.style.display = 'block';
  container.style.opacity = '0';
  container.style.pointerEvents = 'none';
  container.style.position = 'relative';
  container.style.left = '';
  container.style.top = '';
  container.style.width = '1px';
  container.style.height = '1px';
  container.style.overflow = 'hidden';
}

/**
 * Keep the timers and side effects required by an ACTIVE YouTube player in
 * one place. A freshly-created iframe reaches this through onPlayerReady,
 * while the persistent iOS iframe reaches it immediately after a successful
 * loadVideoById/loadPlaylist call (onPlayerReady does not fire again when an
 * existing YT.Player instance is reused).
 *
 * stopYouTubeMode is the matching deactivation owner: it clears both loops.
 * This symmetry is important for persistent players because the player
 * instance can outlive several playback modes and even room sessions.
 */
function startYouTubeHostHeartbeat(): void {
  if (getState('room.context').kind === 'pro') {
    clearManagedTimer('youtubeSyncLoop');
    return;
  }
  setManagedTimer(
    'youtubeSyncLoop',
    () => {
      bus.emit('youtube:broadcast-sync');
    },
    HEARTBEAT_INTERVAL_MS,
    { interval: true },
  );
}

/** Period of the armed youtubeUILoop interval. */
let uiLoopIntervalMs = UI_LOOP_INTERVAL_MS;

function armYouTubeUILoop(intervalMs: number): void {
  uiLoopIntervalMs = intervalMs;
  setManagedTimer('youtubeUILoop', updateYouTubeUI, intervalMs, { interval: true });
}

/**
 * Re-arm a running UI loop at the normal cadence, or at the idle one when
 * `idle`. Every player state and visibility change calls this with no
 * argument, so the next tick re-decides at the normal cadence. A stopped
 * loop stays stopped; only its owners arm it.
 */
export function paceYouTubeUILoop(idle = false): void {
  const intervalMs = idle ? UI_LOOP_IDLE_INTERVAL_MS : UI_LOOP_INTERVAL_MS;
  if (intervalMs !== uiLoopIntervalMs && getManagedTimer('youtubeUILoop')) {
    armYouTubeUILoop(intervalMs);
  }
}

function ensureYouTubePlaybackRuntime(): void {
  if (!isPlaybackModeYouTube()) return;

  if (!getManagedTimer('youtubeUILoop')) armYouTubeUILoop(UI_LOOP_INTERVAL_MS);

  const hostConn = getState('network.hostConn');
  if (getState('room.context').kind === 'pro') {
    // PRO playback converges through the server authority runtime. Every PRO
    // endpoint intentionally has hostConn=null, so treating it as a legacy
    // host would create a periodic broadcast with no authoritative consumer.
    clearManagedTimer('youtubeSyncLoop');
  } else if (!hostConn) {
    if (!getManagedTimer('youtubeSyncLoop')) startYouTubeHostHeartbeat();
  } else {
    // A retained iframe can cross a leave/rejoin role change. Never let a
    // former host's broadcaster survive after the same page becomes a guest.
    clearManagedTimer('youtubeSyncLoop');
  }

  // A retained target remains physically hard-muted until two identity/state
  // samples pass its occurrence fence. The handoff owner emits this event once
  // it moves to active-target; emitting here would invite an early unmute path.
  if (!isRetainedPlayerTargetHandoffPending(getYouTubePlayer())) {
    bus.emit('audio:apply-youtube-volume');
  }
}

/** Re-arm a missing host heartbeat from the independently-owned UI loop. */
function healYouTubeHostHeartbeat(): void {
  if (getState('room.context').kind === 'pro') {
    clearManagedTimer('youtubeSyncLoop');
    return;
  }
  if (getState('network.hostConn') || getManagedTimer('youtubeSyncLoop')) return;
  startYouTubeHostHeartbeat();
  log.warn('[YouTube] Host heartbeat was missing; restarted from the UI runtime');
}

const LIVE_DURATION_GROWTH_MIN_SEC = 0.2;
const LIVE_DURATION_GROWTH_FRAMES = 3;
// How long the live stream warning is left to be read before another notice of
// the same video may take its place.
const LIVE_SYNC_WARNING_READ_MS = 3000;

// ─── Iframe Runtime State ─────────────────────────────────────────
// All mutable iframe-layer module state in one place. Previously scattered
// as individual `let` bindings; grouping them exposes the full set of
// stateful fields the UI loop and onStateChange handlers touch.

interface IframeRuntime {
  /** Tracks the last known YouTube video title to detect changes. */
  lastVideoTitle: string;
  /**
   * The videoId the duration cache is currently valid for. Needed because
   * player.getDuration() can return the OLD video's duration briefly after
   * loadVideoById — the "lock on first valid read" pattern would otherwise
   * cache the stale value and never update for subsequent videos. Cleared
   * on loadYouTubeVideo / stopYouTubeMode so the next poll refreshes.
   */
  lastDurationVideoId: string;
  /** Rolling counter 0..VIDEO_DATA_POLL_EVERY_NTH_TICK-1; getVideoData()
   *  only fires when this wraps to 0. */
  videoDataPollCount: number;
  /** Exact single-video command target. This closes the metadata fence while
   *  playlist manifests and the iframe's own indices are still catching up. */
  expectedMetadataVideoId: string | null;
  /** Cooldown timestamp: prevents duplicate broadcasts from UI + onStateChange. */
  lastStateBroadcast: number;
  /** Last broadcast player state (for state-aware dedup). */
  lastBroadcastState: number;
  /** Last playlist index that was preempted for auto-advance. Prevents infinite looping within 0.8s */
  lastPreemptIdx: number;
  /** True if we are intercepting a native playlist load via cuePlaylist purely to scrape IDs. */
  isScrapingPlaylist: boolean;
  /** Requested starting index for the active scrape/load session. */
  scrapeStartSubIndex: number | null;
  /** Monotonic load-supersession token for the scrape poll chain. Bumped by
   *  every createYouTubePlayer entry; a poll step whose captured token no
   *  longer matches must die (mirror of YtIndexingSession identity). The
   *  YT→YT reuse path skips stopYouTubeMode (the timer-clear owner), so
   *  without this a stale chain would _finishScrape against the new track. */
  scrapeSession: number;
  /** Timestamp when the player first entered a "stuck" (non-playing) state.
   *  Null while the player is PLAYING/PAUSED, or when one of the legitimate-
   *  stall guards applies (iOS gate, tab hidden, scraping). See the
   *  unavailable-video heuristic in updateYouTubeUI. */
  unavailableStuckSince: number | null;
  /** Playback has been asked for since this load and since the last pause.
   *  False only for a paused video that nobody has started again. */
  playbackWanted: boolean;
  /** The request to play that the last pause ended, or -1 for none. */
  pausedPlayRequest: number;
  /** The last request to play from before this load. */
  playRequestBeforeLoad: number;
  /** This load has reached PLAYING. */
  hasPlayed: boolean;
  /** Last duration sample used for live-stream detection. */
  liveDurationSample: number;
  /** Consecutive frames whose duration kept increasing while playing. */
  liveDurationGrowthFrames: number;
  /** Toast guard so each loaded video warns only once. */
  liveStreamToastShown: boolean;
  /** When the live stream warning last showed, on the performance clock. */
  liveStreamToastAt: number;
}

const _ifr: IframeRuntime = {
  lastVideoTitle: '',
  lastDurationVideoId: '',
  videoDataPollCount: 0,
  expectedMetadataVideoId: null,
  lastStateBroadcast: 0,
  lastBroadcastState: -1,
  lastPreemptIdx: -1,
  isScrapingPlaylist: false,
  scrapeStartSubIndex: null,
  scrapeSession: 0,
  unavailableStuckSince: null,
  playbackWanted: false,
  pausedPlayRequest: -1,
  playRequestBeforeLoad: 0,
  hasPlayed: false,
  liveDurationSample: 0,
  liveDurationGrowthFrames: 0,
  liveStreamToastShown: false,
  liveStreamToastAt: -Infinity,
};

function resetLiveStreamDetection(): void {
  _ifr.liveDurationSample = 0;
  _ifr.liveDurationGrowthFrames = 0;
  _ifr.liveStreamToastShown = false;
}

function updateLiveStreamDetection(rawDuration: number, state: number): void {
  if (_ifr.liveStreamToastShown) return;
  if (state !== 1 || rawDuration <= 0) {
    _ifr.liveDurationSample = rawDuration > 0 ? rawDuration : 0;
    _ifr.liveDurationGrowthFrames = 0;
    return;
  }

  const previous = _ifr.liveDurationSample;
  _ifr.liveDurationSample = rawDuration;

  if (previous <= 0) {
    _ifr.liveDurationGrowthFrames = 0;
    return;
  }

  if (rawDuration - previous >= LIVE_DURATION_GROWTH_MIN_SEC) {
    _ifr.liveDurationGrowthFrames++;
  } else {
    _ifr.liveDurationGrowthFrames = 0;
  }

  if (_ifr.liveDurationGrowthFrames >= LIVE_DURATION_GROWTH_FRAMES) {
    showLiveStreamSyncWarning();
  }
}

export function showLiveStreamSyncWarning(): void {
  if (_ifr.liveStreamToastShown) return;
  _ifr.liveStreamToastShown = true;
  _ifr.liveStreamToastAt = performance.now();
  // The first YouTube track also opens the keep-open window.
  showToast(t('youtube.live_sync_warning'), { afterWindow: () => true });
}

export function markYtStateBroadcast(): void {
  _ifr.lastStateBroadcast = Date.now();
}

/**
 * Invalidate the duration cache — call after any external `loadVideoById`
 * so the next poll reads the new video's real duration instead of the
 * previous one's stale value.
 */
function invalidateYtDurationCache(): void {
  setCachedYtDuration(0);
  _ifr.lastDurationVideoId = '';
  _ifr.videoDataPollCount = VIDEO_DATA_POLL_EVERY_NTH_TICK - 1;
  resetLiveStreamDetection();
}

function expectYouTubeMetadataVideoId(videoId: string | null): void {
  _ifr.expectedMetadataVideoId = videoId;
  _ifr.videoDataPollCount = VIDEO_DATA_POLL_EVERY_NTH_TICK - 1;
}

/** An accepted PREPARE can supersede a legacy host's missing load descriptor. */
export function prepareYouTubeZeroStartSelection(
  player: YouTubePlayerInstance,
  request: RetainedPlayerSyncHandoffRequest,
): boolean {
  const selectionIsCurrent = (): boolean =>
    isPlaybackModeYouTube() &&
    getCurrentQueueItemId() === request.queueItemId &&
    getCurrentSessionId() === request.sessionId;
  if (getYouTubePlayer() !== player || !selectionIsCurrent()) return false;
  const pendingTarget = retainedPlayerController.getPendingTargetMatch(player, request);
  if (pendingTarget === 'matching') return true;
  if (pendingTarget === 'none') {
    if (isYtLoadInProgress()) {
      // A fresh, unretained iframe also has a canonical target before onReady.
      if (_ifr.expectedMetadataVideoId === request.videoId) return true;
    } else {
      try {
        if (
          !retainedPlayerController.isParked(player) &&
          player.getVideoData?.()?.video_id === request.videoId
        ) {
          return true;
        }
      } catch {
        // A transient resident snapshot still needs a confirmed handoff.
      }
      if (retainedPlayerController.prepareSyncHandoff(player, request)) {
        expectYouTubeMetadataVideoId(request.videoId);
        return true;
      }
    }
  }
  // Only the canonical loader may replace another pending target. A failed
  // hard mute may have destroyed our player; it needs the same fresh load.
  if (!selectionIsCurrent() || (getYouTubePlayer() && getYouTubePlayer() !== player)) return false;
  loadYouTubeVideo(request.videoId, null, false, request.subIndex);
  if (
    !isPlaybackModeYouTube() ||
    getCurrentQueueItemId() !== request.queueItemId ||
    getCurrentSessionId() !== request.sessionId + 1 ||
    _ifr.expectedMetadataVideoId !== request.videoId
  ) {
    return false;
  }
  setYtAutoplayIntent(true);
  return true;
}

function getExpectedPlaybackVideoId(playlistIndex: number): string | null {
  if (_ifr.expectedMetadataVideoId) return _ifr.expectedMetadataVideoId;

  const item = getQueueItemById(getCurrentQueueItemId());
  if (!item || item.type !== 'youtube') return null;
  if (!item.playlistId) return item.videoId || null;

  const managedIndex = getState('youtube.currentSubIndex') ?? 0;
  const isNativeIndexTransition = playlistIndex >= 0 && playlistIndex !== getCachedYtPlaylistIdx();
  const expectedIndex = isNativeIndexTransition ? playlistIndex : managedIndex;
  const mappedVideoId = getPlaylistSubItems(item)?.ids?.[expectedIndex];
  if (mappedVideoId) return mappedVideoId;
  return expectedIndex === 0 ? item.videoId || null : null;
}

function isVideoDataForCurrentSelection(
  videoId: string | undefined,
  playlistIndex: number,
): boolean {
  const expectedVideoId = getExpectedPlaybackVideoId(playlistIndex);
  return !expectedVideoId || videoId === expectedVideoId;
}

// ─── Load YouTube Video ────────────────────────────────────────────

/** The last eager pre-create ended without a player to wait for. */
let primePreparationFailed = false;

/**
 * Phase 1 — eager pre-create (async, NOT gesture-bound).
 *
 * Builds the hidden iOS prime player with the silent video CUED and lets
 * onYouTubePlayerReady fire, so a READY player exists before the user reaches
 * the join/start tap. Call this early in the setup flow (startHostFlow /
 * startGuestFlow). The actual unlock happens in primeYouTubePlayer() (Phase 2),
 * which MUST run synchronously inside the gesture — that is exactly why the
 * async work (API script + iframe load + onReady) is split out to here. Doing
 * the playVideo() in onReady (async) failed: iOS does not count it as
 * user-initiated, so it never unlocked.
 */
export function precreateYouTubePlayer(): void {
  if (!IS_IOS) return;
  // B-mode only. C (no silent video) cannot durably unlock audible playback,
  // so there is nothing worth pre-creating for it.
  if (YOUTUBE_PRIME_MODE !== 'B' || !YOUTUBE_PRIME_VIDEO_ID) return;
  if (isYtPrimed() || isYtPriming() || isYtPrimeReady()) return;
  primePreparationFailed = false;

  const residentPlayer = getYouTubePlayer();
  if (residentPlayer) {
    // A stop-mode parking handshake already owns this exact iframe. Wait for
    // its bounded live PRIME confirmation (or destroy+recreate fallback)
    // instead of racing it with a second resident teardown.
    if (isRetainedYouTubePlayerParked(residentPlayer)) return;
    // An unprimed resident can be left behind when a previous gesture bounce
    // or real playback never reached PLAYING. Reusing that arbitrary stopped
    // video as the next room's "silent" gesture bounce can produce an audible
    // flash and still does not prove that WebKit unlocked it. Rebuild only
    // this failed/unproven case; a genuinely primed resident returned above.
    try {
      residentPlayer.stopVideo?.();
      residentPlayer.destroy?.();
    } catch (e) {
      log.debug('[YouTube Prime] Failed to discard unprimed resident player:', e);
    }
    clearManagedTimer('youtubeUILoop');
    clearManagedTimer('youtubeSyncLoop');
    resetYouTubeSyncState();
    setYouTubePlayer(null);
    bus.emit('youtube:zero-start-readiness-changed');
  }

  const container = ensureYouTubePlayerContainer();
  if (!container) return;

  resetYouTubePlayerHost(container);
  hideYouTubeContainerResident(container);
  setYtPriming(true);
  setYtAutoplayIntent(false);

  runWhenYouTubeApiReady(
    () => {
      if (!isYtPriming() || getYouTubePlayer()) return;
      // Cue (autoplay:0) the silent video; the gesture bounce plays it later.
      createYouTubePlayer(YOUTUBE_PRIME_VIDEO_ID, null, false, 0, { prime: true });
    },
    () => {
      setYtPriming(false);
      primePreparationFailed = true;
      log.warn('[YouTube Prime] API load failed; tap-to-play fallback remains available');
    },
  );
}

/** Whether setup can offer a gesture to an already prepared iOS prime player. */
export function isYouTubePrimeReadyForGesture(): boolean {
  return (
    !IS_IOS ||
    YOUTUBE_PRIME_MODE !== 'B' ||
    !YOUTUBE_PRIME_VIDEO_ID ||
    isYtPrimed() ||
    isYtPrimeReady() ||
    isYtPrimeBouncePending()
  );
}

/**
 * Observe eager preparation before offering the final setup gesture. This wait
 * never starts playback or creates a player. A failed preparation ends it at
 * once and one without an answer at the timeout, both without claiming
 * readiness, so the ordinary tap-to-play fallback stays; an aborted setup
 * rejects and promptly releases its timer and abort listener.
 */
export function waitForYouTubePrimeReady(signal?: AbortSignal, timeoutMs = 5000): Promise<void> {
  const abortReason = (): unknown => signal?.reason ?? new DOMException('Aborted', 'AbortError');
  if (signal?.aborted) return Promise.reject(abortReason());
  if (isYouTubePrimeReadyForGesture()) return Promise.resolve();
  const duration = Number.isFinite(timeoutMs) ? Math.max(0, timeoutMs) : 5000;
  const deadline = performance.now() + duration;
  return new Promise((resolve, reject) => {
    let timer: number | undefined;
    const finish = (aborted = false): void => {
      if (timer !== undefined) window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (aborted) reject(abortReason());
      else resolve();
    };
    const onAbort = (): void => finish(true);
    const poll = (): void => {
      if (signal?.aborted) return finish(true);
      const remaining = deadline - performance.now();
      const failed = primePreparationFailed && !isYtPriming();
      if (isYouTubePrimeReadyForGesture() || failed || remaining <= 0) return finish();
      timer = window.setTimeout(poll, Math.min(25, remaining));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    poll();
  });
}

/**
 * Phase 2 — gesture-bound bounce (synchronous).
 *
 * MUST be called inside a user gesture (join/start tap). If Phase 1 produced a
 * ready player, do an unmuted playVideo() of the cued silent video right here
 * in the gesture call stack so iOS registers a user-initiated audible play and
 * unlocks the iframe; onYouTubePlayerStateChange(PLAYING) then pauses it back
 * and marks the player primed. If the player is not ready yet (user tapped
 * before onReady), do nothing. The ready callback leaves the bounce armed so
 * a later direct media gesture can call this function again synchronously.
 * A rejected/timed-out bounce is retryable for the same reason; no retry ever
 * starts from a timer or another asynchronous callback.
 */
let primeBounceAttempt = 0;

function verifyRetainedPlayerBeforePrimeBounce(player: YouTubePlayerInstance): boolean {
  return retainedPlayerController.verifyBeforePrimeBounce(player);
}

function recoverPrimeBounceForRetry(player: YouTubePlayerInstance | null): void {
  retainedPlayerController.recoverPrimeBounceForRetry(player);
}

export function primeYouTubePlayer(options: { retryPending?: boolean } = {}): boolean {
  if (!IS_IOS || isYtPrimed()) return false;
  const alreadyPending = isYtPrimeBouncePending();
  if (alreadyPending && !options.retryPending) return true;
  if (!alreadyPending && !isYtPrimeReady()) return false;
  const player = getYouTubePlayer();
  if (!player?.playVideo) return false;
  if (!verifyRetainedPlayerBeforePrimeBounce(player)) return false;

  const attempt = ++primeBounceAttempt;
  clearManagedTimer('yt-prime-bounce-timeout');
  setYtPrimeReady(false);
  setYtPrimeBouncePending(true);
  setYtAutoplayIntent(false);
  try {
    player.unMute?.();
    player.playVideo();
    setManagedTimer(
      'yt-prime-bounce-timeout',
      () => {
        if (attempt !== primeBounceAttempt) return;
        if (!isYtPrimeBouncePending()) return;
        // WebKit can accept playVideo() without emitting PLAYING inside our
        // short proof window. Do not spend the only ready gesture opportunity:
        // recover silence and re-arm for the NEXT explicit gesture. This
        // callback must never call playVideo() itself because it is outside a
        // user gesture.
        recoverPrimeBounceForRetry(player);
      },
      YOUTUBE_PRIME_BOUNCE_TIMEOUT_MS,
    );
    return true;
  } catch (e) {
    // A synchronous player exception does not prove the resident iframe is
    // unusable. Recover retained silence (or preserve fresh-player readiness)
    // so another direct gesture can retry.
    recoverPrimeBounceForRetry(player);
    log.warn('[YouTube Prime] gesture bounce failed; tap-to-play fallback remains available', e);
    return false;
  }
}

/**
 * Give an in-gesture iOS prime bounce a short chance to prove PLAYING before
 * a real PRO-room video replaces the silent prime occurrence. Replacing it
 * while the bounce callback is still pending clears the only observable proof
 * that WebKit accepted the gesture and makes the late-join preparation retry
 * as an audio-locked endpoint.
 *
 * Non-iOS clients never arm this state, so the helper is an immediate no-op.
 */
export async function waitForPendingYouTubePrimeBounce(timeoutMs = 600): Promise<boolean> {
  if (!isYtPrimeBouncePending()) return isYtPrimed();
  const deadline = Date.now() + Math.max(0, Math.min(timeoutMs, YOUTUBE_PRIME_BOUNCE_TIMEOUT_MS));
  while (isYtPrimeBouncePending() && !isYtPrimed() && Date.now() < deadline) {
    await delay(Math.min(20, Math.max(1, deadline - Date.now())));
  }
  return isYtPrimed();
}

type LoadYouTubeVideoOptions = {
  /**
   * Arm a playlist-indexing session for this load: the callback fires once
   * with the stabilized getPlaylist() IDs (CUED → _pollIndexingPlaylist).
   * Armed INSIDE the load — after the transient stop and scope replacement —
   * so the session can never predate, and thus never survive, the teardown
   * of the load it belongs to (see YtIndexingSession in _state.ts).
   */
  indexingCallback?: (ids: string[]) => void;
  /** The app puts a video back that an interruption had stopped. */
  restored?: boolean;
};

/**
 * Mark a queue-occurrence transition before youtube:load enters the persistent
 * iframe. This lets an already-resolved playlist row use the same safe
 * single-video restart as a plain watch URL instead of waking YouTube's native
 * playlist engine merely because playlistId is present.
 */
export function prepareSameVideoOccurrenceRestart(
  queueItemId: QueueItemId,
  videoId: string,
): boolean {
  preparedSameVideoOccurrenceRestart = null;
  const player = getYouTubePlayer();
  if (!player || !isPlaybackModeYouTube() || getCurrentQueueItemId() !== queueItemId) return false;
  try {
    if (player.getVideoData?.()?.video_id !== videoId) return false;
  } catch {
    return false;
  }
  preparedSameVideoOccurrenceRestart = { player, queueItemId, videoId };
  return true;
}

/**
 * Complete a same-video/different-occurrence transition after playlist.ts has
 * armed the new occurrence's pending zero-start intent.
 *
 * This is deliberately synchronous. The load call and pending-intent arm run
 * in the same JavaScript task, so a delayed CUED/PLAYING callback from the
 * outgoing occurrence cannot steal the new intent first. Session, queue, and
 * resident-video checks make a superseded handoff a harmless no-op.
 */
export function handoffSameVideoOccurrenceRestart(
  queueItemId: QueueItemId,
  videoId: string,
): boolean {
  const restart = pendingSameVideoOccurrenceRestart;
  if (
    !restart ||
    restart.sessionId !== getCurrentSessionId() ||
    restart.queueItemId !== queueItemId ||
    restart.queueItemId !== getCurrentQueueItemId() ||
    restart.videoId !== videoId
  ) {
    // A stale caller must not tear down a newer occurrence's restart. Release
    // only the record that caller could actually own.
    if (restart?.queueItemId === queueItemId && restart.videoId === videoId) {
      releaseSameVideoOccurrenceRestart(restart);
    }
    return false;
  }

  const player = getYouTubePlayer();
  if (!player) {
    releaseSameVideoOccurrenceRestart(restart);
    return false;
  }
  try {
    const residentVideoId = player.getVideoData?.()?.video_id || '';
    if (residentVideoId && residentVideoId !== videoId) {
      releaseSameVideoOccurrenceRestart(restart);
      return false;
    }
  } catch {
    releaseSameVideoOccurrenceRestart(restart);
    return false;
  }

  restart.handoffRequested = true;
  restart.handoffDeadlineAt = Date.now() + SAME_VIDEO_OCCURRENCE_PAUSE_TIMEOUT_MS;
  clearManagedTimer(SAME_VIDEO_OCCURRENCE_HANDOFF_TIMER);
  continueSameVideoOccurrenceHandoff(restart);
  return true;
}

function resetResidentYouTubeSync(player: YouTubePlayerInstance): void {
  resettingResidentPlayer = player;
  try {
    // Pause preserves the resident buffer and iOS gesture without generating
    // the ENDED event or discarded playback state of stopVideo().
    player.pauseVideo?.();
  } catch {
    /* best-effort pause while the iframe is rebuilding */
  } finally {
    resettingResidentPlayer = null;
  }
  // resetYouTubeSyncState, called next, retires a pending clock action through
  // its owner (cancelClockAction) and clears 'yt-seek-play' again.
  clearManagedTimer('yt-seek-play');
  clearManagedTimer('yt-auto-sync');
  resetYouTubeSyncState();
}

let resettingResidentPlayer: YouTubePlayerInstance | null = null;
let reusedCallbackSelection: {
  player: YouTubePlayerInstance;
  sessionId: number;
  queueItemId: QueueItemId | null;
  videoId: string | null;
  playlistId: string | null;
  subIndex: number;
  needsProgress: boolean;
  pending: boolean;
} | null = null;

export function clearYouTubeCallbackSelection(): void {
  reusedCallbackSelection = null;
  clearManagedTimer(REUSED_FEEDBACK_TIMEOUT_TIMER);
}

function settleReusedCallbackSelection(player: YouTubePlayerInstance | null): void {
  const selection = reusedCallbackSelection;
  if (
    selection?.player === player &&
    selection.sessionId === getCurrentSessionId() &&
    selection.queueItemId === getCurrentQueueItemId()
  ) {
    selection.pending = false;
    clearManagedTimer(REUSED_FEEDBACK_TIMEOUT_TIMER);
  }
}

function isStaleReusedPlayerFeedback(player: YouTubePlayerInstance, state: number): boolean {
  const selection = reusedCallbackSelection;
  if (!selection || selection.player !== player) return false;
  if (
    selection.sessionId !== getCurrentSessionId() ||
    selection.queueItemId !== getCurrentQueueItemId()
  )
    return true;
  try {
    // A queued state has no occurrence token. Read the live state and target
    // together before projecting it under the current queue occurrence.
    if (player.getPlayerState() !== state) return true;
    const videoId = player.getVideoData?.()?.video_id || '';
    const playlistIndex = player.getPlaylistIndex?.() ?? -1;
    if (selection.pending) {
      if (selection.videoId && selection.videoId !== videoId) return true;
      if (selection.playlistId) {
        const ids = player.getPlaylist?.();
        if (playlistIndex !== selection.subIndex || !videoId || ids?.[playlistIndex] !== videoId) {
          return true;
        }
      }
      // Same-video occurrences and unresolved playlists cannot prove a new
      // command using the outgoing pause alone. CUED/BUFFERING/PLAYING is the
      // command-progress boundary; the explicit same-video handoff runs first.
      if (selection.needsProgress && state !== 5 && state !== 3 && state !== 1) return true;
      if (!videoId) return true;
      selection.pending = false;
      clearManagedTimer(REUSED_FEEDBACK_TIMEOUT_TIMER);
    }
    return !isVideoDataForCurrentSelection(videoId, playlistIndex);
  } catch {
    return true;
  }
}

/** Retire outgoing work while keeping this video's iframe and buffer resident. */
export function adoptResidentYouTubeOccurrence(videoId: string): void {
  clearStandardHostAutomaticEnd();
  clearYouTubeCallbackSelection();
  const player = getYouTubePlayer();
  if (player) resetResidentYouTubeSync(player);
  // A previous cue may still be pending even while getVideoData reports the
  // resident video. The successor, including any PREPARE reload, owns metadata.
  expectYouTubeMetadataVideoId(videoId);
}

/**
 * Whether a load of exactly this video for this queue occurrence is still in
 * flight before any player is ready: its iframe has not finished the
 * handshake, or the IFrame API script is still loading. Read-only. A load into
 * an iframe that is already ready does not count, such as the next track's
 * load into the iframe an iPhone kept parked: its catch-up loads again.
 */
export function isYouTubeOccurrenceStillLoading(
  queueItemId: QueueItemId,
  videoId: string,
): boolean {
  return (
    isYtLoadInProgress() &&
    !isYtPlayerReady() &&
    isPlaybackModeYouTube() &&
    getCurrentQueueItemId() === queueItemId &&
    _ifr.expectedMetadataVideoId === videoId
  );
}

export function loadYouTubeVideo(
  videoId: string | null,
  playlistId: string | null = null,
  autoplay = true,
  subIndex = 0,
  opts: LoadYouTubeVideoOptions = {},
): void {
  subIndex = sanitizeRetainedPlaylistIndex(subIndex);
  clearStandardHostAutomaticEnd();
  clearYouTubeCallbackSelection();
  const preparedSameVideoRestart = preparedSameVideoOccurrenceRestart;
  preparedSameVideoOccurrenceRestart = null;
  // A newer load always supersedes an unclaimed same-video handoff.
  clearSameVideoOccurrenceRestart();
  setYtPriming(false);
  setYtPrimeReady(false);
  setYtPrimeBouncePending(false);
  clearManagedTimer('yt-prime-bounce-timeout');
  // A gesture block belongs to one concrete load. A track switch must not
  // inherit either its visible tap gate or the watchdog's elapsed time.
  showYouTubeSyncOverlay(false);
  setYtIOSWatchdog(null);
  _ifr.unavailableStuckSince = null;
  _ifr.playbackWanted = false;
  _ifr.pausedPlayRequest = -1;
  _ifr.playRequestBeforeLoad = getYtPlayRequest();
  _ifr.hasPlayed = false;

  // Reset pre-empt guard on every new load. The guard compares against
  // the iframe's current playlistIdx; if the value is stale from a prior
  // playlist (e.g. lastPreemptIdx=9 then switching to a new playlist
  // that happens to land on index 9), pre-empt would incorrectly block.
  _ifr.lastPreemptIdx = -1;

  const player = getYouTubePlayer();

  // YouTube-to-YouTube transition: reuse the existing player instance
  // instead of destroying and recreating the iframe. On iOS, recreating
  // the iframe resets the user gesture — requiring a tap to play again.
  // loadVideoById/loadPlaylist on the same player preserves the gesture.
  const isYouTubeToYouTube = player?.loadVideoById && isPlaybackModeYouTube();
  let isSameVideoReuse = false;
  let outgoingVideoId = '';
  try {
    outgoingVideoId = player?.getVideoData?.()?.video_id || '';
  } catch {
    /* A rebuilding facade cannot prove an incoming target. */
  }
  if (isYouTubeToYouTube && videoId) {
    try {
      const preparedRestartMatches =
        !opts.indexingCallback &&
        preparedSameVideoRestart?.player === player &&
        preparedSameVideoRestart.queueItemId === getCurrentQueueItemId() &&
        preparedSameVideoRestart.videoId === videoId;
      // Guests always receive a resolved videoId from the coordinator and
      // force playlistId away below; the host can do the same only when
      // playlist.ts explicitly proved this is a new occurrence of the
      // already-resident resolved video. Deferred indexing keeps its native
      // playlist load until the IDs have actually been discovered.
      const resolvedSingleVideoLoad =
        !playlistId || preparedRestartMatches || Boolean(getState('network.hostConn'));
      isSameVideoReuse = resolvedSingleVideoLoad && player.getVideoData?.()?.video_id === videoId;
      if (isSameVideoReuse && playlistId && !opts.indexingCallback) playlistId = null;
    } catch {
      isSameVideoReuse = false;
    }
  }

  if (isYouTubeToYouTube) {
    log.debug('[YouTube] YouTube-to-YouTube transition. Reusing player, skipping stop-all-media');
    resetResidentYouTubeSync(player!);
  } else {
    // Guard: destroy previous player to prevent concurrent player instances.
    // An iOS prime player that is not ready yet goes too: it takes no commands,
    // and a new YT.Player on its element would keep showing the silent video.
    if (player && (isYtLoadInProgress() || !isYtPlayerReady())) {
      forgetRetainedYouTubePlayer(player);
      try {
        player.stopVideo?.();
        if (typeof player.destroy === 'function') player.destroy();
      } catch {
        /* best-effort cleanup */
      }
      setYouTubePlayer(null);
      bus.emit('youtube:zero-start-readiness-changed');
      const container = document.getElementById('youtube-player-container');
      if (container) resetYouTubePlayerHost(container);
    }
    // Stop existing media BEFORE creating new scope/session — otherwise
    // stopYouTubeMode() (triggered by player:stop-all-media) disposes the
    // new scope immediately, causing the first-ever IFrame API load to abort.
    bus.emit('player:stop-all-media');
  }
  setEngineMode('youtube');
  const sessionId = incrementSessionId();
  consumedStandardHostRepeatOneEnd = null;
  cancelGuestEndedFallback();
  const commandPlaylistId = resolveRetainedCommandPlaylistId(
    videoId,
    playlistId,
    Boolean(opts.indexingCallback),
  );
  const targetVideoId = commandPlaylistId
    ? getPlaylistSubItems(getQueueItemById(getCurrentQueueItemId()))?.ids[subIndex] ||
      (subIndex === 0 ? videoId : null)
    : videoId;
  reusedCallbackSelection =
    isYouTubeToYouTube && isYtPlayerReady()
      ? {
          player: player!,
          sessionId,
          queueItemId: getCurrentQueueItemId(),
          videoId: targetVideoId,
          playlistId: commandPlaylistId,
          subIndex,
          needsProgress: outgoingVideoId === targetVideoId || !targetVideoId,
          pending: true,
        }
      : null;
  // Fence metadata before a retained PRIME handoff can defer the physical
  // load. The outgoing iframe remains readable during that window.
  expectYouTubeMetadataVideoId(videoId && !commandPlaylistId ? videoId : null);
  // The non-YT -> YT branch synchronously runs stop-all-media, whose parking
  // step replaces the outgoing record. Arm only after that teardown has
  // settled, and re-read the exact player because a parking failure may have
  // destroyed/recreated it.
  const retainedHandoffArmed = armRetainedPlayerHandoff(getYouTubePlayer(), {
    videoId,
    playlistId,
    commandPlaylistId,
    autoplay,
    subIndex,
    sessionId,
    sameVideoReuse: isSameVideoReuse,
  });
  const retainedHandoffDeferred = retainedHandoffArmed === 'deferred';
  if (retainedHandoffArmed !== 'ready') isSameVideoReuse = false;

  setCachedYtDuration(0); // Reset duration cache for new video
  _ifr.lastDurationVideoId = ''; // Force duration re-read on next updateYouTubeUI tick
  _ifr.videoDataPollCount = VIDEO_DATA_POLL_EVERY_NTH_TICK - 1;
  const liveStreamJustTold = performance.now() - _ifr.liveStreamToastAt < LIVE_SYNC_WARNING_READ_MS;
  resetLiveStreamDetection();
  _ifr.liveStreamToastShown = liveStreamJustTold;
  _ifr.lastStateBroadcast = 0; // Allow immediate first broadcast for new session
  _ifr.lastBroadcastState = -1; // Reset so first state is never treated as duplicate
  if (isSameVideoReuse && videoId) {
    pendingSameVideoOccurrenceRestart = {
      sessionId,
      queueItemId: getCurrentQueueItemId(),
      videoId,
      handoffRequested: false,
      handoffDeadlineAt: 0,
    };
  }
  const scope = replaceYtScope();
  setYtLoadInProgress(true);
  const callbackSelection = reusedCallbackSelection;
  if (callbackSelection) {
    setManagedTimer(
      REUSED_FEEDBACK_TIMEOUT_TIMER,
      () => {
        if (
          reusedCallbackSelection !== callbackSelection ||
          !callbackSelection.pending ||
          getYouTubePlayer() !== callbackSelection.player ||
          scope.aborted ||
          getCurrentSessionId() !== sessionId ||
          getCurrentQueueItemId() !== callbackSelection.queueItemId
        )
          return;
        // Missing/mismatched target proof must not quarantine a ready iframe
        // forever. End only this attempt; Stop retains the normal iOS parking path.
        reusedCallbackSelection = null;
        setYtLoadInProgress(false);
        showLoader(false);
        showTrackLoadFailure('youtube.load_timeout');
        bus.emit('youtube:stop-mode');
      },
      SCRIPT_LOAD_TIMEOUT_MS,
    );
  }

  // From one YouTube video to the next the effects are already off. The first
  // YouTube track also opens the keep-open window (src/ui/keep-open-notice.ts),
  // so this waits for it, unless YouTube has ended by then. When the app puts
  // YouTube back by itself, the toast that says why stays; so does the live
  // stream warning of the video that starts here. A PRO room's automatic retry
  // of a track that already failed here is quiet.
  if (
    !isYouTubeToYouTube &&
    !opts.restored &&
    !liveStreamJustTold &&
    !isTrackLoadFailureNoticed(getCurrentQueueItemId())
  ) {
    showToast(t('youtube.effects_disabled'), {
      afterWindow: isPlaybackModeYouTube,
      givesWay: true,
    });
  }

  const container = ensureYouTubePlayerContainer();
  if (!container) {
    setYtLoadInProgress(false);
    return;
  }

  // Clear-then-arm: any indexing session still armed here belongs to a
  // previous load. On the fresh-create path stopYouTubeMode (reached via the
  // player:stop-all-media emit above) already cleared it, but the YT-to-YT
  // reuse branch never reaches stopYouTubeMode — without this clear, a
  // concurrent non-indexing add mid-index would carry the stale session
  // into createYouTubePlayer, bypassing the single-video-mode enforcement
  // and mis-routing the new load into cuePlaylist.
  const staleIndexing = getYtIndexingSession();
  if (staleIndexing) {
    clearYtIndexingSession();
    // Hide the stale session's loader — unless this same call arms a
    // replacement below, whose own showLoader(true) must not be stomped.
    if (!opts.indexingCallback) showLoader(false);
  }
  if (opts.indexingCallback) {
    beginYtIndexingSession({ playlistId, sessionId, onComplete: opts.indexingCallback });
    showLoader(true, t('youtube.indexing_playlist'));
  }

  // A facade is not readiness. Arm before construction (which can throw),
  // and bind the deadline to this load so it cannot retire a successor.
  setManagedTimer(
    'yt-load-timeout',
    () => {
      if (getCurrentSessionId() !== sessionId || scope.aborted || isYtPlayerReady()) return;
      log.warn('[YouTube] Load timeout triggered.');
      abandonUnreadyYouTubeLoad('youtube.load_timeout');
    },
    SCRIPT_LOAD_TIMEOUT_MS,
  );

  if (!retainedHandoffDeferred && !window.YT?.Player) {
    runWhenYouTubeApiReady(
      () => {
        // Guard: skip if a timeout already cancelled this load session
        if (getCurrentSessionId() !== sessionId || scope.aborted) {
          log.debug('[YouTube] onYouTubeIframeAPIReady skipped - session changed');
          return;
        }
        createYouTubePlayer(videoId, playlistId, autoplay, subIndex);
      },
      (reason) => {
        // The API attempt can outlive this concrete load (room leave, track
        // switch, or the independent outer timeout). Only the current scope
        // may surface failure or stop the active mode.
        if (getCurrentSessionId() !== sessionId || scope.aborted) return;
        setYtLoadInProgress(false);
        clearManagedTimer('yt-load-timeout');
        showTrackLoadFailure(reason === 'timeout' ? 'youtube.load_timeout' : 'youtube.load_fail');
        bus.emit('youtube:stop-mode');
      },
    );
  }

  if (!retainedHandoffDeferred && window.YT?.Player) {
    createYouTubePlayer(videoId, playlistId, autoplay, subIndex);
  }

  if (getCurrentSessionId() !== sessionId || scope.aborted) return;

  // This event reports media readiness. player-controls projects the current
  // PRO playback capability separately so an in-place grant/revoke can update
  // the affordance without reloading the iframe.
  bus.emit('ui:play-btn-state', true);

  // Keep the fullscreen button visible: .video-wrapper contains the YouTube
  // iframe container targeted by the Fullscreen API.

  setManagedTimer('yt-refresh-display', () => refreshYouTubeDisplay(), REFRESH_DISPLAY_DELAY_MS);
  log.debug('[YouTube] Loaded:', videoId || playlistId, 'autoplay:', autoplay);
}

interface YouTubeAuthorityPreparationRequest {
  authorityKey: string;
  queueItemId: QueueItemId;
  videoId: string;
  subIndex: number;
  positionSeconds: number;
  timeoutMs?: number;
  /**
   * A kept still-loading load (a missed-READY catch-up, playlist.ts): end with
   * 'timeout' at this Date.now() instant if that load has still not finished
   * its handshake, so the caller can load the occurrence again.
   */
  keptLoadDeadlineAtMs?: number | undefined;
  /** The room's start, which a live may have to move (authority-arm.ts). */
  roomStart?: ProPlaybackRoomStart | undefined;
}

type YouTubeAuthorityPreparationResult =
  | { ready: true; durationSeconds: number | null; videoId: string; subIndex: number }
  | {
      ready: false;
      reason:
        'superseded' | 'player-unavailable' | 'identity-mismatch' | 'audio-locked' | 'timeout';
    };

/**
 * The preparation generation, one of the four PRO start tokens (the COMMIT
 * and local-pause generations are player.ts's, the pause gate's token is
 * iframe-audio.ts's; registry RO-03). Every prepare of an occurrence and every
 * preparation cancel move it; the prepare loop, its arm result and a
 * release's lead samples (through the getter below) compare it.
 */
let proAuthorityPreparationGeneration = 0;
/**
 * The exact iOS iframe whose TAP TO PLAY gesture was spent on PRO playback.
 * That tap unlocks scripted audible starts even when WebKit never reported the
 * PLAYING that marks a prime bounce, so preparation may proceed on it.
 */
let proGestureUnlockedPlayer: YouTubePlayerInstance | null = null;

/** Participant-local fence for detached post-COMMIT timing observations. */
export function getProYouTubeAuthorityPreparationGeneration(): number {
  return proAuthorityPreparationGeneration;
}

function getYouTubeAuthorityArmPlayer(): YouTubeAuthorityArmPlayer | null {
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
    !player.getVideoData
  ) {
    return null;
  }
  return player as YouTubeAuthorityArmPlayer;
}

const proAuthorityArm = new YouTubeAuthorityArmController({
  getPlayer: getYouTubeAuthorityArmPlayer,
  getPlatform: () => (IS_IOS ? 'ios' : IS_ANDROID ? 'android' : 'other'),
  // The whole room waits for this device's start, also when its tab is hidden.
  scheduler: hiddenPageTimeouts,
  isIdentityCurrent: ({ queueItemId, subIndex }) =>
    getState('room.context').kind === 'pro' &&
    getCurrentQueueItemId() === queueItemId &&
    isPlaybackModeYouTube() &&
    (subIndex === null || (getState('youtube.currentSubIndex') ?? 0) === subIndex),
});

/** Whether coordinator-free PRO preparation currently owns iframe hard mute. */
export function proYouTubeAuthorityOwnsHardMute(): boolean {
  return proAuthorityArm.ownsHardMute();
}

/** Keep an in-flight PRO preparation aligned with the latest app volume. */
export function updateProYouTubeAuthorityDesiredAudioState(update: {
  muted?: boolean;
  volume?: number;
}): void {
  proAuthorityArm.updateDesiredAudioState(update);
}

/** Invalidate only coordinator-free PRO iframe preparation work. */
export function cancelYouTubeAuthorityPreparation(transferPlayerState = false): void {
  proAuthorityPreparationGeneration += 1;
  proAuthorityArm.cancelAll(transferPlayerState);
}

/** Consume iframe states owned by coordinator-free PRO warm-up/release. */
function handleYouTubeAuthorityPlayerState(state: number): boolean {
  return proAuthorityArm.handlePlayerStateChange(state);
}

interface YouTubeAuthorityCommitRequest {
  authorityKey: string;
  queueItemId: QueueItemId;
  videoId: string;
  subIndex: number | null;
  targetSeconds: number;
  executeDelayMs: number;
  timingMode: YouTubeAuthorityTimingMode;
  timelineLeadMs?: number;
  localStartDelayMs?: number;
}

export function commitYouTubeAuthorityOccurrence(
  request: Readonly<YouTubeAuthorityCommitRequest>,
): Promise<YouTubeAuthorityArmCommitResult> {
  return proAuthorityArm.commit({
    authorityKey: request.authorityKey,
    queueItemId: request.queueItemId,
    videoId: request.videoId,
    subIndex: request.subIndex,
    targetSeconds: request.targetSeconds,
    executeDelayMs: request.executeDelayMs,
    timingMode: request.timingMode,
    timelineLeadMs: request.timelineLeadMs,
    localStartDelayMs: request.localStartDelayMs,
  });
}

/**
 * Wait until one exact queue occurrence is locally cueable, then leave it
 * paused at the canonical position. This participant-side PREPARE seam never
 * joins the legacy host/guest zero-start cohort and never starts audible
 * playback.
 */
export async function prepareYouTubeAuthorityOccurrence(
  request: Readonly<YouTubeAuthorityPreparationRequest>,
): Promise<YouTubeAuthorityPreparationResult> {
  proAuthorityArm.cancel();
  const generation = ++proAuthorityPreparationGeneration;
  const timeoutMs = Math.max(
    500,
    Math.min(
      PRO_YOUTUBE_UNBARRIERED_PREPARE_TIMEOUT_MS,
      request.timeoutMs ?? PRO_YOUTUBE_BARRIERED_PREPARE_TIMEOUT_MS,
    ),
  );
  const startedAt = Date.now();
  let sawDifferentIdentity = false;

  while (Date.now() - startedAt <= timeoutMs) {
    if (generation !== proAuthorityPreparationGeneration) {
      return { ready: false, reason: 'superseded' };
    }
    if (getCurrentQueueItemId() !== request.queueItemId || !isPlaybackModeYouTube()) {
      return { ready: false, reason: 'superseded' };
    }
    if (
      Date.now() >= (request.keptLoadDeadlineAtMs ?? Infinity) &&
      isYouTubeOccurrenceStillLoading(request.queueItemId, request.videoId)
    ) {
      return { ready: false, reason: 'timeout' };
    }

    const player = getYouTubePlayer();
    if (player) {
      try {
        const liveVideoId = player.getVideoData?.()?.video_id || '';
        if (liveVideoId && liveVideoId !== request.videoId) {
          sawDifferentIdentity = true;
        } else if (liveVideoId === request.videoId && !isYtLoadInProgress()) {
          if (IS_IOS && !isYtPrimed() && proGestureUnlockedPlayer !== player) {
            // No scripted audible start is possible on this iframe yet, and no
            // other prompt covers a PRO endpoint. Ask for the one explicit tap;
            // it rejoins the canonical timeline once this player is unlocked.
            showYouTubeSyncOverlay(true);
            return { ready: false, reason: 'audio-locked' };
          }

          const duration = player.getDuration?.() || 0;
          const canonicalPosition = Number.isFinite(request.positionSeconds)
            ? Math.max(
                0,
                duration > 0
                  ? Math.min(request.positionSeconds, Math.max(0, duration - 0.001))
                  : request.positionSeconds,
              )
            : 0;
          const target = resolveProCoordinatorYouTubeTarget(
            canonicalPosition,
            getState('sync.youtubeLocalOffset') || 0,
            duration,
          );
          setState('sync.youtubeCoordinatorAppliedOffset', target.effectiveOffset);
          setYtAutoplayIntent(false);
          setYouTubeSubIndex(request.subIndex);
          const elapsedMs = Date.now() - startedAt;
          const remainingMs = timeoutMs - elapsedMs;
          if (remainingMs < 500) return { ready: false, reason: 'timeout' };
          // The app volume is the user intent (iframe-audio.ts). During
          // initial iOS entry the persistent iframe can still report the
          // silent-prime hard mute; capturing that transient player bit would
          // make it permanent. A pending local PRO pause stays closed until
          // its own settlement.
          const appAudio = readYouTubeAppAudio();
          const armed = await proAuthorityArm.prepare({
            authorityKey: request.authorityKey,
            queueItemId: request.queueItemId,
            videoId: request.videoId,
            subIndex: request.subIndex,
            targetSeconds: target.localTime,
            strategy: 'resident',
            timeoutMs: remainingMs,
            desiredMuted: appAudio.muted || isYouTubePauseGateHeld(),
            desiredVolume: appAudio.volume,
            roomStart: hasRoomCapability('playback.control') ? request.roomStart : undefined,
          });
          if (generation !== proAuthorityPreparationGeneration) {
            return { ready: false, reason: 'superseded' };
          }
          if (armed.status === 'failed' && armed.reason === 'live-start' && request.roomStart) {
            // Every device's live head differs by some seconds, so the room
            // takes one device's: select the live again at that position. The
            // new PREPARE supersedes this one. Reporting this one failed first
            // would let the server commit the old position. It replaces only the
            // start it answers, never a newer command of a person.
            log.info('[PRO YouTube] Moving the room to the current point of a live');
            routeProPlaybackCommand({
              kind: 'select',
              queueItemId: request.queueItemId,
              positionSeconds: armed.startSeconds,
              youtubeSubIndex: request.subIndex,
              youtubeVideoId: request.videoId,
              basePlaybackRevision: request.roomStart.basePlaybackRevision,
            });
            while (
              generation === proAuthorityPreparationGeneration &&
              Date.now() - startedAt <= timeoutMs
            ) {
              await delay(40);
            }
            return {
              ready: false,
              reason: generation === proAuthorityPreparationGeneration ? 'timeout' : 'superseded',
            };
          }
          if (armed.status !== 'ready') {
            if (armed.reason === 'superseded') return { ready: false, reason: 'superseded' };
            if (armed.reason === 'player-unavailable') {
              return { ready: false, reason: 'player-unavailable' };
            }
            if (armed.reason === 'identity-mismatch') {
              return { ready: false, reason: 'identity-mismatch' };
            }
            return { ready: false, reason: 'timeout' };
          }
          setPlaybackYouTubePaused();
          bus.emit('ui:update-play-state', false);
          return {
            ready: true,
            durationSeconds: duration > 0 && Number.isFinite(duration) ? duration : null,
            videoId: liveVideoId,
            subIndex: request.subIndex,
          };
        }
      } catch {
        // The IFrame API can throw while replacing its internal player. Poll
        // until the bounded deadline rather than treating it as permanent.
      }
    }

    await delay(40);
  }

  if (!getYouTubePlayer()) return { ready: false, reason: 'player-unavailable' };
  return { ready: false, reason: sawDifferentIdentity ? 'identity-mismatch' : 'timeout' };
}

// ─── Create YouTube Player (IFrame) ────────────────────────────────

type CreateYouTubePlayerOptions = {
  prime?: boolean;
};

/** Say once per track that it could not be loaded, however often a PRO room retries it. */
function showTrackLoadFailure(message: 'youtube.load_timeout' | 'youtube.load_fail'): void {
  if (claimTrackLoadFailureNotice(getCurrentQueueItemId())) showToast(t(message));
}

/** The same for a player that loaded but refuses this video. */
function showVideoRefusal(
  message:
    'youtube.device_unavailable' | 'youtube.device_unavailable_next' | 'youtube.video_unplayable',
): void {
  if (claimTrackLoadFailureNotice(getCurrentQueueItemId())) {
    showToast(t(message), { keepReadable: true });
  }
}

/** The request to play that no pause has answered since. */
function isYouTubePlayRequested(): boolean {
  return getYtAutoplayIntent() && getYtPlayRequest() !== _ifr.pausedPlayRequest;
}

/**
 * The room was paused. What the video buffers from here on is a seek while
 * paused, not a start that fails, until somebody asks for playback again.
 */
export function endYouTubePlaybackRequest(): void {
  _ifr.playbackWanted = false;
  _ifr.pausedPlayRequest = getYtPlayRequest();
}

/** The video plays, so its load is healthy and no pause is left to respect. */
function noteYouTubePlaying(): void {
  _ifr.pausedPlayRequest = -1;
  _ifr.hasPlayed = true;
  forgetRefusedVideos();
}

/**
 * Standard host: the room cannot play this video, so it goes on. Whether a
 * track follows decides what is said, so the step comes before the words.
 */
function passOverUnavailableVideo(): void {
  const queueItemId = getCurrentQueueItemId();
  if (queueItemId) noteRefusedVideo(queueItemId, getState('youtube.currentSubIndex') ?? 0);
  // Repeating one track goes around as well: shuffle gives a lone track again.
  if (getState('playlist.repeatMode') !== 0 && isEveryTrackRefused()) {
    forgetRefusedVideos();
    broadcastSystemMessage('youtube.video_unplayable');
    bus.emit('playlist:nothing-playable');
    return;
  }
  let advanced = false;
  bus.emit('youtube:try-next-internal', (ok: boolean) => {
    advanced = ok;
  });
  if (!advanced) bus.emit('playlist:next-track');
  const ended = queueItemId !== null && getCurrentQueueItemId() === null;
  if (ended) forgetRefusedVideos();
  const message = ended ? 'youtube.video_unplayable' : 'youtube.video_unavailable';
  showToast(t(message), { keepReadable: true });
  broadcastSystemMessage(message);
}

function abandonUnreadyYouTubeLoad(message: 'youtube.load_timeout' | 'youtube.load_fail'): void {
  clearManagedTimer('yt-load-timeout');
  const player = getYouTubePlayer();
  if (player && !isYtPlayerReady()) {
    // An unready facade cannot be parked safely or retain an iOS gesture.
    // Retire its identity before destroy can flush any queued callbacks.
    forgetRetainedYouTubePlayer(player);
    setYouTubePlayer(null);
    try {
      player.destroy?.();
    } catch (error) {
      log.debug('[YouTube] Failed to destroy unready player:', error);
    }
  }
  setYtLoadInProgress(false);
  setYtPriming(false);
  showLoader(false);
  showTrackLoadFailure(message);
  bus.emit('youtube:stop-mode');
}

function createYouTubePlayer(
  videoId: string | null,
  playlistId: string | null = null,
  autoplay = true,
  subIndex = 0,
  options: CreateYouTubePlayerOptions = {},
): void {
  const indexing = isYtIndexing();
  const prime = options.prime === true;
  const inheritedPreReadyPrime = !prime && isYtPriming();
  if (!prime) {
    // A synchronous stop-all-media inside non-YT→YT takeover can fail
    // parking and eagerly precreate a replacement PRIME iframe after the
    // outer load's initial prime reset already ran. The real target claim is
    // the final authority: never let that transient priming bit make its
    // later errors look like silent background-prime failures.
    setYtPriming(false);
    setYtPrimeReady(false);
    setYtPrimeBouncePending(false);
    clearManagedTimer('yt-prime-bounce-timeout');
  }
  if (!isPlaybackModeYouTube() && !indexing && !prime) {
    // No stale-indexing cleanup needed here: `indexing` is false by the gate
    // above, and indexing-session teardown ownership lives in stopYouTubeMode
    // plus loadYouTubeVideo's clear-then-arm step.
    log.warn('[YouTube] createYouTubePlayer aborted - not in YouTube playback mode');
    setYtLoadInProgress(false);
    return;
  }

  // Supersede the PREVIOUS load's scrape/snapshot machinery. The YT→YT reuse
  // path deliberately skips stopYouTubeMode (the usual owner of these clears,
  // player.ts), so without this a stale scrape poll would _finishScrape
  // against the new track (force-(re)load from 0:00 / spurious fetch_failed),
  // and a stale playlist snapshot / first-track fisher would write the NEW
  // player's list under the OLD pid and broadcast it (cross-device
  // subItemsMap poisoning). Session bump kills the poll chain even if a step
  // is already queued; the timer clears are the cheap belt.
  _ifr.scrapeSession += 1;
  clearManagedTimer('yt-scrape-poll');
  clearManagedTimer('yt-scrape-safety');
  clearManagedTimer('yt-playlist-snapshot');
  clearManagedTimer('yt-first-track-fisher');
  clearSnapshotRetries();

  // Set autoplay intent BEFORE any player API call — onStateChange
  // checks this flag to pause-back if autoplay was not requested.
  // Fixes: loadPlaylist() is async, so pauseVideo() on UNSTARTED is a no-op.
  setYtAutoplayIntent(prime ? false : autoplay);

  // Reset sub-index cache so the sub-video auto-advance detector (in
  // updateYouTubeUI) doesn't mistake the initial index of a freshly loaded
  // track for a mid-playlist transition. The cache is populated on the
  // first updateYouTubeUI tick after the player becomes ready.
  setCachedYtPlaylistIdx(-1);
  _ifr.lastPreemptIdx = -1;

  const hostConn = getState('network.hostConn');
  const needsScrape = !hostConn && playlistId !== null;

  // Defense-in-depth against large-playlist memory exhaustion. Single-video
  // mode is enforced at network ingress (handlers.ts) and the add-to-playlist
  // path, but internal re-entry points still pass both IDs from saved meta:
  // the youtube:load bus listener in player.ts is fed raw item.videoId +
  // item.playlistId from playlist.ts.
  // Re-asserting here forces loadVideoById on the reuse path
  // and consistently drops `list` from the fresh-create playerVars, so the
  // YT playlist engine cannot wake up unless we're explicitly scraping or
  // indexing (the only legitimate users of cuePlaylist).
  if (videoId && playlistId && !needsScrape && !indexing) {
    playlistId = null;
  }
  expectYouTubeMetadataVideoId(videoId && !playlistId ? videoId : null);

  if (needsScrape) {
    _ifr.isScrapingPlaylist = true;
    // Bind the requested start position to this scrape session. Repeated uses
    // of the same playlistId must not inherit the previous queue item's last
    // observed sub-index while getPlaylist() is still being scraped.
    _ifr.scrapeStartSubIndex = subIndex;
    setYouTubeSubIndex(subIndex);
    setYtLoadInProgress(true);
    showToast(t('youtube.loading_large_playlist'));
  } else {
    _ifr.isScrapingPlaylist = false;
    _ifr.scrapeStartSubIndex = null;
  }

  let existingPlayer = getYouTubePlayer();
  if (existingPlayer && inheritedPreReadyPrime && !isYtPlayerReady()) {
    // A parking failure can synchronously precreate a PRIME facade whose
    // onReady has not fired before the outer real-target load resumes. IFrame
    // commands against that facade may be dropped. Retire it and construct
    // the requested target declaratively so readiness belongs to that exact
    // occurrence rather than to a best-effort pre-ready postMessage.
    forgetRetainedYouTubePlayer(existingPlayer);
    for (const command of [
      () => existingPlayer?.mute?.(),
      () => existingPlayer?.pauseVideo?.(),
      () => existingPlayer?.stopVideo?.(),
      () => existingPlayer?.destroy?.(),
    ]) {
      try {
        command();
      } catch (error) {
        log.debug('[YouTube] Failed to retire pre-ready player facade:', error);
      }
    }
    if (getYouTubePlayer() === existingPlayer) setYouTubePlayer(null);
    existingPlayer = null;
    setYtPrimed(false);
    setYtPrimeReady(false);
    bus.emit('youtube:zero-start-readiness-changed');
    const container = document.getElementById('youtube-player-container');
    if (container) resetYouTubePlayerHost(container);
  }
  if (existingPlayer?.loadVideoById) {
    if (prime) {
      setYtPriming(false);
      setYtPrimed(true);
      bus.emit('youtube:zero-start-readiness-changed');
      setYtLoadInProgress(false);
      return;
    }

    log.debug('[YouTube] Re-using existing player instance');
    try {
      const sameVideoRestart = pendingSameVideoOccurrenceRestart;
      const retainedTargetProofPending =
        videoId || playlistId
          ? markRetainedPlayerLoadCommand(
              existingPlayer,
              videoId,
              playlistId,
              subIndex,
              !needsScrape && !sameVideoRestart,
            )
          : false;
      if ((needsScrape || indexing) && playlistId) {
        existingPlayer.cuePlaylist({
          list: playlistId,
          listType: 'playlist',
          index: subIndex,
          startSeconds: 0,
        });
      } else if (playlistId) {
        const playlistArgs = {
          list: playlistId,
          listType: 'playlist',
          index: subIndex,
          startSeconds: 0,
        };
        // loadPlaylist() is a load-and-play command. On iOS an async playlist
        // resolution commonly outlives the initiating tap, so using it while
        // autoplay is disabled needlessly trips the browser's autoplay policy.
        // CUED is already a supported pending-sync handoff below; cue first and
        // let the synchronized play owner issue the eventual playVideo().
        if (!autoplay && existingPlayer.cuePlaylist) existingPlayer.cuePlaylist(playlistArgs);
        else existingPlayer.loadPlaylist(playlistArgs);
      } else if (videoId) {
        // A synchronized track transition must not let the persistent iframe
        // emit a few audible frames before the rendezvous barrier is armed.
        // Cue first when autoplay is disabled; the zero-start authority flow
        // performs the hard-muted load/warm cycle once every participant has
        // received the same transition intent. A room that cannot use it
        // recovers through the state/sync messages of the rendezvous path.
        if (
          sameVideoRestart?.sessionId === getCurrentSessionId() &&
          sameVideoRestart.videoId === videoId
        ) {
          // Do not wait for cueVideoById(sameId): WebKit is allowed to coalesce
          // it and emit no fresh CUED event. playlist.ts gets the remainder of
          // this JavaScript task to arm and directly hand off zero-start. Calls
          // outside playlist playback fall back to the former cue behavior on
          // the next task, so a repeated URL load cannot be stranded.
          setManagedTimer(
            SAME_VIDEO_OCCURRENCE_HANDOFF_TIMER,
            () => {
              const restart = pendingSameVideoOccurrenceRestart;
              if (!restart) return;
              if (
                restart.sessionId !== getCurrentSessionId() ||
                restart.videoId !== videoId ||
                restart.queueItemId !== getCurrentQueueItemId()
              ) {
                releaseSameVideoOccurrenceRestart(restart);
                return;
              }
              releaseSameVideoOccurrenceRestart(restart);
              try {
                if (existingPlayer.cueVideoById) existingPlayer.cueVideoById(videoId, 0);
                else existingPlayer.loadVideoById(videoId, 0);
              } catch (error) {
                log.warn('[YouTube] Same-video cue fallback failed', error);
              }
            },
            0,
          );
        } else if (!autoplay && existingPlayer.cueVideoById) {
          existingPlayer.cueVideoById(videoId, 0);
        } else {
          existingPlayer.loadVideoById(videoId);
        }
      }
      // onStateChange handles pausing through the _ytAutoplayIntent flag.
      // loadPlaylist() is async; pauseVideo() on UNSTARTED player is a no-op.
      if (!needsScrape) {
        setYouTubeSubIndex(subIndex);
        // Keep the ordinary readiness poll closed until the new queue
        // occurrence has observed PAUSED (or its short bounded timeout).
        // Otherwise player.ts can consume the pending intent from the old
        // occurrence's PLAYING state before our identity-aware handoff.
        if (!sameVideoRestart && !retainedTargetProofPending) setYtLoadInProgress(false);
      } else {
        // Safety net: the reuse-path scrape relies on onStateChange(CUED) →
        // _pollScrapePlaylist → _finishScrape to clear isScrapingPlaylist +
        // ytLoadInProgress. If CUED never fires (cued-listener race, iframe
        // resumed playback directly without re-entering CUED, etc.) the
        // flags would stay pinned and a youtube:toggle-play would only
        // change the pending start that nothing consumes. Force-clear
        // after the maximum scrape window (15 polls × 300ms ≈ 4.5s, plus
        // generous slack). _finishScrape clears this timer on the happy
        // path so we don't double-clear.
        setManagedTimer(
          'yt-scrape-safety',
          () => {
            if (_ifr.isScrapingPlaylist) {
              log.warn(
                '[YouTube] Scrape safety timer fired. Forcing isScrapingPlaylist + ytLoadInProgress cleanup',
              );
              _ifr.isScrapingPlaylist = false;
              _ifr.scrapeStartSubIndex = null;
              setYtLoadInProgress(false);
              showLoader(false);
            }
          },
          7000,
        );
      }

      // Suppress heartbeat state-sync for 5s after loading a new video.
      // Without this, the host's heartbeat (state:1 from the PREVIOUS video)
      // arrives before YOUTUBE_STATE and wakes the guest via state-sync
      // (hostState=1, ytState≠1 → playVideo), causing the guest to play
      // from position 0 while the host is still loading.
      if (!autoplay) {
        suppressDriftUntil(LOAD_DRIFT_SUPPRESS_MS);
      }
      // Persistent players do not emit onReady again. Activate the same
      // runtime that a fresh iframe gets in onYouTubePlayerReady; omitting
      // the host heartbeat here made the first manual sync work (one fresh
      // snapshot) and every later sync fail after the 10s snapshot TTL.
      ensureYouTubePlaybackRuntime();
      return;
    } catch (e) {
      log.warn('[YouTube] Failed to reuse player, recreating...', e);
      forgetRetainedYouTubePlayer(existingPlayer);
      try {
        existingPlayer.destroy();
      } catch {
        /* best-effort */
      }
      setYouTubePlayer(null);
      bus.emit('youtube:zero-start-readiness-changed');
      const container = document.getElementById('youtube-player-container');
      if (container) resetYouTubePlayerHost(container);
    }
  }

  const playerVars: Record<string, string | number> = {
    autoplay: autoplay ? 1 : 0,
    controls: 0,
    rel: 0,
    modestbranding: 1,
    playsinline: 1,
    origin: window.location.origin,
  };

  if (playlistId) {
    playerVars.listType = 'playlist';
    playerVars.list = playlistId;
    playerVars.index = subIndex;
    if (needsScrape || indexing) playerVars.autoplay = 0;
  }

  const playerOptions: YTPlayerConfig = {
    width: '100%',
    height: '100%',
    playerVars,
    events: {
      onReady: onYouTubePlayerReady,
      onStateChange: onYouTubePlayerStateChange,
      onError: onYouTubePlayerError,
      onAutoplayBlocked: onYouTubeAutoplayBlocked,
      onApiChange: onYouTubePlayerApiChange,
    },
  };

  if (videoId) playerOptions.videoId = videoId;

  try {
    setYouTubePlayer(new YT.Player('youtube-player', playerOptions));
  } catch (error) {
    log.warn('[YouTube] Player construction failed:', error);
    if (prime) {
      setYtPriming(false);
      primePreparationFailed = true;
      setYtLoadInProgress(false);
    } else {
      abandonUnreadyYouTubeLoad('youtube.load_fail');
    }
    return;
  }
  setYouTubeSubIndex(subIndex);

  // A11y: add title to iframe once YouTube API creates it
  requestAnimationFrame(() => {
    const iframe = document.querySelector(
      '#youtube-player-container iframe',
    ) as HTMLIFrameElement | null;
    if (iframe) {
      // Keep the accessible name in the declarative i18n graph. The initial
      // assignment covers this already-connected iframe; subsequent locale
      // changes are re-projected by i18n's subtree translation without a
      // YouTube-owned event subscription that could duplicate on re-init.
      iframe.setAttribute('data-i18n-title', 'common.youtube_video');
      iframe.title = t('common.youtube_video');
    }
  });
}

// ─── Player Events ─────────────────────────────────────────────────

function onYouTubePlayerReady(event: { target: YouTubePlayerInstance }): void {
  if (event.target === getYouTubePlayer() && isYtPlayerReady()) return;
  if (!markYtPlayerReady(event.target)) {
    log.debug('[YouTube] Ignoring stale player ready event');
    return;
  }
  bus.emit('youtube:zero-start-readiness-changed');
  setYtLoadInProgress(false);
  clearManagedTimer('yt-load-timeout');
  log.debug('[YouTube] Player ready');

  const indexing = isYtIndexing();
  if (isYtPriming() && !isPlaybackModeYouTube() && !indexing) {
    // Phase 1 complete: the silent video is cued and the player is ready. Mark
    // it ready for the gesture-bound bounce (primeYouTubePlayer) — do NOT play
    // here. This onReady is async (outside any user gesture), so a playVideo()
    // now would not register as user-initiated on iOS and would fail to unlock.
    // Keep it muted while cued for safety.
    const player = getYouTubePlayer();
    setYtPriming(false);
    setYtPrimeReady(true);
    setYtAutoplayIntent(false);
    try {
      player?.mute?.();
    } catch {
      /* noop */
    }
    return;
  }

  if (!isPlaybackModeYouTube() && !indexing) {
    log.debug('[YouTube] onPlayerReady skipped - mode changed');
    return;
  }

  if (isPlaybackModeYouTube()) {
    applyYouTubeCaptionPolicy(event.target, getCurrentSessionId());
  }

  const player = getYouTubePlayer();
  const indexingSession = getYtIndexingSession();
  if (indexingSession?.playlistId && player?.cuePlaylist) {
    const subIndex = getState('youtube.currentSubIndex') ?? 0;
    player.cuePlaylist({
      list: indexingSession.playlistId,
      listType: 'playlist',
      index: subIndex,
      startSeconds: 0,
    });
    // Don't start loops or sync yet
    return;
  }

  const currentTrack = getState('player.currentTrackMeta');
  const pid = currentTrack?.playlistId as string;

  // ── Playlist Snapshot & Sync (Host Only) ──
  const hostConn = getState('network.hostConn');
  if (!hostConn && pid && !getQueueItemById(getCurrentQueueItemId())?.youtubeVideoIds) {
    if (_ifr.isScrapingPlaylist && player?.cuePlaylist) {
      log.debug('[YouTube] Cueing playlist for backend scrape...', pid);
      const subIndex = getState('youtube.currentSubIndex') ?? 0;
      player.cuePlaylist({ list: pid, listType: 'playlist', index: subIndex, startSeconds: 0 });
    }

    if (player?.getPlaylist) {
      log.debug('[YouTube] Scheduling host-side playlist snapshot:', pid);
      setManagedTimer(
        'yt-playlist-snapshot',
        () => _triggerPlaylistSnapshot(pid),
        PLAYLIST_SNAPSHOT_DELAY_MS,
      );

      // Aggressive First-Track Fisher: Poll fast to catch the first video ID.
      // Makes the 1st track highlight appear almost instantly even without a v= parameter.
      let fisherCount = 0;
      setManagedTimer(
        'yt-first-track-fisher',
        () => {
          // Same fire-time identity check as _triggerPlaylistSnapshot: the
          // fisher may outlive its arming track — never write another
          // track's video id under the captured pid.
          if ((getState('player.currentTrackMeta')?.playlistId as string | undefined) !== pid) {
            clearManagedTimer('yt-first-track-fisher');
            return;
          }
          try {
            const p = getYouTubePlayer();
            const vid = p?.getVideoData?.()?.video_id;
            if (vid) {
              const subMap = getState('youtube.subItemsMap') || {};
              const existing = subMap[pid]?.ids || [];
              // Only update if we don't have IDs yet, or if it's currently a single-track list
              if (existing.length <= 1) {
                updateSubItemIds(pid, [vid]);
              }
              clearManagedTimer('yt-first-track-fisher');
            }
          } catch {
            /* ignore */
          }
          if (++fisherCount > FIRST_TRACK_FISHER_MAX_POLLS)
            clearManagedTimer('yt-first-track-fisher');
        },
        FIRST_TRACK_FISHER_INTERVAL_MS,
        { interval: true },
      );
    }
  }

  ensureYouTubePlaybackRuntime();

  // Notify anyone waiting for the player to become usable, including the URL
  // input path that starts rendezvous sync after a new instance is ready.
  bus.emit('youtube:player-ready');
}

/**
 * Poll player.getPlaylist() until the returned ID count stabilizes, then
 * fire the indexing callback with the final list. Used instead of reading
 * getPlaylist() exactly once at CUED, because YouTube populates the list
 * lazily on large playlists.
 */
const INDEXING_POLL_INTERVAL_MS = 300;
const INDEXING_POLL_MAX_ATTEMPTS = 15; // ~4.5s ceiling

function _pollIndexingPlaylist(
  session: YtIndexingSession,
  prevCount: number,
  attempts: number,
): void {
  // Identity guard covers the WHOLE poll body: if the session was cleared or
  // replaced since this step was scheduled (mode exit, concurrent load's
  // clear-then-arm), a stale closure must not touch the player, fire its
  // callback, or clear someone else's session.
  if (getYtIndexingSession() !== session) return;
  const player = getYouTubePlayer();
  if (!player?.getPlaylist) {
    // Player gone — abandon indexing without invoking the callback
    clearYtIndexingSession();
    showLoader(false);
    return;
  }
  const ids = player.getPlaylist() || [];
  const stabilized = ids.length > 0 && ids.length === prevCount;
  const giveUp = attempts >= INDEXING_POLL_MAX_ATTEMPTS;
  if (stabilized || giveUp) {
    log.debug(`[YouTube] Indexing settled at ${ids.length} items after ${attempts} polls`);
    // Clear AFTER the callback runs: _addYouTubeToPlaylist's isIdle check
    // (player.ts `|| isYtIndexing()`) is evaluated synchronously inside the
    // callback and implements the index-then-autoplay contract — clearing
    // first would silently queue the indexed playlist instead of playing it.
    // The callback's own loadYouTubeVideo clears (and may re-arm) the session
    // via clear-then-arm, hence the identity check before the final clear so
    // we never clobber a session armed during the callback.
    session.onComplete(ids);
    if (getYtIndexingSession() === session) clearYtIndexingSession();
    return;
  }
  // Reschedule through the live scope so scope disposal also kills the chain.
  // Safe because indexing-session identity implies ytScope identity (see
  // YtIndexingSession in _state.ts) — a null scope here means the session
  // was already cleared and the top-of-body identity guard ends the chain.
  getYtScope()?.timer(
    'yt-indexing-poll',
    () => _pollIndexingPlaylist(session, ids.length, attempts + 1),
    INDEXING_POLL_INTERVAL_MS,
  );
}

// ─── Scrape polling (mirrors the indexing poll above) ────────────────
// Same lazy-population problem as indexing: the iframe's cuePlaylist call
// returns CUED before YouTube has finished filling getPlaylist(), and seeking
// from a single-video-mode reuse path leaves stale single-item state for a
// few hundred ms. Reading once at CUED captures empty/stale data; polling
// waits for the count to stabilize.
const SCRAPE_POLL_INTERVAL_MS = 300;
const SCRAPE_POLL_MAX_ATTEMPTS = 15; // ~4.5s ceiling

function _pollScrapePlaylist(session: number, prevCount: number, attempts: number): void {
  // Identity guard (mirror of _pollIndexingPlaylist): if the load this chain
  // belongs to was superseded since this step was scheduled (any new
  // createYouTubePlayer bumps scrapeSession — including the YT→YT reuse path
  // that skips stopYouTubeMode's timer clears), a stale closure must not read
  // the new player or run _finishScrape against the new track.
  if (session !== _ifr.scrapeSession) return;
  const player = getYouTubePlayer();
  if (!player?.getPlaylist) {
    _finishScrape(null);
    return;
  }
  const ids = player.getPlaylist() || [];
  const stabilized = ids.length > 0 && ids.length === prevCount;
  if (stabilized) {
    log.debug(`[YouTube] Scrape settled at ${ids.length} items after ${attempts} polls`);
    _finishScrape(ids);
    return;
  }
  if (attempts >= SCRAPE_POLL_MAX_ATTEMPTS) {
    log.warn(`[YouTube] Scrape gave up after ${attempts} polls (last count: ${ids.length})`);
    _finishScrape(ids.length > 0 ? ids : null);
    return;
  }
  setManagedTimer(
    'yt-scrape-poll',
    () => _pollScrapePlaylist(session, ids.length, attempts + 1),
    SCRAPE_POLL_INTERVAL_MS,
  );
}

/**
 * Apply scrape results: update subItemsMap, switch the iframe to single-video
 * mode, dismiss the loader/toast that was shown when scraping started.
 *
 * On null/empty results we fall back to the entry-point videoId rather than
 * leaving the iframe stranded in CUED — the previous one-shot path silently
 * returned to native playback, but with autoplay=false it would just sit
 * there forever, which is exactly the "infinite loading" symptom on the
 * deferred-playlist navigation flow.
 */
function _finishScrape(ids: string[] | null): void {
  // Happy-path completion — cancel the safety net armed in createYouTubePlayer's
  // reuse-needsScrape branch. No-op when scrape was started fresh (no timer).
  clearManagedTimer('yt-scrape-safety');
  _ifr.isScrapingPlaylist = false;
  setYtLoadInProgress(false);
  showLoader(false);

  const requestedSubIdxRaw = _ifr.scrapeStartSubIndex ?? getState('youtube.currentSubIndex') ?? 0;
  const requestedSubIdx = Number.isFinite(requestedSubIdxRaw) ? requestedSubIdxRaw : 0;
  _ifr.scrapeStartSubIndex = null;

  const player = getYouTubePlayer();
  if (!player) return;

  const currentTrack = getQueueItemById(getState('playlist.currentQueueItemId'));
  const pid = currentTrack?.playlistId as string | undefined;

  if (ids && ids.length > 0) {
    const subIdx = Math.max(0, Math.min(requestedSubIdx, ids.length - 1));
    if (pid) updateSubItemIds(pid, ids);
    log.debug('[YouTube] Scrape captured IDs. Switching to single-video mode');
    setYouTubeSubIndex(subIdx);
    const targetVideoId = ids[subIdx] || ids[0];
    rebindRetainedPlayerActiveTargetToVideo(player, targetVideoId);
    if (!getYtAutoplayIntent() && player.cueVideoById) {
      player.cueVideoById(targetVideoId, 0);
    } else {
      player.loadVideoById?.(targetVideoId, 0);
      if (getYtAutoplayIntent() && player.playVideo) player.playVideo();
    }
    return;
  }

  log.warn('[YouTube] Scrape returned no IDs. Falling back to entry-point video');
  showToast(t('youtube.fetch_failed'));
  const entryVideoId = currentTrack?.videoId as string | undefined;
  if (entryVideoId) {
    setYouTubeSubIndex(0);
    rebindRetainedPlayerActiveTargetToVideo(player, entryVideoId);
    if (!getYtAutoplayIntent() && player.cueVideoById) {
      player.cueVideoById(entryVideoId, 0);
    } else {
      player.loadVideoById?.(entryVideoId, 0);
      if (getYtAutoplayIntent() && player.playVideo) player.playVideo();
    }
  }
}

function onYouTubePlayerError(event: { data: number; target: YouTubePlayerInstance }): void {
  // A destroyed/superseded iframe can still deliver queued API callbacks.
  // Fence by the event's official player identity before touching any shared
  // load, indexing, prime, UI, or playlist state owned by its replacement.
  if (event.target !== getYouTubePlayer()) return;
  const code = event.data;

  // Prime-time error (e.g. silent prime video unavailable): abandon the prime
  // silently and keep the tap-to-play fallback. Must bail before the toast /
  // next-track advance below — priming is a background op with no active
  // YouTube session, so user-facing recovery would be wrong here.
  if (isYtPriming() || isYtPrimeBouncePending()) {
    const failedBounce = isYtPrimeBouncePending();
    const primePlayer = getYouTubePlayer();
    log.warn('[YouTube Prime] player error during prime; tap-to-play fallback remains', code);
    setYtPriming(false);
    setYtPrimed(false);
    if (failedBounce) {
      // An iframe error can arrive after the gesture-bound unMute just like a
      // timeout or synchronous play failure. Retained players must recover the
      // hard-mute/PRIME boundary before readiness is published again.
      recoverPrimeBounceForRetry(primePlayer);
    } else {
      primePreparationFailed = true;
      setYtPrimeBouncePending(false);
      setYtPrimeReady(false);
      bus.emit('youtube:zero-start-readiness-changed');
      clearManagedTimer('yt-prime-bounce-timeout');
    }
    setYtLoadInProgress(false);
    return;
  }

  if (shouldIgnoreRetainedPlayerCallback(event.target)) return;

  log.error('[YouTube] Player error:', code);
  setYtLoadInProgress(false);
  showLoader(false);

  // Indexing in progress when the player errors out (e.g. invalid playlistId,
  // error 150): drop the session so a subsequent Add-playlist attempt for a
  // different ID doesn't fire the stale callback and corrupt the cached
  // sub-items. The loader is already hidden unconditionally above.
  const wasIndexing = isYtIndexing();
  if (wasIndexing) {
    clearYtIndexingSession();
  }

  // Mode gate — mirror of onYouTubePlayerStateChange below. stopYouTubeMode
  // RETAINS the player on iOS (gesture preservation), so a late embed-check
  // error from an abandoned video can arrive AFTER the room left YouTube
  // mode; toasting or advancing the file/system-audio world here would skip
  // the track the user just chose, room-wide. Indexing errors still pass —
  // the add-playlist flow needs its failure feedback below (but never the
  // playlist advance; see the wasIndexing return in the unavailable branch).
  if (!isPlaybackModeYouTube() && !wasIndexing) return;

  // Unavailable video (100 = removed/private, 101 & 150 = embed disabled):
  // there is no recovery path on this track — advance past it so the user
  // isn't stranded. Host runs the advance logic; guests just show the
  // toast and wait for the host's next-track broadcast (mirroring the
  // ENDED handler's ownership model).
  const UNAVAILABLE_CODES = new Set([100, 101, 150]);
  if (UNAVAILABLE_CODES.has(code)) {
    // Ignore stale/spurious unavailable-code errors that must NOT advance the
    // room playlist:
    //   (a) the silent prime video — it can fire a late 100/101/150 during the
    //       prime→real transition (stopVideo + loadVideoById on the reused iOS
    //       iframe) and is never a real room track;
    //   (b) any such error while the player is actually PLAYING — a genuinely
    //       unavailable video can't be in the PLAYING state, so it's a
    //       transition artifact, not a real failure.
    const errPlayer = getYouTubePlayer();
    let erroredVid = '';
    let errState: number | undefined;
    try {
      erroredVid = errPlayer?.getVideoData?.()?.video_id || '';
      errState = errPlayer?.getPlayerState?.();
    } catch {
      /* player in a bad state — fall through to the normal advance */
    }
    if (
      (erroredVid && erroredVid === YOUTUBE_PRIME_VIDEO_ID) ||
      errState === YT.PlayerState.PLAYING
    ) {
      log.debug(
        `[YouTube] Ignoring spurious unavailable error ${code} (vid=${erroredVid}, state=${errState})`,
      );
      return;
    }
    // Identity guard — generalizes the prime special-case above: when we can
    // read BOTH which video errored and which video the room currently
    // intends, a mismatch means the error belongs to a superseded load (the
    // YT→YT reuse path keeps the player instance, so the old video's late
    // embed-check error lands on the new track's watch). Advancing here
    // would skip the just-selected track. Empirically late errors deliver
    // before getVideoData() flips to the new load (the prime guard relies on
    // the same ordering), so a provable mismatch is safe to drop; when
    // either side is unreadable, preserve the fallback behavior below.
    const intendedTrack = getQueueItemById(getState('playlist.currentQueueItemId'));
    const intendedPid = intendedTrack?.playlistId as string | undefined;
    const intendedSubIdx = getState('youtube.currentSubIndex') ?? 0;
    const intendedSubIds = intendedPid ? getPlaylistSubItems(intendedTrack)?.ids || [] : [];
    const intendedVid =
      (intendedSubIds[intendedSubIdx] as string | undefined) ||
      (intendedTrack?.videoId as string | undefined) ||
      '';
    if (!wasIndexing && erroredVid && intendedVid && erroredVid !== intendedVid) {
      log.debug(
        `[YouTube] Ignoring stale unavailable error ${code} (vid=${erroredVid}, intended=${intendedVid})`,
      );
      return;
    }
    // Add-flow failure (indexing an invalid/unavailable playlist): the error
    // belongs to the ADD attempt, not the room's current track — feedback
    // only, never advance the playing queue.
    if (wasIndexing) {
      showToast(t('youtube.video_unplayable'));
      return;
    }
    // A guest and a PRO device speak for themselves only: the room may well go
    // on playing it. A PRO room that moves on says so when it does.
    if (getState('room.context').kind === 'pro' || getState('network.hostConn')) {
      showVideoRefusal('youtube.device_unavailable');
      routeCurrentProYouTubeObservation('unavailable');
      return;
    }
    // A paused room stays paused. The next Play meets the same refusal.
    const pausedWhileLoading = isYouTubeLoadPaused();
    if (
      pausedWhileLoading ||
      (!_ifr.playbackWanted &&
        !isYouTubePlayRequested() &&
        !isPlaybackPlayingYouTube() &&
        !isYouTubeStartUnderWay())
    ) {
      // The load is over. A Play must not wait for it any longer.
      if (pausedWhileLoading) cancelPendingYouTubeStartFromSync();
      showVideoRefusal('youtube.video_unplayable');
      return;
    }
    passOverUnavailableVideo();
    return;
  }

  // Generic API/engine failures describe this iframe, not room-wide content
  // availability. A PRO controller's local failure must not skip a track that
  // other participants can still play; only the content-error branch above
  // can submit an unavailable observation. The player itself did load, so the
  // words must not send anybody to their network; only the Standard host, who
  // has the room's next track to choose, is told to go on.
  if (wasIndexing) showToast(t('youtube.device_unavailable'));
  else if (getState('room.context').kind === 'pro' || getState('network.hostConn')) {
    showVideoRefusal('youtube.device_unavailable');
  } else showVideoRefusal('youtube.device_unavailable_next');
}

/**
 * Browser autoplay policy is not a media failure. Playlist indexing is
 * asynchronous, so iOS can legitimately lose the user-gesture window before
 * the resolved first video reaches playVideo(). Keep the selected occurrence
 * in place and ask for one explicit tap instead of letting the unavailable
 * watchdog advance to the second item.
 */
function onYouTubeAutoplayBlocked(event: { target: YouTubePlayerInstance }): void {
  if (event.target !== getYouTubePlayer()) return;
  if (shouldIgnoreRetainedPlayerCallback(event.target)) return;
  if (!isPlaybackModeYouTube() || isYtIndexing() || isYtPriming()) return;
  if (!getCurrentQueueItemId() || !getYtAutoplayIntent()) return;

  log.info('[YouTube] Scripted playback was blocked; waiting for an explicit user tap');
  _ifr.unavailableStuckSince = null;
  showLoader(false);
  showYouTubeSyncOverlay(true);
}

function onYouTubePlayerApiChange(event: { target: YouTubePlayerInstance }): void {
  if (event.target !== getYouTubePlayer() || !isPlaybackModeYouTube()) return;
  applyYouTubeCaptionPolicy(event.target, getCurrentSessionId());
}

/**
 * The start claim kinds in the order the state router asks their owners (a
 * type only: no kind ships).
 */
type YouTubeStartStateRouteOrder = readonly [
  'pro-arm',
  'standard-run',
  'standard-recovery',
  'legacy-rendezvous',
  'pro-direct',
];

/**
 * The state router's decisions, one per kind in the order: whether that
 * kind's owner consumes the state, or 0 for never. A start claim kind missing
 * from the order makes this never, so it does not compile.
 */
type YouTubeStartStateRoutes<Order extends readonly YouTubeStartClaimKind[]> = [
  Exclude<YouTubeStartClaimKind, Order[number]>,
] extends [never]
  ? { readonly [Index in keyof Order]: ((state: number) => boolean) | 0 }
  : never;

/**
 * Each owner is asked through a closure when a state arrives, so its live
 * binding answers and none is read while this module loads.
 */
const youtubeStartStateRoutes: YouTubeStartStateRoutes<YouTubeStartStateRouteOrder> = [
  // The coordinator-free PRO arm, from warm-up to release.
  (state) => handleYouTubeAuthorityPlayerState(state),
  // The zero-start run's hard-muted warm-up.
  (state) => handleYouTubeZeroStartPlayerState(state),
  // A recovery that owns the iframe's events.
  () => isYouTubeStartRecoveryActive(),
  // The legacy rendezvous's local start hold on a Standard host (not its
  // Stage-2 wait). A negative local offset may intentionally keep this
  // speaker paused after room playback has begun. The owner installs its
  // reader before pauseVideo, including synchronous iframe callbacks before
  // the timer has been armed.
  () => isStandardHostYouTubeLocalStartPending(),
  // The PRO direct COMMIT's local wait consumes nothing.
  0,
];

/**
 * The iframe state router: ask the YouTube start owners, in order, whether
 * one consumes this state; the first that does ends the ask. The start owners
 * own every transient player state their hard-muted warm-ups produce, so they
 * consume those events before the events can change the ordinary playback
 * projection, UI, queue progression or room broadcast. On the real release
 * PLAYING the zero-start controller first closes its in-flight phase and
 * answers false, so that one event continues through the ordinary path
 * exactly once; the PRO arm does the same.
 */
function routeYouTubeStartPlayerState(state: number): boolean {
  return youtubeStartStateRoutes.some((route) => route && route(state));
}

function onYouTubePlayerStateChange(event: { data: number; target: YouTubePlayerInstance }): void {
  // The IFrame API may flush state queued by a player after a replacement has
  // already claimed the global slot. Never project that retired player's
  // state into the new queue occurrence.
  if (event.target !== getYouTubePlayer()) return;
  paceYouTubeUILoop();
  if (event.target === resettingResidentPlayer) return;
  const indexing = isYtIndexing();
  const player = getYouTubePlayer();
  if (!player) return; // Player destroyed during async state transition
  const state = event.data;

  if (shouldIgnoreRetainedPlayerCallback(event.target, state)) return;

  const sameVideoRestart = pendingSameVideoOccurrenceRestart;
  if (sameVideoRestart && isCurrentSameVideoOccurrenceRestart(sameVideoRestart)) {
    // Quarantine callbacks from the outgoing occurrence until pause has
    // established an ordering boundary. In particular, neither a late CUED
    // nor a late PLAYING may consume the new queue occurrence's pending start.
    if (sameVideoRestart.handoffRequested && state === YT.PlayerState.PAUSED) {
      completeSameVideoOccurrenceHandoff(sameVideoRestart);
    }
    return;
  }

  if (
    state === YT.PlayerState.PLAYING &&
    (isYtPrimeBouncePending() || (isYtPrimeReady() && !isPlaybackModeYouTube() && !indexing))
  ) {
    setYtPrimeBouncePending(false);
    setYtPrimeReady(false);
    setYtPrimed(true);
    bus.emit('youtube:zero-start-readiness-changed');
    clearManagedTimer('yt-prime-bounce-timeout');
    setYtAutoplayIntent(false);
    try {
      player.pauseVideo?.();
    } catch (e) {
      log.debug('[YouTube Prime] pause after bounce failed:', e);
    }
    if (isRetainedYouTubePlayerParked(player)) {
      ensureRetainedYouTubePlayerHardMuted(player);
    }
    return;
  }

  // The persistent iframe can deliver the silent prime video's final
  // PLAYING/PAUSED transition after loadYouTubeVideo has already cleared the
  // bounce flag and claimed YouTube mode for a real track. Never project that
  // stale transition into room playback state or broadcast the prime video to
  // guests. A PLAYING straggler is paused defensively to avoid an audio flash.
  let stateVideoId = '';
  try {
    stateVideoId = player.getVideoData?.()?.video_id || '';
  } catch {
    /* unreadable transition identity; use the normal guarded path below */
  }
  const intendedTrack = getQueueItemById(getState('playlist.currentQueueItemId'));
  const intendedVideoId =
    (intendedTrack?.videoId as string | undefined) ||
    (getState('player.currentTrackMeta')?.videoId as string | undefined) ||
    '';
  if (
    isPlaybackModeYouTube() &&
    YOUTUBE_PRIME_VIDEO_ID &&
    stateVideoId === YOUTUBE_PRIME_VIDEO_ID &&
    intendedVideoId !== YOUTUBE_PRIME_VIDEO_ID
  ) {
    if (state === YT.PlayerState.PLAYING) player.pauseVideo?.();
    log.debug(`[YouTube Prime] Ignoring stale state ${state} after real-video takeover`);
    return;
  }

  // Target proof is independent of projection: authority/zero-start may hold a
  // healthy CUED target longer than the load deadline while consuming events,
  // so the reused-feedback check runs first, before any start owner is asked.
  const staleReusedFeedback = isStaleReusedPlayerFeedback(player, state);
  if (
    state === YT.PlayerState.PLAYING &&
    !staleReusedFeedback &&
    isTrackLoadFailureNoticed(getCurrentQueueItemId())
  ) {
    forgetTrackLoadFailureNotice();
  }
  if (routeYouTubeStartPlayerState(state)) {
    consumeYouTubeStartOwnedState(player, state);
    return;
  }

  if (!isPlaybackModeYouTube() && !indexing) return;
  if (staleReusedFeedback) return;

  observeYouTubeNativeControlState(player, state);

  if (state !== YT.PlayerState.ENDED) {
    cancelGuestEndedFallback();
    // Repeated ENDED callbacks must not keep replacing the pending host
    // restart. Only live progress beyond that physical end releases its latch.
    try {
      if (player.getPlayerState() !== YT.PlayerState.ENDED) {
        clearStandardHostAutomaticEnd();
        consumedStandardHostRepeatOneEnd = null;
      }
    } catch {
      /* Unreadable live state cannot prove a new end episode. */
    }
  }

  if (
    isPlaybackModeYouTube() &&
    (state === YT.PlayerState.PLAYING || state === YT.PlayerState.CUED)
  ) {
    applyYouTubeCaptionPolicy(player, getCurrentSessionId());
  }

  if (state === YT.PlayerState.PLAYING) {
    // A successful PLAYING transition proves that this persistent iOS iframe
    // has crossed WebKit's user-gesture gate. Record it for future mode and
    // room transitions instead of relying on stopYouTubeMode to guess.
    if (IS_IOS && !isYtPrimed()) {
      setYtPrimed(true);
      bus.emit('youtube:zero-start-readiness-changed');
    }

    // Host: If playlist sub-item data is still missing, attempt immediate snapshot.
    // This allows immediate Next/Prev navigation and highlights as soon as playback starts.
    const hostConn = getState('network.hostConn');
    if (!hostConn) {
      const currentTrack = getQueueItemById(getState('playlist.currentQueueItemId'));
      const pid = currentTrack?.playlistId;
      if (pid && !getPlaylistSubItems(currentTrack)?.ids.length) {
        log.debug('[YouTube] Playback started. Triggering immediate playlist snapshot');
        _triggerPlaylistSnapshot(pid);
      }
    }

    // A controller's iframe/OS/headset PLAY reaches the iframe before
    // MUSIXQUARE playback state. Preserve only a proven native PLAY so
    // the authority listener can promote it instead of pause-backing it.
    preserveNativeControllerPlayBeforeAutoplayGuard(player);

    // Pause-back if autoplay was not intended (e.g. loadPlaylist async path).
    if (!getYtAutoplayIntent()) {
      player?.pauseVideo?.();
      showLoader(false);
      // Existing-player async load completed — if a caller (URL-input or
      // playTrack) armed the rendezvous flag, consume it now so autoplay
      // kicks in without waiting for another 'youtube:player-ready' (which
      // only fires on brand-new player instances).
      const pendingAutoSync = consumePendingAutoSyncOnReadyFromIframe();
      if (pendingAutoSync) {
        bus.emit('youtube:auto-play', pendingAutoSync);
      } else {
        setPlaybackYouTubePaused();
      }
      return; // Don't broadcast or update UI yet
    }

    // Block-to-block YT-to-YT track transition: playTrack armed
    // _pendingAutoSyncOnReady but issued the load with autoplay=true,
    // so we passed straight through the pause-back guard above. Without
    // consuming the flag here the rendezvous would never fire (only
    // sub-video transitions had a path) and guests would drift after
    // every block switch. Pass isTrackTransition=true so the handler
    // pauses + uses the longer TRACK_TRANSITION_RENDEZVOUS_MS instead
    // of the URL-input STAGE2 delay.
    //
    // `?? true` is a conservative fallback when a caller omits
    // isTrackTransition: use the longer 4s rendezvous so a YT-to-YT switch
    // cannot drift. Current call sites set the flag explicitly.
    const pendingAutoSync = consumePendingAutoSyncOnReadyFromIframe();
    if (pendingAutoSync) {
      bus.emit('youtube:auto-play', {
        ...pendingAutoSync,
        isTrackTransition: pendingAutoSync.isTrackTransition ?? true,
      });
    }

    noteYouTubePlaying();
    showYouTubeSyncOverlay(false);
    showLoader(false);
    setPlaybackYouTubePlaying();
    bus.emit('ui:update-play-state', true);
  } else if (state === YT.PlayerState.PAUSED) {
    // A video that never played rests like this after its start failed, too.
    // During the alignment wait the report belongs to a press before that Play.
    if (_ifr.hasPlayed && !isYouTubeAutoSyncPending()) endYouTubePlaybackRequest();
    showYouTubeSyncOverlay(false);
    showLoader(false);
    setPlaybackYouTubePaused();
    bus.emit('ui:update-play-state', false);
  } else if (state === YT.PlayerState.CUED) {
    // Read the live session (not the `indexing` boolean captured at handler
    // entry) so the poll chain is keyed to the exact session this CUED
    // belongs to. The handler is synchronous, so no session can change
    // between entry and here — this is about passing identity, not freshness.
    const indexingSession = getYtIndexingSession();
    if (indexingSession) {
      log.debug('[YouTube] CUED during indexing. Polling for full list');
      // YouTube populates getPlaylist() lazily for large playlists — a
      // 100-track list commonly returns ~10 items on the first read after
      // CUED. Firing the callback immediately would cache a truncated list
      // and the playlist would "end" at sub-video 10. Poll until the count
      // stabilizes (same count twice in a row) or a safety ceiling.
      _pollIndexingPlaylist(indexingSession, -1, 0);
      return;
    }

    const hostConn = getState('network.hostConn');
    if (!hostConn && _ifr.isScrapingPlaylist) {
      log.debug('[YouTube] CUED during scrape. Polling getPlaylist() for stable list');
      // _ifr.isScrapingPlaylist stays true until _finishScrape runs so a
      // second CUED transition during the poll doesn't double-trigger.
      _pollScrapePlaylist(_ifr.scrapeSession, -1, 0);
      return;
    }

    // Persistent-player transitions now cue the incoming video before any
    // shared start. A reused iframe does not emit onReady again, so CUED is
    // the deterministic hand-off point for the pending zero-start/legacy
    // rendezvous intent armed by playlist.ts.
    const pendingAutoSync = consumePendingAutoSyncOnReadyFromIframe();
    if (pendingAutoSync) {
      bus.emit('youtube:auto-play', pendingAutoSync);
    }
    return;
  } else if (state === YT.PlayerState.ENDED) {
    // Event delivery can lag behind a seek/repeat or a reused iframe load.
    // ENDED is authority to retire/advance only while the live player agrees.
    try {
      if (player.getPlayerState() !== YT.PlayerState.ENDED) return;
    } catch {
      return;
    }
    const queueItemId = getCurrentQueueItemId();
    const expectedVideoId = queueItemId
      ? getExpectedYouTubeVideoId(queueItemId, getState('youtube.currentSubIndex') ?? -1)
      : '';
    if (expectedVideoId && stateVideoId && stateVideoId !== expectedVideoId) return;
    if (routeCurrentProYouTubeObservation('ended')) return;
    if (isStandardHostYouTubeManualOffsetEndpoint()) {
      const duration = player.getDuration?.() || 0;
      const localTime = player.getCurrentTime?.() || 0;
      const canonicalTime = toCanonicalYouTubeTime(localTime, duration);
      const appliedOffset = getState('sync.youtubeCoordinatorAppliedOffset') || 0;
      if (
        canonicalTime < duration - 0.05 &&
        shouldNeutralizeStandardHostYouTubeOffsetAtEnd(
          localTime,
          canonicalTime,
          duration,
          appliedOffset,
        )
      ) {
        // A positive host-local offset can make the physical iframe end before
        // the room timeline. Remove that offset, resume from the unchanged
        // canonical position, and consume this early ENDED callback so it can
        // never advance guests or the queue.
        bus.emit('youtube:set-coordinator-manual-offset', 0);
        setYtAutoplayIntent(true);
        player.playVideo?.();
        log.debug('[YouTube] Neutralized early standard-host local end');
        return;
      }
      if (consumeStandardHostAutomaticEnd(player, canonicalTime, duration)) return;
    }
    // Host: advance through sub-videos or fall through to next queue track.
    // Guest: keep youtubeUILoop alive — the iframe may auto-advance to the
    // next sub-video in a playlist, and updateYouTubeUI's guest auto-advance
    // suppression (pause + wait for host) needs the loop running to detect
    // the sub-index change.
    //
    // Do not touch youtubeSyncLoop here. The active
    // playback runtime starts/reconciles it, while stopYouTubeMode stops it.
    // ENDED is a transient state during
    // sub-video advance — clearing here would have to be paired with a
    // restart in every recovery branch. In particular, the `advanced` branch
    // needs the existing loop to retain host playback data. Queue-ended cases go through
    // playlist:next-track → stopYouTubeMode, which still clears it.

    const hostConn = getState('network.hostConn');
    if (!hostConn) {
      // Host: skip IDLE state transition to prevent UI flash — next-track
      // will call stopAllMedia({ silent: true }) which handles state internally.
      //
      // Repeat-one (natural end only): restart the current video in place.
      // We intentionally handle this HERE rather than inside playNextTrack,
      // because playNextTrack is also called from manual Next buttons and
      // media-session skip — those should advance normally regardless of
      // repeat-one, matching Spotify / Apple Music behaviour.
      const repeatMode = getState('playlist.repeatMode') || 0;
      if (repeatMode === 2) {
        if (!consumeStandardHostRepeatOneEnd(player, expectedVideoId || stateVideoId)) return;
        log.debug('[YouTube] Ended with repeat-one, restarting current video...');
        restartRepeatOneAfterStandardHostManualOffsetSettles(player);
        return;
      }

      // Single-video mode: try to advance to the next sub-video within the
      // current YouTube playlist first (via loadVideoById, using snapshotted
      // subItemsMap). Only fall back to the MUSIXQUARE queue's next track
      // when we've reached the end of the sub-items list.
      let advanced = false;
      bus.emit('youtube:try-next-internal', (ok: boolean) => {
        advanced = ok;
      });
      if (advanced) {
        log.debug('[YouTube] Ended, advancing to next sub-video...');
        // youtubeSyncLoop stays alive (see ENDED-branch comment above) —
        // the player is being reused for the next sub-video, so the
        // existing heartbeat keeps broadcasting fresh snapshots to guests.
        return;
      }
      clearManagedTimer('youtubeUILoop');
      log.debug('[YouTube] Ended, playing next track...');
      bus.emit('playlist:next-track');
    } else {
      // Guest: DON'T go IDLE immediately — host is about to send YOUTUBE_STATE
      // with the next video. If we set IDLE now, handleYouTubeState() would
      // drop the message (not in YouTube mode guard). Wait up to 5s
      // for the host's next-track command; fall back to IDLE if nothing arrives.
      log.debug('[YouTube] Guest: video ended. Waiting for host next-track');
      armGuestEndedFallback(player);
    }
    return; // Don't broadcast ENDED — guest handles locally, prevents race with next-track
  }

  // Host broadcasts state to guests (skip if UI already broadcast within 300ms)
  const hostConn = getState('network.hostConn');
  const now = Date.now();
  // CRITICAL: skip while a scheduled rendezvous (yt-auto-sync) is active.
  // During that window the player transitions PAUSED → BUFFERING → PLAYING
  // (pause, seek, wait, play) and onStateChange fires for each transition.
  // If the 300ms UI-dedupe cooldown elapses during this ~1s+ window,
  // onStateChange will broadcast an auxiliary YOUTUBE_STATE{state:2, no
  // hostPlayAt} for the transient PAUSED state — which the guest interprets
  // as "host paused" and cancels its pending yt-clock-action, leaving guest
  // paused while host resumes at the end of the rendezvous.
  // scheduleYtAutoSync already broadcasts the authoritative state+hostPlayAt
  // at the start of its sequence, so suppressing these in-flight auxiliary
  // broadcasts is safe.
  const syncInFlight = isYouTubeStartRoomStateHeld();
  const coordinatorNudgeInFlight = !!getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER);
  // State-aware cooldown: only suppress if same state was broadcast within 300ms.
  // Deduplicate by state as well as time. A time-only cooldown would swallow a
  // rapid pause→play transition and leave guests stale until the next heartbeat.
  const isDuplicateState =
    state === _ifr.lastBroadcastState && now - _ifr.lastStateBroadcast < STATE_BROADCAST_DEDUP_MS;
  if (
    !hostConn &&
    getState('room.context').kind !== 'pro' &&
    player?.getCurrentTime &&
    !syncInFlight &&
    !coordinatorNudgeInFlight &&
    !isDuplicateState
  ) {
    _ifr.lastStateBroadcast = now;
    _ifr.lastBroadcastState = state;
    const queueItemId = getCurrentQueueItemId();
    if (queueItemId) {
      broadcast({
        type: MSG.YOUTUBE_STATE,
        queueItemId,
        state,
        time: toCanonicalYouTubeTime(player.getCurrentTime(), player.getDuration?.() || 0),
        subIndex: getState('youtube.currentSubIndex') ?? -1,
        videoId: player.getVideoData?.()?.video_id || '',
        title: player.getVideoData?.()?.title || '',
        hostClock: getHostNow(),
      });
    }
  }
}

// ─── YouTube UI Update Loop ────────────────────────────────────────

function updateYouTubeUI(): void {
  const player = getYouTubePlayer();
  if (!player || !isPlaybackModeYouTube() || !player.getCurrentTime) return;

  // While zero-start is preparing/armed/scheduled/starting, the controller
  // is the sole owner of the iframe timeline. The legacy UI loop must not
  // heal a heartbeat, project the warm-up position, or mistake a transient
  // CUED/BUFFERING state for unavailable/native auto-advance. The real
  // release PLAYING closes `inFlight` synchronously in the state handler,
  // after which the ordinary loop resumes without a second code path.
  if (isYouTubeStartArmBusy()) return;

  // The UI loop and heartbeat have separate timer keys. If any unrelated
  // cleanup accidentally clears only the heartbeat, keep an active host from
  // silently running until every guest snapshot expires.
  healYouTubeHostHeartbeat();

  // YouTube answers from the values it last posted, so a dead iframe shows no
  // error here; a throw only means the player cannot be read on this tick.
  let currentTime: number;
  try {
    currentTime = player.getCurrentTime();
  } catch {
    return;
  }

  try {
    const rawDuration = player.getDuration?.() || 0;
    const playlistIdx = player.getPlaylistIndex?.() ?? -1;
    const state = player.getPlayerState?.() ?? -1;

    // Hidden while paused, or CUED/UNSTARTED with no play intent, nothing
    // below needs the normal cadence: media cannot advance, native seeks are
    // only observed while visible, and the unavailable-skip is foreground
    // only. Playing, buffering, ENDED and every visible state keep
    // UI_LOOP_INTERVAL_MS.
    paceYouTubeUILoop(
      document.hidden && (state === 2 || ((state === -1 || state === 5) && !getYtAutoplayIntent())),
    );

    // getVideoData() crosses into the iframe. Read it at most once per tick
    // and share that result with every consumer below.
    let tickVideoData: ReturnType<YouTubePlayerInstance['getVideoData']> | null = null;
    const readVideoData = () =>
      tickVideoData === null ? (tickVideoData = player.getVideoData?.()) : tickVideoData;

    observeYouTubeNativeControlPosition(player, false, { getVideoData: readVideoData });

    if (state === YT.PlayerState.ENDED) {
      retryProEndedAtCanonicalBoundary(player, currentTime, rawDuration);
      if (
        isStandardHostYouTubeManualOffsetEndpoint() &&
        (standardHostAutomaticEnd || getStandardHostYouTubeAutomaticOffset() > 0)
      ) {
        // The boundary already ran for this exact occurrence. Its iframe can
        // remain ENDED until the next load; avoid re-entering the handler on
        // every UI tick without suppressing a replacement occurrence.
        if (
          standardHostAutomaticEnd?.phase === 'consumed' &&
          isCurrentStandardHostAutomaticEnd(standardHostAutomaticEnd)
        )
          return;
        onYouTubePlayerStateChange({ data: YT.PlayerState.ENDED, target: player });
        // A completed boundary may synchronously load another occurrence.
        // Never publish this outgoing tick over the successor's metadata/UI.
        if (!isStandardHostYouTubeEndHoldActive()) return;
      }
    }

    const canonicalTime = toCanonicalYouTubeTime(currentTime, rawDuration);
    const appliedHostOffset = getState('sync.youtubeCoordinatorAppliedOffset') || 0;
    if (
      shouldNeutralizeStandardHostYouTubeOffsetAtEnd(
        currentTime,
        canonicalTime,
        rawDuration,
        appliedHostOffset,
      )
    ) {
      // Standard rooms still derive natural end and native playlist advance
      // from the host iframe. Bring the physical and canonical clocks back
      // together before either reaches that boundary; the offset remains
      // participant-local everywhere else in the track.
      bus.emit('youtube:set-coordinator-manual-offset', 0);
      return;
    }

    // iOS fallback for older/quirky iframe builds that do not deliver
    // onAutoplayBlocked. CUED is normally healthy, but if a synchronized play
    // is explicitly intended and it remains CUED, WebKit is waiting for a tap.
    const iosGestureBlockedCandidate =
      IS_IOS && getYtAutoplayIntent() && (state === -1 || state === 5);
    if (iosGestureBlockedCandidate) {
      if (!getYtIOSWatchdog()) setYtIOSWatchdog(Date.now());
      if (Date.now() - getYtIOSWatchdog()! > IOS_WATCHDOG_MS) {
        showYouTubeSyncOverlay(true);
      }
    } else if (state === 1 || state === 2) {
      // Only clear watchdog on definitively successful states (PLAYING/PAUSED).
      // Clearing on BUFFERING(3) would reset the timer if a stuck player
      // briefly flickers through BUFFERING during initialization.
      setYtIOSWatchdog(null);
    }

    if (!_ifr.isScrapingPlaylist) {
      updateLiveStreamDetection(rawDuration, state);
    }

    // A start from the top asks once whether the video is a live; a slow iframe
    // can name it later. A start still aligning its guests asks by itself.
    if (
      state === 1 &&
      isUnresolvedFreshYouTubeStart(player) &&
      !isYouTubeStartRoomStateHeld() &&
      readVideoData()?.isLive
    ) {
      joinLateNamedYouTubeLive();
    }

    // ── Host-side title sync (mirrors guest's handleYouTubeState path) ──
    // currentTrackMeta is initialized from the playlist row, which carries
    // the playlist's name (or the "loading…" oEmbed placeholder if the
    // URL preview hadn't resolved yet) — not the actual sub-video title.
    // Guests update from data.title in YOUTUBE_STATE/SYNC broadcasts; the
    // host had no equivalent self-update, so its now-playing display stayed
    // stuck on the playlist name even after the iframe knew the real title.
    // Pull it from getVideoData(), which is the same source used in the
    // outgoing broadcast just below in broadcastYouTubeSync. The setState
    // call is a no-op when nothing changed (same-ref check inside).
    let hostVideoDataHasExactAuthor = false;
    if (!getState('network.hostConn')) {
      const videoData = readVideoData();
      const vTitle = videoData?.title;
      if (vTitle && isVideoDataForCurrentSelection(videoData?.video_id, playlistIdx)) {
        hostVideoDataHasExactAuthor = typeof videoData.author === 'string';
        updatePlaybackTrackDetails({
          title: vTitle,
          ...(typeof videoData.author === 'string' ? { artist: videoData.author } : {}),
        });
        persistResolvedYouTubeTitle(getCurrentQueueItemId(), videoData?.video_id || '', vTitle);
      } else if (vTitle) {
        // loadVideoById can briefly report the outgoing video's metadata.
        // Retry on the next UI tick instead of publishing a stale channel.
        _ifr.videoDataPollCount = VIDEO_DATA_POLL_EVERY_NTH_TICK - 1;
      }
    }

    // ── Unavailable-video heuristic (host-only) ────────────────────
    // Some "unavailable" states (region lock, age-gate, certain private
    // videos) render an error UI inside the iframe without firing
    // onError through the API. Detect by measuring how long the player
    // sits in a non-playing state, and auto-advance past the broken
    // track. Host-only: a stuck guest is usually a local network issue,
    // and skipping locally would diverge from host state.
    //
    // Excluded cases (each is a legitimate stall, not "unavailable"):
    //   - iOS gate overlay visible — user hasn't tapped yet
    //   - document.hidden — browser may throttle the iframe
    //   - isScrapingPlaylist — CUED is intentional while indexing IDs
    //   - PLAYING/PAUSED — video is fine (ads live here too)
    //   - no network on this device — no video can load, so none is to blame
    const isHost = !getState('network.hostConn');
    // A start released by the zero-start protocol reports no PLAYING of its own.
    if (state === 1 && isPlaybackPlayingYouTube()) noteYouTubePlaying();
    // CUED is only a failure candidate after an actual play intent. A track
    // deliberately prepared for manual start may remain CUED indefinitely and
    // must never auto-skip merely because the listener has not pressed Play.
    // Nor may BUFFERING of a paused video: its seek can buffer for as long as
    // the network needs. A press on Play stays recorded until a pause or the
    // next load, because a start that fails clears the intent and leaves the
    // video UNSTARTED. An iPhone may only be waiting for a tap there. The load
    // alone already reads as playing, so UNSTARTED also needs a start that was
    // asked for since: a first video rests there until Play is pressed.
    if (
      getYtPlayRequest() !== _ifr.pausedPlayRequest &&
      (getYtAutoplayIntent() || isPlaybackPlayingYouTube())
    ) {
      _ifr.playbackWanted = true;
    }
    const startAskedSinceLoad =
      getYtPlayRequest() !== _ifr.playRequestBeforeLoad || isYouTubeStartUnderWay();
    const stuckStateEligible =
      (state === 3 && _ifr.playbackWanted) ||
      (state === -1 && _ifr.playbackWanted && startAskedSinceLoad && (!IS_IOS || isYtPrimed())) ||
      ((state === -1 || state === 5) && isYouTubePlayRequested());
    const iosOverlayVisible =
      document.getElementById('youtube-ios-sync-overlay')?.style.display === 'flex';
    const stuckEligible =
      isHost &&
      // Every PRO endpoint has no hostConn. Its buffering alone cannot prove
      // the room's content is unavailable, even when it has playback control.
      getState('room.context').kind !== 'pro' &&
      stuckStateEligible &&
      !isYouTubeLoadPaused() &&
      !iosOverlayVisible &&
      !document.hidden &&
      !isBrowserReportedOffline() &&
      !_ifr.isScrapingPlaylist;
    if (stuckEligible) {
      if (!_ifr.unavailableStuckSince) _ifr.unavailableStuckSince = Date.now();
      if (Date.now() - _ifr.unavailableStuckSince > UNAVAILABLE_STUCK_THRESHOLD_MS) {
        log.error(`[YouTube] Player stuck in state ${state}. Treating as unavailable, skipping`);
        _ifr.unavailableStuckSince = null;
        passOverUnavailableVideo();
        return;
      }
    } else {
      _ifr.unavailableStuckSince = null;
    }

    // Pre-empt slow native auto-advance. When the iframe's native playlist
    // engine is active (playlistIdx !== -1), its automatic transition to
    // the next video can stall for several seconds on large playlists.
    // Intercepting 0.5~0.8s before the track ends lets us swap to
    // single-video mode ourselves and keep guests in sync.
    const hostConn = getState('network.hostConn');
    if (!hostConn && playlistIdx !== -1 && state === 1 && _ifr.lastPreemptIdx !== playlistIdx) {
      const timeRemaining = rawDuration - canonicalTime;
      if (rawDuration > 0 && timeRemaining <= 0.8 && timeRemaining > 0) {
        log.debug(
          `[YouTube] Pre-empting native auto-advance (remaining: ${timeRemaining.toFixed(2)}s)`,
        );
        _ifr.lastPreemptIdx = playlistIdx;
        // Route a PRO playlist boundary through the authority seam rather than
        // exposing a public `next` command. An authorized controller reports
        // the current video's near-end observation; an ordinary listener is
        // consumed locally without mutating the room. Standard rooms retain
        // the legacy internal-navigation fallback below.
        if (routeCurrentProYouTubeObservation('ended')) return;
        bus.emit('youtube:try-next-internal', () => {});
        return;
      }
    }

    // Reset cache when playlist sub-index changes (= different video)
    let subIndexJustChanged = false;
    if (playlistIdx !== getCachedYtPlaylistIdx()) {
      subIndexJustChanged = true;
      const prevIdx = getCachedYtPlaylistIdx();
      setCachedYtPlaylistIdx(playlistIdx);
      setCachedYtDuration(0);
      resetLiveStreamDetection();
      _ifr.lastVideoTitle = '';
      _ifr.lastDurationVideoId = ''; // Force videoId re-read on next getVideoData poll

      // This tick deliberately skips getVideoData while subItemsMap supplies
      // the immediate title. Arm the counter so the next tick polls the exact
      // video's author instead of waiting for the usual cadence.
      _ifr.videoDataPollCount = VIDEO_DATA_POLL_EVERY_NTH_TICK - 2;

      const hostConn = getState('network.hostConn');

      // ── Guest-side: suppress independent auto-advance ──────────────
      // YouTube iframe auto-advances to the next video in a playlist
      // independently on each device. In a Mix (RD...) playlist, the order
      // is personalized per device, so the guest's "next" video is likely
      // DIFFERENT from the host's. If we let the guest play freely,
      // videoId mismatch detection (handleYouTubeSync, 3s heartbeat)
      // eventually corrects it via loadVideoById, but this causes 3-6s
      // of the guest playing the wrong video from position 0.
      //
      // Immediately pause the guest and let the host's YOUTUBE_STATE
      // (which arrives with the correct videoId and hostPlayAt within ~1s)
      // drive the transition. This eliminates the wrong-video window.
      if (hostConn && prevIdx !== -1 && playlistIdx >= 0) {
        log.info(
          `[YouTube] Guest: suppressing auto-advance ${prevIdx} → ${playlistIdx}. Pausing, waiting for host command`,
        );
        try {
          player.pauseVideo?.();
        } catch {
          /* noop */
        }
        // Do NOT return here — fall through so title, duration, and seekbar
        // UI updates still run. The pause is enough to suppress playback;
        // returning early would freeze the UI on the previous track's metadata.
      }

      const currentTrack = getQueueItemById(getState('playlist.currentQueueItemId'));
      // A playlist can cross channels. Clear the previous video's author
      // before starting any transition barrier; the exact resident video data
      // can then repopulate it without being erased after the barrier begins.
      if (!hostVideoDataHasExactAuthor) {
        updatePlaybackTrackDetails({ artist: null }, currentTrack ?? null);
      }

      // ── Host-side: sub-video auto-advance detection ────────────────
      // YouTube IFrame auto-advances between sub-videos in a playlist
      // WITHOUT firing an ENDED event, so our ENDED → playlist:next-track
      // path never runs and guests diverge until drift correction catches up.
      // Detect the transition here and start the track-transition rendezvous.
      if (!hostConn && prevIdx !== -1 && playlistIdx >= 0 && !isYouTubeAutoSyncPending()) {
        setYouTubeSubIndex(playlistIdx);
        log.debug(
          `[YouTube] Sub-video auto-advance detected: ${prevIdx} → ${playlistIdx} (state=${state}), applying 1-sec sync`,
        );
        bus.emit('youtube:sub-video-advanced');
      }

      // Pre-emptive title update from subItemsMap (if available) for instant feedback
      if (currentTrack?.playlistId && playlistIdx >= 0) {
        const cachedTitle = getPlaylistSubItems(currentTrack)?.titles?.[playlistIdx];
        if (cachedTitle) {
          updatePlaybackTrackTitle(cachedTitle, currentTrack);
          _ifr.lastVideoTitle = cachedTitle;
        }
      }
    }

    // Update track title and videoId cache.
    // getVideoData() is an expensive cross-iframe call. Only consume it when
    // the sub-index changed (detected above) or every Nth tick as a fallback
    // for single videos. Calling it on every UI tick (twice per second) caused
    // iframe memory pressure in long sessions. A host already read it above;
    // this shares that read.
    _ifr.videoDataPollCount = (_ifr.videoDataPollCount + 1) % VIDEO_DATA_POLL_EVERY_NTH_TICK;
    const shouldPollVideoData = subIndexJustChanged
      ? false // sub-index branch above already ran; title was set from subItemsMap
      : _ifr.videoDataPollCount === 0; // every Nth tick for title/videoId sync

    let currentVideoId = _ifr.lastDurationVideoId; // reuse cached value by default
    if (shouldPollVideoData) {
      const vData = readVideoData();
      const videoDataMatchesSelection = isVideoDataForCurrentSelection(
        vData?.video_id,
        playlistIdx,
      );
      if (vData?.title && videoDataMatchesSelection) {
        const titleChanged = vData.title !== _ifr.lastVideoTitle;
        _ifr.lastVideoTitle = vData.title;
        // In a room with a host, the host is the sole authority for track title.
        // The guest receives authoritative title via YOUTUBE_STATE/YOUTUBE_SYNC broadcasts.
        // Overwriting title from guest's local iframe causes title flip-flop when
        // YouTube serves localized titles (e.g. Host Korean vs Guest English).
        if (!getState('network.hostConn')) {
          updatePlaybackTrackDetails({
            title: vData.title,
            ...(typeof vData.author === 'string' ? { artist: vData.author } : {}),
          });
          if (titleChanged) {
            persistResolvedYouTubeTitle(getCurrentQueueItemId(), vData.video_id || '', vData.title);
          }
        } else if (typeof vData.author === 'string') {
          updatePlaybackTrackDetails({
            artist: vData.author,
          });
        }
      } else if (vData?.title) {
        // The iframe API can lag one tick behind loadVideoById. Keep the
        // current selection metadata intact and poll again immediately.
        _ifr.videoDataPollCount = VIDEO_DATA_POLL_EVERY_NTH_TICK - 1;
      }
      currentVideoId = videoDataMatchesSelection ? vData?.video_id || '' : currentVideoId;

      // Invalidate duration cache when videoId changes
      if (currentVideoId && currentVideoId !== _ifr.lastDurationVideoId) {
        if (_ifr.lastDurationVideoId !== '') {
          setCachedYtDuration(0);
          resetLiveStreamDetection();
        }
        _ifr.lastDurationVideoId = currentVideoId;
      }
    }

    // Commit the latest rawDuration whenever it diverges meaningfully from
    // the cache. Do not lock on the first valid read: a transitional poll can
    // land on (new videoId, stale rawDuration) or
    // (stale videoId, stale rawDuration) and permanently pin the cache to
    // the previous video's duration. Re-reading every poll is cheap, and
    // a small threshold keeps the emit quiet when rawDuration is stable.
    // A live has no length, and the number the iframe gives for one is wrong.
    const videoData = readVideoData();
    const isLive = videoData?.isLive === true;
    const videoLength = isLive ? 0 : rawDuration;
    if (isLive) setCachedYtDuration(0);
    else if (
      rawDuration > 0 &&
      Math.abs(rawDuration - getCachedYtDuration()) > DURATION_CACHE_EPSILON
    ) {
      setCachedYtDuration(rawDuration);
    }

    const cachedDuration = getCachedYtDuration();
    // Always emit time-update even when duration is 0 (new video loading).
    // Without this, the seekbar freezes on the previous track's position
    // until getDuration() returns a valid value for the new video.
    // The seekbar handler (ui:time-update) guards on `duration > 0` for
    // slider.max, so a 0 duration just means the thumb won't move but
    // the current time text still updates.
    {
      const displayDuration = cachedDuration > 0 ? cachedDuration : videoLength;
      const displayTime = toCanonicalYouTubeTime(currentTime, displayDuration);
      bus.emit(
        'ui:time-update',
        fmtTime(displayTime),
        fmtTime(displayDuration),
        displayTime,
        displayDuration,
        // The outgoing live can still answer while the next video loads.
        isLive && isVideoDataForCurrentSelection(videoData.video_id, playlistIdx)
          ? (readYouTubeLiveWindow({
              getVideoData: () => videoData,
              getCurrentTime: () => currentTime,
              getDuration: () => rawDuration,
              playerInfo: player.playerInfo,
            }) ?? undefined)
          : undefined,
      );
    }
  } catch {
    // Player not ready
  }
}

// ─── iOS Play-Gate Overlay ─────────────────────────────────────────
// iOS WebKit blocks iframe-embedded YouTube from autoplaying without a
// direct tap inside the iframe region. This overlay detects when the
// player has been stuck at UNSTARTED(-1) for >3s (see updateYouTubeUI)
// and prompts the user to tap — the tap satisfies iOS gesture, unlocks
// the video element, and (for guests) immediately triggers a one-shot
// rendezvous sync so playback starts aligned with the host instead of
// starting from position 0 and relying on coarse drift correction.

function showYouTubeSyncOverlay(show: boolean): void {
  const overlayId = 'youtube-ios-sync-overlay';
  let overlay = document.getElementById(overlayId);

  if (show) {
    if (!overlay) {
      const overlayButton = document.createElement('button');
      overlayButton.type = 'button';
      // Declared keys, so the prompt follows a language change while it waits.
      overlayButton.setAttribute('data-i18n-aria-label', 'youtube.tap_to_play');
      overlayButton.setAttribute('aria-label', t('youtube.tap_to_play'));
      overlay = overlayButton;
      overlay.id = overlayId;
      overlay.style.cssText = `
        position:absolute;top:0;left:0;width:100%;height:100%;
        background:rgba(0,0,0,0.6);display:flex;align-items:center;
        justify-content:center;z-index:100;cursor:pointer;
        border:0;border-radius:0;padding:0;color:inherit;font:inherit;
        appearance:none;-webkit-appearance:none;
        animation:fadeIn 0.3s ease-out;
      `;
      overlay.onclick = () => {
        const player = getYouTubePlayer();
        if (!player?.playVideo) return;

        // CRITICAL: flip autoplay intent to `true` BEFORE any player API
        // call. Reason:
        //
        //   loadYouTubeVideo() earlier set _ytAutoplayIntent=false (because
        //   host broadcasts YOUTUBE_PLAY with autoplay:false). The pause-back
        //   guard in onYouTubePlayerStateChange relies on this flag to revert
        //   any accidental PLAYING transition back to PAUSED.
        //
        //   Without flipping it here, the rendezvous's legitimate
        //   scheduled playVideo() (fired ~1.5s later) causes a PLAYING
        //   event that the guard interprets as "not intended" and pauses
        //   back — leaving the user staring at a paused player until the
        //   autoSync cooldown expires and drift correction force-plays.
        //
        //   User explicitly tapping the overlay IS the play intent, so
        //   flipping the flag here is semantically correct.
        setYtAutoplayIntent(true);

        // Step 1 — satisfy iOS user-gesture requirement SYNCHRONOUSLY.
        // Once the <video> element has received a user-initiated play() inside
        // this gesture window, subsequent programmatic play/pause/seek calls
        // (including those inside setManagedTimer) work without re-gesturing.
        try {
          player.playVideo();
          // Immediately pause to prevent an audible blip from position 0
          // before rendezvous takes over. Pause does not revoke the unlock.
          player.pauseVideo?.();
        } catch (e) {
          // Prime failed — gesture was NOT captured. Keep the overlay up so the
          // user can tap again; dismissing it here would leave the player
          // permanently paused because downstream rendezvous playVideo() calls
          // fire outside a gesture and iOS will silently reject them. Roll
          // back the intent flag too so the pause-back guard stays armed.
          log.warn('[YouTube iOS gate] prime play/pause threw. Keeping overlay:', e);
          setYtAutoplayIntent(false);
          return;
        }

        showYouTubeSyncOverlay(false);

        // Step 2 — decide fallback path. Guest → rendezvous (aligned start).
        // Host/standalone → plain playVideo (no external reference to follow).
        // A PRO tap unlocks only this endpoint. Room playback remains owned by
        // the server, so rejoin its canonical timeline instead of manufacturing
        // a direct local play command.
        if (getState('room.context').kind === 'pro') {
          // PRO preparation refuses a never-primed iOS iframe. This tap's
          // play() is the unlock proof for this exact player instance.
          if (IS_IOS) proGestureUnlockedPlayer = player;
          bus.emit('playback:local-output-rejoin', {
            reason: 'media-session-play',
            mode: 'youtube',
          });
          return;
        }

        const hostConn = getState('network.hostConn');
        if (hostConn) {
          try {
            guestRendezvousSync({ playPrompt: true });
          } catch (err) {
            log.warn('[YouTube iOS gate] rendezvous failed, falling back to plain play:', err);
            try {
              player.playVideo();
            } catch {
              /* noop */
            }
          }
        } else {
          try {
            player.playVideo();
          } catch {
            /* noop */
          }
        }
      };
      const chip = document.createElement('span');
      chip.className = 'dialog-primary';

      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('width', '20');
      icon.setAttribute('height', '20');
      icon.setAttribute('fill', 'currentColor');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M8 5v14l11-7z');
      icon.appendChild(path);

      // The key replaces its element's whole text, so the icon stays outside it.
      const label = document.createElement('span');
      label.dataset.i18n = 'youtube.tap_to_play';
      label.textContent = t('youtube.tap_to_play');

      chip.append(icon, label);
      overlay.replaceChildren(chip);
      const wrapper = document.querySelector('.video-wrapper');
      if (wrapper) wrapper.appendChild(overlay);
    }
    overlay.style.display = 'flex';
  } else if (overlay) {
    overlay.remove();
    setYtIOSWatchdog(null);
  }
}

// ─── Refresh Display Workaround ────────────────────────────────────

/** Clear a stale iOS autoplay gate when canonical playback is paused/stopped. */
export function hideYouTubeTapToPlayGate(): void {
  showYouTubeSyncOverlay(false);
}

configureYouTubeIframeRuntimeHooks({
  cancelGuestEndedFallback,
  expectMetadataVideoId: expectYouTubeMetadataVideoId,
  prepareMediaReplacement(player, request) {
    const ownedPlayer = getYouTubePlayer() === player;
    const ready = retainedPlayerController.prepareSyncHandoff(player, request);
    // A failed physical hard-mute destroys the retained player. Recover through
    // the ordinary loader, whose fresh session also retires this sync action.
    if (
      !ready &&
      ownedPlayer &&
      !getYouTubePlayer() &&
      getCurrentSessionId() === request.sessionId &&
      getCurrentQueueItemId() === request.queueItemId &&
      isPlaybackModeYouTube()
    ) {
      loadYouTubeVideo(request.videoId, null, request.autoplay, request.subIndex);
    }
    return ready;
  },
  hideTapToPlayGate: hideYouTubeTapToPlayGate,
  invalidateDurationCache: invalidateYtDurationCache,
});

export function refreshYouTubeDisplay(): void {
  const container = document.getElementById('youtube-player-container');
  if (!container || !isPlaybackModeYouTube()) return;

  log.debug('[YouTube] Refreshing display to prevent black screen...');
  const iframe = container.querySelector('iframe');

  container.style.visibility = 'hidden';
  void container.offsetHeight; // Force reflow
  container.style.visibility = 'visible';

  if (iframe) {
    iframe.style.visibility = 'hidden';
    void iframe.offsetHeight;
    iframe.style.visibility = 'visible';
  }

  window.dispatchEvent(new Event('resize'));
}

/**
 * Snapshot the resolved videoId list from the YouTube player's internal queue.
 * This is the ONLY way to get the correct list for RD (Mixes), and lets us
 * drive navigation via loadVideoById so the iframe's native playlist engine
 * stays dormant for PL-type lists.
 *
 * Retry counts are tracked per-playlistId so concurrent snapshots of
 * different playlists don't share/clobber each other's attempt state.
 */
const SNAPSHOT_MAX_RETRIES = 20;
const _snapshotRetryCounts = new Map<string, number>();

/**
 * Clear any pending playlist-snapshot retry timers + counter map. Called by
 * `stopYouTubeMode()` — without this, the 20-retry cap keeps firing against
 * a destroyed player (the early-return at `getYouTubePlayer()` makes each
 * call a no-op, but the timers pollute the registry and the Map leaks pids
 * across sessions).
 */
export function clearSnapshotRetries(): void {
  for (const pid of _snapshotRetryCounts.keys()) {
    clearManagedTimer(`yt-snapshot-retry-${pid}`);
  }
  _snapshotRetryCounts.clear();
}

function _triggerPlaylistSnapshot(pid: string, isRetry = false): void {
  if (
    getQueueItemById(getCurrentQueueItemId())?.youtubeVideoIds ||
    getState('youtube.subItemsMap')[pid]?.manifestComplete === true
  ) {
    _snapshotRetryCounts.delete(pid);
    return;
  }
  // Fire-time identity check: this timer (and its 1s retry chain) can outlive
  // the track that armed it — the YT→YT reuse path keeps the player and skips
  // stopYouTubeMode's clears. A pid mismatch means getPlaylist() now describes
  // a DIFFERENT track's list; writing it under the captured pid would poison
  // subItemsMap on every device via the broadcast below.
  const livePid = getState('player.currentTrackMeta')?.playlistId as string | undefined;
  if (livePid !== pid) {
    _snapshotRetryCounts.delete(pid);
    return;
  }

  if (!isRetry) _snapshotRetryCounts.set(pid, 0);

  try {
    const player = getYouTubePlayer();
    if (!player?.getPlaylist) return;

    const subMap = getState('youtube.subItemsMap') || {};
    const existingIds = subMap[pid]?.ids || [];

    const ids = player.getPlaylist() || [];

    // YouTube's player sometimes returns a placeholder single-item list
    // before the real playlist has fully resolved. If we don't already
    // have a full list cached, retry until we get 2+ items (or give up).
    if (!Array.isArray(ids) || ids.length === 0 || (ids.length === 1 && existingIds.length <= 1)) {
      const attempts = _snapshotRetryCounts.get(pid) ?? 0;
      if (attempts < SNAPSHOT_MAX_RETRIES) {
        _snapshotRetryCounts.set(pid, attempts + 1);
        log.debug(
          `[YouTube Snapshot] Empty/single list for ${pid}, retrying (${attempts + 1}/${SNAPSHOT_MAX_RETRIES})`,
        );
        setManagedTimer(
          `yt-snapshot-retry-${pid}`,
          () => _triggerPlaylistSnapshot(pid, true),
          1000,
        );
      } else {
        log.warn(`[YouTube Snapshot] Gave up on ${pid} after ${SNAPSHOT_MAX_RETRIES} retries`);
        _snapshotRetryCounts.delete(pid);
      }
      return;
    }

    // CRITICAL: If the player is in single-video mode (loadVideoById), getPlaylist()
    // often returns an array of length 1. Do not overwrite our full list with this.
    if (existingIds.length > 1 && ids.length <= 1) {
      log.debug('[YouTube Snapshot] Ignoring skewed snapshot (single-video mode):', pid);
      _snapshotRetryCounts.delete(pid);
      return;
    }

    _snapshotRetryCounts.delete(pid);
    log.info(`[YouTube Snapshot] Captured ${ids.length} items:`, pid);

    // Preserve fetched titles by video identity when the playlist has changed.
    updateSubItemIds(pid, ids);
    const titles = getState('youtube.subItemsMap')[pid]?.titles || [];

    // Broadcast to guests so they use this static list for sub-navigation
    broadcast({
      type: MSG.YOUTUBE_PLAYLIST_INFO,
      playlistId: pid,
      ids,
      titles,
    });

    // Start fetching titles in the background
    fetchPlaylistSubTitles(pid, ids).catch((error) => {
      log.warn(`[YouTube Snapshot] Background title fetch failed for ${pid}`, error);
    });

    // Clear any pending snapshot timers as we just finished it
    clearManagedTimer('yt-playlist-snapshot');
  } catch (e) {
    log.warn('[YouTube Snapshot] Error:', e);
  }
}

export const updateYouTubeUIForTests = updateYouTubeUI;
export const expectYouTubeMetadataVideoIdForTests = expectYouTubeMetadataVideoId;
