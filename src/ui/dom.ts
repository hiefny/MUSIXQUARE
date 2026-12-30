/**
 * MUSIXQUARE — DOM Utilities
 *
 * Manages: view transitions, the overlay registry with its modal stack, focus
 * and Back handling, the marquee title, copying, HTML escaping, and helpers
 * for contenteditable fields.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { setManagedTimer } from '../core/timers.ts';
import { setElementInertForOwner } from '../core/inert-ownership.ts';
import { FULLSCREEN_CHANGE_EVENTS, getFullscreenElement } from '../core/fullscreen.ts';
import { canTakeFocus, isAvailableFocusTarget, isFocusLost } from './focus-target.ts';
import { prefersReducedMotion } from './scroll-motion.ts';
import { revealWithin } from './scroll-viewport.ts';

/** Look up replaceable UI elements when each operation runs; never cache nodes. */
export function getUiElement<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** What Tab can reach inside a window, in page order. */
export function getFocusableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button, input, textarea, select, a[href], [contenteditable="true"], [tabindex]',
    ),
  ).filter((element) => element.tabIndex >= 0 && canTakeFocus(element));
}

/** Tab moves through `focusable` alone, one step at a time, and wraps at its ends. */
export function cycleFocusWithin(
  event: KeyboardEvent,
  focusable: HTMLElement[],
  fallback: HTMLElement,
): void {
  if (focusable.length === 0) {
    event.preventDefault();
    fallback.focus({ preventScroll: true });
    return;
  }
  const currentIndex = focusable.indexOf(document.activeElement as HTMLElement);
  const nextIndex = event.shiftKey
    ? currentIndex <= 0
      ? focusable.length - 1
      : currentIndex - 1
    : currentIndex < 0 || currentIndex === focusable.length - 1
      ? 0
      : currentIndex + 1;
  event.preventDefault();
  const next = focusable[nextIndex];
  if (!next) return;
  // The browser's own focus scroll could also move the page behind the window.
  next.focus({ preventScroll: true });
  revealWithin(next, fallback);
}

/**
 * Tab wraps at the ends of `focusable`. Between them the browser moves the
 * focus itself, which also selects a field's text.
 */
export function wrapFocusWithin(
  event: KeyboardEvent,
  focusable: HTMLElement[],
  container: HTMLElement,
): void {
  const active = document.activeElement;
  const end = event.shiftKey ? focusable[0] : focusable[focusable.length - 1];
  if (end && active !== end && active !== container && container.contains(active)) return;
  cycleFocusWithin(event, focusable, container);
}

/**
 * Text that scrolls takes a Tab stop while it overflows, so a person without
 * a pointer can scroll it with the arrow keys. Returns whether it has one.
 */
export function syncScrollTabStop(text: HTMLElement): boolean {
  const scrolls = text.scrollHeight > text.clientHeight + 1;
  if (scrolls) text.tabIndex = 0;
  else text.removeAttribute('tabindex');
  return scrolls;
}

// ─── Batch View Transition ───────────────────────────────────────
// animateTransition() is the app's only caller of startViewTransition(), and
// it runs one native view transition at a time. Calls made in one task share
// a batch. A call made while a transition starts, before its update callback
// has run or while it runs, joins that update. A call made after the update
// applies in place: the new image is live, so the change shows inside the
// running fade. A second startViewTransition() would skip the running
// transition mid-fade and capture where it stopped as the next old image.
// Except in runWithoutViewTransitions() and browsers without view
// transitions, a change never applies inside its caller: the caller's own
// code runs first, whether a transition runs or not.

/**
 * On <html> from a transition's update until its release frame. Under it a
 * custom scrollbar shows and hides without its own fade (css/style.css),
 * which would otherwise run inside the live new image, behind the page's.
 */
const VIEW_TRANSITION_CLASS = 'in-view-transition';

/**
 * How long one native transition may hold the page's screen changes, which
 * join it while it runs. Its capture, update and fade take a fraction of a
 * second even on a slow phone. A transition still unsettled after this is one
 * the browser never ran: the owner ends it and applies its updates itself.
 */
const VIEW_TRANSITION_DEADLINE_MS = 2000;

/** The updates of the next native transition, collected until its microtask starts it. */
interface TransitionBatch {
  updates: Array<() => void>;
  /** Every update in the batch is an ordinary tab change. */
  preservesHeader: boolean;
  /** Closing-window settlements, released when the transition settles. */
  settlements: Array<() => void>;
}

/** The native transition from startViewTransition() until it settles. */
interface RunningTransition {
  updates: Array<() => void>;
  phase: 'starting' | 'updating' | 'updated';
  /** Calls made after the update, applied in place in their microtask. */
  inPlace: Array<() => void>;
  settlements: Array<() => void>;
  transition: ViewTransitionLike | null;
}

let _batch: TransitionBatch | null = null;
let _running: RunningTransition | null = null;
let _transitionGeneration = 0;
/** The newest transition until its release frame; 0 once released. */
let _activeViewTransitionGeneration = 0;
let _inViewTransitionUpdateDepth = 0;
let _immediateTransitionDepth = 0;
let _backDispatchDepth = 0;
const _afterViewTransitions = new Set<() => void>();
const _backSurfaceTransitions = new Map<Promise<void>, () => void>();

/** Whether code runs inside a view transition's update, or applies in place during one. */
export function isInsideViewTransitionUpdate(): boolean {
  return _inViewTransitionUpdateDepth > 0;
}

/** A transition is batched, running or waiting for its release frame. */
function viewTransitionPending(): boolean {
  return _batch !== null || _running !== null || _activeViewTransitionGeneration !== 0;
}

/**
 * Run `callback` once no view transition is batched, running or waiting for
 * its release frame; at once when none is. Returns a function that cancels a
 * callback still waiting. One that throws is logged, and the rest still run.
 */
export function afterViewTransitions(callback: () => void): () => void {
  if (!viewTransitionPending()) {
    callback();
    return () => {};
  }
  const waiting = (): void => callback();
  _afterViewTransitions.add(waiting);
  return () => {
    _afterViewTransitions.delete(waiting);
  };
}

function runAfterViewTransitions(): void {
  if (viewTransitionPending() || _afterViewTransitions.size === 0) return;
  const callbacks = [..._afterViewTransitions];
  _afterViewTransitions.clear();
  for (const callback of callbacks) {
    try {
      callback();
    } catch (error) {
      log.warn('[UI] Work waiting for a view transition failed', error);
    }
  }
}

/** A closing surface owns its completion; no duration or CSS inference is needed. */
export function beginBackSurfaceTransition(): () => void {
  let resolve!: () => void;
  const settled = new Promise<void>((done) => {
    resolve = done;
  });
  const finish = () => {
    if (!_backSurfaceTransitions.delete(settled)) return;
    resolve();
    notifyOverlayStackChange();
  };
  _backSurfaceTransitions.set(settled, finish);
  notifyOverlayStackChange();
  return finish;
}

/** Include a successor close that starts before the previous one settles. */
export async function whenBackSurfaceSettled(): Promise<void> {
  while (_backSurfaceTransitions.size > 0) {
    await Promise.all(_backSurfaceTransitions.keys());
  }
}

/** A computed CSS time list (`0.2s, 350ms`) in milliseconds. */
function cssTimeList(values: string): number[] {
  return values.split(',').map((value) => {
    const milliseconds = Number.parseFloat(value) * (value.trim().endsWith('ms') ? 1 : 1000);
    return Number.isFinite(milliseconds) ? milliseconds : 0;
  });
}

/** One transition or animation of a closing element: its name and end time in ms. */
interface ClosingCssEnd {
  name: string;
  time: number;
}

/**
 * Hold the closing-surface ledger until `element`'s own longest transition or
 * animation ends, then call `onSettled` once. With nothing to wait for it
 * settles before it returns. Returns a finisher that settles at once.
 */
function trackClosingCss(
  element: HTMLElement,
  endEvent: 'transitionend' | 'animationend',
  ends: readonly ClosingCssEnd[],
  onSettled?: () => void,
): () => void {
  const duration = Math.max(0, ...ends.map(({ time }) => time));
  // Reduced motion or a stylesheet without motion settles immediately.
  if (duration <= 0) {
    onSettled?.();
    return () => {};
  }

  const finish = beginBackSurfaceTransition();
  let timer: number | null = null;
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    element.removeEventListener(endEvent, onEnd);
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    finish();
    onSettled?.();
  };
  const onEnd = (event: Event) => {
    if (event.target !== element) return;
    const name =
      endEvent === 'transitionend'
        ? (event as TransitionEvent).propertyName
        : (event as AnimationEvent).animationName;
    if (
      ends.some(
        (end) =>
          end.time === duration &&
          (end.name === name || (endEvent === 'transitionend' && end.name === 'all')),
      )
    )
      settle();
  };
  element.addEventListener(endEvent, onEnd);
  // Actual completion is primary; the CSS duration plus a small margin covers
  // a dropped event without duplicating a stylesheet duration.
  // Surface-owned: room-wide timer cleanup must not strand a visible dialog.
  timer = window.setTimeout(settle, duration + 100);
  return settle;
}

/**
 * Keep a closing window where the open keyboard put it. A close moves focus out
 * of the field, so the keyboard's room goes back (src/core/platform.ts) before
 * the exit has played, and the panel would drop to the middle of the whole
 * screen while it fades. Returns the release, to call once the exit settles.
 */
export function holdKeyboardPlacement(overlay: HTMLElement): () => void {
  if (!document.documentElement.classList.contains('keyboard-open')) return () => {};
  // The keyboard covers the home bar, so attached buttons leave it no room yet.
  const placement = ['padding-top', 'padding-bottom', '--dialog-home-bar'];
  const style = getComputedStyle(overlay);
  const held = placement.map((property) => style.getPropertyValue(property));
  placement.forEach((property, index) => overlay.style.setProperty(property, held[index]!));
  // A panel cut to the room left keeps that height too.
  const panel = overlay.querySelector<HTMLElement>('[role="dialog"]');
  if (panel) panel.style.height = getComputedStyle(panel).height;
  return () => {
    for (const property of placement) overlay.style.removeProperty(property);
    panel?.style.removeProperty('height');
  };
}

/** Track one closing surface after its visible class has been removed. */
export function trackClosingCssTransition(
  element: HTMLElement,
  onSettled?: () => void,
): () => void {
  const style = getComputedStyle(element);
  const durations = cssTimeList(style.transitionDuration);
  const delays = cssTimeList(style.transitionDelay);
  const ends = style.transitionProperty.split(',').map((value, index) => {
    const property = value.trim();
    return {
      name: property,
      time:
        property && property !== 'none'
          ? (durations[index % durations.length] ?? 0) + (delays[index % delays.length] ?? 0)
          : 0,
    };
  });
  return trackClosingCss(element, 'transitionend', ends, onSettled);
}

/**
 * Track a closing surface whose exit is a CSS animation that a closing class
 * starts: the element's own animations, leaving out one that never ends.
 */
function trackClosingCssAnimation(element: HTMLElement, onSettled?: () => void): () => void {
  const style = getComputedStyle(element);
  const durations = cssTimeList(style.animationDuration);
  const delays = cssTimeList(style.animationDelay);
  const iterations = style.animationIterationCount.split(',').map((value) => {
    const count = value.trim();
    if (count === 'infinite') return Number.POSITIVE_INFINITY;
    const parsed = Number.parseFloat(count);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 1;
  });
  const ends = style.animationName.split(',').map((value, index) => {
    const name = value.trim();
    const count = iterations[index % iterations.length] ?? 1;
    return {
      name,
      time:
        name && name !== 'none' && Number.isFinite(count)
          ? (delays[index % delays.length] ?? 0) +
            (durations[index % durations.length] ?? 0) * count
          : 0,
    };
  });
  return trackClosingCss(element, 'animationend', ends, onSettled);
}

interface ViewTransitionLike {
  skipTransition?: () => void;
  ready?: Promise<void>;
  finished?: Promise<void>;
  updateCallbackDone?: Promise<void>;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (callback: () => void) => ViewTransitionLike;
  webkitFullscreenElement?: Element | null;
  webkitCurrentFullScreenElement?: Element | null;
  webkitIsFullScreen?: boolean;
};

interface TransitionOptions {
  /** Ordinary tab updates can keep the header live outside the root crossfade. */
  preserveHeader?: boolean;
  /** Explicit close buttons share the same completion boundary as history Back. */
  closingWindow?: boolean;
}

function canPreserveTransitionHeader(): boolean {
  // Named snapshots paint above the root snapshot. Keep occluding surfaces in
  // their original stack rather than lifting the header over a dialog/drawer.
  // The video-local YouTube sync shield does not cover the app header.
  const doc = document as DocumentWithViewTransition;
  if (
    OVERLAYS.some(isShown) ||
    // A window playing its exit still covers the page under its backdrop.
    OVERLAYS.some(isClosing) ||
    doc.fullscreenElement ||
    doc.webkitFullscreenElement ||
    doc.webkitCurrentFullScreenElement ||
    doc.webkitIsFullScreen
  ) {
    return false;
  }
  // The curtain is permanently mounted with opacity 0. Only its visible or
  // running WAAPI state occludes chrome; a finished reveal at zero does not.
  const curtain = getUiElement('demo-curtain');
  if (
    curtain &&
    (Number.parseFloat(getComputedStyle(curtain).opacity) > 0 ||
      curtain
        .getAnimations?.()
        .some((animation) => animation.playState === 'running' || animation.pending))
  ) {
    return false;
  }
  return !document.querySelector(
    'body.overlay-open, body.mode-demo, body.demo-chrome-hiding, body.has-fake-fullscreen, ' +
      '.chat-drawer.open, .chat-backdrop.open, .toast.show, .session-reset-overlay.show, ' +
      '.debug-memory-overlay, .file-drop-feedback.is-visible, ' +
      '.playlist-reorder-ghost, .playlist-reorder-settle, .skip-link:focus',
  );
}

/** Apply a prepared initial view synchronously; later transitions keep their own scheduling. */
export function runWithoutViewTransitions(callback: () => void): void {
  _immediateTransitionDepth += 1;
  try {
    callback();
  } finally {
    _immediateTransitionDepth -= 1;
  }
}

/** Run each update on its own, so one that throws cannot drop the rest of its transition. */
function runTransitionUpdates(updates: Array<() => void>): void {
  // An update can add another (a tab listener's call): the loop reaches it.
  for (let index = 0; index < updates.length; index += 1) {
    try {
      updates[index]?.();
    } catch (error) {
      log.warn('[UI] A view transition update failed', error);
    }
  }
}

/**
 * Apply the calls made after a running transition's update, inside the
 * update depth, so a tab's custom scrollbar still shows at once.
 */
function applyInPlace(running: RunningTransition): void {
  const updates = running.inPlace;
  if (updates.length === 0) return;
  _inViewTransitionUpdateDepth += 1;
  try {
    runTransitionUpdates(updates);
  } finally {
    _inViewTransitionUpdateDepth -= 1;
    updates.length = 0;
  }
}

/**
 * Call `release` in the next animation frame, or at once on a hidden page:
 * a hidden page runs no frames until it is shown again, and the browser
 * settles a transition early when the page hides.
 */
function releaseAfterFrame(release: () => void): void {
  if (typeof window.requestAnimationFrame !== 'function' || document.visibilityState === 'hidden') {
    release();
    return;
  }
  let frame = 0;
  let released = false;
  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') finish();
  };
  const finish = (): void => {
    if (released) return;
    released = true;
    window.cancelAnimationFrame?.(frame);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    release();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  frame = window.requestAnimationFrame(finish);
}

export function animateTransition(callback: () => void, options: TransitionOptions = {}): void {
  const transitionDocument = document as DocumentWithViewTransition;
  const finishBackSurface =
    options.closingWindow || _backDispatchDepth > 0 ? beginBackSurfaceTransition() : null;
  if (_immediateTransitionDepth > 0 || !transitionDocument.startViewTransition) {
    try {
      callback();
    } finally {
      finishBackSurface?.();
    }
    return;
  }

  const running = _running;
  if (running) {
    // The running transition's old image still shows a closing window, so
    // the close settles with that transition, not at once.
    if (finishBackSurface) running.settlements.push(finishBackSurface);
    if (running.phase !== 'updated') {
      running.updates.push(callback);
      return;
    }
    // After the caller's code, as a batched change: applied at once here, a
    // field shown first would let its caller's focus() open the iOS
    // keyboard only when a fade happens to run.
    if (running.inPlace.push(callback) === 1) {
      Promise.resolve()
        .then(() => applyInPlace(running))
        .catch((error) => {
          log.warn('[UI] A change applied in place failed', error);
        });
    }
    return;
  }

  if (_batch !== null) {
    if (finishBackSurface) _batch.settlements.push(finishBackSurface);
    // A batched setup/mode update may open an overlay. Only isolate chrome
    // when every update in this native transition is an ordinary tab change.
    _batch.preservesHeader &&= options.preserveHeader === true;
    _batch.updates.push(callback);
    return;
  }

  _batch = {
    updates: [callback],
    preservesHeader: options.preserveHeader === true,
    settlements: finishBackSurface ? [finishBackSurface] : [],
  };
  Promise.resolve()
    .then(startBatchedTransition)
    .catch((error) => {
      log.warn('[UI] Batched view transition failed', error);
    });
}

function startBatchedTransition(): void {
  const batch = _batch;
  _batch = null;
  if (!batch) return;
  const transitionDocument = document as DocumentWithViewTransition;
  // With reduced motion nothing would animate: apply the batch here, after
  // its callers' task as a transition's update would be, but without
  // capturing the page or routing input to <html> for a few frames.
  if (!transitionDocument.startViewTransition || prefersReducedMotion()) {
    try {
      runTransitionUpdates(batch.updates);
    } finally {
      for (const finish of batch.settlements) finish();
      runAfterViewTransitions();
    }
    return;
  }

  const root = document.documentElement;
  const generation = ++_transitionGeneration;
  _activeViewTransitionGeneration = generation;
  const running: RunningTransition = {
    updates: batch.updates,
    phase: 'starting',
    inPlace: [],
    settlements: batch.settlements,
    transition: null,
  };
  _running = running;
  root.classList.toggle(
    'tab-header-transition',
    batch.preservesHeader && canPreserveTransitionHeader(),
  );

  let stopWatchingHeader = (): void => {};
  // A window that comes up while the header and nav are live layers would
  // paint under them. Their old images are hidden, so dropping only their
  // names would blink them: end the presentation, and the window shows in
  // its own stack at once. The marks wait for the transition to settle.
  const endHeaderIsolation = (): void => {
    stopWatchingHeader();
    if (!root.classList.contains('tab-header-transition')) return;
    running.transition?.skipTransition?.();
    root.classList.remove('tab-header-transition');
  };
  const release = (): void => {
    // A newer transition owns the marks once it starts.
    if (generation !== _transitionGeneration || _activeViewTransitionGeneration !== generation) {
      return;
    }
    root.classList.remove('tab-header-transition', VIEW_TRANSITION_CLASS);
    _activeViewTransitionGeneration = 0;
    runAfterViewTransitions();
  };
  let settled = false;
  let deadline: number | null = null;
  const settle = (afterFrame: boolean): void => {
    if (settled) return;
    settled = true;
    if (deadline !== null) window.clearTimeout(deadline);
    deadline = null;
    // Changes still waiting to apply in place go first: a window they
    // close settles after its change, and a call they make still joins.
    applyInPlace(running);
    if (_running === running) _running = null;
    stopWatchingHeader();
    for (const finish of running.settlements.splice(0)) finish();
    // Live chrome and the scrollbar rule stay for one frame after the
    // transition, so WebKit finishes its teardown before their names go.
    if (afterFrame) releaseAfterFrame(release);
    else release();
  };

  let executed = false;
  const update = (): void => {
    // The owner's deadline may have applied the updates already.
    if (executed) return;
    executed = true;
    running.phase = 'updating';
    if (_activeViewTransitionGeneration === generation) root.classList.add(VIEW_TRANSITION_CLASS);
    _inViewTransitionUpdateDepth += 1;
    try {
      runTransitionUpdates(running.updates);
    } finally {
      _inViewTransitionUpdateDepth -= 1;
      running.phase = 'updated';
    }
    // Tab lifecycle listeners, or an update that joined, may reveal a modal.
    if (root.classList.contains('tab-header-transition') && !canPreserveTransitionHeader()) {
      endHeaderIsolation();
    }
  };

  try {
    // startViewTransition returns a ViewTransition object whose `ready`,
    // `finished` and `updateCallbackDone` promises reject when the
    // transition is skipped (the document hides mid-animation, or the
    // occlusion check below ends it). The update still runs, so the skip
    // has no user-facing impact, but an uncaught rejection lands in the
    // global `unhandledrejection` handler and shows up in console as
    // "InvalidStateError: Transition was aborted because of invalid
    // state". Silence the benign ones.
    const transition = transitionDocument.startViewTransition(update);
    running.transition = transition ?? null;
    // Every later change waits on this transition, so it ends in time even
    // in a browser that never runs it. A plain timer, as for a closing
    // window's fallback: room-wide timer cleanup must not cancel it.
    deadline = window.setTimeout(() => {
      deadline = null;
      if (settled) return;
      log.warn('[UI] A view transition did not end in time; applying its updates');
      try {
        running.transition?.skipTransition?.();
      } catch {
        /* the browser's transition is already over */
      }
      update();
      settle(false);
    }, VIEW_TRANSITION_DEADLINE_MS);
    if (
      root.classList.contains('tab-header-transition') &&
      typeof transition?.skipTransition === 'function'
    ) {
      // A network/session dialog can arrive after capture. Finish only the
      // obsolete tab effect so the live overlay regains its correct stack;
      // no cooldown is imposed on the next tab transition.
      const checkHeaderOcclusion = (): void => {
        if (!root.classList.contains('tab-header-transition')) {
          stopWatchingHeader();
          return;
        }
        if (!canPreserveTransitionHeader()) endHeaderIsolation();
      };
      const observer = new MutationObserver(checkHeaderOcclusion);
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['class', 'style'],
        childList: true,
        subtree: true,
      });
      const events = ['fullscreenchange', 'webkitfullscreenchange', 'focusin'];
      for (const event of events) document.addEventListener(event, checkHeaderOcclusion);
      stopWatchingHeader = () => {
        observer.disconnect();
        for (const event of events) document.removeEventListener(event, checkHeaderOcclusion);
      };
    }
    transition?.ready?.catch(() => {
      /* noop — benign abort */
    });
    transition?.updateCallbackDone?.catch(() => {
      /* noop — benign abort */
    });
    // Per spec `finished` settles only after the update callback has run,
    // skipped transitions included.
    const done = transition?.finished ?? transition?.updateCallbackDone;
    if (done !== undefined) {
      void done.then(
        () => settle(true),
        () => settle(true),
      );
    } else {
      settle(false);
    }
  } catch {
    // No native transition: apply the updates here, then release.
    try {
      if (!executed) update();
    } finally {
      settle(false);
    }
  }
}

// ─── Overlay Registry (single source of truth) ───────────────────
// One declaration table feeds two effects, both driven by the same set
// of class-attribute mutations:
//
//   1. `body.overlay-open` toggle — used by CSS to hide page chrome
//      (header / bottom-nav) under fullscreen onboarding overlays.
//      Centered overlays (the dialog) opt out via `fullscreen: false`.
//
//   2. Modal stack inert/focus trap — every body child except the
//      topmost shown overlay gets `inert`, so keyboard Tab is trapped
//      inside the active modal and pointer hits can't fall through.
//
// A flat overlay allowlist can inert a dialog opened above another overlay,
// making taps fall through to the screen underneath. Keep a LIFO modal stack
// and derive both chrome visibility and inert state from one observer and the
// same `OVERLAYS` registry.

interface OverlayDef {
  id: string;
  /** Class on the element that means "currently shown/active". */
  cls: string;
  /**
   * `true` for fullscreen overlays whose presence should hide page
   * chrome via `body.overlay-open`. Centered modals (dialog) keep
   * the chrome visible underneath the dim backdrop.
   */
  fullscreen: boolean;
  /**
   * A fullscreen overlay that fades over the page and lies above all of it.
   * The chrome stays in place under it, so both fade as one picture.
   */
  keepsChrome?: boolean;
}

const OVERLAYS = [
  { id: 'setup-overlay', cls: 'active', fullscreen: true },
  { id: 'demo-overlay', cls: 'active', fullscreen: true },
  { id: 'media-source-overlay', cls: 'active', fullscreen: true },
  { id: 'youtube-url-overlay', cls: 'active', fullscreen: true },
  { id: 'screensaver-overlay', cls: 'active', fullscreen: true, keepsChrome: true },
  { id: 'dialog-overlay', cls: 'show', fullscreen: false },
  { id: 'signaling-recovery-overlay', cls: 'show', fullscreen: false },
  { id: 'account-dialog-overlay', cls: 'show', fullscreen: false },
  { id: 'administrator-permissions-overlay', cls: 'show', fullscreen: false },
  { id: 'language-dialog-overlay', cls: 'show', fullscreen: false },
  { id: 'playlist-slots-overlay', cls: 'show', fullscreen: false },
  { id: 'playlist-transfer-overlay', cls: 'show', fullscreen: false },
  { id: 'manual-sync-overlay', cls: 'show', fullscreen: false },
  {
    id: 'onboarding-diagnostics-overlay',
    cls: 'onboarding-diagnostics-overlay',
    fullscreen: false,
  },
] as const satisfies readonly OverlayDef[];
type OverlayId = (typeof OVERLAYS)[number]['id'];

function isShown(o: OverlayDef): boolean {
  const el = getUiElement(o.id);
  return !!el?.classList.contains(o.cls);
}

/**
 * A centred window whose closed state is `display: none` (`.dialog-overlay`
 * in css/style.css) carries this class while its exit plays; see
 * startOverlayExit(). A window closed while its entrance still plays never
 * gets it and hides at once. It is closed from the first frame: only its
 * place in the paint order, a fullscreen portal and the tab transition header
 * read this class. Every other reader keys on the shown class alone.
 */
const CLOSING_OVERLAY_CLASS = 'is-closing';

function isClosingOverlay(element: HTMLElement): boolean {
  return element.classList.contains(CLOSING_OVERLAY_CLASS);
}

function isClosing(o: OverlayDef): boolean {
  const el = getUiElement(o.id);
  return !!el && isClosingOverlay(el);
}

/**
 * Return whether a modal/fullscreen layer currently owns the product surface.
 *
 * Most overlays live in the shared registry above. A few feature-specific
 * diagnostic/sync layers are created outside that registry, so include them
 * here as well. This keeps global gestures such as file drop from acting
 * through a visible overlay while leaving ordinary drawers (for example,
 * chat) interactive. `except` names one overlay that the gesture belongs to.
 */
export function isAnyOverlayShown(except?: OverlayId): boolean {
  if (OVERLAYS.some((o) => o.id !== except && isShown(o))) return true;
  if (document.querySelector('#chat-drawer.open[aria-modal="true"]')) return true;
  if (getUiElement('youtube-ios-sync-overlay')) return true;
  return document.querySelector('.debug-memory-overlay') !== null;
}

/** Whether a centred window, such as a dialog, is open over the page. */
export function isCenteredWindowOpen(): boolean {
  return OVERLAYS.some((o) => !o.fullscreen && isShown(o));
}

/** The centred windows open now, in no particular order. */
export function openCenteredWindows(): HTMLElement[] {
  return OVERLAYS.filter((o) => !o.fullscreen && isShown(o)).flatMap(
    (o) => getUiElement(o.id) ?? [],
  );
}

export function isScreensaverOpen(): boolean {
  return OVERLAYS.some((o) => o.id === 'screensaver-overlay' && isShown(o));
}

// ─── Effect 1: body.overlay-open class ───────────────────────────
// Exported for hot-path callers (setup-shared, player-controls) that
// flip `.active` and want the body class updated synchronously without
// waiting for the MutationObserver microtask.
export function updateOverlayOpenClass(): void {
  try {
    const anyFullscreenActive = OVERLAYS.some(
      (o: OverlayDef) => o.fullscreen && !o.keepsChrome && isShown(o),
    );
    if (document.body) document.body.classList.toggle('overlay-open', anyFullscreenActive);
  } catch (e) {
    log.debug('[DOM] Overlay class toggle error:', e);
  }
}

// ─── Effect 2: modal stack inert ─────────────────────────────────
// LIFO order: index 0 = oldest currently-shown modal, last index = top.
// Module-scoped so successive open/close events preserve stack order
// without re-deriving it from the DOM.
const _modalStack: OverlayId[] = [];
// The centred windows' paint order, bottom to top: the modal stack, with each
// window still playing its exit kept where it was painted. See nextPaintOrder().
let _paintOrder: OverlayId[] = [];
const _overlayStackListeners = new Set<() => void>();

function notifyOverlayStackChange(): void {
  for (const listener of _overlayStackListeners) {
    try {
      listener();
    } catch (e) {
      log.warn('[DOM] Overlay stack listener failed:', e);
    }
  }
}

const CENTERED_OVERLAY_Z_INDEX_BASE = 6000;
const CENTERED_OVERLAY_Z_INDEX_STEP = 10;
const OVERLAY_INERT_OWNER = 'overlay-stack';
// The session reset overlay blocks the page above every window. Locking it
// would leave the next reset's status unannounced and unable to take focus.
const SESSION_RESET_OVERLAY_ID = 'session-reset-overlay';
const _overlayInertElements = new Set<HTMLElement>();
const _fullscreenModalPortals = new Map<HTMLElement, { parent: Node; next: Node | null }>();
let _portalFullscreenListenerInstalled = false;

function restoreFullscreenModal(element: HTMLElement): void {
  const position = _fullscreenModalPortals.get(element);
  if (!position) return;
  if (element.parentNode) {
    const parent = position.parent.isConnected ? position.parent : document.body;
    parent.insertBefore(element, position.next?.parentNode === parent ? position.next : null);
  }
  _fullscreenModalPortals.delete(element);
}

function onPortalFullscreenChange(): void {
  syncOverlayState();
}

/**
 * The element the browser paints in its fullscreen top layer, if a page
 * surface must sit inside it to stay visible: the top layer covers every
 * z-index outside it. Null when nothing, or the whole document, is fullscreen.
 * The iOS shell (`body.has-fake-fullscreen`) is not one: it sits under the
 * windows and toasts by its z-index alone, so nothing moves into it.
 * The modal portal below and the session reset surface (core/session-reset.ts,
 * C6-11) both use it.
 */
export function fullscreenSurfaceHost(): HTMLElement | null {
  const fullscreen = getFullscreenElement();
  return fullscreen instanceof HTMLElement &&
    fullscreen.isConnected &&
    fullscreen !== document.documentElement &&
    fullscreen !== document.body
    ? fullscreen
    : null;
}

/** Run `listener` on every fullscreen change; returns an unsubscribe. */
export function onFullscreenSurfaceHostChange(listener: () => void): () => void {
  for (const event of FULLSCREEN_CHANGE_EVENTS) document.addEventListener(event, listener);
  return () => {
    for (const event of FULLSCREEN_CHANGE_EVENTS) document.removeEventListener(event, listener);
  };
}

function syncFullscreenModalPortal(top: OverlayId | null): void {
  const container = fullscreenSurfaceHost();
  // A move restarts an element's CSS animations, so a closing window whose
  // fullscreen surface ended or changed ends its exit before it goes back, as
  // the session reset surface hides before it leaves one. The settle syncs
  // again, which restores it hidden.
  for (const portaled of [..._fullscreenModalPortals.keys()]) {
    if (portaled.parentElement !== container && isClosingOverlay(portaled))
      finishOverlayExit(portaled);
  }
  const definition = OVERLAYS.find((overlay) => overlay.id === top);
  const element = definition && !definition.fullscreen ? getUiElement(definition.id) : null;
  for (const portaled of _fullscreenModalPortals.keys()) {
    const stays =
      portaled.parentElement === container &&
      (portaled === element ||
        // A closing window plays its exit where it was shown, inside the
        // fullscreen surface; the sync after its exit settles restores it.
        (container !== null && isClosingOverlay(portaled)));
    if (!stays) restoreFullscreenModal(portaled);
  }
  if (container && element && !container.contains(element) && !element.contains(container)) {
    if (element.parentNode)
      _fullscreenModalPortals.set(element, {
        parent: element.parentNode,
        next: element.nextSibling,
      });
    container.appendChild(element);
  }
  if (_fullscreenModalPortals.size && !_portalFullscreenListenerInstalled) {
    for (const event of FULLSCREEN_CHANGE_EVENTS)
      document.addEventListener(event, onPortalFullscreenChange);
    _portalFullscreenListenerInstalled = true;
  } else if (!_fullscreenModalPortals.size && _portalFullscreenListenerInstalled) {
    for (const event of FULLSCREEN_CHANGE_EVENTS)
      document.removeEventListener(event, onPortalFullscreenChange);
    _portalFullscreenListenerInstalled = false;
  }
}

const LEGACY_INERT_FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

let _topModalId: OverlayId | null = null;
let _legacyInertGuardInstalled = false;

function topModalElement(): HTMLElement | null {
  return _topModalId ? getUiElement(_topModalId) : null;
}

function focusTopModal(): void {
  const overlay = topModalElement();
  if (!overlay) return;
  const focusTarget = [
    ...overlay.querySelectorAll<HTMLElement>(LEGACY_INERT_FOCUSABLE_SELECTOR),
  ].find((candidate) => {
    if (candidate.hidden || candidate.tabIndex < 0) return false;
    if ('disabled' in candidate && candidate.disabled === true) return false;
    if (candidate.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
    for (let current: HTMLElement | null = candidate; current; current = current.parentElement) {
      const style = getComputedStyle(current);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      if (current === overlay) break;
    }
    return true;
  });
  if (focusTarget) {
    focusTarget.focus({ preventScroll: true });
    return;
  }
  if (!overlay.hasAttribute('tabindex')) overlay.setAttribute('tabindex', '-1');
  overlay.focus({ preventScroll: true });
}

function installLegacyInertInteractionGuard(): void {
  if (_legacyInertGuardInstalled) return;
  _legacyInertGuardInstalled = true;

  document.addEventListener(
    'focusin',
    (event) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('[inert]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      focusTopModal();
    },
    true,
  );
  for (const eventName of ['pointerdown', 'click'] as const) {
    document.addEventListener(
      eventName,
      (event) => {
        const target = event.target;
        if (!(target instanceof Element) || !target.closest('[inert]')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      true,
    );
  }
}

/** @internal Test-only helper to reset stack between cases. */
export function __resetModalStackForTests(): void {
  for (const finish of [..._overlayExits.values()]) finish();
  for (const finish of _backSurfaceTransitions.values()) finish();
  _modalStack.length = 0;
  _paintOrder = [];
  _topModalId = null;
  for (const element of _fullscreenModalPortals.keys()) restoreFullscreenModal(element);
  for (const event of FULLSCREEN_CHANGE_EVENTS)
    document.removeEventListener(event, onPortalFullscreenChange);
  _portalFullscreenListenerInstalled = false;
  for (const element of _overlayInertElements)
    setElementInertForOwner(element, OVERLAY_INERT_OWNER, false);
  _overlayInertElements.clear();
}

function promoteOverlayToTop(id: OverlayId | undefined): void {
  if (!id) return;
  const overlay = OVERLAYS.find((x) => x.id === id);
  if (!overlay || !isShown(overlay)) return;

  const index = _modalStack.indexOf(id);
  if (index !== -1) _modalStack.splice(index, 1);
  _modalStack.push(id);
}

/**
 * The paint order after a stack change, bottom to top. Open windows keep the
 * stack's order. A window still playing its exit keeps the place it was
 * painted in until the exit settles: above the window it was shown over, so
 * its exit is not painted under a window that stays open, and below a window
 * that stays open above it. A window shown since the last change, or raised
 * past another open window, goes on top, above every exit. The windows share
 * the CSS z-index, and at an equal z-index the later one in the markup paints
 * on top, so each takes its layer from this order. With nothing closing this
 * is the modal stack itself.
 */
function nextPaintOrder(): OverlayId[] {
  const order: OverlayId[] = [];
  let kept = 0;
  for (const id of _paintOrder) {
    if (_modalStack[kept] === id) {
      order.push(id);
      kept += 1;
    } else if (!_modalStack.includes(id)) {
      const element = getUiElement(id);
      if (element && isClosingOverlay(element)) order.push(id);
    }
  }
  return [...order, ..._modalStack.slice(kept)];
}

function applyCenteredOverlayZIndexes(): void {
  _paintOrder = nextPaintOrder();
  for (const o of OVERLAYS) {
    if (o.fullscreen) continue;
    const el = getUiElement(o.id);
    if (!el) continue;

    const layer = _paintOrder.indexOf(o.id);
    if (layer === -1) {
      el.style.removeProperty('z-index');
      continue;
    }

    el.style.zIndex = String(CENTERED_OVERLAY_Z_INDEX_BASE + layer * CENTERED_OVERLAY_Z_INDEX_STEP);
  }
}

function syncModalStack(preferredTopOverlayId?: OverlayId): void {
  // 1. Drop modals that are no longer shown (preserves order of survivors).
  for (let i = _modalStack.length - 1; i >= 0; i--) {
    const o = OVERLAYS.find((x) => x.id === _modalStack[i]);
    if (!o || !isShown(o)) _modalStack.splice(i, 1);
  }

  // 2. Append modals that have just become shown, in OVERLAYS declaration
  //    order (only matters when multiple appear on the same tick).
  for (const o of OVERLAYS) {
    if (isShown(o) && !_modalStack.includes(o.id)) _modalStack.push(o.id);
  }

  // Synchronous open paths know which overlay was just opened. Promote it
  // after catch-up scanning so observer timing cannot invert two dialogs.
  promoteOverlayToTop(preferredTopOverlayId);

  // Centered dialogs are confirmations/alerts, so they must remain the
  // interactive layer even if a fullscreen overlay re-syncs after them.
  const top =
    [..._modalStack].reverse().find((id) => {
      const overlay = OVERLAYS.find((x) => x.id === id);
      return overlay && !overlay.fullscreen;
    }) ?? (_modalStack.length > 0 ? _modalStack[_modalStack.length - 1] : null);
  _topModalId = top;

  applyCenteredOverlayZIndexes();
  syncFullscreenModalPortal(top);

  const nextInert = new Set<HTMLElement>();
  const topElement = top ? getUiElement(top) : null;
  // A fullscreen subtree can contain the active overlay. Keep its ancestor
  // path available while covering siblings at each level of that path.
  if (topElement) {
    let parent: HTMLElement | null = document.body;
    while (parent && parent !== topElement) {
      let nextParent: HTMLElement | null = null;
      for (const child of Array.from(parent.children)) {
        if (!(child instanceof HTMLElement)) continue;
        if (child === topElement || child.contains(topElement)) nextParent = child;
        else if (child.id !== SESSION_RESET_OVERLAY_ID) nextInert.add(child);
      }
      parent = nextParent;
    }
  }
  for (const element of _overlayInertElements) {
    if (!nextInert.has(element)) setElementInertForOwner(element, OVERLAY_INERT_OWNER, false);
  }
  _overlayInertElements.clear();
  for (const element of nextInert) {
    setElementInertForOwner(element, OVERLAY_INERT_OWNER, true);
    _overlayInertElements.add(element);
  }
  for (const overlay of OVERLAYS) {
    const element = getUiElement(overlay.id);
    if (element && !element.closest('[inert]')) {
      element.setAttribute('aria-hidden', String(!isShown(overlay)));
    }
  }
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLElement && activeElement.closest('[inert]')) focusTopModal();
  notifyOverlayStackChange();
}

export function syncOverlayState(preferredTopOverlayId?: OverlayId): void {
  updateOverlayOpenClass();
  syncModalStack(preferredTopOverlayId);
  if (preferredTopOverlayId) {
    const overlay = getUiElement(preferredTopOverlayId);
    const definition = OVERLAYS.find((candidate) => candidate.id === preferredTopOverlayId);
    if (overlay && definition && overlay.classList.contains(definition.cls)) {
      // Opening a previously hidden surface can change both its scroll owner
      // and its measured height. Scope the reveal so background tabs/dialogs
      // stay quiet while overflowing content advertises itself once.
      bus.emit('ui:scrollbar-reveal', overlay);
    }
  }
}

/** Run `listener` after every modal stack change. Returns an unsubscribe. */
export function onOverlayStackChange(listener: () => void): () => void {
  _overlayStackListeners.add(listener);
  return () => {
    _overlayStackListeners.delete(listener);
  };
}

/** Run `listener` when a window opens that is not open now. Returns an unsubscribe. */
export function onNextWindowOpen(listener: () => void): () => void {
  const openNow = new Set(_modalStack);
  return onOverlayStackChange(() => {
    if (_modalStack.some((id) => !openNow.has(id))) listener();
  });
}

// ─── Closing windows ─────────────────────────────────────────────
// A dialog overlay enters with CSS keyframes when its shown class goes on and
// is display: none without it. Its exit plays that entrance in reverse under
// CLOSING_OVERLAY_CLASS. A close swaps the classes with startOverlayExit(),
// writes aria-hidden and syncs the stack as it always did, so the window is
// closed for input, focus and Back at once, and then starts the exit with
// trackOverlayExit(). The closing-surface ledger above owns the wait, so a
// Back guard re-arms only after the exit.

const _overlayExits = new Map<HTMLElement, () => void>();

/**
 * Drop a dialog overlay's shown class (`show`) and, if it was shown, mark it
 * closing so it stays displayed for its exit. A window whose entrance still
 * plays is not marked and hides at once, as before it had an exit: the exit
 * starts from the fully shown window, not from where the entrance got to, so
 * it would jump in before it faded. Returns whether it was shown. The close
 * path then writes aria-hidden, syncs the stack and calls trackOverlayExit(),
 * which settles at once for a window that was not marked.
 */
export function startOverlayExit(overlay: HTMLElement): boolean {
  if (!overlay.classList.contains('show')) return false;
  // An exit left over from an earlier close ends before this one starts.
  finishOverlayExit(overlay);
  // The overlay's own entrance (dialogBackdropIn) is the longer one. Reading
  // the animations commits a shown class added in this task, so a window
  // never painted shown counts as entering too.
  const entering =
    overlay
      .getAnimations?.()
      .some(
        (animation) =>
          'animationName' in animation && (animation.playState === 'running' || animation.pending),
      ) ?? false;
  overlay.classList.remove('show');
  if (!entering) overlay.classList.add(CLOSING_OVERLAY_CLASS);
  return true;
}

/**
 * Play the exit of an overlay startOverlayExit() marked closing: wait for its
 * own CSS animation, then drop the closing class, sync the stack (its layer
 * and a fullscreen portal go back) and call `onSettled`, once. With no exit
 * to play (reduced motion, a stylesheet without one) all of that happens
 * before this returns.
 */
export function trackOverlayExit(overlay: HTMLElement, onSettled?: () => void): void {
  // Not closing, or this exit is tracked already: nothing more to wait for.
  if (!isClosingOverlay(overlay) || _overlayExits.has(overlay)) {
    onSettled?.();
    return;
  }
  let settled = false;
  const finish = trackClosingCssAnimation(overlay, () => {
    settled = true;
    _overlayExits.delete(overlay);
    overlay.classList.remove(CLOSING_OVERLAY_CLASS);
    try {
      syncOverlayState();
    } finally {
      onSettled?.();
    }
  });
  if (!settled) _overlayExits.set(overlay, finish);
}

/**
 * End an overlay's exit at once before it shows again. The hidden state is
 * committed here, so the next shown class starts the entrance from its first
 * frame and nothing inside eases from the exit's styles.
 */
export function finishOverlayExit(overlay: HTMLElement): void {
  const finish = _overlayExits.get(overlay);
  if (finish) {
    finish();
  } else if (isClosingOverlay(overlay)) {
    // Marked closing by a close that has not started its exit yet.
    overlay.classList.remove(CLOSING_OVERLAY_CLASS);
    syncOverlayState();
  } else {
    return;
  }
  void overlay.offsetWidth;
}

// ─── History Back ────────────────────────────────────────────────
// Back closes the topmost window first, as in a native app. Each window's
// owner decides what Back does there: close, step back, or keep a window
// that needs an explicit answer. A layer inside a window, such as a
// disclosure, gets the first chance. A Back that no window uses falls through
// to the session guard or the browser. Escape is Back from the keyboard: one
// page listener offers it to the same window (owner decision 2026-10-28).

const WINDOW_BACK_EVENT = 'mxqr:window-back';
const WINDOW_BACK_LAYER_ATTRIBUTE = 'data-window-back';
interface WindowBackResult {
  handled: boolean;
  settled: Promise<void>;
}
// The setup screens are the page itself outside a room, not a window over it.
const BASE_SCREEN_ID: OverlayId = 'setup-overlay';

/**
 * Handle history Back while `element`, a window or a layer inside one, is on
 * top. `handler` returns whether it used the Back. A handler that throws
 * still uses it, so a failing window never lets Back leave the page.
 */
export function onWindowBack(
  element: HTMLElement,
  handler: () => boolean,
  signal?: AbortSignal,
): void {
  installWindowEscape();
  element.setAttribute(WINDOW_BACK_LAYER_ATTRIBUTE, '');
  element.addEventListener(
    WINDOW_BACK_EVENT,
    (event) => {
      try {
        if (handler()) event.preventDefault();
      } catch (e) {
        event.preventDefault();
        log.warn('[DOM] Window Back handler failed:', e);
      }
    },
    signal ? { signal } : undefined,
  );
}

/** The video player while it fills the screen, natively or with the iOS shell. */
function fullscreenVideoElement(): HTMLElement | null {
  const wrapper = document.querySelector<HTMLElement>('.video-wrapper');
  if (!wrapper) return null;
  if (wrapper.classList.contains('fake-fullscreen')) return wrapper;
  const fullscreen = getFullscreenElement();
  return fullscreen && (fullscreen === wrapper || wrapper.contains(fullscreen)) ? wrapper : null;
}

/**
 * Whether the video fills the screen, natively or with the iOS shell. A
 * fullscreen element outside the player (the screensaver's document) is not.
 */
export function isVideoFillingScreen(): boolean {
  return fullscreenVideoElement() !== null;
}

function topWindowElement(): HTMLElement | null {
  const top = _topModalId && _topModalId !== BASE_SCREEN_ID ? getUiElement(_topModalId) : null;
  return (
    top ??
    fullscreenVideoElement() ??
    // The chat drawer is a modal sheet only on narrow layouts.
    document.querySelector<HTMLElement>('#chat-drawer.open[aria-modal="true"]')
  );
}

/** Whether a window that history Back should reach first is open. */
export function hasOpenWindow(): boolean {
  return topWindowElement() !== null;
}

/**
 * Re-derive the stack after a lock outside it, such as an abandoned session
 * reset, releases the page, or after the demo's curtain has covered the change
 * to its window. A window that opened under that lock could not
 * take focus then, or only parked it on its own container, so move focus
 * into it unless a control inside already holds it.
 */
export function syncOverlayStateAfterExternalLock(): void {
  syncOverlayState();
  const top = _topModalId && _topModalId !== BASE_SCREEN_ID ? topModalElement() : null;
  const active = document.activeElement;
  if (top && (active === top || !top.contains(active))) focusTopModal();
}

/**
 * After a surface that covered the whole page closed, give focus back to what
 * opened it. The app can be on another tab by then, where the opener is off the
 * screen: the open tab's button in the bottom navigation takes focus, or, where
 * a layout has no such button, the open tab itself. Focus a dialog took stays
 * there.
 */
export function restorePageFocus(opener: HTMLElement | null): void {
  syncOverlayState();
  if (!isFocusLost()) return;
  const target = [opener, document.querySelector<HTMLElement>('.bottom-nav .nav-item.active')].find(
    (control) => isAvailableFocusTarget(control) && control.getClientRects().length > 0,
  );
  (target ?? document.querySelector<HTMLElement>('.tab-content.active'))?.focus({
    preventScroll: true,
  });
}

const _focusedWhenDisabled = new WeakSet<HTMLButtonElement>();

/**
 * Disables a button while its press works, or enables it again. Browsers take
 * the focus off a button they disable, so one that had it gets it back when it
 * can be pressed again, unless something else took the focus meanwhile.
 */
export function setDisabledKeepingFocus(button: HTMLButtonElement, disabled: boolean): void {
  if (disabled && !button.disabled && document.activeElement === button) {
    _focusedWhenDisabled.add(button);
    document.addEventListener('focusin', () => _focusedWhenDisabled.delete(button), {
      capture: true,
      once: true,
    });
  }
  button.disabled = disabled;
  if (disabled || !_focusedWhenDisabled.delete(button)) return;
  const active = document.activeElement;
  if (active === null || active === document.body) button.focus({ preventScroll: true });
}

/** Offer Back to `root`'s layers, the topmost first, then to `root` itself. */
function dispatchWindowBack(root: HTMLElement): boolean {
  // Later layers in document order sit above earlier ones.
  const layers = Array.from(
    root.querySelectorAll<HTMLElement>(`[${WINDOW_BACK_LAYER_ATTRIBUTE}]`),
  ).reverse();
  for (const target of [...layers, root]) {
    const event = new Event(WINDOW_BACK_EVENT, { cancelable: true });
    _backDispatchDepth += 1;
    try {
      target.dispatchEvent(event);
    } finally {
      _backDispatchDepth -= 1;
    }
    if (event.defaultPrevented) return true;
  }
  return false;
}

/** Offer Back to one window, preserving that owner's actual closing boundary. */
export function offerBackToTopWindow(): WindowBackResult {
  syncModalStack();
  const root = topWindowElement();
  if (!root) return { handled: false, settled: whenBackSurfaceSettled() };
  const handled = dispatchWindowBack(root);
  return { handled, settled: whenBackSurfaceSettled() };
}

/**
 * Escape is history Back from the keyboard (owner decision 2026-10-28). Offer
 * it to the window Back would reach, through the same layers and handlers, so
 * a window closes, steps back or stays exactly as it does on Back. Returns
 * whether that window used the key. Unlike an unused Back, an unused Escape
 * does not go on to the session guard's leave confirmation.
 */
function offerEscapeToTopWindow(): boolean {
  syncModalStack();
  const root = topWindowElement();
  return root ? dispatchWindowBack(root) : false;
}

let _windowEscapeInstalled = false;

/**
 * The one Escape listener for every window, installed with the first Back
 * handler. Focus can rest anywhere when the key is pressed: on the page body
 * after a press on a backdrop, where a listener on the window itself never
 * hears it, as well as inside the window. It listens on `window`, so every
 * listener on the document and on the focused control runs first, and it
 * takes only an Escape none of them used: a control inside a window, such as
 * the chat command autocomplete, keeps its own Escape. One Escape reaches one
 * window, once.
 */
function installWindowEscape(): void {
  if (_windowEscapeInstalled) return;
  _windowEscapeInstalled = true;
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (event.isComposing || event.keyCode === 229) return;
    if (offerEscapeToTopWindow()) event.preventDefault();
  });
}

// ─── Observer (single watcher, both effects) ─────────────────────

let _overlayObserver: MutationObserver | null = null;

/**
 * Watch every overlay in {@link OVERLAYS} for class changes and run both
 * the `body.overlay-open` toggle and the modal stack sync on each tick.
 * One MutationObserver, one observe() call per overlay.
 *
 * Idempotent — disconnects any prior observer, so test harnesses that
 * reinit the page can safely re-run setup without leaking observers.
 */
export function initOverlayObservers(): void {
  if (_overlayObserver) {
    _overlayObserver.disconnect();
    _overlayObserver = null;
  }

  try {
    installLegacyInertInteractionGuard();
    _overlayObserver = new MutationObserver(() => {
      syncOverlayState();
    });
    for (const o of OVERLAYS) {
      const el = getUiElement(o.id);
      if (el) _overlayObserver.observe(el, { attributes: true, attributeFilter: ['class'] });
    }
  } catch (e) {
    log.debug('[DOM] Overlay observer init error:', e);
  }

  syncOverlayState();
}

const _ESCAPE_HTML_RE = /[&<>"']/;
const _ESCAPE_HTML_RE_G = /[&<>"']/g;
const _ESCAPE_HTML_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (!_ESCAPE_HTML_RE.test(str)) return str;
  return str.replace(_ESCAPE_HTML_RE_G, (ch) => _ESCAPE_HTML_MAP[ch] || ch);
}

export const escapeAttr = escapeHtml;

// ─── contentEditable Placeholder Normalization ───────────────────

/**
 * contentEditable leaves a stray <br> after you type then delete everything,
 * so the element is no longer :empty and the CSS placeholder
 * (:empty::before) never comes back. Normalize to truly empty so it
 * reappears. Skips during IME composition so in-progress Hangul/CJK isn't
 * clobbered (programmatic innerHTML writes don't refire 'input').
 *
 * Call from an 'input' event handler of any placeholder-bearing
 * contentEditable (chat input, YouTube URL input, dialog inputs).
 */
export function normalizeEmptyContentEditable(el: HTMLElement, e: Event): void {
  if (!(e as InputEvent).isComposing && el.textContent === '' && el.innerHTML !== '') {
    el.innerHTML = '';
  }
}

/**
 * Keeps a plain-text contentEditable plain. Bold, italic and the like (Ctrl+B)
 * would show in the field but never in what it sends or saves. The writing
 * direction is no text style, so its commands stay.
 */
export function refuseTextFormatting(el: HTMLElement, signal?: AbortSignal): void {
  el.addEventListener(
    'beforeinput',
    (e) => {
      if (/^format(?!Set\w+TextDirection$)/.test(e.inputType)) e.preventDefault();
    },
    { signal },
  );
}

/**
 * Whether an input event proves that no composition is open, even when one
 * ended without a compositionend, as Chromium ends one whose text is removed
 * with focus kept (the clear button). A composition's own events carry
 * insertCompositionText or deleteCompositionText (Chromium) and
 * insertFromComposition or deleteByComposition (WebKit).
 */
export function isInputOutsideComposition(e: Event): boolean {
  const { isComposing, inputType } = e as InputEvent;
  return !isComposing && !(inputType ?? '').includes('Composition');
}

/** Pasted or dropped text for a one-line field: a line break between words
 *  becomes a space, and one at either end is dropped. */
export function toSingleLineText(text: string): string {
  return text.replace(/^[\r\n]+|[\r\n]+$/g, '').replace(/[\r\n]+/g, ' ');
}

/**
 * Puts what `read` takes from a drop into a one-value contenteditable in
 * place of what it held, as one plain-text edit. Without it the browser
 * inserts the dragged element, so a link leaves its title and a picture
 * nothing to read. A drag of the field's own text stays the browser's move.
 */
export function bindPlainTextDrop(
  field: HTMLElement,
  read: (data: DataTransfer) => string,
  options: AddEventListenerOptions = {},
): void {
  let ownDrag = false;
  field.addEventListener('dragstart', () => (ownDrag = true), options);
  field.addEventListener('dragend', () => (ownDrag = false), options);
  field.addEventListener(
    'dragover',
    (e) => {
      // A linked picture also carries a file, which the page-wide file drop
      // refuses while a window is open.
      if (ownDrag || !e.dataTransfer?.types.includes('text/uri-list')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    options,
  );
  field.addEventListener(
    'drop',
    (e) => {
      if (ownDrag) {
        ownDrag = false;
        return;
      }
      if (!e.dataTransfer) return;
      e.preventDefault();
      const text = read(e.dataTransfer);
      if (!text) return;
      field.focus({ preventScroll: true });
      window.getSelection()?.selectAllChildren(field);
      document.execCommand('insertText', false, text);
    },
    options,
  );
}

// ─── Marquee Title ───────────────────────────────────────────────

let _currentMarqueeText: string | null = null;
let _marqueeResizeListenerAdded = false;

function applyMarquee(el: HTMLElement): void {
  el.classList.remove('marquee');
  el.style.animation = 'none';
  el.style.removeProperty('--marquee-offset');
  el.style.removeProperty('--marquee-duration');

  requestAnimationFrame(() => measureMarquee(el));
}

/** Fit the marquee to the title's current width. One that already fits keeps moving. */
function measureMarquee(el: HTMLElement): void {
  const parent = el.parentElement;
  if (!parent) return;

  const overflowWidth = el.scrollWidth - parent.clientWidth;
  // Without motion the cut title stands still, so hovering completes it.
  if (overflowWidth > 0 && _currentMarqueeText && prefersReducedMotion()) {
    el.title = _currentMarqueeText;
  } else {
    el.removeAttribute('title');
  }

  if (overflowWidth <= 0) {
    el.classList.remove('marquee');
    el.style.removeProperty('--marquee-offset');
    el.style.removeProperty('--marquee-duration');
    el.style.removeProperty('animation');
    return;
  }

  const targetOffset =
    getComputedStyle(parent).direction === 'rtl' ? overflowWidth : -overflowWidth;
  const offset = `${targetOffset}px`;
  if (
    el.classList.contains('marquee') &&
    el.style.getPropertyValue('--marquee-offset') === offset
  ) {
    return;
  }
  el.classList.add('marquee');
  el.style.setProperty('--marquee-offset', offset);

  const speed = 40;
  const travelDuration = Math.abs(targetOffset) / speed;
  const totalDuration = travelDuration * 2 + 4;
  el.style.setProperty('--marquee-duration', `${totalDuration}s`);
  el.style.animation = '';
}

/**
 * Measure the title again once its panel is shown: a title set, or a window
 * resized, while another tab hid the panel was measured at no width at all.
 */
export function refreshTitleMarquee(): void {
  const el = _currentMarqueeText ? getUiElement('track-title') : null;
  if (el) measureMarquee(el);
}

function onMarqueeResize(): void {
  setManagedTimer(
    'marquee-resize',
    () => {
      if (!_currentMarqueeText) return;
      const el = getUiElement('track-title');
      if (!el) return;
      applyMarquee(el);
    },
    250,
  );
}

export function updateTitleWithMarquee(text: string): void {
  const el = getUiElement('track-title');
  if (!el) return;

  // Skip if text hasn't changed — prevents marquee animation restart flicker
  if (text === _currentMarqueeText && el.innerText === text) return;

  _currentMarqueeText = text;
  el.innerText = text;
  el.removeAttribute('data-text');
  applyMarquee(el);

  if (!_marqueeResizeListenerAdded) {
    _marqueeResizeListenerAdded = true;
    window.addEventListener('resize', onMarqueeResize);
    window
      .matchMedia?.('(prefers-reduced-motion: reduce)')
      ?.addEventListener?.('change', refreshTitleMarquee);
  }
}

// ─── Clipboard ───────────────────────────────────────────────────

function copyTextWithDom(text: string): boolean {
  if (!document.body || typeof document.execCommand !== 'function') return false;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  const textarea = document.createElement('textarea');
  try {
    textarea.value = text;
    textarea.readOnly = true;
    textarea.setAttribute('aria-hidden', 'true');
    textarea.style.cssText =
      'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (active?.isConnected) active.focus({ preventScroll: true });
    // Putting a range back into an editor moves focus there, away from the
    // button just pressed, unless the editor is what had focus.
    const node = range?.startContainer;
    const editor = (node instanceof Element ? node : node?.parentElement)?.closest(
      '[contenteditable]:not([contenteditable="false"])',
    );
    if (range && selection && (!editor || editor === active)) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  // iOS WebKit can reject Async Clipboard after a long touch has exhausted its
  // transient activation. Complete the DOM copy while the trusted pointer/key
  // event is still on the stack, before crossing any Promise boundary.
  if (copyTextWithDom(text)) return true;

  if (navigator.clipboard?.writeText) {
    try {
      // Invocation happens synchronously; only completion crosses the await.
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      log.warn('[Clipboard] Async API failed:', error);
    }
  }

  return false;
}

/**
 * Copy without creating or focusing a temporary form control.
 *
 * Chat uses this path from a trusted click/key event because focusing the
 * legacy textarea can make iOS resize the visual viewport and chat drawer.
 * Do not fall back after a rejected Clipboard API promise: touching
 * Selection/focus would reintroduce the UI instability this path exists to
 * avoid. A lost user activation is not the reason: WebKit rejects a refused
 * write at once, inside the event, and Chromium rejects in a later task but
 * keeps the activation for about 5 s.
 */
export async function copyTextToClipboardWithoutFocus(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) return false;
  try {
    // Invocation remains synchronous with the trusted click/key event. Only
    // completion crosses the await boundary.
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    log.warn('[Clipboard] Focus-safe API failed:', error);
    return false;
  }
}
