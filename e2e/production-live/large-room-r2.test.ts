import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
} from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setupGuest, setupHostAndStart } from '../helpers/setup-flow.ts';
import { waitForDeviceCount, waitForPlaylistCount } from '../helpers/wait.ts';
import { acceptLargeRoomUploadConsent } from '../helpers/production-r2-dialogs.ts';
import {
  observeProductionIceTopology,
  type CandidatePairObservation,
} from '../helpers/production-ice-observation.ts';
import {
  observeRemoteDownloads,
  waitForTrackPlaybackProgress,
  type DownloadObservation,
} from '../helpers/production-r2-observation.ts';

const GUEST_COUNT = 9;
const REMOTE_SHARE_HOST = 'share.musixquare.com';
const R2_HOST_SUFFIX = '.r2.cloudflarestorage.com';
const RTC_PROBE_KEY = '__MXQR_PRODUCTION_LIVE_RTCPCS__';
const FIXTURE_PATH = fileURLToPath(new URL('../fixtures/test-01.mp3', import.meta.url));
const FIRST_TRACK = 'r2-live-current.mp3';
const SECOND_TRACK = 'r2-live-preload.mp3';
const FIRST_TRACK_TITLE = 'r2-live-current';
const SECOND_TRACK_TITLE = 'r2-live-preload';

interface LiveRoom {
  hostContext: BrowserContext;
  hostPage: Page;
  guestContexts: BrowserContext[];
  guestPages: Page[];
  successfulR2Puts: Set<string>;
  downloads: DownloadObservation[];
}

function isSuccessful(status: number): boolean {
  return status >= 200 && status < 300;
}

async function instrumentPeerConnections(context: BrowserContext): Promise<void> {
  await context.addInitScript((key) => {
    const NativePeerConnection = window.RTCPeerConnection;
    const instances: RTCPeerConnection[] = [];
    const WrappedPeerConnection = new Proxy(NativePeerConnection, {
      construct(target, args, newTarget) {
        const connection = Reflect.construct(target, args, newTarget) as RTCPeerConnection;
        instances.push(connection);
        return connection;
      },
    });

    Object.defineProperty(window, 'RTCPeerConnection', {
      configurable: true,
      writable: true,
      value: WrappedPeerConnection,
    });
    Object.defineProperty(window, key, {
      configurable: false,
      writable: false,
      value: instances,
    });
  }, RTC_PROBE_KEY);
}

function observeHostR2(context: BrowserContext, successfulR2Puts: Set<string>): void {
  context.on('response', (response) => {
    if (response.request().method() !== 'PUT') return;
    try {
      const url = new URL(response.url());
      if (!url.hostname.endsWith(R2_HOST_SUFFIX)) return;
      console.log(`[production-live] R2 PUT ${response.status()} ${url.pathname}`);
      if (isSuccessful(response.status())) successfulR2Puts.add(url.pathname);
    } catch {
      // Ignore unrelated malformed/devtools URLs.
    }
  });
}

/** An upload that never gets its PUT answer must still name the step that failed. */
function logHostUploadFaults(page: Page): void {
  const report = (request: Request, outcome: string): void => {
    const { hostname, pathname } = new URL(request.url());
    if (hostname !== REMOTE_SHARE_HOST && !hostname.endsWith(R2_HOST_SUFFIX)) return;
    console.log(`[production-live] host ${request.method()} ${outcome} ${pathname}`);
  };
  page.on('requestfailed', (request) =>
    report(request, `failed (${request.failure()?.errorText ?? 'no reason'})`),
  );
  page.on('response', (response) => {
    if (!isSuccessful(response.status())) report(response.request(), String(response.status()));
  });
  page.on('console', (message) => {
    if (message.text().includes('[RemoteShare]')) {
      console.log(`[production-live] host console ${message.type()}: ${message.text()}`);
    }
  });
}

async function createLiveRoom(browser: Browser): Promise<LiveRoom> {
  const hostContext = await browser.newContext();
  await instrumentPeerConnections(hostContext);
  const successfulR2Puts = new Set<string>();
  observeHostR2(hostContext, successfulR2Puts);
  const hostPage = await hostContext.newPage();
  logHostUploadFaults(hostPage);

  const guestContexts: BrowserContext[] = [];
  const guestPages: Page[] = [];
  const downloads: DownloadObservation[] = [];

  for (let index = 0; index < GUEST_COUNT; index += 1) {
    const context = await browser.newContext();
    downloads.push(observeRemoteDownloads(context, REMOTE_SHARE_HOST, `guest ${index + 1}`));
    guestContexts.push(context);
    guestPages.push(await context.newPage());
  }

  return {
    hostContext,
    hostPage,
    guestContexts,
    guestPages,
    successfulR2Puts,
    downloads,
  };
}

async function closeLiveRoom(room: LiveRoom | null): Promise<void> {
  if (!room) return;
  await Promise.all(room.guestContexts.map((context) => context.close().catch(() => undefined)));
  await room.hostContext.close().catch(() => undefined);
}

async function dismissFirstRunDialogIfPresent(page: Page): Promise<void> {
  const dialog = page.locator('#dialog-overlay');
  if (!(await dialog.evaluate((element) => element.classList.contains('show')))) return;

  const text = ((await dialog.textContent()) ?? '').trim().replace(/\s+/gu, ' ');
  const secondary = page.locator('#btn-dialog-secondary');
  if (!(await secondary.isVisible())) {
    throw new Error(`Unexpected pre-existing production dialog: ${text}`);
  }
  await expect(dialog.locator('#dialog-title')).toHaveText('Experience MUSIXQUARE');
  await expect(secondary).toHaveText('Later');
  console.log(`[production-live] dismissing first-run dialog: ${text}`);
  await secondary.click();
  await expect(dialog).not.toHaveClass(/show/u, { timeout: 10_000 });
}

async function uploadProbeFiles(page: Page): Promise<void> {
  await dismissFirstRunDialogIfPresent(page);

  const bytes = await readFile(FIXTURE_PATH);
  await page.locator('#file-input').setInputFiles([
    { name: FIRST_TRACK, mimeType: 'audio/mpeg', buffer: bytes },
    { name: SECOND_TRACK, mimeType: 'audio/mpeg', buffer: bytes },
  ]);

  // The ninth confirmed-local guest must cross the product's direct-transfer
  // boundary and surface the real Cloudflare R2 consent dialog.
  await acceptLargeRoomUploadConsent(page);
}

async function waitForTrackTitle(page: Page, fragment: string, timeout = 60_000): Promise<void> {
  await page.waitForFunction(
    (expected) => {
      const element =
        document.getElementById('track-title') || document.querySelector('.track-title');
      return element?.textContent?.includes(expected) ?? false;
    },
    fragment,
    { timeout },
  );
}

async function requireNineLocalPeerConnections(
  hostPage: Page,
): Promise<CandidatePairObservation[]> {
  let latest: CandidatePairObservation[] = [];
  await expect
    .poll(
      async () => {
        latest = await hostPage.evaluate(observeProductionIceTopology, RTC_PROBE_KEY);
        return latest.filter(
          (pair) =>
            pair.connectionState === 'connected' &&
            pair.localType === 'host' &&
            pair.remoteType === 'host',
        ).length;
      },
      {
        timeout: 30_000,
        message: 'All nine production host→guest connections must settle on host/host ICE pairs.',
      },
    )
    .toBe(GUEST_COUNT)
    .catch(async (error: unknown) => {
      // Preserve the actual topology when this machine cannot establish all
      // nine local pairs. A count alone cannot distinguish missing peers from
      // connected peers using a different ICE route.
      await test.info().attach('production-live-ice-topology', {
        body: JSON.stringify(latest, null, 2),
        contentType: 'application/json',
      });
      console.error(`[production-live] topology requirement failed: ${JSON.stringify(latest)}`);
      throw error;
    });

  const connected = latest.filter((pair) => pair.connectionState === 'connected');
  expect(connected).toHaveLength(GUEST_COUNT);
  expect(connected.every((pair) => pair.localType === 'host' && pair.remoteType === 'host')).toBe(
    true,
  );
  console.log(`[production-live] topology confirmed: ${JSON.stringify(connected)}`);
  return connected;
}

test('9 local guests use R2 fanout and promote the preloaded successor without another GET', async ({
  browser,
}) => {
  let room: LiveRoom | null = null;

  try {
    room = await createLiveRoom(browser);
    const code = await setupHostAndStart(room.hostPage);

    // Join in small batches so this smoke measures the delivery boundary rather
    // than room-admission burst behavior.
    for (let start = 0; start < room.guestPages.length; start += 3) {
      await Promise.all(
        room.guestPages.slice(start, start + 3).map((page) => setupGuest(page, code)),
      );
    }

    await waitForDeviceCount(room.hostPage, GUEST_COUNT + 1, 45_000);
    const topology = await requireNineLocalPeerConnections(room.hostPage);
    test.info().annotations.push({ type: 'topology', description: JSON.stringify(topology) });

    await uploadProbeFiles(room.hostPage);
    await waitForPlaylistCount(room.hostPage, 2, 30_000);
    await Promise.all(room.guestPages.map((page) => waitForPlaylistCount(page, 2, 90_000)));
    await Promise.all(
      room.guestPages.map((page) => waitForTrackTitle(page, FIRST_TRACK_TITLE, 90_000)),
    );

    await expect
      .poll(() => room!.successfulR2Puts.size, {
        timeout: 120_000,
        message: 'The production host should upload exactly current + preload R2 objects.',
      })
      .toBe(2);

    await Promise.all(
      room.downloads.map(async (downloads, index) => {
        await expect
          .poll(
            () => ({
              completed: downloads.completed.size,
              failures: Object.fromEntries(downloads.failures),
            }),
            {
              timeout: 120_000,
              message: `Guest ${index + 1} did not complete current + preload R2 downloads.`,
            },
          )
          .toMatchObject({ completed: 2 });
      }),
    );

    const requestsBeforeNext = room.downloads.map((downloads) => downloads.requestCount);
    await room.hostPage.locator('#btn-next').click();
    await Promise.all(
      room.guestPages.map((page) => waitForTrackPlaybackProgress(page, SECOND_TRACK_TITLE)),
    );

    // Promotion must consume the resident preload rather than downloading the
    // selected successor again.
    await room.hostPage.waitForTimeout(3_000);
    expect(room.downloads.map((downloads) => downloads.requestCount)).toEqual(requestsBeforeNext);
    expect(room.successfulR2Puts.size).toBe(2);
    for (const downloads of room.downloads) expect(downloads.completed.size).toBe(2);
  } finally {
    await closeLiveRoom(room);
  }
});
