import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';

import { compileClassicRuntimeForBrowserTest } from './classic-runtime-test-asset.ts';

const clearableScript = compileClassicRuntimeForBrowserTest('clearable-editors.js');
const adminStyles = readFileSync(resolve(process.cwd(), 'public/admin.css'), 'utf8');
const eventStyles = readFileSync(resolve(process.cwd(), 'public/events/event.css'), 'utf8');

function visibleRect(): DOMRect {
  return {
    x: 20,
    y: 30,
    top: 30,
    right: 260,
    bottom: 86,
    left: 20,
    width: 240,
    height: 56,
    toJSON: () => ({}),
  };
}

describe('standalone clearable text editors', () => {
  it('shares the main input contract across event and admin controls', async () => {
    const dom = new JSDOM(
      `<!doctype html><html lang="ko"><body>
        <input id="text" type="text" value="abc">
        <input id="search" type="search" value="abc">
        <input id="email" type="email" value="abc@example.com">
        <input id="tel" type="tel" value="123">
        <input id="url" type="url" value="https://example.com">
        <textarea id="textarea">abc</textarea>
        <div id="editable" contenteditable="plaintext-only">abc</div>
        <input id="password" type="password" value="secret">
        <input id="number" type="number" value="12">
        <input id="readonly" type="text" value="abc" readonly>
        <input id="disabled" type="text" value="abc" disabled>
        <input id="opt-out" type="text" value="abc" data-clearable="false">
        <div aria-hidden="true"><input id="hidden-owner" type="text" value="abc"></div>
      </body></html>`,
      {
        pretendToBeVisual: true,
        runScripts: 'outside-only',
        url: 'https://musixquare.com/events/example',
      },
    );
    const { document } = dom.window;
    const rect = visibleRect();
    const rectSpy = vi
      .spyOn(dom.window.HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(rect);
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => null,
    });
    Object.defineProperty(dom.window, 'requestAnimationFrame', {
      configurable: true,
      value: (callback: FrameRequestCallback) => {
        dom.window.queueMicrotask(() => callback(dom.window.performance.now()));
        return 1;
      },
    });

    dom.window.eval(clearableScript);

    const eligibleIds = ['text', 'search', 'email', 'tel', 'url', 'textarea', 'editable'];
    expect(document.querySelectorAll('.clearable-editor-button')).toHaveLength(eligibleIds.length);
    for (const id of eligibleIds) {
      const editor = document.getElementById(id);
      const button = editor?.nextElementSibling;
      expect(button).toBeInstanceOf(dom.window.HTMLButtonElement);
      expect(button?.getAttribute('aria-controls')).toBe(id);
      expect(button?.getAttribute('aria-label')).toBe('입력 내용 지우기');
      expect(button?.hasAttribute('title')).toBe(false);
      expect((button as HTMLElement | null)?.style.width).toBe('44px');
      expect((button as HTMLElement | null)?.style.height).toBe('44px');
    }
    for (const id of ['password', 'number', 'readonly', 'disabled', 'opt-out', 'hidden-owner']) {
      expect(document.getElementById(id)?.nextElementSibling?.className ?? '').not.toContain(
        'clearable-editor-button',
      );
    }

    const input = document.getElementById('text') as HTMLInputElement;
    const inputEvents: string[] = [];
    input.addEventListener('input', () => inputEvents.push('input'));
    input.addEventListener('change', () => inputEvents.push('change'));
    (input.nextElementSibling as HTMLButtonElement).click();
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(inputEvents).toEqual(['input', 'change']);
    expect(input.nextElementSibling?.className ?? '').not.toContain('clearable-editor-button');

    await Promise.resolve();
    await Promise.resolve();
    const settledRectReads = rectSpy.mock.calls.length;
    const unrelatedRow = document.createElement('div');
    unrelatedRow.textContent = 'updated admin metric';
    document.body.append(unrelatedRow);
    unrelatedRow.dispatchEvent(new dom.window.Event('transitionend', { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(rectSpy).toHaveBeenCalledTimes(settledRectReads);

    const dynamic = document.createElement('input');
    dynamic.type = 'text';
    dynamic.value = 'dynamic';
    document.body.append(dynamic);
    await vi.waitFor(() => {
      expect(dynamic.nextElementSibling?.className).toContain('clearable-editor-button');
    });

    document.documentElement.lang = 'en';
    await vi.waitFor(() => {
      expect(dynamic.nextElementSibling?.getAttribute('aria-label')).toBe('Clear input');
      expect(dynamic.nextElementSibling?.hasAttribute('title')).toBe(false);
    });
  });

  it('keeps the button on its field when something above pushes the field down', async () => {
    const dom = new JSDOM(
      `<!doctype html><html lang="en"><body>
        <section id="above" hidden></section>
        <label id="field"><span>Search rooms</span><input type="search" value="000001"></label>
        <label id="anchored" style="position: absolute"><input type="text" value="abc"></label>
      </body></html>`,
      { pretendToBeVisual: true, runScripts: 'outside-only', url: 'https://musixquare.com/admin' },
    );
    vi.spyOn(dom.window.HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      visibleRect(),
    );
    dom.window.eval(clearableScript);

    // The button is placed inside the element that holds the field, so the
    // browser moves both together.
    for (const id of ['field', 'anchored']) {
      const holder = dom.window.document.getElementById(id)!;
      expect(holder.querySelector('.clearable-editor-button')).not.toBeNull();
    }
    const position = (id: string) =>
      dom.window.getComputedStyle(dom.window.document.getElementById(id)!).position;
    expect(position('field')).toBe('relative');
    expect(position('anchored')).toBe('absolute');
  });

  it('looks at the fields again after a reset and after the page changed its length', async () => {
    const dom = new JSDOM(
      `<!doctype html><html lang="en"><body>
        <form><input id="number" type="text"></form>
        <input id="label" type="text" value="Label">
      </body></html>`,
      { pretendToBeVisual: true, runScripts: 'outside-only', url: 'https://musixquare.com/admin' },
    );
    const { document } = dom.window;
    let pageResized!: (records: { target: Element }[]) => void;
    const observed: Element[] = [];
    Object.defineProperty(dom.window, 'ResizeObserver', {
      value: class {
        constructor(callback: typeof pageResized) {
          pageResized = callback;
        }
        observe(target: Element): void {
          observed.push(target);
        }
        unobserve(): void {}
      },
    });
    let rect = { ...visibleRect(), top: 5000, bottom: 5056 };
    vi.spyOn(dom.window.HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => rect,
    );
    dom.window.eval(clearableScript);
    const buttonOf = (id: string) =>
      document
        .getElementById(id)!
        .parentElement!.querySelector<HTMLButtonElement>(`[aria-controls="${id}"]`);

    expect(buttonOf('label')!.hidden).toBe(true);
    rect = visibleRect();
    expect(observed).toContain(document.body);
    pageResized([{ target: document.body }]);
    await vi.waitFor(() => expect(buttonOf('label')!.hidden).toBe(false));

    const number = document.getElementById('number') as HTMLInputElement;
    number.value = '000005';
    number.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(buttonOf('number')).not.toBeNull());
    number.form!.reset();
    await vi.waitFor(() => expect(buttonOf('number')).toBeNull());
  });

  it('clears a field as an edit that undo can take back', () => {
    const dom = new JSDOM(
      `<!doctype html><html lang="en"><body>
        <textarea>A long announcement</textarea><input type="email" value="a@example.com">
      </body></html>`,
      { pretendToBeVisual: true, runScripts: 'outside-only', url: 'https://musixquare.com/admin' },
    );
    const { document } = dom.window;
    vi.spyOn(dom.window.HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      visibleRect(),
    );
    let refuse = false;
    const commands: unknown[] = [];
    // jsdom has no editing commands; this one deletes the selection of a field.
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: (command: string) => {
        const field = document.activeElement as HTMLTextAreaElement;
        commands.push([command, field.selectionEnd! - field.selectionStart!]);
        if (!refuse) field.setRangeText('');
        return !refuse;
      },
    });
    dom.window.eval(clearableScript);
    const text = document.querySelector('textarea')!;
    const clear = () => (text.nextElementSibling as HTMLButtonElement).click();
    const written = vi.spyOn(dom.window.HTMLTextAreaElement.prototype, 'value', 'set');

    clear();
    expect(commands).toEqual([['delete', 'A long announcement'.length]]);
    expect(text.value).toBe('');
    expect(written).not.toHaveBeenCalled();

    // Without the command the field is still emptied.
    refuse = true;
    text.value = 'again';
    text.dispatchEvent(new dom.window.Event('focusin', { bubbles: true }));
    return vi.waitFor(() => {
      clear();
      expect(text.value).toBe('');
    });
  });

  it.each([
    ['admin', adminStyles],
    ['event', eventStyles],
  ])('keeps a small glyph inside a 44px touch target in %s styles', (_surface, styles) => {
    expect(styles).toMatch(/\.clearable-editor-button\s*\{[^}]*position: absolute;/su);
    expect(styles).not.toContain('.clearable-editor-button::before');
    expect(styles).not.toMatch(/\.clearable-editor-button\s*\{[^}]*box-shadow:/su);
    expect(styles).toMatch(
      /\.clearable-editor-button svg\s*\{[^}]*width: 16px;[^}]*height: 16px;/su,
    );
    expect(styles).toContain('var(--clearable-editor-reserved-space, 48px)');
    expect(styles).toContain('.clearable-editor-button:focus-visible');
  });
});
