/**
 * The next track that is on its way to this device.
 *
 * Nobody waits for it: the music plays on. So the header stays quiet and its
 * playlist row shows a ring until the file is here (owner decision 2027-01-01),
 * the same on every path the file can take.
 */
import { getState } from '../core/state.ts';
import type { QueueItemId } from '../types/index.ts';

/** The state that `arrivingNextTrackId` reads; the last changes with every piece. */
export const ARRIVING_NEXT_TRACK_STATE = [
  'state:preload.downloadingQueueItemId',
  'state:preload.activeTarget',
  'state:preload.sessionState',
] as const;

export function arrivingNextTrackId(): QueueItemId | null {
  // Only the file of this target is kept. The download of a former next track
  // can run on for a while after another track was selected.
  const target = getState('preload.activeTarget');
  if (!target?.queueItemId) return null;
  if (getState('preload.downloadingQueueItemId') === target.queueItemId) return target.queueItemId;

  // Straight from the host: the target stays after the end of its preload, so
  // the receive session says whether it still goes on.
  const session = getState('preload.sessionState').get(Number(target.sessionId));
  return session && !session.skipped && !session.finalized ? session.queueItemId : null;
}
