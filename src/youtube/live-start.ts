/**
 * Where a live broadcast starts. 0:00 of a live is when the broadcast began:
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
  getDuration?(): number;
  getPlayerState?(): number;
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
 * The position a fresh start of a live takes, or null for any other video and
 * while the iframe does not know the broadcast's length yet. An iframe whose
 * `position` is already near the live head keeps it, so nothing has to seek.
 */
export function resolveYouTubeLiveStart(
  player: YouTubeLivePlayer,
  position: number,
  videoId?: string,
): number | null {
  if (!isYouTubeLive(player, videoId)) return null;
  const head = player.getDuration?.() ?? 0;
  if (!Number.isFinite(head) || head <= 0) return null;
  return head - position <= YOUTUBE_LIVE_HEAD_TOLERANCE_SEC
    ? position
    : Math.max(0, head - YOUTUBE_LIVE_START_BEHIND_HEAD_SEC);
}

/**
 * Whether a PLAY at `position` is a fresh start. A live paused at its
 * beginning is not: only a drag to the bar's left end leaves it there.
 */
export function isFreshYouTubeStart(player: YouTubeLivePlayer, position: number): boolean {
  return (
    position <= YOUTUBE_FRESH_START_MAX_SEC &&
    !(isYouTubeLive(player) && player.getPlayerState?.() === PAUSED)
  );
}
