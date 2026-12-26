/**
 * MUSIXQUARE — YouTube Link Sources (leaf module)
 *
 * Which YouTube address a text holds and what its video and list IDs mean for
 * an add. It imports only another leaf, so the link field, every add path and
 * their tests share one set of rules.
 */

import { isYouTubeVideoId } from '../control/protocol.ts';

/** YouTube answered that the list cannot be read. Asking again cannot help,
 *  unlike a network failure, a timeout or a spent quota. */
export class YouTubePlaylistRefusedError extends Error {}

/** The list holds more videos than a playlist row can take. */
export class YouTubePlaylistTooLongError extends YouTubePlaylistRefusedError {}

// The character before the host keeps notyoutube.com out; a subdomain's dot
// and the slashes of a scheme pass.
const VIDEO_PATTERN =
  /(?:^|[^\w-])(?:youtube\.com\/watch\?(?:[^&]*&)*v=|youtu\.be\/|youtube\.com\/(?:embed|shorts|live)\/)([a-zA-Z0-9_-]{11})(?![a-zA-Z0-9_-])/;
const PLAYLIST_PATTERN =
  /(?:^|[^\w-])(?:youtube(?:-nocookie)?\.com|youtu\.be)\/\S*?[?&]list=([a-zA-Z0-9_-]+)/i;

export function extractYouTubeVideoId(url: string): string | null {
  // Hostnames are case-insensitive; paths, query names and video IDs are not.
  const normalizedHost = url.replace(
    /^((?:[a-z][a-z0-9+.-]*:)?\/\/)?([^/?#]+)/i,
    (_authority, prefix: string | undefined, host: string) =>
      `${prefix || ''}${host.toLowerCase()}`,
  );
  const videoId = normalizedHost.match(VIDEO_PATTERN)?.[1];
  return videoId && isYouTubeVideoId(videoId) ? videoId : null;
}

export function extractYouTubePlaylistId(url: string): string | null {
  return url.match(PLAYLIST_PATTERN)?.[1] ?? null;
}

/** Shared text often carries words around a link, or a second link on the
 *  next line. The first YouTube link decides; its video and list are never
 *  mixed with another link's. Text without one is returned whole. */
export function pickYouTubeLink(text: string): string {
  const link = text
    .split(/\s+/)
    .find((part) => extractYouTubeVideoId(part) || extractYouTubePlaylistId(part));
  return link ?? text;
}

export function isYouTubeLiveUrl(url: string): boolean {
  return /(?:^|\/\/)(?:(?:www|m|music)\.)?youtube\.com\/live\/[a-zA-Z0-9_-]{11}(?:[/?#&]|$)/i.test(
    pickYouTubeLink(String(url || '')),
  );
}

/** An address, also a YouTube one written without https://, is never a search. */
export function looksLikeUrl(value: string): boolean {
  return (
    /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ||
    /^www\./i.test(value) ||
    /^(?:[\w-]+\.)*(?:youtube\.com|youtu\.be)\//i.test(value)
  );
}

/**
 * The list to add for a link, or null when the link means its one video.
 * Next to a video, YouTube's generated Mixes (RD...) are not a list anyone
 * chose, and Watch later (WL) and the liked lists (LL, LM) can be read by
 * their owner alone. RDCLAK5uy_ lists are YouTube Music's own public
 * playlists, not Mixes.
 */
export function getAddablePlaylistId(
  videoId: string | null,
  playlistId: string | null,
): string | null {
  if (videoId && playlistId && /^(?:RD(?!CLAK5uy_)|(?:WL|LL|LM)$)/.test(playlistId)) return null;
  return playlistId;
}

/** The plain address of a source, without the text or extra parameters that
 *  came with it. YouTube's title lookup refuses anything but an address. A
 *  live link stays one, since only its address tells that it is live. */
export function getYouTubeSourceUrl(
  videoId: string | null,
  playlistId: string | null,
  live = false,
): string {
  if (!videoId) return `https://www.youtube.com/playlist?list=${playlistId ?? ''}`;
  if (live) {
    return `https://www.youtube.com/live/${videoId}${playlistId ? `?list=${playlistId}` : ''}`;
  }
  return `https://www.youtube.com/watch?v=${videoId}${playlistId ? `&list=${playlistId}` : ''}`;
}
