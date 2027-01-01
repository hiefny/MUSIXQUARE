import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { fillCopyrightYear } from '../../core/copyright-year.ts';
import { APP_DICTIONARIES, type TranslationDictionary } from '../catalogs.ts';

// Owner decision 2026-10-29: the help tab names the four roles with the same
// words the role chips show (demo.role_center_short, common.left,
// common.right, demo.role_bass_short), so a reader matches each list item to
// a chip at a glance. Only the name inside <strong> follows the chips; the
// separator after it (':' or ' :' or '：'), the description and the markup stay
// as each catalog wrote them.
const ROLE_NAME_KEYS = [
  'demo.role_center_short',
  'common.left',
  'common.right',
  'demo.role_bass_short',
] as const;

const SEPARATOR = /\s*[:：]$/u;

// Owner decision 2026-12-29 (translation guide, rule 12): the owner wrote the
// texts of the help tab and fitted them to their length in every language.
// Correct only what is factually wrong, with the fewest words, and show the
// owner the sentence first; a spelling, spacing or grammar error may be
// corrected as it stands. List items and links of each text, in tab order:
const HELP_TEXT_SHAPE = {
  'help.install_app_html': { items: 4, links: 0 },
  'help.local_recommended_html': { items: 3, links: 0 },
  'setup.how_to_connect_html': { items: 3, links: 0 },
  'player.play_speakers_html': { items: 4, links: 0 },
  'player.play_media_action_html': { items: 3, links: 0 },
  'help.need_help_html': { items: 3, links: 1 },
  'legal.content_html': { items: 0, links: 10 },
} as const;
type HelpTextKey = keyof typeof HELP_TEXT_SHAPE;

/** The characters all seven texts have together, without their markup. */
const HELP_TEXT_LENGTH: Readonly<Record<string, number>> = {
  ar: 3114,
  bg: 3983,
  bn: 3478,
  cs: 3633,
  da: 3765,
  de: 3878,
  el: 4300,
  en: 3332,
  es: 3949,
  fa: 3457,
  fi: 3803,
  fil: 4161,
  fr: 4274,
  gu: 3281,
  he: 2897,
  hi: 3486,
  hu: 3974,
  id: 3591,
  it: 4145,
  ja: 1763,
  kn: 3615,
  ko: 1857,
  ml: 3919,
  mr: 3434,
  ms: 3847,
  nb: 3688,
  nl: 3804,
  pa: 3362,
  pl: 4046,
  'pt-br': 3779,
  ro: 3998,
  ru: 3983,
  sv: 3718,
  ta: 3940,
  te: 3692,
  th: 3092,
  tr: 3767,
  uk: 3836,
  ur: 3414,
  vi: 3510,
  'zh-hans': 1304,
  'zh-hant': 1316,
};

function chipWords(dictionary: TranslationDictionary): string[] {
  return ROLE_NAME_KEYS.map((key) => {
    const value = dictionary[key];
    if (value === undefined) throw new Error(`Missing chip word ${key}`);
    return value;
  });
}

function helpRoleNames(html: string): string[] {
  const document = new JSDOM(`<body>${html}</body>`).window.document;
  return [...document.querySelectorAll('ul.help-list > li > strong')].map((strong) => {
    const text = strong.textContent ?? '';
    expect(text, `separator after ${text}`).toMatch(SEPARATOR);
    return text.replace(SEPARATOR, '');
  });
}

describe('the owner’s texts in the help tab', () => {
  it('get no new line or link in any language', () => {
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      for (const [key, shape] of Object.entries(HELP_TEXT_SHAPE)) {
        const { body } = new JSDOM(`<body>${dictionary[key as HelpTextKey]}</body>`).window
          .document;
        expect(
          { items: body.querySelectorAll('li').length, links: body.querySelectorAll('a').length },
          `${language}.${key}`,
        ).toEqual(shape);
      }
    }
  });

  it('stay within the length they were fitted to', () => {
    const lengths = Object.entries(APP_DICTIONARIES).map(([language, dictionary]) => {
      const texts = (Object.keys(HELP_TEXT_SHAPE) as HelpTextKey[]).map((key) =>
        fillCopyrightYear(dictionary[key]).replace(/<[^>]+>/gu, ''),
      );
      return [language, [...texts.join('')].length] as const;
    });
    expect(lengths.map(([language]) => language).sort()).toEqual(
      Object.keys(HELP_TEXT_LENGTH).sort(),
    );
    const longer = lengths.filter(([language, length]) => length > HELP_TEXT_LENGTH[language]!);
    expect(longer).toEqual([]);
  });

  it('say what remote participants get without promising every feature', () => {
    // A file over 200 MB reaches only the devices on the host's network.
    const korean = APP_DICTIONARIES.ko['help.local_recommended_html'];
    expect(korean).toContain('<li>원격 참여자도 같은 기능을 이용할 수 있어요.</li>');
    expect(korean).not.toContain('모든 기능');
    // “Удалённые файлы” also means deleted files.
    const russian = APP_DICTIONARIES.ru['legal.content_html'];
    expect(russian).toContain('Файлы для удалённых участников до 24 часов хранятся');
    expect(russian).not.toContain('Удалённые файлы');
  });
});

describe('help tab role names', () => {
  it('name the four roles with each locale’s chip words', () => {
    const mismatches: string[] = [];
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const names = helpRoleNames(dictionary['player.play_speakers_html'] ?? '');
      const expected = chipWords(dictionary);
      expect(names, `${language} list items`).toHaveLength(ROLE_NAME_KEYS.length);
      if (names.join('|') !== expected.join('|')) {
        mismatches.push(`${language}: ${JSON.stringify(names)} != ${JSON.stringify(expected)}`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('keep the English fallback in both index.html help panels on the chip words', async () => {
    const html = await readFile('index.html', 'utf8');
    const document = new JSDOM(html).window.document;
    const panels = [...document.querySelectorAll('[data-i18n-html="player.play_speakers_html"]')];
    expect(panels).toHaveLength(2);
    const expected = chipWords(APP_DICTIONARIES.en);
    for (const panel of panels) {
      expect(helpRoleNames(panel.innerHTML)).toEqual(expected);
    }
  });

  it('keep every English help fallback in index.html equal to the English texts', async () => {
    const document = new JSDOM(await readFile('index.html', 'utf8')).window.document;
    const blocks = [...document.querySelectorAll('.help-desc[data-i18n-html]')];
    expect(blocks.length).toBeGreaterThanOrEqual(14);
    for (const block of blocks) {
      const key = block.getAttribute('data-i18n-html') ?? '';
      const english = fillCopyrightYear((APP_DICTIONARIES.en as TranslationDictionary)[key] ?? '');
      const expected = new JSDOM(`<body>${english}</body>`).window.document.body.innerHTML;
      expect(block.innerHTML, key).toBe(expected);
    }
  });
});
