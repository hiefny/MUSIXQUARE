/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const STYLE_SOURCE = readFileSync(resolve('css/style.css'), 'utf8');
const INDEX_SOURCE = readFileSync(resolve('index.html'), 'utf8');

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../toast.ts', () => ({
  showToast: vi.fn(),
}));

vi.mock('../../i18n/index.ts', () => ({
  t: vi.fn((key: string) => key),
}));

function createDialogDOM(): void {
  const overlay = document.createElement('div');
  overlay.id = 'dialog-overlay';
  overlay.setAttribute('aria-hidden', 'true');

  const title = document.createElement('h2');
  title.id = 'dialog-title';
  title.dataset.i18n = 'common.info';

  const msg = document.createElement('p');
  msg.id = 'dialog-message';

  const okBtn = document.createElement('button');
  okBtn.id = 'btn-dialog-ok';
  okBtn.dataset.i18n = 'common.ok';
  // jsdom has no layout; expose the button as focusable to the focus trap.
  Object.defineProperty(okBtn, 'offsetParent', { value: overlay, configurable: true });

  const secondaryBtn = document.createElement('button');
  secondaryBtn.id = 'btn-dialog-secondary';
  secondaryBtn.dataset.i18n = 'common.cancel';
  Object.defineProperty(secondaryBtn, 'offsetParent', { value: overlay, configurable: true });

  overlay.appendChild(title);
  overlay.appendChild(msg);
  const actions = document.createElement('div');
  actions.className = 'dialog-actions adaptive-action-group';
  actions.appendChild(secondaryBtn);
  actions.appendChild(okBtn);
  overlay.appendChild(actions);

  const linkBtn = document.createElement('button');
  linkBtn.type = 'button';
  linkBtn.id = 'btn-dialog-link';
  linkBtn.className = 'dialog-link-action';
  linkBtn.hidden = true;
  Object.defineProperty(linkBtn, 'offsetParent', { value: overlay, configurable: true });
  overlay.appendChild(linkBtn);
  document.body.appendChild(overlay);
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
  createDialogDOM();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Dialog System', () => {
  it('exposes the active dialog to assistive technology when opened above setup', async () => {
    const { initOverlayObservers, syncOverlayState, __resetModalStackForTests } =
      await import('../dom.ts');
    const { showDialog, closeDialog } = await import('../dialog.ts');
    const setup = document.createElement('div');
    setup.id = 'setup-overlay';
    setup.classList.add('active');
    document.body.appendChild(setup);
    __resetModalStackForTests();
    initOverlayObservers();
    const overlay = document.getElementById('dialog-overlay')!;
    expect(overlay.getAttribute('aria-hidden')).toBe('true');
    const result = showDialog({ title: 'PIN', message: 'Enter PIN' });
    try {
      expect(overlay.classList.contains('show')).toBe(true);
      expect(overlay.hasAttribute('inert')).toBe(false);
      expect(overlay.getAttribute('aria-hidden')).toBe('false');
    } finally {
      closeDialog('close');
      await result;
      setup.classList.remove('active');
      syncOverlayState();
      __resetModalStackForTests();
    }
  });

  it('keeps a dismissed dialog hidden when its covering modal closes later', async () => {
    const { initOverlayObservers, syncOverlayState, __resetModalStackForTests } =
      await import('../dom.ts');
    const { showDialog, closeDialog } = await import('../dialog.ts');
    const language = document.createElement('div');
    language.id = 'language-dialog-overlay';
    language.setAttribute('aria-hidden', 'true');
    document.body.appendChild(language);
    __resetModalStackForTests();
    initOverlayObservers();
    const overlay = document.getElementById('dialog-overlay')!;
    const result = showDialog({ title: 'Audio recovery', message: 'Restore playback' });
    language.classList.add('show');
    language.setAttribute('aria-hidden', 'false');
    syncOverlayState('language-dialog-overlay');
    closeDialog('superseded');
    await result;
    language.classList.remove('show');
    language.setAttribute('aria-hidden', 'true');
    syncOverlayState();
    try {
      expect(overlay.classList.contains('show')).toBe(false);
      expect(overlay.hasAttribute('inert')).toBe(false);
      expect(overlay.getAttribute('aria-hidden')).toBe('true');
    } finally {
      __resetModalStackForTests();
    }
  });

  it('keeps common actions accessible and lets intrinsic text width choose row wrapping', () => {
    const dialogMarkup = INDEX_SOURCE.slice(
      INDEX_SOURCE.indexOf('id="dialog-overlay"'),
      INDEX_SOURCE.indexOf('id="signaling-recovery-overlay"'),
    );
    expect(dialogMarkup).toContain('role="dialog"');
    expect(dialogMarkup).toContain('aria-modal="true"');
    expect(dialogMarkup).toContain('aria-labelledby="dialog-title"');
    expect(dialogMarkup).toContain('aria-describedby="dialog-message"');
    expect(dialogMarkup.indexOf('id="btn-dialog-secondary"')).toBeLessThan(
      dialogMarkup.indexOf('id="btn-dialog-ok"'),
    );
    expect(dialogMarkup).toContain('class="dialog-actions adaptive-action-group"');
    const parsedMarkup = new DOMParser().parseFromString(INDEX_SOURCE, 'text/html');
    expect(
      parsedMarkup
        .getElementById('signaling-recovery-actions')
        ?.classList.contains('adaptive-action-group'),
    ).toBe(true);
    expect(
      parsedMarkup
        .getElementById('btn-administrator-permissions-save')
        ?.parentElement?.classList.contains('adaptive-action-group'),
    ).toBe(true);
    expect(STYLE_SOURCE).toMatch(/\.dialog-message\s*\{[^}]*word-break:\s*keep-all;/s);
    expect(STYLE_SOURCE).toMatch(
      /\.adaptive-action-group\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;[^}]*align-items:\s*stretch;/s,
    );
    expect(STYLE_SOURCE).toMatch(
      /\.adaptive-action-group\s*>\s*:is\(button, a\):not\(\[hidden\]\)\s*\{[^}]*max-width:\s*100%;[^}]*flex:\s*1 1 max-content;[^}]*white-space:\s*normal;[^}]*hyphens:\s*auto;[^}]*overflow-wrap:\s*normal;[^}]*word-break:\s*keep-all;/s,
    );
    expect(STYLE_SOURCE).toMatch(
      /\.adaptive-action-group\s*>\s*:is\(button, a\):not\(\[hidden\]\):lang\(ja\)[^{]*\{[^}]*overflow-wrap:\s*normal;[^}]*word-break:\s*normal;[^}]*line-break:\s*strict;/s,
    );
    expect(STYLE_SOURCE).not.toMatch(
      /@media \(max-width:\s*420px\)[\s\S]*?\.dialog-actions\s*\{[^}]*flex-direction:/,
    );
    expect(STYLE_SOURCE).not.toMatch(/\.adaptive-action-group\s*\{[^}]*column-reverse;/s);
  });

  it('lets Japanese and Chinese dialog copy break between characters', () => {
    // keep-all forbids breaks between Han characters, so an unpunctuated
    // Chinese clause would stay on one line wider than the dialog.
    const anchor = STYLE_SOURCE.indexOf('html:lang(ja) .dialog-message');
    expect(anchor).toBeGreaterThan(-1);
    const rule = STYLE_SOURCE.slice(
      STYLE_SOURCE.lastIndexOf('}', anchor) + 1,
      STYLE_SOURCE.indexOf('}', anchor),
    );
    for (const lang of ['ja', 'zh-Hans', 'zh-Hant']) {
      expect(rule).toContain(`html:lang(${lang}) .dialog-message`);
    }
    expect(rule).toMatch(/word-break:\s*normal;/);
    expect(rule).toMatch(/overflow-wrap:\s*anywhere;/);
    expect(rule).toMatch(/line-break:\s*strict;/);
  });

  it('gives the dialog copy a clear beat on both sides', () => {
    // On a screen too low for the window both give up height with it
    // (action-rhythm-contract.test.ts reads the shared lengths).
    expect(STYLE_SOURCE).toMatch(
      /\.dialog-header\s*\{[^}]*padding:\s*var\(--dialog-inset, 30px\)\s+32px\s+8px;/s,
    );
    expect(STYLE_SOURCE).toMatch(
      /\.dialog-message\s*\{[^}]*padding:\s*8px\s+32px\s+var\(--dialog-action-gap, 24px\);/s,
    );
  });

  describe('showDialog()', () => {
    it('runs the primary activation hook synchronously before resolving', async () => {
      const { showDialog } = await import('../dialog.ts');
      const order: string[] = [];
      const promise = showDialog({
        title: 'Activation',
        onPrimaryActivation: () => order.push('activation'),
      }).then((result) => {
        order.push(`resolved:${result.action}`);
      });

      document.getElementById('btn-dialog-ok')!.click();
      expect(order).toEqual(['activation']);
      await promise;
      expect(order).toEqual(['activation', 'resolved:ok']);
    });

    it.each(['click', 'Enter'])(
      'resolves the secondary action on %s without the primary activation hook',
      async (gesture) => {
        const { showDialog } = await import('../dialog.ts');
        const primary = vi.fn();
        const promise = showDialog({
          title: 'Choose account',
          secondaryText: 'Sign in with another account',
          onPrimaryActivation: primary,
        });
        const secondary = document.getElementById('btn-dialog-secondary')!;
        if (gesture === 'click') secondary.click();
        else {
          secondary.focus();
          secondary.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
          );
        }
        await expect(promise).resolves.toEqual({ action: 'secondary' });
        expect(primary).not.toHaveBeenCalled();
      },
    );

    it('takes pasted and dropped text as one plain line and leaves names unchanged', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const insert = vi.fn();
      document.execCommand = insert;
      try {
        const promise = showDialog({ title: 'Name', inputField: { maxLength: 8 } });
        const field = document.querySelector<HTMLElement>('.dialog-input')!;
        expect(field.getAttribute('spellcheck')).toBe('false');
        expect(field.getAttribute('autocorrect')).toBe('off');
        for (const [type, property] of [
          ['paste', 'clipboardData'],
          ['drop', 'dataTransfer'],
        ] as const) {
          insert.mockClear();
          const event = new Event(type, { bubbles: true, cancelable: true });
          Object.defineProperty(event, property, {
            value: {
              getData: (format: string) =>
                format === 'text/plain' ? 'Mina\r\nLee\n' : '<b>Mina</b>',
              types: ['text/plain', 'text/html'],
            },
          });
          field.dispatchEvent(event);
          expect(event.defaultPrevented, type).toBe(true);
          expect(insert.mock.calls, type).toEqual([['insertText', false, 'Mina Lee']]);
        }
        closeDialog();
        await promise;
      } finally {
        closeDialog();
        delete (document as { execCommand?: unknown }).execCommand;
      }
    });

    it('keeps runtime labels through added-node translation and the next ordinary dialog', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      // The real i18n observer translates added elements by their static keys.
      // Match that boundary while this suite keeps its lightweight t() mock.
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (!(node instanceof HTMLElement)) continue;
            for (const element of [node, ...node.querySelectorAll<HTMLElement>('[data-i18n]')]) {
              const key = element.dataset.i18n;
              if (key) element.textContent = key;
            }
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      try {
        const first = showDialog({
          title: 'Register room',
          buttonText: 'Register with this account',
          secondaryText: 'Sign in with another account',
        });
        const ordinary = showDialog({
          title: 'Next ordinary dialog',
          secondaryText: 'Keep editing',
        });
        await Promise.resolve();
        expect(document.getElementById('btn-dialog-ok')?.textContent).toBe(
          'Register with this account',
        );
        expect(document.getElementById('btn-dialog-secondary')?.textContent).toBe(
          'Sign in with another account',
        );

        closeDialog('ok');
        await first;
        vi.advanceTimersByTime(10);
        await Promise.resolve();
        expect(document.getElementById('dialog-title')?.textContent).toBe('Next ordinary dialog');
        expect(document.getElementById('btn-dialog-ok')?.textContent).toBe('common.ok');
        expect(document.getElementById('btn-dialog-secondary')?.textContent).toBe('Keep editing');
        closeDialog('secondary');
        await expect(ordinary).resolves.toEqual({ action: 'secondary' });
      } finally {
        observer.disconnect();
        closeDialog();
      }
    });

    it('returns a Promise<DialogResult>', async () => {
      const { showDialog } = await import('../dialog.ts');
      const promise = showDialog({ title: 'Test', message: 'Hello' });
      expect(promise).toBeInstanceOf(Promise);

      const { closeDialog } = await import('../dialog.ts');
      closeDialog('ok');
      vi.advanceTimersByTime(10);

      const result = await promise;
      expect(result).toEqual({ action: 'ok' });
    });

    it('shows the overlay', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({ title: 'Test' });
      vi.advanceTimersByTime(10);

      const overlay = document.getElementById('dialog-overlay');
      expect(overlay?.classList.contains('show')).toBe(true);

      closeDialog();
      vi.advanceTimersByTime(10);
      await promise;
    });

    it('sets title and message text', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({ title: 'My Title', message: 'My Message' });
      vi.advanceTimersByTime(10);

      expect(document.getElementById('dialog-title')?.textContent).toBe('My Title');
      expect(document.getElementById('dialog-message')?.textContent).toBe('My Message');

      closeDialog();
      vi.advanceTimersByTime(10);
      await promise;
    });

    it('handles string input (wraps to message)', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog('Hello World');
      vi.advanceTimersByTime(10);

      expect(document.getElementById('dialog-message')?.textContent).toBe('Hello World');
      expect(document.getElementById('dialog-title')?.textContent).toBe('common.info');

      closeDialog();
      vi.advanceTimersByTime(10);
      await promise;
    });

    it('shows secondary button when secondaryText provided', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({ title: 'Test', secondaryText: 'Cancel' });
      vi.advanceTimersByTime(10);

      const btn = document.getElementById('btn-dialog-secondary') as HTMLButtonElement | null;
      expect(btn?.textContent).toBe('Cancel');
      // Use the `hidden` IDL property — index.html uses the HTML5 `hidden`
      // attribute on the static markup (CSP-friendly), so toggling visibility
      // via `style.display` would no-op (user-agent CSS keeps `display: none`).
      expect(btn?.hidden).toBe(false);

      closeDialog();
      vi.advanceTimersByTime(10);
      await promise;
    });

    it('hides secondary button when no secondaryText', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({ title: 'Test' });
      vi.advanceTimersByTime(10);

      const btn = document.getElementById('btn-dialog-secondary') as HTMLButtonElement | null;
      expect(btn?.hidden).toBe(true);

      closeDialog();
      vi.advanceTimersByTime(10);
      await promise;
    });

    it('returns the edited split PIN and keeps its hint adjacent to the input group', async () => {
      const { showDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'Activate room',
        inputField: {
          placeholder: '8-digit PIN',
          maxLength: 8,
          inputMode: 'numeric',
          splitEvery: 4,
          separator: '-',
          validator: (value) => (value === '00000001' ? 'Choose another PIN' : null),
        },
      });
      vi.advanceTimersByTime(10);

      const group = document.querySelector<HTMLElement>('.dialog-input-split');
      const segments = document.querySelectorAll<HTMLInputElement>('.dialog-input-segment');
      const hint = document.querySelector<HTMLElement>('.dialog-hint');
      expect(group).not.toBeNull();
      expect(segments).toHaveLength(2);
      expect([...segments].every((segment) => segment.dataset.clearable === 'false')).toBe(true);
      expect(group?.nextElementSibling).toBe(hint);

      segments[0]!.value = '8765';
      segments[0]!.dispatchEvent(new Event('input', { bubbles: true }));
      segments[1]!.value = '4321';
      segments[1]!.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('btn-dialog-ok')?.click();
      vi.advanceTimersByTime(10);

      await expect(promise).resolves.toEqual({ action: 'ok', inputValue: '87654321' });
    });

    it('puts a pasted part of the PIN at the caret and ignores text without digits', async () => {
      const { showDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'Room password',
        inputField: { maxLength: 8, inputMode: 'numeric', splitEvery: 4 },
      });
      vi.advanceTimersByTime(10);
      const [first, second] = document.querySelectorAll<HTMLInputElement>('.dialog-input-segment');
      const values = () => [first!.value, second!.value];
      const pasteInto = (input: HTMLInputElement, text: string, start: number, end = start) => {
        input.focus();
        input.setSelectionRange(start, end);
        const paste = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(paste, 'clipboardData', { value: { getData: () => text } });
        input.dispatchEvent(paste);
        expect(paste.defaultPrevented).toBe(true);
      };

      first!.value = '1234';
      pasteInto(second!, '5678', 0);
      expect(values()).toEqual(['1234', '5678']);
      pasteInto(second!, 'musixquare', 4);
      expect(values()).toEqual(['1234', '5678']);
      // Over selected digits it replaces them, and a full PIN fills both.
      pasteInto(second!, '99', 0, 2);
      expect(values()).toEqual(['1234', '9978']);
      pasteInto(second!, '8765-4321', 4);
      expect(values()).toEqual(['8765', '4321']);
      // What one segment cannot hold runs on into the next.
      first!.value = '12';
      second!.value = '';
      pasteInto(first!, '3456', 2);
      expect(values()).toEqual(['1234', '56']);
      expect(document.activeElement).toBe(second);

      document.getElementById('btn-dialog-ok')?.click();
      vi.advanceTimersByTime(10);
      await expect(promise).resolves.toEqual({ action: 'ok', inputValue: '123456' });
    });

    it('takes the digits of any script into the split PIN', async () => {
      const { showDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'Room password',
        inputField: { maxLength: 8, inputMode: 'numeric', splitEvery: 4 },
      });
      vi.advanceTimersByTime(10);
      const [first, second] = document.querySelectorAll<HTMLInputElement>('.dialog-input-segment');

      const key = new InputEvent('beforeinput', { data: '\u0967', cancelable: true });
      first!.dispatchEvent(key);
      expect(key.defaultPrevented).toBe(false);
      const letter = new InputEvent('beforeinput', { data: 'a', cancelable: true });
      first!.dispatchEvent(letter);
      expect(letter.defaultPrevented).toBe(true);
      first!.value = '\u0967\u0968\u0969\u096a';
      first!.dispatchEvent(new InputEvent('input', { inputType: 'insertText', bubbles: true }));
      expect(first!.value).toBe('1234');

      // Text an IME still composes stays as it is until the composition ends.
      second!.value = '\uff15\uff16\uff17\uff18';
      second!.dispatchEvent(new InputEvent('input', { isComposing: true, bubbles: true }));
      expect(second!.value).toBe('\uff15\uff16\uff17\uff18');
      second!.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      expect(second!.value).toBe('5678');

      const paste = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(paste, 'clipboardData', {
        value: { getData: () => '\u06f8\u06f7\u06f6\u06f5-\u06f4\u06f3\u06f2\u06f1' },
      });
      first!.dispatchEvent(paste);
      document.getElementById('btn-dialog-ok')?.click();
      vi.advanceTimersByTime(10);
      await expect(promise).resolves.toEqual({ action: 'ok', inputValue: '87654321' });
    });

    it('preserves significant whitespace when an input policy asks for it', async () => {
      const { showDialog } = await import('../dialog.ts');
      const validator = vi.fn(() => null);
      const promise = showDialog({
        title: 'Nickname',
        inputField: { validator, preserveWhitespace: true },
      });
      vi.advanceTimersByTime(10);

      const input = document.querySelector<HTMLElement>('.dialog-input');
      expect(input).not.toBeNull();
      input!.textContent = ' Minsu ';
      document.getElementById('btn-dialog-ok')?.click();
      vi.advanceTimersByTime(10);

      expect(validator).toHaveBeenCalledWith(' Minsu ');
      await expect(promise).resolves.toEqual({ action: 'ok', inputValue: ' Minsu ' });
    });

    it('labels editable input and announces validation state through its hint', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'Nickname',
        inputField: {
          placeholder: 'Display name',
          hint: 'Use a recognizable name',
          validator: () => 'Name is unavailable',
        },
      });
      vi.advanceTimersByTime(10);

      const input = document.querySelector<HTMLElement>('.dialog-input')!;
      const hint = document.getElementById('dialog-input-hint')!;
      expect(input.getAttribute('aria-label')).toBe('Display name');
      expect(input.getAttribute('aria-describedby')).toBe(hint.id);
      expect(input.getAttribute('aria-invalid')).toBe('false');
      expect(hint.getAttribute('aria-live')).toBe('polite');
      expect(hint.getAttribute('aria-atomic')).toBe('true');
      expect(input.getAttribute('enterkeyhint')).toBe('done');
      const bold = new InputEvent('beforeinput', { inputType: 'formatBold', cancelable: true });
      expect(input.dispatchEvent(bold)).toBe(false);

      input.textContent = 'Taken';
      document.getElementById('btn-dialog-ok')?.click();
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(hint.textContent).toBe('Name is unavailable');

      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(input.getAttribute('aria-invalid')).toBe('false');
      expect(hint.textContent).toBe('Use a recognizable name');

      closeDialog();
      vi.advanceTimersByTime(10);
      await promise;
    });

    // A password window says what to type from the start (owner decision
    // 2026-12-30), and a password that is too short gets the same words in red.
    it('reads an error out also when the line says the same words already', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      let refusal = 'Enter 8 digits';
      const promise = showDialog({
        title: 'Room password',
        inputField: {
          hint: 'Enter 8 digits',
          maxLength: 8,
          splitEvery: 4,
          validator: () => refusal,
        },
      });
      vi.advanceTimersByTime(10);
      try {
        const field = document.querySelector<HTMLInputElement>('.dialog-input-segment')!;
        const hint = document.getElementById('dialog-input-hint')!;
        const echo = hint.nextElementSibling!;
        expect(echo.className).toBe('sr-only');
        expect(echo.getAttribute('aria-live')).toBe('polite');
        expect(echo.getAttribute('aria-atomic')).toBe('true');
        expect(hint.textContent).toBe('Enter 8 digits');
        expect(echo.textContent).toBe('');

        document.getElementById('btn-dialog-ok')?.click();
        expect(hint.textContent).toBe('Enter 8 digits');
        expect(hint.classList.contains('error')).toBe(true);
        expect(echo.textContent).toBe('Enter 8 digits');

        // Once more without typing. Only words that change are read, so the
        // same ones come with a space at the end every second time.
        for (const words of ['Enter 8 digits\u00a0', 'Enter 8 digits']) {
          document.getElementById('btn-dialog-ok')?.click();
          expect(hint.textContent).toBe('Enter 8 digits');
          expect(echo.textContent).toBe(words);
        }

        field.dispatchEvent(new Event('input', { bubbles: true }));
        expect(hint.classList.contains('error')).toBe(false);
        expect(echo.textContent).toBe('');

        // Other words change the line itself, so it is read once.
        refusal = 'Wrong password';
        document.getElementById('btn-dialog-ok')?.click();
        expect(hint.textContent).toBe('Wrong password');
        expect(echo.textContent).toBe('');
        document.getElementById('btn-dialog-ok')?.click();
        expect(hint.textContent).toBe('Wrong password');
        expect(echo.textContent).toBe('Wrong password');
      } finally {
        closeDialog();
        vi.advanceTimersByTime(10);
        await promise;
      }
    });

    // Owner decision 2026-11-03: a server refusal of the value the dialog
    // opens with (a taken nickname, a refused PIN) is the red line under the
    // field, with the field marked invalid. Nothing was typed, so no shake.
    it('opens with a refusal of its value as the red line under the field', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'Nickname',
        inputField: {
          defaultValue: 'Studio3',
          hint: 'Use up to 12 characters',
          initialError: () => 'That nickname is already in use',
          validator: () => null,
        },
      });
      vi.advanceTimersByTime(10);
      try {
        const input = document.querySelector<HTMLElement>('.dialog-input')!;
        const hint = document.getElementById('dialog-input-hint')!;
        expect(hint.textContent).toBe('That nickname is already in use');
        expect(hint.classList.contains('error')).toBe(true);
        expect(input.classList.contains('invalid')).toBe(true);
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(input.classList.contains('shake')).toBe(false);
        expect(input.textContent).toBe('Studio3');

        // The first keystroke brings the hint back.
        input.dispatchEvent(new Event('input', { bubbles: true }));
        expect(hint.textContent).toBe('Use up to 12 characters');
        expect(hint.classList.contains('error')).toBe(false);
        expect(input.classList.contains('invalid')).toBe(false);
        expect(input.getAttribute('aria-invalid')).toBe('false');
      } finally {
        closeDialog();
        vi.advanceTimersByTime(10);
        await promise;
      }
    });

    it('still lets OK send the refused value again when its own rules pass it', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'Nickname',
        inputField: {
          defaultValue: 'Studio3',
          hint: 'Use up to 12 characters',
          initialError: 'That nickname is already in use',
          validator: () => null,
        },
      });
      vi.advanceTimersByTime(10);
      try {
        document.getElementById('btn-dialog-ok')?.click();
        vi.advanceTimersByTime(10);
      } finally {
        closeDialog('close');
        vi.advanceTimersByTime(10);
      }

      await expect(promise).resolves.toEqual({ action: 'ok', inputValue: 'Studio3' });
    });

    it('stays open and locked while the value is saved, and keeps a refused value', async () => {
      const { offerBackToTopWindow, __resetModalStackForTests } = await import('../dom.ts');
      const { showDialog } = await import('../dialog.ts');
      __resetModalStackForTests();
      const answers: ((refusal: (() => string) | null) => void)[] = [];
      const submit = vi.fn(
        () => new Promise<(() => string) | null>((resolve) => answers.push(resolve)),
      );
      const promise = showDialog({
        title: 'Nickname',
        secondaryText: 'Cancel',
        inputField: {
          defaultValue: 'Studio3',
          hint: 'Use up to 12 characters',
          validator: () => null,
          submit,
        },
      });
      vi.advanceTimersByTime(10);
      const overlay = document.getElementById('dialog-overlay')!;
      const ok = document.getElementById('btn-dialog-ok') as HTMLButtonElement;
      const cancel = document.getElementById('btn-dialog-secondary') as HTMLButtonElement;
      const input = document.querySelector<HTMLElement>('.dialog-input')!;
      const hint = document.getElementById('dialog-input-hint')!;
      // jsdom does not focus an editable element by itself.
      input.tabIndex = 0;
      const type = () => {
        const event = new InputEvent('beforeinput', { data: 'x', cancelable: true });
        input.dispatchEvent(event);
        return !event.defaultPrevented;
      };

      ok.focus();
      ok.click();
      expect(submit).toHaveBeenCalledExactlyOnceWith('Studio3');
      expect(hint.textContent).toBe('common.wait');
      expect([ok.disabled, cancel.disabled]).toEqual([true, true]);
      expect(type()).toBe(false);
      // Neither a second Enter, Cancel nor Back ends or repeats the save.
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      cancel.click();
      expect(offerBackToTopWindow().handled).toBe(true);
      expect(submit).toHaveBeenCalledOnce();
      expect(overlay.classList.contains('show')).toBe(true);

      answers[0]!(() => 'That nickname is already in use');
      await vi.advanceTimersByTimeAsync(0);
      expect(overlay.classList.contains('show')).toBe(true);
      expect(input.textContent).toBe('Studio3');
      expect(hint.textContent).toBe('That nickname is already in use');
      expect(hint.classList.contains('error')).toBe(true);
      expect([ok.disabled, cancel.disabled]).toEqual([false, false]);
      expect(document.activeElement).toBe(input);
      expect(type()).toBe(true);

      ok.click();
      expect(hint.classList.contains('error')).toBe(false);
      answers[1]!(null);
      await expect(promise).resolves.toEqual({ action: 'ok', inputValue: 'Studio3' });
      expect(overlay.classList.contains('show')).toBe(false);
      expect([ok.disabled, cancel.disabled]).toEqual([false, false]);
      vi.advanceTimersByTime(10);
    });

    it('closes a dialog that is saving when its signal aborts, and leaves the next one alone', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const controller = new AbortController();
      let answer!: (refusal: string | null) => void;
      const first = showDialog({
        inputField: {
          defaultValue: 'Studio3',
          submit: () => new Promise<string | null>((resolve) => (answer = resolve)),
        },
        signal: controller.signal,
      });
      vi.advanceTimersByTime(10);
      const ok = document.getElementById('btn-dialog-ok') as HTMLButtonElement;
      ok.click();
      controller.abort();
      await expect(first).resolves.toEqual({ action: 'superseded', inputValue: 'Studio3' });

      const next = showDialog({ message: 'Next' });
      vi.advanceTimersByTime(10);
      expect(ok.disabled).toBe(false);
      answer(null);
      await vi.advanceTimersByTimeAsync(0);
      expect(document.getElementById('dialog-overlay')!.classList.contains('show')).toBe(true);
      closeDialog('close');
      await expect(next).resolves.toEqual({ action: 'close' });
      vi.advanceTimersByTime(10);
    });

    it('marks both PIN halves invalid under a refused PIN until a digit is typed', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'Room password',
        message: 'Enter the 8-digit password',
        inputField: {
          maxLength: 8,
          inputMode: 'numeric',
          splitEvery: 4,
          separator: '-',
          initialError: 'That password is not correct',
          validator: (value) => (/^\d{8}$/.test(value) ? null : 'Enter 8 digits'),
        },
      });
      vi.advanceTimersByTime(10);
      try {
        const group = document.querySelector<HTMLElement>('.dialog-input-split')!;
        const segments = [...document.querySelectorAll<HTMLInputElement>('.dialog-input-segment')];
        const hint = document.getElementById('dialog-input-hint')!;
        // The dialog keeps its own sentence above the boxes.
        expect(document.getElementById('dialog-message')?.firstChild?.textContent).toBe(
          'Enter the 8-digit password',
        );
        expect(hint.textContent).toBe('That password is not correct');
        expect(hint.classList.contains('error')).toBe(true);
        expect(group.classList.contains('invalid')).toBe(true);
        expect(group.classList.contains('shake')).toBe(false);
        expect(segments.map((segment) => segment.getAttribute('aria-invalid'))).toEqual([
          'true',
          'true',
        ]);

        segments[0]!.value = '0';
        segments[0]!.dispatchEvent(new Event('input', { bubbles: true }));
        expect(hint.textContent).toBe('');
        expect(hint.classList.contains('error')).toBe(false);
        expect(group.classList.contains('invalid')).toBe(false);
        expect(segments.map((segment) => segment.getAttribute('aria-invalid'))).toEqual([
          'false',
          'false',
        ]);
      } finally {
        closeDialog();
        vi.advanceTimersByTime(10);
        await promise;
      }
    });

    it('opens without a refusal as before', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'Nickname',
        inputField: { hint: 'Use up to 12 characters', validator: () => null },
      });
      vi.advanceTimersByTime(10);
      try {
        const input = document.querySelector<HTMLElement>('.dialog-input')!;
        const hint = document.getElementById('dialog-input-hint')!;
        expect(hint.textContent).toBe('Use up to 12 characters');
        expect(hint.classList.contains('error')).toBe(false);
        expect(input.classList.contains('invalid')).toBe(false);
        expect(input.getAttribute('aria-invalid')).toBe('false');
      } finally {
        closeDialog();
        vi.advanceTimersByTime(10);
        await promise;
      }
    });
  });

  describe('closeDialog()', () => {
    it('resolves with specified action', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({ title: 'Test' });
      vi.advanceTimersByTime(10);

      closeDialog('ok');
      vi.advanceTimersByTime(10);

      const result = await promise;
      expect(result.action).toBe('ok');
    });

    it('removes show class from overlay', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({ title: 'Test' });
      vi.advanceTimersByTime(10);

      closeDialog();
      const overlay = document.getElementById('dialog-overlay');
      expect(overlay?.classList.contains('show')).toBe(false);
      vi.advanceTimersByTime(10);
      await promise;
    });

    it.each([{}, { closeOnBack: false }])(
      'never closes on a click or tap outside the panel (%o)',
      async (options) => {
        // Owner policy (2026-10-28): a modal never closes on an outside click
        // or tap; its visible Close or Cancel, Back and Escape are the exits.
        const { showDialog, closeDialog } = await import('../dialog.ts');
        const resolved = vi.fn();
        const promise = showDialog({ title: 'Outside', secondaryText: 'Close', ...options });
        const observed = promise.then(resolved);
        vi.advanceTimersByTime(10);
        const overlay = document.getElementById('dialog-overlay')!;

        overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        await Promise.resolve();

        expect(resolved).not.toHaveBeenCalled();
        expect(overlay.classList.contains('show')).toBe(true);
        closeDialog('secondary');
        vi.advanceTimersByTime(10);
        await observed;
        expect(resolved).toHaveBeenCalledWith({ action: 'secondary' });
      },
    );
  });

  describe('a double press on an action', () => {
    function press(target: Element, timeStamp: number, x: number, y: number, detail = 1): boolean {
      const event = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        detail,
      });
      Object.defineProperty(event, 'timeStamp', { value: timeStamp });
      return target.dispatchEvent(event);
    }

    it.each(['btn-dialog-ok', 'btn-dialog-secondary'])(
      'does not press what lies behind %s',
      async (id) => {
        const { showDialog } = await import('../dialog.ts');
        const behind = document.createElement('button');
        const pressed = vi.fn();
        behind.addEventListener('click', pressed);
        document.body.append(behind);
        const promise = showDialog({ message: 'Remove?', secondaryText: 'No' });

        press(document.getElementById(id)!, 1_000, 200, 400);
        await promise;

        // The second press of the same finger, a little off, counted or not.
        expect(press(behind, 1_180, 210, 412, 2)).toBe(false);
        expect(press(behind, 1_390, 200, 400)).toBe(false);
        expect(pressed).not.toHaveBeenCalled();
        // The keyboard and a later press work at once.
        press(behind, 1_200, 200, 400, 0);
        press(behind, 1_400, 200, 400);
        expect(pressed).toHaveBeenCalledTimes(2);
        vi.advanceTimersByTime(10);
      },
    );

    it.each(['btn-dialog-ok', 'btn-dialog-link'])(
      'does not press what lies behind %s when its work ends between the two presses',
      async (id) => {
        const { showDialog } = await import('../dialog.ts');
        const behind = document.createElement('button');
        const pressed = vi.fn();
        behind.addEventListener('click', pressed);
        document.body.append(behind);
        const promise = showDialog({
          secondaryText: 'Later',
          linkText: 'Sign out',
          linkSubmit: async () => true,
          inputField: { defaultValue: 'Studio3', submit: async () => null },
        });

        press(document.getElementById(id)!, 1_000, 200, 400);
        await promise;

        press(behind, 1_180, 210, 412, 2);
        expect(pressed).not.toHaveBeenCalled();
        press(behind, 1_400, 200, 400);
        expect(pressed).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(10);
      },
    );

    it('is over once a press lands elsewhere', async () => {
      const { showDialog } = await import('../dialog.ts');
      const behind = document.createElement('button');
      const pressed = vi.fn();
      behind.addEventListener('click', pressed);
      document.body.append(behind);
      const promise = showDialog({ message: 'Remove?' });

      press(document.getElementById('btn-dialog-ok')!, 1_000, 200, 400);
      await promise;

      // Another place works at once, and so does the first place after it.
      press(behind, 1_100, 200, 460);
      press(behind, 1_200, 200, 400);
      expect(pressed).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(10);
    });

    it('leaves the page alone after a dialog closed without a press', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const behind = document.createElement('button');
      const pressed = vi.fn();
      behind.addEventListener('click', pressed);
      document.body.append(behind);
      const promise = showDialog({ message: 'Remove?' });
      closeDialog('superseded');
      await promise;

      press(behind, 1_000, 0, 0);

      expect(pressed).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(10);
    });
  });

  describe('Dialog Queue', () => {
    it('queues multiple dialogs and drains sequentially', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const results: string[] = [];

      const p1 = showDialog({ title: 'First' }).then((r) => results.push(r.action));
      const p2 = showDialog({ title: 'Second' }).then((r) => results.push(r.action));
      vi.advanceTimersByTime(10);

      expect(document.getElementById('dialog-title')?.textContent).toBe('First');

      closeDialog('ok');
      vi.advanceTimersByTime(10);

      expect(document.getElementById('dialog-title')?.textContent).toBe('Second');

      closeDialog('secondary');
      vi.advanceTimersByTime(10);

      await Promise.all([p1, p2]);
      expect(results).toEqual(['ok', 'secondary']);
    });

    it('cancels only the active dialog bound to an aborted signal', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const controller = new AbortController();
      const first = showDialog({ title: 'Recovery A', signal: controller.signal });
      const second = showDialog({ title: 'Recovery B' });

      controller.abort();
      vi.advanceTimersByTime(10);

      await expect(first).resolves.toEqual({ action: 'superseded' });
      expect(document.getElementById('dialog-title')?.textContent).toBe('Recovery B');
      closeDialog('ok');
      vi.advanceTimersByTime(10);
      await expect(second).resolves.toEqual({ action: 'ok' });
    });

    it('skips an aborted queued dialog without opening it', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const controller = new AbortController();
      const first = showDialog({ title: 'Blocking dialog' });
      const stale = showDialog({ title: 'Stale recovery', signal: controller.signal });
      controller.abort();

      closeDialog('ok');
      vi.advanceTimersByTime(10);

      await expect(first).resolves.toEqual({ action: 'ok' });
      await expect(stale).resolves.toEqual({ action: 'superseded' });
      expect(document.getElementById('dialog-title')?.textContent).not.toBe('Stale recovery');
    });
  });

  describe('DOM Fallback', () => {
    it('falls back to toast when DOM elements missing', async () => {
      document.body.innerHTML = '';

      const { showDialog } = await import('../dialog.ts');
      const { showToast } = await import('../toast.ts');

      const result = await showDialog({ message: 'Fallback test' });
      vi.advanceTimersByTime(10);

      expect(showToast).toHaveBeenCalledWith('Fallback test');
      expect(result.action).toBe('fallback');
    });
  });

  describe('Keyboard Handling', () => {
    it.each([
      { key: 'Enter', isComposing: true, keyCode: 0 },
      { key: 'Enter', isComposing: false, keyCode: 229 },
      { key: 'Escape', isComposing: true, keyCode: 0 },
      { key: 'Escape', isComposing: false, keyCode: 229 },
    ])('keeps IME $key local to composition ($isComposing/$keyCode)', async (options) => {
      const { showDialog } = await import('../dialog.ts');
      const onPrimaryActivation = vi.fn();
      const resolved = vi.fn();
      const promise = showDialog({
        title: 'Rename',
        inputField: { defaultValue: '한' },
        onPrimaryActivation,
      });
      const observed = promise.then(resolved);
      vi.advanceTimersByTime(10);
      const input = document.querySelector('.dialog-input')!;
      const compositionKey = new KeyboardEvent('keydown', {
        ...options,
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(compositionKey);
      await Promise.resolve();
      expect(compositionKey.defaultPrevented).toBe(false);
      expect(resolved).not.toHaveBeenCalled();
      expect(onPrimaryActivation).not.toHaveBeenCalled();
      expect(document.getElementById('dialog-overlay')?.classList.contains('show')).toBe(true);

      input.textContent = '한글';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: options.key, bubbles: true }));
      // Escape is history Back from the keyboard: a cancel, resolved as `back`.
      expect(await promise).toEqual({
        action: options.key === 'Enter' ? 'ok' : 'back',
        inputValue: '한글',
      });
      await observed;
      expect(onPrimaryActivation).toHaveBeenCalledTimes(options.key === 'Enter' ? 1 : 0);
      vi.advanceTimersByTime(10);
    });

    // Owner decision (2026-10-28): Escape behaves exactly like history Back.
    // It used to close only a dialog that opted in with `dismissible`, while
    // Back closed every dialog (the 8.11.9 split this replaces).
    it.each([
      { name: 'a one-button notice', options: { title: 'Notice', message: 'Read me' } },
      {
        name: 'a confirmation',
        options: { title: 'Leave?', buttonText: 'Leave', secondaryText: 'Stay' },
      },
    ])('Escape closes $name as Back does, without the activation hook', async (entry) => {
      const { showDialog } = await import('../dialog.ts');
      const onPrimaryActivation = vi.fn();
      const promise = showDialog({
        ...entry.options,
        onPrimaryActivation,
      });
      vi.advanceTimersByTime(10);

      const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      window.dispatchEvent(escape);

      expect(escape.defaultPrevented).toBe(true);
      expect(await promise).toEqual({ action: 'back' });
      expect(onPrimaryActivation).not.toHaveBeenCalled();
      expect(document.getElementById('dialog-overlay')?.classList.contains('show')).toBe(false);
      vi.advanceTimersByTime(10);
    });

    it('Escape keeps a dialog whose tap is required, as Back does, and still uses the key', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      let resolved = false;
      const promise = showDialog({ title: 'Tap to resume', closeOnBack: false });
      const observedResolution = promise.then(() => {
        resolved = true;
      });
      vi.advanceTimersByTime(10);

      const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      window.dispatchEvent(escape);
      vi.advanceTimersByTime(10);

      expect(escape.defaultPrevented).toBe(true);
      expect(resolved).toBe(false);
      expect(document.getElementById('dialog-overlay')?.classList.contains('show')).toBe(true);

      closeDialog('ok');
      vi.advanceTimersByTime(10);
      await observedResolution;
    });

    it('Escape reaches only the top window, never a dialog below another one', async () => {
      const { __resetModalStackForTests, syncOverlayState } = await import('../dom.ts');
      const { showDialog, closeDialog } = await import('../dialog.ts');
      __resetModalStackForTests();
      let resolved = false;
      const promise = showDialog({ title: 'Below', secondaryText: 'Cancel' });
      const observedResolution = promise.then(() => {
        resolved = true;
      });
      vi.advanceTimersByTime(10);
      const above = document.createElement('div');
      above.id = 'account-dialog-overlay';
      above.className = 'show';
      document.body.appendChild(above);
      syncOverlayState('account-dialog-overlay');

      const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      window.dispatchEvent(escape);
      await Promise.resolve();

      expect(escape.defaultPrevented).toBe(false);
      expect(resolved).toBe(false);
      expect(document.getElementById('dialog-overlay')?.classList.contains('show')).toBe(true);

      above.remove();
      syncOverlayState();
      closeDialog('ok');
      vi.advanceTimersByTime(10);
      await observedResolution;
      __resetModalStackForTests();
    });
  });

  describe('short screens', () => {
    const overlay = () => document.getElementById('dialog-overlay')!;
    const message = () => document.getElementById('dialog-message')!;
    const ok = () => document.getElementById('btn-dialog-ok')!;
    const overflowMessage = () => {
      Object.defineProperty(message(), 'scrollHeight', { value: 200, configurable: true });
      Object.defineProperty(message(), 'clientHeight', { value: 60, configurable: true });
      Object.defineProperty(message(), 'offsetParent', { value: overlay(), configurable: true });
    };
    const pressTab = () => {
      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      window.dispatchEvent(event);
    };

    afterEach(async () => {
      const { closeDialog } = await import('../dialog.ts');
      document.documentElement.removeAttribute('data-keyboard-navigation');
      closeDialog();
      vi.advanceTimersByTime(20);
    });

    it('marks the shared messages for the custom scrollbar', () => {
      const parsed = new DOMParser().parseFromString(INDEX_SOURCE, 'text/html');
      for (const id of ['dialog-message', 'signaling-recovery-message']) {
        const text = parsed.getElementById(id)!;
        expect(text.hasAttribute('data-custom-scroll'), id).toBe(true);
        expect(text.hasAttribute('data-custom-scroll-contained'), id).toBe(true);
      }
      expect(STYLE_SOURCE).toMatch(
        /#dialog-overlay\.dialog-copy-scroll \.dialog-message,\s*#signaling-recovery-overlay \.dialog-message \{\s*flex-shrink: 1;[^}]*overflow-y: auto;/,
      );
    });

    it('scrolls the copy, not the title and actions, unless there is a field', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const notice = showDialog({ title: 'Notice', message: 'Long copy' });
      vi.advanceTimersByTime(10);
      expect(overlay().classList.contains('dialog-copy-scroll')).toBe(true);
      closeDialog('ok');
      await notice;
      vi.advanceTimersByTime(10);

      const field = showDialog({ title: 'Name', inputField: {} });
      vi.advanceTimersByTime(10);
      expect(overlay().classList.contains('show')).toBe(true);
      expect(overlay().classList.contains('dialog-copy-scroll')).toBe(false);
      closeDialog('ok');
      await field;
    });

    it.each([
      { navigation: 'off', preventScroll: true },
      { navigation: 'on', preventScroll: false },
    ])(
      'opens at its title unless a keyboard person needs the button in view ($navigation)',
      async ({ navigation, preventScroll }) => {
        const { showDialog, closeDialog } = await import('../dialog.ts');
        document.documentElement.setAttribute('data-keyboard-navigation', navigation);
        const focus = vi.spyOn(ok(), 'focus');
        message().scrollTop = 40;
        const promise = showDialog({ title: 'Notice', message: 'Long copy' });
        vi.advanceTimersByTime(10);
        expect(message().scrollTop).toBe(0);
        expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll });
        closeDialog('ok');
        await promise;
      },
    );

    it('gives overflowing copy a Tab stop while the dialog is open', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const short = showDialog({ title: 'Notice', message: 'Short copy' });
      vi.advanceTimersByTime(10);
      pressTab();
      expect(document.activeElement).toBe(ok());
      expect(message().hasAttribute('tabindex')).toBe(false);

      overflowMessage();
      pressTab();
      expect(document.activeElement).toBe(message());
      closeDialog('ok');
      await short;
      expect(message().hasAttribute('tabindex')).toBe(false);
    });
  });

  describe('reading layout', () => {
    beforeEach(() => {
      const overlay = document.getElementById('dialog-overlay')!;
      const panel = document.createElement('div');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-describedby', 'dialog-message');
      panel.append(...overlay.childNodes);
      overlay.appendChild(panel);
      Object.defineProperty(document.getElementById('dialog-message')!, 'offsetParent', {
        value: panel,
        configurable: true,
      });
    });

    afterEach(async () => {
      const { closeDialog } = await import('../dialog.ts');
      closeDialog();
      vi.advanceTimersByTime(20);
    });

    it('keeps RTL and HTML-looking notice text literal and focuses its reading surface', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const overlay = document.getElementById('dialog-overlay')!;
      const message = document.getElementById('dialog-message')!;
      const panel = overlay.querySelector<HTMLElement>('[role="dialog"]')!;
      const text =
        '공지 — مرحبا\n<img src=x onerror="alert(1)"><script>alert(2)</script>\nhttps://example.invalid/ & 끝';
      message.scrollTop = 150;
      panel.scrollTop = 80;
      const promise = showDialog({
        title: 'Notice',
        message: text,
        contentLayout: 'reading',
        messageDirection: 'auto',
      });
      try {
        vi.advanceTimersByTime(10);
        expect(message.textContent).toBe(text);
        expect(message.querySelector('img, script, a')).toBeNull();
        expect(message.childNodes).toHaveLength(1);
        expect(message.firstChild?.nodeType).toBe(Node.TEXT_NODE);
        expect(message.getAttribute('dir')).toBe('auto');
        expect(message.getAttribute('tabindex')).toBe('0');
        expect(message.hasAttribute('contenteditable')).toBe(false);
        expect(message.scrollTop).toBe(0);
        expect(panel.scrollTop).toBe(0);
        expect(panel.getAttribute('aria-describedby')).toBe(message.id);
        expect(overlay.classList.contains('dialog-reading')).toBe(true);
        expect(document.activeElement).toBe(message);
      } finally {
        closeDialog('ok');
        await promise;
      }
    });

    it('keeps the direction of the app for a text that starts with a file name', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'تعذّر الرفع',
        message: 'Midnight Drive.mp3: الملف كبير جدًا.',
        contentLayout: 'reading',
      });
      try {
        vi.advanceTimersByTime(10);
        const message = document.getElementById('dialog-message')!;
        expect(message.getAttribute('tabindex')).toBe('0');
        expect(message.hasAttribute('dir')).toBe(false);
      } finally {
        closeDialog('ok');
        await promise;
      }
    });

    it('moves whole Korean words to the next line', () => {
      expect(STYLE_SOURCE).toMatch(
        /html:lang\(ko\) #dialog-overlay\.dialog-reading \.dialog-message \{\s*word-break: keep-all;\s*\}/,
      );
    });

    it.each(['close', 'abort'] as const)(
      'removes reading state on %s before opening a queued ordinary dialog',
      async (action) => {
        const { showDialog, closeDialog } = await import('../dialog.ts');
        const overlay = document.getElementById('dialog-overlay')!;
        const message = document.getElementById('dialog-message')!;
        const controller = new AbortController();
        const reading = showDialog({
          message: 'Long notice',
          contentLayout: 'reading',
          signal: controller.signal,
        });
        const ordinary = showDialog({ title: 'Plain dialog', message: 'Plain text' });
        vi.advanceTimersByTime(10);
        expect(overlay.classList.contains('dialog-reading')).toBe(true);
        if (action === 'abort') controller.abort();
        else closeDialog('close');
        await expect(reading).resolves.toEqual({
          action: action === 'abort' ? 'superseded' : 'close',
        });
        expect(overlay.classList.contains('dialog-reading')).toBe(false);
        expect(message.hasAttribute('tabindex')).toBe(false);
        expect(message.hasAttribute('dir')).toBe(false);
        try {
          vi.advanceTimersByTime(20);
          expect(document.getElementById('dialog-title')?.textContent).toBe('Plain dialog');
          expect(message.textContent).toBe('Plain text');
          expect(overlay.classList.contains('dialog-reading')).toBe(false);
          expect(message.hasAttribute('tabindex')).toBe(false);
          expect(message.hasAttribute('dir')).toBe(false);
          expect(document.activeElement).toBe(document.getElementById('btn-dialog-ok'));
        } finally {
          closeDialog('ok');
          await ordinary;
        }
      },
    );

    it('traps keyboard focus through the reading surface and restores the launcher on Escape', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const launcher = document.createElement('button');
      document.body.appendChild(launcher);
      launcher.focus();
      const activated = vi.fn();
      const promise = showDialog({
        message: 'Read this notice',
        contentLayout: 'reading',
        secondaryText: 'Cancel',
        onPrimaryActivation: activated,
      });
      const overlay = document.getElementById('dialog-overlay')!;
      const message = document.getElementById('dialog-message')!;
      const ok = document.getElementById('btn-dialog-ok')!;
      const key = (name: string, shiftKey = false) => {
        const event = new KeyboardEvent('keydown', {
          key: name,
          shiftKey,
          bubbles: true,
          cancelable: true,
        });
        window.dispatchEvent(event);
        return event;
      };
      try {
        vi.advanceTimersByTime(10);
        expect(document.activeElement).toBe(message);
        expect(key('Enter').defaultPrevented).toBe(false);
        expect(activated).not.toHaveBeenCalled();
        expect(overlay.classList.contains('show')).toBe(true);
        expect(key('Tab', true).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(ok);
        expect(key('Tab').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(message);
        // Native Tab advances within the cycle; only its boundaries are trapped.
        expect(key('Tab').defaultPrevented).toBe(false);
        expect(key('Escape').defaultPrevented).toBe(true);
        await expect(promise).resolves.toEqual({ action: 'back' });
        expect(document.activeElement).toBe(launcher);
        expect(overlay.classList.contains('show')).toBe(false);
        expect(key('Tab').defaultPrevented).toBe(false);
        vi.advanceTimersByTime(20);
        expect(document.activeElement).toBe(launcher);
      } finally {
        closeDialog();
        await promise;
      }
    });
  });

  describe('soft keyboard', () => {
    afterEach(async () => {
      const { closeDialog } = await import('../dialog.ts');
      closeDialog();
      vi.advanceTimersByTime(20);
      document.documentElement.classList.remove('keyboard-open');
      vi.unstubAllGlobals();
    });

    it.each([
      { keyboard: true, scrollTop: 88 },
      { keyboard: false, scrollTop: 0 },
    ])(
      'scrolls a panel too short for its field to it only with the keyboard open ($keyboard)',
      async ({ keyboard, scrollTop }) => {
        const resized: Array<() => void> = [];
        vi.stubGlobal(
          'ResizeObserver',
          class {
            constructor(callback: () => void) {
              resized.push(callback);
            }
            observe = vi.fn();
            disconnect = vi.fn();
          },
        );
        const { showDialog, closeDialog } = await import('../dialog.ts');
        const overlay = document.getElementById('dialog-overlay')!;
        const panel = document.createElement('div');
        panel.setAttribute('role', 'dialog');
        panel.append(...overlay.childNodes);
        overlay.appendChild(panel);
        Object.defineProperty(panel, 'scrollHeight', { value: 280 });
        Object.defineProperty(panel, 'clientHeight', { value: 150 });
        const result = showDialog({
          message: 'PIN',
          inputField: { inputMode: 'numeric', maxLength: 8, splitEvery: 4 },
        });
        const segment = panel.querySelector('input')!;
        const field = segment.parentElement!;
        panel.getBoundingClientRect = () => new DOMRect(0, 20, 300, 150);
        field.getBoundingClientRect = () => new DOMRect(0, 120, 300, 48);
        segment.focus();
        document.documentElement.classList.toggle('keyboard-open', keyboard);

        for (const callback of resized) callback();

        expect(panel.scrollTop).toBe(scrollTop);
        closeDialog();
        await result;
      },
    );

    it('centres dialogs, manual sync and the YouTube link field in what the keyboard leaves', () => {
      const states = STYLE_SOURCE.slice(STYLE_SOURCE.indexOf('@layer states {'));
      const rule = (source: string, selector: string) => {
        // The rule of its own: a list of selectors can end with it too.
        const start = source.search(
          new RegExp(`(?<!,\\n) {2}${selector.replaceAll('.', '\\.')} \\{`, 'u'),
        );
        return start < 0 ? '' : source.slice(start, source.indexOf('}', start));
      };
      for (const [source, selector] of [
        [states, 'html.keyboard-open .dialog-overlay'],
        [states, 'html.keyboard-open #youtube-url-overlay .setup-card.full-screen'],
        [STYLE_SOURCE, '.manual-sync-overlay'],
      ] as const) {
        expect(rule(source, selector), selector).toContain('var(--keyboard-view-top, 0px)');
        expect(rule(source, selector), selector).toContain('var(--keyboard-overlap, 0px)');
      }
    });
  });

  describe('Deferred focus ownership', () => {
    it.each(['abort', 'close'])('preserves restored focus after immediate %s', async (action) => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const launcher = document.createElement('button');
      document.body.appendChild(launcher);
      launcher.focus();
      const controller = new AbortController();
      const promise = showDialog({ title: 'Pending', signal: controller.signal });
      if (action === 'abort') controller.abort();
      else closeDialog();
      await promise;
      expect(document.activeElement).toBe(launcher);
      vi.advanceTimersByTime(10);
      expect(document.activeElement).toBe(launcher);
    });

    it('keeps the place the keyboard reached inside the dialog when its default focus runs late', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'Leave',
        secondaryText: 'Stay',
        defaultFocus: 'secondary',
      });
      // A busy main thread can run the deferred default focus after the
      // first Tab: the keyboard is already on the other action by then.
      const ok = document.getElementById('btn-dialog-ok')!;
      ok.focus();
      expect(document.activeElement).toBe(ok);
      vi.advanceTimersByTime(10);
      expect(document.activeElement).toBe(ok);
      closeDialog();
      await promise;
      vi.advanceTimersByTime(10);
    });

    it('ignores an obsolete callback while the successor keeps its default focus', async () => {
      const timers = await import('../../core/timers.ts');
      const timerSpy = vi.spyOn(timers, 'setManagedTimer');
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const first = showDialog({
        title: 'First',
        secondaryText: 'Cancel',
        defaultFocus: 'secondary',
      });
      const oldFocus = timerSpy.mock.calls.find(([name]) => name === 'dialog-focus')![1];
      closeDialog();
      await first;
      const second = showDialog({
        title: 'Second',
        secondaryText: 'Cancel',
        defaultFocus: 'primary',
      });
      vi.advanceTimersByTime(10);
      const ok = document.getElementById('btn-dialog-ok');
      expect(document.activeElement).toBe(ok);
      oldFocus();
      expect(document.activeElement).toBe(ok);
      closeDialog();
      await second;
      vi.advanceTimersByTime(10);
    });
  });
  describe('choiceStep', () => {
    const choiceStep = {
      title: 'What should happen to current participants?',
      name: 'test-membership',
      defaultValue: 'keep',
      options: [
        { value: 'keep', label: 'Keep everyone', detail: 'Only new devices enter it.' },
        { value: 'reenter', label: 'Everyone rejoins', detail: 'Everyone joins again.' },
      ],
      buttonText: 'OK',
      backText: 'Back',
    };
    const pinField = {
      maxLength: 8,
      splitEvery: 4,
      inputMode: 'numeric' as const,
      validator: (value: string) => (value.length === 8 ? null : 'invalid PIN'),
    };
    const exposeToFocusTrap = (element: Element) =>
      Object.defineProperty(element, 'offsetParent', {
        value: document.getElementById('dialog-overlay'),
        configurable: true,
      });
    const wrapInPanel = () => {
      const overlay = document.getElementById('dialog-overlay')!;
      const panel = document.createElement('div');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-describedby', 'dialog-message');
      panel.append(...overlay.childNodes);
      overlay.appendChild(panel);
      return panel;
    };
    const fillPin = (first: string, second: string) => {
      const segments = [...document.querySelectorAll<HTMLInputElement>('.dialog-input-segment')];
      segments[0]!.value = first;
      segments[1]!.value = second;
      return segments;
    };
    const key = (target: EventTarget, name: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      target.dispatchEvent(event);
      return event;
    };
    const frame = () => document.querySelector<HTMLElement>('.dialog-choice-frame')!;
    const radios = () => [...document.querySelectorAll<HTMLInputElement>('.dialog-choice-radio')];
    const ok = () => document.getElementById('btn-dialog-ok') as HTMLButtonElement;
    const secondary = () => document.getElementById('btn-dialog-secondary') as HTMLButtonElement;
    const title = () => document.getElementById('dialog-title')!.textContent;
    const message = () => document.getElementById('dialog-message')!;
    // Both action buttons ignore presses just after a page swap.
    const afterSwap = () => vi.advanceTimersByTime(500);

    it('keeps the first page minimal and opens the choice page in place after a valid input', async () => {
      const { showDialog } = await import('../dialog.ts');
      const panel = wrapInPanel();
      const overlay = document.getElementById('dialog-overlay')!;
      const promise = showDialog({
        title: 'Set room password',
        message: 'Set a new 8-digit password.',
        inputField: pinField,
        buttonText: 'Next',
        secondaryText: 'Cancel',
        choiceStep,
      });
      vi.advanceTimersByTime(10);

      // Page 1: the message, the input and Cancel / Next; the choice is hidden.
      expect(title()).toBe('Set room password');
      expect(message().hidden).toBe(false);
      expect(message().firstChild?.textContent).toBe('Set a new 8-digit password.');
      expect(message().querySelector('input[type="radio"]')).toBeNull();
      expect(frame().hidden).toBe(true);
      expect(frame().previousElementSibling).toBe(message());
      expect([ok().textContent, secondary().textContent]).toEqual(['Next', 'Cancel']);
      expect(panel.getAttribute('aria-describedby')).toBe('dialog-message');

      // An invalid PIN stays on page 1 exactly as OK did before.
      ok().click();
      expect(frame().hidden).toBe(true);
      expect(document.getElementById('dialog-input-hint')?.textContent).toBe('invalid PIN');

      fillPin('1234', '5678');
      ok().click();
      expect(overlay.classList.contains('show')).toBe(true);
      expect(overlay.classList.contains('dialog-stepped')).toBe(true);
      expect(title()).toBe('What should happen to current participants?');
      expect(message().hidden).toBe(true);
      expect(frame().hidden).toBe(false);
      expect([ok().textContent, secondary().textContent]).toEqual(['OK', 'Back']);
      expect(secondary().hidden).toBe(false);
      // No subtitle on the choice page: the dialog loses its description.
      expect(panel.hasAttribute('aria-describedby')).toBe(false);

      const group = frame().querySelector('[role="radiogroup"]')!;
      expect(group.getAttribute('aria-labelledby')).toBe('dialog-title');
      expect(radios().map((radio) => [radio.name, radio.value, radio.checked])).toEqual([
        ['test-membership', 'keep', true],
        ['test-membership', 'reenter', false],
      ]);
      expect(document.activeElement).toBe(radios()[0]);
      for (const radio of radios()) {
        const row = radio.closest('label')!;
        expect(row.classList.contains('dialog-choice-option')).toBe(true);
        const surface = radio.nextElementSibling!;
        expect(surface.classList.contains('dialog-choice-surface')).toBe(true);
        // Browse mode reads the radio (name + description), not the copy again.
        expect(surface.getAttribute('aria-hidden')).toBe('true');
        // The check mark sits after the copy, on the reading end edge.
        expect(surface.lastElementChild?.classList.contains('dialog-choice-check')).toBe(true);
        expect(surface.lastElementChild?.getAttribute('aria-hidden')).toBe('true');
        // The language list's angular check: butt ends and a mitred corner.
        const checkPath = surface.lastElementChild?.querySelector('svg path');
        expect(checkPath?.getAttribute('d')).toBe('M4.65 11.95l4.55 4.55L19.35 6.35');
        expect(checkPath?.getAttribute('stroke-width')).toBe('2.4');
        expect(checkPath?.getAttribute('stroke-linecap')).toBe('butt');
        expect(checkPath?.getAttribute('stroke-linejoin')).toBe('miter');
        // Named by the label alone and described by the detail, read once each.
        const name = document.getElementById(radio.getAttribute('aria-labelledby')!)!;
        const detail = document.getElementById(radio.getAttribute('aria-describedby')!)!;
        expect(name.classList.contains('dialog-choice-label')).toBe(true);
        expect(detail.classList.contains('dialog-choice-detail')).toBe(true);
        expect(name.contains(detail)).toBe(false);
      }
      expect(radios()[1]!.closest('label')!.textContent).toBe(
        'Everyone rejoinsEveryone joins again.',
      );

      afterSwap();
      radios()[1]!.click();
      ok().click();
      expect(await promise).toEqual({
        action: 'ok',
        inputValue: '12345678',
        choiceValue: 'reenter',
      });
      vi.advanceTimersByTime(10);
    });

    it('returns to the first page with the PIN kept, then cancels without a change', async () => {
      const { showDialog } = await import('../dialog.ts');
      const panel = wrapInPanel();
      const resolved = vi.fn();
      const promise = showDialog({
        title: 'Change room password',
        message: 'Set a new 8-digit password.',
        inputField: pinField,
        buttonText: 'Next',
        secondaryText: 'Cancel',
        choiceStep,
      });
      const observed = promise.then(resolved);
      vi.advanceTimersByTime(10);
      const segments = fillPin('1111', '2222');
      ok().click();
      afterSwap();
      radios()[1]!.click();
      secondary().click();
      await Promise.resolve();

      expect(resolved).not.toHaveBeenCalled();
      expect(title()).toBe('Change room password');
      expect(message().hidden).toBe(false);
      expect(frame().hidden).toBe(true);
      expect([ok().textContent, secondary().textContent]).toEqual(['Next', 'Cancel']);
      expect(panel.getAttribute('aria-describedby')).toBe('dialog-message');
      expect(segments.map((segment) => segment.value)).toEqual(['1111', '2222']);
      expect(document.activeElement).toBe(segments[0]);

      // The choice made before going back is still the one shown next time.
      afterSwap();
      ok().click();
      expect(radios().map((radio) => radio.checked)).toEqual([false, true]);
      expect(document.activeElement).toBe(radios()[1]);
      afterSwap();
      secondary().click();
      afterSwap();
      secondary().click();
      expect(await promise).toMatchObject({ action: 'secondary', inputValue: '11112222' });
      await observed;
      vi.advanceTimersByTime(10);
    });

    it('moves through both pages by keyboard and confirms exactly once', async () => {
      const { showDialog } = await import('../dialog.ts');
      const onPrimaryActivation = vi.fn();
      const promise = showDialog({
        title: 'PIN',
        inputField: pinField,
        buttonText: 'Next',
        secondaryText: 'Cancel',
        onPrimaryActivation,
        choiceStep,
      });
      vi.advanceTimersByTime(10);
      const segments = fillPin('1234', '5678');
      // Enter in the PIN input acts as Next and lands on the checked option.
      const enter = key(segments[1]!, 'Enter');
      expect(enter.defaultPrevented).toBe(true);
      expect(frame().hidden).toBe(false);
      expect(document.activeElement).toBe(radios()[0]);
      expect(onPrimaryActivation).not.toHaveBeenCalled();

      afterSwap();
      radios()[1]!.click();
      radios()[1]!.focus();
      const confirm = key(radios()[1]!, 'Enter');
      expect(confirm.defaultPrevented).toBe(true);
      // A second Enter after the close cannot send another change.
      key(window, 'Enter');
      ok().click();
      expect(await promise).toEqual({
        action: 'ok',
        inputValue: '12345678',
        choiceValue: 'reenter',
      });
      expect(onPrimaryActivation).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(10);
    });

    it('goes back with Enter on Back, and Escape steps back before it closes, as Back does', async () => {
      const { showDialog } = await import('../dialog.ts');
      const first = showDialog({
        title: 'PIN',
        inputField: pinField,
        buttonText: 'Next',
        secondaryText: 'Cancel',
        choiceStep,
      });
      vi.advanceTimersByTime(10);
      fillPin('1234', '5678');
      ok().click();
      secondary().focus();
      afterSwap();
      expect(key(secondary(), 'Enter').defaultPrevented).toBe(true);
      expect(frame().hidden).toBe(true);
      key(window, 'Escape');
      expect(await first).toMatchObject({ action: 'back', inputValue: '12345678' });
      vi.advanceTimersByTime(10);

      const second = showDialog({
        title: 'PIN',
        inputField: pinField,
        buttonText: 'Next',
        secondaryText: 'Cancel',
        choiceStep,
      });
      vi.advanceTimersByTime(10);
      fillPin('1234', '5678');
      ok().click();
      expect(frame().hidden).toBe(false);
      // Owner decision (2026-10-28): Escape is Back, so the choice page steps
      // back to the PIN page first instead of closing from either page.
      expect(key(window, 'Escape').defaultPrevented).toBe(true);
      expect(frame().hidden).toBe(true);
      expect(secondary().textContent).toBe('Cancel');
      expect(document.getElementById('dialog-overlay')?.classList.contains('show')).toBe(true);
      key(window, 'Escape');
      expect(await second).toMatchObject({ action: 'back', inputValue: '12345678' });
      vi.advanceTimersByTime(10);
    });

    it('ignores a double press or a held Enter that would also press the next page action', async () => {
      const { showDialog } = await import('../dialog.ts');
      const onPrimaryActivation = vi.fn();
      const resolved = vi.fn();
      const promise = showDialog({
        title: 'PIN',
        inputField: pinField,
        buttonText: 'Next',
        secondaryText: 'Cancel',
        onPrimaryActivation,
        choiceStep,
      });
      const observed = promise.then(resolved);
      vi.advanceTimersByTime(10);
      const segments = fillPin('1234', '5678');

      // Double click on Next: the second click lands on OK and is ignored.
      ok().click();
      ok().click();
      secondary().click();
      await Promise.resolve();
      expect(frame().hidden).toBe(false);
      expect(resolved).not.toHaveBeenCalled();
      // The actions move down; a second press landing on a row keeps the
      // default, whether it hits the row's radio (which covers the row) or
      // its label.
      radios()[1]!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }),
      );
      expect(radios().map((radio) => radio.checked)).toEqual([true, false]);
      radios()[1]!
        .closest('label')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }));
      expect(radios().map((radio) => radio.checked)).toEqual([true, false]);

      // Double click on Back: the second click lands on Cancel and is ignored.
      afterSwap();
      secondary().click();
      secondary().click();
      await Promise.resolve();
      expect(frame().hidden).toBe(true);
      expect(resolved).not.toHaveBeenCalled();

      // A held Enter (key repeat) neither moves on nor confirms.
      afterSwap();
      key(segments[1]!, 'Enter', { repeat: true });
      expect(frame().hidden).toBe(true);
      key(segments[1]!, 'Enter');
      expect(frame().hidden).toBe(false);
      key(radios()[0]!, 'Enter', { repeat: true });
      afterSwap();
      key(radios()[0]!, 'Enter', { repeat: true });
      await Promise.resolve();
      expect(resolved).not.toHaveBeenCalled();
      expect(onPrimaryActivation).not.toHaveBeenCalled();

      key(radios()[0]!, 'Enter');
      expect(await promise).toEqual({
        action: 'ok',
        inputValue: '12345678',
        choiceValue: 'keep',
      });
      await observed;
      expect(onPrimaryActivation).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(10);
    });

    it('traps focus on the checked option and the two actions while the choice page is shown', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'PIN',
        inputField: pinField,
        buttonText: 'Next',
        secondaryText: 'Cancel',
        choiceStep,
      });
      vi.advanceTimersByTime(10);
      const segments = fillPin('1234', '5678');
      for (const element of [...segments, ...radios()]) exposeToFocusTrap(element);
      ok().click();
      afterSwap();
      radios()[1]!.click();
      const tab = (shiftKey = false) => key(window, 'Tab', { shiftKey });

      ok().focus();
      expect(tab().defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(radios()[1]);
      expect(tab(true).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(ok());
      // Inside the cycle the browser moves focus natively; the trap stays out.
      radios()[1]!.focus();
      expect(tab().defaultPrevented).toBe(false);
      closeDialog();
      await promise;
      vi.advanceTimersByTime(10);
    });

    it('focuses the checked option after a pointer Next and leaves its ring to the input owner', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'PIN',
        inputField: pinField,
        buttonText: 'Next',
        secondaryText: 'Cancel',
        choiceStep,
      });
      vi.advanceTimersByTime(10);
      fillPin('1234', '5678');
      ok().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
      const list = frame().querySelector('.dialog-choice-list')!;
      expect(document.activeElement).toBe(radios()[0]);
      // No mark of its own: html[data-keyboard-navigation], written by
      // src/ui/hover-pointer.ts, decides whether the checked row shows a ring.
      expect([...list.classList]).toEqual(['dialog-choice-list']);
      key(radios()[0]!, 'ArrowDown');
      expect([...list.classList]).toEqual(['dialog-choice-list']);
      closeDialog();
      await promise;
      vi.advanceTimersByTime(10);
    });

    it('keeps the panel top edge still across page swaps where the viewport has room', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const panel = wrapInPanel();
      const overlay = document.getElementById('dialog-overlay')!;
      // A centred flex panel: page 1 is 300px tall, page 2 is 390px (451px in
      // the short viewport). The relative offset moves it from that centre.
      let viewportHeight = 844;
      let choiceHeight = 390;
      overlay.style.paddingTop = '24px';
      overlay.style.paddingBottom = '24px';
      Object.defineProperty(overlay, 'clientHeight', {
        get: () => viewportHeight,
        configurable: true,
      });
      const height = () => (frame().hidden ? 300 : choiceHeight);
      const offset = () => panel.style.getPropertyValue('--dialog-step-offset');
      Object.defineProperty(panel, 'offsetHeight', { get: height, configurable: true });
      Object.defineProperty(panel, 'offsetTop', {
        get: () => (viewportHeight - height()) / 2 + (parseFloat(offset()) || 0),
        configurable: true,
      });
      const promise = showDialog({
        title: 'PIN',
        inputField: pinField,
        buttonText: 'Next',
        secondaryText: 'Cancel',
        choiceStep,
      });
      vi.advanceTimersByTime(10);
      fillPin('1234', '5678');
      expect(panel.offsetTop).toBe(272);

      // Room below: page 2 keeps page 1's top edge (272), not its centre (227).
      ok().click();
      expect(offset()).toBe('45px');
      expect(panel.offsetTop).toBe(272);
      // Back: page 1 is centred at that edge again, with no offset.
      afterSwap();
      secondary().click();
      expect(offset()).toBe('');
      expect(panel.offsetTop).toBe(272);

      // A short viewport moves the panel up only as far as it must:
      // 568 - 24 - 451 = 93, so page 2 sits 35px below its centre (58.5).
      viewportHeight = 568;
      choiceHeight = 451;
      window.dispatchEvent(new Event('resize'));
      afterSwap();
      ok().click();
      expect(offset()).toBe('35px');
      expect(panel.offsetTop).toBeCloseTo(93.5, 5);
      expect(panel.offsetTop + height()).toBeLessThanOrEqual(568 - 24 + 0.5);

      // A resize re-centres the page, and closing leaves no offset behind.
      window.dispatchEvent(new Event('resize'));
      expect(offset()).toBe('');
      afterSwap();
      secondary().click();
      expect(offset()).toBe('');
      afterSwap();
      ok().click();
      expect(offset()).toBe('35px');
      closeDialog('secondary');
      await promise;
      expect(offset()).toBe('');
      vi.advanceTimersByTime(10);
    });

    it('tears the page down on close and abort so the next dialog has no choice', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const panel = wrapInPanel();
      const controller = new AbortController();
      const aborted = showDialog({
        title: 'PIN',
        inputField: pinField,
        buttonText: 'Next',
        choiceStep,
        signal: controller.signal,
      });
      vi.advanceTimersByTime(10);
      fillPin('1234', '5678');
      ok().click();
      expect(message().hidden).toBe(true);
      controller.abort();
      expect(await aborted).toMatchObject({ action: 'superseded', choiceValue: 'keep' });
      expect(document.querySelector('.dialog-choice-frame')).toBeNull();
      expect(document.getElementById('dialog-overlay')!.classList.contains('dialog-stepped')).toBe(
        false,
      );
      expect(message().hidden).toBe(false);
      expect(panel.getAttribute('aria-describedby')).toBe('dialog-message');
      vi.advanceTimersByTime(10);

      const plain = showDialog({ title: 'Plain', message: 'Plain message' });
      vi.advanceTimersByTime(10);
      expect(document.querySelector('.dialog-choice-frame')).toBeNull();
      expect(secondary().hidden).toBe(true);
      expect(message().textContent).toBe('Plain message');
      closeDialog('ok');
      const result = await plain;
      expect(result).toEqual({ action: 'ok', inputValue: undefined });
      expect('choiceValue' in result).toBe(false);
      vi.advanceTimersByTime(10);
    });

    it('checks the first option when the default is not offered and omits details cleanly', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        title: 'Choice',
        choiceStep: {
          ...choiceStep,
          defaultValue: 'missing',
          options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: () => 'B' },
          ],
        },
      });
      // Without an input, the first page's primary opens the choice page.
      ok().click();
      expect(radios().map((radio) => radio.checked)).toEqual([true, false]);
      expect(radios().every((radio) => !radio.hasAttribute('aria-describedby'))).toBe(true);
      expect(document.querySelectorAll('.dialog-choice-detail')).toHaveLength(0);
      expect(document.querySelectorAll('.dialog-choice-label')[1]?.textContent).toBe('B');
      closeDialog('secondary');
      expect(await promise).toEqual({
        action: 'secondary',
        inputValue: undefined,
        choiceValue: 'a',
      });
      vi.advanceTimersByTime(10);
    });

    it('styles the rows like the language list with the settings choice radius in either direction', () => {
      const block = (selector: string) => {
        const start = STYLE_SOURCE.indexOf(`\n  ${selector} {`);
        expect(start, selector).toBeGreaterThan(-1);
        return STYLE_SOURCE.slice(start, STYLE_SOURCE.indexOf('}', start));
      };
      expect(STYLE_SOURCE).not.toContain('.dialog-choice-legend');
      expect(STYLE_SOURCE).not.toContain('accent-color: var(--primary)');
      const surface = block('.dialog-choice-surface');
      expect(surface).toContain('border-radius: var(--radius-m)');
      expect(surface).toContain('justify-content: space-between');
      expect(surface).toContain('min-block-size: 52px');
      // Forced colors paint the transparent border, as on the language rows;
      // the 1px smaller padding keeps the row height.
      expect(surface).toContain('border: 1px solid transparent');
      expect(surface).toMatch(
        /padding-top: calc\(13px - var\(--dialog-squeeze\) \* 0\.04\);\s*padding-bottom: calc\(13px - var\(--dialog-squeeze\) \* 0\.04\);\s*padding-inline: 13px;/,
      );
      expect(block('.dialog-choice-radio:checked + .dialog-choice-surface')).toMatch(
        /background: var\(--surface-2\);[^}]*color: var\(--primary\);/s,
      );
      expect(
        block('.dialog-choice-radio:checked + .dialog-choice-surface .dialog-choice-check'),
      ).toContain('opacity: 1');
      // Its ring is for keyboard navigation only (src/ui/hover-pointer.ts).
      expect(STYLE_SOURCE).toMatch(
        /\n {2}:where\(html:not\(\[data-keyboard-navigation='off'\]\)\)\s+\.dialog-choice-radio:focus-visible\s+\+ \.dialog-choice-surface \{\s*outline: 2px solid var\(--primary\);/,
      );
      // The native radio stays focusable and announced but is not painted. It
      // covers the whole row, so touch exploration, the screen reader's focus
      // outline and scroll-into-view use the row's bounds, and taps hit it.
      const radio = block('.dialog-choice-radio');
      expect(radio).toContain('opacity: 0');
      expect(radio).not.toMatch(/display:\s*none|visibility:\s*hidden|pointer-events:\s*none/);
      expect(radio).toMatch(/top: 0;\s*left: 0;\s*width: 100%;\s*height: 100%;/);
      expect(radio).not.toMatch(/\b(?:inline|block)-size:\s*1px/);
      // A wrapped title, the step-2 question too, uses the row labels' line height.
      expect(block('.dialog-title')).toContain('line-height: 1.3');
      expect(block('#dialog-overlay.dialog-stepped .dialog-title')).not.toContain('line-height');
      // The panel keeps its top edge across page swaps through a relative
      // offset. At the edges of the screen it has none.
      expect(block('#dialog-overlay.dialog-stepped .dialog')).toMatch(
        /position: relative;\s*top: calc\(var\(--dialog-step-offset, 0px\) \* \(1 - var\(--dialog-dock-y\)\)\);/,
      );
      // Only the list scrolls in short landscape viewports; actions stay put.
      expect(block('.dialog-choice-list')).toContain('overflow-y: auto');
      expect(block('#dialog-overlay .dialog > .dialog-choice-frame')).toContain('flex-shrink: 1');
      // The language list's fades cover the choice list too.
      expect(STYLE_SOURCE).toMatch(/\.language-list-edge,\s*\.dialog-choice-edge \{/);
      expect(STYLE_SOURCE).toMatch(
        /\.dialog-choice-list\.can-scroll-down ~ \.dialog-choice-edge-bottom \{\s*opacity: 1;/,
      );
      // The radio's full-width stretch is the one direction-neutral physical
      // offset; everything else stays logical so RTL mirrors the rows.
      const choiceRules = STYLE_SOURCE.slice(
        STYLE_SOURCE.indexOf('.dialog-choice-frame {'),
        STYLE_SOURCE.indexOf('.dialog-choice-check svg {'),
      ).replace(radio, '');
      expect(choiceRules).not.toMatch(
        /(?:margin|padding|inset)-(?:left|right)|text-align: (?:left|right)|\b(?:left|right):/,
      );
      // Inline offsets and uneven inline shorthands compile to :is() fallbacks
      // that the Chromium 79 (legacy TV) build rejects.
      expect(choiceRules).not.toMatch(/inset-inline|(?:padding|margin)-inline:\s*\S+\s+\S+;/);
      // Forced colors fill and outline the chosen row with Highlight. Its copy
      // keeps the OS text colors on Chromium's Canvas text backplate, where
      // HighlightText would vanish; only the check mark takes HighlightText.
      const forced = STYLE_SOURCE.slice(
        STYLE_SOURCE.lastIndexOf('@media (forced-colors: active) {'),
      );
      expect(forced).toMatch(
        /\.dialog-choice-radio:checked \+ \.dialog-choice-surface \{\s*border-color: Highlight !important;\s*background: Highlight !important;\s*\}/,
      );
      expect(forced).toMatch(
        /\.dialog-choice-radio:checked \+ \.dialog-choice-surface \.dialog-choice-check \{\s*color: HighlightText !important;\s*\}/,
      );
      expect(forced).not.toContain('.dialog-choice-radio:checked + .dialog-choice-surface *');
    });

    it('lets Japanese and Chinese choice copy wrap between characters', () => {
      const anchor = STYLE_SOURCE.indexOf('html:lang(ja) .dialog-message');
      const rule = STYLE_SOURCE.slice(anchor, STYLE_SOURCE.indexOf('}', anchor));
      for (const lang of ['ja', 'zh-Hans', 'zh-Hant']) {
        expect(rule).toContain(`html:lang(${lang}) .dialog-choice-text`);
        expect(rule).toContain(`html:lang(${lang}) #dialog-overlay.dialog-stepped .dialog-title`);
      }
      // Korean keeps words whole in the choice copy and the stepped title.
      expect(STYLE_SOURCE).toMatch(
        /#dialog-overlay\.dialog-stepped \.dialog-title \{[^}]*word-break: keep-all;/,
      );
    });

    it('places a stepped dialog at once with reduced motion', () => {
      // The app-wide rule gives every property a 0.01ms transition there, and
      // dialog.ts would read the old place of the panel it just moved.
      expect(STYLE_SOURCE).toMatch(
        /@media \(prefers-reduced-motion: reduce\) \{(?:(?!\n {2}\}\n)[\s\S])*#dialog-overlay\.dialog-stepped \.dialog \{\s*transition: none;/,
      );
    });

    it('caps both pages of a stepped dialog at the room its overlay leaves', () => {
      // The padded overlay is what the screen's edges, its safe areas and an
      // open keyboard leave. e2e/safe-area-layout.test.ts checks the card on
      // real screens, e2e/window-fit.test.ts the window at their edges.
      expect(STYLE_SOURCE).toMatch(
        /\n {2}#dialog-overlay \.dialog,\n {2}#signaling-recovery-overlay \.dialog \{[^}]*max-height: 100%;\s*overflow-y: auto;/,
      );
      const start = STYLE_SOURCE.indexOf('\n  #dialog-overlay.dialog-stepped .dialog {');
      expect(start).toBeGreaterThan(-1);
      expect(STYLE_SOURCE.slice(start, STYLE_SOURCE.indexOf('}', start))).not.toContain('height');
    });
  });
});

describe('history Back on dialogs', () => {
  const ok = () => document.getElementById('btn-dialog-ok') as HTMLButtonElement;
  const secondary = () => document.getElementById('btn-dialog-secondary') as HTMLButtonElement;

  beforeEach(async () => {
    const { __resetModalStackForTests } = await import('../dom.ts');
    __resetModalStackForTests();
  });

  it('closes a confirmation as a cancel without running the activation hook', async () => {
    const { offerBackToTopWindow } = await import('../dom.ts');
    const { showDialog } = await import('../dialog.ts');
    const onPrimaryActivation = vi.fn();
    const promise = showDialog({
      title: 'Leave?',
      buttonText: 'Leave',
      secondaryText: 'Stay',
      onPrimaryActivation,
    });
    vi.advanceTimersByTime(10);

    expect(offerBackToTopWindow().handled).toBe(true);

    expect(await promise).toMatchObject({ action: 'back' });
    expect(onPrimaryActivation).not.toHaveBeenCalled();
    expect(document.getElementById('dialog-overlay')!.classList.contains('show')).toBe(false);
    vi.advanceTimersByTime(10);
  });

  it('closes a one-button notice as a cancel, as Escape does', async () => {
    const { offerBackToTopWindow } = await import('../dom.ts');
    const { showDialog } = await import('../dialog.ts');
    const promise = showDialog({ title: 'Notice', message: 'Read me' });
    vi.advanceTimersByTime(10);

    expect(offerBackToTopWindow().handled).toBe(true);
    expect(await promise).toMatchObject({ action: 'back' });
    vi.advanceTimersByTime(10);
  });

  it('keeps a dialog whose tap is required and still uses the Back', async () => {
    const { offerBackToTopWindow } = await import('../dom.ts');
    const { showDialog, closeDialog } = await import('../dialog.ts');
    let resolved = false;
    const promise = showDialog({ title: 'Tap to resume', closeOnBack: false });
    const observed = promise.then(() => {
      resolved = true;
    });
    vi.advanceTimersByTime(10);

    expect(offerBackToTopWindow().handled).toBe(true);
    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(document.getElementById('dialog-overlay')!.classList.contains('show')).toBe(true);

    closeDialog('ok');
    vi.advanceTimersByTime(10);
    await observed;
  });

  it('steps back from the choice page first, then closes with the input kept', async () => {
    const { offerBackToTopWindow } = await import('../dom.ts');
    const { showDialog } = await import('../dialog.ts');
    const promise = showDialog({
      title: 'PIN',
      inputField: {
        maxLength: 8,
        splitEvery: 4,
        inputMode: 'numeric',
        validator: (value: string) => (value.length === 8 ? null : 'invalid PIN'),
      },
      buttonText: 'Next',
      secondaryText: 'Cancel',
      choiceStep: {
        title: 'Who stays?',
        name: 'back-membership',
        defaultValue: 'keep',
        options: [
          { value: 'keep', label: 'Keep everyone' },
          { value: 'reenter', label: 'Everyone rejoins' },
        ],
        buttonText: 'OK',
        backText: 'Back',
      },
    });
    vi.advanceTimersByTime(10);
    const segments = [...document.querySelectorAll<HTMLInputElement>('.dialog-input-segment')];
    segments[0]!.value = '1234';
    segments[1]!.value = '5678';
    ok().click();
    const frame = document.querySelector<HTMLElement>('.dialog-choice-frame')!;
    expect(frame.hidden).toBe(false);
    expect(secondary().textContent).toBe('Back');

    expect(offerBackToTopWindow().handled).toBe(true);
    expect(frame.hidden).toBe(true);
    expect(secondary().textContent).toBe('Cancel');

    expect(offerBackToTopWindow().handled).toBe(true);
    expect(await promise).toMatchObject({ action: 'back', inputValue: '12345678' });
    vi.advanceTimersByTime(10);
  });
});

describe('danger tone on the primary action', () => {
  // Owner decision (2026-10-29, items 9 and 12): a primary action that
  // leaves the session takes the account deletion's danger look. Only its
  // colors change; position, label and the initial focus stay.
  const primary = () => document.getElementById('btn-dialog-ok') as HTMLButtonElement;
  const secondary = () => document.getElementById('btn-dialog-secondary') as HTMLButtonElement;

  // A failed assertion must not leave a dialog open or queued for the next test.
  afterEach(async () => {
    const { closeDialog } = await import('../dialog.ts');
    for (let index = 0; index < 3; index += 1) {
      closeDialog('superseded');
      vi.advanceTimersByTime(10);
    }
  });

  it('marks the primary action danger while the dialog is open, and only that dialog', async () => {
    const { showDialog, closeDialog } = await import('../dialog.ts');
    const leave = showDialog({
      title: 'Leave Session',
      buttonText: 'Leave',
      secondaryText: 'Stay',
      tone: 'danger',
    });
    const next = showDialog({ title: 'Next', buttonText: 'OK', secondaryText: 'Cancel' });
    vi.advanceTimersByTime(10);

    expect(primary().classList.contains('dialog-danger')).toBe(true);
    expect(secondary().classList.contains('dialog-danger')).toBe(false);
    // The exit keeps the first focus.
    expect(document.activeElement).toBe(secondary());

    closeDialog('ok');
    await expect(leave).resolves.toMatchObject({ action: 'ok' });
    expect(primary().classList.contains('dialog-danger')).toBe(false);
    vi.advanceTimersByTime(10);
    expect(document.getElementById('dialog-title')?.textContent).toBe('Next');
    expect(primary().classList.contains('dialog-danger')).toBe(false);
    closeDialog('secondary');
    await expect(next).resolves.toMatchObject({ action: 'secondary' });
  });

  it('keeps the primary action blue without a tone', async () => {
    const { showDialog, closeDialog } = await import('../dialog.ts');
    const promise = showDialog({ title: 'Plain', buttonText: 'OK', secondaryText: 'Cancel' });
    vi.advanceTimersByTime(10);
    expect(primary().classList.contains('dialog-danger')).toBe(false);
    closeDialog('secondary');
    await promise;
  });

  it('has the tone on the primary action before the overlay shows', async () => {
    // Showing the overlay makes a focused main-app button inert, and the
    // focus move computes the newly shown primary action's style. A tone
    // added after that starts the background transition from the blue
    // primary, so Leave flashes blue for about 180 ms. Read the primary
    // action's class at the moment the overlay gains `show`, from one
    // observer's records in mutation order.
    const { showDialog, closeDialog } = await import('../dialog.ts');
    const overlay = document.getElementById('dialog-overlay')!;
    const toneAtShow = async (open: () => Promise<unknown>, action: string) => {
      const observer = new MutationObserver(() => {});
      for (const target of [overlay, primary()]) {
        observer.observe(target, {
          attributes: true,
          attributeFilter: ['class'],
          attributeOldValue: true,
        });
      }
      const result = open();
      vi.advanceTimersByTime(10);
      const records = observer.takeRecords();
      observer.disconnect();
      // A record holds the class before its change; the class after it is
      // the next record's old value for that element, or the current class.
      const classAfter = (index: number) => {
        const target = records[index]!.target as Element;
        const next = records.slice(index + 1).find((record) => record.target === target);
        return next ? (next.oldValue ?? '') : target.getAttribute('class') || '';
      };
      const classBefore = (target: Element) => {
        const first = records.find((record) => record.target === target);
        return first ? (first.oldValue ?? '') : target.getAttribute('class') || '';
      };
      const classes = new Map<Node, string>([
        [overlay, classBefore(overlay)],
        [primary(), classBefore(primary())],
      ]);
      const seen: boolean[] = [];
      records.forEach((record, index) => {
        const had = /\bshow\b/.test(classes.get(overlay) ?? '');
        classes.set(record.target, classAfter(index));
        if (record.target === overlay && !had && /\bshow\b/.test(classes.get(overlay) ?? '')) {
          seen.push(/\bdialog-danger\b/.test(classes.get(primary()) ?? ''));
        }
      });
      closeDialog(action);
      await result;
      vi.advanceTimersByTime(10);
      return seen;
    };

    const leave = () =>
      showDialog({
        title: 'Leave Session',
        buttonText: 'Leave',
        secondaryText: 'Stay',
        tone: 'danger',
      });
    const plain = () => showDialog({ title: 'Plain', buttonText: 'OK', secondaryText: 'Cancel' });

    expect(await toneAtShow(leave, 'ok')).toEqual([true]);
    // The tone leaves with its dialog, so the next plain dialog shows blue.
    expect(await toneAtShow(plain, 'secondary')).toEqual([false]);
    expect(await toneAtShow(leave, 'secondary')).toEqual([true]);
    expect(primary().classList.contains('dialog-danger')).toBe(false);
  });
});

describe('link action under the pair', () => {
  const overlay = () => document.getElementById('dialog-overlay')!;
  const secondary = () => document.getElementById('btn-dialog-secondary') as HTMLButtonElement;
  const link = () => document.getElementById('btn-dialog-link') as HTMLButtonElement;
  const press = (target: HTMLElement, key: string, shiftKey = false) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }),
    );

  it('keeps a hidden text action after the pair in the common dialog markup', () => {
    // Owner decision 2026-10-28: a third action is a small text link under
    // the [exit | primary] pair, like the language dialog's translate link.
    const parsed = new DOMParser().parseFromString(INDEX_SOURCE, 'text/html');
    const button = parsed.getElementById('btn-dialog-link');
    const actions = parsed.getElementById('btn-dialog-ok')?.parentElement;
    expect(button?.tagName).toBe('BUTTON');
    expect(button?.getAttribute('type')).toBe('button');
    expect(button?.classList.contains('dialog-link-action')).toBe(true);
    expect(button?.hasAttribute('hidden')).toBe(true);
    expect(button?.hasAttribute('data-i18n')).toBe(false);
    expect(button?.closest('#dialog-overlay')).not.toBeNull();
    expect(button?.previousElementSibling).toBe(actions);
    expect(STYLE_SOURCE).toMatch(
      /#dialog-overlay\.dialog-with-link:not\(\.is-attached\) \.dialog-actions\s*\{[^}]*padding-bottom:\s*var\(--dialog-home-bar\);/s,
    );
    expect(STYLE_SOURCE).toMatch(/\.dialog-link-action\s*\{[^}]*font-size:\s*12px;/s);
    expect(STYLE_SOURCE).toMatch(/\.dialog-link-action\s*\{[^}]*text-decoration:\s*underline;/s);
  });

  it.each(['click', 'Enter'])(
    'shows the link under the pair and runs only its hook inside the %s gesture',
    async (gesture) => {
      const { showDialog } = await import('../dialog.ts');
      const order: string[] = [];
      const onPrimaryActivation = vi.fn();
      const promise = showDialog({
        title: 'Choose an account',
        buttonText: 'Continue',
        secondaryText: 'Cancel',
        linkText: 'Another account',
        onPrimaryActivation,
        onLinkActivation: () => order.push('activation'),
      }).then((result) => {
        order.push(`resolved:${result.action}`);
      });
      vi.advanceTimersByTime(10);
      expect(link().hidden).toBe(false);
      expect(link().textContent).toBe('Another account');
      expect(overlay().classList.contains('dialog-with-link')).toBe(true);
      expect(secondary().hidden).toBe(false);

      if (gesture === 'click') link().click();
      else {
        link().focus();
        press(link(), 'Enter');
      }
      expect(order).toEqual(['activation']);
      await promise;
      expect(order).toEqual(['activation', 'resolved:link']);
      expect(onPrimaryActivation).not.toHaveBeenCalled();
      expect(link().hidden).toBe(true);
      expect(overlay().classList.contains('dialog-with-link')).toBe(false);
    },
  );

  it('still resolves the link when its browser activation hook fails', async () => {
    const { showDialog } = await import('../dialog.ts');
    const promise = showDialog({
      secondaryText: 'Cancel',
      linkText: 'Another account',
      onLinkActivation: () => {
        throw new Error('Popup blocked');
      },
    });
    link().click();
    await expect(promise).resolves.toEqual({ action: 'link' });
  });

  describe('with work of its own', () => {
    const ok = () => document.getElementById('btn-dialog-ok') as HTMLButtonElement;
    const hint = () => document.getElementById('dialog-input-hint')!;
    const field = () => document.querySelector<HTMLElement>('.dialog-input')!;
    const locked = () => [ok().disabled, secondary().disabled, link().disabled];

    /** A dialog with a field whose link signs out, as for an account without a nickname. */
    async function open(
      linkSubmit: () => Promise<boolean>,
      submit: (value: string) => Promise<string | null> = async () => null,
      signal?: AbortSignal,
    ) {
      const { __resetModalStackForTests } = await import('../dom.ts');
      const { showDialog } = await import('../dialog.ts');
      __resetModalStackForTests();
      const promise = showDialog({
        title: 'Nickname',
        secondaryText: 'Later',
        linkText: 'Sign out',
        linkSubmit,
        inputField: {
          defaultValue: 'Studio3',
          hint: 'Use up to 12 characters',
          validator: () => null,
          submit,
        },
        signal,
      });
      vi.advanceTimersByTime(10);
      // jsdom does not focus an editable element by itself.
      field().tabIndex = 0;
      return promise;
    }

    it('stays open and locked while it runs, and unlocks for another try', async () => {
      const { offerBackToTopWindow } = await import('../dom.ts');
      const answers: ((finished: boolean) => void)[] = [];
      const linkSubmit = vi.fn(() => new Promise<boolean>((resolve) => answers.push(resolve)));
      const submit = vi.fn(async () => null);
      const closed = vi.fn();
      const promise = open(linkSubmit, submit);
      promise.then(closed, closed);
      await vi.advanceTimersByTimeAsync(0);

      link().focus();
      link().click();
      expect(hint().textContent).toBe('common.wait');
      expect(locked()).toEqual([true, true, true]);
      expect(link().getAttribute('aria-busy')).toBe('true');
      expect(ok().hasAttribute('aria-busy')).toBe(false);
      // Nothing saves the name, repeats the work or closes the dialog now. A
      // browser can leave the focus on the button it just disabled.
      link().click();
      press(link(), 'Enter');
      ok().click();
      secondary().click();
      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(offerBackToTopWindow().handled).toBe(true);
      expect(linkSubmit).toHaveBeenCalledOnce();
      expect(submit).not.toHaveBeenCalled();

      answers[0]!(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(closed).not.toHaveBeenCalled();
      expect(locked()).toEqual([false, false, false]);
      expect(link().hasAttribute('aria-busy')).toBe(false);
      expect(hint().textContent).toBe('Use up to 12 characters');
      expect(hint().classList.contains('error')).toBe(false);
      expect(field().textContent).toBe('Studio3');
      expect(document.activeElement).toBe(link());

      link().click();
      answers[1]!(true);
      await expect(promise).resolves.toEqual({ action: 'link', inputValue: 'Studio3' });
      expect(overlay().classList.contains('show')).toBe(false);
      expect(locked()).toEqual([false, false, false]);
    });

    it('leaves the caret in the field that still has the focus', async () => {
      const { closeDialog } = await import('../dialog.ts');
      const promise = open(async () => false);
      await vi.advanceTimersByTimeAsync(0);
      field().focus();
      link().click();
      await vi.advanceTimersByTimeAsync(0);
      expect(link().disabled).toBe(false);
      expect(document.activeElement).toBe(field());
      closeDialog('close');
      await promise;
    });

    it('leaves the caret in the field that got the focus while it ran', async () => {
      const { closeDialog } = await import('../dialog.ts');
      let answer!: (finished: boolean) => void;
      const linkSubmit = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
      const promise = open(linkSubmit);
      await vi.advanceTimersByTimeAsync(0);
      link().focus();
      link().click();
      field().focus();
      answer(false);
      await vi.advanceTimersByTimeAsync(0);
      // The next Enter is for the name, not for a second sign-out.
      expect(document.activeElement).toBe(field());
      expect(linkSubmit).toHaveBeenCalledOnce();
      closeDialog('close');
      await promise;
    });

    it('takes back a refusal the field showed before', async () => {
      const { closeDialog } = await import('../dialog.ts');
      const promise = open(
        async () => false,
        async () => 'That nickname is already in use',
      );
      await vi.advanceTimersByTimeAsync(0);
      ok().click();
      await vi.advanceTimersByTimeAsync(0);
      expect(hint().classList.contains('error')).toBe(true);
      link().click();
      await vi.advanceTimersByTimeAsync(0);
      expect(hint().textContent).toBe('Use up to 12 characters');
      expect(hint().classList.contains('error')).toBe(false);
      expect(field().getAttribute('aria-invalid')).toBe('false');
      closeDialog('close');
      await promise;
    });

    it('cannot be pressed while the typed value is saved', async () => {
      let answer!: (refusal: string | null) => void;
      const linkSubmit = vi.fn(async () => true);
      const promise = open(linkSubmit, () => new Promise((resolve) => (answer = resolve)));
      await vi.advanceTimersByTimeAsync(0);
      ok().click();
      expect(locked()).toEqual([true, true, true]);
      link().click();
      link().focus();
      press(link(), 'Enter');
      expect(linkSubmit).not.toHaveBeenCalled();
      expect(overlay().classList.contains('show')).toBe(true);
      answer(null);
      await expect(promise).resolves.toMatchObject({ action: 'ok' });
      expect(locked()).toEqual([false, false, false]);
    });

    it('closes once when its own work aborts the signal, and leaves the next dialog alone', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const controller = new AbortController();
      let answer!: (finished: boolean) => void;
      const first = open(
        () => {
          controller.abort();
          return new Promise((resolve) => (answer = resolve));
        },
        async () => null,
        controller.signal,
      );
      await vi.advanceTimersByTimeAsync(0);
      link().click();
      await expect(first).resolves.toMatchObject({ action: 'superseded' });

      const next = showDialog({ message: 'Next', secondaryText: 'Cancel' });
      vi.advanceTimersByTime(10);
      expect(locked()).toEqual([false, false, false]);
      answer(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(overlay().classList.contains('show')).toBe(true);
      closeDialog('close');
      await expect(next).resolves.toEqual({ action: 'close' });
    });

    it('works in a dialog without a field and leaves the next one usable', async () => {
      const { showDialog, closeDialog } = await import('../dialog.ts');
      const promise = showDialog({
        secondaryText: 'Cancel',
        linkText: 'Sign out',
        linkSubmit: async () => true,
      });
      vi.advanceTimersByTime(10);
      link().click();
      expect(locked()).toEqual([true, true, true]);
      await expect(promise).resolves.toEqual({ action: 'link' });

      const next = showDialog({ secondaryText: 'Cancel', linkText: 'Another account' });
      vi.advanceTimersByTime(10);
      expect(locked()).toEqual([false, false, false]);
      expect(link().hasAttribute('aria-busy')).toBe(false);
      closeDialog('close');
      await next;
    });

    it('closes rather than keeping a person in a locked dialog when it breaks', async () => {
      const promise = open(async () => {
        throw new Error('Unexpected');
      });
      await vi.advanceTimersByTimeAsync(0);
      link().click();
      await expect(promise).resolves.toMatchObject({ action: 'close' });
      expect(locked()).toEqual([false, false, false]);
    });
  });

  it('cycles Tab from the link back to the exit and Shift+Tab from the exit to the link', async () => {
    const { showDialog, closeDialog } = await import('../dialog.ts');
    const promise = showDialog({
      title: 'Choose an account',
      buttonText: 'Continue',
      secondaryText: 'Cancel',
      linkText: 'Another account',
    });
    vi.advanceTimersByTime(10);

    link().focus();
    press(link(), 'Tab');
    expect(document.activeElement).toBe(secondary());
    press(secondary(), 'Tab', true);
    expect(document.activeElement).toBe(link());

    closeDialog('secondary');
    await expect(promise).resolves.toEqual({ action: 'secondary' });
  });

  it('closes on Back as a cancel without running the link hook', async () => {
    const { __resetModalStackForTests, offerBackToTopWindow } = await import('../dom.ts');
    const { showDialog } = await import('../dialog.ts');
    __resetModalStackForTests();
    const onLinkActivation = vi.fn();
    const promise = showDialog({
      secondaryText: 'Cancel',
      linkText: 'Another account',
      onLinkActivation,
    });
    vi.advanceTimersByTime(10);

    expect(offerBackToTopWindow().handled).toBe(true);
    await expect(promise).resolves.toMatchObject({ action: 'back' });
    expect(onLinkActivation).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10);
  });

  it('hides the link for the next dialog that has none', async () => {
    const { showDialog, closeDialog } = await import('../dialog.ts');
    const first = showDialog({ secondaryText: 'Cancel', linkText: 'Another account' });
    const next = showDialog({ title: 'Next', secondaryText: 'Keep editing' });
    expect(link().hidden).toBe(false);

    closeDialog('ok');
    await first;
    vi.advanceTimersByTime(10);
    expect(document.getElementById('dialog-title')?.textContent).toBe('Next');
    expect(link().hidden).toBe(true);
    expect(overlay().classList.contains('dialog-with-link')).toBe(false);
    closeDialog('secondary');
    await expect(next).resolves.toEqual({ action: 'secondary' });
  });
});

describe('exit', () => {
  // As in css/style.css, only the closing class starts the exit. jsdom
  // computes animation longhands from a stylesheet and runs no animation, so
  // each test ends the exit with its animationend or the fallback timer.
  let exitStyle: HTMLStyleElement;
  const overlay = () => document.getElementById('dialog-overlay')!;
  const panel = () => overlay().querySelector<HTMLElement>('[role="dialog"]')!;
  const message = () => document.getElementById('dialog-message')!;
  const ok = () => document.getElementById('btn-dialog-ok') as HTMLButtonElement;
  const secondary = () => document.getElementById('btn-dialog-secondary') as HTMLButtonElement;
  const link = () => document.getElementById('btn-dialog-link') as HTMLButtonElement;
  const title = () => document.getElementById('dialog-title')!.textContent;
  const closing = () => overlay().classList.contains('is-closing');
  const endExit = () => {
    const event = new Event('animationend');
    Object.defineProperty(event, 'animationName', { value: 'dialogBackdropOut' });
    overlay().dispatchEvent(event);
  };
  const flushMicrotasks = async () => {
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
  };

  beforeEach(() => {
    exitStyle = document.createElement('style');
    exitStyle.textContent =
      '#dialog-overlay.is-closing { animation-name: dialogBackdropOut; animation-duration: 0.22s; }';
    document.head.appendChild(exitStyle);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    }));
    // The markup's panel, which the stepped page and the reading layout use.
    const wrapper = document.createElement('div');
    wrapper.setAttribute('role', 'dialog');
    wrapper.setAttribute('aria-describedby', 'dialog-message');
    wrapper.append(...overlay().childNodes);
    overlay().appendChild(wrapper);
  });

  // An exit or a dialog a failed assertion left behind must not hold the
  // queue for the next test.
  afterEach(async () => {
    const { __resetModalStackForTests } = await import('../dom.ts');
    const { closeDialog } = await import('../dialog.ts');
    for (let index = 0; index < 3; index += 1) {
      __resetModalStackForTests();
      closeDialog('superseded');
      __resetModalStackForTests();
      vi.advanceTimersByTime(10);
    }
    exitStyle.remove();
    vi.unstubAllGlobals();
  });

  it('ends the behaviour at close and keeps the look the user saw until the exit settles', async () => {
    const { showDialog } = await import('../dialog.ts');
    const launcher = document.createElement('button');
    document.body.appendChild(launcher);
    launcher.focus();
    const promise = showDialog({
      message: 'Long notice',
      contentLayout: 'reading',
      messageDirection: 'auto',
      tone: 'danger',
      buttonText: 'Leave',
      secondaryText: 'Stay',
      linkText: 'Details',
    });
    vi.advanceTimersByTime(10);
    expect(message().getAttribute('tabindex')).toBe('0');

    ok().click();
    await expect(promise).resolves.toEqual({ action: 'ok' });

    // Closed for the page at once: focus, Tab, the stack and assistive
    // technology no longer see it.
    expect(overlay().classList.contains('show')).toBe(false);
    expect(closing()).toBe(true);
    expect(overlay().getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement).toBe(launcher);
    expect(message().hasAttribute('tabindex')).toBe(false);
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    window.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(launcher);

    // Still the dialog the user closed while it leaves.
    expect(ok().classList.contains('dialog-danger')).toBe(true);
    expect(overlay().classList.contains('dialog-reading')).toBe(true);
    expect(overlay().classList.contains('dialog-with-link')).toBe(true);
    expect(link().hidden).toBe(false);
    expect(message().getAttribute('dir')).toBe('auto');
    expect(overlay().classList.contains('dialog-copy-scroll')).toBe(true);

    endExit();
    expect(closing()).toBe(false);
    expect(ok().classList.contains('dialog-danger')).toBe(false);
    expect(overlay().classList.contains('dialog-reading')).toBe(false);
    expect(overlay().classList.contains('dialog-with-link')).toBe(false);
    expect(link().hidden).toBe(true);
    expect(message().hasAttribute('dir')).toBe(false);
    expect(overlay().classList.contains('dialog-copy-scroll')).toBe(false);
  });

  it('leaves a stepped dialog on its choice page and returns the choice', async () => {
    const { showDialog } = await import('../dialog.ts');
    const promise = showDialog({
      title: 'Set room password',
      inputField: { maxLength: 8, splitEvery: 4, inputMode: 'numeric' },
      buttonText: 'Next',
      secondaryText: 'Cancel',
      choiceStep: {
        title: 'What should happen to current participants?',
        name: 'exit-membership',
        defaultValue: 'keep',
        options: [
          { value: 'keep', label: 'Keep everyone' },
          { value: 'reenter', label: 'Everyone rejoins' },
        ],
        buttonText: 'OK',
        backText: 'Back',
      },
    });
    vi.advanceTimersByTime(10);
    const segments = [...document.querySelectorAll<HTMLInputElement>('.dialog-input-segment')];
    segments[0]!.value = '4829';
    segments[1]!.value = '1300';
    ok().click();
    vi.advanceTimersByTime(500);
    const frame = document.querySelector<HTMLElement>('.dialog-choice-frame')!;
    expect(frame.hidden).toBe(false);
    document.querySelectorAll<HTMLInputElement>('.dialog-choice-radio')[1]!.click();

    ok().click();
    await expect(promise).resolves.toEqual({
      action: 'ok',
      inputValue: '48291300',
      choiceValue: 'reenter',
    });

    // The exit shows the choice page the person answered, not page 1.
    expect(closing()).toBe(true);
    expect(frame.isConnected).toBe(true);
    expect(frame.hidden).toBe(false);
    expect(message().hidden).toBe(true);
    expect(overlay().classList.contains('dialog-stepped')).toBe(true);
    expect(title()).toBe('What should happen to current participants?');
    expect(panel().hasAttribute('aria-describedby')).toBe(false);

    endExit();
    expect(frame.isConnected).toBe(false);
    expect(message().hidden).toBe(false);
    expect(overlay().classList.contains('dialog-stepped')).toBe(false);
    expect(panel().getAttribute('aria-describedby')).toBe('dialog-message');
  });

  it('opens a queued dialog only after the exit, so it enters in full', async () => {
    const { showDialog } = await import('../dialog.ts');
    const first = showDialog({ title: 'First', secondaryText: 'Cancel' });
    const second = showDialog({ title: 'Second', secondaryText: 'Cancel' });
    vi.advanceTimersByTime(10);

    secondary().click();
    await expect(first).resolves.toEqual({ action: 'secondary' });
    vi.advanceTimersByTime(100);
    expect(closing()).toBe(true);
    expect(overlay().classList.contains('show')).toBe(false);
    expect(title()).toBe('First');

    endExit();
    // The overlay is hidden before the next dialog shows in it.
    expect(closing()).toBe(false);
    expect(overlay().classList.contains('show')).toBe(false);
    vi.advanceTimersByTime(10);
    expect(overlay().classList.contains('show')).toBe(true);
    expect(title()).toBe('Second');

    secondary().click();
    await expect(second).resolves.toEqual({ action: 'secondary' });
    endExit();
  });

  it('opens a dialog chained on the result after the exit, at its deadline at the latest', async () => {
    const { showDialog } = await import('../dialog.ts');
    const chained = showDialog({ title: 'Nickname', secondaryText: 'Cancel' }).then(() =>
      showDialog({ title: 'Nickname taken', secondaryText: 'Cancel' }),
    );
    vi.advanceTimersByTime(10);

    secondary().click();
    await flushMicrotasks();
    // The second dialog waits in the queue while the first one leaves.
    expect(title()).toBe('Nickname');
    expect(closing()).toBe(true);
    await vi.advanceTimersByTimeAsync(319);
    expect(overlay().classList.contains('show')).toBe(false);

    // No animationend came: the exit settles at 220 + 100 ms.
    await vi.advanceTimersByTimeAsync(1);
    expect(closing()).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(overlay().classList.contains('show')).toBe(true);
    expect(title()).toBe('Nickname taken');

    secondary().click();
    await expect(chained).resolves.toEqual({ action: 'secondary' });
    endExit();
  });

  it('holds the closing surfaces Back waits for until a Back close has left', async () => {
    const { __resetModalStackForTests, offerBackToTopWindow } = await import('../dom.ts');
    const { showDialog } = await import('../dialog.ts');
    __resetModalStackForTests();
    const promise = showDialog({ title: 'Leave?', buttonText: 'Leave', secondaryText: 'Stay' });
    vi.advanceTimersByTime(10);

    const result = offerBackToTopWindow();
    expect(result.handled).toBe(true);
    await expect(promise).resolves.toEqual({ action: 'back' });
    const settled = vi.fn();
    const observed = result.settled.then(settled);
    await flushMicrotasks();
    expect(settled).not.toHaveBeenCalled();
    expect(closing()).toBe(true);

    endExit();
    await observed;
    expect(settled).toHaveBeenCalledOnce();
  });

  it('stays where the open keyboard put it until its exit settles', async () => {
    const { showDialog } = await import('../dialog.ts');
    const root = document.documentElement;
    exitStyle.textContent += `
      #dialog-overlay { --dialog-home-bar: 34px; }
      .keyboard-open #dialog-overlay { padding-top: 12px; padding-bottom: 356px; }
      .keyboard-open #dialog-overlay { --dialog-home-bar: 0px; }
      .keyboard-open #dialog-overlay [role='dialog'] { height: 260px; }
    `;
    root.classList.add('keyboard-open');
    const promise = showDialog({ title: 'PIN' });
    vi.advanceTimersByTime(10);

    ok().click();
    await promise;
    // Focus has left the field, so the keyboard's room is given back at once.
    root.classList.remove('keyboard-open');

    expect(closing()).toBe(true);
    expect(getComputedStyle(overlay()).paddingTop).toBe('12px');
    expect(getComputedStyle(overlay()).paddingBottom).toBe('356px');
    expect(getComputedStyle(overlay()).getPropertyValue('--dialog-home-bar')).toBe('0px');
    expect(getComputedStyle(panel()).height).toBe('260px');
    endExit();
    expect(overlay().style.cssText).toBe('');
    expect(panel().style.cssText).toBe('');
  });

  it('closes at once, as before, when reduced motion leaves no exit to play', async () => {
    const { showDialog } = await import('../dialog.ts');
    exitStyle.textContent =
      '#dialog-overlay.is-closing { animation-name: none; animation-duration: 0.01ms; }';
    const first = showDialog({ title: 'Leave?', buttonText: 'Leave', tone: 'danger' });
    const second = showDialog({ title: 'Next' });
    vi.advanceTimersByTime(10);

    ok().click();
    await expect(first).resolves.toEqual({ action: 'ok' });
    expect(closing()).toBe(false);
    expect(overlay().classList.contains('show')).toBe(false);
    expect(ok().classList.contains('dialog-danger')).toBe(false);
    vi.advanceTimersByTime(10);
    expect(title()).toBe('Next');
    ok().click();
    await expect(second).resolves.toEqual({ action: 'ok' });
  });

  it('closes at once while its entrance still plays, and the queue goes on', async () => {
    const { showDialog } = await import('../dialog.ts');
    const first = showDialog({
      title: 'Leave?',
      buttonText: 'Leave',
      secondaryText: 'Stay',
      tone: 'danger',
      linkText: 'Details',
    });
    const second = showDialog({ title: 'Next', secondaryText: 'Cancel' });
    vi.advanceTimersByTime(10);
    // The overlay's entrance as a browser lists it a moment after the open.
    Object.defineProperty(overlay(), 'getAnimations', {
      configurable: true,
      value: () => [{ animationName: 'dialogBackdropIn', playState: 'running', pending: false }],
    });

    ok().click();
    await expect(first).resolves.toEqual({ action: 'ok' });
    Reflect.deleteProperty(overlay(), 'getAnimations');

    // No exit: it is hidden and its look is undone at once, as before.
    expect(closing()).toBe(false);
    expect(overlay().classList.contains('show')).toBe(false);
    expect(ok().classList.contains('dialog-danger')).toBe(false);
    expect(overlay().classList.contains('dialog-with-link')).toBe(false);
    expect(link().hidden).toBe(true);
    vi.advanceTimersByTime(10);
    expect(overlay().classList.contains('show')).toBe(true);
    expect(title()).toBe('Next');

    // A dialog whose entrance has ended plays its exit as before.
    secondary().click();
    await expect(second).resolves.toEqual({ action: 'secondary' });
    expect(closing()).toBe(true);
    endExit();
    expect(closing()).toBe(false);
  });

  it('opens with no closing state left on the overlay', async () => {
    const { showDialog } = await import('../dialog.ts');
    // A closing class no exit tracks, as a close interrupted before its exit.
    overlay().classList.add('is-closing');
    const promise = showDialog({ title: 'Fresh' });
    expect(overlay().classList.contains('show')).toBe(true);
    expect(closing()).toBe(false);
    ok().click();
    await expect(promise).resolves.toEqual({ action: 'ok' });
    endExit();
  });
});
