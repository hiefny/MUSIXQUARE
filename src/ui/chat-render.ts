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
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { PEER_NAME_PREFIX } from '../core/constants.ts';
import { escapeHtml, escapeAttr } from './dom.ts';
import { isAvailableFocusTarget } from './focus-target.ts';
import { applyUserTextFontFallback } from './user-text-font.ts';
import { isolateBidi } from '../i18n/bidi.ts';
import { t } from '../i18n/index.ts';
import type { I18nKey } from '../i18n/ko.ts';
import type {
  EventMap,
  PresenceNotice,
  SystemChatMessageOptions,
  TrackAdditionNotice,
} from '../types/index.ts';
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
export const WHISPER_NAME_TOKEN = '\uE000';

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

// The link forms YouTube gives out, which the link box adds too (youtube/search.ts).
const _ytSource =
  /(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:(?:watch|playlist)\?(?:[\w~%+&=.:/@!$*,;-]*&)?(?:v|list)=|(?:shorts|live|embed)\/)|youtu\.be\/)[\w-]+(?:[?&#][\w~%+&=.#?:/@!$*,;-]*)?/
    .source;
const _tsSource = /\b(\d{1,2}:\d{2}(?::\d{2})?)\b/.source;
// Global combined regex for exec() loop
const _combinedRegex = new RegExp(`(${_ytSource})|(${_tsSource})`, 'gi');

/**
 * Without a scheme the host may not continue another word or address, so
 * notyoutube.com stays text. A dot or a hyphen continues an address only after a
 * Latin letter or a digit; elsewhere it ends the sentence before the link.
 * Safari 15 cannot read this check as a lookbehind.
 */
function isWholeYouTubeAddress(text: string, index: number, address: string): boolean {
  if (/^https?:/i.test(address)) return true;
  return !/(?:[\w@/]|[a-z\d][.-])$/i.test(text.slice(Math.max(0, index - 2), index));
}

function splitUserChatMessage(text: string): string[] {
  const parts: string[] = [];
  let lastIndex = 0;
  // Share the parser's URL boundary: closing wrappers and adjacent prose are
  // text, while a video's query/hash belongs to its card. Each render owns its
  // regex cursor; title updates and other messages cannot disturb this scan.
  for (const match of text.matchAll(new RegExp(_ytSource, 'gi'))) {
    if (!isWholeYouTubeAddress(text, match.index, match[0])) continue;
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

    if (match[1] && isWholeYouTubeAddress(text, match.index, matchedText)) {
      const cleanUrl = /^https?:\/\//i.test(matchedText) ? matchedText : 'https://' + matchedText;
      const uniqueId = 'yt-' + Math.random().toString(36).substring(2, 11);

      result += `
        <button type="button" class="chat-youtube-btn" data-youtube-url="${escapeAttr(cleanUrl)}" aria-label="${escapeAttr(t('player.play_start'))}" aria-describedby="${uniqueId}">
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
    } else if (!match[1] && isValidTimestamp(matchedText)) {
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
 * hint. A BOT bubble keeps its own role: `status` announces the answer.
 */
function makeChatBubbleCopyable(bubble: HTMLElement, text: string): void {
  bubble.dataset.chatCopyText = text;
  // One bubble of the log takes Tab (syncChatBubbleTabStop).
  bubble.tabIndex = -1;
  bubble.setAttribute('aria-keyshortcuts', 'Enter ArrowUp ArrowDown Home End');
  if (!bubble.hasAttribute('role')) bubble.setAttribute('role', 'group');
  bubble.setAttribute('aria-describedby', 'chat-copy-hint');
}

/**
 * Tab stops at one message bubble, so the way to the chat field stays short:
 * the bubble in use, or the newest. The arrow keys move between them
 * (chat-copy.ts).
 */
export function syncChatBubbleTabStop(container: HTMLElement): void {
  const bubbles = container.querySelectorAll<HTMLElement>('.chat-bubble[data-chat-copy-text]');
  const focused = document.activeElement?.closest<HTMLElement>('.chat-bubble');
  const stop =
    Array.from(bubbles).find((bubble) => bubble === focused) ?? bubbles.item(bubbles.length - 1);
  bubbles.forEach((bubble) => {
    const tabIndex = bubble === stop ? 0 : -1;
    if (bubble.tabIndex !== tabIndex) bubble.tabIndex = tabIndex;
  });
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
        const card = el.closest<HTMLElement>('.chat-youtube-btn');
        if (card) card.dataset.youtubeTitle = title;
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

/** After every new message: keep the row cap, and Tab on the newest bubble. */
function settleChatRows(container: HTMLElement, isAtBottom: boolean): void {
  pruneOldMessages(container, isAtBottom);
  syncChatBubbleTabStop(container);
}

function pruneOldMessages(container: HTMLElement, isAtBottom: boolean): void {
  const cap = isAtBottom ? MAX_CHAT_MESSAGES : MAX_CHAT_MESSAGES_WHILE_READING;
  const overflow = container.querySelectorAll('.chat-row').length - cap;
  if (overflow <= 0) return;

  const focused = document.activeElement;
  const heldFocus = focused !== null && container.contains(focused);
  removeOldestChatRows(container, overflow - removeOldestPresenceNotices(container, overflow));
  removeEmptyChatDates(container);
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

/** A date whose messages are all gone. */
function removeEmptyChatDates(container: HTMLElement): void {
  for (const date of container.querySelectorAll('.chat-date + .chat-date')) {
    date.previousElementSibling?.remove();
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

// ─── Dates ───────────────────────────────────────────────────────

function chatDayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function formatChatDate(date: Date, options: Intl.DateTimeFormatOptions): string {
  // Chat times use these digits in every language.
  return new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
    ...options,
    numberingSystem: 'latn',
  }).format(date);
}

/**
 * Puts the date in front of the first row of a new day. It is not a message:
 * it takes no place among the counted rows, and a screen reader can read it in
 * the log but does not announce it.
 */
function appendDateWhenDayChanged(container: HTMLElement): void {
  const now = new Date();
  const day = chatDayKey(now);
  const previousDay = container.dataset.chatDay;
  container.dataset.chatDay = day;
  if (!previousDay || previousDay === day || !container.querySelector('.chat-group')) return;
  const row = document.createElement('div');
  row.className = 'chat-date';
  row.dir = 'auto';
  row.setAttribute('aria-live', 'off');
  row.textContent = formatChatDate(now, { month: 'long', day: 'numeric', weekday: 'long' });
  applyUserTextFontFallback(row, row.textContent);
  container.appendChild(row);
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
  makeChatBubbleCopyable(bubble, text);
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
    appendDateWhenDayChanged(container);

    const now = new Date();
    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

    // A display label is presentation, never identity. Account-aware rooms
    // pass a stable room-member key so several devices owned by one person
    // share a bubble group, while two people choosing the same nickname stay
    // separate. Legacy callers retain their existing sender-label grouping.
    const groupingKey = senderKey?.trim() || sender;

    // Check if we can append to the previous group: the same member and minute,
    // and the same name, so that a rename never puts words under the old one.
    const lastGroup = container.lastElementChild as HTMLElement | null;
    const lastSenderId = lastGroup?.dataset.senderId;
    const lastTimeStr = lastGroup?.dataset.timeStr;
    const canGroup =
      lastGroup &&
      !lastGroup.classList.contains('system') &&
      lastSenderId === groupingKey &&
      lastGroup.dataset.senderName === sender &&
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
      group.dataset.senderName = sender;
      group.dataset.timeStr = timeStr;

      const senderNode = document.createElement('div');
      senderNode.className = 'chat-sender';
      senderNode.dir = 'auto';
      if (badge) {
        const crown = document.createElement('span');
        crown.className = `chat-badge-${badge}`;
        const roleKey: I18nKey =
          badge === 'host' ? 'connect.room_owner_role' : 'connect.administrator_role';
        crown.setAttribute('role', 'img');
        crown.setAttribute('aria-label', t(roleKey));
        crown.setAttribute('data-i18n-aria-label', roleKey);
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

    settleChatRows(container, isAtBottom || isMine);
    if (isAtBottom || isMine) container.scrollTop = container.scrollHeight;
  }

  bus.emit('chat:message-rendered', sender, text, isMine);
}

// ─── Render: System Message ──────────────────────────────────────
// System messages bypass `chat:message-rendered` on purpose: they're local
// notices (command output, errors) that shouldn't touch preview/unread.

/** Whether the rows after the newest message already hold this system row. */
function endsWithSystemRow(container: HTMLElement, repeatKey: string): boolean {
  let group = container.lastElementChild;
  while (group instanceof HTMLElement && group.classList.contains('system')) {
    if (group.dataset.repeatKey === repeatKey) return true;
    group = group.previousElementSibling;
  }
  return false;
}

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
  rewriteSystemRow(newest, text, timeStr);
  presenceRows.set(newest, { names, at: now });
  return true;
}

function rewriteSystemRow(group: HTMLElement, text: string, timeStr: string): void {
  const textNode = group.querySelector<HTMLElement>('.chat-text');
  if (textNode) {
    textNode.dir = document.documentElement.dir;
    textNode.replaceChildren();
    appendIsolatedText(textNode, text);
    applyUserTextFontFallback(textNode, text);
  }
  const timeNode = group.querySelector<HTMLElement>('.chat-time');
  if (timeNode) timeNode.innerText = timeStr;
}

// Files of one selection finish one after another, minutes apart on a slow
// connection.
const ADDITION_GAP_MS = 10 * 60 * 1000;
const additionRows = new WeakMap<Element, { notice: TrackAdditionNotice; at: number }>();

/** Count more files of the same person in the last row. False when they need their own row. */
function joinTrackAddition(
  container: HTMLElement,
  notice: TrackAdditionNotice,
  now: number,
  timeStr: string,
): boolean {
  const group = container.lastElementChild;
  const last = group && additionRows.get(group);
  if (!last || !(group instanceof HTMLElement)) return false;
  if (last.notice.name !== notice.name || now - last.at > ADDITION_GAP_MS) return false;
  const total = { ...last.notice, count: last.notice.count + notice.count };
  const name = isolateBidi(total.name);
  const title = isolateBidi(total.title);
  rewriteSystemRow(
    group,
    t('chat.tracks_added_named', { name, title, count: total.count }),
    timeStr,
  );
  additionRows.set(group, { notice: total, at: now });
  return true;
}

/**
 * Adds a notice's text. Each part that isolateBidi marked becomes an element
 * that keeps its own direction, so copied text carries no invisible marks and
 * a copied command still runs.
 */
function appendIsolatedText(target: HTMLElement, text: string): void {
  text.split(/\u2068([^\u2068\u2069]*)\u2069/).forEach((part, index) => {
    if (!part) return;
    if (index % 2 === 0) {
      target.append(part);
      return;
    }
    const isolated = document.createElement('bdi');
    isolated.dir = 'auto';
    isolated.textContent = part;
    target.append(isolated);
  });
}

export function addSystemChatMessage(text: string, options: SystemChatMessageOptions = {}): void {
  const container = document.getElementById('chat-messages');
  if (!container) return;
  if (options.repeatKey && endsWithSystemRow(container, options.repeatKey)) return;

  const isAtBottom = prepareChatMessageContainer(container);

  const now = new Date();
  const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

  // Before the crowd's row is looked for: a new day starts its own.
  appendDateWhenDayChanged(container);
  if (options.presence && joinPresenceBurst(container, options.presence, now.getTime(), timeStr)) {
    if (isAtBottom) container.scrollTop = container.scrollHeight;
    return;
  }

  if (options.addition && joinTrackAddition(container, options.addition, now.getTime(), timeStr)) {
    if (isAtBottom) container.scrollTop = container.scrollHeight;
    return;
  }

  const group = document.createElement('div');
  group.className = 'chat-group chat-enter others system';
  if (options.addition) additionRows.set(group, { notice: options.addition, at: now.getTime() });
  if (options.repeatKey) group.dataset.repeatKey = options.repeatKey;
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
  // The sentence reads in the app language's direction, also when it opens with
  // a name or a word in another script.
  chatTextDiv.dir = options.dir ?? document.documentElement.dir;
  // Command output (/help, /users, /debug) shows its first line as a heading.
  // Other notices are sentences, even when they span two lines.
  const msgLines = text.split('\n');
  if (options.heading && msgLines.length > 1) {
    const strong = document.createElement('strong');
    strong.textContent = msgLines[0];
    chatTextDiv.appendChild(strong);
    appendIsolatedText(chatTextDiv, '\n' + msgLines.slice(1).join('\n'));
  } else {
    appendIsolatedText(chatTextDiv, text);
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
  settleChatRows(container, isAtBottom);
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
    appendDateWhenDayChanged(container);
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
      if (state === 'complete') {
        makeChatBubbleCopyable(bubble, text);
        bus.emit('chat:message-rendered', 'BOT', text, false);
      }
    }
  }

  settleChatRows(container, isAtBottom);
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
  appendDateWhenDayChanged(container);
  container.appendChild(group);
  settleChatRows(container, isAtBottom || isSent);
  if (isAtBottom || isSent) container.scrollTop = container.scrollHeight;

  // isMine=isSent so chat.ts's handler skips incrementUnread for outgoing
  // whispers but still updates preview for both directions.
  bus.emit(
    'chat:message-rendered',
    peerLabel,
    text,
    isSent,
    isSent ? 'whisper-to' : 'whisper-from',
  );
}

// ─── Render: Notice Message ──────────────────────────────────────

/** The time, with the date in front unless the notice is from today. */
function formatNoticeTime(timestamp: number): string {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  const time = `${date.getHours().toString().padStart(2, '0')}:${date
    .getMinutes()
    .toString()
    .padStart(2, '0')}`;
  if (chatDayKey(date) === chatDayKey(new Date())) return time;
  // The date keeps its own direction beside the left-to-right time.
  return `\u2068${formatChatDate(date, { month: 'short', day: 'numeric' })}\u2069 ${time}`;
}

export function addNoticeChatMessage(
  sender: string,
  text: string,
  timestamp?: number,
  service?: EventMap['chat:notice-message'][3],
): void {
  // A service announcement is not room chat.
  if (service?.source !== 'service') text = applyRoomFilter(text);
  const postedAt = timestamp ?? Date.now();
  // A room notice posted just now is the newest one whatever the poster's
  // clock says; otherwise it could stay hidden from the one who posted it.
  const order = service || !serviceNotice ? postedAt : Math.max(postedAt, serviceNotice.order + 1);
  pinNotice(createPinnedNotice(sender, text, postedAt, order, service?.id));
}

/**
 * The room notice as it stood when this device joined or came back. One that
 * this device already has is not announced again, nor shown again once closed.
 * Only the text is compared: the poster's own copy carries that device's name
 * and clock.
 */
export function restoreRoomNotice(sender: string, text: string, timestamp: number): void {
  const shown = applyRoomFilter(text);
  if (roomNotice && (roomNotice.text === text || roomNotice.text === shown)) return;
  pinNotice(createPinnedNotice(sender, shown, timestamp, timestamp));
}

// ─── Pinned Notice Banner ────────────────────────────────────────

interface PinnedNotice {
  /** Empty for a notice without one; it takes the current language's name. */
  sender: string;
  text: string;
  timestamp: number;
  /** The higher one is the newer one. */
  order: number;
  serviceId: string | undefined;
  /** Closed on this device with the X; it does not come back. */
  closed: boolean;
  /** Has been on the banner of this device. */
  shown: boolean;
}

const NOTICE_DATE_TIMER = 'chat-notice-date';

// The banner has room for one notice and holds the newest. The other is kept,
// so that it shows again when the newest is taken down.
let roomNotice: PinnedNotice | null = null;
let serviceNotice: PinnedNotice | null = null;
let topNotice: PinnedNotice | null = null;
let noticeDialogController: AbortController | null = null;

function createPinnedNotice(
  sender: string,
  text: string,
  timestamp: number,
  order: number,
  serviceId?: string,
): PinnedNotice {
  return { sender, text, timestamp, order, serviceId, closed: false, shown: false };
}

function pinNotice(notice: PinnedNotice): void {
  const other = notice.serviceId === undefined ? serviceNotice : roomNotice;
  if (notice.serviceId === undefined) roomNotice = notice;
  else serviceNotice = notice;

  // A closed notice leaves the banner free, also for an older one.
  if (other && !other.closed && other.order > notice.order) {
    if (topNotice !== other) bringUpNotice(other);
    return;
  }
  showTopNotice(notice);
  const banner = document.getElementById('chat-pinned-notice');
  if (banner) playPinnedNoticeAttentionHint(banner);

  announceNotice(notice, false);
}

// Notices live only in the pinned banner. Keep preview/unread behavior
// so users still notice a room-wide announcement while the drawer is closed.
function announceNotice(notice: PinnedNotice, late: boolean): void {
  bus.emit(
    'chat:message-rendered',
    noticeSenderName(notice.sender),
    notice.text,
    false,
    'notice',
    notice.serviceId,
    late,
  );
}

/** True while a newer room notice keeps this service notice off the banner. */
export function isServiceNoticeCovered(serviceId: string): boolean {
  return serviceNotice?.serviceId === serviceId && topNotice !== serviceNotice;
}

function cancelNoticeDialog(): void {
  noticeDialogController?.abort();
  noticeDialogController = null;
}

function noticeSenderName(sender: string): string {
  // Keep an empty-sender fallback for older system-originated pinned notices.
  // New automatic application events use gray CHAT_SYSTEM rows instead.
  return sender || t('chat.system_sender');
}

/** Rewrites only the banner's label and time: a language change is not a new notice. */
export function refreshPinnedNoticeLabel(): void {
  const label = document.getElementById('chat-pinned-notice-label');
  if (!label || !topNotice || topNotice.closed) return;
  const displayName = noticeSenderName(topNotice.sender);
  label.textContent = `${t('chat.cmd_notice_prefix')} · ${displayName}`;
  applyUserTextFontFallback(label, label.textContent || displayName);
  renderNoticeTime();
}

/** Reading a notice does not dismiss its pinned banner. */
export function showPinnedNotice(): void {
  const notice = topNotice;
  const banner = document.getElementById('chat-pinned-notice');
  if (!notice || !banner || banner.hidden || noticeDialogController) return;
  const controller = new AbortController();
  noticeDialogController = controller;
  showDialog({
    title: () =>
      [
        t('chat.cmd_notice_prefix'),
        `\u2068${noticeSenderName(notice.sender)}\u2069`,
        formatNoticeTime(notice.timestamp),
      ]
        .filter(Boolean)
        .join(' · '),
    message: notice.text,
    buttonText: () => t('common.close'),
    contentLayout: 'reading',
    messageDirection: 'auto',
    signal: controller.signal,
  })
    .catch((error) => log.warn('[Chat] Notice dialog failed:', error))
    .finally(() => {
      if (noticeDialogController === controller) noticeDialogController = null;
    });
}

/**
 * The X of the banner. It closes the notice on this device; whoever may post
 * notices is asked first whether to take the room's notice down for everyone.
 * A service notice is not the room's, so its X never asks. The question closes
 * by itself when another notice takes the banner or this one is withdrawn, so
 * an answer always means the notice it was asked about.
 */
export function dismissPinnedNotice(takeDown: (() => void) | null): void {
  if (!takeDown || !topNotice || topNotice.serviceId !== undefined) {
    clearPinnedNotice();
    return;
  }
  if (noticeDialogController) return;
  const controller = new AbortController();
  noticeDialogController = controller;
  showDialog({
    title: () => t('chat.notice_close_title'),
    message: () => t('chat.notice_close_message'),
    secondaryText: () => t('chat.notice_close_here'),
    buttonText: () => t('chat.notice_close_everyone'),
    tone: 'danger',
    defaultFocus: 'secondary',
    signal: controller.signal,
  })
    .then(({ action }) => {
      if (action === 'ok') takeDown();
      else if (action === 'secondary') clearPinnedNotice();
    })
    .catch((error) => log.warn('[Chat] Notice question failed:', error))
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

/** Puts the time on the banner, and the date once the day it was posted is over. */
function renderNoticeTime(): void {
  clearManagedTimer(NOTICE_DATE_TIMER);
  const time = document.getElementById('chat-pinned-notice-time');
  if (!time || !topNotice || topNotice.closed) return;
  time.textContent = formatNoticeTime(topNotice.timestamp);
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  setManagedTimer(NOTICE_DATE_TIMER, renderNoticeTime, midnight.getTime() - now.getTime());
}

/** Puts the other notice on the banner once the one above it is gone. */
function bringUpNotice(notice: PinnedNotice | null): void {
  const unseen = notice !== null && !notice.closed && !notice.shown;
  showTopNotice(notice);
  // Nobody saw it here yet, so the closed chat's line names it as well.
  if (unseen) announceNotice(notice, true);
}

function showTopNotice(notice: PinnedNotice | null): void {
  // A reading dialog closed here returns focus to the open button first.
  cancelNoticeDialog();
  topNotice = notice;
  const banner = document.getElementById('chat-pinned-notice');
  if (!notice || notice.closed) {
    clearManagedTimer(NOTICE_DATE_TIMER);
    if (!banner) return;
    const heldFocus = banner.contains(document.activeElement);
    banner.hidden = true;
    banner.classList.remove('notice-attention-hint');
    // A hidden button cannot keep focus.
    if (heldFocus) keepFocusInChatDrawer();
    return;
  }
  const label = document.getElementById('chat-pinned-notice-label');
  const body = document.getElementById('chat-pinned-notice-text');
  if (!banner || !label || !body) return;
  refreshPinnedNoticeLabel();
  body.textContent = notice.text;
  applyUserTextFontFallback(body, notice.text);
  notice.shown = true;
  banner.classList.remove('notice-attention-hint');
  banner.hidden = false;
  // Hide the chat title once a notice is pinned — same rule as first message.
  const drawer = document.getElementById('chat-drawer');
  if (drawer) drawer.classList.add('has-messages');
}

/** A room moderator can clear room notices, not withdraw a service announcement. */
export function clearRoomPinnedNotice(): void {
  const wasTop = roomNotice !== null && topNotice === roomNotice;
  roomNotice = null;
  if (wasTop) bringUpNotice(serviceNotice);
}

/**
 * With an ID, withdraws that service notice. Without, closes the notice on the
 * banner of this device and goes on to the other one if nobody saw it here yet.
 */
export function clearPinnedNotice(serviceId?: string): void {
  if (serviceId === undefined) {
    if (topNotice) topNotice.closed = true;
    const other = topNotice === serviceNotice ? roomNotice : serviceNotice;
    bringUpNotice(other && !other.closed && !other.shown ? other : topNotice);
    return;
  }
  if (serviceNotice?.serviceId !== serviceId) return;
  const wasTop = topNotice === serviceNotice;
  serviceNotice = null;
  if (wasTop) bringUpNotice(roomNotice);
}
