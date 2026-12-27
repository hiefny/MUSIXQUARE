import { test, expect, type Page } from '@playwright/test';
import { injectPeerServer } from './helpers/peer-server.ts';
import { makeWav } from './helpers/test-wave.ts';
import { navigateToSubtab, navigateToTab } from './helpers/wait.ts';
import { fulfillProJson, OWNER_RECOVERY_CLAIM, PRO_ROOM_CODE } from './helpers/pro-room-fixture.ts';
import { E2E_APP_ORIGIN } from './config.ts';
import type {} from '../src/control/browser.ts';

async function open(page: Page) {
  await injectPeerServer(page);
  await page.goto(E2E_APP_ORIGIN);
  await expect(page.locator('#btn-setup-host')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.mx?.version)).toBe(2);
}

test('browser control exposes only current, detached user-level operations', async ({ page }) => {
  await open(page);
  const res = await page.evaluate(async () => {
    const mx = window.mx!;
    return {
      caps: await mx.getCapabilities(),
      unsafe: await mx.invoke('setState'),
      proto: await mx.invoke('constructor'),
      apiFrozen: Object.isFrozen(mx) && Object.isFrozen(mx.playback),
      bad: await mx.room.join('abc'),
      invalid: await mx.invoke('room.create', { force: true }),
      noRoom: await mx.playback.next(),
    };
  });
  expect(res.apiFrozen).toBe(true);
  expect(res.caps).toMatchObject({
    ok: true,
    data: { commands: expect.arrayContaining(['room.create', 'room.join']) },
  });
  expect(JSON.stringify(res.caps)).not.toContain('playback.next');
  expect(res.unsafe).toMatchObject({ ok: false, error: { code: 'UNKNOWN_COMMAND' } });
  expect(res.proto).toMatchObject({ ok: false, error: { code: 'UNKNOWN_COMMAND' } });
  expect(res.invalid).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
  expect(res.bad).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
  expect(res.noRoom).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  await expect(page.locator('#btn-setup-host')).toBeVisible();
});

test('reports missing WebRTC before changing Standard setup and leaves PRO available', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'RTCPeerConnection', { configurable: true, value: undefined });
  });
  await open(page);
  const result = await page.evaluate(async () => ({
    capabilities: await window.mx!.getCapabilities(),
    create: await window.mx!.room.create(),
    join: await window.mx!.room.join('123456'),
    room: await window.mx!.room.get(),
    theme: await window.mx!.settings.theme('dark'),
  }));
  if (!result.capabilities.ok) throw Error('Expected capabilities');
  expect(result.capabilities.data.commands).not.toContain('room.create');
  expect(result.capabilities.data.commands).toContain('room.join');
  for (const response of [result.create, result.join])
    expect(response).toMatchObject({
      ok: false,
      error: { code: 'WEBRTC_UNAVAILABLE', retryable: false },
    });
  expect(result.room).toMatchObject({ data: { status: 'setup', role: 'idle' } });
  expect(result.theme).toMatchObject({ data: { theme: 'dark' } });
  await expect(page.locator('#btn-setup-host')).toBeVisible();
});

test('control clients can host, join, sync and manage playback without private hooks', async ({
  page,
  browser,
}) => {
  const guest = await browser.newPage();
  try {
    await Promise.all([open(page), open(guest)]);
    const created = await page.evaluate(() => window.mx!.room.create());
    expect(created).toMatchObject({ ok: true, data: { status: 'connected', role: 'host' } });
    if (!created.ok) throw Error('Room not created');
    const code = created.data.roomCode;
    if (!code) throw Error('Expected an invite code');
    expect(code).toMatch(/^[1-9]\d{5}$/);
    expect((await guest.evaluate((value) => window.mx!.room.join(value), code)).ok).toBe(true);
    await expect
      .poll(() => page.evaluate(() => window.mx!.room.get()))
      .toMatchObject({ data: { participantCount: 2 } });
    await expect
      .poll(() => guest.evaluate(() => window.mx!.room.get()))
      .toMatchObject({ data: { status: 'connected', role: 'guest' } });
    expect(await guest.evaluate(() => window.mx!.playback.next())).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    expect(await guest.evaluate(() => window.mx!.queue.add('dEmO12aBc34'))).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    const added = await page.evaluate((base64) => {
      const audio = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      return window.mx!.queue.addFiles(
        ['Alpha', 'Bravo'].map((name) => new File([audio], name + '.wav', { type: 'audio/wav' })),
      );
    }, makeWav(24).toString('base64'));
    expect(added.ok).toBe(true);
    await expect
      .poll(() => guest.evaluate(() => window.mx!.playback.get()))
      .toMatchObject({ data: { title: 'Alpha', state: 'paused' } });
    await expect
      .poll(() => page.evaluate(() => window.mx!.playback.get()))
      .toMatchObject({ data: { title: 'Alpha', controlReady: true } });
    expect(await page.evaluate(() => window.mx!.playback.play())).toMatchObject({ ok: true });
    await expect
      .poll(() => guest.evaluate(() => window.mx!.playback.get()))
      .toMatchObject({ data: { state: 'playing' } });
    expect(await page.evaluate(() => window.mx!.playback.play())).toMatchObject({
      ok: true,
      data: { status: 'unchanged' },
    });
    expect((await page.evaluate(() => window.mx!.playback.seek(9))).ok).toBe(true);
    await expect
      .poll(() =>
        guest.evaluate(async () => {
          const r = await window.mx!.playback.get();
          return r.ok ? r.data.positionSeconds : 0;
        }),
      )
      .toBeGreaterThan(8);
    expect((await page.evaluate(() => window.mx!.playback.pause())).ok).toBe(true);
    await expect
      .poll(() => guest.evaluate(() => window.mx!.playback.get()))
      .toMatchObject({ data: { state: 'paused' } });
    expect(await page.evaluate(() => window.mx!.playback.pause())).toMatchObject({
      ok: true,
      data: { status: 'unchanged' },
    });
    expect((await page.evaluate(() => window.mx!.playback.next())).ok).toBe(true);
    await expect
      .poll(() => guest.evaluate(() => window.mx!.playback.get()))
      .toMatchObject({ data: { title: 'Bravo' } });
    expect((await page.evaluate(() => window.mx!.audio.volume(31))).ok).toBe(true);
    expect((await page.evaluate(() => window.mx!.audio.eq('bright'))).ok).toBe(true);
    expect((await guest.evaluate(() => window.mx!.audio.channel('left'))).ok).toBe(true);
    expect((await page.evaluate(() => window.mx!.settings.theme('dark'))).ok).toBe(true);
    await page.evaluate(() =>
      window.mx!.queue.setMode({ repeatMode: 'all', shuffleEnabled: true }),
    );
    await expect
      .poll(() => guest.evaluate(() => window.mx!.getState()))
      .toMatchObject({
        data: {
          settings: { volumePercent: 31, channel: 'left' },
          queueMode: { repeatMode: 'all', shuffleEnabled: true },
          effects: { equalizer: { bandsDb: [0, -2, 0, 4, 6] } },
        },
      });
    expect(
      (
        await page.evaluate(() =>
          window.mx!.audio.setEffects({
            reverb: { mixPercent: 10 },
            virtualBass: { strengthPercent: 1200 },
          }),
        )
      ).ok,
    ).toBe(false);
    expect(await page.evaluate(() => window.mx!.audio.getEffects())).toMatchObject({
      data: { effects: { reverb: { mixPercent: 0 } } },
    });
    expect(
      (await page.evaluate(() => window.mx!.queue.add('https://example.org/watch?v=dEmO12aBc34')))
        .ok,
    ).toBe(false);
    expect(
      (await page.evaluate(() => window.mx!.queue.add('https://youtu.be/dEmO12aBc34'))).ok,
    ).toBe(true);
    await expect
      .poll(() => guest.evaluate(() => window.mx!.queue.get()))
      .toMatchObject({
        data: {
          items: expect.arrayContaining([expect.objectContaining({ videoId: 'dEmO12aBc34' })]),
        },
      });
    const detached = await page.evaluate(async () => {
      const result = await window.mx!.queue.get();
      if (!result.ok) return false;
      const items = result.data.items;
      if (items.some((entry) => 'file' in entry || 'objectId' in entry)) return false;
      items.length = 0;
      const fresh = await window.mx!.queue.get();
      return fresh.ok && fresh.data.items.length === 3;
    });
    expect(detached).toBe(true);

    // The operator checks below follow the queue order, so turn off the random
    // order enabled above. With it on, the next track could be the video.
    expect(
      (
        await page.evaluate(() =>
          window.mx!.queue.setMode({ repeatMode: 'off', shuffleEnabled: false }),
        )
      ).ok,
    ).toBe(true);
    await expect
      .poll(() => page.evaluate(() => window.mx!.queue.getMode()))
      .toMatchObject({ data: { repeatMode: 'off', shuffleEnabled: false } });

    // The production bundle exposes no state hooks. Grant control in the UI,
    // then verify that the host actually switches tracks for the guest.
    const queue = await guest.evaluate(() => window.mx!.queue.get());
    if (!queue.ok || !queue.data.items[0]) throw Error('Expected the first audio item');
    const first = queue.data.items[0].queueItemId;
    const selectFirst = () => guest.evaluate((id) => window.mx!.playback.playItem(id), first);
    expect(await selectFirst()).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    await navigateToTab(page, 'settings');
    await navigateToSubtab(page, 'connect');
    const operator = page.locator('.device-entry:visible .d-op-btn');
    await expect(operator).toHaveCount(1);
    await operator.click();
    await expect
      .poll(() => guest.evaluate(() => window.mx!.getCapabilities()))
      .toMatchObject({
        data: {
          commands: expect.arrayContaining([
            'playback.playItem',
            'playback.seek',
            'playback.next',
            'queue.remove',
          ]),
        },
      });
    expect(await selectFirst()).toMatchObject({ ok: true, data: { status: 'accepted' } });
    for (const player of [page, guest]) {
      await expect
        .poll(() => player.evaluate(() => window.mx!.playback.get()))
        .toMatchObject({ data: { queueItemId: first, title: 'Alpha', controlReady: true } });
    }
    expect((await guest.evaluate(() => window.mx!.playback.seek(14))).ok).toBe(true);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const playback = await window.mx!.playback.get();
          return playback.ok ? playback.data.positionSeconds : 0;
        }),
      )
      .toBeGreaterThan(13);
    expect((await guest.evaluate(() => window.mx!.playback.next())).ok).toBe(true);
    for (const player of [page, guest]) {
      await expect
        .poll(() => player.evaluate(() => window.mx!.playback.get()))
        .toMatchObject({ data: { title: 'Bravo' } });
    }
    expect((await guest.evaluate((id) => window.mx!.queue.remove(id), first)).ok).toBe(true);
    for (const player of [page, guest]) {
      await expect
        .poll(() =>
          player.evaluate(async () => {
            const result = await window.mx!.queue.get();
            return result.ok ? result.data.items.map((entry) => entry.queueItemId) : [];
          }),
        )
        .toEqual(queue.data.items.slice(1).map((entry) => entry.queueItemId));
    }
  } finally {
    await guest.close();
  }
});

test('a PRO claim link needs a person and never enters a control snapshot', async ({ page }) => {
  await injectPeerServer(page);
  const sent: string[] = [];
  await page.route('**/api/pro-room/**', async (route) => {
    sent.push(new URL(route.request().url()).pathname);
    await fulfillProJson(page, route, { error: 'UNEXPECTED_REQUEST' }, 403);
  });
  await page.goto('/' + PRO_ROOM_CODE + '#pro-recovery=' + OWNER_RECOVERY_CLAIM);
  await expect.poll(() => page.evaluate(() => window.mx?.version)).toBe(2);
  await expect(page.locator('#btn-setup-confirm')).toBeVisible();
  const result = await page.evaluate(
    async (code) => ({
      state: await window.mx!.getState(),
      caps: await window.mx!.getCapabilities(),
      join: await window.mx!.room.join(code),
    }),
    PRO_ROOM_CODE,
  );
  expect(result.state).toMatchObject({
    ok: true,
    data: { room: { status: 'interaction-required' } },
  });
  expect(result.join).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  expect(JSON.stringify(result.caps)).not.toContain('room.join');
  expect(JSON.stringify(result)).not.toContain(OWNER_RECOVERY_CLAIM);
  expect(sent.filter((path) => path.endsWith('/owner-recovery'))).toEqual([]);
});

test('a claim without a room lets Standard setup proceed without redeeming the claim', async ({
  page,
  browser,
}) => {
  const guest = await browser.newPage();
  const calls: string[] = [];
  try {
    for (const tab of [page, guest]) {
      await injectPeerServer(tab);
      await tab.route('**/api/pro-room/**', async (route) => {
        calls.push(new URL(route.request().url()).pathname);
        await fulfillProJson(tab, route, { error: 'UNEXPECTED_REQUEST' }, 403);
      });
      await tab.goto(E2E_APP_ORIGIN + '/#pro-recovery=' + OWNER_RECOVERY_CLAIM);
      await expect(tab.locator('#btn-setup-host')).toBeVisible();
      await expect.poll(() => tab.evaluate(() => window.mx?.version)).toBe(2);
      expect(await tab.evaluate((code) => window.mx!.room.join(code), PRO_ROOM_CODE)).toMatchObject(
        { ok: false, error: { code: 'FORBIDDEN' } },
      );
      expect(JSON.stringify(await tab.evaluate(() => window.mx!.getState()))).not.toContain(
        OWNER_RECOVERY_CLAIM,
      );
    }
    const created = await page.evaluate(() => window.mx!.room.create());
    if (!created.ok || !created.data.roomCode) throw Error('Expected a Standard room');
    expect(
      (await guest.evaluate((code) => window.mx!.room.join(code), created.data.roomCode)).ok,
    ).toBe(true);
    await expect
      .poll(() => guest.evaluate(() => window.mx!.room.get()))
      .toMatchObject({ data: { status: 'connected', role: 'guest' } });
    expect(calls.filter((path) => path.endsWith('/owner-recovery'))).toEqual([]);
  } finally {
    await guest.close();
  }
});

test('a join with a PIN returns control while setup is waiting for the user', async ({ page }) => {
  await page.route('**/api/pro-room/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/bootstrap')) {
      await fulfillProJson(page, route, {
        roomCode: PRO_ROOM_CODE,
        status: 'pin_required',
        passwordRequired: true,
      });
      return;
    }
    if (path.endsWith('/presence/enter')) {
      await fulfillProJson(page, route, { error: 'SESSION_REQUIRED' }, 401);
      return;
    }
    if (path.endsWith('/sessions')) {
      await fulfillProJson(page, route, { error: 'PIN_REQUIRED' }, 401);
      return;
    }
    await fulfillProJson(page, route, { error: 'UNEXPECTED_REQUEST' }, 403);
  });
  await open(page);
  const requested = await page.evaluate((code) => window.mx!.room.join(code), PRO_ROOM_CODE);
  expect(requested).toMatchObject({ ok: true, data: { status: 'accepted' } });
  await expect(page.locator('#dialog-overlay[aria-hidden=\"false\"]')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.mx!.room.get()))
    .toMatchObject({ data: { status: 'interaction-required' } });
  expect(await page.evaluate((code) => window.mx!.room.join(code), PRO_ROOM_CODE)).toMatchObject({
    ok: false,
    error: { code: 'FORBIDDEN' },
  });
  expect(await page.evaluate(() => window.mx!.playback.play())).toMatchObject({
    ok: false,
    error: { code: 'FORBIDDEN' },
  });
  // Nobody has to answer the prompt: the first screen returns, ready for another room.
  expect(await page.evaluate(() => window.mx!.room.leave())).toMatchObject({ ok: true });
  await expect(page.locator('#btn-setup-host')).toBeVisible();
  await expect(page.locator('#dialog-overlay[aria-hidden=\"false\"]')).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.mx?.getCapabilities()))
    .toMatchObject({ data: { commands: expect.arrayContaining(['room.create', 'room.join']) } });
});

test('a host leaves its room by command only with a confirmation', async ({ page, browser }) => {
  const guest = await browser.newPage();
  try {
    await Promise.all([open(page), open(guest)]);
    const created = await page.evaluate(() => window.mx!.room.create());
    if (!created.ok || !created.data.roomCode) throw Error('Room not created');
    await guest.evaluate((code) => window.mx!.room.join(code), created.data.roomCode);
    await expect
      .poll(() => guest.evaluate(() => window.mx!.room.get()))
      .toMatchObject({ data: { status: 'connected' } });
    expect(await page.evaluate(() => window.mx!.room.leave())).toMatchObject({
      ok: false,
      error: { code: 'CONFIRMATION_REQUIRED' },
    });
    // The guest ends nothing for anybody else.
    expect(await guest.evaluate(() => window.mx!.room.leave())).toMatchObject({ ok: true });
    await expect(guest.locator('#btn-setup-host')).toBeVisible();
    expect(await page.evaluate(() => window.mx!.room.get())).toMatchObject({
      data: { status: 'connected' },
    });
    expect(await page.evaluate(() => window.mx!.room.leave({ confirm: true }))).toMatchObject({
      ok: true,
      data: { status: 'accepted' },
    });
    await expect(page.locator('#btn-setup-host')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.mx?.version)).toBe(2);
    expect(await page.evaluate(() => window.mx!.room.create())).toMatchObject({ ok: true });
  } finally {
    await guest.close();
  }
});
