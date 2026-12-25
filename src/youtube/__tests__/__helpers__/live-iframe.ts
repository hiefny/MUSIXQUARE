/**
 * Makes a fake iframe (fake-yt-player.ts) behave like a live broadcast: its
 * head advances with the clock, it rewinds only as far as `rewindSec`, and a
 * PLAY from the cue joins it a few seconds behind the head. The model follows
 * the IFrame API reference (getDuration() is the time the broadcast has run)
 * and the clamp of a seek; no device trace calibrates it.
 */
import type { FakeYtPlayer } from './fake-yt-player.ts';

const JOIN_DELAY_SEC = 10;

export interface LiveIframeOptions {
  /** How long the broadcast has run. */
  readonly ageSec: number;
  readonly rewindSec: number;
  /** The iframe reports the live only this long after the call (default at once). */
  readonly knownAfterMs?: number;
}

/** Turn a ready fake iframe into a live. `head()` is the broadcast's length now. */
export function makeIframeLive(
  fake: FakeYtPlayer,
  options: LiveIframeOptions,
): { head: () => number } {
  const madeAt = Date.now();
  const head = () => options.ageSec + (Date.now() - madeAt) / 1000;
  const { seekTo, playVideo } = fake;
  let sought = false;
  fake.getDuration = () => (fake.__duration = head());
  fake.getVideoData = () => ({
    video_id: fake.__videoId,
    isLive: Date.now() - madeAt >= (options.knownAfterMs ?? 0),
  });
  fake.seekTo = (target, allowAhead) => {
    sought = true;
    seekTo(Math.min(head(), Math.max(head() - options.rewindSec, target)), allowAhead);
  };
  fake.playVideo = () => {
    fake.getDuration();
    if (fake.__state === 5 && !sought) fake.__currentTime = head() - JOIN_DELAY_SEC;
    playVideo();
  };
  return { head };
}
