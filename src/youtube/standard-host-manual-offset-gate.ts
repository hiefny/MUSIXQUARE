/**
 * Synchronous safety boundary for the lazily loaded local YouTube
 * manual-offset transaction. Every caller that can publish or replace media
 * reads this tiny eager facade; iframe commands and their verifier stay in the
 * deferred runtime.
 * The legacy export names are shared by Standard hosts and PRO participants;
 * PRO supplies its server checkpoint through the read-only timeline provider.
 */

import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { MANUAL_SYNC_OFFSET_LIMIT_SEC } from '../core/constants.ts';
import { getState, setState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { getCurrentQueueItemId, getQueueItemById } from '../player/queue-model.ts';
import { STATE_BROADCAST_DEDUP_MS } from './constants.ts';
import {
  clearProCoordinatorYouTubeNudgeAnchor,
  getYouTubeManualOffsetEndpointIdentity,
  PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER,
} from './local-offset.ts';
import { getCurrentSessionId, getYouTubePlayer, type YouTubePlayerInstance } from './_state.ts';

export interface StandardHostManualOffsetRuntimeHooks {
  readPlaybackIntent(): boolean | null;
  cancelForMediaTransition(): void;
  repairAfterTimerCleanup(): void;
  reset(): void;
}

export interface StandardHostManualOffsetLease {
  readonly generation: number;
  readonly player: YouTubePlayerInstance;
  readonly requestedOffsetSeconds: number;
  /** The setting shown now and kept afterwards: the request, except for the end guard's 0. */
  readonly settingOffsetSeconds: number;
  readonly priorRequestedOffset: number;
  readonly priorAppliedOffset: number;
  /** The setting before the first unsettled edit: where a failed edit goes back to. */
  readonly baselineRequestedOffset: number;
  readonly scheduled: boolean;
  isCurrent(): boolean;
  publishRequestedOffset(value: number): void;
  bindRuntimeHooks(hooks: StandardHostManualOffsetRuntimeHooks): boolean;
  commit(action: () => void): boolean;
  restorePrevious(action: () => void): boolean;
}

interface ActiveReservation {
  generation: number;
  identity: UserInputIdentity | null;
  hooks: StandardHostManualOffsetRuntimeHooks | null;
  previous: ActiveReservation | null;
  baselineRequestedOffset: number;
  baselineAppliedOffset: number;
  projectedRequestedOffset: number;
}

type StandardHostManualOffsetInputMode = 'debounced' | 'committed';

interface UserInputIdentity {
  player: YouTubePlayerInstance;
  sessionId: number;
  endpoint: string;
  queueItemId: string;
  subIndex: number;
  videoId: string;
}

interface PendingUserInput {
  identity: UserInputIdentity;
  requestedOffset: number;
  dueAt: number;
  baselineRequestedOffset: number;
  baselineAppliedOffset: number;
}

const USER_INPUT_TIMER = 'yt-standard-host-offset-input';
const USER_INPUT_DEBOUNCE_MS = 1_000;

type RuntimeModule = typeof import('./standard-host-manual-offset-runtime.ts');

let generation = 0;
let activeReservation: ActiveReservation | null = null;
let loadedRuntime: RuntimeModule | null = null;
let runtimeLoad: Promise<RuntimeModule> | null = null;
let settlementListeners: Array<() => void> = [];
let settlementEpoch = 0;
/** The kept Play or Pause; a newer one replaces it, so an old Play cannot undo a Pause. */
let keptPlaybackWish: (() => void) | null = null;
let pendingUserInput: PendingUserInput | null = null;

function readUserInputIdentity(player: YouTubePlayerInstance): UserInputIdentity | null {
  const endpoint = getYouTubeManualOffsetEndpointIdentity();
  if (getYouTubePlayer() !== player || getState('playback.mode') !== 'youtube' || !endpoint)
    return null;
  const queueItemId = getCurrentQueueItemId();
  const item = queueItemId ? getQueueItemById(queueItemId) : null;
  if (!queueItemId || item?.type !== 'youtube') return null;
  const subIndex = getState('youtube.currentSubIndex') ?? -1;
  const videoId = item.playlistId
    ? getState('youtube.subItemsMap')[item.playlistId]?.ids?.[subIndex] || ''
    : item.videoId || '';
  if (!videoId) return null;
  return {
    player,
    sessionId: getCurrentSessionId(),
    endpoint,
    queueItemId,
    subIndex,
    videoId,
  };
}

function matchesUserInputIdentity(identity: UserInputIdentity): boolean {
  const live = readUserInputIdentity(identity.player);
  return (
    !!live &&
    live.sessionId === identity.sessionId &&
    live.endpoint === identity.endpoint &&
    live.queueItemId === identity.queueItemId &&
    live.subIndex === identity.subIndex &&
    live.videoId === identity.videoId
  );
}

/**
 * A room start or seek reads the setting itself, waiting draft included, so
 * the draft must not run again. Its own pause and seek would land inside that
 * start, which then reads as paused and rolls back.
 */
export function adoptPendingManualOffsetInput(): void {
  clearPendingUserInput();
}

function currentPendingUserInput(): PendingUserInput | null {
  const pending = pendingUserInput;
  if (pending && !matchesUserInputIdentity(pending.identity)) {
    pendingUserInput = null;
    clearManagedTimer(USER_INPUT_TIMER);
    return null;
  }
  return pending;
}

function clearPendingUserInput(restoreRequested = false): boolean {
  const pending = pendingUserInput;
  pendingUserInput = null;
  clearManagedTimer(USER_INPUT_TIMER);
  if (restoreRequested && pending && matchesUserInputIdentity(pending.identity)) {
    setState(
      'sync.youtubeLocalOffset',
      activeReservation?.projectedRequestedOffset ?? pending.baselineRequestedOffset,
    );
    bus.emit('sync:display-update');
  }
  return pending !== null;
}

function schedulePendingUserInput(): void {
  const pending = currentPendingUserInput();
  if (!pending) return;
  const waitMs = Math.max(0, pending.dueAt - Date.now());
  clearManagedTimer(USER_INPUT_TIMER);
  if (waitMs > 0) {
    setManagedTimer(USER_INPUT_TIMER, flushPendingUserInput, waitMs);
  } else if (!activeReservation) {
    // Let the previous runtime finish unwinding before the next one begins.
    queueMicrotask(() => {
      if (pendingUserInput === pending) flushPendingUserInput();
    });
  }
}

function flushPendingUserInput(): void {
  const pending = currentPendingUserInput();
  if (!pending) return;
  if (Date.now() < pending.dueAt) {
    schedulePendingUserInput();
    return;
  }
  if (activeReservation) return;
  pendingUserInput = null;
  clearManagedTimer(USER_INPUT_TIMER);
  beginReservation(
    pending.identity.player,
    pending.requestedOffset,
    true,
    pending.baselineRequestedOffset,
    pending.baselineAppliedOffset,
    pending.identity,
  );
}

function releaseSettlementListeners(): void {
  const listeners = settlementListeners;
  settlementListeners = [];
  if (listeners.length === 0) return;
  const epoch = settlementEpoch;
  queueMicrotask(() => {
    if (epoch !== settlementEpoch) return;
    // A rapid follow-up edit extends the same media fence. Preserve every
    // deferred intent until the newest transaction owns a verified boundary.
    if (activeReservation) {
      settlementListeners.push(...listeners);
      return;
    }
    for (const listener of listeners) listener();
  });
}

function loadRuntime(): Promise<RuntimeModule> {
  runtimeLoad ??= import('./standard-host-manual-offset-runtime.ts')
    .then((runtime) => {
      loadedRuntime = runtime;
      return runtime;
    })
    .catch((error: unknown) => {
      // A chunk fetch can fail transiently during an atomic deployment. No
      // iframe command ran before evaluation, so release this flight and let a
      // later explicit input attempt the immutable URL again.
      loadedRuntime = null;
      runtimeLoad = null;
      throw error;
    });
  return runtimeLoad;
}

function clampOffset(offset: number): number {
  return Math.max(-MANUAL_SYNC_OFFSET_LIMIT_SEC, Math.min(MANUAL_SYNC_OFFSET_LIMIT_SEC, offset));
}

function makeLease(
  reservation: ActiveReservation,
  player: YouTubePlayerInstance,
  requestedOffsetSeconds: number,
  settingOffsetSeconds: number,
  priorRequestedOffset: number,
  priorAppliedOffset: number,
  scheduled = false,
): StandardHostManualOffsetLease {
  const isCurrent = (): boolean => activeReservation === reservation;
  return {
    generation: reservation.generation,
    player,
    requestedOffsetSeconds,
    settingOffsetSeconds,
    priorRequestedOffset,
    priorAppliedOffset,
    baselineRequestedOffset: reservation.baselineRequestedOffset,
    scheduled,
    isCurrent,
    publishRequestedOffset(value) {
      if (!isCurrent()) return;
      reservation.projectedRequestedOffset = value;
      setState('sync.youtubeLocalOffset', currentPendingUserInput()?.requestedOffset ?? value);
    },
    bindRuntimeHooks(hooks) {
      if (!isCurrent()) return false;
      reservation.hooks = hooks;
      return true;
    },
    commit(action) {
      if (!isCurrent()) return false;
      action();
      if (isCurrent()) {
        reservation.projectedRequestedOffset = getState('sync.youtubeLocalOffset');
        const pending = currentPendingUserInput();
        if (pending) {
          pending.baselineRequestedOffset = reservation.projectedRequestedOffset;
          pending.baselineAppliedOffset = getState('sync.youtubeCoordinatorAppliedOffset');
          setState('sync.youtubeLocalOffset', pending.requestedOffset);
          bus.emit('sync:display-update');
        }
        activeReservation = null;
        schedulePendingUserInput();
        releaseSettlementListeners();
      }
      return true;
    },
    restorePrevious(action) {
      if (!isCurrent()) return false;
      activeReservation = reservation.previous;
      action();
      const pending = currentPendingUserInput();
      if (pending) {
        setState('sync.youtubeLocalOffset', pending.requestedOffset);
        bus.emit('sync:display-update');
      }
      if (!activeReservation) {
        schedulePendingUserInput();
        releaseSettlementListeners();
      }
      return true;
    },
  };
}

function restoreFailedLoad(lease: StandardHostManualOffsetLease, error: unknown): void {
  lease.commit(() => {
    const reservation = activeReservation;
    setState(
      'sync.youtubeLocalOffset',
      reservation?.baselineRequestedOffset ?? lease.priorRequestedOffset,
    );
    setState(
      'sync.youtubeCoordinatorAppliedOffset',
      reservation?.baselineAppliedOffset ?? lease.priorAppliedOffset,
    );
    bus.emit('sync:display-update');
  });
  log.warn('[YouTube Sync] Standard-host manual-offset runtime failed to load:', error);
}

/**
 * Reserve the gate synchronously, before the dynamic import can yield. An
 * internal 0 is the end guard: it moves only the iframe back to the room
 * position, and the setting (a waiting draft included) stays for the next track.
 */
export function requestStandardHostManualOffsetTransaction(
  player: YouTubePlayerInstance,
  requestedOffsetSeconds: number,
): void {
  const settingOffset = getState('sync.youtubeLocalOffset') || 0;
  clearPendingUserInput(true);
  const priorRequestedOffset = getState('sync.youtubeLocalOffset') || 0;
  const priorAppliedOffset = getState('sync.youtubeCoordinatorAppliedOffset') || 0;
  beginReservation(
    player,
    requestedOffsetSeconds,
    false,
    priorRequestedOffset,
    priorAppliedOffset,
    undefined,
    requestedOffsetSeconds === 0 ? settingOffset : requestedOffsetSeconds,
  );
}

/** Accumulate user edits without owning playback until an actual command starts. */
export function requestUserStandardHostManualOffsetTransaction(
  player: YouTubePlayerInstance,
  requestedOffsetSeconds: number,
  inputMode: StandardHostManualOffsetInputMode,
): void {
  if (!Number.isFinite(requestedOffsetSeconds)) return;
  const identity = readUserInputIdentity(player);
  if (!identity) return;
  const previous = currentPendingUserInput();
  pendingUserInput = {
    identity,
    requestedOffset: clampOffset(requestedOffsetSeconds),
    dueAt: Date.now() + (inputMode === 'debounced' ? USER_INPUT_DEBOUNCE_MS : 0),
    baselineRequestedOffset:
      previous?.baselineRequestedOffset ??
      activeReservation?.baselineRequestedOffset ??
      getState('sync.youtubeLocalOffset'),
    baselineAppliedOffset:
      previous?.baselineAppliedOffset ??
      activeReservation?.baselineAppliedOffset ??
      getState('sync.youtubeCoordinatorAppliedOffset'),
  };
  setState('sync.youtubeLocalOffset', pendingUserInput.requestedOffset);
  bus.emit('sync:display-update');
  clearManagedTimer(USER_INPUT_TIMER);
  if (inputMode === 'committed') flushPendingUserInput();
  else schedulePendingUserInput();
}

function beginReservation(
  player: YouTubePlayerInstance,
  requestedOffsetSeconds: number,
  scheduled: boolean,
  priorRequestedOffset: number,
  priorAppliedOffset: number,
  userIdentity?: UserInputIdentity,
  settingOffsetSeconds = requestedOffsetSeconds,
): void {
  const requestedOffset = clampOffset(requestedOffsetSeconds);
  const settingOffset = clampOffset(settingOffsetSeconds);
  const reservation: ActiveReservation = {
    generation: ++generation,
    identity: userIdentity ?? readUserInputIdentity(player),
    hooks: activeReservation?.hooks ?? null,
    previous: activeReservation,
    baselineRequestedOffset: activeReservation?.baselineRequestedOffset ?? priorRequestedOffset,
    baselineAppliedOffset: activeReservation?.baselineAppliedOffset ?? priorAppliedOffset,
    projectedRequestedOffset: settingOffset,
  };
  activeReservation = reservation;
  const lease = makeLease(
    reservation,
    player,
    requestedOffset,
    settingOffset,
    priorRequestedOffset,
    priorAppliedOffset,
    scheduled,
  );

  // Requested state is immediate so rapid +/- inputs accumulate. Applied state
  // remains the last physically verified boundary until the runtime commits.
  setState('sync.youtubeLocalOffset', settingOffset);
  bus.emit('sync:display-update');

  const beginIfCurrent = (runtime: RuntimeModule): void => {
    if (!lease.isCurrent()) return;
    if (userIdentity && !matchesUserInputIdentity(userIdentity)) {
      resetStandardHostManualOffsetTransaction();
      return;
    }
    runtime.beginStandardHostManualOffsetTransaction(lease);
  };
  if (loadedRuntime) {
    beginIfCurrent(loadedRuntime);
    return;
  }
  void loadRuntime().then(beginIfCurrent, (error: unknown) => restoreFailedLoad(lease, error));
}

/** Preload hook used by focused tests and optional post-interaction warm-up. */
export function prepareStandardHostManualOffsetRuntimeForTests(): Promise<void> {
  return loadRuntime().then(() => undefined);
}

export function isStandardHostManualOffsetTransactionPending(): boolean {
  return activeReservation !== null;
}

/** Read user intent, not the temporary native pause used by a local rendezvous. */
export function getStandardHostManualOffsetPlaybackIntent(): boolean | null {
  const reservation = activeReservation;
  if (!reservation?.identity || !matchesUserInputIdentity(reservation.identity)) return null;
  return reservation.hooks?.readPlaybackIntent() ?? null;
}

/** Keep one-shot local actions behind the same verified iframe boundary. */
export function afterStandardHostManualOffsetTransaction(listener: () => void): boolean {
  if (!activeReservation) return false;
  settlementListeners.push(listener);
  return true;
}

/**
 * Keep a person's playback command until the offset edit settles, as playlist
 * navigation is kept. It is dropped when another video took over meanwhile.
 * `wish` marks a Play or a Pause, of which only the newest is kept.
 *
 * A Pause ends the edit instead of waiting for it: a stalled iframe cannot
 * verify an edit, and the room would play on for as long as the stall lasts.
 * The setting stays and the Pause applies it. Commands kept earlier still run
 * first, and only they can bring in another video, so the Pause meets it too.
 */
export function deferPastStandardHostManualOffset(
  command: () => void,
  wish?: 'play' | 'pause',
): boolean {
  if (!activeReservation) return false;
  const queueItemId = getCurrentQueueItemId();
  const sessionId = getCurrentSessionId();
  const subIndex = getState('youtube.currentSubIndex');
  const kept = (): void => {
    if (
      wish === 'pause' ||
      (queueItemId === getCurrentQueueItemId() &&
        sessionId === getCurrentSessionId() &&
        subIndex === getState('youtube.currentSubIndex'))
    ) {
      command();
    }
  };
  if (wish) {
    settlementListeners = settlementListeners.filter((listener) => listener !== keptPlaybackWish);
    keptPlaybackWish = kept;
  }
  settlementListeners.push(kept);
  if (wish === 'pause') {
    const listeners = settlementListeners;
    settlementListeners = [];
    retireActiveEdit();
    for (const listener of listeners) listener();
  }
  return true;
}

/**
 * Drop the waiting draft and the running edit; the setting stays. The room's
 * position stays anchored for the command that ends the edit, which takes it at
 * once. The window only outlasts that command's own iframe callback: until it
 * ends, no alignment and no press inside the video reaches the room.
 */
function retireActiveEdit(): boolean {
  const reservation = activeReservation;
  const hadPending = clearPendingUserInput();
  if (!reservation && !hadPending) return false;
  activeReservation = null;
  generation += 1;
  reservation?.hooks?.cancelForMediaTransition();
  if (reservation)
    setManagedTimer(
      PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER,
      clearProCoordinatorYouTubeNudgeAnchor,
      STATE_BROADCAST_DEDUP_MS,
    );
  bus.emit('sync:display-update');
  return true;
}

/**
 * Hard media transitions must synchronously invalidate a deferred command. The
 * setting stays: the start of the next media applies it.
 */
export function cancelStandardHostManualOffsetTransaction(): boolean {
  if (!retireActiveEdit()) return false;
  settlementEpoch += 1;
  settlementListeners = [];
  return true;
}

/** Restore a verifier whose page-wide managed timer was cleared mid-flight. */
export function repairStandardHostManualOffsetTransaction(): void {
  activeReservation?.hooks?.repairAfterTimerCleanup();
}

/** Session/authority teardown clears both a pending import and active runtime. */
export function resetStandardHostManualOffsetTransaction(): void {
  const reservation = activeReservation;
  clearPendingUserInput();
  activeReservation = null;
  generation += 1;
  settlementEpoch += 1;
  settlementListeners = [];
  reservation?.hooks?.reset();
  clearManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER);
  clearProCoordinatorYouTubeNudgeAnchor();
}
