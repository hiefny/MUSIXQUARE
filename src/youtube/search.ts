/**
 * MUSIXQUARE — YouTube Search & URL Extraction
 *
 * Manages: Video/Playlist ID extraction, oEmbed preview fetch,
 * oEmbed title cache.
 */

import { log } from '../core/log.ts';
import { isCapabilityChallengeCancelled } from '../core/capability.ts';
import { bus } from '../core/events.ts';
import { t } from '../i18n/index.ts';
import { getState } from '../core/state.ts';
import { isBrowserReportedOffline } from '../core/browser-offline.ts';
import { MSG, DELAY } from '../core/constants.ts';
import { setManagedTimer, clearManagedTimer, delay } from '../core/timers.ts';
// Import broadcast from the peer-state leaf, not the network/peer facade —
// the facade drags in host.ts/guest.ts and closed the four-domain
// ui/network/chat/youtube import cycle (same cycle-break precedent as
// chat/protocol.ts). Same function object at runtime.
import { broadcast } from '../network/peer-state.ts';
import {
  hasServerAnsweredTitles,
  isTitleRefused,
  noteServerAnsweredTitles,
  noteTitleRefused,
  updateSubItemTitlesBulk,
} from './_state.ts';
import { getQueueItemById } from '../player/queue-model.ts';
import { getPlaylistSubItemsKey } from './queue-manifest.ts';
import type { QueueItemId } from '../types/index.ts';
import type { I18nKey } from '../i18n/index.ts';
import {
  OEMBED_FETCH_TIMEOUT_MS,
  OEMBED_INITIAL_BATCH_SIZE,
  OEMBED_BACKGROUND_THROTTLE_MS,
  OEMBED_MAX_RATE_REFUSALS,
  OEMBED_PREVIEW_DEBOUNCE_MS,
  YOUTUBE_PLAYLIST_MANIFEST_TIMEOUT_MS,
} from './constants.ts';
import { fetchWithTimeout, normalizeExternalTitle, rememberOEmbedMetadata } from './oembed.ts';
import { isYouTubeUnreachable } from './lookup-failure.ts';
import {
  extractYouTubePlaylistId,
  extractYouTubeVideoId,
  getAddablePlaylistId,
  getYouTubeSourceUrl,
  looksLikeUrl,
  pickYouTubeLink,
  YouTubePlaylistRefusedError,
  YouTubePlaylistTooLongError,
} from './playlist-source.ts';
import { applyUserTextFontFallback } from '../ui/user-text-font.ts';
import { setTextInPlace } from '../ui/text-in-place.ts';
import { cancelResponseBody, readBoundedJsonResponse } from '../core/request-lifetime.ts';

const YOUTUBE_SEARCH_ENDPOINT = '/api/youtube-search';
const YOUTUBE_PLAYLIST_MANIFEST_ENDPOINT = '/api/youtube-playlist-manifest';
// Longer than the server's own wait for YouTube (UPSTREAM_JSON_TIMEOUT_MS in
// cloudflare/app-worker.ts, 10 s), so an answer it still gets is not dropped.
const YOUTUBE_SEARCH_TIMEOUT_MS = 12_000;
const YOUTUBE_CONTROL_RESPONSE_MAX_BYTES = 256 * 1024;
// 5,000 IDs with their titles; 100 characters is the longest YouTube allows.
const YOUTUBE_PLAYLIST_MANIFEST_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;
const YOUTUBE_OEMBED_RESPONSE_MAX_BYTES = 64 * 1024;
const YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS = 5_000;
const YOUTUBE_PLAYLIST_PREVIEW_BUDGET_MS = 8_000;
const YOUTUBE_PLAYLIST_PREVIEW_CACHE_TTL_MS = 10 * 60 * 1000;
const YOUTUBE_PLAYLIST_PREVIEW_CACHE_MAX = 25;
const YOUTUBE_SEARCH_CACHE_MAX = 25;
const YOUTUBE_SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;

type YouTubeInputKind = 'empty' | 'video-url' | 'playlist-url' | 'search-query' | 'invalid-url';

interface YouTubeInputIntent {
  kind: YouTubeInputKind;
  raw: string;
  videoId: string | null;
  playlistId: string | null;
  query: string | null;
}

interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  publishedAt?: string;
  url: string;
}

interface YouTubeSearchErrorPayload {
  error?: string;
  upstreamStatus?: number;
  reason?: string;
  message?: string;
}

interface YouTubePlaylistEntry {
  playlistId: string;
  videoId: string;
  title: string;
}

export interface YouTubePlaylistManifest extends YouTubePlaylistEntry {
  videoIds: string[];
  /** One for each ID, empty where unknown. Absent when the list came from this device's cache. */
  titles?: readonly string[];
}

interface YouTubePlaylistManifestCacheEntry {
  manifest: YouTubePlaylistManifest;
  ts: number;
}

// fetchWithTimeout / normalizeExternalTitle / fetchOEmbedTitle live in
// ./oembed.ts (pure fetch leaf, shared with ui/chat-render.ts).

// ─── URL Extraction ────────────────────────────────────────────────

export { extractYouTubePlaylistId, extractYouTubeVideoId } from './playlist-source.ts';

function normalizeSearchQuery(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** The search reads no more of a query (QUERY_MAX_LENGTH in
 *  cloudflare/app-worker.ts; search.test.ts keeps the two equal). */
const YOUTUBE_SEARCH_QUERY_MAX_LENGTH = 120;

function isLongSearchQuery(query: string): boolean {
  return query.length > YOUTUBE_SEARCH_QUERY_MAX_LENGTH;
}

export function getYouTubeInputIntent(value: string): YouTubeInputIntent {
  const raw = normalizeSearchQuery(value || '');
  if (!raw) {
    return { kind: 'empty', raw, videoId: null, playlistId: null, query: null };
  }

  const link = pickYouTubeLink(raw);
  const videoId = extractYouTubeVideoId(link);
  const playlistId = extractYouTubePlaylistId(link);

  if (videoId) {
    return { kind: 'video-url', raw, videoId, playlistId, query: null };
  }
  if (playlistId) {
    return { kind: 'playlist-url', raw, videoId: null, playlistId, query: null };
  }
  if (looksLikeUrl(raw)) {
    return { kind: 'invalid-url', raw, videoId: null, playlistId: null, query: null };
  }

  return { kind: 'search-query', raw, videoId: null, playlistId: null, query: raw };
}

// YouTube Search (Data API proxy)

const _searchResultCache = new Map<string, { ts: number; results: YouTubeSearchResult[] }>();
let _searchAbort: AbortController | null = null;
let _selectedSearchResult: YouTubeSearchResult | null = null;
let _selectedSearchQuery = '';
let _latestSearchQuery = '';

function cacheKeyForQuery(query: string): string {
  return normalizeSearchQuery(query).toLocaleLowerCase();
}

function searchCacheGet(query: string): YouTubeSearchResult[] | null {
  const key = cacheKeyForQuery(query);
  const cached = _searchResultCache.get(key);
  if (!cached) return null;
  if (Date.now() - cached.ts > YOUTUBE_SEARCH_CACHE_TTL_MS) {
    _searchResultCache.delete(key);
    return null;
  }
  _searchResultCache.delete(key);
  _searchResultCache.set(key, cached);
  return cached.results;
}

function searchCacheSet(query: string, results: YouTubeSearchResult[]): void {
  const key = cacheKeyForQuery(query);
  if (_searchResultCache.size >= YOUTUBE_SEARCH_CACHE_MAX) {
    const oldest = _searchResultCache.keys().next().value;
    if (oldest !== undefined) _searchResultCache.delete(oldest);
  }
  _searchResultCache.set(key, { ts: Date.now(), results });
}

/** Text from our own server, which has already decoded what YouTube escaped.
 *  Decoding it again would change a title that spells out an entity. */
function serverText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeSearchResults(value: unknown): YouTubeSearchResult[] {
  const payload = value as { results?: unknown };
  if (!Array.isArray(payload?.results)) return [];

  return payload.results
    .map((item): YouTubeSearchResult | null => {
      if (!item || typeof item !== 'object') return null;
      const row = item as Record<string, unknown>;
      const videoId = typeof row.videoId === 'string' ? row.videoId : '';
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
      return {
        videoId,
        title: serverText(row.title),
        channelTitle: serverText(row.channelTitle),
        // https:// whitelist: own /api/youtube-search returns i.ytimg.com URLs,
        // but defense-in-depth blocks data:/javascript: if backend ever drifts.
        // Empty string falls back to canonical mqdefault.jpg in the renderer.
        thumbnailUrl:
          typeof row.thumbnailUrl === 'string' && row.thumbnailUrl.startsWith('https://')
            ? row.thumbnailUrl
            : '',
        publishedAt: typeof row.publishedAt === 'string' ? row.publishedAt : undefined,
        url:
          typeof row.url === 'string' && row.url.includes(videoId)
            ? row.url
            : `https://www.youtube.com/watch?v=${videoId}`,
      };
    })
    .filter((item): item is YouTubeSearchResult => !!item);
}

/** The search quota or this device's rate limit is spent. When it comes back
 *  is not known here; a pasted link still works. */
class YouTubeSearchLimitedError extends Error {}

export async function fetchYouTubeSearchResults(
  query: string,
  externalSignal?: AbortSignal,
): Promise<YouTubeSearchResult[]> {
  // A pasted text can be longer than an address may be, so send only what the
  // search reads, without half of a character at the cut.
  const normalizedQuery = normalizeSearchQuery(query)
    .slice(0, YOUTUBE_SEARCH_QUERY_MAX_LENGTH)
    .replace(/[\uD800-\uDBFF]$/u, '');
  if (!normalizedQuery) return [];

  const cached = searchCacheGet(normalizedQuery);
  if (cached) return cached;

  const endpoint = `${YOUTUBE_SEARCH_ENDPOINT}?q=${encodeURIComponent(normalizedQuery)}`;
  const response = await fetchWithTimeout(
    endpoint,
    YOUTUBE_SEARCH_TIMEOUT_MS,
    externalSignal,
    {},
    'youtube-search',
  );
  if (!response.ok) {
    let payload: YouTubeSearchErrorPayload = {};
    try {
      payload = (await readBoundedJsonResponse(
        response,
        YOUTUBE_CONTROL_RESPONSE_MAX_BYTES,
      )) as YouTubeSearchErrorPayload;
    } catch {
      /* ignore malformed error bodies */
    }
    const reason = payload.reason || payload.error || 'unknown';
    const detail = payload.message ? `: ${payload.message}` : '';
    const message = `YouTube search HTTP ${response.status} (${reason})${detail}`;
    throw response.status === 429 ? new YouTubeSearchLimitedError(message) : new Error(message);
  }

  const results = normalizeSearchResults(
    await readBoundedJsonResponse(response, YOUTUBE_CONTROL_RESPONSE_MAX_BYTES),
  );
  searchCacheSet(normalizedQuery, results);
  return results;
}

/** YouTube's answers that a list is missing, private, or never handed out
 *  (Watch later). A spent quota or a key problem is about the server, not the
 *  list, so any other reason stays a failure worth another try. */
const PLAYLIST_REFUSAL_REASONS = new Set([
  'playlistNotFound',
  'playlistItemsNotAccessible',
  'playlistOperationUnsupported',
]);

function isPlaylistRefusal(payload: YouTubeSearchErrorPayload): boolean {
  return (
    payload.error === 'YOUTUBE_PLAYLIST_HAS_NO_PLAYABLE_ENTRY' ||
    payload.upstreamStatus === 404 ||
    PLAYLIST_REFUSAL_REASONS.has(payload.reason ?? '')
  );
}

export async function resolveYouTubePlaylistManifest(
  playlistId: string,
  externalSignal?: AbortSignal,
): Promise<YouTubePlaylistManifest> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(playlistId)) {
    throw new Error('Invalid YouTube playlist ID');
  }

  const endpoint = `${YOUTUBE_PLAYLIST_MANIFEST_ENDPOINT}?playlistId=${encodeURIComponent(playlistId)}&titles=1`;
  const response = await fetchWithTimeout(
    endpoint,
    YOUTUBE_PLAYLIST_MANIFEST_TIMEOUT_MS,
    externalSignal,
    { headers: { Accept: 'application/json' } },
    'youtube-search',
  );
  if (!response.ok) {
    const payload = (await readBoundedJsonResponse(
      response,
      YOUTUBE_CONTROL_RESPONSE_MAX_BYTES,
    ).catch(() => ({}))) as YouTubeSearchErrorPayload;
    const reason = payload.error || payload.reason || response.statusText || 'unknown';
    const message = `YouTube playlist manifest HTTP ${response.status} (${reason})`;
    if (payload.error === 'YOUTUBE_PLAYLIST_MANIFEST_TOO_LARGE') {
      throw new YouTubePlaylistTooLongError(message);
    }
    if (isPlaylistRefusal(payload)) throw new YouTubePlaylistRefusedError(message);
    throw new Error(message);
  }

  const value: unknown = await readBoundedJsonResponse(
    response,
    YOUTUBE_PLAYLIST_MANIFEST_RESPONSE_MAX_BYTES,
  );
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid YouTube playlist manifest response');
  }
  const payload = value as Record<string, unknown>;
  const title = serverText(payload.title);
  const { videoIds, titles } = payload;
  if (
    Object.keys(payload).some(
      (key) => !['playlistId', 'title', 'titles', 'videoId', 'videoIds'].includes(key),
    ) ||
    payload.playlistId !== playlistId ||
    typeof payload.videoId !== 'string' ||
    !/^[A-Za-z0-9_-]{11}$/.test(payload.videoId) ||
    !Array.isArray(videoIds) ||
    videoIds.length === 0 ||
    videoIds.length > YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS ||
    videoIds.some(
      (videoId) => typeof videoId !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(videoId),
    ) ||
    videoIds[0] !== payload.videoId ||
    (titles !== undefined && (!Array.isArray(titles) || titles.length !== videoIds.length)) ||
    !title ||
    title.length > 300
  ) {
    throw new Error('Invalid YouTube playlist manifest response');
  }

  return {
    playlistId,
    videoId: payload.videoId,
    videoIds: [...videoIds],
    title,
    ...(titles === undefined ? {} : { titles: titles.map(serverText) }),
  };
}

const _playlistPreviewManifestCache = new Map<string, YouTubePlaylistManifestCacheEntry>();

function cloneYouTubePlaylistManifest(manifest: YouTubePlaylistManifest): YouTubePlaylistManifest {
  return { ...manifest, videoIds: [...manifest.videoIds] };
}

function cachePreviewPlaylistManifest(manifest: YouTubePlaylistManifest): void {
  const playlistId = manifest.playlistId;
  _playlistPreviewManifestCache.delete(playlistId);
  while (_playlistPreviewManifestCache.size >= YOUTUBE_PLAYLIST_PREVIEW_CACHE_MAX) {
    const oldest = _playlistPreviewManifestCache.keys().next().value;
    if (oldest === undefined) break;
    _playlistPreviewManifestCache.delete(oldest);
  }
  _playlistPreviewManifestCache.set(playlistId, {
    manifest: cloneYouTubePlaylistManifest(manifest),
    ts: Date.now(),
  });
}

/**
 * Synchronously returns a manifest that finished prefetching while its URL
 * preview was open. The clone keeps click-path callers from mutating the
 * bounded preview cache.
 */
export function getPrefetchedYouTubePlaylistManifest(
  playlistId: string,
): YouTubePlaylistManifest | null {
  const entry = _playlistPreviewManifestCache.get(playlistId);
  if (!entry) return null;
  if (Date.now() - entry.ts > YOUTUBE_PLAYLIST_PREVIEW_CACHE_TTL_MS) {
    _playlistPreviewManifestCache.delete(playlistId);
    return null;
  }
  _playlistPreviewManifestCache.delete(playlistId);
  _playlistPreviewManifestCache.set(playlistId, entry);
  return cloneYouTubePlaylistManifest(entry.manifest);
}

function getStatusText(): HTMLElement | null {
  return document.getElementById('youtube-preview-status');
}

function getPreviewContainer(): HTMLElement | null {
  return document.getElementById('youtube-preview');
}

function getSearchResultsContainer(): HTMLElement | null {
  return document.getElementById('youtube-search-results');
}

function updateSearchScrollMask(): void {
  const resultsEl = getSearchResultsContainer();
  if (!resultsEl || resultsEl.hidden) return;

  const maxScrollTop = Math.max(0, resultsEl.scrollHeight - resultsEl.clientHeight);
  const hasOverflow = maxScrollTop > 2;
  const scrollTop = resultsEl.scrollTop;

  resultsEl.classList.toggle('can-scroll-up', hasOverflow && scrollTop > 2);
  resultsEl.classList.toggle('can-scroll-down', hasOverflow && scrollTop < maxScrollTop - 2);
}

function bindSearchScrollMask(): void {
  const resultsEl = getSearchResultsContainer();
  if (!resultsEl || resultsEl.dataset.scrollMaskBound === '1') return;
  resultsEl.dataset.scrollMaskBound = '1';
  resultsEl.addEventListener('scroll', () => updateSearchScrollMask(), { passive: true });
  // The list fills the sheet, so a resized window or a taller box changes
  // whether it scrolls.
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => updateSearchScrollMask()).observe(resultsEl);
  }
}

/**
 * The line under the YouTube box. The shared line rule in css/style.css
 * colours it; 'error' adds .error (the danger red at the label weight) for a
 * failed search, an invalid link or a failed lookup. Only an invalid link is
 * a wrong value, so only it marks the box aria-invalid, which also turns the
 * underline red (owner decision 2026-11-03).
 */
function setStatus(key: I18nKey, tone: 'rest' | 'error' = 'rest'): void {
  const status = getStatusText();
  if (!status) return;
  // Search completion and failure are asynchronous, so visual text alone is
  // not enough for screen-reader users. index.html keeps this line as one
  // atomic, polite live region rather than announcing every result row as it
  // is mounted.
  status.hidden = false;
  status.setAttribute('data-i18n', key);
  const text = t(key);
  // Every letter typed lands here. A repeated error still replaces its text,
  // because an unchanged live region would not be spoken again.
  if (tone === 'error' && status.textContent === text) status.textContent = text;
  else setTextInPlace(status, text);
  status.classList.toggle('error', tone === 'error');
  const input = document.getElementById('youtube-url-input');
  if (key === 'youtube.invalid_link') input?.setAttribute('aria-invalid', 'true');
  else input?.removeAttribute('aria-invalid');
}

/**
 * Says once that the previewed link can be added. The card takes the place of
 * the line, so the line stays hidden: its new text is only the box's
 * description, and a separate region speaks, starting with the card's title.
 */
function announcePreviewReady(): void {
  const status = getStatusText();
  if (status?.hidden) {
    setStatus('youtube.search_selected');
    status.hidden = true;
  }
  const announcement = document.getElementById('youtube-preview-announcement');
  if (!announcement) return;
  const names = ['youtube-preview-title', 'youtube-preview-channel'].map(
    (id) => document.getElementById(id)?.innerText,
  );
  // A line that shows speaks for itself.
  const ready = status?.hidden ? t('youtube.search_selected') : '';
  announcement.textContent = [...names, ready].filter(Boolean).join('\n');
}

function clearPreviewAnnouncement(): void {
  document.getElementById('youtube-preview-announcement')?.replaceChildren();
}

type YouTubePrimaryMode = 'off' | 'search' | 'busy' | 'add' | 'retry';

const YOUTUBE_PRIMARY_LABELS: Record<YouTubePrimaryMode, I18nKey> = {
  off: 'player.play_start',
  search: 'youtube.search_button',
  busy: 'common.wait',
  add: 'player.play_start',
  retry: 'common.retry',
};

/**
 * A busy button is disabled, and the browser then moves focus off it to the
 * page. Each button remembers that it had focus when it went busy and takes
 * it back once it can act again, so a keyboard user's next Enter acts on the
 * results. It never takes focus from another element the person moved to.
 */
const _focusedWhenBusy = new WeakSet<HTMLButtonElement>();

function setButtonBusyFocus(button: HTMLButtonElement, state: 'busy' | 'on' | 'off'): void {
  if (state === 'busy') {
    if (document.activeElement === button) _focusedWhenBusy.add(button);
    return;
  }
  if (!_focusedWhenBusy.delete(button) || state === 'off') return;
  const active = document.activeElement;
  if (active === null || active === document.body) button.focus({ preventScroll: true });
}

/**
 * The one writer of the YouTube sheet's big button (owner decision
 * 2026-11-03): 'off' on an empty box or a link it cannot add, 'search' while
 * a query is typed and nothing is picked (it runs the same search as Enter
 * and the magnifier), 'busy' while a search, a link lookup or the iOS prime
 * wait runs, 'add' once a result is picked or a link previews, and 'retry'
 * when a link lookup got no answer, which looks the same link up again.
 * data-mode tells src/ui/player-controls.ts which action a click takes.
 */
export function setYouTubePrimaryButton(mode: YouTubePrimaryMode): void {
  const playBtn = document.getElementById('youtube-play-btn') as HTMLButtonElement | null;
  if (!playBtn) return;
  const enabled = mode === 'search' || mode === 'add' || mode === 'retry';
  if (mode === 'busy') setButtonBusyFocus(playBtn, 'busy');
  playBtn.disabled = !enabled;
  const label = YOUTUBE_PRIMARY_LABELS[mode];
  playBtn.setAttribute('data-i18n', label);
  setTextInPlace(playBtn, t(label));
  playBtn.dataset.mode = mode;
  if (mode === 'busy') playBtn.setAttribute('aria-busy', 'true');
  else playBtn.removeAttribute('aria-busy');
  if (mode !== 'busy') setButtonBusyFocus(playBtn, enabled ? 'on' : 'off');
}

/**
 * Says why the link or the search leads to nothing. The button changes first:
 * with a longer label the buttons can need a second row, and the line is brought
 * into view in the space that is left.
 */
function showInputProblem(key: I18nKey, button: YouTubePrimaryMode): void {
  setStatus(key, 'error');
  setYouTubePrimaryButton(button);
  bus.emit('youtube:input-problem-shown');
}

function setYouTubeSearchButton(enabled: boolean, busy = false): void {
  const searchBtn = document.getElementById('youtube-search-btn') as HTMLButtonElement | null;
  if (!searchBtn) return;
  if (busy) setButtonBusyFocus(searchBtn, 'busy');
  searchBtn.disabled = !enabled;
  if (busy) {
    searchBtn.setAttribute('aria-busy', 'true');
  } else {
    searchBtn.removeAttribute('aria-busy');
    setButtonBusyFocus(searchBtn, enabled ? 'on' : 'off');
  }
}

let _searchScrollbarRelayoutPending = false;

function scheduleSearchScrollbarRelayout(): void {
  if (_searchScrollbarRelayoutPending) return;
  _searchScrollbarRelayoutPending = true;
  window.requestAnimationFrame(() => {
    _searchScrollbarRelayoutPending = false;
    const results = getSearchResultsContainer();
    if (results && !results.hidden) bus.emit('ui:scrollbar-reveal', results);
    else bus.emit('ui:scrollbar-relayout');
    updateSearchScrollMask();
  });
}

function hidePreviewCard(): void {
  const preview = getPreviewContainer();
  if (!preview) return;
  preview.hidden = true;
}

function clearSearchResults(): void {
  _selectedSearchResult = null;
  _selectedSearchQuery = '';
  const resultsEl = getSearchResultsContainer();
  if (resultsEl) {
    resultsEl.hidden = true;
    resultsEl.removeAttribute('aria-busy');
    resultsEl.replaceChildren();
    resultsEl.classList.remove('can-scroll-up', 'can-scroll-down');
    scheduleSearchScrollbarRelayout();
  }
}

function abortSearch(): void {
  if (_searchAbort) {
    _searchAbort.abort();
    _searchAbort = null;
  }
}

function renderSearchSkeleton(): void {
  const resultsEl = getSearchResultsContainer();
  if (!resultsEl) return;

  resultsEl.hidden = false;
  resultsEl.setAttribute('aria-busy', 'true');
  for (let index = 0; index < 5; index++) {
    const row = document.createElement('div');
    row.className = 'yt-search-result yt-search-skeleton';
    row.setAttribute('aria-hidden', 'true');
    const thumb = document.createElement('span');
    thumb.className = 'yt-search-thumb yt-skeleton-block';
    const meta = document.createElement('span');
    meta.className = 'yt-search-meta';
    const title = document.createElement('span');
    title.className = 'yt-search-title yt-skeleton-block';
    const channel = document.createElement('span');
    channel.className = 'yt-search-channel yt-skeleton-block';
    meta.append(title, channel);
    row.append(thumb, meta);
    resultsEl.appendChild(row);
  }
  resultsEl.scrollTop = 0;
  bindSearchScrollMask();
  scheduleSearchScrollbarRelayout();
}

function selectSearchResult(result: YouTubeSearchResult, query: string): void {
  _selectedSearchResult = result;
  _selectedSearchQuery = normalizeSearchQuery(query);

  const resultsEl = getSearchResultsContainer();
  if (resultsEl) {
    for (const el of Array.from(resultsEl.querySelectorAll<HTMLElement>('.yt-search-result'))) {
      const isSelected = el.dataset.videoId === result.videoId;
      el.classList.toggle('selected', isSelected);
      el.setAttribute('aria-pressed', String(isSelected));
    }
  }

  setStatus('youtube.search_selected');
  setYouTubePrimaryButton('add');
}

function renderSearchResults(query: string, results: YouTubeSearchResult[]): void {
  const resultsEl = getSearchResultsContainer();
  if (!resultsEl) return;

  resultsEl.replaceChildren();
  resultsEl.hidden = false;
  resultsEl.removeAttribute('aria-busy');
  bindSearchScrollMask();
  scheduleSearchScrollbarRelayout();

  for (const result of results) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'yt-search-result';
    btn.dataset.videoId = result.videoId;
    btn.setAttribute('aria-pressed', 'false');

    const thumb = document.createElement('img');
    thumb.className = 'yt-search-thumb';
    thumb.alt = '';
    thumb.loading = 'lazy';
    thumb.src = result.thumbnailUrl || `https://i.ytimg.com/vi/${result.videoId}/mqdefault.jpg`;

    const meta = document.createElement('span');
    meta.className = 'yt-search-meta';

    const title = document.createElement('span');
    title.className = 'yt-search-title';
    title.dir = 'auto';
    title.textContent = result.title || t('common.youtube_video');
    applyUserTextFontFallback(title, title.textContent);

    const channel = document.createElement('span');
    channel.className = 'yt-search-channel';
    channel.dir = 'auto';
    channel.textContent = result.channelTitle || 'YouTube';
    applyUserTextFontFallback(channel, channel.textContent);

    meta.append(title, channel);
    btn.append(thumb, meta);
    btn.addEventListener('click', () => selectSearchResult(result, query));
    resultsEl.appendChild(btn);
  }

  if (results.length > 0) {
    selectSearchResult(results[0], query);
    resultsEl.scrollTop = 0;
    bus.emit('youtube:search-results-shown');
    scheduleSearchScrollbarRelayout();
  } else {
    clearSearchResults();
    setStatus('youtube.search_no_results');
    setYouTubePrimaryButton('search');
  }
}

export function getSelectedYouTubeSearchResult(inputValue?: string): YouTubeSearchResult | null {
  if (!_selectedSearchResult) return null;
  if (inputValue !== undefined && normalizeSearchQuery(inputValue) !== _selectedSearchQuery) {
    return null;
  }
  return _selectedSearchResult;
}

export async function searchYouTubeFromInput(inputValue: string): Promise<void> {
  const intent = getYouTubeInputIntent(inputValue);
  if (intent.kind !== 'search-query' || !intent.query) return;

  abortSearch();
  hidePreviewCard();
  clearSearchResults();
  _latestSearchQuery = intent.query;
  setStatus('youtube.searching');
  setYouTubePrimaryButton('busy');
  setYouTubeSearchButton(false, true);
  renderSearchSkeleton();

  const abort = new AbortController();
  _searchAbort = abort;

  try {
    const results = await fetchYouTubeSearchResults(intent.query, abort.signal);
    if (abort.signal.aborted) return;
    renderSearchResults(intent.query, results);
  } catch (e) {
    if (abort.signal.aborted) return;
    // User-initiated Turnstile cancel is not a search failure: the query is
    // still typed, so offer the search again without the red error line.
    if (isCapabilityChallengeCancelled(e)) {
      clearSearchResults();
      setStatus(
        isLongSearchQuery(intent.query) ? 'youtube.search_prompt_long' : 'youtube.search_prompt',
      );
      setYouTubePrimaryButton('search');
      return;
    }
    log.warn('[YouTube Search] Fetch failed:', e);
    clearSearchResults();
    // A timeout says nothing sure about the connection, so it only asks for
    // another try.
    showInputProblem(
      e instanceof YouTubeSearchLimitedError
        ? 'youtube.search_limited'
        : e instanceof TypeError || isBrowserReportedOffline()
          ? 'error.network_issue'
          : 'youtube.search_failed',
      'search',
    );
  } finally {
    if (_searchAbort === abort) {
      _searchAbort = null;
      setYouTubeSearchButton(true);
    }
  }
}

export function clearYouTubeInputState(): void {
  _previewRefusedPlaylistId = null;
  clearPreviewDebounce();
  clearPreviewAnnouncement();
  abortSearch();
  clearSearchResults();
  _latestSearchQuery = '';
  hidePreviewCard();
  setStatus('youtube.enter_link_prompt');
  setYouTubePrimaryButton('off');
  setYouTubeSearchButton(false);

  const thumb = document.getElementById('youtube-preview-thumb') as HTMLImageElement | null;
  const title = document.getElementById('youtube-preview-title');
  const channel = document.getElementById('youtube-preview-channel');
  if (thumb) thumb.removeAttribute('src');
  if (title) title.textContent = '';
  if (channel) channel.textContent = '';
}

// ─── oEmbed Preview Fetch (UI-bound) ───────────────────────────────

let _previewAbort: AbortController | null = null;
let _previewGeneration = 0;

/** The list the previewed link names although YouTube refuses it. The sheet
 *  then offers only the link's video. */
let _previewRefusedPlaylistId: string | null = null;

/** Read by the submit before it closes the sheet: a refused list needs no
 *  second request, so the video still starts inside the press. */
export function isPreviewedYouTubePlaylistRefused(playlistId: string): boolean {
  return _previewRefusedPlaylistId === playlistId;
}

type PreviewManifestPrefetchResult = 'ready' | Error;

/** What YouTube's title lookup answers for a missing, private or
 *  non-embeddable video. Any other failure says nothing about the link. */
const OEMBED_REFUSAL_STATUSES = new Set([400, 401, 403, 404]);

class YouTubePreviewRefusedError extends Error {}

function abortPreviewRequest(): void {
  if (_previewAbort) {
    _previewAbort.abort();
    _previewAbort = null;
  }
}

function prefetchPreviewPlaylistManifest(
  playlistId: string,
  signal: AbortSignal,
): Promise<PreviewManifestPrefetchResult> {
  if (getPrefetchedYouTubePlaylistManifest(playlistId)) {
    return Promise.resolve('ready');
  }

  return resolveYouTubePlaylistManifest(playlistId, signal)
    .then((manifest) => {
      if (signal.aborted) return new Error('Preview closed');
      cachePreviewPlaylistManifest(manifest);
      return 'ready' as const;
    })
    .catch((error: unknown) => {
      if (!signal.aborted) {
        log.warn('[YouTube Preview] Playlist manifest prefetch failed:', error);
      }
      return error instanceof Error ? error : new Error(String(error));
    });
}

async function waitForPreviewManifestBudget(
  prefetch: Promise<PreviewManifestPrefetchResult>,
  startedAt: number,
  signal: AbortSignal,
): Promise<PreviewManifestPrefetchResult | 'timeout' | 'aborted'> {
  if (signal.aborted) return 'aborted';

  // A list that has already answered wins also once the budget is spent.
  const remainingMs = Math.max(0, YOUTUBE_PLAYLIST_PREVIEW_BUDGET_MS - (Date.now() - startedAt));

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: PreviewManifestPrefetchResult | 'timeout' | 'aborted'): void => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      signal.removeEventListener('abort', onAbort);
      resolve(result);
    };
    const onAbort = (): void => finish('aborted');
    const timeoutId = window.setTimeout(() => finish('timeout'), remainingMs);
    signal.addEventListener('abort', onAbort, { once: true });
    prefetch.then(finish).catch(() => finish('aborted'));
  });
}

/** Clear any pending preview debounce timer (call on overlay close). */
export function clearPreviewDebounce(): void {
  _previewGeneration++;
  clearManagedTimer('yt-preview-debounce');
  abortPreviewRequest();
}

/** Ask YouTube for the name, picture and channel of one address. */
async function fetchPreviewMetadata(
  sourceUrl: string,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(sourceUrl)}&format=json`;
  const response = await fetchWithTimeout(oembedUrl, OEMBED_FETCH_TIMEOUT_MS, signal);
  if (!response.ok) {
    await cancelResponseBody(response);
    const message = `YouTube oEmbed HTTP ${response.status}`;
    throw OEMBED_REFUSAL_STATUSES.has(response.status)
      ? new YouTubePreviewRefusedError(message)
      : new Error(message);
  }
  const data = (await readBoundedJsonResponse(
    response,
    YOUTUBE_OEMBED_RESPONSE_MAX_BYTES,
  )) as Record<string, unknown>;
  // The add that follows this preview asks for the same address.
  rememberOEmbedMetadata(sourceUrl, data);
  return data;
}

function renderPreviewCard(data: Record<string, unknown>): void {
  const thumb = document.getElementById('youtube-preview-thumb') as HTMLImageElement | null;
  const title = document.getElementById('youtube-preview-title');
  const chan = document.getElementById('youtube-preview-channel');
  if (thumb) {
    if (typeof data.thumbnail_url === 'string' && data.thumbnail_url) {
      // Always keep the thumb visible. If the actual fetch fails
      // (CSP, referrer policy, regional ytimg block, SW cache
      // mismatch on iOS WebView, etc.) the .yt-preview-thumb CSS
      // already paints a black 16:9 box via `background: #000` —
      // far better UX than collapsing the row entirely. Earlier
      // versions ran an onerror that hid the element, but that
      // turned every transient image-fetch hiccup into a stuck
      // empty card, which is what the launch-day reports caught.
      thumb.hidden = false;
      thumb.onerror = null;
      thumb.onload = null;
      thumb.src = data.thumbnail_url;
    } else {
      thumb.hidden = true;
    }
  }
  if (title) {
    title.innerText = normalizeExternalTitle(data?.title);
    applyUserTextFontFallback(title, title.innerText);
  }
  if (chan) {
    chan.innerText = normalizeExternalTitle(data?.author_name);
    applyUserTextFontFallback(chan, chan.innerText);
  }
}

/** Another link is needed: nothing here can be added. */
function showLinkRefusal(error: unknown): void {
  hidePreviewCard();
  showInputProblem(
    error instanceof YouTubePlaylistTooLongError
      ? 'youtube.playlist_too_long'
      : 'youtube.link_refused',
    'off',
  );
}

/** The link may be fine: Retry looks the same link up again. */
function showLookupFailure(error: unknown): void {
  hidePreviewCard();
  showInputProblem(
    isYouTubeUnreachable(error) ? 'error.network_issue' : 'youtube.fetch_failed',
    'retry',
  );
}

export function fetchYouTubePreview(url: string): void {
  const previewContainer = document.getElementById('youtube-preview');
  const statusText = document.getElementById('youtube-preview-status');

  if (!previewContainer || !statusText) return;

  const previewGeneration = ++_previewGeneration;
  clearManagedTimer('yt-preview-debounce');
  abortPreviewRequest();
  _previewRefusedPlaylistId = null;
  clearPreviewAnnouncement();
  const intent = getYouTubeInputIntent(url);

  if (intent.kind === 'empty') {
    abortSearch();
    clearSearchResults();
    hidePreviewCard();
    setStatus('youtube.enter_link_prompt');
    setYouTubePrimaryButton('off');
    setYouTubeSearchButton(false);
    return;
  }

  if (intent.kind === 'search-query') {
    hidePreviewCard();
    if (intent.query !== _latestSearchQuery) {
      abortSearch();
      clearSearchResults();
      _latestSearchQuery = '';
    }
    const selected = getSelectedYouTubeSearchResult(intent.query || '');
    setStatus(
      _searchAbort
        ? 'youtube.searching'
        : selected
          ? 'youtube.search_selected'
          : isLongSearchQuery(intent.query || '')
            ? 'youtube.search_prompt_long'
            : 'youtube.search_prompt',
    );
    // The same query drawn again while its search runs stays busy.
    setYouTubePrimaryButton(_searchAbort ? 'busy' : selected ? 'add' : 'search');
    setYouTubeSearchButton(_searchAbort === null, _searchAbort !== null);
    return;
  }

  abortSearch();
  clearSearchResults();
  setYouTubeSearchButton(false);

  const videoId = intent.videoId;
  // Match the submit path: a list it ignores next to a concrete video would
  // unnecessarily hold the primary button for up to the playlist preview
  // budget.
  const playlistId = getAddablePlaylistId(videoId, intent.playlistId);

  if (intent.kind === 'invalid-url' || (!videoId && !playlistId)) {
    hidePreviewCard();
    showInputProblem('youtube.invalid_link', 'off');
    return;
  }

  setStatus('youtube.fetching_info');
  setYouTubePrimaryButton('busy');

  setManagedTimer(
    'yt-preview-debounce',
    async () => {
      // Re-query DOM refs (overlay may have been destroyed and recreated during debounce)
      const freshPreview = document.getElementById('youtube-preview');
      const freshStatus = document.getElementById('youtube-preview-status');
      if (!freshPreview || !freshStatus) return;

      // Cancel previous in-flight fetch to prevent stale results overwriting newer ones
      if (_previewAbort) _previewAbort.abort();
      const abort = new AbortController();
      _previewAbort = abort;
      const previewStartedAt = Date.now();
      // A Standard guest only asks the host, whose device reads the whole list
      // itself, so this device waits for the list only when nothing names it.
      const asksHost =
        getState('network.hostConn') !== null && getState('room.context').kind === 'standard';
      let manifestPrefetch =
        playlistId && !asksHost ? prefetchPreviewPlaylistManifest(playlistId, abort.signal) : null;
      const isCurrentPreview = (): boolean =>
        !abort.signal.aborted && previewGeneration === _previewGeneration;
      const lookUp = (names: 'video' | 'playlist'): Promise<Record<string, unknown>> =>
        fetchPreviewMetadata(
          names === 'playlist'
            ? getYouTubeSourceUrl(null, playlistId)
            : getYouTubeSourceUrl(videoId, null),
          abort.signal,
        );

      try {
        // Asked for a link with both, YouTube gives the video's title, but the
        // link adds the whole list. Only the list's own address names the list.
        let namesPlaylist = playlistId !== null;
        let data: Record<string, unknown>;
        try {
          data = await lookUp(namesPlaylist ? 'playlist' : 'video');
        } catch (error) {
          // YouTube names no private or generated list. The video beside it
          // has a title.
          if (!namesPlaylist || !videoId || isYouTubeUnreachable(error)) throw error;
          if (!isCurrentPreview()) return;
          namesPlaylist = false;
          data = await lookUp('video');
        }
        if (!isCurrentPreview()) return;

        renderPreviewCard(data);
        freshPreview.hidden = false;
        freshStatus.hidden = true;

        if (manifestPrefetch) {
          const manifestResult = await waitForPreviewManifestBudget(
            manifestPrefetch,
            previewStartedAt,
            abort.signal,
          );
          if (!isCurrentPreview() || manifestResult === 'aborted') return;
          if (manifestResult instanceof YouTubePlaylistRefusedError) {
            if (!videoId) {
              showLinkRefusal(manifestResult);
              return;
            }
            if (namesPlaylist) {
              const videoData = await lookUp('video');
              if (!isCurrentPreview()) return;
              renderPreviewCard(videoData);
            }
            _previewRefusedPlaylistId = playlistId;
            setStatus('youtube.playlist_refused_video_added');
          } else if (manifestResult instanceof Error) {
            showLookupFailure(manifestResult);
            return;
          } else if (manifestResult === 'timeout') {
            log.info(
              `[YouTube Preview] Playlist manifest prefetch exceeded ${YOUTUBE_PLAYLIST_PREVIEW_BUDGET_MS}ms; enabling submit-time manifest acquisition.`,
            );
          }
        }

        setYouTubePrimaryButton('add');
        announcePreviewReady();
        bus.emit('youtube:link-preview-ready');
      } catch (e) {
        if (!isCurrentPreview()) return;
        log.error('[YouTube Preview] Error:', e);
        freshPreview.hidden = true;
        // YouTube Music's own playlists have no title here, yet the list can
        // be read. The list decides what the link can still do.
        if (playlistId)
          manifestPrefetch ??= prefetchPreviewPlaylistManifest(playlistId, abort.signal);
        const manifestResult = manifestPrefetch
          ? await waitForPreviewManifestBudget(manifestPrefetch, previewStartedAt, abort.signal)
          : null;
        if (!isCurrentPreview() || manifestResult === 'aborted') return;
        if (manifestResult === 'ready') {
          // An earlier link's title must not name this list.
          const title = document.getElementById('youtube-preview-title');
          if (title) title.textContent = '';
          setStatus('youtube.playlist_name_unknown');
          setYouTubePrimaryButton('add');
          return;
        }
        const videoRefused = !videoId || e instanceof YouTubePreviewRefusedError;
        const playlistRefused =
          !playlistId || manifestResult instanceof YouTubePlaylistRefusedError;
        if (videoRefused && playlistRefused) showLinkRefusal(manifestResult);
        else showLookupFailure(manifestResult instanceof Error ? manifestResult : e);
        abort.abort();
      } finally {
        if (_previewAbort === abort) {
          if (manifestPrefetch && !abort.signal.aborted) {
            manifestPrefetch
              .finally(() => {
                if (_previewAbort === abort) _previewAbort = null;
              })
              .catch((error) => {
                log.warn('[YouTube Preview] Detached playlist manifest prefetch failed', error);
              });
          } else {
            _previewAbort = null;
          }
        }
      }
    },
    OEMBED_PREVIEW_DEBOUNCE_MS,
  );
}

// ─── Background Playlist Sub-Title Fetcher ─────────────────────────

interface SubTitleCrawl {
  readonly abort: AbortController;
  readonly cacheKey: string;
  /** True until the server has answered for a list that was opened. */
  askServer: boolean;
  readonly goOn: () => void;
}

/** One list is crawled at a time, which is what keeps the requests slow. */
let _subTitleCrawl: SubTitleCrawl | null = null;

/** The lists a newer crawl interrupted. They go on, the latest first, when the
 *  running crawl ends. */
const _waitingSubTitleCrawls = new Map<string, SubTitleCrawl>();

function resumeWaitingSubTitleCrawls(): void {
  // A list that has nothing left to fetch starts no crawl, so take the next.
  while (!_subTitleCrawl && _waitingSubTitleCrawls.size > 0) {
    const [cacheKey, crawl] = [..._waitingSubTitleCrawls].pop()!;
    _waitingSubTitleCrawls.delete(cacheKey);
    crawl.goOn();
  }
}

/** A guest's title crawl starts only once host titles have stopped arriving
 *  for this long, then fetches just the titles still missing. Past its first
 *  items the host flushes them in batches of OEMBED_INITIAL_BATCH_SIZE, one
 *  per ~10 × (throttle + fetch) ≈ 9-13s, so a shorter window could mistake a
 *  gap between batches for a finished host. */
const OEMBED_GUEST_QUIET_MS = 15_000;

/** Re-check interval while a hidden page's title crawl is paused. */
const OEMBED_HIDDEN_RECHECK_MS = 1_000;

/** Cancel every background title fetch. Called when the room is left. */
export function cancelSubTitleFetch(): void {
  _waitingSubTitleCrawls.clear();
  _subTitleCrawl?.abort.abort();
  _subTitleCrawl = null;
}

/**
 * A PRO room keeps the IDs of a list without its titles. The server has them
 * all in one answer, so an opened list need not ask for them one by one.
 */
async function fillSubTitlesFromManifest(
  playlistId: string,
  cacheKey: string,
  ids: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  try {
    const manifest =
      getPrefetchedYouTubePlaylistManifest(playlistId) ??
      (await resolveYouTubePlaylistManifest(playlistId, signal));
    const entry = getState('youtube.subItemsMap')[cacheKey];
    if (signal.aborted || !entry) return;
    const titlesById = new Map(
      manifest.videoIds.map((id, index) => [id, manifest.titles?.[index] ?? '']),
    );
    const updates = ids.flatMap((id, index) => {
      const title = titlesById.get(id);
      return title && entry.ids[index] === id && !entry.titles[index] ? [{ index, title }] : [];
    });
    updateSubItemTitlesBulk(cacheKey, updates);
    noteServerAnsweredTitles(cacheKey, playlistId);
  } catch (error) {
    if (!signal.aborted) {
      // A list that is gone or private has no title to give, either.
      if (error instanceof YouTubePlaylistRefusedError) {
        noteServerAnsweredTitles(cacheKey, playlistId);
      }
      log.warn(`[YouTube Feed] No titles for ${playlistId} from the server:`, error);
    }
  }
}

/**
 * Background oEmbed fetcher for the YouTube playlist sub-item titles that did
 * not come with the list.
 *
 * The host crawls for the whole room and shares every title it finds, so a
 * guest waits until those stop arriving and then fetches only what is still
 * missing. A hidden page pauses its crawl until it is visible again, except
 * a host with connected guests: a host phone with its screen off is normal.
 */
export async function fetchPlaylistSubTitles(
  playlistId: string,
  ids: string[],
  options?: { queueItemId?: QueueItemId; askServer?: boolean },
): Promise<void> {
  if (!ids || ids.length === 0) return;

  const item = options?.queueItemId ? getQueueItemById(options.queueItemId) : null;
  const cacheKey = item ? getPlaylistSubItemsKey(item) : playlistId;
  if (!cacheKey || (item && item.playlistId !== playlistId)) return;

  const subMap = getState('youtube.subItemsMap') || {};
  let data = subMap[cacheKey];
  if (!data) return;

  const expectedIds = [...ids];
  const missingCount = (titles: readonly string[]): number =>
    expectedIds.reduce((count, _, index) => (titles[index] ? count : count + 1), 0);
  const previous = _subTitleCrawl;
  // Playing an opened list asks for it again. The server may still owe the
  // titles it was asked for when the list was opened.
  const sameList =
    previous?.cacheKey === cacheKey ? previous : _waitingSubTitleCrawls.get(cacheKey);
  _waitingSubTitleCrawls.delete(cacheKey);
  if (missingCount(data.titles) === 0) return;

  // The list asked for last goes first; the one it interrupts waits.
  if (previous) {
    previous.abort.abort();
    if (previous.cacheKey !== cacheKey) {
      _waitingSubTitleCrawls.set(previous.cacheKey, previous);
    }
  }
  const abort = new AbortController();
  const crawl: SubTitleCrawl = {
    abort,
    cacheKey,
    askServer: options?.askServer || sameList?.askServer || false,
    goOn: () => {
      fetchPlaylistSubTitles(playlistId, expectedIds, {
        ...options,
        askServer: crawl.askServer,
      }).catch((error) => {
        log.warn(`[YouTube Feed] Title fetch for ${playlistId} did not go on:`, error);
      });
    },
  };
  _subTitleCrawl = crawl;

  try {
    // Guest: the host is crawling this same list in the same order. Every
    // title update replaces the entry's titles array, so an unchanged array
    // across a whole quiet window means the host has stopped supplying them.
    while (getState('network.hostConn') && missingCount(data.titles) > 0) {
      const hostTitles = data.titles;
      await delay(OEMBED_GUEST_QUIET_MS);
      if (abort.signal.aborted) return;
      data = getState('youtube.subItemsMap')[cacheKey];
      if (!data) return;
      if (data.titles === hostTitles) break;
    }
    if (crawl.askServer && missingCount(data.titles) > OEMBED_INITIAL_BATCH_SIZE) {
      await fillSubTitlesFromManifest(playlistId, cacheKey, expectedIds, abort.signal);
      if (abort.signal.aborted) return;
      crawl.askServer = false;
      data = getState('youtube.subItemsMap')[cacheKey];
      if (!data) return;
    }
    const { titles } = data;
    const currentSubIndex = getState('youtube.currentSubIndex') ?? 0;

    // Collect all indices that need fetching (missing titles)
    const pendingIndices = expectedIds
      .map((_, index) => index)
      .filter((index) => !titles[index])
      // Priority sort: closest to current playback first
      .sort((a, b) => Math.abs(a - currentSubIndex) - Math.abs(b - currentSubIndex));

    if (pendingIndices.length === 0) return;

    log.debug(
      `[YouTube Feed] Background title fetch for ${playlistId}: ${pendingIndices.length} items pending`,
    );

    let processedCount = 0;
    let rateRefusals = 0;
    let batchBuffer: { index: number; title: string }[] = [];
    const lastPendingIdx = pendingIndices[pendingIndices.length - 1];
    const flushBatch = (): void => {
      if (abort.signal.aborted || _subTitleCrawl !== crawl) return;
      const currentEntry = getState('youtube.subItemsMap')?.[cacheKey];
      if (!currentEntry) return;
      // A manifest may be replaced while oEmbed is pending. Titles describe
      // the captured video, so an old index must never label its successor.
      // Additionally, guests must never overwrite a canonical host-provided title
      // that arrived while background oEmbed was in flight.
      const hostConn = getState('network.hostConn');
      const isGuest = Boolean(hostConn);
      const updates = batchBuffer.filter(
        (update) =>
          currentEntry.ids[update.index] === expectedIds[update.index] &&
          (!isGuest || !currentEntry.titles[update.index]?.trim()),
      );
      batchBuffer = [];
      if (updates.length === 0) return;
      updateSubItemTitlesBulk(cacheKey, updates);

      if (!hostConn && cacheKey === playlistId) {
        broadcast({ type: MSG.YOUTUBE_SUB_TITLE_UPDATE, playlistId, updates });
      }
    };

    for (const i of pendingIndices) {
      // Pause while hidden unless this host's guests rely on it. Peers leave
      // the list on disconnect, so any entry is a connected or joining guest.
      while (
        !abort.signal.aborted &&
        document.hidden &&
        (getState('network.hostConn') || !getState('network.connectedPeers').length)
      ) {
        await delay(OEMBED_HIDDEN_RECHECK_MS);
      }
      if (abort.signal.aborted) return;

      // Double-check map entry still exists
      const currentMap = getState('youtube.subItemsMap') || {};
      const currentData = currentMap[cacheKey];
      if (!currentData) break;

      // Skip if title arrived during the loop via another path (e.g. state broadcast)
      if (currentData.titles[i]) continue;

      try {
        const videoId = expectedIds[i];
        const response = await fetchWithTimeout(
          `https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + videoId)}&format=json`,
          OEMBED_FETCH_TIMEOUT_MS,
          abort.signal,
        );
        if (abort.signal.aborted) return;
        let title = '';
        if (response.ok) {
          rateRefusals = 0;
          const json = (await readBoundedJsonResponse(
            response,
            YOUTUBE_OEMBED_RESPONSE_MAX_BYTES,
          )) as Record<string, unknown>;
          title = normalizeExternalTitle(json?.title);
        } else {
          rateRefusals = response.status === 429 ? rateRefusals + 1 : 0;
          await cancelResponseBody(response);
        }

        if (abort.signal.aborted) return;
        if (OEMBED_REFUSAL_STATUSES.has(response.status)) noteTitleRefused(cacheKey, videoId);
        if (rateRefusals >= OEMBED_MAX_RATE_REFUSALS) {
          // The waiting lists would only be refused as well. Opening a list or
          // playing it asks again.
          log.warn(`[YouTube Feed] Too many title requests; stopped at ${playlistId}`);
          _waitingSubTitleCrawls.clear();
          break;
        }
        if (title) {
          batchBuffer.push({ index: i, title });
          log.debug(`[YouTube Feed] Buffered Title [${i}]: ${title}`);

          // Flush batch every OEMBED_INITIAL_BATCH_SIZE items (batch mode)
          // OR every item (initial phase) OR at the very end
          const isInitialPhase = processedCount < OEMBED_INITIAL_BATCH_SIZE;
          const isLast = i === lastPendingIdx;
          if (isInitialPhase || batchBuffer.length >= OEMBED_INITIAL_BATCH_SIZE || isLast) {
            flushBatch();
          }
        }
      } catch (e) {
        if (abort.signal.aborted) return;
        log.warn(`[YouTube Feed] Failed to fetch title for ${ids[i]}:`, e);
      }

      processedCount++;
      // Adaptive throttling:
      // - First OEMBED_INITIAL_BATCH_SIZE items (High Priority window): standard RETRY (~200ms)
      // - Background items (Low Priority): OEMBED_BACKGROUND_THROTTLE_MS to ease network/GC
      const waitTime =
        processedCount <= OEMBED_INITIAL_BATCH_SIZE ? DELAY.RETRY : OEMBED_BACKGROUND_THROTTLE_MS;

      if (!abort.signal.aborted) {
        await delay(waitTime);
      }
    }
    // A final unavailable/untitled video (or a title supplied by another
    // path) must not discard earlier successful results in a partial batch.
    flushBatch();
    // The server also names videos that YouTube refuses to name here. A short
    // list was not worth its request, until one of these is left in it.
    const { titles: found = [] } = getState('youtube.subItemsMap')[cacheKey] ?? {};
    if (
      crawl.askServer &&
      !hasServerAnsweredTitles(playlistId) &&
      expectedIds.some((id, index) => !found[index] && isTitleRefused(id))
    ) {
      await fillSubTitlesFromManifest(playlistId, cacheKey, expectedIds, abort.signal);
      if (!abort.signal.aborted) crawl.askServer = false;
    }
  } finally {
    if (_subTitleCrawl === crawl) {
      _subTitleCrawl = null;
      resumeWaitingSubTitleCrawls();
    }
  }
}
