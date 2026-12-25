import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { MAX_SYSTEM_AUDIO_DEVICES } from '../../core/constants.ts';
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

  it('name the three media options with the words on their buttons', () => {
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      expect(helpRoleNames(dictionary['player.play_media_action_html'] ?? ''), language).toEqual([
        dictionary['help.load_local'],
        dictionary['help.youtube_compat'],
        dictionary['system_audio.button'],
      ]);
    }
  });

  it('name the media permission and the Sync button as the app shows them', () => {
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const media = dictionary['player.play_media_action_html'] ?? '';
      expect(media, language).toContain(dictionary['connect.permission_media_add']);
      expect(media, `${language} system audio limit`).toContain(String(MAX_SYSTEM_AUDIO_DEVICES));
      expect(dictionary['help.need_help_html'], language).toContain(
        dictionary['player.sync_compact'],
      );
    }
  });

  it('link the status page from the troubleshooting list and the footer', () => {
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      for (const key of ['help.need_help_html', 'legal.content_html'] as const) {
        const document = new JSDOM(`<body>${dictionary[key] ?? ''}</body>`).window.document;
        const links = document.querySelectorAll('a[href="/status"]');
        expect(links, `${language}.${key}`).toHaveLength(1);
        expect(links[0]?.getAttribute('target'), `${language}.${key}`).toBe('_blank');
      }
    }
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
      const english = (APP_DICTIONARIES.en as TranslationDictionary)[key] ?? '';
      const expected = new JSDOM(`<body>${english}</body>`).window.document.body.innerHTML;
      expect(block.innerHTML, key).toBe(expected);
    }
  });
});
