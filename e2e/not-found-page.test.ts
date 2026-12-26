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
        page.getByText("The address may have changed, or the page doesn't exist."),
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
