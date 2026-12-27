/**
 * MUSIXQUARE — Standard-room Chat Mutes
 *
 * `/mute` is said about a person, so the host's device keeps it by person: by
 * the account on every device that is signed in, and by the connection of a
 * device that is not. It lasts until `/unmute` or the end of the room.
 */

import { fitToMessageLength } from '../chat/message-length.ts';
import { MSG, MAX_SENDER_LABEL_LENGTH, PEER_NAME_PREFIX } from '../core/constants.ts';
import { getState, setState } from '../core/state.ts';
import type { ConnectedPeer, DataConnection, ProtocolMsg } from '../types/index.ts';
import { safeSend } from './peer-state.ts';
import { standardRoomAuthorityKey, standardRoomMemberPeers } from './standard-room-authority.ts';

/** The key of a device that is not signed in, or that has left. */
function connectionKey(peerId: string): string {
  return standardRoomAuthorityKey({ id: peerId });
}

/**
 * The frame that mutes or unmutes one device. Receivers refuse a label over the
 * limit, and a nickname of emoji can be longer.
 */
export function chatMuteFrame(
  targetId: string,
  label: string,
  on: boolean,
): ProtocolMsg<'chat-mute'> | ProtocolMsg<'chat-unmute'> {
  return {
    type: on ? MSG.CHAT_MUTE : MSG.CHAT_UNMUTE,
    targetId,
    targetLabel: fitToMessageLength(label, MAX_SENDER_LABEL_LENGTH) || PEER_NAME_PREFIX,
  };
}

/** Tell a device whether it may chat, without a line in its chat. */
function sendChatMuteState(peer: ConnectedPeer, on: boolean): void {
  if (peer.status !== 'connected') return;
  safeSend(peer.conn as DataConnection | null, {
    ...chatMuteFrame(peer.id, peer.label, on),
    silent: true,
  });
}

export function isPeerChatMuted(peerId: string): boolean {
  const muted = getState('network.mutedPeers');
  if (muted.size === 0) return false;
  const peer = getState('network.connectedPeers').find((candidate) => candidate.id === peerId);
  return muted.has(peer ? standardRoomAuthorityKey(peer) : connectionKey(peerId));
}

/** Mute or unmute the person behind one device, on every device of theirs. */
export function setPersonChatMuted(peerId: string, on: boolean): void {
  const devices = standardRoomMemberPeers(peerId);
  const muted = new Set(getState('network.mutedPeers'));
  if (on) {
    muted.add(devices[0] ? standardRoomAuthorityKey(devices[0]) : connectionKey(peerId));
  } else {
    // A signed-in device may also be muted from a time when it was not.
    muted.delete(connectionKey(peerId));
    for (const device of devices) {
      muted.delete(standardRoomAuthorityKey(device));
      muted.delete(connectionKey(device.id));
    }
  }
  setState('network.mutedPeers', muted);
  // The named device learns it from the line that everybody gets.
  for (const device of devices) if (device.id !== peerId) sendChatMuteState(device, on);
}

/**
 * Give a device that has just entered the mute its person already has, or lift
 * the one WELCOME told it about.
 */
export function restoreChatMute(peer: ConnectedPeer, welcomedMuted = false): void {
  const muted = isPeerChatMuted(peer.id);
  if (muted || welcomedMuted) sendChatMuteState(peer, muted);
}

/** Signing in or out does not lift a mute, and an account brings its own along. */
export function carryChatMute(previousKey: string, peer: ConnectedPeer): void {
  const nextKey = standardRoomAuthorityKey(peer);
  if (previousKey === nextKey) return;
  const muted = getState('network.mutedPeers');
  if (muted.has(previousKey) && !muted.has(nextKey)) {
    setState('network.mutedPeers', new Set([...muted, nextKey]));
    for (const device of standardRoomMemberPeers(peer.id)) sendChatMuteState(device, true);
    return;
  }
  restoreChatMute(peer);
}
