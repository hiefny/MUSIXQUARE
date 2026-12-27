import { getState } from '../core/state.ts';
import { getRoomContext, isStandardRoomRole } from './authority.ts';

/**
 * What reloading this page costs the person in their room: a Standard room's
 * host has to open a new one (its code ends with the page even before Start),
 * and anyone else in a room has to enter it again. Null outside a room.
 */
export function getReloadRoomCost(): 'reopen' | 'rejoin' | null {
  if (isStandardRoomRole('host')) return 'reopen';
  if (getState('setup.sessionStarted') || getRoomContext().roomId !== null) return 'rejoin';
  return null;
}
