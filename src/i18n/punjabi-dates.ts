/**
 * Dates in Punjabi.
 *
 * Chrome and Edge on a computer come without the Punjabi names of the months
 * and days, and Intl writes "M01 1, Fri" there. Every browser gets the names
 * from here, as the Unicode CLDR has them, so a room reads the same date on
 * all of its devices.
 */

/** The parts of a date in the chat: with its weekday, or short beside a time. */
export type ChatDateParts =
  { month: 'long'; day: 'numeric'; weekday: 'long' } | { month: 'short'; day: 'numeric' };

const WEEKDAYS = ['ਐਤਵਾਰ', 'ਸੋਮਵਾਰ', 'ਮੰਗਲਵਾਰ', 'ਬੁੱਧਵਾਰ', 'ਵੀਰਵਾਰ', 'ਸ਼ੁੱਕਰਵਾਰ', 'ਸ਼ਨੀਵਾਰ'];

const MONTHS = {
  long: [
    'ਜਨਵਰੀ',
    'ਫ਼ਰਵਰੀ',
    'ਮਾਰਚ',
    'ਅਪ੍ਰੈਲ',
    'ਮਈ',
    'ਜੂਨ',
    'ਜੁਲਾਈ',
    'ਅਗਸਤ',
    'ਸਤੰਬਰ',
    'ਅਕਤੂਬਰ',
    'ਨਵੰਬਰ',
    'ਦਸੰਬਰ',
  ],
  short: ['ਜਨ', 'ਫ਼ਰ', 'ਮਾਰਚ', 'ਅਪ੍ਰੈ', 'ਮਈ', 'ਜੂਨ', 'ਜੁਲਾ', 'ਅਗ', 'ਸਤੰ', 'ਅਕਤੂ', 'ਨਵੰ', 'ਦਸੰ'],
};

/** "ਸ਼ੁੱਕਰਵਾਰ, 1 ਜਨਵਰੀ" with the weekday, "1 ਜਨ" without it. */
export function formatPunjabiDate(date: Date, parts: ChatDateParts): string {
  const day = `${date.getDate()} ${MONTHS[parts.month][date.getMonth()]}`;
  return 'weekday' in parts ? `${WEEKDAYS[date.getDay()]}, ${day}` : day;
}
