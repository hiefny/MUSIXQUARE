/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import {
  __resetModalStackForTests,
  offerBackToTopWindow,
  syncOverlayState,
  whenBackSurfaceSettled,
} from '../dom.ts';
import {
  closeManualSyncOverlayRuntime,
  openDemoSyncRuntime,
} from '../manual-sync-overlay-runtime.ts';

const platform = vi.hoisted(() => ({ ios: false, android: false }));
vi.mock('../../core/platform.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/platform.ts')>()),
  get IS_IOS() {
    return platform.ios;
  },
  get IS_ANDROID() {
    return platform.android;
  },
}));

function editor(): HTMLElement {
  return document.getElementById('manual-sync-value')!;
}

beforeEach(() => {
  vi.useFakeTimers();
  resetState();
  clearAllManagedTimers();
  platform.ios = false;
  platform.android = false;
  document.body.innerHTML = `
    <button id="btn-sync">Sync</button>
    <div id="manual-sync-overlay" aria-hidden="true">
      <div role="dialog">
        <div id="manual-sync-value" contenteditable="true" tabindex="0"></div>
        <button class="sync-nudge-btn">+10</button>
        <span id="manual-sync-status" role="status"></span>
        <button id="btn-sync-done">Done</button>
      </div>
    </div>
    <div id="dialog-overlay" aria-hidden="true"><button id="other-dialog">OK</button></div>
  `;
  __resetModalStackForTests();
  setState('demo.active', true);
  document.getElementById('btn-sync')!.focus();
});

afterEach(() => {
  closeManualSyncOverlayRuntime();
  clearAllManagedTimers();
  __resetModalStackForTests();
  document.body.innerHTML = '';
  window.getSelection()?.removeAllRanges();
  vi.useRealTimers();
});

describe('manual sync initial editor selection', () => {
  it('waits for the manual-sync closing fade and cancels it on reopen', async () => {
    const overlay = document.getElementById('manual-sync-overlay')!;
    overlay.style.transitionProperty = 'opacity, visibility';
    overlay.style.transitionDuration = '0.22s, 0s';
    overlay.style.transitionDelay = '0s, 0.22s';
    openDemoSyncRuntime();
    const first = offerBackToTopWindow();
    expect(first.handled).toBe(true);
    const observed = vi.fn();
    const pending = first.settled.then(observed);
    await Promise.resolve();
    expect(observed).not.toHaveBeenCalled();
    openDemoSyncRuntime();
    await pending;
    expect(overlay.classList.contains('show')).toBe(true);
    closeManualSyncOverlayRuntime();
    const settled = whenBackSurfaceSettled();
    const end = new Event('transitionend');
    Object.defineProperty(end, 'propertyName', { value: 'opacity' });
    overlay.dispatchEvent(end);
    await settled;
  });

  it.each(['the end of its fade', 'opening it again'])(
    'keeps the panel where the open keyboard put it until %s',
    (release) => {
      const root = document.documentElement;
      const overlay = document.getElementById('manual-sync-overlay')!;
      const style = document.createElement('style');
      style.textContent = '.keyboard-open #manual-sync-overlay { padding-bottom: 344px; }';
      document.body.appendChild(style);
      overlay.style.transitionProperty = 'opacity';
      overlay.style.transitionDuration = '0.22s';
      openDemoSyncRuntime();
      root.classList.add('keyboard-open');

      closeManualSyncOverlayRuntime();
      root.classList.remove('keyboard-open');

      expect(getComputedStyle(overlay).paddingBottom).toBe('344px');
      if (release === 'opening it again') openDemoSyncRuntime();
      else vi.advanceTimersByTime(320);
      expect(overlay.style.paddingTop).toBe('');
      expect(overlay.style.paddingBottom).toBe('');
    },
  );

  it.each([
    [0, '0'],
    [0.237, '+237'],
    [-0.123, '-123'],
  ] as const)(
    'selects the complete %s second offset when the desktop overlay opens',
    (offset, text) => {
      setState('sync.localOffset', offset);
      openDemoSyncRuntime();

      // syncOverlayState already focuses the first focusable child. Selection
      // must not depend on a second focus event or a deferred timer.
      expect(document.activeElement).toBe(editor());
      expect(window.getSelection()?.toString()).toBe(text);
      vi.advanceTimersByTime(0);
      expect(document.activeElement).toBe(editor());
      expect(window.getSelection()?.toString()).toBe(text);
    },
  );

  it('preserves a pointer-positioned caret after refocusing the editor', () => {
    setState('sync.localOffset', 0.237);
    openDemoSyncRuntime();
    document.getElementById('btn-sync-done')!.focus();
    editor().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    editor().focus();
    const range = document.createRange();
    range.setStart(editor().firstChild!, 2);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    vi.advanceTimersByTime(0);

    expect(selection.isCollapsed).toBe(true);
    expect(selection.anchorOffset).toBe(2);
  });

  it('reselects the current value when the overlay opens again', () => {
    openDemoSyncRuntime();
    closeManualSyncOverlayRuntime();
    setState('sync.localOffset', -0.456);

    openDemoSyncRuntime();

    expect(document.activeElement).toBe(editor());
    expect(window.getSelection()?.toString()).toBe('-456');
  });

  it.each(['keydown', 'beforeinput'] as const)(
    'keeps a completed %s edit inside the modal so Escape can dismiss it',
    (eventType) => {
      openDemoSyncRuntime();
      editor().textContent = '123';
      const commits = vi.fn();
      const unsubscribe = bus.on('sync:set-manual-offset', commits);
      try {
        editor().dispatchEvent(
          eventType === 'keydown'
            ? new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
            : new InputEvent('beforeinput', {
                inputType: 'insertParagraph',
                bubbles: true,
                cancelable: true,
              }),
        );
        expect(commits).toHaveBeenCalledExactlyOnceWith(123);
        expect(document.activeElement).toBe(document.getElementById('btn-sync-done'));
        expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(
          true,
        );
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
        expect(document.getElementById('manual-sync-overlay')?.getAttribute('aria-hidden')).toBe(
          'true',
        );
        expect(document.activeElement).toBe(document.getElementById('btn-sync'));
        expect(commits).toHaveBeenCalledTimes(1);
      } finally {
        unsubscribe();
      }
    },
  );

  it('refuses text styles in the offset field', () => {
    openDemoSyncRuntime();
    const bold = new InputEvent('beforeinput', { inputType: 'formatBold', cancelable: true });
    expect(editor().dispatchEvent(bold)).toBe(false);
  });

  it('takes no native undo or redo, so a redrawn value is never merged with a removed one', () => {
    setState('sync.localOffset', 0.12);
    openDemoSyncRuntime();
    const commits = vi.fn();
    const unsubscribe = bus.on('sync:set-manual-offset', commits);
    try {
      for (const inputType of ['historyUndo', 'historyRedo']) {
        const history = new InputEvent('beforeinput', {
          inputType,
          bubbles: true,
          cancelable: true,
        });
        editor().dispatchEvent(history);
        expect(history.defaultPrevented, inputType).toBe(true);
      }
      // Ordinary edits still reach the browser.
      const typing = new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: '5',
        bubbles: true,
        cancelable: true,
      });
      editor().dispatchEvent(typing);
      expect(typing.defaultPrevented).toBe(false);
      expect(editor().textContent).toBe('+120');
      expect(commits).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it('filters and applies typing after the clear button removed an open composition', () => {
    openDemoSyncRuntime();
    const commits = vi.fn();
    const unsubscribe = bus.on('sync:set-manual-offset', commits);
    try {
      editor().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      editor().textContent = '';
      // Chromium sends no compositionend for text removed with focus kept.
      editor().dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }),
      );
      editor().textContent = '120x!';
      editor().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
      expect(editor().textContent).toBe('120');
      editor().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(commits).toHaveBeenCalledExactlyOnceWith(120);
    } finally {
      unsubscribe();
    }
  });

  /** Types one character at a time over the selection or at the caret, as a browser does. */
  function typeAtCaret(text: string, offset: number): void {
    window.getSelection()!.collapse(editor().firstChild, offset);
    for (const data of text) {
      const init = { inputType: 'insertText', data, bubbles: true };
      editor().dispatchEvent(new InputEvent('beforeinput', { ...init, cancelable: true }));
      const range = window.getSelection()!.getRangeAt(0);
      const before = range.startContainer === editor() && range.startOffset > 0;
      const at = before ? editor().textContent!.length : range.startOffset;
      const current = editor().textContent!;
      const toEnd = range.endContainer === editor() && range.endOffset > 0;
      const end = range.collapsed ? at : toEnd ? current.length : range.endOffset;
      editor().textContent = current.slice(0, at) + data + current.slice(end);
      window.getSelection()!.collapse(editor().firstChild, at + data.length);
      editor().dispatchEvent(new InputEvent('input', init));
    }
  }

  it.each([
    [0, 1, '-120', -120],
    [0, 0, '-120', -120],
    [0, 1, '35', 35],
    [0, 0, '35', 35],
    [0.237, 4, '-120', -120],
    [0.06, 0, '-120', -120],
    [0.06, 1, '-120', -120],
    [0.06, 2, '-120', -120],
    [-0.06, 0, '+120', 120],
    [0.06, 0, '120', 120],
    [0.06, 0, '-', -60],
    [0.06, 1, '35', 3560],
    [0, 1, '\u06f1\u06f2\u06f0', 120],
    [0, 1, '12.5', 13],
    [0, 1, '1,4', 1],
    [0, 1, '-0.6', -1],
    [0, 1, '1,250', 1250],
    [0, 1, '-1\u066b6', -2],
    [0, 1, '\u2212\u0967\u0968\u0966', -120],
  ] as const)(
    'applies what a tap beside the value %s at %s and typing %s wrote',
    (offset, caret, typed, applied) => {
      platform.android = true;
      setState('sync.localOffset', offset);
      openDemoSyncRuntime();
      editor().focus();
      const commits = vi.fn();
      const unsubscribe = bus.on('sync:set-manual-offset', commits);
      try {
        typeAtCaret(typed, caret);
        editor().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(commits).toHaveBeenCalledExactlyOnceWith(applied);
      } finally {
        unsubscribe();
      }
    },
  );

  it('drops a stray letter and keeps the caret between the digits it was typed between', () => {
    setState('sync.localOffset', 0.12);
    openDemoSyncRuntime();
    window.getSelection()!.collapse(editor().firstChild, 2);
    const letter = { inputType: 'insertText', data: 'a', bubbles: true, cancelable: true };
    const typing = new InputEvent('beforeinput', letter);
    editor().dispatchEvent(typing);
    expect(typing.defaultPrevented).toBe(true);

    // A composed letter cannot be refused up front.
    editor().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    editor().textContent = '+1\u314120';
    window.getSelection()!.collapse(editor().firstChild, 3);
    editor().dispatchEvent(
      new CompositionEvent('compositionend', { data: '\u3141', bubbles: true }),
    );
    expect(editor().textContent).toBe('+120');
    expect(window.getSelection()!.focusOffset).toBe(2);
    expect(window.getSelection()!.isCollapsed).toBe(true);
  });

  it.each([
    ['-99999.9999', '-99999.99'],
    ['-99999,9999', '-99999,99'],
    ['12.3456', '12.34'],
    // Three digits after a comma can be the thousands of 1,250.
    ['1,2503', '1,250'],
  ])('keeps the typed number %s clear of the clear button as %s', (typed, kept) => {
    openDemoSyncRuntime();
    editor().textContent = typed;
    editor().dispatchEvent(new InputEvent('input', { inputType: 'insertText', bubbles: true }));
    expect(editor().textContent).toBe(kept);
  });

  it.each([
    ['120 ms', '120'],
    ['-80ms', '-80'],
    ['\u2013120', '-120'],
    ['12.5 ms', '12.5'],
    ['1,234.5', '1234.5'],
    ['12a5', null],
    ['10-20', null],
    ['musixquare', null],
  ])('reads the pasted text %j as %s', (text, inserted) => {
    setState('sync.localOffset', 0.06);
    openDemoSyncRuntime();
    const insert = vi.fn();
    Object.defineProperty(document, 'execCommand', { configurable: true, value: insert });
    onTestFinished(() => {
      Reflect.deleteProperty(document, 'execCommand');
    });
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => text } });
    editor().dispatchEvent(paste);

    if (inserted) expect(insert).toHaveBeenCalledExactlyOnceWith('insertText', false, inserted);
    else expect(insert).not.toHaveBeenCalled();
    expect(editor().getAttribute('aria-invalid')).toBe(String(inserted === null));
    expect(editor().textContent).toBe('+60');
  });

  it('takes a number composed in one piece to the left of the shown value', () => {
    setState('sync.localOffset', 0.06);
    openDemoSyncRuntime();
    editor().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    editor().textContent = '-120+60';
    window.getSelection()!.collapse(editor().firstChild, 4);
    editor().dispatchEvent(new CompositionEvent('compositionend', { data: '-120', bubbles: true }));
    expect(editor().textContent).toBe('-120');
  });

  it('keeps a pasted number that ends in 0 over the selected 0', () => {
    openDemoSyncRuntime();
    editor().dispatchEvent(
      new InputEvent('beforeinput', { inputType: 'insertText', data: '100', cancelable: true }),
    );
    editor().textContent = '100';
    editor().dispatchEvent(new InputEvent('input', { inputType: 'insertText', bubbles: true }));
    expect(editor().textContent).toBe('100');
  });

  it('rejects a draft for a different offset target even before the UI refreshes', () => {
    setState('playback.mode', 'file');
    setState('sync.youtubeLocalOffset', 0.75);
    openDemoSyncRuntime();
    const commits = vi.fn();
    const unsubscribe = bus.on('sync:set-manual-offset', commits);
    try {
      editor().textContent = '250';
      // This isolated runtime has no main player-controls state listener.
      setState('playback.mode', 'youtube');
      editor().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

      expect(commits).not.toHaveBeenCalled();
      expect(editor().textContent).toBe('+750');
    } finally {
      unsubscribe();
    }
  });

  it('does not steal focus back from a newly opened dialog', () => {
    openDemoSyncRuntime();
    const dialog = document.getElementById('dialog-overlay')!;
    dialog.classList.add('active');
    dialog.setAttribute('aria-hidden', 'false');
    syncOverlayState('dialog-overlay');
    const other = document.getElementById('other-dialog')!;
    other.focus();

    vi.advanceTimersByTime(0);

    expect(document.activeElement).toBe(other);
  });

  it.each(['ios', 'android'] as const)('preserves the Done focus target on %s', (kind) => {
    platform[kind] = true;
    openDemoSyncRuntime();

    vi.advanceTimersByTime(0);

    expect(document.activeElement).toBe(document.getElementById('btn-sync-done'));
  });
});

// Owner decision (2026-10-28): Escape behaves exactly like Back. Back and
// Done close the panel by moving focus off the editor, which applies the
// edited value on blur; Escape used to discard the draft instead.
describe('manual sync editor on Escape', () => {
  function closeWith(exit: 'Back' | 'Escape'): KeyboardEvent | null {
    if (exit === 'Back') {
      expect(offerBackToTopWindow().handled).toBe(true);
      return null;
    }
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    editor().dispatchEvent(escape);
    return escape;
  }

  it.each(['Back', 'Escape'] as const)('applies the edited value and closes on %s', (exit) => {
    openDemoSyncRuntime();
    expect(document.activeElement).toBe(editor());
    const commits = vi.fn();
    const unsubscribe = bus.on('sync:set-manual-offset', commits);
    try {
      editor().textContent = '123';

      const escape = closeWith(exit);

      if (escape) expect(escape.defaultPrevented).toBe(true);
      expect(commits).toHaveBeenCalledExactlyOnceWith(123);
      expect(editor().textContent).toBe('+123');
      expect(document.getElementById('manual-sync-overlay')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
      expect(document.activeElement).toBe(document.getElementById('btn-sync'));
    } finally {
      unsubscribe();
    }
  });

  it.each(['Back', 'Escape'] as const)(
    'restores the current value for a draft that is not a number on %s',
    (exit) => {
      setState('sync.localOffset', -0.456);
      openDemoSyncRuntime();
      const commits = vi.fn();
      const unsubscribe = bus.on('sync:set-manual-offset', commits);
      try {
        editor().textContent = '-';

        closeWith(exit);

        expect(commits).not.toHaveBeenCalled();
        expect(editor().textContent).toBe('-456');
        expect(document.getElementById('manual-sync-overlay')?.getAttribute('aria-hidden')).toBe(
          'true',
        );
      } finally {
        unsubscribe();
      }
    },
  );
});

describe('manual sync step buttons for a screen reader', () => {
  const status = () => document.getElementById('manual-sync-status')!.textContent;
  const press = (offset: number) => {
    setState('sync.localOffset', offset);
    document.querySelector<HTMLElement>('.sync-nudge-btn')!.click();
  };

  it('reads the new value once, after quick presses', () => {
    openDemoSyncRuntime();
    expect(status()).toBe('');
    press(0.01);
    vi.advanceTimersByTime(200);
    press(0.02);
    vi.advanceTimersByTime(200);
    expect(status()).toBe('');
    vi.advanceTimersByTime(400);
    expect(status()).toBe('+20 ms');
  });

  it('says nothing once the panel is closed', () => {
    openDemoSyncRuntime();
    press(0.01);
    closeManualSyncOverlayRuntime();
    vi.advanceTimersByTime(1_000);
    expect(status()).toBe('');
  });
});
