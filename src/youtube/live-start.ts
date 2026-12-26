/**
 * What a live broadcast is to the room: where it is now, how far back it
 * rewinds, and where it starts. 0:00 of a live is when the broadcast began:
 * hours ago, and out of reach once the stream no longer rewinds that far, so a
 * fresh start of one goes to the broadcast's current point instead. The
 * device that decides the room's start resolves it once and sends the room one
 * position, because each iframe's own live head differs by some seconds.
 */
import {
  YOUTUBE_FRESH_START_MAX_SEC,
  YOUTUBE_LIVE_HEAD_TOLERANCE_SEC,
  YOUTUBE_LIVE_PRESENT_TOLERANCE_SEC,
  YOUTUBE_LIVE_SEGMENT_SEC,
  YOUTUBE_LIVE_START_BEHIND_HEAD_SEC,
} from './constants.ts';
import { toCanonicalYouTubeTime } from './local-offset.ts';

/** What this module reads of an iframe player. */
interface YouTubeLivePlayer {
  getVideoData?(): { video_id?: string; isLive?: boolean } | undefined;
  getCurrentTime?(): number;
  getDuration?(): number;
  getPlayerState?(): number;
  /** Not in YouTube's reference, like `isLive`; the iframe posts it with its times. */
  playerInfo?: {
    progressState?: {
      seekableStart?: number;
      seekableEnd?: number;
      duration?: number;
      allowSeeking?: boolean;
    };
  };
}

/** The part of a running broadcast that an iframe can play, in seconds. */
interface YouTubeLiveWindow {
  start: number;
  head: number;
}

const PAUSED = 2;

/**
 * Whether the iframe holds a running broadcast (of `videoId`, when given). The
 * iframe reports it in its video data once that has loaded; until then, and
 * for a finished broadcast's recording, the answer is no.
 */
export function isYouTubeLive(player: YouTubeLivePlayer, videoId?: string): boolean {
  const data = player.getVideoData?.();
  return data?.isLive === true && (videoId === undefined || data.video_id === videoId);
}

/**
 * How long the iframe's video is, or 0 while it does not know. A running
 * broadcast is 0 too: it has no end, and what the iframe answers for it is no
 * bound for a position. That number stands still between two player states
 * while the broadcast plays past it, and just after the start it is an hour
 * too long. Whoever keeps a position inside the video asks this.
 */
export function readYouTubeLength(player: YouTubeLivePlayer): number {
  const length = player.getDuration?.() ?? 0;
  return Number.isFinite(length) && length > 0 && !isYouTubeLive(player) ? length : 0;
}

/** Whether the iframe can place positions yet: it knows the length, or a live's window. */
export function knowsYouTubeTimeline(player: YouTubeLivePlayer): boolean {
  return readYouTubeLength(player) > 0 || readYouTubeLiveWindow(player) !== null;
}

/**
 * Where the newest part a live's iframe knows of ends, or null while it does
 * not say. Near the head its `seekableEnd` is only the position it plays, and
 * its `duration` names the end, but can be an hour too late from the start on
 * for as long as nothing changes the player's state.
 */
function readNewestPartEnd(player: YouTubeLivePlayer): number | null {
  const progress = player.playerInfo?.progressState;
  const end = progress?.seekableEnd ?? player.getDuration?.() ?? 0;
  if (!Number.isFinite(end) || end <= 0) return null;
  const newest = progress?.duration ?? end;
  return newest - end <= YOUTUBE_LIVE_HEAD_TOLERANCE_SEC ? Math.max(end, newest) : null;
}

/**
 * What a running broadcast can play at this moment, from how far back it
 * rewinds to its head, or null for any other video and while the iframe does
 * not know them yet. An iframe that plays the newest part is at the head. One
 * that cannot rewind at all can only play where it is.
 */
function readYouTubeLiveWindow(player: YouTubeLivePlayer): YouTubeLiveWindow | null {
  if (!isYouTubeLive(player)) return null;
  const progress = player.playerInfo?.progressState;
  const end = progress?.seekableEnd ?? player.getDuration?.() ?? 0;
  if (!Number.isFinite(end) || end <= 0) return null;
  const current = player.getCurrentTime?.() ?? 0;
  if (progress?.allowSeeking === false) return { start: current, head: current };
  // The newest part an iframe knows of ends up to one segment before the place
  // it plays, and a paused one reports that end.
  const head = Math.max(end, current, readNewestPartEnd(player) ?? 0);
  return { start: Math.min(head, Math.max(0, progress?.seekableStart ?? 0)), head };
}

/** Whether a live rewinds far enough for a room to choose where it plays. */
function rewindsEnough(window: YouTubeLiveWindow): boolean {
  return window.head - window.start >= YOUTUBE_LIVE_START_BEHIND_HEAD_SEC;
}

interface NamedPart {
  videoId: string;
  end: number;
  /** When the broadcast got there, by this device's clock. */
  atMs: number;
  /** Whether the iframe has rested since it named this part. */
  hasRested: boolean;
}

/** The newest part each iframe named. An iframe keeps one `playerInfo` for good. */
const namedParts = new WeakMap<object, NamedPart>();

/**
 * The newest part this iframe named, or null while it has named none. One that
 * gives the length wrong names only the place it plays while near the head.
 */
function readNamedPart(player: YouTubeLivePlayer, window: YouTubeLiveWindow): NamedPart | null {
  const answers = player.playerInfo;
  if (!answers) return null;
  const videoId = player.getVideoData?.()?.video_id ?? '';
  const last = namedParts.get(answers);
  const known = last?.videoId === videoId ? last : null;
  const rests = player.getPlayerState?.() === PAUSED;
  if (known && rests) known.hasRested = true;
  const playsBehind = window.head - (player.getCurrentTime?.() ?? 0) >= 1;
  const end = readNewestPartEnd(player) ?? (playsBehind ? window.head : null);
  if (end === null || known?.end === end) return known;
  const now = Date.now();
  // The first part it names after a rest can be one that it heard of during the
  // rest, so the clock goes on from the part before.
  const atMs = known?.hasRested ? Math.min(now, known.atMs + (end - known.end) * 1000) : now;
  const part = { videoId, end, atMs, hasRested: rests };
  namedParts.set(answers, part);
  return part;
}

/**
 * The head of a live at this moment. An iframe hears of a new part only when it
 * loads one: while paused not at all, and while it plays a longer buffer a
 * minute late. The broadcast goes on meanwhile, so its head does with the clock.
 */
function readHeadNow(player: YouTubeLivePlayer, window: YouTubeLiveWindow): number {
  const part = readNamedPart(player, window);
  return part ? part.end + elapsedSec(part) : window.head;
}

function elapsedSec(part: NamedPart): number {
  return Math.max(0, Date.now() - part.atMs) / 1000;
}

/** Whether a live has surely not broadcast `seconds` yet, by the clock. */
export function isPastYouTubeLiveHead(player: YouTubeLivePlayer, seconds: number): boolean {
  const window = readYouTubeLiveWindow(player);
  const part = window && readNamedPart(player, window);
  return part !== null && seconds > part.end + elapsedSec(part);
}

/**
 * The ends of a live's seek bar: how far back it rewinds, and its present, the
 * latest place a person can send the room to. A room that plays about there is
 * at the right end, and where it plays is never past it. Null for any other
 * video.
 */
export function readYouTubeLiveTimeline(player: YouTubeLivePlayer): YouTubeLiveWindow | null {
  const window = readYouTubeLiveWindow(player);
  if (!window) return null;
  // This speaker's own offset is no part of the room's position.
  const current = toCanonicalYouTubeTime(player.getCurrentTime?.() ?? 0);
  if (!rewindsEnough(window)) return { start: current, head: current };
  const present = readHeadNow(player, window) - YOUTUBE_LIVE_START_BEHIND_HEAD_SEC;
  const isThere = present - current < YOUTUBE_LIVE_PRESENT_TOLERANCE_SEC;
  return { start: window.start, head: isThere ? current : present };
}

/** Whether a person's seek asks for a live's present, the right end of its bar. */
export function isYouTubeLivePresent(player: YouTubeLivePlayer, seconds: number): boolean {
  const live = readYouTubeLiveTimeline(player);
  return live !== null && live.head - seconds < YOUTUBE_LIVE_SEGMENT_SEC;
}

/** Whether a live's present is past all its iframe has heard of, so a seek there lands early. */
export function isYouTubeLivePresentUnheard(player: YouTubeLivePlayer): boolean {
  const known = readYouTubeLiveWindow(player)?.head ?? Infinity;
  return (readYouTubeLiveTimeline(player)?.head ?? 0) > known;
}

/**
 * The position a person's seek takes. In a live, it stays between the ends of
 * the bar. One past the end of any other video stops just before it; the exact
 * end stays allowed.
 */
export function limitYouTubeSeek(player: YouTubeLivePlayer, seconds: number): number {
  const live = readYouTubeLiveTimeline(player);
  if (live) return Math.max(live.start, Math.min(seconds, live.head));
  const length = readYouTubeLength(player);
  return length > 0 && seconds > length ? Math.max(0, length - 0.1) : seconds;
}

/**
 * The position nearest to the room's that this iframe can play. A live's parts
 * reach the devices at different moments, so a room can be ahead of what this
 * iframe holds. A seek there lands early, and so would each correction after
 * it: an iframe that plays its newest parts keeps its place until it knows
 * the room's part, and one that cannot rewind keeps it for good.
 */
export function reachYouTubePosition(player: YouTubeLivePlayer, seconds: number): number {
  const window = readYouTubeLiveWindow(player);
  if (!window) return seconds;
  const current = player.getCurrentTime?.() ?? 0;
  if (!rewindsEnough(window)) return current;
  if (seconds <= window.head || !isPastNewestPart(player, window, seconds)) {
    return Math.max(window.start, seconds);
  }
  return window.head - current <= YOUTUBE_LIVE_START_BEHIND_HEAD_SEC ? current : window.head;
}

/** Whether this iframe surely has not heard of the part at `seconds`, past its window's head. */
function isPastNewestPart(
  player: YouTubeLivePlayer,
  window: YouTubeLiveWindow,
  seconds: number,
): boolean {
  if (readNewestPartEnd(player) !== null) return true;
  // Whole parts have come since the last one it named. Without one, only the
  // seek itself can tell.
  const part = readNamedPart(player, window);
  if (!part) return false;
  const parts = Math.floor(elapsedSec(part) / YOUTUBE_LIVE_SEGMENT_SEC);
  return seconds > part.end + parts * YOUTUBE_LIVE_SEGMENT_SEC;
}

/**
 * The position a fresh start of a live takes, or null for any other video and
 * while the iframe does not know the broadcast's head: before it names the
 * live, and after a longer rest until it loads again. An iframe opens a live
 * at its own head, where a device with an earlier head cannot follow; one
 * whose `position` is at the present keeps it, so nothing has to seek.
 */
export function resolveYouTubeLiveStart(
  player: YouTubeLivePlayer,
  position: number,
  videoId?: string,
): number | null {
  const window = isYouTubeLive(player, videoId) ? readYouTubeLiveWindow(player) : null;
  if (!window) return null;
  if (!rewindsEnough(window)) return position;
  const present = readHeadNow(player, window) - YOUTUBE_LIVE_START_BEHIND_HEAD_SEC;
  const isHeldByAll = position <= present || window.head - position > YOUTUBE_LIVE_SEGMENT_SEC;
  if (isHeldByAll && present - position < YOUTUBE_LIVE_PRESENT_TOLERANCE_SEC) return position;
  return present > window.head ? null : window.head - YOUTUBE_LIVE_START_BEHIND_HEAD_SEC;
}

/** The iframe whose last start was from the top, until it names a live. */
let unresolvedFreshStart: YouTubeLivePlayer | null = null;

/**
 * Remember a start from the top that could not resolve a live yet, or forget
 * it with null once a live is resolved, somebody chooses a position or another
 * video loads. A slow iframe names its live long after the start, so playing on
 * keeps it, and so does a pause: the stream opened where nobody chose.
 */
export function setUnresolvedFreshYouTubeStart(player: YouTubeLivePlayer | null): void {
  unresolvedFreshStart = player;
}

export function isUnresolvedFreshYouTubeStart(player: YouTubeLivePlayer): boolean {
  return unresolvedFreshStart === player;
}

/**
 * Whether a PLAY at `position` is a fresh start. A live paused at its
 * beginning is not when somebody dragged it to the bar's left end.
 */
export function isFreshYouTubeStart(player: YouTubeLivePlayer, position: number): boolean {
  const live = isYouTubeLive(player);
  if (live && isUnresolvedFreshYouTubeStart(player)) return true;
  return position <= YOUTUBE_FRESH_START_MAX_SEC && !(live && player.getPlayerState?.() === PAUSED);
}
