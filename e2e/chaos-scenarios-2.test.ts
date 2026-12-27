/**
 * E2E: Extended concurrency and recovery scenarios.
 *
 * Covers combinations of:
 * - Host page refresh during active session
 * - Seek position races during joins/leaves
 * - Rapid mode toggles (File↔YouTube)
 * - Volume/EQ cascades during transfers + disconnects
 * - Shuffle/Repeat mode + late join sync
 * - All guests simultaneous disconnect
 * - Staggered disconnect cascades
 * - Play→Stop→Play rapid cycling
 * - Upload during YouTube mode
 * - Playlist clear + immediate rejoin
 * - Back-to-back track changes with peers
 * - Interleaved join/upload patterns
 * - Maximum concurrent chat from all peers
 * - Disconnect + immediate rejoin ("flapping")
 * - Triple combo operations (seek + volume + next)
 * - Guest page reload during active transfer
 * - Settings reset mid-session
 * - YouTube URL switch during playback
 * - Multiple sequential sessions (same host)
 * - Late join chain with uploads between each
 * - Full-session mixed-operation stress
 */
import { test, expect } from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import {
  chooseChannel,
  eqStep,
  expectAppliedAudio,
  flingSliders,
  moveSlider,
  openAudioSliders,
  recordAudioGraph,
} from './helpers/applied-audio.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import { trackPageErrors, getPageErrors } from './helpers/context-factory.ts';
import { setupHostAndStart, setupGuest } from './helpers/setup-flow.ts';
import { uploadFixture, uploadFixtures } from './helpers/file-upload.ts';
import {
  installLocalYouTube,
  submitYouTubeSource,
  waitForYouTubePlayback,
} from './helpers/youtube-source.ts';
import {
  readCurrentQueueItemId,
  readQueueSnapshot,
  waitForCurrentQueueItemId,
} from './helpers/queue-state.ts';
import {
  expectPlayButtonWorks,
  expectRoomAlive,
  navigateToSubtab,
  navigateToTab,
  openChatDrawer,
  playlistTrackRows,
  readPlaybackProjection,
  readState,
  sendChat,
  waitForDeviceCount,
  waitForFilePlaybackReady,
  waitForPeerCount,
  waitForPlaybackProjection,
  waitForPlaylistCount,
  waitForRoomPlayback,
  waitForState,
} from './helpers/wait.ts';

// ─── Local Helpers ───────────────────────────────────────────

interface ChaosSetup {
  hostContext: BrowserContext;
  hostPage: Page;
  guestContexts: BrowserContext[];
  guestPages: Page[];
}

async function createChaosSetup(browser: Browser, guestCount: number): Promise<ChaosSetup> {
  const hostContext = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const hostPage = await hostContext.newPage();
  trackPageErrors(hostPage);
  await injectPeerServer(hostPage);

  const guestContexts: BrowserContext[] = [];
  const guestPages: Page[] = [];

  for (let i = 0; i < guestCount; i++) {
    const ctx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await ctx.newPage();
    trackPageErrors(page);
    await injectPeerServer(page);
    guestContexts.push(ctx);
    guestPages.push(page);
  }

  return { hostContext, hostPage, guestContexts, guestPages };
}

function assertNoPageErrors(setup: ChaosSetup): void {
  const hostErrors = getPageErrors(setup.hostPage);
  if (hostErrors.length > 0) {
    throw new Error(
      `Host page had uncaught JS errors: ${hostErrors.map((e) => e.message).join(', ')}`,
    );
  }
  for (let i = 0; i < setup.guestPages.length; i++) {
    const guestErrors = getPageErrors(setup.guestPages[i]);
    if (guestErrors.length > 0) {
      throw new Error(
        `Guest ${i} had uncaught JS errors: ${guestErrors.map((e) => e.message).join(', ')}`,
      );
    }
  }
}

async function cleanupChaosSetup(setup: ChaosSetup): Promise<void> {
  try {
    assertNoPageErrors(setup);
  } finally {
    for (const ctx of setup.guestContexts) {
      await ctx.close().catch(() => {});
    }
    await setup.hostContext.close().catch(() => {});
  }
}

interface LateGuest {
  guestContext: BrowserContext;
  guestPage: Page;
}

async function joinAsLateGuest(browser: Browser, sessionCode: string): Promise<LateGuest> {
  const guestContext = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const guestPage = await guestContext.newPage();
  await injectPeerServer(guestPage);
  await setupGuest(guestPage, sessionCode);
  return { guestContext, guestPage };
}

async function sendChatMessage(page: Page, text: string): Promise<void> {
  await openChatDrawer(page);
  await sendChat(page, text);
}

/** Exercise the actual seek control; an arbitrary state field cannot seek transport. */
async function seekFile(page: Page, seconds: number, verifyPosition = true): Promise<number> {
  await waitForFilePlaybackReady(page);
  const slider = page.locator('#seek-slider');
  await expect(slider).toBeVisible();
  await expect(slider).toHaveAttribute('aria-disabled', 'false');
  const target = await slider.evaluate((element, requested) => {
    const input = element as HTMLInputElement;
    input.value = String(requested);
    const target = Number(input.value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return target;
  }, seconds);
  if (verifyPosition) {
    await expect.poll(() => readState(page, 'player.pausedAt')).toBeCloseTo(target, 1);
  }
  return target;
}

async function installChaosYouTubeFixtures(setup: ChaosSetup): Promise<void> {
  await Promise.all([setup.hostPage, ...setup.guestPages].map(installLocalYouTube));
}

async function loadYouTube(setup: ChaosSetup, url: string): Promise<void> {
  const page = setup.hostPage;
  await submitYouTubeSource(page, url);
  const videoId = new URL(url).pathname.slice(1);
  for (const participant of [page, ...setup.guestPages]) {
    await waitForYouTubePlayback(participant, videoId);
  }
}

async function removeFirstTrack(page: Page, remaining: number): Promise<void> {
  await navigateToTab(page, 'playlist');
  await page.locator('.btn-playlist-select').first().click();
  await page.locator('.playlist-selection-delete').click();
  await waitForPlaylistCount(page, remaining);
}

/** Start playback on host after ensuring blob is loaded */
async function startPlayback(hostPage: Page): Promise<void> {
  await hostPage.waitForFunction(
    () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
    undefined,
    { timeout: 20_000 },
  );
  await hostPage.click('#play-btn');
  await waitForPlaybackProjection(hostPage, 'PLAYING_AUDIO');
}

async function dragFirstPlaylistItemToEnd(hostPage: Page): Promise<string[]> {
  const before = await readQueueSnapshot(hostPage);
  if (before.items.length < 2) throw new Error('Reorder requires at least two queue items');
  await navigateToTab(hostPage, 'playlist');

  const sourceHandle = hostPage.locator('.playlist-reorder-handle').first();
  const lastRow = hostPage.locator('.playlist-entry[data-queue-item-id] .track-item').last();
  await expect(sourceHandle).toBeVisible();
  await expect(lastRow).toBeVisible();
  await sourceHandle.scrollIntoViewIfNeeded();
  await expect
    .poll(
      () =>
        sourceHandle.evaluate((handle) => {
          const rect = handle.getBoundingClientRect();
          return (
            document
              .elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
              ?.closest<HTMLElement>('.playlist-reorder-handle')?.dataset.queueItemId ?? null
          );
        }),
      { timeout: 5_000 },
    )
    .toBe(before.items[0].queueItemId);
  const sourceBox = await sourceHandle.boundingBox();
  const lastBox = await lastRow.boundingBox();
  if (!sourceBox || !lastBox) throw new Error('Playlist reorder geometry unavailable');

  await hostPage.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await hostPage.mouse.down();
  await expect(hostPage.locator('.playlist-reorder-ghost')).toBeVisible();
  await hostPage.mouse.move(
    lastBox.x + Math.min(lastBox.width / 2, 120),
    lastBox.y + lastBox.height - 2,
    { steps: 8 },
  );
  await hostPage.mouse.up();

  const expected = [...before.items.slice(1), before.items[0]].map((item) => item.queueItemId);
  await hostPage.waitForFunction(
    ([expectedOrder, previousRevision]) => {
      const get = (window as any).__MUSIXQUARE_GET_STATE__;
      const items = get?.('playlist.items');
      return (
        Array.isArray(items) &&
        get?.('playlist.revision') > previousRevision &&
        items.map((item: { queueItemId: string }) => item.queueItemId).join(',') ===
          expectedOrder.join(',')
      );
    },
    [expected, before.revision] as const,
    { timeout: 15_000 },
  );
  return expected;
}

const YT_VIDEO = 'https://youtu.be/bnh70V0yu2s';
const YT_VIDEO_2 = 'https://youtu.be/dQw4w9WgXcQ';

test.describe('Host Page Refresh', () => {
  test('host refresh during playback does not permanently break guests', async ({ browser }) => {
    test.setTimeout(120_000);

    const setup = await createChaosSetup(browser, 2);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      for (const gp of setup.guestPages) {
        await setupGuest(gp, code);
      }
      await waitForDeviceCount(setup.hostPage, 3);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      await setup.hostPage.reload();
      await setup.hostPage.waitForLoadState('domcontentloaded');
      // The refresh ends the host's room: it starts over at setup, and every
      // guest learns that the host is gone.
      await expect(setup.hostPage.locator('#setup-overlay')).toHaveClass(/active/);
      for (const gp of setup.guestPages) {
        await waitForState(gp, 'network.hostConn', null, 20_000);
        await expect(gp.locator('#dialog-overlay')).toHaveClass(/show/);
      }
    } finally {
      await cleanupChaosSetup(setup);
    }
  });

  test('host refresh + re-create session, old guest gone, new guest joins', async ({ browser }) => {
    test.setTimeout(120_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const lateGuests: LateGuest[] = [];

    try {
      const code1 = await setupHostAndStart(hostPage);
      const g1 = await joinAsLateGuest(browser, code1);
      lateGuests.push(g1);
      await waitForDeviceCount(hostPage, 2);

      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);

      await hostPage.reload();
      await hostPage.waitForLoadState('domcontentloaded');
      await hostPage.waitForFunction(
        () => document.getElementById('setup-overlay') !== null,
        undefined,
        {
          timeout: 10_000,
        },
      );

      await injectPeerServer(hostPage);
      const code2 = await setupHostAndStart(hostPage);

      // Reloading the host orphans the prior guest, so the replacement joins a
      // fresh session.
      const g2 = await joinAsLateGuest(browser, code2);
      lateGuests.push(g2);
      await waitForDeviceCount(hostPage, 2);

      await uploadFixture(hostPage, 'test02');
      await waitForPlaylistCount(hostPage, 1);
      await waitForPlaylistCount(g2.guestPage, 1, 30_000);

      await waitForRoomPlayback([hostPage, g2.guestPage], 'PAUSED');
      await expectRoomAlive(hostPage, [g2.guestPage]);
    } finally {
      for (const g of lateGuests) await g.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Seek Position Chaos', () => {
  test('seek commands during guest join do not desync', async ({ browser }) => {
    test.setTimeout(90_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    let lateGuest: LateGuest | null = null;

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await startPlayback(hostPage);

      await waitForPlaybackProjection(hostPage, 'PLAYING_AUDIO');

      const seekPromise = seekFile(hostPage, 5.0);
      const joinPromise = joinAsLateGuest(browser, code);

      await seekPromise;
      lateGuest = await joinPromise;

      await waitForPlaylistCount(lateGuest.guestPage, 1, 30_000);

      await waitForRoomPlayback([hostPage, lateGuest.guestPage], 'PLAYING_AUDIO');
      // Both devices play the same place of the track.
      const positions = [hostPage, lateGuest.guestPage].map((page) => page.locator('#seek-slider'));
      await expect
        .poll(
          async () => {
            const [host, guest] = await Promise.all(positions.map((slider) => slider.inputValue()));
            return Math.abs(Number(host) - Number(guest));
          },
          { timeout: 20_000 },
        )
        .toBeLessThan(1);
      await expectRoomAlive(hostPage, [lateGuest.guestPage]);
    } finally {
      if (lateGuest) await lateGuest.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });

  test('rapid seeks during playback with guest connected', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      for (let i = 0; i < 10; i++) {
        await seekFile(setup.hostPage, i * 0.5);
        await setup.hostPage.waitForTimeout(200); // intentional rapid-fire delay
      }

      await waitForRoomPlayback([setup.hostPage, setup.guestPages[0]], 'PLAYING_AUDIO');
      await expectRoomAlive(setup.hostPage, [setup.guestPages[0]]);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Total Guest Wipeout', () => {
  test('all 3 guests disconnect simultaneously, host remains stable', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 3);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      for (const gp of setup.guestPages) {
        await setupGuest(gp, code);
      }
      await waitForDeviceCount(setup.hostPage, 4, 30_000);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      await Promise.all(setup.guestContexts.map((ctx) => ctx.close()));

      await waitForPeerCount(setup.hostPage, 0);

      expect(await readPlaybackProjection(setup.hostPage)).toBe('PLAYING_AUDIO');
      await setup.hostPage.click('#play-btn');
      await waitForPlaybackProjection(setup.hostPage, 'PAUSED');

      await uploadFixture(setup.hostPage, 'test02');
      await waitForPlaylistCount(setup.hostPage, 2);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Staggered Disconnect Cascade', () => {
  test('guests disconnect 2 seconds apart during playback', async ({ browser }) => {
    test.setTimeout(120_000);

    const setup = await createChaosSetup(browser, 3);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      for (const gp of setup.guestPages) {
        await setupGuest(gp, code);
      }
      await waitForDeviceCount(setup.hostPage, 4, 30_000);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      await setup.guestContexts[0].close();
      await setup.hostPage.waitForTimeout(2_000); // intentional gap between the disconnects
      await setup.guestContexts[1].close();
      await setup.hostPage.waitForTimeout(2_000); // intentional gap between the disconnects
      await setup.guestContexts[2].close();

      await waitForPeerCount(setup.hostPage, 0);

      expect(await readPlaybackProjection(setup.hostPage)).toBe('PLAYING_AUDIO');
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Rapid Play/Pause Cycling', () => {
  test('20x rapid play/pause toggle does not crash with guest', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      for (let i = 0; i < 20; i++) {
        await setup.hostPage.click('#play-btn');
        await setup.hostPage.waitForTimeout(150); // intentional rapid-fire delay
      }

      await expectPlayButtonWorks(setup.hostPage, setup.guestPages);

      const peers = await setup.hostPage.evaluate(() => {
        const get = (window as any).__MUSIXQUARE_GET_STATE__;
        return get ? ((get('network.connectedPeers') as unknown[])?.length ?? 0) : 0;
      });
      expect(peers).toBe(1);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Rapid Track Navigation', () => {
  test('next→next→next→prev→prev rapid sequence syncs correctly', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await uploadFixture(setup.hostPage, 'test02');
      await waitForPlaylistCount(setup.hostPage, 2);
      await uploadFixture(setup.hostPage, 'test03');
      await waitForPlaylistCount(setup.hostPage, 3);
      await waitForPlaylistCount(setup.guestPages[0], 3, 30_000);

      await startPlayback(setup.hostPage);

      await setup.hostPage.click('#btn-next');
      await setup.hostPage.waitForTimeout(300); // intentional rapid-fire delay
      await setup.hostPage.click('#btn-next');
      await setup.hostPage.waitForTimeout(300); // intentional rapid-fire delay
      await setup.hostPage.click('#btn-next'); // past the last track: repeat is off, so the playlist ends
      await setup.hostPage.waitForTimeout(300); // intentional rapid-fire delay
      await setup.hostPage.click('#btn-prev');
      await setup.hostPage.waitForTimeout(300); // intentional rapid-fire delay
      await setup.hostPage.click('#btn-prev');

      // Wait for track index to stabilize (rapid navigation needs time to settle)
      await setup.hostPage.waitForTimeout(2_000);
      const hostQueueItemId = await readCurrentQueueItemId(setup.hostPage);
      expect(hostQueueItemId).not.toBeNull();
      if (!hostQueueItemId) throw new Error('Host has no current queue occurrence');

      // Rapid navigation may be transiently mismatched, but must converge.
      await waitForCurrentQueueItemId(setup.guestPages[0], hostQueueItemId);
      const guestQueueItemId = await readCurrentQueueItemId(setup.guestPages[0]);
      expect(guestQueueItemId).toBe(hostQueueItemId);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });

  test('track change during guest file transfer', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);

    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await uploadFixture(setup.hostPage, 'test02');
      await waitForPlaylistCount(setup.hostPage, 2);

      await startPlayback(setup.hostPage);

      const uploadPromise = uploadFixture(setup.hostPage, 'test03');
      await setup.hostPage.waitForTimeout(200); // intentional rapid-fire delay
      await setup.hostPage.click('#btn-next');

      await uploadPromise;
      await waitForPlaylistCount(setup.hostPage, 3);

      await waitForPlaylistCount(setup.guestPages[0], 3, 30_000);

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PLAYING_AUDIO');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Audio Settings Cascade + Disconnect', () => {
  test('50 rapid EQ/volume changes while guest disconnects', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 2);
    try {
      await recordAudioGraph(setup.hostPage);
      for (const page of setup.guestPages) await recordAudioGraph(page);
      const code = await setupHostAndStart(setup.hostPage);
      for (const gp of setup.guestPages) {
        await setupGuest(gp, code);
      }
      await waitForDeviceCount(setup.hostPage, 3);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      await openAudioSliders(setup.hostPage);

      const random = (from: number, to: number) => from + Math.floor(Math.random() * (to - from));
      const settingsFlood = flingSliders(setup.hostPage, [
        ...Array.from({ length: 50 }, () => ({
          ...eqStep(Array.from({ length: 5 }, () => random(-6, 6))),
          'volume-slider': random(0, 100),
        })),
        { ...eqStep([3, -3, 0, 3, -3]), 'volume-slider': 50 },
      ]);

      const disconnectPromise = setup.guestContexts[0].close();
      await Promise.all([settingsFlood, disconnectPromise]);

      for (const page of [setup.hostPage, setup.guestPages[1]]) {
        await expectAppliedAudio(page, { eq: [3, -3, 0, 3, -3], volume: 0.5 });
      }

      await waitForRoomPlayback([setup.hostPage, setup.guestPages[1]], 'PLAYING_AUDIO');
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Shuffle Repeat + Late Join', () => {
  test('shuffle enabled before late join, guest receives shuffle state', async ({ browser }) => {
    test.setTimeout(90_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    let lateGuest: LateGuest | null = null;

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await uploadFixture(hostPage, 'test02');
      await waitForPlaylistCount(hostPage, 2);
      await uploadFixture(hostPage, 'test03');
      await waitForPlaylistCount(hostPage, 3);

      await hostPage.locator('#btn-shuffle').click();
      await waitForState(hostPage, 'playlist.isShuffle', true);
      await hostPage.locator('#btn-repeat').click();
      await waitForState(hostPage, 'playlist.repeatMode', 1);

      await startPlayback(hostPage);

      lateGuest = await joinAsLateGuest(browser, code);
      await waitForPlaylistCount(lateGuest.guestPage, 3, 30_000);

      const guestItems = await playlistTrackRows(lateGuest.guestPage).count();
      expect(guestItems).toBe(3);
      await waitForState(lateGuest.guestPage, 'playlist.isShuffle', true);
      await waitForState(lateGuest.guestPage, 'playlist.repeatMode', 1);

      await waitForRoomPlayback([hostPage, lateGuest.guestPage], 'PLAYING_AUDIO');
      await expectRoomAlive(hostPage, [lateGuest.guestPage]);
    } finally {
      if (lateGuest) await lateGuest.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });

  test('toggle repeat mode 5 times rapidly then late join', async ({ browser }) => {
    test.setTimeout(90_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    let lateGuest: LateGuest | null = null;

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);

      for (let i = 0; i < 5; i++) {
        await hostPage.locator('#btn-repeat').click();
        await waitForState(hostPage, 'playlist.repeatMode', (i + 1) % 3);
        await hostPage.waitForTimeout(200); // intentional rapid-fire delay
      }

      lateGuest = await joinAsLateGuest(browser, code);
      await waitForPlaylistCount(lateGuest.guestPage, 1, 30_000);
      await waitForState(lateGuest.guestPage, 'playlist.repeatMode', 2);

      await waitForRoomPlayback([hostPage, lateGuest.guestPage], 'PAUSED');
      await expectRoomAlive(hostPage, [lateGuest.guestPage]);
    } finally {
      if (lateGuest) await lateGuest.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Interleaved Join Upload', () => {
  test('guest1→upload→guest2→upload→guest3→upload chain', async ({ browser }) => {
    test.setTimeout(120_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    const guests: LateGuest[] = [];

    try {
      const g1 = await joinAsLateGuest(browser, code);
      guests.push(g1);
      await waitForDeviceCount(hostPage, 2);

      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await waitForPlaylistCount(g1.guestPage, 1, 30_000);

      const g2 = await joinAsLateGuest(browser, code);
      guests.push(g2);
      await waitForPlaylistCount(g2.guestPage, 1, 30_000);

      await uploadFixture(hostPage, 'test02');
      await waitForPlaylistCount(hostPage, 2);
      await waitForPlaylistCount(g1.guestPage, 2, 30_000);
      await waitForPlaylistCount(g2.guestPage, 2, 30_000);

      const g3 = await joinAsLateGuest(browser, code);
      guests.push(g3);
      await waitForPlaylistCount(g3.guestPage, 2, 30_000);

      await uploadFixture(hostPage, 'test03');
      await waitForPlaylistCount(hostPage, 3);

      for (const g of guests) {
        await waitForPlaylistCount(g.guestPage, 3, 30_000);
      }

      for (const g of guests) {
        const count = await playlistTrackRows(g.guestPage).count();
        expect(count).toBe(3);
      }
    } finally {
      for (const g of guests) await g.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Concurrent Chat Flood', () => {
  test('host + 2 guests send chat messages simultaneously', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 2);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      for (const gp of setup.guestPages) {
        await setupGuest(gp, code);
      }
      await waitForDeviceCount(setup.hostPage, 3);

      await Promise.all([
        sendChatMessage(setup.hostPage, 'host-simultaneous-msg'),
        sendChatMessage(setup.guestPages[0], 'guest1-simultaneous-msg'),
        sendChatMessage(setup.guestPages[1], 'guest2-simultaneous-msg'),
      ]);

      for (const page of [setup.hostPage, ...setup.guestPages]) {
        for (const text of [
          'host-simultaneous-msg',
          'guest1-simultaneous-msg',
          'guest2-simultaneous-msg',
        ]) {
          await expect(page.locator('#chat-messages')).toContainText(text);
        }
      }

      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });

  test('10 rapid chat messages from host while guest sends simultaneously', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await Promise.all([
        (async () => {
          for (let i = 0; i < 10; i++) {
            await sendChatMessage(setup.hostPage, `rapid-${i}`);
            await setup.hostPage.waitForTimeout(100); // intentional rapid-fire delay
          }
        })(),
        sendChatMessage(setup.guestPages[0], 'guest-concurrent'),
      ]);

      await expect(setup.guestPages[0].locator('#chat-messages')).toContainText('rapid-0');
      await expect(setup.hostPage.locator('#chat-messages')).toContainText('guest-concurrent');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Connection Flapping', () => {
  test('guest disconnect and immediate rejoin 3 times', async ({ browser }) => {
    test.setTimeout(120_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    const allGuests: LateGuest[] = [];

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);

      for (let i = 0; i < 3; i++) {
        const g = await joinAsLateGuest(browser, code);
        allGuests.push(g);
        await waitForPlaylistCount(g.guestPage, 1, 30_000);

        // The next guest joins while the host still counts this one.
        await g.guestContext.close();
      }

      const finalGuest = await joinAsLateGuest(browser, code);
      allGuests.push(finalGuest);
      await waitForPlaylistCount(finalGuest.guestPage, 1, 30_000);

      // Only the guest that stayed is left once the closed ones are noticed.
      await waitForPeerCount(hostPage, 1);

      await waitForRoomPlayback([hostPage, finalGuest.guestPage], 'PAUSED');
      await expectRoomAlive(hostPage, [finalGuest.guestPage]);
    } finally {
      for (const g of allGuests) await g.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Triple Combo Operations', () => {
  test('seek + volume change + next track fired simultaneously', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await uploadFixture(setup.hostPage, 'test02');
      await waitForPlaylistCount(setup.hostPage, 2);
      await waitForPlaylistCount(setup.guestPages[0], 2, 30_000);

      await startPlayback(setup.hostPage);

      await Promise.all([
        seekFile(setup.hostPage, 3.0, false),
        setup.hostPage.evaluate(() => {
          const set = (window as any).__MUSIXQUARE_SET_STATE__;
          if (set) set('audio.masterVolume', 0.3);
        }),
        setup.hostPage.click('#btn-next'),
      ]);

      await waitForState(setup.hostPage, 'audio.masterVolume', 0.3);

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PLAYING_AUDIO');
      const vol = await readState(setup.hostPage, 'audio.masterVolume');
      expect(vol).toBe(0.3);

      const peers = await setup.hostPage.evaluate(() => {
        const get = (window as any).__MUSIXQUARE_GET_STATE__;
        return get ? ((get('network.connectedPeers') as unknown[])?.length ?? 0) : 0;
      });
      expect(peers).toBe(1);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Guest Reload During Transfer', () => {
  test('guest reloads page during file transfer, host survives', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');

      await setup.guestPages[0].reload();
      await setup.guestPages[0].waitForLoadState('domcontentloaded');

      // Reloading the guest tears down its PeerJS connection.
      await waitForPeerCount(setup.hostPage, 0);

      await waitForPlaylistCount(setup.hostPage, 1);

      await uploadFixture(setup.hostPage, 'test02');
      await waitForPlaylistCount(setup.hostPage, 2);
      await waitForPlaybackProjection(setup.hostPage, 'PAUSED');
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Settings Reset Mid-Session', () => {
  test('reset all audio settings to defaults during playback with guest', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      await recordAudioGraph(setup.hostPage);
      for (const page of setup.guestPages) await recordAudioGraph(page);
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      const room = [setup.hostPage, setup.guestPages[0]];
      await openAudioSliders(setup.hostPage);
      await flingSliders(setup.hostPage, [
        { ...eqStep([6, 4, 2, -2, -4]), 'volume-slider': 30, 'reverb-slider': 100 },
      ]);
      await chooseChannel(setup.hostPage, 1);
      for (const page of room) {
        await expectAppliedAudio(page, { eq: [6, 4, 2, -2, -4], volume: 0.3, reverb: 1 });
      }

      await setup.hostPage.locator('#grid-eq [data-eq-type="off"]').click();
      await setup.hostPage.locator('#grid-reverb [data-rvb-type="off"]').click();
      await moveSlider(setup.hostPage, '#volume-slider', 100);
      await chooseChannel(setup.hostPage, 0);
      for (const page of room) {
        await expectAppliedAudio(page, {
          eq: [0, 0, 0, 0, 0],
          volume: 1,
          reverb: 0,
          speakers: [[0], [1]],
        });
      }

      const peers = await setup.hostPage.evaluate(() => {
        const get = (window as any).__MUSIXQUARE_GET_STATE__;
        return get ? ((get('network.connectedPeers') as unknown[])?.length ?? 0) : 0;
      });
      expect(peers).toBe(1);

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PLAYING_AUDIO');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Mode Toggle Storm', () => {
  test('switch media source 3 times rapidly with guest connected', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    await installChaosYouTubeFixtures(setup);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);

      for (let i = 0; i < 3; i++) {
        await loadYouTube(setup, i % 2 ? YT_VIDEO_2 : YT_VIDEO);
        await navigateToTab(setup.hostPage, 'playlist');
        const localTrack = setup.hostPage
          .locator('#playlist-ui > .playlist-entry > .track-item')
          .filter({ hasText: 'test-01' });
        await expect(localTrack).toBeVisible();
        await localTrack.click();
        for (const page of [setup.hostPage, ...setup.guestPages]) {
          await waitForState(page, 'playback.mode', 'file');
          await waitForPlaybackProjection(page, 'PLAYING_AUDIO');
        }
      }

      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('YouTube URL Switch', () => {
  test('change YouTube URL mid-playback with guest connected', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    await installChaosYouTubeFixtures(setup);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await loadYouTube(setup, YT_VIDEO);
      await loadYouTube(setup, YT_VIDEO_2);

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PLAYING_YOUTUBE');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Sequential Sessions', () => {
  test('host creates 3 sessions back-to-back, guests join each', async ({ browser }) => {
    test.setTimeout(180_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const allGuests: LateGuest[] = [];

    try {
      for (let session = 0; session < 3; session++) {
        const code = await setupHostAndStart(hostPage);

        const g = await joinAsLateGuest(browser, code);
        allGuests.push(g);
        await waitForDeviceCount(hostPage, 2);

        const fixture = (['test01', 'test02', 'test03'] as const)[session];
        await uploadFixture(hostPage, fixture);
        await waitForPlaylistCount(hostPage, 1);
        await waitForPlaylistCount(g.guestPage, 1, 30_000);
        await waitForRoomPlayback([hostPage, g.guestPage], 'PAUSED');

        await g.guestContext.close();
        await waitForPeerCount(hostPage, 0);

        if (session < 2) {
          await hostPage.reload();
          await hostPage.waitForLoadState('domcontentloaded');
          await hostPage.waitForFunction(
            () => document.getElementById('setup-overlay') !== null,
            undefined,
            {
              timeout: 10_000,
            },
          );
          await injectPeerServer(hostPage);
        }
      }
    } finally {
      for (const g of allGuests) await g.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Late Join Chain', () => {
  test('3 guests join sequentially with track uploads between, all converge', async ({
    browser,
  }) => {
    test.setTimeout(120_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    const guests: LateGuest[] = [];

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);

      const g1 = await joinAsLateGuest(browser, code);
      guests.push(g1);
      await waitForPlaylistCount(g1.guestPage, 1, 30_000);

      await uploadFixture(hostPage, 'test02');
      await waitForPlaylistCount(hostPage, 2);

      const g2 = await joinAsLateGuest(browser, code);
      guests.push(g2);
      await waitForPlaylistCount(g2.guestPage, 2, 30_000);

      await uploadFixture(hostPage, 'test03');
      await waitForPlaylistCount(hostPage, 3);

      const g3 = await joinAsLateGuest(browser, code);
      guests.push(g3);
      await waitForPlaylistCount(g3.guestPage, 3, 30_000);

      await waitForPlaylistCount(g1.guestPage, 3, 30_000);
      await waitForPlaylistCount(g2.guestPage, 3, 30_000);

      for (const g of guests) {
        const count = await playlistTrackRows(g.guestPage).count();
        expect(count).toBe(3);
      }
    } finally {
      for (const g of guests) await g.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Playlist Clear + Join', () => {
  test('clear all tracks then new guest joins empty session', async ({ browser }) => {
    test.setTimeout(90_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    let lateGuest: LateGuest | null = null;

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await uploadFixture(hostPage, 'test02');
      await waitForPlaylistCount(hostPage, 2);

      await removeFirstTrack(hostPage, 1);
      await removeFirstTrack(hostPage, 0);
      lateGuest = await joinAsLateGuest(browser, code);
      await waitForPlaylistCount(lateGuest.guestPage, 0, 30_000);
      expect((await readQueueSnapshot(lateGuest.guestPage)).items).toEqual([]);

      await waitForRoomPlayback([hostPage, lateGuest.guestPage], 'IDLE');
      await expectRoomAlive(hostPage, [lateGuest.guestPage]);
    } finally {
      if (lateGuest) await lateGuest.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Duplicate Upload Chaos', () => {
  test('upload same fixture twice, both synced to guest', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await uploadFixture(setup.hostPage, 'test01');

      await waitForPlaylistCount(setup.hostPage, 2);

      await waitForPlaylistCount(setup.guestPages[0], 2, 30_000);

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PAUSED');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Chat Upload Settings Triple', () => {
  test('chat + upload + settings change all at once', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await Promise.all([
        sendChatMessage(setup.hostPage, 'triple-chaos-msg'),
        uploadFixture(setup.hostPage, 'test01'),
        setup.hostPage.evaluate(() => {
          const set = (window as any).__MUSIXQUARE_SET_STATE__;
          if (set) {
            set('audio.eqValues', [3, 1, -1, -3, 2]);
            set('audio.masterVolume', 0.6);
          }
        }),
      ]);

      await waitForPlaylistCount(setup.hostPage, 1);
      await waitForPlaylistCount(setup.guestPages[0], 1, 30_000);

      await waitForState(setup.hostPage, 'audio.masterVolume', 0.6);
      const vol = await readState(setup.hostPage, 'audio.masterVolume');
      expect(vol).toBe(0.6);

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PAUSED');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Disconnect During Chat', () => {
  test('guest sends chat then disconnects immediately', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await Promise.all([
        sendChatMessage(setup.guestPages[0], 'goodbye-crash-msg'),
        (async () => {
          await setup.guestPages[0].waitForTimeout(100); // intentional rapid-fire delay
          await setup.guestContexts[0].close();
        })(),
      ]).catch(() => {});

      await waitForPeerCount(setup.hostPage, 0);

      await expectRoomAlive(setup.hostPage);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('EQ Extreme Values', () => {
  test('set EQ to max/min extremes during playback', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      await recordAudioGraph(setup.hostPage);
      for (const page of setup.guestPages) await recordAudioGraph(page);
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      await openAudioSliders(setup.hostPage);
      for (const { eq, volume, reverb } of [
        { eq: [12, 12, 12, 12, 12], volume: 1, reverb: 0 }, // near silence
        { eq: [-12, -12, -12, -12, -12], volume: 100, reverb: 0 },
        { eq: [12, -12, 12, -12, 12], volume: 100, reverb: 100 },
      ]) {
        await flingSliders(setup.hostPage, [
          { ...eqStep(eq), 'volume-slider': volume, 'reverb-slider': reverb },
        ]);
        for (const page of [setup.hostPage, setup.guestPages[0]]) {
          await expectAppliedAudio(page, { eq, volume: volume / 100, reverb: reverb / 100 });
        }
      }

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PLAYING_AUDIO');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Channel Mode Switching', () => {
  test('cycle through all channel modes during playback', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      await recordAudioGraph(setup.hostPage);
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      await openAudioSliders(setup.hostPage);
      for (const mode of [0, 1, -1, 2, 0, 1, -1]) {
        await chooseChannel(setup.hostPage, mode);
        await setup.hostPage.waitForTimeout(300); // intentional rapid-fire delay
      }

      await expectAppliedAudio(setup.hostPage, { speakers: [[0], [0]], lowPass: false });

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PLAYING_AUDIO');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Upload During Playback + Disconnect', () => {
  test('upload new track during playback while guest disconnects', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 2);
    let lateGuest: LateGuest | null = null;

    try {
      const code = await setupHostAndStart(setup.hostPage);
      for (const gp of setup.guestPages) {
        await setupGuest(gp, code);
      }
      await waitForDeviceCount(setup.hostPage, 3);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      await Promise.all([uploadFixture(setup.hostPage, 'test02'), setup.guestContexts[0].close()]);

      await waitForPlaylistCount(setup.hostPage, 2);

      await waitForPlaylistCount(setup.guestPages[1], 2, 30_000);

      lateGuest = await joinAsLateGuest(browser, code);
      await waitForPlaylistCount(lateGuest.guestPage, 2, 30_000);

      await waitForRoomPlayback(
        [setup.hostPage, setup.guestPages[1], lateGuest.guestPage],
        'PLAYING_AUDIO',
      );
      await expectRoomAlive(setup.hostPage, [setup.guestPages[1], lateGuest.guestPage]);
    } finally {
      if (lateGuest) await lateGuest.guestContext.close().catch(() => {});
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Pause During Transfer', () => {
  test('host pauses playback while file is transferring to guest', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      const uploadPromise = uploadFixture(setup.hostPage, 'test02');

      await setup.hostPage.waitForTimeout(200); // intentional rapid-fire delay
      await setup.hostPage.click('#play-btn');

      await uploadPromise;
      await waitForPlaylistCount(setup.hostPage, 2);

      await waitForPlaylistCount(setup.guestPages[0], 2, 30_000);

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PAUSED');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Channel Mismatch', () => {
  test('guest joins on different channel, session still works', async ({ browser }) => {
    test.setTimeout(90_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage, 0);

    const guestCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const guestPage = await guestCtx.newPage();
    await injectPeerServer(guestPage);

    try {
      await setupGuest(guestPage, code, 1);
      await waitForDeviceCount(hostPage, 2);

      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await waitForPlaylistCount(guestPage, 1, 30_000);

      await waitForRoomPlayback([hostPage, guestPage], 'PAUSED');
      await expectRoomAlive(hostPage, [guestPage]);
    } finally {
      await guestCtx.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Late Join During Track Removal', () => {
  test('guest joins while host is removing a track', async ({ browser }) => {
    test.setTimeout(90_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    let lateGuest: LateGuest | null = null;

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await uploadFixture(hostPage, 'test02');
      await waitForPlaylistCount(hostPage, 2);
      await uploadFixture(hostPage, 'test03');
      await waitForPlaylistCount(hostPage, 3);

      const beforeRemoval = await readQueueSnapshot(hostPage);
      const removedId = beforeRemoval.items[0].queueItemId;
      const expectedIds = beforeRemoval.items.slice(1).map((item) => item.queueItemId);
      const [joined] = await Promise.all([
        joinAsLateGuest(browser, code),
        removeFirstTrack(hostPage, 2),
      ]);
      lateGuest = joined;

      // Two rows alone do not say which track went. Wait for the exact removal
      // revision and survivors before checking the asynchronously updated guest
      // rendering.
      for (const page of [hostPage, lateGuest.guestPage]) {
        await expect
          .poll(async () => {
            const snapshot = await readQueueSnapshot(page);
            return {
              ids: snapshot.items.map((item) => item.queueItemId),
              revision: snapshot.revision,
            };
          })
          .toEqual({ ids: expectedIds, revision: beforeRemoval.revision + 1 });
        await expect
          .poll(() =>
            page
              .locator('#playlist-ui > *')
              .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.queueItemId)),
          )
          .toEqual(expectedIds);
      }
      expect(
        (await readQueueSnapshot(lateGuest.guestPage)).items.map((item) => item.queueItemId),
      ).not.toContain(removedId);

      await expectRoomAlive(hostPage, [lateGuest.guestPage]);
    } finally {
      if (lateGuest) await lateGuest.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Playlist Reorder + Disconnect', () => {
  test('host reorders playlist while guest disconnects', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 2);
    let lateGuest: LateGuest | null = null;

    try {
      const code = await setupHostAndStart(setup.hostPage);
      for (const gp of setup.guestPages) {
        await setupGuest(gp, code);
      }
      await waitForDeviceCount(setup.hostPage, 3);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await uploadFixture(setup.hostPage, 'test02');
      await waitForPlaylistCount(setup.hostPage, 2);
      await uploadFixture(setup.hostPage, 'test03');
      await waitForPlaylistCount(setup.hostPage, 3);

      const [expectedOrder] = await Promise.all([
        dragFirstPlaylistItemToEnd(setup.hostPage),
        setup.guestContexts[0].close(),
      ]);

      // WebRTC disconnect detection and state propagation are asynchronous.
      await waitForPeerCount(setup.hostPage, 1);

      const hostCount = await playlistTrackRows(setup.hostPage).count();
      expect(hostCount).toBe(3);

      lateGuest = await joinAsLateGuest(browser, code);
      await waitForPlaylistCount(lateGuest.guestPage, 3, 30_000);
      const lateGuestOrder = (await readQueueSnapshot(lateGuest.guestPage)).items.map(
        (item) => item.queueItemId,
      );
      expect(lateGuestOrder).toEqual(expectedOrder);

      await waitForRoomPlayback(
        [setup.hostPage, setup.guestPages[1], lateGuest.guestPage],
        'PAUSED',
      );
      await expectRoomAlive(setup.hostPage, [setup.guestPages[1], lateGuest.guestPage]);
    } finally {
      if (lateGuest) await lateGuest.guestContext.close().catch(() => {});
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Generated Peer Identity Collision', () => {
  test('two generated guest slots do not conflict', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 2);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      for (const gp of setup.guestPages) {
        await setupGuest(gp, code);
      }
      await waitForDeviceCount(setup.hostPage, 3);

      const peers = await setup.hostPage.evaluate(() => {
        const get = (window as any).__MUSIXQUARE_GET_STATE__;
        return get ? ((get('network.connectedPeers') as unknown[])?.length ?? 0) : 0;
      });
      expect(peers).toBe(2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);

      for (const gp of setup.guestPages) {
        await waitForPlaylistCount(gp, 1, 30_000);
      }

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PAUSED');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Upload During YouTube Mode', () => {
  test('file upload while in YouTube mode queues properly', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    await installChaosYouTubeFixtures(setup);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await loadYouTube(setup, YT_VIDEO);

      await uploadFixture(setup.hostPage, 'test01');

      for (const page of [setup.hostPage, ...setup.guestPages]) {
        await waitForPlaylistCount(page, 2, 30_000);
        await expect(page.locator('#playlist-ui')).toContainText('test-01');
        await waitForPlaybackProjection(page, 'PLAYING_YOUTUBE');
      }
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Rapid Operator Toggle', () => {
  test('toggle operator grant 5 times rapidly', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await navigateToTab(setup.hostPage, 'settings');
      await navigateToSubtab(setup.hostPage, 'connect');
      const guestId = await readState(setup.guestPages[0], 'network.myId');
      expect(typeof guestId).toBe('string');
      for (let i = 0; i < 5; i++) {
        const grant = i % 2 === 0;
        const button = grant
          ? setup.hostPage.locator('.d-op-btn:visible').first()
          : setup.hostPage.locator(
              '.administrator-row[data-member-id="peer:' +
                guestId +
                '"]:visible .administrator-action-button.revoke',
            );
        await expect(button).toBeVisible();
        await button.click();
        if (!grant) {
          await expect(setup.hostPage.locator('#dialog-overlay.show')).toBeVisible();
          await setup.hostPage.locator('#btn-dialog-ok').click();
        }
        await waitForState(setup.guestPages[0], 'network.isOperator', grant);
      }

      const peers = await setup.hostPage.evaluate(() => {
        const get = (window as any).__MUSIXQUARE_GET_STATE__;
        return get ? ((get('network.connectedPeers') as unknown[])?.length ?? 0) : 0;
      });
      expect(peers).toBe(1);
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Late Join During Pause + Seek', () => {
  test('guest joins while host is paused at specific seek position', async ({ browser }) => {
    test.setTimeout(90_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    let lateGuest: LateGuest | null = null;

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await startPlayback(hostPage);

      await waitForPlaybackProjection(hostPage, 'PLAYING_AUDIO');
      await hostPage.click('#play-btn');
      await waitForPlaybackProjection(hostPage, 'PAUSED');

      const seekedTo = await seekFile(hostPage, 3.5);

      lateGuest = await joinAsLateGuest(browser, code);
      await waitForPlaylistCount(lateGuest.guestPage, 1, 30_000);

      await waitForRoomPlayback([hostPage, lateGuest.guestPage], 'PAUSED');
      await expect
        .poll(() => readState(lateGuest!.guestPage, 'player.pausedAt'), { timeout: 15_000 })
        .toBeCloseTo(seekedTo, 1);
      await expectRoomAlive(hostPage, [lateGuest.guestPage]);
    } finally {
      if (lateGuest) await lateGuest.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('State Mutation Burst', () => {
  test('100 rapid state mutations do not crash the bus', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);

      await setup.hostPage.evaluate(() => {
        const set = (window as any).__MUSIXQUARE_SET_STATE__;
        if (!set) return;
        for (let i = 0; i < 100; i++) {
          set('audio.masterVolume', Math.random());
        }
        set('audio.masterVolume', 0.75);
      });

      await waitForState(setup.hostPage, 'audio.masterVolume', 0.75);

      const vol = await readState(setup.hostPage, 'audio.masterVolume');
      expect(vol).toBe(0.75);

      const peers = await setup.hostPage.evaluate(() => {
        const get = (window as any).__MUSIXQUARE_GET_STATE__;
        return get ? ((get('network.connectedPeers') as unknown[])?.length ?? 0) : 0;
      });
      expect(peers).toBe(1);

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PAUSED');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Play Stop Chat Race', () => {
  test('host toggles play while guest sends 5 chat messages', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixture(setup.hostPage, 'test01');
      await waitForPlaylistCount(setup.hostPage, 1);
      await startPlayback(setup.hostPage);

      for (let i = 0; i < 5; i++) {
        await Promise.all([
          setup.hostPage.click('#play-btn'),
          sendChatMessage(setup.guestPages[0], `race-msg-${i}`),
        ]);
        await setup.hostPage.waitForTimeout(300); // intentional rapid-fire delay
      }

      await expectPlayButtonWorks(setup.hostPage, setup.guestPages);
      for (let i = 0; i < 5; i++) {
        await expect(setup.hostPage.locator('#chat-messages')).toContainText(`race-msg-${i}`);
      }
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Double Late Join', () => {
  test('two guests join simultaneously during playback', async ({ browser }) => {
    test.setTimeout(120_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    const guests: LateGuest[] = [];

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await startPlayback(hostPage);

      const [g1, g2] = await Promise.all([
        joinAsLateGuest(browser, code),
        joinAsLateGuest(browser, code),
      ]);
      guests.push(g1, g2);

      await hostPage.waitForFunction(
        () => {
          const get = (window as any).__MUSIXQUARE_GET_STATE__;
          if (!get) return false;
          const peers = get('network.connectedPeers') as unknown[];
          return peers && peers.length >= 2;
        },
        undefined,
        { timeout: 30_000 },
      );

      await waitForPlaylistCount(g1.guestPage, 1, 30_000);
      await waitForPlaylistCount(g2.guestPage, 1, 30_000);

      await waitForRoomPlayback([hostPage, g1.guestPage, g2.guestPage], 'PLAYING_AUDIO');
      await expectRoomAlive(hostPage, [g1.guestPage, g2.guestPage]);
    } finally {
      for (const g of guests) await g.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Batch Upload Stress', () => {
  test('upload all 3 fixtures at once, guest receives all', async ({ browser }) => {
    test.setTimeout(90_000);

    const setup = await createChaosSetup(browser, 1);
    try {
      const code = await setupHostAndStart(setup.hostPage);
      await setupGuest(setup.guestPages[0], code);
      await waitForDeviceCount(setup.hostPage, 2);

      await uploadFixtures(setup.hostPage, ['test01', 'test02', 'test03']);

      await waitForPlaylistCount(setup.hostPage, 3, 30_000);

      await waitForPlaylistCount(setup.guestPages[0], 3, 45_000);

      await waitForRoomPlayback([setup.hostPage, ...setup.guestPages], 'PAUSED');
      await expectRoomAlive(setup.hostPage, setup.guestPages);
    } finally {
      await cleanupChaosSetup(setup);
    }
  });
});

test.describe('Idle Session + Late Join', () => {
  test('session idle for 15 seconds then guest joins', async ({ browser }) => {
    test.setTimeout(90_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    let lateGuest: LateGuest | null = null;

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);

      await hostPage.waitForTimeout(15_000); // intentional long idle test

      lateGuest = await joinAsLateGuest(browser, code);
      await waitForPlaylistCount(lateGuest.guestPage, 1, 30_000);

      await waitForDeviceCount(hostPage, 2);

      await waitForRoomPlayback([hostPage, lateGuest.guestPage], 'PAUSED');
      await expectRoomAlive(hostPage, [lateGuest.guestPage]);
    } finally {
      if (lateGuest) await lateGuest.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Host Solo Stress', () => {
  test('host uploads, plays, skips, seeks, changes settings — all alone', async ({ browser }) => {
    test.setTimeout(120_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    await setupHostAndStart(hostPage);

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await uploadFixture(hostPage, 'test02');
      await waitForPlaylistCount(hostPage, 2);
      await uploadFixture(hostPage, 'test03');
      await waitForPlaylistCount(hostPage, 3);

      await startPlayback(hostPage);

      // DOM fallbacks cover controls hidden by responsive CSS.
      await hostPage.evaluate(() => (document.getElementById('btn-next') as HTMLElement)?.click());
      await hostPage.waitForTimeout(300); // intentional rapid-fire delay
      await hostPage.evaluate(() => (document.getElementById('btn-next') as HTMLElement)?.click());
      await hostPage.waitForTimeout(300); // intentional rapid-fire delay
      await hostPage.evaluate(() => (document.getElementById('btn-prev') as HTMLElement)?.click());
      await hostPage.waitForTimeout(300); // intentional rapid-fire delay

      await seekFile(hostPage, 2.0, false);

      await hostPage.evaluate(() => {
        const set = (window as any).__MUSIXQUARE_SET_STATE__;
        if (!set) return;
        set('audio.eqValues', [5, -3, 0, 4, -2]);
        set('audio.masterVolume', 0.4);
        set('audio.reverbMix', 0.6);
        set('audio.channelMode', 1);
      });
      await waitForState(hostPage, 'audio.masterVolume', 0.4);

      await hostPage.evaluate(() =>
        (document.getElementById('btn-shuffle') as HTMLElement)?.click(),
      );
      await hostPage.evaluate(() =>
        (document.getElementById('btn-repeat') as HTMLElement)?.click(),
      );

      await waitForPlaybackProjection(hostPage, 'PLAYING_AUDIO');
      await hostPage.evaluate(() => (document.getElementById('play-btn') as HTMLElement)?.click());
      await waitForPlaybackProjection(hostPage, 'PAUSED');
      await seekFile(hostPage, 1.0);
      await hostPage.evaluate(() => (document.getElementById('play-btn') as HTMLElement)?.click());
      await waitForPlaybackProjection(hostPage, 'PLAYING_AUDIO');

      const count = await playlistTrackRows(hostPage).count();
      expect(count).toBe(3);
    } finally {
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Nuclear Meltdown v2', () => {
  test('15-step lifecycle: upload, join, play, seek, settings, chat, disconnect, rejoin, mode switch, repeat', async ({
    browser,
  }) => {
    test.setTimeout(240_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    const allGuests: LateGuest[] = [];

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await uploadFixture(hostPage, 'test02');
      await waitForPlaylistCount(hostPage, 2);
      await uploadFixture(hostPage, 'test03');
      await waitForPlaylistCount(hostPage, 3);

      const g1 = await joinAsLateGuest(browser, code);
      allGuests.push(g1);
      await waitForPlaylistCount(g1.guestPage, 3, 30_000);

      await startPlayback(hostPage);
      const g2 = await joinAsLateGuest(browser, code);
      allGuests.push(g2);
      await waitForPlaylistCount(g2.guestPage, 3, 30_000);

      await Promise.all([
        seekFile(hostPage, 2.0, false),
        hostPage.evaluate(() => {
          const set = (window as any).__MUSIXQUARE_SET_STATE__;
          if (set) {
            set('audio.eqValues', [4, 2, 0, -2, -4]);
            set('audio.masterVolume', 0.5);
          }
        }),
      ]);

      await sendChatMessage(g1.guestPage, 'nuclear-chat-1');

      await hostPage.click('#btn-next');
      await hostPage.waitForFunction(
        () =>
          typeof (window as any).__MUSIXQUARE_GET_STATE__?.('playlist.currentQueueItemId') ===
          'string',
        undefined,
        { timeout: 10_000 },
      );

      await g1.guestContext.close();
      await waitForPeerCount(hostPage, 1);

      const g3 = await joinAsLateGuest(browser, code);
      allGuests.push(g3);
      await waitForPlaylistCount(g3.guestPage, 3, 30_000);

      await hostPage.evaluate(() => {
        const set = (window as any).__MUSIXQUARE_SET_STATE__;
        if (!set) return;
        for (let i = 0; i < 20; i++) {
          set('audio.masterVolume', Math.random());
        }
        set('audio.masterVolume', 0.8);
      });

      await Promise.all([sendChatMessage(g2.guestPage, 'nuclear-chat-2'), g3.guestContext.close()]);

      await waitForState(hostPage, 'audio.masterVolume', 0.8);

      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 4);

      await hostPage.click('#btn-next');
      await hostPage.waitForTimeout(500); // intentional rapid-fire delay
      await hostPage.click('#play-btn');
      await waitForPlaybackProjection(hostPage, 'PAUSED');

      const g4 = await joinAsLateGuest(browser, code);
      allGuests.push(g4);
      await waitForPlaylistCount(g4.guestPage, 4, 90_000);

      await g2.guestContext.close();
      await waitForPeerCount(hostPage, 1);

      await hostPage.click('#play-btn');
      await waitForRoomPlayback([hostPage, g4.guestPage], 'PLAYING_AUDIO');

      const g4Count = await playlistTrackRows(g4.guestPage).count();
      expect(g4Count).toBe(4);

      const vol = await readState(hostPage, 'audio.masterVolume');
      expect(vol).toBe(0.8);

      const hostQueueItemId = await readCurrentQueueItemId(hostPage);
      const g4QueueItemId = await readCurrentQueueItemId(g4.guestPage);
      expect(g4QueueItemId).toBe(hostQueueItemId);

      await expectRoomAlive(hostPage, [g4.guestPage]);
    } finally {
      for (const g of allGuests) await g.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Session Code Stability', () => {
  test('session code remains valid after multiple guest joins and leaves', async ({ browser }) => {
    test.setTimeout(240_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    const allGuests: LateGuest[] = [];

    try {
      for (let i = 0; i < 5; i++) {
        const g = await joinAsLateGuest(browser, code);
        allGuests.push(g);
        await waitForDeviceCount(hostPage, 2);
        await g.guestContext.close();
        await waitForPeerCount(hostPage, 0);
      }

      const finalGuest = await joinAsLateGuest(browser, code);
      allGuests.push(finalGuest);
      await waitForDeviceCount(hostPage, 2);

      await expectRoomAlive(hostPage, [finalGuest.guestPage]);
    } finally {
      for (const g of allGuests) await g.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Playback End + Late Join', () => {
  test('guest joins after track ends naturally', async ({ browser }) => {
    test.setTimeout(120_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    let lateGuest: LateGuest | null = null;

    try {
      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await startPlayback(hostPage);

      // Seeking near the end keeps the test duration bounded.
      await seekFile(hostPage, 999.0, false);

      await waitForPlaybackProjection(hostPage, 'IDLE', 30_000);

      lateGuest = await joinAsLateGuest(browser, code);
      await waitForPlaylistCount(lateGuest.guestPage, 1, 45_000);

      await waitForRoomPlayback([hostPage, lateGuest.guestPage], 'IDLE');
      await expectRoomAlive(hostPage, [lateGuest.guestPage]);
    } finally {
      if (lateGuest) await lateGuest.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});

test.describe('Full Cycle Stress', () => {
  test('connect 3 → upload → play → disconnect all → rejoin 3, all sync', async ({ browser }) => {
    test.setTimeout(180_000);

    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const hostPage = await hostCtx.newPage();
    await injectPeerServer(hostPage);
    const code = await setupHostAndStart(hostPage);
    const allGuests: LateGuest[] = [];

    try {
      for (let i = 0; i < 3; i++) {
        const g = await joinAsLateGuest(browser, code);
        allGuests.push(g);
      }
      await waitForDeviceCount(hostPage, 4, 30_000);

      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);
      await uploadFixture(hostPage, 'test02');
      await waitForPlaylistCount(hostPage, 2);

      for (const g of allGuests) {
        await waitForPlaylistCount(g.guestPage, 2, 30_000);
      }

      await startPlayback(hostPage);

      for (const g of allGuests) {
        await g.guestContext.close().catch(() => {});
      }
      await waitForPeerCount(hostPage, 0);

      expect(await readPlaybackProjection(hostPage)).toBe('PLAYING_AUDIO');

      const newGuests: LateGuest[] = [];
      for (let i = 0; i < 3; i++) {
        const g = await joinAsLateGuest(browser, code);
        newGuests.push(g);
        allGuests.push(g);
      }

      for (const g of newGuests) {
        await waitForPlaylistCount(g.guestPage, 2, 30_000);
      }

      const hostQueueItemId = await readCurrentQueueItemId(hostPage);
      for (const g of newGuests) {
        const guestQueueItemId = await readCurrentQueueItemId(g.guestPage);
        expect(guestQueueItemId).toBe(hostQueueItemId);
      }

      const newPages = newGuests.map((g) => g.guestPage);
      await waitForRoomPlayback([hostPage, ...newPages], 'PLAYING_AUDIO');
      await expectRoomAlive(hostPage, newPages);
    } finally {
      for (const g of allGuests) await g.guestContext.close().catch(() => {});
      await hostCtx.close().catch(() => {});
    }
  });
});
