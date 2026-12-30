/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compare, selectorSpecificity, type Specificity } from '@csstools/selector-specificity';
import { parse as parseCss, type AtRule, type Node as CssNode, type Rule } from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { afterEach, describe, expect, it } from 'vitest';
import { compileButtonColors } from '../../../scripts/button-colors.mts';

/**
 * One hover and press model for every control with its own visible shape
 * (owner request 2026-12-09: Sync and Media and the choice chips changed
 * colour on hover but showed no press, and Sign out showed no hover beside
 * Delete account).
 *
 * - Every visible shape uses the hover and press tokens of its resting
 *   surface. Their painted OKLCH lightness moves about 0.03, including blue
 *   fills and selected controls (owner decision 2026-12-10).
 * - A press keeps that step and shrinks every scaling action to 98%.
 * - A dialog pill retains its generated ::before at opacity zero in every
 *   state, preserving the resting label rasterization. Its surface changes
 *   through colour tokens, without a label-colour veil.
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
    const sheet = parseCss(readFileSync(resolve(file), 'utf8'));
    compileButtonColors(sheet);
    sheet.walkRules((rule) => {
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
  if (name === 'container' || name === 'starting-style') return false;
  if (name === 'supports') {
    const test = params.replace(/\s+/gu, '');
    // Every engine this model runs on knows these, and none is an iPhone.
    if (test === '(-webkit-touch-callout:none)') return false;
    if (
      !/^(?:not)?(?:selector\(:(?:where|has)\(\*\)\)|\((?:inset:0|height:1dvh|word-break:auto-phrase)\))$/u.test(
        test,
      )
    ) {
      throw new Error(`Unsupported condition ${condition}`);
    }
    return !test.startsWith('not');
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

/** The round play button of the play tab, between previous and next. */
const PLAY_FAB = `<div class="play-btn-group"><button class="play-fab" id="play-btn" data-target>Play</button></div>`;

const SURFACE_2 = 'var(--surface-2)';
const SURFACE_HOVER = 'var(--surface-2-hover)';
const PLAY_HOVER = 'var(--play-action-surface-hover)';
const PLAY_SURFACE = 'var(--play-action-surface)';
const SELECTED = 'var(--control-active)';
const BLUE = 'var(--primary-filled)';

function steady(value: string): Quad {
  return [value, value, value, value];
}

/** A surface that rises one step on hover and keeps it through a press. */
function step(rest: string, up: string): Check {
  const press = up === 'var(--play-action-stop-hover)' ? up : up.replace('-hover)', '-press)');
  return { property: 'background', states: [rest, up, press, press] };
}

/** A press shrink, never a hover lift. */
const SHRINK: Check = {
  property: 'transform',
  computed: true,
  states: ['none', 'none', 'scale(0.98)', 'scale(0.98)'],
};

const STILL: Check = { property: 'transform', states: steady('none') };
const FLAT: Check = { property: 'box-shadow', states: steady('none') };
const CARD_SHADOW: Check = {
  ...FLAT,
  palettes: { light: ['var(--shadow-card)', 'var(--shadow-card)', 'none', 'none'] },
};

const DIALOG_DANGER = 'var(--control-danger-dialog)';

/** Keep the generated layer, including on usable pills, but never paint it. */
const CLEAR_LAYER: readonly Check[] = [
  { property: 'content', pseudo: '::before', states: steady("''") },
  { property: 'opacity', pseudo: '::before', computed: true, states: steady('0') },
];

/** A dialog pill uses its own surface pair and the existing press shrink. */
function dialogPill(rest: string): Check[] {
  return [step(rest, rest.replace(')', '-hover)')), ...CLEAR_LAYER, SHRINK];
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
  {
    family: 'Startup failure Retry',
    markup: `<div class="bootstrap-failure"><div class="dialog"><form class="dialog-actions adaptive-action-group">
      <button type="submit" class="dialog-primary" id="bootstrap-retry" data-target>Retry</button></form></div></div>`,
    checks: dialogPill(BLUE),
  },
  {
    family: 'Diagnostics Close',
    markup: `<div class="debug-memory-overlay onboarding-diagnostics-overlay"><button class="onboarding-diagnostics-action" data-target>CLOSE</button></div>`,
    checks: [step('var(--diagnostics-action)', 'var(--diagnostics-action-hover)')],
  },
  {
    family: 'Diagnostics action while disabled',
    markup: `<div class="debug-memory-overlay onboarding-diagnostics-overlay"><button class="onboarding-diagnostics-action" disabled data-target>COPY</button></div>`,
    checks: [{ property: 'background', states: steady('var(--diagnostics-action)') }, STILL],
  },
  {
    // The browser keeps the 10% alpha of the forced surface, so a hover or
    // press colour that is not the resting one would fill the button.
    family: 'Diagnostics Close in forced colours',
    viewport: { ...PHONE, forcedColors: true },
    markup: `<div class="debug-memory-overlay onboarding-diagnostics-overlay"><button class="onboarding-diagnostics-action" data-target>CLOSE</button></div>`,
    checks: [
      { property: 'background', computed: true, states: steady('rgba(255, 255, 255, 0.1)') },
    ],
  },
  {
    family: 'Google sign-in keeps its brand fill and changes by its own pair',
    markup: `<button class="account-google-button" data-target>Continue with Google</button>`,
    checks: [step('var(--google-button)', 'var(--google-button-hover)'), SHRINK],
  },
  // Grey and white surface pills.
  {
    family: 'Chat preview (play tab)',
    markup: '<button class="chat-preview-btn" id="chat-preview-btn" data-target>Chat</button>',
    checks: [step(PLAY_SURFACE, PLAY_HOVER), SHRINK, CARD_SHADOW],
  },
  {
    family: 'Sync (play tab)',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="false">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync" data-target>Sync</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source">Media</button>
    </div>`,
    checks: [step(PLAY_SURFACE, PLAY_HOVER), SHRINK, CARD_SHADOW],
  },
  {
    family: 'Media (play tab)',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="false">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync">Sync</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source" data-target>Media</button>
    </div>`,
    checks: [step(PLAY_SURFACE, PLAY_HOVER), SHRINK, CARD_SHADOW],
  },
  {
    family: 'Sync while unavailable or syncing (aria-disabled)',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="false">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync" aria-disabled="true" aria-busy="true" data-target>Syncing</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source">Media</button>
    </div>`,
    checks: [{ property: 'background', states: steady(PLAY_SURFACE) }, STILL, FLAT],
  },
  {
    family: 'Media while unavailable (aria-disabled)',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="false">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync">Sync</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source" aria-disabled="true" data-target>Media</button>
    </div>`,
    checks: [{ property: 'background', states: steady(PLAY_SURFACE) }, STILL, FLAT],
  },
  {
    family: 'Stop sharing (Media while sharing)',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="true">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync" disabled>Sync</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source" data-target>Stop</button>
    </div>`,
    checks: [
      step('var(--play-action-stop-surface)', 'var(--play-action-stop-hover)'),
      SHRINK,
      CARD_SHADOW,
    ],
  },
  {
    family: 'Stop sharing under the hover lock',
    markup: `<div class="play-action-buttons play-actions-row" data-sharing="true" data-hover-locked="true">
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync" disabled>Sync</button>
      <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source" data-target>Stop</button>
    </div>`,
    // The lock freezes the surface only; a press still shrinks.
    checks: [
      { property: 'background', states: steady('var(--motion-media-bg)') },
      SHRINK,
      CARD_SHADOW,
    ],
  },
  // Dialog pills share the surface pairs and keep the clear generated layer.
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
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'Please wait... (setup grey pill, disabled)',
    markup: `<div class="ob-actions"><button class="btn-ob-secondary" id="btn-setup-confirm" disabled data-target>Please wait...</button></div>`,
    checks: [{ property: 'background', states: steady(SURFACE_2) }, STILL],
  },
  {
    family: 'Go back circle (setup)',
    markup: `<div class="ob-actions"><button class="btn-ob-icon" id="btn-setup-back" data-target>Back</button></div>`,
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'Go back circle (disabled)',
    markup: `<div class="ob-actions"><button class="btn-ob-icon" id="btn-setup-back" disabled data-target>Back</button></div>`,
    checks: [{ property: 'background', states: steady(SURFACE_2) }, STILL],
  },
  {
    family: 'Copy invite link',
    markup: `<div class="qr-container"><button type="button" class="btn-copy-invite-link" data-mode="copy" aria-disabled="false" data-target>Copy invite link</button></div>`,
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'Copy invite link after the room expired',
    markup: `<div class="qr-container"><button type="button" class="btn-copy-invite-link" data-mode="expired" aria-disabled="false" data-target>Copy invite link</button></div>`,
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'Reconnect (invite button while recovering, aria-disabled)',
    markup: `<div class="qr-container"><button type="button" class="btn-copy-invite-link" data-mode="recovering" aria-disabled="true" data-target>Reconnecting</button></div>`,
    checks: [{ property: 'background', states: steady('var(--warning-tint)') }, STILL],
  },
  {
    family: 'Manual sync nudge (-10, -1, +1, +10)',
    markup: `<div class="sync-nudge-row"><button class="sync-nudge-btn" id="btn-nudge-minus10" data-target>-10</button></div>`,
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'Manual sync Reset',
    markup: `<div class="sync-bottom-row adaptive-action-group"><button class="sync-reset-btn" id="btn-auto-sync" data-target>Reset</button><button class="sync-done-btn" id="btn-sync-done">Done</button></div>`,
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'LOGIN badge (signed out)',
    markup: `<div class="header-right"><button type="button" class="role-badge" id="role-badge" data-target><span id="role-text">LOGIN</span></button></div>`,
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'Selection bar Cancel circle',
    markup: `<div class="playlist-selection-bar"><button type="button" class="playlist-selection-action playlist-selection-cancel" data-target>Cancel</button></div>`,
    checks: [
      step(SURFACE_2, SURFACE_HOVER),
      { property: 'scale', computed: true, states: ['none', 'none', '0.98', '0.98'] },
    ],
  },
  {
    family: 'Media picker Close circle (720 to 1279px)',
    viewport: COMPACT,
    markup: `<div id="media-source-overlay"><div class="ob-actions"><button class="btn-ob-secondary flex-1" id="btn-close-media-popup" data-target>Close</button></div></div>`,
    checks: [
      step(SURFACE_2, SURFACE_HOVER),
      SHRINK,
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
      { ...step(SURFACE_2, SURFACE_HOVER), pseudo: '::before' },
      { property: 'background', states: steady('transparent') },
      SHRINK,
    ],
  },
  {
    family: 'Repeat when on (stays blue)',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn active" id="btn-repeat" data-target>Repeat</button></div>`,
    checks: [
      {
        property: 'background',
        pseudo: '::before',
        states: [
          'var(--primary)',
          'var(--primary-hover)',
          'var(--primary-press)',
          'var(--primary-press)',
        ],
        palettes: {
          'light more contrast': [
            BLUE,
            'var(--primary-hover)',
            'var(--primary-press)',
            'var(--primary-press)',
          ],
        },
      },
      SHRINK,
    ],
  },
  {
    family: 'Repeat one when on (stays blue)',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn active-one" id="btn-repeat" data-target>Repeat</button></div>`,
    checks: [
      {
        property: 'background',
        pseudo: '::before',
        states: [
          'var(--primary)',
          'var(--primary-hover)',
          'var(--primary-press)',
          'var(--primary-press)',
        ],
        palettes: {
          'light more contrast': [
            BLUE,
            'var(--primary-hover)',
            'var(--primary-press)',
            'var(--primary-press)',
          ],
        },
      },
      SHRINK,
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
    checks: [{ property: 'background', states: steady(PLAY_SURFACE) }, STILL, FLAT],
  },

  // Solid fills use a colour pair too, with their existing press shrink.
  {
    family: 'Create a room (blue setup pill)',
    markup: `<div class="ob-actions"><button class="btn-ob-primary" id="btn-setup-confirm" data-target>Start</button></div>`,
    checks: [step(BLUE, 'var(--primary-filled-hover)'), SHRINK],
  },
  {
    family: 'Joining... (blue setup pill, disabled)',
    markup: `<div class="ob-actions"><button class="btn-ob-primary" id="btn-setup-confirm" disabled data-target>Joining...</button></div>`,
    checks: [{ property: 'background', states: steady(BLUE) }, STILL],
  },
  {
    family: 'Signed-in nickname badge',
    markup: `<div class="header-right"><button type="button" class="role-badge account-authenticated" id="role-badge" data-target><span id="role-text">Nickname</span></button></div>`,
    checks: [step(BLUE, 'var(--primary-filled-hover)'), SHRINK],
  },
  {
    family: 'Manual sync Done (blue)',
    markup: `<div class="sync-bottom-row adaptive-action-group"><button class="sync-reset-btn" id="btn-auto-sync">Reset</button><button class="sync-done-btn" id="btn-sync-done" data-target>Done</button></div>`,
    checks: [step(BLUE, 'var(--primary-filled-hover)'), SHRINK],
  },
  {
    family: 'Demo play while loading (disabled)',
    markup: `<div class="demo-controls-expanded"><div class="demo-inline-controls"><div class="demo-inline-transport"><button type="button" class="demo-play-button" disabled data-target>Play</button></div></div></div>`,
    checks: [{ property: 'background', states: steady('transparent') }, STILL],
  },
  {
    family: 'Demo play (icon only)',
    markup: `<div class="demo-controls-expanded"><div class="demo-inline-controls"><div class="demo-inline-transport"><button type="button" class="demo-play-button" data-target>Play</button></div></div></div>`,
    checks: [{ property: 'background', states: steady('transparent') }, SHRINK],
  },
  {
    // A mouse press shows the press token as a finger's does: it is the hover
    // colour in every palette, but Highlight in forced colours.
    family: 'Play button',
    markup: PLAY_FAB,
    checks: [
      {
        property: 'background',
        states: [
          'var(--play-fab-bg-idle)',
          'var(--play-fab-bg-hover)',
          'var(--play-fab-bg-active)',
          'var(--play-fab-bg-active)',
        ],
      },
      SHRINK,
    ],
  },
  {
    family: 'Play button in forced colours',
    viewport: { ...PHONE, forcedColors: true },
    markup: PLAY_FAB,
    checks: [
      {
        property: 'background',
        computed: true,
        states: ['ButtonFace', 'ButtonFace', 'Highlight', 'Highlight'],
      },
      SHRINK,
    ],
  },
  {
    family: 'Play button without media to play (aria-disabled)',
    markup: PLAY_FAB.replace('data-target', 'aria-disabled="true" data-target'),
    checks: [{ property: 'background', states: steady('var(--play-fab-bg-disabled)') }, STILL],
  },
  {
    // Like the play button, a mouse press reads the press token, not the hover one.
    family: 'Chat YouTube card',
    markup: `<div class="chat-group mine"><div class="chat-row"><div class="chat-bubble mine has-youtube"><div class="chat-text"><button type="button" class="chat-youtube-btn" data-target>YouTube</button></div></div></div></div>`,
    checks: [step('var(--youtube-filled)', 'var(--youtube-filled-hover)'), SHRINK],
  },

  // Tinted and red pills keep their own tints.
  {
    family: 'Accent action (Change nickname)',
    markup: `<div class="settings-section"><button class="accent-action-btn" id="btn-change-nickname" data-target>Change nickname</button></div>`,
    checks: [
      {
        property: 'background',
        states: [
          'var(--accent-action)',
          'var(--accent-action-hover)',
          'var(--accent-action-press)',
          'var(--accent-action-press)',
        ],
      },
      SHRINK,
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
      SHRINK,
    ],
  },

  // Choice chips and segments.
  {
    family: 'Settings choice chip',
    markup: `<div id="tab-settings"><div class="channel-grid" id="grid-reverb" role="group"><button type="button" class="ch-opt" aria-pressed="false" data-target>Studio</button><button type="button" class="ch-opt active" aria-pressed="true">Off</button></div></div>`,
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'Selected settings chip',
    markup: `<div id="tab-settings"><div class="channel-grid" id="grid-reverb" role="group"><button type="button" class="ch-opt">Studio</button><button type="button" class="ch-opt active" aria-pressed="true" data-target>Off</button></div></div>`,
    checks: [step(SELECTED, 'var(--control-active-hover)'), SHRINK],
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
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'Selected demo effect choice',
    markup: `<div id="demo-overlay"><div class="demo-effects-content"><div class="demo-large-actions"><button type="button" class="ch-opt demo-choice" aria-pressed="true" data-target>Bass boost</button></div></div></div>`,
    checks: [step(SELECTED, 'var(--control-active-hover)'), SHRINK],
  },
  {
    family: 'Demo role switch',
    markup: `<div id="demo-overlay"><div class="demo-role-segmented" role="group"><button type="button" aria-pressed="false" data-target>Left</button><button type="button" aria-pressed="true">Bass</button></div></div>`,
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'Selected demo role',
    markup: `<div id="demo-overlay"><div class="demo-role-segmented" role="group"><button type="button" aria-pressed="false">Left</button><button type="button" aria-pressed="true" data-target>Bass</button></div></div>`,
    checks: [step(SELECTED, 'var(--control-active-hover)'), SHRINK],
  },
  {
    family: 'Demo step dot',
    markup: `<div id="demo-overlay"><div class="demo-step-nav"><button type="button" class="active" data-demo-step="1">1</button><button type="button" data-demo-step="2" data-target>2</button><button type="button" class="demo-step-next">Next</button></div></div>`,
    checks: [step(SURFACE_2, SURFACE_HOVER), SHRINK],
  },
  {
    family: 'Demo step dot folding away (is-collapsing)',
    markup: `<div id="demo-overlay"><div class="demo-step-nav"><button type="button" class="active" data-demo-step="1">1</button><button type="button" class="is-collapsing" data-demo-step="2" data-target>2</button><button type="button" class="demo-step-next">Next</button></div></div>`,
    checks: [{ property: 'background', states: steady(SURFACE_2) }, SHRINK],
  },
  {
    family: 'Current demo step',
    markup: `<div id="demo-overlay"><div class="demo-step-nav"><button type="button" class="active" data-demo-step="1" data-target>1</button><button type="button" class="demo-step-next">Next</button></div></div>`,
    checks: [step(SELECTED, 'var(--control-active-hover)'), SHRINK],
  },
  {
    family: 'Demo Next (blue)',
    markup: `<div id="demo-overlay"><div class="demo-step-nav"><button type="button" class="active" data-demo-step="1">1</button><button type="button" class="demo-step-next" data-target>Next</button></div></div>`,
    checks: [step(BLUE, 'var(--primary-filled-hover)'), SHRINK],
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
    const normalized = selectorProcessor.processSync(selector, { lossless: false });
    const rules = SITES.filter(
      (site) =>
        selectorProcessor.processSync(site.selector, { lossless: false }) === normalized &&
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

  it('presses Sync and Media at the shared scale and eases the shrink like the other pills', () => {
    expect(
      declarations(
        componentRule(
          ".play-action-buttons :is(#btn-sync, #btn-media-source):not(:disabled):not([aria-disabled='true']):not([aria-busy='true']):is(:active, [data-touch-pressed])",
        ),
      ),
    ).toEqual([
      'background: var(--play-action-surface-press)',
      'transform: scale(var(--press-scale))',
    ]);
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
        componentRule(
          `${GATE} .play-action-buttons :is(#btn-sync, #btn-media-source):not(:disabled):not([aria-disabled='true']):not([aria-busy='true']):hover`,
        ),
      ),
    ).toEqual([
      'background: var(--play-action-surface-hover)',
      'transform: none',
      'box-shadow: none',
    ]);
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

  it('preserves the retained dialog layer transition', () => {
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

describe('standalone controls use the shared press scale', () => {
  it.each([
    'ctrl-btn',
    'fullscreen-btn',
    'header-help-btn',
    'subtab-pill',
    'ob-dot',
    'chat-pinned-notice-dismiss',
    'expand-toggle',
    'device-expand-toggle',
    'btn-kick-device',
    'btn-kick-physical-device',
    'pro-upload-cancel',
    'language-option',
  ])('%s scales only while enabled and held', (className) => {
    const button = document.createElement('button');
    button.className = className;
    document.body.append(button);
    for (const viewport of [PHONE, COMPACT, { width: 1440, height: 900 }]) {
      const sizes = STATES.map((state) => {
        applyState(button, 'light', state);
        return read(button, SHRINK, viewport);
      });
      expect(sizes).toEqual(SHRINK.states);
      for (const attr of ['disabled', 'aria-disabled', 'aria-busy']) {
        button.setAttribute(attr, 'true');
        expect(read(button, SHRINK, viewport), attr).toBe('none');
        button.removeAttribute(attr);
      }
    }
  });
});

describe('rows and quiet buttons', () => {
  /** The value a property takes at rest, under a mouse, a mouse press and a finger. */
  const states = (markup: string, property: string): Quad => {
    document.body.innerHTML = markup;
    const target = document.querySelector('[data-target]')!;
    return STATES.map((state) => {
      applyState(target, 'light', state);
      return cascade(target, null, property, PHONE)?.declared.value ?? 'none';
    }) as unknown as Quad;
  };

  it('tints a video row of an open YouTube playlist under a press, as a track row', () => {
    expect(
      states('<li class="sub-track-item" data-sub-index="0" data-target></li>', 'background'),
    ).toEqual(['none', SURFACE_2, SURFACE_2, SURFACE_2]);
  });

  it.each([
    ['member device row', '<li class="device-row" data-target></li>'],
    ['administrator row', '<li class="device-row administrator-row" data-target></li>'],
    ['row of one of several devices', '<li class="device-subrow" data-target></li>'],
    ['uploading row', '<div class="track-item pro-upload-row" data-target></div>'],
    ['loading row of a playlist', '<li class="sub-track-item loading" data-target></li>'],
    ['failed row of a playlist', '<li class="sub-track-item error" data-target></li>'],
  ])('leaves the %s as it is, since it does nothing', (_name, markup) => {
    for (const property of ['background', 'color']) {
      expect(new Set(states(markup, property)).size, property).toBe(1);
    }
    expect(states(markup, 'cursor')[1]).not.toBe('pointer');
  });

  it('shows a mouse press on Select all and on the settings sync mark', () => {
    expect(
      states('<button class="playlist-selection-toggle" data-target></button>', 'opacity'),
    ).toEqual(['none', '0.8', '0.6', '0.6']);
    expect(
      states('<button class="settings-sync-indicator" data-target></button>', 'transform'),
    ).toEqual([
      'translateY(-50%)',
      'translateY(-50%)',
      'translateY(-50%) scale(var(--press-scale))',
      'translateY(-50%) scale(var(--press-scale))',
    ]);
  });
});

describe('permission switches', () => {
  const states = (row: string, target: string): (string | undefined)[] => {
    document.body.innerHTML = `
      <button class="room-password-toggle" role="switch" aria-checked="${row.includes('"true"')}"></button>
      <button class="administrator-permission-row" role="switch" ${row}><span class="administrator-permission-toggle"></span></button>`;
    const control = document.querySelector(target)!;
    const surface = control.querySelector('.administrator-permission-toggle') ?? control;
    return STATES.map((state) => {
      applyState(control, 'light', state);
      return cascade(surface, null, 'background', PHONE)?.declared.value;
    });
  };

  it.each(['aria-checked="false"', 'aria-checked="true"'])(
    'answer the pointer as the room password switch does (%s)',
    (checked) => {
      const row = states(checked, '.administrator-permission-row');
      expect(new Set(row).size).toBe(3);
      expect(row).toEqual(states(checked, '.room-password-toggle'));
    },
  );

  it('stay still for a permission included by default', () => {
    for (const checked of ['false', 'true']) {
      const row = states(`aria-checked="${checked}" disabled`, '.administrator-permission-row');
      expect(new Set(row).size).toBe(1);
    }
  });
});

describe('Windows contrast themes', () => {
  const FORCED: Viewport = { ...PHONE, forcedColors: true };
  const value = (selector: string, property: string, pseudo: string | null = null) => {
    const target = document.querySelector(selector)!;
    applyState(target, 'dark', 'rest');
    return cascade(target, pseudo, property, FORCED)?.declared.value;
  };

  it('fills only picked rows while tracks are picked and outlines the current one', () => {
    const list = (picking: boolean) => {
      document.body.innerHTML = `
        <ul class="playlist-ul ${picking ? 'has-removal-selection' : ''}">
          <li class="playlist-entry is-removal-selected">
            <div class="track-item active">
              <button class="track-name" aria-pressed="true"><span class="track-type-slot"><svg></svg></span></button>
              <button class="btn-playlist-select" aria-pressed="true"><svg></svg></button>
            </div>
          </li>
        </ul>`;
    };
    list(false);
    expect(value('.track-item', 'background')).toBe('Highlight');
    expect(value('.track-type-slot svg', 'color')).toBe('HighlightText');
    list(true);
    expect(value('.track-item', 'background')).toBe('transparent');
    expect(value('.track-item', 'outline')).toBe('2px solid Highlight');
    // The row's icons no longer sit on Highlight; the picked check still does.
    expect(value('.track-type-slot svg', 'color')).toBe('CanvasText');
    expect(value('.btn-playlist-select', 'background')).toBe('Highlight');
    expect(value('.btn-playlist-select svg', 'color')).toBe('HighlightText');
    expect(value('.playlist-entry', 'background', '::before')).toBe('Highlight');
  });

  it.each([
    ['settings sync', '', 'host-ctrl-locked', ''],
    ['YouTube', 'mode-youtube', '', 'youtube-settings-disabled-wrap'],
  ])('shows the effects %s locks as unusable', (_name, mode, group, wrap) => {
    const markup = (body: string, inner: string, outer: string) => {
      document.body.className = body;
      document.body.innerHTML = `<div class="${outer}"><div class="${inner}">
        <button class="ch-opt active" id="picked" aria-pressed="true"><svg></svg></button>
        <button class="ch-opt" id="other" aria-pressed="false"></button>
        <input type="range" ${inner ? 'disabled' : ''} /></div></div>`;
    };
    const sliderParts = [
      ['::-webkit-slider-runnable-track', 'border-color'],
      ['::-moz-range-track', 'border-color'],
      ['::-webkit-slider-thumb', 'background'],
      ['::-moz-range-thumb', 'background'],
    ] as const;
    try {
      markup('', '', '');
      expect(value('#other', 'color')).not.toBe('GrayText');
      expect(value('input', 'background', '::-webkit-slider-thumb')).toBe('Highlight');
      markup(mode, group, wrap);
      for (const button of ['#picked', '#other']) {
        expect(value(button, 'color'), button).toBe('GrayText');
        expect(value(button, 'border-color'), button).toBe('GrayText');
      }
      for (const [part, property] of sliderParts) {
        expect(value('input', property, part), part).toBe('GrayText');
      }
      // The picked one is still told apart.
      expect(value('#picked', 'background')).toBe('Highlight');
      expect(value('#picked svg', 'color')).toBe('HighlightText');
      expect(value('#other', 'background')).not.toBe('Highlight');
    } finally {
      document.body.className = '';
    }
  });

  it('greys the playlist while system audio is shared and puts the notice above what it covers', () => {
    document.body.className = 'mode-system-audio';
    document.body.innerHTML = `
      <div id="tab-playlist">
        <div class="playback-mode-note system-audio-playlist-note"></div>
        <ul class="playlist-ul playlist-list"><li class="playlist-entry">
          <div class="track-item active"><span class="track-idx">1</span><button class="track-name">Track</button></div>
          <div class="sub-track-item"><span class="sub-idx">1</span><span class="sub-name">Video</span></div>
        </li></ul>
      </div>`;
    try {
      for (const text of ['.track-idx', '.track-name', '.sub-idx', '.sub-name']) {
        expect(value(text, 'color'), text).toBe('GrayText');
      }
      expect(value('.playback-mode-note', 'position')).toBe('static');
      expect(value('.playback-mode-note', 'height')).toBe('auto');
    } finally {
      document.body.className = '';
    }
  });

  it('draws an edge around windows, toasts and the Google link', () => {
    document.body.innerHTML = `
      <div class="dialog-overlay"><div class="dialog account-dialog">
        <a class="account-google-button" href="#"></a></div></div>
      <div class="dialog sync-glass-panel"></div>
      <div class="toast"><span>Add media</span></div>`;
    for (const panel of ['.dialog', '.sync-glass-panel']) {
      expect(value(panel, 'border'), panel).toBe('1px solid CanvasText');
    }
    // The chat sheet's edge is drawn over its messages (app-ux-contract.test.ts).
    expect(value('.toast > span', 'outline')).toBe('1px solid CanvasText');
    // Its outline stays free for the keyboard ring.
    expect(value('.account-google-button', 'border')).toBe('1px solid ButtonText');
    expect(value('.account-google-button', 'outline')).toBeUndefined();
  });

  it('keeps the button outline clear of the invite code', () => {
    document.body.innerHTML =
      '<button class="settings-invite-wrapper invite-code-container invite-meta-cluster"></button>';
    expect(value('button', 'outline')).toBe('1px solid ButtonText');
    expect(value('button', 'outline-offset')).toBe('3px');
    expect(value('button', 'border-radius')).toBe('var(--radius-s)');
  });

  it('shows the hint of the empty YouTube field in the hint colour, like the other fields', () => {
    for (const field of ['setup-join-input', 'dialog-input', 'chat-input']) {
      document.body.innerHTML = `<div class="${field}" contenteditable="true"></div>`;
      expect(value('div', 'color', '::before'), field).toBe('GrayText');
    }
  });
});

describe('rows of a window that lists choices', () => {
  const channels = (color: string): number[] =>
    [...color.matchAll(/[\d.]+/gu)].map((match) => Number(match[0]));
  const HOVERS = {
    '.language-option': {
      dark: ':where(html[data-hover-pointer]) .language-option:hover',
      light:
        ":where(html[data-hover-pointer])[data-theme='light'] .language-option:not(.active):hover",
    },
    '.dialog-choice-surface': {
      dark: ':where(html[data-hover-pointer]) .dialog-choice-option:hover .dialog-choice-radio:not(:checked) + .dialog-choice-surface',
      light:
        ":where(html[data-hover-pointer])[data-theme='light'] .dialog-choice-option:hover .dialog-choice-radio:not(:checked) + .dialog-choice-surface",
    },
  };

  it.each(Object.entries(HOVERS))(
    'lifts %s on the dark window and tints it on the white one',
    (_row, hovers) => {
      const backgroundOf = (wanted: string): string => {
        let found = '';
        parseCss(readFileSync(resolve('css/style.css'), 'utf8')).walkRules((rule) => {
          if (rule.selector.replace(/\s+/gu, ' ') !== wanted) return;
          rule.walkDecls('background', (declaration) => {
            found = declaration.value;
          });
        });
        return found;
      };
      expect(backgroundOf(hovers.dark)).toBe('rgba(255, 255, 255, 0.035)');
      // Over white it stays between the resting row and the picked one (#f0f0f2).
      const [red, green, blue, alpha] = channels(backgroundOf(hovers.light));
      for (const channel of [red!, green!, blue!]) {
        const painted = 255 + (channel - 255) * alpha!;
        expect(painted).toBeLessThan(250);
        expect(painted).toBeGreaterThan(242);
      }
    },
  );
});

describe('controls that cannot be used', () => {
  const group = (inside: string): string => `<div id="settings">${inside}</div>`;

  /** What reaches the eye inside the page: a parent's fade multiplies its child's. */
  const strength = (element: Element, viewport: Viewport): number => {
    let product = 1;
    for (let node = element; node !== document.body; node = node.parentElement!) {
      const winner = cascade(node, null, 'opacity', viewport);
      if (winner) product *= Number(computedValue(node, winner.declared.value, viewport));
    }
    return Number(product.toFixed(4));
  };

  it.each([
    ['seek bar', '<input type="range" id="seek-slider" aria-disabled="true" data-target>'],
    ['previous button', '<button class="ctrl-btn" id="btn-prev" aria-disabled="true" data-target>'],
    [
      'locked volume',
      '<div class="vol-group-playback" aria-disabled="true"><input type="range" id="volume-slider" disabled data-target></div>',
    ],
    ...['btn-sync', 'btn-media-source', 'btn-add-media', 'btn-repeat', 'btn-shuffle'].map(
      (id): [string, string] => [id, `<button id="${id}" aria-disabled="true" data-target>`],
    ),
    [
      'demo play button',
      '<div class="demo-controls-expanded"><div class="demo-inline-controls"><button class="demo-play-button" aria-disabled="true" data-target>',
    ],
    [
      'demo volume',
      '<div class="demo-controls-expanded"><div class="demo-inline-controls"><div class="demo-inline-volume" aria-disabled="true"><button id="demo-vol-icon-btn" disabled data-target>',
    ],
    ['locked effect choices', group('<div class="host-ctrl-locked"><button data-target>')],
    [
      'locked Advanced panel',
      group(
        '<div class="reveal-panel host-ctrl-locked"><div><input type="range" disabled data-target>',
      ),
    ],
    ['room password switch', '<button class="room-password-toggle" disabled data-target>'],
    ['new room password', '<button class="room-password-refresh" disabled data-target>'],
    [
      'administrator crown',
      '<button class="d-op-btn administrator-state-button" disabled data-target>',
    ],
    ['upload cancel', '<button class="pro-upload-cancel" disabled data-target>'],
    [
      'dialog action',
      '<div id="dialog-overlay"><div class="dialog-actions"><button class="dialog-primary" disabled data-target>',
    ],
    [
      'dialog link',
      '<div id="dialog-overlay"><button class="dialog-link-action" disabled data-target>',
    ],
    [
      'playlist a guest cannot open',
      '<button class="playlist-slot-option" aria-disabled="true" data-target>',
    ],
    ['QR scan tile', '<button class="setup-qr-scan-button" disabled data-target>'],
    ['muted chat field', '<div class="chat-input" data-disabled="true" data-target>'],
    [
      'media source this device cannot use',
      '<button class="file-select-btn unsupported" data-target>',
    ],
    [
      'main button of the YouTube window',
      '<button class="btn-ob-primary yt-play-btn-flex2" disabled data-target>',
    ],
    ['diagnostics action', '<button class="onboarding-diagnostics-action" disabled data-target>'],
  ])('fade to one strength, and only once (%s)', (_name, markup) => {
    document.body.innerHTML = markup;
    const target = document.querySelector('[data-target]')!;
    for (const palette of PALETTES) {
      applyState(target, palette, 'rest');
      for (const viewport of [PHONE, COMPACT]) {
        expect(strength(target, viewport), palette).toBe(0.38);
      }
    }
  });

  it.each([
    [
      'withdraw administrator',
      '<button class="administrator-action-button revoke" disabled data-target>',
    ],
    [
      'remove device',
      '<div class="device-row"><div class="d-actions"><button class="btn-kick-device" disabled data-target>',
    ],
    [
      'remove one of several devices',
      '<div class="device-sublist"><div class="device-subrow"><button class="btn-kick-physical-device" disabled data-target>',
    ],
  ])('dim a waiting icon by its colour, to the same strength (%s)', (_name, markup) => {
    document.body.innerHTML = markup;
    const target = document.querySelector('[data-target]')!;
    for (const palette of PALETTES) {
      applyState(target, palette, 'rest');
      const share = 100 * Number(computedValue(target, 'var(--unavailable-opacity)', PHONE));
      expect(cascade(target, null, 'color', PHONE)?.declared.value, palette).toBe(
        `color-mix(in srgb, var(--text-muted) ${share}%, transparent)`,
      );
      expect(strength(target, PHONE), palette).toBe(1);
    }
  });

  it("fade the muted chat field's words from the text colour, not from the hint's grey", () => {
    document.body.innerHTML = '<div class="chat-input" data-target></div>';
    const target = document.querySelector<HTMLElement>('[data-target]')!;
    const hint = (): string | undefined =>
      cascade(target, '::before', 'color', PHONE)?.declared.value;
    for (const palette of PALETTES) {
      applyState(target, palette, 'rest');
      target.dataset.disabled = 'false';
      expect(hint(), palette).toBe('var(--text-muted)');
      target.dataset.disabled = 'true';
      expect(hint(), palette).toBe('var(--text-main)');
    }
  });

  it('do not fade a second time inside the settings that YouTube blurs', () => {
    document.body.className = 'mode-youtube';
    document.body.innerHTML = `<div class="youtube-settings-disabled-wrap">
      <button data-open></button>
      <div class="host-ctrl-locked"><button data-locked></button></div>
      <div class="reveal-panel host-ctrl-locked"><div><input data-panel></div></div>
      <div class="reveal-panel host-ctrl-locked collapsed" data-closed></div>
    </div>`;
    const at = (name: string): number => strength(document.querySelector(`[data-${name}]`)!, PHONE);
    for (const palette of PALETTES) {
      applyState(document.body, palette, 'rest');
      expect(at('locked'), palette).toBe(at('open'));
      expect(at('panel'), palette).toBe(at('open'));
      expect(at('closed'), palette).toBe(0);
      expect(at('open'), palette).toBe(palette.startsWith('light') ? 0.6 : 0.5);
    }
    document.body.removeAttribute('class');
  });

  it('dim the transport once while system audio is shared', () => {
    document.body.className = 'mode-system-audio';
    document.body.innerHTML = `
      <button class="ctrl-btn" id="btn-prev" disabled aria-disabled="true"></button>
      <button class="play-fab" id="play-btn" disabled aria-disabled="true"></button>
      <button class="ctrl-btn" id="btn-next" disabled aria-disabled="true"></button>
      <input type="range" id="seek-slider" aria-disabled="true">`;
    const at = (id: string): number => strength(document.getElementById(id)!, PHONE);
    const play = document.getElementById('play-btn')!;
    for (const palette of PALETTES) {
      applyState(document.body, palette, 'rest');
      expect(['btn-prev', 'btn-next', 'seek-slider'].map(at), palette).toEqual([0.38, 0.38, 0.38]);
      // Its circle is pale already.
      expect(at('play-btn'), palette).toBe(1);
      expect(cascade(play, null, 'background', PHONE)?.declared.value).toBe(
        'var(--play-fab-bg-disabled)',
      );
    }
    document.body.removeAttribute('class');
  });

  it.each([
    ['room password switch', '<button class="room-password-toggle" aria-disabled="true"'],
    ['room password code', '<button class="room-password-refresh" disabled'],
    ['inherited permission', '<button class="administrator-permission-row" disabled'],
    ['System audio option', '<button class="file-select-btn unsupported"'],
    [
      'main button of the YouTube window',
      '<button class="btn-ob-primary yt-play-btn-flex2" disabled',
    ],
    ['search button of the YouTube window', '<button class="yt-search-submit-btn" disabled'],
  ])('show the not-allowed cursor (%s)', (_name, opening) => {
    document.body.innerHTML = `${opening} data-target></button>`;
    const target = document.querySelector('[data-target]')!;
    for (const viewport of [PHONE, COMPACT]) {
      applyState(target, 'dark', 'hover');
      expect(cascade(target, null, 'cursor', viewport)?.declared.value).toBe('not-allowed');
    }
  });

  // Everybody can ask again for a list that did not load, and a row that is
  // going up or loading has nothing to press.
  it.each([
    ['a track', '<div class="track-item" data-target></div>', 'not-allowed'],
    ['a title', '<button class="track-name" data-target></button>', 'not-allowed'],
    ['a video', '<div class="sub-track-item" data-sub-index="0" data-target></div>', 'not-allowed'],
    [
      'the retry of a list',
      '<div class="sub-track-item error" data-action="retry-sub-items" data-target></div>',
      'pointer',
    ],
    ['a loading list', '<li class="sub-track-item loading" data-target></li>', 'default'],
    ['a row going up', '<div class="track-item pro-upload-row" data-target></div>', 'default'],
    [
      'the title of a row going up',
      '<span class="track-name pro-upload-track" data-target></span>',
      'default',
    ],
  ])('tell a person who may not play only where Play is meant (%s)', (_name, row, cursor) => {
    document.body.innerHTML = `<ul class="playlist-ul is-play-unavailable"><li>${row}</li></ul>`;
    const target = document.querySelector('[data-target]')!;
    for (const viewport of [PHONE, COMPACT]) {
      applyState(target, 'dark', 'hover');
      expect(cascade(target, null, 'cursor', viewport)?.declared.value).toBe(cursor);
    }
  });

  // Each of these is disabled while its own work runs, so it asks to wait.
  it.each([
    ['QR scan tile', '<button class="setup-qr-scan-button" disabled'],
    [
      'main button of the YouTube window',
      '<button class="btn-ob-primary yt-play-btn-flex2" disabled',
    ],
    ['search button of the YouTube window', '<button class="yt-search-submit-btn" disabled'],
  ])('show the progress cursor while they work (%s)', (_name, opening) => {
    document.body.innerHTML = `${opening} aria-busy="true" data-target></button>`;
    const target = document.querySelector('[data-target]')!;
    for (const viewport of [PHONE, COMPACT]) {
      applyState(target, 'dark', 'hover');
      expect(cascade(target, null, 'cursor', viewport)?.declared.value).toBe('progress');
    }
  });

  it.each(['btn-ob-primary', 'btn-ob-secondary', 'btn-ob-icon'])(
    'fades a setup button (%s) and asks to wait while it is disabled',
    (className) => {
      document.body.innerHTML = `<button class="${className}" disabled data-target></button>`;
      const target = document.querySelector('[data-target]')!;
      for (const viewport of [PHONE, COMPACT]) {
        applyState(target, 'dark', 'hover');
        expect(cascade(target, null, 'cursor', viewport)?.declared.value).toBe('progress');
        expect(cascade(target, null, 'opacity', viewport)?.declared.value).toBe('0.72');
      }
    },
  );

  it.each(['media-source-overlay', 'youtube-url-overlay'])(
    'dims the side menu and the account button that %s makes inert',
    (overlay) => {
      document.body.innerHTML = `
        <header id="main-header">
          <div class="header-right header-default-content">
            <button class="role-badge" id="role-badge">LOGIN</button>
          </div>
        </header>
        <nav class="bottom-nav"><button class="nav-item">Play</button></nav>
        <div id="${overlay}"></div>`;
      const controls = ['.nav-item', '#role-badge'].map((s) => document.querySelector(s)!);
      const opacities = () =>
        controls.map((el) => cascade(el, null, 'opacity', COMPACT)?.declared.value ?? '1');

      expect(opacities()).toEqual(['1', '1']);
      document.getElementById(overlay)!.classList.add('active');
      expect(opacities()).toEqual(['0.4', '0.4']);
      // Once: the bar around the tabs stays whole.
      const bar = document.querySelector('.bottom-nav')!;
      expect(cascade(bar, null, 'opacity', COMPACT)?.declared.value).toBe('1');
    },
  );
});

describe('colours that follow the palette', () => {
  const colour = (element: Element, property: string, viewport = PHONE): string =>
    computedValue(element, cascade(element, null, property, viewport)!.declared.value, viewport);
  /** Every palette by the app's own switch, and more contrast asked for by the OS. */
  const palettes = [
    ...PALETTES.map((palette) => ({ palette, os: false })),
    { palette: 'dark more contrast', os: true },
    { palette: 'light more contrast', os: true },
  ] as const;
  const show = (target: Element, palette: Palette, os: boolean): Viewport => {
    applyState(target, palette, 'rest');
    if (os) document.documentElement.removeAttribute('data-contrast');
    return { ...PHONE, prefersContrast: os };
  };

  it('draws the logo in the header in the colour of the other titles', () => {
    document.body.innerHTML = `<header id="main-header">
      <button class="app-logo header-default-content" id="app-logo" data-target></button>
      <div class="header-loading-text"></div></header>`;
    const logo = document.querySelector('[data-target]')!;
    const status = document.querySelector('.header-loading-text')!;
    const start = readFileSync(resolve('index.html'), 'utf8');
    for (const { palette, os } of palettes) {
      const viewport = show(logo, palette, os);
      const drawn = colour(logo, 'color', viewport);
      expect(drawn, palette).toBe(colour(status, 'color', viewport));
      if (palette === 'light more contrast') expect(drawn).toBe('#000000');
      // The start screen's logo turns into this one.
      if (!palette.endsWith('more contrast'))
        expect(start).toContain(`--boot-splash-fg: ${drawn};`);
    }
  });

  it.each(['mine', 'others'])('draws the label of a whisper purple (%s)', (side) => {
    document.body.innerHTML = `
      <div class="chat-group ${side} whisper"><div class="chat-sender whisper-label" data-whisper></div></div>
      <div class="chat-group ${side}"><div class="chat-sender" data-message></div></div>`;
    const whisper = document.querySelector('[data-whisper]')!;
    const message = document.querySelector('[data-message]')!;
    for (const { palette, os } of palettes) {
      const viewport = show(whisper, palette, os);
      const drawn = colour(whisper, 'color', viewport);
      expect(drawn, palette).toBe(palette === 'light more contrast' ? '#5c2eb8' : '#9370db');
      expect(colour(message, 'color', viewport), palette).toBe(
        computedValue(message, 'var(--text-sub)', viewport),
      );
      if (!palette.endsWith('more contrast')) continue;
      // The phone sheet and the wide layout's column lie on these.
      for (const ground of ['var(--surface-1)', 'var(--bg)']) {
        expect(
          contrastRatio(rgba(drawn), rgba(computedValue(whisper, ground, viewport))),
          `${palette} ${ground}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps the keyboard ring visible on a video, bright or dark, in light more contrast', () => {
    document.body.innerHTML = `<div class="video-wrapper">
        <button id="youtube-ios-sync-overlay" data-state-focus-visible><span class="dialog-primary" data-pill></span></button>
        <button class="fullscreen-btn" id="btn-fullscreen" data-state-focus-visible data-full></button>
      </div>
      <div id="screensaver-overlay"><button data-state-focus-visible data-back></button></div>`;
    const [pill, full, back] = ['pill', 'full', 'back'].map((name) =>
      document.querySelector(`[data-${name}]`)!,
    );
    const outline = (element: Element, viewport: Viewport): string =>
      colour(element, 'outline', viewport);
    for (const { palette, os } of palettes) {
      const viewport = show(document.body, palette, os);
      const ring = palette === 'light more contrast' ? '#ffffff' : 'var(--primary)';
      const drawn = computedValue(document.body, ring, viewport);
      expect(outline(pill!, viewport), palette).toBe(`2px solid ${drawn}`);
      for (const element of [full!, back!]) {
        expect(colour(element, 'outline-color', viewport), palette).toBe(drawn);
      }
      expect(colour(full!, 'box-shadow', viewport), palette).toBe(
        `0 0 0 5px ${palette === 'light more contrast' ? 'rgba(0, 0, 0, 0.6)' : 'transparent'}`,
      );
    }
    // The veil under the pill and the line around the full screen ring are the
    // same black, which leaves a white video this grey.
    expect(readFileSync(resolve('src/youtube/iframe.ts'), 'utf8')).toMatch(
      /overlay\.style\.cssText = `[^`]*background:rgba\(0,0,0,0\.6\);/u,
    );
    const white = rgba('#ffffff');
    expect(contrastRatio(white, over(rgba('rgba(0, 0, 0, 0.6)'), white))).toBeGreaterThan(5.7);
  });
});

describe('chat text', () => {
  const bubble = (classes: string) =>
    `<div class="chat-group mine"><div class="chat-row"><div class="chat-bubble ${classes}"><div class="chat-text">Listen at <span class="chat-timestamp" data-seek="83" data-target>1:23</span></div></div></div></div>`;
  const colour = (classes: string) => {
    document.body.innerHTML = bubble(classes);
    const target = document.querySelector('[data-target]')!;
    return PALETTES.map((palette) => {
      applyState(target, palette, 'rest');
      return cascade(target, null, 'color', PHONE)?.declared.value;
    });
  };

  it("draws a time in a sent whisper in the whisper's own text colour", () => {
    expect(new Set(colour('mine whisper'))).toEqual(new Set(['inherit']));
    expect(new Set(colour('mine'))).toEqual(new Set(['white']));
  });

  it('can be selected with a mouse and not with a finger, as the title and window text can', () => {
    document.body.innerHTML = `${bubble('mine')}
      <div class="track-title">Track</div>
      <div class="dialog-message">Message</div>
      <p class="account-dialog-message">Message</p>
      <div class="playlist-entry"><div class="track-item"><span class="track-name">Track</span></div></div>`;
    const selection = (selector: string, state: PointerState) => {
      const target = document.querySelector(selector)!;
      applyState(target, 'dark', state);
      return cascade(target, null, 'user-select', PHONE)?.declared.value;
    };
    for (const selector of [
      '.chat-text',
      '.chat-timestamp',
      '.track-title',
      '.dialog-message',
      '.account-dialog-message',
    ]) {
      expect(selection(selector, 'rest'), selector).toBe('text');
      expect(selection(selector, 'touch'), selector).toBe('none');
    }
    // Holding a track moves or selects its row.
    expect(selection('.track-name', 'rest')).toBe('none');
  });
});

describe('every press shrink', () => {
  /** A selector without its layout-neutral guards and its press state. */
  const control = (selector: string) =>
    selector
      .replace(/:not\((?:[^()]|\([^()]*\))*\)/gu, '')
      .replace(/:is\( /gu, ':is(')
      .replace(/ \)/gu, ')')
      .replace(/:is\(:active, \[data-touch-pressed\]\)|:active/gu, '');

  it('reads --press-scale, so no control returns to a size of its own', () => {
    const presses = SITES.filter((site) => /:active|\[data-touch-pressed\]/u.test(site.selector))
      // Slider thumbs stay at their own size while they are dragged.
      .filter((site) => !/-(?:slider|range)-thumb$/u.test(site.selector))
      .flatMap((site) =>
        site.declarations
          .filter(({ prop, value }) => /^(?:transform|scale)$/u.test(prop) && value !== 'none')
          .map(({ value }) => ({ name: control(site.selector), value })),
      );
    const literal = presses.filter(
      ({ value }) =>
        !/^(?:var\(--press-scale\)|(?:translate\(-50%, 0\) |translateY\(-50%\) )?scale\(var\(--press-scale\)\))$/u.test(
          value,
        ),
    );
    expect(literal).toEqual([]);
    expect([...new Set(presses.map(({ name }) => name))].sort()).toEqual(
      [
        '#demo-overlay .ch-opt.demo-choice',
        '#media-source-overlay .file-select-btn',
        '#role-badge',
        '#tab-settings .ch-opt',
        '#youtube-ios-sync-overlay > .dialog-primary',
        '.accent-action-btn',
        '.account-dialog-title-edit',
        '.account-google-button',
        '.administrator-action-button',
        '.btn-copy-invite-link',
        '.btn-ob-icon',
        '.btn-ob-primary',
        '.btn-ob-secondary',
        '.chat-preview-btn',
        '.chat-scroll-down-btn',
        '.chat-send-btn',
        '.chat-youtube-btn',
        '.clearable-editor-button svg',
        '.demo-play-button',
        '.demo-role-segmented button',
        '.demo-settings-button',
        '.demo-step-nav button',
        '.dialog-primary',
        '.dialog-secondary',
        '.file-select-btn',
        '.leave-session-btn',
        '.nav-item svg',
        '.ob-nav-arrow',
        '.play-action-buttons :is(#btn-sync, #btn-media-source)',
        '.play-fab',
        '.playlist-selection-action',
        '.playlist-switch-button',
        '.room-password-refresh',
        '.settings-sync-indicator',
        '.setup-language-button',
        '.setup-qr-close',
        '.setup-qr-scan-button',
        '.sync-done-btn',
        '.sync-nudge-btn',
        '.sync-reset-btn',
        '.tab-action-btn',
        '.volume-icon-button',
        '.yt-search-result',
        '.yt-search-submit-btn',
        // The standalone controls above, one by one.
        ':is(.ctrl-btn, .fullscreen-btn, .header-help-btn, .subtab-pill, .ob-dot, .chat-pinned-notice-dismiss, .expand-toggle, .device-expand-toggle, .btn-kick-device, .btn-kick-physical-device, .pro-upload-cancel, .language-option)',
      ].sort(),
    );
  });
});

/**
 * Owner decision 2026-12-30: a color takes 0.2 s to change on every button, in
 * the light and the dark theme, on a hover or a press and after it. The times
 * ran from nothing to 0.3 s before, so two buttons side by side answered
 * differently.
 */
describe('one time for the colors of every button', () => {
  const TIME = 'var(--color-change)';
  /** What shows a state in color. */
  const COLORS = new Set([
    'background-color',
    'color',
    'border-color',
    'border-bottom-color',
    'fill',
    'stroke',
    'box-shadow',
    'filter',
  ]);
  const longhand = (property: string): string =>
    property === 'background' ? 'background-color' : property;
  /** What each of them is where no rule says. */
  const INITIAL: Readonly<Record<string, string>> = {
    'border-color': 'transparent',
    'box-shadow': 'none',
    opacity: '1',
  };

  /** A declared transition: each property with the time it takes. */
  function timesOf(value: string): Map<string, string> {
    return new Map(
      value.split(/,(?![^(]*\))/u).map((entry) => {
        const [property = '', ...time] = entry.trim().split(/\s+/u);
        return [property, time.join(' ')] as const;
      }),
    );
  }

  it('is 0.2 seconds, and only what is no button takes another', () => {
    document.body.innerHTML = '';
    expect(cascade(document.documentElement, null, '--color-change', PHONE)?.declared.value).toBe(
      '0.2s ease',
    );
    const others = SITES.flatMap((site) =>
      site.declarations
        .filter(({ prop }) => prop === 'transition')
        .flatMap(({ value }) => [...timesOf(value)])
        // One time for everything would take a size or a place along.
        .filter(([property, time]) => property === 'all' || (COLORS.has(property) && time !== TIME))
        .map(([property, time]) => `${site.selector} { ${property} ${time} }`),
    );
    expect(others).toEqual([
      'header { background-color 0.3s ease }',
      // The frame that answers a code the camera has read.
      '.setup-qr-camera-frame { color 0.12s ease-out }',
      // A full message box flashes.
      '.chat-drawer-input .chat-input-wrapper:is(.limit-flash, .limit-over) { border-bottom-color 80ms ease-out }',
    ]);
  });

  /** The states a control can take, as Site.test spells them. A focus ring comes at once. */
  const STATE_ATTRIBUTES = new Set([
    'aria-busy',
    'aria-checked',
    'aria-disabled',
    'aria-pressed',
    'aria-selected',
    'data-disabled',
    'data-state-active',
    'data-state-hover',
    'data-touch-pressed',
  ]);
  const STATE_CLASSES = new Set([
    'active',
    'active-one',
    'copied',
    'is-placeholder',
    'is-removal-selected',
    'selected',
    'unsupported',
  ]);
  const STATE_PSEUDOS = new Set([':checked', ':disabled']);

  /** What a selector matches once its states are left out, or null without any. */
  function withoutStates(selector: string): string | null {
    const compound = selectorProcessor.astSync(selector).first;
    let states = 0;
    const strip = (branch: selectorParser.Selector): void => {
      for (const node of [...branch.nodes]) {
        if (
          (node.type === 'attribute' && STATE_ATTRIBUTES.has(node.attribute)) ||
          (node.type === 'class' && STATE_CLASSES.has(node.value)) ||
          (node.type === 'pseudo' && STATE_PSEUDOS.has(node.value))
        ) {
          states += 1;
          node.remove();
        } else if (node.type === 'pseudo' && node.nodes.length > 0) {
          const before = states;
          for (const inner of node.nodes) strip(inner);
          const open = node.nodes.some((inner) => inner.toString().trim() === '');
          if (open || (node.value === ':not' && states > before)) node.remove();
        }
      }
    };
    strip(compound);
    if (states === 0) return null;
    let rest = '';
    let empty = true;
    for (const node of compound.nodes) {
      // A step left with nothing to match by matches anything.
      if (node.type === 'combinator' && empty) rest += '*';
      rest += node.toString();
      empty = node.type === 'combinator';
    }
    return `${rest}${empty ? '*' : ''}`.trim();
  }

  /** Rows, choices and marks the app builds in code, beside the page's own markup. */
  const BUILT_IN_CODE = `
    <ul class="playlist-ul"><li class="playlist-entry">
      <div class="track-item">
        <button type="button" class="track-leading playlist-reorder-handle"><span class="track-idx">1</span></button>
        <button type="button" class="track-name"><span class="track-name-text">Track</span></button>
        <button type="button" class="expand-toggle"><svg></svg></button>
        <button type="button" class="btn-playlist-select" aria-pressed="false"><svg><path class="playlist-select-minus" /><path class="playlist-select-mark" /></svg></button>
      </div>
      <div class="sub-track-item" data-sub-index="0" role="button"><span class="sub-idx">1</span><span class="sub-name">Video</span></div>
      <div class="track-item pro-upload-row"><button type="button" class="pro-upload-cancel"><svg></svg></button></div>
    </li></ul>
    <div class="playlist-selection-bar">
      <button class="playlist-selection-toggle">All</button>
      <button class="playlist-selection-action playlist-selection-cancel"></button>
      <button class="playlist-selection-action playlist-selection-move"></button>
      <button class="playlist-selection-action playlist-selection-delete"></button>
    </div>
    <div class="device-row">
      <button class="d-op-btn administrator-action-button administrator-state-button grant"><svg></svg></button>
      <button class="administrator-action-button settings"><svg></svg></button>
      <button class="administrator-action-button revoke"><svg></svg></button>
      <button class="device-expand-toggle"><svg></svg></button>
      <button class="btn-kick-device"><svg></svg></button>
      <button class="btn-kick-physical-device"><svg></svg></button>
    </div>
    <div class="administrator-permissions-dialog"><button class="administrator-permission-row" role="switch"><span class="administrator-permission-toggle"><span class="administrator-permission-toggle-knob"></span></span></button></div>
    <label class="dialog-choice-option"><input type="radio" class="dialog-choice-radio" /><span class="dialog-choice-surface"><span class="dialog-choice-check"><svg></svg></span></span></label>
    <button class="language-option" data-lang="ko"><span class="language-option-label"><span class="language-option-native">A</span><span class="language-option-english">B</span></span><span class="language-option-check"><svg></svg></span></button>
    <button class="language-option playlist-slot-option"><span class="language-option-check playlist-slot-select-mark"><svg><path class="playlist-select-minus" /><path class="playlist-select-mark" /></svg></span></button>
    <div id="dialog-overlay"><button class="dialog-link-action">Another account</button></div>
    <button class="yt-search-result"><span class="yt-search-meta"><span class="yt-search-title">Video</span></span></button>
    <div class="chat-cmd-item" role="option"><span class="chat-cmd-usage">/help</span><span class="chat-cmd-desc">Help</span></div>
    <div class="chat-bubble"><button class="chat-youtube-btn">Play</button><button class="chat-timestamp">0:10</button></div>
    <button class="clearable-editor-button"><svg></svg></button>
    <button class="onboarding-diagnostics-action">Copy</button>
    <div class="demo-track-list"><div class="demo-track-row"><span>1</span><strong>Track</strong></div></div>`;
  /** Beside the buttons: rows, sliders and fields. */
  const CONTROL =
    'button, a, label, input, [contenteditable], [role="button"], [role="switch"], [role="tab"], [role="option"], .track-item, .playlist-entry, .device-row, .demo-track-row, .graphic-speaker';

  it.each([
    ['a phone in the light theme', PHONE, 'light'],
    ['a phone in the dark theme', PHONE, 'dark'],
    ['a small window in the dark theme', COMPACT, 'dark'],
    ['a wide window in the light theme', { width: 1440, height: 900 }, 'light'],
  ] as const)(
    'covers every state that changes a color on %s',
    (_name, viewport, palette) => {
      const page = /<body[^>]*>([\s\S]*)<\/body>/u.exec(
        readFileSync(resolve('index.html'), 'utf8'),
      );
      document.body.innerHTML = `${page![1]!}${BUILT_IN_CODE}${ROWS.map((row) => row.markup).join('')}`;
      for (const pair of document.querySelectorAll('.play-action-buttons')) {
        pair.setAttribute('data-motion-ready', '');
      }
      applyState(document.body, palette, 'rest');
      // The mouse's rules apply as well; touch below leaves them out.
      document.documentElement.toggleAttribute('data-hover-pointer', true);
      const problems = new Set<string>();
      let checked = 0;
      const atRest = new Map<string, Element[]>();
      for (const site of SITES) {
        const changes = site.declarations.filter(
          ({ prop }) => COLORS.has(longhand(prop)) || prop === 'opacity',
        );
        if (changes.length === 0) continue;
        if (!site.conditions.every((condition) => conditionHolds(condition, viewport))) continue;
        const rest = withoutStates(site.test);
        if (rest === null) continue;
        if (!atRest.has(rest)) {
          atRest.set(
            rest,
            [...document.querySelectorAll(rest)].filter((element) => element.closest(CONTROL)),
          );
        }
        for (const element of atRest.get(rest)!) {
          for (const declared of changes) {
            const { prop, value } = declared;
            // Inside a control, one drawing giving way to another is a motion.
            if (prop === 'opacity' && (site.pseudo || !element.matches(CONTROL))) continue;
            const source = prop === 'background-color' ? 'background' : prop;
            const resting = cascade(element, site.pseudo, source, viewport);
            if ((resting?.declared.value ?? INITIAL[prop]) === value) continue;
            if (resting && !outranks({ site, declared }, resting)) continue;
            // A mark that is not there at rest comes with its state.
            if (site.pseudo && !cascade(element, site.pseudo, 'content', viewport)) continue;
            if (cascade(element, null, 'display', viewport)?.declared.value === 'none') continue;
            const pressed = /data-state-active|data-touch-pressed/u.test(site.test);
            if (pressed || site.test.includes('data-state-hover')) {
              applyState(element, palette, pressed ? 'press' : 'hover');
              const shown = cascade(element, site.pseudo, source, viewport)?.site;
              applyState(element, palette, 'rest');
              if (shown !== site) continue;
            }
            checked += 1;
            const times = timesOf(
              cascade(element, site.pseudo, 'transition', viewport)?.declared.value ?? 'none',
            );
            const property = longhand(prop);
            const time =
              times.get(property) ??
              (property === 'border-bottom-color' ? times.get('border-color') : undefined);
            if (time !== TIME) {
              problems.add(
                `${site.file}:${site.line} ${site.selector} { ${prop} }: ${time ?? 'at once'}`,
              );
            }
          }
        }
      }
      expect([...problems]).toEqual([]);
      expect(checked).toBeGreaterThan(500);
    },
    60_000,
  );

  it('dims the effects that settings sync locks in that time too', () => {
    // The class comes to a whole group, and its panel opens and closes in 0.25s.
    const page = /<body[^>]*>([\s\S]*)<\/body>/u.exec(readFileSync(resolve('index.html'), 'utf8'));
    document.body.innerHTML = page![1]!;
    for (const id of ['grid-reverb', 'grid-eq', 'grid-virtual-effects']) {
      for (const viewport of [PHONE, COMPACT]) {
        const group = document.getElementById(id)!;
        const times = timesOf(cascade(group, null, 'transition', viewport)!.declared.value);
        expect(times.get('opacity'), id).toBe(TIME);
      }
    }
  });

  it('lets a part that takes the color of its button change with it', () => {
    // A change of its own would start again on every step of the button's and
    // arrive late.
    const page = /<body[^>]*>([\s\S]*)<\/body>/u.exec(readFileSync(resolve('index.html'), 'utf8'));
    document.body.innerHTML = `${page![1]!}${BUILT_IN_CODE}`;
    applyState(document.body, 'dark', 'rest');
    const late: string[] = [];
    for (const viewport of [PHONE, COMPACT]) {
      const changing = (element: Element): Map<string, string> =>
        timesOf(cascade(element, null, 'transition', viewport)?.declared.value ?? 'none');
      for (const part of document.querySelectorAll(`:is(${CONTROL}) *`)) {
        const own = changing(part);
        for (const property of ['color', 'fill', 'stroke']) {
          if (!own.has(property)) continue;
          const value = cascade(part, null, property, viewport)?.declared.value ?? 'inherit';
          if (value !== 'inherit') continue;
          for (let outer = part.parentElement; outer; outer = outer.parentElement) {
            if (changing(outer).has(property))
              late.push(`${viewport.width}: ${property} of ${part.outerHTML.slice(0, 80)}`);
            if (cascade(outer, null, property, viewport)) break;
          }
        }
      }
    }
    expect(late).toEqual([]);
  });
});

describe('button shadows', () => {
  it('shows the full press on contact even when the browser delays :active', () => {
    for (const row of ROWS.filter((entry) => entry.checks.includes(CARD_SHADOW))) {
      const target = render(row);
      applyState(target, 'light', 'rest');
      document.documentElement.removeAttribute('data-hover-pointer');
      target.setAttribute('data-touch-pressed', '');
      for (const check of row.checks) {
        expect(read(target, check, PHONE), row.family).toBe(
          (check.palettes?.light ?? check.states)[3],
        );
      }
      target.removeAttribute('data-touch-pressed');
      expect(read(target, CARD_SHADOW, PHONE), row.family).toBe('var(--shadow-card)');
    }
  });

  it('keeps unavailable buttons flat without flattening their container', () => {
    document.body.innerHTML =
      '<div class="playlist-selection-bar"><button class="file-select-btn">Media</button></div>';
    const panel = document.querySelector('.playlist-selection-bar')!;
    const button = panel.querySelector('button')!;
    for (const attr of ['disabled', 'aria-disabled', 'aria-busy']) {
      button.setAttribute(attr, 'true');
      for (const state of STATES) {
        applyState(button, 'light', state);
        expect(read(button, FLAT, PHONE), attr).toBe('none');
        expect(read(panel, CARD_SHADOW, PHONE), attr).toBe('var(--shadow-card)');
      }
      button.removeAttribute(attr);
      applyState(button, 'light', 'rest');
      expect(read(button, CARD_SHADOW, PHONE), attr).toBe('var(--shadow-card)');
    }
  });

  /** What changes over time on a control: the property, then its duration and easing. */
  function changeTimes(target: Element): Map<string, string> {
    for (const part of ['property', 'duration', 'timing-function', 'delay']) {
      expect(cascade(target, null, `transition-${part}`, PHONE), part).toBeNull();
    }
    const declared = cascade(target, null, 'transition', PHONE)!.declared.value;
    return new Map(
      computedValue(target, declared, PHONE)
        .split(/,(?![^(]*\))/u)
        .map((entry) => {
          const [property = '', ...time] = entry.trim().split(/\s+/u);
          return [property, time.join(' ')] as const;
        }),
    );
  }

  it('fades the shadow with the surface, in one time on every button that has one', () => {
    // Owner decision 2026-12-30. The shadow used to vanish at once under a
    // press, and Sync and Media took longer than the others to change color.
    const buttons = [
      ...ROWS.filter((row) => row.checks.includes(CARD_SHADOW)).map(
        (row) => [row.family, row.markup] as const,
      ),
      [
        'Media choice',
        '<div id="media-source-overlay"><div class="setup-slot-list"><button class="file-select-btn btn-label-compact" id="btn-local-file" data-target>Local file</button></div></div>',
      ] as const,
    ];
    for (const [name, markup] of buttons) {
      document.body.innerHTML = markup;
      document.querySelector('.play-action-buttons')?.setAttribute('data-motion-ready', '');
      const target = document.querySelector('[data-target]')!;
      for (const state of STATES) {
        applyState(target, 'light', state);
        const times = changeTimes(target);
        for (const property of ['background-color', 'box-shadow']) {
          expect(times.get(property), `${name}, ${state}, ${property}`).toBe('0.2s ease');
        }
      }
    }
    // Another button that gets this shadow belongs in the list above.
    const shadowed = SITES.filter((site) =>
      site.declarations.some(
        ({ prop, value }) => prop === 'box-shadow' && value === 'var(--shadow-card)',
      ),
    ).flatMap((site) => site.selector.match(/\.[\w-]*-btn\b/gu) ?? []);
    expect([...new Set(shadowed)].sort()).toEqual(['.chat-preview-btn', '.file-select-btn']);
  });

  it('fades the shadow of a speaker in the role diagram with its colors', () => {
    document.body.innerHTML = '<svg><g class="graphic-speaker" data-target></g></svg>';
    const target = document.querySelector('[data-target]')!;
    applyState(target, 'light', 'rest');
    const times = changeTimes(target);
    for (const property of ['fill', 'stroke', 'filter']) {
      expect(times.get(property), property).toBe('0.2s ease');
    }
  });

  it('leaves box-shadow out of every animation', () => {
    // A running animation outranks every rule above, so a keyframe that sets
    // box-shadow takes a resting shadow away until it ends. The Media hint
    // did, and its card shadow popped back in when the hint stopped
    // (e2e/button-state-model.test.ts runs that hint).
    const shadowed: string[] = [];
    let keyframes = 0;
    for (const file of STYLESHEETS) {
      parseCss(readFileSync(resolve(file), 'utf8')).walkAtRules(/keyframes$/u, (animation) => {
        keyframes += 1;
        animation.walkDecls('box-shadow', () => {
          shadowed.push(`${file}: ${animation.params}`);
        });
      });
    }
    expect(keyframes).toBeGreaterThan(10);
    expect(shadowed).toEqual([]);
  });
});

describe('media picker feedback', () => {
  it.each([false, true])(
    'stays centered and drops the shadow on press, reduced motion %s',
    (reducedMotion) => {
      document.body.innerHTML = `<div id="media-source-overlay"><div class="setup-slot-list"><button class="file-select-btn btn-label-compact" id="btn-local-file" data-target>Local file</button></div></div>`;
      const target = document.querySelector('[data-target]')!;
      const viewport = { ...PHONE, reducedMotion };
      for (const palette of PALETTES) {
        const sizes = STATES.map((state) => {
          applyState(target, palette, state);
          const shadow = cascade(target, null, 'box-shadow', viewport)?.declared.value ?? 'none';
          if (state === 'press' || state === 'touch') expect(shadow).toBe('none');
          else if (palette === 'light') expect(shadow).toBe('var(--shadow-card)');
          return read(target, SHRINK, viewport);
        });
        expect(sizes).toEqual(SHRINK.states);
        applyState(target, palette, 'rest');
        target.setAttribute('data-touch-pressed', '');
        expect(read(target, SHRINK, viewport)).toBe('scale(0.98)');
        expect(cascade(target, null, 'box-shadow', viewport)?.declared.value).toBe('none');
        target.removeAttribute('data-touch-pressed');
      }
    },
  );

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
  it('keeps one fixed colour per theme and contrast mode', () => {
    document.body.innerHTML = `<div class="setup-qr-stage"><button type="button" class="setup-qr-scan-button" data-target>Scan</button></div>`;
    const target = document.querySelector('[data-target]')!;
    const surface = (viewport: Viewport) =>
      computedValue(
        target,
        cascade(target, null, 'background', viewport)!.declared.value,
        viewport,
      );
    const fixed: Record<Palette, string> = {
      dark: '#1c1c1c',
      light: '#f3f3f4',
      'dark more contrast': '#181818',
      'light more contrast': '#dbdbdb',
    };
    for (const palette of PALETTES) {
      applyState(target, palette, 'rest');
      expect(surface(PHONE), palette).toBe(fixed[palette]);
      if (palette.endsWith('more contrast')) {
        document.documentElement.removeAttribute('data-contrast');
        expect(surface({ ...PHONE, prefersContrast: true }), `${palette} by the OS`).toBe(
          fixed[palette],
        );
      }
      for (const state of STATES) {
        applyState(target, palette, state);
        expect(surface({ ...PHONE, forcedColors: true }), `${palette} forced ${state}`).toBe(
          'ButtonFace',
        );
      }
    }
  });

  it('turns its icon blue on hover only while it can be used', () => {
    for (const disabled of [false, true]) {
      document.body.innerHTML = `<div class="setup-guest-qr-stage"><button type="button" class="setup-qr-scan-button" ${disabled ? 'disabled' : ''} data-target>Scan</button></div>`;
      const target = document.querySelector('[data-target]')!;
      applyState(target, 'dark', 'hover');
      const color = (value: string) => computedValue(target, value, PHONE);
      expect(
        color(cascade(target, null, 'color', PHONE)!.declared.value),
        `disabled ${disabled}`,
      ).toBe(color(disabled ? 'var(--text-main)' : 'var(--primary)'));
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

describe('dialog pills preserve their clear layer while surface tokens answer', () => {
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

  it('retains every generated dialog layer at zero opacity in all palettes and states', () => {
    for (const pill of PILLS) {
      document.body.innerHTML = pill.markup;
      const target = document.querySelector('[data-target]')!;
      for (const palette of PALETTES) {
        for (const state of STATES) {
          applyState(target, palette, state);
          expect(read(target, CLEAR_LAYER[0]!, PHONE)).toBe("''");
          expect(read(target, CLEAR_LAYER[1]!, PHONE)).toBe('0');
        }
      }
    }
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
    // Read the actual surface over its dialog panel. The generated layer
    // remains transparent in both the app and OS contrast-setting routes.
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
      expect(opacities, name).toEqual(['0', '0', '0', '0']);
    }
  });
});

/** sRGB channels from 0 to 255 and the alpha of a hex, rgb() or rgba() colour. */
function rgba(colour: string): [number, number, number, number] {
  const value = colour.trim().toLowerCase();
  if (value === 'transparent') return [0, 0, 0, 0];
  const mixed = /^color-mix\(in srgb, (.+) ([\d.]+)%, transparent\)$/u.exec(value);
  if (mixed) {
    const channels = rgba(mixed[1]!);
    return [channels[0], channels[1], channels[2], (channels[3] * Number(mixed[2])) / 100];
  }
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

/** OKLab L is also OKLCH L. Convert the painted sRGB colour, not the raw tint. */
function oklab(colour: readonly number[]): [number, number, number] {
  const [r, g, b] = colour.map((byte) => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r! + 0.5363325363 * g! + 0.0514459929 * b!);
  const m = Math.cbrt(0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!);
  const s = Math.cbrt(0.0883024619 * r! + 0.2817188376 * g! + 0.6299787005 * b!);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function labLightness(colour: readonly number[]): number {
  const channels = colour.map((byte) => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const y = 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
}

interface ColourPair {
  name: string;
  rest: string;
  token?: string;
  backdrops?: readonly string[];
  markup?: string;
  /** Background read from an actual parent, composited over the canvas. */
  panel?: string;
  labels?: readonly string[];
  blue?: boolean;
}

// Rest colours are read from the cascade too: changing a base colour without
// recalculating its hover/press pair must fail. Tints use their real backdrops.
const COLOUR_PAIRS: readonly ColourPair[] = [
  { name: 'surface-2', rest: 'var(--surface-2)', labels: ['var(--text-main)', 'var(--text-sub)'] },
  { name: 'surface-3', rest: 'var(--surface-3)' },
  { name: 'play-action-surface', rest: 'var(--play-action-surface)', labels: ['var(--text-sub)'] },
  { name: 'primary-filled', rest: BLUE, labels: ['#ffffff'], blue: true },
  { name: 'primary', rest: 'var(--primary)', blue: true },
  { name: 'danger-filled', rest: 'var(--danger-filled)', labels: ['#ffffff'] },
  { name: 'youtube-filled', rest: 'var(--youtube-filled)', labels: ['#ffe6eb'] },
  { name: 'inverse-fill', rest: 'var(--text-main)', labels: ['var(--bg)'] },
  {
    name: 'control-danger',
    rest: 'var(--control-danger)',
    backdrops: ['var(--surface-1)'],
    labels: ['var(--danger-foreground)'],
  },
  {
    name: 'control-danger-pill',
    rest: 'var(--control-danger-pill)',
    labels: ['var(--danger-foreground)'],
  },
  {
    name: 'control-danger-dialog',
    rest: DIALOG_DANGER,
    backdrops: ['var(--glass-bg)'],
    labels: ['var(--danger-foreground)'],
  },
  {
    name: 'control-active',
    rest: SELECTED,
    backdrops: ['var(--bg)', 'var(--surface-1)'],
    labels: ['var(--primary)'],
  },
  {
    name: 'accent-action',
    rest: '',
    markup: '<button class="accent-action-btn" data-target>Change nickname</button>',
  },
  {
    name: 'warning-tint',
    rest: '',
    markup:
      '<button class="btn-copy-invite-link" data-mode="recover" data-target>Reconnect</button>',
  },
  { name: 'play-fab-bg', rest: 'var(--play-fab-bg-idle)', labels: ['var(--bg)'] },
  {
    name: 'switch-on',
    rest: '',
    markup: '<button class="room-password-toggle active" aria-checked="true" data-target></button>',
  },
  {
    name: 'setup-tile',
    rest: '',
    // The desktop layout moves the QR stage into the presentation panel;
    // its canvas stays --bg, as it is inside the mobile setup card.
    markup:
      '<div id="setup-desktop-brand"><div id="desktop-diagram-area"><div id="setup-guest-qr-stage"><button class="setup-qr-scan-button" data-target>Scan</button></div></div></div>',
    backdrops: ['var(--bg)'],
  },
  {
    name: 'google-button',
    rest: '',
    markup: '<button class="account-google-button" data-target>Google</button>',
  },
  {
    name: 'diagnostics-action',
    rest: '',
    markup:
      '<div class="debug-memory-overlay"><button class="onboarding-diagnostics-action" data-target>CLOSE</button></div>',
    panel: '.debug-memory-overlay',
    labels: ['#f4f4f4'],
  },
];

describe('hover and press colour pairs keep the same painted lightness step', () => {
  for (const pair of COLOUR_PAIRS) {
    for (const palette of PALETTES) {
      it(`${pair.name}: ${palette}, including the OS contrast preference`, () => {
        document.body.innerHTML = pair.markup ?? '<button data-target>Control</button>';
        const target = document.querySelector('[data-target]')!;
        for (const os of palette.endsWith('more contrast') ? [false, true] : [false]) {
          const viewport = { ...PHONE, prefersContrast: os };
          applyState(target, palette, 'rest');
          if (os) document.documentElement.removeAttribute('data-contrast');
          const colour = (value: string) => rgba(computedValue(target, value, viewport));
          const rest = colour(
            pair.rest || cascade(target, null, 'background', viewport)!.declared.value,
          );
          for (const backdrop of pair.backdrops ?? ['var(--bg)']) {
            let under = colour(backdrop).slice(0, 3);
            if (pair.panel) {
              const panel = document.querySelector(pair.panel)!;
              under = over(
                colour(cascade(panel, null, 'background', viewport)!.declared.value),
                under,
              );
            }
            const before = over(rest, under).map(Math.round);
            const beforeLab = oklab(before);
            for (const state of ['hover', 'press'] as const) {
              const after = over(colour(`var(--${pair.token ?? pair.name}-${state})`), under).map(
                Math.round,
              );
              const afterLab = oklab(after);
              const delta = afterLab[0] - beforeLab[0];
              const targetDelta = palette.startsWith('light') ? 0.031 : 0.029;
              const label = `${pair.name} ${palette} ${state} over ${backdrop}, OS=${os}`;
              const reverse =
                (pair.name === 'inverse-fill' && palette.endsWith('more contrast')) ||
                (pair.name === 'google-button' && palette.startsWith('dark')) ||
                (pair.name === 'control-active' && palette === 'light more contrast');
              const direction = (palette.startsWith('light') ? -1 : 1) * (reverse ? -1 : 1);
              expect(Math.sign(delta), `${label}: direction`).toBe(direction);
              // Near black, a 0.03 OKLCH step is barely visible. These three
              // pairs use the chosen model's 3 L* floor instead.
              const usesLabFloor =
                (pair.name === 'inverse-fill' && palette === 'light more contrast') ||
                (pair.name === 'accent-action' && palette === 'dark more contrast') ||
                (pair.name === 'play-fab-bg' && palette === 'light more contrast');
              if (usesLabFloor) {
                const labDelta = Math.abs(labLightness(after) - labLightness(before));
                expect(labDelta, label).toBeGreaterThanOrEqual(2.8);
                expect(labDelta, label).toBeLessThanOrEqual(3.3);
              } else {
                expect(Math.abs(delta), label).toBeGreaterThanOrEqual(targetDelta * 0.8);
                expect(Math.abs(delta), label).toBeLessThanOrEqual(targetDelta * 1.25);
              }
              if (palette.endsWith('more contrast')) {
                for (const ink of pair.labels ?? []) {
                  expect(
                    contrastRatio(colour(ink), before),
                    `${label}: resting ${ink}`,
                  ).toBeGreaterThanOrEqual(4.5);
                  expect(
                    contrastRatio(colour(ink), after),
                    `${label}: ${ink}`,
                  ).toBeGreaterThanOrEqual(4.5);
                }
              }
              if (pair.blue) {
                const hue = ([, a, b]: readonly number[]) => (Math.atan2(b!, a!) * 180) / Math.PI;
                const hueDelta = Math.abs(((hue(afterLab) - hue(beforeLab) + 540) % 360) - 180);
                expect(hueDelta, `${label}: stays blue`).toBeLessThan(2);
                expect(
                  Math.hypot(afterLab[1], afterLab[2]) / Math.hypot(beforeLab[1], beforeLab[2]),
                  label,
                ).toBeGreaterThanOrEqual(0.8);
              }
            }
          }
        }
      });
    }
  }
});
