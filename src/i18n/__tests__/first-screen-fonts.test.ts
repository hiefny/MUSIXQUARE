/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FIRST_SCREEN_FACES_MAX,
  FIRST_SCREEN_FONTS_KEY,
  rememberFirstScreenFonts,
  type DeclaredFontSheet,
  type FirstScreenFonts,
} from '../first-screen-fonts.ts';

// What the app leaves for the next visit. first-screen-fonts-bootstrap.test.ts
// runs the page's first script on it.

const BUILD = 'v900';

type FaceStatus = FontFace['status'];

/** A declared sheet and each of its faces' status. */
function sheet(name: string, statuses: readonly FaceStatus[]): DeclaredFontSheet {
  const link = document.createElement('link');
  link.href = `/assets/${name}-1a2b3c4d.css`;
  return { link, family: name, faces: statuses.map((status) => ({ status }) as FontFace) };
}

function stored(): FirstScreenFonts | null {
  return JSON.parse(localStorage.getItem(FIRST_SCREEN_FONTS_KEY) ?? 'null') as FirstScreenFonts;
}

beforeEach(() => {
  document.body.innerHTML = `<script type="text/plain" src="/bootstrap.js?cache=${BUILD}"></script>`;
  document.documentElement.lang = 'ko';
  Object.defineProperty(navigator, 'languages', {
    configurable: true,
    value: ['ko-KR', 'en-US'],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('lang');
  Reflect.deleteProperty(navigator, 'languages');
  localStorage.clear();
});

describe('the list a start screen leaves', () => {
  it('names the declared sheets and the faces that were asked for, for this build and these languages', () => {
    rememberFirstScreenFonts([
      sheet('font-inter', ['unloaded', 'loaded', 'loading']),
      sheet('font-hangul', ['loaded', 'error', 'unloaded']),
      sheet('font-noto-kr', ['unloaded']),
    ]);

    expect(stored()).toEqual({
      context: `${BUILD}|ko|ko-KR,en-US`,
      sheets: [
        { path: '/assets/font-inter-1a2b3c4d.css', family: 'font-inter', faces: [1, 2] },
        { path: '/assets/font-hangul-1a2b3c4d.css', family: 'font-hangul', faces: [0] },
        { path: '/assets/font-noto-kr-1a2b3c4d.css', family: 'font-noto-kr', faces: [] },
      ],
    });
  });

  it('stays as it is for its build and languages, whatever a later visit shows', () => {
    rememberFirstScreenFonts([sheet('font-inter', ['loaded', 'unloaded'])]);
    const first = stored();

    // The first script loaded the listed face again, and a room's text one more.
    rememberFirstScreenFonts([sheet('font-inter', ['loaded', 'loaded'])]);

    expect(stored()).toEqual(first);
  });

  it.each<[string, () => void]>([
    ['another page language', () => (document.documentElement.lang = 'en')],
    ['an unreadable list', () => localStorage.setItem(FIRST_SCREEN_FONTS_KEY, '{')],
  ])('is written anew after %s', (_label, change) => {
    rememberFirstScreenFonts([sheet('font-inter', ['loaded', 'unloaded'])]);
    change();

    rememberFirstScreenFonts([sheet('font-inter', ['unloaded', 'loaded'])]);

    expect(stored()?.context).toBe(`${BUILD}|${document.documentElement.lang}|ko-KR,en-US`);
    expect(stored()?.sheets[0]?.faces).toEqual([1]);
  });

  it('keeps the one of an earlier language while nothing has drawn yet', () => {
    rememberFirstScreenFonts([sheet('font-inter', ['loaded'])]);
    const earlier = stored();
    document.documentElement.lang = 'en';

    rememberFirstScreenFonts([sheet('font-inter', ['unloaded'])]);
    rememberFirstScreenFonts([]);

    expect(stored()).toEqual(earlier);
  });

  it('leaves out a sheet no link declares (a development build)', () => {
    rememberFirstScreenFonts([
      sheet('font-inter', ['loaded']),
      { ...sheet('font-hangul', ['loaded']), link: null },
    ]);

    expect(stored()?.sheets.map(({ family }) => family)).toEqual(['font-inter']);
  });

  it(`names at most ${FIRST_SCREEN_FACES_MAX} faces, and every sheet`, () => {
    const loaded = (count: number) => Array.from({ length: count }, () => 'loaded' as const);

    rememberFirstScreenFonts([
      sheet('font-inter', loaded(2)),
      sheet('font-noto-jp', loaded(FIRST_SCREEN_FACES_MAX)),
      sheet('font-noto-kr', loaded(1)),
    ]);

    expect(stored()?.sheets.map(({ faces }) => faces.length)).toEqual([
      2,
      FIRST_SCREEN_FACES_MAX - 2,
      0,
    ]);
  });

  it('is not written without a build number, and a storage that refuses is not an error', () => {
    const declared = [sheet('font-inter', ['loaded'])];
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => rememberFirstScreenFonts(declared)).not.toThrow();
    vi.restoreAllMocks();

    document.body.innerHTML = '';
    rememberFirstScreenFonts(declared);
    expect(stored()).toBeNull();
  });
});
