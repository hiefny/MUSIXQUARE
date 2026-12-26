/**
 * Deferred participant-local YouTube manual-offset transaction.
 *
 * The eager gate reserves authority before loading this module. This runtime
 * owns every fire-and-forget iframe command, observation, and rollback until
 * the matching lease commits or is synchronously invalidated.
 */

import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { getState, setState } from '../core/state.ts';
import { clearManagedTimer, getManagedTimer, setManagedTimer } from '../core/timers.ts';
import {
  captureProRoomLocalPlaybackTimeline,
  type ProRoomLocalPlaybackTimeline,
} from '../pro-room/local-playback-timeline.ts';
import { fmtTime } from '../player/transport.ts';
import { t } from '../i18n/index.ts';
import { showToast } from '../ui/toast.ts';
import { isPlaybackModeYouTube } from '../player/ownership.ts';
import { getCurrentQueueItemId, getQueueItemById } from '../player/queue-model.ts';
import { getYouTubePlayer, isLocalYouTubePaused, setYtAutoplayIntent } from './_state.ts';
import type { YouTubePlayerInstance } from './_state.ts';
import { createHostLocalRendezvous, type HostLocalRendezvous } from './standard-host-rendezvous.ts';
import { getLocalYouTubeAudibleOutputDelayMs } from './play-latency.ts';
import { cancelPendingYouTubeStartFromSync } from './player-runtime-bridge.ts';
import {
  beginProCoordinatorYouTubeNudge,
  clearProCoordinatorYouTubeNudgeAnchor,
  clearStandardHostYouTubeEndHold,
  getYouTubeManualOffsetEndpointIdentity,
  isProCoordinatorYouTubeEndpoint,
  isStandardHostYouTubeEndHoldActive,
  isStandardHostYouTubeLocalStartPending,
  PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER,
  resolveProCoordinatorYouTubeTarget,
  recordStandardHostYouTubeAutomaticOffset,
  shouldNeutralizeStandardHostYouTubeOffsetAtEnd,
  toCanonicalYouTubeTime,
} from './local-offset.ts';
import { readYouTubeLength } from './live-start.ts';
import type {
  StandardHostManualOffsetLease,
  StandardHostManualOffsetRuntimeHooks,
} from './standard-host-manual-offset-gate.ts';

const VERIFY_TIMER = 'yt-standard-host-offset-verify';
const VERIFY_INTERVAL_MS = 100;
const APPLY_TIMEOUT_MS = 3_000;
const ROLLBACK_TIMEOUT_MS = 3_000;
const GATE_TTL_MS = 7_000;
const TARGET_TOLERANCE_SEC = 0.025;
const RETRY_INTERVAL_MS = 500;
const ROLLBACK_STABLE_MS = 500;

interface StandardHostManualOffsetIdentity {
  player: YouTubePlayerInstance;
  endpointIdentity: string;
  queueItemId: string;
  subIndex: number;
  videoId: string;
}

interface StandardHostManualOffsetTransaction extends StandardHostManualOffsetIdentity {
  lease: StandardHostManualOffsetLease;
  phase: 'apply' | 'rollback';
  phaseStartedAt: number;
  /** What the iframe is moved to: 0 near the end, whatever the setting. */
  requestedOffset: number;
  /** What the setting shows and keeps once this transaction settles. */
  settingOffset: number;
  /** A failed edit is putting the earlier setting back, once. */
  restoring: boolean;
  failed: boolean;
  duration: number;
  playing: boolean;
  ownsPlayingPreparation: boolean;
  requiresPlaylistDetach: boolean;
  detachIssued: boolean;
  lastCommandAt: number;
  reloadAttempted: boolean;
  targetObservedSince: number;
  targetObservationCount: number;
  lastObservedResidual: number | null;
  commandIssued: boolean;
  commandBaselineOffset: number;
  seekObserved: boolean;
  rendezvous: HostLocalRendezvous | null;
  proTimeline: ProRoomLocalPlaybackTimeline | null;
  locallyPaused: boolean;
}

let transaction: StandardHostManualOffsetTransaction | null = null;

function outputDelaySeconds(active: StandardHostManualOffsetTransaction): number {
  return active.playing ? getLocalYouTubeAudibleOutputDelayMs() / 1000 : 0;
}

function outputAwareTarget(
  canonical: number,
  requestedOffset: number,
  duration: number,
  output: number,
) {
  const target = resolveProCoordinatorYouTubeTarget(canonical, requestedOffset, duration);
  if (output === 0) return { ...target, automaticOffset: 0 };
  const ceiling = duration > 0 ? Math.max(target.localTime, duration - 0.05) : Infinity;
  const localTime = Math.min(
    Math.max(0, target.canonicalTime + target.requestedOffset + output),
    ceiling,
  );
  return {
    ...target,
    localTime,
    effectiveOffset: localTime - target.canonicalTime,
    automaticOffset: localTime - target.localTime,
  };
}

function clearTransactionRuntime(): void {
  transaction?.rendezvous?.cancel();
  transaction = null;
  clearManagedTimer(VERIFY_TIMER);
  clearManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER);
  clearProCoordinatorYouTubeNudgeAnchor();
}

function cancelForMediaTransition(): void {
  transaction?.rendezvous?.cancel();
  transaction = null;
  clearManagedTimer(VERIFY_TIMER);
}

function runtimeHooks(): StandardHostManualOffsetRuntimeHooks {
  return {
    readPlaybackIntent() {
      const active = transaction;
      return active && hasHardIdentity(active) ? active.playing : null;
    },
    cancelForMediaTransition,
    repairAfterTimerCleanup() {
      const active = transaction;
      if (!active || !active.lease.isCurrent()) return;
      if (!getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER)) {
        armGate(active);
        scheduleVerification(active);
      }
    },
    reset: clearTransactionRuntime,
  };
}

function getExpectedVideoId(queueItemId: string, subIndex: number): string {
  const queueItem = queueItemId ? getQueueItemById(queueItemId) : null;
  const playlistId = (queueItem?.playlistId as string | null | undefined) || '';
  if (playlistId) return getState('youtube.subItemsMap')[playlistId]?.ids?.[subIndex] ?? '';
  return (queueItem?.videoId as string | null | undefined) ?? '';
}

function readIdentity(player: YouTubePlayerInstance): StandardHostManualOffsetIdentity | null {
  const endpointIdentity = getYouTubeManualOffsetEndpointIdentity();
  if (!endpointIdentity) return null;
  const queueItemId = getCurrentQueueItemId() || '';
  const subIndex = getState('youtube.currentSubIndex') ?? -1;
  const expectedVideoId = getExpectedVideoId(queueItemId, subIndex);
  const liveVideoId = player.getVideoData?.()?.video_id || '';
  if (!queueItemId || !expectedVideoId || liveVideoId !== expectedVideoId) return null;
  return { player, endpointIdentity, queueItemId, subIndex, videoId: liveVideoId };
}

function hasHardIdentityData(active: StandardHostManualOffsetTransaction): boolean {
  if (getYouTubePlayer() !== active.player) return false;
  if (getYouTubeManualOffsetEndpointIdentity() !== active.endpointIdentity) return false;
  if (getCurrentQueueItemId() !== active.queueItemId) return false;
  if ((getState('youtube.currentSubIndex') ?? -1) !== active.subIndex) return false;
  return getExpectedVideoId(active.queueItemId, active.subIndex) === active.videoId;
}

function hasHardIdentity(active: StandardHostManualOffsetTransaction): boolean {
  return (
    active.lease.isCurrent() &&
    hasHardIdentityData(active) &&
    (!active.proTimeline ||
      (active.proTimeline.isCurrent() && (active.locallyPaused || !isLocalYouTubePaused())))
  );
}

function hasLiveVideoIdentity(active: StandardHostManualOffsetTransaction): boolean {
  return active.player.getVideoData?.()?.video_id === active.videoId;
}

function isSettledPlayerState(
  active: StandardHostManualOffsetTransaction,
  playerState: number,
): boolean {
  return active.playing ? playerState === 1 : playerState === 2 || playerState === 5;
}

function emitDisplay(canonicalTime: number, duration: number): void {
  bus.emit('sync:display-update');
  bus.emit('ui:time-update', fmtTime(canonicalTime), fmtTime(duration), canonicalTime, duration);
}

function finish(
  active: StandardHostManualOffsetTransaction,
  appliedOffset: number,
  canonicalTime: number,
  duration: number,
): void {
  if (transaction !== active || !active.lease.isCurrent()) return;
  clearTransactionRuntime();
  active.lease.commit(() => {
    setState('sync.youtubeLocalOffset', active.settingOffset);
    // Input limits constrain the requested nudge, not the measured seek
    // latency. Clamping this residual would move the room's canonical clock.
    setState('sync.youtubeCoordinatorAppliedOffset', appliedOffset);
    if (!active.proTimeline)
      recordStandardHostYouTubeAutomaticOffset(appliedOffset - active.requestedOffset);
    emitDisplay(canonicalTime, duration);
  });
  // The number the participant just chose went back; say why.
  if (active.failed && active.lease.scheduled) showToast(t('toast.yt_rendezvous_timeout'));
}

function abortForIdentityChange(active: StandardHostManualOffsetTransaction): void {
  if (transaction !== active || !active.lease.isCurrent()) return;
  // A newer server seek/pause can retire this revision before its endpoint
  // runs. It inherits the participant's requested offset on the same media.
  const sameProMedia = active.proTimeline !== null && hasHardIdentityData(active);
  // Other media of the same endpoint starts from this setting; another room or
  // authority must not inherit it.
  const sameEndpoint = getYouTubeManualOffsetEndpointIdentity() === active.endpointIdentity;
  clearTransactionRuntime();
  active.lease.commit(() => {
    if (!sameEndpoint) setState('sync.youtubeLocalOffset', 0);
    if (!sameProMedia) setState('sync.youtubeCoordinatorAppliedOffset', 0);
    // Replacement media owns its own time UI; avoid a fabricated 0:00 flash.
    bus.emit('sync:display-update');
  });
}

function armGate(active: StandardHostManualOffsetTransaction): void {
  setManagedTimer(
    PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER,
    () => {
      if (transaction !== active || !active.lease.isCurrent()) {
        clearProCoordinatorYouTubeNudgeAnchor();
        return;
      }
      // Re-arm before reading the anchor after a throttled event loop. The
      // gate never opens merely because its ordinary deadline was delayed.
      armGate(active);
      if (active.phase === 'apply') beginRollback(active, 'gate-timeout');
      else scheduleVerification(active);
    },
    GATE_TTL_MS + (active.playing ? Math.max(0, -active.requestedOffset) * 1000 : 0),
  );
}

function scheduleVerification(active: StandardHostManualOffsetTransaction): void {
  setManagedTimer(VERIFY_TIMER, () => verify(active), VERIFY_INTERVAL_MS);
}

function issueCommand(active: StandardHostManualOffsetTransaction, localTarget: number): void {
  const player = active.player;
  const localTime = player.getCurrentTime();
  active.commandIssued = true;
  active.commandBaselineOffset = localTime - toCanonicalYouTubeTime(localTime, active.duration);
  active.seekObserved = false;
  active.targetObservedSince = 0;
  active.targetObservationCount = 0;
  active.lastObservedResidual = null;
  active.lastCommandAt = Date.now();
  if (active.requiresPlaylistDetach && !active.detachIssued) {
    active.detachIssued = true;
    if (active.playing) {
      setYtAutoplayIntent(true);
      player.loadVideoById(active.videoId, localTarget);
    } else if (player.cueVideoById) {
      player.cueVideoById(active.videoId, localTarget);
    } else {
      player.loadVideoById(active.videoId, localTarget);
      player.pauseVideo?.();
    }
    return;
  }
  player.seekTo(localTarget, true);
  if (active.ownsPlayingPreparation) {
    // An internal correction can replace a scheduled edit after its pause.
    // The replacement inherits the obligation to resume this host only.
    setYtAutoplayIntent(true);
    player.playVideo();
  }
}

/** The edit's scheduled resume: pause, seek ahead of the room, play on time. */
function createRendezvous(
  active: StandardHostManualOffsetTransaction,
  detachPlaylist: boolean,
): HostLocalRendezvous {
  return createHostLocalRendezvous({
    player: active.player,
    videoId: active.videoId,
    duration: active.duration,
    requestedOffset: active.requestedOffset,
    detachPlaylist,
    isCurrent: () => transaction === active && hasHardIdentity(active),
    canonicalNow: () => toCanonicalYouTubeTime(0, active.duration),
    onDetach: () => {
      active.detachIssued = true;
    },
    onWake: () => verify(active),
  });
}

/**
 * Put the setting from before the failed edit back, once, the same way the
 * edit was applied. Its own preparation and apply limits bound it; a second
 * failure rolls back to 0.
 */
function restoreEarlierOffset(active: StandardHostManualOffsetTransaction, reason: string): void {
  active.restoring = true;
  active.phaseStartedAt = Date.now();
  active.requestedOffset = active.lease.baselineRequestedOffset;
  active.settingOffset = active.requestedOffset;
  active.commandIssued = false;
  active.seekObserved = false;
  active.targetObservedSince = 0;
  active.targetObservationCount = 0;
  active.lastObservedResidual = null;
  active.lease.publishRequestedOffset(active.settingOffset);
  bus.emit('sync:display-update');
  armGate(active);
  log.debug(`[YouTube Sync] Standard-host manual offset restore (${reason})`);
  if (active.playing && active.lease.scheduled) {
    try {
      active.rendezvous = createRendezvous(
        active,
        active.requiresPlaylistDetach && active.player.getPlaylistIndex?.() !== -1,
      );
      active.rendezvous.start();
    } catch (error) {
      log.debug('[YouTube Sync] Standard-host offset restore failed:', error);
      beginRollback(active, 'restore-error');
      return;
    }
  }
  // Without a scheduled resume, verify() issues the plain seek.
  verify(active);
}

function beginRollback(active: StandardHostManualOffsetTransaction, reason: string): void {
  if (transaction !== active || !active.lease.isCurrent()) return;
  active.rendezvous?.cancel();
  active.rendezvous = null;
  // Near the end only the iframe goes to 0; the setting waits for the next track.
  // An edit to 0 (Reset) is finished by this rollback, not undone by it.
  const keepsSetting = reason === 'end-boundary' || active.requestedOffset === 0;
  if (!keepsSetting) {
    active.failed = true;
    if (
      !active.restoring &&
      active.lease.baselineRequestedOffset !== 0 &&
      hasHardIdentity(active)
    ) {
      restoreEarlierOffset(active, reason);
      return;
    }
    active.settingOffset = 0;
  }
  const shouldSupersedeDetachWithReload = active.requiresPlaylistDetach && active.detachIssued;
  active.phase = 'rollback';
  active.phaseStartedAt = Date.now();
  active.requestedOffset = 0;
  active.requiresPlaylistDetach = false;
  active.detachIssued = false;
  active.reloadAttempted = false;
  active.targetObservedSince = 0;
  active.targetObservationCount = 0;
  active.lastObservedResidual = null;
  active.seekObserved = false;
  active.lease.publishRequestedOffset(active.settingOffset);
  bus.emit('sync:display-update');
  armGate(active);

  if (!hasHardIdentity(active)) {
    abortForIdentityChange(active);
    return;
  }

  try {
    if (!hasLiveVideoIdentity(active)) {
      scheduleVerification(active);
      return;
    }
    const duration = readYouTubeLength(active.player) || active.duration;
    const localTime = active.player.getCurrentTime();
    const canonicalTime = toCanonicalYouTubeTime(localTime, duration);
    const rollbackTarget = outputAwareTarget(
      canonicalTime,
      0,
      duration,
      outputDelaySeconds(active),
    );
    active.commandBaselineOffset = localTime - canonicalTime;
    if (shouldSupersedeDetachWithReload) {
      active.reloadAttempted = true;
      if (active.playing) {
        setYtAutoplayIntent(true);
        active.player.loadVideoById(active.videoId, rollbackTarget.localTime);
      } else if (active.player.cueVideoById) {
        active.player.cueVideoById(active.videoId, canonicalTime);
      } else {
        active.player.loadVideoById(active.videoId, canonicalTime);
        active.player.pauseVideo?.();
      }
    } else {
      active.player.seekTo(rollbackTarget.localTime, true);
    }
    if (active.ownsPlayingPreparation) {
      setYtAutoplayIntent(true);
      active.player.playVideo();
    }
    active.lastCommandAt = Date.now();
    log.debug(`[YouTube Sync] Standard-host manual offset rollback (${reason})`);
  } catch (error) {
    log.debug('[YouTube Sync] Standard-host rollback seek deferred:', error);
  }
  verify(active);
}

function verify(active: StandardHostManualOffsetTransaction): void {
  if (transaction !== active || !active.lease.isCurrent()) return;
  if (!hasHardIdentity(active) || !isPlaybackModeYouTube()) {
    abortForIdentityChange(active);
    return;
  }

  try {
    if (active.rendezvous) {
      const result = active.rendezvous.poll();
      if (result === 'failed' || result === 'end-boundary') {
        beginRollback(active, result === 'failed' ? 'rendezvous-unready' : result);
        return;
      }
      if (result === 'pending') {
        scheduleVerification(active);
        return;
      }
      active.rendezvous = null;
      active.commandIssued = true;
      active.seekObserved = true;
      active.phaseStartedAt = Date.now();
      active.lastCommandAt = Date.now();
    }
    const player = active.player;
    const duration = readYouTubeLength(player) || active.duration;
    const localTime = player.getCurrentTime();
    const canonicalTime = toCanonicalYouTubeTime(localTime, duration);
    const playerState = player.getPlayerState?.() ?? -1;
    const elapsedMs = Date.now() - active.phaseStartedAt;
    const liveVideoIdentityReady = hasLiveVideoIdentity(active);
    const residualOffset = localTime - canonicalTime;
    // seekTo is asynchronous. A BUFFERING observation or a changed local
    // timeline shows that the command is being processed; sending another
    // seek every 500ms would keep interrupting that same seek.
    if (
      liveVideoIdentityReady &&
      (playerState === 3 ||
        Math.abs(residualOffset - active.commandBaselineOffset) > TARGET_TOLERANCE_SEC)
    ) {
      active.seekObserved = true;
    }

    if (active.phase === 'apply') {
      const target = outputAwareTarget(
        canonicalTime,
        active.requestedOffset,
        duration,
        outputDelaySeconds(active),
      );
      if (
        shouldNeutralizeStandardHostYouTubeOffsetAtEnd(
          target.localTime,
          target.canonicalTime,
          duration,
          target.effectiveOffset,
          target.automaticOffset,
        )
      ) {
        beginRollback(active, 'end-boundary');
        return;
      }

      const playlistDetached = !active.requiresPlaylistDetach || player.getPlaylistIndex?.() === -1;
      // Reusing an older in-flight detach avoids overlapping loads, but its
      // eventual landing does not apply a newer slider value. Issue that
      // value once the intended video is observable and the detach finishes.
      if (
        !active.commandIssued &&
        liveVideoIdentityReady &&
        (!active.detachIssued || playlistDetached) &&
        elapsedMs < APPLY_TIMEOUT_MS
      ) {
        issueCommand(active, target.localTime);
        scheduleVerification(active);
        return;
      }
      const settled =
        active.commandIssued &&
        liveVideoIdentityReady &&
        playlistDetached &&
        Number.isFinite(residualOffset) &&
        isSettledPlayerState(active, playerState);
      const targetObserved =
        settled &&
        (Math.abs(localTime - target.localTime) <= TARGET_TOLERANCE_SEC || active.seekObserved);
      if (targetObserved) {
        // A real iframe loses time while seeking and need not land within
        // 25ms of a moving wall-clock target. Verify a stable observed offset
        // instead, and publish that physical offset rather than inventing the
        // requested one. Compare with the start of the observation window so
        // a frozen PLAYING getter cannot look like steady playback.
        if (
          active.lastObservedResidual === null ||
          Math.abs(residualOffset - active.lastObservedResidual) > TARGET_TOLERANCE_SEC
        ) {
          active.lastObservedResidual = residualOffset;
          active.targetObservedSince = Date.now();
          active.targetObservationCount = 1;
        } else {
          active.targetObservationCount += 1;
        }
        if (
          active.targetObservationCount >= 2 &&
          Date.now() - active.targetObservedSince >= ROLLBACK_STABLE_MS
        ) {
          finish(active, localTime - canonicalTime, canonicalTime, duration);
          return;
        }
        if (elapsedMs >= APPLY_TIMEOUT_MS) {
          beginRollback(active, 'apply-unstable');
          return;
        }
        scheduleVerification(active);
        return;
      }
      active.targetObservedSince = 0;
      active.targetObservationCount = 0;
      active.lastObservedResidual = null;

      if (elapsedMs >= APPLY_TIMEOUT_MS) {
        beginRollback(active, 'apply-unverified');
        return;
      }
      if (
        liveVideoIdentityReady &&
        playlistDetached &&
        !active.seekObserved &&
        Date.now() - active.lastCommandAt >= RETRY_INTERVAL_MS
      ) {
        issueCommand(active, target.localTime);
      }
      scheduleVerification(active);
      return;
    }

    const rollbackTarget = outputAwareTarget(
      canonicalTime,
      0,
      duration,
      outputDelaySeconds(active),
    );
    const rollbackResidualIsZero =
      Math.abs(residualOffset - rollbackTarget.effectiveOffset) <= TARGET_TOLERANCE_SEC;
    if (liveVideoIdentityReady && Number.isFinite(residualOffset)) {
      const sameResidual =
        active.lastObservedResidual !== null &&
        Math.abs(residualOffset - active.lastObservedResidual) <= TARGET_TOLERANCE_SEC;
      if (sameResidual) active.targetObservationCount += 1;
      else {
        active.lastObservedResidual = residualOffset;
        active.targetObservedSince = Date.now();
        active.targetObservationCount = 1;
      }

      const stableWindowStart = rollbackResidualIsZero
        ? active.targetObservedSince
        : Math.max(active.targetObservedSince, active.phaseStartedAt + ROLLBACK_TIMEOUT_MS);
      if (
        active.targetObservationCount >= 2 &&
        Date.now() - stableWindowStart >= ROLLBACK_STABLE_MS
      ) {
        // A failed corrective command may leave a real residual. Recording only
        // a post-timeout stable residual preserves the canonical wire.
        finish(
          active,
          rollbackResidualIsZero ? rollbackTarget.effectiveOffset : residualOffset,
          canonicalTime,
          duration,
        );
        return;
      }
    } else {
      active.targetObservedSince = 0;
      active.targetObservationCount = 0;
      active.lastObservedResidual = null;
    }

    if (
      liveVideoIdentityReady &&
      Number.isFinite(residualOffset) &&
      (rollbackResidualIsZero ||
        (active.playing && active.seekObserved && isSettledPlayerState(active, playerState))) &&
      active.targetObservationCount >= 2
    ) {
      scheduleVerification(active);
      return;
    }

    if (
      liveVideoIdentityReady &&
      elapsedMs < ROLLBACK_TIMEOUT_MS &&
      Date.now() - active.lastCommandAt >= RETRY_INTERVAL_MS
    ) {
      if (!active.reloadAttempted && elapsedMs >= ROLLBACK_TIMEOUT_MS / 2) {
        active.reloadAttempted = true;
        if (active.playing) {
          setYtAutoplayIntent(true);
          player.loadVideoById(active.videoId, rollbackTarget.localTime);
        } else if (player.cueVideoById) {
          player.cueVideoById(active.videoId, canonicalTime);
        } else {
          player.loadVideoById(active.videoId, canonicalTime);
          player.pauseVideo?.();
        }
      } else {
        player.seekTo(rollbackTarget.localTime, true);
      }
      active.lastCommandAt = Date.now();
    }
    scheduleVerification(active);
  } catch (error) {
    log.debug('[YouTube Sync] Standard-host offset verification deferred:', error);
    const elapsedMs = Date.now() - active.phaseStartedAt;
    if (active.phase === 'apply' && elapsedMs >= APPLY_TIMEOUT_MS) {
      beginRollback(active, 'verification-error');
    } else {
      // An unreadable iframe cannot safely release the room broadcast gate.
      scheduleVerification(active);
    }
  }
}

function begin(lease: StandardHostManualOffsetLease): void {
  const player = lease.player;
  const previous = transaction;
  const duration = readYouTubeLength(player);
  const samePendingMedia = previous && hasHardIdentityData(previous);
  const playerState = player.getPlayerState?.() ?? -1;
  const finishingAudibleTail = isStandardHostYouTubeEndHoldActive();
  const awaitingLocalStart = isStandardHostYouTubeLocalStartPending();
  const heldCanonicalPosition =
    finishingAudibleTail || awaitingLocalStart
      ? toCanonicalYouTubeTime(player.getCurrentTime(), duration)
      : undefined;
  clearStandardHostYouTubeEndHold();
  const proTimeline = isProCoordinatorYouTubeEndpoint()
    ? captureProRoomLocalPlaybackTimeline()
    : null;
  if (isProCoordinatorYouTubeEndpoint() && !proTimeline)
    throw new Error('Current PRO server timeline is unavailable');
  const locallyPaused = proTimeline !== null && isLocalYouTubePaused();
  // A second +/- click can arrive while the first seek reports BUFFERING.
  // Preserve the transaction's intent instead of changing it to PAUSED.
  // A personal offset edit is not a local rejoin: a paused PRO endpoint may
  // seek against the captured checkpoint while the rest of the room plays.
  const playing =
    !locallyPaused &&
    (proTimeline?.playing ??
      (samePendingMedia
        ? previous.playing
        : finishingAudibleTail ||
          awaitingLocalStart ||
          playerState === 1 ||
          (playerState === 3 && getState('playback.activity') === 'playing')));
  const localTime = player.getCurrentTime();
  if (!Number.isFinite(localTime)) throw new Error('YouTube local position is unavailable');
  const canonicalTime = beginProCoordinatorYouTubeNudge(
    localTime,
    duration,
    playing,
    proTimeline?.positionSeconds ?? heldCanonicalPosition,
  );
  const requestedTarget = outputAwareTarget(
    canonicalTime,
    lease.requestedOffsetSeconds,
    duration,
    playing ? getLocalYouTubeAudibleOutputDelayMs() / 1000 : 0,
  );
  const target = shouldNeutralizeStandardHostYouTubeOffsetAtEnd(
    requestedTarget.localTime,
    requestedTarget.canonicalTime,
    duration,
    requestedTarget.effectiveOffset,
    requestedTarget.automaticOffset,
  )
    ? outputAwareTarget(
        canonicalTime,
        0,
        duration,
        playing ? getLocalYouTubeAudibleOutputDelayMs() / 1000 : 0,
      )
    : requestedTarget;
  const liveIdentity = readIdentity(player);
  const identity =
    liveIdentity ??
    (previous && hasHardIdentityData(previous)
      ? {
          player: previous.player,
          endpointIdentity: previous.endpointIdentity,
          queueItemId: previous.queueItemId,
          subIndex: previous.subIndex,
          videoId: previous.videoId,
        }
      : null);
  const inheritedPendingIdentity = !liveIdentity && identity !== null;

  if (
    !identity ||
    (proTimeline &&
      (proTimeline.queueItemId !== identity.queueItemId ||
        proTimeline.videoId !== identity.videoId ||
        proTimeline.subIndex !== identity.subIndex))
  ) {
    clearTransactionRuntime();
    lease.commit(() => {
      setState('sync.youtubeLocalOffset', lease.priorRequestedOffset);
      setState('sync.youtubeCoordinatorAppliedOffset', lease.priorAppliedOffset);
      bus.emit('sync:display-update');
    });
    return;
  }

  const nativePlaylistIndex = player.getPlaylistIndex?.();
  const queueItem = getQueueItemById(identity.queueItemId);
  const selectionIsPlaylist = !!queueItem?.playlistId;
  const canReusePendingDetach = !!(
    previous &&
    previous.phase === 'apply' &&
    previous.requiresPlaylistDetach &&
    previous.detachIssued &&
    previous.player === player &&
    previous.endpointIdentity === identity.endpointIdentity &&
    previous.queueItemId === identity.queueItemId &&
    previous.subIndex === identity.subIndex &&
    previous.videoId === identity.videoId &&
    typeof nativePlaylistIndex === 'number' &&
    nativePlaylistIndex >= 0
  );
  const now = Date.now();
  const next: StandardHostManualOffsetTransaction = {
    ...identity,
    lease,
    phase: 'apply',
    phaseStartedAt: now,
    requestedOffset: target.requestedOffset,
    settingOffset: lease.settingOffsetSeconds,
    restoring: false,
    failed: false,
    duration,
    playing,
    ownsPlayingPreparation:
      playing &&
      (lease.scheduled ||
        awaitingLocalStart ||
        !!(samePendingMedia && previous.ownsPlayingPreparation)),
    requiresPlaylistDetach:
      canReusePendingDetach ||
      (target.requestedOffset !== 0 &&
        nativePlaylistIndex !== -1 &&
        (selectionIsPlaylist ||
          (typeof nativePlaylistIndex === 'number' && nativePlaylistIndex >= 0))),
    detachIssued: canReusePendingDetach,
    lastCommandAt: canReusePendingDetach ? (previous?.lastCommandAt ?? now) : 0,
    reloadAttempted: false,
    targetObservedSince: 0,
    targetObservationCount: 0,
    lastObservedResidual: null,
    commandIssued: false,
    commandBaselineOffset: localTime - canonicalTime,
    seekObserved: false,
    rendezvous: null,
    proTimeline,
    locallyPaused,
  };
  previous?.rendezvous?.cancel();
  transaction = next;
  if (!lease.bindRuntimeHooks(runtimeHooks())) {
    clearTransactionRuntime();
    return;
  }
  lease.publishRequestedOffset(next.settingOffset);
  bus.emit('sync:display-update');
  armGate(next);

  try {
    // Capture the advancing room clock before retiring the old negative-start
    // wait. The new lease now owns playback, so its predecessor cannot release
    // or broadcast after this offset has been applied.
    if (awaitingLocalStart) cancelPendingYouTubeStartFromSync();
    if (lease.scheduled && playing && !inheritedPendingIdentity) {
      next.rendezvous = createRendezvous(next, next.requiresPlaylistDetach);
      next.rendezvous.start();
    } else if (!canReusePendingDetach && !inheritedPendingIdentity) {
      issueCommand(next, target.localTime);
    }
    verify(next);
  } catch (error) {
    log.debug('[YouTube Sync] Standard-host local apply failed:', error);
    beginRollback(next, 'command-error');
  }
}

/** Entry called by the eager lease only after the chunk is available. */
export function beginStandardHostManualOffsetTransaction(
  lease: StandardHostManualOffsetLease,
): void {
  if (!lease.isCurrent()) return;
  const priorTransaction = transaction;
  try {
    begin(lease);
  } catch (error) {
    // A getter can fail before any iframe command. Preserve an older in-flight
    // transaction exactly; otherwise restore the verified boundary and release.
    if (priorTransaction && transaction === priorTransaction) {
      lease.restorePrevious(() => {
        setState('sync.youtubeLocalOffset', lease.priorRequestedOffset);
        setState('sync.youtubeCoordinatorAppliedOffset', lease.priorAppliedOffset);
        bus.emit('sync:display-update');
      });
      return;
    }
    clearTransactionRuntime();
    lease.commit(() => {
      setState('sync.youtubeLocalOffset', lease.priorRequestedOffset);
      setState('sync.youtubeCoordinatorAppliedOffset', lease.priorAppliedOffset);
      bus.emit('sync:display-update');
    });
    log.debug('[YouTube Sync] Standard-host local nudge skipped:', error);
  }
}
