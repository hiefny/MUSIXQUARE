/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitWindow, initDialogFit } from '../dialog-fit.ts';
import { __resetModalStackForTests, syncOverlayState } from '../dom.ts';

// jsdom lays nothing out, so a small model stands for css/style.css: the
// screen, the edge gap, the space a card has around its buttons and what the
// window needs at a squeeze. The shipped sheet is measured in
// e2e/window-fit.test.ts.
const screen = { width: 800, height: 1000 };
/** What a card has under and between its buttons, and a rectangle has not. */
const AROUND_BUTTONS = 30;

interface Model {
  /** Everything but the text, at full size and at the smallest. */
  frame: [full: number, smallest: number];
  /** The height of its text or list, which scrolls once the panel is too low. */
  text: number;
  /** The widths its buttons need. A card has 316px for them, the edges 380px. */
  labels?: number[];
}

function px(element: HTMLElement, property: string, fallback: number): number {
  const value = element.style.getPropertyValue(property);
  return value ? parseFloat(value) : fallback;
}

function define(
  element: HTMLElement,
  metrics: Partial<
    Record<
      | 'clientHeight'
      | 'clientWidth'
      | 'offsetHeight'
      | 'offsetTop'
      | 'offsetWidth'
      | 'scrollHeight',
      () => number
    >
  >,
): void {
  for (const [name, get] of Object.entries(metrics)) {
    Object.defineProperty(element, name, { configurable: true, get });
  }
}

function addWindow(model: Model, id = 'dialog-overlay') {
  const overlay = document.createElement('div');
  overlay.id = id;
  const panel = document.createElement('div');
  panel.className = 'dialog';
  const text = document.createElement('div');
  text.setAttribute('data-custom-scroll', '');
  const row = document.createElement('div');
  row.className = 'dialog-actions adaptive-action-group';
  const labels = model.labels ?? [100];
  const buttons = labels.map(() => document.createElement('button'));
  row.append(...buttons);
  panel.append(text, row);
  overlay.append(panel);
  document.body.append(overlay);

  const dock = (axis: 'x' | 'y') => px(overlay, `--dialog-dock-${axis}`, 0);
  const edge = () => px(overlay, '--dialog-edge-gap', 24) * (1 - dock('y'));
  const frame = () => {
    const share = px(overlay, '--dialog-squeeze', 0) / 100;
    const full = model.frame[0] - (model.frame[0] - model.frame[1]) * share;
    return full - AROUND_BUTTONS * Math.max(dock('x'), dock('y'));
  };
  const room = () => screen.height - 2 * edge();
  // A card of 380px, or what a phone has between two gaps of 24px.
  const across = () => {
    const card = Math.min(380, screen.width - 48);
    return card + (screen.width - card) * dock('x');
  };
  const least = () => {
    if (panel.style.minHeight === '0px') return 0;
    const rest = px(overlay, '--dialog-rest', 0);
    return rest + (room() - rest) * dock('y');
  };
  const height = () => Math.min(Math.max(frame() + model.text, least()), room());
  define(overlay, {
    clientHeight: () => screen.height,
    clientWidth: () => screen.width,
    offsetHeight: () => screen.height,
    offsetWidth: () => screen.width,
  });
  define(panel, {
    offsetHeight: () => Math.round(height()),
    clientHeight: () => Math.round(height()),
    scrollHeight: () => Math.round(Math.max(height(), frame())),
  });
  const view = () => Math.max(0, height() - frame());
  define(text, {
    clientHeight: () => Math.round(view()),
    scrollHeight: () => Math.round(Math.max(model.text, view())),
  });
  buttons.forEach((button, index) => {
    const width = (label: number) =>
      row.classList.contains('is-even') ? Math.max(label, (across() / 2) * dock('y')) : label;
    define(button, {
      offsetHeight: () => 56,
      offsetTop: () => {
        const space = across() - 64 * (1 - Math.max(dock('x'), dock('y')));
        const wide = labels.reduce((sum, label) => sum + width(label), 0) > space;
        const stacked = overlay.matches('.is-docked') && row.matches('.is-stacked');
        return wide || stacked ? 56 * index : 0;
      },
    });
  });
  const original = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    if (element !== overlay && element !== panel) return original(element, pseudo);
    const padding = element === overlay ? `${edge()}px` : '0px';
    return {
      paddingTop: padding,
      paddingBottom: padding,
      marginTop: '0px',
      marginBottom: '0px',
    } as CSSStyleDeclaration;
  });
  return { overlay, panel, text, row, buttons, dock, edge, height, view, room };
}

type Shown = ReturnType<typeof addWindow>;
const squeeze = (overlay: HTMLElement) => px(overlay, '--dialog-squeeze', 0);
const shapeOf = ({ overlay, dock }: Shown) => ({
  x: dock('x'),
  y: dock('y'),
  attached: overlay.classList.contains('is-attached'),
  docked: overlay.classList.contains('is-docked'),
});
const CARD = { x: 0, y: 0, attached: false, docked: false };
const DOCKED = { x: 0, y: 1, attached: true, docked: true };

beforeEach(() => {
  screen.width = 800;
  screen.height = 1000;
});

afterEach(() => {
  __resetModalStackForTests();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a window on a small screen', () => {
  // Every window here is new to the script, so it stands where it belongs at
  // once. The way there is tested with the open windows below.
  const fitted = (model: Model) => {
    const shown = addWindow(model);
    fitWindow(shown.overlay);
    return shown;
  };

  it('stays the same card for as long as the screen has room for all of it', () => {
    for (const height of [1000, 480, 400, 349]) {
      screen.height = height;
      const shown = fitted({ frame: [200, 130], text: 100 });
      expect([shown.edge(), squeeze(shown.overlay)], String(height)).toEqual([24, 0]);
      expect(shown.height(), String(height)).toBe(300);
      expect(shapeOf(shown), String(height)).toEqual(CARD);
    }
  });

  it('comes closer to the top and bottom first, still as a whole card', () => {
    // 300px of window: 24px, then 12px at both ends.
    let last = 24;
    for (let height = 348; height >= 325; height -= 1) {
      screen.height = height;
      const shown = fitted({ frame: [200, 130], text: 100 });
      expect(shown.height(), String(height)).toBe(300);
      expect([squeeze(shown.overlay), shapeOf(shown)], String(height)).toEqual([0, CARD]);
      expect(shown.edge(), String(height)).toBeLessThan(last);
      expect(shown.edge(), String(height)).toBeGreaterThanOrEqual(12);
      last = shown.edge();
    }
  });

  it('then fills the height, and gives up only what is missing', () => {
    let last = 0;
    for (let height = 324; height >= 202; height -= 1) {
      screen.height = height;
      const shown = fitted({ frame: [200, 130], text: 100 });
      expect(shapeOf(shown), String(height)).toEqual(DOCKED);
      expect(shown.height(), String(height)).toBe(height);
      // The space around its buttons is free now: 270px are the full size.
      const given = squeeze(shown.overlay);
      if (height >= 271) expect(given, String(height)).toBe(0);
      else expect(given, String(height)).toBeGreaterThan(last);
      expect(given - last, String(height)).toBeLessThan(1.6);
      // All of the text still shows.
      expect(shown.view(), String(height)).toBeGreaterThanOrEqual(99);
      last = given;
    }
  });

  it('scrolls only at its smallest', () => {
    screen.height = 180;
    const shown = fitted({ frame: [200, 130], text: 100 });
    expect([shapeOf(shown), squeeze(shown.overlay)]).toEqual([DOCKED, 100]);
    expect(shown.view()).toBe(80);
  });

  it('gives a window both sides of a narrow screen', () => {
    for (const [width, x] of [
      [360, 0],
      [359, 1],
      [320, 1],
    ] as const) {
      screen.width = width;
      const shown = fitted({ frame: [200, 130], text: 100 });
      const wanted = x ? { x: 1, y: 0, attached: true, docked: true } : CARD;
      expect(shapeOf(shown), String(width)).toEqual(wanted);
      // Its height is that of its content, wherever it stands.
      expect(shown.height(), String(width)).toBe(x ? 270 : 300);
    }
  });

  it('leaves no strips beside a window that fills the height of a phone', () => {
    screen.height = 300;
    for (const [width, x] of [
      [480, 1],
      [481, 0],
    ] as const) {
      screen.width = width;
      const shown = fitted({ frame: [200, 130], text: 100 });
      expect(shapeOf(shown), String(width)).toEqual({ ...DOCKED, x });
    }
  });

  it('counts a long text as the tallest window, which the stylesheet names too', () => {
    const long = { frame: [200, 130], text: 5000 } as Model;
    screen.height = 560;
    let shown = fitted(long);
    expect([shown.edge(), squeeze(shown.overlay), shapeOf(shown)]).toEqual([24, 0, CARD]);
    screen.height = 526;
    shown = fitted(long);
    expect(shown.edge()).toBeLessThan(13);
    expect([squeeze(shown.overlay), shapeOf(shown)]).toEqual([0, CARD]);
    screen.height = 524;
    shown = fitted(long);
    expect([squeeze(shown.overlay), shapeOf(shown)]).toEqual([0, DOCKED]);
    screen.height = 440;
    shown = fitted(long);
    expect(squeeze(shown.overlay)).toBeGreaterThan(30);
    expect(squeeze(shown.overlay)).toBeLessThan(100);

    const css = readFileSync(resolve('css/style.css'), 'utf8');
    expect(css).toContain(
      'max-height: min(calc(500px + 100vh * var(--dialog-dock-y)), var(--dialog-available-height));',
    );
    const own = readFileSync(resolve('src/ui/dialog-fit.ts'), 'utf8');
    expect(own).toContain('const TALLEST_WINDOW_PX = 500;');
    // Less the space a card has under its buttons.
    expect(own).toContain(`const TALLEST_DOCKED_WINDOW_PX = ${500 - 30};`);
  });

  it('halves the attached buttons where their labels leave room for it', () => {
    screen.height = 250;
    const evenRow = (labels: number[]) => {
      const { row, buttons } = fitted({ frame: [200, 130], text: 100, labels });
      const lowest = buttons.map((button) => button.classList.contains('is-lowest'));
      return [row.classList.contains('is-even'), lowest];
    };
    expect(evenRow([120, 90])).toEqual([true, [true, true]]);
    // One longer label keeps its width, and both stay in one row.
    expect(evenRow([200, 90])).toEqual([false, [true, true]]);
    // Labels that never stood side by side have a row each.
    expect(evenRow([250, 240])).toEqual([true, [false, true]]);
  });

  it('keeps the rows of the buttons on their way to the edges', () => {
    // Room for both in one line only at the edges: one would jump there.
    const shown = addWindow({ frame: [200, 130], text: 100, labels: [170, 160] });
    const rows = () => shown.buttons.map((button) => button.offsetTop);
    fitWindow(shown.overlay);
    expect([shapeOf(shown), rows()]).toEqual([CARD, [0, 56]]);
    screen.height = 250;
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    fitWindow(shown.overlay);
    expect([shapeOf(shown), rows()]).toEqual([DOCKED, [0, 56]]);
    // A narrow screen has no card: its buttons take the room they find.
    screen.width = 340;
    fitWindow(shown.overlay);
    expect(rows()).toEqual([0, 0]);
  });

  it('gets its full size back, and says whether anything changed', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const shown = addWindow({ frame: [200, 130], text: 100 });
    fitWindow(shown.overlay);
    expect(fitWindow(shown.overlay)).toBe(false);
    screen.height = 240;
    expect(fitWindow(shown.overlay)).toBe(true);
    expect(fitWindow(shown.overlay)).toBe(false);
    expect(squeeze(shown.overlay)).toBeGreaterThan(0);
    screen.height = 1000;
    expect(fitWindow(shown.overlay)).toBe(true);
    expect([shown.edge(), squeeze(shown.overlay), shapeOf(shown)]).toEqual([24, 0, CARD]);
  });

  it('leaves a scrolled text where the reader had it', () => {
    const shown = addWindow({ frame: [200, 130], text: 5000 });
    // Between the ends of the text at its size now (4699) and at the smallest (4660).
    let top = 4680;
    Object.defineProperty(shown.text, 'scrollTop', {
      configurable: true,
      get: () => (top = Math.min(top, 5000 - shown.view())),
      set: (value: number) => {
        top = value;
      },
    });
    const original = Object.getOwnPropertyDescriptor(shown.text, 'clientHeight')!.get!;
    // The browser cuts the position at the end of the text while it measures.
    Object.defineProperty(shown.text, 'clientHeight', {
      configurable: true,
      get: () => {
        void shown.text.scrollTop;
        return original.call(shown.text) as number;
      },
    });
    screen.height = 440;
    fitWindow(shown.overlay);
    expect(shown.view()).toBeCloseTo(301, 1);
    expect(shown.text.scrollTop).toBe(4680);
  });

  it('leaves an overlay without a window alone', () => {
    const overlay = document.createElement('div');
    expect(fitWindow(overlay)).toBe(false);
    expect(overlay.getAttribute('style')).toBeNull();
  });
});

describe('the windows open now', () => {
  type Callback = (entries: { target: Element }[]) => void;
  let observers: { targets: Set<Element>; report: (...targets: Element[]) => void }[];
  let frames: Map<number, (now: number) => void>;
  let lastFrame: number;

  beforeEach(() => {
    observers = [];
    frames = new Map();
    lastFrame = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        targets = new Set<Element>();
        constructor(private callback: Callback) {
          observers.push({
            targets: this.targets,
            report: (...targets) => this.callback(targets.map((target) => ({ target }))),
          });
        }
        observe(target: Element) {
          this.targets.add(target);
        }
        disconnect() {
          this.targets.clear();
        }
      },
    );
    vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => {
      frames.set(++lastFrame, run);
      return lastFrame;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  });

  let now = 0;
  /** Runs what is due on the next frame, `ms` after the last one. */
  const nextFrame = (ms = 16) => {
    now += ms;
    const due = [...frames.values()];
    frames.clear();
    for (const run of due) run(now);
  };
  const standStill = () => {
    for (let n = 0; n < 200 && frames.size > 0; n += 1) nextFrame();
    expect(frames.size).toBe(0);
  };
  const show = (overlay: HTMLElement) => {
    overlay.classList.add('show');
    syncOverlayState('dialog-overlay');
  };
  /** An open window that has been measured once on a screen this high. */
  const open = (model: Model, height: number) => {
    initDialogFit();
    const shown = addWindow(model);
    screen.height = height;
    show(shown.overlay);
    const observer = observers.at(-1)!;
    observer.report(shown.overlay, shown.panel);
    nextFrame();
    const resize = (to: number) => {
      screen.height = to;
      observer.report(shown.overlay);
    };
    return { ...shown, observer, resize };
  };

  it('stands where it belongs before it is painted for the first time', () => {
    initDialogFit();
    const shown = addWindow({ frame: [200, 130], text: 100 });
    expect(observers).toHaveLength(0);
    screen.height = 240;
    show(shown.overlay);
    const [observer] = observers;
    expect([...observer!.targets]).toEqual([shown.overlay, shown.panel]);
    observer!.report(shown.overlay, shown.panel);
    expect(shapeOf(shown)).toEqual(DOCKED);
    expect(squeeze(shown.overlay)).toBeGreaterThan(0);
    // Its own change must not be reported in the same frame.
    expect(observer!.targets.size).toBe(0);
    nextFrame();
    expect([...observer!.targets]).toEqual([shown.overlay, shown.panel]);
    expect(frames.size).toBe(0);
  });

  it('moves an open window to the edges and back, and never past them', () => {
    const shown = open({ frame: [200, 130], text: 100 }, 1000);
    expect(shapeOf(shown)).toEqual(CARD);
    const heights: number[] = [];
    shown.resize(320);
    // Its buttons are attached from the start, and nothing has moved yet.
    expect(shapeOf(shown)).toEqual({ x: 0, y: 0, attached: true, docked: false });
    expect(shown.edge()).toBe(12);
    let last = 0;
    while (shown.dock('y') < 1) {
      nextFrame();
      expect(shown.dock('y')).toBeGreaterThanOrEqual(last);
      last = shown.dock('y');
      heights.push(shown.height());
    }
    expect(heights.length).toBeGreaterThan(20);
    expect(heights.length).toBeLessThan(25);
    // From the card between its two gaps to the whole height, without a jump.
    expect(heights[0]).toBeCloseTo(296, 0);
    expect(heights.at(-1)).toBe(320);
    heights.reduce((before, after) => {
      expect(Math.abs(after - before)).toBeLessThan(4);
      return after;
    });
    standStill();
    expect(shapeOf(shown)).toEqual(DOCKED);

    shown.resize(1000);
    expect(shapeOf(shown)).toEqual({ x: 0, y: 1, attached: false, docked: true });
    standStill();
    expect(shapeOf(shown)).toEqual(CARD);
    expect([shown.edge(), shown.height()]).toEqual([24, 300]);
  });

  it('turns back on its way without a jump', () => {
    const shown = open({ frame: [200, 130], text: 100 }, 1000);
    shown.resize(300);
    for (let n = 0; n < 12; n += 1) nextFrame();
    const half = shown.dock('y');
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.8);
    shown.resize(1000);
    expect(shown.dock('y')).toBe(half);
    nextFrame();
    expect(Math.abs(shown.dock('y') - half)).toBeLessThan(0.05);
    standStill();
    expect(shapeOf(shown)).toEqual(CARD);
  });

  it.each([
    // A phone is turned upright: its card is 38px narrower than the one before.
    { labels: [150, 140], from: [844, 240], rows: [0, 0], to: [390, 844], card: [0, 56] },
    { labels: [170, 160], from: [844, 240], rows: [0, 56], to: [390, 844], card: [0, 56] },
    { labels: [90, 90], from: [844, 240], rows: [0, 0], to: [390, 844], card: [0, 0] },
    // Half a phone's screen becomes a large one: the wider card has room for both.
    { labels: [150, 140], from: [390, 240], rows: [0, 56], to: [844, 900], card: [0, 0] },
  ])('has the rows of the new card on the whole way back (%o)', (way) => {
    [screen.width, screen.height] = way.from as [number, number];
    const shown = open({ frame: [200, 130], text: 100, labels: way.labels }, screen.height);
    const rows = () => shown.buttons.map((button) => button.offsetTop);
    expect([shown.dock('y'), rows()]).toEqual([1, way.rows]);
    screen.width = way.to[0]!;
    shown.resize(way.to[1]!);
    expect([shown.dock('y'), rows()]).toEqual([1, way.card]);
    while (frames.size > 0) {
      nextFrame();
      expect(rows(), `${shown.dock('y')} of the way left`).toEqual(way.card);
    }
    expect(shapeOf(shown)).toEqual(CARD);
  });

  it('is measured on its way only when the screen changes', () => {
    const shown = open({ frame: [200, 130], text: 100 }, 1000);
    shown.resize(300);
    nextFrame();
    nextFrame();
    // Its own padding changes, and the browser reports that as well.
    const measured = vi.spyOn(shown.panel, 'querySelectorAll');
    shown.observer.report(shown.overlay, shown.panel);
    expect(measured).not.toHaveBeenCalled();
    shown.resize(230);
    expect(measured).toHaveBeenCalled();
    expect(squeeze(shown.overlay)).toBeGreaterThan(0);
    standStill();
    expect(shapeOf(shown)).toEqual(DOCKED);
  });

  it('does not move for people who asked for less motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const shown = open({ frame: [200, 130], text: 100 }, 1000);
    shown.resize(300);
    expect(shapeOf(shown)).toEqual(DOCKED);
    expect(shown.height()).toBe(300);
    shown.resize(1000);
    expect(shapeOf(shown)).toEqual(CARD);
  });

  it('lets the line under the buttons and the buttons change places in one motion', () => {
    initDialogFit();
    const shown = addWindow({ frame: [200, 130], text: 100 });
    const link = document.createElement('button');
    link.className = 'dialog-link-action';
    define(link, { offsetHeight: () => 30 });
    shown.panel.append(link);
    const [button] = shown.buttons;
    const attached = () => shown.overlay.classList.contains('is-attached');
    const played: string[] = [];
    /** Where the motion still holds the button, away from its place. */
    let held = 0;
    button!.getBoundingClientRect = () => ({ top: (attached() ? 140 : 100) + held }) as DOMRect;
    const motion = { cancel: () => void (held = 0) } as Animation;
    link.animate = (frames) => (played.push(`link ${JSON.stringify(frames)}`), motion);
    button!.animate = (frames) => (played.push(`button ${JSON.stringify(frames)}`), motion);
    show(shown.overlay);
    observers[0]!.report(shown.overlay);
    nextFrame();
    // A window that just opened shows no motion.
    expect(played).toEqual([]);
    screen.height = 300;
    observers[0]!.report(shown.overlay);
    expect(played).toEqual([
      'link {"opacity":[0,0,1]}',
      'button {"transform":["translateY(-40px)","translateY(0)"]}',
    ]);
    // Three quarters are left when it turns back: from there to its old place.
    held = -30;
    screen.height = 1000;
    observers[0]!.report(shown.overlay);
    expect(played.slice(2)).toEqual([
      'link {"opacity":[0,0,1]}',
      'button {"transform":["translateY(10px)","translateY(0)"]}',
    ]);
  });

  it('stops watching once the window closes, at the size it had', () => {
    const shown = open({ frame: [200, 130], text: 100 }, 240);
    const closing = [squeeze(shown.overlay), shapeOf(shown)];
    shown.overlay.classList.remove('show');
    syncOverlayState('dialog-overlay');
    expect(shown.observer.targets.size).toBe(0);
    // The exit plays at the size the window had.
    expect([squeeze(shown.overlay), shapeOf(shown)]).toEqual(closing);
    // Another window in the same overlay starts anew.
    screen.height = 1000;
    show(shown.overlay);
    observers.at(-1)!.report(shown.overlay, shown.panel);
    expect(shapeOf(shown)).toEqual(CARD);
  });

  it('fits a window whose own text changed on the next frame', () => {
    const model: Model = { frame: [200, 130], text: 10 };
    const shown = open(model, 240);
    expect(shapeOf(shown)).toEqual(CARD);
    model.text = 100;
    shown.observer.report(shown.panel);
    expect(squeeze(shown.overlay)).toBe(0);
    nextFrame();
    expect(squeeze(shown.overlay)).toBeGreaterThan(0);
  });

  it('follows a change inside a window as high as the screen', async () => {
    const model: Model = { frame: [200, 130], text: 100 };
    const shown = open(model, 240);
    const before = squeeze(shown.overlay);
    // Such a window keeps its height, so nothing reports a new size.
    model.text = 130;
    shown.text.append('more');
    await Promise.resolve();
    nextFrame();
    expect(squeeze(shown.overlay)).toBeGreaterThan(before);
    nextFrame();
    model.text = 10;
    shown.text.toggleAttribute('hidden');
    await Promise.resolve();
    standStill();
    expect(shapeOf(shown)).toEqual(CARD);
    // Its own marks on the buttons are no such change.
    await Promise.resolve();
    expect(frames.size).toBe(0);
  });

  it('measures a window anew when the faces of its text arrive late', () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    try {
      const model: Model = { frame: [200, 130], text: 100 };
      const shown = open(model, 240);
      const before = squeeze(shown.overlay);
      // Other lines, and still the height of the screen: nothing reports it.
      model.text = 80;
      fonts.dispatchEvent(new Event('loadingdone'));
      nextFrame();
      expect(squeeze(shown.overlay)).toBeLessThan(before);
      nextFrame();
      shown.overlay.classList.remove('show');
      syncOverlayState('dialog-overlay');
      fonts.dispatchEvent(new Event('loadingdone'));
      expect(frames.size).toBe(0);
    } finally {
      Reflect.deleteProperty(document, 'fonts');
    }
  });

  it('leaves windows at full size where sizes cannot be observed', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    initDialogFit();
    const shown = addWindow({ frame: [200, 130], text: 100 });
    screen.height = 240;
    expect(() => show(shown.overlay)).not.toThrow();
    expect([squeeze(shown.overlay), shapeOf(shown)]).toEqual([0, CARD]);
  });
});
