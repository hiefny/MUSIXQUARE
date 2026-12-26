/** @vitest-environment jsdom */

import { readFile } from 'node:fs/promises';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  animateTransition: vi.fn((apply: () => void) => apply()),
  clearManagedTimer: vi.fn(),
  setManagedTimer: vi.fn(),
}));

vi.mock('../../core/timers.ts', () => ({
  clearManagedTimer: mocks.clearManagedTimer,
  setManagedTimer: mocks.setManagedTimer,
}));

vi.mock('../../core/platform.ts', () => ({
  isCompactLandscape: vi.fn(() => false),
}));

vi.mock('../dom.ts', () => ({
  animateTransition: mocks.animateTransition,
  updateOverlayOpenClass: vi.fn(),
}));

vi.mock('../toast.ts', () => ({
  showToast: vi.fn(),
}));

vi.mock('../player-controls.ts', () => ({
  updateRoleBadge: vi.fn(),
  updateInviteCodeUI: vi.fn(),
  showPlacementToastForChannel: vi.fn(),
}));

vi.mock('../../core/wake-lock.ts', () => ({
  activateNoSleep: vi.fn(),
}));

vi.mock('../settings.ts', () => ({
  selectStandardChannelButton: vi.fn(),
}));

vi.mock('../../i18n/index.ts', () => ({
  t: vi.fn((key: string) => key),
}));

import {
  initObCarousel,
  setCurrentObSlide,
  setupHighlightJoinRole,
  setupRenderActions,
  setupSetAutoJoinCode,
  setupSetGuestJoinBusy,
  setupSetGuestJoinError,
  setupShowWelcome,
  showSetupOverlay,
  updateObSlider,
} from '../setup-shared.ts';
import { t } from '../../i18n/index.ts';
import { bus } from '../../core/events.ts';
import { setState } from '../../core/state.ts';
import type { ConnectedPeer } from '../../types/index.ts';

const OB_CAROUSEL_AUTOPLAY_DELAY_MS = 6000;
const OB_CAROUSEL_FIRST_DWELL_MS = 3000;

function installMatchMedia(
  options: { reduced?: boolean; anyHover?: boolean; primaryHover?: boolean } = {},
) {
  const reducedListeners = new Set<(event: MediaQueryListEvent) => void>();
  const reducedQuery = {
    matches: options.reduced ?? false,
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
      reducedListeners.add(listener);
    }),
    removeEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
      reducedListeners.delete(listener);
    }),
    addListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => {
      reducedListeners.add(listener);
    }),
    removeListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => {
      reducedListeners.delete(listener);
    }),
    dispatchEvent: vi.fn(),
  };
  const anyHoverQuery = {
    ...reducedQuery,
    matches: options.anyHover ?? true,
    media: '(any-hover: hover)',
  };
  const primaryHoverQuery = {
    ...reducedQuery,
    matches: options.primaryHover ?? options.anyHover ?? true,
    media: '(hover: hover)',
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((query: string) => {
      if (query === '(prefers-reduced-motion: reduce)') return reducedQuery;
      return query === '(any-hover: hover)' ? anyHoverQuery : primaryHoverQuery;
    }),
  });

  return {
    reducedQuery,
    setReduced(matches: boolean) {
      reducedQuery.matches = matches;
      const event = { matches, media: reducedQuery.media } as MediaQueryListEvent;
      reducedListeners.forEach((listener) => listener(event));
    },
  };
}

function renderCarouselFixture(): void {
  document.body.innerHTML = `
    <div id="setup-overlay" class="active">
      <div id="setup-welcome-area" style="display: flex">
        <div id="ob-slider-area">
          <div id="ob-slider-viewport">
            <div id="ob-slider-track" aria-live="off">
              <section class="ob-slide active" aria-hidden="false"></section>
              <section class="ob-slide" aria-hidden="true" inert></section>
              <section class="ob-slide" aria-hidden="true" inert></section>
              <section class="ob-slide" aria-hidden="true" inert></section>
            </div>
          </div>
          <div class="ob-nav-row">
            <button id="ob-prev"></button>
            <div id="ob-dots">
              <button class="ob-dot" data-idx="0"></button>
              <button class="ob-dot" data-idx="1"></button>
              <button class="ob-dot" data-idx="2"></button>
              <button class="ob-dot" data-idx="3"></button>
            </div>
            <button id="ob-next"></button>
          </div>
        </div>
      </div>
    </div>
  `;
  setCurrentObSlide(0);
  updateObSlider();
}

interface StubbedResizeObserver {
  callback: () => void;
  observed: Element[];
  isConnected: boolean;
}

/** Every observer made from now on, to be run by hand. */
function stubResizeObservers(): StubbedResizeObserver[] {
  const observers: StubbedResizeObserver[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class implements StubbedResizeObserver {
      observed: Element[] = [];
      isConnected = true;
      constructor(readonly callback: () => void) {
        observers.push(this);
      }
      observe(element: Element) {
        this.observed.push(element);
      }
      disconnect() {
        this.isConnected = false;
      }
    },
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return observers;
}

function latestAutoplayCallback(): () => void {
  const call = [...mocks.setManagedTimer.mock.calls]
    .reverse()
    .find(([name]) => name === 'setup-ob-carousel-autoplay');
  if (!call) throw new Error('Autoplay timer was not scheduled');
  return call[1] as () => void;
}

function autoplayScheduleCount(): number {
  return mocks.setManagedTimer.mock.calls.filter(([name]) => name === 'setup-ob-carousel-autoplay')
    .length;
}

function dispatchTouch(target: Element, type: 'touchstart' | 'touchend', clientX: number): void {
  const touch = { identifier: 1, clientX };
  dispatchTouches(target, type, type === 'touchstart' ? [touch] : [], [touch]);
}

function dispatchTouches(
  target: Element,
  type: 'touchstart' | 'touchend' | 'touchcancel',
  touches: Array<{ identifier: number; clientX: number }>,
  changedTouches: Array<{ identifier: number; clientX: number }>,
): void {
  const event = new Event(type, { bubbles: true });
  Object.defineProperties(event, {
    touches: { value: touches },
    changedTouches: { value: changedTouches },
  });
  target.dispatchEvent(event);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.animateTransition.mockImplementation((apply: () => void) => apply());
  installMatchMedia();
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  document.documentElement.className = '';
  // src/ui/hover-pointer.ts marks a mouse user at start-up.
  document.documentElement.setAttribute('data-hover-pointer', '');
  document.body.className = '';
  document.body.replaceChildren();
});

describe('onboarding carousel motion preference', () => {
  it.each(['touchend', 'touchcancel'] as const)(
    'ignores a stationary second finger %s and preserves the first swipe',
    (endType) => {
      renderCarouselFixture();
      const controller = new AbortController();
      onTestFinished(() => controller.abort());
      initObCarousel(controller.signal);
      const viewport = document.getElementById('ob-slider-viewport')!;
      const track = document.getElementById('ob-slider-track')!;
      const owner = { identifier: 1, clientX: 300 };
      const second = { identifier: 2, clientX: 150 };

      dispatchTouches(viewport, 'touchstart', [owner], [owner]);
      dispatchTouches(viewport, 'touchstart', [owner, second], [second]);
      dispatchTouches(viewport, endType, [owner], [second]);
      expect(track.style.transform).toBe('translateX(-0%)');
      dispatchTouches(viewport, 'touchend', [], [{ ...owner, clientX: 200 }]);
      expect(track.style.transform).toBe('translateX(-100%)');
      expect(autoplayScheduleCount()).toBe(1);
      controller.abort();
    },
  );

  it('starts from the local changed touch, ignores taps, and resets after cancellation', () => {
    renderCarouselFixture();
    const controller = new AbortController();
    onTestFinished(() => controller.abort());
    initObCarousel(controller.signal);
    const viewport = document.getElementById('ob-slider-viewport')!;
    const track = document.getElementById('ob-slider-track')!;
    const outside = { identifier: 1, clientX: 400 };
    const owner = { identifier: 2, clientX: 200 };
    dispatchTouches(viewport, 'touchstart', [outside, owner], [owner]);
    dispatchTouches(viewport, 'touchend', [outside], [owner]);
    expect(track.style.transform).toBe('translateX(-0%)');

    dispatchTouches(viewport, 'touchstart', [owner], [owner]);
    dispatchTouches(viewport, 'touchcancel', [], [owner]);
    dispatchTouches(viewport, 'touchend', [], [{ ...owner, clientX: 100 }]);
    expect(track.style.transform).toBe('translateX(-0%)');
    dispatchTouches(viewport, 'touchstart', [owner], [owner]);
    viewport.dispatchEvent(new Event('touchcancel'));
    dispatchTouches(viewport, 'touchend', [], [{ ...owner, clientX: 100 }]);
    expect(track.style.transform).toBe('translateX(-0%)');

    dispatchTouches(viewport, 'touchstart', [outside, owner], [owner]);
    dispatchTouches(viewport, 'touchend', [outside], [{ ...owner, clientX: 300 }]);
    expect(track.style.transform).toBe('translateX(-300%)');
    controller.abort();
  });

  it('keeps a late setup transition behind a terminal bootstrap failure', () => {
    let applyTransition: (() => void) | undefined;
    mocks.animateTransition.mockImplementationOnce((apply: () => void) => {
      applyTransition = apply;
    });
    document.documentElement.className = 'setup-boot-block';
    document.body.innerHTML = '<div id="setup-overlay"></div>';

    showSetupOverlay();
    document.documentElement.classList.add('setup-boot-failed');
    document.documentElement.classList.remove('setup-boot-block');
    applyTransition?.();

    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(false);
    expect(document.documentElement.classList.contains('setup-boot-failed')).toBe(true);
    expect(mocks.setManagedTimer).not.toHaveBeenCalled();
  });

  it('promotes a visible CSS-only boot timeout before late setup can take ownership', () => {
    document.documentElement.className = 'setup-boot-block';
    document.body.innerHTML = `
      <section id="bootstrap-failure" style="display:flex;visibility:visible;opacity:1"></section>
      <div id="setup-overlay"></div>
    `;

    showSetupOverlay();

    expect(document.documentElement.classList.contains('setup-boot-failed')).toBe(true);
    expect(document.documentElement.classList.contains('setup-boot-block')).toBe(false);
    expect(document.body.classList.contains('fouc-loaded')).toBe(true);
    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(false);
    expect(mocks.animateTransition).not.toHaveBeenCalled();
    expect(mocks.setManagedTimer).not.toHaveBeenCalled();
  });

  it('lifts a guard left on a boot that has already failed', () => {
    // The guard's rules outrank the failure surface's: left on a failed root,
    // they hide Retry again until the stylesheet's own 15 s reveal.
    document.documentElement.className = 'setup-boot-failed setup-boot-block';
    document.body.innerHTML = '<div id="setup-overlay"></div>';

    showSetupOverlay();

    expect(document.documentElement.classList.contains('setup-boot-failed')).toBe(true);
    expect(document.documentElement.classList.contains('setup-boot-block')).toBe(false);
    expect(document.body.classList.contains('fouc-loaded')).toBe(true);
    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(false);
    expect(mocks.animateTransition).not.toHaveBeenCalled();
    expect(mocks.setManagedTimer).not.toHaveBeenCalled();
  });

  it('exposes buttons/current state and hides inactive slides from interaction', async () => {
    const markup = await readFile('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const dots = parsed.querySelectorAll<HTMLButtonElement>('#ob-dots button.ob-dot');
    const slides = parsed.querySelectorAll<HTMLElement>('#ob-slider-track .ob-slide');
    const nav = parsed.querySelector('.ob-nav-row');

    expect(dots).toHaveLength(4);
    expect(nav?.querySelector('button')?.id).toBe('ob-prev');
    expect(parsed.getElementById('ob-autoplay-toggle')).toBeNull();
    expect(markup).not.toContain('data-ob-autoplay-icon');
    expect(parsed.getElementById('ob-slider-track')?.getAttribute('aria-live')).toBe('off');
    expect(dots[0]?.getAttribute('aria-current')).toBe('true');
    // Named by its slide; the rotation stop note is a separate description.
    expect(dots[3]?.getAttribute('aria-label')).toBe('Slide 4 of 4');
    const pauseHint = parsed.getElementById('ob-carousel-pause-hint');
    expect(pauseHint?.hidden).toBe(true);
    expect(pauseHint?.getAttribute('data-i18n')).toBe('setup.carousel_pause');
    expect(slides[0]?.getAttribute('aria-hidden')).toBe('false');
    expect(slides[0]?.hasAttribute('inert')).toBe(false);
    expect(slides[1]?.getAttribute('aria-hidden')).toBe('true');
    expect(slides[1]?.hasAttribute('inert')).toBe(true);
  });

  it('moves current, hidden, and inert state together on manual navigation', () => {
    document.body.innerHTML = `
      <div id="ob-slider-track">
        <section class="ob-slide"></section><section class="ob-slide"></section>
        <section class="ob-slide"></section><section class="ob-slide"></section>
      </div>
      <button class="ob-dot"></button><button class="ob-dot"></button>
      <button class="ob-dot"></button><button class="ob-dot"></button>
    `;

    setCurrentObSlide(2);
    updateObSlider();

    const dots = document.querySelectorAll('.ob-dot');
    const slides = document.querySelectorAll('.ob-slide');
    expect(dots[2]?.getAttribute('aria-current')).toBe('true');
    expect(dots[0]?.hasAttribute('aria-current')).toBe(false);
    expect(slides[2]?.getAttribute('aria-hidden')).toBe('false');
    expect(slides[2]?.hasAttribute('inert')).toBe(false);
    expect(slides[0]?.getAttribute('aria-hidden')).toBe('true');
    expect(slides[0]?.hasAttribute('inert')).toBe(true);
  });

  it('uses three seconds for the first advance, then six seconds even after wrapping', () => {
    renderCarouselFixture();
    const controller = new AbortController();
    onTestFinished(() => controller.abort());

    initObCarousel(controller.signal);

    const timerCall = mocks.setManagedTimer.mock.calls.at(-1);
    expect(timerCall?.[0]).toBe('setup-ob-carousel-autoplay');
    expect(timerCall?.[2]).toBe(OB_CAROUSEL_FIRST_DWELL_MS);
    expect(timerCall?.[3]).toBeUndefined();

    latestAutoplayCallback()();

    expect(document.getElementById('ob-slider-track')?.style.transform).toBe('translateX(-100%)');
    expect(autoplayScheduleCount()).toBe(2);
    expect(mocks.setManagedTimer.mock.calls.at(-1)?.[2]).toBe(OB_CAROUSEL_AUTOPLAY_DELAY_MS);

    latestAutoplayCallback()();
    latestAutoplayCallback()();
    latestAutoplayCallback()();
    expect(document.getElementById('ob-slider-track')?.style.transform).toBe('translateX(-0%)');
    expect(autoplayScheduleCount()).toBe(5);
    expect(mocks.setManagedTimer.mock.calls.at(-1)?.[2]).toBe(OB_CAROUSEL_AUTOPLAY_DELAY_MS);

    latestAutoplayCallback()();
    expect(document.getElementById('ob-slider-track')?.style.transform).toBe('translateX(-100%)');
    expect(autoplayScheduleCount()).toBe(6);
    controller.abort();
    expect(mocks.clearManagedTimer).toHaveBeenCalledWith('setup-ob-carousel-autoplay');
  });

  it('starts the first visible dwell on its own, whatever the greeting row shows', () => {
    renderCarouselFixture();
    document
      .getElementById('setup-welcome-area')
      ?.insertAdjacentHTML(
        'afterbegin',
        '<div class="setup-greeting-row" aria-hidden="true"></div>',
      );
    const controller = new AbortController();
    onTestFinished(() => controller.abort());

    initObCarousel(controller.signal);
    expect(autoplayScheduleCount()).toBe(1);
    expect(mocks.setManagedTimer.mock.calls.at(-1)?.[2]).toBe(OB_CAROUSEL_FIRST_DWELL_MS);
    latestAutoplayCallback()();
    expect(document.getElementById('ob-slider-track')?.style.transform).toBe('translateX(-100%)');
    expect(document.querySelector('.setup-greeting-row')?.classList.contains('is-visible')).toBe(
      false,
    );
    expect(mocks.setManagedTimer.mock.calls.at(-1)?.[2]).toBe(OB_CAROUSEL_AUTOPLAY_DELAY_MS);
    controller.abort();
  });

  it('sticky-stops after manual navigation or focus with no resume control', () => {
    renderCarouselFixture();
    const controller = new AbortController();
    initObCarousel(controller.signal);
    const track = document.getElementById('ob-slider-track') as HTMLElement;
    const firstDot = document.querySelector<HTMLButtonElement>('.ob-dot[data-idx="0"]');

    // One name per slide; while slides rotate, the stop note is the dot's
    // description instead of a second clause in its name.
    expect(firstDot?.getAttribute('aria-label')).toBe('setup.carousel_dot_aria');
    expect(vi.mocked(t)).toHaveBeenCalledWith('setup.carousel_dot_aria', { current: 1, total: 4 });
    expect(vi.mocked(t)).toHaveBeenCalledWith('setup.carousel_dot_aria', { current: 4, total: 4 });
    expect(firstDot?.getAttribute('aria-describedby')).toBe('ob-carousel-pause-hint');

    document.querySelector<HTMLButtonElement>('.ob-dot[data-idx="2"]')?.click();
    expect(track.getAttribute('aria-live')).toBe('polite');
    expect(track.style.transform).toBe('translateX(-200%)');
    expect(firstDot?.getAttribute('aria-label')).toBe('setup.carousel_dot_aria');
    expect(firstDot?.hasAttribute('aria-describedby')).toBe(false);

    document.getElementById('ob-slider-area')?.dispatchEvent(new MouseEvent('mouseleave'));
    setupShowWelcome(false);
    setupShowWelcome(true);
    expect(autoplayScheduleCount()).toBe(1);
    expect(document.getElementById('ob-autoplay-toggle')).toBeNull();
    controller.abort();

    renderCarouselFixture();
    const focusController = new AbortController();
    initObCarousel(focusController.signal);
    document.getElementById('ob-next')?.focus();
    expect(document.getElementById('ob-slider-track')?.getAttribute('aria-live')).toBe('polite');
    expect(autoplayScheduleCount()).toBe(2);
    focusController.abort();
  });

  it('temporarily suspends hover and visibility with a fresh dwell on return', () => {
    renderCarouselFixture();
    const controller = new AbortController();
    onTestFinished(() => controller.abort());
    initObCarousel(controller.signal);
    const area = document.getElementById('ob-slider-area') as HTMLElement;

    area.dispatchEvent(new MouseEvent('mouseenter'));
    expect(mocks.clearManagedTimer).toHaveBeenLastCalledWith('setup-ob-carousel-autoplay');
    // A callback already queued by the browser cannot consume the first dwell
    // while a hover pause owns the carousel.
    latestAutoplayCallback()();
    expect(document.getElementById('ob-slider-track')?.style.transform).toBe('translateX(-0%)');
    area.dispatchEvent(new MouseEvent('mouseleave'));
    expect(autoplayScheduleCount()).toBe(2);
    expect(mocks.setManagedTimer.mock.calls.at(-1)?.[2]).toBe(OB_CAROUSEL_FIRST_DWELL_MS);

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    latestAutoplayCallback()();
    expect(document.getElementById('ob-slider-track')?.style.transform).toBe('translateX(-0%)');
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(autoplayScheduleCount()).toBe(3);
    expect(mocks.setManagedTimer.mock.calls.at(-1)?.[2]).toBe(OB_CAROUSEL_FIRST_DWELL_MS);

    setupShowWelcome(false);
    expect(mocks.clearManagedTimer).toHaveBeenLastCalledWith('setup-ob-carousel-autoplay');
    setupShowWelcome(true);
    expect(autoplayScheduleCount()).toBe(4);
    latestAutoplayCallback()();
    expect(document.getElementById('ob-slider-track')?.style.transform).toBe('translateX(-100%)');
    area.dispatchEvent(new MouseEvent('mouseenter'));
    area.dispatchEvent(new MouseEvent('mouseleave'));
    expect(mocks.setManagedTimer.mock.calls.at(-1)?.[2]).toBe(OB_CAROUSEL_AUTOPLAY_DELAY_MS);
    controller.abort();
  });

  it('asks the app hover owner, not a media query, whether hover suspends autoplay', () => {
    // A convertible in tablet posture reports no hover-capable input while its
    // pen or mouse still hovers; src/ui/hover-pointer.ts follows the real input.
    installMatchMedia({ anyHover: false, primaryHover: false });
    renderCarouselFixture();
    const controller = new AbortController();
    onTestFinished(() => controller.abort());
    initObCarousel(controller.signal);
    const area = document.getElementById('ob-slider-area') as HTMLElement;
    const track = document.getElementById('ob-slider-track') as HTMLElement;

    area.dispatchEvent(new MouseEvent('mouseenter'));
    latestAutoplayCallback()();
    expect(track.style.transform).toBe('translateX(-0%)');
    area.dispatchEvent(new MouseEvent('mouseleave'));
    expect(autoplayScheduleCount()).toBe(2);
    expect(window.matchMedia).not.toHaveBeenCalledWith('(any-hover: hover)');

    // After a touch press the owner clears the flag: a compatibility
    // mouseenter is not hover and does not hold the slide.
    document.documentElement.removeAttribute('data-hover-pointer');
    area.dispatchEvent(new MouseEvent('mouseenter'));
    latestAutoplayCallback()();
    expect(track.style.transform).toBe('translateX(-100%)');
  });

  it('does not let a touch-latched :hover suspend autoplay when the page returns', () => {
    document.documentElement.removeAttribute('data-hover-pointer');
    renderCarouselFixture();
    const controller = new AbortController();
    onTestFinished(() => controller.abort());
    initObCarousel(controller.signal);
    const area = document.getElementById('ob-slider-area') as HTMLElement;
    vi.spyOn(area, 'matches').mockReturnValue(true);

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(autoplayScheduleCount()).toBe(2);
    latestAutoplayCallback()();
    expect(document.getElementById('ob-slider-track')?.style.transform).toBe('translateX(-100%)');
  });

  it('clears a hover pause lost while hidden and starts a fresh dwell on return', () => {
    renderCarouselFixture();
    const controller = new AbortController();
    initObCarousel(controller.signal);
    const area = document.getElementById('ob-slider-area') as HTMLElement;
    vi.spyOn(area, 'matches').mockReturnValue(false);

    area.dispatchEvent(new MouseEvent('mouseenter'));
    expect(autoplayScheduleCount()).toBe(1);

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(autoplayScheduleCount()).toBe(2);
    latestAutoplayCallback()();
    expect(document.getElementById('ob-slider-track')?.style.transform).toBe('translateX(-100%)');
    controller.abort();
  });

  it('clears a lost touch gesture while hidden and ignores its late touchend', () => {
    renderCarouselFixture();
    const controller = new AbortController();
    initObCarousel(controller.signal);
    const area = document.getElementById('ob-slider-area') as HTMLElement;
    const viewport = document.getElementById('ob-slider-viewport') as HTMLElement;
    const track = document.getElementById('ob-slider-track') as HTMLElement;
    vi.spyOn(area, 'matches').mockReturnValue(false);

    dispatchTouch(viewport, 'touchstart', 300);
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(autoplayScheduleCount()).toBe(1);
    dispatchTouch(viewport, 'touchend', 100);
    expect(track.getAttribute('aria-live')).toBe('polite');
    expect(track.style.transform).toBe('translateX(-0%)');
    expect(autoplayScheduleCount()).toBe(1);

    latestAutoplayCallback()();
    expect(track.style.transform).toBe('translateX(-0%)');
    controller.abort();
  });

  it('dynamically makes reduced-motion users manual-only and removes slide transitions', async () => {
    const motion = installMatchMedia({ reduced: true, anyHover: false });
    renderCarouselFixture();
    const controller = new AbortController();
    initObCarousel(controller.signal);
    const track = document.getElementById('ob-slider-track') as HTMLElement;
    const firstDot = document.querySelector<HTMLButtonElement>('.ob-dot[data-idx="0"]');

    expect(track.getAttribute('aria-live')).toBe('polite');
    expect(firstDot?.getAttribute('aria-label')).toBe('setup.carousel_dot_aria');
    expect(firstDot?.hasAttribute('aria-describedby')).toBe(false);
    expect(mocks.setManagedTimer).not.toHaveBeenCalled();

    motion.setReduced(false);
    expect(track.getAttribute('aria-live')).toBe('off');
    expect(firstDot?.getAttribute('aria-describedby')).toBe('ob-carousel-pause-hint');
    expect(mocks.setManagedTimer).toHaveBeenCalledOnce();

    motion.setReduced(true);
    expect(track.getAttribute('aria-live')).toBe('polite');
    expect(firstDot?.getAttribute('aria-label')).toBe('setup.carousel_dot_aria');
    expect(firstDot?.hasAttribute('aria-describedby')).toBe(false);
    const stylesheet = await readFile('css/style.css', 'utf8');
    expect(stylesheet).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.ob-slider-track,[\s\S]*?transition: none !important;/,
    );
    controller.abort();
  });

  it('keeps controls working with the legacy MediaQueryList listener API', () => {
    const motion = installMatchMedia();
    Object.defineProperty(motion.reducedQuery, 'addEventListener', { value: undefined });
    Object.defineProperty(motion.reducedQuery, 'removeEventListener', { value: undefined });
    renderCarouselFixture();
    const controller = new AbortController();

    initObCarousel(controller.signal);
    document.getElementById('ob-next')?.click();
    expect(document.getElementById('ob-slider-track')?.style.transform).toBe('translateX(-100%)');

    motion.setReduced(true);
    expect(document.getElementById('ob-slider-track')?.getAttribute('aria-live')).toBe('polite');
    controller.abort();
    expect(motion.reducedQuery.removeListener).toHaveBeenCalledOnce();
  });

  it('widens the slides, moves them closer, then leaves their text out, while they would end under the actions', () => {
    renderCarouselFixture();
    const area = document.getElementById('setup-welcome-area')!;
    const slides = document.getElementById('ob-slider-viewport')!;
    const dots = document.getElementById('ob-dots')!;
    const observers = stubResizeObservers();
    // The step area is 300px high from 40px on. The dots end 30px below the
    // text. A wider text is 20px shorter, closer together everything is 40px
    // shorter, and without text 100px.
    let room = 300;
    let textEnd = 300;
    const has = (name: string) => area.classList.contains(name);
    const end = () =>
      textEnd -
      (has('is-wide') ? 20 : 0) -
      (has('is-tight') ? 40 : 0) -
      (has('has-no-text-room') ? 100 : 0);
    Object.defineProperty(area, 'clientHeight', { configurable: true, get: () => room });
    area.getBoundingClientRect = () => ({ top: 40 }) as DOMRect;
    slides.getBoundingClientRect = () => ({ bottom: end() }) as DOMRect;
    dots.getBoundingClientRect = () => ({ bottom: end() + 30 }) as DOMRect;
    const state = () =>
      ['is-wide', 'is-tight', 'has-no-text-room'].filter((name) => area.classList.contains(name));

    const controller = new AbortController();
    onTestFinished(() => controller.abort());
    initObCarousel(controller.signal);
    const { callback: resized } = observers.find(({ observed }) => observed.includes(area))!;
    resized();
    expect(state()).toEqual([]);
    // Each longer language gives up a little more.
    textEnd = 330;
    bus.emit('i18n:changed', 'es');
    expect(state()).toEqual(['is-wide']);
    textEnd = 370;
    bus.emit('i18n:changed', 'de');
    expect(state()).toEqual(['is-wide', 'is-tight']);
    // The text itself still fits: dots alone take none away.
    textEnd = 400;
    bus.emit('i18n:changed', 'ru');
    expect(state()).toEqual(['is-wide', 'is-tight']);
    textEnd = 405;
    bus.emit('i18n:changed', 'ta');
    expect(state()).toEqual(['has-no-text-room']);
    // Not even the picture and the title fit at their own size.
    textEnd = 420;
    resized();
    expect(state()).toEqual(['is-wide', 'is-tight', 'has-no-text-room']);
    // A taller window has room for all of it.
    room = 420;
    resized();
    expect(state()).toEqual([]);
    // The wide layout moves the slides out of the step area.
    room = 200;
    resized();
    expect(state()).not.toEqual([]);
    document.body.append(document.getElementById('ob-slider-area')!);
    resized();
    expect(state()).toEqual([]);

    controller.abort();
    expect(observers.every(({ isConnected }) => !isConnected)).toBe(true);
  });

  it('fits the slides again in the next frame when a font that arrives late changes a text', () => {
    renderCarouselFixture();
    const area = document.getElementById('setup-welcome-area')!;
    const slides = document.getElementById('ob-slider-viewport')!;
    const title = document.createElement('div');
    title.className = 'ob-title';
    slides.append(title);
    const observers = stubResizeObservers();
    const frames = new Map<number, () => void>();
    let lastFrame = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
      frames.set(++lastFrame, callback);
      return lastFrame;
    });
    vi.stubGlobal('cancelAnimationFrame', (frame: number) => frames.delete(frame));
    const runFrames = () => {
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) callback();
    };
    // The device's own font is wider: only without the text do the dots fit.
    let isFontHere = false;
    const end = () => (isFontHere ? 290 : area.classList.contains('has-no-text-room') ? 250 : 400);
    Object.defineProperty(area, 'clientHeight', { configurable: true, get: () => 300 });
    area.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    slides.getBoundingClientRect = () => ({ bottom: end() }) as DOMRect;
    document.getElementById('ob-dots')!.getBoundingClientRect = () =>
      ({ bottom: end() }) as DOMRect;

    const controller = new AbortController();
    onTestFinished(() => controller.abort());
    initObCarousel(controller.signal);
    observers.find(({ observed }) => observed.includes(area))!.callback();
    expect(area.classList.contains('has-no-text-room')).toBe(true);

    // The titles stay on screen while the text is left out, so they tell.
    const texts = observers.find(({ observed }) => observed.includes(title))!;
    expect(texts.observed).toContain(slides);
    isFontHere = true;
    texts.callback();
    texts.callback();
    expect(area.classList.contains('has-no-text-room')).toBe(true);
    expect(frames.size).toBe(1);
    runFrames();
    expect(area.classList.contains('has-no-text-room')).toBe(false);

    // Nothing is measured any more once the setup window is gone.
    texts.callback();
    controller.abort();
    expect(frames.size).toBe(0);
  });

  it('fits the slides on the screen of an invite link too, also below a message that joining failed', () => {
    renderCarouselFixture();
    const welcome = document.getElementById('setup-welcome-area')!;
    const invite = document.createElement('div');
    invite.id = 'setup-auto-join-area';
    invite.innerHTML = '<p id="setup-auto-join-error" role="alert" hidden></p>';
    welcome.after(invite);
    invite.append(document.getElementById('ob-slider-area')!);
    const error = document.getElementById('setup-auto-join-error')!;
    // The message takes 60px of the 300px, a wider text gives back 20px and no
    // text 100px. Then only the dots have no room, which the first screen allows.
    const end = () =>
      260 +
      (error.hidden ? 0 : 60) -
      (invite.classList.contains('is-wide') ? 20 : 0) -
      (invite.classList.contains('has-no-text-room') ? 100 : 0);
    Object.defineProperty(invite, 'clientHeight', { configurable: true, value: 300 });
    invite.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    document.getElementById('ob-slider-viewport')!.getBoundingClientRect = () =>
      ({ bottom: end() }) as DOMRect;
    document.getElementById('ob-dots')!.getBoundingClientRect = () =>
      ({ bottom: end() + 30 }) as DOMRect;
    // Left from the first screen, which the slides came from.
    welcome.classList.add('is-tight');

    const controller = new AbortController();
    onTestFinished(() => controller.abort());
    initObCarousel(controller.signal);
    setupSetGuestJoinError('Could not join', true);
    expect([...invite.classList]).toEqual(['has-no-text-room']);
    expect(welcome.classList).toHaveLength(0);
    setupSetGuestJoinError(null, true);
    expect(invite.classList).toHaveLength(0);
  });

  it('moves the other way in a right-to-left document, follows a language change and mirrors the swipe', async () => {
    document.documentElement.setAttribute('dir', 'rtl');
    onTestFinished(() => document.documentElement.removeAttribute('dir'));
    renderCarouselFixture();
    const controller = new AbortController();
    onTestFinished(() => controller.abort());
    initObCarousel(controller.signal);
    const viewport = document.getElementById('ob-slider-viewport')!;
    const track = document.getElementById('ob-slider-track')!;

    // The slides run from right to left, so the next one comes in from the
    // left: the track moves right, the way the mirrored arrows point.
    document.getElementById('ob-next')?.click();
    expect(track.style.transform).toBe('translateX(100%)');

    // A finger moving right brings in the next slide; moving left, the
    // previous one.
    const owner = { identifier: 1, clientX: 100 };
    dispatchTouches(viewport, 'touchstart', [owner], [owner]);
    dispatchTouches(viewport, 'touchend', [], [{ ...owner, clientX: 200 }]);
    expect(track.style.transform).toBe('translateX(200%)');
    dispatchTouches(viewport, 'touchstart', [owner], [{ ...owner, clientX: 200 }]);
    dispatchTouches(viewport, 'touchend', [], [owner]);
    expect(track.style.transform).toBe('translateX(100%)');

    // Switching to a left-to-right language keeps the slide in view, as soon
    // as the direction changes and without a sweep across the slides.
    document.documentElement.setAttribute('dir', 'ltr');
    await Promise.resolve();
    expect(track.style.transform).toBe('translateX(-100%)');
    expect(track.style.transition).toBe('');
    bus.emit('i18n:changed', 'en');
    expect(track.style.transform).toBe('translateX(-100%)');
    controller.abort();
  });
});

describe('setup greeting reveal', () => {
  it('keeps the greeting and language trigger separate from the room-choice prompt', async () => {
    const markup = await readFile('index.html', 'utf8');
    const headerStart = markup.indexOf('<div id="setup-welcome-header"');
    const headerEnd = markup.indexOf('<div id="ob-slider-area"', headerStart);
    const header = markup.slice(headerStart, headerEnd);

    // Authored greeting-first: the language button works from the first frame.
    expect(header).toContain('class="setup-brand-greeting-stage is-greeting-visible"');
    expect(header).toContain('<div class="setup-greeting-row is-visible">');
    expect(header).toContain('<h2 class="setup-greeting-heading">');
    expect(header).toContain(
      '<span class="setup-greeting-text" id="setup-greeting-text" data-i18n="setup.greeting">Hello!</span>',
    );
    expect(header).toContain('data-i18n="setup.greeting"');
    expect(header).toContain('data-setup-language-trigger');
    expect(header).toContain('aria-haspopup="dialog"');
    expect(header).toContain('aria-controls="language-dialog-overlay"');
    expect(header).toContain('data-i18n-aria-label="settings.language_select_aria"');
    // A screen reader reads the greeting, then what the button does.
    expect(header).toContain('aria-labelledby="setup-greeting-text setup-language-button"');
    expect(header.indexOf('data-i18n="setup.greeting"')).toBeLessThan(
      header.indexOf('data-i18n="setup.hello_select_role"'),
    );
  });

  it('reads the visible greeting of every language button before what it does', async () => {
    document.documentElement.innerHTML = await readFile('index.html', 'utf8');
    const buttons = [...document.querySelectorAll('[data-setup-language-trigger]')];

    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      const [greetingId, ownId, ...rest] = (button.getAttribute('aria-labelledby') ?? '').split(
        ' ',
      );
      expect(document.getElementById(greetingId)).toBe(
        button.querySelector('.setup-greeting-text'),
      );
      expect(document.getElementById(ownId)).toBe(button);
      expect(button.getAttribute('aria-label')).toBe('Open language list');
      expect(rest).toEqual([]);
    }
  });

  it('greets from the first frame: the wordmark draws on the boot splash instead', async () => {
    const source = await readFile('src/ui/setup.ts', 'utf8');
    const shared = await readFile('src/ui/setup-shared.ts', 'utf8');
    const runtime = await readFile('browser/classic-runtime/wordmark-anim.ts', 'utf8');
    const stylesheet = await readFile('css/style.css', 'utf8');
    const markup = await readFile('index.html', 'utf8');

    // No wait for a drawing (owner decision 2026-11-15: the language could
    // only change once the welcome wordmark had drawn). The markup is authored
    // greeting-first, so setup changes nothing about it.
    expect(source).not.toMatch(
      /SETUP_GREETING_|SETUP_LOGO_DRAW_|armSetupGreeting|revealSetupGreeting|is-greeting-visible/u,
    );
    for (const file of [source, shared, runtime]) {
      expect(file).not.toMatch(
        /mxqr:wordmark-(?:start|refresh|draw-complete)|data-wordmark-start-requested/u,
      );
    }
    // The start screen has no wordmark of its own.
    const headerStart = markup.indexOf('<div id="setup-welcome-header"');
    expect(headerStart).toBeGreaterThan(-1);
    const header = markup.slice(
      headerStart,
      markup.indexOf('<div id="ob-slider-area"', headerStart),
    );
    expect(header).not.toContain('logo-welcome');
    expect(stylesheet).not.toContain('.logo-welcome');
    expect(stylesheet).toContain('.setup-greeting-row.is-visible');
  });

  it('crossfades the host placeholder QR into the invitation QR at 0.36s out and 0.48s in', async () => {
    const markup = await readFile('index.html', 'utf8');
    const stylesheet = await readFile('css/style.css', 'utf8');
    const setupShared = await readFile('src/ui/setup-shared.ts', 'utf8');

    expect(markup).toContain('id="setup-host-invite-stage"');
    expect(markup).toContain('id="setup-host-qr-placeholder"');
    expect(markup).toContain('id="setup-host-qr"');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    expect(
      parsed.querySelector('.setup-host-qr-loading-spinner.is-paused.setup-qr-indicator'),
    ).toBeTruthy();
    expect(
      parsed.querySelector('.setup-qr-join-spinner.is-paused.setup-qr-indicator'),
    ).toBeTruthy();
    expect(parsed.querySelector('.setup-qr-scan-symbol.setup-qr-indicator')).toBeTruthy();
    expect(stylesheet).toContain(
      'html.is-booting :not(.app-entrance):not(.setup-qr-indicator):not(.setup-host-qr),',
    );
    expect(stylesheet).toContain('.setup-qr-join-spinner.is-paused,');
    expect(stylesheet).toContain(
      '.setup-host-invite-stage.is-room-qr-visible > .setup-host-qr-placeholder',
    );
    expect(stylesheet).toContain(
      '.setup-host-invite-stage.is-room-qr-visible > .setup-host-qr-room',
    );
    expect(stylesheet).toContain('opacity 0.36s ease-in');
    expect(stylesheet).toContain('opacity 0.48s ease-out');
    expect(stylesheet).toContain('.setup-host-qr {');
    expect(stylesheet).toContain(
      '.setup-host-invite-stage.is-room-qr-loading > .setup-host-qr-loading-spinner',
    );
    expect(stylesheet).toMatch(
      /\.setup-host-qr-loading-spinner,\s*\.setup-qr-join-spinner\s*{[^}]*--material-elastic-size:\s*42px;[^}]*color:\s*var\(--text-main\);/s,
    );
    expect(stylesheet).not.toContain('.setup-host-qr-loading-spinner::before');
    expect(stylesheet).toContain(".setup-qr-scan-button[aria-busy='true'] .setup-qr-join-spinner");
    expect(stylesheet).toContain('transition: none !important;');
    expect(stylesheet).toContain('@media (max-width: 719.98px) and (orientation: portrait)');
    expect(
      stylesheet.indexOf('@media (max-width: 719.98px) and (orientation: portrait)'),
    ).toBeGreaterThan(stylesheet.indexOf('.setup-code-area-bottom {\n    margin-top: 40px;'));
    expect(stylesheet).toContain('margin-top: 14px;');
    expect(stylesheet).toContain('padding-top: 6px;');
    expect(setupShared).toContain("el.querySelector('.setup-host-invite-stage')");
  });

  it('keeps exact reveal geometry in nonpainting definitions', async () => {
    const markup = await readFile('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    // Only the boot splash draws; every other wordmark is the static silhouette.
    const strokes = Array.from(
      parsed.querySelectorAll<SVGElement>('.boot-splash-logo defs [data-wordmark-strokes] > .wl'),
    );
    expect(parsed.querySelectorAll('[data-wordmark-strokes]')).toHaveLength(1);
    expect(parsed.querySelectorAll('.logo-welcome defs')).toHaveLength(0);

    expect(strokes).toHaveLength(36);
    expect(strokes[0]).toMatchObject({ dataset: { wt: '0', wd: '1080' } });
    expect(parsed.querySelectorAll('.boot-splash-logo > .wl')).toHaveLength(0);
    expect(parsed.querySelectorAll('.boot-splash-logo > .wg')).toHaveLength(1);
    expect(strokes[0]?.getAttribute('height')).toBe('4.5');
    expect(strokes[5]?.getAttribute('y')).toBe('30.8');
    expect(strokes[9]?.getAttribute('height')).toBe('4.5');
    expect(strokes[20]?.getAttribute('x')).toBe('153.95');
    expect(strokes[20]?.getAttribute('y')).toBe('35.3');
    expect(strokes[24]?.getAttribute('width')).toBe('4.5');
    expect(strokes[26]?.getAttribute('x')).toBe('205.7');
    expect(strokes[32]?.getAttribute('points')).toContain('223.8 26.3');
  });

  it('uses opacity-transitioned language-list edge gradients instead of mask swaps', async () => {
    const markup = await readFile('index.html', 'utf8');
    const stylesheet = await readFile('css/style.css', 'utf8');
    const languageStylesStart = stylesheet.indexOf('.language-list-frame');
    const languageStylesEnd = stylesheet.indexOf('.language-option {', languageStylesStart);
    const languageStyles = stylesheet.slice(languageStylesStart, languageStylesEnd);

    expect(markup).toContain('class="language-list-frame"');
    expect(markup).toContain('class="language-list-edge language-list-edge-top"');
    expect(markup).toContain('class="language-list-edge language-list-edge-bottom"');
    expect(languageStyles).toContain('.language-list.can-scroll-up ~ .language-list-edge-top');
    expect(languageStyles).toContain('.language-list.can-scroll-down ~ .language-list-edge-bottom');
    expect(languageStyles).toContain('transition: opacity 0.2s ease;');
    // The dialog choice list shares these fades, so each rule may list it too.
    expect(languageStyles).toMatch(
      /\.language-list-edge-top(?:,\s*\.dialog-choice-edge-top)?\s*{[^}]*top:\s*-1px;/s,
    );
    expect(languageStyles).toMatch(
      /\.language-list-edge-bottom(?:,\s*\.dialog-choice-edge-bottom)?\s*{[^}]*bottom:\s*-1px;/s,
    );
    expect(
      languageStyles.match(/height:\s*calc\(var\(--language-list-fade-size\) \+ 1px\);/g),
    ).toHaveLength(2);
    expect(languageStyles.match(/var\(--glass-bg\) 1px/g)).toHaveLength(2);
    expect(languageStyles).not.toContain('mask-image');
  });
});

describe('setup recovery accessibility', () => {
  it('replaces the QR camera action with the canonical spinner while joining', () => {
    document.body.innerHTML = `
      <input id="setup-join-code">
      <button id="btn-setup-qr-scan" aria-busy="false">
        <svg class="setup-qr-scan-symbol"></svg>
        <span class="material-elastic-spinner setup-qr-join-spinner is-paused" aria-hidden="true"></span>
      </button>
      <div id="setup-role-grid"></div>
    `;

    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    const scanButton = document.getElementById('btn-setup-qr-scan') as HTMLButtonElement;
    const spinner = scanButton.querySelector<HTMLElement>('.setup-qr-join-spinner')!;

    setupSetGuestJoinBusy(true);
    expect(input.disabled).toBe(true);
    expect(scanButton.disabled).toBe(true);
    expect(scanButton.getAttribute('aria-busy')).toBe('true');
    expect(spinner.classList.contains('is-paused')).toBe(false);

    setupSetGuestJoinBusy(false);
    expect(input.disabled).toBe(false);
    expect(scanButton.disabled).toBe(false);
    expect(scanButton.getAttribute('aria-busy')).toBe('false');
    // Spinner stays running through its fade-out until visibility finishes transitioning.
    expect(spinner.classList.contains('is-paused')).toBe(false);
    const visibilityEnd = new Event('transitionend');
    Object.defineProperty(visibilityEnd, 'propertyName', { value: 'visibility' });
    spinner.dispatchEvent(visibilityEnd);
    expect(spinner.classList.contains('is-paused')).toBe(true);
  });

  it('keeps join-role visual and pressed states synchronized through selection and reset', async () => {
    const markup = await readFile('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const initialOptions = [
      ...parsed.querySelectorAll<HTMLButtonElement>('#setup-role-grid [data-join-ch]'),
    ];

    expect(initialOptions).toHaveLength(4);
    expect(initialOptions.every((option) => option.getAttribute('aria-pressed') === 'false')).toBe(
      true,
    );

    document.body.innerHTML = parsed.getElementById('setup-role-grid')?.outerHTML ?? '';
    const options = () => [
      ...document.querySelectorAll<HTMLButtonElement>('#setup-role-grid [data-join-ch]'),
    ];

    setupHighlightJoinRole(-1);
    expect(
      options().map((option) => [option.classList.contains('selected'), option.ariaPressed]),
    ).toEqual([
      [true, 'true'],
      [false, 'false'],
      [false, 'false'],
      [false, 'false'],
    ]);

    setupHighlightJoinRole(2);
    expect(
      options().map((option) => [option.classList.contains('selected'), option.ariaPressed]),
    ).toEqual([
      [false, 'false'],
      [false, 'false'],
      [true, 'true'],
      [false, 'false'],
    ]);

    setupHighlightJoinRole(null);
    expect(options().every((option) => !option.classList.contains('selected'))).toBe(true);
    expect(options().every((option) => option.getAttribute('aria-pressed') === 'false')).toBe(true);
  });

  it('links an inline failure state to the code field and labels icon-only Back', () => {
    document.body.innerHTML = `
      <input id="setup-join-code" aria-describedby="setup-guest-error">
      <p id="setup-guest-error" role="alert" hidden></p>
      <p id="setup-auto-join-error" role="alert" hidden></p>
      <div id="setup-actions"></div>
    `;

    setupSetGuestJoinError('Could not reach the room.');
    setupRenderActions([
      {
        id: 'btn-setup-back',
        html: '<svg></svg>',
        ariaLabelKey: 'dialog.go_back',
        kind: 'icon-only',
      },
    ]);

    const input = document.getElementById('setup-join-code');
    const error = document.getElementById('setup-guest-error');
    const autoJoinError = document.getElementById('setup-auto-join-error');
    const back = document.getElementById('btn-setup-back');
    // A connection failure paints only the line (owner decision 2026-11-03):
    // the typed code is not wrong, so the field is not marked invalid.
    expect(input?.hasAttribute('aria-invalid')).toBe(false);
    expect(input?.getAttribute('aria-describedby')).toBe('setup-guest-error');
    expect(error?.hidden).toBe(false);
    expect(error?.getAttribute('role')).toBe('alert');
    expect(back?.getAttribute('aria-label')).toBe('dialog.go_back');
    // The declared key is what retranslates the label on a language change.
    expect(back?.getAttribute('data-i18n-aria-label')).toBe('dialog.go_back');

    // A wrong code (the six-digit check, a code no room answers) marks it.
    setupSetGuestJoinError('Check the code.', false, true);
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(error?.textContent).toBe('Check the code.');

    // The invite screen has no field: its line never marks the hidden input.
    setupSetGuestJoinError('Check the code.', true, true);
    expect(input?.hasAttribute('aria-invalid')).toBe(false);
    expect(error?.hidden).toBe(true);
    expect(autoJoinError?.hidden).toBe(false);

    setupSetGuestJoinError('Check the code.', false, true);
    setupSetGuestJoinError(null);
    expect(input?.hasAttribute('aria-invalid')).toBe(false);
    expect(error?.hidden).toBe(true);
    expect(autoJoinError?.hidden).toBe(true);
  });

  it('keeps dynamically rendered setup text bound to future language changes', () => {
    document.body.innerHTML = '<div id="setup-actions"></div>';

    setupRenderActions([{ id: 'btn-setup-host', textKey: 'setup.host_button' }]);

    const host = document.getElementById('btn-setup-host');
    expect(host?.textContent).toBe('setup.host_button');
    expect(host?.dataset.i18n).toBe('setup.host_button');
  });

  it('keeps invite-link failures in the dedicated alert without invalidating the code field', () => {
    document.body.innerHTML = `
      <input id="setup-join-code" aria-describedby="setup-guest-error">
      <p id="setup-guest-error" role="alert" hidden></p>
      <p id="setup-auto-join-error" role="alert" hidden></p>
    `;

    setupSetGuestJoinError('Could not reach the PRO room.', true);

    const input = document.getElementById('setup-join-code');
    const codeError = document.getElementById('setup-guest-error');
    const inviteError = document.getElementById('setup-auto-join-error');
    expect(input?.hasAttribute('aria-invalid')).toBe(false);
    expect(codeError?.hidden).toBe(true);
    expect(inviteError?.hidden).toBe(false);
    expect(inviteError?.textContent).toBe('Could not reach the PRO room.');
    expect(inviteError?.getAttribute('role')).toBe('alert');
  });

  it('rewrites the invite line with its code when the language changes', () => {
    document.body.innerHTML = '<p id="setup-auto-join-subtitle"></p>';
    const controller = new AbortController();
    onTestFinished(() => {
      controller.abort();
      vi.mocked(t).mockImplementation((key: string) => key);
    });
    let language = 'en';
    vi.mocked(t).mockImplementation(
      (key: string, params?: Record<string, unknown>) =>
        `${language} ${key} ${String(params?.['code'] ?? '')}`,
    );
    initObCarousel(controller.signal);
    setupSetAutoJoinCode('123456');
    const line = document.getElementById('setup-auto-join-subtitle');
    expect(line?.textContent).toBe('en setup.join_session_subtitle 123456');

    language = 'ja';
    bus.emit('i18n:changed', 'ja');

    expect(line?.textContent).toBe('ja setup.join_session_subtitle 123456');
  });

  it('counts the devices that joined before Start and says each change once', () => {
    document.body.innerHTML = `
      <p id="setup-host-devices" data-i18n="setup.connect_devices"></p>
      <p id="setup-host-code-status" role="status"></p>`;
    const controller = new AbortController();
    onTestFinished(() => {
      controller.abort();
      setState('network.connectedPeers', []);
      vi.mocked(t).mockImplementation((key: string) => key);
    });
    vi.mocked(t).mockImplementation(
      (key: string, params?: Record<string, unknown>) =>
        `${key} ${String(params?.['count'] ?? '')}`,
    );
    const peer = (id: string, status: string) => ({ id, status }) as unknown as ConnectedPeer;
    initObCarousel(controller.signal);
    const line = document.getElementById('setup-host-devices')!;
    const status = document.getElementById('setup-host-code-status')!;

    // A device still on its way in is not in the room yet.
    setState('network.connectedPeers', [peer('a', 'connecting')]);
    expect(line.textContent).toBe('setup.connect_devices ');
    expect(status.textContent).toBe('');

    setState('network.connectedPeers', [peer('a', 'connected')]);
    expect(line.textContent).toBe('connect.device_list 2');
    expect(line.hasAttribute('data-i18n')).toBe(false);
    expect(status.textContent).toBe('connect.device_list 2');

    status.textContent = '';
    setState('network.connectedPeers', [peer('a', 'connected')]);
    expect(status.textContent).toBe('');

    setState('network.connectedPeers', []);
    expect(line.getAttribute('data-i18n')).toBe('setup.connect_devices');
    expect(line.textContent).toBe('setup.connect_devices ');
  });

  it('keeps the height of the asking line, so the QR below stays when a device joins', () => {
    document.body.innerHTML = `
      <p id="setup-host-devices" data-i18n="setup.connect_devices"></p>
      <p id="setup-host-code-status" role="status"></p>`;
    const line = document.getElementById('setup-host-devices')!;
    // The asking line wraps to two lines in English and to three in German.
    let askingHeight = 48;
    Object.defineProperty(line, 'offsetHeight', {
      configurable: true,
      get: () =>
        Math.max(
          parseFloat(line.style.minHeight) || 0,
          line.textContent?.startsWith('setup.connect_devices') ? askingHeight : 24,
        ),
    });
    const controller = new AbortController();
    onTestFinished(() => {
      controller.abort();
      setState('network.connectedPeers', []);
    });
    const peer = (id: string) => ({ id, status: 'connected' }) as unknown as ConnectedPeer;
    initObCarousel(controller.signal);
    expect(line.style.minHeight).toBe('');

    setState('network.connectedPeers', [peer('a')]);
    expect(line.textContent).toBe('connect.device_list');
    expect(line.offsetHeight).toBe(48);
    setState('network.connectedPeers', [peer('a'), peer('b')]);
    expect(line.offsetHeight).toBe(48);

    askingHeight = 72;
    bus.emit('i18n:changed', 'de');
    expect(line.offsetHeight).toBe(72);
    askingHeight = 24;
    bus.emit('i18n:changed', 'ko');
    expect(line.offsetHeight).toBe(24);

    setState('network.connectedPeers', []);
    expect(line.style.minHeight).toBe('');
  });

  it('centers the invite-link failure panel in the desktop setup layout', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const desktopSetupStart = stylesheet.indexOf('/* Content areas: center vertically */');
    const desktopSetupEnd = stylesheet.indexOf('/* Content padding inside right panel */');
    expect(desktopSetupStart).toBeGreaterThanOrEqual(0);
    expect(desktopSetupEnd).toBeGreaterThan(desktopSetupStart);

    const centeredAreaRules = stylesheet.slice(desktopSetupStart, desktopSetupEnd);
    expect(centeredAreaRules).toContain('#setup-auto-join-area');
    expect(centeredAreaRules).toContain('justify-content: center;');
  });
});
