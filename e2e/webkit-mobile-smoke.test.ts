import { expect, test, type Page } from '@playwright/test';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';

async function openReadyApp(page: Page): Promise<void> {
  // Cloudflare Browser Insights accepts the production origin, but its RUM
  // endpoint intentionally rejects localhost preview origins in WebKit. Stub
  // only that third-party script so page errors still represent app/runtime
  // failures rather than an analytics CORS policy.
  await page.route('https://static.cloudflareinsights.com/**', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.goto('/');
  await page.waitForLoadState('domcontentloaded');
  await waitForBootstrapReady(page);
  await page.locator('#btn-setup-host').waitFor({ state: 'visible', timeout: 15_000 });

  // These checks exercise the initialized application rather than the
  // first-run choice overlay. Session creation and PeerJS transport remain in
  // the serial Chromium suite; this lane is deliberately a stable WebKit
  // compatibility sentinel.
  await page.evaluate(() => {
    document.getElementById('setup-overlay')?.classList.remove('active');
    document.body.classList.remove('overlay-open');
  });
}

test.describe('iPhone WebKit compatibility smoke', () => {
  test('opens the native file picker from the active media-source dialog', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'webkit', 'This regression targets the iPhone WebKit picker path');
    await openReadyApp(page);
    await page.evaluate(() => {
      const setState = (
        window as unknown as Record<string, ((path: string, value: unknown) => void) | undefined>
      ).__MUSIXQUARE_SET_STATE__;
      setState?.('network.appRole', 'host');
    });

    const mediaSourceButton = page.locator('#btn-media-source');
    await expect(mediaSourceButton).toHaveAttribute('aria-disabled', 'false');
    await mediaSourceButton.focus();
    await mediaSourceButton.press('Enter');
    await expect(page.locator('#media-source-overlay')).toHaveClass(/active/);
    await expect(page.locator('#media-source-overlay #file-input')).toHaveCount(1);

    const chooserPromise = page.waitForEvent('filechooser');
    await page.locator('#btn-local-file').click();
    const chooser = await chooserPromise;

    expect(chooser.isMultiple()).toBe(true);
  });

  test('covers a cold standalone landscape shell and keeps the side navigation reachable', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'webkit', 'This regression targets installed iOS WebKit geometry');
    await page.setViewportSize({ width: 844, height: 390 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', {
        configurable: true,
        get: () => true,
      });

      const nativeMatchMedia = window.matchMedia.bind(window);
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: (query: string): MediaQueryList => {
          const result = nativeMatchMedia(query);
          if (query !== '(orientation: landscape)') return result;
          return new Proxy(result, {
            get(target, property) {
              if (property === 'matches') return false;
              const value = Reflect.get(target, property, target);
              return typeof value === 'function' ? value.bind(target) : value;
            },
          });
        },
      });

      try {
        if (window.visualViewport) {
          Object.defineProperty(window.visualViewport, 'height', {
            configurable: true,
            get: () => Math.max(1, window.innerHeight - 21),
          });
        }
      } catch {
        // Some WebKit builds expose a non-configurable getter. The real value
        // still exercises the cold landscape/MQL mismatch path.
      }
    });

    await openReadyApp(page);
    await page.locator('.bottom-nav').evaluate((element) => element.classList.add('app-entered'));

    const root = page.locator('html');
    const nav = page.locator('.bottom-nav');
    await expect(root).toHaveClass(/ios-standalone/);
    await expect(root).not.toHaveClass(/keyboard-open/);
    await expect.poll(() => nav.evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
    await expect(nav).toBeInViewport();

    const geometry = await page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('.bottom-nav')!;
      const navRect = nav.getBoundingClientRect();
      const bodyRect = document.body.getBoundingClientRect();
      return {
        innerHeight: window.innerHeight,
        visualHeight: window.visualViewport?.height ?? null,
        appHeight: Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--app-height'),
        ),
        rootInlineHeight: document.documentElement.style.height,
        bodyBottom: bodyRect.bottom,
        navTop: navRect.top,
        navBottom: navRect.bottom,
        navPointerEvents: getComputedStyle(nav).pointerEvents,
      };
    });

    expect(geometry.appHeight).toBeCloseTo(geometry.innerHeight, 0);
    expect(geometry.bodyBottom).toBeCloseTo(geometry.innerHeight, 0);
    expect(geometry.rootInlineHeight).toBe('');
    expect(geometry.navTop).toBeGreaterThanOrEqual(0);
    expect(geometry.navBottom).toBeLessThanOrEqual(geometry.innerHeight + 1);
    expect(geometry.navPointerEvents).not.toBe('none');
    if (geometry.visualHeight !== null && geometry.visualHeight < geometry.innerHeight) {
      expect(geometry.appHeight).toBeGreaterThan(geometry.visualHeight);
    }
  });

  test('keeps the wordmark with the icon row on an iPhone landscape viewport', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'webkit', 'This regression targets iPhone landscape geometry');
    await page.setViewportSize({ width: 750, height: 342 });
    await openReadyApp(page);
    await page.locator('#main-header, .bottom-nav').evaluateAll((elements) => {
      for (const element of elements) element.classList.add('app-entered');
    });

    const iconRow = await page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('.bottom-nav')!;
      const navRect = nav.getBoundingClientRect();
      const roleRect = document.getElementById('role-badge')!.getBoundingClientRect();
      return {
        logoDisplay: getComputedStyle(document.getElementById('app-logo')!).display,
        navDirection: getComputedStyle(nav).flexDirection,
        visibleLabels: Array.from(nav.querySelectorAll('span')).filter(
          (label) => getComputedStyle(label).display !== 'none',
        ).length,
        guideDisplay: getComputedStyle(document.getElementById('nav-guide')!).display,
        compactHelpDisplay: getComputedStyle(document.getElementById('btn-help-compact')!).display,
        navTop: navRect.top,
        navBottom: navRect.bottom,
        roleTop: roleRect.top,
        logoBottom: document.getElementById('app-logo')!.getBoundingClientRect().bottom,
      };
    });

    // Owner decision (2026-12-06): the wordmark stays, because the header
    // status takes its place while loading; at the 360px step the labelled
    // tabs become the icon row and Help moves beside the role badge.
    expect(iconRow.logoDisplay).not.toBe('none');
    expect(iconRow.navDirection).toBe('row');
    expect(iconRow.visibleLabels).toBe(0);
    expect(iconRow.guideDisplay).toBe('none');
    expect(iconRow.compactHelpDisplay).not.toBe('none');
    expect(iconRow.navTop).toBeGreaterThanOrEqual(iconRow.logoBottom);
    expect(iconRow.navBottom).toBeLessThanOrEqual(iconRow.roleTop);

    // One pixel taller the five labelled tabs return beside the wordmark.
    await page.setViewportSize({ width: 750, height: 361 });
    await expect
      .poll(() =>
        page.locator('.bottom-nav').evaluate((element) => getComputedStyle(element).flexDirection),
      )
      .toBe('column');
    await expect(page.locator('#app-logo')).toBeVisible();
    await expect(page.locator('#nav-guide')).toBeVisible();
    await expect(page.locator('#btn-help-compact')).not.toBeVisible();

    await page.setViewportSize({ width: 750, height: 220 });
    await expect(page.locator('#app-logo')).toBeVisible();

    await page.setViewportSize({ width: 750, height: 180 });
    await expect(page.locator('#app-logo')).not.toBeVisible();
    const finalCompactGeometry = await page.evaluate(() => {
      const navRect = document.querySelector<HTMLElement>('.bottom-nav')!.getBoundingClientRect();
      return {
        navCenter: navRect.top + navRect.height / 2,
        availableCenter: (window.innerHeight - 54) / 2,
      };
    });
    expect(finalCompactGeometry.navCenter).toBeCloseTo(finalCompactGeometry.availableCenter, 0);
  });

  test('keeps track metadata visible on a narrow landscape viewport', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'webkit', 'This regression targets mobile landscape geometry');
    await page.setViewportSize({ width: 700, height: 400 });
    await openReadyApp(page);

    await expect(page.locator('#track-artist')).toBeVisible();

    await page.setViewportSize({ width: 390, height: 700 });
    await expect(page.locator('#track-artist')).not.toBeVisible();
  });

  test('keeps the shared language dialog seamless for pointer and keyboard input', async ({
    page,
  }) => {
    await page.route('https://static.cloudflareinsights.com/**', (route) =>
      route.fulfill({ contentType: 'application/javascript', body: '' }),
    );
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    await waitForBootstrapReady(page);

    const trigger = page.locator('[data-setup-language-trigger]:visible');
    await expect(trigger).toBeVisible();
    await trigger.click();

    const overlay = page.locator('#language-dialog-overlay');
    const activeLanguage = overlay.locator('.language-option.active');
    await expect(overlay).toHaveClass(/show/);
    await expect(activeLanguage).toBeFocused();
    // A press opened it: no ring until a key moves focus (src/ui/hover-pointer.ts).
    await expect
      .poll(() => activeLanguage.evaluate((option) => getComputedStyle(option).outlineStyle))
      .toBe('none');

    const list = overlay.locator('#language-list');
    const topEdge = overlay.locator('.language-list-edge-top');
    const bottomEdge = overlay.locator('.language-list-edge-bottom');
    const bottomGeometry = await bottomEdge.evaluate((edge) => {
      const edgeRect = edge.getBoundingClientRect();
      const listRect = document.getElementById('language-list')!.getBoundingClientRect();
      const fadeSize = Number.parseFloat(
        getComputedStyle(edge.parentElement!).getPropertyValue('--language-list-fade-size'),
      );
      return {
        overscan: edgeRect.bottom - listRect.bottom,
        fadeStartDelta: edgeRect.top - (listRect.bottom - fadeSize),
      };
    });
    expect(bottomGeometry.overscan).toBeCloseTo(1, 1);
    expect(bottomGeometry.fadeStartDelta).toBeCloseTo(0, 1);

    await list.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      element.dispatchEvent(new Event('scroll'));
    });
    await expect.poll(() => topEdge.evaluate((edge) => getComputedStyle(edge).opacity)).toBe('1');
    const topGeometry = await topEdge.evaluate((edge) => {
      const edgeRect = edge.getBoundingClientRect();
      const listRect = document.getElementById('language-list')!.getBoundingClientRect();
      const fadeSize = Number.parseFloat(
        getComputedStyle(edge.parentElement!).getPropertyValue('--language-list-fade-size'),
      );
      return {
        overscan: listRect.top - edgeRect.top,
        fadeEndDelta: edgeRect.bottom - (listRect.top + fadeSize),
      };
    });
    expect(topGeometry.overscan).toBeCloseTo(1, 1);
    expect(topGeometry.fadeEndDelta).toBeCloseTo(0, 1);

    // A keyboard user reaches the trigger with Tab and opens the list with
    // Enter: the active language keeps its ring.
    await page.locator('#btn-language-dialog-done').click();
    await trigger.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(activeLanguage).toBeFocused();
    await expect
      .poll(() => activeLanguage.evaluate((option) => getComputedStyle(option).outlineStyle))
      .toBe('solid');
  });

  test('loads the initialized mobile surface without JavaScript errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await openReadyApp(page);

    await expect(page.locator('#tab-play')).toBeVisible();
    await expect(page.locator('.bottom-nav')).toBeVisible();
    await expect(page.locator('.nav-item[data-tab="play"]')).toBeVisible();
    await expect(page.locator('.nav-item[data-tab="playlist"]')).toBeVisible();
    await expect(page.locator('.nav-item[data-tab="connect"]')).toBeVisible();
    await expect(page.locator('.nav-item[data-tab="settings"]')).toBeVisible();
    await expect(page.locator('#tab-play > .cscroll-track > .cscroll-thumb')).toHaveCount(1);
    expect(pageErrors).toEqual([]);
  });

  test('switches between mobile tabs with the expected ARIA state', async ({ page }) => {
    await openReadyApp(page);

    const settings = page.locator('.nav-item[data-tab="settings"]');
    await settings.click();
    await expect(page.locator('#tab-settings')).toHaveClass(/active/);
    await expect(settings).toHaveAttribute('aria-selected', 'true');

    const play = page.locator('.nav-item[data-tab="play"]');
    await play.click();
    await expect(page.locator('#tab-play')).toHaveClass(/active/);
    await expect(play).toHaveAttribute('aria-selected', 'true');
  });
});
