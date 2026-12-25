import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { transformWithEsbuild } from 'vite';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { rememberFirstScreenFonts } from '../first-screen-fonts.ts';

// The page's first script (bootstrap.ts, block 6) on the list the app left on
// an earlier visit (first-screen-fonts.ts). The two halves meet in localStorage
// only and the script keeps its own copy of the key and of the context, so the
// list these visits start from is one the app's own code wrote.

type DeclaredFontSheet = Parameters<typeof rememberFirstScreenFonts>[0][number];

/** Read here where the app writes and written where the first script reads: both must use this key. */
const LIST_KEY = 'musixquare-first-screen-fonts';

const BUILD = 'v900';
const LANGUAGES = ['ko-KR', 'en-US'];
const CONTEXT = `${BUILD}|ko|ko-KR,en-US`;

const INTER = '/assets/font-inter-1a2b3c4d.css';
const HANGUL = '/assets/font-hangul-5e6f7a8b.css';

/** Each sheet's faces as the earlier visit left them. */
const DRAWN: readonly [path: string, family: string, faces: readonly FontFace['status'][]][] = [
  [INTER, 'Inter', ['unloaded', 'loaded', 'loaded']],
  [HANGUL, 'MUSIXQUARE Hangul', ['loaded', 'unloaded']],
];

interface Visit {
  readonly build?: string;
  readonly lang?: string;
  readonly languages?: readonly string[];
  readonly controlled?: boolean;
  readonly record?: string | null;
}

let block = '';

beforeAll(async () => {
  const source = readFileSync('browser/classic-runtime/bootstrap.ts', 'utf8');
  const start = source.indexOf('(function () {\n  // 6. First-screen fonts');
  expect(start).toBeGreaterThan(-1);
  block = (
    await transformWithEsbuild(source.slice(start), 'first-screen-fonts.ts', {
      format: 'iife',
      loader: 'ts',
      target: 'es2018',
    })
  ).code;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A visit of the page, up to its first script's address. */
function open({
  build = BUILD,
  lang = 'ko',
  languages = LANGUAGES,
  controlled = true,
}: Visit = {}) {
  const { window } = new JSDOM(
    `<!doctype html><html lang="${lang}"><head></head><body></body></html>`,
    { runScripts: 'outside-only', url: 'https://musixquare.com/' },
  );
  Object.defineProperty(window.navigator, 'languages', { value: languages });
  Object.defineProperty(window.navigator, 'serviceWorker', {
    value: { controller: controlled ? {} : null },
  });
  const script = window.document.createElement('script');
  script.type = 'text/plain';
  script.src = `/bootstrap.js?cache=${build}`;
  window.document.body.append(script);
  Object.defineProperty(window.document, 'currentScript', { value: script });
  return window;
}

/** The list the app leaves on a visit whose start screen drew as DRAWN says. */
function appRecord(): string | null {
  const window = open();
  for (const name of ['document', 'navigator', 'localStorage'] as const) {
    vi.stubGlobal(name, window[name]);
  }
  rememberFirstScreenFonts(
    DRAWN.map(([path, family, faces]): DeclaredFontSheet => {
      const link = window.document.createElement('link');
      link.href = path;
      return { link, family, faces: faces.map((status) => ({ status }) as FontFace) };
    }),
  );
  vi.unstubAllGlobals();
  return window.localStorage.getItem(LIST_KEY);
}

/** A later visit of the page, its first script run. */
function visit({ record = appRecord(), ...rest }: Visit = {}) {
  const window = open(rest);
  const asked: string[] = [];
  /** The faces declared so far, which the browser keeps in document order. */
  const faces: { family: string; load: () => Promise<unknown> }[] = [];
  Object.defineProperty(window.document, 'fonts', { value: faces });
  if (record) window.localStorage.setItem(LIST_KEY, record);
  window.eval(block);

  const page = window.document;
  const links = () => [...page.querySelectorAll('link')];
  return {
    asked,
    links,
    addresses: () => links().map((link) => link.getAttribute('href')),
    /** The sheet of a link applies: its faces exist from now on. */
    apply(path: string, load = () => Promise.resolve()) {
      const [, family, statuses] = DRAWN.find(([drawn]) => drawn === path)!;
      for (const place of statuses.keys()) {
        faces.push({
          // Some browsers report the family quoted.
          family: `"${family}"`,
          load: () => {
            asked.push(`${family} ${place}`);
            return load();
          },
        });
      }
      const link = links().find((candidate) => candidate.getAttribute('href') === path)!;
      link.dispatchEvent(new window.Event('load'));
    },
    fail(path: string) {
      const link = links().find((candidate) => candidate.getAttribute('href') === path)!;
      link.dispatchEvent(new window.Event('error'));
    },
  };
}

describe("the first script's use of the last start screen's fonts", () => {
  it('links the sheets as the app does', () => {
    const page = visit();

    expect(page.addresses()).toEqual([INTER, HANGUL]);
    for (const link of page.links()) {
      expect([link.rel, link.getAttribute('crossorigin')]).toEqual(['stylesheet', '']);
      // app-stylesheet.ts waits for the sheets the parser put in <body>.
      expect(link.parentElement?.tagName).toBe('HEAD');
    }
    expect(page.asked).toEqual([]);
  });

  it('holds nothing back while a sheet is on its way, and applies it once it is there', () => {
    const page = visit();
    const media = () => page.links().map((link) => link.media);

    // WebKit runs no later script of the page while a sheet that applies is pending.
    expect(media()).toEqual(['print', 'print']);
    const whenAsked: string[][] = [];
    page.apply(HANGUL, () => {
      whenAsked.push(media());
      return Promise.resolve();
    });

    expect(whenAsked).toEqual([['print', 'all']]);
    expect(media()).toEqual(['print', 'all']);
  });

  it('loads the faces the text used as each sheet applies, in whatever order', async () => {
    const page = visit();

    page.apply(HANGUL);
    expect(page.asked).toEqual(['MUSIXQUARE Hangul 0']);
    page.apply(INTER, () => Promise.reject(new Error('no such file')));
    // A face that fails is the app's to recover: no unhandled rejection here.
    await Promise.resolve();

    expect(page.asked).toEqual(['MUSIXQUARE Hangul 0', 'Inter 1', 'Inter 2']);
  });

  it('drops a link whose request fails, so the app asks for that sheet itself', () => {
    const page = visit();

    page.fail(INTER);

    expect(page.addresses()).toEqual([HANGUL]);
  });

  it.each<[string, Visit]>([
    ['another build', { build: 'v901' }],
    ['another page language', { lang: 'en' }],
    ['other browser languages', { languages: ['ja-JP'] }],
    ['no service worker in control', { controlled: false }],
    ['no list', { record: null }],
    ['an unreadable list', { record: '{' }],
    ['a list without sheets', { record: JSON.stringify({ context: CONTEXT }) }],
  ])('asks for nothing with %s', (_label, change) => {
    expect(visit(change).addresses()).toEqual([]);
  });

  it('asks for nothing but built sheets of this site', () => {
    const record = {
      context: CONTEXT,
      sheets: [
        'https://example.com/assets/a.css',
        '//example.com/assets/a.css',
        '/assets/../a.css',
        '/assets/a.js',
        '/style.css',
        INTER,
      ].map((path) => ({ path, family: 'Inter', faces: [] })),
    };

    expect(visit({ record: JSON.stringify(record) }).addresses()).toEqual([INTER]);
  });

  it('skips a face the sheet no longer has', () => {
    const record = {
      context: CONTEXT,
      sheets: [{ path: INTER, family: 'Inter', faces: [2, 9] }],
    };
    const page = visit({ record: JSON.stringify(record) });

    page.apply(INTER);

    expect(page.asked).toEqual(['Inter 2']);
  });
});
