import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { getTrackKeyFromItem, isTrackFailed } from '../player/_state.ts';
import type { PlaylistItem, QueueItemId } from '../types/index.ts';
import { getPlaylistSubItems } from './queue-manifest.ts';

/**
 * The videos a Standard host passed over since anything last played. A
 * repeating queue has to stop once it went around without a playable track,
 * as it does for files (device-track-failure.ts), or it circulates forever.
 * It only counts: a refused video is still tried whenever its turn comes.
 */
const refused = new Set<string>();
let stopWatching: Array<() => void> = [];

function videoKey(queueItemId: QueueItemId, subIndex: number): string {
  return `${queueItemId}:${subIndex}`;
}

export function forgetRefusedVideos(): void {
  refused.clear();
  for (const stop of stopWatching) stop();
  stopWatching = [];
}

export function noteRefusedVideo(queueItemId: QueueItemId, subIndex: number): void {
  refused.add(videoKey(queueItemId, subIndex));
  if (stopWatching.length > 0) return;
  // The iframe reports a video that plays; any other media is seen here.
  const forgetWhenOtherMediaPlays = (): void => {
    if (getState('playback.activity') === 'playing' && getState('playback.mode') !== 'youtube') {
      forgetRefusedVideos();
    }
  };
  stopWatching = [
    bus.on('state:playback.activity', forgetWhenOtherMediaPlays),
    bus.on('state:playback.mode', forgetWhenOtherMediaPlays),
  ];
}

function isRefused(item: PlaylistItem): boolean {
  if (item.type !== 'youtube') return isTrackFailed(getTrackKeyFromItem(item));
  const videoCount = item.playlistId ? (getPlaylistSubItems(item)?.ids.length ?? 0) : 0;
  for (let index = 0; index < Math.max(1, videoCount); index += 1) {
    if (!refused.has(videoKey(item.queueItemId, index))) return false;
  }
  return true;
}

/** Whether every track of the queue failed since anything last played. */
export function isEveryTrackRefused(): boolean {
  return getState('playlist.items').every(isRefused);
}
