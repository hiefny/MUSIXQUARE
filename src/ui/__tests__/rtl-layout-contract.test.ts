/**
 * @vitest-environment jsdom
 *
 * Which app elements css/rtl.css turns around for Arabic, Persian, Hebrew and
 * Urdu, and which keep their left-to-right shape, checked against the app's
 * own markup.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse as parseCss } from 'postcss';
import { beforeAll, describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(resolve(path), 'utf8');
const rtlCss = parseCss(read('css/rtl.css'));
const appCss = parseCss(read('css/style.css'));
let page: Document;

/** The values css/rtl.css gives this element for one property, in file order. */
function rtlValues(element: Element, property: string): string[] {
  const values: string[] = [];
  rtlCss.walkDecls(property, (declaration) => {
    const rule = declaration.parent;
    if (rule?.type !== 'rule' || !('selector' in rule)) return;
    if (element.matches(String(rule.selector))) values.push(declaration.value);
  });
  return values;
}

/** What css/style.css sets in the rules of exactly this selector, outside media queries. */
function appDeclarations(selector: string): Record<string, string> {
  const values: Record<string, string> = {};
  appCss.walkRules((rule) => {
    if (rule.selector !== selector) return;
    if (rule.parent?.type === 'atrule' && 'name' in rule.parent && rule.parent.name !== 'layer') {
      return;
    }
    rule.each((node) => {
      if (node.type === 'decl') values[node.prop] = node.value;
    });
  });
  return values;
}

beforeAll(() => {
  page = new DOMParser().parseFromString(read('index.html'), 'text/html');
  page.documentElement.dir = 'rtl';
});

describe('right-to-left layout', () => {
  it('keeps the digits of codes, passwords and PINs apart, and no other text', () => {
    const codes = [
      ...page.querySelectorAll(
        '.invite-code-value, .room-password-code, #setup-code, #setup-join-code',
      ),
    ];
    expect(codes.length).toBeGreaterThanOrEqual(7);
    const segment = page.createElement('input');
    segment.className = 'dialog-input-segment';
    page.body.append(segment);
    for (const code of [...codes, segment]) {
      expect(rtlValues(code, 'letter-spacing'), code.outerHTML.slice(0, 80)).toEqual([]);
    }
    segment.remove();
    for (const label of page.querySelectorAll('.invite-meta-label, #btn-leave-session, label')) {
      expect(rtlValues(label, 'letter-spacing')).toEqual(['normal']);
    }
  });

  it('points every leave icon out of the page', () => {
    const icons = [...page.querySelectorAll('svg')].filter((svg) =>
      svg.querySelector('path[d^="M10.09 15.59"]'),
    );
    expect(icons).toHaveLength(3);
    for (const icon of icons) expect(rtlValues(icon, 'transform')).toEqual(['scaleX(-1)']);
  });

  it('keeps play before next in the demo as on the main tab, and turns only its volume around', () => {
    const demo = page.querySelector('[data-demo-play]')!.closest('.demo-inline-transport')!;
    expect(demo.querySelector('#btn-demo-next-track')).not.toBeNull();
    for (const transport of [demo, page.querySelector('.play-btn-group')!]) {
      expect(rtlValues(transport, 'direction')).toEqual(['ltr']);
    }
    expect(rtlValues(page.querySelector('.demo-inline-volume')!, 'direction')).toEqual([]);
  });

  it('starts the hint of an empty message box on the reading side until something is typed', () => {
    const box = page.querySelector('#chat-input')!;
    const nameBox = page.createElement('div');
    nameBox.className = 'dialog-input';
    page.body.append(nameBox);
    for (const field of [box, nameBox]) {
      expect(rtlValues(field, 'direction')).toEqual(['rtl']);
      field.textContent = 'hello';
      expect(rtlValues(field, 'direction')).toEqual([]);
      field.textContent = '';
    }
    nameBox.remove();
  });

  it('lays the command hint over the message field and not over the buttons', () => {
    const field = appDeclarations('.chat-drawer-input .chat-input');
    const ghost = appDeclarations('.chat-cmd-ghost');
    expect(ghost).toMatchObject({ position: 'absolute', inset: '0' });
    expect(ghost['grid-area']).toBe(field['grid-area']);
    expect(ghost.padding).toBe(appDeclarations('.chat-input').padding);
  });

  it('stands a track title on the side of the row under it, whatever script it is in', () => {
    // An own direction would move `start` to the title's side.
    expect(page.querySelector('.track-title-wrapper')!.getAttribute('dir')).toBe('auto');
    const row = page.createElement('div');
    row.innerHTML = '<span class="track-name-text"></span><span class="sub-name"></span>';
    page.body.append(row);
    const names = [page.querySelector('#track-title')!, ...row.children];
    for (const name of names) expect(rtlValues(name, 'text-align')).toEqual(['right']);
    for (const selector of ['.track-title', '.track-name-text', '.sub-name']) {
      expect(appDeclarations(selector)['text-align'], selector).toBe('left');
    }
    // 20px of bleed on the starting side puts the title in line with that row.
    expect(appDeclarations('.track-title').padding).toBe('0 24px 0 var(--track-title-bleed)');
    expect(rtlValues(names[0]!, 'padding')).toEqual(['0 var(--track-title-bleed) 0 24px']);
    row.remove();
  });

  it('orders the pasted link title and channel by their own script, as the search rows do', () => {
    for (const id of ['youtube-preview-title', 'youtube-preview-channel']) {
      expect(page.getElementById(id)!.getAttribute('dir'), id).toBe('auto');
    }
  });
});
