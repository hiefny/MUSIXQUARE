import { expect, test } from '@playwright/test';
import { E2E_APP_ORIGIN } from './config.ts';
import { readInkBox, snapToDevicePixels } from './helpers/ink.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import { setupGuest, setupHostAndStart } from './helpers/setup-flow.ts';
import { makeWav } from './helpers/test-wave.ts';
import {
  openChatDrawer,
  sendChat,
  waitForAppFonts,
  waitForPlaybackProjection,
  waitForPlayState,
  waitForState,
} from './helpers/wait.ts';

import {
  answerProClock,
  PRO_ROOM_CODE,
  OWNER_RECOVERY_CLAIM,
  PRESENCE_INCARNATION_ID,
  PRO_SIGNALING_ORIGIN,
  ownerSnapshot,
  proCorsHeaders,
  fulfillProJson,
  heartbeatReply,
  setProPlaylist,
} from './helpers/pro-room-fixture.ts';

test.describe('Critical browser release gate', () => {
  test('loads the announcement through fresh Standard host and guest bootstrap', async ({
    page,
    browser,
  }) => {
    const message = 'Maintenance is complete. Please refresh before joining a room.';
    let hostRequests = 0;
    await injectPeerServer(page);
    await page.route('**/api/announcement/current', (route) => {
      hostRequests += 1;
      return route.fulfill({ json: { enabled: true, id: 'bootstrap-notice', message } });
    });
    await page.goto('/');
    await expect(page.locator('#btn-setup-host')).toBeVisible();
    expect(hostRequests).toBe(0);

    const code = await setupHostAndStart(page);
    await openChatDrawer(page);
    await expect(page.locator('#chat-pinned-notice')).toBeVisible();
    await expect(page.locator('#chat-pinned-notice')).toContainText(message);
    expect(hostRequests).toBe(1);

    const guestContext = await browser.newContext({ baseURL: E2E_APP_ORIGIN });
    try {
      const guest = await guestContext.newPage();
      let guestRequests = 0;
      await injectPeerServer(guest);
      await guest.route('**/api/announcement/current', (route) => {
        guestRequests += 1;
        return route.fulfill({ json: { enabled: true, id: 'bootstrap-notice', message } });
      });
      await setupGuest(guest, code);
      await openChatDrawer(guest);
      await expect(guest.locator('#chat-pinned-notice')).toBeVisible();
      await expect(guest.locator('#chat-pinned-notice')).toContainText(message);
      // A host-forwarded banner alone must not hide a broken guest loader.
      expect(guestRequests).toBe(1);
      await sendChat(page, 'History before clear');
      await expect(guest.locator('#chat-messages')).toContainText('History before clear');
      await sendChat(page, '/clear');
      await expect(guest.locator('#chat-messages')).not.toContainText('History before clear');
      await expect(page.locator('#chat-pinned-notice')).toBeVisible();
      await expect(guest.locator('#chat-pinned-notice')).toBeVisible();
      await expect(guest.locator('#chat-pinned-notice-text')).toHaveText(message);
    } finally {
      await guestContext.close();
    }
  });

  test('keeps notice text outside the dismiss hit area in both page and text directions', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await injectPeerServer(page);
    await page.route('**/api/announcement/current', (route) =>
      route.fulfill({ json: { enabled: false } }),
    );
    await setupHostAndStart(page);
    await openChatDrawer(page);
    const banner = page.locator('#chat-pinned-notice');
    const body = page.locator('#chat-pinned-notice-text');
    const dismiss = page.locator('#btn-chat-notice-close');
    for (const direction of ['ltr', 'rtl']) {
      for (const message of [
        'Maintenance is complete. Please refresh the page before joining a room.',
        'اكتملت الصيانة. يرجى تحديث الصفحة قبل الانضمام إلى الغرفة.',
      ]) {
        await page.evaluate(
          ({ direction, message }) => {
            document.documentElement.dir = direction;
            const bus = (
              window as unknown as { __MUSIXQUARE_BUS__: { emit: (...args: unknown[]) => void } }
            ).__MUSIXQUARE_BUS__;
            bus.emit('chat:notice-message', 'MUSIXQUARE', message, Date.now(), {
              source: 'service',
              id: `${direction}-${message}`,
            });
          },
          { direction, message },
        );
        await expect(banner).toBeVisible();
        const textBox = (await body.boundingBox())!;
        const closeBox = (await dismiss.boundingBox())!;
        if (direction === 'ltr') {
          expect(textBox.x + textBox.width).toBeLessThanOrEqual(closeBox.x);
        } else {
          expect(textBox.x).toBeGreaterThanOrEqual(closeBox.x + closeBox.width);
        }
        // The first body line used to share the dismiss button's vertical area.
        await body.click({ position: { x: direction === 'ltr' ? textBox.width - 1 : 1, y: 2 } });
        await expect(page.locator('#dialog-overlay')).toHaveClass(/show/);
        await expect(page.locator('#dialog-message')).toHaveText(message);
        // Close with the key: this loop is faster than a person, and the app ignores
        // a click that comes within 400 ms of the last one on a window's button.
        await page.locator('#btn-dialog-ok').press('Enter');
        await expect(banner).toBeVisible();
        await dismiss.click();
        await expect(banner).toBeHidden();
      }
    }
  });

  test('centres the notice dismiss X on the header time in both page directions', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await injectPeerServer(page);
    await page.route('**/api/announcement/current', (route) =>
      route.fulfill({ json: { enabled: false } }),
    );
    await setupHostAndStart(page);
    await openChatDrawer(page);
    // Measure the ink with the app's own faces, not a device fallback.
    await waitForAppFonts(page);
    const banner = page.locator('#chat-pinned-notice');
    const label = page.locator('#chat-pinned-notice-label');
    const time = page.locator('#chat-pinned-notice-time');
    const close = page.locator('#btn-chat-notice-close .chat-pinned-notice-close');
    for (const direction of ['ltr', 'rtl']) {
      // A label in a taller fallback font must not move the time off the X's line.
      for (const labelText of [null, 'إعلان · HOST']) {
        await page.evaluate(
          ({ direction, id }) => {
            document.documentElement.dir = direction;
            const bus = (
              window as unknown as { __MUSIXQUARE_BUS__: { emit: (...args: unknown[]) => void } }
            ).__MUSIXQUARE_BUS__;
            bus.emit('chat:notice-message', 'HOST', 'Drop your playlist recs', Date.now(), {
              source: 'service',
              id,
            });
          },
          { direction, id: `${direction}-${labelText ?? 'label'}` },
        );
        await expect(banner).toBeVisible();
        if (labelText) {
          await label.evaluate((element, text) => {
            element.textContent = text;
          }, labelText);
        }
        await snapToDevicePixels(banner);
        const closeInk = await readInkBox(page, banner, close);
        const timeInk = await readInkBox(page, banner, time);
        const width = (await banner.boundingBox())!.width;
        expect(Math.abs(closeInk.centerY - timeInk.centerY)).toBeLessThanOrEqual(0.5);
        // The X keeps the label's 16px inset on its own side of the banner.
        const inset = direction === 'ltr' ? width - closeInk.right : closeInk.left;
        expect(inset).toBeGreaterThanOrEqual(15.5);
        expect(inset).toBeLessThanOrEqual(17.5);
      }
    }
  });

  test('keeps the notice X keyboard ring inside the clipped desktop chat drawer', async ({
    page,
  }) => {
    // On desktop the drawer hides its header, so the notice is its first
    // visible child and the drawer's overflow clips at the X's top edge.
    await page.setViewportSize({ width: 1280, height: 800 });
    await injectPeerServer(page);
    await page.route('**/api/announcement/current', (route) =>
      route.fulfill({ json: { enabled: false } }),
    );
    await setupHostAndStart(page);
    const close = page.locator('#btn-chat-notice-close');
    for (const forcedColors of ['none', 'active'] as const) {
      await page.emulateMedia({ forcedColors });
      await page.evaluate((id) => {
        const bus = (
          window as unknown as { __MUSIXQUARE_BUS__: { emit: (...args: unknown[]) => void } }
        ).__MUSIXQUARE_BUS__;
        bus.emit('chat:notice-message', 'HOST', 'Drop your playlist recs', Date.now(), {
          source: 'service',
          id,
        });
      }, `ring-${forcedColors}`);
      await expect(page.locator('#chat-pinned-notice')).toBeVisible();
      const readRing = () =>
        close.evaluate((button) => {
          const style = getComputedStyle(button);
          const rect = button.getBoundingClientRect();
          const banner = button.parentElement!.getBoundingClientRect();
          let clipper = button.parentElement;
          while (clipper && getComputedStyle(clipper).overflow === 'visible') {
            clipper = clipper.parentElement;
          }
          const clip = clipper!.getBoundingClientRect();
          const reach =
            Number.parseFloat(style.outlineOffset) + Number.parseFloat(style.outlineWidth);
          return {
            focusVisible: button.matches(':focus-visible'),
            outline: `${style.outlineStyle} ${style.outlineWidth} offset ${style.outlineOffset}`,
            target: [rect.width, rect.height],
            clipper: clipper!.id,
            // Gaps from the ring's outer edge to the drawer clip and the banner edges.
            clipTop: rect.top - reach - clip.top,
            clipEnd: clip.right - (rect.right + reach),
            bannerTop: rect.top - reach - banner.top,
            bannerEnd: banner.right - (rect.right + reach),
          };
        });
      // Real keyboard focus: Tab from the notice's open button to its X.
      await page.locator('#btn-chat-notice-open').focus();
      if (forcedColors === 'active') {
        // The system circle every button gets also stays off the banner edge.
        const circle = await readRing();
        expect(circle.outline).toMatch(/^solid 1px/);
        expect(circle.bannerTop).toBeGreaterThanOrEqual(1);
      }
      await page.keyboard.press('Tab');
      await expect(close).toBeFocused();
      const ring = await readRing();
      expect(ring.focusVisible).toBe(true);
      expect(ring.outline).toMatch(forcedColors === 'active' ? /^solid 3px/ : /^solid 2px/);
      expect(ring.target).toEqual([32, 32]);
      expect(ring.clipper).toBe('chat-drawer');
      expect(ring.clipTop).toBeGreaterThanOrEqual(1);
      expect(ring.clipEnd).toBeGreaterThanOrEqual(1);
      expect(ring.bannerTop).toBeGreaterThanOrEqual(1);
      expect(ring.bannerEnd).toBeGreaterThanOrEqual(1);
    }
  });

  test('opens the native file picker from the active media-source dialog', async ({ page }) => {
    await injectPeerServer(page);
    await setupHostAndStart(page);

    await page.locator('#btn-media-source').click();
    await expect(page.locator('#media-source-overlay')).toHaveClass(/active/u);
    await expect(page.locator('#file-input')).toHaveCount(1);
    await expect(page.locator('#media-source-overlay #file-input')).toHaveCount(1);

    const chooserPromise = page.waitForEvent('filechooser');
    await page.locator('#btn-local-file').click();
    const chooser = await chooserPromise;

    expect(chooser.isMultiple()).toBe(true);
  });

  test('consumes an owner-recovery link, joins PRO, and restores server permissions', async ({
    page,
  }) => {
    await injectPeerServer(page);
    let announcementRequests = 0;
    await page.route('**/api/announcement/current', (route) => {
      announcementRequests += 1;
      return route.fulfill({
        json: { enabled: true, id: 'pro-bootstrap-notice', message: 'PRO announcement' },
      });
    });
    await page.addInitScript((signalingUrl) => {
      (window as unknown as Record<string, unknown>).__MUSIXQUARE_TRANSPORT__ = {
        provider: 'cloudflare',
        signalingUrl,
      };
    }, `${PRO_SIGNALING_ORIGIN}/api/rooms`);

    let recoveredBody: unknown = null;
    let recoveryRequests = 0;
    let signalingSocketUrl = '';
    const pageErrors: string[] = [];
    const proRequests: string[] = [];
    const proRequestOrigins = new Set<string>();
    page.on('pageerror', (error) => pageErrors.push(String(error)));

    await page.routeWebSocket(
      (url) => url.pathname.includes('/api/pro-rooms/'),
      (socket) => {
        signalingSocketUrl = socket.url();
        socket.onMessage((raw) => {
          if (typeof raw !== 'string') return;
          const frame = JSON.parse(raw) as Record<string, unknown>;
          answerProClock(socket, frame);
        });
      },
    );

    const snapshot = ownerSnapshot();
    await page.route('**/api/pro-room/**', async (route) => {
      const request = route.request();
      const requestUrl = new URL(request.url());
      const pathname = requestUrl.pathname;
      proRequestOrigins.add(requestUrl.origin);
      proRequests.push(`${request.method()} ${pathname}`);
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: proCorsHeaders(page), body: '' });
        return;
      }
      if (pathname.endsWith(`/v1/rooms/${PRO_ROOM_CODE}/bootstrap`)) {
        await fulfillProJson(page, route, {
          roomCode: PRO_ROOM_CODE,
          status: 'pin_required',
          passwordRequired: true,
        });
        return;
      }
      if (pathname.endsWith(`/v1/rooms/${PRO_ROOM_CODE}/owner-recovery`)) {
        recoveryRequests += 1;
        recoveredBody = request.postDataJSON();
        await fulfillProJson(page, route, { snapshot });
        return;
      }
      if (pathname.endsWith(`/v1/rooms/${PRO_ROOM_CODE}/signaling-tickets`)) {
        await fulfillProJson(page, route, {
          ticket: `${'c'.repeat(32)}.${'D'.repeat(43)}`,
          expiresAtMs: Date.now() + 60_000,
          role: 'member',
          coordinatorEpoch: 2,
          presenceIncarnationId: PRESENCE_INCARNATION_ID,
          ticketSequence: 1,
          pendingPlaybackTransition: null,
        });
        return;
      }
      if (pathname.endsWith(`/v1/rooms/${PRO_ROOM_CODE}/presence/heartbeat`)) {
        await fulfillProJson(page, route, heartbeatReply(snapshot));
        return;
      }
      await fulfillProJson(page, route, { error: 'TEST_ADJUNCT_UNAVAILABLE' }, 503);
    });

    await page.goto(`/${PRO_ROOM_CODE}#pro-recovery=${OWNER_RECOVERY_CLAIM}`);
    await expect.poll(() => new URL(page.url()).hash).toBe('');

    const start = page.locator('#btn-setup-confirm:not([disabled])');
    await start.waitFor({ state: 'visible' });
    await start.click();

    try {
      await page.waitForFunction(
        () => {
          const getState = (window as unknown as Record<string, unknown>)
            .__MUSIXQUARE_GET_STATE__ as ((path: string) => unknown) | undefined;
          if (!getState) return false;
          const context = getState('room.context') as
            { kind?: unknown; role?: unknown; capabilities?: unknown } | undefined;
          return (
            context?.kind === 'pro' &&
            context.role === 'member' &&
            Array.isArray(context.capabilities) &&
            context.capabilities.includes('room.configure') &&
            context.capabilities.includes('members.manage')
          );
        },
        undefined,
        { timeout: 20_000 },
      );
    } catch (error) {
      const diagnostic = await page.evaluate(() => {
        const getState = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
          ((path: string) => unknown) | undefined;
        return {
          context: getState?.('room.context'),
          dialogTitle: document.getElementById('dialog-title')?.textContent,
          dialogMessage: document.getElementById('dialog-message')?.textContent,
        };
      });
      throw new Error(
        `PRO recovery browser gate did not converge: ${JSON.stringify({
          recoveryRequests,
          signalingSocketUrl,
          proRequests,
          proRequestOrigins: [...proRequestOrigins],
          diagnostic,
          pageErrors,
        })}`,
        { cause: error },
      );
    }

    if (await page.locator('#dialog-overlay.show').isVisible()) {
      const dialog = await page.locator('#dialog-overlay.show').textContent();
      throw new Error(
        `PRO recovery completed authority but left an error dialog: ${JSON.stringify({
          dialog,
          recoveryRequests,
          signalingSocketUrl,
          proRequests,
          proRequestOrigins: [...proRequestOrigins],
          pageErrors,
        })}`,
      );
    }
    await expect(page.locator('#setup-overlay')).not.toHaveClass(/active/);
    expect(recoveryRequests).toBe(1);
    expect(recoveredBody).toEqual({ claimToken: OWNER_RECOVERY_CLAIM });
    expect(signalingSocketUrl).toBe(`${PRO_SIGNALING_ORIGIN}/api/pro-rooms/${PRO_ROOM_CODE}/ws`);
    expect([...proRequestOrigins]).toEqual([E2E_APP_ORIGIN]);
    expect(pageErrors).toEqual([]);
    await openChatDrawer(page);
    await expect(page.locator('#chat-pinned-notice')).toBeVisible();
    await expect(page.locator('#chat-pinned-notice')).toContainText('PRO announcement');
    expect(announcementRequests).toBe(1);
  });

  test('PRO plays a stored file from the Play button on the calibrated server clock', async ({
    page,
  }) => {
    const queueItemId = '22222222-2222-4222-8222-222222222222';
    const transitionId = `transition_${'e'.repeat(22)}`;
    const file = makeWav(30);
    const asset = {
      kind: 'pro-r2',
      assetId: 'asset_playback_0001',
      version: 1,
      byteLength: file.byteLength,
      mime: 'audio/wav',
    };
    // The server's wall clock runs ahead of this device's. A start planned on
    // the device's own clock would miss the server's instant by this much.
    const serverAheadMs = 60_000;
    const serverNowMs = () => Date.now() + serverAheadMs;
    const snapshot = ownerSnapshot();
    setProPlaylist(snapshot, [{ queueItemId, name: 'Stored track.wav', source: asset }]);
    snapshot.playlistRevision = 1;
    // The room rests paused at the start of its track.
    snapshot.currentQueueItemId = queueItemId;
    snapshot.playback = {
      ...(snapshot.playback as Record<string, unknown>),
      revision: 1,
      state: 'paused',
      queueItemId,
    };
    const commands: Array<Record<string, unknown>> = [];
    const readiness: Array<Record<string, unknown>> = [];
    let executeAtMs = 0;
    let target: Record<string, unknown> | undefined;
    let sendEvent: ((event: object) => void) | undefined;

    await injectPeerServer(page);
    await page.addInitScript((signalingUrl) => {
      (window as unknown as Record<string, unknown>).__MUSIXQUARE_TRANSPORT__ = {
        provider: 'cloudflare',
        signalingUrl,
      };
    }, `${PRO_SIGNALING_ORIGIN}/api/rooms`);
    await page.routeWebSocket(
      (url) => url.pathname.includes('/api/pro-rooms/'),
      (socket) => {
        sendEvent = (event) =>
          socket.send(
            JSON.stringify({
              type: 'pro-server-event',
              version: 1,
              roomCode: PRO_ROOM_CODE,
              coordinatorEpoch: 2,
              event,
            }),
          );
        socket.onMessage((raw) => {
          if (typeof raw !== 'string') return;
          answerProClock(socket, JSON.parse(raw) as Record<string, unknown>, serverNowMs);
        });
      },
    );
    // Under /api/ the service worker leaves the request alone. Elsewhere it would
    // fetch the file itself once it controls the page, past this route.
    await page.route('**/api/test-stored-track', (route) =>
      route.fulfill({ status: 200, contentType: 'audio/wav', body: file }),
    );
    await page.route('**/api/pro-room/**', async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (pathname.endsWith('/bootstrap')) {
        await fulfillProJson(page, route, {
          roomCode: PRO_ROOM_CODE,
          status: 'pin_required',
          passwordRequired: true,
        });
      } else if (pathname.endsWith('/owner-recovery') || pathname.endsWith('/snapshot')) {
        await fulfillProJson(page, route, { snapshot });
      } else if (pathname.endsWith('/signaling-tickets')) {
        await fulfillProJson(page, route, {
          ticket: `${'c'.repeat(32)}.${'D'.repeat(43)}`,
          expiresAtMs: serverNowMs() + 60_000,
          role: 'member',
          coordinatorEpoch: 2,
          presenceIncarnationId: PRESENCE_INCARNATION_ID,
          ticketSequence: 1,
          pendingPlaybackTransition: null,
        });
      } else if (pathname.endsWith('/presence/heartbeat')) {
        await fulfillProJson(page, route, heartbeatReply(snapshot));
      } else if (pathname.endsWith(`/media/${asset.assetId}/download`)) {
        await fulfillProJson(page, route, {
          asset,
          download: {
            url: `${E2E_APP_ORIGIN}/api/test-stored-track`,
            expiresAtMs: serverNowMs() + 600_000,
          },
        });
      } else if (pathname.endsWith('/playback/commands')) {
        commands.push(request.postDataJSON() as Record<string, unknown>);
        const nowMs = serverNowMs();
        target = {
          ...(snapshot.playback as Record<string, unknown>),
          revision: 2,
          state: 'playing',
          positionSeconds: 0,
          updatedAtMs: nowMs,
        };
        const transition = {
          type: 'pro-playback-prepare',
          transitionId,
          serverTimeMs: nowMs,
          deadlineAtMs: nowMs + 3_000,
          basePlaybackRevision: 1,
          target,
          timingMode: 'zero-start',
        };
        await fulfillProJson(page, route, {
          schemaVersion: 1,
          roomCode: PRO_ROOM_CODE,
          status: 'preparing',
          playback: snapshot.playback,
          serverTimeMs: nowMs,
          transition,
        });
      } else if (pathname.endsWith(`/playback/transitions/${transitionId}/ready`)) {
        readiness.push(request.postDataJSON() as Record<string, unknown>);
        // The room's only device is ready, so the server commits.
        const nowMs = serverNowMs();
        executeAtMs = nowMs + 700;
        snapshot.playback = { ...target, updatedAtMs: executeAtMs };
        snapshot.revision = Number(snapshot.revision) + 1;
        await fulfillProJson(page, route, {
          ok: true,
          transitionId,
          status: 'committed',
          playbackRevision: 2,
        });
        sendEvent?.({
          type: 'pro-playback-commit',
          transitionId,
          serverTimeMs: nowMs,
          executeAtMs,
          playback: snapshot.playback,
          timingMode: 'zero-start',
        });
      } else {
        await fulfillProJson(page, route, { error: 'TEST_ADJUNCT_UNAVAILABLE' }, 503);
      }
    });

    await page.goto(`/${PRO_ROOM_CODE}#pro-recovery=${OWNER_RECOVERY_CLAIM}`);
    await page.locator('#btn-setup-confirm:not([disabled])').click();
    await expect(page.locator('#setup-overlay')).not.toHaveClass(/active/);
    await expect(page.locator('#play-btn')).toBeEnabled();
    await page.locator('#play-btn').click();

    await waitForPlaybackProjection(page, 'PLAYING_AUDIO', 20_000);
    await waitForPlayState(page, true);
    // Play goes to the server, and the start waits for this device's file.
    expect(commands).toEqual([{ type: 'play', baseRevision: 1 }]);
    expect(readiness).toEqual([
      expect.objectContaining({ basePlaybackRevision: 1, status: 'ready' }),
    ]);
    // The file started at the server's instant: its position is the server time
    // that has passed since.
    await expect
      .poll(async () => {
        const position = Number(await page.locator('#seek-slider').inputValue());
        if (position < 1) return Number.POSITIVE_INFINITY;
        return Math.abs(position - (serverNowMs() - executeAtMs) / 1_000);
      })
      .toBeLessThan(1);
  });

  test('PRO owner slowmode preserves an unsent draft and allows retry when disabled', async ({
    page,
  }) => {
    await injectPeerServer(page);
    await page.addInitScript((signalingUrl) => {
      (window as unknown as Record<string, unknown>).__MUSIXQUARE_TRANSPORT__ = {
        provider: 'cloudflare',
        signalingUrl,
      };
    }, `${PRO_SIGNALING_ORIGIN}/api/rooms`);

    const messages: string[] = [];
    const chatControl: { send?: (revision: number, seconds: number) => void } = {};
    await page.routeWebSocket(
      (url) => url.pathname.includes('/api/pro-rooms/'),
      (socket) => {
        chatControl.send = (revision, seconds) => {
          socket.send(
            JSON.stringify({
              type: 'pro-realtime',
              version: 1,
              eventId: `chat-control-${revision}`,
              roomCode: PRO_ROOM_CODE,
              coordinatorEpoch: 2,
              channel: 'chat-control-snapshot',
              sender: {
                participantId: 'server',
                presenceIncarnationId: 'server-chat-state',
                displayName: 'MUSIXQUARE',
              },
              payload: {
                revision,
                frozen: false,
                filterEnabled: false,
                slowmodeSeconds: seconds,
                muted: false,
              },
            }),
          );
        };
        socket.onMessage((raw) => {
          if (typeof raw !== 'string') return;
          const frame = JSON.parse(raw) as Record<string, unknown>;
          answerProClock(socket, frame);
          const payload = frame.payload as { kind?: string; text?: string } | undefined;
          if (
            frame.type === 'pro-realtime' &&
            frame.channel === 'chat' &&
            payload?.kind === 'message'
          ) {
            messages.push(payload.text ?? '');
          }
        });
      },
    );

    const snapshot = ownerSnapshot();
    await page.route('**/api/pro-room/**', async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: proCorsHeaders(page), body: '' });
      } else if (pathname.endsWith(`/v1/rooms/${PRO_ROOM_CODE}/bootstrap`)) {
        await fulfillProJson(page, route, {
          roomCode: PRO_ROOM_CODE,
          status: 'pin_required',
          passwordRequired: true,
        });
      } else if (pathname.endsWith(`/v1/rooms/${PRO_ROOM_CODE}/owner-recovery`)) {
        await fulfillProJson(page, route, { snapshot });
      } else if (pathname.endsWith(`/v1/rooms/${PRO_ROOM_CODE}/presence/heartbeat`)) {
        await fulfillProJson(page, route, heartbeatReply(snapshot));
      } else if (pathname.endsWith(`/v1/rooms/${PRO_ROOM_CODE}/signaling-tickets`)) {
        await fulfillProJson(page, route, {
          ticket: `${'c'.repeat(32)}.${'D'.repeat(43)}`,
          expiresAtMs: Date.now() + 60_000,
          role: 'member',
          coordinatorEpoch: 2,
          presenceIncarnationId: PRESENCE_INCARNATION_ID,
          ticketSequence: 1,
          pendingPlaybackTransition: null,
        });
      } else {
        await fulfillProJson(page, route, { error: 'TEST_ADJUNCT_UNAVAILABLE' }, 503);
      }
    });

    await page.goto(`/${PRO_ROOM_CODE}#pro-recovery=${OWNER_RECOVERY_CLAIM}`);
    await page.locator('#btn-setup-confirm:not([disabled])').click();
    await waitForState(page, 'room.context.kind', 'pro');
    await openChatDrawer(page);
    await page.waitForFunction(() => {
      const getState = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as (
        path: string,
      ) => unknown;
      const participants = getState('network.lastKnownDeviceList') as {
        id: string;
        role?: string;
      }[];
      return participants.some(
        (participant) =>
          participant.id === getState('network.myId') && participant.role === 'owner',
      );
    });
    await expect.poll(() => typeof chatControl.send).toBe('function');
    chatControl.send!(1, 60);
    await waitForState(page, 'network.slowmodeSeconds', 60);

    await sendChat(page, 'First accepted PRO message');
    await expect.poll(() => messages).toEqual(['First accepted PRO message']);
    await expect(page.locator('#chat-input')).toHaveText('');
    await sendChat(page, 'Second PRO message remains a draft');
    await expect(page.locator('#chat-input')).toHaveText('Second PRO message remains a draft');
    await expect(page.locator('.chat-bubble.mine')).toHaveCount(1);
    await expect(page.locator('#toast-msg')).toContainText(
      /seconds before sending|초 후에 메시지/u,
    );
    expect(messages).toEqual(['First accepted PRO message']);

    // The rejected attempt must not consume the draft or the duplicate-send stamp.
    chatControl.send!(2, 0);
    await waitForState(page, 'network.slowmodeSeconds', 0);
    await page.locator('#btn-chat-send').click();
    await expect
      .poll(() => messages)
      .toEqual(['First accepted PRO message', 'Second PRO message remains a draft']);
    await expect(page.locator('#chat-input')).toHaveText('');
    await expect(page.locator('.chat-bubble.mine')).toHaveCount(2);
  });

  for (const scenario of [
    { kind: 'message', draft: 'Recovered ordinary draft' },
    { kind: 'whisper', draft: '/w Recipient Recovered private draft' },
    { kind: 'freeze', draft: '/freeze on' },
  ]) {
    test(`PRO recovery preserves a rejected ${scenario.kind} submission for explicit retry`, async ({
      page,
    }) => {
      await injectPeerServer(page);
      await page.addInitScript((signalingUrl) => {
        (window as unknown as Record<string, unknown>).__MUSIXQUARE_TRANSPORT__ = {
          provider: 'cloudflare',
          signalingUrl,
        };
      }, `${PRO_SIGNALING_ORIGIN}/api/rooms`);
      const frames: Record<string, unknown>[] = [];
      let connections = 0;
      let closeSocket: (() => Promise<void>) | undefined;
      let ticketCount = 0;
      let ticketBlocked = false;
      let releaseTicket = () => {};
      const ticketGate = new Promise<void>((resolve) => {
        releaseTicket = resolve;
      });
      await page.routeWebSocket(
        (url) => url.pathname.includes('/api/pro-rooms/'),
        (socket) => {
          connections++;
          closeSocket = () => socket.close({ code: 1001, reason: 'Test transient disconnect' });
          socket.onMessage((raw) => {
            if (typeof raw !== 'string') return;
            const frame = JSON.parse(raw) as Record<string, unknown>;
            answerProClock(socket, frame);
            if (frame.type === 'pro-realtime' && frame.channel === 'chat') {
              frames.push(frame.payload as Record<string, unknown>);
            }
          });
        },
      );
      const snapshot = ownerSnapshot();
      (snapshot.presence as { participants: unknown[] }).participants.push({
        participantId: 'participant_00002',
        memberId: 'member_0000000002',
        memberDisplayNumber: 7,
        isAuthenticated: false,
        displayName: 'Recipient',
        devicePlatform: 'other',
        role: 'member',
        capabilities: [],
        joinedAtMs: Date.now(),
      });
      await page.route('**/api/pro-room/**', async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() === 'OPTIONS') {
          await route.fulfill({ status: 204, headers: proCorsHeaders(page), body: '' });
        } else if (path.endsWith('/bootstrap')) {
          await fulfillProJson(page, route, {
            roomCode: PRO_ROOM_CODE,
            status: 'pin_required',
            passwordRequired: true,
          });
        } else if (path.endsWith('/owner-recovery')) {
          await fulfillProJson(page, route, { snapshot });
        } else if (path.endsWith('/presence/heartbeat')) {
          await fulfillProJson(page, route, heartbeatReply(snapshot));
        } else if (path.endsWith('/signaling-tickets')) {
          ticketCount++;
          if (ticketCount > 1) {
            ticketBlocked = true;
            await ticketGate;
          }
          await fulfillProJson(page, route, {
            ticket: `${'c'.repeat(32)}.${'D'.repeat(43)}`,
            expiresAtMs: Date.now() + 60_000,
            role: 'member',
            coordinatorEpoch: 2,
            presenceIncarnationId: PRESENCE_INCARNATION_ID,
            ticketSequence: ticketCount,
            pendingPlaybackTransition: null,
          });
        } else {
          await fulfillProJson(page, route, { error: 'TEST_ADJUNCT_UNAVAILABLE' }, 503);
        }
      });
      await page.goto(`/${PRO_ROOM_CODE}#pro-recovery=${OWNER_RECOVERY_CLAIM}`);
      await page.locator('#btn-setup-confirm:not([disabled])').click();
      await waitForState(page, 'room.context.kind', 'pro');
      await openChatDrawer(page);
      await sendChat(page, 'Connected control');
      await expect.poll(() => frames.length).toBe(1);
      expect(frames[0]).toMatchObject({ kind: 'message', text: 'Connected control' });
      await closeSocket!();
      await expect.poll(() => ticketBlocked).toBe(true);
      try {
        await sendChat(page, scenario.draft);
        await expect(page.locator('#chat-input')).toHaveText(scenario.draft);
        await expect(page.locator('.chat-bubble.mine')).toHaveCount(1);
        await expect(page.locator('#chat-messages')).toContainText(
          /Could not connect|연결하지 못/u,
        );
        await waitForState(page, 'network.chatFrozen', false);
        expect(frames).toHaveLength(1);
      } finally {
        releaseTicket();
      }
      await expect.poll(() => connections).toBe(2);
      // Recovery itself must not automatically publish the retained command.
      expect(frames).toHaveLength(1);
      await page.locator('#btn-chat-send').click();
      await expect.poll(() => frames.length).toBe(2);
      expect(frames[1]).toMatchObject({ kind: scenario.kind });
      await expect(page.locator('#chat-input')).toHaveText('');
      if (scenario.kind === 'freeze') {
        expect(frames[1]).toMatchObject({ on: true });
        await waitForState(page, 'network.chatFrozen', true);
      } else {
        expect(frames[1]).toMatchObject({
          text: scenario.kind === 'message' ? scenario.draft : 'Recovered private draft',
        });
        await expect(page.locator('.chat-bubble.mine')).toHaveCount(2);
      }
    });
  }

  test('consumes an OAuth callback outcome once and scrubs it from the URL', async ({ page }) => {
    await injectPeerServer(page);
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          configured: true,
          authenticated: false,
          account: null,
          statsScope: null,
        }),
      }),
    );

    await page.goto('/?accountAuth=cancelled&browserGate=1');

    await expect.poll(() => new URL(page.url()).searchParams.has('accountAuth')).toBe(false);
    expect(new URL(page.url()).searchParams.get('browserGate')).toBe('1');
    await expect(
      page.locator('.toast, [role="alert"]').filter({ hasText: /취소|cancel/i }),
    ).toBeVisible();

    await page.reload();
    await expect(
      page.locator('.toast, [role="alert"]').filter({ hasText: /취소|cancel/i }),
    ).toHaveCount(0);
  });
});
