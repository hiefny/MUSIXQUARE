/**
 * MUSIXQUARE — YouTube Link Sources (leaf module)
 *
 * What a link's video and list IDs mean for an add. Import-free, so the
 * preview, every add path and their tests share one set of rules.
 */

/** YouTube answered that the list cannot be read. Asking again cannot help,
 *  unlike a network failure, a timeout or a spent quota. */
export class YouTubePlaylistRefusedError extends Error {}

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
 *  came with it. YouTube's title lookup refuses anything but an address. */
export function getYouTubeSourceUrl(videoId: string | null, playlistId: string | null): string {
  if (!videoId) return `https://www.youtube.com/playlist?list=${playlistId ?? ''}`;
  return `https://www.youtube.com/watch?v=${videoId}${playlistId ? `&list=${playlistId}` : ''}`;
}
