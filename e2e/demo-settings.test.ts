import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { injectPeerServer } from './helpers/peer-server.ts';
import { setupHostAndStart } from './helpers/setup-flow.ts';
import { navigateToSubtab, navigateToTab, readState } from './helpers/wait.ts';

async function emit(page: Page, event: string): Promise<void> {
  await page.evaluate((name) => {
    (
      window as unknown as { __MUSIXQUARE_BUS__: { emit(event: string): void } }
    ).__MUSIXQUARE_BUS__.emit(name);
  }, event);
}

async function expectDemoHidden(page: Page): Promise<void> {
  await expect(page.locator('#demo-overlay')).not.toHaveClass(/active/);
  // visibility:hidden on the overlay alone is insufficient: a descendant
  // declaring visibility:visible can still paint over the ordinary app.
  for (const selector of [
    '.demo-track-copy',
    '.demo-track-title',
    '.demo-track-artist',
    '.demo-controls-pill',
    '#btn-demo-settings',
    '#demo-inline-controls',
    '[data-demo-play]',
    '#btn-demo-next-track',
    '#demo-vol-icon-btn',
    '#demo-volume-slider',
    '#btn-demo-sync',
  ]) {
    await expect(page.locator(selector)).toBeHidden();
  }
}

async function enterDemo(page: Page, theme: 'dark' | 'light' = 'dark'): Promise<void> {
  await injectPeerServer(page);
  await page.addInitScript((value) => {
    localStorage.setItem('musixquare-demo-prompt-seen-v1', '1');
    localStorage.setItem('musixquare-theme', value);
  }, theme);
  await page.route('https://demo.musixquare.com/linelight/*.m4a', (route) =>
    route.fulfill({
      path: fileURLToPath(new URL('./fixtures/demo-track.mp3', import.meta.url)),
      contentType: 'audio/mpeg',
    }),
  );
  await setupHostAndStart(page);
  await expectDemoHidden(page);
  await emit(page, 'demo:enter');
  await expect.poll(() => readState(page, 'demo.loading')).toBe(false);
  await expect(page.locator('.demo-track-title')).toBeVisible();
  await expect(page.locator('.demo-track-artist')).toBeVisible();
  await expect(page.locator('#demo-inline-controls')).toBeHidden();
}

async function expectExpanded(page: Page, expanded: boolean): Promise<void> {
  await expect(page.locator('#btn-demo-settings')).toHaveAttribute(
    'aria-expanded',
    String(expanded),
  );
  await expect(page.locator('#demo-inline-controls')).toHaveJSProperty('inert', !expanded);
  await expect(page.locator('#demo-inline-controls')).toHaveAttribute(
    'aria-hidden',
    String(!expanded),
  );
}

for (const theme of ['dark', 'light'] as const) {
  test(`demo inline controls share device state and open the complete sync panel (${theme})`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterDemo(page, theme);
    const toggle = page.locator('#btn-demo-settings');
    const controls = page.locator('#demo-inline-controls');
    const overlay = page.locator('#manual-sync-overlay');
    const panel = overlay.locator('.sync-glass-panel');
    const slider = page.locator('#demo-volume-slider');
    const mute = page.locator('#demo-vol-icon-btn');
    const mainMute = page.locator('#vol-icon-btn');
    const mainSlider = page.locator('#volume-slider');
    const sync = page.locator('#btn-demo-sync');

    await expectExpanded(page, false);
    await toggle.click();
    await expectExpanded(page, true);
    await expect(page.locator('.demo-track-title')).toBeHidden();
    await expect(page.locator('.demo-track-artist')).toBeHidden();
    await expect(page.locator('.demo-track-header')).toHaveClass(/demo-controls-expanded/);
    await expect(overlay).not.toHaveClass(/show/);
    await expect(controls.locator('[data-demo-play]')).toBeEnabled();
    await expect(page.locator('#btn-demo-next-track')).toBeEnabled();
    await expect(page.locator('#btn-demo-previous')).toHaveCount(0);
    const rowItems = [
      toggle,
      controls.locator('[data-demo-play]'),
      page.locator('#btn-demo-next-track'),
      mute,
      slider,
      sync,
    ];
    await expect(slider).toHaveCSS('width', '74px');
    const rowBounds = await Promise.all(rowItems.map((item) => item.boundingBox()));
    const centers = rowBounds.map((bounds) => bounds!.y + bounds!.height / 2);
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(2);
    for (let i = 1; i < rowBounds.length; i += 1) {
      expect(rowBounds[i]!.x).toBeGreaterThanOrEqual(
        rowBounds[i - 1]!.x + rowBounds[i - 1]!.width - 1,
      );
    }
    expect(rowBounds.at(-1)!.x + rowBounds.at(-1)!.width - rowBounds[0]!.x).toBeLessThanOrEqual(
      305,
    );
    await page.screenshot({ path: testInfo.outputPath('demo-inline-portrait.png') });

    await controls.locator('[data-demo-play]').click();
    await expect.poll(() => readState(page, 'playback.activity')).toBe('paused');
    await controls.locator('[data-demo-play]').click();
    await expect.poll(() => readState(page, 'playback.activity')).toBe('playing');
    await slider.focus();
    await slider.press('Home');
    await slider.press('ArrowRight');
    await expect.poll(() => readState(page, 'audio.masterVolume')).toBe(0.01);
    await expect(mainSlider).toHaveValue('1');
    await mute.click();
    await expect.poll(() => readState(page, 'audio.masterVolume')).toBe(0);
    await expect(slider).toHaveValue('0');
    await expect(mainSlider).toHaveValue('0');
    for (const button of [mute, mainMute]) {
      await expect(button).toHaveClass(/is-muted/);
      await expect(button).toHaveAttribute('aria-pressed', 'true');
    }
    await mute.click();
    await expect.poll(() => readState(page, 'audio.masterVolume')).toBe(0.01);
    await expect(slider).toHaveValue('1');
    await expect(mainSlider).toHaveValue('1');
    await expectExpanded(page, true);

    await page.locator('html').evaluate((element) => element.setAttribute('dir', 'rtl'));
    await expect(slider).toHaveCSS('direction', 'rtl');
    await expect(slider).toHaveCSS('--range-track-direction', 'to left');
    for (const button of [mute, mainMute]) {
      await expect(button.locator('.volume-icon')).toHaveCSS(
        'transform',
        'matrix(-1, 0, 0, 1, 0, 0)',
      );
    }
    await slider.focus();
    await slider.press('ArrowLeft');
    await expect.poll(() => readState(page, 'audio.masterVolume')).toBe(0.02);
    await expect(mainSlider).toHaveValue('2');
    await mute.click();
    await expect(mainMute).toHaveAttribute('aria-pressed', 'true');
    await expect(mute.locator('.volume-muted-mark')).toHaveCSS('opacity', '1');
    await expect(mute.locator('.volume-wave-inner')).toHaveCSS('opacity', '0');
    await page.screenshot({ path: testInfo.outputPath('demo-inline-rtl-muted.png') });
    await mute.click();
    await expect.poll(() => readState(page, 'audio.masterVolume')).toBe(0.02);
    await page.locator('html').evaluate((element) => element.setAttribute('dir', 'ltr'));
    await expect(mute.locator('.volume-icon')).toHaveCSS('transform', 'none');

    await sync.click();
    await expect(overlay).toHaveClass(/demo-settings-open/);
    await expect(panel).toHaveAccessibleName('Manual sync (ms)');
    await expect(panel).toHaveCSS('opacity', '1');
    await expect(panel.locator('[data-demo-play]')).toHaveCount(0);
    await expect(panel.locator('.sync-nudge-row')).toBeVisible();
    for (const id of ['minus10', 'minus1', 'plus1', 'plus10']) {
      await expect(page.locator(`#btn-nudge-${id}`)).toBeVisible();
    }
    const editor = page.locator('#manual-sync-value');
    await expect(editor).toHaveAttribute('aria-label', 'Manual sync (ms)');
    await editor.fill('-321');
    await editor.press('Enter');
    await expect.poll(() => readState(page, 'sync.localOffset')).toBe(-0.321);
    await page.locator('#btn-nudge-plus10').click();
    await expect.poll(() => readState(page, 'sync.localOffset')).toBeCloseTo(-0.311, 4);
    await page.locator('#btn-nudge-minus10').click();
    await expect.poll(() => readState(page, 'sync.localOffset')).toBeCloseTo(-0.321, 4);
    await page.screenshot({ path: testInfo.outputPath('demo-inline-sync.png') });
    await page.locator('#btn-sync-done').click();
    await expect(overlay).not.toHaveClass(/show/);
    await expect(overlay).toBeHidden();
    await expectExpanded(page, true);
    await expect(sync).toBeFocused();

    await page.setViewportSize({ width: 320, height: 568 });
    await expect
      .poll(async () => {
        const bounds = (await controls.boundingBox())!;
        return bounds.x + bounds.width;
      })
      .toBeLessThanOrEqual(320);
    const narrowBounds = await controls.boundingBox();
    const narrowRail = await slider.boundingBox();
    expect(narrowRail!.width).toBeGreaterThanOrEqual(24);
    expect(narrowRail!.width).toBeLessThanOrEqual(74);
    expect(narrowBounds!.x + narrowBounds!.width).toBeLessThanOrEqual(320);
    await page.screenshot({ path: testInfo.outputPath('demo-inline-narrow.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(slider).toHaveCSS('width', '74px');
    const desktopFirst = (await toggle.boundingBox())!;
    const desktopLast = (await sync.boundingBox())!;
    expect(desktopLast.x + desktopLast.width - desktopFirst.x).toBeLessThanOrEqual(305);
    await page.screenshot({ path: testInfo.outputPath('demo-inline-desktop.png') });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    await page.locator('#btn-demo-next-track').click();
    await expect.poll(() => readState(page, 'demo.currentTrackIndex')).toBe(1);
    await expect.poll(() => readState(page, 'demo.loading')).toBe(false);
    await expectExpanded(page, true);
    await toggle.click();
    await expectExpanded(page, false);
    await expect(page.locator('.demo-track-title')).toBeVisible();
    await expect(page.locator('.demo-track-artist')).toBeVisible();
    await expect(controls).toBeHidden();
    await toggle.click();
    await expectExpanded(page, true);
    await page.keyboard.press('Escape');
    await expectExpanded(page, false);
    await expect(toggle).toBeFocused();
    await toggle.click();
    await page.locator('[data-demo-step="2"]').click();
    await expectExpanded(page, false);

    await toggle.click();
    await sync.click();
    // Owner decisions (2026-10-28 and 2026-12-30): a 240px landscape screen
    // shows the whole panel without scrolling. It fills the height, its two
    // buttons attached to its edges, and they give up what is missing.
    const scrollBody = panel.locator('.sync-scroll-body');
    await expect(panel).toHaveCSS('opacity', '1');
    await expect(panel).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    // From here on every screen shows at once where the panel ends up
    // (e2e/window-fit.test.ts covers the way there).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 844, height: 240 });
    await expect
      .poll(() => scrollBody.evaluate((element) => element.scrollHeight <= element.clientHeight))
      .toBe(true);
    await expect(scrollBody).not.toHaveClass(/has-scroll-overflow/);
    await expect
      .poll(async () => {
        const { y, height } = (await panel.boundingBox())!;
        return [y, height];
      })
      .toEqual([0, 240]);
    const fitted = (await panel.boundingBox())!;
    const [reset, done] = [
      (await page.locator('#btn-auto-sync').boundingBox())!,
      (await page.locator('#btn-sync-done').boundingBox())!,
    ];
    expect(reset.x).toBeCloseTo(fitted.x, 0);
    expect(done.x).toBeCloseTo(reset.x + reset.width, 0);
    expect(done.x + done.width).toBeCloseTo(fitted.x + fitted.width, 0);
    for (const button of [reset, done]) {
      expect(button.height).toBeGreaterThan(44);
      expect(button.height).toBeLessThan(56);
      expect(button.y + button.height).toBeCloseTo(240, 0);
    }
    await page.screenshot({ path: testInfo.outputPath('demo-inline-sync-landscape.png') });
    // A shorter screen still scrolls the body while the pair stays put.
    await page.setViewportSize({ width: 844, height: 200 });
    await expect
      .poll(() => scrollBody.evaluate((element) => element.scrollHeight > element.clientHeight))
      .toBe(true);
    const bounds = (await panel.boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(200);
    await expect(scrollBody).toHaveClass(/has-scroll-overflow/);
    const footer = panel.locator('.sync-bottom-row');
    const footerBeforeScroll = (await footer.boundingBox())!;
    await scrollBody.hover();
    await page.mouse.wheel(0, 220);
    await expect.poll(() => scrollBody.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect((await footer.boundingBox())!.y).toBe(footerBeforeScroll.y);
    await page.screenshot({ path: testInfo.outputPath('demo-inline-sync-landscape-scroll.png') });
    await page.locator('#btn-sync-done').click();
    await expectExpanded(page, true);
    await emit(page, 'demo:request-exit');
    await expect.poll(() => readState(page, 'demo.active')).toBe(false);
    await expectExpanded(page, false);
    await expectDemoHidden(page);
    expect(await readState(page, 'sync.localOffset')).toBeCloseTo(-0.321, 4);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectDemoHidden(page);
    await emit(page, 'demo:enter');
    await expect.poll(() => readState(page, 'demo.loading')).toBe(false);
    await expectExpanded(page, false);
    await expect(page.locator('.demo-track-title')).toBeVisible();
    await expect(page.locator('.demo-track-artist')).toBeVisible();
    await toggle.click();
    await sync.click();
    await expect(editor).toHaveText('-321');
    await page.locator('#btn-auto-sync').click();
    await expect.poll(() => readState(page, 'sync.localOffset')).toBe(0);
    await page.locator('#btn-sync-done').click();
  });
}

test('keeps the manual sync value field in view while the keyboard is open on short screens', async ({
  page,
}, testInfo) => {
  // The panel's short-screen steps carry no keyboard-open guard, so raising
  // the keyboard from the value field never resizes the panel around it.
  await page.setViewportSize({ width: 390, height: 844 });
  await enterDemo(page);
  const root = page.locator('html');
  const panel = page.locator('#manual-sync-overlay .sync-glass-panel');
  const editor = page.locator('#manual-sync-value');
  await page.locator('#btn-demo-settings').click();
  await page.locator('#btn-demo-sync').click();
  await expect(panel).toHaveCSS('opacity', '1');
  await expect(panel).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  const layout = () =>
    page.evaluate(
      () =>
        new Promise<Record<'panel' | 'body' | 'editor' | 'pair', { top: number; bottom: number }>>(
          (resolve) => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const box = (selector: string) => {
                  const rect = document.querySelector(selector)!.getBoundingClientRect();
                  return { top: rect.top, bottom: rect.bottom };
                };
                resolve({
                  panel: box('#manual-sync-overlay .sync-glass-panel'),
                  body: box('#manual-sync-overlay .sync-scroll-body'),
                  editor: box('#manual-sync-value'),
                  pair: box('#manual-sync-overlay .sync-bottom-row'),
                });
              }),
            );
          },
        ),
    );

  // From here on every screen shows at once where the panel ends up
  // (e2e/window-fit.test.ts covers the way there).
  await page.emulateMedia({ reducedMotion: 'reduce' });

  // A 568x320 landscape phone: the field and the pair stay where they are.
  await page.setViewportSize({ width: 568, height: 320 });
  await editor.focus();
  const landscape = await layout();
  await root.evaluate((element) => element.classList.add('keyboard-open'));
  const landscapeKeyboard = await layout();
  await root.evaluate((element) => element.classList.remove('keyboard-open'));
  expect(landscapeKeyboard.editor).toEqual(landscape.editor);
  expect(landscapeKeyboard.pair).toEqual(landscape.pair);

  // A browser whose keyboard shrinks the layout viewport (the viewport meta
  // has no interactive-widget) takes a 360x640 phone to 360x330 while the
  // value is edited. The field must stay whole inside the screen and the
  // panel's body; how far it moves is recorded.
  await page.setViewportSize({ width: 360, height: 640 });
  await editor.focus();
  const portrait = await layout();
  // A keyboard that covers the page instead (src/core/platform.ts) leaves a
  // 360x640 phone 340px: the title, the field, the nudges and the pair all
  // stay in view there, and the panel keeps 12px from both ends.
  const cover = (overlap: number) =>
    root.evaluate((element, height) => {
      element.classList.toggle('keyboard-open', height > 0);
      element.style.setProperty('--keyboard-overlap', `${height}px`);
    }, overlap);
  await cover(300);
  const covered = await layout();
  const nudges = (await page.locator('#manual-sync-overlay .sync-nudge-row').boundingBox())!;
  await page.screenshot({ path: testInfo.outputPath('demo-sync-keyboard-covering.png') });
  await cover(0);
  // The narrowest phone with a two-line title and a stacked pair, as in Tamil:
  // the field stays whole and the panel scrolls to the pair.
  await page.setViewportSize({ width: 320, height: 568 });
  const setCopy = (title: string, reset: string) =>
    page.evaluate(
      ([titleText, resetText]) => {
        document.getElementById('manual-sync-title')!.textContent = titleText!;
        document.getElementById('btn-auto-sync')!.textContent = resetText!;
      },
      [title, reset],
    );
  await setCopy('Manual sync of the sound (ms)', 'Den Wert auf null zurücksetzen');
  await cover(300);
  const stacked = await layout();
  await cover(0);
  await setCopy('Manual sync (ms)', 'Reset');
  await page.setViewportSize({ width: 360, height: 640 });
  // Two rows of 44px.
  expect(stacked.pair.bottom - stacked.pair.top).toBeGreaterThanOrEqual(88);
  expect(stacked.editor.top).toBeGreaterThanOrEqual(stacked.body.top);
  expect(stacked.editor.bottom).toBeLessThanOrEqual(stacked.body.bottom);
  expect(stacked.editor.bottom).toBeLessThanOrEqual(stacked.panel.bottom);
  expect(covered.panel.top).toBeGreaterThanOrEqual(12);
  expect(covered.panel.bottom).toBeLessThanOrEqual(340 - 12);
  expect(covered.editor.top).toBeGreaterThanOrEqual(covered.body.top);
  expect(nudges.y + nudges.height).toBeLessThanOrEqual(covered.body.bottom);
  expect(covered.pair.bottom).toBeLessThanOrEqual(covered.panel.bottom);
  await page.setViewportSize({ width: 360, height: 330 });
  await root.evaluate((element) => element.classList.add('keyboard-open'));
  const shrunk = await layout();
  await root.evaluate((element) => element.classList.remove('keyboard-open'));
  await testInfo.attach('manual sync value field with the keyboard open', {
    body: JSON.stringify(
      {
        landscape,
        landscapeKeyboard,
        portrait,
        shrunk,
        editorMoved: shrunk.editor.top - portrait.editor.top,
      },
      null,
      2,
    ),
    contentType: 'application/json',
  });
  expect(shrunk.editor.top).toBeGreaterThanOrEqual(0);
  expect(shrunk.editor.bottom).toBeLessThanOrEqual(330);
  expect(shrunk.editor.top).toBeGreaterThanOrEqual(shrunk.body.top);
  expect(shrunk.editor.bottom).toBeLessThanOrEqual(shrunk.body.bottom);
  expect(shrunk.body.top).toBeGreaterThanOrEqual(shrunk.panel.top);
  expect(shrunk.body.bottom).toBeLessThanOrEqual(shrunk.panel.bottom);
  await page.screenshot({ path: testInfo.outputPath('demo-sync-keyboard-portrait.png') });
  await page.locator('#btn-sync-done').click();
});

test('demo virtual effects stay reflected in settings after enabling and disabling them', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page);

  for (const enabled of [true, false]) {
    await test.step(`${enabled ? 'enable' : 'disable'} effects in demo and retain their settings`, async () => {
      if (!enabled) {
        await emit(page, 'demo:enter');
        await expect.poll(() => readState(page, 'demo.active')).toBe(true);
        await expect.poll(() => readState(page, 'demo.loading')).toBe(false);
        await expect(page.locator('.demo-track-title')).toBeVisible();
      }
      await page.locator('[data-demo-step="3"]').click();
      for (const effect of ['bass', 'treble', 'surround']) {
        const button = page.locator(`[data-demo-effect="${effect}"]`);
        await expect(button).toHaveAttribute('aria-pressed', String(!enabled));
        await button.click();
        await expect(button).toHaveAttribute('aria-pressed', String(enabled));
      }

      await page.locator('[data-demo-next]').click();
      await page.locator('[data-demo-exit]').click();
      await expect.poll(() => readState(page, 'demo.active')).toBe(false);
      await expectDemoHidden(page);
      await navigateToTab(page, 'settings');
      await navigateToSubtab(page, 'audio');

      // Normal demo completion deliberately retains the chosen audio effects.
      // Assert both the retained state and the visible controls: state alone
      // misses a stale Off chip even while the effects remain audible.
      await expect.poll(() => readState(page, 'audio.virtualBass')).toBe(enabled ? 0.6 : 0);
      await expect.poll(() => readState(page, 'audio.exciter')).toBe(enabled);
      await expect.poll(() => readState(page, 'audio.stereoWidth')).toBe(enabled ? 1.2 : 1);
      for (const effect of ['bass', 'treble', 'surround', 'off']) {
        const selected = effect === 'off' ? !enabled : enabled;
        const chip = page.locator(`#grid-virtual-effects [data-virtual-effect="${effect}"]`);
        await expect(chip).toBeVisible();
        await expect(chip).toHaveAttribute('aria-pressed', String(selected));
        if (selected) await expect(chip).toHaveClass(/active/);
        else await expect(chip).not.toHaveClass(/active/);
      }
    });
  }
});

test('demo speaker role stays reflected in main settings after returning from demo', async ({
  page,
}) => {
  await enterDemo(page);
  await page.locator('[data-demo-step="2"]').click();
  await page.locator('[data-demo-role="1"]').click();
  await expect.poll(() => readState(page, 'audio.channelMode')).toBe(1);
  await expect(page.locator('[data-demo-role="1"]')).toHaveAttribute('aria-pressed', 'true');

  await emit(page, 'demo:request-exit');
  await expect.poll(() => readState(page, 'demo.active')).toBe(false);
  await expectDemoHidden(page);
  await navigateToTab(page, 'settings');
  await navigateToSubtab(page, 'audio');
  await expect.poll(() => readState(page, 'audio.channelMode')).toBe(1);
  await expect(page.locator('#grid-standard [data-ch="1"]')).toBeVisible();
  await expect(page.locator('#grid-standard [data-ch="1"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#grid-standard [data-ch="0"]')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test('demo inline controls remain keyboard accessible with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await enterDemo(page);
  const toggle = page.locator('#btn-demo-settings');
  const controls = page.locator('#demo-inline-controls');
  await toggle.focus();
  await toggle.press('Enter');
  await expectExpanded(page, true);
  await expect(controls.locator('[data-demo-play]')).toBeEnabled();
  await page.keyboard.press('Tab');
  await expect(controls.locator('[data-demo-play]')).toBeFocused();
  const animatedDurations = await controls.evaluate((element) =>
    [element, element.parentElement!].flatMap((item) =>
      getComputedStyle(item)
        .transitionDuration.split(',')
        .map((value) => Number.parseFloat(value)),
    ),
  );
  expect(Math.max(...animatedDurations)).toBeLessThanOrEqual(0.01);
  await page.keyboard.press('Escape');
  await expectExpanded(page, false);
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(controls.locator('[data-demo-play]')).not.toBeFocused();
});

for (const direction of ['ltr', 'rtl'] as const) {
  test(`demo header holds settings and the track name alone on every step (${direction})`, async ({
    page,
  }) => {
    // Owner decision (2026-10-29, item 18): the header exit 9.0.20 added at
    // the top start goes. Steps 1 to 3 leave through Back, step 4 keeps Exit
    // Tour, and the header names the track without its album on one line.
    await page.setViewportSize({ width: 390, height: 844 });
    await enterDemo(page);
    if (direction === 'rtl') {
      await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
    }
    const header = page.locator('.demo-visual-stage .demo-track-header');
    const settings = page.locator('#btn-demo-settings');
    const title = page.locator('.demo-track-title');
    const stage = page.locator('.demo-visual-stage');
    await expect(page.locator('#btn-demo-exit')).toHaveCount(0);
    for (let step = 1; step <= 4; step += 1) {
      await expect(header.getByRole('button')).toHaveCount(1);
      await expect(header.getByRole('button')).toHaveAttribute('id', 'btn-demo-settings');
      await expect(title).toHaveText('Adventure');
      const settingsBox = (await settings.boundingBox())!;
      const stageBox = (await stage.boundingBox())!;
      if (direction === 'ltr') {
        expect(settingsBox.x - stageBox.x, `step ${step}`).toBeCloseTo(16, 0);
      } else {
        const stageRight = stageBox.x + stageBox.width;
        expect(stageRight - (settingsBox.x + settingsBox.width), `step ${step}`).toBeCloseTo(16, 0);
      }
      const lines = await title.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      });
      expect(lines, `step ${step} title lines`).toBe(1);
      expect((await header.boundingBox())!.height, `step ${step} header`).toBeCloseTo(76, 0);
      await expect(page.locator('[data-demo-exit]')).toBeVisible({ visible: step === 4 });
      if (step < 4) await page.locator('[data-demo-next]').click();
    }

    // The open settings pill grows from the opener at the start, as it did
    // before 9.0.20, and keeps the 74px volume slider.
    const settingsBox = (await settings.boundingBox())!;
    await settings.click();
    await expectExpanded(page, true);
    await expect(page.locator('#demo-volume-slider')).toHaveCSS('width', '74px');
    await expect
      .poll(async () => {
        const pill = (await page.locator('.demo-controls-pill').boundingBox())!;
        return direction === 'ltr'
          ? Math.round(pill.x - settingsBox.x)
          : Math.round(settingsBox.x + settingsBox.width - (pill.x + pill.width));
      })
      .toBe(0);
    await settings.click();
    await expectExpanded(page, false);

    await page.locator('[data-demo-exit]').click();
    await expect.poll(() => readState(page, 'demo.active')).toBe(false);
    await expectDemoHidden(page);
  });
}
