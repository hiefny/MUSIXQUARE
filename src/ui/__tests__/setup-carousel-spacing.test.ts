import { readFile } from 'node:fs/promises';
import { parse as parseCss, type AtRule, type Node, type Root, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

const DESKTOP = '@media (min-width: 1280px) and (min-height: 720px)';
const TWO_COLUMN = '@media (min-width: 720px)';
const SLIDER_AREA = '.desktop-diagram-area #ob-slider-area';
/** The desktop sizes 9.0.850 laid the slides out with at every window height. */
const BASE_SIZES = {
  '--setup-icon': 'clamp(72px, 8vw, 100px)',
  '--setup-icon-svg': 'clamp(32px, 3.5vw, 44px)',
  '--setup-slider-w': 'clamp(320px, 60%, 560px)',
  '--setup-ob-title': 'clamp(22px, 2.2vw, 28px)',
  '--setup-ob-desc': 'clamp(13px, 1.1vw, 15px)',
  '--setup-nav-mt': 'calc(var(--setup-ob-title) * 1.5 - 16px)',
};

/** The desktop carousel tier for windows at least `height` px tall. */
const heightTier = (height: number): string => `${DESKTOP} @media (min-height: ${height}px)`;

const normalize = (text: string): string => text.replace(/\s+/gu, ' ').trim();

/** The at-rules a rule sits in, outermost first, cascade layers aside; null at the top. */
function conditionOf(node: Node): string | null {
  const conditions: string[] = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type !== 'atrule') continue;
    const atRule = parent as AtRule;
    if (atRule.name !== 'layer') conditions.unshift(`@${atRule.name} ${atRule.params}`);
  }
  return conditions.length > 0 ? conditions.join(' ') : null;
}

function declarationsOf(rule: Rule, values: Record<string, string> = {}) {
  rule.each((child) => {
    if (child.type === 'decl') values[child.prop] = normalize(child.value);
  });
  return values;
}

/** The declarations of the rules that list `selector` under `condition`. */
function declarations(root: Root, selector: string, condition: string | null) {
  const values: Record<string, string> = {};
  root.walkRules((rule) => {
    if (!rule.selectors.map(normalize).includes(selector) || conditionOf(rule) !== condition) {
      return;
    }
    declarationsOf(rule, values);
  });
  return values;
}

/** Every rule under `condition`, by selector, with its declarations. */
function rulesUnder(root: Root, condition: string) {
  const rules: Record<string, Record<string, string>> = {};
  root.walkRules((rule) => {
    if (conditionOf(rule) !== condition) return;
    const selector = normalize(rule.selector);
    rules[selector] = declarationsOf(rule, rules[selector]);
  });
  return rules;
}

describe('welcome carousel spacing', () => {
  it('keeps the phone gaps the owner chose', async () => {
    // Visible 28 / 20 / 36px from the icon circle to the title text, the title
    // to the description and the description to the dots. The line boxes add
    // the rest, and the nav row's margin collapses with the viewport's 4px.
    const css = await readFile('css/style.css', 'utf8');
    const slide = css.match(/\n {2}\.ob-slide \{([^}]*)\}/)?.[1];

    expect(slide).toBeDefined();
    expect(slide).not.toMatch(/\bgap:/);
    expect(css).toMatch(/\.ob-slide \.ob-icon-circle \{\s*margin: 0 auto 24\.5px;\s*\}/);
    expect(css).toMatch(/\.ob-slide \.ob-title \{\s*font-size: 24px;[^}]*margin-bottom: 11\.5px;/);
    expect(css).toMatch(/\.ob-slide \.ob-desc \{\s*font-size: 14px;[^}]*line-height: 1\.6;/);
    expect(css).toMatch(/\.ob-slider-viewport \{[^}]*margin: 4px 0;/);
    expect(css).toMatch(/\.ob-nav-row \{[^}]*margin-top: 31\.5px;\s*margin-bottom: 8px;/);
  });

  it('scales the same rhythm with the two-column title', async () => {
    // About 7/6, 5/6 and 3/2 of the title size, so the left panel keeps the
    // phone's proportions at every compact and desktop size.
    const css = await readFile('css/style.css', 'utf8');
    const desktop = await readFile('css/desktop.css', 'utf8');
    const desktopRules = parseCss(desktop);

    expect(css).toMatch(
      /\.desktop-diagram-area \.ob-icon-circle \{[^}]*margin-bottom: var\(--setup-ob-title\);/,
    );
    expect(css).toMatch(
      /\.desktop-diagram-area \.ob-slide \.ob-title \{\s*font-size: var\(--setup-ob-title\);\s*margin-bottom: calc\(var\(--setup-ob-title\) \* 0\.54\);/,
    );
    expect(css).toMatch(/\.desktop-diagram-area \.ob-slide \.ob-desc \{[^}]*line-height: 1\.5;/);
    expect(css).toMatch(
      /\.desktop-diagram-area \.ob-nav-row \{\s*margin-top: var\(--setup-nav-mt\);/,
    );
    // The compact layout hides the arrows; on desktop the 22px arrows center
    // the dots 7px lower.
    expect(css).toMatch(/--setup-nav-mt: calc\(var\(--setup-ob-title\) \* 1\.5 - 8px\);/);
    expect(css).toMatch(/--setup-nav-arrow: none;/);
    expect(desktop).toMatch(/--setup-nav-mt: calc\(var\(--setup-ob-title\) \* 1\.5 - 16px\);/);
    expect(desktop).toMatch(/--setup-nav-arrow: flex;/);
    expect(declarations(desktopRules, '.ob-nav-arrow', DESKTOP)).toEqual({
      width: '22px',
      height: '22px',
    });
    expect(`${css}\n${desktop}`).not.toContain('--setup-ob-title-mb');
  });

  it.each([
    { height: 750, scale: '1.1' },
    { height: 900, scale: '1.2' },
  ])(
    'scales the whole carousel by $scale in the $height px tier, as 9.0.850 did',
    async ({ height, scale }) => {
      // A transform moves no line break, so the slides keep the base tier's
      // sizes, padding and font optical size, and translated text wraps as it
      // does below 750px at the same width. Any size of the tier's own, even an
      // exact multiple of a base size, wraps some translations differently.
      const desktopRules = parseCss(await readFile('css/desktop.css', 'utf8'));

      expect(rulesUnder(desktopRules, heightTier(height))).toEqual({
        [SLIDER_AREA]: { transform: `scale(${scale})` },
      });
      expect(declarations(desktopRules, SLIDER_AREA, DESKTOP)).toEqual({
        transform: 'scale(1)',
        'transform-origin': 'center center',
      });
      expect(declarations(desktopRules, '#setup-overlay', DESKTOP)).toMatchObject(BASE_SIZES);
    },
  );

  it('lets a slide text take its whole column on a narrow window but no more', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const rules = parseCss(css);
    // The two paddings around the text, on both sides.
    expect(css).toMatch(/--setup-diagram-pad: clamp\([^)]*\) 24px;/);
    expect(css).toMatch(/\n {2}\.ob-desc \{[^}]*padding: 0 16px;/);
    expect(
      declarations(rules, '.desktop-diagram-area .ob-slider-viewport', TWO_COLUMN),
    ).toMatchObject({
      width: 'var(--setup-slider-w)',
      'max-width': `calc(100% + ${2 * (24 + 16)}px)`,
    });
  });

  it('gives a slide text the whole step on every phone and no word a line of its own', async () => {
    const rules = parseCss(await readFile('css/style.css', 'utf8'));
    for (const area of ['#setup-welcome-area', '#setup-auto-join-area']) {
      expect(
        declarations(rules, `${area} .ob-slide .ob-desc`, '@media (max-width: 719.98px)'),
      ).toEqual({ 'padding-inline': '0' });
    }
    // Not in Safari, where it splits lines that fit.
    expect(declarations(rules, '.ob-slide .ob-desc', null)).not.toHaveProperty('text-wrap');
    expect(
      declarations(rules, '.ob-slide .ob-desc', '@supports (word-break: auto-phrase)'),
    ).toEqual({ 'text-wrap': 'pretty' });
  });

  it('sizes the dots as 9.0.850 did, with no tier sizes of their own', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const desktop = await readFile('css/desktop.css', 'utf8');
    const styleRules = parseCss(css);

    expect(declarations(styleRules, '.desktop-diagram-area .ob-dot', TWO_COLUMN)).toEqual({
      width: '8px',
      height: '8px',
    });
    expect(declarations(styleRules, '.desktop-diagram-area .ob-dot.active', TWO_COLUMN)).toEqual({
      width: '24px',
    });
    expect(`${css}\n${desktop}`).not.toMatch(/--setup-dot\b/u);
  });

  it('takes presses around each dot without reaching its neighbours', async () => {
    // Short laptop windows hide the arrows, so a mouse has only the dots.
    const styleRules = parseCss(await readFile('css/style.css', 'utf8'));

    expect(declarations(styleRules, '.ob-dots', null)).toMatchObject({ gap: '8px' });
    expect(declarations(styleRules, '.ob-dot', null)).toMatchObject({ position: 'relative' });
    expect(declarations(styleRules, '.ob-dot::before', null)).toEqual({
      content: "''",
      position: 'absolute',
      inset: '-12px -4px -8px',
    });
  });

  it('optically centers the carousel chevrons symmetrically for LTR and RTL', async () => {
    const html = await readFile('index.html', 'utf8');
    const rtl = parseCss(await readFile('css/rtl.css', 'utf8'));

    expect(html).toMatch(/id="ob-prev"[\s\S]*?d="M14\.25 6l-6 6 6 6"/u);
    expect(html).toMatch(/id="ob-next"[\s\S]*?d="M9\.75 6l6 6-6 6"/u);
    // In RTL the previous arrow sits on the right. Mirrored across its 24-unit
    // box (24 - 14.25 = 9.75) it draws as the next arrow does, so both arrows
    // point outward with their nudge outward.
    expect(declarations(rtl, "html[dir='rtl'] .ob-nav-arrow svg", null)).toEqual({
      transform: 'scaleX(-1)',
    });
  });

  it('keeps the icon circle as faint in dark as in light', async () => {
    // The circle only evens out the icons' optical size. More contrast keeps
    // the stronger surface-2 circle.
    const css = await readFile('css/style.css', 'utf8');

    expect(css).toMatch(/\n {2}\.ob-icon-circle \{[^}]*background: var\(--ob-icon-circle-bg\);/);
    expect(css).toMatch(/:root \{[^}]*--ob-icon-circle-bg: var\(--surface-1\);/);
    expect(css).toMatch(
      /html\[data-theme='light'\] \{[^}]*--ob-icon-circle-bg: var\(--surface-2\);/,
    );
    expect(css).toMatch(
      /html\[data-contrast='more'\] \{[^}]*--ob-icon-circle-bg: var\(--surface-2\);/,
    );
    expect(css).toMatch(
      /@media \(prefers-contrast: more\) \{\s*html:not\(\[data-contrast='normal'\]\) \{[^}]*--ob-icon-circle-bg: var\(--surface-2\);/,
    );
  });
});
