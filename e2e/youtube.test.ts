/** E2E coverage for the production YouTube entry UI and host/guest mode handoff. */
import { expect, test, type Page } from '@playwright/test';
import {
  createHostGuestContexts,
  cleanupContexts,
  type HostGuestPair,
} from './helpers/context-factory.ts';
import { connectHostAndGuest } from './helpers/setup-flow.ts';
import { uploadFixture, uploadFixtures } from './helpers/file-upload.ts';
import { configureFakeYt, installFakeYt } from './helpers/fake-yt.ts';
import {
  navigateToTab,
  navigateToSubtab,
  readState,
  readPlaybackProjection,
  waitForClass,
  waitForPlaylistCount,
  waitForPlaybackProjection,
  waitForPlaybackProjectionIn,
  waitForState,
} from './helpers/wait.ts';

const YT_VIDEO = 'https://youtu.be/bnh70V0yu2s';
const YT_VIDEO_ID = 'bnh70V0yu2s';
const YT_PLAYLIST = 'https://youtube.com/playlist?list=PLuKsPSjl0InjvzKVvF3kc0txl5ZtggsEX';
const YT_PLAYLIST_ID = 'PLuKsPSjl0InjvzKVvF3kc0txl5ZtggsEX';
const YT_PLAYLIST_VIDEO_IDS = [YT_VIDEO_ID, 'dQw4w9WgXcQ'];

function trackUnexpectedExternalRequests(page: Page, requests: string[]): void {
  const track = (rawUrl: string): void => {
    const url = new URL(rawUrl);
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) return;
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return;
    // These YouTube URLs are fully intercepted by this spec's fixture routes;
    // seeing any other remote URL means the suite regained an accidental
    // production-network dependency.
    if (
      url.hostname === 'www.youtube.com' &&
      (url.pathname === '/oembed' || url.pathname === '/iframe_api')
    ) {
      return;
    }
    if (url.hostname === 'i.ytimg.com' && url.pathname.endsWith('/hqdefault.jpg')) return;
    requests.push(url.href);
  };
  page.on('request', (request) => track(request.url()));
  page.on('websocket', (socket) => track(socket.url()));
}

async function installYouTubeFixtures(page: Page): Promise<void> {
  await installFakeYt(page);

  await page.route(/\/api\/youtube-playlist-manifest(?:\?|$)/, async (route) => {
    const playlistId = new URL(route.request().url()).searchParams.get('playlistId');
    if (playlistId !== YT_PLAYLIST_ID) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        playlistId,
        videoId: YT_PLAYLIST_VIDEO_IDS[0],
        videoIds: YT_PLAYLIST_VIDEO_IDS,
        title: 'MUSIXQUARE E2E Playlist',
      }),
    });
  });

  await page.route(/https:\/\/www\.youtube\.com\/oembed(?:\?|$)/, async (route) => {
    const sourceUrl = new URL(route.request().url()).searchParams.get('url') || '';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        title: sourceUrl.includes(YT_PLAYLIST_ID)
          ? 'MUSIXQUARE E2E Playlist'
          : 'MUSIXQUARE E2E Video',
        author_name: 'MUSIXQUARE E2E',
      }),
    });
  });
}

async function openYouTubeOverlay(page: Page): Promise<void> {
  const mediaButton = page.locator('#btn-media-source');
  await expect(mediaButton).toBeVisible();
  await mediaButton.click();
  await waitForClass(page, '#media-source-overlay', 'active');

  const youtubeButton = page.locator('#btn-youtube-source');
  await expect(youtubeButton).toBeVisible();
  await youtubeButton.click();

  await expect(page.locator('#youtube-url-overlay')).toBeVisible();
  await expect(page.locator('#youtube-url-input')).toBeVisible();
  await expect(page.locator('#youtube-play-btn')).toBeVisible();
}

async function submitYouTubeUrl(page: Page, url: string): Promise<void> {
  await openYouTubeOverlay(page);
  const input = page.locator('#youtube-url-input');
  await input.fill(url);
  await input.dispatchEvent('input');
  await expect(page.locator('#youtube-play-btn')).toBeEnabled({ timeout: 10_000 });
  await page.locator('#youtube-play-btn').click();
}

let pair: HostGuestPair;
let unexpectedExternalRequests: string[];

test.describe('YouTube Integration', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
    unexpectedExternalRequests = [];
    trackUnexpectedExternalRequests(pair.hostPage, unexpectedExternalRequests);
    trackUnexpectedExternalRequests(pair.guestPage, unexpectedExternalRequests);
    await Promise.all([
      installYouTubeFixtures(pair.hostPage),
      installYouTubeFixtures(pair.guestPage),
    ]);
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
  });

  test.afterEach(async () => {
    await cleanupContexts(pair);
    expect(unexpectedExternalRequests).toEqual([]);
  });

  test('YouTube source button opens the complete URL overlay', async () => {
    await openYouTubeOverlay(pair.hostPage);
  });

  test('YouTube URL input renders a preview or an explicit availability status', async () => {
    await openYouTubeOverlay(pair.hostPage);
    const input = pair.hostPage.locator('#youtube-url-input');
    await input.fill(YT_VIDEO);
    await input.dispatchEvent('input');

    await expect
      .poll(async () => {
        return await pair.hostPage.evaluate(() => {
          const preview = document.getElementById('youtube-preview');
          const status = document.getElementById('youtube-preview-status');
          return (
            preview?.hidden === false ||
            ['youtube.fetch_failed', 'youtube.link_refused', 'error.network_issue'].includes(
              status?.getAttribute('data-i18n') ?? '',
            )
          );
        });
      })
      .toBe(true);
  });

  test('cancel button closes the YouTube overlay', async () => {
    await openYouTubeOverlay(pair.hostPage);
    const cancel = pair.hostPage.locator('#btn-yt-cancel');
    await expect(cancel).toBeVisible();
    await cancel.click();
    await waitForClass(pair.hostPage, '#youtube-url-overlay', 'active', false);
    await expect(pair.hostPage.locator('#youtube-url-overlay')).not.toBeVisible();
  });

  test('loading a video switches both host and guest to YouTube mode', async () => {
    await submitYouTubeUrl(pair.hostPage, YT_VIDEO);

    await Promise.all([
      waitForPlaybackProjection(pair.hostPage, 'PLAYING_YOUTUBE', 15_000),
      waitForPlaybackProjection(pair.guestPage, 'PLAYING_YOUTUBE', 15_000),
    ]);
    expect(await readPlaybackProjection(pair.hostPage)).toBe('PLAYING_YOUTUBE');
    expect(await readPlaybackProjection(pair.guestPage)).toBe('PLAYING_YOUTUBE');
  });

  test('a YouTube mark gives way to playback in the same slot without shifting the title', async () => {
    const page = pair.hostPage;
    await uploadFixture(page, 'test01');
    await waitForPlaylistCount(page, 1);
    await navigateToTab(page, 'play');
    await submitYouTubeUrl(page, YT_VIDEO);
    await waitForPlaylistCount(page, 2);
    await navigateToTab(page, 'playlist');

    const mark = page.locator('#playlist-ui .youtube-track-icon:visible');
    for (const [theme, asset, fill] of [
      ['dark', 'white', 'rgb(255, 255, 255)'],
      ['light', 'grey', 'rgb(102, 102, 102)'],
    ] as const) {
      await navigateToTab(page, 'settings');
      await navigateToSubtab(page, 'general');
      await page.locator('button.ch-opt[data-theme="' + theme + '"]').click();
      await navigateToTab(page, 'playlist');
      await expect(mark).toHaveCount(1);
      await expect(mark).toHaveAttribute('src', '/icons/youtube/' + asset + '-12.svg');
      await expect(page.locator('#playlist-ui .type-icon')).toHaveCSS('fill', fill);
    }
    const size = await mark.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const bounds = img.getBoundingClientRect();
      const title = img.parentElement!.nextElementSibling!.getBoundingClientRect();
      return {
        width: bounds.width,
        height: bounds.height,
        titleLeft: title.left,
        clearSpace: Math.max(title.left - bounds.right, bounds.left - title.right),
        opacity: getComputedStyle(img).opacity,
      };
    });
    expect(size.width).toBeCloseTo(17.13, 1);
    expect(size.height).toBeCloseTo(12, 1);
    expect(size.clearSpace).toBeCloseTo(11.44, 1);
    expect(size.opacity).toBe('1');
    await configureFakeYt(page, { autoPlayOnLoad: true });
    // The mark leaves its presses to the title button behind it.
    const markBox = (await mark.boundingBox())!;
    await page.mouse.click(markBox.x + markBox.width / 2, markBox.y + markBox.height / 2);
    await waitForPlaybackProjection(page, 'PLAYING_YOUTUBE');
    await navigateToTab(page, 'playlist');
    const active = page.locator('#playlist-ui .track-item.active');
    await expect(active.locator('.track-playing-indicator')).toHaveCSS('opacity', '1');
    await expect(active.locator('.youtube-track-icon:visible')).toHaveCSS('opacity', '0');
    const title = active.locator('.track-name-text');
    expect(await title.evaluate((el) => el.getBoundingClientRect().left)).toBeCloseTo(
      size.titleLeft,
      1,
    );
  });

  test('playlist URL is registered with its production playlist identity', async () => {
    await submitYouTubeUrl(pair.hostPage, YT_PLAYLIST);

    await pair.hostPage.waitForFunction(
      () => {
        const get = (window as unknown as Record<string, (path: string) => unknown>)
          .__MUSIXQUARE_GET_STATE__;
        const items = get?.('playlist.items');
        return Array.isArray(items) && items.length > 0;
      },
      undefined,
      { timeout: 15_000 },
    );
    const item = await pair.hostPage.evaluate(() => {
      const get = (window as unknown as Record<string, (path: string) => unknown>)
        .__MUSIXQUARE_GET_STATE__;
      const items = get?.('playlist.items');
      return Array.isArray(items) ? items.at(-1) : null;
    });
    expect(item).toMatchObject({ type: 'youtube', playlistId: YT_PLAYLIST_ID });

    // The prefetched manifest auto-expands immediately. Its first title fetch
    // must survive the fresh iframe's stop-mode teardown without requiring a
    // collapse/re-expand gesture to restart it.
    const subNames = pair.hostPage.locator(
      '#playlist-ui .playlist-entry .sub-track-item[data-sub-index] .sub-name',
    );
    await expect(subNames).toHaveCount(YT_PLAYLIST_VIDEO_IDS.length);
    await expect(subNames.first()).toHaveText('MUSIXQUARE E2E Video', { timeout: 10_000 });
  });

  for (const entry of ['host chat', 'administrator input'] as const) {
    test(`${entry} preserves a complete playlist and advances from video 200 to 201`, async () => {
      const videoIds = Array.from(
        { length: 201 },
        (_, index) => `v${String(index).padStart(10, '0')}`,
      );
      await pair.hostPage.route(/\/api\/youtube-playlist-manifest(?:\?|$)/, (route) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            playlistId: YT_PLAYLIST_ID,
            videoId: videoIds[0],
            videoIds,
            title: 'Complete playlist beyond the iframe window',
          }),
        }),
      );
      if (entry === 'administrator input') {
        await navigateToTab(pair.hostPage, 'settings');
        await navigateToSubtab(pair.hostPage, 'connect');
        await pair.hostPage.locator('.d-op-btn:visible').first().click();
        await waitForState(pair.guestPage, 'network.isOperator', true);
        await submitYouTubeUrl(pair.guestPage, YT_PLAYLIST);
      } else {
        await pair.hostPage.evaluate((url) => {
          const bus = (
            window as unknown as {
              __MUSIXQUARE_BUS__: { emit: (type: string, ...args: unknown[]) => void };
            }
          ).__MUSIXQUARE_BUS__;
          bus.emit('youtube:load-from-chat', url);
        }, YT_PLAYLIST);
      }
      for (const page of [pair.hostPage, pair.guestPage]) {
        await expect
          .poll(async () => {
            const map = (await readState(page, 'youtube.subItemsMap')) as Record<
              string,
              { ids: string[] }
            >;
            return map[YT_PLAYLIST_ID]?.ids;
          })
          .toEqual(videoIds);
      }
      await navigateToTab(pair.hostPage, 'playlist');
      const video200 = pair.hostPage.locator('#playlist-ui .sub-track-item[data-sub-index="199"]');
      if (!(await video200.isVisible())) {
        await pair.hostPage.locator('#playlist-ui .playlist-entry .expand-toggle').first().click();
      }
      await video200.click();
      await waitForState(pair.hostPage, 'youtube.currentSubIndex', 199);
      await waitForState(pair.guestPage, 'youtube.currentSubIndex', 199);
      await navigateToTab(pair.hostPage, 'play');
      await pair.hostPage.locator('#btn-next').click();
      await waitForState(pair.hostPage, 'youtube.currentSubIndex', 200);
      await waitForState(pair.guestPage, 'youtube.currentSubIndex', 200);
      await expect
        .poll(async () => {
          return pair.guestPage.evaluate(() => {
            const player = (
              window as unknown as {
                __fakeYtLastPlayer?: { getVideoData: () => { video_id: string } };
              }
            ).__fakeYtLastPlayer;
            return player?.getVideoData().video_id;
          });
        })
        .toBe(videoIds[200]);
      await waitForPlaylistCount(pair.hostPage, 1);
    });
  }

  test('selecting an uploaded local audio track leaves YouTube ownership', async () => {
    await submitYouTubeUrl(pair.hostPage, YT_VIDEO);
    await waitForPlaybackProjection(pair.hostPage, 'PLAYING_YOUTUBE', 15_000);

    await uploadFixture(pair.hostPage, 'test01');

    // Uploading while another track is active appends to the queue and warms
    // its preload; it does not implicitly interrupt the active YouTube item.
    // Display titles are metadata-aware and hide recognized audio extensions,
    // so assert the canonical queue item and select its appended row rather
    // than coupling this ownership test to user-facing title formatting.
    await waitForPlaylistCount(pair.hostPage, 2);
    const appendedItem = await pair.hostPage.evaluate(() => {
      const get = (window as unknown as Record<string, (path: string) => unknown>)
        .__MUSIXQUARE_GET_STATE__;
      const items = get?.('playlist.items');
      const item = Array.isArray(items) ? items.at(-1) : null;
      if (!item || typeof item !== 'object') return null;
      const queueItem = item as { type?: unknown; name?: unknown };
      return { type: queueItem.type, name: queueItem.name };
    });
    expect(appendedItem).toEqual({ type: 'file', name: 'test-01.mp3' });

    const localTrack = pair.hostPage.locator('#playlist-ui > .playlist-entry > .track-item').last();
    await expect(localTrack).toBeVisible();
    expect(await readPlaybackProjection(pair.hostPage)).toBe('PLAYING_YOUTUBE');

    await localTrack.click();

    await waitForPlaybackProjectionIn(pair.hostPage, ['PLAYING_AUDIO', 'PAUSED'], 15_000);
    expect(['PLAYING_AUDIO', 'PAUSED']).toContain(await readPlaybackProjection(pair.hostPage));
  });

  test('guest preloads each returning local successor while YouTube keeps playing', async () => {
    await submitYouTubeUrl(pair.hostPage, YT_VIDEO);
    for (const page of [pair.hostPage, pair.guestPage]) {
      await waitForPlaybackProjection(page, 'PLAYING_YOUTUBE');
    }
    await uploadFixtures(pair.hostPage, ['test01', 'test02']);
    await waitForPlaylistCount(pair.guestPage, 3);
    const items = (await readState(pair.hostPage, 'playlist.items')) as Array<{
      queueItemId: string;
      name: string;
    }>;
    const [current, a, b] = items;
    expect(current).toBeDefined();
    expect(a).toBeDefined();
    expect(b).toBeDefined();

    const waitForGuestPreload = async (queueItemId: string, name: string) => {
      await expect
        .poll(() =>
          pair.guestPage.evaluate(() => {
            const get = (window as unknown as Record<string, (path: string) => unknown>)
              .__MUSIXQUARE_GET_STATE__;
            const ready = get('preload.ready') as {
              queueItemId: string;
              name: string;
              blob: Blob;
            } | null;
            return (
              ready && {
                queueItemId: ready.queueItemId,
                name: ready.name,
                hasBytes: ready.blob.size > 0,
              }
            );
          }),
        )
        .toEqual({ queueItemId, name, hasBytes: true });
      await pair.hostPage.waitForFunction((id) => {
        const get = (window as unknown as Record<string, (path: string) => unknown>)
          .__MUSIXQUARE_GET_STATE__;
        const peers = get('network.connectedPeers') as Array<{
          preloadedQueueItemIds: Set<string>;
        }>;
        return peers.some((peer) => peer.preloadedQueueItemIds.has(id));
      }, queueItemId);
    };
    await waitForGuestPreload(a!.queueItemId, a!.name);
    await navigateToTab(pair.hostPage, 'playlist');

    // Complete each replacement before returning: this catches the stale ACK
    // history that could suppress bytes after the guest had evicted that file.
    for (const target of [b!, a!, b!, a!]) {
      const handle = pair.hostPage.locator(
        `.playlist-reorder-handle[data-queue-item-id="${target.queueItemId}"]`,
      );
      await handle.focus();
      await handle.press('Enter');
      await handle.press('ArrowUp');
      await handle.press('Enter');
      await expect
        .poll(async () => {
          const queue = (await readState(pair.guestPage, 'playlist.items')) as Array<{
            queueItemId: string;
          }>;
          return queue[1]?.queueItemId;
        })
        .toBe(target.queueItemId);
      await waitForGuestPreload(target.queueItemId, target.name);
      for (const page of [pair.hostPage, pair.guestPage]) {
        expect(await readState(page, 'playlist.currentQueueItemId')).toBe(current!.queueItemId);
        await waitForPlaybackProjection(page, 'PLAYING_YOUTUBE');
      }
    }
  });
});
