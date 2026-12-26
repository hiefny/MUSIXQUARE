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

const inPx = (value: string | undefined, fontSize: number): number =>
  !value
    ? 0
    : value.endsWith('em')
      ? Number.parseFloat(value) * fontSize
      : Number.parseFloat(value);

/** The room a box's padding leaves its line above and below. */
function room(selector: string, fontSize: number) {
  const rule = declarationsOf(selector);
  return {
    above: inPx(rule['padding-top'] ?? rule['padding-block'], fontSize),
    below: inPx(rule['padding-bottom'] ?? rule['padding-block'], fontSize),
  };
}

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
      ['.account-dialog-title-edit-label', 20, 700],
      ['.chat-pinned-notice-label', 11, 600],
      ['.chat-preview-text', 15, 600, 19.5],
      ['.chat-preview-label', 15, 600, 19.5],
      ['.chat-preview-name', 15, 600, 19.5],
      ['.chat-preview-message', 15, 600, 19.5],
      ['.track-artist', 15, 400, 20],
      ['.yt-search-title', 13, 500, 13 * 1.35],
      ['.yt-search-channel', 11, 400, 14.3],
      ['.yt-preview-title', 13, 700, 13 * 1.35],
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

  it('invites to the chat on a 360px phone', async () => {
    // .play-secondary-area's 24px sides, .chat-preview-btn { padding: 0 20px },
    // the 20px icon and the 12px gap.
    expect(await tooWide('chat.start', 600, 360 - 2 * 24 - 2 * 20 - 20 - 12)).toEqual([]);
  }, 60_000);
});
