/** Toast notifications and the shared header progress indicator. */

import { fitToMessageLength } from '../chat/message-length.ts';
import { isBrowserReportedOffline } from '../core/browser-offline.ts';
import { log } from '../core/log.ts';
import { createBusScope } from '../core/events.ts';
import { viewportLengthToBodyCssPixels } from '../core/platform.ts';
import { setManagedTimer, clearManagedTimer } from '../core/timers.ts';
import { t } from '../i18n/index.ts';
import { hasRoomCapability } from '../rooms/authority.ts';
import { isHostSilentFor } from '../network/host-presence.ts';
import type { StandardOperatorFileUplinkProgress } from '../types/index.ts';
import { isCenteredWindowOpen, isScreensaverOpen, onOverlayStackChange } from './dom.ts';
import { applyUserTextFontFallback } from './user-text-font.ts';

// Authored toast copy is shown in full: a long line wraps instead of being cut
// (owner decision 2026-10-15). Only dynamic values are shortened: a quoted
// value such as a track or file name, the value after a colon such as a file
// name or a backend message, and, as a last resort, a line past the line limit.
// A guard test keeps every authored line, colon value and quoted value within
// these limits.
const TOAST_MAX_LINE_CHARS = 120;
const TOAST_DYNAMIC_VALUE_CHARS = 28;
const TOAST_COLON_VALUE_CHARS = 64;
// The first colon that introduces a value: a Latin colon and a space, or the
// full-width colon Chinese and Japanese templates use, with or without a space.
const TOAST_COLON_RE = /: |：\s?/u;
// A toast stays up long enough to read: 50 ms per character, at least the
// requested or default 2 s and at most 7 s.
const TOAST_DEFAULT_DURATION_MS = 2000;
const TOAST_MAX_DURATION_MS = 7000;
const TOAST_READING_MS_PER_CHAR = 50;
// How long a toast takes to fade once it hides (css/style.css, .toast). Its text
// can go after that.
const TOAST_FADE_OUT_MS = 200;
const ELLIPSIS = '…';

// ─── Loader (Header Progress Bar) ────────────────────────────────

const DEFAULT_LOADER_ID = '_default';
const OPERATOR_UPLINK_LOADER_PREFIX = 'standard-operator-file-uplink:';
const MAX_REMEMBERED_UPLINK_TERMINALS = 64;
const OPERATOR_UPLINK_FILE_NAME_CHARS = 22;
const HEADER_LOADING_INDICATOR_SELECTOR =
  '#main-header .material-elastic-spinner, #main-header .header-loading-spinner';
const HEADER_PROGRESS_TAU_MS = 160;
const HEADER_PROGRESS_FRAME_MS = 1000 / 60;
const HEADER_PROGRESS_EPSILON = 0.05;
// While a loader shows, #header-progress is a progress bar named by the status
// text. It is an empty element over the fill's full extent whose box CSS alone
// sets; the fill beside it only paints. index.html gives it no role, so an
// idle header exposes no progress bar.
const HEADER_PROGRESS_BAR_ID = 'header-progress';
const HEADER_PROGRESS_LABEL_ID = 'header-loading-text';
const HEADER_PROGRESS_ARIA = [
  'role',
  'aria-labelledby',
  'aria-valuemin',
  'aria-valuemax',
  'aria-valuenow',
] as const;

/** A status that can outlast a language change passes a function, read again on each render. */
type LoaderText = string | (() => string);

interface LoaderHolder {
  text: LoaderText;
  percent: number;
  showPercent: boolean;
  /**
   * Whether this holder has reported progress through updateLoader or the
   * transferPercent option. Until then its percent only carries
   * the fill over from what came before, and the progress bar is
   * indeterminate.
   */
  progressKnown: boolean;
  order: number;
  /** A priority holder stays in front of every ordinary operation. */
  priority: boolean;
}

interface LoaderOptions {
  priority?: boolean;
  /** Publish a determinate file transfer and its visible value together. */
  transferPercent?: number;
}

// A holder owns the full visual state, not only a visibility hold. This lets a
// foreground operation temporarily cover a background transfer and restore
// the background operation's exact text/progress when it finishes.
const _loaderHolders = new Map<string, LoaderHolder>();
let _loaderOrder = 0;
let _headerProgressElement: HTMLElement | null = null;
let _headerProgressDisplayed = 0;
let _headerProgressTarget = 0;
let _headerProgressFrame: number | null = null;
let _headerProgressLastFrameAt: number | null = null;
let _headerProgressVisibilityBound = false;

const _toastBusScope = createBusScope();
const _operatorUplinkLoaderIds = new Set<string>();
const _operatorUplinkTerminalIds = new Set<string>();
const _operatorUplinkTerminalOrder: string[] = [];

function clampProgress(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.min(100, Math.max(0, percent));
}

function readInitialProgress(progressBg: HTMLElement): number {
  const transformMatch = progressBg.style.transform.match(/^scaleX\(([^)]+)\)$/);
  const transformScale = transformMatch ? Number.parseFloat(transformMatch[1] ?? '') : Number.NaN;
  if (Number.isFinite(transformScale)) return clampProgress(transformScale * 100);

  // Preserve isolated embeds that still carry the old inline width until this
  // module takes ownership of the compositor-backed surface.
  const legacyWidth = Number.parseFloat(progressBg.style.width);
  return Number.isFinite(legacyWidth) ? clampProgress(legacyWidth) : 0;
}

function cancelHeaderProgressFrame(): void {
  if (
    _headerProgressFrame !== null &&
    typeof window !== 'undefined' &&
    typeof window.cancelAnimationFrame === 'function'
  ) {
    window.cancelAnimationFrame(_headerProgressFrame);
  }
  _headerProgressFrame = null;
  _headerProgressLastFrameAt = null;
}

function headerProgressNow(): number | null {
  try {
    const now = performance.now();
    return Number.isFinite(now) ? now : null;
  } catch {
    return null;
  }
}

function paintHeaderProgress(progressBg: HTMLElement, percent: number): void {
  const clamped = clampProgress(percent);
  _headerProgressDisplayed = clamped;
  const scale = Math.round((clamped / 100) * 1_000_000) / 1_000_000;
  progressBg.style.transform = `scaleX(${scale})`;
}

function attachHeaderProgress(progressBg: HTMLElement): void {
  if (_headerProgressElement === progressBg) return;

  cancelHeaderProgressFrame();
  _headerProgressElement = progressBg;
  _headerProgressDisplayed = readInitialProgress(progressBg);
  _headerProgressTarget = _headerProgressDisplayed;
  // CSS owns the full width; only transform changes from now on.
  progressBg.style.width = '';
  paintHeaderProgress(progressBg, _headerProgressDisplayed);
}

function shouldSnapHeaderProgress(): boolean {
  if (
    typeof window === 'undefined' ||
    typeof window.requestAnimationFrame !== 'function' ||
    typeof window.cancelAnimationFrame !== 'function'
  ) {
    return true;
  }
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return true;
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
}

function runHeaderProgressFrame(now: number): void {
  _headerProgressFrame = null;
  const progressBg = _headerProgressElement;
  if (!progressBg) return;

  if (shouldSnapHeaderProgress()) {
    paintHeaderProgress(progressBg, _headerProgressTarget);
    _headerProgressLastFrameAt = null;
    return;
  }

  const elapsedSinceLastFrame =
    _headerProgressLastFrameAt === null ? Number.NaN : now - _headerProgressLastFrameAt;
  const elapsed =
    Number.isFinite(elapsedSinceLastFrame) && elapsedSinceLastFrame >= 0
      ? elapsedSinceLastFrame
      : HEADER_PROGRESS_FRAME_MS;
  _headerProgressLastFrameAt = now;
  const alpha = 1 - Math.exp(-elapsed / HEADER_PROGRESS_TAU_MS);
  const next =
    _headerProgressDisplayed + (_headerProgressTarget - _headerProgressDisplayed) * alpha;
  paintHeaderProgress(progressBg, next);

  if (Math.abs(_headerProgressTarget - _headerProgressDisplayed) <= HEADER_PROGRESS_EPSILON) {
    paintHeaderProgress(progressBg, _headerProgressTarget);
    _headerProgressLastFrameAt = null;
    return;
  }

  _headerProgressFrame = window.requestAnimationFrame(runHeaderProgressFrame);
}

function setHeaderProgressTarget(progressBg: HTMLElement, percent: number): void {
  attachHeaderProgress(progressBg);
  _headerProgressTarget = clampProgress(percent);

  // Visible completion follows the same EMA as every other target. Callers may
  // release their holder immediately after publishing 100; the existing 400 ms
  // opacity fade leaves the frame loop enough time to converge naturally without
  // delaying the underlying work or snapping the final visible gap.
  if (shouldSnapHeaderProgress()) {
    cancelHeaderProgressFrame();
    paintHeaderProgress(progressBg, _headerProgressTarget);
    return;
  }

  if (Math.abs(_headerProgressTarget - _headerProgressDisplayed) <= HEADER_PROGRESS_EPSILON) {
    cancelHeaderProgressFrame();
    paintHeaderProgress(progressBg, _headerProgressTarget);
    return;
  }

  if (_headerProgressFrame === null) {
    // requestAnimationFrame timestamps share performance.now()'s time origin.
    // Record the real idle-to-frame gap so 60/90/120 Hz displays and delayed
    // frames all follow the same 160 ms time constant.
    _headerProgressLastFrameAt = headerProgressNow();
    _headerProgressFrame = window.requestAnimationFrame(runHeaderProgressFrame);
  }
}

function resetHeaderProgress(progressBg: HTMLElement): void {
  attachHeaderProgress(progressBg);
  cancelHeaderProgressFrame();
  _headerProgressTarget = 0;
  paintHeaderProgress(progressBg, 0);
}

function displayedProgress(progressBg: HTMLElement | null): number {
  if (!progressBg) return 0;
  attachHeaderProgress(progressBg);
  // The old width transition retained its destination through the fade. Keep
  // that logical value so a quick hide/show cannot lose an update that had
  // not reached the screen before its first animation frame.
  return _headerProgressTarget;
}

function handleHeaderProgressVisibility(): void {
  if (document.visibilityState === 'visible' || !_headerProgressElement) return;
  cancelHeaderProgressFrame();
  paintHeaderProgress(_headerProgressElement, _headerProgressTarget);
}

function removeHeaderLoadingIndicators(): void {
  // Header progress stays intentionally text + determinate background only.
  // Remove stale or dynamically reintroduced spinners in addition to the CSS
  // guard so they cannot keep animating while visually hidden.
  document.querySelectorAll(HEADER_LOADING_INDICATOR_SELECTOR).forEach((indicator) => {
    indicator.remove();
  });
}

function foregroundLoader(): [string, LoaderHolder] | null {
  let foreground: [string, LoaderHolder] | null = null;
  for (const entry of _loaderHolders) {
    if (
      !foreground ||
      (entry[1].priority && !foreground[1].priority) ||
      (entry[1].priority === foreground[1].priority && entry[1].order > foreground[1].order)
    ) {
      foreground = entry;
    }
  }
  return foreground;
}

/**
 * The account pill stays usable while the header shows a loader. Publish its
 * width so the loader text ends, with an ellipsis, before the pill begins.
 */
function syncHeaderActionsInset(): void {
  const header = document.getElementById('main-header');
  const actions = header?.querySelector<HTMLElement>('.header-right');
  if (!header || !actions) return;
  const width = actions.offsetWidth;
  header.style.setProperty('--header-actions-inset', width > 0 ? `${width + 12}px` : '0px');
}

let _headerActionsObserved = false;

function observeHeaderActions(): void {
  if (_headerActionsObserved || typeof ResizeObserver === 'undefined') return;
  const actions = document.querySelector<HTMLElement>('#main-header .header-right');
  if (!actions) return;
  _headerActionsObserved = true;
  new ResizeObserver(() => syncHeaderActionsInset()).observe(actions);
}

function getLoadingTextContent(loadingText: HTMLElement | null): HTMLElement | null {
  if (!loadingText) return null;

  const existing = loadingText.querySelector<HTMLElement>('.header-loading-text-content');
  if (existing) return existing;

  // Preserve compatibility with isolated embeds and tests that still provide
  // the legacy container without the inner ellipsis element.
  const content = document.createElement('span');
  content.className = 'header-loading-text-content';
  content.textContent = loadingText.textContent || '';
  loadingText.replaceChildren(content);
  return content;
}

// The header shows the status on up to two lines, vertically centred in its
// box: the wordmark's place in the compact sidebar (owner decision 2026-12-06)
// and the header row on phones and wide headers (owner request 2026-12-08),
// by the same rules in each. When a showing status changes its line count,
// its first line glides to its new centre on the status box's own entrance
// (css/style.css, the transform transition of .header-loading-text; owner
// decision 2026-12-06, App 9.0.856), which starts at once, as the text changes
// at once; the boot splash's rise it followed before held the line still for
// 0.4 s. toast.test.ts pins the parity. A new second line fades in from the
// moment it comes, over the splash loader's fade (boot-splash-spinner-in) but
// without its wait, and a leaving second line goes with the text it belonged
// to: a status's words, such as a PRO upload count, move between the lines,
// so a line that waited would hide them and one that lingered would show them
// twice (owner decision 2026-12-06). The copy that shows a new second line
// takes the status box's own rules, so it lands on the status in every layout
// (e2e/safe-area-layout.test.ts).
const STATUS_LINE_MOVE_MS = 1000;
const STATUS_LINE_MOVE_EASING = 'cubic-bezier(0.08, 0.82, 0.17, 1)';
const STATUS_LINE_FADE_MS = 350;
const STATUS_LINE_FADE_EASING = 'ease-out';

interface StatusLineMotion {
  content: HTMLElement;
  /** The aria-hidden copy of the status box that shows the new second line. */
  ghost: HTMLElement | null;
  /** The copy's text element, whose opacity is the new second line's. */
  rest: HTMLElement | null;
  animations: Animation[];
  /** How strongly a second line showed when the change came. */
  shownBefore: number;
}

let _statusLineMotion: StatusLineMotion | null = null;

// The animation frame in which the header last lost its loading class. A show
// in that same frame finds the status still on screen, because the header
// never left, so its text moves as a showing status's does: one PRO upload
// batch closes its loader and the next opens one in the same task.
let _loaderLeftFrame: number | null = null;

function animationFrameTime(): number | null {
  const time = typeof document === 'undefined' ? null : document.timeline?.currentTime;
  return typeof time === 'number' ? time : null;
}

// In the compact sidebar the status and the wordmark cross on one rail, so
// the side coming in waits there until the leaving side has mostly gone
// (css/style.css, the swap's transition-delay; owner request 2026-12-08). A
// swap that turns back while the side it brings back still shows, at least
// 10% opaque, starts at once instead: a reversed transition holds its whole
// delay where it stands, so that side would stop half-faded. So does a swap
// whose leaving side is under 10% as well, such as one that comes while the
// side the last swap brought back still waits under 10%: the leaving side
// only falls from there, so the side coming back cannot cross it, and a wait
// would only leave the rail empty. Otherwise a side under 10% cannot be
// seen, so it waits as a settled side does, held where it stands while the
// leaving side, which shows, goes first: brought back at once, it would
// cross that side. Each swap decides from both sides' opacity as it comes,
// so a swap after a settled one waits again.
const HEADER_SWAP_TURNED_CLASS = 'loader-swap-turned';
// The swap's visibility line: its waits keep the two sides from overlapping
// while both are at least this opaque, and a side under it counts as gone.
const HEADER_SWAP_SHOWN_OPACITY = 0.1;

function swapSideOpacity(side: HTMLElement | null): number {
  return side ? Number.parseFloat(getComputedStyle(side).opacity) : 0;
}

function markHeaderSwap(
  header: HTMLElement,
  coming: HTMLElement | null,
  leaving: HTMLElement | null,
): void {
  const turned =
    swapSideOpacity(coming) >= HEADER_SWAP_SHOWN_OPACITY ||
    swapSideOpacity(leaving) < HEADER_SWAP_SHOWN_OPACITY;
  header.classList.toggle(HEADER_SWAP_TURNED_CLASS, turned);
}

function stopStatusLineMotion(): void {
  const motion = _statusLineMotion;
  if (!motion) return;
  _statusLineMotion = null;
  for (const animation of motion.animations) animation.cancel();
  motion.ghost?.remove();
  motion.content.style.removeProperty('clip-path');
}

function statusLineMotionAllowed(loadingText: HTMLElement, content: HTMLElement): boolean {
  // Animation.finished arrived after element.animate (Chromium 84); without
  // it the motion could not clean up after itself.
  if (typeof content.animate !== 'function') return false;
  if (typeof Animation !== 'function' || !('finished' in Animation.prototype)) return false;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
  // While the status box itself still enters (or leaves), a copy laid over
  // it would stand still in the box's final place: change the text in place.
  if (loadingText.getAnimations?.().some((animation) => animation.playState === 'running')) {
    return false;
  }
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches !== true;
  } catch {
    return true;
  }
}

// A status that ends in a count, such as a PRO upload's "12/120", keeps the
// count whole when the clamp would cut the status (owner decision 2026-12-08):
// the words end in the ellipsis, and the count ends the last line with the
// space the status puts before it. A status that fits keeps its plain text,
// so it looks exactly as before in every layout. The count is the status's
// last characters. File transfers keep their whole percentage in that same
// space. Only a transfer supplies a percent, even if a file name ends in %.
const STATUS_COUNT_PATTERN = /^(.*?)(\s*)(\p{Nd}+\/\p{Nd}+|(?:100|[0-9]{1,2})%)$/su;
const STATUS_COUNT_ATTRIBUTE = 'data-status-count';
const TRANSFER_PERCENT_ATTRIBUTE = 'data-transfer-percent';

/** The count at the end of a status, with the space before it, or null. */
function statusCount(content: HTMLElement, text: string): string | null {
  if (text.endsWith('%') && !content.hasAttribute(TRANSFER_PERCENT_ATTRIBUTE)) return null;
  // The shortest words leave the count all of its digits.
  const match = STATUS_COUNT_PATTERN.exec(text);
  return match && /\S/u.test(match[1] ?? '') ? `${match[2]}${match[3]}` : null;
}

// Keep the progress bar's name stable. Its aria-valuenow already reports
// the number, including when the clamp uses the visually hidden label.
function writeStatusLabel(target: HTMLElement, text: string, percent: string | null): void {
  if (!percent) {
    target.textContent = text;
    return;
  }
  const value = document.createElement('span');
  value.setAttribute('aria-hidden', 'true');
  value.textContent = percent;
  target.replaceChildren(text.slice(0, -percent.length), value);
}

/**
 * Writes a status into a status text element: its plain text, or, given its
 * count and the words to show, the count layout (css/style.css). There a
 * visually hidden copy of the whole status is the element's only text, so
 * the element's text and what a reader gets stay the status, its count once.
 * Two aria-hidden parts draw the rest from their data: the count, and the
 * words, which wrap around room for the count at the end of their second
 * line. The copy and the count come before the words: WebKit's clamp takes
 * a part after the words for more lines and adds its own ellipsis. Returns
 * the words, or null for plain text.
 */
function writeStatusText(
  content: HTMLElement,
  text: string,
  count: string | null,
  shown = '',
): HTMLElement | null {
  const percent = content.hasAttribute(TRANSFER_PERCENT_ATTRIBUTE)
    ? statusCount(content, text)
    : null;
  if (count === null) {
    content.removeAttribute(STATUS_COUNT_ATTRIBUTE);
    writeStatusLabel(content, text, percent);
    return null;
  }
  const reader = document.createElement('span');
  reader.className = 'sr-only';
  writeStatusLabel(reader, text, percent);
  const drawn = document.createElement('span');
  drawn.className = 'header-loading-text-count';
  drawn.setAttribute('aria-hidden', 'true');
  drawn.dataset.count = count;
  const words = document.createElement('span');
  words.className = 'header-loading-text-words';
  words.setAttribute('aria-hidden', 'true');
  words.dataset.words = shown;
  const room = document.createElement('span');
  room.className = 'header-loading-text-room';
  room.dataset.count = count;
  words.append(room);
  content.setAttribute(STATUS_COUNT_ATTRIBUTE, '');
  content.replaceChildren(reader, drawn, words);
  return words;
}

/** Whether a status takes no more than the two lines its clamp shows. */
function statusFits(content: HTMLElement): boolean {
  // The lines the clamp hides past the second still count in scrollHeight.
  return content.scrollHeight <= content.clientHeight + 1;
}

/**
 * How many UTF-16 units of a laid-out text sit on its first two lines: the
 * longest start of it that reaches no lower than one line below its first
 * unit. Its lines only go down as the text goes on, so halving finds it.
 */
function twoLineLength(text: Text, lineHeight: number): number {
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, 1);
  const firstBottom = range.getBoundingClientRect().bottom;
  let low = 1;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    range.setEnd(text, middle);
    if (range.getBoundingClientRect().bottom - firstBottom < lineHeight * 1.5) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * Shows as many of a cut status's words as its two lines take, then an
 * ellipsis the status writes itself, where the clamp would put one: WebKit
 * draws the clamp's own ellipsis under a right-to-left count. Laid out once
 * as text, the words show where their second line ends; there they take the
 * ellipsis, giving up a whole character at a time until they stay within
 * two lines' height. The height decides, not the clamp: in a narrow box a
 * second line that only the room for the count takes is no line to the
 * clamp, which would show a third.
 */
function cutStatusWords(content: HTMLElement, words: HTMLElement, whole: string): void {
  const lineHeight = Number.parseFloat(getComputedStyle(content).lineHeight);
  const fits = () => content.scrollHeight <= 2 * lineHeight + 1;
  const text = document.createTextNode(whole);
  words.append(text);
  // Without a line height to measure by, the clamp cuts the words.
  const shownWhole = !(lineHeight > 0) || fits();
  const end = shownWhole ? whole.length : twoLineLength(text, lineHeight);
  text.remove();
  if (shownWhole) {
    words.dataset.words = whole;
    return;
  }
  let head = fitToMessageLength(whole, end);
  for (;;) {
    head = head.trimEnd();
    words.dataset.words = `${head}${ELLIPSIS}`;
    if (head === '' || fits()) return;
    head = fitToMessageLength(head, head.length - 1);
  }
}

// The status text's width when the layout of its count was last chosen.
let _statusCountWidth = Number.NaN;

/**
 * Writes the header's status: a status with a count that the clamp would
 * cut takes the count layout. Only a status with a count reads layout.
 */
function fitStatusText(content: HTMLElement, text: string): void {
  writeStatusText(content, text, null);
  const count = statusCount(content, text);
  if (count === null) return;
  _statusCountWidth = content.getBoundingClientRect().width;
  if (statusFits(content)) return;
  const words = writeStatusText(content, text, count)!;
  cutStatusWords(content, words, text.slice(0, text.length - count.length));
}

/**
 * Decides the layout of a status with a count again when its box is no
 * longer as wide as when it was last decided, at the same text.
 */
function refitStatusCount(content: HTMLElement): void {
  const width = content.getBoundingClientRect().width;
  if (!(width > 0) || Math.abs(width - _statusCountWidth) < 0.5) return;
  // A copy laid over the status would keep the old layout: the motion
  // ends where it would have, as when the text changes in place.
  stopStatusLineMotion();
  fitStatusText(content, content.textContent ?? '');
}

let _statusCountObserver: ResizeObserver | null = null;

/**
 * While a status with a count shows, a new width of its box (a turned phone,
 * a resized window, the account pill's width, the sidebar and phone layouts
 * swapping) decides its layout again, at the same text; a size report at the
 * old width changes nothing. The watch ends when the status loses its count
 * or the loader hides.
 *
 * It watches the status text, which always spans the box's width, not the
 * box: the account pill's watch (observeHeaderActions) moves the box's edge
 * while the browser reports sizes, and a box at the pill's own depth would
 * then wait for the next frame, with a "ResizeObserver loop" error. The text
 * sits a level deeper, so its new width still comes in the same frame.
 *
 * A status that shows again with the text it left with keeps the layout it
 * left with (setStatusText writes nothing then), so a box that changed width
 * while the header showed no status is decided again before the watch
 * starts. In the watch's first report, alone in its frame, the new layout
 * would change the text's height inside the report itself: the same
 * "ResizeObserver loop" error.
 */
function watchStatusCount(content: HTMLElement | null, text: string): void {
  if (!content || statusCount(content, text) === null || typeof ResizeObserver === 'undefined') {
    unwatchStatusCount();
    return;
  }
  if (_statusCountObserver) return;
  refitStatusCount(content);
  const observer = new ResizeObserver(() => {
    if (_statusCountObserver === observer) refitStatusCount(content);
  });
  _statusCountObserver = observer;
  observer.observe(content);
}

function unwatchStatusCount(): void {
  _statusCountObserver?.disconnect();
  _statusCountObserver = null;
}

/**
 * Lays an aria-hidden copy of the status box over it, showing `text`. The
 * copy takes the box's own rules and the status's layout, the count layout
 * and the words it shows included, so its lines fall exactly where the
 * status's would; the box's id stays on the original only.
 */
function addStatusGhost(loadingText: HTMLElement, status: HTMLElement, text: string): HTMLElement {
  const box = loadingText.cloneNode(false) as HTMLElement;
  box.removeAttribute('id');
  box.setAttribute('aria-hidden', 'true');
  box.classList.add('header-loading-text-ghost');
  const content = document.createElement('span');
  content.className = 'header-loading-text-content';
  const words = status.querySelector<HTMLElement>(':scope > .header-loading-text-words');
  writeStatusText(content, text, words ? statusCount(status, text) : null, words?.dataset.words);
  box.append(content);
  loadingText.after(box);
  return content;
}

function setStatusText(
  loadingText: HTMLElement | null,
  content: HTMLElement,
  text: string,
  animate: boolean,
  showPercent: boolean,
): void {
  if (
    content.textContent === text &&
    content.hasAttribute(TRANSFER_PERCENT_ATTRIBUTE) === showPercent
  )
    return;
  content.toggleAttribute(TRANSFER_PERCENT_ATTRIBUTE, showPercent);
  if (!animate || !loadingText?.parentElement || !statusLineMotionAllowed(loadingText, content)) {
    stopStatusLineMotion();
    fitStatusText(content, text);
    return;
  }

  // Where the first line is seen now and how strongly a new second line
  // shows (a fade this change interrupts included), then where the previous
  // and the new text sit once still. A motion that has not started yet never
  // reached the screen, which still shows what came before it: a status that
  // goes to one line and back within a frame keeps its second line.
  const seen = content.getBoundingClientRect();
  const interrupted = _statusLineMotion;
  let fadingIn = Number.NaN;
  if (interrupted?.animations.every((animation) => animation.pending)) {
    fadingIn = interrupted.shownBefore;
  } else if (interrupted?.rest) {
    fadingIn = Number.parseFloat(getComputedStyle(interrupted.rest).opacity);
  }
  stopStatusLineMotion();
  const settled = content.getBoundingClientRect();
  fitStatusText(content, text);
  const next = content.getBoundingClientRect();
  const lineHeight = Number.parseFloat(getComputedStyle(content).lineHeight);
  if (!(lineHeight > 0)) return;
  const fromLines = Math.max(1, Math.round(settled.height / lineHeight));
  const toLines = Math.max(1, Math.round(next.height / lineHeight));
  const offset = seen.top - next.top;
  const shownSecond = Number.isFinite(fadingIn) ? fadingIn : fromLines > 1 ? 1 : 0;
  const moves = Math.abs(offset) >= 0.5;
  // A leaving second line has gone with its text already.
  const fadesIn = toLines > 1 && shownSecond < 1;
  if (!moves && !fadesIn) return;

  const move: KeyframeAnimationOptions = {
    duration: STATUS_LINE_MOVE_MS,
    easing: STATUS_LINE_MOVE_EASING,
  };
  const animations: Animation[] = [];
  if (moves) {
    animations.push(
      content.animate(
        [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' }],
        move,
      ),
    );
  }
  let rest: HTMLElement | null = null;
  if (fadesIn) {
    // The status shows its first line only; the copy shows the rest and
    // fades it in from the start, or on from where an interrupted fade
    // left it, both moving as one.
    rest = addStatusGhost(loadingText, content, text);
    content.style.setProperty('clip-path', `inset(0 0 calc(100% - ${lineHeight}px) 0)`);
    rest.style.setProperty('clip-path', `inset(${lineHeight}px 0 0 0)`);
    if (moves) {
      animations.push(
        rest.animate(
          [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' }],
          move,
        ),
      );
    }
    animations.push(
      rest.animate([{ opacity: shownSecond }, { opacity: 1 }], {
        duration: STATUS_LINE_FADE_MS * (1 - shownSecond),
        easing: STATUS_LINE_FADE_EASING,
        fill: 'forwards',
      }),
    );
  }

  const motion: StatusLineMotion = {
    content,
    ghost: rest?.parentElement ?? null,
    rest,
    animations,
    shownBefore: shownSecond,
  };
  _statusLineMotion = motion;
  Promise.all(animations.map((animation) => animation.finished)).then(
    () => {
      if (_statusLineMotion === motion) stopStatusLineMotion();
    },
    () => undefined,
  );
}

/**
 * The status and fill share one progress value. While a loader shows, #header-progress is a
 * progress bar named by the status: indeterminate until the foreground holder
 * reports progress, then that holder's whole percent, rounded down so that 100
 * comes only when a holder reports it (PRO transfers and the operator uplink
 * keep 100 for completion). The value follows the holder's target, never a
 * frame of the fill's motion, and is written only when the whole percent
 * changes: NVDA beeps by default on each change of a progress bar's value, and
 * a write of the same value still queues a mutation. Attribute reads only, no
 * layout.
 *
 * The bar is not the fill. The fill is scaled with the value, and NVDA
 * remembers a bar's last reported value by where its box is centred: on the
 * fill, whose box grew and moved with the value, every whole percent was
 * spoken instead of each 10 percent, and at 0 the empty box was offscreen, so
 * NVDA passed over the indeterminate bar (the box measured on Chromium through
 * Windows UI Automation). The bar's box is the fill's full extent, which no
 * value changes (css/style.css). Like the fill, the bar takes no pointer, so
 * exploring the header by touch, or with NVDA's mouse tracking, finds the
 * header and not the bar; swiping and browse mode reach it. A copy of the
 * header markup without the element, such as an older test fixture, keeps its
 * fill and exposes no progress bar.
 */
function syncHeaderProgressSemantics(progressBar: HTMLElement, holder: LoaderHolder | null): void {
  if (!holder) {
    for (const name of HEADER_PROGRESS_ARIA) progressBar.removeAttribute(name);
    return;
  }
  if (progressBar.getAttribute('role') !== 'progressbar') {
    progressBar.setAttribute('role', 'progressbar');
    progressBar.setAttribute('aria-labelledby', HEADER_PROGRESS_LABEL_ID);
    progressBar.setAttribute('aria-valuemin', '0');
    progressBar.setAttribute('aria-valuemax', '100');
  }
  if (!holder.progressKnown) {
    progressBar.removeAttribute('aria-valuenow');
    return;
  }
  const value = String(Math.floor(holder.percent));
  if (progressBar.getAttribute('aria-valuenow') !== value) {
    progressBar.setAttribute('aria-valuenow', value);
  }
}

/**
 * `animateText` lets a status that is already showing move between one and
 * two lines; a status that is only now arriving takes its place directly.
 */
function renderLoader(holder: LoaderHolder, animateText = true): void {
  const loadingText = document.getElementById('header-loading-text');
  const loadingTextContent = getLoadingTextContent(loadingText);
  const progressBg = document.getElementById('header-progress-bg') as HTMLElement | null;
  const progressBar = document.getElementById(HEADER_PROGRESS_BAR_ID);
  if (loadingTextContent) {
    const label = typeof holder.text === 'function' ? holder.text() : holder.text;
    const text = holder.showPercent ? `${label} ${Math.floor(holder.percent)}%` : label;
    setStatusText(loadingText, loadingTextContent, text, animateText, holder.showPercent);
    watchStatusCount(loadingTextContent, text);
  }
  if (progressBg) setHeaderProgressTarget(progressBg, holder.percent);
  if (progressBar) syncHeaderProgressSemantics(progressBar, holder);
}

export function updateLoader(percent: number, id?: string): void {
  // Explicit IDs are strict ownership tokens. Once removed, a late callback
  // with that ID must not repaint a newer operation's loader.
  if (id !== undefined) {
    const holder = _loaderHolders.get(id);
    if (!holder) return;
    holder.percent = clampProgress(percent);
    holder.progressKnown = true;
    if (foregroundLoader()?.[0] === id) renderLoader(holder);
    return;
  }

  // No-ID callers own the default holder. If a named operation is temporarily
  // in front, retain the default operation's tick without repainting that
  // foreground. Named flows must use their ID for the same reason.
  const target = _loaderHolders.get(DEFAULT_LOADER_ID);
  if (target) {
    target.percent = clampProgress(percent);
    target.progressKnown = true;
    if (foregroundLoader()?.[0] === DEFAULT_LOADER_ID) renderLoader(target);
    return;
  }

  // Some older flows publish a progress tick before acquiring a holder. Keep
  // that harmless direct-DOM behavior only when no operation currently owns
  // the surface; otherwise it could corrupt an unrelated named transfer.
  if (_loaderHolders.size > 0) return;
  const progressBg = document.getElementById('header-progress-bg') as HTMLElement | null;
  if (progressBg) {
    attachHeaderProgress(progressBg);
    cancelHeaderProgressFrame();
    _headerProgressTarget = clampProgress(percent);
    paintHeaderProgress(progressBg, _headerProgressTarget);
  }
}

export function showLoader(
  show: boolean,
  txt?: LoaderText,
  id?: string,
  options: LoaderOptions = {},
): void {
  removeHeaderLoadingIndicators();
  const key = id ?? DEFAULT_LOADER_ID;
  const header = document.getElementById('main-header');
  const loadingText = document.getElementById('header-loading-text');
  const loadingTextContent = getLoadingTextContent(loadingText);
  const progressBg = document.getElementById('header-progress-bg') as HTMLElement | null;

  if (show) {
    const existing = _loaderHolders.get(key);
    const holder: LoaderHolder = existing
      ? {
          ...existing,
          text: txt ?? existing.text,
        }
      : {
          text: txt ?? loadingTextContent?.textContent ?? '',
          // Retaining the displayed value preserves the legacy quick
          // hide/show transition. New determinate flows should publish their
          // initial 0 tick.
          percent: key === DEFAULT_LOADER_ID ? displayedProgress(progressBg) : 0,
          // The carried-over percent is not this holder's progress: the bar
          // stays indeterminate until the holder reports its own.
          progressKnown: false,
          showPercent: false,
          order: ++_loaderOrder,
          priority: options.priority === true,
        };
    if (options.transferPercent !== undefined) {
      holder.percent = clampProgress(options.transferPercent);
      holder.progressKnown = true;
      holder.showPercent = true;
    } else if (txt !== undefined) {
      holder.showPercent = false;
    }
    _loaderHolders.set(key, holder);
    clearManagedTimer('loader-reset');
    syncHeaderActionsInset();
    // A status that arrives with the header's own entrance takes its place
    // directly; only one already showing moves between one and two lines,
    // including one whose header lost its class earlier in this frame.
    const showing =
      header?.classList.contains('loading') === true ||
      (_loaderLeftFrame !== null && animationFrameTime() === _loaderLeftFrame);
    if (header && !header.classList.contains('loading')) {
      markHeaderSwap(header, loadingText, document.getElementById('app-logo'));
    }
    header?.classList.add('loading');
    // Repeated progress/text updates for an existing background holder must
    // not promote it over a newer foreground operation.
    if (foregroundLoader()?.[0] === key) renderLoader(holder, showing);
  } else {
    _loaderHolders.delete(key);
    const foreground = foregroundLoader();
    if (foreground) {
      renderLoader(foreground[1]);
      return;
    }
    if (header?.classList.contains('loading')) {
      _loaderLeftFrame = animationFrameTime();
      markHeaderSwap(header, document.getElementById('app-logo'), loadingText);
    }
    header?.classList.remove('loading');
    // The status keeps its text and layout while it leaves.
    unwatchStatusCount();
    // The progress bar ends with the last holder; the 400 ms reset below only
    // repaints the fading fill.
    const progressBar = document.getElementById(HEADER_PROGRESS_BAR_ID);
    if (progressBar) syncHeaderProgressSemantics(progressBar, null);
    setManagedTimer(
      'loader-reset',
      () => {
        if (progressBg && _loaderHolders.size === 0) resetHeaderProgress(progressBg);
      },
      400,
    );
  }
}

// ─── Toast ───────────────────────────────────────────────────────

function charCount(value: string): number {
  return Array.from(value).length;
}

function sliceChars(value: string, start: number, end?: number): string {
  return Array.from(value).slice(start, end).join('');
}

function truncateValue(value: string, maxChars: number): string {
  if (charCount(value) <= maxChars) return value;

  const extension = value.match(/(\.[a-z0-9]{1,8})$/i)?.[1] || '';
  const suffixLength = charCount(extension);

  if (extension && maxChars > suffixLength + 2) {
    const headLength = maxChars - suffixLength - charCount(ELLIPSIS);
    return `${sliceChars(value, 0, headLength)}${ELLIPSIS}${extension}`;
  }

  return `${sliceChars(value, 0, Math.max(1, maxChars - charCount(ELLIPSIS)))}${ELLIPSIS}`;
}

function truncateQuotedValues(line: string): string {
  return line.replace(/"([^"]+)"/g, (match, value: string) => {
    const overhead = charCount(line) - charCount(value);
    const lineFitLimit = TOAST_MAX_LINE_CHARS - overhead;
    const valueLimit = Math.min(TOAST_DYNAMIC_VALUE_CHARS, Math.max(8, lineFitLimit));
    if (charCount(value) <= valueLimit) return match;
    return `"${truncateValue(value, valueLimit)}"`;
  });
}

function truncateColonValue(line: string): string {
  const colon = TOAST_COLON_RE.exec(line);
  if (!colon) return line;

  const valueStart = colon.index + colon[0].length;
  const prefix = line.slice(0, valueStart);
  const value = line.slice(valueStart);
  return `${prefix}${truncateValue(value, TOAST_COLON_VALUE_CHARS)}`;
}

function formatToastLine(line: string): string {
  let formatted = truncateQuotedValues(line);
  formatted = truncateColonValue(formatted);

  if (charCount(formatted) <= TOAST_MAX_LINE_CHARS) return formatted;
  return truncateValue(formatted, TOAST_MAX_LINE_CHARS);
}

function formatToastText(text: string): string {
  return text.replace(/\r\n?/g, '\n').split('\n').map(formatToastLine).join('\n');
}

function toastDurationMs(displayText: string, requestedMs: number | undefined): number {
  const readingMs = charCount(displayText.replace(/\n/g, '')) * TOAST_READING_MS_PER_CHAR;
  const minimumMs = Math.max(1000, requestedMs || TOAST_DEFAULT_DURATION_MS);
  return Math.max(minimumMs, Math.min(TOAST_MAX_DURATION_MS, readingMs));
}

// A window on top makes the rest of the page inert and aria-hidden
// (src/ui/dom.ts), the toast included, so a screen reader no longer hears
// it. Every window in index.html carries a visually hidden status marked
// data-toast-echo, so that what was done in the window is still answered.
// While that window is the one on top, the toast is repeated there until it
// hides. A window can open in the same moment as its toast, and a status
// that appears with its text already in it is often not read, so the text
// follows a moment later.
const TOAST_ECHO_DELAY_MS = 100;
const TOAST_ECHO_SELECTOR = '[data-toast-echo]';
const HIDDEN_FROM_ASSISTIVE_TECHNOLOGY = '[inert], [aria-hidden="true"], [hidden]';
let _toastEcho: HTMLElement | null = null;

function clearToastEcho(): void {
  clearManagedTimer('toast-echo');
  if (_toastEcho) _toastEcho.textContent = '';
  _toastEcho = null;
}

function echoToast(toast: HTMLElement, displayText: string): void {
  clearToastEcho();
  if (!toast.closest(HIDDEN_FROM_ASSISTIVE_TECHNOLOGY)) return;
  setManagedTimer(
    'toast-echo',
    () => {
      const echo = Array.from(document.querySelectorAll<HTMLElement>(TOAST_ECHO_SELECTOR)).find(
        (region) => !region.closest(HIDDEN_FROM_ASSISTIVE_TECHNOLOGY),
      );
      if (!echo) return;
      echo.textContent = displayText;
      _toastEcho = echo;
    },
    TOAST_ECHO_DELAY_MS,
  );
}

interface ToastOptions {
  durationMs?: number;
  /** Aborting it takes this toast down, but never a newer one in its place. */
  signal?: AbortSignal;
  /**
   * For a toast that can come together with a centred window and would cover
   * its buttons: it waits until the window is closed and any other toast has
   * gone, and shows then only if this still returns true. Under a window that
   * opens later, from something else the person does, it runs out as usual.
   */
  afterWindow?: () => boolean;
  /**
   * Leaves the toast out while the screensaver is open. For a notice of normal
   * work that comes with every track: from across the room it reads as a fault.
   */
  skipOverScreensaver?: boolean;
  /**
   * The panel of a window that opens with this toast. Where the toast would
   * lie over its controls, only a screen reader gets the message, through the
   * window's own status.
   */
  clearOf?: HTMLElement | null;
  /**
   * What the message asks the person to use, on the page itself. Where the
   * toast would lie over it, it stands above it instead.
   */
  above?: Pick<Element, 'getBoundingClientRect'> | null;
  /**
   * For the reason why something stopped or was passed over: the ordinary
   * notices of what comes next (`givesWay`) are left out while it shows.
   */
  keepReadable?: boolean;
  /** Leaves the toast out while one that has to stay readable is showing. */
  givesWay?: boolean;
  /**
   * Shows the toast without having it read aloud: for a change that another
   * live region on the page already reads out in the same words.
   */
  silent?: boolean;
}

interface ToastRequest {
  msg: unknown;
  options: ToastOptions;
}

// A window that opens this soon after a toast was opened by the same action.
const TOAST_WITH_WINDOW_MS = 300;
let _shownToast: ToastRequest | null = null;
let _shownToastAt = 0;
let _waitingToast: ToastRequest | null = null;
let _stopWatchingWindows: (() => void) | null = null;

function settleWaitingToast(): void {
  const windowOpen = isCenteredWindowOpen();
  if (
    windowOpen &&
    _shownToast?.options.afterWindow &&
    performance.now() - _shownToastAt < TOAST_WITH_WINDOW_MS
  ) {
    // The window opened over it.
    _waitingToast = _shownToast;
    hideToast();
    return;
  }
  if (_waitingToast && !windowOpen && !_shownToast) {
    const { msg, options } = _waitingToast;
    _waitingToast = null;
    if (options.afterWindow?.()) showToast(msg, options);
  }
  if (!_waitingToast && !_shownToast?.options.afterWindow) {
    _stopWatchingWindows?.();
    _stopWatchingWindows = null;
  }
}

// The least space between a toast and the panel it has to stay clear of.
const TOAST_PANEL_GAP_PX = 8;

/** Offsets leave out the entrance motion of both, so this is where they come to rest. */
function wouldCover(toast: HTMLElement, panel: HTMLElement): boolean {
  return toast.offsetTop < panel.offsetTop + panel.offsetHeight + TOAST_PANEL_GAP_PX;
}

/** A margin is in none of the toast's transitions, so it moves before it shows. */
function placeToastAbove(toast: HTMLElement, target: ToastOptions['above']): void {
  toast.style.marginBottom = '';
  if (!target) return;
  const { top, bottom } = target.getBoundingClientRect();
  const targetTop = viewportLengthToBodyCssPixels(top);
  const toastBottom = toast.offsetTop + toast.offsetHeight;
  if (toastBottom <= targetTop || toast.offsetTop >= viewportLengthToBodyCssPixels(bottom)) return;
  const lift = Math.min(toastBottom - targetTop + TOAST_PANEL_GAP_PX, toast.offsetTop);
  toast.style.marginBottom = `${Math.ceil(lift)}px`;
}

/** `fullText` is the tooltip of a message shown shortened. */
function writeToastText(msgEl: HTMLElement, displayText: string, fullText = ''): void {
  msgEl.innerText = displayText;
  msgEl.title = fullText;
}

function hideToast(): void {
  _shownToast = null;
  clearToastEcho();
  document.getElementById('toast')?.classList.remove('show');
  // The hidden toast stays in the page, where a screen reader would still
  // find its last text. Only the text goes: hiding the live region itself
  // could keep the next toast from being read.
  setManagedTimer(
    'toast-hide',
    () => {
      const msgEl = document.getElementById('toast-msg');
      if (msgEl) writeToastText(msgEl, '');
    },
    TOAST_FADE_OUT_MS,
  );
  settleWaitingToast();
}

/**
 * Shows a toast and returns how many milliseconds later it has faded out, or 0
 * when nothing shows now.
 */
export function showToast(msg: unknown, options: ToastOptions = {}): number {
  if (options.signal?.aborted) return 0;
  if (options.skipOverScreensaver && isScreensaverOpen()) return 0;
  if (options.givesWay && _shownToast?.options.keepReadable) return 0;
  try {
    const t = document.getElementById('toast');
    const msgEl = document.getElementById('toast-msg');
    const text = msg === undefined || msg === null ? '' : String(msg);
    const displayText = formatToastText(text);

    if (!t || !msgEl) {
      console.info('[Toast]', displayText);
      return 0;
    }

    const request: ToastRequest = { msg, options };
    if (options.afterWindow) {
      _stopWatchingWindows ??= onOverlayStackChange(settleWaitingToast);
      if (isCenteredWindowOpen()) {
        _waitingToast = request;
        return 0;
      }
      _waitingToast = null;
    }
    _shownToast = request;
    _shownToastAt = performance.now();
    options.signal?.addEventListener(
      'abort',
      () => {
        if (_shownToast === request) hideToast();
      },
      { once: true },
    );

    // Before the text: a live region leaves out what is hidden from readers.
    if (options.silent) msgEl.setAttribute('aria-hidden', 'true');
    else msgEl.removeAttribute('aria-hidden');
    writeToastText(msgEl, displayText, displayText === text ? '' : text);
    applyUserTextFontFallback(msgEl, displayText);
    placeToastAbove(t, options.above);
    // If `.show` is already on (back-to-back toasts), briefly remove it and
    // force a reflow so the entrance animation replays — otherwise the new
    // text swaps in mid-display without any visual cue.
    if (t.classList.contains('show')) {
      t.classList.remove('show');
      // Access offsetWidth to flush pending style changes before re-adding.
      void t.offsetWidth;
    }
    if (!options.clearOf || !wouldCover(t, options.clearOf)) t.classList.add('show');
    echoToast(t, displayText);

    const durationMs = toastDurationMs(displayText, options.durationMs);
    setManagedTimer('toast-hide', hideToast, durationMs);
    return durationMs + TOAST_FADE_OUT_MS;
  } catch {
    console.info('[Toast fallback]', msg);
    return 0;
  }
}

// ─── Init ────────────────────────────────────────────────────────

function operatorUplinkLoaderId(progress: StandardOperatorFileUplinkProgress): string {
  return `${OPERATOR_UPLINK_LOADER_PREFIX}${encodeURIComponent(progress.requestId)}:${encodeURIComponent(progress.sessionId)}`;
}

function rememberOperatorUplinkTerminal(loaderId: string): boolean {
  if (_operatorUplinkTerminalIds.has(loaderId)) return false;

  _operatorUplinkTerminalIds.add(loaderId);
  _operatorUplinkTerminalOrder.push(loaderId);
  while (_operatorUplinkTerminalOrder.length > MAX_REMEMBERED_UPLINK_TERMINALS) {
    const staleId = _operatorUplinkTerminalOrder.shift();
    if (staleId) _operatorUplinkTerminalIds.delete(staleId);
  }
  return true;
}

function closeOperatorUplinkLoader(loaderId: string): void {
  showLoader(false, undefined, loaderId);
  _operatorUplinkLoaderIds.delete(loaderId);
}

function operatorUplinkPercent(loaded: number, total: number): number {
  if (!Number.isFinite(loaded) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(99, Math.max(0, Math.round((loaded / total) * 100)));
}

function operatorUplinkLoaderText(progress: StandardOperatorFileUplinkProgress): string {
  const count = progress.fileCount;
  const index = progress.fileIndex;
  if (
    !Number.isSafeInteger(count) ||
    !Number.isSafeInteger(index) ||
    count === undefined ||
    index === undefined ||
    count <= 0 ||
    index < 0 ||
    index >= count
  ) {
    return t('transfer.file_sending');
  }
  const fileName = truncateValue(progress.fileName, OPERATOR_UPLINK_FILE_NAME_CHARS);
  return `${t('transfer.file_sending')} ${index + 1}/${count} · ${fileName}`;
}

/**
 * A request that timed out while the host also stopped answering pings failed
 * because the host is asleep, not because of the network or its version.
 */
const HOST_SILENT_FAILURE_MS = 2_000;

function hostSilentMessage(): string {
  return t(
    isBrowserReportedOffline() ? 'toast.offline_blocked' : 'toast.host_unresponsive_blocked',
  );
}

function operatorUplinkErrorMessage(code: string | undefined): string {
  if (code === 'operator-revoked') return t('toast.media_management_required');
  if (code === 'file-too-large') return t('share.remote.too_large');
  if (code === 'invalid-file') return t('toast.no_supported_audio_files');
  if (code === 'host-busy') return t('transfer.host_busy');
  if (code === 'queue-full') return t('playlist.queue_full');
  if (isHostSilentFor(HOST_SILENT_FAILURE_MS)) return hostSilentMessage();
  return t('error.network_generic');
}

function standardQueueMutationErrorMessage(reason: string, code: string | null): string {
  if (
    (reason === 'accept-timeout' || reason === 'settle-timeout') &&
    isHostSilentFor(HOST_SILENT_FAILURE_MS)
  ) {
    return hostSilentMessage();
  }
  if (reason === 'accept-timeout') return t('playlist.host_update_required');
  if (code === 'queue-full') return t('playlist.queue_full');
  if (code === 'invalid-source') return t('youtube.invalid_link');
  if (code === 'playlist-refused') return t('youtube.link_refused');
  if (code === 'playlist-too-long') return t('youtube.playlist_too_long');
  if (code === 'resolution-failed') return t('youtube.fetch_failed');
  if (code === 'unauthorized') return t('toast.media_management_required');
  if (code === 'demo-active') return t('toast.host_demo_blocked');
  if (reason === 'settle-timeout' || code === 'conflict' || code === 'invalid-target') {
    return t('playlist.mutation_retry');
  }
  return t('error.network_generic');
}

function handleOperatorFileUplinkProgress(progress: StandardOperatorFileUplinkProgress): void {
  // The host already has queue-level feedback when it accepts the completed
  // File. Showing every receive tick would make one upload appear twice.
  if (progress.direction !== 'send') return;

  const loaderId = operatorUplinkLoaderId(progress);
  if (progress.phase === 'waiting') {
    if (_operatorUplinkTerminalIds.has(loaderId)) return;
    _operatorUplinkLoaderIds.add(loaderId);
    showLoader(true, () => operatorUplinkLoaderText(progress), loaderId);
    updateLoader(0, loaderId);
    return;
  }

  if (progress.phase === 'uploading' || progress.phase === 'assembling') {
    if (_operatorUplinkTerminalIds.has(loaderId)) return;
    _operatorUplinkLoaderIds.add(loaderId);
    showLoader(true, () => operatorUplinkLoaderText(progress), loaderId);
    updateLoader(operatorUplinkPercent(progress.loaded, progress.total), loaderId);
    return;
  }

  if (!rememberOperatorUplinkTerminal(loaderId)) return;

  if (progress.phase === 'complete') {
    // Publish completion before releasing ownership. The progress EMA keeps
    // following 100 through the existing reverse transition, then resets.
    updateLoader(100, loaderId);
    closeOperatorUplinkLoader(loaderId);
    return;
  }

  closeOperatorUplinkLoader(loaderId);
  // Explicit cancellation is user intent, not an error. Authority loss and
  // transport failures remain actionable and get one terminal toast.
  if (
    progress.code === 'cancelled' ||
    (progress.code === 'operator-revoked' && !hasRoomCapability('asset.upload'))
  ) {
    return;
  }
  showToast(operatorUplinkErrorMessage(progress.code));
}

export function initToast(): void {
  removeHeaderLoadingIndicators();
  observeHeaderActions();
  if (!_headerProgressVisibilityBound) {
    document.addEventListener('visibilitychange', handleHeaderProgressVisibility);
    _headerProgressVisibilityBound = true;
  }
  _toastBusScope.dispose();
  for (const loaderId of _operatorUplinkLoaderIds) showLoader(false, undefined, loaderId);
  _operatorUplinkLoaderIds.clear();
  _toastBusScope.on('i18n:changed', () => {
    const foreground = foregroundLoader();
    if (foreground) renderLoader(foreground[1]);
  });
  _toastBusScope.on(
    'standard-room:operator-file-uplink-progress',
    handleOperatorFileUplinkProgress,
  );
  _toastBusScope.on('standard-room:queue-mutation-failed', (reason, code) => {
    showToast(standardQueueMutationErrorMessage(reason, code));
  });
  log.info('[Toast] Initialized');
}
