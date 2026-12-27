/**
 * MUSIXQUARE — Peer Module Shared State & Helpers (Leaf Node)
 *
 * Contains: transport instance holder, peer slot management, ICE detection,
 * broadcast/send utilities, transport guards.
 *
 * This file is a LEAF NODE — it must NOT import from peer.ts, host.ts, or guest.ts.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { getState, setState } from '../core/state.ts';
import { MAX_GUEST_SLOTS, MSG, PEER_NAME_PREFIX } from '../core/constants.ts';
import { setManagedTimer, clearManagedTimer, getManagedTimer, delay } from '../core/timers.ts';
import { getDevicePlatform } from '../core/platform.ts';
import type {
  DataConnection,
  PeerInstance,
  AnyProtocolMsg,
  ConnectedPeer,
} from '../types/index.ts';
import { getDirectFilePeers, shouldConnectionUseDirect } from '../share/file-delivery-policy.ts';
import { noteHostChatSent, refuseHostCommand } from './host-presence.ts';
import { findRefinedHostPair, getIceEndpoint, nativePairIdentity } from './ice-selected-pair.ts';

// ─── Module-scoped state ────────────────────────────────────────────
let peer: PeerInstance | null = null;

// ─── Public Getters / Setters ───────────────────────────────────────
export function getPeer(): PeerInstance | null {
  return peer;
}
export function setPeer(p: PeerInstance | null): void {
  peer = p;
}

// ─── ICE Connection Type Detection ──────────────────────────────────

const ICE_POLL_INTERVAL_MS = 200;
const ICE_POLL_ATTEMPTS = 50;
const REMOTE_SELECTED_STABLE_SAMPLES = 8;

interface IceCandidatePairInfo {
  id: string;
  localType?: string;
  remoteType?: string;
  selected: boolean;
  nominated: boolean;
}

interface IceTransportSelectedPair extends IceCandidatePairInfo {
  nativePair: RTCIceCandidatePair;
  iceTransport: RTCIceTransport;
}

function readStatsString(report: unknown, key: string): string | undefined {
  const value = (report as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' ? value : undefined;
}

function readStatsBoolean(report: unknown, key: string): boolean {
  return (report as Record<string, unknown> | undefined)?.[key] === true;
}

function getSelectedCandidatePairId(stats: RTCStatsReport): string | null {
  for (const report of stats.values()) {
    if (report.type !== 'transport') continue;
    const id = readStatsString(report, 'selectedCandidatePairId');
    if (id) return id;
  }
  return null;
}

function getCandidateType(
  stats: RTCStatsReport,
  candidateId: string | undefined,
): string | undefined {
  if (!candidateId) return undefined;
  return readStatsString(stats.get(candidateId), 'candidateType');
}

function getSucceededCandidatePairs(stats: RTCStatsReport): IceCandidatePairInfo[] {
  const selectedCandidatePairId = getSelectedCandidatePairId(stats);
  const pairs: IceCandidatePairInfo[] = [];

  for (const report of stats.values()) {
    if (report.type !== 'candidate-pair') continue;
    if (readStatsString(report, 'state') !== 'succeeded') continue;

    const id = readStatsString(report, 'id') || report.id;
    pairs.push({
      id,
      localType: getCandidateType(stats, readStatsString(report, 'localCandidateId')),
      remoteType: getCandidateType(stats, readStatsString(report, 'remoteCandidateId')),
      selected: id === selectedCandidatePairId || readStatsBoolean(report, 'selected'),
      nominated: readStatsBoolean(report, 'nominated'),
    });
  }

  return pairs;
}

/**
 * Read the browser's selected-pair snapshot for this data channel.
 *
 * Some engines expose the live pair here before (or instead of) publishing
 * transport.selectedCandidatePairId / candidate-pair.selected in getStats().
 * Chromium can retain an earlier prflx snapshot after candidate refinement;
 * the narrowly checked selected-stats path below handles that case.
 * This remains fail-closed: an absent, incomplete, or throwing API falls back
 * to the existing selected/nominated stats proof and never treats an arbitrary
 * succeeded pair as local.
 */
function getIceTransportSelectedPair(pc: RTCPeerConnection): IceTransportSelectedPair | null {
  try {
    const iceTransport = pc.sctp?.transport?.iceTransport;
    if (!iceTransport || typeof iceTransport.getSelectedCandidatePair !== 'function') return null;

    const pair = iceTransport.getSelectedCandidatePair();
    const localType = pair?.local?.type || undefined;
    const remoteType = pair?.remote?.type || undefined;
    if (!pair || !localType || !remoteType) return null;

    return {
      id: 'ice-transport-selected',
      localType,
      remoteType,
      selected: true,
      nominated: true,
      nativePair: pair,
      iceTransport,
    };
  } catch (error) {
    log.debug('[Peer] Selected ICE pair API unavailable or failed', error);
    return null;
  }
}

function getActiveCandidatePair(pairs: IceCandidatePairInfo[]): IceCandidatePairInfo | null {
  return pairs.find((pair) => pair.selected) || pairs.find((pair) => pair.nominated) || null;
}

function getPairKey(pair: IceCandidatePairInfo): string {
  return `${pair.localType || '?'}-${pair.remoteType || '?'}`;
}

function describeCandidatePairs(pairs: IceCandidatePairInfo[]): string {
  if (pairs.length <= 1) return '';
  return `, pairs=${pairs
    .map((pair) => `${getPairKey(pair)}${pair.selected ? '*' : pair.nominated ? '+' : ''}`)
    .join('/')}`;
}

function isLocalSelectedPair(pair: IceCandidatePairInfo): boolean {
  return pair.localType === 'host' && pair.remoteType === 'host';
}

export async function detectConnectionType(conn: DataConnection): Promise<'local' | 'remote'> {
  let lastRemotePairKey: string | null = null;
  let remoteStableSamples = 0;
  let lastActivePair: IceCandidatePairInfo | null = null;

  try {
    const pc = conn.peerConnection as RTCPeerConnection | undefined;
    if (!pc) return 'remote';

    // Poll up to 10 seconds for the selected ICE pair to appear and stabilize.
    for (let i = 0; i < ICE_POLL_ATTEMPTS; i++) {
      if (!conn.open) return 'remote';

      const selectedPair = getIceTransportSelectedPair(pc);
      const succeededPairs = selectedPair
        ? [selectedPair]
        : getSucceededCandidatePairs(await pc.getStats());
      let activePair = selectedPair || getActiveCandidatePair(succeededPairs);

      if (selectedPair?.localType === 'host' && selectedPair.remoteType === 'prflx') {
        // Chromium and WebKit can keep the original prflx native snapshot after
        // a signaled host candidate refines that same connection
        // (ice-selected-pair.ts); only the transport-selected stats graph proves it.
        if (
          getIceEndpoint(selectedPair.nativePair.local) &&
          getIceEndpoint(selectedPair.nativePair.remote)
        ) {
          const identity = nativePairIdentity(selectedPair.nativePair);
          const stats = await pc.getStats();
          const current = getIceTransportSelectedPair(pc);
          if (
            !conn.open ||
            conn.peerConnection !== pc ||
            current?.iceTransport !== selectedPair.iceTransport ||
            nativePairIdentity(current.nativePair) !== identity
          )
            return 'remote';
          const refined = findRefinedHostPair(stats, selectedPair.nativePair);
          if (refined) {
            activePair = {
              id: refined.pairId,
              localType: 'host',
              remoteType: 'host',
              selected: true,
              nominated: true,
            };
          }
        }
      }

      if (activePair) {
        lastActivePair = activePair;

        if (isLocalSelectedPair(activePair)) {
          log.info(
            `[Peer] ICE (try ${i + 1}): local=${activePair.localType}, remote=${activePair.remoteType}${describeCandidatePairs(succeededPairs)}`,
          );
          return 'local';
        }

        const pairKey = getPairKey(activePair);
        remoteStableSamples = pairKey === lastRemotePairKey ? remoteStableSamples + 1 : 1;
        lastRemotePairKey = pairKey;

        if (remoteStableSamples >= REMOTE_SELECTED_STABLE_SAMPLES) {
          log.info(
            `[Peer] ICE (try ${i + 1}): local=${activePair.localType}, remote=${activePair.remoteType}${describeCandidatePairs(succeededPairs)}`,
          );
          return 'remote';
        }
      }

      await delay(ICE_POLL_INTERVAL_MS);
    }
  } catch (e) {
    log.debug('[Peer] ICE stats unavailable or failed', e);
  }

  if (lastActivePair) {
    log.info(
      `[Peer] ICE timeout fallback: local=${lastActivePair.localType}, remote=${lastActivePair.remoteType}`,
    );
  }
  return 'remote';
}

// ─── Peer Slot Management ───────────────────────────────────────────

/** The name of a person without an account, with the number the room shows for them. */
export function getPeerLabelByNumber(memberNumber: number): string {
  return `${PEER_NAME_PREFIX} ${memberNumber}`;
}

export function getAvailablePeerSlot(
  preferredSlot: number | null,
  peerId: string | null,
): number | null {
  const peerSlots = getState('network.peerSlots');
  const pref = Number(preferredSlot);
  if (Number.isInteger(pref) && pref >= 1 && pref <= MAX_GUEST_SLOTS) {
    const occupant = peerSlots[pref];
    if (!occupant || occupant === peerId) return pref;
  }
  for (let i = 1; i <= MAX_GUEST_SLOTS; i++) {
    if (!peerSlots[i]) return i;
  }
  return null;
}

export function assignPeerSlot(peerId: string, slot: number): void {
  if (!peerId) return;
  const s = Number(slot);
  if (!Number.isInteger(s) || s < 1 || s > MAX_GUEST_SLOTS) return;
  const peerSlots = [...getState('network.peerSlots')];
  peerSlots[s] = peerId;
  setState('network.peerSlots', peerSlots);
  const map = new Map(getState('network.peerSlotByPeerId'));
  map.set(peerId, s);
  setState('network.peerSlotByPeerId', map);
}

export function releasePeerSlot(peerId: string): void {
  if (!peerId) return;
  const map = getState('network.peerSlotByPeerId');
  const slot = map.get(peerId);
  if (slot) {
    const peerSlots = [...getState('network.peerSlots')];
    if (peerSlots[slot] === peerId) {
      peerSlots[slot] = null;
      setState('network.peerSlots', peerSlots);
    }
  }
  const updated = new Map(map);
  updated.delete(peerId);
  setState('network.peerSlotByPeerId', updated);
}

// ─── Session Code ───────────────────────────────────────────────────

export function generateSessionCode(): string {
  // CSPRNG over Math.random(): closes Math.random()-prediction enumeration.
  // Modulo bias is ~0.004% across 900_000 outcomes — negligible for a
  // display code; a separate handshake secret is the right long-term fix.
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}

// ─── Broadcast Utilities ────────────────────────────────────────────

/**
 * Broadcast a message to all connected peers.
 */
export function broadcast(msg: AnyProtocolMsg, isDataOnly = false): void {
  const connectedPeers = getState('network.connectedPeers');
  connectedPeers.forEach((p) => {
    try {
      if (p.status === 'connected' && p.conn) {
        const conn = p.conn as DataConnection;
        if (conn.open) {
          if (!isDataOnly || p.isDataTarget === true) {
            conn.send(msg);
          }
        }
      }
    } catch (e) {
      log.warn(`[broadcast] Send failed for peer ${p.label || p.id}:`, e);
    }
  });
}

/**
 * Broadcast to all peers except one (used for host chat fanout).
 */
export function broadcastExcept(
  excludePeerId: string,
  msg: AnyProtocolMsg,
  isDataOnly = false,
): void {
  const connectedPeers = getState('network.connectedPeers');
  connectedPeers.forEach((p) => {
    try {
      if (p.status === 'connected' && p.conn) {
        const conn = p.conn as DataConnection;
        if (conn.open) {
          if (excludePeerId && p.id === excludePeerId) return;
          if (!isDataOnly || p.isDataTarget === true) {
            conn.send(msg);
          }
        }
      }
    } catch (e) {
      log.warn(`[broadcastExcept] Send failed for peer ${p.label || p.id}:`, e);
    }
  });
}

const DEVICE_LIST_TIMER = 'device-list-broadcast';
/** Joins this close together share one device list. */
const DEVICE_LIST_COALESCE_MS = 200;

function buildHostDevice() {
  const myMemberId = getState('network.myMemberId');
  const myMemberDisplayNumber = getState('network.myMemberDisplayNumber');

  return {
    id: getState('network.myId'),
    label: getState('network.myDeviceLabel') || 'HOST',
    status: 'connected',
    isHost: true,
    isOp: true,
    joinOrder: 0,
    ...(myMemberId == null ? {} : { memberId: myMemberId }),
    ...(myMemberDisplayNumber == null ? {} : { memberDisplayNumber: myMemberDisplayNumber }),
    isAuthenticated: getState('network.myMemberAuthenticated'),
    devicePlatform: getDevicePlatform(),
  };
}

function buildDeviceList() {
  return [
    buildHostDevice(),
    ...[...getState('network.connectedPeers')]
      // Transport-open handshakes reserve capacity but are not room members
      // until their exact APPLIED receipt establishes the application session.
      .filter((peer) => peer.status === 'connected')
      .sort((a, b) => a.joinOrder - b.joinOrder)
      .map((p) => ({
        id: p.id,
        label: p.label,
        status: p.status,
        isHost: false,
        isOp: p.isOp,
        connectionType: (p.connectionType as string) || 'unknown',
        devicePlatform: p.devicePlatform ?? 'other',
        joinOrder: p.joinOrder,
        ...(p.memberId == null ? {} : { memberId: p.memberId }),
        ...(p.memberDisplayNumber == null ? {} : { memberDisplayNumber: p.memberDisplayNumber }),
        ...(p.isAuthenticated == null ? {} : { isAuthenticated: p.isAuthenticated }),
        ...(p.roomCapabilities == null ? {} : { capabilities: [...p.roomCapabilities] }),
      })),
  ];
}

/**
 * Build and broadcast device list to all peers now. Departures, kicks and
 * permission changes use this; it also covers a scheduled broadcast.
 */
export function broadcastDeviceList(): void {
  clearManagedTimer(DEVICE_LIST_TIMER);
  const list = buildDeviceList();
  const msg = { type: MSG.DEVICE_LIST_UPDATE, list };
  broadcast(msg);
  bus.emit('network:device-list', list);
}

/**
 * Broadcast after an answer to the host's own sign-in check, which signaling
 * repeats every 30 seconds. The last published list already carries an answer
 * that changes nothing.
 */
export function broadcastHostIdentity(): void {
  const host = buildHostDevice();
  const published = getState('network.lastKnownDeviceList')?.find(
    (device) => device.id === host.id,
  );
  if (
    published?.isHost === true &&
    published.label === host.label &&
    published.memberId === host.memberId &&
    published.memberDisplayNumber === host.memberDisplayNumber &&
    published.isAuthenticated === host.isAuthenticated
  ) {
    return;
  }
  broadcastDeviceList();
}

/** Send one device the current list, which carries its own entry. */
export function sendDeviceList(conn: DataConnection): void {
  safeSend(conn, { type: MSG.DEVICE_LIST_UPDATE, list: buildDeviceList() });
}

/**
 * Publish a peer that joined or whose connection type became known. That peer
 * gets the list at once, because it reads its own entry (label, connection
 * type) before the first file frame. The rest of the room gets one list for
 * every such change of the next moment, so a crowd joining together does not
 * cost a full list per join and device. The first change starts the window and
 * later ones do not extend it.
 */
export function publishPeerInDeviceList(conn: DataConnection): void {
  sendDeviceList(conn);
  if (getManagedTimer(DEVICE_LIST_TIMER) !== null) return;
  const ownerId = getState('network.myId');
  setManagedTimer(
    DEVICE_LIST_TIMER,
    () => {
      // The room this list belongs to is gone.
      if (getState('network.myId') !== ownerId) return;
      broadcastDeviceList();
    },
    DEVICE_LIST_COALESCE_MS,
  );
}

/**
 * Send a message to any DataConnection safely (try/catch + open check).
 */
export function safeSend(conn: DataConnection | null | undefined, msg: AnyProtocolMsg): boolean {
  if (!conn || !conn.open) return false;
  // A guest holds room commands while the Standard host cannot act on them.
  if (refuseHostCommand(conn, msg)) return false;
  try {
    conn.send(msg);
    noteHostChatSent(conn, msg);
    return true;
  } catch {
    return false;
  }
}

export function sendToHost(msg: AnyProtocolMsg): boolean {
  const hostConn = getState('network.hostConn');
  return safeSend(hostConn, msg);
}

// ─── Transport Guard (Remote File Transfer Blocking) ────────────

/**
 * Wait for a host-side peer's connectionType to resolve from 'unknown'.
 * Returns the resolved type, or 'remote' on timeout (safety default).
 */
type ResolvedConnectionType = 'local' | 'remote';

interface ConnectionTypeWaiter {
  settleRemote: () => void;
}

let connectionTypeWaitEpoch = 0;
const connectionTypeWaiters = new Set<ConnectionTypeWaiter>();

function resolvedConnectionType(value: string | undefined): ResolvedConnectionType | null {
  return value === 'local' || value === 'remote' ? value : null;
}

function waitForResolvedConnectionType(
  timerPrefix: string,
  id: number,
  timeout: number,
  check: () => string | undefined,
): Promise<ResolvedConnectionType> {
  const intervalName = `${timerPrefix}-interval-${id}`;
  const timeoutName = `${timerPrefix}-timeout-${id}`;
  const initial = resolvedConnectionType(check());
  if (initial) return Promise.resolve(initial);

  const waitEpoch = connectionTypeWaitEpoch;
  return new Promise((resolve) => {
    let settled = false;

    const cleanup = (): void => {
      connectionTypeWaiters.delete(waiter);
      clearManagedTimer(intervalName);
      clearManagedTimer(timeoutName);
    };
    const finish = (value: ResolvedConnectionType): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const waiter: ConnectionTypeWaiter = { settleRemote: () => finish('remote') };
    connectionTypeWaiters.add(waiter);

    setManagedTimer(
      intervalName,
      () => {
        if (settled || waitEpoch !== connectionTypeWaitEpoch) return;
        const current = resolvedConnectionType(check());
        if (current) finish(current);
      },
      100,
      { interval: true },
    );

    setManagedTimer(
      timeoutName,
      () => {
        if (settled || waitEpoch !== connectionTypeWaitEpoch) return;
        finish(resolvedConnectionType(check()) ?? 'remote');
      },
      timeout,
    );
  });
}

/** Settle every room-owned connection-type wait before global timer teardown. */
export function cancelConnectionTypeWaiters(): void {
  connectionTypeWaitEpoch += 1;
  for (const waiter of [...connectionTypeWaiters]) waiter.settleRemote();
}

let _peerConnTypeCounter = 0;
function waitForPeerConnectionType(
  peerObj: ConnectedPeer,
  timeout: number,
): Promise<ResolvedConnectionType> {
  const id = ++_peerConnTypeCounter;
  const peerId = peerObj.id; // Capture ID, not object; immutable state updates replace peer objects.

  return waitForResolvedConnectionType('peerConnType', id, timeout, () => {
    const peers = getState('network.connectedPeers');
    const current = peers.find((candidate) => candidate.id === peerId);
    return current?.connectionType;
  });
}

/**
 * Host-side transport guard: can we send file data to this peer?
 *
 * New direct assignments are never created for TURN/remote peers. Once a
 * session has frozen an exact direct DataConnection, a later ICE relabel does
 * not switch engines or drop that in-flight recipient mid-file.
 */
export async function canSendFileTo(conn: DataConnection, sessionId?: number): Promise<boolean> {
  if (!conn || !conn.open) return false;
  const connectedPeers = getState('network.connectedPeers');
  const peerObj = connectedPeers.find((p) => p.conn === conn);
  if (!peerObj) return false;

  // A transfer-session assignment is immutable. ICE stats may be relabeled
  // while the same ordered DataConnection is carrying chunks; use the frozen
  // route instead of making direct recipients disappear mid-file.
  if (sessionId !== undefined) return shouldConnectionUseDirect(conn, sessionId);

  // Orchestrator controls isDataTarget: false = no direct file data, true = host-direct
  if (peerObj.isDataTarget === false) return false;

  const type = peerObj.connectionType as string | undefined;

  // Without a frozen session, only local peers receive file data directly.
  if (type === 'local') {
    return true;
  }

  // Remote peers: blocked — file data must not flow through TURN
  if (type === 'remote') return false;

  // unknown — wait for ICE detection (up to 3s)
  const resolved = await waitForPeerConnectionType(peerObj, 3000);
  if (!conn.open) return false;
  // The orchestrator treats unresolved connections as remote.
  return resolved === 'local';
}

/**
 * Host-side: filter connectedPeers to only those eligible for file data.
 *
 * New transfers without a session still use isDataTarget + local ICE guards.
 * Session-aware callers use the frozen delivery policy instead.
 */
export function filterEligiblePeers(sessionId?: number): ConnectedPeer[] {
  if (sessionId !== undefined) return getDirectFilePeers(sessionId);
  const connectedPeers = getState('network.connectedPeers');
  return connectedPeers.filter(
    (p) =>
      p.status === 'connected' &&
      (p.conn as DataConnection)?.open &&
      p.isDataTarget === true &&
      p.connectionType === 'local',
  );
}

/**
 * Guest-side: am I a remote guest? (remote or unknown = true)
 */
export function isRemoteGuest(): boolean {
  const connType = getState('network.connectionType');
  return connType === 'remote' || connType === 'unknown';
}

/**
 * Guest-side: wait for own connectionType to resolve from 'unknown'.
 * Returns 'remote' on timeout (safety default).
 */
let _guestConnTypeCounter = 0;
export function waitForGuestConnectionType(timeout: number): Promise<'local' | 'remote'> {
  const id = ++_guestConnTypeCounter;
  return waitForResolvedConnectionType('guestConnType', id, timeout, () =>
    getState('network.connectionType'),
  );
}
