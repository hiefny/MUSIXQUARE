/**
 * MUSIXQUARE — Room Control Plane
 *
 * Owns participant-removal requests and delegated chat administration for the
 * browser-hosted room transport. Clock synchronization deliberately does not
 * import or mutate these authority surfaces.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { MSG, MAX_MSG_LENGTH, MAX_SENDER_LABEL_LENGTH } from '../core/constants.ts';
import type { DataConnection } from '../types/index.ts';
import { registerHandlers } from './protocol.ts';
import { isPeerChatMuted } from './chat-mutes.ts';
import { safeSend } from './peer-state.ts';
import { isNoticeOff, sendSystemMessage } from '../chat/protocol.ts';
import { parseOnOff, parseSlowmodeSeconds } from '../chat/command-syntax.ts';
import {
  clearRoomChat,
  filterRoomChat,
  freezeRoomChat,
  muteRoomPeer,
  publishRoomNotice,
  slowRoomChat,
  takeRoomNoticeDown,
} from '../chat/moderation.ts';
import { getRoomContext, isCoordinator, verifyPeerCapability } from '../rooms/authority.ts';
import { findRoomMemberDevice, parseMemberNumber } from '../rooms/member-directory.ts';

export type RequestedKickScope = 'member' | 'physical';
type KickTargetResolver = (
  data: Record<string, unknown>,
  conn: DataConnection,
  scope: RequestedKickScope,
) => string | null;

/**
 * Resolve the exact live peer that a browser-hosted room-control request may
 * remove. The sync compatibility facade performs the coarse physical-host
 * check before calling this canonical room-context implementation.
 */
export function resolveRoomControlKickTarget(
  data: Record<string, unknown>,
  conn: DataConnection,
  scope: RequestedKickScope,
): string | null {
  const room = getRoomContext();
  if (!isCoordinator()) return null;
  if (room.kind === 'pro') {
    if (
      room.role !== 'coordinator' ||
      !room.coordinatorId ||
      room.epoch < 1 ||
      !room.capabilities.includes('members.manage') ||
      room.roomId !== getState('network.sessionCode')
    ) {
      return null;
    }
  }

  const senderId = conn?.peer;
  if (!senderId || !conn.open || !verifyPeerCapability(conn, 'members.manage')) return null;

  const peers = getState('network.connectedPeers');
  const activeConnections = getState('network.activeHostConnByPeerId');
  const sender = peers.find(
    (peer) =>
      peer.id === senderId &&
      peer.conn === conn &&
      peer.status === 'connected' &&
      activeConnections.get(senderId) === conn,
  );
  if (!sender) return null;

  const targetPeerId = data.targetPeerId as string;
  const coordinatorTransportId = getState('network.myId');
  if (
    targetPeerId === senderId ||
    targetPeerId === coordinatorTransportId ||
    targetPeerId === room.coordinatorId
  ) {
    return null;
  }

  const target = peers.find((peer) => peer.id === targetPeerId);
  const targetConnection = target?.conn as DataConnection | null | undefined;
  if (
    !target ||
    target.status !== 'connected' ||
    !targetConnection?.open ||
    activeConnections.get(targetPeerId) !== targetConnection
  ) {
    return null;
  }

  if (room.kind === 'standard') {
    const sameClaimedMember =
      typeof sender.memberId === 'string' &&
      sender.memberId.length > 0 &&
      sender.memberId === target.memberId;
    const sameAuthenticatedMember =
      sameClaimedMember && sender.isAuthenticated === true && target.isAuthenticated === true;

    if (scope === 'member') {
      // Member-wide removal also revokes account authority, so it must never
      // target the caller's own account or another administrator.
      if (target.isOp || sameClaimedMember) return null;
    } else {
      // Exact removal may disconnect a verified sibling connection while
      // preserving the shared account grant. Unverified identity collisions
      // fail closed, and administrators from other accounts remain protected.
      if (
        (sameClaimedMember && !sameAuthenticatedMember) ||
        (target.isOp && !sameAuthenticatedMember)
      ) {
        return null;
      }
    }
  }

  return targetPeerId;
}

function resolveChatTargetForHost(
  arg: string,
): { peerId: string; label: string; memberId?: string } | null {
  if (parseMemberNumber(arg) === 0) return null;
  const activeConnections = getState('network.activeHostConnByPeerId');
  const peers = getState('network.connectedPeers').filter(
    (peer) =>
      peer.status === 'connected' &&
      peer.conn?.open &&
      activeConnections.get(peer.id) === peer.conn,
  );
  const peer = findRoomMemberDevice(peers, arg);
  return peer ? { peerId: peer.id, label: peer.label, memberId: peer.memberId } : null;
}

function handleRequestChatCommand(data: Record<string, unknown>, conn: DataConnection): void {
  const hostConn = getState('network.hostConn');
  if (hostConn) return;

  const peerId = conn?.peer;
  if (!peerId) return;

  const peers = getState('network.connectedPeers');
  const peer = peers.find((candidate) => candidate.id === peerId && candidate.conn === conn);
  if (!peer) return;

  const command = data.command as string;
  const args = (data.args as string[]) || [];
  // The asking device shows nothing by itself, so a refusal has to reach it.
  if (getRoomContext().kind === 'standard') {
    const capability = command === 'notice' ? 'chat.notice' : 'room.configure';
    if (!verifyPeerCapability(conn, capability)) {
      sendSystemMessage(conn, 'chat.cmd_no_permission');
      return;
    }
  } else if (!peer.isOp) {
    return;
  }

  // The asking device checks the arguments before it sends them, so a value
  // that is wrong here did not come from the command line and gets no answer.
  switch (command) {
    case 'freeze': {
      const on = parseOnOff(args[0]);
      if (on !== null) freezeRoomChat(on);
      break;
    }
    case 'mute':
    case 'unmute': {
      const targetArg = args[0];
      if (!targetArg) return;
      const target = resolveChatTargetForHost(targetArg);
      if (!target) {
        sendSystemMessage(conn, 'chat.cmd_target_not_found', { target: targetArg });
        return;
      }
      const isOwnMember = !!peer.memberId && peer.memberId === target.memberId;
      if (command === 'mute' && (target.peerId === peer.id || isOwnMember)) {
        sendSystemMessage(conn, 'chat.cmd_self_refused');
        return;
      }
      muteRoomPeer(target, command === 'mute');
      break;
    }
    case 'clear':
      clearRoomChat();
      break;
    case 'slowmode': {
      const seconds = parseSlowmodeSeconds(args[0]);
      if (seconds !== null) slowRoomChat(seconds);
      break;
    }
    case 'filter': {
      const on = parseOnOff(args[0]);
      if (on !== null) filterRoomChat(on);
      break;
    }
    case 'notice': {
      const text = args.join(' ').trim().slice(0, MAX_MSG_LENGTH);
      if (!text) return;
      if (isNoticeOff(text)) {
        takeRoomNoticeDown();
        sendSystemMessage(conn, 'chat.cmd_notice_off');
        break;
      }
      if (isPeerChatMuted(peerId)) {
        sendSystemMessage(conn, 'chat.muted_placeholder');
        return;
      }
      publishRoomNotice((peer.label || 'OP').substring(0, MAX_SENDER_LABEL_LENGTH), text);
      break;
    }
    default:
      log.warn(`[RoomControl] Unknown chat command from operator: ${command}`);
  }
}

/** Tell the administrator who asked that the removal happened, as the host's own press does. */
function confirmKick(
  conn: DataConnection,
  i18nKey: 'toast.device_kicked' | 'toast.physical_device_kicked',
  i18nParams: Record<string, string>,
): void {
  safeSend(conn, { type: MSG.OPERATOR_TOAST, i18nKey, i18nParams });
}

function findKickTarget(targetPeerId: string) {
  return getState('network.connectedPeers').find((peer) => peer.id === targetPeerId);
}

export function initRoomControl(resolveKickTarget: KickTargetResolver): void {
  function handleRequestKickDevice(data: Record<string, unknown>, conn: DataConnection): void {
    const targetPeerId = resolveKickTarget(data, conn, 'member');
    if (!targetPeerId) return;

    const name = findKickTarget(targetPeerId)?.label || targetPeerId;
    bus.emit('network:kick-device', targetPeerId);
    confirmKick(conn, 'toast.device_kicked', { name });
  }

  function handleRequestKickPhysicalDevice(
    data: Record<string, unknown>,
    conn: DataConnection,
  ): void {
    // PRO removals are server-authoritative (`/presence/kick`). Never let a
    // peer frame bypass the Worker’s owner/administrator protections.
    if (getRoomContext().kind !== 'standard') return;
    const targetPeerId = resolveKickTarget(data, conn, 'physical');
    if (!targetPeerId) return;

    const devicePlatform = findKickTarget(targetPeerId)?.devicePlatform ?? 'other';
    bus.emit('network:kick-physical-device', targetPeerId);
    // The administrator's App writes the device's name in its own language.
    confirmKick(conn, 'toast.physical_device_kicked', { deviceId: targetPeerId, devicePlatform });
  }

  registerHandlers({
    [MSG.REQUEST_KICK_DEVICE]: handleRequestKickDevice,
    [MSG.REQUEST_KICK_PHYSICAL_DEVICE]: handleRequestKickPhysicalDevice,
    [MSG.REQUEST_CHAT_COMMAND]: handleRequestChatCommand,
  });

  log.info('[RoomControl] Handlers registered');
}
