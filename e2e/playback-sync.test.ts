/**
 * E2E: Playback Synchronization Tests
 *
 * Tests the first steps of a shared playback:
 * - A host upload selects the uploaded track
 * - The host's play button starts it
 * - The guest's playlist follows the upload
 *
 * Pausing, resuming and moving on to the next track are in
 * playback-advanced.test.ts. These tests read the transport and state layer,
 * not the audio output.
 */
import { test, expect } from '@playwright/test';
import {
  createHostGuestContexts,
  cleanupContexts,
  type HostGuestPair,
} from './helpers/context-factory.ts';
import { connectHostAndGuest } from './helpers/setup-flow.ts';
import { uploadFixture } from './helpers/file-upload.ts';
import { readCurrentQueueIndex, waitForCurrentQueueIndex } from './helpers/queue-state.ts';
import { waitForPlaybackProjection, waitForPlaylistCount } from './helpers/wait.ts';

let pair: HostGuestPair;

test.describe('Playback Sync', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });

  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  test('host file upload selects the uploaded queue occurrence', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await waitForCurrentQueueIndex(pair.hostPage, 0, 10_000);

    const trackIndex = await readCurrentQueueIndex(pair.hostPage);
    expect(trackIndex).toBe(0);
  });

  test('host play button changes playback projection', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);

    await pair.hostPage.waitForFunction(
      () => {
        const get = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
          ((p: string) => unknown) | undefined;
        return get && get('files.current') !== null;
      },
      undefined,
      { timeout: 15_000 },
    );

    await pair.hostPage.click('#play-btn');

    await waitForPlaybackProjection(pair.hostPage, 'PLAYING_AUDIO');
  });

  test('guest playlist syncs with host after file upload', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await uploadFixture(pair.hostPage, 'test01');
    await waitForPlaylistCount(pair.hostPage, 1);
    await waitForPlaylistCount(pair.guestPage, 1, 20_000);

    const guestPlaylist = await pair.guestPage.evaluate(() => {
      const get = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
        ((p: string) => unknown) | undefined;
      if (!get) return [];
      return get('playlist.items') as unknown[];
    });
    expect(guestPlaylist).toHaveLength(1);
  });
});
