import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import cascadeLayers from '@csstools/postcss-cascade-layers';
import isPseudoClass from '@csstools/postcss-is-pseudo-class';
import { buttonColorsPlugin } from '../scripts/button-colors.mts';
import {
  cleanupContexts,
  createHostGuestContexts,
  useAnonymousAccountSession,
} from './helpers/context-factory.ts';
import { uploadFixtures } from './helpers/file-upload.ts';
import { readInkBox } from './helpers/ink.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import {
  answerProClock,
  OWNER_RECOVERY_CLAIM,
  PRESENCE_INCARNATION_ID,
  PRO_ROOM_CODE,
  PRO_SIGNALING_ORIGIN,
  fulfillProJson,
  ownerSnapshot,
  proCorsHeaders,
} from './helpers/pro-room-fixture.ts';
import { connectHostAndGuest, setupHostAndStart } from './helpers/setup-flow.ts';
import { configureFakeYt } from './helpers/fake-yt.ts';
import { installLocalYouTube, submitYouTubeSource } from './helpers/youtube-source.ts';
import {
  navigateToSubtab,
  navigateToTab,
  readState,
  waitForPlaylistCount,
  waitForState,
  waitForViewTransitionEnd,
} from './helpers/wait.ts';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { APP_DICTIONARIES } from '../src/i18n/catalogs.ts';

/**
 * Every visible shape uses its resting surface's hover and press colour pair.
 * The painted OKLCH lightness changes about 0.03, including blue fills and
 * selected controls. Scaling controls share one press size at every width.
 * Disabled, locked and busy controls stay still. Dialog pills retain their
 * generated ::before at zero opacity to preserve resting text rendering.
 * Forced colours keep every resting surface; only a pressed play button
 * fills with Highlight there.
 * A touch press is read with the hover gate off, as hover-pointer.ts does.
 * The unit counterpart resolves these rows through the source cascade.
 */

// The whole app stylesheet as css/app.css imports it, through the legacy
// layer lowering the build applies.
const appCss = ['css/style.css', 'css/desktop.css', 'css/rtl.css', 'css/playback-actions.css']
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n');
const compiledCss = postcss([
  buttonColorsPlugin,
  cascadeLayers(),
  isPseudoClass({ preserve: false }),
])
  .process(appCss, { from: undefined })
  .then((result) => result.css);

const PALETTES = [
  { name: 'dark', theme: 'dark', contrast: 'normal' },
  { name: 'light', theme: 'light', contrast: 'normal' },
  { name: 'dark more contrast', theme: 'dark', contrast: 'more' },
  { name: 'light more contrast', theme: 'light', contrast: 'more' },
] as const;
type PaletteName = (typeof PALETTES)[number]['name'];

interface Reading {
  background: string;
  backgroundImage: string;
  boxShadow: string;
  transform: string;
  scale: string;
  color: string;
  /** A dialog pill's layer of its label colour, its ::before. */
  layer: { content: string; opacity: number; color: string };
  /** How far the control's content scrolls past its padding box, across and down. */
  overflow: { x: number; y: number };
}

/** Reads a control after every running transition on it has finished. */
async function readControl(target: Locator, pseudo: string | null = null): Promise<Reading> {
  return target.evaluate(async (element, pseudoElement) => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished.catch(() => undefined)),
    );
    const css = getComputedStyle(element);
    const surface = pseudoElement ? getComputedStyle(element, pseudoElement) : css;
    const layer = getComputedStyle(element, '::before');
    return {
      background: surface.backgroundColor,
      backgroundImage: surface.backgroundImage,
      boxShadow: css.boxShadow,
      transform: css.transform,
      scale: css.scale,
      color: css.color,
      layer: {
        content: layer.content,
        opacity: Number(layer.opacity),
        color: layer.backgroundColor,
      },
      overflow: {
        x: element.scrollWidth - element.clientWidth,
        y: element.scrollHeight - element.clientHeight,
      },
    };
  }, pseudo);
}

/** Whether a reading's layer is generated at all. */
function layerDrawn(reading: Reading): boolean {
  return reading.layer.content !== 'none' && reading.layer.content !== 'normal';
}

/**
 * The colour a pill paints 8px in from its left end (or its right) on its
 * middle line: inside the pill and left of its label (the side padding is at
 * least 14px), so the surface and its layer, not the label. Channels 0 to
 * 255, averaged over a 2px square. The decode runs on a document canvas,
 * which WebKit on Windows reads where an OffscreenCanvas does not. 'allow'
 * samples an animation held at a time of its run, which 'disabled' would
 * finish first.
 */
async function samplePill(
  page: Page,
  target: Locator,
  {
    animations = 'disabled',
    side = 'left',
  }: { animations?: 'disabled' | 'allow'; side?: 'left' | 'right' } = {},
): Promise<number[]> {
  const box = await target.boundingBox();
  if (!box) throw new Error('The pill has no box');
  const clip = {
    x: Math.round(side === 'left' ? box.x + 8 : box.x + box.width - 10),
    y: Math.round(box.y + box.height / 2) - 1,
    width: 2,
    height: 2,
  };
  const png = await page.screenshot({ clip, animations, caret: 'hide' });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const sum = [0, 0, 0];
    for (let index = 0; index < data.length; index += 4) {
      for (let channel = 0; channel < 3; channel += 1) sum[channel]! += data[index + channel]!;
    }
    return sum.map((value) => value / (data.length / 4));
  }, png.toString('base64'));
}

/** A computed colour's channels (0 to 255) and its alpha. */
function rgbaOf(color: string): number[] {
  const channels = (/rgba?\(([^)]*)\)/u.exec(color)?.[1] ?? '')
    .split(/[\s,/]+/u)
    .filter(Boolean)
    .map(Number);
  if (channels.length < 3) throw new Error(`Unexpected colour ${color}`);
  return [channels[0]!, channels[1]!, channels[2]!, channels[3] ?? 1];
}

/** `top`, with its alpha, painted over the opaque `under`, in sRGB. */
function paintOver(top: readonly number[], under: readonly number[]): number[] {
  const alpha = top[3] ?? 1;
  return [0, 1, 2].map((channel) => top[channel]! * alpha + under[channel]! * (1 - alpha));
}

/** The WCAG 2 contrast ratio of two opaque sRGB colours. */
function contrastRatio(first: readonly number[], second: readonly number[]): number {
  const luminance = (color: readonly number[]): number => {
    const [red, green, blue] = [0, 1, 2]
      .map((channel) => color[channel]! / 255)
      .map((channel) =>
        channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
      );
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter! + 0.05) / (darker! + 0.05);
}

/**
 * A dialog pill's label against what the pill paints under it in a dialog:
 * its surface over the dialog panel, then its label colour layer over both,
 * from the computed colours and the layer's computed opacity.
 */
function labelContrast(reading: Reading, panel: string): number {
  const ink = rgbaOf(reading.color);
  const surface = paintOver(rgbaOf(reading.background), rgbaOf(panel));
  const painted = paintOver([ink[0]!, ink[1]!, ink[2]!, reading.layer.opacity], surface);
  return contrastRatio(ink, painted);
}

/** A token's colour where the control sits, so palette and row variables apply. */
async function resolveToken(target: Locator, token: string): Promise<string> {
  return target.evaluate((element, value) => {
    const probe = document.createElement('span');
    (element.parentElement ?? document.body).appendChild(probe);
    probe.style.backgroundColor = value;
    const resolved = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return resolved;
  }, token);
}

/** The colour a dialog's panel (.dialog) paints in the page's palette. */
async function dialogPanel(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.className = 'dialog';
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
}

const PRESS_SCALE = 0.98;

/** The press scale a reading shows, or 1 when it does not shrink. */
function shrinkOf(reading: Reading, scaleProperty = false): number {
  if (scaleProperty) return reading.scale === 'none' ? 1 : Number(reading.scale);
  if (reading.transform === 'none') return 1;
  const values = /^matrix\(([^)]*)\)$/u
    .exec(reading.transform)?.[1]
    ?.split(',')
    .map((value) => Number(value.trim()));
  if (!values || values.length !== 6) throw new Error(`Unexpected transform ${reading.transform}`);
  const [a, b, c, d, e, f] = values as [number, number, number, number, number, number];
  // A shrink scales evenly around the centre and never moves the control.
  if (Math.abs(a - d) > 0.0005 || b !== 0 || c !== 0 || e !== 0 || f !== 0) {
    throw new Error(`Not a plain shrink: ${reading.transform}`);
  }
  return a;
}

async function setHoverGate(page: Page, on: boolean): Promise<void> {
  await page.evaluate((gate) => {
    document.documentElement.toggleAttribute('data-hover-pointer', gate);
  }, on);
}

/** A reading and, for a sampled pill, the colour it paints (samplePill). */
type Look = Reading & { pixel?: number[] };

/** Hover, mouse press and touch-look press readings of one control. */
async function pointerReadings(
  page: Page,
  target: Locator,
  pseudo: string | null,
  sample = false,
): Promise<{ rest: Look; hover: Look; press: Look; touch: Look }> {
  const look = async (): Promise<Look> => {
    const reading = await readControl(target, pseudo);
    return sample ? { ...reading, pixel: await samplePill(page, target) } : reading;
  };
  // A sampled pill is in view before its resting sample.
  if (sample) await target.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  const rest = await look();
  await target.hover();
  const hover = await look();
  await page.mouse.down();
  const press = await look();
  await page.mouse.up();
  await setHoverGate(page, false);
  await page.mouse.down();
  const touch = await look();
  await page.mouse.up();
  await setHoverGate(page, true);
  await page.mouse.move(1, 1);
  return { rest, hover, press, touch };
}

/**
 * What is wrong with a dialog pill's layer in one state: it must be drawn in
 * the label colour at `opacity` without growing the pill's scroll size (a
 * label overflow check reads it), and the pill must paint its resting colour
 * mixed with the label colour by that much (within 3 of 255 per channel).
 */
function layerProblems(name: string, look: Look, opacity: number, rest: Look): string[] {
  const problems: string[] = [];
  if (!layerDrawn(look)) problems.push(`${name}: no layer (content ${look.layer.content})`);
  if (look.overflow.x > 0 || look.overflow.y > 0) {
    problems.push(`${name}: scrolls ${look.overflow.x} x ${look.overflow.y} px past the pill`);
  }
  if (Math.abs(look.layer.opacity - opacity) > 0.001) {
    problems.push(`${name}: layer opacity ${look.layer.opacity}, expected ${opacity}`);
  }
  if (look.layer.color !== look.color) {
    problems.push(`${name}: layer colour ${look.layer.color}, label ${look.color}`);
  }
  if (look.pixel && rest.pixel) {
    const base = rgbaOf(rest.background);
    const under = rest.pixel.map((value, channel) =>
      base[3]! < 1 ? (value - base[channel]! * base[3]!) / (1 - base[3]!) : value,
    );
    const expected = paintOver(rgbaOf(look.background), under);
    const off = Math.max(
      ...expected.map((value, channel) => Math.abs(value - look.pixel![channel]!)),
    );
    if (off > 3) {
      problems.push(
        `${name}: paints ${look.pixel.map(Math.round).join(',')}, expected ${expected.map(Math.round).join(',')}`,
      );
    }
  }
  return problems;
}

interface Family {
  name: string;
  /** Section markup; the control under test carries data-target. */
  markup: string;
  /** Rest, hover and press surfaces, as tokens or colours. A finger's press matches the mouse press. */
  surface: readonly [string, string, string];
  palettes?: Partial<Record<PaletteName, readonly [string, string, string]>>;
  /** The press shrink, or null for a control that never moves. */
  shrink: number | null;
  pseudo?: string;
  /** The selection bar circles shrink with the scale property. */
  scaleProperty?: boolean;
  /** Casts the light card shadow at rest in the light palette. */
  cardShadow?: true;
  /** A dialog pill's label colour layer at rest, on hover and pressed (mouse or finger). */
  layer?: readonly [number, number, number];
  /**
   * Rest, hover and press surfaces in forced colours, as system colours. A
   * family without them keeps its resting surface in every state there: the
   * system colours own the states.
   */
  forced?: readonly [string, string, string];
}

const S2 = 'var(--surface-2)';
const S2_HOVER = 'var(--surface-2-hover)';
const S2_PRESS = 'var(--surface-2-press)';
const PLAY_HOVER = 'var(--play-action-surface-hover)';
const PLAY_PRESS = 'var(--play-action-surface-press)';
const PLAY = 'var(--play-action-surface)';
const SELECTED = 'var(--control-active)';
const BLUE = 'var(--primary-filled)';
const still = (surface: string): readonly [string, string, string] => [surface, surface, surface];
const DIALOG_DANGER = 'var(--control-danger-dialog)';
/** The generated layer remains clear in every state. */
const LAYER = [0, 0, 0] as const;
/** The layer of a dialog pill that cannot be used: always clear. */
const CLEAR = [0, 0, 0] as const;

const playRow = (target: 'sync' | 'media', attributes = '', sharing = false) => `
  <div class="play-action-buttons play-actions-row" data-sharing="${sharing}">
    <button class="file-select-btn file-select-btn-large flex-1" id="btn-sync" ${target === 'sync' ? `${attributes} data-target` : sharing ? 'disabled' : ''}><span class="play-action-sync-content"><span class="play-action-label">Sync</span></span></button>
    <button class="file-select-btn file-select-btn-large flex-1" id="btn-media-source" ${target === 'media' ? `${attributes} data-target` : ''}><span class="play-action-media-content"><span class="play-action-label">Media</span></span><span class="play-action-stop-content"><span class="play-action-label">Stop</span></span></button>
  </div>`;
const accountRow = (target: 'logout' | 'delete' | 'close') => `
  <div class="account-dialog-actions adaptive-action-group">
    <button type="button" class="dialog-secondary btn-label-compact" id="btn-account-logout" ${target === 'logout' ? 'data-target' : ''}>Sign out</button>
    <button type="button" class="dialog-secondary dialog-danger btn-label-compact" id="btn-account-delete" ${target === 'delete' ? 'data-target' : ''}>Delete account</button>
    <button type="button" class="dialog-primary account-dialog-account-close adaptive-action-group-full" id="btn-account-center-close" ${target === 'close' ? 'data-target' : ''}>Close</button>
  </div>`;
/** A leave confirmation's pair: the grey Stay and the red Leave (dialog.ts tone 'danger'). */
const leaveRow = (target: 'stay' | 'leave') => `
  <div class="dialog-actions adaptive-action-group">
    <button type="button" class="dialog-secondary" id="btn-dialog-secondary" ${target === 'stay' ? 'data-target' : ''}>Stay</button>
    <button type="button" class="dialog-primary dialog-danger" id="btn-dialog-ok" ${target === 'leave' ? 'data-target' : ''}>Leave</button>
  </div>`;
const settingsGrid = (locked: boolean, target: 'chip' | 'selected') => `
  <div id="tab-settings"><div class="channel-grid${locked ? ' host-ctrl-locked' : ''}" id="grid-reverb" role="group" ${locked ? 'aria-disabled="true"' : ''}>
    <button type="button" class="ch-opt" aria-pressed="false" ${target === 'chip' ? 'data-target' : ''}>Studio</button>
    <button type="button" class="ch-opt active" aria-pressed="true" ${target === 'selected' ? 'data-target' : ''}>Off</button>
  </div></div>`;
const demo = (inner: string) =>
  `<div id="demo-overlay" class="demo-overlay active" style="position: static; overflow: visible">${inner}</div>`;
/** The play tab's round play button, between previous and next. */
const playFab = (attributes = '') =>
  `<div class="play-btn-group"><button class="play-fab" id="play-btn" ${attributes} data-target>P</button></div>`;

const FAMILIES: readonly Family[] = [
  {
    name: 'Startup failure Retry',
    markup:
      '<div class="bootstrap-failure" style="position:static;display:block;opacity:1;visibility:visible;transform:none"><div class="dialog"><div class="dialog-actions adaptive-action-group"><button class="dialog-primary" id="bootstrap-retry" data-target>Retry</button></div></div></div>',
    surface: [BLUE, 'var(--primary-filled-hover)', 'var(--primary-filled-press)'],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Diagnostics Close',
    markup:
      '<div class="debug-memory-overlay onboarding-diagnostics-overlay" style="position:static"><button class="onboarding-diagnostics-action" data-target>CLOSE</button></div>',
    surface: [
      'rgba(255, 255, 255, 0.1)',
      'var(--diagnostics-action-hover)',
      'var(--diagnostics-action-press)',
    ],
    shrink: null,
  },
  {
    name: 'Diagnostics action while disabled',
    markup:
      '<div class="debug-memory-overlay onboarding-diagnostics-overlay" style="position:static"><button class="onboarding-diagnostics-action" disabled data-target>COPY</button></div>',
    surface: still('rgba(255, 255, 255, 0.1)'),
    shrink: null,
  },
  {
    name: 'Google sign-in',
    markup: '<button class="account-google-button" data-target>Google</button>',
    surface: ['#ffffff', 'var(--google-button-hover)', 'var(--google-button-press)'],
    palettes: {
      light: ['#131314', 'var(--google-button-hover)', 'var(--google-button-press)'],
      'light more contrast': [
        '#131314',
        'var(--google-button-hover)',
        'var(--google-button-press)',
      ],
    },
    shrink: PRESS_SCALE,
  },
  {
    name: 'Chat preview',
    markup: '<button class="chat-preview-btn" id="chat-preview-btn" data-target>Chat</button>',
    surface: [PLAY, PLAY_HOVER, PLAY_PRESS],
    shrink: PRESS_SCALE,
    cardShadow: true,
  },
  {
    name: 'Sync',
    markup: playRow('sync'),
    surface: [PLAY, PLAY_HOVER, PLAY_PRESS],
    shrink: PRESS_SCALE,
    cardShadow: true,
  },
  {
    name: 'Media',
    markup: playRow('media'),
    surface: [PLAY, PLAY_HOVER, PLAY_PRESS],
    shrink: PRESS_SCALE,
    cardShadow: true,
  },
  {
    name: 'Syncing (aria-disabled and busy)',
    markup: playRow('sync', 'aria-disabled="true" aria-busy="true"'),
    surface: still(PLAY),
    shrink: null,
  },
  {
    name: 'Media unavailable (aria-disabled)',
    markup: playRow('media', 'aria-disabled="true"'),
    surface: still(PLAY),
    shrink: null,
  },
  {
    name: 'Stop Sharing',
    markup: playRow('media', '', true),
    surface: [
      'var(--play-action-stop-surface)',
      'var(--play-action-stop-hover)',
      'var(--play-action-stop-hover)',
    ],
    shrink: PRESS_SCALE,
  },
  // Dialog pills use their surface pair and keep their transparent layer.
  {
    name: 'Sign out',
    markup: accountRow('logout'),
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
    layer: LAYER,
  },
  {
    name: 'Delete account',
    markup: accountRow('delete'),
    surface: [
      DIALOG_DANGER,
      'var(--control-danger-dialog-hover)',
      'var(--control-danger-dialog-press)',
    ],
    shrink: PRESS_SCALE,
    layer: LAYER,
  },
  {
    name: 'Close (blue)',
    markup: accountRow('close'),
    surface: [BLUE, 'var(--primary-filled-hover)', 'var(--primary-filled-press)'],
    shrink: PRESS_SCALE,
    layer: LAYER,
  },
  {
    name: 'Stay (grey)',
    markup: leaveRow('stay'),
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
    layer: LAYER,
  },
  {
    name: 'Leave (red primary)',
    markup: leaveRow('leave'),
    surface: [
      DIALOG_DANGER,
      'var(--control-danger-dialog-hover)',
      'var(--control-danger-dialog-press)',
    ],
    shrink: PRESS_SCALE,
    layer: LAYER,
  },
  {
    name: 'Grey dialog button, disabled',
    markup: `<div class="dialog-actions"><button type="button" class="dialog-secondary" disabled data-target>Cancel</button></div>`,
    surface: still(S2),
    shrink: null,
    layer: CLEAR,
  },
  {
    name: 'Grey dialog button, aria-disabled',
    markup: `<div class="dialog-actions"><button type="button" class="dialog-secondary" aria-disabled="true" data-target>Cancel</button></div>`,
    surface: still(S2),
    shrink: null,
    layer: CLEAR,
  },
  {
    name: 'Copy before a playlist is picked (disabled blue)',
    markup: `<div class="dialog-actions"><button type="button" class="dialog-primary" disabled data-target>Copy</button></div>`,
    surface: still(BLUE),
    shrink: null,
    layer: CLEAR,
  },
  {
    name: 'Join a Room',
    markup: `<div class="ob-actions"><button class="btn-ob-secondary" data-target>Join</button></div>`,
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Please wait... (disabled)',
    markup: `<div class="ob-actions"><button class="btn-ob-secondary" disabled data-target>Please wait...</button></div>`,
    surface: still(S2),
    shrink: null,
  },
  {
    name: 'Create a room (blue)',
    markup: `<div class="ob-actions"><button class="btn-ob-primary" data-target>Create</button></div>`,
    surface: [BLUE, 'var(--primary-filled-hover)', 'var(--primary-filled-press)'],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Joining... (disabled blue)',
    markup: `<div class="ob-actions"><button class="btn-ob-primary" disabled data-target>Joining...</button></div>`,
    surface: still(BLUE),
    shrink: null,
  },
  {
    name: 'Go back circle',
    markup: `<div class="ob-actions"><button class="btn-ob-icon" data-target>Back</button></div>`,
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Go back circle while a join runs (disabled)',
    markup: `<div class="ob-actions"><button class="btn-ob-icon" disabled data-target>Back</button></div>`,
    surface: still(S2),
    shrink: null,
  },
  {
    name: 'Copy invite link',
    markup: `<div class="qr-container"><button type="button" class="btn-copy-invite-link" data-mode="copy" aria-disabled="false" data-target><span data-i18n="connect.copy_invite_link">Copy invite link</span></button></div>`,
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Reconnecting invite button (aria-disabled)',
    markup: `<div class="qr-container"><button type="button" class="btn-copy-invite-link" data-mode="recovering" aria-disabled="true" data-target><span data-i18n="connect.copy_invite_link">Reconnecting</span></button></div>`,
    surface: still('rgba(245, 158, 11, 0.08)'),
    shrink: null,
  },
  {
    name: 'Manual sync -10',
    markup: `<div class="sync-nudge-row"><button class="sync-nudge-btn" data-target>-10</button></div>`,
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Manual sync Reset',
    markup: `<div class="sync-bottom-row adaptive-action-group"><button class="sync-reset-btn" data-target>Reset</button><button class="sync-done-btn">Done</button></div>`,
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Manual sync Done (blue)',
    markup: `<div class="sync-bottom-row adaptive-action-group"><button class="sync-reset-btn">Reset</button><button class="sync-done-btn" data-target>Done</button></div>`,
    surface: [BLUE, 'var(--primary-filled-hover)', 'var(--primary-filled-press)'],
    shrink: PRESS_SCALE,
  },
  {
    name: 'LOGIN badge',
    markup: `<div class="header-right"><button type="button" class="role-badge" id="role-badge" data-target><span id="role-text">LOGIN</span></button></div>`,
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Signed-in nickname badge (blue)',
    markup: `<div class="header-right"><button type="button" class="role-badge account-authenticated" id="role-badge" data-target><span id="role-text">Nickname</span></button></div>`,
    surface: [BLUE, 'var(--primary-filled-hover)', 'var(--primary-filled-press)'],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Selection bar Cancel circle',
    markup: `<div class="playlist-selection-bar" style="position: static; animation: none"><button type="button" class="playlist-selection-action playlist-selection-cancel" data-target>x</button></div>`,
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
    scaleProperty: true,
  },
  {
    name: 'Repeat circle when off',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn" id="btn-repeat" data-target>R</button></div>`,
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
    pseudo: '::before',
  },
  {
    name: 'Repeat circle when on',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn active" id="btn-repeat" data-target>R</button></div>`,
    surface: ['var(--primary)', 'var(--primary-hover)', 'var(--primary-press)'],
    palettes: { 'light more contrast': [BLUE, 'var(--primary-hover)', 'var(--primary-press)'] },
    shrink: PRESS_SCALE,
    pseudo: '::before',
  },
  {
    name: 'Repeat one circle when on',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn active-one" id="btn-repeat" data-target>R</button></div>`,
    surface: ['var(--primary)', 'var(--primary-hover)', 'var(--primary-press)'],
    palettes: { 'light more contrast': [BLUE, 'var(--primary-hover)', 'var(--primary-press)'] },
    shrink: PRESS_SCALE,
    pseudo: '::before',
  },
  {
    name: 'Shuffle circle a guest cannot use (aria-disabled)',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn" id="btn-shuffle" aria-disabled="true" data-target>S</button></div>`,
    surface: still(S2),
    shrink: null,
    pseudo: '::before',
  },
  {
    // Dimmed outside desktop Chromium (src/ui/player-controls.ts); a press
    // only shows a toast that says why.
    name: 'System audio option a device cannot share (dimmed)',
    markup: `<div id="media-source-overlay"><div class="setup-slot-list"><button class="file-select-btn btn-label-compact unsupported" id="btn-system-audio" data-target><div class="btn-icon-bg"></div><span class="media-source-label-row"><span class="media-source-label-text">System audio</span></span></button></div></div>`,
    surface: still(PLAY),
    shrink: null,
  },
  {
    name: 'System audio while preparing (busy and aria-disabled)',
    markup:
      '<div id="media-source-overlay"><div class="setup-slot-list"><button class="file-select-btn btn-label-compact" id="btn-system-audio" aria-busy="true" aria-disabled="true" data-target>Preparing</button></div></div>',
    surface: still(PLAY),
    shrink: null,
  },
  {
    name: 'Settings chip',
    markup: settingsGrid(false, 'chip'),
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Selected settings chip',
    markup: settingsGrid(false, 'selected'),
    surface: [SELECTED, 'var(--control-active-hover)', 'var(--control-active-press)'],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Locked settings chip',
    markup: settingsGrid(true, 'chip'),
    surface: still(S2),
    shrink: null,
  },
  {
    name: 'Selected chip in a locked group',
    markup: settingsGrid(true, 'selected'),
    surface: still(SELECTED),
    shrink: null,
  },
  {
    name: 'Demo effect choice',
    markup: demo(
      `<div class="demo-effects-content"><div class="demo-large-actions"><button type="button" class="ch-opt demo-choice" aria-pressed="false" data-target>Bass</button></div></div>`,
    ),
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Selected demo effect choice',
    markup: demo(
      `<div class="demo-effects-content"><div class="demo-large-actions"><button type="button" class="ch-opt demo-choice" aria-pressed="true" data-target>Bass</button></div></div>`,
    ),
    surface: [SELECTED, 'var(--control-active-hover)', 'var(--control-active-press)'],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Demo role switch',
    markup: demo(
      `<div class="demo-role-segmented" role="group"><button type="button" aria-pressed="false" data-target>Left</button><button type="button" aria-pressed="true">Bass</button></div>`,
    ),
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Selected demo role',
    markup: demo(
      `<div class="demo-role-segmented" role="group"><button type="button" aria-pressed="false">Left</button><button type="button" aria-pressed="true" data-target>Bass</button></div>`,
    ),
    surface: [SELECTED, 'var(--control-active-hover)', 'var(--control-active-press)'],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Demo step dot',
    markup: demo(
      `<div class="demo-step-nav" style="position: static"><button type="button" class="active" data-demo-step="1"><span>1. Connect</span></button><button type="button" data-demo-step="2" data-target><span>2. Role</span></button><button type="button" class="demo-step-next">Next</button></div>`,
    ),
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Demo step dot folding away (is-collapsing)',
    markup: demo(
      `<div class="demo-step-nav" style="position: static"><button type="button" class="active" data-demo-step="1"><span>1. Connect</span></button><button type="button" class="is-collapsing" data-demo-step="2" data-target><span>2. Role</span></button><button type="button" class="demo-step-next">Next</button></div>`,
    ),
    surface: still(S2),
    shrink: PRESS_SCALE,
  },
  {
    name: 'Current demo step',
    markup: demo(
      `<div class="demo-step-nav" style="position: static"><button type="button" class="active" data-demo-step="1" data-target><span>1. Connect</span></button><button type="button" class="demo-step-next">Next</button></div>`,
    ),
    surface: [SELECTED, 'var(--control-active-hover)', 'var(--control-active-press)'],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Demo play while loading (disabled)',
    markup: `<div class="demo-controls-expanded"><div class="demo-inline-controls"><div class="demo-inline-transport"><button type="button" class="demo-play-button" disabled data-target>P</button></div></div></div>`,
    surface: still('transparent'),
    shrink: null,
  },
  {
    name: 'Demo play (icon only)',
    markup: `<div class="demo-controls-expanded"><div class="demo-inline-controls"><div class="demo-inline-transport"><button type="button" class="demo-play-button" data-target>P</button></div></div></div>`,
    surface: still('transparent'),
    shrink: PRESS_SCALE,
  },
  {
    // Forced colours fill a pressed play button with Highlight, under a mouse
    // as under a finger.
    name: 'Play button',
    markup: playFab(),
    surface: ['var(--play-fab-bg-idle)', 'var(--play-fab-bg-hover)', 'var(--play-fab-bg-press)'],
    forced: ['ButtonFace', 'ButtonFace', 'Highlight'],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Play button without media to play (aria-disabled)',
    markup: playFab('aria-disabled="true"'),
    surface: still('var(--play-fab-bg-disabled)'),
    shrink: null,
  },
  {
    name: 'Change nickname (blue tint)',
    markup: `<div><button class="accent-action-btn" data-target>Change nickname</button></div>`,
    surface: [
      'rgba(0, 122, 255, 0.08)',
      'var(--accent-action-hover)',
      'var(--accent-action-press)',
    ],
    shrink: PRESS_SCALE,
  },
  {
    name: 'Leave this session (red tint)',
    markup: `<div><button class="leave-session-btn" data-target>Leave</button></div>`,
    surface: [
      'var(--control-danger-pill)',
      'var(--control-danger-pill-hover)',
      'var(--control-danger-pill-press)',
    ],
    shrink: PRESS_SCALE,
  },
];

/** The media picker's Close circle exists only in the compact layout (720 to 1279px). */
const COMPACT_FAMILIES: readonly Family[] = [
  {
    name: 'Media picker Close circle',
    markup: `<div id="media-source-overlay"><div class="ob-actions"><button class="btn-ob-secondary flex-1" id="btn-close-media-popup" data-target><span>Close</span></button></div></div>`,
    surface: [S2, S2_HOVER, S2_PRESS],
    shrink: PRESS_SCALE,
  },
];

/** The hints that draw attention to a control, 0.4 s with the tint and 0.4 s without. */
const HINTS = [
  {
    name: 'Media (first room entry, and Play without media)',
    markup: playRow('media'),
    className: 'attention-hint',
    tint: 'rgba(var(--primary-rgb), 0.4)',
  },
  {
    name: 'Pinned notice',
    markup: `<div class="chat-pinned-notice" data-target><button type="button" class="chat-pinned-notice-open">Notice</button></div>`,
    className: 'notice-attention-hint',
    tint: 'rgba(255, 193, 7, 0.4)',
  },
] as const;

function familyPage(
  families: readonly Pick<Family, 'markup'>[],
  css: string,
  palette: (typeof PALETTES)[number],
): string {
  return `<!doctype html>
    <html data-theme="${palette.theme}" data-contrast="${palette.contrast}" data-hover-pointer>
      <head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>
      <body class="fouc-loaded" style="overflow: auto">
        <main style="display: block; padding: 16px 12px 400px">
          ${families
            .map(
              (family, index) =>
                `<section data-family="${index}" style="display: block; position: relative; margin: 0 0 20px">${family.markup}</section>`,
            )
            .join('')}
        </main>
      </body>
    </html>`;
}

async function checkFamilies(
  page: Page,
  families: readonly Family[],
  palette: (typeof PALETTES)[number],
): Promise<string[]> {
  const problems: string[] = [];
  for (const [index, family] of families.entries()) {
    const target = page.locator(`section[data-family="${index}"] [data-target]`);
    const pseudo = family.pseudo ?? null;
    const surface = family.palettes?.[palette.name] ?? family.surface;
    const [rest, hover, press] = await Promise.all(
      surface.map((token) => resolveToken(target, token)),
    );
    const readings = await pointerReadings(page, target, pseudo, family.layer !== undefined);
    const expected = { rest, hover, press, touch: press };
    // The panel a usable dialog pill sits on in a dialog.
    const panel = family.layer && family.shrink !== null ? await dialogPanel(page) : null;
    for (const state of ['rest', 'hover', 'press', 'touch'] as const) {
      const reading = readings[state];
      const label = `${palette.name} ${family.name} ${state}`;
      if (surface[0] === BLUE && reading.backgroundImage !== 'none') {
        problems.push(`${label}: expected a solid primary surface, got ${reading.backgroundImage}`);
      }
      if (reading.background !== expected[state]) {
        problems.push(`${label}: surface ${reading.background}, expected ${expected[state]}`);
      }
      const pressed = state === 'press' || state === 'touch';
      if (pressed && reading.boxShadow !== 'none') {
        problems.push(`${label}: pressed control still casts ${reading.boxShadow}`);
      }
      if (
        state === 'rest' &&
        family.cardShadow &&
        palette.name === 'light' &&
        reading.boxShadow === 'none'
      ) {
        problems.push(`${label}: no card shadow`);
      }
      const wanted = pressed && family.shrink !== null ? family.shrink : 1;
      const actual = shrinkOf(reading, family.scaleProperty);
      if (Math.abs(actual - wanted) > 0.001) {
        problems.push(`${label}: scale ${actual}, expected ${wanted}`);
      }
      if (family.scaleProperty && reading.transform !== 'none') {
        problems.push(`${label}: transform ${reading.transform}, expected none`);
      }
      if (family.layer) {
        const [atRest, hovered, held] = family.layer;
        const opacity = state === 'rest' ? atRest : state === 'hover' ? hovered : held;
        problems.push(...layerProblems(label, reading, opacity, readings.rest));
        // More contrast keeps 4.5:1 for every label (owner rule 2026-10-27);
        // the default palettes do not chase it.
        if (palette.contrast === 'more' && panel) {
          const ratio = labelContrast(reading, panel);
          if (ratio < 4.5) problems.push(`${label}: label contrast ${ratio.toFixed(2)}:1`);
        }
      }
    }
  }
  return problems;
}

/** A control that changes its colors without a pointer: `turn` on the target, or on `at`. */
interface Choice {
  name: string;
  markup: string;
  /** A class ('.name') or an attribute ('name=value') that comes and goes. */
  turn: readonly string[];
  at?: string;
}

const icon = '<svg width="20" height="20" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>';
const trackRow = `<ul class="playlist-ul"><li class="playlist-entry">
  <div class="track-item" data-target>
    <button type="button" class="track-leading playlist-reorder-handle"><span class="track-idx">1</span></button>
    <button type="button" class="track-name"><span class="track-name-text">Track</span></button>
    <button type="button" class="btn-playlist-select" aria-pressed="false"><svg viewBox="0 0 24 24"><path class="playlist-select-minus" d="M4 12h16" /><path class="playlist-select-mark" d="M4 12h16" /></svg></button>
  </div>
</li></ul>`;
const CHOICES: readonly Choice[] = [
  {
    name: 'Tab',
    markup: `<nav class="bottom-nav" style="position: static"><button class="nav-item" data-target>${icon}<span>Play</span></button></nav>`,
    turn: ['.active'],
  },
  {
    name: 'Settings chip with an icon',
    markup: `<div id="tab-settings"><div class="channel-grid"><button type="button" class="ch-opt" aria-pressed="false" data-target>${icon}Studio</button></div></div>`,
    turn: ['.active', 'aria-pressed=true'],
  },
  {
    name: 'Repeat',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn" id="btn-repeat" data-target>${icon}</button></div>`,
    turn: ['.active'],
  },
  { name: 'Play button', markup: playFab(), turn: ['aria-disabled=true'] },
  { name: 'Current track', markup: trackRow, turn: ['.active'] },
  {
    name: 'Track picked for removal',
    markup: trackRow,
    turn: ['.is-removal-selected'],
    at: '.playlist-entry',
  },
  {
    name: 'Mark of a picked track',
    markup: trackRow,
    turn: ['aria-pressed=true'],
    at: '.btn-playlist-select',
  },
  {
    name: 'Current video of a playlist',
    markup:
      '<ul class="playlist-ul"><li class="playlist-entry"><div class="sub-track-item" role="button" data-target><span class="sub-idx">1</span><span class="sub-name">Video</span></div></li></ul>',
    turn: ['.active'],
  },
  {
    name: 'Language',
    markup: `<button class="language-option" data-target><span class="language-option-label"><span class="language-option-native">A</span><span class="language-option-english">B</span></span><span class="language-option-check">${icon}</span></button>`,
    turn: ['.active'],
  },
  {
    name: 'Room password switch',
    markup:
      '<button type="button" class="room-password-toggle" role="switch" aria-checked="false" data-target><span class="room-password-toggle-knob"></span></button>',
    turn: ['aria-checked=true'],
  },
  {
    name: 'Permission switch',
    markup:
      '<div class="administrator-permissions-dialog"><button class="administrator-permission-row" role="switch" aria-checked="false" data-target><span class="administrator-permission-toggle"><span class="administrator-permission-toggle-knob"></span></span></button></div>',
    turn: ['aria-checked=true'],
  },
  {
    name: 'Chat command',
    markup:
      '<div class="chat-cmd-item" role="option" data-target><span class="chat-cmd-usage">/help</span><span class="chat-cmd-desc">Help</span></div>',
    turn: ['.active'],
  },
  {
    name: 'Header badge on sign-in',
    markup:
      '<div class="header-right"><button type="button" class="role-badge" id="role-badge" data-target><span id="role-text">LOGIN</span></button></div>',
    turn: ['.account-authenticated'],
  },
  {
    name: 'Effects that settings sync locks',
    markup:
      '<div id="tab-settings"><div class="channel-grid" data-target><button type="button" class="ch-opt" aria-pressed="false">Studio</button></div></div>',
    turn: ['.host-ctrl-locked'],
  },
  {
    name: 'Speaker in the role picture',
    markup:
      '<svg viewBox="0 0 120 120" width="120" height="120"><g class="graphic-speaker" data-role-mode="1" data-target><rect x="20" y="20" width="40" height="80" /><circle cx="40" cy="60" r="8" class="spk-driver" /></g></svg>',
    turn: ['.active'],
  },
  {
    name: 'Room password',
    markup: '<button type="button" class="room-password-code" data-target>--------</button>',
    turn: ['.is-placeholder'],
  },
  {
    name: 'Room code while the room opens',
    markup: '<input class="setup-join-input" value="482913" data-target />',
    turn: ['disabled='],
  },
  {
    name: 'Message box of a muted member',
    markup:
      '<div class="chat-input" contenteditable="true" data-placeholder="Message" data-disabled="false" data-target></div>',
    turn: ['data-disabled=true'],
  },
  {
    name: 'Track of the tour',
    markup:
      '<div class="demo-track-list"><div class="demo-track-row" data-target><span>#1</span><strong>Track</strong></div></div>',
    turn: ['.active'],
  },
  {
    name: 'Button of a window that turns blue',
    markup:
      '<div class="dialog-actions"><button type="button" class="dialog-secondary" data-target>Close</button></div>',
    turn: ['.dialog-primary'],
  },
  {
    name: 'Copy before a playlist is picked',
    markup:
      '<div class="dialog-actions playlist-transfer-actions"><button type="button" class="dialog-primary" data-target>Copy</button></div>',
    turn: ['disabled='],
  },
  {
    name: 'Blue start button',
    markup:
      '<div class="ob-actions"><button class="btn-ob-primary" data-target>Create</button></div>',
    turn: ['disabled='],
  },
];

/** The stylesheet with hover and press as attributes, so a change can be read as it starts. */
const holdStates = (css: string): string =>
  css.replace(/:(hover|active)(?![\w-])/gu, '[data-state-$1]');

/**
 * What changes a color of a control in another time than 0.2 seconds, or at
 * once (owner decision 2026-12-30), over a hover, a press by a mouse and by a
 * finger, and the way back; for a choice, over being made and unmade.
 */
async function uneasyColors(
  page: Page,
  controls: readonly (Pick<Family, 'name'> & Partial<Pick<Choice, 'turn' | 'at'>>)[],
): Promise<string[]> {
  return page.evaluate(
    (list) => {
      const COLORS = [
        'background-color',
        'color',
        'border-top-color',
        'border-bottom-color',
        'fill',
        'stroke',
        'box-shadow',
        'filter',
        'opacity',
      ];
      const problems: string[] = [];
      const gate = document.documentElement;
      for (const [index, { name, turn, at }] of list.entries()) {
        const section = document.querySelector(`section[data-family="${index}"]`)!;
        const target = section.querySelector('[data-target]')!;
        const owner = at ? section.querySelector(at)! : target;
        section.querySelector('.play-action-buttons')?.setAttribute('data-motion-ready', '');
        const parts = [...section.querySelectorAll('*')].flatMap((element) =>
          [null, '::before', '::after'].map((pseudo) => ({
            element,
            pseudo,
            label: `${element.id ? `#${element.id}` : `${element.localName}.${element.classList[0] ?? ''}`}${pseudo ?? ''}`,
          })),
        );
        const read = (): string[][] =>
          parts.map(({ element, pseudo }) => {
            const css = getComputedStyle(element, pseudo);
            if (pseudo && (css.content === 'none' || css.content === 'normal')) return [];
            return COLORS.map((property) =>
              // The color of a border that is not drawn.
              property.startsWith('border') &&
              css.getPropertyValue(property.replace('color', 'width')) === '0px'
                ? ''
                : css.getPropertyValue(property),
            );
          });
        const hold = (states: readonly string[]): void => {
          for (
            let element: Element | null = target;
            element && element !== section;
            element = element.parentElement
          ) {
            element.toggleAttribute('data-state-hover', states.includes('hover'));
            element.toggleAttribute('data-state-active', states.includes('active'));
          }
          target.toggleAttribute('data-touch-pressed', states.includes('touch'));
          gate.toggleAttribute('data-hover-pointer', !states.includes('touch'));
        };
        const make = (made: boolean): void => {
          for (const change of turn!) {
            if (change.startsWith('.')) {
              owner.classList.toggle(change.slice(1), made);
              continue;
            }
            const [attribute = '', value = ''] = change.split('=');
            const rest = attribute === 'aria-disabled' || attribute === 'disabled' ? null : 'false';
            if (made) owner.setAttribute(attribute, value);
            else if (rest === null) owner.removeAttribute(attribute);
            else owner.setAttribute(attribute, rest);
          }
        };
        const steps: readonly (readonly [string, () => void])[] = turn
          ? [
              ['made', () => make(true)],
              ['unmade', () => make(false)],
            ]
          : [
              ['hover', () => hold(['hover'])],
              ['press', () => hold(['hover', 'active'])],
              ['release', () => hold(['hover'])],
              ['leave', () => hold([])],
              ['touch', () => hold(['active', 'touch'])],
              ['lift', () => hold([])],
            ];
        const settle = (): void => {
          for (const animation of section.getAnimations({ subtree: true })) animation.finish();
        };
        settle();
        let changes = 0;
        for (const [step, apply] of steps) {
          const before = read();
          apply();
          const first = read();
          for (const animation of section.getAnimations({ subtree: true })) {
            if (!(animation instanceof CSSTransition)) continue;
            const property = animation.transitionProperty;
            const time = animation.effect?.getTiming().duration;
            if (COLORS.includes(property) && time !== 200) {
              const effect = animation.effect as KeyframeEffect;
              problems.push(
                `${name}, ${step}: ${(effect.target as Element).className}${effect.pseudoElement ?? ''} ${property} takes ${String(time)} ms`,
              );
            }
          }
          settle();
          const after = read();
          for (const [part, { label }] of parts.entries()) {
            for (const [at_, property] of COLORS.entries()) {
              const [old, start, end] = [before, first, after].map(
                (reading) => reading[part]![at_],
              );
              if (old === undefined || end === undefined || old === end) continue;
              // A border that comes or goes changes its width, not its color.
              if (old === '' || end === '') continue;
              changes += 1;
              if (start === end) problems.push(`${name}, ${step}: ${label} ${property} at once`);
            }
          }
        }
        if (turn && changes === 0) problems.push(`${name}: nothing changes`);
      }
      return problems;
    },
    controls.map(({ name, turn, at }) => ({ name, turn, at })),
  );
}

test.describe('shaped controls on the built cascade', () => {
  // Reduced motion shortens every transition to 0.01ms, so each reading is
  // the settled look; the presses themselves are unchanged.
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  for (const palette of PALETTES) {
    test(`hover and press in ${palette.name}: mouse and touch look`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.setContent(familyPage(FAMILIES, await compiledCss, palette));
      expect(await checkFamilies(page, FAMILIES, palette)).toEqual([]);

      await page.setViewportSize({ width: 1024, height: 768 });
      await page.setContent(familyPage(COMPACT_FAMILIES, await compiledCss, palette));
      expect(await checkFamilies(page, COMPACT_FAMILIES, palette)).toEqual([]);
    });
  }

  for (const palette of PALETTES) {
    test(`a color takes 0.2 seconds to change on every control in ${palette.name}`, async ({
      page,
    }) => {
      // Reduced motion would end these changes at once.
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      const css = holdStates(await compiledCss);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.setContent(familyPage([...FAMILIES, ...CHOICES], css, palette));
      expect(await uneasyColors(page, [...FAMILIES, ...CHOICES])).toEqual([]);

      await page.setViewportSize({ width: 1024, height: 768 });
      await page.setContent(familyPage(COMPACT_FAMILIES, css, palette));
      expect(await uneasyColors(page, COMPACT_FAMILIES)).toEqual([]);
    });
  }

  test('an attention hint tints the surface and leaves the shadow alone', async ({ page }) => {
    test.setTimeout(120_000);
    // Reduced motion would end the hint at once.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 390, height: 844 });
    for (const palette of PALETTES) {
      await page.setContent(familyPage(HINTS, await compiledCss, palette));
      for (const [index, hint] of HINTS.entries()) {
        const target = page.locator(`section[data-family="${index}"] [data-target]`);
        const name = `${palette.name} ${hint.name}`;
        const { boxShadow } = await readControl(target);
        if (palette.name === 'light' && hint.className === 'attention-hint') {
          expect(boxShadow, `${name} at rest`).not.toBe('none');
        }
        const surface = await samplePill(page, target);
        const tinted = paintOver(rgbaOf(await resolveToken(target, hint.tint)), surface);

        await target.evaluate((element, className) => {
          element.classList.add(className);
          for (const animation of element.getAnimations()) animation.pause();
        }, hint.className);
        for (const [time, colour] of [
          [200, tinted],
          [600, surface],
          [1000, tinted],
          [1400, surface],
        ] as const) {
          const running = await target.evaluate((element, at) => {
            const animations = element.getAnimations();
            for (const animation of animations) animation.currentTime = at;
            return animations.length;
          }, time);
          expect(running, `${name} at ${time} ms`).toBe(1);
          await expect(target, `${name} at ${time} ms`).toHaveCSS('box-shadow', boxShadow);
          for (const side of ['left', 'right'] as const) {
            const painted = await samplePill(page, target, { animations: 'allow', side });
            const off = Math.max(
              ...painted.map((value, channel) => Math.abs(value - colour[channel]!)),
            );
            expect(
              off,
              `${name} at ${time} ms paints ${painted.map(Math.round).join(',')} on the ${side}`,
            ).toBeLessThan(4);
          }
        }

        // A press during the hint still drops the shadow.
        await target.evaluate((element) => element.setAttribute('data-touch-pressed', ''));
        await expect(target, `${name} pressed`).toHaveCSS('box-shadow', 'none');
      }
    }
  });

  test('tap to play uses the primary pill while the whole video receives the press', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const styleOf = (target: Locator) =>
      target.evaluate((element) => {
        const css = getComputedStyle(element);
        return [
          css.backgroundColor,
          css.color,
          css.borderRadius,
          css.height,
          css.paddingInlineStart,
          css.fontSize,
          css.fontWeight,
          css.lineHeight,
          css.letterSpacing,
        ];
      });
    for (const { theme, contrast } of PALETTES) {
      await page.mouse.move(1, 1);
      await page.setContent(`<!doctype html>
        <html data-theme="${theme}" data-contrast="${contrast}" data-hover-pointer>
          <head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${await compiledCss}</style></head>
          <body class="fouc-loaded"><main style="padding: 20px">
            <button class="dialog-primary" id="reference">Play</button>
            <button id="youtube-ios-sync-overlay" style="display:flex;align-items:center;justify-content:center;width:300px;height:180px;padding:0">
              <span class="dialog-primary"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>탭하여 재생</span>
            </button>
          </main></body>
        </html>`);
      const gate = page.locator('#youtube-ios-sync-overlay');
      const pill = gate.locator('span');
      await expect.poll(() => styleOf(pill)).toEqual(await styleOf(page.locator('#reference')));
      await expect(pill).toHaveCSS('box-shadow', 'none');
      await expect(pill).toHaveCSS('text-shadow', 'none');
      // Measure from the painted triangle, not from the edge of its SVG viewport.
      const imbalance = await pill.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const triangle = element.querySelector('path')!.getBoundingClientRect();
        const label = document.createRange();
        label.selectNodeContents(element.lastChild!);
        return Math.abs(
          triangle.left - bounds.left - (bounds.right - label.getBoundingClientRect().right),
        );
      });
      expect(imbalance).toBeLessThan(1.5);
      await gate.hover({ position: { x: 6, y: 6 } });
      await expect(pill).toHaveCSS(
        'background-color',
        await resolveToken(gate, 'var(--primary-filled-hover)'),
      );
      await page.mouse.down();
      const pressed = await readControl(pill);
      expect(pressed.background).toBe(await resolveToken(gate, 'var(--primary-filled-press)'));
      expect(shrinkOf(pressed)).toBeCloseTo(PRESS_SCALE);
      await expect(gate).toHaveCSS('transform', 'none');
      await page.mouse.up();
      await setHoverGate(page, false);
      await gate.evaluate((element) => element.setAttribute('data-touch-pressed', ''));
      expect(await readControl(pill)).toEqual(pressed);
    }
  });

  test('the speaker diagram drops its shadow during a press', async ({ page }) => {
    await page.setContent(`<!doctype html>
      <html data-theme="light" data-contrast="normal">
        <head><style>${await compiledCss}</style></head>
        <body class="fouc-loaded">
          <svg width="80" height="80">
            <g class="graphic-speaker" data-role-mode="1"><rect width="60" height="60" /></g>
          </svg>
        </body>
      </html>`);
    const speaker = page.locator('.graphic-speaker');
    await expect(speaker).not.toHaveCSS('filter', 'none');
    // The shadow fades in the time the drawing's colors take. Reduced motion
    // would end both at once.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    expect(
      await speaker.evaluate((element) => {
        const css = getComputedStyle(element);
        const [properties, times] = [css.transitionProperty, css.transitionDuration].map((list) =>
          list.split(', '),
        );
        return ['fill', 'filter'].map((property) => times![properties!.indexOf(property)]);
      }),
    ).toEqual(['0.2s', '0.2s']);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await speaker.hover();
    await page.mouse.down();
    await expect(speaker).toHaveCSS('filter', 'none');
    await page.mouse.up();
    await expect(speaker).not.toHaveCSS('filter', 'none');
    await speaker.evaluate((element) => element.setAttribute('data-touch-pressed', ''));
    await expect(speaker).toHaveCSS('filter', 'none');
  });

  test('an unavailable seek bar keeps its resting fill under a press', async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const palette of PALETTES) {
      await page.setContent(`<!doctype html>
        <html data-theme="${palette.theme}" data-contrast="${palette.contrast}" data-hover-pointer>
          <head><style>${await compiledCss}</style></head>
          <body class="fouc-loaded"><main style="padding: 40px 24px">
            <div class="progress-bar"><input type="range" id="seek-slider" aria-disabled="true" min="0" max="100" value="40"></div>
            <div class="progress-bar"><input type="range" id="volume-check" aria-disabled="false" min="0" max="100" value="40"></div>
          </main></body>
        </html>`);
      for (const [id, unavailable] of [
        ['#seek-slider', true],
        ['#volume-check', false],
      ] as const) {
        const range = page.locator(id);
        const fill = () =>
          range.evaluate((element) => getComputedStyle(element).getPropertyValue('--range-fill'));
        const idle = await fill();
        await range.hover();
        for (const gate of [true, false]) {
          await setHoverGate(page, gate);
          // WebKit applies a range's press style unreliably under a synthetic
          // mouse press: the range can match :active while its computed fill
          // stays at rest, in a different palette each run. So the press is
          // read in Chromium only, once the range matches :active, which keeps
          // the unavailable control's check from passing without a press. The
          // drag mark below is read in both engines, and the unit cascade
          // pins the press rules for every engine.
          if (browserName === 'chromium') {
            await page.mouse.down();
            await expect
              .poll(() => range.evaluate((element) => element.matches(':active')), {
                message: `${palette.name} ${id} :active, hover gate ${gate}`,
              })
              .toBe(true);
            if (unavailable) {
              await page.waitForTimeout(300);
              expect(await fill(), `${palette.name} ${id} press, hover gate ${gate}`).toBe(idle);
            } else {
              await expect
                .poll(fill, { message: `${palette.name} ${id} press, hover gate ${gate}` })
                .not.toBe(idle);
            }
            await page.mouse.up();
          }
          // A drag the range owner captured (src/ui/range-drag.ts) holds
          // .is-dragging without :active.
          await range.evaluate((element) => element.classList.add('is-dragging'));
          const dragged = await fill();
          await range.evaluate((element) => element.classList.remove('is-dragging'));
          expect(dragged === idle, `${palette.name} ${id} drag`).toBe(unavailable);
        }
        await setHoverGate(page, true);
      }
    }
  });

  test('forced colours keep the surfaces, press as a shrink and leave unavailable controls still', async ({
    page,
    browserName,
  }) => {
    // WebKit does not emulate Windows forced colours.
    test.skip(browserName !== 'chromium', 'Forced colours are emulated in Chromium only');
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.setContent(familyPage(FAMILIES, await compiledCss, PALETTES[0]));
    const problems: string[] = [];
    for (const [index, family] of FAMILIES.entries()) {
      const target = page.locator(`section[data-family="${index}"] [data-target]`);
      const readings = await pointerReadings(page, target, family.pseudo ?? null);
      // The browser keeps the alpha of a forced surface, so a hover or press
      // colour other than the resting one would show as a new fill.
      const [rest, hover, press] = family.forced
        ? await Promise.all(family.forced.map((colour) => resolveToken(target, colour)))
        : [readings.rest.background, readings.rest.background, readings.rest.background];
      const surfaces = { rest, hover, press, touch: press };
      for (const state of ['rest', 'hover', 'press', 'touch'] as const) {
        if (readings[state].background !== surfaces[state]) {
          problems.push(
            `forced colours ${family.name} ${state}: surface ${readings[state].background}, expected ${surfaces[state]}`,
          );
        }
        const pressed = state === 'press' || state === 'touch';
        const wanted = pressed && family.shrink !== null ? family.shrink : 1;
        const actual = shrinkOf(readings[state], family.scaleProperty);
        if (Math.abs(actual - wanted) > 0.001) {
          problems.push(
            `forced colours ${family.name} ${state}: scale ${actual}, expected ${wanted}`,
          );
        }
        // The system colours own a dialog pill's states: no layer is drawn.
        if (family.layer && layerDrawn(readings[state])) {
          problems.push(
            `forced colours ${family.name} ${state}: layer drawn (${readings[state].layer.content})`,
          );
        }
      }
    }
    expect(problems).toEqual([]);
  });

  test('forced colours fill a mouse press on the play button with Highlight, as a finger press', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Forced colours are emulated in Chromium only');
    await page.setViewportSize({ width: 390, height: 844 });
    const play = FAMILIES.filter((family) => family.name === 'Play button');
    expect(play).toHaveLength(1);
    const highlights = new Set<string>();
    for (const palette of PALETTES.slice(0, 2)) {
      // The forced :root block sets the play button's tokens to system colours
      // whatever data-theme says. Chromium picks its forced system palette from
      // prefers-color-scheme, so set that too.
      await page.emulateMedia({
        reducedMotion: 'reduce',
        forcedColors: 'active',
        colorScheme: palette.theme,
      });
      await page.setContent(familyPage(play, await compiledCss, palette));
      const target = page.locator('#play-btn');
      const { press, touch } = await pointerReadings(page, target, null);
      const highlight = await resolveToken(target, 'Highlight');
      highlights.add(highlight);
      expect(touch.background, `${palette.name} finger press`).toBe(highlight);
      expect(press.background, `${palette.name} mouse press`).toBe(touch.background);
    }
    // The dark and the light forced palette each ran, not one palette twice.
    expect(highlights.size).toBe(2);
  });
});

// ─── The real app ─────────────────────────────────────────────────────

/** Mouse hover, mouse press and touch-look press of a control in the running app. */
async function appReadings(
  page: Page,
  target: Locator,
  pseudo: string | null = null,
): Promise<{ rest: Reading; hover: Reading; press: Reading; touch: Reading }> {
  return appLooks(page, target, () => readControl(target, pseudo));
}

/** The same four states, each read with `read`. */
async function appLooks<T>(
  page: Page,
  target: Locator,
  read: () => Promise<T>,
): Promise<{ rest: T; hover: T; press: T; touch: T }> {
  await target.scrollIntoViewIfNeeded();
  await waitForViewTransitionEnd(page);
  const box = await target.boundingBox();
  if (!box) throw new Error('The control has no box');
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // A mouse that rests elsewhere, then over the control: its first move turns
  // the hover gate on (src/ui/hover-pointer.ts).
  await page.mouse.move(2, Math.max(2, centre.y - box.height));
  await page.mouse.move(1, Math.max(1, centre.y - box.height));
  const rest = await read();
  await page.mouse.move(centre.x, centre.y);
  await expect(page.locator('html')).toHaveAttribute('data-hover-pointer', '');
  const hover = await read();
  await page.mouse.down();
  const press = await read();
  await releaseWithoutClick(page);
  // What a finger shows: the gate is off before the press. A mouse press does
  // not turn it back on (only a movement does).
  await setHoverGate(page, false);
  await page.mouse.down();
  const touch = await read();
  await releaseWithoutClick(page);
  return { rest, hover, press, touch };
}

/**
 * Ends a reading press without its click, so a reading opens no window, picks
 * no chip and ends no mode. (A release beside the control would still click
 * their common ancestor, which an outside-tap listener takes.)
 */
async function releaseWithoutClick(page: Page): Promise<void> {
  await page.evaluate(() => {
    const swallow = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('click', swallow, { capture: true });
    Reflect.set(window, '__buttonStateSwallow', swallow);
  });
  await page.mouse.up();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(() => {
          const swallow = Reflect.get(window, '__buttonStateSwallow') as EventListener;
          window.removeEventListener('click', swallow, { capture: true });
          resolve();
        }, 0);
      }),
  );
}

/** An unavailable control keeps its resting surface and size for every input. */
async function expectStill(
  page: Page,
  target: Locator,
  name: string,
  pseudo: string | null = null,
) {
  const readings = await appReadings(page, target, pseudo);
  for (const state of ['hover', 'press', 'touch'] as const) {
    expect(readings[state].background, `${name} ${state} surface`).toBe(readings.rest.background);
    expect(shrinkOf(readings[state]), `${name} ${state} size`).toBe(1);
    // A dialog pill's label colour layer stays clear too.
    expect(readings[state].layer.opacity, `${name} ${state} layer`).toBe(
      readings.rest.layer.opacity,
    );
  }
}

/** A usable dialog pill changes its own surface and retains the clear layer. */
async function expectDialogPill(page: Page, target: Locator, name: string) {
  const readings = await appReadings(page, target);
  const opacity = { rest: 0, hover: 0, press: 0, touch: 0 };
  const token = await target.evaluate((element) =>
    element.classList.contains('dialog-danger')
      ? '--control-danger-dialog'
      : element.classList.contains('dialog-primary')
        ? '--primary-filled'
        : '--surface-2',
  );
  const hover = await resolveToken(target, `var(${token}-hover)`);
  const press = await resolveToken(target, `var(${token}-press)`);
  for (const state of ['rest', 'hover', 'press', 'touch'] as const) {
    const reading = readings[state];
    expect(reading.background, `${name} ${state} surface`).toBe(
      state === 'rest' ? readings.rest.background : state === 'hover' ? hover : press,
    );
    expect(layerDrawn(reading), `${name} ${state} layer drawn`).toBe(true);
    expect(reading.layer.opacity, `${name} ${state} layer`).toBeCloseTo(opacity[state], 3);
    expect(reading.layer.color, `${name} ${state} layer colour`).toBe(reading.color);
    expect(reading.overflow, `${name} ${state} scroll size`).toEqual({ x: 0, y: 0 });
  }
  expect(shrinkOf(readings.hover), `${name} hover size`).toBe(1);
  for (const state of ['press', 'touch'] as const) {
    expect(shrinkOf(readings[state]), `${name} ${state} size`).toBeCloseTo(PRESS_SCALE, 3);
  }
}

/** A usable shaped control hovers one step and presses with that step and its shrink. */
async function expectStep(
  page: Page,
  target: Locator,
  name: string,
  options: { hover: string; shrink: number; pseudo?: string },
) {
  const readings = await appReadings(page, target, options.pseudo ?? null);
  const up = await resolveToken(target, options.hover);
  expect(readings.rest.background, `${name} rest`).not.toBe(up);
  for (const state of ['hover', 'press', 'touch'] as const) {
    expect(readings[state].background, `${name} ${state} surface`).toBe(up);
  }
  expect(shrinkOf(readings.hover), `${name} hover size`).toBe(1);
  for (const state of ['press', 'touch'] as const) {
    expect(shrinkOf(readings[state]), `${name} ${state} size`).toBeCloseTo(options.shrink, 3);
  }
}

test.describe('the real app', () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(
      browserName !== 'chromium',
      'Rooms need the local PeerJS sessions the WebKit lane does not set up',
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test("a guest's unavailable controls, seek bar and locked effect chips stay still", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const pair = await createHostGuestContexts(browser);
    try {
      const { hostPage: host, guestPage: guest } = pair;
      for (const page of [host, guest]) await page.emulateMedia({ reducedMotion: 'reduce' });
      await connectHostAndGuest(host, guest);
      await waitForState(guest, 'audio.settingsSyncEnabled', true);

      // Play tab: the guest can neither sync without media nor pick media.
      await navigateToTab(guest, 'play');
      for (const id of ['#btn-sync', '#btn-media-source']) {
        const button = guest.locator(id);
        await expect(button).toHaveAttribute('aria-disabled', 'true');
        await expectStill(guest, button, `guest ${id}`);
      }

      // The seek bar is aria-disabled and stays focusable. A press still
      // reaches src/ui/range-drag.ts, which marks it .is-dragging.
      const seek = guest.locator('#seek-slider');
      await expect(seek).toHaveAttribute('aria-disabled', 'true');
      const area = guest.locator('.progress-bar').first();
      const fill = () =>
        seek.evaluate((element) => getComputedStyle(element).getPropertyValue('--range-fill'));
      const restFill = await fill();
      const restInk = await readInkBox(guest, area, seek);
      for (const gate of [true, false]) {
        // readInkBox temporarily hides the input. Let Playwright verify it
        // receives pointer events again before each real press. A locator
        // click would also wait for this aria-disabled control to enable.
        const seekBox = (await seek.boundingBox())!;
        await seek.hover({ position: { x: seekBox.width / 3, y: seekBox.height / 2 } });
        await setHoverGate(guest, gate);
        await guest.mouse.down();
        await expect(seek).toHaveClass(/\bis-dragging\b/u);
        expect(await fill(), `seek fill, hover gate ${gate}`).toBe(restFill);
        const pressedInk = await readInkBox(guest, area, seek);
        expect(pressedInk.bottom - pressedInk.top, `seek track, hover gate ${gate}`).toBeCloseTo(
          restInk.bottom - restInk.top,
          0,
        );
        await guest.mouse.up();
        await expect(seek).not.toHaveClass(/\bis-dragging\b/u);
      }

      // Playlist tab: the circles a guest cannot use keep their grey disc.
      await navigateToTab(guest, 'playlist');
      for (const id of ['#btn-repeat', '#btn-shuffle', '#btn-add-media']) {
        const circle = guest.locator(id);
        await expect(circle).toHaveAttribute('aria-disabled', 'true');
        await expectStill(guest, circle, `guest ${id}`, '::before');
      }

      // Effects only room admins may change: no hover, no press, and a tap
      // still explains the lock.
      await navigateToTab(guest, 'settings');
      await navigateToSubtab(guest, 'audio');
      for (const selector of [
        '#grid-reverb .ch-opt[data-rvb-type="studio"]',
        '#grid-eq .ch-opt[data-eq-type="bright"]',
        '#grid-virtual-effects .ch-opt[data-virtual-effect="bass"]',
        '#grid-reverb .ch-opt.active',
      ]) {
        const chip = guest.locator(selector);
        await expect(chip.locator('xpath=..')).toHaveClass(/\bhost-ctrl-locked\b/u);
        await expectStill(guest, chip, `guest locked ${selector}`);
      }
      const toast = guest.locator('#toast');
      await expect(toast).not.toHaveClass(/\bshow\b/u);
      // Playwright waits for an aria-disabled group to enable before a
      // locator click; a person's tap does not, so tap its real coordinates.
      const lockedStudio = guest.locator('#grid-reverb .ch-opt[data-rvb-type="studio"]');
      const lockedBox = (await lockedStudio.boundingBox())!;
      await guest.mouse.click(
        lockedBox.x + lockedBox.width / 2,
        lockedBox.y + lockedBox.height / 2,
      );
      await expect(toast).toHaveClass(/\bshow\b/u);
      await expect(lockedStudio).toHaveAttribute('aria-pressed', 'false');

      // The host may change the same effects: its chips hover and press.
      await navigateToTab(host, 'settings');
      await navigateToSubtab(host, 'audio');
      const studio = host.locator('#grid-reverb .ch-opt[data-rvb-type="studio"]');
      await expectStep(host, studio, 'host reverb chip', {
        hover: 'var(--surface-2-hover)',
        shrink: PRESS_SCALE,
      });
      const selected = host.locator('#grid-reverb .ch-opt.active');
      const selectedReadings = await appReadings(host, selected);
      for (const state of ['hover', 'press', 'touch'] as const) {
        expect(selectedReadings[state].background, `selected chip ${state}`).toBe(
          await resolveToken(
            selected,
            state === 'hover' ? 'var(--control-active-hover)' : 'var(--control-active-press)',
          ),
        );
      }
      expect(shrinkOf(selectedReadings.press)).toBeCloseTo(PRESS_SCALE, 3);
      expect(shrinkOf(selectedReadings.touch)).toBeCloseTo(PRESS_SCALE, 3);
    } finally {
      await cleanupContexts(pair);
    }
  });

  test('the host room: play tab, playlist circles, selection bar and the transfer window', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await injectPeerServer(page);
    await useAnonymousAccountSession(page);
    await setupHostAndStart(page);
    await navigateToTab(page, 'play');
    // Before any media, Sync explains itself and Media opens the picker.
    await expect(page.locator('#btn-sync')).toHaveAttribute('aria-disabled', 'true');
    await expectStill(page, page.locator('#btn-sync'), 'host Sync without media');
    await expectStep(page, page.locator('#btn-media-source'), 'host Media', {
      hover: 'var(--play-action-surface-hover)',
      shrink: PRESS_SCALE,
    });
    await expectStep(page, page.locator('#role-badge'), 'LOGIN badge', {
      hover: 'var(--surface-2-hover)',
      shrink: PRESS_SCALE,
    });

    await uploadFixtures(page, ['test01', 'test02']);
    await waitForPlaylistCount(page, 2);
    await expect(page.locator('#btn-sync')).toHaveAttribute('aria-disabled', 'false');
    await expectStep(page, page.locator('#btn-sync'), 'host Sync', {
      hover: 'var(--play-action-surface-hover)',
      shrink: PRESS_SCALE,
    });

    await navigateToTab(page, 'playlist');
    await expectStep(page, page.locator('#btn-shuffle'), 'Shuffle circle', {
      hover: 'var(--surface-2-hover)',
      shrink: PRESS_SCALE,
      pseudo: '::before',
    });

    // Pick a row: the selection bar's Cancel circle hovers and presses grey.
    await page.locator('#playlist-ui .btn-playlist-select').first().click();
    const cancel = page.locator('.playlist-selection-cancel');
    await expect(cancel).toBeVisible();
    const cancelReadings = await appReadings(page, cancel);
    const up = await resolveToken(cancel, 'var(--surface-2-hover)');
    expect(cancelReadings.rest.background).not.toBe(up);
    for (const state of ['hover', 'press', 'touch'] as const) {
      expect(cancelReadings[state].background, `selection Cancel ${state}`).toBe(up);
    }
    expect(shrinkOf(cancelReadings.press, true)).toBeCloseTo(PRESS_SCALE, 3);
    expect(shrinkOf(cancelReadings.touch, true)).toBeCloseTo(PRESS_SCALE, 3);

    // Copy and Move wait for a playlist: natively disabled, they stay still.
    await page.locator('.playlist-selection-move').click();
    await expect(page.locator('#playlist-transfer-overlay')).toHaveClass(/\bshow\b/u);
    for (const id of ['#btn-playlist-transfer-copy', '#btn-playlist-transfer-move']) {
      await expect(page.locator(id)).toBeDisabled();
      await expectStill(page, page.locator(id), `transfer ${id} before a playlist`);
    }
    await page.locator('#playlist-transfer-list .playlist-slot-option').first().click();
    const copy = page.locator('#btn-playlist-transfer-copy');
    await expect(copy).toBeEnabled();
    // The blue Copy and Move actions and grey Close use their own colour pairs.
    await expectDialogPill(page, copy, 'transfer Copy');
    await expectDialogPill(page, page.locator('#btn-playlist-transfer-move'), 'transfer Move');
    await expectDialogPill(page, page.locator('#btn-playlist-transfer-close'), 'transfer Close');
    await expect(page.locator('#playlist-transfer-overlay')).toHaveClass(/\bshow\b/u);
  });

  test('a pending Sync in a PRO room stays still', async ({ page }) => {
    test.setTimeout(90_000);
    // The local harness has no PRO Worker, so the PRO API is mocked as in
    // system-audio-controls.test.ts. Sync goes pending (Syncing…) only in a
    // PRO room, while its playback check waits on the room's heartbeat.
    await injectPeerServer(page);
    await page.addInitScript((signalingUrl) => {
      (window as unknown as Record<string, unknown>).__MUSIXQUARE_TRANSPORT__ = {
        provider: 'cloudflare',
        signalingUrl,
      };
    }, `${PRO_SIGNALING_ORIGIN}/api/rooms`);
    await page.routeWebSocket(
      (url) => url.pathname.includes('/api/pro-rooms/'),
      (socket) => {
        socket.onMessage((raw) => {
          if (typeof raw !== 'string') return;
          const frame = JSON.parse(raw) as Record<string, unknown>;
          answerProClock(socket, frame);
        });
      },
    );
    const snapshot = ownerSnapshot();
    const idle = {
      generation: 0,
      status: 'idle',
      ownerParticipantId: null,
      claimExpiresAt: null,
      liveExpiresAt: null,
      publication: null,
    };
    let holdHeartbeat = false;
    const heldHeartbeats: Array<() => void> = [];
    await page.route('**/api/pro-room/**', async (route: Route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      const room = `/v1/rooms/${PRO_ROOM_CODE}`;
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: proCorsHeaders(page), body: '' });
      } else if (pathname.endsWith(`${room}/bootstrap`)) {
        await fulfillProJson(page, route, {
          roomCode: PRO_ROOM_CODE,
          status: 'pin_required',
          passwordRequired: true,
        });
      } else if (
        pathname.endsWith(`${room}/owner-recovery`) ||
        pathname.endsWith(`${room}/snapshot`)
      ) {
        await fulfillProJson(page, route, { snapshot });
      } else if (pathname.endsWith(`${room}/signaling-tickets`)) {
        await fulfillProJson(page, route, {
          ticket: `${'c'.repeat(32)}.${'D'.repeat(43)}`,
          expiresAtMs: Date.now() + 60_000,
          role: 'member',
          coordinatorEpoch: 2,
          presenceIncarnationId: PRESENCE_INCARNATION_ID,
          ticketSequence: 1,
          pendingPlaybackTransition: null,
        });
      } else if (pathname.endsWith(`${room}/presence/heartbeat`)) {
        if (holdHeartbeat) await new Promise<void>((resolve) => heldHeartbeats.push(resolve));
        await fulfillProJson(page, route, { snapshot, systemAudio: idle }).catch(() => {});
      } else if (pathname.endsWith(`${room}/system-audio`)) {
        await fulfillProJson(page, route, { systemAudio: idle });
      } else {
        await fulfillProJson(page, route, { error: 'TEST_ADJUNCT_UNAVAILABLE' }, 503);
      }
    });
    await page.goto(`/${PRO_ROOM_CODE}#pro-recovery=${OWNER_RECOVERY_CLAIM}`);
    await page.locator('#btn-setup-confirm:not([disabled])').click();
    await expect(page.locator('#setup-overlay')).not.toHaveClass(/active/u);
    await expect
      .poll(async () => ((await readState(page, 'room.context')) as { kind?: string })?.kind)
      .toBe('pro');
    await navigateToTab(page, 'play');
    // The fixture room has no track; stand in a loaded file so Sync may run.
    await page.evaluate(() => {
      const setState = Reflect.get(window, '__MUSIXQUARE_SET_STATE__') as (
        path: string,
        value: unknown,
      ) => void;
      setState('playback.mode', 'file');
    });
    const sync = page.locator('#btn-sync');
    await expect(sync).toHaveAttribute('aria-disabled', 'false');
    holdHeartbeat = true;
    await sync.click();
    await expect(sync).toHaveAttribute('aria-busy', 'true');
    await expect(sync).toHaveAttribute('aria-disabled', 'true');
    await expectStill(page, sync, 'Syncing…');
    holdHeartbeat = false;
    for (const release of heldHeartbeats.splice(0)) release();
    await expect(sync).toHaveAttribute('aria-busy', 'false');
  });
});

test.describe('the setup screen', () => {
  test('buttons that wait for the room stay still', async ({ page, browserName }) => {
    test.skip(
      browserName !== 'chromium',
      'WebKit gives up on the held signalling at once, so its waiting buttons turn into Retry',
    );
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await injectPeerServer(page);
    await useAnonymousAccountSession(page);
    // Hold the local signalling server so the waiting states last: no reply
    // means no room, and nothing leaves this machine.
    await page.routeWebSocket(/\/peerjs\b/u, () => {});
    await page.route(/\/peerjs\/id\b/u, () => {});

    await page.goto('/');
    await waitForBootstrapReady(page);
    await page.locator('#btn-setup-host').click();
    const wait = page.locator('#btn-setup-confirm');
    await expect(wait).toBeDisabled();
    await expect(wait).toHaveClass(/\bbtn-ob-secondary\b/u);
    await expectStill(page, wait, 'Please wait...');
    // Going back is possible meanwhile, and the circle hovers like a pill.
    const back = page.locator('#btn-setup-back');
    await expect(back).toBeEnabled();
    await expectStep(page, back, 'Go back circle', {
      hover: 'var(--surface-2-hover)',
      shrink: PRESS_SCALE,
    });

    await page.goto('/');
    await waitForBootstrapReady(page);
    await page.locator('#btn-setup-guest').click();
    await page.locator('#setup-join-code').fill('424242');
    await page.locator('#btn-setup-confirm').click();
    const joining = page.locator('#btn-setup-confirm');
    await expect(joining).toBeDisabled();
    await expect(joining).toHaveClass(/\bbtn-ob-primary\b/u);
    await expectStill(page, joining, 'Joining...');
    const guestBack = page.locator('#btn-setup-back');
    await expect(guestBack).toBeEnabled();
    await expectStep(page, guestBack, 'Go back circle while joining', {
      hover: 'var(--surface-2-hover)',
      shrink: PRESS_SCALE,
    });
  });
});

/**
 * Opens the play tab as a host. Chromium creates a room. Rooms need local
 * PeerJS sessions that the WebKit lane does not set up, so there the page
 * takes the host's role without one, as the media picker check below does.
 */
async function openHostPlayTab(page: Page, browserName: string): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await injectPeerServer(page);
  await useAnonymousAccountSession(page);
  if (browserName === 'chromium') {
    await setupHostAndStart(page);
  } else {
    await page.goto('/');
    await waitForBootstrapReady(page);
    await page.locator('#btn-setup-host').waitFor({ state: 'visible' });
    await page.evaluate(() => {
      document.getElementById('setup-overlay')?.classList.remove('active');
      document.body.classList.remove('overlay-open');
      const setState = Reflect.get(window, '__MUSIXQUARE_SET_STATE__') as (
        path: string,
        value: unknown,
      ) => void;
      setState('network.appRole', 'host');
    });
  }
  await navigateToTab(page, 'play');
}

/**
 * Puts one finger on the control's centre and returns what cancels that
 * contact. Chromium takes a real touch. WebKit has no driver for one that
 * stays down, so the page dispatches the same pointer events there.
 */
async function touchContact(
  page: Page,
  target: Locator,
  browserName: string,
): Promise<() => Promise<void>> {
  if (browserName !== 'chromium') {
    const send = (type: string) =>
      target.evaluate((element, name) => {
        element.dispatchEvent(
          new PointerEvent(name, {
            bubbles: true,
            isPrimary: true,
            pointerId: 7,
            pointerType: 'touch',
          }),
        );
      }, type);
    await send('pointerdown');
    return () => send('pointercancel');
  }
  // Without the browser's own gestures the control never matches :active, as
  // in a browser that delays it until release, and no long press begins
  // however slowly the states are read. Pointer events still arrive.
  await page.evaluate(() => {
    window.addEventListener('touchstart', (event) => event.preventDefault(), {
      capture: true,
      passive: false,
    });
  });
  const box = await target.boundingBox();
  if (!box) throw new Error('The control has no box');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  });
  return async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await cdp.detach();
  };
}

test.describe('a finger on a button in the running app', () => {
  test.use({ hasTouch: true });

  test('Chat takes the pressed look from the contact and its card shadow back after it', async ({
    page,
    browserName,
  }) => {
    test.setTimeout(90_000);
    await openHostPlayTab(page, browserName);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    const chat = page.locator('#chat-preview-btn');
    await chat.scrollIntoViewIfNeeded();
    await waitForViewTransitionEnd(page);
    const rest = await readControl(chat);
    const pressed = await resolveToken(chat, 'var(--play-action-surface-press)');
    expect(rest.background).not.toBe(pressed);
    expect(rest.boxShadow).not.toBe('none');

    const cancel = await touchContact(page, chat, browserName);
    await expect(chat).toHaveAttribute('data-touch-pressed', '');
    await expect(chat).toHaveCSS('background-color', pressed);
    await expect(chat).toHaveCSS('box-shadow', 'none');
    // The look came from the contact mark alone.
    expect(await chat.evaluate((element) => element.matches(':active'))).toBe(false);

    await cancel();
    await expect(chat).not.toHaveAttribute('data-touch-pressed');
    await expect(chat).toHaveCSS('background-color', rest.background);
    await expect(chat).toHaveCSS('box-shadow', rest.boxShadow);
  });
});

/** Picks a video whose scripted playback is refused, so the app asks for a tap. */
async function openTapToPlay(page: Page, browserName: string): Promise<Locator> {
  // No request leaves this machine: the player and the title are stand-ins.
  await page.route(
    (url) => /^https?:$/u.test(url.protocol) && url.hostname !== '127.0.0.1',
    (route) => route.abort(),
  );
  await installLocalYouTube(page);
  await openHostPlayTab(page, browserName);
  await configureFakeYt(page, { blockAutoplay: true });
  await submitYouTubeSource(page, 'https://www.youtube.com/watch?v=FAKEVID0001');
  const prompt = page.locator('.video-wrapper > #youtube-ios-sync-overlay');
  await expect(prompt).toBeVisible();
  return prompt;
}

test.describe('the tap-to-play prompt the app shows', () => {
  test('its pill sits in the middle of the video with a 20px icon and the translated label', async ({
    page,
    browserName,
  }) => {
    test.setTimeout(90_000);
    const prompt = await openTapToPlay(page, browserName);
    const { language, label, video, pill, icon } = await prompt.evaluate(async (element) => {
      await Promise.all(
        element
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => undefined)),
      );
      const box = (target: Element) => {
        const { left, top, right, bottom, width, height } = target.getBoundingClientRect();
        return { left, top, right, bottom, width, height };
      };
      const chip = element.querySelector('.dialog-primary')!;
      return {
        language: document.documentElement.lang,
        label: chip.textContent,
        video: box(document.querySelector('.video-wrapper')!),
        pill: box(chip),
        icon: box(chip.querySelector('svg')!),
      };
    });
    const dictionary = Object.entries(APP_DICTIONARIES).find(([code]) => code === language)?.[1];
    expect(dictionary, language).toBeDefined();
    expect(label).toBe(dictionary!['youtube.tap_to_play']);

    expect(video.width).toBeGreaterThan(0);
    const offCentre = {
      x: Math.abs(pill.left + pill.right - video.left - video.right) / 2,
      y: Math.abs(pill.top + pill.bottom - video.top - video.bottom) / 2,
    };
    expect(offCentre.x).toBeLessThan(1.5);
    expect(offCentre.y).toBeLessThan(1.5);
    expect(pill.left).toBeGreaterThanOrEqual(video.left);
    expect(pill.right).toBeLessThanOrEqual(video.right);
    expect(pill.top).toBeGreaterThanOrEqual(video.top);
    expect(pill.bottom).toBeLessThanOrEqual(video.bottom);
    expect(icon.width).toBeCloseTo(20, 1);
    expect(icon.height).toBeCloseTo(20, 1);
  });

  test('its icon takes the icon colour on the Highlight pill in forced colours', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Forced colours are emulated in Chromium only');
    test.setTimeout(90_000);
    const prompt = await openTapToPlay(page, browserName);
    const pill = prompt.locator('.dialog-primary');
    const icon = pill.locator('svg');
    const highlights = new Set<string>();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active', colorScheme });
      const system = await prompt.evaluate((element) => {
        const probe = document.createElement('span');
        probe.style.color = 'HighlightText';
        probe.style.backgroundColor = 'Highlight';
        element.append(probe);
        const css = getComputedStyle(probe);
        const colors = { highlight: css.backgroundColor, highlightText: css.color };
        probe.remove();
        return colors;
      });
      highlights.add(system.highlight);
      await expect(pill, colorScheme).toHaveCSS('background-color', system.highlight);
      await expect(icon, colorScheme).toHaveCSS('fill', system.highlightText);
      const [ink, surface] = [system.highlightText, system.highlight].map(rgbaOf);
      expect(contrastRatio(ink!, surface!), colorScheme).toBeGreaterThan(3);
    }
    // The light and the dark forced palette each ran, not one palette twice.
    expect(highlights.size).toBe(2);
  });
});

interface OptionLook {
  background: string;
  transform: string;
  boxShadow: string;
  /** The label's colour, the text a person reads. */
  label: string;
}

/** A media picker option after every running transition on it has finished. */
async function readOption(option: Locator): Promise<OptionLook> {
  return option.evaluate(async (element) => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished.catch(() => undefined)),
    );
    const css = getComputedStyle(element);
    const label = element.querySelector('.media-source-label-text') ?? element;
    return {
      background: css.backgroundColor,
      transform: css.transform,
      boxShadow: css.boxShadow,
      label: getComputedStyle(label).color,
    };
  });
}

test.describe('the media picker on a device that cannot share system audio', () => {
  test('the dimmed System audio option keeps its resting look and still explains itself', async ({
    page,
    browserName,
  }) => {
    test.setTimeout(90_000);
    if (browserName === 'chromium') {
      // Desktop Chromium can share. Without getDisplayMedia it is a browser
      // that cannot (canCaptureSystemAudio, src/core/platform.ts), as a phone
      // or desktop Safari is. The WebKit lane runs as an iPhone, which cannot.
      await page.addInitScript(() => {
        Reflect.deleteProperty(MediaDevices.prototype, 'getDisplayMedia');
      });
    }
    await page.route('https://static.cloudflareinsights.com/**', (route) =>
      route.fulfill({ contentType: 'application/javascript', body: '' }),
    );
    await page.goto('/');
    await waitForBootstrapReady(page);
    await page.locator('#btn-setup-host').waitFor({ state: 'visible', timeout: 15_000 });
    // Media opens the picker for a host without a room, as in
    // webkit-mobile-smoke.test.ts, so both engines reach it.
    await page.evaluate(() => {
      document.getElementById('setup-overlay')?.classList.remove('active');
      document.body.classList.remove('overlay-open');
      const setState = Reflect.get(window, '__MUSIXQUARE_SET_STATE__') as (
        path: string,
        value: unknown,
      ) => void;
      setState('network.appRole', 'host');
    });
    const media = page.locator('#btn-media-source');
    await expect(media).toHaveAttribute('aria-disabled', 'false');
    await media.focus();
    await media.press('Enter');
    const picker = page.locator('#media-source-overlay');
    await expect(picker).toHaveClass(/\bactive\b/u);

    const option = page.locator('#btn-system-audio');
    await expect(option).toHaveClass(/\bunsupported\b/u);
    // Dimmed and marked unavailable, but never natively disabled: its click explains.
    await expect(option).toHaveAttribute('aria-disabled', 'true');
    await expect(option).toHaveJSProperty('disabled', false);
    await expect(option).toHaveCSS('opacity', '0.38');

    const youtube = page.locator('#btn-youtube-source');
    for (const theme of ['dark', 'light'] as const) {
      // Both palettes: in dark the label takes the option's own colour, in
      // light the label keeps its own. Only the palette attribute is set.
      await page.evaluate(
        (name) => document.documentElement.setAttribute('data-theme', name),
        theme,
      );
      for (const reducedMotion of ['no-preference', 'reduce'] as const) {
        const when = `${theme}, ${reducedMotion}`;
        await page.emulateMedia({ reducedMotion });
        const looks = await appLooks(page, option, () => readOption(option));
        expect(looks.rest.boxShadow, `dimmed option, ${when}`).toBe('none');
        for (const state of ['hover', 'press', 'touch'] as const) {
          expect(looks[state], `dimmed option ${state}, ${when}`).toEqual(looks.rest);
        }
        // The usable option beside it still hovers and presses.
        const answers = await appReadings(page, youtube);
        if (theme === 'light') expect(answers.rest.boxShadow).not.toBe('none');
        expect(answers.press.boxShadow).toBe('none');
        expect(answers.touch.boxShadow).toBe('none');
        for (const state of ['hover', 'press', 'touch'] as const) {
          expect(answers[state].background, `YouTube ${state}, ${when}`).not.toBe(
            answers.rest.background,
          );
        }
        expect(shrinkOf(answers.press), `YouTube press, ${when}`).toBeCloseTo(PRESS_SCALE, 3);
        expect(shrinkOf(answers.touch), `YouTube touch, ${when}`).toBeCloseTo(PRESS_SCALE, 3);
      }
    }

    // A tap still says why, and the picker stays open.
    const toast = page.locator('#toast');
    await expect(toast).not.toHaveClass(/\bshow\b/u);
    // Playwright waits for an aria-disabled button to enable before a locator
    // click; a person's tap does not, so tap its real coordinates.
    const box = (await option.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(toast).toHaveClass(/\bshow\b/u);
    await expect(picker).toHaveClass(/\bactive\b/u);
  });
});
