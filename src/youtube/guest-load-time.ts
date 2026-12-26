/**
 * How long a guest's iframe takes to load a place it is sent to. The room plays
 * on meanwhile, so an alignment has to send the iframe further ahead than that,
 * or this guest starts late again, and on a slow network it never catches up.
 */
import {
  RENDEZVOUS_MARGIN_SEC,
  SLOW_LOAD_MARGIN_MAX_SEC,
  YOUTUBE_SEEK_SETTLE_MS,
} from './constants.ts';
import { isYouTubeLive, readYouTubeLength } from './live-start.ts';
import type { YouTubePlayerInstance } from './_state.ts';

/** A load this short fits into the usual margin. */
const QUICK_LOAD_MS = (RENDEZVOUS_MARGIN_SEC * 1000) / 2;

/** When the iframe was sent to a place that it has yet to load, by performance.now(). */
let sentAt: number | null = null;
/** When it was told to play there, or null while it is held for the room to come. */
let releasedAt: number | null = null;
/** How long after that seek it was last seen without the place. */
let missingMs = 0;
/** How long the last place took to load. */
let loadMs = 0;
/** The last hold that was too short, and how long the iframe took to start after it. */
let lateHoldMs = 0;
let lateMs = 0;
/** Whether the iframe loads while it is held. One kind loads only once it plays. */
let holdsHelp = true;
/** Where the iframe began to play last. An ad stands still there. */
let playedFrom = 0;

/** The App sends the iframe to a place, to play it at once or to hold it there first. */
export function noteGuestSeek(holds = false): void {
  sentAt = performance.now();
  releasedAt = holds ? null : sentAt;
  missingMs = 0;
}

export function noteGuestRelease(): void {
  releasedAt = performance.now();
}

/** The iframe plays with the room, or gets another video. */
export function forgetGuestSeek(): void {
  sentAt = null;
}

function noteLoaded(ms: number): void {
  loadMs = ms;
  sentAt = null;
}

/** Where the part that the iframe holds ends, or Infinity when it does not say. */
function readLoadedEnd(player: YouTubePlayerInstance): number {
  const fraction = player.getVideoLoadedFraction ? player.getVideoLoadedFraction() : 1;
  // With nothing loaded, a live names an end hours away.
  if (!fraction) return 0;
  const { offset = 0, loaded } = player.playerInfo?.progressState ?? {};
  if (loaded !== undefined) return offset + loaded;
  return (readYouTubeLength(player) || Infinity) * fraction;
}

/**
 * Whether a held iframe has loaded the place it was sent to; ask until it has.
 * PAUSED does not tell: an iframe that played reports it at once, with nothing
 * loaded.
 */
export function hasGuestLoaded(player: YouTubePlayerInstance, place: number): boolean {
  if (sentAt === null) return true;
  const waitedMs = performance.now() - sentAt;
  if (waitedMs < YOUTUBE_SEEK_SETTLE_MS || readLoadedEnd(player) <= place) {
    missingMs = waitedMs;
    return false;
  }
  if (missingMs > YOUTUBE_SEEK_SETTLE_MS) {
    lateMs = 0;
    holdsHelp = true;
  }
  // The page can have slept since it was last asked, so only that much is sure.
  noteLoaded(missingMs);
  return true;
}

/**
 * Whether the iframe, told to play, may still load. After longer than any hold
 * lasts, its page slept, its network was gone, or something paused it silently.
 */
function isStarting(): boolean {
  if (sentAt === null || releasedAt === null) return false;
  return performance.now() - releasedAt < SLOW_LOAD_MARGIN_MAX_SEC * 1000;
}

export function noteGuestYouTubeState(player: YouTubePlayerInstance, state: number): void {
  if (state === 1) playedFrom = player.getCurrentTime();
  if (state === 2 && releasedAt !== null) forgetGuestSeek();
  if (state !== 1 || sentAt === null || releasedAt === null || !isStarting()) return;
  const now = performance.now();
  const startMs = now - releasedAt;
  const holdMs = releasedAt - sentAt;
  const isAsLate = holdMs > 0 && startMs <= 1.5 * lateMs;
  // Only a clearly longer hold that changed nothing proves that none helps, or
  // any other one after a hold as long as they get.
  const wasLongest = lateHoldMs + QUICK_LOAD_MS > SLOW_LOAD_MARGIN_MAX_SEC * 1000;
  if (isAsLate && (wasLongest || holdMs > lateHoldMs + QUICK_LOAD_MS)) holdsHelp = false;
  if (holdMs > 0) {
    lateHoldMs = holdMs;
    lateMs = startMs;
  }
  // One that starts soon after its release had the place by then.
  const needsHold = startMs > QUICK_LOAD_MS && (holdsHelp || !isAsLate);
  noteLoaded(needsHold ? now - sentAt : 0);
}

/** Whether the iframe still loads the place it was last sent to. */
export function isGuestSeekLoading(state: number | undefined): boolean {
  return state === 3 && isStarting();
}

/** False while an ad plays: it stands still, and ignores a seek. */
export function hasGuestPlayedOn(state: number | undefined, currentTime: number): boolean {
  return state === 1 && currentTime > playedFrom;
}

/**
 * How far ahead of the room, which is at `roomTime`, an alignment sends this
 * iframe: as long as it loads two parts, the one it starts in and the next.
 * An iframe that loads quickly, or that holds the place already, needs only the
 * usual margin.
 */
export function getGuestMarginSec(
  player: YouTubePlayerInstance,
  state: number | undefined,
  roomTime: number,
): number {
  const soFarMs = isGuestSeekLoading(state) ? performance.now() - (sentAt ?? 0) : 0;
  // One that still loads takes longer than it has so far, and a live's parts are longer.
  const partMs = Math.max(soFarMs * (isYouTubeLive(player) ? 3 : 1.5), loadMs);
  const holdsPlace = state === 1 && readLoadedEnd(player) >= roomTime + 2 * RENDEZVOUS_MARGIN_SEC;
  if (partMs <= QUICK_LOAD_MS || holdsPlace) return RENDEZVOUS_MARGIN_SEC;
  return Math.min((2 * partMs) / 1000, SLOW_LOAD_MARGIN_MAX_SEC);
}

export function resetGuestLoadTime(): void {
  forgetGuestSeek();
  loadMs = 0;
  lateMs = 0;
  holdsHelp = true;
  playedFrom = 0;
}
