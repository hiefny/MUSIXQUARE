/**
 * @vitest-environment jsdom
 */
// The language window says its own words in a pressed language before that
// language has come, from a copy small enough to load with the window
// (src/ui/language-list-loading.ts). This keeps the copy true and whole.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_DICTIONARIES } from '../catalogs.ts';
import { LANGUAGE_WINDOW_KEYS, LANGUAGE_WINDOW_WORDS } from '../language-window-words.ts';

describe('the words of the language window', () => {
  it('are those of every dictionary', () => {
    const words = Object.entries(APP_DICTIONARIES).map(([code, dictionary]) => [
      code,
      LANGUAGE_WINDOW_KEYS.map((key) => dictionary[key]),
    ]);
    expect(words).toHaveLength(42);
    expect(LANGUAGE_WINDOW_WORDS).toEqual(Object.fromEntries(words));
  });

  it('are all the words the window has, besides the names of the languages', () => {
    const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    const dialog = page.getElementById('language-dialog-overlay')!;
    const attributes = Array.from(dialog.querySelectorAll('*')).flatMap((element) =>
      Array.from(element.attributes).filter(({ name }) => name.startsWith('data-i18n')),
    );
    expect(attributes.map(({ name, value }) => `${name} ${value}`)).toEqual(
      LANGUAGE_WINDOW_KEYS.map((key) => `data-i18n ${key}`),
    );
  });
});
