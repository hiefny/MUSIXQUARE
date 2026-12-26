/**
 * Makes a fake iframe (fake-yt-player.ts) behave like a live broadcast. The
 * model was read off the real player in Chrome on three public broadcasts that
 * had run for weeks:
 *
 * - Until it is told to play, the iframe names no live and knows no length.
 * - The iframe knows whole segments. Its newest one ends at most
 *   `SEGMENT_SEC` before the broadcast's own head, and that end moves on a
 *   segment at a time.
 * - A PLAY from the cue opens at that end, and playing goes on past it until
 *   the next segment is known.
 * - A seek lands where it was sent, or at the nearest end of what the iframe
 *   can play.
 * - getDuration() takes a new value only when the player's state changes. The
 *   first one after the live is named can be an hour too long.
 * - `playerInfo` is one object for good, and its `progressState` moves on by
 *   itself. Near the head its `seekableEnd` is the position the iframe plays,
 *   and `duration` the end of its newest segment.
 * - A paused iframe hears of no new segment, and a seek reaches no further
 *   than the last one it knows. It is up to date again as soon as it plays.
 */
import type { YouTubePlayerInstance } from '../../_state.ts';
import type { FakeYtPlayer } from './fake-yt-player.ts';

type ProgressState = Required<
  NonNullable<NonNullable<YouTubePlayerInstance['playerInfo']>['progressState']>
>;

const SEGMENT_SEC = 5;
/** An iframe this close to the newest segment's end counts as playing the head. */
const AT_HEAD_SEC = 10;
const FIRST_LENGTH_EXTRA_SEC = 3_600;

export interface LiveIframeOptions {
  /** How long the broadcast has run. */
  readonly ageSec: number;
  readonly rewindSec: number;
  /** The iframe names the live only this long after it began to play (default at once). */
  readonly knownAfterMs?: number;
  /** Whether the first length is right at once; an hour too long by default. */
  readonly firstLengthRight?: boolean;
}

/** Turn a ready fake iframe into a live. `head()` is the broadcast's length now. */
export function makeIframeLive(
  fake: FakeYtPlayer,
  options: LiveIframeOptions,
): { head: () => number } {
  const madeAt = Date.now();
  const head = () => options.ageSec + (Date.now() - madeAt) / 1000;
  let playedAt = [1, 2, 3].includes(fake.__state) ? madeAt : null;
  const known = () => playedAt !== null && Date.now() - playedAt >= (options.knownAfterMs ?? 0);
  const newestEnd = () => Math.floor(head() / SEGMENT_SEC) * SEGMENT_SEC;
  const oldestStart = () => Math.max(0, newestEnd() - options.rewindSec);
  const { seekTo, playVideo, getCurrentTime } = fake;
  let sought = false;
  let length = 0;
  let namedLength = false;
  let state = fake.__state;
  const latchLength = () => {
    if (!known()) return;
    length = newestEnd() + (namedLength || options.firstLengthRight ? 0 : FIRST_LENGTH_EXTRA_SEC);
    namedLength = true;
  };
  Object.defineProperty(fake, '__state', {
    configurable: true,
    enumerable: true,
    get: () => state,
    set: (next: number) => {
      if (next === state) return;
      if (next === 1 || next === 3) playedAt ??= Date.now();
      state = next;
      latchLength();
      if (next === 2) postTimes();
    },
  });
  // The fake's own clock stops at its length; a live plays on.
  const openEnd = () => (fake.__duration = Number.MAX_SAFE_INTEGER);
  openEnd();
  fake.getCurrentTime = () => {
    openEnd();
    return getCurrentTime();
  };
  fake.getDuration = () => {
    if (!known()) return 0;
    if (!namedLength) latchLength();
    return length;
  };
  fake.getVideoData = () => ({ video_id: fake.__videoId, isLive: known() });
  let posted: ProgressState | undefined;
  const postTimes = () => {
    if (!known()) return;
    const current = fake.getCurrentTime();
    const end = newestEnd();
    const atHead = state !== 2 && end - current < AT_HEAD_SEC;
    posted = {
      seekableStart: oldestStart(),
      seekableEnd: atHead ? current : end,
      duration: end,
      allowSeeking: options.rewindSec > 0,
    };
  };
  fake.playerInfo = Object.defineProperty({}, 'progressState', {
    get: () => {
      if (state !== 2 || !posted) postTimes();
      return posted;
    },
  });
  fake.seekTo = (target, allowAhead) => {
    openEnd();
    sought = true;
    const end = state === 2 && posted ? posted.duration : newestEnd();
    seekTo(Math.min(end, Math.max(oldestStart(), target)), allowAhead);
  };
  fake.playVideo = () => {
    openEnd();
    if (fake.__state === 5 && !sought) fake.__currentTime = newestEnd();
    playVideo();
  };
  return { head };
}
