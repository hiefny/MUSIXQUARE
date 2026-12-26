import { DESKTOP_LAYOUT_QUERY } from '../core/layout-breakpoints.ts';
import {
  IS_ANDROID,
  getBodyRenderedScale,
  viewportLengthToBodyCssPixels,
} from '../core/platform.ts';
import {
  PLAYLIST_MOVE_TOLERANCE_PX,
  PLAYLIST_ROW_EASING,
  edgeAutoScrollVelocity,
  prefersReducedMotion,
} from './playlist-motion.ts';
import { revealWithin } from './scroll-viewport.ts';

const ENTRY_SELECTOR = '.playlist-entry[data-queue-item-id]';
const ROW_SELECTOR = '.track-item';
const HANDLE_SELECTOR = '.playlist-reorder-handle';
const MOVE_SELECTOR = '.playlist-reorder-move';
const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, [contenteditable="true"], .sub-track-item';
const LONG_PRESS_PLAY_SURFACE_SELECTOR = '.track-name[data-action="play"]';
const PLAYBACK_STATE_ICON_SELECTOR = '.track-playback-state-icon';
const CURRENT_LEADING_SELECTOR = '.playlist-current-leading';
const CURRENT_LEADING_STATE_CLASSES = [
  'playlist-current-leading',
  'is-current-loading',
  'is-current-playing',
  'is-current-paused',
] as const;

const PLAYLIST_LONG_PRESS_MS = 700;
const PLAYLIST_REORDER_HINT_MS = 2000;

const MOMENTUM_SETTLE_MS = 140;
/** The click a drop or a held press releases (playlist-selection-gestures.ts has its own). */
const CLICK_SUPPRESSION_MS = 500;
const REORDER_REFLOW_MS = 220;
const REORDER_DROP_MS = 180;
const REORDER_HANDOFF_DELAY_MS = REORDER_DROP_MS;
const REORDER_HANDOFF_MS = 90;
const REORDER_HANDLE_RETURN_MS = 140;
const REORDER_MOTION_SAFETY_MS = 32;

type DragInput = 'handle' | 'long-press';
/** What an announcement tells: the row was picked up, moved, put down or put back. */
export type PlaylistReorderStep = 'lifted' | 'moved' | 'dropped' | 'cancelled';

interface DragState {
  sourceId: string;
  sourceEntry: HTMLElement;
  originalBeforeId: string | null;
  beforeId: string | null;
  input: DragInput;
  pointerId: number | null;
  touchId: number | null;
  startClientY: number;
  lastClientX: number;
  lastClientY: number;
  topEdgeArmed: boolean;
  bottomEdgeArmed: boolean;
  grabOffsetY: number;
  ghost: HTMLElement;
  ghostOriginTop: number;
}

interface KeyboardState {
  sourceId: string;
  sourceEntry: HTMLElement;
  originalBeforeId: string | null;
  beforeId: string | null;
  /** Moves the row up and down for a screen reader, which may have no arrow keys. */
  moveButtons: HTMLButtonElement[];
}

interface TouchProbeState {
  touchId: number;
  sourceId: string;
  sourceEntry: HTMLElement;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startScrollTop: number;
  disqualified: boolean;
  suppressClickOnEnd: boolean;
  scrollConfirmed: boolean;
  longPressTimer: number | null;
}

interface PointerHoldState {
  pointerId: number;
  sourceId: string;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startScrollTop: number;
  timer: number;
}

interface ScopedClickSuppression {
  sourceId: string;
  until: number;
}

interface SettlingState {
  ghost: HTMLElement | null;
  sourceEntry: HTMLElement | null;
  frame: number | null;
  timer: number | null;
  didRequestCommit: boolean;
}

interface EntryRect {
  left: number;
  top: number;
}

interface PlaylistReorderOptions {
  list: HTMLElement;
  canReorder: () => boolean;
  /** False keeps the handle (drag and keyboard) out of reordering; a long press still moves. */
  canUseHandle?: () => boolean;
  /** Returns true when it took the held row for itself instead of moving it. */
  onLongPress?: (queueItemId: string) => boolean;
  /** True when onLongPress can take a hold, even on a list too short to reorder. */
  canTakeLongPress?: () => boolean;
  onCommit: (queueItemId: string, beforeQueueItemId: string | null) => void;
  getAnnouncement: (
    step: PlaylistReorderStep,
    queueItemId: string,
    position: number,
    total: number,
  ) => string;
  getHandleLabel?: (queueItemId: string, position: number) => string;
  getMoveLabel?: (direction: 'up' | 'down') => string;
  onInteractionEnd?: (didRequestCommit: boolean) => void;
  isPlaylistVisible?: () => boolean;
}

export interface PlaylistReorderController {
  readonly isActive: boolean;
  readonly isSettling: boolean;
  cancel: () => void;
  destroy: () => void;
  /** The owner is about to replace the rows; it never does while a drag or settle runs. */
  beforeRender: () => void;
  afterRender: () => void;
  notifyItemsAdded: () => void;
  notifyPlaylistEntered: () => void;
  notifyPlaylistHidden: () => void;
}

function asElement(target: EventTarget | null): Element | null {
  return target instanceof Element ? target : null;
}

function getEntryId(entry: Element | null): string | null {
  if (!(entry instanceof HTMLElement)) return null;
  const id = entry.dataset.queueItemId;
  return id && id.length > 0 ? id : null;
}

function getTouchById(list: TouchList, touchId: number): Touch | null {
  for (let i = 0; i < list.length; i++) {
    const touch = list.item(i);
    if (touch?.identifier === touchId) return touch;
  }
  return null;
}

/**
 * A press a screen reader makes for its user: Android's has a mouse pointer
 * without pressure, the others have no size. It never moves, so the handle
 * takes the click that follows it instead of starting a drag. Older Safari
 * gives a real mouse no pressure either, but counts its press in `detail`.
 */
function isScreenReaderPress(event: PointerEvent): boolean {
  if (
    event.pointerType === 'mouse' &&
    event.pressure === 0 &&
    event.width === 1 &&
    event.detail === 0
  ) {
    return true;
  }
  return !IS_ANDROID && event.width === 0 && event.height === 0;
}

function defaultIsPlaylistVisible(list: HTMLElement): boolean {
  const panel = list.closest<HTMLElement>('.tab-content');
  if (!panel) return true;
  try {
    if (window.matchMedia(DESKTOP_LAYOUT_QUERY).matches) return true;
  } catch {
    /* matchMedia can be unavailable in jsdom and old browsers. */
  }
  return panel.classList.contains('active');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createPlaylistReorderController(
  options: PlaylistReorderOptions,
): PlaylistReorderController {
  const { list } = options;
  const scrollContainer = list.closest<HTMLElement>('.tab-body') ?? list;
  const abort = new AbortController();
  const { signal } = abort;

  let drag: DragState | null = null;
  let keyboard: KeyboardState | null = null;
  let settling: SettlingState | null = null;
  let touchProbe: TouchProbeState | null = null;
  let pointerHold: PointerHoldState | null = null;
  let touchHintEntry: HTMLElement | null = null;
  let hintTimer: number | null = null;
  let hintPendingUntilVisible = false;
  let touchHintFrame: number | null = null;
  let touchHintClientX = 0;
  let touchHintClientY = 0;
  let autoScrollFrame: number | null = null;
  let lastScrollAt = Number.NEGATIVE_INFINITY;
  let suppressClicksUntil = 0;
  /** A mouse, pen or finger pressed a handle that did not lift; its click does nothing. */
  let handlePressRefused = false;
  let scopedClickSuppression: ScopedClickSuppression | null = null;
  let heldSelection: { pointerId?: number; touchId?: number; sourceId: string } | null = null;
  let touchSequenceBlocked = false;
  let pendingFocusId: string | null = null;
  let pendingFocusOrigin: Element | null = null;
  let destroyed = false;
  const reflowAnimations = new Map<HTMLElement, Animation>();
  const reflowFrames = new Map<HTMLElement, number>();
  const reflowTimers = new Map<HTMLElement, number>();

  const liveRegion = document.createElement('div');
  liveRegion.className = 'playlist-reorder-live';
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');
  liveRegion.setAttribute('aria-atomic', 'true');
  list.insertAdjacentElement('afterend', liveRegion);

  const isVisible = (): boolean => options.isPlaylistVisible?.() ?? defaultIsPlaylistVisible(list);

  function entries(): HTMLElement[] {
    return Array.from(list.querySelectorAll<HTMLElement>(ENTRY_SELECTOR));
  }

  function entryForId(queueItemId: string): HTMLElement | null {
    return entries().find((entry) => getEntryId(entry) === queueItemId) ?? null;
  }

  function currentBeforeId(sourceEntry: HTMLElement): string | null {
    const all = entries();
    const sourceIndex = all.indexOf(sourceEntry);
    return sourceIndex >= 0 ? getEntryId(all[sourceIndex + 1] ?? null) : null;
  }

  function syncPreviewPositions(): void {
    const all = entries();
    all.forEach((entry, index) => {
      const position = index + 1;
      entry.dataset.playlistIndex = String(index);
      // Writing the same number again would lay out every row of a long list.
      const number = entry.querySelector<HTMLElement>('.track-idx');
      if (number && number.textContent !== String(position)) {
        number.replaceChildren(String(position));
      }
      const handle = entry.querySelector<HTMLElement>(HANDLE_SELECTOR);
      const queueItemId = getEntryId(entry);
      if (!handle || !queueItemId) return;
      const label = options.getHandleLabel?.(queueItemId, position);
      if (label) handle.setAttribute('aria-label', label);
    });
  }

  function captureEntryRects(): Map<HTMLElement, EntryRect> {
    const rects = new Map<HTMLElement, EntryRect>();
    for (const entry of entries()) {
      const rect = entry.getBoundingClientRect();
      rects.set(entry, { left: rect.left, top: rect.top });
    }
    return rects;
  }

  function clearEntryMotion(entry: HTMLElement): void {
    const animation = reflowAnimations.get(entry);
    if (animation) {
      reflowAnimations.delete(entry);
      animation.cancel();
    }
    const frame = reflowFrames.get(entry);
    if (frame !== undefined) {
      reflowFrames.delete(entry);
      window.cancelAnimationFrame(frame);
    }
    const timer = reflowTimers.get(entry);
    if (timer !== undefined) {
      reflowTimers.delete(entry);
      window.clearTimeout(timer);
    }
    entry.style.removeProperty('transition');
    entry.style.removeProperty('transform');
    entry.style.removeProperty('will-change');
  }

  function clearAllEntryMotion(): void {
    const animatedEntries = new Set<HTMLElement>([
      ...entries(),
      ...reflowAnimations.keys(),
      ...reflowFrames.keys(),
      ...reflowTimers.keys(),
    ]);
    for (const entry of animatedEntries) clearEntryMotion(entry);
  }

  function animateEntriesFromCleanLayout(
    firstRects: Map<HTMLElement, EntryRect>,
    duration = REORDER_REFLOW_MS,
    excludedEntry: HTMLElement | null = null,
  ): void {
    if (duration <= 0 || prefersReducedMotion()) return;

    for (const entry of entries()) {
      if (entry === excludedEntry) continue;
      const first = firstRects.get(entry);
      if (!first) continue;
      const last = entry.getBoundingClientRect();
      // DOMRects are post-transform viewport pixels. CSS transforms on rows
      // are body-local lengths and will be scaled by the desktop body again.
      const deltaX = viewportLengthToBodyCssPixels(first.left - last.left);
      const deltaY = viewportLengthToBodyCssPixels(first.top - last.top);
      if (Math.abs(deltaX) < 0.5 && Math.abs(deltaY) < 0.5) continue;

      const from = `translate3d(${deltaX}px, ${deltaY}px, 0)`;
      const animate = entry.animate;
      if (typeof animate === 'function') {
        const animation = animate.call(entry, [{ transform: from }, { transform: 'none' }], {
          duration,
          easing: PLAYLIST_ROW_EASING,
        });
        reflowAnimations.set(entry, animation);
        const clearAnimation = (): void => {
          if (reflowAnimations.get(entry) === animation) reflowAnimations.delete(entry);
        };
        animation.onfinish = clearAnimation;
        animation.oncancel = clearAnimation;
        continue;
      }

      entry.style.transition = 'none';
      entry.style.transform = from;
      entry.style.willChange = 'transform';
      void entry.offsetWidth;
      const frame = window.requestAnimationFrame(() => {
        if (reflowFrames.get(entry) !== frame) return;
        reflowFrames.delete(entry);
        entry.style.transition = `transform ${duration}ms ${PLAYLIST_ROW_EASING}`;
        entry.style.transform = 'translate3d(0, 0, 0)';
        const timer = window.setTimeout(() => {
          if (reflowTimers.get(entry) !== timer) return;
          reflowTimers.delete(entry);
          entry.style.removeProperty('transition');
          entry.style.removeProperty('transform');
          entry.style.removeProperty('will-change');
        }, duration + 32);
        reflowTimers.set(entry, timer);
      });
      reflowFrames.set(entry, frame);
    }
  }

  /**
   * Scroll the lifted row into view at its new place, before any row starts to
   * glide there: a rect read later is still the old place. The other rows move
   * with the scroll; the lifted one glides from where the person last saw it.
   */
  function revealSource(sourceEntry: HTMLElement, firstRects: Map<HTMLElement, EntryRect>): void {
    const before = sourceEntry.getBoundingClientRect().top;
    const row = sourceEntry.querySelector<HTMLElement>(ROW_SELECTOR) ?? sourceEntry;
    revealWithin(row, scrollContainer);
    const scrolled = sourceEntry.getBoundingClientRect().top - before;
    if (scrolled === 0) return;
    for (const [entry, first] of firstRects) {
      if (entry !== sourceEntry) first.top += scrolled;
    }
  }

  function moveSourcePreview(
    sourceEntry: HTMLElement,
    beforeId: string | null,
    reveal = false,
  ): void {
    if (currentBeforeId(sourceEntry) === beforeId) {
      // Nothing moves, but the list may have been scrolled away from the row.
      if (reveal) revealSource(sourceEntry, new Map());
      return;
    }
    const firstRects = captureEntryRects();
    clearAllEntryMotion();
    const savedScrollTop = scrollContainer.scrollTop;
    const beforeEntry = beforeId ? entryForId(beforeId) : null;
    if (beforeEntry && beforeEntry !== sourceEntry) {
      list.insertBefore(sourceEntry, beforeEntry);
    } else if (!beforeId) {
      // After the last track, not the list's end: upload rows follow the tracks.
      const all = entries();
      all[all.length - 1]?.after(sourceEntry);
    }
    if (scrollContainer.scrollTop !== savedScrollTop) scrollContainer.scrollTop = savedScrollTop;
    syncPreviewPositions();
    if (reveal) revealSource(sourceEntry, firstRects);
    animateEntriesFromCleanLayout(firstRects);
  }

  function settleEntriesToLayout(sourceEntry: HTMLElement, excludeSource = false): DOMRect {
    const firstRects = captureEntryRects();
    clearAllEntryMotion();
    const row = sourceEntry.querySelector<HTMLElement>(ROW_SELECTOR) ?? sourceEntry;
    const targetRect = row.getBoundingClientRect();
    animateEntriesFromCleanLayout(
      firstRects,
      REORDER_REFLOW_MS,
      excludeSource ? sourceEntry : null,
    );
    return targetRect;
  }

  function reorderable(): boolean {
    return !destroyed && !settling && options.canReorder() && entries().length > 1;
  }

  // A hold arms when it can move the row or when the owner can take it.
  function holdable(): boolean {
    return reorderable() || (!destroyed && !!options.canTakeLongPress?.());
  }

  function handleUsable(): boolean {
    return options.canUseHandle?.() ?? true;
  }

  // A hold that the owner takes (edit mode's select) ends here instead of
  // starting a drag; the click its release would send is swallowed.
  function longPressTaken(hold: NonNullable<typeof heldSelection>): boolean {
    if (!options.onLongPress?.(hold.sourceId)) return false;
    // Taking the hold may cancel this controller, so its release is tracked
    // on its own.
    heldSelection = hold;
    buzz();
    return true;
  }

  function releaseHeldSelection(): void {
    if (!heldSelection) return;
    scopedClickSuppression = {
      sourceId: heldSelection.sourceId,
      until: performance.now() + CLICK_SUPPRESSION_MS,
    };
    heldSelection = null;
  }

  function buzz(): void {
    try {
      navigator.vibrate?.(10);
    } catch {
      /* Haptics are optional. */
    }
  }

  function clearLongPressTimer(): void {
    if (touchProbe?.longPressTimer !== null && touchProbe?.longPressTimer !== undefined) {
      window.clearTimeout(touchProbe.longPressTimer);
      touchProbe.longPressTimer = null;
    }
  }

  function clearPointerHold(): void {
    if (!pointerHold) return;
    window.clearTimeout(pointerHold.timer);
    pointerHold = null;
  }

  function clearTouchHint(): void {
    if (touchHintFrame !== null) {
      window.cancelAnimationFrame(touchHintFrame);
      touchHintFrame = null;
    }
    touchHintEntry?.classList.remove('is-touch-scroll-hint');
    touchHintEntry = null;
  }

  function clearGlobalHint(): void {
    if (hintTimer !== null) {
      window.clearTimeout(hintTimer);
      hintTimer = null;
    }
    list.classList.remove('show-reorder-hints');
  }

  function showGlobalHint(): void {
    if (!reorderable()) return;
    if (!isVisible()) {
      hintPendingUntilVisible = true;
      return;
    }
    hintPendingUntilVisible = false;
    clearGlobalHint();
    list.classList.add('show-reorder-hints');
    hintTimer = window.setTimeout(() => {
      hintTimer = null;
      list.classList.remove('show-reorder-hints');
    }, PLAYLIST_REORDER_HINT_MS);
  }

  function announce(step: PlaylistReorderStep, queueItemId: string, beforeId: string | null): void {
    const remaining = entries().filter((entry) => getEntryId(entry) !== queueItemId);
    const beforeIndex = beforeId
      ? remaining.findIndex((entry) => getEntryId(entry) === beforeId)
      : remaining.length;
    const position = clamp(
      beforeIndex < 0 ? remaining.length + 1 : beforeIndex + 1,
      1,
      remaining.length + 1,
    );
    liveRegion.textContent = '';
    window.requestAnimationFrame(() => {
      if (!destroyed) {
        liveRegion.textContent = options.getAnnouncement(
          step,
          queueItemId,
          position,
          remaining.length + 1,
        );
      }
    });
  }

  function originalBeforeId(sourceEntry: HTMLElement): string | null {
    const all = entries();
    const index = all.indexOf(sourceEntry);
    return index >= 0 ? getEntryId(all[index + 1] ?? null) : null;
  }

  function markSource(sourceEntry: HTMLElement): void {
    sourceEntry.classList.add('is-reorder-source');
  }

  function beforeIdAtY(sourceId: string, clientY: number): string | null {
    const candidates = entries().filter((entry) => getEntryId(entry) !== sourceId);
    const listRect = list.getBoundingClientRect();
    for (const entry of candidates) {
      const row = entry.querySelector<HTMLElement>(ROW_SELECTOR) ?? entry;
      const rect = row.getBoundingClientRect();
      // FLIP temporarily transforms rows from their old visual position into
      // the new slot. Hit testing against that moving box would immediately
      // reverse a just-crossed target. offsetTop/offsetHeight stay anchored to
      // the destination layout, so the swap threshold remains stable while
      // the visible rows glide into place. jsdom has no layout metrics, hence
      // the rect fallback used by the interaction tests.
      const hasLayoutMetrics = entry.offsetHeight > 0 && row.offsetHeight > 0;
      const ownScrollOffset = scrollContainer === list ? list.scrollTop : 0;
      const renderedScale = getBodyRenderedScale();
      const top = hasLayoutMetrics
        ? listRect.top + (entry.offsetTop - ownScrollOffset) * renderedScale
        : rect.top;
      const height = hasLayoutMetrics ? row.offsetHeight * renderedScale : rect.height;
      if (clientY < top + height / 2) return getEntryId(entry);
    }
    return null;
  }

  function updateDragTarget(): void {
    if (!drag) return;
    const beforeId = beforeIdAtY(drag.sourceId, drag.lastClientY);
    if (beforeId === drag.beforeId) return;
    drag.beforeId = beforeId;
    moveSourcePreview(drag.sourceEntry, beforeId);
  }

  function updateGhostPosition(): void {
    if (!drag) return;
    const targetTop = drag.lastClientY - drag.grabOffsetY;
    const translateY = viewportLengthToBodyCssPixels(targetTop - drag.ghostOriginTop);
    drag.ghost.style.transform = `translate3d(0, ${translateY}px, 0) scale(1.015)`;
  }

  function autoScrollStep(): void {
    autoScrollFrame = null;
    if (!drag) return;
    // The loop keeps itself alive only while the pointer stays in an armed
    // zone. It ends on the first frame outside one; pointer input restarts it.
    const velocity = edgeAutoScrollVelocity(scrollContainer, drag);
    if (velocity === 0) return;
    const maxScroll = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
    const next = clamp(scrollContainer.scrollTop + velocity, 0, maxScroll);
    if (next !== scrollContainer.scrollTop) {
      scrollContainer.scrollTop = next;
      updateDragTarget();
    }
    autoScrollFrame = window.requestAnimationFrame(autoScrollStep);
  }

  function syncAutoScroll(): void {
    if (!drag || edgeAutoScrollVelocity(scrollContainer, drag) === 0) {
      stopAutoScroll();
      return;
    }
    if (autoScrollFrame === null) autoScrollFrame = window.requestAnimationFrame(autoScrollStep);
  }

  function stopAutoScroll(): void {
    if (autoScrollFrame !== null) {
      window.cancelAnimationFrame(autoScrollFrame);
      autoScrollFrame = null;
    }
  }

  function makeGhost(row: HTMLElement): { ghost: HTMLElement; originTop: number } {
    const rect = row.getBoundingClientRect();
    const bodyRect = document.body.getBoundingClientRect();
    const renderedScale = getBodyRenderedScale();
    const ghost = row.cloneNode(true) as HTMLElement;
    ghost.classList.remove('active');
    ghost.classList.add('playlist-reorder-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.querySelectorAll<HTMLElement>('[id]').forEach((el) => el.removeAttribute('id'));
    ghost.querySelectorAll<HTMLElement>('button, [tabindex]').forEach((el) => {
      el.setAttribute('tabindex', '-1');
    });
    // A lifted row shows its grip and its plain source icon, so the clone
    // carries no play/pause/loading state at all.
    ghost.querySelectorAll(PLAYBACK_STATE_ICON_SELECTOR).forEach((el) => el.remove());
    ghost.querySelectorAll(CURRENT_LEADING_SELECTOR).forEach((el) => {
      el.classList.remove(...CURRENT_LEADING_STATE_CLASSES);
    });
    // A transformed body is the containing block for this fixed descendant.
    // Convert the viewport box back into that body's local CSS coordinate
    // space; otherwise 1.2x/1.5x density scales the position and width twice.
    ghost.style.left = `${(rect.left - bodyRect.left) / renderedScale}px`;
    ghost.style.top = `${(rect.top - bodyRect.top) / renderedScale}px`;
    ghost.style.width = `${rect.width / renderedScale}px`;
    document.body.appendChild(ghost);
    return { ghost, originTop: rect.top };
  }

  function startDrag(
    sourceEntry: HTMLElement,
    clientX: number,
    clientY: number,
    input: DragInput,
    pointerId: number | null,
    touchId: number | null,
  ): void {
    if (!reorderable() || drag || keyboard) return;
    const sourceId = getEntryId(sourceEntry);
    const row = sourceEntry.querySelector<HTMLElement>(ROW_SELECTOR);
    if (!sourceId || !row) return;

    clearLongPressTimer();
    clearPointerHold();
    clearTouchHint();
    clearGlobalHint();
    const rowRect = row.getBoundingClientRect();
    const { ghost, originTop: ghostOriginTop } = makeGhost(row);
    drag = {
      sourceId,
      sourceEntry,
      originalBeforeId: originalBeforeId(sourceEntry),
      beforeId: originalBeforeId(sourceEntry),
      input,
      pointerId,
      touchId,
      startClientY: clientY,
      lastClientX: clientX,
      lastClientY: clientY,
      topEdgeArmed: false,
      bottomEdgeArmed: false,
      grabOffsetY: clamp(clientY - rowRect.top, 0, rowRect.height),
      ghost,
      ghostOriginTop,
    };
    list.classList.add('is-reordering');
    scrollContainer.classList.add('is-playlist-reordering');
    document.body.classList.add('playlist-reorder-active');
    markSource(sourceEntry);
    updateGhostPosition();
    syncAutoScroll();

    if (input === 'long-press') buzz();
  }

  function clearSourceState(sourceEntry: HTMLElement | null): void {
    sourceEntry?.classList.remove(
      'is-reorder-source',
      'is-reorder-settling-source',
      'is-reorder-handoff',
    );
  }

  function finishSettling(notify = true): void {
    if (!settling) return;
    const state = settling;
    settling = null;
    if (state.frame !== null) window.cancelAnimationFrame(state.frame);
    if (state.timer !== null) window.clearTimeout(state.timer);
    state.ghost?.remove();
    clearSourceState(state.sourceEntry);
    if (notify && !destroyed) options.onInteractionEnd?.(state.didRequestCommit);
  }

  function beginSettling(
    ghost: HTMLElement | null,
    targetRect: DOMRect | null,
    didRequestCommit: boolean,
    sourceEntry: HTMLElement | null = null,
    releaseRect: DOMRect | null = null,
  ): void {
    finishSettling(false);
    const state: SettlingState = {
      ghost,
      sourceEntry,
      frame: null,
      timer: null,
      didRequestCommit,
    };
    settling = state;

    const reducedMotion = prefersReducedMotion();
    const settleMs =
      Math.max(REORDER_REFLOW_MS, REORDER_DROP_MS, REORDER_HANDOFF_DELAY_MS + REORDER_HANDOFF_MS) +
      REORDER_MOTION_SAFETY_MS;
    const schedule = (delay: number, next: () => void): void => {
      state.timer = window.setTimeout(() => {
        state.timer = null;
        if (settling === state) next();
      }, delay);
    };
    const complete = (): void => finishSettling();
    const beginHandleReturn = (): void => {
      state.ghost?.remove();
      state.ghost = null;
      clearSourceState(state.sourceEntry);
      state.sourceEntry = null;
      // Keep the preview DOM alive while the grip fades back to its number.
      // The authoritative render runs from onInteractionEnd only after this
      // transition, otherwise replaceChildren() would cut it off next frame.
      schedule(REORDER_HANDLE_RETURN_MS + REORDER_MOTION_SAFETY_MS, complete);
    };

    if (reducedMotion) {
      state.ghost?.remove();
      state.ghost = null;
      clearSourceState(state.sourceEntry);
      state.sourceEntry = null;
      // Keep the settle state through the current task so onCommit always runs
      // before onInteractionEnd, even when motion is disabled.
      schedule(0, complete);
      return;
    }

    if (ghost && targetRect && releaseRect) {
      // WebKit can commit a transform reset before a simultaneous top/left
      // transition, briefly exposing the drag origin. Freeze the exact release
      // box, establish it as a rendered baseline, then let one transform own
      // the entire trip to the destination.
      const bodyRect = document.body.getBoundingClientRect();
      const renderedScale = getBodyRenderedScale();
      const targetX = (targetRect.left - releaseRect.left) / renderedScale;
      const targetY = (targetRect.top - releaseRect.top) / renderedScale;
      ghost.style.transition = 'none';
      ghost.style.transformOrigin = '0 0';
      ghost.style.left = `${(releaseRect.left - bodyRect.left) / renderedScale}px`;
      ghost.style.top = `${(releaseRect.top - bodyRect.top) / renderedScale}px`;
      ghost.style.transform = 'translate3d(0px, 0px, 0px) scale(1.015)';
      ghost.classList.remove('playlist-reorder-ghost');
      ghost.classList.add('playlist-reorder-settle');
      void ghost.offsetWidth;
      state.frame = window.requestAnimationFrame(() => {
        if (settling !== state) return;
        ghost.style.removeProperty('transition');
        state.frame = window.requestAnimationFrame(() => {
          if (settling !== state) return;
          state.frame = null;
          ghost.style.opacity = '0';
          ghost.style.transform = `translate3d(${targetX}px, ${targetY}px, 0px) scale(1)`;
          sourceEntry?.classList.add('is-reorder-handoff');
          schedule(settleMs, beginHandleReturn);
        });
      });
      return;
    }

    schedule(settleMs, state.sourceEntry ? beginHandleReturn : complete);
  }

  function cleanupDrag(preserveGhost = false): HTMLElement | null {
    if (!drag) return null;
    const sourceEntry = drag.sourceEntry;
    const ghost = drag.ghost;
    if (!preserveGhost) ghost.remove();
    drag = null;
    if (!preserveGhost) clearSourceState(sourceEntry);
    stopAutoScroll();
    list.classList.remove('is-reordering');
    scrollContainer.classList.remove('is-playlist-reordering');
    document.body.classList.remove('playlist-reorder-active');
    return preserveGhost ? ghost : null;
  }

  function finishDrag(commit: boolean): void {
    if (!drag) return;
    const state = drag;
    const sourceId = state.sourceId;
    const beforeId = state.beforeId;
    const changed = beforeId !== state.originalBeforeId;
    const shouldCommit = commit && changed && options.canReorder();
    stopAutoScroll();
    const releaseRect = state.ghost.getBoundingClientRect();
    if (!shouldCommit && changed) {
      moveSourcePreview(state.sourceEntry, state.originalBeforeId);
      state.beforeId = state.originalBeforeId;
    }
    state.sourceEntry.classList.add('is-reorder-settling-source');
    const targetRect = settleEntriesToLayout(state.sourceEntry, true);
    const ghost = cleanupDrag(true);
    touchProbe = null;
    suppressClicksUntil = performance.now() + CLICK_SUPPRESSION_MS;
    beginSettling(ghost, targetRect, shouldCommit, state.sourceEntry, releaseRect);
    if (shouldCommit) {
      requestHandleFocus(sourceId);
      options.onCommit(sourceId, beforeId);
      announce('dropped', sourceId, beforeId);
    }
  }

  function keyboardRemainingIds(sourceId: string): string[] {
    return entries()
      .map((entry) => getEntryId(entry))
      .filter((id): id is string => !!id && id !== sourceId);
  }

  function keyboardPosition(state: KeyboardState): number {
    const remaining = keyboardRemainingIds(state.sourceId);
    if (state.beforeId === null) return remaining.length;
    const index = remaining.indexOf(state.beforeId);
    return index >= 0 ? index : remaining.length;
  }

  function insertMoveButtons(sourceEntry: HTMLElement): HTMLButtonElement[] {
    const { getMoveLabel } = options;
    if (!getMoveLabel) return [];
    const buttons = (['up', 'down'] as const).map((direction) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'playlist-reorder-move sr-only';
      button.dataset.direction = direction;
      // Out of the Tab order: a keyboard has the arrow keys.
      button.tabIndex = -1;
      button.textContent = getMoveLabel(direction);
      return button;
    });
    sourceEntry.querySelector(HANDLE_SELECTOR)?.after(...buttons);
    return buttons;
  }

  function startKeyboard(sourceEntry: HTMLElement): void {
    if (!reorderable() || !handleUsable() || drag || keyboard) return;
    const sourceId = getEntryId(sourceEntry);
    if (!sourceId) return;
    clearGlobalHint();
    keyboard = {
      sourceId,
      sourceEntry,
      originalBeforeId: originalBeforeId(sourceEntry),
      beforeId: originalBeforeId(sourceEntry),
      moveButtons: insertMoveButtons(sourceEntry),
    };
    list.classList.add('is-keyboard-reordering');
    scrollContainer.classList.add('is-playlist-reordering');
    markSource(sourceEntry);
    announce('lifted', sourceId, keyboard.beforeId);
  }

  function moveKeyboard(delta: number | 'home' | 'end', pressed?: HTMLElement): void {
    if (!keyboard) return;
    const remaining = keyboardRemainingIds(keyboard.sourceId);
    const currentPosition = keyboardPosition(keyboard);
    const nextPosition =
      delta === 'home'
        ? 0
        : delta === 'end'
          ? remaining.length
          : clamp(currentPosition + delta, 0, remaining.length);
    keyboard.beforeId = remaining[nextPosition] ?? null;
    moveSourcePreview(keyboard.sourceEntry, keyboard.beforeId, true);
    // Reparenting a focused node may blur it in WebKit. Keep subsequent
    // arrow/drop keys owned by the same handle after every preview move.
    (pressed ?? keyboard.sourceEntry.querySelector<HTMLElement>(HANDLE_SELECTOR))?.focus({
      preventScroll: true,
    });
    announce('moved', keyboard.sourceId, keyboard.beforeId);
  }

  function cleanupKeyboard(): void {
    if (!keyboard) return;
    const { sourceEntry, moveButtons } = keyboard;
    keyboard = null;
    moveButtons.forEach((button) => button.remove());
    clearSourceState(sourceEntry);
    list.classList.remove('is-keyboard-reordering');
    scrollContainer.classList.remove('is-playlist-reordering');
  }

  function finishKeyboard(commit: boolean): void {
    if (!keyboard) return;
    const state = keyboard;
    const sourceId = state.sourceId;
    const beforeId = state.beforeId;
    const changed = beforeId !== state.originalBeforeId;
    const shouldCommit = commit && changed && options.canReorder();
    const announcedBeforeId = shouldCommit ? beforeId : state.originalBeforeId;
    const focused = document.activeElement;
    const hadFocus =
      focused === state.sourceEntry.querySelector(HANDLE_SELECTOR) ||
      state.moveButtons.some((button) => button === focused);
    if (!shouldCommit && changed) {
      moveSourcePreview(state.sourceEntry, state.originalBeforeId);
      state.beforeId = state.originalBeforeId;
    }
    settleEntriesToLayout(state.sourceEntry);
    // Putting the row back in the page takes focus off its handle, and a cancel
    // renders nothing that would give it back; the move buttons go away.
    if (hadFocus && isVisible()) {
      state.sourceEntry.querySelector<HTMLElement>(HANDLE_SELECTOR)?.focus({ preventScroll: true });
    }
    requestHandleFocus(sourceId);
    cleanupKeyboard();
    suppressClicksUntil = performance.now() + CLICK_SUPPRESSION_MS;
    beginSettling(null, null, shouldCommit);
    if (shouldCommit) options.onCommit(sourceId, beforeId);
    const isDropped = shouldCommit || (commit && !changed);
    announce(isDropped ? 'dropped' : 'cancelled', sourceId, announcedBeforeId);
  }

  function clearPendingFocus(): void {
    pendingFocusId = null;
    pendingFocusOrigin = null;
  }

  function requestHandleFocus(sourceId: string): void {
    pendingFocusId = sourceId;
    pendingFocusOrigin = document.activeElement;
  }

  function focusPendingHandle(): void {
    if (!pendingFocusId || destroyed) return;
    const active = document.activeElement;
    if (!isVisible() || (active !== document.body && active !== pendingFocusOrigin)) {
      clearPendingFocus();
      return;
    }
    const entry = entryForId(pendingFocusId);
    const handle = entry?.querySelector<HTMLElement>(HANDLE_SELECTOR);
    if (!handle) return;
    clearPendingFocus();
    handle.focus({ preventScroll: true });
  }

  // A touch belongs to the row it started on, so a render ends its probe. A
  // mouse or pen hold keeps only its row's ID and goes on (armPointerHold).
  function dropTouchProbe(): void {
    clearLongPressTimer();
    clearTouchHint();
    touchProbe = null;
  }

  function cancel(): void {
    dropTouchProbe();
    clearPointerHold();
    if (drag) finishDrag(false);
    if (keyboard) finishKeyboard(false);
    else if (settling) finishSettling();
  }

  function cancelForFocusDeparture(): void {
    cancel();
    clearPendingFocus();
  }

  function scheduleTouchHint(clientX: number, clientY: number): void {
    touchHintClientX = clientX;
    touchHintClientY = clientY;
    if (touchHintFrame !== null) return;
    touchHintFrame = window.requestAnimationFrame(() => {
      touchHintFrame = null;
      if (!touchProbe?.scrollConfirmed || drag) return;
      const hit = document.elementFromPoint?.(touchHintClientX, touchHintClientY);
      const entry = hit?.closest<HTMLElement>(ENTRY_SELECTOR) ?? null;
      const next = entry && list.contains(entry) ? entry : null;
      if (touchHintEntry === next) return;
      touchHintEntry?.classList.remove('is-touch-scroll-hint');
      touchHintEntry = next;
      touchHintEntry?.classList.add('is-touch-scroll-hint');
    });
  }

  function longPressSourceEntry(target: Element | null): HTMLElement | null {
    const row = target?.closest<HTMLElement>(ROW_SELECTOR);
    const entry = row?.closest<HTMLElement>(ENTRY_SELECTOR);
    if (!row || !entry || !list.contains(entry) || !getEntryId(entry)) return null;
    const interactiveTarget = target?.closest<HTMLElement>(INTERACTIVE_SELECTOR);
    // The title now uses a real button for keyboard/AT semantics, but it is
    // also the largest row-body surface. Keep ordinary taps and clicks as
    // their own actions while a stationary hold selects or moves the row; the
    // click that follows a long press is suppressed.
    if (interactiveTarget && !interactiveTarget.matches(LONG_PRESS_PLAY_SURFACE_SELECTOR)) {
      return null;
    }
    return entry;
  }

  function armPointerHold(event: PointerEvent, target: Element | null): void {
    // Touch contacts arm through the touch probe, which also owns native
    // scroll disqualification and the synthetic-click policy.
    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    if (drag || keyboard || !holdable()) return;
    const sourceId = getEntryId(longPressSourceEntry(target));
    if (!sourceId) return;
    const pointerId = event.pointerId;
    pointerHold = {
      pointerId,
      sourceId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      startScrollTop: scrollContainer.scrollTop,
      timer: window.setTimeout(() => {
        const hold = pointerHold;
        if (hold?.pointerId !== pointerId) return;
        pointerHold = null;
        // Resolve by ID: an authoritative render during the hold replaces rows.
        const sourceEntry = entryForId(hold.sourceId);
        if (!sourceEntry || scrollContainer.scrollTop !== hold.startScrollTop) return;
        if (longPressTaken({ pointerId, sourceId: hold.sourceId }) || !reorderable()) return;
        try {
          // Capture only once the hold becomes a drag. Capturing at press
          // time would retarget the click of an ordinary short press.
          list.setPointerCapture(pointerId);
        } catch {
          /* Pointer capture is a reliability boost, not a hard dependency. */
        }
        startDrag(sourceEntry, hold.lastX, hold.lastY, 'long-press', pointerId, null);
      }, PLAYLIST_LONG_PRESS_MS),
    };
  }

  function onPointerDown(event: PointerEvent): void {
    clearPointerHold();
    handlePressRefused = false;
    if (event.button !== 0 || !event.isPrimary) return;
    const target = asElement(event.target);
    const handle = target?.closest<HTMLElement>(HANDLE_SELECTOR);
    if (!handle || !list.contains(handle)) {
      armPointerHold(event, target);
      return;
    }
    if (isScreenReaderPress(event)) return;
    handlePressRefused = true;
    const entry = handle.closest<HTMLElement>(ENTRY_SELECTOR);
    if (!entry || !reorderable() || !handleUsable()) return;
    event.preventDefault();
    event.stopPropagation();
    handle.focus({ preventScroll: true });
    try {
      // The source entry is physically reinserted while FLIP opens its new
      // slot. Capturing on that moving handle makes Chromium release capture
      // during the reparent, turning a valid drop into pointercancel. The list
      // is stationary for the whole gesture and therefore owns capture.
      list.setPointerCapture(event.pointerId);
    } catch {
      /* Pointer capture is a reliability boost, not a hard dependency. */
    }
    startDrag(entry, event.clientX, event.clientY, 'handle', event.pointerId, null);
    handlePressRefused = !drag;
  }

  function onPointerMove(event: PointerEvent): void {
    if (!drag || drag.pointerId === null || event.pointerId !== drag.pointerId) return;
    if (event.cancelable) event.preventDefault();
    drag.lastClientX = event.clientX;
    drag.lastClientY = event.clientY;
    updateGhostPosition();
    updateDragTarget();
    syncAutoScroll();
  }

  function onPointerUp(event: PointerEvent): void {
    if (!drag || drag.pointerId === null || event.pointerId !== drag.pointerId) return;
    event.preventDefault();
    finishDrag(true);
  }

  function onPointerCancel(event: PointerEvent): void {
    if (!drag || drag.pointerId === null || event.pointerId !== drag.pointerId) return;
    finishDrag(false);
  }

  function onTouchStart(event: TouchEvent): void {
    if (touchSequenceBlocked || !holdable() || drag || keyboard || event.touches.length !== 1) {
      return;
    }
    const entry = longPressSourceEntry(asElement(event.target));
    if (!entry) return;

    const touch = event.touches.item(0);
    const sourceId = getEntryId(entry);
    if (!touch || !sourceId) return;
    clearTouchHint();
    const momentumActive = performance.now() - lastScrollAt < MOMENTUM_SETTLE_MS;
    touchProbe = {
      touchId: touch.identifier,
      sourceId,
      sourceEntry: entry,
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      lastY: touch.clientY,
      startScrollTop: scrollContainer.scrollTop,
      disqualified: momentumActive,
      suppressClickOnEnd: momentumActive,
      scrollConfirmed: false,
      longPressTimer: null,
    };
    if (!momentumActive) {
      touchProbe.longPressTimer = window.setTimeout(() => {
        const probe = touchProbe;
        if (!probe) return;
        probe.longPressTimer = null;
        const scrollChanged = scrollContainer.scrollTop !== probe.startScrollTop;
        const momentumActiveNow = performance.now() - lastScrollAt < MOMENTUM_SETTLE_MS;
        if (scrollChanged || momentumActiveNow) {
          probe.disqualified = true;
          probe.suppressClickOnEnd = true;
        }
        if (probe.disqualified) return;
        if (longPressTaken({ touchId: probe.touchId, sourceId: probe.sourceId })) {
          probe.disqualified = true;
          return;
        }
        startDrag(probe.sourceEntry, probe.lastX, probe.lastY, 'long-press', null, probe.touchId);
      }, PLAYLIST_LONG_PRESS_MS);
    }
  }

  function onTouchMove(event: TouchEvent): void {
    if (drag && drag.touchId === null) {
      // A pen lifts a row through its pointer, but tablets send its touch
      // events as well. Left alone, they scroll the list and cancel the drag.
      if (event.cancelable) event.preventDefault();
      return;
    }
    if (drag?.touchId !== null && drag?.touchId !== undefined) {
      const touch = getTouchById(event.touches, drag.touchId);
      if (!touch) return;
      if (event.cancelable) event.preventDefault();
      drag.lastClientX = touch.clientX;
      drag.lastClientY = touch.clientY;
      updateGhostPosition();
      updateDragTarget();
      syncAutoScroll();
      return;
    }
    if (!touchProbe) return;
    const touch = getTouchById(event.touches, touchProbe.touchId);
    if (!touch) return;
    touchProbe.lastX = touch.clientX;
    touchProbe.lastY = touch.clientY;
    const distance = Math.hypot(
      touch.clientX - touchProbe.startX,
      touch.clientY - touchProbe.startY,
    );
    if (distance >= PLAYLIST_MOVE_TOLERANCE_PX) {
      touchProbe.suppressClickOnEnd = true;
    }
    if (scrollContainer.scrollTop !== touchProbe.startScrollTop) {
      touchProbe.suppressClickOnEnd = true;
    }
    if (
      distance >= PLAYLIST_MOVE_TOLERANCE_PX ||
      scrollContainer.scrollTop !== touchProbe.startScrollTop
    ) {
      touchProbe.disqualified = true;
      clearLongPressTimer();
    }
    if (touchProbe.scrollConfirmed) scheduleTouchHint(touch.clientX, touch.clientY);
  }

  function finishTouch(commit: boolean, event: TouchEvent): void {
    if (drag?.touchId !== null && drag?.touchId !== undefined) {
      const ended = getTouchById(event.changedTouches, drag.touchId);
      if (ended) finishDrag(commit);
    }
    if (touchProbe) {
      const ended = getTouchById(event.changedTouches, touchProbe.touchId);
      if (ended) {
        const sourceId = touchProbe.sourceId;
        const shouldSuppressClick = commit && touchProbe.suppressClickOnEnd;
        clearLongPressTimer();
        touchProbe = null;
        if (shouldSuppressClick) {
          scopedClickSuppression = {
            sourceId,
            until: performance.now() + CLICK_SUPPRESSION_MS,
          };
        }
      }
    }
    clearTouchHint();
  }

  function onDocumentTouchStart(event: TouchEvent): void {
    if (event.touches.length <= 1) {
      // A render can take the touched row out of the page, and its touchend
      // then never gets here. The next first finger starts afresh.
      touchSequenceBlocked = false;
      if (heldSelection?.touchId !== undefined) heldSelection = null;
      return;
    }
    touchSequenceBlocked = true;
    clearTouchHint();
    if (touchProbe) {
      touchProbe.disqualified = true;
      touchProbe.suppressClickOnEnd = true;
      clearLongPressTimer();
    }
    if (drag) finishDrag(false);
  }

  function onDocumentTouchFinish(event: TouchEvent): void {
    if (event.touches.length === 0) touchSequenceBlocked = false;
    const touchId = heldSelection?.touchId;
    if (touchId !== undefined && getTouchById(event.changedTouches, touchId)) {
      releaseHeldSelection();
    }
  }

  function onDocumentPointerMove(event: PointerEvent): void {
    if (!pointerHold || event.pointerId !== pointerHold.pointerId) return;
    pointerHold.lastX = event.clientX;
    pointerHold.lastY = event.clientY;
    const distance = Math.hypot(
      event.clientX - pointerHold.startX,
      event.clientY - pointerHold.startY,
    );
    // Pressing a second button mid-hold arrives as a pointermove whose
    // buttons bitmask changed, not as another pointerdown.
    if (distance >= PLAYLIST_MOVE_TOLERANCE_PX || event.buttons !== 1) clearPointerHold();
  }

  function onDocumentPointerFinish(event: PointerEvent): void {
    if (event.pointerId === pointerHold?.pointerId) clearPointerHold();
    if (event.pointerId === heldSelection?.pointerId) releaseHeldSelection();
  }

  function onScroll(): void {
    lastScrollAt = performance.now();
    clearPointerHold();
    if (drag) {
      // Wheel scrolling moves rows under a stationary pointer; keep the
      // preview slot under it just like an auto-scroll frame does.
      updateDragTarget();
      return;
    }
    if (!touchProbe) return;
    touchProbe.disqualified = true;
    touchProbe.suppressClickOnEnd = true;
    touchProbe.scrollConfirmed = true;
    clearLongPressTimer();
    scheduleTouchHint(touchProbe.lastX, touchProbe.lastY);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    const target = asElement(event.target);
    const handle = target?.closest<HTMLElement>(`${HANDLE_SELECTOR}, ${MOVE_SELECTOR}`);
    if (!handle || !list.contains(handle)) return;
    const entry = handle.closest<HTMLElement>(ENTRY_SELECTOR);
    if (!entry) return;
    // Enter and Space press the move button itself (onClickCapture).
    if (handle.matches(MOVE_SELECTOR) && (event.key === ' ' || event.key === 'Enter')) return;

    // A held key grabs or drops once.
    if (event.repeat && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!keyboard) {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      event.stopPropagation();
      startKeyboard(entry);
      return;
    }
    if (getEntryId(entry) !== keyboard.sourceId) return;

    switch (event.key) {
      case 'ArrowUp':
        event.preventDefault();
        moveKeyboard(-1);
        break;
      case 'ArrowDown':
        event.preventDefault();
        moveKeyboard(1);
        break;
      case 'Home':
        event.preventDefault();
        moveKeyboard('home');
        break;
      case 'End':
        event.preventDefault();
        moveKeyboard('end');
        break;
      case ' ':
      case 'Enter':
        event.preventDefault();
        event.stopPropagation();
        finishKeyboard(true);
        break;
      case 'Escape':
        event.preventDefault();
        finishKeyboard(false);
        break;
      case 'Tab':
        // Let focus advance normally, but never leave a hidden keyboard grab
        // active after its owning handle loses focus.
        finishKeyboard(false);
        clearPendingFocus();
        break;
    }
  }

  function onKeyUp(event: KeyboardEvent): void {
    // Firefox clicks a button when Space comes up, even after its keydown was
    // handled. That click would drop the row the key just lifted.
    if (event.key === ' ' && asElement(event.target)?.closest(HANDLE_SELECTOR)) {
      event.preventDefault();
    }
  }

  function onDocumentKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') clearPointerHold();
    if (event.key !== 'Escape' || (!drag && !keyboard)) return;
    event.preventDefault();
    cancel();
  }

  function onClickCapture(event: MouseEvent): void {
    const target = asElement(event.target);
    let shouldSuppressScopedClick = false;
    if (scopedClickSuppression) {
      if (performance.now() >= scopedClickSuppression.until) {
        scopedClickSuppression = null;
      } else {
        const clickedEntry = target?.closest<HTMLElement>(ENTRY_SELECTOR) ?? null;
        if (getEntryId(clickedEntry) === scopedClickSuppression.sourceId) {
          shouldSuppressScopedClick = true;
          scopedClickSuppression = null;
        }
      }
    }
    const handle = target?.closest<HTMLElement>(`${HANDLE_SELECTOR}, ${MOVE_SELECTOR}`);
    const isSuppressed = performance.now() < suppressClicksUntil || shouldSuppressScopedClick;
    if (!handle && !isSuppressed) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (handle && !isSuppressed) pressHandle(handle);
  }

  /**
   * A click on the handle that no drag made: a screen reader presses it that
   * way. It lifts the row and drops it as Space does.
   */
  function pressHandle(handle: HTMLElement): void {
    const isRefused = handlePressRefused;
    handlePressRefused = false;
    const entry = handle.closest<HTMLElement>(ENTRY_SELECTOR);
    if (isRefused || !entry) return;
    if (!keyboard) {
      startKeyboard(entry);
      if (keyboard) handle.focus({ preventScroll: true });
    } else if (keyboard.sourceEntry === entry) {
      if (handle.dataset.direction) {
        moveKeyboard(handle.dataset.direction === 'up' ? -1 : 1, handle);
      } else finishKeyboard(true);
    }
  }

  /** A press anywhere else puts the lifted row back, as leaving it by Tab does. */
  function onDocumentClick(event: MouseEvent): void {
    if (!keyboard) return;
    const pressed = asElement(event.target)?.closest(`${HANDLE_SELECTOR}, ${MOVE_SELECTOR}`);
    if (pressed && keyboard.sourceEntry.contains(pressed)) return;
    finishKeyboard(false);
    clearPendingFocus();
    // The press is not the click a drop releases; it goes on to its own control.
    suppressClicksUntil = 0;
  }

  list.addEventListener('pointerdown', onPointerDown, { signal });
  list.addEventListener('pointermove', onPointerMove, { signal });
  list.addEventListener('pointerup', onPointerUp, { signal });
  list.addEventListener('pointercancel', onPointerCancel, { signal });
  list.addEventListener('lostpointercapture', onPointerCancel, { signal });
  list.addEventListener(
    'pointerleave',
    (event) => {
      if (event.pointerId === pointerHold?.pointerId) clearPointerHold();
    },
    { signal },
  );
  list.addEventListener('touchstart', onTouchStart, { passive: true, signal });
  list.addEventListener('touchmove', onTouchMove, { passive: false, signal });
  list.addEventListener('touchend', (event) => finishTouch(true, event), { signal });
  list.addEventListener('touchcancel', (event) => finishTouch(false, event), { signal });
  list.addEventListener('keydown', onKeyDown, { signal });
  list.addEventListener('keyup', onKeyUp, { signal });
  list.addEventListener('click', onClickCapture, { capture: true, signal });
  scrollContainer.addEventListener('scroll', onScroll, { passive: true, signal });
  document.addEventListener('touchstart', onDocumentTouchStart, {
    capture: true,
    passive: true,
    signal,
  });
  document.addEventListener('touchend', onDocumentTouchFinish, { capture: true, signal });
  document.addEventListener('touchcancel', onDocumentTouchFinish, { capture: true, signal });
  document.addEventListener('pointermove', onDocumentPointerMove, { capture: true, signal });
  document.addEventListener('pointerup', onDocumentPointerFinish, { capture: true, signal });
  document.addEventListener('pointercancel', onDocumentPointerFinish, { capture: true, signal });
  document.addEventListener(
    'contextmenu',
    (event) => {
      clearPointerHold();
      // Windows pen press-and-hold synthesizes a context menu mid-drag.
      if (drag) event.preventDefault();
    },
    { capture: true, signal },
  );
  document.addEventListener(
    'selectstart',
    (event) => {
      if (drag || pointerHold) event.preventDefault();
    },
    { capture: true, signal },
  );
  document.addEventListener('keydown', onDocumentKeyDown, { signal });
  document.addEventListener('click', onDocumentClick, { capture: true, signal });
  document.addEventListener('pointerdown', clearPendingFocus, { capture: true, signal });
  document.addEventListener('keydown', clearPendingFocus, { capture: true, signal });
  document.addEventListener(
    'focusin',
    () => {
      if (document.activeElement !== pendingFocusOrigin) clearPendingFocus();
    },
    { capture: true, signal },
  );
  window.addEventListener('blur', cancelForFocusDeparture, { signal });
  // A window made narrower can take the list off the screen without a tab
  // change. Its rows then measure nothing, and a drop would land at the end.
  window.addEventListener(
    'resize',
    () => {
      if (!isVisible()) cancelForFocusDeparture();
    },
    { signal },
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState !== 'visible') cancelForFocusDeparture();
    },
    { signal },
  );

  return {
    get isActive() {
      return !!drag || !!keyboard || !!settling;
    },
    get isSettling() {
      return !!settling;
    },
    cancel,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancel();
      finishSettling(false);
      clearAllEntryMotion();
      clearGlobalHint();
      clearTouchHint();
      stopAutoScroll();
      scrollContainer.classList.remove('is-playlist-reordering');
      abort.abort();
      liveRegion.remove();
    },
    beforeRender: dropTouchProbe,
    afterRender() {
      syncPreviewPositions();
      focusPendingHandle();
      if (hintPendingUntilVisible && isVisible()) showGlobalHint();
    },
    notifyItemsAdded() {
      hintPendingUntilVisible = true;
      if (isVisible()) showGlobalHint();
    },
    notifyPlaylistEntered() {
      showGlobalHint();
    },
    notifyPlaylistHidden() {
      cancelForFocusDeparture();
      clearTouchHint();
    },
  };
}
