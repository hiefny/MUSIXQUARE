/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// platform.ts reads navigator.userAgent at import time, so each case installs
// its browser inputs before dynamically importing a reset module.

interface VisualViewportStub {
  width: number;
  height: number;
  offsetTop: number;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  dispatch(type: 'resize' | 'scroll'): void;
  setMediaLandscape(value: boolean): void;
}

function installIOSStandaloneViewport(options: {
  innerWidth: number;
  innerHeight: number;
  visualWidth?: number;
  visualHeight?: number;
  mediaLandscape?: boolean;
  screenWidth?: number;
  screenHeight?: number;
}): VisualViewportStub {
  Object.defineProperty(navigator, 'userAgent', {
    value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6_1 like Mac OS X)',
    configurable: true,
  });
  Object.defineProperty(navigator, 'platform', { value: 'iPhone', configurable: true });
  Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });
  Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
  Object.defineProperty(window, 'innerWidth', {
    value: options.innerWidth,
    configurable: true,
  });
  Object.defineProperty(window, 'innerHeight', {
    value: options.innerHeight,
    configurable: true,
  });
  Object.defineProperty(window.screen, 'width', {
    value: options.screenWidth ?? Math.min(options.innerWidth, options.innerHeight),
    configurable: true,
  });
  Object.defineProperty(window.screen, 'height', {
    value: options.screenHeight ?? Math.max(options.innerWidth, options.innerHeight),
    configurable: true,
  });

  const viewportListeners = new Map<string, EventListenerOrEventListenerObject[]>();
  let mediaLandscape = options.mediaLandscape ?? options.innerWidth > options.innerHeight;
  const visualViewport: VisualViewportStub = {
    width: options.visualWidth ?? options.innerWidth,
    height: options.visualHeight ?? options.innerHeight,
    offsetTop: 0,
    addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      const listeners = viewportListeners.get(type) ?? [];
      listeners.push(listener);
      viewportListeners.set(type, listeners);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      const listeners = viewportListeners.get(type) ?? [];
      viewportListeners.set(
        type,
        listeners.filter((candidate) => candidate !== listener),
      );
    }),
    dispatch(type) {
      const event = new Event(type);
      for (const listener of viewportListeners.get(type) ?? []) {
        if (typeof listener === 'function') listener(event);
        else listener.handleEvent(event);
      }
    },
    setMediaLandscape(value) {
      mediaLandscape = value;
    },
  };
  Object.defineProperty(window, 'visualViewport', {
    value: visualViewport,
    configurable: true,
  });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches:
        query === '(display-mode: standalone)'
          ? true
          : query === '(orientation: landscape)'
            ? mediaLandscape
            : false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  return visualViewport;
}

afterEach(async () => {
  try {
    const { platformViewportForTests } = await import('../platform.ts');
    platformViewportForTests.reset();
  } catch {
    /* noop */
  }
  vi.clearAllTimers();
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'visibilityState');
  document.body.replaceChildren();
  document.documentElement.className = '';
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-boot-hold');
});

describe('Platform Detection', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'userAgentData');
    document.body.style.removeProperty('--desktop-ui-scale');
  });

  describe('body rendered scale', () => {
    it('converts both large-screen density tiers back to body-local CSS pixels', async () => {
      const { getBodyRenderedScale, viewportLengthToBodyCssPixels } =
        await import('../platform.ts');

      document.body.style.setProperty('--desktop-ui-scale', '1.2');
      expect(getBodyRenderedScale()).toBe(1.2);
      expect(viewportLengthToBodyCssPixels(120)).toBeCloseTo(100);

      document.body.style.setProperty('--desktop-ui-scale', '1.5');
      expect(getBodyRenderedScale()).toBe(1.5);
      expect(viewportLengthToBodyCssPixels(150)).toBeCloseTo(100);
    });

    it('falls back to an identity scale for absent or invalid values', async () => {
      const { getBodyRenderedScale, viewportLengthToBodyCssPixels } =
        await import('../platform.ts');

      expect(getBodyRenderedScale()).toBe(1);
      document.body.style.setProperty('--desktop-ui-scale', '0');
      expect(getBodyRenderedScale()).toBe(1);
      expect(viewportLengthToBodyCssPixels(75)).toBe(75);
    });
  });

  describe('IS_IOS', () => {
    it('detects iPhone userAgent as iOS', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
        configurable: true,
      });
      const { IS_IOS, getDevicePlatform } = await import('../platform.ts');
      expect(IS_IOS).toBe(true);
      expect(getDevicePlatform()).toBe('ios');
    });

    it('cancels every Safari page-zoom gesture with non-passive listeners', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)',
        configurable: true,
      });
      vi.useFakeTimers();
      const addEventListener = vi.spyOn(document, 'addEventListener');

      try {
        const { initPlatform } = await import('../platform.ts');
        initPlatform();

        const gestureCalls = addEventListener.mock.calls.filter(([eventName]) =>
          String(eventName).startsWith('gesture'),
        );

        expect(gestureCalls.map(([eventName, _listener, options]) => [eventName, options])).toEqual(
          [
            ['gesturestart', { passive: false }],
            ['gesturechange', { passive: false }],
            ['gestureend', { passive: false }],
          ],
        );

        for (const [, listener] of gestureCalls) {
          const preventDefault = vi.fn();
          (listener as EventListener)({ preventDefault } as unknown as Event);
          expect(preventDefault).toHaveBeenCalledOnce();
        }
      } finally {
        vi.clearAllTimers();
        vi.useRealTimers();
      }
    });

    it('detects iPad userAgent as iOS', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)',
        configurable: true,
      });
      const { IS_IOS } = await import('../platform.ts');
      expect(IS_IOS).toBe(true);
    });

    it('detects iPad Pro (MacIntel + touch) as iOS', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        configurable: true,
      });
      Object.defineProperty(navigator, 'platform', {
        value: 'MacIntel',
        configurable: true,
      });
      Object.defineProperty(navigator, 'maxTouchPoints', {
        value: 5,
        configurable: true,
      });
      const { IS_IOS } = await import('../platform.ts');
      expect(IS_IOS).toBe(true);
    });

    it('does not flag desktop Chrome as iOS', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120',
        configurable: true,
      });
      Object.defineProperty(navigator, 'platform', {
        value: 'Win32',
        configurable: true,
      });
      Object.defineProperty(navigator, 'maxTouchPoints', {
        value: 0,
        configurable: true,
      });
      const { IS_IOS } = await import('../platform.ts');
      expect(IS_IOS).toBe(false);
    });
  });

  describe('IS_ANDROID', () => {
    it('detects Android userAgent', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120',
        configurable: true,
      });
      const { IS_ANDROID, getDevicePlatform } = await import('../platform.ts');
      expect(IS_ANDROID).toBe(true);
      expect(getDevicePlatform()).toBe('android');
    });

    it.each([
      {
        label: 'Android tablet with a desktop Linux UA and explicit Android hint',
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140',
        platform: 'Linux x86_64',
        hint: 'Android',
        touchPoints: 10,
        expected: 'android',
      },
      {
        label: 'Android UA token even when the hint reports Linux',
        userAgent: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140',
        platform: 'Linux armv8l',
        hint: 'Linux',
        touchPoints: 10,
        expected: 'android',
      },
      {
        label: 'touchscreen Linux with no Android evidence',
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140',
        platform: 'Linux x86_64',
        hint: 'Linux',
        touchPoints: 10,
        expected: 'linux',
      },
      {
        label: 'touchscreen Linux without client hints',
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140',
        platform: 'Linux x86_64',
        hint: undefined,
        touchPoints: 10,
        expected: 'linux',
      },
      {
        label: 'Windows tablet with an explicit Windows hint',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140',
        platform: 'Win32',
        hint: 'Windows',
        touchPoints: 10,
        expected: 'windows',
      },
      {
        label: 'iPad desktop mode without client hints',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        platform: 'MacIntel',
        hint: undefined,
        touchPoints: 5,
        expected: 'ios',
      },
    ])('classifies $label conservatively', async (input) => {
      Object.defineProperties(navigator, {
        userAgent: { value: input.userAgent, configurable: true },
        platform: { value: input.platform, configurable: true },
        maxTouchPoints: { value: input.touchPoints, configurable: true },
        userAgentData: {
          value: input.hint === undefined ? undefined : { platform: input.hint },
          configurable: true,
        },
      });
      const { IS_ANDROID, IS_IOS, IS_WINDOWS, getDevicePlatform } = await import('../platform.ts');
      expect(IS_ANDROID).toBe(input.expected === 'android');
      expect(IS_IOS).toBe(input.expected === 'ios');
      expect(IS_WINDOWS).toBe(input.expected === 'windows');
      expect(getDevicePlatform()).toBe(input.expected);
    });

    it('does not flag iOS as Android', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
        configurable: true,
      });
      const { IS_ANDROID } = await import('../platform.ts');
      expect(IS_ANDROID).toBe(false);
    });
  });

  describe('IS_WINDOWS', () => {
    it('detects Windows userAgent as Windows', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120',
        configurable: true,
      });
      Object.defineProperty(navigator, 'platform', {
        value: 'Win32',
        configurable: true,
      });
      const { IS_WINDOWS, getDevicePlatform } = await import('../platform.ts');
      expect(IS_WINDOWS).toBe(true);
      expect(getDevicePlatform()).toBe('windows');
    });

    it('does not flag Android as Windows', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120',
        configurable: true,
      });
      Object.defineProperty(navigator, 'platform', {
        value: 'Linux armv8l',
        configurable: true,
      });
      const { IS_WINDOWS } = await import('../platform.ts');
      expect(IS_WINDOWS).toBe(false);
    });
  });

  describe('coarse device platform', () => {
    it('accepts only the six room-visible platform categories', async () => {
      const { normalizeDevicePlatform } = await import('../platform.ts');
      for (const platform of ['ios', 'android', 'windows', 'macos', 'linux', 'other'] as const) {
        expect(normalizeDevicePlatform(platform)).toBe(platform);
      }
      expect(normalizeDevicePlatform('IOS')).toBe('other');
      expect(normalizeDevicePlatform(' ios ')).toBe('other');
      expect(normalizeDevicePlatform({ platform: 'ios' })).toBe('other');
      expect(normalizeDevicePlatform(null)).toBe('other');
    });

    it('reports macOS without exposing a raw user agent', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        configurable: true,
      });
      Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });
      Object.defineProperty(navigator, 'maxTouchPoints', { value: 0, configurable: true });
      const { getDevicePlatform } = await import('../platform.ts');
      expect(getDevicePlatform()).toBe('macos');
    });

    it('reports Linux and falls back to other for unknown platforms', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (X11; Linux x86_64)',
        configurable: true,
      });
      Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64', configurable: true });
      Object.defineProperty(navigator, 'maxTouchPoints', { value: 0, configurable: true });
      let platform = await import('../platform.ts');
      expect(platform.getDevicePlatform()).toBe('linux');

      vi.resetModules();
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (UnknownOS)',
        configurable: true,
      });
      Object.defineProperty(navigator, 'platform', { value: '', configurable: true });
      platform = await import('../platform.ts');
      expect(platform.getDevicePlatform()).toBe('other');
    });
  });

  describe('standalone display mode', () => {
    const stubDisplayModeQuery = (standalone: boolean) => {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: vi.fn((query: string) => ({
          matches: query === '(display-mode: standalone)' ? standalone : false,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })),
      });
    };
    const rootClasses = () => document.documentElement.classList;

    it('leaves a normal browser tab unmarked', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Windows NT 10.0)',
        configurable: true,
      });
      Object.defineProperty(navigator, 'standalone', { value: undefined, configurable: true });
      stubDisplayModeQuery(false);
      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();
      expect(rootClasses().contains('standalone')).toBe(false);
      expect(rootClasses().contains('ios-standalone')).toBe(false);
    });

    it('marks an iOS home-screen app from navigator.standalone', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)',
        configurable: true,
      });
      Object.defineProperty(navigator, 'standalone', {
        value: true,
        configurable: true,
      });
      stubDisplayModeQuery(false);
      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();
      expect(rootClasses().contains('standalone')).toBe(true);
      expect(rootClasses().contains('ios-standalone')).toBe(true);
    });

    it('marks an installed app from the display-mode query', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Windows NT 10.0)',
        configurable: true,
      });
      Object.defineProperty(navigator, 'standalone', { value: undefined, configurable: true });
      stubDisplayModeQuery(true);
      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();
      expect(rootClasses().contains('standalone')).toBe(true);
      expect(rootClasses().contains('ios-standalone')).toBe(false);
    });
  });

  describe('iOS standalone viewport reconciliation', () => {
    it('covers a cold landscape surface when visualViewport and root omit the safe area', async () => {
      installIOSStandaloneViewport({
        innerWidth: 852,
        innerHeight: 393,
        visualHeight: 372,
        mediaLandscape: false,
        screenHeight: 852,
      });
      Object.defineProperty(document.documentElement, 'clientHeight', {
        value: 372,
        configurable: true,
      });

      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();

      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('393px');
      expect(document.documentElement.style.height).toBe('');
      expect(document.documentElement.classList.contains('ios-standalone')).toBe(true);
      platformViewportForTests.reset();
    });

    it('uses geometry instead of a stale landscape media query in portrait', async () => {
      installIOSStandaloneViewport({
        innerWidth: 393,
        innerHeight: 852,
        visualHeight: 820,
        mediaLandscape: true,
        screenHeight: 852,
      });

      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();

      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('852px');
      expect(document.documentElement.style.height).toBe('852px');
      platformViewportForTests.reset();
    });

    it('uses the CSS layout probe when the initial inner height is orientation-stale', async () => {
      installIOSStandaloneViewport({
        innerWidth: 852,
        innerHeight: 852,
        visualWidth: 852,
        visualHeight: 372,
        mediaLandscape: true,
        screenHeight: 852,
      });
      const offsetWidth = vi
        .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return this.style.width === '100vw' ? 852 : 0;
        });
      const offsetHeight = vi
        .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return this.style.height === '100vh' ? 393 : 0;
        });

      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();

      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('393px');
      expect(document.documentElement.style.height).toBe('');
      offsetWidth.mockRestore();
      offsetHeight.mockRestore();
      platformViewportForTests.reset();
    });

    it('rejects an implausibly tall 100vh probe instead of moving the sidebar off-screen', async () => {
      installIOSStandaloneViewport({
        innerWidth: 852,
        innerHeight: 393,
        visualHeight: 372,
      });
      const offsetWidth = vi
        .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return this.style.width === '100vw' ? 852 : 0;
        });
      const offsetHeight = vi
        .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return this.style.height === '100vh' ? 844 : 0;
        });

      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();

      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('393px');
      offsetWidth.mockRestore();
      offsetHeight.mockRestore();
      platformViewportForTests.reset();
    });

    it('preserves the committed height while every cold landscape signal is transitional', async () => {
      installIOSStandaloneViewport({
        innerWidth: 852,
        innerHeight: 852,
        visualWidth: 852,
        visualHeight: 100,
        mediaLandscape: true,
      });
      document.documentElement.style.setProperty('--app-height', '390px');
      const offsetWidth = vi
        .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return this.style.width === '100vw' ? 852 : 0;
        });
      const offsetHeight = vi
        .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return this.style.height === '100vh' ? 393 : 0;
        });

      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();

      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('390px');
      offsetWidth.mockRestore();
      offsetHeight.mockRestore();
      platformViewportForTests.reset();
    });

    it.each([
      {
        window: 'a first screen short by the home indicator strip',
        innerWidth: 390,
        innerHeight: 810,
        screenWidth: 390,
        screenHeight: 844,
        height: 844,
      },
      {
        window: 'half of an iPad held sideways',
        innerWidth: 590,
        innerHeight: 820,
        screenWidth: 820,
        screenHeight: 1180,
        height: 820,
      },
      {
        window: 'a tall small window on an iPad',
        innerWidth: 500,
        innerHeight: 900,
        screenWidth: 820,
        screenHeight: 1180,
        height: 900,
      },
      {
        window: 'a window as wide as the screen and much shorter',
        innerWidth: 820,
        innerHeight: 1000,
        screenWidth: 820,
        screenHeight: 1180,
        height: 1000,
      },
    ])('gives $window its own height', async ({ height, ...options }) => {
      installIOSStandaloneViewport({ ...options });

      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();

      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe(`${height}px`);
      expect(document.documentElement.style.height).toBe(`${height}px`);
    });

    it.each(['range', 'checkbox', 'button', 'readonly'])(
      'takes a smaller window for a keyboard only from a text field, not a focused %s input',
      async (kind) => {
        const visualViewport = installIOSStandaloneViewport({
          innerWidth: 590,
          innerHeight: 820,
          screenWidth: 820,
          screenHeight: 1180,
        });
        const control = document.createElement('input');
        if (kind === 'readonly') control.readOnly = true;
        else control.type = kind;
        const field = document.createElement('input');
        document.body.append(control, field);

        const { platformViewportForTests } = await import('../platform.ts');
        platformViewportForTests.updateNow();
        control.focus();
        Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });
        visualViewport.height = 600;
        platformViewportForTests.updateNow();
        expect(document.documentElement.classList.contains('keyboard-open')).toBe(false);
        expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('600px');

        field.focus();
        visualViewport.height = 300;
        platformViewportForTests.updateNow();
        expect(document.documentElement.classList.contains('keyboard-open')).toBe(true);
      },
    );

    it('takes a keyboard again on time when the device clock is set back after a start', async () => {
      vi.useFakeTimers();
      const visualViewport = installIOSStandaloneViewport({ innerWidth: 390, innerHeight: 844 });
      const field = document.createElement('input');
      document.body.append(field);
      const { initPlatform, platformViewportForTests } = await import('../platform.ts');
      initPlatform();
      vi.setSystemTime(Date.now() - 300_000);
      vi.advanceTimersByTime(1_400);
      platformViewportForTests.updateNow();
      field.focus();
      visualViewport.height = 500;
      platformViewportForTests.updateNow();
      expect(document.documentElement.classList.contains('keyboard-open')).toBe(true);
      vi.clearAllTimers();
      platformViewportForTests.reset();
    });

    it('publishes the part of the fixed layout a keyboard leaves visible', async () => {
      const visualViewport = installIOSStandaloneViewport({ innerWidth: 390, innerHeight: 844 });
      const field = document.createElement('input');
      document.body.append(field);
      const style = document.documentElement.style;

      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();
      field.focus();
      visualViewport.height = 500;
      platformViewportForTests.updateNow();
      expect(style.getPropertyValue('--keyboard-view-top')).toBe('0px');
      expect(style.getPropertyValue('--keyboard-overlap')).toBe('344px');

      // iOS scrolls the view down to a field the keyboard would cover.
      visualViewport.offsetTop = 120;
      platformViewportForTests.updateNow();
      expect(style.getPropertyValue('--keyboard-view-top')).toBe('120px');
      expect(style.getPropertyValue('--keyboard-overlap')).toBe('224px');

      // A browser that shrinks the page for the keyboard covers nothing.
      visualViewport.offsetTop = 0;
      Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true });
      platformViewportForTests.updateNow();
      expect(document.documentElement.classList.contains('keyboard-open')).toBe(true);
      expect(style.getPropertyValue('--keyboard-overlap')).toBe('0px');

      visualViewport.height = 844;
      Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
      platformViewportForTests.updateNow();
      expect(style.getPropertyValue('--keyboard-view-top')).toBe('0px');
      expect(style.getPropertyValue('--keyboard-overlap')).toBe('0px');
    });

    // Owner decision 2026-11-16: over an installed app's first screen that iOS
    // gives short by the home indicator strip, the boot splash (index.html's
    // head preflight marks data-boot-hold) stays over the app until that
    // screen has grown, so the app never shows on it and never jumps.
    it("ends the boot splash's hold once the first screen has grown to its kept height", async () => {
      installIOSStandaloneViewport({ innerWidth: 390, innerHeight: 810, screenHeight: 844 });
      const root = document.documentElement;
      root.setAttribute('data-boot-hold', '');
      root.style.setProperty('--boot-splash-height', '844px');

      const { platformViewportForTests } = await import('../platform.ts');
      platformViewportForTests.updateNow();
      expect(root.hasAttribute('data-boot-hold')).toBe(true);

      Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
      platformViewportForTests.updateNow();
      expect(root.hasAttribute('data-boot-hold')).toBe(false);
      platformViewportForTests.reset();
    });

    it("ends the boot splash's hold at the boot end when the first screen never grows, on its existing timers", async () => {
      vi.useFakeTimers();
      installIOSStandaloneViewport({ innerWidth: 390, innerHeight: 810, screenHeight: 844 });
      const root = document.documentElement;
      root.setAttribute('data-boot-hold', '');
      root.style.setProperty('--boot-splash-height', '844px');
      const rafCallbacks: FrameRequestCallback[] = [];
      let nextRafId = 1;
      const requestAnimationFrame = vi
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((callback: FrameRequestCallback) => {
          rafCallbacks.push(callback);
          return nextRafId++;
        });
      const flushAnimationFrames = (): void => {
        for (let callback = rafCallbacks.shift(); callback; callback = rafCallbacks.shift()) {
          callback(performance.now());
        }
      };

      const { initPlatform, platformViewportForTests } = await import('../platform.ts');
      initPlatform();
      flushAnimationFrames();
      expect(root.hasAttribute('data-boot-hold')).toBe(true);

      vi.advanceTimersByTime(1300);
      flushAnimationFrames();
      expect(root.hasAttribute('data-boot-hold')).toBe(true);

      vi.advanceTimersByTime(100);
      flushAnimationFrames();
      expect(root.hasAttribute('data-boot-hold')).toBe(false);
      expect(vi.getTimerCount()).toBe(0);

      requestAnimationFrame.mockRestore();
      platformViewportForTests.reset();
    });

    it("ends the boot splash's hold at once outside the installed iOS app", async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Windows NT 10.0)',
        configurable: true,
      });
      Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: vi.fn(() => ({
          matches: false,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })),
      });
      const root = document.documentElement;
      root.setAttribute('data-boot-hold', '');

      const { initPlatform, platformViewportForTests } = await import('../platform.ts');
      initPlatform();
      expect(root.hasAttribute('data-boot-hold')).toBe(false);
      platformViewportForTests.reset();
    });

    it('locks cold-start keyboard inference and settles with bounded timers only', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-08-27T00:00:00Z'));
      const visualViewport = installIOSStandaloneViewport({
        innerWidth: 852,
        innerHeight: 370,
        visualHeight: 260,
        mediaLandscape: false,
      });
      document.documentElement.classList.add('keyboard-open');
      const rafCallbacks: FrameRequestCallback[] = [];
      let nextRafId = 1;
      const requestAnimationFrame = vi
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((callback: FrameRequestCallback) => {
          rafCallbacks.push(callback);
          return nextRafId++;
        });
      const flushAnimationFrames = (): void => {
        for (let callback = rafCallbacks.shift(); callback; callback = rafCallbacks.shift()) {
          callback(performance.now());
        }
      };

      const { initPlatform, platformViewportForTests } = await import('../platform.ts');
      const { getManagedTimer } = await import('../timers.ts');
      initPlatform();
      flushAnimationFrames();

      expect(document.documentElement.classList.contains('keyboard-open')).toBe(false);
      expect(document.documentElement.style.getPropertyValue('--keyboard-overlap')).toBe('0px');
      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('370px');
      expect(getManagedTimer('boot-height-ios-300')).not.toBeNull();
      expect(getManagedTimer('boot-height-ios-1300')).not.toBeNull();
      expect(getManagedTimer('boot-end')).not.toBeNull();

      Object.defineProperty(window, 'innerHeight', { value: 393, configurable: true });
      visualViewport.height = 372;
      vi.advanceTimersByTime(300);
      flushAnimationFrames();
      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('393px');
      expect(getManagedTimer('boot-height-ios-300')).toBeNull();

      vi.advanceTimersByTime(1000);
      flushAnimationFrames();
      expect(document.documentElement.classList.contains('keyboard-open')).toBe(false);
      expect(getManagedTimer('boot-height-ios-1300')).toBeNull();
      expect(getManagedTimer('boot-end')).not.toBeNull();

      vi.advanceTimersByTime(100);
      flushAnimationFrames();
      expect(getManagedTimer('boot-end')).toBeNull();
      expect(vi.getTimerCount()).toBe(0);

      requestAnimationFrame.mockRestore();
      platformViewportForTests.reset();
    });

    it('reconciles a viewport resize that arrives before editable focus', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-08-27T00:00:00Z'));
      const visualViewport = installIOSStandaloneViewport({
        innerWidth: 852,
        innerHeight: 393,
        visualHeight: 393,
      });
      const input = document.createElement('input');
      document.body.appendChild(input);
      const rafCallbacks: FrameRequestCallback[] = [];
      const requestAnimationFrame = vi
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((callback: FrameRequestCallback) => {
          rafCallbacks.push(callback);
          return rafCallbacks.length;
        });
      const flushAnimationFrames = (): void => {
        for (let callback = rafCallbacks.shift(); callback; callback = rafCallbacks.shift()) {
          callback(performance.now());
        }
      };

      const { initPlatform, platformViewportForTests } = await import('../platform.ts');
      initPlatform();
      flushAnimationFrames();
      vi.advanceTimersByTime(1400);
      flushAnimationFrames();
      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('393px');

      visualViewport.height = 250;
      visualViewport.dispatch('resize');
      flushAnimationFrames();
      expect(document.documentElement.classList.contains('keyboard-open')).toBe(false);

      input.focus();
      flushAnimationFrames();
      expect(document.documentElement.classList.contains('keyboard-open')).toBe(true);
      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('393px');

      visualViewport.height = 393;
      visualViewport.dispatch('resize');
      flushAnimationFrames();
      expect(document.documentElement.classList.contains('keyboard-open')).toBe(false);

      vi.advanceTimersByTime(400);
      flushAnimationFrames();
      expect(vi.getTimerCount()).toBe(0);
      requestAnimationFrame.mockRestore();
      platformViewportForTests.reset();
    });

    it('accepts an agreed portrait rotation after a focused landscape page resumes', async () => {
      vi.useFakeTimers();
      const visualViewport = installIOSStandaloneViewport({
        innerWidth: 852,
        innerHeight: 393,
        visualWidth: 852,
        visualHeight: 393,
        mediaLandscape: true,
        screenHeight: 852,
      });
      const input = document.createElement('input');
      document.body.appendChild(input);
      const rafCallbacks: FrameRequestCallback[] = [];
      const requestAnimationFrame = vi
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((callback: FrameRequestCallback) => {
          rafCallbacks.push(callback);
          return rafCallbacks.length;
        });
      const flushAnimationFrames = (): void => {
        for (let callback = rafCallbacks.shift(); callback; callback = rafCallbacks.shift()) {
          callback(performance.now());
        }
      };

      const { initPlatform, platformViewportForTests } = await import('../platform.ts');
      initPlatform();
      flushAnimationFrames();
      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('393px');
      expect(document.documentElement.style.height).toBe('');

      input.focus();
      Object.defineProperty(window, 'innerWidth', { value: 393, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 852, configurable: true });
      visualViewport.width = 393;
      visualViewport.height = 820;
      visualViewport.setMediaLandscape(false);
      window.dispatchEvent(new Event('pageshow'));
      flushAnimationFrames();

      expect(document.documentElement.classList.contains('keyboard-open')).toBe(false);
      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('852px');
      expect(document.documentElement.style.height).toBe('852px');

      vi.clearAllTimers();
      requestAnimationFrame.mockRestore();
      platformViewportForTests.reset();
    });

    it('resets the portrait keyboard baseline when a focused page resumes in landscape', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-08-27T00:00:00Z'));
      const visualViewport = installIOSStandaloneViewport({
        innerWidth: 393,
        innerHeight: 852,
        visualWidth: 393,
        visualHeight: 820,
        mediaLandscape: false,
        screenHeight: 852,
      });
      const input = document.createElement('input');
      document.body.appendChild(input);
      const rafCallbacks: FrameRequestCallback[] = [];
      const requestAnimationFrame = vi
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((callback: FrameRequestCallback) => {
          rafCallbacks.push(callback);
          return rafCallbacks.length;
        });
      const flushAnimationFrames = (): void => {
        for (let callback = rafCallbacks.shift(); callback; callback = rafCallbacks.shift()) {
          callback(performance.now());
        }
      };

      const { initPlatform, platformViewportForTests } = await import('../platform.ts');
      initPlatform();
      flushAnimationFrames();
      vi.advanceTimersByTime(1400);
      flushAnimationFrames();
      input.focus();
      flushAnimationFrames();

      Object.defineProperty(window, 'innerWidth', { value: 852, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 393, configurable: true });
      visualViewport.width = 852;
      visualViewport.height = 372;
      visualViewport.setMediaLandscape(true);
      window.dispatchEvent(new Event('pageshow'));
      flushAnimationFrames();

      expect(document.documentElement.classList.contains('keyboard-open')).toBe(false);
      expect(document.documentElement.style.getPropertyValue('--keyboard-overlap')).toBe('0px');
      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('393px');
      expect(document.documentElement.style.height).toBe('');

      vi.clearAllTimers();
      requestAnimationFrame.mockRestore();
      platformViewportForTests.reset();
    });

    it('does not mistake a focused portrait keyboard for a resumed landscape rotation', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-08-27T00:00:00Z'));
      const visualViewport = installIOSStandaloneViewport({
        innerWidth: 393,
        innerHeight: 852,
        visualWidth: 393,
        visualHeight: 820,
        mediaLandscape: false,
        screenHeight: 852,
      });
      const input = document.createElement('input');
      document.body.appendChild(input);
      const rafCallbacks: FrameRequestCallback[] = [];
      const requestAnimationFrame = vi
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((callback: FrameRequestCallback) => {
          rafCallbacks.push(callback);
          return rafCallbacks.length;
        });
      const flushAnimationFrames = (): void => {
        for (let callback = rafCallbacks.shift(); callback; callback = rafCallbacks.shift()) {
          callback(performance.now());
        }
      };

      const { initPlatform, platformViewportForTests } = await import('../platform.ts');
      initPlatform();
      flushAnimationFrames();
      vi.advanceTimersByTime(1400);
      flushAnimationFrames();
      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('852px');

      input.focus();
      flushAnimationFrames();
      Object.defineProperty(window, 'innerHeight', { value: 300, configurable: true });
      visualViewport.height = 280;
      visualViewport.setMediaLandscape(true);
      window.dispatchEvent(new Event('pageshow'));
      flushAnimationFrames();

      expect(document.documentElement.classList.contains('keyboard-open')).toBe(true);
      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('852px');
      expect(document.documentElement.style.height).toBe('852px');

      vi.clearAllTimers();
      requestAnimationFrame.mockRestore();
      platformViewportForTests.reset();
    });

    it('retries focused foreground orientation after stale first-frame geometry settles', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-08-27T00:00:00Z'));
      const visualViewport = installIOSStandaloneViewport({
        innerWidth: 852,
        innerHeight: 393,
        visualWidth: 852,
        visualHeight: 393,
        mediaLandscape: true,
        screenHeight: 852,
      });
      const input = document.createElement('input');
      document.body.appendChild(input);
      const rafCallbacks: FrameRequestCallback[] = [];
      const requestAnimationFrame = vi
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((callback: FrameRequestCallback) => {
          rafCallbacks.push(callback);
          return rafCallbacks.length;
        });
      const flushAnimationFrames = (): void => {
        for (let callback = rafCallbacks.shift(); callback; callback = rafCallbacks.shift()) {
          callback(performance.now());
        }
      };

      const { initPlatform, platformViewportForTests } = await import('../platform.ts');
      initPlatform();
      flushAnimationFrames();
      vi.advanceTimersByTime(1400);
      flushAnimationFrames();
      input.focus();
      flushAnimationFrames();

      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
      flushAnimationFrames();
      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('393px');

      Object.defineProperty(window, 'innerWidth', { value: 393, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 852, configurable: true });
      visualViewport.width = 393;
      visualViewport.height = 820;
      visualViewport.setMediaLandscape(false);
      vi.advanceTimersByTime(300);
      flushAnimationFrames();

      expect(document.documentElement.style.getPropertyValue('--app-height')).toBe('852px');
      expect(document.documentElement.style.height).toBe('852px');

      vi.clearAllTimers();
      requestAnimationFrame.mockRestore();
      platformViewportForTests.reset();
    });
  });
});
