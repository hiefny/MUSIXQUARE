/**
 * MUSIXQUARE — Chat UI Shell
 *
 * Owns: chat drawer (open/close, swipe-to-dismiss), preview text and unread
 * badge, sendChatMessage (input + command intercept + freeze/slowmode/filter
 * checks), command autocomplete ghost text, and init wiring. DOM rendering
 * primitives live in chat-render.ts; incoming protocol handlers live in
 * chat/protocol.ts.
 */

import { log } from '../core/log.ts';
import { DESKTOP_LAYOUT_QUERY } from '../core/layout-breakpoints.ts';
import { bus, createBusScope } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { MSG, PEER_NAME_PREFIX, MAX_MSG_LENGTH } from '../core/constants.ts';
import { setManagedTimer, clearManagedTimer } from '../core/timers.ts';
import { markClock, msSinceMark, type ClockMark } from '../core/clock-mark.ts';
import { setElementInertForOwner } from '../core/inert-ownership.ts';
import { sendToHost } from '../network/peer.ts';
import { refuseHostCommand } from '../network/host-presence.ts';
import { t } from '../i18n/index.ts';
import {
  parseCommand,
  executeCommand,
  shouldBroadcastCommand,
  isNoticeCommand,
  isWhisperCommand,
  getAvailableCommands,
  getCommandArgHint,
  runNoticeOffCommand,
} from '../chat/commands.ts';
import { normalizeCommandHead } from '../chat/command-syntax.ts';
import { createProRoomIdempotencyKey } from '../pro-room/idempotency.ts';
import { sendProRoomRealtime } from '../pro-room/realtime-sender.ts';
import { getRoomContext, hasRoomCapability } from '../rooms/authority.ts';
import { filterProfanity } from '../chat/profanity.ts';
import {
  CHAT_LIMIT_FLASH_HOLD_MS,
  CHAT_LIMIT_WARN_START,
  fitToMessageLength,
} from '../chat/message-length.ts';
import {
  chatSendWaitSeconds,
  withdrawLatestPinnedNotice,
  noteChatSentToHost,
  registerChatProtocolHandlers,
} from '../chat/protocol.ts';
import { hasVisibleTextContent } from '../../cloudflare/display-name-policy.ts';
import type { EventMap } from '../types/index.ts';
import {
  addChatMessage,
  addSystemChatMessage,
  addNoticeChatMessage,
  clearPinnedNotice,
  clearRoomPinnedNotice,
  dismissPinnedNotice,
  showPinnedNotice,
  formatChatDisplayName,
  isContainerAtBottom,
  keepFocusInChatDrawer,
  refreshPinnedNoticeLabel,
  WHISPER_NAME_TOKEN,
} from './chat-render.ts';
import { seekFromTimeLink } from './seekbar.ts';
import { showToast } from './toast.ts';
import { bindScreensaverOpener } from './screensaver-entry.ts';
import {
  beginBackSurfaceTransition,
  cycleFocusWithin,
  getFocusableWithin,
  getUiElement,
  normalizeEmptyContentEditable,
  onWindowBack,
  refuseTextFormatting,
} from './dom.ts';
import { setControlUnavailable } from './control-hint.ts';
import { applyUserTextFontFallback } from './user-text-font.ts';
import { setTextInPlace } from './text-in-place.ts';
import {
  canCollapseChatDrawerFullToHalf,
  canExpandChatDrawer,
  canUseChatDrawerHalfDetent,
  getChatDrawerFullDismissThreshold,
  getInitialChatDrawerDetent,
  resolveChatDrawerRelease,
  type ChatDrawerDetent,
  type ChatDrawerViewportContext,
} from './chat-drawer-detents.ts';
import { scrollToWithPreferredMotion } from './scroll-motion.ts';
import { initChatCopyGestures } from './chat-copy.ts';
import { setVisualizerCover } from './visualizer-visibility.ts';

// ─── Chat State ──────────────────────────────────────────────────

/** The red flash after a limit hit, and the pause before the limit is announced. */
const CHAT_LIMIT_FLASH_TIMER = 'chat-limit-flash';

let _unreadCount = 0;
/** The part of the unread count that came while another tab was open. */
let _unreadOffMainTab = 0;
/**
 * Whether the person is at the newest message. Only scrolling up ends it. The
 * list also loses height on its own (a pinned notice, a growing composer, a
 * shorter window), and that alone is no wish to read older messages.
 */
let _chatFollowsNewest = true;
/** Messages from others that arrived below while the person reads older ones. */
let _missedBelowCount = 0;
/** Re-reads where the message list stands, wired by initChat. */
let _refreshChatFollow: (() => void) | null = null;
let _chatDrawerState: 'closed' | ChatDrawerDetent = 'closed';
let _chatDrawerReturnFocus: HTMLElement | null = null;

function isChatDrawerOpen(): boolean {
  return _chatDrawerState !== 'closed';
}

// ─── Helpers ─────────────────────────────────────────────────────

function _getChatLabelBase(): string {
  const hostConn = getState('network.hostConn');
  const myDeviceLabel = getState('network.myDeviceLabel') || '';
  const label = myDeviceLabel.trim();

  if (!hostConn) {
    // Host: use custom label if set, otherwise raw 'HOST' (matches device list)
    return label || 'HOST';
  }

  // Any other label is a nickname. 'HOST' is only what the page starts with.
  return !label || label === 'HOST' ? PEER_NAME_PREFIX : label;
}

// ─── Chat Preview ────────────────────────────────────────────────

interface ChatPreview {
  sender: string;
  text: string;
  kind: EventMap['chat:message-rendered'][3];
}

/** The newest message, whisper or room notice; null shows the starter text. */
let _messagePreview: ChatPreview | null = null;
/** The newest join or leave, shown until a message replaces it. */
let _presencePreview: {
  i18nKey: EventMap['chat:presence-changed'][0];
  name: string;
} | null = null;
/**
 * The room notice that can still be taken down: the preview it replaced, and
 * the counts it still takes part in.
 */
let _roomNotice: {
  preview: ChatPreview;
  before: ChatPreview | null;
  unread: boolean;
  offMainTab: boolean;
} | null = null;
/**
 * The service notice that can still be withdrawn. Its preview shows until a
 * newer message arrives, and the marks say which counts it still takes part in.
 */
let _serviceNotice: {
  id: string;
  preview: ChatPreview | null;
  unread: boolean;
  offMainTab: boolean;
} | null = null;

/** The words before and after the sender's name. */
function chatPreviewLabel({ sender, kind }: ChatPreview): [string, string] {
  if (kind === 'whisper-to' || kind === 'whisper-from') {
    const key = kind === 'whisper-to' ? 'chat.preview_whisper_to' : 'chat.preview_whisper_from';
    const [before = '', after = ''] = t(key, { name: WHISPER_NAME_TOKEN }).split(
      WHISPER_NAME_TOKEN,
    );
    return [before, after];
  }
  if (kind !== 'notice') return ['', ''];
  const prefix = t('chat.cmd_notice_prefix');
  return [sender ? `${prefix} · ` : prefix, ''];
}

/** The line as one text. The name and the message keep their own direction. */
function chatPreviewLine(preview: ChatPreview): string {
  const [before, after] = chatPreviewLabel(preview);
  const name = preview.sender ? `\u2068${preview.sender}\u2069` : '';
  return `${before}${name}${after}: \u2068${preview.text}\u2069`;
}

const NOTICE_STATUS_TIMER = 'chat-notice-status';
// Long enough for a screen reader to take the text. It is gone after that, so
// that it is not met again in the page and the same words can be read again.
const NOTICE_STATUS_HOLD_MS = 5000;

/**
 * Notices are not rows of the message log, which screen readers follow, so a
 * new one is spoken once from a hidden status. The one in the drawer is not
 * heard while the phone sheet is closed; the one beside it is not while the
 * sheet is open, which is modal.
 */
function announceNotice(preview: ChatPreview): void {
  const inside = getUiElement('chat-notice-status');
  const outside = getUiElement('chat-notice-status-closed');
  const status = isChatDrawerOpen() || _isDesktop.matches ? inside : outside;
  const clear = () => {
    if (inside) inside.textContent = '';
    if (outside) outside.textContent = '';
  };
  clear();
  if (!status) return;
  status.textContent = chatPreviewLine(preview);
  setManagedTimer(NOTICE_STATUS_TIMER, clear, NOTICE_STATUS_HOLD_MS);
}

function renderChatPreview(): void {
  const previewText = getUiElement('chat-preview-btn')?.querySelector('.chat-preview-text');
  if (!(previewText instanceof HTMLElement)) return;

  if (_presencePreview && !_serviceNotice?.preview) {
    const { i18nKey, name } = _presencePreview;
    previewText.removeAttribute('data-i18n');
    // In a part of its own, like a message: the line ends a part in an ellipsis.
    const line = document.createElement('span');
    line.className = 'chat-preview-message';
    line.textContent = t(i18nKey, { name: `\u2068${name}\u2069` });
    previewText.replaceChildren(line);
    applyUserTextFontFallback(previewText, name);
    return;
  }
  const preview = _serviceNotice?.preview ?? _messagePreview;
  if (!preview) {
    // Only the starter text follows the language through its translation key.
    previewText.setAttribute('data-i18n', 'chat.start');
    previewText.textContent = t('chat.start');
    applyUserTextFontFallback(previewText, '');
    return;
  }
  previewText.removeAttribute('data-i18n');
  // The name and the message keep their own direction, and each ends in its own
  // ellipsis: a long label must not push the message off the line.
  const [before, after] = chatPreviewLabel(preview);
  const name = document.createElement('span');
  name.className = 'chat-preview-name';
  name.dir = 'auto';
  name.textContent = preview.sender;
  const label = document.createElement('span');
  label.className = 'chat-preview-label';
  label.append(before, name, `${after}:`);
  const message = document.createElement('span');
  message.className = 'chat-preview-message';
  message.dir = 'auto';
  message.textContent = preview.text;
  previewText.replaceChildren(label, ' ', message);
  applyUserTextFontFallback(previewText, `${preview.sender}: ${preview.text}`);
}

function isMainTabOpen(): boolean {
  const tab = getUiElement('tab-play');
  return !tab || tab.classList.contains('active');
}

/** The unread badge on the main tab, and the dot that stands for it on the others. */
function renderUnread(): void {
  const badge = getUiElement('chat-preview-badge');
  if (badge) {
    badge.textContent = _unreadCount > 9 ? '9+' : String(_unreadCount);
    badge.classList.toggle('show', _unreadCount > 0);
  }
  renderChatButtonName();

  const tabButton = getUiElement('nav-play');
  if (!tabButton) return;
  const hasDot = _unreadOffMainTab > 0;
  if (tabButton.classList.contains('has-unread') === hasDot) return;
  tabButton.classList.toggle('has-unread', hasDot);
  const nameKey = hasDot ? 'nav.home_new_chat' : 'nav.home';
  tabButton.setAttribute('data-i18n-aria-label', nameKey);
  tabButton.setAttribute('aria-label', t(nameKey));
}

/** The button's name replaces the badge inside it, so it carries the count. */
function renderChatButtonName(): void {
  const button = getUiElement('chat-preview-btn');
  if (!button) return;
  if (_unreadCount > 0) {
    // The translation key would put back the name without the count.
    button.removeAttribute('data-i18n-aria-label');
    button.setAttribute('aria-label', t('chat.open_unread', { count: _unreadCount }));
  } else {
    button.setAttribute('data-i18n-aria-label', 'chat.open');
    button.setAttribute('aria-label', t('chat.open'));
  }
}

/** Counts a message unless the chat is on screen, where it has been seen. */
function incrementUnread(): boolean {
  if (isChatDrawerOpen() || _isDesktop.matches) return false;
  _unreadCount++;
  if (!isMainTabOpen()) _unreadOffMainTab++;
  renderUnread();
  return true;
}

function resetUnread(): void {
  _unreadCount = 0;
  if (_serviceNotice) _serviceNotice.unread = false;
  if (_roomNotice) _roomNotice.unread = false;
  markUnreadSeenOnMainTab();
}

/** The open main tab shows the badge, so the dot waits for something newer. */
function markUnreadSeenOnMainTab(): void {
  _unreadOffMainTab = 0;
  if (_serviceNotice) _serviceNotice.offMainTab = false;
  if (_roomNotice) _roomNotice.offMainTab = false;
  renderUnread();
}

/** Takes the service notice out of the preview and the counts it is still in. */
function dropServiceNotice(): void {
  if (!_serviceNotice) return;
  if (_serviceNotice.unread) _unreadCount--;
  if (_serviceNotice.offMainTab) _unreadOffMainTab--;
  _serviceNotice = null;
  renderUnread();
  renderChatPreview();
}

/** Takes the room notice out of the preview and the counts it is still in. */
function dropRoomNotice(): void {
  if (!_roomNotice) return;
  if (_roomNotice.unread) _unreadCount--;
  if (_roomNotice.offMainTab) _unreadOffMainTab--;
  if (_messagePreview === _roomNotice.preview) _messagePreview = _roomNotice.before;
  _roomNotice = null;
  renderUnread();
  renderChatPreview();
}

/** The red number on the scroll-down button, apart from the Play tab's. */
function setMissedBelow(count: number): void {
  if (count === _missedBelowCount) return;
  _missedBelowCount = count;
  const badge = getUiElement('chat-scroll-down-badge');
  if (!badge) return;
  badge.textContent = count > 9 ? '9+' : String(count);
  badge.classList.toggle('show', count > 0);
}

// ─── Chat Drawer ─────────────────────────────────────────────────

/**
 * Safety net for ui:scrollbar-relayout in case transitionend never fires.
 * The open transform lasts 600ms. A slightly longer fallback absorbs timing
 * skew across browsers and survives a toggle that supersedes a previous
 * transition before it had a chance to emit transitionend.
 */
const CHAT_DRAWER_RELAYOUT_FALLBACK_MS = 700;
const CHAT_DRAWER_HEIGHT_SETTLE_FALLBACK_MS = 400;
const _isDesktop = window.matchMedia(DESKTOP_LAYOUT_QUERY);
let _chatDrawerBottomAnchorFrame: number | null = null;
let _chatDrawerBottomAnchorAC: AbortController | null = null;
let _pendingChatDrawerSnap: {
  drawer: HTMLElement;
  listener: (event: TransitionEvent) => void;
  frame: number;
} | null = null;
let _pendingChatDrawerTransition: {
  drawer: HTMLElement;
  listener: (event: TransitionEvent) => void;
  finishBackSurface: (() => void) | null;
} | null = null;
let _chatTouchContainmentAC: AbortController | null = null;
let _chatTouchStartY = 0;

function stopChatDrawerBottomAnchor(): void {
  _chatDrawerBottomAnchorAC?.abort();
  _chatDrawerBottomAnchorAC = null;
  if (_chatDrawerBottomAnchorFrame !== null) {
    window.cancelAnimationFrame(_chatDrawerBottomAnchorFrame);
    _chatDrawerBottomAnchorFrame = null;
  }
}

function scrollChatMessagesToBottom(messages: HTMLElement): void {
  messages.scrollTop = messages.scrollHeight;
}

function scrollChatMessagesToBottomGap(messages: HTMLElement, bottomGap: number): void {
  const gap = Math.max(0, bottomGap);
  if (gap === 0) {
    scrollChatMessagesToBottom(messages);
    return;
  }
  const maxScrollTop = Math.max(0, messages.scrollHeight - messages.clientHeight);
  messages.scrollTop = Math.max(0, maxScrollTop - gap);
}

/**
 * Resizing an overflow container lets WebKit clamp scrollTop independently.
 * Preserve the gesture-start distance from the bottom through the bounded
 * snap window, whether that distance is zero or the user is reading older
 * messages. A new user gesture immediately takes ownership back.
 */
function maintainChatDrawerBottomAnchor(
  drawer: HTMLElement,
  messages: HTMLElement,
  bottomGap: number,
  onUserTakeover: () => void,
): void {
  stopChatDrawerBottomAnchor();
  const controller = new AbortController();
  _chatDrawerBottomAnchorAC = controller;
  const deadline = window.performance.now() + CHAT_DRAWER_HEIGHT_SETTLE_FALLBACK_MS;

  const pinNextFrame = (timestamp: number): void => {
    if (_chatDrawerBottomAnchorAC !== controller) return;
    scrollChatMessagesToBottomGap(messages, bottomGap);
    if (timestamp >= deadline) {
      stopChatDrawerBottomAnchor();
      return;
    }
    _chatDrawerBottomAnchorFrame = window.requestAnimationFrame(pinNextFrame);
  };

  const stopOnHeightTransition = (event: TransitionEvent): void => {
    if (event.target === drawer && event.propertyName === 'height') stopChatDrawerBottomAnchor();
  };
  drawer.addEventListener('transitionend', stopOnHeightTransition, { signal: controller.signal });

  // Let an immediate user gesture take ownership of the scroll position.
  const stopForUser = (): void => {
    onUserTakeover();
    stopChatDrawerBottomAnchor();
  };
  for (const eventName of ['pointerdown', 'touchstart', 'wheel'] as const) {
    drawer.addEventListener(eventName, stopForUser, {
      passive: true,
      signal: controller.signal,
    });
  }

  scrollChatMessagesToBottomGap(messages, bottomGap);
  _chatDrawerBottomAnchorFrame = window.requestAnimationFrame(pinNextFrame);
}

function clearPendingChatDrawerSnap(): void {
  if (!_pendingChatDrawerSnap) return;
  const { drawer, listener, frame } = _pendingChatDrawerSnap;
  drawer.removeEventListener('transitionend', listener);
  window.cancelAnimationFrame(frame);
  _pendingChatDrawerSnap = null;
}

function clearPendingChatDrawerTransition(): void {
  clearManagedTimer('chat-drawer-relayout');
  if (!_pendingChatDrawerTransition) return;
  const { drawer, listener, finishBackSurface } = _pendingChatDrawerTransition;
  drawer.removeEventListener('transitionend', listener);
  _pendingChatDrawerTransition = null;
  finishBackSurface?.();
}

function getChatDrawerViewportHeight(): number {
  const cssHeight = Number.parseFloat(
    window.getComputedStyle(document.documentElement).getPropertyValue('--app-height'),
  );
  if (Number.isFinite(cssHeight) && cssHeight > 0) return cssHeight;
  return Math.max(0, window.innerHeight || document.documentElement.clientHeight);
}

function getChatDrawerStageBottom(): number | null {
  const playTab = getUiElement('tab-play');
  if (playTab && !playTab.classList.contains('active')) return null;

  const stage = document.querySelector<HTMLElement>('.playback-stage');
  if (!stage) return null;

  const style = window.getComputedStyle(stage);
  const rect = stage.getBoundingClientRect();
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    rect.width <= 1 ||
    rect.height <= 1 ||
    rect.right <= 0 ||
    rect.left >= window.innerWidth ||
    rect.bottom <= 0 ||
    rect.top >= getChatDrawerViewportHeight()
  ) {
    return null;
  }
  return rect.bottom;
}

function getChatDrawerViewportContext(): ChatDrawerViewportContext {
  const viewportWidth = Math.max(0, window.innerWidth || document.documentElement.clientWidth);
  const viewportHeight = getChatDrawerViewportHeight();
  return {
    viewportWidth,
    viewportHeight,
    isPortrait: viewportHeight >= viewportWidth,
    stageBottom: getChatDrawerStageBottom(),
  };
}

const CHAT_DRAWER_BACKGROUND_SELECTOR = [
  '.skip-link',
  '#main-header',
  '.tab-content',
  '.bottom-nav',
].join(',');

function isMobileChatDrawer(): boolean {
  return !_isDesktop.matches;
}

/**
 * A full-height sheet at rest hides the whole play panel, so what moves behind it rests as it does
 * under the screensaver. Call with `resting` false before the sheet starts to move, and true once
 * it has settled. The desktop panel sits beside the player and never covers it.
 */
function syncChatDrawerCover(drawer: HTMLElement, resting: boolean): void {
  setVisualizerCover(
    'chat',
    resting &&
      isMobileChatDrawer() &&
      _chatDrawerState === 'full' &&
      drawer.classList.contains('open') &&
      // A dragged or snapping sheet has a height of its own.
      !drawer.style.getPropertyValue('--chat-live-height'),
  );
}

function setChatDrawerBackgroundInert(makeInert: boolean): void {
  for (const element of document.querySelectorAll<HTMLElement>(CHAT_DRAWER_BACKGROUND_SELECTOR)) {
    setElementInertForOwner(element, 'chat-drawer', makeInert);
  }
}

/** The drawer's name, and its handle's while the handle is a control. */
function syncChatDrawerLabels(drawer: HTMLElement): void {
  drawer.setAttribute('aria-label', t('chat.title'));
  const header = drawer.querySelector<HTMLElement>('.chat-drawer-header');
  if (header?.hasAttribute('role')) header.setAttribute('aria-label', t('chat.title'));
}

function updateChatDrawerHandleAccessibility(drawer: HTMLElement): void {
  const header = drawer.querySelector<HTMLElement>('.chat-drawer-header');
  if (!header) return;

  if (!isMobileChatDrawer() || !isChatDrawerOpen()) {
    header.removeAttribute('role');
    header.removeAttribute('aria-label');
    header.removeAttribute('aria-orientation');
    header.removeAttribute('aria-valuemin');
    header.removeAttribute('aria-valuemax');
    header.removeAttribute('aria-valuenow');
    header.removeAttribute('aria-keyshortcuts');
    header.tabIndex = -1;
    return;
  }

  header.setAttribute('aria-label', t('chat.title'));
  const hasMultipleDetents = canUseChatDrawerHalfDetent(getChatDrawerViewportContext());
  if (hasMultipleDetents) {
    // A focusable separator is the ARIA pattern for a real resize handle.
    header.setAttribute('role', 'separator');
    header.setAttribute('aria-orientation', 'horizontal');
    header.setAttribute('aria-valuemin', '50');
    header.setAttribute('aria-valuemax', '100');
    header.setAttribute('aria-valuenow', drawer.dataset.chatSnap === 'full' ? '100' : '50');
    header.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown Home End Enter Space Escape');
  } else {
    // Short landscape phones expose only the full detent. Advertising a
    // 50..100 separator range there suggests a resize action that cannot
    // succeed, so present the tappable handle as a close button instead.
    header.setAttribute('role', 'button');
    header.removeAttribute('aria-orientation');
    header.removeAttribute('aria-valuemin');
    header.removeAttribute('aria-valuemax');
    header.removeAttribute('aria-valuenow');
    header.setAttribute('aria-keyshortcuts', 'Enter Space Escape');
  }
  // The sheet shows no Close (owner decision 2026-10-30), so the handle starts
  // its Tab cycle; Enter or Space on it closes the sheet, as Escape does.
  header.tabIndex = 0;
}

type ChatDrawerOpenFocus = 'handle' | 'dialog' | 'composer';

/** False while muted: a read-only composer takes no caret. */
function focusChatComposer(): boolean {
  const input = getUiElement('chat-input');
  if (!input || getState('network.chatMuted')) return false;
  input.focus({ preventScroll: true });
  // Focus from a script puts the caret before a draft left from last time.
  const selection = window.getSelection();
  if (selection && input.textContent) {
    selection.selectAllChildren(input);
    selection.collapseToEnd();
  }
  return true;
}

function syncChatDrawerModalAccessibility(
  drawer: HTMLElement,
  opening: boolean,
  focusTarget: ChatDrawerOpenFocus | null = null,
): void {
  const mobile = isMobileChatDrawer();
  drawer.setAttribute('aria-label', t('chat.title'));
  drawer.setAttribute('role', mobile ? 'dialog' : 'region');
  if (mobile && opening) drawer.setAttribute('aria-modal', 'true');
  else drawer.removeAttribute('aria-modal');

  setChatDrawerBackgroundInert(mobile && opening);
  updateChatDrawerHandleAccessibility(drawer);

  if (mobile && opening && focusTarget) {
    if (focusTarget === 'composer' && focusChatComposer()) return;
    const target =
      focusTarget === 'handle' ? drawer.querySelector<HTMLElement>('.chat-drawer-header') : drawer;
    target?.focus({ preventScroll: true });
  }
}

function handleChatDrawerKeyboard(event: KeyboardEvent): void {
  if (!isChatDrawerOpen() || !isMobileChatDrawer()) return;
  const drawer = getUiElement('chat-drawer');
  if (!drawer || drawer.hasAttribute('inert')) return;

  if (event.key === 'Escape') {
    if (event.isComposing || event.keyCode === 229) return;
    // Command autocomplete owns its first Escape. Only the unhandled Escape
    // reaches the modal drawer.
    if (event.defaultPrevented) return;
    event.preventDefault();
    toggleChatDrawer();
    return;
  }

  const header = drawer.querySelector<HTMLElement>('.chat-drawer-header');
  if (header && event.target === header) {
    const context = getChatDrawerViewportContext();
    const isResizeHandle = header.getAttribute('role') === 'separator';
    if (isResizeHandle && (event.key === 'ArrowUp' || event.key === 'Home')) {
      if (canExpandChatDrawer(context)) {
        event.preventDefault();
        drawer.dataset.chatSnapSource = 'keyboard';
        setChatDrawerDetent(drawer, 'full', true);
      }
      return;
    }
    if (isResizeHandle && (event.key === 'ArrowDown' || event.key === 'End')) {
      event.preventDefault();
      if (_chatDrawerState === 'full' && canCollapseChatDrawerFullToHalf(context)) {
        drawer.dataset.chatSnapSource = 'keyboard';
        setChatDrawerDetent(drawer, 'half', true);
      } else {
        toggleChatDrawer();
      }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggleChatDrawer();
      return;
    }
  }

  if (event.key !== 'Tab' || event.defaultPrevented) return;
  cycleFocusWithin(event, getFocusableWithin(drawer), drawer);
}

function clearChatDrawerLiveGeometry(drawer: HTMLElement): void {
  clearPendingChatDrawerSnap();
  stopChatDrawerBottomAnchor();
  drawer.classList.remove('is-dragging');
  drawer.classList.remove('is-snapping');
  drawer.style.removeProperty('--chat-live-height');
  drawer.style.removeProperty('--chat-offset-y');
  drawer.style.removeProperty('--chat-live-safe-top');
}

function getChatDrawerRenderedOffsetY(drawer: HTMLElement): number {
  const transform = window.getComputedStyle(drawer).transform;
  if (transform && transform !== 'none') {
    const matrix3d = transform.match(/^matrix3d\((.+)\)$/);
    if (matrix3d) {
      const values = matrix3d[1].split(',').map(Number);
      const translateY = values[13];
      if (Number.isFinite(translateY)) return Math.max(0, translateY);
    }

    const matrix = transform.match(/^matrix\((.+)\)$/);
    if (matrix) {
      const values = matrix[1].split(',').map(Number);
      const translateY = values[5];
      if (Number.isFinite(translateY)) return Math.max(0, translateY);
    }
  }

  const liveOffset = Number.parseFloat(drawer.style.getPropertyValue('--chat-offset-y'));
  return Number.isFinite(liveOffset) ? Math.max(0, liveOffset) : 0;
}

function setChatDrawerDetent(
  drawer: HTMLElement,
  detent: ChatDrawerDetent,
  animated: boolean,
  gestureMessageBottomGap?: number,
): void {
  const viewportHeight = getChatDrawerViewportHeight();
  const safeTopInset = getChatDrawerSafeTopInset();
  const targetHeight = viewportHeight * (detent === 'half' ? 0.5 : 1);
  const currentRect = drawer.getBoundingClientRect();
  const currentHeight = currentRect.height || targetHeight;
  const currentOffsetY = getChatDrawerRenderedOffsetY(drawer);
  const messages = getUiElement('chat-messages');
  let messageBottomGap: number | null =
    gestureMessageBottomGap !== undefined
      ? Math.max(0, gestureMessageBottomGap)
      : messages && isContainerAtBottom(messages)
        ? 0
        : null;

  syncChatDrawerCover(drawer, false);
  clearPendingChatDrawerSnap();
  stopChatDrawerBottomAnchor();

  if (!animated || !isChatDrawerOpen()) {
    drawer.classList.remove('is-dragging');
    drawer.classList.remove('is-snapping');
    drawer.dataset.chatSnap = detent;
    drawer.style.removeProperty('--chat-live-height');
    drawer.style.removeProperty('--chat-offset-y');
    drawer.style.removeProperty('--chat-live-safe-top');
    _chatDrawerState = detent;
    updateChatDrawerHandleAccessibility(drawer);
    if (messageBottomGap !== null && messages) {
      scrollChatMessagesToBottomGap(messages, messageBottomGap);
    }
    return;
  }

  setChatDrawerLiveGeometry(drawer, currentHeight, currentOffsetY, viewportHeight, safeTopInset);
  drawer.classList.add('is-dragging');
  drawer.classList.add('is-snapping');
  // First commit the exact finger-tracked geometry with the source detent's
  // shape. Only after transitions are restored do we switch to the target
  // detent, so safe-area padding and corner radius animate with the height
  // instead of popping at release.
  void drawer.offsetHeight;
  drawer.classList.remove('is-dragging');
  void drawer.offsetHeight;
  drawer.dataset.chatSnap = detent;
  _chatDrawerState = detent;
  updateChatDrawerHandleAccessibility(drawer);
  setChatDrawerLiveGeometry(drawer, targetHeight, 0, viewportHeight, safeTopInset);
  if (messageBottomGap !== null && messages) {
    maintainChatDrawerBottomAnchor(drawer, messages, messageBottomGap, () => {
      messageBottomGap = null;
    });
  }
  bus.emit('ui:scrollbar-relayout');

  let settled = false;
  const settleSnap = (): void => {
    if (settled) return;
    settled = true;
    clearPendingChatDrawerSnap();
    stopChatDrawerBottomAnchor();
    drawer.classList.remove('is-snapping');
    drawer.style.removeProperty('--chat-live-height');
    drawer.style.removeProperty('--chat-offset-y');
    drawer.style.removeProperty('--chat-live-safe-top');
    if (messageBottomGap !== null && messages) {
      scrollChatMessagesToBottomGap(messages, messageBottomGap);
    }
    if (!_pendingChatDrawerTransition) syncChatDrawerCover(drawer, true);
    if (isChatDrawerOpen() && drawer.classList.contains('open')) {
      bus.emit('ui:scrollbar-reveal', drawer);
    }
  };
  const onHeightTransitionEnd = (event: TransitionEvent): void => {
    if (event.target === drawer && event.propertyName === 'height') settleSnap();
  };
  const deadline = window.performance.now() + CHAT_DRAWER_HEIGHT_SETTLE_FALLBACK_MS;
  const pendingSnap = { drawer, listener: onHeightTransitionEnd, frame: 0 };
  const settleAfterDeadline = (timestamp: number): void => {
    if (_pendingChatDrawerSnap !== pendingSnap) return;
    if (timestamp >= deadline) {
      settleSnap();
      return;
    }
    pendingSnap.frame = window.requestAnimationFrame(settleAfterDeadline);
  };
  drawer.addEventListener('transitionend', onHeightTransitionEnd);
  _pendingChatDrawerSnap = pendingSnap;
  pendingSnap.frame = window.requestAnimationFrame(settleAfterDeadline);
}

function blurChatDrawerInput(drawer: HTMLElement): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && drawer.contains(active)) active.blur();
}

export function toggleChatDrawer(
  openFocus: ChatDrawerOpenFocus = 'handle',
  preserveLiveGeometryOnClose = false,
): void {
  const drawer = getUiElement('chat-drawer');
  if (!drawer) return;

  const opening = !isChatDrawerOpen();
  if (opening) {
    const active = document.activeElement;
    _chatDrawerReturnFocus =
      active instanceof HTMLElement && active !== document.body ? active : null;
    const context = getChatDrawerViewportContext();
    const detent = _isDesktop.matches ? 'full' : getInitialChatDrawerDetent(context);
    drawer.dataset.chatSnapSource = 'policy';
    _chatDrawerLayoutMode = getChatDrawerLayoutMode(context);
    setChatDrawerDetent(drawer, detent, false);
  } else {
    syncChatDrawerCover(drawer, false);
    _cancelActiveChatDrawerDrag?.(false);
    blurChatDrawerInput(drawer);
    if (preserveLiveGeometryOnClose) {
      clearPendingChatDrawerSnap();
      stopChatDrawerBottomAnchor();
      drawer.classList.remove('is-dragging');
      drawer.classList.remove('is-snapping');
      // Commit the finger-tracked position as the transition's start frame.
      // Removing the live geometry before closing makes the sheet jump back to
      // its detent and only then animate off-screen.
      void drawer.offsetHeight;
    } else {
      clearChatDrawerLiveGeometry(drawer);
    }
    _chatDrawerState = 'closed';
    delete drawer.dataset.chatSnapSource;
  }
  drawer.classList.toggle('open', opening);
  syncChatDrawerModalAccessibility(drawer, opening, opening ? openFocus : null);

  // Sync backdrop
  const backdrop = getUiElement('chat-backdrop');
  if (backdrop) backdrop.classList.toggle('open', opening);

  // The phone sheet carries the composer's status region away when it closes.
  if (isMobileChatDrawer()) _chatSheetVisibility?.(opening);

  if (opening) {
    resetUnread();
    const messages = getUiElement('chat-messages');
    if (messages) messages.scrollTop = messages.scrollHeight;
    _refreshChatFollow?.();
    // No composer focus for a touch open: that would raise the keyboard.
  } else {
    const returnFocus = _chatDrawerReturnFocus;
    _chatDrawerReturnFocus = null;
    queueMicrotask(() => {
      const active = document.activeElement;
      if (
        returnFocus?.isConnected &&
        (!active || active === document.body || drawer.contains(active))
      ) {
        returnFocus.focus({ preventScroll: true });
      }
    });
  }

  // Custom scrollbars inside the drawer track viewport coordinates via
  // getBoundingClientRect(). The drawer's open/close animation is a CSS
  // transform on an ancestor — neither ResizeObserver nor MutationObserver
  // on the inner container catches it. Signal a relayout now (for the
  // open frame) and again after the transform transition truly ends so
  // the track lands in the final visible position. A fixed 250ms timer
  // turned out to be brittle — Chrome on Android sometimes finishes the
  // transition ~5–10ms after the timer fired and the resulting updateLayout
  // measured a still-mid-flight rect, leaving the scrollbar shorter than
  // the messages area and offset toward the input bar (the user repro).
  // transitionend fires precisely at the end of the transform animation;
  // a 700ms safety timer covers browsers that occasionally drop the event
  // (e.g. when the drawer is toggled again before the previous transition
  // resolves).
  const drawerEl = drawer as HTMLElement;
  const settleDrawerScrollbar = (): void => {
    if (isChatDrawerOpen() && drawerEl.classList.contains('open')) {
      bus.emit('ui:scrollbar-reveal', drawerEl);
    } else {
      if (preserveLiveGeometryOnClose) clearChatDrawerLiveGeometry(drawerEl);
      bus.emit('ui:scrollbar-relayout');
    }
  };
  // Reposition immediately, but reveal only once the moving surface reaches
  // its final geometry. This avoids restarting the fade timer twice per open.
  clearPendingChatDrawerTransition();
  bus.emit('ui:scrollbar-relayout');
  let settled = false;
  const settleOnce = (): void => {
    if (settled) return;
    settled = true;
    clearPendingChatDrawerTransition();
    syncChatDrawerCover(drawerEl, true);
    settleDrawerScrollbar();
  };
  const onTransitionEnd = (e: TransitionEvent) => {
    if (e.target !== drawerEl || e.propertyName !== 'transform') return;
    settleOnce();
  };
  _pendingChatDrawerTransition = {
    drawer: drawerEl,
    listener: onTransitionEnd,
    finishBackSurface: !opening && isMobileChatDrawer() ? beginBackSurfaceTransition() : null,
  };
  drawerEl.addEventListener('transitionend', onTransitionEnd);
  setManagedTimer('chat-drawer-relayout', settleOnce, CHAT_DRAWER_RELAYOUT_FALLBACK_MS);
}

// ─── Chat Drawer: Swipe-to-Dismiss ──────────────────────────────
const CHAT_DRAWER_PULL_MAX = 22;
const CHAT_DRAWER_PULL_RESISTANCE = 88;
let _chatDrawerGestureAC: AbortController | null = null;
let _chatDrawerMouseDragAC: AbortController | null = null;
let _cancelActiveChatDrawerDrag: ((restoreDetent?: boolean) => void) | null = null;

function resistedDistance(distance: number): number {
  if (distance <= 0) return 0;
  return CHAT_DRAWER_PULL_MAX * (1 - Math.exp(-distance / CHAT_DRAWER_PULL_RESISTANCE));
}

function getChatDrawerSafeTopInset(): number {
  const token = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--safe-top')
    .trim();
  const directInset = Number.parseFloat(token);
  if (Number.isFinite(directInset)) return Math.max(0, directInset);

  // Computed custom properties preserve their token stream in WebKit, so an
  // env(safe-area-inset-top) value cannot be parsed directly. Resolve it
  // through a real length property once at gesture/detent start; this helper
  // is deliberately never called from the touchmove hot path.
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;top:0;left:0;width:0;height:0;padding-top:var(--safe-top);visibility:hidden;pointer-events:none;';
  (document.body || document.documentElement).appendChild(probe);
  const resolvedInset = Number.parseFloat(window.getComputedStyle(probe).paddingTop);
  probe.remove();
  return Number.isFinite(resolvedInset) ? Math.max(0, resolvedInset) : 0;
}

function getChatDrawerLiveSafeTopInset(
  height: number,
  viewportHeight: number,
  safeTopInset: number,
): number {
  const halfHeight = viewportHeight * 0.5;
  const travel = viewportHeight - halfHeight;
  if (travel <= 0) return 0;
  const progress = Math.min(1, Math.max(0, (height - halfHeight) / travel));
  // The bottom-anchored sheet can stretch above the viewport during an upward
  // pull. Let its background stretch while keeping the header below the safe edge.
  const overshoot = Math.max(0, height - viewportHeight);
  return safeTopInset * progress + overshoot;
}

function setChatDrawerLiveGeometry(
  drawer: HTMLElement,
  height: number,
  offsetY = 0,
  viewportHeight = getChatDrawerViewportHeight(),
  safeTopInset = getChatDrawerSafeTopInset(),
): void {
  const liveHeight = Math.max(0, height);
  drawer.style.setProperty('--chat-live-height', `${liveHeight}px`);
  drawer.style.setProperty('--chat-offset-y', `${Math.max(0, offsetY)}px`);
  drawer.style.setProperty(
    '--chat-live-safe-top',
    `${getChatDrawerLiveSafeTopInset(liveHeight, viewportHeight, safeTopInset)}px`,
  );
}

function initChatSwipeToDismiss(): void {
  const header = document.querySelector('.chat-drawer-header') as HTMLElement | null;
  const drawer = getUiElement('chat-drawer');
  if (!header || !drawer) return;

  _cancelActiveChatDrawerDrag?.(false);
  _chatDrawerGestureAC?.abort();
  _chatDrawerMouseDragAC?.abort();
  _chatDrawerGestureAC = new AbortController();
  _chatDrawerMouseDragAC = null;
  const { signal: gestureSignal } = _chatDrawerGestureAC;

  let startY = 0;
  let rawDeltaY = 0;
  // The farthest the press went, so a drag brought back to its start stays a
  // drag and the click that follows does not close the sheet.
  let dragDistanceY = 0;
  let startDetent: ChatDrawerDetent = 'half';
  let halfHeight = 0;
  let fullHeight = 0;
  let safeTopInset = 0;
  let startRenderedHeight = 0;
  let startRenderedOffsetY = 0;
  let canExpandToFull = false;
  let canCollapseFullToHalf = false;
  let messageBottomGap: number | null = null;
  let isDragging = false;
  let dragTouchId: number | null = null;

  const startDrag = (y: number): boolean => {
    if (isDragging || _isDesktop.matches || !isChatDrawerOpen()) return false;

    const context = getChatDrawerViewportContext();
    startY = y;
    rawDeltaY = 0;
    dragDistanceY = 0;
    startDetent = _chatDrawerState === 'full' ? 'full' : 'half';
    fullHeight = context.viewportHeight;
    halfHeight = fullHeight * 0.5;
    safeTopInset = getChatDrawerSafeTopInset();
    canExpandToFull = canExpandChatDrawer(context);
    canCollapseFullToHalf = canCollapseChatDrawerFullToHalf(context);
    const currentRect = drawer.getBoundingClientRect();
    startRenderedHeight = currentRect.height || (startDetent === 'full' ? fullHeight : halfHeight);
    startRenderedOffsetY = getChatDrawerRenderedOffsetY(drawer);
    const messages = getUiElement('chat-messages');
    messageBottomGap = messages
      ? isContainerAtBottom(messages)
        ? 0
        : Math.max(0, messages.scrollHeight - messages.scrollTop - messages.clientHeight)
      : null;
    isDragging = true;
    syncChatDrawerCover(drawer, false);
    clearPendingChatDrawerSnap();
    stopChatDrawerBottomAnchor();
    setChatDrawerLiveGeometry(
      drawer,
      startRenderedHeight,
      startRenderedOffsetY,
      fullHeight,
      safeTopInset,
    );
    drawer.classList.add('is-dragging');
    return true;
  };

  const setDragGeometry = (height: number, offsetY = 0): void => {
    setChatDrawerLiveGeometry(drawer, height, offsetY, fullHeight, safeTopInset);
    const messages = getUiElement('chat-messages');
    if (messages && messageBottomGap !== null) {
      scrollChatMessagesToBottomGap(messages, messageBottomGap);
    }
  };

  const moveDrag = (y: number) => {
    if (!isDragging) return;
    rawDeltaY = y - startY;
    dragDistanceY = Math.max(dragDistanceY, Math.abs(rawDeltaY));

    if (rawDeltaY < 0) {
      const upwardDistance = -rawDeltaY;
      const consumedOffset = Math.min(startRenderedOffsetY, upwardDistance);
      if (startDetent === 'half' && !canExpandToFull) {
        setDragGeometry(
          startRenderedHeight + resistedDistance(upwardDistance - consumedOffset),
          startRenderedOffsetY - consumedOffset,
        );
      } else {
        const requestedHeight = startRenderedHeight + upwardDistance - consumedOffset;
        const overshoot = Math.max(0, requestedHeight - fullHeight);
        setDragGeometry(
          Math.min(fullHeight, requestedHeight) + resistedDistance(overshoot),
          startRenderedOffsetY - consumedOffset,
        );
      }
    } else if (startDetent === 'half' || !canCollapseFullToHalf) {
      setDragGeometry(startRenderedHeight, startRenderedOffsetY + rawDeltaY);
    } else {
      const requestedHeight = startRenderedHeight - rawDeltaY;
      const belowHalf = Math.max(0, halfHeight - requestedHeight);
      setDragGeometry(
        Math.max(halfHeight, requestedHeight),
        startRenderedOffsetY + resistedDistance(belowHalf),
      );
    }
  };

  const endDrag = (cancelled = false) => {
    if (!isDragging) return;
    isDragging = false;
    dragTouchId = null;

    const target = resolveChatDrawerRelease({
      startDetent,
      deltaY: rawDeltaY,
      canExpand: canExpandToFull,
      canCollapseFullToHalf,
      fullDismissThreshold: getChatDrawerFullDismissThreshold(fullHeight),
      cancelled,
    });

    if (target === 'closed') {
      toggleChatDrawer('handle', true);
      return;
    }

    drawer.dataset.chatSnapSource = 'gesture';
    setChatDrawerDetent(drawer, target, true, messageBottomGap ?? undefined);
  };
  _cancelActiveChatDrawerDrag = (restoreDetent = true) => {
    if (!isDragging) return;
    if (restoreDetent) {
      endDrag(true);
      return;
    }

    isDragging = false;
    dragTouchId = null;
    _chatDrawerMouseDragAC?.abort();
    _chatDrawerMouseDragAC = null;
    drawer.classList.remove('is-dragging');
  };

  const getOwnedTouch = (touches: TouchList) =>
    Array.from(touches).find((touch) => touch.identifier === dragTouchId);

  // Touch events
  header.addEventListener(
    'touchstart',
    (e: TouchEvent) => {
      const touch = e.changedTouches[0];
      if (touch && startDrag(touch.clientY)) dragTouchId = touch.identifier;
    },
    { passive: true, signal: gestureSignal },
  );
  header.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      const touch = getOwnedTouch(e.touches);
      if (touch) moveDrag(touch.clientY);
    },
    { passive: true, signal: gestureSignal },
  );
  const endTouchDrag = (e: TouchEvent) => {
    if (dragTouchId === null) return;
    const cancelled = e.type === 'touchcancel';
    if ((cancelled && e.changedTouches.length === 0) || getOwnedTouch(e.changedTouches)) {
      endDrag(cancelled);
    }
  };
  header.addEventListener('touchend', endTouchDrag, { signal: gestureSignal });
  header.addEventListener('touchcancel', endTouchDrag, { signal: gestureSignal });

  // Mouse events (for small-screen PC users)
  // Attach window listeners only during active drag to prevent permanent leak.
  // An AbortController lets us nuke every window listener atomically — including
  // the blur fallback for the "mousedown then tab-switch without mouseup" case
  // that would otherwise strand dangling handlers.
  const teardownDrag = () => {
    _chatDrawerMouseDragAC?.abort();
    _chatDrawerMouseDragAC = null;
  };
  const onMouseUp = () => {
    endDrag();
    teardownDrag();
  };
  header.addEventListener(
    'mousedown',
    (e: MouseEvent) => {
      if (e.button !== 0 || isDragging) return;
      teardownDrag();
      if (!startDrag(e.clientY)) return;
      e.preventDefault();
      _chatDrawerMouseDragAC = new AbortController();
      const { signal } = _chatDrawerMouseDragAC;
      window.addEventListener('mousemove', (ev: MouseEvent) => moveDrag(ev.clientY), { signal });
      window.addEventListener('mouseup', onMouseUp, { signal });
      window.addEventListener(
        'blur',
        () => {
          endDrag(true);
          teardownDrag();
        },
        { signal },
      );
    },
    { signal: gestureSignal },
  );

  // Header click to close (tap or click without drag)
  header.addEventListener(
    'click',
    () => {
      if (_isDesktop.matches || !isChatDrawerOpen()) return;
      if (dragDistanceY < 5) toggleChatDrawer();
    },
    { signal: gestureSignal },
  );
}

let _chatDrawerViewportAC: AbortController | null = null;
let _chatDrawerLayoutMode: 'desktop' | 'portrait' | 'landscape' | null = null;

function getChatDrawerLayoutMode(
  context: ChatDrawerViewportContext,
): 'desktop' | 'portrait' | 'landscape' {
  if (_isDesktop.matches) return 'desktop';
  return context.isPortrait ? 'portrait' : 'landscape';
}

function initChatDrawerViewportReconciliation(): void {
  _chatDrawerViewportAC?.abort();
  _chatDrawerViewportAC = new AbortController();
  const { signal } = _chatDrawerViewportAC;

  const scheduleReconciliation = () => {
    // Widening into the desktop layout uncovers the player at once.
    const openDrawer = isMobileChatDrawer() ? null : getUiElement('chat-drawer');
    if (openDrawer) syncChatDrawerCover(openDrawer, false);

    if (document.documentElement.classList.contains('keyboard-open')) return;

    setManagedTimer(
      'chat-drawer-viewport-reconcile',
      () => {
        if (!isChatDrawerOpen() || document.documentElement.classList.contains('keyboard-open')) {
          return;
        }

        const drawer = getUiElement('chat-drawer');
        if (!drawer) return;

        _cancelActiveChatDrawerDrag?.(false);
        const context = getChatDrawerViewportContext();
        const nextMode = getChatDrawerLayoutMode(context);
        const modeChanged = _chatDrawerLayoutMode !== null && _chatDrawerLayoutMode !== nextMode;
        _chatDrawerLayoutMode = nextMode;
        syncChatDrawerModalAccessibility(drawer, true);

        if (nextMode === 'desktop') {
          clearChatDrawerLiveGeometry(drawer);
          return;
        }

        if (modeChanged) {
          drawer.dataset.chatSnapSource = 'policy';
          setChatDrawerDetent(drawer, getInitialChatDrawerDetent(context), true);
          return;
        }

        if (_chatDrawerState === 'half' && !canUseChatDrawerHalfDetent(context)) {
          drawer.dataset.chatSnapSource = 'policy';
          setChatDrawerDetent(drawer, 'full', true);
          return;
        }

        if (
          _chatDrawerState === 'full' &&
          drawer.dataset.chatSnapSource === 'policy' &&
          canUseChatDrawerHalfDetent(context)
        ) {
          setChatDrawerDetent(drawer, 'half', true);
          return;
        }

        // An orientation change that kept the layout left the sheet uncovered.
        syncChatDrawerCover(drawer, !_pendingChatDrawerSnap && !_pendingChatDrawerTransition);
      },
      550,
    );
  };

  const handleOrientationChange = () => {
    if (
      isChatDrawerOpen() &&
      !document.documentElement.classList.contains('keyboard-open') &&
      !_isDesktop.matches
    ) {
      const drawer = getUiElement('chat-drawer');
      if (drawer) {
        _cancelActiveChatDrawerDrag?.(false);
        // Orientation metrics settle asynchronously on mobile browsers. Full
        // is the only interim detent guaranteed not to cover media partially;
        // the debounced measurement below can safely restore half afterward.
        drawer.dataset.chatSnapSource = 'policy';
        setChatDrawerDetent(drawer, 'full', false);
      }
    }
    scheduleReconciliation();
  };

  window.addEventListener('resize', scheduleReconciliation, { passive: true, signal });
  window.addEventListener('orientationchange', handleOrientationChange, {
    passive: true,
    signal,
  });
  window.visualViewport?.addEventListener('resize', scheduleReconciliation, {
    passive: true,
    signal,
  });
}

function canScrollVertically(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  if (!/(auto|scroll|overlay)/.test(style.overflowY)) return false;
  return el.scrollHeight > el.clientHeight + 1;
}

function getScrollableChatElement(
  target: EventTarget | null,
  drawer: HTMLElement,
): HTMLElement | null {
  if (!(target instanceof Element)) return null;

  let el: HTMLElement | null = target instanceof HTMLElement ? target : target.parentElement;
  while (el && el !== drawer) {
    if (canScrollVertically(el)) return el;
    el = el.parentElement;
  }
  return null;
}

function shouldContainDrawerTouch(e: TouchEvent, drawer: HTMLElement): boolean {
  if (!isChatDrawerOpen() || !drawer.classList.contains('open')) return false;
  if (e.touches.length !== 1) return true;

  const scrollable = getScrollableChatElement(e.target, drawer);
  if (!scrollable) return true;

  const deltaY = e.touches[0].clientY - _chatTouchStartY;
  if (Math.abs(deltaY) < 1) return false;

  const atTop = scrollable.scrollTop <= 0;
  const atBottom = scrollable.scrollTop + scrollable.clientHeight >= scrollable.scrollHeight - 1;
  return (deltaY > 0 && atTop) || (deltaY < 0 && atBottom);
}

function initChatTouchContainment(): void {
  _chatTouchContainmentAC?.abort();
  _chatTouchContainmentAC = new AbortController();
  const { signal } = _chatTouchContainmentAC;
  const drawer = getUiElement('chat-drawer') as HTMLElement | null;
  const backdrop = getUiElement('chat-backdrop');
  if (!drawer) return;

  drawer.addEventListener(
    'touchstart',
    (e) => {
      _chatTouchStartY = e.touches[0]?.clientY ?? 0;
    },
    { passive: true, signal },
  );
  drawer.addEventListener(
    'touchmove',
    (e) => {
      if (shouldContainDrawerTouch(e, drawer) && e.cancelable) e.preventDefault();
    },
    { passive: false, signal },
  );
  backdrop?.addEventListener(
    'touchmove',
    (e) => {
      if (isChatDrawerOpen() && e.cancelable) e.preventDefault();
    },
    { passive: false, signal },
  );
}

// ─── Send & Receive ──────────────────────────────────────────────

/** Kept in this tab, so that a reload does not end the wait of the slow mode. */
const LAST_CHAT_SENT_KEY = 'mxqr-last-chat-sent';

/** The room of the last own message and its moment, long ago when unknown. */
function readLastSent(): { room: string; at: ClockMark } {
  try {
    // Stored as "123456:1700000000000".
    const stored = globalThis.sessionStorage?.getItem(LAST_CHAT_SENT_KEY) ?? '';
    const [room = '', time] = stored.split(':');
    const sentAtMs = Number(time);
    if (sentAtMs <= Date.now()) return { room, at: markClock(Date.now() - sentAtMs) };
  } catch {
    // Refused storage: nothing is known.
  }
  return { room: '', at: markClock(Infinity) };
}

function noteLastSent(agoMs = 0): void {
  _lastSent = { room: String(getState('network.sessionCode')), at: markClock(agoMs) };
  try {
    globalThis.sessionStorage?.setItem(
      LAST_CHAT_SENT_KEY,
      `${_lastSent.room}:${_lastSent.at.wallMs}`,
    );
  } catch {
    // Refused storage: the wait lasts until a reload.
  }
}

/** How long ago this device wrote in the room it is in; forever when it did not. */
function msSinceLastSentHere(): number {
  const isHere = _lastSent.room === String(getState('network.sessionCode'));
  return isHere ? msSinceMark(_lastSent.at) : Infinity;
}

let _lastSent = readLastSent();

let _lastSentText = '';
let _lastSentTs = 0;

/**
 * Set by the composer: true, once per limit episode, when the limit cut or
 * stopped text the send would have carried and nothing has said so yet (the
 * pause that announces the limit has not run, or the phone sheet closed
 * first). A send then clears the composer before that could be seen or heard,
 * for example when an input method's commit is cut and Enter follows at
 * once, so the send says so, as its own cut does. Spaces alone that did not
 * fit where they would end the message are no cut, as the send drops them.
 */
let _takeUnspokenLimitCut: () => boolean = () => false;

/**
 * The composer's answer to the phone sheet closing (false) and opening
 * (true), wired by initChat. The sheet takes the composer's status region
 * with it, so a limit pause still running must not end in it unheard.
 */
let _chatSheetVisibility: ((visible: boolean) => void) | null = null;

/**
 * Empties the composer as one edit through the browser's editing commands,
 * wired by initChat. Native undo then records the clear like any other edit:
 * undo after a send brings the sent text back, redo empties it again, and
 * neither can replay text that a direct DOM clear left behind in the history
 * (redo used to put a sent message back twice, past the 500 limit). It
 * focuses the composer first when focus is elsewhere, as selecting inside it
 * would. False when text is left: no editing commands (jsdom), a composer
 * that is not editable (muted), a refused command, or an element that is not
 * the composer initChat wired. The caller then clears it directly, as before.
 */
let _clearComposerAsEdit: (input: HTMLElement) => boolean = () => false;

/** Closes the command list until the next input; wired by initChat. */
let _closeCommandList: () => void = () => undefined;

/**
 * The composer's text as a send reads it. Dictation and writing extensions can
 * insert lines as elements without an event that could be stopped. A break
 * between two of them reads as one space, as a pasted line break does.
 */
function readComposerText(input: HTMLElement): string {
  if (!input.firstElementChild) return input.textContent || '';
  let text = '';
  let lineBreak = false;
  const read = (parent: Node): void => {
    for (const node of parent.childNodes) {
      if (node instanceof Text) {
        if (!node.data) continue;
        if (lineBreak && text && !/\s$/.test(text) && !/^\s/.test(node.data)) text += ' ';
        lineBreak = false;
        text += node.data;
        continue;
      }
      const startsLine = /^(?:BR|DIV|P|LI)$/.test(node.nodeName);
      if (startsLine) lineBreak = true;
      read(node);
      if (startsLine) lineBreak = true;
    }
  };
  read(input);
  return text;
}

/**
 * Goes back to the newest message, as an own message does, before a row that
 * answers what this person just did. Rows about others leave a reader alone.
 */
function showNewestChatMessages(): void {
  const messages = getUiElement('chat-messages');
  if (messages) scrollChatMessagesToBottom(messages);
}

function boundChatSubmission(text: string): string {
  if (text.length > MAX_MSG_LENGTH || _takeUnspokenLimitCut()) {
    // The composer's cut: whole characters only, so the sender's own copy
    // and every receiver show the same text.
    text = fitToMessageLength(text, MAX_MSG_LENGTH);
    showToast(t('chat.msg_truncated', { max: MAX_MSG_LENGTH }));
  }
  return text;
}

/**
 * Empties the composer for a local command. `asEdit` clears it through the
 * editing commands first (see _clearComposerAsEdit), which may focus it;
 * false where focus has moved on. The account dialog that PRO /nick opens
 * already makes the composer inert, so neither focus nor a selection inside
 * it could take focus back there; this guards a later command that moves
 * focus without that.
 */
function resetChatEditable(input: HTMLDivElement, asEdit = true): void {
  if (asEdit) _clearComposerAsEdit(input);
  input.contentEditable = 'false';
  // Only text the editing commands did not clear goes directly.
  if (input.textContent) input.replaceChildren();
  void input.offsetHeight; // Force reflow
  input.contentEditable = getState('network.chatMuted') ? 'false' : 'true';
  syncMutedChatControls();
}

/** A muted person can still run a command that nobody else sees. */
function isBlockedByMute(command: ReturnType<typeof parseCommand>): boolean {
  return (
    getState('network.chatMuted') &&
    (!command ||
      shouldBroadcastCommand(command) ||
      isWhisperCommand(command) ||
      isNoticeCommand(command))
  );
}

/**
 * Tells a screen reader that a muted composer and its Send cannot be used, and
 * why. A press on Send still shows the notice, and Send stays available for a
 * draft that a mute does not stop.
 */
function syncMutedChatControls(): void {
  const input = getUiElement('chat-input');
  if (!input) return;
  const muted = getState('network.chatMuted');
  setControlUnavailable(input, muted ? '' : null);
  // The count of the characters left means nothing to a person who cannot type.
  input.setAttribute('aria-describedby', muted ? 'chat-mute-reason' : 'chat-limit-count');
  const send = getUiElement('btn-chat-send');
  if (!send) return;
  const blocked = isBlockedByMute(parseCommand(readComposerText(input).trim()));
  setControlUnavailable(send, blocked ? '' : null);
  if (blocked) send.setAttribute('aria-describedby', 'chat-mute-reason');
  else send.removeAttribute('aria-describedby');
}

/** What this device is in the chat. */
function readOwnChatRole() {
  const hostConn = getState('network.hostConn');
  const isProRoom = getRoomContext().kind === 'pro';
  const isHost = !isProRoom && (!hostConn || hasRoomCapability('room.configure'));
  const myId = getState('network.myId') || '';
  const ownProParticipant = isProRoom
    ? (getState('network.lastKnownDeviceList') || []).find((participant) => participant.id === myId)
    : undefined;
  const isOp = isProRoom
    ? ownProParticipant?.role === 'owner' || ownProParticipant?.role === 'controller'
    : getState('network.isOperator') || false;
  return { hostConn, isProRoom, isHost, myId, ownProParticipant, isOp };
}

/** The host and administrators keep talking in a frozen chat. */
function isFrozenOut({ isHost, isOp }: { isHost: boolean; isOp: boolean }): boolean {
  return getState('network.chatFrozen') && !isHost && !isOp;
}

export function sendChatMessage(): void {
  const input = getUiElement('chat-input') as HTMLDivElement | null;
  if (!input) return;
  // The plain slash goes out too: the server and every receiver look for it.
  let text = normalizeCommandHead(readComposerText(input).trim());
  // Invisible characters alone would show everyone an empty bubble.
  if (!hasVisibleTextContent(text)) return;
  // A command that does not run keeps the draft, and an open list would cover
  // the answer in the chat.
  _closeCommandList();
  const submissionText = text;

  // Dedup: block identical message within 500ms (guards against double-fire from
  // duplicate event handlers, network reconnection glitches, or platform-specific quirks)
  const now = performance.now();
  if (text === _lastSentText && now - _lastSentTs < 500) return;

  // ── Command intercept ──
  const initialCommand = parseCommand(text);
  const isVisibleBotCommand = initialCommand ? shouldBroadcastCommand(initialCommand) : false;
  // A mute can arrive after a draft was typed. Reject chat-bearing submissions
  // before echoing, clearing, or recording an accepted-send stamp so the same
  // draft remains available immediately after an authoritative unmute.
  if (isBlockedByMute(initialCommand)) {
    showToast(t('chat.muted_placeholder'));
    return;
  }

  if (initialCommand && !isVisibleBotCommand) {
    text = boundChatSubmission(text);
    const command = parseCommand(text) ?? initialCommand;
    showNewestChatMessages();
    input.focus();
    // A command that did not run (a wrong name, number or value, no permission,
    // a failed send) leaves the draft and the retry stamp untouched.
    if (executeCommand(command) === false) return;
    _lastSentText = submissionText;
    _lastSentTs = now;
    const restoreInputFocus = document.activeElement === input;
    resetChatEditable(input, restoreInputFocus);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // Commands may open an account dialog; do not steal its newly moved focus.
    if (restoreInputFocus) input.focus();
    return;
  }

  // ── Freeze check ──
  const role = readOwnChatRole();
  const { hostConn, isProRoom, isHost, myId, ownProParticipant, isOp } = role;
  if (isFrozenOut(role)) {
    showToast(t('chat.cmd_frozen_blocked'));
    return;
  }

  // ── Slowmode check ──
  const slowmode = getState('network.slowmodeSeconds');
  // PRO signaling rate-limits ordinary messages from every role. Keep the
  // standard-room moderator exemption without falsely echoing a dropped PRO send.
  if (slowmode > 0 && (isProRoom || (!isHost && !isOp))) {
    const elapsed = msSinceLastSentHere() / 1000;
    if (elapsed < slowmode) {
      showToast(t('chat.cmd_slowmode_wait', { sec: Math.ceil(slowmode - elapsed) }));
      return;
    }
  }

  // ── Host rate limit check ──
  // The host drops a guest's message over its limit without an answer, so the
  // same limit, a little lower, holds it here and keeps the draft.
  const asksHost = !isProRoom && !!hostConn;
  const sendWait = asksHost ? chatSendWaitSeconds() : 0;
  if (sendWait > 0) {
    showNewestChatMessages();
    addSystemChatMessage(t('chat.cmd_slowmode_wait', { sec: sendWait }));
    return;
  }
  text = boundChatSubmission(text);

  // ── Profanity filter (own messages too) ──
  if (getState('network.filterEnabled')) {
    text = filterProfanity(text);
  }

  // Reparse the final, bounded/filtered text so the model receives exactly
  // what every participant sees in the ordinary chat bubble.
  const visibleBotCommand = isVisibleBotCommand ? parseCommand(text) : null;
  const botRequestId =
    visibleBotCommand && shouldBroadcastCommand(visibleBotCommand)
      ? createProRoomIdempotencyKey()
      : undefined;

  if (
    isProRoom &&
    !sendProRoomRealtime('chat', {
      kind: 'message',
      text,
      clientTs: Date.now(),
      ...(botRequestId ? { botRequestId } : {}),
    })
  ) {
    showNewestChatMessages();
    addSystemChatMessage(
      t(
        getState('network.proRoomMaintenance') ? 'error.service_maintenance' : 'pro.connect_failed',
      ),
    );
    return;
  }

  const senderLabel = _getChatLabelBase();
  const displayName = formatChatDisplayName(senderLabel);
  const myJoinOrder =
    ownProParticipant?.memberDisplayNumber ??
    getState('network.myMemberDisplayNumber') ??
    getState('network.myJoinOrder') ??
    0;
  const localBadge = isProRoom
    ? ownProParticipant?.role === 'owner'
      ? 'host'
      : ownProParticipant?.role === 'controller'
        ? 'op'
        : undefined
    : isHost
      ? 'host'
      : isOp
        ? 'op'
        : undefined;
  const senderMemberId = ownProParticipant?.memberId || getState('network.myMemberId') || '';
  const senderKey = senderMemberId || myId;
  const chatMsg = {
    type: MSG.CHAT,
    senderId: myId,
    ...(senderMemberId ? { senderMemberId } : {}),
    sender: senderLabel,
    senderLabel: senderLabel,
    isHost,
    isOp,
    text: text,
    ts: Date.now(),
    joinOrder: myJoinOrder,
    ...(botRequestId ? { botRequestId } : {}),
  };

  if (!isProRoom && !hostConn) {
    bus.emit('network:broadcast', chatMsg);
  } else if (!isProRoom) {
    // A host that cannot answer gets a toast; the draft stays for a retry.
    if (refuseHostCommand(hostConn, chatMsg)) return;
    if (sendToHost(chatMsg) === false) {
      showNewestChatMessages();
      addSystemChatMessage(t('error.connect_failed'));
      return;
    }
    noteChatSentToHost();
  }

  // Admission only: no remote delivery ACK is implied. A known local refusal
  // must leave the draft, dedup/slowmode stamps and BOT request available.
  _lastSentText = submissionText;
  _lastSentTs = now;
  noteLastSent();
  addChatMessage(displayName, text, true, localBadge, myJoinOrder, senderKey);

  if (botRequestId && visibleBotCommand) {
    executeCommand(visibleBotCommand, { botRequestId });
  }

  // iOS Korean IME reset: a contentEditable toggle alone leaves the
  // OS-level composition buffer with the last committed char of the
  // previous message ("요안녕하세요" instead of "안녕하세요" on the next
  // send). Transferring focus to an off-screen dummy <input> for one
  // synchronous tick forces iOS to close the IME session bound to
  // chat-input; returning focus immediately starts a clean session.
  // Keyboard stays up because iOS preserves it across focusable
  // elements inside the same user-gesture stack.
  //
  // The clear comes first, through the editing commands, so undo records it
  // (_clearComposerAsEdit). The hand-off then ends the keyboard session that
  // typed the message, and focus comes back to an empty composer, as before.
  _clearComposerAsEdit(input);
  const dummy = getUiElement('chat-ime-dummy') as HTMLInputElement | null;
  if (dummy) {
    // Keep the synchronous IME handoff without scrolling RTL overflow containers
    // toward the off-screen dummy or shifting the visible composer afterward.
    dummy.focus({ preventScroll: true });
    // Text the editing commands did not clear goes here, as it always did.
    if (input.textContent) input.replaceChildren();
    input.focus({ preventScroll: true });
  } else {
    // Last-resort reset for unexpected DOM; it may not fully clear the iOS buffer.
    resetChatEditable(input);
    input.focus();
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Kana, Han and Bopomofo, with the punctuation and full-width forms typed among them. */
const CONVERSION_TEXT_RE = /[\u3000-\u30ff\uff01-\uff9f\p{Script=Han}\p{Script=Bopomofo}]/u;

/**
 * Whether an Enter that ended a composition chose its characters, as in
 * Japanese and Chinese, so that sending waits for the next Enter. In Korean
 * and other scripts Enter converts nothing, and one press sends.
 */
function isConversionEnter(event: KeyboardEvent, committed: string): boolean {
  if (CONVERSION_TEXT_RE.test(committed)) return true;
  // Pinyin and romaji committed as typed. Android composes plain Latin words
  // too, but there Enter is a key of its own, not one the input method took.
  return (
    event.keyCode === 229 &&
    /^[\x20-\x7e]+$/.test(committed) &&
    navigator.languages.some((language) => /^(?:ja|zh)\b/i.test(language))
  );
}

// ─── Event Delegation ────────────────────────────────────────────

let _chatDelegationAC: AbortController | null = null;
let _langObserver: MutationObserver | null = null;

// The card stays where it is after a press on the desktop layout, so a double
// click or a held Enter would add the same link again.
const YOUTUBE_CARD_REPEAT_MS = 500;
let _lastYouTubeCardPress = { url: '', at: 0 };

function isRepeatedYouTubeCardPress(url: string): boolean {
  const previous = _lastYouTubeCardPress;
  _lastYouTubeCardPress = { url, at: performance.now() };
  return previous.url === url && _lastYouTubeCardPress.at - previous.at < YOUTUBE_CARD_REPEAT_MS;
}

function followTimeLink(link: Element): void {
  const seconds = Number(link.getAttribute('data-seek'));
  if (Number.isFinite(seconds)) seekFromTimeLink(seconds, link.textContent);
}

function initChatEventDelegation(): void {
  // Tear down previous listeners on re-init
  _chatDelegationAC?.abort();
  _chatDelegationAC = new AbortController();
  const { signal } = _chatDelegationAC;

  // Timestamp seeking
  document.addEventListener(
    'click',
    (e) => {
      const target = (e.target as HTMLElement)?.closest?.('.chat-timestamp[data-seek]');
      if (target) followTimeLink(target);
    },
    { signal },
  );

  document.addEventListener(
    'keydown',
    (e) => {
      const target = (e.target as HTMLElement)?.closest?.('.chat-timestamp[data-seek]');
      if (!target) return;
      if (e.defaultPrevented || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      e.stopPropagation();
      // A held key seeks once.
      if (!e.repeat) followTimeLink(target);
    },
    { signal },
  );

  // YouTube button in chat
  document.addEventListener(
    'click',
    (e) => {
      const btn = (e.target as HTMLElement)?.closest?.<HTMLElement>(
        '.chat-youtube-btn[data-youtube-url]',
      );
      const url = btn?.dataset.youtubeUrl;
      if (!url || isRepeatedYouTubeCardPress(url)) return;
      bus.emit('youtube:load-from-chat', url, btn.dataset.youtubeTitle);
    },
    { signal },
  );
}

/**
 * Writes the composer's height as --chat-composer-height on #toast, where
 * css/style.css (the open phone sheet) and css/desktop.css (the chat panel)
 * keep a toast above the composer. The composer grows with the message, and
 * a toast at its usual place would sit on the draft (a cut paste's toast, for
 * one). The toast is the property's only reader, and a property on the root
 * would restyle every element on each write. The observer watches the border
 * box, so a change of padding alone (an open keyboard dropping --safe-bottom,
 * the Android bar's --safe-nav-bottom) moves the toast too. offsetHeight is
 * that box in layout px, the unit of the toast's bottom even under a scaled
 * body.
 */
function followComposerHeight(drawer: HTMLElement | null, signal: AbortSignal): void {
  const composer = drawer?.querySelector<HTMLElement>('.chat-drawer-input');
  const toast = document.getElementById('toast');
  if (!composer || !toast || typeof ResizeObserver !== 'function') return;
  let written = '';
  const observer = new ResizeObserver(() => {
    const value = `${composer.offsetHeight}px`;
    if (value === written) return;
    written = value;
    toast.style.setProperty('--chat-composer-height', value);
  });
  observer.observe(composer, { box: 'border-box' });
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      toast.style.removeProperty('--chat-composer-height');
    },
    { once: true },
  );
}

// ─── Init ────────────────────────────────────────────────────────

const _busScope = createBusScope();
let _chatUiAC: AbortController | null = null;

export function initChat(): void {
  // Release any prior-init subscriptions so HMR / future re-init paths
  // don't stack duplicate chat-message and drawer toggle handlers.
  // Matches the pattern in player-controls / playlist-view / connect.
  _busScope.dispose();
  _chatUiAC?.abort();
  stopChatDrawerBottomAnchor();
  _chatUiAC = new AbortController();
  const { signal: uiSignal } = _chatUiAC;
  uiSignal.addEventListener('abort', clearPendingChatDrawerTransition, { once: true });
  _busScope.on('state:setup.sessionStarted', (started) => {
    if (!started) clearPendingChatDrawerTransition();
  });

  registerChatProtocolHandlers();

  initChatEventDelegation();
  initChatSwipeToDismiss();
  initChatDrawerViewportReconciliation();
  initChatTouchContainment();
  initChatCopyGestures();
  const chatDrawer = getUiElement('chat-drawer');
  if (chatDrawer) {
    syncChatDrawerModalAccessibility(chatDrawer, isChatDrawerOpen());
    // History Back closes the modal sheet; the desktop panel is not a window.
    onWindowBack(
      chatDrawer,
      () => {
        if (!isChatDrawerOpen() || !isMobileChatDrawer()) return false;
        toggleChatDrawer();
        return true;
      },
      uiSignal,
    );
  }
  followComposerHeight(chatDrawer, uiSignal);
  document.addEventListener('keydown', handleChatDrawerKeyboard, { signal: uiSignal });

  // Backdrop tap to close
  const backdrop = getUiElement('chat-backdrop');
  if (backdrop)
    backdrop.addEventListener(
      'click',
      () => {
        if (isChatDrawerOpen()) toggleChatDrawer();
      },
      { signal: uiSignal },
    );

  const chatMessages = getUiElement('chat-messages');
  const scrollDownBtn = getUiElement('btn-chat-scroll-down');

  if (chatMessages && scrollDownBtn) {
    _chatFollowsNewest = isContainerAtBottom(chatMessages);
    let lastScrollTop = chatMessages.scrollTop;
    const refreshChatFollow = (): void => {
      const show = !isContainerAtBottom(chatMessages);
      if (!show) _chatFollowsNewest = true;
      else if (chatMessages.scrollTop < lastScrollTop) _chatFollowsNewest = false;
      lastScrollTop = chatMessages.scrollTop;
      if (!show) setMissedBelow(0);
      scrollDownBtn.classList.toggle('show', show);
      scrollDownBtn.setAttribute('aria-hidden', show ? 'false' : 'true');
      scrollDownBtn.tabIndex = show ? 0 : -1;
      if (!show && document.activeElement === scrollDownBtn) {
        chatMessages.focus({ preventScroll: true });
      }
    };

    // `passive: true` is the modern default for scroll listeners but we
    // mark it explicitly — Safari ≤ 11 still required the hint, and the
    // browsers that don't need it ignore the option harmlessly.
    chatMessages.addEventListener('scroll', refreshChatFollow, {
      passive: true,
      signal: uiSignal,
    });

    // A list that changes height fires no scroll event. Someone at the newest
    // message stays there, and the button follows. While the sheet is dragged
    // or snaps, its own anchor owns the position (setDragGeometry and
    // maintainChatDrawerBottomAnchor).
    if (typeof ResizeObserver === 'function') {
      const listResize = new ResizeObserver(() => {
        const sheetOwnsScroll =
          _chatDrawerBottomAnchorAC !== null || chatDrawer?.classList.contains('is-dragging');
        if (_chatFollowsNewest && !sheetOwnsScroll) scrollChatMessagesToBottom(chatMessages);
        refreshChatFollow();
      });
      listResize.observe(chatMessages);
      uiSignal.addEventListener('abort', () => listResize.disconnect(), { once: true });
    }

    scrollDownBtn.addEventListener(
      'click',
      () => {
        scrollToWithPreferredMotion(chatMessages, chatMessages.scrollHeight);
      },
      { signal: uiSignal },
    );
    refreshChatFollow();
    _refreshChatFollow = refreshChatFollow;
    uiSignal.addEventListener(
      'abort',
      () => {
        if (_refreshChatFollow === refreshChatFollow) _refreshChatFollow = null;
      },
      { once: true },
    );
  }

  // Wire up UI buttons
  const sendBtn = getUiElement('btn-chat-send');
  if (sendBtn) {
    const handleSend = (e: Event) => {
      if (e instanceof MouseEvent && e.button !== 0) return;
      e.preventDefault(); // Prevent input blur
      sendChatMessage();
      const chatInput = getUiElement('chat-input') as HTMLDivElement | null;
      if (chatInput) chatInput.focus();
    };
    sendBtn.addEventListener('pointerdown', handleSend, { signal: uiSignal });
    sendBtn.addEventListener(
      'click',
      (e) => {
        // Fallback for keyboard accessibility (Space/Enter on button)
        if (e.detail !== 0) return; // Ignore if triggered by mouse/touch pointerdown
        handleSend(e);
      },
      { signal: uiSignal },
    );
  }

  const previewBtn = getUiElement('chat-preview-btn');
  if (previewBtn) {
    // The click itself names no pointer type in every browser.
    let pressPointerType = '';
    previewBtn.addEventListener(
      'pointerdown',
      (event) => {
        pressPointerType = event.pointerType;
      },
      { signal: uiSignal },
    );
    previewBtn.addEventListener(
      'click',
      (event) => {
        // Pointer/touch users should not see the full-width drag handle rendered
        // as a selected control. Keyboard and AT activation keep the visible,
        // actionable handle focus. A mouse raises no on-screen keyboard, so
        // its open goes straight to the composer.
        const byPointer = event instanceof MouseEvent && event.detail > 0;
        const byMouse = byPointer && pressPointerType === 'mouse';
        const openFocus = byMouse ? 'composer' : byPointer ? 'dialog' : 'handle';
        pressPointerType = '';
        toggleChatDrawer(openFocus);
      },
      { signal: uiSignal },
    );
  }

  // Chat input: send on Enter + command autocomplete + 400->500 limit gauge/feedback
  const chatInput = getUiElement('chat-input') as HTMLDivElement | null;
  if (chatInput) {
    // Create autocomplete dropdown
    const wrapper = chatInput.closest<HTMLElement>('.chat-input-wrapper');
    if (wrapper) {
      wrapper.style.position = 'relative';
      wrapper
        .querySelectorAll(':scope > .chat-cmd-suggest, :scope > .chat-cmd-ghost')
        .forEach((element) => element.remove());
    }
    const suggest = document.createElement('div');
    suggest.id = 'chat-command-suggestions';
    suggest.className = 'chat-cmd-suggest';
    suggest.setAttribute('role', 'listbox');
    // app.ts gives it its scroll bar with the other marked lists.
    suggest.setAttribute('data-custom-scroll', '');
    suggest.setAttribute('data-custom-scroll-contained', '');
    // The bar stays between the list's 12px round corners.
    suggest.setAttribute('data-custom-scroll-inset', '10');
    suggest.setAttribute('aria-label', t('chat.cmd_list_aria'));
    suggest.setAttribute('data-i18n-aria-label', 'chat.cmd_list_aria');
    suggest.hidden = true;
    if (wrapper) wrapper.appendChild(suggest);

    chatInput.setAttribute('role', 'combobox');
    chatInput.setAttribute('aria-autocomplete', 'list');
    chatInput.setAttribute('aria-haspopup', 'listbox');
    chatInput.setAttribute('aria-controls', suggest.id);
    chatInput.setAttribute('aria-expanded', 'false');

    // Ghost text overlay for argument hints
    const ghost = document.createElement('div');
    ghost.className = 'chat-cmd-ghost';
    const ghostTyped = document.createElement('span');
    ghostTyped.className = 'chat-cmd-ghost-typed';
    const ghostHint = document.createElement('span');
    ghostHint.className = 'chat-cmd-ghost-hint';
    ghost.append(ghostTyped, ghostHint);
    ghost.hidden = true;
    if (wrapper) wrapper.appendChild(ghost);

    // The 500-unit cap works like a browser's maxlength: every edit goes
    // through the editing commands, so native undo keeps working; an open IME
    // composition is never cut, and only its commit is trimmed, once, at
    // compositionend; a cut lands where a whole character ends
    // (fitToMessageLength, shared with boundChatSubmission). Nothing here moves
    // focus on its own: only the clear that a send or a local command asks for
    // (clearAsEdit) focuses the composer when focus is elsewhere, and the
    // #chat-ime-dummy hand-off belongs to sendChatMessage alone.
    let _isComposing = false;
    let _compositionStart = 0;
    let _pendingInsertStart: number | null = null;
    // Whether the next 'input' was announced by a beforeinput.
    let _sawBeforeInput = false;
    let _isProgrammaticEdit = false;
    let _isLimitShaking = false;
    let _lastKeyRepeat = false;
    // A limit episode starts when the message reaches the limit or the limit
    // stops input, at the length it had then (never more than the limit), and
    // ends when deleting takes the message below that length. It carries the
    // red flash and one polite announcement. -1: no episode.
    let _limitEpisodeLength = -1;
    let _limitAnnounced = false;
    // Text the limit cut or stopped that the send would have carried, not
    // said yet: a send that comes first says it (boundChatSubmission).
    let _limitCutUnspoken = false;
    const limitCount = getUiElement('chat-limit-count');
    const limitCountValue =
      limitCount?.querySelector<HTMLElement>('.chat-limit-count-value') ?? null;
    const limitCountText = limitCount?.querySelector<HTMLElement>('.chat-limit-count-text') ?? null;
    const limitStatus = getUiElement('chat-limit-status');
    // On a phone the composer and its status region live in the chat sheet.
    const sheet = chatInput.closest<HTMLElement>('#chat-drawer');

    /** Read text from contenteditable div */
    function getInputValue(): string {
      return chatInput!.textContent || '';
    }

    /**
     * Replaces the whole text as one undoable edit (undo brings back what it
     * replaced) and places the caret at the end. A muted composer keeps its text.
     */
    function setInputValue(text: string): void {
      const selection = window.getSelection();
      if (selection) {
        const all = document.createRange();
        all.selectNodeContents(chatInput!);
        selection.removeAllRanges();
        selection.addRange(all);
      }
      runEditingCommand('insertText', text);
      applyUserTextFontFallback(chatInput!, getInputValue());
      // Place cursor at end
      if (text) {
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(chatInput!);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }
    }

    interface TextSpan {
      start: number;
      end: number;
    }

    /** A DOM range as text offsets in the editor, or null when it leaves the editor. */
    function spanOf(range: AbstractRange): TextSpan | null {
      if (!chatInput!.contains(range.startContainer) || !chatInput!.contains(range.endContainer)) {
        return null;
      }
      try {
        const before = document.createRange();
        before.selectNodeContents(chatInput!);
        before.setEnd(range.startContainer, range.startOffset);
        const start = before.toString().length;
        before.setEnd(range.endContainer, range.endOffset);
        return { start, end: before.toString().length };
      } catch {
        return null;
      }
    }

    function getSelectionSpan(): TextSpan | null {
      const selection = window.getSelection();
      return selection?.rangeCount === 1 ? spanOf(selection.getRangeAt(0)) : null;
    }

    /** What an input event replaces: its target range, else the selection. */
    function getTargetSpan(e: InputEvent): TextSpan | null {
      const target = typeof e.getTargetRanges === 'function' ? e.getTargetRanges()[0] : undefined;
      return (target && spanOf(target)) || getSelectionSpan();
    }

    function domPointAt(offset: number): [Node, number] {
      const walker = document.createTreeWalker(chatInput!, NodeFilter.SHOW_TEXT);
      let remaining = offset;
      let last: Text | null = null;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node as Text;
        if (remaining <= text.data.length) return [text, remaining];
        remaining -= text.data.length;
        last = text;
      }
      // An empty editor may still hold the browser's placeholder <br>; insert
      // in front of it, not on the line after it.
      return last ? [last, last.data.length] : [chatInput!, 0];
    }

    function selectSpan(span: TextSpan): void {
      const selection = window.getSelection();
      if (!selection) return;
      const range = document.createRange();
      range.setStart(...domPointAt(span.start));
      range.setEnd(...domPointAt(span.end));
      selection.removeAllRanges();
      selection.addRange(range);
    }

    /**
     * Replaces the selection without the editing commands, so native undo
     * does not record it: for jsdom, which has none, and for a browser that
     * refuses the command although the composer is editable.
     */
    function replaceSelectionWithoutHistory(text: string): void {
      const span = getSelectionSpan();
      if (!span) return;
      const value = getInputValue();
      chatInput!.textContent = value.slice(0, span.start) + text + value.slice(span.end);
      const caret = span.start + text.length;
      selectSpan({ start: caret, end: caret });
      _isProgrammaticEdit = true;
      try {
        chatInput!.dispatchEvent(new Event('input', { bubbles: true }));
      } finally {
        _isProgrammaticEdit = false;
      }
    }

    /**
     * One edit through the browser's editing commands, which native undo
     * records. WebKit dispatches a nested, trusted beforeinput for it, which
     * the flag lets through untouched.
     */
    function runEditingCommand(command: 'insertText' | 'delete', text = ''): void {
      let applied: boolean;
      _isProgrammaticEdit = true;
      try {
        applied =
          typeof document.execCommand === 'function' && document.execCommand(command, false, text);
      } catch {
        applied = false;
      } finally {
        _isProgrammaticEdit = false;
      }
      // A browser refuses the command where nothing is editable, as in a
      // muted composer, and the text then stays as it is.
      if (!applied && chatInput!.isContentEditable !== false) replaceSelectionWithoutHistory(text);
    }

    /**
     * The composer's clear as one edit (see _clearComposerAsEdit). There is no
     * fallback here: the caller clears what is left directly, at the point it
     * always did. The collapsed caret placed afterwards ends the delete's
     * typing step, so the next keystroke starts an undo step of its own.
     */
    function clearAsEdit(input: HTMLElement): boolean {
      if (input !== chatInput) return false;
      if (!getInputValue()) return true;
      // jsdom has no isContentEditable, so only a real false stops here.
      if (chatInput!.isContentEditable === false) return false;
      if (typeof document.execCommand !== 'function') return false;
      const selection = window.getSelection();
      if (!selection) return false;
      if (document.activeElement !== chatInput) chatInput!.focus({ preventScroll: true });
      const all = document.createRange();
      all.selectNodeContents(chatInput!);
      selection.removeAllRanges();
      selection.addRange(all);
      _isProgrammaticEdit = true;
      try {
        document.execCommand('delete', false);
      } catch {
        // The text stays for the caller to clear.
      } finally {
        _isProgrammaticEdit = false;
      }
      // A command run from a script can report success without removing
      // anything, so the result is what the composer holds now.
      if (getInputValue()) return false;
      const caret = document.createRange();
      caret.selectNodeContents(chatInput!);
      caret.collapse(true);
      selection.removeAllRanges();
      selection.addRange(caret);
      return true;
    }
    _clearComposerAsEdit = clearAsEdit;

    /**
     * Shows the caret after an insertion that replaced a cancelled native one:
     * an editing command run from a script does not scroll the composer to it.
     * Only the composer scrolls, never the page or the message list.
     */
    function revealCaret(): void {
      const caret = getSelectionSpan();
      if (!caret) return;
      if (caret.end >= getInputValue().length) {
        chatInput!.scrollTop = chatInput!.scrollHeight;
        return;
      }
      const line = window.getSelection()?.getRangeAt(0).getClientRects?.()[0];
      if (!line) return;
      const box = chatInput!.getBoundingClientRect();
      // Client rects are scaled with the page; scrollTop is not.
      const scale = box.height / chatInput!.offsetHeight || 1;
      if (line.bottom > box.bottom) chatInput!.scrollTop += (line.bottom - box.bottom) / scale;
      else if (line.top < box.top) chatInput!.scrollTop -= (box.top - line.top) / scale;
    }

    /**
     * Inserts `raw` over `span` (the selection when null), cut to the room the
     * limit leaves, as one undoable edit. The send trims the message, so when
     * the text does not fit, spaces that would start the message (with
     * nothing but spaces before them) take no room, and spaces alone past the
     * room are no cut where they would end it. Returns true when text the send
     * would have carried did not fit.
     */
    function insertWithinLimit(raw: string, span: TextSpan | null): boolean {
      let text = raw.replace(/[\r\n]+/g, ' ');
      const value = getInputValue();
      const selection = getSelectionSpan();
      const target = span ?? selection ?? { start: value.length, end: value.length };
      const room = MAX_MSG_LENGTH - (value.length - (target.end - target.start));
      if (text.length > room && value.slice(0, target.start).trim() === '') {
        text = text.trimStart();
      }
      const fitted = fitToMessageLength(text, room);
      if (fitted) {
        if (!selection || selection.start !== target.start || selection.end !== target.end) {
          selectSpan(target);
        }
        runEditingCommand('insertText', fitted);
        revealCaret();
        // The clear button joins an empty composer in the next frame and
        // narrows it, which wraps the new text into more lines. Its frame was
        // requested by the edit above, so it runs before this one.
        const width = chatInput!.clientWidth;
        requestAnimationFrame(() => {
          if (chatInput!.clientWidth !== width) revealCaret();
        });
      }
      if (fitted.length === text.length) return false;
      return text.slice(fitted.length).trim() !== '' || value.slice(target.end).trim() !== '';
    }

    /**
     * Cuts the end of the text just inserted at [start, end) until the message
     * fits, as one undoable edit. Text outside that range is never removed.
     * Returns null when it cut nothing, else whether the cut took text the
     * send would have carried: more than spaces, or spaces inside the message.
     */
    function trimInsertionOverflow(start: number, end?: number): boolean | null {
      // Selecting inside the editor focuses it (Chromium and WebKit), so a
      // commit that lands after focus has left (an input method confirming on
      // blur) is not cut here: it stays marked as over the limit, and the send
      // path bounds it, rather than pulling focus back.
      if (document.activeElement !== chatInput) return null;
      const value = getInputValue();
      const overflow = value.length - MAX_MSG_LENGTH;
      if (overflow <= 0) return null;
      const stop = Math.min(end ?? getSelectionSpan()?.end ?? value.length, value.length);
      if (stop <= start) return null;
      const inserted = value.slice(start, stop);
      const kept = fitToMessageLength(inserted, inserted.length - overflow);
      if (kept.length === inserted.length) return null;
      const carried = inserted.slice(kept.length).trim() !== '' || value.slice(stop).trim() !== '';
      selectSpan({ start: start + kept.length, end: stop });
      runEditingCommand('delete');
      return carried;
    }

    /**
     * Where an insertion that came without a beforeinput starts: Chromium
     * fires none for an editing command run by a page script or an extension.
     * The insertion ends at the caret, so it starts where the event's text
     * does, when that text is just before the caret. Null when that cannot be
     * told; the text then stays marked as over the limit for the send to cut.
     */
    function unannouncedInsertStart(e: InputEvent): number | null {
      const data = e.data;
      if (!data) return null;
      const caret = getSelectionSpan();
      if (!caret || caret.start !== caret.end || caret.end < data.length) return null;
      const start = caret.end - data.length;
      return getInputValue().slice(start, caret.end) === data ? start : null;
    }

    /** The number left in the last 100, and its spoken description. */
    function renderLimitCount(remaining: number | null): void {
      if (!limitCount) return;
      // Write only what changed: every keystroke lands here, and the
      // clearable-editor observer watches `hidden` across the page.
      const hidden = remaining === null;
      if (limitCount.hidden !== hidden) limitCount.hidden = hidden;
      const value = hidden ? '' : String(remaining);
      if (limitCountValue && limitCountValue.textContent !== value) {
        limitCountValue.textContent = value;
      }
      const sentence = hidden
        ? ''
        : remaining >= 0
          ? t('chat.limit_remaining', { count: remaining })
          : t('chat.limit_reached');
      if (limitCountText && limitCountText.textContent !== sentence) {
        limitCountText.textContent = sentence;
      }
    }

    function clearLimitFlash(): void {
      clearManagedTimer(CHAT_LIMIT_FLASH_TIMER);
      // A running shake ends on its own animationend.
      _isLimitShaking = false;
      wrapper?.classList.remove('limit-flash');
    }

    function updateLimitGauge(): void {
      if (!wrapper) return;
      const len = getInputValue().length;
      const remaining = MAX_MSG_LENGTH - len;
      const inWarning = len >= CHAT_LIMIT_WARN_START;
      const progress = inWarning
        ? Math.min(
            1,
            (len - (CHAT_LIMIT_WARN_START - 1)) / (MAX_MSG_LENGTH - (CHAT_LIMIT_WARN_START - 1)),
          )
        : 0;

      const progressValue = progress.toFixed(4);
      if (wrapper.style.getPropertyValue('--chat-limit-progress') !== progressValue) {
        wrapper.style.setProperty('--chat-limit-progress', progressValue);
      }
      wrapper.classList.toggle('limit-warning', inWarning);
      wrapper.classList.toggle('limit-reached', remaining <= 0);
      // An open composition may run past the limit until it is committed and
      // trimmed, so only text that stays too long turns the line red.
      wrapper.classList.toggle('limit-over', remaining < 0 && !_isComposing);
      renderLimitCount(inWarning ? (_isComposing ? Math.max(0, remaining) : remaining) : null);

      // Deleting below the length the episode started at ends it: the red
      // flash goes at once, and the next episode is announced again.
      if (_limitEpisodeLength >= 0 && len < _limitEpisodeLength) {
        _limitEpisodeLength = -1;
        _limitAnnounced = false;
        _limitCutUnspoken = false;
        clearLimitFlash();
        if (limitStatus?.textContent) limitStatus.textContent = '';
      }
      // Reaching the limit starts an episode. An open composition does not:
      // its commit may still be trimmed.
      if (remaining <= 0 && !_isComposing && _limitEpisodeLength < 0) {
        _limitEpisodeLength = MAX_MSG_LENGTH;
        armLimitSettle();
      }
      if (len === 0) {
        _isLimitShaking = false;
        wrapper.classList.remove('limit-shake');
      }
    }

    /** One polite announcement per limit episode, once input pauses. */
    function announceLimitReached(): void {
      if (_limitAnnounced || _limitEpisodeLength < 0 || !limitStatus) return;
      // A closed phone sheet hears nothing, so nothing counts as said there,
      // even for a commit that lands after the sheet closed.
      if (sheet && isMobileChatDrawer() && !isChatDrawerOpen()) return;
      _limitAnnounced = true;
      _limitCutUnspoken = false;
      limitStatus.textContent = t('chat.limit_reached');
    }

    // A send in the pause after a cut, before it was announced, says so
    // instead (boundChatSubmission): the send ends the episode.
    _takeUnspokenLimitCut = () => {
      if (_limitAnnounced || _limitEpisodeLength < 0) return false;
      if (!_limitCutUnspoken) return false;
      _limitAnnounced = true;
      return true;
    };

    /**
     * (Re)starts the pause after the latest limit event. When it runs out the
     * red flash ends and the episode's announcement is spoken, so fast typing
     * or a held key at the limit is announced once, after it stops.
     */
    function armLimitSettle(): void {
      if (!wrapper) return;
      setManagedTimer(
        CHAT_LIMIT_FLASH_TIMER,
        () => {
          wrapper.classList.remove('limit-flash');
          // Safety reset when reduced-motion disables animationend delivery.
          _isLimitShaking = false;
          wrapper.classList.remove('limit-shake');
          announceLimitReached();
          updateLimitGauge();
        },
        CHAT_LIMIT_FLASH_HOLD_MS,
      );
    }

    /**
     * Flashes and shakes for input the limit cut or stopped. `cut`: text the
     * send would have carried was lost, which the send says if the pause has
     * not; spaces alone that did not fit at the end of the message are no cut.
     */
    function triggerLimitHit(fromRepeat = false, cut = true): void {
      if (!wrapper) return;
      _limitEpisodeLength = Math.min(getInputValue().length, MAX_MSG_LENGTH);
      if (cut) _limitCutUnspoken = true;
      wrapper.classList.add('limit-flash');
      // Every hit restarts the pause, so the announcement waits for it.
      armLimitSettle();

      // While holding down a key, let each 400ms shake cycle finish before starting the next.
      if (!(fromRepeat && _isLimitShaking)) {
        wrapper.classList.remove('limit-shake');
        void wrapper.offsetWidth;
        _isLimitShaking = true;
        wrapper.classList.add('limit-shake');
      }

      updateLimitGauge();
    }

    // The phone sheet takes #chat-limit-status off screen when it closes. A
    // pause still running then would say the limit where no one hears it and
    // count it as said. Closing settles the flash at once and says nothing; a
    // cut not said yet stays owed (_limitCutUnspoken) to a send that comes
    // first. Opening waits again, so an episode the close cut short is
    // announced once the sheet is back.
    const onChatSheetVisibility = (visible: boolean): void => {
      if (visible) {
        if (_limitEpisodeLength >= 0 && !_limitAnnounced) armLimitSettle();
        return;
      }
      clearLimitFlash();
      wrapper?.classList.remove('limit-shake');
    };
    _chatSheetVisibility = onChatSheetVisibility;

    // Only a shake that ran to its end on the composer row clears the class.
    wrapper?.addEventListener(
      'animationend',
      (e) => {
        if (e.target === wrapper && e.animationName === 'shake') {
          _isLimitShaking = false;
          wrapper.classList.remove('limit-shake');
        }
      },
      { signal: uiSignal },
    );

    uiSignal.addEventListener(
      'abort',
      () => {
        clearManagedTimer(CHAT_LIMIT_FLASH_TIMER);
        _takeUnspokenLimitCut = () => false;
        if (_clearComposerAsEdit === clearAsEdit) _clearComposerAsEdit = () => false;
        if (_closeCommandList === hideSuggest) _closeCommandList = () => undefined;
        if (_chatSheetVisibility === onChatSheetVisibility) _chatSheetVisibility = null;
        _isLimitShaking = false;
        _limitEpisodeLength = -1;
        wrapper?.classList.remove(
          'limit-flash',
          'limit-shake',
          'limit-warning',
          'limit-reached',
          'limit-over',
        );
        wrapper?.style.removeProperty('--chat-limit-progress');
        renderLimitCount(null);
        if (limitStatus) limitStatus.textContent = '';
      },
      { once: true },
    );

    function updateGhost(): void {
      const val = getInputValue();
      // Match "/commandname " (with trailing space)
      const match = normalizeCommandHead(val).match(/^\/(\w+)\s/);
      if (match) {
        const hint = getCommandArgHint(match[1]);
        if (hint) {
          // Count how many args the user has typed so far
          const afterCmd = val.slice(match[0].length);
          const typedArgs = afterCmd ? afterCmd.split(/\s+/).filter(Boolean) : [];
          // Split hint into bracket groups: ["[on | off]"] or ["[기기]", "[내용]"]
          const hintParts = hint.match(/\[[^\]]*\]/g) || [];
          // Remove already-filled arg hints
          const remaining = hintParts.slice(typedArgs.length);
          if (remaining.length > 0) {
            setTextInPlace(ghostTyped, val);
            setTextInPlace(ghostHint, remaining.join(' '));
            ghost.hidden = false;
            return;
          }
        }
      }
      ghost.hidden = true;
    }

    let _suggestIdx = 0;
    // Whether the arrows chose the row: only then does Enter take it.
    let _suggestChosen = false;
    let _suggestItems: { name: string; usage: string; description: string }[] = [];

    function syncSuggestSelection(scroll = false): void {
      const options = Array.from(
        suggest.querySelectorAll<HTMLElement>('.chat-cmd-item:not([hidden])'),
      );
      options.forEach((element, index) => {
        const active = index === _suggestIdx;
        element.classList.toggle('active', active);
        element.setAttribute('aria-selected', String(active));
      });

      const activeOption = options[_suggestIdx];
      if (activeOption) {
        chatInput!.setAttribute('aria-activedescendant', activeOption.id);
        if (scroll) activeOption.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
      } else {
        chatInput!.removeAttribute('aria-activedescendant');
      }
    }

    function createSuggestRow(index: number): HTMLElement {
      const item = document.createElement('div');
      item.id = `chat-command-option-${index}`;
      item.className = 'chat-cmd-item';
      item.dataset.idx = String(index);
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');

      const usage = document.createElement('span');
      usage.className = 'chat-cmd-usage';
      const desc = document.createElement('span');
      desc.className = 'chat-cmd-desc';

      item.append(usage, document.createTextNode(' '), desc);
      return item;
    }

    /**
     * Ends a list that goes on below in the middle of a line of text, so that
     * it never looks complete. Rows differ in height between languages, and
     * the room differs between screens, so both are measured; the stylesheet's
     * own height is the upper limit.
     */
    function fitSuggestHeight(): void {
      const { scrollTop } = suggest;
      suggest.style.removeProperty('--chat-cmd-fit');
      const limit = suggest.clientHeight;
      if (suggest.scrollHeight <= limit) return;
      let fit = 0;
      const text = document.createRange();
      for (const row of suggest.querySelectorAll<HTMLElement>('.chat-cmd-item:not([hidden])')) {
        const usage = row.querySelector<HTMLElement>('.chat-cmd-usage')!;
        const desc = row.querySelector<HTMLElement>('.chat-cmd-desc')!;
        const line = usage.offsetHeight;
        // Some scripts have much taller lines, so the lines are counted.
        text.selectNodeContents(desc);
        const lineTops = Array.from(text.getClientRects(), ({ top }) => Math.round(top));
        const descLine = desc.offsetHeight / Math.max(1, new Set(lineTops).size);
        // The middle of the row's first line and of its last one.
        for (const middle of [
          usage.offsetTop + line / 2,
          desc.offsetTop + desc.offsetHeight - descLine / 2,
        ]) {
          if (middle - line / 4 <= limit) fit = Math.max(fit, Math.min(middle, limit));
        }
      }
      if (fit > 0) suggest.style.setProperty('--chat-cmd-fit', `${fit}px`);
      suggest.scrollTop = scrollTop;
    }

    const refitSuggest = (): void => {
      if (suggest.hidden) return;
      fitSuggestHeight();
      syncSuggestSelection(_suggestChosen);
    };
    // The room above the composer changes with the chat sheet (a drag, a
    // rotation, a window resize), and a font that arrives late changes the rows.
    const suggestDrawer = suggest.closest('.chat-drawer');
    if (suggestDrawer && typeof ResizeObserver === 'function') {
      const drawerResize = new ResizeObserver(refitSuggest);
      drawerResize.observe(suggestDrawer);
      uiSignal.addEventListener('abort', () => drawerResize.disconnect(), { once: true });
    }
    document.fonts?.addEventListener?.('loadingdone', refitSuggest, { signal: uiSignal });

    function showSuggest(items: { name: string; usage: string; description: string }[]): void {
      _suggestItems = items;
      _suggestIdx = 0;
      _suggestChosen = false;
      if (!items.length) {
        hideSuggest();
        return;
      }
      // The rows stay in place and the ones left over hide: removing a node
      // while the person types would split Ctrl+Z into single letters.
      items.forEach((it, i) => {
        const row = suggest.children[i] ?? suggest.appendChild(createSuggestRow(i));
        setTextInPlace(row.querySelector('.chat-cmd-usage')!, it.usage);
        setTextInPlace(row.querySelector('.chat-cmd-desc')!, it.description);
      });
      Array.from(suggest.children, (row, i) => row.toggleAttribute('hidden', i >= items.length));
      suggest.hidden = false;
      fitSuggestHeight();
      suggest.scrollTop = 0;
      chatInput!.setAttribute('aria-expanded', 'true');
      syncSuggestSelection();
      // The bar says there is more below the last row.
      bus.emit('ui:scrollbar-reveal', suggest);
    }

    function hideSuggest(): void {
      suggest.hidden = true;
      _suggestItems = [];
      chatInput!.setAttribute('aria-expanded', 'false');
      chatInput!.removeAttribute('aria-activedescendant');
    }
    _closeCommandList = hideSuggest;

    function syncComposerState(): void {
      const val = getInputValue();
      applyUserTextFontFallback(chatInput!, val);
      updateGhost();
      updateLimitGauge();
      const command = normalizeCommandHead(val);
      if (!command.startsWith('/') || /\s/.test(command)) {
        hideSuggest();
        return;
      }
      const query = command.slice(1).toLowerCase();
      const matches = getAvailableCommands(query);
      showSuggest(matches);
    }

    function applySuggest(): void {
      const item = _suggestItems[_suggestIdx];
      if (!item || !chatInput) return;
      setInputValue(`/${item.name} `);
      chatInput.focus();
      hideSuggest();
      updateGhost();
      updateLimitGauge();
    }

    // Paste handler: plain text only, cut to the room left, as one undoable edit
    chatInput.addEventListener(
      'paste',
      (e) => {
        e.preventDefault();
        // A muted composer is not editable (it stays focusable) and takes no
        // paste. jsdom has no isContentEditable, so only a real false stops.
        if (chatInput.isContentEditable === false) return;
        _pendingInsertStart = null;
        const text = e.clipboardData?.getData('text/plain') || '';
        // An image or an empty clipboard leaves the draft and its selection alone.
        if (!text) return;
        if (insertWithinLimit(text, null)) {
          triggerLimitHit(false);
          // The toast is the polite announcement for this episode.
          _limitAnnounced = true;
          showToast(t('chat.msg_truncated', { max: MAX_MSG_LENGTH }));
        }
      },
      { signal: uiSignal },
    );

    // Typed and replacement text that would pass the limit (all of these are
    // cancelable). Anything else is trimmed after the fact in 'input'.
    const LIMITED_INPUT_TYPES = new Set([
      'insertText',
      'insertReplacementText',
      'insertFromYank',
      'insertFromPasteAsQuotation',
    ]);

    refuseTextFormatting(chatInput, uiSignal);

    // Prevent line breaks and keep insertions within MAX_MSG_LENGTH
    chatInput.addEventListener(
      'beforeinput',
      (e) => {
        if (_isProgrammaticEdit) return;
        if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
          e.preventDefault();
          return;
        }
        _sawBeforeInput = true;
        _pendingInsertStart = null;
        // Input outside any composition means none is open, even when one
        // ended without a compositionend, as Chromium ends one whose text is
        // removed with focus kept (the clear button, a local command sent
        // with the arrow).
        if (_isComposing && !e.isComposing && !e.inputType.includes('Composition')) {
          _isComposing = false;
        }
        if (!e.inputType.startsWith('insert')) return;
        const target = getTargetSpan(e);
        if (e.isComposing || _isComposing) {
          // Composition text is never cut while it is open: Chinese and
          // Japanese readings are longer than what they commit to.
          if (target && e.inputType === 'insertCompositionText') {
            _compositionStart = Math.min(_compositionStart, target.start);
          }
          return;
        }
        _pendingInsertStart = target ? target.start : null;
        // In a contenteditable, replacement text arrives in dataTransfer.
        const incoming = e.data ?? e.dataTransfer?.getData('text/plain') ?? null;
        if (incoming === null || !e.cancelable || !LIMITED_INPUT_TYPES.has(e.inputType)) return;
        const replaced = target ? target.end - target.start : 0;
        const fits = getInputValue().length - replaced + incoming.length <= MAX_MSG_LENGTH;
        // Dictated text can carry line breaks; they become spaces, as in a paste.
        if (fits && !/[\r\n]/.test(incoming)) return;
        e.preventDefault();
        _pendingInsertStart = null;
        _sawBeforeInput = false;
        const cut = insertWithinLimit(incoming, target);
        if (!fits) triggerLimitHit(_lastKeyRepeat, cut);
      },
      { signal: uiSignal },
    );

    // Drop handler: prevent dropping rich content
    chatInput.addEventListener(
      'drop',
      (e) => {
        e.preventDefault();
      },
      { signal: uiSignal },
    );

    // Input event: normalize empty, trim an uncancelable or unannounced
    // insertion past the limit, update gauge + commands + ghost
    chatInput.addEventListener(
      'input',
      (e) => {
        // Stray-<br> placeholder restore — shared helper, see dom.ts.
        normalizeEmptyContentEditable(chatInput, e);
        let insertStart = _pendingInsertStart;
        _pendingInsertStart = null;
        const announced = _sawBeforeInput;
        _sawBeforeInput = false;
        const inputEvent = e as InputEvent;
        // As in beforeinput; the clear button and the send announce their
        // edit with an input alone. A composition's own events carry
        // insertCompositionText or deleteCompositionText (Chromium) and
        // insertFromComposition or deleteByComposition (WebKit).
        if (
          _isComposing &&
          !_isProgrammaticEdit &&
          !inputEvent.isComposing &&
          !(inputEvent.inputType ?? '').includes('Composition')
        ) {
          _isComposing = false;
        }
        if (
          !_isProgrammaticEdit &&
          !_isComposing &&
          !inputEvent.isComposing &&
          (inputEvent.inputType ?? '').startsWith('insert')
        ) {
          if (insertStart === null && !announced) {
            insertStart = unannouncedInsertStart(inputEvent);
          }
          const trimmed = insertStart === null ? null : trimInsertionOverflow(insertStart);
          if (trimmed !== null) {
            // The trim's own input event already synced the composer.
            triggerLimitHit(_lastKeyRepeat, trimmed);
            return;
          }
        }
        syncComposerState();
      },
      { signal: uiSignal },
    );

    // Click on suggest item
    suggest.addEventListener(
      'mousedown',
      (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); // Keep focus on input
        const el = (e.target as HTMLElement).closest('.chat-cmd-item') as HTMLElement | null;
        if (el) {
          _suggestIdx = parseInt(el.dataset.idx || '0', 10);
          applySuggest();
        }
      },
      { signal: uiSignal },
    );

    // Blur: hide suggest (with delay for click to register)
    chatInput.addEventListener(
      'blur',
      () => {
        _lastKeyRepeat = false;
        // Leaving the field ends any composition, even one whose
        // compositionend never arrives, so the limit cannot stay switched off.
        if (_isComposing) {
          _isComposing = false;
          updateLimitGauge();
        }
        setManagedTimer('chat-hide-suggest', hideSuggest, 150);
      },
      { signal: uiSignal },
    );

    chatInput.addEventListener(
      'keydown',
      (e) => {
        _lastKeyRepeat = e.repeat;
        const justCommitted = _justCommittedText;
        _justCommittedText = '';

        // Autocomplete navigation
        if (_suggestItems.length && !suggest.hidden) {
          // An input method uses these keys for its own list first.
          const composing = e.isComposing || e.keyCode === 229;
          if (e.key === 'Tab' && !composing) {
            e.preventDefault();
            applySuggest();
            return;
          }
          if (e.key === 'ArrowDown' && !composing) {
            e.preventDefault();
            _suggestIdx = (_suggestIdx + 1) % _suggestItems.length;
            _suggestChosen = true;
            syncSuggestSelection(true);
            return;
          }
          if (e.key === 'ArrowUp' && !composing) {
            e.preventDefault();
            _suggestIdx = (_suggestIdx - 1 + _suggestItems.length) % _suggestItems.length;
            _suggestChosen = true;
            syncSuggestSelection(true);
            return;
          }
          if (e.key === 'Escape') {
            if (composing) return;
            e.preventDefault();
            hideSuggest();
            return;
          }
          if (e.key === 'Enter') {
            if (_suggestChosen && !e.shiftKey && !composing) {
              e.preventDefault();
              applySuggest();
              return;
            }
            hideSuggest();
            // Fall through to normal Enter send below
          }
        }

        // Normal Enter: send message
        if (e.key === 'Enter' && !e.shiftKey) {
          // On macOS/iOS, defer Enter while IME composition is active and send as
          // soon as composition finishes. This preserves one-press send without
          // duplicating the committed character. compositionend leaves the
          // message for the next Enter when this one chose the characters.
          if (e.isComposing) {
            _composingEnter = e;
            return;
          }
          // Safari ends the composition first and reports the Enter that ended
          // it afterwards, marked 229 as a key the input method took.
          if (e.keyCode === 229 && isConversionEnter(e, justCommitted)) return;

          e.preventDefault();
          sendChatMessage();
        }
      },
      { signal: uiSignal },
    );

    chatInput.addEventListener(
      'keyup',
      () => {
        _lastKeyRepeat = false;
      },
      { signal: uiSignal },
    );

    chatInput.addEventListener(
      'compositionstart',
      () => {
        _isComposing = true;
        _compositionStart = getSelectionSpan()?.start ?? getInputValue().length;
      },
      { signal: uiSignal },
    );

    let _composingEnter: KeyboardEvent | null = null;
    // The text a composition just committed, until the next key press.
    let _justCommittedText = '';
    chatInput.addEventListener(
      'compositionend',
      (e) => {
        _isComposing = false;
        _justCommittedText = e.data || '';
        // Chromium and WebKit (Editor::setComposition) insert the commit
        // before compositionend. Like maxlength, keep only the part of the
        // committed text that fits, as one edit. When the commit is not in
        // place yet, the 'input' that inserts it trims it instead.
        const committed = e.data || '';
        const end = _compositionStart + committed.length;
        const inPlace =
          committed !== '' && getInputValue().slice(_compositionStart, end) === committed;
        const trimmed = inPlace ? trimInsertionOverflow(_compositionStart, end) : null;
        if (trimmed !== null) {
          triggerLimitHit(false, trimmed);
        } else {
          if (!inPlace && committed) _pendingInsertStart = _compositionStart;
          updateLimitGauge();
        }
        // If Enter was pressed during composition, trigger send now that it's finished.
        const composingEnter = _composingEnter;
        _composingEnter = null;
        if (composingEnter && !isConversionEnter(composingEnter, committed)) {
          // Zero-delay timeout is more stable for IME-to-DOM sync on Safari/Mac than rAF.
          setManagedTimer(
            'chat-ime-send',
            () => {
              sendChatMessage();
            },
            0,
          );
        }
      },
      { signal: uiSignal },
    );

    updateLimitGauge();

    // Re-render ghost text and the other composed names on language change.
    // Store the observer ref so re-init (HMR, future re-wiring) disconnects
    // the prior one instead of stacking. Matches the connect.ts _langObserver pattern.
    if (_langObserver) _langObserver.disconnect();
    _langObserver = new MutationObserver(() => {
      updateGhost();
      updateLimitGauge();
      refreshPinnedNoticeLabel();
      const drawer = getUiElement('chat-drawer');
      if (drawer) syncChatDrawerLabels(drawer);
    });
    _langObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['lang'],
    });
  }

  // Render primitives emit this when a chat, whisper, or banner-only notice
  // reaches the UI.
  // Keeps drawer/unread state out of chat-render.ts (single-direction dep).
  _busScope.on('chat:message-rendered', (sender, text, isMine, kind, serviceNoticeId, late) => {
    const preview: ChatPreview = { sender, text, kind };
    // A late notice is older than any chat this device has shown, so it takes
    // the line only from another notice or the starter text.
    const isShown = !late || !_messagePreview || _messagePreview.kind === 'notice';
    if (serviceNoticeId === undefined) {
      const before = _messagePreview;
      if (isShown) {
        _messagePreview = preview;
        _presencePreview = null;
      }
      if (_serviceNotice) _serviceNotice.preview = null;
      const unread = !isMine && !late && incrementUnread();
      if (kind === 'notice') {
        _roomNotice = {
          preview,
          before: before && before === _roomNotice?.preview ? _roomNotice.before : before,
          unread,
          offMainTab: unread && !isMainTabOpen(),
        };
      }
    } else {
      // A new service notice replaces the one before it, in the banner too.
      dropServiceNotice();
      const unread = !late && incrementUnread();
      _serviceNotice = {
        id: serviceNoticeId,
        preview: isShown ? preview : null,
        unread,
        offMainTab: unread && !isMainTabOpen(),
      };
    }
    renderChatPreview();
    if (kind === 'notice') announceNotice(preview);
    // A pinned notice shows above the list, so it is not missed below it.
    if (!isMine && kind !== 'notice' && !_chatFollowsNewest) setMissedBelow(_missedBelowCount + 1);
  });
  // The label of a whisper or notice follows the language.
  _busScope.on('i18n:changed', renderChatPreview);
  _busScope.on('i18n:changed', renderChatButtonName);

  _busScope.on('ui:tab-changed', () => {
    if (isMainTabOpen()) markUnreadSeenOnMainTab();
  });
  // The wide layout always shows the chat, so everything in it is seen.
  _isDesktop.addEventListener(
    'change',
    () => {
      if (_isDesktop.matches) resetUnread();
    },
    { signal: uiSignal },
  );

  // A PRO room keeps no chat history: what others write while this device's
  // channel is down never arrives, and only this device knows of the gap. A
  // phone loses the channel at every screen lock, so gaps without a message
  // between them share one row, and nobody else in the room means no row.
  let hadCompanyInGap = false;
  const hasCompany = (): boolean => {
    const myId = getState('network.myId');
    return (getState('network.lastKnownDeviceList') || []).some((device) => device.id !== myId);
  };
  _busScope.on('state:network.signalingHealth', () => {
    const { status } = getState('network.signalingHealth');
    if (getRoomContext().kind !== 'pro' || status === 'healthy') {
      hadCompanyInGap = false;
      return;
    }
    hadCompanyInGap ||= hasCompany();
    if (status !== 'recovered') return;
    if (hadCompanyInGap) {
      addSystemChatMessage(t('chat.missed_while_disconnected'), { repeatKey: 'missed-messages' });
    }
    hadCompanyInGap = false;
  });

  // Close chat drawer (used by YouTube load-from-chat)
  _busScope.on('ui:close-chat-drawer', () => {
    if (isChatDrawerOpen()) toggleChatDrawer();
  });

  bindScreensaverOpener(_busScope, uiSignal, isChatDrawerOpen);

  // System messages from loader (avoids circular import with toast.ts)
  _busScope.on('chat:system-message', (text, options) => {
    addSystemChatMessage(text, options);
  });

  // A phone's main tab shows the chat only as this one line, so a join and a
  // leave appear there. They count as nothing unread and never cover a message
  // that is still unread. The own arrival is no news.
  _busScope.on('chat:presence-changed', (i18nKey, name) => {
    if (_unreadCount > 0 || name === getState('network.myDeviceLabel')) return;
    _presencePreview = { i18nKey, name };
    renderChatPreview();
  });

  // Notice messages (host-side for OP-initiated notices)
  _busScope.on('chat:notice-message', (sender, text, timestamp, service) => {
    addNoticeChatMessage(sender, text, timestamp, service);
    // One that stays below a newer room notice renders nothing, but it still
    // replaces the service notice before it.
    if (service && _serviceNotice?.id !== service.id) dropServiceNotice();
  });
  _busScope.on('chat:service-notice-withdrawn', (id) => {
    clearPinnedNotice(id);
    if (_serviceNotice?.id === id) dropServiceNotice();
  });

  _busScope.on('chat:room-notice-withdrawn', () => {
    withdrawLatestPinnedNotice();
    clearRoomPinnedNotice();
    dropRoomNotice();
  });

  // The empty composer says why a message would not go out. A frozen one stays
  // usable: commands and whispers still work.
  const syncChatPlaceholder = () => {
    const chatInput = getUiElement('chat-input');
    if (!chatInput) return;
    const key = getState('network.chatMuted')
      ? 'chat.muted_placeholder'
      : isFrozenOut(readOwnChatRole())
        ? 'chat.cmd_frozen_blocked'
        : 'chat.placeholder';
    chatInput.setAttribute('data-placeholder', t(key));
    // Swap the i18n retranslation key in lockstep — otherwise a language
    // switch while muted rewrites data-placeholder back to the normal copy
    // (same pattern as the media button in player-controls.ts).
    chatInput.setAttribute('data-i18n-data-placeholder', key);
  };
  _busScope.on('state:network.chatFrozen', syncChatPlaceholder);
  _busScope.on('state:network.hostConn', syncChatPlaceholder);
  _busScope.on('state:network.lastKnownDeviceList', syncChatPlaceholder);
  _busScope.on('state:room.context', syncChatPlaceholder);
  _busScope.on('network:role-badge-update', syncChatPlaceholder);

  // The protocol owns mute state; editor presentation also catches up when
  // moderation arrived before binding, or session cleanup clears that state.
  const syncChatMuteState = () => {
    syncChatPlaceholder();
    const isMuted = getState('network.chatMuted');
    const chatInput = getUiElement('chat-input') as HTMLDivElement | null;
    if (chatInput) {
      chatInput.contentEditable = isMuted ? 'false' : 'true';
      chatInput.dataset.disabled = isMuted ? 'true' : 'false';
    }
    syncMutedChatControls();
    if (isMuted) _closeCommandList();
  };
  _busScope.on('state:network.chatMuted', syncChatMuteState);
  syncChatMuteState();

  _busScope.on('chat:own-message-elapsed', (elapsedMs) => {
    noteLastSent(elapsedMs);
  });

  // Clear all chat messages
  _busScope.on('chat:clear-all', () => {
    const container = getUiElement('chat-messages');
    if (container) {
      // A cleared message, or a control in one, may hold focus. The log itself
      // (focused when its scroll-down button hides) is not removed and keeps it.
      const focused = document.activeElement;
      const heldFocus = focused !== container && container.contains(focused);
      container.replaceChildren();
      addSystemChatMessage(t('chat.cmd_clear'));
      // Emptying the list at its very top moves nothing, so no scroll event.
      _refreshChatFollow?.();
      if (heldFocus) keepFocusInChatDrawer();
    }
    resetUnread();
    // A service notice is not part of the room's chat and stays, as its banner does.
    _messagePreview = null;
    _presencePreview = null;
    _roomNotice = null;
    renderChatPreview();
    withdrawLatestPinnedNotice();
    clearRoomPinnedNotice();
  });

  // Native sibling buttons keep reading and dismissal separate for touch and keyboard.
  getUiElement('btn-chat-notice-open')?.addEventListener('click', showPinnedNotice, {
    signal: uiSignal,
  });
  getUiElement('btn-chat-notice-close')?.addEventListener(
    'click',
    () => dismissPinnedNotice(hasRoomCapability('chat.notice') ? runNoticeOffCommand : null),
    { signal: uiSignal },
  );

  log.info('[Chat] Initialized');
}
