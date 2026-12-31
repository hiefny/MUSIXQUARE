import { expect, test } from '@playwright/test';
import en from '../src/i18n/en.ts';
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
  await expect(page.locator('#language-dialog-title')).toHaveText(
    en['settings.language_dialog_title'],
  );
  await expect(page.locator('.language-option[aria-busy="true"]')).toHaveCount(0);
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

for (const [shown, words, reducedMotion] of [
  ['en', en, 'no-preference'],
  ['ar', ar, 'reduce'],
] as const) {
  test(`a pressed language shows in its window at once, with a ring until the page has it (${shown}, motion ${reducedMotion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    let arrive = () => {};
    const arrival = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    await page.route(/\/(?:locale-recovery-)?ja-[^/]+\.js(?:on)?$/u, async (route) => {
      await arrival;
      await route.continue();
    });
    await page.goto(`/${shown}/`);
    await waitForBootstrapReady(page);
    await page.locator('[data-setup-language-trigger]:visible').click();
    const row = page.locator('.language-option[data-lang="ja"]');
    const ring = row.locator('.language-option-ring');
    const check = row.locator('.language-option-check > svg');
    const own = [
      [page.locator('#language-dialog-title'), ja['settings.language_dialog_title']],
      [page.locator('#btn-language-dialog-done'), ja['common.done']],
      [
        page.locator('#language-dialog-overlay .language-translate-link a'),
        ja['settings.help_translate'],
      ],
    ] as const;
    await expect(ring).toHaveCSS('opacity', '0');
    await row.click();
    for (const [element, word] of own) {
      await expect(element).toHaveText(word);
      // Its font has not come, and no other one is asked for these words.
      await expect(element).toHaveCSS('font-family', /^-apple-system,/u);
    }
    // Most languages are there before the ring would show.
    await expect(ring).toHaveCSS('transition-delay', '0.3s');
    await expect(ring).toHaveCSS('opacity', '1');
    await expect(ring.locator('.material-elastic-spinner')).toHaveCSS(
      '--material-elastic-play-state',
      '',
    );
    expect(await ring.boundingBox()).toEqual(await check.boundingBox());
    await expect(check).toHaveCSS('opacity', '0');
    await expect(page.locator('html')).toHaveAttribute('lang', shown);
    await expect(page.locator('#btn-setup-host')).toHaveText(words['setup.host_button']);

    arrive();
    await expect(page.locator('#btn-setup-host')).toHaveText(ja['setup.host_button']);
    await expect(check).toHaveCSS('opacity', '1');
    // It goes at once, not over the check.
    await expect(ring).toHaveCSS('transition-delay', '0s');
    await expect(ring).toHaveCSS('opacity', '0');
    await expect(ring.locator('.material-elastic-spinner')).toHaveCSS(
      '--material-elastic-play-state',
      'paused',
    );
    for (const [element, word] of own) {
      await expect(element).toHaveText(word);
      await expect(element).toHaveCSS('font-family', /^Inter,/u);
    }
  });
}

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
