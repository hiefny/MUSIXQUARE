/**
 * The year in MUSIXQUARE's own copyright line. Raise it every January. The
 * pages and documents that cannot read it hold a copy, which
 * copyright-year.test.ts lists and compares with it.
 */
export const COPYRIGHT_YEAR = 2027;

/** Writes the year into a translated text. Only the legal text names it, as {{year}}. */
export function fillCopyrightYear(text: string): string {
  return text.replace('{{year}}', String(COPYRIGHT_YEAR));
}
