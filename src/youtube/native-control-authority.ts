/**
 * Promotes unowned YouTube iframe play/pause observations to room authority.
 *
 * iOS may route AirPods/lock-screen controls to the iframe's own media session
 * and never call the top-level navigator.mediaSession handler. This runtime
 * instruments application-issued playVideo()/pauseVideo() calls and treats only
 * the remaining stable transitions as native iframe controls.
 */

import { getLastObservedBackgroundReturn } from '../core/background-resume-guard.ts';
import { MSG, type PlaybackActivityValue } from '../core/constants.ts';
import { bus, createBusScope, type BusScope } from '../core/events.ts';
import { log } from '../core/log.ts';
import { IS_ANDROID, IS_IOS } from '../core/platform.ts';
import { getState } from '../core/state.ts';
import { getPlaylistSubItems } from './queue-manifest.ts';
import { clearManagedTimer, getManagedTimer, setManagedTimer } from '../core/timers.ts';
import { safeSend } from '../network/peer.ts';
import { loadBackgroundReturnSync } from '../player/background-return-sync-loader.ts';
import { getCurrentQueueItemId, getQueueItemById } from '../player/queue-model.ts';
import { isPlaybackActivityValue } from '../player/ownership.ts';
import { routeProPlaybackCommand } from '../pro-room/playback-authority-hooks.ts';
import { getRoomContext, hasRoomCapability } from '../rooms/authority.ts';
import type { QueueItemId } from '../types/index.ts';
import { BACKGROUND_STOP_RETURN_GRACE_MS, YOUTUBE_FRESH_START_MAX_SEC } from './constants.ts';
import {
  getYouTubePlayer,
  getCurrentSessionId,
  getYtAutoplayIntent,
  isYtLoadInProgress,
  isYtPrimeBouncePending,
  isYtPriming,
  setLocalYouTubePaused,
  setYtAutoplayIntent,
  type YouTubePlayerInstance,
} from './_state.ts';
import {
  isStandardHostYouTubeLocalStartPending,
  PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER,
  toCanonicalYouTubeTime,
} from './local-offset.ts';
import { isYouTubeLive, knowsYouTubeTimeline, readYouTubeLength } from './live-start.ts';
import { isStandardHostManualOffsetTransactionPending } from './standard-host-manual-offset-gate.ts';
import {
  classifyYouTubeStableStateOrigin,
  clearYouTubeStableControlExpectations,
  expectYouTubeStableActivity,
  forgetUnreportedYouTubePause,
  instrumentYouTubeStableControls,
  canObserveYouTubeNativeSeek,
  getYouTubeControlRevision,
  hasYouTubePlayedOn,
  isYouTubeProgrammaticSeekPending,
  isYouTubeProgrammaticSeekUnsettled,
  NATIVE_JUMP_TOLERANCE_SEC,
  observeYouTubeProgrammaticSeekState,
  type YouTubeStableActivity,
} from './native-control-origin.ts';
import {
  decideNativeYouTubeControlRoute,
  type NativeYouTubeMediaAction,
} from './native-control-policy.ts';
import { getLocalYouTubeAudibleOutputDelayMs } from './play-latency.ts';
import { isYouTubeAutoSyncPending, isYouTubeLoadStatePending } from './player-runtime-bridge.ts';

const RECENT_NATIVE_ACTION_MS = 2_500;
const LOCAL_REJOIN_FALLBACK_MS = 250;
const LOCAL_REJOIN_TIMER = 'yt-native-control-local-rejoin';

interface RecentNativeAction {
  action: NativeYouTubeMediaAction;
  queueItemId: QueueItemId;
  handledAt: number;
}

interface PendingLocalRejoin {
  player: YouTubePlayerInstance;
  queueItemId: QueueItemId;
}

let scope: BusScope | null = null;
let previousActivity: PlaybackActivityValue = getState('playback.activity');
let recentNativeAction: RecentNativeAction | null = null;
let pendingLocalRejoin: PendingLocalRejoin | null = null;
interface PositionSample {
  player: YouTubePlayerInstance;
  queueItemId: QueueItemId;
  sessionId: number;
  videoId: string;
  subIndex: number | null;
  revision: number;
  position: number;
  duration: number;
  state: number;
  manualOffset: number;
  outputOffset: number;
  connection: object;
  at: number;
  wallAt: number;
}
let positionSample: PositionSample | null = null;
let nativeSeek: { player: YouTubePlayerInstance; state: number; expiresAt: number } | null = null;
let seekFeedback: { player: YouTubePlayerInstance; state: number } | null = null;
let hostAdActive = false;

// A browser stop belongs to the page's return from hidden (registry RO-05), not
// to the room. WebKit on iPhone and iPad stops a hidden page's iframe by itself,
// and its PAUSED can be processed while hidden or just after the page shows
// again. Chromium on Android stops it too and can play it again on the return;
// that is taken into account for a participant with playback control, whose
// observations would otherwise move the whole room. Elsewhere, and on a Standard
// host, whose iframe is the room's timeline, an unowned PAUSE stays the
// participant's.
// The hidden period is the background resume guard's measurement; this route
// keeps only per-return flags, which the next hidden event resets.
/** A stop processed while hidden, handed to the return once visible. */
let hiddenBrowserStop = false;
/** The browser stopped the iframe in this hidden period or on its return. */
let browserStopTaken = false;
/** The participant played the iframe again while hidden: the next PAUSE is theirs. */
let playedWhileHidden = false;
/** This return's stop was handed already: one per return. */
let returnStopHanded = false;
/** The participant moved focus into the YouTube iframe after this return. */
let returnTouched = false;
/** A participant pause or leaving YouTube mode cancels a hand-off in flight. */
let browserStopGeneration = 0;

function resetNativeSeekObservation(): void {
  positionSample = null;
  nativeSeek = null;
  seekFeedback = null;
}

function isYouTubeIframeFocused(): boolean {
  const focused = document.activeElement;
  return focused instanceof HTMLIFrameElement && !!focused.closest('#youtube-player-container');
}

/**
 * Hand a browser stop to the background-return chain, which is lazy as
 * app.ts's return Sync step is. The participant did not pause, so the local
 * pause bit goes back down: if the browser stops the iframe again while the
 * return's rendezvous owns it (a second quick trip home), the heartbeat's play
 * correction still resumes the guest.
 */
function handBrowserStopToReturn(): void {
  returnStopHanded = true;
  setLocalYouTubePaused(false);
  const generation = browserStopGeneration;
  loadBackgroundReturnSync(() => generation === browserStopGeneration)
    .then((step) => {
      if (!step) return;
      // Hidden again before the chain loaded: the stop belongs to the next
      // return, and until then the bit keeps heartbeats off the iframe again.
      if (document.visibilityState === 'hidden') {
        setLocalYouTubePaused(true);
        hiddenBrowserStop = true;
        return;
      }
      step.runBackgroundStopSync();
    })
    .catch((error: unknown) => {
      log.warn('[YouTube Native Control] Browser-stop return Sync failed to start', error);
    });
}

function forgetBrowserStop(): void {
  hiddenBrowserStop = false;
  browserStopTaken = false;
  browserStopGeneration++;
}

function handleVisibilityChange(): void {
  resetNativeSeekObservation();
  if (document.visibilityState === 'hidden') {
    returnStopHanded = false;
    returnTouched = false;
    browserStopTaken = false;
    playedWhileHidden = false;
    return;
  }
  if (document.visibilityState !== 'visible' || !hiddenBrowserStop) return;
  hiddenBrowserStop = false;
  // A PRO room re-applies its checkpoint on every return by itself; only the
  // bit is this route's to lower.
  if (getRoomContext().kind === 'pro') setLocalYouTubePaused(false);
  else handBrowserStopToReturn();
}

/** Just after the return the guard observed, before a touch on the iframe. */
function isUntouchedRecentReturn(): boolean {
  const observed = getLastObservedBackgroundReturn();
  return (
    document.visibilityState === 'visible' &&
    observed !== null &&
    !returnTouched &&
    Date.now() - observed.visibleAt < BACKGROUND_STOP_RETURN_GRACE_MS
  );
}

/**
 * Whether an unowned PAUSE is the browser's stop of its hidden iframe rather
 * than the participant's own pause: processed while hidden, it waits for the
 * return; processed within BACKGROUND_STOP_RETURN_GRACE_MS after the return the
 * guard observed, before the participant touched the iframe, it is handed to
 * that return now. Either way it publishes no pause intent, and the return
 * aligns this device after it. A participant with playback control who played
 * the iframe again while hidden pauses the room with the next PAUSE.
 */
function takeBrowserStop(roomKind: 'standard' | 'pro', controlsRoom: boolean): boolean {
  if (!IS_IOS && !(IS_ANDROID && controlsRoom)) return false;
  if (document.visibilityState === 'hidden') {
    if (controlsRoom && playedWhileHidden) return false;
    // Until the page shows again the bit keeps heartbeats off the stopped iframe.
    setLocalYouTubePaused(true);
    browserStopTaken = true;
    hiddenBrowserStop = true;
    return true;
  }
  if (returnStopHanded || !isUntouchedRecentReturn()) return false;
  browserStopTaken = true;
  if (roomKind === 'standard') handBrowserStopToReturn();
  else {
    // That checkpoint may already be back, so ask for it once more.
    returnStopHanded = true;
    setLocalYouTubePaused(false);
    bus.emit('playback:local-output-rejoin', { reason: 'media-session-play', mode: 'youtube' });
  }
  return true;
}

function handleNativeControlWindowBlur(): void {
  // Focusing a child iframe blurs this window while the document stays focused.
  if (!document.hasFocus()) {
    resetNativeSeekObservation();
    return;
  }
  // A click or tap into the YouTube iframe after the return: a PAUSE from
  // here on is the participant's, even inside the browser-stop grace.
  if (document.visibilityState === 'visible' && isYouTubeIframeFocused()) {
    if (!returnTouched)
      log.debug('[YouTube Native Control] The iframe took focus after the return');
    returnTouched = true;
  }
}

export function setYouTubeNativeControlHostAdActive(active: boolean): void {
  if (hostAdActive !== active) positionSample = null;
  hostAdActive = active;
}

function stableActivity(value: PlaybackActivityValue): YouTubeStableActivity | null {
  if (value === 'playing' || value === 'paused') return value;
  return null;
}

function mediaAction(activity: YouTubeStableActivity): NativeYouTubeMediaAction {
  return activity === 'playing' ? 'play' : 'pause';
}

function ensureCurrentPlayerInstrumented(): boolean {
  const player = getYouTubePlayer();
  if (!player) return false;
  const supported = instrumentYouTubeStableControls(player);
  if (!supported) {
    log.debug('[YouTube Native Control] Stable player methods are not instrumentable');
  }
  return supported;
}

function handlePlayerReady(): void {
  const player = getYouTubePlayer();
  if (!player || !ensureCurrentPlayerInstrumented()) return;
  expectYouTubeStableActivity(player, getYtAutoplayIntent() ? 'playing' : 'paused');
}

let isSyncTransitionOwnerPending: () => boolean = () => false;

/**
 * sync.ts answers whether one of its guest state actions or rendezvous stages
 * holds the iframe. It imports this module, so it registers that owner query
 * here instead of being imported; until it does, no such owner is pending.
 */
export function registerYouTubeNativeControlSyncOwnerQuery(query: () => boolean): void {
  isSyncTransitionOwnerPending = query;
}

/**
 * Whether this is the person's own pause of a Standard host's start, which only
 * waits to align its guests. Every pause that start commands is expected, its
 * seek has settled, and a seek inside the video pauses it away from where it
 * played to. The room pause ends the wait.
 */
function endsOwnAlignmentWait(player: YouTubePlayerInstance, next: YouTubeStableActivity): boolean {
  return (
    next === 'paused' &&
    getRoomContext().kind === 'standard' &&
    !getState('network.hostConn') &&
    !isYouTubeProgrammaticSeekUnsettled(player) &&
    hasYouTubePlayedOn(player)
  );
}

function hasProtectedTransitionOwner(alignmentWaitEnds = false): boolean {
  // A seek can emit stable callbacks without another playVideo/pauseVideo
  // command. While synchronization owns that seek, unmatched callbacks are
  // operation output, not fresh OS/headset input. Use the active owner rather
  // than synthetic seek expectations that could swallow a later real PAUSE.
  // The legacy rendezvous and sync.ts answer for their own timers; the PRO
  // coordinator nudge (RO-13, owner-in-place) is still read by name.
  return (
    isYtLoadInProgress() ||
    isYouTubeLoadStatePending() ||
    isYtPriming() ||
    isYtPrimeBouncePending() ||
    isStandardHostYouTubeLocalStartPending() ||
    isStandardHostManualOffsetTransactionPending() ||
    getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER) !== null ||
    (!alignmentWaitEnds && isYouTubeAutoSyncPending()) ||
    isSyncTransitionOwnerPending()
  );
}

function resolveIntendedVideoId(queueItemId: QueueItemId): string | null {
  const item = getQueueItemById(queueItemId);
  if (!item || item.type !== 'youtube') return null;
  const subIndex = getState('youtube.currentSubIndex') ?? 0;
  if (item.playlistId) {
    const ids = getPlaylistSubItems(item)?.ids;
    const subVideoId = ids?.[subIndex];
    if (subVideoId) return subVideoId;
    if (subIndex > 0) return null;
  }
  return item.videoId || null;
}

function playerMatchesCurrentOccurrence(
  player: YouTubePlayerInstance,
  queueItemId: QueueItemId,
): boolean {
  let liveVideoId: string;
  try {
    liveVideoId = player.getVideoData?.()?.video_id || '';
  } catch {
    return false;
  }
  const intendedVideoId = resolveIntendedVideoId(queueItemId);
  return !(liveVideoId && intendedVideoId && liveVideoId !== intendedVideoId);
}

/**
 * Preserve a trusted OS/headset PLAY long enough for room authority
 * to observe and promote it. Canonical pause commands deliberately leave
 * `ytAutoplayIntent=false`; without this pre-guard seam the iframe's
 * PLAYING callback immediately pauses back before playback activity can
 * reach the native-control authority listener.
 *
 * Only an unmatched native transition from the exact current iframe and
 * queue occurrence may cross the guard. Application-owned play/load/cue
 * transitions retain the existing pause-back behaviour.
 */
export function preserveNativeControllerPlayBeforeAutoplayGuard(
  player: YouTubePlayerInstance,
): boolean {
  if (
    getYtAutoplayIntent() ||
    getState('playback.mode') !== 'youtube' ||
    (getRoomContext().kind === 'standard' &&
      !!getState('network.hostConn') &&
      !getState('network.hostConn')?.open) ||
    !hasRoomCapability('playback.control') ||
    getYouTubePlayer() !== player ||
    !canObserveYouTubeNativeSeek(player) ||
    (seekFeedback?.player === player && seekFeedback.state === 1) ||
    hasProtectedTransitionOwner()
  ) {
    return false;
  }

  const queueItemId = getCurrentQueueItemId();
  if (!queueItemId || !playerMatchesCurrentOccurrence(player, queueItemId)) return false;
  if (classifyYouTubeStableStateOrigin(player, 'playing') !== 'native') return false;

  // The app may have paused it just before, as a start that gives up does.
  forgetUnreportedYouTubePause(player);
  setYtAutoplayIntent(true);
  log.info('[YouTube Native Control] Preserved native controller PLAY through autoplay guard');
  return true;
}

export function observeYouTubeNativeControlState(
  player: YouTubePlayerInstance,
  state: number,
): void {
  if (state === 2) forgetUnreportedYouTubePause(player);
  // The app's own pause of a video that never got to play changes no activity,
  // so nothing else would use its record up, and the next real pause would.
  if (state === 2 && getState('playback.activity') === 'paused') {
    classifyYouTubeStableStateOrigin(player, 'paused');
  }
  seekFeedback = null;
  const programmatic = observeYouTubeProgrammaticSeekState(player, state);
  const nativePending = nativeSeek?.player === player && performance.now() <= nativeSeek.expiresAt;
  const nativePositionChange = observeYouTubeNativeControlPosition(player, programmatic);
  if (programmatic || nativePending || nativePositionChange) seekFeedback = { player, state };
  // Preserve this callback's origin above before relinquishing the operation.
  if ((nativePending || nativePositionChange) && state === nativeSeek?.state) nativeSeek = null;
}

/** There is no cross-origin iframe seek event. Keep a recent baseline before
 * the first click enters the iframe, but only promote a jump while that exact
 * visible iframe has focus. Ambiguous gaps/ads/owned operations reset the
 * baseline instead of moving the room. The UI tick passes its shared
 * getVideoData() reader as `videoDataSource`, so a tick reads the iframe once. */
export function observeYouTubeNativeControlPosition(
  player: YouTubePlayerInstance,
  programmaticCallback = false,
  videoDataSource: Pick<YouTubePlayerInstance, 'getVideoData'> = player,
): boolean {
  const hostConn = getState('network.hostConn');
  if (
    getRoomContext().kind !== 'standard' ||
    !hostConn?.open ||
    !hasRoomCapability('playback.control') ||
    getYouTubePlayer() !== player ||
    getState('playback.mode') !== 'youtube' ||
    document.hidden ||
    !document.hasFocus() ||
    hostAdActive ||
    hasProtectedTransitionOwner() ||
    !canObserveYouTubeNativeSeek(player) ||
    programmaticCallback ||
    isYouTubeProgrammaticSeekPending(player)
  ) {
    positionSample = null;
    return false;
  }
  try {
    const queueItemId = getCurrentQueueItemId();
    const videoData = videoDataSource.getVideoData?.();
    const videoId = videoData?.video_id || '';
    const state = player.getPlayerState();
    const position = player.getCurrentTime();
    const timeline = {
      getVideoData: () => videoData,
      getCurrentTime: () => position,
      getDuration: () => player.getDuration(),
      playerInfo: player.playerInfo,
    };
    const duration = readYouTubeLength(timeline);
    if (
      !queueItemId ||
      !videoId ||
      // playerMatchesCurrentOccurrence() without a second getVideoData() read.
      (resolveIntendedVideoId(queueItemId) || videoId) !== videoId ||
      ![1, 2, 3].includes(state) ||
      !Number.isFinite(position) ||
      !knowsYouTubeTimeline(timeline)
    ) {
      positionSample = null;
      return false;
    }
    const previous = positionSample;
    const manualOffset = getState('sync.youtubeLocalOffset') || 0;
    const stableState = state === 3 ? (previous?.state ?? 3) : state;
    const sample: PositionSample = {
      player,
      queueItemId,
      sessionId: getCurrentSessionId(),
      videoId,
      subIndex: getState('youtube.currentSubIndex'),
      revision: getYouTubeControlRevision(player),
      position,
      duration,
      state: stableState,
      manualOffset,
      outputOffset:
        manualOffset + (stableState === 1 ? getLocalYouTubeAudibleOutputDelayMs() / 1000 : 0),
      connection: hostConn,
      at: performance.now(),
      wallAt: Date.now(),
    };
    positionSample = sample;
    if (
      !previous ||
      previous.player !== player ||
      previous.connection !== hostConn ||
      previous.queueItemId !== queueItemId ||
      previous.sessionId !== sample.sessionId ||
      previous.videoId !== videoId ||
      previous.subIndex !== sample.subIndex ||
      previous.revision !== sample.revision ||
      previous.manualOffset !== manualOffset ||
      Math.abs(previous.duration - duration) > 0.5 ||
      ![1, 2].includes(previous.state)
    )
      return false;
    const elapsed = sample.at - previous.at;
    if (elapsed < 0 || elapsed > 1_500 || Math.abs(sample.wallAt - previous.wallAt - elapsed) > 50)
      return false;
    const expected = previous.position + (previous.state === 1 ? elapsed / 1000 : 0);
    if (Math.abs(position - expected) <= NATIVE_JUMP_TOLERANCE_SEC) return false;
    if (!isYouTubeIframeFocused()) return false;
    // Keep this participant's manual/Android output lead out of room time.
    // Use the pre-jump stable sample, not a transient seek PAUSED callback.
    const jumped = Math.max(0, position - previous.outputOffset);
    // The host brings a position in a live to one that the room can play.
    const target = duration > 0 ? Math.min(jumped, duration) : jumped;
    nativeSeek =
      state === previous.state
        ? null
        : { player, state: previous.state, expiresAt: performance.now() + 1_000 };
    setLocalYouTubePaused(false);
    const sent = safeSend(hostConn, { type: MSG.REQUEST_SEEK, time: target, queueItemId });
    if (!sent) nativeSeek = null;
    else log.info('[YouTube Native Control] Requested standard-room seek');
    return sent;
  } catch {
    positionSample = null;
    return false;
  }
}

function readCanonicalPosition(player: YouTubePlayerInstance): number {
  try {
    const current = player.getCurrentTime?.() || 0;
    return toCanonicalYouTubeTime(current, readYouTubeLength(player));
  } catch {
    return 0;
  }
}

function rememberNativeAction(action: NativeYouTubeMediaAction, queueItemId: QueueItemId): void {
  recentNativeAction = { action, queueItemId, handledAt: performance.now() };
}

function flushPendingLocalRejoin(): void {
  const pending = pendingLocalRejoin;
  pendingLocalRejoin = null;
  clearManagedTimer(LOCAL_REJOIN_TIMER);
  if (!pending) return;
  if (
    getState('playback.mode') !== 'youtube' ||
    getCurrentQueueItemId() !== pending.queueItemId ||
    getYouTubePlayer() !== pending.player
  ) {
    return;
  }
  bus.emit('youtube:set-local-paused', false, 'media-session-play');
}

function queueLocalRejoin(player: YouTubePlayerInstance, queueItemId: QueueItemId): void {
  setLocalYouTubePaused(true);
  pendingLocalRejoin = { player, queueItemId };
  try {
    player.pauseVideo?.();
  } catch (error) {
    log.debug('[YouTube Native Control] Corrective local pause failed', error);
  }
  clearManagedTimer(LOCAL_REJOIN_TIMER);
  setManagedTimer(LOCAL_REJOIN_TIMER, flushPendingLocalRejoin, LOCAL_REJOIN_FALLBACK_MS);
}

function routeNativeAction(
  player: YouTubePlayerInstance,
  action: NativeYouTubeMediaAction,
  previous: YouTubeStableActivity,
  queueItemId: QueueItemId,
): void {
  const room = getRoomContext();
  const hostConn = getState('network.hostConn');
  const route = decideNativeYouTubeControlRoute({
    action,
    roomKind: room.kind,
    canControlPlayback: hasRoomCapability('playback.control'),
    hasStandardHostConnection: !!hostConn,
  });
  const positionSeconds = readCanonicalPosition(player);
  rememberNativeAction(action, queueItemId);

  const controlsRoom = route === 'pro-controller' || route === 'standard-controller';
  // A stop processed while hidden or just after the page shows again is the
  // browser's: it publishes no pause intent, and the return aligns this device
  // after it (RO-05). A PRO listener's stop is already local below.
  if (
    action === 'pause' &&
    (controlsRoom || (route === 'local-pause' && room.kind === 'standard')) &&
    takeBrowserStop(room.kind, controlsRoom)
  ) {
    log.info('[YouTube Native Control] Took the PAUSE for a browser stop of the hidden iframe');
    return;
  }
  if (action === 'play' && controlsRoom) {
    if (document.visibilityState === 'hidden') {
      playedWhileHidden = true;
      hiddenBrowserStop = false;
    } else if (IS_ANDROID && browserStopTaken && isUntouchedRecentReturn()) {
      // The browser plays what it stopped. The room may have paused meanwhile.
      queueLocalRejoin(player, queueItemId);
      log.info('[YouTube Native Control] Rejoining the room after the browser resumed the iframe');
      return;
    }
  }

  if (route === 'local-pause') {
    setLocalYouTubePaused(true);
    // A visible Standard guest's own iframe PAUSE is an explicit pause, like
    // a lock-screen or media-key PAUSE: publish the same intent so pending
    // automatic alignment retires. A hidden PAUSE only records the local
    // pause. A PRO listener's intent handler drops autoplay intent, which
    // would pause back its next iframe PLAY before it can rejoin, so a visible
    // PRO PAUSE only ends a pending local-output rejoin, whose next retry would
    // release it (P4-D7 B).
    if (document.visibilityState === 'visible') {
      if (room.kind === 'standard') bus.emit('youtube:set-local-paused', true);
      else bus.emit('youtube:pro-listener-visible-pause');
    }
    log.info('[YouTube Native Control] Applied endpoint-local pause');
    return;
  }
  if (route === 'local-rejoin') {
    queueLocalRejoin(player, queueItemId);
    log.info('[YouTube Native Control] Rejoining endpoint to room authority');
    return;
  }

  setLocalYouTubePaused(false);

  if (route === 'pro-controller') {
    if (action === 'play') {
      // The iframe is already playing under a trusted OS media gesture.
      // Keep it alive while the server establishes the canonical timeline;
      // pausing first makes iOS reject the later asynchronous playVideo().
      routeProPlaybackCommand({ kind: 'play', queueItemId, positionSeconds });
    } else {
      routeProPlaybackCommand(
        { kind: 'pause', queueItemId, positionSeconds },
        { wasPlaying: previous === 'playing' },
      );
    }
    log.info(`[YouTube Native Control] Routed ${action} through PRO authority`);
    return;
  }

  if (route === 'standard-controller') {
    if (!hostConn?.open) return;
    const sent = safeSend(hostConn, {
      type: action === 'play' ? MSG.REQUEST_YOUTUBE_PLAY : MSG.REQUEST_YOUTUBE_PAUSE,
      queueItemId,
    });
    if (!sent && action === 'play') {
      // Fail closed only when the request could not leave this endpoint. A
      // successfully sent OS PLAY must remain audible so iOS keeps the trusted
      // media gesture alive until the host's synchronized command arrives.
      try {
        player.pauseVideo?.();
      } catch (error) {
        log.debug('[YouTube Native Control] Failed to restore pause after send failure', error);
      }
    }
    log.info(`[YouTube Native Control] Requested standard-room ${action}`);
    return;
  }

  bus.emit('youtube:auto-play', {
    targetTime: positionSeconds,
    skipSeek: false,
    // A live the iframe plays from its beginning was dragged there on purpose.
    zeroStart:
      action === 'play' && positionSeconds <= YOUTUBE_FRESH_START_MAX_SEC && !isYouTubeLive(player),
    state: action === 'play' ? 1 : 2,
  });
  log.info(`[YouTube Native Control] Promoted host ${action} to room rendezvous`);
}

function handlePlaybackActivity(nextActivity: unknown): void {
  if (!isPlaybackActivityValue(nextActivity)) return;
  const previous = stableActivity(previousActivity);
  previousActivity = nextActivity;
  const next = stableActivity(nextActivity);
  if (getState('playback.mode') !== 'youtube' || !previous || !next || previous === next) return;

  const player = getYouTubePlayer();
  const queueItemId = getCurrentQueueItemId();
  if (!player || !queueItemId) return;
  // An uninstrumentable seek method cannot distinguish correction feedback
  // from iframe input. Keep the app's explicit controls as the safe path.
  if (!canObserveYouTubeNativeSeek(player)) return;

  const origin = classifyYouTubeStableStateOrigin(player, next);
  if (origin === 'programmatic') {
    if (next === 'paused' && pendingLocalRejoin?.player === player) flushPendingLocalRejoin();
    return;
  }
  if (seekFeedback?.player === player && seekFeedback.state === (next === 'playing' ? 1 : 2))
    return;
  if (origin === 'unsupported' || hasProtectedTransitionOwner(endsOwnAlignmentWait(player, next)))
    return;
  if (!playerMatchesCurrentOccurrence(player, queueItemId)) return;

  routeNativeAction(player, mediaAction(next), previous, queueItemId);
}

export function initYouTubeNativeControlAuthority(): void {
  scope?.dispose();
  scope = createBusScope();
  previousActivity = getState('playback.activity');
  recentNativeAction = null;
  pendingLocalRejoin = null;
  resetNativeSeekObservation();
  hostAdActive = false;
  forgetBrowserStop();
  returnStopHanded = false;
  returnTouched = false;
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.removeEventListener('blur', handleNativeControlWindowBlur);
  window.addEventListener('blur', handleNativeControlWindowBlur);
  clearManagedTimer(LOCAL_REJOIN_TIMER);

  scope.on('youtube:player-ready', handlePlayerReady);
  scope.on('youtube:set-local-paused', (paused) => {
    if (!paused) return;
    pendingLocalRejoin = null;
    clearManagedTimer(LOCAL_REJOIN_TIMER);
    // The participant's own pause wins over a browser stop not yet aligned.
    forgetBrowserStop();
  });
  scope.on('state:playback.mode', () => {
    resetNativeSeekObservation();
    const player = getYouTubePlayer();
    if (getState('playback.mode') !== 'youtube') {
      clearYouTubeStableControlExpectations(player);
      pendingLocalRejoin = null;
      recentNativeAction = null;
      // The stopped video is gone, so no return is left to lower its bit.
      if (hiddenBrowserStop) setLocalYouTubePaused(false);
      forgetBrowserStop();
      clearManagedTimer(LOCAL_REJOIN_TIMER);
    } else {
      ensureCurrentPlayerInstrumented();
    }
    previousActivity = getState('playback.activity');
  });
  scope.on('state:playlist.currentQueueItemId', () => {
    resetNativeSeekObservation();
    clearYouTubeStableControlExpectations(getYouTubePlayer());
  });
  scope.on('state:sync.youtubeLocalOffset', () => {
    resetNativeSeekObservation();
    clearYouTubeStableControlExpectations(getYouTubePlayer());
  });
  scope.on('state:playback.activity', handlePlaybackActivity);
  ensureCurrentPlayerInstrumented();
}

export function shouldIgnoreRecentNativeYouTubeMediaAction(
  action: NativeYouTubeMediaAction,
): boolean {
  const recent = recentNativeAction;
  if (!recent) return false;
  if (
    performance.now() - recent.handledAt > RECENT_NATIVE_ACTION_MS ||
    recent.queueItemId !== getCurrentQueueItemId()
  ) {
    recentNativeAction = null;
    return false;
  }
  return recent.action === action;
}
