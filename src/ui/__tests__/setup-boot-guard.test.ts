// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { compileClassicRuntimeForBrowserTest } from '../../core/__tests__/classic-runtime-test-asset.ts';
import en from '../../i18n/en.ts';
import ja from '../../i18n/ja.ts';
import { failOpenSetupBootGuard } from '../setup-boot-guard.ts';

// Keep the setup orchestrator, its DOM updates, and the transition adapter real.
// The only deferred UI boundary below is the browser's native update callback.
vi.mock('../../core/capability.ts', () => ({ cancelCapabilityChallenge: vi.fn() }));
const platform = vi.hoisted(() => ({ ios: false, android: false }));
vi.mock('../../core/platform.ts', () => ({
  get IS_IOS() {
    return platform.ios;
  },
  get IS_ANDROID() {
    return platform.android;
  },
  onCompactLandscapeChange: vi.fn(),
  isCompactLandscape: vi.fn(() => false),
}));
vi.mock('../../network/peer.ts', () => ({
  cancelPendingSessionSetup: vi.fn(),
  joinSession: vi.fn(),
}));
vi.mock('../../network/standard-room-prerequisites.ts', () => ({
  scheduleStandardRoomPrerequisiteWarmup: vi.fn(),
}));
vi.mock('../../core/session-reset.ts', () => ({
  scheduleDocumentReload: vi.fn(),
  scheduleSessionReset: vi.fn(),
}));
vi.mock('../../player/ownership.ts', () => ({
  isPlaybackModeYouTube: vi.fn(() => false),
}));
vi.mock('../../core/wake-lock.ts', () => ({ activateNoSleep: vi.fn() }));
const language = vi.hoisted(() => ({
  dictionary: undefined as Record<string, string> | undefined,
}));
vi.mock('../../i18n/index.ts', async () => {
  const { default: en } = await import('../../i18n/en.ts');
  return {
    t: (key: keyof typeof en, params?: Record<string, string | number>) =>
      (language.dictionary ?? en)[key]?.replace(/\{\{(\w+)\}\}/gu, (placeholder, name: string) =>
        params?.[name] === undefined ? placeholder : String(params[name]),
      ),
    getResolvedLanguage: () => 'en',
    synchronizeCurrentLocalizedAppHead: vi.fn(),
  };
});
vi.mock('../toast.ts', () => ({ showToast: vi.fn(), showLoader: vi.fn() }));
vi.mock('../dialog.ts', () => ({ showDialog: vi.fn() }));
vi.mock('../player-controls.ts', () => ({
  updateRoleBadge: vi.fn(),
  updateInviteCodeUI: vi.fn(),
  showPlacementToastForChannel: vi.fn(),
}));
vi.mock('../settings.ts', () => ({
  openLanguageDialog: vi.fn(),
  selectStandardChannelButton: vi.fn(),
}));
vi.mock('../setup-host.ts', () => ({ startHostFlow: vi.fn(), setHostGoBack: vi.fn() }));
vi.mock('../../youtube/player.ts', () => ({
  precreateYouTubePlayer: vi.fn(),
  isYouTubePrimeReadyForGesture: () => true,
  waitForYouTubePrimeReady: vi.fn(),
}));
vi.mock('../../pro-room/setup-flow.ts', () => ({ enterProRoomFromSetup: vi.fn() }));
vi.mock('../setup-start.ts', () => ({ prepareSetupStartFromGesture: vi.fn() }));
vi.mock('../setup-qr-scanner.ts', () => ({
  initGuestQrScanner: vi.fn(),
  stopGuestQrScanner: vi.fn(),
}));
vi.mock('../onboarding-diagnostics.ts', () => ({
  initOnboardingDiagnostics: vi.fn(),
  openOnboardingDiagnostics: vi.fn(),
}));

describe('setup boot guard failure recovery', () => {
  let queuedFrame: FrameRequestCallback | undefined;

  beforeEach(() => {
    document.documentElement.className = 'setup-boot-block';
    document.body.innerHTML = `
      <div id="setup-overlay"></div>
      <nav class="app-entrance app-entrance-up" style="--entrance-delay: 400ms"></nav>
    `;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        queuedFrame = callback;
        return 1;
      }),
    );
  });

  afterEach(() => {
    queuedFrame = undefined;
    vi.unstubAllGlobals();
    document.documentElement.className = '';
    document.body.innerHTML = '';
  });

  it('waits one frame, retires prepared entrance motion, and restores a visible failure surface', () => {
    failOpenSetupBootGuard();

    expect(document.documentElement.classList.contains('setup-boot-block')).toBe(true);
    queuedFrame?.(0);

    const nav = document.querySelector<HTMLElement>('nav');
    expect(document.documentElement.classList.contains('setup-boot-block')).toBe(false);
    expect(document.documentElement.classList.contains('setup-boot-failed')).toBe(true);
    expect(nav?.classList.contains('app-entrance')).toBe(false);
    expect(nav?.classList.contains('app-entrance-up')).toBe(false);
    expect(nav?.style.getPropertyValue('--entrance-delay')).toBe('');
  });

  it('keeps the guard handoff untouched when the queued setup overlay wins first', () => {
    failOpenSetupBootGuard();
    document.getElementById('setup-overlay')?.classList.add('active');
    queuedFrame?.(0);

    expect(document.documentElement.classList.contains('setup-boot-block')).toBe(true);
    expect(document.documentElement.classList.contains('setup-boot-failed')).toBe(false);
    expect(document.querySelector('nav')?.classList.contains('app-entrance')).toBe(true);
    expect(document.querySelector('nav')?.classList.contains('app-entrance-up')).toBe(true);
  });

  it('falls back synchronously when a host cannot schedule animation frames', () => {
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => {
        throw new Error('unavailable');
      }),
    );

    failOpenSetupBootGuard();

    expect(document.documentElement.classList.contains('setup-boot-block')).toBe(false);
    expect(document.documentElement.classList.contains('setup-boot-failed')).toBe(true);
  });
});

describe('first setup paint with a deferred native View Transition', () => {
  const markup = readFileSync('index.html', 'utf8');
  let transitionDescriptor: PropertyDescriptor | undefined;
  let pendingUpdates: Array<() => void>;
  let startViewTransition: ReturnType<typeof vi.fn>;
  let setup: typeof import('../setup.ts');
  let shared: typeof import('../setup-shared.ts');
  let dom: typeof import('../dom.ts');
  let events: typeof import('../../core/events.ts');
  const listeners: Array<{
    type: string;
    callback: EventListenerOrEventListenerObject;
    options?: boolean | AddEventListenerOptions;
  }> = [];

  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/');
    sessionStorage.clear();
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    document.body.innerHTML = parsed.body.innerHTML;
    document.documentElement.className = 'setup-boot-block';
    // This DOM fixture omits app.css. Model its initially transparent failure
    // surface explicitly now that jsdom resolves the default opacity to 1.
    document.getElementById('bootstrap-failure')!.style.opacity = '0';
    vi.stubGlobal(
      'matchMedia',
      vi.fn((media: string) => ({
        media,
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 1),
    );

    // Dispose the real overlay guard's document listeners between fresh modules.
    const addEventListener = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation((type, callback, options) => {
      listeners.push({ type, callback, options });
      addEventListener(type, callback, options);
    });
    pendingUpdates = [];
    transitionDescriptor = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
    startViewTransition = vi.fn((update: () => void) => {
      const done = new Promise<void>((resolve, reject) => {
        pendingUpdates.push(() => {
          try {
            update();
            resolve();
          } catch (error) {
            reject(error);
          }
        });
      });
      return { ready: done, finished: done, updateCallbackDone: done };
    });
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: startViewTransition,
    });
    events = await import('../../core/events.ts');
    (await import('../../core/state.ts')).resetState();
    dom = await import('../dom.ts');
    shared = await import('../setup-shared.ts');
    setup = await import('../setup.ts');
    dom.initOverlayObservers();
  });

  afterEach(() => {
    shared?.getSetupOverlayAbort()?.abort();
    events?.bus.clear();
    dom?.__resetModalStackForTests();
    for (const { type, callback, options } of listeners.splice(0)) {
      document.removeEventListener(type, callback, options);
    }
    if (transitionDescriptor) {
      Object.defineProperty(document, 'startViewTransition', transitionDescriptor);
    } else {
      Reflect.deleteProperty(document, 'startViewTransition');
    }
    language.dictionary = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.documentElement.className = '';
    document.body.innerHTML = '';
  });

  it('prepares welcome and reveals the first overlay before any native update callback', async () => {
    setup.initSetup();

    expect(document.getElementById('setup-welcome-area')?.style.display).toBe('flex');
    for (const id of [
      'setup-code-area',
      'setup-join-area',
      'setup-auto-join-area',
      'setup-role-area',
    ]) {
      expect(document.getElementById(id)?.style.display).toBe('none');
    }
    expect(document.getElementById('btn-setup-host')?.textContent).toBe(en['setup.host_button']);
    expect(document.getElementById('btn-setup-guest')?.textContent).toBe(en['setup.guest_button']);
    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(true);
    expect(document.documentElement.classList.contains('setup-boot-block')).toBe(false);
    expect(document.body.classList.contains('overlay-open')).toBe(true);
    expect(document.body.classList.contains('fouc-loaded')).toBe(true);

    // Let the real MutationObserver project modal ownership, without releasing
    // a frame, timer, or native transition callback.
    await Promise.resolve();
    expect(document.getElementById('setup-overlay')?.getAttribute('aria-hidden')).toBe('false');
    expect(document.getElementById('setup-overlay')?.hasAttribute('inert')).toBe(false);
    expect(document.getElementById('main-header')?.hasAttribute('inert')).toBe(true);
    expect(startViewTransition).not.toHaveBeenCalled();
  });

  it('reveals the actual invite guest screen together, right after the rest of the start-up', async () => {
    window.history.replaceState({}, '', '/123456');
    setup.initSetup();
    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(false);
    await Promise.resolve();
    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(false);
    vi.advanceTimersByTime(0);

    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(true);
    expect(document.documentElement.classList.contains('setup-boot-block')).toBe(false);
    expect(document.getElementById('setup-auto-join-area')?.style.display).toBe('flex');
    expect(document.getElementById('setup-welcome-area')?.style.display).toBe('none');
    expect(document.getElementById('setup-join-area')?.style.display).toBe('none');
    expect(document.getElementById('setup-auto-join-subtitle')?.textContent).toContain('123456');
    expect(document.getElementById('btn-setup-confirm')?.textContent).toBe(en['common.start']);
    await Promise.resolve();
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(document.getElementById('setup-overlay')?.getAttribute('aria-hidden')).toBe('false');
    expect(document.getElementById('main-header')?.hasAttribute('inert')).toBe(true);
  });

  it('rewrites the invite line in a language that arrives late, until the screen goes', () => {
    window.history.replaceState({}, '', '/123456');
    setup.initSetup();
    vi.advanceTimersByTime(200);
    const line = document.getElementById('setup-auto-join-subtitle')!;
    const inLanguage = (dictionary: Record<string, string>) =>
      dictionary['setup.join_session_subtitle']!.replace('{{code}}', '123456');
    expect(line.textContent).toBe(inLanguage(en));

    language.dictionary = ja;
    events.bus.emit('i18n:changed', 'ja');
    expect(line.textContent).toBe(inLanguage(ja));

    shared.hideSetupOverlay();
    language.dictionary = undefined;
    events.bus.emit('i18n:changed', 'en');
    expect(line.textContent).toBe(inLanguage(ja));
  });

  it('gives an invite link the language button and the running intro slides', async () => {
    const { openLanguageDialog } = await import('../settings.ts');
    vi.mocked(openLanguageDialog).mockClear();
    window.history.replaceState({}, '', '/123456');
    setup.initSetup();
    vi.advanceTimersByTime(0);

    const area = document.getElementById('setup-auto-join-area')!;
    const slider = area.querySelector<HTMLElement>('#ob-slider-area')!;
    expect(slider.hidden).toBe(false);
    expect(slider.querySelectorAll('.ob-slide')).toHaveLength(4);
    expect(area.querySelector('h2')?.textContent?.trim()).toBe(en['setup.welcome_title']);

    area.querySelector<HTMLElement>('[data-setup-language-trigger]')!.click();
    expect(openLanguageDialog).toHaveBeenCalledOnce();

    const current = () =>
      [...slider.querySelectorAll('.ob-dot')].findIndex((dot) => dot.hasAttribute('aria-current'));
    expect(current()).toBe(0);
    vi.advanceTimersByTime(3_000);
    expect(current()).toBe(1);
    slider.querySelector<HTMLElement>('#ob-next')!.click();
    expect(current()).toBe(2);
  });

  it.each([
    ['/123456', 1],
    ['/000001', 0],
  ])('prepares the Standard room connection on the Start screen of %s', async (path, times) => {
    const { scheduleStandardRoomPrerequisiteWarmup } =
      await import('../../network/standard-room-prerequisites.ts');
    vi.mocked(scheduleStandardRoomPrerequisiteWarmup).mockClear();
    window.history.replaceState({}, '', path);
    setup.initSetup();
    vi.advanceTimersByTime(0);
    expect(scheduleStandardRoomPrerequisiteWarmup).toHaveBeenCalledTimes(times);
  });

  it('retains native transitions when an existing onboarding flow returns to welcome', async () => {
    setup.initSetup();
    await Promise.resolve();
    for (const update of pendingUpdates.splice(0)) update();
    await Promise.resolve();
    shared.setupShowWelcome(false);
    shared.setupShowCodeArea(true);
    startViewTransition.mockClear();
    const { setHostGoBack } = await import('../setup-host.ts');
    const goBack = vi.mocked(setHostGoBack).mock.calls[0]?.[0];
    expect(goBack).toBeTypeOf('function');
    goBack?.();

    expect(document.getElementById('setup-code-area')?.style.display).toBe('flex');
    expect(document.getElementById('setup-welcome-area')?.style.display).toBe('none');
    await Promise.resolve();
    expect(startViewTransition).toHaveBeenCalledOnce();
    for (const update of pendingUpdates.splice(0)) update();
    await Promise.resolve();
    expect(document.getElementById('setup-code-area')?.style.display).toBe('none');
    expect(document.getElementById('setup-welcome-area')?.style.display).toBe('flex');
    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(true);
  });

  function pasteCode(text: string): Event {
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => text } });
    document.getElementById('setup-join-code')!.dispatchEvent(paste);
    return paste;
  }

  it.each([
    ['123456', '123456'],
    ['123 456', '123456'],
    [' 123456', '123456'],
    ['123-456\n', '123456'],
    ['\u2068123456\u2069', '123456'],
    ['Room code: 123 456.', '123456'],
    ['musixquare.com/123456', '123456'],
    ['Join us at 7:30! https://musixquare.com/123456/ bye', '123456'],
    ['https://www.musixquare.com/123456?from=chat', '123456'],
    [`${window.location.origin}/123456`, '123456'],
    ['\u06f1\u06f2\u06f3\u06f4\u06f5\u06f6', '123456'],
    ['\uff11\uff12\uff13\uff14\uff15\uff16', '123456'],
  ])('takes the room code out of the pasted text %j', (text, code) => {
    setup.initSetup();
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    input.value = '99';
    shared.setupSetGuestJoinError('old error');
    const typed = vi.fn();
    input.addEventListener('input', typed);

    pasteCode(text);

    expect(input.value).toBe(code);
    expect(typed).toHaveBeenCalledOnce();
    expect(document.getElementById('setup-guest-error')?.hidden).toBe(true);
  });

  it.each(['010-1234-5678', '1234567', 'https://example.com/123456', 'hello', '10:30 1225'])(
    'says why the pasted text %j is no room code and keeps what was typed',
    (text) => {
      setup.initSetup();
      const input = document.getElementById('setup-join-code') as HTMLInputElement;
      input.value = '99';

      expect(pasteCode(text).defaultPrevented).toBe(true);

      expect(input.value).toBe('99');
      expect(document.getElementById('setup-guest-error')?.textContent).toBe(
        en['setup.six_digit_enter'],
      );
      expect(input.getAttribute('aria-invalid')).toBe('true');
    },
  );

  it('adds a pasted half of the code to the half already there', () => {
    setup.initSetup();
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    input.value = '123';
    input.setSelectionRange(3, 3);
    pasteCode(' 456 ');
    expect(input.value).toBe('123456');
  });

  it('drops a stray letter and keeps the caret between the digits it was typed between', () => {
    setup.initSetup();
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    // The step is hidden here, and a hidden field takes no focus.
    document.documentElement.append(input);
    onTestFinished(() => input.remove());
    input.focus();
    const typing = (data: string) => {
      const init = { inputType: 'insertText', data, bubbles: true, cancelable: true };
      const event = new InputEvent('beforeinput', init);
      input.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(typing('a')).toBe(true);
    expect(typing('9')).toBe(false);
    expect(typing('\u06f9')).toBe(false);

    // A composed letter cannot be refused up front.
    input.value = '12\u3141345';
    input.setSelectionRange(3, 3);
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    expect(input.value).toBe('12345');
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 2]);
  });

  it("closes the phone's keyboard once the last digit fills the code", () => {
    setup.initSetup();
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    // The step is hidden here, and a hidden field takes no focus.
    document.documentElement.append(input);
    onTestFinished(() => input.remove());
    const type = (value: string, caret = value.length) => {
      input.focus();
      input.value = value;
      input.setSelectionRange(caret, caret);
      input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', bubbles: true }));
      return document.activeElement === input;
    };

    // A computer has no keyboard on the screen: Enter still starts from the field.
    type('12345');
    expect(type('123456')).toBe(true);

    document.documentElement.classList.add('keyboard-open');
    expect(type('12345')).toBe(true);
    expect(type('123456')).toBe(false);
    // Opened again to correct the code: a digit put back inside it, and one
    // written over another, keep the keyboard.
    expect(type('12456', 2)).toBe(true);
    expect(type('129456', 3)).toBe(true);
    expect(type('129457')).toBe(true);
    // A pasted code is complete too.
    expect(type('')).toBe(true);
    pasteCode('123456');
    expect(document.activeElement).not.toBe(input);
    // Going back and joining again empties the field without an input event.
    input.value = '';
    input.focus();
    pasteCode('123456');
    expect(document.activeElement).not.toBe(input);
  });

  it('puts the cursor in the code field on a computer only', async () => {
    const { startGuestFlow } = await import('../setup-guest.ts');
    setup.initSetup();
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    const settle = async () => {
      await Promise.resolve();
      for (const update of pendingUpdates.splice(0)) update();
      await Promise.resolve();
    };
    // jsdom has no layout, so the visible step alone stands for it here.
    document.getElementById('setup-join-area')!.removeAttribute('hidden');
    const focus = vi.spyOn(input, 'focus');

    startGuestFlow();
    await settle();
    expect(document.getElementById('setup-join-area')?.style.display).toBe('flex');
    expect(focus).not.toHaveBeenCalled();

    document.documentElement.toggleAttribute('data-hover-pointer', true);
    onTestFinished(() => document.documentElement.removeAttribute('data-hover-pointer'));
    // A pen or a mouse on a phone or tablet hovers too, and the keyboard on
    // its screen would still open.
    onTestFinished(() => void Object.assign(platform, { ios: false, android: false }));
    for (const device of ['ios', 'android'] as const) {
      Object.assign(platform, { ios: false, android: false, [device]: true });
      shared.setupShowJoinArea(false);
      startGuestFlow();
      await settle();
      expect(document.getElementById('setup-join-area')?.style.display).toBe('flex');
      expect(focus, device).not.toHaveBeenCalled();
    }
    platform.android = false;

    focus.mockImplementation(() => {
      // The browser ignores a focus on a step that is still hidden.
      expect(document.getElementById('setup-join-area')?.style.display).toBe('flex');
    });
    shared.setupShowJoinArea(false);
    startGuestFlow();
    expect(focus).not.toHaveBeenCalled();
    await settle();
    expect(focus).toHaveBeenCalledOnce();

    // A step left before it showed takes nothing.
    focus.mockClear();
    startGuestFlow();
    shared.setupRenderActions([], 'row');
    await settle();
    expect(focus).not.toHaveBeenCalled();
  });

  it('reads the digits of any script once they are composed', () => {
    setup.initSetup();
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    input.value = '\u06f1\u06f2\u06f3\u06f4\u06f5\u06f6';
    input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', bubbles: true }));
    expect(input.value).toBe('123456');

    input.value = '\uff11\uff12';
    input.dispatchEvent(new InputEvent('input', { isComposing: true, bubbles: true }));
    expect(input.value).toBe('\uff11\uff12');
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    expect(input.value).toBe('12');
  });

  it('does not replace an existing terminal failure with the first setup overlay', async () => {
    document.documentElement.className = 'setup-boot-failed';
    document.body.classList.add('fouc-loaded');
    setup.initSetup();
    await Promise.resolve();
    for (const update of pendingUpdates.splice(0)) update();
    await Promise.resolve();

    expect(document.documentElement.classList.contains('setup-boot-failed')).toBe(true);
    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(false);
    expect(document.getElementById('bootstrap-failure')?.hasAttribute('inert')).toBe(false);
    expect(document.body.classList.contains('overlay-open')).toBe(false);
  });

  it('keeps Retry when the boot failed open before a late bootstrap reached setup', async () => {
    // fouc-cleanup.js fails the boot open once no file has arrived for 15 s
    // while the bootstrap still waits: for a stuck module, or in WebKit for a
    // late app stylesheet (src/core/app-stylesheet.ts). Setup then meets a root
    // that is already terminal. It must not put the guard back: the guard's
    // rules outrank the failure surface's and blanked the page until the
    // sheet's own reveal.
    vm.runInNewContext(compileClassicRuntimeForBrowserTest('fouc-cleanup.js'), {
      document,
      window: { addEventListener: vi.fn() },
      getComputedStyle: (element: Element) => window.getComputedStyle(element),
      requestAnimationFrame: () => 1,
      setTimeout: globalThis.setTimeout,
    });
    vi.advanceTimersByTime(15_000);
    const root = document.documentElement;
    expect(root.classList.contains('setup-boot-failed')).toBe(true);
    expect(root.classList.contains('setup-boot-block')).toBe(false);

    const classesBefore: string[] = [];
    const watch = new MutationObserver((records) => {
      for (const record of records) classesBefore.push(record.oldValue ?? '');
    });
    watch.observe(root, { attributeFilter: ['class'], attributeOldValue: true });
    setup.initSetup();
    await Promise.resolve();
    for (const update of pendingUpdates.splice(0)) update();
    await Promise.resolve();
    for (const record of watch.takeRecords()) classesBefore.push(record.oldValue ?? '');
    watch.disconnect();

    // Not put back even for the rest of the task.
    expect(classesBefore.filter((classes) => /\bsetup-boot-block\b/u.test(classes))).toEqual([]);
    expect(root.classList.contains('setup-boot-block')).toBe(false);
    expect(root.classList.contains('setup-boot-failed')).toBe(true);
    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(false);
    expect(document.getElementById('bootstrap-failure')?.hasAttribute('inert')).toBe(false);
    expect(document.body.classList.contains('overlay-open')).toBe(false);
  });

  it('keeps a terminal failure in charge when a later overlay update arrives', async () => {
    setup.initSetup();
    await Promise.resolve();
    for (const update of pendingUpdates.splice(0)) update();
    await Promise.resolve();
    shared.hideSetupOverlay();
    shared.showSetupOverlay();
    await Promise.resolve();
    expect(pendingUpdates).toHaveLength(1);
    document.documentElement.classList.add('setup-boot-failed');
    document.documentElement.classList.remove('setup-boot-block');
    for (const update of pendingUpdates.splice(0)) update();
    await Promise.resolve();

    expect(document.getElementById('setup-overlay')?.classList.contains('active')).toBe(false);
    expect(document.documentElement.classList.contains('setup-boot-failed')).toBe(true);
    expect(document.getElementById('bootstrap-failure')?.hasAttribute('inert')).toBe(false);
    expect(document.body.classList.contains('overlay-open')).toBe(false);
  });
});
