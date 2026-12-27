import type { PlaybackOrigin, QueueItemId } from '../types/index.ts';

// Previous of a Standard host leads to a track that has not played yet. When it
// cannot play, the queue goes on in the same direction, and back to the track
// where the person started when nothing before it plays.

let _walk: { targetQueueItemId: QueueItemId; origin: PlaybackOrigin | null } | null = null;

/** Every track start calls this. One that Previous did not lead to ends the walk. */
export function setPreviousWalk(
  targetQueueItemId: QueueItemId,
  origin: PlaybackOrigin | null | undefined,
): void {
  _walk = origin === undefined ? null : { targetQueueItemId, origin };
}

/** The track plays, so what happens to it later has nothing to do with Previous. */
export function endPreviousWalk(): void {
  _walk = null;
}

/**
 * Where the person pressed Previous, when it led to this track and that one has
 * not played yet. Null when nothing was selected then, undefined without a walk.
 */
export function getPreviousWalkOrigin(
  queueItemId: QueueItemId | null,
): PlaybackOrigin | null | undefined {
  return _walk && _walk.targetQueueItemId === queueItemId ? _walk.origin : undefined;
}
