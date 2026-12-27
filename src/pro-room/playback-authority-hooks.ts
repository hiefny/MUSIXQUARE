import type { ProRoomPlaybackTimingMode } from '../../cloudflare/pro-room-playback-timing.ts';
import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { forgetTrackLoadFailureNotice } from '../player/track-load-notice.ts';
import { resetStandardHostManualOffsetTransaction } from '../youtube/standard-host-manual-offset-gate.ts';
import type {
  ProPlaybackUiControlKind,
  ProPlaybackUiControlPendingEvent,
  ProPlaybackUiControlSettlementStatus,
  QueueItemId,
} from '../types/index.ts';

/**
 * Coordinator-free PRO playback seam.
 *
 * User/media observations travel out through one command handler. Canonical
 * server frames travel back through an explicitly branded authority token.
 * The token is passed down the exact call stack that applies a frame; there is
 * deliberately no page-global "applying server state" boolean. A slow R2
 * decode therefore cannot accidentally authorize a concurrent user click.
 */

export type ProPlaybackMediaKind = 'file' | 'youtube';
export type ProPlaybackCanonicalState = 'idle' | 'paused' | 'playing';

interface ProPlaybackIntentBase {
  roomId: string;
  roomEpoch: number;
  queueItemId: QueueItemId | null;
  positionSeconds: number;
  /** Participant-local UI correlation only; omitted from every Worker command. */
  clientUiControlToken?: number;
}

export type ProPlaybackUserIntent =
  | (ProPlaybackIntentBase & {
      kind: 'select';
      queueItemId: QueueItemId;
      youtubeSubIndex: number | null;
      youtubeVideoId: string | null;
      /**
       * Only on a selection the app makes itself, to answer one start: the
       * revision that start allows it to replace (ProPlaybackRoomStart).
       * Anything newer in the room drops it.
       */
      basePlaybackRevision?: number;
    })
  | (ProPlaybackIntentBase & { kind: 'play' | 'pause' | 'stop' | 'seek' })
  | (ProPlaybackIntentBase & { kind: 'next' | 'previous' })
  | (ProPlaybackIntentBase & {
      /**
       * The YouTube iframe observed that the current persisted playlist item
       * is crossing into its next sub-video. Unlike a user-initiated `next`,
       * this observation must remain fenced to the exact locally committed
       * playback revision so several browsers cannot advance the manifest
       * more than once.
       */
      kind: 'advance-sub-video';
      queueItemId: QueueItemId;
      observedPlaybackRevision: number;
    })
  | (ProPlaybackIntentBase & {
      kind: 'ended' | 'unavailable';
      queueItemId: QueueItemId;
      mediaKind: ProPlaybackMediaKind;
      /**
       * Exact canonical revision whose resident media emitted this
       * observation.  It is stamped synchronously by
       * routeProPlaybackCommand(), before the runtime command queue can move
       * on to a newer selection/seek/pause revision.
       */
      observedPlaybackRevision: number;
      observedPositionSeconds: number;
      durationSeconds: number | null;
      youtubeSubIndex?: number | null;
      youtubeVideoId?: string | null;
    });

export type ProPlaybackCommandHandler = (
  intent: Readonly<ProPlaybackUserIntent>,
) => void | Promise<void>;

/** The position the room is moving an item to while this device's media is not there yet. */
type ProPlaybackTargetPositionReader = (queueItemId: QueueItemId) => number | null;

let commandHandler: ProPlaybackCommandHandler | null = null;
let targetPositionReader: ProPlaybackTargetPositionReader | null = null;
let selectionCommandSequence = 0;
const pendingSelectionCommands = new Set<number>();

export function registerProPlaybackCommandHandler(
  handler: ProPlaybackCommandHandler | null,
  readTargetPosition: ProPlaybackTargetPositionReader | null = null,
): () => void {
  commandHandler = handler;
  targetPositionReader = readTargetPosition;
  return () => {
    if (commandHandler !== handler) return;
    commandHandler = null;
    targetPositionReader = null;
  };
}

/** The seek in an item that this device asked for last and the server has not answered yet. */
export function getPendingProPlaybackSeek(queueItemId: QueueItemId | null): number | null {
  if (activeUiControl?.kind !== 'seek' || activeUiControl.queueItemId !== queueItemId) return null;
  return activeUiControl.targetSeconds;
}

/**
 * Where a relative move starts while the room prepares a position: the seek
 * this device asked for last, else the start the server is preparing. Preparing
 * a file reads 0 locally until it is decoded. Null once the local position is
 * the room's again, and outside PRO rooms.
 */
export function getProPlaybackTargetPosition(queueItemId: QueueItemId | null): number | null {
  if (!queueItemId) return null;
  return getPendingProPlaybackSeek(queueItemId) ?? targetPositionReader?.(queueItemId) ?? null;
}

/**
 * True only while a PRO `select` command is crossing the server admission
 * boundary. During this window the visible renderer still belongs to the
 * outgoing row, so a seek routed from that renderer would carry stale UI
 * intent into the incoming row.
 */
export function isProPlaybackTrackSelectionPending(): boolean {
  return pendingSelectionCommands.size > 0;
}

type RoutedIntentOf<T> = T extends ProPlaybackUserIntent
  ? Omit<T, 'roomId' | 'roomEpoch' | 'observedPlaybackRevision' | 'clientUiControlToken'>
  : never;
type RoutedIntent = RoutedIntentOf<ProPlaybackUserIntent>;
type RoutedUiIntent = RoutedIntent & { kind: ProPlaybackUiControlKind };

interface ProPlaybackUiProjection {
  readonly wasPlaying: boolean;
}

const UI_CONTROL_TIMEOUT_TIMER = 'pro-playback-ui-control-timeout';
const UI_CONTROL_FAIL_OPEN_MS = 15_000;
let uiControlSequence = 0;
let activeUiControl: Readonly<ProPlaybackUiControlPendingEvent> | null = null;

function emitUiControlSettlement(
  event: Readonly<ProPlaybackUiControlPendingEvent>,
  status: ProPlaybackUiControlSettlementStatus,
  positionSeconds?: number,
): void {
  bus.emit('pro-playback:ui-control-settled', {
    token: event.token,
    kind: event.kind,
    queueItemId: event.queueItemId,
    status,
    ...(Number.isFinite(positionSeconds) ? { positionSeconds } : {}),
  });
}

function beginUiControl(
  intent: RoutedUiIntent,
  projection: Readonly<ProPlaybackUiProjection>,
): Readonly<ProPlaybackUiControlPendingEvent> {
  const previous = activeUiControl;
  if (previous) emitUiControlSettlement(previous, 'superseded');

  const event = Object.freeze({
    token: ++uiControlSequence,
    kind: intent.kind,
    queueItemId: intent.queueItemId,
    targetSeconds: Number.isFinite(intent.positionSeconds)
      ? Math.max(0, intent.positionSeconds)
      : 0,
    wasPlaying: projection.wasPlaying,
  });
  activeUiControl = event;
  clearManagedTimer(UI_CONTROL_TIMEOUT_TIMER);
  bus.emit('pro-playback:ui-control-pending', event);
  setManagedTimer(
    UI_CONTROL_TIMEOUT_TIMER,
    () => settleProPlaybackUiControl(event.token, 'failed'),
    UI_CONTROL_FAIL_OPEN_MS,
  );
  return event;
}

/**
 * Confirm that a queued local control is still the active projection and give
 * its actual network/media stage a fresh fail-open window. A superseded or
 * already-expired command must never be submitted later from the serial tail.
 */
export function refreshProPlaybackUiControlTimeout(token: number): boolean {
  const event = activeUiControl;
  if (!event || event.token !== token) return false;
  clearManagedTimer(UI_CONTROL_TIMEOUT_TIMER);
  setManagedTimer(
    UI_CONTROL_TIMEOUT_TIMER,
    () => settleProPlaybackUiControl(event.token, 'failed'),
    UI_CONTROL_FAIL_OPEN_MS,
  );
  return true;
}

export function settleProPlaybackUiControl(
  token: number,
  status: ProPlaybackUiControlSettlementStatus,
  positionSeconds?: number,
): boolean {
  const event = activeUiControl;
  if (!event || event.token !== token) return false;
  activeUiControl = null;
  clearManagedTimer(UI_CONTROL_TIMEOUT_TIMER);
  emitUiControlSettlement(event, status, positionSeconds);
  return true;
}

/**
 * Route an action whenever a coordinator-free PRO context is active.
 *
 * A PRO context without its command sink is an entry/recovery transition, not
 * permission to fall back to the legacy local-host path. Consume the action in
 * that short window so only a server-accepted command can move canonical
 * playback. Returning false is reserved for ordinary rooms.
 */
export function routeProPlaybackCommand(
  intent: RoutedIntent,
  uiProjection?: Readonly<ProPlaybackUiProjection>,
): boolean {
  const context = getState('room.context');
  const handler = commandHandler;
  if (context.kind !== 'pro' || !context.roomId) return false;
  // The UI normally hides room-wide playback controls from an ordinary PRO
  // listener, but every call path still crosses this authority seam.  Consume
  // a stale keyboard/media-session/programmatic action here instead of
  // creating a pending spinner and relying on the Worker to reject it later.
  // An `ended`/`unavailable` observation can still mutate the canonical queue,
  // so it follows the same capability boundary as an explicit user control.
  // The Worker independently enforces this boundary as the security backstop.
  // Only a file that this device cannot open is told by everyone: the room
  // passes it over once nobody there can open it.
  if (
    !context.capabilities.includes('playback.control') &&
    !(intent.kind === 'unavailable' && intent.mediaKind === 'file')
  ) {
    // A local renderer reaching its end is expected for ordinary listeners.
    // The server owns automatic queue progression; this isn't a denied user action.
    if (intent.kind === 'ended' || intent.kind === 'advance-sub-video') return true;
    log.warn('[PRO Playback] Ignored action without delegated playback authority');
    return true;
  }
  if (!handler) {
    log.warn('[PRO Playback] Ignored action while the server command channel is not ready');
    return true;
  }

  // Commands run in order, so these wait behind the selection: Next and
  // Previous step on from its track, Pause and Stop keep it from starting.
  if (
    isProPlaybackTrackSelectionPending() &&
    intent.kind !== 'select' &&
    intent.kind !== 'next' &&
    intent.kind !== 'previous' &&
    intent.kind !== 'pause' &&
    intent.kind !== 'stop'
  ) {
    log.debug('[PRO Playback] Ignored control while a track selection is awaiting admission');
    return true;
  }

  // A person asked for playback again, so a track that still cannot be loaded
  // here is told again.
  if (
    intent.kind !== 'ended' &&
    intent.kind !== 'unavailable' &&
    intent.kind !== 'advance-sub-video'
  ) {
    forgetTrackLoadFailureNotice();
  }

  const uiControl =
    uiProjection && (intent.kind === 'play' || intent.kind === 'pause' || intent.kind === 'seek')
      ? beginUiControl(intent as RoutedUiIntent, uiProjection)
      : null;
  // A selection the app makes itself keeps the row on screen, so a person's
  // Pause still counts while it is on its way.
  const selectionCommand =
    intent.kind === 'select' && intent.basePlaybackRevision === undefined
      ? ++selectionCommandSequence
      : null;
  if (selectionCommand !== null) pendingSelectionCommands.add(selectionCommand);

  const command = {
    ...intent,
    roomId: context.roomId,
    roomEpoch: context.epoch,
    ...(uiControl ? { clientUiControlToken: uiControl.token } : {}),
    ...(intent.kind === 'ended' ||
    intent.kind === 'unavailable' ||
    intent.kind === 'advance-sub-video'
      ? { observedPlaybackRevision: highestCommittedPlaybackRevision }
      : {}),
  } as ProPlaybackUserIntent;
  try {
    void Promise.resolve(handler(command))
      .catch((error) => {
        log.warn('[PRO Playback] Server command rejected', error);
        if (uiControl) settleProPlaybackUiControl(uiControl.token, 'failed');
      })
      .finally(() => {
        if (selectionCommand !== null) pendingSelectionCommands.delete(selectionCommand);
      });
  } catch (error) {
    if (selectionCommand !== null) pendingSelectionCommands.delete(selectionCommand);
    log.warn('[PRO Playback] Server command handler threw', error);
    if (uiControl) settleProPlaybackUiControl(uiControl.token, 'failed');
  }
  return true;
}

const authorityBrand: unique symbol = Symbol('musixquare.pro-playback-authority');

export interface ProPlaybackAuthorityStamp {
  roomId: string;
  roomEpoch: number;
  /** Revision the server compared atomically before accepting this command. */
  basePlaybackRevision: number;
  /** Null only for a direct (non-PREPARE) commit. */
  transitionId: string | null;
}

/** Opaque proof that a call originates from a validated server frame. */
export interface ProPlaybackAuthorityToken extends Readonly<ProPlaybackAuthorityStamp> {
  readonly [authorityBrand]: true;
}

function requireSafeCounter(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${name} must be a non-negative safe integer`);
  }
}

export function createProPlaybackAuthorityToken(
  stamp: ProPlaybackAuthorityStamp,
): ProPlaybackAuthorityToken {
  const roomId = stamp.roomId.trim();
  const transitionId = stamp.transitionId === null ? null : stamp.transitionId.trim();
  if (!roomId || transitionId === '') throw new TypeError('roomId is required');
  requireSafeCounter(stamp.roomEpoch, 'roomEpoch');
  requireSafeCounter(stamp.basePlaybackRevision, 'basePlaybackRevision');
  return Object.freeze({
    roomId,
    roomEpoch: stamp.roomEpoch,
    basePlaybackRevision: stamp.basePlaybackRevision,
    transitionId,
    [authorityBrand]: true as const,
  });
}

export function isProPlaybackAuthorityToken(value: unknown): value is ProPlaybackAuthorityToken {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Partial<ProPlaybackAuthorityToken>)[authorityBrand] === true
  );
}

/** Stable participant-local key for one exact server authority frame. */
export function getProPlaybackAuthorityKey(authority: ProPlaybackAuthorityToken): string {
  if (!isProPlaybackAuthorityToken(authority)) {
    throw new TypeError('A server authority token is required');
  }
  return JSON.stringify([
    authority.roomId,
    authority.roomEpoch,
    authority.basePlaybackRevision,
    authority.transitionId,
  ]);
}

/** A start of playing media whose position a new command can still replace. */
export interface ProPlaybackRoomStart {
  /** From the top of its media ('fresh'), or at a position such as a seek or resume. */
  kind: 'fresh' | 'continue';
  /** The room's committed revision that such a command has to build on. */
  basePlaybackRevision: number;
}

export interface ProPlaybackPrepareRequest {
  authority: ProPlaybackAuthorityToken;
  queueItemId: QueueItemId;
  positionSeconds: number;
  /** Canonical target phase carried by the server PREPARE/snapshot. */
  state?: Exclude<ProPlaybackCanonicalState, 'idle'>;
  /**
   * Receipt-relative preparation budget already projected from the server
   * clock by the PRO runtime; only a server PREPARE carries it. No endpoint
   * times itself by the value: the YouTube endpoint reads only whether it is
   * present, and then prepares within the barriered 2.3 s
   * (PRO_YOUTUBE_BARRIERED_PREPARE_TIMEOUT_MS) counted from its own prepare
   * call, and the file endpoint does not read it.
   */
  prepareBudgetMs?: number;
  /** Only on a server PREPARE of playing media and on its missedReady catch-up. */
  roomStart?: ProPlaybackRoomStart | undefined;
  /**
   * True only for the COMMIT catch-up that follows this device's own failed
   * preparation of the same server transition (its READY was missed), whether
   * that COMMIT came as a frame or as a snapshot that lands the checkpoint
   * this device prepared (restorePlaybackCheckpoint commits it as that
   * transition). The YouTube endpoint may then keep that preparation's load of
   * the occurrence while it is still loading, instead of loading the
   * occurrence again. A server PREPARE, a restore of a checkpoint this device
   * did not prepare (and that restore's catch-up) and a participant-local
   * rejoin never set it.
   */
  missedReady?: boolean;
  /**
   * With missedReady: the Date.now() instant that catch-up plans to start. A
   * kept load that has still not finished its handshake then is loaded again,
   * as a catch-up without missedReady loads it.
   */
  missedReadyJoinAtMs?: number;
  youtubeSubIndex?: number | null;
  youtubeVideoId?: string | null;
  /** Participant-local fence injected by the authority layer for async media waits. */
  isCurrent?: () => boolean;
}

/**
 * Participant-side scheduling policy for one canonical PRO playback commit.
 *
 * Every playing path compensates fixed platform audio-output delay.
 * `zero-start` additionally permits learned startup lead; ordinary controls
 * follow the running server timeline without that startup-only correction.
 * The PRO Worker names the kind as `timingMode` on each PREPARE and
 * transition COMMIT since PRO snapshot schemaVersion 2 (see api.ts). The
 * union is the one the Worker uses, from their shared timing home.
 */
export type ProPlaybackTimingMode = ProRoomPlaybackTimingMode;

export type ProPlaybackPrepareFailureReason =
  | 'inactive-room'
  | 'stale-authority'
  | 'missing-endpoint'
  | 'missing-track'
  | 'identity-mismatch'
  | 'media-unavailable'
  | 'decode-failed'
  | 'device-unavailable'
  | 'player-unavailable'
  | 'audio-locked'
  | 'timeout'
  | 'superseded'
  | 'unknown';

export type ProPlaybackPrepareResult =
  | {
      status: 'ready';
      authority: ProPlaybackAuthorityToken;
      queueItemId: QueueItemId;
      mediaKind: ProPlaybackMediaKind;
      durationSeconds: number | null;
      youtubeSubIndex: number | null;
      youtubeVideoId: string | null;
    }
  | {
      status: 'failed' | 'superseded';
      authority: ProPlaybackAuthorityToken;
      queueItemId: QueueItemId;
      reason: ProPlaybackPrepareFailureReason;
    };

export interface ProPlaybackCommitRequest {
  authority: ProPlaybackAuthorityToken;
  /** Canonical revision carried by the COMMIT playback snapshot. */
  committedPlaybackRevision: number;
  queueItemId: QueueItemId | null;
  state: ProPlaybackCanonicalState;
  positionSeconds: number;
  /** Delay from receipt to the locally compensated execution instant. */
  scheduleDelayMs: number;
  timingMode: ProPlaybackTimingMode;
  youtubeSubIndex?: number | null;
  youtubeVideoId?: string | null;
  /**
   * The media here went on while the device entered the same room again, or
   * while the room only gave this checkpoint a new number. Media that already
   * runs at this position stays untouched. A file that does not starts again
   * there, and a video is prepared like any late join.
   */
  keepsResidentMedia?: boolean;
  /** Participant-local fence for a newer canonical COMMIT or room teardown. */
  isCurrent?: () => boolean;
}

export interface ProPlaybackCommitResult {
  status: 'applied' | 'failed' | 'superseded';
  authority: ProPlaybackAuthorityToken;
  reason?: ProPlaybackPrepareFailureReason;
}

/** One playable media of the queue; the video fields are null for a file. */
interface ProPlaybackMedia {
  queueItemId: QueueItemId | null;
  youtubeVideoId: string | null;
  youtubeSubIndex: number | null;
}

interface ProPlaybackRunningPosition {
  positionSeconds: number;
  /** 0 when unknown. */
  durationSeconds: number;
}

export interface ProPlaybackMediaEndpoint {
  prepare(request: Readonly<ProPlaybackPrepareRequest>): Promise<ProPlaybackPrepareResult>;
  commit(request: Readonly<ProPlaybackCommitRequest>): Promise<ProPlaybackCommitResult>;
  /** Read-only check for an already-applied renderer surviving a cancelled PREPARE. */
  isCheckpointReady?(request: Readonly<ProPlaybackCommitRequest>): boolean;
  /**
   * Where this media runs on this device now, or null when it does not run
   * freely here: another item, a pause on this device, a start still being
   * made, a video that buffers or audio output that does not run.
   */
  readRunningPosition?(media: Readonly<ProPlaybackMedia>): ProPlaybackRunningPosition | null;
  /** Abort participant-local work for one server-cancelled transition. */
  cancel?(authority: ProPlaybackAuthorityToken): void;
  /**
   * Silence an older renderer after a newer canonical COMMIT is known but its
   * media could not be applied locally. Implementations must retire only the
   * exact stale renderer and must not clear a successor preparation.
   */
  invalidateCommitted?(request: Readonly<ProPlaybackCommitRequest>): Promise<void> | void;
  /** Synchronously revoke the endpoint's room-scoped renderer ownership. */
  reset?(): void;
}

let mediaEndpoint: ProPlaybackMediaEndpoint | null = null;
let prepareGeneration = 0;
let activePreparation: {
  generation: number;
  authority: ProPlaybackAuthorityToken;
  promise: Promise<ProPlaybackPrepareResult>;
  cancelWait: () => void;
  /**
   * A participant-local re-apply of the checkpoint this device already
   * applied, never a server PREPARE or a COMMIT's catch-up: the rendezvous
   * prepareCurrentProPlaybackRendezvousAuthority arms, or the recovery of that
   * checkpoint after a newer PREPARE was cancelled.
   */
  participantLocal: boolean;
} | null = null;
let highestSeen: ProPlaybackAuthorityToken | null = null;
let cancelledPreparation: ProPlaybackAuthorityToken | null = null;
let latestApplied: ProPlaybackAuthorityToken | null = null;
let highestCommittedPlaybackRevision = 0;

function cancelPreparationIfStillOwned(
  pending: NonNullable<typeof activePreparation>,
  endpoint: ProPlaybackMediaEndpoint,
): void {
  if (
    activePreparation !== pending ||
    activePreparation.generation !== pending.generation ||
    prepareGeneration !== pending.generation
  ) {
    return;
  }
  prepareGeneration += 1;
  activePreparation = null;
  pending.cancelWait();
  endpoint.cancel?.(pending.authority);
}

export function registerProPlaybackMediaEndpoint(
  endpoint: ProPlaybackMediaEndpoint | null,
): () => void {
  mediaEndpoint = endpoint;
  return () => {
    if (mediaEndpoint === endpoint) mediaEndpoint = null;
  };
}

function sameAuthority(left: ProPlaybackAuthorityToken, right: ProPlaybackAuthorityToken): boolean {
  return (
    left.roomId === right.roomId &&
    left.roomEpoch === right.roomEpoch &&
    left.basePlaybackRevision === right.basePlaybackRevision &&
    left.transitionId === right.transitionId
  );
}

function compareAuthority(
  left: ProPlaybackAuthorityToken,
  right: ProPlaybackAuthorityToken,
): number {
  if (left.roomId !== right.roomId) return 1;
  if (left.roomEpoch !== right.roomEpoch) return left.roomEpoch - right.roomEpoch;
  return left.basePlaybackRevision - right.basePlaybackRevision;
}

function isOlderAuthority(
  authority: ProPlaybackAuthorityToken,
  reference: ProPlaybackAuthorityToken | null,
): boolean {
  return !!reference && compareAuthority(authority, reference) < 0;
}

function activeAuthorityRoomMatches(authority: ProPlaybackAuthorityToken): boolean {
  const context = getState('room.context');
  return (
    context.kind === 'pro' &&
    context.roomId === authority.roomId &&
    context.epoch === authority.roomEpoch
  );
}

function failedPrepare(
  request: Readonly<ProPlaybackPrepareRequest>,
  reason: ProPlaybackPrepareFailureReason,
  status: 'failed' | 'superseded' = 'failed',
): ProPlaybackPrepareResult {
  return { status, authority: request.authority, queueItemId: request.queueItemId, reason };
}

function createPreparation(
  generation: number,
  request: Readonly<ProPlaybackPrepareRequest>,
  endpoint: ProPlaybackMediaEndpoint,
  participantLocal = false,
): NonNullable<typeof activePreparation> {
  const work = endpoint.prepare(request);
  let cancelWait!: () => void;
  const promise = new Promise<ProPlaybackPrepareResult>((resolve, reject) => {
    cancelWait = () => resolve(failedPrepare(request, 'superseded', 'superseded'));
    // Native decoding cannot be aborted. Retire its observation immediately so
    // a newer COMMIT can proceed, but observe the original work to completion:
    // its endpoint still owns cleanup and memory reservations until then.
    void work.then(resolve, reject);
  });
  return { generation, authority: request.authority, promise, cancelWait, participantLocal };
}

export async function prepareProPlaybackAuthority(
  request: Readonly<ProPlaybackPrepareRequest>,
): Promise<ProPlaybackPrepareResult> {
  if (!isProPlaybackAuthorityToken(request.authority)) {
    throw new TypeError('A server authority token is required');
  }
  if (request.isCurrent?.() === false) {
    return failedPrepare(request, 'superseded', 'superseded');
  }
  if (request.authority.transitionId === null) {
    return failedPrepare(request, 'stale-authority');
  }
  if (!activeAuthorityRoomMatches(request.authority)) {
    return failedPrepare(request, 'inactive-room');
  }
  if (request.authority.basePlaybackRevision < highestCommittedPlaybackRevision) {
    return failedPrepare(request, 'stale-authority', 'superseded');
  }
  if (isOlderAuthority(request.authority, highestSeen)) {
    return failedPrepare(request, 'stale-authority', 'superseded');
  }
  const endpoint = mediaEndpoint;
  if (!endpoint) return failedPrepare(request, 'missing-endpoint');

  if (activePreparation && sameAuthority(activePreparation.authority, request.authority)) {
    const result = await activePreparation.promise;
    return request.isCurrent?.() === false
      ? failedPrepare(request, 'superseded', 'superseded')
      : result;
  }

  if (activePreparation) cancelPreparationIfStillOwned(activePreparation, endpoint);

  // Accepted server work supersedes a local correction even for the same
  // video. Retire its timers before any canonical iframe command; retain the
  // participant's requested offset for the authoritative endpoint to apply.
  resetStandardHostManualOffsetTransaction();

  const generation = ++prepareGeneration;
  cancelledPreparation = null;
  const upstreamIsCurrent = request.isCurrent;
  const endpointRequest: Readonly<ProPlaybackPrepareRequest> = {
    ...request,
    isCurrent: () =>
      generation === prepareGeneration &&
      activeAuthorityRoomMatches(request.authority) &&
      !isOlderAuthority(request.authority, highestSeen) &&
      upstreamIsCurrent?.() !== false,
  };
  const pending = createPreparation(generation, endpointRequest, endpoint);
  activePreparation = pending;
  highestSeen = request.authority;
  const result = await pending.promise;
  if (
    generation !== prepareGeneration ||
    !activePreparation ||
    activePreparation.generation !== generation ||
    !sameAuthority(activePreparation.authority, request.authority) ||
    upstreamIsCurrent?.() === false
  ) {
    return failedPrepare(request, 'superseded', 'superseded');
  }
  if (isOlderAuthority(request.authority, highestSeen)) {
    return failedPrepare(request, 'stale-authority', 'superseded');
  }
  return result;
}

/**
 * Arm the media endpoint for a participant-local rendezvous of the exact
 * already-committed revision. Unlike prepareProPlaybackAuthority(), this does
 * not claim that a newer server revision is being prepared.
 */
export async function prepareCurrentProPlaybackRendezvousAuthority(
  request: Readonly<ProPlaybackPrepareRequest>,
): Promise<ProPlaybackPrepareResult> {
  if (!isProPlaybackAuthorityToken(request.authority)) {
    throw new TypeError('A server authority token is required');
  }
  if (request.isCurrent?.() === false) {
    return failedPrepare(request, 'superseded', 'superseded');
  }
  if (
    request.authority.transitionId === null ||
    request.authority.basePlaybackRevision + 1 !== highestCommittedPlaybackRevision
  ) {
    return failedPrepare(request, 'stale-authority', 'superseded');
  }
  if (!activeAuthorityRoomMatches(request.authority)) {
    return failedPrepare(request, 'inactive-room');
  }
  const endpoint = mediaEndpoint;
  if (!endpoint) return failedPrepare(request, 'missing-endpoint');

  if (activePreparation) {
    if (sameAuthority(activePreparation.authority, request.authority)) {
      return activePreparation.promise;
    }
    // A participant-local sync never preempts canonical server work. A
    // cancelled PREPARE may remain in highestSeen as historical fencing, but
    // an actually active PREPARE still owns the endpoint until it settles.
    return failedPrepare(request, 'stale-authority', 'superseded');
  }

  const generation = ++prepareGeneration;
  const endpointRequest: Readonly<ProPlaybackPrepareRequest> = {
    ...request,
    isCurrent: () =>
      generation === prepareGeneration &&
      activeAuthorityRoomMatches(request.authority) &&
      request.authority.basePlaybackRevision + 1 === highestCommittedPlaybackRevision &&
      request.isCurrent?.() !== false,
  };
  resetStandardHostManualOffsetTransaction();
  const pending = createPreparation(generation, endpointRequest, endpoint, true);
  activePreparation = pending;
  const result = await pending.promise;
  if (
    generation !== prepareGeneration ||
    !activePreparation ||
    activePreparation.generation !== generation ||
    !sameAuthority(activePreparation.authority, request.authority)
  ) {
    return failedPrepare(request, 'superseded', 'superseded');
  }
  if (
    request.authority.basePlaybackRevision + 1 !== highestCommittedPlaybackRevision ||
    request.isCurrent?.() === false
  ) {
    return failedPrepare(request, 'stale-authority', 'superseded');
  }
  return result;
}

/**
 * Cancel the active participant preparation without disturbing an already
 * applied revision. Server CANCEL frames pass their exact token; teardown may
 * omit it to release whichever preparation the departing room owns.
 */
export function cancelProPlaybackPreparation(authority?: ProPlaybackAuthorityToken): boolean {
  const pending = activePreparation;
  if (!pending) return false;
  if (
    authority &&
    (!isProPlaybackAuthorityToken(authority) ||
      !activeAuthorityRoomMatches(authority) ||
      !sameAuthority(pending.authority, authority))
  ) {
    return false;
  }

  prepareGeneration += 1;
  activePreparation = null;
  if (highestSeen && sameAuthority(pending.authority, highestSeen)) {
    cancelledPreparation = pending.authority;
  }
  pending.cancelWait();
  mediaEndpoint?.cancel?.(pending.authority);
  return true;
}

/**
 * Cancel the participant-local re-apply preparation in flight: the rendezvous
 * of the committed revision that prepareCurrentProPlaybackRendezvousAuthority
 * armed, whether it is still preparing or waiting for its release, or the
 * recovery of the applied checkpoint after a newer PREPARE was cancelled,
 * which stays owed. A server PREPARE and a COMMIT's catch-up stay. RO-21 calls
 * it when this device presses its own system-audio share
 * (src/pro-room/runtime.ts), so the endpoint cancel's new load epoch comes
 * before the start reads the epoch.
 */
export function cancelParticipantLocalProPlaybackPreparation(): boolean {
  const pending = activePreparation;
  return pending?.participantLocal === true && cancelProPlaybackPreparation(pending.authority);
}

/** Whether this device is re-applying the checkpoint it already applied. */
export function isReapplyingProPlaybackCheckpoint(): boolean {
  return activePreparation?.participantLocal === true;
}

/** Release obsolete preparation waits before an admitted COMMIT joins the serial queue. */
export function cancelSupersededProPlaybackPreparation(
  authority: ProPlaybackAuthorityToken,
): boolean {
  const pending = activePreparation;
  if (
    !pending ||
    !isProPlaybackAuthorityToken(authority) ||
    !activeAuthorityRoomMatches(authority) ||
    compareAuthority(pending.authority, authority) > 0 ||
    sameAuthority(pending.authority, authority)
  ) {
    return false;
  }
  return cancelProPlaybackPreparation(pending.authority);
}

/** Whether one cancelled PREPARE still permits recovery of its exact canonical base. */
export function hasCancelledProPlaybackCheckpointRecovery(
  roomId: string,
  roomEpoch: number,
  playbackRevision: number,
): boolean {
  return !!(
    cancelledPreparation &&
    highestSeen &&
    sameAuthority(cancelledPreparation, highestSeen) &&
    cancelledPreparation.roomId === roomId &&
    cancelledPreparation.roomEpoch === roomEpoch &&
    cancelledPreparation.basePlaybackRevision === playbackRevision &&
    playbackRevision >= highestCommittedPlaybackRevision
  );
}

/**
 * RO-21 (2026-11-18): a system-audio share replaced this participant's
 * playback of the committed checkpoint at `authority`'s revision, after its
 * capture or reception stopped every medium here. Record, without the
 * endpoint, what that checkpoint's catch-up COMMIT (or the recovery of it
 * after a cancelled newer PREPARE) would have recorded before the share's
 * stop: the revision counts as committed here, and its owed recovery is spent.
 * The share's end then re-arms a video from it, and a file stays stopped.
 * Refused while a preparation owns the endpoint, for an older revision, once a
 * newer authority was seen (except the cancelled PREPARE at this revision's
 * base, which owes its recovery), or for an applied revision with nothing owed.
 */
export function recordProPlaybackCheckpointReplacedByShare(
  authority: ProPlaybackAuthorityToken,
): boolean {
  if (
    !isProPlaybackAuthorityToken(authority) ||
    authority.transitionId === null ||
    !activeAuthorityRoomMatches(authority) ||
    activePreparation
  ) {
    return false;
  }
  const revision = authority.basePlaybackRevision + 1;
  if (revision === highestCommittedPlaybackRevision) {
    if (
      !hasCancelledProPlaybackCheckpointRecovery(authority.roomId, authority.roomEpoch, revision)
    ) {
      return false;
    }
    cancelledPreparation = null;
    return true;
  }
  if (
    revision > highestCommittedPlaybackRevision &&
    hasCancelledProPlaybackCheckpointRecovery(authority.roomId, authority.roomEpoch, revision)
  ) {
    // A missed revision, whose catch-up goes through the recovery that the
    // cancelled newer PREPARE at its base owes: as that recovery's apply,
    // highestSeen stays that PREPARE.
    cancelledPreparation = null;
    latestApplied = authority;
    highestCommittedPlaybackRevision = revision;
    return true;
  }
  if (revision < highestCommittedPlaybackRevision || isOlderAuthority(authority, highestSeen)) {
    return false;
  }
  highestSeen = authority;
  cancelledPreparation = null;
  latestApplied = authority;
  highestCommittedPlaybackRevision = revision;
  return true;
}

/**
 * Recover the exact committed base of a cancelled newer PREPARE. The controller
 * must continuously verify the current canonical checkpoint through isCurrent.
 * Historical highestSeen remains intact, so ordinary old frames stay rejected.
 * `participantLocal` marks the recovery of the checkpoint this device already
 * applied (not a COMMIT's catch-up), which the press of this device's own
 * share may cancel (cancelParticipantLocalProPlaybackPreparation).
 */
export async function recoverCancelledProPlaybackCheckpoint(
  request: Readonly<ProPlaybackCommitRequest>,
  refreshTiming: () => Pick<ProPlaybackCommitRequest, 'positionSeconds' | 'scheduleDelayMs'>,
  onPrepared?: (result: Extract<ProPlaybackPrepareResult, { status: 'ready' }>) => void,
  participantLocal = false,
): Promise<ProPlaybackCommitResult> {
  if (!isProPlaybackAuthorityToken(request.authority)) {
    throw new TypeError('A server authority token is required');
  }
  requireSafeCounter(request.committedPlaybackRevision, 'committedPlaybackRevision');
  const rejected = (): ProPlaybackCommitResult => ({
    status: 'superseded',
    authority: request.authority,
    reason: 'stale-authority',
  });
  if (
    request.authority.transitionId === null ||
    request.committedPlaybackRevision !== request.authority.basePlaybackRevision + 1 ||
    request.state === 'idle' ||
    !request.queueItemId ||
    !activeAuthorityRoomMatches(request.authority) ||
    request.isCurrent?.() !== true
  )
    return rejected();
  const recoverable = hasCancelledProPlaybackCheckpointRecovery(
    request.authority.roomId,
    request.authority.roomEpoch,
    request.committedPlaybackRevision,
  );
  if (
    !recoverable &&
    !activePreparation &&
    latestApplied &&
    sameAuthority(request.authority, latestApplied)
  ) {
    return { status: 'applied', authority: request.authority };
  }
  const cancelled = cancelledPreparation;
  const endpoint = mediaEndpoint;
  if (!endpoint || activePreparation || !cancelled || !recoverable) return rejected();

  if (
    request.committedPlaybackRevision === highestCommittedPlaybackRevision &&
    endpoint.isCheckpointReady?.(request) === true
  ) {
    // A failed successor can leave the original renderer entirely untouched.
    // Consume this cancellation without seeking, pausing or re-decoding it.
    cancelledPreparation = null;
    latestApplied = request.authority;
    return { status: 'applied', authority: request.authority };
  }

  const generation = ++prepareGeneration;
  const isCurrent = () =>
    generation === prepareGeneration &&
    cancelledPreparation === cancelled &&
    activeAuthorityRoomMatches(request.authority) &&
    request.isCurrent?.() === true;
  resetStandardHostManualOffsetTransaction();
  const pending = createPreparation(
    generation,
    {
      authority: request.authority,
      queueItemId: request.queueItemId,
      positionSeconds: request.positionSeconds,
      state: request.state,
      youtubeSubIndex: request.youtubeSubIndex,
      youtubeVideoId: request.youtubeVideoId,
      isCurrent,
    },
    endpoint,
    participantLocal,
  );
  activePreparation = pending;
  try {
    const prepared = await pending.promise;
    if (!isCurrent() || activePreparation !== pending) return rejected();
    if (prepared.status !== 'ready') {
      if (prepared.reason === 'device-unavailable') cancelledPreparation = null;
      return {
        status: prepared.status === 'superseded' ? 'superseded' : 'failed',
        authority: request.authority,
        reason: prepared.reason,
      };
    }
    const { positionSeconds, scheduleDelayMs } = refreshTiming();
    const result = await endpoint.commit({
      ...request,
      positionSeconds,
      scheduleDelayMs,
      isCurrent,
    });
    if (!isCurrent() || activePreparation !== pending) return rejected();
    if (result.status === 'applied') {
      // Observe only the successful current recovery, never a cancelled
      // predecessor. Optional metadata reporting cannot fail media playback.
      try {
        onPrepared?.(prepared);
      } catch {
        // Recovery already succeeded; metadata remains best-effort.
      }
      latestApplied = request.authority;
      highestCommittedPlaybackRevision = request.committedPlaybackRevision;
      activePreparation = null;
      cancelledPreparation = null;
    }
    return result;
  } finally {
    cancelPreparationIfStillOwned(pending, endpoint);
  }
}

export async function commitProPlaybackAuthority(
  request: Readonly<ProPlaybackCommitRequest>,
): Promise<ProPlaybackCommitResult> {
  if (!isProPlaybackAuthorityToken(request.authority)) {
    throw new TypeError('A server authority token is required');
  }
  requireSafeCounter(request.committedPlaybackRevision, 'committedPlaybackRevision');
  if (request.committedPlaybackRevision !== request.authority.basePlaybackRevision + 1) {
    return { status: 'failed', authority: request.authority, reason: 'stale-authority' };
  }
  if (!activeAuthorityRoomMatches(request.authority)) {
    return { status: 'failed', authority: request.authority, reason: 'inactive-room' };
  }
  if (latestApplied && sameAuthority(request.authority, latestApplied)) {
    return { status: 'applied', authority: request.authority };
  }
  if (request.committedPlaybackRevision <= highestCommittedPlaybackRevision) {
    return { status: 'superseded', authority: request.authority, reason: 'stale-authority' };
  }
  if (isOlderAuthority(request.authority, highestSeen)) {
    return { status: 'superseded', authority: request.authority, reason: 'stale-authority' };
  }
  const endpoint = mediaEndpoint;
  if (!endpoint) {
    return { status: 'failed', authority: request.authority, reason: 'missing-endpoint' };
  }
  if (request.isCurrent?.() === false) {
    return { status: 'superseded', authority: request.authority, reason: 'superseded' };
  }

  const pending = activePreparation;
  if (request.authority.transitionId !== null) {
    if (!pending || !sameAuthority(pending.authority, request.authority)) {
      return { status: 'superseded', authority: request.authority, reason: 'stale-authority' };
    }
    const prepared = await pending.promise;
    if (request.isCurrent?.() === false) {
      cancelPreparationIfStillOwned(pending, endpoint);
      return { status: 'superseded', authority: request.authority, reason: 'superseded' };
    }
    if (prepared.status !== 'ready') {
      cancelPreparationIfStillOwned(pending, endpoint);
      return {
        status: prepared.status === 'superseded' ? 'superseded' : 'failed',
        authority: request.authority,
        reason: prepared.reason,
      };
    }
    if (
      pending.generation !== prepareGeneration ||
      !activePreparation ||
      activePreparation.generation !== pending.generation ||
      !sameAuthority(activePreparation.authority, request.authority)
    ) {
      return { status: 'superseded', authority: request.authority, reason: 'superseded' };
    }
  } else if (pending && compareAuthority(pending.authority, request.authority) <= 0) {
    // A direct commit (pause/seek/etc.) is itself canonical and supersedes any
    // uncommitted media preparation at the same or an older base revision.
    prepareGeneration += 1;
    activePreparation = null;
    pending.cancelWait();
    endpoint.cancel?.(pending.authority);
  }

  highestSeen = request.authority;
  cancelledPreparation = null;
  let result: ProPlaybackCommitResult;
  resetStandardHostManualOffsetTransaction();
  try {
    result = await endpoint.commit(request);
  } catch (error) {
    if (pending) cancelPreparationIfStillOwned(pending, endpoint);
    throw error;
  }
  if (request.isCurrent?.() === false) {
    if (pending) cancelPreparationIfStillOwned(pending, endpoint);
    return { status: 'superseded', authority: request.authority, reason: 'superseded' };
  }
  if (result.status === 'applied') {
    latestApplied = request.authority;
    highestCommittedPlaybackRevision = request.committedPlaybackRevision;
    if (activePreparation && sameAuthority(activePreparation.authority, request.authority)) {
      activePreparation = null;
    }
  } else if (pending) {
    cancelPreparationIfStillOwned(pending, endpoint);
  }
  return result;
}

/** The endpoint's running position of this media, see readRunningPosition. */
export function readProPlaybackRunningPosition(
  media: Readonly<ProPlaybackMedia>,
): ProPlaybackRunningPosition | null {
  return mediaEndpoint?.readRunningPosition?.(media) ?? null;
}

export async function invalidateCommittedProPlaybackMedia(
  request: Readonly<ProPlaybackCommitRequest>,
): Promise<void> {
  if (
    !isProPlaybackAuthorityToken(request.authority) ||
    !activeAuthorityRoomMatches(request.authority) ||
    request.isCurrent?.() === false
  ) {
    return;
  }
  await mediaEndpoint?.invalidateCommitted?.(request);
}

/**
 * Re-apply the exact currently committed checkpoint to one participant.
 *
 * Mobile browsers may suspend an iframe while the server timeline continues.
 * The canonical revision is therefore still current even though the local
 * media endpoint is stale.  This seam deliberately accepts only that exact
 * high-water revision and never advances any authority bookkeeping; it cannot
 * resurrect an older checkpoint or manufacture a new room command.
 */
export async function reconcileCurrentProPlaybackAuthority(
  request: Readonly<ProPlaybackCommitRequest>,
): Promise<ProPlaybackCommitResult> {
  if (!isProPlaybackAuthorityToken(request.authority)) {
    throw new TypeError('A server authority token is required');
  }
  requireSafeCounter(request.committedPlaybackRevision, 'committedPlaybackRevision');
  if (
    request.authority.transitionId !== null ||
    request.committedPlaybackRevision !== request.authority.basePlaybackRevision + 1 ||
    request.committedPlaybackRevision !== highestCommittedPlaybackRevision
  ) {
    return { status: 'superseded', authority: request.authority, reason: 'stale-authority' };
  }
  if (!activeAuthorityRoomMatches(request.authority)) {
    return { status: 'failed', authority: request.authority, reason: 'inactive-room' };
  }
  if (request.isCurrent?.() === false) {
    return { status: 'superseded', authority: request.authority, reason: 'superseded' };
  }
  // A server PREPARE/COMMIT owns the endpoint until it settles. Foreground
  // recovery must never cancel or overtake that newer canonical transition.
  if (activePreparation) {
    return { status: 'superseded', authority: request.authority, reason: 'superseded' };
  }
  const endpoint = mediaEndpoint;
  if (!endpoint) {
    return { status: 'failed', authority: request.authority, reason: 'missing-endpoint' };
  }

  resetStandardHostManualOffsetTransaction();
  const result = await endpoint.commit(request);
  if (request.isCurrent?.() === false) {
    return { status: 'superseded', authority: request.authority, reason: 'superseded' };
  }
  return result;
}

/**
 * Re-arm and release the exact currently committed checkpoint on one
 * participant without creating a new room command or advancing the canonical
 * revision. This is the participant-local counterpart of the server's
 * PREPARE/COMMIT rendezvous and is used by the PRO manual-sync button.
 *
 * The caller must first prepare this exact non-null authority through
 * prepareCurrentProPlaybackRendezvousAuthority(). A concurrent server
 * transition supersedes that preparation through the ordinary
 * generation/authority fences.
 */
export async function rendezvousCurrentProPlaybackAuthority(
  request: Readonly<ProPlaybackCommitRequest>,
): Promise<ProPlaybackCommitResult> {
  if (!isProPlaybackAuthorityToken(request.authority)) {
    throw new TypeError('A server authority token is required');
  }
  requireSafeCounter(request.committedPlaybackRevision, 'committedPlaybackRevision');
  if (
    request.authority.transitionId === null ||
    request.committedPlaybackRevision !== request.authority.basePlaybackRevision + 1 ||
    request.committedPlaybackRevision !== highestCommittedPlaybackRevision
  ) {
    return { status: 'superseded', authority: request.authority, reason: 'stale-authority' };
  }
  if (!activeAuthorityRoomMatches(request.authority)) {
    return { status: 'failed', authority: request.authority, reason: 'inactive-room' };
  }
  if (request.isCurrent?.() === false) {
    return { status: 'superseded', authority: request.authority, reason: 'superseded' };
  }

  const endpoint = mediaEndpoint;
  if (!endpoint) {
    return { status: 'failed', authority: request.authority, reason: 'missing-endpoint' };
  }
  const pending = activePreparation;
  if (!pending || !sameAuthority(pending.authority, request.authority)) {
    return { status: 'superseded', authority: request.authority, reason: 'stale-authority' };
  }
  const prepared = await pending.promise;
  if (request.isCurrent?.() === false) {
    cancelPreparationIfStillOwned(pending, endpoint);
    return { status: 'superseded', authority: request.authority, reason: 'superseded' };
  }
  if (prepared.status !== 'ready') {
    cancelPreparationIfStillOwned(pending, endpoint);
    return {
      status: prepared.status === 'superseded' ? 'superseded' : 'failed',
      authority: request.authority,
      reason: prepared.reason,
    };
  }
  if (
    pending.generation !== prepareGeneration ||
    !activePreparation ||
    activePreparation.generation !== pending.generation ||
    !sameAuthority(activePreparation.authority, request.authority)
  ) {
    return { status: 'superseded', authority: request.authority, reason: 'superseded' };
  }

  let result: ProPlaybackCommitResult;
  try {
    result = await endpoint.commit(request);
  } catch (error) {
    cancelPreparationIfStillOwned(pending, endpoint);
    throw error;
  }
  if (request.isCurrent?.() === false) {
    cancelPreparationIfStillOwned(pending, endpoint);
    return { status: 'superseded', authority: request.authority, reason: 'superseded' };
  }
  if (result.status === 'applied') {
    // This was a local re-application of an existing revision. Clear the arm,
    // but deliberately leave latestApplied/highestCommittedPlaybackRevision
    // owned by the real server COMMIT.
    if (activePreparation && sameAuthority(activePreparation.authority, request.authority)) {
      activePreparation = null;
    }
  } else {
    cancelPreparationIfStillOwned(pending, endpoint);
  }
  return result;
}

/** Reset revision and preparation ownership on PRO leave/rejoin. */
export function resetProPlaybackAuthorityHooks(): void {
  if (getState('room.context').kind === 'pro') resetStandardHostManualOffsetTransaction();
  const pending = activePreparation;
  prepareGeneration += 1;
  activePreparation = null;
  // Room teardown must release participant-local media work as well as the
  // authority bookkeeping. In particular, YouTube PREPARE owns hard-mute,
  // warm-up, seek, and scheduled-release timers that could otherwise outlive
  // the PRO room and mutate the iframe after the user has left.
  if (pending) {
    pending.cancelWait();
    mediaEndpoint?.cancel?.(pending.authority);
  }
  mediaEndpoint?.reset?.();
  highestSeen = null;
  cancelledPreparation = null;
  latestApplied = null;
  highestCommittedPlaybackRevision = 0;
  pendingSelectionCommands.clear();
  forgetTrackLoadFailureNotice();
  const pendingUiControl = activeUiControl;
  if (pendingUiControl) {
    activeUiControl = null;
    clearManagedTimer(UI_CONTROL_TIMEOUT_TIMER);
    emitUiControlSettlement(pendingUiControl, 'failed');
  }
}
