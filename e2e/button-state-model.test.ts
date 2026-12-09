import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import cascadeLayers from '@csstools/postcss-cascade-layers';
import isPseudoClass from '@csstools/postcss-is-pseudo-class';
import {
  cleanupContexts,
  createHostGuestContexts,
  useAnonymousAccountSession,
} from './helpers/context-factory.ts';
import { uploadFixtures } from './helpers/file-upload.ts';
import { readInkBox } from './helpers/ink.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import {
  OWNER_RECOVERY_CLAIM,
  PRESENCE_INCARNATION_ID,
  PRO_ROOM_CODE,
  PRO_SIGNALING_ORIGIN,
  fulfillProJson,
  ownerSnapshot,
  proCorsHeaders,
} from './helpers/pro-room-fixture.ts';
import { connectHostAndGuest, setupHostAndStart } from './helpers/setup-flow.ts';
import {
  navigateToSubtab,
  navigateToTab,
  readState,
  waitForPlaylistCount,
  waitForState,
  waitForViewTransitionEnd,
} from './helpers/wait.ts';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';

/**
 * One hover and press model for every control with its own visible shape
 * (owner request 2026-12-09). A pill, chip, circle or badge hovers one surface
 * step (grey and white to --surface-3; tinted and red to their own hover
 * tints) and presses with that step plus its size's shrink. A solid fill only
 * shrinks. A selected item keeps its tint. A natively disabled, aria-disabled,
 * locked or busy control keeps its resting look and size. Nothing changes at
 * rest.
 *
 * A mouse hovers and presses over its hover, through the hover gate
 * (<html data-hover-pointer>). A finger turns the gate off before its press
 * (src/ui/hover-pointer.ts), so the "touch look" below is a press read with
 * the gate removed: what a phone shows.
 *
 * src/ui/__tests__/button-state-model.test.ts pins the same rows against the
 * source cascade.
 */

// The whole app stylesheet as css/app.css imports it, through the legacy
// layer lowering the build applies.
const appCss = ['css/style.css', 'css/desktop.css', 'css/rtl.css', 'css/playback-actions.css']
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n');
const compiledCss = postcss([cascadeLayers(), isPseudoClass({ preserve: false })])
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
  transform: string;
  scale: string;
  color: string;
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
    return {
      background: surface.backgroundColor,
      transform: css.transform,
      scale: css.scale,
      color: css.color,
    };
  }, pseudo);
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

/** Hover, mouse press and touch-look press readings of one control. */
async function pointerReadings(
  page: Page,
  target: Locator,
  pseudo: string | null,
): Promise<{ rest: Reading; hover: Reading; press: Reading; touch: Reading }> {
  await page.mouse.move(1, 1);
  const rest = await readControl(target, pseudo);
  await target.hover();
  const hover = await readControl(target, pseudo);
  await page.mouse.down();
  const press = await readControl(target, pseudo);
  await page.mouse.up();
  await setHoverGate(page, false);
  await page.mouse.down();
  const touch = await readControl(target, pseudo);
  await page.mouse.up();
  await setHoverGate(page, true);
  await page.mouse.move(1, 1);
  return { rest, hover, press, touch };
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
}

const S2 = 'var(--surface-2)';
const S3 = 'var(--surface-3)';
const PLAY = 'var(--play-action-surface)';
const SELECTED = 'var(--control-active)';
const BLUE = 'var(--primary-filled)';
const still = (surface: string): readonly [string, string, string] => [surface, surface, surface];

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
const settingsGrid = (locked: boolean, target: 'chip' | 'selected') => `
  <div id="tab-settings"><div class="channel-grid${locked ? ' host-ctrl-locked' : ''}" id="grid-reverb" role="group" ${locked ? 'aria-disabled="true"' : ''}>
    <button type="button" class="ch-opt" aria-pressed="false" ${target === 'chip' ? 'data-target' : ''}>Studio</button>
    <button type="button" class="ch-opt active" aria-pressed="true" ${target === 'selected' ? 'data-target' : ''}>Off</button>
  </div></div>`;
const demo = (inner: string) =>
  `<div id="demo-overlay" class="demo-overlay active" style="position: static; overflow: visible">${inner}</div>`;

const FAMILIES: readonly Family[] = [
  { name: 'Sync', markup: playRow('sync'), surface: [PLAY, S3, S3], shrink: 0.97 },
  { name: 'Media', markup: playRow('media'), surface: [PLAY, S3, S3], shrink: 0.97 },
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
    name: 'Stop sharing',
    markup: playRow('media', '', true),
    surface: [
      'var(--play-action-stop-surface)',
      'var(--play-action-stop-hover)',
      'var(--play-action-stop-hover)',
    ],
    shrink: 0.97,
  },
  { name: 'Sign out', markup: accountRow('logout'), surface: [S2, S3, S3], shrink: 0.97 },
  {
    name: 'Delete account',
    markup: accountRow('delete'),
    surface: [
      'var(--control-danger-dialog)',
      'var(--control-danger-dialog-hover)',
      'var(--control-danger-dialog-press)',
    ],
    shrink: 0.97,
  },
  { name: 'Close (blue)', markup: accountRow('close'), surface: still(BLUE), shrink: 0.97 },
  {
    name: 'Grey dialog button, disabled',
    markup: `<div class="dialog-actions"><button type="button" class="dialog-secondary" disabled data-target>Cancel</button></div>`,
    surface: still(S2),
    shrink: null,
  },
  {
    name: 'Copy before a playlist is picked (disabled blue)',
    markup: `<div class="dialog-actions"><button type="button" class="dialog-primary" disabled data-target>Copy</button></div>`,
    surface: still(BLUE),
    shrink: null,
  },
  {
    name: 'Join a room',
    markup: `<div class="ob-actions"><button class="btn-ob-secondary" data-target>Join</button></div>`,
    surface: [S2, S3, S3],
    shrink: 0.97,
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
    surface: still(BLUE),
    shrink: 0.97,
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
    surface: [S2, S3, S3],
    shrink: 0.97,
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
    surface: [S2, S3, S3],
    shrink: 0.97,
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
    surface: [S2, S3, S3],
    shrink: 0.94,
  },
  {
    name: 'Manual sync Reset',
    markup: `<div class="sync-bottom-row adaptive-action-group"><button class="sync-reset-btn" data-target>Reset</button><button class="sync-done-btn">Done</button></div>`,
    surface: [S2, S3, S3],
    shrink: 0.96,
  },
  {
    name: 'Manual sync Done (blue)',
    markup: `<div class="sync-bottom-row adaptive-action-group"><button class="sync-reset-btn">Reset</button><button class="sync-done-btn" data-target>Done</button></div>`,
    surface: still(BLUE),
    shrink: 0.96,
  },
  {
    name: 'LOGIN badge',
    markup: `<div class="header-right"><button type="button" class="role-badge" id="role-badge" data-target><span id="role-text">LOGIN</span></button></div>`,
    surface: [S2, S3, S3],
    shrink: 0.94,
  },
  {
    name: 'Signed-in nickname badge (blue)',
    markup: `<div class="header-right"><button type="button" class="role-badge account-authenticated" id="role-badge" data-target><span id="role-text">Nickname</span></button></div>`,
    surface: still(BLUE),
    shrink: 0.94,
  },
  {
    name: 'Selection bar Cancel circle',
    markup: `<div class="playlist-selection-bar" style="position: static; animation: none"><button type="button" class="playlist-selection-action playlist-selection-cancel" data-target>x</button></div>`,
    surface: [S2, S3, S3],
    shrink: 0.94,
    scaleProperty: true,
  },
  {
    name: 'Repeat circle when off',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn" id="btn-repeat" data-target>R</button></div>`,
    surface: [S2, S3, S3],
    shrink: 0.9,
    pseudo: '::before',
  },
  {
    name: 'Repeat circle when on',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn active" id="btn-repeat" data-target>R</button></div>`,
    surface: still('var(--primary)'),
    palettes: { 'light more contrast': still(BLUE) },
    shrink: 0.9,
    pseudo: '::before',
  },
  {
    name: 'Repeat one circle when on',
    markup: `<div class="playlist-title-area"><button class="tab-action-btn active-one" id="btn-repeat" data-target>R</button></div>`,
    surface: still('var(--primary)'),
    palettes: { 'light more contrast': still(BLUE) },
    shrink: 0.9,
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
    name: 'Settings chip',
    markup: settingsGrid(false, 'chip'),
    surface: [S2, S3, S3],
    shrink: 0.97,
  },
  {
    name: 'Selected settings chip',
    markup: settingsGrid(false, 'selected'),
    surface: still(SELECTED),
    shrink: 0.97,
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
    surface: [S2, S3, S3],
    shrink: 0.97,
  },
  {
    name: 'Selected demo effect choice',
    markup: demo(
      `<div class="demo-effects-content"><div class="demo-large-actions"><button type="button" class="ch-opt demo-choice" aria-pressed="true" data-target>Bass</button></div></div>`,
    ),
    surface: still(SELECTED),
    shrink: 0.97,
  },
  {
    name: 'Demo role switch',
    markup: demo(
      `<div class="demo-role-segmented" role="group"><button type="button" aria-pressed="false" data-target>Left</button><button type="button" aria-pressed="true">Bass</button></div>`,
    ),
    surface: [S2, S3, S3],
    shrink: 0.97,
  },
  {
    name: 'Selected demo role',
    markup: demo(
      `<div class="demo-role-segmented" role="group"><button type="button" aria-pressed="false">Left</button><button type="button" aria-pressed="true" data-target>Bass</button></div>`,
    ),
    surface: still(SELECTED),
    shrink: 0.97,
  },
  {
    name: 'Demo step dot',
    markup: demo(
      `<div class="demo-step-nav" style="position: static"><button type="button" class="active" data-demo-step="1"><span>1. Connect</span></button><button type="button" data-demo-step="2" data-target><span>2. Role</span></button><button type="button" class="demo-step-next">Next</button></div>`,
    ),
    surface: [S2, S3, S3],
    shrink: 0.92,
  },
  {
    name: 'Demo step dot folding away (is-collapsing)',
    markup: demo(
      `<div class="demo-step-nav" style="position: static"><button type="button" class="active" data-demo-step="1"><span>1. Connect</span></button><button type="button" class="is-collapsing" data-demo-step="2" data-target><span>2. Role</span></button><button type="button" class="demo-step-next">Next</button></div>`,
    ),
    surface: still(S2),
    shrink: 0.92,
  },
  {
    name: 'Current demo step',
    markup: demo(
      `<div class="demo-step-nav" style="position: static"><button type="button" class="active" data-demo-step="1" data-target><span>1. Connect</span></button><button type="button" class="demo-step-next">Next</button></div>`,
    ),
    surface: still(SELECTED),
    shrink: 0.92,
  },
  {
    name: 'Demo play while loading (disabled)',
    markup: `<div class="demo-inline-transport"><button type="button" class="demo-play-button" disabled data-target>P</button></div>`,
    surface: still('var(--text-main)'),
    shrink: null,
  },
  {
    name: 'Change nickname (blue tint)',
    markup: `<div><button class="accent-action-btn" data-target>Change nickname</button></div>`,
    surface: ['rgba(0, 122, 255, 0.08)', 'rgba(0, 122, 255, 0.12)', 'rgba(0, 122, 255, 0.18)'],
    shrink: 0.97,
  },
  {
    name: 'Leave this session (red tint)',
    markup: `<div><button class="leave-session-btn" data-target>Leave</button></div>`,
    surface: [
      'var(--control-danger-pill)',
      'var(--control-danger-pill-hover)',
      'var(--control-danger-pill-press)',
    ],
    shrink: 0.97,
  },
];

/** The media picker's Close circle exists only in the compact layout (720 to 1279px). */
const COMPACT_FAMILIES: readonly Family[] = [
  {
    name: 'Media picker Close circle',
    markup: `<div id="media-source-overlay"><div class="ob-actions"><button class="btn-ob-secondary flex-1" id="btn-close-media-popup" data-target><span>Close</span></button></div></div>`,
    surface: [S2, S3, S3],
    shrink: 0.97,
  },
];

function familyPage(
  families: readonly Family[],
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
    const readings = await pointerReadings(page, target, pseudo);
    const expected = { rest, hover, press, touch: press };
    for (const state of ['rest', 'hover', 'press', 'touch'] as const) {
      const reading = readings[state];
      const label = `${palette.name} ${family.name} ${state}`;
      if (reading.background !== expected[state]) {
        problems.push(`${label}: surface ${reading.background}, expected ${expected[state]}`);
      }
      const pressed = state === 'press' || state === 'touch';
      const wanted = pressed && family.shrink !== null ? family.shrink : 1;
      const actual = shrinkOf(reading, family.scaleProperty);
      if (Math.abs(actual - wanted) > 0.001) {
        problems.push(`${label}: scale ${actual}, expected ${wanted}`);
      }
      if (family.scaleProperty && reading.transform !== 'none') {
        problems.push(`${label}: transform ${reading.transform}, expected none`);
      }
    }
  }
  return problems;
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

  test('forced colours keep the press as a shrink and leave unavailable controls still', async ({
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
      for (const state of ['rest', 'hover', 'press', 'touch'] as const) {
        const pressed = state === 'press' || state === 'touch';
        const wanted = pressed && family.shrink !== null ? family.shrink : 1;
        const actual = shrinkOf(readings[state], family.scaleProperty);
        if (Math.abs(actual - wanted) > 0.001) {
          problems.push(
            `forced colours ${family.name} ${state}: scale ${actual}, expected ${wanted}`,
          );
        }
      }
    }
    expect(problems).toEqual([]);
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
      const seekBox = (await seek.boundingBox())!;
      for (const gate of [true, false]) {
        await guest.mouse.move(seekBox.x + seekBox.width / 3, seekBox.y + seekBox.height / 2);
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
        hover: 'var(--surface-3)',
        shrink: 0.97,
      });
      const selected = host.locator('#grid-reverb .ch-opt.active');
      const selectedReadings = await appReadings(host, selected);
      for (const state of ['hover', 'press', 'touch'] as const) {
        expect(selectedReadings[state].background, `selected chip ${state}`).toBe(
          selectedReadings.rest.background,
        );
      }
      expect(shrinkOf(selectedReadings.press)).toBeCloseTo(0.97, 3);
      expect(shrinkOf(selectedReadings.touch)).toBeCloseTo(0.97, 3);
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
      hover: 'var(--surface-3)',
      shrink: 0.97,
    });
    await expectStep(page, page.locator('#role-badge'), 'LOGIN badge', {
      hover: 'var(--surface-3)',
      shrink: 0.94,
    });

    await uploadFixtures(page, ['test01', 'test02']);
    await waitForPlaylistCount(page, 2);
    await expect(page.locator('#btn-sync')).toHaveAttribute('aria-disabled', 'false');
    await expectStep(page, page.locator('#btn-sync'), 'host Sync', {
      hover: 'var(--surface-3)',
      shrink: 0.97,
    });

    await navigateToTab(page, 'playlist');
    await expectStep(page, page.locator('#btn-shuffle'), 'Shuffle circle', {
      hover: 'var(--surface-3)',
      shrink: 0.9,
      pseudo: '::before',
    });

    // Pick a row: the selection bar's Cancel circle hovers and presses grey.
    await page.locator('#playlist-ui .btn-playlist-select').first().click();
    const cancel = page.locator('.playlist-selection-cancel');
    await expect(cancel).toBeVisible();
    const cancelReadings = await appReadings(page, cancel);
    const up = await resolveToken(cancel, 'var(--surface-3)');
    expect(cancelReadings.rest.background).not.toBe(up);
    for (const state of ['hover', 'press', 'touch'] as const) {
      expect(cancelReadings[state].background, `selection Cancel ${state}`).toBe(up);
    }
    expect(shrinkOf(cancelReadings.press, true)).toBeCloseTo(0.94, 3);
    expect(shrinkOf(cancelReadings.touch, true)).toBeCloseTo(0.94, 3);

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
    const copyReadings = await appReadings(page, copy);
    for (const state of ['hover', 'press', 'touch'] as const) {
      expect(copyReadings[state].background, `Copy ${state}`).toBe(copyReadings.rest.background);
    }
    expect(shrinkOf(copyReadings.press)).toBeCloseTo(0.97, 3);
    expect(shrinkOf(copyReadings.touch)).toBeCloseTo(0.97, 3);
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
          if (frame.type === 'pro-clock') {
            socket.send(JSON.stringify({ ...frame, serverTimeMs: Date.now() }));
          }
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
    await expectStep(page, back, 'Go back circle', { hover: 'var(--surface-3)', shrink: 0.97 });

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
    await expect(guestBack).toBeDisabled();
    await expectStill(page, guestBack, 'Go back circle while joining');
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
    // Dimmed, but neither disabled nor aria-disabled: its click explains.
    await expect(option).toBeEnabled();
    await expect(option).not.toHaveAttribute('aria-disabled');
    await expect(option).toHaveCSS('opacity', '0.5');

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
        for (const state of ['hover', 'press', 'touch'] as const) {
          expect(looks[state], `dimmed option ${state}, ${when}`).toEqual(looks.rest);
        }
        // The usable option beside it still hovers and presses.
        const answers = await appReadings(page, youtube);
        for (const state of ['hover', 'press', 'touch'] as const) {
          expect(answers[state].background, `YouTube ${state}, ${when}`).not.toBe(
            answers.rest.background,
          );
        }
        expect(shrinkOf(answers.press), `YouTube press, ${when}`).toBeCloseTo(0.97, 3);
        expect(shrinkOf(answers.touch), `YouTube touch, ${when}`).toBeCloseTo(0.97, 3);
      }
    }

    // A tap still says why, and the picker stays open.
    const toast = page.locator('#toast');
    await expect(toast).not.toHaveClass(/\bshow\b/u);
    await option.click();
    await expect(toast).toHaveClass(/\bshow\b/u);
    await expect(picker).toHaveClass(/\bactive\b/u);
  });
});
