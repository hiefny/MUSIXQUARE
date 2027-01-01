import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatRoomCount } from '../../../.workshop/landing/room-count.ts';
import { bus } from '../../core/events.ts';
import { APP_DICTIONARIES } from '../catalogs.ts';
import { getDisplayedLanguage, setLanguageMode, t } from '../index.ts';
import {
  formatDate,
  formatDuration,
  formatNumber,
  formatPercent,
  type DateParts,
} from '../locale-format.ts';
import { LANGUAGE_OPTIONS } from '../locales.ts';

// Node carries the complete language data, also the Punjabi that Chrome and
// Edge on a computer leave out.
const DIGITS = { numberingSystem: 'latn' } as const;

const EVERY_TAG = [...new Set(LANGUAGE_OPTIONS.flatMap(({ code, htmlLang }) => [code, htmlLang]))];

/** What these browsers do when they are asked for Punjabi. */
function withoutPunjabi(): void {
  const { NumberFormat, DateTimeFormat } = Intl;
  const other = (language: unknown) =>
    String(language).startsWith('pa') ? 'en' : (language as string | undefined);
  vi.spyOn(Intl, 'NumberFormat').mockImplementation(function (language, options) {
    return new NumberFormat(other(language), options);
  });
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (language, options) {
    return new DateTimeFormat(other(language), options);
  });
}

/** Chromium 79, the oldest supported TV browser, ignores the option for the digits. */
function withoutTheDigitsOption(): void {
  const { NumberFormat, DateTimeFormat } = Intl;
  vi.spyOn(Intl, 'NumberFormat').mockImplementation(function (language, options) {
    return new NumberFormat(language, { ...options, numberingSystem: undefined });
  });
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (language, options) {
    return new DateTimeFormat(language, { ...options, numberingSystem: undefined });
  });
}

/** The file as a page that has not written anything yet has it. */
async function freshFormats(): Promise<typeof import('../locale-format.ts')> {
  vi.resetModules();
  return import('../locale-format.ts');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('numbers', () => {
  it.each([
    ['en', '1,234,567', '12.3'],
    ['ko', '1,234,567', '12.3'],
    ['de', '1.234.567', '12,3'],
    ['fr', '1\u202f234\u202f567', '12,3'],
    ['hi-IN', '12,34,567', '12.3'],
    ['pa-IN', '12,34,567', '12.3'],
    // These three have digits of their own.
    ['fa-IR', '1,234,567', '12.3'],
    ['bn-BD', '12,34,567', '12.3'],
    ['mr-IN', '12,34,567', '12.3'],
  ])('are written the way %s writes them', (language, large, decimal) => {
    expect(formatNumber(1_234_567, language)).toBe(large);
    expect(formatNumber(12.34, language, 1)).toBe(decimal);
    expect(formatNumber(12.34, language)).toBe('12');
  });

  it('follow the language data of every language', () => {
    const values = [
      0, 7, 999, 1_000, 9_999, 10_000, 99_999, 100_000, 12_345_678, -123_456, 1023.96,
    ];
    for (const language of EVERY_TAG) {
      for (const maximumFractionDigits of [0, 1]) {
        const complete = new Intl.NumberFormat(language, { ...DIGITS, maximumFractionDigits });
        expect(
          values.map((value) => formatNumber(value, language, maximumFractionDigits)),
          language,
        ).toEqual(values.map((value) => complete.format(value)));
      }
    }
  });

  it('are Punjabi in a browser without it', async () => {
    withoutPunjabi();
    expect(new Intl.NumberFormat('pa-IN').format(100_000)).toBe('100,000');
    const fresh = await freshFormats();
    expect(fresh.formatNumber(100_000, 'pa-IN')).toBe('1,00,000');
    expect(fresh.formatNumber(1_234_567, 'pa')).toBe('12,34,567');
  });

  it.each(['fa-IR', 'bn-BD', 'mr-IN'])(
    'have our digits in the oldest browser in %s',
    async (tag) => {
      withoutTheDigitsOption();
      const fresh = await freshFormats();
      const written = [
        fresh.formatNumber(1_234_567, tag),
        fresh.formatDuration(3661, tag),
        fresh.formatDate(new Date(2027, 0, 21), { month: 'short', day: 'numeric' }, tag),
        formatRoomCount(9_876, tag),
        formatRoomCount(15_745, tag),
      ].join(' ');
      expect(written.match(/\p{Nd}/gu)!.join('')).toMatch(/^[0-9]{18,}$/);
    },
  );

  it('are still written when the browser refuses', async () => {
    vi.spyOn(Intl, 'NumberFormat').mockImplementation(function () {
      throw new RangeError('No such language');
    });
    expect((await freshFormats()).formatNumber(12_345, 'en')).toBe('12345');
  });

  it('carry the percent sign the way the texts of the language do', async () => {
    const show = async (language: string): Promise<void> => {
      setLanguageMode(language);
      await vi.waitFor(() => expect(getDisplayedLanguage()).toBe(language));
    };
    try {
      for (const [language, expected] of [
        ['en', '45%'],
        ['tr', '%45'],
        ['fr', '45\u202f%'],
        ['sv', '45\u00a0%'],
        ['ar', '\u200e45%'],
        ['pa', '45%'],
      ] as const) {
        await show(language);
        expect(formatPercent(45), language).toBe(expected);
      }
      for (const { code } of LANGUAGE_OPTIONS) {
        await show(code);
        const text = t('settings.default_0pct').replace(' %', '\u00a0%');
        expect(text.endsWith(formatPercent(0)), `${code}: ${text}`).toBe(true);
        expect(formatPercent(0), code).toMatch(/^\u200e?(?:%0|0[\u00a0\u202f]?%)$/u);
      }
    } finally {
      await show('en');
      bus.clear();
    }
  });
});

describe('lengths of time', () => {
  it.each([
    [0, '1초'],
    [1, '1초'],
    [59, '59초'],
    [60, '1분 0초'],
    [61, '1분 1초'],
    [3599, '59분 59초'],
    [3600, '1시간 0분 0초'],
    [3661, '1시간 1분 1초'],
    [86400, '24시간 0분 0초'],
  ])('write %i seconds without a raw-seconds wall', (seconds, expected) => {
    expect(formatDuration(seconds, 'ko')).toBe(expected);
  });

  it('use the unit grammar of the language', () => {
    expect(formatDuration(3661, 'en')).toBe('1 hour 1 minute 1 second');
  });

  it.each([
    ['ru', 21, '21 с'],
    ['ru', 61, '1 мин 1 с'],
    ['uk', 61, '1 хв 1 с'],
    ['cs', 61, '1 min 1 s'],
    ['pl', 61, '1 min 1 sek.'],
    ['kn', 61, '1 ನಿಮಿ 1 ಸೆಕೆಂ'],
    // The long Arabic form of one minute one second has no number in it.
    ['ar', 61, '1 د 1 ث'],
    ['ru', 3_600_000, '1000 ч 0 мин 0 с'],
  ])('use units that need no case ending inside a %s sentence', (language, seconds, expected) => {
    expect(formatDuration(seconds, language)).toBe(expected);
  });

  it.each(['fa', 'bn', 'mr'])('write the same digits as the rest of the app in %s', (language) => {
    expect(formatDuration(61, language).replace(/\D+/gu, ' ').trim()).toBe('1 1');
  });

  it('have the Punjabi units without help from the browser', () => {
    vi.spyOn(Intl, 'NumberFormat').mockImplementation(function () {
      throw new RangeError('No Punjabi units');
    });
    expect(formatDuration(81, 'en')).toBe('1m 21s');
    expect(formatDuration(21, 'pa')).toBe('21 ਸਕਿੰਟ');
    expect(formatDuration(81, 'pa')).toBe('1 ਮਿੰਟ 21 ਸਕਿੰਟ');
    expect(formatDuration(3600, 'pa')).toBe('1 ਘੰਟਾ 0 ਮਿੰਟ 0 ਸਕਿੰਟ');
    expect(formatDuration(86400, 'pa')).toBe('24 ਘੰਟੇ 0 ਮਿੰਟ 0 ਸਕਿੰਟ');
  });

  it('write the Punjabi units as the language data does', () => {
    const complete = (value: number, unit: string): string =>
      new Intl.NumberFormat('pa', { style: 'unit', unit, unitDisplay: 'long' }).format(value);
    for (let hours = 1; hours <= 24; hours += 1) {
      expect(formatDuration(hours * 3600, 'pa')).toBe(
        `${complete(hours, 'hour')} ${complete(0, 'minute')} ${complete(0, 'second')}`,
      );
    }
    for (let count = 1; count < 60; count += 1) {
      expect(formatDuration(count * 61, 'pa')).toBe(
        `${complete(count, 'minute')} ${complete(count, 'second')}`,
      );
    }
  });
});

describe('dates', () => {
  const WITH_WEEKDAY: DateParts = { month: 'long', day: 'numeric', weekday: 'long' };
  const SHORT: DateParts = { month: 'short', day: 'numeric' };

  // CI's clock is UTC, where a local day cannot be told from a UTC one.
  beforeEach(() => {
    vi.stubEnv('TZ', 'Asia/Kolkata');
    expect(new Date(2027, 0, 1).toISOString()).toBe('2026-12-31T18:30:00.000Z');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['ਸ਼ੁੱਕਰਵਾਰ, 1 ਜਨਵਰੀ', WITH_WEEKDAY],
    ['1 ਜਨ', SHORT],
  ])('write %s and every other day of a Punjabi year as the data does', (newYear, parts) => {
    const complete = new Intl.DateTimeFormat('pa-IN', { ...parts, ...DIGITS });
    withoutPunjabi();
    expect(formatDate(new Date(2027, 0, 1), parts, 'pa-IN')).toBe(newYear);
    for (let day = 1; day <= 365; day += 1) {
      const date = new Date(2027, 0, day);
      expect(formatDate(date, parts, 'pa-IN')).toBe(complete.format(date));
    }
  });

  it('follow the language data of every language', () => {
    const date = new Date(2027, 0, 1);
    for (const language of EVERY_TAG) {
      for (const parts of [WITH_WEEKDAY, SHORT]) {
        expect(formatDate(date, parts, language), language).toBe(
          new Intl.DateTimeFormat(language, { ...parts, ...DIGITS }).format(date),
        );
      }
    }
    expect(formatDate(date, SHORT, '')).toBe(
      new Intl.DateTimeFormat(undefined, SHORT).format(date),
    );
  });
});

describe('numbers typed in the texts', () => {
  it('use the digits 0 to 9 in every language, as the written ones do', () => {
    const files = ['src/i18n', 'browser/classic-runtime', 'public/manifests'].flatMap((folder) =>
      readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => `${folder}/${entry.name}`),
    );
    expect(files.length).toBeGreaterThan(2 * LANGUAGE_OPTIONS.length);
    for (const file of files) {
      const lines = readFileSync(file, 'utf8').split('\n');
      expect(
        lines.find((line) => /(?![0-9])\p{Nd}/u.test(line)),
        file,
      ).toBe(undefined);
    }
  });

  it('use the decimal mark of the language', () => {
    let count = 0;
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      const mark = formatNumber(0.5, htmlLang, 1).at(1);
      for (const [key, text] of Object.entries(APP_DICTIONARIES[code])) {
        for (const [typed, used] of text.matchAll(/(?<![\d.,])\d{1,3}([.,])\d{1,2}(?!\d)/gu)) {
          count += 1;
          expect(used, `${code}.${key}: ${typed}`).toBe(mark);
        }
      }
    }
    expect(count).toBeGreaterThanOrEqual(3 * LANGUAGE_OPTIONS.length);
  });

  it('group a thousand as the written ones do', () => {
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      // Some languages leave four digits together, but these texts group them all.
      const mark = formatNumber(50_000, htmlLang).slice(2, -3);
      expect(APP_DICTIONARIES[code]['youtube.playlist_too_long'], code).toContain(`5${mark}000`);
    }
  });
});
