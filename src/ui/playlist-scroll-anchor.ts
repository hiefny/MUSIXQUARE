/**
 * MUSIXQUARE: Playlist scroll anchor (RO-27)
 *
 * A full render replaces every row, so the browser cannot hold the one a
 * person is looking at. The render notes the first track in sight before it
 * replaces the rows and asks afterwards where to scroll, so tracks removed or
 * added above the view leave it where it was. Tracks removed inside the view
 * still close up from below.
 */

import type { QueueItemId } from '../types/index.ts';

interface PlaylistScrollAnchor {
  /** The scroll position that puts the track back, or null when its row is gone. */
  scrollTop: () => number | null;
}

/**
 * A row's start in the scrolled content. Offsets, not rects: a row gliding
 * after a deletion moves by transform, and its place is where it will end.
 */
function contentTop(scroller: HTMLElement, row: HTMLElement): number | null {
  let top = 0;
  let element: Element | null = row;
  while (element instanceof HTMLElement && element !== scroller) {
    top += element.offsetTop;
    element = element.offsetParent;
  }
  return element === scroller ? top : null;
}

function entriesOf(list: HTMLElement): HTMLElement[] {
  return Array.from(list.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement && !!child.dataset.queueItemId,
  );
}

function rowsOf(entry: HTMLElement): HTMLElement[] {
  return Array.from(
    entry.querySelectorAll<HTMLElement>('.track-item, .sub-track-item[data-sub-index]'),
  );
}

/** Tracks that keep their place among the ones that stay; a moved track is no anchor. */
function steadyIds(before: readonly string[], after: readonly string[]): ReadonlySet<string> {
  const beforeIds = new Set(before);
  const afterIds = new Set(after);
  const rank = new Map(
    after.filter((id) => beforeIds.has(id)).map((id, index) => [id, index] as const),
  );
  return new Set(
    before
      .filter((id) => afterIds.has(id))
      // Another track moving past shifts it by one.
      .filter((id, index) => Math.abs(rank.get(id)! - index) <= 1),
  );
}

export function capturePlaylistScrollAnchor(
  list: HTMLElement,
  scroller: HTMLElement,
  nextQueueItemIds: readonly QueueItemId[],
): PlaylistScrollAnchor | null {
  const savedScrollTop = scroller.scrollTop;
  if (savedScrollTop <= 0) return null;
  const entries = entriesOf(list);
  const staying = new Set<string>(nextQueueItemIds);
  const steady = steadyIds(
    entries.map((entry) => entry.dataset.queueItemId!),
    nextQueueItemIds,
  );

  // Where the first row in sight started that a removal takes. The next track
  // that stays takes this place; one that is only moved leaves it alone.
  let removedStart: number | null = null;
  for (const entry of entries) {
    const entryTop = contentTop(scroller, entry);
    if (entryTop === null) return null;
    if (entryTop + entry.offsetHeight <= savedScrollTop) continue;
    for (const row of rowsOf(entry)) {
      if (row.offsetHeight === 0) continue;
      const top = contentTop(scroller, row);
      if (top === null) return null;
      if (top + row.offsetHeight <= savedScrollTop) continue;
      const queueItemId = entry.dataset.queueItemId!;
      if (!staying.has(queueItemId)) removedStart ??= top;
      if (!steady.has(queueItemId)) break;
      const { subIndex } = row.dataset;
      const start = removedStart ?? top;
      return {
        scrollTop() {
          const kept = entriesOf(list).find(
            (candidate) => candidate.dataset.queueItemId === queueItemId,
          );
          const keptRow = kept && rowsOf(kept).find((r) => r.dataset.subIndex === subIndex);
          const keptTop = keptRow?.offsetHeight ? contentTop(scroller, keptRow) : null;
          return keptTop === null ? null : savedScrollTop + keptTop - start;
        },
      };
    }
  }
  return null;
}
