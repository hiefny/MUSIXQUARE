import { readFile } from 'node:fs/promises';
import { parse as parseCss, type AtRule, type Node, type Root } from 'postcss';
import { describe, expect, it } from 'vitest';

const DESKTOP = '@media (min-width: 1280px) and (min-height: 720px)';
const SLIDER_AREA = '.desktop-diagram-area #ob-slider-area';

/** The desktop carousel tier for windows at least `height` px tall. */
const heightTier = (height: number): string => `@media (min-height: ${height}px)`;

/** The at-rule a rule sits in, cascade layers aside; null at the top. */
function conditionOf(node: Node): string | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type !== 'atrule') continue;
    const atRule = parent as AtRule;
    if (atRule.name !== 'layer') return `@${atRule.name} ${atRule.params}`;
  }
  return null;
}

/** The declarations of the rules that list `selector` under `condition`. */
function declarations(root: Root, selector: string, condition: string | null) {
  const values: Record<string, string> = {};
  root.walkRules((rule) => {
    const selectors = rule.selectors.map((entry) => entry.replace(/\s+/gu, ' ').trim());
    if (!selectors.includes(selector) || conditionOf(rule) !== condition) return;
    rule.each((child) => {
      if (child.type === 'decl') values[child.prop] = child.value.replace(/\s+/gu, ' ').trim();
    });
  });
  return values;
}

/** The arguments of a clamp() size as [number, unit] pairs, times `scale`. */
function clampArguments(value: string | undefined, scale = 1): [number, string][] {
  const parts = /^clamp\((.*)\)$/u.exec(value ?? '')?.[1]?.split(',') ?? [];
  return parts.map((part) => {
    const [, number = 'NaN', unit = ''] = /^\s*([\d.]+)([a-z%]+)\s*$/u.exec(part) ?? [];
    return [Number((Number(number) * scale).toFixed(4)), unit];
  });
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
    expect(desktop).not.toMatch(
      /\.desktop-diagram-area #ob-slider-area\s*\{[^}]*transform:\s*scale\(/u,
    );
    // Each taller tier sizes its arrows inside its own block, so they stay
    // 22px below 750px.
    expect(
      declarations(desktopRules, '.desktop-diagram-area .ob-nav-arrow', heightTier(750)),
    ).toEqual({ width: '24px', height: '24px' });
    expect(
      declarations(desktopRules, '.desktop-diagram-area .ob-nav-arrow', heightTier(900)),
    ).toEqual({ width: '26px', height: '26px' });
    expect(`${css}\n${desktop}`).not.toContain('--setup-ob-title-mb');
  });

  it.each([
    { height: 750, scale: 1.1 },
    { height: 900, scale: 1.2 },
  ])(
    'sizes the text and icon glyph exactly $scale times the base in the $height px tier',
    async ({ height, scale }) => {
      // 9.0.850 scaled the whole slider area by this factor. Rounding a size,
      // such as a 17px description cap for 16.5px, moves where translated
      // descriptions wrap.
      const desktopRules = parseCss(await readFile('css/desktop.css', 'utf8'));
      const base = declarations(desktopRules, '#setup-overlay', DESKTOP);
      const tier = declarations(desktopRules, SLIDER_AREA, heightTier(height));
      const sizes = ['--setup-ob-title', '--setup-ob-desc', '--setup-icon-svg'];

      for (const size of sizes) expect(clampArguments(base[size]), size).toHaveLength(3);
      expect(Object.fromEntries(sizes.map((size) => [size, clampArguments(tier[size])]))).toEqual(
        Object.fromEntries(sizes.map((size) => [size, clampArguments(base[size], scale)])),
      );
    },
  );

  it.each([
    { height: 750, dot: '8px', activeDot: '26px', dotGap: '8px' },
    { height: 900, dot: '10px', activeDot: '28px', dotGap: '10px' },
  ])(
    'keeps the chevrons, dots and their gaps on whole pixels in the $height px tier',
    async ({ height, dot, activeDot, dotGap }) => {
      // These boxes snap to whole pixels, so the arrows and dots stay sharp and
      // evenly spaced. The rhythm test above pins the arrows themselves.
      const desktopRules = parseCss(await readFile('css/desktop.css', 'utf8'));
      const tier = heightTier(height);

      expect(declarations(desktopRules, SLIDER_AREA, tier)).toMatchObject({
        '--setup-dot': dot,
        '--setup-dot-active': activeDot,
      });
      expect(declarations(desktopRules, '.desktop-diagram-area .ob-dots', tier)).toEqual({
        gap: dotGap,
      });
      expect(declarations(desktopRules, '.desktop-diagram-area .ob-nav-row', tier)).toEqual({
        gap: '12px',
      });
      expect(declarations(desktopRules, '.desktop-diagram-area .ob-nav-arrow svg', tier)).toEqual({
        width: '16px',
        height: '16px',
      });
    },
  );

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
