import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatBotRetryDuration } from '../bot-rate-limit.ts';

describe('formatBotRetryDuration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [1, '1초'],
    [59, '59초'],
    [60, '1분 0초'],
    [61, '1분 1초'],
    [3599, '59분 59초'],
    [3600, '1시간 0분 0초'],
    [3661, '1시간 1분 1초'],
    [86400, '24시간 0분 0초'],
  ])('formats %i seconds without a raw-seconds wall', (seconds, expected) => {
    expect(formatBotRetryDuration(seconds, 'ko')).toBe(expected);
  });

  it('uses the active locale unit grammar', () => {
    expect(formatBotRetryDuration(3661, 'en')).toBe('1 hour 1 minute 1 second');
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
  ])('uses units that need no case ending inside a %s sentence', (locale, seconds, expected) => {
    expect(formatBotRetryDuration(seconds, locale)).toBe(expected);
  });

  it.each(['fa', 'bn', 'mr'])('writes the same digits as the rest of the app in %s', (locale) => {
    expect(formatBotRetryDuration(61, locale).replace(/\D+/gu, ' ').trim()).toBe('1 1');
  });

  it('has the Punjabi units without help from the browser', () => {
    vi.spyOn(Intl, 'NumberFormat').mockImplementation(function () {
      throw new RangeError('No Punjabi units');
    });
    expect(formatBotRetryDuration(81, 'en')).toBe('1m 21s');
    expect(formatBotRetryDuration(21, 'pa')).toBe('21 ਸਕਿੰਟ');
    expect(formatBotRetryDuration(81, 'pa')).toBe('1 ਮਿੰਟ 21 ਸਕਿੰਟ');
    expect(formatBotRetryDuration(3600, 'pa')).toBe('1 ਘੰਟਾ 0 ਮਿੰਟ 0 ਸਕਿੰਟ');
    expect(formatBotRetryDuration(86400, 'pa')).toBe('24 ਘੰਟੇ 0 ਮਿੰਟ 0 ਸਕਿੰਟ');
  });

  it('writes the Punjabi units as the language data does', () => {
    // Node carries the complete language data that Chrome on a computer leaves out.
    const complete = (value: number, unit: string): string =>
      new Intl.NumberFormat('pa', { style: 'unit', unit, unitDisplay: 'long' }).format(value);
    for (let hours = 1; hours <= 24; hours += 1) {
      expect(formatBotRetryDuration(hours * 3600, 'pa')).toBe(
        `${complete(hours, 'hour')} ${complete(0, 'minute')} ${complete(0, 'second')}`,
      );
    }
    for (let count = 1; count < 60; count += 1) {
      expect(formatBotRetryDuration(count * 61, 'pa')).toBe(
        `${complete(count, 'minute')} ${complete(count, 'second')}`,
      );
    }
  });
});
