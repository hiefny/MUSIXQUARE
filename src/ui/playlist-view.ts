/**
 * MUSIXQUARE — Playlist View (UI)
 * Resource owner: RO-27 (playlist rows and scroll position, through the interaction gate)
 *
 * Renders stable queue occurrences and delegates row actions by queueItemId.
 * Pointer/touch/keyboard reordering lives in playlist-reorder.ts.
 */

import { log } from '../core/log.ts';
import { isDesktopLayout } from '../core/layout-breakpoints.ts';
import { playUiTouchSoundForPress } from '../audio/ui-sounds.ts';
import { bus, createBusScope } from '../core/events.ts';
import { createLazyFeatureLoadError } from '../core/lazy-feature-failure.ts';
import { getState } from '../core/state.ts';
import type { PlaylistItem, QueueItemId } from '../types/index.ts';
import { isPlaybackStandingFile } from '../player/ownership.ts';
import { findQueueItemIndex, getQueueItemById } from '../player/queue-model.ts';
import { escapeHtml, hasOpenWindow } from './dom.ts';
import { beginOnDemandWait } from './on-demand-wait.ts';
import { t } from '../i18n/index.ts';
import { playQueueItem, seekSubItem } from '../player/queue-selection.ts';
import { setManagedTimer, clearManagedTimer } from '../core/timers.ts';
import {
  getYouTubePlayer,
  hasServerAnsweredTitles,
  isTitleRefused,
  notePressedRow,
  setSubItemsLoadError,
} from '../youtube/_state.ts';
import { getPlaylistSubItems, getPlaylistSubItemsKey } from '../youtube/queue-manifest.ts';
import type { PlaylistReorderController, PlaylistReorderStep } from './playlist-reorder.ts';
import type { PlaylistRemovalController } from './playlist-removal.ts';
import {
  createPlaylistFollowController,
  type PlaylistFollowController,
} from './playlist-follow.ts';
import {
  createPlaylistCurrentJumpController,
  type PlaylistCurrentJumpController,
  type PlaylistCurrentSelection,
} from './playlist-current-jump.ts';
import { findPlaylistEntry, playlistEntryRow } from './playlist-row.ts';
import { capturePlaylistScrollAnchor } from './playlist-scroll-anchor.ts';
import { getRoomContext, hasRoomCapability, isSameRoom } from '../rooms/authority.ts';
import { roomCapabilityFeedbackTip } from '../rooms/permission-feedback.ts';
import { orderWithRequestedMoves } from '../network/queue-mutation-authority.ts';
import { applyUserTextFontFallback } from './user-text-font.ts';
import { setControlHint, setControlUnavailable } from './control-hint.ts';
import {
  MATERIAL_ELASTIC_ARC_PERIOD_MS,
  MATERIAL_ELASTIC_SPINNER_PARTS,
  MATERIAL_ELASTIC_TURN_PERIOD_MS,
} from './material-elastic-spinner.ts';
import { renderPlaylistSlotName } from './playlist-slot-names.ts';
import { createRevealPanel, openInsertedRevealPanel, setRevealPanelOpen } from './reveal-panel.ts';
import { SELECTION_TOGGLE_PATHS } from './selection-mark.ts';
import { getTrackDisplayTitle } from '../player/track-display.ts';
import { ARRIVING_NEXT_TRACK_STATE, arrivingNextTrackId } from '../storage/arriving-next-track.ts';
import {
  acknowledgeCommittedProRoomUploads,
  cancelProRoomUpload,
  getProRoomUploadRows,
  subscribeProRoomUploadRows,
} from '../pro-room/active-upload-queue.ts';
import type { ProRoomUploadRow } from '../pro-room/upload-queue.ts';

let _playlistTitleMarqueeList: HTMLElement | null = null;

function schedulePlaylistTitleMarqueeMeasure(
  root: ParentNode,
  titles?: readonly HTMLElement[],
): void {
  void import('./playlist-title-marquee.ts').then(
    (module) => {
      if (_playlistTitleMarqueeList) {
        module.initPlaylistTitleMarquee(_playlistTitleMarqueeList);
        _playlistTitleMarqueeList = null;
      }
      module.schedulePlaylistTitleMarqueeMeasure(titles ?? root);
    },
    () => {},
  );
}

const SUB_ITEMS_LOAD_TIMEOUT_MS = 15000;
// A full YouTube playlist can contain 5,000 entries. Building every row in
// one task blocks touch/scroll input on mobile, so render one useful viewport
// immediately and yield between the remaining batches.
const SUB_ITEMS_INITIAL_RENDER_COUNT = 240;
const SUB_ITEMS_RENDER_BATCH_SIZE = 240;

let _pendingPlaylistUpdate = false;
/** The queued update builds the list again even where its rows still match. */
let _pendingPlaylistRebuild = false;
let _deferredPlaylistUpdate = false;
let _playlistRaf = 0;
let _subPlaylistRenderGeneration = 0;
const _subPlaylistRenderFrames = new Set<number>();
const _renderedSubPlaylistIds = new WeakMap<HTMLUListElement, readonly string[]>();
/** The track whose row shows the ring of a next track on its way. */
let _arrivingRowId: QueueItemId | null = null;
/** What each entry in the list was drawn from (syncRenderedPlaylist). */
const _renderedEntryKeys = new WeakMap<Element, string>();
let _pendingProgressiveFocus: {
  list: HTMLElement;
  snapshot: PlaylistFocusSnapshot;
  generation: number;
  controller: AbortController;
} | null = null;
let _domAbort: AbortController | null = null;
let _reorderController: PlaylistReorderController | null = null;
let _reorderLoad = 0;
let _reorderLoadFailed = false;
/** A press on a row's handle waits for the reorder controller. */
let _reorderAsked = false;
let _removalController: PlaylistRemovalController | null = null;
let _removalLoad = 0;
let _removalLoadFailed = false;
let _pendingRemovalToggle: QueueItemId | null = null;
let _playlistWindowsRequested = false;
/** The last press on a playlist window could not load its file. */
let _playlistWindowMissing = false;
/** Gives up the playlist window whose file is still on its way. */
let _cancelPlaylistWindow: (() => void) | null = null;
/** The same for the move window alone, which ends with its selection. */
let _cancelTransferWindow: (() => void) | null = null;
let _followController: PlaylistFollowController | null = null;
let _currentJumpController: PlaylistCurrentJumpController | null = null;
let _followList: HTMLElement | null = null;
let _followScrollContainer: HTMLElement | null = null;
let _unsubscribeProRoomUploadRows: (() => void) | null = null;
let _playButtonLoading = false;

// Expansion is view-local. It must not increment the authoritative playlist
// revision or clone a queue item while a drag owns that item's identity.
const _expansionOverrides = new Map<QueueItemId, boolean>();
// One render only: the track list a chevron is opening is built closed, then
// opened in the page so it slides open (toggleExpansion).
const _revealOpeningIds = new Set<QueueItemId>();
const _busScope = createBusScope();

function canEditQueueStructure(): boolean {
  return hasRoomCapability('queue.mutate');
}

// ─── Interaction gate (RO-27) ─────────────────────────────────────
//
// The rendered rows and the tab-body scroll have one gate. The lazy reorder
// and removal controllers keep their own gesture state; the view derives one
// state from them and every render, follow, handle and long-press decision
// reads it. Both can run at once: in edit mode a long press still lifts the
// held row while the selection stays.

interface PlaylistInteraction {
  readonly reorder: 'idle' | 'gesture' | 'settling';
  readonly selection: boolean;
  /** The selection has ended, but its bar and the room it takes are still going. */
  readonly selectionLeaving: boolean;
}

function playlistInteraction(): PlaylistInteraction {
  const reorder = _reorderController;
  return {
    reorder: !reorder?.isActive ? 'idle' : reorder.isSettling ? 'settling' : 'gesture',
    selection: !!_removalController?.isActive,
    selectionLeaving: !!_removalController?.isLeaving,
  };
}

function interactionPolicy(interaction: PlaylistInteraction = playlistInteraction()) {
  return {
    /** A reorder owns the rendered rows until its drop settle ends. */
    renderDeferred: interaction.reorder !== 'idle',
    // The leaving bar's room still moves the scroll range; follow resumes
    // once the removal has let go (its onSelectionEnd).
    followBlocked:
      interaction.reorder !== 'idle' || interaction.selection || interaction.selectionLeaving,
    /** In edit mode the number column picks rows instead of grabbing them. */
    handleUsable: !interaction.selection,
    /** Outside edit mode a long press starts it with the held row. */
    longPressStartsSelection: !interaction.selection && canRemoveRows(),
  };
}

/** End every queue edit in progress: a drag or drop settle, and the selection. */
function cancelQueueInteractions(): void {
  dropWaitingEdits();
  _reorderController?.cancel();
  _removalController?.cancel();
}

/** Forget a pick or a handle press that still waits for its controller. */
function dropWaitingEdits(): void {
  _pendingRemovalToggle = null;
  _reorderAsked = false;
}

/**
 * Delete tapped during a drop settle finishes the settle at once (owner
 * decision O4, 2026-10-23), so the deletion renders immediately instead of
 * sliding its rows out over a list that is still the drag's preview. A drag
 * still in its gesture is left alone; cancelling it would revert the drop.
 */
function finishDropSettleBeforeDelete(): void {
  if (playlistInteraction().reorder === 'settling') _reorderController?.cancel();
}

function resolveQueueIndex(queueItemId: QueueItemId): number {
  return findQueueItemIndex(queueItemId, getState('playlist.items'));
}

function isExpanded(item: PlaylistItem): boolean {
  return _expansionOverrides.get(item.queueItemId) ?? !!item.isExpanded;
}

function pruneExpansionOverrides(items: readonly PlaylistItem[]): void {
  const liveIds = new Set(items.map((item) => item.queueItemId));
  for (const id of _expansionOverrides.keys()) {
    if (!liveIds.has(id)) _expansionOverrides.delete(id);
  }
}

function isDesktopPlaylistLayout(): boolean {
  return isDesktopLayout();
}

function playlistIsVisible(): boolean {
  if (setupOverlayIsActive()) return false;
  const panel = document.getElementById('tab-playlist');
  if (!panel) return true;
  if (isDesktopPlaylistLayout()) return true;
  return panel.classList.contains('active');
}

function setupOverlayIsActive(): boolean {
  return document.getElementById('setup-overlay')?.classList.contains('active') === true;
}

function effectiveFollowSubIndex(
  playlist: readonly PlaylistItem[],
  queueItemId: QueueItemId | null,
  subIndex: number,
): number {
  if (!queueItemId || !Number.isSafeInteger(subIndex) || subIndex < 0) return -1;
  const current = playlist.find((item) => item.queueItemId === queueItemId);
  return current?.type === 'youtube' && !!current.playlistId && isExpanded(current) ? subIndex : -1;
}

function currentFollowSelection(
  playlist: readonly PlaylistItem[] = getState('playlist.items'),
): PlaylistCurrentSelection {
  const queueItemId = getState('playlist.currentQueueItemId');
  return {
    queueItemId,
    subIndex: effectiveFollowSubIndex(
      playlist,
      queueItemId,
      getState('youtube.currentSubIndex') ?? -1,
    ),
  };
}

function ensureFollowController(
  list: HTMLElement,
  scrollContainer: HTMLElement,
): PlaylistFollowController {
  if (_followController && _followList === list && _followScrollContainer === scrollContainer) {
    return _followController;
  }

  _followController?.destroy();
  _currentJumpController?.destroy();
  _followList = list;
  _followScrollContainer = scrollContainer;
  const isInteractionBlocked = () => interactionPolicy().followBlocked;
  _followController = createPlaylistFollowController({
    list,
    scrollContainer,
    isVisible: playlistIsVisible,
    isBlocked: isInteractionBlocked,
  });

  const panel = document.getElementById('tab-playlist');
  _currentJumpController = panel
    ? createPlaylistCurrentJumpController({
        panel,
        list,
        scrollContainer,
        getSelection: currentFollowSelection,
        isVisible: () => playlistIsVisible() && getState('playback.mode') !== 'system-audio',
        isBlocked: () => isInteractionBlocked() || !!_followController?.isFollowing,
        onActivate: (selection) => {
          _followController?.forceSelection(selection.queueItemId, selection.subIndex);
          _followController?.afterRender();
        },
      })
    : null;
  return _followController;
}

function renderedPlaylistEntry(queueItemId: QueueItemId): HTMLElement | null {
  const list = document.getElementById('playlist-ui');
  return list && findPlaylistEntry(list, queueItemId);
}

/**
 * A track list opens and closes with the settings Advanced motion (owner
 * request, 2026-12-03). A list in the page, open or still folding, turns in
 * place, so a second press reverses it from where it is; it stays folded and
 * inert until the next full render drops it. A list that is not there is
 * built closed and then opened, as is one whose tracks changed as it was asked
 * for. While a reorder owns the rows the change waits for the render after it,
 * as before.
 */
function showExpansionChange(queueItemId: QueueItemId, expanding: boolean): void {
  if (interactionPolicy().renderDeferred) {
    updatePlaylistUI();
    return;
  }
  // Tracks that landed as the list was asked for queued a full render, which
  // would rebuild the list open a frame later. Render them now instead.
  const renderQueued = expanding && cancelQueuedPlaylistRender();
  const entry = renderedPlaylistEntry(queueItemId);
  const reveal = entry?.querySelector<HTMLElement>(':scope > .sub-playlist-reveal');
  if (entry && reveal && !renderQueued) {
    setRevealPanelOpen(reveal, expanding);
    const toggle = entry.querySelector<HTMLElement>('.expand-toggle');
    toggle?.classList.toggle('active', expanding);
    toggle?.setAttribute('aria-expanded', String(expanding));
    // What a render would do for the follow and the current-track locator.
    const selection = currentFollowSelection();
    _followController?.updateSelection(selection.queueItemId, selection.subIndex);
    _followController?.afterRender();
    _currentJumpController?.refresh();
    return;
  }
  if (!expanding) {
    updatePlaylistUI();
    return;
  }
  _revealOpeningIds.add(queueItemId);
  try {
    updatePlaylistUI();
  } finally {
    _revealOpeningIds.delete(queueItemId);
  }
  const opened = renderedPlaylistEntry(queueItemId);
  const openedReveal = opened?.querySelector<HTMLElement>(':scope > .sub-playlist-reveal');
  if (openedReveal) openInsertedRevealPanel(openedReveal);
  // After that read, so the chevron turns as well.
  opened?.querySelector('.expand-toggle')?.classList.add('active');
}

function toggleExpansion(queueItemId: QueueItemId): void {
  const idx = resolveQueueIndex(queueItemId);
  const item = idx >= 0 ? getState('playlist.items')[idx] : undefined;
  if (!item) return;

  const expanding = !isExpanded(item);
  _expansionOverrides.set(queueItemId, expanding);
  const playlistId = item.playlistId;
  // Ask for the tracks before the list opens: a cached list can arrive at
  // once, and the opening render then shows it.
  if (expanding && playlistId) requestSubItems(item, playlistId);
  showExpansionChange(queueItemId, expanding);
  if (!expanding && playlistId) clearManagedTimer(subItemsTimeoutKey(queueItemId));
}

function subItemsTimeoutKey(queueItemId: QueueItemId): string {
  return `sub-items-timeout-${queueItemId}`;
}

/** Asks for the tracks of a playlist whose list is open or about to open. */
function requestSubItems(item: PlaylistItem, playlistId: string): void {
  const { queueItemId } = item;
  const key = getPlaylistSubItemsKey(item)!;
  if (getPlaylistSubItems(item)?.loadError) setSubItemsLoadError(key, false);
  setManagedTimer(
    subItemsTimeoutKey(queueItemId),
    () => {
      const currentItem = getQueueItemById(queueItemId);
      if (!currentItem) return;
      const entry = getPlaylistSubItems(currentItem);
      if (!entry?.ids?.length && !entry?.loadError) setSubItemsLoadError(key, true);
    },
    SUB_ITEMS_LOAD_TIMEOUT_MS,
  );
  bus.emit('youtube:populate-sub-items', playlistId, queueItemId, true);
}

/** The failure row of an open list was pressed. */
function retrySubItems(row: HTMLElement): void {
  const item = getQueueItemById(queueItemIdFromElement(row));
  if (!item?.playlistId || !getPlaylistSubItems(item)?.loadError) return;
  requestSubItems(item, item.playlistId);
}

type PlaylistPlaybackIndicatorState = 'loading' | 'playing' | 'paused' | null;

function currentPlaybackIndicatorState(
  youtubePlayingOverride?: boolean,
): PlaylistPlaybackIndicatorState {
  if (_playButtonLoading) return 'loading';

  const mode = getState('playback.mode');
  if (!mode || mode === 'system-audio') return null;

  if (mode === 'youtube') {
    if (youtubePlayingOverride !== undefined) {
      return youtubePlayingOverride ? 'playing' : 'paused';
    }
    const youtubeState = getYouTubePlayer()?.getPlayerState?.();
    if (youtubeState === 1) return 'playing';
    if (youtubeState === 2 || youtubeState === 5) return 'paused';
  }

  const activity = getState('playback.activity');
  if (activity === 'playing') return 'playing';
  if (activity === 'paused' || isPlaybackStandingFile()) return 'paused';
  return null;
}

// Beside the current row's title the pause bars are drawn wider than the
// player's (owner decision 2026-10-31); css/style.css sizes their box. The
// playing sub-row of an expanded YouTube playlist keeps the player's bars.
const CURRENT_ROW_PAUSE_PATH = 'M5.5 19h4.5V5H5.5v14zm8.5-14v14h4.5V5H14z';
const SUB_ROW_PAUSE_PATH = 'M6 19h4V5H6v14zm8-14v14h4V5h-4z';

function renderPlaybackIndicatorIcons(pausePath: string): string {
  return `
    <svg class="track-playback-state-icon track-playing-indicator" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5v14l11-7z" transform="translate(-1.5 0)"/>
    </svg>
    <svg class="track-playback-state-icon track-paused-indicator" viewBox="0 0 24 24" aria-hidden="true">
      <path d="${pausePath}"/>
    </svg>
    <span class="track-playback-state-icon track-playback-loading-indicator material-elastic-spinner playlist-row-spinner" aria-hidden="true">${MATERIAL_ELASTIC_SPINNER_PARTS}</span>`;
}

function syncPlaylistPlaybackIndicator(
  list: HTMLElement | null = document.getElementById('playlist-ui'),
  youtubePlayingOverride?: boolean,
): void {
  if (!list) return;
  const state = currentPlaybackIndicatorState(youtubePlayingOverride);
  for (const leading of list.querySelectorAll<HTMLElement>('.playlist-current-leading')) {
    leading.classList.toggle('is-current-loading', state === 'loading');
    leading.classList.toggle('is-current-playing', state === 'playing');
    leading.classList.toggle('is-current-paused', state === 'paused');
  }
}

function renderLeadingSlot(item: PlaylistItem, idx: number, canReorder: boolean): string {
  if (!canReorder) {
    return `<div class="track-leading track-leading-static" aria-hidden="true"><span class="track-idx">${idx + 1}</span></div>`;
  }

  const label = t('playlist.reorder_handle', {
    title: getTrackDisplayTitle(item),
    position: idx + 1,
  });
  return `
    <button type="button" class="track-leading playlist-reorder-handle"
      data-queue-item-id="${escapeHtml(item.queueItemId)}"
      aria-label="${escapeHtml(label)}"
      aria-keyshortcuts="Space Enter ArrowUp ArrowDown Home End Escape">
      <span class="track-idx" aria-hidden="true">${idx + 1}</span>
      <svg class="playlist-reorder-grip" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 8h14M5 12h14M5 16h14"/>
      </svg>
    </button>`;
}

function renderTrackIcon(item: PlaylistItem): string {
  if (item.type === 'youtube') {
    // Shift the list glyph 1px right within its cell to balance the short
    // bottom line. Individual videos use the unmodified YouTube marks.
    return item.playlistId
      ? '<svg class="type-icon" viewBox="3 4 16 16" aria-hidden="true"><path d="M4 10h12v2H4zm0-4h12v2H4zm0 8h8v2H4zm10 0v6l5-3z"/></svg>'
      : '<img class="youtube-track-icon playlist-video-on-light" src="/icons/youtube/grey-12.svg" height="12" alt="YouTube" draggable="false">' +
          '<img class="youtube-track-icon playlist-video-on-dark" src="/icons/youtube/white-12.svg" height="12" alt="YouTube" draggable="false">';
  }
  return renderFileTrackIcon();
}

// The current row keeps its number; its play/pause/loading state stands in
// for the source icon beside the title.
function renderTrackIconSlot(item: PlaylistItem, isCurrent: boolean): string {
  if (!isCurrent) return `<span class="track-type-slot">${renderTrackIcon(item)}</span>`;
  return `<span class="track-type-slot playlist-current-leading">${renderTrackIcon(item)}${renderPlaybackIndicatorIcons(CURRENT_ROW_PAUSE_PATH)}</span>`;
}

function renderFileTrackIcon(): string {
  return '<svg class="type-icon" viewBox="2 2 20 20" aria-hidden="true"><path d="M12 3v9.28c-.47-.17-.97-.28-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.16-1.75 4.45-4H15V6h4V3h-7Z"/></svg>';
}

function cancelSubPlaylistProgressiveRenders(): void {
  clearProgressiveFocusRestore();
  _subPlaylistRenderGeneration += 1;
  for (const frame of _subPlaylistRenderFrames) cancelAnimationFrame(frame);
  _subPlaylistRenderFrames.clear();
}

const PLAY_CONTROLS = '.track-name[data-action="play"], .sub-track-item[data-sub-index]';

/**
 * Why a press on a track cannot play it. While tracks are being picked, a press
 * picks the row instead, which the permission to play does not touch.
 */
function playUnavailableReason(): string | null {
  return playlistInteraction().selection || hasRoomCapability('playback.control')
    ? null
    : roomCapabilityFeedbackTip('playback.control');
}

/** The tracks stay clickable, because a press explains the refusal. */
function markPlayControls(rows: ParentNode, reason: string | null): void {
  for (const control of rows.querySelectorAll(PLAY_CONTROLS)) {
    setControlUnavailable(control, reason);
  }
}

function syncPlayAvailability(): void {
  const list = document.getElementById('playlist-ui');
  if (!list) return;
  const reason = playUnavailableReason();
  list.classList.toggle('is-play-unavailable', reason !== null);
  markPlayControls(list, reason);
}

/** A video that nobody can name is called by its place in the list. */
function subTrackTitle(
  playlistId: string,
  subData: NonNullable<ReturnType<typeof getPlaylistSubItems>>,
  subIndex: number,
): string {
  const title = subData.titles?.[subIndex];
  if (title) return title;
  const isNameless =
    isTitleRefused(subData.ids[subIndex] ?? '') && hasServerAnsweredTitles(playlistId);
  return isNameless
    ? t('playlist.video_number', { idx: subIndex + 1 })
    : t('playlist.video_fallback');
}

function createSubTrackItem(
  item: PlaylistItem,
  videoId: string,
  subIndex: number,
  title: string,
  isActiveSub: boolean,
): HTMLLIElement {
  // The row is a button inside the list item: as the item itself it would take
  // the video out of the list for a screen reader.
  const entry = document.createElement('li');
  const subItem = document.createElement('div');
  subItem.className = 'sub-track-item';
  subItem.dataset.queueItemId = item.queueItemId;
  subItem.dataset.subIndex = String(subIndex);
  subItem.dataset.videoId = videoId;
  subItem.setAttribute('role', 'button');
  // One video of an open playlist takes Tab (syncSubPlaylistTabStop).
  subItem.tabIndex = -1;
  subItem.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown Home End');

  const subIdx = document.createElement('span');
  subIdx.className = 'sub-idx';
  const subName = document.createElement('span');
  subName.className = 'sub-name';
  subName.dir = 'auto';
  const marqueeContent = document.createElement('span');
  marqueeContent.className = 'playlist-title-marquee-content';
  marqueeContent.textContent = title;
  subName.appendChild(marqueeContent);
  applyUserTextFontFallback(subName, title);
  subItem.replaceChildren(subIdx, subName);
  setSubTrackActive(subItem, isActiveSub);
  entry.appendChild(subItem);
  return entry;
}

function setSubTrackActive(subItem: HTMLElement, isActiveSub: boolean): void {
  subItem.classList.toggle('active', isActiveSub);
  if (isActiveSub) subItem.setAttribute('aria-current', 'true');
  else subItem.removeAttribute('aria-current');
  const subIdx = subItem.querySelector<HTMLElement>('.sub-idx');
  if (!subIdx) return;
  subIdx.className = `sub-idx ${isActiveSub ? 'playlist-current-leading' : ''}`;
  subIdx.innerHTML = `<span class="sub-idx-number">${Number(subItem.dataset.subIndex) + 1}</span>${
    isActiveSub ? renderPlaybackIndicatorIcons(SUB_ROW_PAUSE_PATH) : ''
  }`;
}

/**
 * Tab stops once in an open playlist, however many videos it has: at the video
 * in use, the playing one, or the first. The arrow keys move between them.
 */
function syncSubPlaylistTabStop(subUl: HTMLElement): void {
  const focused = document.activeElement?.closest<HTMLElement>('.sub-track-item[data-sub-index]');
  const stop =
    (focused && subUl.contains(focused) ? focused : null) ??
    subUl.querySelector<HTMLElement>('.sub-track-item.active[data-sub-index]') ??
    subUl.querySelector<HTMLElement>('.sub-track-item[data-sub-index]');
  subUl.querySelectorAll<HTMLElement>('.sub-track-item[tabindex="0"]').forEach((row) => {
    if (row !== stop) row.tabIndex = -1;
  });
  if (stop) stop.tabIndex = 0;
}

function subTrackForKey(subItem: HTMLElement, key: string): HTMLElement | null {
  const rows = Array.from(
    subItem
      .closest('.sub-playlist')
      ?.querySelectorAll<HTMLElement>('.sub-track-item[data-sub-index]') ?? [],
  );
  if (key === 'Home') return rows[0] ?? null;
  if (key === 'End') return rows[rows.length - 1] ?? null;
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;
  return rows[rows.indexOf(subItem) + (key === 'ArrowUp' ? -1 : 1)] ?? null;
}

function scheduleSubPlaylistBatch(
  subUl: HTMLUListElement,
  item: PlaylistItem,
  playlistId: string,
  ids: readonly string[],
  startIndex: number,
  generation: number,
): void {
  let frame = 0;
  frame = requestAnimationFrame(() => {
    _subPlaylistRenderFrames.delete(frame);
    const latest = getPlaylistSubItems(getQueueItemById(item.queueItemId));
    if (generation !== _subPlaylistRenderGeneration || !subUl.isConnected || latest?.ids !== ids) {
      return;
    }

    // The video in use may have moved on since the first rows were built.
    const isCurrent = getState('playlist.currentQueueItemId') === item.queueItemId;
    const currentYouTubeSubIndex = getState('youtube.currentSubIndex') ?? -1;
    const endIndex = Math.min(ids.length, startIndex + SUB_ITEMS_RENDER_BATCH_SIZE);
    const fragment = document.createDocumentFragment();
    for (let subIndex = startIndex; subIndex < endIndex; subIndex += 1) {
      const title = subTrackTitle(playlistId, latest, subIndex);
      fragment.appendChild(
        createSubTrackItem(
          item,
          ids[subIndex] || '',
          subIndex,
          title,
          isCurrent && subIndex === currentYouTubeSubIndex,
        ),
      );
    }
    markPlayControls(fragment, playUnavailableReason());
    const batchTitles = Array.from(fragment.querySelectorAll<HTMLElement>('.sub-name'));
    subUl.appendChild(fragment);
    syncSubPlaylistTabStop(subUl);
    schedulePlaylistTitleMarqueeMeasure(subUl, batchTitles);
    _followController?.afterRender();

    if (endIndex < ids.length) {
      scheduleSubPlaylistBatch(subUl, item, playlistId, ids, endIndex, generation);
    } else {
      subUl.removeAttribute('aria-busy');
    }
    restoreProgressiveFocus();
  });
  _subPlaylistRenderFrames.add(frame);
}

function syncDeferredLoadHint(subUl: HTMLUListElement, show: boolean): void {
  const existing = subUl.querySelector('.sub-track-item.loading');
  if (!show) {
    existing?.remove();
    return;
  }
  if (existing) {
    // A list carried over to the next render may date from another language.
    const name = existing.querySelector('.sub-name');
    if (name) name.textContent = t('playlist.deferred_load_hint');
    return;
  }

  const hintItem = document.createElement('li');
  hintItem.className = 'sub-track-item loading';
  const hint = document.createElement('span');
  hint.className = 'sub-name';
  hint.textContent = t('playlist.deferred_load_hint');
  hintItem.appendChild(hint);
  subUl.appendChild(hintItem);
}

/**
 * Carries an open track list over to the render that replaces its entry, when
 * the videos it shows are still the playlist's first ones. Building thousands
 * of rows again takes several frames, and until they are back the list is too
 * short for the place a person was looking at. Batches still to come go on
 * from the last row.
 */
function continueSubPlaylist(
  entry: HTMLLIElement,
  item: PlaylistItem,
  isCurrent: boolean,
  currentYouTubeSubIndex: number,
  previous: HTMLUListElement | undefined,
): boolean {
  const subData = getPlaylistSubItems(item);
  if (
    !previous ||
    !item.playlistId ||
    !subData?.ids.length ||
    previous.dataset.playlistId !== item.playlistId ||
    _revealOpeningIds.has(item.queueItemId)
  ) {
    return false;
  }
  const { playlistId } = item;
  const { ids } = subData;
  const rows = previous.querySelectorAll<HTMLElement>('.sub-track-item[data-sub-index]');
  if (
    rows.length === 0 ||
    rows.length > ids.length ||
    !Array.from(rows).every((row, index) => row.dataset.videoId === ids[index])
  ) {
    return false;
  }

  _renderedSubPlaylistIds.set(previous, ids);
  previous.dataset.itemCount = String(ids.length);
  rows.forEach((row, subIndex) => {
    const isActiveSub = isCurrent && subIndex === currentYouTubeSubIndex;
    if (row.classList.contains('active') === isActiveSub) return;
    const title = subTrackTitle(playlistId, subData, subIndex);
    row.parentElement?.replaceWith(
      createSubTrackItem(item, ids[subIndex] || '', subIndex, title, isActiveSub),
    );
  });
  syncSubPlaylistTabStop(previous);
  syncSubTrackTitles(previous, playlistId, subData);
  syncDeferredLoadHint(previous, ids.length === 1 && !subData.manifestComplete);
  previous.toggleAttribute('aria-busy', false);
  if (rows.length < ids.length) {
    previous.setAttribute('aria-busy', 'true');
    scheduleSubPlaylistBatch(
      previous,
      item,
      item.playlistId,
      ids,
      rows.length,
      _subPlaylistRenderGeneration,
    );
  }
  entry.appendChild(createRevealPanel(previous, true, 'sub-playlist-reveal'));
  return true;
}

function appendSubPlaylist(
  entry: HTMLLIElement,
  item: PlaylistItem,
  isCurrent: boolean,
  currentYouTubeSubIndex: number,
  previous?: HTMLUListElement,
): void {
  const playlistId = item.playlistId;
  if (!playlistId || !isExpanded(item)) return;
  if (continueSubPlaylist(entry, item, isCurrent, currentYouTubeSubIndex, previous)) return;

  const subUl = document.createElement('ul');
  subUl.className = 'sub-playlist';
  // Safari drops the list role of a list without markers.
  subUl.setAttribute('role', 'list');
  subUl.dataset.playlistId = playlistId;
  subUl.dataset.queueItemId = item.queueItemId;
  const subData = getPlaylistSubItems(item);

  // A timeout records loadError on an empty ID list. Real tracks take
  // precedence if they arrive after that timeout.
  if (subData?.ids.length) {
    const ids = subData.ids;
    subUl.dataset.renderState = 'items';
    subUl.dataset.itemCount = String(ids.length);
    _renderedSubPlaylistIds.set(subUl, ids);
    const initialEnd = Math.min(ids.length, SUB_ITEMS_INITIAL_RENDER_COUNT);
    const fragment = document.createDocumentFragment();
    for (let subIndex = 0; subIndex < initialEnd; subIndex += 1) {
      const title = subTrackTitle(playlistId, subData, subIndex);
      fragment.appendChild(
        createSubTrackItem(
          item,
          ids[subIndex] || '',
          subIndex,
          title,
          isCurrent && subIndex === currentYouTubeSubIndex,
        ),
      );
    }
    subUl.appendChild(fragment);
    syncSubPlaylistTabStop(subUl);

    if (ids.length === 1) {
      syncDeferredLoadHint(subUl, !subData.manifestComplete);
    } else if (initialEnd < ids.length) {
      subUl.setAttribute('aria-busy', 'true');
      scheduleSubPlaylistBatch(
        subUl,
        item,
        playlistId,
        ids,
        initialEnd,
        _subPlaylistRenderGeneration,
      );
    }
  } else if (subData?.loadError) {
    subUl.dataset.renderState = 'error';
    const error = document.createElement('li');
    const retry = document.createElement('div');
    retry.className = 'sub-track-item error';
    retry.dataset.action = 'retry-sub-items';
    retry.dataset.queueItemId = item.queueItemId;
    retry.setAttribute('role', 'button');
    retry.tabIndex = 0;
    retry.textContent = t('playlist.sub_load_failed');
    error.appendChild(retry);
    subUl.appendChild(error);
  } else {
    subUl.dataset.renderState = 'loading';
    const loading = document.createElement('li');
    loading.className = 'sub-track-item loading';
    loading.textContent = t('playlist.loading_info');
    subUl.appendChild(loading);
  }
  // Open in its end state, so a render never replays the motion, unless a
  // chevron is opening it now (showExpansionChange).
  entry.appendChild(
    createRevealPanel(subUl, !_revealOpeningIds.has(item.queueItemId), 'sub-playlist-reveal'),
  );
}

/** Writes the latest titles onto mounted rows; null when the rows are not these videos. */
function syncSubTrackTitles(
  subUl: HTMLUListElement,
  playlistId: string,
  latest: NonNullable<ReturnType<typeof getPlaylistSubItems>>,
): HTMLElement[] | null {
  const changedTitles: HTMLElement[] = [];
  for (const row of subUl.querySelectorAll<HTMLElement>(
    '.sub-track-item[data-sub-index][data-video-id]',
  )) {
    const subIndex = Number(row.dataset.subIndex);
    if (
      !Number.isSafeInteger(subIndex) ||
      subIndex < 0 ||
      row.dataset.videoId !== latest.ids[subIndex]
    ) {
      return null;
    }
    const title = subTrackTitle(playlistId, latest, subIndex);
    const name = row.querySelector<HTMLElement>('.sub-name');
    if (name && name.textContent !== title) {
      name.dir = 'auto';
      const marqueeContent = document.createElement('span');
      marqueeContent.className = 'playlist-title-marquee-content';
      marqueeContent.textContent = title;
      name.replaceChildren(marqueeContent);
      applyUserTextFontFallback(name, title);
      changedTitles.push(name);
    }
  }
  return changedTitles;
}

/**
 * Title fetches arrive one or a small batch at a time. Rebuilding a 5,000-row
 * playlist for each title creates quadratic DOM work. If the ID manifest is
 * unchanged, patch mounted labels and let progressive batches read the
 * latest titles when they are created.
 */
function patchRenderedSubPlaylistTitles(list: HTMLElement): boolean {
  const changedTitles: HTMLElement[] = [];
  for (const subUl of list.querySelectorAll<HTMLUListElement>('.sub-playlist[data-playlist-id]')) {
    const playlistId = subUl.dataset.playlistId;
    if (!playlistId) return false;
    const latest = getPlaylistSubItems(getQueueItemById(subUl.dataset.queueItemId ?? null));
    if (!latest?.ids || subUl.dataset.renderState !== 'items') return false;

    const renderedIds = _renderedSubPlaylistIds.get(subUl);
    if (!renderedIds || renderedIds.length !== latest.ids.length) return false;
    if (renderedIds !== latest.ids) {
      if (!renderedIds.every((id, index) => id === latest.ids[index])) return false;
      // A progressive renderer still owns the old array identity. Restart it
      // rather than silently stopping the remaining batches on the next
      // identity guard.
      if (subUl.querySelectorAll('.sub-track-item[data-sub-index]').length < latest.ids.length) {
        return false;
      }
      _renderedSubPlaylistIds.set(subUl, latest.ids);
    }

    // A single-video list can become complete without changing its ID or title.
    if (latest.ids.length === 1) syncDeferredLoadHint(subUl, !latest.manifestComplete);

    const changed = syncSubTrackTitles(subUl, playlistId, latest);
    if (!changed) return false;
    changedTitles.push(...changed);
  }
  if (changedTitles.length) schedulePlaylistTitleMarqueeMeasure(list, changedTitles);
  return true;
}

type PlaylistFocusSnapshot =
  | {
      owner: 'queue';
      queueItemId: QueueItemId;
      kind: 'action' | 'reorder' | 'sub-track';
      action?: string;
      subIndex?: number;
      /** The other tracks, the nearest first: the ones below it, then the ones above. */
      neighborIds: QueueItemId[];
    }
  | {
      owner: 'upload';
      uploadId: string;
    };

function capturePlaylistFocus(list: HTMLElement): PlaylistFocusSnapshot | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !list.contains(active)) {
    // A consecutive render can arrive before the detached late row is mounted.
    // Keep that owner only while no user interaction has claimed focus instead.
    const pending = _pendingProgressiveFocus;
    return pending?.list === list &&
      pending.generation === _subPlaylistRenderGeneration &&
      list.isConnected &&
      playlistIsVisible() &&
      (active === document.body || active === document.documentElement)
      ? pending.snapshot
      : null;
  }
  const uploadOwner = active.closest<HTMLElement>('[data-pro-upload-id]');
  const uploadId = uploadOwner?.dataset.proUploadId;
  if (uploadId) {
    return { owner: 'upload', uploadId };
  }
  const owner = active.closest<HTMLElement>('[data-queue-item-id]');
  const queueItemId = owner?.dataset.queueItemId as QueueItemId | undefined;
  if (!queueItemId) return null;
  const ids = Array.from(list.children, queueItemIdFromElement);
  const index = ids.indexOf(queueItemId);
  const neighborIds = [
    ...ids.slice(index + 1),
    ...ids.slice(0, Math.max(0, index)).reverse(),
  ].filter((id): id is QueueItemId => id !== null);

  const subTrack = active.closest<HTMLElement>('.sub-track-item[data-sub-index]');
  if (subTrack) {
    const subIndex = Number(subTrack.dataset.subIndex);
    return Number.isSafeInteger(subIndex)
      ? { owner: 'queue', queueItemId, kind: 'sub-track', subIndex, neighborIds }
      : null;
  }
  if (active.closest('.playlist-reorder-handle')) {
    return { owner: 'queue', queueItemId, kind: 'reorder', neighborIds };
  }
  const action = active.closest<HTMLElement>('[data-action]')?.dataset.action;
  return action ? { owner: 'queue', queueItemId, kind: 'action', action, neighborIds } : null;
}

function restorePlaylistFocus(list: HTMLElement, snapshot: PlaylistFocusSnapshot | null): boolean {
  if (!snapshot) return false;
  if (snapshot.owner === 'upload') {
    const entry = Array.from(list.querySelectorAll<HTMLElement>('[data-pro-upload-id]')).find(
      (candidate) => candidate.dataset.proUploadId === snapshot.uploadId,
    );
    const committedEntry = Array.from(list.children).find(
      (candidate): candidate is HTMLElement =>
        candidate instanceof HTMLElement && candidate.dataset.queueItemId === snapshot.uploadId,
    );
    const target =
      entry?.querySelector<HTMLElement>('[data-pro-upload-action="cancel"]:not(:disabled)') ??
      entry?.querySelector<HTMLElement>('.pro-upload-row') ??
      committedEntry?.querySelector<HTMLElement>('.track-name') ??
      document.getElementById('tab-playlist');
    target?.focus({ preventScroll: true });
    return !!target;
  }
  const entries = new Map(
    Array.from(list.children, (child) => [queueItemIdFromElement(child), child] as const),
  );
  const ownEntry = entries.get(snapshot.queueItemId);
  // Another device may have removed the track: the keyboard goes on from the
  // one that took its place, on the same control where that one has it too.
  const neighborId = ownEntry ? null : snapshot.neighborIds.find((id) => entries.has(id));
  const entry = ownEntry ?? (neighborId ? entries.get(neighborId) : null);
  if (!entry) {
    const panel = document.getElementById('tab-playlist');
    panel?.focus({ preventScroll: true });
    return !!panel;
  }

  let target: HTMLElement | null;
  if (snapshot.kind === 'sub-track' && ownEntry) {
    target =
      Array.from(entry.querySelectorAll<HTMLElement>('.sub-track-item[data-sub-index]')).find(
        (candidate) => Number(candidate.dataset.subIndex) === snapshot.subIndex,
      ) ?? null;
  } else if (snapshot.kind === 'reorder') {
    target = entry.querySelector<HTMLElement>('.playlist-reorder-handle');
  } else {
    target =
      Array.from(entry.querySelectorAll<HTMLElement>('[data-action]')).find(
        (candidate) => candidate.dataset.action === snapshot.action,
      ) ?? null;
  }
  // Only a sub-track may still come, in a later batch. Any other control is
  // gone for good, with the right to edit the list for one.
  if (snapshot.kind !== 'sub-track' || !ownEntry) {
    target ??= entry.querySelector<HTMLElement>('.track-name');
  }
  target?.focus({ preventScroll: true });
  return !!target;
}

function clearProgressiveFocusRestore(): void {
  _pendingProgressiveFocus?.controller.abort();
  _pendingProgressiveFocus = null;
}

function deferProgressiveFocusRestore(list: HTMLElement, snapshot: PlaylistFocusSnapshot): void {
  clearProgressiveFocusRestore();
  const controller = new AbortController();
  _pendingProgressiveFocus = {
    list,
    snapshot,
    controller,
    generation: _subPlaylistRenderGeneration,
  };
  // Losing the focused row during replacement is temporary. Any subsequent
  // user interaction owns focus instead, even if the old row is still loading.
  for (const event of ['pointerdown', 'keydown', 'focusin']) {
    document.addEventListener(event, clearProgressiveFocusRestore, {
      capture: true,
      signal: controller.signal,
    });
  }
}

function restoreProgressiveFocus(): void {
  const pending = _pendingProgressiveFocus;
  if (!pending) return;
  const active = document.activeElement;
  if (
    pending.generation !== _subPlaylistRenderGeneration ||
    !pending.list.isConnected ||
    !playlistIsVisible() ||
    (active !== document.body && active !== document.documentElement)
  ) {
    clearProgressiveFocusRestore();
    return;
  }
  if (restorePlaylistFocus(pending.list, pending.snapshot) || _subPlaylistRenderFrames.size === 0) {
    clearProgressiveFocusRestore();
  }
}

function createProRoomUploadCancel(row: ProRoomUploadRow, name: string): HTMLButtonElement {
  const button = document.createElement('button');
  const isConfirming = row.phase === 'confirming';
  button.type = 'button';
  button.className = 'pro-upload-cancel';
  button.dataset.proUploadAction = 'cancel';
  button.dataset.proUploadId = row.id;
  button.disabled = isConfirming;
  button.setAttribute('aria-label', t('pro.upload.cancel_file', { name }));
  if (isConfirming) {
    button.tabIndex = -1;
    // The cancel keeps its name; the finishing upload is why it cannot be used.
    setControlUnavailable(button, t('pro.upload.confirming_file', { name }));
  }
  button.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12Z"/></svg>';
  return button;
}

/** The ring of a file on its way: one going up, or the next track arriving. */
function createTrackTransferRing(): HTMLSpanElement {
  const spinner = document.createElement('span');
  spinner.className = 'material-elastic-spinner playlist-row-spinner track-transfer-ring';
  spinner.setAttribute('aria-hidden', 'true');
  spinner.innerHTML = MATERIAL_ELASTIC_SPINNER_PARTS;
  // Rows can be rebuilt when their phase or an authoritative playlist
  // snapshot changes. Anchor new loader instances to the document clock so
  // those renders do not visibly restart the turn or the arc's swing: the
  // turn on its own period, the layer and its two wedges on the layer's (the
  // wedges swing four times in it). The dash variable keeps its old name.
  const now = performance.now();
  spinner.style.setProperty(
    '--material-elastic-spin-delay',
    `${-Math.round(now % MATERIAL_ELASTIC_TURN_PERIOD_MS)}ms`,
  );
  spinner.style.setProperty(
    '--material-elastic-dash-delay',
    `${-Math.round(now % MATERIAL_ELASTIC_ARC_PERIOD_MS)}ms`,
  );
  return spinner;
}

function arrivingRowId(): QueueItemId | null {
  const queueItemId = arrivingNextTrackId();
  // The current row has a loading icon of its own.
  return queueItemId === getState('playlist.currentQueueItemId') ? null : queueItemId;
}

/** Puts the ring of the next track on its way in its row, in place of the note. */
function syncArrivingRow(list: HTMLElement): void {
  const queueItemId = arrivingRowId();
  const entry = queueItemId ? findPlaylistEntry(list, queueItemId) : null;
  const slot = entry && playlistEntryRow(entry).querySelector<HTMLElement>('.track-type-slot');
  const previous = list.querySelector<HTMLElement>('.track-type-slot.is-arriving');
  if (previous && previous !== slot) {
    previous.classList.remove('is-arriving');
    previous.querySelector('.track-transfer-ring')?.remove();
  }
  if (slot && previous !== slot) {
    const ring = createTrackTransferRing();
    slot.appendChild(ring);
    // The note gives way to a new ring. A row that is only built again shows
    // the ring at once.
    if (_arrivingRowId !== queueItemId) void ring.offsetWidth;
    slot.classList.add('is-arriving');
  }
  _arrivingRowId = queueItemId;
}

/**
 * Called for every piece of a file, and does nothing while the track stays the
 * same. The row waits for the frame: a transfer that starts again gives up its
 * old session first and keeps its ring.
 */
function followArrivingTrack(): void {
  if (arrivingRowId() !== _arrivingRowId) schedulePlaylistSync();
}

/**
 * The upload rows to show, in display order: the file going up now (its bytes
 * uploading, or the upload being confirmed) first, then the files waiting their
 * turn in queue order. A retried file waits ahead of a later batch in the
 * queue, so queue order alone could put it above the file going up, and their
 * provisional numbers would swap when that file lands. An administrator's file
 * in a Standard room can be a track here before the host's answer ends its upload.
 */
function proRoomUploadRowsInDisplayOrder(committedIds: ReadonlySet<string>): ProRoomUploadRow[] {
  const going: ProRoomUploadRow[] = [];
  const waiting: ProRoomUploadRow[] = [];
  for (const upload of getProRoomUploadRows()) {
    if (committedIds.has(upload.id)) continue;
    if (upload.phase === 'waiting') waiting.push(upload);
    else if (upload.phase === 'uploading' || upload.phase === 'confirming') going.push(upload);
  }
  return [...going, ...waiting];
}

/**
 * One temporary upload row (owner decision 2026-10-31): its provisional number
 * (the playlist position it is expected to take on this device) in a static
 * number cell, hidden from assistive technology like every row number, and its
 * ring in the source icon's cell, so its title starts where every title does.
 * A file bound for a playlist that is not open has no number: it lands there.
 */
function createProRoomUploadEntry(
  upload: ProRoomUploadRow,
  provisionalNumber: number | null,
): HTMLLIElement {
  const entry = document.createElement('li');
  entry.className = `playlist-entry pro-upload-entry is-${upload.phase}`;
  entry.dataset.proUploadId = upload.id;

  const row = document.createElement('div');
  row.className = 'track-item pro-upload-row';
  row.dataset.proUploadId = upload.id;
  row.tabIndex = -1;
  row.setAttribute('aria-busy', 'true');

  // Never a reorder handle: a hover or hint leaves the number in place.
  const leading = document.createElement('div');
  leading.className = 'track-leading track-leading-static';
  leading.setAttribute('aria-hidden', 'true');
  const number = document.createElement('span');
  number.className = 'track-idx';
  if (provisionalNumber !== null) number.textContent = String(provisionalNumber);
  leading.appendChild(number);

  const track = document.createElement('span');
  track.className = 'track-name pro-upload-track';
  const slot = document.createElement('span');
  slot.className = 'track-type-slot';
  slot.appendChild(createTrackTransferRing());
  const name = document.createElement('span');
  name.className = 'track-name-text pro-upload-name';
  name.dir = 'auto';
  // The name its track row will have, so the title keeps its text as it lands.
  const displayName = getTrackDisplayTitle(
    { type: 'file', name: upload.name },
    t('common.unknown'),
  );
  name.textContent = displayName;
  applyUserTextFontFallback(name, displayName);
  track.append(slot, name);

  const cancel = createProRoomUploadCancel(upload, displayName);

  row.append(leading, track, cancel);
  entry.appendChild(row);
  _renderedEntryKeys.set(entry, proRoomUploadEntryKey(upload, provisionalNumber));
  return entry;
}

function proRoomUploadEntryKey(upload: ProRoomUploadRow, provisionalNumber: number | null): string {
  return JSON.stringify([upload.id, upload.phase, upload.name, provisionalNumber]);
}

/** Counts on from the open playlist's rows; a file bound for another one has no number. */
function provisionalUploadNumbers(
  uploads: readonly ProRoomUploadRow[],
  trackCount: number,
): (number | null)[] {
  const activeSlot = getState('playlist.slots')?.activeSlot ?? null;
  let last = trackCount;
  return uploads.map(({ targetSlot }) =>
    activeSlot === null || targetSlot === null || targetSlot === activeSlot ? ++last : null,
  );
}

/** Everything a queue entry shows apart from being the current one. */
function queueEntryKey(item: PlaylistItem, idx: number): string {
  return JSON.stringify([
    item.queueItemId,
    idx,
    item.type,
    item.playlistId,
    getTrackDisplayTitle(item),
    isExpanded(item),
  ]);
}

/** Replaces only the upload rows that changed; the tracks above them stay. */
function syncProRoomUploadEntries(
  list: HTMLElement,
  rendered: readonly Element[],
  uploads: readonly ProRoomUploadRow[],
  trackCount: number,
): void {
  const numbers = provisionalUploadNumbers(uploads, trackCount);
  const isCurrentEntry = (entry: Element | undefined, index: number): boolean =>
    !!entry &&
    _renderedEntryKeys.get(entry) === proRoomUploadEntryKey(uploads[index]!, numbers[index]!);
  if (
    rendered.length === uploads.length &&
    uploads.every((_, index) => isCurrentEntry(rendered[index], index))
  ) {
    return;
  }
  const focusSnapshot = capturePlaylistFocus(list);
  uploads.forEach((upload, index) => {
    const previous = rendered[index];
    if (isCurrentEntry(previous, index)) return;
    const entry = createProRoomUploadEntry(upload, numbers[index]!);
    if (previous) previous.replaceWith(entry);
    else list.appendChild(entry);
  });
  for (const entry of rendered.slice(uploads.length)) entry.remove();
  if (focusSnapshot?.owner === 'upload' && playlistIsVisible()) {
    restorePlaylistFocus(list, focusSnapshot);
  }
}

/** Moves the current mark between the rows in the page; returns the titles it changed. */
function syncCurrentTrackRows(
  list: HTMLElement,
  playlist: readonly PlaylistItem[],
  entries: readonly HTMLElement[],
): HTMLElement[] {
  const currentQueueItemId = getState('playlist.currentQueueItemId');
  const currentYouTubeSubIndex = getState('youtube.currentSubIndex') ?? -1;
  const changedTitles: HTMLElement[] = [];
  playlist.forEach((item, idx) => {
    const isCurrent = item.queueItemId === currentQueueItemId;
    const entry = entries[idx]!;
    const row = entry.querySelector<HTMLElement>(':scope > .track-item');
    if (row && row.classList.contains('active') !== isCurrent) {
      row.classList.toggle('active', isCurrent);
      const name = row.querySelector<HTMLElement>('.track-name');
      if (isCurrent) name?.setAttribute('aria-current', 'true');
      else name?.removeAttribute('aria-current');
      const slot = name?.querySelector('.track-type-slot');
      if (slot) slot.outerHTML = renderTrackIconSlot(item, isCurrent);
      // The current title is bolder, so it may overflow where it did not.
      const title = name?.querySelector<HTMLElement>('.track-name-text');
      if (title) changedTitles.push(title);
    }
    if (!item.playlistId) return;
    const subUl = entry.querySelector<HTMLElement>('.sub-playlist[data-render-state="items"]');
    if (!subUl) return;
    const wanted =
      isCurrent && currentYouTubeSubIndex >= 0
        ? subUl.querySelector<HTMLElement>(
            `.sub-track-item[data-sub-index="${currentYouTubeSubIndex}"]`,
          )
        : null;
    const previous = subUl.querySelector<HTMLElement>('.sub-track-item.active[data-sub-index]');
    if (previous === wanted) return;
    if (previous) setSubTrackActive(previous, false);
    if (wanted) setSubTrackActive(wanted, true);
    for (const subRow of [previous, wanted]) {
      const title = subRow?.querySelector<HTMLElement>('.sub-name');
      if (title) changedTitles.push(title);
    }
    syncSubPlaylistTabStop(subUl);
  });
  if (changedTitles.length) syncPlaylistPlaybackIndicator(list);
  return changedTitles;
}

/**
 * Brings the rows in the page up to date in place: the current track, the
 * videos' titles and the uploads. A track change marks two rows and an upload
 * step one, and building a long list again for either holds up a slow phone.
 * False when the tracks themselves changed, which needs a full render.
 */
function syncRenderedPlaylist(): boolean {
  const list = document.getElementById('playlist-ui');
  const canonicalPlaylist = getState('playlist.items');
  if (!list || interactionPolicy().renderDeferred || !Array.isArray(canonicalPlaylist)) {
    return false;
  }
  const playlist = visiblePlaylistItems(canonicalPlaylist);
  const uploadEntries: HTMLElement[] = [];
  const entries: HTMLElement[] = [];
  for (const child of list.children) {
    if (!(child instanceof HTMLElement)) return false;
    if (child.dataset.proUploadId) uploadEntries.push(child);
    else entries.push(child);
  }
  if (
    entries.length !== playlist.length ||
    playlist.some((item, idx) => _renderedEntryKeys.get(entries[idx]!) !== queueEntryKey(item, idx))
  ) {
    return false;
  }
  const committedIds = new Set(canonicalPlaylist.map((item) => item.queueItemId));
  acknowledgeCommittedProRoomUploads(committedIds);
  const uploads = proRoomUploadRowsInDisplayOrder(committedIds);
  if (playlist.length === 0 && uploads.length === 0) return false;
  if (!patchRenderedSubPlaylistTitles(list)) return false;

  const changedTitles = syncCurrentTrackRows(list, playlist, entries);
  syncArrivingRow(list);
  syncProRoomUploadEntries(list, uploadEntries, uploads, playlist.length);
  const followSelection = currentFollowSelection(playlist);
  _followController?.updateSelection(followSelection.queueItemId, followSelection.subIndex);
  _reorderController?.afterRender();
  _removalController?.afterRender();
  _followController?.afterRender();
  _currentJumpController?.refresh();
  if (changedTitles.length) schedulePlaylistTitleMarqueeMeasure(list, changedTitles);
  return true;
}

export function updatePlaylistUI(): void {
  const list = document.getElementById('playlist-ui');
  if (!list) return;
  if (interactionPolicy().renderDeferred) {
    _deferredPlaylistUpdate = true;
    return;
  }
  // A pending touch probe is not exposed as an active drag, but its timer must
  // never retain a row that this full render is about to detach. A mouse or
  // pen hold goes on: it finds its row again by ID.
  _reorderController?.beforeRender();
  const focusSnapshot = capturePlaylistFocus(list);
  cancelSubPlaylistProgressiveRenders();

  const canonicalPlaylist = getState('playlist.items');
  if (!Array.isArray(canonicalPlaylist)) {
    log.warn('[Playlist] playlist is not an array; render skipped');
    return;
  }
  const committedIds = new Set(canonicalPlaylist.map((item) => item.queueItemId));
  // A server commit may outlive both its append response and the immediate
  // reconciliation request. A later authoritative playlist snapshot settles
  // that ambiguous failure and owns the row, so retire the matching temporary
  // task instead of rendering a stale failed duplicate.
  acknowledgeCommittedProRoomUploads(committedIds);
  const uploads = proRoomUploadRowsInDisplayOrder(committedIds);

  pruneExpansionOverrides(canonicalPlaylist);
  // Rows awaiting a remote removal are not part of the rendered list, so
  // reorder, follow and the current-row locator never target them.
  const playlist = visiblePlaylistItems(canonicalPlaylist);
  const scrollContainer = list.closest<HTMLElement>('.tab-body') ?? list;
  const followController = ensureFollowController(list, scrollContainer);
  const savedScrollTop = scrollContainer.scrollTop;
  const scrollAnchor = capturePlaylistScrollAnchor(
    list,
    scrollContainer,
    playlist.map((item) => item.queueItemId),
  );
  const previousSubLists = new Map(
    Array.from(
      list.querySelectorAll<HTMLUListElement>('.sub-playlist[data-render-state="items"]'),
      (subUl) => [subUl.dataset.queueItemId, subUl] as const,
    ),
  );
  list.replaceChildren();

  if (playlist.length === 0 && uploads.length === 0) {
    followController.reset();
    _currentJumpController?.refresh();
    const key = 'playlist.empty_hint';
    const empty = document.createElement('li');
    empty.className = 'list-empty-state';
    empty.setAttribute('data-i18n', key);
    empty.textContent = t(key);
    list.appendChild(empty);
    if (focusSnapshot && playlistIsVisible()) {
      document.getElementById('tab-playlist')?.focus({ preventScroll: true });
    }
    _reorderController?.afterRender();
    _removalController?.afterRender();
    return;
  }

  const currentQueueItemId = getState('playlist.currentQueueItemId');
  const currentYouTubeSubIndex = getState('youtube.currentSubIndex') ?? -1;
  const canEditPlaylist = canRemoveRows();
  const canReorder = canEditPlaylist && playlist.length > 1;
  // Outside selection mode the minus also starts the mode, which its hint
  // says. Once the selection controller loads it owns the hint (afterRender
  // runs after every render); until then the view writes the resting one.
  const selectHint = _removalController ? null : t('playlist.select_mode_hint');

  playlist.forEach((item, idx) => {
    const isCurrent = item.queueItemId === currentQueueItemId;
    const entry = document.createElement('li');
    entry.className = `playlist-entry ${item.playlistId ? 'is-playlist' : ''}`;
    entry.dataset.queueItemId = item.queueItemId;
    entry.dataset.playlistIndex = String(idx);
    _renderedEntryKeys.set(entry, queueEntryKey(item, idx));

    const row = document.createElement('div');
    row.className = `track-item ${isCurrent ? 'active' : ''}`;
    row.dataset.queueItemId = item.queueItemId;
    const displayName = getTrackDisplayTitle(item, t('common.unknown'));
    // A chevron opening its list turns once the list is in the page.
    const chevronTurned = isExpanded(item) && !_revealOpeningIds.has(item.queueItemId);
    const expandButton = item.playlistId
      ? `<button type="button" class="expand-toggle ${chevronTurned ? 'active' : ''}"
          data-action="expand" data-queue-item-id="${escapeHtml(item.queueItemId)}"
          aria-label="${escapeHtml(t('playlist.item_tracks_aria', { title: displayName }))}" aria-expanded="${isExpanded(item)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.5 9 5.5 5.5L17.5 9"/></svg>
        </button>`
      : '';
    const isRemovalSelected = _removalController?.isSelected(item.queueItemId) ?? false;
    // One name in every state: aria-pressed alone says whether it is picked.
    const selectLabel = t('playlist.select_track', { title: displayName });
    // A minus marks a row that can be selected; once selected it shows the
    // language list's check mark in the same stroke style.
    const selectButton = canEditPlaylist
      ? `<button type="button" class="btn-playlist-select" data-action="select"
          data-queue-item-id="${escapeHtml(item.queueItemId)}"
          aria-pressed="${isRemovalSelected}"
          aria-label="${escapeHtml(selectLabel)}">
          <svg viewBox="0 0 24 24" aria-hidden="true">${SELECTION_TOGGLE_PATHS}</svg>
        </button>`
      : '';

    row.innerHTML = `
      ${renderLeadingSlot(item, idx, canReorder)}
      <button type="button" class="track-name" data-action="play"
        data-queue-item-id="${escapeHtml(item.queueItemId)}"
        ${isCurrent ? 'aria-current="true"' : ''}>${renderTrackIconSlot(item, isCurrent)}<span class="track-name-text" dir="auto"><span class="playlist-title-marquee-content">${escapeHtml(displayName)}</span></span></button>
      ${expandButton}
      ${selectButton}
    `;
    const renderedSelect = row.querySelector<HTMLElement>('.btn-playlist-select');
    if (renderedSelect && selectHint) setControlHint(renderedSelect, selectHint);
    const renderedName = row.querySelector<HTMLElement>('.track-name-text');
    if (renderedName) applyUserTextFontFallback(renderedName, displayName);
    entry.appendChild(row);
    appendSubPlaylist(
      entry,
      item,
      isCurrent,
      currentYouTubeSubIndex,
      previousSubLists.get(item.queueItemId),
    );
    list.appendChild(entry);
  });
  // Provisional numbers go on from the rows this list shows.
  const numbers = provisionalUploadNumbers(uploads, playlist.length);
  uploads.forEach((upload, index) =>
    list.appendChild(createProRoomUploadEntry(upload, numbers[index]!)),
  );
  syncPlayAvailability();
  syncPlaylistPlaybackIndicator(list);
  syncArrivingRow(list);
  if (playlistIsVisible()) {
    const restored = restorePlaylistFocus(list, focusSnapshot);
    if (
      !restored &&
      focusSnapshot?.owner === 'queue' &&
      focusSnapshot.kind === 'sub-track' &&
      _subPlaylistRenderFrames.size > 0
    ) {
      deferProgressiveFocusRestore(list, focusSnapshot);
    }
  }

  // Preserve manual browsing across a full DOM replacement. When a follow
  // owns the viewport, writing even the same scrollTop cancels Chromium's
  // compositor-driven smooth scroll, so let the controller retain/re-target
  // that motion instead.
  if (!followController.isScrolling) {
    scrollContainer.scrollTop = scrollAnchor?.scrollTop() ?? savedScrollTop;
  }
  const followSelection = currentFollowSelection(playlist);
  followController.updateSelection(followSelection.queueItemId, followSelection.subIndex);
  _reorderController?.afterRender();
  _removalController?.afterRender();
  followController.afterRender();
  _currentJumpController?.refresh();
  schedulePlaylistTitleMarqueeMeasure(list);
}

function visiblePlaylistItems(items: readonly PlaylistItem[]): readonly PlaylistItem[] {
  const ordered = orderWithRequestedMoves(items);
  const controller = _removalController;
  if (!controller) return ordered;
  return ordered.filter((item) => !controller.isHidden(item.queueItemId));
}

function queueItemIdFromElement(element: Element | null): QueueItemId | null {
  if (!(element instanceof HTMLElement)) return null;
  return element.dataset.queueItemId || null;
}

function installDomDelegation(list: HTMLElement): void {
  _domAbort?.abort();
  _domAbort = new AbortController();
  const { signal } = _domAbort;

  list.addEventListener('pointerdown', () => reloadFailedControllers(list), { signal });
  list.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest('.playlist-reorder-handle')) {
        askForReorder(list);
        return;
      }

      const uploadAction = target.closest<HTMLElement>('[data-pro-upload-action]');
      if (uploadAction) {
        event.preventDefault();
        event.stopPropagation();
        if (uploadAction instanceof HTMLButtonElement && uploadAction.disabled) return;
        const id = uploadAction.dataset.proUploadId;
        if (!id) return;
        playUiTouchSoundForPress(event);
        switch (uploadAction.dataset.proUploadAction) {
          case 'cancel':
            cancelProRoomUpload(id);
            break;
        }
        return;
      }
      const expand = target.closest<HTMLElement>('[data-action="expand"]');
      if (expand) {
        event.preventDefault();
        event.stopPropagation();
        const id = queueItemIdFromElement(expand);
        if (!id) return;
        playUiTouchSoundForPress(event);
        toggleExpansion(id);
        return;
      }
      // While tracks are being picked, the rest of the row picks it too
      // instead of playing it. So does a press with Shift, Ctrl or Command,
      // which starts picking and never changes what the room plays.
      const picking =
        playlistInteraction().selection || event.shiftKey || event.ctrlKey || event.metaKey;
      const select =
        target.closest('[data-action="select"]') ??
        (picking ? target.closest('.track-item')?.querySelector('[data-action="select"]') : null);
      if (select || picking) {
        event.preventDefault();
        event.stopPropagation();
        const id = queueItemIdFromElement(select ?? null);
        if (id) {
          playUiTouchSoundForPress(event);
          pickTrack(list, id, event.shiftKey);
        }
        return;
      }
      const retry = target.closest<HTMLElement>('[data-action="retry-sub-items"]');
      if (retry) {
        event.preventDefault();
        event.stopPropagation();
        playUiTouchSoundForPress(event);
        retrySubItems(retry);
        return;
      }
      const subItem = target.closest<HTMLElement>('.sub-track-item[data-sub-index]');
      if (subItem) {
        event.preventDefault();
        event.stopPropagation();
        const id = queueItemIdFromElement(subItem);
        if (!id) return;
        playUiTouchSoundForPress(event);
        if (seekSubItem(id, Number(subItem.dataset.subIndex))) notePressedRow(id);
        return;
      }
      const row = target.closest<HTMLElement>('.track-item[data-queue-item-id]');
      const id = queueItemIdFromElement(row);
      if (row && id && playQueueItem(id)) notePressedRow(id);
    },
    { signal },
  );

  list.addEventListener(
    'keydown',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (REORDER_KEYS.has(event.key) && target?.closest('.playlist-reorder-handle')) {
        askForReorder(list);
      }
      if (event.defaultPrevented) return;
      const subItem = target?.closest<HTMLElement>('.sub-track-item[data-sub-index]');
      if (subItem && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        // Past either end the key goes on to scroll, or to leave the list on a TV.
        const next = subTrackForKey(subItem, event.key);
        if (next && next !== subItem) {
          event.preventDefault();
          next.focus();
          return;
        }
      }
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const retry = target?.closest<HTMLElement>('[data-action="retry-sub-items"]');
      if (retry) {
        event.preventDefault();
        if (event.repeat) return;
        playUiTouchSoundForPress(event);
        retrySubItems(retry);
        return;
      }
      if (!subItem) {
        // A button clicks again on every repeat of a held Enter, which would
        // start the track, or pick and unpick it, over and over.
        if (event.repeat && event.key === 'Enter') event.preventDefault();
        return;
      }
      event.preventDefault();
      if (event.repeat) return;
      const id = queueItemIdFromElement(subItem);
      if (!id) return;
      playUiTouchSoundForPress(event);
      if (seekSubItem(id, Number(subItem.dataset.subIndex))) notePressedRow(id);
    },
    { signal },
  );

  list.addEventListener(
    'focusin',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const subUl = target?.closest<HTMLElement>('.sub-playlist');
      if (subUl) syncSubPlaylistTabStop(subUl);
    },
    { signal },
  );
}

/** The keys a handle announces (renderLeadingSlot) that start or make a move. */
const REORDER_KEYS = new Set([' ', 'Enter', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

function canRemoveRows(): boolean {
  return canEditQueueStructure() && getState('playback.mode') !== 'system-audio';
}

// Reordering starts only from a held press, the handle, or the keyboard, never
// in the first frame, so its controller loads after the list mounts
// (docs/design/initial-bundle-loading-policy.md). Until then the rows are
// plain: taps still play and the minus still selects.
// Selection, deletion and their motion start from a tap on a row's minus or a
// held press, so this controller also loads after the list mounts. A minus
// tapped before it arrives is replayed once it does.
//
// A load can fail when the connection drops on a first visit. Any press on the
// list then loads the controller again, so the next one finds it. A pick or a
// handle press whose own load fails too asks for a refresh.
function reportPlaylistEditLoadFailure(error: unknown): void {
  bus.emit(
    'app:lazy-feature-load-failed',
    'playlist-edit',
    createLazyFeatureLoadError('playlist-edit', error),
  );
}

function reloadFailedControllers(list: HTMLElement): void {
  if (_reorderLoadFailed) loadReorderController(list);
  if (_removalLoadFailed) loadRemovalController(list);
}

function askForReorder(list: HTMLElement): void {
  if (_reorderController) return;
  _reorderAsked = true;
  if (_reorderLoadFailed) loadReorderController(list, true);
}

/** `through`: a press with Shift picks every row up to this one. */
function pickTrack(list: HTMLElement, queueItemId: QueueItemId, through = false): void {
  if (_removalController) {
    // A pick made before the controller loaded goes first.
    replayPendingRemovalToggle();
    if (through) _removalController.selectThrough(queueItemId);
    else _removalController.toggle(queueItemId);
    return;
  }
  _pendingRemovalToggle = queueItemId;
  if (_removalLoadFailed) loadRemovalController(list, true);
}

function replayPendingRemovalToggle(): void {
  const pending = _pendingRemovalToggle;
  _pendingRemovalToggle = null;
  if (pending) _removalController?.toggle(pending);
}

/** `forPress`: a pick started this load, so its failure is the answer to it. */
function loadRemovalController(list: HTMLElement, forPress = false): void {
  const load = ++_removalLoad;
  _removalLoadFailed = false;
  void import('./playlist-removal.ts').then(
    ({ createPlaylistRemovalController }) => {
      if (load !== _removalLoad) return;
      _removalController = createPlaylistRemovalController({
        list,
        canRemove: canRemoveRows,
        isPlaylistVisible: playlistIsVisible,
        getItems: () => orderWithRequestedMoves(getState('playlist.items')),
        getPlaylistSlot: () => getState('playlist.slots')?.activeSlot ?? 0,
        onDelete: (queueItemIds) => bus.emit('playlist:remove-tracks', queueItemIds),
        // Only the deleting device hears this; nothing is broadcast.
        onDeleted: (count) => bus.emit('ui:show-toast', t('toast.deleted_tracks', { count })),
        onHiddenChange: () => updatePlaylistUI(),
        // Only the Standard host removes synchronously; PRO and Standard
        // guests wait for the authoritative snapshot.
        isRemovalLocal: () => getRoomContext().kind !== 'pro' && !getState('network.hostConn'),
        onSelectionStart: () => {
          _cancelPlaylistWindow?.();
          _reorderController?.cancel();
          syncPlayAvailability();
          _currentJumpController?.refresh();
        },
        // Selection mode blocks follow without discarding its pending request.
        // Resume only that request: forcing the current row here would recenter
        // an unchanged playlist and fight deletion's survivor-focus restore.
        onSelectionEnd: () => {
          syncPlayAvailability();
          _cancelTransferWindow?.();
          _followController?.afterRender();
          _currentJumpController?.refresh();
        },
        onBeforeDelete: finishDropSettleBeforeDelete,
        canMove: () => getState('playlist.slots') !== null,
        onMove: openPlaylistTransferDialogLazily,
      });
      _removalController.afterRender();
      // The controller has just added its empty status cell. Replay the early
      // pick a frame later, so the cell is in the accessibility tree before
      // its first count and that count is announced.
      if (_pendingRemovalToggle) {
        requestAnimationFrame(() => {
          if (load === _removalLoad) replayPendingRemovalToggle();
        });
      }
    },
    (error: unknown) => {
      if (load !== _removalLoad) return;
      log.warn('[Playlist] Could not load the track selection', error);
      if (_pendingRemovalToggle && !forPress) {
        loadRemovalController(list, true);
        return;
      }
      _removalLoadFailed = true;
      if (!_pendingRemovalToggle) return;
      _pendingRemovalToggle = null;
      reportPlaylistEditLoadFailure(error);
    },
  );
}

/** `forPress`: a handle press started this load, so its failure is the answer to it. */
function loadReorderController(list: HTMLElement, forPress = false): void {
  const load = ++_reorderLoad;
  _reorderLoadFailed = false;
  void import('./playlist-reorder.ts').then(
    ({ createPlaylistReorderController }) => {
      if (load !== _reorderLoad) return;
      _reorderAsked = false;
      _reorderController = createReorderController(createPlaylistReorderController, list);
      _reorderController.afterRender();
    },
    (error: unknown) => {
      if (load !== _reorderLoad) return;
      log.warn('[Playlist] Could not load the track reordering', error);
      if (_reorderAsked && !forPress) {
        loadReorderController(list, true);
        return;
      }
      _reorderLoadFailed = true;
      if (!_reorderAsked) return;
      _reorderAsked = false;
      reportPlaylistEditLoadFailure(error);
    },
  );
}

const REORDER_ANNOUNCEMENT_KEYS = {
  lifted: 'playlist.reorder_lifted',
  moved: 'playlist.reorder_position',
  dropped: 'playlist.reorder_dropped',
  cancelled: 'playlist.reorder_cancelled',
} as const satisfies Record<PlaylistReorderStep, string>;

function createReorderController(
  create: typeof import('./playlist-reorder.ts').createPlaylistReorderController,
  list: HTMLElement,
): PlaylistReorderController {
  return create({
    list,
    canReorder: () =>
      canEditQueueStructure() &&
      getState('playback.mode') !== 'system-audio' &&
      visiblePlaylistItems(getState('playlist.items')).length > 1,
    // In edit mode the number column is for picking, and a long press moves
    // the held track. Outside it a long press starts edit mode with that track.
    canUseHandle: () => interactionPolicy().handleUsable,
    canTakeLongPress: () => interactionPolicy().longPressStartsSelection,
    onLongPress: (queueItemId) => {
      if (!interactionPolicy().longPressStartsSelection) return false;
      pickTrack(list, queueItemId as QueueItemId);
      return true;
    },
    isPlaylistVisible: playlistIsVisible,
    onCommit: (queueItemId, beforeQueueItemId) => {
      bus.emit(
        'playlist:reorder-track',
        queueItemId,
        beforeQueueItemId,
        getState('playlist.revision'),
      );
    },
    getAnnouncement: (step, queueItemId, position, total) => {
      const item = getQueueItemById(queueItemId);
      return t(REORDER_ANNOUNCEMENT_KEYS[step], {
        title: item ? getTrackDisplayTitle(item, t('common.unknown')) : t('common.unknown'),
        position,
        total,
      });
    },
    getHandleLabel: (queueItemId, position) => {
      const item = getQueueItemById(queueItemId);
      return t('playlist.reorder_handle', {
        title: item ? getTrackDisplayTitle(item, t('common.unknown')) : t('common.unknown'),
        position,
      });
    },
    getMoveLabel: (direction) => t(direction === 'up' ? 'playlist.move_up' : 'playlist.move_down'),
    onInteractionEnd: (didRequestCommit) => {
      _currentJumpController?.refresh();
      if (!didRequestCommit && !_deferredPlaylistUpdate) return;
      _deferredPlaylistUpdate = false;
      schedulePlaylistUpdate();
    },
  });
}

/** Queue a full render of the list. */
function schedulePlaylistUpdate(): void {
  _pendingPlaylistRebuild = true;
  schedulePlaylistSync();
}

/** Queue an update that builds the list again only where its tracks changed. */
function schedulePlaylistSync(): void {
  if (interactionPolicy().renderDeferred) {
    // The render after the interaction builds the whole list.
    _pendingPlaylistRebuild = false;
    _deferredPlaylistUpdate = true;
    return;
  }
  if (_pendingPlaylistUpdate) return;
  _pendingPlaylistUpdate = true;
  _playlistRaf = requestAnimationFrame(() => {
    _pendingPlaylistUpdate = false;
    _playlistRaf = 0;
    const rebuild = _pendingPlaylistRebuild;
    _pendingPlaylistRebuild = false;
    if (rebuild || !syncRenderedPlaylist()) updatePlaylistUI();
  });
}

/** Drops a queued full render because the caller renders at once instead. */
function cancelQueuedPlaylistRender(): boolean {
  if (!_pendingPlaylistUpdate) return false;
  cancelAnimationFrame(_playlistRaf);
  _playlistRaf = 0;
  _pendingPlaylistUpdate = false;
  _pendingPlaylistRebuild = false;
  return true;
}

function updateSubPlaylistUI(): void {
  if (interactionPolicy().renderDeferred) {
    _deferredPlaylistUpdate = true;
    return;
  }
  const list = document.getElementById('playlist-ui');
  if (!list || !patchRenderedSubPlaylistTitles(list)) {
    schedulePlaylistUpdate();
  }
}

// Once the room announces its playlists, the tab title becomes the active
// playlist's name with a chevron and opens the switcher; until then it stays
// the plain "Playlist" title (an older host or Worker has one playlist).
function syncPlaylistSwitchButton(): void {
  const button = document.getElementById('btn-playlist-switch');
  const label = document.getElementById('playlist-switch-label');
  if (!button || !label) return;
  const slots = getState('playlist.slots');
  button.hidden = !slots;
  const plainTitle = button.parentElement?.querySelector<HTMLElement>(
    ':scope > .tab-title[data-i18n="nav.playlist_compact"]',
  );
  if (plainTitle) plainTitle.hidden = !!slots;
  // A button is not a heading, so a screen-reader one takes the title's place.
  const heading = document.getElementById('playlist-switch-heading');
  if (heading) heading.hidden = !slots;
  if (!slots) return;
  renderPlaylistSlotName(label, slots.activeSlot);
  // Fetch the playlist windows before their first press. A press fetches a
  // failed file again.
  if (_playlistWindowsRequested) return;
  _playlistWindowsRequested = true;
  import('./playlist-slots-dialog.ts').catch((error: unknown) => {
    log.warn('[Playlist] Could not load the playlist windows ahead', error);
  });
}

/** The person is writing, and a window would take the rest of the text. */
function isTextFieldFocused(): boolean {
  return !!document.activeElement?.matches('input, textarea, [contenteditable="true"]');
}

/**
 * Open a playlist window once its file is there, unless the person went
 * elsewhere meanwhile: another tab, another window, a text field, a selection
 * that began or ended, another room. Returns the cancel of the wait.
 */
function openPlaylistWindow(
  isWanted: () => boolean,
  open: (windows: typeof import('./playlist-slots-dialog.ts')) => void,
): () => void {
  _cancelPlaylistWindow?.();
  let cancelled = false;
  const cancel = (): void => {
    cancelled = true;
    endWait();
  };
  const endWait = beginOnDemandWait('playlist-window', cancel);
  _cancelPlaylistWindow = cancel;
  const settle = (): boolean => {
    endWait();
    return !cancelled && !hasOpenWindow() && !isTextFieldFocused() && isWanted();
  };
  void import('./playlist-slots-dialog.ts').then(
    (windows) => {
      _playlistWindowMissing = false;
      if (settle()) open(windows);
    },
    (error: unknown) => {
      log.warn('[Playlist] Could not load the playlist windows', error);
      // Their file is installed with the app, so only a page without its copy
      // meets this. The next press loads it again, and a file that still does
      // not come then asks for a refresh.
      if (!settle()) return;
      if (_playlistWindowMissing) reportPlaylistDialogLoadFailure(error);
      else bus.emit('ui:show-toast', t('toast.sync_not_ready'));
      _playlistWindowMissing = true;
    },
  );
  return cancel;
}

/** The dialogs load on first use, so a removed or unreachable file shows only now. */
function reportPlaylistDialogLoadFailure(error: unknown): void {
  bus.emit(
    'app:lazy-feature-load-failed',
    'playlist-dialog',
    createLazyFeatureLoadError('playlist-dialog', error),
  );
}

function openPlaylistSlotsDialogLazily(): void {
  openPlaylistWindow(
    () => getState('playlist.slots') !== null,
    ({ openPlaylistSlotsDialog }) => openPlaylistSlotsDialog(),
  );
}

/** The picked tracks, in playlist order. */
function selectedQueueItemIds(): QueueItemId[] {
  return visiblePlaylistItems(getState('playlist.items'))
    .map((item) => item.queueItemId)
    .filter((queueItemId) => _removalController?.isSelected(queueItemId));
}

function openPlaylistTransferDialogLazily(): void {
  // The selection can change during the wait, so the window takes the one of
  // its opening.
  _cancelTransferWindow = openPlaylistWindow(
    () => getState('playlist.slots') !== null && selectedQueueItemIds().length > 0,
    ({ openPlaylistTransferDialog }) =>
      openPlaylistTransferDialog(selectedQueueItemIds(), () => _removalController?.cancel()),
  );
}

export function initPlaylistView(): void {
  _busScope.dispose();
  _domAbort?.abort();
  _domAbort = null;
  _reorderController?.destroy();
  _reorderController = null;
  _reorderLoad += 1;
  _removalController?.destroy();
  _removalController = null;
  _removalLoad += 1;
  dropWaitingEdits();
  _playlistWindowsRequested = false;
  _playlistWindowMissing = false;
  _cancelPlaylistWindow?.();
  _followController?.destroy();
  _followController = null;
  _currentJumpController?.destroy();
  _currentJumpController = null;
  _unsubscribeProRoomUploadRows?.();
  _unsubscribeProRoomUploadRows = null;
  _followList = null;
  _followScrollContainer = null;
  if (_playlistRaf) cancelAnimationFrame(_playlistRaf);
  cancelSubPlaylistProgressiveRenders();
  _playlistRaf = 0;
  _pendingPlaylistUpdate = false;
  _pendingPlaylistRebuild = false;
  _deferredPlaylistUpdate = false;
  _playButtonLoading =
    document.getElementById('play-btn')?.classList.contains('is-loading') ?? false;

  const list = document.getElementById('playlist-ui');
  if (list) {
    _playlistTitleMarqueeList = list;
    installDomDelegation(list);
    loadReorderController(list);
    loadRemovalController(list);
  }

  const switchButton = document.getElementById('btn-playlist-switch');
  if (switchButton && switchButton.dataset.bound !== 'true') {
    switchButton.dataset.bound = 'true';
    switchButton.addEventListener('click', openPlaylistSlotsDialogLazily);
  }
  syncPlaylistSwitchButton();
  let shownSlot = getState('playlist.slots')?.activeSlot;
  _busScope.on('state:playlist.slots', () => {
    syncPlaylistSwitchButton();
    _removalController?.afterRender();
    // Upload rows are numbered for the open playlist, and two playlists can
    // hold the same (empty) list.
    const activeSlot = getState('playlist.slots')?.activeSlot;
    if (activeSlot === shownSlot) return;
    shownSlot = activeSlot;
    schedulePlaylistUpdate();
  });

  const initialRoomContext = getRoomContext();
  let queueEditBoundary = {
    kind: initialRoomContext.kind,
    roomId: initialRoomContext.roomId,
    epoch: initialRoomContext.epoch,
    canEdit: canEditQueueStructure(),
  };

  _busScope.on('state:playlist.items', () => {
    // A drag can no longer trust its rows, but a drop settle already sent its
    // commit and keeps the rows until it ends.
    if (playlistInteraction().reorder === 'gesture') _reorderController?.cancel();
    schedulePlaylistSync();
  });
  _busScope.on('state:playlist.currentQueueItemId', schedulePlaylistSync);
  _busScope.on('state:youtube.currentSubIndex', schedulePlaylistSync);
  for (const event of ARRIVING_NEXT_TRACK_STATE) _busScope.on(event, followArrivingTrack);
  _busScope.on('state:youtube.subItemsMap', updateSubPlaylistUI);
  _busScope.on('playlist:refresh-requested', schedulePlaylistUpdate);
  _busScope.on('playlist:removal-refused', (queueItemIds) =>
    _removalController?.refuse(queueItemIds),
  );
  _busScope.on('state:network.hostConn', () => {
    cancelQueueInteractions();
    schedulePlaylistUpdate();
  });
  _busScope.on('state:network.isOperator', (isOperator) => {
    // Standard-room ADMIN grants and revocations do not change hostConn or
    // room.context. Re-render from the capability source itself so queue edit
    // controls appear immediately on grant and an in-flight edit is cancelled
    // immediately on revoke.
    if (!isOperator || !canEditQueueStructure()) cancelQueueInteractions();
    schedulePlaylistUpdate();
  });
  _busScope.on('state:network.standardRoomCapabilities', () => {
    if (!canEditQueueStructure()) cancelQueueInteractions();
    schedulePlaylistUpdate();
  });
  _busScope.on('state:room.context', () => {
    const context = getRoomContext();
    const nextBoundary = {
      kind: context.kind,
      roomId: context.roomId,
      epoch: context.epoch,
      canEdit: canEditQueueStructure(),
    };
    const roomChanged = !isSameRoom(queueEditBoundary, nextBoundary);
    const editAuthorityLost = queueEditBoundary.canEdit && !nextBoundary.canEdit;

    // Snapshot revision pulses and unrelated capability updates do not own an
    // in-progress queue interaction. Invalidate it only when its room changes
    // or the user actually loses structural-edit authority.
    if (roomChanged || editAuthorityLost) cancelQueueInteractions();
    if (roomChanged) _cancelPlaylistWindow?.();
    if (roomChanged || queueEditBoundary.canEdit !== nextBoundary.canEdit) {
      schedulePlaylistUpdate();
    }
    queueEditBoundary = nextBoundary;
    syncPlayAvailability();
  });
  // The first answer of the host can change only a pending reason.
  _busScope.on('network:role-badge-update', syncPlayAvailability);
  let renderedPlaybackMode = getState('playback.mode');
  _busScope.on('state:playback.mode', () => {
    const mode = getState('playback.mode');
    const crossesSystemAudioBoundary =
      (renderedPlaybackMode === 'system-audio') !== (mode === 'system-audio');
    renderedPlaybackMode = mode;
    // System audio ends every queue edit, the drag and its drop settle as well
    // as the selection (owner decision O5, 2026-10-23).
    if (mode === 'system-audio') cancelQueueInteractions();
    if (crossesSystemAudioBoundary) {
      schedulePlaylistUpdate();
    } else {
      syncPlaylistPlaybackIndicator();
      _currentJumpController?.refresh();
    }
  });
  _busScope.on('state:playback.activity', () => syncPlaylistPlaybackIndicator());
  // A file that finished loading waits for its first Play in the same activity.
  _busScope.on('state:playback.lifecycle', () => syncPlaylistPlaybackIndicator());
  _busScope.on('ui:play-loading-state', (loading) => {
    _playButtonLoading = loading;
    syncPlaylistPlaybackIndicator();
  });
  _busScope.on('ui:update-play-state', (playing) => {
    if (getState('playback.mode') === 'youtube') {
      syncPlaylistPlaybackIndicator(undefined, playing);
    }
  });
  _busScope.on('state:setup.sessionStarted', (started) => {
    if (started !== true) _followController?.reset();
  });
  _busScope.on('setup:app-entrance', () => {
    if (isDesktopPlaylistLayout()) _followController?.afterRender();
  });
  _busScope.on('i18n:changed', schedulePlaylistUpdate);
  _busScope.on('i18n:changed', syncPlaylistSwitchButton);
  _busScope.on('playlist:items-added', () => _reorderController?.notifyItemsAdded());
  _unsubscribeProRoomUploadRows = subscribeProRoomUploadRows(schedulePlaylistSync);

  _busScope.on('ui:playlist-tab-opened', () => {
    const selection = currentFollowSelection();
    _followController?.revealSelection(selection.queueItemId, selection.subIndex);
    updatePlaylistUI();
    _reorderController?.notifyPlaylistEntered();
  });
  _busScope.on('ui:tab-changed', (tabId) => {
    if (tabId !== 'playlist') {
      dropWaitingEdits();
      _reorderController?.notifyPlaylistHidden();
      if (!playlistIsVisible()) {
        // Narrow layouts park the playlist off-screen, so focus follows the
        // destination tab.
        const destination = Array.from(
          document.querySelectorAll<HTMLElement>('.nav-item[data-tab]'),
        ).find((item) => item.dataset.tab === tabId);
        _removalController?.notifyPlaylistHidden(destination ?? null);
      } else {
        // The wide dashboard keeps the playlist on screen, but moving to
        // another tab still ends deletion mode. A track that starts opens no
        // tab, so this only follows a real navigation.
        _removalController?.cancel();
      }
    }
    _currentJumpController?.refresh();
  });
  _busScope.on('state:network.appRole', (role: unknown) => {
    if (role === 'idle') {
      _followController?.reset();
      _expansionOverrides.clear();
      cancelQueueInteractions();
      _currentJumpController?.refresh();
    }
  });
  updatePlaylistUI();
  log.info('[PlaylistView] Initialized');
}
