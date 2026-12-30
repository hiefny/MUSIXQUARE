import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { cleanupContexts, createHostGuestContexts } from './helpers/context-factory.ts';
import { connectHostAndGuest, setupGuest, setupHostAndStart } from './helpers/setup-flow.ts';
import {
  navigateToSubtab,
  navigateToTab,
  readState,
  waitForFilePlaybackReady,
  waitForState,
} from './helpers/wait.ts';
import { uploadFixture, uploadFixtures } from './helpers/file-upload.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import {
  answerVideoTitles,
  installLocalYouTube,
  submitYouTubeSource,
  waitForYouTubePlayback,
} from './helpers/youtube-source.ts';
import {
  clearFakeYtLog,
  configureFakeYt,
  controlFakeYt,
  installFakeYt,
  readFakeYtLog,
  readFakeYtSnapshot,
  type FakeYtOptions,
} from './helpers/fake-yt.ts';

const DEMO_URL = 'https://demo.musixquare.com/linelight/*.m4a';
const AUDIO = fileURLToPath(new URL('./fixtures/demo-track.mp3', import.meta.url));
const ADDED_FILE = fileURLToPath(new URL('./fixtures/test-01.mp3', import.meta.url));

async function prepare(page: Page): Promise<void> {
  await injectPeerServer(page);
  await page.addInitScript(() => {
    localStorage.setItem('musixquare-demo-prompt-seen-v1', '1');
    const actions: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {};
    (window as unknown as Record<string, unknown>).__demoNativeActions = actions;
    const original = navigator.mediaSession.setActionHandler;
    navigator.mediaSession.setActionHandler = function (action, handler) {
      if (handler) actions[action] = handler;
      else delete actions[action];
      return original.call(this, action, handler);
    };
  });
}

async function emit(page: Page, event: string, ...args: unknown[]): Promise<void> {
  await page.evaluate(
    ({ event, args }) => {
      const bus = (
        window as unknown as Record<string, { emit: (event: string, ...args: unknown[]) => void }>
      ).__MUSIXQUARE_BUS__;
      bus.emit(event, ...args);
    },
    { event, args },
  );
}

async function nativeAction(page: Page, action: 'play' | 'pause' | 'nexttrack'): Promise<void> {
  await page.evaluate((action) => {
    const actions = (
      window as unknown as {
        __demoNativeActions: Partial<Record<MediaSessionAction, MediaSessionActionHandler>>;
      }
    ).__demoNativeActions;
    const handler = actions[action];
    if (!handler) throw new Error(`Missing native ${action} handler`);
    handler({ action });
  }, action);
}

async function activity(page: Page, expected: string): Promise<void> {
  await expect.poll(() => readState(page, 'playback.activity')).toBe(expected);
}

/** What the main screen's previous, play and next buttons show. */
async function transportButtons(page: Page) {
  return page.evaluate(() =>
    ['btn-prev', 'play-btn', 'btn-next'].map((id) => {
      const button = document.getElementById(id) as HTMLButtonElement;
      return {
        id,
        unavailable: button.getAttribute('aria-disabled'),
        disabled: button.disabled,
        background: getComputedStyle(button).backgroundColor,
        opacity: getComputedStyle(button).opacity,
      };
    }),
  );
}

async function preloadedName(page: Page, name: string): Promise<void> {
  await expect
    .poll(async () => ((await readState(page, 'preload.ready')) as { name: string } | null)?.name)
    .toBe(name);
}

/** Take the tour to its last step, where the exit button is. */
async function openTourLastStep(page: Page): Promise<void> {
  await emit(page, 'demo:enter');
  await activity(page, 'playing');
  await expect(page.locator('#demo-overlay')).toHaveClass(/active/);
  await expect(page.locator('body')).not.toHaveClass(/demo-chrome-hiding/);
  await page.locator('[data-demo-step="3"]').click();
  await page.locator('[data-demo-next]').click();
}

/** Take the tour through its last step and back to the uncovered player. */
async function takeTour(page: Page): Promise<void> {
  await openTourLastStep(page);
  await page.locator('[data-demo-exit]').click();
  await expect(page.locator('#demo-overlay')).not.toHaveClass(/active|exiting/);
  await expect(page.locator('#demo-curtain')).toHaveCSS('opacity', '0');
}

test('demo native pause and resume retain host authority and restore guest sync', async ({
  browser,
}) => {
  const pair = await createHostGuestContexts(browser);
  try {
    for (const page of [pair.hostPage, pair.guestPage]) {
      await prepare(page);
      await page.route(DEMO_URL, (route) =>
        route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' }),
      );
    }
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await emit(pair.hostPage, 'demo:enter');
    await activity(pair.hostPage, 'playing');
    await activity(pair.guestPage, 'playing');
    expect(await readState(pair.guestPage, 'playlist.currentQueueItemId')).toBeNull();

    await nativeAction(pair.guestPage, 'pause');
    await activity(pair.guestPage, 'paused');
    await activity(pair.hostPage, 'playing');
    await nativeAction(pair.guestPage, 'play');
    await activity(pair.guestPage, 'playing');

    await nativeAction(pair.guestPage, 'pause');
    await activity(pair.guestPage, 'paused');
    await nativeAction(pair.hostPage, 'pause');
    await activity(pair.hostPage, 'paused');
    await pair.guestPage.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const decisions: string[] = [];
      w.__demoSyncDecisions = decisions;
      const bus = w.__MUSIXQUARE_BUS__ as {
        on: (
          event: string,
          listener: (data: { decision: string; reason?: string }) => void,
        ) => void;
      };
      bus.on('sync:diagnostic-standard-decision', (data) =>
        decisions.push(data.reason || data.decision),
      );
    });
    await nativeAction(pair.hostPage, 'play');
    await activity(pair.hostPage, 'playing');
    await activity(pair.guestPage, 'playing');
    await expect
      .poll(() =>
        pair.guestPage.evaluate(() => {
          const decisions = (window as unknown as { __demoSyncDecisions: string[] })
            .__demoSyncDecisions;
          return decisions.some((value) =>
            ['initial', 'observe', 'hard', 'bootstrap'].includes(value),
          );
        }),
      )
      .toBe(true);
    await emit(pair.hostPage, 'demo:request-exit');
    await expect.poll(() => readState(pair.guestPage, 'demo.active')).toBe(false);
  } finally {
    await cleanupContexts(pair);
  }
});

test('a failed superseded guest download cannot discard the latest demo track', async ({
  browser,
}) => {
  const pair = await createHostGuestContexts(browser);
  let release!: () => void;
  const obsolete = new Promise<void>((resolve) => {
    release = resolve;
  });
  let oldRequestPending = false;
  try {
    await Promise.all([prepare(pair.hostPage), prepare(pair.guestPage)]);
    await pair.hostPage.route(DEMO_URL, (route) =>
      route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' }),
    );
    await pair.guestPage.route(DEMO_URL, async (route) => {
      if (route.request().url().includes('/01-adventure')) {
        oldRequestPending = true;
        await obsolete;
        await route.fulfill({ status: 503, body: 'temporary failure' });
        return;
      }
      await route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' });
    });
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await pair.guestPage.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const get = w.__MUSIXQUARE_GET_STATE__ as (path: string) => unknown;
      const host = get('network.hostConn') as {
        on: (event: string, listener: (data: { type: string; index?: number }) => void) => void;
      };
      host.on('data', (data) => {
        if (data.type === 'demo-play') w.__latestDemoPlayIndex = data.index;
      });
    });
    await emit(pair.hostPage, 'demo:enter');
    await activity(pair.hostPage, 'playing');
    await expect.poll(() => oldRequestPending).toBe(true);
    await emit(pair.hostPage, 'player:ended');
    await expect.poll(() => readState(pair.hostPage, 'demo.currentTrackIndex')).toBe(1);
    await activity(pair.hostPage, 'playing');
    await expect
      .poll(() =>
        pair.guestPage.evaluate(
          () => (window as unknown as Record<string, unknown>).__latestDemoPlayIndex,
        ),
      )
      .toBe(1);
    release();
    await expect.poll(() => readState(pair.guestPage, 'demo.currentTrackIndex')).toBe(1);
    await activity(pair.guestPage, 'playing');
    expect(await readState(pair.guestPage, 'demo.active')).toBe(true);
  } finally {
    release();
    await cleanupContexts(pair);
  }
});

test('a paused demo late join retains the authoritative position after native decode', async ({
  browser,
}) => {
  const pair = await createHostGuestContexts(browser);
  try {
    await Promise.all([prepare(pair.hostPage), prepare(pair.guestPage)]);
    await pair.hostPage.route(DEMO_URL, (route) =>
      route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' }),
    );
    await pair.guestPage.route(DEMO_URL, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      await route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' });
    });
    const code = await setupHostAndStart(pair.hostPage);
    await emit(pair.hostPage, 'demo:enter');
    await activity(pair.hostPage, 'playing');
    await pair.hostPage.waitForTimeout(800);
    await nativeAction(pair.hostPage, 'pause');
    await activity(pair.hostPage, 'paused');
    const pausedAt = Number(await readState(pair.hostPage, 'player.pausedAt'));
    expect(pausedAt).toBeGreaterThan(0.5);
    await setupGuest(pair.guestPage, code);
    await expect.poll(() => readState(pair.guestPage, 'demo.active')).toBe(true);
    await expect.poll(() => readState(pair.guestPage, 'demo.loading')).toBe(false);
    await expect.poll(() => readState(pair.guestPage, 'player.pausedAt')).toBeCloseTo(pausedAt, 2);
    expect(await readState(pair.guestPage, 'playback.activity')).not.toBe('playing');
  } finally {
    await cleanupContexts(pair);
  }
});

test('retry replaces a demo preload rejected by the native audio decoder', async ({ page }) => {
  await prepare(page);
  let secondTrackRequests = 0;
  await page.route(DEMO_URL, async (route) => {
    if (route.request().url().includes('/02-lockstep-lunge')) {
      secondTrackRequests += 1;
      if (secondTrackRequests === 1) {
        await route.fulfill({ body: 'invalid audio bytes', contentType: 'audio/mp4' });
        return;
      }
    }
    await route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' });
  });
  await setupHostAndStart(page);
  await emit(page, 'demo:enter');
  await activity(page, 'playing');
  await expect.poll(() => secondTrackRequests).toBe(1);
  await emit(page, 'player:ended');
  await expect.poll(() => readState(page, 'demo.currentTrackIndex')).toBe(1);
  await expect.poll(() => readState(page, 'demo.loading')).toBe(false);
  expect(await readState(page, 'playback.activity')).not.toBe('playing');
  await page.locator('#btn-demo-settings').click();
  await expect(page.locator('#btn-demo-settings')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#manual-sync-overlay')).not.toHaveClass(/show/);
  await page.locator('[data-demo-play]').click();
  await expect.poll(() => secondTrackRequests).toBe(2);
  await activity(page, 'playing');
});

test('a tour in an empty room leaves the transport buttons as they were', async ({ page }) => {
  await prepare(page);
  await page.route(DEMO_URL, (route) => route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' }));
  await setupHostAndStart(page);
  await navigateToTab(page, 'play');
  const before = await transportButtons(page);
  expect(before[1]).toMatchObject({ id: 'play-btn', unavailable: 'true', disabled: false });

  await takeTour(page);

  await expect.poll(() => transportButtons(page)).toEqual(before);
  expect(await readState(page, 'playlist.items')).toEqual([]);
});

test('a file paused before the tour is available after it and plays', async ({ page }) => {
  await prepare(page);
  await page.route(DEMO_URL, (route) => route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' }));
  await setupHostAndStart(page);
  await uploadFixture(page, 'test01');
  await waitForFilePlaybackReady(page);
  await navigateToTab(page, 'play');
  const play = page.locator('#play-btn');
  await play.click();
  await activity(page, 'playing');
  await play.click();
  await activity(page, 'paused');
  await page.mouse.move(0, 0);
  // The hover colour fades out before the button looks as it does at rest.
  await expect
    .poll(() =>
      play.evaluate((button) => button.matches(':hover') || button.getAnimations().length > 0),
    )
    .toBe(false);
  const before = await transportButtons(page);
  expect(before[1]).toMatchObject({ id: 'play-btn', unavailable: 'false', disabled: false });

  await takeTour(page);

  await activity(page, 'paused');
  await expect.poll(() => transportButtons(page)).toEqual(before);
  await play.click();
  await activity(page, 'playing');
});

test('a preloaded file started while the tour closes keeps play available', async ({ page }) => {
  await prepare(page);
  await page.route(DEMO_URL, (route) => route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' }));
  await setupHostAndStart(page);
  await uploadFixtures(page, ['test01', 'test02']);
  await waitForFilePlaybackReady(page);
  await preloadedName(page, 'test-02.mp3');
  await openTourLastStep(page);

  // Hold the closing curtain so the next track always starts behind it.
  await page.evaluate(() => {
    const curtain = document.getElementById('demo-curtain')!;
    const animate = curtain.animate.bind(curtain);
    curtain.animate = (keyframes, options) => {
      const animation = animate(keyframes, options);
      animation.pause();
      return animation;
    };
  });
  await page.locator('[data-demo-exit]').click();
  await expect.poll(() => readState(page, 'demo.active')).toBe(false);
  await nativeAction(page, 'nexttrack');

  await activity(page, 'playing');
  expect(await readState(page, 'player.currentTrackMeta')).toMatchObject({ name: 'test-02.mp3' });
  await expect(page.locator('#demo-overlay')).not.toHaveClass(/active|exiting/);
  await activity(page, 'playing');
  await expect(page.locator('#play-btn')).toHaveAttribute('aria-disabled', 'false');
});

test('a preloaded file plays after a tour that put a video back', async ({ page }) => {
  await prepare(page);
  await installLocalYouTube(page);
  await page.route(DEMO_URL, (route) => route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' }));
  await setupHostAndStart(page);
  await submitYouTubeSource(page, 'https://www.youtube.com/watch?v=FAKEVID0001');
  await waitForYouTubePlayback(page, 'FAKEVID0001');
  await uploadFixture(page, 'test02');
  await preloadedName(page, 'test-02.mp3');
  await navigateToTab(page, 'play');

  await takeTour(page);
  const play = page.locator('#play-btn');
  await expect(play).toHaveAttribute('aria-disabled', 'false');
  await activity(page, 'paused');
  expect(await readState(page, 'playback.mode')).toBe('youtube');
  await page.locator('#btn-next').click();

  await activity(page, 'playing');
  expect(await readState(page, 'player.currentTrackMeta')).toMatchObject({ name: 'test-02.mp3' });
  await expect(play).toHaveAttribute('aria-disabled', 'false');
});

/** Make the guest an administrator and return the host to the player. */
async function giveGuestControl(host: Page, guest: Page): Promise<void> {
  await navigateToTab(host, 'settings');
  await navigateToSubtab(host, 'connect');
  await host.locator('.d-op-btn[data-administrator-state="inactive"]:visible').first().click();
  await waitForState(guest, 'network.isOperator', true);
  await navigateToTab(host, 'play');
}

/** List one track in the host's second playlist and switch the room to it. */
async function switchToFilledPlaylist(host: Page): Promise<void> {
  await uploadFixture(host, 'test02');
  await waitForFilePlaybackReady(host);
  await navigateToTab(host, 'playlist');
  await host.locator('#playlist-ui .btn-playlist-select').first().click();
  await host.locator('.playlist-selection-move').click();
  await host.locator('#playlist-transfer-list .playlist-slot-option').first().click();
  await host.locator('#btn-playlist-transfer-copy').click();
  await expect(host.locator('#playlist-transfer-overlay')).not.toHaveClass(/\bshow\b/);
  await host.locator('#btn-playlist-switch').click();
  await host.locator('#playlist-slots-list .playlist-slot-option').nth(1).click();
  await host.locator('#btn-playlist-slots-done').click();
  await expect(host.locator('#playlist-slots-overlay')).not.toHaveClass(/\bshow\b/);
  await waitForState(host, 'playlist.slots.activeSlot', 1);
}

for (const { place, listed } of [
  { place: 'an empty room', listed: [] },
  { place: 'a playlist the room just switched to', listed: ['test-02.mp3'] },
]) {
  test(`a file a guest adds to ${place} during the tour leaves play available`, async ({
    browser,
  }) => {
    const pair = await createHostGuestContexts(browser);
    const { hostPage: host, guestPage: guest } = pair;
    try {
      for (const page of [host, guest]) {
        await prepare(page);
        await page.route(DEMO_URL, (route) =>
          route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' }),
        );
      }
      await connectHostAndGuest(host, guest);
      if (listed.length > 0) await switchToFilledPlaylist(host);
      await giveGuestControl(host, guest);
      const play = host.locator('#play-btn');
      await expect(play).toHaveAttribute('aria-disabled', String(listed.length === 0));
      expect(await readState(host, 'playlist.items')).toMatchObject(
        listed.map((name) => ({ name })),
      );

      // The tour closes the media window, but a file picker that is already open stays open.
      await navigateToTab(guest, 'play');
      await guest.locator('#btn-media-source').click();
      const picker = guest.waitForEvent('filechooser');
      await guest.locator('#btn-local-file').click();
      const chooser = await picker;
      await openTourLastStep(host);
      await expect(guest.locator('#demo-overlay')).toHaveClass(/active/);
      await expect(guest.locator('#media-source-overlay')).not.toHaveClass(/active/);
      await chooser.setFiles(ADDED_FILE);
      await expect
        .poll(() => readState(host, 'playlist.items'))
        .toMatchObject([...listed, 'test-01.mp3'].map((name) => ({ name })));
      expect(await readState(host, 'demo.active')).toBe(true);
      expect(await readState(host, 'playlist.currentQueueItemId')).toBeNull();

      await host.locator('[data-demo-exit]').click();
      await expect(host.locator('#demo-overlay')).not.toHaveClass(/active|exiting/);
      await expect(host.locator('#demo-curtain')).toHaveCSS('opacity', '0');
      await expect(play).toHaveAttribute('aria-disabled', 'false');
      expect(await readState(host, 'playlist.currentQueueItemId')).toBeNull();
      await play.click();

      await activity(host, 'playing');
      expect(await readState(host, 'player.currentTrackMeta')).toMatchObject({
        name: listed[0] ?? 'test-01.mp3',
      });
    } finally {
      await cleanupContexts(pair);
    }
  });
}

test('a guest cannot change the track during the tour, which leaves play available', async ({
  browser,
}) => {
  const pair = await createHostGuestContexts(browser);
  const { hostPage: host, guestPage: guest } = pair;
  try {
    await Promise.all([prepare(host), prepare(guest)]);
    await host.route(DEMO_URL, (route) =>
      route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' }),
    );
    // The tour ends on a device that cannot load its track, so Next works there.
    await guest.route(DEMO_URL, (route) => route.fulfill({ status: 503, body: 'unavailable' }));
    await connectHostAndGuest(host, guest);
    await uploadFixture(host, 'test01');
    await waitForFilePlaybackReady(host);
    expect(await readState(host, 'playlist.repeatMode')).toBe(0);
    await giveGuestControl(host, guest);
    const play = host.locator('#play-btn');
    await expect(play).toHaveAttribute('aria-disabled', 'false');
    const selected = await readState(host, 'playlist.currentQueueItemId');
    expect(selected).not.toBeNull();
    await waitForState(guest, 'playlist.currentQueueItemId', selected);
    await navigateToTab(guest, 'play');

    const failedDownload = guest.waitForResponse(DEMO_URL);
    await emit(host, 'demo:enter');
    await activity(host, 'playing');
    await failedDownload;
    await expect.poll(() => readState(guest, 'demo.active')).toBe(false);
    await expect(guest.locator('#demo-overlay')).not.toHaveClass(/active|exiting/);
    await guest.locator('#btn-next').click();
    await expect(guest.locator('#toast')).toContainText('The host is running the tour');
    expect(await readState(host, 'playlist.currentQueueItemId')).toBe(selected);
    expect(await readState(host, 'demo.active')).toBe(true);
    await activity(host, 'playing');

    await host.locator('#btn-demo-settings').click();
    await host.locator('[data-demo-step="3"]').click();
    await host.locator('[data-demo-next]').click();
    await host.locator('[data-demo-exit]').click();
    await expect(host.locator('#demo-overlay')).not.toHaveClass(/active|exiting/);
    await expect(host.locator('#demo-curtain')).toHaveCSS('opacity', '0');

    expect(await readState(host, 'playlist.items')).toMatchObject([{ name: 'test-01.mp3' }]);
    expect(await readState(host, 'playlist.currentQueueItemId')).toBe(selected);
    await expect(play).toHaveAttribute('aria-disabled', 'false');
    await play.click();
    await activity(host, 'playing');
    expect(await readState(host, 'player.currentTrackMeta')).toMatchObject({ name: 'test-01.mp3' });
  } finally {
    await cleanupContexts(pair);
  }
});

const VIDEO = 'FAKEVID0001';
const LIST = 'PLfakelist0000001';
const LIST_VIDEOS = ['FAKEVID0011', 'FAKEVID0012', 'FAKEVID0013', 'FAKEVID0014'];

/** Serve the tour's track, one playlist and a player that starts what it loads. */
async function prepareVideoRoom(page: Page, options: FakeYtOptions = {}): Promise<void> {
  await prepare(page);
  await answerVideoTitles(page);
  await installFakeYt(page, {
    autoPlayOnLoad: true,
    noIndexWithoutPlaylist: true,
    ...options,
  });
  await page.route(/\/api\/youtube-playlist-manifest(?:\?|$)/, (route) =>
    route.fulfill({
      json: { playlistId: LIST, videoId: LIST_VIDEOS[0], videoIds: LIST_VIDEOS, title: 'List' },
    }),
  );
  await page.route(DEMO_URL, (route) => route.fulfill({ path: AUDIO, contentType: 'audio/mpeg' }));
}

/** The stand-in player has started `videoId` and nothing holds or mutes it. */
async function videoPlays(page: Page, videoId: string): Promise<void> {
  await expect
    .poll(async () => {
      const player = await readFakeYtSnapshot(page);
      return player && { state: player.state, videoId: player.videoId, muted: player.muted };
    })
    .toEqual({ state: 1, videoId, muted: false });
  await expect(page.locator('#youtube-sync-loading-overlay')).toBeHidden();
}

async function seekVideo(page: Page, seconds: number): Promise<void> {
  await emit(page, 'youtube:seek-to', seconds);
  await expect.poll(async () => (await readFakeYtSnapshot(page))?.currentTime).toBe(seconds);
}

/** The video is on the stage and has not started: no prompt, no cover, no play command. */
async function videoWaits(page: Page, videoId: string, settleMs = 6_500): Promise<void> {
  await expect
    .poll(async () => {
      const player = await readFakeYtSnapshot(page);
      return player && !player.destroyed && player.videoId;
    })
    .toBe(videoId);
  // Past two host heartbeats, which could still move or start a video.
  await page.waitForTimeout(settleMs);
  expect(await readState(page, 'playback.mode')).toBe('youtube');
  expect([1, 3]).not.toContain((await readFakeYtSnapshot(page))?.state);
  expect((await readFakeYtLog(page)).map(({ op }) => op)).not.toContain('playVideo');
  await expect(page.locator('body')).toHaveClass(/mode-youtube/);
  await expect(page.locator('#youtube-player-container')).toBeVisible();
  await expect(page.locator('#youtube-sync-loading-overlay')).toBeHidden();
  await expect(page.locator('#youtube-ios-sync-overlay')).toBeHidden();
}

for (const paused of [false, true]) {
  test(`a video ${paused ? 'paused' : 'playing'} before the tour is back, paused, and Play continues it`, async ({
    page,
  }) => {
    await prepareVideoRoom(page);
    await setupHostAndStart(page);
    await submitYouTubeSource(page, `https://www.youtube.com/watch?v=${VIDEO}`);
    await videoPlays(page, VIDEO);
    await seekVideo(page, 42);
    const play = page.locator('#play-btn');
    if (paused) {
      await play.click();
      await activity(page, 'paused');
    }
    const row = await readState(page, 'playlist.currentQueueItemId');
    await openTourLastStep(page);
    await clearFakeYtLog(page);
    await page.locator('[data-demo-exit]').click();
    await expect(page.locator('#demo-overlay')).not.toHaveClass(/active|exiting/);

    await videoWaits(page, VIDEO);
    await activity(page, 'paused');
    expect(await readFakeYtSnapshot(page)).toMatchObject({ state: 2, currentTime: 42 });
    expect(await readState(page, 'playlist.currentQueueItemId')).toBe(row);
    expect(await readState(page, 'player.currentTrackMeta')).toMatchObject({
      queueItemId: row,
      videoId: VIDEO,
    });
    await expect(play).toHaveAttribute('aria-disabled', 'false');
    await play.click();

    await videoPlays(page, VIDEO);
    expect((await readFakeYtSnapshot(page))?.currentTime).toBe(42);
    await expect(page.locator('#toast')).not.toContainText('No media yet');
  });
}

test('a playlist row comes back at the video it was on', async ({ page }) => {
  await prepareVideoRoom(page);
  await setupHostAndStart(page);
  await submitYouTubeSource(page, `https://www.youtube.com/playlist?list=${LIST}`);
  await videoPlays(page, LIST_VIDEOS[0]!);
  const row = await readState(page, 'playlist.currentQueueItemId');
  await emit(page, 'playlist:play-track', row, 2);
  await videoPlays(page, LIST_VIDEOS[2]!);
  await seekVideo(page, 30);

  await openTourLastStep(page);
  await clearFakeYtLog(page);
  await page.locator('[data-demo-exit]').click();

  await videoWaits(page, LIST_VIDEOS[2]!);
  expect(await readFakeYtSnapshot(page)).toMatchObject({ state: 2, currentTime: 30 });
  expect(await readState(page, 'youtube.currentSubIndex')).toBe(2);
  await page.locator('#btn-next').click();
  await videoPlays(page, LIST_VIDEOS[3]!);
});

for (const control of [true, false]) {
  test(`a guest ${control ? 'with' : 'without'} playback control gets the video back with the room`, async ({
    browser,
  }) => {
    const pair = await createHostGuestContexts(browser);
    const { hostPage: host, guestPage: guest } = pair;
    try {
      await Promise.all([prepareVideoRoom(host), prepareVideoRoom(guest)]);
      await connectHostAndGuest(host, guest);
      await submitYouTubeSource(host, `https://www.youtube.com/watch?v=${VIDEO}`);
      await Promise.all([videoPlays(host, VIDEO), videoPlays(guest, VIDEO)]);
      if (control) await giveGuestControl(host, guest);
      await seekVideo(host, 42);
      await navigateToTab(guest, 'play');

      await openTourLastStep(host);
      await expect(guest.locator('#demo-overlay')).toHaveClass(/active/);
      await Promise.all([clearFakeYtLog(host), clearFakeYtLog(guest)]);
      await host.locator('[data-demo-exit]').click();

      await Promise.all([videoWaits(host, VIDEO), videoWaits(guest, VIDEO)]);
      await Promise.all([activity(host, 'paused'), activity(guest, 'paused')]);
      for (const page of [host, guest]) {
        expect(await readFakeYtSnapshot(page)).toMatchObject({ state: 2, currentTime: 42 });
      }
      await expect(guest.locator('#demo-overlay')).not.toHaveClass(/active|exiting/);
      await expect(guest.locator('#play-btn')).toHaveAttribute('aria-disabled', String(!control));
      await (control ? guest : host).locator('#play-btn').click();
      await Promise.all([videoPlays(host, VIDEO), videoPlays(guest, VIDEO)]);
      expect((await readFakeYtSnapshot(host))?.currentTime).toBe(42);
    } finally {
      await cleanupContexts(pair);
    }
  });
}

test('a video that does not load after the tour is loaded by the next press', async ({ page }) => {
  await prepareVideoRoom(page);
  await setupHostAndStart(page);
  await submitYouTubeSource(page, `https://www.youtube.com/watch?v=${VIDEO}`);
  await videoPlays(page, VIDEO);
  await seekVideo(page, 42);
  const row = await readState(page, 'playlist.currentQueueItemId');
  await openTourLastStep(page);
  await configureFakeYt(page, { manualPlayerReady: true });
  await page.locator('[data-demo-exit]').click();
  await expect.poll(() => readState(page, 'playback.mode')).toBe('youtube');

  await expect.poll(() => readState(page, 'playback.mode'), { timeout: 20_000 }).toBeNull();
  expect(await readState(page, 'playlist.currentQueueItemId')).toBe(row);
  const play = page.locator('#play-btn');
  await expect(play).toHaveAttribute('aria-disabled', 'false');
  await configureFakeYt(page, { manualPlayerReady: false });
  await play.click();

  await videoPlays(page, VIDEO);
  expect(await readState(page, 'playlist.currentQueueItemId')).toBe(row);
  await expect(page.locator('#toast')).not.toContainText('No media yet');
});

test('a browser that refuses the first play after the tour asks for a tap', async ({ page }) => {
  await prepareVideoRoom(page);
  await setupHostAndStart(page);
  await submitYouTubeSource(page, `https://www.youtube.com/watch?v=${VIDEO}`);
  await videoPlays(page, VIDEO);
  await seekVideo(page, 42);
  const row = await readState(page, 'playlist.currentQueueItemId');
  await openTourLastStep(page);
  await clearFakeYtLog(page);
  await page.locator('[data-demo-exit]').click();
  await videoWaits(page, VIDEO);

  await configureFakeYt(page, { blockAutoplay: true });
  await page.locator('#play-btn').click();
  await expect(page.locator('#youtube-ios-sync-overlay')).toBeVisible();
  expect(await readState(page, 'playlist.currentQueueItemId')).toBe(row);
  expect(await readState(page, 'playback.mode')).toBe('youtube');
});

// How a player answers the seek of a video it has only cued differs by browser:
// it can play for a moment, or do nothing until somebody presses Play.
for (const { name, options } of [
  { name: 'plays at once', options: { cuedSeek: 'play' } },
  { name: 'plays after a wait', options: { cuedSeek: 'play', cuedSeekDelayMs: 5_000 } },
  { name: 'is ignored', options: { cuedSeek: 'ignore' } },
  { name: 'is refused', options: { cuedSeek: 'refuse' } },
  {
    name: 'buffers and is then refused',
    options: { cuedSeek: 'buffer-refuse', cuedSeekDelayMs: 300 },
  },
] as const) {
  test(`nothing starts by itself after the tour when the seek of a cued video ${name}`, async ({
    browser,
  }) => {
    const pair = await createHostGuestContexts(browser);
    const { hostPage: host, guestPage: guest } = pair;
    try {
      await Promise.all([prepareVideoRoom(host), prepareVideoRoom(guest)]);
      await connectHostAndGuest(host, guest);
      await submitYouTubeSource(host, `https://www.youtube.com/watch?v=${VIDEO}`);
      await Promise.all([videoPlays(host, VIDEO), videoPlays(guest, VIDEO)]);
      // A start on a guest that controls the room could start the room as well.
      await giveGuestControl(host, guest);
      await seekVideo(host, 42);
      await openTourLastStep(host);
      await expect(guest.locator('#demo-overlay')).toHaveClass(/active/);
      for (const page of [host, guest]) {
        await configureFakeYt(page, options);
        await clearFakeYtLog(page);
      }
      await host.locator('[data-demo-exit]').click();
      // The seek reached a video that was only cued. A host whose own seek did
      // nothing sends no position that its guest would seek to.
      for (const page of options.cuedSeek === 'play' ? [host, guest] : [host]) {
        await expect
          .poll(async () =>
            (await readFakeYtLog(page)).some(
              ({ op, args, state }) => op === 'seekTo' && args?.[0] === 42 && state === 5,
            ),
          )
          .toBe(true);
      }

      await activity(host, 'paused');
      // A guest repeats the seek at a heartbeat, after the host's own.
      await Promise.all([videoWaits(host, VIDEO, 12_000), videoWaits(guest, VIDEO, 12_000)]);
      expect(await readState(host, 'playback.activity')).toBe('paused');
      const play = host.locator('#play-btn');
      await expect(play).toHaveAttribute('aria-disabled', 'false');
      await play.click();
      await Promise.all([videoPlays(host, VIDEO), videoPlays(guest, VIDEO)]);
      if (options.cuedSeek === 'play') {
        expect((await readFakeYtSnapshot(host))?.currentTime).toBe(42);
      }
    } finally {
      await cleanupContexts(pair);
    }
  });
}

test('a press on the player starts the room after its first start was refused', async ({
  browser,
}) => {
  const pair = await createHostGuestContexts(browser);
  const { hostPage: host, guestPage: guest } = pair;
  try {
    await Promise.all([prepareVideoRoom(host), prepareVideoRoom(guest)]);
    await connectHostAndGuest(host, guest);
    await submitYouTubeSource(host, `https://www.youtube.com/watch?v=${VIDEO}`);
    await Promise.all([videoPlays(host, VIDEO), videoPlays(guest, VIDEO)]);
    await seekVideo(host, 42);
    await openTourLastStep(host);
    for (const page of [host, guest]) {
      await configureFakeYt(page, { cuedSeek: 'buffer-refuse', cuedSeekDelayMs: 300 });
      await clearFakeYtLog(page);
    }
    await host.locator('[data-demo-exit]').click();
    await videoWaits(host, VIDEO);
    await activity(host, 'paused');
    expect(await readFakeYtSnapshot(host)).toMatchObject({ state: -1, currentTime: 42 });

    // The player's own control reports its states without a command from the app.
    await controlFakeYt(host, { state: 3 });
    await host.waitForTimeout(200);
    await controlFakeYt(host, { state: 1 });

    await activity(host, 'playing');
    await Promise.all([videoPlays(host, VIDEO), videoPlays(guest, VIDEO)]);
    await host.waitForTimeout(3_000);
    expect(await readState(host, 'playback.activity')).toBe('playing');
    expect((await readFakeYtSnapshot(host))?.state).toBe(1);
  } finally {
    await cleanupContexts(pair);
  }
});

test('a video that keeps buffering after the tour is not skipped for the next track', async ({
  page,
}) => {
  await prepareVideoRoom(page);
  await setupHostAndStart(page);
  await submitYouTubeSource(page, `https://www.youtube.com/watch?v=${VIDEO}`);
  await videoPlays(page, VIDEO);
  await seekVideo(page, 42);
  const row = await readState(page, 'playlist.currentQueueItemId');
  await uploadFixture(page, 'test02');
  await expect
    .poll(async () => ((await readState(page, 'playlist.items')) as unknown[]).length)
    .toBe(2);
  expect(await readState(page, 'playlist.currentQueueItemId')).toBe(row);

  await openTourLastStep(page);
  // Longer than the host waits before it skips a video that never loads.
  await configureFakeYt(page, { cuedSeek: 'play', cuedSeekDelayMs: 20_000 });
  await clearFakeYtLog(page);
  await page.locator('[data-demo-exit]').click();

  await videoWaits(page, VIDEO, 25_000);
  expect(await readState(page, 'playlist.currentQueueItemId')).toBe(row);
  await activity(page, 'paused');
  await page.locator('#play-btn').click();
  await videoPlays(page, VIDEO);
});
