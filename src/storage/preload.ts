/**
 * MUSIXQUARE — Preload System
 *
 * Manages: Host-side preload scheduling, background transfer to peers,
 * Guest-side preload receive (start/chunk/end), preload-ack, play-preloaded.
 */

import { log } from '../core/log.ts';
import { SessionScope } from '../core/session-scope.ts';
import { bus } from '../core/events.ts';
import { t } from '../i18n/index.ts';
import { batchSetState, getState, setState } from '../core/state.ts';
import {
  MSG,
  CHUNK_SIZE,
  DELAY,
  GUEST_FILE_ROUTE_WAIT_TIMEOUT_MS,
  TRANSFER_STATE,
  PLAYBACK_STATE,
  PRELOAD_RECEIVE_DEADLINE_MS,
} from '../core/constants.ts';
import { nextSessionId, validateSessionId } from '../core/session.ts';
import { setManagedTimer, clearManagedTimer, delay } from '../core/timers.ts';
import {
  admitIncomingStoredFile,
  postCommand,
  readStoredFile,
  retainStoredFileAdmission,
} from './storage.ts';
import { registerHandlers, registerInboundRateLimitExemptionGuard } from '../network/protocol.ts';
import {
  beginFileRequest,
  completeFileRequest,
  sendFileRequest,
} from '../network/file-request-authority.ts';
import {
  safeSend,
  sendToHost,
  canSendFileTo,
  filterEligiblePeers,
  isRemoteGuest,
  waitForGuestConnectionType,
} from '../network/peer.ts';
import {
  isBulkWritable,
  isRecoverablyInterrupted,
  readTransportHealth,
} from '../network/transport-health.ts';
import {
  pumpChunksToPeers,
  isBulkTransferWritablePeer,
  isPeerConnectionCurrent,
} from './chunk-pump.ts';
import type { ConnectedPeer, DataConnection, PlaylistItem, QueueItemId } from '../types/index.ts';
import { showLoader, showToast } from '../ui/toast.ts';
import {
  cancelRemoteFilePreload,
  preloadRemoteFileIfNeeded,
  prepareRemoteShareWait,
  promoteRemotePreloadWait,
  shouldWaitForRemoteShare,
} from '../share/remote-share.ts';
import { transition } from '../player/lifecycle.ts';
import {
  currentAudioBufferPcmBytes,
  getTrackKeyFromItem,
  isTrackFailed,
  liveAudioBufferPcmBytes,
  setPendingRecoveryTarget,
} from '../player/_state.ts';
import { isSystemAudioOwner, setPlaybackTrackMeta } from '../player/ownership.ts';
import { resolveDecodeMemoryBudget } from '../player/decode-admission.ts';
import {
  freezeFileDeliveryMode,
  isGuestR2FileDelivery,
  isGuestDirectFileDelivery,
  recordGuestFileDelivery,
} from '../share/file-delivery-policy.ts';
import {
  cancelProRoomPlaylistFilePreload,
  hasProRoomPlaylistFilePreload,
  preloadProRoomPlaylistFile,
} from '../pro-room/media-hooks.ts';
import { isArrayBuffer } from './transfer-shared.ts';
import {
  cancelOutgoingFileTransferForPeer,
  completeHeldFileTransfer,
  hasPendingCurrentFileTransfer,
  isAwayDirectReceiver,
  isMainLanePreparingOrActive,
  resumeMissedFileTransfer,
} from './transfer-send.ts';
import { supersedeEarlierMainTransfers } from './transfer-receive.ts';
import {
  BULK_LOCAL_BUFFER_LIMIT_BYTES,
  BULK_UNICAST_STALL_TIMEOUT_MS,
  hasTransferCapacity,
  waitForTransferCapacity,
} from './transfer-backpressure.ts';
import {
  armPreloadAdmissionWatchdog,
  endPreloadReceiveLoader,
  PRELOAD_RECEIVE_LOADER_ID,
} from './preload-watchdog.ts';
import { getFileDisplayName } from '../player/track-display.ts';

/**
 * One-switch rollback for the persistent-room R2 prefetch policy. Keep this
 * independent from the standard-room remote-share switch so operations can
 * shed either workload without disabling LAN preload.
 */
const PRO_ROOM_FILE_PRELOAD_ENABLED = true;

function canShowBackgroundPreload(): boolean {
  const state = getState('transfer.state');
  return (
    getState('playback.lifecycle') !== PLAYBACK_STATE.AWAITING_PRELOAD &&
    (state === TRANSFER_STATE.READY || state === TRANSFER_STATE.IDLE || !state)
  );
}

function showPreloadProgress(pct: number, awaited: boolean): void {
  const id = awaited ? undefined : PRELOAD_RECEIVE_LOADER_ID;
  showLoader(true, t(awaited ? 'transfer.download_finishing' : 'transfer.preparing_next'), id, {
    transferPercent: pct,
  });
}

// ─── Reorder Buffer ──────────────────────────────────────────────────
// sessionId → Map(chunkIndex → Uint8Array), only for an admitted session.
const preloadReorderBuffer = new Map<number, Map<number, Uint8Array>>();
let latestPreloadSessionId = 0;
let lastPreloadUiSessionId = 0;
let lastPreloadUiPercent = -1;
let _activePlayPreloadedQueueItemId: string | undefined;

/**
 * A track selected with PLAY_PRELOADED before its PRELOAD_START arrived. The
 * host's preload lane waits behind a busy receiver's current file, so its START
 * can follow the selection. It then owns the track; asking for the file as well
 * would send the same bytes twice.
 */
interface MissingPreloadTarget {
  readonly hostConn: DataConnection;
  readonly queueItemId: string;
  readonly name: string;
  readonly receiveSessionId: number;
}
let _missingPreloadTarget: MissingPreloadTarget | null = null;

/** No other host, selection or main transfer took the track over since. */
function isMissingPreloadTargetCurrent(target: MissingPreloadTarget): boolean {
  return (
    _missingPreloadTarget === target &&
    getState('network.hostConn') === target.hostConn &&
    getState('playlist.currentQueueItemId') === target.queueItemId &&
    getState('transfer.localSessionId') === target.receiveSessionId &&
    getState('playback.lifecycle') === PLAYBACK_STATE.DOWNLOADING &&
    !isSystemAudioOwner()
  );
}

/** Per-transfer unicast preload abort controls (key: owning scope).
 *  Tracks scope + sid + conn so cancelPreloadTransfer can send a targeted
 *  PRELOAD_ABORT to the receiving peer before disposing the scope. */
interface UnicastEntry {
  scope: SessionScope;
  sourceId: number;
  sessionId: number;
  queueItemId: string;
  conn: DataConnection;
}
const _activePreloadUnicasts = new Map<SessionScope, UnicastEntry>();

interface PreloadPeerOwner {
  readonly conn: DataConnection;
  readonly sourceId: number;
  readonly queueItemId: string;
  readonly sessionId: number;
  readonly scope: SessionScope;
  readonly kind: 'broadcast' | 'unicast';
  status: 'active' | 'complete';
}

// Broadcast and late bootstrap share each exact lane per connection. Keep a
// completed owner until replacement/teardown so a delayed bootstrap cannot
// replay an entire preload whose complete stream was already sent to this peer.
// Missing-file requests still retry through the independent main recovery lane.
// A promoted current file may still be streaming when its successor starts:
// keep that lane beside the speculative next lane, pruning superseded tuples.
const _preloadPeerOwners = new Map<string, Set<PreloadPeerOwner>>();

/**
 * A preload lane paused by an ICE interruption on its exact connection.
 *
 * The receiver keeps its partial session instead of receiving PRELOAD_ABORT.
 * An abort sent into the outage is delivered only after recovery, on the
 * control route, while the resend travels on the bulk route: when the resend's
 * START wins, the receiver ignores it as a duplicate and the late abort then
 * discards the resent bytes. Recovery resumes the exact resident tuple, and
 * every path that abandons the tuple sends the deferred abort instead. When
 * the main file lane holds the same tuple after recovery, the preload yields
 * (C5-12, P4-D10 A): it skips or stops the resume and sends the abort, so the
 * guest receives one stream; no preload resend follows that abort.
 */
interface SuspendedPreloadLane {
  readonly conn: DataConnection;
  readonly sourceId: number;
  readonly queueItemId: string;
  readonly sessionId: number;
}
// Only the exact files.current and preload.ready residents may be retained:
// at most two tuples per peer, as for the active current/speculative owners.
const _suspendedPreloadLanes = new Set<SuspendedPreloadLane>();
// Completed fences must not retain encoded files after playback releases them.
const _preloadSourceIds = new WeakMap<Blob, number>();
let _nextPreloadSourceId = 0;

function preloadSourceId(blob: Blob): number {
  let id = _preloadSourceIds.get(blob);
  if (id === undefined) {
    id = ++_nextPreloadSourceId;
    _preloadSourceIds.set(blob, id);
  }
  return id;
}

function hasExactPreloadPeerOwner(
  conn: DataConnection,
  sourceBlob: File | Blob,
  queueItemId: string,
  sessionId: number,
): boolean {
  return [...(_preloadPeerOwners.get(conn.peer) ?? [])].some(
    (owner) =>
      owner.conn === conn &&
      owner.sourceId === preloadSourceId(sourceBlob) &&
      owner.queueItemId === queueItemId &&
      owner.sessionId === sessionId &&
      (owner.status === 'complete' || !owner.scope.aborted),
  );
}

function ownsPreloadPeer(owner: PreloadPeerOwner): boolean {
  return _preloadPeerOwners.get(owner.conn.peer)?.has(owner) ?? false;
}

function isCurrentPreloadTransfer(
  owner: Pick<PreloadPeerOwner, 'sourceId' | 'queueItemId' | 'sessionId'>,
): boolean {
  const current = getState('files.current');
  return (
    !!current &&
    getState('playlist.currentQueueItemId') === owner.queueItemId &&
    current.queueItemId === owner.queueItemId &&
    current.sessionId === owner.sessionId &&
    preloadSourceId(current.blob) === owner.sourceId
  );
}

/** Synchronous final check before enqueueing speculative bytes. */
function canPreloadSend(owner: PreloadPeerOwner): boolean {
  if (isCurrentPreloadTransfer(owner)) return true;
  const currentPreload = [...(_preloadPeerOwners.get(owner.conn.peer) ?? [])].some(
    (other) =>
      other !== owner &&
      other.conn === owner.conn &&
      other.status === 'active' &&
      !other.scope.aborted &&
      isCurrentPreloadTransfer(other),
  );
  const preparingCurrent = [..._activePreloadUnicasts.values()].some(
    (entry) =>
      entry.scope !== owner.scope &&
      entry.conn === owner.conn &&
      !entry.scope.aborted &&
      isCurrentPreloadTransfer(entry),
  );
  return !currentPreload && !preparingCurrent && !hasPendingCurrentFileTransfer(owner.conn);
}

/** Speculation yields to this receiver's current file, including a promoted preload. */
async function waitForPreloadTurn(
  owner: PreloadPeerOwner,
  canContinue: () => boolean,
): Promise<'ready' | 'stopped'> {
  while (
    canContinue() &&
    ownsPreloadPeer(owner) &&
    owner.conn.open &&
    isPeerConnectionCurrent(owner.conn.peer, owner.conn)
  ) {
    if (canPreloadSend(owner)) return 'ready';
    // Only a parked speculative lane polls. Writable chunk streaming wakes on
    // RTC capacity events, and a fast receiver never waits for another peer.
    await delay(DELAY.BACKPRESSURE);
  }
  return 'stopped';
}

function releasePreloadPeer(owner: PreloadPeerOwner): void {
  const owners = _preloadPeerOwners.get(owner.conn.peer);
  owners?.delete(owner);
  if (owners?.size === 0) _preloadPeerOwners.delete(owner.conn.peer);
}

function findResidentPreloadTransfer(
  owner: Pick<PreloadPeerOwner, 'sourceId' | 'queueItemId' | 'sessionId'>,
): { readonly blob: Blob } | null {
  return (
    [getState('files.current'), getState('preload.ready')].find(
      (resident) =>
        !!resident &&
        resident.queueItemId === owner.queueItemId &&
        resident.sessionId === owner.sessionId &&
        preloadSourceId(resident.blob) === owner.sourceId,
    ) ?? null
  );
}

function isResidentPreloadTransfer(
  owner: Pick<PreloadPeerOwner, 'sourceId' | 'queueItemId' | 'sessionId'>,
): boolean {
  return !!findResidentPreloadTransfer(owner);
}

function claimPreloadPeer(owner: PreloadPeerOwner): boolean {
  const owners = _preloadPeerOwners.get(owner.conn.peer) ?? new Set<PreloadPeerOwner>();
  for (const previous of owners) {
    const sameConnection = previous.conn === owner.conn;
    const sameTuple =
      previous.queueItemId === owner.queueItemId && previous.sessionId === owner.sessionId;
    if (
      sameConnection &&
      sameTuple &&
      previous.sourceId === owner.sourceId &&
      (previous.status === 'complete' || !previous.scope.aborted)
    )
      return false;
    if (sameConnection && !sameTuple && isResidentPreloadTransfer(previous)) continue;
    if (previous.kind === 'unicast' && previous.status === 'active') {
      previous.scope.dispose();
      _activePreloadUnicasts.delete(previous.scope);
    }
    owners.delete(previous);
  }
  owners.add(owner);
  _preloadPeerOwners.set(owner.conn.peer, owners);
  return true;
}

function releasePreloadPeerConnection(peerId: string): void {
  for (const [scope, entry] of _activePreloadUnicasts) {
    if (entry.conn.peer !== peerId) continue;
    scope.dispose();
    _activePreloadUnicasts.delete(scope);
  }
  _preloadPeerOwners.delete(peerId);
  for (const lane of _suspendedPreloadLanes) {
    if (lane.conn.peer === peerId) _suspendedPreloadLanes.delete(lane);
  }
}

/**
 * RO-18: a peer disconnect or replacement releases both bulk lanes of that
 * peer in one call, the main file lane first and then the preload lanes.
 * The preload lanes are released even if the main-lane release throws, as
 * when each lane had its own bus listener.
 */
function releaseBulkLanes(peerId: string): void {
  try {
    cancelOutgoingFileTransferForPeer(peerId);
  } finally {
    releasePreloadPeerConnection(peerId);
  }
}

/** The peer's current connection, recoverably interrupted (transport-health.ts). */
function isCurrentConnectionInterrupted(conn: DataConnection): boolean {
  return (
    isRecoverablyInterrupted(readTransportHealth(conn)) && isPeerConnectionCurrent(conn.peer, conn)
  );
}

/** Retain an exact resident tuple, independently of its finished sender scope. */
function suspendPreloadPeer(owner: PreloadPeerOwner): boolean {
  if (
    getState('room.context').kind === 'pro' ||
    owner.status !== 'active' ||
    !ownsPreloadPeer(owner) ||
    !isResidentPreloadTransfer(owner) ||
    owner.conn.reportsIceRecovery !== true ||
    !isCurrentConnectionInterrupted(owner.conn)
  )
    return false;
  releasePreloadPeer(owner);
  // Preserve both current and next; prune all other tuples before admission.
  // Their original scopes may already be gone, so this registry owns the abort.
  for (const lane of _suspendedPreloadLanes) {
    if (lane.conn.peer !== owner.conn.peer) continue;
    if (lane.conn === owner.conn && isResidentPreloadTransfer(lane)) {
      if (
        lane.sourceId === owner.sourceId &&
        lane.queueItemId === owner.queueItemId &&
        lane.sessionId === owner.sessionId
      )
        _suspendedPreloadLanes.delete(lane);
      continue;
    }
    abortSuspendedPreloadLane(lane);
  }
  _suspendedPreloadLanes.add({
    conn: owner.conn,
    sourceId: owner.sourceId,
    queueItemId: owner.queueItemId,
    sessionId: owner.sessionId,
  });
  log.info(`[Preload] Paused preload for ${owner.conn.peer} while its connection is interrupted`);
  return true;
}

type PreloadLaneTuple = Pick<SuspendedPreloadLane, 'conn' | 'queueItemId' | 'sessionId'>;

function sendDeferredPreloadAbort(lane: PreloadLaneTuple): void {
  if (!lane.conn.open || !isPeerConnectionCurrent(lane.conn.peer, lane.conn)) return;
  safeSend(lane.conn, {
    type: MSG.PRELOAD_ABORT,
    queueItemId: lane.queueItemId,
    sessionId: lane.sessionId,
  });
}

function abortSuspendedPreloadLane(lane: SuspendedPreloadLane): void {
  _suspendedPreloadLanes.delete(lane);
  sendDeferredPreloadAbort(lane);
}

/**
 * C5-12 (P4-D10 A): the main file lane carries this exact tuple. A guest
 * awaiting the preload takes that main FILE_START on any route:
 * it names the preload's own session, which the host admitted to it directly
 * on this connection (transfer-receive.ts shouldAcceptLocalDirectFileStart,
 * 9.0.14; the App build floor keeps older guests out, RO-18).
 */
function yieldPreloadToMainLane(lane: PreloadLaneTuple, afterRecovery = true): void {
  log.info(
    `[Preload] Yielding preload for ${lane.conn.peer} to its file transfer${afterRecovery ? ' after its connection recovered' : ''}`,
  );
  sendDeferredPreloadAbort(lane);
}

function resumeSuspendedPreloadLane(conn: DataConnection): void {
  // A selected-pair change can report recovery while the connection is still
  // interrupted. Keep waiting for the transition that makes it writable.
  if (isCurrentConnectionInterrupted(conn)) return;
  const lanes = [..._suspendedPreloadLanes]
    .filter((lane) => lane.conn === conn)
    .sort((a, b) => Number(isCurrentPreloadTransfer(b)) - Number(isCurrentPreloadTransfer(a)));
  for (const lane of lanes) {
    // Promotion keeps the same Blob/tuple. The existing unicast priority gate
    // lets it finish before the speculative next resident starts its bytes.
    const resident = findResidentPreloadTransfer(lane);
    if (!resident) {
      abortSuspendedPreloadLane(lane);
      continue;
    }
    _suspendedPreloadLanes.delete(lane);
    if (isMainLanePreparingOrActive(conn, lane.queueItemId, lane.sessionId)) {
      yieldPreloadToMainLane(lane);
      continue;
    }
    log.info(`[Preload] Resuming preload for ${conn.peer} after its connection recovered`);
    // Restart from chunk 0. The receiver releases a partial session it still
    // holds.
    void unicastPreload(conn, resident.blob, lane.queueItemId, lane.sessionId, true).catch(
      (error: unknown) => log.warn('[Preload] Resume after connection recovery failed', error),
    );
  }
}

type PreloadTuple = Pick<PreloadPeerOwner, 'sourceId' | 'queueItemId' | 'sessionId'>;

/**
 * The preloads whose room broadcast began while this direct receiver was away,
 * oldest first: the one selected since, then the next track's. They have no
 * route on the new link yet, so unlike a suspended lane they start after the
 * host's new classification.
 */
const _missedPreloads = new WeakMap<DataConnection, PreloadTuple[]>();

function rememberMissedPreload(conn: DataConnection, tuple: PreloadTuple): void {
  const earlier = (_missedPreloads.get(conn) ?? []).filter(isResidentPreloadTransfer);
  _missedPreloads.set(conn, [...earlier, tuple]);
}

async function startMissedPreloads(conn: DataConnection): Promise<void> {
  const missed = _missedPreloads.get(conn);
  if (!missed || !isBulkWritable(readTransportHealth(conn))) return;
  _missedPreloads.delete(conn);
  await Promise.all(
    missed.map(async (tuple) => {
      const resident = findResidentPreloadTransfer(tuple);
      if (resident) await unicastPreload(conn, resident.blob, tuple.queueItemId, tuple.sessionId);
    }),
  );
}

/** RO-18: the link of this connection is back, the current file's lane first. */
function resumeBulkLanes(conn: DataConnection): void {
  resumeMissedFileTransfer(conn, false).catch((error: unknown) =>
    log.warn('[Transfer] Resume after connection recovery failed', error),
  );
  resumeSuspendedPreloadLane(conn);
}

/** RO-18: streams that began without this receiver start once its route is known. */
function startMissedBulkLanes(peerId: string): void {
  const conn = getState('network.connectedPeers').find((peer) => peer.id === peerId)?.conn;
  if (!conn || getState('room.context').kind === 'pro') return;
  Promise.all([resumeMissedFileTransfer(conn, true), startMissedPreloads(conn)]).catch(
    (error: unknown) => log.warn('[Transfer] Start after connection recovery failed', error),
  );
}

/** RO-18: the current file waits while an external source owns playback. */
function startHeldFileTransfers(): void {
  if (getState('network.hostConn') || getState('room.context').kind === 'pro') return;
  for (const { conn } of getState('network.connectedPeers')) {
    if (!conn) continue;
    resumeMissedFileTransfer(conn, true).catch((error: unknown) =>
      log.warn('[Transfer] Start after an external source failed', error),
    );
  }
}

interface PreloadIdentity {
  readonly sessionId: number;
  readonly queueItemId: string;
}

/**
 * Exact preload transfer selected by the latest authoritative PLAY_PRELOADED.
 *
 * queueItemId is the logical occurrence identity across reorder. The transfer
 * session keeps a late storage
 * completion attributable to the command that actually awaited it. `name` is
 * only a consistency veto; it never selects bytes by itself.
 */
let _awaitedPreloadIdentity: PreloadIdentity | null = null;

function retainedPcmBytesForReceive(): number {
  return resolveDecodeMemoryBudget().tier === 'ios'
    ? liveAudioBufferPcmBytes()
    : currentAudioBufferPcmBytes();
}

function createPreloadIdentity(sessionId: unknown, queueItemId: unknown): PreloadIdentity | null {
  if (
    typeof sessionId !== 'number' ||
    !Number.isSafeInteger(sessionId) ||
    sessionId <= 0 ||
    typeof queueItemId !== 'string' ||
    !queueItemId
  ) {
    return null;
  }
  return { sessionId, queueItemId };
}

function samePreloadIdentity(left: PreloadIdentity | null, right: PreloadIdentity | null): boolean {
  return (
    !!left &&
    !!right &&
    left.sessionId === right.sessionId &&
    left.queueItemId === right.queueItemId
  );
}

function identityFromMeta(
  meta: Readonly<{ sessionId?: unknown; queueItemId?: unknown }> | null,
): PreloadIdentity | null {
  return createPreloadIdentity(meta?.sessionId, meta?.queueItemId);
}

function isExactAwaitedPreload(identity: PreloadIdentity): boolean {
  if (!samePreloadIdentity(_awaitedPreloadIdentity, identity)) return false;
  const target = getState('playback.pendingRecoveryTarget');
  return (
    getState('playback.lifecycle') === PLAYBACK_STATE.AWAITING_PRELOAD &&
    getState('playlist.currentQueueItemId') === identity.queueItemId &&
    target?.queueItemId === identity.queueItemId
  );
}

function isCurrentPreloadSnapshot(identity: PreloadIdentity): boolean {
  const currentMeta = identityFromMeta(getState('preload.activeTarget'));
  return (
    identity.sessionId === latestPreloadSessionId && samePreloadIdentity(currentMeta, identity)
  );
}

function isPreloadCompletionPublishable(identity: PreloadIdentity): boolean {
  return isExactAwaitedPreload(identity) || isCurrentPreloadSnapshot(identity);
}

function reconcileAwaitedPreloadOnStart(identity: PreloadIdentity): void {
  const target = getState('playback.pendingRecoveryTarget');
  const lifecycle = getState('playback.lifecycle');
  const targetsIncomingSession =
    (lifecycle === PLAYBACK_STATE.AWAITING_PRELOAD || lifecycle === PLAYBACK_STATE.DOWNLOADING) &&
    getState('playlist.currentQueueItemId') === identity.queueItemId &&
    target?.queueItemId === identity.queueItemId;

  if (targetsIncomingSession) {
    _awaitedPreloadIdentity = identity;
    return;
  }

  // A newer transfer for the same queue occurrence supersedes an older awaited
  // tuple even when the display filename happens to collide.
  if (
    _awaitedPreloadIdentity?.queueItemId === identity.queueItemId &&
    identity.sessionId > _awaitedPreloadIdentity.sessionId
  ) {
    _awaitedPreloadIdentity = null;
  }
}

// ─── Background Preload Transfers ─────────────────────────────────
type BackgroundTransferTerminal = 'streaming' | 'completed' | 'cancelled';

/**
 * Outbound preload delivery owns a different lifetime from the host's local
 * preload cache. The cache is promoted into files.current as soon as the host
 * activates the track, while guests may still need the remainder of the same
 * transfer. Keeping this frozen owner separate lets that transfer reach END
 * without allowing a later queue occurrence or Blob to inherit its authority.
 */
interface BackgroundTransferOwner {
  readonly queueItemId: QueueItemId;
  readonly sessionId: number;
  readonly sourceBlob: File;
  readonly scope: SessionScope;
  readonly targets: readonly ConnectedPeer[];
  readonly peerOwners: ReadonlyMap<string, PreloadPeerOwner>;
  readonly abortedPeerIds: Set<string>;
  readonly completedPeerIds: Set<string>;
  /** Resolves once every lane of this transfer has ended. */
  readonly settled: Promise<void>;
  terminal: BackgroundTransferTerminal;
}

// At most the current file's transfer to slower peers beside the next track's.
const _backgroundTransfers = new Set<BackgroundTransferOwner>();

function backgroundTuple(owner: BackgroundTransferOwner): PreloadTuple {
  const { queueItemId, sessionId, sourceBlob } = owner;
  return { queueItemId, sessionId, sourceId: preloadSourceId(sourceBlob) };
}

/** A non-skipped START replaces the guest's prior speculative resident. */
function invalidatePeerPreloadResidency(conn: DataConnection): void {
  if (!isPeerConnectionCurrent(conn.peer, conn)) return;
  const peers = getState('network.connectedPeers');
  const peer = peers.find((candidate) => candidate.id === conn.peer && candidate.conn === conn);
  if (!peer?.preloadedQueueItemIds?.size) return;

  // Retire the old ACK before publishing START: the guest evicts its previous
  // cache even if this replacement later fails admission or never reaches END.
  // A reconnect with the same peer ID must retain its own independent state.
  setState(
    'network.connectedPeers',
    peers.map((candidate) =>
      candidate === peer ? { ...candidate, preloadedQueueItemIds: new Set<string>() } : candidate,
    ),
  );
}

function suspendedBackgroundPeer(
  owner: BackgroundTransferOwner,
  peerId: string,
): SuspendedPreloadLane | undefined {
  return [..._suspendedPreloadLanes].find(
    (lane) =>
      lane.conn === owner.peerOwners.get(peerId)?.conn &&
      lane.queueItemId === owner.queueItemId &&
      lane.sessionId === owner.sessionId &&
      lane.sourceId === preloadSourceId(owner.sourceBlob),
  );
}

/** Pause an interrupted lane without telling its receiver to discard the prefix. */
function suspendBackgroundPeer(owner: BackgroundTransferOwner, peer: ConnectedPeer): boolean {
  if (owner.terminal !== 'streaming') return false;
  if (owner.abortedPeerIds.has(peer.id) || owner.completedPeerIds.has(peer.id)) return false;
  const peerOwner = owner.peerOwners.get(peer.id);
  if (!peerOwner || !suspendPreloadPeer(peerOwner)) return false;
  owner.abortedPeerIds.add(peer.id);
  return true;
}

function abortBackgroundPeer(owner: BackgroundTransferOwner, peer: ConnectedPeer): void {
  if (owner.completedPeerIds.has(peer.id)) return;
  if (owner.abortedPeerIds.has(peer.id)) {
    // A paused lane deferred its abort; terminating the owner sends it now.
    const lane = suspendedBackgroundPeer(owner, peer.id);
    if (lane) abortSuspendedPreloadLane(lane);
    return;
  }
  owner.abortedPeerIds.add(peer.id);
  const peerOwner = owner.peerOwners.get(peer.id);
  if (!peerOwner || !ownsPreloadPeer(peerOwner)) return;
  releasePreloadPeer(peerOwner);
  safeSend(peer.conn, {
    type: MSG.PRELOAD_ABORT,
    queueItemId: owner.queueItemId,
    sessionId: owner.sessionId,
  });
}

function cancelBackgroundTransfer(owner: BackgroundTransferOwner): void {
  if (owner.terminal !== 'streaming') return;

  // Claim cancellation before sending anything. Peers that already received
  // END retain their completed preload while unfinished peers release theirs.
  owner.terminal = 'cancelled';
  owner.targets.forEach((peer) => abortBackgroundPeer(owner, peer));
  owner.scope.dispose();
  _backgroundTransfers.delete(owner);
}

/**
 * Monotonic counter incremented on every schedulePreload/cancelPreloadTransfer
 * call. Each preloadNextTrack snapshot its myGeneration; after the serialization
 * await, it re-checks against the current _preloadGeneration. If a newer call
 * has come in (or a cancel has fired), the stale preloadNextTrack aborts.
 */
let _preloadGeneration = 0;

interface ProRoomPreloadOwner {
  readonly queueItemId: QueueItemId;
  readonly sessionId: number;
  promise: Promise<void>;
}

/**
 * PRO media never enters the legacy chunk pump. Each participant warms the
 * canonical private-R2 object itself, while this owner publishes the same
 * queue/session identity into the ordinary preload slot. Selecting the row
 * can therefore adopt an in-flight promise or a completed File without a
 * second GET.
 */
let _proRoomPreloadOwner: ProRoomPreloadOwner | null = null;

/**
 * Clean up reorder buffers and session state for stale (non-current) sessions.
 */
const PRELOAD_SESSION_MAX = 20;

function cleanupStalePreloadSessions(keepSessionId: number): void {
  // Clean up reorder buffers for old sessions
  for (const sid of preloadReorderBuffer.keys()) {
    if (sid !== keepSessionId) {
      preloadReorderBuffer.delete(sid);
    }
  }
  // Clean up finalized/skipped session entries (immutable update)
  const sessionState = getState('preload.sessionState');
  const toRemove: number[] = [];
  for (const [sid, entry] of sessionState.entries()) {
    if (sid !== keepSessionId && (entry.finalized || entry.skipped)) {
      toRemove.push(sid);
    }
  }
  // Hard cap: evict numerically oldest beyond the active one
  if (sessionState.size - toRemove.length > PRELOAD_SESSION_MAX) {
    const sortedSids = [...sessionState.keys()].sort((a, b) => a - b);
    for (const sid of sortedSids) {
      if (sid !== keepSessionId && !toRemove.includes(sid)) {
        toRemove.push(sid);
        if (sessionState.size - toRemove.length <= PRELOAD_SESSION_MAX) break;
      }
    }
  }
  if (toRemove.length > 0) {
    const updated = new Map(sessionState);
    for (const sid of toRemove) {
      updated.delete(sid);
      preloadReorderBuffer.delete(sid);
      clearManagedTimer(`preload-admission-watchdog-${sid}`);
      postCommand({ command: 'STORAGE_RESET_SESSION', isPreload: true, sessionId: sid });
    }
    setState('preload.sessionState', updated);
  }
}

function abandonStalledPreloadSession(sessionId: number, reason: string): void {
  const session = getState('preload.sessionState').get(sessionId);
  if (!session || session.finalized || session.skipped) return;
  log.warn(
    `[Preload] ${reason}: releasing stalled session ${sessionId} (${session.progress}/${session.total})`,
  );
  const updated = new Map(getState('preload.sessionState'));
  updated.set(sessionId, { ...session, skipped: true });
  setState('preload.sessionState', updated);
  preloadReorderBuffer.delete(sessionId);
  clearManagedTimer(`preload-admission-watchdog-${sessionId}`);
  postCommand({ command: 'STORAGE_RESET_SESSION', isPreload: true, sessionId });
}

// ─── Cancel In-Flight Preload ───────────────────────────────────────

/**
 * Cancel any in-flight preload transfer or participant-local PRO preload.
 * Called by clearPreloadState() during backward navigation to prevent stale
 * preload data from reaching guests after the host changes tracks.
 *
 * Send PRELOAD_ABORT before disposing each scope so receivers can release
 * partial buffers immediately. Because the channel is ordered, any chunk
 * already in flight arrives before the abort; later chunks are dropped by the
 * receiver's skipped-session guard.
 */
export function cancelPreloadTransfer(
  queueItemId?: QueueItemId,
  preserveCurrentTransfer = false,
): void {
  // Supersede any pending preloadNextTrack that is still awaiting a prior
  // serialized transfer — it will notice the generation mismatch after its
  // await and exit instead of starting a new (unwanted) transfer.
  _preloadGeneration++;

  cancelRemoteFilePreload('preload-transfer-cancelled', queueItemId);
  cancelPreloadLanes((lane) => preserveCurrentTransfer && isCurrentPreloadTransfer(lane));

  // Bump sessionId so any lingering async loop sees a mismatch and exits
  setState('preload.sessionId', nextSessionId());
}

function cancelPreloadLanes(isKept: (lane: PreloadTuple) => boolean): void {
  // Notify the exact peers that received PRELOAD_START before disposing the
  // transfer scope. This still works after local cache promotion clears its
  // ready/nextQueueItemId consumer fields.
  for (const background of _backgroundTransfers) {
    if (!isKept(backgroundTuple(background))) cancelBackgroundTransfer(background);
  }

  // Unicast: each entry tracks its own (sid, conn). May differ from the
  // broadcast sid if a unicast was started for an earlier preload session
  // that's still streaming to a late-joiner.
  for (const entry of _activePreloadUnicasts.values()) {
    if (isKept(entry)) continue;
    safeSend(entry.conn, {
      type: MSG.PRELOAD_ABORT,
      queueItemId: entry.queueItemId,
      sessionId: entry.sessionId,
    });
    entry.scope.dispose();
    _activePreloadUnicasts.delete(entry.scope);
  }
  for (const owners of _preloadPeerOwners.values()) {
    for (const owner of owners) {
      if (!isKept(owner)) releasePreloadPeer(owner);
    }
  }
  for (const lane of _suspendedPreloadLanes) {
    if (!isKept(lane)) abortSuspendedPreloadLane(lane);
  }
}

/**
 * Drop guest receive high-water marks when a replacement host connection
 * establishes queue authority. Preload SIDs are host-runtime scoped, so the
 * new host must be free to begin again at SID 1.
 */
export function resetPreloadReceiveAuthority(): void {
  _preloadGeneration++;
  clearManagedTimer('preloadScheduleTimer');
  endPreloadReceiveLoader();
  _awaitedPreloadIdentity = null;
  _activePlayPreloadedQueueItemId = undefined;
  _missingPreloadTarget = null;
  latestPreloadSessionId = 0;
  lastPreloadUiSessionId = 0;
  lastPreloadUiPercent = -1;

  const sessionIds = new Set<number>([
    ...preloadReorderBuffer.keys(),
    ...getState('preload.sessionState').keys(),
  ]);
  for (const sessionId of sessionIds) {
    clearManagedTimer(`preload-admission-watchdog-${sessionId}`);
  }
  preloadReorderBuffer.clear();

  _backgroundTransfers.forEach(cancelBackgroundTransfer);
  _activePreloadUnicasts.forEach((entry) => entry.scope.dispose());
  _activePreloadUnicasts.clear();
  _preloadPeerOwners.clear();
  for (const lane of _suspendedPreloadLanes) abortSuspendedPreloadLane(lane);

  batchSetState({
    'preload.sessionId': 0,
    'preload.sessionState': new Map(),
    'preload.ackSent': new Map(),
    'preload.isPreloading': false,
    'preload.nextQueueItemId': null,
    'preload.activeTarget': null,
    'preload.ready': null,
  });
}

// ─── Schedule Preload ───────────────────────────────────────────────

/**
 * Schedule the standard host's or PRO participant's next-track preload.
 *
 * Each call bumps the preload generation so any in-flight preloadNextTrack
 * that is still awaiting a prior serialized transfer will notice it has
 * been superseded and exit cleanly after its await resolves.
 */
export function schedulePreload(delayMs = 500): void {
  _preloadGeneration++;
  clearManagedTimer('preloadScheduleTimer');
  setManagedTimer('preloadScheduleTimer', () => preloadNextTrack(), delayMs);
}

/** Reset preload cache fields so no local fast path can pick up a stale entry. */
function clearPreloadCacheState(): void {
  if (getState('room.context').kind === 'pro') {
    const ownerQueueItemId =
      _proRoomPreloadOwner?.queueItemId ??
      getState('preload.ready')?.queueItemId ??
      getState('preload.activeTarget')?.queueItemId;
    cancelProRoomPlaylistFilePreload(ownerQueueItemId);
    _proRoomPreloadOwner = null;
  }
  setState('preload.nextQueueItemId', null);
  setState('preload.isPreloading', false);
  setState('preload.ready', null);
  setState('preload.activeTarget', null);
}

function proRoomPreloadMeta(queueItemId: QueueItemId, sessionId: number) {
  const playlist = getState('playlist.items');
  const indexHint = playlist.findIndex((item) => item.queueItemId === queueItemId);
  const item = indexHint >= 0 ? playlist[indexHint] : null;
  if (!item || item.type !== 'file') return null;
  const size = item.file?.size ?? 0;
  const mime = item.file?.type ?? '';
  return {
    name: item.name,
    queueItemId,
    indexHint,
    mime,
    size,
    total: size > 0 ? Math.max(1, Math.ceil(size / CHUNK_SIZE)) : 1,
    sessionId,
  };
}

function isCurrentProRoomPreloadOwner(owner: ProRoomPreloadOwner): boolean {
  const context = getState('room.context');
  const target = getState('preload.activeTarget');
  return (
    _proRoomPreloadOwner === owner &&
    context.kind === 'pro' &&
    getState('preload.nextQueueItemId') === owner.queueItemId &&
    target?.queueItemId === owner.queueItemId &&
    Number(target.sessionId) === owner.sessionId
  );
}

function beginProRoomFilePreload(
  queueItemId: QueueItemId,
  sessionId: number,
): Promise<void> | null {
  if (
    !PRO_ROOM_FILE_PRELOAD_ENABLED ||
    getState('room.context').kind !== 'pro' ||
    !Number.isSafeInteger(sessionId) ||
    sessionId <= 0
  ) {
    return null;
  }

  const existing = _proRoomPreloadOwner;
  if (
    existing?.queueItemId === queueItemId &&
    existing.sessionId === sessionId &&
    isCurrentProRoomPreloadOwner(existing)
  ) {
    return existing.promise;
  }

  const settledTarget = getState('preload.activeTarget');
  if (
    !_proRoomPreloadOwner &&
    getState('preload.isPreloading') === false &&
    getState('preload.nextQueueItemId') === queueItemId &&
    settledTarget?.queueItemId === queueItemId &&
    Number(settledTarget.sessionId) === sessionId &&
    hasProRoomPlaylistFilePreload(queueItemId)
  ) {
    return Promise.resolve();
  }

  const meta = proRoomPreloadMeta(queueItemId, sessionId);
  if (!meta) return null;
  const preload = preloadProRoomPlaylistFile(queueItemId);
  if (!preload) return null;

  const owner: ProRoomPreloadOwner = {
    queueItemId,
    sessionId,
    promise: Promise.resolve(),
  };
  _proRoomPreloadOwner = owner;
  batchSetState({
    'preload.sessionId': sessionId,
    'preload.nextQueueItemId': queueItemId,
    'preload.activeTarget': meta,
    'preload.ready': null,
    'preload.isPreloading': true,
  });

  owner.promise = (async () => {
    try {
      const file = await preload;
      if (!isCurrentProRoomPreloadOwner(owner)) return;
      if (!file) {
        batchSetState({
          'preload.nextQueueItemId': null,
          'preload.activeTarget': null,
          'preload.ready': null,
          'preload.isPreloading': false,
        });
        return;
      }
      const liveMeta = proRoomPreloadMeta(queueItemId, sessionId);
      if (!liveMeta) return;
      const cachedMeta = {
        ...liveMeta,
        name: file.name || liveMeta.name,
        mime: file.type || liveMeta.mime,
        size: file.size,
      };
      batchSetState({
        // The File stays solely in ProRoomAssetCache until selection. Keeping
        // it in preload.ready as well would let a later cache eviction leave a
        // hidden, unbounded Blob reference alive for the rest of the session.
        'preload.activeTarget': cachedMeta,
        'preload.ready': null,
        'preload.isPreloading': false,
      });
      log.debug(`[Preload] PRO asset cached for ${queueItemId}`);
    } catch (error) {
      if (!isCurrentProRoomPreloadOwner(owner)) return;
      log.warn('[Preload] PRO background fetch failed; foreground selection may retry', error);
      batchSetState({
        'preload.nextQueueItemId': null,
        'preload.activeTarget': null,
        'preload.ready': null,
        'preload.isPreloading': false,
      });
    } finally {
      if (_proRoomPreloadOwner === owner) _proRoomPreloadOwner = null;
    }
  })();
  return owner.promise;
}

/** The file that plays after `currentIndex`, or -1. */
function findNextFileIndex(
  playlist: readonly PlaylistItem[],
  currentIndex: number,
  shuffleNextQueueItemId: QueueItemId | null,
): number {
  const repeatMode = getState('playlist.repeatMode');

  // Repeat-one replays the already-decoded current owner in place. Staging
  // that same queue occurrence again would mint a new transfer session and,
  // for R2 participants, download a duplicate Blob that can never be used.
  // setRepeatMode()/track transitions already cancel any prior next-track
  // work before scheduling this pass, so there is intentionally no target.
  if (repeatMode === 2) return -1;

  // Shuffle keeps its own permutation that we don't second-guess. No next item
  // means that the non-repeating shuffle pass is complete.
  if (getState('playlist.isShuffle')) {
    const hinted = playlist.findIndex((item) => item.queueItemId === shuffleNextQueueItemId);
    return hinted !== currentIndex && playlist[hinted]?.type !== 'youtube' ? hinted : -1;
  }

  // Scan-forward through consecutive YouTube entries, and files this device is
  // known not to play, to find the next preloadable local file. Without this, hybrid playlists like
  // local→YT→local→YT got zero preload benefit: every next index that landed
  // on a YouTube track aborted, even though a local file was just one
  // slot further. Repeat-all wraps to 0 and ends before the current track, so
  // an all-YouTube playlist finds nothing.
  for (let step = 1; step < playlist.length; step++) {
    const index = currentIndex + step;
    if (index >= playlist.length && repeatMode !== 1) return -1;
    const candidate = playlist[index % playlist.length];
    if (candidate.type !== 'youtube' && !isTrackFailed(getTrackKeyFromItem(candidate))) {
      return index % playlist.length;
    }
  }
  return -1;
}

/** Whether the file that is prepared, or in a PRO room on its way, still plays next. */
export function isPreloadStillNext(shuffleNextQueueItemId: QueueItemId | null): boolean {
  const playlist = getState('playlist.items');
  const currentQueueItemId = getState('playlist.currentQueueItemId');
  const currentIndex = playlist.findIndex((item) => item.queueItemId === currentQueueItemId);
  const next = playlist[findNextFileIndex(playlist, currentIndex, shuffleNextQueueItemId)];
  if (!next) return false;
  if (getState('room.context').kind === 'pro') {
    return (
      getState('preload.nextQueueItemId') === next.queueItemId &&
      getState('preload.activeTarget')?.queueItemId === next.queueItemId &&
      hasProRoomPlaylistFilePreload(next.queueItemId)
    );
  }
  const ready = getState('preload.ready');
  return ready?.queueItemId === next.queueItemId && ready.blob === next.file;
}

/**
 * Whether the prepared next file stays the next one now that a YouTube track is
 * selected. Its transfers and copies then remain; older transfers end.
 */
export function keepPreloadForYouTube(shuffleNextQueueItemId: QueueItemId | null): boolean {
  const ready = getState('preload.ready');
  if (!ready || !isPreloadStillNext(shuffleNextQueueItemId)) return false;

  _preloadGeneration++;
  cancelPreloadLanes(
    (lane) =>
      lane.queueItemId === ready.queueItemId &&
      lane.sessionId === ready.sessionId &&
      lane.sourceId === preloadSourceId(ready.blob),
  );
  return true;
}

/**
 * Preload the next track for a standard host or independently for a PRO participant.
 *
 * Await a prior speculative transfer before publishing the next preload. A
 * transfer that has become the current file goes on beside it: each receiver
 * finishes that one first (canPreloadSend), so a slow one delays no other.
 * A generation snapshot prevents a schedule or cancellation that occurs
 * during that wait from starting stale work afterward.
 */
async function preloadNextTrack(): Promise<void> {
  const myGeneration = _preloadGeneration;

  const roomContext = getState('room.context');
  if (roomContext.kind === 'pro') {
    // The server owns queue order in PRO rooms. Each member warms the canonical
    // private object without a browser coordinator.
  } else if (getState('network.hostConn')) {
    return;
  }

  // The host has left these tracks. Their slower receivers need them no more.
  for (const background of _backgroundTransfers) {
    if (!isResidentPreloadTransfer(backgroundTuple(background)))
      cancelBackgroundTransfer(background);
  }

  const playlist = getState('playlist.items');
  if (playlist.length <= 1) {
    clearPreloadCacheState();
    return;
  }

  const currentQueueItemId = getState('playlist.currentQueueItemId');
  const currentTrackIndex = playlist.findIndex((item) => item.queueItemId === currentQueueItemId);
  if (currentTrackIndex < 0) return;
  const repeatMode = getState('playlist.repeatMode');
  const isShuffle = getState('playlist.isShuffle');

  // Ask playlist.ts for the next slot in its Fisher-Yates permutation so
  // the preload matches exactly what playNextTrack will pick.
  let shuffleNextQueueItemId: QueueItemId | null = null;
  if (isShuffle && repeatMode !== 2) {
    try {
      const mod = await import('../player/playlist.ts');
      shuffleNextQueueItemId = mod.getShuffleNextQueueItemId();
    } catch {
      shuffleNextQueueItemId = null;
    }
  }

  if (_preloadGeneration !== myGeneration) return;

  // Invalid-target early exit: clear stale preload state and bail out
  // (this runs BEFORE the serialization await so there's no window
  // where inconsistent state could be observed by the host fast path).
  const nextIdx = findNextFileIndex(playlist, currentTrackIndex, shuffleNextQueueItemId);
  const item = playlist[nextIdx];
  if (!item) {
    clearPreloadCacheState();
    return;
  }

  const queueItemId = item.queueItemId;

  if (roomContext.kind === 'pro') {
    if (!PRO_ROOM_FILE_PRELOAD_ENABLED) {
      clearPreloadCacheState();
      return;
    }

    const active = getState('preload.activeTarget');
    if (
      getState('preload.nextQueueItemId') === queueItemId &&
      active?.queueItemId === queueItemId &&
      (_proRoomPreloadOwner?.queueItemId === queueItemId ||
        hasProRoomPlaylistFilePreload(queueItemId))
    ) {
      return;
    }

    const sessionId = nextSessionId();
    const operation = beginProRoomFilePreload(queueItemId, sessionId);
    if (!operation) {
      clearPreloadCacheState();
      return;
    }
    await operation;
    return;
  }

  const file = item.file as File;
  if (!file) return;

  // A reorder can move rows without changing the actual next occurrence.
  // Keep the completed resident and its transfer session in that case: the
  // positional hint is explicitly non-authoritative, while queueItemId +
  // Blob identity remain exact. This avoids retransmitting bytes merely
  // because an unrelated row moved.
  const ready = getState('preload.ready');
  if (ready?.queueItemId === queueItemId && ready.blob === file) {
    setState('preload.nextQueueItemId', queueItemId);
    return;
  }

  // Let the prior preload reach PRELOAD_END before starting another.
  //
  // NOTE: we do NOT mutate preload.* state before this await. Publishing a
  // ready resident while activeTarget still describes the prior session would
  // create a half-updated cache that the host's fast path could consume.
  // Both fields are written only after the await as one coherent snapshot.
  const speculative = [..._backgroundTransfers].filter(
    (background) => !isCurrentPreloadTransfer(backgroundTuple(background)),
  );
  if (speculative.length > 0) {
    log.debug('[Preload] Serializing: awaiting prior backgroundTransfer');
    await Promise.all(speculative.map((background) => background.settled));
  }

  // Re-check generation: a newer schedulePreload or cancelPreloadTransfer
  // may have fired while we were awaiting the prior transfer.
  if (_preloadGeneration !== myGeneration) {
    log.debug('[Preload] Aborted: superseded during serialization wait');
    return;
  }

  // Resolve the chosen occurrence's current position after the await. A
  // reorder must not invalidate stable queue identity, while removal or File
  // replacement still invalidates the frozen source tuple.
  const playlistNow = getState('playlist.items');
  const currentIndexHint = playlistNow.findIndex(
    (candidate) => candidate.queueItemId === queueItemId && candidate.file === file,
  );
  if (currentIndexHint < 0) {
    log.debug('[Preload] Aborted: playlist changed during serialization wait');
    return;
  }

  // Safe to allocate the new session id and publish the preload cache
  // atomically. All five state fields below describe the SAME track and
  // the SAME session — the host's fast path in playTrack will only ever
  // observe them as a consistent snapshot.
  const currentSession = nextSessionId();
  freezeFileDeliveryMode(currentSession);
  setState('preload.sessionId', currentSession);
  setState('preload.nextQueueItemId', queueItemId);
  setState('preload.isPreloading', true);

  const total = Math.ceil(file.size / CHUNK_SIZE);
  const activeTarget = {
    name: file.name,
    queueItemId,
    indexHint: currentIndexHint,
    mime: file.type,
    total,
    size: file.size,
    sessionId: currentSession,
  };
  setState('preload.activeTarget', activeTarget);
  setState('preload.ready', { ...activeTarget, blob: file });

  log.debug('[Preload] Starting for:', file.name, 'session:', currentSession);

  // Warm direct-local peers and R2-routed peers in parallel. Both lanes own
  // the exact same queue/session tuple, so promotion never has to restart at
  // zero when this occurrence becomes current. Neither waits for the other.
  preloadRemoteFileIfNeeded(file, currentSession, queueItemId).catch((error: unknown) =>
    log.warn('[Preload] Remote preload upload failed:', error),
  );
  try {
    await backgroundTransfer(file, queueItemId, currentSession);
  } catch (e) {
    log.warn('[Preload] backgroundTransfer failed:', e);
  } finally {
    if (getState('preload.sessionId') === currentSession) {
      setState('preload.isPreloading', false);
    }
  }
}

// ─── Host: Background Transfer ──────────────────────────────────────

// Preload deliberately tolerates congestion longer than active-file broadcast.
// Both share the bulk channel and its BULK_LOCAL_BUFFER_LIMIT_BYTES, and
// prematurely excluding background work would force that guest to restart the
// next track from zero.
const PRELOAD_BROADCAST_BACKPRESSURE_TIMEOUT = 30_000;

async function backgroundTransfer(
  file: File,
  queueItemId: QueueItemId,
  sessionId: number,
): Promise<void> {
  if (getState('room.context').kind === 'pro') return;
  const CHUNK = CHUNK_SIZE;
  const total = Math.ceil(file.size / CHUNK);
  const header = {
    type: MSG.PRELOAD_START,
    name: file.name,
    mime: file.type,
    total,
    size: file.size,
    queueItemId,
    sessionId,
  };

  // Writability pre-filter (parity with broadcastFile): dead-channel peers
  // get no PRELOAD_START header at all instead of a header for a stream
  // that can never reach them. Receiver-safe: a guest that never sees the
  // header simply has no sessionState entry for this sid.
  const eligibleTargets = filterEligiblePeers(sessionId).filter(isBulkTransferWritablePeer);
  for (const peer of getState('network.connectedPeers')) {
    if (!peer.conn || !isAwayDirectReceiver(peer, sessionId)) continue;
    rememberMissedPreload(peer.conn, { sourceId: preloadSourceId(file), queueItemId, sessionId });
  }

  if (eligibleTargets.length === 0) return;

  // The caller serialized prior work, so only explicit cancellation disposes
  // this fresh scope. This owner deliberately survives local cache promotion:
  // the host can decode its own File before slower guests receive every byte.
  const scope = new SessionScope();
  const peerOwners = new Map<string, PreloadPeerOwner>();
  const targets = eligibleTargets.filter((peer) => {
    if (!peer.conn) return false;
    const peerOwner: PreloadPeerOwner = {
      conn: peer.conn,
      sourceId: preloadSourceId(file),
      queueItemId,
      sessionId,
      scope,
      kind: 'broadcast',
      status: 'active',
    };
    if (!claimPreloadPeer(peerOwner)) return false;
    peerOwners.set(peer.id, peerOwner);
    return true;
  });
  if (targets.length === 0) {
    scope.dispose();
    return;
  }
  let settle: () => void = () => undefined;
  const owner: BackgroundTransferOwner = {
    queueItemId,
    sessionId,
    sourceBlob: file,
    scope,
    targets,
    peerOwners,
    abortedPeerIds: new Set(),
    completedPeerIds: new Set(),
    settled: new Promise<void>((resolve) => {
      settle = resolve;
    }),
    terminal: 'streaming',
  };
  _backgroundTransfers.add(owner);

  const canContinue = (): boolean =>
    _backgroundTransfers.has(owner) && owner.terminal === 'streaming' && !scope.aborted;
  const completePeer = (peer: ConnectedPeer): void => {
    const peerOwner = peerOwners.get(peer.id);
    if (
      !canContinue() ||
      !peerOwner ||
      !ownsPreloadPeer(peerOwner) ||
      owner.abortedPeerIds.has(peer.id) ||
      owner.completedPeerIds.has(peer.id)
    ) {
      return;
    }
    // Record the peer's terminal state before publishing END. A later peer's
    // read failure or explicit cancellation must not retract this completion.
    owner.completedPeerIds.add(peer.id);
    const sent = safeSend(peer.conn, {
      type: MSG.PRELOAD_END,
      name: owner.sourceBlob.name,
      queueItemId: owner.queueItemId,
      sessionId: owner.sessionId,
    });
    if (sent) peerOwner.status = 'complete';
    else {
      owner.completedPeerIds.delete(peer.id);
      abortBackgroundPeer(owner, peer);
    }
  };

  try {
    const targetsWhoNeedChunks = targets.filter((p) => {
      const preloadedQueueItemIds = p.preloadedQueueItemIds as Set<string> | undefined;
      return !preloadedQueueItemIds || !preloadedQueueItemIds.has(queueItemId);
    });

    const startedPeerIds = new Set<string>();
    const preparePeer = async (
      peer: ConnectedPeer,
      isPumpCurrent: () => boolean = canContinue,
    ): Promise<'ready' | 'stopped'> => {
      const peerOwner = peerOwners.get(peer.id);
      if (!peerOwner || owner.abortedPeerIds.has(peer.id)) return 'stopped';
      do {
        if (
          (await waitForPreloadTurn(peerOwner, () => canContinue() && isPumpCurrent())) ===
            'stopped' ||
          !canContinue() ||
          !isPumpCurrent() ||
          !ownsPreloadPeer(peerOwner)
        ) {
          // The pump's predicate may already have suspended this exact lane.
          // Stopping its priority wait must not turn that suspension into ABORT.
          if (!suspendedBackgroundPeer(owner, peer.id)) abortBackgroundPeer(owner, peer);
          return 'stopped';
        }
      } while (!canPreloadSend(peerOwner));
      // Delay START as well as bytes: START arms the receiver's admission watchdog.
      if (!startedPeerIds.has(peer.id)) {
        invalidatePeerPreloadResidency(peerOwner.conn);
        if (!safeSend(peerOwner.conn, { ...header, skipped: false })) {
          abortBackgroundPeer(owner, peer);
          return 'stopped';
        }
        startedPeerIds.add(peer.id);
      }
      return 'ready';
    };

    // Already-preloaded peers need no bytes and can settle immediately. Keep
    // their END independent of congestion affecting the remaining audience.
    targets.forEach((peer) => {
      if (targetsWhoNeedChunks.includes(peer) || !canContinue()) return;
      if (isBulkTransferWritablePeer(peer) && safeSend(peer.conn, { ...header, skipped: true }))
        completePeer(peer);
      else abortBackgroundPeer(owner, peer);
    });

    if (total === 0) await Promise.all(targetsWhoNeedChunks.map((peer) => preparePeer(peer)));

    // Per-peer backpressure prevents one stalled guest from blocking the room.
    const { status } = await pumpChunksToPeers({
      file: owner.sourceBlob,
      chunkSize: CHUNK,
      peers: targetsWhoNeedChunks,
      buildChunkMsg: (chunk, i) => ({
        type: MSG.PRELOAD_CHUNK,
        chunk,
        chunkIndex: i,
        queueItemId: owner.queueItemId,
        sessionId: owner.sessionId,
      }),
      bufferedLimit: BULK_LOCAL_BUFFER_LIMIT_BYTES,
      stallTimeoutMs: PRELOAD_BROADCAST_BACKPRESSURE_TIMEOUT,
      isWritable: (peer) => {
        const peerOwner = peerOwners.get(peer.id);
        return (
          !!peerOwner &&
          ownsPreloadPeer(peerOwner) &&
          isBulkTransferWritablePeer(peer) &&
          // One stream per tuple: a file request for the same track replaces this lane.
          !isMainLanePreparingOrActive(peerOwner.conn, queueItemId, sessionId)
        );
      },
      shouldContinue: canContinue,
      beforeChunk: preparePeer,
      isPeerReady: (peer) => {
        const peerOwner = peerOwners.get(peer.id);
        return !!peerOwner && canPreloadSend(peerOwner);
      },
      // Tear down only the excluded peer. An interrupted connection pauses its
      // lane until recovery resumes it. Otherwise PRELOAD_ABORT uses the control
      // channel, and the normal AWAITING_PRELOAD watchdog owns any later recovery.
      onPeerExcluded: (p) => {
        if (!suspendBackgroundPeer(owner, p)) abortBackgroundPeer(owner, p);
      },
      onPeerComplete: completePeer,
    });

    // Cancelled/superseded mid-pump: no fanout, no state writes.
    // cancelPreloadTransfer already sent PRELOAD_ABORT to unfinished targets,
    // and preloadNextTrack's finally owns preload.isPreloading.
    if (
      status === 'stopped' ||
      !_backgroundTransfers.has(owner) ||
      owner.terminal !== 'streaming'
    ) {
      return;
    }

    // Individual peers have already received END or ABORT. Settle the owner
    // only after all lanes exit so the serialized successor keeps its boundary.
    owner.terminal = 'completed';
    log.debug('[Preload] Complete for queue item:', owner.queueItemId);
  } catch (error) {
    // A source read failure after PRELOAD_START must terminate the exact
    // receivers immediately instead of leaving them to a 30-second watchdog.
    if (_backgroundTransfers.has(owner) && owner.terminal === 'streaming') {
      owner.terminal = 'cancelled';
      owner.targets.forEach((peer) => abortBackgroundPeer(owner, peer));
    }
    throw error;
  } finally {
    for (const peerOwner of peerOwners.values()) {
      if (peerOwner.status === 'active') releasePreloadPeer(peerOwner);
    }
    _backgroundTransfers.delete(owner);
    scope.dispose();
    settle();
  }
}

/**
 * Unicast preload data to a single peer (for late-joining guests, and to
 * restart a lane paused by an ICE interruption when `restart` is set).
 */
export async function unicastPreload(
  conn: DataConnection,
  file: File | Blob,
  queueItemId: string,
  sessionId: number,
  restart = false,
): Promise<void> {
  if (getState('room.context').kind === 'pro') return;
  if (!conn?.open || !file || !queueItemId || !Number.isSafeInteger(sessionId) || sessionId <= 0) {
    return;
  }
  if (hasExactPreloadPeerOwner(conn, file, queueItemId, sessionId)) return;

  // Freeze the exact source tuple before the asynchronous transport guard.
  // The host can replace a preload for the same queue occurrence while ICE
  // classification, backpressure, or Blob reads are pending.
  const unicastKey = conn.peer;
  const sourceId = preloadSourceId(file);
  for (const [previousScope, previous] of _activePreloadUnicasts) {
    if (previous.conn.peer !== unicastKey) continue;
    const sameConnection = previous.conn === conn;
    const sameTuple = previous.queueItemId === queueItemId && previous.sessionId === sessionId;
    if (sameConnection && sameTuple && previous.sourceId === sourceId && !previousScope.aborted)
      return;
    if (sameConnection && !sameTuple && isResidentPreloadTransfer(previous)) continue;
    previousScope.dispose();
    _activePreloadUnicasts.delete(previousScope);
  }
  const scope = new SessionScope();
  _activePreloadUnicasts.set(scope, { scope, sourceId, sessionId, queueItemId, conn });
  let peerOwner: PreloadPeerOwner | null = null;

  const isSourceCurrent = (): boolean => {
    const meta = getState('preload.activeTarget');
    const isPreloadResident =
      getState('preload.ready')?.blob === file &&
      getState('preload.nextQueueItemId') === queueItemId &&
      meta?.queueItemId === queueItemId &&
      Number(meta?.sessionId) === sessionId;
    if (isPreloadResident) return true;

    // Normal activation atomically promotes the same encoded resident from
    // preload.ready into files.current before clearing the preload projection.
    // That consumer-side ownership move must not cancel a late-join unicast
    // that already froze the exact Blob/session/queue tuple. A replacement
    // resident still fails all three identity checks and stops the transfer.
    const current = getState('files.current');
    return (
      current?.blob === file &&
      current.queueItemId === queueItemId &&
      Number(current.sessionId) === sessionId
    );
  };
  // C5-12 (P4-D10 A): this lane stops for good once the main file lane
  // prepares or streams its exact tuple, and owes the receiver the abort.
  let yielded = false;
  const yieldsToMainLane = (): boolean => {
    if (!yielded) yielded = isMainLanePreparingOrActive(conn, queueItemId, sessionId);
    return yielded;
  };
  const canContinue = (): boolean =>
    !scope.aborted &&
    (!peerOwner || ownsPreloadPeer(peerOwner)) &&
    conn.open &&
    isPeerConnectionCurrent(unicastKey, conn) &&
    isSourceCurrent() &&
    // A resumed or late-join unicast needs the same restart boundary as a
    // broadcast: the receiver may discard its prefix during another outage.
    (!peerOwner || !suspendPreloadPeer(peerOwner)) &&
    !yieldsToMainLane();
  const releaseScope = (): void => {
    scope.dispose();
    _activePreloadUnicasts.delete(scope);
  };

  try {
    // Transport guard: block remote/unknown peers. Revalidate the frozen
    // source and connection after the await before emitting PRELOAD_START.
    if (!(await canSendFileTo(conn, sessionId))) {
      log.info('[Preload Unicast] Skipped: remote/unknown peer');
      return;
    }
    if (!canContinue()) return;
    const claimedOwner: PreloadPeerOwner = {
      conn,
      sourceId: preloadSourceId(file),
      queueItemId,
      sessionId,
      scope,
      kind: 'unicast',
      status: 'active',
    };
    if (!claimPreloadPeer(claimedOwner)) return;
    peerOwner = claimedOwner;

    const CHUNK = CHUNK_SIZE;
    const total = Math.ceil(file.size / CHUNK);
    const fileName = 'name' in file ? file.name : 'Track';

    do {
      if ((await waitForPreloadTurn(peerOwner, canContinue)) === 'stopped' || !canContinue())
        return;
    } while (!canPreloadSend(peerOwner));
    invalidatePeerPreloadResidency(conn);
    if (
      !safeSend(conn, {
        type: MSG.PRELOAD_START,
        name: fileName,
        mime: file.type,
        total,
        size: file.size,
        queueItemId,
        sessionId,
        skipped: false,
        ...(restart ? { restart: true } : {}),
      })
    )
      return;

    const waitForCapacity = async (nextPayloadBytes: number): Promise<boolean> => {
      while (canContinue()) {
        if ((await waitForPreloadTurn(claimedOwner, canContinue)) === 'stopped') return false;
        const channel = conn.dataChannel;
        let priorityInterrupted = false;
        const capacity = await waitForTransferCapacity(
          conn,
          BULK_LOCAL_BUFFER_LIMIT_BYTES,
          BULK_UNICAST_STALL_TIMEOUT_MS,
          () => {
            if (!canContinue()) return false;
            if (canPreloadSend(claimedOwner)) return true;
            priorityInterrupted = true;
            return false;
          },
          nextPayloadBytes,
        );
        if (!canContinue()) return false;
        if (
          capacity === 'stopped' &&
          (!priorityInterrupted ||
            conn.dataChannel !== channel ||
            (channel?.readyState && channel.readyState !== 'open'))
        )
          return false;
        if (priorityInterrupted || !canPreloadSend(claimedOwner)) continue;
        if (capacity === 'timeout') log.warn('[Preload Unicast] Backpressure timeout');
        return capacity === 'ready';
      }
      return false;
    };
    for (let i = 0; i < total; i++) {
      const start = i * CHUNK;
      const end = Math.min(start + CHUNK, file.size);
      if (!(await waitForCapacity(end - start))) return;
      const chunkBuf = await file.slice(start, end).arrayBuffer();
      do {
        if (!(await waitForCapacity(end - start))) return;
      } while (
        !canPreloadSend(peerOwner) ||
        !hasTransferCapacity(conn, BULK_LOCAL_BUFFER_LIMIT_BYTES, end - start)
      );
      if (!canContinue()) return;
      if (
        !safeSend(conn, {
          type: MSG.PRELOAD_CHUNK,
          chunk: new Uint8Array(chunkBuf),
          chunkIndex: i,
          queueItemId,
          sessionId,
        })
      )
        return;
    }

    if (canContinue()) {
      if (safeSend(conn, { type: MSG.PRELOAD_END, name: fileName, queueItemId, sessionId })) {
        peerOwner.status = 'complete';
      }
    }
  } finally {
    // Always dispose our own scope; remove the registry entry only if this
    // invocation still owns it. A stale failure must not detach its successor.
    releaseScope();
    if (peerOwner?.status === 'active') releasePreloadPeer(peerOwner);
    if (yielded) yieldPreloadToMainLane({ conn, queueItemId, sessionId }, restart);
  }
}

// ─── Guest: Preload Receive Handlers ────────────────────────────────

/**
 * Reject broadcast frames not arriving via hostConn. Preload messages flow
 * host-to-guest only: the host schedules preloads and guests only trust frames
 * from that authenticated connection. handlePreloadAck stays unguarded because
 * it is the host-side guest-to-host reply handler.
 */
function isHostBroadcast(conn: DataConnection | undefined): boolean {
  const hostConn = getState('network.hostConn');
  return !!hostConn && conn === hostConn;
}

/**
 * Exempt only exact bounded chunks for an admitted preload owned by hostConn.
 * A completed session still authenticates harmless duplicate chunks from an
 * older sender; they are discarded before copying, without starving controls
 * by spending the ordinary inbound bucket.
 */
function isActiveHostPreloadChunkForRateLimit(
  data: Readonly<Record<string, unknown>>,
  conn: DataConnection,
): boolean {
  if (
    getState('network.appRole') !== 'guest' ||
    conn.open !== true ||
    !isHostBroadcast(conn) ||
    data.type !== MSG.PRELOAD_CHUNK ||
    Object.keys(data).length !== 5
  ) {
    return false;
  }
  const sessionId = data.sessionId;
  const queueItemId = data.queueItemId;
  const chunkIndex = data.chunkIndex;
  const chunk = data.chunk;
  if (
    !Number.isSafeInteger(sessionId) ||
    (sessionId as number) <= 0 ||
    typeof queueItemId !== 'string' ||
    !queueItemId ||
    !Number.isSafeInteger(chunkIndex) ||
    (chunkIndex as number) < 0 ||
    (!(chunk instanceof Uint8Array) && !isArrayBuffer(chunk)) ||
    chunk.byteLength > CHUNK_SIZE
  ) {
    return false;
  }

  const session = getState('preload.sessionState').get(sessionId as number);
  const expectedByteLength =
    session && (chunkIndex as number) === session.total - 1
      ? session.size - CHUNK_SIZE * (session.total - 1)
      : CHUNK_SIZE;
  return (
    !!session &&
    !session.skipped &&
    session.queueItemId === queueItemId &&
    Number.isSafeInteger(session.total) &&
    session.total > 0 &&
    (chunkIndex as number) < session.total &&
    chunk.byteLength === expectedByteLength
  );
}

export const isActiveHostPreloadChunkForRateLimitForTests = isActiveHostPreloadChunkForRateLimit;

function handlePreloadStart(data: Record<string, unknown>, conn?: DataConnection): void {
  if (!isHostBroadcast(conn)) return;

  // The host keeps the route it froze for a session, so its direct START counts
  // even when this guest's own label already says remote or is unknown again.
  const routeQueueItemId =
    typeof data.queueItemId === 'string' ? (data.queueItemId as QueueItemId) : null;
  if (isGuestR2FileDelivery(routeQueueItemId, Number(data.sessionId))) {
    log.info('[Preload] Skipped direct preload of a remote share session');
    return;
  }

  const incomingIdentity = createPreloadIdentity(data.sessionId, data.queueItemId);
  if (
    !incomingIdentity ||
    !Number.isSafeInteger(data.total) ||
    (data.total as number) <= 0 ||
    !Number.isSafeInteger(data.size) ||
    (data.size as number) <= 0 ||
    (data.total as number) !== Math.ceil((data.size as number) / CHUNK_SIZE)
  ) {
    log.warn('[Preload] Start message has invalid transfer identity. Ignoring.');
    return;
  }
  const { sessionId: sid, queueItemId: incomingQueueItemId } = incomingIdentity;
  const incomingName = data.name as string;
  const incomingIndexHint = getState('playlist.items').findIndex(
    (item) => item.queueItemId === incomingQueueItemId,
  );
  if (incomingIndexHint < 0) {
    log.warn('[Preload] Start targets an unknown queue item. Ignoring.');
    return;
  }
  const existingSession = getState('preload.sessionState').get(sid);
  if (existingSession) {
    if (
      existingSession.queueItemId !== incomingQueueItemId ||
      existingSession.name !== incomingName ||
      existingSession.size !== data.size ||
      existingSession.total !== data.total ||
      existingSession.mime !== ((data.mime as string) || '')
    ) {
      log.warn('[Preload] Start conflicts with an admitted transfer session. Ignoring.');
      return;
    }
    // A late peer bootstrap can overlap the room's background sender. Both
    // announce the same exact transfer; restarting RAM storage would discard
    // its received prefix (or an already finalized resident) and rewind UI.
    // A previously skipped attempt may still accept a real explicit retry.
    if (!existingSession.skipped) {
      // A host resuming a lane paused by an ICE interruption resends from chunk
      // 0. Replaying a long held prefix makes no progress and can outlast the
      // progress watchdog, so release the partial session and restart instead.
      if (data.restart !== true || existingSession.finalized) return;
      abandonStalledPreloadSession(sid, 'host restarted the interrupted transfer');
    }
  }
  recordGuestFileDelivery(incomingQueueItemId, sid, 'direct-local');

  // Clean up buffers from previous sessions when a new one starts
  if (latestPreloadSessionId && latestPreloadSessionId !== sid) {
    cleanupStalePreloadSessions(sid);
  }
  latestPreloadSessionId = sid;

  // Skip if this preload was already marked as skipped by host. A file this
  // device gave up is refused when its turn comes, so its bytes are not kept.
  const knownUnplayable = isTrackFailed(
    getTrackKeyFromItem(getState('playlist.items')[incomingIndexHint]),
  );
  if (data.skipped || knownUnplayable) {
    log.debug(`[Preload] Skipping session ${sid}`);
    const skipSessionState = new Map(getState('preload.sessionState'));
    skipSessionState.set(sid, {
      skipped: true,
      progress: 0,
      total: (data.total as number) || 0,
      name: incomingName,
      queueItemId: incomingQueueItemId,
      indexHint: incomingIndexHint,
      size: (data.size as number) || 0,
      mime: (data.mime as string) || '',
      nextExpectedChunk: 0,
      finalized: false,
    });
    setState('preload.sessionState', skipSessionState);
    preloadReorderBuffer.delete(sid);
    // The host has moved on from what it announced before.
    if (!data.skipped) clearPreloadCacheState();
    return;
  }

  // A real replacement supersedes the resident cache even if admission later
  // fails. A skipped re-schedule above deliberately keeps the cached Blob.
  setState('preload.ready', null);

  try {
    admitIncomingStoredFile({
      queueItemId: incomingQueueItemId,
      filename: incomingName,
      isPreload: true,
      sessionId: sid,
      totalSize: data.size as number,
      retainedPcmBytes: retainedPcmBytesForReceive(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.warn(`[Preload] RAM admission rejected session ${sid}: ${message}`);
    const rejected = new Map(getState('preload.sessionState'));
    rejected.set(sid, {
      skipped: true,
      progress: 0,
      total: data.total as number,
      name: incomingName,
      queueItemId: incomingQueueItemId,
      indexHint: incomingIndexHint,
      size: data.size as number,
      mime: (data.mime as string) || '',
      nextExpectedChunk: 0,
      finalized: false,
    });
    setState('preload.sessionState', rejected);
    // This authoritative START supersedes the prior cache even when the new
    // encoded receive cannot be admitted. Leaving the old Blob/meta published
    // would let PLAY_PRELOADED activate stale bytes for this queue occurrence.
    clearPreloadCacheState();
    _awaitedPreloadIdentity = null;
    showLoader(false, undefined, PRELOAD_RECEIVE_LOADER_ID);
    showToast(t('pro.track_load_failed'));
    return;
  }

  // Clear any stuck waiting state from previous preload

  log.debug(
    `[Preload] Start: ${data.name} (queueItemId: ${incomingQueueItemId}, total: ${data.total})`,
  );

  const missingTarget =
    _missingPreloadTarget?.queueItemId === incomingQueueItemId &&
    isMissingPreloadTargetCurrent(_missingPreloadTarget)
      ? _missingPreloadTarget
      : null;

  // A new background holder must not cover a selected track's finishing loader.
  if (!missingTarget && canShowBackgroundPreload()) {
    showLoader(
      true,
      t('toast.preparing_next', { name: getFileDisplayName(data.name as string) }),
      PRELOAD_RECEIVE_LOADER_ID,
    );
  }

  // Initialize session state
  const initSessionState = new Map(getState('preload.sessionState'));
  initSessionState.set(sid, {
    skipped: false,
    progress: 0,
    total: (data.total as number) || 0,
    name: incomingName,
    queueItemId: incomingQueueItemId,
    indexHint: incomingIndexHint,
    size: (data.size as number) || 0,
    mime: (data.mime as string) || '',
    nextExpectedChunk: 0,
    finalized: false,
  });
  setState('preload.sessionState', initSessionState);

  // Clear stale preload blob BEFORE updating meta — prevents meta/blob mismatch
  // where an old Blob (from a completed stale preload) is paired with new metadata,
  // causing handlePlayPreloaded to use the wrong file.
  setState('preload.activeTarget', {
    name: incomingName,
    queueItemId: incomingQueueItemId,
    indexHint: incomingIndexHint,
    mime: data.mime as string,
    total: data.total as number,
    size: data.size as number,
    sessionId: sid,
  });

  reconcileAwaitedPreloadOnStart(incomingIdentity);

  // Start preload slot
  // Note: We deliberately do NOT send STORAGE_RESET here. The ramstore
  // manages preload slots by sessionId. Sending STORAGE_RESET would abort
  // any still-downloading "stale" preloads (like a late-joiner's Track 2
  // that was superseded by Track 3).
  postCommand({
    command: 'STORAGE_START',
    queueItemId: incomingQueueItemId,
    filename: incomingName,
    mime: (data.mime as string) || '',
    isPreload: true,
    sessionId: validateSessionId(sid),
    size: CHUNK_SIZE,
  });

  armPreloadAdmissionWatchdog(sid, PRELOAD_RECEIVE_DEADLINE_MS.admission, () =>
    abandonStalledPreloadSession(sid, 'admission watchdog'),
  );

  // Watchdog: unconditionally clear preload loader after 30s
  clearManagedTimer('preloadUiWatchdog');
  setManagedTimer(
    'preloadUiWatchdog',
    () => {
      log.warn('[Preload] Watchdog: forcing preload loader reset after 30s');
      showLoader(false, undefined, PRELOAD_RECEIVE_LOADER_ID);
    },
    PRELOAD_RECEIVE_DEADLINE_MS.loaderAfterStart,
  );

  if (missingTarget) awaitMissingPreload(missingTarget, incomingIdentity);
}

/** The selected track's own preload arrived: wait for it instead of asking. */
function awaitMissingPreload(target: MissingPreloadTarget, identity: PreloadIdentity): void {
  _missingPreloadTarget = null;
  clearManagedTimer('preload-recovery-jitter');
  _awaitedPreloadIdentity = identity;
  transition({
    type: 'PLAY_PRELOADED',
    variant: 'blob-waiting',
    queueItemId: identity.queueItemId,
    name: target.name,
  });
  showPreloadProgress(0, true);
  // Arms the stall watchdog that asks for the file if this preload stops.
  bus.emit('storage:use-preloaded', identity.queueItemId, target.name, identity.sessionId);
}

function drainPreloadReorderBuffer(sessionId: number): void {
  const sessionState = getState('preload.sessionState');
  const session = sessionState.get(sessionId);
  if (!session || session.skipped) return;

  const sessionBuffer = preloadReorderBuffer.get(sessionId);
  if (!sessionBuffer) return;

  let nextChunkPtr = session.nextExpectedChunk || 0;

  while (sessionBuffer.has(nextChunkPtr)) {
    const chunk = sessionBuffer.get(nextChunkPtr)!;

    const fileName = session.name;

    // If we still don't know the filename, keep buffering
    if (!fileName) break;

    postCommand({
      command: 'STORAGE_WRITE',
      // handlePreloadChunk already made one exact-span owned copy before this
      // reorder map. RAM storage is synchronous/in-process, so hand that same
      // backing buffer over instead of copying every chunk a second time.
      chunk: chunk.buffer as ArrayBuffer,
      chunkIndex: nextChunkPtr,
      isPreload: true,
      queueItemId: session.queueItemId,
      filename: fileName,
      sessionId: validateSessionId(sessionId),
    });

    sessionBuffer.delete(nextChunkPtr);
    nextChunkPtr++;
  }

  // Immutable update: create new session object with updated progress
  const totalExpected = session.total || 0;
  const fileSize = session.size || 0;
  const isComplete = totalExpected > 0 && nextChunkPtr >= totalExpected;
  const updatedSession = {
    ...session,
    nextExpectedChunk: nextChunkPtr,
    progress: nextChunkPtr,
    finalized: session.finalized || (isComplete ? true : false),
  };
  const newSessionState = new Map(getState('preload.sessionState'));
  newSessionState.set(sessionId, updatedSession);
  setState('preload.sessionState', newSessionState);

  if (isComplete) {
    clearManagedTimer(`preload-admission-watchdog-${sessionId}`);
  } else if (nextChunkPtr > (session.progress || 0)) {
    clearManagedTimer(`preload-admission-watchdog-${sessionId}`);
    armPreloadAdmissionWatchdog(sessionId, PRELOAD_RECEIVE_DEADLINE_MS.progress, () =>
      abandonStalledPreloadSession(sessionId, 'progress watchdog'),
    );
  }

  // The selected tuple updates the foreground holder acquired on promotion.
  // Speculative progress stays behind it, including another SID for the same track.
  // The late pieces of a preload that another selection dropped show nothing.
  const identity = { sessionId, queueItemId: updatedSession.queueItemId };
  const awaited = isExactAwaitedPreload(identity);
  if (
    updatedSession.total > 0 &&
    (awaited || (isCurrentPreloadSnapshot(identity) && canShowBackgroundPreload()))
  ) {
    const pct = Math.round((updatedSession.progress / updatedSession.total) * 100);
    if (lastPreloadUiSessionId !== sessionId || lastPreloadUiPercent !== pct) {
      lastPreloadUiSessionId = sessionId;
      lastPreloadUiPercent = pct;
      showPreloadProgress(pct, awaited);
    }
  }

  // Tick watchdog on progress
  const preloadMeta = getState('preload.activeTarget');
  if (preloadMeta && (preloadMeta.total as number) > 0) {
    clearManagedTimer('preloadUiWatchdog');
    setManagedTimer(
      'preloadUiWatchdog',
      () => {
        showLoader(false, undefined, PRELOAD_RECEIVE_LOADER_ID);
      },
      PRELOAD_RECEIVE_DEADLINE_MS.loaderAfterProgress,
    );
  }

  // Finalize if all chunks received (in-chunk finalization)
  if (isComplete && !session.finalized) {
    log.debug(`[Preload] All chunks received (${nextChunkPtr}/${totalExpected}). Finalizing...`);
    postCommand({
      command: 'STORAGE_END',
      queueItemId: updatedSession.queueItemId,
      filename: updatedSession.name,
      isPreload: true,
      sessionId: validateSessionId(sessionId),
      totalSize: fileSize,
      total: updatedSession.total,
    });
    preloadReorderBuffer.delete(sessionId); // Prevent memory leak
  }
}

function handlePreloadChunk(data: Record<string, unknown>, conn?: DataConnection): void {
  if (!isHostBroadcast(conn)) return;

  // Exact session identity is mandatory on every preload chunk.
  const sid = data.sessionId as number;
  // Repeat the protocol guard at the sink before keying reorder/session maps.
  if (!Number.isSafeInteger(sid) || sid <= 0) return;
  const queueItemId = typeof data.queueItemId === 'string' ? data.queueItemId : '';
  if (!queueItemId) return;
  if (isGuestR2FileDelivery(queueItemId, sid)) return;
  if (isRemoteGuest() && !isGuestDirectFileDelivery(queueItemId, sid)) return;

  // We intentionally DO NOT drop chunks for sid < latestPreloadSessionId.
  // This allows "stale" preloads (like a late-joiner's unicastPreload that
  // got superseded by a track advance) to finish naturally and be promoted
  // to the current track without forcing a 0% recovery restart.

  // Only an admitted session takes bytes. PRELOAD_START travels on the
  // ordered bulk lane ahead of its chunks (8.11.23, #410), so a chunk without
  // its session belongs to a START that was skipped or ignored (including one
  // for a queue item this guest does not know yet, or one dropped before the
  // queue-authority baseline), to an evicted session, or to an older host
  // whose control-lane START it overtook.
  const session = getState('preload.sessionState').get(sid);
  if (!session || session.queueItemId !== queueItemId) return;

  // If session state is marked skipped/finalized, ignore
  if (session.skipped || session.finalized) return;

  // Overlapping bootstrap/broadcast lanes may repeat an already-stored
  // prefix. It cannot advance the drain pointer and must not accumulate a
  // second encoded copy in the reorder buffer until transfer completion.
  if ((data.chunkIndex as number) < session.nextExpectedChunk) return;

  // Bounds check: drop chunks beyond the advertised total.
  if (session.total > 0 && (data.chunkIndex as number) >= session.total) {
    log.warn(`[Preload] Out-of-bounds chunk index ${data.chunkIndex} (total: ${session.total})`);
    return;
  }

  // Buffer the chunk in the reorder map
  if (!preloadReorderBuffer.has(sid)) preloadReorderBuffer.set(sid, new Map());
  const sessionBuffer = preloadReorderBuffer.get(sid)!;

  // Clone data before storing to avoid detached ArrayBuffer issues
  sessionBuffer.set(data.chunkIndex as number, new Uint8Array(data.chunk as Uint8Array));

  // Drain the reorder buffer sequentially
  drainPreloadReorderBuffer(sid);
}

function handlePreloadEnd(data: Record<string, unknown>, conn?: DataConnection): void {
  if (!isHostBroadcast(conn)) return;

  const sid = data.sessionId as number;
  if (!Number.isSafeInteger(sid) || sid <= 0) return;
  const queueItemId = typeof data.queueItemId === 'string' ? data.queueItemId : '';
  if (!queueItemId) return;

  const sessionState = getState('preload.sessionState');
  const session = sessionState.get(sid);
  if (!session || session.skipped || session.queueItemId !== queueItemId) return;

  // Dispatch every buffered STORAGE_WRITE before STORAGE_END.
  drainPreloadReorderBuffer(sid);

  // Re-read session after drain (drain may have updated it via immutable setState)
  const freshSession = getState('preload.sessionState').get(sid);
  if (!freshSession) return;

  // Only finalize if not already finalized by in-chunk detection (drain may have done it)
  if (!freshSession.finalized) {
    const allReceived = freshSession.total > 0 && freshSession.progress >= freshSession.total;
    if (allReceived) {
      // All chunks drained — safe to send STORAGE_END
      const finalizedSession = { ...freshSession, finalized: true };
      const updatedSessionState = new Map(getState('preload.sessionState'));
      updatedSessionState.set(sid, finalizedSession);
      setState('preload.sessionState', updatedSessionState);

      postCommand({
        command: 'STORAGE_END',
        queueItemId: freshSession.queueItemId,
        filename: freshSession.name,
        isPreload: true,
        sessionId: validateSessionId(sid),
        totalSize: freshSession.size,
        total: freshSession.total,
      });
    } else {
      // Some chunks still missing — let future handlePreloadChunk → drain finalize it.
      // This prevents premature STORAGE_END when network reordering causes late chunk arrival.
      log.debug(
        `[Preload] END received but ${freshSession.progress}/${freshSession.total}. Deferring STORAGE_END`,
      );

      // Older senders put END on the control channel, where it can overtake
      // a healthy bulk tail. Keep the existing admission/progress watchdog as
      // the sole stall deadline: START grants 30 s, accepted contiguous bytes
      // grant 15 s, and parked preloads can yield to advancing current bytes.
      // END (including duplicates) is not progress and must neither shorten
      // that deadline nor extend a stalled session's RAM residency.
    }
  }

  // Cleanup reorder buffer only if finalized (otherwise chunks may still arrive)
  if (getState('preload.sessionState').get(sid)?.finalized) {
    preloadReorderBuffer.delete(sid);
  }

  log.debug(
    `[Preload] End: ${freshSession.name} (${freshSession.progress}/${freshSession.total} chunks)`,
  );

  // PRELOAD_ACK is sent only after storage confirms the finalized file.

  bus.emit('storage:preload-ready', queueItemId);
}

/**
 * Tear down a preload session aborted mid-stream by the host.
 *
 * Host scope disposal is local, so this message releases the receiver's
 * partial session, reorder buffer, and RAM slot. Missing, finalized, and
 * already-skipped sessions are idempotent no-ops; late chunks are dropped by
 * the skipped-session guard.
 */
function handlePreloadAbort(data: Record<string, unknown>, conn?: DataConnection): void {
  if (!isHostBroadcast(conn)) return;

  const sid = data.sessionId as number;
  if (!Number.isSafeInteger(sid) || sid <= 0) return;
  const queueItemId = typeof data.queueItemId === 'string' ? data.queueItemId : '';
  if (!queueItemId) return;

  const sessionState = getState('preload.sessionState');
  const session = sessionState.get(sid);
  if (session && session.queueItemId !== queueItemId) return;

  // Cancel the receive watchdog. Idempotent (no-op if absent).
  clearManagedTimer(`preload-admission-watchdog-${sid}`);

  // Drop any reorder buffer entries for this sid — they would otherwise
  // wait forever for chunks that aren't coming. Idempotent.
  preloadReorderBuffer.delete(sid);

  if (!session || session.finalized || session.skipped) {
    log.debug(
      `[Preload] Abort received for sid ${sid}: session ${
        !session ? 'absent' : session.finalized ? 'finalized' : 'skipped'
      }, no teardown needed`,
    );
    return;
  }

  log.debug(`[Preload] Abort: tearing down sid ${sid} (${session.name})`);

  // Mark skipped so cleanupStalePreloadSessions can evict on the next
  // PRELOAD_START, and so any in-flight chunks for this sid are dropped
  // by the existing skipped guard.
  const updated = new Map(sessionState);
  updated.set(sid, { ...session, skipped: true });
  setState('preload.sessionState', updated);

  // Release the RAM preload slot for this sid. Do not use
  // STORAGE_END here — that path posts STORAGE_FILE_READY which would push a
  // partial resident through the storage:preload-file-ready handler.
  // STORAGE_RESET_SESSION only releases the lock and removes the slot.
  if (session.name) {
    postCommand({
      command: 'STORAGE_RESET_SESSION',
      isPreload: true,
      sessionId: validateSessionId(sid),
    });
  }

  // Hide the preparing-next loader if it was showing for THIS preload.
  const preloadMeta = getState('preload.activeTarget');
  if (preloadMeta?.queueItemId === queueItemId && (preloadMeta.sessionId as number) === sid) {
    showLoader(false, undefined, PRELOAD_RECEIVE_LOADER_ID);
  }
}

function handlePreloadAck(data: Record<string, unknown>, conn: DataConnection): void {
  const hostConn = getState('network.hostConn');
  if (hostConn) return; // Guest ignores

  const connectedPeers = getState('network.connectedPeers');
  const p = connectedPeers.find((x) => x.id === conn.peer);
  const queueItemId = typeof data.queueItemId === 'string' ? data.queueItemId : '';
  const sessionId = Number(data.sessionId);
  if (!p || !queueItemId || !Number.isSafeInteger(sessionId) || sessionId <= 0) return;
  completeHeldFileTransfer(conn, queueItemId, sessionId);
  const ready = getState('preload.ready');
  if (ready?.queueItemId === queueItemId && ready.sessionId === sessionId) {
    const preloadedQueueItemIds = p.preloadedQueueItemIds as Set<string>;
    if (preloadedQueueItemIds) {
      if (preloadedQueueItemIds.has(queueItemId)) return;
      // Immutable update: new Set → new peer → new array → setState
      const updatedSet = new Set(preloadedQueueItemIds);
      updatedSet.add(queueItemId);
      const updatedPeers = connectedPeers.map((x) =>
        x.id === conn.peer ? { ...x, preloadedQueueItemIds: updatedSet } : x,
      );
      setState('network.connectedPeers', updatedPeers);
      log.debug(`[Host] Marked queue item ${queueItemId} as CACHED for peer ${p.label}`);
    }
  }
}

function handlePlayPreloaded(data: Record<string, unknown>, conn?: DataConnection): void {
  if (!isHostBroadcast(conn)) return;

  if (isSystemAudioOwner()) {
    _awaitedPreloadIdentity = null;
    log.debug('[Preload] Ignoring PLAY_PRELOADED - system audio mode active');
    return;
  }

  const queueItemId = typeof data.queueItemId === 'string' ? data.queueItemId : '';
  const name = (data.name as string) || '';
  const playlist = getState('playlist.items') || [];
  const indexHint = playlist.findIndex((item) => item.queueItemId === queueItemId);
  if (!queueItemId || indexHint < 0) return;

  if (isTrackFailed(getTrackKeyFromItem(playlist[indexHint]))) {
    _awaitedPreloadIdentity = null;
    _activePlayPreloadedQueueItemId = undefined;
    bus.emit('player:unavailable-file-selected', queueItemId);
    return;
  }

  // Dedup: ignore duplicate commands for same track
  if (_activePlayPreloadedQueueItemId === queueItemId) {
    log.debug(`[PlayPreloaded] Already processing ${queueItemId}, ignoring duplicate`);
    return;
  }

  _activePlayPreloadedQueueItemId = queueItemId;
  _missingPreloadTarget = null;
  // Only a new FILE_PREPARE waits for main-lane bytes again.
  clearManagedTimer('prepareWatchdog');
  supersedeEarlierMainTransfers(queueItemId);
  bus.emit('player:stop-all-media');
  setState('playlist.currentQueueItemId', queueItemId);

  // Update metadata for UI title display
  if (playlist[indexHint]) {
    setPlaybackTrackMeta(playlist[indexHint]);
  }

  // PLAY_PRELOADED supplies the target slot; the exact PRELOAD_START session
  // supplies byte identity. A filename may veto inconsistent metadata, but it
  // never selects bytes by itself.
  const ready = getState('preload.ready');
  const readyIdentity = identityFromMeta(ready);
  const isMatch = !!ready && readyIdentity?.queueItemId === queueItemId;

  if (isMatch) {
    _awaitedPreloadIdentity = readyIdentity;
    // Preloaded file available — activate it directly via playback module
    log.debug('[Guest] Using preloaded file for queue item', queueItemId);
    // Lifecycle: blob is ready in memory → promote to DECODING.
    // The subsequent loadPreloadedTrack flow will emit DECODE_SUCCESS on completion.
    transition({ type: 'PLAY_PRELOADED', variant: 'blob-ready', queueItemId, name });
    setPendingRecoveryTarget({ queueItemId, indexHint, name });
    bus.emit('storage:use-preloaded', queueItemId, name, readyIdentity.sessionId);
    _activePlayPreloadedQueueItemId = undefined;

    return;
  }

  // Check if preload download is still in progress for this track
  const sessionState = getState('preload.sessionState');
  let downloadingIdentity: PreloadIdentity | null = null;
  for (const [sid, session] of sessionState) {
    if (session.skipped || session.finalized || session.queueItemId !== queueItemId) continue;
    const candidate = createPreloadIdentity(sid, session.queueItemId);
    if (!candidate) continue;
    if (!downloadingIdentity || candidate.sessionId > downloadingIdentity.sessionId) {
      downloadingIdentity = candidate;
    }
  }

  // An in-progress matching preload enters AWAITING_PRELOAD. Its watchdog
  // monitors progress, and storage:preload-file-ready re-enters this path once
  // the serialized transfer finalizes.
  if (downloadingIdentity) {
    _awaitedPreloadIdentity = downloadingIdentity;
    // Lifecycle: enter AWAITING_PRELOAD. A subsequent
    // PLAY arrival in this state must NOT fire stale-audio-recovery — that
    // logic is gated in playback.ts::handlePlay on the lifecycle check.
    transition({ type: 'PLAY_PRELOADED', variant: 'blob-waiting', queueItemId, name });
    setPendingRecoveryTarget({ queueItemId, indexHint, name });
    const session = sessionState.get(downloadingIdentity.sessionId)!;
    showPreloadProgress(
      session.total > 0 ? Math.round((session.progress / session.total) * 100) : 0,
      true,
    );
    bus.emit('storage:use-preloaded', queueItemId, name, downloadingIdentity.sessionId);
    _activePlayPreloadedQueueItemId = undefined;

    return;
  }

  _awaitedPreloadIdentity = null;

  // Remote guest fork — PLAY_PRELOADED was the only host→guest track-change
  // message without one. No P2P bytes will arrive (remote guests are excluded
  // from preload sessions), and the REQUEST_DATA_RECOVERY below is silently
  // dropped by the host's unicast transport guard for remote peers: with R2
  // configured the incoming descriptor self-heals the detour, but without it
  // the loader spun forever. Mirror handlePlayMsg's remote branch instead;
  // prepareRemoteShareWait owns the lifecycle transition.
  const isR2Delivery = isGuestR2FileDelivery(queueItemId);
  // A link that has just recovered has no route label for a moment. The host
  // sends no shared file to a guest it still serves directly, so wait for the
  // label as PLAY does. A shared file that is already coming needs no label.
  const isRouteUnknown = !isR2Delivery && getState('network.connectionType') === 'unknown';
  const isSharedPreloadComing = (): boolean =>
    shouldWaitForRemoteShare() && promoteRemotePreloadWait(queueItemId, name);
  if (isRouteUnknown ? isSharedPreloadComing() : isR2Delivery || isRemoteGuest()) {
    _activePlayPreloadedQueueItemId = undefined;
    if (!isRouteUnknown) waitForRemotePlayPreloaded(queueItemId, name);
    return;
  }

  // Fallback: no preloaded file available — request from host
  log.warn(`[Guest] No preloaded file for queue item ${queueItemId}. Requesting from Host.`);
  // No preload session exists for this track. Enter DOWNLOADING (fresh) via
  // the recovery fallback. shouldSkipIncomingFile() returns false naturally
  // once lifecycle = DOWNLOADING. The actual REQUEST_DATA_RECOVERY fires
  // below after a small jitter.
  transition({ type: 'PLAY_PRELOADED', variant: 'no-session', queueItemId, name });
  _activePlayPreloadedQueueItemId = undefined;

  setPendingRecoveryTarget({ queueItemId, indexHint, name });

  const hostConn = getState('network.hostConn');
  if (!hostConn) return;
  const target: MissingPreloadTarget = {
    hostConn,
    queueItemId,
    name: name || playlist[indexHint]?.name || '',
    receiveSessionId: getState('transfer.localSessionId'),
  };
  _missingPreloadTarget = target;
  if (!isRouteUnknown) {
    requestMissingPreload(target);
    return;
  }
  requestMissingPreloadOnceRouted(target).catch((error: unknown) => {
    log.warn('[Preload] The route check of the selected track failed', error);
  });
}

function waitForRemotePlayPreloaded(queueItemId: string, name: string): void {
  if (shouldWaitForRemoteShare()) {
    if (promoteRemotePreloadWait(queueItemId, name)) {
      log.info('[Guest] Promoted in-flight remote preload without restarting');
      return;
    }
    const playlist = getState('playlist.items') || [];
    const indexHint = playlist.findIndex((item) => item.queueItemId === queueItemId);
    setPendingRecoveryTarget({ queueItemId, indexHint, name });
    const localSid = Number(getState('transfer.localSessionId')) || 0;
    const currentSid = Number(getState('transfer.currentSessionId')) || 0;
    prepareRemoteShareWait(
      queueItemId,
      name || ((playlist[indexHint]?.name as string) ?? ''),
      localSid > 0 ? localSid : currentSid,
    );
    log.info('[Guest] Remote guest: waiting for remote share descriptor (play-preloaded)');
    return;
  }
  showLoader(false);
  showToast(t('transfer.recovery_failed'));
  log.info('[Guest] Remote guest: remote share unavailable (play-preloaded)');
}

async function requestMissingPreloadOnceRouted(target: MissingPreloadTarget): Promise<void> {
  const loaderId = `preload-route-check-${target.queueItemId}`;
  showLoader(true, t('transfer.check_conn_type'), loaderId);
  const awaited = await waitForGuestConnectionType(GUEST_FILE_ROUTE_WAIT_TIMEOUT_MS);
  showLoader(false, undefined, loaderId);
  if (!isMissingPreloadTargetCurrent(target)) return;
  // The wait answers remote at its deadline; a label that came since wins.
  const label = getState('network.connectionType');
  if ((label === 'unknown' ? awaited : label) === 'remote') {
    _missingPreloadTarget = null;
    waitForRemotePlayPreloaded(target.queueItemId, target.name);
    return;
  }
  requestMissingPreload(target);
}

function requestMissingPreload(target: MissingPreloadTarget): void {
  const { hostConn, queueItemId, name } = target;
  showLoader(true, t('transfer.file_requesting'));
  // Short jitter to avoid thundering herd, but not too long to cause stale track
  const jitter = Math.random() * 300 + 50;
  setManagedTimer(
    'preload-recovery-jitter',
    () => {
      // The delayed intent belongs to this exact host and receive owner.
      // Check before a late cache hit or any successor loading UI is touched.
      if (!isMissingPreloadTargetCurrent(target)) return;
      // A preload received before the selection can publish its Blob only now.
      const nowReady = getState('preload.ready');
      const nowIdentity = identityFromMeta(nowReady);
      if (nowReady && nowIdentity?.queueItemId === queueItemId) {
        _missingPreloadTarget = null;
        _awaitedPreloadIdentity = nowIdentity;
        log.debug('[Guest] Preload arrived during jitter wait! Using it.');
        transition({ type: 'PLAY_PRELOADED', variant: 'blob-ready', queueItemId, name });
        bus.emit('storage:use-preloaded', queueItemId, name, nowIdentity.sessionId);
        return;
      }

      if (!hostConn.open) return;
      const owner = beginFileRequest(hostConn, queueItemId);
      if (
        sendFileRequest(owner, {
          type: MSG.REQUEST_DATA_RECOVERY,
          nextChunk: 0,
          fileName: name,
        })
      ) {
        log.debug('[Guest] Requested file recovery from Host for:', name);
      }
    },
    jitter,
  );
}

// ─── Debug: Memory Stats ────────────────────────────────────────────
//
// Exposes module-local reorder buffer footprint for `/debug memory`. Walks
// the nested Map<sid, Map<chunkIndex, Uint8Array>> to sum chunk byteLengths.
// Hot-path safe: only called from chat command handler, not from the
// receive pipeline.

export function getPreloadMemoryStats(): {
  reorderSessions: number;
  reorderChunks: number;
  reorderBytes: number;
  latestSessionId: number;
} {
  let chunks = 0;
  let bytes = 0;
  for (const sessionBuf of preloadReorderBuffer.values()) {
    chunks += sessionBuf.size;
    for (const chunk of sessionBuf.values()) {
      bytes += chunk.byteLength;
    }
  }
  return {
    reorderSessions: preloadReorderBuffer.size,
    reorderChunks: chunks,
    reorderBytes: bytes,
    latestSessionId: latestPreloadSessionId,
  };
}

// ─── Register Handlers ──────────────────────────────────────────────

export function initPreload(): void {
  let observedProHostConn = getState('network.hostConn');
  const initialRoomContext = getState('room.context');
  let observedProRoomId = initialRoomContext.kind === 'pro' ? initialRoomContext.roomId : null;
  registerInboundRateLimitExemptionGuard(MSG.PRELOAD_CHUNK, isActiveHostPreloadChunkForRateLimit);
  registerHandlers({
    [MSG.PRELOAD_START]: handlePreloadStart,
    [MSG.PRELOAD_CHUNK]: handlePreloadChunk,
    [MSG.PRELOAD_END]: handlePreloadEnd,
    [MSG.PRELOAD_ABORT]: handlePreloadAbort,
    [MSG.PRELOAD_ACK]: handlePreloadAck,
    [MSG.PLAY_PRELOADED]: handlePlayPreloaded,
  });

  bus.on('network:peer-disconnected', releaseBulkLanes);
  bus.on('network:peer-connection-replaced', releaseBulkLanes);
  bus.on('network:peer-ice-recovered', resumeBulkLanes);
  bus.on('orchestrator:peer-evaluated', startMissedBulkLanes);
  bus.on('state:playback.mode', startHeldFileTransfers);

  // Handle preload file ready from storage (bridged from storage:file-ready via playback.ts)
  bus.on(
    'storage:preload-file-ready',
    async (filename: string, sessionId: number, queueItemId: string) => {
      try {
        log.debug(`[Preload] preload ready: ${filename} (SID: ${sessionId})`);

        // Resolve the completion through its transfer session. Filename is not
        // identity: separate playlist entries may have the same name, and a
        // newer same-name preload may already own preloadByName by the time this
        // asynchronous completion runs.
        const sessionForFile = getState('preload.sessionState').get(sessionId);
        const preloadMeta = getState('preload.activeTarget');
        const currentMetaMatchesSession =
          Number(preloadMeta?.sessionId) === sessionId && preloadMeta?.queueItemId === queueItemId;
        const identityMeta = sessionForFile
          ? sessionForFile.queueItemId === queueItemId
            ? { ...sessionForFile, sessionId }
            : null
          : currentMetaMatchesSession
            ? preloadMeta
            : null;

        const completionIdentity = createPreloadIdentity(sessionId, queueItemId);
        if (
          !identityMeta ||
          !completionIdentity ||
          identityMeta.queueItemId !== queueItemId ||
          identityMeta.name !== filename
        ) {
          log.debug(
            `[Preload] Ignoring completion without exact session identity: filename=${filename}, sid=${sessionId}`,
          );
          postCommand({ command: 'STORAGE_RESET_SESSION', isPreload: true, sessionId });
          return;
        }

        if (!isPreloadCompletionPublishable(completionIdentity)) {
          log.debug(
            `[Preload] Ignoring stale preload completion: SID ${sessionId}, qid=${queueItemId}`,
          );
          postCommand({ command: 'STORAGE_RESET_SESSION', isPreload: true, sessionId });
          return;
        }
        if (sessionId < latestPreloadSessionId) {
          log.info(
            `[Preload] Accepting older preload completion for exact awaited tuple qid=${queueItemId}, sid=${sessionId}`,
          );
        }

        const file = await readStoredFile(queueItemId, filename, true, sessionId);
        if (!file) {
          log.error('[Preload] Failed to read preload file:', filename);
          postCommand({ command: 'STORAGE_RESET_SESSION', isPreload: true, sessionId });
          return;
        }

        // RAM reads yield to the microtask queue. A same-qid replacement may
        // have rebound the awaited tuple while the exact old slot was being
        // wrapped as a File; revalidate before publishing any state or ACK.
        if (!isPreloadCompletionPublishable(completionIdentity)) {
          log.debug(
            `[Preload] Completion superseded during storage read: SID ${sessionId}, qid=${queueItemId}`,
          );
          postCommand({ command: 'STORAGE_RESET_SESSION', isPreload: true, sessionId });
          return;
        }

        const indexHint = getState('playlist.items').findIndex(
          (item) => item.queueItemId === queueItemId,
        );
        if (indexHint < 0) {
          postCommand({ command: 'STORAGE_RESET_SESSION', isPreload: true, sessionId });
          return;
        }

        if (!retainStoredFileAdmission(queueItemId, filename, true, sessionId, file)) {
          log.warn(
            `[Preload] Finalized file has no matching admission: filename=${filename}, sid=${sessionId}`,
          );
          postCommand({ command: 'STORAGE_RESET_SESSION', isPreload: true, sessionId });
          return;
        }

        // Blob + identity publish atomically. Positional metadata is a fresh hint
        // derived from queueItemId after the asynchronous RAM read.
        const readyEntry = {
          queueItemId,
          sessionId,
          indexHint,
          name: filename,
          mime: identityMeta.mime || file.type || '',
          size: file.size,
          ...(identityMeta.objectId ? { objectId: identityMeta.objectId } : {}),
          blob: file,
        };
        const shouldActivate = isExactAwaitedPreload(completionIdentity);
        const ownsPreloadSnapshot = isCurrentPreloadSnapshot(completionIdentity);
        const awaitedHandoff = shouldActivate && !ownsPreloadSnapshot;
        if (!awaitedHandoff) {
          setState('preload.nextQueueItemId', queueItemId);
          setState('preload.ready', readyEntry);
        }
        const currentHostConn = getState('network.hostConn');
        if (currentHostConn && completeFileRequest(currentHostConn, queueItemId, sessionId)) {
          clearManagedTimer('fileWaitTimeout');
        }

        // Send PRELOAD_ACK to host now that storage file is confirmed ready
        if (indexHint >= 0) {
          const ackSent = getState('preload.ackSent') as ReadonlyMap<string, number>;
          if (ackSent.get(queueItemId) !== sessionId) {
            const updatedAckSent = new Map(ackSent);
            updatedAckSent.set(queueItemId, sessionId);
            setState('preload.ackSent', updatedAckSent);
            if (sendToHost({ type: MSG.PRELOAD_ACK, queueItemId, sessionId })) {
              log.debug(`[Guest] Sent PRELOAD_ACK for ${queueItemId} sid=${sessionId}`);
            }
          }
        }

        // Hide preload loader (background preload complete)
        if (ownsPreloadSnapshot) showLoader(false, undefined, PRELOAD_RECEIVE_LOADER_ID);

        // If guest was waiting for this preloaded file, trigger playback.
        // Lifecycle is authoritative for the wait gate; pendingRecoveryTarget
        // confirms the exact queue item and session match.
        if (shouldActivate) {
          log.debug('[Preload] Guest was waiting for this track. Playing now.');
          // Lifecycle: the blob we were AWAITING_PRELOAD for
          // is now assembled → promote to DECODING. No-op if we're in any other
          // state (e.g. background preload for next track while currently PLAYING).
          transition({ type: 'PRELOAD_FILE_READY', queueItemId });
          bus.emit(
            'storage:use-preloaded',
            queueItemId,
            filename,
            completionIdentity.sessionId,
            awaitedHandoff ? readyEntry : undefined,
          );
          if (samePreloadIdentity(_awaitedPreloadIdentity, completionIdentity)) {
            _awaitedPreloadIdentity = null;
          }
        }
      } catch (e) {
        log.error('[Preload] preload-file-ready handler failed:', e);
      }
    },
  );

  // Handle preload-ready notification (emitted after PRELOAD_END)
  bus.on('storage:preload-ready', (queueItemId: string) => {
    log.debug(`[Preload] Preload ready for queue item: ${queueItemId}`);
    // This signals the preload chain is complete.
    // The actual file finalization is handled by storage:file-ready → storage:preload-file-ready
  });

  bus.on('state:playback.pendingRecoveryTarget', () => {
    const awaited = _awaitedPreloadIdentity;
    if (!awaited) return;
    const target = getState('playback.pendingRecoveryTarget');
    if (target?.queueItemId !== awaited.queueItemId) {
      _awaitedPreloadIdentity = null;
    }
  });

  bus.on('state:playlist.currentQueueItemId', (queueItemId: unknown) => {
    if (_awaitedPreloadIdentity && queueItemId !== _awaitedPreloadIdentity.queueItemId) {
      _awaitedPreloadIdentity = null;
    }
  });

  bus.on('state:network.hostConn', (nextConnection: unknown) => {
    const next = (nextConnection as DataConnection | null) ?? null;
    const previous = observedProHostConn;
    observedProHostConn = next;
    if (next === previous || getState('room.context').kind !== 'pro') return;

    // A Standard-room host connection can outlive a switch to a PRO room
    // context. Its replacement or removal discards the prior preload SID so a
    // late callback from that connection cannot override a new
    // participant-local preload.
    cancelProRoomPlaylistFilePreload();
    _proRoomPreloadOwner = null;
    resetPreloadReceiveAuthority();
    if (!next) schedulePreload(0);
  });

  bus.on('state:room.context', () => {
    const context = getState('room.context');
    const nextProRoomId = context.kind === 'pro' ? context.roomId : null;
    const enteredProRoom = !!nextProRoomId && nextProRoomId !== observedProRoomId;
    observedProRoomId = nextProRoomId;
    if (context.kind !== 'pro') return;
    // Reset room-scoped preload ownership when entering another persistent room.
    if (enteredProRoom) {
      cancelProRoomPlaylistFilePreload();
      _proRoomPreloadOwner = null;
      resetPreloadReceiveAuthority();
      if (!getState('network.hostConn')) schedulePreload(0);
      return;
    }
    // Every PRO endpoint independently fetches the next immutable R2 object.
    if (!getState('network.hostConn')) schedulePreload(0);
  });

  // Clean up module-local variables when the session is left
  bus.on('state:network.sessionCode', () => {
    // Preload SIDs, reorder buffers, and transfer scopes belong to exactly one
    // room. Reset on every actual room-code change, including A -> B without
    // an intermediate empty value.
    cancelProRoomPlaylistFilePreload();
    _proRoomPreloadOwner = null;
    resetPreloadReceiveAuthority();
  });

  log.info('[Preload] Handlers registered');
}
