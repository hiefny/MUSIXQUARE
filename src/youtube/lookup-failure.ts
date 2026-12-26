/**
 * MUSIXQUARE — YouTube Lookup Failures
 *
 * The words for a link or list that could not be read: a refusal needs another
 * link, no answer needs the connection, and anything else only another try.
 */

import { isBrowserReportedOffline } from '../core/browser-offline.ts';
import type { I18nKey } from '../i18n/index.ts';
import { YouTubePlaylistRefusedError, YouTubePlaylistTooLongError } from './playlist-source.ts';

/** Whether a request got no answer at all: fetch rejects with a TypeError
 *  without a connection, and a deadline (core/request-lifetime.ts) names its
 *  error TimeoutError. */
export function isYouTubeUnreachable(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof Error && error.name === 'TimeoutError') ||
    isBrowserReportedOffline()
  );
}

/** The notice for a list that could not be read just now. */
export function getPlaylistLookupFailureKey(error: unknown): I18nKey {
  return isYouTubeUnreachable(error) ? 'error.network_issue' : 'youtube.fetch_failed';
}

/** The notice for a list link that could not be added. */
export function getPlaylistAddFailureKey(error: unknown): I18nKey {
  if (error instanceof YouTubePlaylistTooLongError) return 'youtube.playlist_too_long';
  if (error instanceof YouTubePlaylistRefusedError) return 'youtube.link_refused';
  return getPlaylistLookupFailureKey(error);
}
