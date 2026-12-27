/**
 * E2E: Complex & Realistic Scenarios
 *
 * Tests multi-step, interleaved, and race-condition scenarios that
 * simulate real-world usage patterns ordinary tests can't catch:
 *
 * - Mode switching chains (Audio->YouTube->Audio)
 * - Playlist manipulation during playback
 * - Concurrent host+guest operations
 * - Transfer interruption & recovery
 * - Settings changes during playback
 * - Repeat/shuffle edge cases with single tracks
 * - Operator privilege + playback control
 * - Dialog overlaps
 * - Guest disconnect mid-transfer
 * - State consistency after complex flows
 */
import { test, expect } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import {
  createHostGuestContexts,
  cleanupContexts,
  type HostGuestPair,
} from './helpers/context-factory.ts';
import { connectHostAndGuest } from './helpers/setup-flow.ts';
import { setupHostAndStart, setupGuest } from './helpers/setup-flow.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import {
  installLocalYouTube,
  submitYouTubeSource,
  waitForYouTubePlayback,
} from './helpers/youtube-source.ts';
import { uploadFixture } from './helpers/file-upload.ts';
import {
  readCurrentQueueIndex,
  readCurrentQueueItemId,
  readQueueSnapshot,
  waitForCurrentQueueIndex,
  waitForCurrentQueueItemId,
} from './helpers/queue-state.ts';
import {
  chooseChannel,
  expectAppliedAudio,
  moveSlider,
  openAudioSliders,
  recordAudioGraph,
} from './helpers/applied-audio.ts';
import {
  LOST_GUEST_TIMEOUT_MS,
  clickPlayButton,
  expectRoomAlive,
  navigateToSubtab,
  navigateToTab,
  openChatDrawer,
  playlistTrackRows,
  readState,
  waitForChatMessage,
  waitForDeviceCount,
  waitForFilePlaybackReady,
  waitForPlaybackProjection,
  waitForPlaylistCount,
  waitForPlayState,
  waitForRoomPlayback,
  waitForState,
} from './helpers/wait.ts';

async function grantOperator(): Promise<string> {
  await navigateToTab(pair.hostPage, 'settings');
  await navigateToSubtab(pair.hostPage, 'connect');
  const peerId = await readState(pair.guestPage, 'network.myId');
  expect(typeof peerId).toBe('string');
  await pair.hostPage.locator('.d-op-btn:visible').first().click();
  await waitForState(pair.guestPage, 'network.isOperator', true);
  return String(peerId);
}

const YT_VIDEO = 'https://youtu.be/bnh70V0yu2s';

let pair: HostGuestPair;

test.describe('Mode Switching Chains', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });
  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  test('Audio -> YouTube -> Audio roundtrip preserves playlist', async () => {
    await Promise.all([pair.hostPage, pair.guestPage].map(installLocalYouTube));
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await pair.hostPage.waitForFunction(
      () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
      undefined,
      { timeout: 15_000 },
    );
    await clickPlayButton(pair.hostPage);
    await waitForPlaybackProjection(pair.hostPage, 'PLAYING_AUDIO');

    await submitYouTubeSource(pair.hostPage, YT_VIDEO);
    for (const page of [pair.hostPage, pair.guestPage])
      await waitForYouTubePlayback(page, 'bnh70V0yu2s');
    await uploadFixture(pair.hostPage, 'test02');
    for (const page of [pair.hostPage, pair.guestPage]) await waitForPlaylistCount(page, 3);
    await navigateToTab(pair.hostPage, 'playlist');
    await pair.hostPage
      .locator('#playlist-ui > .playlist-entry > .track-item')
      .filter({ hasText: 'test-02' })
      .click();
    for (const page of [pair.hostPage, pair.guestPage]) {
      await waitForState(page, 'playback.mode', 'file');
      await waitForPlaybackProjection(page, 'PLAYING_AUDIO');
      await expect(page.locator('#playlist-ui')).toContainText('test-01');
      await expect(page.locator('#playlist-ui')).toContainText('test-02');
    }
  });

  test('rapid play and pause switching preserves the file playlist', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await pair.hostPage.waitForFunction(
      () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
      undefined,
      { timeout: 15_000 },
    );
    await clickPlayButton(pair.hostPage);
    await waitForPlaybackProjection(pair.hostPage, 'PLAYING_AUDIO');

    await clickPlayButton(pair.hostPage);
    await waitForPlayState(pair.hostPage, false);

    await clickPlayButton(pair.hostPage);
    await waitForPlayState(pair.hostPage, true);

    await clickPlayButton(pair.hostPage);
    await waitForPlayState(pair.hostPage, false);

    await waitForRoomPlayback([pair.hostPage, pair.guestPage], 'PAUSED');

    const playlist = (await readState(pair.hostPage, 'playlist.items')) as unknown[];
    expect(playlist).toHaveLength(1);
  });
});

test.describe('Playlist Manipulation During Playback', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });
  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  test('removing current track during playback stops and loads next', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await uploadFixture(pair.hostPage, 'test02');
    await waitForPlaylistCount(pair.hostPage, 2);

    await pair.hostPage.waitForFunction(
      () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
      undefined,
      { timeout: 15_000 },
    );
    await clickPlayButton(pair.hostPage);
    await waitForPlayState(pair.hostPage, true);

    const playNav = pair.hostPage.locator('.nav-item[data-tab="play"]');
    if (await playNav.isVisible()) {
      await navigateToTab(pair.hostPage, 'play');
    }

    await navigateToTab(pair.hostPage, 'playlist');
    const currentIndex = await readCurrentQueueIndex(pair.hostPage);
    expect(currentIndex).toBe(0);
    const nextId = (await readQueueSnapshot(pair.hostPage)).items[1].queueItemId;

    const removeBtns = pair.hostPage.locator('#playlist-ui .btn-playlist-select');
    const btnForCurrent = removeBtns.nth(currentIndex);

    await btnForCurrent.click();
    await pair.hostPage.locator('.playlist-selection-delete').click();
    await waitForPlaylistCount(pair.hostPage, 1);

    // The room moves on to the track that is left.
    await waitForCurrentQueueItemId(pair.hostPage, nextId);
    await waitForRoomPlayback([pair.hostPage, pair.guestPage], 'PLAYING_AUDIO');
  });

  test('uploading file while another file is still processing', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await uploadFixture(pair.hostPage, 'test02');
    await uploadFixture(pair.hostPage, 'test03');

    await waitForPlaylistCount(pair.hostPage, 3, 30_000);
    await waitForPlaylistCount(pair.guestPage, 3, 30_000);
  });

  test('next/prev rapidly during file decode does not crash', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await uploadFixture(pair.hostPage, 'test02');
    await waitForPlaylistCount(pair.hostPage, 2);

    await uploadFixture(pair.hostPage, 'test03');
    await waitForPlaylistCount(pair.hostPage, 3);

    // Rapid next/prev while decode might still be happening
    // Intentional short delays for stress testing
    for (let i = 0; i < 5; i++) {
      await pair.hostPage.click('#btn-next');
      await pair.hostPage.waitForTimeout(100); // intentional throttle for stress test
      await pair.hostPage.click('#btn-prev');
      await pair.hostPage.waitForTimeout(100); // intentional throttle for stress test
    }

    const idx = await readCurrentQueueIndex(pair.hostPage);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(idx).toBeLessThan(3);
  });
});

test.describe('Concurrent Host+Guest Operations', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });
  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  test('host uploads file while guest sends chat -- both succeed', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    // Allow connection-driven layout to settle before opening chat.
    await openChatDrawer(pair.guestPage, 10_000);

    const uploadPromise = (async () => {
      await uploadFixture(pair.hostPage, 'test01');
      await waitForPlaylistCount(pair.hostPage, 1);
    })();

    const chatPromise = (async () => {
      const chatInput = pair.guestPage.locator('#chat-input');
      if (await chatInput.isVisible()) {
        await chatInput.fill('Concurrent chat during upload');
        await pair.guestPage.locator('#btn-chat-send').click();
      }
    })();

    await Promise.all([uploadPromise, chatPromise]);

    await waitForPlaylistCount(pair.hostPage, 1);

    await openChatDrawer(pair.hostPage);
    await waitForChatMessage(pair.hostPage, 'Concurrent chat during upload');

    const msgs = await pair.hostPage.evaluate(
      () => document.getElementById('chat-messages')?.textContent || '',
    );
    expect(msgs).toContain('Concurrent chat during upload');
  });

  test('both host and guest send chat simultaneously', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    // Allow connection-driven layout to settle before opening chat.
    await openChatDrawer(pair.hostPage, 10_000);
    await openChatDrawer(pair.guestPage, 10_000);

    const hostSend = (async () => {
      await pair.hostPage.locator('#chat-input').fill('HOST simultaneous msg');
      await pair.hostPage.locator('#btn-chat-send').click();
    })();

    const guestSend = (async () => {
      await pair.guestPage.locator('#chat-input').fill('GUEST simultaneous msg');
      await pair.guestPage.locator('#btn-chat-send').click();
    })();

    await Promise.all([hostSend, guestSend]);

    await waitForChatMessage(pair.hostPage, 'HOST simultaneous msg');
    await waitForChatMessage(pair.hostPage, 'GUEST simultaneous msg');
    await waitForChatMessage(pair.guestPage, 'HOST simultaneous msg');
    await waitForChatMessage(pair.guestPage, 'GUEST simultaneous msg');

    const hostMsgs = await pair.hostPage.evaluate(
      () => document.getElementById('chat-messages')?.textContent || '',
    );
    const guestMsgs = await pair.guestPage.evaluate(
      () => document.getElementById('chat-messages')?.textContent || '',
    );

    expect(hostMsgs).toContain('HOST simultaneous msg');
    expect(hostMsgs).toContain('GUEST simultaneous msg');
    expect(guestMsgs).toContain('HOST simultaneous msg');
    expect(guestMsgs).toContain('GUEST simultaneous msg');
  });

  test('host changes settings while guest browses tabs', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    // The ID selector is stable across desktop and mobile layouts.
    await pair.hostPage.evaluate(() => {
      (document.getElementById('nav-settings') as HTMLElement)?.click();
    });
    await pair.hostPage
      .locator('#tab-settings')
      .waitFor({ state: 'visible', timeout: 5_000 })
      .catch(() => {});

    const guestTabSwitch = (async () => {
      for (const tab of ['settings', 'play', 'connect', 'play']) {
        await pair.guestPage.evaluate((t) => {
          (document.getElementById(`nav-${t}`) as HTMLElement)?.click();
        }, tab);
        await pair.guestPage.waitForTimeout(100); // intentional throttle for rapid tab switching stress test
      }
    })();

    const hostThemeChange = (async () => {
      await navigateToSubtab(pair.hostPage, 'general');
      await pair.hostPage.locator('.ch-opt[data-theme="light"]').click();
      await expect(pair.hostPage.locator('html')).toHaveAttribute('data-theme', 'light');
      await pair.hostPage.locator('.ch-opt[data-theme="dark"]').click();
      await expect(pair.hostPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    })();

    await Promise.all([guestTabSwitch, hostThemeChange]);

    await expectRoomAlive(pair.hostPage, [pair.guestPage]);
  });
});

test.describe('Settings Changes During Playback', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });
  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  async function playInConnectedRoom(): Promise<Page[]> {
    await recordAudioGraph(pair.hostPage);
    await recordAudioGraph(pair.guestPage);
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);
    await waitForFilePlaybackReady(pair.hostPage);
    await clickPlayButton(pair.hostPage);
    const room = [pair.hostPage, pair.guestPage];
    await waitForRoomPlayback(room, 'PLAYING_AUDIO');
    return room;
  }

  test('changing EQ during playback changes the sound of the room', async () => {
    const room = await playInConnectedRoom();
    await openAudioSliders(pair.hostPage);

    await pair.hostPage.locator('#grid-eq [data-eq-type="warm"]').click();
    for (const page of room) await expectAppliedAudio(page, { eq: [5, 3, 0, -2, -3] });

    await pair.hostPage.locator('#grid-eq [data-eq-type="advanced"]').click();
    await moveSlider(pair.hostPage, '#eq-slider-0', -6);
    for (const page of room) await expectAppliedAudio(page, { eq: [-6, 3, 0, -2, -3] });

    await waitForRoomPlayback(room, 'PLAYING_AUDIO');
  });

  test('changing volume to 0 and back during playback', async () => {
    const room = await playInConnectedRoom();

    for (const percent of [0, 100]) {
      await moveSlider(pair.hostPage, '#volume-slider', percent);
      for (const page of room) {
        await expectAppliedAudio(page, { volume: percent / 100 });
        await expect(page.locator('#volume-slider')).toHaveValue(String(percent));
      }
    }

    await waitForRoomPlayback(room, 'PLAYING_AUDIO');
  });

  test('toggling reverb on/off during playback', async () => {
    const room = await playInConnectedRoom();
    await openAudioSliders(pair.hostPage);

    await moveSlider(pair.hostPage, '#reverb-slider', 100);
    for (const page of room) await expectAppliedAudio(page, { reverb: 1 });

    await pair.hostPage.locator('#grid-reverb [data-rvb-type="off"]').click();
    for (const page of room) await expectAppliedAudio(page, { reverb: 0 });

    await waitForRoomPlayback(room, 'PLAYING_AUDIO');
  });

  test('switching audio channel mode during playback', async () => {
    const room = await playInConnectedRoom();
    await openAudioSliders(pair.hostPage);

    for (const [mode, speakers] of [
      [1, [[1], [1]]],
      [-1, [[0], [0]]],
      [
        2,
        [
          [0, 1],
          [0, 1],
        ],
      ],
      [0, [[0], [1]]],
    ] as const) {
      await chooseChannel(pair.hostPage, mode);
      await expectAppliedAudio(pair.hostPage, { speakers, lowPass: mode === 2 });
    }
    // The speaker role belongs to one device.
    await expectAppliedAudio(pair.guestPage, { speakers: [[0], [1]], lowPass: false });

    await waitForRoomPlayback(room, 'PLAYING_AUDIO');
  });
});

test.describe('Repeat & Shuffle Edge Cases', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });
  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  test('repeat one with single track -- play button toggles correctly', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await pair.hostPage.evaluate(() => {
      const set = (window as any).__MUSIXQUARE_SET_STATE__;
      if (set) set('playlist.repeatMode', 2);
    });

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await pair.hostPage.waitForFunction(
      () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
      undefined,
      { timeout: 15_000 },
    );

    for (let i = 0; i < 4; i++) {
      await clickPlayButton(pair.hostPage);
      if (i % 2 === 0) {
        await waitForPlayState(pair.hostPage, true);
      } else {
        await waitForPlayState(pair.hostPage, false);
      }
    }

    await waitForRoomPlayback([pair.hostPage, pair.guestPage], 'PAUSED');
  });

  test('shuffle with 2 tracks -- next always plays the other track', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await pair.hostPage.evaluate(() => {
      const set = (window as any).__MUSIXQUARE_SET_STATE__;
      if (set) set('playlist.isShuffle', true);
    });

    // Repeat-all keeps the navigation stress loop from stopping at the end.
    await pair.hostPage.evaluate(() => {
      const set = (window as any).__MUSIXQUARE_SET_STATE__;
      if (set) set('playlist.repeatMode', 1);
    });

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await uploadFixture(pair.hostPage, 'test02');
    await waitForPlaylistCount(pair.hostPage, 2);

    await pair.hostPage.waitForFunction(
      () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
      undefined,
      { timeout: 15_000 },
    );

    const queueItemIds = (await readQueueSnapshot(pair.hostPage)).items.map(
      (item) => item.queueItemId,
    );
    for (let i = 0; i < 6; i++) {
      const current = await readCurrentQueueItemId(pair.hostPage);
      const other = queueItemIds.find((id) => id !== current)!;
      await pair.hostPage.click('#btn-next');
      await waitForCurrentQueueItemId(pair.hostPage, other);
      await expect
        .poll(async () => {
          const resident = (await readState(pair.hostPage, 'files.current')) as {
            queueItemId?: string;
          } | null;
          return resident?.queueItemId;
        })
        .toBe(other);
    }
  });

  test('changing repeat mode mid-playlist does not skip tracks', async () => {
    test.setTimeout(90_000);
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await uploadFixture(pair.hostPage, 'test02');
    await waitForPlaylistCount(pair.hostPage, 2);

    await uploadFixture(pair.hostPage, 'test03');
    await waitForPlaylistCount(pair.hostPage, 3);

    await pair.hostPage.waitForFunction(
      () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
      undefined,
      { timeout: 20_000 },
    );

    await pair.hostPage.click('#btn-next');
    await waitForCurrentQueueIndex(pair.hostPage, 1);

    const idxBefore = await readCurrentQueueIndex(pair.hostPage);

    await pair.hostPage.evaluate(() => {
      const set = (window as any).__MUSIXQUARE_SET_STATE__;
      if (set) set('playlist.repeatMode', 1);
    });
    await waitForState(pair.hostPage, 'playlist.repeatMode', 1);

    const idxAfter = await readCurrentQueueIndex(pair.hostPage);
    expect(idxAfter).toBe(idxBefore);
  });
});

test.describe('Operator Privilege Scenarios', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });
  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  test('operator grant persists through file upload', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await waitForDeviceCount(pair.hostPage, 2);

    await grantOperator();
    await uploadFixture(pair.guestPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);
    await waitForPlaylistCount(pair.guestPage, 1);
    expect(await readState(pair.guestPage, 'network.isOperator')).toBe(true);
  });

  test('revoking operator during playback does not crash guest', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await waitForDeviceCount(pair.hostPage, 2);

    const peerId = await grantOperator();

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);
    await pair.hostPage.waitForFunction(
      () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
      undefined,
      { timeout: 15_000 },
    );
    await clickPlayButton(pair.hostPage);
    await waitForPlayState(pair.hostPage, true);

    await pair.hostPage
      .locator(
        '.administrator-row[data-member-id="peer:' +
          peerId +
          '"]:visible .administrator-action-button.revoke',
      )
      .click();
    await expect(pair.hostPage.locator('#dialog-overlay.show')).toBeVisible();
    await pair.hostPage.locator('#btn-dialog-ok').click();
    await waitForState(pair.guestPage, 'network.isOperator', false);

    const isOp = await readState(pair.guestPage, 'network.isOperator');
    expect(isOp).toBe(false);

    await waitForRoomPlayback([pair.hostPage, pair.guestPage], 'PLAYING_AUDIO');
  });
});

test.describe('Guest Disconnect During Transfer', () => {
  test('host continues normally if guest disconnects mid-transfer', async ({ browser }) => {
    const pair = await createHostGuestContexts(browser);

    try {
      await connectHostAndGuest(pair.hostPage, pair.guestPage);
      await waitForDeviceCount(pair.hostPage, 2);

      await uploadFixture(pair.hostPage, 'test01');

      await pair.guestContext.close();

      await waitForPlaylistCount(pair.hostPage, 1, 15_000);

      await pair.hostPage.waitForFunction(
        () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
        undefined,
        { timeout: 15_000 },
      );
      await clickPlayButton(pair.hostPage);
      await waitForPlayState(pair.hostPage, true);

      await waitForPlaybackProjection(pair.hostPage, 'PLAYING_AUDIO');
    } finally {
      await pair.hostContext.close().catch(() => {});
      await pair.guestContext.close().catch(() => {});
    }
  });

  test('new guest after disconnect receives full playlist', async ({ browser }) => {
    const pair = await createHostGuestContexts(browser);
    let newGuestContext: BrowserContext | null = null;

    try {
      await connectHostAndGuest(pair.hostPage, pair.guestPage);

      await uploadFixture(pair.hostPage, 'test01');
      await waitForPlaylistCount(pair.hostPage, 1);

      await uploadFixture(pair.hostPage, 'test02');
      await waitForPlaylistCount(pair.hostPage, 2);

      await pair.guestContext.close();
      await waitForDeviceCount(pair.hostPage, 1, LOST_GUEST_TIMEOUT_MS);

      newGuestContext = await browser.newContext({
        permissions: ['clipboard-read', 'clipboard-write'],
      });
      const newGuestPage = await newGuestContext.newPage();
      await injectPeerServer(newGuestPage);

      const sessionCode = (await readState(pair.hostPage, 'network.sessionCode')) as string;
      await setupGuest(newGuestPage, sessionCode);

      await waitForPlaylistCount(newGuestPage, 2, 30_000);

      const guestPlaylist = await newGuestPage.evaluate(() => {
        const get = (window as any).__MUSIXQUARE_GET_STATE__;
        return get ? ((get('playlist.items') as unknown[])?.length ?? 0) : 0;
      });
      expect(guestPlaylist).toBe(2);
    } finally {
      await pair.hostContext.close().catch(() => {});
      await pair.guestContext.close().catch(() => {});
      await newGuestContext?.close().catch(() => {});
    }
  });
});

test.describe('Dialog & UI Overlap Edge Cases', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });
  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  test('media source modal retains focus until dismissed before opening chat', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await navigateToTab(pair.hostPage, 'play');
    await pair.hostPage.locator('#btn-media-source').click();
    await expect(pair.hostPage.locator('#media-source-overlay')).toHaveClass(/active/);
    await expect
      .poll(() =>
        pair.hostPage.evaluate(() =>
          Boolean(document.activeElement?.closest('#media-source-overlay')),
        ),
      )
      .toBe(true);
    await pair.hostPage.locator('#btn-close-media-popup').click();
    await expect(pair.hostPage.locator('#media-source-overlay')).not.toHaveClass(/active/);
    await openChatDrawer(pair.hostPage);
    await expect(pair.hostPage.locator('#chat-drawer')).toHaveClass(/open/);
  });

  test('playlist removal selection ends on a wide-layout tab switch', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await navigateToTab(pair.hostPage, 'playlist');

    const removeBtn = pair.hostPage.locator('#playlist-ui .btn-playlist-select').first();

    await removeBtn.click();
    await expect(pair.hostPage.locator('.playlist-selection-bar')).toBeVisible();

    await pair.hostPage.evaluate(() => {
      (document.getElementById('nav-settings') as HTMLElement)?.click();
    });

    await navigateToTab(pair.hostPage, 'play');
    await expect(pair.hostPage.locator('.playlist-selection-bar')).toBeHidden();
    await expect(removeBtn).toHaveAttribute('aria-pressed', 'false');

    const count = await playlistTrackRows(pair.hostPage).count();
    expect(count).toBe(1);
  });
});

test.describe('State Consistency After Complex Flows', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });
  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  test('full session lifecycle: upload, play, pause, next, prev, remove, upload again', async () => {
    test.setTimeout(120_000);

    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await uploadFixture(pair.hostPage, 'test02');
    await waitForPlaylistCount(pair.hostPage, 2);

    await uploadFixture(pair.hostPage, 'test03');
    await waitForPlaylistCount(pair.hostPage, 3);

    await pair.hostPage.waitForFunction(
      () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
      undefined,
      { timeout: 15_000 },
    );
    await clickPlayButton(pair.hostPage);
    await waitForPlayState(pair.hostPage, true);

    await clickPlayButton(pair.hostPage);
    await waitForPlayState(pair.hostPage, false);

    // Next and Previous start the track they move to (playTrack), so each
    // leaves the player playing. Until 9.0.19 the play button was always named
    // Play/Pause, so waitForPlayState matched either state and the extra Play
    // press this test made after Previous paused the player unnoticed. Since
    // 9.0.19 the button is named Play or Pause like its icon.
    await pair.hostPage.click('#btn-next');
    await waitForCurrentQueueIndex(pair.hostPage, 1);
    await waitForPlaybackProjection(pair.hostPage, 'PLAYING_AUDIO');

    // Previous within the first 3 seconds moves back instead of restarting.
    await pair.hostPage.click('#btn-prev');
    await waitForCurrentQueueIndex(pair.hostPage, 0);
    await waitForPlaybackProjection(pair.hostPage, 'PLAYING_AUDIO');
    await waitForPlayState(pair.hostPage, true);

    await navigateToTab(pair.hostPage, 'playlist');

    const removeBtn = pair.hostPage.locator('#playlist-ui .btn-playlist-select').last();

    await removeBtn.click();
    await pair.hostPage.locator('.playlist-selection-delete').click();
    await waitForPlaylistCount(pair.hostPage, 2);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 3);

    // Neither the removal of another track nor the upload stops the first one.
    await waitForRoomPlayback([pair.hostPage, pair.guestPage], 'PLAYING_AUDIO');
    expect(await readCurrentQueueIndex(pair.hostPage)).toBe(0);

    const role = await readState(pair.hostPage, 'network.appRole');
    expect(role).toBe('host');
  });

  test('guest state remains consistent through host upload-play-pause-upload cycle', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);
    await waitForPlaylistCount(pair.guestPage, 1, 20_000);

    await pair.hostPage.waitForFunction(
      () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
      undefined,
      { timeout: 15_000 },
    );
    await clickPlayButton(pair.hostPage);
    await waitForPlayState(pair.hostPage, true);

    await clickPlayButton(pair.hostPage);
    await waitForPlayState(pair.hostPage, false);

    await uploadFixture(pair.hostPage, 'test02');
    await waitForPlaylistCount(pair.hostPage, 2);
    await waitForPlaylistCount(pair.guestPage, 2, 20_000);

    const guestRole = await readState(pair.guestPage, 'network.appRole');
    expect(guestRole).toBe('guest');

    const guestPlaylist = await pair.guestPage.evaluate(() => {
      const get = (window as any).__MUSIXQUARE_GET_STATE__;
      return get ? ((get('playlist.items') as unknown[])?.length ?? 0) : 0;
    });
    expect(guestPlaylist).toBe(2);

    await waitForRoomPlayback([pair.hostPage, pair.guestPage], 'PAUSED');
  });

  test('multi-guest: all guests consistent after host performs many operations', async ({
    browser,
  }) => {
    const hostCtx = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const g1Ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const g2Ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });

    const hostPage = await hostCtx.newPage();
    const g1Page = await g1Ctx.newPage();
    const g2Page = await g2Ctx.newPage();

    await Promise.all([
      injectPeerServer(hostPage),
      injectPeerServer(g1Page),
      injectPeerServer(g2Page),
    ]);

    try {
      const code = await setupHostAndStart(hostPage);
      await setupGuest(g1Page, code);
      await setupGuest(g2Page, code);

      await waitForDeviceCount(hostPage, 3);

      await uploadFixture(hostPage, 'test01');
      await waitForPlaylistCount(hostPage, 1);

      await uploadFixture(hostPage, 'test02');
      await waitForPlaylistCount(hostPage, 2);

      await hostPage.waitForFunction(
        () => (window as any).__MUSIXQUARE_GET_STATE__?.('files.current') !== null,
        undefined,
        { timeout: 15_000 },
      );
      await clickPlayButton(hostPage);
      await waitForPlayState(hostPage, true);

      await hostPage.click('#btn-next');
      await waitForCurrentQueueIndex(hostPage, 1, 10_000);

      await clickPlayButton(hostPage);
      await waitForPlayState(hostPage, false);

      await waitForPlaylistCount(g1Page, 2, 30_000);
      await waitForPlaylistCount(g2Page, 2, 30_000);

      await waitForRoomPlayback([hostPage, g1Page, g2Page], 'PAUSED');

      const g1Count = await g1Page.evaluate(() => {
        const get = (window as any).__MUSIXQUARE_GET_STATE__;
        return get ? ((get('playlist.items') as unknown[])?.length ?? 0) : 0;
      });
      const g2Count = await g2Page.evaluate(() => {
        const get = (window as any).__MUSIXQUARE_GET_STATE__;
        return get ? ((get('playlist.items') as unknown[])?.length ?? 0) : 0;
      });
      expect(g1Count).toBe(2);
      expect(g2Count).toBe(2);
    } finally {
      await hostCtx.close().catch(() => {});
      await g1Ctx.close().catch(() => {});
      await g2Ctx.close().catch(() => {});
    }
  });
});
