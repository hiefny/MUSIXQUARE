/** The row of a queue occurrence, for the features that follow it, jump to it or open it. */
import type { QueueItemId } from '../types/index.ts';
import { isInsideCollapsedReveal } from './reveal-panel.ts';

/** A sub-track's index, or -1 for the track itself. */
export function normalizeSubIndex(subIndex: number): number {
  return Number.isSafeInteger(subIndex) && subIndex >= 0 ? subIndex : -1;
}

export function findPlaylistEntry(list: HTMLElement, queueItemId: QueueItemId): HTMLElement | null {
  for (const child of list.children) {
    if (child instanceof HTMLElement && child.dataset.queueItemId === queueItemId) return child;
  }
  return null;
}

/** The entry's own row, above the tracks it can hold. */
export function playlistEntryRow(entry: HTMLElement): HTMLElement {
  return entry.querySelector<HTMLElement>('.track-item') ?? entry;
}

/**
 * The row this exact selection shows, or null while it shows none: an expanded
 * YouTube playlist can render its loading row before the sub-track arrives, and
 * a folding list stays in the page until the next render.
 */
export function findPlaylistRow(entry: HTMLElement, subIndex: number): HTMLElement | null {
  if (subIndex < 0) return playlistEntryRow(entry);
  for (const subItem of entry.querySelectorAll<HTMLElement>('.sub-track-item[data-sub-index]')) {
    if (Number(subItem.dataset.subIndex) !== subIndex) continue;
    return isInsideCollapsedReveal(subItem) ? null : subItem;
  }
  return null;
}
