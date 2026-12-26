// Resource owner: RO-01 (the AudioContext running state; target single owner).
/**
 * Recover the shared Web Audio output after an OS-level interruption.
 *
 * Ordinary suspended/interrupted contexts may auto-resume. A WebKit context
 * whose state says `running` while its clock is frozen follows a stricter
 * three-step protocol: finish one native suspend, resume synchronously from a
 * trusted gesture, then commit only after a clock probe succeeds.
 *
 * Since App 9.0.850 the owner also keeps a room's output from going fully
 * silent (the output keepalive, which the engine's binding seats), and lets a
 * room start go on while the page is hidden on a clock that kept running: a
 * server-committed PRO start since 9.0.850, a Standard room's host and guest
 * starts since 9.0.851.
 */

import { bus } from '../core/events.ts';
import { PLAYBACK_STATE } from '../core/constants.ts';
import { log } from '../core/log.ts';
import { getState } from '../core/state.ts';
import { delay } from '../core/timers.ts';
import type { ResidentFile } from '../types/index.ts';
import {
  captureLocalFileOutputIdentity,
  localFileOutputIdentitiesEqual,
  type LocalFileOutputIdentity,
} from '../player/local-file-output-identity.ts';
import {
  isStandardRoomSessionActive,
  subscribeRoomAuthorityLifecycle,
} from '../rooms/authority.ts';
import {
  AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE,
  AUDIO_HIDDEN_START_MIN_WINDOW_MS,
  AUDIO_LATE_SUSPEND_FENCE_MS,
  AUDIO_OUTPUT_KEEPALIVE_FREQUENCY_HZ,
  AUDIO_OUTPUT_KEEPALIVE_LEVEL_DBFS,
  AUDIO_RECOVERY_CLOCK_REQUIREMENT_WAIT_MS,
  AUDIO_RECOVERY_GESTURE_WAIT_MS,
  AUDIO_RECOVERY_RESUME_DEADLINE_MS,
  AUDIO_RETIRED_SUSPEND_CLEANUP_DEADLINE_MS,
  AUDIO_SUSPEND_MAX_ATTEMPTS,
  AUDIO_SUSPEND_PREPARE_DEADLINE_MS,
  AUDIO_SUSPEND_WATCHDOG_MS,
  BACKGROUND_FILE_OUTPUT_CONTINUITY_TOLERANCE_SECONDS,
  isAudioContextPrepared,
} from './context-protocol.ts';
import {
  getExistingAudioContext,
  probeAudioContextHealth,
  restartAudioContextFromGesture,
} from './context.ts';
import {
  CONTEXT_RECOVERED_REJOINS,
  DEADLINE_AUTO_RESUME,
  DEADLINE_CLOCK_REQUIREMENT,
  DEADLINE_GESTURE_FLOW,
  DEADLINE_GESTURE_RESUME,
  DEADLINE_LATE_SUSPEND_FENCE,
  DEADLINE_PLAY_REQUEST_PREPARE,
  DEADLINE_PLAY_REQUEST_RESUME,
  DEADLINE_PLAY_REQUEST_WATCHDOG,
  DEADLINE_RETIRE_CLEANUP,
  DEADLINE_SCOPE_PREPARE,
  DEADLINE_SCOPE_WATCHDOG,
  DEADLINES_WATCHED,
  RESUME_AUTO,
  RESUME_DIALOG,
  RESUME_PLAY_GESTURE,
  RESUME_PLAY_REQUEST,
  RESUME_RETIRE,
  TAPS_REFUSED,
  countAudioRecovery,
  countAudioRecoveryPhase,
  countAudioSuspend,
  raceAudioRecoveryDeadline,
  registerAudioRecoveryOwner,
} from './output-recovery-counters.ts';

let foregroundClockHealthGeneration = 0;

/** The wall clock (Date.now()) and the context's clock, read together while hidden. */
interface HiddenClockSample {
  readonly wallMs: number;
  readonly contextSeconds: number;
}

/** Where a hidden start's clock check measures from (App 9.0.850). */
interface HiddenStartClockSample extends HiddenClockSample {
  /**
   * The clock kept up over the window that set this point; the hidden edge
   * counts as kept up. false after a refusal, and since App 9.0.851 after a
   * hidden resume that ended a loss past the budget: a start measured from
   * here then needs a window of at least AUDIO_HIDDEN_START_MIN_WINDOW_MS.
   */
  readonly keptUp: boolean;
}

interface ForegroundClockHealthIncident {
  readonly context: AudioContext;
  readonly token: object;
  readonly generation: number;
  /**
   * Proof that the native clock continued while hidden, null for an incident
   * armed with no hidden boundary. The visible return's continuity test
   * measures from here: the hidden edge, moved since App 9.0.850 to each
   * hidden start the clock check lets through, so it measures the output that
   * start began (admitHiddenFileStart). A hidden resume leaves it, so the
   * return still measures a loss the resume ended.
   */
  hiddenSample: HiddenClockSample | null;
  /**
   * A hidden start's clock check measures from here (App 9.0.850): the hidden
   * edge, then each check over a window of at least
   * AUDIO_HIDDEN_START_MIN_WINDOW_MS, whatever it answered, and since App
   * 9.0.851 each hidden resume that ended a loss past the budget
   * (restartHiddenStartWindowAfterLoss).
   */
  hiddenStartSample: HiddenStartClockSample | null;
  /** Consumed by a healthy sample, which also answers a start still sampling it. */
  clockProved: boolean;
}

/**
 * The phases of a recovery attempt of either scope (Phase 7 7C-5: one
 * union). A play-request attempt starts by parking the context and never
 * waits for an automatic resume, so it takes the last six. Every write goes
 * through setAttemptPhase.
 */
type RecoveryPhase =
  | 'awaiting-resume'
  | 'automatic-resuming'
  | 'preparing-suspend'
  | 'awaiting-gesture'
  | 'gesture-resuming'
  | 'awaiting-clock-verification'
  | 'completed'
  | 'cancelled';

/**
 * One recovery attempt (RO-01; Phase 7 7C-5: one attempt type for both
 * scopes). Its scope tells them apart: the restart a local-file PLAY
 * prepares when its foreground clock check finds the clock frozen
 * ('play-request'), or the playback scope's recovery of what plays
 * ('playback-scope'). Each scope keeps its own slot and its own generation,
 * so retiring an attempt of one never voids the other's.
 */
type RecoveryAttempt = PlayRequestAttempt | PlaybackScopeAttempt;

/** What an attempt of either scope carries; `Result` is its resumes' answer. */
interface RecoveryAttemptBase<Result> {
  readonly context: AudioContext;
  readonly attemptToken: object;
  /** Its scope's generation when it was created. */
  readonly generation: number;
  phase: RecoveryPhase;
  /** Its side of the context's one suspend ledger (Phase 7 7B-4). */
  readonly suspend: AudioContextSuspendRequest;
  gestureResume: Promise<Result> | null;
  /** Its latest recovery resume (Phase 7 7B-5), while that may still promote it. */
  resume: AudioContextResumeFlight<Result> | null;
}

interface PlayRequestAttempt extends RecoveryAttemptBase<PlayRequestResumeResult> {
  readonly scope: 'play-request';
  readonly checkToken: object;
  resolvePrepared: (prepared: boolean) => void;
  readonly whenPrepared: Promise<boolean>;
  preparedSettled: boolean;
  reprepare: PlayRequestAttemptReprepare | null;
  /**
   * A recovery dialog has taken it (claimPlayRequestAttemptForDialog).
   * Only then does the owner park it again after an outside resume and hold
   * the context for its tap: a notice that never became a dialog leaves an
   * attempt no tap can serve.
   */
  dialog: boolean;
  /** Why it ended, read when its phase becomes 'cancelled'. */
  end: PlayRequestAttemptEnd;
  requirementWait: PlayRequestClockRequirementWait | null;
}

interface PlaybackScopeAttempt extends RecoveryAttemptBase<ContextResumeResult> {
  readonly scope: 'playback-scope';
  readonly identity: PlaybackIdentity;
  readonly bindingToken: object;
  automaticResume: Promise<ContextResumeResult> | null;
  automaticHealthProbe: Promise<void> | null;
  completed: boolean;
  rejoinEmitted: boolean;
  cause: RecoveryCause;
  clockVerified: boolean;
  /** The suspend preparation the attempt waits for: true once parked for it, false when it lost. */
  preparation: Promise<boolean> | null;
  settlePreparation: ((prepared: boolean) => void) | null;
  prepareTimedOut: boolean;
  notifyWhenPrepared: boolean;
  preparedNotificationSent: boolean;
  /** A picker return and a refused automatic resume can describe the same interruption. */
  blockedResumeReported: boolean;
  /**
   * A file attempt's own trusted gesture already met a clock still frozen
   * once, and the owner parked it again for one more tap (owner decision
   * 2026-11-10, App 9.0.42). The next frozen tap is rejected.
   */
  frozenTapReparked: boolean;
}

/** A parked attempt being parked again after an outside resume (Phase 7 7B-2). */
interface PlayRequestAttemptReprepare {
  readonly parked: Promise<boolean>;
  readonly settle: (parked: boolean) => void;
}

/**
 * How a play-request attempt ends before its clock check: retired by its
 * owner (its foreground incident consumed elsewhere, its suspend lost),
 * cancelled by a caller that retires its token, or superseded by a newer
 * foreground incident or restart attempt.
 */
type PlayRequestAttemptEnd = 'retired' | 'cancelled' | 'superseded';

type PlayRequestClockRequirementOutcome = 'promoted' | PlayRequestAttemptEnd;

/** The recovery dialog's wait for the attempt's clock requirement (Phase 7 7B-5). */
interface PlayRequestClockRequirementWait {
  readonly settled: Promise<PlayRequestClockRequirementOutcome>;
  readonly settle: (outcome: PlayRequestClockRequirementOutcome) => void;
}

/**
 * One recovery attempt's side of a context's suspend ledger (RO-01, Phase 7
 * 7B-4): the play-request restart's and the playback scope's, both in this
 * file since 7C-4. The ledger keeps one lease and one late-suspend fence per
 * context, so one native suspend at a time; it counts the attempt's suspends
 * and asks the attempt's owner, through these callbacks, about everything
 * that concerns the attempt itself.
 */
interface AudioContextSuspendRequest {
  /** Native suspends the ledger started for this attempt (AUDIO_SUSPEND_MAX_ATTEMPTS at most). */
  suspendPrepareAttempts: number;
  /** The lease it waits on now; only the ledger sets it. */
  suspendLease: AudioContextSuspendLease | null;
  /** The deadline slot (output-recovery-counters.ts) its lease watchdog counts. */
  readonly watchdogSlot: number;
  /** Current and still waiting for its suspend, so a landed suspend parks the context for it. */
  readonly preparing: () => boolean;
  /** A suspend that lands inside the late fence parks the context for it. */
  readonly takesLateSuspend: () => boolean;
  /** The context is parked for it. */
  readonly parked: () => void;
  /** Its lease ended for nobody, or a later request took its place: the attempt retires. */
  readonly lost: () => void;
  /** It no longer waited when its lease watchdog or the late fence ran out. */
  readonly stale: () => void;
  /** Its two suspends were lost. */
  readonly exhausted: () => void;
  /** Its suspend was lost; the next one waits for the late fence to close. */
  readonly retrying: () => void;
}

interface AudioContextSuspendLease {
  readonly context: AudioContext;
  owner: AudioContextSuspendRequest | null;
  settled: boolean;
  abandoned: boolean;
  nativeResolvedWithoutPrepared: boolean;
  watchdogToken: object | null;
  /** Its first owner's slot, counted when no owner is left at its watchdog. */
  readonly watchdogSlot: number;
}

/** The 250 ms after a lease was given up, in which its suspend may still land. */
interface AudioContextLateSuspendFence {
  /** The attempt whose next suspend waits for the fence to close. */
  successor: AudioContextSuspendRequest | null;
}

/** The playback scope's binding in a context's dispatcher. */
interface AudioContextStateBinding {
  /**
   * First in every dispatch. `ledgerKeepsState` is true for a parked state
   * that a live lease, the late fence or a play-request restart owns, which
   * the dispatch hands to them next.
   */
  readonly judge: (ledgerKeepsState: boolean) => void;
  /** After the retired-suspend cleanup: adopt a context it left parked, or re-park a woken one. */
  readonly adoptRetiredSuspend: () => void;
  /**
   * A suspend landed inside the late fence with no attempt to take it. True
   * when the binding handled it: as an interruption, as outside the fence,
   * for playback that has no recovery dialog; false leaves it to the ledger,
   * which undoes it.
   */
  readonly takeLateSuspend: () => boolean;
}

/**
 * One recovery attempt's side of a native resume (RO-01, Phase 7 7B-5): the
 * play-request restart's gesture resume and the playback scope's gesture
 * and automatic resumes go through one implementation,
 * requestAudioContextResume. These callbacks are each owner's own step
 * rules.
 */
interface AudioContextResumeRequest<Result> {
  /** Its count slot and its deadline's (output-recovery-counters.ts), by owner and source. */
  readonly resumeSlot: number;
  readonly deadlineSlot: number;
  /** The owner still holds the attempt. */
  readonly holds: () => boolean;
  /**
   * The context runs for this resume: the attempt goes on to its clock check.
   * `callerWaits` is false once the deadline has answered the caller, so no
   * caller checks this late running state (fix lane G7).
   */
  readonly promoted: (callerWaits: boolean) => void;
  /** The deadline passed, or the resume was refused, without the context running. */
  readonly missed: () => void;
  /** The resume brought the context to running for an attempt it no longer promotes. */
  readonly landed: () => void;
  /**
   * What the caller gets: at the deadline the context runs ('running') or
   * not ('not-running'), the native resume was refused ('refused'), or the
   * owner no longer held the attempt ('lost').
   */
  readonly result: (outcome: 'running' | 'not-running' | 'refused' | 'lost') => Result;
}

/** A recovery resume in flight, as its owner keeps it. */
interface AudioContextResumeFlight<Result> {
  /** Settles at the deadline, or when the native resume is refused. */
  readonly settled: Promise<Result>;
  /** The same deadline stays available after an early native settlement. */
  readonly deadline: Promise<void>;
  /** The native call's own settlement, which can come after the deadline or never. */
  readonly native: Promise<void>;
  /** Until the running state promotes it, it is refused, or its owner drops it. */
  readonly active: () => boolean;
  /** The owner retired or replaced its attempt: the resume promotes nothing any more. */
  readonly drop: () => void;
}

/** A recovery resume the dispatcher's last part promotes on `running`. */
interface AudioContextResumeEntry {
  readonly context: AudioContext;
  readonly request: AudioContextResumeRequest<unknown>;
  active: boolean;
  callerWaits: boolean;
}

/** A context's one statechange listener and the parts it calls in its fixed order. */
interface AudioContextStateDispatcher {
  binding: AudioContextStateBinding | null;
  /** Recovery resumes in flight, both owners' (Phase 7 7B-5). */
  readonly resumes: Set<AudioContextResumeEntry>;
  listening: boolean;
  readonly listener: () => void;
}

let pendingForegroundClockHealthIncident: ForegroundClockHealthIncident | null = null;
let pendingPlayRequestAttempt: PlayRequestAttempt | null = null;
let playRequestGeneration = 0;
/** The suspend ledger: one lease and one late fence per context (RO-01, Phase 7 7B-4). */
const suspendLeases = new WeakMap<AudioContext, AudioContextSuspendLease>();
const lateSuspendFences = new WeakMap<AudioContext, AudioContextLateSuspendFence>();
const stateDispatchers = new WeakMap<AudioContext, AudioContextStateDispatcher>();
const retiredSuspendCleanupFlights = new WeakMap<AudioContext, Promise<void>>();

/**
 * Every phase write of an attempt of either scope goes through here (Phase 7
 * 7C-5: one funnel): the /debug counts; and for a play-request attempt a
 * re-park's promise, which settles once the attempt leaves preparing-suspend
 * (true when it is parked for its gesture again), and the dialog's wait for
 * the clock requirement, which settles when the attempt is promoted or ends
 * (Phase 7 7B-5).
 */
function setAttemptPhase(attempt: RecoveryAttempt, phase: RecoveryPhase): void {
  const from = attempt.phase;
  if (from === phase) return;
  attempt.phase = phase;
  countAudioRecoveryPhase(attempt, from, phase);
  if (attempt.scope === 'playback-scope') return;
  const reprepare = attempt.reprepare;
  if (reprepare && phase !== 'preparing-suspend') {
    attempt.reprepare = null;
    reprepare.settle(phase === 'awaiting-gesture');
  }
  const wait = attempt.requirementWait;
  if (wait && (phase === 'awaiting-clock-verification' || phase === 'cancelled')) {
    attempt.requirementWait = null;
    wait.settle(phase === 'cancelled' ? attempt.end : 'promoted');
  }
}

interface ForegroundAudioContextClockHealthCheck {
  readonly context: AudioContext;
  readonly token: object;
  readonly isCurrent: () => boolean;
  /** Another healthy sample settled this incident, and no newer one was armed since. */
  readonly wasProvedHealthy: () => boolean;
  /**
   * Wall time which was not matched by AudioContext.currentTime while hidden:
   * since the hidden edge, or since App 9.0.850 since the last hidden start
   * the clock check let through. `null` means this token was armed as a
   * visible fallback without a hidden boundary, so callers must not infer an
   * output discontinuity from it.
   */
  readonly getHiddenContinuityGapSeconds: () => number | null;
}

/** A play-request restart prepared for a frozen clock, as its owner answers. */
export interface PlayRequestRestartPreparation {
  readonly status: 'prepared' | 'preparing';
  readonly attemptToken: object;
  readonly whenPrepared: Promise<boolean>;
  readonly isCurrent: () => boolean;
}

interface PlayRequestResumeResult {
  readonly running: boolean;
  readonly requiresClockVerification: boolean;
}

interface PlayRequestClockRequirement {
  readonly context: AudioContext;
  readonly attemptToken: object;
  readonly isCurrent: () => boolean;
}

/**
 * The owner still holds this exact attempt (Phase 7 7C-5: one rule for both
 * scopes): its scope's slot holds it, its scope's generation has not moved
 * and it has not ended (a completed playback-scope attempt is no longer
 * held, though isPlaybackScopeAttemptCurrent still answers for
 * it). A play-request attempt also needs its foreground incident current; a
 * playback-scope attempt, its binding.
 */
function ownsAttempt(attempt: RecoveryAttempt): boolean {
  if (attempt.phase === 'cancelled' || attempt.phase === 'completed') return false;
  if (attempt.scope === 'playback-scope') {
    return (
      pendingPlaybackScopeAttempt === attempt &&
      activeBindingToken === attempt.bindingToken &&
      attempt.generation === playbackScopeGeneration
    );
  }
  const incident = pendingForegroundClockHealthIncident;
  return (
    pendingPlayRequestAttempt === attempt &&
    incident?.token === attempt.checkToken &&
    incident.context === attempt.context &&
    attempt.generation === playRequestGeneration
  );
}

function notifyRetiredSuspendRecovery(context: AudioContext): void {
  stateDispatchers.get(context)?.binding?.adoptRetiredSuspend();
}

/**
 * Seat the playback scope's binding first in this context's one statechange
 * dispatcher (RO-01, Phase 7 7B-4): it judges every change before the
 * suspend lease, the late fence and the play-request resume promotion, and
 * it may adopt an orphaned physical suspension after best-effort cleanup
 * fails. The disposer removes exactly this seat, so disposing an older
 * engine can never touch its successor's.
 */
function bindAudioContextStateDispatch(
  context: AudioContext,
  binding: AudioContextStateBinding,
): () => void {
  const dispatcher = stateDispatcherFor(context);
  const seat: AudioContextStateBinding = { ...binding };
  dispatcher.binding = seat;
  syncStateDispatcher(context);
  return () => {
    if (dispatcher.binding !== seat) return;
    dispatcher.binding = null;
    syncStateDispatcher(context);
  };
}

/**
 * Undo a retired native suspend, but never swallow a context that WebKit keeps
 * parked. After a bounded cleanup attempt the current binder adopts the
 * concrete suspension into a fresh, identity-fenced gesture recovery.
 */
function requestRetiredAudioContextSuspendCleanup(context: AudioContext): void {
  if (
    document.visibilityState !== 'visible' ||
    !isAudioContextPrepared(context) ||
    isPlayRequestRestartOwned(context) ||
    retiredSuspendCleanupFlights.has(context)
  ) {
    return;
  }

  let nativeResume: Promise<void>;
  countAudioRecovery(RESUME_RETIRE);
  try {
    nativeResume = context.resume();
  } catch (error) {
    nativeResume = Promise.reject(error);
  }
  const cleanupSettled = nativeResume.then(
    () => undefined,
    () => undefined,
  );
  const operation = raceAudioRecoveryDeadline(
    DEADLINE_RETIRE_CLEANUP,
    cleanupSettled,
    delay(AUDIO_RETIRED_SUSPEND_CLEANUP_DEADLINE_MS),
  )
    .then(() => {
      if (document.visibilityState === 'visible' && isAudioContextPrepared(context)) {
        notifyRetiredSuspendRecovery(context);
      }
    })
    .finally(() => {
      if (retiredSuspendCleanupFlights.get(context) === operation) {
        retiredSuspendCleanupFlights.delete(context);
      }
    });
  retiredSuspendCleanupFlights.set(context, operation);

  // WebKit may resolve resume() and switch to running without dispatching a
  // statechange. Always notify the exact current binding on native success so
  // an already-adopted gesture recovery can re-establish its suspension.
  void nativeResume.then(
    () => {
      if (document.visibilityState === 'visible') {
        notifyRetiredSuspendRecovery(context);
      }
    },
    () => undefined,
  );
}

// ── The suspend ledger and the statechange dispatcher (RO-01, Phase 7 7B-4) ──
// Both recovery owners park the context through one lease and one
// late-suspend fence per context, and every statechange reaches them
// through one listener per context, in the fixed order binding, lease,
// fence, resume promotion. The lease watchdog and the fence time the
// suspend itself (AUDIO_SUSPEND_WATCHDOG_MS, AUDIO_LATE_SUSPEND_FENCE_MS), so
// either owner's second suspend comes after the fence; what an attempt does
// when its suspend is lost stays its owner's choice.

function liveSuspendLease(context: AudioContext): AudioContextSuspendLease | null {
  const lease = suspendLeases.get(context);
  return lease && !lease.settled && !lease.abandoned ? lease : null;
}

function stateDispatcherFor(context: AudioContext): AudioContextStateDispatcher {
  const existing = stateDispatchers.get(context);
  if (existing) return existing;
  const dispatcher: AudioContextStateDispatcher = {
    binding: null,
    resumes: new Set(),
    listening: false,
    listener: () => dispatchAudioContextState(context, dispatcher),
  };
  stateDispatchers.set(context, dispatcher);
  return dispatcher;
}

/** One listener per context, there exactly while it has a part to call. */
function syncStateDispatcher(context: AudioContext): void {
  const dispatcher = stateDispatchers.get(context);
  const needed = Boolean(
    dispatcher?.binding ||
    dispatcher?.resumes.size ||
    liveSuspendLease(context) ||
    lateSuspendFences.has(context),
  );
  if (needed) {
    const active = dispatcher ?? stateDispatcherFor(context);
    if (active.listening) return;
    active.listening = true;
    context.addEventListener('statechange', active.listener);
  } else if (dispatcher?.listening) {
    dispatcher.listening = false;
    context.removeEventListener('statechange', dispatcher.listener);
  }
}

/**
 * Every statechange of a context, in one fixed order (a behaviour change of
 * Phase 7 7B-4: the order no longer follows which listener was added first):
 * the binding's judgement, the suspend lease, the late-suspend fence, the
 * recovery resumes' promotion (either owner's since Phase 7 7B-5). Each part
 * is the one present when the change arrived, as a listener added during a
 * dispatch hears only the next change.
 */
function dispatchAudioContextState(
  context: AudioContext,
  dispatcher: AudioContextStateDispatcher,
): void {
  const binding = dispatcher.binding;
  const lease = liveSuspendLease(context);
  const fence = lateSuspendFences.get(context) ?? null;
  const resumes = [...dispatcher.resumes];
  binding?.judge(
    isAudioContextPrepared(context) &&
      (lease !== null || fence !== null || isPlayRequestRestartOwned(context)),
  );
  if (lease) {
    if (isAudioContextPrepared(context)) settleSuspendLease(lease);
    else if (String(context.state) === 'closed') settleSuspendLease(lease, true);
  }
  if (fence && lateSuspendFences.get(context) === fence) handleLateSuspend(context, fence);
  for (const entry of resumes) {
    if (entry.active && String(context.state) === 'running' && entry.request.holds()) {
      promoteRecoveryResume(entry);
    }
  }
}

/**
 * Park the context for this attempt's gesture (RO-01, Phase 7 7B-4). Both
 * recovery owners ask here, so a context has one lease and one native
 * suspend in flight. Inside a late fence the attempt waits for the fence to
 * close; with a lease in flight it takes that lease over. Either way an
 * earlier attempt in that place retires: the later request stays (owner
 * answer Q6). Otherwise a fresh lease starts one native suspend.
 */
function requestAudioContextSuspend(
  context: AudioContext,
  request: AudioContextSuspendRequest,
): void {
  const fence = lateSuspendFences.get(context);
  if (fence) {
    const previous = fence.successor;
    fence.successor = request;
    if (previous && previous !== request) previous.lost();
    return;
  }
  const lease = liveSuspendLease(context);
  if (lease) {
    const previous = lease.owner;
    lease.owner = request;
    request.suspendLease = lease;
    if (previous && previous !== request) {
      if (previous.suspendLease === lease) previous.suspendLease = null;
      previous.lost();
    }
    return;
  }
  createSuspendLease(context, request);
}

function createSuspendLease(context: AudioContext, owner: AudioContextSuspendRequest): void {
  const lease: AudioContextSuspendLease = {
    context,
    owner,
    settled: false,
    abandoned: false,
    nativeResolvedWithoutPrepared: false,
    watchdogToken: null,
    watchdogSlot: owner.watchdogSlot,
  };
  owner.suspendLease = lease;
  owner.suspendPrepareAttempts += 1;
  suspendLeases.set(context, lease);
  syncStateDispatcher(context);
  watchSuspendLease(lease);

  let nativeSuspend: Promise<void>;
  countAudioSuspend(context, owner.suspendPrepareAttempts);
  try {
    nativeSuspend = context.suspend();
  } catch (error) {
    log.debug('[Audio] Failed to park the context for a gesture resume', error);
    settleSuspendLease(lease, true);
    return;
  }
  void nativeSuspend.then(
    () => {
      if (isAudioContextPrepared(context)) settleSuspendLease(lease);
      else if (!lease.settled && !lease.abandoned) {
        lease.nativeResolvedWithoutPrepared = true;
      }
      // Otherwise retain the lease: a delayed WebKit statechange may still
      // land after this Promise and must remain token fenced.
    },
    (error: unknown) => {
      log.debug('[Audio] Failed to park the context for a gesture resume', error);
      settleSuspendLease(lease, true);
    },
  );
}

function settleSuspendLease(lease: AudioContextSuspendLease, forceFailure = false): void {
  if (lease.settled || lease.abandoned) return;
  const prepared = isAudioContextPrepared(lease.context);
  // A resolved suspend Promise while state is still running is inconclusive.
  // Keep the lease because a delayed WebKit statechange may still land; only
  // a rejection or close forces an unprepared terminal result.
  if (!prepared && !forceFailure && String(lease.context.state) !== 'closed') return;

  lease.settled = true;
  lease.watchdogToken = null;
  if (suspendLeases.get(lease.context) === lease) suspendLeases.delete(lease.context);
  syncStateDispatcher(lease.context);
  const owner = lease.owner;
  lease.owner = null;
  if (prepared && owner && owner.suspendLease === lease && owner.preparing()) {
    owner.suspendLease = null;
    owner.parked();
    return;
  }
  if (owner?.suspendLease === lease) owner.suspendLease = null;
  owner?.lost();
  if (prepared) requestRetiredAudioContextSuspendCleanup(lease.context);
}

/** End a lease that did not settle; returns the attempt it served. */
function abandonSuspendLease(
  lease: AudioContextSuspendLease,
  installLateFence: boolean,
): AudioContextSuspendRequest | null {
  if (lease.settled || lease.abandoned) return null;
  lease.abandoned = true;
  lease.settled = true;
  lease.watchdogToken = null;
  if (suspendLeases.get(lease.context) === lease) suspendLeases.delete(lease.context);
  const owner = lease.owner;
  lease.owner = null;
  if (owner?.suspendLease === lease) owner.suspendLease = null;
  if (installLateFence) installLateSuspendFence(lease.context);
  syncStateDispatcher(lease.context);
  return owner;
}

function watchSuspendLease(lease: AudioContextSuspendLease): void {
  if (lease.settled || lease.abandoned || lease.watchdogToken) return;
  const watchdogToken = {};
  lease.watchdogToken = watchdogToken;
  countAudioRecovery(DEADLINES_WATCHED);
  delay(AUDIO_SUSPEND_WATCHDOG_MS)
    .then(() => {
      if (lease.settled || lease.abandoned || lease.watchdogToken !== watchdogToken) return;
      countAudioRecovery(lease.owner?.watchdogSlot ?? lease.watchdogSlot);
      if (isAudioContextPrepared(lease.context)) {
        settleSuspendLease(lease);
        return;
      }
      if (String(lease.context.state) === 'closed') {
        settleSuspendLease(lease, true);
        return;
      }
      // The attempt keeps its identity (and the play-request its
      // whenPrepared). The late fence either hands an old physical suspend
      // to it or, once the old operation's bounded quarantine closes, starts
      // one fresh native suspend for it: never two in flight.
      const owner = abandonSuspendLease(lease, true);
      if (!owner?.preparing()) {
        owner?.stale();
        return;
      }
      if (owner.suspendPrepareAttempts >= AUDIO_SUSPEND_MAX_ATTEMPTS) {
        owner.exhausted();
        return;
      }
      owner.retrying();
      requestAudioContextSuspend(lease.context, owner);
    })
    .catch((error) => log.warn('[Audio] Suspend lease watchdog failed', error));
}

function installLateSuspendFence(context: AudioContext): void {
  const fence: AudioContextLateSuspendFence = {
    successor: lateSuspendFences.get(context)?.successor ?? null,
  };
  lateSuspendFences.set(context, fence);
  syncStateDispatcher(context);
  countAudioRecovery(DEADLINES_WATCHED);
  delay(AUDIO_LATE_SUSPEND_FENCE_MS)
    .then(() => {
      if (lateSuspendFences.get(context) !== fence) return;
      countAudioRecovery(DEADLINE_LATE_SUSPEND_FENCE);
      const successor = fence.successor;
      clearLateSuspendFence(context);
      if (!successor) return;
      if (successor.preparing()) requestAudioContextSuspend(context, successor);
      else successor.stale();
    })
    .catch((error) => log.warn('[Audio] Late suspend fence failed', error));
}

function clearLateSuspendFence(context: AudioContext): void {
  if (lateSuspendFences.delete(context)) syncStateDispatcher(context);
}

/** A parked state inside the late fence: the attempt waiting there takes it, else the binding judges it. */
function handleLateSuspend(context: AudioContext, fence: AudioContextLateSuspendFence): void {
  if (!isAudioContextPrepared(context)) return;
  const fenced = fence.successor;
  clearLateSuspendFence(context);
  const pending = pendingPlayRequestAttempt;
  const successor = fenced ?? (pending?.context === context ? pending.suspend : null);
  if (successor?.takesLateSuspend()) {
    // The old operation cannot commit anything by itself, but its concrete
    // suspended state is exactly the safe precondition the waiting attempt
    // needs. Hand the physical state to it instead of resume -> suspend
    // self-quarantining in a loop.
    if (successor.suspendLease) settleSuspendLease(successor.suspendLease);
    else successor.parked();
    return;
  }
  fenced?.stale();
  // No attempt takes it. The binding judges what it is: an interruption,
  // as outside the fence, for playback that has no recovery dialog;
  // otherwise the retired suspend is undone.
  if (stateDispatchers.get(context)?.binding?.takeLateSuspend()) return;
  requestRetiredAudioContextSuspendCleanup(context);
}

// ── The recovery resume (RO-01, Phase 7 7B-5, C1-I12) ──
// One implementation of an attempt's native resume for both owners: the
// play-request restart's gesture resume and the playback scope's gesture
// and automatic resumes. Their step rules (after the deadline, on a late
// running state, for the attempt after a retired one) stay each owner's.

/**
 * Resume the context for a recovery attempt. The native resume() is issued
 * synchronously, inside the caller's activation, and raced with
 * AUDIO_RECOVERY_RESUME_DEADLINE_MS. The context running for it promotes the
 * attempt once, from the native promise or from the dispatcher's last part,
 * the deadline passed or not, so its owner hears its own late resume as its
 * own and not as an outside one.
 */
function requestAudioContextResume<Result>(
  context: AudioContext,
  request: AudioContextResumeRequest<Result>,
): AudioContextResumeFlight<Result> {
  const entry: AudioContextResumeEntry = { context, request, active: true, callerWaits: true };
  stateDispatcherFor(context).resumes.add(entry);
  syncStateDispatcher(context);
  let nativeResume: Promise<void>;
  countAudioRecovery(request.resumeSlot);
  try {
    nativeResume = context.resume();
  } catch (error) {
    nativeResume = Promise.reject(error);
  }
  void nativeResume.then(
    () => landRecoveryResume(entry),
    () => undefined,
  );
  const deadline = delay(AUDIO_RECOVERY_RESUME_DEADLINE_MS);
  const settled = raceAudioRecoveryDeadline(request.deadlineSlot, nativeResume, deadline)
    .then(() => {
      let outcome: 'running' | 'not-running' | 'lost' = 'lost';
      if (request.holds()) {
        if (String(context.state) === 'running') {
          landRecoveryResume(entry);
          outcome = 'running';
        } else {
          request.missed();
          outcome = 'not-running';
        }
      }
      entry.callerWaits = false;
      return request.result(outcome);
    })
    .catch((error: unknown) => {
      log.debug('[Audio] Recovery resume failed', error);
      entry.callerWaits = false;
      if (request.holds()) request.missed();
      dropRecoveryResume(entry);
      return request.result('refused');
    });
  return {
    settled,
    deadline,
    native: nativeResume,
    active: () => entry.active,
    drop: () => dropRecoveryResume(entry),
  };
}

/**
 * A recovery resume settled with the context running: it promotes its
 * attempt, or else its owner's rule for the attempt after a retired one acts.
 */
function landRecoveryResume(entry: AudioContextResumeEntry): void {
  if (String(entry.context.state) !== 'running') return;
  if (entry.active && entry.request.holds()) promoteRecoveryResume(entry);
  else entry.request.landed();
}

function promoteRecoveryResume(entry: AudioContextResumeEntry): void {
  dropRecoveryResume(entry);
  entry.request.promoted(entry.callerWaits);
}

function dropRecoveryResume(entry: AudioContextResumeEntry): void {
  if (!entry.active) return;
  entry.active = false;
  if (stateDispatchers.get(entry.context)?.resumes.delete(entry)) {
    syncStateDispatcher(entry.context);
  }
}

/** The context is parked for this attempt: it waits for its gesture. */
function parkPlayRequestAttempt(attempt: PlayRequestAttempt): void {
  setAttemptPhase(attempt, 'awaiting-gesture');
  if (!attempt.preparedSettled) {
    attempt.preparedSettled = true;
    attempt.resolvePrepared(true);
  }
}

function startFreshPlayRequestSuspend(attempt: PlayRequestAttempt): void {
  if (!ownsAttempt(attempt) || attempt.phase !== 'preparing-suspend') return;
  requestAudioContextSuspend(attempt.context, attempt.suspend);
}

/**
 * Something resumed the context an attempt had parked for its gesture: park
 * the same attempt again, with the same suspend budget (C1-I13 a, Phase 7
 * 7B-2). A recovery dialog whose tap meets this re-park waits on `parked`.
 */
function reparkPlayRequestAttempt(attempt: PlayRequestAttempt): void {
  let settle!: (parked: boolean) => void;
  const parked = new Promise<boolean>((resolve) => {
    settle = resolve;
  });
  attempt.reprepare = { parked, settle };
  setAttemptPhase(attempt, 'preparing-suspend');
  startFreshPlayRequestSuspend(attempt);
}

function retirePlayRequestAttempt(
  attempt: PlayRequestAttempt,
  restorePrepared = true,
  end: PlayRequestAttemptEnd = 'retired',
): void {
  if (attempt.phase === 'cancelled' || attempt.phase === 'completed') return;
  const shouldRestore = restorePrepared && isAudioContextPrepared(attempt.context);
  const { suspend } = attempt;
  attempt.resume?.drop();
  attempt.resume = null;
  if (suspend.suspendLease?.nativeResolvedWithoutPrepared) {
    abandonSuspendLease(suspend.suspendLease, true);
  }
  attempt.end = end;
  setAttemptPhase(attempt, 'cancelled');
  if (!attempt.preparedSettled) {
    attempt.preparedSettled = true;
    attempt.resolvePrepared(false);
  }
  if (suspend.suspendLease?.owner === suspend) suspend.suspendLease.owner = null;
  suspend.suspendLease = null;
  if (pendingPlayRequestAttempt === attempt) pendingPlayRequestAttempt = null;
  if (attempt.generation === playRequestGeneration) playRequestGeneration += 1;
  if (shouldRestore) requestRetiredAudioContextSuspendCleanup(attempt.context);
}

function createPlayRequestAttempt(incident: ForegroundClockHealthIncident): PlayRequestAttempt {
  let resolvePrepared!: (prepared: boolean) => void;
  const whenPrepared = new Promise<boolean>((resolve) => {
    resolvePrepared = resolve;
  });
  const attempt: PlayRequestAttempt = {
    scope: 'play-request',
    context: incident.context,
    checkToken: incident.token,
    attemptToken: {},
    generation: ++playRequestGeneration,
    phase: 'preparing-suspend',
    // What this owner does with the ledger's answers: after two lost
    // suspends, or when a later request takes its place, the attempt retires
    // without restoring the parked context (the next owner parks it anyway).
    suspend: {
      suspendPrepareAttempts: 0,
      suspendLease: null,
      watchdogSlot: DEADLINE_PLAY_REQUEST_WATCHDOG,
      preparing: () => ownsAttempt(attempt) && attempt.phase === 'preparing-suspend',
      takesLateSuspend: () =>
        ownsAttempt(attempt) &&
        (attempt.phase === 'preparing-suspend' || attempt.phase === 'awaiting-gesture'),
      parked: () => parkPlayRequestAttempt(attempt),
      lost: () => {
        if (ownsAttempt(attempt)) retirePlayRequestAttempt(attempt, false);
      },
      stale: () => undefined,
      exhausted: () => retirePlayRequestAttempt(attempt, false),
      retrying: () => undefined,
    },
    gestureResume: null,
    resume: null,
    resolvePrepared,
    whenPrepared,
    preparedSettled: false,
    reprepare: null,
    dialog: false,
    end: 'retired',
    requirementWait: null,
  };
  pendingPlayRequestAttempt = attempt;
  return attempt;
}

/**
 * True while the exact play-request attempt owns this context. Other
 * health/recovery paths must defer instead of issuing a second native resume.
 */
export function isPlayRequestRestartOwned(context: AudioContext): boolean {
  const attempt = pendingPlayRequestAttempt;
  return Boolean(attempt && attempt.context === context && ownsAttempt(attempt));
}

/**
 * A visible return found a playing file on a context parked for a restart
 * that no dialog has taken: its notice was dropped while the page was hidden,
 * and a file that plays has no next PLAY to take it. Give it up without a
 * resume of its own, keep its incident, and leave the output to the return's
 * inspection. A restart still parking, held by a dialog or resuming stays.
 */
export function releaseUnclaimedPlayRequestRestart(context: AudioContext): void {
  const attempt = pendingPlayRequestAttempt;
  if (
    attempt?.context === context &&
    ownsAttempt(attempt) &&
    attempt.phase === 'awaiting-gesture' &&
    !attempt.dialog
  ) {
    retirePlayRequestAttempt(attempt, false);
  }
}

/**
 * Holding (ownership record Decision 6, Phase 7 7B-3): the current attempt
 * is parking the context for its dialog's tap, parked for the tap of a
 * dialog that has taken it, or resuming it from that tap. An attempt parked
 * with no dialog (its notice never became one) holds nothing. A play-request
 * attempt is always a local file's, and its suspend lease and late-suspend
 * fence serve it only while it prepares the suspend. The playback-scope
 * owner asks it for UI sounds (isAudioOutputRecoveryHolding), and the
 * /debug sync counts ask it.
 */
function playRequestHolding(): boolean {
  const attempt = pendingPlayRequestAttempt;
  return Boolean(
    attempt &&
    ownsAttempt(attempt) &&
    (attempt.phase === 'preparing-suspend' ||
      (attempt.phase === 'awaiting-gesture' && attempt.dialog) ||
      attempt.phase === 'gesture-resuming'),
  );
}

/**
 * The recovery dialog takes this exact attempt when it shows its request
 * (app.ts). From then on the owner parks the attempt again after an outside
 * resume (C1-I13 a, Phase 7 7B-2) and holds the context for its tap (7B-3);
 * the dialog's close retires it, or shows the same request again. An attempt
 * whose notice never became a dialog (the page was hidden, the PLAY was
 * replaced, a forced update was pending) is left to the next PLAY's clock
 * check, as before 7B-2. true when the current attempt has that token.
 */
export function claimPlayRequestAttemptForDialog(attemptToken: object): boolean {
  const attempt = pendingPlayRequestAttempt;
  if (!attempt || attempt.attemptToken !== attemptToken || !ownsAttempt(attempt)) {
    return false;
  }
  attempt.dialog = true;
  return true;
}

/**
 * Mark one foreground transition for a clock check by the next local-file
 * PLAY. This is deliberately one-shot and independent of room/playback state:
 * ordinary PLAY calls see no requirement unless a real hidden -> visible
 * incident armed one.
 */
function armForegroundAudioContextClockHealthCheck(
  context: AudioContext | null = getExistingAudioContext(),
  options: { captureHiddenContinuity?: boolean } = {},
): object | null {
  if (!context || String(context.state) === 'closed') return null;
  if (pendingPlayRequestAttempt) {
    retirePlayRequestAttempt(pendingPlayRequestAttempt, false, 'superseded');
  }
  const hiddenSample =
    options.captureHiddenContinuity === true ? readHiddenClockSample(context) : null;
  const incident: ForegroundClockHealthIncident = {
    context,
    token: {},
    generation: ++foregroundClockHealthGeneration,
    hiddenSample,
    hiddenStartSample: hiddenSample ? { ...hiddenSample, keptUp: true } : null,
    clockProved: false,
  };
  pendingForegroundClockHealthIncident = incident;
  return incident.token;
}

/** Both clocks now, or null when the context's clock gives no number. */
function readHiddenClockSample(context: AudioContext): HiddenClockSample | null {
  const contextSeconds = context.currentTime;
  return Number.isFinite(contextSeconds) ? { wallMs: Date.now(), contextSeconds } : null;
}

/** Wall time since `from` that the context's clock did not match by `to`, in seconds. */
function hiddenClockGapSeconds(from: HiddenClockSample, to: HiddenClockSample): number {
  const wallElapsedSeconds = Math.max(0, to.wallMs - from.wallMs) / 1_000;
  const contextElapsedSeconds = Math.max(0, to.contextSeconds - from.contextSeconds);
  return Math.max(0, wallElapsedSeconds - contextElapsedSeconds);
}

/** Peek without consuming so an async probe can carry an exact successor fence. */
export function getPendingForegroundAudioContextClockHealthCheck(): ForegroundAudioContextClockHealthCheck | null {
  const incident = pendingForegroundClockHealthIncident;
  if (!incident) return null;
  return {
    context: incident.context,
    token: incident.token,
    isCurrent: () =>
      pendingForegroundClockHealthIncident === incident &&
      foregroundClockHealthGeneration === incident.generation &&
      String(incident.context.state) !== 'closed',
    wasProvedHealthy: () =>
      incident.clockProved && foregroundClockHealthGeneration === incident.generation,
    getHiddenContinuityGapSeconds: () => {
      const from = incident.hiddenSample;
      if (
        pendingForegroundClockHealthIncident !== incident ||
        foregroundClockHealthGeneration !== incident.generation ||
        from === null
      ) {
        return null;
      }
      return hiddenClockGapSeconds(from, {
        wallMs: Date.now(),
        contextSeconds: incident.context.currentTime,
      });
    },
  };
}

/** Consume only the exact incident sampled by the caller; `clockProved` when its sample was healthy. */
export function consumeForegroundAudioContextClockHealthCheck(
  token: object,
  { clockProved = false }: { clockProved?: boolean } = {},
): boolean {
  const incident = pendingForegroundClockHealthIncident;
  if (!incident || incident.token !== token) return false;
  if (pendingPlayRequestAttempt?.checkToken === token) {
    retirePlayRequestAttempt(pendingPlayRequestAttempt);
  }
  incident.clockProved = clockProved;
  pendingForegroundClockHealthIncident = null;
  return true;
}

/**
 * Prepare an identity-less restart for a frozen clock discovered by the first
 * local-file PLAY after foreground. The initial call is bounded at 500 ms;
 * `whenPrepared` remains exact so a late native suspend can safely trigger the
 * recovery UI without granting an early gesture resume. The incident's own
 * attempt is reused while it prepares or is parked; one that no dialog took
 * and an outside resume has woken since is replaced by a new one (F-2501).
 */
async function preparePlayRequestRestart(
  checkToken: object,
): Promise<PlayRequestRestartPreparation | null> {
  const incident = pendingForegroundClockHealthIncident;
  if (!incident || incident.token !== checkToken || String(incident.context.state) === 'closed') {
    return null;
  }

  let attempt = pendingPlayRequestAttempt;
  if (attempt && attempt.checkToken !== checkToken) {
    retirePlayRequestAttempt(attempt, false, 'superseded');
    attempt = null;
  }
  if (
    attempt &&
    !attempt.dialog &&
    attempt.phase === 'awaiting-gesture' &&
    !isAudioContextPrepared(attempt.context)
  ) {
    // This incident's own attempt that no dialog took, woken since by an
    // outside resume (a PLAY's ensureRunning; it is not parked again, Phase 7
    // 7B-2). The PLAY that asks now found the clock still frozen, so it
    // starts over with a new attempt, which its one notice announces. The
    // answer was null here before (F-2501): that PLAY, and every PLAY after
    // it while the clock stayed frozen, stopped with no notice.
    retirePlayRequestAttempt(attempt, false, 'superseded');
    attempt = null;
  }
  if (!attempt) attempt = createPlayRequestAttempt(incident);
  if (!ownsAttempt(attempt)) return null;
  if (attempt.phase === 'gesture-resuming' || attempt.phase === 'awaiting-clock-verification') {
    return null;
  }

  if (isAudioContextPrepared(attempt.context)) {
    attempt.suspend.suspendLease = null;
    parkPlayRequestAttempt(attempt);
  } else if (attempt.phase !== 'preparing-suspend') {
    return null;
  }

  if (attempt.phase === 'preparing-suspend') {
    const lease = liveSuspendLease(attempt.context);
    if (lease?.nativeResolvedWithoutPrepared) {
      // An inconclusive suspend in flight, of this attempt or of another
      // owner's: the next one waits behind its late fence, and the attempt
      // it served retires (the later request stays, owner answer Q6).
      const previous = abandonSuspendLease(lease, true);
      if (previous && previous !== attempt.suspend) previous.lost();
      if (attempt.suspend.suspendPrepareAttempts >= AUDIO_SUSPEND_MAX_ATTEMPTS) {
        retirePlayRequestAttempt(attempt, false);
        return null;
      }
    }
    // A late fence keeps it waiting for its next suspend; a lease in flight
    // (either owner's) is taken over; otherwise one fresh native suspend.
    startFreshPlayRequestSuspend(attempt);
  }

  const whenPrepared = attempt.whenPrepared;
  const initial = await raceAudioRecoveryDeadline(
    DEADLINE_PLAY_REQUEST_PREPARE,
    whenPrepared.then((prepared): 'prepared' | 'stale' => (prepared ? 'prepared' : 'stale')),
    delay(AUDIO_SUSPEND_PREPARE_DEADLINE_MS).then(() => 'preparing' as const),
  );
  if (initial === 'stale' || !ownsAttempt(attempt)) return null;
  return {
    status: initial,
    attemptToken: attempt.attemptToken,
    whenPrepared,
    isCurrent: () => ownsAttempt(attempt!) && attempt!.phase !== 'preparing-suspend',
  };
}

/**
 * Start an exact play-request restart after a trusted, tokenless PLAY proves
 * the running native clock is frozen. Callers may show recovery UI immediately
 * only for `prepared`; `preparing` must await the exact `whenPrepared` fence.
 */
async function preparePlayRequestRestartAfterClockStall(
  context: AudioContext,
): Promise<PlayRequestRestartPreparation | null> {
  const checkToken = armForegroundAudioContextClockHealthCheck(context);
  if (!checkToken) return null;
  const preparation = await preparePlayRequestRestart(checkToken);
  if (!preparation) consumeForegroundAudioContextClockHealthCheck(checkToken);
  return preparation;
}

/**
 * A retired attempt's gesture resume can physically undo a successor's
 * prepared suspension. It may not promote that successor; put the successor
 * back through a fresh suspend lease instead.
 */
function reparkSuccessorAfterRetiredResume(attempt: PlayRequestAttempt): void {
  const successor = pendingPlayRequestAttempt;
  if (
    successor &&
    successor !== attempt &&
    successor.context === attempt.context &&
    ownsAttempt(successor) &&
    successor.phase === 'awaiting-gesture'
  ) {
    reparkPlayRequestAttempt(successor);
  }
}

/**
 * The binding's `running` statechange (bindAudioContextInterruptionRecovery):
 * something outside this owner (the OS, ensureRunning, a UI sound) resumed a context
 * whose play-request attempt waits for the tap of a dialog that has taken
 * it. Park the same attempt again at once, as the playback scope
 * re-suspends its own (C1-I13 a, Phase 7 7B-2), so the gesture resumes a
 * parked context instead of finding it running. The attempt's own gesture
 * resume, still unsettled after its deadline, is promoted by the
 * dispatcher's last part instead. An attempt no dialog has taken is not
 * parked again: no tap can come for it, and the resume stands for whoever
 * made it (a PLAY's ensureRunning, whose clock check then decides).
 */
function reparkPlayRequestAttemptAfterResume(context: AudioContext): void {
  const attempt = pendingPlayRequestAttempt;
  if (
    attempt?.context === context &&
    attempt.phase === 'awaiting-gesture' &&
    attempt.dialog &&
    attempt.resume?.active() !== true &&
    ownsAttempt(attempt)
  ) {
    reparkPlayRequestAttempt(attempt);
  }
}

/**
 * Asked by the recovery dialog when its tap meets this exact attempt being
 * parked again (its preparation reads not current until then). The promise
 * settles once: true when the same attempt is parked for its gesture again,
 * false when it retired first. The dialog keeps the attempt for it and shows
 * the same request again; null means no re-park, and the dialog retires the
 * attempt as before (C1-I13 a, Phase 7 7B-2).
 */
export function whenPlayRequestAttemptReprepared(attemptToken: object): Promise<boolean> | null {
  const attempt = pendingPlayRequestAttempt;
  return attempt?.attemptToken === attemptToken ? (attempt.reprepare?.parked ?? null) : null;
}

/** Resume only an exact restart whose native suspend concretely completed. */
function resumePreparedPlayRequestRestartFromGesture(
  attemptToken: object,
): Promise<PlayRequestResumeResult> {
  const attempt = pendingPlayRequestAttempt;
  if (
    !attempt ||
    attempt.attemptToken !== attemptToken ||
    !ownsAttempt(attempt) ||
    attempt.phase !== 'awaiting-gesture' ||
    !isAudioContextPrepared(attempt.context)
  ) {
    countAudioRecovery(TAPS_REFUSED);
    return Promise.resolve({ running: false, requiresClockVerification: false });
  }
  if (attempt.gestureResume) return attempt.gestureResume;

  setAttemptPhase(attempt, 'gesture-resuming');
  attempt.resume?.drop();
  // The one recovery resume (Phase 7 7B-5), with this owner's step rules.
  const flight = requestAudioContextResume(attempt.context, {
    resumeSlot: RESUME_PLAY_REQUEST,
    deadlineSlot: DEADLINE_PLAY_REQUEST_RESUME,
    holds: () => ownsAttempt(attempt),
    // Running is only provisional: the dialog's clock probe must pass before
    // commit, and this owner runs none of its own (K-I12-a).
    promoted: () => setAttemptPhase(attempt, 'awaiting-clock-verification'),
    // After the deadline it waits for its gesture again while the context is
    // parked, otherwise for a suspend with no lease.
    missed: () =>
      setAttemptPhase(
        attempt,
        isAudioContextPrepared(attempt.context) ? 'awaiting-gesture' : 'preparing-suspend',
      ),
    landed: () => reparkSuccessorAfterRetiredResume(attempt),
    result: (outcome) => ({
      running: outcome === 'running',
      requiresClockVerification: outcome === 'running',
    }),
  });
  attempt.resume = flight;
  const operation = flight.settled.finally(() => {
    if (attempt.gestureResume === operation) attempt.gestureResume = null;
  });
  attempt.gestureResume = operation;
  return operation;
}

/**
 * The recovery dialog's wait after its tap for this attempt's clock
 * requirement (Phase 7 7B-5, owner answer Q7, in place of a 50 ms poll). It
 * settles once: 'promoted' when the gesture's resume brings the context to
 * running for the attempt (its requirement is then exposed), 'cancelled'
 * when a caller retires its token, 'superseded' when a newer foreground
 * incident or restart attempt takes its place, 'retired' when its owner ends
 * it (its incident consumed elsewhere, its suspend lost) or it is gone
 * already. It does not settle by itself while the attempt waits: the
 * dialog's own limit, AbortSignal and currency end that wait.
 */
function whenPlayRequestClockRequirement(
  attemptToken: object,
): Promise<PlayRequestClockRequirementOutcome> {
  const attempt = pendingPlayRequestAttempt;
  if (!attempt || attempt.attemptToken !== attemptToken || !ownsAttempt(attempt)) {
    return Promise.resolve('retired');
  }
  if (attempt.phase === 'awaiting-clock-verification') return Promise.resolve('promoted');
  if (!attempt.requirementWait) {
    let settle!: (outcome: PlayRequestClockRequirementOutcome) => void;
    const settled = new Promise<PlayRequestClockRequirementOutcome>((resolve) => {
      settle = resolve;
    });
    attempt.requirementWait = { settled, settle };
  }
  return attempt.requirementWait.settled;
}

function getPlayRequestClockRequirement(): PlayRequestClockRequirement | null {
  const attempt = pendingPlayRequestAttempt;
  if (
    !attempt ||
    attempt.phase !== 'awaiting-clock-verification' ||
    String(attempt.context.state) !== 'running'
  ) {
    return null;
  }
  return {
    context: attempt.context,
    attemptToken: attempt.attemptToken,
    isCurrent: () =>
      ownsAttempt(attempt) &&
      attempt.phase === 'awaiting-clock-verification' &&
      String(attempt.context.state) === 'running',
  };
}

/** Commit only after the exact post-gesture clock probe reports healthy. */
export function confirmPlayRequestAttemptHealth(attemptToken: object): boolean {
  const attempt = pendingPlayRequestAttempt;
  if (
    !attempt ||
    attempt.attemptToken !== attemptToken ||
    !ownsAttempt(attempt) ||
    attempt.phase !== 'awaiting-clock-verification' ||
    String(attempt.context.state) !== 'running'
  ) {
    return false;
  }
  setAttemptPhase(attempt, 'completed');
  pendingPlayRequestAttempt = null;
  if (pendingForegroundClockHealthIncident?.token === attempt.checkToken) {
    pendingForegroundClockHealthIncident = null;
  }
  return true;
}

/** 'system-audio' is a share this device receives; its own share plays elsewhere. */
type RejoinMode = 'file' | 'youtube' | 'system-audio';
type RecoveryCause = 'state-interruption' | 'background-clock-stalled';

interface PlaybackIdentity {
  mode: RejoinMode;
  roomKind: 'standard' | 'pro';
  roomId: string | null;
  roomEpoch: number;
  queueItemId: string | null;
  residentFile: ResidentFile | null;
  demoOutput: LocalFileOutputIdentity | null;
}

interface ContextResumeResult {
  running: boolean;
  rejoinEmitted: boolean;
}

type PlaybackScopeEscalationResult = 'rejected' | 'prepared' | 'preparing';

type AudioContextHealth = Awaited<ReturnType<typeof probeAudioContextHealth>>;

/** The caller of the playback scope's gesture recovery, as its second step reads it. */
interface PlaybackScopeGestureCaller {
  /** The first step's answer, or the recovery dialog's race standing in for it. */
  readonly running: boolean;
  /** The caller still acts for this gesture. */
  readonly isCurrent: () => boolean;
  /** Called with the probe's answer when the output is unhealthy, before anything escalates. */
  readonly unhealthy?: (health: AudioContextHealth) => void;
  /** Media Session: this PLAY clears a local pause on the same mode (owner answer Q12, 7B-6). */
  readonly clearsLocalPause?: () => boolean;
}

/**
 * How the gesture recovery ended: its resume did not reach running; the
 * caller or the attempt is no longer current, or no running attempt is left
 * to verify; a stale attempt was retired (7B-6) and the caller rejoins
 * itself; the probe gave no verdict on the clock; a frozen clock was
 * escalated; or the attempt committed.
 */
type PlaybackScopeGestureOutcome =
  | { readonly kind: 'not-running' | 'superseded' | 'stale-retired' | 'unverified' }
  | { readonly kind: 'escalated'; readonly escalation: PlaybackScopeEscalationResult }
  | { readonly kind: 'recovered'; readonly rejoinEmitted: boolean };

let pendingPlaybackScopeAttempt: PlaybackScopeAttempt | null = null;
let activePlaybackScopeAttempt: PlaybackScopeAttempt | null = null;
let activeBindingToken: object | null = null;
let playbackScopeGeneration = 0;

// The ledger's live lease on a context (one at most since Phase 7 7B-4).
registerAudioRecoveryOwner(playRequestHolding, (context) => (liveSuspendLease(context) ? 1 : 0));

// Live suspend leases are the one ledger's, counted by its registration above (Phase 7 7B-4).
registerAudioRecoveryOwner(playbackScopeHolding);

/**
 * Holding (ownership record Decision 6; owner answer Q9, Phase 7 7B-3): a
 * recovery owner is parking the shared context for a local file's recovery
 * dialog, has parked it for that dialog's tap, or is resuming it from that
 * tap, for an attempt it still holds with a current identity. UI sounds ask
 * this first and, while it is true, make no sound and wake nothing, so the
 * tap resumes a parked context. Reads the play-request owner's answer when
 * it is called, never at module evaluation.
 */
export function isAudioOutputRecoveryHolding(): boolean {
  return playbackScopeHolding() || playRequestHolding();
}

/**
 * This owner's part: a file's or a received share's attempt it still holds,
 * for what plays now, in a phase before its tap's resume has landed (its suspend lease serves it
 * only while it prepares the suspend). Never an OS interruption waiting for
 * its automatic resume, and never a YouTube attempt: no dialog asks for that
 * tap, so holding it could silence UI sounds until the next lock-screen PLAY.
 */
function playbackScopeHolding(): boolean {
  const recovery = pendingPlaybackScopeAttempt;
  return Boolean(
    recovery &&
    ownsAttempt(recovery) &&
    recovery.identity.mode !== 'youtube' &&
    (recovery.phase === 'preparing-suspend' ||
      recovery.phase === 'awaiting-gesture' ||
      recovery.phase === 'gesture-resuming') &&
    identityStillCurrent(recovery.identity),
  );
}

function activePlaybackIdentity(): PlaybackIdentity | null {
  if (!getState('setup.sessionStarted') || getState('playback.activity') !== 'playing') {
    return null;
  }
  const mode = getState('playback.mode');
  if (mode === null || (mode === 'system-audio' && !getState('systemAudio.isReceiving'))) {
    return null;
  }
  const demoOutput =
    mode === 'file' && getState('demo.active') ? captureLocalFileOutputIdentity() : null;
  if (mode === 'file' && getState('demo.active') && !demoOutput) return null;
  const room = getState('room.context');
  return {
    mode,
    roomKind: room.kind,
    roomId: room.roomId,
    roomEpoch: room.epoch,
    // A share is live audio with no place in the queue.
    queueItemId:
      demoOutput || mode === 'system-audio' ? null : getState('playlist.currentQueueItemId'),
    residentFile: mode === 'file' ? getState('files.current') : null,
    demoOutput,
  };
}

function identitiesEqual(left: PlaybackIdentity, right: PlaybackIdentity): boolean {
  return (
    left.mode === right.mode &&
    left.roomKind === right.roomKind &&
    left.roomId === right.roomId &&
    left.roomEpoch === right.roomEpoch &&
    left.queueItemId === right.queueItemId &&
    left.residentFile === right.residentFile &&
    (left.demoOutput
      ? !!right.demoOutput && localFileOutputIdentitiesEqual(left.demoOutput, right.demoOutput)
      : right.demoOutput === null)
  );
}

/** The queue file or the received share, which report a resume that stays refused at its deadline. */
function reportsAtResumeDeadline(identity: PlaybackIdentity): boolean {
  return (
    identity.mode === 'system-audio' ||
    (identity.mode === 'file' && captureLocalFileOutputIdentity()?.kind === 'queue-file')
  );
}

function identityStillCurrent(identity: PlaybackIdentity): boolean {
  const current = activePlaybackIdentity();
  return !!current && identitiesEqual(current, identity);
}

function retirePlaybackScopeAttempt(recovery: PlaybackScopeAttempt): void {
  if (recovery.phase === 'cancelled') return;
  setAttemptPhase(recovery, 'cancelled');
  recovery.resume?.drop();
  recovery.resume = null;
  if (pendingPlaybackScopeAttempt === recovery) pendingPlaybackScopeAttempt = null;
  if (activePlaybackScopeAttempt === recovery) activePlaybackScopeAttempt = null;
  if (recovery.generation === playbackScopeGeneration) playbackScopeGeneration += 1;
}

/**
 * Retire an attempt whose output stopped or changed before its clock was
 * proved. The visible return had handed it the next PLAY's clock check, so a
 * file's attempt arms one again, unless one is pending for this context
 * already (the hidden boundary's keeps its continuity).
 */
function retireUnprovedPlaybackScopeAttempt(recovery: PlaybackScopeAttempt): void {
  const owesClockCheck = recovery.identity.mode === 'file' && !recovery.completed;
  retirePlaybackScopeAttempt(recovery);
  if (
    owesClockCheck &&
    getPendingForegroundAudioContextClockHealthCheck()?.context !== recovery.context
  ) {
    armForegroundAudioContextClockHealthCheck(recovery.context);
  }
}

function settleSuspendPreparation(recovery: PlaybackScopeAttempt, prepared: boolean): void {
  const settle = recovery.settlePreparation;
  recovery.preparation = null;
  recovery.settlePreparation = null;
  settle?.(prepared);
}

/**
 * This owner's answers to the suspend ledger (RO-01, Phase 7 7B-4). A
 * retired attempt answers as not waiting, so a lease it held ends
 * for nobody. After two lost suspends the attempt gives up and arms the next
 * PLAY's clock check, as one whose output stopped while it prepared does; a
 * later request taking its place retires it.
 */
function scopeSuspendRequest(attempt: () => PlaybackScopeAttempt): AudioContextSuspendRequest {
  const preparing = (): boolean => {
    const recovery = attempt();
    return (
      ownsAttempt(recovery) &&
      recovery.phase === 'preparing-suspend' &&
      identityStillCurrent(recovery.identity)
    );
  };
  const lost = (): void => {
    const recovery = attempt();
    if (ownsAttempt(recovery)) retireUnprovedPlaybackScopeAttempt(recovery);
    settleSuspendPreparation(recovery, false);
  };
  return {
    suspendPrepareAttempts: 0,
    suspendLease: null,
    watchdogSlot: DEADLINE_SCOPE_WATCHDOG,
    preparing,
    takesLateSuspend: preparing,
    parked: () => {
      const recovery = attempt();
      setAttemptPhase(recovery, 'awaiting-gesture');
      if (recovery.prepareTimedOut || recovery.notifyWhenPrepared) emitPreparedRecovery(recovery);
      settleSuspendPreparation(recovery, true);
    },
    lost,
    stale: lost,
    exhausted: () => {
      const recovery = attempt();
      retirePlaybackScopeAttempt(recovery);
      settleSuspendPreparation(recovery, false);
      armForegroundAudioContextClockHealthCheck(recovery.context);
    },
    retrying: () => {
      // The original caller has already crossed its bounded preparation
      // window. A concrete state for its next suspend must therefore notify
      // the UI even when the first arm did not request eager notification.
      attempt().prepareTimedOut = true;
    },
  };
}

function createPlaybackScopeAttempt(
  context: AudioContext,
  identity: PlaybackIdentity,
  bindingToken: object,
  cause: RecoveryCause,
): PlaybackScopeAttempt {
  const recovery: PlaybackScopeAttempt = {
    scope: 'playback-scope',
    context,
    identity,
    bindingToken,
    attemptToken: {},
    generation: ++playbackScopeGeneration,
    automaticResume: null,
    gestureResume: null,
    automaticHealthProbe: null,
    resume: null,
    completed: false,
    rejoinEmitted: false,
    cause,
    phase: cause === 'background-clock-stalled' ? 'preparing-suspend' : 'awaiting-resume',
    clockVerified: false,
    suspend: scopeSuspendRequest(() => recovery),
    preparation: null,
    settlePreparation: null,
    prepareTimedOut: false,
    notifyWhenPrepared: false,
    preparedNotificationSent: false,
    blockedResumeReported: false,
    frozenTapReparked: false,
  };
  pendingPlaybackScopeAttempt = recovery;
  activePlaybackScopeAttempt = recovery;
  return recovery;
}

/**
 * The one notice of a parking. The dialog cannot open on a hidden page, so a
 * parking that lands there keeps its notice for the visible return
 * (continueRecoveryInForeground).
 */
function emitPreparedRecovery(recovery: PlaybackScopeAttempt): void {
  if (
    recovery.preparedNotificationSent ||
    document.visibilityState !== 'visible' ||
    !ownsAttempt(recovery) ||
    recovery.phase !== 'awaiting-gesture' ||
    !identityStillCurrent(recovery.identity)
  ) {
    return;
  }
  recovery.preparedNotificationSent = true;
  bus.emit('audio:output-recovery-needed', {
    reason: 'clock-stalled',
    source: 'background-resume',
    ...(recovery.identity.mode === 'system-audio' && { mode: recovery.identity.mode }),
    queueItemId: recovery.identity.queueItemId,
    isCurrent: () => ownsAttempt(recovery) && identityStillCurrent(recovery.identity),
  });
}

function adoptRetiredSuspendForCurrentPlayback(context: AudioContext, bindingToken: object): void {
  if (activeBindingToken !== bindingToken || document.visibilityState !== 'visible') {
    return;
  }

  let recovery =
    pendingPlaybackScopeAttempt?.context === context ? pendingPlaybackScopeAttempt : null;
  if (String(context.state) === 'running') {
    if (
      recovery &&
      ownsAttempt(recovery) &&
      identityStillCurrent(recovery.identity) &&
      recovery.cause === 'background-clock-stalled' &&
      recovery.phase === 'awaiting-gesture'
    ) {
      prepareStalledPlaybackScopeAttempt(recovery, { notifyWhenPrepared: true }).catch((error) => {
        log.warn('[Audio] Failed to adopt prepared recovery after a retired suspend', error);
      });
    }
    return;
  }
  if (!isAudioContextPrepared(context)) return;

  const identity = activePlaybackIdentity();
  if (!identity || identity.mode === 'youtube') return;
  if (recovery && (!ownsAttempt(recovery) || !identitiesEqual(recovery.identity, identity))) {
    retirePlaybackScopeAttempt(recovery);
    recovery = null;
  }
  if (!recovery) {
    recovery = createPlaybackScopeAttempt(
      context,
      identity,
      bindingToken,
      'background-clock-stalled',
    );
  }

  const foregroundCheck = getPendingForegroundAudioContextClockHealthCheck();
  if (foregroundCheck?.context === context) {
    consumeForegroundAudioContextClockHealthCheck(foregroundCheck.token);
  }
  recovery.cause = 'background-clock-stalled';
  recovery.clockVerified = false;
  setAttemptPhase(recovery, 'awaiting-gesture');
  recovery.notifyWhenPrepared = true;
  emitPreparedRecovery(recovery);
}

async function prepareStalledPlaybackScopeAttempt(
  recovery: PlaybackScopeAttempt,
  options: { notifyWhenPrepared?: boolean } = {},
): Promise<boolean> {
  if (!ownsAttempt(recovery)) return false;
  recovery.notifyWhenPrepared ||= options.notifyWhenPrepared === true;

  if (isAudioContextPrepared(recovery.context)) {
    setAttemptPhase(recovery, 'awaiting-gesture');
    if (recovery.notifyWhenPrepared) emitPreparedRecovery(recovery);
    return true;
  }

  setAttemptPhase(recovery, 'preparing-suspend');
  recovery.clockVerified = false;
  recovery.prepareTimedOut = false;
  recovery.preparedNotificationSent = false;

  // The context's one suspend ledger (Phase 7 7B-4): a late fence
  // keeps this attempt waiting for its next suspend, a lease in flight is
  // taken over (the earlier attempt on it retires), otherwise one fresh
  // native suspend.
  const preparation =
    recovery.preparation ??
    (recovery.preparation = new Promise<boolean>((resolve) => {
      recovery.settlePreparation = resolve;
    }));
  requestAudioContextSuspend(recovery.context, recovery.suspend);

  const outcome = await raceAudioRecoveryDeadline(
    DEADLINE_SCOPE_PREPARE,
    preparation.then((prepared) => ({ type: 'settled' as const, prepared })),
    delay(AUDIO_SUSPEND_PREPARE_DEADLINE_MS).then(() => ({ type: 'timeout' as const })),
  );
  if (outcome.type === 'timeout') {
    if (
      ownsAttempt(recovery) &&
      recovery.phase === 'preparing-suspend' &&
      recovery.preparation === preparation
    ) {
      recovery.prepareTimedOut = true;
    }
    return false;
  }
  return Boolean(
    outcome.prepared &&
    ownsAttempt(recovery) &&
    (recovery.phase as RecoveryPhase) === 'awaiting-gesture' &&
    isAudioContextPrepared(recovery.context),
  );
}

function reportBlockedResume(recovery: PlaybackScopeAttempt): void {
  if (
    recovery.blockedResumeReported ||
    recovery.phase !== 'awaiting-resume' ||
    document.visibilityState !== 'visible' ||
    !isAudioContextPrepared(recovery.context) ||
    !ownsAttempt(recovery) ||
    !identityStillCurrent(recovery.identity)
  ) {
    return;
  }
  recovery.blockedResumeReported = true;
  bus.emit('audio:output-recovery-needed', {
    reason: 'context-not-running',
    source: 'background-resume',
    ...(recovery.identity.mode === 'system-audio' && { mode: recovery.identity.mode }),
    queueItemId: recovery.identity.queueItemId,
    isCurrent: () => ownsAttempt(recovery) && identityStillCurrent(recovery.identity),
  });
}

/**
 * A native statechange to `running` is provisional on WebKit. Automatic
 * recovery owns its own exact probe; gesture recovery leaves the same token
 * for the dialog/PLAY caller so it can preserve transient activation.
 */
function scheduleAutomaticClockVerification(recovery: PlaybackScopeAttempt): void {
  if (
    document.visibilityState !== 'visible' ||
    recovery.automaticHealthProbe ||
    !ownsAttempt(recovery) ||
    recovery.phase !== 'awaiting-clock-verification'
  ) {
    return;
  }
  const attemptToken = recovery.attemptToken;
  const operation = probeClockWithoutResume(
    recovery.context,
    () =>
      ownsAttempt(recovery) &&
      recovery.attemptToken === attemptToken &&
      recovery.phase === 'awaiting-clock-verification' &&
      identityStillCurrent(recovery.identity),
  )
    .then(async (health) => {
      if (
        !ownsAttempt(recovery) ||
        recovery.attemptToken !== attemptToken ||
        recovery.phase !== 'awaiting-clock-verification'
      ) {
        return;
      }
      if (!identityStillCurrent(recovery.identity) || health.reason === 'superseded') {
        retireUnprovedPlaybackScopeAttempt(recovery);
        return;
      }
      if (health.healthy) {
        confirmPlaybackScopeAttemptHealth(attemptToken);
        return;
      }
      if (health.reason === 'clock-stalled') {
        recovery.cause = 'background-clock-stalled';
        setAttemptPhase(recovery, 'preparing-suspend');
        await prepareStalledPlaybackScopeAttempt(recovery, { notifyWhenPrepared: true });
        return;
      }
      if (health.reason === 'not-running') {
        setAttemptPhase(recovery, 'awaiting-resume');
        reportBlockedResume(recovery);
      }
      // `hidden` and `inconclusive` preserve the provisional token. The next
      // exact foreground/PLAY probe may resolve it; neither is proof of harm.
    })
    .catch((error) => log.debug('[Audio] Automatic recovery clock probe failed', error))
    .finally(() => {
      if (recovery.automaticHealthProbe === operation) recovery.automaticHealthProbe = null;
    });
  recovery.automaticHealthProbe = operation;
}

function completeRunningPlaybackScopeAttempt(recovery: PlaybackScopeAttempt): boolean {
  if (recovery.completed) return recovery.rejoinEmitted;
  if (
    !ownsAttempt(recovery) ||
    !recovery.clockVerified ||
    recovery.phase !== 'awaiting-clock-verification' ||
    String(recovery.context.state) !== 'running'
  ) {
    return false;
  }
  pendingPlaybackScopeAttempt = null;
  recovery.completed = true;
  setAttemptPhase(recovery, 'completed');
  if (!identityStillCurrent(recovery.identity)) return false;
  recovery.rejoinEmitted = true;
  countAudioRecovery(CONTEXT_RECOVERED_REJOINS);
  bus.emit('playback:local-output-rejoin', {
    reason: 'audio-context-recovered',
    mode: recovery.identity.mode,
  });
  return true;
}

function contextResumeResult(recovery: PlaybackScopeAttempt): ContextResumeResult {
  const rejoinEmitted = completeRunningPlaybackScopeAttempt(recovery);
  return { running: String(recovery.context.state) === 'running', rejoinEmitted };
}

/**
 * A retired attempt's resume brought the context to running. A newer
 * identity may already have prepared this same context for its trusted
 * gesture: the old resume cannot promote it, but its concrete running state
 * must not silently undo the newer attempt's suspension.
 */
function handleRetiredResumeLanding(recovery: PlaybackScopeAttempt): void {
  const successor = pendingPlaybackScopeAttempt;
  if (
    !successor ||
    successor === recovery ||
    successor.context !== recovery.context ||
    !ownsAttempt(successor) ||
    !identityStillCurrent(successor.identity)
  ) {
    return;
  }
  if (successor.cause === 'background-clock-stalled') {
    if (successor.phase === 'awaiting-gesture' || successor.phase === 'preparing-suspend') {
      prepareStalledPlaybackScopeAttempt(successor, { notifyWhenPrepared: true }).catch((error) => {
        log.warn('[Audio] Successor stalled recovery preparation failed', error);
      });
    }
    return;
  }
  setAttemptPhase(successor, 'awaiting-clock-verification');
  successor.clockVerified = false;
  scheduleAutomaticClockVerification(successor);
}

function resumeContext(
  recovery: PlaybackScopeAttempt,
  source: 'automatic' | 'gesture',
): Promise<ContextResumeResult> {
  const slot = source === 'automatic' ? 'automaticResume' : 'gestureResume';
  const existing = recovery[slot];
  if (existing) return existing;

  if (ownsAttempt(recovery)) {
    setAttemptPhase(recovery, source === 'automatic' ? 'automatic-resuming' : 'gesture-resuming');
    recovery.clockVerified = false;
  }

  // The one recovery resume (Phase 7 7B-5, C1-I12), with this
  // owner's step rules; a newer resume of the same attempt replaces an older
  // one's promotion.
  recovery.resume?.drop();
  const flight = requestAudioContextResume(recovery.context, {
    resumeSlot: source === 'gesture' ? RESUME_PLAY_GESTURE : RESUME_AUTO,
    deadlineSlot: source === 'gesture' ? DEADLINE_GESTURE_RESUME : DEADLINE_AUTO_RESUME,
    holds: () => ownsAttempt(recovery),
    promoted: (callerWaits) => {
      setAttemptPhase(recovery, 'awaiting-clock-verification');
      recovery.clockVerified = false;
      // A gesture caller probes its own token while its flight is open. Once
      // the resume deadline has returned it running:false, this late
      // `running` has no other prober, so the owner verifies it (fix lane G7).
      if (source === 'automatic' || !callerWaits) scheduleAutomaticClockVerification(recovery);
    },
    // After the deadline a clock-stalled attempt still parked waits for its
    // gesture again; otherwise the attempt waits for a resume.
    missed: () =>
      setAttemptPhase(
        recovery,
        recovery.cause === 'background-clock-stalled' && isAudioContextPrepared(recovery.context)
          ? 'awaiting-gesture'
          : 'awaiting-resume',
      ),
    landed: () => handleRetiredResumeLanding(recovery),
    result: (outcome) => {
      if (source === 'automatic' && recovery.identity.demoOutput) reportBlockedResume(recovery);
      return outcome === 'refused'
        ? { running: false, rejoinEmitted: false }
        : contextResumeResult(recovery);
    },
  });
  recovery.resume = flight;
  // A native picker can interrupt playback without hiding the document. The
  // inspector defers to this attempt, so only this owner can offer a gesture.
  // WebKit can settle resume() before returning to running. Give that edge
  // the rest of this same flight's budget before asking for a tap.
  if (source === 'automatic' && reportsAtResumeDeadline(recovery.identity)) {
    Promise.all([flight.settled, flight.deadline])
      .then(() => {
        if (recovery.resume !== flight || verifySilentFileResume(recovery)) return;
        reportBlockedResume(recovery);
      })
      .catch((error) => log.debug('[Audio] Interruption follow-up failed', error));
  }
  const operation = flight.settled.finally(() => {
    if (recovery[slot] === operation) recovery[slot] = null;
  });
  recovery[slot] = operation;
  return operation;
}

function playbackScopeAttemptCanAcceptGesture(recovery: PlaybackScopeAttempt): boolean {
  if (recovery.cause !== 'background-clock-stalled') {
    return (
      recovery.phase === 'awaiting-resume' ||
      recovery.phase === 'automatic-resuming' ||
      recovery.phase === 'gesture-resuming' ||
      recovery.phase === 'awaiting-clock-verification'
    );
  }
  return recovery.phase === 'awaiting-gesture' && isAudioContextPrepared(recovery.context);
}

export function hasPendingPlaybackScopeAttempt(mode?: RejoinMode): boolean {
  return Boolean(
    pendingPlaybackScopeAttempt &&
    (mode === undefined || pendingPlaybackScopeAttempt.identity.mode === mode) &&
    pendingPlaybackScopeAttempt.phase !== 'cancelled' &&
    pendingPlaybackScopeAttempt.phase !== 'completed',
  );
}

/** Opaque identity for the exact interruption that a trusted PLAY may resume. */
export function getPendingPlaybackScopeAttemptForGesture(): object | null {
  return pendingPlaybackScopeAttempt &&
    playbackScopeAttemptCanAcceptGesture(pendingPlaybackScopeAttempt)
    ? pendingPlaybackScopeAttempt.attemptToken
    : null;
}

/** Includes a still-preparing attempt so a healthy probe can retire it exactly. */
export function getPendingPlaybackScopeAttemptForHealth(): object | null {
  return pendingPlaybackScopeAttempt?.attemptToken ?? null;
}

/**
 * The gesture recovery's own observation (ownership record Decision 5, Phase
 * 7 7C-1), at the moment its callers read the clock requirement before: a
 * running state-interruption attempt still waiting for its resume moves to
 * clock verification. No query changes the owner's state.
 */
function observeRunningInterruption(): void {
  const recovery = pendingPlaybackScopeAttempt;
  if (
    recovery &&
    recovery.cause === 'state-interruption' &&
    String(recovery.context.state) === 'running' &&
    (recovery.phase === 'awaiting-resume' || recovery.phase === 'automatic-resuming')
  ) {
    // Some WebKit revisions update `state` without delivering statechange in
    // time. Promote only to provisional verification; never commit here.
    setAttemptPhase(recovery, 'awaiting-clock-verification');
    recovery.clockVerified = false;
  }
}

/** An early settlement may precede a switch to running with no statechange. */
function verifySilentFileResume(recovery: PlaybackScopeAttempt): boolean {
  if (
    recovery.cause !== 'state-interruption' ||
    recovery.phase !== 'awaiting-resume' ||
    document.visibilityState !== 'visible' ||
    String(recovery.context.state) !== 'running' ||
    !ownsAttempt(recovery) ||
    !identityStillCurrent(recovery.identity) ||
    !reportsAtResumeDeadline(recovery.identity)
  ) {
    return false;
  }
  observeRunningInterruption();
  scheduleAutomaticClockVerification(recovery);
  return true;
}

/**
 * A file picker closed while a native interruption was pending. Its owner
 * still has the only right to resume, verify and rejoin this output.
 * False leaves a fresh inspection to the caller.
 */
export function recheckInterruptedFileOutput(): boolean {
  const recovery = pendingPlaybackScopeAttempt;
  if (!recovery || !ownsAttempt(recovery) || document.visibilityState !== 'visible') return false;
  const identity = activePlaybackIdentity();
  if (identity?.mode !== 'file' || !captureLocalFileOutputIdentity()) return false;
  if (!identitiesEqual(recovery.identity, identity)) {
    retirePlaybackScopeAttempt(recovery);
    return false;
  }
  if (recovery.cause === 'state-interruption' && !verifySilentFileResume(recovery)) {
    reportBlockedResume(recovery);
  }
  return true;
}

export function isPlaybackScopeAttemptCurrent(attemptToken: object): boolean {
  const recovery = activePlaybackScopeAttempt;
  return Boolean(
    recovery &&
    recovery.attemptToken === attemptToken &&
    recovery.phase !== 'cancelled' &&
    activeBindingToken === recovery.bindingToken &&
    recovery.generation === playbackScopeGeneration,
  );
}

/**
 * The playback scope's trusted gesture, first step (RO-01, Phase 7 7C-1; one
 * owner sequence in two steps, so the recovery dialog's 1 s wait races the
 * resume alone): resume the pending attempt synchronously inside the
 * caller's activation, a clock-stalled one only when its exact native
 * preparation is complete. Its answer settles by the resume deadline; the
 * caller (a lock-screen PLAY, or since 7C-2 the owner's dialog branch after
 * that wait) hands it to finishPlaybackScopeRecoveryFromGesture.
 */
export function beginPlaybackScopeRecoveryFromGesture(): Promise<ContextResumeResult> {
  const recovery = pendingPlaybackScopeAttempt;
  if (!recovery) {
    return Promise.resolve({ running: false, rejoinEmitted: false });
  }
  if (recovery.cause === 'background-clock-stalled') {
    if (!playbackScopeAttemptCanAcceptGesture(recovery)) {
      countAudioRecovery(TAPS_REFUSED);
      return Promise.resolve({ running: false, rejoinEmitted: false });
    }
    return resumeContext(recovery, 'gesture');
  }
  recovery.blockedResumeReported = false;
  if (String(recovery.context.state) === 'running') {
    setAttemptPhase(recovery, 'awaiting-clock-verification');
    recovery.clockVerified = false;
    return Promise.resolve(contextResumeResult(recovery));
  }
  return resumeContext(recovery, 'gesture');
}

/** Commit any recovery only after its exact foreground clock probe passes. */
function confirmPlaybackScopeAttemptHealth(attemptToken: object): ContextResumeResult {
  const recovery = pendingPlaybackScopeAttempt;
  if (
    !recovery ||
    recovery.attemptToken !== attemptToken ||
    !ownsAttempt(recovery) ||
    recovery.phase !== 'awaiting-clock-verification' ||
    !identityStillCurrent(recovery.identity) ||
    String(recovery.context.state) !== 'running'
  ) {
    return { running: false, rejoinEmitted: false };
  }
  setAttemptPhase(recovery, 'awaiting-clock-verification');
  recovery.clockVerified = true;
  const foregroundCheck = getPendingForegroundAudioContextClockHealthCheck();
  if (foregroundCheck?.context === recovery.context) {
    consumeForegroundAudioContextClockHealthCheck(foregroundCheck.token, { clockProved: true });
  }
  const rejoinEmitted = completeRunningPlaybackScopeAttempt(recovery);
  return {
    running: String(recovery.context.state) === 'running',
    rejoinEmitted,
  };
}

/**
 * Retire only the exact attempt with this token, of either scope (Phase 7
 * 7C-5: one retire-by-token API; each scope keeps its own effect). A
 * play-request attempt is cancelled with its originating foreground check,
 * and a context it left parked is restored through the retired-suspend
 * cleanup while the page is visible; a playback-scope attempt is retired and
 * the context is left as it is. true when the owner held an attempt with
 * this token.
 */
export function retireAudioContextRecoveryAttempt(attemptToken: object): boolean {
  const restart = pendingPlayRequestAttempt;
  if (restart?.attemptToken === attemptToken) {
    const checkToken = restart.checkToken;
    retirePlayRequestAttempt(restart, true, 'cancelled');
    if (pendingForegroundClockHealthIncident?.token === checkToken) {
      pendingForegroundClockHealthIncident = null;
    }
    return true;
  }
  const recovery = pendingPlaybackScopeAttempt;
  if (!recovery || recovery.attemptToken !== attemptToken) return false;
  retirePlaybackScopeAttempt(recovery);
  return true;
}

/**
 * A trusted PLAY resumed the context for this exact file attempt, but the
 * attempt's output no longer plays (a local PAUSE stopped it), so it can never
 * prove its clock (owner answer Q12, C1-I5 lock-screen pause, Phase 7 7B-6).
 * Retire it and arm the next PLAY's clock check in its place
 * (retireUnprovedPlaybackScopeAttempt). The PLAY then rejoins the room
 * itself. true when the attempt was retired here.
 */
function retireStalePlaybackScopeAttempt(attemptToken: object): boolean {
  const recovery = pendingPlaybackScopeAttempt;
  if (
    !recovery ||
    recovery.attemptToken !== attemptToken ||
    !ownsAttempt(recovery) ||
    recovery.identity.mode !== 'file' ||
    recovery.phase !== 'awaiting-clock-verification' ||
    String(recovery.context.state) !== 'running' ||
    identityStillCurrent(recovery.identity)
  ) {
    return false;
  }
  retireUnprovedPlaybackScopeAttempt(recovery);
  return true;
}

/**
 * Escalate the exact provisional attempt whose trusted gesture's probe
 * proved the native clock is frozen. Its one caller, the second step, reads
 * this attempt's requirement current in the same synchronous block (held,
 * awaiting clock verification, running, with a current identity), so only
 * its cause is left to tell (Phase 7 7C-5). A state interruption becomes a
 * clock stall. A file's clock stall resumed by its own gesture is parked
 * once more, so its dialog asks for one more tap (owner decision 2026-11-10,
 * App 9.0.42); after that, and for other playback, it is rejected.
 * Preparation retains the same token; the recovery event is emitted only
 * after suspend/interrupted is concrete.
 */
async function escalatePlaybackScopeAttemptToClockStalled(
  recovery: PlaybackScopeAttempt,
): Promise<PlaybackScopeEscalationResult> {
  if (recovery.cause === 'background-clock-stalled') {
    if (recovery.identity.mode === 'youtube' || recovery.frozenTapReparked) return 'rejected';
    recovery.frozenTapReparked = true;
  }
  recovery.cause = 'background-clock-stalled';
  recovery.clockVerified = false;
  setAttemptPhase(recovery, 'preparing-suspend');
  await prepareStalledPlaybackScopeAttempt(recovery, { notifyWhenPrepared: true });
  if (
    ownsAttempt(recovery) &&
    recovery.phase === 'awaiting-gesture' &&
    isAudioContextPrepared(recovery.context)
  ) {
    return 'prepared';
  }
  return ownsAttempt(recovery) && recovery.phase === 'preparing-suspend' ? 'preparing' : 'rejected';
}

/**
 * The playback scope's trusted gesture, second step (RO-01, Phase 7 7C-1),
 * for the recovery dialog and a Media Session PLAY alike. A resume that did
 * not reach running is let go: the owner verifies a late running state
 * itself (fix lane G7). Otherwise the owner observes the running attempt,
 * probes the clock of this exact attempt, and escalates a frozen clock to a
 * prepared stalled recovery or commits a healthy one with its one rejoin.
 * With no running attempt to verify, a PLAY that clears a local pause
 * retires the stale attempt (7B-6). The caller's currency is read before the
 * requirement, inside the probe and after it, never after the commit.
 */
export async function finishPlaybackScopeRecoveryFromGesture(
  attemptToken: object,
  caller: PlaybackScopeGestureCaller,
): Promise<PlaybackScopeGestureOutcome> {
  if (!caller.running) return { kind: 'not-running' };
  if (!caller.isCurrent() || !isPlaybackScopeAttemptCurrent(attemptToken)) {
    return { kind: 'superseded' };
  }
  observeRunningInterruption();
  const recovery = pendingPlaybackScopeAttempt;
  const requirementIsCurrent = (): boolean =>
    !!recovery &&
    ownsAttempt(recovery) &&
    recovery.phase === 'awaiting-clock-verification' &&
    String(recovery.context.state) === 'running' &&
    identityStillCurrent(recovery.identity);
  if (!recovery || recovery.attemptToken !== attemptToken || !requirementIsCurrent()) {
    return caller.clearsLocalPause?.() && retireStalePlaybackScopeAttempt(attemptToken)
      ? { kind: 'stale-retired' }
      : { kind: 'superseded' };
  }
  const health = await probeClockWithoutResume(
    recovery.context,
    () => caller.isCurrent() && requirementIsCurrent(),
  );
  if (!health.healthy) {
    caller.unhealthy?.(health);
    if (health.reason !== 'clock-stalled') return { kind: 'unverified' };
  }
  if (!caller.isCurrent() || !requirementIsCurrent()) return { kind: 'superseded' };
  if (!health.healthy) {
    return {
      kind: 'escalated',
      escalation: await escalatePlaybackScopeAttemptToClockStalled(recovery),
    };
  }
  const confirmed = confirmPlaybackScopeAttemptHealth(attemptToken);
  return confirmed.running
    ? { kind: 'recovered', rejoinEmitted: confirmed.rejoinEmitted }
    : { kind: 'superseded' };
}

// ── The recovery dialog's tap (app.ts; RO-01, Phase 7 7C-2) ───────────

/** What the recovery dialog asks for, which picks the branch of its tap. */
interface AudioOutputGestureSelector {
  /** The play-request restart attempt the dialog serves (a failed PLAY's), if any. */
  readonly playRequestAttemptToken?: object;
  /** A failed PLAY to retry, or a playing output to restore. */
  readonly intent: 'retry-failed-play' | 'restore-playing-output';
}

/** The recovery dialog, as the rest of its tap's recovery reads it. */
interface AudioOutputGestureCaller {
  /** The dialog still acts for this tap. */
  readonly isCurrent: () => boolean;
  /** The dialog's signal: an abort ends the wait for the play-request clock requirement at once. */
  readonly signal: AbortSignal;
  /** Commits the play-request attempt after a healthy clock (a failed PLAY's closure, RO-36). */
  readonly confirm?: (attemptToken: object) => boolean;
  /** Called with the probe's answer when the output is unhealthy, before anything retires or escalates. */
  readonly unhealthy: (health: AudioContextHealth) => void;
}

/** A tap's resume, as the dialog's 1 s wait answers it. */
interface GestureFlightResult {
  readonly running: boolean;
  readonly rejoinEmitted: boolean;
}

/**
 * How the rest of a dialog tap's recovery ended, for app.ts: the output
 * recovered (the dialog then retries a failed PLAY, or publishes its rejoin
 * unless the owner's commit published one); a frozen clock was escalated to a
 * playback-scope attempt prepared for a new tap while the dialog still acts
 * (it shows the same request again); a play-request restart was prepared for
 * a frozen clock (the dialog queues its request); the context still does not
 * run while the dialog acts, its resume refused or never landed (the dialog
 * shows the same request again, once per tap); or nothing is left to do.
 */
type AudioOutputGestureOutcome =
  | { readonly kind: 'stopped' | 'escalated' | 'not-running' }
  | { readonly kind: 'clock-stalled'; readonly preparation: PlayRequestRestartPreparation }
  | { readonly kind: 'recovered'; readonly rejoinEmitted: boolean };

/** A dialog tap's recovery: `finish` runs the rest of it once the dialog has closed. */
interface AudioOutputGestureRecovery {
  readonly finish: () => Promise<AudioOutputGestureOutcome>;
}

const GESTURE_STOPPED: AudioOutputGestureOutcome = { kind: 'stopped' };

/**
 * The dialog's wait after its tap for that tap's resume, over that flight
 * only (1 s, DEADLINE_GESTURE_FLOW; in app.ts until Phase 7 7C-2): when the
 * timer wins, whether the context runs then stands for the flight's answer.
 * Only the ordinary branch's resume can lose it; the owners' resumes settle
 * by their 750 ms deadline. That branch waits for a resume still in flight
 * once more, up to the dialog's 5 s limit (DEADLINE_CLOCK_REQUIREMENT, App
 * 9.0.42).
 */
function waitForGestureFlight(
  flight: Promise<GestureFlightResult>,
  slot = DEADLINE_GESTURE_FLOW,
  waitMs = AUDIO_RECOVERY_GESTURE_WAIT_MS,
): Promise<GestureFlightResult> {
  return raceAudioRecoveryDeadline(
    slot,
    flight,
    delay(waitMs).then(() => ({
      running: String(getExistingAudioContext()?.state) === 'running',
      rejoinEmitted: false,
    })),
  );
}

/**
 * The dialog's wait after its tap for the play-request restart's clock
 * requirement (Phase 7 7B-5, owner answer Q7; in app.ts until 7C-2). Nothing
 * polls: the owner's promise settles when the gesture's resume promotes the
 * attempt, and when the attempt is retired, cancelled or superseded; the
 * dialog's AbortSignal, its currency read again on every visibility change,
 * and the 5 s limit end the wait too. A promoted attempt's requirement is
 * then read at once.
 */
async function waitForPlayRequestClockRequirement(
  attemptToken: object,
  isCurrent: () => boolean,
  signal: AbortSignal,
  timeoutMs = AUDIO_RECOVERY_CLOCK_REQUIREMENT_WAIT_MS,
): Promise<NonNullable<ReturnType<typeof getPlayRequestClockRequirement>> | null> {
  let endWait!: () => void;
  const ended = new Promise<'ended'>((resolve) => {
    endWait = () => resolve('ended');
  });
  const readCurrency = (): void => {
    if (!isCurrent()) endWait();
  };
  signal.addEventListener('abort', endWait);
  document.addEventListener('visibilitychange', readCurrency);
  try {
    readCurrency();
    const outcome = await raceAudioRecoveryDeadline(
      DEADLINE_CLOCK_REQUIREMENT,
      Promise.race([whenPlayRequestClockRequirement(attemptToken), ended]),
      delay(timeoutMs).then(() => 'limit' as const),
    );
    if (outcome !== 'promoted' || !isCurrent()) return null;
    const requirement = getPlayRequestClockRequirement();
    return requirement?.attemptToken === attemptToken && requirement.isCurrent()
      ? requirement
      : null;
  } finally {
    signal.removeEventListener('abort', endWait);
    document.removeEventListener('visibilitychange', readCurrency);
  }
}

/**
 * A clock check that resumes nothing, the owner's one probe site: the
 * dialog's after its tap, for both of its own branches, a local-file PLAY's
 * foreground check (Phase 7 7C-3), and since 7C-5 the automatic clock
 * verification and the playback scope's second step.
 */
function probeClockWithoutResume(
  context: AudioContext | null,
  isCurrent: () => boolean,
): Promise<AudioContextHealth> {
  return probeAudioContextHealth({
    attemptResume: false,
    context: context ?? undefined,
    isCurrent,
  });
}

/**
 * The dialog gives up on its play-request attempt: retire it and, while the
 * page is visible, arm the next PLAY's clock check in its place.
 */
function retirePlayRequestAttemptForNextPlay(
  attemptToken: object,
  context: AudioContext | null,
): void {
  const retired = retireAudioContextRecoveryAttempt(attemptToken);
  if (retired && context && document.visibilityState === 'visible') {
    armForegroundAudioContextClockHealthCheck(context);
  }
}

/**
 * The play-request branch: the tap resumes the restart attempt the dialog
 * serves through its owner. After the dialog closed: the 1 s
 * wait, the wait for the attempt's clock requirement (5 s at most), then the
 * promoted attempt's clock probe. With no requirement, or an unhealthy clock,
 * the attempt retires and the next PLAY's clock check takes its place; a
 * healthy clock commits through the caller's confirm (a failed PLAY's
 * closure, RO-36), else the owner's own.
 */
function recoverPlayRequestFromGesture(
  attemptToken: object,
  caller: AudioOutputGestureCaller,
): AudioOutputGestureRecovery {
  const flight = resumePreparedPlayRequestRestartFromGesture(attemptToken).then(
    (result): GestureFlightResult => ({ running: result.running, rejoinEmitted: false }),
  );
  return {
    finish: async () => {
      await waitForGestureFlight(flight);
      if (!caller.isCurrent()) return GESTURE_STOPPED;
      const requirement = await waitForPlayRequestClockRequirement(
        attemptToken,
        caller.isCurrent,
        caller.signal,
      );
      if (!requirement) {
        retirePlayRequestAttemptForNextPlay(attemptToken, getExistingAudioContext());
        return GESTURE_STOPPED;
      }
      const { context } = requirement;
      const health = await probeClockWithoutResume(
        context,
        () => caller.isCurrent() && requirement.isCurrent(),
      );
      if (!health.healthy || String(context.state) !== 'running') {
        caller.unhealthy(health);
        retirePlayRequestAttemptForNextPlay(attemptToken, context);
        return GESTURE_STOPPED;
      }
      const confirmed = caller.confirm
        ? caller.confirm(attemptToken)
        : confirmPlayRequestAttemptHealth(attemptToken);
      return confirmed ? { kind: 'recovered', rejoinEmitted: false } : GESTURE_STOPPED;
    },
  };
}

/**
 * The tap's resume of a playback-scope attempt did not reach running by its
 * deadline. One still in flight gets the rest of the dialog's 5 s limit: when
 * it lands, the owner verifies it and no dialog comes back. Refused, or with
 * no answer by then, the attempt still waits and the sound is still off.
 */
async function waitForLateGestureResume(
  attemptToken: object,
  caller: AudioOutputGestureCaller,
): Promise<AudioOutputGestureOutcome> {
  const flight = pendingPlaybackScopeAttempt?.resume;
  if (flight?.active() && !caller.signal.aborted) {
    let endWait!: () => void;
    const ended = new Promise<void>((resolve) => {
      endWait = resolve;
    });
    caller.signal.addEventListener('abort', endWait);
    await raceAudioRecoveryDeadline(
      DEADLINE_CLOCK_REQUIREMENT,
      Promise.race([flight.native.catch(() => undefined), ended]),
      delay(AUDIO_RECOVERY_CLOCK_REQUIREMENT_WAIT_MS),
    );
    caller.signal.removeEventListener('abort', endWait);
  }
  return caller.isCurrent() &&
    isPlaybackScopeAttemptCurrent(attemptToken) &&
    String(getExistingAudioContext()?.state) !== 'running'
    ? { kind: 'not-running' }
    : GESTURE_STOPPED;
}

/**
 * The playback scope's branch, for a restore while a file attempt accepts
 * the gesture: the tap is the attempt's first step; after the dialog closed,
 * the 1 s wait and the second step (7C-1), with the dialog's currency and
 * its log of an unhealthy clock. A frozen clock escalated to a prepared
 * attempt asks for the same request again while the dialog acts, and so does
 * a resume that left this attempt's context parked: the attempt still waits,
 * and its late running state, verified by the owner, withdraws that dialog.
 */
function recoverPlaybackScopeFromGesture(
  attemptToken: object,
  caller: AudioOutputGestureCaller,
): AudioOutputGestureRecovery {
  const flight = beginPlaybackScopeRecoveryFromGesture().then((result): GestureFlightResult => ({
    running: result.running,
    rejoinEmitted: result.rejoinEmitted,
  }));
  return {
    finish: async () => {
      const resumed = await waitForGestureFlight(flight);
      if (!caller.isCurrent()) return GESTURE_STOPPED;
      // Chained and returned, not awaited: an `await` here would settle
      // `finish` a microtask turn or two sooner than it always has.
      return finishPlaybackScopeRecoveryFromGesture(attemptToken, {
        running: resumed.running,
        isCurrent: caller.isCurrent,
        unhealthy: caller.unhealthy,
      }).then((recovery): AudioOutputGestureOutcome | Promise<AudioOutputGestureOutcome> => {
        if (
          recovery.kind === 'escalated' &&
          recovery.escalation === 'prepared' &&
          caller.isCurrent()
        ) {
          return { kind: 'escalated' };
        }
        if (recovery.kind === 'not-running') {
          return waitForLateGestureResume(attemptToken, caller);
        }
        return recovery.kind === 'recovered'
          ? { kind: 'recovered', rejoinEmitted: resumed.rejoinEmitted || recovery.rejoinEmitted }
          : GESTURE_STOPPED;
      });
    },
  };
}

/**
 * The ordinary branch: no owner attempt to resume, so the tap restarts the
 * shared context itself (created if absent), the dialog's own resume. It
 * first cancels a pending playback-scope attempt: for a failed PLAY's retry,
 * so the exact failed PLAY owns the gesture, its clock check and its
 * continuation; for a restore, which takes this branch only while no file
 * attempt is pending, the attempt for other playback (a YouTube one after
 * the room switched to a file), so it can neither park the context again
 * under the clock check nor wait on, and the restore always realigns (App
 * 9.0.42, the owner's decision of 2026-11-10; until then the owner's
 * identity check retired it once it saw the context run, Phase 7 7C-K8).
 * The branch carries no attempt. After the dialog closed: the 1 s wait,
 * which only this resume can lose, and while the context does not run yet,
 * one more wait for that resume up to the dialog's 5 s limit: no owner
 * attempt verifies a late running state here, so the branch itself checks
 * the clock once it runs and the dialog realigns once, with no new dialog
 * (App 9.0.42, the owner's decision of 2026-11-11; the shape the playback
 * scope keeps since 7B-5). Then the clock probe, and a frozen clock prepares
 * a play-request restart for a new tap, given up at once when the dialog no
 * longer acts and the page is hidden as that preparation answers (F-2502).
 */
function recoverUnownedContextFromGesture(
  caller: AudioOutputGestureCaller,
): AudioOutputGestureRecovery {
  // Cancel a pending attempt before the resume, one still parking the
  // context too, so nothing can commit that attempt, publish its rejoin,
  // park the context again under the dialog's clock check or wait on for a
  // later gesture, and the dialog's own retry or rejoin follows. A suspend
  // it has in flight is the ledger's to undo.
  const pendingAttemptToken = getPendingPlaybackScopeAttemptForHealth();
  if (pendingAttemptToken) retireAudioContextRecoveryAttempt(pendingAttemptToken);
  countAudioRecovery(RESUME_DIALOG);
  const flight = restartAudioContextFromGesture()
    .then((): GestureFlightResult => ({ running: true, rejoinEmitted: false }))
    .catch((error): GestureFlightResult => {
      log.warn('[Audio] Gesture recovery failed', error);
      return { running: false, rejoinEmitted: false };
    });
  let flightSettled = false;
  const markFlightSettled = (): void => {
    flightSettled = true;
  };
  flight.then(markFlightSettled, markFlightSettled);
  return {
    finish: async () => {
      let resumed = await waitForGestureFlight(flight);
      if (!caller.isCurrent()) return GESTURE_STOPPED;
      if (!resumed.running && !flightSettled) {
        resumed = await waitForGestureFlight(
          flight,
          DEADLINE_CLOCK_REQUIREMENT,
          AUDIO_RECOVERY_CLOCK_REQUIREMENT_WAIT_MS,
        );
        if (!caller.isCurrent()) return GESTURE_STOPPED;
      }
      const context = getExistingAudioContext();
      const health = await probeClockWithoutResume(context, caller.isCurrent);
      if (!health.healthy || !resumed.running) {
        caller.unhealthy(health);
        if (health.reason === 'clock-stalled' && context && caller.isCurrent()) {
          const preparation = await preparePlayRequestRestartAfterClockStall(context);
          if (preparation && caller.isCurrent()) return { kind: 'clock-stalled', preparation };
          // The dialog no longer acts and the page is hidden as the
          // preparation answers: no dialog can show its request, the
          // return's inspection would defer to the parked restart, and a
          // file that plays has no PLAY to take it (F-2502). Give it up as
          // the play-request branch gives its attempt up. The suspension it
          // leaves goes to the return's inspection, or to the playback
          // scope where its statechange comes after the suspend promise
          // (an interruption of the playing file), or is undone by the
          // retired-suspend cleanup when it lands on a visible page. A PLAY
          // whose clock check is sampling this incident at that moment
          // stops with no notice, as a check does that a hidden moment
          // interrupts. An ending on a visible page (a pause, another
          // track, a newer PLAY or request) leaves the restart to the PLAY,
          // or the newer request's dialog, that follows.
          if (preparation && document.visibilityState !== 'visible') {
            retirePlayRequestAttemptForNextPlay(preparation.attemptToken, context);
          }
        }
        // Refused, or no answer within the limit: the sound is still off.
        return health.reason === 'not-running' && caller.isCurrent()
          ? { kind: 'not-running' }
          : GESTURE_STOPPED;
      }
      return { kind: 'recovered', rejoinEmitted: false };
    },
  };
}

/**
 * The recovery dialog's tap (RO-01, Phase 7 7C-2): the one owner call app.ts
 * makes inside the button's activation, after its iOS primer. It picks the
 * branch synchronously and issues that branch's native resume before it
 * returns, with no await before it (ownership record Decision 4): the
 * play-request restart the dialog serves; else, for a restore while a file
 * attempt of the playback scope is pending, that attempt (none that accepts
 * the gesture yet: null, and nothing is resumed, waited for or counted); else
 * the ordinary branch. `finish` is the rest once the dialog has closed: the
 * 1 s wait for that resume, then the branch's steps. The owner reads the
 * dialog's currency where app.ts read it before, and none after its commit;
 * app.ts keeps the dialog, its slot, its follow-up queue, the failed PLAY's
 * retry and its own rejoin.
 */
export function beginAudioOutputGestureRecovery(
  selector: AudioOutputGestureSelector,
  caller: AudioOutputGestureCaller,
): AudioOutputGestureRecovery | null {
  if (selector.playRequestAttemptToken) {
    return recoverPlayRequestFromGesture(selector.playRequestAttemptToken, caller);
  }
  if (
    selector.intent === 'restore-playing-output' &&
    (hasPendingPlaybackScopeAttempt('file') || hasPendingPlaybackScopeAttempt('system-audio'))
  ) {
    const attemptToken = getPendingPlaybackScopeAttemptForGesture();
    return attemptToken ? recoverPlaybackScopeFromGesture(attemptToken, caller) : null;
  }
  return recoverUnownedContextFromGesture(caller);
}

// ── A local-file PLAY's foreground clock check (transport; RO-01, Phase 7 7C-3) ──

/**
 * Whether a PLAY may start while the page is hidden. `continuous-clock` marks
 * a room start: a server-committed PRO start (its PLAY, a seek, the restart
 * after a re-entry; App 9.0.850, owner decision 2026-12-01) and, since App
 * 9.0.851 (owner request 2026-12-02), a Standard room host's start and a
 * guest's PLAY, decode completion and sync start. Such a start goes on when
 * the context runs and its clock kept up with the wall clock over a recent
 * window (admitHiddenFileStart). Every other PLAY stops while hidden, as
 * before.
 */
export type FileStartHiddenPolicy = 'continuous-clock';

/** The PLAY, as its clock check reads it. */
interface FileStartClockCaller {
  /** The PLAY still acts (transport: its recovery intent, its invocation, its output). */
  readonly isCurrent: () => boolean;
  /** Absent: the PLAY stops while the page is hidden. */
  readonly hiddenStart?: FileStartHiddenPolicy;
}

/**
 * Start the file source (`proceed`); ask for a gesture, for a frozen clock
 * whose restart is prepared or still preparing (`clock-stalled`, with that
 * preparation) or for a context that is not running (`context-not-running`);
 * or stop with no notice (`abort`).
 */
type FileStartClockVerdict =
  | { readonly kind: 'proceed' | 'abort' | 'context-not-running' }
  | { readonly kind: 'clock-stalled'; readonly preparation: PlayRequestRestartPreparation };

const FILE_START_PROCEED: FileStartClockVerdict = { kind: 'proceed' };
const FILE_START_ABORT: FileStartClockVerdict = { kind: 'abort' };
const FILE_START_NOT_RUNNING: FileStartClockVerdict = { kind: 'context-not-running' };

/**
 * A local-file PLAY's clock check before its source starts (RO-01, Phase 7
 * 7C-3; transport keeps the notice, its generation and its retry). iOS may
 * report `running` after foreground while its native clock is frozen, so the
 * one incident a hidden -> visible return armed is sampled first. With none
 * pending the answer is null at once: the PLAY goes on with no wait. The
 * incident's currency is read before the caller's, in the probe and once
 * after it. An incident that another healthy sample settled meanwhile lets a
 * current PLAY go on. A healthy clock consumes the incident; a frozen one has the
 * play-request restart park the context before any dialog shows, so the
 * button's gesture resumes it synchronously, and the answer carries that
 * preparation (nothing is read after it); an inconclusive sample proceeds and
 * keeps the incident for a later PLAY. A hidden page cannot be sampled: the
 * PLAY stops, unless the caller is a room start and the clock kept running
 * over a recent window (admitHiddenFileStart), which proceeds and keeps the
 * incident for the visible return (App 9.0.850).
 */
export function checkForegroundClockBeforeFileStart(
  caller: FileStartClockCaller,
): Promise<FileStartClockVerdict> | null {
  const check = getPendingForegroundAudioContextClockHealthCheck();
  // The probe starts inside this call; the rest runs after it.
  return (
    check &&
    (async (): Promise<FileStartClockVerdict> => {
      const isCurrent = (): boolean => check.isCurrent() && caller.isCurrent();
      const health = await probeClockWithoutResume(check.context, isCurrent);
      if (!isCurrent()) {
        // The return's own check (output-health.ts, or a playback-scope
        // attempt's) can settle the incident while this PLAY samples it.
        if (!check.wasProvedHealthy() || !caller.isCurrent()) return FILE_START_ABORT;
        return String(check.context.state) === 'running'
          ? FILE_START_PROCEED
          : FILE_START_NOT_RUNNING;
      }
      if (health.healthy) {
        consumeForegroundAudioContextClockHealthCheck(check.token);
        return FILE_START_PROCEED;
      }
      if (health.reason === 'clock-stalled') {
        const preparation = await preparePlayRequestRestart(check.token);
        return preparation ? { kind: 'clock-stalled', preparation } : FILE_START_ABORT;
      }
      if (health.reason === 'not-running') return FILE_START_NOT_RUNNING;
      if (health.reason === 'hidden') {
        // The screen is off. A room start (a server-committed PRO start, or a
        // Standard host's or guest's start since 9.0.851) follows the room
        // when the clock provably kept running over a recent window; the
        // incident stays for the return to sample. A frozen clock, a PLAY with
        // no hidden policy (playback outside a room, the guided demo, a manual
        // offset replay, an output refresh) and an incident with no hidden
        // sample stop, as before. A suspended or interrupted context answered
        // not-running above.
        return caller.hiddenStart === 'continuous-clock' && admitHiddenFileStart(check.token)
          ? FILE_START_PROCEED
          : FILE_START_ABORT;
      }
      // `superseded` stops. `inconclusive` is not evidence of a fault:
      // proceed, and keep the token so a later PLAY samples it again.
      return health.reason === 'inconclusive' ? FILE_START_PROCEED : FILE_START_ABORT;
    })()
  );
}

/**
 * A room start while the page is hidden (App 9.0.850; Standard rooms since
 * 9.0.851): true when the incident with this token is current, its context
 * runs and its clock kept up with the wall clock over a recent window, within
 * the budget hiddenStartClockKeptUp measures. The window starts at the
 * incident's hidden start sample: the hidden edge, the last check over a
 * window of at least AUDIO_HIDDEN_START_MIN_WINDOW_MS, which moves the sample
 * to now whatever it answers, or since App 9.0.851 the last hidden resume
 * that ended a loss past the budget (restartHiddenStartWindowAfterLoss). So
 * one loss of audio time (a step of the wall clock, a long route change, a
 * call) stops only the start that saw it and any start less than a full
 * window after that refusal or that resume, where measuring from the hidden
 * edge stopped every start after it until the screen came on. A shorter
 * window leaves the sample where it was, so a chain of quick starts on a
 * frozen clock cannot slide it forward, and after a refusal or such a resume
 * the next start needs a full window, over which a frozen clock falls a whole
 * window behind. A start it lets through also moves the incident's hidden
 * sample, so the visible return's continuity test measures the output that
 * start began. An incident armed with no hidden sample proves nothing.
 */
function admitHiddenFileStart(token: object): boolean {
  const incident = pendingForegroundClockHealthIncident;
  if (
    !incident ||
    incident.token !== token ||
    incident.generation !== foregroundClockHealthGeneration ||
    String(incident.context.state) !== 'running'
  ) {
    return false;
  }
  const from = incident.hiddenStartSample;
  const now = readHiddenClockSample(incident.context);
  if (!from || !now) return false;
  const keptUp = hiddenStartClockKeptUp(from, now);
  const fullWindow = now.wallMs - from.wallMs >= AUDIO_HIDDEN_START_MIN_WINDOW_MS;
  const proceed = keptUp && (from.keptUp || fullWindow);
  if (fullWindow) incident.hiddenStartSample = { ...now, keptUp: proceed };
  if (proceed) incident.hiddenSample = now;
  return proceed;
}

/**
 * The context runs again while the page is hidden (App 9.0.851, owner answer
 * 2026-12-02): a call, an alarm or a long route change took it out of
 * running, and the OS, the owner's own resume of a playing file or a PLAY's
 * wake brought it back. When its clock fell behind by more than a start's
 * budget over the window to now (hiddenStartClockKeptUp), a start measured
 * across that loss stopped, and only that refusal moved the window: a
 * Standard host's next-track start is one attempt, so its room went silent at
 * the next track, and a PRO room waited for a reconcile. The window starts
 * again here instead, as after a refusal: the incident's hidden start sample
 * moves to now, not kept up, so the first start a full window after the
 * resume goes on, while a clock still frozen falls a whole window behind by
 * then and stops. A loss within the budget leaves the sample where it was,
 * so a brief suspension never delays a start. The hidden sample stays, so the
 * visible return's continuity test still measures the loss. The binding calls
 * this on each running statechange while hidden, with no timer and no native
 * call; a resume that dispatches no statechange moves nothing, and the
 * refusal rule covers it as before.
 */
function restartHiddenStartWindowAfterLoss(context: AudioContext): void {
  const incident = pendingForegroundClockHealthIncident;
  if (
    !incident ||
    incident.context !== context ||
    incident.generation !== foregroundClockHealthGeneration
  ) {
    return;
  }
  const from = incident.hiddenStartSample;
  const now = readHiddenClockSample(context);
  if (!from || !now || hiddenStartClockKeptUp(from, now)) return;
  incident.hiddenStartSample = { ...now, keptUp: false };
}

/**
 * A hidden start's budget, which a start's check (admitHiddenFileStart) and a
 * hidden resume (restartHiddenStartWindowAfterLoss) share: true when the
 * context's clock fell behind the wall clock from `from` to `now` by no more
 * than the background continuity tolerance plus
 * AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE of that window.
 */
function hiddenStartClockKeptUp(from: HiddenClockSample, now: HiddenClockSample): boolean {
  const windowMs = Math.max(0, now.wallMs - from.wallMs);
  return (
    hiddenClockGapSeconds(from, now) <=
    BACKGROUND_FILE_OUTPUT_CONTINUITY_TOLERANCE_SECONDS +
      (windowMs / 1_000) * AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE
  );
}

/**
 * Arm identity-fenced recovery. A stalled running context exposes its token to
 * the UI only after the native suspend has concretely taken effect.
 */
export async function armPlaybackScopeAttemptFromBackground(
  context: AudioContext,
  cause: RecoveryCause = 'background-clock-stalled',
): Promise<object | null> {
  const identity = activePlaybackIdentity();
  const bindingToken = activeBindingToken;
  if (!identity || identity.mode !== 'file' || !bindingToken) return null;

  let recovery = pendingPlaybackScopeAttempt;
  if (
    recovery &&
    (recovery.context !== context ||
      recovery.cause !== cause ||
      !identitiesEqual(recovery.identity, identity))
  ) {
    retirePlaybackScopeAttempt(recovery);
    recovery = null;
  }
  if (!recovery) recovery = createPlaybackScopeAttempt(context, identity, bindingToken, cause);

  if (cause !== 'background-clock-stalled') return recovery.attemptToken;
  if (recovery.phase === 'awaiting-gesture' && isAudioContextPrepared(context)) {
    return recovery.attemptToken;
  }
  if (recovery.phase === 'gesture-resuming' || recovery.phase === 'awaiting-clock-verification') {
    return null;
  }

  const prepared = await prepareStalledPlaybackScopeAttempt(recovery);
  return prepared && ownsAttempt(recovery) ? recovery.attemptToken : null;
}

// ── The room output keepalive (RO-01; PRO App 9.0.850, Standard App 9.0.851) ──

/** The keepalive's two nodes on the context they play on. */
interface OutputKeepalive {
  readonly context: AudioContext;
  readonly oscillator: OscillatorNode;
  readonly gain: GainNode;
}

/**
 * The context the engine's latest binding seated, while that binding lasts.
 * The engine binds a context once the start tap's audio activation has
 * resumed it (the first user-gesture audio start), so nothing plays before.
 */
let outputKeepaliveSeat: { readonly context: AudioContext; readonly bindingToken: object } | null =
  null;
/** The keepalive while it plays: one at most, on the seated context. */
let outputKeepalive: OutputKeepalive | null = null;
/**
 * A pagehide stops the keepalive until a pageshow or a visible return brings
 * the page back: a stalled iOS navigation can foreground the same document
 * with no pageshow (session-reset.ts).
 */
let outputKeepalivePageHidden = false;

/**
 * The room output keepalive (PRO rooms since App 9.0.850, owner decision
 * 2026-12-01; Standard rooms since App 9.0.851, owner request 2026-12-02):
 * while a room session is active, either a PRO room context (the room context
 * the PRO runtime projects, from its entry until its leave, a terminal end or
 * a re-entry that fails) or a Standard room session
 * (isStandardRoomSessionActive, from the host's started session or the
 * guest's join until the leave), one sub-audible sine plays straight into the
 * seated context's destination, past the effects, the visualizer and every
 * tap, so the room's output is never exact digital silence between tracks or
 * during a pause. Its level and frequency, and why, are in
 * context-protocol.ts. Every change that can start or stop it calls this: the
 * binding, a room lifecycle change (subscribeRoomAuthorityLifecycle), the
 * context's close, pagehide, pageshow and a visible return. It never resumes
 * or suspends the context: a context parked for a recovery tap stays parked,
 * and its nodes play again when the context runs, through any suspend and
 * resume of its own context.
 */
function syncOutputKeepalive(): void {
  const seat = outputKeepaliveSeat;
  const context =
    seat &&
    !outputKeepalivePageHidden &&
    String(seat.context.state) !== 'closed' &&
    (getState('room.context').kind === 'pro' || isStandardRoomSessionActive())
      ? seat.context
      : null;
  const playing = outputKeepalive;
  if (playing && playing.context !== context) {
    outputKeepalive = null;
    stopOutputKeepalive(playing);
  }
  if (context && !outputKeepalive) outputKeepalive = startOutputKeepalive(context);
}

function startOutputKeepalive(context: AudioContext): OutputKeepalive | null {
  let oscillator: OscillatorNode | null = null;
  let gain: GainNode | null = null;
  try {
    oscillator = context.createOscillator();
    gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = AUDIO_OUTPUT_KEEPALIVE_FREQUENCY_HZ;
    // The sine's peak is 1 (full scale); its level in dBFS sets the gain.
    gain.gain.value = 10 ** (AUDIO_OUTPUT_KEEPALIVE_LEVEL_DBFS / 20);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    return { context, oscillator, gain };
  } catch (error) {
    // Nothing plays; the next change that calls the sync tries again.
    if (oscillator) disconnectOutputKeepaliveNode(oscillator);
    if (gain) disconnectOutputKeepaliveNode(gain);
    log.debug('[Audio] Output keepalive could not start', error);
    return null;
  }
}

/**
 * A sine stopped at any phase leaves a step of at most its own peak
 * (AUDIO_OUTPUT_KEEPALIVE_LEVEL_DBFS), so no fade is needed; a fade would
 * never finish on a suspended context.
 */
function stopOutputKeepalive(keepalive: OutputKeepalive): void {
  try {
    keepalive.oscillator.stop();
  } catch {
    // A closed context has already stopped it.
  }
  disconnectOutputKeepaliveNode(keepalive.oscillator);
  disconnectOutputKeepaliveNode(keepalive.gain);
}

function disconnectOutputKeepaliveNode(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    // Already out of the graph.
  }
}

/** Bind one context and return an exact disposer for engine re-initialization. */
export function bindAudioContextInterruptionRecovery(context: AudioContext): () => void {
  let disposed = false;
  let resumeWithoutPlayback: Promise<void> | null = null;
  let observedHidden = document.visibilityState === 'hidden';
  let foregroundHealthToken: object | null = null;
  let hiddenContinuityCaptured = false;
  const bindingToken = {};
  activeBindingToken = bindingToken;
  if (pendingPlaybackScopeAttempt) retirePlaybackScopeAttempt(pendingPlaybackScopeAttempt);
  activePlaybackScopeAttempt = null;
  const retireSupersededOutput = (): void => {
    if (disposed || activeBindingToken !== bindingToken) return;
    const recovery = activePlaybackScopeAttempt;
    if (
      (recovery?.identity.demoOutput || recovery?.identity.mode === 'system-audio') &&
      !identityStillCurrent(recovery.identity)
    ) {
      // Retire even a completed gesture token so it cannot retain the previous
      // demo's decoded PCM after exit or carry a late resume into its successor.
      // A share that ended leaves nothing to restore either.
      retireUnprovedPlaybackScopeAttempt(recovery);
    }
  };
  /**
   * A received share needs its own look at the context: it has no return
   * inspection (output-health.ts reads a file's source), and its reception
   * can start or start again while the context is already parked.
   */
  const recoverReceivedShare = (): void => {
    const identity = activePlaybackIdentity();
    if (
      disposed ||
      activeBindingToken !== bindingToken ||
      document.visibilityState !== 'visible' ||
      identity?.mode !== 'system-audio' ||
      !isAudioContextPrepared(context) ||
      (pendingPlaybackScopeAttempt && identityStillCurrent(pendingPlaybackScopeAttempt.identity))
    ) {
      return;
    }
    // A restart of the file that played before: its dialog, if any, has its
    // own way out, which restores the context.
    releaseUnclaimedPlayRequestRestart(context);
    if (!isPlayRequestRestartOwned(context)) handleInterruption(String(context.state));
  };
  const checkReceivedShareClock = async (): Promise<void> => {
    const identity = activePlaybackIdentity();
    if (identity?.mode !== 'system-audio' || String(context.state) !== 'running') return;
    const isCurrent = (): boolean =>
      !disposed &&
      activeBindingToken === bindingToken &&
      !pendingPlaybackScopeAttempt &&
      identityStillCurrent(identity);
    const health = await probeClockWithoutResume(context, isCurrent);
    if (health.reason !== 'clock-stalled' || !isCurrent()) return;
    await prepareStalledPlaybackScopeAttempt(
      createPlaybackScopeAttempt(context, identity, bindingToken, 'background-clock-stalled'),
      { notifyWhenPrepared: true },
    );
  };
  const disposeIdentityObservers = [
    bus.on('player:buffer-changed', () => {
      if (disposed || activeBindingToken !== bindingToken) return;
      // A re-decode can replace a queue file's PCM without changing its
      // resident or queue id. Retire that interruption instead of retaining
      // the old buffer while a native promise is outstanding.
      const recovery = pendingPlaybackScopeAttempt;
      if (recovery?.identity.mode === 'file' && recovery.cause === 'state-interruption') {
        retireUnprovedPlaybackScopeAttempt(recovery);
      }
      retireSupersededOutput();
    }),
    bus.on('state:demo.active', retireSupersededOutput),
    bus.on('state:demo.currentTrackIndex', retireSupersededOutput),
    ...(
      [
        'state:systemAudio.isReceiving',
        'state:playback.activity',
        'state:playback.mode',
        'state:room.context',
        'state:setup.sessionStarted',
      ] as const
    ).map((event) =>
      bus.on(event, () => {
        retireSupersededOutput();
        recoverReceivedShare();
      }),
    ),
  ];

  const continueRecoveryInForeground = (recovery: PlaybackScopeAttempt): void => {
    if (
      disposed ||
      activeBindingToken !== bindingToken ||
      document.visibilityState !== 'visible' ||
      !ownsAttempt(recovery) ||
      !identityStillCurrent(recovery.identity)
    ) {
      return;
    }
    if (
      recovery.cause === 'state-interruption' &&
      recovery.phase === 'awaiting-resume' &&
      isAudioContextPrepared(context)
    ) {
      resumeContext(recovery, 'automatic').catch((error) => {
        log.warn('[Audio] Foreground automatic resume failed', error);
      });
      return;
    }
    if (verifySilentFileResume(recovery)) return;
    if (recovery.cause === 'background-clock-stalled') emitPreparedRecovery(recovery);
    // Either cause: a running attempt that could not prove its clock while
    // hidden has no other prober on return (fix lane G7). A stalled attempt is
    // never resumed here; only its trusted gesture resumes it.
    if (recovery.phase === 'awaiting-clock-verification' && String(context.state) === 'running') {
      scheduleAutomaticClockVerification(recovery);
    }
  };

  const captureHiddenContinuityIncident = (): void => {
    if (hiddenContinuityCaptured) return;
    const existingForegroundCheck = getPendingForegroundAudioContextClockHealthCheck();
    if (existingForegroundCheck?.context === context && isPlayRequestRestartOwned(context)) {
      // A prepared/gesture-verifying restart owns this token. Replacing it at
      // a second hidden boundary would cancel the trusted recovery attempt.
      foregroundHealthToken = existingForegroundCheck.token;
      hiddenContinuityCaptured = true;
      return;
    }
    foregroundHealthToken = armForegroundAudioContextClockHealthCheck(context, {
      captureHiddenContinuity: true,
    });
    hiddenContinuityCaptured = foregroundHealthToken !== null;
  };

  const handleVisibilityChange = (): void => {
    if (disposed || activeBindingToken !== bindingToken) return;
    if (document.visibilityState === 'hidden') {
      // Capture the physical Web Audio clock at the actual hidden boundary.
      // The earlier app-level resume listener can then inspect this exact
      // incident on `visible`, independent of listener registration order.
      captureHiddenContinuityIncident();
      observedHidden = true;
      return;
    }
    if (!observedHidden || document.visibilityState !== 'visible') return;
    observedHidden = false;
    hiddenContinuityCaptured = false;
    let recovery =
      pendingPlaybackScopeAttempt?.context === context ? pendingPlaybackScopeAttempt : null;
    if (recovery && (!ownsAttempt(recovery) || !identityStillCurrent(recovery.identity))) {
      retirePlaybackScopeAttempt(recovery);
      recovery = null;
    }
    if (recovery && ownsAttempt(recovery) && identityStillCurrent(recovery.identity)) {
      // Each return may ask once more for a resume that is still refused:
      // the dialog that is open serves the newer request, and one that never
      // opened, or closed while the page was hidden, opens now.
      recovery.blockedResumeReported = false;
      const foregroundCheck = getPendingForegroundAudioContextClockHealthCheck();
      if (foregroundCheck?.context === context) {
        consumeForegroundAudioContextClockHealthCheck(foregroundCheck.token);
        if (foregroundHealthToken === foregroundCheck.token) foregroundHealthToken = null;
      }
      if (recovery.cause === 'state-interruption') {
        if (recovery.phase === 'automatic-resuming') {
          // A hidden iOS resume may leave its native Promise unresolved until
          // after the page is visible again. Follow the bounded flight rather
          // than abandoning foreground recovery in `automatic-resuming`.
          // Once its deadline settles the phase, retry a still-prepared
          // context or begin the foreground-only clock proof.
          const hiddenResume = recovery.automaticResume;
          if (hiddenResume) {
            hiddenResume
              .then(() => continueRecoveryInForeground(recovery))
              .catch((error) => log.warn('[Audio] Hidden resume follow-up failed', error));
          }
        } else {
          continueRecoveryInForeground(recovery);
        }
      } else {
        continueRecoveryInForeground(recovery);
      }
      return;
    }
    const existingForegroundCheck = getPendingForegroundAudioContextClockHealthCheck();
    if (existingForegroundCheck?.context === context) {
      // A token captured on `hidden` owns this same visibility incident. Do
      // not replace it with a visible-only token and discard its continuity
      // evidence merely because this listener runs after the app guard.
      foregroundHealthToken = existingForegroundCheck.token;
    } else {
      // Binding can be installed while already hidden, so retain a visible
      // fallback for that bootstrap edge even though it has no hidden sample.
      foregroundHealthToken = armForegroundAudioContextClockHealthCheck(context);
    }
    recoverReceivedShare();
    checkReceivedShareClock().catch((error) => {
      log.warn('[Audio] Received share clock check failed', error);
    });
  };

  /** A suspended or interrupted context that no suspend lease or fence waits for. */
  const handleInterruption = (state: string): void => {
    const identity = activePlaybackIdentity();
    let recovery =
      pendingPlaybackScopeAttempt?.context === context ? pendingPlaybackScopeAttempt : null;
    if (recovery && identity && !identitiesEqual(recovery.identity, identity)) {
      retirePlaybackScopeAttempt(recovery);
      recovery = null;
    }

    if (recovery?.cause === 'background-clock-stalled') {
      recovery.clockVerified = false;
      // Already parked for its gesture: this is the state its own parking
      // reached, which Chromium reports after the suspend promise that
      // parked it, and its dialog was asked for then. Asking again with
      // another identity closed and reopened that dialog (it was Known gap
      // C1-I11, one prepared notice; App 9.0.42).
      if (recovery.phase === 'awaiting-gesture') return;
      setAttemptPhase(recovery, 'awaiting-gesture');
      emitPreparedRecovery(recovery);
      return;
    }

    if (identity && !recovery) {
      recovery = createPlaybackScopeAttempt(context, identity, bindingToken, 'state-interruption');
    }

    log.info(`[Audio] AudioContext ${state}: auto-resuming`);
    if (recovery) {
      // An active local-file output is allowed to keep its native audio
      // session alive while iOS moves the page to the background. Calling
      // resume() here is deliberately best-effort and synchronous with the
      // native statechange; health proof, UI, and room rejoin remain gated
      // by scheduleAutomaticClockVerification() until foreground. A received
      // share plays through this context too. YouTube and idle contexts have
      // no Web Audio output to preserve and must not manufacture a hidden
      // resume.
      const canAttemptHiddenResume =
        document.visibilityState === 'hidden' &&
        (identity?.mode === 'system-audio' ||
          (identity?.mode === 'file' && getState('playback.lifecycle') === PLAYBACK_STATE.PLAYING));
      if (
        (document.visibilityState === 'visible' || canAttemptHiddenResume) &&
        !recovery.gestureResume
      ) {
        resumeContext(recovery, 'automatic').catch((error) => {
          log.warn('[Audio] State-change automatic resume failed', error);
        });
      }
    } else if (document.visibilityState === 'visible' && !resumeWithoutPlayback) {
      countAudioRecovery(RESUME_AUTO);
      const operation = context
        .resume()
        .catch((error) => log.debug('[Audio] Auto-resume failed', error))
        .finally(() => {
          if (resumeWithoutPlayback === operation) resumeWithoutPlayback = null;
        });
      resumeWithoutPlayback = operation;
    }
  };

  /**
   * First in the context's one dispatcher. A parked state that
   * the suspend ledger or a play-request restart keeps goes to them next.
   */
  const judgeStateChange = (ledgerKeepsState: boolean): void => {
    if (disposed || activeBindingToken !== bindingToken) return;
    const state = String(context.state);
    // WebKit does not guarantee visibilitychange is delivered before the
    // native AudioContext interruption. Remember the hidden interval from
    // either signal so the matching visible event cannot be discarded.
    if (document.visibilityState === 'hidden') {
      captureHiddenContinuityIncident();
      observedHidden = true;
      // The context runs again while hidden, after a call, an alarm or a
      // long route change: a hidden start's window starts again here when the
      // clock lost more than its budget (App 9.0.851).
      if (state === 'running') restartHiddenStartWindowAfterLoss(context);
    }
    if (ledgerKeepsState) return;

    if (state === 'suspended' || state === 'interrupted') {
      handleInterruption(state);
      return;
    }

    if (state === 'closed') {
      if (pendingPlaybackScopeAttempt?.context === context)
        retirePlaybackScopeAttempt(pendingPlaybackScopeAttempt);
      if (activePlaybackScopeAttempt?.context === context) activePlaybackScopeAttempt = null;
      if (activeBindingToken === bindingToken) activeBindingToken = null;
      // The output keepalive's nodes went with the context; the next
      // binding seats it on the new one.
      syncOutputKeepalive();
      return;
    }

    // A play-request attempt waiting for its tap is parked again on this edge
    // by its own owner, the same rule as this scope's below (C1-I13 a, Phase
    // 7 7B-2): every context has this binding, so it hands the edge over.
    if (state === 'running') reparkPlayRequestAttemptAfterResume(context);
    const recovery =
      pendingPlaybackScopeAttempt?.context === context ? pendingPlaybackScopeAttempt : null;
    if (state === 'running' && recovery) {
      // Its own resume, the deadline passed or not, is promoted by the
      // dispatcher's last part next (C1-I12, Phase 7 7B-5): a late gesture
      // resume is not an outside resume to undo, and is verified (G7).
      if (recovery.resume?.active()) return;
      if (
        recovery.phase === 'gesture-resuming' ||
        recovery.phase === 'awaiting-clock-verification'
      ) {
        setAttemptPhase(recovery, 'awaiting-clock-verification');
        return;
      }
      if (recovery.cause === 'background-clock-stalled' && recovery.phase === 'awaiting-gesture') {
        // A late automatic resume undid the prepared suspension before the
        // user tapped. Re-establish the suspension; do not let resume() become
        // a no-op inside the eventual trusted activation.
        prepareStalledPlaybackScopeAttempt(recovery, { notifyWhenPrepared: true }).catch(
          (error) => {
            log.warn('[Audio] Failed to restore prepared recovery after late resume', error);
          },
        );
        return;
      }
      setAttemptPhase(recovery, 'awaiting-clock-verification');
      recovery.clockVerified = false;
      scheduleAutomaticClockVerification(recovery);
    }
  };

  /**
   * A suspend landed inside the late fence that no attempt waits for. Other
   * playback (YouTube) has no dialog, so it is the interruption it would be
   * outside the fence (owner answer Q6, Phase 7 7B-4). A local file, a
   * received share, or nothing playing, is left to the ledger, which undoes
   * the retired suspend; a file or a share is then adopted for its dialog.
   */
  const takeLateSuspend = (): boolean => {
    if (disposed || activeBindingToken !== bindingToken) return false;
    const identity = activePlaybackIdentity();
    if (identity?.mode !== 'youtube') return false;
    handleInterruption(String(context.state));
    return true;
  };

  const disposeStateDispatch = bindAudioContextStateDispatch(context, {
    judge: judgeStateChange,
    adoptRetiredSuspend: () => adoptRetiredSuspendForCurrentPlayback(context, bindingToken),
    takeLateSuspend,
  });
  document.addEventListener('visibilitychange', handleVisibilityChange);

  // The output keepalive plays on the context this binding seats while a room
  // session is active (a PRO room since 9.0.850, a Standard room session
  // since 9.0.851); a room lifecycle change, a pagehide, a pageshow or a
  // visible return asks again, and the disposer takes it off this context.
  const handleKeepalivePageHide = (): void => {
    outputKeepalivePageHidden = true;
    syncOutputKeepalive();
  };
  const handleKeepalivePageShow = (): void => {
    outputKeepalivePageHidden = false;
    syncOutputKeepalive();
  };
  // Apart from handleVisibilityChange, which returns early once this
  // binding is no longer the active one (a closed context clears it).
  const handleKeepaliveVisibleReturn = (): void => {
    if (document.visibilityState === 'visible') handleKeepalivePageShow();
  };
  outputKeepaliveSeat = { context, bindingToken };
  const disposeKeepaliveRoomObserver = subscribeRoomAuthorityLifecycle(syncOutputKeepalive);
  window.addEventListener('pagehide', handleKeepalivePageHide);
  window.addEventListener('pageshow', handleKeepalivePageShow);
  document.addEventListener('visibilitychange', handleKeepaliveVisibleReturn);
  syncOutputKeepalive();

  return () => {
    disposed = true;
    for (const dispose of disposeIdentityObservers) dispose();
    if (foregroundHealthToken) {
      consumeForegroundAudioContextClockHealthCheck(foregroundHealthToken);
      foregroundHealthToken = null;
    }
    if (pendingPlaybackScopeAttempt?.context === context)
      retirePlaybackScopeAttempt(pendingPlaybackScopeAttempt);
    if (activePlaybackScopeAttempt?.context === context) activePlaybackScopeAttempt = null;
    if (activeBindingToken === bindingToken) activeBindingToken = null;
    disposeKeepaliveRoomObserver();
    window.removeEventListener('pagehide', handleKeepalivePageHide);
    window.removeEventListener('pageshow', handleKeepalivePageShow);
    document.removeEventListener('visibilitychange', handleKeepaliveVisibleReturn);
    if (outputKeepaliveSeat?.bindingToken === bindingToken) {
      outputKeepaliveSeat = null;
      syncOutputKeepalive();
    }
    disposeStateDispatch();
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}

/**
 * The owner's sub-steps, for its tests only (Phase 7 7C-4): the very
 * functions, in this one object because no public route reproduces them
 * with the same answers. The owner tables read them through their one
 * driver (__tests__/__helpers__/audio-output-owners.ts), as do the rows that
 * call a sub-step themselves. Production code never imports it.
 */
export const ownerSubStepsForTests = {
  armForegroundAudioContextClockHealthCheck,
  preparePlayRequestRestart,
  preparePlayRequestRestartAfterClockStall,
  resumePreparedPlayRequestRestartFromGesture,
  getPlayRequestClockRequirement,
  whenPlayRequestClockRequirement,
  requestRetiredAudioContextSuspendCleanup,
};
