/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { parse as parseCss, type AtRule, type Rule } from 'postcss';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { showToast } from '../toast.ts';
import { fetchLanguageAhead, LANGUAGE_OPTIONS, setLanguageMode, t } from '../../i18n/index.ts';
import { LANGUAGE_WINDOW_KEYS, LANGUAGE_WINDOW_WORDS } from '../../i18n/language-window-words.ts';
import { markStandardRoomAuthorityConfirmed } from '../../rooms/authority.ts';
import { roomCapabilityFeedbackTip } from '../../rooms/permission-feedback.ts';
import type { DataConnection, RoomContext } from '../../types/index.ts';
import { configureSystemAudioCaptureActivityProbe } from '../../audio/system-audio-policy.ts';
import {
  acceptCanonicalRoomSettings,
  initEffectsHandlers,
  resetSettingsSyncAuthorityForTests,
  setExciterForTests as setExciter,
  setStereoWidthForTests as setStereoWidth,
  setSettingsSyncEnabled,
  setVirtualBassForTests as setVirtualBass,
} from '../../audio/effects.ts';
import { createDefaultRoomEffectsState } from '../../core/room-effects.ts';
import { MSG } from '../../core/constants.ts';
import { handleData } from '../../network/protocol.ts';
import { installRangeDragGuard } from '../range-drag.ts';
import { __resetModalStackForTests, animateTransition, whenBackSurfaceSettled } from '../dom.ts';

const preloadNativeNameGlyphsMock = vi.hoisted(() =>
  vi.fn<(code: string, text: string) => Promise<boolean>>(() => Promise.resolve(true)),
);
/** Languages whose name the page can already draw. */
const drawnNames = vi.hoisted(() => new Set<string>());

vi.mock('../../i18n/locale-fonts.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../i18n/locale-fonts.ts')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      preloadNativeNameGlyphs: preloadNativeNameGlyphsMock,
      drawableNativeNames: () => drawnNames,
    },
  };
});

// Mock player-controls.ts (transitive dep)
vi.mock('../player-controls.ts', () => ({
  getStandardRolePreset: vi.fn(() => ({})),
}));

vi.mock('../toast.ts', () => ({
  showToast: vi.fn(),
}));

import {
  initSettings,
  openLanguageDialog,
  setTheme,
  selectStandardChannelButton,
} from '../settings.ts';

class ResizeObserverStub {
  observe(): void {
    /* noop */
  }

  unobserve(): void {
    /* noop */
  }

  disconnect(): void {
    /* noop */
  }
}

const reverbRangeInputs = (() => {
  const markup = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
  return {
    decay: markup.getElementById('reverb-decay-slider')!.outerHTML,
    predelay: markup.getElementById('reverb-predelay-slider')!.outerHTML,
  };
})();

const translateLinkHtml = new DOMParser()
  .parseFromString(readFileSync('index.html', 'utf8'), 'text/html')
  .querySelector('#language-dialog-overlay .language-translate-link')!.outerHTML;

function installEffectSettingsDom(): void {
  // Like the app, each choice group is described by its section description.
  document.body.insertAdjacentHTML(
    'beforeend',
    `
      <p id="settings-reverb-description">${t('settings.reverb_desc')}</p>
      <div
        class="channel-grid"
        id="grid-reverb"
        role="group"
        aria-describedby="settings-reverb-description"
      >
        <button class="ch-opt" data-rvb-type="studio">Studio</button>
        <button class="ch-opt" data-rvb-type="arena">Arena</button>
        <button class="ch-opt" data-rvb-type="advanced">Advanced</button>
        <button class="ch-opt active" data-rvb-type="off">Off</button>
      </div>
      <div id="reverb-sliders-area" class="reverb-sliders-area collapsed">
        <span id="val-reverb">0%</span>
        <input type="range" id="reverb-slider" min="0" max="100" value="0" />
        <span id="val-rvb-decay">5.0s</span>
        ${reverbRangeInputs.decay}
        <span id="val-rvb-predelay">0.1s</span>
        ${reverbRangeInputs.predelay}
        <span id="val-rvb-lowcut">20Hz</span>
        <input type="range" id="reverb-lowcut-slider" min="0" max="100" step="1" value="0" />
        <span id="val-rvb-highcut">20.0kHz</span>
        <input type="range" id="reverb-highcut-slider" min="0" max="100" step="1" value="0" />
      </div>
      <p id="settings-eq-description">${t('settings.eq_desc')}</p>
      <div
        class="channel-grid"
        id="grid-eq"
        role="group"
        aria-describedby="settings-eq-description"
      >
        <button class="ch-opt" data-eq-type="bright">Bright</button>
        <button class="ch-opt" data-eq-type="warm">Warm</button>
        <button class="ch-opt" data-eq-type="advanced">Advanced</button>
        <button class="ch-opt active" data-eq-type="off">Off</button>
      </div>
      <p id="settings-virtual-effects-description">${t('settings.virtual_effects_desc')}</p>
      <div
        class="channel-grid"
        id="grid-virtual-effects"
        role="group"
        aria-describedby="settings-virtual-effects-description"
      >
        <button class="ch-opt" data-virtual-effect="bass" aria-pressed="false">Bass</button>
        <button class="ch-opt" data-virtual-effect="treble" aria-pressed="false">Treble</button>
        <button class="ch-opt" data-virtual-effect="surround" aria-pressed="false">Surround</button>
        <button class="ch-opt active" data-virtual-effect="off" aria-pressed="true">Off</button>
      </div>
      <div id="eq-sliders-area" class="reverb-sliders-area collapsed">
        ${['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz']
          .map(
            (freq, i) => `
            <span id="eq-val-${i}">0</span>
            <input type="range" class="eq-slider" id="eq-slider-${i}" data-eq-freq="${freq}" min="-12" max="12" value="0" />
          `,
          )
          .join('')}
      </div>
    `,
  );
}

function installLanguageSettingsDom(): void {
  document.body.insertAdjacentHTML(
    'beforeend',
    `
      <div class="channel-grid" id="grid-lang">
        <button
          type="button"
          class="ch-opt"
          id="btn-language-select"
          data-lang-action="select"
        >
          <span>Select</span>
        </button>
        <button
          type="button"
          class="ch-opt"
          id="btn-language-system"
          data-lang-action="system"
        >
          <span>System</span>
        </button>
      </div>
      <div
        class="dialog-overlay language-dialog-overlay"
        id="language-dialog-overlay"
        aria-hidden="true"
      >
        <div class="dialog language-dialog">
          <div class="dialog-header">
            <span class="dialog-title" id="language-dialog-title">Select Language</span>
            <span class="media-source-beta-badge language-dialog-beta-badge" aria-label="Beta">
              BETA
            </span>
          </div>
          <div class="language-list-frame">
            <div
              class="language-list"
              id="language-list"
              role="group"
              aria-labelledby="language-dialog-title"
              data-custom-scroll
              data-custom-scroll-contained
            ></div>
            <span class="language-list-edge language-list-edge-top" aria-hidden="true"></span>
            <span class="language-list-edge language-list-edge-bottom" aria-hidden="true"></span>
          </div>
          <div class="dialog-actions">
            <button type="button" class="dialog-primary" id="btn-language-dialog-done">
              Done
            </button>
          </div>
        </div>
      </div>
    `,
  );
}

function installUiSoundsDom(): void {
  document.body.insertAdjacentHTML(
    'beforeend',
    `
      <div class="channel-grid" id="grid-ui-sounds">
        <button class="ch-opt" data-ui-sounds="on" data-ui-sound="off">On</button>
        <button class="ch-opt active" data-ui-sounds="off" data-ui-sound="off">Off</button>
      </div>
    `,
  );
}

function installSettingsSyncDom(): void {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<div class="channel-grid" id="grid-settings-sync">
      <button class="ch-opt active" data-settings-sync="on" aria-pressed="true">On</button>
      <button class="ch-opt" data-settings-sync="off" aria-pressed="false">Off</button>
    </div>
    ${['reverb', 'eq', 'virtual-effects']
      .map(
        (effect) => `<button
          type="button"
          id="settings-${effect}-sync-indicator"
          data-settings-sync-indicator
          data-i18n-aria-label="settings.sync_settings"
          aria-label=""
          hidden
        ></button>`,
      )
      .join('')}`,
  );
}

/** A control's description: the texts it references, joined by one space. */
function describedText(element: Element): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(/\s+/u)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
    .join(' ');
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetState();
  bus.clear();
  resetSettingsSyncAuthorityForTests();
  vi.mocked(showToast).mockClear();
  preloadNativeNameGlyphsMock.mockReset().mockResolvedValue(true);
  drawnNames.clear();
  // Polyfill matchMedia for jsdom
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  Object.defineProperty(window, 'ResizeObserver', {
    writable: true,
    value: ResizeObserverStub,
  });
  Object.defineProperty(globalThis, 'ResizeObserver', {
    writable: true,
    value: ResizeObserverStub,
  });
  document.body.innerHTML = `
    <div class="channel-grid" id="grid-theme">
      <div class="ch-opt" data-theme="light" id="theme-light">Light</div>
      <div class="ch-opt" data-theme="dark" id="theme-dark">Dark</div>
    </div>
    <span id="settings-role-title">Set this device role</span>
    <p
      id="settings-role-description"
      data-i18n="settings.role_center_desc"
      aria-live="polite"
      aria-atomic="true"
    ></p>
    <div
      id="grid-standard"
      role="group"
      aria-labelledby="settings-role-title"
      aria-describedby="settings-role-description"
    >
      <button class="ch-opt" data-ch="0">Stereo</button>
      <button class="ch-opt" data-ch="-1">Left</button>
      <button class="ch-opt" data-ch="1">Right</button>
      <button class="ch-opt" data-ch="2">Sub</button>
    </div>
    <div data-role-diagram="settings">
      <button class="graphic-speaker" data-role-mode="1">Right diagram</button>
    </div>
    <meta name="theme-color" content="">
    <meta name="color-scheme" content="">
  `;
  setLanguageMode('en');
});

describe('setTheme', () => {
  it('activates light theme button', () => {
    setTheme('light');
    expect(document.getElementById('theme-light')!.classList.contains('active')).toBe(true);
    expect(document.getElementById('theme-dark')!.classList.contains('active')).toBe(false);
  });

  it('activates dark theme button', () => {
    setTheme('dark');
    expect(document.getElementById('theme-dark')!.classList.contains('active')).toBe(true);
    expect(document.getElementById('theme-light')!.classList.contains('active')).toBe(false);
    expect(document.getElementById('theme-dark')!.getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('theme-light')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('resolves system to light when matchMedia prefers-color-scheme is light', () => {
    setTheme('system');
    // system → resolved to 'light' (matchMedia returns false)
    expect(document.getElementById('theme-light')!.classList.contains('active')).toBe(true);
  });

  it('sets data-theme attribute on html', () => {
    setTheme('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('persists preference to localStorage', () => {
    setTheme('dark');
    expect(localStorage.getItem('musixquare-theme')).toBe('dark');
  });

  it('sets color-scheme style on html', () => {
    setTheme('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('updates meta theme-color for dark mode', () => {
    setTheme('dark');
    const meta = document.querySelector('meta[name="theme-color"]')!;
    expect(meta.getAttribute('content')).toBe('#1a1a1a');
  });

  it('updates meta theme-color for light mode', () => {
    setTheme('light');
    const meta = document.querySelector('meta[name="theme-color"]')!;
    expect(meta.getAttribute('content')).toBe('#ffffff');
  });

  it('resolves system theme via matchMedia', () => {
    // jsdom matchMedia returns false by default → light
    setTheme('system');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('persists system preference as-is in localStorage', () => {
    setTheme('system');
    expect(localStorage.getItem('musixquare-theme')).toBe('system');
  });
});

describe("the browser bar's colour", () => {
  const color = () => document.querySelector('meta[name="theme-color"]')!.getAttribute('content');

  afterEach(() => {
    document.documentElement.style.removeProperty('--surface-1');
  });

  it("is the header's own colour, and follows the device's contrast setting", () => {
    let onContrast: (() => void) | undefined;
    vi.mocked(window.matchMedia).mockImplementation(
      (query: string) =>
        ({
          matches: false,
          media: query,
          addEventListener: (_type: string, listener: () => void) => {
            if (query === '(prefers-contrast: more)') onContrast = listener;
          },
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    );
    localStorage.setItem('musixquare-theme', 'dark');
    initSettings();
    expect(color()).toBe('#1a1a1a');

    // css/style.css darkens the header under more contrast.
    document.documentElement.style.setProperty('--surface-1', '#0a0a0a');
    onContrast!();
    expect(color()).toBe('#0a0a0a');

    setTheme('dark');
    expect(color()).toBe('#0a0a0a');
  });

  it('keeps the plain theme colour where forced colours name a system colour', () => {
    document.documentElement.style.setProperty('--surface-1', 'Canvas');
    setTheme('light');
    expect(color()).toBe('#ffffff');
  });
});

describe('a device that changes theme while the app is open', () => {
  /** Lets a test switch the device between light and dark. */
  function stubDeviceTheme(): (dark: boolean) => void {
    let dark = false;
    const listeners = new Set<() => void>();
    vi.mocked(window.matchMedia).mockImplementation((query: string) => {
      const deviceTheme = query === '(prefers-color-scheme: dark)';
      return {
        get matches() {
          return deviceTheme && dark;
        },
        media: query,
        addEventListener: (_type: string, listener: () => void) => {
          if (deviceTheme) listeners.add(listener);
        },
        removeEventListener: vi.fn(),
      } as unknown as MediaQueryList;
    });
    return (next) => {
      dark = next;
      for (const listener of listeners) listener();
    };
  }

  const theme = () => document.documentElement.getAttribute('data-theme');

  it('takes the app along while no theme was chosen, and stores nothing', () => {
    const setDeviceDark = stubDeviceTheme();
    initSettings();
    expect(theme()).toBe('light');

    setDeviceDark(true);
    expect(theme()).toBe('dark');
    expect(document.getElementById('theme-dark')!.classList.contains('active')).toBe(true);
    expect(localStorage.getItem('musixquare-theme')).toBeNull();

    setDeviceDark(false);
    expect(theme()).toBe('light');
  });

  it('leaves a stored theme and a theme picked in Settings alone', () => {
    localStorage.setItem('musixquare-theme', 'light');
    const setDeviceDark = stubDeviceTheme();
    initSettings();
    setDeviceDark(true);
    expect(theme()).toBe('light');

    setTheme('system');
    expect(theme()).toBe('dark');
    document.getElementById('theme-dark')!.click();
    setDeviceDark(false);
    expect(theme()).toBe('dark');
  });
});

// Owner report: right after a theme switch, a surface with a colour
// transition (the pressed chip, the header) showed the previous theme's colour
// for a moment. setTheme() holds a class on <html> that style.css turns every
// transition off under, for exactly one forced style flush.
describe('setTheme transition hold', () => {
  const HOLD =
    /const THEME_SWITCHING_CLASS = '([^']+)';/u.exec(
      readFileSync('src/ui/settings.ts', 'utf8'),
    )?.[1] ?? '';

  interface ForcedRead {
    onRoot: boolean;
    theme: string | null;
    held: boolean;
    colorScheme: string;
    pressed: (string | null)[];
  }

  /**
   * Runs `run` and returns what it wrote to <html> and to the theme chips, in
   * order (a run of one kind of write folded into one entry), with each
   * offsetWidth read in its place, and what the page held at each read.
   */
  function recordThemeWrites(run: () => void): { log: string[]; reads: ForcedRead[] } {
    const root = document.documentElement;
    const log: string[] = [];
    const reads: ForcedRead[] = [];
    const observer = new MutationObserver(() => undefined);
    observer.observe(root, {
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['class', 'data-theme', 'style'],
    });
    observer.observe(document.getElementById('grid-theme')!, {
      attributes: true,
      subtree: true,
      attributeFilter: ['class', 'aria-pressed'],
    });
    const drain = () => {
      for (const record of observer.takeRecords()) {
        let entry = 'pressed';
        if (record.target === root && record.attributeName === 'class') {
          // The class list before the write tells the hold from its release.
          entry = (record.oldValue ?? '').split(/\s+/u).includes(HOLD) ? 'release' : 'hold';
        } else if (record.target === root) {
          entry = record.attributeName === 'data-theme' ? 'data-theme' : 'color-scheme';
        }
        if (log[log.length - 1] !== entry) log.push(entry);
      }
    };
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      drain();
      log.push('read');
      reads.push({
        onRoot: this === root,
        theme: root.getAttribute('data-theme'),
        held: root.classList.contains(HOLD),
        colorScheme: root.style.colorScheme,
        pressed: Array.from(document.querySelectorAll('#grid-theme .ch-opt[data-theme]'), (chip) =>
          chip.getAttribute('aria-pressed'),
        ),
      });
      return 0;
    });
    try {
      run();
    } finally {
      drain();
      observer.disconnect();
    }
    return { log, reads };
  }

  beforeEach(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.style.colorScheme = 'dark';
    document.body.classList.remove('mode-demo');
  });

  afterEach(() => {
    document.body.classList.remove('mode-demo');
  });

  it.each([
    ['the app', false],
    ['demo mode', true],
  ])(
    'in %s, writes the palette inside the hold and forces one style read before the release',
    (_surface, demo) => {
      document.body.classList.toggle('mode-demo', demo);

      const { log, reads } = recordThemeWrites(() => setTheme('light'));

      expect(log).toEqual(['hold', 'pressed', 'data-theme', 'color-scheme', 'read', 'release']);
      expect(reads).toEqual([
        {
          onRoot: true,
          theme: 'light',
          held: true,
          colorScheme: 'light',
          pressed: ['true', 'false'],
        },
      ]);
      expect(document.documentElement.classList.contains(HOLD)).toBe(false);
      expect(localStorage.getItem('musixquare-theme')).toBe('light');
    },
  );

  it('releases the hold when the forced read throws', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => {
      throw new Error('forced read failed');
    });

    expect(() => setTheme('light')).toThrow('forced read failed');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.classList.contains(HOLD)).toBe(false);
  });

  it('releases the hold when a palette write throws', () => {
    const root = document.documentElement;
    const read = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get');
    const write = vi.spyOn(root, 'setAttribute').mockImplementation(() => {
      throw new Error('palette write failed');
    });

    try {
      expect(() => setTheme('light')).toThrow('palette write failed');
    } finally {
      write.mockRestore();
    }
    expect(read).not.toHaveBeenCalled();
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.classList.contains(HOLD)).toBe(false);
  });

  it('neither holds nor reads when the theme stays, as on a press of the active chip', () => {
    const repress = recordThemeWrites(() => setTheme('dark'));
    // The matchMedia stub answers light, so 'system' keeps a light page light.
    document.documentElement.setAttribute('data-theme', 'light');
    const system = recordThemeWrites(() => setTheme('system'));

    for (const { log, reads } of [repress, system]) {
      expect(log).not.toContain('hold');
      expect(log).not.toContain('release');
      expect(reads).toEqual([]);
    }
    expect(document.documentElement.classList.contains(HOLD)).toBe(false);
  });

  it.each([
    ['a saved theme', 'dark', 'dark'],
    ['the system theme', null, 'light'],
  ] as const)(
    'neither holds nor reads on the initial call, which repeats the preflight theme (%s)',
    (_source, saved, preflight) => {
      if (saved) localStorage.setItem('musixquare-theme', saved);
      document.documentElement.setAttribute('data-theme', preflight);

      const { log, reads } = recordThemeWrites(() => initSettings());

      expect(log).not.toContain('release');
      expect(reads.filter((read) => read.onRoot)).toEqual([]);
      expect(document.documentElement.classList.contains(HOLD)).toBe(false);
      expect(document.documentElement.getAttribute('data-theme')).toBe(preflight);
    },
  );

  it('holds a chip press that swaps the palette, and not a press on the active chip', () => {
    localStorage.setItem('musixquare-theme', 'dark');
    initSettings();

    const again = recordThemeWrites(() => document.getElementById('theme-dark')!.click());
    expect(again.log).not.toContain('hold');
    expect(again.reads).toEqual([]);

    const swap = recordThemeWrites(() => document.getElementById('theme-light')!.click());
    expect(swap.log).toEqual(['hold', 'pressed', 'data-theme', 'color-scheme', 'read', 'release']);
    expect(swap.reads.map((read) => [read.onRoot, read.theme, read.held])).toEqual([
      [true, 'light', true],
    ]);
    expect(localStorage.getItem('musixquare-theme')).toBe('light');
  });

  // Owner report after 9.0.836: the switch felt abrupt. A chip press that
  // changes the palette now runs setTheme() inside the update of the app's
  // view transition (animateTransition in dom.ts), so the browser cross-fades
  // the whole old screen into the new one, and the hold keeps every CSS
  // transition out of the new image. jsdom has no View Transition API, so the
  // rows above pin the immediate path (older browsers, the TV build); these
  // rows stub the API.
  describe('a theme chip press with view transitions', () => {
    const SWAP = ['hold', 'pressed', 'data-theme', 'color-scheme', 'read', 'release'];

    interface PendingTransition {
      headerPreservedAtCapture: boolean;
      update: () => void;
      finish: () => void;
    }

    let originalTransition: PropertyDescriptor | undefined;
    let transitions: PendingTransition[];
    let nativeTransition: ReturnType<typeof vi.fn>;
    let reducedMotion: boolean;

    async function flushTransitionTasks(): Promise<void> {
      // The owner starts its batch one microtask after the press, and the
      // stub's completion handlers are promise jobs too.
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    }

    function pressedChips(): (string | null)[] {
      return Array.from(document.querySelectorAll('#grid-theme .ch-opt[data-theme]'), (chip) =>
        chip.getAttribute('aria-pressed'),
      );
    }

    function themeColor(): string | null {
      return document.querySelector('meta[name="theme-color"]')!.getAttribute('content');
    }

    /** Binds the chips as the app does, with `theme` stored and already on the page. */
    function openSettingsWith(theme: 'dark' | 'light'): void {
      document.documentElement.setAttribute('data-theme', theme);
      document.documentElement.style.colorScheme = theme;
      localStorage.setItem('musixquare-theme', theme);
      initSettings();
    }

    beforeEach(() => {
      reducedMotion = false;
      transitions = [];
      // Only the reduced motion query can answer true; the device stays light.
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: reducedMotion && query === '(prefers-reduced-motion: reduce)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
      originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
      nativeTransition = vi.fn((update: () => void) => {
        let finish!: () => void;
        const finished = new Promise<void>((resolve) => {
          finish = resolve;
        });
        transitions.push({
          headerPreservedAtCapture:
            document.documentElement.classList.contains('tab-header-transition'),
          update,
          finish,
        });
        return {
          ready: Promise.resolve(),
          updateCallbackDone: Promise.resolve(),
          finished,
          skipTransition: vi.fn(() => finish()),
        };
      });
      Object.defineProperty(document, 'startViewTransition', {
        configurable: true,
        value: nativeTransition,
      });
    });

    afterEach(async () => {
      // Start any batch still pending, then settle every transition, so no
      // batch or header group of the shared owner leaks into the next row.
      await flushTransitionTasks();
      transitions.forEach((transition) => transition.finish());
      await flushTransitionTasks();
      if (transitions.length > 0) {
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
      }
      if (originalTransition) {
        Object.defineProperty(document, 'startViewTransition', originalTransition);
      } else {
        Reflect.deleteProperty(document, 'startViewTransition');
      }
      document.documentElement.classList.remove('tab-header-transition');
    });

    it.each([
      ['light', 'dark'],
      ['dark', 'light'],
    ] as const)(
      'a press that changes the palette waits for the old image, then swaps inside one view transition with the hold inside the update (%s)',
      async (theme, previous) => {
        openSettingsWith(previous);
        const previousChips = pressedChips();
        const previousColor = themeColor();

        const press = recordThemeWrites(() => document.getElementById(`theme-${theme}`)!.click());

        // The press's own task writes nothing: the browser has yet to
        // capture the old screen.
        expect(press.log).toEqual([]);
        expect(press.reads).toEqual([]);
        expect(nativeTransition).not.toHaveBeenCalled();
        expect(document.documentElement.getAttribute('data-theme')).toBe(previous);
        expect(pressedChips()).toEqual(previousChips);
        expect(localStorage.getItem('musixquare-theme')).toBe(previous);
        expect(themeColor()).toBe(previousColor);

        await flushTransitionTasks();

        expect(nativeTransition).toHaveBeenCalledOnce();
        // No live header over the cross-fade: it fades with the page.
        expect(transitions[0]!.headerPreservedAtCapture).toBe(false);
        expect(document.documentElement.getAttribute('data-theme')).toBe(previous);

        const update = recordThemeWrites(() => transitions[0]!.update());

        expect(update.log).toEqual(SWAP);
        expect(update.reads).toEqual([
          {
            onRoot: true,
            theme,
            held: true,
            colorScheme: theme,
            pressed: theme === 'light' ? ['true', 'false'] : ['false', 'true'],
          },
        ]);
        expect(document.documentElement.classList.contains(HOLD)).toBe(false);
        expect(localStorage.getItem('musixquare-theme')).toBe(theme);
        expect(themeColor()).toBe(theme === 'light' ? '#ffffff' : '#1a1a1a');
      },
    );

    it('a press batched with a tab change in one task gives up the preserved header, so the header fades with the page', async () => {
      openSettingsWith('dark');
      const themeSeenByTab: (string | null)[] = [];
      const tabUpdate = vi.fn(() => {
        themeSeenByTab.push(document.documentElement.getAttribute('data-theme'));
      });

      animateTransition(tabUpdate, { preserveHeader: true });
      document.getElementById('theme-light')!.click();
      await flushTransitionTasks();

      // One native transition carries both updates, and the theme's part
      // turns the batch's live header off.
      expect(nativeTransition).toHaveBeenCalledOnce();
      expect(transitions[0]!.headerPreservedAtCapture).toBe(false);

      const update = recordThemeWrites(() => transitions[0]!.update());

      expect(tabUpdate).toHaveBeenCalledOnce();
      expect(themeSeenByTab).toEqual(['dark']);
      expect(update.log).toEqual(SWAP);
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    });

    it('a press on the active chip changes nothing and starts no view transition', async () => {
      openSettingsWith('dark');

      const again = recordThemeWrites(() => document.getElementById('theme-dark')!.click());
      await flushTransitionTasks();

      expect(nativeTransition).not.toHaveBeenCalled();
      expect(again.log).not.toContain('hold');
      expect(again.log).not.toContain('release');
      expect(again.reads).toEqual([]);
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(localStorage.getItem('musixquare-theme')).toBe('dark');
      expect(pressedChips()).toEqual(['false', 'true']);
    });

    it('under reduced motion a press swaps at once, as in 9.0.836, and starts no view transition', async () => {
      reducedMotion = true;
      openSettingsWith('dark');

      const swap = recordThemeWrites(() => document.getElementById('theme-light')!.click());

      expect(swap.log).toEqual(SWAP);
      expect(swap.reads.map((read) => [read.onRoot, read.theme, read.held])).toEqual([
        [true, 'light', true],
      ]);
      expect(localStorage.getItem('musixquare-theme')).toBe('light');
      await flushTransitionTasks();
      expect(nativeTransition).not.toHaveBeenCalled();
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    });

    it('the start-up call swaps synchronously and never starts a view transition, even with the API present', async () => {
      // As if the device scheme had changed between the head preflight and init.
      document.documentElement.setAttribute('data-theme', 'light');
      localStorage.setItem('musixquare-theme', 'dark');

      const { log, reads } = recordThemeWrites(() => initSettings());

      expect(log.filter((entry) => entry === 'hold' || entry === 'release')).toEqual([
        'hold',
        'release',
      ]);
      expect(reads.filter((read) => read.onRoot).map((read) => [read.theme, read.held])).toEqual([
        ['dark', true],
      ]);
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(document.documentElement.classList.contains(HOLD)).toBe(false);
      await flushTransitionTasks();
      expect(nativeTransition).not.toHaveBeenCalled();
    });

    it('setTheme itself stays synchronous with the API present', async () => {
      const swap = recordThemeWrites(() => setTheme('light'));

      expect(swap.log).toEqual(SWAP);
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      await flushTransitionTasks();
      expect(nativeTransition).not.toHaveBeenCalled();
    });
  });

  it('turns off only transitions under the class, in the base layer of style.css', () => {
    expect(HOLD).toMatch(/^[a-z]+(?:-[a-z]+)*$/u);
    const named = new RegExp(`\\.${HOLD}(?![\\w-])`, 'u');
    // css/app.css imports these four files; together they are the app stylesheet.
    const rules: { path: string; rule: Rule }[] = [];
    for (const path of [
      'css/style.css',
      'css/desktop.css',
      'css/rtl.css',
      'css/playback-actions.css',
    ]) {
      parseCss(readFileSync(path, 'utf8')).walkRules((rule) => {
        if (named.test(rule.selector)) rules.push({ path, rule });
      });
    }

    expect(rules.map(({ path }) => path)).toEqual(['css/style.css']);
    const { rule } = rules[0]!;
    const layer = rule.parent as AtRule | undefined;
    expect([layer?.type, layer?.name, layer?.params]).toEqual(['atrule', 'layer', 'base']);
    // The root's own ::before and ::after too: under reduced motion WebKit runs
    // a colour transition on them, without content, unless they are held.
    expect(rule.selectors).toEqual([
      `html.${HOLD}`,
      `html.${HOLD}::before`,
      `html.${HOLD}::after`,
      `html.${HOLD} *`,
      `html.${HOLD} *::before`,
      `html.${HOLD} *::after`,
    ]);
    // Never animation: removing it would restart every running animation.
    const declarations: string[] = [];
    rule.each((node) => {
      if (node.type === 'decl') {
        declarations.push(`${node.prop}: ${node.value}${node.important ? ' !important' : ''}`);
      }
    });
    expect(declarations).toEqual(['transition: none !important']);
  });
});

describe('selectStandardChannelButton', () => {
  it('activates stereo button (mode 0)', () => {
    selectStandardChannelButton(0);
    const stereo = document.querySelector('.ch-opt[data-ch="0"]')!;
    expect(stereo.classList.contains('active')).toBe(true);
  });

  it('activates left button (mode -1)', () => {
    selectStandardChannelButton(-1);
    const left = document.querySelector('.ch-opt[data-ch="-1"]')!;
    expect(left.classList.contains('active')).toBe(true);
  });

  it('deactivates other buttons when selecting', () => {
    // First activate stereo
    selectStandardChannelButton(0);
    // Then activate left
    selectStandardChannelButton(-1);
    const stereo = document.querySelector('.ch-opt[data-ch="0"]')!;
    expect(stereo.classList.contains('active')).toBe(false);
    expect(stereo.getAttribute('aria-pressed')).toBe('false');
    expect(document.querySelector('[data-ch="-1"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it.each([
    [-1, 'settings.role_left_desc'],
    [0, 'settings.role_center_desc'],
    [1, 'settings.role_right_desc'],
    [2, 'settings.role_subwoofer_desc'],
  ] as const)('updates the live role description for channel mode %i', (mode, translationKey) => {
    selectStandardChannelButton(mode);

    const description = document.getElementById('settings-role-description');
    expect(description?.getAttribute('data-i18n')).toBe(translationKey);
    expect(description?.textContent).toBe(t(translationKey));
  });
});

describe('initSettings playback mode guards', () => {
  it.each([
    ['channel grid', '#grid-standard .ch-opt[data-ch="-1"]', -1],
    ['role diagram', '[data-role-diagram="settings"] [data-role-mode="1"]', 1],
  ] as const)('allows a PRO receiver to change roles from the %s', (_surface, selector, mode) => {
    const setChannel = vi.fn();
    bus.on('audio:set-channel-mode', setChannel);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    setState('network.hostConn', null);
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');
    setState('systemAudio.isReceiving', true);
    const restoreProbe = configureSystemAudioCaptureActivityProbe(() => false);

    try {
      initSettings();
      document.querySelector<HTMLElement>(selector)?.click();

      expect(setChannel).toHaveBeenCalledWith(mode);
      // The live role description beside the control reads the same sentence.
      expect(vi.mocked(showToast).mock.lastCall?.[1]).toEqual({ silent: true });
      expect(showToast).not.toHaveBeenCalledWith('Cannot change roles during system audio sharing');
    } finally {
      restoreProbe();
    }
  });

  it('blocks role changes on both surfaces while this device is capturing system audio', () => {
    const setChannel = vi.fn();
    bus.on('audio:set-channel-mode', setChannel);
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');
    const restoreProbe = configureSystemAudioCaptureActivityProbe(() => true);

    try {
      initSettings();
      document.querySelector<HTMLElement>('#grid-standard .ch-opt[data-ch="-1"]')?.click();
      document
        .querySelector<HTMLElement>('[data-role-diagram="settings"] [data-role-mode="1"]')
        ?.click();

      expect(setChannel).not.toHaveBeenCalled();
      expect(showToast).toHaveBeenCalledTimes(2);
      expect(showToast).toHaveBeenNthCalledWith(
        1,
        'Cannot change roles during system audio sharing',
      );
      expect(showToast).toHaveBeenNthCalledWith(
        2,
        'Cannot change roles during system audio sharing',
      );
    } finally {
      restoreProbe();
    }
  });
});

describe('settings synchronization preference', () => {
  it.each(['on', 'off'] as const)(
    'does not emit an opt-in transition for the selected %s chip',
    (mode) => {
      installSettingsSyncDom();
      setState('audio.settingsSyncEnabled', mode === 'on');
      initSettings();
      const changed = vi.fn();
      const stopObserving = bus.on('settings-sync:changed', changed);
      try {
        document.querySelector<HTMLElement>(`[data-settings-sync="${mode}"]`)!.click();

        expect(changed).not.toHaveBeenCalled();
        expect(getState('audio.settingsSyncEnabled')).toBe(mode === 'on');
        expect(
          document.querySelector(`[data-settings-sync="${mode}"]`)?.getAttribute('aria-pressed'),
        ).toBe('true');
        expect(localStorage.getItem('musixquare-settings-sync')).toBe(mode);
      } finally {
        stopObserving();
      }
    },
  );

  it('defaults ON, persists OFF, and unlocks follower-local effect controls', () => {
    installSettingsSyncDom();
    installEffectSettingsDom();
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { peer: 'host', open: true } as DataConnection);

    initSettings();
    expect(getState('audio.settingsSyncEnabled')).toBe(true);
    expect(document.querySelector('[data-settings-sync="on"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(document.getElementById('grid-reverb')?.classList).toContain('host-ctrl-locked');

    document.querySelector<HTMLElement>('[data-settings-sync="off"]')?.click();
    expect(getState('audio.settingsSyncEnabled')).toBe(false);
    expect(localStorage.getItem('musixquare-settings-sync')).toBe('off');
    expect(document.querySelector('[data-settings-sync="off"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(document.getElementById('grid-reverb')?.classList).not.toContain('host-ctrl-locked');
  });

  it('names the pending check on locked audio settings groups until the answer arrives', () => {
    installSettingsSyncDom();
    installEffectSettingsDom();
    const host = { peer: 'host', open: true } as DataConnection;
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', host);
    initSettings();

    const reverb = document.getElementById('grid-reverb')!;
    expect(reverb.getAttribute('aria-disabled')).toBe('true');
    // The hint names the check in one phrase; the description, read ahead of
    // the section's own, says it in a sentence.
    expect(reverb.title).toBe(t('player.admin_permission_checking_tip'));
    expect(document.getElementById('grid-reverb-reason')?.textContent).toBe(
      t('settings.audio_lock_checking_desc'),
    );
    expect(describedText(reverb)).toBe(
      "Checking administrator permissions. Adjust the sound's reverb and resonance.",
    );

    markStandardRoomAuthorityConfirmed(host);
    bus.emit('network:role-badge-update');
    expect(reverb.title).toBe(t('player.volume_locked_tip'));
    expect(document.getElementById('grid-reverb-reason')?.textContent).toBe(
      t('settings.audio_locked_desc'),
    );
  });

  it('keeps the lock reason on every locked audio settings group until it unlocks', async () => {
    installSettingsSyncDom();
    installEffectSettingsDom();
    const host = { peer: 'host', open: true } as DataConnection;
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', host);
    // The host's role projection has arrived; the lock is a final answer.
    markStandardRoomAuthorityConfirmed(host);
    initSettings();

    const groups = [
      'grid-reverb',
      'reverb-sliders-area',
      'grid-eq',
      'eq-sliders-area',
      'grid-virtual-effects',
    ].map((id) => document.getElementById(id)!);
    // Taps on a locked group explain the lock with a toast; hovering the
    // group gives the same reason, written when the lock arrives.
    for (const group of groups) {
      expect(group.getAttribute('aria-disabled')).toBe('true');
      expect(group.title).toBe(roomCapabilityFeedbackTip('effects.control'));
    }
    // The three choice groups keep their section description, which outranks
    // a title, so the reason is also a description they reference first. A
    // screen reader joins the two with one space, so there the reason is a
    // sentence of its own, not the hint's phrase.
    for (const id of ['grid-reverb', 'grid-eq', 'grid-virtual-effects']) {
      const group = document.getElementById(id)!;
      expect(group.getAttribute('aria-describedby')?.split(' ')[0], id).toBe(`${id}-reason`);
      expect(document.getElementById(`${id}-reason`)?.textContent, id).toBe(
        t('settings.audio_locked_desc'),
      );
    }
    expect(describedText(groups[0]!)).toBe(
      "Turn off settings sync to change only this device. Adjust the sound's reverb and resonance.",
    );
    // The slider areas take no description.
    for (const id of ['reverb-sliders-area', 'eq-sliders-area']) {
      expect(document.getElementById(id)?.hasAttribute('aria-describedby'), id).toBe(false);
      expect(document.getElementById(`${id}-reason`), id).toBeNull();
    }

    setLanguageMode('ko');
    await vi.dynamicImportSettled();
    for (const group of groups) {
      expect(group.title).toBe(roomCapabilityFeedbackTip('effects.control'));
    }
    // A one-phrase hint, not the toast's two sentences.
    expect(groups[0]!.title).toBe('설정 동기화를 끄면 내 기기만 변경 가능');
    // The description follows the language too, as the owner's sentence.
    expect(document.getElementById('grid-eq-reason')?.textContent).toBe(
      '내 기기만 바꾸려면 설정 동기화를 꺼 주세요.',
    );

    document.querySelector<HTMLElement>('[data-settings-sync="off"]')?.click();
    for (const group of groups) {
      expect(group.getAttribute('aria-disabled')).toBe('false');
      expect(group.hasAttribute('title')).toBe(false);
    }
    for (const id of ['grid-reverb', 'grid-eq', 'grid-virtual-effects']) {
      expect(document.getElementById(id)?.getAttribute('aria-describedby') ?? '', id).not.toContain(
        `${id}-reason`,
      );
      expect(document.getElementById(`${id}-reason`)?.textContent, id).toBe('');
    }
    expect(describedText(groups[0]!)).toBe("Adjust the sound's reverb and resonance.");
  });

  it('shows translated effect indicators for ON, hides them for OFF, and restores them for ON', () => {
    installSettingsSyncDom();
    setLanguageMode('ko');
    initSettings();

    const indicators = [
      ...document.querySelectorAll<HTMLElement>('[data-settings-sync-indicator]'),
    ];
    expect(indicators).toHaveLength(3);
    expect(indicators.every((indicator) => indicator.hidden === false)).toBe(true);
    expect(
      indicators.every((indicator) => indicator.ariaLabel === t('settings.sync_settings')),
    ).toBe(true);

    bus.emit('settings-sync:changed', false);
    expect(indicators.every((indicator) => indicator.hidden === true)).toBe(true);

    bus.emit('settings-sync:changed', true);
    expect(indicators.every((indicator) => indicator.hidden === false)).toBe(true);
  });

  it('keeps each visible sync indicator keyboard-accessible and explains it on activation', () => {
    installSettingsSyncDom();
    setLanguageMode('ko');
    initSettings();

    const indicator = document.querySelector<HTMLButtonElement>('[data-settings-sync-indicator]')!;
    expect(indicator.tagName).toBe('BUTTON');
    expect(indicator.type).toBe('button');
    expect(indicator.tabIndex).toBe(0);

    indicator.focus();
    indicator.click();

    expect(document.activeElement).toBe(indicator);
    expect(showToast).toHaveBeenCalledOnce();
    expect(showToast).toHaveBeenCalledWith(t('toast.settings_sync_enabled'));
  });
});

describe('hidden settings device list removal', () => {
  // The audio panel used to end in a "Connected devices" section that
  // style.css and desktop.css hid at every width; the connect tab and the
  // desktop connect subtab list the room's devices. Its markup, renderer,
  // rules and copy are gone. The device list state and its event stay with
  // their other readers (connect, chat, demo, account statistics).
  it('leaves no markup, rule, renderer or copy of the hidden list', () => {
    const markup = readFileSync('index.html', 'utf8');
    for (const fragment of [
      'settings-device-section',
      'id="device-list"',
      'settings.devices_title',
    ]) {
      expect(markup, fragment).not.toContain(fragment);
    }

    // css/app.css imports these four files; together they are the app stylesheet.
    const retired = /(?:\.settings-device-section|#device-list|\.d-status|\.section-row)(?![\w-])/u;
    for (const path of [
      'css/style.css',
      'css/desktop.css',
      'css/rtl.css',
      'css/playback-actions.css',
    ]) {
      parseCss(readFileSync(path, 'utf8')).walkRules((rule) => {
        expect(retired.test(rule.selector), `${path}: ${rule.selector}`).toBe(false);
      });
    }

    const settingsSource = readFileSync('src/ui/settings.ts', 'utf8');
    for (const fragment of [
      'network:device-list-update',
      'lastKnownDeviceList',
      'renderDeviceList',
      'common.connected',
    ]) {
      expect(settingsSource, fragment).not.toContain(fragment);
    }

    const locales = readdirSync('src/i18n').filter((name) =>
      /^[a-z]{2,3}(?:-[a-z]+)?\.ts$/u.test(name),
    );
    expect(locales).toHaveLength(42);
    for (const locale of locales) {
      const source = readFileSync(`src/i18n/${locale}`, 'utf8');
      // The disconnected badge and its copy went first, in 9.0.19.
      for (const key of ['common.connected', 'common.disconnected', 'settings.devices_title']) {
        expect(source, `${locale}: ${key}`).not.toContain(`'${key}'`);
      }
    }
  });

  it('keeps a stray device-list node empty through list, room and language updates', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="device-list"></div>');
    initSettings();
    const stray = document.getElementById('device-list')!;

    const deviceList = [
      { id: 'host-1', label: 'HOST', status: 'connected', isHost: true, isOp: true },
      { id: 'peer-1', label: 'Привет', status: 'connected', isHost: false, isOp: false },
    ];
    setState('network.lastKnownDeviceList', deviceList);
    bus.emit('network:device-list-update', deviceList);
    expect(stray.innerHTML).toBe('');

    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage'],
    });
    expect(stray.innerHTML).toBe('');

    await setLanguageMode('ko');
    bus.emit('i18n:changed', 'ko');
    expect(stray.innerHTML).toBe('');
  });

  it('keeps re-deciding the audio settings lock when the room context changes', () => {
    // The list shared its room-context subscription with the lock, and its
    // test was the only one that changed the context after start.
    installEffectSettingsDom();
    initSettings();
    const reverb = document.getElementById('grid-reverb')!;
    const slider = document.getElementById('reverb-slider') as HTMLInputElement;
    expect(reverb.classList.contains('host-ctrl-locked')).toBe(false);

    const member: RoomContext = {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'coordinator-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    };
    setState('room.context', member);
    expect(reverb.classList.contains('host-ctrl-locked')).toBe(true);
    expect(reverb.getAttribute('aria-disabled')).toBe('true');
    expect(slider.disabled).toBe(true);

    setState('room.context', { ...member, snapshotRevision: 2, capabilities: ['effects.control'] });
    expect(reverb.classList.contains('host-ctrl-locked')).toBe(false);
    expect(reverb.getAttribute('aria-disabled')).toBe('false');
    expect(slider.disabled).toBe(false);
  });
});

describe('initSettings language controls', () => {
  /** The names that the Latin face, always loaded, does not draw. */
  const NAMES_WITH_THEIR_OWN_FONT = LANGUAGE_OPTIONS.filter(({ nativeName }) =>
    /[^\u0020-\u00ff]/u.test(nativeName),
  ).map(({ code, nativeName }) => [code, nativeName]);

  it('does not preload hidden language-picker fonts during settings initialization', () => {
    installLanguageSettingsDom();
    initSettings();

    expect(preloadNativeNameGlyphsMock).not.toHaveBeenCalled();
  });

  it('moves a supported system language to the top of the language list', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('ja-JP');
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['ja-JP', 'en-US']);
    setLanguageMode('ko');
    installLanguageSettingsDom();
    initSettings();

    const options = Array.from(document.querySelectorAll<HTMLElement>('.language-option'));

    expect(options[0]?.dataset.lang).toBe('ja');
    expect(options).toHaveLength(LANGUAGE_OPTIONS.length);
    expect(new Set(options.map((option) => option.dataset.lang)).size).toBe(
      LANGUAGE_OPTIONS.length,
    );
    expect(document.querySelector<HTMLElement>('.language-option.active')?.dataset.lang).toBe('ko');
  });

  it('keeps the default order when no system language is supported', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('sw-KE');
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['sw-KE']);
    installLanguageSettingsDom();
    initSettings();

    const optionCodes = Array.from(
      document.querySelectorAll<HTMLElement>('.language-option'),
      (option) => option.dataset.lang,
    );

    expect(optionCodes).toEqual(LANGUAGE_OPTIONS.map((language) => language.code));
  });

  it('shows the way the language is chosen on its two buttons at once', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('fi-FI');
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['fi-FI']);
    installLanguageSettingsDom();
    initSettings();
    const select = document.getElementById('btn-language-select')!;
    const system = document.getElementById('btn-language-system')!;
    const pressed = () => [select, system].map((button) => button.getAttribute('aria-pressed'));
    const active = () => [select, system].map((button) => button.classList.contains('active'));

    expect(pressed()).toEqual(['true', 'false']);
    expect(active()).toEqual([true, false]);

    // Before the Finnish dictionary has arrived.
    system.click();
    expect(pressed()).toEqual(['false', 'true']);
    expect(active()).toEqual([false, true]);
  });

  it('marks the chosen language with the angular selection check', () => {
    setLanguageMode('ko');
    installLanguageSettingsDom();
    initSettings();

    const check = document.querySelector('.language-option.active .language-option-check');
    const path = check?.querySelector('svg[viewBox="0 0 24 24"] path');
    expect(check?.getAttribute('aria-hidden')).toBe('true');
    // Butt ends and a mitred corner, like the app's X buttons and chevrons.
    expect(path?.getAttribute('d')).toBe('M4.65 11.95l4.55 4.55L19.35 6.35');
    expect(path?.getAttribute('stroke-width')).toBe('2.4');
    expect(path?.getAttribute('stroke-linecap')).toBe('butt');
    expect(path?.getAttribute('stroke-linejoin')).toBe('miter');
  });

  const translateLink = () =>
    document.querySelector<HTMLAnchorElement>(
      '#language-dialog-overlay .language-translate-link a',
    );

  function initTranslateLink(browserLanguages: string[], mode: string): void {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(browserLanguages[0]!);
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(browserLanguages);
    setLanguageMode(mode);
    installLanguageSettingsDom();
    document.querySelector('.language-dialog')?.insertAdjacentHTML('beforeend', translateLinkHtml);
    initSettings();
  }

  it('opens the translation page in the App language and follows language changes', async () => {
    initTranslateLink(['ja-JP'], 'ko');

    expect(translateLink()?.getAttribute('href')).toBe('/translate?locale=ko');
    setLanguageMode('pt-br');
    await vi.waitFor(() =>
      expect(translateLink()?.getAttribute('href')).toBe('/translate?locale=pt-br'),
    );
    // The page alone opens ja on this browser, so the link carries no query and the
    // standalone analytics loader counts the visit.
    setLanguageMode('system');
    await vi.waitFor(() => expect(translateLink()?.getAttribute('href')).toBe('/translate'));
    setLanguageMode('ko');
    await vi.waitFor(() =>
      expect(translateLink()?.getAttribute('href')).toBe('/translate?locale=ko'),
    );
    setLanguageMode('ja');
    await vi.waitFor(() => expect(translateLink()?.getAttribute('href')).toBe('/translate'));
    expect(translateLink()?.target).toBe('_blank');
    expect(translateLink()?.rel).toBe('noopener noreferrer');
  });

  it('says the pressed language in the whole window at once, with a ring until the page has it', async () => {
    initTranslateLink(['ko-KR'], 'ko');
    const dialog = document.querySelector('.language-dialog')!;
    dialog.querySelector('.dialog-title')!.setAttribute('data-i18n', LANGUAGE_WINDOW_KEYS[0]);
    dialog.querySelector('.dialog-primary')!.setAttribute('data-i18n', LANGUAGE_WINDOW_KEYS[1]);
    const words = () =>
      LANGUAGE_WINDOW_KEYS.map((key) => dialog.querySelector(`[data-i18n="${key}"]`)!.textContent);
    const row = (code: string) =>
      dialog.querySelector<HTMLElement>(`.language-option[data-lang="${code}"]`)!;
    const onItsWay = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>('.language-option.active[aria-busy="true"]'),
        ({ dataset }) => dataset.lang,
      );
    // No test before this one has loaded this language, which the App does not know yet.
    await import('../../i18n/sv.ts');
    openLanguageDialog();
    await vi.dynamicImportSettled();
    expect(onItsWay()).toEqual([]);

    row('sv').click();
    expect(document.documentElement.lang).toBe('ko');
    expect(words()).toEqual(LANGUAGE_WINDOW_WORDS['sv']);
    expect(translateLink()?.getAttribute('href')).toBe('/translate?locale=sv');
    expect(onItsWay()).toEqual(['sv']);
    expect(
      row('sv').querySelectorAll('.language-option-check .language-option-ring > *'),
    ).toHaveLength(1);

    await vi.waitFor(() => expect(document.documentElement.lang).toBe('sv-SE'));
    expect(words()).toEqual(LANGUAGE_WINDOW_WORDS['sv']);
    expect(dialog.querySelector('[data-i18n][lang]')).toBeNull();
    expect(onItsWay()).toEqual([]);

    // The one on screen is on no way: neither pressed again nor pressed after another.
    row('sv').click();
    expect(onItsWay()).toEqual([]);
    row('ko').click();
    expect(onItsWay()).toEqual(['ko']);
    expect(words()).toEqual(LANGUAGE_WINDOW_WORDS.ko);
    const changed = new Promise((resolve) => bus.once('i18n:changed', resolve));
    row('sv').click();
    expect(onItsWay()).toEqual([]);
    expect(words()).toEqual(LANGUAGE_WINDOW_WORDS['sv']);
    expect(await changed).toBe('sv');
  });

  it('gives the translation link inside the help text the same address', async () => {
    initTranslateLink(['ko-KR'], 'ja');
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="help" data-i18n-html="legal.content_html"></div>',
    );
    const helpLink = () => document.querySelector('#help a[href^="/translate"]');
    await vi.waitFor(() => expect(helpLink()?.getAttribute('href')).toBe('/translate?locale=ja'));
    setLanguageMode('ko');
    await vi.waitFor(() => expect(helpLink()?.getAttribute('href')).toBe('/translate'));
  });

  it.each([
    [['ko-KR', 'en-US'], 'ko', '/translate'],
    [['ko-KR', 'en-US'], 'system', '/translate'],
    [['ko-KR', 'en-US'], 'ja', '/translate?locale=ja'],
    [['ko-KR', 'en-US'], 'en', '/translate?locale=en'],
    [['sw-KE', 'de-AT'], 'de', '/translate'],
    [['zh-TW'], 'zh-hant', '/translate'],
    [['pt-PT'], 'pt-br', '/translate'],
    [['sw-KE'], 'system', '/translate'],
    [['sw-KE'], 'ko', '/translate?locale=ko'],
  ])(
    'on browser languages %j links App language %s to %s',
    async (browserLanguages, mode, href) => {
      initTranslateLink(browserLanguages, mode);
      await vi.waitFor(() => expect(translateLink()?.getAttribute('href')).toBe(href));
    },
  );

  it('opens the language dialog with all supported languages and a custom scrollbar', async () => {
    setLanguageMode('ko');
    installLanguageSettingsDom();
    initSettings();

    document.getElementById('btn-language-select')?.click();

    expect(document.getElementById('language-dialog-overlay')?.classList.contains('show')).toBe(
      true,
    );
    expect(document.querySelectorAll('.language-option')).toHaveLength(LANGUAGE_OPTIONS.length);
    expect(document.querySelector('.language-list-frame > .cscroll-track')).not.toBeNull();
    expect(document.querySelectorAll('.language-list-edge')).toHaveLength(2);
    expect(document.querySelector('.language-dialog-beta-badge')?.textContent?.trim()).toBe('BETA');
    expect(document.querySelector<HTMLElement>('.language-option.active')?.dataset.lang).toBe('ko');
    const filipino = document.querySelector<HTMLElement>('.language-option[data-lang="fil"]');
    expect(filipino?.querySelector('.language-option-native')?.textContent).toBe('Filipino');
    expect(filipino?.querySelector('.language-option-english')?.textContent).toBe('Philippines');
    expect(document.getElementById('language-list')?.getAttribute('role')).toBe('group');
    expect(document.querySelector('.language-option')?.getAttribute('role')).toBeNull();
    expect(
      document
        .querySelector<HTMLElement>('.language-option[data-lang="ko"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    // Each name in the face that draws its script.
    await vi.waitFor(() =>
      expect(preloadNativeNameGlyphsMock.mock.calls.toSorted()).toEqual(
        NAMES_WITH_THEIR_OWN_FONT.toSorted(),
      ),
    );
  });

  it('focuses the active language for a click and a keyboard press alike, marking no ring of its own', async () => {
    setLanguageMode('ko');
    installLanguageSettingsDom();
    initSettings();

    const trigger = document.getElementById('btn-language-select')!;
    const active = document.querySelector<HTMLElement>('.language-option[data-lang="ko"]')!;
    const classes = [...active.classList];
    // Whether the row shows a ring is html[data-keyboard-navigation], which
    // src/ui/hover-pointer.ts alone writes (hover-pointer.test.ts).
    for (const detail of [1, 0]) {
      trigger.focus();
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
      await vi.waitFor(() => expect(document.activeElement).toBe(active));
      expect([...active.classList], `detail ${detail}`).toEqual(classes);
      document.getElementById('btn-language-dialog-done')?.click();
      expect(document.activeElement).toBe(trigger);
    }
  });

  it('opens with the names the page can draw in their own font, the others waiting for theirs', async () => {
    drawnNames.add('ko');
    installLanguageSettingsDom();
    initSettings();
    await vi.dynamicImportSettled();

    openLanguageDialog();

    // Before the first picture of the window, not a moment later.
    const waits = (code: string): boolean =>
      document.querySelector(`.language-option[data-lang="${code}"] .is-font-waiting`) !== null;
    expect([waits('ko'), waits('ja')]).toEqual([false, true]);
  });

  it.each(['pointerdown', 'focus'])(
    'readies the languages around the chosen one on %s, before the dialog opens',
    async (intent) => {
      installLanguageSettingsDom();
      initSettings();

      document.getElementById('btn-language-select')?.dispatchEvent(new Event(intent));

      await vi.waitFor(() =>
        expect(preloadNativeNameGlyphsMock.mock.calls).toEqual(
          NAMES_WITH_THEIR_OWN_FONT.slice(0, 4),
        ),
      );
      expect(document.getElementById('language-dialog-overlay')?.classList.contains('show')).toBe(
        false,
      );
    },
  );

  it('keeps the dialog responsive when a glyph preload fails', async () => {
    preloadNativeNameGlyphsMock.mockRejectedValue(new Error('offline'));
    installLanguageSettingsDom();
    initSettings();

    document.getElementById('btn-language-select')?.click();

    expect(document.getElementById('language-dialog-overlay')?.classList.contains('show')).toBe(
      true,
    );
    await vi.waitFor(() => {
      expect(preloadNativeNameGlyphsMock).toHaveBeenCalledTimes(NAMES_WITH_THEIR_OWN_FONT.length);
    });
  });

  it('asks for no more names once the dialog has closed and its button has the focus again', async () => {
    const arrivals: ((loaded: boolean) => void)[] = [];
    preloadNativeNameGlyphsMock.mockImplementation(
      () => new Promise((resolve) => arrivals.push(resolve)),
    );
    installLanguageSettingsDom();
    initSettings();
    const trigger = document.getElementById('btn-language-select')!;
    trigger.focus();
    trigger.click();
    await vi.waitFor(() => expect(arrivals.length).toBeGreaterThan(0));
    // The names around this one have not been asked for.
    document.querySelector<HTMLElement>('.language-option[data-lang="ml"]')?.click();
    await vi.waitFor(() => expect(document.documentElement.lang).toBe('ml-IN'));
    const asked = arrivals.length;

    document.getElementById('btn-language-dialog-done')?.click();
    expect(document.activeElement).toBe(trigger);
    arrivals.forEach((arrive) => arrive(true));
    // Rows readied now would ask for their words first.
    await vi.dynamicImportSettled();
    await new Promise<void>((resolve) => setTimeout(resolve, 20));

    expect(arrivals).toHaveLength(asked);
  });

  it('goes on with the names after a language change that held them back', async () => {
    const arrivals: ((loaded: boolean) => void)[] = [];
    preloadNativeNameGlyphsMock.mockImplementationOnce(
      () => new Promise((resolve) => arrivals.push(resolve)),
    );
    installLanguageSettingsDom();
    initSettings();
    document.getElementById('btn-language-select')?.click();
    await vi.waitFor(() => expect(arrivals).toHaveLength(1));

    const asked = (): number => preloadNativeNameGlyphsMock.mock.calls.length;
    const askedAtThePress = asked();
    let askedAtTheChange = -1;
    bus.once('i18n:changed', () => {
      askedAtTheChange = asked();
    });
    document.querySelector<HTMLElement>('.language-option[data-lang="ml"]')?.click();
    arrivals[0]!(true);

    await vi.waitFor(() => expect(asked()).toBe(NAMES_WITH_THEIR_OWN_FONT.length));
    expect(document.documentElement.lang).toBe('ml-IN');
    expect(askedAtTheChange).toBe(askedAtThePress);
  });

  it.each([
    ['a language in the list', '.language-option[data-lang="en"]', 'en'],
    ['the system language', '#btn-language-system', 'ja'],
  ])(
    'marks %s at the press and changes the words once the mark is seen moving',
    async (_name, pressed, shown) => {
      const time = /--color-change: ([\d.]+)s ease;/u.exec(readFileSync('css/style.css', 'utf8'));
      const halfway = (Number(time?.[1]) * 1000) / 2;
      vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('ja-JP');
      vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['ja-JP']);
      setLanguageMode('ko');
      await vi.waitFor(() => expect(document.documentElement.lang).toBe('ko'));
      await fetchLanguageAhead('ja');
      installLanguageSettingsDom();
      initSettings();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] });
      try {
        document.querySelector<HTMLElement>(pressed)!.click();
        expect(document.querySelector(pressed)?.classList.contains('active')).toBe(true);
        // The time runs once a frame has drawn the mark.
        for (let frame = 0; frame < 2; frame += 1) {
          vi.advanceTimersToNextFrame();
          await vi.advanceTimersByTimeAsync(0);
        }
        await vi.advanceTimersByTimeAsync(halfway - 1);
        expect(document.documentElement.lang).toBe('ko');
        await vi.advanceTimersByTimeAsync(1);
        expect(document.documentElement.lang).toBe(shown);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('switches between explicit selection and system language mode', () => {
    installLanguageSettingsDom();
    initSettings();

    document.getElementById('btn-language-select')?.click();
    document.querySelector<HTMLElement>('.language-option[data-lang="en"]')?.click();

    expect(localStorage.getItem('musixquare-lang')).toBe('en');
    expect(
      document
        .querySelector<HTMLElement>('.language-option[data-lang="en"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      document
        .querySelector<HTMLElement>('.language-option[data-lang="ko"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('false');
    expect(document.getElementById('btn-language-select')?.classList.contains('active')).toBe(true);
    expect(document.getElementById('btn-language-select')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(document.getElementById('language-dialog-overlay')?.classList.contains('show')).toBe(
      true,
    );

    document.getElementById('btn-language-dialog-done')?.click();
    expect(document.getElementById('language-dialog-overlay')?.classList.contains('show')).toBe(
      false,
    );

    document.getElementById('btn-language-system')?.click();

    expect(localStorage.getItem('musixquare-lang')).toBe('system');
    expect(document.getElementById('btn-language-system')?.classList.contains('active')).toBe(true);
    expect(document.getElementById('btn-language-system')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(document.getElementById('btn-language-select')?.getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('keeps the language dialog open when the backdrop is clicked', () => {
    installLanguageSettingsDom();
    initSettings();

    document.getElementById('btn-language-select')?.click();
    const overlay = document.getElementById('language-dialog-overlay')!;

    overlay.click();

    expect(overlay.classList.contains('show')).toBe(true);
  });

  it('restores focus to the language button when Done closes the dialog', () => {
    installLanguageSettingsDom();
    initSettings();

    const trigger = document.getElementById('btn-language-select') as HTMLButtonElement;
    trigger.focus();
    trigger.click();
    document.getElementById('btn-language-dialog-done')?.click();

    expect(document.activeElement).toBe(trigger);
    expect(document.getElementById('language-dialog-overlay')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });

  it('reuses the language dialog from the setup greeting trigger', async () => {
    installLanguageSettingsDom();
    const setupTrigger = document.createElement('button');
    setupTrigger.dataset.setupLanguageTrigger = '';
    document.body.appendChild(setupTrigger);
    initSettings();

    setupTrigger.focus();
    openLanguageDialog();
    expect(document.getElementById('language-dialog-overlay')?.classList.contains('show')).toBe(
      true,
    );
    const active = document.querySelector<HTMLElement>('.language-option.active')!;
    await vi.waitFor(() => expect(document.activeElement).toBe(active));

    document.getElementById('btn-language-dialog-done')?.click();
    expect(document.activeElement).toBe(setupTrigger);
  });

  it('closes on Escape and restores focus to the language button', () => {
    installLanguageSettingsDom();
    initSettings();

    const trigger = document.getElementById('btn-language-select') as HTMLButtonElement;
    const overlay = document.getElementById('language-dialog-overlay')!;
    trigger.focus();
    trigger.click();
    overlay.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(overlay.classList.contains('show')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  // A press on the backdrop moves focus off the dialog to the page body,
  // where a listener on the overlay never hears the key. Back still closes
  // the dialog from there, and Escape behaves exactly like Back (owner
  // decision 2026-10-28).
  it('closes on Escape after a backdrop click, as Back does', () => {
    installLanguageSettingsDom();
    initSettings();

    const trigger = document.getElementById('btn-language-select') as HTMLButtonElement;
    const overlay = document.getElementById('language-dialog-overlay')!;
    trigger.focus();
    trigger.click();
    overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(overlay.classList.contains('show')).toBe(true);
    expect(document.activeElement).toBe(document.body);

    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(true);
    expect(overlay.classList.contains('show')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  describe('exit', () => {
    // As in css/style.css, only the closing class starts the exit. jsdom
    // computes animation longhands from a stylesheet and runs no animation.
    let exitStyle: HTMLStyleElement;
    const endExit = (overlay: HTMLElement) => {
      const event = new Event('animationend');
      Object.defineProperty(event, 'animationName', { value: 'dialogBackdropOut' });
      overlay.dispatchEvent(event);
    };

    beforeEach(() => {
      __resetModalStackForTests();
      exitStyle = document.createElement('style');
      exitStyle.textContent =
        '.dialog-overlay.is-closing { animation-name: dialogBackdropOut; animation-duration: 0.22s; }';
      document.head.appendChild(exitStyle);
    });

    afterEach(() => {
      __resetModalStackForTests();
      exitStyle.remove();
    });

    it('plays the exit of a shown list only, with focus back on its button at once', async () => {
      installLanguageSettingsDom();
      initSettings();
      const trigger = document.getElementById('btn-language-select') as HTMLButtonElement;
      const done = document.getElementById('btn-language-dialog-done')!;
      const overlay = document.getElementById('language-dialog-overlay')!;

      // Closing a list that is not shown plays nothing.
      done.click();
      expect(overlay.classList.contains('is-closing')).toBe(false);

      trigger.focus();
      trigger.click();
      done.click();
      expect(overlay.classList.contains('show')).toBe(false);
      expect(overlay.classList.contains('is-closing')).toBe(true);
      expect(overlay.getAttribute('aria-hidden')).toBe('true');
      expect(document.activeElement).toBe(trigger);
      const settled = vi.fn();
      const observed = whenBackSurfaceSettled().then(settled);
      await Promise.resolve();
      await Promise.resolve();
      expect(settled).not.toHaveBeenCalled();

      // A second close of the closed list changes nothing.
      done.click();
      expect(overlay.classList.contains('is-closing')).toBe(true);
      expect(document.activeElement).toBe(trigger);
      endExit(overlay);
      expect(overlay.classList.contains('is-closing')).toBe(false);
      await observed;
      expect(settled).toHaveBeenCalledOnce();
    });

    it('ends a running exit when the list opens again, so its entrance starts over', async () => {
      installLanguageSettingsDom();
      initSettings();
      const trigger = document.getElementById('btn-language-select') as HTMLButtonElement;
      const overlay = document.getElementById('language-dialog-overlay')!;

      trigger.click();
      document.getElementById('btn-language-dialog-done')!.click();
      expect(overlay.classList.contains('is-closing')).toBe(true);

      trigger.click();
      expect(overlay.classList.contains('is-closing')).toBe(false);
      expect(overlay.classList.contains('show')).toBe(true);
      await whenBackSurfaceSettled();
    });
  });
});

describe('settings subtab scrollbar affordance', () => {
  it('reveals scrollbars in the settings surface after changing subtab', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      `
        <section id="tab-settings">
          <button class="subtab-pill active" data-subtab="general" aria-pressed="true">General</button>
          <button class="subtab-pill" data-subtab="audio" aria-pressed="false">Audio</button>
          <div class="settings-subtab-panel active" data-panel="general"></div>
          <div class="settings-subtab-panel" data-panel="audio"></div>
        </section>
      `,
    );
    initSettings();
    const reveal = vi.fn();
    bus.on('ui:scrollbar-reveal', reveal);

    const general = document.querySelector<HTMLButtonElement>('[data-subtab="general"]');
    const audio = document.querySelector<HTMLButtonElement>('[data-subtab="audio"]');
    audio?.click();

    const settingsPanel = document.getElementById('tab-settings');
    expect(general?.classList.contains('active')).toBe(false);
    expect(general?.getAttribute('aria-pressed')).toBe('false');
    expect(audio?.classList.contains('active')).toBe(true);
    expect(audio?.getAttribute('aria-pressed')).toBe('true');
    expect(settingsPanel?.querySelector('[data-panel="audio"]')?.classList.contains('active')).toBe(
      true,
    );
    expect(reveal).toHaveBeenCalledWith(settingsPanel);
  });

  it('opens another subtab at its top and leaves the open one where it is', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      `
        <section id="tab-settings">
          <button class="subtab-pill active" data-subtab="audio">Audio</button>
          <button class="subtab-pill" data-subtab="help">Help</button>
          <div class="tab-body">
            <div class="settings-subtab-panel active" data-panel="audio"></div>
            <div class="settings-subtab-panel" data-panel="help"></div>
          </div>
        </section>
      `,
    );
    initSettings();
    const chosen = vi.fn();
    bus.on('ui:settings-subtab-chosen', chosen);
    const body = document.querySelector<HTMLElement>('#tab-settings .tab-body')!;
    const audio = document.querySelector<HTMLButtonElement>('[data-subtab="audio"]')!;
    const help = document.querySelector<HTMLButtonElement>('[data-subtab="help"]')!;

    body.scrollTop = 500;
    audio.click();
    expect(body.scrollTop).toBe(500);

    let topAtReveal = -1;
    bus.on('ui:scrollbar-reveal', () => {
      topAtReveal = body.scrollTop;
    });
    help.click();
    expect(topAtReveal).toBe(0);
    expect(chosen).toHaveBeenLastCalledWith('help');

    // The layout change opens one the same way, without counting as a choice.
    chosen.mockClear();
    body.scrollTop = 500;
    bus.emit('ui:show-settings-subtab', 'audio');
    expect(body.scrollTop).toBe(0);
    expect(audio.classList.contains('active')).toBe(true);
    expect(chosen).not.toHaveBeenCalled();
  });
});

describe('initSettings equalizer band names', () => {
  it('names each band slider by the equalizer and its frequency in the selected language', async () => {
    installEffectSettingsDom();
    await setLanguageMode('en');
    initSettings();

    const names = () =>
      [...document.querySelectorAll<HTMLInputElement>('.eq-slider')].map((slider) =>
        slider.getAttribute('aria-label'),
      );
    expect(names()).toEqual([
      'Equalizer 60Hz',
      'Equalizer 230Hz',
      'Equalizer 910Hz',
      'Equalizer 3.6kHz',
      'Equalizer 14kHz',
    ]);

    await setLanguageMode('ko');
    bus.emit('i18n:changed', 'ko');
    expect(names()[0]).toBe(t('settings.eq_band_aria', { freq: '60Hz' }));
    expect(names()[0]).toBe('이퀄라이저 60Hz');
  });
});

describe('initSettings effect slider fill sync', () => {
  it('updates reverb range fill when a preset sets hidden advanced sliders', () => {
    installEffectSettingsDom();
    initSettings();

    document.querySelector<HTMLElement>('#grid-reverb .ch-opt[data-rvb-type="arena"]')?.click();
    document.querySelector<HTMLElement>('#grid-reverb .ch-opt[data-rvb-type="advanced"]')?.click();

    const slider = document.getElementById('reverb-slider') as HTMLInputElement;
    expect(slider.value).toBe('50');
    expect(slider.style.getPropertyValue('--range-progress')).toBe('50%');
    expect(document.getElementById('reverb-sliders-area')?.classList.contains('collapsed')).toBe(
      false,
    );
  });

  it('explains locked global audio settings to non-admin guests', () => {
    installEffectSettingsDom();
    setState('network.hostConn', { open: true } as DataConnection);
    setState('network.isOperator', false);
    initSettings();

    document.querySelector<HTMLElement>('#grid-reverb .ch-opt[data-rvb-type="arena"]')?.click();

    expect(showToast).toHaveBeenCalledWith(
      'Settings sync is on\nFor this device only, turn it off in Settings',
    );
    expect(
      document
        .querySelector('#grid-reverb .ch-opt[data-rvb-type="arena"]')
        ?.classList.contains('active'),
    ).toBe(false);
    expect(document.getElementById('grid-reverb')?.classList.contains('host-ctrl-locked')).toBe(
      true,
    );
    expect(document.getElementById('grid-reverb')?.getAttribute('aria-disabled')).toBe('true');
    expect((document.getElementById('reverb-slider') as HTMLInputElement).disabled).toBe(true);
  });

  it('fails closed when a delegated administrator projection lacks effects control', () => {
    installEffectSettingsDom();
    const hostConn = { open: true } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn);
    markStandardRoomAuthorityConfirmed(hostConn);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', [
      'media.add',
      'playback.control',
      'asset.upload',
      'members.manage',
    ]);
    initSettings();

    document.querySelector<HTMLElement>('#grid-reverb .ch-opt[data-rvb-type="arena"]')?.click();

    expect(showToast).toHaveBeenCalledWith(
      'Settings sync is on\nFor this device only, turn it off in Settings',
    );
    expect(document.getElementById('grid-reverb')?.classList.contains('host-ctrl-locked')).toBe(
      true,
    );
  });

  it('cancels a captured effect drag on authority loss before an immediate regrant', () => {
    installEffectSettingsDom();
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as DataConnection);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['effects.control']);
    initSettings();
    installRangeDragGuard();
    const range = document.getElementById('reverb-decay-slider') as HTMLInputElement;
    vi.spyOn(range, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 100,
      bottom: 20,
      width: 100,
      height: 20,
      toJSON: () => ({}),
    });
    const dispatch = (type: string, clientX: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        pointerId: { value: 1 },
        button: { value: 0 },
        clientX: { value: clientX },
      });
      range.dispatchEvent(event);
    };
    dispatch('pointerdown', 30);
    expect(range.classList.contains('is-dragging')).toBe(true);

    setState('network.standardRoomCapabilities', []);
    expect(range.disabled).toBe(true);
    expect(range.classList.contains('is-dragging')).toBe(false);
    bus.emit('ui:sync-reverb-param', 'decay', 6);
    setState('network.standardRoomCapabilities', ['effects.control']);
    expect(range.disabled).toBe(false);
    dispatch('pointermove', 85);
    dispatch('pointerup', 85);
    expect(range.value).toBe('6');

    dispatch('pointerdown', 65);
    dispatch('pointerup', 65);
    expect(Number(range.value)).toBeGreaterThan(6);
  });

  it('moves the focus from an effect slider to its choices when the right to change it goes', () => {
    installEffectSettingsDom();
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as DataConnection);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['effects.control']);
    initSettings();
    const range = document.getElementById('reverb-decay-slider') as HTMLInputElement;
    range.focus();

    setState('network.standardRoomCapabilities', []);

    expect(range.disabled).toBe(true);
    expect(document.activeElement?.closest('#grid-reverb')).not.toBeNull();
    expect(document.activeElement?.getAttribute('aria-pressed')).toBe('true');
  });

  it('honors an explicitly projected PRO effects capability', () => {
    installEffectSettingsDom();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'coordinator-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['effects.control'],
    });
    initSettings();

    document.querySelector<HTMLElement>('#grid-reverb .ch-opt[data-rvb-type="arena"]')?.click();

    expect(showToast).not.toHaveBeenCalledWith('Only the room owner can change this');
    const arena = document.querySelector<HTMLElement>(
      '#grid-reverb .ch-opt[data-rvb-type="arena"]',
    );
    const off = document.querySelector<HTMLElement>('#grid-reverb .ch-opt[data-rvb-type="off"]');
    expect(arena?.classList.contains('active')).toBe(true);
    expect(arena?.getAttribute('aria-pressed')).toBe('true');
    expect(off?.classList.contains('active')).toBe(false);
    expect(off?.getAttribute('aria-pressed')).toBe('false');
    expect(document.getElementById('grid-reverb')?.classList.contains('host-ctrl-locked')).toBe(
      false,
    );
  });

  it('detects host-synced reverb presets from the audio preset constants', () => {
    installEffectSettingsDom();
    initSettings();

    bus.emit('ui:sync-reverb-param', 'mix', 50);
    bus.emit('ui:sync-reverb-param', 'decay', 5);
    bus.emit('ui:sync-reverb-param', 'predelay', 0.12);
    bus.emit('ui:sync-reverb-param', 'lowcut', 0);
    // Arena's highCut knob value 40 maps to an approximately 6 kHz wet low-pass.
    bus.emit('ui:sync-reverb-param', 'highcut', 40);

    expect(
      document
        .querySelector('#grid-reverb .ch-opt[data-rvb-type="arena"]')
        ?.classList.contains('active'),
    ).toBe(true);
    expect(document.getElementById('reverb-sliders-area')?.classList.contains('collapsed')).toBe(
      true,
    );
  });

  it('updates EQ range fill when a preset sets hidden advanced sliders', () => {
    installEffectSettingsDom();
    initSettings();

    document.querySelector<HTMLElement>('#grid-eq .ch-opt[data-eq-type="bright"]')?.click();
    document.querySelector<HTMLElement>('#grid-eq .ch-opt[data-eq-type="advanced"]')?.click();

    const slider = document.getElementById('eq-slider-4') as HTMLInputElement;
    expect(slider.value).toBe('6');
    expect(slider.style.getPropertyValue('--range-progress')).toBe('75%');
    expect(document.getElementById('eq-sliders-area')?.classList.contains('collapsed')).toBe(false);
  });

  it('commits an EQ preset click as one complete controller update', () => {
    installEffectSettingsDom();
    const send = vi.fn();
    setState('network.appRole', 'guest');
    setState('network.hostConn', { peer: 'host', open: true, send } as unknown as DataConnection);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['effects.control']);
    setState('setup.sessionStarted', true);
    initSettings();

    document.querySelector<HTMLElement>('#grid-eq [data-eq-type="warm"]')!.click();

    expect(getState('audio.eqValues')).toEqual([5, 3, 0, -2, -3]);
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'publish-settings-sync-snapshot',
        settings: expect.objectContaining({
          effects: expect.objectContaining({ equalizer: { bandsDb: [5, 3, 0, -2, -3] } }),
        }),
      }),
    );
    expect(
      document.querySelector('#grid-eq [data-eq-type="warm"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('updates range fill for host-synced effect values', () => {
    installEffectSettingsDom();
    initSettings();

    bus.emit('ui:sync-reverb-param', 'mix', 30);
    bus.emit('ui:sync-eq-band', 0, -6);

    const reverbSlider = document.getElementById('reverb-slider') as HTMLInputElement;
    const eqSlider = document.getElementById('eq-slider-0') as HTMLInputElement;
    expect(reverbSlider.style.getPropertyValue('--range-progress')).toBe('30%');
    expect(eqSlider.style.getPropertyValue('--range-progress')).toBe('25%');
  });

  it('updates EQ preset chips from host-synced band values', () => {
    installEffectSettingsDom();
    initSettings();

    [5, 3, 0, -2, -3].forEach((value, index) => {
      bus.emit('ui:sync-eq-band', index, value);
    });

    expect(
      document.querySelector('#grid-eq .ch-opt[data-eq-type="warm"]')?.classList.contains('active'),
    ).toBe(true);
    expect(
      document.querySelector('#grid-eq .ch-opt[data-eq-type="warm"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      document.querySelector('#grid-eq .ch-opt[data-eq-type="off"]')?.getAttribute('aria-pressed'),
    ).toBe('false');
    expect(document.getElementById('eq-sliders-area')?.classList.contains('collapsed')).toBe(true);
  });

  it('marks EQ as advanced when host-synced band values do not match a preset', () => {
    installEffectSettingsDom();
    initSettings();

    bus.emit('ui:sync-eq-band', 0, -6);

    expect(
      document
        .querySelector('#grid-eq .ch-opt[data-eq-type="advanced"]')
        ?.classList.contains('active'),
    ).toBe(true);
    expect(document.getElementById('eq-sliders-area')?.classList.contains('collapsed')).toBe(false);
  });

  it('marks EQ as off when host-synced band values return to flat', () => {
    installEffectSettingsDom();
    initSettings();

    bus.emit('ui:sync-eq-band', 0, -6);
    for (let index = 0; index < 5; index += 1) {
      bus.emit('ui:sync-eq-band', index, 0);
    }

    expect(
      document.querySelector('#grid-eq .ch-opt[data-eq-type="off"]')?.classList.contains('active'),
    ).toBe(true);
    expect(document.getElementById('eq-sliders-area')?.classList.contains('collapsed')).toBe(true);
  });

  it('toggles bass, treble, and surround independently with pressed-state feedback', () => {
    installEffectSettingsDom();
    bus.on('audio:update-effect', (type, _param, value) => {
      if (type === 'vbass') setState('audio.virtualBass', value / 100);
      if (type === 'exciter') setState('audio.exciter', value > 0);
      if (type === 'stereo') setState('audio.stereoWidth', value / 100);
    });
    initSettings();

    const bass = document.querySelector<HTMLButtonElement>('[data-virtual-effect="bass"]')!;
    const treble = document.querySelector<HTMLButtonElement>('[data-virtual-effect="treble"]')!;
    const surround = document.querySelector<HTMLButtonElement>('[data-virtual-effect="surround"]')!;
    const off = document.querySelector<HTMLButtonElement>('[data-virtual-effect="off"]')!;

    bass.click();
    treble.click();
    surround.click();

    for (const button of [bass, treble, surround]) {
      expect(button.classList.contains('active')).toBe(true);
      expect(button.getAttribute('aria-pressed')).toBe('true');
    }
    expect(off.classList.contains('active')).toBe(false);
    expect(off.getAttribute('aria-pressed')).toBe('false');
    expect(showToast).toHaveBeenNthCalledWith(1, t('toast.virtual_bass_on'));
    expect(showToast).toHaveBeenNthCalledWith(2, t('toast.virtual_treble_on'));
    expect(showToast).toHaveBeenNthCalledWith(3, t('toast.virtual_surround_on'));

    bass.click();

    expect(bass.classList.contains('active')).toBe(false);
    expect(bass.getAttribute('aria-pressed')).toBe('false');
    expect(treble.classList.contains('active')).toBe(true);
    expect(surround.classList.contains('active')).toBe(true);
    expect(showToast).toHaveBeenLastCalledWith(t('toast.virtual_bass_off'));
  });

  it('shows only the two-line routing notice for every host virtual-effect action', () => {
    installEffectSettingsDom();
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');
    const restoreProbe = configureSystemAudioCaptureActivityProbe(() => true);
    bus.on('audio:update-effect', (type, _param, value) => {
      if (type === 'vbass') setState('audio.virtualBass', value / 100);
      if (type === 'exciter') setState('audio.exciter', value > 0);
      if (type === 'stereo') setState('audio.stereoWidth', value / 100);
    });

    try {
      initSettings();

      document.querySelector<HTMLButtonElement>('[data-virtual-effect="bass"]')!.click();
      document.querySelector<HTMLButtonElement>('[data-virtual-effect="treble"]')!.click();
      document.querySelector<HTMLButtonElement>('[data-virtual-effect="surround"]')!.click();

      expect(getState('audio.virtualBass')).toBeCloseTo(0.6);
      expect(getState('audio.exciter')).toBe(true);
      expect(getState('audio.stereoWidth')).toBeCloseTo(1.2);
      expect(showToast).toHaveBeenCalledTimes(3);
      for (const call of vi.mocked(showToast).mock.calls) {
        expect(call).toEqual([t('system_audio.effects_guest_only')]);
      }

      // The policy is derived from current ownership, not a sticky suppression
      // window: a later action outside system audio keeps its normal feedback.
      setState('playback.mode', 'file');
      document.querySelector<HTMLButtonElement>('[data-virtual-effect="bass"]')!.click();
      expect(showToast).toHaveBeenLastCalledWith(t('toast.virtual_bass_off'));
    } finally {
      restoreProbe();
    }
  });

  it('never says effects reach participants while settings sync is off', () => {
    installEffectSettingsDom();
    setState('audio.settingsSyncEnabled', false);
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');
    const restoreProbe = configureSystemAudioCaptureActivityProbe(() => true);

    try {
      initSettings();

      document.querySelector<HTMLButtonElement>('[data-virtual-effect="bass"]')!.click();
      expect(showToast).toHaveBeenCalledExactlyOnceWith(t('toast.virtual_bass_on'));
    } finally {
      restoreProbe();
    }
  });

  it('tells a sharing host who hears the equalizer when it is turned off', () => {
    document.body.innerHTML =
      '<div id="grid-eq"><button class="ch-opt" data-eq-type="off">Off</button></div>';
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');
    // A minute after any earlier notice, past its cooldown.
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    const restoreProbe = configureSystemAudioCaptureActivityProbe(() => true);

    try {
      initSettings();

      document.querySelector<HTMLButtonElement>('[data-eq-type="off"]')!.click();
      expect(showToast).toHaveBeenCalledExactlyOnceWith(t('system_audio.effects_guest_only'));
    } finally {
      restoreProbe();
      now.mockRestore();
    }
  });

  it('keeps local virtual-effect confirmations for a PRO system-audio receiver', () => {
    installEffectSettingsDom();
    setState('audio.settingsSyncEnabled', false);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    setState('network.hostConn', null);
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');
    setState('systemAudio.isReceiving', true);
    const restoreProbe = configureSystemAudioCaptureActivityProbe(() => false);
    bus.on('audio:update-effect', (type, _param, value) => {
      if (type === 'vbass') setState('audio.virtualBass', value / 100);
    });

    try {
      initSettings();

      document.querySelector<HTMLButtonElement>('[data-virtual-effect="bass"]')!.click();

      expect(getState('audio.virtualBass')).toBeCloseTo(0.6);
      expect(showToast).toHaveBeenCalledOnce();
      expect(showToast).toHaveBeenCalledWith(t('toast.virtual_bass_on'));
    } finally {
      restoreProbe();
    }
  });

  it('turns every virtual effect off with one atomic event and one toast', () => {
    installEffectSettingsDom();
    setState('audio.virtualBass', 0.6);
    setState('audio.exciter', true);
    setState('audio.stereoWidth', 1.2);
    const disableVirtualEffects = vi.fn();
    bus.on('audio:disable-virtual-effects', disableVirtualEffects);
    initSettings();

    const off = document.querySelector<HTMLButtonElement>('[data-virtual-effect="off"]')!;
    vi.mocked(showToast).mockClear();
    off.click();

    expect(disableVirtualEffects).toHaveBeenCalledOnce();
    expect(showToast).toHaveBeenCalledOnce();
    expect(showToast).toHaveBeenCalledWith(t('toast.virtual_effects_off'));
    expect(off.classList.contains('active')).toBe(true);
    expect(off.getAttribute('aria-pressed')).toBe('true');
  });

  it('returns a narrowed stereo width to normal with Off', () => {
    initEffectsHandlers();
    installEffectSettingsDom();
    setState('audio.stereoWidth', 0.5);
    initSettings();
    const off = document.querySelector<HTMLButtonElement>('[data-virtual-effect="off"]')!;
    expect(off.getAttribute('aria-pressed')).toBe('false');

    off.click();

    expect(getState('audio.stereoWidth')).toBe(1);
    expect(off.getAttribute('aria-pressed')).toBe('true');
    expect(showToast).toHaveBeenLastCalledWith(t('toast.virtual_effects_off'));
  });

  it('uses the two-line routing notice when a system-audio host turns every effect off', () => {
    installEffectSettingsDom();
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');
    setState('audio.virtualBass', 0.6);
    setState('audio.exciter', true);
    setState('audio.stereoWidth', 1.2);
    const restoreProbe = configureSystemAudioCaptureActivityProbe(() => true);
    const disableVirtualEffects = vi.fn();
    bus.on('audio:disable-virtual-effects', disableVirtualEffects);

    try {
      initSettings();

      document.querySelector<HTMLButtonElement>('[data-virtual-effect="off"]')!.click();

      expect(disableVirtualEffects).toHaveBeenCalledOnce();
      expect(showToast).toHaveBeenCalledOnce();
      expect(showToast).toHaveBeenCalledWith(t('system_audio.effects_guest_only'));
    } finally {
      restoreProbe();
    }
  });

  it('reflects remote virtual-effect sync without producing local action toasts', () => {
    installEffectSettingsDom();
    initSettings();
    vi.mocked(showToast).mockClear();

    setState('audio.virtualBass', 0.6);
    bus.emit('ui:sync-vbass', true);
    setState('audio.exciter', true);
    bus.emit('ui:sync-exciter', true);
    setState('audio.stereoWidth', 1.2);
    bus.emit('ui:sync-surround', true);

    expect(
      [...document.querySelectorAll<HTMLElement>('[data-virtual-effect]')].map((button) => [
        button.dataset.virtualEffect,
        button.getAttribute('aria-pressed'),
      ]),
    ).toEqual([
      ['bass', 'true'],
      ['treble', 'true'],
      ['surround', 'true'],
      ['off', 'false'],
    ]);
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each([
    ['standard', true],
    ['standard', false],
    ['pro', true],
    ['pro', false],
  ] as const)(
    'keeps virtual-effect controls aligned with audio in %s rooms (settings sync: %s)',
    (kind, settingsSyncEnabled) => {
      installEffectSettingsDom();
      setState('room.context', {
        kind,
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: [],
      });
      setState('audio.settingsSyncEnabled', settingsSyncEnabled);
      initSettings();
      const command = vi.fn();
      bus.on('audio:update-effect', command);
      bus.on('audio:disable-virtual-effects', command);
      vi.mocked(showToast).mockClear();

      const expectControls = (enabled: string[]) => {
        for (const button of document.querySelectorAll<HTMLElement>('[data-virtual-effect]')) {
          const active = enabled.includes(button.dataset.virtualEffect!);
          expect(button.classList.contains('active')).toBe(active);
          expect(button.getAttribute('aria-pressed')).toBe(String(active));
        }
      };

      // Demo and other non-settings surfaces use these audio setters without
      // sending a separate UI event. Display the actual combination each time.
      setVirtualBass(60);
      expectControls(['bass']);
      setExciter(true);
      expectControls(['bass', 'treble']);
      setStereoWidth(120);
      expectControls(['bass', 'treble', 'surround']);
      setVirtualBass(0);
      expectControls(['treble', 'surround']);

      // An interrupted demo restores its snapshot directly into the state store.
      setState('audio.exciter', false);
      setState('audio.stereoWidth', 1);
      expectControls(['off']);

      // A connected service can narrow the sound, which no button does. Off
      // would then be wrong, also when the room's settings are projected.
      setStereoWidth(0);
      expectControls([]);
      bus.emit('ui:sync-surround', false);
      bus.emit('ui:sync-vbass', false);
      expectControls([]);
      setVirtualBass(60);
      expectControls(['bass']);
      setVirtualBass(0);
      setStereoWidth(100);
      expectControls(['off']);
      expect(command).not.toHaveBeenCalled();
      expect(showToast).not.toHaveBeenCalled();
    },
  );
});

describe('canonical effect state projection', () => {
  it('projects the device role on mount, state changes, and reinitialization without commands', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="woofer-cutoff-control" class="collapsed"></div>',
    );
    setState('audio.channelMode', -1);
    const command = vi.fn();
    bus.on('audio:set-channel-mode', command);
    initSettings();
    expect(document.querySelector('[data-ch="-1"]')!.getAttribute('aria-pressed')).toBe('true');

    setState('audio.channelMode', 1);
    expect(document.querySelector('[data-ch="1"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-ch="-1"]')!.classList.contains('active')).toBe(false);
    expect(document.querySelector('[data-role-mode="1"]')!.classList.contains('active')).toBe(true);
    expect(document.getElementById('settings-role-description')!.dataset.i18n).toBe(
      'settings.role_right_desc',
    );

    setState('audio.channelMode', 2);
    initSettings();
    expect(document.querySelector('[data-ch="2"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('woofer-cutoff-control')!.classList.contains('collapsed')).toBe(
      false,
    );
    expect(command).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('shows a woofer cutoff brought back from the previous page', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<input type="range" id="cutoff-slider" min="60" max="200" value="120"><span id="val-cutoff"></span>',
    );
    initSettings();

    setState('audio.subFreq', 90);

    expect(document.querySelector<HTMLInputElement>('#cutoff-slider')!.value).toBe('90');
    expect(document.getElementById('val-cutoff')!.innerText).toBe('90Hz');
  });

  it('preserves the temporary Center presentation while system audio is captured', () => {
    const restoreProbe = configureSystemAudioCaptureActivityProbe(() => true);
    try {
      setState('audio.channelMode', -1);
      initSettings();
      expect(document.querySelector('[data-ch="0"]')!.getAttribute('aria-pressed')).toBe('true');
      setState('audio.channelMode', 1);
      expect(document.querySelector('[data-ch="0"]')!.getAttribute('aria-pressed')).toBe('true');
      expect(getState('audio.channelMode')).toBe(1);
    } finally {
      restoreProbe();
    }
  });

  it('shows Center on the whole role section while sharing and the device role again after it', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="woofer-cutoff-control" class="collapsed"></div>',
    );
    let capturing = false;
    const restoreProbe = configureSystemAudioCaptureActivityProbe(() => capturing);
    const shown = () => ({
      button: document.querySelector<HTMLElement>('#grid-standard [aria-pressed="true"]')?.dataset
        .ch,
      diagram:
        document.querySelector('[data-role-mode="2"]')!.classList.contains('active') && 'subwoofer',
      description: document.getElementById('settings-role-description')!.dataset.i18n,
      cutoff: !document.getElementById('woofer-cutoff-control')!.classList.contains('collapsed'),
    });
    document.querySelector<HTMLElement>('[data-role-mode="1"]')!.dataset.roleMode = '2';
    const subwoofer = {
      button: '2',
      diagram: 'subwoofer',
      description: 'settings.role_subwoofer_desc',
      cutoff: true,
    };
    try {
      setState('audio.channelMode', 2);
      initSettings();
      expect(shown()).toEqual(subwoofer);

      capturing = true;
      bus.emit('system-audio:capture-changed');
      expect(shown()).toEqual({
        button: '0',
        diagram: false,
        description: 'settings.role_center_desc',
        cutoff: false,
      });
      expect(getState('audio.channelMode')).toBe(2);

      capturing = false;
      bus.emit('system-audio:capture-changed');
      expect(shown()).toEqual(subwoofer);
    } finally {
      restoreProbe();
    }
  });

  it('mounts and remounts retained Off parameters without issuing an audio action', () => {
    installEffectSettingsDom();
    setState('audio.reverbDecay', 8);
    setState('audio.reverbPreDelay', 0.3);
    const command = vi.fn();
    bus.on('audio:reverb-type-change', command);
    bus.on('audio:update-effect', command);
    initSettings();
    expect(document.querySelector<HTMLInputElement>('#reverb-decay-slider')!.value).toBe('8');
    expect(document.querySelector('[data-rvb-type="off"]')!.getAttribute('aria-pressed')).toBe(
      'true',
    );
    document.querySelector<HTMLButtonElement>('[data-rvb-type="advanced"]')!.click();
    expect(document.querySelector<HTMLInputElement>('#reverb-predelay-slider')!.value).toBe('0.3');
    expect(document.getElementById('reverb-sliders-area')!.classList.contains('collapsed')).toBe(
      false,
    );

    setState('audio.reverbDecay', 9);
    initSettings();
    expect(document.querySelector<HTMLInputElement>('#reverb-decay-slider')!.value).toBe('9');
    expect(command).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('keeps an explicit Off button action as a reset rather than a projection', () => {
    installEffectSettingsDom();
    setState('audio.reverbDecay', 8);
    setState('audio.reverbPreDelay', 0.3);
    initSettings();
    const command = vi.fn();
    bus.on('audio:reverb-type-change', command);
    document.querySelector<HTMLButtonElement>('[data-rvb-type="off"]')!.click();
    expect(command).toHaveBeenCalledExactlyOnceWith('off');
    expect(document.querySelector<HTMLInputElement>('#reverb-decay-slider')!.value).toBe('5');
    expect(document.querySelector<HTMLInputElement>('#reverb-predelay-slider')!.value).toBe('0.1');
    expect(document.querySelector('[data-rvb-type="off"]')!.getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it.each(['standard', 'pro'] as const)(
    'preserves accepted custom reverb values when the %s canonical mix is off',
    async (kind) => {
      installEffectSettingsDom();
      setState('room.context', {
        kind,
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: [],
      });
      initSettings();
      const effects = createDefaultRoomEffectsState();
      effects.reverb.decaySeconds = 8;
      effects.reverb.preDelaySeconds = 0.3;

      if (kind === 'standard') {
        const host = {
          peer: 'settings-audit-host',
          open: true,
          send: vi.fn(),
        } as unknown as DataConnection;
        setState('network.appRole', 'guest');
        setState('network.hostConn', host);
        initEffectsHandlers();
        await handleData(
          {
            type: MSG.SETTINGS_SYNC_SNAPSHOT,
            version: 1,
            epoch: 1,
            sequence: 1,
            settings: { masterVolume: 1, effects },
          },
          host,
        );
      } else {
        expect(acceptCanonicalRoomSettings(effects)).toBe(true);
      }
      expect(getState('audio.reverbMix')).toBe(0);
      expect(getState('audio.reverbDecay')).toBe(8);
      expect(getState('audio.reverbPreDelay')).toBe(0.3);
      expect(document.querySelector<HTMLInputElement>('#reverb-decay-slider')!.value).toBe('8');
      expect(document.querySelector<HTMLInputElement>('#reverb-predelay-slider')!.value).toBe(
        '0.3',
      );
    },
  );

  it.each([
    [0.1, 0.8],
    [10, 1],
  ])('represents canonical reverb decay %s / predelay %s in the controls', (decay, predelay) => {
    installEffectSettingsDom();
    initSettings();
    const command = vi.fn();
    bus.on('audio:reverb-type-change', command);
    bus.on('audio:update-effect', command);
    bus.on('audio:set-eq', command);
    bus.on('audio:disable-virtual-effects', command);
    bus.on('settings-sync:publish-local', command);
    const effects = createDefaultRoomEffectsState();
    effects.reverb.mixPercent = 25;
    effects.reverb.decaySeconds = decay;
    effects.reverb.preDelaySeconds = predelay;

    expect(acceptCanonicalRoomSettings(effects)).toBe(true);
    expect(getState('audio.reverbDecay')).toBe(decay);
    expect(getState('audio.reverbPreDelay')).toBe(predelay);
    expect(document.querySelector<HTMLInputElement>('#reverb-decay-slider')!.value).toBe(
      String(decay),
    );
    expect(document.querySelector<HTMLInputElement>('#reverb-predelay-slider')!.value).toBe(
      String(predelay),
    );
    expect(command).not.toHaveBeenCalled();
  });

  it.each(['standard', 'pro'] as const)(
    'keeps canonical effects and control locks coherent through %s sync opt-out and opt-in',
    async (kind) => {
      installEffectSettingsDom();
      installSettingsSyncDom();
      setState('room.context', {
        kind,
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: [],
      });
      const host = {
        peer: 'settings-audit-host',
        open: true,
        send: vi.fn(),
      } as unknown as DataConnection;
      if (kind === 'standard') {
        setState('network.appRole', 'guest');
        setState('network.hostConn', host);
        initEffectsHandlers();
      }
      initSettings();
      const effects = createDefaultRoomEffectsState();
      effects.reverb = {
        mixPercent: 50,
        decaySeconds: 5,
        preDelaySeconds: 0.12,
        lowCutPercent: 0,
        highCutPercent: 40,
      };
      effects.equalizer.bandsDb = [3, 2, 0, -1, -2];
      effects.virtualBass.strengthPercent = 60;
      const apply = async () => {
        if (kind === 'pro') expect(acceptCanonicalRoomSettings(effects)).toBe(true);
        else
          await handleData(
            {
              type: MSG.SETTINGS_SYNC_SNAPSHOT,
              version: 1,
              epoch: 1,
              sequence: 2,
              settings: { masterVolume: 1, effects },
            },
            host,
          );
      };
      setSettingsSyncEnabled(false);
      await apply();
      expect(getState('audio.reverbMix')).toBe(0);
      expect(document.querySelector<HTMLInputElement>('#reverb-slider')!.value).toBe('0');
      expect(document.querySelector<HTMLInputElement>('#reverb-slider')!.disabled).toBe(false);
      expect(
        document.querySelector('[data-virtual-effect="off"]')!.getAttribute('aria-pressed'),
      ).toBe('true');

      setSettingsSyncEnabled(true);
      await apply();
      expect(getState('audio.reverbMix')).toBe(0.5);
      expect(document.querySelector<HTMLInputElement>('#reverb-slider')!.value).toBe('50');
      expect(document.querySelector<HTMLInputElement>('#reverb-slider')!.disabled).toBe(true);
      expect(document.querySelector('[data-rvb-type="arena"]')!.getAttribute('aria-pressed')).toBe(
        'true',
      );
      expect(
        document.querySelector('[data-virtual-effect="bass"]')!.getAttribute('aria-pressed'),
      ).toBe('true');
      expect(document.querySelector<HTMLInputElement>('#eq-slider-0')!.value).toBe('3');
    },
  );
});

describe('UI sound preference', () => {
  it('starts off and persists opt-in while updating the active control', () => {
    installUiSoundsDom();
    initSettings();

    const on = document.querySelector<HTMLElement>('[data-ui-sounds="on"]')!;
    const off = document.querySelector<HTMLElement>('[data-ui-sounds="off"]')!;
    expect(off.classList.contains('active')).toBe(true);
    expect(on.classList.contains('active')).toBe(false);

    on.click();

    expect(localStorage.getItem('musixquare-ui-sounds-enabled')).toBe('1');
    expect(on.classList.contains('active')).toBe(true);
    expect(off.classList.contains('active')).toBe(false);
    expect(on.getAttribute('aria-pressed')).toBe('true');
  });
});
