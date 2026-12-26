/**
 * Universal Custom Scrollbar
 * Replaces native scrollbars with a minimal overlay thumb.
 * Usage: initCustomScrollbar(containerEl) or initAllCustomScrollbars()
 */

import {
  getBodyRenderedScale,
  isCompactLandscape,
  onCompactLandscapeChange,
} from '../core/platform.ts';
import { isDesktopLayout, SHORT_DESKTOP_LAYOUT_QUERY } from '../core/layout-breakpoints.ts';
import { setManagedTimer } from '../core/timers.ts';
import { bus } from '../core/events.ts';
import { isInsideViewTransitionUpdate } from './dom.ts';
import { isHovered, isHoverInput } from './hover-pointer.ts';

const THUMB_MIN_HEIGHT = 30;
const FADE_DELAY = 1200;
// A wheel that reports lines (Firefox's mouse wheel) moves this far per line
// when it turns over the bar; one that reports pages moves a scroller height.
const WHEEL_LINE_HEIGHT_PX = 40;
const OVERFLOW_ROUNDING_TOLERANCE_PX = 2;
const SCROLL_PUMP_IDLE_FRAMES = 3;
// iOS can publish rubber-band scrollTop values after its asynchronous scroller
// has already painted the endpoint. Keep the lightweight sampler alive long
// enough to observe that handoff without making normal scrolling script-owned.
const SCROLL_PUMP_ENDPOINT_TAIL_MS = 150;
const SCROLLABLE_OVERFLOW_VALUES = new Set(['auto', 'scroll', 'overlay']);
/**
 * Marks a scroller that its bar holds still while a press on the bar lasts.
 * The safety layer of css/style.css turns it into overflow: hidden !important,
 * so the user cannot scroll the list while script still can. Toggling it wakes
 * none of the bar's observers, and letting go lays the bar out once
 * (setScrollHeld).
 */
const CUSTOM_SCROLL_HELD_ATTRIBUTE = 'data-custom-scroll-held';

type ScrollDriver = 'script' | 'timeline';

interface ScrollTimelineConstructor {
  new (options: { source: Element; axis?: 'block' | 'inline' | 'x' | 'y' }): AnimationTimeline;
}

interface ScrollbarState {
  container: HTMLElement;
  track: HTMLElement;
  thumb: HTMLElement;
  thumbVisual: HTMLElement;
  isDragging: boolean;
  /** Whether the container carries CUSTOM_SCROLL_HELD_ATTRIBUTE (setScrollHeld). */
  scrollHeld: boolean;
  lastPointerX: number;
  lastPointerY: number;
  /** When the current scroll session ends unless another scroll extends it. */
  scrollSessionUntil: number;
  dragStartY: number;
  dragStartScroll: number;
  dragRenderedScale: number;
  observer: MutationObserver;
  resizeObserver: ResizeObserver;
  cleanup: (() => void)[];
  visibleHeight: number;
  thumbHeight: number;
  fadeTimer: number;
  fadeDeadline: number;
  trackVisible: boolean | null;
  hasOverflow: boolean;
  managesOverflowGutter: boolean;
  maxScroll: number;
  maxThumbTop: number;
  renderedThumbHeight: number;
  renderedThumbTop: number;
  renderedVisualTransform: string;
  layoutFrame: number | null;
  scrollFrame: number | null;
  scrollIdleFrames: number;
  lastTimelineScrollTop: number;
  timelineEndpointTailUntil: number;
  scrollDriver: ScrollDriver;
  scrollAnimation: Animation | null;
  scrollTimeline: AnimationTimeline | null;
  timelineMaxThumbTop: number;
  timelineGeneration: number;
  /**
   * The content or the box is changing size under the thumb: script places
   * it, and the scroll timeline is built again one frame after the last
   * change (followResize).
   */
  resizing: boolean;
  /** The bar reported or laid out a size change since the last resize-end check. */
  resizedSinceCheck: boolean;
  resizeEndFrame: number | null;
  revealAfterLayout: boolean;
  destroyed: boolean;
  /** Cached transform-containing-block ancestor (resolved lazily on first updateLayout). */
  transformBlock: HTMLElement | null;
  transformBlockResolved: boolean;
}

const _instances = new Map<HTMLElement, ScrollbarState>();
/** The same instances by their tracks, which sit beside their containers. */
const _instancesByTrack = new Map<HTMLElement, ScrollbarState>();

function getScrollTimelineConstructor(): ScrollTimelineConstructor | null {
  const ctor = (globalThis as typeof globalThis & { ScrollTimeline?: ScrollTimelineConstructor })
    .ScrollTimeline;
  return typeof ctor === 'function' ? ctor : null;
}

function setScrollDriver(state: ScrollbarState, driver: ScrollDriver): void {
  if (state.scrollDriver === driver) return;
  state.scrollDriver = driver;
  state.track.dataset.scrollDriver = driver;
}

function setThumbVisualTransform(state: ScrollbarState, transform: string): boolean {
  if (state.renderedVisualTransform === transform) return false;
  state.renderedVisualTransform = transform;
  state.thumbVisual.style.transform = transform;
  return true;
}

function resetScriptThumbVisual(state: ScrollbarState): boolean {
  // The proven script fallback retains ownership of the outer thumb's height
  // and position, including its rubber-band compression. The nested visual
  // simply fills that exact geometry in this mode.
  return setThumbVisualTransform(state, 'translateY(0px) scaleY(1)');
}

function cancelScrollTimeline(state: ScrollbarState): void {
  state.timelineGeneration += 1;
  state.scrollAnimation?.cancel();
  state.scrollAnimation = null;
  state.scrollTimeline = null;
  state.timelineMaxThumbTop = Number.NaN;
  state.lastTimelineScrollTop = Number.NaN;
  state.timelineEndpointTailUntil = 0;
  setScrollDriver(state, 'script');
  resetScriptThumbVisual(state);
}

function fallBackToScriptDriver(
  state: ScrollbarState,
  animation: Animation,
  generation: number,
): void {
  if (
    state.destroyed ||
    state.scrollAnimation !== animation ||
    state.timelineGeneration !== generation
  ) {
    return;
  }
  cancelScrollTimeline(state);
  // The animation did not commit inline styles. Invalidate the write cache so
  // the first fallback sample always restores the exact current position.
  state.renderedThumbTop = Number.NaN;
  updateScroll(state);
  state.scrollIdleFrames = 0;
  scheduleScrollPump(state);
}

function seedTimelineInlinePosition(state: ScrollbarState, scrollTop: number): void {
  const clampedScrollTop = Math.min(state.maxScroll, Math.max(0, scrollTop));
  const top = state.maxScroll > 0 ? (clampedScrollTop / state.maxScroll) * state.maxThumbTop : 0;
  // Scroll timelines clamp rubber-band offsets to their 0%/100% endpoints.
  // Keep the underlying inline state equally clamped so a rebuilt timeline
  // cannot strand the script-only compressed thumb height after bounce-back.
  setThumbHeight(state, state.thumbHeight);
  setThumbTop(state, top);
}

/**
 * Recreate the original elastic endpoint feel without competing with the
 * browser-owned position transform. The outer thumb remains a fixed-size
 * ScrollTimeline target; only its nested visual compresses. At the bottom the
 * child moves down by exactly the amount it lost, preserving the old fixed
 * bottom edge (`visibleHeight - elasticHeight`) geometry. A layout passes the
 * offset it read before its writes; every other caller samples it here.
 */
function updateTimelineElasticity(
  state: ScrollbarState,
  now = performance.now(),
  fromScrollEvent = false,
  scrollTop?: number,
): boolean {
  const { container, thumbHeight, maxScroll, maxThumbTop } = state;
  if (state.scrollDriver !== 'timeline' || !state.hasOverflow || maxScroll <= 0) return false;

  const rawScrollTop = scrollTop ?? container.scrollTop;
  const positionChanged = rawScrollTop !== state.lastTimelineScrollTop;
  state.lastTimelineScrollTop = rawScrollTop;

  const atEndpoint = rawScrollTop <= 0 || rawScrollTop >= maxScroll;
  if (atEndpoint && (fromScrollEvent || positionChanged)) {
    state.timelineEndpointTailUntil = now + SCROLL_PUMP_ENDPOINT_TAIL_MS;
  } else if (!atEndpoint && positionChanged) {
    state.timelineEndpointTailUntil = 0;
  }

  const rawThumbTop = (rawScrollTop / maxScroll) * maxThumbTop;
  const compression = Math.min(0, rawThumbTop, maxThumbTop - rawThumbTop);
  const elasticHeight = Math.max(THUMB_MIN_HEIGHT * 0.5, thumbHeight + compression);
  const visualChanged = setThumbVisualTransform(
    state,
    `translateY(${rawThumbTop > maxThumbTop ? thumbHeight - elasticHeight : 0}px) scaleY(${
      elasticHeight / thumbHeight
    })`,
  );
  // In timeline mode ordinary movement changes only the browser-owned outer
  // thumb. Count the sampled raw offset as activity so this pump does not go
  // idle three frames into an otherwise active asynchronous scroll session.
  return visualChanged || positionChanged;
}

/**
 * Hand normal-range thumb movement to the browser's scroll timeline when the
 * complete imperative API works. Transform-only scroll-linked animations are
 * compositor eligible in modern Chromium and WebKit. Older/partial engines
 * stay on the exact requestAnimationFrame implementation below. While the
 * content changes size none is built: the resize-end check builds one for the
 * settled geometry (followResize).
 */
function ensureScrollTimeline(state: ScrollbarState, scrollTop?: number): boolean {
  if (state.resizing) return false;
  if (!state.hasOverflow || state.maxScroll <= 0 || state.maxThumbTop < 0) return false;
  if (
    state.scrollAnimation &&
    state.scrollTimeline &&
    state.timelineMaxThumbTop === state.maxThumbTop
  ) {
    return true;
  }

  const ScrollTimeline = getScrollTimelineConstructor();
  if (!ScrollTimeline || typeof state.thumb.animate !== 'function') {
    cancelScrollTimeline(state);
    return false;
  }

  const seedScrollTop = scrollTop ?? state.container.scrollTop;
  seedTimelineInlinePosition(state, seedScrollTop);
  cancelScrollTimeline(state);
  try {
    const timeline = new ScrollTimeline({ source: state.container, axis: 'block' });
    const animation = state.thumb.animate(
      [{ transform: 'translateY(0px)' }, { transform: `translateY(${state.maxThumbTop}px)` }],
      {
        fill: 'both',
        timeline,
      },
    );

    // A few early implementations accepted the option but silently attached
    // the document timeline. Never suppress the proven script path there.
    if (animation.timeline !== timeline) {
      animation.cancel();
      return false;
    }

    const generation = state.timelineGeneration + 1;
    state.timelineGeneration = generation;
    state.scrollTimeline = timeline;
    state.scrollAnimation = animation;
    state.timelineMaxThumbTop = state.maxThumbTop;
    setScrollDriver(state, 'timeline');
    updateTimelineElasticity(state, performance.now(), false, seedScrollTop);

    // Scroll-linked animations become ready asynchronously. A rejected ready
    // promise must not leave a visually frozen thumb on a partially working
    // engine; demote this exact animation instance back to the rAF driver.
    void animation.ready.catch(() => fallBackToScriptDriver(state, animation, generation));
    return true;
  } catch {
    cancelScrollTimeline(state);
    return false;
  }
}

function setStyleIfChanged(style: CSSStyleDeclaration, property: string, value: string): void {
  if (style.getPropertyValue(property) !== value) style.setProperty(property, value);
}

function setThumbHeight(state: ScrollbarState, height: number): boolean {
  if (state.renderedThumbHeight === height) return false;
  state.renderedThumbHeight = height;
  state.thumb.style.height = `${height}px`;
  return true;
}

function setThumbTop(state: ScrollbarState, top: number): boolean {
  if (state.renderedThumbTop === top) return false;
  state.renderedThumbTop = top;
  state.thumb.style.transform = `translateY(${top}px)`;
  return true;
}

/**
 * Holds the scroller still, or lets it go. Script still scrolls a held
 * scroller, so the thumb's drag and a jump along the bar move it as before.
 */
function setScrollHeld(state: ScrollbarState, held: boolean): void {
  if (state.scrollHeld === held) return;
  state.scrollHeld = held;
  state.container.toggleAttribute(CUSTOM_SCROLL_HELD_ATTRIBUTE, held);
  // The layout counted the held scroller as scrollable. Once it is let go,
  // measure it again: another holder, or a layout change during the press,
  // may have left it unscrollable.
  if (!held) scheduleLayout(state);
}

function hasVisibleOverflow(container: HTMLElement, held: boolean): boolean {
  const { scrollHeight, clientHeight } = container;
  const style = getComputedStyle(container);
  // A parked tab/dialog can retain its content scrollHeight while its layout
  // box collapses to zero. Visibility-hidden overlays retain full geometry,
  // so exclude those too; otherwise their faded track remains an invisible
  // pointer target above the active screen. A scroller this bar holds
  // computes to overflow hidden, yet it is still the bar's to scroll.
  return (
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    (held || SCROLLABLE_OVERFLOW_VALUES.has(style.overflowY)) &&
    clientHeight > 1 &&
    scrollHeight > clientHeight + OVERFLOW_ROUNDING_TOLERANCE_PX
  );
}

/**
 * Whether the pointer is over an inner overflowing scroll area, that area's
 * own bar included. The inner bar sits beside its container, inside this one,
 * so the walk up from it never meets the inner container itself.
 */
function isInsideInnerOverflowingContainer(
  state: ScrollbarState,
  target: EventTarget | null,
): boolean {
  let node = target instanceof Element ? target : null;
  while (node && node !== state.container) {
    const inner = _instances.get(node as HTMLElement) ?? _instancesByTrack.get(node as HTMLElement);
    if (inner && inner !== state && inner.hasOverflow) return true;
    node = node.parentElement;
  }
  return false;
}

/**
 * A hover pointer resting on the bar holds it open: the browser's hover of
 * the bar under the one hover gate (hover-pointer.ts), so a touch press ends
 * the hold. A window in the background holds nothing, so switching away
 * cannot pin the bar open.
 */
function isTrackHeld(state: ScrollbarState): boolean {
  return isHovered(state.track) && document.hasFocus();
}

function setTrackVisible(state: ScrollbarState, visible: boolean): void {
  if (state.trackVisible === visible) return;
  state.trackVisible = visible;
  state.track.style.opacity = visible ? '1' : '0';
  state.track.style.pointerEvents = visible ? 'auto' : 'none';
}

function cancelFade(state: ScrollbarState): void {
  if (state.fadeTimer) window.clearTimeout(state.fadeTimer);
  state.fadeTimer = 0;
  state.fadeDeadline = 0;
}

function armFade(state: ScrollbarState): void {
  if (state.destroyed || state.isDragging || state.fadeTimer || !state.hasOverflow) return;

  const remaining = Math.max(0, state.fadeDeadline - Date.now());
  state.fadeTimer = window.setTimeout(() => {
    state.fadeTimer = 0;
    if (state.destroyed || state.isDragging || !state.hasOverflow) return;

    // The hold is asked only when the bar would fade, then once per delay
    // while it lasts, so it ends with the gate even when nothing else happens.
    const now = Date.now();
    if (state.fadeDeadline <= now && isTrackHeld(state)) state.fadeDeadline = now + FADE_DELAY;
    if (state.fadeDeadline > now) {
      armFade(state);
      return;
    }
    setTrackVisible(state, false);
  }, remaining);
}

/** Reveal from cached layout state; the scroll hot path must never force style/layout. */
function showTrack(state: ScrollbarState): void {
  if (!state.hasOverflow) {
    cancelFade(state);
    setTrackVisible(state, false);
    return;
  }

  setTrackVisible(state, true);
  if (state.isDragging) {
    cancelFade(state);
    return;
  }
  state.fadeDeadline = Date.now() + FADE_DELAY;
  armFade(state);
}

/**
 * Reveal for a hover pointer over the content. A visible bar only restarts
 * its countdown, from the cache. A hidden one is measured first: no scroll
 * re-measured it, so its cached overflow can be stale (content that stopped
 * overflowing without a mutation or a resize), and the layout shows it only
 * if it still overflows.
 */
function revealForHover(state: ScrollbarState): void {
  if (state.trackVisible === true) {
    showTrack(state);
    return;
  }
  state.revealAfterLayout = true;
  scheduleLayout(state);
}

function scheduleLayout(state: ScrollbarState): void {
  if (state.destroyed || state.layoutFrame !== null) return;
  state.layoutFrame = window.requestAnimationFrame(() => {
    state.layoutFrame = null;
    if (!state.destroyed) updateLayout(state);
  });
}

function runLayoutNow(state: ScrollbarState): void {
  if (state.layoutFrame !== null) {
    window.cancelAnimationFrame(state.layoutFrame);
    state.layoutFrame = null;
  }
  if (!state.destroyed) updateLayout(state);
}

// ─── Global settled re-layout (orientation / breakpoint changes) ─────────
//
// Orientation and compact-landscape MQL changes are page-global events, so
// the settled re-layout response is global too: ONE listener pair and ONE
// debounce pair driving a re-layout of every live instance. Registering the
// debounce per instance under a fixed managed-timer key would last-writer-win
// (setManagedTimer replaces by name), leaving only the last-registered
// instance with a settled re-layout — this module-level shape makes that
// collision unrepresentable here (no per-instance setManagedTimer remains).

function relayoutAll(): void {
  // Iterate the live registry at FIRE time, not a snapshot captured at
  // debounce registration: a bar added inside the 350/700ms settle window
  // needs this re-measure too, and a snapshot would touch the track of one
  // removed there (destroyCustomScrollbarForTests).
  for (const state of _instances.values()) {
    runLayoutNow(state);
  }
}

// Two-tier delay: CSS transitions settle late after rotation, so a single
// early (or synchronous) re-measure captures mid-transition geometry — same
// 350ms pattern as the visualizer's resize handling. These delayed timers are
// the only settled re-measure path for track *position*: ResizeObserver
// reacts to container box-size changes, never to getBoundingClientRect
// position changes (bottom-nav overlap, transform-block offset, track top).
function onGlobalLayoutChange(): void {
  setManagedTimer('scrollbar-relayout-fast', relayoutAll, 350);
  setManagedTimer('scrollbar-relayout-slow', relayoutAll, 700);
}

let _globalLayoutListenersBound = false;

function ensureGlobalLayoutListeners(): void {
  if (_globalLayoutListenersBound) return;
  _globalLayoutListenersBound = true;
  // App-lifetime listeners, never removed (same once-guard precedent as the
  // visualizer's resize listener). Instance lifecycle is handled by
  // relayoutAll iterating the live registry — no per-instance listener
  // bookkeeping needed.
  onCompactLandscapeChange(onGlobalLayoutChange);
  window.matchMedia('(orientation: landscape)').addEventListener('change', onGlobalLayoutChange);
  // Short desktop moves the side panels up beside the Play-only header.
  window.matchMedia(SHORT_DESKTOP_LAYOUT_QUERY).addEventListener('change', onGlobalLayoutChange);
}

/**
 * Walk up the DOM looking for an ancestor whose computed transform/perspective
 * is non-none. Such an ancestor becomes the containing block for descendant
 * position:fixed elements (CSS spec), which means inline `top: <viewport-px>`
 * on the track no longer lands at the viewport top — it's measured from the
 * ancestor's padding-box top instead. The .chat-drawer's open/close transform
 * is exactly this case: with no adjustment, the track ends up off-screen
 * (the user repro: "scrollbar flew far off to the right" — actually downward
 * by drawer.top, since drawer sits on the bottom half in portrait).
 */
function findFixedContainingBlock(el: HTMLElement): HTMLElement | null {
  let p = el.parentElement;
  while (p && p !== document.documentElement) {
    const cs = getComputedStyle(p);
    if (cs.transform !== 'none' || cs.perspective !== 'none') return p;
    p = p.parentElement;
  }
  return null;
}

/**
 * The content or the box changes size under a thumb the scroll timeline
 * drives. Moving the timeline with each frame of the change built a new
 * timeline and animation in every frame: each new one starts pending, each
 * cancelled one's timeline lives on until garbage collection and invalidates
 * the thumb's style again whenever the range moves, and in WebKit a running
 * animation draws a new range or end a frame late. So the first layout that
 * changes the scroll range or the thumb's travel cancels the animation once,
 * and script places the thumb from each layout while the size changes. The
 * resize-end check builds one timeline for the settled geometry.
 */
function followResize(state: ScrollbarState): void {
  if (!state.resizing) {
    cancelScrollTimeline(state);
    state.resizing = true;
    // The animation committed no inline position, so the script's first
    // sample always writes one.
    state.renderedThumbTop = Number.NaN;
  }
  state.resizedSinceCheck = true;
  scheduleResizeEndCheck(state);
}

/**
 * One frame callback per frame while the bar keeps reporting or laying out
 * size changes. Once a whole frame has passed with neither, the bar lays out
 * again, and that layout builds the timeline. It arms no timer and counts no
 * frames, so the content's own motion decides when it ends.
 */
function scheduleResizeEndCheck(state: ScrollbarState): void {
  if (state.destroyed || state.resizeEndFrame !== null) return;
  state.resizeEndFrame = window.requestAnimationFrame(() => {
    state.resizeEndFrame = null;
    if (state.destroyed || !state.resizing) return;
    if (state.resizedSinceCheck) {
      state.resizedSinceCheck = false;
      scheduleResizeEndCheck(state);
      return;
    }
    state.resizing = false;
    runLayoutNow(state);
  });
}

/** Drops a resize the bar follows: its content stopped overflowing, or the bar is gone. */
function stopFollowingResize(state: ScrollbarState): void {
  state.resizing = false;
  state.resizedSinceCheck = false;
  if (state.resizeEndFrame !== null) window.cancelAnimationFrame(state.resizeEndFrame);
  state.resizeEndFrame = null;
}

interface LayoutGeometry {
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly scrollTop: number;
  readonly visibleHeight: number;
  readonly trackTop: number;
}

function updateLayout(state: ScrollbarState): void {
  const hasOverflow = hasVisibleOverflow(state.container, state.scrollHeld);
  applyOverflowGutter(state, hasOverflow);
  applyLayout(state, hasOverflow ? measureLayout(state) : null);
}

function applyOverflowGutter(state: ScrollbarState, hasOverflow: boolean): void {
  const { container } = state;
  if (
    state.managesOverflowGutter &&
    container.classList.contains('has-scroll-overflow') !== hasOverflow
  ) {
    container.classList.toggle('has-scroll-overflow', hasOverflow);
  }
}

/** Every read of an overflowing bar's layout, before any of its writes. */
function measureLayout(state: ScrollbarState): LayoutGeometry {
  const { container } = state;
  // An opted-in gutter can change wrapping and therefore scrollHeight. Read
  // thumb geometry after applying it; unchanged classes never wake layout.
  const { scrollHeight, clientHeight } = container;
  // Read with the rest of the geometry, while the layout is still clean: after
  // the writes below, every read of it would lay the thumb out again first.
  const scrollTop = container.scrollTop;
  const isContained = container.hasAttribute('data-custom-scroll-contained');

  const containerRect = container.getBoundingClientRect();
  let visibleHeight = clientHeight;
  const isDesktop = isDesktopLayout();
  const isCompactLand = isCompactLandscape();

  if (
    !isContained &&
    !isDesktop &&
    !isCompactLand &&
    !document.body.classList.contains('mode-demo')
  ) {
    const bottomNav = document.querySelector('.bottom-nav') as HTMLElement;
    if (bottomNav) {
      const navRect = bottomNav.getBoundingClientRect();
      if (navRect.height > 0 && containerRect.bottom > navRect.top) {
        const overlap = containerRect.bottom - navRect.top;
        visibleHeight = Math.max(0, clientHeight - overlap);
      }
    }
  }

  let trackTop: number;
  if (isDesktop || isContained) {
    const parentRect = container.parentElement?.getBoundingClientRect();
    trackTop = parentRect ? (containerRect.top - parentRect.top) / getBodyRenderedScale() : 0;
  } else {
    // Mobile: track is position:fixed. If an ancestor uses transform (or
    // perspective), it becomes the containing block for the fixed track —
    // inline top values are then measured from the ancestor's padding-box
    // top, not from the viewport. Subtract the ancestor's top so the
    // viewport-based containerRect.top still lands at the right place.
    // CSS-side `right: 0` already inherits the same containing block, so
    // X axis works without intervention here (and the chat-drawer scope
    // override in style.css already handles the wider X case).
    //
    // Cache the lookup on first call: the transform ancestor is determined
    // by the DOM structure (e.g. .chat-drawer always wraps .chat-messages),
    // not by runtime values. Re-walking on every updateLayout would burn a
    // getComputedStyle call per ancestor on every chunk arrival or chat
    // message — shallow walks but they add up under heavy traffic.
    if (!state.transformBlockResolved) {
      state.transformBlock = findFixedContainingBlock(container);
      state.transformBlockResolved = true;
    }
    const ancestorTop = state.transformBlock ? state.transformBlock.getBoundingClientRect().top : 0;
    trackTop = containerRect.top - ancestorTop;
  }
  // A scroller with round corners of its own asks for a bar that ends before them.
  const inset = Number(container.getAttribute('data-custom-scroll-inset') ?? 0);
  trackTop += inset;
  visibleHeight = Math.max(0, visibleHeight - inset * 2);
  return { scrollHeight, clientHeight, scrollTop, visibleHeight, trackTop };
}

/** Writes a measured layout; null hides the bar of content that does not overflow. */
function applyLayout(state: ScrollbarState, geometry: LayoutGeometry | null): void {
  const { track, thumb } = state;
  if (!geometry) {
    stopFollowingResize(state);
    cancelScrollTimeline(state);
    cancelFade(state);
    state.hasOverflow = false;
    state.maxScroll = 0;
    state.maxThumbTop = 0;
    state.visibleHeight = 0;
    state.thumbHeight = 0;
    state.revealAfterLayout = false;
    setTrackVisible(state, false);
    setStyleIfChanged(track.style, 'height', '0px');
    setStyleIfChanged(thumb.style, 'display', 'none');
    resetScriptThumbVisual(state);
    return;
  }
  state.hasOverflow = true;
  setStyleIfChanged(thumb.style, 'display', '');

  const { scrollHeight, clientHeight, scrollTop, visibleHeight, trackTop } = geometry;
  state.visibleHeight = visibleHeight;
  setStyleIfChanged(track.style, 'top', `${trackTop}px`);
  setStyleIfChanged(track.style, 'height', `${visibleHeight}px`);

  const ratio = visibleHeight / scrollHeight;
  const previousMaxScroll = state.maxScroll;
  const previousMaxThumbTop = state.maxThumbTop;
  state.thumbHeight = Math.max(THUMB_MIN_HEIGHT, ratio * visibleHeight);
  state.maxScroll = scrollHeight - clientHeight;
  state.maxThumbTop = visibleHeight - state.thumbHeight;
  setThumbHeight(state, state.thumbHeight);
  if (
    (state.scrollAnimation || state.resizing) &&
    (state.maxScroll !== previousMaxScroll || state.maxThumbTop !== previousMaxThumbTop)
  ) {
    followResize(state);
  }

  // Rebuild only when the endpoint changed; the once-per-scroll-session
  // intrinsic layout refresh therefore does not restart a healthy animation.
  // A drag can begin after that refresh is queued but before its rAF runs.
  // Keep script ownership until mouseup/touchend instead of resurrecting a
  // compositor animation underneath the active gesture.
  if (state.isDragging || !ensureScrollTimeline(state, scrollTop)) updateScroll(state, scrollTop);
  else updateTimelineElasticity(state, performance.now(), false, scrollTop);

  if (state.revealAfterLayout) {
    state.revealAfterLayout = false;
    showTrack(state);
  }
}

/**
 * Sample only scrollTop against cached layout geometry. During ordinary
 * scrolling this performs one layout-value read and, when the thumb moved,
 * one compositor-only transform write. Full geometry is refreshed separately
 * by the layout, which passes the offset it already read.
 */
function updateScroll(state: ScrollbarState, knownScrollTop?: number): boolean {
  const { container, visibleHeight, thumbHeight, maxScroll, maxThumbTop } = state;
  if (!state.hasOverflow || maxScroll <= 0) return false;

  const scrollTop = knownScrollTop ?? container.scrollTop;
  let thumbTop = (scrollTop / maxScroll) * maxThumbTop;

  let h = thumbHeight;

  if (thumbTop < 0) {
    h = Math.max(THUMB_MIN_HEIGHT * 0.5, thumbHeight + thumbTop);
    thumbTop = 0;
  } else if (thumbTop > maxThumbTop) {
    const overflow = thumbTop - maxThumbTop;
    h = Math.max(THUMB_MIN_HEIGHT * 0.5, thumbHeight - overflow);
    thumbTop = visibleHeight - h;
  }

  // Height is static throughout the normal range. It is written only when
  // iOS rubber-band overscroll compresses the thumb, or when returning from
  // that compressed state.
  const heightChanged = setThumbHeight(state, h);
  // Use GPU-accelerated transform instead of style.top for 120fps scrolling
  return setThumbTop(state, thumbTop) || heightChanged;
}

function scheduleScrollPump(state: ScrollbarState): void {
  if (state.destroyed || !state.hasOverflow || state.scrollFrame !== null) {
    return;
  }
  state.scrollFrame = window.requestAnimationFrame((now) => {
    state.scrollFrame = null;
    if (state.destroyed) return;

    const changed =
      state.scrollDriver === 'timeline' ? updateTimelineElasticity(state) : updateScroll(state);
    state.scrollIdleFrames = changed ? 0 : state.scrollIdleFrames + 1;

    // Keep sampling for a few quiet frames. On iOS the native scroller can
    // advance on the compositor between main-thread scroll events; this short
    // pump lets the thumb observe those intermediate positions exactly, with
    // no EMA/easing lag.
    const withinEndpointTail =
      state.scrollDriver === 'timeline' && now < state.timelineEndpointTailUntil;
    if (
      state.isDragging ||
      state.scrollIdleFrames < SCROLL_PUMP_IDLE_FRAMES ||
      withinEndpointTail
    ) {
      scheduleScrollPump(state);
    }
  });
}

function nodeIsCustomScrollbarUi(node: Node): boolean {
  const element = node instanceof Element ? node : node.parentElement;
  return Boolean(element?.closest('.cscroll-track'));
}

function childListOnlyChangesCustomScrollbarUi(record: MutationRecord): boolean {
  if (record.type !== 'childList') return false;
  const changed = [...record.addedNodes, ...record.removedNodes];
  return changed.length > 0 && changed.every((node) => nodeIsCustomScrollbarUi(node));
}

function isRangePaintMutation(record: MutationRecord): boolean {
  if (record.type !== 'attributes' || record.attributeName !== 'style') return false;
  const target = record.target;
  // App range inputs use inline style exclusively for --range-progress, a
  // paint-only gradient stop updated by seek playback as often as every rAF.
  // Class changes remain observed for any layout-affecting state. Avoiding
  // attributeOldValue also prevents copying the style string at 60/120 Hz.
  return target instanceof HTMLInputElement && target.type === 'range';
}

function mutationsNeedLayout(records: MutationRecord[]): boolean {
  return records.some((record) => {
    if (nodeIsCustomScrollbarUi(record.target)) return false;
    if (childListOnlyChangesCustomScrollbarUi(record)) return false;
    if (isRangePaintMutation(record)) return false;
    return true;
  });
}

/**
 * Watches one direct child of the container for size changes. Content can
 * grow or shrink inside a container whose own box stays put (a collapsible
 * area's grid-rows transition, a hidden toggle, a late font or image), and no
 * mutation marks the frames in between. The border box counts a child's own
 * padding change too. An inner scroller's bar parented here is not content:
 * watching it would wake this bar whenever the inner one resizes its bar.
 */
function observeContentChild(state: ScrollbarState, node: Node): void {
  if (!(node instanceof Element) || node.parentNode !== state.container) return;
  if (nodeIsCustomScrollbarUi(node)) return;
  state.resizeObserver.observe(node, { box: 'border-box' });
}

/**
 * Keeps the watched children equal to the container's element children. Each
 * node is decided by where the batch left it, not by the order of its records,
 * so a move, a replacement, or an add and a remove in one batch all end right.
 * A child that left is let go at once: the observer would otherwise keep a
 * pruned chat group or a replaced result alive for the life of the bar.
 */
function syncObservedChildren(state: ScrollbarState, records: MutationRecord[]): void {
  for (const record of records) {
    if (record.type !== 'childList' || record.target !== state.container) continue;
    record.removedNodes.forEach((node) => {
      if (node instanceof Element && node.parentNode !== state.container) {
        state.resizeObserver.unobserve(node);
      }
    });
    record.addedNodes.forEach((node) => observeContentChild(state, node));
  }
}

export function initCustomScrollbar(container: HTMLElement): void {
  initCustomScrollbars([container]);
}

/**
 * Builds the bars of several containers with one read of the page's layout per
 * step instead of one per container: each step reads every container before
 * the next step writes to any.
 */
function initCustomScrollbars(candidates: readonly HTMLElement[]): void {
  const containers = candidates.filter(
    (container) => container.parentElement && !_instances.has(container),
  );
  // Track must be a sibling of the container (not inside it, or it scrolls with content).
  // Append to container's parent and ensure parent is positioned.
  const staticParents = containers
    .map((container) => container.parentElement!)
    .filter((parent) => getComputedStyle(parent).position === 'static');
  for (const parent of staticParents) parent.style.position = 'relative';
  const states = containers.map(mountCustomScrollbar);

  const overflows = states.map((state) => hasVisibleOverflow(state.container, state.scrollHeld));
  states.forEach((state, index) => applyOverflowGutter(state, overflows[index]!));
  const geometries = states.map((state, index) => (overflows[index] ? measureLayout(state) : null));
  states.forEach((state, index) => applyLayout(state, geometries[index]!));
}

function mountCustomScrollbar(container: HTMLElement): ScrollbarState {
  const track = document.createElement('div');
  track.className = 'cscroll-track';
  if (container.hasAttribute('data-custom-scroll-contained')) {
    track.classList.add('cscroll-track-contained');
  }

  const thumb = document.createElement('div');
  thumb.className = 'cscroll-thumb';
  const thumbVisual = document.createElement('div');
  thumbVisual.className = 'cscroll-thumb-visual';
  thumb.appendChild(thumbVisual);
  track.appendChild(thumb);
  container.parentElement!.appendChild(track);

  const state: ScrollbarState = {
    container,
    track,
    thumb,
    thumbVisual,
    isDragging: false,
    scrollHeld: false,
    lastPointerX: Number.NaN,
    lastPointerY: Number.NaN,
    scrollSessionUntil: 0,
    dragStartY: 0,
    dragStartScroll: 0,
    dragRenderedScale: 1,
    observer: null!,
    resizeObserver: null!,
    cleanup: [],
    visibleHeight: 0,
    thumbHeight: 0,
    fadeTimer: 0,
    fadeDeadline: 0,
    trackVisible: null,
    hasOverflow: false,
    managesOverflowGutter: container.hasAttribute('data-custom-scroll-gutter'),
    maxScroll: 0,
    maxThumbTop: 0,
    renderedThumbHeight: Number.NaN,
    renderedThumbTop: Number.NaN,
    renderedVisualTransform: '',
    layoutFrame: null,
    scrollFrame: null,
    scrollIdleFrames: SCROLL_PUMP_IDLE_FRAMES,
    lastTimelineScrollTop: Number.NaN,
    timelineEndpointTailUntil: 0,
    scrollDriver: 'script',
    scrollAnimation: null,
    scrollTimeline: null,
    timelineMaxThumbTop: Number.NaN,
    timelineGeneration: 0,
    resizing: false,
    resizedSinceCheck: false,
    resizeEndFrame: null,
    revealAfterLayout: false,
    destroyed: false,
    transformBlock: null,
    transformBlockResolved: false,
  };

  thumb.style.top = '0px';
  resetScriptThumbVisual(state);
  track.style.transition = 'opacity 0.3s ease';
  track.dataset.scrollDriver = 'script';

  setTrackVisible(state, false);

  const onScroll = (): void => {
    // A scroll session is a run of scroll events less than the fade delay
    // apart. It keeps its own clock rather than reading the bar's visibility:
    // a hover or a resting pointer keeps the bar up without any scroll.
    const now = Date.now();
    const startsNewSession = now >= state.scrollSessionUntil;
    state.scrollSessionUntil = now + FADE_DELAY;
    if (!state.hasOverflow || startsNewSession) {
      // Refresh once at session start for size changes that neither observer
      // sees: text directly in the container (a reading dialog's message)
      // rewrapped by a late font, a margin transition, or positioned content
      // deeper inside.
      state.revealAfterLayout = !state.hasOverflow;
      scheduleLayout(state);
    }
    showTrack(state);
    state.scrollIdleFrames = 0;
    // Remove the avoidable extra-frame delay at the endpoint. This samples
    // one cached scalar and writes only the nested visual's transform; normal
    // thumb movement remains exclusively owned by ScrollTimeline.
    if (state.scrollDriver === 'timeline') {
      updateTimelineElasticity(state, performance.now(), true);
    }
    scheduleScrollPump(state);
  };
  container.addEventListener('scroll', onScroll, { passive: true });

  state.observer = new MutationObserver((records) => {
    // Disconnecting drops pending records, but a destroyed bar must never
    // observe a child again: that would bring its resize observer back.
    if (state.destroyed) return;
    syncObservedChildren(state, records);
    if (mutationsNeedLayout(records)) scheduleLayout(state);
  });
  state.observer.observe(container, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
  });

  // The container keeps the default content box, so a change of its own
  // padding (the gutter) wakes it, as a window resize or the chat drawer's
  // height does. Its content can change size inside that box with no
  // mutation in the frames between (a collapsible area's transition), so the
  // same observer also watches the direct element children: those here now
  // (the language list is created with its options in place) and every later
  // one, through the mutation records above. The observer reports after a
  // frame's layout and before its paint, so the bar lays out right there,
  // from a clean layout, and that frame paints the thumb its content calls
  // for, the first frame of a change included: the thumb's length and travel
  // follow the content's own motion with no timing of their own. Its writes
  // reach only its own track and thumb, which are out of flow and which no
  // observer watches, so the delivery has nothing new to report and the
  // browser's resize loop error stays away. A bar that manages the overflow
  // gutter keeps the coalesced next frame, as its class change resizes the
  // container itself.
  state.resizeObserver = new ResizeObserver(() => {
    // Every report is a box that changed size, so a resize the bar follows
    // goes on while the scroll range rests: the range moves in whole pixels
    // and can stay put for a frame or two while the content still changes.
    if (state.resizing) state.resizedSinceCheck = true;
    if (state.managesOverflowGutter) scheduleLayout(state);
    else runLayoutNow(state);
  });
  state.resizeObserver.observe(container);
  for (const child of container.children) observeContentChild(state, child);

  // Orientation/breakpoint change → delayed re-layout, handled module-wide:
  // one global event, one debounce, relayout-all (see relayoutAll above).
  ensureGlobalLayoutListeners();

  // Bus signal for transform-based visibility changes (e.g. chat-drawer
  // sliding in via translateY). Neither ResizeObserver nor MutationObserver
  // on the container itself catches a parent transform — the size doesn't
  // change and the open/close class lands on an ancestor — so external
  // callers must signal a relayout when they animate visibility.
  const cleanupRelayoutBus = bus.on('ui:scrollbar-relayout', () => scheduleLayout(state));
  const cleanupRevealBus = bus.on('ui:scrollbar-reveal', (scope) => {
    if (scope && scope !== container && !scope.contains(container)) return;
    if (isInsideViewTransitionUpdate()) {
      // The new image of a view transition is live from its first frame. Lay
      // the bar out and show it here, inside the update, so that frame has it
      // already (animateTransition() turns the bar's own fade off meanwhile).
      // The next frame lays it out again, after the rest of the update, and
      // reveals a bar that only overflows by then.
      state.revealAfterLayout = true;
      updateLayout(state);
      state.revealAfterLayout = !state.hasOverflow;
      scheduleLayout(state);
      return;
    }
    state.revealAfterLayout = !state.hasOverflow;
    scheduleLayout(state);
    // Already-measured live surfaces reveal immediately. A parked surface
    // waits for the scheduled layout, which consumes revealAfterLayout once
    // its non-zero geometry becomes available.
    if (state.hasOverflow) showTrack(state);
  });

  // A press on the bar holds its scroller still until that press ends (see
  // the bar's wheel below for why). The thumb's drag, a mouse press on the
  // empty part of the bar and each finger on that part keep their own claims,
  // so the end of one press leaves the others holding.
  let dragTouchId: number | null = null;
  let barPressedByMouse = false;
  const barTouchIds = new Set<number>();
  const syncScrollHeld = (): void => {
    setScrollHeld(state, state.isDragging || barPressedByMouse || barTouchIds.size > 0);
  };

  thumb.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || state.isDragging) return;
    e.preventDefault();
    e.stopPropagation();
    state.isDragging = true;
    syncScrollHeld();
    cancelScrollTimeline(state);
    state.renderedThumbTop = Number.NaN;
    updateScroll(state);
    state.dragStartY = e.clientY;
    state.dragStartScroll = container.scrollTop;
    state.dragRenderedScale = getBodyRenderedScale();
    thumb.classList.add('dragging');
    document.body.style.userSelect = 'none';
    cancelFade(state);
    setTrackVisible(state, true);
  });

  // Touch support for thumb drag.
  // Must be non-passive so preventDefault() can suppress the browser's own
  // touch-scrolling gesture — otherwise mobile scrolls the page at the same
  // time and the header/chrome drifts along with the drag.
  const onThumbTouchStart = (e: TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const touch = e.changedTouches[0];
    if (!touch || state.isDragging) return;
    dragTouchId = touch.identifier;
    state.isDragging = true;
    syncScrollHeld();
    cancelScrollTimeline(state);
    state.renderedThumbTop = Number.NaN;
    updateScroll(state);
    cancelFade(state);
    setTrackVisible(state, true);
    state.dragStartY = touch.clientY;
    state.dragStartScroll = container.scrollTop;
    state.dragRenderedScale = getBodyRenderedScale();
    thumb.classList.add('dragging');
  };

  const onMouseMove = (e: MouseEvent) => {
    if (!state.isDragging || dragTouchId !== null) return;
    const { scrollHeight, clientHeight } = container;
    const maxScroll = scrollHeight - clientHeight;
    const trackHeight = state.visibleHeight - state.thumbHeight;
    if (trackHeight <= 0) return;
    const localDeltaY = (e.clientY - state.dragStartY) / state.dragRenderedScale;
    container.scrollTop = state.dragStartScroll + (localDeltaY / trackHeight) * maxScroll;
  };

  // Touchmove fires on the original touch target (thumb) for the lifetime of
  // the gesture, even if the finger wanders off — so binding on `thumb` (not
  // window) is sufficient and lets us keep non-passive scoped locally.
  const onThumbTouchMove = (e: TouchEvent) => {
    const touch = Array.from(e.touches).find((item) => item.identifier === dragTouchId);
    if (!state.isDragging || !touch) return;
    e.preventDefault();
    const { scrollHeight, clientHeight } = container;
    const maxScroll = scrollHeight - clientHeight;
    const trackHeight = state.visibleHeight - state.thumbHeight;
    if (trackHeight <= 0) return;
    const localDeltaY = (touch.clientY - state.dragStartY) / state.dragRenderedScale;
    container.scrollTop = state.dragStartScroll + (localDeltaY / trackHeight) * maxScroll;
  };

  const onDragEnd = (e: Event) => {
    if (!state.isDragging || (e.type === 'mouseup' && dragTouchId !== null)) return;
    state.isDragging = false;
    dragTouchId = null;
    syncScrollHeld();
    thumb.classList.remove('dragging');
    document.body.style.userSelect = '';
    updateScroll(state);
    ensureScrollTimeline(state);
    showTrack(state);
  };

  const onThumbTouchEnd = (e: TouchEvent) => {
    if (
      (e.type === 'touchcancel' && !e.changedTouches?.length) ||
      Array.from(e.changedTouches).some((touch) => touch.identifier === dragTouchId)
    ) {
      onDragEnd(e);
    }
  };

  // Re-entering the content is always a pointerover, which the stationary
  // pointermove filter below never drops.
  const onContainerPointerOver = (e: PointerEvent): void => {
    if (state.destroyed || state.isDragging || !state.hasOverflow || !isHoverInput(e)) return;
    if (e.relatedTarget instanceof Node && container.contains(e.relatedTarget)) return;
    if (isInsideInnerOverflowingContainer(state, e.target)) return;
    state.lastPointerX = e.clientX;
    state.lastPointerY = e.clientY;
    revealForHover(state);
  };

  const onContainerPointerMove = (e: PointerEvent): void => {
    if (state.destroyed || state.isDragging || !state.hasOverflow || !isHoverInput(e)) return;
    if (e.clientX === state.lastPointerX && e.clientY === state.lastPointerY) return;
    state.lastPointerX = e.clientX;
    state.lastPointerY = e.clientY;
    if (isInsideInnerOverflowingContainer(state, e.target)) return;
    revealForHover(state);
  };

  // The bar fades a full delay after a hover pointer leaves it, as after a
  // scroll. A touch gets a pointerleave too, after its pointerup or
  // pointercancel, and that must not keep the bar up.
  const onTrackPointerLeave = (e: PointerEvent): void => {
    if (!isHoverInput(e)) return;
    if (!state.isDragging && state.trackVisible && state.hasOverflow) showTrack(state);
  };

  // The visible bar lies over the scroller's edge but outside the scroller,
  // so a wheel turned over it would reach no scroll container. Hand it over.
  // For the same reason a press on the bar cannot stop a glide the browser
  // is still running on the list (a finger fling, or touchpad momentum that
  // arrives as wheel events the page cannot cancel), and the list would
  // follow the thumb only once the glide had run down. So the press holds the
  // scroller still, from the press until that press ends (syncScrollHeld),
  // and the thumb's drag and the jump along the bar move it by script. The
  // touchpad momentum of a flick that began over the bar keeps arriving at the
  // bar while it is pressed, so the bar hands no wheel to a scroller it holds:
  // the hold does not stop script, and the list would glide on.
  const onTrackWheel = (e: WheelEvent): void => {
    // Ctrl with the wheel, or a pinch, zooms the page.
    if (e.ctrlKey || e.deltaY === 0 || !state.hasOverflow) return;
    e.preventDefault();
    // A pressed bar holds its scroller still, so it hands no wheel over either.
    if (state.scrollHeld) return;
    let unit = 1;
    if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) unit = WHEEL_LINE_HEIGHT_PX;
    else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) unit = container.clientHeight;
    container.scrollTop += e.deltaY * unit;
  };

  // A finger on the empty part of the bar holds the scroller until it lifts.
  // Its touchstart is neither cancelled nor a jump: the mousedown the browser
  // sends after a tap still jumps the list (the track's mousedown below). The
  // thumb's touches bubble here too; they belong to its drag, not the bar.
  const onTrackTouchStart = (e: TouchEvent): void => {
    if (e.target !== track) return;
    for (const touch of Array.from(e.changedTouches ?? [])) barTouchIds.add(touch.identifier);
    syncScrollHeld();
  };

  const onTrackTouchEnd = (e: TouchEvent): void => {
    if (e.target !== track) return;
    const changed = e.changedTouches;
    if (changed?.length) {
      for (const touch of Array.from(changed)) barTouchIds.delete(touch.identifier);
    } else if (e.type === 'touchcancel') {
      barTouchIds.clear();
    }
    syncScrollHeld();
  };

  // A finger whose touchend never came (a window capture blocker, such as
  // the session reset's, swallows it) would hold the scroller until a blur.
  // Every touchstart lists the fingers still down, so a held finger it does
  // not list has lifted. A contact the touchstart adds is new, even when the
  // platform reuses a lifted finger's identifier (Chromium on Android and
  // Windows can number touches from 0 again). A contact elsewhere while that
  // finger stays down changes nothing, and an event without touch lists names
  // no finger.
  const onWindowTouchStart = (e: TouchEvent): void => {
    const { touches } = e;
    if (!touches || (dragTouchId === null && barTouchIds.size === 0)) return;
    const added = new Set(Array.from(e.changedTouches ?? [], (touch) => touch.identifier));
    const down = new Set(
      Array.from(touches, (touch) => touch.identifier).filter((id) => !added.has(id)),
    );
    for (const id of barTouchIds) {
      if (!down.has(id)) barTouchIds.delete(id);
    }
    if (dragTouchId !== null && !down.has(dragTouchId)) onDragEnd(e);
    syncScrollHeld();
  };

  const onWindowMouseUp = (e: MouseEvent): void => {
    barPressedByMouse = false;
    syncScrollHeld();
    onDragEnd(e);
  };

  // Blur fallback: if the user alt-tabs or switches windows mid-drag,
  // mouseup never fires on our window, and a press on the bar lets go the
  // same way. A bar held by a resting pointer lets go by itself (isTrackHeld).
  const onWindowBlur = (e: Event): void => {
    state.lastPointerX = Number.NaN;
    state.lastPointerY = Number.NaN;
    barPressedByMouse = false;
    barTouchIds.clear();
    onDragEnd(e);
    syncScrollHeld();
  };

  container.addEventListener('pointerover', onContainerPointerOver, { passive: true });
  container.addEventListener('pointermove', onContainerPointerMove, { passive: true });
  track.addEventListener('pointerleave', onTrackPointerLeave, { passive: true });
  track.addEventListener('wheel', onTrackWheel, { passive: false });
  track.addEventListener('touchstart', onTrackTouchStart, { passive: true });
  track.addEventListener('touchend', onTrackTouchEnd);
  track.addEventListener('touchcancel', onTrackTouchEnd);

  thumb.addEventListener('touchstart', onThumbTouchStart, { passive: false });
  thumb.addEventListener('touchmove', onThumbTouchMove, { passive: false });
  thumb.addEventListener('touchend', onThumbTouchEnd);
  thumb.addEventListener('touchcancel', onThumbTouchEnd);

  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onWindowMouseUp);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('touchstart', onWindowTouchStart, { capture: true, passive: true });

  state.cleanup = [
    () => container.removeEventListener('scroll', onScroll),
    () => container.removeEventListener('pointerover', onContainerPointerOver),
    () => container.removeEventListener('pointermove', onContainerPointerMove),
    () => track.removeEventListener('pointerleave', onTrackPointerLeave),
    () => track.removeEventListener('wheel', onTrackWheel),
    () => track.removeEventListener('touchstart', onTrackTouchStart),
    () => track.removeEventListener('touchend', onTrackTouchEnd),
    () => track.removeEventListener('touchcancel', onTrackTouchEnd),
    () => thumb.removeEventListener('touchstart', onThumbTouchStart),
    () => thumb.removeEventListener('touchmove', onThumbTouchMove),
    () => thumb.removeEventListener('touchend', onThumbTouchEnd),
    () => thumb.removeEventListener('touchcancel', onThumbTouchEnd),
    () => window.removeEventListener('mousemove', onMouseMove),
    () => window.removeEventListener('mouseup', onWindowMouseUp),
    () => window.removeEventListener('blur', onWindowBlur),
    () => window.removeEventListener('touchstart', onWindowTouchStart, { capture: true }),
    cleanupRelayoutBus,
    cleanupRevealBus,
  ];

  track.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target === thumb) return;
    // As on the thumb, the press leaves focus where the person is typing.
    e.preventDefault();
    barPressedByMouse = true;
    syncScrollHeld();
    const rect = track.getBoundingClientRect();
    const clickRatio = (e.clientY - rect.top) / rect.height;
    container.scrollTop = clickRatio * (container.scrollHeight - container.clientHeight);
  });

  _instances.set(container, state);
  _instancesByTrack.set(track, state);
  return state;
}

/**
 * Auto-initialize custom scrollbars on all elements with [data-custom-scroll]
 */
export function initAllCustomScrollbars(): void {
  initCustomScrollbars(Array.from(document.querySelectorAll<HTMLElement>('[data-custom-scroll]')));
}

/** The app keeps every bar for the page's life; only tests take one down. */
export function destroyCustomScrollbarForTests(container: HTMLElement): void {
  const state = _instances.get(container);
  if (!state) return;
  state.destroyed = true;
  cancelScrollTimeline(state);
  cancelFade(state);
  if (state.layoutFrame !== null) window.cancelAnimationFrame(state.layoutFrame);
  if (state.scrollFrame !== null) window.cancelAnimationFrame(state.scrollFrame);
  state.layoutFrame = null;
  state.scrollFrame = null;
  stopFollowingResize(state);
  if (state.isDragging) document.body.style.userSelect = '';
  // A container that gets a bar again must not stay held.
  setScrollHeld(state, false);
  state.observer.disconnect();
  state.resizeObserver.disconnect();
  state.cleanup.forEach((fn) => fn());
  state.track.remove();
  if (state.managesOverflowGutter) container.classList.remove('has-scroll-overflow');
  _instances.delete(container);
  _instancesByTrack.delete(state.track);
}
