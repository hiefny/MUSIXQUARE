import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse as parseCss } from 'postcss';
import { describe, expect, it } from 'vitest';

import { APP_DICTIONARIES } from '../catalogs.ts';
import { LANGUAGE_OPTIONS } from '../locales.ts';
import { createLabelWidthHarness } from './helpers/label-width-harness.ts';

/**
 * One-line boxes clip for their width, to end in an ellipsis, and the same
 * clip cuts what a script draws above or below the line: Telugu and Kannada
 * conjuncts, Arabic tails, the second mark of a Vietnamese capital. These
 * tests read each box from the stylesheet and lay the app's own glyphs in it.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
/** Less than a third of a pixel of a glyph's edge does not show as a cut. */
const TOLERANCE_PX = 0.35;

const harness = createLabelWidthHarness({ repoRoot: REPO_ROOT });
const root = parseCss(readFileSync(`${REPO_ROOT}css/style.css`, 'utf8'));

/** What the rules outside media queries declare for a selector, later ones winning. */
function declarationsOf(selector: string): Record<string, string> {
  const values: Record<string, string> = {};
  root.walkRules((rule) => {
    const parent = rule.parent;
    if (parent?.type === 'atrule' && (parent as { name?: string }).name !== 'layer') return;
    if (!rule.selectors.includes(selector)) return;
    rule.walkDecls(({ prop, value }) => {
      values[prop] = value;
    });
  });
  return values;
}

/** What the rules under one media condition declare for a selector. */
function declarationsIn(params: string, selector: string): Record<string, string> {
  const values: Record<string, string> = {};
  root.walkAtRules('media', (media) => {
    if (media.params !== params) return;
    media.walkRules((rule) => {
      if (!rule.selectors.includes(selector)) return;
      rule.walkDecls(({ prop, value }) => {
        values[prop] = value;
      });
    });
  });
  return values;
}

const inPx = (value: string | undefined, fontSize: number): number =>
  !value
    ? 0
    : value.endsWith('em')
      ? Number.parseFloat(value) * fontSize
      : Number.parseFloat(value);

/** The room a box's padding leaves its line above and below. */
function room(selector: string, fontSize: number) {
  const rule = declarationsOf(selector);
  const block = rule['padding-block']?.split(' ');
  return {
    above: inPx(rule['padding-top'] ?? block?.at(0), fontSize),
    below: inPx(rule['padding-bottom'] ?? block?.at(-1), fontSize),
  };
}

/** The line height a rule sets itself, in px. */
const ownLineHeight = (selector: string, fontSize: number): number =>
  Number(declarationsOf(selector)['line-height']) * fontSize;

interface Line {
  readonly fontSize: number;
  readonly weight: number;
  /** Absent for `line-height: normal`, which grows with the faces used. */
  readonly lineHeight?: number;
  /** The clipping box's room beside the line. */
  readonly above?: number;
  readonly below?: number;
}

/** How much of a text's ink its box cuts, in px. */
async function cutOf(text: string, htmlLang: string, line: Line) {
  const { fontSize, weight, lineHeight, above = 0, below = 0 } = line;
  const ink = await harness.measure(text, { htmlLang, fontSize, weight });
  const baseline =
    lineHeight === undefined
      ? ink.normalAscent
      : (lineHeight - (ink.ascent + ink.descent)) / 2 + ink.ascent;
  return {
    above: ink.inkAbove - baseline - above,
    below: lineHeight === undefined ? 0 : ink.inkBelow - (lineHeight - baseline) - below,
  };
}

/** Every language whose own copy a line cuts. */
async function cutCopy(keys: readonly string[], lineFor: (htmlLang: string) => Line) {
  const cut: string[] = [];
  for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
    const dictionary = APP_DICTIONARIES[code] as Readonly<Record<string, string>>;
    for (const key of keys) {
      const { above, below } = await cutOf(dictionary[key]!, htmlLang, lineFor(htmlLang));
      if (Math.max(above, below) > TOLERANCE_PX)
        cut.push(`${code} ${key}: ${above.toFixed(1)}px above, ${below.toFixed(1)}px below`);
    }
  }
  return cut;
}

describe('one-line boxes keep the whole letter', () => {
  it('shows every tab name whole on phones and in the side rail', async () => {
    const keys = ['home', 'playlist_compact', 'connect_compact', 'settings_compact', 'help'];
    for (const fontSize of [10, 13]) {
      const cut = await cutCopy(
        keys.map((key) => `nav.${key}`),
        () => ({
          fontSize,
          weight: 700,
          lineHeight: Number(declarationsOf('.nav-item span')['line-height']) * fontSize,
          ...room('.nav-item span', fontSize),
        }),
      );
      expect(cut, `${fontSize}px`).toEqual([]);
    }
  }, 60_000);

  it('shows the player title and the line under it whole, on the same rows as before', async () => {
    const wrapper = declarationsOf('.track-title-wrapper');
    const height = inPx(wrapper.height, 0);
    // css/desktop.css sets the wide title in 24px on a 36px line.
    for (const [fontSize, lineHeight] of [
      [20, 32],
      [24, 36],
    ] as const) {
      const line = { fontSize, weight: 700, lineHeight, below: height - lineHeight };
      expect(await cutCopy(['player.no_media'], () => line), `${fontSize}px`).toEqual([]);
    }
    expect(height + inPx(wrapper.margin!.split(' ').at(-1), 0)).toBe(32);

    const artist = { fontSize: 15, weight: 400, lineHeight: 20, ...room('.track-artist', 15) };
    expect(
      await cutCopy(['player.select_file_hint', 'player.wait_for_media_hint'], () => artist),
    ).toEqual([]);
  }, 60_000);

  it('shows the closed chat line and the demo lines whole', async () => {
    const chat = { fontSize: 15, weight: 600, lineHeight: 19.5, ...room('.chat-preview-text', 15) };
    expect(await cutCopy(['chat.start'], () => chat)).toEqual([]);
    const step = { fontSize: 13, weight: 700, lineHeight: 15.6 };
    expect(
      await cutCopy(
        ['demo.step_connect', 'demo.step_role', 'demo.step_effects', 'demo.step_finish'],
        () => ({ ...step, ...room('.demo-step-nav button span', 13) }),
      ),
    ).toEqual([]);
    const credit = { fontSize: 13, weight: 400, lineHeight: 16.9 };
    const words = '.demo-track-artist > :not(.demo-track-percent)';
    expect(
      await cutCopy(['transfer.demo_loading_short'], () => ({ ...credit, ...room(words, 13) })),
    ).toEqual([]);
  }, 60_000);

  it('gives the header status a taller line where an 18px one cuts the letters', async () => {
    const lineHeightFor = (htmlLang: string) =>
      Number.parseFloat(
        declarationsOf(`html:lang(${htmlLang.split('-')[0]}) .header-loading-text`)[
          '--status-line-height'
        ] ?? declarationsOf('.header-loading-text')['line-height']!,
      );
    // Up to a pixel of a deep tail is the most the shared 18px line may cut.
    const cut: string[] = [];
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      const lineHeight = lineHeightFor(htmlLang);
      // Two lines fit the compact sidebar's 54px rail.
      expect(lineHeight * 2, code).toBeLessThanOrEqual(54);
      const dictionary = APP_DICTIONARIES[code] as Readonly<Record<string, string>>;
      for (const key of [
        'transfer.demo_loading_short',
        'transfer.check_conn_type',
        'transfer.file_requesting',
        'transfer.receiving',
        'pro.downloading',
      ]) {
        const { below } = await cutOf(dictionary[key]!, htmlLang, {
          fontSize: 14,
          weight: 600,
          lineHeight,
        });
        if (below > 1) cut.push(`${code} ${key}: ${below.toFixed(1)}px`);
      }
    }
    expect(cut).toEqual([]);
  }, 60_000);

  it("keeps a Vietnamese capital's upper mark in every box that shows a name", async () => {
    for (const [selector, fontSize, weight, lineHeight] of [
      ['.track-name-text', 15, 500],
      ['.sub-name', 13, 500],
      ['.device-row .d-name-label', 16, 500],
      ['.administrator-row .d-name', 16, 500],
      ['#role-text', 11, 600],
      ['.account-dialog-title-edit-label', 20, 700, ownLineHeight('.dialog-title', 20)],
      ['.chat-pinned-notice-label', 11, 600],
      ['.chat-preview-text', 15, 600, 19.5],
      ['.chat-preview-label', 15, 600, 19.5],
      ['.chat-preview-name', 15, 600, 19.5],
      ['.chat-preview-message', 15, 600, 19.5],
      ['.track-artist', 15, 400, 20],
      ['.yt-search-title', 13, 500, ownLineHeight('.yt-search-title', 13)],
      ['.yt-search-channel', 11, 400, 14.3],
      ['.yt-preview-title', 13, 700, ownLineHeight('.yt-preview-title', 13)],
      ['.yt-preview-channel', 11, 400],
    ] as const) {
      const { above } = await cutOf('ẤẾỔỄẪ', 'ko', {
        fontSize,
        weight,
        lineHeight,
        above: room(selector, fontSize).above,
      });
      expect(above, selector).toBeLessThanOrEqual(TOLERANCE_PX);
    }
  }, 60_000);

  // What people write and what videos are called, in a Korean UI.
  const DEEP_SCRIPTS = {
    Telugu: 'స్త్రీ సెట్టింగ్‌లు క్ష్మీ',
    Kannada: 'ಸ್ತ್ರೀ ಪ್ಲೇಲಿಸ್ಟ್ ಕ್ಷ್ಮೀ',
    Thai: 'ที่นี่ปู่กี้ ญู ฎุ',
    Hindi: 'स्त्री क़ु र्कै ट्रू',
    Bengali: 'ক্ষ্রু র্কৈ ট্রু',
    'Arabic with vowel marks': 'بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ',
  };

  it('shows titles and notices of several lines whole, and nothing of the line they hide', async () => {
    for (const [selector, weight] of [
      ['.yt-search-title', 500],
      ['.yt-search-result.selected .yt-search-title', 700],
      ['.yt-preview-title', 700],
      ['.chat-yt-title', 400],
      ['.chat-pinned-notice-text', 400],
    ] as const) {
      const box = selector.split(' ').at(-1)!;
      const line = { fontSize: 13, weight, lineHeight: ownLineHeight(box, 13) };
      const { above, below } = room(box, 13);
      for (const [script, text] of Object.entries(DEEP_SCRIPTS)) {
        const cut = await cutOf(text, 'ko', { ...line, above, below });
        expect(cut.above, `${selector} ${script} above`).toBeLessThanOrEqual(TOLERANCE_PX);
        expect(cut.below, `${selector} ${script} below`).toBeLessThanOrEqual(TOLERANCE_PX);
      }
      // The hidden line's letters start this far under the last shown one. The
      // tips of stacked Arabic vowel marks pass even a box without the room below.
      const hidden = { ...DEEP_SCRIPTS, Korean: '한글 뷁', Latin: 'Áldfhk' };
      for (const [script, text] of Object.entries(hidden)) {
        const { above: rise } = await cutOf(text, 'ko', line);
        const limit = script === 'Arabic with vowel marks' ? 3 : 1;
        expect(below + rise, `${selector} hides ${script}`).toBeLessThanOrEqual(limit);
      }
    }
  }, 60_000);

  it('shows an account name whole in the title that ends a long one', async () => {
    const line = {
      fontSize: 20,
      weight: 700,
      lineHeight: ownLineHeight('.dialog-title', 20),
      ...room('.account-dialog-title-edit-label', 20),
    };
    for (const [script, text] of Object.entries(DEEP_SCRIPTS)) {
      const { above, below } = await cutOf(text, 'ko', line);
      expect(above, `${script} above`).toBeLessThanOrEqual(TOLERANCE_PX);
      expect(below, `${script} below`).toBeLessThanOrEqual(TOLERANCE_PX);
    }
  }, 60_000);

  it('shows a playlist name whole in the playlist window', async () => {
    const line = {
      fontSize: 15,
      lineHeight: ownLineHeight('.language-option-native', 15),
      ...room('.playlist-slot-name-base', 15),
    };
    for (const weight of [500, 700]) {
      for (const [script, text] of Object.entries(DEEP_SCRIPTS)) {
        const { above, below } = await cutOf(text, 'ko', { ...line, weight });
        expect(Math.max(above, below), `${script} ${weight}`).toBeLessThanOrEqual(TOLERANCE_PX);
      }
      expect(await cutCopy(['nav.playlist_compact'], () => ({ ...line, weight }))).toEqual([]);
    }
  }, 60_000);
});

describe('one-line copy fits its line', () => {
  /** Every language whose copy is wider than the room. */
  async function tooWide(key: string, weight: number, width: number) {
    const wide: string[] = [];
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      const text = (APP_DICTIONARIES[code] as Readonly<Record<string, string>>)[key]!;
      const measured = await harness.measure(text, { htmlLang, fontSize: 15, weight });
      if (measured.width > width) wide.push(`${code}: ${measured.width.toFixed(0)}px`);
    }
    return wide;
  }

  it('says what to do under the empty player on a 360px phone', async () => {
    // .track-box { padding: 20px 24px 0 }.
    const width = 360 - 2 * 24;
    expect(await tooWide('player.select_file_hint', 400, width)).toEqual([]);
    expect(await tooWide('player.wait_for_media_hint', 400, width)).toEqual([]);
  }, 60_000);

  it('names the playlist whole in its tab title on a 360px phone', async () => {
    const button = declarationsOf('.playlist-switch-button');
    const [paddingStart, paddingEnd] = button['padding-inline']!.split(' ');
    const phone = '(max-width: 389px)';
    // .tab-header { padding: 32px 32px 12px }, and .playlist-title-area holds
    // three 44px buttons with a -4px end margin.
    const line = 360 - 2 * 32 - (3 * 44 - 4) - inPx(button['margin-inline']!.split(' ')[0], 28);
    const wide: string[] = [];
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      const gap =
        declarationsIn(phone, `.playlist-switch-button:lang(${htmlLang})`).gap ?? button.gap;
      const fontSize = inPx(
        declarationsIn(phone, `.tab-header .tab-title:lang(${htmlLang})`)['font-size'] ??
          declarationsOf('.tab-title')['font-size'],
        28,
      );
      const width =
        line -
        inPx(paddingStart, 28) -
        inPx(paddingEnd, 28) -
        inPx(gap, 28) -
        inPx(declarationsOf('.playlist-switch-button svg').width, 28);
      const name = APP_DICTIONARIES[code]['nav.playlist_compact'];
      const measured = await harness.measure(name, { htmlLang, fontSize, weight: 700 });
      if (measured.width > width) wide.push(`${code}: ${measured.width.toFixed(1)} of ${width}px`);
    }
    expect(wide).toEqual([]);
  }, 60_000);

  it('invites to the chat on a 320px phone', async () => {
    // .play-secondary-area's 24px sides, .chat-preview-btn { padding: 0 20px },
    // the 20px icon and the 12px gap.
    expect(await tooWide('chat.start', 600, 320 - 2 * 24 - 2 * 20 - 20 - 12)).toEqual([]);
  }, 60_000);

  it("keeps every word of the account title's prompt whole on a 320px phone", async () => {
    const button = declarationsOf('.account-dialog-title-edit');
    // .dialog-overlay's 24px and .account-dialog-header's 20px sides.
    const width =
      320 -
      2 * 24 -
      2 * 20 -
      inPx(button['padding-inline-start'], 20) -
      inPx(button['padding-inline-end'], 20) -
      inPx(button.gap, 20) -
      inPx(declarationsOf('.account-dialog-title-edit-icon').width, 20);
    const wide: string[] = [];
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      for (const word of APP_DICTIONARIES[code]['account.nickname_title'].split(' ')) {
        const measured = await harness.measure(word, { htmlLang, fontSize: 20, weight: 700 });
        if (measured.width > width) wide.push(`${code}: ${measured.width.toFixed(1)}px`);
      }
    }
    expect(wide).toEqual([]);
  }, 60_000);

  it('breaks no word of the media options on a 320px phone', async () => {
    const narrow = '(max-width: 359.98px)';
    const button = declarationsOf('.file-select-btn');
    const icon = { ...declarationsOf('.btn-icon-bg'), ...declarationsIn(narrow, '.btn-icon-bg') };
    // .onboarding-card's 28px and .setup-card's 28px sides, the 2px border.
    const width =
      320 -
      2 * 56 -
      2 * 2 -
      2 * inPx(button.padding!.split(' ').at(-1), 14) -
      inPx(icon.width, 14) -
      inPx(icon['margin-inline-end'], 14) -
      inPx(button.gap, 14);
    expect(declarationsIn(narrow, '.file-select-btn .media-source-label-row')).toMatchObject({
      'padding-inline-end': '0',
    });
    const wide: string[] = [];
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      for (const key of [
        'help.load_local',
        'help.youtube_compat',
        'system_audio.button',
      ] as const) {
        // Japanese breaks after the particle; the rest of its letters are one word.
        for (const word of APP_DICTIONARIES[code][key].split(/ |(?<=を)/u)) {
          const measured = await harness.measure(word, { htmlLang, fontSize: 14, weight: 600 });
          if (measured.width > width) wide.push(`${code} ${key}: ${measured.width.toFixed(0)}px`);
        }
      }
    }
    expect(wide).toEqual([]);
  }, 60_000);

  it('narrows a wrapped label to its longest word only in the button it was measured for', () => {
    // The tour's exit button shares the class, but its short label fits one line.
    const narrowed: string[] = [];
    root.walkDecls('width', ({ value, parent }) => {
      if (value !== 'min-content') return;
      narrowed.push(...(parent as { selectors: string[] }).selectors);
    });
    const labels = narrowed.filter((selector) => selector.includes(':lang('));
    expect(labels).not.toEqual([]);
    expect(labels.filter((selector) => !selector.startsWith('#'))).toEqual([]);
  });

  it('names the key that opens the chat commands before the hint is cut', async () => {
    // The composer on one line, beside its send button: 244px at 320px.
    const hidden: string[] = [];
    const cut: string[] = [];
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      const text = APP_DICTIONARIES[code]['chat.placeholder'];
      const style = { htmlLang, fontSize: 16, weight: 400 };
      const ellipsis = (await harness.measure('…', style)).width;
      const slash = await harness.measure(text.slice(0, text.indexOf('/') + 1), style);
      if (slash.width + ellipsis > 244) hidden.push(`${code}: ${slash.width.toFixed(0)}px`);
      const whole = (await harness.measure(text, style)).width;
      if (whole > 284) cut.push(`${code}: ${whole.toFixed(0)}px`);
    }
    expect(hidden, 'the slash at 320px').toEqual([]);
    expect(cut, 'the hint at 360px').toEqual([]);
  }, 60_000);

  it('keeps every word of the pill labels between the side paddings on a 320px phone', async () => {
    const paddingOf = (selector: string) =>
      Number.parseFloat(
        declarationsOf(selector)['padding-inline'] ??
          declarationsOf(selector).padding!.split(' ').at(-1)!,
      );
    // The setup actions grow to these sides for a label that needs them.
    const narrowest = (selector: string) =>
      Number.parseFloat(declarationsIn('(max-width: 359.98px)', selector)['padding-inline']!);
    const setup =
      320 -
      2 * narrowest('#setup-overlay .setup-mobile-view > .ob-actions') -
      2 * narrowest('#setup-actions > :is(.btn-ob-primary, .btn-ob-secondary)');
    // Beside the 56px Back button and its 10px gap.
    const setupBesideBack = setup - 56 - 10;
    // .section-group's 44px sides, the 20px icon and its 8px gap.
    const connect = (selector: string) => 320 - 2 * 44 - 2 * paddingOf(selector) - 20 - 8;
    const wide: string[] = [];
    for (const [key, width] of [
      ['setup.host_button', setup],
      ['setup.guest_button', setup],
      ['common.start', setupBesideBack],
      ['setup.joining', setupBesideBack],
      ['common.retry', setupBesideBack],
      ['common.refresh', setupBesideBack],
      ['common.wait', setupBesideBack],
      ['account.change_nickname', connect('.accent-action-btn')],
      ['settings.leave_session', connect('.leave-session-btn')],
    ] as const) {
      for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
        for (const word of APP_DICTIONARIES[code][key].split(' ')) {
          const measured = await harness.measure(word, { htmlLang, fontSize: 15, weight: 600 });
          if (measured.width > width) wide.push(`${code} ${key}: ${measured.width.toFixed(0)}px`);
        }
      }
    }
    expect(wide).toEqual([]);
    for (const icon of ['.accent-action-btn svg', '.leave-session-btn svg']) {
      expect(declarationsOf(icon).flex, icon).toBe('none');
    }
  }, 60_000);
});
