/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse as parseCss, type AtRule, type Rule } from 'postcss';
import { beforeAll, describe, expect, it } from 'vitest';
import { compileButtonColors } from '../../../scripts/button-colors.mts';
import { CHAT_LIMIT_FLASH_HOLD_MS, CHAT_LIMIT_WARN_START } from '../../chat/message-length.ts';
import { MAX_MSG_LENGTH } from '../../core/constants.ts';
import en from '../../i18n/en.ts';
import { CARD, windowLengths } from './window-lengths.ts';

function appPalette(): string {
  const sheet = parseCss(readFileSync(resolve('css/style.css'), 'utf8'));
  compileButtonColors(sheet);
  return sheet.toString();
}

const PLAY_PATH = 'M8 5v14l11-7z';
const PLAY_MEDIA_PATH =
  'm431-341 184-122q9-6 9-17t-9-17L431-619q-10-7-20.5-1.5T400-603v246q0 12 10.5 17.5T431-341Zm49 261q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-32 5-64t15-63q5-16 20.5-21.5T150-626q15 8 21.5 23.5T173-570q-6 22-9.5 44.5T160-480q0 134 93 227t227 93q134 0 227-93t93-227q0-134-93-227t-227-93q-24 0-47.5 3.5T386-786q-17 5-32-1t-22-21q-7-15-.5-30.5T354-859q30-11 62-16t64-5q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80ZM177.5-697.5Q160-715 160-740t17.5-42.5Q195-800 220-800t42.5 17.5Q280-765 280-740t-17.5 42.5Q245-680 220-680t-42.5-17.5ZM480-480Z';
const YOUTUBE_PLAYLIST_PATH = 'M4 10h12v2H4zm0-4h12v2H4zm0 8h8v2H4zm10 0v6l5-3z';
const FILE_PATH =
  'M12 3v9.28c-.47-.17-.97-.28-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.16-1.75 4.45-4H15V6h4V3h-7Z';
const CLOSE_PATH =
  'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12Z';
const EXPAND_PATH = 'm6.5 9 5.5 5.5L17.5 9';
const CHECK_PATH = 'M4.65 11.95l4.55 4.55L19.35 6.35';
const MINUS_PATH = 'M7 12h10';
const DELETE_PATH = 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z';
const CROWN_PATH = 'M5 16 3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm1 2h12v2H6z';
const REPEAT_PATH = 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z';
const SHUFFLE_PATH =
  'M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41ZM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5Zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13Z';
const ADD_PATH = 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2Z';

const NAV_PATHS = [
  FILE_PATH,
  'M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z',
  'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z',
  'M433-80q-27 0-46.5-18T363-142l-9-66q-13-5-24.5-12T307-235l-62 26q-25 11-50 2t-39-32l-47-82q-14-23-8-49t27-43l53-40q-1-7-1-13.5v-27q0-6.5 1-13.5l-53-40q-21-17-27-43t8-49l47-82q14-23 39-32t50 2l62 26q11-8 23-15t24-12l9-66q4-26 23.5-44t46.5-18h94q27 0 46.5 18t23.5 44l9 66q13 5 24.5 12t22.5 15l62-26q25-11 50-2t39 32l47 82q14 23 8 49t-27 43l-53 40q1 7 1 13.5v27q0 6.5-2 13.5l53 40q21 17 27 43t-8 49l-48 82q-14 23-39 32t-50-2l-60-26q-11 8-23 15t-24 12l-9 66q-4 26-23.5 44T527-80h-94Zm7-80h79l14-106q31-8 57.5-23.5T639-327l99 41 39-68-86-65q5-14 7-29.5t2-31.5q0-16-2-31.5t-7-29.5l86-65-39-68-99 42q-22-23-48.5-38.5T533-694l-13-106h-79l-14 106q-31 8-57.5 23.5T321-633l-99-41-39 68 86 64q-5 15-7 30t-2 32q0 16 2 31t7 30l-86 65 39 68 99-42q22 23 48.5 38.5T427-266l13 106Zm42-180q58 0 99-41t41-99q0-58-41-99t-99-41q-59 0-99.5 41T342-480q0 58 40.5 99t99.5 41Zm-2-140Z',
  'M11 18h2v-2h-2v2zm1-16C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm0-14c-2.21 0-4 1.79-4 4h2c0-1.1.9-2 2-2s2 .9 2 2c0 2-3 1.75-3 5h2c0-2.25 3-2.5 3-5 0-2.21-1.79-4-4-4z',
] as const;

let designDocument: Document;
let designSource: string;
let designStylesheet: string;
let designTokenStylesheet: string;

function normalizedPath(path: string | null): string {
  return (path ?? '').replace(/[\s,]+/gu, '').toLowerCase();
}

function customPropertyValue(stylesheet: string, token: string): string | undefined {
  const escapedToken = token.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return stylesheet
    .match(new RegExp(`${escapedToken}\\s*:\\s*([^;]+);`, 'iu'))?.[1]
    ?.trim()
    .toLowerCase();
}

/** The declarations of every rule with exactly this selector, comments removed. */
function paletteBlock(stylesheet: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const blocks = [
    ...stylesheet
      .replace(/\/\*[\s\S]*?\*\//gu, '')
      .matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'gu')),
  ];
  expect(blocks.length, selector).toBeGreaterThan(0);
  return blocks.map((match) => match[1]).join('\n');
}

/** Dark, light and both more-contrast palettes, by the app setting and by the OS. */
const PALETTE_SELECTORS = [
  ':root',
  "html[data-theme='light']",
  "html[data-contrast='more']",
  "html:not([data-contrast='normal'])",
  "html[data-theme='light'][data-contrast='more']",
  "html[data-theme='light']:not([data-contrast='normal'])",
] as const;

function sectionWithHeading(name: string): HTMLElement {
  const heading = [...designDocument.querySelectorAll('h2')].find(
    (candidate) => candidate.textContent?.trim() === name,
  );
  expect(heading, `missing ${name} section`).toBeTruthy();
  const section = heading?.closest<HTMLElement>('section');
  expect(section, `missing ${name} section wrapper`).toBeTruthy();
  return section!;
}

beforeAll(() => {
  designSource = readFileSync(resolve('public/designsystem/index.html'), 'utf8');
  const parsedDocument = new DOMParser().parseFromString(designSource, 'text/html');
  document.head.innerHTML = parsedDocument.head.innerHTML;
  document.body.innerHTML = parsedDocument.body.innerHTML;
  designDocument = document;
  designStylesheet = readFileSync(resolve('public/editorial-design.css'), 'utf8');
  designTokenStylesheet = readFileSync(resolve('public/designsystem/colors_and_type.css'), 'utf8');
  const style = designDocument.createElement('style');
  style.textContent = designStylesheet;
  designDocument.head.append(style);
});

describe('public design-system page contract', () => {
  it('keeps editorial numbering and retired app concepts out of the page', () => {
    const visibleCopy = designDocument.body.textContent ?? '';
    const components = sectionWithHeading('Components');
    const playlist = components.querySelector('.playlist-comp');

    expect(designDocument.querySelectorAll('.section-head .num')).toHaveLength(0);
    expect(visibleCopy).not.toMatch(/\b(?:HOST|SELF)[\s_-]*CTRL\b/iu);
    expect(playlist?.textContent).not.toMatch(/equalizer/iu);
    expect(
      playlist?.querySelector('.equalizer, .wave, .duration, .right-time, .playlist-duration'),
    ).toBeNull();
  });

  it('joins all four palettes into one continuous system', () => {
    const foundations = sectionWithHeading('Foundations');
    const stack = foundations.querySelector<HTMLElement>('.theme-palette-stack');
    const boards = [...(stack?.children ?? [])];

    expect(stack).toBeTruthy();
    expect(foundations.querySelectorAll('.theme-palette-stack')).toHaveLength(1);
    expect(stack?.getAttribute('role')).toBe('group');
    expect(stack?.getAttribute('aria-label')).toBe('MUSIXQUARE authored color palettes');
    expect(
      boards.map((board) => ({
        palette: (board as HTMLElement).dataset.palette,
        tag: board.tagName,
        title: board.querySelector('.theme-palette-title')?.textContent?.trim(),
        titleLevel: board.querySelector('.theme-palette-title')?.tagName,
      })),
    ).toEqual([
      { palette: 'dark', tag: 'ARTICLE', title: 'Dark', titleLevel: 'H3' },
      { palette: 'light', tag: 'ARTICLE', title: 'Light', titleLevel: 'H3' },
      {
        palette: 'contrast-dark',
        tag: 'ARTICLE',
        title: 'High contrast',
        titleLevel: 'H3',
      },
      {
        palette: 'contrast-light',
        tag: 'ARTICLE',
        title: 'High contrast',
        titleLevel: 'H3',
      },
    ]);
    expect(
      foundations.querySelector(
        '.palette-family-stack, .palette-mode-group, .palette-mode-title, .semantic-palette, .semantic-spectrum, .semantic-band, .semantic-fill-block',
      ),
    ).toBeNull();
  });

  it('shows every authored palette as one complete contextual board', () => {
    const expected = {
      dark: [
        '#121212',
        '#1a1a1a',
        '#202020',
        '#404040',
        '#262626',
        '#3b82f6',
        '#eeeeee',
        '#a1a1aa',
        '#71717a',
      ],
      light: [
        '#fafafb',
        '#ffffff',
        '#f0f0f2',
        '#b9b9bb',
        '#e4e6e8',
        '#3b82f6',
        '#303540',
        '#585f66',
        '#868e96',
      ],
      'contrast-dark': [
        '#000000',
        '#0a0a0a',
        '#1f1f1f',
        '#4d4d4d',
        '#262626',
        '#8ab4ff',
        '#ffffff',
        '#f2f2f2',
        '#d0d0d0',
      ],
      'contrast-light': [
        '#f2f2f2',
        '#ffffff',
        '#d4d4d4',
        '#a8a8a8',
        '#d4d6d8',
        '#0047a8',
        '#000000',
        '#111111',
        '#333333',
      ],
    } as const;
    const tokenOrder = [
      '--bg',
      '--surface-1',
      '--surface-2',
      '--surface-3',
      '--divider',
      '--primary',
      '--text-main',
      '--text-sub',
      '--text-muted',
    ] as const;
    const documentOrder = [
      '--bg',
      '--text-main',
      '--text-sub',
      '--text-muted',
      '--primary',
      '--surface-1',
      '--surface-2',
      '--surface-3',
      '--divider',
    ] as const;
    const boards = [...designDocument.querySelectorAll<HTMLElement>('.theme-palette')];

    expect(boards.map((board) => board.dataset.palette)).toEqual(Object.keys(expected));
    for (const board of boards) {
      const palette = board.dataset.palette as keyof typeof expected;
      expect(
        board
          .querySelector('.theme-palette-title')
          ?.parentElement?.classList.contains('palette-context'),
      ).toBe(true);
      expect(board.querySelectorAll('.palette-band')).toHaveLength(5);
      expect(board.querySelectorAll('.palette-text')).toHaveLength(3);
      const values = new Map(
        [...board.querySelectorAll<HTMLElement>('[data-token]')].map((sample) => [
          sample.dataset.token,
          sample.querySelector('code')?.textContent?.trim().toLowerCase(),
        ]),
      );
      expect([...values.keys()]).toEqual(documentOrder);
      expect(tokenOrder.map((token) => values.get(token))).toEqual(expected[palette]);
    }

    const visibleCopy = sectionWithHeading('Foundations').textContent ?? '';
    expect(visibleCopy).not.toMatch(
      /Default theme|Light theme|Increased contrast|Forced colors|CanvasText|Highlight/iu,
    );
    expect(designStylesheet).not.toMatch(
      /\.palette-(?:sample|surface-grid|type-grid)|\.semantic-(?:matrix|set|sample)\b/u,
    );
    expect(designStylesheet).toMatch(
      /\.editorial-designsystem\s+\.page\s*>\s*\.section\s*\{[^}]*max-width:\s*calc\(1240px\s*-\s*var\(--pad-x\)\s*-\s*var\(--pad-x\)\)/iu,
    );
    expect(designStylesheet).not.toMatch(/\.editorial-designsystem\s*\{[^}]*--max-w\s*:/iu);
  });

  it('publishes the production semantic color and control tokens', () => {
    const expectedTokens = {
      '--play-action-surface': 'var(--surface-2)',
      '--primary-filled': '#3b82f6',
      '--success-filled': '#20a45a',
      '--danger-filled': '#ef4444',
      '--warning-filled': '#f59e0b',
      '--warning-foreground': '#f59e0b',
      '--danger-foreground': '#ff3b30',
      '--youtube-filled': '#ff0033',
      '--control-active': 'rgba(var(--primary-rgb), 0.13)',
      '--control-danger': 'rgba(255, 59, 48, 0.09)',
      '--control-danger-hover': 'rgba(255, 59, 48, 0.1569)',
      '--control-danger-pill': 'rgba(255, 59, 48, 0.08)',
      '--control-danger-pill-hover': 'rgba(255, 59, 48, 0.1373)',
      '--control-danger-pill-press': 'var(--control-danger-pill-hover)',
      '--control-danger-dialog': 'rgba(239, 68, 68, 0.1)',
      '--control-danger-dialog-hover': 'rgba(239, 68, 68, 0.1686)',
      '--control-danger-dialog-press': 'var(--control-danger-dialog-hover)',
    } as const;

    const advertisedTokens = [...designDocument.querySelectorAll('.tokens .tok')].map((token) =>
      (token.textContent ?? '').trim(),
    );
    for (const [token, value] of Object.entries(expectedTokens)) {
      expect(customPropertyValue(designTokenStylesheet, token), `${token} public mirror`).toBe(
        value,
      );
    }
    expect(advertisedTokens).toEqual(
      expect.arrayContaining([
        '--play-action-surface',
        '--control-active',
        '--control-danger',
        '--control-danger-hover',
        '--control-danger-pill-*',
        '--control-danger-dialog-*',
        '--danger-foreground',
      ]),
    );
    expect(designSource).not.toContain('The only accent');
  });

  it('publishes the button label tokens and keeps every label sample on them', () => {
    // Owner decision (2026-10-28): the button label roles. Every action
    // button label (CTA) is 15px / 600 / 1.25 with normal letter spacing,
    // choice chips take 14px and section tabs and segments 13px; only the
    // color differs within a role. The weight comes from the five weight
    // role tokens (final policy, 2026-10-28), which the mirror repeats too.
    const labelTokens = {
      '--button-label-size': '15px',
      '--button-label-line-height': '1.25',
      '--button-label-letter-spacing': 'normal',
      '--button-label-chip-size': '14px',
      '--button-label-tab-size': '13px',
      '--font-weight-title': '700',
      '--font-weight-selected': '700',
      '--font-weight-unselected': '500',
      '--font-weight-label': '600',
      '--font-weight-body': '400',
    } as const;
    const appStylesheet = readFileSync(resolve('css/style.css'), 'utf8');
    for (const [token, value] of Object.entries(labelTokens)) {
      expect(customPropertyValue(designTokenStylesheet, token), `${token} public mirror`).toBe(
        value,
      );
      expect(customPropertyValue(appStylesheet, token), `${token} production`).toBe(value);
    }
    const readsLabelTokens = (rules: string): void => {
      expect(rules).toContain('font-size: var(--button-label-size)');
      expect(rules).toContain('font-weight: var(--font-weight-label)');
      expect(rules).toContain('line-height: var(--button-label-line-height)');
      expect(rules).toContain('letter-spacing: var(--button-label-letter-spacing)');
    };
    readsLabelTokens(designTokenStylesheet.match(/\n\.btn-label\s*\{([^}]*)\}/u)?.[1] ?? '');
    readsLabelTokens(designStylesheet.match(/\n\.btn\s*\{([^}]*)\}/u)?.[1] ?? '');
    readsLabelTokens(
      designStylesheet.match(/\n\.dialog-secondary,\s*\.dialog-primary\s*\{([^}]*)\}/u)?.[1] ?? '',
    );

    // The type scale shows the button label at its real size and weight.
    const scale = [...designDocument.querySelectorAll('.spec .tag')].map((tag) => ({
      tag: tag.textContent?.trim(),
      sample: tag.nextElementSibling?.className,
    }));
    expect(scale).toContainEqual({ tag: '15 / 600', sample: 'btn-label' });
    expect(scale.map((row) => row.tag)).not.toContain('14 / 600');

    const advertisedTokens = [...designDocument.querySelectorAll('.tokens .tok')].map((token) =>
      (token.textContent ?? '').trim(),
    );
    expect(advertisedTokens).toEqual(
      expect.arrayContaining([
        '--font-weight-*',
        '--button-label-*',
        '--button-label-chip-size',
        '--button-label-tab-size',
      ]),
    );
  });

  it('names the field steps in the type scale', () => {
    // Owner decision (2026-11-03, the input system): the scale shows the entry
    // step with a field's placeholder, the field label (13 / 600) and the line
    // under a field (12 / 400), each in the app's English copy.
    const scaleTitle = [...sectionWithHeading('Typography').querySelectorAll('.block-title')].find(
      (title) => title.textContent?.trim() === 'Scale',
    );
    const scale = scaleTitle?.nextElementSibling;
    expect(scale?.className).toBe('spec');
    const rows = [...(scale?.querySelectorAll(':scope > .tag') ?? [])].map((tag) => ({
      tag: tag.textContent?.trim(),
      sample: tag.nextElementSibling?.className,
      text: tag.nextElementSibling?.textContent?.trim(),
    }));
    expect(rows).toEqual(
      expect.arrayContaining([
        { tag: '16 / 400', sample: 's16', text: en['account.nickname_placeholder'] },
        { tag: '13 / 600', sample: 's13', text: en['setup.enter_code_connect'] },
        { tag: '12 / 400', sample: 's12', text: en['account.nickname_hint'] },
      ]),
    );
    // The label row sits between the button label and the small rows.
    const order = rows.map((row) => row.tag);
    expect(order.indexOf('13 / 600')).toBe(order.indexOf('15 / 600') + 1);
    expect(order.indexOf('12 / 400')).toBe(order.indexOf('13 / 600') + 1);
    expect(scale?.textContent).not.toContain('Enter a 6-digit room code');
  });

  it('points the app samples and the type helpers at the weight role tokens', () => {
    // Weight roles (owner decision 2026-10-28): the samples of app text read
    // the role tokens like the app rules they mirror, instead of a number.
    const ruleBody = (stylesheet: string, selector: string): string => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
      // A top-level rule's whole selector list, at the start of a line after a
      // rule or a comment.
      const bodies = [
        ...stylesheet.matchAll(new RegExp(`(?:^|[}/]\\n+)${escaped}\\s*\\{([^}]*)\\}`, 'gu')),
      ].map((match) => match[1]!);
      expect(bodies, selector).toHaveLength(1);
      return bodies[0]!;
    };
    const weightOf = (stylesheet: string, selector: string): string[] =>
      [...ruleBody(stylesheet, selector).matchAll(/font-weight:\s*([^;]+);/gu)].map((match) =>
        match[1]!.trim(),
      );
    const role = (name: string): string => `var(--font-weight-${name})`;
    for (const [selector, weight] of [
      ['.app-loading-header-status', role('label')],
      // The toast specimen matches the app toast (owner decision 2026-10-29).
      ['.toast', role('label')],
      ['.playlist-name', role('unselected')],
      ['.playlist-item.active .playlist-name', role('selected')],
      ['.device-row-sample .d-name', role('unselected')],
      ['.device-row-sample.is-current-member :is(.d-order, .d-name)', role('selected')],
      ['.range-specimen-title,\n.range-slider-header', role('label')],
      ['.range-slider-header strong', role('title')],
      ['.spec .s20', role('title')],
      ['.app-bottom-nav .tab', role('unselected')],
    ] as const) {
      expect(weightOf(designStylesheet, selector), selector).toEqual([weight]);
    }
    // The logo is a mask with no text, so the rule it shares with the
    // loading status sets no weight or tracking.
    const shared = ruleBody(
      designStylesheet,
      '.app-loading-header-logo,\n.app-loading-header-status',
    );
    expect(shared).not.toMatch(/font-weight|letter-spacing/u);

    expect(weightOf(designTokenStylesheet, '.btn-label')).toEqual([role('label')]);
    // The role tokens replace the old weight scale aliases.
    expect(designTokenStylesheet).not.toMatch(/--fw-/u);
  });

  it('shows the current playlist leading state, source icons, disclosure, and check circles', () => {
    const playlist = sectionWithHeading('Components').querySelector<HTMLElement>('.pl');
    expect(playlist).toBeTruthy();

    const entries = [...(playlist?.querySelectorAll<HTMLElement>('.playlist-entry-sample') ?? [])];
    const items = [...(playlist?.querySelectorAll<HTMLElement>('.playlist-item') ?? [])];
    const current = items.find((item) =>
      item.matches('.active, .is-current, [aria-current="true"]'),
    );
    const currentLeading = current?.querySelector<HTMLElement>('.playlist-leading');
    const sourcePaths = items.map((item) =>
      normalizedPath(item.querySelector('.playlist-source path')?.getAttribute('d') ?? null),
    );
    const checkPaths = items.map((item) =>
      normalizedPath(
        item.querySelector('.playlist-select .playlist-select-mark')?.getAttribute('d') ?? null,
      ),
    );
    const trackTitles = items.map((item) =>
      item.querySelector('.playlist-name')?.textContent?.trim(),
    );
    const expandButtons = [
      ...(playlist?.querySelectorAll<HTMLButtonElement>('.expand-toggle') ?? []),
    ];
    const thirdItem = items[2];
    const thirdEntry = entries[2];
    const thirdSource = thirdItem?.querySelector<SVGElement>('.playlist-source.youtube-playlist');
    const thirdExpand = thirdItem?.querySelector<HTMLButtonElement>('.expand-toggle');
    const thirdCheck = thirdItem?.querySelector<HTMLButtonElement>('.playlist-select');
    const subTracks = [...(thirdEntry?.querySelectorAll<HTMLElement>('.sub-track-item') ?? [])];

    expect(entries).toHaveLength(3);
    expect(items).toHaveLength(3);
    expect(playlist?.querySelector('.dur, .duration, .playlist-duration')).toBeNull();
    expect(playlist?.textContent).not.toMatch(/\b\d+:\d{2}\b/u);
    // The playing row keeps its number; the play icon takes the source icon's place.
    expect(currentLeading?.textContent?.trim()).toBe('2');
    expect(currentLeading?.querySelector('svg')).toBeNull();
    expect(current?.querySelector('.playlist-source.playing')?.getAttribute('aria-label')).toBe(
      'Playing',
    );
    expect(sourcePaths).toEqual([FILE_PATH, PLAY_PATH, YOUTUBE_PLAYLIST_PATH].map(normalizedPath));
    expect(trackTitles).toEqual([
      'Goldberg Aria.wav',
      'Cello Suite No. 1 Prelude',
      'Well-Tempered Clavier Book I',
    ]);
    expect(thirdSource?.getAttribute('viewBox')).toBe('3 4 16 16');
    expect(expandButtons).toHaveLength(1);
    expect(items.slice(0, 2).every((item) => item.querySelector('.expand-toggle') === null)).toBe(
      true,
    );
    expect(thirdExpand?.type).toBe('button');
    expect(thirdExpand?.dataset.action).toBe('expand');
    expect(thirdExpand?.dataset.queueItemId).toBe('design-playlist-3');
    // Named by what it opens, so repeated rows never share one name.
    expect(thirdExpand?.getAttribute('aria-label')).toBe('Tracks in Well-Tempered Clavier Book I');
    expect(thirdExpand?.getAttribute('aria-expanded')).toBe('true');
    expect(thirdExpand?.classList.contains('active')).toBe(true);
    expect(thirdExpand?.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(thirdExpand?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(normalizedPath(thirdExpand?.querySelector('path')?.getAttribute('d') ?? null)).toBe(
      normalizedPath(EXPAND_PATH),
    );
    expect(thirdExpand?.nextElementSibling).toBe(thirdCheck);
    expect(checkPaths).toEqual(items.map(() => normalizedPath(CHECK_PATH)));
    expect(
      items.every(
        (item) =>
          item.lastElementChild?.classList.contains('playlist-select') &&
          normalizedPath(
            item.lastElementChild.querySelector('path.playlist-select-minus')?.getAttribute('d') ??
              null,
          ) === normalizedPath(MINUS_PATH),
      ),
    ).toBe(true);
    // Rows 1 and 2 are selected and join into one block; row 3 is not.
    expect(entries.map((entry) => entry.classList.contains('is-removal-selected'))).toEqual([
      true,
      true,
      false,
    ]);
    expect(
      items.map((item) => item.querySelector('.playlist-select')?.getAttribute('aria-pressed')),
    ).toEqual(['true', 'true', 'false']);
    expect(subTracks).toHaveLength(4);
    expect(subTracks.map((track) => track.dataset.subIndex)).toEqual(['0', '1', '2', '3']);
    expect(
      subTracks.map((track) => track.querySelector('.sub-idx-number')?.textContent?.trim()),
    ).toEqual(['1', '2', '3', '4']);
    expect(subTracks.map((track) => track.querySelector('.sub-name')?.textContent?.trim())).toEqual(
      [
        'Prelude No. 1 in C Major',
        'Fugue No. 1 in C Major',
        'Prelude No. 2 in C Minor',
        'Fugue No. 2 in C Minor',
      ],
    );
    for (const retiredTitle of [
      'Coastal Drift',
      'Midnight Protocol',
      'Late Night Drive',
      'Neon Expressway',
      'Tokyo After Rain',
      '2AM Convenience Store',
      'Last Train Home',
    ]) {
      expect(designSource).not.toContain(retiredTitle);
    }
    expect(
      subTracks.every(
        (track) =>
          track.getAttribute('role') === 'button' && track.getAttribute('tabindex') === '0',
      ),
    ).toBe(true);
  });

  it('uses the five current compact-navigation labels and exact production icons', () => {
    const nav = designDocument.querySelector<HTMLElement>('.app-bottom-nav');
    const tabs = [...(nav?.querySelectorAll<HTMLElement>('.tab') ?? [])];

    expect(nav).toBeTruthy();
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      'Home',
      'Playlist',
      'Connect',
      'Settings',
      'Help',
    ]);
    expect(
      tabs.map((tab) => normalizedPath(tab.querySelector('path')?.getAttribute('d') ?? null)),
    ).toEqual(NAV_PATHS.map(normalizedPath));
    expect(tabs[3]?.querySelector('svg')?.getAttribute('viewBox')).toBe('0 -960 960 960');
    expect(tabs.every((tab) => tab instanceof HTMLButtonElement)).toBe(true);
    expect(nav?.getAttribute('role')).toBe('tablist');
    expect(tabs.every((tab) => tab.getAttribute('role') === 'tab')).toBe(true);
    expect(designDocument.querySelector('.glass-nav')).toBeNull();
  });

  it('keeps component examples canonical and free of decorative wrapper cards', () => {
    const components = sectionWithHeading('Components');
    const playback = components.querySelector<HTMLElement>('.playback-comp');
    const playlist = components.querySelector<HTMLElement>('.playlist-comp');
    const mediaIcon = playback?.querySelector('.btn.primary svg');
    const choices = [...components.querySelectorAll<HTMLButtonElement>('.choice-card')];
    const dialogActions = [
      ...components.querySelectorAll<HTMLButtonElement>('.dialog-actions > button'),
    ];
    const playlistActions = [
      ...components.querySelectorAll<HTMLButtonElement>('.tab-action-btn-sample'),
    ];
    const selectionPanel = components.querySelector<HTMLElement>('.playlist-selection-bar');
    const rowDividers = [...components.querySelectorAll<HTMLElement>('.component-row-divider')];
    const controlLayout = components.querySelector<HTMLElement>('.component-control-layout');
    const controlStack = controlLayout?.querySelector<HTMLElement>('.component-control-stack');
    const listLayout = components.querySelector<HTMLElement>('.component-list-layout');

    expect(mediaIcon?.getAttribute('viewBox')).toBe('0 -960 960 960');
    expect(normalizedPath(mediaIcon?.querySelector('path')?.getAttribute('d') ?? null)).toBe(
      normalizedPath(PLAY_MEDIA_PATH),
    );
    // Like the app: repeat is named by its current mode and has no pressed
    // state; shuffle keeps one name with a pressed state.
    expect(playlistActions.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Repeat current track',
      'Shuffle',
      'Add media',
    ]);
    expect(
      playlistActions.map((button) =>
        normalizedPath(button.querySelector('path')?.getAttribute('d') ?? null),
      ),
    ).toEqual([REPEAT_PATH, SHUFFLE_PATH, ADD_PATH].map(normalizedPath));
    expect(playlistActions.map((button) => button.getAttribute('aria-pressed'))).toEqual([
      null,
      'false',
      null,
    ]);
    expect(playlist?.querySelector('.lbl')?.textContent?.trim()).toBe('Playlist area');
    expect(playback?.querySelector('.tab-action-btn-sample')).toBeNull();
    expect(playlist?.querySelectorAll('.tab-action-btn-sample')).toHaveLength(3);
    expect(components.querySelector('.playlist-select[aria-pressed="true"]')).toBeTruthy();
    // Like the app (playlist.select_track), each minus keeps one neutral name
    // in both states; the minus also picks tracks to move or copy.
    expect(
      [...components.querySelectorAll<HTMLButtonElement>('.playlist-select')].map((button) =>
        button.getAttribute('aria-label'),
      ),
    ).toEqual([
      'Select Goldberg Aria.wav',
      'Select Cello Suite No. 1 Prelude',
      'Select Well-Tempered Clavier Book I',
    ]);
    expect(selectionPanel?.getAttribute('role')).toBe('group');
    // The app names the bar by its visible count title, never "Remove from playlist".
    expect(selectionPanel?.getAttribute('aria-label')).toBe('2 selected');
    const selectionActions = [
      ...(selectionPanel?.querySelectorAll<HTMLButtonElement>('button') ?? []),
    ];
    expect(selectionActions.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Delete',
      'Cancel',
    ]);
    expect(selectionActions.map((button) => button.textContent?.trim())).toEqual(['', '']);
    // The app names these actions without repeating the name as a tooltip.
    expect(selectionActions.filter((button) => button.hasAttribute('title'))).toEqual([]);
    // The device row kick icons turn the destructive label red on hover and,
    // like the app, for keyboard focus, which keeps its ring.
    expect(designStylesheet).toMatch(
      /:where\(html\[data-hover-pointer\]\) \.btn-kick-device:hover,\s*:where\(html\[data-hover-pointer\]\) \.btn-kick-physical-device:hover\s*\{\s*color:\s*var\(--danger-foreground\);/u,
    );
    expect(designStylesheet).toMatch(
      /\.btn-kick-device:focus-visible,\s*\.btn-kick-physical-device:focus-visible\s*\{\s*color:\s*var\(--danger-foreground\);/u,
    );
    expect(designStylesheet).toMatch(
      /\.btn-kick-device:focus-visible,\s*\.btn-kick-physical-device:focus-visible\s*\{\s*outline:\s*2px solid var\(--primary\);/u,
    );
    expect(
      selectionActions.map((button) =>
        normalizedPath(button.querySelector('path')?.getAttribute('d') ?? null),
      ),
    ).toEqual([DELETE_PATH, CLOSE_PATH].map(normalizedPath));
    expect(selectionPanel?.querySelector('.playlist-selection-count')).toBeNull();
    expect(
      [...(controlLayout?.children ?? [])].map((child) => (child as HTMLElement).className),
    ).toEqual(['component-control-stack', 'comp ranges-comp']);
    expect(
      [...(controlStack?.children ?? [])].map((child) => (child as HTMLElement).className),
    ).toEqual(['comp playback-comp', 'comp selection-comp']);
    expect(
      [...((listLayout?.children ?? []) as HTMLCollectionOf<HTMLElement>)].map(
        (child) => child.className,
      ),
    ).toEqual(['comp playlist-comp', 'comp device-comp']);
    // Four dividers since the Input fields card (owner decision 2026-11-03)
    // took its own full-width row after the chat surfaces, and the loading
    // states joined the settings tabs in the column beside them.
    expect(rowDividers).toHaveLength(4);
    expect(rowDividers.every((divider) => divider.getAttribute('aria-hidden') === 'true')).toBe(
      true,
    );
    expect(designStylesheet).toMatch(
      /\.component-row-divider\s*\{[^}]*height:\s*1px;[^}]*grid-column:\s*1\s*\/\s*-1;[^}]*background:\s*var\(--divider\);/su,
    );
    expect(designStylesheet).toMatch(
      /\.editorial-designsystem \.component-control-stack \.selection-comp\s*\{[^}]*padding-top:\s*32px;[^}]*border-top:\s*1px solid var\(--divider\);/su,
    );
    expect(designStylesheet).toMatch(
      /@media\s*\(max-width:\s*899px\)\s*\{[\s\S]*?\.editorial-designsystem \.component-grid \.ranges-comp,[\s\S]*?\.editorial-designsystem \.component-grid \.nav-comp\s*\{[^}]*padding-top:\s*32px;[^}]*border-top:\s*1px solid var\(--divider\);/u,
    );
    expect(choices.map((choice) => choice.textContent?.trim())).toEqual(['On', 'Off']);
    expect(choices.filter((choice) => choice.getAttribute('aria-pressed') === 'true')).toHaveLength(
      1,
    );
    expect(choices[0]?.parentElement?.getAttribute('role')).toBe('group');
    expect(components.querySelector('.invite, .copy-button')).toBeNull();
    expect(components.textContent).not.toMatch(/Invite cluster/iu);
    expect(getComputedStyle(components.querySelector('.comp')!).backgroundColor).toBe(
      'rgba(0, 0, 0, 0)',
    );
    expect(dialogActions.map((button) => button.textContent?.trim())).toEqual(['Stay', 'Leave']);
    expect(dialogActions.map((button) => getComputedStyle(button).borderRadius)).toEqual([
      '999px',
      '999px',
    ]);
  });

  it('draws the toast, the leave dialog and the loading status as the app draws them', () => {
    const appStylesheet = parseCss(readFileSync(resolve('css/style.css'), 'utf8'));
    const pageStylesheet = parseCss(designStylesheet);
    const lengths = windowLengths(appStylesheet);
    // The base value: a rule outside every @media, in a cascade layer or not.
    const value = (sheet: typeof pageStylesheet, selector: string, property: string) => {
      let found: string | undefined;
      sheet.walkRules((rule) => {
        if (!rule.selectors.includes(selector)) return;
        const parent = rule.parent;
        if (parent?.type === 'atrule' && (parent as AtRule).name !== 'layer') return;
        rule.walkDecls(property, (declaration) => {
          found = declaration.value.replace(/\s+/gu, ' ');
        });
      });
      return found;
    };
    for (const [appSelector, pageSelector, properties] of [
      ['.toast > span', '.toast', ['padding', 'font-size', 'line-height', 'text-align']],
      ['.header-loading-text', '.app-loading-header-status', ['font-size', 'line-height']],
      ['.dialog-title', '.dialog-title', ['font-size', 'font-weight']],
      ['.dialog-message', '.dialog-message', ['font-size', 'line-height']],
      ['.dialog-secondary', '.dialog-secondary', ['padding', 'min-width', 'min-height']],
      ['.dialog-primary', '.dialog-primary', ['padding', 'min-width', 'min-height']],
      ['.dialog-primary.dialog-danger', '.dialog-primary.dialog-danger', ['background', 'color']],
    ] as const) {
      for (const property of properties) {
        const declared = value(appStylesheet, appSelector, property);
        expect(declared, `${appSelector} ${property}`).toBeTruthy();
        // The page shows a window as a card, at its full size.
        const expected = lengths.at(declared!, CARD);
        expect(value(pageStylesheet, pageSelector, property), `${pageSelector} ${property}`).toBe(
          expected,
        );
      }
    }

    // The app asks this with src/ui/leave-session-confirmation.ts: the title
    // and message of the logo's dialog, Leave in the danger tone.
    const dialog = sectionWithHeading('Components').querySelector('.feedback-comp .dialog')!;
    expect(dialog.querySelector('.dialog-title')?.textContent).toBe(en['dialog.return_home_title']);
    expect(dialog.querySelector('.dialog-message')?.textContent?.replace(/\s+/gu, ' ').trim()).toBe(
      `${en['dialog.return_home_msg']} ${en['dialog.return_home_next']}`,
    );
    expect(
      [...dialog.querySelectorAll('.dialog-danger')].map((button) => button.textContent),
    ).toEqual([en['common.leave']]);
  });

  it('keeps every sample that moves on its own in a group that can rest off screen', () => {
    // editorial-pages.ts marks the groups; one group pauses as a whole, so the
    // parts of a loading sample stay in step.
    const loose = new Set<string>();
    let moving = 0;
    parseCss(designStylesheet).walkDecls('animation', (declaration) => {
      if (!/\binfinite\b/u.test(declaration.value)) return;
      for (const selector of (declaration.parent as Rule).selectors) {
        for (const element of designDocument.querySelectorAll(selector)) {
          moving++;
          if (!element.closest('[data-motion-samples]')) loose.add(selector);
        }
      }
    });
    expect(moving).toBeGreaterThan(0);
    expect([...loose]).toEqual([]);
    expect(designStylesheet).toMatch(
      /\[data-motion-samples\]\.is-offscreen \*\s*\{\s*animation-play-state:\s*paused !important;/u,
    );
  });

  it('covers current range, messaging, input, loading, and device patterns', () => {
    const components = sectionWithHeading('Components');
    const ranges = [...components.querySelectorAll<HTMLInputElement>('.design-range')];
    const eqRanges = ranges.filter((range) => range.classList.contains('design-range-eq'));
    const bubbles = [...components.querySelectorAll<HTMLElement>('.chat-demo-stage .chat-bubble')];
    const tabs = [
      ...components.querySelectorAll<HTMLButtonElement>('.settings-subtab-sample button'),
    ];
    // The message composer, not the manual sync value that shares .chat-input.
    const composer = components.querySelector<HTMLElement>('.chat-input:not(.sync-manual-input)');
    const search = components.querySelector<HTMLElement>('.yt-intro-text');
    const devices = [...components.querySelectorAll<HTMLElement>('.device-row-sample')];
    const administratorGrants = [
      ...components.querySelectorAll<HTMLButtonElement>(
        '.device-row-sample .d-op-btn.administrator-state-button.grant',
      ),
    ];

    expect(ranges).toHaveLength(8);
    expect(ranges.map((range) => range.style.getPropertyValue('--range-progress'))).toEqual([
      '38%',
      '72%',
      '42%',
      '58%',
      '44%',
      '50%',
      '36%',
      '54%',
    ]);
    expect(eqRanges).toHaveLength(5);
    expect(
      [...components.querySelectorAll('.range-eq-label')].map((label) => label.textContent?.trim()),
    ).toEqual(['60', '230', '910', '3.6k', '14k']);
    expect(components.querySelector('.design-range-volume')?.getAttribute('aria-label')).toBe(
      'Volume',
    );
    expect(components.querySelector('.volume-cycle-demo')?.getAttribute('aria-label')).toBe(
      'Volume cycles between audible and muted',
    );
    expect(components.querySelectorAll('.volume-cycle-demo .volume-wave')).toHaveLength(2);
    expect(components.querySelectorAll('.volume-cycle-demo .volume-muted-mark')).toHaveLength(1);
    expect(designStylesheet).toContain('@keyframes design-volume-wave-cycle');
    expect(designStylesheet).toContain('@keyframes design-volume-muted-cycle');
    expect(designStylesheet).toContain('@keyframes design-volume-level-cycle');
    expect(designStylesheet).toMatch(
      /@property\s+--range-progress\s*\{[^}]*syntax:\s*'<percentage>';[^}]*inherits:\s*true;[^}]*initial-value:\s*0%;[^}]*\}/su,
    );
    expect(designStylesheet).toMatch(
      /\.range-volume-demo\s*\{[^}]*max-width:\s*140px;[^}]*grid-column:\s*span 3;/su,
    );
    expect(designStylesheet).toMatch(/\.range-effect-demo\s*\{[^}]*grid-column:\s*span 9;/su);

    expect(components.querySelector('.chat-pinned-notice-text')?.textContent?.trim()).toBe(
      'Drop your playlist recs',
    );
    expect(bubbles).toHaveLength(4);
    expect(bubbles.some((bubble) => bubble.matches('.others:not(.whisper)'))).toBe(true);
    expect(bubbles.some((bubble) => bubble.matches('.mine:not(.whisper)'))).toBe(true);
    expect(bubbles.some((bubble) => bubble.matches('.mine.whisper'))).toBe(true);
    expect(components.querySelector('.chat-youtube-btn .chat-yt-title')?.textContent?.trim()).toBe(
      'Well-Tempered Clavier Book I',
    );
    expect(
      components.querySelector('.chat-group.mine:not(.whisper)')?.querySelectorAll('.chat-row'),
    ).toHaveLength(2);
    expect(designStylesheet).toMatch(
      /\.chat-group \.chat-row \+ \.chat-row:last-child \.chat-bubble\.mine\s*\{[^}]*border-top-right-radius:\s*4px;[^}]*border-bottom-right-radius:\s*var\(--radius-m\);/su,
    );

    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      'General',
      'Audio',
      'Connect',
      'Help',
    ]);
    expect(tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true')).toHaveLength(1);
    expect(composer?.getAttribute('contenteditable')).toBe('true');
    // The app's own placeholder (chat.placeholder), as the Input fields card
    // shows it (owner decision 2026-11-03).
    expect(composer?.getAttribute('data-placeholder')).toBe("Message or '/' for commands...");
    expect(search?.getAttribute('contenteditable')).toBe('true');
    expect(search?.textContent?.trim()).toBe('bach cello suite');
    expect(
      components.querySelector(
        '.material-elastic-spinner--large .material-elastic-turn .material-elastic-arc .material-elastic-head > .material-elastic-ring > svg',
      ),
    ).toBeTruthy();
    expect(components.querySelector('.large-spinner-stage')?.textContent?.trim()).toBe('');
    expect(components.querySelector('.app-loading-header-progress')).toBeTruthy();
    expect(components.querySelector('.app-loading-header-status')?.textContent?.trim()).toBe(
      'Loading...',
    );
    expect(components.querySelector('.app-loading-header-badge i')).toBeNull();
    expect(
      [...components.querySelectorAll('.role-sample')].every(
        (sample) => !sample.querySelector('i'),
      ),
    ).toBe(true);
    expect(designStylesheet).toContain('@keyframes app-header-default-rail-cycle');
    expect(designStylesheet).toContain('@keyframes app-header-default-opacity-cycle');
    expect(designStylesheet).toContain('@keyframes app-header-loading-rail-cycle');
    expect(designStylesheet).toContain('@keyframes app-header-loading-opacity-cycle');
    expect(designStylesheet).toContain(
      'animation: app-header-loading-progress 6s cubic-bezier(0.4, 0, 0.6, 1) infinite;',
    );
    expect(
      designStylesheet.match(
        /app-header-(?:default|loading)-rail-cycle 6s cubic-bezier\(0\.08, 0\.82, 0\.17, 1\) infinite,/gu,
      ),
    ).toHaveLength(2);
    expect(
      designStylesheet.match(/app-header-(?:default|loading)-opacity-cycle 6s ease infinite;/gu),
    ).toHaveLength(2);
    // The account pill stays in place while the logo and status trade places.
    expect(designStylesheet).not.toMatch(/\.app-loading-header-badge\s*\{[^}]*animation/su);
    expect(designStylesheet).toMatch(
      /66\.6667%\s*\{[^}]*transform:\s*scaleX\(1\);[^}]*opacity:\s*0;/su,
    );
    expect(designStylesheet).toMatch(
      /66\.68%,\s*100%\s*\{[^}]*transform:\s*scaleX\(0\);[^}]*opacity:\s*0\.15;/su,
    );
    expect(designStylesheet).toMatch(
      /26\.6667%,\s*58%\s*\{[^}]*transform:\s*translateY\(-150%\);/su,
    );
    expect(designStylesheet).toMatch(
      /74\.6667%,\s*100%\s*\{[^}]*transform:\s*translateY\(100%\);/su,
    );
    expect(designStylesheet).toMatch(/18\.3333%,\s*58%\s*\{[^}]*opacity:\s*0;/su);
    expect(designStylesheet).toMatch(/66\.3333%,\s*100%\s*\{[^}]*opacity:\s*0;/su);
    expect(designStylesheet).toMatch(
      /\.large-spinner-stage\s*\{[^}]*height:\s*60px;[^}]*background:\s*var\(--surface-2\);/su,
    );
    expect(designStylesheet).toMatch(/\.app-loading-header-demo\s*\{[^}]*height:\s*60px;/su);
    // The header logo shows the Q's tail: a mask cannot draw outside its box, so
    // the box holds the editorial mask's whole 214:26 canvas (16px x 26 / 24) and
    // a negative bottom margin keeps the letter body where the app centres it.
    expect(designStylesheet).toMatch(
      /\.app-loading-header-logo\s*\{[^}]*width:\s*142\.667px;[^}]*height:\s*17\.333px;[^}]*margin-bottom:\s*-1\.333px;[^}]*mask-position:\s*left top;[^}]*mask-size:\s*100% 100%;/su,
    );
    expect(designStylesheet).toMatch(
      /\.app-loading-header-badge\s*\{[^}]*padding:\s*6px 14px;[^}]*font-size:\s*11px;[^}]*font-weight:\s*var\(--font-weight-label\);[^}]*line-height:\s*normal;/su,
    );
    expect(designStylesheet).not.toContain('.app-loading-header-badge i');
    expect(designStylesheet).not.toContain('.role-sample i');
    // The page's copy of the app loader turns its parts only; the arc's
    // keyframes are pinned to the app's in material-elastic-spinner.test.ts.
    expect(designStylesheet).toMatch(
      /@keyframes material-elastic-arc\s*\{\s*0%\s*\{\s*transform:\s*rotate\(0deg\);\s*\}\s*12\.5%\s*\{\s*transform:\s*rotate\(135deg\);/su,
    );
    expect(designStylesheet).not.toMatch(/stroke-dasharray:\s*74 26/u);

    const deviceEntries = [...components.querySelectorAll<HTMLElement>('.device-entry-sample')];
    const deviceNames = devices.map((row) =>
      row.querySelector('.d-name-label')?.textContent?.trim(),
    );
    const expandedAccount = deviceEntries[2];
    const deviceExpand = expandedAccount?.querySelector<HTMLButtonElement>('.device-expand-toggle');
    const deviceSubrows = [
      ...(expandedAccount?.querySelectorAll<HTMLElement>('.device-subrow-sample') ?? []),
    ];

    expect(deviceEntries).toHaveLength(3);
    expect(devices).toHaveLength(3);
    expect(deviceNames).toEqual(['minari', 'julesk', 'noa_home']);
    expect(
      administratorGrants.map((button) => ({
        label: button.getAttribute('aria-label'),
        member: button
          .closest('.device-row-sample')
          ?.querySelector('.d-order')
          ?.textContent?.trim(),
        path: normalizedPath(button.querySelector('path')?.getAttribute('d') ?? null),
        state: button.dataset.administratorState,
        title: button.title,
      })),
    ).toEqual(
      [
        ['#2', 'julesk'],
        ['#3', 'noa_home'],
      ].map(([member, name]) => ({
        label: `Grant administrator permissions to ${name}`,
        member,
        path: normalizedPath(CROWN_PATH),
        state: 'inactive',
        // Names are never repeated as tooltips (hover hint policy).
        title: '',
      })),
    );
    // The app and this page share the 56px selection action.
    for (const stylesheet of [readFileSync(resolve('css/style.css'), 'utf8'), designStylesheet]) {
      expect(stylesheet).toMatch(
        /\.playlist-selection-action\s*\{[^}]*width:\s*56px;[^}]*height:\s*56px;[^}]*flex:\s*0 0 56px;/su,
      );
    }
    // As in the app, both playlist row icons turn blue for keyboard focus.
    expect(designStylesheet).toMatch(
      /:where\(html\[data-hover-pointer\]\) \.expand-toggle:hover\s*\{\s*color:\s*var\(--primary\);\s*\}\s*\.expand-toggle:focus-visible\s*\{\s*color:\s*var\(--primary\);/u,
    );
    expect(designStylesheet).toMatch(
      /:where\(html\[data-hover-pointer\]\) \.playlist-select:hover\s*\{\s*color:\s*var\(--primary\);\s*\}\s*\.playlist-select:focus-visible\s*\{\s*color:\s*var\(--primary\);/u,
    );
    expect(designStylesheet).toMatch(
      /:where\(html\[data-hover-pointer\]\) \.device-expand-toggle:hover\s*\{\s*background:\s*transparent;\s*color:\s*var\(--primary\);\s*\}\s*\.device-expand-toggle:focus-visible\s*\{\s*background:\s*transparent;\s*color:\s*var\(--primary\);/u,
    );
    expect(designStylesheet).toMatch(
      /:where\(html\[data-hover-pointer\]\) \.d-op-btn\.administrator-state-button:hover\s*\{\s*background:\s*transparent;\s*color:\s*var\(--primary\);\s*\}\s*\.d-op-btn\.administrator-state-button:focus-visible\s*\{\s*background:\s*transparent;\s*color:\s*var\(--primary\);/u,
    );
    expect(designStylesheet).toMatch(
      /\.d-op-btn\.administrator-state-button\s*\{[^}]*width:\s*32px;[^}]*height:\s*32px;[^}]*background:\s*transparent;[^}]*color:\s*var\(--text-muted\);/su,
    );
    expect(devices[0]?.getAttribute('aria-current')).toBe('true');
    expect(devices[1]?.querySelector('.btn-kick-device')).toBeTruthy();
    expect(deviceExpand?.getAttribute('aria-expanded')).toBe('true');
    expect(deviceExpand?.getAttribute('aria-controls')).toBe('design-device-sublist-3');
    expect(deviceExpand?.classList.contains('active')).toBe(true);
    expect(devices[2]?.querySelector('.btn-kick-device')).toBeTruthy();
    expect(deviceSubrows).toHaveLength(4);
    expect(
      deviceSubrows.map((row) => row.querySelector('.device-sub-index')?.textContent?.trim()),
    ).toEqual(['1', '2', '3', '4']);
    expect(
      deviceSubrows.map((row) => row.querySelector('.device-sub-name')?.textContent?.trim()),
    ).toEqual([
      'macOS device (A1B2)',
      'Windows device (C3D4)',
      'iOS device (E5F6)',
      'Android device (G7H8)',
    ]);
    const physicalKickButtons = deviceSubrows.map((row) =>
      row.querySelector<HTMLButtonElement>('.btn-kick-physical-device'),
    );
    expect(physicalKickButtons.map((button) => button?.getAttribute('aria-label'))).toEqual([
      'Kick macOS device (A1B2)',
      'Kick Windows device (C3D4)',
      'Kick iOS device (E5F6)',
      'Kick Android device (G7H8)',
    ]);
    expect(
      physicalKickButtons.every(
        (button, index) =>
          button === deviceSubrows[index]?.lastElementChild &&
          normalizedPath(button?.querySelector('path')?.getAttribute('d') ?? null) ===
            normalizedPath(CLOSE_PATH),
      ),
    ).toBe(true);
  });

  it('shows the one field family in an Input fields card after the settings tabs', () => {
    // Owner decision (2026-11-03, the input system): every text field in the
    // app is one quiet underline field in three size steps with one line under
    // it. The old "Text input & settings tabs" card splits: the settings tabs
    // and the loading states share the column beside the chat surfaces, so
    // neither column sits mostly empty, and a full-width Input fields card
    // follows a row divider. Its specimens use the app's class names and
    // English copy; field-family-contract.test.ts pins the mirrored values.
    const components = sectionWithHeading('Components');
    const text = (element: Element | null | undefined): string =>
      (element?.textContent ?? '').replace(/\s+/gu, ' ').trim();
    const tabsCard = components.querySelector<HTMLElement>('.interface-comp');
    const card = components.querySelector<HTMLElement>('.input-comp')!;
    expect(text(tabsCard?.querySelector(':scope > .lbl'))).toBe('Settings tabs');
    expect(tabsCard?.querySelectorAll('.settings-subtab-sample .subtab-pill')).toHaveLength(4);
    expect(
      tabsCard?.querySelector(
        '.component-subsection, .chat-input-wrapper, .yt-search-input-wrapper',
      ),
    ).toBeNull();
    expect(designSource).not.toContain('Text input &amp; settings tabs');
    const sideStack = tabsCard?.parentElement;
    expect(sideStack?.className).toBe('component-side-stack');
    expect(sideStack?.previousElementSibling?.className).toBe('comp messaging-comp');
    expect([...(sideStack?.children ?? [])].map((child) => child.className)).toEqual([
      'comp interface-comp',
      'comp loading-comp',
    ]);
    expect(text(tabsCard?.nextElementSibling?.querySelector(':scope > .lbl'))).toBe(
      'Loading states',
    );
    expect(components.querySelectorAll('.loading-comp')).toHaveLength(1);
    expect(sideStack?.nextElementSibling?.className).toBe('component-row-divider');
    expect(sideStack?.nextElementSibling?.nextElementSibling).toBe(card);
    expect(card.className).toBe('comp input-comp');
    expect(card.nextElementSibling?.className).toBe('component-row-divider');
    expect(card.nextElementSibling?.nextElementSibling?.className).toBe('comp feedback-comp');
    expect(designStylesheet).toMatch(
      /\.component-list-layout,\s*\.input-comp\s*\{\s*grid-column:\s*1 \/ -1;/u,
    );
    expect(designStylesheet).toMatch(
      /\.component-side-stack\s*\{[^}]*grid-column:\s*span 5;[^}]*\}/u,
    );
    expect(designStylesheet).toMatch(
      /\.editorial-designsystem \.component-side-stack \.loading-comp\s*\{\s*padding-top:\s*32px;\s*border-top:\s*1px solid var\(--divider\);/u,
    );
    // The card shows the rule that no word sits alone on a line, so its own
    // prose and spec cells wrap without leaving one.
    expect(designStylesheet).toMatch(
      /\.input-comp > \.section-intro,\s*\.input-comp \.token-row > span,\s*\.input-note,\s*\.input-rules li\s*\{\s*text-wrap:\s*pretty;\s*\}/u,
    );
    expect(text(card.querySelector(':scope > .lbl'))).toBe('Input fields');
    expect(text(card.querySelector(':scope > .section-intro'))).toBe(
      'One field family. A 2px underline under the value, an optional label above and one line below. Fields differ only by size step.',
    );
    const subsections = [...card.querySelectorAll<HTMLElement>(':scope > .component-subsection')];
    expect(
      subsections.map((part) => text(part.querySelector(':scope > .component-subtitle'))),
    ).toEqual(['Anatomy', 'Size steps', 'States', 'Fields with buttons', 'Spec', 'Rules']);
    const [anatomy, steps, states, buttons, spec, rules] = subsections;
    for (const appClass of [
      '.setup-join-input',
      '.dialog-input',
      '.dialog-input-split',
      '.dialog-input-segment',
      '.yt-search-input-wrapper',
      '.chat-input-wrapper',
      '.setup-inline-error',
      '.dialog-hint',
      '.yt-preview-meta',
      '.setup-code-label',
      '.sync-manual-input-wrapper',
    ]) {
      expect(card.querySelector(appClass), appClass).toBeTruthy();
    }
    const frames = (part: HTMLElement | undefined, scope = ''): HTMLElement[] => [
      ...(part?.querySelectorAll<HTMLElement>(`${scope} .input-specimen`.trim()) ?? []),
    ];
    const titles = (list: HTMLElement[]): string[] =>
      list.map((frame) => text(frame.querySelector(':scope > .block-title')));
    const tags = (frame: HTMLElement): string[] =>
      [...frame.querySelectorAll(':scope > .spec > .tag')].map((tag) => text(tag));

    // Anatomy: a code entry (label, display L box, centred line) and a text
    // entry (the dialog sentence, the entry box, the hint), with the spacing.
    const anatomyFrames = frames(anatomy);
    expect(titles(anatomyFrames)).toEqual(['Code entry', 'Text entry']);
    const [codeEntry, textEntry] = anatomyFrames as [HTMLElement, HTMLElement];
    const anatomyCode = codeEntry.querySelector<HTMLInputElement>('input.setup-join-input');
    expect(text(codeEntry.querySelector('.setup-code-label'))).toBe(en['setup.enter_code_connect']);
    expect(anatomyCode?.placeholder).toBe('000000');
    expect(anatomyCode?.hasAttribute('aria-invalid')).toBe(false);
    expect(text(codeEntry.querySelector('.setup-inline-error.is-hint'))).toBe(
      en['setup.six_digit_enter'],
    );
    expect(tags(codeEntry)).toEqual(['8', '56', '8', '18']);
    const textBox = textEntry.querySelector<HTMLElement>('.dialog-message > .dialog-input');
    expect(textEntry.querySelector('.dialog-message')?.firstChild?.textContent?.trim()).toBe(
      en['account.nickname_message'],
    );
    expect(textBox?.textContent).toBe('');
    expect(textBox?.getAttribute('data-placeholder')).toBe(en['account.nickname_placeholder']);
    expect(text(textBox?.nextElementSibling)).toBe(en['account.nickname_hint']);
    expect(textBox?.nextElementSibling?.className).toBe('dialog-hint');
    expect(tags(textEntry)).toEqual(['46', '8', '18']);

    // Size steps: display L, display M (PIN halves and manual sync) and entry.
    const stepFrames = frames(steps);
    expect(titles(stepFrames)).toEqual(['Display L', 'Display M', 'Entry']);
    const [displayL, displayM, entry] = stepFrames as [HTMLElement, HTMLElement, HTMLElement];
    expect(displayL.querySelector<HTMLInputElement>('input.setup-join-input')?.value).toBe(
      '000000',
    );
    expect(tags(displayL)).toEqual(['32 / 700', '24 / 700 / 32']);
    expect(
      [
        ...displayM.querySelectorAll<HTMLInputElement>(
          '.dialog-input-split > .dialog-input-segment',
        ),
      ].map((segment) => segment.value),
    ).toEqual(['1234', '5678']);
    expect(text(displayM.querySelector('.dialog-input-split > .dialog-input-separator'))).toBe('-');
    // The window's title names the value in the app, so no label stands above it.
    const syncValue = displayM.querySelector(
      '.chat-input-wrapper.sync-manual-input-wrapper > .chat-input.sync-col-value.sync-manual-input',
    );
    expect(syncValue?.getAttribute('aria-label')).toBe(en['player.manual_sync_label']);
    expect(text(syncValue)).toBe('+40');
    expect(tags(displayM)).toEqual(['24 / 700 / 32']);
    expect(text(entry.querySelector('.yt-search-input-wrapper > .yt-intro-text'))).toBe(
      'bach cello suite',
    );
    expect(tags(entry)).toEqual(['16 / 400 / 20', '46']);

    // States: four nickname frames, then the code's value error, a
    // connection problem that paints only the line, and the joining fade, the
    // app's one disabled field (the nickname dialog has no disabled state).
    const stateFrames = frames(states);
    expect(titles(stateFrames)).toEqual([
      'Rest',
      'Focus',
      'Filled',
      'Error',
      'Wrong code',
      'Connection problem',
      'Joining (disabled)',
    ]);
    expect(card.querySelector('[aria-disabled]')).toBeNull();
    const nickname = stateFrames.slice(0, 4).map((frame) => {
      const box = frame.querySelector<HTMLElement>('.dialog-input')!;
      const hint = frame.querySelector<HTMLElement>(':scope > .dialog-hint');
      return {
        clear: frame
          .querySelector('.input-clear-box > .clearable-editor-button')
          ?.getAttribute('aria-label'),
        disabled: box.getAttribute('aria-disabled'),
        editable: box.getAttribute('contenteditable'),
        error: hint?.classList.contains('error'),
        hint: text(hint),
        invalid: box.classList.contains('invalid') && box.getAttribute('aria-invalid') === 'true',
        placeholder: box.getAttribute('data-placeholder'),
        state: box.dataset.state,
        value: text(box),
      };
    });
    const restHint = en['account.nickname_hint'];
    const nicknamePlaceholder = en['account.nickname_placeholder'];
    const nicknameRow = (overrides: Partial<(typeof nickname)[number]>) => ({
      clear: undefined,
      disabled: null,
      editable: 'true',
      error: false,
      hint: restHint,
      invalid: false,
      placeholder: nicknamePlaceholder,
      state: undefined,
      value: '',
      ...overrides,
    });
    expect(nickname).toEqual([
      nicknameRow({}),
      nicknameRow({ state: 'focus' }),
      // The app's nickname rule refuses spaces (account.nickname_whitespace).
      nicknameRow({ clear: en['common.clear_input'], placeholder: null, value: 'Studio3' }),
      nicknameRow({ error: true, hint: en['account.nickname_required'], invalid: true }),
    ]);
    expect(
      normalizedPath(
        stateFrames[2]?.querySelector('.clearable-editor-button path')?.getAttribute('d') ?? null,
      ),
    ).toBe(normalizedPath(CLOSE_PATH));
    const codes = stateFrames.slice(4).map((frame) => {
      const input = frame.querySelector<HTMLInputElement>('input.setup-join-input')!;
      return {
        disabled: input.disabled,
        invalid: input.getAttribute('aria-invalid'),
        line: frame.querySelector('.setup-inline-error')?.textContent ?? null,
        readOnly: input.readOnly,
        value: input.value,
      };
    });
    // Synthetic room codes only (public repository). The refusal keeps the
    // app's line break between its two sentences.
    expect(codes).toEqual([
      {
        disabled: false,
        invalid: 'true',
        line: en['error.peer_unavailable'],
        readOnly: false,
        value: '000001',
      },
      {
        disabled: false,
        invalid: null,
        line: en['pro.connect_failed'],
        readOnly: false,
        value: '000000',
      },
      {
        disabled: true,
        invalid: null,
        line: en['setup.six_digit_enter'],
        readOnly: false,
        value: '000000',
      },
    ]);
    expect(
      stateFrames
        .slice(4)
        .map((frame) => frame.querySelector('.setup-inline-error')?.classList.contains('is-hint')),
    ).toEqual([false, false, true]);
    // The field turns red only when what was typed is wrong.
    expect(
      [...card.querySelectorAll<HTMLElement>('[aria-invalid="true"]')].map((field) =>
        text(field.closest('.input-specimen')?.querySelector('.block-title')),
      ),
    ).toEqual(['Error', 'Wrong code']);
    expect(card.querySelectorAll('[data-state="focus"]')).toHaveLength(3);
    expect(card.querySelectorAll('.dialog-input[data-state="focus"]')).toHaveLength(1);

    // Fields with buttons: the YouTube sheet in five frames, then the message
    // composer. The big button reads Search while a term is typed, Please
    // wait... while busy, Add to Playlist once a result is ready and Retry
    // when a link lookup got no answer.
    const strip = frames(buttons, '.input-strip');
    expect(titles(strip)).toEqual([
      'Empty',
      'Typing',
      'Searching',
      'Result picked',
      'Search failed',
    ]);
    const sheet = strip.map((frame) => {
      const wrapper = frame.querySelector<HTMLElement>(
        '.setup-join-area > .yt-search-input-wrapper',
      )!;
      const magnifier = wrapper.querySelector<HTMLButtonElement>('.yt-search-submit-btn')!;
      const line = frame.querySelector<HTMLElement>('.setup-join-area > .yt-preview-meta')!;
      const actions = [
        ...frame.querySelectorAll<HTMLButtonElement>(':scope > .ob-actions > button'),
      ];
      const primary = actions[1]!;
      return {
        actions: actions.map((button) => button.className),
        busy: primary.getAttribute('aria-busy'),
        cancel: text(actions[0]),
        clear: !!wrapper.querySelector(':scope > .clearable-editor-button'),
        error: line.classList.contains('error'),
        invalid: wrapper.querySelector('[aria-invalid="true"]') !== null,
        key: line.dataset.i18n,
        line: text(line),
        magnifierDisabled: magnifier.disabled,
        magnifierLabel: magnifier.getAttribute('aria-label'),
        mode: primary.dataset.mode,
        primary: text(primary),
        primaryDisabled: primary.disabled,
        query: text(wrapper.querySelector('.yt-intro-text')),
      };
    });
    type SheetRow = (typeof sheet)[number];
    const sheetRow = (
      key: keyof typeof en,
      mode: string,
      primary: string,
      overrides: Partial<SheetRow> = {},
    ): SheetRow => ({
      actions: ['btn-ob-secondary', 'btn-ob-primary'],
      busy: null,
      cancel: en['common.cancel'],
      clear: true,
      error: false,
      invalid: false,
      key,
      line: en[key].replace(/\s+/gu, ' '),
      magnifierDisabled: false,
      magnifierLabel: en['youtube.search_button'],
      mode,
      primary,
      primaryDisabled: false,
      query: 'bach cello suite',
      ...overrides,
    });
    expect(sheet).toEqual([
      sheetRow('youtube.enter_link_prompt', 'off', en['player.play_start'], {
        clear: false,
        magnifierDisabled: true,
        primaryDisabled: true,
        query: '',
      }),
      sheetRow('youtube.search_prompt', 'search', en['youtube.search_button']),
      sheetRow('youtube.searching', 'busy', en['common.wait'], {
        busy: 'true',
        magnifierDisabled: true,
        primaryDisabled: true,
      }),
      sheetRow('youtube.search_selected', 'add', en['player.play_start']),
      // A failed search paints only the line; the underline stays calm.
      sheetRow('youtube.search_failed', 'search', en['youtube.search_button'], { error: true }),
    ]);
    expect(strip[0]?.querySelector('.yt-intro-text')?.getAttribute('data-placeholder')).toBe(
      en['youtube.enter_source_placeholder'],
    );
    const picked = strip[3]?.querySelectorAll<HTMLButtonElement>(
      '.yt-search-results > .yt-search-result',
    );
    expect(picked).toHaveLength(1);
    expect(picked?.[0]?.classList.contains('selected')).toBe(true);
    expect(picked?.[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(text(picked?.[0]?.querySelector('.yt-search-title'))).toBe('Cello Suite No. 1 Prelude');
    // The pair is not a dialog: the toast & dialog card keeps the only
    // .dialog-actions on the page.
    expect(buttons?.querySelector('.dialog-actions')).toBeNull();
    expect(text(buttons?.querySelector(':scope > .input-note'))).toBe(
      'The big button reads Search while a search term is typed and nothing is picked, Please wait... while busy, Add to Playlist once a result or a link preview is ready, and Retry when a link lookup got no answer, which looks the same link up again. The magnifier always searches. Enter searches until a result is picked or a link previews, then adds it.',
    );
    const composers = frames(buttons).filter((frame) => !strip.includes(frame));
    expect(titles(composers)).toEqual([
      'Message',
      'Send focused',
      'Approaching limit',
      'At limit',
      'Limit hit',
    ]);
    expect(composers[0]?.querySelector('.clearable-editor-button')).toBeNull();
    for (const frame of composers.slice(1)) {
      const editor = frame.querySelector<HTMLElement>('.chat-input')!;
      const clear = frame.querySelector<HTMLButtonElement>('.clearable-editor-button')!;
      expect(editor.classList.contains('clearable-editor-active')).toBe(true);
      expect(editor.nextElementSibling).toBe(clear);
      expect(editor.id).not.toBe('');
      expect(clear.type).toBe('button');
      expect(clear.getAttribute('aria-label')).toBe(en['common.clear_input']);
      expect(clear.getAttribute('aria-controls')).toBe(editor.id);
      expect(normalizedPath(clear.querySelector('path')?.getAttribute('d') ?? '')).toBe(
        normalizedPath(CLOSE_PATH),
      );
    }
    // The limit specimens keep their own grid, so the message row stays 48.
    expect(composers[2]?.parentElement).not.toBe(composers[0]?.parentElement);
    expect(composers.slice(2).map((frame) => frame.parentElement)).toEqual(
      Array(3).fill(composers[2]?.parentElement),
    );
    expect(
      composers.map((frame) => {
        const wrapper = frame.querySelector<HTMLElement>('.chat-input-wrapper')!;
        const send = wrapper.querySelector<HTMLButtonElement>('.chat-send-btn')!;
        const count = wrapper.querySelector('.chat-limit-count');
        return {
          count: count ? text(count) : null,
          countBeforeSend: count ? count.nextElementSibling === send : null,
          // As in the app, screen readers do not read the digits.
          countHidden: count?.getAttribute('aria-hidden') ?? null,
          flash: wrapper.classList.contains('limit-flash'),
          focus: wrapper.dataset.state === 'focus' && send.dataset.state === 'focus',
          placeholder: wrapper.querySelector('.chat-input')?.getAttribute('data-placeholder'),
          progress: wrapper.style.getPropertyValue('--chat-limit-progress').trim(),
          reached: wrapper.classList.contains('limit-reached'),
          send: send.getAttribute('aria-label'),
          value: text(wrapper.querySelector('.chat-input')),
          warning: wrapper.classList.contains('limit-warning'),
        };
      }),
    ).toEqual([
      {
        count: null,
        countBeforeSend: null,
        countHidden: null,
        flash: false,
        focus: false,
        placeholder: en['chat.placeholder'],
        progress: '',
        reached: false,
        send: en['chat.send'],
        value: '',
        warning: false,
      },
      {
        count: null,
        countBeforeSend: null,
        countHidden: null,
        flash: false,
        focus: true,
        placeholder: en['chat.placeholder'],
        progress: '',
        reached: false,
        send: en['chat.send'],
        value: 'on my way',
        warning: false,
      },
      // 465 of 500: (465 - 399) / 101 of the gauge, 35 left.
      {
        count: '35',
        countBeforeSend: true,
        countHidden: 'true',
        flash: false,
        focus: false,
        placeholder: en['chat.placeholder'],
        progress: '0.6535',
        reached: false,
        send: en['chat.send'],
        value: 'see you at the gate',
        warning: true,
      },
      // At 500 the message still sends: a full gauge, no red.
      {
        count: '0',
        countBeforeSend: true,
        countHidden: 'true',
        flash: false,
        focus: false,
        placeholder: en['chat.placeholder'],
        progress: '1',
        reached: true,
        send: en['chat.send'],
        value: 'see you at the gate',
        warning: true,
      },
      // The red lasts 560ms after input that did not fit.
      {
        count: '0',
        countBeforeSend: true,
        countHidden: 'true',
        flash: true,
        focus: false,
        placeholder: en['chat.placeholder'],
        progress: '1',
        reached: true,
        send: en['chat.send'],
        value: 'see you at the gate',
        warning: true,
      },
    ]);
    const notes = [...(buttons?.querySelectorAll(':scope > .input-note') ?? [])].map(text);
    expect(notes[1]).toBe(
      "From 400 the chat underline fills with a 2px warning gauge, and the number left shows beside the send arrow (left in LTR, right in RTL), on the row below the clear button. The number counts UTF-16 units, the same unit the app sends, so an emoji can take 2 or more. At 500 typing stops. Input that does not fit is cut where a whole character ends: a paste puts in only what fits, and a toast says the message was cut. A cut or a stopped key flashes the line red for 560ms and shakes the field; with reduced motion the line only flashes. Text typed with an input method is trimmed once it is committed. Screen readers read the number left as the field's description and hear once, after a 560ms pause, that the limit is reached. When input was cut and the message is sent before that pause, the toast says so instead.",
    );
    // The note's numbers are the app's.
    expect(notes[1]).toContain(`From ${CHAT_LIMIT_WARN_START} `);
    expect(notes[1]).toContain(`At ${MAX_MSG_LENGTH} typing stops`);
    expect(notes[1]).toContain(`red for ${CHAT_LIMIT_FLASH_HOLD_MS}ms`);
    expect(notes[1]).toContain(`after a ${CHAT_LIMIT_FLASH_HOLD_MS}ms pause`);

    // Spec: the parts, then the color roles with the values of every palette.
    const tables = [...(spec?.querySelectorAll<HTMLElement>(':scope > .tokens') ?? [])];
    expect(tables).toHaveLength(2);
    expect(tables.some((table) => table.classList.contains('token-reference'))).toBe(false);
    expect(designDocument.querySelectorAll('.token-reference')).toHaveLength(1);
    const rows = (table: HTMLElement | undefined): string[][] =>
      [...(table?.querySelectorAll(':scope > .token-row') ?? [])].map((row) =>
        ['.tok', '.val', '.use'].map((cell) => text(row.querySelector(cell))),
      );
    const parts = rows(tables[0]);
    expect(parts.map(([part]) => part)).toEqual([
      'Display L',
      'Display M',
      'Entry',
      'Placeholder',
      'Label',
      'Line, hint',
      'Line, progress and result',
      'Line, error',
      'Underline',
      'Disabled',
      'Buttons in a field',
      'Number left',
    ]);
    expect(Object.fromEntries(parts.map(([part, value]) => [part, value]))).toEqual(
      expect.objectContaining({
        'Display M': '24 / 700 / 32, box 50',
        Entry: '16 / 400 / 20, box 46, message row 48',
        Label: '13 / 600 / normal',
        'Line, hint': '12 / 400 / 18',
        'Line, progress and result': '12 / 600 / 18',
        'Line, error': '12 / 600 / 18',
        Underline: '2px',
        'Number left': '12 / 600 / normal, tabular figures',
      }),
    );
    expect(parts[0]?.[1]).toMatch(/^32 \/ 700, box 56; join code 24 \/ 700 \/ 32 under 360px/u);
    expect(parts[7]?.[2]).toMatch(/^--danger-foreground/u);
    expect(parts[8]?.[2]).toBe(
      'Rest and disabled --surface-3, focus --primary, chat 400 to 500 gauge --warning-filled (--warning-foreground in high contrast), value error or limit hit --danger-foreground',
    );
    expect(parts[11]?.[2]).toBe(
      `From ${MAX_MSG_LENGTH - CHAT_LIMIT_WARN_START} left, beside the send arrow (left in LTR, right in RTL), on the row below the clear button; --primary, the gauge's warning colour at 0`,
    );
    expect(parts[10]?.[2]).toBe(
      'Idle --surface-3; active search and send --primary; clear --text-muted; a 2px --primary keyboard ring inside',
    );
    const palette = (token: string): string =>
      ['dark', 'light', 'contrast-dark', 'contrast-light']
        .map(
          (name) =>
            designDocument
              .querySelector(`[data-palette="${name}"] [data-token="${token}"] code`)
              ?.textContent?.trim()
              .toLowerCase() ?? '',
        )
        .join(' / ');
    expect(rows(tables[1])).toEqual([
      ['Value and caret', '--text-main', palette('--text-main')],
      ['Label, hint and progress', '--text-sub', palette('--text-sub')],
      ['Placeholder and clear', '--text-muted', palette('--text-muted')],
      ['Rest underline and idle buttons', '--surface-3', palette('--surface-3')],
      ['Focus, active search/send and number left (100 to 1)', '--primary', palette('--primary')],
      // High contrast draws the gauge in the warning mark colour: the filled
      // one is #6b4100, 2.24:1 on the high contrast dark composer.
      [
        'Limit gauge',
        '--warning-filled, --warning-foreground in high contrast',
        '#f59e0b / #f59e0b / #f59e0b / #6b4100',
      ],
      // Zero shares the gauge's warning colour in all four authored palettes.
      [
        'Number left at 0',
        '--warning-filled, --warning-foreground in high contrast',
        '#f59e0b / #f59e0b / #f59e0b / #6b4100',
      ],
      // The value error and the limit hit line. Only high contrast light
      // darkens the red (#a4001d).
      ['Error', '--danger-foreground', '#ff3b30 / #ff3b30 / #ff3b30 / #a4001d'],
    ]);

    // Rules.
    expect(
      [...(rules?.querySelectorAll('.input-rules > li') ?? [])].map((rule) => text(rule)),
    ).toEqual([
      'The field turns red only when what was typed is wrong. A connection or service problem turns only the line red.',
      'Errors clear on the next keystroke.',
      'Lines under a field have no full stop and put one sentence on each line. Progress lines keep "...".',
      "The line follows the field: centered under a code, at the text's start under an entry.",
      'A code, password or name has a line that says what to type. An error takes its place, so nothing moves. A dialog grows only for an error of two lines.',
      'In a dialog the actions start 44px below the field: 8px, the 18px line and 18px.',
      'The blue underline is the focus mark. No field draws a ring.',
      'The chat composer draws a 2px --warning-filled gauge (--warning-foreground in high contrast) over its underline from 400 to 500 and shows the number left. Input past 500 is cut, turns the underline --danger-foreground and shakes briefly before settling on full warning.',
    ]);
    // Lines under a field end without a full stop (the copy policy).
    expect(
      [...card.querySelectorAll('.setup-inline-error, .dialog-hint, .yt-preview-meta')]
        .map((line) => line.textContent ?? '')
        .filter((line) => /[.!?]$/u.test(line) && !line.endsWith('...')),
    ).toEqual([]);
  });

  it('mirrors the app pinned notice, with one angular X centred on its header line', () => {
    const appDocument = new DOMParser().parseFromString(
      readFileSync(resolve('index.html'), 'utf8'),
      'text/html',
    );
    const appStylesheet = readFileSync(resolve('css/style.css'), 'utf8');
    // Every declaration of the rules that list exactly this selector.
    const rule = (stylesheet: string, selector: string): string => {
      const bodies = [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
        .filter((match) =>
          (match[1] ?? '')
            .replace(/\/\*[\s\S]*?\*\//gu, '')
            .split(',')
            .some((candidate) => candidate.trim() === selector),
        )
        .map((match) => match[2] ?? '');
      expect(bodies.length, `${selector} rule`).toBeGreaterThan(0);
      return bodies.join('\n');
    };
    const notice = sectionWithHeading('Components').querySelector('.chat-pinned-notice');
    const appClose = appDocument.querySelector(
      '#btn-chat-notice-close > svg.chat-pinned-notice-close',
    );
    const pageClose = notice?.querySelector(
      ':scope > .chat-pinned-notice-dismiss > svg.chat-pinned-notice-close',
    );

    // One glyph in both places: the app's X with butt ends, like its other X buttons.
    expect(appClose?.getAttribute('viewBox')).toBe('0 0 12 12');
    expect(appClose?.querySelector('path')?.getAttribute('stroke-linecap')).toBe('butt');
    expect(pageClose?.getAttribute('viewBox')).toBe(appClose?.getAttribute('viewBox'));
    for (const attribute of ['d', 'stroke', 'stroke-width', 'stroke-linecap']) {
      expect(pageClose?.querySelector('path')?.getAttribute(attribute), attribute).toBe(
        appClose?.querySelector('path')?.getAttribute(attribute),
      );
    }
    expect(
      notice?.querySelector(':scope > .chat-pinned-notice-open > .chat-pinned-notice-header'),
    ).toBeTruthy();
    // formatNoticeTime pads the hour.
    expect(notice?.querySelector('.chat-pinned-notice-time')?.textContent?.trim()).toBe('09:12');

    // The same geometry in both stylesheets: the 32px dismiss target's centre
    // (16px) is the centre of the 13px header line's digits and capitals.
    for (const stylesheet of [appStylesheet, designStylesheet]) {
      const dismiss = rule(stylesheet, '.chat-pinned-notice-dismiss');
      for (const declaration of [
        /position:\s*absolute;/u,
        /top:\s*0;/u,
        /right:\s*4px;/u,
        /width:\s*32px;/u,
        /height:\s*32px;/u,
        /place-items:\s*center;/u,
      ]) {
        expect(dismiss).toMatch(declaration);
      }
      expect(rule(stylesheet, '.chat-pinned-notice-header')).toMatch(/height:\s*13px;/u);
      expect(rule(stylesheet, '.chat-pinned-notice-open')).toMatch(/padding:\s*10px 16px;/u);
      expect(rule(stylesheet, '.chat-pinned-notice-open')).toMatch(/padding-inline-end:\s*40px;/u);
      expect(rule(stylesheet, '.chat-pinned-notice-time')).toMatch(/line-height:\s*1;/u);
      expect(rule(stylesheet, '.chat-pinned-notice-close')).toMatch(/width:\s*10px;/u);
      expect(rule(stylesheet, '.chat-pinned-notice-close')).toMatch(/height:\s*10px;/u);
    }
  });

  it('keeps motion recipes borderless and lets their timing note use the section width', () => {
    const motion = sectionWithHeading('Shape & motion');
    const note = motion.querySelector<HTMLElement>('.motion-note');

    expect(motion.querySelectorAll('.motion-card')).toHaveLength(3);
    expect(note?.textContent?.replace(/\s+/gu, ' ').trim()).toBe(
      'Entrance targets stagger by up to 400ms and finish within 1200ms. Reduced-motion mode removes movement and delay.',
    );
    expect(designStylesheet).toMatch(/\.motion-card\s*\{[^}]*border:\s*0;/su);
    expect(designStylesheet).toMatch(/\.motion-note\s*\{[^}]*max-width:\s*none;/su);
  });

  it('mirrors manual, OS-preference, and forced-color palette ownership', () => {
    expect(customPropertyValue(designTokenStylesheet, '--nav-height')).toBe('64px');
    expect(designTokenStylesheet).toContain("html[data-contrast='more']");
    expect(designTokenStylesheet).toContain("html[data-theme='light'][data-contrast='more']");
    expect(designTokenStylesheet).toContain('@media (prefers-contrast: more)');
    expect(designTokenStylesheet).toContain("html:not([data-contrast='normal'])");
    expect(designTokenStylesheet).toContain('@media (forced-colors: active)');
    expect(designTokenStylesheet).toMatch(/--bg:\s*Canvas\s*!important/iu);
    expect(designTokenStylesheet).toMatch(/--primary-filled:\s*Highlight\s*!important/iu);
    // The destructive label role darkens only where light contrast is raised.
    expect(designTokenStylesheet).toMatch(
      /html\[data-theme='light'\]\[data-contrast='more'\]\s*\{[^}]*--danger-foreground:\s*#a4001d;/u,
    );
    expect(designTokenStylesheet).toMatch(
      /html\[data-theme='light'\]:not\(\[data-contrast='normal'\]\)\s*\{[^}]*--danger-foreground:\s*#a4001d;/u,
    );
    expect(designTokenStylesheet).toMatch(/--danger-foreground:\s*ButtonText\s*!important/iu);
  });

  it('mirrors the danger foreground and the destructive tints of every palette', () => {
    // The public page follows the app in both themes, including OS contrast.
    const appStylesheet = appPalette();
    for (const stylesheet of [appStylesheet, designTokenStylesheet]) {
      expect(
        customPropertyValue(
          paletteBlock(stylesheet, "html[data-theme='light']"),
          '--danger-foreground',
        ),
      ).toBeUndefined();
    }
    const tokens = [
      '--danger-foreground',
      '--control-danger',
      '--control-danger-hover',
      '--control-danger-pill',
      '--control-danger-pill-hover',
      '--control-danger-pill-press',
      '--control-danger-dialog',
      '--control-danger-dialog-hover',
      '--control-danger-dialog-press',
    ];
    for (const selector of PALETTE_SELECTORS) {
      const app = paletteBlock(appStylesheet, selector);
      const mirror = paletteBlock(designTokenStylesheet, selector);
      for (const token of tokens) {
        expect(customPropertyValue(mirror, token), selector + ' ' + token).toBe(
          customPropertyValue(app, token),
        );
      }
    }
    const tokenRows = Object.fromEntries(
      [...designDocument.querySelectorAll('.tokens .token-row')].map((row) => [
        row.querySelector('.tok')?.textContent?.trim(),
        row.querySelector('.val')?.textContent?.trim(),
      ]),
    );
    expect(tokenRows['--danger-foreground']).toBe('#ff3b30');
    expect(tokenRows['--control-danger-hover']).toBe('red 15.69% / 14.51%');
    expect(tokenRows['--control-danger-pill-*']).toBe(
      'rest 8%; hover/press 13.73% dark, 15.29% light',
    );
    expect(tokenRows['--control-danger-dialog-*']).toBe(
      'rest 10%; hover/press 16.86% dark, 17.65% light',
    );
  });

  it('presses every sample of an app control at the mirrored scale and moves none on hover', () => {
    expect(customPropertyValue(paletteBlock(designTokenStylesheet, ':root'), '--press-scale')).toBe(
      customPropertyValue(paletteBlock(appPalette(), ':root'), '--press-scale'),
    );
    const row = [...designDocument.querySelectorAll('.tokens .token-row')].find(
      (candidate) => candidate.querySelector('.tok')?.textContent?.trim() === '--press-scale',
    );
    expect(row?.querySelector('.val')?.textContent?.trim()).toBe('0.98');

    const pressed: string[] = [];
    parseCss(designStylesheet).walkRules((rule) => {
      rule.walkDecls(/^(?:transform|translate|scale)$/u, ({ value }) => {
        for (const selector of rule.selectors) {
          expect(selector, 'a hover that moves').not.toContain(':hover');
          if (!selector.includes(':active')) continue;
          expect(value, selector).toBe('scale(var(--press-scale))');
          pressed.push(selector.replace(':active', '').replace(/ svg$/u, ''));
        }
      });
    });
    // A sample may be a link or a row with the button role, like the chat's
    // YouTube card. As in the app, the switch, the row's select mark and the
    // track rows answer without a shrink; the boot splash is a link to its own
    // page, not a control.
    const still = '.toggle-sample, .playlist-select, .sub-track-item, .boot-splash-demo';
    const samples = new Set([
      ...designDocument.querySelectorAll<HTMLElement>('button'),
      ...sectionWithHeading('Components').querySelectorAll<HTMLElement>('a[href], [role="button"]'),
    ]);
    expect([...samples].some((sample) => sample.matches('a.chat-youtube-btn'))).toBe(true);
    const missing = [...samples]
      .filter((sample) => !sample.matches(':disabled') && !sample.matches(still))
      .filter((sample) => !pressed.some((selector) => sample.matches(selector)))
      .map((sample) => sample.className);
    expect(missing).toEqual([]);
  });

  it('presses the app controls drawn on the other public pages at the same scale', () => {
    const scale = customPropertyValue(paletteBlock(appPalette(), ':root'), '--press-scale');
    const presses = (path: string) => {
      const source = readFileSync(resolve(path), 'utf8');
      const css = path.endsWith('.html')
        ? [...source.matchAll(/<style>([\s\S]*?)<\/style>/gu)].map(([, sheet]) => sheet).join('\n')
        : source;
      const found: Record<string, string> = {};
      parseCss(css).walkRules((rule) => {
        rule.walkDecls('transform', ({ value }) => {
          // At the edges of a small screen a button only changes its color.
          if (value === 'none') return;
          for (const selector of rule.selectors) {
            if (selector.includes(':active')) found[selector] = value;
          }
        });
      });
      return found;
    };
    const token = 'scale(var(--press-scale))';
    // This one loads colors_and_type.css.
    expect(presses('public/editorial-about.css')).toEqual({ '.lp-copy-link:active': token });
    // These load no mirror, so they write the number.
    const literal = `scale(${scale})`;
    expect(presses('public/notice-window.css')).toEqual({ '.notice-action:active': literal });
    expect(presses('public/events/event.css')).toEqual({
      '.primary-button:active': literal,
      '.secondary-button:active': literal,
      '.google-button:active': literal,
      '.clearable-editor-button:active svg': literal,
    });
    expect(presses('public/admin.css')).toMatchObject({
      '.clearable-editor-button:active svg': literal,
    });
  });

  it('draws the event page in the palette and theme colour of the app', () => {
    const app = appPalette();
    const event = readFileSync(resolve('public/events/event.css'), 'utf8');
    const script = readFileSync(resolve('browser/classic-runtime/events/theme.ts'), 'utf8');
    const background: string[] = [];
    for (const selector of PALETTE_SELECTORS) {
      const mirror = paletteBlock(event, selector);
      for (const token of [
        '--bg',
        '--surface-1',
        '--surface-2',
        '--surface-3',
        '--divider',
        '--text-main',
        '--text-sub',
        '--text-muted',
      ]) {
        expect(customPropertyValue(mirror, token), `${selector} ${token}`).toBe(
          customPropertyValue(paletteBlock(app, selector), token),
        );
      }
      background.push(customPropertyValue(mirror, '--bg')!);
      if (!selector.includes('data-contrast')) continue;
      for (const token of ['--primary', '--primary-filled']) {
        expect(customPropertyValue(mirror, token), `${selector} ${token}`).toBe(
          customPropertyValue(paletteBlock(app, selector), token),
        );
      }
      // The page writes its errors in --danger-filled; the app has a token of
      // its own for text, which the dark more-contrast palette leaves alone.
      expect(customPropertyValue(mirror, '--danger-filled'), selector).toBe(
        customPropertyValue(paletteBlock(app, selector), '--danger-foreground') ??
          customPropertyValue(paletteBlock(app, ':root'), '--danger-foreground'),
      );
    }
    expect(script).toContain(`dark ? '${background[0]}' : '${background[1]}'`);
  });

  it('mirrors the purple of a whisper label and the strength of what cannot be used', () => {
    const appStylesheet = appPalette();
    for (const token of ['--whisper-label', '--unavailable-opacity']) {
      for (const selector of PALETTE_SELECTORS) {
        expect(
          customPropertyValue(paletteBlock(designTokenStylesheet, selector), token),
          `${selector} ${token}`,
        ).toBe(customPropertyValue(paletteBlock(appStylesheet, selector), token));
      }
    }
    expect(designStylesheet).toMatch(/\.whisper-label \{\s*color: var\(--whisper-label\);/u);
    for (const sample of ['.design-range', '.btn-ob-primary']) {
      expect(designStylesheet).toContain(`${sample}:disabled {`);
      const rule = designStylesheet.split(`${sample}:disabled {`)[1]!.split('}')[0];
      expect(rule, sample).toContain('opacity: var(--unavailable-opacity);');
    }
  });

  it('mirrors the play button surfaces of every palette', () => {
    // The page reads the mirror, so its play button paints what the app
    // paints. The press reads
    // --play-fab-bg-active, which aliases the press token in every palette.
    const appStylesheet = appPalette();
    const tokens = [
      '--play-fab-bg-idle',
      '--play-fab-bg-hover',
      '--play-fab-bg-press',
      '--play-fab-bg-active',
      '--play-fab-bg-disabled',
    ];
    const surfaces = (stylesheet: string) =>
      Object.fromEntries(
        PALETTE_SELECTORS.map((selector) => {
          const block = paletteBlock(stylesheet, selector);
          return [
            selector,
            Object.fromEntries(tokens.map((token) => [token, customPropertyValue(block, token)])),
          ];
        }),
      );
    expect(surfaces(designTokenStylesheet)).toEqual(surfaces(appStylesheet));

    // The page's own sample answers rest, hover and press with the same tokens
    // as the app's button. The app's guards for touch and unavailable buttons
    // do not change which token a state reads.
    expect(designDocument.querySelector('button.fab')).toBeTruthy();
    const background = (stylesheet: string, target: string) => {
      const found: string[] = [];
      parseCss(stylesheet).walkRules((rule) => {
        const matches = rule.selectors.some(
          (selector) => selector.replace(/:(?:not|where)\([^)]*\)/gu, '').trim() === target,
        );
        if (!matches) return;
        rule.walkDecls(/^background(?:-color)?$/u, ({ value }) => {
          found.push(value);
        });
      });
      return found;
    };
    for (const state of ['', ':hover', ':active']) {
      const app = background(appStylesheet, `.play-fab${state}`);
      expect(app, `.play-fab${state}`).toHaveLength(1);
      expect(background(designStylesheet, `.fab${state}`), `.fab${state}`).toEqual(app);
    }
  });

  it('describes filled icons as the default and exposes a deliberate stroke exception', () => {
    const iconography = sectionWithHeading('Iconography');
    const samples = [...iconography.querySelectorAll<HTMLElement>('.icon-grid .icon-sample')];
    const filled = samples.filter((sample) => sample.dataset.iconStyle === 'filled');
    const stroked = samples.filter((sample) => sample.dataset.iconStyle === 'stroke');
    const pureStroke = stroked.find((sample) => sample.querySelector('.stroke-icon'));
    const mixed = stroked.find((sample) => sample.querySelector('.mixed-icon'));
    const copy = iconography.textContent ?? '';

    expect(copy).toMatch(/filled[\s\S]*default/iu);
    expect(copy).toMatch(/stroke[\s\S]*(?:exception|reserved)/iu);
    expect(filled.length).toBeGreaterThan(stroked.length);
    expect(stroked.length).toBeGreaterThanOrEqual(1);
    // Computed SVG paint now resolves currentColor to its actual color in jsdom.
    // Changing that color also proves the paint follows it instead of being fixed.
    function expectCurrentColorPaint(element: SVGElement, property: 'fill' | 'stroke'): void {
      const originalColor = element.style.color;
      try {
        for (const color of ['rgb(12, 34, 56)', 'rgb(65, 43, 21)']) {
          element.style.color = color;
          const computed = getComputedStyle(element);
          expect(computed.color).toBe(color);
          expect(computed[property]).toBe(color);
        }
      } finally {
        element.style.color = originalColor;
      }
    }
    for (const sample of filled) {
      expectCurrentColorPaint(sample.querySelector('svg')!, 'fill');
    }
    expect(pureStroke).toBeTruthy();
    // jsdom 30 serializes fill:none as transparent. Retain the authored no-paint
    // requirement as well as checking the resulting transparent paint.
    expect(designStylesheet).toMatch(/\.icon-grid \.stroke-icon svg\s*\{\s*fill:\s*none;/u);
    expect(getComputedStyle(pureStroke!.querySelector('svg')!).fill).toBe('rgba(0, 0, 0, 0)');
    expectCurrentColorPaint(pureStroke!.querySelector('svg')!, 'stroke');
    expect(mixed).toBeTruthy();
    expectCurrentColorPaint(mixed!.querySelector('.volume-speaker')!, 'fill');
    expect(designStylesheet).toMatch(
      /\.icon-grid \.mixed-icon :is\(\.volume-wave-inner, \.volume-wave-outer\)\s*\{\s*fill:\s*none;/u,
    );
    for (const wave of mixed!.querySelectorAll<SVGElement>(
      '.volume-wave-inner, .volume-wave-outer',
    )) {
      expect(getComputedStyle(wave).fill).toBe('rgba(0, 0, 0, 0)');
      expectCurrentColorPaint(wave, 'stroke');
    }
    expect(iconography.querySelector('.youtube-icon')).toBeNull();
    expect(copy).not.toMatch(/YouTube/iu);
    expect(copy).not.toMatch(/24[×x]24 viewbox, single path/iu);
  });

  it('documents the production pill token and no spacing or motion token', () => {
    const advertisedTokens = [...designDocument.querySelectorAll('.tokens .tok')].map((token) =>
      (token.textContent ?? '').trim(),
    );

    const appStylesheet = readFileSync(resolve('css/style.css'), 'utf8');
    expect(advertisedTokens).toContain('--radius-pill');
    expect(customPropertyValue(designTokenStylesheet, '--radius-pill')).toBe('999px');
    expect(customPropertyValue(appStylesheet, '--radius-pill')).toBe('999px');
    expect(advertisedTokens.some((token) => /^--space-/u.test(token))).toBe(false);
    expect(advertisedTokens.some((token) => /^--(?:ease|dur)-/u.test(token))).toBe(false);
  });
});
