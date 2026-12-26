import { expect, test, type Page } from '@playwright/test';
import { injectPeerServer } from './helpers/peer-server.ts';
import { setupHostAndStart } from './helpers/setup-flow.ts';
import { installFakeYt } from './helpers/fake-yt.ts';
import {
  getPageErrors,
  trackPageErrors,
  useAnonymousAccountSession,
} from './helpers/context-factory.ts';
import { readState, waitForPlaylistCount } from './helpers/wait.ts';

// --danger-foreground in both default themes (#ff3b30).
const DANGER = 'rgb(255, 59, 48)';

const RESULTS = [
  { videoId: '9bZkp7q19f0', title: 'Gangnam Style', channelTitle: 'PSY' },
  {
    videoId: 'dQw4w9WgXcQ',
    title: 'A longer video title that wraps onto two lines in the search result row',
    channelTitle: 'MUSIXQUARE test channel',
  },
  { videoId: 'bnh70V0yu2s', title: 'Third search result', channelTitle: 'Test artist' },
  { videoId: 'abcdefghijk', title: 'Fourth search result', channelTitle: 'Test artist' },
  { videoId: 'lmnopqrstuv', title: 'Fifth search result', channelTitle: 'Test artist' },
];

async function openSearch(page: Page): Promise<void> {
  await page.locator('#btn-media-source').click();
  await page.locator('#btn-youtube-source').click();
  await expect(page.locator('#youtube-url-overlay')).toBeVisible();
  await expect(page.locator('#youtube-url-input')).toBeFocused();
}

async function readRows(page: Page) {
  return page.locator('#youtube-search-results .yt-search-result').evaluateAll((rows) =>
    rows.map((row) => {
      const bounds = row.getBoundingClientRect();
      return ['.yt-search-thumb', '.yt-search-title', '.yt-search-channel'].map((selector) => {
        const element = row.querySelector(selector)!;
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        // The text's own box: its margin takes the padding back.
        const above = Number.parseFloat(style.paddingTop);
        const below = Number.parseFloat(style.paddingBottom);
        return {
          rowHeight: bounds.height,
          x: rect.x - bounds.x,
          y: rect.y - bounds.y + above,
          width: rect.width,
          height: rect.height - above - below,
          lineHeight: Number.parseFloat(style.lineHeight),
        };
      });
    }),
  );
}

test.describe('YouTube search loading and quick add', () => {
  test.beforeEach(async ({ page }) => {
    trackPageErrors(page);
    await injectPeerServer(page);
    // No live YouTube/account service is required by these interaction tests.
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (!['http:', 'https:'].includes(url.protocol)) return route.continue();
      if (['127.0.0.1', 'localhost'].includes(url.hostname)) return route.continue();
      return route.abort();
    });
    await useAnonymousAccountSession(page);
    await installFakeYt(page);
    await page.route('https://i.ytimg.com/**', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#4080ed"/></svg>',
      }),
    );
    await page.route('https://www.youtube.com/oembed**', (route) =>
      route.fulfill({ json: { title: 'Fixture video', author_name: 'Fixture channel' } }),
    );
    await setupHostAndStart(page);
  });

  test.afterEach(async ({ page }) => {
    expect(getPageErrors(page).map((error) => error.message)).toEqual([]);
  });

  test('keeps the empty editable input in both directions of the modal Tab cycle', async ({
    page,
  }) => {
    const opener = page.locator('#btn-media-source');
    await opener.focus();
    await page.keyboard.press('Enter');
    const sourceOverlay = page.locator('#media-source-overlay');
    await expect(sourceOverlay).toHaveClass(/\bactive\b/);
    await expect(sourceOverlay).toBeVisible();
    await expect(page.locator('#btn-local-file')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#btn-youtube-source')).toBeFocused();
    await page.keyboard.press('Enter');
    const input = page.locator('#youtube-url-input');
    const cancel = page.locator('#btn-yt-cancel');
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute('data-placeholder', 'https://youtube.com/…');
    const status = page.locator('#youtube-preview-status');
    const idleText = await status.textContent();
    await input.fill('Gangnam Style');
    await expect(status).toHaveAttribute('data-i18n', 'youtube.search_prompt');
    await input.fill('');
    await expect(status).toHaveAttribute('data-i18n', 'youtube.enter_link_prompt');
    await expect(status).toHaveText(idleText!);
    await page.keyboard.press('Tab');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(input).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(input).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
  });

  for (const viewport of [
    { name: 'desktop', width: 1280, height: 800, rtl: false },
    { name: 'mobile', width: 390, height: 844, rtl: false },
    { name: 'mobile RTL light reduced motion', width: 390, height: 844, rtl: true },
  ]) {
    test(`${viewport.name}: skeleton keeps row geometry and Enter searches then adds once`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      if (viewport.rtl) {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.evaluate(() => {
          document.documentElement.dir = 'rtl';
          document.documentElement.dataset.theme = 'light';
        });
      }
      await openSearch(page);
      let releaseSearch!: () => void;
      const pending = new Promise<void>((resolve) => {
        releaseSearch = resolve;
      });
      let requests = 0;
      await page.route('**/api/youtube-search?**', async (route) => {
        requests++;
        await pending;
        await route.fulfill({ json: { results: RESULTS } });
      });
      const input = page.locator('#youtube-url-input');
      const results = page.locator('#youtube-search-results');
      try {
        await input.fill('Gangnam Style');
        await input.press('Enter');
        await expect(results).toHaveAttribute('aria-busy', 'true');
        await expect(results.locator('.yt-search-skeleton')).toHaveCount(5);
        await expect(results.locator('button')).toHaveCount(0);
        await expect(page.locator('#youtube-play-btn')).toBeDisabled();
        if (viewport.rtl) {
          expect(
            await results
              .locator('.yt-skeleton-block')
              .first()
              .evaluate((element) => getComputedStyle(element).animationName),
          ).toBe('none');
        }
        const skeletonRows = await readRows(page);
        await page.screenshot({ path: testInfo.outputPath('search-loading.png') });
        await input.press('Enter');
        await input.dispatchEvent('keydown', { key: 'Enter', repeat: true });
        expect(await readState(page, 'playlist.items')).toEqual([]);
        expect(requests).toBe(1);
        releaseSearch();
        await expect(results.locator('button')).toHaveCount(RESULTS.length);
        await expect(results).not.toHaveAttribute('aria-busy', 'true');
        const actualRows = await readRows(page);
        for (let row = 0; row < skeletonRows.length; row++) {
          for (let part = 0; part < skeletonRows[row]!.length; part++) {
            // Preserve row/thumbnail geometry while allowing the title and channel
            // to stay together when the loaded title only needs one line.
            for (const key of ['rowHeight', 'x', 'width'] as const) {
              expect(actualRows[row]![part]![key]).toBeCloseTo(skeletonRows[row]![part]![key], 1);
            }
          }
          const [thumb, title, channel] = actualRows[row]!;
          expect(thumb!.y).toBeCloseTo(skeletonRows[row]![0]!.y, 1);
          expect(thumb!.height).toBeCloseTo(skeletonRows[row]![0]!.height, 1);
          expect(channel!.y - title!.y - title!.height).toBeCloseTo(4, 1);
          expect((title!.y + channel!.y + channel!.height) / 2).toBeCloseTo(
            thumb!.y + thumb!.height / 2,
            1,
          );
        }
        expect(actualRows[0]![1]!.height).toBeCloseTo(actualRows[0]![1]!.lineHeight, 1);
        if (viewport.width < 500) {
          expect(actualRows[1]![1]!.height).toBeCloseTo(actualRows[1]![1]!.lineHeight * 2, 1);
        }
        await page.screenshot({ path: testInfo.outputPath('search-results.png') });
        await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
        await input.dispatchEvent('keydown', { key: 'Enter', repeat: true });
        expect(await readState(page, 'playlist.items')).toEqual([]);
        await input.press('Enter');
        await waitForPlaylistCount(page, 1);
        const items = (await readState(page, 'playlist.items')) as Array<{ videoId: string }>;
        expect(items[0]?.videoId).toBe(RESULTS[0]!.videoId);
        expect(requests).toBe(1);
        await expect(page.locator('#youtube-url-overlay')).not.toBeVisible();
      } finally {
        releaseSearch();
      }
    });
  }

  for (const action of ['Enter', 'double click'] as const) {
    test(`selected result ${action} adds that result exactly once`, async ({ page }) => {
      await page.route('**/api/youtube-search?**', (route) =>
        route.fulfill({ json: { results: RESULTS } }),
      );
      await openSearch(page);
      await page.locator('#youtube-url-input').fill('Selected video');
      await page.locator('#youtube-url-input').press('Enter');
      const chosen = page.locator('#youtube-search-results button').nth(1);
      await expect(chosen).toBeVisible();
      if (action === 'Enter') {
        await chosen.click();
        expect(await readState(page, 'playlist.items')).toEqual([]);
        await chosen.press('Enter');
      } else {
        await chosen.dblclick();
      }
      await waitForPlaylistCount(page, 1);
      const items = (await readState(page, 'playlist.items')) as Array<{ videoId: string }>;
      expect(items[0]?.videoId).toBe(RESULTS[1]!.videoId);
      await expect(page.locator('#youtube-url-overlay')).not.toBeVisible();
    });
  }

  // Owner decision (2026-11-03, the input system): the big button reads
  // Search while a query is typed and nothing is picked, Please wait... while
  // the search runs and Add to playlist once a result is picked.
  test('the big button searches a typed query, then adds the first result once', async ({
    page,
  }) => {
    let releaseSearch!: () => void;
    const pending = new Promise<void>((resolve) => {
      releaseSearch = resolve;
    });
    let requests = 0;
    await page.route('**/api/youtube-search?**', async (route) => {
      requests++;
      await pending;
      await route.fulfill({ json: { results: RESULTS } });
    });
    await openSearch(page);
    const input = page.locator('#youtube-url-input');
    const primary = page.locator('#youtube-play-btn');
    const results = page.locator('#youtube-search-results');
    try {
      await expect(primary).toHaveText('Add to playlist');
      await expect(primary).toBeDisabled();
      await input.fill('Big button search');
      await expect(primary).toHaveText('Search');
      await expect(primary).toBeEnabled();
      await primary.click();
      await expect(primary).toHaveText('Please wait...');
      await expect(primary).toBeDisabled();
      await expect(primary).toHaveAttribute('aria-busy', 'true');
      await expect(results).toHaveAttribute('aria-busy', 'true');
      // The request leaves after the busy state is drawn.
      await expect.poll(() => requests).toBe(1);
      releaseSearch();
      await expect(results.locator('button')).toHaveCount(RESULTS.length);
      await expect(primary).toHaveText('Add to playlist');
      await expect(primary).toBeEnabled();
      await expect(primary).not.toHaveAttribute('aria-busy', 'true');

      // An edit clears the results and offers the search again.
      await input.fill('Big button search live');
      await expect(primary).toHaveText('Search');
      await expect(results).toBeHidden();
      await input.fill('Big button search');
      await expect(primary).toHaveText('Search');
      // The cached search settles before the second tap of a double tap, which
      // must not add the first result.
      await primary.dblclick();
      await expect(results.locator('button')).toHaveCount(RESULTS.length);
      await expect(primary).toHaveText('Add to playlist');
      expect(await readState(page, 'playlist.items')).toEqual([]);
      await primary.click();
      await waitForPlaylistCount(page, 1);
      const items = (await readState(page, 'playlist.items')) as Array<{ videoId: string }>;
      expect(items.map((item) => item.videoId)).toEqual([RESULTS[0]!.videoId]);
      expect(requests).toBe(1);
      await expect(page.locator('#youtube-url-overlay')).not.toBeVisible();
    } finally {
      releaseSearch();
    }
  });

  // A search disables the button that started it, and Chromium then moves
  // focus to the page. The magnifier and the big button take keyboard focus
  // back once they can act again, so the next Enter acts on the results.
  test('keyboard focus returns to the magnifier and the big button after a search', async ({
    page,
  }) => {
    let releaseSearch!: () => void;
    let pending = Promise.resolve();
    const holdSearch = (): void => {
      pending = new Promise<void>((resolve) => {
        releaseSearch = resolve;
      });
    };
    holdSearch();
    let requests = 0;
    await page.route('**/api/youtube-search?**', async (route) => {
      requests++;
      await pending;
      await route.fulfill({ json: { results: RESULTS } });
    });
    await openSearch(page);
    // Opening the sheet arms a one-shot timer (100 ms after its transition)
    // that puts focus in the box when nothing holds it. Let it pass first: a
    // person cannot type and reach a button that fast, but this row can, and
    // the timer would then take the focus a disabled button drops.
    await page.waitForTimeout(500);
    const input = page.locator('#youtube-url-input');
    const primary = page.locator('#youtube-play-btn');
    const magnifier = page.locator('#youtube-search-btn');
    const results = page.locator('#youtube-search-results');
    try {
      await input.fill('Keyboard search');
      await expect(magnifier).toBeEnabled();
      await magnifier.focus();
      await page.keyboard.press('Enter');
      await expect(results).toHaveAttribute('aria-busy', 'true');
      await expect(magnifier).toBeDisabled();
      await expect(magnifier).not.toBeFocused();
      releaseSearch();
      await expect(results.locator('button')).toHaveCount(RESULTS.length);
      await expect(magnifier).toBeFocused();

      holdSearch();
      await input.fill('Keyboard search again');
      await expect(primary).toHaveText('Search');
      await primary.focus();
      await page.keyboard.press('Enter');
      await expect(primary).toHaveText('Please wait...');
      await expect(primary).toBeDisabled();
      await expect(primary).not.toBeFocused();
      releaseSearch();
      await expect(primary).toHaveText('Add to playlist');
      await expect(primary).toBeFocused();
      expect(await readState(page, 'playlist.items')).toEqual([]);
      await page.keyboard.press('Enter');
      await waitForPlaylistCount(page, 1);
      const items = (await readState(page, 'playlist.items')) as Array<{ videoId: string }>;
      expect(items.map((item) => item.videoId)).toEqual([RESULTS[0]!.videoId]);
      expect(requests).toBe(2);
      await expect(page.locator('#youtube-url-overlay')).not.toBeVisible();
    } finally {
      releaseSearch();
    }
  });

  test('search failure removes skeleton and allows a fresh search', async ({ page }) => {
    let requests = 0;
    await page.route('**/api/youtube-search?**', (route) => {
      requests++;
      return requests === 1
        ? route.fulfill({ status: 500, json: { error: 'fixture failure' } })
        : route.fulfill({ json: { results: RESULTS } });
    });
    await openSearch(page);
    const input = page.locator('#youtube-url-input');
    await input.fill('Retry search');
    await input.press('Enter');
    const status = page.locator('#youtube-preview-status');
    await expect(status).toHaveAttribute('data-i18n', 'youtube.search_failed');
    await expect(page.locator('.yt-search-skeleton')).toHaveCount(0);
    await expect(page.locator('#youtube-search-results')).not.toHaveAttribute('aria-busy', 'true');
    // A failed search paints only the line; the box and the button offer it again.
    await expect(status).toHaveClass(/\berror\b/);
    await expect(status).toHaveCSS('color', DANGER);
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#youtube-play-btn')).toHaveText('Search');
    await expect(page.locator('#youtube-play-btn')).toBeEnabled();
    await input.press('Enter');
    await expect(page.locator('#youtube-search-results button')).toHaveCount(RESULTS.length);
    expect(requests).toBe(2);
  });

  test('an overlong video ID is rejected before a corrected URL adds its exact video', async ({
    page,
  }) => {
    await openSearch(page);
    const input = page.locator('#youtube-url-input');
    await input.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQx');
    const status = page.locator('#youtube-preview-status');
    const wrapper = page.locator('#youtube-url-overlay .yt-search-input-wrapper');
    await expect(status).toHaveAttribute('data-i18n', 'youtube.invalid_link');
    // An invalid link is a wrong value: the line and the underline turn red.
    await expect(status).toHaveClass(/\berror\b/);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(wrapper).toHaveCSS('border-bottom-color', DANGER);
    await input.press('Enter');
    await expect(page.locator('#youtube-play-btn')).toBeDisabled();
    await expect(page.locator('#youtube-url-overlay')).toBeVisible();
    expect(await readState(page, 'playlist.items')).toEqual([]);

    await input.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12');
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await expect(wrapper).not.toHaveCSS('border-bottom-color', DANGER);
    await expect(page.locator('#youtube-play-btn')).toBeEnabled();
    await input.press('Enter');
    await expect
      .poll(() => readState(page, 'playlist.items'))
      .toEqual([expect.objectContaining({ videoId: 'dQw4w9WgXcQ' })]);
    await expect(page.locator('#youtube-url-overlay')).not.toBeVisible();
  });
});
