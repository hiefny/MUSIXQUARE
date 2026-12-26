/**
 * E2E: the chat composer's 500 limit in real engines (jsdom has no IME, no
 * undo stack and no editing commands).
 *
 * The cap works like a browser's maxlength: edits go through the editing
 * commands, so undo keeps working; an open IME composition is never cut and
 * only its commit is trimmed, at compositionend; a cut lands where a whole
 * character ends. The budget counts UTF-16 code units, as the wire does.
 *
 * Chromium drives IME composition through CDP (Input.imeSetComposition, then
 * Input.insertText to commit). Playwright has no composition API for WebKit,
 * so those cases run in Chromium only; the rest also run in the WebKit lane
 * (playwright.webkit.config.ts). Real iOS, iPadOS and Android keyboards still
 * need devices. The composer opens without a room, as the WebKit lane does.
 * Synthetic text only.
 */
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { CHAT_LIMIT_FLASH_HOLD_MS } from '../src/chat/message-length.ts';
import { MAX_MSG_LENGTH } from '../src/core/constants.ts';
import { DESKTOP_LAYOUT_QUERY } from '../src/core/layout-breakpoints.ts';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import {
  cleanupContexts,
  createHostGuestContexts,
  getPageErrors,
  trackPageErrors,
} from './helpers/context-factory.ts';
import { connectHostAndGuest } from './helpers/setup-flow.ts';
import { openChatDrawer } from './helpers/wait.ts';

const LIMIT = MAX_MSG_LENGTH;
/** Past the red flash and the pause that announces the limit. */
const SETTLED_MS = CHAT_LIMIT_FLASH_HOLD_MS + 90;
const GRIN = '\u{1F600}';
const FAMILY = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}\u200d\u{1F466}';
const KOREA = '\u{1F1F0}\u{1F1F7}';
const JAPAN = '\u{1F1EF}\u{1F1F5}';

interface ComposerState {
  text: string;
  caret: number | null;
  lone: boolean;
  classes: string[];
  count: string;
  countHidden: boolean;
  status: string;
  active: string;
}

interface Probe {
  focus: string[];
  composition: string[];
  sent: string[];
  /** Every text #chat-limit-status takes, in order (what a screen reader hears). */
  statuses: string[];
  /** Every toast shown, in order (the toast is a polite status too). */
  toasts: string[];
}

interface ProbeWindow extends Window {
  __chatLimitProbe?: Probe;
  __MUSIXQUARE_BUS__?: { on(event: string, handler: (frame: unknown) => void): void };
}

/** The wide desktop layout, where the chat is a panel beside the playlist. */
async function isDesktopLayout(page: Page): Promise<boolean> {
  return page.evaluate((query) => matchMedia(query).matches, DESKTOP_LAYOUT_QUERY);
}

/**
 * Loads the app and focuses the composer in the chat sheet. With `panel`, the
 * desktop layout keeps its chat as the always-visible panel it is there, which
 * never opens (openChatDrawer would open it with the hidden preview button),
 * and the composer is only focused.
 */
async function openComposer(page: Page, { panel = false } = {}): Promise<void> {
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
  if (!panel || !(await isDesktopLayout(page))) await openChatDrawer(page, 10_000);
  await page.locator('#chat-input').focus();
  await page.evaluate(() => {
    const root = window as ProbeWindow;
    const probe: Probe = { focus: [], composition: [], sent: [], statuses: [], toasts: [] };
    root.__chatLimitProbe = probe;
    const status = document.getElementById('chat-limit-status')!;
    new MutationObserver(() => probe.statuses.push(status.textContent ?? '')).observe(status, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    const toast = document.getElementById('toast')!;
    new MutationObserver(() => {
      if (toast.classList.contains('show')) probe.toasts.push(toast.textContent?.trim() ?? '');
    }).observe(toast, { attributes: true, attributeFilter: ['class'] });
    for (const type of ['focusin', 'focusout']) {
      document.addEventListener(
        type,
        (event) => {
          const id = (event.target as HTMLElement | null)?.id;
          if (id === 'chat-input' || id === 'chat-ime-dummy') probe.focus.push(`${type}:${id}`);
        },
        true,
      );
    }
    const input = document.getElementById('chat-input')!;
    for (const type of ['compositionstart', 'compositionend']) {
      input.addEventListener(type, () => probe.composition.push(type));
    }
    root.__MUSIXQUARE_BUS__?.on('network:broadcast', (frame) => {
      const text = (frame as { text?: unknown } | null)?.text;
      if (typeof text === 'string') probe.sent.push(text);
    });
  });
}

async function composerState(page: Page): Promise<ComposerState> {
  return page.evaluate(() => {
    const input = document.getElementById('chat-input')!;
    const text = input.textContent ?? '';
    let lone = false;
    for (let index = 0; index < text.length; index += 1) {
      const unit = text.charCodeAt(index);
      if (unit >= 0xd800 && unit <= 0xdbff) {
        const next = text.charCodeAt(index + 1);
        if (next >= 0xdc00 && next <= 0xdfff) index += 1;
        else lone = true;
      } else if (unit >= 0xdc00 && unit <= 0xdfff) lone = true;
    }
    let caret: number | null = null;
    const selection = getSelection();
    if (selection?.rangeCount && input.contains(selection.getRangeAt(0).startContainer)) {
      const before = document.createRange();
      before.selectNodeContents(input);
      const range = selection.getRangeAt(0);
      before.setEnd(range.startContainer, range.startOffset);
      caret = before.toString().length;
    }
    const wrapper = input.closest('.chat-input-wrapper')!;
    const count = document.getElementById('chat-limit-count');
    return {
      text,
      caret,
      lone,
      classes: [...wrapper.classList].filter((name) => name.startsWith('limit-')).sort(),
      count: count?.querySelector('.chat-limit-count-value')?.textContent ?? '',
      countHidden: count ? count.hidden !== false : true,
      status: document.getElementById('chat-limit-status')?.textContent ?? '',
      active: document.activeElement?.id ?? '',
    };
  });
}

/** Empties the composer through the app's own input path and lets the limit timers settle. */
async function resetComposer(page: Page): Promise<void> {
  await page.evaluate(() => {
    const input = document.getElementById('chat-input')!;
    input.focus();
    input.replaceChildren();
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContent' }));
    const range = document.createRange();
    range.selectNodeContents(input);
    range.collapse(false);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
  });
  await page.waitForTimeout(SETTLED_MS);
}

/** A draft of `length` ASCII letters, inserted in one native edit. */
async function setDraft(page: Page, length: number, text = 'a'.repeat(length)): Promise<void> {
  await resetComposer(page);
  if (text) await page.keyboard.insertText(text);
  await expect.poll(async () => (await composerState(page)).text).toBe(text);
}

/**
 * A synthetic paste: the composer cancels the native paste and reads
 * clipboardData itself, so this drives the same code without the OS clipboard.
 */
async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((value) => {
    const input = document.getElementById('chat-input')!;
    let event: Event;
    try {
      const data = new DataTransfer();
      data.setData('text/plain', value);
      event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
      if ((event as ClipboardEvent).clipboardData?.getData('text/plain') !== value) throw 0;
    } catch {
      event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', {
        value: { getData: (type: string) => (type === 'text/plain' ? value : '') },
      });
    }
    input.dispatchEvent(event);
  }, text);
}

async function probe(page: Page): Promise<Probe> {
  return page.evaluate(() => {
    const found = (window as ProbeWindow).__chatLimitProbe!;
    return {
      focus: [...found.focus],
      composition: [...found.composition],
      sent: [...found.sent],
      statuses: [...found.statuses],
      toasts: [...found.toasts],
    };
  });
}

async function clearProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const found = (window as ProbeWindow).__chatLimitProbe!;
    found.focus.length = 0;
    found.composition.length = 0;
    found.sent.length = 0;
    found.statuses.length = 0;
    found.toasts.length = 0;
  });
}

function expectNoPageErrors(page: Page): void {
  expect(getPageErrors(page).map((error) => error.message)).toEqual([]);
}

interface Underline {
  classes: string[];
  barOpacity: string;
  /** What the 2px line shows: the gauge bar while it is drawn, else the underline itself. */
  shown: string;
  /** The underline's style; a hit draws it dashed in forced colors. */
  lineStyle: string;
  /** The first opaque background behind the composer. */
  surface: string;
  shakes: number;
}

async function underline(page: Page): Promise<Underline> {
  return page.evaluate(() => {
    const wrapper = document.querySelector<HTMLElement>('.chat-drawer-input .chat-input-wrapper')!;
    const after = getComputedStyle(wrapper, '::after');
    let surface = '';
    for (let node: Element | null = wrapper; node && !surface; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor;
      const channels = (color.match(/[\d.]+/gu) ?? []).map(Number);
      if (channels.length >= 3 && (channels[3] ?? 1) > 0) surface = color;
    }
    return {
      classes: [...wrapper.classList].filter((name) => name.startsWith('limit-')).sort(),
      barOpacity: after.opacity,
      shown:
        Number(after.opacity) > 0
          ? after.backgroundColor
          : getComputedStyle(wrapper).borderBottomColor,
      lineStyle: getComputedStyle(wrapper).borderBottomStyle,
      surface: surface || 'rgb(0, 0, 0)',
      shakes: wrapper
        .getAnimations()
        .filter(
          (animation) => animation instanceof CSSAnimation && animation.animationName === 'shake',
        ).length,
    };
  });
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
}

interface CountLayout {
  input: Box;
  inputText: Pick<Box, 'left' | 'right'>;
  direction: string;
  count: Box;
  number: Box;
  send: Box;
  arrow: Box;
  arrowCenter: number;
  clear: Box | null;
  clearGlyph: Box | null;
  clearHit: boolean;
  /** A tap on the middle of the number lands on the clear button. */
  countTapClears: boolean;
  sendHit: boolean;
  wrapper: Box;
}

/** Measure the displayed digits and arrow path, not just their containers. */
async function countLayout(page: Page): Promise<CountLayout> {
  return page.evaluate(() => {
    const box = (element: Element | Range): Box => {
      const { left, right, top, bottom, width } = element.getBoundingClientRect();
      return { left, right, top, bottom, width };
    };
    const input = document.getElementById('chat-input')!;
    const inputBox = input.getBoundingClientRect();
    const inputStyle = getComputedStyle(input);
    const scaleX = input.offsetWidth > 0 ? inputBox.width / input.offsetWidth : 1;
    const send = document.getElementById('btn-chat-send')!;
    const clear = document.querySelector<HTMLButtonElement>(
      '.clearable-editor-button[aria-controls="chat-input"]',
    );
    const number = document.createRange();
    number.selectNodeContents(document.querySelector('.chat-limit-count-value')!);
    const arrow = send.querySelector<SVGGraphicsElement>('path')!;
    const glyph = arrow.getBBox();
    const arrowCenter = new DOMPoint(
      glyph.x + glyph.width / 2,
      glyph.y + glyph.height / 2,
    ).matrixTransform(arrow.getScreenCTM()!).x;
    const count = document.getElementById('chat-limit-count')!;
    /** Whether a tap on the middle of `at` reaches `element`. */
    const receivesCenterHit = (element: Element, at: Element = element): boolean => {
      const bounds = at.getBoundingClientRect();
      return element.contains(
        document.elementFromPoint(
          (bounds.left + bounds.right) / 2,
          (bounds.top + bounds.bottom) / 2,
        ),
      );
    };
    return {
      input: box(input),
      inputText: {
        left:
          inputBox.left +
          (Number.parseFloat(inputStyle.paddingLeft) +
            Number.parseFloat(inputStyle.borderLeftWidth)) *
            scaleX,
        right:
          inputBox.right -
          (Number.parseFloat(inputStyle.paddingRight) +
            Number.parseFloat(inputStyle.borderRightWidth)) *
            scaleX,
      },
      direction: getComputedStyle(input.closest('.chat-input-wrapper')!).direction,
      count: box(count),
      number: box(number),
      send: box(send),
      arrow: box(arrow),
      arrowCenter,
      clear: clear ? box(clear) : null,
      clearGlyph: clear ? box(clear.querySelector('path')!) : null,
      clearHit: clear ? receivesCenterHit(clear) : false,
      countTapClears: clear ? receivesCenterHit(clear, count) : false,
      sendHit: receivesCenterHit(send),
      wrapper: box(input.closest('.chat-input-wrapper')!),
    };
  });
}

/** The number sits below ×, beside the send arrow, outside the draft text. */
function expectCountBesideSend(layout: CountLayout): void {
  expect(layout.count.width).toBeGreaterThan(0);
  expect(layout.clearGlyph).not.toBeNull();
  const clearGlyph = layout.clearGlyph!;
  expect(layout.number.top).toBeGreaterThanOrEqual(clearGlyph.bottom - 0.5);
  // The whole 44px clear target ends above the number, not only its glyph.
  // The number takes no pointer events, so a finger on it would otherwise
  // press clear and empty the draft.
  expect(layout.count.top, 'count / clear target').toBeGreaterThanOrEqual(
    layout.clear!.bottom - 0.5,
  );
  expect(layout.countTapClears, 'a tap on the count clears the draft').toBe(false);
  expect(layout.count.top).toBeGreaterThanOrEqual(layout.wrapper.top - 0.5);
  expect(layout.count.bottom).toBeLessThanOrEqual(layout.wrapper.bottom + 0.5);
  const centerX = (box: Box): number => (box.left + box.right) / 2;
  const centerY = (box: Box): number => (box.top + box.bottom) / 2;
  expect(
    Math.abs(centerX(layout.count) - centerX(clearGlyph)),
    'count column / clear',
  ).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centerX(layout.send) - layout.arrowCenter), 'button / arrow').toBeLessThanOrEqual(
    0.5,
  );
  expect(
    Math.abs(centerY(layout.count) - centerY(layout.arrow)),
    'count / arrow vertical centre',
  ).toBeLessThanOrEqual(0.5);
  // Allow subpixel layout rounding while keeping the digits centred without
  // a visual offset. A quarter-pixel translation must fail this check.
  expect(
    Math.abs(centerX(layout.number) - centerX(clearGlyph)),
    'visible number / clear',
  ).toBeLessThanOrEqual(0.125);
  // The control column follows the interface even when the draft uses
  // another script. Keep the digits between the text and the send target.
  if (layout.direction === 'rtl') {
    expect(layout.count.left).toBeGreaterThanOrEqual(layout.send.right - 0.5);
    expect(layout.count.right).toBeLessThanOrEqual(layout.inputText.left + 0.5);
  } else {
    expect(layout.count.right).toBeLessThanOrEqual(layout.send.left + 0.5);
    expect(layout.count.left).toBeGreaterThanOrEqual(layout.inputText.right - 0.5);
  }
}

/**
 * The description Chromium's own accessibility tree gives the composer, which
 * is what a screen reader reads (toHaveAccessibleDescription computes it in
 * the page instead). Empty when there is none.
 */
async function axDescription(page: Page): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Accessibility.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: '#chat-input',
    });
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', {
      nodeId,
      fetchRelatives: false,
    });
    const value: unknown = nodes[0]?.description?.value;
    return typeof value === 'string' ? value : '';
  } finally {
    await cdp.detach();
  }
}

function contrastRatio(first: string, second: string): number {
  const luminance = (color: string): number =>
    (color.match(/[\d.]+/gu) ?? [])
      .map(Number)
      .slice(0, 3)
      .map((channel) => channel / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index]!, 0);
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return Math.round(((light! + 0.05) / (dark! + 0.05)) * 100) / 100;
}

test.describe('Chat message limit', () => {
  test('undo takes back a paste, a cut paste and a cut insertion', async ({ page }) => {
    await openComposer(page);

    await resetComposer(page);
    await page.keyboard.type('hello ');
    await paste(page, 'world');
    expect((await composerState(page)).text).toBe('hello world');
    await page.keyboard.press('ControlOrMeta+Z');
    const undone = await composerState(page);
    // Engines differ in how much one undo takes back, never in where it ends.
    expect(undone.text).not.toContain('world');
    expect(undone.caret ?? undone.text.length).toBe(undone.text.length);
    await page.keyboard.type('!');
    expect((await composerState(page)).text).toBe(`${undone.text}!`);

    await setDraft(page, 450);
    await paste(page, 'B'.repeat(100));
    const cut = await composerState(page);
    expect(cut.text).toBe('a'.repeat(450) + 'B'.repeat(50));
    expect(cut.classes).toContain('limit-flash');
    await expect(page.locator('#toast')).toContainText('Message truncated to 500 characters');
    await page.keyboard.press('ControlOrMeta+Z');
    const pasteUndone = await composerState(page);
    expect(pasteUndone.text).not.toContain('B');
    expect(pasteUndone.text.length).toBeLessThanOrEqual(450);

    await setDraft(page, 495);
    await page.keyboard.insertText('0123456789');
    expect((await composerState(page)).text).toBe('a'.repeat(495) + '01234');
    await page.keyboard.press('ControlOrMeta+Z');
    const insertUndone = await composerState(page);
    expect(insertUndone.text).not.toMatch(/\d/u);
    expect(insertUndone.text.length).toBeLessThanOrEqual(495);
    expectNoPageErrors(page);
  });

  test('keeps whole characters at the cut for emoji, joined emoji and flags', async ({ page }) => {
    await openComposer(page);
    const cases: Array<{
      name: string;
      draft: number;
      how: 'type' | 'paste';
      add: string;
      tail: string;
    }> = [
      { name: 'emoji typed at 499', draft: 499, how: 'type', add: GRIN, tail: 'a' },
      { name: 'emoji typed at 498', draft: 498, how: 'type', add: GRIN, tail: GRIN },
      { name: 'family typed at 495', draft: 495, how: 'type', add: FAMILY, tail: 'a' },
      { name: 'family pasted at 489', draft: 489, how: 'paste', add: `${FAMILY}z`, tail: FAMILY },
      { name: 'flags pasted at 497', draft: 497, how: 'paste', add: KOREA + JAPAN, tail: 'a' },
      { name: 'flags pasted at 496', draft: 496, how: 'paste', add: KOREA + JAPAN, tail: KOREA },
      {
        name: 'emoji pasted at 497',
        draft: 497,
        how: 'paste',
        add: `X${GRIN}${GRIN}`,
        tail: `X${GRIN}`,
      },
    ];
    for (const entry of cases) {
      await setDraft(page, entry.draft);
      if (entry.how === 'type') await page.keyboard.insertText(entry.add);
      else await paste(page, entry.add);
      const state = await composerState(page);
      expect(state.lone, entry.name).toBe(false);
      expect(state.text.length, entry.name).toBeLessThanOrEqual(LIMIT);
      expect(state.text.endsWith(entry.tail), entry.name).toBe(true);
      expect(state.text.startsWith('a'.repeat(entry.draft)), entry.name).toBe(true);
    }
    expectNoPageErrors(page);
  });

  test('cuts text a page script inserts past the limit, as it cuts typing', async ({ page }) => {
    await openComposer(page);
    // An extension or a page script inserting through an editing command.
    // Chromium fires no beforeinput for it, so the text is cut once it is in;
    // WebKit fires one, so the part that does not fit never goes in.
    const insertByScript = (text: string) =>
      page.evaluate((value) => document.execCommand('insertText', false, value), text);

    await setDraft(page, LIMIT - 2);
    await insertByScript('EXT');
    let state = await composerState(page);
    expect(state.text).toBe(`${'a'.repeat(LIMIT - 2)}EX`);
    expect(state.classes).toContain('limit-flash');

    await setDraft(page, LIMIT);
    await insertByScript('EXT');
    state = await composerState(page);
    expect(state.text).toBe('a'.repeat(LIMIT));
    expect(state.classes).toContain('limit-flash');
    expect(state.classes).not.toContain('limit-over');
    expect(state.count).toBe('0');
    expectNoPageErrors(page);
  });

  test('a muted composer takes no paste', async ({ page }) => {
    await openComposer(page);
    await resetComposer(page);
    await page.keyboard.type('draft');
    // The app's own mute: the editor stops being editable but stays focusable.
    await page.evaluate(() => {
      const runtime = window as typeof window & {
        __MUSIXQUARE_SET_STATE__: (path: string, value: unknown) => void;
      };
      runtime.__MUSIXQUARE_SET_STATE__('network.chatMuted', true);
    });
    const editor = page.locator('#chat-input');
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await editor.focus();
    await expect(editor).toBeFocused();
    await clearProbe(page);
    await paste(page, 'x'.repeat(LIMIT + 100));
    await page.waitForTimeout(SETTLED_MS);
    const state = await composerState(page);
    expect(state.text).toBe('draft');
    expect(state.classes).toEqual([]);
    expect((await probe(page)).toasts).toEqual([]);
    await expect(page.locator('#toast')).not.toHaveClass(/\bshow\b/u);
    expectNoPageErrors(page);
  });

  test('says the message was cut when it is sent before the limit was announced', async ({
    page,
  }) => {
    await openComposer(page);
    const truncated = async (): Promise<string[]> =>
      (await probe(page)).toasts.filter((text) => text.includes('truncated'));

    // A key the limit stops, then Enter at once: the send clears the composer
    // before the pause could announce the limit, so the send says so.
    await setDraft(page, LIMIT);
    await clearProbe(page);
    await page.keyboard.type('z');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await probe(page)).sent).toEqual(['a'.repeat(LIMIT)]);
    expect(await truncated()).toEqual(['Message truncated to 500 characters']);

    // A space the limit stops is no cut: the send drops a space at the end
    // anyway, so the message goes out whole and nothing is said.
    await page.waitForTimeout(SETTLED_MS);
    await setDraft(page, LIMIT, 'y'.repeat(LIMIT));
    await clearProbe(page);
    await page.keyboard.type(' ');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await probe(page)).sent).toEqual(['y'.repeat(LIMIT)]);
    expect((await probe(page)).toasts).toEqual([]);

    // After the pause has announced it, the send says nothing more.
    await page.waitForTimeout(SETTLED_MS);
    await setDraft(page, LIMIT, `${'b'.repeat(LIMIT - 1)}c`);
    await clearProbe(page);
    await page.keyboard.type('z');
    await expect(page.locator('#chat-limit-status')).toHaveText('Message length limit reached');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await probe(page)).sent).toEqual([`${'b'.repeat(LIMIT - 1)}c`]);
    expect(await truncated()).toEqual([]);
    expectNoPageErrors(page);
  });

  test('shows the number left, describes it and announces the limit once', async ({
    page,
    browserName,
  }) => {
    await openComposer(page);
    // Chromium's accessibility tree, beside the computed description.
    const described = async (expected: string): Promise<void> => {
      if (browserName === 'chromium') expect(await axDescription(page)).toBe(expected);
    };
    const input = page.locator('#chat-input');
    const count = page.locator('#chat-limit-count');
    const clearButton = page.locator('.clearable-editor-button[aria-controls="chat-input"]');
    // The visible number; the sentence beside it is for screen readers only.
    const number = count.locator('.chat-limit-count-value');

    await setDraft(page, 399);
    await expect(count).toBeHidden();
    await expect(input).toHaveAccessibleDescription('');
    await described('');
    // The clear button gets its own grid column on the next layout frame.
    // Compare the same nonempty editor before and after the count appears.
    await expect(clearButton).toBeVisible();
    const before = await countLayout(page);
    await page.keyboard.type('a');
    await expect(count).toBeVisible();
    await expect(number).toHaveText('100');
    await expect(input).toHaveAccessibleDescription('Characters left: 100');
    // The number takes no width from the message, so nothing rewraps at 400.
    const shown = await countLayout(page);
    expect(shown.input.width).toBe(before.input.width);
    expect(shown.inputText).toEqual(before.inputText);
    expectCountBesideSend(shown);

    await setDraft(page, 465);
    await expect(number).toHaveText('35');
    await expect(input).toHaveAccessibleDescription('Characters left: 35');
    await described('Characters left: 35');
    await expect(clearButton).toBeVisible();
    expectCountBesideSend(await countLayout(page));

    const status = page.locator('#chat-limit-status');
    await setDraft(page, 499);
    await clearProbe(page);
    await page.keyboard.type('a');
    // Reaching 500 is not an error: a full gauge, 0 left, and one polite
    // announcement once typing pauses.
    await expect(number).toHaveText('0');
    await expect(input).toHaveAccessibleDescription('Characters left: 0');
    await described('Characters left: 0');
    expect((await composerState(page)).classes).toEqual(['limit-reached', 'limit-warning']);
    await expect(status).toHaveText('Message length limit reached');

    // Input the limit stops flashes red, and the same episode is not announced again.
    await page.keyboard.type('z');
    const hit = await composerState(page);
    expect(hit.text).toBe('a'.repeat(LIMIT));
    expect(hit.classes).toContain('limit-flash');
    await expect.poll(async () => (await composerState(page)).classes).not.toContain('limit-flash');
    expect((await probe(page)).statuses).toEqual(['Message length limit reached']);

    // Deleting ends the episode and clears the status; reaching 500 again speaks again.
    await page.keyboard.press('Backspace');
    await expect(status).toHaveText('');
    await expect(number).toHaveText('1');
    await page.keyboard.type('a');
    await expect(status).toHaveText('Message length limit reached');
    expect((await probe(page)).statuses).toEqual([
      'Message length limit reached',
      '',
      'Message length limit reached',
    ]);
    expectNoPageErrors(page);
  });

  test('uses the playback time text style with a stronger ordinary number left', async ({
    page,
  }) => {
    await openComposer(page);
    await setDraft(page, 465);
    await expect(page.locator('.chat-limit-count-value')).toHaveText('35');
    const styles = await page.evaluate(() => {
      const properties = [
        'fontFamily',
        'fontSize',
        'fontWeight',
        'lineHeight',
        'letterSpacing',
        'fontVariantNumeric',
      ] as const;
      const read = (selector: string): Record<string, string> => {
        const style = getComputedStyle(document.querySelector(selector)!);
        return Object.fromEntries(properties.map((property) => [property, style[property]]));
      };
      return {
        count: read('.chat-limit-count-value'),
        time: read('#time-curr'),
        countColor: getComputedStyle(document.querySelector('.chat-limit-count-value')!).color,
      };
    });
    const { fontWeight: countWeight, ...countText } = styles.count;
    const { fontWeight: timeWeight, ...timeText } = styles.time;
    expect(countWeight).toBe('600');
    expect(timeWeight).toBe('400');
    expect(countText).toEqual(timeText);
    await expect(page.locator('#btn-chat-send')).toHaveCSS('color', styles.countColor);
    expectNoPageErrors(page);
  });

  test('matches approved chat colours and keeps more contrast readable', async ({ page }) => {
    await openComposer(page);
    // Read settled colours: no transition between palettes.
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
    for (const draft of [465, LIMIT]) {
      await setDraft(page, draft);
      for (const [theme, contrast] of [
        ['dark', 'normal'],
        ['light', 'normal'],
        ['dark', 'more'],
        ['light', 'more'],
        ['dark', 'system'],
        ['light', 'system'],
      ] as const) {
        const palette = `${draft} ${theme} ${contrast}`;
        await page.emulateMedia({ contrast: contrast === 'system' ? 'more' : 'no-preference' });
        const colors = await page.evaluate(
          ([themeName, contrastName, foregroundToken]) => {
            const root = document.documentElement;
            root.setAttribute('data-theme', themeName);
            if (contrastName === 'system') root.removeAttribute('data-contrast');
            else root.setAttribute('data-contrast', contrastName);
            const parse = (value: string): number[] =>
              (value.match(/[\d.]+/gu) ?? []).map(Number).slice(0, 4);
            // Let the engine resolve the palette, including minified CSS colours.
            const swatch = document.createElement('span');
            swatch.hidden = true;
            swatch.style.color = `var(${foregroundToken})`;
            swatch.style.backgroundColor = 'var(--bg)';
            swatch.style.borderTopColor = 'var(--surface-1)';
            document.body.append(swatch);
            const sample = getComputedStyle(swatch);
            const expectedForeground = sample.color;
            const surfaces = [sample.backgroundColor, sample.borderTopColor];
            swatch.remove();
            const count = document.querySelector<HTMLElement>('#chat-limit-count')!;
            let background = [0, 0, 0, 0];
            for (let node: Element | null = count; node; node = node.parentElement) {
              const color = parse(getComputedStyle(node).backgroundColor);
              if ((color[3] ?? 1) > 0 && color.length >= 3) {
                background = color;
                break;
              }
            }
            const backgroundColor = `rgb(${background.slice(0, 3).join(', ')})`;
            const countColor = getComputedStyle(
              count.querySelector('.chat-limit-count-value')!,
            ).color;
            return {
              surfaces,
              backgroundColor,
              backgroundAlpha: background[3] ?? 1,
              expectedForeground,
              countColor,
              sendColor: getComputedStyle(document.getElementById('btn-chat-send')!).color,
              gaugeColor: getComputedStyle(count.closest('.chat-input-wrapper')!, '::after')
                .backgroundColor,
            };
          },
          [
            theme,
            contrast,
            draft < LIMIT
              ? '--primary'
              : contrast === 'normal'
                ? '--warning-filled'
                : '--warning-foreground',
          ] as const,
        );
        // Desktop exposes the page canvas; the phone composer paints surface-1.
        expect(colors.backgroundAlpha, palette).toBe(1);
        expect(colors.surfaces, palette).toContain(colors.backgroundColor);
        expect(colors.countColor, palette).toBe(colors.expectedForeground);
        const ratio = contrastRatio(colors.countColor, colors.backgroundColor);
        if (draft < LIMIT) expect(colors.countColor, palette).toBe(colors.sendColor);
        else expect(colors.countColor, palette).toBe(colors.gaugeColor);
        if (contrast !== 'normal') {
          expect(ratio, palette).toBeGreaterThanOrEqual(draft < LIMIT ? 6.7 : 7.8);
        } else if (draft === LIMIT && theme === 'dark') {
          expect(ratio, palette).toBeGreaterThanOrEqual(7.8);
        }
      }
    }
    expectNoPageErrors(page);
  });

  test('keeps the limit feedback in forced colors and with reduced motion', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Forced colors emulation is Chromium-only here');
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await openComposer(page);
    await setDraft(page, 465);
    const forced = await page.evaluate(() => {
      const wrapper = document.querySelector<HTMLElement>(
        '.chat-drawer-input .chat-input-wrapper',
      )!;
      const count = document.getElementById('chat-limit-count')!;
      const after = getComputedStyle(wrapper, '::after');
      const box = count.getBoundingClientRect();
      return {
        adjust: after.getPropertyValue('forced-color-adjust'),
        gauge: after.backgroundColor,
        countColor: getComputedStyle(count).color,
        countBox: box.width > 0 && box.height > 0,
        composer: getComputedStyle(document.querySelector('.chat-drawer-input')!).backgroundColor,
      };
    });
    expect(forced.adjust).not.toBe('none');
    expect(forced.countBox).toBe(true);
    await expect(page.locator('#chat-limit-count .chat-limit-count-value')).toHaveText('35');
    expect(forced.countColor).not.toBe(forced.composer);
    // The gauge keeps its system colour (Highlight) instead of the page's.
    expect(forced.gauge).not.toBe('rgba(0, 0, 0, 0)');
    expect(forced.gauge).not.toBe(forced.composer);
    // More contrast draws the gauge in the warning mark colour, which is
    // LinkText here, the focus line's own colour: it stays on Highlight.
    const more = await page.evaluate(() => {
      const root = document.documentElement;
      const before = root.getAttribute('data-contrast');
      root.setAttribute('data-contrast', 'more');
      const wrapper = document.querySelector<HTMLElement>(
        '.chat-drawer-input .chat-input-wrapper',
      )!;
      const found = {
        gauge: getComputedStyle(wrapper, '::after').backgroundColor,
        focus: getComputedStyle(wrapper).borderBottomColor,
      };
      if (before === null) root.removeAttribute('data-contrast');
      else root.setAttribute('data-contrast', before);
      return found;
    });
    expect(more.gauge).toBe(forced.gauge);
    expect(more.gauge).not.toBe(more.focus);

    // Read settled colours from here on.
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
    await setDraft(page, LIMIT);
    // Zero keeps the OS warning foreground (LinkText), not the Highlight fill.
    await expect(page.locator('#chat-limit-count')).toHaveCSS('color', forced.countColor);
    const rest = await underline(page);
    await page.keyboard.type('z');
    const hit = await underline(page);
    // Reduced motion: the red flash without the shake.
    expect(hit.classes).toContain('limit-flash');
    expect(hit.shakes).toBe(0);
    // The full gauge (Highlight) steps aside for the underline itself
    // (ButtonText), so the hit shows as a change on the line. The two system
    // colours can be about as light as each other, so the line also turns
    // into dashes.
    expect(rest.barOpacity).toBe('1');
    expect(hit.barOpacity).toBe('0');
    expect(hit.shown).not.toBe(rest.shown);
    expect(hit.shown).not.toBe(hit.surface);
    expect(rest.lineStyle).toBe('solid');
    expect(hit.lineStyle).toBe('dashed');
    await expect(page.locator('#chat-limit-status')).toHaveText('Message length limit reached');
    expectNoPageErrors(page);
  });

  test('flashes the underline itself, apart from the gauge, in every palette', async ({ page }) => {
    await openComposer(page);
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
    // The gauge is amber; more contrast draws it in the warning mark colour,
    // which keeps 3:1 on the composer there (its filled colour was 2.24:1 in
    // dark more contrast).
    const gauge: Record<string, string> = {
      'dark normal': 'rgb(245, 158, 11)',
      'light normal': 'rgb(245, 158, 11)',
      'dark more': 'rgb(245, 158, 11)',
      'light more': 'rgb(107, 65, 0)',
    };
    for (const [theme, contrast] of [
      ['dark', 'normal'],
      ['light', 'normal'],
      ['dark', 'more'],
      ['light', 'more'],
    ] as const) {
      const palette = `${theme} ${contrast}`;
      await page.evaluate(
        ([themeName, contrastName]) => {
          document.documentElement.setAttribute('data-theme', themeName);
          document.documentElement.setAttribute('data-contrast', contrastName);
        },
        [theme, contrast] as const,
      );
      await setDraft(page, LIMIT);
      const rest = await underline(page);
      await page.keyboard.type('z');
      const hit = await underline(page);
      expect(hit.classes, palette).toContain('limit-flash');
      expect(rest.barOpacity, palette).toBe('1');
      expect(rest.shown, palette).toBe(gauge[palette]);
      if (contrast === 'more') {
        expect(contrastRatio(rest.shown, rest.surface), palette).toBeGreaterThanOrEqual(3);
      }
      expect(hit.barOpacity, palette).toBe('0');
      expect(hit.shown, palette).not.toBe(rest.shown);
      // The red line (--danger-foreground) keeps 3:1 on the composer.
      expect(contrastRatio(hit.shown, hit.surface), palette).toBeGreaterThanOrEqual(3);
      // Only forced colors draw it dashed.
      expect(hit.lineStyle, palette).toBe('solid');
    }
    // More contrast from the system setting draws the gauge the same way.
    await page.emulateMedia({ contrast: 'more' });
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      document.documentElement.removeAttribute('data-contrast');
    });
    await setDraft(page, LIMIT);
    const system = await underline(page);
    expect(system.shown).toBe(gauge['dark more']);
    expect(contrastRatio(system.shown, system.surface)).toBeGreaterThanOrEqual(3);
    expectNoPageErrors(page);
  });

  test('keeps a toast above the composer in the chat sheet and the desktop panel', async ({
    page,
  }) => {
    // The real layouts: the phone sheet opens, and the desktop panel, always
    // on screen, never does.
    await openComposer(page, { panel: true });
    const desktop = await isDesktopLayout(page);
    expect(
      await page.locator('#chat-drawer').evaluate((drawer) => drawer.classList.contains('open')),
    ).toBe(!desktop);
    const place = async (): Promise<{
      bottom: string;
      gap: number;
      shown: boolean;
      animations: number;
    }> =>
      page.evaluate(() => {
        const toast = document.getElementById('toast')!;
        const pill = document.getElementById('toast-msg')!.getBoundingClientRect();
        const composer = document.querySelector('.chat-drawer-input')!.getBoundingClientRect();
        return {
          bottom: getComputedStyle(toast).bottom,
          gap: composer.top - pill.bottom,
          shown: toast.classList.contains('show'),
          animations: toast.getAnimations().length,
        };
      });
    /** A cut paste's toast, once it has risen into place, 16px above the composer. */
    const expectToastAboveComposer = async (): Promise<void> => {
      // The composer's ResizeObserver can update bottom after an earlier
      // frame had no animations. Require the visible, settled geometry in
      // one observation instead of accepting that transient empty animation list.
      await expect
        .poll(async () => {
          const { shown, animations, gap } = await place();
          return shown && animations === 0 ? Math.abs(gap - 16) : Infinity;
        })
        .toBeLessThanOrEqual(8);
    };
    // A short draft leaves a toast at its usual place.
    await setDraft(page, 20);
    await expect.poll(async () => (await place()).bottom).toBe('110px');
    // A cut paste grows the draft to its tallest; its toast keeps above it
    // instead of covering the first lines.
    await setDraft(page, 450);
    await paste(page, 'b'.repeat(100));
    await expectToastAboveComposer();
    expect((await probe(page)).toasts).toEqual(['Message truncated to 500 characters']);

    // A change of padding alone: an open keyboard drops the home indicator's
    // inset from the composer, and closing it gives the inset back. The
    // desktop layout redefines --safe-bottom on <body>.
    const setInset = (inset: string | null): Promise<void> =>
      page.evaluate((value) => {
        for (const element of [document.documentElement, document.body]) {
          if (value === null) element.style.removeProperty('--safe-bottom');
          else element.style.setProperty('--safe-bottom', value);
        }
        document.documentElement.classList.toggle('keyboard-open', value !== null);
      }, inset);
    try {
      await setInset('34px');
      await setDraft(page, 450);
      await paste(page, 'c'.repeat(100));
      await expectToastAboveComposer();
      await page.evaluate(() => document.documentElement.classList.remove('keyboard-open'));
      // Past the composer's 0.25s padding transition.
      await page.waitForTimeout(400);
      await paste(page, 'zz');
      await expectToastAboveComposer();
    } finally {
      await setInset(null);
    }

    // Closing the phone sheet puts a toast back at its usual place. The half
    // sheet's top edge sits at the backdrop's centre, where a click lands, so
    // the tap is dispatched.
    if (!desktop) {
      await page.locator('#chat-backdrop').dispatchEvent('click');
      await expect(page.locator('#chat-drawer')).not.toHaveClass(/\bopen\b/u);
      await expect.poll(async () => (await place()).bottom).toBe('110px');
    }
    expectNoPageErrors(page);
  });

  for (const viewport of [
    { name: 'phone sheet', width: 390, height: 844 },
    { name: 'desktop panel', width: 1440, height: 1000 },
  ]) {
    for (const direction of ['ltr', 'rtl'] as const) {
      test(`keeps 100, 35 and 1 below clear and beside send (${viewport.name}, ${direction})`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await openComposer(page, { panel: true });
        await page.evaluate((dir) => document.documentElement.setAttribute('dir', dir), direction);
        const clearButton = page.locator('.clearable-editor-button[aria-controls="chat-input"]');
        const inputHeights: number[] = [];
        for (const shape of ['one line', 'wrapped'] as const) {
          // Zero-width spaces count toward the limit without widening a line.
          // This exercises the short editor without changing its CSS geometry.
          const draft = (length: number): string =>
            shape === 'one line' ? 'a' + '\u200b'.repeat(length - 1) : 'a'.repeat(length);
          await setDraft(page, 399, draft(399));
          await expect(page.locator('#chat-limit-count')).toBeHidden();
          await expect(clearButton).toBeVisible();
          const before = await countLayout(page);

          for (const remaining of [100, 35, 1]) {
            await setDraft(page, LIMIT - remaining, draft(LIMIT - remaining));
            await expect(page.locator('.chat-limit-count-value')).toHaveText(String(remaining));
            // Clear-button positioning follows the editor's next layout frame.
            // The count follows its horizontal axis and the arrow's height.
            await expect
              .poll(
                async () => {
                  const layout = await countLayout(page);
                  return layout.clearGlyph
                    ? Math.max(
                        Math.abs(
                          (layout.count.left + layout.count.right) / 2 -
                            (layout.clearGlyph.left + layout.clearGlyph.right) / 2,
                        ),
                        Math.abs(
                          (layout.count.top + layout.count.bottom) / 2 -
                            (layout.arrow.top + layout.arrow.bottom) / 2,
                        ),
                      )
                    : Infinity;
                },
                { message: `${shape}, ${remaining}: below clear / beside send alignment` },
              )
              .toBeLessThanOrEqual(0.5);
            const layout = await countLayout(page);
            expectCountBesideSend(layout);
            if (remaining === 100) inputHeights.push(layout.input.bottom - layout.input.top);
            // Showing or shortening the number neither rewraps the editor nor
            // shifts either action horizontally or shrinks their hit areas.
            expect(layout.input.width).toBe(before.input.width);
            expect(layout.inputText).toEqual(before.inputText);
            expect(layout.send.left).toBe(before.send.left);
            expect(layout.send.width).toBe(before.send.width);
            expect(layout.send.bottom - layout.send.top).toBe(before.send.bottom - before.send.top);
            expect(layout.clear!.left).toBe(before.clear!.left);
            expect(layout.clear!.width).toBe(before.clear!.width);
            expect(layout.clear!.bottom - layout.clear!.top).toBe(
              before.clear!.bottom - before.clear!.top,
            );
            expect(layout.clearHit).toBe(true);
            expect(layout.sendHit).toBe(true);
            if (direction === 'rtl') {
              expect(layout.send.right).toBeLessThanOrEqual(layout.input.left + 0.5);
            } else {
              expect(layout.send.left).toBeGreaterThanOrEqual(layout.input.right - 0.5);
            }
            const origin = await page.evaluate(
              () =>
                getComputedStyle(
                  document.querySelector<HTMLElement>('.chat-drawer-input .chat-input-wrapper')!,
                  '::after',
                ).transformOrigin,
            );
            // The gauge still grows from the reading edge in either direction.
            expect(Number.parseFloat(origin)).toBeCloseTo(
              direction === 'rtl' ? layout.wrapper.width : 0,
              0,
            );
          }
          await clearButton.click();
          await expect(page.locator('#chat-input')).toHaveText('');
          await expect(page.locator('#chat-input')).toBeFocused();
        }
        expect(inputHeights[0], 'the fixtures exercise distinct editor heights').toBeLessThan(
          inputHeights[1]!,
        );
        expectNoPageErrors(page);
      });
    }
  }

  test.describe('IME composition (Chromium CDP)', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'Playwright has no WebKit IME API');

    async function compose(cdp: CDPSession, text: string, at = text.length): Promise<void> {
      await cdp.send('Input.imeSetComposition', { text, selectionStart: at, selectionEnd: at });
    }

    async function commit(cdp: CDPSession, text: string): Promise<void> {
      await cdp.send('Input.insertText', { text });
    }

    test('lets Korean, Japanese and Chinese finish composing and trims only the commit', async ({
      page,
      context,
    }) => {
      await openComposer(page);
      const cdp = await context.newCDPSession(page);

      // Chinese: the pinyin runs past 500 while composing; 你好 fits.
      await setDraft(page, 497);
      await clearProbe(page);
      for (const reading of ['n', 'ni', 'nih', 'niha', 'nihao']) await compose(cdp, reading);
      const composing = await composerState(page);
      expect(composing.text).toBe('a'.repeat(497) + 'nihao');
      expect(composing.classes).not.toContain('limit-over');
      expect(composing.count).toBe('0');
      await commit(cdp, '你好');
      let state = await composerState(page);
      expect(state.text).toBe('a'.repeat(497) + '你好');
      expect(state.classes).not.toContain('limit-flash');

      // Japanese: 今日は lands whole at exactly 500.
      await setDraft(page, 497);
      for (const reading of ['き', 'きょ', 'きょう', 'きょうは', '今日は'])
        await compose(cdp, reading);
      await commit(cdp, '今日は');
      state = await composerState(page);
      expect(state.text).toBe('a'.repeat(497) + '今日は');
      expect(state.classes).not.toContain('limit-flash');

      // Korean at 499: the syllable fits.
      await setDraft(page, 499);
      for (const jamo of ['ㄱ', '가']) await compose(cdp, jamo);
      await commit(cdp, '가');
      expect((await composerState(page)).text).toBe('a'.repeat(499) + '가');

      // Korean at 500: shown while composing, cut at commit.
      await setDraft(page, LIMIT);
      await compose(cdp, 'ㄱ');
      expect((await composerState(page)).text).toBe('a'.repeat(LIMIT) + 'ㄱ');
      await compose(cdp, '가');
      await commit(cdp, '가');
      state = await composerState(page);
      expect(state.text).toBe('a'.repeat(LIMIT));
      expect(state.classes).toContain('limit-flash');
      expect(state.count).toBe('0');

      // A conversion with its cursor at the start never deletes committed text.
      await setDraft(page, 499, 'a'.repeat(494) + 'WXYZ!');
      await compose(cdp, 'ありがとう', 0);
      await commit(cdp, 'ありがとう');
      expect((await composerState(page)).text).toBe('a'.repeat(494) + 'WXYZ!あ');

      const seen = await probe(page);
      // No focus bounce through #chat-ime-dummy, and every composition ends.
      expect(seen.focus).toEqual([]);
      const starts = seen.composition.filter((type) => type === 'compositionstart').length;
      expect(seen.composition.filter((type) => type === 'compositionend')).toHaveLength(starts);
      expect((await composerState(page)).active).toBe('chat-input');
      await cdp.detach();
      expectNoPageErrors(page);
    });

    test('leaves the Enter that confirms Japanese unsent and defers a Korean one to the trimmed text', async ({
      page,
      context,
    }) => {
      await openComposer(page);
      const cdp = await context.newCDPSession(page);
      const truncated = async (): Promise<string[]> =>
        (await probe(page)).toasts.filter((text) => text.includes('truncated'));

      // The Enter that confirms Japanese sends nothing. The next one sends the
      // commit whole, and nothing is said.
      await setDraft(page, LIMIT - 3);
      await clearProbe(page);
      for (const reading of ['き', 'きょ', 'きょう']) await compose(cdp, reading);
      await page.keyboard.press('Enter');
      await commit(cdp, '今日は');
      await page.waitForTimeout(150);
      expect((await probe(page)).sent).toEqual([]);
      await page.keyboard.press('Enter');
      await expect
        .poll(async () => (await probe(page)).sent)
        .toEqual(['a'.repeat(LIMIT - 3) + '今日は']);
      expect(await truncated()).toEqual([]);

      // Japanese at 498: 日本語 is cut to 日本. Enter at once clears the
      // composer before the cut could be seen, so the send says so.
      await page.waitForTimeout(SETTLED_MS);
      await setDraft(page, LIMIT - 2);
      await clearProbe(page);
      for (const reading of ['に', 'にほ', 'にほん', 'にほんご']) await compose(cdp, reading);
      await page.keyboard.press('Enter');
      await commit(cdp, '日本語');
      await page.keyboard.press('Enter');
      await expect
        .poll(async () => (await probe(page)).sent)
        .toEqual(['a'.repeat(LIMIT - 2) + '日本']);
      expect(await truncated()).toEqual(['Message truncated to 500 characters']);

      // Korean at 500: nothing of the syllable fits.
      await page.waitForTimeout(SETTLED_MS);
      await setDraft(page, LIMIT);
      await clearProbe(page);
      await compose(cdp, 'ㄱ');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      expect((await probe(page)).sent).toEqual([]);
      await commit(cdp, 'ㄱ');
      await expect.poll(async () => (await probe(page)).sent).toEqual(['a'.repeat(LIMIT)]);
      await expect.poll(async () => (await composerState(page)).text).toBe('');
      expect(await truncated()).toEqual(['Message truncated to 500 characters']);
      // Nothing from the cut syllable comes back in the next message.
      await page.keyboard.type('b');
      expect((await composerState(page)).text).toBe('b');
      await cdp.detach();
      expectNoPageErrors(page);
    });

    test('says the message was cut when Enter follows a trimmed commit at once', async ({
      page,
      context,
    }) => {
      await openComposer(page);
      const cdp = await context.newCDPSession(page);
      // Android keyboards confirm the word first, then send Enter, so this
      // Enter is not part of the composition.
      await setDraft(page, LIMIT - 3);
      await clearProbe(page);
      for (const reading of ['h', 'he', 'hel', 'hell', 'hello']) await compose(cdp, reading);
      await commit(cdp, 'hello');
      await page.keyboard.press('Enter');
      const kept = `${'a'.repeat(LIMIT - 3)}hel`;
      await expect.poll(async () => (await probe(page)).sent).toEqual([kept]);
      expect((await probe(page)).toasts.filter((text) => text.includes('truncated'))).toEqual([
        'Message truncated to 500 characters',
      ]);
      await cdp.detach();
      expectNoPageErrors(page);
    });

    test('lets undo bring back a trimmed commit and marks the text over the limit', async ({
      page,
      context,
    }) => {
      await openComposer(page);
      const cdp = await context.newCDPSession(page);
      await setDraft(page, LIMIT);
      await compose(cdp, '가');
      await commit(cdp, '가');
      expect((await composerState(page)).text).toBe('a'.repeat(LIMIT));
      await page.keyboard.press('ControlOrMeta+Z');
      const over = await composerState(page);
      // The trim is its own undo step; undo is never trimmed again.
      expect(over.text).toBe('a'.repeat(LIMIT) + '가');
      expect(over.classes).toContain('limit-over');
      expect(over.count).toBe('-1');
      await expect(page.locator('#chat-input')).toHaveAccessibleDescription(
        'Message length limit reached',
      );
      await cdp.detach();
      expectNoPageErrors(page);
    });

    test('keeps the limit after the clear button ends a composition without a compositionend', async ({
      page,
      context,
    }) => {
      await openComposer(page);
      const cdp = await context.newCDPSession(page);
      await resetComposer(page);
      await page.keyboard.type('hello ');
      for (const jamo of ['ㄱ', '가']) await compose(cdp, jamo);
      // The clear button keeps focus in the composer, and Chromium drops the
      // composition with the text and fires no compositionend.
      await page.locator('button.clearable-editor-button[aria-controls="chat-input"]').click();
      expect((await composerState(page)).text).toBe('');
      await page.keyboard.insertText('a'.repeat(LIMIT + 100));
      const state = await composerState(page);
      expect(state.text).toBe('a'.repeat(LIMIT));
      expect(state.classes).toContain('limit-flash');
      expect(state.active).toBe('chat-input');
      await cdp.detach();
      expectNoPageErrors(page);
    });

    test('lets a composition commit as focus leaves without pulling focus back', async ({
      page,
      context,
    }) => {
      await openComposer(page);
      const cdp = await context.newCDPSession(page);
      await setDraft(page, LIMIT);
      await clearProbe(page);
      await compose(cdp, 'ㄱ');
      await compose(cdp, '가');
      // Focus moves on mid-composition. Chromium confirms the syllable while
      // the composer still has focus, so the commit is cut before the blur; a
      // commit after the blur stays marked over the limit (chat.test.ts).
      await page.locator('#chat-messages').focus();
      const state = await composerState(page);
      expect(state.active).toBe('chat-messages');
      expect(state.text).toBe('a'.repeat(LIMIT));
      expect(state.classes).not.toContain('limit-over');
      const seen = await probe(page);
      expect(seen.focus).toEqual(['focusout:chat-input']);
      expect(seen.composition).toEqual(['compositionstart', 'compositionend']);
      await cdp.detach();
      expectNoPageErrors(page);
    });
  });

  test.describe('in a room (Chromium)', () => {
    test.skip(
      ({ browserName }) => browserName !== 'chromium',
      'Needs CDP composition and WebRTC, which this WebKit build lacks',
    );

    test('sends whole characters, so the sender and the host show the same text', async ({
      browser,
    }) => {
      const pair = await createHostGuestContexts(browser);
      try {
        await connectHostAndGuest(pair.hostPage, pair.guestPage);
        const guest = pair.guestPage;
        await openChatDrawer(guest);
        await guest.locator('#chat-input').focus();
        const cdp = await pair.guestContext.newCDPSession(guest);
        const kept = 'a'.repeat(LIMIT - 1);
        await setDraft(guest, LIMIT - 1);
        // The emoji commit does not fit whole, so it is trimmed; undo brings it
        // back past the limit, and the send path must not split it either.
        await cdp.send('Input.imeSetComposition', {
          text: GRIN,
          selectionStart: GRIN.length,
          selectionEnd: GRIN.length,
        });
        await cdp.send('Input.insertText', { text: GRIN });
        expect((await composerState(guest)).text).toBe(kept);
        await guest.keyboard.press('ControlOrMeta+Z');
        expect((await composerState(guest)).text).toBe(kept + GRIN);
        await guest.keyboard.press('Enter');
        await expect(guest.locator('#toast')).toContainText('Message truncated to 500 characters');
        for (const page of [guest, pair.hostPage]) {
          await expect(
            page.locator('#chat-messages .chat-group:not(.system) .chat-text'),
          ).toHaveText([kept]);
        }
        await cdp.detach();
      } finally {
        await cleanupContexts(pair);
      }
    });
  });
});
