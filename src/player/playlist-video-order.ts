import { getState } from '../core/state.ts';
import type { QueueItemId } from '../types/index.ts';
import { getCurrentQueueItemId, getQueueItemById } from './queue-model.ts';

// Order of the videos inside a YouTube playlist row in a Standard room. Only
// the host uses it and names the exact video to every participant. A PRO room's
// server has its own order (playlistVideoOrder in cloudflare/pro-room-queue-mode.ts).

/** One random order per row, kept until shuffle is switched, so a later round repeats it. */
const _shuffledIndexes = new Map<QueueItemId, readonly number[]>();
/** The video that the latest pass through each row started with. */
const _passStarts = new Map<QueueItemId, number>();

/** Rows of the playlist when Next led from its last row back to its first. */
let _laterRoundRows: ReadonlySet<QueueItemId> = new Set();

/**
 * From here on Next enters these playlists at their first video. The round
 * before it began at the video that their link names.
 */
export function beginLaterRound(queueItemIds: Iterable<QueueItemId>): void {
  _laterRoundRows = new Set(queueItemIds);
}

/** Someone chose a track, or the playlist ended or was switched: the next round is a first one. */
export function endLaterRounds(): void {
  _laterRoundRows = new Set();
}

export function isLaterRoundRow(queueItemId: QueueItemId): boolean {
  return _laterRoundRows.has(queueItemId);
}

/**
 * The selected video of the selected playlist row, for a start of that same
 * video again. Without it the row starts at the video that its link names.
 */
export function getSelectedPlaylistVideoIndex(): number | undefined {
  const index = getState('youtube.currentSubIndex') ?? -1;
  return index >= 0 && getQueueItemById(getCurrentQueueItemId())?.playlistId ? index : undefined;
}

export function resetPlaylistVideoOrder(): void {
  _shuffledIndexes.clear();
  _passStarts.clear();
}

/** A selected video starts a pass: every other video of the row follows it once. */
export function startPlaylistVideoPass(queueItemId: QueueItemId, startIndex: number): void {
  _passStarts.set(queueItemId, startIndex);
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

/** The shuffled videos of a row in the order of its pass. A row without one starts it here. */
function passOrder(queueItemId: QueueItemId, videoCount: number, startIndex: number): number[] {
  if (!_passStarts.has(queueItemId)) startPlaylistVideoPass(queueItemId, startIndex);
  const first = _passStarts.get(queueItemId) ?? startIndex;
  return [first, ...shuffledIndexes(queueItemId, videoCount).filter((index) => index !== first)];
}

/**
 * The video that Previous lands on when it goes back into a row: the one that
 * Next leaves the row from. A row without a pass gets the one that starts at
 * `entryIndex`.
 */
export function getLastPlaylistVideoIndex(
  queueItemId: QueueItemId,
  videoCount: number,
  entryIndex: number,
): number {
  if (!getState('playlist.isShuffle')) return videoCount - 1;
  const order = passOrder(queueItemId, videoCount, entryIndex);
  return order[order.length - 1] ?? entryIndex;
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
  const order = passOrder(queueItemId, videoCount, currentIndex);
  return order[order.indexOf(currentIndex) + direction] ?? null;
}
