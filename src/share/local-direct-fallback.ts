/**
 * Direct delivery after a failed upload (Standard room, host only).
 *
 * A room with more than eight participants on the host's own network gets a file
 * through one upload. When that upload has failed for good, the host sends the
 * file itself, to at most eight of them at a time. The others keep waiting, and
 * a later upload that works takes over whoever is still in the line. Nobody has
 * received bytes of this session by then, so the route changes between streams
 * and never inside one.
 */

import { log } from '../core/log.ts';
import { getState } from '../core/state.ts';
import { MSG } from '../core/constants.ts';
import { delay } from '../core/timers.ts';
import { safeSend } from '../network/peer.ts';
import { isExternalOwner } from '../player/ownership.ts';
import { isPeerConnectionCurrent } from '../storage/chunk-pump.ts';
import {
  isMainLanePreparingOrActive,
  sendFileDeliveryUnavailable,
  unicastFile,
} from '../storage/transfer-send.ts';
import type { AnyProtocolMsg, DataConnection, QueueItemId } from '../types/index.ts';
import {
  getDirectFilePeers,
  MAX_DIRECT_LOCAL_FILE_GUESTS,
  moveR2PeerToDirect,
  setR2DeliveryRefused,
} from './file-delivery-policy.ts';

/** How often a waiting guest hears that its file is still coming. */
export const REMOTE_WAIT_RENEW_MS = 60_000;
const LINE_CHECK_MS = 500;

interface DirectFallback {
  readonly file: File;
  readonly sessionId: number;
  readonly queueItemId: QueueItemId;
  line: DataConnection[];
  announcedAt: number;
}

let _fallback: DirectFallback | null = null;

/** FILE_PREPARE of a file whose bytes do not come from this host yet, or now do. */
export function filePrepareFrame(
  file: File,
  sessionId: number,
  queueItemId: QueueItemId,
  stillWaiting: boolean,
): AnyProtocolMsg {
  return {
    type: MSG.FILE_PREPARE,
    name: file.name,
    queueItemId,
    sessionId,
    mime: file.type,
    size: file.size,
    ...(stillWaiting ? { delivery: 'r2' as const, uploading: true as const } : {}),
  };
}

function routeOf(conn: DataConnection): string | undefined {
  return getState('network.connectedPeers').find((peer) => peer.conn === conn)?.connectionType;
}

function isPlayingHere({ file, sessionId, queueItemId }: DirectFallback): boolean {
  const resident = getState('files.current');
  return (
    !getState('network.hostConn') &&
    !isExternalOwner() &&
    // Only the demo may sound during it. A guest asks for the file again after it.
    !getState('demo.active') &&
    getState('playlist.currentQueueItemId') === queueItemId &&
    resident?.queueItemId === queueItemId &&
    resident.sessionId === sessionId &&
    resident.blob === file
  );
}

function hasFreeSlot({ sessionId, queueItemId }: DirectFallback): boolean {
  const streaming = getDirectFilePeers(sessionId).filter((peer) =>
    isMainLanePreparingOrActive(peer.conn as DataConnection, queueItemId, sessionId),
  );
  return streaming.length < MAX_DIRECT_LOCAL_FILE_GUESTS;
}

function announce(fallback: DirectFallback, conn: DataConnection): void {
  const { file, sessionId, queueItemId } = fallback;
  safeSend(conn, filePrepareFrame(file, sessionId, queueItemId, true));
}

function serve(fallback: DirectFallback, conn: DataConnection): void {
  const { file, sessionId, queueItemId } = fallback;
  if (!moveR2PeerToDirect(conn, sessionId)) return;
  safeSend(conn, filePrepareFrame(file, sessionId, queueItemId, false));
  unicastFile(conn, file, 0, sessionId, {
    queueItemId,
    purpose: 'bootstrap',
    skipTransportGuard: true,
    isSourceCurrent: () => isPlayingHere(fallback),
  }).catch((error: unknown) => {
    log.warn('[RemoteShare] Direct delivery after a failed upload stopped:', error);
  });
}

/** Give free slots to the front of the line and keep the rest waiting. */
function advance(fallback: DirectFallback): void {
  const { file, sessionId, queueItemId } = fallback;
  const waiting: DataConnection[] = [];
  for (const conn of fallback.line) {
    if (!conn.open || !isPeerConnectionCurrent(conn.peer, conn)) continue;
    const route = routeOf(conn);
    if (route === 'remote') {
      // It left this network while it waited, and nothing was uploaded for it.
      setR2DeliveryRefused(conn, sessionId, true);
      sendFileDeliveryUnavailable(conn, { name: file.name, queueItemId }, sessionId);
    } else if (route === 'local' && hasFreeSlot(fallback)) {
      serve(fallback, conn);
    } else {
      waiting.push(conn);
    }
  }
  fallback.line = waiting;
  if (Date.now() - fallback.announcedAt < REMOTE_WAIT_RENEW_MS) return;
  fallback.announcedAt = Date.now();
  for (const conn of waiting) announce(fallback, conn);
}

async function run(fallback: DirectFallback): Promise<void> {
  while (_fallback === fallback && isPlayingHere(fallback) && fallback.line.length > 0) {
    advance(fallback);
    await delay(LINE_CHECK_MS);
  }
  if (_fallback === fallback) _fallback = null;
}

/**
 * Send the current file directly to those of `conns` that are on this network.
 * Returns the ones that get it this way, in the line already or from now on.
 */
export function startLocalDirectFallback(
  file: File,
  sessionId: number,
  queueItemId: QueueItemId,
  conns: readonly DataConnection[],
): DataConnection[] {
  const taken = conns.filter((conn) => routeOf(conn) === 'local');
  const running = _fallback?.sessionId === sessionId && _fallback.file === file ? _fallback : null;
  const fallback = running ?? { file, sessionId, queueItemId, line: [], announcedAt: 0 };
  if (taken.length === 0 || !isPlayingHere(fallback)) return [];
  for (const conn of taken) {
    setR2DeliveryRefused(conn, sessionId, false);
    if (!fallback.line.includes(conn)) fallback.line.push(conn);
  }
  fallback.announcedAt = 0;
  if (!running) {
    log.info(`[RemoteShare] Sending the file directly to ${taken.length} local participant(s)`);
    _fallback = fallback;
    run(fallback).catch((error: unknown) => {
      if (_fallback === fallback) _fallback = null;
      log.warn('[RemoteShare] Direct delivery after a failed upload stopped:', error);
    });
  }
  return taken;
}

/** True when this guest is in the line. It is told once more that its file is coming. */
export function keepInLocalDirectLine(conn: DataConnection, sessionId: number): boolean {
  if (_fallback?.sessionId !== sessionId || !_fallback.line.includes(conn)) return false;
  if (!isPlayingHere(_fallback)) return false;
  announce(_fallback, conn);
  return true;
}

/** End the line, for an upload that worked or a room that ended. Returns who was still in it. */
export function endLocalDirectFallback(sessionId?: number): DataConnection[] {
  if (!_fallback || (sessionId !== undefined && _fallback.sessionId !== sessionId)) return [];
  const { line } = _fallback;
  _fallback = null;
  return line;
}
