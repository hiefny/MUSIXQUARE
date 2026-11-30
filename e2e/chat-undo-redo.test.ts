/**
 * E2E: undo and redo after the app empties an editor (a chat send, the clear
 * button, a local command) or replaces its text (a command autocomplete).
 *
 * The app makes those edits through the browser's editing commands, so the
 * undo history only holds states the editor really had: undo after a send
 * brings the sent text back, redo empties it again, and redo does not replay
 * text the app removed. Before App 9.0.849 these edits went around the editing
 * commands, and redo put detached text back: a sent 'hello' came back as
 * 'hellohello', and sent text stacked past the 500 limit. One browser path is
 * left: an undo pressed while the composer cannot be edited (muted, or inert
 * behind a dialog) is used up without changing it, and a later redo applies
 * on top of the text. The send still cuts at 500.
 *
 * The manual sync value redraws its own text, so it takes no undo or redo at
 * all (a put-back value merged with the redrawn one into another offset).
 *
 * jsdom has no undo history, so this runs in real engines: the Chromium
 * project (desktop, and a phone viewport for the chat sheet) and the WebKit
 * lane (playwright.webkit.config.ts). Real iOS and Android keyboards still
 * need devices. Synthetic text only.
 */
import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { MAX_MSG_LENGTH } from '../src/core/constants.ts';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { getPageErrors, trackPageErrors } from './helpers/context-factory.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import { setupHostAndStart } from './helpers/setup-flow.ts';
import { openChatDrawer, readState } from './helpers/wait.ts';

const UNDO = 'ControlOrMeta+Z';
const REDO_CANDIDATES = ['ControlOrMeta+Shift+Z', 'ControlOrMeta+Y'] as const;
/** Past the composer's 500 ms guard against sending the same text twice. */
const SAME_TEXT_GUARD_MS = 550;

interface UndoProbe {
  sent: string[];
  /** Every length the composer's text had, after each change to it. */
  lengths: number[];
  /** Every text the composer had, after each change to it (repeats dropped). */
  texts: string[];
  focus: string[];
  /** The composer's text each time the #chat-ime-dummy hand-off took focus. */
  textAtDummyFocus: string[];
}

interface UndoProbeWindow extends Window {
  __chatUndoProbe?: UndoProbe;
  __MUSIXQUARE_BUS__?: { on(event: string, handler: (frame: unknown) => void): void };
}

/**
 * The key chord that redoes in this engine, measured on a bare contenteditable
 * in a page of its own, so a failure below is about the app and not the key.
 */
async function redoKey(page: Page): Promise<string> {
  const bare = await page.context().newPage();
  try {
    await bare.setContent('<div id="bare" contenteditable="true" style="min-height:24px"></div>');
    await bare.locator('#bare').focus();
    const read = () => bare.evaluate(() => document.getElementById('bare')!.textContent ?? '');
    for (const key of REDO_CANDIDATES) {
      await bare.evaluate(() => document.getElementById('bare')!.replaceChildren());
      await bare.keyboard.insertText('ab');
      await bare.keyboard.press(UNDO);
      if ((await read()) !== '') continue;
      await bare.keyboard.press(key);
      if ((await read()) === 'ab') return key;
    }
    throw new Error('No redo key works on a bare contenteditable in this engine');
  } finally {
    await bare.close();
  }
}

/** Loads the app without a room, past the start screen. */
async function openApp(page: Page): Promise<void> {
  trackPageErrors(page);
  await page.route('https://static.cloudflareinsights.com/**', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.goto('/');
  await page.waitForLoadState('domcontentloaded');
  await waitForBootstrapReady(page);
  await page.evaluate(() => {
    document.getElementById('setup-overlay')?.classList.remove('active');
    document.body.classList.remove('overlay-open');
  });
}

/** Loads the app without a room and focuses the composer in the chat sheet. */
async function openComposer(page: Page): Promise<void> {
  await openApp(page);
  await openChatDrawer(page, 10_000);
  await page.locator('#chat-input').focus();
  await page.evaluate(() => {
    const root = window as UndoProbeWindow;
    const probe: UndoProbe = { sent: [], lengths: [], texts: [], focus: [], textAtDummyFocus: [] };
    root.__chatUndoProbe = probe;
    const input = document.getElementById('chat-input')!;
    const record = (): void => {
      const text = input.textContent ?? '';
      probe.lengths.push(text.length);
      if (probe.texts[probe.texts.length - 1] !== text) probe.texts.push(text);
    };
    new MutationObserver(record).observe(input, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    for (const type of ['focusin', 'focusout']) {
      document.addEventListener(
        type,
        (event) => {
          const id = (event.target as HTMLElement | null)?.id;
          if (id === 'chat-input' || id === 'chat-ime-dummy') probe.focus.push(`${type}:${id}`);
          if (type === 'focusin' && id === 'chat-ime-dummy') {
            probe.textAtDummyFocus.push(input.textContent ?? '');
          }
        },
        true,
      );
    }
    root.__MUSIXQUARE_BUS__?.on('network:broadcast', (frame) => {
      const text = (frame as { text?: unknown } | null)?.text;
      if (typeof text === 'string') probe.sent.push(text);
    });
  });
}

async function composerText(page: Page): Promise<string> {
  return page.evaluate(() => document.getElementById('chat-input')!.textContent ?? '');
}

async function composerMarkup(page: Page): Promise<string> {
  return page.evaluate(() => document.getElementById('chat-input')!.innerHTML);
}

async function readProbe(page: Page): Promise<UndoProbe> {
  return page.evaluate(() => {
    const found = (window as UndoProbeWindow).__chatUndoProbe!;
    return {
      sent: [...found.sent],
      lengths: [...found.lengths],
      texts: [...found.texts],
      focus: [...found.focus],
      textAtDummyFocus: [...found.textAtDummyFocus],
    };
  });
}

async function resetProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const found = (window as UndoProbeWindow).__chatUndoProbe!;
    for (const list of [
      found.sent,
      found.lengths,
      found.texts,
      found.focus,
      found.textAtDummyFocus,
    ]) {
      list.length = 0;
    }
  });
}

async function sentTexts(page: Page): Promise<string[]> {
  return (await readProbe(page)).sent;
}

async function limitClasses(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.getElementById('chat-input')!.closest('.chat-input-wrapper')!.classList]
      .filter((name) => name.startsWith('limit-'))
      .sort(),
  );
}

/** One frame, for the editor's input handlers and the probe's observer to settle. */
async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
}

/** Presses `key` and returns the composer's text once the edit has landed. */
async function pressAndRead(page: Page, key: string): Promise<string> {
  await page.keyboard.press(key);
  await nextFrame(page);
  return composerText(page);
}

/** A text made of one character repeated, or the empty text. */
function isOneRun(text: string): boolean {
  return text === '' || text === text[0]!.repeat(text.length);
}

function expectNoPageErrors(page: Page): void {
  expect(getPageErrors(page).map((error) => error.message)).toEqual([]);
}

/** Send, undo, redo and a second send of the restored draft. */
async function expectSendUndoRedo(page: Page, redo: string): Promise<void> {
  await page.keyboard.insertText('hello');
  await page.keyboard.press('Enter');
  await expect.poll(() => sentTexts(page)).toEqual(['hello']);
  expect(await composerText(page)).toBe('');
  expect(await composerMarkup(page)).toBe('');
  // The iOS Korean keyboard reset still runs, on a composer that is already
  // empty: focus visits the dummy and comes back.
  const probe = await readProbe(page);
  expect(probe.textAtDummyFocus).toEqual(['']);
  expect(probe.focus.at(-1)).toBe('focusin:chat-input');
  await expect(page.locator('#chat-input')).toBeFocused();

  expect(await pressAndRead(page, UNDO)).toBe('hello');
  expect(await pressAndRead(page, redo)).toBe('');
  expect(await composerMarkup(page)).toBe('');
  // Nothing is left to redo: the sent text never comes back twice.
  expect(await pressAndRead(page, redo)).toBe('');

  // The restored draft sends as it reads, once.
  expect(await pressAndRead(page, UNDO)).toBe('hello');
  await page.waitForTimeout(SAME_TEXT_GUARD_MS);
  await page.keyboard.press('Enter');
  await expect.poll(() => sentTexts(page)).toEqual(['hello', 'hello']);
  expect(await composerText(page)).toBe('');

  const { texts, lengths } = await readProbe(page);
  expect(texts.filter((text) => text !== '' && text !== 'hello')).toEqual([]);
  expect(Math.max(...lengths)).toBe(5);
}

/** Text typed, cleared with the X button, more typed, then undo and redo. */
async function expectClearButtonUndoRedo(page: Page, redo: string): Promise<void> {
  const first = 'r'.repeat(300);
  const second = 's'.repeat(300);
  await resetProbe(page);

  await page.keyboard.insertText(first);
  const clear = page.locator('#chat-input + .clearable-editor-button');
  await expect(clear).toBeVisible();
  await clear.click();
  await expect.poll(() => composerText(page)).toBe('');
  expect(await composerMarkup(page)).toBe('');
  await expect(page.locator('#chat-input')).toBeFocused();

  await page.keyboard.insertText(second);
  expect(await pressAndRead(page, UNDO)).toBe('');
  expect(await pressAndRead(page, UNDO)).toBe(first);
  expect(await pressAndRead(page, redo)).toBe('');
  expect(await pressAndRead(page, redo)).toBe(second);
  expect(await pressAndRead(page, redo)).toBe(second);

  const { texts, lengths } = await readProbe(page);
  expect(Math.max(...lengths)).toBe(300);
  expect(texts.every((text) => text === '' || text === first || text === second)).toBe(true);
  expect(await sentTexts(page)).toEqual([]);
}

test.describe('Chat composer undo and redo', () => {
  test('undo after a send brings the sent text back once, and redo empties it again', async ({
    page,
  }) => {
    // Measured first: a second page could take focus from the composer.
    const redo = await redoKey(page);
    await openComposer(page);
    await expectSendUndoRedo(page, redo);
    expectNoPageErrors(page);
  });

  test('the send button, pressed from the keyboard, clears the same way', async ({ page }) => {
    const redo = await redoKey(page);
    await openComposer(page);
    await page.keyboard.insertText('from the button');
    await page.locator('#btn-chat-send').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => sentTexts(page)).toEqual(['from the button']);
    expect(await composerText(page)).toBe('');
    await expect(page.locator('#chat-input')).toBeFocused();

    expect(await pressAndRead(page, UNDO)).toBe('from the button');
    expect(await pressAndRead(page, redo)).toBe('');
    expect(await pressAndRead(page, redo)).toBe('');
    expect(Math.max(...(await readProbe(page)).lengths)).toBe('from the button'.length);
    expectNoPageErrors(page);
  });

  test('redo after a send cannot stack sent text past the limit', async ({ page }) => {
    const redo = await redoKey(page);
    await openComposer(page);
    const sent = 'p'.repeat(320);

    await page.keyboard.insertText(sent);
    await page.keyboard.press('Enter');
    await expect.poll(() => sentTexts(page)).toEqual([sent]);

    expect(await pressAndRead(page, UNDO)).toBe(sent);
    expect(await pressAndRead(page, redo)).toBe('');

    await page.keyboard.insertText('hello');
    expect(await pressAndRead(page, UNDO)).toBe('');
    expect(await pressAndRead(page, UNDO)).toBe(sent);
    expect(await pressAndRead(page, redo)).toBe('');
    expect(await pressAndRead(page, redo)).toBe('hello');
    expect(await limitClasses(page)).toEqual([]);

    // Enter sends the draft that is there, uncut.
    await page.keyboard.press('Enter');
    await expect.poll(() => sentTexts(page)).toEqual([sent, 'hello']);
    await expect(page.locator('#toast')).not.toContainText(String(MAX_MSG_LENGTH));

    const { texts, lengths } = await readProbe(page);
    expect(Math.max(...lengths)).toBe(sent.length);
    expect(texts.every((text) => text === '' || text === sent || text === 'hello')).toBe(true);
    expectNoPageErrors(page);
  });

  test('three sends never add up on undo and redo', async ({ page }) => {
    const redo = await redoKey(page);
    await openComposer(page);
    const messages = ['a', 'b', 'c'].map((letter) => letter.repeat(120));

    for (const message of messages) {
      await page.keyboard.insertText(message);
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await sentTexts(page)).at(-1)).toBe(message);
      expect(await composerText(page)).toBe('');
    }
    expect(await sentTexts(page)).toEqual(messages);

    const seen: string[] = [];
    for (let step = 0; step < 6; step += 1) seen.push(await pressAndRead(page, UNDO));
    for (let step = 0; step < 6; step += 1) seen.push(await pressAndRead(page, redo));

    // Undo walks back one message at a time, and redo walks forward again.
    const [a, b, c] = messages as [string, string, string];
    expect(seen).toEqual([c, '', b, '', a, '', a, '', b, '', c, '']);
    const { texts, lengths } = await readProbe(page);
    expect(Math.max(...lengths)).toBe(120);
    expect(texts.every(isOneRun)).toBe(true);
    expectNoPageErrors(page);
  });

  test('the clear button clears as one edit that undo and redo walk through', async ({ page }) => {
    const redo = await redoKey(page);
    await openComposer(page);
    await expectClearButtonUndoRedo(page, redo);
    expectNoPageErrors(page);
  });

  test('a local command send and a command autocomplete leave nothing to replay', async ({
    page,
  }) => {
    const redo = await redoKey(page);
    await openComposer(page);

    // A local command: it runs here and is not broadcast.
    await page.keyboard.insertText('/help');
    await page.keyboard.press('Enter');
    await expect.poll(() => composerText(page)).toBe('');
    expect(await composerMarkup(page)).toBe('');
    expect(await pressAndRead(page, UNDO)).toBe('/help');
    expect(await pressAndRead(page, redo)).toBe('');
    expect(await pressAndRead(page, redo)).toBe('');

    // Autocomplete: typing opens the suggestions, Tab writes the whole command.
    await page.keyboard.type('/hel');
    await expect(page.locator('#chat-command-suggestions')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect.poll(() => composerText(page)).toBe('/help ');
    expect(await pressAndRead(page, UNDO)).toBe('/hel');
    expect(await pressAndRead(page, redo)).toBe('/help ');
    expect(await pressAndRead(page, redo)).toBe('/help ');

    const { texts } = await readProbe(page);
    expect(texts.filter((text) => /\/hel.*\/hel/u.test(text))).toEqual([]);
    expect(await sentTexts(page)).toEqual([]);
    expectNoPageErrors(page);
  });

  test('the clear button on any rich text field keeps undo and redo whole', async ({ page }) => {
    const redo = await redoKey(page);
    await openApp(page);
    // A stand-in for the other contenteditable fields with a clear button (the
    // YouTube link, the manual sync value, a dialog's text field): they share
    // the clear button's code path with the composer. No sheet or dialog is
    // open, so nothing traps focus.
    await page.evaluate(() => {
      // The field sits in a layer above the app; its clear button, placed
      // after it, is drawn over it there, as in the app's own fields.
      const layer = document.createElement('div');
      layer.style.cssText = 'position:fixed;left:16px;top:16px;width:280px;z-index:2147483647;';
      const field = document.createElement('div');
      field.id = 'undo-probe-field';
      field.setAttribute('contenteditable', 'true');
      field.style.cssText = 'min-height:40px;background:#fff;color:#000;font:16px sans-serif;';
      layer.appendChild(field);
      document.body.appendChild(layer);
    });
    const field = page.locator('#undo-probe-field');
    await field.focus();
    await page.keyboard.insertText('first value');
    const clear = page.locator('#undo-probe-field + .clearable-editor-button');
    await expect(clear).toBeVisible();
    await clear.click();
    const fieldText = () => field.evaluate((element) => element.textContent ?? '');
    await expect.poll(fieldText).toBe('');
    await page.keyboard.insertText('second');

    const seen: string[] = [];
    for (const key of [UNDO, UNDO, redo, redo, redo]) {
      await page.keyboard.press(key);
      await nextFrame(page);
      seen.push(await fieldText());
    }
    expect(seen).toEqual(['', 'first value', '', 'second', 'second']);
    expectNoPageErrors(page);
  });
});

/** The demo room, whose settings open the manual sync panel (as demo-settings.test.ts). */
async function enterDemo(page: Page): Promise<void> {
  await injectPeerServer(page);
  await page.addInitScript(() => {
    localStorage.setItem('musixquare-demo-prompt-seen-v1', '1');
  });
  await page.route('https://demo.musixquare.com/linelight/*.m4a', (route) =>
    route.fulfill({
      path: fileURLToPath(new URL('./fixtures/demo-track.mp3', import.meta.url)),
      contentType: 'audio/mpeg',
    }),
  );
  await setupHostAndStart(page);
  await page.evaluate(() => {
    (
      window as unknown as { __MUSIXQUARE_BUS__: { emit(event: string): void } }
    ).__MUSIXQUARE_BUS__.emit('demo:enter');
  });
  await expect.poll(() => readState(page, 'demo.loading')).toBe(false);
}

test.describe('Manual sync value undo (Chromium)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'The demo panel runs in Chromium');

  test('takes no undo or redo, so a redrawn offset never merges with a cleared one', async ({
    page,
  }) => {
    trackPageErrors(page);
    const redo = await redoKey(page);
    await enterDemo(page);
    await page.locator('#btn-demo-settings').click();
    await page.locator('#btn-demo-sync').click();
    await expect(page.locator('#manual-sync-overlay')).toHaveClass(/show/);
    const editor = page.locator('#manual-sync-value');
    await editor.fill('120');
    await editor.press('Enter');
    await expect.poll(() => readState(page, 'sync.localOffset')).toBe(0.12);

    // The clear button, then leaving the field, which redraws the value.
    await editor.click();
    const clear = page.locator('#manual-sync-value + .clearable-editor-button');
    await expect(clear).toBeVisible();
    await clear.click();
    await expect(editor).toHaveText('');
    await page.keyboard.press('Tab');
    await expect(editor).toHaveText('+120');
    await editor.click();
    await page.keyboard.press(UNDO);
    await expect(editor).toHaveText('+120');
    await page.keyboard.press(redo);
    await expect(editor).toHaveText('+120');
    await page.keyboard.press('Tab');
    await expect.poll(() => readState(page, 'sync.localOffset')).toBe(0.12);

    // A keyboard delete, as on 9.0.848, is safe the same way.
    await editor.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Tab');
    await expect(editor).toHaveText('+120');
    await editor.click();
    await page.keyboard.press(UNDO);
    await page.keyboard.press(UNDO);
    await page.keyboard.press(redo);
    await expect(editor).toHaveText('+120');
    await page.keyboard.press('Tab');
    await expect.poll(() => readState(page, 'sync.localOffset')).toBe(0.12);
    expectNoPageErrors(page);
  });
});

test.describe('Chat composer undo and redo in the phone sheet (Chromium)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'The WebKit lane is a phone already');
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('a send and the clear button keep undo and redo whole', async ({ page }) => {
    const redo = await redoKey(page);
    await openComposer(page);
    await expectSendUndoRedo(page, redo);
    await page.waitForTimeout(SAME_TEXT_GUARD_MS);
    await expectClearButtonUndoRedo(page, redo);
    expectNoPageErrors(page);
  });
});
