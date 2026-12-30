/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse as parseCss, type AtRule, type Node, type Root, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';
import { CARD, DOCKED, SMALLEST, windowLengths, type WindowShape } from './window-lengths.ts';

// Owner decisions (2026-10-27, revised 2026-10-28): action pills keep 10px
// between their painted surfaces side by side and 12px when one sits below
// another, and every action pill is 56px tall, in dialogs, on the play tab and
// on the setup screens. A pill group's gap shorthand is therefore `12px 10px`
// (row gap, then column gap). Spacing is a recipe rather than an exported root
// token (see the design-system page's component token note), so this contract
// binds the equal values instead of a shared custom property. Change them
// together or not at all.
//
// Owner decisions (2026-12-30): a window keeps these sizes for as long as the
// screen has room for all of it. Where it has not, the window goes to the edges
// of the screen: it turns into a rectangle, and its buttons into rectangles
// that reach the bottom and both sides without a gap. From there on it gives up
// height by what is missing, down to the smallest sizes below. No rule changes
// a size at some height of the screen: that made windows jump.
const ACTION_GAP_ACROSS = '10px';
const ACTION_GAP_DOWN = '12px';
const ACTION_GAP = `${ACTION_GAP_DOWN} ${ACTION_GAP_ACROSS}`;
const PILL_HEIGHT = '56px';
// Owner decision (2026-10-28): at 360px and below dialog pills take 24px side
// padding instead of 28px; min-width stays, and the account actions keep their
// own padding.
const NARROW_DIALOG = '@media (max-width: 360px)';
const NARROW_DIALOG_PADDING = 'padding-inline: 24px';

// Role=dialog surfaces in index.html whose actions deliberately stay outside
// the shared rhythm, with the reason. The scan below fails on any other
// surface without a checked action row, and on a stale entry here. The manual
// sync panel's Reset / Done pair joined the rhythm with the adaptive action
// recipe (2026-10-27).
const OUTSIDE_RHYTHM: Readonly<Record<string, string>> = {
  'demo-overlay':
    'The tour fills the page and is a dialog only to assistive technology; ' +
    'its step buttons are part of its own player layout.',
};

// The smallest button of a window, on a screen too low for the ones above, and
// the gap between the buttons of a window at the edges of the screen.
const SMALLEST_PILL_HEIGHT = '44px';
const ATTACHED = '0px';

// Viewport conditions that may size an action row or pill away from the
// shared values, with the reason.
const CONDITIONAL_EXCEPTIONS: ReadonlyArray<{
  condition: string;
  element: string;
  declaration: string;
  reason: string;
}> = [
  {
    condition:
      '@media (min-width: 720px) and (max-width: 1279.98px), (min-width: 1280px) and (max-height: 719.98px)',
    element: '#btn-close-media-popup',
    declaration: 'height: 40px',
    reason:
      'On two-column screens the media source Close becomes a 40px icon circle ' +
      'in the header; it is no longer an action pill.',
  },
];

// The start failure and the script-off notice show when no script runs that
// could measure them. Like the windows outside the app, their pill fills a row
// that gives up height by itself.
const LONE_WINDOWS = '.bootstrap-failure, .noscript-fallback';
const LONE_WINDOW_ROWS =
  'minmax(12px, 30px) auto auto minmax(0, 12px) minmax(min-content, 56px) ' +
  'minmax(calc(12px * var(--dialog-card)), calc(30px * var(--dialog-card)))';

const read = (path: string): string => readFileSync(resolve(path), 'utf8');
const appCss = parseCss(read('css/style.css'));
const playCss = parseCss(read('css/playback-actions.css'));
// css/app.css imports these four files; together they are the app stylesheet.
const appSheets = [
  appCss,
  parseCss(read('css/desktop.css')),
  parseCss(read('css/rtl.css')),
  playCss,
];

/** The nearest conditional at-rule around a node; cascade layers apply everywhere. */
function conditionOf(node: Node): string | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type !== 'atrule') continue;
    const atRule = parent as AtRule;
    if (atRule.name !== 'layer') return `@${atRule.name} ${atRule.params}`;
  }
  return null;
}

/** The app's rules under each condition (null: every viewport), in the order of the sheets. */
const rulesUnder = new Map<string | null, Rule[]>();
for (const sheet of appSheets) {
  sheet.walkRules((rule) => {
    const condition = conditionOf(rule);
    const rules = rulesUnder.get(condition);
    if (rules) rules.push(rule);
    else rulesUnder.set(condition, [rule]);
  });
}

/** Values of `property` in rules that list `selector` itself and apply at every viewport. */
function baseValues(root: Root, selector: string, property: string): string[] {
  const values: string[] = [];
  root.walkRules((rule) => {
    if (!rule.selectors.includes(selector) || conditionOf(rule) !== null) return;
    rule.each((node) => {
      if (node.type === 'decl' && node.prop === property) values.push(node.value);
    });
  });
  return values;
}

function baseValue(root: Root, selector: string, property: string): string | undefined {
  const values = baseValues(root, selector, property);
  expect(new Set(values).size, `${selector} declares ${property} in conflicting ways`).toBe(
    values.length > 0 ? 1 : 0,
  );
  return values[0];
}

const lengths = windowLengths(appCss);
const full = (value: string): string => lengths.at(value, CARD);
/** A declaration as `appliedValues` reads it, in a window of this shape. */
const applied = (declaration: string, shape: WindowShape = CARD): string => {
  const [property, value] = declaration.split(/:\s*(.*)/su) as [string, string];
  return `${property}: ${lengths.at(value, shape)}`;
};

function appMarkup(): Document {
  return new DOMParser().parseFromString(read('index.html'), 'text/html');
}

/**
 * Every `property` value that the app stylesheet applies to `element` from
 * rules whose condition is `condition` (null: every viewport), in any cascade
 * layer and through any selector shape, including descendant overrides and
 * one-off utility classes. Rules under `:root[dir='rtl']` are checked in a
 * second right-to-left pass. Rules gated on runtime-only classes or states
 * (keyboard-open, :hover) do not match the static markup and are not seen.
 */
function appliedValues(
  element: Element,
  properties: readonly string[],
  condition: string | null = null,
): string[] {
  const root = element.ownerDocument.documentElement;
  const direction = root.getAttribute('dir');
  const values = new Set<string>();
  try {
    for (const dir of ['ltr', 'rtl']) {
      root.setAttribute('dir', dir);
      for (const rule of rulesUnder.get(condition) ?? []) {
        const declarations = rule.nodes.filter(
          (node) => node.type === 'decl' && properties.includes(node.prop),
        );
        if (declarations.length === 0) continue;
        // Pseudo-element rules style generated boxes, not the action itself.
        const matches = rule.selectors.some(
          (selector) => !selector.includes('::') && element.matches(selector),
        );
        if (!matches) continue;
        for (const node of declarations) {
          if (node.type === 'decl') values.add(`${node.prop}: ${node.value}`);
        }
      }
    }
  } finally {
    if (direction === null) root.removeAttribute('dir');
    else root.setAttribute('dir', direction);
  }
  return [...values];
}

function describeElement(element: Element): string {
  return element.id
    ? `#${element.id}`
    : `${element.tagName.toLowerCase()}.${[...element.classList].join('.')}`;
}

function pixels(value: string): number {
  const match = /^(\d+(?:\.\d+)?)px$/u.exec(value.trim());
  expect(match, `${value} is not a pixel length`).not.toBeNull();
  return Number(match![1]);
}

/** The row (down) and column (across) gaps that gap declarations set. */
function gapAxes(declarations: readonly string[]): { down: string[]; across: string[] } {
  const axes = { down: [] as string[], across: [] as string[] };
  for (const declaration of declarations) {
    const [property, value] = declaration.split(/:\s*/u) as [string, string];
    const parts = value.trim().split(/\s+/u);
    if (property === 'gap') {
      axes.down.push(parts[0]!);
      axes.across.push(parts[1] ?? parts[0]!);
    } else if (property === 'row-gap') {
      axes.down.push(value.trim());
    } else if (property === 'column-gap') {
      axes.across.push(value.trim());
    }
  }
  return axes;
}

function manualSyncPanel() {
  const overlay = appMarkup().getElementById('manual-sync-overlay')!;
  const pair = overlay.querySelector('.sync-bottom-row')!;
  return {
    pair,
    pills: [...pair.querySelectorAll(':scope > button')],
  };
}

describe('action pill rhythm contract', () => {
  it('keeps one gap between action pills in dialogs, on the play tab and on setup', () => {
    expect({
      dialogActions: full(baseValue(appCss, '.adaptive-action-group', 'gap')!),
      // The signed-out account view stacks the Google pill and Close without
      // a flex group, so the close action's top margin is that surface gap.
      signedOutClose: full(baseValue(appCss, '.account-dialog-login-close', 'margin-top')!),
      // Sync beside Media.
      playActionRow: baseValue(playCss, '.play-actions-row', '--play-action-gap'),
      // The chat preview above the Sync / Media pair.
      playSecondaryArea: baseValue(appCss, '.play-secondary-area', 'gap'),
      setupActions: baseValue(appCss, '.ob-actions', 'gap'),
      setupActionsWithBack: baseValue(appCss, '.ob-actions.horizontal-with-back', 'gap'),
    }).toEqual({
      dialogActions: ACTION_GAP,
      signedOutClose: ACTION_GAP_DOWN,
      playActionRow: ACTION_GAP_ACROSS,
      playSecondaryArea: ACTION_GAP_DOWN,
      setupActions: ACTION_GAP,
      setupActionsWithBack: ACTION_GAP,
    });
  });

  it('resolves the shared gap on every action row in the markup, utility classes included', () => {
    // A later layer or a one-off utility class on the row must not reopen a
    // different gap: every unconditional gap the row receives is the shared
    // 12px down and 10px across. The first-screen host / join stack
    // (.ob-actions.vertical, 16px) is added at runtime and stays the
    // owner-tuned exception.
    const rows = [
      ...appMarkup().querySelectorAll(':is(.adaptive-action-group, .dialog-actions, .ob-actions)'),
    ];
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const row of rows) {
      const gaps = appliedValues(row, ['gap', 'row-gap', 'column-gap']);
      expect(gaps, `${describeElement(row)} has no gap`).not.toHaveLength(0);
      const { down, across } = gapAxes(gaps.map((gap) => applied(gap)));
      expect(new Set(down), describeElement(row)).toEqual(new Set([ACTION_GAP_DOWN]));
      expect(new Set(across), describeElement(row)).toEqual(new Set([ACTION_GAP_ACROSS]));
    }
  });

  it('gives every dialog action the play-tab and setup pill height', () => {
    expect({
      playActions: baseValue(
        playCss,
        '.play-action-buttons :is(#btn-sync, #btn-media-source)',
        'min-height',
      ),
      setupPrimary: baseValue(appCss, '.btn-ob-primary', 'height'),
      setupSecondary: baseValue(appCss, '.btn-ob-secondary', 'height'),
      listRow: baseValue(appCss, ':root', '--list-row-height'),
    }).toEqual({
      playActions: PILL_HEIGHT,
      setupPrimary: PILL_HEIGHT,
      setupSecondary: PILL_HEIGHT,
      listRow: PILL_HEIGHT,
    });

    // Every unconditional height the action receives, from its own classes or
    // from a descendant rule such as `.some-dialog .dialog-primary`, is the
    // shared pill height. Setup-style rows inside dialogs count too.
    const actions = [
      ...appMarkup().querySelectorAll<HTMLElement>(
        [
          '.dialog :is(.dialog-actions, .adaptive-action-group, .account-dialog-login-actions) > :is(button, a)',
          '[role="dialog"] :is(.ob-actions, .adaptive-action-group) > :is(button, a)',
        ].join(', '),
      ),
    ];
    expect(actions.length).toBeGreaterThanOrEqual(20);
    // The manual sync panel's Reset / Done pair is checked like a dialog's.
    expect(actions.map((action) => action.id)).toEqual(
      expect.arrayContaining(['btn-auto-sync', 'btn-sync-done']),
    );
    let lonePills = 0;
    for (const action of actions) {
      const heights = appliedValues(action, ['height', 'min-height']).map((height) =>
        applied(height),
      );
      expect(heights, `${describeElement(action)} has no pill height`).not.toHaveLength(0);
      const others = heights.filter((height) => !height.endsWith(`: ${PILL_HEIGHT}`));
      if (action.closest(LONE_WINDOWS)) {
        lonePills += 1;
        expect(others, describeElement(action)).toEqual([`min-height: ${SMALLEST_PILL_HEIGHT}`]);
        const rows = appliedValues(action.closest('.dialog')!, ['grid-template-rows']);
        expect(
          rows.map((value) => value.replace(/\s+/gu, ' ')),
          describeElement(action),
        ).toEqual([`grid-template-rows: ${LONE_WINDOW_ROWS}`]);
        expect(LONE_WINDOW_ROWS).toContain(`minmax(min-content, ${PILL_HEIGHT})`);
        continue;
      }
      expect(others, describeElement(action)).toEqual([]);
    }
    expect(lonePills).toBe(2);
  });

  it('goes from the card to the edges and gives up height evenly, in every window', () => {
    // Two values drive the shape and one the height, so nothing in a window
    // jumps on its own.
    const at = (name: string) =>
      [CARD, { dockX: 0.5 }, DOCKED, SMALLEST].map((shape) => lengths.at(`var(${name})`, shape));
    expect(
      Object.fromEntries([...lengths.declared.keys()].map((name) => [name, at(name)])),
    ).toEqual({
      '--dialog-edge-gap': ['24px', '24px', '24px', '24px'],
      '--dialog-dock-x': ['0', '0.5', '1', '1'],
      '--dialog-dock-y': ['0', '0', '1', '1'],
      '--dialog-squeeze': ['0px', '0px', '0px', '100px'],
      '--dialog-dock': ['0', '0.5', '1', '1'],
      '--dialog-card': ['1', '0.5', '0', '0'],
      '--dialog-left-gap': ['24px', '12px', '0px', '0px'],
      '--dialog-right-gap': ['24px', '12px', '0px', '0px'],
      '--dialog-home-bar': ['0px', '0px', '0px', '0px'],
      '--dialog-inset': ['30px', '30px', '30px', '12px'],
      '--dialog-action-gap': ['24px', '24px', '24px', '12px'],
      '--dialog-pill': [PILL_HEIGHT, PILL_HEIGHT, PILL_HEIGHT, SMALLEST_PILL_HEIGHT],
      '--dialog-row-gap': [ACTION_GAP_DOWN, '6px', ATTACHED, ATTACHED],
      '--dialog-column-gap': [ACTION_GAP_ACROSS, '5px', ATTACHED, ATTACHED],
      '--dialog-side': ['32px', '16px', ATTACHED, ATTACHED],
      '--dialog-end': ['30px', '15px', ATTACHED, ATTACHED],
    });
    // Outside a window a length falls back to its full size.
    let fallbacks = 0;
    for (const sheet of appSheets) {
      sheet.walkDecls((declaration) => {
        for (const [, name, fallback] of declaration.value.matchAll(
          /var\((--dialog-[\w-]+),\s*([^()]*)\)/gu,
        )) {
          if (!lengths.declared.has(name!)) continue;
          fallbacks += 1;
          expect(fallback, `${declaration.prop} of ${String(declaration.parent)}`).toBe(
            full(`var(${name!})`),
          );
        }
      });
    }
    expect(fallbacks).toBeGreaterThanOrEqual(5);
    // No length grows, or drops below nothing, on the way down.
    for (const sheet of appSheets) {
      sheet.walkDecls((declaration) => {
        for (const [length, from, share] of declaration.value.matchAll(
          /calc\(([\d.]+)px - var\(--dialog-squeeze\) \* ([\d.]+)\)/gu,
        )) {
          expect(Number(from) - 100 * Number(share), length).toBeGreaterThanOrEqual(0);
        }
      });
    }
  });

  it('turns the attached buttons into rectangles that leave no gap', () => {
    const of = (selector: string, property: string) => baseValue(appCss, selector, property);
    // A pill for as long as the window is a card. The radius starts at a little
    // more than half a button, so the corners open from the first moment on.
    const corner = of('.is-docked .adaptive-action-group > :is(button, a)', 'border-radius')!;
    expect(of('.is-docked .account-dialog-login-actions > :is(button, a)', 'border-radius')).toBe(
      corner,
    );
    expect(pixels(full(corner))).toBeGreaterThan(pixels(PILL_HEIGHT) / 2);
    expect(lengths.at(corner, DOCKED)).toBe('0px');
    // Two in a row are halves; a line of the window parts Copy from Move.
    const half = '.is-even > :is(button, a):not(.adaptive-action-group-full)';
    expect(lengths.at(of(`.is-docked ${half}`, 'min-width')!, DOCKED)).toBe('50%');
    expect(of(`.is-docked .playlist-transfer-actions${half}`, 'min-width')).toBe(
      'calc((50% - 0.5px) * var(--dialog-dock))',
    );
    expect(lengths.at(of('.is-docked .playlist-transfer-actions', 'column-gap')!, DOCKED)).toBe(
      '1px',
    );
    // Buttons that stand below each other on the card do so at the edges too,
    // Copy and Move with that line between them.
    expect(of('.is-docked .is-stacked > :is(button, a)', 'flex-basis')).toBe('100%');
    const stacked = '.is-docked .playlist-transfer-actions.is-stacked';
    expect(lengths.at(of(stacked, 'row-gap')!, DOCKED)).toBe('1px');
    // A press changes the colour only, and the ring stays inside the button.
    const rows = '.is-attached :is(.adaptive-action-group, .account-dialog-login-actions)';
    expect(of(rows, '--press-scale')).toBe('1');
    const ring =
      ":where(html:not([data-keyboard-navigation='off'])) .is-attached " +
      ':is(.adaptive-action-group, .account-dialog-login-actions) > :is(button, a):focus-visible';
    let rings = 0;
    appCss.walkRules((rule) => {
      if (rule.selector.replace(/\s+/gu, ' ') !== ring) return;
      rings += 1;
      const forced = rule.parent?.toString().startsWith('@media (forced-colors: active)');
      expect(rule.nodes.map(String)).toEqual(
        forced ? ['outline-offset: -6px !important'] : ['outline-offset: -6px'],
      );
    });
    // The high-contrast mode sets its own ring, so it says so once more.
    expect(rings).toBe(2);
  });

  it('names every dialog surface whose actions stay outside the rhythm', () => {
    const checkedRows =
      ':is(.adaptive-action-group, .dialog-actions, .ob-actions, .account-dialog-login-actions)';
    const unchecked = [...appMarkup().querySelectorAll('[role="dialog"], [role="alertdialog"]')]
      .filter((surface) => surface.querySelector(checkedRows) === null)
      .map((surface) => surface.closest('[id]')?.id ?? describeElement(surface));
    expect(unchecked.sort()).toEqual(Object.keys(OUTSIDE_RHYTHM).sort());
  });

  it('attaches and compresses the buttons of both account views alike', () => {
    // The signed-in actions and the signed-out Google / Close stack share one
    // trade: no gap between attached buttons and the same smaller height, so
    // neither view keeps a gap or a full-size button on a low screen.
    const markup = appMarkup();
    const signedIn = markup.getElementById('account-dialog-actions')!;
    const signedOutClose = markup.getElementById('btn-account-login-close')!;
    const smallest = (declaration: string) => applied(declaration, SMALLEST);
    const signedInGaps = gapAxes(appliedValues(signedIn, ['gap']).map(smallest));
    expect(new Set(signedInGaps.down)).toEqual(new Set([ATTACHED]));
    expect(appliedValues(signedOutClose, ['margin-top']).map(smallest)).toEqual([
      `margin-top: ${ATTACHED}`,
    ]);

    const pills = [
      ...markup.querySelectorAll(
        ':is(#account-dialog-actions, #account-dialog-login-actions) > :is(button, a)',
      ),
    ];
    // Log out, Delete, Close; Google, Close, and Retry for the unavailable view.
    expect(pills.length).toBe(6);
    expect(
      new Set(pills.flatMap((pill) => appliedValues(pill, ['height', 'min-height']).map(smallest))),
    ).toEqual(new Set([`min-height: ${SMALLEST_PILL_HEIGHT}`]));

    // While sign-in is unavailable, Close and Retry are one pair laid out by
    // the shared adaptive action group (account.ts adds the class): the group
    // gap separates them and Close drops the stack margin.
    const signedOutRow = markup.getElementById('account-dialog-login-actions')!;
    signedOutRow.classList.add('adaptive-action-group');
    const pairGaps = gapAxes(appliedValues(signedOutRow, ['gap']).map(smallest));
    expect(new Set(pairGaps.down)).toEqual(new Set([ATTACHED]));
    expect(appliedValues(signedOutClose, ['margin-top'])).toContain('margin-top: 0');
    signedOutRow.classList.remove('adaptive-action-group');

    // While sign-in is loading or switched off, Close is the view's only
    // (primary) action and keeps no margin above it.
    signedOutClose.classList.add('dialog-primary');
    expect(appliedValues(signedOutClose, ['margin-top'])).toContain('margin-top: 0');
  });

  it('gives dialog pills 24px side padding at 360px and below', () => {
    // Owner decision (2026-10-28): more localized pairs share one row on the
    // narrowest phones. The shared rule keeps 28px and its 100px min-width.
    for (const selector of ['.dialog-primary', '.dialog-secondary']) {
      expect(baseValue(appCss, selector, 'padding'), selector).toBe('0 28px');
      expect(baseValue(appCss, selector, 'min-width'), selector).toBe('100px');
    }
    const narrowRules: string[] = [];
    const conditions = new Set<string>();
    for (const sheet of appSheets) {
      sheet.walkDecls((declaration) => {
        if (!/^padding/u.test(declaration.prop) && declaration.prop !== 'min-width') return;
        const rule = declaration.parent;
        if (rule?.type !== 'rule') return;
        const selectors = (rule as unknown as { selectors: string[] }).selectors;
        if (
          !selectors.some((selector) => /\.dialog-(?:primary|secondary)(?![\w-])/u.test(selector))
        ) {
          return;
        }
        const condition = conditionOf(declaration);
        if (condition === null) return;
        conditions.add(condition);
        if (condition !== NARROW_DIALOG) return;
        let layer = 'no layer';
        for (let parent = rule.parent as Node | undefined; parent; parent = parent.parent as Node) {
          if (parent.type === 'atrule' && (parent as AtRule).name === 'layer') {
            layer = (parent as AtRule).params;
          }
        }
        narrowRules.push(
          `${selectors.join(', ')} { ${declaration.prop}: ${declaration.value} } in ${layer}`,
        );
      });
    }
    // One rule, in the base layer beside the shared rule, so the more specific
    // account action rule (.account-dialog-actions .dialog-primary, 18px)
    // still wins in the account dialog on the narrowest phones.
    expect(narrowRules).toEqual([
      `.dialog-primary, .dialog-secondary { ${NARROW_DIALOG_PADDING} } in base`,
    ]);
    expect([...conditions]).toEqual([NARROW_DIALOG]);
    const markup = appMarkup();
    for (const id of ['btn-dialog-ok', 'btn-dialog-secondary']) {
      expect(
        appliedValues(
          markup.getElementById(id)!,
          ['padding', 'padding-inline', 'padding-left', 'padding-right', 'min-width'],
          NARROW_DIALOG,
        ),
        id,
      ).toEqual([NARROW_DIALOG_PADDING]);
    }
    expect(baseValue(appCss, '.account-dialog-actions .dialog-secondary', 'padding-inline')).toBe(
      '18px',
    );
  });

  it('lets two dialog actions keep their natural content-sized split', () => {
    // Owner decision (2026-10-27): a two-action row such as Stay / Leave sizes
    // each pill by its label and wraps only when the pair no longer fits.
    // Equal-width pairs are deliberately not forced.
    expect(baseValue(appCss, '.adaptive-action-group > :is(button, a):not([hidden])', 'flex')).toBe(
      '1 1 max-content',
    );
    expect(baseValue(appCss, '.adaptive-action-group', 'flex-wrap')).toBe('wrap');
  });

  it('never sizes an action by the height of the screen', () => {
    // A window that no longer fits gives up height by what is missing
    // (--dialog-squeeze). Any viewport condition that resizes an action row or
    // pill, in any of the four app sheets and through any selector shape (an
    // ID, a container, a descendant rule), would split the rhythm again.
    const gaps = ['gap', 'row-gap', 'column-gap'];
    const heights = ['height', 'min-height'];
    const shared: Record<string, string> = {
      gap: ACTION_GAP,
      'row-gap': ACTION_GAP_DOWN,
      'column-gap': ACTION_GAP_ACROSS,
      height: PILL_HEIGHT,
      'min-height': PILL_HEIGHT,
    };
    const conditions = new Set<string>();
    for (const sheet of appSheets) {
      sheet.walkDecls((declaration) => {
        if (!(declaration.prop in shared)) return;
        const condition = conditionOf(declaration);
        if (condition !== null) conditions.add(condition);
      });
    }
    const markup = appMarkup();
    // The generic dialog becomes a stepped dialog at runtime; let the scan see
    // that state's rules too.
    markup.getElementById('dialog-overlay')!.classList.add('dialog-stepped');
    const rows = [
      ...markup.querySelectorAll(
        ':is(.adaptive-action-group, .dialog-actions, .ob-actions, .account-dialog-login-actions)',
      ),
    ];
    const pills = rows.flatMap((row) => [...row.querySelectorAll(':scope > :is(button, a)')]);
    expect(pills.length).toBeGreaterThanOrEqual(20);
    const overrides: string[] = [];
    const exceptionsSeen = new Set<string>();
    for (const condition of conditions) {
      for (const [elements, properties] of [
        [rows, gaps],
        [pills, heights],
      ] as const) {
        for (const element of elements) {
          for (const value of appliedValues(element, properties, condition)) {
            const [property, raw] = value.split(/:\s*/u) as [string, string];
            if (full(raw) === shared[property]) continue;
            const exception = CONDITIONAL_EXCEPTIONS.find(
              (allowed) =>
                allowed.condition === condition &&
                element.matches(allowed.element) &&
                allowed.declaration === value,
            );
            if (exception) exceptionsSeen.add(exception.element);
            else overrides.push(`${condition} ${describeElement(element)} ${value}`);
          }
        }
      }
    }
    expect(overrides).toEqual([]);
    expect([...exceptionsSeen].sort()).toEqual(
      CONDITIONAL_EXCEPTIONS.map((allowed) => allowed.element).sort(),
    );
  });

  it('sizes nothing in a window by the height of the screen or by the keyboard', () => {
    // Every height condition or keyboard rule that names a part of a window.
    // The toast is placed beside one, and a phone keyboard takes room from the
    // overlay and from the manual sync field; the window's own lengths follow
    // from the room that is left. Only the two notices that no script measures
    // go to the edges of the screen by its size alone.
    const windowParts =
      /\.(?:dialog|account-dialog|administrator-permission|language-|playlist-slots|playlist-transfer|sync-|manual-sync|bootstrap-failure|noscript-fallback|signaling-recovery)/u;
    const found = new Set<string>();
    for (const sheet of appSheets) {
      sheet.walkRules((rule) => {
        const conditions: string[] = [];
        for (let parent = rule.parent as Node | undefined; parent; parent = parent.parent) {
          if (parent.type === 'atrule' && (parent as AtRule).name !== 'layer') {
            conditions.push((parent as AtRule).params);
          }
        }
        for (const selector of rule.selectors) {
          if (!windowParts.test(selector)) continue;
          const height = conditions.some((params) => /height/u.test(params));
          if (!height && !selector.includes('keyboard-open')) continue;
          rule.each((node) => {
            if (node.type !== 'decl') return;
            found.add(`${selector.replace(/\s+/gu, ' ')} { ${node.prop} }`);
          });
        }
      });
    }
    const unmeasured = [...found].filter((part) =>
      /\.(?:bootstrap-failure|noscript-fallback)/u.test(part),
    );
    expect(new Set(unmeasured.map((part) => part.replace(/^.*\{ (.*) \}$/u, '$1')))).toEqual(
      new Set([
        '--dialog-dock-y',
        'grid-template-rows',
        '--press-scale',
        'outline-color',
        'outline-offset',
      ]),
    );
    expect([...found].filter((part) => !unmeasured.includes(part)).sort()).toEqual([
      '.dialog.account-dialog { max-height }',
      '.dialog.administrator-permissions-dialog { max-height }',
      '.language-list-frame > .cscroll-track { right }',
      'body:has(.language-dialog-overlay.show) #toast { bottom }',
      'html.keyboard-open .dialog-overlay { --dialog-available-height }',
      'html.keyboard-open .dialog-overlay { --dialog-home-bar }',
      'html.keyboard-open .dialog-overlay { padding-bottom }',
      'html.keyboard-open .dialog-overlay { padding-top }',
      'html.keyboard-open .manual-sync-overlay { --dialog-home-bar }',
      'html.keyboard-open .sync-glass-panel { overflow-y }',
      'html.keyboard-open .sync-scroll-frame { min-height }',
    ]);
  });

  it('wraps the manual sync pair at word boundaries with the adaptive action recipe', () => {
    // Malayalam's Reset (one 160px word) no longer fit beside Done once the
    // pair took the 15px label. The recipe sizes each pill by its label and
    // gives each one a full row only when the pair no longer fits.
    const row = appMarkup().querySelector('#manual-sync-overlay .sync-bottom-row')!;
    expect([...row.classList]).toEqual(['sync-bottom-row', 'adaptive-action-group']);
    for (const pill of row.querySelectorAll(':scope > button')) {
      expect(appliedValues(pill, ['flex', 'width', 'white-space']).sort()).toEqual([
        'flex: 1 1 max-content',
        'white-space: normal',
      ]);
    }
  });

  it("keeps Done, the manual sync panel's finishing action, on the right of Reset", () => {
    // Owner decision (2026-10-29, item 11): the exit-on-the-left rule
    // (2026-10-28) is for dialog [Cancel | Action] pairs. This panel's main
    // action finishes it: Done applies the value and closes, so it stays on
    // the right with the primary fill and Reset on the left with the
    // secondary look, as before 9.0.20; RTL mirrors the row with the
    // document. One panel serves the standard room, PRO and the demo.
    const row = appMarkup().querySelector('#manual-sync-overlay .sync-bottom-row')!;
    const [reset, done] = row.querySelectorAll(':scope > button');
    expect([reset?.id, done?.id]).toEqual(['btn-auto-sync', 'btn-sync-done']);
    expect(done?.getAttribute('data-i18n')).toBe('common.done');
    expect(reset?.getAttribute('data-i18n')).toBe('common.reset');
    expect(appliedValues(reset!, ['background', 'color']).sort()).toEqual([
      'background: var(--surface-2)',
      'color: var(--text-sub)',
    ]);
    expect(appliedValues(done!, ['background', 'color']).sort()).toEqual([
      'background: var(--primary-filled)',
      'color: white',
    ]);
  });

  it('never sets the manual sync pair closer to the nudge row than to its own wrapped row', () => {
    // A wrapped Done sits below the nudge row by the space under the panel's
    // body and above Reset by the pair's row gap. The space stays at least the
    // row gap at every size (row-gap, since the two axes can differ), so the
    // pair never reads as part of the nudge row.
    const { pair, pills } = manualSyncPanel();
    const [, , space] = baseValue(appCss, '.sync-scroll-frame', 'margin')!.split(' ');
    const gaps = appliedValues(pair, ['gap', 'row-gap', 'column-gap']);
    const shapes: WindowShape[] = [
      CARD,
      { dockY: 0.5 },
      DOCKED,
      { ...DOCKED, squeeze: 50 },
      SMALLEST,
    ];
    const sizes = shapes.map((shape) => {
      const { down } = gapAxes(gaps.map((gap) => applied(gap, shape)));
      expect(new Set(down).size, JSON.stringify(shape)).toBe(1);
      const size = { space: pixels(lengths.at(space!, shape)), rowGap: pixels(down[0]!) };
      expect(size.space, JSON.stringify(shape)).toBeGreaterThanOrEqual(size.rowGap);
      return size;
    });
    expect([sizes[0], sizes.at(-1)]).toEqual([
      { space: 24, rowGap: Number.parseFloat(ACTION_GAP_DOWN) },
      { space: 12, rowGap: Number.parseFloat(ATTACHED) },
    ]);
    expect(pills.map((pill) => pill.id)).toEqual(['btn-auto-sync', 'btn-sync-done']);
    for (const pill of pills) {
      // A minimum, so a wrapped label still grows the pill.
      expect(appliedValues(pill, ['height', 'min-height']), pill.id).toEqual([
        'min-height: var(--dialog-pill)',
      ]);
    }
  });

  it('keeps one height at which the compact sidebar changes', () => {
    // Owner decision (2026-10-28): one short-height threshold. Since the owner
    // decision of 2026-12-06 the sidebar keeps its wordmark (the header status
    // takes its place while loading) and turns its labelled tabs into the
    // icon row at that 360px step, which also retires the 370px and 300px ones.
    const labelsCollapsed = new Set<string>();
    appCss.walkRules((rule) => {
      if (!rule.selectors.includes('html:not(.keyboard-open) .bottom-nav button span')) return;
      rule.walkDecls('display', (declaration) => {
        if (declaration.value === 'none') labelsCollapsed.add(conditionOf(rule) ?? 'always');
      });
    });
    expect([...labelsCollapsed]).toEqual(['@media (max-height: 360px)']);
    const heightThresholds = new Set<string>();
    for (const sheet of appSheets) {
      sheet.walkAtRules('media', (rule) => {
        for (const match of rule.params.matchAll(/max-height:\s*(\d+)px/gu)) {
          heightThresholds.add(match[1]!);
        }
      });
    }
    expect(heightThresholds.has('360')).toBe(true);
    expect(heightThresholds.has('370')).toBe(false);
    expect(heightThresholds.has('300')).toBe(false);
  });

  it('shows the same dialog rhythm on the design-system page and the lone windows', () => {
    const designCss = parseCss(read('public/editorial-design.css'));
    const noticeCss = parseCss(read('public/notice-window.css'));

    expect({
      designGap: baseValue(designCss, '.dialog-actions', 'gap'),
      designPrimary: baseValue(designCss, '.dialog-primary', 'min-height'),
      designSecondary: baseValue(designCss, '.dialog-secondary', 'min-height'),
      noticeRows: baseValue(noticeCss, '.notice', 'grid-template-rows')?.replace(/\s+/gu, ' '),
      noticePillMinimum: baseValue(noticeCss, '.notice-action', 'min-height'),
    }).toEqual({
      designGap: ACTION_GAP,
      designPrimary: PILL_HEIGHT,
      designSecondary: PILL_HEIGHT,
      noticeRows: LONE_WINDOW_ROWS,
      noticePillMinimum: SMALLEST_PILL_HEIGHT,
    });
  });
});
