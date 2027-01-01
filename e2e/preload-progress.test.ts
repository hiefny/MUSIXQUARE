import { expect, test, type Locator, type Page } from '@playwright/test';
import { CHUNK_SIZE } from '../src/core/constants.ts';
import { APP_DICTIONARIES } from '../src/i18n/catalogs.ts';
import {
  cleanupContexts,
  createHostGuestContexts,
  type HostGuestPair,
} from './helpers/context-factory.ts';
import { connectHostAndGuest } from './helpers/setup-flow.ts';
import { waitForFilePlaybackReady, waitForState } from './helpers/wait.ts';

const CURRENT = '10000000-0000-4000-8000-000000000001';
const NEXT = '10000000-0000-4000-8000-000000000002';
const SESSION_ID = 73;
const TOTAL_CHUNKS = 50;
const FILE_NAME = 'partial-preload.wav';
const RECEIVING = APP_DICTIONARIES.en['transfer.receiving'];

type TestHooks = {
  __MUSIXQUARE_GET_STATE__?: (path: string) => unknown;
  __MUSIXQUARE_SET_STATE__?: (path: string, value: unknown) => void;
  __MUSIXQUARE_BUS__?: { emit: (type: string, ...args: unknown[]) => void };
};

async function sendChunkRange(page: Page, start: number, end: number): Promise<void> {
  await page.evaluate(
    ({ start, end, chunkSize, total, queueItemId, sessionId }) => {
      const hooks = window as unknown as TestHooks;
      const hostConn = hooks.__MUSIXQUARE_GET_STATE__?.('network.hostConn');
      const bus = hooks.__MUSIXQUARE_BUS__;
      if (!hostConn || !bus) throw new Error('Connected guest protocol hooks unavailable');

      for (let chunkIndex = start; chunkIndex < end; chunkIndex += 1) {
        const chunk = new Uint8Array(chunkSize);
        if (chunkIndex === 0) {
          // A complete, silent PCM WAV keeps the real RAM finalization and
          // native decode path in this regression. Only frame delivery is
          // controlled; no progress or loader implementation is substituted.
          const view = new DataView(chunk.buffer);
          const text = (offset: number, value: string): void => {
            for (let i = 0; i < value.length; i += 1) {
              view.setUint8(offset + i, value.charCodeAt(i));
            }
          };
          text(0, 'RIFF');
          view.setUint32(4, total * chunkSize - 8, true);
          text(8, 'WAVE');
          text(12, 'fmt ');
          view.setUint32(16, 16, true);
          view.setUint16(20, 1, true);
          view.setUint16(22, 1, true);
          view.setUint32(24, 48_000, true);
          view.setUint32(28, 96_000, true);
          view.setUint16(32, 2, true);
          view.setUint16(34, 16, true);
          text(36, 'data');
          view.setUint32(40, total * chunkSize - 44, true);
        }
        bus.emit(
          'network:data',
          { type: 'preload-chunk', queueItemId, sessionId, chunkIndex, chunk },
          hostConn,
        );
      }
    },
    {
      start,
      end,
      chunkSize: CHUNK_SIZE,
      total: TOTAL_CHUNKS,
      queueItemId: NEXT,
      sessionId: SESSION_ID,
    },
  );
  await expect
    .poll(() =>
      page.evaluate((sessionId) => {
        const get = (window as unknown as TestHooks).__MUSIXQUARE_GET_STATE__;
        const sessions = get?.('preload.sessionState') as
          Map<number, { progress: number }> | undefined;
        return sessions?.get(sessionId)?.progress;
      }, SESSION_ID),
    )
    .toBe(end);
}

async function headerPercent(page: Page): Promise<number> {
  return page.locator('#header-progress-bg').evaluate((element) => {
    const transform = getComputedStyle(element).transform;
    return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).a * 100;
  });
}

// While a loader shows, the header has a progress bar screen readers hear,
// named by the status words (src/ui/toast.ts). It is an empty element over
// the fill's full extent, never the scaled fill: its box keeps its size and
// place at every value, and is not empty while the bar is indeterminate.
function headerProgressBar(page: Page, name: string): Locator {
  return page.getByRole('progressbar', { name, exact: true });
}

async function expectTransferProgress(
  page: Page,
  name: string,
  percent: number,
  written = `${percent}%`,
): Promise<void> {
  const text = page.locator('#header-loading-text');
  await expect(text).toHaveText(`${name} ${written}`);
  // The visible number must not also become part of the bar's accessible name.
  await expect(headerProgressBar(page, name)).toHaveAttribute('aria-valuenow', String(percent));
  const content = text.locator('.header-loading-text-content');
  await expect(content).toBeVisible();
  await expect
    .poll(() =>
      content.evaluate((node, suffix) => {
        // A clamped status draws its number separately from its reader text.
        const count = node.querySelector<HTMLElement>('.header-loading-text-count');
        if (count) {
          if (count.dataset.count?.trim() !== suffix) return false;
          const box = node.getBoundingClientRect();
          const number = count.getBoundingClientRect();
          return (
            number.width > 0 &&
            number.left >= box.left - 0.5 &&
            number.right <= box.right + 0.5 &&
            number.top >= box.top - 0.5 &&
            number.bottom <= box.bottom + 0.5
          );
        }
        return (
          node.scrollHeight <= node.clientHeight + 1 && node.scrollWidth <= node.clientWidth + 1
        );
      }, written),
    )
    .toBe(true);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The progress bar's box, as an assistive technology reads it. */
async function progressBarBox(bar: Locator): Promise<Box> {
  const box = await bar.boundingBox();
  expect(box, 'the progress bar has a box').not.toBeNull();
  return box!;
}

/** The fill's full extent: its layout box, whatever scale it is painted at. */
async function headerFillExtent(page: Page): Promise<Box> {
  return page.locator('#header-progress-bg').evaluate((element) => {
    const fill = element as HTMLElement;
    const header = fill.offsetParent as HTMLElement;
    const frame = header.getBoundingClientRect();
    return {
      x: frame.x + header.clientLeft + fill.offsetLeft,
      y: frame.y + header.clientTop + fill.offsetTop,
      width: fill.offsetWidth,
      height: fill.offsetHeight,
    };
  });
}

/** The header enters with the room (src/ui/setup.ts); measure it once it has. */
async function waitForHeaderAtRest(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const header = document.getElementById('main-header');
      return (
        header !== null &&
        !header.classList.contains('app-entrance') &&
        header.getAnimations().length === 0
      );
    },
    undefined,
    { timeout: 15_000 },
  );
}

function expectSameBox(actual: Box, expected: Box, label: string): void {
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(actual[key] - expected[key]), `${label}: ${key}`).toBeLessThanOrEqual(0.5);
  }
}

/** Tells a connected guest that the host now sends the next track ahead. */
async function announcePreload(page: Page): Promise<void> {
  await page.evaluate(
    ({ current, next, sessionId, total, chunkSize, name }) => {
      const hooks = window as unknown as TestHooks;
      const set = hooks.__MUSIXQUARE_SET_STATE__;
      const hostConn = hooks.__MUSIXQUARE_GET_STATE__?.('network.hostConn');
      const bus = hooks.__MUSIXQUARE_BUS__;
      if (!set || !hostConn || !bus) throw new Error('Connected guest hooks unavailable');
      set('network.connectionType', 'local');
      set('playlist.items', [
        {
          queueItemId: current,
          type: 'file',
          name: 'current.wav',
          videoId: null,
          playlistId: null,
        },
        { queueItemId: next, type: 'file', name, videoId: null, playlistId: null },
      ]);
      set('playlist.currentQueueItemId', current);
      bus.emit(
        'network:data',
        {
          type: 'preload-start',
          queueItemId: next,
          sessionId,
          name,
          mime: 'audio/wav',
          total,
          size: total * chunkSize,
        },
        hostConn,
      );
    },
    {
      current: CURRENT,
      next: NEXT,
      sessionId: SESSION_ID,
      total: TOTAL_CHUNKS,
      chunkSize: CHUNK_SIZE,
      name: FILE_NAME,
    },
  );
}

/** Selects the next track, as the host does when it moves on. */
async function playPreloaded(page: Page): Promise<void> {
  await page.evaluate(
    ({ queueItemId, name }) => {
      const hooks = window as unknown as TestHooks;
      hooks.__MUSIXQUARE_BUS__?.emit(
        'network:data',
        { type: 'play-preloaded', queueItemId, name },
        hooks.__MUSIXQUARE_GET_STATE__?.('network.hostConn'),
      );
    },
    { queueItemId: NEXT, name: FILE_NAME },
  );
  await waitForState(page, 'playback.lifecycle', 'AWAITING_PRELOAD');
}

/** The icon cell of a track's playlist row, and what is drawn in it. */
function iconCell(page: Page, queueItemId: string) {
  const cell = page.locator(`#playlist-ui [data-queue-item-id="${queueItemId}"] .track-type-slot`);
  return { ring: cell.locator('.track-transfer-ring'), note: cell.locator('.type-icon') };
}

test('a next track shows a ring in its row, and words in the header only once it is selected', async ({
  browser,
}, testInfo) => {
  const pair: HostGuestPair = await createHostGuestContexts(browser);
  try {
    await Promise.all(
      [pair.hostPage, pair.guestPage].map(async (page) => {
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.addInitScript(() => localStorage.setItem('musixquare-lang', 'en'));
      }),
    );
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    const page = pair.guestPage;
    await waitForHeaderAtRest(page);
    // This wide window shows the player and the playlist side by side.
    await announcePreload(page);
    const header = page.locator('#main-header');
    const text = page.locator('#header-loading-text');
    const next = iconCell(page, NEXT);
    // Nobody waits for the next track: its row shows it, the header stays quiet.
    await expect(next.ring).toHaveCSS('opacity', '1');
    await expect(next.note).toHaveCSS('opacity', '0');
    const [ringBox, noteBox] = [await next.ring.boundingBox(), await next.note.boundingBox()];
    expectSameBox(ringBox!, noteBox!, "the ring in the note's place");
    await expect(header).not.toHaveClass(/\bloading\b/);
    await sendChunkRange(page, 0, 42);
    await expect(next.ring).toHaveCount(1);
    await expect(iconCell(page, CURRENT).ring).toHaveCount(0);
    await expect(header).not.toHaveClass(/\bloading\b/);
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('next-track-ring.png') });

    await playPreloaded(page);
    await expect(next.ring).toHaveCount(0);
    // The header takes the receive up where it stands: 42 of 50 chunks.
    await expectTransferProgress(page, RECEIVING, 84);
    await expect.poll(() => headerPercent(page)).toBeGreaterThan(83.5);
    const fullExtent = await headerFillExtent(page);
    expect(fullExtent.width).toBeGreaterThan(0);
    expect(fullExtent.height).toBeGreaterThan(0);
    const barBox = await progressBarBox(headerProgressBar(page, RECEIVING));
    expectSameBox(barBox, fullExtent, 'the bar');
    await expect(page.locator('#play-btn')).toHaveAttribute('aria-busy', 'true');

    // The loader's turning layer (src/ui/material-elastic-spinner.ts).
    const spinner = page.locator('#play-btn .play-loading-spinner .material-elastic-turn');
    await expect(spinner).toBeVisible();
    const animation = await spinner.evaluate((element) => {
      const spin = element
        .getAnimations()
        .find(
          (entry) =>
            entry instanceof CSSAnimation && entry.animationName === 'material-elastic-spin',
        );
      if (!spin) throw new Error('Waiting spinner has no rotation animation');
      return { time: Number(spin.currentTime), playState: spin.playState };
    });
    expect(animation.playState).toBe('running');
    await expect
      .poll(() =>
        spinner.evaluate((element) => {
          const spin = element
            .getAnimations()
            .find(
              (entry) =>
                entry instanceof CSSAnimation && entry.animationName === 'material-elastic-spin',
            );
          return Number(spin?.currentTime ?? -1);
        }),
      )
      .toBeGreaterThan(animation.time + 150);
    await expect(text).toHaveText(`${RECEIVING} 84%`);

    await sendChunkRange(page, 42, 45);
    await expectTransferProgress(page, RECEIVING, 90);
    await expect.poll(() => headerPercent(page)).toBeGreaterThan(89.5);
    expect(await headerPercent(page)).toBeLessThanOrEqual(90.05);
    // A second value, the same box: still the fill's full extent.
    expect(await progressBarBox(headerProgressBar(page, RECEIVING))).toEqual(barBox);
    expectSameBox(await headerFillExtent(page), fullExtent, 'fill extent at 90');
    await expect(page.locator('#play-btn')).toHaveAttribute('aria-busy', 'true');
    await page.screenshot({ path: testInfo.outputPath('promoted-preload-90-percent.png') });

    // The compact landscape sidebar has less room. The number must still fit
    // after a rotation (and where the status wraps there: the languages below).
    await page.setViewportSize({ width: 844, height: 390 });
    await expectTransferProgress(page, RECEIVING, 90);

    await sendChunkRange(page, 45, TOTAL_CHUNKS);
    await waitForFilePlaybackReady(page);
    await expect(page.locator('#main-header')).not.toHaveClass(/\bloading\b/);
    // The bar ends with the last loader.
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await expect(page.locator('#play-btn')).toHaveAttribute('aria-busy', 'false');
  } finally {
    await cleanupContexts(pair);
  }
});

test('a selected track waits without a number, then counts from its first piece', async ({
  browser,
}) => {
  const pair: HostGuestPair = await createHostGuestContexts(browser);
  try {
    await Promise.all(
      [pair.hostPage, pair.guestPage].map((page) =>
        page.addInitScript(() => localStorage.setItem('musixquare-lang', 'en')),
      ),
    );
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    const page = pair.guestPage;
    await waitForHeaderAtRest(page);
    const send = (frame: Record<string, unknown>): Promise<void> =>
      page.evaluate(
        ({ frame, items }) => {
          const hooks = window as unknown as TestHooks;
          const set = hooks.__MUSIXQUARE_SET_STATE__;
          const hostConn = hooks.__MUSIXQUARE_GET_STATE__?.('network.hostConn');
          if (!set || !hostConn) throw new Error('Connected guest hooks unavailable');
          if (frame.type === 'file-prepare') {
            set('network.connectionType', 'local');
            set('playlist.items', items);
          }
          // The bytes of a piece are made here: only its size comes over.
          const { pieceBytes, ...message } = frame;
          if (pieceBytes) message.chunk = new Uint8Array(Number(pieceBytes));
          hooks.__MUSIXQUARE_BUS__?.emit('network:data', message, hostConn);
        },
        {
          frame: {
            queueItemId: CURRENT,
            sessionId: SESSION_ID,
            name: 'current.wav',
            mime: 'audio/wav',
            size: 4 * CHUNK_SIZE,
            total: 4,
            ...frame,
          } as Record<string, unknown>,
          items: [
            {
              queueItemId: CURRENT,
              type: 'file',
              name: 'current.wav',
              videoId: null,
              playlistId: null,
            },
          ],
        },
      );

    await send({ type: 'file-prepare' });
    const waiting = APP_DICTIONARIES.en['transfer.waiting'];
    await expect(page.locator('#header-loading-text')).toHaveText(waiting);
    // Nothing has come yet, so the bar is indeterminate while the fill stands
    // at 0. Its box is still the fill's full extent, never an empty one.
    const bar = headerProgressBar(page, waiting);
    await expect(bar).toBeAttached();
    await expect(bar).not.toHaveAttribute('aria-valuenow');
    await expect.poll(() => headerPercent(page)).toBe(0);
    expectSameBox(await progressBarBox(bar), await headerFillExtent(page), 'indeterminate');

    await send({ type: 'file-start' });
    await expectTransferProgress(page, RECEIVING, 0);
    await send({ type: 'file-chunk', chunkIndex: 0, pieceBytes: CHUNK_SIZE });
    await expectTransferProgress(page, RECEIVING, 25);
    // The ring is for a track that nobody waits for yet.
    await expect(page.locator('#playlist-ui .track-transfer-ring')).toHaveCount(0);
  } finally {
    await cleanupContexts(pair);
  }
});

// The compact sidebar holds the Turkish sentence on one line, and needs both of
// its lines for the longer ones.
for (const [language, written, side, lines] of [
  ['tr', '%84', 'left', 1],
  ['de', '84%', 'right', 2],
  ['fa', '\u200e84%', 'right', 2],
] as const) {
  test(`writes the percentage of a receive the way ${language} does`, async ({ browser }) => {
    const pair: HostGuestPair = await createHostGuestContexts(browser);
    try {
      await pair.hostPage.addInitScript(() => localStorage.setItem('musixquare-lang', 'en'));
      await pair.guestPage.addInitScript(
        (code) => localStorage.setItem('musixquare-lang', code),
        language,
      );
      await connectHostAndGuest(pair.hostPage, pair.guestPage);
      const page = pair.guestPage;
      await announcePreload(page);
      await sendChunkRange(page, 0, 42);
      await playPreloaded(page);
      const name = APP_DICTIONARIES[language]['transfer.receiving'];
      await expectTransferProgress(page, name, 84, written);
      const drawn = await page
        .locator('#header-loading-text .header-loading-text-content > [aria-hidden]')
        .evaluate((value) => {
          const text = value.firstChild as Text;
          const range = document.createRange();
          const start = (index: number): number => {
            range.setStart(text, index);
            range.setEnd(text, index + 1);
            return range.getBoundingClientRect().left;
          };
          return start(text.data.indexOf('%')) < start(text.data.indexOf('8')) ? 'left' : 'right';
        });
      expect(drawn, 'the side of the percent sign').toBe(side);

      await page.setViewportSize({ width: 844, height: 390 });
      await expect
        .poll(() =>
          page
            .locator('#header-loading-text .header-loading-text-content')
            .evaluate((node) =>
              Math.round(
                node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight),
              ),
            ),
        )
        .toBe(lines);
      await expectTransferProgress(page, name, 84, written);
    } finally {
      await cleanupContexts(pair);
    }
  });
}
