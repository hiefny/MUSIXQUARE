/**
 * MUSIXQUARE — Host-Side Peer Connection Logic
 *
 * Manages: incoming guest connections, welcome messages, device list,
 * operator toggle, kick, and the fixed room-capacity guard.
 *
 * Avoids importing from peer.ts; host-side helpers stay on peer-state.ts.
 */

import { log } from '../core/log.ts';
import { t } from '../i18n/index.ts';
import { bus } from '../core/events.ts';
import { getState, setState } from '../core/state.ts';
import { MAX_GUEST_SLOTS, MSG } from '../core/constants.ts';
import { setManagedTimer, clearManagedTimer, getManagedTimer } from '../core/timers.ts';
import { normalizeDevicePlatform } from '../core/platform.ts';
import type {
  ConnectedPeer,
  DataConnection,
  DeviceInfo,
  HostPeerDeparture,
  ProtocolMsg,
  RoomCapability,
  StandardRoomPermissionSet,
} from '../types/index.ts';
import type {
  StandardRoomIdentityClearReason,
  StandardRoomMemberIdentity,
} from './transport/types.ts';
import { catchUpRoomChatRules } from '../chat/moderation.ts';
import {
  announceSystemMessageLocally,
  broadcastSystemMessage,
  sendLatestPinnedNotice,
  sendSystemMessage,
} from '../chat/protocol.ts';

import {
  detectConnectionType,
  getPeerLabelByNumber,
  getAvailablePeerSlot,
  assignPeerSlot,
  releasePeerSlot,
  safeSend,
  broadcastDeviceList,
  sendDeviceList,
  publishPeerInDeviceList,
} from './peer-state.ts';
import { showToast } from '../ui/toast.ts';
import { getRoomContext } from '../rooms/authority.ts';
import { deviceDisplayName } from '../rooms/device-name.ts';
import {
  STANDARD_ROOM_FULL_PERMISSIONS,
  STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES,
  getStandardRoomAdministratorByKey,
  grantStandardRoomAdministrator,
  revokeStandardRoomAdministratorByKey,
  standardRoomAuthorityKey,
  standardRoomCapabilities,
  updateStandardRoomAdministratorPermissions,
} from './standard-room-authority.ts';
import { detachHostPeerConnection } from './host-peer-departure.ts';
import { assignMemberNumber } from './member-numbers.ts';
import { carryChatMute, isPeerChatMuted, restoreChatMute } from './chat-mutes.ts';
import { isRoomVisitKey } from './room-visit.ts';
import {
  JOIN_BOOTSTRAP_TIMEOUT_MS,
  isJoinBootstrapPayloadFrame,
  snapshotJoinBootstrapApplied,
  snapshotJoinBootstrapHello,
} from './join-bootstrap.ts';

let _hostJoinBootstrapToken = 0;

/**
 * Connections this host is closing on purpose. The mark belongs to the exact
 * connection, so a removed person who comes back is announced as usual when
 * that new connection is lost.
 */
const _removedConnections = new WeakSet<DataConnection>();

function describeJoinBootstrapFrame(value: unknown): string {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return typeof value;
    const descriptor = Object.getOwnPropertyDescriptor(value, 'type');
    const type =
      descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value')
        ? descriptor.value
        : null;
    return typeof type === 'string' && type.length <= 80 ? type : 'unknown';
  } catch {
    return 'unreadable';
  }
}

function isStandardRoom(): boolean {
  return getRoomContext().kind === 'standard';
}

/** What the guest says about its own device. */
function connectionDevice(
  conn: DataConnection,
): Pick<ConnectedPeer, 'devicePlatform' | 'visitKey'> {
  const metadata = conn.metadata;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return { devicePlatform: 'other' };
  }
  const { devicePlatform, visitKey } = metadata as Record<string, unknown>;
  return {
    devicePlatform: normalizeDevicePlatform(devicePlatform),
    ...(isRoomVisitKey(visitKey) ? { visitKey } : {}),
  };
}

function permissionsForStandardPeer(peer: ConnectedPeer): StandardRoomPermissionSet | null {
  if (!isStandardRoom()) return null;
  return getStandardRoomAdministratorByKey(standardRoomAuthorityKey(peer))?.permissions ?? null;
}

function isVerifiedStandardRoomOwnerDevice(peer: ConnectedPeer): boolean {
  const ownerMemberId = localStandardHostAuthorityKey();
  return (
    ownerMemberId !== null &&
    peer.isAuthenticated === true &&
    typeof peer.memberId === 'string' &&
    peer.memberId === ownerMemberId
  );
}

function sameCapabilities(a: RoomCapability[] | undefined, b: RoomCapability[]): boolean {
  return !!a && a.length === b.length && a.every((value, index) => value === b[index]);
}

function lostStatefulStandardControl(previous: ConnectedPeer, projected: ConnectedPeer): boolean {
  const before = previous.roomCapabilities ?? [];
  const after = projected.roomCapabilities ?? [];
  return (
    (before.includes('effects.control') && !after.includes('effects.control')) ||
    (before.includes('room.configure') && !after.includes('room.configure'))
  );
}

function sendStandardAuthorityProjection(peer: ConnectedPeer, silent = false): void {
  const conn = peer.conn as DataConnection | null;
  // Before APPLIED, only the ordered join envelope may cross this link.
  // completeConnection publishes the latest projection after that boundary.
  if (peer.status !== 'connected' || !conn?.open || !isStandardRoom()) return;
  if (peer.isOp) {
    safeSend(conn, {
      type: MSG.OPERATOR_GRANT,
      capabilities: [...(peer.roomCapabilities ?? [])],
      ...(silent ? { silent: true } : {}),
    });
    return;
  }
  safeSend(conn, { type: MSG.OPERATOR_REVOKE, ...(silent ? { silent: true } : {}) });
}

function projectStandardPeerAuthority(peer: ConnectedPeer): ConnectedPeer {
  // The host browser remains the sole WebRTC coordinator. A second device is
  // promoted only at the product request layer, and only when signaling has
  // cryptographically projected the exact same room-scoped member ID as the
  // currently authenticated physical host.
  if (isVerifiedStandardRoomOwnerDevice(peer)) {
    return {
      ...peer,
      isOp: true,
      standardRoomPermissions: undefined,
      roomCapabilities: [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES],
    };
  }
  const permissions = permissionsForStandardPeer(peer);
  const roomCapabilities = permissions ? standardRoomCapabilities(permissions) : [];
  return {
    ...peer,
    isOp: permissions !== null,
    standardRoomPermissions: permissions ? { ...permissions } : undefined,
    roomCapabilities,
  };
}

/** The peers with the numbers they have now that the host's account changed. */
function numberStandardPeers(peers: readonly ConnectedPeer[]): ConnectedPeer[] {
  const numbered = [...peers];
  numbered.forEach((peer, index) => {
    const memberDisplayNumber = assignMemberNumber(peer, numbered);
    if (memberDisplayNumber !== peer.memberDisplayNumber) {
      numbered[index] = { ...peer, memberDisplayNumber };
    }
  });
  return numbered;
}

function reprojectAllStandardPeerAuthority(): void {
  if (!isStandardRoom() || getState('network.hostConn')) return;
  const peers = getState('network.connectedPeers');
  let changed = false;
  const numbered = numberStandardPeers(peers);
  const next = peers.map((peer, index) => {
    const projected = projectStandardPeerAuthority(numbered[index]);
    const capabilities = projected.roomCapabilities ?? [];
    if (projected.isOp === peer.isOp && sameCapabilities(peer.roomCapabilities, capabilities)) {
      changed ||= numbered[index] !== peer;
      return numbered[index];
    }
    changed = true;
    sendStandardAuthorityProjection(projected, true);
    if ((peer.isOp && !projected.isOp) || lostStatefulStandardControl(peer, projected)) {
      resyncDemotedStandardPeer(projected);
    }
    return projected;
  });
  if (!changed) return;
  setState('network.connectedPeers', next);
  broadcastDeviceList();
  bus.emit('network:role-badge-update');
}

function resyncDemotedStandardPeer(peer: ConnectedPeer): void {
  const conn = peer.conn as DataConnection | null;
  if (peer.status !== 'connected' || !conn?.open) return;
  // Reconcile optimistic settings that raced the revoke. The ordered link
  // delivers this after OPERATOR_REVOKE, without emitting toggle toasts.
  bus.emit('effects:resync-peer', conn);
  safeSend(conn, {
    type: MSG.REPEAT_MODE,
    value: getState('playlist.repeatMode') || 0,
    _bootstrap: true,
  });
  safeSend(conn, {
    type: MSG.SHUFFLE_MODE,
    value: !!getState('playlist.isShuffle'),
    _bootstrap: true,
  });
}

function reprojectStandardAuthorityForKey(key: string, silent = false): void {
  if (!isStandardRoom()) return;
  const peers = getState('network.connectedPeers');
  let changed = false;
  const next = peers.map((peer) => {
    if (standardRoomAuthorityKey(peer) !== key) return peer;
    const projected = projectStandardPeerAuthority(peer);
    const capabilities = projected.roomCapabilities ?? [];
    if (projected.isOp === peer.isOp && sameCapabilities(peer.roomCapabilities, capabilities)) {
      return peer;
    }
    changed = true;
    sendStandardAuthorityProjection(projected, silent);
    if ((peer.isOp && !projected.isOp) || lostStatefulStandardControl(peer, projected)) {
      resyncDemotedStandardPeer(projected);
    }
    return projected;
  });
  if (changed) setState('network.connectedPeers', next);
}

function normalizeConnectionIdentity(
  identity: StandardRoomMemberIdentity | null | undefined,
): StandardRoomMemberIdentity | null {
  if (
    !identity ||
    identity.isAuthenticated !== true ||
    typeof identity.memberId !== 'string' ||
    !identity.memberId ||
    !Number.isSafeInteger(identity.memberDisplayNumber) ||
    typeof identity.nickname !== 'string' ||
    !identity.nickname.trim()
  ) {
    return null;
  }
  return identity;
}

function findStandardPeerByAuthorityKey(key: string): ConnectedPeer | null {
  return (
    getState('network.connectedPeers').find((peer) => standardRoomAuthorityKey(peer) === key) ??
    null
  );
}

function localStandardHostAuthorityKey(): string | null {
  if (!isStandardRoom() || getState('network.appRole') !== 'host' || getState('network.hostConn')) {
    return null;
  }
  const memberId = getState('network.myMemberId')?.trim();
  if (getState('network.myMemberAuthenticated') && memberId) return memberId;
  const peerId = getState('network.myId');
  return peerId ? `peer:${peerId}` : null;
}

function isLocalStandardHostMember(key: string): boolean {
  return localStandardHostAuthorityKey() === key;
}

function isOnlyLiveStandardMemberDevice(
  peer: ConnectedPeer,
  peers: readonly ConnectedPeer[],
): boolean {
  if (!isStandardRoom()) return true;
  const key = standardRoomAuthorityKey(peer);
  if (isLocalStandardHostMember(key)) return false;
  return !peers.some(
    (candidate) =>
      candidate.conn !== peer.conn &&
      candidate.status === 'connected' &&
      standardRoomAuthorityKey(candidate) === key,
  );
}

function hasRemainingStandardMemberDevice(
  departedPeer: ConnectedPeer | undefined,
  peers: readonly ConnectedPeer[],
): boolean {
  if (!departedPeer || !isStandardRoom()) return false;
  const key = standardRoomAuthorityKey(departedPeer);
  if (isLocalStandardHostMember(key)) return true;
  return peers.some(
    (candidate) => candidate.status === 'connected' && standardRoomAuthorityKey(candidate) === key,
  );
}

/**
 * Tell the room that an established connection ended: the host in a toast and
 * everyone in the chat. A person who still has another device here did not
 * leave, so the toast names only the device that is gone.
 */
function announceHostPeerDeparture(
  departure: HostPeerDeparture,
  toastKey: 'toast.device_disconnected' | 'toast.device_conn_error',
): void {
  if (!getState('setup.sessionStarted')) return;
  // A host that leaves closes every connection itself: no guest left then.
  if (getState('network.isIntentionalDisconnect')) return;
  const { peer, remainingPeers, connection, label } = departure;
  const personRemains = hasRemainingStandardMemberDevice(peer, remainingPeers);
  if (!connection || !_removedConnections.has(connection)) {
    showDepartureToast(t(toastKey, { name: personRemains ? deviceDisplayName(peer) : label }));
  }
  if (!personRemains) {
    broadcastSystemMessage('chat.peer_disconnected', { name: peer.label ?? label });
  }
}

function grantStandardRoomAuthority(key: string, permissions: StandardRoomPermissionSet): boolean {
  if (!isStandardRoom() || getState('network.hostConn')) return false;
  const target = findStandardPeerByAuthorityKey(key);
  if (!target) return false;
  grantStandardRoomAdministrator(target, permissions);
  reprojectStandardAuthorityForKey(key);
  broadcastDeviceList();
  return true;
}

function revokeStandardRoomAuthority(key: string, silent = false): boolean {
  if (!isStandardRoom() || getState('network.hostConn')) return false;
  const existed = getStandardRoomAdministratorByKey(key) !== null;
  revokeStandardRoomAdministratorByKey(key);
  reprojectStandardAuthorityForKey(key, silent);
  broadcastDeviceList();
  return existed;
}

function updateStandardRoomAuthority(key: string, permissions: StandardRoomPermissionSet): boolean {
  if (!isStandardRoom() || getState('network.hostConn')) return false;
  if (!updateStandardRoomAdministratorPermissions(key, permissions)) return false;
  // The member is still an administrator; this frame only refreshes the
  // capability projection and must not look like a fresh promotion.
  reprojectStandardAuthorityForKey(key, true);
  broadcastDeviceList();
  return true;
}

function kickStandardRoomAuthorityKey(key: string): number {
  if (!isStandardRoom() || getState('network.hostConn')) return 0;
  // The host's own account stays. One other device of it leaves through
  // network:kick-physical-device.
  if (isLocalStandardHostMember(key)) return 0;
  const targets = getState('network.connectedPeers').filter(
    (peer) => standardRoomAuthorityKey(peer) === key,
  );
  for (const target of targets) {
    const conn = target.conn as DataConnection | null;
    if (!conn?.open) continue;
    _removedConnections.add(conn);
    safeSend(conn, { type: MSG.KICK_DEVICE });
    setManagedTimer(
      'kick-close-' + target.id,
      () => {
        try {
          conn.close();
        } catch {
          /* noop */
        }
      },
      300,
    );
  }
  // The removal window says what happened; a second notice about the permission
  // would only read as another event. So the right ends after the kick: a
  // removed device reads nothing more.
  revokeStandardRoomAuthority(key, true);
  return targets.length;
}

function updateStandardConnectionIdentity(
  conn: DataConnection,
  value: StandardRoomMemberIdentity | null,
  clearReason?: StandardRoomIdentityClearReason,
): void {
  if (!isStandardRoom() || getState('network.activeHostConnByPeerId').get(conn.peer) !== conn) {
    return;
  }
  const peers = getState('network.connectedPeers');
  const current = peers.find((peer) => peer.id === conn.peer && peer.conn === conn);
  if (!current) return;

  const identity = normalizeConnectionIdentity(value);
  const previousKey = standardRoomAuthorityKey(current);
  const nextBase: ConnectedPeer = identity
    ? { ...current, memberId: identity.memberId, isAuthenticated: true }
    : { ...current, memberId: undefined, isAuthenticated: false };
  const memberNumber = assignMemberNumber(nextBase, peers, identity?.memberDisplayNumber);
  nextBase.memberDisplayNumber = memberNumber;
  nextBase.label = identity?.nickname ?? getPeerLabelByNumber(memberNumber);
  const nextKey = standardRoomAuthorityKey(nextBase);

  if (clearReason === 'deleted' && current.isAuthenticated && current.memberId) {
    revokeStandardRoomAdministratorByKey(current.memberId);
  }

  // One-off anonymous authority belongs to a physical connection. Logging in
  // must not silently convert it into a persistent account grant.
  if (previousKey !== nextKey && !current.isAuthenticated) {
    revokeStandardRoomAdministratorByKey(previousKey);
  }

  const administrator = getStandardRoomAdministratorByKey(nextKey);
  if (identity && administrator) {
    grantStandardRoomAdministrator(nextBase, administrator.permissions);
  }

  const projected = projectStandardPeerAuthority(nextBase);
  setState(
    'network.connectedPeers',
    peers.map((peer) => (peer.id === conn.peer && peer.conn === conn ? projected : peer)),
  );
  setState('network.peerLabels', {
    ...getState('network.peerLabels'),
    [conn.peer]: projected.label,
  });
  // Sign-in/out, lease refresh/expiry, and account projection repair may
  // temporarily narrow authority, but they are not room-owner grant/revoke
  // actions. Keep the fail-closed state transition while suppressing the
  // misleading administrator-status toast on current clients. A device that
  // loses a right without an account tells its user about that by itself.
  sendStandardAuthorityProjection(projected, true);
  if (identity && !current.isAuthenticated && current.isOp && !projected.isOp) {
    showToast(t('network.op_ended_by_login', { name: projected.label }));
  }
  carryChatMute(previousKey, projected);
  if ((current.isOp && !projected.isOp) || lostStatefulStandardControl(current, projected)) {
    resyncDemotedStandardPeer(projected);
  }
  // Signaling repeats an unchanged identity after every join and lease
  // refresh, and a peer that is still connecting is not in the list yet.
  if (current.status !== 'connected') return;
  if (!changesDeviceListEntry(current, projected)) {
    // This device alone can still wait for its entry to confirm its sign-in.
    if (projected.isAuthenticated) sendDeviceList(conn);
    return;
  }
  broadcastDeviceList();
  bus.emit('network:role-badge-update');
}

const DEPARTURE_TOAST_TIMER = 'device-departure-toast';
/** Long enough to read the toast before a count replaces it. */
const DEPARTURE_TOAST_GAP_MS = 2000;
let departuresInToast = 0;

/** Name the first device that leaves. The ones right after it share one counting toast. */
function showDepartureToast(text: string): void {
  if (getManagedTimer(DEPARTURE_TOAST_TIMER)) {
    departuresInToast += 1;
    return;
  }
  departuresInToast = 1;
  showToast(text);
  armDepartureToast(1);
}

function armDepartureToast(shown: number): void {
  const roomPeerId = getState('network.myId');
  setManagedTimer(
    DEPARTURE_TOAST_TIMER,
    () => {
      if (departuresInToast === shown || getState('network.myId') !== roomPeerId) return;
      showToast(t('toast.devices_disconnected', { count: departuresInToast }));
      armDepartureToast(departuresInToast);
    },
    DEPARTURE_TOAST_GAP_MS,
  );
}

function changesDeviceListEntry(before: ConnectedPeer, after: ConnectedPeer): boolean {
  return (
    before.label !== after.label ||
    before.memberId !== after.memberId ||
    before.memberDisplayNumber !== after.memberDisplayNumber ||
    before.isAuthenticated !== after.isAuthenticated ||
    before.isOp !== after.isOp ||
    !sameCapabilities(before.roomCapabilities, after.roomCapabilities ?? [])
  );
}

// ─── Host: Incoming Connection ──────────────────────────────────────

export function handleHostIncomingConnection(conn: DataConnection): void {
  // PRO rooms have no browser data connections: the room server owns
  // authority and every participant fetches its media itself. A connection
  // can reach a PRO endpoint only through a Peer that outlived its Standard
  // room, so refuse it before it gets a slot, a label or any authority.
  if (getRoomContext().kind === 'pro') {
    log.info('[Host] Refused a data connection in a PRO room:', conn.peer);
    try {
      conn.close();
    } catch {
      /* noop */
    }
    return;
  }
  const peerId = conn.peer;
  // The device list names people by connection id, and guests refuse a list that
  // holds one id twice. The App draws a random id, so only a changed client can
  // carry this host's own; it would hide the list and its own row from everyone.
  if (peerId === getState('network.myId')) {
    log.warn('[Host] Refused a data connection that carries the host id');
    try {
      conn.close();
    } catch {
      /* noop */
    }
    return;
  }
  let connectionEstablished = false;
  let dataChannelOpened = false;
  let preOpenBootstrapHello: ReturnType<typeof snapshotJoinBootstrapHello> = null;
  let bootstrapId: string | null = null;
  let bootstrapPhase: 'awaiting-hello' | 'sending' | 'awaiting-applied' | 'settled' | 'failed' =
    'awaiting-hello';
  let publishedQueueRevision: number | null = null;
  let publishedRepeatMode: number | null = null;
  let publishedShuffle: boolean | null = null;
  let welcomed: ProtocolMsg<'welcome'> | null = null;
  const bootstrapTimerName = `conn-bootstrap-timeout-${peerId}-${++_hostJoinBootstrapToken}`;
  let detectedConnectionType: 'local' | 'remote' | null = null;
  let connectionTypePublished = false;
  let connectionTypeDetectionGeneration = 0;
  const connectedPeers = getState('network.connectedPeers');
  const previousNumber = connectedPeers.find((peer) => peer.id === peerId)?.memberDisplayNumber;
  const activeHostConnByPeerId = getState('network.activeHostConnByPeerId');

  // Duplicate connection handling
  const existingActiveConn = activeHostConnByPeerId.get(peerId);
  const connectionReplaced = !!existingActiveConn && existingActiveConn !== conn;
  const replacedConnectionWasVisible =
    connectionReplaced &&
    connectedPeers.some(
      (peer) =>
        peer.id === peerId && peer.conn === existingActiveConn && peer.status === 'connected',
    );
  if (existingActiveConn && existingActiveConn !== conn) {
    // The old anonymous authority grant belongs to this exact connection and
    // must not leak into a replacement that happens to reuse the peer ID.
    // Preserve its presentation slot while the successor is admitted below.
    const detached = detachHostPeerConnection(peerId, existingActiveConn, {
      preserveLabel: true,
      preserveSlot: true,
    });
    if (!detached) {
      const updatedConns = new Map(getState('network.activeHostConnByPeerId'));
      if (updatedConns.get(peerId) === existingActiveConn) {
        updatedConns.delete(peerId);
        setState('network.activeHostConnByPeerId', updatedConns);
      }
    }
    try {
      if (existingActiveConn.open) {
        existingActiveConn.send({ type: MSG.FORCE_CLOSE_DUPLICATE });
      }
    } catch {
      /* noop */
    }
    try {
      existingActiveConn.close();
    } catch {
      /* noop */
    }
  }

  // Remove lingering peer object with same id
  const peersAfterReplacement = getState('network.connectedPeers');
  for (const lingering of peersAfterReplacement) {
    if (lingering.id !== peerId) continue;
    detachHostPeerConnection(peerId, lingering.conn as DataConnection | null | undefined, {
      preserveLabel: true,
      preserveSlot: true,
    });
  }
  const filtered = getState('network.connectedPeers').filter((p) => p.id !== peerId);
  setState('network.connectedPeers', filtered);
  if (connectionReplaced) {
    // Capability advertisements, frozen delivery routes, and in-flight media
    // belong to the exact authenticated DataConnection, not merely peerId.
    // This is intentionally distinct from a user-visible leave event.
    bus.emit('network:peer-connection-replaced', peerId);
  }

  // Enforce max guests
  if (filtered.length >= MAX_GUEST_SLOTS) {
    // Clean up activeHostConnByPeerId entry set during duplicate handling above
    const cleanupConns = new Map(getState('network.activeHostConnByPeerId'));
    cleanupConns.delete(peerId);
    setState('network.activeHostConnByPeerId', cleanupConns);

    // Release old peer's slot and label — the old conn's close handler
    // will return early (activeHostConnByPeerId guard), so we must clean up here.
    releasePeerSlot(peerId);
    const currentLabels = getState('network.peerLabels');
    if (currentLabels && currentLabels[peerId]) {
      const { [peerId]: _, ...restLabels } = currentLabels;
      setState('network.peerLabels', restLabels);
    }

    const sendFullAndClose = () => {
      try {
        conn.send({
          type: MSG.SESSION_FULL,
          i18nKey: 'network.session_full_detail',
        });
      } catch {
        /* noop */
      }
      setManagedTimer(
        'conn-close-' + conn.peer,
        () => {
          try {
            conn.close();
          } catch {
            /* noop */
          }
        },
        500,
      );
    };
    if (conn.open) sendFullAndClose();
    else conn.on('open', sendFullAndClose);
    return;
  }

  // Allocate slot
  const peerSlotByPeerId = getState('network.peerSlotByPeerId');
  const preferredSlot = peerSlotByPeerId.get(peerId) || null;
  const slot = getAvailablePeerSlot(preferredSlot, peerId);
  if (!slot) {
    const sendFullAndClose = () => {
      try {
        conn.send({
          type: MSG.SESSION_FULL,
          i18nKey: 'network.session_full_detail',
        });
      } catch {
        /* noop */
      }
      try {
        conn.close();
      } catch {
        /* noop */
      }
    };
    if (conn.open) sendFullAndClose();
    else conn.on('open', sendFullAndClose);
    return;
  }
  assignPeerSlot(peerId, slot);
  const connectionIdentity = normalizeConnectionIdentity(conn.roomIdentity);
  const device = connectionDevice(conn);
  const memberDisplayNumber = assignMemberNumber(
    {
      ...device,
      id: peerId,
      slot,
      memberId: connectionIdentity?.memberId,
      isAuthenticated: connectionIdentity !== null,
      memberDisplayNumber: previousNumber,
    },
    filtered,
    connectionIdentity?.memberDisplayNumber,
  );
  const deviceName = connectionIdentity?.nickname ?? getPeerLabelByNumber(memberDisplayNumber);

  // Publish a new map so state subscribers observe the label assignment.
  setState('network.peerLabels', { ...getState('network.peerLabels'), [peerId]: deviceName });

  const activeConns = new Map(getState('network.activeHostConnByPeerId'));
  activeConns.set(peerId, conn);
  setState('network.activeHostConnByPeerId', activeConns);

  const basePeerObj: ConnectedPeer = {
    id: peerId,
    slot,
    label: deviceName,
    status: 'connecting' as string,
    conn,
    isOp: false,
    isDataTarget: false,
    joinOrder: slot,
    memberDisplayNumber,
    lastHeartbeat: performance.now(),
    preloadedQueueItemIds: new Set(),
    connectionType: 'unknown',
    ...device,
    ...(connectionIdentity
      ? {
          memberId: connectionIdentity.memberId,
          isAuthenticated: true,
        }
      : { isAuthenticated: false }),
  };
  const peerObj = projectStandardPeerAuthority(basePeerObj);

  // Re-check max guests before adding (guards against TOCTOU race with concurrent connections)
  const currentPeers = getState('network.connectedPeers');
  if (currentPeers.length >= MAX_GUEST_SLOTS) {
    log.warn(`[Host] Max guests reached during slot allocation for ${peerId}, rejecting`);
    releasePeerSlot(peerId);
    // Clean up activeHostConnByPeerId to prevent stale entry + spurious close handler
    const cleanupConns = new Map(getState('network.activeHostConnByPeerId'));
    cleanupConns.delete(peerId);
    setState('network.activeHostConnByPeerId', cleanupConns);
    // Also drop the peerLabels entry we set above. The conn.on('close')
    // handler short-circuits on `activeHostConnByPeerId.get(peerId) !== conn`
    // (we just deleted it), so without an explicit cleanup here the label
    // stays in state across many failed concurrent joins.
    const labelsAfterReject = getState('network.peerLabels');
    if (labelsAfterReject && peerId in labelsAfterReject) {
      const { [peerId]: _drop, ...restLabels } = labelsAfterReject;
      setState('network.peerLabels', restLabels);
    }
    const sendFullAndClose = () => {
      try {
        conn.send({
          type: MSG.SESSION_FULL,
          i18nKey: 'network.session_full_detail',
        });
      } catch {
        /* noop */
      }
      try {
        conn.close();
      } catch {
        /* noop */
      }
    };
    if (conn.open) sendFullAndClose();
    else conn.on('open', sendFullAndClose);
    return;
  }
  setState('network.connectedPeers', [...currentPeers, peerObj]);

  conn.on('identity', (identity, clearReason) => {
    updateStandardConnectionIdentity(conn, identity, clearReason);
  });

  const welcomeFrame = () => ({
    type: MSG.WELCOME as typeof MSG.WELCOME,
    label: deviceName,
    chatFrozen: getState('network.chatFrozen') || false,
    slowmodeSeconds: getState('network.slowmodeSeconds') || 0,
    filterEnabled: getState('network.filterEnabled') || false,
    settingsEdits: true as const,
    chatMuted: isPeerChatMuted(peerId),
  });

  const publishDetectedConnectionType = (isInitial: boolean): void => {
    if (
      !connectionEstablished ||
      !detectedConnectionType ||
      !conn.open ||
      getState('network.activeHostConnByPeerId').get(peerId) !== conn
    ) {
      return;
    }
    if (isInitial && connectionTypePublished) return;
    publishPeerInDeviceList(conn);
    bus.emit('orchestrator:peer-type-detected', peerId, isInitial);
    connectionTypePublished = true;
  };

  const completeConnection = (): void => {
    if (
      connectionEstablished ||
      bootstrapPhase !== 'settled' ||
      !conn.open ||
      getState('network.activeHostConnByPeerId').get(peerId) !== conn
    ) {
      return;
    }
    clearManagedTimer(bootstrapTimerName);
    connectionEstablished = true;

    // The guest ends the join at any other frame before the exact join baseline.
    // APPLIED has settled on this ordered control channel, so private transport
    // negotiation can now precede playback/file bootstrap without racing entry.
    conn.startBulkFlowControl?.();
    if (!conn.open || getState('network.activeHostConnByPeerId').get(peerId) !== conn) return;

    const peers = getState('network.connectedPeers');
    setState(
      'network.connectedPeers',
      peers.map((peer) =>
        peer.id === peerId && peer.conn === conn
          ? { ...peer, status: 'connected', lastHeartbeat: performance.now() }
          : peer,
      ),
    );

    const connected = getState('network.connectedPeers').find(
      (peer) => peer.id === peerId && peer.conn === conn,
    );
    if (connected) {
      // Identity projection may settle before RTC open. Re-send the complete
      // grant/revoke projection after the live connection boundary so the
      // guest can definitively discard any authority intent retained while
      // disconnected. WELCOME's initial non-operator value is not sufficient:
      // it also precedes a legitimate reconnecting administrator's grant.
      sendStandardAuthorityProjection(connected, true);
      // Its account may have become known only after WELCOME, and the chat
      // rules may have changed since.
      restoreChatMute(connected, welcomed?.chatMuted);
      if (welcomed) catchUpRoomChatRules(conn, welcomed);
    }

    const openedLabel = connected?.label ?? deviceName;
    if (
      !replacedConnectionWasVisible &&
      (!connected || isOnlyLiveStandardMemberDevice(connected, getState('network.connectedPeers')))
    ) {
      broadcastSystemMessage('chat.peer_connected', { name: openedLabel });
    }
    sendLatestPinnedNotice(conn);
    bus.emit('network:peer-connected', conn);
    // A known connection type publishes the peer right below.
    if (!detectedConnectionType) publishPeerInDeviceList(conn);
    bus.emit('network:role-badge-update');
    publishDetectedConnectionType(true);
    log.info(`[Host] ${openedLabel} connection established (peer: ${peerId})`);
  };

  const failJoinBootstrap = (reason: string): void => {
    if (bootstrapPhase === 'settled' || bootstrapPhase === 'failed') return;
    bootstrapPhase = 'failed';
    clearManagedTimer(bootstrapTimerName);
    if (getState('network.activeHostConnByPeerId').get(peerId) !== conn) return;
    log.warn(`[Host] Standard-room join bootstrap failed for ${deviceName}: ${reason}`);
    const departure = detachHostPeerConnection(peerId, conn);
    if (departure) broadcastDeviceList();
    try {
      conn.close('join-bootstrap-failed');
    } catch {
      /* noop */
    }
  };

  const publishQueueAuthority = (refresh: boolean): boolean => {
    let acknowledgements = 0;
    let sent = false;
    let bootstrapFrameIndex = 0;
    let invalidFrame = false;
    bus.emit(
      'network:peer-bootstrap',
      conn,
      (frame) => {
        if (!isJoinBootstrapPayloadFrame(frame, bootstrapFrameIndex)) {
          invalidFrame = true;
          return false;
        }
        const payload = frame as Record<string, unknown>;
        const alreadyPublished =
          refresh &&
          (bootstrapFrameIndex === 0
            ? payload.revision === publishedQueueRevision
            : bootstrapFrameIndex === 1
              ? payload.value === publishedRepeatMode
              : payload.value === publishedShuffle);
        const outgoing = { ...payload };
        if (refresh && bootstrapFrameIndex === 0) {
          // The guest already applied this connection's one-shot baseline.
          // Catch up only a newer queue revision through its ordinary gate.
          delete outgoing.bootstrap;
          outgoing.refresh = true;
        }
        const didSend =
          getState('network.activeHostConnByPeerId').get(peerId) === conn &&
          conn.open &&
          (alreadyPublished || safeSend(conn, outgoing as Parameters<typeof safeSend>[1]));
        if (didSend) {
          if (bootstrapFrameIndex === 0) publishedQueueRevision = payload.revision as number;
          else if (bootstrapFrameIndex === 1) publishedRepeatMode = payload.value as number;
          else publishedShuffle = payload.value as boolean;
          bootstrapFrameIndex += 1;
        }
        return didSend;
      },
      (success) => {
        acknowledgements += 1;
        sent = success;
      },
    );

    return (
      acknowledgements === 1 &&
      sent &&
      !invalidFrame &&
      bootstrapFrameIndex === 3 &&
      conn.open &&
      getState('network.activeHostConnByPeerId').get(peerId) === conn
    );
  };

  const sendJoinBootstrap = (
    hello: NonNullable<ReturnType<typeof snapshotJoinBootstrapHello>>,
  ): void => {
    if (
      bootstrapPhase !== 'awaiting-hello' ||
      !conn.open ||
      getState('network.activeHostConnByPeerId').get(peerId) !== conn
    ) {
      failJoinBootstrap('unexpected HELLO');
      return;
    }

    bootstrapPhase = 'sending';
    bootstrapId = hello.bootstrapId;
    if (!publishQueueAuthority(false)) {
      failJoinBootstrap('queue authority send was not acknowledged');
      return;
    }
    bootstrapPhase = 'awaiting-applied';
  };

  const handleJoinBootstrapData = (data: unknown): void => {
    const hello = snapshotJoinBootstrapHello(data);
    if (hello) {
      sendJoinBootstrap(hello);
      return;
    }

    const applied = snapshotJoinBootstrapApplied(data);
    if (
      applied &&
      bootstrapPhase === 'awaiting-applied' &&
      bootstrapId !== null &&
      applied.bootstrapId === bootstrapId &&
      getState('network.activeHostConnByPeerId').get(peerId) === conn
    ) {
      // Broadcasts exclude this connecting peer while APPLIED crosses the
      // network. Publish any changes before playback/file bootstrap observes
      // the latest host state, without restarting already-connected guests.
      const queueChanged =
        publishedQueueRevision !== getState('playlist.revision') ||
        publishedRepeatMode !== getState('playlist.repeatMode') ||
        publishedShuffle !== getState('playlist.isShuffle');
      if (queueChanged && !publishQueueAuthority(true)) {
        failJoinBootstrap('queue catch-up send was not acknowledged');
        return;
      }
      bootstrapPhase = 'settled';
      clearManagedTimer(bootstrapTimerName);
      completeConnection();
      return;
    }

    failJoinBootstrap(
      applied
        ? 'APPLIED did not match this connection'
        : `unexpected frame (${describeJoinBootstrapFrame(data)})`,
    );
  };

  // Timeout: clean up peer if WebRTC open never fires (ICE stall)
  const openTimerName = 'conn-open-timeout-' + peerId;
  setManagedTimer(
    openTimerName,
    () => {
      if (getState('network.activeHostConnByPeerId').get(peerId) !== conn) return;
      const peers = getState('network.connectedPeers');
      const stale = peers.find(
        (p) => p.id === peerId && p.conn === conn && p.status === 'connecting',
      );
      if (!stale) return;
      log.warn(`[Host] Connection open timeout for ${deviceName}: cleaning up stale peer`);
      const departure = detachHostPeerConnection(peerId, conn);
      if (!departure) return;
      try {
        conn.close('open-timeout');
      } catch {
        /* noop */
      }
      broadcastDeviceList();
    },
    15000,
  );

  conn.on('ice-recovered', () => {
    if (!conn.open || getState('network.activeHostConnByPeerId').get(peerId) !== conn) return;
    bus.emit('network:peer-ice-recovered', conn);
    const generation = ++connectionTypeDetectionGeneration;
    clearManagedTimer('ice-fallback-' + peerId);
    setState(
      'network.connectedPeers',
      getState('network.connectedPeers').map((peer) =>
        peer.id === peerId && peer.conn === conn
          ? { ...peer, connectionType: 'unknown' as const }
          : peer,
      ),
    );
    if (connectionEstablished) broadcastDeviceList();
    void detectConnectionType(conn)
      .then((type) => {
        if (
          generation !== connectionTypeDetectionGeneration ||
          !conn.open ||
          getState('network.activeHostConnByPeerId').get(peerId) !== conn
        )
          return;
        setState(
          'network.connectedPeers',
          getState('network.connectedPeers').map((peer) =>
            peer.id === peerId && peer.conn === conn ? { ...peer, connectionType: type } : peer,
          ),
        );
        detectedConnectionType = type;
        publishDetectedConnectionType(false);
      })
      .catch((error) => log.warn('[Host] Recovered ICE detection failed', error));
  });

  conn.on('open', () => {
    if (getState('network.activeHostConnByPeerId').get(peerId) !== conn) {
      log.debug(`[Host] Ignored late open from replaced connection: ${peerId}`);
      try {
        conn.close();
      } catch {
        /* noop */
      }
      return;
    }
    dataChannelOpened = true;
    clearManagedTimer(openTimerName);
    welcomed = welcomeFrame();
    if (!safeSend(conn, welcomed)) {
      failJoinBootstrap('WELCOME send failed');
      return;
    }

    setManagedTimer(
      bootstrapTimerName,
      () => {
        if (
          bootstrapPhase === 'settled' ||
          bootstrapPhase === 'failed' ||
          getState('network.activeHostConnByPeerId').get(peerId) !== conn
        ) {
          return;
        }
        failJoinBootstrap('timed out');
      },
      JOIN_BOOTSTRAP_TIMEOUT_MS,
    );
    const queuedHello = preOpenBootstrapHello;
    preOpenBootstrapHello = null;
    if (queuedHello) sendJoinBootstrap(queuedHello);

    // Poll for up to 10 seconds while ICE stabilizes, then classify this guest
    // as local or remote.
    const detectionGeneration = ++connectionTypeDetectionGeneration;
    detectConnectionType(conn)
      .then((type) => {
        if (detectionGeneration !== connectionTypeDetectionGeneration) return;
        if (!conn.open || getState('network.activeHostConnByPeerId').get(peerId) !== conn) return;
        const peers = getState('network.connectedPeers');
        const livePeer = peers.find((p) => p.id === peerId && p.conn === conn);
        if (livePeer) {
          // Immutable update: replace peer object with detected connection type
          setState(
            'network.connectedPeers',
            peers.map((p) => (p.id === peerId ? { ...p, connectionType: type } : p)),
          );
        }
        detectedConnectionType = type;
        log.info(`[Host] ${deviceName} connection type: ${type}`);
        publishDetectedConnectionType(true);
        // Worst-case fallback: detectConnectionType returns 'remote' both for
        // genuine WAN peers and for LAN peers whose ICE never produced a
        // succeeded candidate-pair within the 10s polling window. Recheck once
        // after 30s to give late-stabilizing LAN ICE a chance to reclassify.
        // Only acts on a 'remote' → 'local' flip; never demotes 'local'.
        if (type === 'remote' && conn.open) {
          setManagedTimer(
            'ice-fallback-' + peerId,
            async () => {
              if (!conn.open || getState('network.activeHostConnByPeerId').get(peerId) !== conn)
                return;
              const recheck = await detectConnectionType(conn);
              if (detectionGeneration !== connectionTypeDetectionGeneration) return;
              if (!conn.open || getState('network.activeHostConnByPeerId').get(peerId) !== conn)
                return;
              if (recheck !== 'local') return;
              const ps = getState('network.connectedPeers');
              const p = ps.find((x) => x.id === peerId && x.conn === conn);
              if (p && p.connectionType !== 'local') {
                setState(
                  'network.connectedPeers',
                  ps.map((x) => (x.id === peerId ? { ...x, connectionType: 'local' as const } : x)),
                );
                detectedConnectionType = 'local';
                log.info(`[Host] ${deviceName} reclassified as local on fallback`);
                publishDetectedConnectionType(false);
              }
            },
            30000,
          );
        }
      })
      .catch((e) => {
        log.warn('[Host] ICE detection error:', e);
      });
  });

  conn.on('data', (data: unknown) => {
    try {
      if (!dataChannelOpened) {
        const hello = snapshotJoinBootstrapHello(data);
        if (!hello || preOpenBootstrapHello || bootstrapPhase !== 'awaiting-hello') {
          preOpenBootstrapHello = null;
          failJoinBootstrap('invalid pre-open frame');
          return;
        }
        preOpenBootstrapHello = hello;
        return;
      }
      if (!connectionEstablished) {
        handleJoinBootstrapData(data);
        return;
      }
      // A late duplicate handshake frame has no authority after the exact
      // connection has crossed the application boundary.
      if (snapshotJoinBootstrapHello(data) || snapshotJoinBootstrapApplied(data)) {
        return;
      }
      bus.emit('network:data', data, conn);
    } catch (e) {
      log.error('[Host] Error in handleData', e);
      if (!connectionEstablished) failJoinBootstrap('handler threw');
    }
  });

  conn.on('close', () => {
    clearManagedTimer(bootstrapTimerName);
    log.info(`[Host] Connection closed: ${peerId}`);

    // Ignore stale close events from replaced duplicate connections
    if (getState('network.activeHostConnByPeerId').get(peerId) !== conn) return;

    const departure = detachHostPeerConnection(peerId, conn);
    if (!departure) return;

    bus.emit('network:peer-disconnected', peerId);
    broadcastDeviceList();

    if (connectionEstablished) announceHostPeerDeparture(departure, 'toast.device_disconnected');
    log.info(`[Host] ${departure.label} disconnected`);
  });

  conn.on('error', (err: unknown) => {
    clearManagedTimer(bootstrapTimerName);
    log.error('[Host] Connection error:', err);

    if (getState('network.activeHostConnByPeerId').get(peerId) !== conn) {
      try {
        conn.close('transport-error');
      } catch {
        /* noop */
      }
      return;
    }

    const departure = detachHostPeerConnection(peerId, conn);
    if (!departure) return;

    bus.emit('network:peer-disconnected', peerId);
    broadcastDeviceList();

    if (connectionEstablished) announceHostPeerDeparture(departure, 'toast.device_conn_error');
    try {
      conn.close('transport-error');
    } catch {
      /* noop */
    }
  });
}

// ─── Host Bus Event Handlers ────────────────────────────────────────

// The heartbeat monitor detached an established guest whose App stopped
// answering. Its own close event no longer speaks for it.
bus.on('network:peer-heartbeat-lost', (departure) => {
  announceHostPeerDeparture(departure, 'toast.device_disconnected');
});

bus.on('network:grant-standard-room-administrator', ({ memberId, permissions }) => {
  if (!memberId) return;
  grantStandardRoomAuthority(memberId, permissions ?? { ...STANDARD_ROOM_FULL_PERMISSIONS });
});

bus.on('network:revoke-standard-room-administrator', ({ memberId }) => {
  if (!memberId) return;
  revokeStandardRoomAuthority(memberId);
});

bus.on('network:update-standard-room-administrator', ({ memberId, permissions }) => {
  if (!memberId) return;
  updateStandardRoomAuthority(memberId, permissions);
});

bus.on('network:standard-room-account-deleted', ({ memberId }) => {
  if (!memberId) return;
  revokeStandardRoomAuthority(memberId);
});

bus.on('network:request-kick-standard-room-member', ({ memberId }) => {
  if (!memberId || getState('network.hostConn')) return;
  const target = findStandardPeerByAuthorityKey(memberId);
  if (kickStandardRoomAuthorityKey(memberId) > 0 && target) {
    showToast(t('toast.device_kicked', { name: target.label || target.id }));
  }
});

bus.on('network:request-kick-standard-room-device', ({ peerId }) => {
  if (!isStandardRoom() || !peerId || getState('network.hostConn')) return;
  const target = getState('network.connectedPeers').find((peer) => peer.id === peerId);
  if (target?.status !== 'connected' || !target.conn?.open) return;
  bus.emit('network:kick-physical-device', peerId);
  showToast(t('toast.physical_device_kicked', { name: deviceDisplayName(target) }));
});

// Signing the physical host in/out changes which verified account, if any,
// owns person-level product authority. Reproject live siblings immediately;
// transport ownership, the host connection, and room teardown stay untouched.
bus.on('state:network.myMemberId', reprojectAllStandardPeerAuthority);
bus.on('state:network.myMemberAuthenticated', reprojectAllStandardPeerAuthority);

// Host: Toggle operator permission on a peer
bus.on('network:toggle-operator', (peerId) => {
  if (!peerId) return;

  // PRO authority is server-issued and represented by room capabilities.
  // Never let the legacy ADMIN event mutate that compatibility projection.
  if (getRoomContext().kind === 'pro') return;

  // Only Host can toggle operator
  const hostConn = getState('network.hostConn');
  if (hostConn) return;

  const connectedPeers = getState('network.connectedPeers');
  const target = connectedPeers.find((peer) => peer.id === peerId);
  if (target) {
    // Account-owner product authority is derived from the signed member
    // projection, never from the legacy ADMIN directory. A stale hidden
    // toggle must not claim to grant/revoke it or emit contradictory toasts.
    if (isVerifiedStandardRoomOwnerDevice(target)) return;
    const conn = target.conn as DataConnection;
    // Bail before mutating shared state if the channel is gone — otherwise the
    // target never receives OPERATOR_GRANT while every other peer's UI shows
    // them as OP, leaving badge state and command authorization out of sync.
    if (!conn || !conn.open) {
      log.warn(`[OP] Cannot toggle operator for ${peerId}: connection not open`);
      return;
    }
    const key = standardRoomAuthorityKey(target);
    const wasGranted = getStandardRoomAdministratorByKey(key) !== null || target.isOp;
    if (wasGranted) revokeStandardRoomAuthority(key);
    else grantStandardRoomAuthority(key, { ...STANDARD_ROOM_FULL_PERMISSIONS });
    announceSystemMessageLocally(wasGranted ? 'chat.cmd_op_revoked' : 'chat.cmd_op_granted', {
      name: target.label,
    });
  }
});

// Host: Kick a connected peer from the session, as an administrator asked. The
// notice goes to whoever pressed (room-control.ts answers the administrator).
bus.on('network:kick-device', (peerId) => {
  if (!peerId) return;

  // Only host can kick
  const hostConn = getState('network.hostConn');
  if (hostConn) return;

  const connectedPeers = getState('network.connectedPeers');
  const target = connectedPeers.find((x) => x.id === peerId);
  if (!target) return;

  const targets = isStandardRoom()
    ? connectedPeers.filter(
        (peer) => standardRoomAuthorityKey(peer) === standardRoomAuthorityKey(target),
      )
    : [target];
  if (isStandardRoom()) {
    revokeStandardRoomAdministratorByKey(standardRoomAuthorityKey(target));
  }
  for (const kickedPeer of targets) {
    const conn = kickedPeer.conn as DataConnection | null;
    if (!conn?.open) continue;
    _removedConnections.add(conn);
    safeSend(conn, { type: MSG.KICK_DEVICE });
    setManagedTimer(
      'kick-close-' + kickedPeer.id,
      () => {
        try {
          conn.close();
        } catch {
          /* noop */
        }
      },
      300,
    );
  }

  log.info(`[Host] Kicked ${targets.length} device(s) for ${target.label || peerId}`);
});

// Disconnect exactly one physical connection while preserving any account-
// level administrator grant carried by its sibling devices.
bus.on('network:kick-physical-device', (peerId) => {
  if (!isStandardRoom() || !peerId || getState('network.hostConn')) return;
  const target = getState('network.connectedPeers').find((peer) => peer.id === peerId);
  const conn = target?.conn as DataConnection | null | undefined;
  if (!target || target.status !== 'connected' || !conn?.open) return;

  _removedConnections.add(conn);
  safeSend(conn, { type: MSG.KICK_DEVICE });
  setManagedTimer(
    'kick-physical-close-' + target.id,
    () => {
      try {
        conn.close();
      } catch {
        /* noop */
      }
    },
    300,
  );
  log.info(`[Host] Disconnected physical device ${target.id} for ${target.label || peerId}`);
});

// Host: the signaling Worker committed a Standard-room PIN change with
// "Everyone rejoins" (network/standard-room-pin.ts). Remove every other
// device, including this owner's other devices and administrators. Their
// account-linked grants stay, so those people regain them when they re-enter
// with the new PIN; anonymous grants end with the departed connection.
bus.on('network:room-pin-revoke-present', (reason) => {
  if (!isStandardRoom() || getState('network.hostConn')) return;
  let removed = 0;
  for (const peer of getState('network.connectedPeers')) {
    const conn = peer.conn as DataConnection | null;
    if (!conn?.open) continue;
    _removedConnections.add(conn);
    safeSend(conn, { type: MSG.KICK_DEVICE, reason });
    removed += 1;
    setManagedTimer(
      'kick-close-' + peer.id,
      () => {
        try {
          conn.close();
        } catch {
          /* noop */
        }
      },
      300,
    );
  }
  log.info(`[Host] Removed ${removed} device(s) after the room PIN changed (${reason})`);
});

/** The name each account in a device list goes by: its first device's label. */
function accountLabels(list: readonly DeviceInfo[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const device of list) {
    if (!device.isAuthenticated || !device.memberId || labels.has(device.memberId)) continue;
    labels.set(device.memberId, device.label);
  }
  return labels;
}

// Tell the room about a new nickname. This listener stays ahead of the one that
// stores the list, because it compares the new list with the stored one. A
// sign-in or sign-out changes the account behind a device, so it is no rename.
bus.on('network:device-list', (list) => {
  if (!isStandardRoom() || !Array.isArray(list)) return;
  const previous = accountLabels(getState('network.lastKnownDeviceList') || []);
  for (const [memberId, name] of accountLabels(list as DeviceInfo[])) {
    const old = previous.get(memberId);
    if (old === undefined || old === name) continue;
    // The person who renamed already has an answer of their own.
    for (const peer of getState('network.connectedPeers')) {
      if (peer.status !== 'connected' || peer.memberId === memberId) continue;
      sendSystemMessage(peer.conn as DataConnection | null, 'chat.peer_renamed', { old, name });
    }
    if (getState('network.myMemberId') !== memberId) {
      announceSystemMessageLocally('chat.peer_renamed', { old, name });
    }
  }
});

bus.on('network:device-list', (list) => {
  if (Array.isArray(list)) {
    setState('network.lastKnownDeviceList', list as DeviceInfo[]);
    bus.emit('network:device-list-update', list);
  }
});
