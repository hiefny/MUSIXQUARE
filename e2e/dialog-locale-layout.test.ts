import { expect, test, type Page } from '@playwright/test';
import { APP_DICTIONARIES } from '../src/i18n/catalogs.ts';
import en from '../src/i18n/en.ts';
import ko from '../src/i18n/ko.ts';
import { LANGUAGE_OPTIONS } from '../src/i18n/locales.ts';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import { setupHostAndStart } from './helpers/setup-flow.ts';
import { waitForAppFonts } from './helpers/wait.ts';

// These synthetic account/API routes must reach Playwright. A controlling
// service worker can bypass route interception; SW behavior has separate tests.
test.use({ serviceWorkers: 'block' });

async function localAccount(page: Page, incomplete: boolean, protectedRoom = false) {
  await page.context().route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/session')
      return route.fulfill({
        json: {
          configured: true,
          authenticated: true,
          account: { nickname: incomplete ? '' : 'Local', profileComplete: !incomplete },
          statsScope: 'a'.repeat(43),
        },
      });
    if (url.pathname.endsWith('/v1/rooms/000001/bootstrap'))
      return route.fulfill({
        json: protectedRoom
          ? { roomCode: '000001', status: 'pin_required', passwordRequired: true }
          : { roomCode: '000001', status: 'activation_required', passwordRequired: true },
      });
    if (protectedRoom && url.pathname.endsWith('/v1/rooms/000001/presence/enter'))
      return route.fulfill({ status: 401, json: { error: 'SESSION_REQUIRED' } });
    if (protectedRoom && url.pathname.endsWith('/v1/rooms/000001/sessions'))
      return route.fulfill({ status: 401, json: { error: 'PIN_REQUIRED' } });
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ status: 503, json: { error: 'LOCAL_FIXTURE_UNAVAILABLE' } });
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return route.abort();
    return route.continue();
  });
  await page.addInitScript(() => {
    localStorage.setItem('musixquare-lang', 'system');
    localStorage.setItem('musixquare-demo-prompt-seen-v1', '1');
    localStorage.setItem('musixquare-app-used-v1', '1');
    localStorage.setItem('musixquare-keep-open-seen-v1', '1');
    Object.defineProperty(navigator, 'languages', { value: ['en-US'], configurable: true });
    Object.defineProperty(navigator, 'language', { value: 'en-US', configurable: true });
  });
}

for (const height of [280, 220]) {
  test(`PRO PIN actions remain reachable by pointer at 320 by ${height}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await localAccount(page, false, true);
    await page.goto('/000001');
    await page.locator('#btn-setup-confirm:not([disabled])').click();
    const segments = page.locator('.dialog-input-segment');
    await expect(segments).toHaveCount(2);
    await segments.first().press('Enter');
    await expect(page.locator('#dialog-input-hint')).not.toBeEmpty();
    await waitForAppFonts(page);
    await page.setViewportSize({ width: 320, height });
    await page.waitForFunction(() =>
      document
        .getElementById('dialog-overlay')!
        .getAnimations({ subtree: true })
        .every((animation) => ['finished', 'idle'].includes(animation.playState)),
    );
    const primary = page.locator('#btn-dialog-ok');
    await primary.scrollIntoViewIfNeeded();
    const metrics = await primary.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      const panel = button.closest('.dialog')!;
      return {
        top: rect.top,
        bottom: rect.bottom,
        height: innerHeight,
        panelTop: panel.getBoundingClientRect().top,
        panelBottom: panel.getBoundingClientRect().bottom,
        scrollTop: panel.scrollTop,
        pointerHit:
          document
            .elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
            ?.closest('button') === button,
      };
    });
    expect(metrics.top).toBeGreaterThanOrEqual(0);
    expect(metrics.bottom).toBeLessThanOrEqual(height);
    expect(metrics.panelTop).toBeGreaterThanOrEqual(0);
    expect(metrics.panelBottom).toBeLessThanOrEqual(height);
    expect(metrics.pointerHit).toBe(true);
    await info.attach('PIN scroll geometry', {
      body: JSON.stringify(metrics),
      contentType: 'application/json',
    });
    await primary.click();
    await expect(page.locator('#dialog-overlay')).toHaveClass(/show/);
    // Revisit the editor and return to Cancel without losing the typed digits.
    await segments.first().fill('1234');
    await segments.last().fill('5678');
    await expect(segments.first()).toHaveValue('1234');
    await expect(segments.last()).toHaveValue('5678');
    await page.locator('#btn-dialog-secondary').click();
    await expect(page.locator('#dialog-overlay')).not.toHaveClass(/show/);
  });
}

// Chrome and Edge on a computer come without Punjabi, and so does this Chromium.
test('the account window groups its numbers the Punjabi way without help from the browser', async ({
  page,
}) => {
  await localAccount(page, false);
  await page.context().route('**/api/auth/stats', (route) =>
    route.fulfill({
      json: {
        stats: { sessionCount: 1_234_567, listeningSeconds: 360_003_660, trackCount: 99_999 },
      },
    }),
  );
  await page.addInitScript(() => localStorage.setItem('musixquare-lang', 'pa'));
  await page.goto('/');
  await waitForBootstrapReady(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'pa-IN');
  await page.evaluate(() =>
    (
      window as unknown as { __MUSIXQUARE_BUS__: { emit(event: string): void } }
    ).__MUSIXQUARE_BUS__.emit('account:open'),
  );
  await expect(page.locator('#account-stats-session-count')).toHaveText('12,34,567');
  await expect(page.locator('#account-stats-listening-time')).toHaveText('1,00,001 ਘੰ. 1 ਮਿੰ.');
  await expect(page.locator('#account-stats-track-count')).toHaveText('99,999');
});

// el, ml, ru and ta carry the tallest expiry copy; ko is the source wording
// and en the fallback. 568x320 is a landscape phone, 390x844 a portrait one.
for (const language of ['el', 'ml', 'ru', 'ta', 'ko', 'en'] as const) {
  test(`keeps the whole signaling expiry dialog reachable on a landscape phone (${language})`, async ({
    page,
  }, info) => {
    await injectPeerServer(page);
    await page.addInitScript((locale) => {
      localStorage.setItem('musixquare-lang', locale);
    }, language);
    await page.setViewportSize({ width: 390, height: 844 });
    await setupHostAndStart(page);
    await expect(page.locator('html')).toHaveAttribute(
      'lang',
      LANGUAGE_OPTIONS.find((locale) => locale.code === language)!.htmlLang,
    );
    await page.locator('.btn-copy-invite-link').first().waitFor({ state: 'attached' });
    await page.evaluate(() => {
      const runtime = window as unknown as {
        __MUSIXQUARE_SET_STATE__: (path: string, value: unknown) => void;
      };
      runtime.__MUSIXQUARE_SET_STATE__('network.signalingHealth', {
        status: 'expired',
        attempt: 0,
        maxAttempts: 5,
      });
      document.querySelector<HTMLButtonElement>('.btn-copy-invite-link')!.click();
    });
    const overlay = page.locator('#signaling-recovery-overlay');
    const dialog = page.locator('#signaling-recovery-dialog');
    await expect(overlay).toHaveClass(/show/);
    await expect(dialog).toHaveAttribute('data-state', 'expired');
    await expect(page.locator('#signaling-recovery-message')).toHaveText(
      APP_DICTIONARIES[language]['connect.signaling_expired_detail'],
    );
    await waitForAppFonts(page);

    for (const viewport of [
      { width: 390, height: 844 },
      { width: 568, height: 320 },
    ]) {
      await page.setViewportSize(viewport);
      await page.waitForFunction(
        ({ width, height }) =>
          innerWidth === width &&
          innerHeight === height &&
          document
            .getElementById('signaling-recovery-overlay')!
            .getAnimations({ subtree: true })
            .every((animation) => ['finished', 'idle'].includes(animation.playState)),
        viewport,
      );
      // The title is reachable at the top of the panel, the actions at its end.
      const metrics = await dialog.evaluate((panel) => {
        panel.scrollTop = 0;
        const rect = panel.getBoundingClientRect();
        const titleTop = document
          .getElementById('signaling-recovery-title')!
          .getBoundingClientRect().top;
        panel.scrollTop = panel.scrollHeight;
        const actions = ['btn-signaling-recovery-confirm', 'btn-signaling-recovery-retry'].map(
          (id) => {
            const button = document.getElementById(id)!.getBoundingClientRect();
            return {
              id,
              top: button.top,
              bottom: button.bottom,
              pointerHit:
                document
                  .elementFromPoint(button.x + button.width / 2, button.y + button.height / 2)
                  ?.closest('button')?.id === id,
            };
          },
        );
        return {
          top: rect.top,
          bottom: rect.bottom,
          titleTop,
          clientHeight: panel.clientHeight,
          scrollHeight: panel.scrollHeight,
          actions,
        };
      });
      await info.attach(`expiry dialog ${language} ${viewport.width}x${viewport.height}`, {
        body: JSON.stringify(metrics),
        contentType: 'application/json',
      });
      expect(metrics.top).toBeGreaterThanOrEqual(0);
      expect(metrics.bottom).toBeLessThanOrEqual(viewport.height);
      expect(metrics.titleTop).toBeGreaterThanOrEqual(metrics.top);
      // A roomy portrait screen shows the whole dialog without scrolling.
      if (viewport.height === 844) expect(metrics.scrollHeight).toBe(metrics.clientHeight);
      for (const action of metrics.actions) {
        expect(action.top, action.id).toBeGreaterThanOrEqual(metrics.top);
        expect(action.bottom, action.id).toBeLessThanOrEqual(metrics.bottom);
        expect(action.pointerHit, action.id).toBe(true);
      }
    }
  });
}

test('system language change refreshes the open nickname dialog without consuming its draft', async ({
  page,
}) => {
  await localAccount(page, true);
  await page.goto('/');
  const input = page.locator('.dialog-input');
  await expect(page.locator('#dialog-title')).toHaveText(en['account.nickname_title']);
  await page.locator('#btn-dialog-ok').click();
  await expect(page.locator('#dialog-input-hint')).toHaveText(en['account.nickname_required']);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'languages', { value: ['ko-KR'], configurable: true });
    Object.defineProperty(navigator, 'language', { value: 'ko-KR', configurable: true });
    window.dispatchEvent(new Event('languagechange'));
  });
  await expect(page.locator('#dialog-title')).toHaveText(ko['account.nickname_title']);
  await expect(page.locator('#dialog-message')).toContainText(ko['account.nickname_message']);
  await expect(input).toHaveAttribute('data-placeholder', ko['account.nickname_placeholder']);
  await expect(input).toHaveAttribute('aria-label', ko['account.nickname_placeholder']);
  await expect(page.locator('#btn-dialog-ok')).toHaveText(ko['common.ok']);
  await expect(page.locator('#btn-dialog-secondary')).toHaveText(ko['common.later']);
  await expect(page.locator('#dialog-input-hint')).toHaveText(ko['account.nickname_required']);
  await input.fill('My draft');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'languages', { value: ['en-US'], configurable: true });
    Object.defineProperty(navigator, 'language', { value: 'en-US', configurable: true });
    window.dispatchEvent(new Event('languagechange'));
  });
  await expect(input).toHaveText('My draft');
  await expect(input).toBeFocused();
  await expect(page.locator('#dialog-title')).toHaveText(en['account.nickname_title']);
  await expect(page.locator('#dialog-input-hint')).toHaveText(en['account.nickname_hint']);
  await page.locator('#btn-dialog-secondary').click();
  await expect(page.locator('#dialog-overlay')).not.toHaveClass(/show/);
});
