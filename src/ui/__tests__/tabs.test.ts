/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState } from '../../core/state.ts';

// View transitions are outside this unit; run their callback synchronously.
vi.mock('../dom.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../dom.ts')>();
  return {
    ...actual,
    animateTransition: vi.fn((cb: () => void) => cb()),
  };
});

import { updateTitleWithMarquee } from '../dom.ts';
import { switchTab, initTabs } from '../tabs.ts';

beforeEach(() => {
  resetState();
  bus.clear();
  document.body.innerHTML = `
    <a class="skip-link" href="#tab-play">Skip to content</a>
    <nav class="bottom-nav">
      <button class="nav-item active" data-tab="play" aria-selected="true">Play</button>
      <button class="nav-item" data-tab="settings" aria-selected="false">Settings</button>
      <button class="nav-item" data-tab="devices" aria-selected="false">Devices</button>
    </nav>
    <div id="tab-play" class="tab-content active" role="tabpanel" tabindex="-1"><div class="tab-body"></div></div>
    <div id="tab-settings" class="tab-content" role="tabpanel" tabindex="-1"></div>
    <div id="tab-devices" class="tab-content" role="tabpanel" tabindex="-1"></div>
  `;
});

describe('switchTab', () => {
  it('activates the target tab content', () => {
    switchTab('settings');
    expect(document.getElementById('tab-settings')!.classList.contains('active')).toBe(true);
  });

  it('deactivates previously active tab', () => {
    switchTab('settings');
    expect(document.getElementById('tab-play')!.classList.contains('active')).toBe(false);
  });

  it('activates corresponding nav item', () => {
    switchTab('settings');
    const navItem = document.querySelector('.nav-item[data-tab="settings"]')!;
    expect(navItem.classList.contains('active')).toBe(true);
    expect(navItem.getAttribute('aria-selected')).toBe('true');
  });

  it('deactivates other nav items', () => {
    switchTab('settings');
    const playNav = document.querySelector('.nav-item[data-tab="play"]')!;
    expect(playNav.classList.contains('active')).toBe(false);
    expect(playNav.getAttribute('aria-selected')).toBe('false');
  });

  it('emits ui:settings-tab-opened for settings tab', () => {
    const fn = vi.fn();
    bus.on('ui:settings-tab-opened', fn);
    switchTab('settings');
    expect(fn).toHaveBeenCalled();
  });

  it('does not emit ui:settings-tab-opened for play tab', () => {
    const fn = vi.fn();
    bus.on('ui:settings-tab-opened', fn);
    switchTab('play');
    expect(fn).not.toHaveBeenCalled();
  });

  it('emits ui:close-chat-drawer on every tab switch', () => {
    const fn = vi.fn();
    bus.on('ui:close-chat-drawer', fn);
    switchTab('devices');
    expect(fn).toHaveBeenCalled();
  });

  it('emits the generic tab lifecycle signal used to cancel playlist gestures', () => {
    const fn = vi.fn();
    bus.on('ui:tab-changed', fn);
    switchTab('settings');
    expect(fn).toHaveBeenCalledWith('settings');
  });

  it('briefly advertises scrolling only inside the newly active tab', () => {
    const fn = vi.fn();
    bus.on('ui:scrollbar-reveal', fn);

    switchTab('settings');

    expect(fn).toHaveBeenCalledOnce();
    expect(fn).toHaveBeenCalledWith(document.getElementById('tab-settings'));
  });
});

describe('a long title set while another tab hides the player', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is measured when the Play tab shows again, and one already moving is left alone', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    const play = document.getElementById('tab-play')!;
    play.innerHTML = '<div class="track-title-wrapper"><div id="track-title"></div></div>';
    const title = document.getElementById('track-title')!;
    const width = (value: number) => (play.classList.contains('active') ? value : 0);
    Object.defineProperty(title, 'scrollWidth', { get: () => width(252) });
    Object.defineProperty(title.parentElement!, 'clientWidth', { get: () => width(160) });

    switchTab('settings');
    updateTitleWithMarquee('A long title chosen in the playlist');
    expect(title.classList.contains('marquee')).toBe(false);

    switchTab('play');
    expect(title.classList.contains('marquee')).toBe(true);
    expect(title.style.getPropertyValue('--marquee-offset')).toBe('-92px');

    const restarted = vi.spyOn(title.style, 'setProperty');
    switchTab('play');
    expect(title.classList.contains('marquee')).toBe(true);
    expect(restarted).not.toHaveBeenCalled();
  });
});

describe('initTabs', () => {
  it.each([
    [true, 'auto'],
    [false, 'smooth'],
  ] as const)(
    'uses %s reduced motion preference when returning to the top',
    (reduced, behavior) => {
      vi.stubGlobal(
        'matchMedia',
        (query: string) =>
          ({
            matches: query === '(prefers-reduced-motion: reduce)' && reduced,
            addEventListener: vi.fn(),
          }) as unknown as MediaQueryList,
      );
      try {
        const body = document.querySelector<HTMLElement>('#tab-play .tab-body')!;
        const scrollTo = vi.fn();
        body.scrollTo = scrollTo;
        body.scrollTop = 1200;
        initTabs();

        document.querySelector<HTMLButtonElement>('.bottom-nav [data-tab="play"]')!.click();

        expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior });
        expect(document.getElementById('tab-play')!.classList.contains('active')).toBe(true);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it('returns an open tab to its top where the panel scrolls instead of its body', () => {
    document.body.insertAdjacentHTML('beforeend', '<button id="btn-help-compact"></button>');
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="tab-guide" class="tab-content"><div class="tab-body"></div></div>',
    );
    initTabs();
    const play = document.getElementById('tab-play')!;
    play.scrollTop = 300;
    document.querySelector<HTMLButtonElement>('.bottom-nav [data-tab="play"]')!.click();
    expect(play.scrollTop).toBe(0);

    // Help of the icon row, which opens the same view, returns it as well.
    const help = document.getElementById('btn-help-compact')!;
    const guide = document.getElementById('tab-guide')!;
    help.click();
    guide.scrollTop = 300;
    const changed = vi.fn();
    bus.on('ui:tab-changed', changed);
    help.click();
    expect(guide.scrollTop).toBe(0);
    expect(changed).not.toHaveBeenCalled();
  });

  it('initializes without error', () => {
    expect(() => initTabs()).not.toThrow();
  });

  it('handles programmatic tab switch via bus', () => {
    initTabs();
    bus.emit('ui:switch-tab', 'settings');
    expect(document.getElementById('tab-settings')!.classList.contains('active')).toBe(true);
  });

  it('moves focus past navigation into the visible tab panel', () => {
    initTabs();

    document.querySelector<HTMLAnchorElement>('.skip-link')?.click();

    expect(document.activeElement).toBe(document.getElementById('tab-play'));
  });

  it('updates the skip target and focuses the newly active panel', () => {
    initTabs();
    switchTab('settings');

    const skipLink = document.querySelector<HTMLAnchorElement>('.skip-link')!;
    expect(skipLink.getAttribute('href')).toBe('#tab-settings');
    skipLink.click();

    expect(document.activeElement).toBe(document.getElementById('tab-settings'));
  });

  it('takes the dashboard links past the playlist to the chat field and the settings', () => {
    document.querySelector('.skip-link')!.insertAdjacentHTML(
      'afterend',
      `<a class="skip-link skip-link-column" href="#chat-input">Skip to chat</a>
       <a class="skip-link skip-link-column" href="#tab-settings">Skip to settings</a>`,
    );
    document.body.insertAdjacentHTML('beforeend', '<div id="chat-input" tabindex="0"></div>');
    initTabs();
    const [chat, settings] = document.querySelectorAll<HTMLAnchorElement>('.skip-link-column');

    chat!.click();
    expect(document.activeElement).toBe(document.getElementById('chat-input'));
    settings!.click();
    expect(document.activeElement).toBe(document.getElementById('tab-settings'));
    expect(document.getElementById('tab-play')!.classList.contains('active')).toBe(true);
  });

  it('retains tab focus for keyboard or assistive-tech click activation', () => {
    initTabs();
    const settings = document.querySelector<HTMLButtonElement>('[data-tab="settings"]')!;
    settings.focus();

    settings.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));

    expect(document.activeElement).toBe(settings);
    expect(settings.getAttribute('aria-selected')).toBe('true');
  });

  it('clears persistent focus after pointer activation', () => {
    initTabs();
    const settings = document.querySelector<HTMLButtonElement>('[data-tab="settings"]')!;
    settings.focus();

    settings.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

    expect(document.activeElement).not.toBe(settings);
  });
});

function useLayout(desktop: boolean): (next: boolean) => void {
  const listeners = new Set<() => void>();
  const query = {
    matches: desktop,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: () => undefined,
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query),
  );
  return (next) => {
    query.matches = next;
    listeners.forEach((listener) => listener());
  };
}

describe('the view across a change between the tabs and the dashboard', () => {
  const active = () => document.querySelector('.tab-content.active')!.id;
  const shown = vi.fn();

  beforeEach(() => {
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div id="tab-connect" class="tab-content"></div>
       <div id="tab-guide" class="tab-content"></div>
       <div id="tab-playlist" class="tab-content"><ul id="playlist-ui"></ul></div>
       <button class="subtab-pill active" data-subtab="general"></button>`,
    );
    shown.mockReset();
    bus.on('ui:show-settings-subtab', shown);
  });

  afterEach(() => {
    document.body.classList.remove('has-fake-fullscreen');
    vi.unstubAllGlobals();
  });

  it('opens the settings subtab of the tab that was open', () => {
    const setDesktop = useLayout(false);
    initTabs();

    setDesktop(true);
    expect(shown).not.toHaveBeenCalled();
    setDesktop(false);
    expect(active()).toBe('tab-play');

    switchTab('connect');
    setDesktop(true);
    expect(shown).toHaveBeenLastCalledWith('connect');
    setDesktop(false);
    expect(active()).toBe('tab-connect');

    switchTab('guide');
    setDesktop(true);
    expect(shown).toHaveBeenLastCalledWith('help');
    setDesktop(false);

    // The settings tab holds General and Audio, so only the others give way.
    switchTab('settings');
    setDesktop(true);
    expect(shown).toHaveBeenCalledTimes(2);
    setDesktop(false);
    document.querySelector<HTMLElement>('.subtab-pill')!.dataset.subtab = 'help';
    setDesktop(true);
    expect(shown).toHaveBeenLastCalledWith('general');
  });

  it.each([
    ['connect', 'tab-connect'],
    ['help', 'tab-guide'],
    ['audio', 'tab-settings'],
  ])('opens the tab of the %s pill chosen last, under an open chat', (subtab, tab) => {
    const setDesktop = useLayout(true);
    initTabs();
    const closeChat = vi.fn();
    bus.on('ui:close-chat-drawer', closeChat);

    bus.emit('ui:settings-subtab-chosen', subtab);
    setDesktop(false);

    expect(active()).toBe(tab);
    expect(closeChat).not.toHaveBeenCalled();
  });

  it('keeps the tab when a later choice or a fullscreen video came after the pill', () => {
    const setDesktop = useLayout(true);
    initTabs();
    bus.emit('ui:settings-subtab-chosen', 'connect');
    bus.emit('ui:switch-tab', 'play');
    setDesktop(false);
    expect(active()).toBe('tab-play');

    setDesktop(true);
    bus.emit('ui:settings-subtab-chosen', 'connect');
    document.body.classList.add('has-fake-fullscreen');
    setDesktop(false);
    expect(active()).toBe('tab-play');
  });

  it('opens the playlist while tracks are being selected in it', () => {
    const setDesktop = useLayout(true);
    initTabs();
    const changed = vi.fn();
    bus.on('ui:tab-changed', changed);
    bus.emit('ui:settings-subtab-chosen', 'connect');
    document.getElementById('playlist-ui')!.classList.add('has-removal-selection');

    setDesktop(false);

    // Any other tab would end the selection.
    expect(changed).toHaveBeenCalledExactlyOnceWith('playlist');
    expect(active()).toBe('tab-playlist');
  });
});

describe('the Play panel behind another tab', () => {
  const play = () => document.getElementById('tab-play')!;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('takes no keyboard focus while YouTube keeps it rendered, and does again on return', () => {
    useLayout(false);
    initTabs();
    expect(play().hasAttribute('inert')).toBe(false);

    switchTab('settings');
    expect(play().hasAttribute('inert')).toBe(true);

    switchTab('play');
    expect(play().hasAttribute('inert')).toBe(false);
  });

  it('stays reachable on the dashboard, which shows it beside every tab', () => {
    const setDesktop = useLayout(true);
    initTabs();
    switchTab('settings');
    expect(play().hasAttribute('inert')).toBe(false);

    setDesktop(false);
    expect(play().hasAttribute('inert')).toBe(true);
    setDesktop(true);
    expect(play().hasAttribute('inert')).toBe(false);
  });
});

describe('tabs the layout hides', () => {
  // The compact sidebar's icon row (360px tall and below) hides the Help tab
  // and shows Help beside the role badge (owner decision 2026-12-06).
  beforeEach(() => {
    document
      .querySelector('.bottom-nav')!
      .insertAdjacentHTML(
        'beforeend',
        '<button class="nav-item" data-tab="guide" aria-selected="false" style="display: none">Help</button>',
      );
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="tab-guide" class="tab-content" role="tabpanel" tabindex="-1"></div>',
    );
  });

  it('moves the arrow keys over the shown tabs only', () => {
    initTabs();
    const play = document.querySelector<HTMLButtonElement>('[data-tab="play"]')!;
    const devices = document.querySelector<HTMLButtonElement>('[data-tab="devices"]')!;
    play.focus();

    play.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(document.activeElement).toBe(devices);
    expect(document.getElementById('tab-devices')!.classList.contains('active')).toBe(true);

    devices.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement).toBe(play);

    play.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(devices);
  });

  it('goes to the tab on the side of the arrow, in a row and in a column', () => {
    initTabs();
    const nav = document.querySelector<HTMLElement>('.bottom-nav')!;
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(event);
      return [(document.activeElement as HTMLElement).dataset.tab, event.defaultPrevented];
    };
    document.querySelector<HTMLElement>('[data-tab="play"]')!.focus();

    // Beside a row of tabs, Up and Down go on scrolling the page.
    expect(press('ArrowDown')).toEqual(['play', false]);
    expect(press('ArrowUp')).toEqual(['play', false]);

    nav.style.direction = 'rtl';
    expect(press('ArrowLeft')).toEqual(['settings', true]);
    expect(press('ArrowRight')).toEqual(['play', true]);
    nav.style.direction = '';

    nav.style.flexDirection = 'column';
    window.dispatchEvent(new Event('resize'));
    expect(nav.getAttribute('aria-orientation')).toBe('vertical');
    expect(press('ArrowDown')).toEqual(['settings', true]);
    expect(press('ArrowUp')).toEqual(['play', true]);

    // Past either end the key stays with the browser, so a TV remote can leave.
    expect(press('ArrowUp')).toEqual(['play', false]);
    expect(press('End')).toEqual(['devices', true]);
    expect(press('ArrowDown')).toEqual(['devices', false]);

    nav.style.flexDirection = '';
    window.dispatchEvent(new Event('resize'));
    expect(nav.hasAttribute('aria-orientation')).toBe(false);
  });

  it('keeps a shown tab in the Tab order while the hidden Help tab is selected', () => {
    initTabs();
    switchTab('guide');

    const guide = document.querySelector('[data-tab="guide"]')!;
    expect(guide.getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-tab="play"]')!.getAttribute('tabindex')).toBe('0');
    expect(document.querySelector('[data-tab="settings"]')!.getAttribute('tabindex')).toBe('-1');

    (guide as HTMLElement).style.display = '';
    switchTab('guide');
    expect(guide.getAttribute('tabindex')).toBe('0');
    expect(document.querySelector('[data-tab="play"]')!.getAttribute('tabindex')).toBe('-1');
  });

  it('says on the Help button of the icon row that Help is open', () => {
    document.body.insertAdjacentHTML('beforeend', '<button id="btn-help-compact"></button>');
    initTabs();
    const help = document.getElementById('btn-help-compact')!;

    help.click();
    expect(help.getAttribute('aria-current')).toBe('true');

    switchTab('play');
    expect(help.hasAttribute('aria-current')).toBe(false);
  });
});
