/**
 * @vitest-environment jsdom
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { initChatCopyGestures } from '../chat-copy.ts';
import { copyTextToClipboardWithoutFocus } from '../dom.ts';
import { initHoverPointer } from '../hover-pointer.ts';
import { initKeyboardShortcuts } from '../keyboard-shortcuts.ts';

vi.mock('../dom.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../dom.ts')>()),
  copyTextToClipboardWithoutFocus: vi.fn(async () => true),
}));

const toggle = vi.fn();

function element(id: string): HTMLElement {
  return document.getElementById(id) as HTMLElement;
}

function pointerPress(target: HTMLElement): void {
  target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  target.focus();
}

function keydown(key: string, options: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

function keyup(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

beforeAll(() => {
  initHoverPointer();
  initKeyboardShortcuts();
  initChatCopyGestures();
});

beforeEach(() => {
  document.body.innerHTML = `
    <button id="next"><span id="next-icon"></span></button>
    <button id="other"></button>
    <div id="row" role="button" tabindex="0"></div>
    <input id="volume" type="range" />
    <input id="switch" type="checkbox" />
    <input id="field" type="text" />
    <select id="list"><option>1</option></select>
    <div id="bubble" class="chat-bubble" role="group" tabindex="0" data-chat-copy-text="hi"></div>
    <div id="dialog-overlay"><button id="confirm"></button></div>
  `;
  keyup(' ');
  bus.clear();
  toggle.mockClear();
  vi.mocked(copyTextToClipboardWithoutFocus).mockClear();
  bus.on('player:toggle-play', toggle);
});

describe('Space plays or pauses', () => {
  it('toggles once while the key is held and never scrolls the page', () => {
    expect(keydown(' ').defaultPrevented).toBe(true);
    for (let index = 0; index < 5; index += 1) {
      expect(keydown(' ', { repeat: true }).defaultPrevented).toBe(true);
    }
    expect(toggle).toHaveBeenCalledTimes(1);
    keyup(' ');
    keydown(' ');
    expect(toggle).toHaveBeenCalledTimes(2);
  });

  it.each(['next', 'row', 'switch', 'volume'])(
    'after a pointer pressed #%s, instead of pressing it again',
    (id) => {
      const pressed = vi.fn();
      element('row').addEventListener('keydown', (event) => {
        if (!event.defaultPrevented) pressed();
      });
      pointerPress(element(id));
      expect(keydown(' ').defaultPrevented).toBe(true);
      // Some engines click on the release.
      expect(keyup(' ').defaultPrevented).toBe(true);
      expect(toggle).toHaveBeenCalledTimes(1);
      expect(pressed).not.toHaveBeenCalled();
    },
  );

  it('after a press on an icon inside the button, and when a window hands focus back', () => {
    element('next-icon').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    element('next').focus();
    element('confirm').focus();
    pointerPress(element('confirm'));
    element('next').focus();
    keydown(' ');
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('after a render replaced the pressed control and moved its focus', () => {
    pointerPress(element('row'));
    const next = element('row').cloneNode() as HTMLElement;
    element('row').replaceWith(next);
    next.focus();
    keydown(' ');
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('after a click on a chat bubble, and copies the message only for a keyboard user', () => {
    pointerPress(element('bubble'));
    expect(keydown(' ').defaultPrevented).toBe(true);
    keyup(' ');
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(copyTextToClipboardWithoutFocus).not.toHaveBeenCalled();

    keydown('Tab');
    element('bubble').focus();
    keydown(' ');
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(copyTextToClipboardWithoutFocus).toHaveBeenCalledExactlyOnceWith('hi');
  });

  it('leaves the button to a person who reached it by keyboard or screen reader', () => {
    // A screen reader moves focus without a key.
    pointerPress(element('next'));
    element('other').focus();
    expect(keydown(' ').defaultPrevented).toBe(false);
    expect(keyup(' ').defaultPrevented).toBe(false);

    pointerPress(element('next'));
    keydown('Tab');
    element('next').focus();
    expect(keydown(' ').defaultPrevented).toBe(false);
    expect(toggle).not.toHaveBeenCalled();
  });

  it('works on a slider reached by keyboard, which has no use for Space', () => {
    keydown('Tab');
    element('volume').focus();
    keydown(' ');
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('leaves text, lists, open windows and modifier keys alone', () => {
    for (const id of ['field', 'list']) {
      pointerPress(element(id));
      expect(keydown(' ').defaultPrevented).toBe(false);
    }
    pointerPress(element('next'));
    expect(keydown(' ', { ctrlKey: true }).defaultPrevented).toBe(false);
    element('dialog-overlay').classList.add('show');
    pointerPress(element('confirm'));
    expect(keydown(' ').defaultPrevented).toBe(false);
    expect(toggle).not.toHaveBeenCalled();
  });
});
