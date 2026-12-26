/**
 * Deferred DOM runtime for the manual-sync overlay.
 *
 * The main player controls keep only availability checks and a tiny import
 * facade eager. Input normalization, focus trapping, and editor bindings are
 * needed only after the participant opens this panel.
 */

import { MANUAL_SYNC_OFFSET_LIMIT_MS } from '../core/constants.ts';
import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { IS_ANDROID, IS_IOS } from '../core/platform.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { getCurrentAudioBuffer } from '../player/_state.ts';
import {
  isPlaybackModeFile,
  isPlaybackModeSystemAudio,
  isPlaybackModeYouTube,
} from '../player/ownership.ts';
import { getCurrentQueueItemId } from '../player/queue-model.ts';
import { isFilePipelineBusyForPlay } from '../player/transport.ts';
import { getRoomContext, isActiveStandardRoomCoordinator } from '../rooms/authority.ts';
import { broadcastYouTubeSync, guestRendezvousSync } from '../youtube/sync.ts';
import { isYouTubeStartSyncOwned } from '../youtube/start-ownership.ts';
import {
  holdKeyboardPlacement,
  isInputOutsideComposition,
  normalizeEmptyContentEditable,
  refuseTextFormatting,
  onWindowBack,
  syncOverlayState,
  trackClosingCssTransition,
} from './dom.ts';
import { toAsciiDigits } from './code-digits.ts';
import { isAvailableFocusTarget } from './focus-target.ts';
import { t } from '../i18n/index.ts';
import { showToast } from './toast.ts';

type MainSyncUnavailableReason = 'no-media' | 'not-ready' | 'system-audio';

interface ManualSyncControllerBridge {
  getUnavailableReason(): MainSyncUnavailableReason | null;
  getUnavailableMessage(reason: MainSyncUnavailableReason): string;
  beginRequest(): number;
  finishRequest(token: number): void;
}

let previousFocus: HTMLElement | null = null;
let finishOverlayClose: (() => void) | null = null;
let manualSyncRequest = 0;
const boundOverlays = new WeakSet<HTMLElement>();
const boundEditors = new WeakSet<HTMLElement>();
const editorOffsetModes = new WeakMap<HTMLElement, boolean>();

function getManualSyncOffsetMs(): number {
  const seconds = isPlaybackModeYouTube()
    ? getState('sync.youtubeLocalOffset') || 0
    : getState('sync.localOffset') || 0;
  return Math.max(
    -MANUAL_SYNC_OFFSET_LIMIT_MS,
    Math.min(MANUAL_SYNC_OFFSET_LIMIT_MS, Math.round(seconds * 1000)),
  );
}

function formatManualSyncOffsetMs(ms: number): string {
  return ms > 0 ? `+${ms}` : `${ms}`;
}

function renderEditorValue(editor: HTMLElement, ms = getManualSyncOffsetMs()): void {
  editorOffsetModes.set(editor, isPlaybackModeYouTube());
  editor.textContent = formatManualSyncOffsetMs(ms);
  editor.setAttribute('aria-invalid', 'false');
}

const MANUAL_SYNC_STATUS_TIMER = 'manual-sync-status';
// A new press restarts the wait, so quick presses are read as their last value.
const MANUAL_SYNC_STATUS_DELAY_MS = 400;

function clearOffsetStatus(): void {
  clearManagedTimer(MANUAL_SYNC_STATUS_TIMER);
  const status = document.getElementById('manual-sync-status');
  if (status) status.textContent = '';
}

/** Reads out the value a step button left, which shows only in the field above. */
function announceOffset(): void {
  // Emptied first, so that the same value at the limit is read again.
  clearOffsetStatus();
  setManagedTimer(
    MANUAL_SYNC_STATUS_TIMER,
    () => {
      const status = document.getElementById('manual-sync-status');
      if (status) status.textContent = `${formatManualSyncOffsetMs(getManualSyncOffsetMs())} ms`;
    },
    MANUAL_SYNC_STATUS_DELAY_MS,
  );
}

/** The number's characters as 0-9, "-", "." and ",", without spaces and direction marks. */
function toPlainNumberText(raw: string): string {
  let normalized = raw;
  try {
    normalized = raw.normalize('NFKC');
  } catch {
    // Old embedded engines may not implement every normalization form.
  }
  return toAsciiDigits(normalized)
    .replace(/[\p{Pd}\u2212]/gu, '-')
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, ',')
    .replace(/[\s\p{Cf}]+/gu, '');
}

function sanitizeDraft(raw: string): string {
  // A sign starts a number. Typed after the shown value, which only a desktop
  // selects on open, it starts the new one instead of vanishing.
  const normalized = toPlainNumberText(raw).replace(/^.*\d(?=[+-])/u, '');
  const sign = normalized.startsWith('-') ? '-' : normalized.startsWith('+') ? '+' : '';
  let unsigned = normalized.replace(/[^\d.,]/g, '');
  if (/^\d{1,3}(?:,\d{3})+\./u.test(unsigned)) unsigned = unsigned.replace(/,/g, '');
  // The point stays in the draft: dropped, it would turn 12.5 into 125.
  const whole = unsigned.match(/^\d*/u)![0];
  const point = unsigned.charAt(whole.length);
  const fraction = unsigned.slice(whole.length + 1).replace(/\D/g, '');
  // More digits would run into the clear button and change no millisecond. A
  // comma after up to three digits may group thousands, which takes three.
  const places = point === ',' && whole.length <= 3 ? 3 : 2;
  // Preserve one overflow digit so commit clamps instead of silently turning
  // an out-of-range value into a different in-range value.
  return `${sign}${whole.slice(0, String(MANUAL_SYNC_OFFSET_LIMIT_MS).length + 1)}${point}${fraction.slice(0, places)}`;
}

/** A draft's whole milliseconds, or null when it holds no number. */
function readDraftMs(draft: string): number | null {
  const unsigned = draft.replace(/^[+-]/u, '');
  if (!/\d/u.test(unsigned)) return null;
  // A comma before exactly three digits groups thousands; any other is a point.
  const grouped = /^[1-9]\d{0,2},\d{3}$/u.test(unsigned);
  const ms = Math.round(Number(unsigned.replace(',', grouped ? '' : '.')));
  if (!Number.isFinite(ms)) return null;
  return draft.startsWith('-') && ms ? -ms : ms;
}

/** The one number in pasted text, or null when it holds none or something splits its digits. */
function pastedDraft(raw: string): string | null {
  const plain = toPlainNumberText(raw);
  const [, lead, digits] = /^(\D*)(.*?)\D*$/su.exec(plain)!;
  if (!/^(?:\d+(?:[.,]\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/u.test(digits!)) return null;
  const sign = /[+-](?=[.,]?$)/u.exec(lead!)?.[0] ?? '';
  const point = /^[+-]?[.,]$/u.test(lead!) ? '.' : '';
  return sanitizeDraft(sign + point + digits);
}

function placeCaretAtEnd(editor: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function selectEditorText(editor: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection || !editor.textContent) return;
  const range = document.createRange();
  range.selectNodeContents(editor);
  selection.removeAllRanges();
  selection.addRange(range);
}

function normalizeDraft(editor: HTMLElement): void {
  const draft = sanitizeDraft(editor.textContent || '');
  if ((editor.textContent || '') !== draft) {
    // Dropping a stray character leaves the caret between the same digits.
    const selection = window.getSelection();
    const node = selection?.focusNode;
    let caret = draft.length;
    if (selection && node && editor.contains(node)) {
      const typed = document.createRange();
      typed.selectNodeContents(editor);
      typed.setEnd(node, selection.focusOffset);
      caret = Math.min(caret, sanitizeDraft(typed.toString()).length);
    }
    editor.textContent = draft;
    if (selection && editor.firstChild && caret < draft.length) {
      selection.collapse(editor.firstChild, caret);
    } else {
      placeCaretAtEnd(editor);
    }
  }
  editor.setAttribute('aria-invalid', 'false');
}

function commitEditor(editor: HTMLElement): boolean {
  // File and YouTube offsets are separate device preferences. A host can
  // switch sources while this field is focused; its old draft must not be
  // committed to the new source's offset.
  if (editorOffsetModes.get(editor) !== isPlaybackModeYouTube()) {
    renderEditorValue(editor);
    return true;
  }
  const parsed = readDraftMs(sanitizeDraft(editor.textContent || ''));
  if (parsed === null) {
    editor.setAttribute('aria-invalid', 'true');
    return false;
  }
  const bounded = Math.max(
    -MANUAL_SYNC_OFFSET_LIMIT_MS,
    Math.min(MANUAL_SYNC_OFFSET_LIMIT_MS, parsed),
  );
  const changed = bounded !== getManualSyncOffsetMs();
  renderEditorValue(editor, bounded);
  if (changed) bus.emit('sync:set-manual-offset', bounded);
  return true;
}

function close(cancelPending = true): void {
  // A pending rendezvous/reconciliation must not reopen a panel that was
  // dismissed. A temporary availability hide during its own preparation is
  // different: the same live request may open once its resource is ready.
  if (cancelPending) manualSyncRequest += 1;
  const overlay = document.getElementById('manual-sync-overlay');
  if (!overlay) return;
  const wasShown = overlay.classList.contains('show');
  clearManagedTimer('manual-sync-focus');
  clearOffsetStatus();
  overlay.classList.remove('show');
  if (wasShown) {
    finishOverlayClose?.();
    finishOverlayClose = trackClosingCssTransition(overlay, holdKeyboardPlacement(overlay));
  }
  overlay.setAttribute('aria-hidden', 'true');
  syncOverlayState();

  const returnFocus = previousFocus;
  previousFocus = null;
  if (!wasShown) return;
  const fallback = document.getElementById(
    getState('demo.active') ? 'btn-demo-settings' : 'btn-sync',
  );
  const target = isAvailableFocusTarget(returnFocus) ? returnFocus : fallback;
  if (isAvailableFocusTarget(target)) target.focus();
  else if (
    document.activeElement instanceof HTMLElement &&
    overlay.contains(document.activeElement)
  ) {
    document.activeElement.blur();
  }
}

function handleOverlayKeydown(event: KeyboardEvent): void {
  const overlay = document.getElementById('manual-sync-overlay');
  if (!overlay?.classList.contains('show')) return;
  if (event.key !== 'Tab') return;
  const focusables = Array.from(
    overlay.querySelectorAll<HTMLElement>(
      'button, input, textarea, select, a[href], [contenteditable="true"], [tabindex]',
    ),
  ).filter((element) => element.tabIndex >= 0 && isAvailableFocusTarget(element));
  if (focusables.length === 0) return;
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || !overlay.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (active === last || !overlay.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

function bindEditor(editor: HTMLElement): void {
  if (boundEditors.has(editor)) return;
  boundEditors.add(editor);
  let isComposing = false;
  let skipNextBlurCommit = false;
  let typedBesideZero: 'before' | 'after' | null = null;
  // The shown 0 stands for no offset, so a number typed on either side of it
  // replaces it: "-120" written to its left is not "-1200".
  const noteTypingBesideZero = () => {
    const caret = window.getSelection();
    const beside = editor.textContent === '0' && caret?.isCollapsed;
    typedBesideZero = !beside ? null : caret.anchorOffset === 0 ? 'before' : 'after';
  };
  const dropTypedOverZero = () => {
    const side = typedBesideZero;
    typedBesideZero = null;
    const text = editor.textContent || '';
    if (!side || text.length < 2) return;
    if (side === 'before' ? !text.endsWith('0') : !text.startsWith('0')) return;
    editor.textContent = side === 'before' ? text.slice(0, -1) : text.slice(1);
    placeCaretAtEnd(editor);
  };
  // A sign typed before or inside the shown number starts a new one, and so do
  // digits typed before its sign. After a sign alone the old digits stay but
  // are selected: the next digit replaces them, and Done only flips the sign.
  const startTypedNumber = (data: string | null) => {
    const typed = sanitizeDraft(data || '');
    const selection = window.getSelection();
    const caretNode = selection?.focusNode;
    if (!typed || !selection || !caretNode || !editor.contains(caretNode)) return;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.setStart(caretNode, selection.focusOffset);
    const following = range.toString();
    if (!/^[+-]/u.test(typed) && !/^[+-]/u.test(following)) return;
    const signOnly = typed === '+' || typed === '-';
    const draft = signOnly ? sanitizeDraft(typed + following) : typed;
    if (!signOnly && editor.textContent === draft) return;
    editor.textContent = draft;
    placeCaretAtEnd(editor);
    if (!signOnly || draft === typed) return;
    range.selectNodeContents(editor);
    range.setStart(editor.firstChild!, 1);
    selection.removeAllRanges();
    selection.addRange(range);
  };
  const normalizeTyping = (data: string | null) => {
    dropTypedOverZero();
    startTypedNumber(data);
    normalizeDraft(editor);
  };
  const completeEdit = () => {
    if (commitEditor(editor)) {
      skipNextBlurCommit = true;
      // Finish editing without leaving the open modal's keyboard ownership.
      // Focusing a button also dismisses the software keyboard on mobile.
      const done = document.getElementById('btn-sync-done');
      if (isAvailableFocusTarget(done)) done.focus({ preventScroll: true });
      else editor.blur();
    } else {
      selectEditorText(editor);
    }
  };

  editor.addEventListener('focus', () => {
    editor.dataset.editing = 'true';
    editor.setAttribute('aria-invalid', 'false');
  });
  editor.addEventListener('compositionstart', () => {
    isComposing = true;
    noteTypingBesideZero();
  });
  editor.addEventListener('compositionend', (event) => {
    isComposing = false;
    normalizeTyping(event.data);
  });
  refuseTextFormatting(editor);
  editor.addEventListener('beforeinput', (event) => {
    // No undo or redo in this short number field. It rewrites its own text
    // directly (renderEditorValue on blur, normalizeDraft on input), so native
    // undo and redo would put back text nodes it has already replaced, and
    // normalizeDraft would merge them into another offset: "+120" put back
    // beside a redrawn "+120" became "+12012", committed as 9999 ms. Typing a
    // value, the nudge buttons and Reset stay.
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault();
      return;
    }
    if (
      !isComposing &&
      event.inputType === 'insertText' &&
      event.data &&
      !/[\d+.,-]/u.test(toPlainNumberText(event.data))
    ) {
      event.preventDefault();
      return;
    }
    if (!isComposing) noteTypingBesideZero();
    if (event.inputType !== 'insertParagraph' && event.inputType !== 'insertLineBreak') return;
    event.preventDefault();
    if (!event.isComposing && !isComposing) completeEdit();
  });
  editor.addEventListener('input', (event) => {
    if (isInputOutsideComposition(event)) isComposing = false;
    normalizeEmptyContentEditable(editor, event);
    if (!isComposing) normalizeTyping((event as InputEvent).data);
  });
  editor.addEventListener('paste', (event) => {
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') || '';
    if (!text) return;
    const draft = pastedDraft(text);
    if (draft === null) {
      editor.setAttribute('aria-invalid', 'true');
      return;
    }
    if (typeof document.execCommand === 'function') {
      document.execCommand('insertText', false, draft);
    } else {
      editor.textContent = draft;
      placeCaretAtEnd(editor);
    }
  });
  editor.addEventListener('drop', (event) => event.preventDefault());
  editor.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      if (event.isComposing || event.keyCode === 229 || isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      completeEdit();
      return;
    }
    // An IME keeps its Escape. Any other Escape goes on to dom.ts's one
    // Escape listener and closes the panel as Back and Done do (owner
    // decision 2026-10-28): focus leaves the editor, and the blur below
    // applies the edited value.
    if (event.key !== 'Escape') return;
    if (event.isComposing || event.keyCode === 229 || isComposing) event.stopPropagation();
  });
  editor.addEventListener('blur', () => {
    editor.removeAttribute('data-editing');
    if (skipNextBlurCommit) {
      skipNextBlurCommit = false;
      return;
    }
    if (!commitEditor(editor)) renderEditorValue(editor);
  });
}

function bindOverlay(): void {
  const overlay = document.getElementById('manual-sync-overlay');
  if (overlay && !boundOverlays.has(overlay)) {
    boundOverlays.add(overlay);
    overlay.addEventListener('keydown', handleOverlayKeydown);
    overlay.addEventListener('click', (event) => {
      if (!overlay.classList.contains('show')) return;
      if (event.target instanceof Element && event.target.closest('.sync-nudge-btn')) {
        announceOffset();
      }
    });
    onWindowBack(overlay, () => {
      if (!overlay.classList.contains('show')) return false;
      close();
      return true;
    });
  }
  const editor = document.getElementById('manual-sync-value');
  if (editor?.getAttribute('contenteditable') === 'true') bindEditor(editor);
}

export function canUseManualSyncPanelRuntime(): boolean {
  if (isPlaybackModeSystemAudio()) return false;
  // Demo sync stays available while its next file is being prepared. The
  // editor writes the same device offset used outside the demo.
  if (getState('demo.active')) return true;
  const hostConn = getState('network.hostConn');
  const room = getRoomContext();
  const isProRoom = room.kind === 'pro';
  if (!hostConn?.open && !isProRoom && !isActiveStandardRoomCoordinator()) return false;
  if (isPlaybackModeYouTube()) return !isYouTubeStartSyncOwned();
  return isPlaybackModeFile() && !!getCurrentAudioBuffer();
}

function open(fromDemo = false): boolean {
  if (fromDemo && !getState('demo.active')) return false;
  if (!canUseManualSyncPanelRuntime()) return false;
  const overlay = document.getElementById('manual-sync-overlay');
  if (!overlay) return false;
  finishOverlayClose?.();
  finishOverlayClose = null;
  overlay.classList.toggle('demo-settings-open', fromDemo);
  const nudgeRow = overlay.querySelector<HTMLElement>('.sync-nudge-row');
  if (nudgeRow) nudgeRow.hidden = false;
  const panel = overlay.querySelector<HTMLElement>('[role="dialog"]');
  const labelKey = 'common.sync';
  panel?.setAttribute('aria-label', t(labelKey));
  panel?.setAttribute('data-i18n-aria-label', labelKey);
  bindOverlay();
  refreshManualSyncOverlayRuntime();
  if (!overlay.classList.contains('show')) {
    previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : document.getElementById('btn-sync');
  }
  overlay.classList.add('show');
  overlay.setAttribute('aria-hidden', 'false');
  syncOverlayState('manual-sync-overlay');
  const editor = document.getElementById('manual-sync-value');
  if (!IS_IOS && !IS_ANDROID && isAvailableFocusTarget(editor)) {
    // The modal stack may already have focused this editor. Select explicitly
    // on open, without a deferred focus handler overwriting later pointer carets.
    editor.focus({ preventScroll: true });
    selectEditorText(editor);
    return true;
  }
  // Keep the existing mobile entry point from requesting the software keyboard.
  setManagedTimer(
    'manual-sync-focus',
    () => {
      if (overlay.classList.contains('show')) document.getElementById('btn-sync-done')?.focus();
    },
    0,
  );
  return true;
}

/** Opens the panel after an automatic sync and says that one was just tried. */
function openAfterAutomaticSync(): void {
  if (!open()) return;
  showToast(t('toast.yt_manual_sync_prompt'), {
    clearOf: document.querySelector<HTMLElement>('#manual-sync-overlay [role="dialog"]'),
  });
}

export function openDemoSyncRuntime(): void {
  manualSyncRequest += 1;
  open(true);
}

/** The button shows its syncing state until the running guest rendezvous ends. */
function showGuestRendezvousPending(bridge: ManualSyncControllerBridge): void {
  const requestToken = bridge.beginRequest();
  const stop = bus.on('youtube:sync-loading', (loading, owner) => {
    // An ending without an owner is a teardown of all of them.
    if (loading || (owner && owner !== 'rendezvous')) return;
    stop();
    bridge.finishRequest(requestToken);
  });
}

/** Execute the full Sync-button branch only after its interaction chunk loads. */
export function handleMainSyncButtonRuntime(bridge: ManualSyncControllerBridge): void {
  const unavailableReason = bridge.getUnavailableReason();
  if (unavailableReason) {
    close();
    showToast(bridge.getUnavailableMessage(unavailableReason));
    return;
  }
  if (isPlaybackModeSystemAudio()) {
    showToast(t('toast.sync_not_in_system_audio'));
    return;
  }
  if (isPlaybackModeYouTube() && isYouTubeStartSyncOwned()) {
    close();
    showToast(t('toast.sync_not_ready'));
    return;
  }

  const hostConn = getState('network.hostConn');
  const room = getRoomContext();
  const mode = getState('playback.mode');
  const queueItemId = getCurrentQueueItemId();
  const request = ++manualSyncRequest;
  const isCurrentRequest = (): boolean => {
    const currentRoom = getRoomContext();
    return (
      request === manualSyncRequest &&
      currentRoom.kind === room.kind &&
      currentRoom.roomId === room.roomId &&
      currentRoom.epoch === room.epoch &&
      getState('network.hostConn') === hostConn &&
      getState('playback.mode') === mode &&
      getCurrentQueueItemId() === queueItemId
    );
  };
  const isProRoom = room.kind === 'pro';
  if (!hostConn && !isPlaybackModeFile() && !isPlaybackModeYouTube()) {
    showToast(t('toast.sync_no_media'));
    return;
  }

  if (isProRoom) {
    const requestToken = bridge.beginRequest();
    void import('../pro-room/runtime.ts')
      .then(({ requestActiveProRoomPlaybackReconciliation }) =>
        isCurrentRequest() ? requestActiveProRoomPlaybackReconciliation() : false,
      )
      .then((reconciled) => {
        if (!isCurrentRequest()) return;
        if (!reconciled) {
          showToast(t('toast.sync_not_ready'));
          return;
        }
        openAfterAutomaticSync();
      })
      .catch((error) => {
        if (!isCurrentRequest()) return;
        log.warn('[PRO Playback] Manual synchronization failed', error);
        showToast(t('toast.sync_not_ready'));
      })
      .finally(() => bridge.finishRequest(requestToken));
    return;
  }

  if (isPlaybackModeYouTube()) {
    if (!hostConn) {
      broadcastYouTubeSync(true);
      open();
      return;
    }
    if (!hostConn.open) {
      showToast(t('toast.sync_not_ready'));
      return;
    }
    const openAfterSync = (): void => {
      if (!isCurrentRequest()) return;
      openAfterAutomaticSync();
    };
    const result = guestRendezvousSync({
      suppressProgressToast: true,
      releaseLocalPause: true,
      onComplete: openAfterSync,
    });
    if (result.status === 'started' || result.alignment === 'running') {
      showGuestRendezvousPending(bridge);
    } else if (result.alignment === 'recent') {
      // Just aligned: the cooldown refuses another attempt, not the panel.
      openAfterSync();
    } else if (result.status === 'busy') {
      showToast(t('toast.sync_not_ready'));
    }
    return;
  }

  if (!hostConn) {
    if (isFilePipelineBusyForPlay() || !getCurrentQueueItemId() || !getCurrentAudioBuffer()) {
      showToast(t('toast.sync_not_ready'));
      return;
    }
    open();
    return;
  }
  if (!hostConn.open) {
    showToast(t('toast.sync_not_ready'));
    return;
  }
  if (!canUseManualSyncPanelRuntime()) {
    open();
    return;
  }
  bus.emit('sync:force-resync');
  openAfterAutomaticSync();
}

export function closeManualSyncOverlayRuntime(cancelPending = true): void {
  close(cancelPending);
}

export function refreshManualSyncOverlayRuntime(): void {
  const editor = document.getElementById('manual-sync-value');
  if (!editor) return;
  const offsetModeChanged = editorOffsetModes.get(editor) !== isPlaybackModeYouTube();
  if (offsetModeChanged || editor.dataset.editing !== 'true') {
    renderEditorValue(editor);
    if (offsetModeChanged && document.activeElement === editor) selectEditorText(editor);
  }
}
