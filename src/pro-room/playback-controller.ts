import {
  PRO_ROOM_PLAYBACK_COMMAND_ATTEMPTS,
  PRO_ROOM_PLAYBACK_COMMAND_REQUEST_TIMEOUT_MS,
} from '../../cloudflare/pro-room-receipt-timing.ts';
import {
  PRO_ROOM_MEDIA_MAX_DURATION_SECONDS,
  type ProRoomPlayingCheckpoint,
} from '../../cloudflare/pro-room-session-contract.ts';
import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { t } from '../i18n/index.ts';
import { recordProStartObservation } from '../diagnostics/pro-start-observations.ts';
import {
  FILE_SOFT_RESYNC_COOLDOWN_MS,
  FILE_SOFT_RESYNC_DRIFT_SEC,
  FILE_SYNC_END_FENCE_SEC,
} from '../player/file-play-timing.ts';
import type { QueueItemId } from '../types/index.ts';
import {
  YOUTUBE_FRESH_START_MAX_SEC,
  YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS,
} from '../youtube/constants.ts';
import {
  ProRoomApiError,
  type ProRoomApiClient,
  type ProRoomPlaybackCommand,
  type ProRoomPlaybackCommandResult,
  type ProRoomPlaybackCommitEvent,
  type ProRoomPlaybackPrepareEvent,
} from './api.ts';
import { isProRoomClosed, isProRoomUnreachable, isServiceMaintenance } from './api-error.ts';
import type { ProRoomPlaybackCheckpoint, ProRoomSnapshot } from './contracts.ts';
import { createProRoomIdempotencyKey } from './idempotency.ts';
import {
  CLOCK_COMPARISON_TOLERANCE_MS,
  PRO_ROOM_CLOCK_WAIT_MAX_MS,
  acquireProRoomServerClock,
  captureProRoomServerClockSnapshot,
  getProRoomServerClockDiagnostics,
  getProRoomServerNow,
  isProRoomClockSnapshotCurrent,
  isProRoomServerClockCalibrated,
  type ProRoomClockSnapshot,
} from './network-bridge.ts';
import {
  cancelProPlaybackPreparation,
  cancelSupersededProPlaybackPreparation,
  commitProPlaybackAuthority,
  createProPlaybackAuthorityToken,
  hasCancelledProPlaybackCheckpointRecovery,
  invalidateCommittedProPlaybackMedia,
  isProPlaybackTrackSelectionPending,
  prepareCurrentProPlaybackRendezvousAuthority,
  prepareProPlaybackAuthority,
  readProPlaybackRunningPosition,
  reconcileCurrentProPlaybackAuthority,
  recordProPlaybackCheckpointReplacedByShare,
  recoverCancelledProPlaybackCheckpoint,
  rendezvousCurrentProPlaybackAuthority,
  refreshProPlaybackUiControlTimeout,
  registerProPlaybackCommandHandler,
  resetProPlaybackAuthorityHooks,
  settleProPlaybackUiControl,
  type ProPlaybackAuthorityToken,
  type ProPlaybackCommitResult,
  type ProPlaybackPrepareResult,
  type ProPlaybackPrepareRequest,
  type ProPlaybackRoomStart,
  type ProPlaybackTimingMode,
  type ProPlaybackUserIntent,
} from './playback-authority-hooks.ts';
import type { ProRoomFirstAppendSelectionRequest } from './playlist-state-manager.ts';
import { registerProRoomLocalPlaybackTimeline } from './local-playback-timeline.ts';
import { getProSystemAudioViewState } from './system-audio-bridge.ts';
import type { ProRoomSystemAudioViewState } from './system-audio-controller.ts';

const PLAYLIST_HYDRATION_MAX_WAIT_MS = 1_500;
const PLAYLIST_HYDRATION_PREPARE_RESERVE_MS = 500;
const PLAYBACK_RECONCILIATION_CLOCK_WAIT_MS = 1_000;
const PLAYBACK_COMMIT_CLOCK_WAIT_MS = 700;
const PLAYBACK_RECONCILIATION_RENDEZVOUS_LEAD_MS = 700;
// A YouTube iframe starts late by its seek latency whenever it seeks at the
// release instant. Participant-local rejoins therefore pick their release
// instant before preparing, like a server PREPARE/COMMIT, and settle there.
const LOCAL_YOUTUBE_REJOIN_DEFAULT_LEAD_MS = 2_000;
const LOCAL_YOUTUBE_REJOIN_MIN_LEAD_MS = 1_500;
const LOCAL_YOUTUBE_REJOIN_MAX_LEAD_MS = 4_000;
const LOCAL_YOUTUBE_REJOIN_LEAD_MARGIN_MS = 500;
const LOCAL_YOUTUBE_REJOIN_SAMPLE_LIMIT = 4;
// Below this remaining lead the arm can no longer release without a seek
// (the Android fixed output lead alone is 250ms).
const LOCAL_YOUTUBE_REJOIN_MIN_RELEASE_MS = 400;
// A restore or delayed COMMIT whose instant is this close (or already past)
// cannot prepare in time and joins at a later participant-local instant.
const LATE_YOUTUBE_COMMIT_THRESHOLD_MS = 1_500;
const LATE_YOUTUBE_COMMIT_LEAD_MS = 3_000;
/** Names the waits in which only this device goes back to what the room plays. */
const LOCAL_REALIGNMENT_UI_PREFIX = 'local_';
const MEDIA_DURATION_REPORT_TIMEOUT_MS = 6_000;
const MEDIA_DURATION_REPORT_RETRY_MS = 30_000;
const MEDIA_DURATION_REPORT_CACHE_SIZE = 128;
let clockRecoveryTimerSequence = 0;

export interface ProRoomPlaybackPlaylistLease {
  readonly generation: number;
  readonly roomCode: string;
}

export interface ProRoomPlaybackReconciliationLiveness {
  /** Reference-compared opaque owner. Only requests from this exact owner may share work. */
  readonly identity: object;
  /** Checked before and after every asynchronous reconciliation boundary. */
  readonly isCurrent: () => boolean;
}

interface ProRoomPlaybackControllerPorts {
  isActive(): boolean;
  getCanonicalSnapshot(): ProRoomSnapshot | null;
  getPlaylistSnapshot(): ProRoomSnapshot | null;
  capturePlaylistLease(): ProRoomPlaybackPlaylistLease | null;
  isPlaylistLeaseCurrent(lease: ProRoomPlaybackPlaylistLease): boolean;
  getRoomAbortSignal(): AbortSignal | undefined;
  subscribePlaylistProjection(listener: () => void): () => void;
  runHeartbeat(
    force?: boolean,
    includePersistedState?: boolean,
    playbackIsCurrent?: () => boolean,
  ): Promise<void>;
  reportPlaybackTransitionReady(
    input: Parameters<ProRoomApiClient['reportPlaybackTransitionReady']>[0],
  ): ReturnType<ProRoomApiClient['reportPlaybackTransitionReady']>;
  reportMediaDuration?(
    input: Parameters<ProRoomApiClient['reportMediaDuration']>[0],
    signal?: AbortSignal,
  ): ReturnType<ProRoomApiClient['reportMediaDuration']>;
  executePlaybackCommand(
    input: Parameters<ProRoomApiClient['executePlaybackCommand']>[0],
    signal?: AbortSignal,
  ): ReturnType<ProRoomApiClient['executePlaybackCommand']>;
  recoverTerminalSession(error: ProRoomApiError): Promise<void>;
  reportPlaybackCommandLimit?(): void;
  reportPlaybackCommandUnreachable?(): void;
  reportPlaybackCommandMaintenance?(): void;
  /**
   * RO-21's hold for this device's own system-audio share (runtime.ts): while
   * it holds, no recovery of the applied checkpoint starts, and no catch-up of
   * a revision this device knew at the press (holdCatchUpForLocalShare).
   */
  holdsCheckpointReapply?(): boolean;
  /** Rows in the order that Next and Previous walk through them. */
  getQueueOrder?(): readonly QueueItemId[];
}

interface ActiveServerPlaybackTransition {
  event: ProRoomPlaybackPrepareEvent;
  authority: ProPlaybackAuthorityToken;
  mediaPreparation: Promise<ProPlaybackPrepareResult>;
  preparation: Promise<PlaybackPreparation>;
  clockSnapshot: ProRoomClockSnapshot | null;
  commitReceived: boolean;
  readyReportStarted: boolean;
  receivedAtMs: number;
  clockAbort: AbortController;
}

interface PlaybackPreparation {
  media: ProPlaybackPrepareResult;
  clock: ProRoomClockSnapshot | null;
}

type PlaybackCommitOwner = () => boolean;

interface PlaybackCommitFlight {
  promise: Promise<void>;
  owner: PlaybackCommitOwner;
  /** The COMMIT's transition, which names the authority its preparation uses. */
  transitionId: string | null;
}

interface PlaybackCommitFollowUp {
  event: ProRoomPlaybackCommitEvent;
  owner: PlaybackCommitOwner;
  /** The requester's clock lease, so the follower can plan its release too. */
  clock: ProRoomClockSnapshot | null;
}

interface PlaybackReconciliationOptions {
  showLoading: boolean;
  youtubeOnly: boolean;
  rendezvous: boolean;
  preparePaused: boolean;
  owner: ProRoomPlaybackReconciliationLiveness;
}

interface PlaybackReconciliationFlight {
  options: PlaybackReconciliationOptions;
  promise: Promise<boolean>;
  schedulerGeneration: number;
}

interface CancelledCheckpointRecoveryFlight {
  playback: ProRoomPlaybackCheckpoint;
  roomCode: string;
  roomEpoch: number;
  generation: number;
  isCurrent: () => boolean;
  promise: Promise<ProPlaybackCommitResult | null>;
}

interface QueuedPlaybackReconciliation {
  options: PlaybackReconciliationOptions;
  promise: Promise<boolean>;
  resolve: (value: boolean) => void;
  reject: (reason: unknown) => void;
  schedulerGeneration: number;
}

interface PendingLocalPlaybackUiControl {
  token: number;
  roomCode: string;
  roomEpoch: number;
  expectedPlaybackRevision: number;
  admitted: boolean;
  transitionId: string | null | undefined;
}

interface ProRoomPlaybackControllerState {
  unregisterCommandHandler: (() => void) | null;
  commandTail: Promise<void>;
  commandRequestSequence: number;
  userCommandSequence: number;
  commandGeneration: number;
  highestKnownRevision: number;
  lastAppliedRevision: number;
  lastAppliedCheckpoint: ProRoomPlaybackCheckpoint | null;
  activeTransition: ActiveServerPlaybackTransition | null;
  transitionUiIds: Set<string>;
  commitInFlight: Map<number, PlaybackCommitFlight>;
  commitFollowUps: Map<number, PlaybackCommitFollowUp>;
  commitTail: Promise<void>;
  commitGeneration: number;
  reconciliationSequence: number;
  reconciliationInFlight: PlaybackReconciliationFlight | null;
  cancelledCheckpointRecovery: CancelledCheckpointRecoveryFlight | null;
  queuedReconciliations: QueuedPlaybackReconciliation[];
  reconciliationSchedulerGeneration: number;
  pendingLocalUiControls: Map<number, PendingLocalPlaybackUiControl>;
  cancelledTransitionIds: Set<string>;
  lastAppliedUiCheckpoint: {
    roomCode: string;
    roomEpoch: number;
    revision: number;
    positionSeconds: number;
  } | null;
}

function createInitialState(): ProRoomPlaybackControllerState {
  return {
    unregisterCommandHandler: null,
    commandTail: Promise.resolve(),
    commandRequestSequence: 0,
    userCommandSequence: 0,
    commandGeneration: 0,
    highestKnownRevision: -1,
    lastAppliedRevision: -1,
    lastAppliedCheckpoint: null,
    activeTransition: null,
    transitionUiIds: new Set(),
    commitInFlight: new Map(),
    commitFollowUps: new Map(),
    commitTail: Promise.resolve(),
    commitGeneration: 0,
    reconciliationSequence: 0,
    reconciliationInFlight: null,
    cancelledCheckpointRecovery: null,
    queuedReconciliations: [],
    reconciliationSchedulerGeneration: 0,
    pendingLocalUiControls: new Map(),
    cancelledTransitionIds: new Set(),
    lastAppliedUiCheckpoint: null,
  };
}

interface ProRoomPlaybackImplementation {
  resolveProjectedQueueItemId(snapshot: ProRoomSnapshot): QueueItemId | null;
  acceptPrepare(event: ProRoomPlaybackPrepareEvent, receivedAtMs?: number): void;
  acceptCancel(transitionId: string): void;
  acceptCommit(event: ProRoomPlaybackCommitEvent, isRequestCurrent?: PlaybackCommitOwner): void;
  enqueueIntent(intent: Readonly<ProPlaybackUserIntent>): Promise<void>;
  requestFirstAppendSelection(
    request: Readonly<ProRoomFirstAppendSelectionRequest>,
    signal?: AbortSignal,
    lease?: ProRoomPlaybackPlaylistLease,
  ): Promise<void>;
  restorePersistedPlayback(
    snapshot: ProRoomSnapshot,
    isRequestCurrent?: PlaybackCommitOwner,
  ): Promise<void>;
  requestReconciliation(
    options?: Readonly<{
      showLoading?: boolean;
      liveness?: ProRoomPlaybackReconciliationLiveness;
    }>,
  ): Promise<boolean>;
  reconcile(
    options: Readonly<{
      showLoading: boolean;
      youtubeOnly: boolean;
      rendezvous: boolean;
      preparePaused?: boolean;
      liveness?: ProRoomPlaybackReconciliationLiveness;
    }>,
  ): Promise<boolean>;
  holdCatchUpForLocalShare(): boolean;
  settleCheckpointReplacedByShare(): void;
  startLifecycle(): void;
  stopLifecycle(): void;
  capturePlayingCheckpoint(): () => ProRoomPlayingCheckpoint | null;
  resetPlaylistRuntime(keepsResidentMedia?: boolean): void;
  beginControlChannelRecovery(): number;
  completeControlChannelRecovery(generation: number): void;
}

function createImplementation(
  ports: ProRoomPlaybackControllerPorts,
  state: ProRoomPlaybackControllerState,
): ProRoomPlaybackImplementation {
  const MAX_CANCELLED_PLAYBACK_TRANSITION_IDS = 64;
  let unregisterLocalTimeline: (() => void) | null = null;
  let unregisterCommandAuthority: (() => void) | null = null;
  let unregisterSystemAudioState: (() => void) | null = null;
  let snapshotPlaybackGeneration = 0;
  let snapshotPlaybackBlocked = false;
  let snapshotPlaybackOwner = createSnapshotPlaybackOwner();
  /**
   * The commit owners a reconciliation pass lends: its own liveness and the
   * restore of its forced heartbeat's snapshot. Every caller of reconcile is an
   * RO-21 pass (runtime.ts), whose liveness the hold for this device's own
   * share turns false.
   */
  const reconciliationCommitOwners = new WeakSet<PlaybackCommitOwner>();
  /**
   * The newest playback revision this device knew at the last press of its own
   * share (holdCatchUpForLocalShare). It holds catch-ups only while RO-21's
   * hold is on, and bounds what a share that replaced the playback settles
   * (settleCheckpointReplacedByShare); the next press replaces it.
   */
  let localSharePressRevision: number | null = null;
  let commandAuthorityGeneration = 0;
  let commandMediaGeneration = 0;
  // Whether the server accepted the last track chosen on this device. A
  // selection the app makes itself says nothing about that choice.
  let selectionAdmitted = false;
  let controlChannelGeneration = 0;
  let controlChannelRecovering = false;
  let commandPlayback: { roomId: string; playback: ProRoomPlaybackCheckpoint } | null = null;
  /** The media this device could not play, until the room moves on or plays it here. */
  let unplayableMedia: Extract<ProPlaybackUserIntent, { kind: 'unavailable' | 'ended' }> | null =
    null;
  let durationReportGeneration = 0;
  let durationReportSequence = 0;
  const durationReports = new Map<
    string,
    { status: 'pending' | 'succeeded' | 'failed'; retryAtMs: number }
  >();
  const durationReportRequests = new Set<AbortController>();
  const clockRequests = new Map<AbortController, number>();
  // The clock recovery after a missed clock wait: a COMMIT's one early
  // heartbeat (retryClockRecovery) and a running restore's one wait for the
  // first clock sample (restoreAtFirstClockSample).
  let clockRecoveryTimer: string | null = null;
  let clockRecoveryRevision = -1;
  let restoreClockWait: object | null = null;
  // One check of the running file against the room at a time (realignDriftedFile).
  let fileDriftCheck: object | null = null;
  let lastFileRealignAtMs = Number.NEGATIVE_INFINITY;
  // The same room was entered again with this device's media still running, and
  // the COMMITs that offer that media the room's first checkpoint.
  let residentMediaKept = false;
  const residentMediaCommits = new WeakSet<ProRoomPlaybackCommitEvent>();
  // Recent participant-local YouTube preparation durations. They only size the
  // planned rejoin lead; media timing itself is never learned from them.
  const localYouTubePreparationSamples: number[] = [];
  let localRejoinUiSequence = 0;
  let publishedTransitionUi: 'idle' | 'shared' | 'realigning' = 'idle';

  function localYouTubeRejoinLeadMs(minimumMs = LOCAL_YOUTUBE_REJOIN_MIN_LEAD_MS): number {
    const observedMs =
      localYouTubePreparationSamples.length > 0
        ? Math.max(...localYouTubePreparationSamples) + LOCAL_YOUTUBE_REJOIN_LEAD_MARGIN_MS
        : LOCAL_YOUTUBE_REJOIN_DEFAULT_LEAD_MS;
    return Math.min(LOCAL_YOUTUBE_REJOIN_MAX_LEAD_MS, Math.max(minimumMs, observedMs));
  }

  function recordLocalYouTubePreparation(durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    localYouTubePreparationSamples.push(durationMs);
    if (localYouTubePreparationSamples.length > LOCAL_YOUTUBE_REJOIN_SAMPLE_LIMIT) {
      localYouTubePreparationSamples.shift();
    }
  }

  function positionAtServerTime(playback: ProRoomPlaybackCheckpoint, serverTimeMs: number): number {
    return playback.state === 'playing'
      ? playback.positionSeconds + Math.max(0, serverTimeMs - playback.updatedAtMs) / 1_000
      : playback.positionSeconds;
  }

  /**
   * A running YouTube checkpoint whose instant is already (nearly) past would
   * otherwise prepare its stale anchor and seek far ahead while releasing at
   * once. Plan a participant-local instant instead and settle at its position.
   */
  function planLateYouTubeRelease(
    event: ProRoomPlaybackCommitEvent,
    clock: ProRoomClockSnapshot | null,
  ): { executeAtMs: number } | null {
    const playback = event.playback;
    if (
      playback.state !== 'playing' ||
      playback.youtubeVideoId === null ||
      !clock ||
      !isProRoomClockSnapshotCurrent(clock)
    ) {
      return null;
    }
    const nowMs = Date.now() + clock.offsetMs;
    if (event.executeAtMs - nowMs >= LATE_YOUTUBE_COMMIT_THRESHOLD_MS) return null;
    return { executeAtMs: nowMs + localYouTubeRejoinLeadMs(LATE_YOUTUBE_COMMIT_LEAD_MS) };
  }

  /** Commit timing for a planned late release, or null once the plan has overrun. */
  function plannedLateYouTubeTiming(
    playback: ProRoomPlaybackCheckpoint,
    plan: { executeAtMs: number },
    clock: ProRoomClockSnapshot,
  ): ReturnType<typeof playbackCommitTiming> | null {
    const remainingMs = plan.executeAtMs - (Date.now() + clock.offsetMs);
    if (remainingMs < LOCAL_YOUTUBE_REJOIN_MIN_RELEASE_MS) return null;
    return {
      positionSeconds: positionAtServerTime(playback, plan.executeAtMs),
      scheduleDelayMs: remainingMs,
      signedDelayMs: remainingMs,
      timingMode: 'scheduled-control',
    };
  }

  function cancelClockRequests(beforeRevision = Number.POSITIVE_INFINITY): void {
    for (const [controller, revision] of clockRequests) {
      if (revision < beforeRevision) controller.abort();
    }
    if (clockRecoveryTimer !== null) clearManagedTimer(clockRecoveryTimer);
    clockRecoveryTimer = null;
  }

  async function acquirePlaybackClock(input: {
    revision: number;
    purpose: 'prepare' | 'commit' | 'restore' | 'reconcile';
    isCurrent: () => boolean;
    timeoutMs: number;
    fresh?: boolean;
    serverDeadlineAtMs?: number;
    signal?: AbortSignal;
    prepareTiming?: {
      readonly acceptedAtMonotonicMs: number;
      readonly mediaSettled: () => boolean;
    };
  }): Promise<ProRoomClockSnapshot | null> {
    if (!input.isCurrent()) return null;
    const linked = createRoomLinkedAbortController(ports.getRoomAbortSignal());
    const abort = () => linked.controller.abort();
    if (input.signal?.aborted) abort();
    else input.signal?.addEventListener('abort', abort, { once: true });
    clockRequests.set(linked.controller, input.revision);
    try {
      const clock = await acquireProRoomServerClock({
        timeoutMs: input.timeoutMs,
        signal: linked.controller.signal,
        fresh: input.fresh,
        serverDeadlineAtMs: input.serverDeadlineAtMs,
      });
      const valid =
        !linked.controller.signal.aborted &&
        input.isCurrent() &&
        clock !== null &&
        isProRoomClockSnapshotCurrent(clock);
      recordProStartObservation('playback-clock', {
        purpose: input.purpose,
        revision: input.revision,
        outcome: valid
          ? 'selected'
          : linked.controller.signal.aborted
            ? 'aborted'
            : clock
              ? 'stale'
              : getProRoomServerClockDiagnostics().connected
                ? 'timeout'
                : 'disconnected',
        sampleId: clock?.sampleId ?? null,
        generation: clock?.generation ?? null,
        offsetMs: clock?.offsetMs ?? null,
        rttMs: clock?.rttMs ?? null,
        sampledAtMs: clock?.sampledAtMs ?? null,
        ...(input.prepareTiming
          ? {
              elapsedMs: performance.now() - input.prepareTiming.acceptedAtMonotonicMs,
              mediaSettled: input.prepareTiming.mediaSettled(),
            }
          : {}),
      });
      return valid ? clock : null;
    } finally {
      input.signal?.removeEventListener('abort', abort);
      linked.detach();
      clockRequests.delete(linked.controller);
    }
  }

  function retryClockRecovery(revision: number, isCurrent: () => boolean): void {
    if (clockRecoveryRevision === revision || !isCurrent()) return;
    clockRecoveryRevision = revision;
    clockRecoveryTimer = `pro-playback-clock-recovery-${++clockRecoveryTimerSequence}`;
    setManagedTimer(
      clockRecoveryTimer,
      () => {
        clockRecoveryTimer = null;
        if (!isCurrent()) return;
        recordProStartObservation('playback-clock-retry', { revision, outcome: 'retry' });
        // The regular heartbeat remains the bounded long-term recovery path.
        // One early retry must not turn an unavailable clock into an HTTP loop.
        void ports.runHeartbeat(true).catch((error) => {
          log.warn('[PRO Playback] Clock recovery heartbeat failed', error);
        });
      },
      250,
    );
  }

  /**
   * A running restore whose own clock wait missed (restorePersistedPlayback)
   * is owed to the first clock sample the connection already scheduled (its
   * opening burst or its 30 s refresh). Before, it waited for the next
   * presence heartbeat, so a device entering a playing room stayed silent up
   * to 15 s (found after 9.0.852). The wait is passive and sends no request;
   * only one runs, since it restores whatever the canonical snapshot holds at
   * that sample, as the next heartbeat would. It ends at the sample, at the
   * clock's longest passive wait, or when cancelClockRequests ends it (a newer
   * revision, a channel recovery, a room change or a stop).
   */
  function restoreAtFirstClockSample(revision: number, isCurrent: () => boolean): void {
    if (restoreClockWait !== null || !isCurrent()) return;
    const wait = {};
    restoreClockWait = wait;
    const settle = (clock: ProRoomClockSnapshot | null): void => {
      if (restoreClockWait !== wait) return;
      restoreClockWait = null;
      const snapshot = ports.getCanonicalSnapshot();
      if (!clock || !snapshot || !isCurrent()) return;
      recordProStartObservation('playback-clock-retry', {
        revision,
        purpose: 'restore',
        outcome: 'retry',
      });
      void restorePersistedPlayback(snapshot).catch((error) => {
        log.warn('[PRO Playback] Restore at the first clock sample failed', error);
      });
    };
    void acquirePlaybackClock({
      revision,
      purpose: 'restore',
      isCurrent,
      timeoutMs: PRO_ROOM_CLOCK_WAIT_MAX_MS,
    }).then(settle, () => settle(null));
  }

  function resetDurationReports(): void {
    durationReportGeneration += 1;
    durationReports.clear();
    for (const controller of durationReportRequests) controller.abort();
    durationReportRequests.clear();
  }

  /** Capture the immutable source before decoding, never infer it from the next song. */
  function captureFileDurationReporter(
    request: Pick<ProPlaybackPrepareRequest, 'authority' | 'queueItemId'>,
    isCurrent: () => boolean,
  ): (result: ProPlaybackPrepareResult) => void {
    if (!ports.reportMediaDuration) return () => undefined;
    const snapshot = ports.getPlaylistSnapshot() ?? ports.getCanonicalSnapshot();
    const item = snapshot?.playlist.find(
      (candidate) => candidate.queueItemId === request.queueItemId,
    );
    const lease = ports.capturePlaylistLease();
    const context = getState('room.context');
    const source = item?.source;
    if (
      !lease ||
      source?.kind !== 'pro-r2' ||
      context.kind !== 'pro' ||
      context.roomId !== request.authority.roomId ||
      context.epoch !== request.authority.roomEpoch ||
      !context.capabilities.includes('playback.control') ||
      snapshot?.roomCode !== context.roomId ||
      lease.roomCode !== context.roomId
    )
      return () => undefined;
    const captured = {
      code: context.roomId,
      assetId: source.assetId,
      assetVersion: source.version,
      byteLength: source.byteLength,
    };
    const epoch = context.epoch;
    const generation = durationReportGeneration;
    const roomSignal = ports.getRoomAbortSignal();
    const stillCurrent = () => {
      const currentContext = getState('room.context');
      const currentSnapshot = ports.getPlaylistSnapshot() ?? ports.getCanonicalSnapshot();
      const currentSource = currentSnapshot?.playlist.find(
        (candidate) => candidate.queueItemId === request.queueItemId,
      )?.source;
      return (
        isCurrent() &&
        ports.isActive() &&
        !roomSignal?.aborted &&
        generation === durationReportGeneration &&
        ports.isPlaylistLeaseCurrent(lease) &&
        currentContext.kind === 'pro' &&
        currentContext.roomId === captured.code &&
        currentContext.epoch === epoch &&
        currentContext.capabilities.includes('playback.control') &&
        currentSnapshot?.roomCode === captured.code &&
        currentSource?.kind === 'pro-r2' &&
        currentSource.assetId === captured.assetId &&
        currentSource.version === captured.assetVersion &&
        currentSource.byteLength === captured.byteLength
      );
    };
    return (result) => {
      if (
        result.status !== 'ready' ||
        result.mediaKind !== 'file' ||
        result.queueItemId !== request.queueItemId ||
        result.authority.roomId !== captured.code ||
        result.authority.roomEpoch !== epoch ||
        result.authority.basePlaybackRevision !== request.authority.basePlaybackRevision ||
        result.authority.transitionId !== request.authority.transitionId ||
        result.durationSeconds === null ||
        !Number.isFinite(result.durationSeconds) ||
        result.durationSeconds <= 0 ||
        result.durationSeconds > PRO_ROOM_MEDIA_MAX_DURATION_SECONDS ||
        !stillCurrent()
      )
        return;
      const input = { ...captured, durationSeconds: result.durationSeconds };
      const key = JSON.stringify(input);
      const previous = durationReports.get(key);
      if (previous && (previous.status !== 'failed' || previous.retryAtMs > Date.now())) return;
      if (durationReportRequests.size >= MEDIA_DURATION_REPORT_CACHE_SIZE) return;
      const entry = { status: 'pending' as 'pending' | 'succeeded' | 'failed', retryAtMs: 0 };
      durationReports.delete(key);
      durationReports.set(key, entry);
      while (durationReports.size > MEDIA_DURATION_REPORT_CACHE_SIZE) {
        const oldest = durationReports.keys().next().value;
        if (oldest === undefined) break;
        durationReports.delete(oldest);
      }
      const linked = createRoomLinkedAbortController(roomSignal);
      durationReportRequests.add(linked.controller);
      const signal = linked.controller.signal;
      const timer = `pro-file-duration-report-${++durationReportSequence}`;
      let onAbort: () => void = () => undefined;
      const aborted = new Promise<false>((resolve) => {
        onAbort = () => resolve(false);
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      });
      setManagedTimer(timer, () => linked.controller.abort(), MEDIA_DURATION_REPORT_TIMEOUT_MS);
      // Metadata must never delay a media commit or turn a working renderer
      // into a failed one. Retry only on a later preparation after backoff.
      void (async () => {
        let success = false;
        try {
          if (!signal.aborted && stillCurrent()) {
            success = await Promise.race([
              ports.reportMediaDuration!(input, signal).then(() => true),
              aborted,
            ]);
          }
        } catch {
          // A failed report waits for the retry backoff like any other.
        } finally {
          clearManagedTimer(timer);
          signal.removeEventListener('abort', onAbort);
          linked.detach();
          durationReportRequests.delete(linked.controller);
          if (generation === durationReportGeneration && durationReports.get(key) === entry) {
            entry.status = success && !signal.aborted ? 'succeeded' : 'failed';
            entry.retryAtMs = Date.now() + MEDIA_DURATION_REPORT_RETRY_MS;
          }
        }
      })().catch(() => undefined);
    };
  }

  function prepareWithDurationReport(
    request: Readonly<ProPlaybackPrepareRequest>,
    isCurrent: () => boolean,
    prepare = prepareProPlaybackAuthority,
  ): Promise<ProPlaybackPrepareResult> {
    const report = captureFileDurationReporter(request, isCurrent);
    return prepare(request).then((result) => {
      // Optional metadata reporting cannot fail a successful preparation.
      try {
        report(result);
      } catch (error) {
        log.warn('[PRO Playback] Could not report decoded file duration', error);
      }
      return result;
    });
  }

  function createSnapshotPlaybackOwner(): PlaybackCommitOwner {
    const generation = snapshotPlaybackGeneration;
    return () => generation === snapshotPlaybackGeneration && !snapshotPlaybackBlocked;
  }

  function invalidateSnapshotPlaybackOwner(): void {
    snapshotPlaybackGeneration += 1;
    snapshotPlaybackOwner = createSnapshotPlaybackOwner();
  }

  function observeSystemAudioOwnership(
    view: Pick<ProRoomSystemAudioViewState, 'roomCode' | 'phase' | 'initialized'>,
  ): void {
    const context = getState('room.context');
    if (context.kind !== 'pro' || view.roomCode !== context.roomId) return;
    // The persisted checkpoint describes playback underneath a live share.
    // Retire already-waiting restores as well as new heartbeat restores. Keep
    // that fence through publisher recovery (live -> preparing -> live/idle).
    const blocked =
      view.phase === 'live'
        ? true
        : view.initialized && view.phase === 'idle'
          ? false
          : snapshotPlaybackBlocked;
    if (blocked === snapshotPlaybackBlocked) return;
    snapshotPlaybackBlocked = blocked;
    invalidateSnapshotPlaybackOwner();
  }

  function isSystemAudioShared(): boolean {
    return (
      snapshotPlaybackBlocked ||
      getProSystemAudioViewState().phase !== 'idle' ||
      ports.holdsCheckpointReapply?.() === true
    );
  }

  function rememberCommandPlayback(roomId: string, playback: ProRoomPlaybackCheckpoint): void {
    const previous = commandPlayback;
    if (
      previous?.roomId === roomId &&
      previous.playback.coordinatorEpoch === playback.coordinatorEpoch &&
      previous.playback.revision >= playback.revision
    )
      return;
    if (
      previous?.roomId !== roomId ||
      previous.playback.coordinatorEpoch !== playback.coordinatorEpoch ||
      previous.playback.queueItemId !== playback.queueItemId ||
      previous.playback.youtubeSubIndex !== playback.youtubeSubIndex ||
      previous.playback.youtubeVideoId !== playback.youtubeVideoId
    )
      commandMediaGeneration += 1;
    commandPlayback = { roomId, playback };
  }

  /** Every device reports a file that it cannot open; the rest needs playback control. */
  function mayReportOrControl(intent: Readonly<ProPlaybackUserIntent>): boolean {
    return (
      getState('room.context').capabilities.includes('playback.control') ||
      (intent.kind === 'unavailable' && intent.mediaKind === 'file')
    );
  }

  function isUnplayableMedia(playback: ProRoomPlaybackCheckpoint | null): boolean {
    return (
      unplayableMedia !== null &&
      playback !== null &&
      unplayableMedia.roomEpoch === playback.coordinatorEpoch &&
      unplayableMedia.queueItemId === playback.queueItemId &&
      (unplayableMedia.youtubeSubIndex ?? null) === playback.youtubeSubIndex &&
      (unplayableMedia.youtubeVideoId ?? null) === playback.youtubeVideoId
    );
  }

  /**
   * Tell the room that the media it plays did not start here. A device usually
   * finds out while the room still prepares that media, or while it is paused.
   * So the report waits for the COMMIT that plays it and names that revision:
   * a late one never passes over a newer track.
   */
  function reportUnplayableMedia(): Promise<void> {
    const playback = getCommandPlayback();
    const report = unplayableMedia;
    if (!report || playback?.state !== 'playing' || !isUnplayableMedia(playback)) {
      return Promise.resolve();
    }
    const commandGeneration = state.commandGeneration;
    // The room may already be on its way to the next track.
    const canSubmit = (): boolean =>
      commandGeneration === state.commandGeneration && getPendingServerTransition() === null;
    const submit = () => submitPlaybackIntent(report, playback.revision, canSubmit);
    const operation = state.commandTail.then(submit, submit);
    state.commandTail = operation.catch(() => undefined);
    return operation;
  }

  /** The room plays media that did not start here. */
  function reportUnappliedPlayback(
    playback: ProRoomPlaybackCheckpoint,
    reason: ProPlaybackCommitResult['reason'],
  ): void {
    const { roomId, epoch } = getState('room.context');
    if (reason === 'device-unavailable' && roomId && playback.queueItemId) {
      unplayableMedia = {
        kind: 'unavailable',
        roomId,
        roomEpoch: epoch,
        queueItemId: playback.queueItemId,
        positionSeconds: 0,
        observedPlaybackRevision: playback.revision,
        observedPositionSeconds: 0,
        durationSeconds: null,
        mediaKind: 'file',
      };
    }
    void reportUnplayableMedia().catch((error) => {
      log.warn('[PRO Playback] Could not report unplayable media', error);
    });
  }

  /** After Previous the room passes over a video backwards, and no next track follows. */
  function leadsToNextTrack(
    failed: Extract<ProPlaybackUserIntent, { kind: 'unavailable' | 'ended' }>,
    target: ProRoomPlaybackCheckpoint,
  ): boolean {
    if (target.queueItemId !== failed.queueItemId) {
      const order = ports.getQueueOrder?.() ?? [];
      return target.queueItemId === (order[order.indexOf(failed.queueItemId) + 1] ?? order[0]);
    }
    // Only the server knows the order of the videos of a row while shuffle is on.
    return (
      getState('playlist.isShuffle') ||
      (target.youtubeSubIndex ?? 0) > (failed.youtubeSubIndex ?? 0)
    );
  }

  function getCommandPlayback(): ProRoomPlaybackCheckpoint | null {
    const snapshot = ports.getCanonicalSnapshot();
    if (snapshot) rememberCommandPlayback(snapshot.roomCode, snapshot.playback);
    const context = getState('room.context');
    return commandPlayback?.roomId === context.roomId &&
      commandPlayback.playback.coordinatorEpoch === context.epoch
      ? commandPlayback.playback
      : null;
  }

  /** The start the server is preparing, from its PREPARE until its COMMIT. */
  function getPendingServerTransition(): ProRoomPlaybackPrepareEvent | null {
    const transition = state.activeTransition;
    const event = transition && !transition.commitReceived ? transition.event : null;
    const committedRevision = Math.max(
      state.highestKnownRevision,
      ports.getCanonicalSnapshot()?.playback.revision ?? 0,
    );
    return event?.basePlaybackRevision === committedRevision ? event : null;
  }

  /** The room's position in an item this device is still preparing; null once it has applied it. */
  function readTargetPosition(queueItemId: QueueItemId): number | null {
    const pending = getPendingServerTransition();
    const playback = pending?.target ?? getCommandPlayback();
    if (playback?.queueItemId !== queueItemId) return null;
    if (pending) return playback.positionSeconds;
    if (playback.revision <= state.lastAppliedRevision) return null;
    if (playback.state !== 'playing') return playback.positionSeconds;
    return (
      playback.positionSeconds + Math.max(0, getProRoomServerNow() - playback.updatedAtMs) / 1_000
    );
  }

  function samePlaybackMedia(
    left: ProRoomPlaybackCheckpoint,
    right: ProRoomPlaybackCheckpoint,
  ): boolean {
    return (
      left.queueItemId === right.queueItemId &&
      left.youtubeSubIndex === right.youtubeSubIndex &&
      left.youtubeVideoId === right.youtubeVideoId
    );
  }

  /**
   * The room ended its epoch while this device stayed (a password change that
   * makes everyone else rejoin): the checkpoint it applied last has a new
   * number and nothing else.
   */
  function isAppliedCheckpointInNewEpoch(playback: ProRoomPlaybackCheckpoint): boolean {
    const applied = state.lastAppliedCheckpoint;
    return (
      applied !== null &&
      applied.revision === state.lastAppliedRevision &&
      applied.coordinatorEpoch !== playback.coordinatorEpoch &&
      applied.state === playback.state &&
      applied.positionSeconds === playback.positionSeconds &&
      applied.updatedAtMs === playback.updatedAtMs &&
      samePlaybackMedia(applied, playback)
    );
  }
  const canonicalPlaybackCommitOwner: PlaybackCommitOwner = () => true;
  const defaultPlaybackReconciliationIdentity = {};
  const defaultPlaybackReconciliationOwner: ProRoomPlaybackReconciliationLiveness = {
    identity: defaultPlaybackReconciliationIdentity,
    isCurrent: () => true,
  };

  function isTerminalSessionError(error: unknown): error is ProRoomApiError {
    return (
      error instanceof ProRoomApiError &&
      (error.code === 'SESSION_REQUIRED' ||
        error.code === 'PRESENCE_SUPERSEDED' ||
        isProRoomClosed(error))
    );
  }

  /** Tell the screen only when what it has to show changes. */
  function publishPlaybackTransitionUi(): void {
    const ids = [...state.transitionUiIds];
    const loading = ids.length > 0;
    // Every other wait is for a start that the room itself is making.
    const realigning = loading && ids.every((id) => id.startsWith(LOCAL_REALIGNMENT_UI_PREFIX));
    const next = loading ? (realigning ? 'realigning' : 'shared') : 'idle';
    if (next === publishedTransitionUi) return;
    publishedTransitionUi = next;
    bus.emit('pro-playback:transition-loading', loading, realigning);
  }

  function beginPlaybackTransitionUi(transitionId: string): void {
    state.transitionUiIds.add(transitionId);
    publishPlaybackTransitionUi();
  }

  function replacePlaybackTransitionUi(previousTransitionId: string, transitionId: string): void {
    state.transitionUiIds.delete(previousTransitionId);
    state.transitionUiIds.add(transitionId);
    publishPlaybackTransitionUi();
  }

  function settlePlaybackTransitionUi(transitionId: string): void {
    if (state.transitionUiIds.delete(transitionId)) publishPlaybackTransitionUi();
  }

  function resetPlaybackTransitionUi(): void {
    state.transitionUiIds.clear();
    publishPlaybackTransitionUi();
  }

  function trackLocalPlaybackUiControl(
    intent: Readonly<ProPlaybackUserIntent>,
    expectedPlaybackRevision: number,
  ): PendingLocalPlaybackUiControl | null {
    const token = intent.clientUiControlToken;
    if (!Number.isSafeInteger(token) || !token || token < 0) return null;
    const pending = {
      token,
      roomCode: intent.roomId,
      roomEpoch: intent.roomEpoch,
      expectedPlaybackRevision,
      admitted: false,
      transitionId: undefined,
    };
    state.pendingLocalUiControls.set(token, pending);
    return pending;
  }

  function settleLocalPlaybackUiControl(
    pending: PendingLocalPlaybackUiControl | null,
    status: 'applied' | 'failed' | 'superseded',
    positionSeconds?: number,
  ): void {
    if (!pending) return;
    state.pendingLocalUiControls.delete(pending.token);
    settleProPlaybackUiControl(pending.token, status, positionSeconds);
  }

  function settleLocalPlaybackUiControlsThrough(
    roomCode: string,
    roomEpoch: number,
    playbackRevision: number,
    positionSeconds?: number,
  ): void {
    for (const pending of state.pendingLocalUiControls.values()) {
      if (pending.roomCode !== roomCode || pending.roomEpoch !== roomEpoch) continue;
      if (!pending.admitted) continue;
      if (pending.expectedPlaybackRevision > playbackRevision) continue;
      settleLocalPlaybackUiControl(
        pending,
        pending.expectedPlaybackRevision === playbackRevision ? 'applied' : 'superseded',
        positionSeconds,
      );
    }
  }

  function settleLocalPlaybackUiControlByTransition(
    transitionId: string,
    status: 'failed' | 'superseded',
  ): void {
    for (const pending of state.pendingLocalUiControls.values()) {
      if (pending.admitted && pending.transitionId === transitionId) {
        settleLocalPlaybackUiControl(pending, status);
      }
    }
  }

  function bindAdmittedLocalPlaybackUiControl(
    pending: PendingLocalPlaybackUiControl | null,
    expectedPlaybackRevision: number,
    transitionId: string | null,
  ): void {
    if (!pending) return;
    pending.expectedPlaybackRevision = expectedPlaybackRevision;
    pending.transitionId = transitionId;
    pending.admitted = true;
    refreshProPlaybackUiControlTimeout(pending.token);
    const checkpoint = state.lastAppliedUiCheckpoint;
    if (
      checkpoint &&
      checkpoint.roomCode === pending.roomCode &&
      checkpoint.roomEpoch === pending.roomEpoch &&
      checkpoint.revision >= pending.expectedPlaybackRevision
    ) {
      settleLocalPlaybackUiControl(
        pending,
        checkpoint.revision === pending.expectedPlaybackRevision ? 'applied' : 'superseded',
        checkpoint.positionSeconds,
      );
    }
  }

  function failLocalPlaybackUiControlsForRevision(
    roomCode: string,
    roomEpoch: number,
    playbackRevision: number,
  ): void {
    for (const pending of state.pendingLocalUiControls.values()) {
      if (
        pending.roomCode === roomCode &&
        pending.roomEpoch === roomEpoch &&
        pending.admitted &&
        pending.expectedPlaybackRevision === playbackRevision
      ) {
        settleLocalPlaybackUiControl(pending, 'failed');
      }
    }
  }

  function clearLocalPlaybackUiControls(): void {
    for (const pending of state.pendingLocalUiControls.values()) {
      settleLocalPlaybackUiControl(pending, 'failed');
    }
    state.pendingLocalUiControls.clear();
    state.cancelledTransitionIds.clear();
    state.lastAppliedUiCheckpoint = null;
  }

  function rememberCancelledPlaybackTransition(transitionId: string): void {
    state.cancelledTransitionIds.add(transitionId);
    while (state.cancelledTransitionIds.size > MAX_CANCELLED_PLAYBACK_TRANSITION_IDS) {
      const oldest = state.cancelledTransitionIds.values().next().value as string | undefined;
      if (!oldest) break;
      state.cancelledTransitionIds.delete(oldest);
    }
  }

  function createRoomLinkedAbortController(parent?: AbortSignal): {
    controller: AbortController;
    detach: () => void;
  } {
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    if (parent?.aborted) controller.abort();
    else parent?.addEventListener('abort', abort, { once: true });
    return {
      controller,
      detach: () => parent?.removeEventListener('abort', abort),
    };
  }

  async function executePlaybackCommandWithRecovery(
    input: Parameters<ProRoomApiClient['executePlaybackCommand']>[0],
    canRetry: () => boolean,
  ): Promise<ProRoomPlaybackCommandResult> {
    const roomSignal = ports.getRoomAbortSignal();
    let lastError: unknown = new ProRoomApiError('NETWORK_ERROR');

    // Playback commands already carry an idempotency key. One bounded replay
    // recovers the important "server committed, response was lost" case without
    // ever applying the command twice or leaving the serialized control queue
    // behind a fetch that can remain pending forever. The room keeps the
    // command's receipt for these attempts (RO-53); a frozen page's late
    // attempt is fenced by the playback revision instead.
    for (let attempt = 0; attempt < PRO_ROOM_PLAYBACK_COMMAND_ATTEMPTS; attempt += 1) {
      const linked = createRoomLinkedAbortController(roomSignal);
      const timeoutTimer = `pro-playback-command-request-timeout-${++state.commandRequestSequence}`;
      let timedOut = false;
      setManagedTimer(
        timeoutTimer,
        () => {
          timedOut = true;
          linked.controller.abort();
        },
        PRO_ROOM_PLAYBACK_COMMAND_REQUEST_TIMEOUT_MS,
      );
      try {
        return await ports.executePlaybackCommand(input, linked.controller.signal);
      } catch (error) {
        // This attempt's own timeout is a request without an answer too.
        lastError =
          timedOut && error instanceof ProRoomApiError && error.code === 'ABORTED'
            ? new ProRoomApiError('NETWORK_ERROR')
            : error;
        if (
          !isProRoomUnreachable(lastError) ||
          attempt + 1 >= PRO_ROOM_PLAYBACK_COMMAND_ATTEMPTS ||
          roomSignal?.aborted ||
          !canRetry()
        ) {
          throw lastError;
        }
      } finally {
        clearManagedTimer(timeoutTimer);
        linked.detach();
      }
    }

    throw lastError;
  }

  function serverNowForFrame(serverTimeMs: number, receivedAtMs: number): number {
    return isProRoomServerClockCalibrated()
      ? getProRoomServerNow()
      : serverTimeMs + Math.max(0, Date.now() - receivedAtMs);
  }

  function playbackAuthorityFor(
    roomCode: string,
    roomEpoch: number,
    playbackRevision: number,
    transitionId: string | null,
  ): ProPlaybackAuthorityToken {
    return createProPlaybackAuthorityToken({
      roomId: roomCode,
      roomEpoch,
      basePlaybackRevision: Math.max(0, playbackRevision - 1),
      transitionId,
    });
  }

  function playbackPrepareRequest(
    authority: ProPlaybackAuthorityToken,
    playback: ProRoomPlaybackCheckpoint,
    latePlan: { executeAtMs: number } | null = null,
  ) {
    if (!playback.queueItemId) return null;
    return {
      authority,
      queueItemId: playback.queueItemId,
      positionSeconds: latePlan
        ? positionAtServerTime(playback, latePlan.executeAtMs)
        : playback.positionSeconds,
      state: playback.state === 'paused' ? ('paused' as const) : ('playing' as const),
      youtubeSubIndex: playback.youtubeSubIndex,
      youtubeVideoId: playback.youtubeVideoId,
    } as const;
  }

  /** The start `playback` makes in a room at `basePlaybackRevision`; undefined when paused. */
  function roomStartOf(
    playback: ProRoomPlaybackCheckpoint,
    timingMode: ProPlaybackTimingMode | undefined,
    basePlaybackRevision: number,
  ): ProPlaybackRoomStart | undefined {
    if (playback.state !== 'playing') return undefined;
    // Every selection is a zero-start, also one that names a later position.
    const fresh =
      timingMode === 'zero-start' && playback.positionSeconds <= YOUTUBE_FRESH_START_MAX_SEC;
    return { kind: fresh ? 'fresh' : 'continue', basePlaybackRevision };
  }

  function sameServerTransition(
    activeTransition: typeof state.activeTransition,
    event: ProRoomPlaybackPrepareEvent,
  ): boolean {
    return !!(
      activeTransition &&
      activeTransition.event.transitionId === event.transitionId &&
      activeTransition.event.basePlaybackRevision === event.basePlaybackRevision
    );
  }

  function reportPlaybackPreparation(transition: NonNullable<typeof state.activeTransition>): void {
    if (transition.readyReportStarted) return;
    transition.readyReportStarted = true;
    void transition.preparation
      .then(async ({ media: result, clock }) => {
        if (state.activeTransition !== transition || transition.commitReceived) return;
        const status =
          result.status === 'ready' &&
          clock &&
          isProRoomClockSnapshotCurrent(clock) &&
          Date.now() + clock.offsetMs <= transition.event.deadlineAtMs
            ? 'ready'
            : 'failed';
        try {
          const outcome = await ports.reportPlaybackTransitionReady({
            code: transition.authority.roomId,
            transitionId: transition.event.transitionId,
            basePlaybackRevision: transition.event.basePlaybackRevision,
            status,
            ...(status === 'ready' &&
            result.status === 'ready' &&
            result.mediaKind === 'file' &&
            getState('room.context').capabilities.includes('playback.control') &&
            result.durationSeconds !== null &&
            Number.isFinite(result.durationSeconds) &&
            result.durationSeconds > 0
              ? { durationSeconds: result.durationSeconds }
              : {}),
          });
          // A lost WebSocket COMMIT is recovered from the canonical snapshot.
          if (outcome === 'committed') {
            ports.runHeartbeat(true).catch((error) => {
              log.warn('[PRO Playback] Post-COMMIT heartbeat failed', error);
            });
          }
        } catch (error) {
          if (
            error instanceof ProRoomApiError &&
            (error.code === 'PLAYBACK_TRANSITION_NOT_FOUND' ||
              error.code === 'PLAYBACK_TRANSITION_STALE' ||
              error.code === 'PLAYBACK_TRANSITION_NOT_IN_COHORT')
          ) {
            return;
          }
          log.warn('[PRO Playback] Could not report participant readiness', error);
        }
      })
      .catch((error) => {
        log.warn('[PRO Playback] Participant preparation failed unexpectedly', error);
      });
  }

  function hasProjectedQueueItem(queueItemId: QueueItemId): boolean {
    return getState('playlist.items').some((item) => item.queueItemId === queueItemId);
  }

  function supersededPlaybackPreparation(
    request: NonNullable<ReturnType<typeof playbackPrepareRequest>>,
  ): ProPlaybackPrepareResult {
    return {
      status: 'superseded',
      authority: request.authority,
      queueItemId: request.queueItemId,
      reason: 'superseded',
    };
  }

  async function preparePlaybackAfterPlaylistHydration(
    request: NonNullable<ReturnType<typeof playbackPrepareRequest>>,
    event: ProRoomPlaybackPrepareEvent,
    receivedAtMs: number,
    signal: AbortSignal,
    isCurrent: () => boolean,
  ): Promise<ProPlaybackPrepareResult> {
    const prepareWithRemainingBudget = () =>
      prepareWithDurationReport(
        {
          ...request,
          prepareBudgetMs: Math.max(
            0,
            event.deadlineAtMs - serverNowForFrame(event.serverTimeMs, receivedAtMs),
          ),
          roomStart: roomStartOf(event.target, event.timingMode, event.basePlaybackRevision),
        },
        isCurrent,
      );
    if (hasProjectedQueueItem(request.queueItemId)) {
      return prepareWithRemainingBudget();
    }

    // BOT/developer add+play can legitimately deliver PREPARE before the
    // invalidation heartbeat has projected the newly-created queue row. Request
    // one authoritative follow-up and resume as soon as playlist projection is
    // complete; effects, queue-mode, and system-audio refreshes deliberately stay
    // outside this media-critical wait.
    const remainingWindowMs = Math.max(
      0,
      event.deadlineAtMs - serverNowForFrame(event.serverTimeMs, receivedAtMs),
    );
    const hydrationWaitMs = Math.max(
      0,
      Math.min(
        PLAYLIST_HYDRATION_MAX_WAIT_MS,
        remainingWindowMs - PLAYLIST_HYDRATION_PREPARE_RESERVE_MS,
      ),
    );

    if (hydrationWaitMs > 0 && !signal.aborted) {
      await new Promise<void>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let unsubscribeProjection: (() => void) | null = null;
        const settle = () => {
          if (settled) return;
          settled = true;
          unsubscribeProjection?.();
          signal.removeEventListener('abort', settle);
          if (timer !== null) clearTimeout(timer);
          resolve();
        };
        const onProjection = () => {
          if (hasProjectedQueueItem(request.queueItemId)) settle();
        };
        unsubscribeProjection = ports.subscribePlaylistProjection(onProjection);
        signal.addEventListener('abort', settle, { once: true });
        timer = globalThis.setTimeout(settle, hydrationWaitMs);

        // Close the registration race before starting/joining the heartbeat. A
        // forced follow-up guarantees that an older in-flight snapshot cannot be
        // the final reconciliation attempt.
        onProjection();
        if (!settled) {
          void ports.runHeartbeat(true, true).then(settle, (error) => {
            log.warn('[PRO Playback] Playlist hydration failed', error);
            settle();
          });
        }
      });
    }
    if (!isCurrent()) return supersededPlaybackPreparation(request);

    // If the canonical row is still absent, use the ordinary media endpoint so
    // it reports one bounded missing-track failure through the existing READY
    // protocol. Never spin or extend the server's three-second rendezvous gate.
    return prepareWithRemainingBudget();
  }

  function acceptPlaybackPrepare(
    event: ProRoomPlaybackPrepareEvent,
    receivedAtMs = Date.now(),
  ): void {
    if (state.cancelledTransitionIds.has(event.transitionId)) {
      settleLocalPlaybackUiControlByTransition(event.transitionId, 'superseded');
      return;
    }
    const context = getState('room.context');
    if (
      !ports.isActive() ||
      context.kind !== 'pro' ||
      !context.roomId ||
      event.target.coordinatorEpoch !== context.epoch ||
      event.target.revision !== event.basePlaybackRevision + 1 ||
      event.target.state === 'idle' ||
      !event.target.queueItemId ||
      event.basePlaybackRevision < state.highestKnownRevision
    ) {
      return;
    }
    if (sameServerTransition(state.activeTransition, event)) return;
    state.cancelledCheckpointRecovery = null;

    const replaced = state.activeTransition;
    const replacedTransitionId = replaced?.event.transitionId ?? null;
    if (replaced) {
      settleLocalPlaybackUiControlByTransition(replaced.event.transitionId, 'superseded');
      cancelProPlaybackPreparation(replaced.authority);
    }
    // Ends the clock waits of the work this PREPARE replaces: an older
    // revision's (a reconciliation, a restore, a COMMIT) and the replaced
    // PREPARE's own. It runs once this PREPARE's READY round is open, so a round
    // still open for that work carries on for this PREPARE instead of closing
    // with its last waiter and leaving this PREPARE a new burst.
    const endReplacedClockWaits = (): void => {
      cancelClockRequests(event.target.revision);
      replaced?.clockAbort.abort();
    };
    const authority = createProPlaybackAuthorityToken({
      roomId: context.roomId,
      roomEpoch: context.epoch,
      basePlaybackRevision: event.basePlaybackRevision,
      transitionId: event.transitionId,
    });
    const request = playbackPrepareRequest(authority, event.target);
    if (!request) {
      // Unreachable today (validation requires target.queueItemId); keeps today's effects.
      endReplacedClockWaits();
      return;
    }
    const clockAbort = new AbortController();
    const isCurrent = () =>
      state.activeTransition?.authority === authority && !clockAbort.signal.aborted;
    // The READY clock wait ends with the transition (clockAbort) or as soon as
    // its media cannot play. clockAbort itself also tells queue projection that
    // the transition is over (resolveProjectedQueueItemId), so media that cannot
    // play must not abort it.
    const readyClockAbort = new AbortController();
    clockAbort.signal.addEventListener('abort', () => readyClockAbort.abort(), { once: true });
    const acceptedAtMonotonicMs = performance.now();
    let mediaSettled = false;
    // Settles with the READY decision once the round opens below.
    let settleReadyClock!: (clock: Promise<ProRoomClockSnapshot | null>) => void;
    const readyClock = new Promise<ProRoomClockSnapshot | null>((resolve) => {
      settleReadyClock = resolve;
    }).then((clock) => {
      if (state.activeTransition?.authority === authority) {
        state.activeTransition.clockSnapshot = clock;
      }
      return clock;
    });
    // Nothing awaits it once its media cannot play; a ready media still sees a rejection.
    void readyClock.catch(() => undefined);
    const mediaPreparation = preparePlaybackAfterPlaylistHydration(
      request,
      event,
      receivedAtMs,
      clockAbort.signal,
      isCurrent,
    );
    const preparation = mediaPreparation.then(
      (media): PlaybackPreparation | Promise<PlaybackPreparation> => {
        mediaSettled = true;
        // Media that cannot play reports at once and needs no READY clock.
        if (media.status !== 'ready') {
          readyClockAbort.abort();
          return { media, clock: null };
        }
        return readyClock.then((clock) => ({ media, clock }));
      },
      (error: unknown) => {
        mediaSettled = true;
        readyClockAbort.abort();
        throw error;
      },
    );
    const transition: ActiveServerPlaybackTransition = {
      event,
      authority,
      mediaPreparation,
      preparation,
      clockSnapshot: null,
      commitReceived: false,
      readyReportStarted: false,
      receivedAtMs,
      clockAbort,
    };
    state.activeTransition = transition;
    // The READY round opens now, beside media preparation, in the order the
    // visible-return reconciliation already uses (clock, then decode), so its
    // replies are not read right after a whole-file decode. acquirePlaybackClock
    // checks isCurrent on entry, which needs this transition in the active slot.
    settleReadyClock(
      acquirePlaybackClock({
        revision: event.target.revision,
        purpose: 'prepare',
        isCurrent,
        timeoutMs: Math.max(
          0,
          event.deadlineAtMs - event.serverTimeMs - Math.max(0, Date.now() - receivedAtMs),
        ),
        fresh: true,
        serverDeadlineAtMs: event.deadlineAtMs,
        signal: readyClockAbort.signal,
        prepareTiming: { acceptedAtMonotonicMs, mediaSettled: () => mediaSettled },
      }),
    );
    endReplacedClockWaits();
    if (replacedTransitionId) {
      // PREPARE B atomically owns the visible rendezvous state as soon as it
      // supersedes PREPARE A. A lost CANCEL for A must not leave an unreachable
      // transition ID keeping the shared spinner alive forever.
      replacePlaybackTransitionUi(replacedTransitionId, event.transitionId);
    } else {
      beginPlaybackTransitionUi(event.transitionId);
    }
    reportPlaybackPreparation(transition);
  }

  function acceptPlaybackCancel(transitionId: string): void {
    rememberCancelledPlaybackTransition(transitionId);
    settlePlaybackTransitionUi(transitionId);
    settleLocalPlaybackUiControlByTransition(transitionId, 'superseded');
    const transition = state.activeTransition;
    if (!transition || transition.event.transitionId !== transitionId) return;
    transition.clockAbort.abort();
    cancelProPlaybackPreparation(transition.authority);
    state.activeTransition = null;
  }

  function hasNewerServerPlaybackTransition(playbackRevision: number): boolean {
    const transition = state.activeTransition;
    return !!transition && transition.event.target.revision > playbackRevision;
  }

  function playbackCommitStillCurrent(
    event: ProRoomPlaybackCommitEvent,
    generation: number,
    isRequestCurrent: () => boolean = canonicalPlaybackCommitOwner,
  ): boolean {
    const context = getState('room.context');
    return !!(
      isRequestCurrent() &&
      ports.isActive() &&
      generation === state.commitGeneration &&
      context.kind === 'pro' &&
      !!context.roomId &&
      context.epoch === event.playback.coordinatorEpoch &&
      !hasNewerServerPlaybackTransition(event.playback.revision) &&
      event.playback.revision > state.lastAppliedRevision &&
      event.playback.revision >= state.highestKnownRevision
    );
  }

  function playbackCommitTiming(
    event: ProRoomPlaybackCommitEvent,
    receivedAtMs: number,
    clock: ProRoomClockSnapshot | null,
  ): {
    positionSeconds: number;
    scheduleDelayMs: number;
    signedDelayMs: number;
    timingMode: ProPlaybackTimingMode;
  } {
    if (event.playback.state === 'playing' && !clock) {
      throw new Error('PRO_PLAYBACK_CLOCK_UNAVAILABLE');
    }
    const nowMs = clock
      ? Date.now() + clock.offsetMs
      : serverNowForFrame(event.serverTimeMs, receivedAtMs);
    const signedDelayMs = event.executeAtMs - nowMs;
    // Only a transition COMMIT that names zero-start starts at zero (PRO
    // snapshot schemaVersion 2); its lead says when, never which kind. Only
    // zero-start grants learned startup lead; all playing paths retain fixed
    // output delay. A COMMIT that names no kind or another kind, and a direct
    // COMMIT, remain running-timeline controls.
    const zeroStart = event.transitionId !== null && event.timingMode === 'zero-start';
    return {
      scheduleDelayMs: Math.max(0, signedDelayMs),
      signedDelayMs,
      timingMode: zeroStart ? 'zero-start' : 'scheduled-control',
      positionSeconds:
        event.playback.state === 'playing'
          ? event.playback.positionSeconds + Math.max(0, nowMs - event.executeAtMs) / 1_000
          : event.playback.positionSeconds,
    };
  }

  function recordAppliedPlaybackCheckpoint(playback: ProRoomPlaybackCheckpoint): void {
    state.lastAppliedCheckpoint = playback;
    if (playback.state === 'playing') unplayableMedia = null;
    bus.emit('sync:diagnostic-pro-checkpoint', {
      trackKey: playback.queueItemId,
      state: playback.state,
      positionSeconds: playback.positionSeconds,
      updatedAtMs: playback.updatedAtMs,
      revision: playback.revision,
    });
  }

  /**
   * Tell why the sound stopped when the room ran out of tracks. The room also
   * goes idle when the track that was on is removed, or its playlist cleared or
   * switched, so this reads the first room snapshot after the stop: only when
   * the list ended does it still hold that track. A repeating playlist has no
   * end; it stops only when none of its videos can be played.
   */
  function announcePlaylistEnd(
    playback: ProRoomPlaybackCheckpoint,
    roomCode: string,
    roomEpoch: number,
    stoppedQueueItemId: QueueItemId,
  ): void {
    if (
      canonicalCheckpointMatches(playback, roomCode, roomEpoch) &&
      ports.getCanonicalSnapshot()?.playlist.some((item) => item.queueItemId === stoppedQueueItemId)
    ) {
      bus.emit(
        'ui:show-toast',
        t(
          getState('playlist.repeatMode') === 1
            ? 'error.all_tracks_failed'
            : 'toast.playlist_ended',
        ),
        { givesWay: true },
      );
    }
  }

  function clearServerPlaybackTransition(
    transition: NonNullable<typeof state.activeTransition>,
  ): void {
    transition.clockAbort.abort();
    cancelProPlaybackPreparation(transition.authority);
    if (state.activeTransition === transition) state.activeTransition = null;
  }

  function canonicalCheckpointMatches(
    playback: ProRoomPlaybackCheckpoint,
    roomCode: string,
    roomEpoch: number,
  ): boolean {
    const snapshot = ports.getCanonicalSnapshot();
    const canonical = snapshot?.playback;
    return (
      snapshot?.roomCode === roomCode &&
      canonical?.coordinatorEpoch === roomEpoch &&
      canonical.revision === playback.revision &&
      canonical.queueItemId === playback.queueItemId &&
      canonical.state === playback.state &&
      canonical.positionSeconds === playback.positionSeconds &&
      canonical.updatedAtMs === playback.updatedAtMs &&
      canonical.youtubeSubIndex === playback.youtubeSubIndex &&
      canonical.youtubeVideoId === playback.youtubeVideoId
    );
  }

  async function catchUpExactPlaybackCheckpoint(
    event: ProRoomPlaybackCommitEvent,
    receivedAtMs: number,
    generation: number,
    roomCode: string,
    roomEpoch: number,
    isRequestCurrent: () => boolean,
    clock: ProRoomClockSnapshot | null,
    missedReady?: boolean,
  ) {
    const playback = event.playback;
    if (playback.state === 'idle' || !playback.queueItemId) return null;
    const authority = playbackAuthorityFor(
      roomCode,
      roomEpoch,
      playback.revision,
      `snapshot_${playback.revision}`,
    );
    const latePlan = planLateYouTubeRelease(event, clock);
    const request = playbackPrepareRequest(authority, playback, latePlan);
    if (!request) return null;
    const current = () =>
      playbackCommitStillCurrent(event, generation, isRequestCurrent) &&
      (playback.state !== 'playing' || (clock !== null && isProRoomClockSnapshotCurrent(clock)));
    if (!current()) return null;
    const commitTiming = () =>
      (latePlan && clock ? plannedLateYouTubeTiming(playback, latePlan, clock) : null) ??
      playbackCommitTiming(event, receivedAtMs, clock);
    const reportRecoveredDuration = captureFileDurationReporter(request, current);
    let prepared: ProPlaybackPrepareResult;
    try {
      prepared = await prepareWithDurationReport(
        {
          ...request,
          missedReady,
          // The server committed the start this device missed READY for, so the
          // preparation that could have moved a live's start is this one.
          roomStart: missedReady
            ? roomStartOf(playback, event.timingMode, playback.revision)
            : undefined,
          // The start this catch-up plans: a kept still-loading load must have
          // finished its handshake by then, or the endpoint loads again.
          missedReadyJoinAtMs: missedReady
            ? Date.now() + commitTiming().scheduleDelayMs
            : undefined,
          isCurrent: current,
        },
        current,
      );
    } catch (error) {
      cancelProPlaybackPreparation(authority);
      throw error;
    }
    if (!current()) {
      cancelProPlaybackPreparation(authority);
      return null;
    }
    if (prepared.status !== 'ready') {
      cancelProPlaybackPreparation(authority);
      if (prepared.reason === 'stale-authority') {
        const exactCheckpointIsCurrent = () => {
          return current() && canonicalCheckpointMatches(playback, roomCode, roomEpoch);
        };
        const timing = playbackCommitTiming(event, receivedAtMs, clock);
        return recoverCancelledProPlaybackCheckpoint(
          {
            authority,
            committedPlaybackRevision: playback.revision,
            queueItemId: playback.queueItemId,
            state: playback.state,
            positionSeconds: timing.positionSeconds,
            scheduleDelayMs: timing.scheduleDelayMs,
            timingMode: 'scheduled-control',
            youtubeSubIndex: playback.youtubeSubIndex,
            youtubeVideoId: playback.youtubeVideoId,
            isCurrent: exactCheckpointIsCurrent,
          },
          () => playbackCommitTiming(event, receivedAtMs, clock),
          reportRecoveredDuration,
        );
      }
      return prepared.reason === 'device-unavailable'
        ? { status: 'failed' as const, authority, reason: prepared.reason }
        : null;
    }
    // This is the final attempt: if preparation overran its planned instant,
    // keep the established immediate catch-up rather than waiting again.
    const timing = commitTiming();
    try {
      const result = await commitProPlaybackAuthority({
        authority,
        committedPlaybackRevision: playback.revision,
        queueItemId: playback.queueItemId,
        state: playback.state,
        positionSeconds: timing.positionSeconds,
        scheduleDelayMs: timing.scheduleDelayMs,
        // Catch-up follows a committed running checkpoint. Keep fixed audio
        // output compensation, but never inherit learned startup-only lead.
        timingMode: 'scheduled-control',
        youtubeSubIndex: playback.youtubeSubIndex,
        youtubeVideoId: playback.youtubeVideoId,
        isCurrent: current,
      });
      if (
        result.status !== 'applied' ||
        !playbackCommitStillCurrent(event, generation, isRequestCurrent)
      ) {
        cancelProPlaybackPreparation(authority);
      }
      return result;
    } catch (error) {
      cancelProPlaybackPreparation(authority);
      throw error;
    }
  }

  async function silenceUnappliedCanonicalRenderer(
    event: ProRoomPlaybackCommitEvent,
    receivedAtMs: number,
    generation: number,
    authority: ProPlaybackAuthorityToken,
    isRequestCurrent: () => boolean,
    clock: ProRoomClockSnapshot | null,
  ): Promise<void> {
    const timing =
      clock || event.playback.state !== 'playing'
        ? playbackCommitTiming(event, receivedAtMs, clock)
        : {
            positionSeconds: event.playback.positionSeconds,
            scheduleDelayMs: 0,
            timingMode: 'scheduled-control' as const,
          };
    await invalidateCommittedProPlaybackMedia({
      authority,
      committedPlaybackRevision: event.playback.revision,
      queueItemId: event.playback.queueItemId,
      state: event.playback.state,
      positionSeconds: timing.positionSeconds,
      scheduleDelayMs: timing.scheduleDelayMs,
      timingMode: timing.timingMode,
      youtubeSubIndex: event.playback.youtubeSubIndex,
      youtubeVideoId: event.playback.youtubeVideoId,
      isCurrent: () => playbackCommitStillCurrent(event, generation, isRequestCurrent),
    });
  }

  async function applyPlaybackCommit(
    event: ProRoomPlaybackCommitEvent,
    receivedAtMs: number,
    generation: number,
    isRequestCurrent: () => boolean,
    initialClock: ProRoomClockSnapshot | null = null,
  ): Promise<void> {
    const context = getState('room.context');
    const playback = event.playback;
    if (
      !ports.isActive() ||
      context.kind !== 'pro' ||
      !context.roomId ||
      playback.coordinatorEpoch !== context.epoch ||
      playback.revision <= state.lastAppliedRevision ||
      playback.revision < state.highestKnownRevision
    ) {
      return;
    }
    if (!playbackCommitStillCurrent(event, generation, isRequestCurrent)) return;

    state.highestKnownRevision = Math.max(state.highestKnownRevision, playback.revision);
    let authority: ProPlaybackAuthorityToken;
    let preparation: Promise<PlaybackPreparation> | null = null;
    let clock: ProRoomClockSnapshot | null = initialClock;
    let preparedFromMatchingTransition = false;
    let latePlan: { executeAtMs: number } | null = null;
    let activeTransition = state.activeTransition;
    const matchesActiveTransition = !!(
      event.transitionId !== null &&
      activeTransition?.event.transitionId === event.transitionId &&
      activeTransition.event.target.revision === playback.revision
    );
    // A canonical direct/snapshot COMMIT can overtake a still-hydrating PREPARE.
    // Once that checkpoint is at least as new, the old transition must not keep
    // reporting READY or occupy the active slot after its authority is obsolete.
    if (
      activeTransition &&
      !matchesActiveTransition &&
      activeTransition.event.target.revision <= playback.revision
    ) {
      clearServerPlaybackTransition(activeTransition);
      activeTransition = null;
    }
    if (matchesActiveTransition && activeTransition) {
      authority = activeTransition.authority;
      const transition = activeTransition;
      // READY and COMMIT share media and the chosen estimate, but not their
      // remaining wait budgets. An early COMMIT must not wait the entire
      // PREPARE deadline before beginning its own bounded clock acquisition.
      preparation = transition.mediaPreparation.then((media) => ({
        media,
        clock: transition.clockSnapshot,
      }));
      preparedFromMatchingTransition = true;
    } else if (event.transitionId !== null && playback.queueItemId) {
      if (activeTransition) cancelProPlaybackPreparation(activeTransition.authority);
      authority = playbackAuthorityFor(
        context.roomId,
        context.epoch,
        playback.revision,
        event.transitionId,
      );
      latePlan = planLateYouTubeRelease(event, clock);
      const request = playbackPrepareRequest(authority, playback, latePlan);
      preparation = request
        ? prepareWithDurationReport(
            {
              ...request,
              isCurrent: () => playbackCommitStillCurrent(event, generation, isRequestCurrent),
            },
            () => playbackCommitStillCurrent(event, generation, isRequestCurrent),
          ).then((media) => ({ media, clock: null }))
        : null;
    } else {
      authority = playbackAuthorityFor(context.roomId, context.epoch, playback.revision, null);
    }

    const current = () => playbackCommitStillCurrent(event, generation, isRequestCurrent);
    const currentWithClock = () =>
      current() &&
      (playback.state !== 'playing' || (clock !== null && isProRoomClockSnapshotCurrent(clock)));
    const ensureClock = async (): Promise<boolean> => {
      if (playback.state !== 'playing') return current();
      if (clock && isProRoomClockSnapshotCurrent(clock)) return current();
      clock = await acquirePlaybackClock({
        revision: playback.revision,
        purpose: 'commit',
        isCurrent: current,
        timeoutMs: PLAYBACK_COMMIT_CLOCK_WAIT_MS,
      });
      if (clock) return current();
      if (!current()) return false;
      if (activeTransition) clearServerPlaybackTransition(activeTransition);
      cancelProPlaybackPreparation(authority);
      await silenceUnappliedCanonicalRenderer(
        event,
        receivedAtMs,
        generation,
        authority,
        isRequestCurrent,
        null,
      );
      if (!current()) return false;
      failLocalPlaybackUiControlsForRevision(
        authority.roomId,
        authority.roomEpoch,
        playback.revision,
      );
      retryClockRecovery(playback.revision, current);
      return false;
    };

    if (preparation) {
      let prepared: ProPlaybackPrepareResult;
      try {
        const result = await preparation;
        prepared = result.media;
        clock = result.clock ?? clock;
      } catch (error) {
        cancelProPlaybackPreparation(authority);
        throw error;
      }
      if (!playbackCommitStillCurrent(event, generation, isRequestCurrent)) {
        cancelProPlaybackPreparation(authority);
        return;
      }
      if (!(await ensureClock())) return;
      if (prepared.status !== 'ready') {
        if (activeTransition) clearServerPlaybackTransition(activeTransition);
        // A YouTube restore and its catch-up share the snapshot authority.
        // Release the settled failure first, or the catch-up merely observes it
        // again and the participant stays silent until the next heartbeat. File
        // failures keep their single download/decode attempt per request.
        if (playback.youtubeVideoId !== null) cancelProPlaybackPreparation(authority);
        reportUnappliedPlayback(playback, prepared.reason);
        // After this device's own server PREPARE missed READY, its first load
        // of the occurrence may still be loading; the endpoint may keep it.
        const catchup =
          prepared.reason === 'device-unavailable'
            ? null
            : await catchUpExactPlaybackCheckpoint(
                event,
                receivedAtMs,
                generation,
                context.roomId,
                context.epoch,
                isRequestCurrent,
                clock,
                preparedFromMatchingTransition,
              );
        if (!playbackCommitStillCurrent(event, generation, isRequestCurrent)) return;
        if (catchup?.status !== 'applied') {
          await silenceUnappliedCanonicalRenderer(
            event,
            receivedAtMs,
            generation,
            authority,
            isRequestCurrent,
            clock,
          );
          if (!playbackCommitStillCurrent(event, generation, isRequestCurrent)) return;
          failLocalPlaybackUiControlsForRevision(context.roomId, context.epoch, playback.revision);
          return;
        }
        state.lastAppliedRevision = playback.revision;
        state.lastAppliedUiCheckpoint = {
          roomCode: context.roomId,
          roomEpoch: context.epoch,
          revision: playback.revision,
          positionSeconds: playback.positionSeconds,
        };
        recordAppliedPlaybackCheckpoint(playback);
        settleLocalPlaybackUiControlsThrough(
          context.roomId,
          context.epoch,
          playback.revision,
          playback.positionSeconds,
        );
        ports.runHeartbeat(true).catch((error) => {
          log.warn('[PRO Playback] Post-checkpoint heartbeat failed', error);
        });
        return;
      }
    }

    if (!(await ensureClock()) || !currentWithClock()) return;
    const plannedTiming =
      latePlan && clock ? plannedLateYouTubeTiming(playback, latePlan, clock) : null;
    const timing = plannedTiming ?? playbackCommitTiming(event, receivedAtMs, clock);
    // A prepared YouTube iframe released after its instant would seek during
    // release and start late by its seek latency. Re-arm through the catch-up
    // path at a fresh participant-local instant instead. Lateness within the
    // arm's no-seek tolerance (its catch-up tolerance, imported) still
    // releases normally.
    const youtubeReleaseOverran =
      preparation !== null &&
      playback.state === 'playing' &&
      playback.youtubeVideoId !== null &&
      plannedTiming === null &&
      (latePlan !== null || timing.signedDelayMs < -YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS);
    recordProStartObservation('playback-clock', {
      purpose: 'commit',
      revision: playback.revision,
      outcome: 'selected',
      sampleId: clock?.sampleId ?? null,
      generation: clock?.generation ?? null,
      offsetMs: clock?.offsetMs ?? null,
      rttMs: clock?.rttMs ?? null,
      signedDelayMs: timing.signedDelayMs,
      scheduleDelayMs: timing.scheduleDelayMs,
      state: playback.state,
    });
    let result: ProPlaybackCommitResult;
    if (youtubeReleaseOverran) {
      cancelProPlaybackPreparation(authority);
      result = { status: 'failed', authority, reason: 'timeout' };
    } else {
      try {
        result = await commitProPlaybackAuthority({
          authority,
          committedPlaybackRevision: playback.revision,
          queueItemId: playback.queueItemId,
          state: playback.state,
          positionSeconds: timing.positionSeconds,
          scheduleDelayMs: timing.scheduleDelayMs,
          timingMode: preparedFromMatchingTransition ? timing.timingMode : 'scheduled-control',
          youtubeSubIndex: playback.youtubeSubIndex,
          youtubeVideoId: playback.youtubeVideoId,
          ...(residentMediaCommits.has(event) ? { keepsResidentMedia: true } : {}),
          isCurrent: currentWithClock,
        });
      } catch (error) {
        cancelProPlaybackPreparation(authority);
        throw error;
      }
      if (!playbackCommitStillCurrent(event, generation, isRequestCurrent)) {
        cancelProPlaybackPreparation(authority);
        return;
      }
    }

    // A direct pause/seek or a canonical transition whose resident media was
    // superseded can reach a freshly resumed endpoint before hydration. Clear
    // the failed transition and catch up from the exact committed checkpoint
    // immediately rather than waiting for the next heartbeat.
    if (
      result.status !== 'applied' &&
      result.reason !== 'device-unavailable' &&
      playback.state !== 'idle' &&
      playback.queueItemId
    ) {
      if (activeTransition) clearServerPlaybackTransition(activeTransition);
      // A resident offer started without the loading state. Its preparation
      // shows it, as the preparation of any running snapshot restore does.
      const loadingId =
        residentMediaCommits.has(event) &&
        playback.state === 'playing' &&
        playback.youtubeVideoId !== null
          ? `snapshot_${playback.revision}`
          : null;
      if (loadingId) beginPlaybackTransitionUi(loadingId);
      try {
        result =
          (await catchUpExactPlaybackCheckpoint(
            event,
            receivedAtMs,
            generation,
            context.roomId,
            context.epoch,
            isRequestCurrent,
            clock,
          )) ?? result;
      } finally {
        if (loadingId) settlePlaybackTransitionUi(loadingId);
      }
    }

    if (!playbackCommitStillCurrent(event, generation, isRequestCurrent)) return;
    if (result.status !== 'applied') {
      await silenceUnappliedCanonicalRenderer(
        event,
        receivedAtMs,
        generation,
        authority,
        isRequestCurrent,
        clock,
      );
      if (!playbackCommitStillCurrent(event, generation, isRequestCurrent)) return;
      reportUnappliedPlayback(playback, result.reason);
      failLocalPlaybackUiControlsForRevision(context.roomId, context.epoch, playback.revision);
      return;
    }
    const { roomId, epoch } = context;
    const stoppedQueueItemId =
      playback.state === 'idle' ? (state.lastAppliedCheckpoint?.queueItemId ?? null) : null;
    state.lastAppliedRevision = playback.revision;
    state.lastAppliedUiCheckpoint = {
      roomCode: context.roomId,
      roomEpoch: context.epoch,
      revision: playback.revision,
      positionSeconds: playback.positionSeconds,
    };
    recordAppliedPlaybackCheckpoint(playback);
    settleLocalPlaybackUiControlsThrough(
      context.roomId,
      context.epoch,
      playback.revision,
      playback.positionSeconds,
    );
    if (
      state.activeTransition?.event.transitionId === event.transitionId ||
      state.activeTransition?.authority === authority
    ) {
      state.activeTransition.clockAbort.abort();
      state.activeTransition = null;
    }
    ports
      .runHeartbeat(true)
      .then(() => {
        if (stoppedQueueItemId) announcePlaylistEnd(playback, roomId, epoch, stoppedQueueItemId);
      })
      .catch((error) => {
        log.warn('[PRO Playback] Post-COMMIT heartbeat failed', error);
      });
  }

  /**
   * RO-21 (2026-11-18): from the press of this device's own share until its
   * start settles, and while that share is live, a catch-up of a revision this
   * device already knew at the press does not start (a heartbeat's, a
   * follower's after the press cancelled one in flight, a COMMIT frame that
   * crossed the snapshot): its preparation would start a load epoch after the
   * start read one and drop the capture, and its playTrack would stop a live
   * share. The press owes it, and once the hold ends a re-apply pass or the
   * next heartbeat applies it. A newer revision still applies and discards the
   * capture as a newer playback choice.
   */
  function holdsCatchUpForLocalShare(revision: number): boolean {
    return (
      localSharePressRevision !== null &&
      revision <= localSharePressRevision &&
      ports.holdsCheckpointReapply?.() === true
    );
  }

  /**
   * RO-21's press of this device's own share (runtime.ts), in the press's own
   * turn before the start reads the load epoch. It records the newest revision
   * this device knows, whose catch-up then waits while the hold is on, and
   * cancels the preparation of a catch-up that a reconciliation pass owns (its
   * forced heartbeat found a COMMIT this device missed): the hold turns that
   * pass's liveness false, and the catch-up would cancel its own preparation
   * after the read, whose new load epoch drops the capture. A catch-up the
   * room heartbeat or a COMMIT frame started goes on as before: the hold does
   * not make it stale, its preparation normally started its load epoch before
   * the press, and its commit starts none. Returns whether it cancelled one,
   * which the press then owes.
   */
  function holdCatchUpForLocalShare(): boolean {
    localSharePressRevision = Math.max(
      state.highestKnownRevision,
      ports.getCanonicalSnapshot()?.playback.revision ?? -1,
    );
    const context = getState('room.context');
    if (context.kind !== 'pro' || !context.roomId) return false;
    for (const [revision, flight] of state.commitInFlight) {
      if (!reconciliationCommitOwners.has(flight.owner)) continue;
      // Preparing or waiting for its release: the COMMIT's own authority, or
      // the snapshot authority of its exact catch-up and that one's recovery.
      for (const transitionId of [flight.transitionId, `snapshot_${revision}`]) {
        if (
          transitionId !== null &&
          cancelProPlaybackPreparation(
            playbackAuthorityFor(context.roomId, context.epoch, revision, transitionId),
          )
        ) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * RO-21 (2026-11-18): a share replaced this device's playback after its last
   * press (this device's own share went live, the room had it live before a
   * Stop settled the start, or another device's share went live), and its
   * capture or reception stopped every medium here. On eae02e897 the catch-up
   * or recovery the press now takes over applied before that stop. Settle the
   * checkpoint this device knew at the press as that stop left it: a catch-up
   * of it, which the press took over or the hold refused (also one through the
   * recovery that a cancelled newer PREPARE at its base owes), counts as
   * applied without the endpoint and reaches the sync flight recorder as that
   * catch-up's apply would, and the recovery of the applied checkpoint after a
   * cancelled PREPARE is spent. The share's end then restores it under the
   * post-share rule (the post-share or listener restore re-arms a video, and a
   * file stays stopped) instead of the next heartbeat starting it here alone. A
   * newer revision, a catch-up still in flight and a preparation that owns the
   * endpoint are left as they are.
   */
  function settleCheckpointReplacedByShare(): void {
    const pressRevision = localSharePressRevision;
    const context = getState('room.context');
    const snapshot = ports.getCanonicalSnapshot();
    if (
      pressRevision === null ||
      !ports.isActive() ||
      context.kind !== 'pro' ||
      !context.roomId ||
      !snapshot ||
      snapshot.roomCode !== context.roomId
    ) {
      return;
    }
    const playback = snapshot.playback;
    if (
      playback.coordinatorEpoch !== context.epoch ||
      playback.revision < 1 ||
      playback.revision > pressRevision ||
      playback.revision < state.lastAppliedRevision ||
      playback.revision < state.highestKnownRevision ||
      state.commitInFlight.has(playback.revision) ||
      hasNewerServerPlaybackTransition(playback.revision)
    ) {
      return;
    }
    const authority = playbackAuthorityFor(
      context.roomId,
      context.epoch,
      playback.revision,
      `snapshot_${playback.revision}`,
    );
    if (playback.revision === state.lastAppliedRevision) {
      if (recordProPlaybackCheckpointReplacedByShare(authority)) {
        state.cancelledCheckpointRecovery = null;
      }
      return;
    }
    if (!recordProPlaybackCheckpointReplacedByShare(authority)) return;
    // As the catch-up's apply would: a server transition to this revision (its
    // PREPARE, whose preparation the press cancelled) or an older one is over,
    // or every later re-arm of this checkpoint would wait for its COMMIT.
    const transition = state.activeTransition;
    if (transition && transition.event.target.revision <= playback.revision) {
      settlePlaybackTransitionUi(transition.event.transitionId);
      clearServerPlaybackTransition(transition);
    }
    rememberCommandPlayback(context.roomId, playback);
    state.highestKnownRevision = Math.max(state.highestKnownRevision, playback.revision);
    state.cancelledCheckpointRecovery = null;
    state.commitGeneration += 1;
    state.lastAppliedRevision = playback.revision;
    state.lastAppliedUiCheckpoint = {
      roomCode: context.roomId,
      roomEpoch: context.epoch,
      revision: playback.revision,
      positionSeconds: playback.positionSeconds,
    };
    recordAppliedPlaybackCheckpoint(playback);
    settleLocalPlaybackUiControlsThrough(
      context.roomId,
      context.epoch,
      playback.revision,
      playback.positionSeconds,
    );
  }

  function acceptPlaybackCommit(
    event: ProRoomPlaybackCommitEvent,
    isRequestCurrent: PlaybackCommitOwner = canonicalPlaybackCommitOwner,
    clock: ProRoomClockSnapshot | null = null,
  ): void {
    const context = getState('room.context');
    if (
      !isRequestCurrent() ||
      !ports.isActive() ||
      context.kind !== 'pro' ||
      !context.roomId ||
      context.epoch !== event.playback.coordinatorEpoch
    ) {
      return;
    }
    // A newer PREPARE can arrive in an HTTP command response before an older
    // WebSocket COMMIT. Keep its media owner and commit generation intact.
    if (hasNewerServerPlaybackTransition(event.playback.revision)) return;
    if (event.playback.revision <= state.lastAppliedRevision) return;
    // A lower revision can arrive after a newer WebSocket frame when a heartbeat
    // snapshot and the live channel cross. Reject it before advancing the local
    // generation; otherwise it would cancel the newer COMMIT and then reject
    // itself against state.highestKnownRevision.
    if (event.playback.revision < state.highestKnownRevision) return;
    if (holdsCatchUpForLocalShare(event.playback.revision)) return;
    // Live COMMIT is authoritative before its follow-up heartbeat hydrates the
    // snapshot. Command identity must move with this checkpoint, not that GET.
    rememberCommandPlayback(context.roomId, event.playback);
    if (!isUnplayableMedia(event.playback)) unplayableMedia = null;
    const existing = state.commitInFlight.get(event.playback.revision);
    if (existing) {
      if (existing.owner === isRequestCurrent || existing.owner === canonicalPlaybackCommitOwner) {
        return;
      }
      const pending = state.commitFollowUps.get(event.playback.revision);
      if (
        !pending ||
        (isRequestCurrent === canonicalPlaybackCommitOwner &&
          pending.owner !== canonicalPlaybackCommitOwner)
      ) {
        state.commitFollowUps.set(event.playback.revision, {
          event,
          owner: isRequestCurrent,
          clock,
        });
      }
      return;
    }
    const receivedAtMs = Date.now();
    const pendingUiTransitionId =
      state.activeTransition &&
      state.activeTransition.event.target.revision <= event.playback.revision
        ? state.activeTransition.event.transitionId
        : event.transitionId;
    // A running YouTube checkpoint this endpoint never saw PREPARE for (a late
    // join, a missed COMMIT, a retry) keeps the iframe silent while it prepares.
    // Show the shared transition loading state meanwhile, so the transport is a
    // spinner rather than a button that would act on the room.
    if (
      event.transitionId &&
      event.playback.state === 'playing' &&
      event.playback.youtubeVideoId !== null &&
      !(pendingUiTransitionId && state.transitionUiIds.has(pendingUiTransitionId))
    ) {
      beginPlaybackTransitionUi(event.transitionId);
    }
    state.highestKnownRevision = Math.max(state.highestKnownRevision, event.playback.revision);
    state.cancelledCheckpointRecovery = null;
    const generation = ++state.commitGeneration;
    cancelClockRequests(event.playback.revision);
    const transition = state.activeTransition;
    if (
      transition?.event.transitionId === event.transitionId &&
      transition.event.target.revision === event.playback.revision
    ) {
      transition.commitReceived = true;
    }
    if (
      transition &&
      transition.event.target.revision <= event.playback.revision &&
      (transition.event.transitionId !== event.transitionId ||
        transition.event.target.revision !== event.playback.revision)
    ) {
      clearServerPlaybackTransition(transition);
    }
    // A committed transition no longer has a server PREPARE to CANCEL. A later
    // pause/stop/snapshot must release its obsolete native preparation wait
    // before queuing, while actual endpoint COMMITs remain serialized below.
    cancelSupersededProPlaybackPreparation(
      playbackAuthorityFor(
        context.roomId,
        context.epoch,
        event.playback.revision,
        event.transitionId,
      ),
    );
    const operation = state.commitTail
      .then(
        () => applyPlaybackCommit(event, receivedAtMs, generation, isRequestCurrent, clock),
        () => applyPlaybackCommit(event, receivedAtMs, generation, isRequestCurrent, clock),
      )
      .finally(() => {
        if (event.transitionId) settlePlaybackTransitionUi(event.transitionId);
        if (pendingUiTransitionId && pendingUiTransitionId !== event.transitionId) {
          settlePlaybackTransitionUi(pendingUiTransitionId);
        }
        if (state.commitInFlight.get(event.playback.revision)?.promise === operation) {
          state.commitInFlight.delete(event.playback.revision);
        }
        const followUp = state.commitFollowUps.get(event.playback.revision);
        if (followUp) state.commitFollowUps.delete(event.playback.revision);
        if (
          followUp &&
          followUp.owner() &&
          followUp.event.playback.revision > state.lastAppliedRevision
        ) {
          // Consume before starting the retry. A permanent endpoint failure gets
          // one exact follower, never a self-replenishing retry loop.
          acceptPlaybackCommit(followUp.event, followUp.owner, followUp.clock);
        }
      });
    state.commitTail = operation.catch(() => undefined);
    state.commitInFlight.set(event.playback.revision, {
      promise: operation,
      owner: isRequestCurrent,
      transitionId: event.transitionId,
    });
    void operation.catch((error) => {
      log.warn('[PRO Playback] Canonical COMMIT could not be applied', error);
    });
  }

  function commandForPlaybackIntent(
    intent: Readonly<ProPlaybackUserIntent>,
    baseRevision: number,
    seekMedia: ProRoomPlaybackCheckpoint | null,
  ): ProRoomPlaybackCommand {
    if (intent.kind === 'play' || intent.kind === 'pause' || intent.kind === 'stop') {
      return { type: intent.kind, baseRevision };
    }
    if (intent.kind === 'next' || intent.kind === 'previous') {
      // A press while a start is being prepared steps on from that start.
      const pending = getPendingServerTransition();
      return {
        type: intent.kind,
        baseRevision,
        ...(pending ? { pendingTransitionId: pending.transitionId } : {}),
      };
    }
    if (intent.kind === 'advance-sub-video') {
      // The server already owns manifest traversal for `next`. The mark tells
      // it that nobody pressed: like an ENDED report, this step joins an equal
      // start and never replaces what a person chose meanwhile.
      return { type: 'next', baseRevision, automatic: true };
    }
    if (intent.kind === 'seek') {
      const pending = getPendingServerTransition();
      const committed = getCommandPlayback();
      // The server moves a pending start of the committed media by itself.
      const movesPendingMedia =
        seekMedia !== null &&
        pending !== null &&
        samePlaybackMedia(pending.target, seekMedia) &&
        !(committed && samePlaybackMedia(committed, seekMedia));
      return {
        type: 'seek',
        baseRevision,
        positionSeconds: intent.positionSeconds,
        ...(movesPendingMedia ? { pendingTransitionId: pending.transitionId } : {}),
      };
    }
    if (intent.kind === 'select') {
      const youtubeIdentity = {
        ...(intent.youtubeSubIndex === null ? {} : { youtubeSubIndex: intent.youtubeSubIndex }),
        ...(intent.youtubeVideoId ? { youtubeVideoId: intent.youtubeVideoId } : {}),
      };
      return {
        type: 'select',
        baseRevision,
        queueItemId: intent.queueItemId,
        state: 'playing',
        positionSeconds: intent.positionSeconds,
        ...youtubeIdentity,
      };
    }
    if (intent.kind === 'ended' || intent.kind === 'unavailable') {
      const youtubeIdentity = {
        ...(intent.youtubeSubIndex === null || intent.youtubeSubIndex === undefined
          ? {}
          : { youtubeSubIndex: intent.youtubeSubIndex }),
        ...(intent.youtubeVideoId ? { youtubeVideoId: intent.youtubeVideoId } : {}),
      };
      return {
        type: intent.kind,
        baseRevision,
        queueItemId: intent.queueItemId,
        mediaKind: intent.mediaKind,
        observedPositionSeconds: intent.observedPositionSeconds,
        durationSeconds: intent.durationSeconds,
        ...youtubeIdentity,
      };
    }
    throw new Error('PRO_PLAYBACK_INTENT_UNSUPPORTED');
  }

  async function submitPlaybackIntent(
    intent: Readonly<ProPlaybackUserIntent>,
    exactBasePlaybackRevision?: number,
    canSubmit: () => boolean = () => true,
    userCommand?: number,
    seekMedia: ProRoomPlaybackCheckpoint | null = null,
    resubmitted = false,
  ): Promise<void> {
    const context = getState('room.context');
    const snapshot = ports.getCanonicalSnapshot();
    if (
      !ports.isActive() ||
      !canSubmit() ||
      context.kind !== 'pro' ||
      !mayReportOrControl(intent) ||
      !context.roomId ||
      context.roomId !== intent.roomId ||
      context.epoch !== intent.roomEpoch ||
      snapshot?.roomCode !== intent.roomId
    ) {
      if (intent.clientUiControlToken) {
        settleProPlaybackUiControl(intent.clientUiControlToken, 'failed');
      }
      return;
    }
    if (
      intent.clientUiControlToken &&
      !refreshProPlaybackUiControlTimeout(intent.clientUiControlToken)
    ) {
      return;
    }
    const exactRevisionIsCurrent =
      exactBasePlaybackRevision === undefined ||
      (state.highestKnownRevision <= exactBasePlaybackRevision &&
        (intent.kind === 'advance-sub-video' ||
        intent.kind === 'ended' ||
        intent.kind === 'unavailable'
          ? // COMMIT application precedes the heartbeat that refreshes the
            // playlist snapshot. The local media revision is therefore the
            // exact fence for iframe observations during that short window.
            // Media that cannot play here is never applied: that report names
            // the committed revision which failed to start (reportUnplayableMedia).
            state.lastAppliedRevision === exactBasePlaybackRevision ||
            (intent.kind === 'unavailable' &&
              state.lastAppliedRevision < exactBasePlaybackRevision &&
              getCommandPlayback()?.revision === exactBasePlaybackRevision)
          : // The snapshot can still be behind a COMMIT this device has seen.
            snapshot.playback.revision <= exactBasePlaybackRevision));
    if (!exactRevisionIsCurrent) {
      // Revision-fenced automatic work is intentionally weaker than a human
      // command. Never rebase a delayed media observation over another
      // participant's selection/command.
      await ports.runHeartbeat(true);
      return;
    }
    const baseRevision =
      exactBasePlaybackRevision ?? Math.max(state.highestKnownRevision, snapshot.playback.revision);
    const localUiControl = trackLocalPlaybackUiControl(intent, baseRevision + 1);
    const commandGeneration = state.commandGeneration;
    const preparationResponseGeneration = controlChannelGeneration;
    const preparationResponseStartedConnected = !controlChannelRecovering;
    const commandIsCurrent = (): boolean => {
      const currentContext = getState('room.context');
      const currentSnapshot = ports.getCanonicalSnapshot();
      return (
        commandGeneration === state.commandGeneration &&
        ports.isActive() &&
        currentContext.kind === 'pro' &&
        currentContext.roomId === intent.roomId &&
        currentContext.epoch === intent.roomEpoch &&
        currentSnapshot?.roomCode === intent.roomId &&
        currentSnapshot.presence.coordinatorEpoch === intent.roomEpoch
      );
    };
    const command = commandForPlaybackIntent(intent, baseRevision, seekMedia);
    const namedTransition =
      'pendingTransitionId' in command && command.pendingTransitionId !== undefined
        ? getPendingServerTransition()
        : null;
    try {
      const result = await executePlaybackCommandWithRecovery(
        {
          code: intent.roomId,
          command,
          idempotencyKey: createProRoomIdempotencyKey(),
        },
        canSubmit,
      );
      if (!commandIsCurrent()) return;
      if (
        result.status === 'preparing' &&
        result.transition &&
        (preparationResponseGeneration !== controlChannelGeneration ||
          !preparationResponseStartedConnected) &&
        !sameServerTransition(state.activeTransition, result.transition)
      ) {
        // An HTTP PREPARE describes what was pending when that request was
        // accepted. Its CANCEL may have been missed while the socket was
        // offline. Only the recovered channel's exact pending transition can
        // retain this response; committed results still use the revision fence.
        settleLocalPlaybackUiControl(localUiControl, 'superseded');
        return;
      }
      if (intent.kind === 'select' && userCommand !== undefined) selectionAdmitted = true;
      state.highestKnownRevision = Math.max(state.highestKnownRevision, result.playback.revision);
      if (result.status === 'preparing' && result.transition) {
        bindAdmittedLocalPlaybackUiControl(
          localUiControl,
          result.transition.target.revision,
          result.transition.transitionId,
        );
        acceptPlaybackPrepare(result.transition);
        if (intent.kind === 'unavailable' && intent.mediaKind === 'youtube') {
          const next = leadsToNextTrack(intent, result.transition.target);
          bus.emit(
            'ui:show-toast',
            t(next ? 'youtube.video_unavailable' : 'youtube.video_unplayable'),
            { keepReadable: true },
          );
        }
      } else if (intent.kind === 'unavailable' && result.status === 'unchanged') {
        // Another device still plays it, so the room goes on. This device keeps
        // the pace of the heartbeat: a restore here would try it again at once.
      } else if (result.status === 'committed') {
        bindAdmittedLocalPlaybackUiControl(localUiControl, result.playback.revision, null);
        acceptPlaybackCommit({
          type: 'pro-playback-commit',
          transitionId: null,
          serverTimeMs: result.serverTimeMs,
          executeAtMs: result.playback.updatedAtMs,
          playback: result.playback,
        });
      } else if (result.status === 'unchanged') {
        if (result.playback.revision > state.lastAppliedRevision) {
          restorePlaybackCheckpoint(
            result.playback,
            intent.roomId,
            intent.roomEpoch,
            canonicalPlaybackCommitOwner,
            result.serverTimeMs,
          );
          settleLocalPlaybackUiControl(localUiControl, 'applied', result.playback.positionSeconds);
        } else if (intent.kind === 'play' && result.playback.state === 'playing') {
          // The room can already be playing while a foregrounded WebKit iframe
          // is locally frozen. `unchanged` is correct server semantics, but the
          // initiating participant still needs the exact checkpoint re-applied.
          // YouTube rejoins through the planned local rendezvous; a direct
          // seek-and-play would start late by the iframe's seek latency.
          const reconciled = await reapplyCurrentPlaybackCheckpoint(
            result.playback,
            intent.roomId,
            intent.roomEpoch,
            result.serverTimeMs,
            result.playback.youtubeVideoId !== null,
          );
          if (!commandIsCurrent()) return;
          settleLocalPlaybackUiControl(
            localUiControl,
            reconciled ? 'applied' : 'failed',
            result.playback.positionSeconds,
          );
        } else {
          settleLocalPlaybackUiControl(localUiControl, 'applied', result.playback.positionSeconds);
        }
      }
    } catch (error) {
      if (!commandIsCurrent()) return;
      if (
        intent.kind === 'unavailable' &&
        state.lastAppliedRevision < baseRevision &&
        !isTerminalSessionError(error)
      ) {
        // A heartbeat now would start the same media here again and report it
        // again at once. The ordinary one does both at its own pace.
        log.debug('[PRO Playback] The room did not take the unplayable media report', error);
        return;
      }
      if (
        error instanceof ProRoomApiError &&
        (error.code === 'PLAYBACK_REVISION_CONFLICT' ||
          error.code === 'PLAYBACK_OBSERVATION_STALE' ||
          error.code === 'PLAYBACK_TRANSITION_PENDING')
      ) {
        await ports.runHeartbeat(true);
        if (!commandIsCurrent()) return;
        const pending = getPendingServerTransition();
        const committed = getCommandPlayback();
        const current = pending?.target ?? committed;
        const followsRemoval =
          committed?.state === 'idle' &&
          pending?.basePlaybackRevision === namedTransition?.target.revision;
        if (
          namedTransition &&
          !resubmitted &&
          current &&
          samePlaybackMedia(current, namedTransition.target) &&
          (followsRemoval ||
            [current, committed].some(
              (playback) =>
                playback?.revision === namedTransition.target.revision &&
                samePlaybackMedia(playback, namedTransition.target),
            ))
        ) {
          // While the press was on its way, the start it names was committed or
          // moved to another position, as the start of a live is, or both, or it
          // was prepared again because the outgoing track was removed. The track
          // is still the same, so the press means the same.
          if (localUiControl) state.pendingLocalUiControls.delete(localUiControl.token);
          return submitPlaybackIntent(intent, undefined, canSubmit, userCommand, seekMedia, true);
        }
        settleLocalPlaybackUiControl(localUiControl, 'superseded');
        return;
      }
      if (isTerminalSessionError(error)) {
        settleLocalPlaybackUiControl(localUiControl, 'failed');
        await ports.recoverTerminalSession(error);
        return;
      }
      log.warn('[PRO Playback] Server command failed', error);
      if (
        userCommand === state.userCommandSequence &&
        error instanceof ProRoomApiError &&
        error.code === 'ROOM_STATE_CAPACITY_EXCEEDED'
      ) {
        // Usually the room's receipt ledger is full (RO-53): nothing changed,
        // and receipts expire within minutes. Only the newest gesture says so.
        ports.reportPlaybackCommandLimit?.();
      } else if (userCommand === state.userCommandSequence && isProRoomUnreachable(error)) {
        // Neither attempt reached the room, so the pressed control did nothing.
        ports.reportPlaybackCommandUnreachable?.();
      } else if (userCommand === state.userCommandSequence && isServiceMaintenance(error)) {
        ports.reportPlaybackCommandMaintenance?.();
      }
      // Both attempts used the same idempotency key, so a lost first response was
      // already recovered without executing twice. Reconcile any canonical room
      // movement before releasing the participant-local projection.
      await ports.runHeartbeat(true);
      if (!commandIsCurrent()) return;
      settleLocalPlaybackUiControl(localUiControl, 'failed');
    }
  }

  function enqueueFirstAppendSelection(
    request: Readonly<ProRoomFirstAppendSelectionRequest>,
    lease: ProRoomPlaybackPlaylistLease,
    signal?: AbortSignal,
  ): Promise<void> {
    const commandGeneration = state.commandGeneration;
    const authorityGeneration = commandAuthorityGeneration;
    // Another start on its way and shared system audio both keep an added track
    // silent. The revision fence passes them: the room is still idle under them.
    const canSubmit = () => {
      const pending = getPendingServerTransition();
      return (
        authorityGeneration === commandAuthorityGeneration &&
        getState('room.context').capabilities.includes('playback.control') &&
        (pending === null || pending.target.queueItemId === request.queueItemId) &&
        !isSystemAudioShared()
      );
    };
    const submit = async () => {
      if (commandGeneration !== state.commandGeneration || !canSubmit()) return;
      const context = getState('room.context');
      const snapshot = ports.getPlaylistSnapshot();
      const item = snapshot?.playlist.find(
        (candidate) => candidate.queueItemId === request.queueItemId,
      );
      if (
        signal?.aborted ||
        !ports.isActive() ||
        !ports.isPlaylistLeaseCurrent(lease) ||
        context.kind !== 'pro' ||
        context.roomId !== request.roomCode ||
        context.epoch !== request.coordinatorEpoch ||
        snapshot?.roomCode !== request.roomCode ||
        snapshot.currentQueueItemId !== null ||
        snapshot.playback.state !== 'idle' ||
        snapshot.playback.queueItemId !== null ||
        snapshot.playback.revision !== request.basePlaybackRevision ||
        !item ||
        (item.source.kind === 'youtube'
          ? item.source.videoId !== request.youtubeVideoId ||
            (item.source.videoIds?.indexOf(item.source.videoId) ?? 0) !== request.youtubeSubIndex
          : request.youtubeVideoId !== null || request.youtubeSubIndex !== null)
      ) {
        return;
      }
      await submitPlaybackIntent(
        {
          kind: 'select',
          roomId: request.roomCode,
          roomEpoch: request.coordinatorEpoch,
          queueItemId: request.queueItemId,
          positionSeconds: 0,
          youtubeVideoId: request.youtubeVideoId,
          youtubeSubIndex: request.youtubeSubIndex,
        },
        request.basePlaybackRevision,
        canSubmit,
      );
    };
    // A preceding user command failure must not starve a newly committed row;
    // the exact playback revision fence still prevents selection theft.
    const operation = state.commandTail.then(submit, submit);
    state.commandTail = operation.catch(() => undefined);
    return operation;
  }

  /** @internal Exact first-append command seam for coordinator-free regressions. */
  function requestFirstAppendSelection(
    request: Readonly<ProRoomFirstAppendSelectionRequest>,
    signal?: AbortSignal,
    suppliedLease?: ProRoomPlaybackPlaylistLease,
  ): Promise<void> {
    const lease = suppliedLease ?? ports.capturePlaylistLease();
    return lease ? enqueueFirstAppendSelection(request, lease, signal) : Promise.resolve();
  }

  function enqueuePlaybackIntent(intent: Readonly<ProPlaybackUserIntent>): Promise<void> {
    if (intent.kind === 'unavailable') {
      unplayableMedia = intent;
      const playback = getCommandPlayback();
      // The room does not play it yet, or its start under way here reports this
      // itself once it has failed. A report or heartbeat now would only fail as
      // stale, or load the same media again at once.
      if (
        !playback ||
        !isUnplayableMedia(playback) ||
        state.commitInFlight.has(playback.revision)
      ) {
        return Promise.resolve();
      }
    }
    const exactBaseRevision =
      intent.kind === 'ended' ||
      intent.kind === 'unavailable' ||
      intent.kind === 'advance-sub-video'
        ? intent.observedPlaybackRevision
        : intent.kind === 'select'
          ? intent.basePlaybackRevision
          : undefined;
    // A person's command is numbered when queued, so only the newest gesture
    // reports a full receipt ledger or an unreachable room. The revision-fenced media
    // observations and automatic selections take no number and stay silent.
    const userCommand = exactBaseRevision === undefined ? ++state.userCommandSequence : undefined;
    const commandGeneration = state.commandGeneration;
    const authorityGeneration = commandAuthorityGeneration;
    const committedSeekMedia = intent.kind === 'seek' ? getCommandPlayback() : null;
    const pendingSeekMedia = intent.kind === 'seek' ? getPendingServerTransition()?.target : null;
    // While a start is being prepared, its media is the one on the screen.
    const seekMedia =
      pendingSeekMedia?.queueItemId === intent.queueItemId ? pendingSeekMedia : committedSeekMedia;
    const seekMediaGeneration = commandMediaGeneration;
    const stepsFromSelection =
      (intent.kind === 'next' || intent.kind === 'previous') &&
      isProPlaybackTrackSelectionPending();
    const startTransition = state.activeTransition;
    const canSubmit = (): boolean => {
      if (authorityGeneration !== commandAuthorityGeneration || !mayReportOrControl(intent))
        return false;
      // The press was a step from the track just chosen. Without that track it
      // must not move the one that still plays.
      if (stepsFromSelection && !selectionAdmitted) return false;
      // An automatic selection answers one start. A PREPARE that replaced it
      // has the same base revision, so the revision fence alone lets it pass.
      if (intent.kind === 'select' && exactBaseRevision !== undefined)
        return state.activeTransition === startTransition;
      if (intent.kind !== 'seek') return true;
      // Seek is a position in the media the gesture targeted, not a position
      // in whichever row/sub-video happens to own the queue after an HTTP wait.
      if (!seekMedia || seekMedia.queueItemId !== intent.queueItemId) return false;
      const pending = getPendingServerTransition();
      if (pending && samePlaybackMedia(pending.target, seekMedia)) return true;
      const playback = getCommandPlayback();
      return Boolean(
        playback &&
        samePlaybackMedia(playback, seekMedia) &&
        (seekMedia === pendingSeekMedia || seekMediaGeneration === commandMediaGeneration),
      );
    };
    const submit = () => {
      if (intent.kind === 'select' && userCommand !== undefined) selectionAdmitted = false;
      if (commandGeneration !== state.commandGeneration || !canSubmit()) {
        if (intent.clientUiControlToken) {
          settleProPlaybackUiControl(intent.clientUiControlToken, 'failed');
        }
        return Promise.resolve();
      }
      return submitPlaybackIntent(intent, exactBaseRevision, canSubmit, userCommand, seekMedia);
    };
    const operation = state.commandTail.then(submit, submit);
    state.commandTail = operation.catch(() => undefined);
    if (intent.kind !== 'select') return operation;
    // The chosen track is loading from the press on, not only from its PREPARE,
    // which takes over before the command settles.
    const selectionUiId = `selection_${userCommand}`;
    beginPlaybackTransitionUi(selectionUiId);
    return operation.finally(() => settlePlaybackTransitionUi(selectionUiId));
  }

  function restorePlaybackCheckpoint(
    playback: ProRoomPlaybackCheckpoint,
    roomCode: string,
    roomEpoch: number,
    isRequestCurrent: () => boolean = canonicalPlaybackCommitOwner,
    observedServerTimeMs = getProRoomServerNow(),
    clock: ProRoomClockSnapshot | null = null,
  ): void {
    const context = getState('room.context');
    if (
      !isRequestCurrent() ||
      context.kind !== 'pro' ||
      context.roomId !== roomCode ||
      context.epoch !== roomEpoch ||
      playback.coordinatorEpoch !== roomEpoch ||
      playback.revision <= state.lastAppliedRevision ||
      playback.revision < state.highestKnownRevision
    ) {
      return;
    }
    if (playback.revision === 0) {
      if (playback.state === 'idle') state.lastAppliedRevision = 0;
      return;
    }
    const transition = state.activeTransition;
    if (!isRequestCurrent() || hasNewerServerPlaybackTransition(playback.revision)) {
      return;
    }
    const target = transition?.event.target;
    // A direct commit can replace PREPARE at its reserved next revision. Reuse
    // preparation only for the same checkpoint; commit time itself may change.
    const preparedTransition =
      target?.coordinatorEpoch === playback.coordinatorEpoch &&
      target.revision === playback.revision &&
      target.queueItemId === playback.queueItemId &&
      target.state === playback.state &&
      target.positionSeconds === playback.positionSeconds &&
      target.youtubeVideoId === playback.youtubeVideoId &&
      target.youtubeSubIndex === playback.youtubeSubIndex
        ? transition
        : null;
    // The start kind belongs to the transition, not to the route that
    // brought its checkpoint: a snapshot that lands the prepared checkpoint
    // before its COMMIT frame commits with the kind its PREPARE named.
    const timingMode = preparedTransition?.event.timingMode;
    // After an in-room re-entry, or a new room epoch that this device outlived,
    // the media usually still runs here. A direct commit only aligns it;
    // preparing it would stop the sound and decode or load it again. Media that
    // does not fit fails that commit untouched and is prepared by the exact
    // catch-up, as any restore is.
    const offersResidentMedia =
      preparedTransition === null &&
      ((residentMediaKept && state.lastAppliedRevision < 0) ||
        isAppliedCheckpointInNewEpoch(playback));
    const event: ProRoomPlaybackCommitEvent = {
      type: 'pro-playback-commit',
      transitionId: offersResidentMedia
        ? null
        : (preparedTransition?.event.transitionId ?? `snapshot_${playback.revision}`),
      serverTimeMs: playback.state === 'playing' ? observedServerTimeMs : 0,
      // Paused/idle snapshots restore immediately, including when the clock
      // becomes calibrated while local media preparation is still pending.
      executeAtMs: playback.state === 'playing' ? playback.updatedAtMs : 0,
      playback,
      ...(timingMode === undefined ? {} : { timingMode }),
    };
    if (offersResidentMedia) residentMediaCommits.add(event);
    acceptPlaybackCommit(event, isRequestCurrent, clock);
  }

  async function restorePersistedPlayback(
    snapshot: ProRoomSnapshot,
    isRequestCurrent: () => boolean = canonicalPlaybackCommitOwner,
  ): Promise<void> {
    const snapshotOwner = snapshotPlaybackOwner;
    // Reuse the default owner identity so repeated heartbeat snapshots still
    // coalesce. A caller's narrower reconciliation lifetime remains in force.
    const restoreIsCurrent =
      isRequestCurrent === canonicalPlaybackCommitOwner
        ? snapshotOwner
        : () => snapshotOwner() && isRequestCurrent();
    // A reconciliation pass's forced heartbeat: its catch-up is that pass's.
    if (reconciliationCommitOwners.has(isRequestCurrent)) {
      reconciliationCommitOwners.add(restoreIsCurrent);
    }
    const lease = ports.capturePlaylistLease();
    if (
      !restoreIsCurrent() ||
      !lease ||
      lease.roomCode !== snapshot.roomCode ||
      !ports.isPlaylistLeaseCurrent(lease)
    ) {
      return;
    }
    state.highestKnownRevision = Math.max(state.highestKnownRevision, snapshot.playback.revision);
    const clock =
      snapshot.playback.state === 'playing'
        ? await acquirePlaybackClock({
            revision: snapshot.playback.revision,
            purpose: 'restore',
            isCurrent: () => restoreIsCurrent() && ports.isPlaylistLeaseCurrent(lease),
            timeoutMs: PLAYBACK_RECONCILIATION_CLOCK_WAIT_MS,
          })
        : null;
    if (snapshot.playback.state === 'playing' && !clock) {
      const playback = snapshot.playback;
      // A checkpoint this device has yet to start waits for the first clock
      // sample instead of the next heartbeat.
      if (
        restoreIsCurrent() &&
        ports.isPlaylistLeaseCurrent(lease) &&
        playback.revision > state.lastAppliedRevision &&
        playback.revision >= state.highestKnownRevision &&
        !hasNewerServerPlaybackTransition(playback.revision)
      ) {
        restoreAtFirstClockSample(
          playback.revision,
          () => snapshotOwner() && ports.isPlaylistLeaseCurrent(lease),
        );
      }
      return;
    }
    if (!restoreIsCurrent() || !ports.isPlaylistLeaseCurrent(lease)) return;
    if (snapshot.playback.revision === state.lastAppliedRevision) {
      const recovered = await recoverCancelledAppliedPlaybackCheckpoint(
        snapshot.playback,
        snapshot.roomCode,
        snapshot.presence.coordinatorEpoch,
        restoreIsCurrent,
        true,
        clock,
      );
      if (recovered === null) {
        await realignDriftedFile(
          snapshot.playback,
          snapshot.roomCode,
          snapshot.presence.coordinatorEpoch,
          restoreIsCurrent,
          clock,
        );
      }
      return;
    }
    await restorePlaybackCheckpoint(
      snapshot.playback,
      snapshot.roomCode,
      snapshot.presence.coordinatorEpoch,
      restoreIsCurrent,
      clock ? Date.now() + clock.offsetMs : 0,
      clock,
    );
  }

  /**
   * Called before the lifecycle of a lapsed presence stops: a reader of what
   * this device still plays of the checkpoint it applied last, for each try to
   * enter the room again.
   */
  function capturePlayingCheckpoint(): () => ProRoomPlayingCheckpoint | null {
    const snapshot = ports.getCanonicalSnapshot();
    const playback = snapshot?.playback;
    if (
      !playback?.queueItemId ||
      playback.state !== 'playing' ||
      playback.revision !== state.lastAppliedRevision ||
      playback.revision !== state.highestKnownRevision
    )
      return () => null;
    const queueItemId = playback.queueItemId;
    const roomEpoch = snapshot!.presence.coordinatorEpoch;
    return () => {
      const local = readProPlaybackRunningPosition(playback);
      return (
        local && {
          queueItemId,
          playbackRevision: playback.revision,
          roomEpoch,
          positionSeconds: local.positionSeconds,
        }
      );
    };
  }

  /**
   * Whether the file running here is behind (1) or ahead of (-1) the room by
   * more than a listener should hear, or 0. With a clock error of at most half
   * the round trip, only a drift above twice that is sure to get smaller.
   */
  function fileDriftDirection(
    playback: ProRoomPlaybackCheckpoint,
    clock: ProRoomClockSnapshot,
  ): -1 | 0 | 1 {
    const local = readProPlaybackRunningPosition(playback);
    if (!local) return 0;
    const expected = positionAtServerTime(playback, Date.now() + clock.offsetMs);
    if (local.durationSeconds > 0 && expected >= local.durationSeconds - FILE_SYNC_END_FENCE_SEC)
      return 0;
    const drift = expected - local.positionSeconds;
    const uncertaintySeconds = (clock.rttMs / 2 + CLOCK_COMPARISON_TOLERANCE_MS) / 1_000;
    if (Math.abs(drift) < FILE_SOFT_RESYNC_DRIFT_SEC || Math.abs(drift) <= 2 * uncertaintySeconds)
      return 0;
    return drift > 0 ? 1 : -1;
  }

  /**
   * A stalled output or a slightly different audio clock leaves the file here
   * behind or ahead of the room, and no later revision may come for an hour. A
   * snapshot of the applied revision compares the two with the clock at hand,
   * which costs no request. A drift is confirmed against a new clock round,
   * and then the exact checkpoint is applied again on this device alone.
   */
  async function realignDriftedFile(
    playback: ProRoomPlaybackCheckpoint,
    roomCode: string,
    roomEpoch: number,
    isRequestCurrent: PlaybackCommitOwner,
    clock: ProRoomClockSnapshot | null,
  ): Promise<void> {
    if (
      fileDriftCheck !== null ||
      !clock ||
      playback.state !== 'playing' ||
      playback.youtubeVideoId !== null ||
      performance.now() - lastFileRealignAtMs < FILE_SOFT_RESYNC_COOLDOWN_MS
    )
      return;
    const generation = state.commitGeneration;
    const isCurrent = () =>
      isRequestCurrent() &&
      // An RO-21 pass aligns this file itself, and its hold covers this too.
      state.reconciliationInFlight === null &&
      ports.holdsCheckpointReapply?.() !== true &&
      state.pendingLocalUiControls.size === 0 &&
      playbackReconciliationStillCurrent(playback, roomCode, roomEpoch, generation) &&
      canonicalCheckpointMatches(playback, roomCode, roomEpoch);
    if (!isCurrent()) return;
    const direction = fileDriftDirection(playback, clock);
    if (direction === 0) return;
    const check = {};
    fileDriftCheck = check;
    try {
      const confirmed = await acquirePlaybackClock({
        revision: playback.revision,
        purpose: 'reconcile',
        isCurrent,
        timeoutMs: PLAYBACK_RECONCILIATION_CLOCK_WAIT_MS,
        fresh: true,
      });
      // The same sample again is no second opinion: the next snapshot looks again.
      if (
        !confirmed ||
        confirmed.sampleId === clock.sampleId ||
        !isCurrent() ||
        fileDriftDirection(playback, confirmed) !== direction
      )
        return;
      lastFileRealignAtMs = performance.now();
      const realigned = await reapplyCurrentPlaybackCheckpoint(
        playback,
        roomCode,
        roomEpoch,
        Date.now() + confirmed.offsetMs,
        false,
        isCurrent,
        false,
        confirmed,
      );
      log.info(`[PRO Playback] File drift correction: ${realigned ? 'applied' : 'not applied'}`);
    } finally {
      if (fileDriftCheck === check) fileDriftCheck = null;
    }
  }

  function playbackReconciliationStillCurrent(
    playback: ProRoomPlaybackCheckpoint,
    roomCode: string,
    roomEpoch: number,
    generation: number,
  ): boolean {
    const context = getState('room.context');
    return !!(
      ports.isActive() &&
      generation === state.commitGeneration &&
      context.kind === 'pro' &&
      context.roomId === roomCode &&
      context.epoch === roomEpoch &&
      playback.coordinatorEpoch === roomEpoch &&
      playback.revision === state.lastAppliedRevision &&
      playback.revision === state.highestKnownRevision &&
      !state.activeTransition &&
      !state.commitInFlight.has(playback.revision)
    );
  }

  function recoverCancelledAppliedPlaybackCheckpoint(
    playback: ProRoomPlaybackCheckpoint,
    roomCode: string,
    roomEpoch: number,
    isRequestCurrent: PlaybackCommitOwner,
    allowFollowUp = true,
    clock: ProRoomClockSnapshot | null = captureProRoomServerClockSnapshot(),
  ): Promise<ProPlaybackCommitResult | null> {
    const generation = state.commitGeneration;
    let flight: CancelledCheckpointRecoveryFlight | null = null;
    const isCurrent = () =>
      (flight === null || state.cancelledCheckpointRecovery === flight) &&
      isRequestCurrent() &&
      (playback.state !== 'playing' || (clock !== null && isProRoomClockSnapshotCurrent(clock))) &&
      playbackReconciliationStillCurrent(playback, roomCode, roomEpoch, generation) &&
      canonicalCheckpointMatches(playback, roomCode, roomEpoch);
    if (!isCurrent() || playback.state === 'idle' || !playback.queueItemId) {
      return Promise.resolve(null);
    }
    const existing = state.cancelledCheckpointRecovery;
    if (
      existing &&
      existing.roomCode === roomCode &&
      existing.roomEpoch === roomEpoch &&
      existing.generation === generation &&
      canonicalCheckpointMatches(existing.playback, roomCode, roomEpoch)
    ) {
      // Independent heartbeat/rejoin owners may wait on the same renderer, but
      // a follower must never replace or extend the original owner's liveness.
      const afterRecovery = (result: ProPlaybackCommitResult | null) => {
        if (!isCurrent()) return null;
        if (
          result?.status === 'applied' ||
          !allowFollowUp ||
          !hasCancelledProPlaybackCheckpointRecovery(roomCode, roomEpoch, playback.revision)
        )
          return result;
        return recoverCancelledAppliedPlaybackCheckpoint(
          playback,
          roomCode,
          roomEpoch,
          isRequestCurrent,
          false,
          clock,
        );
      };
      return existing.promise.then(afterRecovery, () => afterRecovery(null));
    }
    if (!hasCancelledProPlaybackCheckpointRecovery(roomCode, roomEpoch, playback.revision)) {
      return Promise.resolve(null);
    }
    // RO-21 (2026-11-18): from the press of this device's own share until its
    // start settles, and while that share is live, the recovery stays owed but
    // does not start here (a heartbeat's, or a follower's after the press
    // cancelled the one in flight): its preparation's new load epoch would
    // drop the capture, and its playTrack would stop a live share. Once the
    // hold ends, a re-apply pass or the next heartbeat starts it.
    if (ports.holdsCheckpointReapply?.()) return Promise.resolve(null);
    const authority = playbackAuthorityFor(
      roomCode,
      roomEpoch,
      playback.revision,
      `snapshot_${playback.revision}`,
    );
    const timing = () => ({
      positionSeconds:
        playback.state === 'playing'
          ? playback.positionSeconds +
            Math.max(0, Date.now() + clock!.offsetMs - playback.updatedAtMs) / 1_000
          : playback.positionSeconds,
      scheduleDelayMs: 0,
    });
    flight = {
      playback,
      roomCode,
      roomEpoch,
      generation,
      isCurrent,
      promise: Promise.resolve(null),
    };
    state.cancelledCheckpointRecovery = flight;
    const request = {
      authority,
      committedPlaybackRevision: playback.revision,
      queueItemId: playback.queueItemId,
      state: playback.state,
      ...timing(),
      timingMode: 'scheduled-control' as const,
      youtubeSubIndex: playback.youtubeSubIndex,
      youtubeVideoId: playback.youtubeVideoId,
      isCurrent,
    };
    const reportRecoveredDuration = captureFileDurationReporter(request, isCurrent);
    // The checkpoint this device applied: a participant-local re-apply.
    const operation = recoverCancelledProPlaybackCheckpoint(
      request,
      timing,
      reportRecoveredDuration,
      true,
    )
      .then(async (result) => {
        if (result.reason === 'device-unavailable' && isCurrent()) {
          await invalidateCommittedProPlaybackMedia({ ...request, ...timing() });
        }
        return result;
      })
      .finally(() => {
        if (state.cancelledCheckpointRecovery === flight) state.cancelledCheckpointRecovery = null;
      });
    flight.promise = operation;
    return operation;
  }

  /** Re-apply one exact server revision without manufacturing a new room event. */
  async function reapplyCurrentPlaybackCheckpoint(
    playback: ProRoomPlaybackCheckpoint,
    roomCode: string,
    roomEpoch: number,
    observedServerTimeMs: number,
    rendezvous: boolean,
    isRequestCurrent: () => boolean = canonicalPlaybackCommitOwner,
    preparePaused = false,
    clock: ProRoomClockSnapshot | null = captureProRoomServerClockSnapshot(),
  ): Promise<boolean> {
    if (
      !isRequestCurrent() ||
      (playback.state === 'playing' && (!clock || !isProRoomClockSnapshotCurrent(clock))) ||
      playback.revision <= 0 ||
      playback.state === 'idle' ||
      !playback.queueItemId ||
      playback.revision !== state.lastAppliedRevision ||
      playback.revision !== state.highestKnownRevision ||
      state.activeTransition ||
      state.commitInFlight.has(playback.revision)
    ) {
      return false;
    }

    const cancelledRecovery = await recoverCancelledAppliedPlaybackCheckpoint(
      playback,
      roomCode,
      roomEpoch,
      isRequestCurrent,
      true,
      clock,
    );
    if (cancelledRecovery && cancelledRecovery.status !== 'applied') return false;
    // The heartbeat can have started recovery under this request's owner. Wait
    // for it, then retain explicit sync's own offset/rendezvous application.

    const generation = state.commitGeneration;
    const runningRendezvous = rendezvous && playback.state === 'playing';
    const prepareRenderer = runningRendezvous || (preparePaused && playback.state === 'paused');
    const createAuthority = () =>
      createProPlaybackAuthorityToken({
        roomId: roomCode,
        roomEpoch,
        basePlaybackRevision: playback.revision - 1,
        // A running manual sync uses a participant-local arm/release cycle. The
        // opaque ID never leaves this browser and cannot create a room revision.
        // A paused renderer destroyed by system audio also needs preparation;
        // its exact checkpoint is committed without a running timeline/lead.
        transitionId: prepareRenderer
          ? `local_sync_${playback.revision}_${++state.reconciliationSequence}`
          : null,
      });
    const authority = createAuthority();
    // `observedServerTimeMs` is either a timestamp carried by the command
    // response or a clock value read only after fresh calibration. Never mix an
    // uncalibrated local wall clock into this server-timeline calculation: a
    // manually skewed device clock could otherwise seek hours away.
    const serverNow = clock ? Date.now() + clock.offsetMs : observedServerTimeMs;
    const canonicalPositionNow =
      playback.state === 'playing'
        ? playback.positionSeconds + Math.max(0, serverNow - playback.updatedAtMs) / 1_000
        : playback.positionSeconds;
    const isCurrent = () =>
      isRequestCurrent() &&
      (playback.state !== 'playing' || (clock !== null && isProRoomClockSnapshotCurrent(clock))) &&
      playbackReconciliationStillCurrent(playback, roomCode, roomEpoch, generation);
    if (!isCurrent()) return false;

    if (prepareRenderer) {
      // A YouTube iframe that seeks at the release instant starts late by its
      // seek latency. Like a server PREPARE/COMMIT, choose the release instant
      // first and settle at that exact position so release only plays. Files
      // keep the post-preparation projection; their scheduled start never seeks.
      const planYouTubeRelease =
        runningRendezvous && clock !== null && playback.youtubeVideoId !== null;
      // This iframe or file is silent while it prepares. Show the shared loading
      // state meanwhile, so the transport is a spinner that still takes Pause
      // rather than a Play button over a silent endpoint (foreground recovery,
      // Sync, a rejoining Play).
      const rejoinUiId = runningRendezvous
        ? `${LOCAL_REALIGNMENT_UI_PREFIX}rejoin_${++localRejoinUiSequence}`
        : null;
      if (rejoinUiId) beginPlaybackTransitionUi(rejoinUiId);
      try {
        let attemptAuthority = authority;
        for (let attempt = 1; ; attempt += 1) {
          const plannedExecuteAtMs =
            planYouTubeRelease && clock
              ? Date.now() + clock.offsetMs + localYouTubeRejoinLeadMs()
              : null;
          const preparationStartedAtMs = performance.now();
          let prepared: ProPlaybackPrepareResult;
          try {
            prepared = await prepareWithDurationReport(
              {
                authority: attemptAuthority,
                queueItemId: playback.queueItemId,
                positionSeconds:
                  plannedExecuteAtMs === null
                    ? canonicalPositionNow
                    : positionAtServerTime(playback, plannedExecuteAtMs),
                youtubeSubIndex: playback.youtubeSubIndex,
                youtubeVideoId: playback.youtubeVideoId,
                isCurrent,
              },
              isCurrent,
              prepareCurrentProPlaybackRendezvousAuthority,
            );
          } catch (error) {
            cancelProPlaybackPreparation(attemptAuthority);
            throw error;
          }
          if (prepared.status !== 'ready' || !isCurrent()) {
            cancelProPlaybackPreparation(attemptAuthority);
            // The arm paused this endpoint while preparing. A YouTube rejoin that
            // only timed out on a present player must not leave a running room
            // silent here until the next server transition; rejoin directly
            // (late, but audible) instead. A missing or locked player cannot.
            if (
              planYouTubeRelease &&
              prepared.status === 'failed' &&
              prepared.reason === 'timeout' &&
              clock &&
              isCurrent()
            ) {
              return await reconcileDirectly(
                createProPlaybackAuthorityToken({
                  roomId: roomCode,
                  roomEpoch,
                  basePlaybackRevision: playback.revision - 1,
                  transitionId: null,
                }),
                positionAtServerTime(playback, Date.now() + clock.offsetMs),
              );
            }
            return false;
          }
          if (plannedExecuteAtMs !== null) {
            recordLocalYouTubePreparation(performance.now() - preparationStartedAtMs);
          }

          const releaseNowMs = clock ? Date.now() + clock.offsetMs : observedServerTimeMs;
          let executeAtMs: number;
          if (
            plannedExecuteAtMs !== null &&
            plannedExecuteAtMs - releaseNowMs >= LOCAL_YOUTUBE_REJOIN_MIN_RELEASE_MS
          ) {
            executeAtMs = plannedExecuteAtMs;
          } else if (plannedExecuteAtMs !== null && attempt === 1) {
            // Preparation overran its planned instant. The iframe is warm now, so
            // re-arm once at a fresh (re-measured) instant instead of seeking
            // during release.
            cancelProPlaybackPreparation(attemptAuthority);
            if (!isCurrent()) return false;
            attemptAuthority = createAuthority();
            continue;
          } else {
            // Files, paused renderers, and a second YouTube overrun: rebase the
            // target after preparation, then release at one future server instant
            // so this endpoint rejoins the running timeline rather than
            // hard-seeking at an arbitrary response-arrival time.
            executeAtMs =
              releaseNowMs + (runningRendezvous ? PLAYBACK_RECONCILIATION_RENDEZVOUS_LEAD_MS : 0);
          }
          const rendezvousPosition = positionAtServerTime(playback, executeAtMs);
          if (!isCurrent()) {
            cancelProPlaybackPreparation(attemptAuthority);
            return false;
          }
          let result: ProPlaybackCommitResult;
          try {
            result = await rendezvousCurrentProPlaybackAuthority({
              authority: attemptAuthority,
              committedPlaybackRevision: playback.revision,
              queueItemId: playback.queueItemId,
              state: playback.state,
              positionSeconds: rendezvousPosition,
              scheduleDelayMs: Math.max(0, executeAtMs - releaseNowMs),
              timingMode: 'scheduled-control',
              youtubeSubIndex: playback.youtubeSubIndex,
              youtubeVideoId: playback.youtubeVideoId,
              isCurrent,
            });
          } catch (error) {
            cancelProPlaybackPreparation(attemptAuthority);
            throw error;
          }
          if (result.status !== 'applied') cancelProPlaybackPreparation(attemptAuthority);
          return result.status === 'applied' && isCurrent();
        }
      } finally {
        if (rejoinUiId) settlePlaybackTransitionUi(rejoinUiId);
      }
    }

    return reconcileDirectly(authority, canonicalPositionNow);

    async function reconcileDirectly(
      directAuthority: ProPlaybackAuthorityToken,
      positionSeconds: number,
    ): Promise<boolean> {
      if (!isCurrent()) return false;
      const result = await reconcileCurrentProPlaybackAuthority({
        authority: directAuthority,
        committedPlaybackRevision: playback.revision,
        queueItemId: playback.queueItemId,
        state: playback.state,
        positionSeconds,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
        youtubeSubIndex: playback.youtubeSubIndex,
        youtubeVideoId: playback.youtubeVideoId,
        isCurrent,
      });
      return result.status === 'applied' && isCurrent();
    }
  }

  function reconciliationOptionsCover(
    running: Readonly<PlaybackReconciliationOptions>,
    requested: Readonly<PlaybackReconciliationOptions>,
  ): boolean {
    return (
      (!running.youtubeOnly || requested.youtubeOnly) &&
      (running.rendezvous || !requested.rendezvous) &&
      (running.preparePaused || !requested.preparePaused)
    );
  }

  function sameReconciliationOwner(
    left: Readonly<ProRoomPlaybackReconciliationLiveness>,
    right: Readonly<ProRoomPlaybackReconciliationLiveness>,
  ): boolean {
    return left.identity === right.identity;
  }

  function mergeReconciliationOptions(
    left: Readonly<PlaybackReconciliationOptions>,
    right: Readonly<PlaybackReconciliationOptions>,
  ): PlaybackReconciliationOptions {
    return {
      showLoading: false,
      // false means all supported media and is therefore the stronger request.
      youtubeOnly: left.youtubeOnly && right.youtubeOnly,
      rendezvous: left.rendezvous || right.rendezvous,
      preparePaused: left.preparePaused || right.preparePaused,
      owner: left.owner,
    };
  }

  function withReconciliationLoading(
    promise: Promise<boolean>,
    showLoading: boolean,
  ): Promise<boolean> {
    if (!showLoading) return promise;
    const transitionUiId = `${LOCAL_REALIGNMENT_UI_PREFIX}reconcile_${++state.reconciliationSequence}`;
    beginPlaybackTransitionUi(transitionUiId);
    return promise.finally(() => settlePlaybackTransitionUi(transitionUiId));
  }

  function enqueuePlaybackReconciliation(
    options: Readonly<PlaybackReconciliationOptions>,
  ): Promise<boolean> {
    const schedulerGeneration = state.reconciliationSchedulerGeneration;
    const existing = state.queuedReconciliations.find(
      (candidate) =>
        candidate.schedulerGeneration === schedulerGeneration &&
        sameReconciliationOwner(candidate.options.owner, options.owner) &&
        candidate.options.owner.isCurrent(),
    );
    if (existing) {
      existing.options = mergeReconciliationOptions(existing.options, options);
      return existing.promise;
    }

    let resolvePromise!: (value: boolean) => void;
    let rejectPromise!: (reason: unknown) => void;
    const promise = new Promise<boolean>((resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    });
    state.queuedReconciliations.push({
      options: { ...options, showLoading: false },
      promise,
      resolve: resolvePromise,
      reject: rejectPromise,
      schedulerGeneration,
    });
    return promise;
  }

  function drainQueuedPlaybackReconciliations(): void {
    if (state.reconciliationInFlight) return;
    while (state.queuedReconciliations.length > 0) {
      const queued = state.queuedReconciliations.shift()!;
      if (
        !ports.isActive() ||
        queued.schedulerGeneration !== state.reconciliationSchedulerGeneration ||
        !queued.options.owner.isCurrent()
      ) {
        queued.resolve(false);
        continue;
      }
      const operation = startPlaybackReconciliation(queued.options);
      void operation.then(queued.resolve, queued.reject);
      return;
    }
  }

  function startPlaybackReconciliation(
    options: Readonly<PlaybackReconciliationOptions>,
  ): Promise<boolean> {
    const schedulerGeneration = state.reconciliationSchedulerGeneration;
    const flight: PlaybackReconciliationFlight = {
      options: { ...options, showLoading: false },
      promise: Promise.resolve(false),
      schedulerGeneration,
    };
    state.reconciliationInFlight = flight;
    const requestStillCurrent = () =>
      ports.isActive() &&
      schedulerGeneration === state.reconciliationSchedulerGeneration &&
      options.owner.isCurrent();
    reconciliationCommitOwners.add(requestStillCurrent);
    const operation = (async () => {
      if (!requestStillCurrent()) return false;
      await ports.runHeartbeat(true, true, requestStillCurrent);
      if (!requestStillCurrent()) return false;
      const snapshot = ports.getCanonicalSnapshot();
      const context = getState('room.context');
      if (
        !requestStillCurrent() ||
        !snapshot ||
        context.kind !== 'pro' ||
        context.roomId !== snapshot.roomCode ||
        context.epoch !== snapshot.presence.coordinatorEpoch
      ) {
        return false;
      }
      const playback = snapshot.playback;
      const item = playback.queueItemId
        ? snapshot.playlist.find((candidate) => candidate.queueItemId === playback.queueItemId)
        : null;
      if (options.youtubeOnly && item?.source.kind !== 'youtube') return false;

      let clock: ProRoomClockSnapshot | null = null;
      if (playback.state === 'playing') {
        // Heartbeat snapshots intentionally omit a wall-clock field. Require a
        // fresh control-channel sample before extrapolating a running checkpoint;
        // paused/idle checkpoints carry an exact position and need no clock.
        // The timeout is duration-based and therefore independent of a skewed
        // client Date clock.
        if (!requestStillCurrent()) return false;
        clock = await acquirePlaybackClock({
          revision: playback.revision,
          purpose: 'reconcile',
          isCurrent: requestStillCurrent,
          timeoutMs: PLAYBACK_RECONCILIATION_CLOCK_WAIT_MS,
          fresh: true,
          serverDeadlineAtMs: Number.MAX_SAFE_INTEGER,
        });
        if (!requestStillCurrent() || !clock) return false;
      }

      if (playback.revision > state.lastAppliedRevision) {
        if (!requestStillCurrent()) return false;
        await restorePlaybackCheckpoint(
          playback,
          snapshot.roomCode,
          snapshot.presence.coordinatorEpoch,
          requestStillCurrent,
          clock ? Date.now() + clock.offsetMs : 0,
          clock,
        );
        if (!requestStillCurrent()) return false;
        const commit = state.commitInFlight.get(playback.revision);
        if (commit) await commit.promise;
        return requestStillCurrent() && playback.revision === state.lastAppliedRevision;
      }
      if (playback.revision < state.lastAppliedRevision) return false;
      if (!requestStillCurrent()) return false;
      // A same-revision restore can have applied while its release and
      // bookkeeping are still settling. Let it finish rather than report this
      // explicit request as not ready, then re-arm from the settled state.
      const settling = state.commitInFlight.get(playback.revision);
      if (settling) {
        await settling.promise.catch(() => undefined);
        if (!requestStillCurrent()) return false;
      }
      return reapplyCurrentPlaybackCheckpoint(
        playback,
        snapshot.roomCode,
        snapshot.presence.coordinatorEpoch,
        clock ? Date.now() + clock.offsetMs : 0,
        options.rendezvous,
        requestStillCurrent,
        options.preparePaused,
        clock,
      );
    })().finally(() => {
      if (state.reconciliationInFlight !== flight) return;
      state.reconciliationInFlight = null;
      drainQueuedPlaybackReconciliations();
    });
    flight.promise = operation;
    return operation;
  }

  function reconcileActiveProRoomPlayback(
    options: Readonly<{
      showLoading: boolean;
      youtubeOnly: boolean;
      rendezvous: boolean;
      preparePaused?: boolean;
      liveness?: ProRoomPlaybackReconciliationLiveness;
    }>,
  ): Promise<boolean> {
    const normalized: PlaybackReconciliationOptions = {
      showLoading: false,
      youtubeOnly: options.youtubeOnly,
      rendezvous: options.rendezvous,
      preparePaused: options.preparePaused ?? false,
      owner: options.liveness ?? defaultPlaybackReconciliationOwner,
    };
    if (!normalized.owner.isCurrent()) return Promise.resolve(false);

    const current = state.reconciliationInFlight;
    let operation: Promise<boolean>;
    if (!current) {
      operation = startPlaybackReconciliation(normalized);
    } else if (
      current.schedulerGeneration === state.reconciliationSchedulerGeneration &&
      sameReconciliationOwner(current.options.owner, normalized.owner) &&
      current.options.owner.isCurrent() &&
      reconciliationOptionsCover(current.options, normalized)
    ) {
      operation = current.promise;
    } else {
      operation = enqueuePlaybackReconciliation(normalized);
    }
    return withReconciliationLoading(operation, options.showLoading);
  }

  function requestReconciliation(
    options: Readonly<{
      showLoading?: boolean;
      liveness?: ProRoomPlaybackReconciliationLiveness;
    }> = {},
  ): Promise<boolean> {
    return reconcileActiveProRoomPlayback({
      showLoading: options.showLoading ?? true,
      youtubeOnly: false,
      rendezvous: true,
      liveness: options.liveness,
    });
  }

  /** `keepsResidentMedia`: the same room is entered again and its media goes on here. */
  function resetPlaylistRuntime(keepsResidentMedia = false): void {
    residentMediaKept = keepsResidentMedia;
    cancelClockRequests();
    clockRecoveryRevision = -1;
    localYouTubePreparationSamples.length = 0;
    resetDurationReports();
    controlChannelGeneration += 1;
    controlChannelRecovering = false;
    invalidateSnapshotPlaybackOwner();
    commandPlayback = null;
    unplayableMedia = null;
    commandMediaGeneration += 1;
    state.cancelledCheckpointRecovery = null;
    localSharePressRevision = null;
    state.commandGeneration += 1;
    const transition = state.activeTransition;
    if (transition) {
      transition.clockAbort.abort();
      cancelProPlaybackPreparation(transition.authority);
    }
    state.activeTransition = null;
    resetPlaybackTransitionUi();
    state.commitInFlight.clear();
    state.commitFollowUps.clear();
    state.commitGeneration += 1;
    state.commitTail = Promise.resolve();
    state.commandTail = Promise.resolve();
    state.highestKnownRevision = -1;
    state.lastAppliedRevision = -1;
    state.lastAppliedCheckpoint = null;
    clearLocalPlaybackUiControls();
    resetProPlaybackAuthorityHooks();
  }

  function stopLifecycle(): void {
    cancelClockRequests();
    clockRecoveryRevision = -1;
    resetDurationReports();
    controlChannelGeneration += 1;
    controlChannelRecovering = false;
    unregisterSystemAudioState?.();
    unregisterSystemAudioState = null;
    snapshotPlaybackBlocked = false;
    invalidateSnapshotPlaybackOwner();
    commandPlayback = null;
    unplayableMedia = null;
    commandMediaGeneration += 1;
    state.cancelledCheckpointRecovery = null;
    localSharePressRevision = null;
    unregisterLocalTimeline?.();
    unregisterLocalTimeline = null;
    unregisterCommandAuthority?.();
    unregisterCommandAuthority = null;
    commandAuthorityGeneration += 1;
    state.commandGeneration += 1;
    state.reconciliationSchedulerGeneration += 1;
    state.reconciliationInFlight = null;
    for (const queued of state.queuedReconciliations) queued.resolve(false);
    state.queuedReconciliations = [];
    state.commitFollowUps.clear();
    state.unregisterCommandHandler?.();
    state.unregisterCommandHandler = null;
    const transition = state.activeTransition;
    if (transition) {
      transition.clockAbort.abort();
      cancelProPlaybackPreparation(transition.authority);
    }
    state.activeTransition = null;
    resetPlaybackTransitionUi();
    state.commitGeneration += 1;
    clearLocalPlaybackUiControls();
    resetProPlaybackAuthorityHooks();
  }

  function startLifecycle(): void {
    unregisterSystemAudioState?.();
    invalidateSnapshotPlaybackOwner();
    unregisterSystemAudioState = bus.on(
      'pro-system-audio:state-changed',
      observeSystemAudioOwnership,
    );
    observeSystemAudioOwnership(getProSystemAudioViewState());
    unregisterCommandAuthority?.();
    unregisterCommandAuthority = bus.on('state:room.context', () => {
      const context = getState('room.context');
      // A revoke/regrant cycle must not revive queued gestures. Canonical
      // PREPARE/COMMIT handling remains independent of this local authority.
      if (context.kind !== 'pro' || !context.capabilities.includes('playback.control')) {
        commandAuthorityGeneration += 1;
      }
    });
    unregisterLocalTimeline?.();
    unregisterLocalTimeline = registerProRoomLocalPlaybackTimeline({
      getSnapshot: ports.getCanonicalSnapshot,
      getServerNow: getProRoomServerNow,
      isClockCalibrated: isProRoomServerClockCalibrated,
      captureLiveness(revision) {
        const lease = ports.capturePlaylistLease();
        const generation = state.commitGeneration;
        const roomSignal = ports.getRoomAbortSignal();
        if (!lease) return null;
        return () =>
          ports.isActive() &&
          !roomSignal?.aborted &&
          ports.isPlaylistLeaseCurrent(lease) &&
          generation === state.commitGeneration &&
          revision === state.lastAppliedRevision &&
          revision === state.highestKnownRevision &&
          !state.activeTransition &&
          state.commitInFlight.size === 0 &&
          !state.cancelledCheckpointRecovery &&
          !state.reconciliationInFlight;
      },
    });
    state.unregisterCommandHandler?.();
    state.unregisterCommandHandler = registerProPlaybackCommandHandler(
      (intent) => enqueuePlaybackIntent(intent),
      readTargetPosition,
    );
  }

  function beginControlChannelRecovery(): number {
    cancelClockRequests();
    controlChannelGeneration += 1;
    controlChannelRecovering = true;
    const transition = state.activeTransition;
    if (transition && !state.commitInFlight.has(transition.event.target.revision)) {
      transition.clockAbort.abort();
      cancelProPlaybackPreparation(transition.authority);
      if (state.activeTransition === transition) {
        state.activeTransition = null;
        settlePlaybackTransitionUi(transition.event.transitionId);
      }
    }
    return controlChannelGeneration;
  }

  function completeControlChannelRecovery(generation: number): void {
    if (generation === controlChannelGeneration) controlChannelRecovering = false;
  }

  function resolveProjectedQueueItemId(snapshot: ProRoomSnapshot): QueueItemId | null {
    const transition = state.activeTransition;
    const context = getState('room.context');
    const target = transition?.event.target.queueItemId;
    if (
      !transition ||
      !target ||
      !ports.isActive() ||
      transition.clockAbort.signal.aborted ||
      context.kind !== 'pro' ||
      context.roomId !== snapshot.roomCode ||
      transition.authority.roomId !== snapshot.roomCode ||
      transition.authority.roomEpoch !== context.epoch ||
      snapshot.playback.coordinatorEpoch !== context.epoch ||
      snapshot.playback.revision !== transition.event.basePlaybackRevision ||
      getState('playlist.currentQueueItemId') !== target
    ) {
      return snapshot.currentQueueItemId;
    }

    // A queue-only mutation still describes the committed selection, while
    // the local endpoint may already be preparing the server's next target.
    // Retain only that exact live target with an unchanged canonical source;
    // deletion, source replacement, and newer playback remain authoritative.
    const previous = ports
      .getPlaylistSnapshot()
      ?.playlist.find((item) => item.queueItemId === target);
    const incoming = snapshot.playlist.find((item) => item.queueItemId === target);
    return previous &&
      incoming &&
      JSON.stringify(previous.source) === JSON.stringify(incoming.source)
      ? target
      : snapshot.currentQueueItemId;
  }

  return {
    resolveProjectedQueueItemId,
    acceptPrepare: acceptPlaybackPrepare,
    acceptCancel: acceptPlaybackCancel,
    acceptCommit: acceptPlaybackCommit,
    enqueueIntent: enqueuePlaybackIntent,
    requestFirstAppendSelection,
    restorePersistedPlayback,
    requestReconciliation,
    reconcile: reconcileActiveProRoomPlayback,
    holdCatchUpForLocalShare,
    settleCheckpointReplacedByShare,
    startLifecycle,
    stopLifecycle,
    capturePlayingCheckpoint,
    resetPlaylistRuntime,
    beginControlChannelRecovery,
    completeControlChannelRecovery,
  };
}

/** Owns the PRO playback prepare/commit/intent/reconciliation state machine. */
export class ProRoomPlaybackController {
  private readonly state = createInitialState();
  private readonly implementation: ProRoomPlaybackImplementation;

  constructor(ports: ProRoomPlaybackControllerPorts) {
    this.implementation = createImplementation(ports, this.state);
  }

  resolveProjectedQueueItemId(snapshot: ProRoomSnapshot): QueueItemId | null {
    return this.implementation.resolveProjectedQueueItemId(snapshot);
  }

  acceptPrepare(event: ProRoomPlaybackPrepareEvent, receivedAtMs?: number): void {
    this.implementation.acceptPrepare(event, receivedAtMs);
  }

  acceptCancel(transitionId: string): void {
    this.implementation.acceptCancel(transitionId);
  }

  acceptCommit(event: ProRoomPlaybackCommitEvent, isRequestCurrent?: PlaybackCommitOwner): void {
    this.implementation.acceptCommit(event, isRequestCurrent);
  }

  enqueueIntent(intent: Readonly<ProPlaybackUserIntent>): Promise<void> {
    return this.implementation.enqueueIntent(intent);
  }

  requestFirstAppendSelection(
    request: Readonly<ProRoomFirstAppendSelectionRequest>,
    signal?: AbortSignal,
    lease?: ProRoomPlaybackPlaylistLease,
  ): Promise<void> {
    return this.implementation.requestFirstAppendSelection(request, signal, lease);
  }

  restorePersistedPlayback(
    snapshot: ProRoomSnapshot,
    isRequestCurrent?: PlaybackCommitOwner,
  ): Promise<void> {
    return this.implementation.restorePersistedPlayback(snapshot, isRequestCurrent);
  }

  requestReconciliation(
    options: Readonly<{
      showLoading?: boolean;
      liveness?: ProRoomPlaybackReconciliationLiveness;
    }> = {},
  ): Promise<boolean> {
    return this.implementation.requestReconciliation(options);
  }

  reconcile(
    options: Readonly<{
      showLoading: boolean;
      youtubeOnly: boolean;
      rendezvous: boolean;
      preparePaused?: boolean;
      liveness?: ProRoomPlaybackReconciliationLiveness;
    }>,
  ): Promise<boolean> {
    return this.implementation.reconcile(options);
  }

  /**
   * RO-21: the press of this device's own system-audio share (runtime.ts), in
   * its own turn. Records the revision it knew, cancels the catch-up a
   * reconciliation pass is preparing and returns whether it cancelled one.
   */
  holdCatchUpForLocalShare(): boolean {
    return this.implementation.holdCatchUpForLocalShare();
  }

  /**
   * RO-21: a share replaced this device's playback after its last press
   * (runtime.ts). Settles the checkpoint known at the press as the share's
   * stop left it, so the share's end restores it under the post-share rule.
   */
  settleCheckpointReplacedByShare(): void {
    this.implementation.settleCheckpointReplacedByShare();
  }

  startLifecycle(): void {
    this.implementation.startLifecycle();
  }

  stopLifecycle(): void {
    this.implementation.stopLifecycle();
  }

  capturePlayingCheckpoint(): () => ProRoomPlayingCheckpoint | null {
    return this.implementation.capturePlayingCheckpoint();
  }

  resetPlaylistRuntime(keepsResidentMedia = false): void {
    this.implementation.resetPlaylistRuntime(keepsResidentMedia);
  }

  beginControlChannelRecovery(): number {
    return this.implementation.beginControlChannelRecovery();
  }

  completeControlChannelRecovery(generation: number): void {
    this.implementation.completeControlChannelRecovery(generation);
  }
}
