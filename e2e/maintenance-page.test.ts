import { expect, test, type Page } from '@playwright/test';

import { serviceMaintenancePreviewResponse } from '../cloudflare/service-maintenance.ts';
import { LANGUAGE_OPTIONS } from '../src/i18n/locales.ts';
import { expectNoticeWindow, NOTICE_VIEWPORTS } from './helpers/notice-window.ts';

async function openMaintenancePreview(page: Page, language: string): Promise<void> {
  const response = serviceMaintenancePreviewResponse(
    new Request('https://musixquare.com/admin/maintenance-preview', {
      headers: { Accept: 'text/html', 'Accept-Language': language },
    }),
  );

  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Language')).toBe(
    LANGUAGE_OPTIONS.find(({ code }) => code === language)?.code ?? language.slice(0, 2),
  );
  await page.setContent(await response.text(), { waitUntil: 'domcontentloaded' });
}

test.describe('maintenance page', () => {
  for (const viewport of NOTICE_VIEWPORTS) {
    test(`shows one window in the middle of the page in ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await openMaintenancePreview(page, 'ko-KR, en;q=0.8');

      await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
      await expect(
        page.getByRole('heading', { level: 1, name: '서비스를 점검하고 있어요', exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText('안전한 서비스를 위해 점검을 진행 중이에요. 잠시 후 다시 시도해 주세요.'),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: '다시 시도', exact: true })).toBeVisible();
      await expectNoticeWindow(page, viewport);
    });
  }

  test('reads from the right in Arabic', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openMaintenancePreview(page, 'ar');

    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoticeWindow(page, { width: 390, height: 844 });
  });

  test('asks for the same address again', async ({ page, baseURL }) => {
    const address = new URL('/?room=000000', baseURL ?? '').href;
    const asked: string[] = [];
    await page.route(address, async (route) => {
      asked.push(route.request().url());
      const response = serviceMaintenancePreviewResponse(
        new Request(address, { headers: { Accept: 'text/html', 'Accept-Language': 'en' } }),
      );
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      });
    });
    await page.goto(address);
    await page.getByRole('link', { name: 'Retry', exact: true }).click();
    await expect.poll(() => asked).toEqual([address, address]);
    await expect(page.locator('.notice')).toBeVisible();
  });

  // The smallest page with the card, and one that gives the window its sides.
  for (const width of [360, 320]) {
    test(`keeps every language inside a ${width} px screen`, async ({ page }) => {
      const viewport = { width, height: 568 };
      await page.setViewportSize(viewport);
      for (const { code } of LANGUAGE_OPTIONS) {
        await test.step(code, async () => {
          await openMaintenancePreview(page, code);
          await expect(page.locator('html')).toHaveAttribute('lang', code);
          await expectNoticeWindow(page, viewport);
        });
      }
    });
  }

  for (const [colorScheme, behind, box] of [
    ['dark', 'rgb(18, 18, 18)', 'rgb(26, 26, 26)'],
    ['light', 'rgb(250, 250, 251)', 'rgb(255, 255, 255)'],
  ] as const) {
    test(`follows a ${colorScheme} device`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await openMaintenancePreview(page, 'en');

      await expect(page.locator('body')).toHaveCSS('background-color', behind);
      await expect(page.locator('.notice')).toHaveCSS('background-color', box);
      await expect(page.locator('.notice-action')).toHaveCSS(
        'background-color',
        'rgb(59, 130, 246)',
      );
    });
  }
});
