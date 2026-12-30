/**
 * Every row a person can see keeps its text. Safari drew no text in a row that
 * lost the focus while `content-visibility: auto` let the browser skip rows
 * outside the view: the language chosen before went blank as soon as another
 * was tapped (iPhone, App 9.0.883 to 9.0.890). No room: WebKit has no WebRTC
 * here.
 */
import { expect, test, type Page } from '@playwright/test';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import { navigateToTab, waitForPlaylistCount } from './helpers/wait.ts';

async function openApp(page: Page, language = 'ko'): Promise<void> {
  await page.addInitScript((lang) => localStorage.setItem('musixquare-lang', lang), language);
  await injectPeerServer(page);
  await page.goto('/');
  await waitForBootstrapReady(page);
}

/** The rows in view whose content the browser does not draw. */
async function blankRows(page: Page, scroller: string, row: string): Promise<string[]> {
  // A row that lost the focus went blank within a few frames.
  await page.waitForTimeout(400);
  return page.evaluate(
    ([scrollerSelector, rowSelector]) => {
      const view = document.querySelector(scrollerSelector!)!.getBoundingClientRect();
      const rows = [...document.querySelectorAll<HTMLElement>(rowSelector!)].filter((element) => {
        const box = element.getBoundingClientRect();
        return box.height > 0 && box.bottom > view.top && box.top < view.bottom;
      });
      if (rows.length < 4) throw new Error(`Only ${rows.length} rows in view`);
      return rows
        .filter(
          (element) => !element.firstElementChild!.checkVisibility({ contentVisibilityAuto: true }),
        )
        .map((element) => element.textContent!.replace(/\s+/gu, ' ').trim());
    },
    [scroller, row],
  );
}

test('the language chosen before stays readable in the list', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-setup-language-trigger]:visible').first().click();
  await expect(page.locator('#language-dialog-overlay')).toHaveClass(/show/);
  const blank = () => blankRows(page, '#language-list', '.language-option[data-lang]');
  expect(await blank(), 'as the window opens').toEqual([]);
  for (const code of ['ja', 'en', 'ko', 'ko']) {
    const option = page.locator(`.language-option[data-lang="${code}"]`);
    await option.click();
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    expect(await blank(), `after choosing ${code}`).toEqual([]);
  }
});

test('the language list stays where it is when a tablet turns', async ({ page }) => {
  // Rows that took their height from shrinking in the full list moved it by
  // about one row at every change between the two layouts of the app.
  const upright = { width: 1024, height: 1366 };
  await page.setViewportSize(upright);
  await openApp(page, 'vi');
  await page.locator('[data-setup-language-trigger]:visible').first().click();
  await expect(page.locator('#language-dialog-overlay')).toHaveClass(/show/);
  const place = () =>
    page.locator('#language-list').evaluate(async (list) => {
      for (let count = 0; count < 4; count += 1) {
        await new Promise((done) => requestAnimationFrame(done));
      }
      return list.scrollTop;
    });
  const before = await place();
  expect(before, 'the chosen language is far down the list').toBeGreaterThan(300);
  for (const screen of [{ width: 1366, height: 1024 }, upright]) {
    await page.setViewportSize(screen);
    expect(Math.abs((await place()) - before), `${screen.width}px`).toBeLessThanOrEqual(1);
  }
});

test('a picked track stays readable while others are picked', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const runtime = window as unknown as {
      __MUSIXQUARE_SET_STATE__: (path: string, value: unknown) => void;
    };
    // Only a host, or an administrator, can pick tracks.
    runtime.__MUSIXQUARE_SET_STATE__('network.appRole', 'host');
    runtime.__MUSIXQUARE_SET_STATE__(
      'playlist.items',
      Array.from({ length: 6 }, (_, index) => ({
        queueItemId: `00000000-0000-4000-8000-00000000000${index + 1}`,
        type: 'file',
        name: `Track ${index + 1}.mp3`,
        videoId: null,
        playlistId: null,
      })),
    );
    document.getElementById('setup-overlay')!.classList.remove('active');
  });
  await waitForPlaylistCount(page, 6);
  await navigateToTab(page, 'playlist');
  const blank = () => blankRows(page, '#tab-playlist', '#playlist-ui .track-item');
  expect(await blank(), 'before a pick').toEqual([]);
  const select = page.locator('#playlist-ui .btn-playlist-select');
  for (const index of [0, 2, 1]) {
    // The app moves the focus to a row's button too: after a pick is taken
    // back, and for a person with a keyboard.
    await select.nth(index).focus();
    await select.nth(index).click();
    await expect(select.nth(index)).toHaveAttribute('aria-pressed', 'true');
    expect(await blank(), `after picking track ${index + 1}`).toEqual([]);
  }
  await page.locator('#playlist-ui .track-name').nth(4).focus();
  expect(await blank(), 'with the focus on another row').toEqual([]);

  // A track added above draws the row with the focus anew.
  await select.nth(3).focus();
  await page.evaluate(() => {
    const runtime = window as unknown as {
      __MUSIXQUARE_GET_STATE__: (path: string) => unknown;
      __MUSIXQUARE_SET_STATE__: (path: string, value: unknown) => void;
    };
    const items = runtime.__MUSIXQUARE_GET_STATE__('playlist.items') as { queueItemId: string }[];
    runtime.__MUSIXQUARE_SET_STATE__('playlist.items', [
      { ...items[0], queueItemId: '00000000-0000-4000-8000-000000000009' },
      ...items,
    ]);
  });
  await waitForPlaylistCount(page, 7);
  await expect(select.nth(4)).toBeFocused();
  expect(await blank(), 'after a track came in above').toEqual([]);
  await page.locator('#playlist-ui .track-name').nth(1).focus();
  expect(await blank(), 'and the focus moved on').toEqual([]);
});
