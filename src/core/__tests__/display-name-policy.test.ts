import { describe, expect, it } from 'vitest';

import {
  hasDisplayNameWhitespaceOrFiller,
  hasVisibleDisplayNameContent,
  hasVisibleTextContent,
  isSafeVisibleDisplayName,
  sanitizeDisplayNameForValidation,
} from '../../../cloudflare/display-name-policy.ts';

const JOINED_NAMES = [
  '\u{1F469}\u200D\u{1F4BB}', // woman technologist
  '\u{1F469}\u{1F3FD}\u200D\u{1F4BB}', // the same with a skin tone
  '\u{1F3F3}\uFE0F\u200D\u{1F308}', // rainbow flag
  '\u2764\uFE0F\u200D\u{1F525}', // heart on fire
  '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}', // family
  '\u0639\u0644\u06CC\u200C\u0631\u0636\u0627', // Persian half space
  '\u0915\u094D\u200D\u0937', // Hindi half form
  '\u0915\u094D\u200C\u0937', // Hindi visible virama
  '\u0DC1\u0DCA\u200D\u0DBB\u0DD3', // Sinhala conjunct
  '\u09B0\u200D\u09CD\u09AF\u09BE', // Bengali ra with a following ya
  '\u0D05\u0D35\u0D28\u0D4D\u200D', // Malayalam final letter
];

describe('visible display-name policy', () => {
  it('rejects default-ignorable and blank filler characters anywhere', () => {
    const unsafeCharacters = [
      '\u00ad', // soft hyphen
      '\u034f', // combining grapheme joiner
      '\u0600', // Arabic number sign
      '\u061c', // Arabic letter mark
      '\u115f', // Hangul choseong filler
      '\u1160', // Hangul jungseong filler
      '\u17b4', // Khmer vowel inherent AQ
      '\u180e', // Mongolian vowel separator
      '\u200b', // zero-width space
      '\u2065', // reserved default-ignorable format slot
      '\u2800', // braille pattern blank
      '\u3164', // Hangul filler
      '\ufeff', // zero-width no-break space
      '\uffa0', // halfwidth Hangul filler
      '\ufff9', // interlinear annotation anchor
    ];

    for (const character of unsafeCharacters) {
      expect(
        isSafeVisibleDisplayName(character),
        `standalone U+${character.codePointAt(0)?.toString(16)}`,
      ).toBe(false);
      expect(
        isSafeVisibleDisplayName(`Min${character}su`),
        `embedded U+${character.codePointAt(0)?.toString(16)}`,
      ).toBe(false);
      expect(sanitizeDisplayNameForValidation(character)).toBe('');
    }
  });

  it('allows a variation selector only after visible base content', () => {
    expect(isSafeVisibleDisplayName('☕️')).toBe(true);
    expect(isSafeVisibleDisplayName('A️')).toBe(true);
    expect(isSafeVisibleDisplayName('️')).toBe(false);
  });

  it('preserves contextual script selectors and well-formed emoji tag flags', () => {
    expect(isSafeVisibleDisplayName('\u1820\u180b')).toBe(true);
    expect(isSafeVisibleDisplayName(`葛${String.fromCodePoint(0xe0100)}`)).toBe(true);
    const englandFlag = String.fromCodePoint(
      0x1f3f4,
      0xe0067,
      0xe0062,
      0xe0065,
      0xe006e,
      0xe0067,
      0xe007f,
    );
    expect(isSafeVisibleDisplayName(englandFlag)).toBe(true);
  });

  it('allows a joiner only where the emoji or the spelling needs it', () => {
    for (const name of JOINED_NAMES) expect(isSafeVisibleDisplayName(name), name).toBe(true);
    for (const joiner of ['\u200C', '\u200D']) {
      for (const name of [
        joiner,
        `Min${joiner}su`,
        `\uBBFC${joiner}\uC218`,
        `Minsu${joiner}`,
        `\u{1F3B5}${joiner}`,
        `\u{1F3B5}${joiner}a`,
        `\u0639${joiner}`,
        `\u0915${joiner}\u0937`,
        `\u{1F469}${joiner}${joiner}\u{1F4BB}`,
      ])
        expect(isSafeVisibleDisplayName(name), JSON.stringify(name)).toBe(false);
    }
  });

  it('allows only ordinary ASCII spaces in shared display labels', () => {
    expect(isSafeVisibleDisplayName('Replacement owner')).toBe(true);
    for (const whitespace of ['\u00a0', '\u1680', '\u2000', '\u202f', '\u3000']) {
      expect(isSafeVisibleDisplayName(`Owner${whitespace}name`)).toBe(false);
    }
  });

  it('classifies Unicode whitespace and blank fillers as visual spacing', () => {
    for (const spacing of [
      ' ',
      '\u00a0',
      '\u1680',
      '\u2007',
      '\u202f',
      '\u115f',
      '\u1160',
      '\u2800',
      '\u3164',
      '\uffa0',
    ]) {
      expect(hasDisplayNameWhitespaceOrFiller(`Min${spacing}su`), JSON.stringify(spacing)).toBe(
        true,
      );
    }
    expect(hasDisplayNameWhitespaceOrFiller('Minsu')).toBe(false);
    expect(hasDisplayNameWhitespaceOrFiller('Min\u200bsu')).toBe(false);
  });

  it('requires visible content while allowing normal multilingual labels', () => {
    expect(hasVisibleDisplayNameContent('\u0301\u0308')).toBe(false);
    expect(isSafeVisibleDisplayName('\u0301\u0308')).toBe(false);
    expect(isSafeVisibleDisplayName('\uff9e')).toBe(false);
    expect(isSafeVisibleDisplayName('\uff9f')).toBe(false);
    expect(isSafeVisibleDisplayName('민수')).toBe(true);
    expect(isSafeVisibleDisplayName('🎵')).toBe(true);
  });

  it('finds the visible character of a chat text without changing the text', () => {
    for (const text of ['', ' \n', '\u3164', '\u2800\u200b', '\u200d\u2060'])
      expect(hasVisibleTextContent(text)).toBe(false);
    for (const text of ['a', '\u3164a', '.', '!!', '민수', '❤️', '👨‍👩‍👧', '\u0661'])
      expect(hasVisibleTextContent(text)).toBe(true);
  });
});
