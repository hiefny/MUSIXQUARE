/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cycleFocusWithin, getFocusableWithin, wrapFocusWithin } from '../dom.ts';

const ROW_HEIGHT = 74;
const LIST_HEIGHT = 300;

/** jsdom lays nothing out: every row reports its place in the scrolled list. */
function mountDialog(rowCount: number) {
  document.body.innerHTML = `
    <div id="dialog">
      <div id="list"></div>
      <div id="bar" style="position: sticky"><button id="add"></button></div>
    </div>
  `;
  const dialog = document.getElementById('dialog')!;
  const list = document.getElementById('list')!;
  const rect = (element: HTMLElement, top: () => number, height: number) =>
    vi
      .spyOn(element, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(0, top(), 300, height));
  let offset = 0;
  Object.defineProperty(list, 'scrollTop', {
    get: () => offset,
    set: (value: number) => {
      offset = Math.min(Math.max(0, value), rowCount * ROW_HEIGHT - LIST_HEIGHT);
    },
  });
  vi.spyOn(list, 'clientHeight', 'get').mockReturnValue(LIST_HEIGHT);
  rect(list, () => 100, LIST_HEIGHT);
  // jsdom does not know scroll-padding; the browser computes it from the sheet.
  const realStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
    if (element !== list) return realStyle(element);
    return {
      overflowY: 'auto',
      scrollPaddingTop: '34px',
      scrollPaddingBottom: '34px',
    } as CSSStyleDeclaration;
  });
  for (let index = 0; index < rowCount; index++) {
    const row = document.createElement('button');
    list.append(row);
    rect(row, () => 100 + index * ROW_HEIGHT - list.scrollTop, ROW_HEIGHT);
  }
  return { dialog, list };
}

function pressTab(dialog: HTMLElement, shiftKey = false): void {
  cycleFocusWithin(
    new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true }),
    [...dialog.querySelectorAll('button')],
    dialog,
  );
}

describe('Tab inside a window', () => {
  beforeEach(() => {
    document.documentElement.scrollTop = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('scrolls the list, clear of its faded edges, to the row it reaches', () => {
    const { dialog, list } = mountDialog(8);
    pressTab(dialog);
    pressTab(dialog);
    pressTab(dialog);
    expect(list.scrollTop).toBe(0);

    // The fourth row ends 34px above the list's end at 4 * 74 - (300 - 34).
    pressTab(dialog);
    expect(list.scrollTop).toBe(30);
    for (let index = 0; index < 4; index++) pressTab(dialog);
    expect(document.activeElement).toBe(list.lastElementChild);
    expect(list.scrollTop).toBe(8 * ROW_HEIGHT - LIST_HEIGHT);

    // Back up, a row stays put until it would pass the upper edge.
    pressTab(dialog, true);
    expect(list.scrollTop).toBe(8 * ROW_HEIGHT - LIST_HEIGHT);
    for (let index = 0; index < 3; index++) pressTab(dialog, true);
    expect(list.scrollTop).toBe(3 * ROW_HEIGHT - 34);
  });

  it('reaches every kind of control and wraps only at the ends', () => {
    document.body.innerHTML = `
      <div id="window" tabindex="-1">
        <input id="first">
        <button hidden>Hidden</button>
        <button disabled>Disabled</button>
        <div aria-hidden="true"><button>Covered</button></div>
        <a id="link" href="/help">Help</a>
        <button id="last" aria-disabled="true">Says why it is off</button>
      </div>`;
    const container = document.getElementById('window')!;
    const press = (from: HTMLElement, shiftKey = false): string | null => {
      from.focus();
      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });
      wrapFocusWithin(event, getFocusableWithin(container), container);
      return event.defaultPrevented ? document.activeElement!.id : null;
    };
    const [first, link, last] = getFocusableWithin(container);
    expect([first?.id, link?.id, last?.id]).toEqual(['first', 'link', 'last']);

    expect(press(last!)).toBe('first');
    expect(press(first!, true)).toBe('last');
    // From the window itself the browser would step out of it backwards.
    expect(press(container, true)).toBe('last');
    // The browser moves between the ends.
    expect(press(first!)).toBeNull();
    expect(press(link!, true)).toBeNull();
  });

  it('leaves the page and a pinned button bar where they are', () => {
    const { dialog, list } = mountDialog(8);
    dialog.style.overflowY = 'auto';
    const add = document.getElementById('add')!;
    vi.spyOn(add, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 900, 100, 56));
    pressTab(dialog, true);
    expect(document.activeElement).toBe(add);
    expect([dialog.scrollTop, list.scrollTop, document.documentElement.scrollTop]).toEqual([
      0, 0, 0,
    ]);
  });
});
