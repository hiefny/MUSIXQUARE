/**
 * @vitest-environment jsdom
 */
import { readFile } from 'node:fs/promises';
import { parse as parseCss, type AtRule, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';
import { COMPACT_LAYOUT_QUERY } from '../../core/layout-breakpoints.ts';

// Owner decision (2026-12-08): with more contrast, from the app's setting or
// the OS preference, and in forced colors, the header progress fill keeps its
// faint wash (0.15) and adds a solid 4px bar that grows with the same
// progress. The default light and dark palettes keep the faint wash alone.
// Both marks lie inside the fill that src/ui/toast.ts scales, so no script,
// timer or observer draws them, and right-to-left grows them from the fill's
// right edge. The bar runs along the header's bottom edge, below the status;
// the compact sidebar runs it under the status rail, between the status and
// the navigation, while the navigation's first tab starts more than 8px below
// it, and at the rail's top where a short window, or a top safe area, brings
// the centred navigation closer. The sliver, whose icon row takes the rail's
// place, runs it at the rail's top.
//
// The fill itself is the same in every palette: a box with no colour of its
// own, opaque while loading, whose ::before draws the wash. A palette only
// switches the bar on. A palette that changed the fill's own opacity would
// start its 0.4s fade whenever contrast changed during a load, flashing the
// fill at full strength for a moment.
//
// The rules are read the way the browser applies them: every rule of the
// app's stylesheets that styles the fill or its ::before and ::after, in each
// palette, layout and direction below, by cascade layer, specificity and
// source order. A rule in an at-rule this resolver cannot evaluate fails the
// test instead of being skipped.

const SHEETS = ['style', 'desktop', 'rtl', 'playback-actions'] as const;
const FILL_SELECTOR = /[.#]header-progress-bg(?![\w-])/u;

type Specificity = [number, number, number];
type Pseudo = '' | '::before' | '::after';

interface FillRule {
  /** One selector of the rule, whitespace normalized. */
  selector: string;
  /** The selector without its pseudo-element: what the fill itself must match. */
  element: string;
  pseudo: Pseudo;
  /** The @media queries around the rule, outermost first. */
  media: string[];
  /** Index in the layer order statement; unlayered rules come after every layer. */
  layer: number;
  specificity: Specificity;
  order: number;
  declarations: Map<string, string>;
}

const compareSpecificity = (first: Specificity, second: Specificity): number =>
  first[0] - second[0] || first[1] - second[1] || first[2] - second[2];

/** Split a selector or query list at its top-level commas. */
function splitTopLevel(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < list.length; index += 1) {
    const character = list[index];
    if (character === '(' || character === '[') depth += 1;
    if (character === ')' || character === ']') depth -= 1;
    if (character === ',' && depth === 0) {
      parts.push(list.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(list.slice(start).trim());
  return parts.filter(Boolean);
}

/**
 * Selectors Level 4 specificity, enough for the fill's selectors: :not() and
 * :is() count their most specific argument, :where() counts nothing, and a
 * pseudo-element counts as a type.
 */
function specificity(selector: string): Specificity {
  const result: Specificity = [0, 0, 0];
  let rest = selector.replace(
    /:(not|is|where)\(((?:[^()]|\([^()]*\))*)\)/gu,
    (_match, name: string, args: string) => {
      if (name !== 'where') {
        const best = splitTopLevel(args)
          .map(specificity)
          .reduce((top, next) => (compareSpecificity(next, top) > 0 ? next : top), [0, 0, 0]);
        result[0] += best[0];
        result[1] += best[1];
        result[2] += best[2];
      }
      return ' ';
    },
  );
  const take = (pattern: RegExp, slot: 0 | 1 | 2): void => {
    rest = rest.replace(pattern, () => {
      result[slot] += 1;
      return ' ';
    });
  };
  take(/\[[^\]]*\]/gu, 1);
  take(/::[\w-]+/gu, 2);
  take(/#[\w-]+/gu, 0);
  take(/\.[\w-]+/gu, 1);
  take(/:[\w-]+/gu, 1);
  take(/[a-z][\w-]*/giu, 2);
  return result;
}

interface Scene {
  width: number;
  height: number;
  /** The html data-contrast attribute: the app's setting, absent on auto. */
  contrast: 'more' | 'normal' | null;
  prefersMore: boolean;
  forcedColors: boolean;
  theme: 'dark' | 'light';
  dir: 'ltr' | 'rtl';
  loading: boolean;
  keyboardOpen: boolean;
}

function mediaFeature(feature: string, scene: Scene): boolean {
  const match = /^\(\s*([\w-]+)\s*:\s*([^)]+?)\s*\)$/u.exec(feature);
  if (!match) throw new Error(`the resolver cannot evaluate the media feature ${feature}`);
  const [, name, value] = match as unknown as [string, string, string];
  const pixels = (): number => {
    const length = /^(\d+(?:\.\d+)?)px$/u.exec(value);
    if (!length) throw new Error(`the resolver cannot evaluate the length in ${feature}`);
    return Number(length[1]);
  };
  const keyword = (on: string, off: string, state: boolean): boolean => {
    if (value === on) return state;
    if (value === off) return !state;
    throw new Error(`the resolver cannot evaluate ${feature}`);
  };
  switch (name) {
    case 'min-width':
      return scene.width >= pixels();
    case 'max-width':
      return scene.width <= pixels();
    case 'min-height':
      return scene.height >= pixels();
    case 'max-height':
      return scene.height <= pixels();
    case 'prefers-contrast':
      return keyword('more', 'no-preference', scene.prefersMore);
    case 'forced-colors':
      return keyword('active', 'none', scene.forcedColors);
    default:
      throw new Error(`the resolver cannot evaluate the media feature ${feature}`);
  }
}

/** Whether a media query list matches the scene. */
function mediaMatches(queries: string, scene: Scene): boolean {
  return splitTopLevel(queries).some((query) =>
    query
      .split(/\s+and\s+/u)
      .map((term) => term.trim())
      .every((term) => mediaFeature(term, scene)),
  );
}

let fillRulesRead: Promise<FillRule[]> | null = null;

/** Every rule of the app's stylesheets that styles the fill or its marks, one per selector. */
function fillRules(): Promise<FillRule[]> {
  fillRulesRead ??= (async () => {
    const rules: FillRule[] = [];
    let order: string[] = [];
    for (const [sheetIndex, name] of SHEETS.entries()) {
      const root = parseCss(await readFile(`css/${name}.css`, 'utf8'));
      if (sheetIndex === 0) {
        root.walkAtRules('layer', (atRule) => {
          if (!atRule.nodes && order.length === 0) {
            order = atRule.params.split(',').map((layer) => layer.trim());
          }
        });
        expect(order.length).toBeGreaterThan(0);
      }
      root.walkRules((rule: Rule) => {
        const selectors = rule.selectors
          .map((selector) => selector.replace(/\s+/gu, ' ').trim())
          .filter((selector) => FILL_SELECTOR.test(selector));
        if (selectors.length === 0) return;
        let layerName: string | null = null;
        const media: string[] = [];
        for (let parent = rule.parent; parent && parent.type !== 'root'; parent = parent.parent) {
          const atRule = parent as AtRule;
          if (parent.type !== 'atrule') {
            throw new Error(`the resolver does not read nested rules: ${rule.selector}`);
          } else if (atRule.name === 'layer') {
            layerName = atRule.params;
          } else if (atRule.name === 'media') {
            media.unshift(atRule.params);
          } else {
            throw new Error(`the resolver cannot evaluate @${atRule.name} around ${rule.selector}`);
          }
        }
        const layer = layerName === null ? order.length : order.indexOf(layerName);
        if (layer < 0) throw new Error(`layer ${layerName} is not in the order statement`);
        const declarations = new Map<string, string>();
        rule.walkDecls((declaration) => {
          // The resolver reads each property on its own, so the fill's rules
          // write longhands and no importance.
          expect(Boolean(declaration.important), `${rule.selector} ${declaration.prop}`).toBe(
            false,
          );
          expect(['background', 'inset', 'all'], rule.selector).not.toContain(declaration.prop);
          declarations.set(declaration.prop, declaration.value);
        });
        for (const selector of selectors) {
          const pseudo = /::(?:before|after)$/u.exec(selector)?.[0] ?? '';
          const element = selector.slice(0, selector.length - pseudo.length);
          expect(element, selector).not.toContain('::');
          rules.push({
            selector,
            element,
            pseudo: pseudo as Pseudo,
            media,
            layer,
            specificity: specificity(selector),
            order: sheetIndex * 10_000_000 + (rule.source?.start?.offset ?? 0),
            declarations,
          });
        }
      });
    }
    return rules;
  })();
  return fillRulesRead;
}

/** The fill in a document set up for the scene. */
function sceneFill(scene: Scene): Element {
  const doc = document.implementation.createHTMLDocument('');
  const html = doc.documentElement;
  html.setAttribute('lang', 'en');
  html.setAttribute('dir', scene.dir);
  html.setAttribute('data-theme', scene.theme);
  if (scene.contrast) html.setAttribute('data-contrast', scene.contrast);
  if (scene.keyboardOpen) html.classList.add('keyboard-open');
  doc.body.innerHTML = `
    <header id="main-header"${scene.loading ? ' class="loading"' : ''}>
      <div class="header-progress-bg" id="header-progress-bg"></div>
      <div class="header-progress" id="header-progress"></div>
    </header>`;
  return doc.getElementById('header-progress-bg')!;
}

/** Whether the first rule wins the cascade over the second: layer, specificity, then order. */
const beats = (first: FillRule, second: FillRule): boolean =>
  (first.layer - second.layer ||
    compareSpecificity(first.specificity, second.specificity) ||
    first.order - second.order) > 0;

/** The declared value that wins for each property of the fill or one of its marks. */
async function resolveFill(scene: Scene, pseudo: Pseudo): Promise<Record<string, string>> {
  const fill = sceneFill(scene);
  const winners = new Map<string, FillRule>();
  for (const rule of await fillRules()) {
    if (rule.pseudo !== pseudo) continue;
    if (!rule.media.every((query) => mediaMatches(query, scene))) continue;
    if (!fill.matches(rule.element)) continue;
    for (const property of rule.declarations.keys()) {
      const current = winners.get(property);
      if (!current || beats(rule, current)) winners.set(property, rule);
    }
  }
  return Object.fromEntries(
    [...winners].map(([property, rule]) => [property, rule.declarations.get(property)!]),
  );
}

/**
 * The fill while loading, in every palette: the full-width box that
 * src/ui/toast.ts scales, with no colour of its own, opaque so that its marks
 * keep their own strength, and fading in and out over 0.4s.
 */
const LOADING_FILL: Readonly<Record<string, string>> = {
  position: 'absolute',
  top: '0',
  left: '0',
  bottom: '0',
  width: '100%',
  opacity: '1',
  'z-index': '1',
  transform: 'scaleX(0)',
  'transform-origin': 'left center',
  'will-change': 'transform',
  transition: 'opacity 0.4s ease',
  'pointer-events': 'none',
};

/** The faint wash, the fill's ::before in every palette: the primary colour at 0.15. */
const WASH: Readonly<Record<string, string>> = {
  content: "''",
  position: 'absolute',
  top: '0',
  right: '0',
  bottom: '0',
  left: '0',
  'background-color': 'var(--primary)',
  opacity: '0.15',
};

/**
 * Where the bar runs. In the compact sidebar it runs under the status rail
 * while the navigation's first tab starts more than 8px below it, and at the
 * rail's top where the centred navigation rises closer: 'beside the labelled
 * tabs' and 'beside the icon row' are that switch, read against each
 * navigation's own centre.
 */
type BarPlace =
  | 'bottom edge'
  | 'beside the labelled tabs'
  | 'beside the icon row'
  | 'under the status rail'
  | 'top of the sliver';

interface Layout {
  name: string;
  width: number;
  height: number;
  keyboardOpen?: boolean;
  bar: BarPlace;
}

const LAYOUTS: readonly Layout[] = [
  { name: 'phone portrait', width: 390, height: 844, bar: 'bottom edge' },
  // Below 720px wide a landscape phone keeps the portrait header.
  { name: 'small phone landscape', width: 667, height: 375, bar: 'bottom edge' },
  { name: 'desktop', width: 1440, height: 900, bar: 'bottom edge' },
  // The short desktop header covers only the Play column.
  { name: 'short desktop', width: 1366, height: 768, bar: 'bottom edge' },
  { name: 'phone landscape sidebar', width: 844, height: 390, bar: 'beside the labelled tabs' },
  // Just above the icon row's step, where the labelled tabs reach the rail.
  {
    name: 'short sidebar with labelled tabs',
    width: 844,
    height: 362,
    bar: 'beside the labelled tabs',
  },
  {
    name: 'sidebar under a browser toolbar',
    width: 844,
    height: 342,
    bar: 'beside the icon row',
  },
  // Just above the sliver, where the icon row reaches the rail.
  { name: 'short sidebar with the icon row', width: 844, height: 184, bar: 'beside the icon row' },
  { name: 'tablet portrait sidebar', width: 768, height: 1024, bar: 'beside the labelled tabs' },
  { name: 'short wide window sidebar', width: 1440, height: 700, bar: 'beside the labelled tabs' },
  // The sliver hides the wordmark and the status, and centres the icon row
  // where the rail was, so the bar moves to the rail's top, clear of the icons.
  { name: 'landscape sliver', width: 750, height: 180, bar: 'top of the sliver' },
  // The soft keyboard keeps the rail and hides the navigation, so the bar
  // stays under the rail.
  {
    name: 'landscape sliver with the keyboard open',
    width: 750,
    height: 180,
    keyboardOpen: true,
    bar: 'under the status rail',
  },
];

interface Palette {
  name: string;
  contrast: Scene['contrast'];
  prefersMore: boolean;
  forcedColors: boolean;
  /** The bar's colour, or null where the fill stays today's plain wash. */
  bar: string | null;
}

const PALETTES: readonly Palette[] = [
  { name: 'default', contrast: null, prefersMore: false, forcedColors: false, bar: null },
  {
    name: 'app contrast off under the OS preference',
    contrast: 'normal',
    prefersMore: true,
    forcedColors: false,
    bar: null,
  },
  {
    name: 'app more contrast',
    contrast: 'more',
    prefersMore: false,
    forcedColors: false,
    bar: 'var(--primary)',
  },
  {
    name: 'OS more contrast',
    contrast: null,
    prefersMore: true,
    forcedColors: false,
    bar: 'var(--primary)',
  },
  {
    name: 'forced colors',
    contrast: null,
    prefersMore: false,
    forcedColors: true,
    bar: 'Highlight',
  },
  {
    name: 'forced colors with app contrast off',
    contrast: 'normal',
    prefersMore: false,
    forcedColors: true,
    bar: 'Highlight',
  },
  {
    name: 'forced colors with more contrast',
    contrast: 'more',
    prefersMore: true,
    forcedColors: true,
    bar: 'Highlight',
  },
];

function scene(layout: Layout, palette: Palette, overrides: Partial<Scene> = {}): Scene {
  return {
    width: layout.width,
    height: layout.height,
    contrast: palette.contrast,
    prefersMore: palette.prefersMore,
    forcedColors: palette.forcedColors,
    theme: 'dark',
    dir: 'ltr',
    loading: true,
    keyboardOpen: layout.keyboardOpen ?? false,
    ...overrides,
  };
}

/** The bottom of the compact sidebar's status rail, below the safe top. */
async function statusRailBottom(): Promise<number> {
  const rails: string[] = [];
  parseCss(await readFile('css/style.css', 'utf8')).walkAtRules('media', (media) => {
    if (media.params !== COMPACT_LAYOUT_QUERY) return;
    media.each((node) => {
      if (node.type === 'rule' && node.selector === '.header-loading-text')
        rails.push(node.toString());
    });
  });
  expect(rails).toHaveLength(1);
  const top = /(?<![\w-])top:\s*(\d+)px;/u.exec(rails[0]!)?.[1];
  const height = /(?<![\w-])height:\s*(\d+)px;/u.exec(rails[0]!)?.[1];
  expect(top).toBeDefined();
  expect(height).toBeDefined();
  return Number(top) + Number(height);
}

/** A declared value with its whitespace collapsed, and none just inside parentheses. */
const normalized = (value: string): string =>
  value.replace(/\s+/gu, ' ').replace(/\(\s/gu, '(').replace(/\s\)/gu, ')').trim();

const normalizedAll = (declarations: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(declarations).map(([property, value]) => [property, normalized(value)]),
  );

/**
 * The compact sidebar navigation's centre, inside its calc(), in the labelled
 * branch and in the icon row's (max-height: 360px) branch: the top that
 * .bottom-nav takes there before moving up by half its own height.
 */
async function navigationCentres(): Promise<{ labelled: string; iconRow: string }> {
  const labelled: string[] = [];
  const iconRow: string[] = [];
  parseCss(await readFile('css/style.css', 'utf8')).walkAtRules('media', (media) => {
    const outer = media.parent?.type === 'atrule' ? (media.parent as AtRule).params : null;
    const branch =
      media.params === COMPACT_LAYOUT_QUERY
        ? { selector: '.bottom-nav', tops: labelled }
        : media.params === '(max-height: 360px)' && outer === COMPACT_LAYOUT_QUERY
          ? { selector: 'html:not(.keyboard-open) .bottom-nav', tops: iconRow }
          : null;
    if (!branch) return;
    media.each((node) => {
      if (node.type !== 'rule' || node.selector !== branch.selector) return;
      node.walkDecls('top', (declaration) => {
        branch.tops.push(normalized(declaration.value));
      });
    });
  });
  expect(labelled).toHaveLength(1);
  expect(iconRow).toHaveLength(1);
  const inside = (top: string): string => {
    expect(top).toMatch(/^calc\(.+\)$/u);
    return top.slice('calc('.length, -1);
  };
  return { labelled: inside(labelled[0]!), iconRow: inside(iconRow[0]!) };
}

/**
 * Half the height of the compact sidebar's tabs, how far the first tab
 * starts above the navigation's centre: the labelled tabs stack, the icon
 * row is one tab high. A tab is the .nav-item's minimum height, which is
 * more than the compact buttons' own height, and the navigation's padding
 * is the same above and below.
 */
async function halfTabHeights(): Promise<{ labelled: number; iconRow: number }> {
  const markup = new DOMParser().parseFromString(await readFile('index.html', 'utf8'), 'text/html');
  const tabs = markup.querySelectorAll('.bottom-nav > .nav-item').length;
  expect(tabs).toBe(5);
  const css = await readFile('css/style.css', 'utf8');
  const minHeight = /\.nav-item\s*\{[^}]*min-height:\s*(\d+)px;/u.exec(css)?.[1];
  const buttonHeight = /\.bottom-nav button\s*\{[^}]*(?<![\w-])height:\s*(\d+)px;/u.exec(css)?.[1];
  expect(minHeight).toBeDefined();
  expect(Number(buttonHeight)).toBeLessThan(Number(minHeight));
  return { labelled: (tabs * Number(minHeight)) / 2, iconRow: Number(minHeight) / 2 };
}

describe('header progress fill in more contrast and forced colors', () => {
  it('resolves selectors and media the way the browser does', async () => {
    expect(specificity('.header-progress-bg')).toEqual([0, 1, 0]);
    expect(specificity('.header-progress-bg::after')).toEqual([0, 1, 1]);
    expect(
      specificity("html:not([data-contrast='normal']) header.loading .header-progress-bg"),
    ).toEqual([0, 3, 2]);
    expect(specificity("html[dir='rtl'] .header-progress-bg")).toEqual([0, 2, 1]);
    expect(specificity(':where(html) .header-progress-bg::before')).toEqual([0, 1, 1]);
    const phone = scene(LAYOUTS[0]!, PALETTES[0]!);
    const sidebar = scene(LAYOUTS[4]!, PALETTES[0]!);
    expect(mediaMatches(COMPACT_LAYOUT_QUERY, phone)).toBe(false);
    expect(mediaMatches(COMPACT_LAYOUT_QUERY, sidebar)).toBe(true);
    expect(mediaMatches(COMPACT_LAYOUT_QUERY, { ...phone, width: 1440, height: 700 })).toBe(true);
    expect(() => mediaMatches('(hover: hover)', phone)).toThrow(/cannot evaluate/u);
    // The rules it reads include the fill, its loading state and its
    // right-to-left origin.
    const selectors = (await fillRules()).map(({ selector }) => selector);
    expect(selectors).toContain('.header-progress-bg');
    expect(selectors).toContain('header.loading .header-progress-bg');
    expect(selectors).toContain("html[dir='rtl'] .header-progress-bg");
  });

  it('draws only the faint wash in the default palettes', async () => {
    for (const palette of PALETTES.filter(({ bar }) => bar === null)) {
      for (const layout of LAYOUTS) {
        for (const theme of ['dark', 'light'] as const) {
          for (const dir of ['ltr', 'rtl'] as const) {
            const at = scene(layout, palette, { theme, dir });
            const label = `${palette.name}, ${layout.name}, ${theme}, ${dir}`;
            expect(await resolveFill(at, ''), label).toEqual({
              ...LOADING_FILL,
              'transform-origin': dir === 'rtl' ? 'right center' : 'left center',
            });
            // The wash at 0.15 in an opaque fill paints what the fill itself
            // painted at 0.15 before the bar, and the bar has no content.
            expect(await resolveFill(at, '::before'), label).toEqual(WASH);
            expect((await resolveFill(at, '::after')).content, label).toBeUndefined();
          }
        }
      }
    }
  });

  it('keeps the fill itself the same in every palette, so a palette change during a load starts no fade', async () => {
    for (const layout of LAYOUTS) {
      for (const theme of ['dark', 'light'] as const) {
        for (const dir of ['ltr', 'rtl'] as const) {
          for (const loading of [true, false]) {
            const [first, ...others] = PALETTES;
            const expected = await resolveFill(scene(layout, first!, { theme, dir, loading }), '');
            const wash = await resolveFill(
              scene(layout, first!, { theme, dir, loading }),
              '::before',
            );
            expect(expected.opacity, `${layout.name}, loading ${loading}`).toBe(
              loading ? '1' : '0',
            );
            for (const palette of others) {
              const at = scene(layout, palette, { theme, dir, loading });
              const label = `${palette.name} against ${first!.name}, ${layout.name}, ${theme}, ${dir}, loading ${loading}`;
              // Its opacity, which the 0.4s fade animates, and every other
              // declaration of its own.
              expect(await resolveFill(at, ''), label).toEqual(expected);
              // The wash's own declarations too; only --primary differs.
              expect(await resolveFill(at, '::before'), label).toEqual(wash);
            }
          }
        }
      }
    }
  });

  it('draws the faint wash and a solid 4px bar inside the scaled fill in more contrast and forced colors', async () => {
    const railBottom = await statusRailBottom();
    // The status rail is 54px from 10px below the safe top.
    expect(railBottom).toBe(64);
    // In the compact sidebar the bar runs under the rail only while the
    // first tab starts more than 8px below the bar, beyond a focus ring (4px
    // above a tab, 5px in forced colors), and at the rail's top otherwise.
    // --nav-room-below-bar is how far the first tab starts below that line:
    // the navigation's own centre, less half its tabs' height, less the
    // rail, the 4px bar and the 8px. The large factor makes the clamp the
    // switch: 64px from a thousandth of a pixel of room up, 0 where there is
    // none.
    const centres = await navigationCentres();
    const halfTabs = await halfTabHeights();
    expect(halfTabs).toEqual({ labelled: 110, iconRow: 22 });
    const room = (centre: string, half: number): string =>
      `calc(${centre} - ${half}px - (var(--safe-top) + ${railBottom}px + 4px + 8px))`;
    const toggle = `calc(var(--safe-top) + clamp(0px, var(--nav-room-below-bar) * 100000, ${railBottom}px))`;
    const barEdge: Record<BarPlace, Record<string, string>> = {
      'bottom edge': { bottom: '0' },
      'beside the labelled tabs': {
        top: toggle,
        bottom: 'auto',
        '--nav-room-below-bar': room(centres.labelled, halfTabs.labelled),
      },
      'beside the icon row': {
        top: toggle,
        bottom: 'auto',
        '--nav-room-below-bar': room(centres.iconRow, halfTabs.iconRow),
      },
      'under the status rail': { top: `calc(var(--safe-top) + ${railBottom}px)`, bottom: 'auto' },
      // The icon row's room is declared there too, but the sliver's own top wins.
      'top of the sliver': {
        top: 'var(--safe-top)',
        bottom: 'auto',
        '--nav-room-below-bar': room(centres.iconRow, halfTabs.iconRow),
      },
    };
    for (const palette of PALETTES.filter(({ bar }) => bar !== null)) {
      for (const layout of LAYOUTS) {
        for (const theme of ['dark', 'light'] as const) {
          for (const dir of ['ltr', 'rtl'] as const) {
            const at = scene(layout, palette, { theme, dir });
            const label = `${palette.name}, ${layout.name}, ${theme}, ${dir}`;
            // The fill keeps its box, scale and fade, with no colour of its
            // own, and while loading it is opaque so the bar is solid.
            expect(await resolveFill(at, ''), label).toEqual({
              ...LOADING_FILL,
              'transform-origin': dir === 'rtl' ? 'right center' : 'left center',
            });
            // The wash: the primary colour at 0.15 over the fill's whole box.
            expect(await resolveFill(at, '::before'), label).toEqual(WASH);
            // The bar: 4px, solid, across the fill's whole width, so it is
            // as wide as the fill is scaled, from the same origin.
            expect(normalizedAll(await resolveFill(at, '::after')), label).toEqual({
              content: "''",
              position: 'absolute',
              right: '0',
              left: '0',
              height: '4px',
              'background-color': palette.bar,
              ...barEdge[layout.bar],
            });
          }
        }
      }
    }
  });

  it('fades both marks with the fill when loading ends', async () => {
    for (const palette of PALETTES) {
      for (const layout of LAYOUTS) {
        const at = scene(layout, palette, { loading: false });
        const label = `${palette.name}, ${layout.name}`;
        const fill = await resolveFill(at, '');
        // The fill fades out over the same 0.4s from opaque to clear, and its
        // marks stay drawn inside it until it has: the wash in every palette,
        // the bar where the palette draws one.
        expect(fill.opacity, label).toBe('0');
        expect(fill.transition, label).toBe('opacity 0.4s ease');
        expect((await resolveFill(at, '::before')).content, label).toBe("''");
        expect((await resolveFill(at, '::after')).content, label).toBe(
          palette.bar === null ? undefined : "''",
        );
      }
    }
  });

  it('leaves the marks no transform, size or stacking of their own', async () => {
    const markRules = (await fillRules()).filter(({ pseudo }) => pseudo !== '');
    expect(markRules.length).toBeGreaterThan(0);
    for (const rule of markRules) {
      // The fill's scale and origin alone set their width and where they
      // grow from, and they stay in the fill's own layer.
      for (const property of [
        'transform',
        'translate',
        'scale',
        'rotate',
        'transform-origin',
        'width',
        'z-index',
      ]) {
        expect(rule.declarations.has(property), `${rule.selector} ${property}`).toBe(false);
      }
      // Absolute in the fill, never fixed or sticky to the viewport.
      expect([undefined, 'absolute'], rule.selector).toContain(rule.declarations.get('position'));
    }
  });
});
