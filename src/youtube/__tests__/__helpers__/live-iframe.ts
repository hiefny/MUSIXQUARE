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
 *   and `duration` the end of its newest segment. On some devices `duration`
 *   stays an hour too long for as long as the live plays (`keepsWrongLength`).
 * - A paused iframe hears of no new segment until it is told to seek. That seek
 *   still reaches no further than the last one it knew, and the iframe hears of
 *   one more just after it, which it names when it plays.
 * - Most are up to date again as soon as they play. One that holds all it knows
 *   ahead of time (`loadsAhead`) goes on from there, and hears of newer
 *   segments only when it gets near the end of those: in the browser, a host a
 *   minute behind heard of none for a minute.
 */
import type { YouTubePlayerInstance } from '../../_state.ts';
import type { FakeYtPlayer } from './fake-yt-player.ts';

type ProgressState = Required<
  Omit<
    NonNullable<NonNullable<YouTubePlayerInstance['playerInfo']>['progressState']>,
    'offset' | 'loaded'
  >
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
  /** Whether the iframe holds all it knows, and asks for no more until it needs it. */
  readonly loadsAhead?: boolean;
  /** Whether its times name a length an hour too long for good. */
  readonly keepsWrongLength?: boolean;
  /** How old the newest part is that a seek during a rest lets it hear of (none by default). */
  readonly hearsLateSec?: number;
}

/** Turn a ready fake iframe into a live. `head()` is the broadcast's length now. */
export function makeIframeLive(
  fake: FakeYtPlayer,
  options: LiveIframeOptions,
): { head: () => number } {
  const madeAt = Date.now();
  const head = () => options.ageSec + (Date.now() - madeAt) / 1000;
  const { seekTo, playVideo, getCurrentTime } = fake;
  let playedAt = [1, 2, 3].includes(fake.__state) ? madeAt : null;
  const known = () => playedAt !== null && Date.now() - playedAt >= (options.knownAfterMs ?? 0);
  let heardEnd = 0;
  let hearsOneMore = false;
  const hear = (upTo = Infinity) =>
    (heardEnd = Math.floor(Math.min(upTo, head()) / SEGMENT_SEC) * SEGMENT_SEC);
  const newestEnd = () =>
    !options.loadsAhead || heardEnd - getCurrentTime() < AT_HEAD_SEC ? hear() : heardEnd;
  const oldestStart = () => Math.max(0, newestEnd() - options.rewindSec);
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
      if (hearsOneMore) hear(heardEnd + SEGMENT_SEC);
      hearsOneMore = false;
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
  let postedEnd = 0;
  let wrongLength = 0;
  const postTimes = (end = newestEnd()) => {
    if (!known()) return;
    openEnd();
    const current = getCurrentTime();
    postedEnd = end;
    if (options.keepsWrongLength) wrongLength ||= postedEnd + FIRST_LENGTH_EXTRA_SEC;
    const atHead = state !== 2 && postedEnd - current < AT_HEAD_SEC;
    posted = {
      seekableStart: oldestStart(),
      seekableEnd: atHead ? current : postedEnd,
      duration: wrongLength || postedEnd,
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
    const end = state === 2 && posted ? postedEnd : newestEnd();
    seekTo(Math.min(end, Math.max(oldestStart(), target)), allowAhead);
    if (state !== 2) return;
    postTimes(hear(head() - (options.hearsLateSec ?? 0)));
    hearsOneMore = true;
  };
  fake.playVideo = () => {
    openEnd();
    if (fake.__state === 5 && !sought) fake.__currentTime = newestEnd();
    playVideo();
  };
  return { head };
}
