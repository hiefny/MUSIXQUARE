/**
 * MUSIXQUARE — File Transfer: Send Side
 *
 * broadcastFile (host → all peers) and unicastFile (host → single peer).
 */

import { log } from '../core/log.ts';
import { getState, setState } from '../core/state.ts';
import { MSG, CHUNK_SIZE, DELAY } from '../core/constants.ts';
import { delay, setManagedTimer, clearManagedTimer, yieldToPage } from '../core/timers.ts';
import { filterEligiblePeers, canSendFileTo, safeSend } from '../network/peer.ts';
import { SessionScope } from '../core/session-scope.ts';
import {
  pumpChunksToPeers,
  isPeerConnectionCurrent,
  isBulkTransferWritablePeer,
} from './chunk-pump.ts';
import type { ConnectedPeer, DataConnection, AnyProtocolMsg } from '../types/index.ts';
import { t } from '../i18n/index.ts';
import { showToast } from '../ui/toast.ts';
import { isExternalOwner } from '../player/ownership.ts';
import {
  freezeFileDeliveryMode,
  isConnectionFileDeliveryPending,
  isR2DeliveryRefused,
  resolvePeerFileDelivery,
} from '../share/file-delivery-policy.ts';
import {
  BULK_LOCAL_BUFFER_LIMIT_BYTES,
  BULK_UNICAST_STALL_TIMEOUT_MS,
  hasTransferCapacity,
  waitForTransferCapacity,
} from './transfer-backpressure.ts';

// ─── Send-side Module State ──────────────────────────────────────────

/** Per-peer unicast abort controls (key: peerId) */
const _activeUnicasts = new Map<string, SessionScope>();

/** Broadcast-level scope for cancellation */
let _broadcastScope: SessionScope | null = null;
let _broadcastGeneration = 0;

type PeerTransferKind = 'broadcast' | 'unicast';

interface PeerTransferOwner {
  readonly kind: PeerTransferKind;
  readonly conn: DataConnection;
  readonly queueItemId: string;
  readonly sessionId: number;
  readonly scope: SessionScope;
  status: 'active' | 'complete';
}

/**
 * Exact per-connection ownership for the active file lane.
 *
 * A late guest can become eligible while the debounced room broadcast is
 * starting. Without a shared lane, the broadcast and the peer bootstrap both
 * emit FILE_START/chunks for the same occurrence and reset the receiver in
 * the middle of its stream. Completed owners intentionally remain registered
 * until the occurrence, connection, or room is superseded so a later
 * bootstrap cannot replay the same bytes. Explicit recovery is allowed to
 * take the lane over.
 */
const _peerTransferOwners = new Map<string, PeerTransferOwner>();

/** A unicast awaiting its transport guard, with the identity it froze first. */
interface PreparingUnicast {
  readonly conn: DataConnection;
  readonly queueItemId: string;
  readonly sessionId: number;
  readonly isCurrent: () => boolean;
}
const _preparingUnicasts = new Set<PreparingUnicast>();

function isExactPeerTransfer(
  owner: PeerTransferOwner,
  conn: DataConnection,
  queueItemId: string,
  sessionId: number,
): boolean {
  return owner.conn === conn && owner.queueItemId === queueItemId && owner.sessionId === sessionId;
}

function ownsPeerTransfer(peerId: string, owner: PeerTransferOwner): boolean {
  return _peerTransferOwners.get(peerId) === owner;
}

function disposeSupersededUnicast(peerId: string, owner: PeerTransferOwner): void {
  if (owner.kind !== 'unicast' || owner.status !== 'active') return;
  owner.scope.dispose();
  if (_activeUnicasts.get(peerId) === owner.scope) {
    _activeUnicasts.delete(peerId);
  }
}

function claimBroadcastPeer(
  conn: DataConnection,
  queueItemId: string,
  sessionId: number,
  scope: SessionScope,
): PeerTransferOwner | null {
  const peerId = conn.peer;
  const existing = _peerTransferOwners.get(peerId);

  // First owner wins for the exact stream. This covers both an active
  // bootstrap and one that completed during the 300 ms broadcast debounce.
  if (existing && isExactPeerTransfer(existing, conn, queueItemId, sessionId)) return null;

  if (existing) disposeSupersededUnicast(peerId, existing);
  const owner: PeerTransferOwner = {
    kind: 'broadcast',
    conn,
    queueItemId,
    sessionId,
    scope,
    status: 'active',
  };
  _peerTransferOwners.set(peerId, owner);
  return owner;
}

/**
 * This receiver reported that it already holds the current file, so the room
 * broadcast and a late bootstrap leave it out. Its own file request still
 * replaces this owner. A lane that already streams the file goes on.
 */
export function completeHeldFileTransfer(
  conn: DataConnection,
  queueItemId: string,
  sessionId: number,
): void {
  if (
    getState('playlist.currentQueueItemId') !== queueItemId ||
    getState('transfer.currentSessionId') !== sessionId ||
    !isPeerConnectionCurrent(conn.peer, conn)
  )
    return;
  const existing = _peerTransferOwners.get(conn.peer);
  if (existing && isExactPeerTransfer(existing, conn, queueItemId, sessionId)) return;
  if (existing) disposeSupersededUnicast(conn.peer, existing);
  const scope = new SessionScope();
  scope.dispose();
  _peerTransferOwners.set(conn.peer, {
    kind: 'unicast',
    conn,
    queueItemId,
    sessionId,
    scope,
    status: 'complete',
  });
}

/** Whether this receiver already got or holds this exact file. */
export function isFileHeldByPeer(
  conn: DataConnection,
  queueItemId: string,
  sessionId: number,
): boolean {
  const owner = _peerTransferOwners.get(conn.peer);
  return owner?.status === 'complete' && isExactPeerTransfer(owner, conn, queueItemId, sessionId);
}

/** This receiver asks for the file, so it no longer holds the one it reported. */
export function forgetHeldFile(conn: DataConnection, queueItemId: string, sessionId: number): void {
  if (isFileHeldByPeer(conn, queueItemId, sessionId)) _peerTransferOwners.delete(conn.peer);
}

/** Whether every connected receiver already got or holds this exact file. */
export function isFileHeldByEveryPeer(queueItemId: string, sessionId: number): boolean {
  return getState('network.connectedPeers').every(
    ({ conn, status }) =>
      status !== 'connected' || (!!conn && isFileHeldByPeer(conn, queueItemId, sessionId)),
  );
}

function releasePeerTransfer(peerId: string, owner: PeerTransferOwner): void {
  if (ownsPeerTransfer(peerId, owner)) _peerTransferOwners.delete(peerId);
}

/**
 * The broadcast of one tuple that a direct receiver missed, wholly or from
 * `nextChunk` on, because its link was interrupted or not classified again yet.
 * resumeMissedFileTransfer continues it once the link is back.
 */
interface MissedFileTransfer {
  readonly queueItemId: string;
  readonly sessionId: number;
  readonly nextChunk: number;
}
let _missedFileTransfers = new WeakMap<DataConnection, MissedFileTransfer>();

/** An established direct receiver that a new bulk stream has to leave out for now. */
export function isAwayDirectReceiver(peer: ConnectedPeer, sessionId: number): boolean {
  if (peer.status !== 'connected' || !peer.conn?.open || !peer.isDataTarget) return false;
  const delivery = resolvePeerFileDelivery(peer, sessionId);
  return (
    delivery === 'pending' || (delivery === 'direct-local' && !isBulkTransferWritablePeer(peer))
  );
}

/**
 * RO-18: continue what this exact connection missed of the current file. Every
 * frame sent before the interruption still arrives in order, so a stream cut in
 * the middle goes on at its next chunk as soon as the link is back. A receiver
 * that never got the header drops it while its own route is unclassified, so
 * that one waits until the host has published the route again (`routeKnown`).
 */
export async function resumeMissedFileTransfer(
  conn: DataConnection,
  routeKnown: boolean,
): Promise<void> {
  const missed = _missedFileTransfers.get(conn);
  if (!missed || (missed.nextChunk === 0 && !routeKnown) || isExternalOwner()) return;
  const peer = getState('network.connectedPeers').find((candidate) => candidate.conn === conn);
  if (
    !peer ||
    !isBulkTransferWritablePeer(peer) ||
    isConnectionFileDeliveryPending(conn, missed.sessionId)
  )
    return;
  _missedFileTransfers.delete(conn);
  const { queueItemId, sessionId } = missed;
  const resident = getState('files.current');
  if (!resident || resident.queueItemId !== queueItemId || resident.sessionId !== sessionId) return;
  // Bootstrap joins a lane that serves or served this tuple already, such as
  // the receiver's own file request.
  await unicastFile(conn, resident.blob, missed.nextChunk, sessionId, {
    queueItemId,
    purpose: 'bootstrap',
    isSourceCurrent: () => getState('files.current') === resident && !isExternalOwner(),
  });
}

/** Files whose lost source the host has heard about. */
const _reportedUnreadableFiles = new WeakSet<Blob>();

/**
 * A file that was deleted, moved, changed or unplugged rejects every read. The
 * host goes on playing its decoded copy, so it hears once per file that the
 * participants cannot get it.
 */
export function reportUnreadableFile(queueItemId: string): void {
  const resident = getState('files.current');
  if (
    !resident ||
    resident.queueItemId !== queueItemId ||
    getState('playlist.currentQueueItemId') !== queueItemId ||
    isExternalOwner() ||
    _reportedUnreadableFiles.has(resident.blob)
  )
    return;
  _reportedUnreadableFiles.add(resident.blob);
  showToast(t('transfer.source_unreadable'));
}

// Every lane holds its next send above BULK_LOCAL_BUFFER_LIMIT_BYTES. A broadcast
// excludes a peer stuck there as late as a unicast lane stops: receivers stream
// independently, and a short outage can end before ICE reports it.
const BROADCAST_BACKPRESSURE_TIMEOUT = BULK_UNICAST_STALL_TIMEOUT_MS;

// ─── Broadcast Debounce ──────────────────────────────────────────────

const BROADCAST_DEBOUNCE_KEY = 'broadcast-debounce';
const BROADCAST_DEBOUNCE_MS = 300;
interface PendingBroadcast {
  file: File;
  queueItemId: string;
  sessionId: number | null;
  prepareMsg?: AnyProtocolMsg;
}
let _pendingBroadcast: PendingBroadcast | null = null;
let _startingBroadcast: PendingBroadcast | null = null;

/** Per-receiver foreground priority, including work not yet past its debounce/ICE await. */
export function hasPendingCurrentFileTransfer(conn: DataConnection): boolean {
  if (!isPeerConnectionCurrent(conn.peer, conn)) return false;
  for (const pending of _preparingUnicasts) {
    if (pending.conn === conn && pending.isCurrent()) return true;
  }
  const queueItemId = getState('playlist.currentQueueItemId');
  const owner = _peerTransferOwners.get(conn.peer);
  if (
    owner?.conn === conn &&
    owner.queueItemId === queueItemId &&
    owner.status === 'active' &&
    !owner.scope.aborted
  )
    return true;
  const pending = _pendingBroadcast ?? _startingBroadcast;
  if (
    !pending ||
    pending.queueItemId !== queueItemId ||
    getState('files.current')?.blob !== pending.file
  )
    return false;
  if (
    owner?.status === 'complete' &&
    pending.sessionId !== null &&
    isExactPeerTransfer(owner, conn, queueItemId, pending.sessionId)
  )
    return false;
  const peer = getState('network.connectedPeers').find((peer) => peer.conn === conn);
  if (!peer) return false;
  // An unnumbered debounce has not frozen delivery yet. Do not allocate an
  // imagined future session just to query priority; its real sender decides.
  if (pending.sessionId === null) return peer.connectionType !== 'remote';
  const delivery = resolvePeerFileDelivery(peer, pending.sessionId);
  return delivery === 'direct-local' || delivery === 'pending';
}

/**
 * RO-18 tuple query: is the main lane preparing or streaming this exact
 * (connection, queueItemId, sessionId)? Preparing is a unicast still awaiting
 * its transport guard with a current source; a debounced or starting broadcast
 * has not chosen its peers yet. A completed owner is a fence, not a stream.
 * After ICE recovery a paused or restarted preload lane for the same tuple
 * yields to it (C5-12, P4-D10 A; resumeSuspendedPreloadLane and unicastPreload
 * in preload.ts).
 */
export function isMainLanePreparingOrActive(
  conn: DataConnection,
  queueItemId: string,
  sessionId: number,
): boolean {
  for (const pending of _preparingUnicasts) {
    if (
      pending.conn === conn &&
      pending.queueItemId === queueItemId &&
      pending.sessionId === sessionId &&
      pending.isCurrent()
    )
      return true;
  }
  const owner = _peerTransferOwners.get(conn.peer);
  return (
    !!owner &&
    isExactPeerTransfer(owner, conn, queueItemId, sessionId) &&
    owner.status === 'active' &&
    !owner.scope.aborted
  );
}

interface PendingBroadcastSuspension {
  readonly id: number;
}

let _nextPendingBroadcastSuspensionId = 0;
let _activePendingBroadcastSuspension: PendingBroadcastSuspension | null = null;

function armPendingBroadcastTimer(): void {
  setManagedTimer(
    BROADCAST_DEBOUNCE_KEY,
    () => {
      if (!_pendingBroadcast) return;
      const p = _pendingBroadcast;
      _pendingBroadcast = null;
      // Repeat the exact-session metadata before bytes for peers that joined
      // or resolved their route after selection. Existing receivers retain
      // their progress, a guest whose upload already failed must not start to
      // wait again, and only this settled track enters the chunk stream.
      if (p.prepareMsg) {
        sendFilePrepareByDelivery(p.prepareMsg, p.sessionId, { suppressSettled: true });
      }
      broadcastFile(p.file, p.queueItemId, p.sessionId).catch((e) =>
        log.error('[Host] broadcastFile (debounced) failed:', e),
      );
    },
    BROADCAST_DEBOUNCE_MS,
  );
}

/**
 * Coalesce byte publication so only the latest settled file and its optional
 * repeated FILE_PREPARE enter the ordered data channel. The
 * name-keyed timer and `_pendingBroadcast` must always describe the same call.
 */
export function broadcastFileDebounced(
  file: File,
  queueItemId: string,
  sessionId: number | null,
  prepareMsg?: AnyProtocolMsg,
): void {
  if (!queueItemId) return;
  if (sessionId !== null) freezeFileDeliveryMode(sessionId);
  _pendingBroadcast = { file, queueItemId, sessionId, prepareMsg };
  if (_activePendingBroadcastSuspension) {
    clearManagedTimer(BROADCAST_DEBOUNCE_KEY);
    return;
  }
  armPendingBroadcastTimer();
}

/**
 * Park the current debounce and any successor scheduled while an async media
 * transition is unresolved. A newer suspension supersedes the older token,
 * so a stale continuation cannot resume or discard its successor's payload.
 */
export function beginPendingBroadcastSuspension(): PendingBroadcastSuspension {
  const suspension = Object.freeze({ id: ++_nextPendingBroadcastSuspensionId });
  _activePendingBroadcastSuspension = suspension;
  clearManagedTimer(BROADCAST_DEBOUNCE_KEY);
  return suspension;
}

/** Resume only the latest still-current payload after a rejected transition. */
export function resumePendingBroadcastSuspension(suspension: PendingBroadcastSuspension): void {
  if (_activePendingBroadcastSuspension !== suspension) return;
  _activePendingBroadcastSuspension = null;
  if (!_pendingBroadcast) return;

  const { file, queueItemId } = _pendingBroadcast;
  if (
    getState('playlist.currentQueueItemId') !== queueItemId ||
    getState('files.current')?.blob !== file
  ) {
    _pendingBroadcast = null;
    return;
  }
  armPendingBroadcastTimer();
}

/** Discard the parked payload after the replacement media teardown commits. */
export function discardPendingBroadcastSuspension(suspension: PendingBroadcastSuspension): void {
  if (_activePendingBroadcastSuspension !== suspension) return;
  _activePendingBroadcastSuspension = null;
  cancelPendingBroadcast();
}

/**
 * FILE_PREPARE is control-plane metadata, but it also tells a local guest
 * whether bytes will follow on the data channel. Send a per-target copy so
 * only R2-routed peers enter the remote wait path.
 */
export function sendFilePrepareByDelivery(
  prepareMsg: AnyProtocolMsg,
  sessionId: number | null,
  options: { r2Only?: boolean; suppressSettled?: boolean; announcePending?: boolean } = {},
): void {
  if (sessionId === null || !Number.isSafeInteger(sessionId) || sessionId <= 0) return;
  freezeFileDeliveryMode(sessionId);
  const queueItemId =
    'queueItemId' in prepareMsg && typeof prepareMsg.queueItemId === 'string'
      ? prepareMsg.queueItemId
      : null;
  const peers = getState('network.connectedPeers') || [];
  for (const peer of peers) {
    const conn = peer.conn as DataConnection | null;
    if (peer.status !== 'connected' || !conn?.open) continue;
    const delivery = resolvePeerFileDelivery(peer, sessionId);
    if (delivery === 'pending') {
      // Selection is already authoritative even while ICE is unresolved.
      // Send only control metadata; byte delivery remains undecided and the
      // guest independently waits for classification before choosing its lane.
      if (options.announcePending && !options.r2Only) safeSend(conn, prepareMsg);
      continue;
    }
    // A valid frozen session routes every connected peer; fail closed otherwise.
    if (delivery === 'unsupported') continue;
    const useR2 = delivery === 'r2';
    if (options.r2Only && !useR2) continue;
    if (options.suppressSettled && useR2 && isR2DeliveryRefused(conn, sessionId)) continue;
    if (options.suppressSettled && !useR2 && queueItemId) {
      const owner = _peerTransferOwners.get(peer.id);
      if (owner && isExactPeerTransfer(owner, conn, queueItemId, sessionId)) continue;
    }
    const outbound = useR2 ? { ...prepareMsg, delivery: 'r2' as const } : prepareMsg;
    safeSend(conn, outbound);
  }
}

/**
 * Tell a recovery requester that the host has no file route for it, instead of
 * leaving it waiting forever for bytes that will never come.
 */
export function sendFileDeliveryUnavailable(
  conn: DataConnection,
  source: AnyProtocolMsg | Record<string, unknown>,
  sessionId: number,
): void {
  const data = source as Record<string, unknown>;
  const name = typeof data.name === 'string' ? data.name : '';
  const queueItemId = typeof data.queueItemId === 'string' ? data.queueItemId : '';
  if (!conn.open || !name || !queueItemId || !Number.isSafeInteger(sessionId) || sessionId <= 0) {
    return;
  }
  safeSend(conn, {
    type: MSG.REMOTE_FILE_UNAVAILABLE,
    name,
    queueItemId,
    sessionId,
    delivery: 'r2',
  } as AnyProtocolMsg);
}

/**
 * Drop a queued broadcast before it starts. Clear both the payload and timer
 * so teardown cannot resurrect a superseded file transfer.
 */
export function cancelPendingBroadcast(): void {
  _pendingBroadcast = null;
  clearManagedTimer(BROADCAST_DEBOUNCE_KEY);
}

// ─── broadcastFile ───────────────────────────────────────────────────

/**
 * Broadcast a file to all connected peers (host-only).
 */
export async function broadcastFile(
  file: File,
  queueItemId: string,
  explicitSessionId: number | null = null,
): Promise<void> {
  if (!queueItemId) return;
  let sessionId: number;
  const currentTransferSessionId = getState('transfer.currentSessionId');

  if (explicitSessionId !== null) {
    sessionId = explicitSessionId;
    if (sessionId > currentTransferSessionId) setState('transfer.currentSessionId', sessionId);
  } else {
    sessionId = currentTransferSessionId + 1;
    setState('transfer.currentSessionId', sessionId);
  }
  freezeFileDeliveryMode(sessionId);

  const activeBroadcast = getState('transfer.activeBroadcastSession');
  if (activeBroadcast === sessionId) return;

  if (
    getState('playlist.currentQueueItemId') !== queueItemId ||
    getState('files.current')?.blob !== file
  ) {
    log.debug('[Host] Broadcast source was superseded before start');
    return;
  }

  const generation = ++_broadcastGeneration;
  const starting = { file, queueItemId, sessionId };
  _startingBroadcast = starting;
  // Cancel previous broadcast and yield so its loop can exit cleanly
  // before we send the new FILE_START header (prevents chunk interleaving)
  if (activeBroadcast) {
    setState('transfer.activeBroadcastSession', null);
    await delay(0);
  }
  // Cancellation or a successor can run while the predecessor is yielding.
  // Recheck before installing a scope or announcing any bytes to receivers.
  if (
    generation !== _broadcastGeneration ||
    getState('playlist.currentQueueItemId') !== queueItemId ||
    getState('files.current')?.blob !== file
  ) {
    if (_startingBroadcast === starting) _startingBroadcast = null;
    return;
  }
  setState('transfer.activeBroadcastSession', sessionId);

  _broadcastScope = SessionScope.replace(_broadcastScope);
  const scope = _broadcastScope;
  const ownedPeers = new Map<string, PeerTransferOwner>();

  try {
    const CHUNK = CHUNK_SIZE;
    const total = Math.ceil(file.size / CHUNK);
    const header = {
      type: MSG.FILE_START,
      name: file.name,
      mime: file.type,
      total,
      size: file.size,
      queueItemId,
      sessionId,
    };

    const eligiblePeers = filterEligiblePeers(sessionId).filter(isBulkTransferWritablePeer);
    for (const peer of getState('network.connectedPeers')) {
      if (!peer.conn || !isAwayDirectReceiver(peer, sessionId)) continue;
      _missedFileTransfers.set(peer.conn, { queueItemId, sessionId, nextChunk: 0 });
    }

    // The ownership-conditional finally block clears this session.
    if (eligiblePeers.length === 0) return;

    for (const peer of eligiblePeers) {
      const conn = peer.conn as DataConnection | null;
      if (!conn) continue;
      const owner = claimBroadcastPeer(conn, queueItemId, sessionId, scope);
      if (owner) ownedPeers.set(peer.id, owner);
    }
    const broadcastPeers = eligiblePeers.filter((peer) => ownedPeers.has(peer.id));
    if (_startingBroadcast === starting) _startingBroadcast = null;

    // Every eligible peer is already being served (or was served) by the
    // exact same lane. Do not emit a second FILE_START after the debounce.
    if (broadcastPeers.length === 0) return;

    // Send header (raw conn.send + try/catch, deliberately NOT safeSend —
    // pinned by transfer.test.ts whose stale-conn mock hooks FILE_START).
    broadcastPeers.forEach((p) => {
      try {
        (p.conn as DataConnection).send(header);
      } catch {
        /* noop */
      }
    });

    // An excluded peer receives no later chunks from this stream. Its missing
    // suffix follows once its link is back, or when it asks for it.
    await pumpChunksToPeers({
      file,
      chunkSize: CHUNK,
      peers: broadcastPeers,
      buildChunkMsg: (chunk, i) => ({
        type: MSG.FILE_CHUNK,
        chunk,
        chunkIndex: i,
        queueItemId,
        sessionId,
        total,
        name: file.name,
        size: file.size,
        mime: file.type,
      }),
      bufferedLimit: BULK_LOCAL_BUFFER_LIMIT_BYTES,
      stallTimeoutMs: BROADCAST_BACKPRESSURE_TIMEOUT,
      isWritable: (peer) => {
        const owner = ownedPeers.get(peer.id);
        return !!owner && ownsPeerTransfer(peer.id, owner) && isBulkTransferWritablePeer(peer);
      },
      // Stop on cancel (scope abort) or when another broadcast superseded
      // this one (activeBroadcastSession re-pointed).
      shouldContinue: () =>
        !scope.aborted &&
        getState('transfer.activeBroadcastSession') === sessionId &&
        getState('playlist.currentQueueItemId') === queueItemId &&
        getState('files.current')?.blob === file,
      onPeerExcluded: (peer, nextChunk) => {
        const owner = ownedPeers.get(peer.id);
        if (!owner || !ownsPeerTransfer(peer.id, owner)) return;
        releasePeerTransfer(peer.id, owner);
        _missedFileTransfers.set(owner.conn, {
          queueItemId,
          sessionId,
          nextChunk: Math.min(nextChunk, total - 1),
        });
      },
      // The pump rechecks source and connection ownership before completion.
      // Finish this receiver immediately; another peer's wait must not delay
      // its completion frame. Retain the completed owner as the exact-bootstrap fence.
      onPeerComplete: (peer) => {
        const owner = ownedPeers.get(peer.id);
        if (!owner || !ownsPeerTransfer(peer.id, owner)) return;
        try {
          owner.conn.send({
            type: MSG.FILE_END,
            name: file.name,
            mime: file.type,
            queueItemId,
            sessionId,
          });
          owner.status = 'complete';
        } catch {
          /* noop */
        }
      },
    });
  } catch (error) {
    // The pump rejects only when a read of the file failed.
    if (!scope.aborted && getState('files.current')?.blob === file)
      reportUnreadableFile(queueItemId);
    throw error;
  } finally {
    if (_startingBroadcast === starting) _startingBroadcast = null;
    // Owners which did not reach FILE_END must not block an explicit retry.
    // Completed owners stay as a fence against a delayed duplicate bootstrap.
    for (const [peerId, owner] of ownedPeers) {
      if (owner.status === 'active') releasePeerTransfer(peerId, owner);
    }
    // A superseded loop may finish after its successor has claimed the state.
    // Clear only the session this invocation still owns.
    if (_broadcastScope === scope) {
      if (getState('transfer.activeBroadcastSession') === sessionId) {
        setState('transfer.activeBroadcastSession', null);
      }
      _broadcastScope = null;
    }
    scope.dispose();
  }
}

// ─── unicastFile ─────────────────────────────────────────────────────

/**
 * Unicast a file to a single connection (for late-join/recovery).
 */
interface UnicastFileOptions {
  readonly queueItemId: string;
  readonly skipTransportGuard?: boolean;
  readonly isSourceCurrent?: () => boolean;
  /** Bootstrap joins an existing exact lane; recovery explicitly replaces it. */
  readonly purpose?: 'bootstrap' | 'recovery';
}

export async function unicastFile(
  conn: DataConnection,
  file: File | Blob,
  startChunkIndex = 0,
  sessionId: number | null = null,
  options: UnicastFileOptions,
): Promise<void> {
  if (!conn || !conn.open) {
    log.error('[Unicast] Connection is not open');
    return;
  }

  // Freeze all control-plane identity before the transport classification
  // await below. Otherwise a track/session switch during ICE evaluation could
  // label the already-selected Blob with the successor's identity.
  const effectiveSessionId = sessionId ?? getState('transfer.currentSessionId');
  const queueItemId = options.queueItemId;
  if (!queueItemId || !Number.isSafeInteger(effectiveSessionId) || effectiveSessionId <= 0) return;
  const unicastKey = conn.peer;
  const isTransferStillCurrent = (): boolean =>
    !!queueItemId &&
    getState('playlist.currentQueueItemId') === queueItemId &&
    (options.isSourceCurrent?.() ?? true);

  // Transport guard: require this connection's frozen direct assignment.
  // Internal recovery callers can opt out after validating the same policy.
  const preparing: PreparingUnicast = {
    conn,
    queueItemId,
    sessionId: effectiveSessionId,
    isCurrent: isTransferStillCurrent,
  };
  _preparingUnicasts.add(preparing);
  let cancelled: boolean;
  try {
    if (!options.skipTransportGuard && !(await canSendFileTo(conn, effectiveSessionId))) {
      log.info('[Unicast] Skipped: connection has no frozen direct assignment');
      return;
    }
  } finally {
    // cancelOutgoingFileTransfers ends a transfer that still waits here too.
    cancelled = !_preparingUnicasts.delete(preparing);
  }

  const CHUNK = CHUNK_SIZE;
  const total = Math.ceil(file.size / CHUNK);

  // canSendFileTo may await ICE classification. Revalidate the selected peer
  // connection, stable queue occurrence, and exact source Blob before emitting
  // the header.
  if (cancelled || !isPeerConnectionCurrent(unicastKey, conn) || !isTransferStillCurrent()) {
    log.info('[Unicast] Selected source was superseded before transfer start');
    return;
  }

  const purpose = options.purpose ?? 'recovery';
  const existingOwner = _peerTransferOwners.get(unicastKey);
  if (
    purpose === 'bootstrap' &&
    existingOwner &&
    isExactPeerTransfer(existingOwner, conn, queueItemId, effectiveSessionId)
  ) {
    log.debug('[Unicast] Exact peer transfer is already owned; bootstrap joined existing lane');
    return;
  }

  // Recovery is authoritative for this peer. Replacing a broadcast owner
  // makes its per-peer writability gate exclude this connection without
  // aborting healthy recipients of the same room broadcast.
  if (existingOwner) disposeSupersededUnicast(unicastKey, existingOwner);
  _missedFileTransfers.delete(conn);

  // Cancel any previous unicast to same peer.
  const prevScope = _activeUnicasts.get(unicastKey) ?? null;
  const scope = SessionScope.replace(prevScope);
  _activeUnicasts.set(unicastKey, scope);
  const owner: PeerTransferOwner = {
    kind: 'unicast',
    conn,
    queueItemId,
    sessionId: effectiveSessionId,
    scope,
    status: 'active',
  };
  _peerTransferOwners.set(unicastKey, owner);
  const canContinue = (): boolean =>
    !scope.aborted &&
    ownsPeerTransfer(unicastKey, owner) &&
    conn.open &&
    isPeerConnectionCurrent(unicastKey, conn) &&
    isTransferStillCurrent();

  const isResume = startChunkIndex > 0;
  const msgType = isResume ? MSG.FILE_RESUME : MSG.FILE_START;
  const fileName = 'name' in file ? file.name : 'Track';

  try {
    conn.send({
      type: msgType,
      name: fileName,
      mime: file.type,
      total,
      size: file.size,
      startChunk: startChunkIndex,
      sessionId: effectiveSessionId,
      queueItemId,
    });
  } catch (e) {
    log.error(`[Unicast] Failed to send ${msgType}:`, e);
    // The initial send failed *before* the chunk loop's try/finally below, so
    // its cleanup never runs. Dispose the scope we registered above to avoid a
    // stale _activeUnicasts entry (and an undisposed SessionScope) lingering
    // until the next unicast to this peer replaces it.
    if (_activeUnicasts.get(unicastKey) === scope) {
      scope.dispose();
      _activeUnicasts.delete(unicastKey);
    }
    releasePeerTransfer(unicastKey, owner);
    return;
  }

  await delay(100);

  try {
    for (let i = startChunkIndex; i < total; i++) {
      const start = i * CHUNK;
      const end = Math.min(start + CHUNK, file.size);
      let chunkBuf: ArrayBuffer | undefined;
      while (true) {
        const capacity = await waitForTransferCapacity(
          conn,
          BULK_LOCAL_BUFFER_LIMIT_BYTES,
          BULK_UNICAST_STALL_TIMEOUT_MS,
          canContinue,
          end - start,
        );
        if (capacity !== 'ready') {
          if (capacity === 'timeout') log.warn('[Unicast] Backpressure timeout');
          return;
        }
        if (!canContinue()) return;
        if (!hasTransferCapacity(conn, BULK_LOCAL_BUFFER_LIMIT_BYTES, end - start)) continue;
        if (!chunkBuf) {
          try {
            chunkBuf = await file.slice(start, end).arrayBuffer();
          } catch (error) {
            if (canContinue()) reportUnreadableFile(queueItemId);
            throw error;
          }
          // Credit/local capacity can change during the read. Hold only this
          // one slice and reacquire before sending, including on resume.
          continue;
        }
        conn.send({
          type: MSG.FILE_CHUNK,
          chunk: new Uint8Array(chunkBuf),
          chunkIndex: i,
          queueItemId,
          sessionId: effectiveSessionId,
          total,
          name: fileName,
          size: file.size,
          mime: file.type,
        });
        break;
      }

      if (i % 50 === 0) await yieldToPage(DELAY.TICK);
    }

    if (canContinue()) {
      conn.send({
        type: MSG.FILE_END,
        name: fileName,
        mime: file.type,
        queueItemId,
        sessionId: effectiveSessionId,
      });
      owner.status = 'complete';
      log.debug('[Unicast] Transfer complete:', fileName);
    }
  } catch (e) {
    log.error('[Unicast] Transfer error:', e);
  } finally {
    // Clean up abort control if still ours
    if (_activeUnicasts.get(unicastKey) === scope) {
      scope.dispose();
      _activeUnicasts.delete(unicastKey);
    }
    if (owner.status === 'active') releasePeerTransfer(unicastKey, owner);
  }
}

// ─── Cancel All Outgoing Transfers ───────────────────────────────────

/**
 * Cancel any in-flight outgoing file transfers (host-only).
 * Used when the host empties the playlist so guests stop receiving a
 * file that's no longer needed. Both broadcastFile loops (via
 * _broadcastScope) and unicastFile loops (via _activeUnicasts) check
 * their scope each iteration and exit on the next tick.
 */
export function cancelOutgoingFileTransferForPeer(peerId: string): void {
  const scope = _activeUnicasts.get(peerId);
  if (scope) {
    scope.dispose();
    _activeUnicasts.delete(peerId);
  }
  _peerTransferOwners.delete(peerId);
}

export function cancelOutgoingFileTransfers(): void {
  _preparingUnicasts.clear();
  // A broadcast still parked in the debounce window is an outgoing transfer
  // too — drop it first so it can't fire after this teardown and resurrect
  // a chunk stream for a file the caller just discarded.
  _activePendingBroadcastSuspension = null;
  cancelPendingBroadcast();
  stopOutgoingFileStreams();
  _peerTransferOwners.clear();
  _missedFileTransfers = new WeakMap();
}

/**
 * RO-18: a system audio share replaced the current file, and its guests discard
 * every byte of it. End the running streams and remember their receivers, which
 * start again at the first chunk after the share (startHeldFileTransfers in
 * preload.ts). A finished receiver keeps its completed owner as the fence.
 */
export function holdCurrentFileTransfers(): void {
  const resident = getState('files.current');
  const unfinished = getState('network.connectedPeers').flatMap(({ conn }) => {
    const missed = conn && _missedFileTransfers.get(conn);
    const missedCurrent =
      !!missed &&
      missed.queueItemId === resident?.queueItemId &&
      missed.sessionId === resident.sessionId;
    return conn && (missedCurrent || hasPendingCurrentFileTransfer(conn)) ? [conn] : [];
  });
  for (const [peerId, owner] of _peerTransferOwners) {
    if (owner.status === 'active') releasePeerTransfer(peerId, owner);
  }
  stopOutgoingFileStreams();
  unfinished.forEach(rememberMissedCurrentFile);
}

/** RO-18: this direct receiver gets the current file when nothing holds it back. */
export function rememberMissedCurrentFile(conn: DataConnection): void {
  const resident = getState('files.current');
  if (!resident || resident.queueItemId !== getState('playlist.currentQueueItemId')) return;
  const { queueItemId, sessionId } = resident;
  _missedFileTransfers.set(conn, { queueItemId, sessionId, nextChunk: 0 });
}

function stopOutgoingFileStreams(): void {
  _broadcastGeneration++;
  _startingBroadcast = null;
  if (_broadcastScope) {
    _broadcastScope.dispose();
    _broadcastScope = null;
  }
  setState('transfer.activeBroadcastSession', null);

  for (const scope of _activeUnicasts.values()) {
    scope.dispose();
  }
  _activeUnicasts.clear();
}
