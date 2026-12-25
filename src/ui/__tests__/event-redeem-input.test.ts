import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const eventStyles = readFileSync(resolve('public/events/event.css'), 'utf8');

function ruleDeclarations(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const body = eventStyles.match(new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, 'mu'))?.[1];
  if (body === undefined) throw new Error(`Missing rule ${selector}`);
  return Object.fromEntries(
    body
      .split(';')
      .map((declaration) => declaration.split(':').map((part) => part.trim()))
      .filter((parts): parts is [string, string] => parts.length === 2 && parts[0] !== ''),
  );
}

describe('event page text', () => {
  it('marks a focused field with its border alone, and with a ring in forced colors', () => {
    expect(ruleDeclarations('.text-input:focus')['border-color']).toBe('var(--primary)');
    // Forced colors repaint a transparent outline; `none` would leave no mark.
    expect(ruleDeclarations('.text-input:focus-visible')).toEqual({
      'outline-color': 'transparent',
    });
  });

  it('gives a long event name two lines instead of cutting it at the edge', () => {
    const name = ruleDeclarations('.event-name');
    expect(name['white-space']).toBeUndefined();
    expect(name).toMatchObject({
      display: '-webkit-box',
      overflow: 'hidden',
      'overflow-wrap': 'anywhere',
      '-webkit-line-clamp': '2',
      '-webkit-box-orient': 'vertical',
    });
  });
});

describe('event redeem code field', () => {
  // Owner report (2026-10-20): the hint sat low in Chromium, which places the
  // placeholder on the typed text's baseline. The empty field uses the hint's size.
  it('sizes the empty field like its hint so the hint stays centered', () => {
    const hint = ruleDeclarations('.redeem-input::placeholder');
    const empty = ruleDeclarations('.redeem-input:placeholder-shown');

    for (const property of ['font-size', 'font-weight', 'letter-spacing']) {
      expect(empty[property], property).toBe(hint[property]);
    }
  });

  it('keeps the whole example code in view on a narrow phone', () => {
    const size = ruleDeclarations('.redeem-input::placeholder')['font-size']!.replace(/\s+/gu, ' ');
    const [, reserved, hintWidth] = size.match(
      /^min\( 15px, calc\(\(min\(100vw, 520px\) - var\(--safe-left\) - var\(--safe-right\) - (\d+)px\) \/ ([\d.]+)\) \)$/u,
    )!;
    // The example is 19.26em of Inter Semibold wide at these sizes, spacing included.
    expect(Number(hintWidth)).toBeGreaterThan(19.26);
    const [, side] = ruleDeclarations('.text-input')['padding']!.split(' ').map(Number.parseFloat);
    const stepPadding = 2 * 28;
    const border = 2 * 2;
    expect(Number(reserved)).toBe(stepPadding + border + 2 * side!);
  });

  it('keeps a whole typed code in view beside the clear button', () => {
    const typed = ruleDeclarations('.redeem-input');
    const size = typed['font-size']!.replace(/\s+/gu, ' ');
    const [, reserved, codeWidth] = size.match(
      /^clamp\( 11px, calc\(\(min\(100vw, 520px\) - var\(--safe-left\) - var\(--safe-right\) - (\d+)px\) \/ ([\d.]+)\), 21px \)$/u,
    )!;
    // 27 characters of Inter Bold with tabular digits: 99 of 100 codes are at
    // most 19.35em wide. Letter spacing would come on top of that.
    expect(Number(codeWidth)).toBeGreaterThanOrEqual(19.35);
    expect(typed['letter-spacing']).toBe('0');
    const padding = ruleDeclarations('.redeem-input.clearable-editor-active')['padding-inline'];
    const [start, end] = padding!.match(/\d+(?=px)/gu)!.map(Number);
    const stepPadding = 2 * 28;
    const border = 2 * 2;
    expect(Number(reserved)).toBe(stepPadding + border + start! + end!);
  });
});
