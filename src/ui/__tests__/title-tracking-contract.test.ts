import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse as parseCss, type AtRule, type Declaration, type Root, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

// Owner decision (2026-10-31, the app font switch): titles and display values
// keep the font's own spacing in every language. The per-script title
// tracking of 2026-10-28 (--title-letter-spacing: -0.02em in Latin, Cyrillic
// and Greek UI languages, 0 elsewhere) is gone from the app, the design-system
// mirror and the UI kit, so no rule on the title weight
// (weight-role-contract.test.ts) sets a letter-spacing except the codes and
// PIN digits, which keep their own wider tracking. Every negative
// letter-spacing in the app is 0; deliberate positive tracking stays (invite
// code and PIN digits, the code entry fields and the header's small invite code
// label; field labels keep normal tracking since 2026-11-03). The body kerns
// its text (font-kerning: normal), and the font shorthand only ever resets a
// control to inherit, so the kerning reaches every control that resets its
// font.
const RETIRED_TOKEN = '--title-letter-spacing';
const TITLE_WEIGHT_READ = 'var(--font-weight-title)';
const LABEL_TRACKING_READ = 'var(--button-label-letter-spacing)';
const FLAT = '0';

// Display values on the title weight that keep their own tracking: codes and
// digits are read one by one, so they never tighten. `null` sets none.
const OWN_TRACKING_TITLES: Readonly<Record<string, { tracking: string | null; reason: string }>> = {
  '.room-password-code': { tracking: '0.1em', reason: 'The PRO room PIN digits.' },
  '.room-password-code.is-placeholder': {
    tracking: '0.02em',
    reason: 'The PIN placeholder dashes before a PIN is set.',
  },
  '.invite-meta-value': { tracking: '0.1em', reason: "The header's invite code digits." },
  '.setup-join-input': {
    tracking: '0.12em',
    reason: "The invite code field: the host's code and the guest's code entry digits.",
  },
  '.dialog-input-segment': { tracking: '0.12em', reason: 'The room PIN entry digits.' },
  '.dialog-input-separator': {
    tracking: null,
    reason: 'The hyphen between the PIN entry halves.',
  },
  '.sync-col-value': {
    tracking: FLAT,
    reason: 'The manual sync value, typed digits; its tracking is 0 like every other negative.',
  },
};

// The titles the owner named, in the mobile and desktop rules.
const NAMED_TITLES = [
  'css/style.css .tab-title',
  'css/style.css .track-title',
  'css/style.css .chat-drawer-title',
  'css/style.css .dialog-title',
  'css/style.css .section-title',
  'css/style.css .ob-title',
  'css/style.css .setup-header-text h2',
  'css/style.css .desktop-step-header h2',
  'css/desktop.css .tab-title',
  'css/desktop.css .chat-drawer-title',
  'css/desktop.css .track-title',
  'css/desktop.css .section-title',
];

// The only positive tracking in the app, by rule, with the reason.
const POSITIVE_TRACKING: Readonly<Record<string, { value: string; reason: string }>> = {
  'css/style.css .invite-code-value': { value: '0.1em', reason: 'Invite code digits.' },
  'css/style.css .room-password-code': { value: '0.1em', reason: 'Room PIN digits.' },
  'css/style.css .room-password-code.is-placeholder': {
    value: '0.02em',
    reason: 'The PIN placeholder dashes.',
  },
  'css/style.css .dialog-input-segment': { value: '0.12em', reason: 'Room PIN entry digits.' },
  // Owner decision (2026-11-03, the input system): the labels above a field
  // (.setup-code-label, .sync-col-label) are sentence case at normal tracking
  // (README: do not rely on extreme tracking or uppercase for hierarchy).
  'css/style.css .setup-join-input': { value: '0.12em', reason: 'Invite code entry digits.' },
  'css/style.css .invite-meta-label': {
    value: '0.1em',
    reason: "The header's small 'invite code' label.",
  },
  'css/style.css .invite-meta-value': {
    value: '0.1em',
    reason: "The header's invite code digits.",
  },
  'css/style.css .onboarding-diagnostics-action': {
    value: '0.06em',
    reason: 'The small monospace diagnostics actions.',
  },
};

// Tracking values any rule may set besides the listed positive tracking.
const NEUTRAL_TRACKING = new Set(['0', 'normal', 'inherit', LABEL_TRACKING_READ]);

const APP_SHEETS = [
  'css/style.css',
  'css/desktop.css',
  'css/rtl.css',
  'css/playback-actions.css',
] as const;

// The design-system mirror and the UI kit, which followed the app's title
// tracking and drop it with the app.
const MIRROR_FILES = [
  'public/designsystem/colors_and_type.css',
  'public/designsystem/index.html',
  'public/designsystem/README.md',
  'public/editorial-design.css',
  'browser/ui-kit/static/app/app.css',
  'browser/ui-kit/static/app/README.md',
] as const;
const PREVIEW_DIRECTORY = 'public/designsystem/preview';

const read = (path: string): string => readFileSync(resolve(path), 'utf8');
const normalize = (value: string): string => value.replace(/\s+/gu, ' ').trim();

interface Sheet {
  path: string;
  root: Root;
}

interface StyleRule {
  path: string;
  /** The whole selector list, whitespace collapsed. */
  selector: string;
  selectors: string[];
  /** The at-rules around the rule, outermost first. */
  context: string;
  rule: Rule;
}

const sheet = (path: string): Sheet => ({ path, root: parseCss(read(path)) });
const appSheets = APP_SHEETS.map(sheet);

/** The style blocks of an HTML page, as one sheet. */
function pageStyles(path: string): Sheet {
  const css = [...read(path).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gu)]
    .map((match) => match[1])
    .join('\n');
  return { path, root: parseCss(css) };
}

function styleRules(sheets: readonly Sheet[]): StyleRule[] {
  const rules: StyleRule[] = [];
  for (const { path, root } of sheets) {
    root.walkRules((rule) => {
      const atRules: string[] = [];
      for (let parent = rule.parent; parent && parent.type !== 'root'; parent = parent.parent) {
        if (parent.type !== 'atrule') continue;
        const atRule = parent as AtRule;
        if (/keyframes$/u.test(atRule.name)) return;
        atRules.unshift(`@${atRule.name} ${atRule.params}`);
      }
      const selectors = rule.selectors.map(normalize);
      rules.push({
        path,
        selector: selectors.join(', '),
        selectors,
        context: atRules.join(' > '),
        rule,
      });
    });
  }
  return rules;
}

const values = (rule: Rule, property: string): string[] =>
  rule.nodes
    .filter((node): node is Declaration => node.type === 'decl' && node.prop === property)
    .map((declaration) => normalize(declaration.value));

const ruleKey = ({ path, selector }: StyleRule): string => `${path} ${selector}`;

function findRule(rules: readonly StyleRule[], selector: string): StyleRule {
  const found = rules.filter((rule) => rule.selector === selector);
  expect(found.map(ruleKey), selector).toHaveLength(1);
  return found[0]!;
}

const isNegative = (value: string): boolean => /^-\d|^-\.\d/u.test(value);

function sourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name).replace(/\\/gu, '/');
    if (/\/__tests__$/u.test(path)) continue;
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    else if (/\.(?:ts|tsx)$/u.test(entry.name)) files.push(path);
  }
  return files;
}

const previewPaths = readdirSync(resolve(PREVIEW_DIRECTORY))
  .filter((name) => name.endsWith('.html'))
  .map((name) => `${PREVIEW_DIRECTORY}/${name}`);

const appRules = styleRules(appSheets);
const titleRules = appRules.filter((rule) =>
  values(rule.rule, 'font-weight').includes(TITLE_WEIGHT_READ),
);

describe('title tracking contract', () => {
  it('has no title tracking token in the app, the design-system mirror or the UI kit', () => {
    const files = [
      ...APP_SHEETS,
      'index.html',
      ...MIRROR_FILES,
      ...previewPaths,
      ...sourceFiles('src'),
      ...sourceFiles('browser'),
    ];
    expect(files.filter((path) => read(path).includes(RETIRED_TOKEN))).toEqual([]);
    // No document-language rule retracks text either.
    const langTracking = styleRules([
      ...appSheets,
      sheet('public/designsystem/colors_and_type.css'),
    ])
      .filter((rule) => rule.selectors.some((selector) => /:lang\(/u.test(selector)))
      .filter((rule) => values(rule.rule, 'letter-spacing').length > 0)
      .map(ruleKey);
    expect(langTracking).toEqual([]);
  });

  it('gives every title and display value rule the normal tracking', () => {
    const failures: string[] = [];
    const used = new Set<string>();
    for (const rule of titleRules) {
      const tracking = values(rule.rule, 'letter-spacing');
      const own = OWN_TRACKING_TITLES[rule.selector];
      if (own) {
        used.add(rule.selector);
        const expected = own.tracking === null ? [] : [own.tracking];
        if (tracking.join() !== expected.join()) {
          failures.push(`${ruleKey(rule)}: ${tracking.join(' ')} (own tracking)`);
        }
        continue;
      }
      if (tracking.length > 0) failures.push(`${ruleKey(rule)}: ${tracking.join(' ')}`);
    }
    expect(failures).toEqual([]);
    expect(Object.keys(OWN_TRACKING_TITLES).filter((selector) => !used.has(selector))).toEqual([]);
    for (const { reason } of Object.values(OWN_TRACKING_TITLES)) {
      expect(reason.length).toBeGreaterThan(15);
    }

    // The owner's named titles, mobile and desktop, are title rules.
    for (const named of NAMED_TITLES) {
      const [path, ...selector] = named.split(' ');
      expect(
        titleRules.some(
          (rule) => rule.path === path && rule.selectors.includes(selector.join(' ')),
        ),
        named,
      ).toBe(true);
    }

    // No other rule retracks a title.
    const titleSelectors = new Set(
      titleRules
        .filter((rule) => !(rule.selector in OWN_TRACKING_TITLES))
        .flatMap((rule) => rule.selectors),
    );
    const strays: string[] = [];
    for (const rule of appRules) {
      const tracking = values(rule.rule, 'letter-spacing');
      if (tracking.length === 0 || titleRules.includes(rule)) continue;
      const shared = rule.selectors.filter((selector) => titleSelectors.has(selector));
      if (shared.length > 0) strays.push(`${ruleKey(rule)} retracks ${shared.join(', ')}`);
    }
    expect(strays).toEqual([]);
  });

  it('sets no negative letter-spacing and only the listed positive tracking in the app', () => {
    const violations: string[] = [];
    const used = new Set<string>();
    for (const rule of appRules) {
      for (const value of values(rule.rule, 'letter-spacing')) {
        const key = ruleKey(rule);
        if (NEUTRAL_TRACKING.has(value)) continue;
        const positive = POSITIVE_TRACKING[key];
        if (positive && positive.value === value && !isNegative(value)) {
          used.add(key);
          continue;
        }
        violations.push(`${key}: letter-spacing: ${value}`);
      }
    }
    expect(violations).toEqual([]);
    expect(Object.keys(POSITIVE_TRACKING).filter((key) => !used.has(key))).toEqual([]);
    for (const { reason } of Object.values(POSITIVE_TRACKING)) {
      expect(reason.length).toBeGreaterThan(10);
    }

    // No custom property carries a tracking for a rule to read, except the
    // button label roles' normal tracking.
    const tokens: string[] = [];
    for (const { path, root } of appSheets) {
      root.walkDecls(/^--.*(?:letter-spacing|tracking)/u, (declaration) => {
        tokens.push(`${path} ${declaration.prop}: ${normalize(declaration.value)}`);
      });
    }
    expect(tokens).toEqual([`css/style.css --button-label-letter-spacing: normal`]);

    // Markup and TypeScript set no tracking of their own.
    expect(read('index.html')).not.toMatch(/letter-spacing/u);
    const scripted = sourceFiles('src').filter((path) => /letter-?spacing/iu.test(read(path)));
    expect(scripted).toEqual([]);
  });

  it('kerns the body text and sets kerning nowhere else', () => {
    const kerning = appRules.flatMap((rule) =>
      values(rule.rule, 'font-kerning').map(
        (value) => `${ruleKey(rule)} ${rule.context} | ${value}`,
      ),
    );
    expect(kerning).toEqual(['css/style.css body @layer base | normal']);
  });

  it('puts the code entry digits on the title weight, like the invite code', () => {
    // Orchestrator decision (2026-10-28): the guest's invite code entry, the
    // room PIN entry and the manual sync value are display values.
    for (const selector of [
      '.setup-join-input',
      '.dialog-input-segment',
      '.dialog-input-separator',
      '.sync-col-value',
    ]) {
      expect(values(findRule(appRules, selector).rule, 'font-weight'), selector).toEqual([
        TITLE_WEIGHT_READ,
      ]);
    }
    // The host's read-only code no longer needs its own weight rule.
    expect(appRules.filter((rule) => rule.selector === '.setup-join-input[readonly]')).toEqual([]);
  });

  it('breaks the setup, media and dialog titles only between words in Korean, Japanese and Chinese', () => {
    // With the flat Korean title tracking, the media source title takes a
    // second line at 390px, and Korean otherwise breaks between any two
    // syllables, inside 선택해주세요 (typography sweep, 2026-10-28). The
    // paragraph under these titles already keeps its words whole.
    //
    // Owner decision (2026-10-29, items 13 and 19): Japanese and Chinese
    // titles stop breaking inside a word too (再生するメディアを選|択,
    // 応答があ|りません, 注|册, 帳|號). Japanese breaks between phrases where
    // the browser can (word-break: auto-phrase, Chromium 119 and later) and
    // keeps its words whole like Korean elsewhere; Chinese keeps its words
    // whole and breaks at its spaces. Dialog titles take the Japanese and
    // Chinese rules as well; the stepped dialog keeps its own. A title word
    // longer than its line still breaks (overflow-wrap: anywhere) rather than
    // leave its box, as the Tamil host-unresponsive title did at 320px.
    const title = findRule(appRules, '.setup-header-text h2');
    const dialogTitle = findRule(appRules, '.dialog-title');
    expect(values(title.rule, 'overflow-wrap')).toEqual(['anywhere']);
    expect(values(dialogTitle.rule, 'overflow-wrap')).toEqual(['anywhere']);
    // A Korean dialog title keeps its words whole at the rule itself, like the
    // message below it (실패했|어요 at 360 to 412px).
    expect(values(dialogTitle.rule, 'word-break')).toEqual(['keep-all']);
    const korean = findRule(appRules, 'html:lang(ko) .setup-header-text h2');
    const japanese = findRule(
      appRules,
      'html:lang(ja) .setup-header-text h2, html:lang(ja) .dialog-title',
    );
    const chinese = findRule(
      appRules,
      [
        'html:lang(zh-Hans) .setup-header-text h2',
        'html:lang(zh-Hant) .setup-header-text h2',
        'html:lang(zh-Hans) .dialog-title',
        'html:lang(zh-Hant) .dialog-title',
      ].join(', '),
    );
    for (const rule of [korean, japanese, chinese]) {
      expect(rule.path).toBe('css/style.css');
      expect(rule.context, rule.selector).toBe(title.context);
    }
    expect(values(korean.rule, 'word-break')).toEqual(['keep-all']);
    // keep-all first: a browser without auto-phrase drops that declaration.
    expect(values(japanese.rule, 'word-break')).toEqual(['keep-all', 'auto-phrase']);
    expect(values(chinese.rule, 'word-break')).toEqual(['keep-all']);
    const breaking = appRules.filter(
      (rule) =>
        rule.selectors.some((selector) => selector.endsWith('.setup-header-text h2')) &&
        values(rule.rule, 'word-break').length > 0,
    );
    expect(breaking.map(ruleKey)).toEqual([korean, japanese, chinese].map(ruleKey));
    // The reading dialog's own title rule is now the shared one.
    expect(
      appRules.filter((rule) => rule.selector === '#dialog-overlay.dialog-reading .dialog-title'),
    ).toEqual([]);
  });
});

describe('design-system title tracking mirror', () => {
  const tokenSheet = sheet('public/designsystem/colors_and_type.css');
  const tokenRules = styleRules([tokenSheet]);
  const editorial = sheet('public/editorial-design.css');
  const editorialRules = styleRules([editorial]);
  const kitRules = styleRules([sheet('browser/ui-kit/static/app/app.css')]);
  const previewRules = styleRules(previewPaths.map(pageStyles));

  it('kerns the body in the token sheet', () => {
    expect(values(findRule(tokenRules, 'body').rule, 'font-kerning')).toEqual(['normal']);
  });

  it('keeps the title samples on the normal tracking and the app samples off negative tracking', () => {
    // The token sheet's type helpers read the role tokens; codes keep their
    // positive tracking.
    for (const selector of ['.tab-title, .type-display', '.type-h2', '.track-title, .type-title']) {
      const rule = findRule(tokenRules, selector).rule;
      expect(values(rule, 'font-weight'), selector).toEqual([TITLE_WEIGHT_READ]);
      expect(values(rule, 'letter-spacing'), selector).toEqual([]);
    }
    expect(
      tokenRules.flatMap((rule) =>
        values(rule.rule, 'letter-spacing')
          .filter(isNegative)
          .map((value) => `${rule.selector}: ${value}`),
      ),
    ).toEqual([]);
    expect(read('public/designsystem/colors_and_type.css')).not.toMatch(/--ls-tight/u);

    // The design page's samples of app titles and display values.
    for (const selector of [
      '.spec .s28',
      '.spec .s24',
      '.spec .s20',
      '.dialog-title',
      '.range-slider-header strong',
      '.range-eq-value',
    ]) {
      const rule = findRule(editorialRules, selector).rule;
      expect(values(rule, 'font-weight'), selector).toEqual([TITLE_WEIGHT_READ]);
      expect(values(rule, 'letter-spacing'), selector).toEqual([]);
    }
    // Negative tracking stays only on the design page's own editorial
    // headings and specimens, which are not app samples.
    const editorialChrome = [
      '.theme-palette-title',
      '.palette-text strong, .palette-text code',
      '.palette-band strong',
    ];
    expect(
      editorialRules
        .filter((rule) => values(rule.rule, 'letter-spacing').some(isNegative))
        .map((rule) => rule.selector),
    ).toEqual(editorialChrome);

    // The preview cards.
    for (const [path, selector] of [
      ['public/designsystem/preview/type-scale.html', '.s28'],
      ['public/designsystem/preview/type-scale.html', '.s24'],
      ['public/designsystem/preview/type-scale.html', '.s20'],
      ['public/designsystem/preview/toast-dialog.html', '.dtitle'],
      ['public/designsystem/preview/section-group.html', '.title'],
      ['public/designsystem/preview/type-family.html', '.display'],
    ] as const) {
      const rule = findRule(
        previewRules.filter((entry) => entry.path === path),
        selector,
      ).rule;
      expect(values(rule, 'font-weight'), `${path} ${selector}`).toEqual([TITLE_WEIGHT_READ]);
      expect(values(rule, 'letter-spacing'), `${path} ${selector}`).toEqual([]);
    }
    expect(
      previewRules
        .filter((rule) => values(rule.rule, 'letter-spacing').some(isNegative))
        .map(ruleKey),
    ).toEqual(['public/designsystem/preview/type-weights.html .sp']);

    // The UI kit's titles keep the normal tracking, and its invite code keeps
    // its positive tracking.
    const kitTitles = kitRules.filter((rule) =>
      values(rule.rule, 'font-weight').some((value) => value.startsWith('var(--font-weight-title')),
    );
    expect(
      kitTitles.map((rule) => `${rule.selector} | ${values(rule.rule, 'letter-spacing').join()}`),
    ).toEqual([
      '.mq-title | ',
      '.mq-card-hdr h3 | ',
      '.mq-track .title | ',
      '.mq-setting-header h3 | ',
      '.mq-invite .code | 0.12em',
    ]);
    expect(kitRules.filter((rule) => values(rule.rule, 'letter-spacing').some(isNegative))).toEqual(
      [],
    );
  });
});
