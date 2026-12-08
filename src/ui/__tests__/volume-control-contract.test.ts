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
