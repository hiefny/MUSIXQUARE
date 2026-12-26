import type { QueueItemId, YouTubeZeroStartPlatform } from '../types/index.ts';
import { MANUAL_SYNC_OFFSET_LIMIT_MS } from '../core/constants.ts';
import type {
  ProPlaybackRoomStart,
  ProPlaybackTimingMode,
} from '../pro-room/playback-authority-hooks.ts';
import {
  acceptYouTubeWarmPlaying,
  settleYouTubeAtTarget,
  waitForYouTubeHardMute,
  type YouTubeArmPlayer,
} from './arm-steps.ts';
import {
  PRO_YOUTUBE_BARRIERED_PREPARE_TIMEOUT_MS,
  YOUTUBE_ARM_RELEASE_ACK_TIMEOUT_MS,
  YOUTUBE_LIVE_HEAD_TOLERANCE_SEC,
  YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS,
  YOUTUBE_SEEK_SETTLE_MS,
} from './constants.ts';
import {
  isYouTubeAudioRestored,
  restoreYouTubeAudioVerified,
  writeYouTubeAudio,
} from './iframe-audio.ts';
import {
  isPastYouTubeLiveHead,
  isYouTubeLive,
  readYouTubeLength,
  readYouTubeLiveTimeline,
  resolveYouTubeLiveStart,
} from './live-start.ts';
import { getYouTubeAudibleOutputDelayMs } from './output-latency.ts';

const PLAYER_STATE = Object.freeze({
  playing: 1,
} as const);

/** The PRO arm's iframe player methods: an arm's (arm-steps.ts). */
export type YouTubeAuthorityArmPlayer = YouTubeArmPlayer;

interface YouTubeAuthorityArmScheduler {
  set(callback: () => void, delayMs: number): ReturnType<typeof globalThis.setTimeout>;
  clear(timer: ReturnType<typeof globalThis.setTimeout>): void;
}

interface YouTubeAuthorityArmIdentity {
  authorityKey: string;
  queueItemId: QueueItemId;
  videoId: string;
  subIndex: number | null;
}

/** The arm warms only an iframe that already holds the occurrence's video. */
type YouTubeAuthorityArmStrategy = 'resident';

/**
 * A COMMIT's start kind: the PRO playback union that the PRO Worker and the
 * App share (cloudflare/pro-room-playback-timing.ts, through
 * playback-authority-hooks.ts), not a copy of it.
 */
export type YouTubeAuthorityTimingMode = ProPlaybackTimingMode;

interface YouTubeAuthorityArmPrepareRequest extends YouTubeAuthorityArmIdentity {
  targetSeconds: number;
  strategy: YouTubeAuthorityArmStrategy;
  timeoutMs?: number;
  /** App-level audio intent. IFrame mute can be a transient warm-up state. */
  desiredMuted?: boolean;
  desiredVolume?: number;
  /**
   * Set while the room can still move this start: a live that cannot start at
   * the target then fails the prepare with the position it can start at.
   */
  roomStart?: ProPlaybackRoomStart | undefined;
}

interface YouTubeAuthorityArmPreparedRecord extends YouTubeAuthorityArmIdentity {
  targetSeconds: number;
  strategy: YouTubeAuthorityArmStrategy;
  preparedMs: number;
  warmLatencyMs: number;
}

type YouTubeAuthorityArmPrepareFailureReason =
  | 'superseded'
  | 'player-unavailable'
  | 'identity-mismatch'
  | 'hard-mute-timeout'
  | 'warm-timeout'
  | 'settle-timeout'
  | 'audio-restore-timeout'
  | 'player-command-failed';

type YouTubeAuthorityArmPrepareResult =
  | { status: 'ready'; prepared: YouTubeAuthorityArmPreparedRecord }
  | { status: 'failed'; reason: 'live-start'; startSeconds: number }
  | { status: 'failed' | 'superseded'; reason: YouTubeAuthorityArmPrepareFailureReason };

interface YouTubeAuthorityArmCommitRequest extends YouTubeAuthorityArmIdentity {
  /** Delay from now to the canonical execution instant. */
  executeDelayMs: number;
  /** Only a true fresh start is eligible for learned startup lead. */
  timingMode: YouTubeAuthorityTimingMode;
  /** Session-local timeline correction learned from earlier PRO zero-starts. */
  timelineLeadMs?: number;
  /**
   * Participant-only wait while a negative manual offset still points before
   * media time zero. The server deadline and other participants do not move.
   */
  localStartDelayMs?: number;
  /**
   * Canonical target rebased by the runtime when COMMIT arrived late. Omit it
   * for an on-time commit that should release the already-settled target.
   */
  targetSeconds?: number;
}

export type YouTubeAuthorityArmCommitResult =
  | {
      status: 'applied';
      playCallAtMs: number;
      playingAtMs: number;
      callToPlayingMs: number;
      /** Fixed audible-output compensation for this platform. */
      platformLeadMs: number;
      /** Session-local correction learned from earlier stable starts. */
      timelineLeadMs: number;
      /** Platform/learned lead, applied before the participant's delayed start instant. */
      releaseLeadMs: number;
      /** Lead actually supplied by scheduling, before callback lateness. */
      scheduledLeadMs: number;
      /** Fixed output lead that could only be supplied by advancing media position. */
      outputPositionAdvanceMs: number;
      /** Bounded fixed output advance omitted to avoid a seek within the jitter tolerance. */
      ignoredOutputPositionAdvanceMs: number;
      /** Extra participant-only wait used to preserve a negative manual offset. */
      localStartDelayMs: number;
      /** Callback delay caught up at release; zero within the timer-jitter tolerance. */
      releaseLatenessMs: number;
      /** Observed callback delay, including jitter left uncorrected by the seek tolerance. */
      rawReleaseLatenessMs: number;
      /** Actual bounded seek target at release, before PLAYING acknowledgement latency. */
      targetSeconds: number;
      catchUpSeconds: number;
    }
  | {
      status: 'failed' | 'superseded';
      reason: 'not-prepared' | 'identity-mismatch' | 'release-timeout' | 'player-command-failed';
    };

interface YouTubeAuthorityArmDependencies {
  getPlayer(): YouTubeAuthorityArmPlayer | null;
  getPlatform(): YouTubeZeroStartPlatform;
  /** Monotonic milliseconds. */
  nowMs?(): number;
  scheduler?: YouTubeAuthorityArmScheduler;
  /** Optional participant-local fence in addition to the exact identity key. */
  isIdentityCurrent?(identity: Readonly<YouTubeAuthorityArmIdentity>): boolean;
  onPhaseChange?(phase: YouTubeAuthorityArmPhase): void;
}

type YouTubeAuthorityArmPhase =
  | 'idle'
  | 'muting'
  | 'warming'
  | 'settling'
  | 'restoring-audio'
  | 'prepared'
  | 'scheduled'
  | 'starting'
  | 'playing'
  | 'failed';

type ActiveRun = {
  generation: number;
  identity: YouTubeAuthorityArmIdentity;
  strategy: YouTubeAuthorityArmStrategy;
  player: YouTubeAuthorityArmPlayer;
  targetSeconds: number;
  roomStart: ProPlaybackRoomStart | undefined;
  /** The iframe holds a live, seen once its warm plays. */
  live: boolean;
  /** How far from the target a live stopped: it settles wherever the broadcast lets it. */
  liveShiftSeconds: number;
  startedAtMs: number;
  deadlineAtMs: number;
  phase: Exclude<YouTubeAuthorityArmPhase, 'idle'>;
  originalMuted: boolean;
  originalVolume: number;
  warmCallAtMs: number;
  warmLatencyMs: number;
  preparedMs: number;
  warmObserved: boolean;
  prepareSettled: boolean;
  prepareResolve: (result: YouTubeAuthorityArmPrepareResult) => void;
  commitSettled: boolean;
  commitResolve: ((result: YouTubeAuthorityArmCommitResult) => void) | null;
  playCallAtMs: number;
  platformLeadMs: number;
  timelineLeadMs: number;
  scheduledLeadMs: number;
  outputPositionAdvanceMs: number;
  ignoredOutputPositionAdvanceMs: number;
  localStartDelayMs: number;
  releaseAtMs: number;
  releaseLatenessMs: number;
  rawReleaseLatenessMs: number;
  releaseTargetSeconds: number;
  catchUpSeconds: number;
};

type DetachedAudioRestore = {
  generation: number;
  player: YouTubeAuthorityArmPlayer;
  muted: boolean;
  volume: number;
};

const defaultScheduler: YouTubeAuthorityArmScheduler = {
  set: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clear: (timer) => globalThis.clearTimeout(timer),
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function sameIdentity(
  left: Readonly<YouTubeAuthorityArmIdentity>,
  right: Readonly<YouTubeAuthorityArmIdentity>,
): boolean {
  return (
    left.authorityKey === right.authorityKey &&
    left.queueItemId === right.queueItemId &&
    left.videoId === right.videoId &&
    left.subIndex === right.subIndex
  );
}

/** Fixed audible-output lead against the server timeline. */
function getYouTubeAuthorityPlatformLeadMs(platform: YouTubeZeroStartPlatform): number {
  return getYouTubeAudibleOutputDelayMs(platform);
}

export const getYouTubeAuthorityPlatformLeadMsForTests = getYouTubeAuthorityPlatformLeadMs;

/**
 * Participant-local media arming for coordinator-free PRO playback.
 *
 * This class deliberately has no room or transport knowledge. The server owns
 * the barrier; this object proves that one exact iframe occurrence is silent,
 * warm, settled, and ready for the server's execution instant.
 */
export class YouTubeAuthorityArmController {
  readonly #deps: YouTubeAuthorityArmDependencies;
  readonly #scheduler: YouTubeAuthorityArmScheduler;
  readonly #timers = new Set<ReturnType<typeof globalThis.setTimeout>>();
  readonly #detachedRestoreTimers = new Set<ReturnType<typeof globalThis.setTimeout>>();
  // The arm's own two tokens, apart from the four PRO start tokens of
  // iframe.ts, player.ts and iframe-audio.ts (registry RO-03): the run's,
  // which every prepare and every cancel of a run move and the run's timers
  // check; and the detached restore's, which a new detached restore, a
  // successor run's takeover and cancelAll move and its retries check.
  #generation = 0;
  #detachedRestoreGeneration = 0;
  #detachedRestore: DetachedAudioRestore | null = null;
  #run: ActiveRun | null = null;

  constructor(dependencies: YouTubeAuthorityArmDependencies) {
    this.#deps = dependencies;
    this.#scheduler = dependencies.scheduler ?? defaultScheduler;
  }

  get phase(): YouTubeAuthorityArmPhase {
    return this.#run?.phase ?? 'idle';
  }

  getPreparedRecord(): YouTubeAuthorityArmPreparedRecord | null {
    const run = this.#run;
    if (!run || run.phase !== 'prepared') return null;
    return this.#preparedRecord(run);
  }

  /**
   * True while this controller deliberately owns the iframe's hard mute.
   * Callers may still update volume, but must not unmute until warm-up and
   * position settling have finished.
   */
  ownsHardMute(): boolean {
    const phase = this.#run?.phase;
    return phase === 'muting' || phase === 'warming' || phase === 'settling';
  }

  /**
   * Keep restoration aligned with volume changes made during an active arm.
   * The arm takes the App's desired audio once, at its prepare, from the
   * iframe audio owner (iframe-audio.ts, through iframe.ts); player.ts pushes
   * every later change here (registry RO-12).
   */
  updateDesiredAudioState(update: { muted?: boolean; volume?: number }): void {
    const run = this.#run;
    if (run) {
      if (typeof update.muted === 'boolean') run.originalMuted = update.muted;
      if (typeof update.volume === 'number' && Number.isFinite(update.volume)) {
        run.originalVolume = clamp(Math.round(update.volume), 0, 100);
      }
    }

    // A failed/cancelled WebKit arm may still be running bounded restoration
    // retries. Keep those retries from overwriting a newer user adjustment.
    const restore = this.#detachedRestore;
    if (restore) {
      if (typeof update.muted === 'boolean') restore.muted = update.muted;
      if (typeof update.volume === 'number' && Number.isFinite(update.volume)) {
        restore.volume = clamp(Math.round(update.volume), 0, 100);
      }
    }
  }

  prepare(
    request: Readonly<YouTubeAuthorityArmPrepareRequest>,
  ): Promise<YouTubeAuthorityArmPrepareResult> {
    this.cancel();

    const identity = this.#normalizeIdentity(request);
    const player = this.#deps.getPlayer();
    if (!player) return Promise.resolve({ status: 'failed', reason: 'player-unavailable' });
    if (!this.#identityIsCurrent(identity)) {
      return Promise.resolve({ status: 'superseded', reason: 'superseded' });
    }
    if (this.#currentVideoId(player) !== identity.videoId) {
      return Promise.resolve({ status: 'failed', reason: 'identity-mismatch' });
    }

    const transferredAudioIntent =
      this.#detachedRestore?.player === player ? this.#detachedRestore : null;
    let originalMuted =
      typeof request.desiredMuted === 'boolean'
        ? request.desiredMuted
        : transferredAudioIntent?.muted;
    let originalVolume = Number.isFinite(request.desiredVolume)
      ? clamp(Math.round(request.desiredVolume as number), 0, 100)
      : transferredAudioIntent?.volume;
    if (originalMuted === undefined || originalVolume === undefined) {
      try {
        originalMuted = player.isMuted();
        originalVolume = clamp(Math.round(finiteOr(player.getVolume(), 100)), 0, 100);
      } catch {
        return Promise.resolve({ status: 'failed', reason: 'player-command-failed' });
      }
    }

    const generation = ++this.#generation;
    return new Promise<YouTubeAuthorityArmPrepareResult>((resolve) => {
      const now = this.#now();
      const timeoutMs = clamp(
        finiteOr(request.timeoutMs ?? PRO_YOUTUBE_BARRIERED_PREPARE_TIMEOUT_MS, 0),
        500,
        20_000,
      );
      const run: ActiveRun = {
        generation,
        identity,
        strategy: request.strategy,
        player,
        targetSeconds: Math.max(0, finiteOr(request.targetSeconds, 0)),
        roomStart: request.roomStart,
        live: false,
        liveShiftSeconds: 0,
        startedAtMs: now,
        deadlineAtMs: now + timeoutMs,
        phase: 'muting',
        originalMuted,
        originalVolume,
        warmCallAtMs: 0,
        warmLatencyMs: 0,
        preparedMs: 0,
        warmObserved: false,
        prepareSettled: false,
        prepareResolve: resolve,
        commitSettled: false,
        commitResolve: null,
        playCallAtMs: 0,
        platformLeadMs: 0,
        timelineLeadMs: 0,
        scheduledLeadMs: 0,
        outputPositionAdvanceMs: 0,
        ignoredOutputPositionAdvanceMs: 0,
        localStartDelayMs: 0,
        releaseAtMs: 0,
        releaseLatenessMs: 0,
        rawReleaseLatenessMs: 0,
        releaseTargetSeconds: 0,
        catchUpSeconds: 0,
      };
      // `cancel()` restores once synchronously. Once the successor has safely
      // inherited that user audio intent, fence the predecessor's delayed
      // WebKit retries before this run takes ownership and hard-mutes again.
      this.#cancelDetachedAudioRestore();
      this.#run = run;
      this.#emitPhase(run);
      try {
        waitForYouTubeHardMute(
          player,
          () =>
            this.#isCurrent(run) && run.phase === 'muting' && this.#ensurePlayerCurrent(run)
              ? run.player
              : null,
          () => this.#warm(run),
          () => this.#failPrepare(run, 'hard-mute-timeout'),
          (callback, delayMs) => this.#later(run, callback, delayMs),
        );
      } catch {
        this.#failPrepare(run, 'player-command-failed');
        return;
      }
      this.#later(run, () => this.#onPrepareDeadline(run), timeoutMs);
    });
  }

  commit(
    request: Readonly<YouTubeAuthorityArmCommitRequest>,
  ): Promise<YouTubeAuthorityArmCommitResult> {
    const run = this.#run;
    if (!run || run.phase !== 'prepared') {
      return Promise.resolve({ status: 'failed', reason: 'not-prepared' });
    }
    if (!this.#ensurePlayerCurrent(run)) {
      return Promise.resolve({ status: 'superseded', reason: 'identity-mismatch' });
    }
    const identity = this.#normalizeIdentity(request);
    if (!sameIdentity(run.identity, identity) || !this.#identityIsCurrent(identity)) {
      return Promise.resolve({ status: 'superseded', reason: 'identity-mismatch' });
    }

    const executeDelayMs = Math.max(0, finiteOr(request.executeDelayMs, 0));
    run.platformLeadMs = getYouTubeAuthorityPlatformLeadMs(this.#deps.getPlatform());
    run.timelineLeadMs =
      request.timingMode === 'zero-start'
        ? clamp(finiteOr(request.timelineLeadMs ?? 0, 0), -300, 300)
        : 0;
    run.localStartDelayMs = clamp(
      finiteOr(request.localStartDelayMs ?? 0, 0),
      0,
      MANUAL_SYNC_OFFSET_LIMIT_MS,
    );
    const committedTargetSeconds = Math.max(
      0,
      request.targetSeconds === undefined || !Number.isFinite(request.targetSeconds)
        ? run.targetSeconds
        : request.targetSeconds + run.liveShiftSeconds,
    );
    const targetDeltaSeconds = committedTargetSeconds - run.targetSeconds;
    run.catchUpSeconds =
      targetDeltaSeconds * 1_000 > YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS ? targetDeltaSeconds : 0;
    run.phase = 'scheduled';
    this.#emitPhase(run);

    const promise = new Promise<YouTubeAuthorityArmCommitResult>((resolve) => {
      run.commitResolve = resolve;
    });
    const callDelayMs = Math.max(
      0,
      executeDelayMs + run.localStartDelayMs - (run.platformLeadMs + run.timelineLeadMs),
    );
    const availableMs = executeDelayMs + run.localStartDelayMs;
    run.scheduledLeadMs = availableMs - callDelayMs;
    // Missing startup lead is not a position correction. Only the fixed audio
    // output delay survives a late deadline; retain any learned negative lead.
    run.outputPositionAdvanceMs = Math.max(
      0,
      run.platformLeadMs + Math.min(0, run.timelineLeadMs) - availableMs,
    );
    run.releaseAtMs = this.#now() + callDelayMs;
    this.#later(run, () => this.#release(run), callDelayMs);
    return promise;
  }

  /**
   * Returns true only for preparation-owned transitions that the ordinary
   * iframe state handler must suppress. The real release PLAYING event is
   * observed here first, then deliberately returned to the ordinary handler.
   */
  handlePlayerStateChange(state: number): boolean {
    const run = this.#run;
    if (!run) return false;
    if (!this.#ensurePlayerCurrent(run)) return false;

    if (run.phase === 'warming') {
      if (
        state === PLAYER_STATE.playing &&
        this.#currentVideoId(run.player) === run.identity.videoId
      ) {
        this.#observeWarmPlaying(run);
      }
      return true;
    }

    if (run.phase === 'starting') {
      if (
        state === PLAYER_STATE.playing &&
        this.#currentVideoId(run.player) === run.identity.videoId
      ) {
        this.#finishCommit(run);
      }
      return false;
    }

    return (
      run.phase === 'muting' ||
      run.phase === 'settling' ||
      run.phase === 'restoring-audio' ||
      run.phase === 'prepared' ||
      run.phase === 'scheduled'
    );
  }

  cancel(authorityKey?: string, transferPlayerState = false): boolean {
    const run = this.#run;
    if (!run || (authorityKey !== undefined && run.identity.authorityKey !== authorityKey)) {
      return false;
    }
    this.#generation += 1;
    this.#clearTimers();
    this.#run = null;
    try {
      run.player.pauseVideo();
    } catch {
      // The exact iframe may have been destroyed; restoration is identity-fenced below.
    }
    if (!transferPlayerState) this.#beginDetachedAudioRestore(run);
    if (!run.prepareSettled) {
      run.prepareSettled = true;
      run.prepareResolve({ status: 'superseded', reason: 'superseded' });
    }
    if (run.commitResolve && !run.commitSettled) {
      run.commitSettled = true;
      run.commitResolve({ status: 'superseded', reason: 'identity-mismatch' });
    }
    this.#deps.onPhaseChange?.('idle');
    return true;
  }

  /**
   * Teardown/direct-control fence. Unlike prepare-to-prepare supersession,
   * this also revokes detached WebKit audio retries because no successor arm
   * is allowed to inherit their captured intent.
   */
  cancelAll(transferPlayerState = false): boolean {
    const hadDetachedRestore =
      this.#detachedRestore !== null || this.#detachedRestoreTimers.size > 0;
    const cancelledRun = this.cancel(undefined, transferPlayerState);
    this.#cancelDetachedAudioRestore();
    return cancelledRun || hadDetachedRestore;
  }

  /**
   * The arm's warm, in the poll that confirmed the hard mute (arm-steps.ts):
   * the warm pair at the desired volume, then pause, seek to the target and
   * play the resident iframe, still hard-muted.
   */
  #warm(run: ActiveRun): void {
    try {
      writeYouTubeAudio(run.player, { muted: true, volume: run.originalVolume });
      run.phase = 'warming';
      run.warmCallAtMs = this.#now();
      this.#emitPhase(run);
      if (this.#currentVideoId(run.player) !== run.identity.videoId) {
        this.#failPrepare(run, 'identity-mismatch');
        return;
      }
      // Establish a fresh state-event boundary without replacing resident media.
      // Warm the exact release region: a paused iframe reports a settled
      // target before that region is buffered, so warming wherever playback
      // last was would leave the release waiting on the network.
      run.player.pauseVideo();
      run.player.seekTo(run.targetSeconds, true);
      run.player.playVideo();
      // Some IFrame implementations expose PLAYING synchronously without a
      // callback. Accept the observable state, but never a mere command return.
      if (
        run.player.getPlayerState() === PLAYER_STATE.playing &&
        this.#currentVideoId(run.player) === run.identity.videoId
      ) {
        this.#observeWarmPlaying(run);
      }
    } catch {
      this.#failPrepare(run, 'player-command-failed');
    }
  }

  #observeWarmPlaying(run: ActiveRun): void {
    if (!this.#isCurrent(run) || run.phase !== 'warming' || run.warmObserved) return;
    if (!this.#ensurePlayerCurrent(run)) return;
    run.warmObserved = true;
    run.warmLatencyMs = acceptYouTubeWarmPlaying(
      run.warmCallAtMs,
      this.#now(),
      () => this.#beginSettling(run),
      (callback, delayMs) => this.#later(run, callback, delayMs),
    );
  }

  #beginSettling(run: ActiveRun): void {
    if (!this.#isCurrent(run) || run.phase !== 'warming') return;
    if (!this.#ensurePlayerCurrent(run)) return;
    try {
      run.player.pauseVideo();
      run.live = isYouTubeLive(run.player, run.identity.videoId);
      const liveStart = this.#liveStartElsewhere(run);
      if (liveStart !== null) {
        this.#failPrepare(run, 'live-start', liveStart);
        return;
      }
      run.phase = 'settling';
      this.#emitPhase(run);
      this.#settle(run);
    } catch {
      this.#failPrepare(run, 'player-command-failed');
    }
  }

  /**
   * A live plays only what its broadcast still holds, and neither 0:00 nor a
   * position that is yet to come is where one starts. While the room can still
   * move this start, the position it should take instead; null when the target
   * stands. An iframe that rested lands early, before it hears of the newest
   * parts: the seek after this warm-up reaches the target.
   */
  #liveStartElsewhere(run: ActiveRun): number | null {
    if (!run.live || !run.roomStart) return null;
    const position = run.player.getCurrentTime();
    const start =
      run.roomStart.kind === 'fresh' || isPastYouTubeLiveHead(run.player, run.targetSeconds)
        ? (resolveYouTubeLiveStart(run.player, position) ??
          readYouTubeLiveTimeline(run.player)?.head ??
          position)
        : Math.max(position, run.targetSeconds);
    return Math.abs(start - run.targetSeconds) > YOUTUBE_LIVE_HEAD_TOLERANCE_SEC ? start : null;
  }

  /** The position a live stopped at, or the target while the iframe cannot answer. */
  #livePosition(run: ActiveRun): number {
    try {
      return finiteOr(run.player.getCurrentTime(), run.targetSeconds);
    } catch {
      return run.targetSeconds;
    }
  }

  /**
   * The arm's settle (arm-steps.ts) of its paused warm iframe. The arm keeps
   * one target, reads the position last, seeks again at once, fails when
   * its first seek throws, and gives up at its prepare deadline. Its fence
   * cancels the run for another iframe before each poll, but the first seek
   * goes to the run's own iframe without that check.
   */
  #settle(run: ActiveRun): void {
    let soughtAtMs = 0;
    settleYouTubeAtTarget(
      (seek) =>
        this.#isCurrent(run) && run.phase === 'settling' && (seek || this.#ensurePlayerCurrent(run))
          ? run.player
          : null,
      // Each poll reads the target first: a live is at it wherever it stops, once
      // the iframe no longer answers with its position from before the seek.
      (seek) => {
        if (seek) soughtAtMs = this.#now();
        const hasAnswered = !seek && this.#now() - soughtAtMs >= YOUTUBE_SEEK_SETTLE_MS;
        return run.live && hasAnswered ? this.#livePosition(run) : run.targetSeconds;
      },
      (player) => this.#currentVideoId(player) === run.identity.videoId,
      // The position last, the re-seek at once, a failure on the first seek.
      false,
      false,
      () => this.#failPrepare(run, 'player-command-failed'),
      () => {
        if (run.live) {
          const position = this.#livePosition(run);
          run.liveShiftSeconds = position - run.targetSeconds;
          run.targetSeconds = position;
        }
        this.#beginAudioRestore(run);
      },
      () => {
        const expired = this.#now() >= run.deadlineAtMs;
        if (expired) this.#failPrepare(run, 'settle-timeout');
        return expired;
      },
      (callback, delayMs) => this.#later(run, callback, delayMs),
    );
  }

  #beginAudioRestore(run: ActiveRun): void {
    if (!this.#isCurrent(run)) return;
    run.phase = 'restoring-audio';
    this.#emitPhase(run);
    const isRestoring = (): boolean => this.#isCurrent(run) && run.phase === 'restoring-audio';
    const capturedAudio = () => ({ muted: run.originalMuted, volume: run.originalVolume });
    restoreYouTubeAudioVerified(
      'settle-then-verify',
      () => isRestoring() && this.#ensurePlayerCurrent(run),
      () => {
        try {
          writeYouTubeAudio(run.player, capturedAudio());
        } catch {
          // Cancellation/failure cleanup cannot throw through an authority fence.
        }
      },
      () => isYouTubeAudioRestored(run.player, capturedAudio()),
      (restored) =>
        restored ? this.#markPrepared(run) : this.#failPrepare(run, 'audio-restore-timeout'),
      (callback, delayMs) => this.#later(run, callback, delayMs),
      // The fence before the check, which reads this run's player;
      // #markPrepared and the next write check that the iframe is current.
      isRestoring,
    );
  }

  #markPrepared(run: ActiveRun): void {
    if (!this.#isCurrent(run) || run.prepareSettled) return;
    if (!this.#ensurePlayerCurrent(run)) return;
    run.phase = 'prepared';
    run.prepareSettled = true;
    run.preparedMs = Math.max(0, this.#now() - run.startedAtMs);
    this.#clearTimers();
    this.#emitPhase(run);
    run.prepareResolve({ status: 'ready', prepared: this.#preparedRecord(run) });
  }

  #release(run: ActiveRun): void {
    if (!this.#isCurrent(run) || run.phase !== 'scheduled') return;
    if (!this.#ensurePlayerCurrent(run)) return;
    if (
      !this.#identityIsCurrent(run.identity) ||
      this.#currentVideoId(run.player) !== run.identity.videoId
    ) {
      this.#finishCommitFailure(run, 'identity-mismatch', 'superseded');
      return;
    }
    try {
      // A visible page can deliver a timer late without any visibility/rejoin
      // event. Retain the planned platform lead and manual hold, but catch up
      // only the extra callback delay instead of starting the old cue again.
      const callbackLatenessMs = Math.max(0, this.#now() - run.releaseAtMs);
      run.rawReleaseLatenessMs = callbackLatenessMs;
      run.releaseLatenessMs =
        callbackLatenessMs > YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS ? callbackLatenessMs : 0;
      const callbackCatchUpSeconds = run.releaseLatenessMs / 1000;
      const uncompensatedTarget = run.targetSeconds + run.catchUpSeconds + callbackCatchUpSeconds;
      run.releaseTargetSeconds = uncompensatedTarget + run.outputPositionAdvanceMs / 1000;
      const duration = readYouTubeLength(run.player);
      if (duration > 0) {
        // Output compensation must not seek an otherwise playing target to
        // ENDED. An authoritative target already at the end remains legal.
        const outputCeiling = Math.max(uncompensatedTarget, duration - 0.05);
        run.releaseTargetSeconds = Math.min(duration, outputCeiling, run.releaseTargetSeconds);
      }
      run.outputPositionAdvanceMs =
        Math.max(0, run.releaseTargetSeconds - uncompensatedTarget) * 1000;
      // A tiny unscheduled output lead must not add a disruptive iframe seek.
      // Test the bounded amount, since the end guard can reduce a larger lead.
      // The epsilon only absorbs floating-point subtraction at the 40ms edge.
      if (run.outputPositionAdvanceMs <= YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS + 1e-6) {
        run.ignoredOutputPositionAdvanceMs = run.outputPositionAdvanceMs;
        run.outputPositionAdvanceMs = 0;
        run.releaseTargetSeconds = Math.min(run.releaseTargetSeconds, uncompensatedTarget);
      }
      run.catchUpSeconds = Math.max(0, run.releaseTargetSeconds - run.targetSeconds);
      if (run.catchUpSeconds > 0) {
        run.player.seekTo(run.releaseTargetSeconds, true);
      }
      run.phase = 'starting';
      run.playCallAtMs = this.#now();
      this.#emitPhase(run);
      run.player.playVideo();
      if (
        run.phase === 'starting' &&
        run.player.getPlayerState() === PLAYER_STATE.playing &&
        this.#currentVideoId(run.player) === run.identity.videoId
      ) {
        this.#finishCommit(run);
      }
      if (this.#isCurrent(run) && run.phase === 'starting') {
        this.#later(
          run,
          () => this.#finishCommitFailure(run, 'release-timeout', 'failed'),
          YOUTUBE_ARM_RELEASE_ACK_TIMEOUT_MS,
        );
      }
    } catch {
      this.#finishCommitFailure(run, 'player-command-failed', 'failed');
    }
  }

  #finishCommit(run: ActiveRun): void {
    if (!this.#isCurrent(run) || run.phase !== 'starting' || run.commitSettled) return;
    run.phase = 'playing';
    run.commitSettled = true;
    const playingAtMs = this.#now();
    this.#clearTimers();
    this.#emitPhase(run);
    run.commitResolve?.({
      status: 'applied',
      playCallAtMs: run.playCallAtMs,
      playingAtMs,
      callToPlayingMs: Math.max(0, playingAtMs - run.playCallAtMs),
      platformLeadMs: run.platformLeadMs,
      timelineLeadMs: run.timelineLeadMs,
      releaseLeadMs: run.platformLeadMs + run.timelineLeadMs,
      scheduledLeadMs: run.scheduledLeadMs,
      outputPositionAdvanceMs: run.outputPositionAdvanceMs,
      ignoredOutputPositionAdvanceMs: run.ignoredOutputPositionAdvanceMs,
      localStartDelayMs: run.localStartDelayMs,
      releaseLatenessMs: run.releaseLatenessMs,
      rawReleaseLatenessMs: run.rawReleaseLatenessMs,
      targetSeconds: run.releaseTargetSeconds,
      catchUpSeconds: run.catchUpSeconds,
    });
    this.#run = null;
    this.#deps.onPhaseChange?.('idle');
  }

  #finishCommitFailure(
    run: ActiveRun,
    reason: 'identity-mismatch' | 'release-timeout' | 'player-command-failed',
    status: 'failed' | 'superseded',
  ): void {
    if (!this.#isCurrent(run) || run.commitSettled) return;
    run.commitSettled = true;
    this.#clearTimers();
    try {
      run.player.pauseVideo();
    } catch {
      // Best effort; the release result still resolves deterministically.
    }
    run.commitResolve?.({ status, reason });
    this.#run = null;
    this.#beginDetachedAudioRestore(run);
    this.#deps.onPhaseChange?.('idle');
  }

  #onPrepareDeadline(run: ActiveRun): void {
    if (!this.#isCurrent(run) || run.prepareSettled) return;
    const reason = run.phase === 'warming' ? 'warm-timeout' : 'settle-timeout';
    this.#failPrepare(run, reason);
  }

  #failPrepare(
    run: ActiveRun,
    reason: YouTubeAuthorityArmPrepareFailureReason | 'live-start',
    startSeconds = 0,
  ): void {
    if (!this.#isCurrent(run) || run.prepareSettled) return;
    run.phase = 'failed';
    run.prepareSettled = true;
    this.#clearTimers();
    try {
      run.player.pauseVideo();
    } catch {
      // Best effort only.
    }
    this.#emitPhase(run);
    run.prepareResolve(
      reason === 'live-start'
        ? { status: 'failed', reason, startSeconds }
        : { status: reason === 'superseded' ? 'superseded' : 'failed', reason },
    );
    this.#run = null;
    this.#beginDetachedAudioRestore(run);
    this.#deps.onPhaseChange?.('idle');
  }

  /**
   * Failure and supersede can happen exactly while WebKit is applying a hard
   * mute. A single unMute/setVolume pair is not reliable on that boundary.
   * Retry only against the exact iframe instance, and let any successor run
   * revoke the detached retries before it takes ownership.
   */
  #beginDetachedAudioRestore(run: ActiveRun): void {
    this.#cancelDetachedAudioRestore();
    const restore: DetachedAudioRestore = {
      generation: this.#detachedRestoreGeneration,
      player: run.player,
      muted: run.originalMuted,
      volume: run.originalVolume,
    };
    this.#detachedRestore = restore;
    const finish = (): void => this.#finishDetachedAudioRestore(restore);
    restoreYouTubeAudioVerified(
      'verify-then-settle',
      () => {
        if (
          this.#detachedRestore !== restore ||
          restore.generation !== this.#detachedRestoreGeneration
        ) {
          return false;
        }
        let currentPlayer: YouTubeAuthorityArmPlayer | null;
        try {
          currentPlayer = this.#deps.getPlayer();
        } catch {
          currentPlayer = null;
        }
        if (currentPlayer === restore.player) return true;
        finish();
        return false;
      },
      () => {
        try {
          writeYouTubeAudio(restore.player, restore);
        } catch {
          // The bounded verification below decides whether another attempt is useful.
        }
      },
      () => isYouTubeAudioRestored(restore.player, restore),
      finish,
      (callback, delayMs) => {
        const timer = this.#scheduler.set(() => {
          this.#detachedRestoreTimers.delete(timer);
          callback();
        }, delayMs);
        this.#detachedRestoreTimers.add(timer);
      },
    );
  }

  #finishDetachedAudioRestore(restore: DetachedAudioRestore): void {
    if (this.#detachedRestore === restore) this.#detachedRestore = null;
  }

  #cancelDetachedAudioRestore(): void {
    this.#detachedRestoreGeneration += 1;
    for (const timer of this.#detachedRestoreTimers) this.#scheduler.clear(timer);
    this.#detachedRestoreTimers.clear();
    this.#detachedRestore = null;
  }

  #preparedRecord(run: ActiveRun): YouTubeAuthorityArmPreparedRecord {
    return {
      ...run.identity,
      targetSeconds: run.targetSeconds,
      strategy: run.strategy,
      preparedMs: run.preparedMs,
      warmLatencyMs: run.warmLatencyMs,
    };
  }

  #normalizeIdentity(identity: Readonly<YouTubeAuthorityArmIdentity>): YouTubeAuthorityArmIdentity {
    return {
      authorityKey: identity.authorityKey.trim(),
      queueItemId: identity.queueItemId,
      videoId: identity.videoId.trim(),
      subIndex: identity.subIndex,
    };
  }

  #identityIsCurrent(identity: Readonly<YouTubeAuthorityArmIdentity>): boolean {
    return this.#deps.isIdentityCurrent?.(identity) ?? true;
  }

  #currentVideoId(player: YouTubeAuthorityArmPlayer): string {
    try {
      return player.getVideoData()?.video_id ?? '';
    } catch {
      return '';
    }
  }

  #isCurrent(run: ActiveRun): boolean {
    return this.#run === run && run.generation === this.#generation;
  }

  /**
   * An iframe instance is part of the arm identity. Queue/video IDs alone are
   * insufficient because a rebuilt player can expose the same video while the
   * detached instance still accepts commands. Supersede the old run before it
   * can report READY or release against a player the UI no longer owns.
   */
  #ensurePlayerCurrent(run: ActiveRun): boolean {
    let current: YouTubeAuthorityArmPlayer | null;
    try {
      current = this.#deps.getPlayer();
    } catch {
      current = null;
    }
    if (current === run.player) return true;
    this.cancel(run.identity.authorityKey);
    return false;
  }

  #emitPhase(run: ActiveRun): void {
    if (this.#run === run) this.#deps.onPhaseChange?.(run.phase);
  }

  #now(): number {
    return this.#deps.nowMs?.() ?? globalThis.performance.now();
  }

  #later(run: ActiveRun, callback: () => void, delayMs: number): void {
    const timer = this.#scheduler.set(
      () => {
        this.#timers.delete(timer);
        if (this.#isCurrent(run)) callback();
      },
      Math.max(0, finiteOr(delayMs, 0)),
    );
    this.#timers.add(timer);
  }

  #clearTimers(): void {
    for (const timer of this.#timers) this.#scheduler.clear(timer);
    this.#timers.clear();
  }
}
