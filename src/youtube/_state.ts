/**
 * MUSIXQUARE — YouTube Shared Module State
 *
 * Leaf-node module: holds module-level state and getters/setters
 * so that iframe.ts, handlers.ts, and player.ts can all share state
 * without circular dependencies.
 */
import { bus } from '../core/events.ts';
import { SessionScope } from '../core/session-scope.ts';
import { getState, setState } from '../core/state.ts';
import { getQueueItemById } from '../player/queue-model.ts';
import { MAX_PLAYLIST_SUB_ITEMS } from './constants.ts';
import { getPlaylistSubItemsKey } from './queue-manifest.ts';
import type { QueueItemId } from '../types/index.ts';

// ─── Module State ──────────────────────────────────────────────────

export interface YouTubePlayerInstance {
  cueVideoById?(videoId: string, startSeconds?: number): void;
  loadVideoById(videoId: string, startSeconds?: number): void;
  loadPlaylist(args: {
    list: string;
    listType: string;
    index?: number;
    startSeconds?: number;
  }): void;
  cuePlaylist(args: {
    list: string;
    listType: string;
    index?: number;
    startSeconds?: number;
  }): void;
  pauseVideo(): void;
  playVideo(): void;
  stopVideo(): void;
  destroy(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getPlaylistIndex(): number;
  /** `isLive` is not in YouTube's reference; the iframe reports it for a running broadcast. */
  getVideoData(): { video_id?: string; title?: string; author?: string; isLive?: boolean };
  /** Not in YouTube's reference either: what a live can play now (youtube/live-start.ts). */
  playerInfo?: {
    progressState?: {
      seekableStart?: number;
      seekableEnd?: number;
      duration?: number;
      allowSeeking?: boolean;
      /** What is loaded ends at `offset + loaded`. */
      offset?: number;
      loaded?: number;
    };
  };
  getPlaylist(): string[];
  setVolume(volume: number): void;
  mute?(): void;
  unMute?(): void;
  isMuted?(): boolean;
  getVolume?(): number;
  /** Null while it holds nothing at its place. */
  getVideoLoadedFraction?(): number | null;
  getOptions?(module?: string): string[];
  getOption?(module: string, option: string): unknown;
  setOption?(module: string, option: string, value: unknown): void;
}

/**
 * YouTube IFrame API global namespace (`window.YT`). Declared by the IFrame
 * script loaded in `iframe.ts`. We type only the surface we actually use —
 * the `Player` constructor and the `PlayerState` enum.
 */
export interface YTPlayerConfig {
  width?: string | number;
  height?: string | number;
  videoId?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: { target: YouTubePlayerInstance }) => void;
    onStateChange?: (event: { data: number; target: YouTubePlayerInstance }) => void;
    onError?: (event: { data: number; target: YouTubePlayerInstance }) => void;
    onAutoplayBlocked?: (event: { target: YouTubePlayerInstance }) => void;
    onApiChange?: (event: { target: YouTubePlayerInstance }) => void;
  };
}

export interface YTNamespace {
  Player: new (elementId: string | HTMLElement, config: YTPlayerConfig) => YouTubePlayerInstance;
  PlayerState: {
    readonly UNSTARTED: -1;
    readonly ENDED: 0;
    readonly PLAYING: 1;
    readonly PAUSED: 2;
    readonly BUFFERING: 3;
    readonly CUED: 5;
  };
}

let _youtubePlayer: YouTubePlayerInstance | null = null;
// `new YT.Player()` exposes a facade before the iframe has delivered its
// asynchronous onReady event. Keep readiness tied to the exact player identity
// so a superseded iframe's late callback cannot make its replacement look
// usable to zero-start.
let _ytPlayerEpoch = 0;
let _ytPlayerReadyEpoch = -1;
let _currentYouTubeSessionId = 0;
let _ytScriptLoading = false;
let _ytIOSWatchdog: number | null = null;
let _ytScope: SessionScope | null = null;
let _ytLoadInProgress = false;

/**
 * In-flight playlist-indexing session.
 *
 * Threat model: indexing is an async takeover of the iframe (cuePlaylist →
 * CUED → getPlaylist() poll chain) whose completion callback mutates the
 * queue and broadcasts playlist info to the room. Represented as pre-armed
 * bare globals (boolean + callback) it could survive mid-index teardown:
 * the stale callback then fired with the WRONG playlist's IDs, and the
 * stale flag flipped the next YouTube add into the auto-play takeover
 * branch. As a session OBJECT, identity answers "whose poll/callback is
 * this": every clear point drops the object, and stale poll closures
 * compare identity before touching anything.
 *
 * Invariant: indexing-session identity implies ytScope identity. The scope
 * is replaced only inside loadYouTubeVideo, which always clears (and
 * optionally re-arms) the session in the same call (clear-then-arm), and
 * nulled only by stopYouTubeMode, which always clears the session. A
 * session therefore never outlives the SessionScope it was armed under,
 * so 'yt-indexing-poll' timers registered through getYtScope() die with
 * the scope that owns the session.
 */
export interface YtIndexingSession {
  /** Playlist being indexed — consumed by onYouTubePlayerReady's re-cue. */
  playlistId: string | null;
  /** YouTube load session this indexing run was armed under (trace aid). */
  sessionId: number;
  /** Fires once with the stabilized getPlaylist() IDs. */
  onComplete: (ids: string[]) => void;
}

let _ytIndexingSession: YtIndexingSession | null = null;
let _localYouTubePaused = false;
let _ytPrimed = false;
let _ytPriming = false;
let _ytPrimeReady = false;
let _ytPrimeBouncePending = false;

/**
 * Autoplay intent flag — set by createYouTubePlayer.
 * When false, the PLAYING state handler will immediately pause the video.
 * This handles the case where loadPlaylist() is async and pauseVideo()
 * on an UNSTARTED player is a no-op.
 * Reset to true after the pause-back fires (so subsequent user plays work).
 */
let _ytAutoplayIntent = true;
/** Counts the requests to play, so that one made after a pause can be told from the paused one. */
let _ytPlayRequest = 0;
/** The playlist row last pressed on this device, until its video plays or asks for a tap. */
let _pressedRowQueueItemId: QueueItemId | null = null;

/**
 * Duration cache — locks after first valid read.
 * Reset only on explicit video change (load, stop, playlist index change).
 * Prevents YouTube API's getDuration() float jitter from flickering the UI.
 */
let _cachedYtDuration = 0;
let _cachedYtPlaylistIdx = -1;

// ─── Getters ───────────────────────────────────────────────────────

export function getYouTubePlayer(): YouTubePlayerInstance | null {
  return _youtubePlayer;
}

export function isYtPlayerReady(): boolean {
  return _youtubePlayer !== null && _ytPlayerReadyEpoch === _ytPlayerEpoch;
}

export function getCurrentSessionId(): number {
  return _currentYouTubeSessionId;
}

export function isYtScriptLoading(): boolean {
  return _ytScriptLoading;
}

export function getYtIOSWatchdog(): number | null {
  return _ytIOSWatchdog;
}

export function getYtScope(): SessionScope | null {
  return _ytScope;
}

export function isYtLoadInProgress(): boolean {
  return _ytLoadInProgress;
}

export function isLocalYouTubePaused(): boolean {
  return _localYouTubePaused;
}

export function getYtAutoplayIntent(): boolean {
  return _ytAutoplayIntent;
}

export function getYtPlayRequest(): number {
  return _ytPlayRequest;
}

/** Forgets the pressed row once it is the current track, and says whether it was. */
export function takePressedRow(currentQueueItemId: QueueItemId | null): boolean {
  if (!_pressedRowQueueItemId || _pressedRowQueueItemId !== currentQueueItemId) return false;
  _pressedRowQueueItemId = null;
  return true;
}

export function getCachedYtDuration(): number {
  return _cachedYtDuration;
}

export function getCachedYtPlaylistIdx(): number {
  return _cachedYtPlaylistIdx;
}

/** Shim over the session object — keeps the mode/gate readers mechanical. */
export function isYtIndexing(): boolean {
  return _ytIndexingSession !== null;
}

export function getYtIndexingSession(): YtIndexingSession | null {
  return _ytIndexingSession;
}

export function isYtPrimed(): boolean {
  return _ytPrimed;
}

export function isYtPriming(): boolean {
  return _ytPriming;
}

export function isYtPrimeReady(): boolean {
  return _ytPrimeReady;
}

export function isYtPrimeBouncePending(): boolean {
  return _ytPrimeBouncePending;
}

// ─── Setters ───────────────────────────────────────────────────────

export function setYouTubePlayer(player: YouTubePlayerInstance | null): void {
  if (_youtubePlayer === player) return;
  _youtubePlayer = player;
  _ytPlayerEpoch += 1;
  _ytPlayerReadyEpoch = -1;
}

/** Mark only the currently-owned iframe as ready. */
export function markYtPlayerReady(player: YouTubePlayerInstance): boolean {
  if (!_youtubePlayer || player !== _youtubePlayer) return false;
  _ytPlayerReadyEpoch = _ytPlayerEpoch;
  return true;
}

export function incrementSessionId(): number {
  _currentYouTubeSessionId++;
  return _currentYouTubeSessionId;
}

export function setYtScriptLoading(loading: boolean): void {
  _ytScriptLoading = loading;
}

export function setYtIOSWatchdog(value: number | null): void {
  _ytIOSWatchdog = value;
}

export function setYtScope(scope: SessionScope | null): void {
  _ytScope = scope;
}

export function replaceYtScope(): SessionScope {
  _ytScope = SessionScope.replace(_ytScope);
  return _ytScope;
}

export function setYtLoadInProgress(inProgress: boolean): void {
  if (_ytLoadInProgress === inProgress) return;
  _ytLoadInProgress = inProgress;
  bus.emit('youtube:load-progress-changed');
}

export function setLocalYouTubePaused(paused: boolean): void {
  _localYouTubePaused = paused;
}

export function setYtAutoplayIntent(autoplay: boolean): void {
  _ytAutoplayIntent = autoplay;
  if (autoplay) _ytPlayRequest += 1;
  // The iOS watchdog times one wanted start. A start that is no longer wanted
  // must not leave its elapsed time to the next one.
  if (!autoplay) _ytIOSWatchdog = null;
}

export function notePressedRow(queueItemId: QueueItemId): void {
  _pressedRowQueueItemId = queueItemId;
}

export function setCachedYtDuration(duration: number): void {
  _cachedYtDuration = duration;
}

export function setCachedYtPlaylistIdx(idx: number): void {
  _cachedYtPlaylistIdx = idx;
}

export function beginYtIndexingSession(session: YtIndexingSession): void {
  _ytIndexingSession = session;
}

export function clearYtIndexingSession(): void {
  _ytIndexingSession = null;
}

export function setYtPrimed(primed: boolean): void {
  _ytPrimed = primed;
}

export function setYtPriming(priming: boolean): void {
  _ytPriming = priming;
}

export function setYtPrimeReady(ready: boolean): void {
  _ytPrimeReady = ready;
}

export function setYtPrimeBouncePending(pending: boolean): void {
  _ytPrimeBouncePending = pending;
}

/**
 * Central function: update YouTube sub-index + refresh playlist UI.
 * All code paths that change the current sub-video within a YouTube playlist
 * MUST use this function instead of calling setState directly.
 */
export function setYouTubeSubIndex(index: number): void {
  const old = getState('youtube.currentSubIndex');
  if (old === index) return;
  setState('youtube.currentSubIndex', index);
}

/** Reset the _state.ts module-level slots. TEST-ONLY: the only callers
 *  are unit-test beforeEach hooks — the LIVE mode-exit teardown is
 *  stopYouTubeMode (player.ts). Note this covers _state.ts slots ONLY: the
 *  sync module (youtube/sync.ts) keeps its own module state (e.g.
 *  _localYouTubePaused, rendezvous/drift runtime) behind its own
 *  resetYouTubeSyncState, which stopYouTubeMode also runs. If a future
 *  in-page "full app reset" wires this function up, it MUST pair it with
 *  resetYouTubeSyncState (and stopYouTubeMode's managed-timer clears) or a
 *  locally-paused guest would re-enter YouTube mode still suppressing host
 *  sync. */
export function resetYouTubeModuleState(): void {
  _youtubePlayer = null;
  _ytPlayerEpoch += 1;
  _ytPlayerReadyEpoch = -1;
  _currentYouTubeSessionId = 0;
  _ytScriptLoading = false;
  _ytIOSWatchdog = null;
  _ytScope?.dispose();
  _ytScope = null;
  _ytLoadInProgress = false;
  _ytAutoplayIntent = true;
  _pressedRowQueueItemId = null;
  _ytPrimed = false;
  _ytPriming = false;
  _ytPrimeReady = false;
  _ytPrimeBouncePending = false;
  _cachedYtDuration = 0;
  _cachedYtPlaylistIdx = -1;
  _ytIndexingSession = null;
  _refusedTitleVideoIds.clear();
  _serverAnsweredPlaylistIds.clear();
}

// ─── SubItemsMap Centralized Updaters ─────────────────────────────

type SubItemsMap = Record<
  string,
  {
    ids: string[];
    titles: string[];
    loadError?: boolean;
    manifestComplete?: boolean;
  }
>;
const MAX_SUB_ITEMS_ENTRIES = 50;

function _getSubMap(): SubItemsMap {
  return getState('youtube.subItemsMap') || {};
}

function _touchSubMapEntry(
  subMap: SubItemsMap,
  playlistId: string,
  entry: SubItemsMap[string],
): SubItemsMap {
  const next = { ...subMap };
  delete next[playlistId];
  next[playlistId] = entry;
  return next;
}

function _getProtectedSubMapKeys(): Set<string> {
  const protectedKeys = new Set<string>();
  const currentItem = getQueueItemById(getState('playlist.currentQueueItemId'));
  const playlistId = currentItem ? getPlaylistSubItemsKey(currentItem) : null;
  if (playlistId) protectedKeys.add(playlistId);
  return protectedKeys;
}

/** Prune map to MAX entries, evicting least-recently touched non-current keys first. */
function _pruneSubMap(subMap: SubItemsMap): SubItemsMap {
  const keys = Object.keys(subMap);
  if (keys.length <= MAX_SUB_ITEMS_ENTRIES) return subMap;
  const pruned = { ...subMap };
  const protectedKeys = _getProtectedSubMapKeys();
  for (const key of keys) {
    if (Object.keys(pruned).length <= MAX_SUB_ITEMS_ENTRIES) break;
    if (protectedKeys.has(key)) continue;
    delete pruned[key];
  }
  return pruned;
}

/** Whether one more list fits without evicting another list and its titles. */
export function hasRoomForSubItems(): boolean {
  return Object.keys(_getSubMap()).length < MAX_SUB_ITEMS_ENTRIES;
}

/** The titles already known for a list, by the video they name. */
function _knownTitles(entry: SubItemsMap[string] | undefined): Map<string, string> {
  const titlesById = new Map<string, string>();
  entry?.ids.forEach((id, index) => {
    const title = entry.titles[index];
    if (title && !titlesById.has(id)) titlesById.set(id, title);
  });
  return titlesById;
}

/**
 * The videos YouTube refused to name (deleted, private, not embeddable) and the
 * lists whose titles the server was asked for, for the life of the page. Kept
 * beside the map because its entries are written anew with each room snapshot.
 */
const _refusedTitleVideoIds = new Set<string>();
const _serverAnsweredPlaylistIds = new Set<string>();

/** Lets the rows of a list draw a missing title anew. */
function _republishSubItems(key: string): void {
  const subMap = _getSubMap();
  const entry = subMap[key];
  if (entry) setState('youtube.subItemsMap', _touchSubMapEntry(subMap, key, { ...entry }));
}

export function noteTitleRefused(key: string, videoId: string): void {
  if (_refusedTitleVideoIds.has(videoId)) return;
  _refusedTitleVideoIds.add(videoId);
  _republishSubItems(key);
}

export function isTitleRefused(videoId: string): boolean {
  return _refusedTitleVideoIds.has(videoId);
}

export function noteServerAnsweredTitles(key: string, playlistId: string): void {
  if (_serverAnsweredPlaylistIds.has(playlistId)) return;
  _serverAnsweredPlaylistIds.add(playlistId);
  _republishSubItems(key);
}

/**
 * Whether the server has already given the titles it has for a list. A complete
 * list under the playlist's own ID came from it, and so did the list a host
 * hands to its guests.
 */
export function hasServerAnsweredTitles(playlistId: string): boolean {
  return (
    _serverAnsweredPlaylistIds.has(playlistId) ||
    _getSubMap()[playlistId]?.manifestComplete === true ||
    getState('network.hostConn') !== null
  );
}

/** Set playlist IDs for a YouTube playlist (preserves existing titles/manifest proof). */
export function updateSubItemIds(
  playlistId: string,
  ids: string[],
  options: {
    manifestComplete?: boolean;
    titleSourceKey?: string;
    titles?: readonly string[];
  } = {},
): void {
  const subMap = _getSubMap();
  const nextIds = [...ids];
  const existing = subMap[playlistId] ?? subMap[options.titleSourceKey ?? ''];
  const existingIds = existing?.ids || [];
  const titlesById = _knownTitles(existing);
  const preservesExistingProof =
    subMap[playlistId]?.manifestComplete === true &&
    existingIds.length === nextIds.length &&
    existingIds.every((id, index) => id === nextIds[index]);
  const manifestComplete = options.manifestComplete === true || preservesExistingProof;
  const nextEntry: SubItemsMap[string] = {
    ids: nextIds,
    titles: nextIds.map((id, index) => options.titles?.[index] || titlesById.get(id) || ''),
    loadError: subMap[playlistId]?.loadError,
  };
  if (manifestComplete) nextEntry.manifestComplete = true;
  setState('youtube.subItemsMap', _pruneSubMap(_touchSubMapEntry(subMap, playlistId, nextEntry)));
}

/** Update a single sub-item title by index (shallow copy — avoids deep triple spread). */
export function updateSubItemTitle(playlistId: string, subIdx: number, title: string): void {
  const subMap = _getSubMap();
  const entry = subMap[playlistId];
  if (!entry) return;
  // Cap the index so a hostile/buggy YOUTUBE_SUB_TITLE_UPDATE can't pad the
  // titles array to billions of empty slots (OOM). Sibling sinks (setEQ) guard
  // their own array index the same way; the validator also caps subIdx < 5000.
  if (subIdx >= MAX_PLAYLIST_SUB_ITEMS) return;
  // Only setState if title actually changed
  if (entry.titles[subIdx] === title) return;
  const newTitles = [...entry.titles];
  while (newTitles.length <= subIdx) newTitles.push('');
  newTitles[subIdx] = title;
  setState(
    'youtube.subItemsMap',
    _pruneSubMap(_touchSubMapEntry(subMap, playlistId, { ...entry, titles: newTitles })),
  );
}

/**
 * Set full sub-item data (IDs + titles) for a playlist. A message can end before
 * the last title, and this device then keeps the ones it has for the rest.
 */
export function setSubItemsData(playlistId: string, ids: string[], titles: string[]): void {
  const subMap = _getSubMap();
  const nextIds = ids || [];
  const existingIds = subMap[playlistId]?.ids || [];
  const titlesById = _knownTitles(subMap[playlistId]);
  const preservesExistingProof =
    subMap[playlistId]?.manifestComplete === true &&
    existingIds.length === nextIds.length &&
    existingIds.every((id, index) => id === nextIds[index]);
  setState(
    'youtube.subItemsMap',
    _pruneSubMap(
      _touchSubMapEntry(subMap, playlistId, {
        ids: nextIds,
        titles: nextIds.map((id, index) => titles?.[index] ?? titlesById.get(id) ?? ''),
        loadError: subMap[playlistId]?.loadError,
        ...(preservesExistingProof ? { manifestComplete: true } : {}),
      }),
    ),
  );
}

export function setSubItemsLoadError(playlistId: string, loadError: boolean): void {
  const subMap = _getSubMap();
  const entry = subMap[playlistId] || { ids: [], titles: [] };
  const nextEntry: SubItemsMap[string] = { ...entry };
  if (loadError) nextEntry.loadError = true;
  else delete nextEntry.loadError;

  setState('youtube.subItemsMap', _pruneSubMap(_touchSubMapEntry(subMap, playlistId, nextEntry)));
}

/** Update multiple sub-item titles at once (minimizes setState calls). */
export function updateSubItemTitlesBulk(
  playlistId: string,
  updates: { index: number; title: string }[],
): void {
  const subMap = _getSubMap();
  const entry = subMap[playlistId];
  if (!entry || updates.length === 0) return;

  const newTitles = [...entry.titles];
  let changed = false;

  for (const update of updates) {
    // Same OOM cap as updateSubItemTitle — skip out-of-range indices.
    if (update.index < 0 || update.index >= MAX_PLAYLIST_SUB_ITEMS) continue;
    while (newTitles.length <= update.index) newTitles.push('');
    if (newTitles[update.index] !== update.title) {
      newTitles[update.index] = update.title;
      changed = true;
    }
  }

  if (changed) {
    setState(
      'youtube.subItemsMap',
      _pruneSubMap(_touchSubMapEntry(subMap, playlistId, { ...entry, titles: newTitles })),
    );
  }
}
