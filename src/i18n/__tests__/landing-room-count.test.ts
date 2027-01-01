import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatRoomCount } from '../../../.workshop/landing/room-count.ts';
import { LANGUAGE_OPTIONS } from '../locales.ts';

/** Node carries the complete language data that Chrome and Edge on a computer leave out. */
const complete = (locale: string) =>
  new Intl.NumberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
    numberingSystem: 'latn',
  });

describe('the number of opened rooms on the About page', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['en', 9_999, '9,999'],
    ['en', 15_745, '15.7K'],
    ['ko', 15_745, '1.6만'],
    ['hi', 15_745, '15.7\u00a0हज़ार'],
    // These three have digits of their own, which the texts do not use.
    ['fa-IR', 9_876, '9,876'],
    ['fa-IR', 15_745, '15.7\u00a0هزار'],
    ['bn-BD', 9_876, '9,876'],
    ['bn-BD', 15_745, '15.7\u00a0হা'],
    ['mr-IN', 9_876, '9,876'],
    ['mr-IN', 15_745, '15.7\u00a0ह'],
    ['pa-IN', 9_999, '9,999'],
    ['pa-IN', 10_000, '10\u00a0ਹਜ਼ਾਰ'],
    ['pa-IN', 15_745, '15.7\u00a0ਹਜ਼ਾਰ'],
    ['pa-IN', 1_234_567, '12.3\u00a0ਲੱਖ'],
    ['pa-IN', 12_345_678, '1.2\u00a0ਕਰੋੜ'],
  ])('is written the way %s writes %i', (locale, count, expected) => {
    expect(formatRoomCount(count, locale)).toBe(expected);
  });

  it('is left to the browser in every other language', () => {
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      if (code === 'pa') continue;
      expect(formatRoomCount(15_745, htmlLang), code).toBe(complete(htmlLang).format(15_745));
    }
  });

  it('rounds in Punjabi exactly as the language data does', () => {
    const punjabi = complete('pa-IN');
    const counts = [99_949, 99_950, 9_994_999, 9_995_000];
    for (let count = 10_000; count < 999_500_000; count = Math.ceil(count * 1.0007)) {
      counts.push(count);
    }
    for (const count of counts) {
      expect(formatRoomCount(count, 'pa-IN'), String(count)).toBe(punjabi.format(count));
    }
  });

  it('has the Punjabi words, and the exact number elsewhere, without help from the browser', () => {
    vi.spyOn(Intl, 'NumberFormat').mockImplementation(function () {
      throw new RangeError('No compact notation');
    });
    expect(formatRoomCount(15_745, 'pa-IN')).toBe('15.7\u00a0ਹਜ਼ਾਰ');
    expect(formatRoomCount(15_745, 'en')).toBe('15745');
  });
});
