/**
 * Numbers, lengths of time and dates as the language on screen writes them.
 *
 * The app asks Intl for these in this file alone. Chrome on a computer comes
 * without Punjabi, and Edge without most of it: for "1,00,000", "21 ਸਕਿੰਟ" and
 * "ਸ਼ੁੱਕਰਵਾਰ, 1 ਜਨਵਰੀ" Intl writes "100,000", "21 seconds" and "M01 1, Fri"
 * there. So Punjabi is written here instead, as the Unicode CLDR has it, and a
 * room reads the same on all of its devices. The other languages are complete
 * in every browser. Anything new that Intl is to write needs its Punjabi here
 * too; the lint rule for Intl leads to this file.
 */

import { t, type I18nKey } from './index.ts';

function isPunjabi(language: string): boolean {
  return language.startsWith('pa');
}

/**
 * The digits are 1, 2, 3 in every language, as in the texts of the app. Left
 * alone, Intl writes others in Persian, Bengali and Marathi. The language tag
 * says so, because the oldest supported TV browser (Chromium 79) ignores the
 * option numberingSystem.
 */
function withOurDigits(language: string): string {
  return `${language}-u-nu-latn`;
}

// ─── Numbers ─────────────────────────────────────────────────────

const _numberFormats = new Map<string, Intl.NumberFormat>();

/**
 * "1,234,567" in English, "1.234.567" in German and "12,34,567" in Punjabi. A
 * whole number unless told otherwise.
 */
export function formatNumber(value: number, language: string, maximumFractionDigits = 0): string {
  const key = `${language} ${maximumFractionDigits}`;
  try {
    let format = _numberFormats.get(key);
    if (!format) {
      // Hindi puts the same marks in the same places, and no browser lacks it.
      format = new Intl.NumberFormat(withOurDigits(isPunjabi(language) ? 'hi' : language), {
        maximumFractionDigits,
      });
      _numberFormats.set(key, format);
    }
    return format.format(value);
  } catch {
    return String(value);
  }
}

/**
 * Writes a value the way the text `key` writes its own number: that text
 * carries the language's decimal mark, unit, spacing and percent sign side. In
 * a right-to-left language it also has the left-to-right mark that keeps the
 * unit on the same side of the number inside a sentence.
 */
export function formatLikeText(key: I18nKey, value: string): string {
  const text = t(key);
  const number = /(\u200e?%?)\d+(?:([.,])\d+)?/.exec(text);
  if (!number) return value;
  const unit = text.slice(number.index + number[0].length);
  return number[1] + value.replace('.', number[2] ?? '.') + unit;
}

/**
 * "2.5s" in English and "2,5 s" in German, for the settings (up to ten seconds).
 * Arabic has another word for whole numbers from 3 to 10, as the text of the
 * default "5.0" has it.
 */
export function formatSeconds(seconds: string): string {
  const value = Number(seconds);
  const likeFive = Number.isInteger(value) && value >= 3;
  return formatLikeText(likeFive ? 'settings.default_5s' : 'settings.default_01s', seconds);
}

/** "45%" in English, "%45" in Turkish and "45 %" in French, which no line end cuts in two. */
export function formatPercent(percent: number): string {
  return formatLikeText('settings.default_0pct', String(percent)).replace(' ', '\u00a0');
}

// ─── Lengths of time ─────────────────────────────────────────────

/**
 * Intl writes a unit in its dictionary form. In these languages the sentence
 * around it needs another case ("через 21 секунду"), and Arabic drops the
 * number from "one minute", so they take the short unit, which has no ending.
 */
const SHORT_UNIT_LANGUAGES = new Set(['ar', 'cs', 'kn', 'pl', 'ru', 'uk']);

const PUNJABI_UNITS = { hour: 'ਘੰਟੇ', minute: 'ਮਿੰਟ', second: 'ਸਕਿੰਟ' };

function formatTimeUnit(
  value: number,
  unit: 'hour' | 'minute' | 'second',
  language: string,
): string {
  if (isPunjabi(language)) {
    return `${value} ${unit === 'hour' && value === 1 ? 'ਘੰਟਾ' : PUNJABI_UNITS[unit]}`;
  }
  try {
    return new Intl.NumberFormat(withOurDigits(language), {
      style: 'unit',
      unit,
      unitDisplay: SHORT_UNIT_LANGUAGES.has(language.toLowerCase()) ? 'short' : 'long',
      useGrouping: false,
    }).format(value);
  } catch {
    const suffix = unit === 'hour' ? 'h' : unit === 'minute' ? 'm' : 's';
    return `${value}${suffix}`;
  }
}

/** "1 hour 0 minutes 5 seconds", for the inside of a sentence. At least one second. */
export function formatDuration(totalSeconds: number, language: string): string {
  const seconds = Math.max(1, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  const parts: string[] = [];

  if (hours > 0) parts.push(formatTimeUnit(hours, 'hour', language));
  if (hours > 0 || minutes > 0) parts.push(formatTimeUnit(minutes, 'minute', language));
  parts.push(formatTimeUnit(remainingSeconds, 'second', language));
  return parts.join(' ');
}

// ─── Dates ───────────────────────────────────────────────────────

/** A date with its weekday, or a short one to go beside a time. */
export type DateParts =
  { month: 'long'; day: 'numeric'; weekday: 'long' } | { month: 'short'; day: 'numeric' };

const PUNJABI_WEEKDAYS = ['ਐਤਵਾਰ', 'ਸੋਮਵਾਰ', 'ਮੰਗਲਵਾਰ', 'ਬੁੱਧਵਾਰ', 'ਵੀਰਵਾਰ', 'ਸ਼ੁੱਕਰਵਾਰ', 'ਸ਼ਨੀਵਾਰ'];

const PUNJABI_MONTHS = {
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

/** "Friday, January 1" with the weekday and "Jan 1" without it. */
export function formatDate(date: Date, parts: DateParts, language: string): string {
  if (isPunjabi(language)) {
    const day = `${date.getDate()} ${PUNJABI_MONTHS[parts.month][date.getMonth()]}`;
    return 'weekday' in parts ? `${PUNJABI_WEEKDAYS[date.getDay()]}, ${day}` : day;
  }
  return new Intl.DateTimeFormat(language ? withOurDigits(language) : undefined, parts).format(
    date,
  );
}
