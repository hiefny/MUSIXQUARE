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
  YOUTUBE_LIVE_START_BEHIND_HEAD_SEC,
} from './constants.ts';

/** What this module reads of an iframe player. */
interface YouTubeLivePlayer {
  getVideoData?(): { video_id?: string; isLive?: boolean } | undefined;
  getCurrentTime?(): number;
  getDuration?(): number;
  getPlayerState?(): number;
  /** Not in YouTube's reference, like `isLive`; the iframe posts it with its times. */
  playerInfo?: { progressState?: { seekableStart?: number; seekableEnd?: number } };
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

/**
 * What a running broadcast can play at this moment, from how far back it
 * rewinds to its head, or null for any other video and while the iframe does
 * not know them yet. An iframe that plays the newest part is at the head.
 */
export function readYouTubeLiveWindow(
  player: YouTubeLivePlayer,
): { start: number; head: number } | null {
  if (!isYouTubeLive(player)) return null;
  const progress = player.playerInfo?.progressState;
  const end = progress?.seekableEnd ?? player.getDuration?.() ?? 0;
  if (!Number.isFinite(end) || end <= 0) return null;
  // The newest part an iframe knows of ends up to one segment before the place
  // it plays, and a paused one reports that end.
  const head = Math.max(end, player.getCurrentTime?.() ?? 0);
  return { start: Math.min(head, Math.max(0, progress?.seekableStart ?? 0)), head };
}

/**
 * The position a fresh start of a live takes, or null for any other video and
 * while the iframe does not know the broadcast's head yet. An iframe whose
 * `position` is already near the live head keeps it, so nothing has to seek.
 */
export function resolveYouTubeLiveStart(
  player: YouTubeLivePlayer,
  position: number,
  videoId?: string,
): number | null {
  const head = isYouTubeLive(player, videoId) ? readYouTubeLiveWindow(player)?.head : undefined;
  if (head === undefined) return null;
  return head - position <= YOUTUBE_LIVE_HEAD_TOLERANCE_SEC
    ? position
    : Math.max(0, head - YOUTUBE_LIVE_START_BEHIND_HEAD_SEC);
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
