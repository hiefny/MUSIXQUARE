/**
 * E2E: the YouTube play prompt shows its keyboard focus ring on its pill, in
 * Chromium and in WebKit.
 *
 * When a browser refuses autoplay, the app covers the video with one button
 * (showYouTubeSyncOverlay in src/youtube/iframe.ts). The video clips a ring
 * drawn outside that button, so the pill in the middle, which shows hover and
 * press, carries the ring and the button draws none.
 *
 * The WebKit lane (playwright.webkit.config.ts) runs this spec as Safari on a
 * Mac. Forced colours are emulated in Chromium only.
 */
import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { useAnonymousAccountSession } from './helpers/context-factory.ts';
import { configureFakeYt, readFakeYtSnapshot } from './helpers/fake-yt.ts';
import { DESKTOP, emptySpot } from './helpers/focus-ring.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import { setupHostAndStart } from './helpers/setup-flow.ts';
import { navigateToTab } from './helpers/wait.ts';
import { installLocalYouTube, submitYouTubeSource } from './helpers/youtube-source.ts';

test.use({
  serviceWorkers: 'block',
  // A keyboard user: the WebKit lane's iPhone becomes Safari on a Mac.
  hasTouch: false,
  isMobile: false,
  userAgent: async ({ browserName }, use) => {
    await use(browserName === 'webkit' ? devices['Desktop Safari'].userAgent : undefined);
  },
});

/**
 * Picks a video whose scripted playback is refused, so the app asks for a tap.
 * Chromium creates a room. The WebKit lane sets up no local PeerJS sessions,
 * so there the page takes the host's role without one.
 */
async function openPrompt(page: Page, browserName: string): Promise<Locator> {
  // No request leaves this machine: the player and the title are stand-ins.
  await page.route(
    (url) => /^https?:$/u.test(url.protocol) && url.hostname !== '127.0.0.1',
    (route) => route.abort(),
  );
  await installLocalYouTube(page);
  await page.setViewportSize(DESKTOP);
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
  await configureFakeYt(page, { blockAutoplay: true });
  await submitYouTubeSource(page, 'https://www.youtube.com/watch?v=FAKEVID0001');
  const prompt = page.locator('.video-wrapper > #youtube-ios-sync-overlay');
  await expect(prompt).toBeVisible();
  return prompt;
}

/** Reaches the prompt the way a keyboard user does: Tab from the control before it. */
async function tabToPrompt(page: Page, prompt: Locator): Promise<void> {
  await prompt.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(prompt).not.toBeFocused();
  await page.keyboard.press('Tab');
  await expect(prompt).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-keyboard-navigation', 'on');
}

interface PromptRing {
  readonly button: string;
  readonly pill: string;
  /** The least room between the ring's outer edge and the video's edges. */
  readonly room: number;
  /** Lines the pill's label takes. */
  readonly lines: number;
}

async function promptRing(prompt: Locator): Promise<PromptRing> {
  return prompt.evaluate((button) => {
    const pill = button.querySelector<HTMLElement>(':scope > .dialog-primary')!;
    const outline = (element: Element): string => {
      const css = getComputedStyle(element);
      return css.outlineStyle === 'none'
        ? 'none'
        : `${css.outlineStyle} ${css.outlineWidth} ${css.outlineOffset} ${css.outlineColor}`;
    };
    const css = getComputedStyle(pill);
    const reach = Number.parseFloat(css.outlineWidth) + Number.parseFloat(css.outlineOffset);
    const box = pill.getBoundingClientRect();
    const video = button.closest('.video-wrapper')!.getBoundingClientRect();
    const text = document.createTreeWalker(pill, NodeFilter.SHOW_TEXT);
    const tops = new Set<number>();
    while (text.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(text.currentNode);
      for (const line of range.getClientRects()) tops.add(Math.round(line.top));
    }
    return {
      button: outline(button),
      pill: outline(pill),
      room: Math.min(
        box.left - reach - video.left,
        box.top - reach - video.top,
        video.right - box.right - reach,
        video.bottom - box.bottom - reach,
      ),
      lines: tops.size,
    };
  });
}

/** `color` as the page computes it, in the notation getComputedStyle returns. */
async function computedColor(page: Page, color: string): Promise<string> {
  return page.evaluate((value) => {
    const probe = document.createElement('span');
    probe.style.color = value;
    document.body.append(probe);
    const computed = getComputedStyle(probe).color;
    probe.remove();
    return computed;
  }, color);
}

test('Tab to the prompt rings its pill, a pointer press takes the ring away, and Enter plays', async ({
  page,
  browserName,
}) => {
  test.setTimeout(90_000);
  const prompt = await openPrompt(page, browserName);
  await tabToPrompt(page, prompt);
  const primary = await computedColor(page, 'var(--primary)');
  const ringed = await promptRing(prompt);
  expect(ringed).toMatchObject({ button: 'none', pill: `solid 2px 2px ${primary}` });
  expect(ringed.room).toBeGreaterThanOrEqual(0);

  // Focus that script gives after a pointer press is not keyboard navigation.
  // The Shift press makes Chromium take that focus for keyboard focus, so the
  // app's own mark is what keeps the ring away. WebKit drops it by itself.
  const spot = await emptySpot(page, '#tab-play');
  await page.mouse.click(spot.x, spot.y);
  await page.keyboard.press('Shift');
  await prompt.focus();
  await expect(prompt).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-keyboard-navigation', 'off');
  if (browserName === 'chromium') {
    expect(await prompt.evaluate((button) => button.matches(':focus-visible'))).toBe(true);
  }
  expect(await promptRing(prompt)).toMatchObject({ button: 'none', pill: 'none' });

  await tabToPrompt(page, prompt);
  await configureFakeYt(page, { blockAutoplay: false });
  await page.keyboard.press('Enter');
  await expect(prompt).toHaveCount(0);
  await expect.poll(async () => (await readFakeYtSnapshot(page))?.state).toBe(1);
});

test('the ring stays inside the video at every size, around a wrapped label and in fallback fullscreen', async ({
  page,
  browserName,
}) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.setItem('musixquare-lang', 'ru');
    // A browser without element fullscreen, where the app fills the page itself.
    for (const name of ['requestFullscreen', 'webkitRequestFullscreen']) {
      Object.defineProperty(Element.prototype, name, { configurable: true, value: undefined });
    }
  });
  const prompt = await openPrompt(page, browserName);
  await tabToPrompt(page, prompt);
  const expectRingInside = async (label: string): Promise<PromptRing> => {
    const ringed = await promptRing(prompt);
    expect(ringed, label).toMatchObject({
      button: 'none',
      pill: expect.stringMatching(/^solid 2px 2px /u),
    });
    expect(ringed.room, label).toBeGreaterThanOrEqual(0);
    return ringed;
  };
  for (const [width, height] of [
    [1360, 860],
    [844, 390],
    [390, 844],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(async () => (await prompt.boundingBox())!.width, { message: `${width}x${height}` })
      .toBeLessThanOrEqual(width);
    await expectRingInside(`${width}x${height}`);
  }
  expect((await expectRingInside('320x568')).lines).toBe(2);

  await page.evaluate(() => document.getElementById('btn-fullscreen')!.click());
  await expect(page.locator('.video-wrapper')).toHaveClass(/\bfake-fullscreen\b/u);
  await expect(prompt).toBeFocused();
  await expectRingInside('fallback fullscreen');
});

test('forced colours draw the ring of the other controls on the pill', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Forced colours are emulated in Chromium only');
  test.setTimeout(90_000);
  const prompt = await openPrompt(page, browserName);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active', colorScheme });
    await tabToPrompt(page, prompt);
    const highlight = await computedColor(page, 'Highlight');
    const ringed = await promptRing(prompt);
    expect(ringed, colorScheme).toMatchObject({
      button: 'none',
      pill: `solid 3px 2px ${highlight}`,
    });
    expect(ringed.room, colorScheme).toBeGreaterThanOrEqual(0);

    // After a pointer press the button shows its resting system edge only,
    // also when the browser takes the focus for keyboard focus (the Shift).
    const spot = await emptySpot(page, '#tab-play');
    await page.mouse.click(spot.x, spot.y);
    await page.keyboard.press('Shift');
    await prompt.focus();
    await expect(prompt).toBeFocused();
    await expect(page.locator('html')).toHaveAttribute('data-keyboard-navigation', 'off');
    expect(await prompt.evaluate((button) => button.matches(':focus-visible'))).toBe(true);
    await expect
      .poll(() => promptRing(prompt), { message: colorScheme })
      .toMatchObject({ button: expect.stringMatching(/^solid 1px -1px /u), pill: 'none' });
  }
});
