/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compare, selectorSpecificity, type Specificity } from '@csstools/selector-specificity';
import { parse as parseCss, type AtRule, type Node as CssNode, type Rule } from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * One hover and press model for every control with its own visible shape
 * (owner request 2026-12-09: Sync and Media and the choice chips changed
 * colour on hover but showed no press, and Sign out showed no hover beside
 * Delete account).
 *
 * - A pill, chip, circle or badge on a grey or white surface hovers one step,
 *   to --surface-3. Tinted and red ones keep their own hover tints.
 * - A press keeps that step and adds the shrink its size already uses: 0.97
 *   for pills and chips, 0.96 for Reset and Done, 0.94 for the sync nudges,
 *   the header badge and the selection bar circles, 0.92 for the demo step
 *   dots and the round play buttons, 0.9 for the playlist circles.
 * - A solid fill (blue, red, brand) never changes colour and only shrinks.
 * - A dialog pill (.dialog-primary and .dialog-secondary: grey, red or blue,
 *   in every dialog) keeps its resting surface instead. One thin layer of its
 *   own label colour covers it, 8% on a mouse hover and 12% on a press, and a
 *   press shrinks it to 0.97 (owner decision 2026-12-10: Sign out changed a
 *   lot, Delete account a little and the blue Close not at all). The blue
 *   Close stays blue and only lightens under its white label's layer. More
 *   contrast presses at the hover's 8%, so every dialog pill label keeps
 *   4.5:1 there (at 12% the red ones read 4.33:1 in dark).
 * - A selected item keeps its tint and only shrinks.
 * - Anything natively disabled, aria-disabled or in a locked group keeps its
 *   resting look under a hover and a press, and stays clickable.
 *
 * Each row is resolved through the app's own cascade: every rule of the
 * stylesheets css/app.css imports, in its layer, at its specificity and in
 * its source order, for an element in the state a mouse (with the hover gate
 * on) or a finger (gate off, src/ui/hover-pointer.ts) puts it in.
 * e2e/button-state-model.test.ts checks the same model in Chromium and
 * WebKit, on the built and lowered cascade.
 */

/** The stylesheets in the order css/app.css imports them. */
const STYLESHEETS = ['css/style.css', 'css/desktop.css', 'css/rtl.css', 'css/playback-actions.css'];
/** css/style.css declares this layer order; a later layer wins. */
const LAYERS = ['safety', 'base', 'desktop', 'components', 'responsive', 'states'];
const UNLAYERED = LAYERS.length;
const GATE = ':where(html[data-hover-pointer])';
const PSEUDO_ELEMENT = /^::|^:(?:before|after|first-line|first-letter)$/u;
/** A shorthand and the longhands a row reads through it. */
const PROPERTY_SOURCES: Readonly<Record<string, readonly string[]>> = {
  background: ['background', 'background-color'],
};

interface Declared {
  prop: string;
  value: string;
  important: boolean;
}

interface Site {
  file: string;
  line: number;
  selector: string;
  /** What matches() reads: states as attributes and no pseudo-element. */
  test: string;
  pseudo: string | null;
  /** The subject's own classes and id, read before any matches() call. */
  classes: string[];
  id: string | null;
  specificity: Specificity;
  layer: number;
  conditions: string[];
  order: number;
  declarations: Declared[];
  rule: Rule;
}

interface Viewport {
  width: number;
  height: number;
  reducedMotion?: boolean;
  forcedColors?: boolean;
  /** The OS asks for more contrast (prefers-contrast: more). */
  prefersContrast?: boolean;
}

const selectorProcessor = selectorParser();

function layerOf(rule: Rule): number {
  for (let parent: CssNode | undefined = rule.parent; parent; parent = parent.parent) {
    if (parent.type === 'atrule' && (parent as AtRule).name === 'layer') {
      const index = LAYERS.indexOf((parent as AtRule).params.trim());
      if (index < 0) throw new Error(`Unknown layer ${(parent as AtRule).params}`);
      return index;
    }
  }
  return UNLAYERED;
}

function conditionsOf(rule: Rule): string[] | null {
  const conditions: string[] = [];
  for (let parent: CssNode | undefined = rule.parent; parent; parent = parent.parent) {
    if (parent.type !== 'atrule') continue;
    const { name, params } = parent as AtRule;
    if (/keyframes$/u.test(name)) return null;
    if (name !== 'layer') conditions.push(`@${name} ${params.replace(/\s+/gu, ' ').trim()}`);
  }
  return conditions;
}

function readSites(): Site[] {
  const sites: Site[] = [];
  let order = 0;
  for (const file of STYLESHEETS) {
    parseCss(readFileSync(resolve(file), 'utf8')).walkRules((rule) => {
      const conditions = conditionsOf(rule);
      if (!conditions) return;
      const declarations: Declared[] = [];
      rule.each((node) => {
        if (node.type === 'decl') {
          declarations.push({
            prop: node.prop,
            value: node.value,
            important: node.important === true,
          });
        }
      });
      if (declarations.length === 0) return;
      const layer = layerOf(rule);
      for (const raw of rule.selectors) {
        const selector = raw.replace(/\s+/gu, ' ').trim();
        const root = selectorProcessor.astSync(selector);
        const compound = root.first;
        const specificity = selectorSpecificity(compound);
        let subject = 0;
        compound.nodes.forEach((node, index) => {
          if (node.type === 'combinator') subject = index + 1;
        });
        const classes: string[] = [];
        let id: string | null = null;
        let pseudo: string | null = null;
        for (const node of compound.nodes.slice(subject)) {
          if (node.type === 'class') classes.push(node.value);
          else if (node.type === 'id') id = node.value;
          else if (node.type === 'pseudo' && PSEUDO_ELEMENT.test(node.value)) {
            pseudo = node.value.startsWith('::') ? node.value : `:${node.value}`;
            node.remove();
          }
        }
        const test = root
          .toString()
          .trim()
          .replace(/:(hover|active|focus-visible|focus-within|focus)\b(?!-)/gu, '[data-state-$1]');
        sites.push({
          file,
          line: rule.source?.start?.line ?? 0,
          selector,
          test,
          pseudo,
          classes,
          id,
          specificity,
          layer,
          conditions,
          order: order++,
          declarations,
          rule,
        });
      }
    });
  }
  return sites;
}

const SITES = readSites();

function px(value: string): number {
  const match = /^(-?[\d.]+)px$/u.exec(value.trim());
  if (!match) throw new Error(`Unsupported media length ${value}`);
  return Number(match[1]);
}

function featureHolds(feature: string, viewport: Viewport): boolean {
  const match = /^\(\s*([a-z-]+)\s*(?::\s*([^)]+?))?\s*\)$/u.exec(feature.trim());
  if (!match) throw new Error(`Unsupported media feature ${feature}`);
  const [, name, value = ''] = match;
  switch (name) {
    case 'min-width':
      return viewport.width >= px(value);
    case 'max-width':
      return viewport.width <= px(value);
    case 'min-height':
      return viewport.height >= px(value);
    case 'max-height':
      return viewport.height <= px(value);
    case 'orientation':
      return value === (viewport.height >= viewport.width ? 'portrait' : 'landscape');
    case 'prefers-reduced-motion':
      return value === (viewport.reducedMotion ? 'reduce' : 'no-preference');
    case 'forced-colors':
      return value === (viewport.forcedColors ? 'active' : 'none');
    case 'prefers-contrast':
      return value === (viewport.prefersContrast ? 'more' : 'no-preference');
    case 'display-mode':
      return value === 'browser';
    default:
      throw new Error(`Unsupported media feature ${feature}`);
  }
}

function conditionHolds(condition: string, viewport: Viewport): boolean {
  const [, name = '', params = ''] = /^@([a-z-]+) (.*)$/u.exec(condition) ?? [];
  if (name === 'container') return false;
  if (name === 'supports') {
    const test = params.replace(/\s+/gu, '');
    // Every engine this model runs on knows :where() and is no iPhone.
    if (test === 'notselector(:where(*))' || test === '(-webkit-touch-callout:none)') return false;
    throw new Error(`Unsupported condition ${condition}`);
  }
  if (name !== 'media') throw new Error(`Unsupported condition ${condition}`);
  return params.split(',').some((query) => {
    let rest = query.trim();
    const negated = rest.startsWith('not ');
    if (negated) rest = rest.slice(4).trim();
    rest = rest.replace(/^(?:only\s+)?(?:all|screen)\s+and\s+/u, '');
    const holds = rest.split(/\s+and\s+/u).every((feature) => featureHolds(feature, viewport));
    return negated ? !holds : holds;
  });
}

function safeMatches(element: Element, selector: string): boolean {
  try {
    return element.matches(selector);
  } catch {
    // A selector this DOM cannot parse (a vendor pseudo-class) never styles
    // the controls below.
    return false;
  }
}

interface Winner {
  site: Site;
  declared: Declared;
}

function outranks(a: Winner, b: Winner): boolean {
  if (a.declared.important !== b.declared.important) return a.declared.important;
  if (a.site.layer !== b.site.layer) {
    return a.declared.important ? a.site.layer < b.site.layer : a.site.layer > b.site.layer;
  }
  const bySpecificity = compare(a.site.specificity, b.site.specificity);
  if (bySpecificity !== 0) return bySpecificity > 0;
  return a.site.order > b.site.order;
}

/** The declaration that wins for one property of an element or its pseudo-element. */
function cascade(
  element: Element,
  pseudo: string | null,
  property: string,
  viewport: Viewport,
): Winner | null {
  const sources = PROPERTY_SOURCES[property] ?? [property];
  let winner: Winner | null = null;
  for (const site of SITES) {
    if (site.pseudo !== pseudo) continue;
    let declared: Declared | null = null;
    for (const candidate of site.declarations) {
      if (!sources.includes(candidate.prop)) continue;
      if (declared?.important && !candidate.important) continue;
      declared = candidate;
    }
    if (!declared) continue;
    if (site.id !== null && element.id !== site.id) continue;
    if (!site.classes.every((name) => element.classList.contains(name))) continue;
    if (!site.conditions.every((condition) => conditionHolds(condition, viewport))) continue;
    if (!safeMatches(element, site.test)) continue;
    const candidate = { site, declared };
    if (!winner || outranks(candidate, winner)) winner = candidate;
  }
  return winner;
}

/**
 * What a declared value computes to on `element`: each var() reference reads
 * the custom property from the nearest element that declares it, the element
 * itself first, in the same state and palette, and its own references are
 * followed from there, as inheritance does.
 */
function computedValue(element: Element, value: string, viewport: Viewport, depth = 0): string {
  if (depth > 16) throw new Error(`var() chain too deep in ${value}`);
  return value.replace(
    /var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/gu,
    (_reference, name: string, fallback: string | undefined) => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        const winner = cascade(node, null, name, viewport);
        if (winner) return computedValue(node, winner.declared.value, viewport, depth + 1);
      }
      if (fallback !== undefined) {
        return computedValue(element, fallback.trim(), viewport, depth + 1);
      }
      throw new Error(`${name} is not defined where ${element.tagName.toLowerCase()} sits`);
    },
  );
}

type Palette = 'dark' | 'light' | 'dark more contrast' | 'light more contrast';
const PALETTES: readonly Palette[] = ['dark', 'light', 'dark more contrast', 'light more contrast'];
type PointerState = 'rest' | 'hover' | 'press' | 'touch';
const STATES: readonly PointerState[] = ['rest', 'hover', 'press', 'touch'];
/** Rest, mouse hover, mouse press and a finger's press, in that order. */
type Quad = readonly [string, string, string, string];

/**
 * A mouse rests or hovers with the hover gate on and presses over its own
 * hover. A finger turns the gate off first, so its press shows the press
 * rules alone (src/ui/hover-pointer.ts).
 */
function applyState(target: Element, palette: Palette, state: PointerState): void {
  const html = document.documentElement;
  html.setAttribute('data-theme', palette.startsWith('light') ? 'light' : 'dark');
  if (palette.endsWith('more contrast')) html.setAttribute('data-contrast', 'more');
  else html.removeAttribute('data-contrast');
  html.toggleAttribute('data-hover-pointer', state !== 'touch');
  for (let node: Element | null = target; node; node = node.parentElement) {
    node.toggleAttribute('data-state-hover', state !== 'rest');
    node.toggleAttribute('data-state-active', state === 'press' || state === 'touch');
  }
}

interface Check {
  property: string;
  pseudo?: string;
  states: Quad;
  /** Values that differ in one palette. */
  palettes?: Partial<Record<Palette, Quad>>;
  /** Compare the value it computes to (var() references followed), not the declared one. */
  computed?: boolean;
}

interface Row {
  family: string;
  /** The body markup; the control under test carries data-target. */
  markup: string;
  checks: Check[];
  viewport?: Viewport;
}

const PHONE: Viewport = { width: 390, height: 844 };
const COMPACT: Viewport = { width: 1024, height: 768 };

/**
 * The media picker's System audio option on a device that cannot share
 * (src/ui/player-controls.ts marks it .unsupported outside desktop Chromium):
 * dimmed, and a press only shows a toast that says why.
 */
const DIMMED_SYSTEM_AUDIO = `<div id="media-source-overlay"><div class="setup-slot-list"><button class="file-select-btn btn-label-compact unsupported" id="btn-system-audio" data-target><div class="btn-icon-bg"></div><span class="media-source-label-row"><span class="media-source-label-text">System audio</span></span></button></div></div>`;

const SURFACE_2 = 'var(--surface-2)';
const SURFACE_3 = 'var(--surface-3)';
const PLAY_SURFACE = 'var(--play-action-surface)';
const SELECTED = 'var(--control-active)';
const BLUE = 'var(--primary-filled)';

function steady(value: string): Quad {
  return [value, value, value, value];
}

/** A surface that rises one step on hover and keeps it through a press. */
function step(rest: string, up: string): Check {
  return { property: 'background', states: [rest, up, up, up] };
}

/** A press shrink, never a hover lift. */
function shrink(scale: number): Check {
  const pressed = `scale(${scale})`;
  return { property: 'transform', states: ['none', 'none', pressed, pressed] };
}

const STILL: Check = { property: 'transform', states: steady('none') };

const DIALOG_DANGER = 'var(--control-danger-dialog)';

/**
 * More contrast presses a dialog pill at its hover layer, so every dialog
 * pill label keeps 4.5:1 there (the last describe block below).
 */
const MORE_CONTRAST_LAYER: Quad = ['0', '0.08', '0.08', '0.08'];

/**
 * A dialog pill's layer of its own label colour (its ::before): drawn in
 * every state, clear at rest, 0.08 under a mouse hover and 0.12 under a
 * press, mouse or finger, and 0.08 pressed in more contrast.
 */
const LAYER: readonly Check[] = [
  { property: 'content', pseudo: '::before', states: steady("''") },
  {
    property: 'opacity',
    pseudo: '::before',
    computed: true,
    states: ['0', '0.08', '0.12', '0.12'],
    palettes: {
      'dark more contrast': MORE_CONTRAST_LAYER,
      'light more contrast': MORE_CONTRAST_LAYER,
    },
  },
];

/** The same layer on a dialog pill that cannot be used: it stays clear. */
const CLEAR_LAYER: readonly Check[] = [
  { property: 'content', pseudo: '::before', states: steady("''") },
  { property: 'opacity', pseudo: '::before', computed: true, states: steady('0') },
];

/** A dialog pill keeps its resting surface, shows its layer and shrinks on a press. */
function dialogPill(rest: string): Check[] {
  return [{ property: 'background', states: steady(rest) }, ...LAYER, shrink(0.97)];
}

/** A dialog pill that cannot be used keeps its surface, layer and size. */
function stillDialogPill(rest: string): Check[] {
  return [{ property: 'background', states: steady(rest) }, ...CLEAR_LAYER, STILL];
}

/** A grey Cancel beside the red leave action of a leave confirmation (dialog.ts tone 'danger'). */
const leaveConfirmation = (target: 'cancel' | 'leave') =>
  `<div class="dialog-actions adaptive-action-group">
      <button type="button" class="dialog-secondary" id="btn-dialog-secondary" ${target === 'cancel' ? 'data-target' : ''}>Stay</button>
      <button type="button" class="dialog-primary dialog-danger" id="btn-dialog-ok" ${target === 'leave' ? 'data-target' : ''}>Leave</button>
    </div>`;

const ROWS: readonly Row[] = [
  // Grey and white surface pills.
  {
    family: 'Sync (play tab)',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="false">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync" data-target>Sync</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source">Media</button>
    </div>`,
    checks: [step(PLAY_SURFACE, SURFACE_3), shrink(0.97)],
  },
  {
    family: 'Media (play tab)',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="false">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync">Sync</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source" data-target>Media</button>
    </div>`,
    checks: [step(PLAY_SURFACE, SURFACE_3), shrink(0.97)],
  },
  {
    family: 'Sync while unavailable or syncing (aria-disabled)',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="false">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync" aria-disabled="true" aria-busy="true" data-target>Syncing</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source">Media</button>
    </div>`,
    checks: [{ property: 'background', states: steady(PLAY_SURFACE) }, STILL],
  },
  {
    family: 'Media while unavailable (aria-disabled)',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="false">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync">Sync</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source" aria-disabled="true" data-target>Media</button>
    </div>`,
    checks: [{ property: 'background', states: steady(PLAY_SURFACE) }, STILL],
  },
  {
    family: 'Stop sharing (Media while sharing)',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="true">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync" disabled>Sync</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source" data-target>Stop</button>
    </div>`,
    checks: [
      step('var(--play-action-stop-surface)', 'var(--play-action-stop-hover)'),
      shrink(0.97),
    ],
  },
  {
    family: 'Stop sharing under the hover lock',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="true" data-hover-locked="true">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync" disabled>Sync</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source" data-target>Stop</button>
    </div>`,
    // The lock freezes the surface only; a press still shrinks.
    checks: [{ property: 'background', states: steady('var(--motion-media-bg)') }, shrink(0.97)],
  },
  // Dialog pills: the surface stays, a layer of the label colour covers it.
  {
    family: 'Sign out (account window)',
    markup: `<div class="account-dialog-actions adaptive-action-group">
      <button type="button" class="dialog-secondary btn-label-compact" id="btn-account-logout" data-target>Sign out</button>
      <button type="button" class="dialog-secondary dialog-danger btn-label-compact" id="btn-account-delete">Delete account</button>
      <button type="button" class="dialog-primary account-dialog-account-close adaptive-action-group-full" id="btn-account-center-close">Close</button>
    </div>`,
    checks: dialogPill(SURFACE_2),
  },
  {
    family: 'Stay (grey dialog button beside a red leave action)',
    markup: leaveConfirmation('cancel'),
    checks: dialogPill(SURFACE_2),
  },
  {
    family: 'Leave (red primary of a leave confirmation)',
    markup: leaveConfirmation('leave'),
    checks: dialogPill(DIALOG_DANGER),
  },
  {
    family: 'Grey dialog button while disabled',
    markup: `<div class="dialog-actions"><button type="button" class="dialog-secondary" disabled data-target>Cancel</button></div>`,
    checks: stillDialogPill(SURFACE_2),
  },
  {
    family: 'Grey dialog button while aria-disabled',
    markup: `<div class="dialog-actions"><button type="button" class="dialog-secondary" aria-disabled="true" data-target>Cancel</button></div>`,
    checks: stillDialogPill(SURFACE_2),
  },
  {
    family: 'Delete account (red tint)',
    markup: `<div class="account-dialog-actions adaptive-action-group">
      <button type="button" class="dialog-secondary btn-label-compact" id="btn-account-logout">Sign out</button>
      <button type="button" class="dialog-secondary dialog-danger btn-label-compact" id="btn-account-delete" data-target>Delete account</button>
      <button type="button" class="dialog-primary account-dialog-account-close adaptive-action-group-full" id="btn-account-center-close">Close</button>
    </div>`,
    checks: dialogPill(DIALOG_DANGER),
  },
  {
    family: 'Close (blue, account window)',
    markup: `<div class="account-dialog-actions adaptive-action-group">
      <button type="button" class="dialog-secondary btn-label-compact" id="btn-account-logout">Sign out</button>
      <button type="button" class="dialog-secondary dialog-danger btn-label-compact" id="btn-account-delete">Delete account</button>
      <button type="button" class="dialog-primary account-dialog-account-close adaptive-action-group-full" id="btn-account-center-close" data-target>Close</button>
    </div>`,
    checks: dialogPill(BLUE),
  },
  {
    family: 'Copy and Move before a playlist is picked (disabled blue)',
    markup: `<div class="dialog-actions"><button type="button" class="dialog-primary" id="btn-playlist-transfer-copy" disabled data-target>Copy</button></div>`,
    checks: stillDialogPill(BLUE),
  },
  {
    family: 'Blue dialog button while aria-disabled',
    markup: `<div class="dialog-actions"><button type="button" class="dialog-primary" aria-disabled="true" data-target>OK</button></div>`,
    checks: stillDialogPill(BLUE),
  },

  // Other grey and white surface pills.
  {
    family: 'Join a room and the other setup grey pills',
    markup: `<div class="ob-actions"><button class="btn-ob-secondary" data-target>Join</button></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.97)],
  },
  {
    family: 'Please wait... (setup grey pill, disabled)',
    markup: `<div class="ob-actions"><button class="btn-ob-secondary" id="btn-setup-confirm" disabled data-target>Please wait...</button></div>`,
    checks: [{ property: 'background', states: steady(SURFACE_2) }, STILL],
  },
  {
    family: 'Go back circle (setup)',
    markup: `<div class="ob-actions"><button class="btn-ob-icon" id="btn-setup-back" data-target>Back</button></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.97)],
  },
  {
    family: 'Go back circle while a join runs (disabled)',
    markup: `<div class="ob-actions"><button class="btn-ob-icon" id="btn-setup-back" disabled data-target>Back</button></div>`,
    checks: [{ property: 'background', states: steady(SURFACE_2) }, STILL],
  },
  {
    family: 'Copy invite link',
    markup: `<div class="qr-container"><button type="button" class="btn-copy-invite-link" data-mode="copy" aria-disabled="false" data-target>Copy invite link</button></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.97)],
  },
  {
    family: 'Copy invite link after the room expired',
    markup: `<div class="qr-container"><button type="button" class="btn-copy-invite-link" data-mode="expired" aria-disabled="false" data-target>Copy invite link</button></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.97)],
  },
  {
    family: 'Reconnect (invite button while recovering, aria-disabled)',
    markup: `<div class="qr-container"><button type="button" class="btn-copy-invite-link" data-mode="recovering" aria-disabled="true" data-target>Reconnecting</button></div>`,
    checks: [{ property: 'background', states: steady('rgba(245, 158, 11, 0.08)') }, STILL],
  },
  {
    family: 'Manual sync nudge (-10, -1, +1, +10)',
    markup: `<div class="sync-nudge-row"><button class="sync-nudge-btn" id="btn-nudge-minus10" data-target>-10</button></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.94)],
  },
  {
    family: 'Manual sync Reset',
    markup: `<div class="sync-bottom-row adaptive-action-group"><button class="sync-reset-btn" id="btn-auto-sync" data-target>Reset</button><button class="sync-done-btn" id="btn-sync-done">Done</button></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.96)],
  },
  {
    family: 'LOGIN badge (signed out)',
    markup: `<div class="header-right"><button type="button" class="role-badge" id="role-badge" data-target><span id="role-text">LOGIN</span></button></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.94)],
  },
  {
    family: 'Selection bar Cancel circle',
    markup: `<div class="playlist-selection-bar"><button type="button" class="playlist-selection-action playlist-selection-cancel" data-target>Cancel</button></div>`,
    checks: [
      step(SURFACE_2, SURFACE_3),
      { property: 'scale', states: ['none', 'none', '0.94', '0.94'] },
    ],
  },
  {
    family: 'Media picker Close circle (720 to 1279px)',
    viewport: COMPACT,
    markup: `<div id="media-source-overlay"><div class="ob-actions"><button class="btn-ob-secondary flex-1" id="btn-close-media-popup" data-target>Close</button></div></div>`,
    checks: [
      step(SURFACE_2, SURFACE_3),
      shrink(0.97),
      {
        property: 'color',
        states: ['var(--text-sub)', 'var(--text-main)', 'var(--text-main)', 'var(--text-main)'],
      },
    ],
  },
  {
    family: 'Repeat, Shuffle and Add media circles when off',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn" id="btn-repeat" data-target>Repeat</button></div>`,
    checks: [
      { ...step(SURFACE_2, SURFACE_3), pseudo: '::before' },
      { property: 'background', states: steady('transparent') },
      shrink(0.9),
    ],
  },
  {
    family: 'Repeat when on (stays blue)',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn active" id="btn-repeat" data-target>Repeat</button></div>`,
    checks: [
      {
        property: 'background',
        pseudo: '::before',
        states: steady('var(--primary)'),
        palettes: { 'light more contrast': steady(BLUE) },
      },
      shrink(0.9),
    ],
  },
  {
    family: 'Repeat one when on (stays blue)',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn active-one" id="btn-repeat" data-target>Repeat</button></div>`,
    checks: [
      {
        property: 'background',
        pseudo: '::before',
        states: steady('var(--primary)'),
        palettes: { 'light more contrast': steady(BLUE) },
      },
      shrink(0.9),
    ],
  },
  {
    family: 'Repeat, Shuffle and Add media when a guest cannot use them (aria-disabled)',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn" id="btn-shuffle" aria-disabled="true" data-target>Shuffle</button></div>`,
    checks: [
      { property: 'background', pseudo: '::before', states: steady(SURFACE_2) },
      { property: 'background', states: steady('transparent') },
      STILL,
    ],
  },
  {
    family: 'System audio option a device cannot share (dimmed)',
    markup: DIMMED_SYSTEM_AUDIO,
    // No hover surface, lift or shadow, and no press surface or shrink.
    checks: [
      { property: 'background', states: steady(PLAY_SURFACE) },
      { property: 'box-shadow', states: steady('none') },
      STILL,
    ],
  },

  // Solid fills: the colour stays, a press only shrinks.
  {
    family: 'Create a room (blue setup pill)',
    markup: `<div class="ob-actions"><button class="btn-ob-primary" id="btn-setup-confirm" data-target>Start</button></div>`,
    checks: [{ property: 'background', states: steady(BLUE) }, shrink(0.97)],
  },
  {
    family: 'Joining... (blue setup pill, disabled)',
    markup: `<div class="ob-actions"><button class="btn-ob-primary" id="btn-setup-confirm" disabled data-target>Joining...</button></div>`,
    checks: [{ property: 'background', states: steady(BLUE) }, STILL],
  },
  {
    family: 'Signed-in nickname badge',
    markup: `<div class="header-right"><button type="button" class="role-badge account-authenticated" id="role-badge" data-target><span id="role-text">Nickname</span></button></div>`,
    checks: [{ property: 'background', states: steady(BLUE) }, shrink(0.94)],
  },
  {
    family: 'Manual sync Done (blue)',
    markup: `<div class="sync-bottom-row adaptive-action-group"><button class="sync-reset-btn" id="btn-auto-sync">Reset</button><button class="sync-done-btn" id="btn-sync-done" data-target>Done</button></div>`,
    checks: [{ property: 'background', states: steady(BLUE) }, shrink(0.96)],
  },
  {
    family: 'Demo play while loading (disabled)',
    markup: `<div class="demo-inline-transport"><button type="button" class="demo-play-button" disabled data-target>Play</button></div>`,
    checks: [{ property: 'background', states: steady('var(--text-main)') }, STILL],
  },
  {
    family: 'Demo play',
    markup: `<div class="demo-inline-transport"><button type="button" class="demo-play-button" data-target>Play</button></div>`,
    checks: [{ property: 'background', states: steady('var(--text-main)') }, shrink(0.92)],
  },

  // Tinted and red pills keep their own tints.
  {
    family: 'Accent action (Change nickname)',
    markup: `<div class="settings-section"><button class="accent-action-btn" id="btn-change-nickname" data-target>Change nickname</button></div>`,
    checks: [
      {
        property: 'background',
        states: [
          'rgba(0, 122, 255, 0.08)',
          'rgba(0, 122, 255, 0.12)',
          'rgba(0, 122, 255, 0.18)',
          'rgba(0, 122, 255, 0.18)',
        ],
      },
      shrink(0.97),
    ],
  },
  {
    family: 'Leave this session',
    markup: `<div class="settings-section"><button class="leave-session-btn" id="btn-leave-session" data-target>Leave</button></div>`,
    checks: [
      {
        property: 'background',
        states: [
          'var(--control-danger-pill)',
          'var(--control-danger-pill-hover)',
          'var(--control-danger-pill-press)',
          'var(--control-danger-pill-press)',
        ],
      },
      shrink(0.97),
    ],
  },

  // Choice chips and segments.
  {
    family: 'Settings choice chip',
    markup: `<div id="tab-settings"><div class="channel-grid" id="grid-reverb" role="group"><button type="button" class="ch-opt" aria-pressed="false" data-target>Studio</button><button type="button" class="ch-opt active" aria-pressed="true">Off</button></div></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.97)],
  },
  {
    family: 'Selected settings chip (keeps its tint)',
    markup: `<div id="tab-settings"><div class="channel-grid" id="grid-reverb" role="group"><button type="button" class="ch-opt">Studio</button><button type="button" class="ch-opt active" aria-pressed="true" data-target>Off</button></div></div>`,
    checks: [{ property: 'background', states: steady(SELECTED) }, shrink(0.97)],
  },
  {
    family: 'Settings chip in a group only room admins may change (locked)',
    markup: `<div id="tab-settings"><div class="channel-grid host-ctrl-locked" id="grid-reverb" role="group" aria-disabled="true"><button type="button" class="ch-opt" aria-pressed="false" data-target>Studio</button><button type="button" class="ch-opt active" aria-pressed="true">Off</button></div></div>`,
    checks: [{ property: 'background', states: steady(SURFACE_2) }, STILL],
  },
  {
    family: 'Selected chip in a locked group',
    markup: `<div id="tab-settings"><div class="channel-grid host-ctrl-locked" id="grid-eq" role="group" aria-disabled="true"><button type="button" class="ch-opt">Bright</button><button type="button" class="ch-opt active" aria-pressed="true" data-target>Off</button></div></div>`,
    checks: [{ property: 'background', states: steady(SELECTED) }, STILL],
  },
  {
    family: 'Demo effect choice',
    markup: `<div id="demo-overlay"><div class="demo-effects-content"><div class="demo-large-actions"><button type="button" class="ch-opt demo-choice" aria-pressed="false" data-target>Bass boost</button></div></div></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.97)],
  },
  {
    family: 'Selected demo effect choice',
    markup: `<div id="demo-overlay"><div class="demo-effects-content"><div class="demo-large-actions"><button type="button" class="ch-opt demo-choice" aria-pressed="true" data-target>Bass boost</button></div></div></div>`,
    checks: [{ property: 'background', states: steady(SELECTED) }, shrink(0.97)],
  },
  {
    family: 'Demo role switch',
    markup: `<div id="demo-overlay"><div class="demo-role-segmented" role="group"><button type="button" aria-pressed="false" data-target>Left</button><button type="button" aria-pressed="true">Bass</button></div></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.97)],
  },
  {
    family: 'Selected demo role',
    markup: `<div id="demo-overlay"><div class="demo-role-segmented" role="group"><button type="button" aria-pressed="false">Left</button><button type="button" aria-pressed="true" data-target>Bass</button></div></div>`,
    checks: [{ property: 'background', states: steady(SELECTED) }, shrink(0.97)],
  },
  {
    family: 'Demo step dot',
    markup: `<div id="demo-overlay"><div class="demo-step-nav"><button type="button" class="active" data-demo-step="1">1</button><button type="button" data-demo-step="2" data-target>2</button><button type="button" class="demo-step-next">Next</button></div></div>`,
    checks: [step(SURFACE_2, SURFACE_3), shrink(0.92)],
  },
  {
    family: 'Demo step dot folding away (is-collapsing)',
    markup: `<div id="demo-overlay"><div class="demo-step-nav"><button type="button" class="active" data-demo-step="1">1</button><button type="button" class="is-collapsing" data-demo-step="2" data-target>2</button><button type="button" class="demo-step-next">Next</button></div></div>`,
    checks: [{ property: 'background', states: steady(SURFACE_2) }, shrink(0.92)],
  },
  {
    family: 'Current demo step',
    markup: `<div id="demo-overlay"><div class="demo-step-nav"><button type="button" class="active" data-demo-step="1" data-target>1</button><button type="button" class="demo-step-next">Next</button></div></div>`,
    checks: [{ property: 'background', states: steady(SELECTED) }, shrink(0.92)],
  },
  {
    family: 'Demo Next (blue)',
    markup: `<div id="demo-overlay"><div class="demo-step-nav"><button type="button" class="active" data-demo-step="1">1</button><button type="button" class="demo-step-next" data-target>Next</button></div></div>`,
    checks: [{ property: 'background', states: steady(BLUE) }, shrink(0.92)],
  },
];

afterEach(() => {
  document.body.innerHTML = '';
  for (const name of ['data-theme', 'data-contrast', 'data-hover-pointer']) {
    document.documentElement.removeAttribute(name);
  }
});

function render(row: Row): Element {
  document.body.innerHTML = row.markup;
  const target = document.querySelector('[data-target]');
  if (!target) throw new Error(`${row.family}: no data-target`);
  return target;
}

function read(target: Element, check: Check, viewport: Viewport): string {
  const winner = cascade(target, check.pseudo ?? null, check.property, viewport);
  const value = winner?.declared.value ?? 'none';
  const shown = check.computed ? computedValue(target, value, viewport) : value;
  return shown.replace(/\s+/gu, ' ').trim();
}

describe('one hover and press model for shaped controls', () => {
  for (const row of ROWS) {
    it(`${row.family}: rest, mouse hover, mouse press and finger press`, () => {
      const target = render(row);
      const viewport = row.viewport ?? PHONE;
      const actual: Record<string, Record<string, Quad>> = {};
      const expected: Record<string, Record<string, Quad>> = {};
      for (const palette of PALETTES) {
        for (const check of row.checks) {
          const key = `${check.property}${check.pseudo ?? ''}`;
          const values = STATES.map((state) => {
            applyState(target, palette, state);
            return read(target, check, viewport);
          }) as unknown as Quad;
          (actual[palette] ??= {})[key] = values;
          (expected[palette] ??= {})[key] = check.palettes?.[palette] ?? check.states;
        }
      }
      expect(actual, row.family).toEqual(expected);
    });
  }

  it('changes a hover only through gated hover rules and a press only through plain press rules', () => {
    // Hover and press live in separate rules: Chromium 79 drops a whole rule
    // that mixes :where() with a plain selector, and a press rule must carry
    // its whole look for a finger, which never passes the gate. The same
    // holds in every palette, more contrast included.
    const offenders: string[] = [];
    for (const row of ROWS) {
      const target = render(row);
      const viewport = row.viewport ?? PHONE;
      for (const palette of PALETTES) {
        for (const check of row.checks) {
          for (const state of ['hover', 'touch'] as const) {
            applyState(target, palette, 'rest');
            const rest = cascade(target, check.pseudo ?? null, check.property, viewport);
            applyState(target, palette, state);
            const winner = cascade(target, check.pseudo ?? null, check.property, viewport);
            if (!winner || winner.site === rest?.site) continue;
            const selectors = winner.site.rule.selectors.map((s) => s.replace(/\s+/gu, ' ').trim());
            const where = `${row.family} ${palette} ${check.property}${check.pseudo ?? ''} ${state}: ${winner.site.file}:${winner.site.line}`;
            if (state === 'hover') {
              if (!selectors.every((s) => s.startsWith(GATE) && s.includes(':hover'))) {
                offenders.push(`${where} mixes its hover with other selectors`);
              }
            } else if (selectors.some((s) => s.includes(':where(') || s.includes(':hover'))) {
              offenders.push(`${where} mixes its press with a hover or :where()`);
            }
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('the play tab pair', () => {
  /** The one components-layer rule for this selector that sets `property`. */
  function componentRule(selector: string, property = 'transform'): Rule {
    const rules = SITES.filter(
      (site) =>
        site.selector === selector &&
        LAYERS[site.layer] === 'components' &&
        site.declarations.some((declared) => declared.prop === property),
    ).map((site) => site.rule);
    expect(rules, selector).toHaveLength(1);
    return rules[0]!;
  }

  function declarations(rule: Rule): string[] {
    const list: string[] = [];
    rule.each((node) => {
      if (node.type === 'decl') list.push(`${node.prop}: ${node.value.replace(/\s+/gu, ' ')}`);
    });
    return list;
  }

  it('presses Sync and Media at 0.97 and eases the shrink like the other pills', () => {
    expect(
      declarations(componentRule('.play-action-buttons :is(#btn-sync, #btn-media-source):active')),
    ).toEqual(['background: var(--surface-3)', 'transform: scale(0.97)', 'box-shadow: none']);
    const transition = declarations(
      componentRule('.play-action-buttons :is(#btn-sync, #btn-media-source)', 'transition'),
    ).find((declaration) => declaration.startsWith('transition:'));
    expect(transition).toContain('transform 0.2s var(--play-action-fade)');
  });

  it('keeps an unavailable Sync or Media at its resting surface and size', () => {
    // A syncing Sync is aria-disabled too (player-controls.ts), so this rule
    // also keeps a pending Sync still.
    expect(
      declarations(
        componentRule(
          ".play-action-buttons :is(#btn-sync, #btn-media-source)[aria-disabled='true']:active",
        ),
      ),
    ).toEqual(['background: var(--play-action-surface)', 'transform: none']);
  });

  it('never lifts Sync or Media on hover', () => {
    expect(
      declarations(
        componentRule(`${GATE} .play-action-buttons :is(#btn-sync, #btn-media-source):hover`),
      ),
    ).toEqual(['background: var(--surface-3)', 'transform: none', 'box-shadow: none']);
  });
});

describe('transitions that carry a press', () => {
  function transitionOf(markup: string, viewport: Viewport = PHONE): string {
    document.body.innerHTML = markup;
    const target = document.querySelector('[data-target]')!;
    applyState(target, 'dark', 'rest');
    return (
      cascade(target, null, 'transition', viewport)?.declared.value.replace(/\s+/gu, ' ') ?? ''
    );
  }

  it('eases the demo role switch and the compact media picker Close circle', () => {
    expect(
      transitionOf(
        `<div class="demo-role-segmented"><button type="button" aria-pressed="false" data-target>Left</button></div>`,
      ),
    ).toContain('transform 0.2s');
    expect(
      transitionOf(
        `<div id="media-source-overlay"><div class="ob-actions"><button class="btn-ob-secondary flex-1" id="btn-close-media-popup" data-target>Close</button></div></div>`,
        COMPACT,
      ),
    ).toContain('transform 0.2s');
  });

  it("keeps the chips' own transition (owner decision 2026-11-06)", () => {
    expect(
      transitionOf(
        `<div id="tab-settings"><div class="channel-grid"><button type="button" class="ch-opt" data-target>Studio</button></div></div>`,
      ),
    ).toBe('all 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)');
  });

  it('eases each dialog pill layer with the 0.18 s ease its surface change used', () => {
    for (const markup of [leaveConfirmation('cancel'), leaveConfirmation('leave')]) {
      document.body.innerHTML = markup;
      const target = document.querySelector('[data-target]')!;
      applyState(target, 'dark', 'rest');
      expect(
        cascade(target, '::before', 'transition', PHONE)?.declared.value.replace(/\s+/gu, ' '),
        target.className,
      ).toBe('opacity 0.18s ease');
    }
  });
});

describe('media picker options under reduced motion', () => {
  it('drops the hover lift and keeps the press shrink, like every other pill', () => {
    document.body.innerHTML = `<div id="media-source-overlay"><div class="setup-slot-list"><button class="file-select-btn btn-label-compact" id="btn-local-file" data-target>Local file</button></div></div>`;
    const target = document.querySelector('[data-target]')!;
    const viewport = { ...PHONE, reducedMotion: true };
    const values = STATES.map((state) => {
      applyState(target, 'dark', state);
      return cascade(target, null, 'transform', viewport)?.declared.value ?? 'none';
    });
    expect(values).toEqual(['none', 'none', 'scale(0.97)', 'scale(0.97)']);
  });

  it('keeps a share that is getting ready still, with or without reduced motion', () => {
    document.body.innerHTML = `<div id="media-source-overlay"><div class="setup-slot-list"><button class="file-select-btn btn-label-compact" id="btn-system-audio" aria-busy="true" aria-disabled="true" data-target>Preparing</button></div></div>`;
    const target = document.querySelector('[data-target]')!;
    for (const reducedMotion of [false, true]) {
      const values = STATES.map((state) => {
        applyState(target, 'dark', state);
        return cascade(target, null, 'transform', { ...PHONE, reducedMotion })?.declared.value;
      });
      expect(values, `reduced motion ${reducedMotion}`).toEqual(['none', 'none', 'none', 'none']);
    }
  });

  it('keeps the System audio option a device cannot share still, with or without reduced motion', () => {
    // Dimmed like every unavailable button, so it answers neither a hover nor
    // a press; its click still shows why in a toast.
    document.body.innerHTML = DIMMED_SYSTEM_AUDIO;
    const target = document.querySelector('[data-target]')!;
    for (const reducedMotion of [false, true]) {
      const viewport = { ...PHONE, reducedMotion };
      for (const palette of PALETTES) {
        const values = STATES.map((state) => {
          applyState(target, palette, state);
          return ['background', 'box-shadow', 'transform']
            .map((property) => cascade(target, null, property, viewport)?.declared.value ?? 'none')
            .join(' | ');
        });
        expect(values, `${palette}, reduced motion ${reducedMotion}`).toEqual(
          steady(`${PLAY_SURFACE} | none | none`),
        );
      }
    }
  });

  it('keeps the label of the System audio option a device cannot share at its resting colour', () => {
    // In dark the label takes the option's colour. In light the label spans
    // keep their own #444444, so the option's own colour shows nowhere.
    document.body.innerHTML = DIMMED_SYSTEM_AUDIO;
    const option = document.querySelector('[data-target]')!;
    const label = option.querySelector('.media-source-label-text')!;
    const expected: Record<Palette, string> = {
      dark: 'var(--text-sub)',
      light: '#444444',
      'dark more contrast': 'var(--text-sub)',
      'light more contrast': '#444444',
    };
    for (const palette of PALETTES) {
      const values = STATES.map((state) => {
        applyState(option, palette, state);
        const own = cascade(label, null, 'color', PHONE);
        return (own ?? cascade(option, null, 'color', PHONE))?.declared.value;
      });
      expect(values, palette).toEqual(steady(expected[palette]));
    }
  });
});

describe('the QR scan tile', () => {
  it('turns its icon blue on hover only while it can be used', () => {
    for (const disabled of [false, true]) {
      document.body.innerHTML = `<div class="setup-qr-stage"><button type="button" class="setup-qr-scan-button" ${disabled ? 'disabled' : ''} data-target>Scan</button></div>`;
      const target = document.querySelector('[data-target]')!;
      applyState(target, 'dark', 'hover');
      expect(cascade(target, null, 'color', PHONE)?.declared.value, `disabled ${disabled}`).toBe(
        disabled ? 'var(--text-main)' : 'var(--primary)',
      );
    }
  });
});

describe('an unavailable seek bar', () => {
  // A guest without playback control, or a player without media, gets an
  // aria-disabled seek bar that stays focusable. src/ui/range-drag.ts still
  // marks it .is-dragging and captures the pointer on a press, so a touch
  // drag can hold .is-dragging without :active.
  const TRACKS = ['::-webkit-slider-runnable-track', '::-moz-range-track'];

  function seekBar(attributes: string): Element {
    document.body.innerHTML = `<div class="progress-bar"><input type="range" id="seek-slider" ${attributes} data-target></div>`;
    return document.querySelector('[data-target]')!;
  }

  function readBar(target: Element, state: PointerState) {
    applyState(target, 'dark', state);
    return {
      fill: cascade(target, null, '--range-fill', PHONE)?.declared.value,
      tracks: TRACKS.map((pseudo) => cascade(target, pseudo, 'height', PHONE)?.declared.value),
    };
  }

  it('thickens and brightens a usable seek bar while it is pressed or dragged', () => {
    for (const attributes of [
      'aria-disabled="false"',
      'aria-disabled="false" class="is-dragging"',
    ]) {
      const target = seekBar(attributes);
      const dragging = attributes.includes('is-dragging');
      expect(readBar(target, 'rest'), attributes).toEqual({
        fill: dragging ? 'var(--range-fill-active)' : 'var(--range-fill-idle)',
        tracks: dragging ? ['8px', '8px'] : ['6px', '6px'],
      });
      for (const state of ['press', 'touch'] as const) {
        expect(readBar(target, state), `${attributes} ${state}`).toEqual({
          fill: 'var(--range-fill-active)',
          tracks: ['8px', '8px'],
        });
      }
    }
  });

  it('keeps an aria-disabled seek bar at rest under a press and a captured drag', () => {
    for (const attributes of ['aria-disabled="true"', 'aria-disabled="true" class="is-dragging"']) {
      const target = seekBar(attributes);
      for (const state of STATES) {
        expect(readBar(target, state), `${attributes} ${state}`).toEqual({
          fill: 'var(--range-fill-idle)',
          tracks: ['6px', '6px'],
        });
      }
    }
  });

  it('resets each engine track in its own rule', () => {
    // A selector list naming both engines' pseudo-elements is dropped whole
    // by each engine, which knows only its own.
    const mixed = SITES.filter(
      (site) =>
        site.rule.selectors.some((s) => s.includes('::-webkit-')) &&
        site.rule.selectors.some((s) => s.includes('::-moz-')),
    ).map((site) => `${site.file}:${site.line}`);
    expect([...new Set(mixed)]).toEqual([]);
  });
});

describe('dialog pills answer with one layer of their label colour', () => {
  /** A secondary pill's 1px border is covered by a ring of the layer. */
  const RING = '0 0 0 1px currentColor';
  /** Grey and red secondary pills, blue and red primary pills. */
  const PILLS = [
    { name: 'grey Stay', markup: leaveConfirmation('cancel'), ring: RING },
    { name: 'red Leave', markup: leaveConfirmation('leave'), ring: 'none' },
    {
      name: 'red Delete account',
      markup: `<div class="account-dialog-actions adaptive-action-group"><button type="button" class="dialog-secondary dialog-danger btn-label-compact" id="btn-account-delete" data-target>Delete account</button></div>`,
      ring: RING,
    },
    {
      name: 'blue OK',
      markup: `<div class="dialog-actions"><button type="button" class="dialog-primary" id="btn-dialog-ok" data-target>OK</button></div>`,
      ring: 'none',
    },
  ] as const;

  it('changes no dialog pill surface on a hover or a press', () => {
    // Only the layer changes (owner decision 2026-12-10): the grey step to
    // --surface-3 and the red hover and press tints are gone, so no rule
    // switches a dialog pill's own background under :hover or :active.
    const offenders = SITES.filter(
      (site) =>
        site.pseudo === null &&
        /\.dialog-(?:primary|secondary)(?![\w-])/u.test(site.selector) &&
        /:(?:hover|active)\b/u.test(site.selector) &&
        site.declarations.some((d) => d.prop === 'background' || d.prop === 'background-color'),
    ).map((site) => `${site.file}:${site.line} ${site.selector}`);
    expect(offenders).toEqual([]);
  });

  it('draws the layer over the surface and under the label, in the label colour', () => {
    // The pill is its own stacking context, so the layer's z-index -1 puts it
    // above the pill's background and below its label. The layer fills the
    // padding box; a secondary pill's 1px border (transparent in the default
    // palettes, so the surface shows through it) takes a 1px ring of the same
    // layer, so no resting ring is left at the edge. A spread shadow, unlike
    // a larger box, leaves the pill's scroll size alone.
    for (const pill of PILLS) {
      document.body.innerHTML = pill.markup;
      const target = document.querySelector('[data-target]')!;
      const expected = {
        position: 'relative',
        isolation: 'isolate',
        '::before position': 'absolute',
        '::before z-index': '-1',
        '::before top': '0',
        '::before right': '0',
        '::before bottom': '0',
        '::before left': '0',
        '::before border-radius': 'inherit',
        '::before background': 'currentColor',
        '::before box-shadow': pill.ring,
        '::before pointer-events': 'none',
      };
      for (const palette of PALETTES) {
        for (const state of STATES) {
          applyState(target, palette, state);
          const actual = Object.fromEntries(
            Object.keys(expected).map((key) => {
              const [pseudo, property] = key.startsWith('::before ')
                ? ['::before', key.slice('::before '.length)]
                : [null, key];
              return [key, cascade(target, pseudo, property, PHONE)?.declared.value ?? 'none'];
            }),
          );
          expect(actual, `${pill.name} ${palette} ${state}`).toEqual(expected);
        }
      }
    }
  });

  it('keeps the layer off in forced colours, where the system colours own the states', () => {
    const viewport: Viewport = { ...PHONE, forcedColors: true };
    for (const pill of PILLS) {
      document.body.innerHTML = pill.markup;
      const target = document.querySelector('[data-target]')!;
      const values = STATES.map((state) => {
        applyState(target, 'dark', state);
        return cascade(target, '::before', 'content', viewport)?.declared.value ?? 'none';
      });
      expect(values, pill.name).toEqual(steady('none'));
    }
  });

  it('gives no rule that names .dialog-danger a transform', () => {
    // button-label-contract.test.ts lets a .dialog-danger rule set colours and
    // transitions only: a red pill shrinks with the shared press rule.
    const offenders = SITES.filter(
      (site) =>
        site.selector.includes('.dialog-danger') &&
        site.declarations.some((d) => d.prop === 'transform' || d.prop === 'scale'),
    ).map((site) => `${site.file}:${site.line} ${site.selector}`);
    expect(offenders).toEqual([]);
  });

  it('keeps every dialog pill label at 4.5:1 or more in more contrast, at rest, hovered and pressed', () => {
    // The layer is the label colour, so it moves the surface towards the
    // label. More contrast keeps 4.5:1 for every label (owner rule
    // 2026-10-27; the default palettes do not chase it), so there a press
    // shows the hover's 8% layer: at 12% the red labels read 4.33:1 in dark.
    // Each ratio reads the label against what the pill paints under it: its
    // surface over the dialog panel, then the layer over both, composited in
    // sRGB as browsers paint them. More contrast comes from the app setting
    // or from the OS preference, and both show the same layer.
    const routes = [
      { name: 'app setting', os: false },
      { name: 'OS preference', os: true },
    ];
    const ratios: Record<string, string[]> = {};
    const layers: Record<string, string[]> = {};
    const below: string[] = [];
    for (const palette of PALETTES) {
      const more = palette.endsWith('more contrast');
      for (const route of more ? routes : routes.slice(0, 1)) {
        const viewport: Viewport = { ...PHONE, prefersContrast: route.os };
        for (const pill of PILLS) {
          document.body.innerHTML = `<div class="dialog">${pill.markup}</div>`;
          const dialog = document.querySelector('.dialog')!;
          const target = document.querySelector('[data-target]')!;
          const name = more ? `${palette} (${route.name}) ${pill.name}` : `${palette} ${pill.name}`;
          const value = (element: Element, pseudo: string | null, property: string): string =>
            computedValue(
              element,
              cascade(element, pseudo, property, viewport)?.declared.value ?? 'none',
              viewport,
            ).trim();
          ratios[name] = [];
          layers[name] = [];
          for (const state of STATES) {
            applyState(target, palette, state);
            if (route.os) document.documentElement.removeAttribute('data-contrast');
            const label = rgba(value(target, null, 'color'));
            const panel = rgba(value(dialog, null, 'background'));
            expect(label[3], `${name} ${state}: an opaque label`).toBe(1);
            expect(panel[3], `${name} ${state}: an opaque panel`).toBe(1);
            expect(value(target, '::before', 'background'), `${name} layer paint`).toBe(
              'currentColor',
            );
            const layer = value(target, '::before', 'opacity');
            const surface = over(rgba(value(target, null, 'background')), panel);
            const painted = over([label[0], label[1], label[2], Number(layer)], surface);
            const ratio = contrastRatio(label, painted);
            ratios[name].push(ratio.toFixed(2));
            layers[name].push(layer);
            if (more && ratio < 4.5) below.push(`${name} ${state}: ${ratio.toFixed(2)}:1`);
          }
        }
      }
    }
    // Four pills in dark, light and both more-contrast palettes by both routes.
    expect(Object.keys(ratios)).toHaveLength(24);
    expect(below, JSON.stringify(ratios, null, 1)).toEqual([]);
    for (const [name, opacities] of Object.entries(layers)) {
      expect(opacities, name).toEqual(
        name.includes('more contrast') ? [...MORE_CONTRAST_LAYER] : ['0', '0.08', '0.12', '0.12'],
      );
    }
  });
});

/** sRGB channels from 0 to 255 and the alpha of a hex, rgb() or rgba() colour. */
function rgba(colour: string): [number, number, number, number] {
  const value = colour.trim().toLowerCase();
  if (value === 'transparent') return [0, 0, 0, 0];
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/u.exec(value)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex;
    const [red, green, blue] = [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16));
    return [red!, green!, blue!, 1];
  }
  const channels = /^rgba?\(([^)]*)\)$/u
    .exec(value)?.[1]
    ?.split(/[\s,/]+/u)
    .filter(Boolean)
    .map(Number);
  if (!channels || channels.length < 3 || channels.some(Number.isNaN)) {
    throw new Error(`Unsupported colour ${colour}`);
  }
  return [channels[0]!, channels[1]!, channels[2]!, channels[3] ?? 1];
}

/** `top`, with its alpha, painted over the opaque `under`, in sRGB. */
function over(top: readonly number[], under: readonly number[]): number[] {
  const alpha = top[3] ?? 1;
  return [0, 1, 2].map((channel) => top[channel]! * alpha + under[channel]! * (1 - alpha));
}

/** The WCAG 2 contrast ratio of two opaque sRGB colours. */
function contrastRatio(first: readonly number[], second: readonly number[]): number {
  const luminance = (colour: readonly number[]): number => {
    const [red, green, blue] = [0, 1, 2]
      .map((channel) => colour[channel]! / 255)
      .map((channel) =>
        channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
      );
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter! + 0.05) / (darker! + 0.05);
}
