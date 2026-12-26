import { getState } from '../core/state.ts';
import type { QueueItemId } from '../types/index.ts';

// Order of the videos inside a YouTube playlist row in a Standard room. Only
// the host uses it and names the exact video to every participant. A PRO room's
// server has its own order (playlistVideoOrder in cloudflare/pro-room-queue-mode.ts).

/** One random order per row, kept until shuffle is switched, so a later round repeats it. */
const _shuffledIndexes = new Map<QueueItemId, readonly number[]>();
/** The video that the current pass through a row started with. */
let _pass: { queueItemId: QueueItemId; startIndex: number } | null = null;

export function resetPlaylistVideoOrder(): void {
  _shuffledIndexes.clear();
  _pass = null;
}

/** A selected video starts a pass: every other video of the row follows it once. */
export function startPlaylistVideoPass(queueItemId: QueueItemId, startIndex: number): void {
  _pass = { queueItemId, startIndex };
}

function shuffledIndexes(queueItemId: QueueItemId, videoCount: number): readonly number[] {
  const known = _shuffledIndexes.get(queueItemId);
  if (known?.length === videoCount) return known;
  const indexes = Array.from({ length: videoCount }, (_, index) => index);
  for (let i = videoCount - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexes[i], indexes[j]] = [indexes[j], indexes[i]];
  }
  _shuffledIndexes.set(queueItemId, indexes);
  return indexes;
}

/** The video before or after the current one, or null when the row ends there. */
export function getAdjacentPlaylistVideoIndex(
  queueItemId: QueueItemId,
  videoCount: number,
  currentIndex: number,
  direction: 1 | -1,
): number | null {
  if (currentIndex < 0 || currentIndex >= videoCount) return null;
  if (!getState('playlist.isShuffle')) {
    const index = currentIndex + direction;
    return index >= 0 && index < videoCount ? index : null;
  }
  if (_pass?.queueItemId !== queueItemId) startPlaylistVideoPass(queueItemId, currentIndex);
  const startIndex = _pass?.startIndex ?? currentIndex;
  const order = [
    startIndex,
    ...shuffledIndexes(queueItemId, videoCount).filter((index) => index !== startIndex),
  ];
  return order[order.indexOf(currentIndex) + direction] ?? null;
}
