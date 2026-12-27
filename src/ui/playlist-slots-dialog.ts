/**
 * MUSIXQUARE — Playlist switcher and track move dialogs
 *
 * Both reuse the language picker's dialog, list and row components. The
 * switcher marks the active playlist with the picker's check and grey row;
 * confirming another playlist switches the whole room to it, and Cancel on
 * the left leaves without switching. A guest who may not switch sees the
 * same list to read, under the reason, with OK alone to close it. The move dialog
 * lists the other playlists with the playlist's minus/check multi-select and
 * copies or moves the selected tracks there. Loaded once the room has
 * playlists, or at the press when that load is not done yet.
 */

import { setPressedState } from '../core/aria-state.ts';
import { bus } from '../core/events.ts';
import { PLAYLIST_SLOT_COUNT } from '../core/constants.ts';
import { getState } from '../core/state.ts';
import { getDisplayedLanguage, t, type LanguageCode } from '../i18n/index.ts';
import { switchPlaylist, transferTracks } from '../player/playlist.ts';
import { getQueueItemById } from '../player/queue-model.ts';
import { hasRoomCapability } from '../rooms/authority.ts';
import {
  roomCapabilityFeedbackMessage,
  roomCapabilityFeedbackTip,
} from '../rooms/permission-feedback.ts';
import type { PlaylistSlotSummary, PlaylistTransferMode, QueueItemId } from '../types/index.ts';
import { setControlUnavailable } from './control-hint.ts';
import {
  finishOverlayExit,
  getUiElement,
  onWindowBack,
  startOverlayExit,
  syncOverlayState,
  trackOverlayExit,
} from './dom.ts';
import { renderPlaylistSlotName } from './playlist-slot-names.ts';
import { trackScrollEdges, updateScrollEdges } from './scroll-edges.ts';
import { createSelectionCheckSvg, SELECTION_TOGGLE_PATHS } from './selection-mark.ts';
import { showToast } from './toast.ts';

const SLOTS_OVERLAY_ID = 'playlist-slots-overlay';
const SLOTS_MESSAGE_ID = 'playlist-slots-message';
const TRANSFER_OVERLAY_ID = 'playlist-transfer-overlay';

let _pendingSlot = 0;
/** The person picked a row; until then the choice follows the room. */
let _slotPicked = false;
let _transferIds: readonly QueueItemId[] = [];
/** The playlist the tracks to move come from; another switch ends the dialog. */
let _transferSource = 0;
let _transferTargets = new Set<number>();
let _onTransferred: (() => void) | null = null;
let _previousFocus: HTMLElement | null = null;
let _bound = false;

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB'];
const CYRILLIC_BYTE_UNITS = ['Б', 'КБ', 'МБ', 'ГБ'];
/** Languages whose limit messages write the units in letters of their own. */
const LOCAL_BYTE_UNITS: Partial<Record<LanguageCode, readonly string[]>> = {
  fr: ['o', 'ko', 'Mo', 'Go'],
  ru: CYRILLIC_BYTE_UNITS,
  uk: CYRILLIC_BYTE_UNITS,
};
/** Languages whose limit messages write "200MB" without a space. */
const UNSPACED_BYTE_LANGUAGES: ReadonlySet<LanguageCode> = new Set(['ko', 'ja']);

/**
 * "12.3 MB" with the reader's decimal mark and the digits of the count beside
 * it, spelled as in the limit messages of that language. As there, 1 GB is
 * 1024 MB, so the 1 GB limit of a room stays a round number.
 */
function formatPlaylistBytes(bytes: number): string {
  const language = getDisplayedLanguage();
  const units = LOCAL_BYTE_UNITS[language] ?? BYTE_UNITS;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const number = new Intl.NumberFormat(language, {
    numberingSystem: 'latn',
    maximumFractionDigits: unit === 0 || value >= 100 ? 0 : 1,
  }).format(value);
  return `${number}${UNSPACED_BYTE_LANGUAGES.has(language) ? '' : ' '}${units[unit]}`;
}

/** Figures with units read left to right in a right-to-left line too. */
function leftToRight(figures: string): string {
  return `\u2066${figures}\u2069`;
}

function slotDetail(summary: PlaylistSlotSummary | undefined): string {
  const count = summary?.count ?? 0;
  const tracks = t('playlist.slot_tracks', { count });
  return summary?.bytes != null
    ? `${tracks} · ${leftToRight(formatPlaylistBytes(summary.bytes))}`
    : tracks;
}

function createSlotRow(slot: number, trailing: 'check' | 'select'): HTMLButtonElement {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'language-option playlist-slot-option';
  row.dataset.slot = String(slot);
  row.setAttribute('aria-pressed', 'false');

  const label = document.createElement('span');
  label.className = 'language-option-label';
  const name = document.createElement('span');
  name.className = 'language-option-native playlist-slot-name';
  renderPlaylistSlotName(name, slot);
  const detail = document.createElement('span');
  detail.className = 'language-option-english';
  label.append(name, detail);

  const mark = document.createElement('span');
  mark.className =
    trailing === 'check'
      ? 'language-option-check'
      : 'language-option-check playlist-slot-select-mark';
  mark.setAttribute('aria-hidden', 'true');
  if (trailing === 'check') mark.appendChild(createSelectionCheckSvg());
  else mark.innerHTML = `<svg viewBox="0 0 24 24">${SELECTION_TOGGLE_PATHS}</svg>`;
  row.append(label, mark);
  return row;
}

/**
 * Show `slots` as the rows of `list`. Rows of an open dialog stay and only
 * their details change, so keyboard focus and a press on the way stay on them.
 */
function renderSlotRows(
  list: HTMLElement,
  slots: readonly number[],
  trailing: 'check' | 'select',
  onPress: (slot: number) => void,
): HTMLButtonElement[] {
  let rows = [...list.querySelectorAll<HTMLButtonElement>('.playlist-slot-option')];
  if (rows.map((row) => row.dataset.slot).join() !== slots.join()) {
    rows = slots.map((slot) => {
      const row = createSlotRow(slot, trailing);
      row.addEventListener('click', () => onPress(slot));
      return row;
    });
    list.replaceChildren(...rows);
  }
  rows.forEach((row, index) => {
    const detail = row.querySelector('.language-option-english');
    const text = slotDetail(getState('playlist.slots')?.slots[slots[index]!]);
    if (detail && detail.textContent !== text) detail.textContent = text;
  });
  return rows;
}

function openOverlay(id: string, focusTarget: HTMLElement | null): void {
  const overlay = getUiElement(id);
  if (!overlay) return;
  // A close still playing its exit ends first; the entrance starts over.
  finishOverlayExit(overlay);
  _previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  overlay.classList.add('show');
  overlay.setAttribute('aria-hidden', 'false');
  syncOverlayState(id as Parameters<typeof syncOverlayState>[0]);
  // A short screen shows part of the list: start at its top, with the fades
  // that say there is more.
  const list = overlay.querySelector<HTMLElement>('.language-list');
  if (list) {
    list.scrollTop = 0;
    updateScrollEdges(list);
  }
  // A dialog closed before this runs keeps focus where its close put it.
  window.setTimeout(() => {
    if (overlay.classList.contains('show')) focusTarget?.focus();
  }, 0);
}

function closeOverlay(id: string): void {
  const overlay = getUiElement(id);
  // A shown dialog plays its exit; nothing in it changes meanwhile.
  if (!overlay || !startOverlayExit(overlay)) return;
  overlay.setAttribute('aria-hidden', 'true');
  syncOverlayState();
  trackOverlayExit(overlay);
  const previous = _previousFocus;
  _previousFocus = null;
  if (previous?.isConnected) previous.focus();
}

// ─── Switcher ─────────────────────────────────────────────────────

function pickSlot(slot: number): void {
  // The dialog's message says why; a toast would cover its button.
  if (!hasRoomCapability('queue.mutate')) return;
  _pendingSlot = slot;
  _slotPicked = true;
  renderSlots();
}

function renderSlots(): void {
  const list = getUiElement('playlist-slots-list');
  if (!list) return;
  const canSwitch = hasRoomCapability('queue.mutate');
  if (!canSwitch) _slotPicked = false;
  if (!_slotPicked) _pendingSlot = getState('playlist.slots')?.activeSlot ?? 0;
  const slots = Array.from({ length: PLAYLIST_SLOT_COUNT }, (_, slot) => slot);
  const reason = canSwitch ? null : roomCapabilityFeedbackTip('queue.mutate');
  renderSlotRows(list, slots, 'check', pickSlot).forEach((row, slot) => {
    setPressedState(row, slot === _pendingSlot);
    setControlUnavailable(row, slot === _pendingSlot ? null : reason);
    // A screen reader hears the reason on each row it reaches or presses.
    if (reason !== null && slot !== _pendingSlot) {
      row.setAttribute('aria-describedby', SLOTS_MESSAGE_ID);
    } else row.removeAttribute('aria-describedby');
  });
  const message = getUiElement(SLOTS_MESSAGE_ID);
  if (message) {
    message.classList.toggle('is-reason', !canSwitch);
    message.textContent = canSwitch
      ? t('playlist.slots_subtitle')
      : roomCapabilityFeedbackMessage('queue.mutate');
  }
  const cancel = getUiElement('btn-playlist-slots-cancel');
  if (cancel) cancel.hidden = !canSwitch;
  renderStorageUsage();
}

function renderStorageUsage(): void {
  const usage = getUiElement('playlist-storage-usage');
  const storage = getState('playlist.storageUsage');
  if (usage) {
    usage.hidden = !storage;
    usage.textContent = storage
      ? leftToRight(
          `${formatPlaylistBytes(storage.usedBytes)} / ${formatPlaylistBytes(storage.limitBytes)}`,
        )
      : '';
  }
}

function confirmSlots(): void {
  const active = getState('playlist.slots')?.activeSlot ?? 0;
  closeOverlay(SLOTS_OVERLAY_ID);
  if (_slotPicked && _pendingSlot !== active) switchPlaylist(_pendingSlot);
}

export function openPlaylistSlotsDialog(): void {
  bindDialogs();
  _slotPicked = false;
  getUiElement('playlist-slots-list')?.replaceChildren();
  renderSlots();
  openOverlay(
    SLOTS_OVERLAY_ID,
    getUiElement('playlist-slots-list')?.querySelector<HTMLElement>(
      '.playlist-slot-option.active',
    ) ?? null,
  );
}

// ─── Move tracks ──────────────────────────────────────────────────

function syncTransferActions(): void {
  const empty = _transferTargets.size === 0;
  for (const id of ['btn-playlist-transfer-copy', 'btn-playlist-transfer-move']) {
    const button = getUiElement<HTMLButtonElement>(id);
    if (button) button.disabled = empty;
  }
}

function renderTransfer(): void {
  const title = getUiElement('playlist-transfer-title');
  if (title) title.textContent = t('playlist.move_title', { count: _transferIds.length });
  const list = getUiElement('playlist-transfer-list');
  if (!list) return;
  const slots = Array.from({ length: PLAYLIST_SLOT_COUNT }, (_, slot) => slot).filter(
    (slot) => slot !== _transferSource,
  );
  renderSlotRows(list, slots, 'select', (slot) => {
    if (!_transferTargets.delete(slot)) _transferTargets.add(slot);
    renderTransfer();
  }).forEach((row, index) => setPressedState(row, _transferTargets.has(slots[index]!)));
  syncTransferActions();
}

/** The picked tracks are gone, so there is nothing left to copy or move. */
function closeStaleTransfer(): void {
  closeOverlay(TRANSFER_OVERLAY_ID);
  // Leaving the room or losing edit authority ends it too, without a retry.
  if (hasRoomCapability('queue.mutate')) showToast(t('playlist.mutation_retry'));
}

/** Another device can delete picked tracks while the dialog is open. */
function dropDeletedTransferTracks(): void {
  const remaining = _transferIds.filter((queueItemId) => getQueueItemById(queueItemId));
  if (remaining.length === _transferIds.length) return;
  _transferIds = remaining;
  if (remaining.length === 0) closeStaleTransfer();
  else renderTransfer();
}

function runTransfer(mode: PlaylistTransferMode): void {
  if (_transferTargets.size === 0) return;
  if ((getState('playlist.slots')?.activeSlot ?? 0) !== _transferSource) {
    closeStaleTransfer();
    return;
  }
  // Closed first, so the tracks a move takes away do not read as deleted.
  closeOverlay(TRANSFER_OVERLAY_ID);
  const done = transferTracks(_transferIds, [..._transferTargets], mode);
  if (done) _onTransferred?.();
}

/** Open "Move N tracks" for active-playlist tracks; `onTransferred` ends edit mode. */
export function openPlaylistTransferDialog(
  queueItemIds: readonly QueueItemId[],
  onTransferred: () => void,
): void {
  bindDialogs();
  _transferIds = [...queueItemIds];
  _transferSource = getState('playlist.slots')?.activeSlot ?? 0;
  _transferTargets = new Set();
  _onTransferred = onTransferred;
  getUiElement('playlist-transfer-list')?.replaceChildren();
  renderTransfer();
  openOverlay(
    TRANSFER_OVERLAY_ID,
    getUiElement('playlist-transfer-list')?.querySelector<HTMLElement>('.playlist-slot-option') ??
      null,
  );
}

function bindDialogs(): void {
  if (_bound) return;
  _bound = true;
  getUiElement('btn-playlist-slots-done')?.addEventListener('click', confirmSlots);
  // The visible exit (owner policy 2026-10-28): like Back and Escape, it
  // closes without switching; the next opening starts from the active slot.
  getUiElement('btn-playlist-slots-cancel')?.addEventListener('click', () =>
    closeOverlay(SLOTS_OVERLAY_ID),
  );
  getUiElement('btn-playlist-transfer-copy')?.addEventListener('click', () => runTransfer('copy'));
  getUiElement('btn-playlist-transfer-move')?.addEventListener('click', () => runTransfer('move'));
  getUiElement('btn-playlist-transfer-close')?.addEventListener('click', () =>
    closeOverlay(TRANSFER_OVERLAY_ID),
  );
  for (const id of [SLOTS_OVERLAY_ID, TRANSFER_OVERLAY_ID]) {
    const overlay = getUiElement(id);
    if (!overlay) continue;
    const list = overlay.querySelector<HTMLElement>('.language-list');
    if (list) trackScrollEdges(list);
    // Back and Escape close without switching or transferring.
    onWindowBack(overlay, () => {
      if (!overlay.classList.contains('show')) return false;
      closeOverlay(id);
      return true;
    });
  }
  // The host's demo covers the main screen; a dialog left open would stay above
  // it and could still switch or move the room's tracks.
  bus.on('state:demo.active', () => {
    if (!getState('demo.active')) return;
    closeOverlay(SLOTS_OVERLAY_ID);
    closeOverlay(TRANSFER_OVERLAY_ID);
  });
  // Another device can switch or fill playlists while a dialog is open.
  bus.on('state:playlist.slots', () => {
    const slots = getState('playlist.slots');
    if (!slots) {
      closeOverlay(SLOTS_OVERLAY_ID);
      closeOverlay(TRANSFER_OVERLAY_ID);
      return;
    }
    if (getUiElement(SLOTS_OVERLAY_ID)?.classList.contains('show')) renderSlots();
    if (getUiElement(TRANSFER_OVERLAY_ID)?.classList.contains('show')) {
      // The selected tracks belong to the playlist that was active; once the
      // room switches away from it there is nothing left to move.
      if (slots.activeSlot !== _transferSource) closeStaleTransfer();
      else renderTransfer();
    }
  });
  bus.on('state:playlist.items', () => {
    if (getUiElement(TRANSFER_OVERLAY_ID)?.classList.contains('show')) dropDeletedTransferTracks();
  });
  // The room publishes its storage use after the playlists; only the line follows it.
  bus.on('state:playlist.storageUsage', () => {
    if (getUiElement(SLOTS_OVERLAY_ID)?.classList.contains('show')) renderStorageUsage();
  });
  // The right to switch can change as well.
  const refreshSlots = (): void => {
    if (getUiElement(SLOTS_OVERLAY_ID)?.classList.contains('show')) renderSlots();
  };
  bus.on('state:room.context', refreshSlots);
  bus.on('state:network.isOperator', refreshSlots);
  bus.on('state:network.standardRoomCapabilities', refreshSlots);
  // An answer that takes no right away changes none of these, yet the reason
  // is no longer that the right is being checked.
  bus.on('network:role-badge-update', refreshSlots);
  // The markup names the message's usual text, which a new language puts back.
  bus.on('i18n:changed', refreshSlots);
}
