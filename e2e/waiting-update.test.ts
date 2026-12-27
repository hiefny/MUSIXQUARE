/**
 * A new service worker that waits behind the running one, in a real browser.
 *
 * One build holds one worker, so a small server in front of the preview serves
 * /service-worker.js under the build number a test chooses and passes every
 * other request on. A number above the page's own build is a newer release and
 * reaches the update dialog. A worker below it that is followed by the
 * artifact's own is a page that a network-first navigation loaded ahead of its
 * worker: alone, it lets that worker take over without a dialog.
 *
 * Every wait is for the dialog or for the generation the controller answers
 * with, because the page lets its loads settle for 1 to 6 seconds first.
 */
import { createServer, request as forwardRequest, type Server } from 'node:http';
import { expect, test, type Page } from '@playwright/test';
import { E2E_APP_HOST, E2E_APP_ORIGIN, E2E_APP_PORT } from './config.ts';

const WORKER_PATH = '/service-worker.js';
const CACHE_VERSION_LINE = /(\bconst\s+CACHE_VERSION\s*=\s*['"]v)(\d+)(['"]\s*;)/u;
/** An install fetches the app shell again, and the offer then waits for quiet loads. */
const TAKEOVER = { timeout: 30_000 };

interface WorkerServer {
  origin: string;
  /** The artifact's own build. */
  build: number;
  /** The build number the next request for the worker gets. */
  serve(build: number): void;
}

let server: Server;
let app: WorkerServer;

test.beforeEach(async () => {
  const source = await (await fetch(`${E2E_APP_ORIGIN}${WORKER_PATH}`)).text();
  const build = Number(CACHE_VERSION_LINE.exec(source)?.[2]);
  expect(build, 'the artifact names its cache epoch').toBeGreaterThan(1);
  let served = build;

  server = createServer((incoming, outgoing) => {
    if (new URL(incoming.url ?? '/', E2E_APP_ORIGIN).pathname === WORKER_PATH) {
      outgoing.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      outgoing.end(source.replace(CACHE_VERSION_LINE, `$1${served}$3`));
      return;
    }
    const forwarded = forwardRequest(
      {
        host: E2E_APP_HOST,
        port: E2E_APP_PORT,
        method: incoming.method,
        path: incoming.url,
        headers: { ...incoming.headers, host: `${E2E_APP_HOST}:${E2E_APP_PORT}` },
      },
      (answer) => {
        outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(outgoing);
      },
    );
    forwarded.on('error', () => outgoing.destroy());
    incoming.pipe(forwarded);
  });
  await new Promise<void>((resolve) => server.listen(0, E2E_APP_HOST, resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('NO_SERVER_PORT');
  app = {
    origin: `http://${E2E_APP_HOST}:${address.port}`,
    build,
    serve(next) {
      served = next;
    },
  };
});

test.afterEach(async ({ context }) => {
  await context.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

/** The build number of the worker that controls the page. */
async function controllerBuild(page: Page): Promise<number> {
  const version = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const requestId = `e2e-${Math.random()}`;
        const container = navigator.serviceWorker;
        const listen = (event: MessageEvent) => {
          const answer = event.data as { requestId?: string; cacheVersion?: string } | null;
          if (answer?.requestId !== requestId) return;
          container.removeEventListener('message', listen);
          resolve(answer.cacheVersion ?? '');
        };
        container.addEventListener('message', listen);
        container.controller?.postMessage({ type: 'MXQR_SW_GENERATION_REQUEST', requestId });
        setTimeout(() => resolve(''), 1_000);
      }),
  );
  return Number(version.slice(1));
}

/** Opens the start screen under the worker the server serves now. */
async function openControlledPage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('musixquare-lang', 'en');
    localStorage.setItem('musixquare-demo-prompt-seen-v1', '1');
    localStorage.setItem('musixquare-app-used-v1', '1');
    localStorage.setItem('musixquare-keep-open-seen-v1', '1');
  });
  await page.goto(app.origin);
  await expect(page.locator('#btn-setup-host')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), TAKEOVER)
    .toBe(true);
}

/** The server has another worker from now on, and the page finds it. */
async function release(page: Page, build: number): Promise<void> {
  app.serve(build);
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())?.update();
  });
}

function hasWaitingWorker(page: Page): Promise<boolean> {
  return page.evaluate(async () =>
    Boolean((await navigator.serviceWorker.getRegistration())?.waiting),
  );
}

async function expectUpdateDialog(page: Page): Promise<void> {
  await expect(page.locator('#dialog-overlay')).toBeVisible(TAKEOVER);
  await expect(page.locator('#dialog-title')).toHaveText('Update');
  await expect(page.locator('#btn-dialog-ok')).toHaveText('Apply');
  await expect(page.locator('#btn-dialog-secondary')).toHaveText('Later');
}

/** Marks this document, so a reload shows. */
async function markDocument(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.dataset.e2eSameDocument = '1';
  });
}

function isMarkedDocument(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.dataset.e2eSameDocument === '1');
}

test('a newer worker waits for the answer: Later keeps the page, a reload asks again, Apply changes to it', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const next = app.build + 1;
  await openControlledPage(page);
  expect(await controllerBuild(page)).toBe(app.build);
  await markDocument(page);

  await release(page, next);
  await expectUpdateDialog(page);
  await page.locator('#btn-dialog-secondary').click();
  await expect(page.locator('#dialog-overlay')).toBeHidden();
  expect(await isMarkedDocument(page)).toBe(true);
  expect(await controllerBuild(page)).toBe(app.build);
  expect(await hasWaitingWorker(page)).toBe(true);

  await page.reload();
  await expectUpdateDialog(page);
  await markDocument(page);
  const reloaded = page.waitForEvent('load');
  await page.locator('#btn-dialog-ok').click();
  await reloaded;
  await expect(page.locator('#btn-setup-host')).toBeVisible();
  await expect.poll(() => controllerBuild(page), TAKEOVER).toBe(next);
  expect(await isMarkedDocument(page)).toBe(false);
  expect(await hasWaitingWorker(page)).toBe(false);
  await expect(page.locator('#dialog-overlay')).toBeHidden();
});

test('a page alone that already runs the waiting build changes to its worker without a dialog or a reload', async ({
  page,
}) => {
  test.setTimeout(120_000);
  app.serve(app.build - 1);
  await openControlledPage(page);
  expect(await controllerBuild(page)).toBe(app.build - 1);
  await markDocument(page);

  // Nobody answers a dialog here: one that opened would keep the old worker.
  await release(page, app.build);
  await expect.poll(() => controllerBuild(page), TAKEOVER).toBe(app.build);
  await page.waitForTimeout(3_000);
  expect(await isMarkedDocument(page)).toBe(true);
  await expect(page.locator('#dialog-overlay')).toBeHidden();
});

test('with a second window open the same worker asks in one of them, and asks again after that one is reloaded', async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  app.serve(app.build - 1);
  await openControlledPage(page);
  const other = await context.newPage();
  await openControlledPage(other);

  await release(page, app.build);
  const open = (candidate: Page) => candidate.locator('#dialog-overlay').isVisible();
  await expect.poll(async () => (await open(page)) || (await open(other)), TAKEOVER).toBe(true);
  const asking = (await open(page)) ? page : other;
  const silent = asking === page ? other : page;
  await expectUpdateDialog(asking);
  expect(await controllerBuild(page)).toBe(app.build - 1);
  expect(await controllerBuild(other)).toBe(app.build - 1);

  await asking.reload();
  await expectUpdateDialog(asking);
  await expect(silent.locator('#dialog-overlay')).toBeHidden();
  expect(await controllerBuild(silent)).toBe(app.build - 1);
});
