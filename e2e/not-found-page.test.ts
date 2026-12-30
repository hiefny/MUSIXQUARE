import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { expectNoticeWindow, NOTICE_VIEWPORTS } from './helpers/notice-window.ts';

test.use({ serviceWorkers: 'block' });

/** Answers an address nothing is at with the built page, as the App Worker does. */
async function openMissingPage(page: Page, baseURL: string | undefined, path: string) {
  const origin = new URL(baseURL ?? '').origin;
  await page.route(`${origin}${path}`, async (route) => {
    const response = await route.fetch({ url: `${origin}/404.html` });
    await route.fulfill({ response, status: 404 });
  });
  const response = await page.goto(path);
  expect(response?.status()).toBe(404);
}

/** What the service worker answers when neither the network nor a cache has a page. */
const OFFLINE_PAGE = /const OFFLINE_PAGE = `([\s\S]*?)`;/u.exec(
  readFileSync(resolve('browser/service-worker.ts'), 'utf8'),
)?.[1];

test.describe('missing page', () => {
  for (const viewport of NOTICE_VIEWPORTS) {
    test(`shows one window in the middle of the page in ${viewport.name}`, async ({
      page,
      baseURL,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await openMissingPage(page, baseURL, '/no-such-page');

      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(
        page.getByRole('heading', { level: 1, name: 'Page not found', exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "The address may have changed, or the page doesn't exist. Please check the address again.",
        ),
      ).toBeVisible();
      const back = page.getByRole('link', { name: 'Back to MUSIXQUARE', exact: true });
      await expect(back).toBeVisible();
      await expect(back).toHaveAttribute('href', '/');
      await expectNoticeWindow(page, viewport);
    });
  }

  test('lights its button under a mouse', async ({ page, baseURL }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openMissingPage(page, baseURL, '/no-such-page');
    const back = page.getByRole('link', { name: 'Back to MUSIXQUARE', exact: true });
    await expect(back).toHaveCSS('background-color', 'rgb(59, 130, 246)');
    await back.hover();
    await expect(back).toHaveCSS('background-color', 'rgb(49, 120, 235)');
  });

  test('leads back to the app', async ({ page, baseURL }) => {
    await openMissingPage(page, baseURL, '/no-such-page');
    await page.getByRole('link', { name: 'Back to MUSIXQUARE', exact: true }).click();
    await expect(page).toHaveURL(new URL('/', baseURL ?? '').href);
  });

  test('stays inside a phone when its text is twice as large', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // Languages in which the button's label has a word wider than the button then.
    for (const code of ['ja', 'ta', 'ml', 'hu']) {
      await openMissingPage(page, baseURL, `/${code}/no-such-page`);
      await expect(page.locator('html')).toHaveAttribute('lang', new RegExp(`^${code}`, 'u'));
      const widths = await page.evaluate(() => {
        for (const part of document.querySelectorAll<HTMLElement>(
          '.notice-title, .notice-message, .notice-action',
        )) {
          part.style.fontSize = `${Number.parseFloat(getComputedStyle(part).fontSize) * 2}px`;
        }
        return {
          page: document.documentElement.scrollWidth,
          box: document.querySelector('.notice')?.getBoundingClientRect().width,
        };
      });
      expect(widths, code).toEqual({ page: 390, box: 342 });
    }
  });

  test.describe('for a Korean visitor who keeps the app light', () => {
    test.use({ locale: 'ko-KR', colorScheme: 'dark', viewport: { width: 390, height: 844 } });

    test("speaks the browser's language, in the theme the app saved", async ({ page, baseURL }) => {
      await page.addInitScript(() => localStorage.setItem('musixquare-theme', 'light'));
      await openMissingPage(page, baseURL, '/no-such-page');

      await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
      await expect(
        page.getByRole('heading', { level: 1, name: '페이지를 찾을 수 없어요', exact: true }),
      ).toBeVisible();
      await expect(page.getByText('주소가 바뀌었거나 없는 페이지예요.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'MUSIXQUARE로 돌아가기' })).toBeVisible();
      await expect(page).toHaveTitle('페이지를 찾을 수 없어요 · MUSIXQUARE');
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(250, 250, 251)');
      await expect(page.locator('.notice')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expectNoticeWindow(page, { width: 390, height: 844 });
    });

    test("speaks the address's language before the browser's", async ({ page, baseURL }) => {
      await openMissingPage(page, baseURL, '/ar/no-such-page');

      await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(18, 18, 18)');
      await expectNoticeWindow(page, { width: 390, height: 844 });
    });
  });
});

test.describe('page without internet', () => {
  test('opens the same address again, with what follows its "#"', async ({ page, baseURL }) => {
    const address = new URL('/about/', baseURL ?? '').href;
    let asked = 0;
    await page.route(address, async (route) => {
      asked += 1;
      await route.fulfill({ status: 503, contentType: 'text/html', body: OFFLINE_PAGE ?? '' });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${address}#zz-kept`);
    await expect(
      page.getByRole('heading', { level: 1, name: "You're offline", exact: true }),
    ).toBeVisible();
    await expectNoticeWindow(page, { width: 390, height: 844 });

    await page.getByRole('link', { name: 'Retry', exact: true }).click();
    await expect.poll(() => asked).toBe(2);
    await expect(page).toHaveURL(`${address}#zz-kept`);
    await expect(page.locator('.notice')).toBeVisible();
  });
});
