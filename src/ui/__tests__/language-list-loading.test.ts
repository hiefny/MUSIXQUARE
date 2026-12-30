/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LanguageCode } from '../../i18n/locales.ts';

/** What was asked for, in order: 'words ja' or 'font ja'. */
const asked = vi.hoisted((): string[] => []);
/** Ends each request still on its way: `settle('words ja')`, `settle('font ja', false)`. */
const onTheirWay = vi.hoisted(() => new Map<string, (arrived: boolean) => void>());
const language = vi.hoisted(() => ({ loading: false, mayFetchAhead: true }));
/** Languages whose name the page can already draw. */
const drawn = vi.hoisted(() => new Set<string>());
/** What the browser calls when the size of an element changes. */
const sizeReports = vi.hoisted(() => {
  const reports = new Map<Element, () => void>();
  globalThis.ResizeObserver = function (report: () => void) {
    return { observe: (target: Element) => reports.set(target, report) };
  } as unknown as typeof ResizeObserver;
  return reports;
});

vi.mock('../../i18n/index.ts', () => ({
  isLanguageLoading: () => language.loading,
  fetchLanguageAhead: (code: string) => request(`words ${code}`).then(() => undefined),
}));
vi.mock('../../core/fetch-ahead.ts', () => ({ mayFetchAhead: () => language.mayFetchAhead }));
vi.mock('../../i18n/locale-fonts.ts', () => ({
  default: {
    preloadNativeNameGlyphs: (code: string) => request(`font ${code}`),
    drawableNativeNames: (names: ReadonlyMap<string, string>) =>
      new Set([...names.keys()].filter((code) => drawn.has(code))),
  },
}));

import {
  bindLanguageList,
  expectLanguageList,
  hideLanguageList,
  readyRowsInView,
  readyRowsInViewAtRest,
  showLanguageList,
} from '../language-list-loading.ts';

function request(name: string): Promise<boolean> {
  asked.push(name);
  return new Promise((resolve) => onTheirWay.set(name, resolve));
}

async function settle(names: readonly string[], arrived = true): Promise<void> {
  for (const name of names) {
    onTheirWay.get(name)?.(arrived);
    onTheirWay.delete(name);
  }
  await settled();
}

/** Every promise that can go on has gone on. */
async function settled(): Promise<void> {
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(0);
}

const NAMES: readonly (readonly [string, string])[] = [
  ['en', 'English'],
  ['ko', '한국어'],
  ['ja', '日本語'],
  ['es', 'Español'],
  ['ru', 'Русский'],
  ['th', 'ไทย'],
  ['hi', 'हिन्दी'],
  ['bn', 'বাংলা'],
  ['ta', 'தமிழ்'],
  ['ar', 'العربية'],
  ['he', 'עברית'],
  ['el', 'Ελληνικά'],
  ['uk', 'Українська'],
  ['bg', 'Български'],
];
const ROW_HEIGHT = 50;

let list: HTMLElement;
let rowsInView: number;

const waiting = (): (string | undefined)[] =>
  Array.from(
    list.querySelectorAll<HTMLElement>('.is-font-waiting'),
    (name) => name.closest<HTMLElement>('.language-option')!.dataset.lang,
  );

/** What a press on the window's button does. */
function openWindow(): void {
  showLanguageList();
  readyRowsInView();
}

function scrollTo(row: number): void {
  list.scrollTop = row * ROW_HEIGHT;
  list.dispatchEvent(new Event('scroll'));
}

beforeEach(() => {
  vi.useFakeTimers();
  asked.length = 0;
  onTheirWay.clear();
  drawn.clear();
  rowsInView = 3;
  Object.assign(language, { loading: false, mayFetchAhead: true });
  document.body.innerHTML = `<div id="list">${NAMES.map(
    ([code, name]) =>
      `<button class="language-option" data-lang="${code}"><span class="language-option-native">${name}</span></button>`,
  ).join('')}</div>`;
  list = document.getElementById('list')!;
  list.getBoundingClientRect = () => new DOMRect(0, 0, 300, rowsInView * ROW_HEIGHT);
  list.querySelectorAll<HTMLElement>('.language-option').forEach((option, index) => {
    option.getBoundingClientRect = () =>
      new DOMRect(0, index * ROW_HEIGHT - list.scrollTop, 300, ROW_HEIGHT);
  });
  bindLanguageList(list);
});

afterEach(async () => {
  hideLanguageList();
  await settle([...onTheirWay.keys()]);
  vi.useRealTimers();
});

describe('what the language window downloads', () => {
  it('asks for nothing until the window is expected or open, and only names its Latin face cannot draw wait', async () => {
    await settled();
    expect(asked).toEqual([]);
    expect(waiting()).toEqual(NAMES.map(([code]) => code).filter((c) => c !== 'en' && c !== 'es'));
  });

  it('takes the words in view first, then the names in view, then the others in groups that grow', async () => {
    openWindow();
    expect(asked.splice(0)).toEqual(['words en', 'words ko', 'words ja']);

    await settle(['words en', 'words ko']);
    expect(asked).toEqual([]);
    await settle(['words ja']);
    expect(asked.splice(0)).toEqual(['font ko', 'font ja']);
    expect(waiting()).not.toContain('ja');

    await settle(['font ko']);
    expect(asked).toEqual([]);
    await settle(['font ja']);
    expect(asked.splice(0)).toEqual(['font ru', 'font th', 'font hi', 'font bn']);
    await settle(['font ru', 'font th', 'font hi', 'font bn']);
    expect(asked.splice(0)).toEqual([
      'font ta',
      'font ar',
      'font he',
      'font el',
      'font uk',
      'font bg',
    ]);
    expect(waiting()).toEqual([]);
  });

  it('keeps the groups small while they come slowly', async () => {
    openWindow();
    await settle(['words en', 'words ko', 'words ja']);
    await vi.advanceTimersByTimeAsync(1_200);
    asked.length = 0;
    await settle(['font ko', 'font ja']);
    expect(asked.splice(0)).toEqual(['font ru', 'font th']);
    await vi.advanceTimersByTimeAsync(1_200);
    await settle(['font ru', 'font th']);
    expect(asked).toEqual(['font hi', 'font bn']);
  });

  it('takes the rows a scroll brought into view, once it has come to rest, before the others', async () => {
    openWindow();
    await settle(['words en', 'words ko', 'words ja']);
    asked.length = 0;
    scrollTo(4);
    await vi.advanceTimersByTimeAsync(100);
    scrollTo(8);
    await vi.advanceTimersByTimeAsync(149);
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked.splice(0)).toEqual(['words ta', 'words ar', 'words he']);
    await settle(['words ta', 'words ar', 'words he']);
    expect(asked).toEqual(['font ta', 'font ar', 'font he']);
  });

  it('takes the words of one view at a time, and after them those of the rows then in view', async () => {
    openWindow();
    expect(asked.splice(0)).toEqual(['words en', 'words ko', 'words ja']);
    scrollTo(4);
    await vi.advanceTimersByTimeAsync(150);
    scrollTo(8);
    await vi.advanceTimersByTimeAsync(150);
    await settle(['words en', 'words ko']);
    expect(asked).toEqual([]);
    await settle(['words ja']);
    expect(asked).toEqual(['words ta', 'words ar', 'words he']);
  });

  it('keeps the fonts of the rows a scroll brought into view behind their words', async () => {
    openWindow();
    await settle(['words en', 'words ko', 'words ja']);
    scrollTo(8);
    await vi.advanceTimersByTimeAsync(150);
    asked.length = 0;
    await settle(['font ko', 'font ja']);
    expect(asked).toEqual([]);
    await settle(['words ta', 'words ar', 'words he']);
    expect(asked).toEqual(['font ta', 'font ar', 'font he']);
  });

  it('asks for nothing while a pressed language is on its way, and goes on after it', async () => {
    openWindow();
    await settle(['words en', 'words ko', 'words ja']);
    asked.length = 0;
    language.loading = true;
    await settle(['font ko', 'font ja']);
    scrollTo(4);
    await vi.advanceTimersByTimeAsync(500);
    expect(asked).toEqual([]);

    language.loading = false;
    readyRowsInViewAtRest();
    await vi.advanceTimersByTimeAsync(150);
    expect(asked).toEqual(['words ru', 'words th', 'words hi']);
  });

  it('readies the rows around the chosen language before the window opens, and no others', async () => {
    expectLanguageList('hi' as LanguageCode);
    const codes = ['es', 'ru', 'th', 'hi', 'bn', 'ta', 'ar'];
    expect(asked.splice(0)).toEqual(codes.map((code) => `words ${code}`));
    await settle(codes.map((code) => `words ${code}`));
    const names = codes.slice(1).map((code) => `font ${code}`);
    expect(asked.splice(0)).toEqual(names);
    await settle(names);
    expect(asked).toEqual([]);
  });

  it('asks for nothing more once the window has closed, and goes on when it opens again', async () => {
    openWindow();
    await settle(['words en', 'words ko', 'words ja']);
    asked.length = 0;
    scrollTo(4);
    hideLanguageList();
    await vi.advanceTimersByTimeAsync(500);
    await settle(['font ko', 'font ja']);
    expect(asked).toEqual([]);

    list.scrollTop = 0;
    openWindow();
    await settle(['words en', 'words ko', 'words ja']);
    expect(asked.slice(3)).toEqual(['font ru', 'font th']);
  });

  it('asks again for a name whose font did not come at the next opening, not before', async () => {
    openWindow();
    await settle(['words en', 'words ko', 'words ja']);
    await settle(['font ko']);
    await settle(['font ja'], false);
    expect(asked.filter((name) => name === 'font ja')).toHaveLength(1);
    hideLanguageList();
    asked.length = 0;
    openWindow();
    await settle(['words en', 'words ko', 'words ja']);
    expect(asked.slice(3)).toEqual(['font ja']);
  });

  it('never makes a name wait that the page can already draw', async () => {
    drawn.add('ko').add('uk');
    await settled();
    // At once: the window's first picture shows them in the app's font.
    showLanguageList();
    expect(waiting()).toEqual(['ja', 'ru', 'th', 'hi', 'bn', 'ta', 'ar', 'he', 'el', 'bg']);
    readyRowsInView();
    expect(asked.splice(0)).toEqual(['words en', 'words ko', 'words ja']);
    await settle(['words en', 'words ko', 'words ja']);
    expect(asked).toEqual(['font ja']);
  });

  it('readies the rows a new size of the list brings into view, while the window is open', async () => {
    sizeReports.get(list)?.();
    await vi.advanceTimersByTimeAsync(500);
    expect(asked).toEqual([]);

    openWindow();
    await settle(['words en', 'words ko', 'words ja']);
    asked.length = 0;
    rowsInView = 5;
    sizeReports.get(list)?.();
    await vi.advanceTimersByTimeAsync(150);
    expect(asked).toEqual(['words en', 'words ko', 'words ja', 'words es', 'words ru']);
  });

  it('expects nothing when its button takes the focus back from the open window', async () => {
    openWindow();
    await settle(['words en', 'words ko', 'words ja']);
    asked.length = 0;
    expectLanguageList('hi' as LanguageCode);
    hideLanguageList();
    await settle(['font ko', 'font ja']);
    expect(asked).toEqual([]);
  });

  it('leaves the words until a press where files may not be fetched ahead', async () => {
    language.mayFetchAhead = false;
    openWindow();
    await settled();
    expect(asked).toEqual(['font ko', 'font ja']);
  });
});
