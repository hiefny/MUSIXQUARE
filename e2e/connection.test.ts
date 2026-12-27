/**
 * E2E: Host-Guest Connection Tests
 *
 * Tests the full WebRTC connection lifecycle:
 * - Host creates session and gets a 6-digit code
 * - Guest joins using the code
 * - Both sides confirm connection
 * - Disconnect and reconnect scenarios
 */
import { test, expect } from '@playwright/test';
import {
  createHostGuestContexts,
  cleanupContexts,
  type HostGuestPair,
} from './helpers/context-factory.ts';
import {
  setupHost,
  setupHostAndStart,
  setupGuest,
  connectHostAndGuest,
} from './helpers/setup-flow.ts';
import { readState, waitForDeviceCount } from './helpers/wait.ts';

let pair: HostGuestPair;

test.describe('Host-Guest Connection', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });

  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  test('host creates session and gets 6-digit code', async () => {
    const code = await setupHost(pair.hostPage);
    expect(code).toMatch(/^\d{6}$/);

    await expect(pair.hostPage.locator('#setup-host-invite-stage')).toHaveClass(
      /is-room-qr-visible/,
    );
    await expect(pair.hostPage.locator('#setup-host-invite-stage')).toHaveAttribute(
      'aria-busy',
      'false',
    );
    await expect(pair.hostPage.locator('.setup-host-qr-loading-spinner')).toBeHidden();
  });

  test('host starts session and overlay closes', async () => {
    const code = await setupHostAndStart(pair.hostPage);
    expect(code).toMatch(/^\d{6}$/);

    const overlayActive = await pair.hostPage.evaluate(() =>
      document.getElementById('setup-overlay')?.classList.contains('active'),
    );
    expect(overlayActive).toBe(false);
  });

  test('guest joins host session successfully', async () => {
    const code = await setupHostAndStart(pair.hostPage);
    await setupGuest(pair.guestPage, code);

    const guestOverlay = await pair.guestPage.evaluate(() =>
      document.getElementById('setup-overlay')?.classList.contains('active'),
    );
    expect(guestOverlay).toBe(false);
  });

  test('host sees guest in device list after connection', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    const connectNav = pair.hostPage.locator('.nav-item[data-tab="connect"]');
    if (await connectNav.isVisible()) {
      await connectNav.click();
    }

    await waitForDeviceCount(pair.hostPage, 2);

    const deviceCount = await pair.hostPage.evaluate(() => {
      const list =
        document.getElementById('connect-device-list') ||
        document.getElementById('desktop-device-list');
      return list?.querySelectorAll('.device-row').length ?? 0;
    });
    expect(deviceCount).toBeGreaterThanOrEqual(2);
  });

  test('guest with invalid code sees error', async () => {
    await setupHostAndStart(pair.hostPage);

    await pair.guestPage.goto('/');
    await pair.guestPage.waitForLoadState('domcontentloaded');
    await pair.guestPage.waitForSelector('#btn-setup-guest', { state: 'visible', timeout: 15_000 });
    await pair.guestPage.click('#btn-setup-guest');
    await pair.guestPage.waitForSelector('#setup-join-area', { state: 'visible', timeout: 10_000 });
    await pair.guestPage.fill('#setup-join-code', '999999');
    const joiningControls = await pair.guestPage.evaluate(() => {
      document.getElementById('btn-setup-confirm')?.click();
      const scan = document.getElementById('btn-setup-qr-scan') as HTMLButtonElement | null;
      return {
        busy: scan?.getAttribute('aria-busy'),
        disabled: scan?.disabled,
      };
    });

    expect(joiningControls).toEqual({
      busy: 'true',
      disabled: true,
    });

    const error = pair.guestPage.locator('#setup-guest-error');
    await expect(error).toBeVisible();
    await expect(error).toHaveText("Couldn't find the session\nPlease check the code again", {
      useInnerText: true,
    });
    await expect(pair.guestPage.locator('#setup-join-code')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(pair.guestPage.locator('#setup-overlay')).toHaveClass(/active/);
    await expect(pair.guestPage.locator('#btn-setup-confirm')).toBeEnabled();
  });

  test('guest selects different channel modes', async () => {
    // Host on center (0), guest on left (-1)
    const code = await setupHostAndStart(pair.hostPage, 0);
    await setupGuest(pair.guestPage, code, -1);

    const [hostOverlay, guestOverlay] = await Promise.all([
      pair.hostPage.evaluate(() =>
        document.getElementById('setup-overlay')?.classList.contains('active'),
      ),
      pair.guestPage.evaluate(() =>
        document.getElementById('setup-overlay')?.classList.contains('active'),
      ),
    ]);
    expect(hostOverlay).toBe(false);
    expect(guestOverlay).toBe(false);
    expect(await readState(pair.hostPage, 'audio.channelMode')).toBe(0);
    expect(await readState(pair.guestPage, 'audio.channelMode')).toBe(-1);
  });
});
