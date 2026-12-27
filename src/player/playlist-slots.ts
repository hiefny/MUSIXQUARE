/**
 * MUSIXQUARE — Standard-room playlists (host side)
 *
 * `playlist.items` is always the room's active playlist, and every existing
 * queue frame keeps describing only that one. The host additionally keeps the
 * inactive playlists here, in memory with their `File` objects, so a moved
 * local file is never lost. Guests learn only summaries through
 * PLAYLIST_SLOTS (docs/design/multi-playlist-2026-10-21.md).
 */

import { PLAYLIST_SLOT_COUNT } from '../core/constants.ts';
import { getState } from '../core/state.ts';
import type { PlaylistItem, PlaylistSlotSummary, PlaylistSlotsSummary } from '../types/index.ts';
import { MAX_QUEUE_ITEMS, canAppendPlaylistItems, createQueueItemId } from './queue-model.ts';

let _activeSlot = 0;
let _inactive: PlaylistItem[][] = emptySlots();

function emptySlots(): PlaylistItem[][] {
  return Array.from({ length: PLAYLIST_SLOT_COUNT }, () => []);
}

export function isPlaylistSlot(value: unknown): value is number {
  return (
    Number.isInteger(value) && (value as number) >= 0 && (value as number) < PLAYLIST_SLOT_COUNT
  );
}

export function getActivePlaylistSlot(): number {
  return _activeSlot;
}

/** The tracks that the room keeps outside its active playlist. */
export function getInactivePlaylistItems(): PlaylistItem[] {
  return _inactive.flat();
}

/** Forget every inactive playlist (a new room or the end of hosting). */
export function resetPlaylistSlots(): void {
  _activeSlot = 0;
  _inactive = emptySlots();
}

function summarize(items: readonly PlaylistItem[]): PlaylistSlotSummary {
  let bytes: number | null = null;
  for (const item of items) {
    // Only local files have a known size; YouTube adds nothing.
    if (item.type === 'file' && item.file) bytes = (bytes ?? 0) + item.file.size;
  }
  return { count: items.length, bytes };
}

export function createPlaylistSlotsSummary(
  activeItems: readonly PlaylistItem[] = getState('playlist.items') || [],
): PlaylistSlotsSummary {
  return {
    activeSlot: _activeSlot,
    slots: _inactive.map((items, slot) => summarize(slot === _activeSlot ? activeItems : items)),
  };
}

/**
 * Park the outgoing active items in their slot and hand back the items of
 * `slot`, which becomes the active playlist.
 */
export function swapActivePlaylist(
  slot: number,
  outgoing: readonly PlaylistItem[],
): PlaylistItem[] | null {
  if (!isPlaylistSlot(slot) || slot === _activeSlot) return null;
  _inactive[_activeSlot] = [...outgoing];
  const incoming = _inactive[slot];
  _inactive[slot] = [];
  _activeSlot = slot;
  return incoming;
}

/** How many more tracks `slot`, active or not, has room for. */
export function playlistSlotRoom(slot: number): number {
  if (!isPlaylistSlot(slot)) return 0;
  const { length } = slot === _activeSlot ? getState('playlist.items') : _inactive[slot];
  return Math.max(0, MAX_QUEUE_ITEMS - length);
}

/** Whether `slot`, active or not, has room for `count` more tracks. */
export function canAppendToPlaylistSlot(slot: number, count = 1): boolean {
  if (slot === _activeSlot) return canAppendPlaylistItems(count);
  return isPlaylistSlot(slot) && _inactive[slot].length + count <= MAX_QUEUE_ITEMS;
}

/**
 * Append new tracks, with the IDs they already have, to a playlist that stopped
 * being the active one while they were being prepared for it.
 */
export function addToInactivePlaylist(slot: number, items: readonly PlaylistItem[]): boolean {
  if (slot === _activeSlot || !canAppendToPlaylistSlot(slot, items.length)) return false;
  _inactive[slot] = [..._inactive[slot], ...items];
  return true;
}

/**
 * Append copies of `items` (fresh queue item IDs) to each target playlist.
 * Refuses the whole transfer when any target is not an inactive playlist or
 * would exceed the queue limit.
 */
export function appendToInactivePlaylists(
  items: readonly PlaylistItem[],
  targetSlots: readonly number[],
): boolean {
  const targets = [...new Set(targetSlots)];
  if (
    items.length === 0 ||
    targets.length === 0 ||
    targets.some(
      (slot) =>
        !isPlaylistSlot(slot) ||
        slot === _activeSlot ||
        !canAppendToPlaylistSlot(slot, items.length),
    )
  ) {
    return false;
  }
  for (const slot of targets) {
    _inactive[slot] = [
      ..._inactive[slot],
      // A local resident copy and expansion state belong to one occurrence.
      ...items.map(({ isExpanded: _expanded, ...item }) => ({
        ...item,
        queueItemId: createQueueItemId(),
      })),
    ];
  }
  return true;
}

/** Rewrite inactive tracks in place; `update` returns the same item to keep it. */
export function updateInactivePlaylistItems(update: (item: PlaylistItem) => PlaylistItem): void {
  _inactive = _inactive.map((items) => items.map(update));
}
