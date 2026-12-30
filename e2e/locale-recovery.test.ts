import { expect, test } from '@playwright/test';
import ja from '../src/i18n/ja.ts';
import ar from '../src/i18n/ar.ts';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';

// A fresh non-controlled document isolates one transient first request; the
// production/SW-allowed recovery variants are also retained in repair evidence.
test.use({ serviceWorkers: 'block' });

test('a failed locale module recovers through public re-selection without reloading', async ({
  page,
}) => {
  let failedRequests = 0;
  const recoveryRequests: string[] = [];
  // On data saver the open window fetches no language ahead: every request
  // counted here comes from a press.
  await page.addInitScript(() => {
    const connection = Object.assign(new EventTarget(), { saveData: true });
    Object.defineProperty(navigator, 'connection', { value: connection });
  });
  page.on('request', (request) => {
    if (/\/locale-recovery-ja-[^/]+\.json$/u.test(request.url()))
      recoveryRequests.push(request.url());
  });
  // The recovery data is tried at once, so the outage takes its first request too.
  await page.route(/\/locale-recovery-ja-[^/]+\.json$/u, (route) => route.abort('failed'), {
    times: 1,
  });
  await page.route(/\/ja-[^/]+\.js$/u, (route) => {
    failedRequests += 1;
    return route.abort('failed');
  });
  await page.goto('/en/');
  await waitForBootstrapReady(page);
  await page.evaluate(() => {
    document.documentElement.dataset.recoveryDocument = 'same-document';
  });
  await page.locator('[data-setup-language-trigger]:visible').click();
  await page.locator('.language-option[data-lang="ja"]').click();
  await expect.poll(() => failedRequests).toBe(1);
  await expect.poll(() => recoveryRequests.length).toBe(1);
  await expect(page.locator('.language-option[data-lang="en"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('.language-option[data-lang="en"]').click();
  await page.locator('.language-option[data-lang="ja"]').click();
  await expect(page.locator('#btn-setup-host')).toHaveText(ja['setup.host_button']);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await expect(page.locator('html')).toHaveAttribute('data-recovery-document', 'same-document');
  expect(recoveryRequests).toHaveLength(2);
  // Chromium 153 rejected the re-selection from the document's module map;
  // Chromium 159 fetches the failed module URL again, which the route fails
  // again. Either way the re-selection asks for the module at most once more.
  expect(failedRequests).toBeGreaterThanOrEqual(1);
  expect(failedRequests).toBeLessThanOrEqual(2);
});

test('the words of a language in view are there before it is pressed', async ({ page }) => {
  await page.goto('/en/');
  await waitForBootstrapReady(page);
  const words = page.waitForResponse(/\/ja-[^/]+\.js$/u);
  await page.locator('[data-setup-language-trigger]:visible').click();
  await (await words).finished();
  // The connection goes before the press.
  await page.route(/\.(?:js|json)$/u, (route) => route.abort('failed'));
  await page.locator('.language-option[data-lang="ja"]').click();
  await expect(page.locator('#btn-setup-host')).toHaveText(ja['setup.host_button']);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
});

test('a language that failed ahead of its press comes from its recovery data', async ({ page }) => {
  let failedRequests = 0;
  await page.route(/\/ja-[^/]+\.js$/u, (route) => {
    failedRequests += 1;
    return route.abort('failed');
  });
  await page.goto('/en/');
  await waitForBootstrapReady(page);
  await page.locator('[data-setup-language-trigger]:visible').click();
  await expect.poll(() => failedRequests).toBeGreaterThanOrEqual(1);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('.language-option[data-lang="ja"]').click();
  await expect(page.locator('#btn-setup-host')).toHaveText(ja['setup.host_button']);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
});

test('a failed optional font CSS retries its immutable URL at a later render', async ({ page }) => {
  let requests = 0;
  let allowRetry = false;
  const urls: string[] = [];
  await page.route(/\/noto-arabic-[^/]+\.css$/u, (route) => {
    requests += 1;
    urls.push(route.request().url());
    return allowRetry ? route.continue() : route.abort('failed');
  });
  await page.goto('/ar/');
  await waitForBootstrapReady(page);
  await expect(page.locator('#btn-setup-host')).toHaveText(ar['setup.host_button']);
  await expect.poll(() => requests).toBeGreaterThan(0);
  expect(
    await page.evaluate(
      async () => (await document.fonts.load('700 15px "Noto Sans Arabic"', 'العربية')).length,
    ),
  ).toBe(0);
  const failedRequests = requests;
  // Bootstrap may render again after the first failure. Keep the outage in
  // place until this explicit public retry, independent of that render count.
  allowRetry = true;
  await page.locator('[data-setup-language-trigger]:visible').click();
  await page.locator('.language-option[data-lang="en"]').click();
  await page.locator('.language-option[data-lang="ar"]').click();
  await page.locator('#btn-language-dialog-done').click();
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await document.fonts.load('700 15px "Noto Sans Arabic"', 'العربية')).length,
      ),
    )
    .toBeGreaterThan(0);
  expect(requests).toBeGreaterThan(failedRequests);
  expect(new Set(urls).size).toBe(1);
});
