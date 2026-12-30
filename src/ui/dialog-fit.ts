/**
 * MUSIXQUARE — Windows on a small screen
 *
 * A window keeps its full size for as long as the screen has room for all of
 * it. On a lower screen it first comes closer to the top and bottom. Where
 * that is not enough it goes to the edges themselves: its rounded corners and
 * its pills turn into rectangles, and its buttons run down to the bottom and
 * out to both sides without a gap. From there on the space inside it and its
 * buttons give up height together, by what is missing and no more, so that
 * nothing jumps while a browser window gets lower. Only a window at its
 * smallest makes its text or list scroll sooner. A narrow screen gives a
 * window its two sides in the same way (owner decisions 2026-12-30).
 *
 * css/style.css draws all of this from the values set here:
 * `--dialog-edge-gap`, 24px to 12px, `--dialog-dock-x` and `--dialog-dock-y`,
 * 0 for the card and 1 for the edges of the screen, and `--dialog-squeeze`,
 * 0px at full size to 100px at the smallest.
 */

import { onOverlayStackChange, openCenteredWindows } from './dom.ts';
import { prefersReducedMotion } from './scroll-motion.ts';

const EDGE_GAP_PROPERTY = '--dialog-edge-gap';
const FULL_EDGE_GAP = 24;
const SMALLEST_EDGE_GAP = 12;
const SQUEEZE_PROPERTY = '--dialog-squeeze';
const SMALLEST_SQUEEZE = 100;
/** Between the card and the top and bottom of the screen: the height of the card. */
const REST_PROPERTY = '--dialog-rest';
/**
 * The full height of the language window. A longer text scrolls on any screen,
 * so a window with one counts as this high: its buttons stay whole until the
 * part of the text in view would get smaller than the language list.
 */
const TALLEST_WINDOW_PX = 500;
/** The same window without the space under its buttons. */
const TALLEST_DOCKED_WINDOW_PX = 470;
/** A narrower screen gives a window both of its sides. */
const NARROW_SCREEN_PX = 360;
/** Up to this width a window from the top to the bottom leaves no strips beside it. */
const STRIPLESS_SCREEN_PX = 480;
const DOCK_MOTION_MS = 340;
const DOCK_EASING = 'cubic-bezier(0.65, 0, 0.35, 1)';
/** The parts of a window that scroll, and so take less height than they need. */
const SCROLLING_PARTS = '[data-custom-scroll], .dialog-choice-list';
const ACTION_ROWS = '.adaptive-action-group, .account-dialog-login-actions';
/** A line under the buttons of a card. At the edges it stands over them. */
const LINES_UNDER_ACTIONS = '.language-translate-link, .account-legal-links, .dialog-link-action';

type Axis = 'x' | 'y';
const DOCK_PROPERTIES = { x: '--dialog-dock-x', y: '--dialog-dock-y' } as const;
const AXES: readonly Axis[] = ['x', 'y'];

interface Fit extends Readonly<Record<Axis, number>> {
  readonly edgeGap: number;
  readonly squeeze: number;
  /** The height of the card. */
  readonly rest: number;
}

/** The way of one pair of edges, 0 for the card and 1 for the screen's. */
interface Way {
  at: number;
  from: number;
  to: number;
  since: number | null;
}

interface Shape extends Record<Axis, Way> {
  rest: number;
  /** The animation frame of the next step, 0 for a window that stands still. */
  frame: number;
  /** What moves the buttons and the line under them to their new places. */
  swap: Animation[];
}

const _shapes = new WeakMap<HTMLElement, Shape>();

function windowPanel(overlay: HTMLElement): HTMLElement | null {
  return overlay.querySelector<HTMLElement>('.dialog');
}

const px = (value: number) => `${Math.round(value * 100) / 100}px`;

function setSize(overlay: HTMLElement, edgeGap: number, squeeze: number): void {
  overlay.style.setProperty(EDGE_GAP_PROPERTY, px(edgeGap));
  overlay.style.setProperty(SQUEEZE_PROPERTY, px(squeeze));
}

function setDock(overlay: HTMLElement, x: number, y: number): void {
  overlay.classList.toggle('is-docked', x > 0 || y > 0);
  overlay.style.setProperty(DOCK_PROPERTIES.x, String(Math.round(x * 1e4) / 1e4));
  overlay.style.setProperty(DOCK_PROPERTIES.y, String(Math.round(y * 1e4) / 1e4));
}

/** Show the window where it is on its way. */
function draw(overlay: HTMLElement, { x, y, rest }: Shape): void {
  setDock(overlay, x.at, y.at);
  // Anywhere else its own text gives a window its height, or the screen does.
  overlay.style.setProperty(REST_PROPERTY, y.at > 0 && y.at < 1 ? `${rest}px` : '0px');
}

function sizeOf(overlay: HTMLElement): string {
  const { style } = overlay;
  return [EDGE_GAP_PROPERTY, SQUEEZE_PROPERTY, REST_PROPERTY, DOCK_PROPERTIES.x, DOCK_PROPERTIES.y]
    .map((name) => style.getPropertyValue(name))
    .join(' ');
}

/** The height the window needs, as it is sized now, to show all of itself. */
function neededHeight(panel: HTMLElement): number {
  let height = panel.offsetHeight + panel.scrollHeight - panel.clientHeight;
  for (const part of panel.querySelectorAll<HTMLElement>(SCROLLING_PARTS)) {
    height += part.scrollHeight - part.clientHeight;
  }
  return height;
}

/** The height the screen has for the window between the two edge gaps. */
function roomFor(overlay: HTMLElement, panel: HTMLElement): number {
  const around = getComputedStyle(overlay);
  const own = getComputedStyle(panel);
  const length = (value: string) => parseFloat(value) || 0;
  return (
    overlay.clientHeight -
    length(around.paddingTop) -
    length(around.paddingBottom) -
    length(own.marginTop) -
    length(own.marginBottom)
  );
}

function shownActions(row: HTMLElement): HTMLElement[] {
  return Array.from(row.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.matches('button, a') && child.offsetHeight > 0,
  );
}

interface ActionRow {
  readonly row: HTMLElement;
  readonly actions: readonly HTMLElement[];
  /** How many lines its buttons take on the card. */
  lines: number;
}

function linesOf(actions: readonly HTMLElement[]): number {
  return new Set(actions.map((action) => action.offsetTop)).size;
}

/**
 * Two attached buttons beside each other are one half each, unless a label
 * needs more. Buttons that have a line each on the card keep it, also where the
 * edges would have room for both in one: on the way one of them would jump. The
 * lowest ones colour the space under a phone's home bar.
 */
function arrangeActions(rows: readonly ActionRow[]): void {
  for (const { row, actions, lines } of rows) {
    row.classList.remove('is-even', 'is-stacked');
    const wanted = linesOf(actions);
    row.classList.add(wanted < lines ? 'is-stacked' : 'is-even');
    if (linesOf(actions) > Math.max(wanted, lines)) row.classList.remove('is-even');
    const lowest = Math.max(...actions.map((action) => action.offsetTop));
    for (const action of actions) {
      action.classList.toggle('is-lowest', action.offsetTop === lowest);
    }
  }
}

function measure(overlay: HTMLElement, panel: HTMLElement): Fit {
  const rows = Array.from(panel.querySelectorAll<HTMLElement>(ACTION_ROWS), (row): ActionRow => ({
    row,
    actions: shownActions(row),
    lines: 0,
  }));
  const dock = (x: number, y: number) => {
    overlay.classList.toggle('is-attached', x + y > 0);
    setDock(overlay, x, y);
    if (x + y > 0) arrangeActions(rows);
  };
  const narrow = overlay.clientWidth < NARROW_SCREEN_PX ? 1 : 0;
  setSize(overlay, FULL_EDGE_GAP, 0);
  dock(narrow, 0);
  for (const row of rows) row.lines = linesOf(row.actions);
  // One pixel to spare: these heights are whole numbers, the real ones are not.
  const tallest = narrow ? TALLEST_DOCKED_WINDOW_PX : TALLEST_WINDOW_PX;
  const wanted = Math.min(neededHeight(panel), tallest) + 1;
  const missing = wanted - roomFor(overlay, panel);
  let edgeGap = FULL_EDGE_GAP;
  let stillMissing = missing;
  if (missing > 0) {
    setSize(overlay, SMALLEST_EDGE_GAP, 0);
    stillMissing = wanted - roomFor(overlay, panel);
    const share = Math.min(1, missing / (missing - stillMissing));
    edgeGap -= (FULL_EDGE_GAP - SMALLEST_EDGE_GAP) * share;
    setSize(overlay, edgeGap, 0);
  }
  const rest = panel.offsetHeight;
  if (stillMissing <= 0) {
    // A window on its way back from the edges, after a phone was turned for
    // instance, has the rows of this card from the start.
    const shape = _shapes.get(overlay);
    const across = Math.max(narrow, Math.ceil(shape?.x.at ?? 0));
    if (shape && across + shape.y.at > narrow) dock(across, 1);
    return { edgeGap, squeeze: 0, rest, x: narrow, y: 0 };
  }

  const x = overlay.clientWidth <= STRIPLESS_SCREEN_PX ? 1 : 0;
  dock(x, 1);
  const needed = neededHeight(panel);
  const short = Math.min(needed, TALLEST_DOCKED_WINDOW_PX) + 1 - roomFor(overlay, panel);
  if (short <= 0) return { edgeGap, squeeze: 0, rest, x, y: 1 };
  setSize(overlay, SMALLEST_EDGE_GAP, SMALLEST_SQUEEZE);
  // Every length shrinks evenly with the value, so two measures give the rest.
  const canGive = needed - neededHeight(panel);
  const squeeze = short < canGive ? (SMALLEST_SQUEEZE * short) / canGive : SMALLEST_SQUEEZE;
  return { edgeGap, squeeze, rest, x, y: 1 };
}

function endSwap(shape: Shape): void {
  for (const running of shape.swap) running.cancel();
  shape.swap = [];
}

/** Lets the line under the buttons and the buttons change places without a jump. */
function changePlaces(panel: HTMLElement, shape: Shape, change: () => void): void {
  const line = Array.from(panel.querySelectorAll<HTMLElement>(LINES_UNDER_ACTIONS)).find(
    (element) => element.offsetHeight > 0,
  );
  if (!line || typeof line.animate !== 'function') {
    change();
    return;
  }
  const actions = Array.from(panel.querySelectorAll<HTMLElement>(ACTION_ROWS)).flatMap(
    shownActions,
  );
  const topOf = (action: HTMLElement) => action.getBoundingClientRect().top;
  const before = actions.map(topOf);
  // A window that turns back on its way goes on from where its buttons are now.
  endSwap(shape);
  change();
  const motion = { duration: DOCK_MOTION_MS, easing: DOCK_EASING };
  shape.swap = [
    line.animate({ opacity: [0, 0, 1] }, motion),
    ...actions.map((action, index) => {
      const moved = before[index]! - topOf(action);
      return action.animate({ transform: [`translateY(${moved}px)`, 'translateY(0)'] }, motion);
    }),
  ];
}

const smooth = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** Take the edges a step on, for as long as one is on its way. */
function move(overlay: HTMLElement, shape: Shape): void {
  cancelAnimationFrame(shape.frame);
  shape.frame = requestAnimationFrame((now) => {
    shape.frame = 0;
    let moving = false;
    for (const axis of AXES) {
      const way = shape[axis];
      if (way.at === way.to) continue;
      way.since ??= now;
      const t = Math.min(1, (now - way.since) / DOCK_MOTION_MS);
      way.at = t < 1 ? way.from + (way.to - way.from) * smooth(t) : way.to;
      moving ||= t < 1;
    }
    draw(overlay, shape);
    if (moving) move(overlay, shape);
    // What changed inside the window on the way was not measured.
    else fitWindow(overlay);
  });
}

function placed(to: number): Way {
  return { at: to, from: to, to, since: null };
}

/** Send a shown window to the edges it belongs at, or put a new one there. */
function shapeWindow(overlay: HTMLElement, panel: HTMLElement, fit: Fit, was: boolean): void {
  const attached = fit.x + fit.y > 0;
  const attach = () => overlay.classList.toggle('is-attached', attached);
  const shape = _shapes.get(overlay);
  if (!shape || prefersReducedMotion()) {
    if (shape) {
      cancelAnimationFrame(shape.frame);
      endSwap(shape);
    }
    const there = { x: placed(fit.x), y: placed(fit.y), rest: fit.rest, frame: 0, swap: [] };
    _shapes.set(overlay, there);
    attach();
    draw(overlay, there);
    return;
  }
  shape.rest = fit.rest;
  draw(overlay, shape);
  const turned = AXES.filter((axis) => shape[axis].to !== fit[axis]);
  if (was === attached) {
    attach();
  } else {
    overlay.classList.toggle('is-attached', was);
    changePlaces(panel, shape, attach);
  }
  for (const axis of turned) {
    shape[axis] = { at: shape[axis].at, from: shape[axis].at, to: fit[axis], since: null };
  }
  if (turned.length > 0) move(overlay, shape);
}

/**
 * Give a shown window the size and shape the screen has for it now. Returns
 * whether they changed.
 */
export function fitWindow(overlay: HTMLElement): boolean {
  const panel = windowPanel(overlay);
  if (!panel) return false;
  const before = sizeOf(overlay);
  const was = overlay.classList.contains('is-attached');
  // Measuring the smallest size can cut off the end of a scrolled text.
  const scrolled = [panel, ...panel.querySelectorAll<HTMLElement>(SCROLLING_PARTS)].map((part) => ({
    part,
    top: part.scrollTop,
  }));
  panel.style.minHeight = '0';
  const fit = measure(overlay, panel);
  panel.style.removeProperty('min-height');
  setSize(overlay, fit.edgeGap, fit.squeeze);
  shapeWindow(overlay, panel, fit, was);
  for (const { part, top } of scrolled) {
    if (part.scrollTop !== top) part.scrollTop = top;
  }
  return sizeOf(overlay) !== before;
}

/** Keep a shown window's size right while the screen or its content changes. */
function watchWindow(overlay: HTMLElement): () => void {
  const panel = windowPanel(overlay);
  if (!panel || typeof ResizeObserver !== 'function') return () => {};
  let watching = 0;
  let fitting = 0;
  let screen = '';
  const isOnItsWay = () => Boolean(_shapes.get(overlay)?.frame);
  const watch = () => {
    observer.observe(overlay);
    observer.observe(panel);
  };
  const fit = () => {
    if (!fitWindow(overlay)) return;
    // The change is this file's own. A report of it in the same frame would be
    // the browser's "ResizeObserver loop" error, so the watch starts again on
    // the next frame, and its first report finds the size right.
    observer.disconnect();
    cancelAnimationFrame(watching);
    watching = requestAnimationFrame(watch);
  };
  const fitOnNextFrame = () => {
    // A window on its way is measured again when it arrives.
    if (isOnItsWay()) return;
    cancelAnimationFrame(fitting);
    fitting = requestAnimationFrame(fit);
  };
  const observer = new ResizeObserver((entries) => {
    if (!entries.some((entry) => entry.target === overlay)) {
      // The window's own text changed its height. Others watch the panel too,
      // and for them a change made here would be such a loop.
      fitOnNextFrame();
      return;
    }
    // The screen, the space a keyboard takes from it, or the first report of a
    // window that just opened: this frame already paints it right. On its way
    // the window changes that space itself.
    const last = screen;
    screen = `${overlay.offsetWidth} ${overlay.offsetHeight}`;
    if (screen !== last || !isOnItsWay()) fit();
  });
  // A window as high as the screen keeps its size whatever changes in it.
  const changes = new MutationObserver(fitOnNextFrame);
  changes.observe(panel, {
    attributeFilter: ['hidden'],
    characterData: true,
    childList: true,
    subtree: true,
  });
  // Nor does it when the faces of its text arrive late and need other lines.
  document.fonts?.addEventListener('loadingdone', fitOnNextFrame);
  watch();
  return () => {
    cancelAnimationFrame(watching);
    cancelAnimationFrame(fitting);
    observer.disconnect();
    changes.disconnect();
    document.fonts?.removeEventListener('loadingdone', fitOnNextFrame);
  };
}

const _watched = new Map<HTMLElement, () => void>();

function watchOpenWindows(): void {
  const open = new Set(openCenteredWindows());
  for (const [overlay, stop] of _watched) {
    if (open.has(overlay)) continue;
    // A closing window keeps the size it has until it is gone.
    stop();
    _watched.delete(overlay);
    cancelAnimationFrame(_shapes.get(overlay)?.frame ?? 0);
    _shapes.delete(overlay);
  }
  for (const overlay of open) {
    if (!_watched.has(overlay)) _watched.set(overlay, watchWindow(overlay));
  }
}

export function initDialogFit(): void {
  onOverlayStackChange(watchOpenWindows);
  watchOpenWindows();
}
