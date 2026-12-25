/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse as parseCss, type AtRule, type Node, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(resolve(path), 'utf8');
const appCssText = read('css/style.css');
const appCss = parseCss(appCssText);
const LAYER_ORDER = /@layer ([\w-]+(?:,\s*[\w-]+)*);/u.exec(appCssText)![1]!.split(/,\s*/u);

// The player's volume group and the demo pill's inline copy. Settings sync
// locks both together (src/ui/player-controls.ts, syncVolumeAuthorityUI).
const VOLUME_GROUPS = [
  {
    id: 'volume-control-group',
    selector: '.vol-group-playback',
    controls: ['vol-icon-btn', 'volume-slider'],
  },
  {
    id: 'demo-volume-control-group',
    selector: '.demo-inline-volume',
    controls: ['demo-vol-icon-btn', 'demo-volume-slider'],
  },
] as const;

/** The innermost cascade layer around a node, or null outside every layer. */
function layerOf(node: Node): string | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'atrule' && (parent as AtRule).name === 'layer') {
      return (parent as AtRule).params;
    }
  }
  return null;
}

/** True inside a media, supports or container condition; layers apply everywhere. */
function isConditional(node: Node): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'atrule' && (parent as AtRule).name !== 'layer') return true;
  }
  return false;
}

/** Rules that apply at every viewport and list `selector` itself. */
function rulesFor(selector: string): Rule[] {
  const rules: Rule[] = [];
  appCss.walkRules((rule) => {
    if (rule.selectors.includes(selector) && !isConditional(rule)) rules.push(rule);
  });
  return rules;
}

function declared(selector: string, property: string): string[] {
  return rulesFor(selector).flatMap((rule) =>
    rule.nodes.flatMap((node) =>
      node.type === 'decl' && node.prop === property ? [node.value] : [],
    ),
  );
}

/** Specificity of a selector built from simple compounds only. */
function specificity(selector: string): [number, number, number] {
  expect(selector, 'needs a full selector parser').not.toMatch(/:(?:is|where|not|has)\(/u);
  let rest = selector;
  const take = (pattern: RegExp): number => {
    let count = 0;
    rest = rest.replace(pattern, () => {
      count += 1;
      return ' ';
    });
    return count;
  };
  const attributes = take(/\[[^\]]*\]/gu);
  const ids = take(/#[\w-]+/gu);
  const classes = take(/\.[\w-]+/gu);
  const pseudoElements = take(/::[\w-]+/gu);
  const pseudoClasses = take(/:[\w-]+/gu);
  const types = take(/[a-z][\w-]*/giu);
  return [ids, classes + attributes + pseudoClasses, types + pseudoElements];
}

/** The one value a selector declares for a property at every viewport. */
function only(selector: string, property: string): string {
  const values = declared(selector, property);
  expect(values, `${selector} { ${property} }`).toHaveLength(1);
  return values[0]!;
}

/** A plain pixel length; a bare 0 counts as 0 px. */
function px(value: string): number {
  expect(value, 'a plain pixel length').toMatch(/^(?:0|-?\d+(?:\.\d+)?px)$/u);
  return parseFloat(value);
}

/** The left and right lengths of a 1 to 4 value padding shorthand. */
function inlinePadding(shorthand: string): [number, number] {
  const [top, right = top, , left = right] = shorthand.split(/\s+/u).map(px);
  return [left!, right!];
}

/** The horizontal shift of a translateX transform. */
function shiftX(transform: string): number {
  const shift = /^translateX\((-?\d+(?:\.\d+)?)px\)$/u.exec(transform);
  expect(shift, transform).not.toBeNull();
  return Number(shift![1]);
}

/** Whether the first rule wins over the second for an element both match. */
function outranks(winner: Rule, winnerSelector: string, loser: Rule, loserSelector: string) {
  const winnerLayer = LAYER_ORDER.indexOf(layerOf(winner)!);
  const loserLayer = LAYER_ORDER.indexOf(layerOf(loser)!);
  if (winnerLayer !== loserLayer) return winnerLayer > loserLayer;
  const [a, b] = [specificity(winnerSelector), specificity(loserSelector)];
  return (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
}

describe('a volume that settings sync locks', () => {
  // Owner request (2026-12-08): a locked volume looks unavailable the way the
  // seek bar does before there is media.
  const seekLocked = "#seek-slider[aria-disabled='true']";

  it('fades its speaker and rail as far as the seek bar fades without media', () => {
    const seekOpacity = declared(seekLocked, 'opacity');
    expect(seekOpacity).toEqual(['0.38']);
    for (const { selector } of VOLUME_GROUPS) {
      expect(
        declared(`${selector}[aria-disabled='true'] > :disabled`, 'opacity'),
        selector,
      ).toEqual(seekOpacity);
    }
  });

  it('shows the not-allowed cursor on the group, which keeps full strength for its focus ring', () => {
    expect(declared(seekLocked, 'cursor')).toEqual(['not-allowed']);
    for (const { selector } of VOLUME_GROUPS) {
      const locked = `${selector}[aria-disabled='true']`;
      expect(declared(locked, 'cursor'), selector).toEqual(['not-allowed']);
      // The locked group takes keyboard focus and presses that explain the
      // lock. Fading the group would fade its focus ring too.
      expect(declared(locked, 'opacity'), selector).toEqual([]);
      expect(declared(selector, 'opacity'), selector).toEqual([]);
    }
  });

  it('fades exactly the speaker and the rail of a locked group, and nothing once it unlocks', () => {
    const markup = new DOMParser().parseFromString(read('index.html'), 'text/html');
    for (const { id, selector, controls } of VOLUME_GROUPS) {
      const group = markup.getElementById(id)!;
      const fade = `${selector}[aria-disabled='true'] > :disabled`;
      expect(rulesFor(fade), fade).toHaveLength(1);
      // As syncVolumeAuthorityUI marks the group and disables its controls.
      const lock = (locked: boolean): void => {
        group.setAttribute('aria-disabled', String(locked));
        for (const control of controls) {
          (markup.getElementById(control) as HTMLButtonElement | HTMLInputElement).disabled =
            locked;
        }
      };
      const faded = (): string[] =>
        [...group.children].filter((child) => child.matches(fade)).map((child) => child.id);

      lock(true);
      expect(group.matches(`${selector}[aria-disabled='true']`), id).toBe(true);
      expect(faded(), id).toEqual([...controls]);
      lock(false);
      expect(group.matches(`${selector}[aria-disabled='true']`), id).toBe(false);
      expect(faded(), id).toEqual([]);
    }
  });

  it("outranks the demo pill's own fade for its other unavailable buttons", () => {
    // The demo pill fades its unavailable play, next and sync buttons to 0.45.
    // Its locked speaker reads the seek bar's value like the player's does.
    const pillFadeSelector = '.demo-inline-controls button:disabled';
    const volumeFadeSelector = ".demo-inline-volume[aria-disabled='true'] > :disabled";
    const [pillFade] = rulesFor(pillFadeSelector);
    const [volumeFade] = rulesFor(volumeFadeSelector);
    expect(declared(pillFadeSelector, 'opacity')).toEqual(['0.45']);
    expect(volumeFade, volumeFadeSelector).toBeDefined();
    expect(outranks(volumeFade!, volumeFadeSelector, pillFade!, pillFadeSelector)).toBe(true);
  });
});

describe('the player speaker on a touch screen', () => {
  it("has the demo speaker's touch target and stays off the start of the rail", () => {
    const icon = '.volume-icon-button .volume-icon';
    const beyond = (selector: string, side: string) => Math.abs(px(only(selector, side)));
    const target = '#vol-icon-btn::before';
    const toTransport = beyond(target, 'left');
    expect(beyond(target, 'right')).toBe(0);
    expect(px(only(icon, 'width')) + toTransport).toBe(px(only('#demo-vol-icon-btn', 'width')));
    expect(px(only(icon, 'height')) + beyond(target, 'top') + beyond(target, 'bottom')).toBe(
      px(only('#demo-vol-icon-btn', 'height')),
    );
    // Right to left, the transport stands on the other side.
    const mirrored = "[dir='rtl'] #vol-icon-btn::before";
    expect(beyond(mirrored, 'right')).toBe(toTransport);
    expect(beyond(mirrored, 'left')).toBe(0);
  });
});

describe('the player volume on narrow phones', () => {
  // Owner report (2026-12-08): on phones narrower than 327 px the volume ran
  // past the end of the seek rail, and off the screen below 303 px. The
  // transport keeps its size there, so the volume takes the rest of the row.
  // The narrowest screen checked is 280 px, Chrome's folded Galaxy Fold.
  const NARROWEST = 280;
  const PHONE_LAYOUT_END = 720;
  // A rail shorter than one 48 px touch target is hard to set by finger.
  const FINGER = 48;

  /** The authored sizes the row is built from. */
  function readSizes() {
    const markup = new DOMParser().parseFromString(read('index.html'), 'text/html');
    const buttons = [...markup.querySelector('.play-btn-group')!.children];
    expect(buttons.map((button) => button.id)).toEqual(['btn-prev', 'play-btn', 'btn-next']);
    const ctrl = 2 * px(only('.ctrl-btn', 'padding')) + px(only('.ctrl-btn svg', 'width'));
    const fab = px(only('.play-fab', 'width'));
    const transport = buttons.reduce(
      (sum, button) => sum + (button.classList.contains('play-fab') ? fab : ctrl),
      (buttons.length - 1) * px(only('.play-btn-group', 'gap')),
    );
    // A pixel gap, or one clamped on the screen width.
    const gapValue = only('.play-controls-left', 'gap');
    const clamp = /^clamp\((\d+)px, 100vw - (\d+)px, (\d+)px\)$/u.exec(gapValue);
    const [least, offset, most] = clamp ? clamp.slice(1).map(Number) : [];
    const gap = clamp
      ? (screen: number): number => Math.min(most!, Math.max(least!, screen - offset!))
      : () => px(gapValue);
    const speakerAndGap =
      px(only('.volume-icon-button', 'padding')) * 2 +
      px(only('.volume-icon-button .volume-icon', 'width')) +
      px(only('.vol-group-playback', 'gap'));
    // On phones the row spans the screen inside the controls column's
    // padding; nothing around the column pads it further.
    const [left, right] = inlinePadding(only('.controls-area', 'padding'));
    return {
      padding: left + right,
      transport,
      gap,
      group: px(only('.vol-group-playback', 'width')),
      // The rail has a percentage width, so it can give up length; a declared
      // floor on the group cannot, and would push the group past the row.
      floor: declared('.vol-group-playback', 'min-width').map(px)[0] ?? speakerAndGap,
      speakerAndGap,
      // Both groups paint a little before their boxes: the transport 13 px
      // toward the start of the seek rail, the volume 1 px. Right to left
      // mirrors both shifts (css/rtl.css), so the space is the same there.
      shifts:
        shiftX(only('.vol-group-playback', 'transform')) -
        shiftX(only('.play-btn-group', 'transform')),
    };
  }
  let sizes: ReturnType<typeof readSizes> | undefined;
  const authored = (): ReturnType<typeof readSizes> => (sizes ??= readSizes());

  const roomForVolume = (screen: number): number => {
    const { padding, transport, gap } = authored();
    return screen - padding - transport - gap(screen);
  };

  const phoneWidths = (from: number): number[] =>
    Array.from({ length: PHONE_LAYOUT_END - from }, (_, index) => from + index);

  it('fits beside the transport inside the row on every phone', () => {
    const { padding, transport, floor } = authored();
    expect(320 - padding).toBe(272);
    expect(transport).toBe(184);
    expect(only('#volume-slider', 'width')).toBe('100%');
    for (const screen of phoneWidths(NARROWEST)) {
      expect(
        floor,
        `${screen} px: the volume would run past the end of the row`,
      ).toBeLessThanOrEqual(roomForVolume(screen));
    }
  });

  it('keeps a rail of at least one touch target from 320 px', () => {
    const { group, speakerAndGap } = authored();
    for (const screen of phoneWidths(320)) {
      expect(
        Math.min(group, roomForVolume(screen)) - speakerAndGap,
        `${screen} px`,
      ).toBeGreaterThanOrEqual(FINGER);
    }
  });

  it('keeps the full 16 px gap from 328 px, where the volume already fit', () => {
    // With the full gap the volume keeps at least 80 px there, so these
    // phones, and every larger layout, keep the look they had.
    const { gap } = authored();
    for (const screen of phoneWidths(328)) {
      expect(gap(screen), `${screen} px`).toBe(16);
      expect(roomForVolume(screen), `${screen} px`).toBeGreaterThanOrEqual(80);
    }
    for (const screen of [720, 1024, 1280, 1440, 1920, 2560]) {
      expect(gap(screen), `${screen} px`).toBe(16);
    }
  });

  it('keeps the transport and the volume visibly apart where they meet', () => {
    // The painted space between them is the row gap plus the difference of
    // their shifts.
    const { gap, shifts } = authored();
    for (const screen of phoneWidths(NARROWEST)) {
      expect(gap(screen) + shifts, `${screen} px`).toBeGreaterThanOrEqual(16);
    }
  });
});
