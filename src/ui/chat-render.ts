/**
 * MUSIXQUARE — Chat Render Primitives
 *
 * Pure DOM rendering for chat: bubble groups, system/whisper messages, pinned
 * notice banners, inline YouTube buttons, timestamp links. No drawer/unread
 * state — render funcs emit `chat:message-rendered` so ui/chat.ts can update
 * the preview and unread badge. Importable by commands.ts and chat/protocol.ts
 * without dragging in the full chat UI shell.
 */

import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { setManagedTimer } from '../core/timers.ts';
import { PEER_NAME_PREFIX } from '../core/constants.ts';
import { escapeHtml, escapeAttr } from './dom.ts';
import { isAvailableFocusTarget } from './focus-target.ts';
import { applyUserTextFontFallback } from './user-text-font.ts';
import { t } from '../i18n/index.ts';
import type { EventMap, PresenceNotice, SystemChatMessageOptions } from '../types/index.ts';
import { showDialog } from './dialog.ts';
import { log } from '../core/log.ts';
// Import the pure oEmbed fetcher leaf, NOT youtube/search.ts — the search
// module pulls in the network/peer facade (broadcast) and would re-create
// the ui/network/chat/youtube import cycle.
import { fetchOEmbedTitle } from '../youtube/oembed.ts';
import { filterProfanity } from '../chat/profanity.ts';

// Render-owned DOM prune cap. The chat WIRE caps (MAX_MSG_LENGTH,
// MAX_SENDER_LABEL_LENGTH) live in core/constants.ts — protocol code must
// not import them from a render module.
const MAX_CHAT_MESSAGES = 200;
// Someone reading older messages keeps the rows they read until they are back
// at the bottom, up to this firm limit.
const MAX_CHAT_MESSAGES_WHILE_READING = 400;

// Translate the complete label in the active locale, but keep the untrusted
// peer name in its own bidi isolation boundary. A plain dir="auto" on the
// whole label is incorrect for translations (for example Urdu) that place a
// Latin-script nickname before the localized RTL text.
const WHISPER_NAME_TOKEN = '\uE000';

// Sticky-bottom tolerance: how close to the bottom (in CSS px) counts as
// "still at the bottom" when deciding whether a new message should auto-
// scroll the chat. Browsers can leave fractional pixel offsets after
// momentum scroll; a flat ≤24 cutoff would let a sub-pixel jitter flip
// the user out of sticky mode mid-conversation.
const STICKY_BOTTOM_TOLERANCE_PX = 25;

/**
 * True iff the user is currently scrolled to the bottom (within tolerance)
 * of a chat-messages-style container. Used by every render function to
 * decide whether a new message should auto-scroll. Capture the value
 * BEFORE mutating the DOM so the next-tick scroll reflects the user's
 * pre-message intent, not the new content's geometry.
 */
function isContainerAtBottom(container: HTMLElement): boolean {
  return (
    container.scrollHeight - container.scrollTop - container.clientHeight <
    STICKY_BOTTOM_TOLERANCE_PX
  );
}

export { isContainerAtBottom };

const CROWN_SVG =
  '<svg class="chat-crown" viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M5 16 3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm1 2h12v2H6z"/></svg>';

// ─── Label Helper ────────────────────────────────────────────────

export function formatChatDisplayName(label: string): string {
  const l = label && label.trim() ? label.trim() : PEER_NAME_PREFIX;
  return l;
}

// ─── Parse Message Content ───────────────────────────────────────

function parseTimestamp(ts: string): number {
  const parts = ts.split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

function isValidTimestamp(ts: string): boolean {
  const parts = ts.split(':').map(Number);
  if (parts.length !== 2 && parts.length !== 3) return false;

  const minuteIndex = parts.length === 3 ? 1 : 0;
  return parts[minuteIndex] <= 59 && parts[minuteIndex + 1] <= 59;
}

// Non-global for .test() — avoids fragile lastIndex resets
const _ytTestRegex =
  /(https?:\/\/)?(www\.)?(youtube\.com\/playlist\?list=|youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)[a-zA-Z0-9_-]+(?:[?&#][a-zA-Z0-9_~%+&=.#?:/@!$*,;-]*)?/i;
const _ytSource = _ytTestRegex.source;
const _tsSource = /\b(\d{1,2}:\d{2}(?::\d{2})?)\b/.source;
// Global combined regex for exec() loop
const _combinedRegex = new RegExp(`(${_ytSource})|(${_tsSource})`, 'gi');

function splitUserChatMessage(text: string): string[] {
  const parts: string[] = [];
  let lastIndex = 0;
  // Share the parser's URL boundary: closing wrappers and adjacent prose are
  // text, while a video's query/hash belongs to its card. Each render owns its
  // regex cursor; title updates and other messages cannot disturb this scan.
  for (const match of text.matchAll(new RegExp(_ytSource, 'gi'))) {
    const before = text.slice(lastIndex, match.index).trim();
    if (before) parts.push(before);
    parts.push(match[0]);
    lastIndex = match.index + match[0].length;
  }
  if (!parts.length) return [text];
  const after = text.slice(lastIndex).trim();
  if (after) parts.push(after);
  return parts;
}

export function parseMessageContent(text: string): string {
  _combinedRegex.lastIndex = 0;

  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = _combinedRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      result += escapeHtml(text.slice(lastIndex, match.index));
    }

    const matchedText = match[0];

    if (_ytTestRegex.test(matchedText)) {
      const cleanUrl = /^https?:\/\//i.test(matchedText) ? matchedText : 'https://' + matchedText;
      const uniqueId = 'yt-' + Math.random().toString(36).substring(2, 11);

      result += `
        <button type="button" class="chat-youtube-btn" data-youtube-url="${escapeAttr(cleanUrl)}" aria-label="${escapeAttr(t('youtube.open_link'))}" aria-describedby="${uniqueId}">
          <div class="chat-yt-play-row">
            <span class="chat-yt-label">YouTube</span>
          </div>
          <div id="${uniqueId}" class="chat-yt-title" dir="auto">${escapeHtml(matchedText)}</div>
        </button>
      `;

      setManagedTimer(
        `yt-chat-title-${uniqueId}`,
        () => updateYouTubeChatTitle(uniqueId, cleanUrl),
        100,
      );
    } else if (isValidTimestamp(matchedText)) {
      const seconds = parseTimestamp(matchedText);
      result += `<span class="chat-timestamp" role="button" tabindex="0" aria-label="${escapeAttr(t('chat.seek_to', { time: matchedText }))}" data-seek="${seconds}">${escapeHtml(matchedText)}</span>`;
    } else {
      result += escapeHtml(matchedText);
    }

    lastIndex = _combinedRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    result += escapeHtml(text.slice(lastIndex));
  }

  return result;
}

function renderParsedChatContent(target: HTMLElement, text: string): void {
  // Keep chat HTML insertion constrained to parseMessageContent's escaped output.
  target.dir = 'auto';
  target.innerHTML = parseMessageContent(text);
  applyUserTextFontFallback(target, text);
}

/**
 * Keep each bubble's original text beside its rendered content. Reading the
 * rendered text back is lossy because an oEmbed title can replace a YouTube
 * URL after render. The delegated copy gesture therefore consumes this inert
 * dataset value and never includes the sender, timestamp, or accessibility
 * hint.
 */
function makeUserChatBubbleCopyable(bubble: HTMLElement, text: string): void {
  bubble.dataset.chatCopyText = text;
  bubble.tabIndex = 0;
  bubble.setAttribute('role', 'group');
  bubble.setAttribute('aria-describedby', 'chat-copy-hint');
}

async function updateYouTubeChatTitle(elementId: string, url: string): Promise<void> {
  try {
    const title = await fetchOEmbedTitle(url);
    if (title) {
      const el = document.getElementById(elementId);
      if (el) {
        const messages = el.closest<HTMLElement>('#chat-messages');
        const isAtBottom = messages !== null && isContainerAtBottom(messages);
        el.textContent = title;
        applyUserTextFontFallback(el, title);
        // The title can take a line more than the link it replaces.
        if (isAtBottom) messages.scrollTop = messages.scrollHeight;
      }
    }
  } catch {
    /* ignore */
  }
}

// ─── DOM Helpers ─────────────────────────────────────────────────

/**
 * Call when chat content that held focus has just hidden or left the page. It
 * cannot keep focus, and the browser would move focus to the page, out of the
 * Chat dialog (the Chat region on desktop). The drawer takes it instead, as
 * when the phone sheet opens by pointer. It draws no focus ring and does not
 * scroll, and Tab continues from it.
 */
export function keepFocusInChatDrawer(): void {
  const drawer = document.getElementById('chat-drawer');
  if (isAvailableFocusTarget(drawer)) drawer.focus({ preventScroll: true });
}

function pruneOldMessages(container: HTMLElement, isAtBottom: boolean): void {
  const cap = isAtBottom ? MAX_CHAT_MESSAGES : MAX_CHAT_MESSAGES_WHILE_READING;
  const overflow = container.querySelectorAll('.chat-row').length - cap;
  if (overflow <= 0) return;

  const focused = document.activeElement;
  const heldFocus = focused !== null && container.contains(focused);
  removeOldestChatRows(container, overflow - removeOldestPresenceNotices(container, overflow));
  // Focus moves only when a pruned row took it; a kept message keeps it.
  if (heldFocus && !focused.isConnected) keepFocusInChatDrawer();
}

/**
 * Join and leave notices give way before anything else, so a crowd coming and
 * going does not push out the conversation. The newest entry stays readable.
 */
function removeOldestPresenceNotices(container: HTMLElement, count: number): number {
  let removed = 0;
  for (const group of container.querySelectorAll<HTMLElement>('.chat-group[data-presence]')) {
    if (removed >= count || group === container.lastElementChild) break;
    group.remove();
    removed += 1;
  }
  return removed;
}

function removeOldestChatRows(container: HTMLElement, count: number): void {
  let overflow = count;
  for (const group of container.querySelectorAll<HTMLElement>('.chat-group')) {
    for (const row of group.querySelectorAll<HTMLElement>(':scope > .chat-row')) {
      if (overflow <= 0) return;
      row.remove();
      overflow -= 1;
    }
    // A sender label without any message is not useful and would also keep
    // accumulating as the row cap advances through old groups.
    if (!group.querySelector(':scope > .chat-row')) group.remove();
  }
}

function prepareChatMessageContainer(container: HTMLElement): boolean {
  const isAtBottom = isContainerAtBottom(container);
  const empty = container.querySelector('.chat-empty');
  if (empty) empty.remove();

  // Desktop: hide chat title when messages exist.
  const drawer = document.getElementById('chat-drawer');
  if (drawer) drawer.classList.add('has-messages');
  return isAtBottom;
}

function appendUserChatRowContents(
  row: HTMLElement,
  text: string,
  isMine: boolean,
  timeStr: string | undefined,
  whisper = false,
): void {
  const bubble = document.createElement('div');
  bubble.className = `chat-bubble ${isMine ? 'mine' : 'others'}${whisper ? ' whisper' : ''}`;
  const chatTextDiv = document.createElement('div');
  chatTextDiv.className = 'chat-text';
  renderParsedChatContent(chatTextDiv, text);
  bubble.appendChild(chatTextDiv);
  makeUserChatBubbleCopyable(bubble, text);
  try {
    if (bubble.querySelector('.chat-youtube-btn')) bubble.classList.add('has-youtube');
  } catch {
    /* ignore */
  }

  row.appendChild(bubble);
  if (timeStr !== undefined) {
    const timeNode = document.createElement('div');
    timeNode.className = 'chat-time';
    timeNode.innerText = timeStr;

    if (isMine) row.insertBefore(timeNode, bubble);
    else row.appendChild(timeNode);
  }
}

function appendUserChatRows(
  group: HTMLElement,
  text: string,
  isMine: boolean,
  timeStr: string,
  animateRows: boolean,
  whisper = false,
): void {
  const parts = splitUserChatMessage(text);
  parts.forEach((part, index) => {
    const row = document.createElement('div');
    // New groups already animate as one unit. Rows added to an existing
    // sender group own their entrance, just like consecutive sent messages.
    row.className = animateRows ? 'chat-row chat-enter' : 'chat-row';
    appendUserChatRowContents(
      row,
      part,
      isMine,
      index === parts.length - 1 ? timeStr : undefined,
      whisper,
    );
    group.appendChild(row);
  });
}

// ─── Render: Regular Chat Message ────────────────────────────────

export function addChatMessage(
  sender: string,
  text: string,
  isMine: boolean,
  badge?: 'host' | 'op',
  joinOrder?: number,
  senderKey?: string,
): void {
  const container = document.getElementById('chat-messages');

  if (container) {
    const isAtBottom = prepareChatMessageContainer(container);

    const now = new Date();
    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

    // A display label is presentation, never identity. Account-aware rooms
    // pass a stable room-member key so several devices owned by one person
    // share a bubble group, while two people choosing the same nickname stay
    // separate. Legacy callers retain their existing sender-label grouping.
    const groupingKey = senderKey?.trim() || sender;

    // Check if we can append to the previous group (same member + same minute)
    const lastGroup = container.lastElementChild as HTMLElement | null;
    const lastSenderId = lastGroup?.dataset.senderId;
    const lastTimeStr = lastGroup?.dataset.timeStr;
    const canGroup =
      lastGroup &&
      !lastGroup.classList.contains('system') &&
      lastSenderId === groupingKey &&
      lastTimeStr === timeStr &&
      ((isMine && lastGroup.classList.contains('mine')) ||
        (!isMine && lastGroup.classList.contains('others')));

    if (canGroup && lastGroup) {
      const prevRows = lastGroup.querySelectorAll('.chat-row');
      const prevLastRow = prevRows[prevRows.length - 1];
      if (prevLastRow) {
        const prevTime = prevLastRow.querySelector('.chat-time');
        if (prevTime) prevTime.remove();
      }

      appendUserChatRows(lastGroup, text, isMine, timeStr, true);
      lastGroup.dataset.timeStr = timeStr;
    } else {
      const group = document.createElement('div');
      group.className = `chat-group chat-enter ${isMine ? 'mine' : 'others'}`;
      group.dataset.senderId = groupingKey;
      group.dataset.timeStr = timeStr;

      const senderNode = document.createElement('div');
      senderNode.className = 'chat-sender';
      senderNode.dir = 'auto';
      if (badge) {
        const crown = document.createElement('span');
        crown.className = `chat-badge-${badge}`;
        crown.innerHTML = CROWN_SVG;
        senderNode.appendChild(crown);
      }
      senderNode.appendChild(document.createTextNode(sender));
      if (typeof joinOrder === 'number') {
        const orderSpan = document.createElement('span');
        orderSpan.className = 'chat-join-order';
        orderSpan.textContent = ` #${joinOrder}`;
        senderNode.appendChild(orderSpan);
      }
      applyUserTextFontFallback(senderNode, sender);
      group.appendChild(senderNode);

      appendUserChatRows(group, text, isMine, timeStr, false);
      container.appendChild(group);
    }

    // Update time when minute changes on existing group
    if (canGroup && lastGroup) {
      const allRows = lastGroup.querySelectorAll('.chat-row');
      const lastRow = allRows[allRows.length - 1];
      if (lastRow && !lastRow.querySelector('.chat-time')) {
        const timeNode = document.createElement('div');
        timeNode.className = 'chat-time';
        timeNode.innerText = timeStr;
        if (isMine) lastRow.insertBefore(timeNode, lastRow.firstChild);
        else lastRow.appendChild(timeNode);
      }
    }

    pruneOldMessages(container, isAtBottom || isMine);
    if (isAtBottom || isMine) container.scrollTop = container.scrollHeight;
  }

  bus.emit('chat:message-rendered', sender, text, isMine);
}

// ─── Render: System Message ──────────────────────────────────────
// System messages bypass `chat:message-rendered` on purpose: they're local
// notices (command output, errors) that shouldn't touch preview/unread.

// A few people coming at once stay named. From four within the gap on, their
// rows become one that counts them, so a crowd does not fill the log.
const PRESENCE_BURST_GAP_MS = 5000;
const PRESENCE_BURST_MIN_NAMES = 4;
/** Who the row of a join or leave notice stands for, and when it last changed. */
const presenceRows = new WeakMap<Element, { names: ReadonlySet<string>; at: number }>();

/** Count the notice in the newest row of its burst. False when it needs its own row. */
function joinPresenceBurst(
  container: HTMLElement,
  notice: PresenceNotice,
  now: number,
  timeStr: string,
): boolean {
  const names = new Set([notice.name]);
  const rows: HTMLElement[] = [];
  let next = now;
  for (let group = container.lastElementChild; group; group = group.previousElementSibling) {
    const row = presenceRows.get(group);
    // Any other message ends the burst. Joins and leaves may alternate in one.
    if (!row || !(group instanceof HTMLElement)) break;
    if (group.dataset.presence !== notice.kind) continue;
    if (next - row.at > PRESENCE_BURST_GAP_MS) break;
    next = row.at;
    rows.push(group);
    for (const name of row.names) names.add(name);
  }
  // A device that keeps coming back counts once.
  if (rows.length === 0 || names.size < PRESENCE_BURST_MIN_NAMES) return false;

  const [newest, ...older] = rows;
  for (const group of older) group.remove();
  const text = t(notice.kind === 'joined' ? 'chat.peers_connected' : 'chat.peers_disconnected', {
    count: names.size,
  });
  const textNode = newest.querySelector<HTMLElement>('.chat-text');
  if (textNode) {
    textNode.textContent = text;
    applyUserTextFontFallback(textNode, text);
  }
  const timeNode = newest.querySelector<HTMLElement>('.chat-time');
  if (timeNode) timeNode.innerText = timeStr;
  presenceRows.set(newest, { names, at: now });
  return true;
}

export function addSystemChatMessage(text: string, options: SystemChatMessageOptions = {}): void {
  const container = document.getElementById('chat-messages');
  if (!container) return;

  const isAtBottom = prepareChatMessageContainer(container);

  const now = new Date();
  const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

  if (options.presence && joinPresenceBurst(container, options.presence, now.getTime(), timeStr)) {
    if (isAtBottom) container.scrollTop = container.scrollHeight;
    return;
  }

  const group = document.createElement('div');
  group.className = 'chat-group chat-enter others system';
  if (options.presence) {
    group.dataset.presence = options.presence.kind;
    presenceRows.set(group, { names: new Set([options.presence.name]), at: now.getTime() });
  }

  const senderNode = document.createElement('div');
  senderNode.className = 'chat-sender';
  senderNode.dir = 'auto';
  senderNode.innerText = t('common.system');
  group.appendChild(senderNode);

  const row = document.createElement('div');
  row.className = 'chat-row';

  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble others system';
  const chatTextDiv = document.createElement('div');
  chatTextDiv.className = 'chat-text';
  chatTextDiv.dir = 'auto';
  // Command output (/help, /users, /debug) shows its first line as a heading.
  // Other notices are sentences, even when they span two lines.
  const msgLines = text.split('\n');
  if (options.heading && msgLines.length > 1) {
    const strong = document.createElement('strong');
    strong.textContent = msgLines[0];
    chatTextDiv.appendChild(strong);
    chatTextDiv.appendChild(document.createTextNode('\n' + msgLines.slice(1).join('\n')));
  } else {
    chatTextDiv.textContent = text;
  }
  applyUserTextFontFallback(chatTextDiv, text);
  bubble.appendChild(chatTextDiv);

  const timeNode = document.createElement('div');
  timeNode.className = 'chat-time';
  timeNode.innerText = timeStr;

  row.appendChild(bubble);
  row.appendChild(timeNode);
  group.appendChild(row);
  container.appendChild(group);
  pruneOldMessages(container, isAtBottom);
  if (isAtBottom) container.scrollTop = container.scrollHeight;
}

/**
 * Whispers, room notices and BOT replies reach every render path unfiltered, so
 * the room's filter applies here, before the bubble, banner, dialog and home
 * preview read the text. Ordinary messages are masked when sent or received.
 */
function applyRoomFilter(text: string): string {
  return getState('network.filterEnabled') ? filterProfanity(text) : text;
}

// ─── Render: BOT Message ─────────────────────────────────────────

type BotChatMessageState = 'typing' | 'complete' | 'expired';

function findBotChatGroup(container: HTMLElement, requestId: string): HTMLElement | null {
  for (const candidate of container.querySelectorAll<HTMLElement>('.chat-group.bot')) {
    if (candidate.dataset.botRequestId === requestId) return candidate;
  }
  return null;
}

function renderBotTypingIndicator(target: HTMLElement): void {
  const indicator = document.createElement('span');
  indicator.className = 'chat-bot-typing';
  indicator.setAttribute('aria-hidden', 'true');

  for (let index = 0; index < 3; index += 1) {
    const dot = document.createElement('span');
    dot.className = 'chat-bot-typing-dot';
    indicator.appendChild(dot);
  }

  target.replaceChildren(indicator);
}

function createBotChatGroup(requestId: string): HTMLElement {
  const now = new Date();
  const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

  const group = document.createElement('div');
  group.className = 'chat-group chat-enter others bot';
  group.dataset.botRequestId = requestId;
  group.dataset.botState = 'typing';

  const senderNode = document.createElement('div');
  senderNode.className = 'chat-sender';
  senderNode.dir = 'auto';
  senderNode.textContent = 'BOT';
  group.appendChild(senderNode);

  const row = document.createElement('div');
  row.className = 'chat-row';

  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble others bot is-typing';
  bubble.setAttribute('role', 'status');
  bubble.setAttribute('aria-live', 'polite');
  bubble.setAttribute('aria-atomic', 'true');
  bubble.setAttribute('aria-busy', 'true');
  bubble.setAttribute('aria-label', t('chat.bot_processing'));

  const chatTextDiv = document.createElement('div');
  chatTextDiv.className = 'chat-text';
  chatTextDiv.dir = 'auto';
  renderBotTypingIndicator(chatTextDiv);
  bubble.appendChild(chatTextDiv);

  const timeNode = document.createElement('div');
  timeNode.className = 'chat-time';
  timeNode.innerText = timeStr;

  row.appendChild(bubble);
  row.appendChild(timeNode);
  group.appendChild(row);
  return group;
}

/**
 * Create or update the single BOT bubble owned by a request.
 *
 * Typing calls are idempotent. The first terminal call replaces the typing
 * indicator in the existing bubble and emits one render event; later terminal
 * replays are ignored so retries cannot duplicate preview/unread updates.
 * An expired request settles only a bubble that is still shown, and quietly:
 * it emits no render event.
 */
export function upsertBotChatMessage(
  requestId: string,
  state: BotChatMessageState,
  text = '',
): void {
  const normalizedRequestId = requestId.trim();
  if (!normalizedRequestId) return;
  text = applyRoomFilter(text);

  const container = document.getElementById('chat-messages');
  if (!container) return;
  let group = findBotChatGroup(container, normalizedRequestId);
  if (!group && state === 'expired') return;
  const isAtBottom = prepareChatMessageContainer(container);

  if (!group) {
    group = createBotChatGroup(normalizedRequestId);
    container.appendChild(group);
  }

  if (state !== 'typing' && group.dataset.botState !== 'complete') {
    const bubble = group.querySelector<HTMLElement>('.chat-bubble.bot');
    const chatText = bubble?.querySelector<HTMLElement>('.chat-text');
    if (bubble && chatText) {
      // Keep model-authored content inert: BOT replies never create embedded
      // controls or timestamp actions from their text.
      chatText.textContent = text;
      applyUserTextFontFallback(chatText, text);
      bubble.classList.remove('is-typing');
      bubble.classList.add('is-complete');
      bubble.setAttribute('aria-busy', 'false');
      bubble.removeAttribute('aria-label');
      group.dataset.botState = 'complete';
      if (state === 'complete') bus.emit('chat:message-rendered', 'BOT', text, false);
    }
  }

  pruneOldMessages(container, isAtBottom);
  if (isAtBottom) container.scrollTop = container.scrollHeight;
}

// ─── Render: Whisper Message ─────────────────────────────────────

export function addWhisperMessage(peerLabel: string, text: string, isSent: boolean): void {
  const container = document.getElementById('chat-messages');
  if (!container) return;
  text = applyRoomFilter(text);
  const isAtBottom = prepareChatMessageContainer(container);

  const now = new Date();
  const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

  const group = document.createElement('div');
  group.className = `chat-group chat-enter ${isSent ? 'mine' : 'others'} whisper`;

  const senderNode = document.createElement('div');
  senderNode.className = 'chat-sender whisper-label';
  senderNode.dir = document.documentElement.dir;

  const whisperKey = isSent ? 'chat.cmd_whisper_to' : 'chat.cmd_whisper_from';
  const tokenizedLabel = t(whisperKey, { name: WHISPER_NAME_TOKEN });
  const [labelBeforeName = '', labelAfterName = ''] = tokenizedLabel.split(WHISPER_NAME_TOKEN);
  const peerNameNode = document.createElement('bdi');
  peerNameNode.dir = 'auto';
  peerNameNode.textContent = peerLabel;
  senderNode.append(labelBeforeName, peerNameNode, labelAfterName);
  applyUserTextFontFallback(senderNode, senderNode.textContent || peerLabel);
  group.appendChild(senderNode);

  appendUserChatRows(group, text, isSent, timeStr, false, true);
  container.appendChild(group);
  pruneOldMessages(container, isAtBottom || isSent);
  if (isAtBottom || isSent) container.scrollTop = container.scrollHeight;

  // isMine=isSent so chat.ts's handler skips incrementUnread for outgoing
  // whispers but still updates preview for both directions.
  bus.emit('chat:message-rendered', peerLabel, text, isSent);
}

// ─── Render: Notice Message ──────────────────────────────────────

function formatNoticeTime(timestamp: number | undefined): string {
  const date = new Date(typeof timestamp === 'number' ? timestamp : Date.now());
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getHours().toString().padStart(2, '0')}:${date
    .getMinutes()
    .toString()
    .padStart(2, '0')}`;
}

export function addNoticeChatMessage(
  sender: string,
  text: string,
  timestamp?: number,
  service?: EventMap['chat:notice-message'][3],
): void {
  // A service announcement is not room chat.
  if (service?.source !== 'service') text = applyRoomFilter(text);
  setPinnedNotice(sender, text, timestamp, service);

  // Notices live only in the pinned banner. Keep preview/unread behavior
  // so users still notice a room-wide announcement while the drawer is closed.
  bus.emit('chat:message-rendered', sender || t('chat.cmd_notice_prefix'), text, false, true);
}

// ─── Pinned Notice Banner ────────────────────────────────────────

let pinnedNotice: { sender: string; text: string; serviceId?: string } | null = null;
let noticeDialogController: AbortController | null = null;

function cancelNoticeDialog(): void {
  noticeDialogController?.abort();
  noticeDialogController = null;
}

/** Reading a notice does not dismiss its pinned banner. */
export function showPinnedNotice(): void {
  const notice = pinnedNotice;
  const banner = document.getElementById('chat-pinned-notice');
  if (!notice || !banner || banner.hidden || noticeDialogController) return;
  const controller = new AbortController();
  noticeDialogController = controller;
  showDialog({
    title: () => `${t('chat.cmd_notice_prefix')} · \u2068${notice.sender}\u2069`,
    message: notice.text,
    buttonText: () => t('common.close'),
    contentLayout: 'reading',
    signal: controller.signal,
  })
    .catch((error) => log.warn('[Chat] Notice dialog failed:', error))
    .finally(() => {
      if (noticeDialogController === controller) noticeDialogController = null;
    });
}

function playPinnedNoticeAttentionHint(banner: HTMLElement): void {
  banner.classList.remove('notice-attention-hint');
  // Force a reflow so a fast follow-up notice restarts the attention animation.
  void banner.offsetWidth;
  banner.classList.add('notice-attention-hint');
  banner.addEventListener(
    'animationend',
    () => {
      banner.classList.remove('notice-attention-hint');
    },
    { once: true },
  );
}

function setPinnedNotice(
  sender: string,
  text: string,
  timestamp?: number,
  service?: EventMap['chat:notice-message'][3],
): void {
  const banner = document.getElementById('chat-pinned-notice');
  const label = document.getElementById('chat-pinned-notice-label');
  const time = document.getElementById('chat-pinned-notice-time');
  const body = document.getElementById('chat-pinned-notice-text');
  if (!banner || !label || !body) return;
  // Keep an empty-sender fallback for older system-originated pinned notices.
  // New automatic application events use gray CHAT_SYSTEM rows instead.
  const displayName = sender || t('chat.system_sender');
  cancelNoticeDialog();
  pinnedNotice = {
    sender: displayName,
    text,
    ...(service?.source === 'service' ? { serviceId: service.id } : {}),
  };
  label.textContent = `${t('chat.cmd_notice_prefix')} · ${displayName}`;
  applyUserTextFontFallback(label, label.textContent || displayName);
  if (time) time.textContent = formatNoticeTime(timestamp);
  body.textContent = text;
  applyUserTextFontFallback(body, text);
  banner.hidden = false;
  playPinnedNoticeAttentionHint(banner);
  // Hide the chat title once a notice is pinned — same rule as first message.
  const drawer = document.getElementById('chat-drawer');
  if (drawer) drawer.classList.add('has-messages');
}

/** A room moderator can clear room notices, not withdraw a service announcement. */
export function clearRoomPinnedNotice(): void {
  if (pinnedNotice?.serviceId !== undefined) return;
  clearPinnedNotice();
}

export function clearPinnedNotice(serviceId?: string): void {
  if (serviceId !== undefined && pinnedNotice?.serviceId !== serviceId) return;
  pinnedNotice = null;
  // A reading dialog closed here returns focus to the open button first.
  cancelNoticeDialog();
  const banner = document.getElementById('chat-pinned-notice');
  if (banner) {
    const heldFocus = banner.contains(document.activeElement);
    banner.hidden = true;
    banner.classList.remove('notice-attention-hint');
    // A hidden button cannot keep focus.
    if (heldFocus) keepFocusInChatDrawer();
  }
}
