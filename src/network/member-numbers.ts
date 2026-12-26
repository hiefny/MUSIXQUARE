/**
 * MUSIXQUARE — Standard-room Member Numbers
 *
 * The number a person carries in the room (#3). Only the host's device sees
 * every connection, so it alone gives the numbers out: a device's own seat
 * says nothing about a person with several devices, and the number signaling
 * suggests for an account does not know the anonymous devices.
 */

import { MAX_GUEST_SLOTS } from '../core/constants.ts';
import { getState } from '../core/state.ts';
import type { ConnectedPeer } from '../types/index.ts';
import { standardRoomAuthorityKey } from './standard-room-authority.ts';

/** The host's own account. Every other person has 1 or more. */
const HOST_MEMBER_NUMBER = 0;

/**
 * How long a number stays with the person who left. In the chat the next
 * person would otherwise read as the one who just went.
 */
const MEMBER_NUMBER_HOLD_MS = 10 * 60_000;

type NumberedPeer = Pick<
  ConnectedPeer,
  'id' | 'slot' | 'memberId' | 'isAuthenticated' | 'memberDisplayNumber' | 'visitKey'
>;

let _roomPeerId: string | null = null;
const _numberByMemberId = new Map<string, number>();
/**
 * Numbers of people who left, the longest-held one first. An entry stays while
 * its number is in use, so that a try to come back that fails does not lose it.
 */
const _heldNumbers = new Map<number, { key: string; untilMs: number }>();

function enterRoom(): void {
  const roomPeerId = getState('network.myId');
  if (!roomPeerId || roomPeerId === _roomPeerId) return;
  _roomPeerId = roomPeerId;
  _numberByMemberId.clear();
  _heldNumbers.clear();
}

function isPersonNumber(value: number | undefined): value is number {
  return Number.isSafeInteger(value) && value! >= 1 && value! <= MAX_GUEST_SLOTS;
}

/**
 * Who a number waits for: the account, or without one the tab that left. A
 * reload gives that tab a new connection, but not a new visit key.
 */
function returnKey(peer: NumberedPeer): string {
  return peer.visitKey && !(peer.isAuthenticated && peer.memberId)
    ? `visit:${peer.visitKey}`
    : standardRoomAuthorityKey(peer);
}

function holdNumber(number: number, key: string): void {
  _heldNumbers.delete(number);
  _heldNumbers.set(number, { key, untilMs: Date.now() + MEMBER_NUMBER_HOLD_MS });
}

/**
 * Keep the number of a device that left from the next person. Another device
 * of the same person may still have it, but that one can fail to get in.
 */
export function holdDepartedMemberNumber(departed: NumberedPeer): void {
  enterRoom();
  const number = departed.memberDisplayNumber;
  if (isPersonNumber(number)) holdNumber(number, returnKey(departed));
}

/**
 * The number of the person behind `peer`. A person keeps one number on every
 * device, while signing in or out, and after coming back to the same room, as
 * long as nobody else has it. A new person gets the seat number of the device,
 * or another free one while the seat number belongs to somebody who just left.
 */
export function assignMemberNumber(
  peer: NumberedPeer,
  peers: readonly NumberedPeer[],
  suggestion?: number,
): number {
  enterRoom();
  const memberId = peer.isAuthenticated ? peer.memberId : undefined;
  if (
    memberId &&
    getState('network.myMemberAuthenticated') &&
    memberId === getState('network.myMemberId')
  ) {
    return HOST_MEMBER_NUMBER;
  }

  // A copied tab has the same visit key, but is another device in the room.
  const authorityKey = standardRoomAuthorityKey(peer);
  const others = peers.filter((candidate) => candidate.id !== peer.id);
  const ownElsewhere = others.find(
    (candidate) =>
      standardRoomAuthorityKey(candidate) === authorityKey &&
      isPersonNumber(candidate.memberDisplayNumber),
  )?.memberDisplayNumber;
  const key = returnKey(peer);
  const taken = new Set(others.map((candidate) => candidate.memberDisplayNumber));
  const now = Date.now();
  // The number of the last visit, when more than one waits for this person.
  let ownHeld: number | undefined;
  for (const [held, { key: heldKey, untilMs }] of _heldNumbers) {
    if (untilMs <= now) _heldNumbers.delete(held);
    else if (heldKey === key && !taken.has(held)) ownHeld = held;
  }
  const isFree = (value: number | undefined): boolean =>
    isPersonNumber(value) &&
    !taken.has(value) &&
    (!_heldNumbers.has(value) || _heldNumbers.get(value)!.key === key);

  const previous = peer.memberDisplayNumber;
  const current = isPersonNumber(previous) && !taken.has(previous) ? previous : undefined;
  let number =
    ownElsewhere ??
    current ??
    [memberId ? _numberByMemberId.get(memberId) : undefined, ownHeld, suggestion, peer.slot].find(
      isFree,
    );
  if (number === undefined) {
    number = 1;
    while (number <= MAX_GUEST_SLOTS && !isFree(number)) number += 1;
    // Holding a number never keeps anybody out of the room.
    if (number > MAX_GUEST_SLOTS) {
      number = [..._heldNumbers.keys()].find((held) => !taken.has(held)) ?? MAX_GUEST_SLOTS;
    }
  }
  if (current !== undefined && current !== number) holdNumber(current, key);
  if (memberId) _numberByMemberId.set(memberId, number);
  return number;
}
