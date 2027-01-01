import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_DICTIONARIES } from '../../i18n/catalogs.ts';
import { COPYRIGHT_YEAR } from '../copyright-year.ts';

// The pages and documents that cannot read COPYRIGHT_YEAR, and how often each
// one writes the year. They are raised by hand together with the constant. Code
// and translations read the constant and write no year of their own.
const COPIES = {
  '.workshop/developers/developers.html': 1,
  '.workshop/faq/faq.html': 1,
  '.workshop/landing/landing.html': 1,
  '.workshop/privacy/privacy.html': 1,
  '.workshop/sitemap/sitemap.html': 1,
  '.workshop/status/status.html': 1,
  '.workshop/terms/terms.html': 1,
  '.workshop/translate/translate.html': 1,
  'README.md': 1,
  'index.html': 2,
  'public/blog/index.html': 1,
  'public/designsystem/index.html': 1,
  'public/history/index.html': 1,
  'scripts/mx/npm/README.md': 1,
};

/** MUSIXQUARE's own line: its name after a sign and a year, or after a range of years. */
const SIGN = '©|&copy;|&#169;|&#x[aA]9;|\\([cC]\\)|[cC]opyright';
const OWN_LINE = new RegExp(`(?:${SIGN})\\s*(?:\\d{4}\\s*[-–]\\s*)?(\\d{4})\\s+MUSIXQUARE`, 'gu');

/** Every file that holds a sign and the name, without docs/, whose records keep their year. */
function filesWithASign(): string[] {
  // The first two options keep a person's own git settings out of the list.
  const options = ['--no-color', '--no-recurse-submodules', '--untracked', '-z', '-l', '-I', '-E'];
  const both = ['--all-match', '-e', SIGN, '-e', 'MUSIXQUARE'];
  const listed = execFileSync('git', ['grep', ...options, ...both, '--', '.', ':!docs'], {
    encoding: 'utf8',
  });
  return listed.split('\0').filter(Boolean);
}

describe('the copyright year', () => {
  it('is the same in every page and document that holds a copy', () => {
    const found = Object.fromEntries(
      filesWithASign()
        .map((path): [string, string[]] => [
          path,
          Array.from(readFileSync(path, 'utf8').matchAll(OWN_LINE), ([, year]) => year ?? ''),
        ])
        .filter(([, years]) => years.length > 0),
    );
    const expected = Object.fromEntries(
      Object.entries(COPIES).map(([path, count]) => [
        path,
        Array.from({ length: count }, () => String(COPYRIGHT_YEAR)),
      ]),
    );
    expect(found).toEqual(expected);
  });

  it('comes from the constant in every language', () => {
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const legal = dictionary['legal.content_html'].replace('&copy;', '©');
      expect(legal.split('<strong>© {{year}} MUSIXQUARE</strong>'), language).toHaveLength(2);
    }
  });
});
