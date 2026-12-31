import { describe, expect, it } from 'vitest';
import { formatPunjabiDate, type ChatDateParts } from '../punjabi-dates.ts';

/** Node carries the complete language data that Chrome and Edge on a computer leave out. */
const complete = (parts: ChatDateParts) =>
  new Intl.DateTimeFormat('pa-IN', { ...parts, numberingSystem: 'latn' });

describe('dates in Punjabi', () => {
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
