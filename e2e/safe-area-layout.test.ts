import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import cascadeLayers from '@csstools/postcss-cascade-layers';
import isPseudoClass from '@csstools/postcss-is-pseudo-class';
import { buttonColorsPlugin } from '../scripts/button-colors.mts';
import { APP_FONT_SHEETS } from '../src/i18n/app-font-contract.ts';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { useAnonymousAccountSession } from './helpers/context-factory.ts';
import { injectPeerServer } from './helpers/peer-server.ts';

// These are synthetic platform insets, not measurements from a physical iPad.
// Keep the real app markup, font bytes and lowered production cascade. Only
// runtime state is staged: no account, room, camera or external server is used.
// The rows whose header swap turns back run the real app instead (below),
// still without an account or a room.
const ASSET_ORIGIN = 'https://safe-area-layout.test';
const source = readFileSync('index.html', 'utf8');
// The start-up block (the boot splash, whose own styles live in the document
// head, and the start-up scripts and stylesheet) ends at the render-assets
// slot; the authored app markup follows it.
const RENDER_ASSETS_SLOT = '<!-- mxqr:app-render-assets -->';
const fullBody = source.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)![1]!;
if (!fullBody.includes(RENDER_ASSETS_SLOT))
  throw new Error('index.html lost its render-assets slot');
const body = fullBody
  .slice(fullBody.indexOf(RENDER_ASSETS_SLOT) + RENDER_ASSETS_SLOT.length)
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '');
const compiledCss = postcss([
  buttonColorsPlugin,
  cascadeLayers(),
  isPseudoClass({ preserve: false }),
])
  .process(
    ['style', 'desktop', 'rtl', 'playback-actions']
      .map((name) => readFileSync(`css/${name}.css`, 'utf8'))
      .join('\n'),
    { from: undefined },
  )
  .then((result) => result.css);

interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface ViewportCase {
  name: string;
  width: number;
  height: number;
  insets: Insets;
  direction?: 'ltr' | 'rtl';
}

const none: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const ipad: Insets = { top: 24, right: 0, bottom: 20, left: 0 };
const phoneLandscape: Insets = { top: 0, right: 47, bottom: 21, left: 47 };
const cases: ViewportCase[] = [
  { name: 'compact iPad landscape', width: 1024, height: 768, insets: ipad },
  { name: 'compact iPad portrait', width: 768, height: 1024, insets: ipad },
  { name: 'taller status area', width: 1180, height: 820, insets: { ...ipad, top: 32 } },
  { name: 'wide iPad', width: 1366, height: 1024, insets: ipad },
  { name: 'short wide iPad', width: 1366, height: 768, insets: ipad },
  { name: 'short compact window', width: 1024, height: 400, insets: ipad },
  { name: 'phone landscape', width: 844, height: 390, insets: phoneLandscape },
  {
    name: 'RTL phone landscape',
    width: 844,
    height: 390,
    insets: phoneLandscape,
    direction: 'rtl',
  },
  {
    name: 'RTL left-only cutout',
    width: 844,
    height: 390,
    insets: { ...phoneLandscape, right: 0 },
    direction: 'rtl',
  },
  {
    name: 'right-only cutout',
    width: 844,
    height: 390,
    insets: { ...phoneLandscape, left: 0 },
  },
  {
    name: 'phone portrait',
    width: 390,
    height: 844,
    insets: { top: 47, right: 0, bottom: 34, left: 0 },
  },
  { name: 'compact zero-inset baseline', width: 1024, height: 768, insets: none },
  { name: 'wide zero-inset baseline', width: 1366, height: 1024, insets: none },
  {
    name: 'scaled desktop with asymmetric insets',
    width: 2560,
    height: 1440,
    insets: { top: 32, right: 47, bottom: 21, left: 0 },
    direction: 'rtl',
  },
];

test.use({ serviceWorkers: 'block' });

async function mount(page: Page, sample: ViewportCase, motion = false): Promise<void> {
  await page.setViewportSize({ width: sample.width, height: sample.height });
  await page.emulateMedia({ reducedMotion: motion ? 'no-preference' : 'reduce' });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === ASSET_ORIGIN && /^\/(?:css\/fonts|fonts)\//.test(url.pathname)) {
      await route.fulfill({
        path: resolve(url.pathname.slice(1)),
        contentType: url.pathname.endsWith('.css') ? 'text/css' : 'font/woff2',
        headers: { 'access-control-allow-origin': '*' },
      });
      return;
    }
    await route.abort();
  });
  const css = (await compiledCss).replace(
    /env\(safe-area-inset-(top|right|bottom|left)(?:\s*,[^)]*)?\)/g,
    (_, side: keyof Insets) => `${sample.insets[side]}px`,
  );
  await page.setContent(`<!doctype html>
    <html class="ios ios-standalone standalone" lang="en" dir="${sample.direction ?? 'ltr'}">
    <head><meta name="viewport" content="width=device-width, initial-scale=1">
      <base href="${ASSET_ORIGIN}/">
      ${APP_FONT_SHEETS.map(({ path }) => `<link rel="stylesheet" href="/${path}">`).join('\n')}
      <style>${css}</style>
    </head><body class="fouc-loaded mode-youtube">${body}</body></html>`);
  await page.evaluate(async (height) => {
    document.documentElement.style.setProperty('--app-height', `${height}px`);
    await document.fonts.ready;
  }, sample.height);
}

async function assertSafe(locator: Locator, sample: ViewportCase): Promise<void> {
  await expect(locator).toBeVisible();
  const box = (await locator.boundingBox())!;
  const label = `${sample.name}: ${locator}`;
  expect(box.x, `${label} left`).toBeGreaterThanOrEqual(sample.insets.left - 1);
  expect(box.y, `${label} top`).toBeGreaterThanOrEqual(sample.insets.top - 1);
  expect(box.x + box.width, `${label} right`).toBeLessThanOrEqual(
    sample.width - sample.insets.right + 1,
  );
  expect(box.y + box.height, `${label} bottom`).toBeLessThanOrEqual(
    sample.height - sample.insets.bottom + 1,
  );
}

async function activateTab(page: Page, tab: string): Promise<void> {
  await page.evaluate((id) => {
    document.querySelectorAll('.tab-content').forEach((node) => node.classList.remove('active'));
    document.getElementById(`tab-${id}`)!.classList.add('active');
  }, tab);
}

// Scrolled text never enters the top or side insets. Below the safe bottom a
// pane may paint text while it scrolls, because from 720px wide the panes
// reach the bottom edge of the screen, but not at the end of the scroll.
async function assertScrolledText(page: Page, tab: string, sample: ViewportCase) {
  await activateTab(page, tab);
  const observed = await page.locator(`#tab-${tab} .tab-body`).evaluate((content, insets) => {
    const fixture = document.createElement('section');
    for (let index = 0; index < 40; index += 1) {
      const row = document.createElement('p');
      row.textContent = `Visible scrolling content ${index + 1}`;
      row.style.paddingBlock = '12px';
      fixture.append(row);
    }
    content.append(fixture);
    const owners: HTMLElement[] = [];
    for (let node: HTMLElement | null = content as HTMLElement; node; node = node.parentElement) {
      if (
        /auto|scroll/.test(getComputedStyle(node).overflowY) &&
        node.scrollHeight > node.clientHeight + 1
      ) {
        owners.push(node);
      }
    }
    const crossings: string[] = [];
    const passingUnderBottom: string[] = [];
    let visibleRows = 0;
    for (const owner of owners) {
      for (const fraction of [0, 0.37, 1]) {
        owner.scrollTop = (owner.scrollHeight - owner.clientHeight) * fraction;
        for (const row of fixture.children) {
          const range = document.createRange();
          range.selectNodeContents(row);
          for (const rect of range.getClientRects()) {
            let top = Math.max(0, rect.top);
            let bottom = Math.min(innerHeight, rect.bottom);
            let left = Math.max(0, rect.left);
            let right = Math.min(innerWidth, rect.right);
            for (let parent = row.parentElement; parent; parent = parent.parentElement) {
              const style = getComputedStyle(parent);
              const clip = parent.getBoundingClientRect();
              if (/auto|scroll|hidden|clip/.test(style.overflowY)) {
                top = Math.max(top, clip.top);
                bottom = Math.min(bottom, clip.bottom);
              }
              if (/auto|scroll|hidden|clip/.test(style.overflowX)) {
                left = Math.max(left, clip.left);
                right = Math.min(right, clip.right);
              }
            }
            if (bottom <= top || right <= left) continue;
            visibleRows += 1;
            // A mobile navigation/header can cover otherwise unclipped text.
            // Count only a painted fragment that can actually be hit in the
            // unsafe strip, not a text range behind opaque app chrome.
            const points: Array<[number, number]> = [];
            if (top < insets.top - 1)
              points.push([(left + right) / 2, (top + Math.min(bottom, insets.top)) / 2]);
            if (bottom > innerHeight - insets.bottom + 1)
              points.push([
                (left + right) / 2,
                (Math.max(top, innerHeight - insets.bottom) + bottom) / 2,
              ]);
            if (left < insets.left - 1)
              points.push([(left + Math.min(right, insets.left)) / 2, (top + bottom) / 2]);
            if (right > innerWidth - insets.right + 1)
              points.push([
                (Math.max(left, innerWidth - insets.right) + right) / 2,
                (top + bottom) / 2,
              ]);
            if (points.some(([x, y]) => row.contains(document.elementFromPoint(x, y)))) {
              // Below the safe bottom a pane may paint text while it scrolls;
              // what counts there is the end of the scroll.
              const onlyBottom =
                top >= insets.top - 1 &&
                left >= insets.left - 1 &&
                right <= innerWidth - insets.right + 1;
              const list = onlyBottom && fraction < 1 ? passingUnderBottom : crossings;
              list.push(
                `${owner.id || owner.className}@${fraction}: ${left},${top}..${right},${bottom}`,
              );
            }
          }
        }
      }
      owner.scrollTop = 0;
    }
    // The strip between the safe bottom and the screen edge, under the middle
    // of the innermost scroll owner: is it that scroll owner that is painted
    // there, or what lies under or around it?
    let scrollOwnsBottomStrip = false;
    const innermost = owners[0];
    if (innermost && insets.bottom > 0) {
      const box = innermost.getBoundingClientRect();
      const hit = document.elementFromPoint(
        (Math.max(0, box.left) + Math.min(innerWidth, box.right)) / 2,
        innerHeight - insets.bottom / 2,
      );
      scrollOwnsBottomStrip = hit !== null && innermost.contains(hit);
    }
    fixture.remove();
    return {
      ownerCount: owners.length,
      visibleRows,
      crossings,
      passingUnderBottom,
      scrollOwnsBottomStrip,
    };
  }, sample.insets);
  expect(observed.ownerCount, `${tab} must really scroll`).toBeGreaterThan(0);
  expect(observed.visibleRows, `${tab} must paint content`).toBeGreaterThan(0);
  expect(observed.crossings, `${sample.name} ${tab} painted text enters a system inset`).toEqual(
    [],
  );
  // From 720px wide the scroll areas reach the bottom edge of the screen,
  // under the home indicator. The phone layout ends at its navigation bar.
  if (sample.width >= 720 && sample.insets.bottom > 0) {
    expect(
      observed.scrollOwnsBottomStrip,
      `${sample.name} ${tab} scrolls down to the bottom edge of the screen`,
    ).toBe(true);
  } else {
    expect(
      observed.passingUnderBottom,
      `${sample.name} ${tab} paints text below the safe bottom`,
    ).toEqual([]);
  }
}

async function showSetup(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.getElementById('setup-overlay')!.classList.add('active');
    const welcome = document.getElementById('setup-welcome-area')!;
    welcome.hidden = false;
    welcome.style.display = 'flex';
    if (innerWidth >= 720) {
      document.getElementById('desktop-step-header')!.innerHTML =
        document.getElementById('setup-welcome-header')!.innerHTML;
      document
        .getElementById('desktop-diagram-area')!
        .append(document.getElementById('ob-slider-area')!);
    }
    document.getElementById('setup-actions')!.innerHTML =
      '<button class="btn-ob-secondary">Back</button><button class="btn-ob-primary">Continue</button>';
    document.querySelectorAll('.setup-brand-greeting-stage').forEach((node) => {
      node.classList.add('is-greeting-visible');
    });
    document.querySelectorAll('.setup-greeting-row').forEach((node) => {
      node.classList.add('is-visible');
    });
  });
}

for (const sample of cases) {
  test(`keeps main content safe and scrolled text out of the top and side insets (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample);
    await assertSafe(page.locator('#app-logo'), sample);
    await assertSafe(page.locator('.video-wrapper'), sample);
    await page.locator('#main-header').evaluate((header) => header.classList.add('loading'));
    await page.waitForFunction(() => {
      const style = getComputedStyle(document.getElementById('header-loading-text')!);
      return Number(style.opacity) === 1 && new DOMMatrixReadOnly(style.transform).m42 === 0;
    });
    await assertSafe(page.locator('#header-loading-text .header-loading-text-content'), sample);
    await page.locator('#main-header').evaluate((header) => header.classList.remove('loading'));
    // Wide dashboards embed Connect/Guide in Settings; their mobile tab roots
    // are deliberately display:none even if a stale `active` class is present.
    const tabs =
      sample.width >= 1280 && sample.height >= 720
        ? ['settings']
        : ['settings', 'connect', 'guide'];
    for (const tab of tabs) {
      await assertScrolledText(page, tab, sample);
    }
    await activateTab(page, 'playlist');
    await page.locator('#tab-playlist').evaluate((panel) => {
      const locator = document.createElement('button');
      locator.id = 'btn-playlist-current-track';
      locator.className = 'chat-scroll-down-btn playlist-current-jump-btn show';
      locator.textContent = '↓';
      panel.append(locator);
    });
    await assertSafe(page.locator('#btn-playlist-current-track'), sample);
  });

  test(`keeps setup and media actions inside system insets (${sample.name})`, async ({ page }) => {
    await mount(page, sample);
    await showSetup(page);
    await assertSafe(page.locator('#setup-actions .btn-ob-primary'), sample);
    await assertSafe(page.locator('#setup-actions .btn-ob-secondary'), sample);
    const welcomeHeader = sample.width >= 720 ? '#desktop-step-header' : '#setup-welcome-header';
    await assertSafe(page.locator(`${welcomeHeader} .setup-language-button`), sample);
    await page.locator('#setup-overlay').evaluate((node) => node.classList.remove('active'));
    for (const overlay of ['media-source-overlay', 'youtube-url-overlay']) {
      await page.locator(`#${overlay}`).evaluate((node) => node.classList.add('active'));
      await assertSafe(page.locator(`#${overlay} h2`), sample);
      for (const action of await page.locator(`#${overlay} .ob-actions button:visible`).all()) {
        await assertSafe(action, sample);
      }
      await page.locator(`#${overlay}`).evaluate((node) => node.classList.remove('active'));
    }
  });

  test(`keeps dialogs and fullscreen controls safe while backgrounds bleed (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample);
    await page.locator('#dialog-overlay').evaluate((overlay) => {
      overlay.classList.add('show', 'dialog-reading');
      document.getElementById('dialog-message')!.textContent =
        'A long notice must scroll without covering its title or actions. '.repeat(100);
    });
    await assertSafe(page.locator('#dialog-title'), sample);
    await assertSafe(page.locator('#btn-dialog-ok'), sample);
    await page.locator('#dialog-overlay').evaluate((node) => node.classList.remove('show'));
    await page.evaluate(() => {
      document.body.classList.add('has-fake-fullscreen');
      document.querySelector('.video-wrapper')!.classList.add('fake-fullscreen');
    });
    await page.waitForFunction(() => {
      for (let node = document.querySelector('.video-wrapper'); node; node = node.parentElement) {
        if (
          node
            .getAnimations()
            .some(
              (animation) =>
                animation.effect?.getComputedTiming().iterations !== Infinity &&
                !['finished', 'idle'].includes(animation.playState),
            )
        )
          return false;
      }
      return true;
    });
    const video = (await page.locator('.video-wrapper').boundingBox())!;
    expect(video.x).toBeCloseTo(0, 0);
    expect(video.y).toBeCloseTo(0, 0);
    expect(video.width).toBeCloseTo(sample.width, 0);
    expect(video.height).toBeCloseTo(sample.height, 0);
    await assertSafe(page.locator('#btn-fullscreen'), sample);
  });
}

// In the sidebar layout every pane reaches the bottom edge of the screen,
// under the home indicator. Its end padding grows by the same inset, so the
// end of the scroll still clears the indicator, and so does its scroll
// padding, which focus scrolling reads. The Playlist pane scrolls in its body
// instead: the body takes the inset as end padding, which keeps the sticky
// selection bar above the indicator, and as scroll padding, which the
// current-track follow reads. The body reaches the bottom edge too, with the
// pane's 8px in its end padding, so no strip of bare pane shows under the list.
for (const sample of cases.filter((sample) =>
  [
    'compact iPad landscape',
    'compact iPad portrait',
    'phone landscape',
    'compact zero-inset baseline',
  ].includes(sample.name),
)) {
  test(`lets every sidebar-layout pane reach the bottom edge (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample);
    for (const tab of ['play', 'connect', 'settings', 'guide']) {
      await activateTab(page, tab);
      const pane = page.locator(`#tab-${tab}`);
      const box = (await pane.boundingBox())!;
      expect(box.y, `${tab} top`).toBeCloseTo(sample.insets.top, 0);
      expect(box.y + box.height, `${tab} bottom`).toBeCloseTo(sample.height, 0);
      const endPadding = await pane.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).paddingBottom),
      );
      expect(endPadding, `${tab} end padding`).toBeCloseTo(8 + sample.insets.bottom, 0);
      const scrollPadding = await pane.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).scrollPaddingBottom),
      );
      expect(scrollPadding, `${tab} scroll padding`).toBeCloseTo(sample.insets.bottom, 0);
    }

    await activateTab(page, 'playlist');
    const playlist = page.locator('#tab-playlist');
    const paneBox = (await playlist.boundingBox())!;
    expect(paneBox.y, 'playlist top').toBeCloseTo(sample.insets.top, 0);
    expect(paneBox.y + paneBox.height, 'playlist bottom').toBeCloseTo(sample.height, 0);
    const body = playlist.locator('.tab-body');
    const bodyBox = (await body.boundingBox())!;
    expect(bodyBox.y + bodyBox.height, 'playlist body bottom').toBeCloseTo(sample.height, 0);
    const bodyEnds = await body.evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        padding: Number.parseFloat(style.paddingBottom),
        scrollPadding: Number.parseFloat(style.scrollPaddingBottom),
      };
    });
    expect(bodyEnds.padding, 'playlist body end padding').toBeCloseTo(16 + sample.insets.bottom, 0);
    expect(bodyEnds.scrollPadding, 'playlist body scroll padding').toBeCloseTo(
      sample.insets.bottom,
      0,
    );
  });
}

// The media source and YouTube address screens open over the Play pane in the
// sidebar layout. They cover it down to the bottom edge of the screen, so the
// Play pane's last row does not show under the home indicator, and their end
// padding takes the bottom inset: their content box is the safe box.
for (const sample of cases.filter((sample) =>
  [
    'compact iPad landscape',
    'compact iPad portrait',
    'phone landscape',
    'RTL phone landscape',
    'RTL left-only cutout',
    'compact zero-inset baseline',
  ].includes(sample.name),
)) {
  test(`covers the sidebar-layout Play pane under the media screens (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample);
    await activateTab(page, 'play');
    const playBox = (await page.locator('#tab-play').boundingBox())!;
    for (const id of ['media-source-overlay', 'youtube-url-overlay']) {
      const overlay = page.locator(`#${id}`);
      await overlay.evaluate((node) => node.classList.add('active'));
      const box = (await overlay.boundingBox())!;
      expect(box.y, `${id} top`).toBeCloseTo(sample.insets.top, 0);
      expect(box.y + box.height, `${id} bottom`).toBeCloseTo(sample.height, 0);
      expect(box.y + box.height, `${id} covers the Play pane`).toBeGreaterThanOrEqual(
        playBox.y + playBox.height - 0.5,
      );
      expect(box.x, `${id} left`).toBeCloseTo(playBox.x, 0);
      expect(box.width, `${id} width`).toBeCloseTo(playBox.width, 0);
      const endPadding = await overlay.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).paddingBottom),
      );
      expect(endPadding, `${id} end padding`).toBeCloseTo(sample.insets.bottom, 0);
      const card = (await overlay.locator('.onboarding-card').boundingBox())!;
      expect(card.y + card.height, `${id} content end`).toBeLessThanOrEqual(
        sample.height - sample.insets.bottom + 1,
      );
      if (id === 'media-source-overlay') {
        // The close button keeps the options' inset from the pane edge, on
        // the side the writing direction puts it.
        const close = (await overlay.locator('#btn-close-media-popup').boundingBox())!;
        const option = (await overlay.locator('#btn-local-file').boundingBox())!;
        const outerEdge = (edge: { x: number; width: number }): number =>
          sample.direction === 'rtl' ? edge.x : edge.x + edge.width;
        expect(outerEdge(close), `${id} close button inset`).toBeCloseTo(outerEdge(option), 0);
      }
      await overlay.evaluate((node) => node.classList.remove('active'));
    }
  });
}

// In the wide layout the Play and Settings panels reach the bottom edge of the
// screen as well. Their bodies scroll under the home indicator and take its
// inset as end padding, so the end of the scroll still clears it.
for (const sample of cases.filter((sample) =>
  [
    'wide iPad',
    'short wide iPad',
    'scaled desktop with asymmetric insets',
    'wide zero-inset baseline',
  ].includes(sample.name),
)) {
  test(`lets the wide-layout Play and Settings bodies reach the bottom edge (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample);
    for (const selector of ['#tab-play .tab-body', '#tab-settings > .tab-body']) {
      const body = page.locator(selector);
      await expect(body).toBeVisible();
      const ends = await body.evaluate((node) => {
        const element = node as HTMLElement;
        const rect = element.getBoundingClientRect();
        // The dashboard may be scaled: turn the CSS padding into screen pixels.
        const scale = element.offsetHeight > 0 ? rect.height / element.offsetHeight : 1;
        const style = getComputedStyle(element);
        const padding = Number.parseFloat(style.paddingBottom) * scale;
        return {
          bottom: rect.bottom,
          contentEnd: rect.bottom - padding,
          scrollPadding: Number.parseFloat(style.scrollPaddingBottom) * scale,
        };
      });
      expect(ends.bottom, `${selector} bottom`).toBeCloseTo(sample.height, 0);
      expect(ends.contentEnd, `${selector} end of the content`).toBeLessThanOrEqual(
        sample.height - sample.insets.bottom + 1,
      );
      expect(ends.scrollPadding, `${selector} scroll padding`).toBeCloseTo(sample.insets.bottom, 0);
    }
  });
}

const veryShortCases: ViewportCase[] = [
  {
    name: 'super-compact RTL with a right-only cutout',
    width: 844,
    height: 280,
    insets: { top: 0, right: 47, bottom: 21, left: 0 },
    direction: 'rtl',
  },
  {
    name: 'very short landscape with top and bottom insets',
    width: 844,
    height: 170,
    insets: { top: 24, right: 0, bottom: 20, left: 0 },
  },
];

for (const sample of veryShortCases) {
  test(`keeps short-landscape navigation and its content scrollbar aligned (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample);
    const buttons = page.locator('.bottom-nav button:visible');
    await expect(buttons).toHaveCount(4);
    for (const button of await buttons.all()) await assertSafe(button, sample);
    await assertSafe(page.locator('#role-badge'), sample);
    await assertSafe(page.locator('#btn-help-compact'), sample);
    // The decorative brand deliberately disappears below 180px. Navigation
    // and account/help actions must still fit in the remaining safe height.
    const nav = (await page.locator('.bottom-nav').boundingBox())!;
    const role = (await page.locator('#role-badge').boundingBox())!;
    expect(nav.y + nav.height).toBeLessThanOrEqual(role.y + 1);
    const centers = await buttons.evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return box.x + box.width / 2;
      }),
    );
    const header = (await page.locator('#main-header').boundingBox())!;
    const safeSidebarCenter = (header.x + sample.width - sample.insets.right) / 2;
    expect(centers.reduce((sum, value) => sum + value, 0) / centers.length).toBeCloseTo(
      safeSidebarCenter,
      0,
    );

    await activateTab(page, 'settings');
    // Match the viewport-owned track that custom-scrollbar.ts appends to
    // body. Runtime owns its vertical geometry; CSS owns width/physical edge.
    await page.locator('#tab-settings').evaluate((panel) => {
      const bounds = panel.getBoundingClientRect();
      const track = document.createElement('div');
      track.className = 'cscroll-track';
      track.id = 'safe-area-test-scrollbar';
      track.style.top = `${bounds.top}px`;
      track.style.height = `${bounds.height}px`;
      track.innerHTML =
        '<div class="cscroll-thumb" style="height:30px"><div class="cscroll-thumb-visual"></div></div>';
      document.body.append(track);
    });
    const panel = (await page.locator('#tab-settings').boundingBox())!;
    const track = (await page.locator('#safe-area-test-scrollbar').boundingBox())!;
    expect(track.width).toBeCloseTo(8, 0);
    expect(track.x + track.width).toBeCloseTo(panel.x + panel.width, 0);
    // The track takes the pane's box (set above as the runtime would): clear
    // of the top and side insets, with the pane down to the bottom edge.
    expect(track.y).toBeGreaterThanOrEqual(sample.insets.top - 1);
    expect(track.x).toBeGreaterThanOrEqual(sample.insets.left - 1);
    expect(track.x + track.width).toBeLessThanOrEqual(sample.width - sample.insets.right + 1);
    expect(track.y + track.height).toBeCloseTo(panel.y + panel.height, 0);
    expect(panel.y + panel.height).toBeCloseTo(sample.height, 0);

    // The rail runs from the top inset to the role row, whose gap from the
    // bottom edge is max(bottom inset + 8px, top inset + 29px), 29px without
    // insets (owner decision 2026-12-06). Insets move the rail's centre by
    // half of what each end gains, in each of the <=360px and <=180px media
    // branches.
    await mount(page, { ...sample, insets: none });
    const baseline = (await page.locator('.bottom-nav').boundingBox())!;
    const bottomGain = Math.max(sample.insets.bottom + 8, sample.insets.top + 29) - 29;
    expect(nav.y + nav.height / 2 - (baseline.y + baseline.height / 2)).toBeCloseTo(
      (sample.insets.top - bottomGain) / 2,
      0,
    );
  });
}

async function changeLoadingAndMeasureClipping(page: Page, active: boolean, sample: ViewportCase) {
  return page.evaluate(
    async ({ active, insets }) => {
      const header = document.getElementById('main-header')!;
      const targets = [
        document.getElementById('app-logo')!,
        document.getElementById('header-loading-text')!,
      ];
      header.classList.toggle('loading', active);
      const crossings: string[] = [];
      let paintedSamples = 0;
      for (let frame = 0; frame < 180; frame += 1) {
        await new Promise<void>((resolveFrame) => requestAnimationFrame(() => resolveFrame()));
        for (const target of targets) {
          if (Number(getComputedStyle(target).opacity) === 0) continue;
          const rect = target.getBoundingClientRect();
          let top = Math.max(0, rect.top);
          let bottom = Math.min(innerHeight, rect.bottom);
          let left = Math.max(0, rect.left);
          let right = Math.min(innerWidth, rect.right);
          for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
            const style = getComputedStyle(ancestor);
            const clip = ancestor.getBoundingClientRect();
            if (/auto|scroll|hidden|clip/.test(style.overflowY)) {
              top = Math.max(top, clip.top);
              bottom = Math.min(bottom, clip.bottom);
            }
            if (/auto|scroll|hidden|clip/.test(style.overflowX)) {
              left = Math.max(left, clip.left);
              right = Math.min(right, clip.right);
            }
          }
          if (bottom <= top || right <= left) continue;
          paintedSamples += 1;
          if (
            top < insets.top - 1 ||
            left < insets.left - 1 ||
            bottom > innerHeight - insets.bottom + 1 ||
            right > innerWidth - insets.right + 1
          ) {
            crossings.push(`${target.id}: ${left},${top}..${right},${bottom}`);
          }
        }
        if (
          targets.every((target) =>
            target
              .getAnimations()
              .every((animation) => ['finished', 'idle'].includes(animation.playState)),
          )
        )
          break;
      }
      return { crossings, paintedSamples };
    },
    { active, insets: sample.insets },
  );
}

for (const sample of cases.filter((sample) =>
  [
    'compact iPad landscape',
    'short compact window',
    'phone portrait',
    'scaled desktop with asymmetric insets',
  ].includes(sample.name),
)) {
  test(`keeps account and list-dialog actions reachable (${sample.name})`, async ({ page }) => {
    await mount(page, sample);
    for (const id of [
      'account-dialog-overlay',
      'administrator-permissions-overlay',
      'language-dialog-overlay',
      'playlist-slots-overlay',
      'playlist-transfer-overlay',
    ]) {
      const overlay = page.locator(`#${id}`);
      await overlay.evaluate((root) => {
        root.classList.add('show');
        const title = root.querySelector('.dialog-title')!;
        if (!title.textContent?.trim()) title.textContent = 'Choose an option';
        const list = root.querySelector('.language-list');
        if (list) {
          list.innerHTML = Array.from(
            { length: 40 },
            (_, index) => `<button class="language-option">Option ${index + 1}</button>`,
          ).join('');
        }
        if (root.id === 'account-dialog-overlay') {
          root.querySelector<HTMLElement>('.account-dialog')!.dataset.accountView = 'login';
          root.querySelector('#account-dialog-message')!.textContent =
            'Sign in to manage your account.';
          root.querySelector('#account-google-label')!.textContent = 'Continue with Google';
          root.querySelector('#btn-account-login-close')!.textContent = 'Close';
          for (const selector of [
            '#account-dialog-login-actions',
            '#btn-account-google',
            '#btn-account-login-close',
            '#account-legal-links',
          ]) {
            root.querySelector<HTMLElement>(selector)!.hidden = false;
          }
        }
      });
      await page.waitForFunction(
        (id) =>
          document
            .getElementById(id)!
            .getAnimations({ subtree: true })
            .every(
              (animation) =>
                animation.effect?.getComputedTiming().iterations === Infinity ||
                ['finished', 'idle'].includes(animation.playState),
            ),
        id,
      );
      await assertSafe(overlay.locator('.dialog-title:visible').first(), sample);
      const actions = overlay.locator(
        '.dialog-actions button:visible, .account-dialog-login-actions button:visible, .account-google-button:visible',
      );
      expect(await actions.count()).toBeGreaterThan(0);
      for (const action of await actions.all()) await assertSafe(action, sample);
      await overlay.evaluate((root) => root.classList.remove('show'));
    }
  });
}

for (const sample of [cases[0]!, cases.find((sample) => sample.name === 'phone portrait')!]) {
  test(`preserves loading motion and returns to the same safe brand rail (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample, true);
    const logo = page.locator('#app-logo');
    const loader = page.locator('#header-loading-text');
    const before = (await logo.boundingBox())!;
    const idle = await loader.evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        translateY: new DOMMatrixReadOnly(style.transform).m42,
        opacity: Number(style.opacity),
        transitions: style.transitionDuration.split(',').map((duration) => duration.trim()),
      };
    });
    expect(idle.opacity).toBe(0);
    expect(idle.translateY * (sample.width >= 720 ? -1 : 1)).toBeGreaterThan(0);
    // Motion, fade, and the box that hides once the fade has ended.
    expect(idle.transitions).toEqual(['1s', '0.5s', '0.5s']);
    const entering = await changeLoadingAndMeasureClipping(page, true, sample);
    expect(entering.paintedSamples).toBeGreaterThan(0);
    expect(entering.crossings, 'entering content must be clipped before the unsafe strip').toEqual(
      [],
    );
    await page.waitForFunction(() => {
      const node = document.getElementById('header-loading-text')!;
      return (
        Number(getComputedStyle(node).opacity) === 1 &&
        node.getAnimations().every((animation) => animation.playState === 'finished')
      );
    });
    await assertSafe(page.locator('#header-loading-text .header-loading-text-content'), sample);
    expect(await logo.evaluate((node) => Number(getComputedStyle(node).opacity))).toBe(0);
    const leaving = await changeLoadingAndMeasureClipping(page, false, sample);
    expect(leaving.paintedSamples).toBeGreaterThan(0);
    expect(leaving.crossings, 'leaving content must be clipped before the unsafe strip').toEqual(
      [],
    );
    await page.waitForFunction(() => {
      const logo = document.getElementById('app-logo')!;
      const loader = document.getElementById('header-loading-text')!;
      return (
        Number(getComputedStyle(logo).opacity) === 1 &&
        Number(getComputedStyle(loader).opacity) === 0 &&
        [...logo.getAnimations(), ...loader.getAnimations()].every(
          (animation) => animation.playState === 'finished',
        )
      );
    });
    await assertSafe(logo, sample);
    const after = (await logo.boundingBox())!;
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.y).toBeCloseTo(before.y, 0);
  });
}

// The compact sidebar's status and wordmark cross on one rail, so the side
// coming in waits until the leaving side has mostly gone: the status 260 ms
// at a loader's start, the wordmark 110 ms at its end (owner request
// 2026-12-08). A swap that turns back while its side still shows, at least
// 10% opaque, waits for nothing (src/ui/toast.ts marks it; the real app's
// rows below), nor does one whose leaving side is under 10% as well, nor one
// under reduced motion, nor phones and wide headers, where both sides move
// the same way and their paths cross only after the leaving side has faded.
for (const { sample, waits } of [
  { sample: cases.find(({ name }) => name === 'phone landscape')!, waits: true },
  { sample: cases.find(({ name }) => name === 'compact iPad landscape')!, waits: true },
  { sample: cases.find(({ name }) => name === 'short compact window')!, waits: true },
  { sample: cases.find(({ name }) => name === 'phone portrait')!, waits: false },
  { sample: cases.find(({ name }) => name === 'wide iPad')!, waits: false },
  { sample: cases.find(({ name }) => name === 'short wide iPad')!, waits: false },
]) {
  test(`lets the header swap bring its side in once the other has gone (${sample.name})`, async ({
    page,
  }) => {
    const swap = (turned: boolean) =>
      page.evaluate((turned) => {
        const header = document.getElementById('main-header')!;
        const sides = (['header-loading-text', 'app-logo'] as const).map(
          (id) => [id, document.getElementById(id)!] as const,
        );
        header.classList.toggle('loader-swap-turned', turned);
        const delays = () =>
          Object.fromEntries(
            sides.map(([id, side]) => [
              id,
              side
                .getAnimations()
                .map((animation) => [
                  (animation as CSSTransition).transitionProperty,
                  Number(animation.effect!.getTiming().delay),
                  Number(animation.effect!.getTiming().duration),
                ])
                .sort(),
            ]),
          );
        const settle = () => {
          for (const [, side] of sides) {
            for (const animation of side.getAnimations()) animation.finish();
          }
        };
        header.classList.add('loading');
        const start = delays();
        settle();
        header.classList.remove('loading');
        const end = delays();
        settle();
        return { start, end };
      }, turned);
    const moving = (delay: number) => [
      ['opacity', delay, 500],
      ['transform', delay, 1000],
    ];
    // The status in both directions, and the leaving logo, also change
    // visibility, for as long as their fade.
    const hiding = (delay: number) => [...moving(delay), ['visibility', delay, 500]];

    await mount(page, sample, true);
    expect(await swap(false)).toEqual({
      start: { 'header-loading-text': hiding(waits ? 260 : 0), 'app-logo': hiding(0) },
      end: { 'header-loading-text': hiding(0), 'app-logo': moving(waits ? 110 : 0) },
    });
    expect(await swap(true)).toEqual({
      start: { 'header-loading-text': hiding(0), 'app-logo': hiding(0) },
      end: { 'header-loading-text': hiding(0), 'app-logo': moving(0) },
    });
    // mount() without motion emulates reduced motion, which cuts every
    // transition to 0.01 ms: a wait there would leave neither side shown.
    await mount(page, sample);
    const instant = [
      ['opacity', 0, 0.01],
      ['transform', 0, 0.01],
    ];
    const instantHiding = [...instant, ['visibility', 0, 0.01]];
    expect(await swap(false)).toEqual({
      start: { 'header-loading-text': instantHiding, 'app-logo': instantHiding },
      end: { 'header-loading-text': instantHiding, 'app-logo': instant },
    });
  });
}

// Whether a swap turns back is the runtime's decision (src/ui/toast.ts), from
// the opacity of both sides. From 10% the side it brings back still shows and
// comes back at once; under 10% it cannot be seen, so it waits as a settled
// side does while the side still leaving, which shows, goes first. When the
// side leaving is under 10% as well, nothing is left to wait for, and the
// side coming back starts at once. These rows run the real app, not the
// staged markup above: the host role without a room, as the WebKit role
// fixtures do (app-touch-policy.test.ts), so both lanes run them. The loader
// is the Standard operator upload status, which the toast module's own bus
// listener shows and hides.
async function openLandscapeSidebarApp(page: Page): Promise<void> {
  const sample = cases.find(({ name }) => name === 'phone landscape')!;
  await page.setViewportSize({ width: sample.width, height: sample.height });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await injectPeerServer(page);
  await useAnonymousAccountSession(page);
  await page.goto('/');
  await waitForBootstrapReady(page);
  await page.evaluate(() => {
    const runtime = window as typeof window & {
      __MUSIXQUARE_SET_STATE__: (path: string, value: unknown) => void;
      __MUSIXQUARE_BUS__: { emit(type: string, ...args: unknown[]): void };
    };
    runtime.__MUSIXQUARE_SET_STATE__('network.appRole', 'host');
    runtime.__MUSIXQUARE_SET_STATE__('setup.sessionStarted', true);
    document.getElementById('setup-overlay')?.classList.remove('active');
    document.body.classList.remove('overlay-open');
    runtime.__MUSIXQUARE_BUS__.emit('setup:app-entrance');
  });
  // The header's own entrance ends before a loader swaps on it, and no
  // other loader shows.
  await expect(page.locator('#main-header')).not.toHaveClass(/\bapp-entrance\b/);
  await expect(page.locator('#main-header')).not.toHaveClass(/\bloading\b/);
  await page.evaluate(() => document.fonts.ready);
}

interface SwapTurn {
  /** The opacity of the side brought back, read in the frame the swap turned. */
  shown: number;
  /** The opacity of the side sent away, read in that frame. */
  leaving: number;
  turned: boolean;
  loading: boolean;
  /**
   * Each side's transitions as [property, delay in ms]. Only the leaving side
   * changes visibility: the one brought back still shows, or shows at once.
   */
  status: [string, number][];
  wordmark: [string, number][];
  /** With `again`, the first turn, read as it came. */
  first?: SwapTurn;
}

/**
 * Turns a swap back while the side it brings back fades out under 9%: the
 * status after a loader ended, by showing a loader again (`show`), or the
 * wordmark after a loader started, by ending it (`hide`). Each animation
 * frame reads that side's opacity, and the frame that finds it under 9% and
 * still above 0 turns the swap in the same task. The 0.5 s fade stays there
 * for its last 180 ms, so only a frame late enough to miss all of that finds
 * the side gone and starts over.
 *
 * With `again`, that side then waits under 9% while the other one leaves in
 * turn, and the frame that finds the other one under 9% too swaps back once
 * more in the same task; the result is that second swap. The status waits
 * 260 ms, and the wordmark leaving from about 70% falls under 9% after about
 * 200 ms of it; the wordmark waits 110 ms, and the status leaving from about
 * 15% falls under 9% within a frame or two. Null if five tries missed it.
 */
function turnSwapBackUnderTenPercent(
  page: Page,
  turn: 'show' | 'hide',
  again = false,
): Promise<SwapTurn | null> {
  return page.evaluate(
    async ({ turn, again }) => {
      const bus = (
        window as unknown as {
          __MUSIXQUARE_BUS__: { emit(type: string, ...args: unknown[]): void };
        }
      ).__MUSIXQUARE_BUS__;
      const header = document.getElementById('main-header')!;
      const status = document.getElementById('header-loading-text')!;
      const wordmark = document.getElementById('app-logo')!;
      const coming = turn === 'show' ? status : wordmark;
      const going = turn === 'show' ? wordmark : status;
      let requests = 0;
      let open: string | null = null;
      const upload = (phase: 'waiting' | 'complete') => {
        if (phase === 'waiting') open = `turn-back-${(requests += 1)}`;
        bus.emit('standard-room:operator-file-uplink-progress', {
          direction: 'send',
          phase,
          requestId: open,
          sessionId: 'turn-back-session',
          fileName: 'clip.mp3',
          loaded: phase === 'complete' ? 100 : 0,
          total: 100,
          fileIndex: 0,
          fileCount: 2,
        });
        if (phase === 'complete') open = null;
      };
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const settle = async () => {
        do await frame();
        while (
          [status, wordmark].some((side) =>
            side.getAnimations().some((animation) => animation.playState === 'running'),
          )
        );
      };
      const transitions = (side: HTMLElement): [string, number][] =>
        side
          .getAnimations()
          .filter((animation) => 'transitionProperty' in animation)
          .map((animation): [string, number] => [
            (animation as CSSTransition).transitionProperty,
            Number(animation.effect!.getTiming().delay),
          ])
          .sort(([a], [b]) => a.localeCompare(b));
      const opacity = (side: HTMLElement) => Number(getComputedStyle(side).opacity);
      const read = (shown: number, leaving: number): SwapTurn => ({
        shown,
        leaving,
        turned: header.classList.contains('loader-swap-turned'),
        loading: header.classList.contains('loading'),
        status: transitions(status),
        wordmark: transitions(wordmark),
      });
      // Runs `step` once each animation frame until it returns a turn, or
      // null for a try that missed.
      const eachFrame = (step: () => SwapTurn | null | undefined) =>
        new Promise<SwapTurn | null>((resolve) => {
          const tick = () => {
            const result = step();
            if (result === undefined) requestAnimationFrame(tick);
            else resolve(result);
          };
          requestAnimationFrame(tick);
        });
      for (let attempt = 0; attempt < 5; attempt += 1) {
        if (open) upload('complete');
        await settle();
        upload('waiting');
        if (turn === 'show') {
          await settle();
          upload('complete');
        }
        const first = await eachFrame(() => {
          const shown = opacity(coming);
          if (shown === 0) return null;
          if (shown >= 0.09) return undefined;
          const leaving = opacity(going);
          upload(turn === 'show' ? 'waiting' : 'complete');
          return read(shown, leaving);
        });
        if (first && !again) return first;
        if (!first) continue;
        // The side just brought back waits under 9%, and the other one
        // leaves: swap back once more when it is under 9% too.
        const second = await eachFrame(() => {
          const waiting = opacity(coming);
          if (waiting >= 0.09) return null;
          const shown = opacity(going);
          if (shown >= 0.09) return undefined;
          upload(turn === 'show' ? 'complete' : 'waiting');
          return read(shown, waiting);
        });
        if (second) return { ...second, first };
      }
      return null;
    },
    { turn, again },
  );
}

test('lets a status under 10% opacity wait when a loader shows again (phone landscape)', async ({
  page,
}) => {
  await openLandscapeSidebarApp(page);
  const turn = await turnSwapBackUnderTenPercent(page, 'show');
  expect(turn, 'a frame finds the leaving status under 9% and above 0').not.toBeNull();
  expect(turn!.shown).toBeGreaterThan(0);
  expect(turn!.shown).toBeLessThan(0.09);
  expect(turn!.leaving, 'the wordmark, coming back, shows').toBeGreaterThanOrEqual(0.1);
  // Not a turned swap: the status waits its 260 ms under 10%, while the
  // wordmark, which shows, leaves at once.
  const { turned, loading, status, wordmark } = turn!;
  expect({ turned, loading, status, wordmark }).toEqual({
    turned: false,
    loading: true,
    status: [
      ['opacity', 260],
      ['transform', 260],
    ],
    wordmark: [
      ['opacity', 0],
      ['transform', 0],
      ['visibility', 0],
    ],
  });
});

test('lets a wordmark under 10% opacity wait when a loader ends (phone landscape)', async ({
  page,
}) => {
  await openLandscapeSidebarApp(page);
  const turn = await turnSwapBackUnderTenPercent(page, 'hide');
  expect(turn, 'a frame finds the leaving wordmark under 9% and above 0').not.toBeNull();
  expect(turn!.shown).toBeGreaterThan(0);
  expect(turn!.shown).toBeLessThan(0.09);
  expect(turn!.leaving, 'the status, coming in, shows').toBeGreaterThanOrEqual(0.1);
  // Not a turned swap: the wordmark waits its 110 ms under 10%, while the
  // status, which shows, leaves at once.
  const { turned, loading, status, wordmark } = turn!;
  expect({ turned, loading, status, wordmark }).toEqual({
    turned: false,
    loading: false,
    status: [
      ['opacity', 0],
      ['transform', 0],
      ['visibility', 0],
    ],
    wordmark: [
      ['opacity', 110],
      ['transform', 110],
    ],
  });
});

// Two short loaders in a row: the first ends while the wordmark fades out
// under 10%, so the wordmark waits, and the next shows inside that wait,
// once the status has faded under 10% as well. Nothing is left to wait for:
// waiting 260 ms more would leave the rail empty for all of it.
test('brings a status in at once when a loader shows again while the wordmark waits under 10% (phone landscape)', async ({
  page,
}) => {
  await openLandscapeSidebarApp(page);
  const turn = await turnSwapBackUnderTenPercent(page, 'hide', true);
  expect(turn, 'a frame finds both sides under 9% while the wordmark waits').not.toBeNull();
  // The first loader ended as the row above expects: the wordmark waits.
  expect(turn!.first).toMatchObject({ turned: false, loading: false });
  expect(turn!.first!.leaving).toBeGreaterThanOrEqual(0.1);
  expect(turn!.shown).toBeLessThan(0.09);
  expect(turn!.leaving).toBeLessThan(0.09);
  // A turned swap: the status comes in at once, and the wordmark, which only
  // falls from under 10%, leaves at once.
  const { turned, loading, status, wordmark } = turn!;
  expect({ turned, loading, status, wordmark }).toEqual({
    turned: true,
    loading: true,
    status: [
      ['opacity', 0],
      ['transform', 0],
    ],
    wordmark: [
      ['opacity', 0],
      ['transform', 0],
      ['visibility', 0],
    ],
  });
});

// The reverse: a loader shows again while the status fades out under 10%, so
// the status waits, and it ends inside that wait, once the wordmark has
// faded under 10% as well.
test('brings the wordmark back at once when a loader ends while the status waits under 10% (phone landscape)', async ({
  page,
}) => {
  await openLandscapeSidebarApp(page);
  const turn = await turnSwapBackUnderTenPercent(page, 'show', true);
  expect(turn, 'a frame finds both sides under 9% while the status waits').not.toBeNull();
  // The loader showed again as the first row above expects: the status waits.
  expect(turn!.first).toMatchObject({ turned: false, loading: true });
  expect(turn!.first!.leaving).toBeGreaterThanOrEqual(0.1);
  expect(turn!.shown).toBeLessThan(0.09);
  expect(turn!.leaving).toBeLessThan(0.09);
  // A turned swap: the wordmark comes back at once, and the status, which
  // only falls from under 10%, leaves at once.
  const { turned, loading, status, wordmark } = turn!;
  expect({ turned, loading, status, wordmark }).toEqual({
    turned: true,
    loading: false,
    status: [
      ['opacity', 0],
      ['transform', 0],
      ['visibility', 0],
    ],
    wordmark: [
      ['opacity', 0],
      ['transform', 0],
    ],
  });
});

// Header status lines (owner decisions 2026-12-06, owner request 2026-12-08).
// Every layout wraps a status that does not fit to a second 18px line, between
// words, and ends a longer one with an ellipsis on the second line. The lines
// sit in the middle of the status's rail: the compact sidebar's 155px rail of
// 54px (the wordmark's place) and the 60px header row of phones and wide
// headers. The sidebar keeps its wordmark down to the 180px sliver (the icon
// row starts at 360px), so the rail stays free; in that sliver the wordmark
// yields and the status yields with it (below).
const STATUS_SHORT = 'Receiving...';
const STATUS_WORDS = 'Waiting for preload: Artist Name - Song 1.mp3';
// ko share.remote.waiting: without keep-all it broke as "...있어" / "요...".
const STATUS_KOREAN = '원격 파일을 기다리고 있어요...';
const statusLineCases: { sample: ViewportCase; rail: number }[] = [
  { sample: cases.find(({ name }) => name === 'phone landscape')!, rail: 54 },
  { sample: cases.find(({ name }) => name === 'RTL phone landscape')!, rail: 54 },
  { sample: cases.find(({ name }) => name === 'short compact window')!, rail: 54 },
  {
    sample: {
      name: 'phone landscape under a browser toolbar',
      width: 844,
      height: 342,
      insets: phoneLandscape,
    },
    rail: 54,
  },
  { sample: cases.find(({ name }) => name === 'phone portrait')!, rail: 60 },
  {
    sample: {
      name: 'short phone portrait',
      width: 375,
      height: 667,
      insets: { top: 20, right: 0, bottom: 0, left: 0 },
    },
    rail: 60,
  },
  { sample: { name: 'narrow phone portrait', width: 360, height: 780, insets: none }, rail: 60 },
  { sample: cases.find(({ name }) => name === 'wide iPad')!, rail: 60 },
  { sample: cases.find(({ name }) => name === 'short wide iPad')!, rail: 60 },
];

for (const { sample, rail } of statusLineCases) {
  test(`keeps the header status on up to two lines in the middle of its rail (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample);
    await page.locator('#main-header').evaluate((header) => header.classList.add('loading'));
    await page.waitForFunction(() => {
      const style = getComputedStyle(document.getElementById('header-loading-text')!);
      return Number(style.opacity) === 1 && new DOMMatrixReadOnly(style.transform).m42 === 0;
    });
    const content = page.locator('#header-loading-text .header-loading-text-content');
    const measure = (text: string) =>
      content.evaluate((node, value) => {
        node.textContent = value;
        const box = node.getBoundingClientRect();
        const rail = node.parentElement!.getBoundingClientRect();
        return {
          height: box.height,
          top: box.top - rail.top,
          bottom: rail.bottom - box.bottom,
          clippedBelow: node.scrollHeight > node.clientHeight + 1,
          clippedAcross: node.scrollWidth > node.clientWidth + 1,
          whiteSpace: getComputedStyle(node).whiteSpace,
          // How far the first tab the layout shows sits below the status (the
          // wide layouts show no tab bar).
          clearOfNav: (() => {
            const tab = [...document.querySelectorAll('.bottom-nav .nav-item')].find(
              (item) => item.getClientRects().length > 0,
            );
            return tab ? tab.getBoundingClientRect().top - box.bottom : null;
          })(),
        };
      }, text);
    // Whole words, repeated until the status takes a second line (`lines` 2)
    // or a third one, which the clamp hides (`lines` 3).
    const wordsFilling = (words: string, lines: 2 | 3) =>
      content.evaluate(
        (node, { words, lines }) => {
          const parts = words.split(' ');
          let text = '';
          for (let index = 0; index < 400; index += 1) {
            text = `${text}${text ? ' ' : ''}${parts[index % parts.length]}`;
            node.textContent = text;
            const taller = node.getBoundingClientRect().height > 19;
            if (lines === 2 ? taller : node.scrollHeight > node.clientHeight + 1) return text;
          }
          throw new Error(`no ${lines} lines from "${words}"`);
        },
        { words, lines },
      );

    const short = await measure(STATUS_SHORT);
    expect(short.clippedBelow).toBe(false);
    expect(short.clippedAcross).toBe(false);
    expect(short.height, 'a short status takes one 18px line').toBeCloseTo(18, 0);
    expect(short.top, `one line sits in the middle of the ${rail}px rail`).toBeCloseTo(
      (rail - 18) / 2,
      0,
    );

    const twoText = await wordsFilling(STATUS_WORDS, 2);
    const two = await measure(twoText);
    expect(two.whiteSpace).toBe('normal');
    expect(two.height, 'two whole lines').toBeCloseTo(36, 0);
    expect(two.top, `two lines sit in the middle of the ${rail}px rail`).toBeCloseTo(
      (rail - 36) / 2,
      0,
    );
    expect(two.bottom).toBeCloseTo((rail - 36) / 2, 0);
    expect(two.clippedBelow, 'no third line hides below the second').toBe(false);
    expect(two.clippedAcross, 'words never break or run past the rail').toBe(false);
    expect(two.clearOfNav ?? 0, 'two lines stay clear of the first tab').toBeGreaterThanOrEqual(0);

    const long = await measure(await wordsFilling(STATUS_WORDS, 3));
    expect(long.height, 'a longer status stops at two lines').toBeCloseTo(36, 0);
    expect(long.clippedBelow, 'the rest of a longer status is clamped').toBe(true);

    // The line motion lays a copy of the status box over it (addStatusGhost in
    // src/ui/toast.ts): the copy takes the box's own rules, so its lines fall
    // exactly on the status's, in the sidebar's rail and the full-height
    // header box alike.
    const ghostOffset = await content.evaluate((node, value) => {
      node.textContent = value;
      const box = node.parentElement!;
      const copy = box.cloneNode(false) as HTMLElement;
      copy.removeAttribute('id');
      copy.setAttribute('aria-hidden', 'true');
      copy.classList.add('header-loading-text-ghost');
      const text = document.createElement('span');
      text.className = 'header-loading-text-content';
      text.textContent = value;
      copy.append(text);
      box.after(copy);
      const status = node.getBoundingClientRect();
      const ghost = text.getBoundingClientRect();
      copy.remove();
      return [
        ghost.left - status.left,
        ghost.top - status.top,
        ghost.width - status.width,
        ghost.height - status.height,
      ];
    }, twoText);
    expect(ghostOffset).toEqual([0, 0, 0, 0]);

    // A status that ends in a count and would be cut keeps the count whole
    // at the end of its second line (the count layout of src/ui/toast.ts,
    // owner decision 2026-12-08). A visually hidden copy of the whole status
    // is its only text, so a reader gets it once; the count and the words
    // draw from their data. The words wrap around room for the count at the
    // end of the second line, so the first line keeps its full width, and
    // end where that line ends, in the ellipsis src/ui/toast.ts writes there,
    // before the count.
    const counted = await content.evaluate(
      (node, value) => {
        const match = /^(.*?)(\s*)(\p{Nd}+\/\p{Nd}+)$/su.exec(value)!;
        const whole = match[1]!;
        const count = `${match[2]}${match[3]}`;
        // Where a text breaks its first line.
        const firstBreak = (text: Text) => {
          const range = document.createRange();
          let firstTop: number | null = null;
          for (let index = 0; index < text.data.length; index += 1) {
            range.setStart(text, index);
            range.setEnd(text, index + 1);
            const rect = range.getBoundingClientRect();
            if (rect.width === 0) continue;
            if (firstTop === null) firstTop = rect.top;
            else if (rect.top > firstTop + 9) return index;
          }
          return -1;
        };
        node.textContent = value;
        const plainBreak = firstBreak(node.firstChild as Text);

        // The count layout, as src/ui/toast.ts writes it.
        const reader = document.createElement('span');
        reader.className = 'sr-only';
        reader.textContent = value;
        const drawn = document.createElement('span');
        drawn.className = 'header-loading-text-count';
        drawn.setAttribute('aria-hidden', 'true');
        drawn.dataset.count = count;
        const words = document.createElement('span');
        words.className = 'header-loading-text-words';
        words.setAttribute('aria-hidden', 'true');
        const room = document.createElement('span');
        room.className = 'header-loading-text-room';
        room.dataset.count = count;
        words.append(room);
        node.setAttribute('data-status-count', '');
        node.replaceChildren(reader, drawn, words);

        // The words it shows, as src/ui/toast.ts picks them, laid out here as
        // text to measure: up to where their second line ends, then the
        // ellipsis, a character at a time shorter until they stay within two
        // lines' height.
        const lineHeight = Number.parseFloat(getComputedStyle(node).lineHeight);
        const text = document.createTextNode(whole);
        words.append(text);
        const range = document.createRange();
        range.setStart(text, 0);
        range.setEnd(text, 1);
        const firstBottom = range.getBoundingClientRect().bottom;
        let low = 1;
        let high = whole.length;
        while (low < high) {
          const middle = Math.ceil((low + high) / 2);
          range.setEnd(text, middle);
          if (range.getBoundingClientRect().bottom - firstBottom < lineHeight * 1.5) low = middle;
          else high = middle - 1;
        }
        let head = whole.slice(0, low).trimEnd();
        text.data = `${head}…`;
        while (head !== '' && node.scrollHeight > 2 * lineHeight + 1) {
          head = head.slice(0, -1).trimEnd();
          text.data = `${head}…`;
        }

        const box = node.getBoundingClientRect();
        const rail = node.parentElement!.getBoundingClientRect();
        const visible = {
          left: Math.max(box.left, rail.left),
          right: Math.min(box.right, rail.right),
          top: Math.max(box.top, rail.top),
          bottom: Math.min(box.bottom, rail.bottom),
        };
        const inside = (rect: DOMRect) =>
          rect.width > 0 &&
          rect.left >= visible.left - 0.5 &&
          rect.right <= visible.right + 0.5 &&
          rect.top >= visible.top - 0.5 &&
          rect.bottom <= visible.bottom + 0.5;
        const countBox = drawn.getBoundingClientRect();
        range.selectNodeContents(text);
        const wordBoxes = [...range.getClientRects()].filter((rect) => rect.width > 0);
        // The count as it would sit inline, for its width.
        const probe = document.createElement('span');
        probe.style.whiteSpace = 'pre';
        probe.textContent = count;
        node.parentElement!.append(probe);
        const countWidth = probe.getBoundingClientRect().width;
        probe.remove();
        // Where the layout puts the status, its words and its count.
        const geometry = () => [
          node.scrollHeight,
          ...[node, words, drawn].flatMap((part) => {
            const rect = part.getBoundingClientRect();
            return [rect.left, rect.top, rect.width, rect.height].map((edge) =>
              Math.round(edge * 100),
            );
          }),
        ];
        const asText = geometry();
        const result = {
          height: box.height,
          top: box.top - rail.top,
          wordsCut: head !== '' && head.length < whole.length && whole.startsWith(head),
          clippedBelow: node.scrollHeight > node.clientHeight + 1,
          firstLineKept: firstBreak(text) === plainBreak && plainBreak > 0,
          countInside: inside(countBox),
          countWidth: countBox.width - countWidth,
          countAtEnd:
            getComputedStyle(document.documentElement).direction === 'rtl'
              ? countBox.left - box.left
              : box.right - countBox.right,
          countAtBottom: box.bottom - countBox.bottom,
          wordsShown: wordBoxes.length > 0 && wordBoxes.every(inside),
          wordsClearOfCount: wordBoxes.every(
            (rect) =>
              rect.right <= countBox.left + 0.5 ||
              rect.left >= countBox.right - 0.5 ||
              rect.bottom <= countBox.top + 0.5,
          ),
          readerHidden: reader.getBoundingClientRect().width <= 1,
          // The layout draws the words from data-words where the text sat.
          drawnAsText: (() => {
            words.dataset.words = text.data;
            text.remove();
            return geometry().every((value, index) => value === asText[index]);
          })(),
        };
        node.removeAttribute('data-status-count');
        node.textContent = value;
        return result;
      },
      `${await wordsFilling(STATUS_WORDS, 3)} 12/120`,
    );
    expect(counted.height, 'a cut status with a count keeps two lines').toBeCloseTo(36, 0);
    expect(counted.top, `in the middle of the ${rail}px rail`).toBeCloseTo((rail - 36) / 2, 0);
    expect(counted.wordsCut, 'its words are cut').toBe(true);
    expect(counted.clippedBelow, 'and end in the ellipsis: nothing hides below').toBe(false);
    expect(counted.firstLineKept, 'the first line keeps its full width').toBe(true);
    expect(counted.countInside, 'the whole count shows').toBe(true);
    expect(counted.countWidth, 'the count shows with the space before it').toBeCloseTo(0, 0);
    expect(counted.countAtEnd, 'the count ends the line').toBeCloseTo(0, 0);
    expect(counted.countAtBottom, 'on the second line').toBeCloseTo(0, 0);
    expect(counted.wordsShown).toBe(true);
    expect(counted.wordsClearOfCount, 'the words end before the count').toBe(true);
    expect(counted.readerHidden, 'the count shows once').toBe(true);
    expect(counted.drawnAsText, 'the words drawn from their data lay out as text').toBe(true);

    if (sample.direction !== 'rtl') {
      // Korean may break between any two syllables; the wrapped status keeps
      // its words whole and breaks at a space. The Korean face loads once
      // Korean text shows, before the words are counted.
      await content.evaluate(async (node, value) => {
        document.documentElement.lang = 'ko';
        node.textContent = value;
        node.getBoundingClientRect();
        await document.fonts.ready;
      }, STATUS_KOREAN);
      const koreanText = await wordsFilling(STATUS_KOREAN, 2);
      const korean = await content.evaluate((node, value) => {
        node.textContent = value;
        const text = node.firstChild as Text;
        const range = document.createRange();
        let firstTop: number | null = null;
        let breakAt = -1;
        for (let index = 0; index < value.length; index += 1) {
          range.setStart(text, index);
          range.setEnd(text, index + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width === 0) continue;
          if (firstTop === null) firstTop = rect.top;
          else if (rect.top > firstTop + 9) {
            breakAt = index;
            break;
          }
        }
        return { height: node.getBoundingClientRect().height, before: value.slice(0, breakAt) };
      }, koreanText);
      expect(korean.height, 'two whole lines').toBeCloseTo(36, 0);
      expect(korean.before, `the second line starts after "${korean.before}"`).toMatch(/ $/u);
    }
  });
}

// Where the 180px sliver hides the wordmark, the status it would replace is
// hidden too; the header fill still shows progress (owner decision 2026-12-06).
test('hides the header status with the wordmark in the landscape sliver', async ({ page }) => {
  const shown = async (height: number) => {
    await mount(page, { name: 'landscape sliver', width: 750, height, insets: none });
    await page.locator('#main-header').evaluate((header) => header.classList.add('loading'));
    return page.evaluate(() => ({
      wordmark: getComputedStyle(document.getElementById('app-logo')!).display !== 'none',
      status: getComputedStyle(document.getElementById('header-loading-text')!).display !== 'none',
    }));
  };
  expect(await shown(181)).toEqual({ wordmark: true, status: true });
  expect(await shown(180)).toEqual({ wordmark: false, status: false });
});

// The compact sidebar's role row sits as far above the screen's bottom edge
// as the wordmark sits below its top edge, and stays 8px above a bottom safe
// area such as the iPhone's home indicator (owner decision 2026-12-06).
const compactSidebar = ({ width, height }: ViewportCase) =>
  (width >= 720 && width < 1280) || (width >= 1280 && height < 720);
for (const sample of [
  ...cases.filter((entry) => compactSidebar(entry) && entry.height > 180),
  {
    name: 'phone landscape under a browser toolbar',
    width: 844,
    height: 342,
    insets: phoneLandscape,
  },
]) {
  test(`keeps the role row as far from the bottom edge as the wordmark from the top (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample);
    const gaps = await page.evaluate(() => {
      const wordmark = document.getElementById('header-standard-wordmark')!.getBoundingClientRect();
      const badge = document.getElementById('role-badge')!.getBoundingClientRect();
      return { top: wordmark.top, bottom: innerHeight - badge.bottom };
    });
    expect(gaps.top, 'wordmark below the top edge').toBeCloseTo(sample.insets.top + 29, 0);
    expect(gaps.bottom, 'role row above the bottom edge').toBeCloseTo(
      Math.max(sample.insets.bottom + 8, sample.insets.top + 29),
      0,
    );
  });
}

// While a loader shows, the header's progress bar for screen readers
// (src/ui/toast.ts) is an empty element over the fill's full extent. The fill
// is scaled with the value and the bar never is: NVDA follows a bar by its
// box, and an empty box is offscreen to it. The bar paints nothing in any
// palette, takes no pointer and stays below the header's controls, so a tap
// or touch exploration over them lands on them. Taking no pointer also keeps
// it out of Chromium's accessibility hit test, so touch exploration over the
// header's empty space finds the header, not the bar.
const progressBarCases: ViewportCase[] = [
  ...cases,
  {
    name: 'phone landscape under a browser toolbar',
    width: 844,
    height: 342,
    insets: phoneLandscape,
  },
  { name: 'landscape sliver', width: 750, height: 180, insets: none },
];

interface ControlHit {
  control: string;
  /** What a hit at the control's centre finds while the bar takes no pointer, as it does. */
  hit: string;
  /** The same hit if the bar took pointers, as a hit test that ignores pointer-events would. */
  hitWithBar: string;
}

/** Hits at the centre of each header control that shows. */
async function headerControlHits(page: Page): Promise<ControlHit[]> {
  return page.evaluate(() => {
    const bar = document.getElementById('header-progress')!;
    const describe = (node: Element | null) =>
      node ? `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}` : 'none';
    const hits: ControlHit[] = [];
    for (const id of ['app-logo', 'role-badge', 'btn-help-compact']) {
      const control = document.getElementById(id)!;
      const style = getComputedStyle(control);
      if (control.getClientRects().length === 0 || Number(style.opacity) === 0) continue;
      const rect = control.getBoundingClientRect();
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      const hit = document.elementFromPoint(x, y);
      bar.style.pointerEvents = 'auto';
      const hitWithBar = document.elementFromPoint(x, y);
      bar.style.removeProperty('pointer-events');
      if (bar.getAttribute('style') === '') bar.removeAttribute('style');
      hits.push({
        control: id,
        hit: hit && control.contains(hit) ? `#${id}` : describe(hit),
        hitWithBar: hitWithBar && control.contains(hitWithBar) ? `#${id}` : describe(hitWithBar),
      });
    }
    return hits;
  });
}

for (const sample of progressBarCases) {
  test(`keeps the header progress bar on the fill's full extent, unscaled and below the controls (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample);
    expect(await page.locator('#header-progress').count(), 'the progress bar element').toBe(1);

    const idleHits = await headerControlHits(page);
    expect(idleHits.map(({ control }) => control)).toContain('role-badge');
    for (const { control, hit, hitWithBar } of idleHits) {
      expect(hit, `${control} takes its own tap`).toBe(`#${control}`);
      expect(hitWithBar, `${control} stays above the bar`).toBe(`#${control}`);
    }

    // The loading header, with the semantics src/ui/toast.ts gives the bar.
    await page.evaluate(() => {
      document.getElementById('main-header')!.classList.add('loading');
      const bar = document.getElementById('header-progress')!;
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-labelledby', 'header-loading-text');
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', '100');
      bar.setAttribute('aria-valuenow', '60');
    });
    await page.waitForFunction(() =>
      document.getAnimations().every((animation) => animation.playState !== 'running'),
    );
    // Named by the status, even where the landscape sliver hides it.
    await expect(page.getByRole('progressbar', { name: 'Loading...', exact: true })).toHaveCount(1);
    const loadingHits = await headerControlHits(page);
    expect(loadingHits.map(({ control }) => control)).toContain('role-badge');
    for (const { control, hit, hitWithBar } of loadingHits) {
      expect(hit, `${control} takes its own tap while loading`).toBe(`#${control}`);
      expect(hitWithBar, `${control} stays above the bar while loading`).toBe(`#${control}`);
    }

    const geometry = await page.evaluate(() => {
      const fill = document.getElementById('header-progress-bg')!;
      const bar = document.getElementById('header-progress')!;
      const box = (element: Element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      fill.style.transform = 'scaleX(1)';
      const fullExtent = box(fill);
      const barAt = [0, 0.6, 1].map((scale) => {
        fill.style.transform = `scaleX(${scale})`;
        return box(bar);
      });
      fill.style.transform = 'scaleX(0.6)';
      const style = getComputedStyle(bar);
      return {
        fullExtent,
        barAt,
        transform: style.transform,
        inlineStyle: bar.getAttribute('style'),
        pointerEvents: style.pointerEvents,
      };
    });
    expect(geometry.fullExtent.width).toBeGreaterThan(0);
    expect(geometry.fullExtent.height).toBeGreaterThan(0);
    for (const barBox of geometry.barAt) {
      expect(barBox).toEqual(geometry.barAt[0]);
    }
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(geometry.barAt[0]![key] - geometry.fullExtent[key]), key).toBeLessThan(0.5);
    }
    expect(geometry.transform).toBe('none');
    expect(geometry.inlineStyle).toBeNull();
    expect(geometry.pointerEvents).toBe('none');

    // The bar changes no pixel of the loading header. The fill is its own
    // compositing layer, so the bar is painted before it: an empty box
    // painted over it got a layer of its own, the controls painted after it
    // joined that layer, and the account pill's edge and text shifted by a
    // colour level or two.
    const header = page.locator('#main-header');
    const withBar = await header.screenshot({ animations: 'disabled' });
    await page.evaluate(() => {
      document.getElementById('header-progress')!.style.display = 'none';
    });
    const withoutBar = await header.screenshot({ animations: 'disabled' });
    await page.evaluate(() => {
      document.getElementById('header-progress')!.removeAttribute('style');
    });
    expect(withBar.equals(withoutBar), 'the loading header with and without the bar').toBe(true);

    // Nothing painted in either theme, with more contrast or forced colors.
    for (const theme of ['light', 'dark']) {
      for (const palette of [
        { contrast: 'no-preference', forcedColors: 'none' },
        { contrast: 'more', forcedColors: 'none' },
        { contrast: 'no-preference', forcedColors: 'active' },
      ] as const) {
        await page.emulateMedia(palette);
        // Chromium restyles for an emulated media change at its next frame.
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            }),
        );
        expect(
          await page.evaluate(() => ({
            contrast: matchMedia('(prefers-contrast: more)').matches ? 'more' : 'no-preference',
            forcedColors: matchMedia('(forced-colors: active)').matches ? 'active' : 'none',
          })),
        ).toEqual(palette);
        const painted = await page.evaluate((mode) => {
          document.documentElement.dataset.theme = mode;
          const bar = document.getElementById('header-progress')!;
          const style = getComputedStyle(bar);
          const alpha = (color: string) => {
            if (color === 'transparent') return 0;
            const parts =
              color
                .match(/\(([^)]*)\)/)?.[1]
                ?.split(/[\s,/]+/)
                .filter(Boolean) ?? [];
            return parts.length > 3 ? Number.parseFloat(parts[3]!) : 1;
          };
          const marks: string[] = [];
          if (alpha(style.backgroundColor) !== 0) {
            marks.push(`background-color ${style.backgroundColor}`);
          }
          if (style.backgroundImage !== 'none') {
            marks.push(`background-image ${style.backgroundImage}`);
          }
          for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
            const width = style[`border${side}Width`];
            if (Number.parseFloat(width) !== 0) marks.push(`border-${side} ${width}`);
          }
          if (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) !== 0) {
            marks.push(`outline ${style.outlineStyle} ${style.outlineWidth}`);
          }
          if (style.boxShadow !== 'none') marks.push(`box-shadow ${style.boxShadow}`);
          for (const pseudo of ['::before', '::after']) {
            const content = getComputedStyle(bar, pseudo).content;
            if (content !== 'none' && content !== 'normal') marks.push(`${pseudo} ${content}`);
          }
          return marks;
        }, theme);
        expect(painted, `${theme} ${palette.contrast} ${palette.forcedColors}`).toEqual([]);
      }
    }
  });
}

// Owner decision (2026-12-08): with more contrast, from the app's setting or
// the OS preference, and in forced colors, the header fill keeps its faint
// wash and adds a solid 4px bar that grows with it. The bar runs along the
// header's bottom edge in the portrait and desktop headers, below the status;
// the compact sidebar runs it just under the 54px status rail, between the
// status and the navigation, and the sliver, whose icon row takes the rail's
// place, at the rail's top. The default palettes keep the plain wash and draw
// no bar. In every palette the wash is the fill's ::before and the fill itself
// is opaque while loading, so a palette change never fades the fill.
// src/ui/__tests__/header-progress-contrast.test.ts pins the rules; this
// reads what the lowered production cascade paints.
type FillBarPlace = 'bottom edge' | 'under the status rail' | 'top of the rail';
const fillBarCases: Array<ViewportCase & { bar: FillBarPlace }> = [
  {
    name: 'phone portrait',
    width: 390,
    height: 844,
    insets: { top: 47, right: 0, bottom: 34, left: 0 },
    bar: 'bottom edge',
  },
  { name: 'wide iPad', width: 1366, height: 1024, insets: ipad, bar: 'bottom edge' },
  { name: 'short wide iPad', width: 1366, height: 768, insets: ipad, bar: 'bottom edge' },
  {
    name: 'compact iPad portrait',
    width: 768,
    height: 1024,
    insets: ipad,
    bar: 'under the status rail',
  },
  {
    name: 'phone landscape',
    width: 844,
    height: 390,
    insets: phoneLandscape,
    bar: 'under the status rail',
  },
  {
    name: 'RTL phone landscape',
    width: 844,
    height: 390,
    insets: phoneLandscape,
    direction: 'rtl',
    bar: 'under the status rail',
  },
  {
    name: 'phone landscape under a browser toolbar',
    width: 844,
    height: 342,
    insets: phoneLandscape,
    bar: 'under the status rail',
  },
  { name: 'landscape sliver', width: 750, height: 180, insets: none, bar: 'top of the rail' },
  // The navigation is centred in the sidebar, so a short window raises its
  // first tab towards the place under the rail; where it would start no more
  // than 8px below the bar, the bar runs at the rail's top instead. The
  // labelled tabs reach it just above the icon row's 360px step, the icon
  // row just above the sliver, and a top safe area widens both bands.
  {
    name: 'phone landscape with short labelled tabs',
    width: 844,
    height: 362,
    insets: phoneLandscape,
    bar: 'top of the rail',
  },
  {
    name: 'short window with the icon row',
    width: 844,
    height: 184,
    insets: none,
    bar: 'top of the rail',
  },
  { name: 'short compact window', width: 1024, height: 400, insets: ipad, bar: 'top of the rail' },
];

const fillBarPalettes = [
  { name: 'default', contrast: 'no-preference', forcedColors: 'none', setting: null, bar: null },
  {
    name: 'app more contrast',
    contrast: 'no-preference',
    forcedColors: 'none',
    setting: 'more',
    bar: 'primary',
  },
  {
    name: 'OS more contrast',
    contrast: 'more',
    forcedColors: 'none',
    setting: null,
    bar: 'primary',
  },
  {
    name: 'app contrast off under the OS preference',
    contrast: 'more',
    forcedColors: 'none',
    setting: 'normal',
    bar: null,
  },
  {
    name: 'forced colors',
    contrast: 'no-preference',
    forcedColors: 'active',
    setting: null,
    bar: 'Highlight',
  },
  {
    name: 'forced colors with more contrast',
    contrast: 'more',
    forcedColors: 'active',
    setting: null,
    bar: 'Highlight',
  },
] as const;

interface FillBarReading {
  /** Where the fill and the header paint, in CSS px from the header's left edge. */
  fill: { left: number; right: number };
  headerWidth: number;
  headerHeight: number;
  /** The pixels the fill's bar paints, or null where it paints none. */
  bar: { top: number; bottom: number; left: number; right: number } | null;
  /** The bar's middle pixel and the colours it may be. */
  barPixel: number[] | null;
  barColor: string;
  barOpacity: number;
  primaryColor: string;
  highlightColor: string;
  barBackdrop: number[] | null;
  /** A pixel of the wash beside the bar, and what the wash is made of. */
  washPixel: number[];
  headerColor: number[];
  /** Whether the fill's ::before, the wash, has content. */
  washDrawn: boolean;
  washColor: number[];
  washOpacity: number;
  fillOpacity: number;
  /** The navigation tabs that show, in the same CSS px as the bar. */
  tabs: { id: string; top: number; bottom: number; left: number; right: number }[];
}

/**
 * Reads the bar the way readInkBox() reads ink: the header with the fill's
 * ::after and without it, and the pixels that change between the two.
 */
async function readFillBar(page: Page): Promise<FillBarReading> {
  const box = (await page.locator('#main-header').boundingBox())!;
  const clip = {
    x: Math.floor(box.x),
    y: Math.floor(box.y),
    width: Math.ceil(box.x + box.width) - Math.floor(box.x),
    height: Math.ceil(box.y + box.height) - Math.floor(box.y),
  };
  const shown = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
  await page.evaluate(() => {
    const hide = document.createElement('style');
    hide.id = 'fill-bar-hidden';
    hide.textContent = '#header-progress-bg::after { visibility: hidden !important; }';
    document.head.append(hide);
  });
  const hidden = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
  await page.evaluate(() => document.getElementById('fill-bar-hidden')!.remove());
  return page.evaluate(
    async ({ shownPng, hiddenPng, clip }) => {
      const decode = async (base64: string): Promise<ImageData> => {
        const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), {
          colorSpaceConversion: 'none',
          premultiplyAlpha: 'none',
        });
        // A document canvas: Playwright's WebKit on Windows has no
        // OffscreenCanvas, and this one decodes the same exact pixels.
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height);
      };
      const [withBar, withoutBar] = await Promise.all([decode(shownPng), decode(hiddenPng)]);
      const { width, height } = withBar;
      const scale = width / clip.width;
      const pixel = (x: number, y: number, image = withBar): number[] => {
        const offset = (Math.floor(y * scale) * width + Math.floor(x * scale)) * 4;
        return [...image.data.slice(offset, offset + 3)];
      };
      let strongest = 0;
      const change = new Float32Array(width * height);
      for (let index = 0; index < width * height; index += 1) {
        const offset = index * 4;
        change[index] = Math.max(
          Math.abs(withBar.data[offset]! - withoutBar.data[offset]!),
          Math.abs(withBar.data[offset + 1]! - withoutBar.data[offset + 1]!),
          Math.abs(withBar.data[offset + 2]! - withoutBar.data[offset + 2]!),
        );
        strongest = Math.max(strongest, change[index]!);
      }
      let bar: { top: number; bottom: number; left: number; right: number } | null = null;
      if (strongest > 0) {
        let top = Infinity;
        let bottom = -Infinity;
        let left = Infinity;
        let right = -Infinity;
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            if (change[y * width + x]! < strongest / 2) continue;
            top = Math.min(top, y);
            bottom = Math.max(bottom, y + 1);
            left = Math.min(left, x);
            right = Math.max(right, x + 1);
          }
        }
        bar = {
          top: top / scale,
          bottom: bottom / scale,
          left: left / scale,
          right: right / scale,
        };
      }
      const rgb = (color: string): number[] =>
        (color.match(/[\d.]+/gu) ?? []).slice(0, 3).map((channel) => Math.round(Number(channel)));
      const resolved = (value: string): string => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = value;
        document.body.append(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      };
      const header = document.getElementById('main-header')!;
      const headerBox = header.getBoundingClientRect();
      const fill = document.getElementById('header-progress-bg')!;
      const fillBox = fill.getBoundingClientRect();
      const before = getComputedStyle(fill, '::before');
      const after = getComputedStyle(fill, '::after');
      const fillOpacity = Number(getComputedStyle(fill).opacity);
      const fillLeft = fillBox.left - clip.x;
      // The wash 2px beside the bar, 4px inside the fill's first end, where
      // no text or control paints.
      const washY = bar ? (bar.top >= 6 ? bar.top - 2 : bar.bottom + 2) : headerBox.height - 2;
      return {
        fill: { left: fillLeft, right: fillBox.right - clip.x },
        headerWidth: headerBox.right - clip.x,
        headerHeight: headerBox.bottom - clip.y,
        bar,
        barPixel: bar ? pixel((bar.left + bar.right) / 2, (bar.top + bar.bottom) / 2) : null,
        barBackdrop: bar
          ? pixel((bar.left + bar.right) / 2, (bar.top + bar.bottom) / 2, withoutBar)
          : null,
        barColor: after.backgroundColor,
        barOpacity: Number(after.opacity),
        primaryColor: resolved('var(--primary)'),
        highlightColor: resolved('Highlight'),
        washPixel: pixel(fillLeft + 4, washY),
        headerColor: rgb(getComputedStyle(header).backgroundColor),
        washDrawn: before.content !== 'none' && before.content !== 'normal',
        washColor: rgb(before.backgroundColor),
        washOpacity: Number(before.opacity) * fillOpacity,
        fillOpacity,
        tabs: [...document.querySelectorAll<HTMLElement>('.bottom-nav .nav-item')]
          .filter(
            (tab) =>
              tab.getClientRects().length > 0 && getComputedStyle(tab).visibility !== 'hidden',
          )
          .map((tab) => {
            const rect = tab.getBoundingClientRect();
            return {
              id: tab.id,
              top: rect.top - clip.y,
              bottom: rect.bottom - clip.y,
              left: rect.left - clip.x,
              right: rect.right - clip.x,
            };
          }),
      };
    },
    { shownPng: shown.toString('base64'), hiddenPng: hidden.toString('base64'), clip },
  );
}

for (const sample of fillBarCases) {
  test(`draws the header fill's solid bar with more contrast and forced colors only (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample);
    // A loader at 60 percent, as src/ui/toast.ts paints it.
    await page.evaluate(() => {
      document.getElementById('main-header')!.classList.add('loading');
      document.getElementById('header-progress-bg')!.style.transform = 'scaleX(0.6)';
    });
    for (const theme of ['light', 'dark'] as const) {
      for (const palette of fillBarPalettes) {
        await page.emulateMedia({ contrast: palette.contrast, forcedColors: palette.forcedColors });
        await page.evaluate(
          ({ mode, setting }) => {
            const root = document.documentElement;
            root.dataset.theme = mode;
            if (setting) root.dataset.contrast = setting;
            else delete root.dataset.contrast;
          },
          { mode: theme, setting: palette.setting },
        );
        // Chromium restyles for an emulated media change at its next frame,
        // and the palette's colours and the fill's opacity then transition.
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            }),
        );
        await page.waitForFunction(() =>
          document.getAnimations().every((animation) => animation.playState !== 'running'),
        );
        const label = `${sample.name}, ${theme}, ${palette.name}`;
        const reading = await readFillBar(page);

        // The fill paints at 60 percent from its reading edge.
        const fillWidth = reading.fill.right - reading.fill.left;
        expect(fillWidth, `${label}: fill width`).toBeGreaterThan(0);
        if (sample.direction === 'rtl') {
          expect(reading.fill.right, `${label}: from the right`).toBeCloseTo(
            reading.headerWidth,
            0,
          );
        } else {
          expect(reading.fill.left, `${label}: from the left`).toBeCloseTo(0, 0);
        }

        // While loading the fill itself is opaque in every palette, so a
        // palette change never fades it and the bar, where one paints, is
        // solid. Its ::before draws the faint wash in every palette, at 0.15.
        expect(reading.fillOpacity, `${label}: fill opacity`).toBe(1);
        expect(reading.washDrawn, `${label}: the wash is the fill's ::before`).toBe(true);
        expect(reading.washOpacity, `${label}: wash opacity`).toBeCloseTo(0.15, 5);
        const wash = reading.washColor.map((channel, index) =>
          Math.round(channel * 0.15 + reading.headerColor[index]! * 0.85),
        );
        reading.washPixel.forEach((channel, index) => {
          expect(Math.abs(channel - wash[index]!), `${label}: wash pixel`).toBeLessThanOrEqual(2);
        });

        if (palette.bar === null) {
          expect(reading.bar, `${label}: no bar`).toBeNull();
          continue;
        }
        expect(reading.bar, `${label}: the bar paints`).not.toBeNull();
        const bar = reading.bar!;
        expect(bar.bottom - bar.top, `${label}: bar height`).toBeCloseTo(4, 0);
        // As wide as the fill is scaled, from the same edge: a fractional
        // end paints a partly covered pixel.
        expect(Math.abs(bar.left - reading.fill.left), `${label}: bar start`).toBeLessThanOrEqual(
          1,
        );
        expect(Math.abs(bar.right - reading.fill.right), `${label}: bar end`).toBeLessThanOrEqual(
          1,
        );
        const top = {
          'bottom edge': reading.headerHeight - 4,
          'under the status rail': sample.insets.top + 64,
          'top of the rail': sample.insets.top,
        }[sample.bar];
        expect(bar.top, `${label}: bar top`).toBeCloseTo(top, 0);
        // Every navigation tab across the bar's width starts or ends at
        // least 8px from it, beyond a focus ring (4px out from a tab, 5px in
        // forced colors) and the tabs' forced-colors outline.
        for (const tab of reading.tabs) {
          if (tab.right <= bar.left || tab.left >= bar.right) continue;
          expect(
            Math.max(tab.top - bar.bottom, bar.top - tab.bottom),
            `${label}: #${tab.id} clear of the bar`,
          ).toBeGreaterThanOrEqual(8);
        }
        // Highlight itself can be translucent. Compare the whole system
        // colour, then composite it over the same pixel without the bar.
        // The app must not introduce any additional transparency.
        const color = palette.bar === 'primary' ? reading.primaryColor : reading.highlightColor;
        expect(reading.barColor, `${label}: bar colour`).toBe(color);
        expect(reading.barOpacity, `${label}: bar opacity`).toBe(1);
        const channels = (color.match(/[\d.]+/gu) ?? []).map(Number);
        const alpha = channels[3] ?? 1;
        reading.barPixel!.forEach((channel, index) => {
          const backdrop = reading.barBackdrop![index]!;
          const expected = Math.round(channels[index]! * alpha + backdrop * (1 - alpha));
          expect(
            Math.abs(channel - expected),
            `${label}: solid bar, ${color} over ${reading.barBackdrop}, got ${reading.barPixel}`,
          ).toBeLessThanOrEqual(1);
        });
      }
    }
  });
}

// A palette change during a load swaps colours and switches the bar on or off
// at once. The fill's own opacity is the same in every palette, so its 0.4s
// fade never starts then: a palette that raised it from 0.15 to 1 showed the
// fill at full strength for a moment when more contrast was turned off during
// a load. Motion is allowed here, as reduced motion cuts every fade short.
const paletteChanges = [
  'app more contrast',
  'default',
  'OS more contrast',
  'app contrast off under the OS preference',
  'forced colors',
  'default',
  'forced colors with more contrast',
  'app more contrast',
  'default',
] as const;

for (const sample of [
  fillBarCases.find(({ name }) => name === 'phone portrait')!,
  fillBarCases.find(({ name }) => name === 'phone landscape')!,
]) {
  test(`keeps the header fill's opacity when the palette changes during a load (${sample.name})`, async ({
    page,
  }) => {
    await mount(page, sample, true);
    const nextFrames = () =>
      page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
    const settle = async () => {
      await nextFrames();
      await page.waitForFunction(() =>
        document.getAnimations().every((animation) => animation.playState !== 'running'),
      );
    };
    const applyPalette = async (
      palette: (typeof fillBarPalettes)[number],
      theme: 'light' | 'dark',
    ) => {
      await page.emulateMedia({ contrast: palette.contrast, forcedColors: palette.forcedColors });
      await page.evaluate(
        ({ mode, setting }) => {
          const root = document.documentElement;
          root.dataset.theme = mode;
          if (setting) root.dataset.contrast = setting;
          else delete root.dataset.contrast;
        },
        { mode: theme, setting: palette.setting },
      );
      // Chromium restyles for an emulated media change at its next frame,
      // where a fade of the fill would start.
      await nextFrames();
    };
    const readFill = () =>
      page.evaluate(() => {
        const fill = document.getElementById('header-progress-bg')!;
        return {
          opacity: getComputedStyle(fill).opacity,
          fades: document
            .getAnimations()
            .filter(
              (animation) =>
                animation.effect instanceof KeyframeEffect && animation.effect.target === fill,
            )
            .map((animation) =>
              animation instanceof CSSTransition
                ? `${animation.transitionProperty} ${animation.playState}`
                : animation.constructor.name,
            ),
        };
      });

    // A loader at 60 percent, as src/ui/toast.ts paints it, faded in.
    await applyPalette(fillBarPalettes[0], 'dark');
    await page.evaluate(() => {
      document.getElementById('main-header')!.classList.add('loading');
      document.getElementById('header-progress-bg')!.style.transform = 'scaleX(0.6)';
    });
    await settle();

    for (const theme of ['dark', 'light'] as const) {
      for (const [step, name] of paletteChanges.entries()) {
        const palette = fillBarPalettes.find((candidate) => candidate.name === name)!;
        await applyPalette(palette, theme);
        const label = `${sample.name}, ${theme}, change ${step + 1} to ${name}`;
        const fill = await readFill();
        expect(fill.fades, `${label}: no fade on the fill`).toEqual([]);
        expect(fill.opacity, `${label}: fill opacity`).toBe('1');
        await settle();
      }
    }
  });
}

// The compact sidebar's bar at every height from just above the sliver to
// past the bands where the centred navigation reaches the place under the
// status rail, without a top safe area and with an iPad's 24px. The bar runs
// in one of two places, under the rail or at the rail's top. It is under the
// rail wherever the first tab starts more than 8px below it there, and it
// never comes within 8px of the first tab or crosses the status.
const sidebarSweepCases: ViewportCase[] = [
  { name: 'phone landscape', width: 844, height: 390, insets: phoneLandscape },
  { name: 'compact iPad', width: 1024, height: 470, insets: ipad },
];

interface SidebarSweepReading {
  innerHeight: number;
  barTop: number;
  barHeight: number;
  firstTabTop: number;
  statusTop: number;
  statusBottom: number;
}

for (const sample of sidebarSweepCases) {
  test(`keeps the contrast bar clear of the navigation at every short sidebar height (${sample.name})`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await mount(page, sample);
    await page.evaluate(() => {
      document.documentElement.dataset.contrast = 'more';
      document.getElementById('main-header')!.classList.add('loading');
      document.getElementById('header-progress-bg')!.style.transform = 'scaleX(0.6)';
    });
    const safeTop = sample.insets.top;
    const misses: string[] = [];
    const places = new Set<string>();
    for (let height = 181; height <= 470; height += 1) {
      await page.setViewportSize({ width: sample.width, height });
      const reading = await page.evaluate(
        (height) =>
          new Promise<SidebarSweepReading>((resolve) => {
            document.documentElement.style.setProperty('--app-height', `${height}px`);
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const fill = document.getElementById('header-progress-bg')!;
                const after = getComputedStyle(fill, '::after');
                const tab = [
                  ...document.querySelectorAll<HTMLElement>('.bottom-nav .nav-item'),
                ].find((node) => node.getClientRects().length > 0)!;
                const status = document.getElementById('header-loading-text')!;
                resolve({
                  innerHeight: window.innerHeight,
                  barTop: fill.getBoundingClientRect().top + Number.parseFloat(after.top),
                  barHeight: Number.parseFloat(after.height),
                  firstTabTop: tab.getBoundingClientRect().top,
                  statusTop: status.getBoundingClientRect().top,
                  statusBottom: status.getBoundingClientRect().bottom,
                });
              }),
            );
          }),
        height,
      );
      expect(reading.innerHeight).toBe(height);
      const at = `${height}px: bar ${reading.barTop}, first tab ${reading.firstTabTop}`;
      const barBottom = reading.barTop + reading.barHeight;
      const place = reading.barTop - safeTop;
      if (Math.abs(place - 64) < 0.01) places.add('under the rail');
      else if (Math.abs(place) < 0.01) places.add('at the rail top');
      else misses.push(`${at}: neither under the rail nor at its top`);
      if (reading.firstTabTop - barBottom < 8) misses.push(`${at}: within 8px of the first tab`);
      // Where the first tab starts more than 8px below the place under the
      // rail, the bar stays there.
      if (reading.firstTabTop - (safeTop + 64 + 4) >= 8.5 && Math.abs(place - 64) >= 0.01) {
        misses.push(`${at}: left the rail with room for it`);
      }
      if (barBottom > reading.statusTop + 0.01 && reading.barTop < reading.statusBottom - 0.01) {
        misses.push(`${at}: crosses the status ${reading.statusTop}-${reading.statusBottom}`);
      }
    }
    expect(misses, `${sample.name}`).toEqual([]);
    expect([...places].sort()).toEqual(['at the rail top', 'under the rail']);
  });
}
