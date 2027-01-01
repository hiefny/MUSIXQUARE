/**
 * Chrome and Edge on a computer come without the Punjabi words for a thousand,
 * a hundred thousand and ten million, and Intl writes "15.7K" there. Every
 * browser gets them from here, as the Unicode CLDR has them.
 */
const PUNJABI_WORDS = [
  [1_000, 'ਹਜ਼ਾਰ'],
  [100_000, 'ਲੱਖ'],
  [10_000_000, 'ਕਰੋੜ'],
] as const;

/** "15.7 ਹਜ਼ਾਰ". From 99,950 on, which rounds to a hundred of them, it is "1 ਲੱਖ". */
function compactPunjabi(count: number): string {
  const [size, word] = PUNJABI_WORDS.find(([step]) => count < step * 99.95) ?? PUNJABI_WORDS[2];
  return `${Math.round((count * 10) / size) / 10}\u00a0${word}`;
}

/** The number of opened rooms on the About page: "9,876", and "15.7K" from 10,000 on. */
export function formatRoomCount(count: number, locale: string): string {
  if (count >= 10_000 && locale.startsWith('pa')) return compactPunjabi(count);
  try {
    return new Intl.NumberFormat(locale, {
      // The digits of the texts around it, also in Persian, Bengali and Marathi.
      numberingSystem: 'latn',
      ...(count < 10_000 ? {} : { notation: 'compact', maximumFractionDigits: 1 }),
    }).format(count);
  } catch {
    // Older WebKit builds may not support compact notation. The exact
    // integer is still a truthful, readable fallback and must not abort the
    // rest of the About-page interactions.
    return String(count);
  }
}
