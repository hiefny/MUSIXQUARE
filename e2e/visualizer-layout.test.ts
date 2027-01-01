import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { injectPeerServer } from './helpers/peer-server.ts';
import { setupHostAndStart } from './helpers/setup-flow.ts';
import { uploadFixture } from './helpers/file-upload.ts';
import {
  installLocalYouTube,
  submitYouTubeSource,
  waitForYouTubePlayback,
} from './helpers/youtube-source.ts';
import { navigateToTab, readState, waitForFilePlaybackReady } from './helpers/wait.ts';

const MOBILE_WIDTHS = [360, 390, 430] as const;
const MAX_LAYOUT_DRIFT_PX = 0.5;
const BREAKPOINT_RESIZES = [
  { width: 390, height: 844 },
  { width: 700, height: 390 },
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 2560, height: 1440 },
  { width: 390, height: 844 },
] as const;

interface VisualizerGeometry {
  stageHeight: number;
  stageWidth: number;
  titleTop: number;
}

interface PlaybackGeometry {
  stageHeight: number;
  stageWidth: number;
  stageTop: number;
  titleTop: number;
}

interface VariableGapGeometry {
  aboveMedia: number;
  mediaToMetadata: number;
  metadataToTransport: number;
  transportToSecondary: number;
  secondaryToBottom: number;
  artistVisible: boolean;
}

async function readVisualizerGeometry(page: Page): Promise<VisualizerGeometry> {
  return page.evaluate(() => {
    const stage = document.querySelector<HTMLElement>('.vinyl-wrapper');
    const title = document.querySelector<HTMLElement>('.track-title-wrapper');

    if (!stage || !title) throw new Error('Visualizer layout elements are missing');

    const stageRect = stage.getBoundingClientRect();
    const titleRect = title.getBoundingClientRect();
    return {
      stageHeight: stageRect.height,
      stageWidth: stageRect.width,
      titleTop: titleRect.top,
    };
  });
}

async function readPlaybackGeometry(page: Page): Promise<PlaybackGeometry> {
  return page.evaluate(() => {
    const stage = document.querySelector<HTMLElement>('.playback-stage');
    const title = document.querySelector<HTMLElement>('.track-title-wrapper');

    if (!stage || !title) throw new Error('Playback layout elements are missing');

    const stageRect = stage.getBoundingClientRect();
    return {
      stageHeight: stageRect.height,
      stageWidth: stageRect.width,
      stageTop: stageRect.top,
      titleTop: title.getBoundingClientRect().top,
    };
  });
}

async function settleLayout(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function emitDemoEvent(page: Page, event: 'demo:enter' | 'demo:request-exit'): Promise<void> {
  await page.evaluate((name) => {
    (
      window as unknown as { __MUSIXQUARE_BUS__: { emit(event: string): void } }
    ).__MUSIXQUARE_BUS__.emit(name);
  }, event);
}

async function readSavedVisualizerMode(page: Page): Promise<string | null> {
  return page.evaluate(() => localStorage.getItem('musixquare-viz-mode'));
}

interface SpectrumDrawProbe {
  curves: number;
  restingLines: number;
}

async function installSpectrumDrawProbe(page: Page): Promise<void> {
  await page.locator('#visualizerCanvas').evaluate((element) => {
    const context = (element as HTMLCanvasElement).getContext('2d')!;
    const counts: SpectrumDrawProbe = { curves: 0, restingLines: 0 };
    Reflect.set(window, '__SPECTRUM_DRAW_PROBE__', counts);
    const begin = context.beginPath.bind(context);
    const move = context.moveTo.bind(context);
    const line = context.lineTo.bind(context);
    const curve = context.quadraticCurveTo.bind(context);
    const stroke = context.stroke.bind(context);
    let points: Array<[number, number]> = [];
    let curved = false;
    context.beginPath = () => {
      points = [];
      curved = false;
      begin();
    };
    context.moveTo = (x, y) => {
      points.push([x, y]);
      move(x, y);
    };
    context.lineTo = (x, y) => {
      points.push([x, y]);
      line(x, y);
    };
    context.quadraticCurveTo = (...args) => {
      curved = true;
      curve(...args);
    };
    context.stroke = (path?: Path2D) => {
      if (path) stroke(path);
      else stroke();
      if (curved) counts.curves++;
      else if (
        points.length === 2 &&
        points[0][1] === points[1][1] &&
        points[0][0] !== points[1][0]
      ) {
        counts.restingLines++;
      }
    };
  });
}

async function readSpectrumDrawProbe(page: Page): Promise<SpectrumDrawProbe> {
  return page.evaluate(() => Reflect.get(window, '__SPECTRUM_DRAW_PROBE__') as SpectrumDrawProbe);
}

async function readCircularInkBounds(page: Page): Promise<{ width: number; height: number }> {
  // Read this canvas's ink, then apply its actual CSS content-box scale.
  // An element screenshot also contains overlaid navigation and clipped
  // ancestors in short viewports, which are not part of the circular drawing.
  return page.locator('#visualizerCanvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const context = canvas.getContext('2d')!;
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let left = canvas.width;
    let right = -1;
    let top = canvas.height;
    let bottom = -1;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const index = (y * canvas.width + x) * 4;
        const red = pixels[index];
        const green = pixels[index + 1];
        const blue = pixels[index + 2];
        if (pixels[index + 3] === 0 || blue < 35 || blue < red * 1.5 || blue < green * 1.2) {
          continue;
        }
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    const style = getComputedStyle(canvas);
    const contentWidth =
      canvas.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const contentHeight =
      canvas.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    let scaleX = contentWidth / canvas.width;
    let scaleY = contentHeight / canvas.height;
    if (style.objectFit !== 'fill') {
      const containedScale = Math.min(scaleX, scaleY);
      const fittedScale =
        style.objectFit === 'cover'
          ? Math.max(scaleX, scaleY)
          : style.objectFit === 'none'
            ? 1
            : style.objectFit === 'scale-down'
              ? Math.min(1, containedScale)
              : containedScale;
      scaleX = fittedScale;
      scaleY = fittedScale;
    }
    const bounds = canvas.getBoundingClientRect();
    return {
      width: (right - left + 1) * scaleX * (bounds.width / canvas.offsetWidth),
      height: (bottom - top + 1) * scaleY * (bounds.height / canvas.offsetHeight),
    };
  });
}

async function readVariableGaps(page: Page): Promise<VariableGapGeometry> {
  return page.evaluate(() => {
    const tabBody = document.querySelector<HTMLElement>('#tab-play > .tab-body');
    const stage = document.querySelector<HTMLElement>('.playback-stage');
    const title = document.querySelector<HTMLElement>('.track-title-wrapper');
    const artist = document.querySelector<HTMLElement>('.track-artist');
    const seek = document.querySelector<HTMLElement>('#seek-slider');
    const transport = document.querySelector<HTMLElement>('.play-controls-left');
    const secondaryArea = document.querySelector<HTMLElement>('.play-secondary-area');
    const chatPreview = document.querySelector<HTMLElement>('#chat-preview-btn');
    const actions = document.querySelector<HTMLElement>('.play-action-buttons');

    if (
      !tabBody ||
      !stage ||
      !title ||
      !artist ||
      !seek ||
      !transport ||
      !secondaryArea ||
      !chatPreview ||
      !actions
    ) {
      throw new Error('Variable-gap layout elements are missing');
    }

    const tabBodyRect = tabBody.getBoundingClientRect();
    const tabBodyStyle = getComputedStyle(tabBody);
    const stageRect = stage.getBoundingClientRect();
    const titleRect = title.getBoundingClientRect();
    const artistRect = artist.getBoundingClientRect();
    const artistVisible = getComputedStyle(artist).display !== 'none';
    // The row's end: its box reaches further down, and its margin gives that back.
    const metadata = artistVisible ? artist : title;
    const metadataBottom =
      (artistVisible ? artistRect : titleRect).bottom +
      Number.parseFloat(getComputedStyle(metadata).marginBottom);
    const seekRect = seek.getBoundingClientRect();
    const transportRect = transport.getBoundingClientRect();
    const secondaryAreaRect = secondaryArea.getBoundingClientRect();
    const secondaryTarget =
      getComputedStyle(chatPreview).display === 'none' ? actions : chatPreview;
    const secondaryRect = secondaryTarget.getBoundingClientRect();

    const borderTop = Number.parseFloat(tabBodyStyle.borderTopWidth);
    const paddingTop = Number.parseFloat(tabBodyStyle.paddingTop);
    const paddingBottom = Number.parseFloat(tabBodyStyle.paddingBottom);
    const secondaryLogicalBottom =
      secondaryAreaRect.bottom - tabBodyRect.top - borderTop + tabBody.scrollTop;

    return {
      aboveMedia: stageRect.top - tabBodyRect.top - borderTop + tabBody.scrollTop - paddingTop,
      mediaToMetadata: titleRect.top - stageRect.bottom,
      metadataToTransport: seekRect.top - metadataBottom,
      transportToSecondary: secondaryRect.top - transportRect.bottom,
      secondaryToBottom: tabBody.scrollHeight - paddingBottom - secondaryLogicalBottom,
      artistVisible,
    };
  });
}

test.describe('mobile visualizer layout', () => {
  test.beforeEach(async ({ page }) => {
    await injectPeerServer(page);
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    test(`keeps demo spectrum continuous across step changes at ${viewport.width}px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.route('https://demo.musixquare.com/linelight/*.m4a', (route) =>
        route.fulfill({
          path: fileURLToPath(new URL('./fixtures/demo-track.mp3', import.meta.url)),
          contentType: 'audio/mpeg',
        }),
      );
      await setupHostAndStart(page);
      await emitDemoEvent(page, 'demo:enter');
      await expect.poll(() => readState(page, 'playback.activity')).toBe('playing');
      await expect(page.locator('#demo-overlay')).toHaveClass(/active/);
      await installSpectrumDrawProbe(page);
      await expect.poll(async () => (await readSpectrumDrawProbe(page)).curves).toBeGreaterThan(12);
      for (const step of [2, 3, 1, 1]) {
        const before = await readSpectrumDrawProbe(page);
        await page.locator(`[data-demo-step="${step}"]`).click();
        await expect
          .poll(async () => (await readSpectrumDrawProbe(page)).curves)
          .toBeGreaterThan(before.curves + 18);
        expect(
          (await readSpectrumDrawProbe(page)).restingLines,
          `step ${step}: no blank restart`,
        ).toBe(before.restingLines);
        expect(await readState(page, 'playback.activity')).toBe('playing');
      }
    });
  }

  test.describe('demo spectrum presentation', () => {
    test.use({ hasTouch: true });

    for (const initialPreference of ['circular', 'spectrum'] as const) {
      test(`locks demo spectrum while preserving the ${initialPreference} app preference`, async ({
        page,
      }) => {
        await page.setViewportSize(BREAKPOINT_RESIZES[0]);
        await page.route('https://demo.musixquare.com/linelight/*.m4a', (route) =>
          route.fulfill({
            path: fileURLToPath(new URL('./fixtures/demo-track.mp3', import.meta.url)),
            contentType: 'audio/mpeg',
          }),
        );
        await setupHostAndStart(page);
        const canvas = page.locator('#visualizerCanvas');
        // Persist the user's choice through the real app control, rather than
        // rewriting storage from an init script that would also run on reload.
        await canvas.click();
        await expect(canvas).toHaveAttribute('data-visualizer-mode', 'spectrum');
        if (initialPreference === 'circular') await canvas.click();
        await expect(canvas).toHaveAttribute('data-visualizer-mode', initialPreference);
        await expect.poll(() => readSavedVisualizerMode(page)).toBe(initialPreference);

        const otherPreference = initialPreference === 'circular' ? 'spectrum' : 'circular';
        for (const preference of [initialPreference, otherPreference]) {
          await emitDemoEvent(page, 'demo:enter');
          await expect(page.locator('#demo-overlay')).toHaveClass(/active/);
          await expect.poll(() => readState(page, 'playback.activity')).toBe('playing');
          await page.locator('#btn-demo-settings').click();
          await expect(page.locator('#btn-demo-settings')).toHaveAttribute('aria-expanded', 'true');
          await page.locator('[data-demo-play]').click();
          await expect.poll(() => readState(page, 'playback.activity')).toBe('paused');
          await page.locator('#btn-demo-settings').click();

          for (const viewport of BREAKPOINT_RESIZES) {
            await page.setViewportSize(viewport);
            await settleLayout(page);
            const label = `${preference}, ${viewport.width}x${viewport.height}`;
            await expect(canvas).toHaveAttribute('data-visualizer-mode', 'spectrum');
            await expect(canvas).toHaveAttribute('role', 'img');
            await expect(canvas).not.toHaveAttribute('aria-pressed');
            await expect(canvas).toHaveAttribute('tabindex', '-1');
            await expect(page.locator('body')).toHaveClass(/viz-spectrum/);
            await expect
              .poll(
                () =>
                  page.evaluate(() => {
                    const slot = document
                      .getElementById('demo-visualizer-slot')!
                      .getBoundingClientRect();
                    const element = document.querySelector<HTMLElement>('.vinyl-wrapper')!;
                    const wrapper = element.getBoundingClientRect();
                    // The two columns intentionally center a shorter spectrum within
                    // the stage; the stacked layout fills it in both dimensions.
                    const twoColumns = window.matchMedia(
                      '(min-width: 720px), (min-width: 640px) and (max-height: 480px)',
                    ).matches;
                    if (twoColumns) {
                      return Math.max(
                        Math.abs(slot.width - wrapper.width),
                        Math.abs(slot.left - wrapper.left),
                        Math.abs(slot.top + slot.height / 2 - wrapper.top - wrapper.height / 2),
                        Math.max(0, slot.top - wrapper.top, wrapper.bottom - slot.bottom),
                        // CSS sizing precedes the app's desktop density scale.
                        Math.max(0, 170 - element.clientHeight, element.clientHeight - 440),
                      );
                    }
                    return Math.max(
                      Math.abs(slot.width - wrapper.width),
                      Math.abs(slot.height - wrapper.height),
                    );
                  }),
                { message: `${label}: spectrum drawing area follows the demo stage` },
              )
              .toBeLessThanOrEqual(1);
            await expect
              .poll(() =>
                canvas.evaluate((element) => {
                  const wrapper = document.querySelector<HTMLElement>('.vinyl-wrapper')!;
                  const drawing = element as HTMLCanvasElement;
                  return Math.abs(
                    drawing.height - (drawing.width * wrapper.clientHeight) / wrapper.clientWidth,
                  );
                }),
              )
              .toBeLessThanOrEqual(2);

            // The image still receives pointer input. Its noninteractive role
            // must agree with the behavior of the shared app canvas.
            const bounds = (await canvas.boundingBox())!;
            const x = bounds.x + bounds.width / 2;
            const y = bounds.y + bounds.height / 2;
            await page.mouse.click(x, y);
            await expect(canvas).toHaveAttribute('data-visualizer-mode', 'spectrum');
            await page.touchscreen.tap(x, y);
            await expect(canvas).toHaveAttribute('data-visualizer-mode', 'spectrum');
            // Also guard stale/programmatic focus: removing a tab stop alone
            // must not leave Enter or Space able to switch the drawing mode.
            await canvas.focus();
            await canvas.press('Enter');
            await expect(canvas).toHaveAttribute('data-visualizer-mode', 'spectrum');
            await canvas.press('Space');
            await expect(canvas).toHaveAttribute('data-visualizer-mode', 'spectrum');
            await expect.poll(() => readSavedVisualizerMode(page)).toBe(preference);
          }

          await emitDemoEvent(page, 'demo:request-exit');
          await expect.poll(() => readState(page, 'demo.active')).toBe(false);
          await expect(page.locator('#demo-overlay')).toBeHidden();
          await expect(canvas).toHaveAttribute('data-visualizer-mode', preference);
          await expect(canvas).toHaveAttribute('role', 'button');
          // The name carries the mode, so the canvas has no aria-pressed.
          await expect(canvas).not.toHaveAttribute('aria-pressed', /./);
          await expect(canvas).toHaveAttribute('tabindex', '0');
          await expect.poll(() => readSavedVisualizerMode(page)).toBe(preference);
          if (preference === initialPreference) {
            await canvas.press('Enter');
            await expect(canvas).toHaveAttribute('data-visualizer-mode', otherPreference);
            await expect.poll(() => readSavedVisualizerMode(page)).toBe(otherPreference);
          }
        }

        await page.reload();
        await expect(canvas).toHaveAttribute('data-visualizer-mode', otherPreference);
        await expect.poll(() => readSavedVisualizerMode(page)).toBe(otherPreference);
      });
    }
  });

  test('keeps app circles round after large breakpoint resizes', async ({ page }) => {
    await page.setViewportSize(BREAKPOINT_RESIZES[0]);
    await setupHostAndStart(page);
    await expect(page.locator('#visualizerCanvas')).toHaveAttribute(
      'data-visualizer-mode',
      'circular',
    );
    await expect(page.locator('#visualizerCanvas')).not.toHaveClass(/app-entrance/, {
      timeout: 5_000,
    });

    for (const viewport of BREAKPOINT_RESIZES) {
      await page.setViewportSize(viewport);
      await settleLayout(page);
      const label = `${viewport.width}x${viewport.height}`;
      const ink = await readCircularInkBounds(page);
      expect(ink.width, `${label}: visible circular frame`).toBeGreaterThan(10);
      expect
        .soft(Math.abs(ink.width - ink.height), `${label}: ${JSON.stringify(ink)}`)
        .toBeLessThanOrEqual(2);
    }
  });

  test('matches bottom clearance to the edge-to-edge nav without crowding feedback', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupHostAndStart(page);

    const geometry = await page.evaluate(() => {
      const root = document.documentElement;
      const nav = document.querySelector<HTMLElement>('.bottom-nav');
      const tabBody = document.querySelector<HTMLElement>('#tab-play > .tab-body');
      const secondary = document.querySelector<HTMLElement>('.play-secondary-area');
      const toast = document.querySelector<HTMLElement>('.toast');
      const selection = document.querySelector<HTMLElement>('.playlist-selection-bar');

      if (!nav || !tabBody || !secondary || !toast || !selection) {
        throw new Error('Mobile nav-clearance elements are missing');
      }

      const navHeight = nav.getBoundingClientRect().height;
      return {
        navHeight,
        navToken: Number.parseFloat(getComputedStyle(root).getPropertyValue('--nav-height')),
        playBottomClearance: Number.parseFloat(getComputedStyle(tabBody).paddingBottom),
        secondaryPadding: Number.parseFloat(getComputedStyle(secondary).paddingBottom),
        toastGap: Number.parseFloat(getComputedStyle(toast).bottom) - navHeight,
        // The deletion bar is sticky inside the playlist body, whose bottom
        // padding already clears the nav plus 24px; -10px leaves 14px.
        selectionStickyBottom: getComputedStyle(selection).bottom,
        playlistBodyClearance:
          Number.parseFloat(
            getComputedStyle(document.querySelector<HTMLElement>('#tab-playlist > .tab-body')!)
              .paddingBottom,
          ) - navHeight,
      };
    });

    expect(geometry.navHeight).toBe(64);
    expect(geometry.navToken).toBe(64);
    expect(geometry.playBottomClearance).toBe(64);
    expect(geometry.secondaryPadding).toBe(24);
    expect(geometry.toastGap).toBe(46);
    expect(geometry.selectionStickyBottom).toBe('-10px');
    expect(geometry.playlistBodyClearance + Number.parseFloat(geometry.selectionStickyBottom)).toBe(
      14,
    );
  });

  test('ties the YouTube frame treatment to the active mobile UI tier', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupHostAndStart(page);

    for (const viewport of [
      { width: 700, height: 400, narrowUi: true },
      { width: 1024, height: 1366, narrowUi: false },
    ]) {
      await page.setViewportSize(viewport);
      await settleLayout(page);

      const treatment = await page.evaluate(() => {
        const stage = document.querySelector<HTMLElement>('.playback-stage');
        const video = document.querySelector<HTMLElement>('.video-wrapper');
        if (!stage || !video) throw new Error('Playback surfaces are missing');

        return {
          stageMaxWidth: getComputedStyle(stage).maxWidth,
          videoRadius: Number.parseFloat(getComputedStyle(video).borderTopLeftRadius),
        };
      });

      if (viewport.narrowUi) {
        expect(treatment.stageMaxWidth).toBe('none');
        expect(treatment.videoRadius).toBe(0);
      } else {
        expect(treatment.stageMaxWidth).toBe('600px');
        expect(treatment.videoRadius).toBe(16);
      }
    }
  });

  test('keeps the no-media subtitle when crossing into the desktop layout', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await setupHostAndStart(page);

    const subtitle = page.locator('#track-artist');
    await expect(subtitle).toBeVisible();
    const initialHint = (await subtitle.textContent())?.trim();
    expect(initialHint).toBeTruthy();

    await page.setViewportSize({ width: 1400, height: 900 });
    // The desktop breakpoint schedules its player-text refresh after 80 ms.
    await page.waitForTimeout(120);

    await expect(subtitle).toBeVisible();
    await expect(subtitle).toHaveText(initialHint!);
  });

  test('hides the track subtitle only on short portrait mobile UI tiers', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupHostAndStart(page);

    const artist = page.locator('#track-artist');
    await artist.evaluate((element) => {
      element.textContent = 'Responsive subtitle fixture';
      (element as HTMLElement).style.removeProperty('display');
    });

    for (const viewport of [
      { width: 390, height: 721, hidden: false },
      { width: 390, height: 720, hidden: true },
      { width: 844, height: 390, hidden: false },
      { width: 1279, height: 720, hidden: false },
      { width: 1280, height: 720, hidden: false },
      { width: 1280, height: 600, hidden: false },
    ]) {
      await page.setViewportSize(viewport);
      await page.evaluate(({ height }) => {
        document.documentElement.style.setProperty('--app-height', `${height}px`);
      }, viewport);
      await settleLayout(page);

      const display = await artist.evaluate((element) => getComputedStyle(element).display);
      expect(display === 'none', `${viewport.width}x${viewport.height}`).toBe(viewport.hidden);
    }
  });

  test('keeps the stage height and track title stable while modes change', async ({ page }) => {
    await page.setViewportSize({ width: MOBILE_WIDTHS[0], height: 844 });
    await setupHostAndStart(page);
    await navigateToTab(page, 'play');
    await expect(page.locator('.track-title-wrapper')).not.toHaveClass(/app-entrance/, {
      timeout: 5_000,
    });

    for (const width of MOBILE_WIDTHS) {
      await page.setViewportSize({ width, height: 844 });

      if (await page.locator('body').evaluate((body) => body.classList.contains('viz-spectrum'))) {
        await page.locator('#visualizerCanvas').click();
      }
      await expect(page.locator('body')).not.toHaveClass(/viz-spectrum/);

      const circular = await readVisualizerGeometry(page);
      await page.locator('#visualizerCanvas').click();
      await expect(page.locator('body')).toHaveClass(/viz-spectrum/);
      const spectrum = await readVisualizerGeometry(page);

      expect(Math.abs(spectrum.stageHeight - circular.stageHeight)).toBeLessThanOrEqual(
        MAX_LAYOUT_DRIFT_PX,
      );
      expect(Math.abs(spectrum.titleTop - circular.titleTop)).toBeLessThanOrEqual(
        MAX_LAYOUT_DRIFT_PX,
      );
      expect(spectrum.stageWidth).toBeGreaterThan(circular.stageWidth);
    }

    for (const viewport of [
      { width: 720, height: 1024 },
      { width: 1280, height: 900 },
      { width: 1366, height: 1024 },
    ]) {
      await page.setViewportSize(viewport);
      await page.evaluate(({ height }) => {
        document.documentElement.style.setProperty('--app-height', `${height}px`);
        document.body.classList.remove('viz-spectrum');
      }, viewport);
      await settleLayout(page);

      const circular = await readVisualizerGeometry(page);
      expect(
        Math.abs(circular.stageWidth - circular.stageHeight),
        `${viewport.width}x${viewport.height}: ${JSON.stringify(circular)}`,
      ).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
    }
  });

  test('fills the stage and keeps the circle when a phone is turned', async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await setupHostAndStart(page);
    await navigateToTab(page, 'play');
    await expect(page.locator('.track-title-wrapper')).not.toHaveClass(/app-entrance/, {
      timeout: 5_000,
    });
    const phones = [
      // So narrow that the stage stops at its lowest height.
      { width: 344, height: 882 },
      { width: 360, height: 780 },
      { width: 402, height: 874 },
      { width: 440, height: 956 },
      // On its side this one keeps the phone layout, not the sidebar.
      { width: 375, height: 667 },
    ];
    const turned = ({ width, height }: { width: number; height: number }) => ({
      width: height,
      height: width,
    });
    // The browser's bars leave a phone on its side a page lower than the stage.
    const browserTab = { width: 802, height: 293 };
    const tablet = { width: 1133, height: 744 };
    const laptop = { width: 1366, height: 650 };
    const uprightTablets = [
      { width: 640, height: 1024 },
      turned(tablet),
      { width: 1024, height: 1366 },
    ];
    const desktops = [
      { width: 1440, height: 900, share: 0.3 },
      { width: 2560, height: 1440, share: 0.42 },
    ];
    const sidebarPhones = phones.filter(({ height }) => height >= 720).map(turned);
    const smallPhone = { width: 667, height: 375 };
    const others = [browserTab, tablet, laptop, ...uprightTablets, ...desktops];
    const sizes = [...phones, ...sidebarPhones, smallPhone, ...others];
    const name = ({ width, height }: { width: number; height: number }) => `${width}x${height}`;
    type Look = { visualizer: number; bottom: number; stage: number; titleTop: number };
    const readLook = async () => {
      const looks: Record<string, Look> = {};
      for (const { width, height } of sizes) {
        await page.setViewportSize({ width, height });
        await page.evaluate((app) => {
          document.documentElement.style.setProperty('--app-height', `${app}px`);
        }, height);
        await settleLayout(page);
        const box = await page.locator('#visualizerCanvas').evaluate((canvas) => {
          const { height: visualizer, bottom } = canvas.getBoundingClientRect();
          return { visualizer, bottom };
        });
        const { stageHeight: stage, titleTop } = await readPlaybackGeometry(page);
        looks[`${width}x${height}`] = { ...box, stage, titleTop };
      }
      return looks;
    };
    const expectHeight = (actual: number, expected: number, where: string) =>
      expect
        .soft(Math.abs(actual - expected), `${where}: ${actual}px, expected ${expected}px`)
        .toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);

    await expect(page.locator('body')).not.toHaveClass(/viz-spectrum/);
    const circle = await readLook();
    await page.locator('#visualizerCanvas').click();
    await expect(page.locator('body')).toHaveClass(/viz-spectrum/);
    const spectrum = await readLook();

    for (const phone of phones) {
      const [upright, side] = [name(phone), name(turned(phone))];
      expectHeight(circle[upright].visualizer, circle[upright].stage, `${upright} circle`);
      expectHeight(circle[side].visualizer, circle[upright].visualizer, `${side} circle`);
      expectHeight(spectrum[upright].visualizer, spectrum[upright].stage, `${upright} spectrum`);
    }
    // Without the sidebar the stage is as tall as the screen, and the line stops at 320px.
    expectHeight(spectrum[name(smallPhone)].visualizer, 320, 'small phone spectrum');
    // Everywhere else the line fills the stage, or the page where that is lower.
    for (const screen of [...sidebarPhones, browserTab, tablet, laptop, ...uprightTablets]) {
      const at = name(screen);
      const line = Math.min(spectrum[at].stage, screen.height - 32);
      expectHeight(spectrum[at].visualizer, line, `${at} spectrum`);
      expect
        .soft(spectrum[at].bottom, `${at} end of the spectrum`)
        .toBeLessThanOrEqual(screen.height - 16 + MAX_LAYOUT_DRIFT_PX);
    }
    // The circle of a tablet on its side and of a low laptop window is 40% of the height.
    for (const screen of [tablet, laptop, ...uprightTablets]) {
      const at = name(screen);
      const largest = screen.width > screen.height ? screen.height * 0.4 : 320;
      expectHeight(circle[at].visualizer, Math.min(circle[at].stage, largest), `${at} circle`);
    }
    // The wide desktop layout has sizes of its own, the same for both looks.
    for (const screen of desktops) {
      const at = name(screen);
      expectHeight(circle[at].visualizer, screen.height * screen.share, `${at} circle`);
      expectHeight(spectrum[at].visualizer, screen.height * screen.share, `${at} spectrum`);
    }
    for (const screen of sizes) {
      const at = name(screen);
      expectHeight(spectrum[at].titleTop, circle[at].titleTop, `${at} title`);
    }
  });

  test('keeps the shared playback footprint stable when the engine changes', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupHostAndStart(page);
    await expect(page.locator('.track-title-wrapper')).not.toHaveClass(/app-entrance/, {
      timeout: 5_000,
    });
    await page.locator('#track-artist').evaluate((artist) => {
      // Keep a stable fixture wherever the active height tier permits the row;
      // short mobile layouts intentionally hide it through the CSS contract.
      (artist as HTMLElement).style.display = 'block';
      artist.textContent = 'Layout fixture metadata';
    });

    for (const viewport of [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.evaluate(({ height }) => {
        document.documentElement.style.setProperty('--app-height', `${height}px`);
        document.body.classList.remove('mode-youtube');
      }, viewport);
      await settleLayout(page);
      const local = await readPlaybackGeometry(page);

      await page.evaluate(() => document.body.classList.add('mode-youtube'));
      await settleLayout(page);
      const youtube = await readPlaybackGeometry(page);

      for (const key of ['stageHeight', 'stageWidth', 'stageTop', 'titleTop'] as const) {
        expect(
          Math.abs(youtube[key] - local[key]),
          `${viewport.width}x${viewport.height} ${key}: local=${local[key]}, youtube=${youtube[key]}`,
        ).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
      }
    }
  });

  test('keeps the YouTube player at least 200px by 200px at every size', async ({ page }) => {
    await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
    await installLocalYouTube(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await setupHostAndStart(page);
    await expect(page.locator('.track-title-wrapper')).not.toHaveClass(/app-entrance/, {
      timeout: 5_000,
    });

    const readBoxes = async (viewport: { width: number; height: number }) => {
      await page.setViewportSize(viewport);
      await page.evaluate(({ height }) => {
        document.documentElement.style.setProperty('--app-height', `${height}px`);
      }, viewport);
      await settleLayout(page);
      return page.evaluate(
        (selectors) =>
          selectors.map((selector) => {
            const rect = document.querySelector(selector)?.getBoundingClientRect();
            return rect && { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
          }),
        ['.playback-stage', '.video-wrapper', '#youtube-player'],
      );
    };
    const expectSameBox = (actual: object, expected: object, label: string) => {
      for (const [key, value] of Object.entries(expected)) {
        expect(Math.abs(Reflect.get(actual, key) - value), `${label} ${key}`).toBeLessThanOrEqual(
          MAX_LAYOUT_DRIFT_PX,
        );
      }
    };

    await uploadFixture(page, 'test01');
    await waitForFilePlaybackReady(page);
    const localStages = new Map<string, object>();
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 1280, height: 800 },
    ]) {
      const [stage] = await readBoxes(viewport);
      localStages.set(`${viewport.width}x${viewport.height}`, stage!);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await submitYouTubeSource(page, 'https://www.youtube.com/watch?v=FAKEVID0001');
    await waitForYouTubePlayback(page, 'FAKEVID0001');
    await page.evaluate(() => {
      // The real API replaces its host element with an iframe of the requested size.
      const iframe = document.createElement('iframe');
      iframe.id = 'youtube-player';
      iframe.width = '100%';
      iframe.height = '100%';
      iframe.setAttribute('frameborder', '0');
      document.getElementById('youtube-player')!.replaceWith(iframe);
    });

    for (const viewport of [
      { width: 320, height: 568 },
      { width: 344, height: 882 },
      { width: 355, height: 740 },
      { width: 356, height: 740 },
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
      { width: 1284, height: 900 },
      { width: 1290, height: 900 },
      { width: 844, height: 390 },
      { width: 568, height: 320 },
    ]) {
      const size = `${viewport.width}x${viewport.height}`;
      const [stage, wrapper, player] = await readBoxes(viewport);
      for (const [name, box] of Object.entries({ stage, wrapper, player })) {
        expect.soft(box!.width, `${size} ${name} width`).toBeGreaterThanOrEqual(200);
        expect.soft(box!.height, `${size} ${name} height`).toBeGreaterThanOrEqual(200);
      }
      expectSameBox(wrapper!, stage!, `${size} wrapper`);
      const localStage = localStages.get(size);
      if (localStage) expectSameBox(stage!, localStage, `${size} local stage`);
    }
  });

  test('keeps fixed visual insets and divides free height across the active variable gaps', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupHostAndStart(page);
    await expect(page.locator('.track-title-wrapper')).not.toHaveClass(/app-entrance/, {
      timeout: 5_000,
    });
    await page.locator('#track-artist').evaluate((artist) => {
      artist.textContent = 'Layout fixture metadata';
    });

    let sawExpandedVariableGap = false;
    let sawExpandedDesktopGap = false;
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.evaluate(({ height }) => {
        document.documentElement.style.setProperty('--app-height', `${height}px`);
      }, viewport);
      await settleLayout(page);

      const gaps = await readVariableGaps(page);
      expect(
        Math.abs(gaps.metadataToTransport - 12),
        `${viewport.width}x${viewport.height}: ${JSON.stringify(gaps)}`,
      ).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
      const secondaryInset = viewport.width < 1280 ? 32 : 20;
      const aboveMedia = gaps.aboveMedia;
      const mediaToMetadata = gaps.mediaToMetadata - 20;
      const transportToSecondary = gaps.transportToSecondary - secondaryInset;
      const variableShares = [aboveMedia, mediaToMetadata, transportToSecondary];
      if (viewport.width < 720) {
        variableShares.push(gaps.secondaryToBottom);
      } else {
        expect(
          Math.abs(gaps.secondaryToBottom),
          `${viewport.width}x${viewport.height}: ${JSON.stringify(gaps)}`,
        ).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
      }
      expect(Math.min(...variableShares)).toBeGreaterThanOrEqual(-MAX_LAYOUT_DRIFT_PX);
      if (viewport.width >= 1280) {
        expect(
          Math.abs(aboveMedia - mediaToMetadata * 2),
          `${viewport.width}x${viewport.height}: ${JSON.stringify(gaps)}`,
        ).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
        expect(
          Math.abs(transportToSecondary - mediaToMetadata * 2),
          `${viewport.width}x${viewport.height}: ${JSON.stringify(gaps)}`,
        ).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
        sawExpandedDesktopGap ||= mediaToMetadata > 1;
      } else {
        expect(
          Math.max(...variableShares) - Math.min(...variableShares),
          `${viewport.width}x${viewport.height}: ${JSON.stringify(gaps)}`,
        ).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
      }
      sawExpandedVariableGap ||= variableShares[0] > 1;
    }
    expect(sawExpandedVariableGap).toBe(true);
    expect(sawExpandedDesktopGap).toBe(true);
  });
});
