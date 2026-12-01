import { devices, expect, test, type Page } from '@playwright/test';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { installFakeYt, releaseFakeYtReadiness } from './helpers/fake-yt.ts';

test.use({
  userAgent: devices['iPhone 13'].userAgent,
  viewport: devices['iPhone 13'].viewport,
  isMobile: true,
  hasTouch: true,
  reducedMotion: 'no-preference',
  serviceWorkers: 'block',
});

async function observeEntry(page: Page, role: 'host' | 'guest') {
  return page.evaluateHandle((role) => {
    const host = role === 'host';
    const spinner = document.querySelector(
      host ? '.setup-host-qr-loading-spinner' : '.setup-qr-join-spinner',
    )!;
    const control = document.getElementById(
      host ? 'setup-host-invite-stage' : 'btn-setup-qr-scan',
    )!;
    const parts = Array.from(
      spinner.querySelectorAll(
        '.material-elastic-turn, .material-elastic-arc, .material-elastic-ring',
      ),
    );
    const root = document.documentElement;
    const seen = { heldInSnapshot: false, opacityFrames: [] as number[], turnTime: -1 };
    const observer = new MutationObserver(() => {
      if (control.getAttribute('aria-busy') !== 'true' || !spinner.getClientRects().length) return;
      const style = getComputedStyle(spinner);
      if (root.classList.contains('in-view-transition')) {
        seen.heldInSnapshot =
          style.opacity === '0' &&
          parts.length === 4 &&
          parts.every((part) => getComputedStyle(part).animationPlayState === 'paused');
      } else if (style.visibility === 'visible' && !seen.opacityFrames.length) {
        const fade = spinner
          .getAnimations()
          .find(
            (animation) =>
              animation instanceof CSSTransition && animation.transitionProperty === 'opacity',
          );
        if (fade?.effect instanceof KeyframeEffect) {
          seen.opacityFrames = fade.effect.getKeyframes().map((frame) => Number(frame.opacity));
          seen.turnTime = Number(parts[0]!.getAnimations()[0]?.currentTime);
        }
      }
    });
    observer.observe(root, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'aria-busy', 'style'],
    });
    return { seen, stop: () => observer.disconnect() };
  }, role);
}

// Admit only when the test releases the room code. No second device or media
// connection is needed to exercise the real invitation QR and Back paths.
async function holdRoomCodes(page: Page): Promise<Array<() => void>> {
  const codes: Array<() => void> = [];
  await page.addInitScript(() => {
    Object.assign(window, {
      __MUSIXQUARE_TRANSPORT__: {
        provider: 'cloudflare',
        signalingUrl: `ws://${location.host}/api/rooms`,
      },
    });
    if (!window.RTCPeerConnection)
      Object.defineProperty(window, 'RTCPeerConnection', { value: class {} });
  });
  await page.routeWebSocket(
    (url) => url.searchParams.get('role') === 'host',
    (socket) => {
      const peerId = new URL(socket.url()).searchParams.get('peerId');
      socket.onMessage((raw) => {
        if (typeof raw === 'string' && JSON.parse(raw).type === 'host-auth') {
          codes.push(() =>
            socket.send(JSON.stringify({ type: 'peer-open', peerId, roomId: peerId })),
          );
        }
      });
    },
  );
  return codes;
}

for (const mode of ['tab', 'standalone'] as const) {
  test.describe(`iPhone setup QR motion in a ${mode}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((standalone) => {
        Object.defineProperty(navigator, 'standalone', { configurable: true, value: standalone });
      }, mode === 'standalone');
      await installFakeYt(page, { manualPlayerReady: true, playDelayMs: 60_000 });
    });

    test('first and repeat room creation fade from a held arc', async ({ page }) => {
      const codes = await holdRoomCodes(page);
      await page.goto('/');
      await waitForBootstrapReady(page);
      const spinner = page.locator('.setup-host-qr-loading-spinner');
      // A slow test runner may finish boot before the first tap. Check the
      // actual boot cascade for the spinner and both host QR layers as well as
      // the live fade on each entry.
      const bootTransitionProperties = await page.evaluate(() => {
        const root = document.documentElement;
        const booting = root.classList.contains('is-booting');
        root.classList.add('is-booting');
        const properties = {
          spinner: getComputedStyle(document.querySelector('.setup-host-qr-loading-spinner')!)
            .transitionProperty,
          placeholder: getComputedStyle(document.getElementById('setup-host-qr-placeholder')!)
            .transitionProperty,
          roomQr: getComputedStyle(document.getElementById('setup-host-qr')!).transitionProperty,
        };
        root.classList.toggle('is-booting', booting);
        return properties;
      });
      expect(bootTransitionProperties.spinner).toContain('opacity');
      expect(bootTransitionProperties.placeholder).toContain('opacity');
      expect(bootTransitionProperties.roomQr).toContain('opacity');
      for (const attempt of [1, 2]) {
        const probe = await observeEntry(page, 'host');
        await page.locator('#btn-setup-host').click();
        await expect(spinner).toHaveCSS('opacity', '1');
        const seen = await probe.evaluate(({ seen, stop }) => {
          stop();
          return seen;
        });
        expect(seen.heldInSnapshot).toBe(true);
        expect(seen.opacityFrames).toEqual([0, 1]);
        expect(seen.turnTime).toBeGreaterThanOrEqual(0);
        expect(seen.turnTime).toBeLessThan(50);
        await expect.poll(() => codes.length).toBe(1);
        codes.shift()!();
        await expect(page.locator('#setup-host-qr')).toBeVisible();
        await expect(spinner).toHaveClass(/\bis-paused\b/);
        if (attempt === 1) await page.locator('#btn-setup-back').click();
      }
    });

    test('first join crossfades the camera and a ready second join keeps it', async ({ page }) => {
      await page.goto('/');
      await waitForBootstrapReady(page);
      const scan = page.locator('#btn-setup-qr-scan');
      const camera = scan.locator('.setup-qr-scan-symbol');
      const spinner = scan.locator('.setup-qr-join-spinner');
      await expect(spinner).toHaveClass(/\bis-paused\b/);
      const first = await observeEntry(page, 'guest');
      await page.locator('#btn-setup-guest').click();
      await expect(scan).toBeDisabled();
      await expect(spinner).toHaveCSS('opacity', '1');
      await expect(spinner).not.toHaveClass(/\bis-paused\b/);
      await expect(camera).toBeHidden();
      const seen = await first.evaluate(({ seen, stop }) => {
        stop();
        return seen;
      });
      expect(seen.heldInSnapshot).toBe(true);
      expect(seen.opacityFrames).toEqual([0, 1]);
      const fadeOut = await page.evaluateHandle(() => {
        const control = document.getElementById('btn-setup-qr-scan')!;
        const target = control.querySelector('.setup-qr-join-spinner')!;
        const parts = Array.from(
          target.querySelectorAll(
            '.material-elastic-turn, .material-elastic-arc, .material-elastic-ring',
          ),
        );
        let turningDuringFadeOut: boolean | null = null;
        const observer = new MutationObserver(() => {
          if (control.getAttribute('aria-busy') !== 'false' || turningDuringFadeOut !== null)
            return;
          turningDuringFadeOut =
            !target.classList.contains('is-paused') &&
            parts.length === 4 &&
            parts.every((part) => getComputedStyle(part).animationPlayState === 'running');
        });
        observer.observe(control, { attributes: true, attributeFilter: ['aria-busy'] });
        return {
          stop: () => {
            observer.disconnect();
            return turningDuringFadeOut;
          },
        };
      });
      await releaseFakeYtReadiness(page, 'player');
      await expect(scan).toBeEnabled();
      await expect(camera).toHaveCSS('opacity', '1');
      await expect(spinner).toBeHidden();
      await expect(spinner).toHaveClass(/\bis-paused\b/);
      expect(await fadeOut.evaluate((probe) => probe.stop())).toBe(true);
      await page.locator('#btn-setup-back').click();
      const second = await observeEntry(page, 'guest');
      await page.locator('#btn-setup-guest').click();
      await expect(scan).toBeEnabled();
      await expect(camera).toBeVisible();
      await expect(page.locator('html')).not.toHaveClass(/\bin-view-transition\b/);
      await expect(spinner).toBeHidden();
      expect(
        await second.evaluate(({ seen, stop }) => {
          stop();
          return seen.opacityFrames;
        }),
      ).toEqual([]);

      // The ready player skips preparation. Submitting still shows progress
      // while that click's playback proof is pending.
      await page.locator('#setup-join-code').fill('123456');
      await page.locator('#btn-setup-confirm').click();
      await expect(scan).toBeDisabled();
      await expect(spinner).toHaveCSS('opacity', '1');
      await expect(camera).toBeHidden();
    });
  });
}
