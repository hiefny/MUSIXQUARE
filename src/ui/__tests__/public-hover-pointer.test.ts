/**
 * @vitest-environment jsdom
 *
 * One hover gate on the pages outside the app, as in the app
 * (hover-pointer.test.ts): a tap on a phone must not leave a control in its
 * hover look, and a convertible in tablet posture must still hover with its
 * pen or mouse. A classic script cannot import the app module; this test
 * holds /hover-pointer.js to initHoverPointer.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse as parseCss } from 'postcss';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { compileClassicRuntimeForBrowserTest } from '../../core/__tests__/classic-runtime-test-asset.ts';

const GATE = ':where(html[data-hover-pointer])';
const SCRIPT = '<script defer src="/hover-pointer.js"></script>';
const read = (file: string): string => readFileSync(resolve(file), 'utf8');

const PAGES = [
  ...readdirSync(resolve('.workshop'))
    .filter((name) => name !== 'promo')
    .map((name) => `.workshop/${name}/${name}.html`),
  'public/blog/index.html',
  'public/history/index.html',
  'public/designsystem/index.html',
];

/** The sheets of those pages, the blog articles and the admin page. */
const STYLESHEETS = [
  '.workshop/sitemap/sitemap.css',
  '.workshop/status/status.css',
  '.workshop/translate/translate.css',
  ...readdirSync(resolve('public'))
    .filter((name) => name.endsWith('.css'))
    .map((name) => `public/${name}`),
];

/** Runs one owner under this first `(any-hover: hover)` answer and returns the marks it sets. */
async function marks(
  install: () => void | Promise<void>,
  anyHover: boolean | null,
): Promise<boolean[]> {
  const followers: ((event: { matches: boolean }) => void)[] = [];
  vi.stubGlobal(
    'matchMedia',
    anyHover === null
      ? undefined
      : (media: string) => ({
          media,
          matches: media === '(any-hover: hover)' && anyHover,
          addEventListener: (_type: string, listener: (typeof followers)[number]) => {
            followers.push(listener);
          },
        }),
  );
  await install();
  const flagged = (): boolean => document.documentElement.hasAttribute('data-hover-pointer');
  const seen = [flagged()];
  const send = (type: string, pointerType: string): void => {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    document.body.dispatchEvent(event);
    seen.push(flagged());
  };
  send('pointerdown', 'touch');
  send('pointermove', 'touch');
  send('pointerover', 'mouse');
  send('pointerdown', 'mouse');
  send('pointerover', 'touch');
  send('pointerdown', 'touch');
  send('pointermove', 'pen');
  send('pointerdown', 'pen');
  for (const matches of [false, true]) {
    for (const follow of followers) follow({ matches });
    seen.push(flagged());
  }
  return seen;
}

describe('one hover gate on the public pages', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('data-hover-pointer');
  });

  // The script of a lone window (browser/notice-window.ts) brings its own copy.
  it.each(
    ['hover-pointer.js', 'notice-page.js'].flatMap((script) =>
      [true, false, null].map((anyHover) => [script, anyHover] as const),
    ),
  )('%s answers as the app does from any-hover %s', async (script, anyHover) => {
    const runtime = compileClassicRuntimeForBrowserTest(script);
    const page = await marks(() => window.eval(runtime) as undefined, anyHover);
    document.documentElement.removeAttribute('data-hover-pointer');
    const app = await marks(async () => {
      vi.resetModules();
      (await import('../hover-pointer.ts')).initHoverPointer();
    }, anyHover);
    expect(page).toEqual(app);
    // A touch press ends hover; a mouse or pen brings it back.
    expect(page.slice(0, 9)).toEqual([
      anyHover === true,
      false,
      false,
      true,
      true,
      true,
      false,
      true,
      true,
    ]);
  });

  it('is loaded by every page whose styles read it', () => {
    for (const page of PAGES) expect(read(page), page).toContain(SCRIPT);
    // The blog article and the admin page are written by the App Worker.
    expect(read('cloudflare/app-worker.ts').split(SCRIPT)).toHaveLength(3);
    // The lone windows (public/notice-window.css) load one script each.
    expect(read('browser/notice-window.ts')).toContain(
      "import './classic-runtime/hover-pointer.ts';",
    );
    for (const window of ['notice-page', 'account-complete']) {
      const source = read(`browser/classic-runtime/${window}.ts`);
      expect(source, window).toContain("from '../notice-window.ts';");
    }
  });

  it('puts every :hover rule under the gate and apart from press and focus rules', () => {
    const sheets = [
      ...STYLESHEETS.map((file) => [file, read(file)] as const),
      ...PAGES.flatMap((page) =>
        [...read(page).matchAll(/<style>([\s\S]*?)<\/style>/gu)].map(
          ([, css]) => [page, css!] as const,
        ),
      ),
    ];
    const offenders: string[] = [];
    for (const [file, css] of sheets) {
      const root = parseCss(css);
      root.walkRules((rule) => {
        const gated = rule.selectors.filter((selector) => selector.startsWith(GATE));
        const hovers = rule.selectors.filter((selector) => selector.includes(':hover'));
        // An engine without :where() drops a whole rule, so no other state shares it.
        if (hovers.length > 0 && gated.length !== rule.selectors.length) {
          offenders.push(`${file} ${rule.selector}`);
        }
      });
      root.walkAtRules('media', (rule) => {
        if (/\b(?:any-)?(?:hover|pointer)\s*:/u.test(rule.params)) {
          offenders.push(`${file} @media ${rule.params}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
