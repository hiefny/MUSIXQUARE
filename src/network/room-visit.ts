/**
 * MUSIXQUARE — Room Visit Key
 *
 * A random key for this tab's visit to one Standard room. A device without an
 * account has a new connection id after every reload, so the host compares this
 * key to give the device that comes back its own number. It names nobody, only
 * the host reads it, it is new for every room and it ends with the tab.
 */

import { ROOM_VISIT_KEY } from '../core/navigation-contract.ts';

const VISIT_KEY_PATTERN = /^[0-9a-f]{32}$/;

let _visit: { hostId: string; key: string } | null = null;

function readKeptVisitKey(hostId: string): string | undefined {
  try {
    const kept = globalThis.sessionStorage?.getItem(ROOM_VISIT_KEY)?.split(':');
    return kept?.[0] === hostId && isRoomVisitKey(kept[1]) ? kept[1] : undefined;
  } catch {
    return undefined;
  }
}

export function isRoomVisitKey(value: unknown): value is string {
  return typeof value === 'string' && VISIT_KEY_PATTERN.test(value);
}

/** The key of this tab for the room of `hostId`, or undefined without secure randomness. */
export function getRoomVisitKey(hostId: string): string | undefined {
  if (_visit?.hostId === hostId) return _visit.key;
  let key = readKeptVisitKey(hostId);
  if (!key) {
    if (typeof globalThis.crypto?.getRandomValues !== 'function') return undefined;
    key = [...globalThis.crypto.getRandomValues(new Uint8Array(16))]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    try {
      globalThis.sessionStorage?.setItem(ROOM_VISIT_KEY, `${hostId}:${key}`);
    } catch {
      // Refused storage: the key lasts until the next reload.
    }
  }
  _visit = { hostId, key };
  return key;
}
