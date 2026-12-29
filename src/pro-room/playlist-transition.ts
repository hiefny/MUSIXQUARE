import type { PlaylistItem, QueueItemId } from '../types/index.ts';

/** Stable queue identities removed by one accepted PRO playlist projection. */
export function findRemovedProRoomQueueItemIds(
  previousItems: readonly PlaylistItem[],
  nextItems: readonly PlaylistItem[],
): QueueItemId[] {
  const survivingIds = new Set(nextItems.map((item) => item.queueItemId));
  return previousItems
    .map((item) => item.queueItemId)
    .filter((queueItemId) => !survivingIds.has(queueItemId));
}
