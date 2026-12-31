import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatPunjabiDate, type ChatDateParts } from '../punjabi-dates.ts';

/** Node carries the complete language data that Chrome and Edge on a computer leave out. */
const complete = (parts: ChatDateParts) =>
  new Intl.DateTimeFormat('pa-IN', { ...parts, numberingSystem: 'latn' });

describe('dates in Punjabi', () => {
  // CI's clock is UTC, where a local day cannot be told from a UTC one.
  beforeEach(() => {
    vi.stubEnv('TZ', 'Asia/Kolkata');
    expect(new Date(2027, 0, 1).toISOString()).toBe('2026-12-31T18:30:00.000Z');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each<[string, ChatDateParts]>([
    ['ਸ਼ੁੱਕਰਵਾਰ, 1 ਜਨਵਰੀ', { month: 'long', day: 'numeric', weekday: 'long' }],
    ['1 ਜਨ', { month: 'short', day: 'numeric' }],
  ])('writes %s and every other day of the year as the language data does', (newYear, parts) => {
    expect(formatPunjabiDate(new Date(2027, 0, 1), parts)).toBe(newYear);
    const formatter = complete(parts);
    for (let day = 1; day <= 365; day += 1) {
      const date = new Date(2027, 0, day);
      expect(formatPunjabiDate(date, parts)).toBe(formatter.format(date));
    }
  });
});
