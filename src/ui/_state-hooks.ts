import { type BusScope } from '../core/events.ts';
import {
  getPlaybackModeActivitySnapshot,
  isPlaybackActivityValue,
  isPlaybackModeValue,
  type PlaybackModeActivity,
} from '../player/ownership.ts';

type PlaybackModeActivityHandler = (next: PlaybackModeActivity, prev: PlaybackModeActivity) => void;

interface PlaybackModeActivitySubscribeOptions {
  immediate?: boolean;
}

export function scopePlaybackModeActivity(
  scope: BusScope,
  handler: PlaybackModeActivityHandler,
  options: PlaybackModeActivitySubscribeOptions = {},
): void {
  let prev = getPlaybackModeActivitySnapshot();
  if (options.immediate) handler(prev, prev);

  const notifyCurrent = (): void => {
    const next = getPlaybackModeActivitySnapshot();
    if (next.mode === prev.mode && next.activity === prev.activity) return;

    const typedPrev = prev;
    prev = next;
    handler(next, typedPrev);
  };

  scope.on('state:playback.mode', (mode) => {
    if (!isPlaybackModeValue(mode)) return;
    notifyCurrent();
  });
  scope.on('state:playback.activity', (activity) => {
    if (!isPlaybackActivityValue(activity)) return;
    notifyCurrent();
  });
}
