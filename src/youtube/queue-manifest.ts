import { getState } from '../core/state.ts';
import { MSG } from '../core/constants.ts';
import type { AnyProtocolMsg, PlaylistItem, QueueItemId, TrackMeta } from '../types/index.ts';

export function proYouTubeSubItemsKey(queueItemId: QueueItemId): string {
  return `pro-queue:${queueItemId}`;
}

export function getPlaylistSubItemsKey(item: PlaylistItem): string | null {
  if (!item.playlistId) return null;
  return item.youtubeVideoIds ? proYouTubeSubItemsKey(item.queueItemId) : item.playlistId;
}

/** A saved PRO occurrence never borrows another occurrence's ID ordering. */
export function getPlaylistSubItems(item: PlaylistItem | null | undefined):
  | {
      ids: string[];
      titles: string[];
      manifestComplete?: boolean;
      loadError?: boolean;
    }
  | undefined {
  if (!item?.playlistId) return undefined;
  const subMap = getState('youtube.subItemsMap');
  const entry = subMap[getPlaylistSubItemsKey(item)!];
  const ids = item.youtubeVideoIds;
  if (!ids) return entry;
  if (entry?.ids.length === ids.length && entry.ids.every((id, index) => id === ids[index])) {
    return entry;
  }
  // The title cache is bounded and may evict an inactive row. Its immutable
  // manifest still lives on the projected item, so eviction cannot change
  // navigation or force a fresh, potentially changed read of the list.
  const source = subMap[item.playlistId];
  const titlesById = new Map(source?.ids.map((id, index) => [id, source.titles[index] || '']));
  return { ids, titles: ids.map((id) => titlesById.get(id) || ''), manifestComplete: true };
}

/** The title of one video of a playlist row, once it is known. */
export function getPlaylistVideoTitle(
  item: PlaylistItem | null | undefined,
  subIndex: number,
): string | undefined {
  return getPlaylistSubItems(item)?.titles?.[subIndex]?.trim() || undefined;
}

/**
 * Playback metadata of a playlist row carries the playlist's own name until the
 * title of the selected video replaces it.
 */
export function showsPlaylistName(
  trackMeta: Partial<TrackMeta>,
  item: PlaylistItem | null | undefined,
): boolean {
  return (
    !!item?.playlistId &&
    trackMeta.queueItemId === item.queueItemId &&
    (trackMeta.title?.trim() || '') === (item.title?.trim() || '')
  );
}

/** Chromium sends no data-channel message above 256 KB, and the IDs of the
 *  longest list (5,000) already take 70 KB of the first one. */
const PLAYLIST_TITLES_MESSAGE_MAX_BYTES = 128 * 1024;
/** JSON around one title in a title update. */
const TITLE_ENTRY_OVERHEAD_BYTES = 32;

/**
 * What a guest shows of a playlist: its IDs with the titles one message
 * carries, then the titles that did not fit. A guest keeps the titles it has,
 * so a sender that only repeats the list needs the first message alone.
 */
export function playlistInfoMessages(
  playlistId: string,
  ids: readonly string[],
  titles: readonly string[],
): [AnyProtocolMsg, ...AnyProtocolMsg[]] {
  let part: { index: number; title: string }[] = [];
  const parts = [part];
  let bytes = 0;
  titles.slice(0, ids.length).forEach((title, index) => {
    if (!title) return;
    // A UTF-16 unit takes at most three bytes.
    const size = title.length * 3 + TITLE_ENTRY_OVERHEAD_BYTES;
    if (bytes + size > PLAYLIST_TITLES_MESSAGE_MAX_BYTES) {
      part = [];
      parts.push(part);
      bytes = 0;
    }
    bytes += size;
    part.push({ index, title });
  });
  const [first, ...rest] = parts;
  const firstEnd = (first![first!.length - 1]?.index ?? -1) + 1;
  return [
    {
      type: MSG.YOUTUBE_PLAYLIST_INFO,
      playlistId,
      ids: [...ids],
      titles: titles.slice(0, firstEnd).map((title) => title || ''),
    },
    ...rest.map((updates) => ({ type: MSG.YOUTUBE_SUB_TITLE_UPDATE, playlistId, updates })),
  ];
}
