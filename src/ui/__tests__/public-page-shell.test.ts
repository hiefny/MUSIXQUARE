/** What the pages outside the app share: the page tabs, the wordmark and the copy buttons. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { parse as parseCss, type AtRule, type Rule } from 'postcss';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

import { compileClassicRuntimeAsset } from '../../../scripts/classic-runtime-assets.ts';

const read = (file: string): string => readFileSync(resolve(file), 'utf8');
const plainScript = (source: string): string =>
  ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

/** The value a rule of one media block gives, as the browser would read it. */
function valueIn(file: string, params: string, selector: string, prop: string): string | null {
  let found: string | null = null;
  parseCss(read(file)).walkAtRules('media', (media) => {
    if (media.params !== params) return;
    media.walkRules((rule) => {
      if (!rule.selectors.includes(selector)) return;
      rule.walkDecls(prop, (declaration) => {
        found = declaration.value;
      });
    });
  });
  return found;
}

describe('the narrowest and the lowest screens', () => {
  it('leave the header button the width of one line', () => {
    expect(valueIn('public/editorial-base.css', '(max-width: 359.98px)', '.lp-header', 'gap')).toBe(
      '6px',
    );
  });

  it('keep the first button above the floating menu', () => {
    for (const [params, space] of [
      ['(max-height: 480px)', '16px'],
      ['(max-height: 379px)', '12px'],
    ] as const) {
      expect(
        valueIn('public/editorial-base.css', params, '.editorial-page .lp-btn-row', 'margin-top'),
        params,
      ).toBe(space);
      expect(
        valueIn('public/editorial-about.css', params, '.lp-hero .lp-lead', 'margin-bottom'),
        params,
      ).toBe(space);
    }
  });
});

describe('the page tabs', () => {
  it('keep their width when the address carries a language', () => {
    const widths: Rule[] = [];
    parseCss(read('public/editorial-base.css')).each((node) => {
      if (node.type !== 'rule' || !node.selector.startsWith('.editorial-site-tab[')) return;
      widths.push(node);
    });
    const { document } = new JSDOM('').window;
    const widthOf = (href: string): string[] => {
      const tab = document.createElement('a');
      tab.className = 'editorial-site-tab';
      tab.setAttribute('href', href);
      return widths
        .filter((rule) => tab.matches(rule.selector))
        .map((rule) => rule.nodes.map(String).join());
    };
    for (const [plain, translated] of [
      ['/about', '/ko/about'],
      ['/blog', '/blog?lang=ko'],
      ['/history', '/history?lang=ko'],
      ['/designsystem', '/designsystem?lang=ko'],
    ] as const) {
      expect(widthOf(plain), plain).toHaveLength(1);
      expect(widthOf(translated), translated).toEqual(widthOf(plain));
    }
  });
});

describe('the text beside a camera cutout', () => {
  it('starts inside the safe area on every page', () => {
    // The document pages leave the cutout's side to the browser.
    for (const page of [
      'developers',
      'faq',
      'privacy',
      'sitemap',
      'status',
      'terms',
      'translate',
    ]) {
      const html = read(`.workshop/${page}/${page}.html`);
      expect(html, page).toContain('/legal-pages.css');
      expect(html, page).toMatch(/<meta name="viewport"/u);
      expect(html, page).not.toContain('viewport-fit');
    }
    // The editorial pages draw under it, so their text keeps the inset itself.
    for (const file of ['public/editorial-base.css', 'public/editorial-about.css']) {
      parseCss(read(file)).walkDecls(/^padding/u, (declaration) => {
        expect(declaration.value, `${file}: ${String(declaration.parent)}`).not.toContain(
          'var(--pad-x)',
        );
      });
    }
  });
});

describe('the wordmark', () => {
  it.each([
    'public/editorial-base.css',
    'public/legal-pages.css',
    'public/account-complete.css',
    'public/admin.css',
  ])('of %s takes the text colour of a contrast theme', (file) => {
    const drawn: string[] = [];
    const forced: string[] = [];
    parseCss(read(file)).walkRules((rule) => {
      const media = rule.parent?.type === 'atrule' ? (rule.parent as AtRule).params : '';
      const text = rule.nodes.map(String).join(';');
      if (text.includes('logo-wordmark.svg')) drawn.push(rule.selector);
      if (media.includes('forced-colors') && text.includes('CanvasText')) {
        expect(text).toContain('forced-color-adjust: none');
        forced.push(rule.selector);
      }
    });
    expect(drawn).toHaveLength(1);
    expect(forced).toEqual(drawn);
  });
});

describe('copying where the browser refuses the Clipboard API', () => {
  it.each([
    '.workshop/landing/main.ts',
    'browser/classic-runtime/events/event.ts',
    'browser/classic-runtime/admin.ts',
  ])('%s copies from a field and puts the focus back', (file) => {
    const source = /^( *)function copyFromField[\s\S]*?\n\1\}/mu.exec(read(file))?.[0];
    expect(source, file).toBeDefined();
    const dom = new JSDOM('<button>Copy</button>', { runScripts: 'outside-only' });
    try {
      const { document } = dom.window;
      const button = document.querySelector('button')!;
      button.focus();
      let copied = '';
      const execCommand = vi.fn(() => {
        const field = document.activeElement as HTMLTextAreaElement;
        copied = field.value.slice(field.selectionStart, field.selectionEnd);
        return true;
      });
      const copy = dom.window.eval(`${plainScript(source!)}\ncopyFromField`) as (
        text: string,
      ) => boolean;
      expect(copy('one\ntwo'), 'no copy command').toBe(false);
      Object.defineProperty(document, 'execCommand', { value: execCommand });
      expect(copy('one\ntwo')).toBe(true);
      expect(copied).toBe('one\ntwo');
      expect(document.querySelector('textarea')).toBeNull();
      expect(document.activeElement).toBe(button);
    } finally {
      dom.window.close();
    }
  });

  it.each([true, false])('says on About whether the link was copied (%s)', async (allowed) => {
    const dom = new JSDOM(read('.workshop/landing/landing.html'), {
      url: 'https://musixquare.com/about',
      runScripts: 'outside-only',
    });
    try {
      const { document, navigator } = dom.window;
      Object.defineProperty(document, 'readyState', { value: 'complete' });
      Object.defineProperty(document, 'execCommand', { value: () => allowed });
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('refused')) },
      });
      Object.defineProperty(dom.window, 'matchMedia', {
        value: () => ({ matches: true, addEventListener: vi.fn() }),
      });
      const aboutModule = await compileClassicRuntimeAsset(process.cwd(), {
        sourcePath: '.workshop/landing/main.ts',
        outputPath: 'landing-main.js',
      });
      dom.window.eval(aboutModule.code);
      document.getElementById('lp-copy-link')!.click();
      await vi.waitFor(() =>
        expect(document.getElementById('lp-toast-msg')?.textContent).toBe(
          allowed ? 'Link copied' : 'Copy failed',
        ),
      );
    } finally {
      dom.window.close();
    }
  });
});
