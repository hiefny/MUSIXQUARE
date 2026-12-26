/**
 * A host and a guest listen to a running YouTube broadcast together, on a fake
 * player that plays past every length it reports (helpers/fake-yt.ts).
 */
import { test, expect, type Page } from '@playwright/test';
import {
  createHostGuestContexts,
  cleanupContexts,
  type HostGuestPair,
} from './helpers/context-factory.ts';
import { connectHostAndGuest } from './helpers/setup-flow.ts';
import { answerVideoTitles, submitYouTubeSource } from './helpers/youtube-source.ts';
import { installFakeYt, readFakeYtLog, readFakeYtSnapshot } from './helpers/fake-yt.ts';

const HOUR = 3_600;
/** Longer than a guest waits for a host that stands still before it takes that for an ad. */
const LISTEN_MS = 28_000;

let pair: HostGuestPair;

async function secondsApart(host: Page, guest: Page): Promise<number> {
  const read = (page: Page) =>
    page.evaluate(() => {
      const player = (window as unknown as { __fakeYtLastPlayer: { getCurrentTime(): number } })
        .__fakeYtLastPlayer;
      return player.getCurrentTime() - Date.now() / 1000;
    });
  const [hostTime, guestTime] = await Promise.all([read(host), read(guest)]);
  return Math.abs(hostTime - guestTime);
}

async function countSeeks(page: Page): Promise<number> {
  return (await readFakeYtLog(page)).filter(({ op }) => op === 'seekTo').length;
}

test.beforeEach(async ({ browser }) => {
  pair = await createHostGuestContexts(browser);
  const live = { beganAt: Date.now() - 30 * HOUR * 1_000, rewindSec: 12 * HOUR };
  for (const page of [pair.hostPage, pair.guestPage]) {
    await installFakeYt(page, {
      live,
      advanceClock: true,
      autoPlayOnLoad: true,
      emitBuffering: true,
      playDelayMs: 60,
      noIndexWithoutPlaylist: true,
    });
    await answerVideoTitles(page);
  }
});

test.afterEach(async () => {
  await cleanupContexts(pair);
});

test('a host and a guest go on listening to a live together', async () => {
  test.setTimeout(120_000);
  const { hostPage: host, guestPage: guest } = pair;
  await connectHostAndGuest(host, guest);
  await submitYouTubeSource(host, 'https://www.youtube.com/watch?v=FAKELIVE001');

  await expect
    .poll(async () => (await readFakeYtSnapshot(guest))?.state, { timeout: 20_000 })
    .toBe(1);
  await expect.poll(() => secondsApart(host, guest), { timeout: 20_000 }).toBeLessThan(0.5);
  // The first start may still fine-tune the guest once.
  await host.waitForTimeout(8_000);
  const seeks = await countSeeks(guest);

  await host.waitForTimeout(LISTEN_MS);

  expect((await readFakeYtSnapshot(host))?.state).toBe(1);
  expect((await readFakeYtSnapshot(guest))?.state).toBe(1);
  expect(await secondsApart(host, guest)).toBeLessThan(0.5);
  expect(await countSeeks(guest)).toBe(seeks);
});
