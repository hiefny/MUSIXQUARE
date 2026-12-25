/**
 * @vitest-environment jsdom
 */
import { readFile } from 'node:fs/promises';
import { parse as parseCss, type Rule } from 'postcss';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { restorePageFocus } from '../dom.ts';

describe('focus after a surface that covered the page', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  function mount(shown: { opener: boolean; nav: boolean }) {
    document.body.innerHTML = `
      <div id="tab-play" class="tab-content active" tabindex="-1"></div>
      <div id="tab-guide" class="tab-content"><button id="opener"></button></div>
      <nav class="bottom-nav">
        <button id="nav-play" class="nav-item active"></button>
        <button id="nav-guide" class="nav-item"></button>
      </nav>`;
    const rects = (id: string, visible: boolean) =>
      vi
        .spyOn(document.getElementById(id)!, 'getClientRects')
        .mockReturnValue({ length: visible ? 1 : 0 } as DOMRectList);
    rects('opener', shown.opener);
    rects('nav-play', shown.nav);
    restorePageFocus(document.getElementById('opener'));
    return document.activeElement?.id;
  }

  it('goes to the opener, else to the open tab in the bottom navigation', () => {
    expect(mount({ opener: true, nav: true })).toBe('opener');
    expect(mount({ opener: false, nav: true })).toBe('nav-play');
  });

  it('goes to the open tab itself where the layout has no bottom navigation', () => {
    expect(mount({ opener: false, nav: false })).toBe('tab-play');
  });
});

it('draws the ring of a focused setup title around its words, with round corners', async () => {
  const root = parseCss(await readFile('css/style.css', 'utf8'));
  const gate = ":where(html:not([data-keyboard-navigation='off']))";
  const rules: Rule[] = [];
  root.walkRules((rule) => {
    if (rule.selectors.includes(`${gate} .setup-header-text h2:focus-visible`)) rules.push(rule);
  });
  expect(rules).toHaveLength(1);
  expect(rules[0]!.selectors).toContain(`${gate} .desktop-step-header h2:focus-visible`);
  expect(rules[0]!.nodes.map(String)).toEqual([
    'width: fit-content',
    'border-radius: var(--radius-s)',
  ]);
});
