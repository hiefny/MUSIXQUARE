/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { parse as parseCss } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The display's own document and script, with a canvas that only counts and measures.
const page = new DOMParser().parseFromString(
  readFileSync('public/screensaver.html', 'utf8'),
  'text/html',
);
const update = {
  name: '화면 보호기',
  backLabel: 'MUSIXQUARE로 돌아가기',
  title: 'Midnight',
  subtitle: 'MP3',
  lang: 'ko',
  dir: 'ltr',
};

let reduced = false;
let digitWidth = 60;
let particleDraws = 0;
let clockBuilds = 0;
let frames: FrameRequestCallback[] = [];
let time = 0;
let listeners: [EventTarget, string, EventListenerOrEventListenerObject, unknown][] = [];
const fonts = new EventTarget();
const hostMessages = vi.fn();

const byId = (id: string): HTMLElement => document.getElementById(id)!;

function fakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const transform = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const state: Record<string, unknown> = {
    canvas,
    globalAlpha: 1,
    getTransform: () => transform,
    measureText: (text: string) => ({
      width: text.length * digitWidth,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: text.length * digitWidth,
      actualBoundingBoxAscent: 40,
      actualBoundingBoxDescent: 40,
    }),
    createImageData: (width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
    }),
    // One gradient masks each of a digit's passes; only a clock build makes them.
    createLinearGradient: () => {
      clockBuilds++;
      return { addColorStop: () => {} };
    },
    arc: () => {
      if (canvas.id === 'speckleFieldCanvas') particleDraws++;
    },
  };
  return new Proxy(state, {
    get: (target, key) => (key in target ? target[key as string] : () => {}),
  }) as unknown as CanvasRenderingContext2D;
}

async function open(embedded = true): Promise<void> {
  if (embedded) vi.spyOn(window, 'parent', 'get').mockReturnValue(host);
  await import('../../../browser/auxiliary-runtime/screensaver.ts');
  document.dispatchEvent(new Event('DOMContentLoaded'));
  document.querySelector('#googleSansStylesheet')?.dispatchEvent(new Event('load'));
  await vi.advanceTimersByTimeAsync(3000);
}

function step(ms = 17): void {
  time += ms;
  const due = frames;
  frames = [];
  for (const callback of due) callback(time);
}

function send(payload: object): void {
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: window.location.origin,
      source: host,
      data: { type: 'mxqr:screensaver:update', payload },
    }),
  );
}

function press(target: Element, pointerType: string): void {
  const event = new Event('pointerdown', { bubbles: true });
  Object.assign(event, { pointerType, isPrimary: true });
  target.dispatchEvent(event);
}

function closed(): boolean {
  return hostMessages.mock.calls.some(([data]) => data.type === 'mxqr:screensaver:close');
}

const host = { postMessage: hostMessages } as unknown as Window;

beforeEach(() => {
  vi.resetModules();
  // The clock builds the next minute's tiles from second 55, so no case may start near it.
  vi.useFakeTimers({ now: new Date(2026, 0, 2, 10, 20, 5) });
  reduced = false;
  digitWidth = 60;
  particleDraws = clockBuilds = time = 0;
  frames = [];
  hostMessages.mockReset();
  document.documentElement.lang = 'en';
  document.body.className = '';
  document.body.innerHTML = page.body.innerHTML;
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return reduced;
    },
  }));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames = [];
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return fakeContext(this) as never;
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:,');
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );
  // The script listens on objects every case shares, so each case takes its own listeners away.
  listeners = [];
  for (const target of [window, document, fonts]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation(
      (type: string, listener: unknown, options?: unknown) => {
        const handler = listener as EventListenerOrEventListenerObject;
        listeners.push([target, type, handler, options]);
        add(type, handler, options as AddEventListenerOptions);
      },
    );
  }
});

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'));
  vi.restoreAllMocks();
  for (const [target, type, listener, options] of listeners)
    target.removeEventListener(type, listener, options as EventListenerOptions);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'fonts');
  delete document.documentElement.dataset.screensaver;
  document.body.innerHTML = '';
});

describe('screensaver controls', () => {
  it.each(['touch', 'pen'])(
    'only reveals hidden controls with a %s press where the Back button is',
    async (pointerType) => {
      await open();
      send(update);
      await vi.advanceTimersByTimeAsync(5000);
      expect(document.body.classList.contains('chrome-hidden')).toBe(true);

      // The press lands on the page, and its click on the button it just revealed.
      press(byId('mainStage'), pointerType);
      expect(document.body.classList.contains('chrome-hidden')).toBe(false);
      byId('displayBack').click();
      expect(closed()).toBe(false);

      press(byId('displayBack'), pointerType);
      byId('displayBack').click();
      expect(closed()).toBe(true);
    },
  );

  it.each(['mouse', 'keyboard'])('closes at the first %s activation', async (input) => {
    await open();
    send(update);
    await vi.advanceTimersByTimeAsync(5000);
    press(byId('mainStage'), input === 'mouse' ? 'mouse' : 'touch');
    if (input === 'keyboard')
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    byId('displayBack').click();
    expect(closed()).toBe(true);
  });

  it('shows Back in the app only once the host has sent its language', async () => {
    expect(byId('displayBack').hidden).toBe(true);
    await open();
    expect(document.documentElement.dataset.screensaver).toBe('ready');
    expect(byId('displayBack').hidden).toBe(true);
    send(update);
    expect(byId('displayBack').hidden).toBe(false);
    expect(byId('displayBack').textContent?.replace(/\s+/gu, ' ').trim()).toContain('로 돌아가기');
  });

  it('shows Back at once in a page of its own', async () => {
    await open(false);
    expect(byId('displayBack').hidden).toBe(false);
  });

  it.each([
    { backLabel: 'Back to MUSIXQUARE', before: ['Back to', true], after: ['', false] },
    { backLabel: 'MUSIXQUARE로 돌아가기', before: ['', false], after: ['로 돌아가기', false] },
    { backLabel: 'חזרה ל-MUSIXQUARE', before: ['חזרה ל-', false], after: ['', false] },
    { backLabel: '返回 MUSIXQUARE 页面', before: ['返回', true], after: ['页面', true] },
  ])('spaces the wordmark as $backLabel does', async ({ backLabel, before, after }) => {
    await open();
    send({ ...update, backLabel });
    for (const [id, expected] of [
      ['backBefore', before],
      ['backAfter', after],
    ] as const) {
      const node = byId(id);
      expect([node.textContent, node.classList.contains('spaced')], id).toEqual(expected);
      // An empty side takes no room next to the wordmark.
      expect(node.hidden, id).toBe(!expected[0]);
    }
  });

  it('reads the clock in the language of the app without turning the page around', async () => {
    await open();
    send({ ...update, name: 'شاشة التوقف', lang: 'ar', dir: 'rtl' });
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('');
    expect(byId('mainStage').getAttribute('aria-label')).toBe('شاشة التوقف');
    expect(byId('displayChrome').dir).toBe('rtl');
    expect(byId('opticalClockCanvas').getAttribute('aria-label')).toMatch(/^\d\d:\d\d:\d\d$/u);
  });

  it('keeps its own colours over its picture under a contrast theme', () => {
    const kept: string[] = [];
    parseCss(page.querySelector('style')!.textContent!).walkAtRules('media', (rule) => {
      if (rule.params !== '(forced-colors: active)') return;
      rule.walkDecls('forced-color-adjust', (declaration) => {
        kept.push(
          `${(declaration.parent as { selector?: string }).selector}: ${declaration.value}`,
        );
      });
    });
    expect(kept).toEqual(['html: none']);
  });
});

describe('screensaver drawing', () => {
  const layerOpacities = (): string =>
    [...document.querySelectorAll<HTMLElement>('[data-compat-compositor] > div')]
      .map((node) => node.style.opacity)
      .join();

  it('breathes, and holds the colon and the glow at full brightness with reduced motion', async () => {
    await open();
    step();
    const breathing = layerOpacities();
    step(900);
    expect(layerOpacities()).not.toBe(breathing);

    reduced = true;
    step();
    const held = layerOpacities();
    // The glow and ink of four digits and the colon; the seconds are dimmer by design.
    expect(held.split(',').filter((opacity) => opacity === '1')).toHaveLength(9);
    step(500);
    expect(layerOpacities()).toBe(held);
  });

  it('draws held particles once, and again after what clears or moves them', async () => {
    reduced = true;
    await open();
    step();
    expect(particleDraws).toBe(96);
    for (let frame = 0; frame < 5; frame++) step();
    expect(particleDraws).toBe(96);

    window.dispatchEvent(new Event('resize'));
    step();
    expect(particleDraws).toBe(192);

    // Wider digits move the points the particles sit around.
    digitWidth = 80;
    fonts.dispatchEvent(new Event('loadingdone'));
    step();
    expect(particleDraws).toBe(288);
    step();
    expect(particleDraws).toBe(288);

    reduced = false;
    step();
    step();
    expect(particleDraws).toBe(480);
    reduced = true;
    step();
    step();
    expect(particleDraws).toBe(576);
  });

  it('rebuilds the clock for a font that changes its digits and for no other', async () => {
    await open();
    step();
    const built = clockBuilds;
    expect(built).toBeGreaterThan(0);

    fonts.dispatchEvent(new Event('loadingdone'));
    step();
    expect(clockBuilds).toBe(built);

    digitWidth = 72;
    fonts.dispatchEvent(new Event('loadingdone'));
    step();
    expect(clockBuilds).toBe(built * 2);
  });
});
