/** Any letter of a right-to-left script, or a mark that turns the text around. */
const RTL_TEXT_RE =
  /[\u0590-\u08ff\u200f\u202b\u202e\u2067\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

/**
 * A name, a title or a command put into a translated sentence keeps its own
 * direction and leaves the sentence's order alone. Left-to-right text on a
 * left-to-right page is returned as it is: the marks would change nothing.
 */
export function isolateBidi(text: string): string {
  const rightToLeftPage = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  return rightToLeftPage || RTL_TEXT_RE.test(text) ? `\u2068${text}\u2069` : text;
}
