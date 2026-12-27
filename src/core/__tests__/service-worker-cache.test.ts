import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import type { Mock } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLASSIC_RUNTIME_ASSETS,
  compileClassicRuntimeAsset,
} from '../../../scripts/classic-runtime-assets.ts';
import {
  SERVICE_WORKER_CACHE_VERSION,
  compileServiceWorkerAsset,
} from '../../../scripts/service-worker-asset.ts';
import { LANGUAGE_OPTIONS } from '../../i18n/locales.ts';

const BOOTSTRAP_ASSET = CLASSIC_RUNTIME_ASSETS.find(
  (candidate) => candidate.outputPath === 'bootstrap.js',
);
if (!BOOTSTRAP_ASSET) throw new Error('Classic bootstrap runtime is missing from the manifest.');
const BOOTSTRAP_SOURCE = (await compileClassicRuntimeAsset(process.cwd(), BOOTSTRAP_ASSET)).code;
const SERVICE_WORKER_SOURCE = (await compileServiceWorkerAsset(process.cwd())).code;
const EXECUTABLE_SERVICE_WORKER_SOURCE = SERVICE_WORKER_SOURCE;
const ACTIVE_CACHE_VERSION = SERVICE_WORKER_CACHE_VERSION;
const STATIC_REVALIDATION_TIMEOUT_MS = 5_000;
const NAVIGATION_NETWORK_TIMEOUT_MS = Number(
  /^\s*const NAVIGATION_NETWORK_TIMEOUT_MS = ([\de_+.]+);$/mu
    .exec(SERVICE_WORKER_SOURCE)?.[1]
    ?.replaceAll('_', ''),
);
const NAVIGATION_STATE_CLIENT_LOOKUP_TIMEOUT_MS = Number(
  /^\s*const NAVIGATION_STATE_CLIENT_LOOKUP_TIMEOUT_MS = ([\de_+.]+);$/mu
    .exec(SERVICE_WORKER_SOURCE)?.[1]
    ?.replaceAll('_', ''),
);
if (!Number.isFinite(NAVIGATION_NETWORK_TIMEOUT_MS)) {
  throw new Error('Unable to resolve the service worker navigation timeout');
}
if (!Number.isFinite(NAVIGATION_STATE_CLIENT_LOOKUP_TIMEOUT_MS)) {
  throw new Error('Unable to resolve the service worker navigation-client lookup timeout');
}
const APP_SHELL_SOURCE = /\bconst\s+APP_SHELL\s*=\s*\[([\s\S]*?)\]\s*;/u.exec(
  SERVICE_WORKER_SOURCE,
)?.[1];
if (!APP_SHELL_SOURCE) {
  throw new Error('Unable to resolve the service worker app shell');
}
// The compiler writes a closing script tag inside a string as <\/script>.
const OFFLINE_PAGE = /\bconst OFFLINE_PAGE = `([\s\S]*?)`;/u
  .exec(SERVICE_WORKER_SOURCE)?.[1]
  ?.replaceAll('<\\/', '</');
if (!OFFLINE_PAGE) throw new Error('Unable to resolve the page without internet');
const RETIRED_CACHE_VERSION = 'v194';
// Same-origin documents that are not the installed app: the App Worker serves
// each as its own page, so the service worker must never answer with the room
// App UI for them. `/faq` and `/zz/` look like a language entry but are not one.
const PUBLIC_DOCUMENT_PATHS = [
  '/about',
  '/ko/about',
  '/designsystem',
  '/designsystem/',
  '/admin',
  '/history',
  '/blog',
  '/privacy',
  '/terms',
  '/faq',
  '/developers',
  '/status',
  '/events/asamo/0/',
  '/404.html',
  '/zz/',
  // A legacy language alias: the App Worker redirects it to /nb/, so it is not an app entry.
  '/no/',
] as const;

type FetchListener = (event: {
  request: Request;
  clientId?: string;
  resultingClientId?: string;
  respondWith: (response: Promise<Response>) => void;
  waitUntil: (work: Promise<unknown>) => void;
}) => void;

type ExtendableListener = (event: { waitUntil: (work: Promise<unknown>) => void }) => void;

type MessageListener = (event: {
  data: Record<string, unknown>;
  source?: { id: string; postMessage: ReturnType<typeof vi.fn> };
  waitUntil: (work: Promise<unknown>) => void;
}) => void;

type CacheMatchMock = Mock<
  (request: Request, options?: { cacheName?: string }) => Promise<Response | undefined>
>;
type FetchMock = Mock<(request: Request, init?: RequestInit) => Promise<Response>>;
type TestClient = { id: string; postMessage: ReturnType<typeof vi.fn> };
type ClientsGetMock = Mock<(clientId: string) => Promise<TestClient | undefined>>;

describe('service worker cache policy', () => {
  let fetchListener: FetchListener;
  let installListener: ExtendableListener;
  let activateListener: ExtendableListener;
  let messageListener: MessageListener;
  let cachePut: Mock<(request: Request, response: Response) => Promise<void>>;
  let cacheAddAll: ReturnType<typeof vi.fn>;
  let cacheEntryKeys: ReturnType<typeof vi.fn>;
  let cacheEntryDelete: ReturnType<typeof vi.fn>;
  let cacheOpen: ReturnType<typeof vi.fn>;
  let cacheMatch: CacheMatchMock;
  let cacheKeys: ReturnType<typeof vi.fn>;
  let cacheDelete: ReturnType<typeof vi.fn>;
  let fetchMock: FetchMock;
  let clientsClaim: ReturnType<typeof vi.fn>;
  let clientsGet: ClientsGetMock;
  let skipWaiting: ReturnType<typeof vi.fn>;
  let windowClients: TestClient[];
  let clientsMatchAll: Mock<(options?: ClientQueryOptions) => Promise<TestClient[]>>;

  it('precaches both stable first-paint scripts with the navigation shell', () => {
    expect(APP_SHELL_SOURCE).toContain('./fouc-cleanup.js');
    expect(APP_SHELL_SOURCE).toContain('./noscript.css');
    expect(APP_SHELL_SOURCE).toContain('./wordmark-anim.js');
  });

  it('ships the original small-use YouTube SVGs in the offline shell', () => {
    // SHA-256 of the unedited Data API downloads in THIRD-PARTY-NOTICES.md.
    const icons = {
      'grey-12': 'effa5332755971369e3adec8ecc5bf9d9ab6ff569072ff4ceb27a6c574837acf',
      'grey-14': '8769918722dde81e90757f9448c04677a58f7a1cd3e8e98e2a0bc559f1a1bb28',
      'white-12': '62313cb5a5a49420ea9c8b6ea81d6578aae24a5e56d143bcd5b138eecd29156e',
      'red-14': '0c24699f741d6529c1c58f58f9debe22103f5e1753ab9d60de853ea02313f08d',
      'red-16': 'da91b97b0361485d070835f269e126024308499850f9f5fc6fa233fcef3ed1df',
      'white-14': '74f89d55c0738954f955debcf0d7f0cd7e151b3afd0a9a0d40d9d6d5bde9e5ae',
    };
    for (const [name, digest] of Object.entries(icons)) {
      const path = '/icons/youtube/' + name + '.svg';
      expect(APP_SHELL_SOURCE).toContain('.' + path);
      expect(
        createHash('sha256')
          .update(readFileSync('public' + path))
          .digest('hex'),
      ).toBe(digest);
    }
  });

  it('precaches the queryless account-completion document and its stable assets', () => {
    expect(APP_SHELL_SOURCE).toContain('./account-complete.html');
    expect(APP_SHELL_SOURCE).toContain('./account-complete.js');
    expect(APP_SHELL_SOURCE).toContain('./notice-window.css');
    expect(APP_SHELL_SOURCE).toContain('./events/theme.js');
  });

  it('precaches everything the page without internet links', () => {
    const { document } = new JSDOM(OFFLINE_PAGE).window;
    const files = [...document.querySelectorAll('script, link')].map(
      (element) => element.getAttribute('src') ?? element.getAttribute('href') ?? '',
    );
    expect(files).toEqual(['/events/theme.js', '/notice-window.css', '/notice-page.js']);
    for (const file of files) expect(APP_SHELL_SOURCE, file).toContain(`".${file}"`);
  });

  it('precaches no font sheet or font file at install', () => {
    expect(APP_SHELL_SOURCE).not.toContain('PretendardVariable.woff2');
    expect(APP_SHELL_SOURCE).not.toMatch(/woff2|font-(?:inter|noto)|noto-/u);
    // The public pages' sheets are never installed. The sign-in completion
    // page, which is installed, links none: its script adds them once its
    // completion message is out, the stable-static path caches them after
    // the first fetch, and without them the page shows the device's fonts.
    expect(APP_SHELL_SOURCE).not.toMatch(/web-fonts\//u);
  });

  it('keeps no font group of its own: fonts take the ordinary asset paths', () => {
    for (const retired of [
      'OPTIONAL_PRIMARY_FONT_ASSETS',
      'OPTIONAL_CACHE',
      'OPTIONAL_ASSET_GROUP_TIMEOUT_MS',
      '.mxqr-optional-ready',
      'stageOptionalPrimaryFontAssets',
      'primary-font',
      'Pretendard',
    ]) {
      expect(SERVICE_WORKER_SOURCE, retired).not.toContain(retired);
    }
    // Old musixquare-optional-vN caches stay owned names, so the normal
    // retirement deletes them.
    expect(SERVICE_WORKER_SOURCE).toContain('(?:static|runtime|optional)');
  });

  it('does not download the screensaver document or renderer during installation', () => {
    expect(APP_SHELL_SOURCE).not.toContain('screensaver');
  });

  it('spreads the build-injected app entry closure into the install shell', () => {
    expect(SERVICE_WORKER_SOURCE).toContain('const BUILD_ENTRY_ASSETS = [');
    expect(APP_SHELL_SOURCE).toContain('...BUILD_ENTRY_ASSETS');
  });

  it('probes cached-navigation state in the early bootstrap before the app module runs', () => {
    expect(BOOTSTRAP_SOURCE).toContain('MXQR_CACHE_STATUS_REQUEST');
    expect(BOOTSTRAP_SOURCE).toContain('data-mxqr-navigation-source');
    expect(BOOTSTRAP_SOURCE).toContain('MXQR_CACHE_STATUS_PROBE');
  });

  beforeEach(async () => {
    const listeners = new Map<string, (event: never) => void>();
    cachePut = vi.fn(async () => undefined);
    cacheAddAll = vi.fn(async () => undefined);
    cacheEntryKeys = vi.fn(async () => []);
    cacheEntryDelete = vi.fn(async () => true);
    cacheOpen = vi.fn(async () => ({
      addAll: cacheAddAll,
      put: cachePut,
      keys: cacheEntryKeys,
      delete: cacheEntryDelete,
    }));
    cacheMatch = vi.fn(async () => undefined);
    cacheKeys = vi.fn(async () => []);
    cacheDelete = vi.fn(async () => true);
    fetchMock = vi.fn<(request: Request, init?: RequestInit) => Promise<Response>>();
    clientsClaim = vi.fn(async () => undefined);
    clientsGet = vi.fn(async (clientId: string) =>
      windowClients.find((client) => client.id === clientId),
    );
    skipWaiting = vi.fn(async () => undefined);
    windowClients = [];
    clientsMatchAll = vi.fn(async (_options?: ClientQueryOptions) => windowClients);

    const self = {
      location: {
        href: 'https://musixquare.com/service-worker.js',
        origin: 'https://musixquare.com',
      },
      addEventListener: (type: string, listener: (event: never) => void) => {
        listeners.set(type, listener);
      },
      skipWaiting,
      registration: {},
      clients: {
        claim: clientsClaim,
        get: clientsGet,
        matchAll: clientsMatchAll,
      },
    };
    const caches = {
      open: cacheOpen,
      match: cacheMatch,
      keys: cacheKeys,
      delete: cacheDelete,
    };
    vm.runInNewContext(EXECUTABLE_SERVICE_WORKER_SOURCE, {
      self,
      caches,
      fetch: fetchMock,
      AbortController,
      setTimeout: (callback: (...args: unknown[]) => void, delay?: number) =>
        setTimeout(callback, delay),
      clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
      URL,
      Request,
      Response,
      Headers,
      console,
    });
    fetchListener = listeners.get('fetch') as FetchListener;
    installListener = listeners.get('install') as ExtendableListener;
    activateListener = listeners.get('activate') as ExtendableListener;
    messageListener = listeners.get('message') as MessageListener;
  });

  async function dispatch(
    request: Request,
    client: { clientId?: string; resultingClientId?: string } = {},
  ): Promise<Response> {
    const { response, work } = await dispatchWithWork(request, client);
    await Promise.all(work);
    return response;
  }

  async function dispatchWithWork(
    request: Request,
    client: { clientId?: string; resultingClientId?: string } = {},
  ): Promise<{
    response: Response;
    work: Array<Promise<unknown>>;
    waitUntilWasSynchronous: boolean;
  }> {
    let responsePromise: Promise<Response> | undefined;
    const work: Array<Promise<unknown>> = [];
    let listenerReturned = false;
    let waitUntilWasSynchronous = true;
    fetchListener({
      request,
      ...client,
      respondWith: (response) => {
        responsePromise = response;
      },
      waitUntil: (promise) => {
        if (listenerReturned) waitUntilWasSynchronous = false;
        work.push(promise);
      },
    });
    listenerReturned = true;
    expect(responsePromise).toBeDefined();
    return { response: await responsePromise!, work, waitUntilWasSynchronous };
  }

  function expectIgnored(request: Request): void {
    const respondWith = vi.fn();
    fetchListener({ request, respondWith, waitUntil: vi.fn() });
    expect(respondWith).not.toHaveBeenCalled();
  }

  async function dispatchExtendable(listener: ExtendableListener): Promise<void> {
    const work: Array<Promise<unknown>> = [];
    listener({ waitUntil: (promise) => work.push(promise) });
    await Promise.all(work);
  }

  async function dispatchMessage(
    client: { id: string; postMessage: ReturnType<typeof vi.fn> },
    data: Record<string, unknown>,
  ): Promise<void> {
    const work: Array<Promise<unknown>> = [];
    messageListener({ data, source: client, waitUntil: (promise) => work.push(promise) });
    await Promise.all(work);
  }

  it('installs only the core shell, with no font group staged', async () => {
    fetchMock.mockResolvedValue(new Response('unexpected', { status: 200 }));

    await dispatchExtendable(installListener);

    expect(cacheAddAll).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cachePut).not.toHaveBeenCalled();
    expect(cacheOpen.mock.calls).toEqual([[`musixquare-static-${ACTIVE_CACHE_VERSION}`]]);
  });

  it('does not activate a partial core shell', async () => {
    cacheAddAll.mockRejectedValueOnce(new Error('missing core asset'));

    fetchMock.mockResolvedValue(new Response('stored', { status: 200 }));

    await expect(dispatchExtendable(installListener)).rejects.toThrow('missing core asset');

    // It only looks into the browser's own cache for a stored 404: no download.
    expect(fetchMock.mock.calls.every(([, init]) => init?.cache === 'only-if-cached')).toBe(true);
    expect(cacheAddAll).toHaveBeenCalledOnce();
    expect(cachePut).not.toHaveBeenCalled();
  });

  it('installs after a deploy whose first answer for a file was a stored 404', async () => {
    // The browser's own cache keeps that 404 for a year (the asset rule's
    // lifetime), so without a load past it every later install fails too.
    const missing = './icons/youtube/grey-12.svg';
    const reloaded: unknown[] = [];
    fetchMock.mockImplementation(async (asset, init) => {
      if (init?.cache === 'reload') {
        reloaded.push(asset);
        return new Response('file', { status: 200 });
      }
      expect(init).toEqual({ cache: 'only-if-cached', mode: 'same-origin' });
      if (String(asset) === missing) return new Response('not found', { status: 404 });
      if (String(asset) === './noscript.css') throw new TypeError('not in the cache');
      return new Response('stored', { status: 200 });
    });
    cacheAddAll.mockRejectedValueOnce(new TypeError('Request failed'));

    await dispatchExtendable(installListener);

    expect(reloaded).toEqual([missing]);
    expect(cacheAddAll).toHaveBeenCalledTimes(2);
    expect(cacheAddAll.mock.calls[1]).toEqual(cacheAddAll.mock.calls[0]);
  });

  it('returns but never caches a failed navigation response', async () => {
    fetchMock.mockResolvedValue(new Response('upstream failure', { status: 503 }));

    const response = await dispatch(
      new Request('https://musixquare.com/session', { headers: { accept: 'text/html' } }),
    );

    expect(response.status).toBe(503);
    expect(cachePut).not.toHaveBeenCalled();
  });

  it('keeps an approved skipWaiting activation alive through the message event', async () => {
    let finishActivation: (() => void) | undefined;
    const activation = new Promise<void>((resolve) => {
      finishActivation = resolve;
    });
    skipWaiting.mockReturnValueOnce(activation);
    const work: Array<Promise<unknown>> = [];

    messageListener({
      data: { type: 'SKIP_WAITING' },
      waitUntil: (promise) => work.push(promise),
    });

    expect(skipWaiting).toHaveBeenCalledOnce();
    expect(work).toEqual([activation]);

    finishActivation?.();
    await Promise.all(work);
  });

  it('reports its exact cache generation to a controlled client', async () => {
    const client = { id: 'generation-client', postMessage: vi.fn() };

    await dispatchMessage(client, {
      type: 'MXQR_SW_GENERATION_REQUEST',
      requestId: 'request-1',
    });

    expect(client.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_SW_GENERATION_RESPONSE',
      requestId: 'request-1',
      cacheVersion: ACTIVE_CACHE_VERSION,
    });
  });

  it('W1 tells the asking page how many other windows of the origin it sees, uncontrolled ones included, and activates nothing (App 9.0.854)', async () => {
    const asker = { id: 'asking-page', postMessage: vi.fn() };
    windowClients = [
      asker,
      { id: 'other-tab', postMessage: vi.fn() },
      { id: 'uncontrolled-tab', postMessage: vi.fn() },
    ];

    await dispatchMessage(asker, { type: 'MXQR_SW_WINDOWS_REQUEST', requestId: 'request-1' });

    expect(clientsMatchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
    expect(asker.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_SW_WINDOWS_RESPONSE',
      requestId: 'request-1',
      otherWindows: 2,
    });
    expect(skipWaiting).not.toHaveBeenCalled();
    expect(clientsClaim).not.toHaveBeenCalled();
  });

  it('W2 answers 0 when the asking page is the only window, and that answer by itself activates and claims nothing: the page sends SKIP_WAITING once its loads are quiet and it asked again', async () => {
    const asker = { id: 'asking-page', postMessage: vi.fn() };
    windowClients = [asker];

    await dispatchMessage(asker, { type: 'MXQR_SW_WINDOWS_REQUEST', requestId: 'request-2' });

    expect(asker.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_SW_WINDOWS_RESPONSE',
      requestId: 'request-2',
      otherWindows: 0,
    });
    expect(skipWaiting).not.toHaveBeenCalled();
    expect(clientsClaim).not.toHaveBeenCalled();
  });

  it('W3 answers null when it cannot tell: the asking page is not among the windows it sees, or the window list fails', async () => {
    const asker = { id: 'asking-page', postMessage: vi.fn() };
    windowClients = [{ id: 'other-tab', postMessage: vi.fn() }];
    await dispatchMessage(asker, { type: 'MXQR_SW_WINDOWS_REQUEST', requestId: 'request-3' });
    clientsMatchAll.mockRejectedValueOnce(new Error('clients unavailable'));
    await dispatchMessage(asker, { type: 'MXQR_SW_WINDOWS_REQUEST', requestId: 'request-4' });

    expect(asker.postMessage.mock.calls).toEqual([
      [{ type: 'MXQR_SW_WINDOWS_RESPONSE', requestId: 'request-3', otherWindows: null }],
      [{ type: 'MXQR_SW_WINDOWS_RESPONSE', requestId: 'request-4', otherWindows: null }],
    ]);
    expect(skipWaiting).not.toHaveBeenCalled();
    expect(clientsClaim).not.toHaveBeenCalled();
  });

  it('W4 ignores a windows question without a usable request id [added: App 9.0.854, passes before and after]', async () => {
    const asker = { id: 'asking-page', postMessage: vi.fn() };
    windowClients = [asker];

    await dispatchMessage(asker, { type: 'MXQR_SW_WINDOWS_REQUEST' });
    await dispatchMessage(asker, { type: 'MXQR_SW_WINDOWS_REQUEST', requestId: 'x'.repeat(129) });

    expect(asker.postMessage).not.toHaveBeenCalled();
    expect(clientsMatchAll).not.toHaveBeenCalled();
  });

  it('caches a successful navigation in the runtime cache', async () => {
    fetchMock.mockResolvedValue(new Response('<!doctype html>', { status: 200 }));

    await dispatch(
      new Request('https://musixquare.com/session', { headers: { accept: 'text/html' } }),
    );

    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-runtime-${ACTIVE_CACHE_VERSION}`);
    expect(cachePut).toHaveBeenCalledOnce();
  });

  it.each(['no-store', 'public, NO-STORE, max-age=0'])(
    'returns but never persists a navigation forbidden by Cache-Control: %s',
    async (cacheControl) => {
      const request = new Request('https://musixquare.com/admin', {
        headers: { accept: 'text/html' },
      });
      fetchMock.mockResolvedValueOnce(
        new Response('<!doctype html><title>Admin</title>', {
          status: 200,
          headers: { 'Cache-Control': cacheControl },
        }),
      );

      const online = await dispatch(request);

      expect(online.status).toBe(200);
      expect(await online.text()).toContain('Admin');
      expect(cacheOpen).toHaveBeenCalledWith(`musixquare-runtime-${ACTIVE_CACHE_VERSION}`);
      expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
      expect(cachePut).not.toHaveBeenCalled();

      fetchMock.mockRejectedValueOnce(new Error('offline'));
      const offline = await dispatch(request);
      expect(offline.status).toBe(503);
    },
  );

  it('preserves the install-owned index shell while purging no-store runtime variants', async () => {
    const request = new Request('https://musixquare.com/index.html', {
      headers: { accept: 'text/html' },
    });
    cacheKeys.mockResolvedValue([
      `musixquare-static-${ACTIVE_CACHE_VERSION}`,
      `musixquare-runtime-${ACTIVE_CACHE_VERSION}`,
      'unrelated-product-cache-v1',
    ]);
    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const url =
          typeof candidate === 'string'
            ? new URL(candidate, 'https://musixquare.com/service-worker.js').href
            : candidate.url;
        return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          url === request.url
          ? new Response('installed public app shell', { status: 200 })
          : undefined;
      },
    );
    fetchMock.mockResolvedValueOnce(
      new Response('fresh public app shell', {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }),
    );

    const online = await dispatch(request);
    expect(await online.text()).toBe('fresh public app shell');
    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-runtime-${ACTIVE_CACHE_VERSION}`);
    expect(cacheOpen).not.toHaveBeenCalledWith(`musixquare-static-${ACTIVE_CACHE_VERSION}`);
    expect(cacheOpen).not.toHaveBeenCalledWith('unrelated-product-cache-v1');

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch(request);
    expect(await offline.text()).toBe('installed public app shell');
  });

  it.each([
    'https://musixquare.com/account-complete.html?accountClient=tab-12345678',
    'https://musixquare.com/?accountAuth=error',
    'https://musixquare.com/?state=oauth-correlation&code=one-time-code',
    'https://musixquare.com/session?access_token=account-secret',
  ])('returns but never caches a navigation with sensitive query state: %s', async (url) => {
    fetchMock.mockResolvedValue(new Response('<!doctype html>', { status: 200 }));

    const response = await dispatch(new Request(url, { headers: { accept: 'text/html' } }));

    expect(response.status).toBe(200);
    expect(cacheOpen).not.toHaveBeenCalled();
    expect(cachePut).not.toHaveBeenCalled();
  });

  it('uses the queryless completion document for an offline account callback', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    cacheMatch.mockImplementation(
      async (request: RequestInfo, options?: { cacheName?: string }) => {
        const requestUrl = typeof request === 'string' ? request : request.url;
        return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          requestUrl.endsWith('account-complete.html')
          ? new Response('canonical completion fallback', { status: 200 })
          : undefined;
      },
    );

    const response = await dispatch(
      new Request('https://musixquare.com/account-complete.html?accountClient=tab-12345678', {
        headers: { accept: 'text/html' },
      }),
    );

    expect(await response.text()).toBe('canonical completion fallback');
    expect(cacheMatch).toHaveBeenCalledOnce();
    expect(cacheMatch).toHaveBeenCalledWith('./account-complete.html', {
      cacheName: `musixquare-static-${ACTIVE_CACHE_VERSION}`,
    });
    expect(cachePut).not.toHaveBeenCalled();
  });

  it('uses the canonical SPA shell for another offline authentication navigation', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    cacheMatch.mockImplementation(
      async (request: RequestInfo, options?: { cacheName?: string }) => {
        const requestUrl = typeof request === 'string' ? request : request.url;
        return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          requestUrl.endsWith('index.html')
          ? new Response('canonical authentication fallback', { status: 200 })
          : undefined;
      },
    );

    const response = await dispatch(
      new Request('https://musixquare.com/?accountAuth=error', {
        headers: { accept: 'text/html' },
      }),
    );

    expect(await response.text()).toBe('canonical authentication fallback');
    expect(cacheMatch).toHaveBeenCalledOnce();
    expect(cacheMatch).toHaveBeenCalledWith('./index.html', {
      cacheName: `musixquare-static-${ACTIVE_CACHE_VERSION}`,
    });
    expect(cachePut).not.toHaveBeenCalled();
  });

  it('keeps a navigation cache write alive without delaying the response', async () => {
    let finishCacheWrite: (() => void) | undefined;
    cachePut.mockReturnValue(
      new Promise<void>((resolve) => {
        finishCacheWrite = resolve;
      }),
    );
    fetchMock.mockResolvedValue(new Response('<!doctype html>', { status: 200 }));

    const { response, work, waitUntilWasSynchronous } = await dispatchWithWork(
      new Request('https://musixquare.com/session', { headers: { accept: 'text/html' } }),
    );

    expect(response.status).toBe(200);
    expect(waitUntilWasSynchronous).toBe(true);
    expect(work).toHaveLength(1);
    // The worker writes its own bounded copy, which it reads after the headers.
    await vi.waitFor(() => expect(cachePut).toHaveBeenCalledOnce());

    let completed = false;
    const completion = Promise.all(work).then(() => {
      completed = true;
    });
    await Promise.resolve();
    expect(completed).toBe(false);

    finishCacheWrite?.();
    await completion;
    expect(completed).toBe(true);
  });

  it('clones a navigation response before an asynchronous cache open', async () => {
    let finishCacheOpen: ((cache: { put: typeof cachePut }) => void) | undefined;
    cacheOpen.mockReturnValue(
      new Promise((resolve) => {
        finishCacheOpen = resolve;
      }),
    );
    fetchMock.mockResolvedValue(new Response('<!doctype html>', { status: 200 }));

    const { response, work } = await dispatchWithWork(
      new Request('https://musixquare.com/session', { headers: { accept: 'text/html' } }),
    );
    expect(await response.text()).toBe('<!doctype html>');

    finishCacheOpen?.({ put: cachePut });
    await Promise.all(work);
    expect(cachePut).toHaveBeenCalledOnce();
  });

  it.each([
    'https://musixquare.com/bootstrap.js',
    'https://musixquare.com/assets/main-ABC12345.js',
    'https://musixquare.com/web-fonts/first.css',
  ])('uses the online response when active CacheStorage reads fail for %s', async (url) => {
    const denied = new DOMException('CacheStorage access denied', 'SecurityError');
    cacheMatch.mockRejectedValue(denied);
    cacheOpen.mockRejectedValue(denied);
    fetchMock.mockResolvedValue(new Response('online asset', { status: 200 }));
    const request = new Request(url);

    const response = await dispatch(request);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('online asset');
    // A miss is the page's own load on both asset paths, with no deadline signal.
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(request);
  });

  it.each([
    'https://musixquare.com/bootstrap.js',
    'https://musixquare.com/assets/main-ABC12345.js',
    'https://musixquare.com/web-fonts/first.css',
  ])('returns the offline response when CacheStorage and the network fail for %s', async (url) => {
    const denied = new DOMException('CacheStorage access denied', 'SecurityError');
    cacheMatch.mockRejectedValue(denied);
    cacheKeys.mockRejectedValue(denied);
    cacheOpen.mockRejectedValue(denied);
    fetchMock.mockRejectedValue(new TypeError('Network unavailable'));
    const request = new Request(url);

    const response = await dispatch(request);

    expect(response.status).toBe(503);
    expect(await response.text()).toBe('Offline');
    // A miss is the page's own load on both asset paths, with no deadline signal.
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(request);
  });

  it('uses the static cache for same-origin assets', async () => {
    fetchMock.mockResolvedValue(new Response('asset', { status: 200 }));

    await dispatch(new Request('https://musixquare.com/assets/app.js'));

    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-static-${ACTIVE_CACHE_VERSION}`);
    expect(cachePut).toHaveBeenCalledOnce();
  });

  it('does not intercept an extensionless same-origin no-store request for CacheStorage', () => {
    const request = new Request('https://musixquare.com/runtime-config', {
      cache: 'no-store',
    });
    cacheMatch.mockResolvedValue(new Response('stale cached configuration', { status: 200 }));
    fetchMock.mockResolvedValue(new Response('fresh network configuration', { status: 200 }));

    expectIgnored(request);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(cacheMatch).not.toHaveBeenCalled();
    expect(cacheOpen).not.toHaveBeenCalled();
    expect(cachePut).not.toHaveBeenCalled();
  });

  it('returns but never persists a no-store stable asset', async () => {
    const request = new Request('https://musixquare.com/admin.js?v=release');
    fetchMock.mockResolvedValueOnce(
      new Response('window.__ADMIN__ = true;', {
        status: 200,
        headers: { 'Cache-Control': 'max-age=0, No-Store, must-revalidate' },
      }),
    );

    const online = await dispatch(request);

    expect(online.status).toBe(200);
    expect(await online.text()).toContain('__ADMIN__');
    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-static-${ACTIVE_CACHE_VERSION}`);
    expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
    expect(cachePut).not.toHaveBeenCalled();

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch(request);
    expect(offline.status).toBe(503);
  });

  it('does not let an older delayed cache put resurrect after a newer no-store response', async () => {
    const request = new Request('https://musixquare.com/runtime-config');
    let cachedBody: string | null = null;
    let finishOlderPut: (() => void) | undefined;

    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const url = typeof candidate === 'string' ? candidate : candidate.url;
        return cachedBody !== null &&
          url === request.url &&
          (options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` ||
            options?.cacheName === `musixquare-runtime-${ACTIVE_CACHE_VERSION}`)
          ? new Response(cachedBody, { status: 200 })
          : undefined;
      },
    );
    const delayedOlderPut = new Promise<void>((resolve) => {
      finishOlderPut = () => {
        cachedBody = 'older cacheable configuration';
        resolve();
      };
    });
    cachePut.mockReturnValue(delayedOlderPut);
    cacheEntryDelete.mockImplementation(() => {
      cachedBody = null;
      return true;
    });
    fetchMock
      .mockResolvedValueOnce(new Response('older cacheable configuration', { status: 200 }))
      .mockResolvedValueOnce(
        new Response('newer private configuration', {
          status: 200,
          headers: { 'Cache-Control': 'no-store' },
        }),
      );

    const older = await dispatchWithWork(request);
    expect(await older.response.text()).toBe('older cacheable configuration');
    await vi.waitFor(() => expect(cachePut).toHaveBeenCalledOnce());
    expect(finishOlderPut).toBeTypeOf('function');

    const newer = await dispatchWithWork(request);
    expect(await newer.response.text()).toBe('newer private configuration');

    // Let both fetch-event lifetimes settle only after the newer revocation has
    // raced the already-started older write. The final state must follow the
    // newer response regardless of whether the worker serializes or invalidates
    // the in-flight write.
    finishOlderPut?.();
    await Promise.all([...older.work, ...newer.work]);

    expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch(request);
    expect(offline.status).toBe(503);
    expect(await offline.text()).toBe('Offline');
  });

  it('does not cache an older response that arrives after a newer no-store invalidation', async () => {
    const request = new Request('https://musixquare.com/runtime-config');
    let resolveOlderNetwork: ((response: Response) => void) | undefined;
    const olderNetwork = new Promise<Response>((resolve) => {
      resolveOlderNetwork = resolve;
    });
    fetchMock.mockReturnValueOnce(olderNetwork).mockResolvedValueOnce(
      new Response('newer private configuration', {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }),
    );

    let olderResponse: Promise<Response> | undefined;
    const olderWork: Array<Promise<unknown>> = [];
    fetchListener({
      request,
      respondWith: (response) => {
        olderResponse = response;
      },
      waitUntil: (work) => olderWork.push(work),
    });
    expect(olderResponse).toBeDefined();
    // The network starts once the active-cache lookup has missed.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    const newer = await dispatchWithWork(request);
    expect(await newer.response.text()).toBe('newer private configuration');
    await Promise.all(newer.work);

    expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
    expect(cachePut).not.toHaveBeenCalled();

    resolveOlderNetwork?.(new Response('older cacheable configuration', { status: 200 }));
    expect(await olderResponse!.then((response) => response.text())).toBe(
      'older cacheable configuration',
    );
    await Promise.all(olderWork);

    expect(cachePut).not.toHaveBeenCalled();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch(request);
    expect(offline.status).toBe(503);
    expect(await offline.text()).toBe('Offline');
  });

  it.each([false, true])(
    'keeps the newest successful stable-asset cache when responses finish out of order (new put fails: %s)',
    async (newPutFails) => {
      const request = new Request('https://musixquare.com/editorial-base.css');
      let cachedBody: string | null = null;
      let resolveOlderNetwork: (response: Response) => void = () => {};
      const olderNetwork = new Promise<Response>((resolve) => {
        resolveOlderNetwork = resolve;
      });
      cacheMatch.mockImplementation(async (candidate) =>
        candidate.url === request.url && cachedBody !== null ? new Response(cachedBody) : undefined,
      );
      cachePut.mockImplementation(async (_request: Request, response: Response) => {
        const body = await response.text();
        if (newPutFails && body === 'new stylesheet') throw new Error('quota exceeded');
        cachedBody = body;
      });
      fetchMock
        .mockReturnValueOnce(olderNetwork)
        .mockResolvedValueOnce(new Response('new stylesheet'));

      const olderPending = dispatchWithWork(request);
      const newer = await dispatchWithWork(request);
      expect(await newer.response.text()).toBe('new stylesheet');
      await Promise.all(newer.work);
      expect(cachedBody).toBe(newPutFails ? null : 'new stylesheet');

      resolveOlderNetwork(new Response('old stylesheet'));
      const older = await olderPending;
      expect(await older.response.text()).toBe('old stylesheet');
      await Promise.all(older.work);

      fetchMock.mockRejectedValueOnce(new Error('offline'));
      const offline = await dispatch(request);
      expect(await offline.text()).toBe(newPutFails ? 'old stylesheet' : 'new stylesheet');
    },
  );

  it('does not let an older delayed no-store response delete a newer cached response', async () => {
    const request = new Request('https://musixquare.com/runtime-config');
    let cachedBody: string | null = null;
    let resolveOlderNetwork: ((response: Response) => void) | undefined;
    const olderNetwork = new Promise<Response>((resolve) => {
      resolveOlderNetwork = resolve;
    });

    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const url = typeof candidate === 'string' ? candidate : candidate.url;
        return cachedBody !== null &&
          url === request.url &&
          (options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` ||
            options?.cacheName === `musixquare-runtime-${ACTIVE_CACHE_VERSION}`)
          ? new Response(cachedBody, { status: 200 })
          : undefined;
      },
    );
    cachePut.mockImplementation(async () => {
      cachedBody = 'newer cacheable configuration';
    });
    cacheEntryDelete.mockImplementation(() => {
      cachedBody = null;
      return true;
    });
    fetchMock
      .mockReturnValueOnce(olderNetwork)
      .mockResolvedValueOnce(new Response('newer cacheable configuration', { status: 200 }));

    let olderResponse: Promise<Response> | undefined;
    const olderWork: Array<Promise<unknown>> = [];
    fetchListener({
      request,
      respondWith: (response) => {
        olderResponse = response;
      },
      waitUntil: (work) => olderWork.push(work),
    });
    expect(olderResponse).toBeDefined();
    // The network starts once the active-cache lookup has missed.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    const newer = await dispatchWithWork(request);
    expect(await newer.response.text()).toBe('newer cacheable configuration');
    await Promise.all(newer.work);
    expect(cachedBody).toBe('newer cacheable configuration');

    resolveOlderNetwork?.(
      new Response('older private configuration', {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }),
    );
    expect(await olderResponse!.then((response) => response.text())).toBe(
      'older private configuration',
    );
    await Promise.all(olderWork);

    expect(cacheEntryDelete).not.toHaveBeenCalled();
    expect(cachedBody).toBe('newer cacheable configuration');

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch(request);
    expect(offline.status).toBe(200);
    expect(await offline.text()).toBe('newer cacheable configuration');
  });

  it('keeps an older no-store revocation authoritative when the newer cache put fails', async () => {
    const request = new Request('https://musixquare.com/runtime-config');
    let cachedBody: string | null = 'stale cached configuration';
    let resolveOlderNetwork: ((response: Response) => void) | undefined;
    const olderNetwork = new Promise<Response>((resolve) => {
      resolveOlderNetwork = resolve;
    });

    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const url = typeof candidate === 'string' ? candidate : candidate.url;
        return cachedBody !== null &&
          url === request.url &&
          (options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` ||
            options?.cacheName === `musixquare-runtime-${ACTIVE_CACHE_VERSION}`)
          ? new Response(cachedBody, { status: 200 })
          : undefined;
      },
    );
    cachePut.mockRejectedValueOnce(new Error('quota exceeded'));
    cacheEntryDelete.mockImplementation(() => {
      cachedBody = null;
      return true;
    });
    fetchMock
      .mockReturnValueOnce(olderNetwork)
      .mockResolvedValueOnce(new Response('newer cacheable configuration', { status: 200 }));

    let olderResponse: Promise<Response> | undefined;
    const olderWork: Array<Promise<unknown>> = [];
    fetchListener({
      request,
      respondWith: (response) => {
        olderResponse = response;
      },
      waitUntil: (work) => olderWork.push(work),
    });

    const newer = await dispatchWithWork(request);
    expect(await newer.response.text()).toBe('stale cached configuration');
    await Promise.all(newer.work);
    expect(cachedBody).toBe('stale cached configuration');

    resolveOlderNetwork?.(
      new Response('older private configuration', {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }),
    );
    expect(await olderResponse!.then((response) => response.text())).toBe(
      'stale cached configuration',
    );
    await Promise.all(olderWork);

    expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
    expect(cachedBody).toBeNull();

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch(request);
    expect(offline.status).toBe(503);
  });

  it('caches a cacheable response requested after a no-store invalidation', async () => {
    const request = new Request('https://musixquare.com/runtime-config');
    fetchMock.mockResolvedValueOnce(
      new Response('private configuration', {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }),
    );

    const invalidating = await dispatch(request);
    expect(await invalidating.text()).toBe('private configuration');
    expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
    expect(cachePut).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(new Response('new cacheable configuration', { status: 200 }));
    const refreshed = await dispatch(request);
    expect(await refreshed.text()).toBe('new cacheable configuration');
    expect(cachePut).toHaveBeenCalledOnce();

    const cachedCopy = cachePut.mock.calls[0]?.[1] as Response | undefined;
    expect(cachedCopy).toBeDefined();
    expect(await cachedCopy!.text()).toBe('new cacheable configuration');

    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const url = typeof candidate === 'string' ? candidate : candidate.url;
        return url === request.url &&
          options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}`
          ? new Response('new cacheable configuration', { status: 200 })
          : undefined;
      },
    );
    fetchMock.mockRejectedValueOnce(new Error('offline'));

    const offline = await dispatch(request);
    expect(offline.status).toBe(200);
    expect(await offline.text()).toBe('new cacheable configuration');
  });

  it('purges every Vary variant only from Musixquare-owned cache families', async () => {
    const request = new Request('https://musixquare.com/admin.js?v=release', {
      headers: { 'accept-language': 'ko-KR' },
    });
    const futureEpoch = Number(ACTIVE_CACHE_VERSION.slice(1)) + 1;
    const futureStaticCache = `musixquare-static-v${futureEpoch}`;
    const futureRuntimeCache = `musixquare-runtime-v${futureEpoch}`;
    cacheKeys.mockResolvedValue([
      `musixquare-static-${RETIRED_CACHE_VERSION}`,
      `musixquare-runtime-${RETIRED_CACHE_VERSION}`,
      futureStaticCache,
      futureRuntimeCache,
      'unrelated-product-cache-v1',
    ]);
    fetchMock.mockResolvedValueOnce(
      new Response('asset removed', {
        status: 410,
        headers: { 'Cache-Control': 'no-store', Vary: 'Accept-Language' },
      }),
    );

    const response = await dispatch(request);

    expect(response.status).toBe(410);
    expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-static-${RETIRED_CACHE_VERSION}`);
    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-runtime-${RETIRED_CACHE_VERSION}`);
    expect(cacheOpen).not.toHaveBeenCalledWith(futureStaticCache);
    expect(cacheOpen).not.toHaveBeenCalledWith(futureRuntimeCache);
    expect(cacheOpen).not.toHaveBeenCalledWith('unrelated-product-cache-v1');
  });

  it('evicts a previously cached navigation when its fresh response becomes no-store', async () => {
    const request = new Request('https://musixquare.com/admin', {
      headers: { accept: 'text/html' },
    });
    let staleEntryExists = true;
    cacheEntryDelete.mockImplementation(() => {
      staleEntryExists = false;
      return true;
    });
    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const url = typeof candidate === 'string' ? candidate : candidate.url;
        return staleEntryExists &&
          options?.cacheName === `musixquare-runtime-${ACTIVE_CACHE_VERSION}` &&
          url === request.url
          ? new Response('stale admin shell', { status: 200 })
          : undefined;
      },
    );
    fetchMock.mockResolvedValueOnce(
      new Response('fresh private admin shell', {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }),
    );

    const online = await dispatch(request);
    expect(await online.text()).toBe('fresh private admin shell');
    expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch(request);
    expect(offline.status).toBe(503);
  });

  it('evicts a cached navigation when a fresh denial response forbids storage', async () => {
    const request = new Request('https://musixquare.com/admin', {
      headers: { accept: 'text/html' },
    });
    let staleEntryExists = true;
    cacheEntryDelete.mockImplementation(() => {
      staleEntryExists = false;
      return true;
    });
    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const url = typeof candidate === 'string' ? candidate : candidate.url;
        return staleEntryExists &&
          options?.cacheName === `musixquare-runtime-${ACTIVE_CACHE_VERSION}` &&
          url === request.url
          ? new Response('stale privileged shell', { status: 200 })
          : undefined;
      },
    );
    fetchMock.mockResolvedValueOnce(
      new Response('authorization required', {
        status: 401,
        headers: { 'Cache-Control': 'private, no-store' },
      }),
    );

    const online = await dispatch(request);
    expect(online.status).toBe(401);
    expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
    expect(cachePut).not.toHaveBeenCalled();

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch(request);
    expect(offline.status).toBe(503);
  });

  it('evicts a previously cached stable asset after a no-store revalidation', async () => {
    const request = new Request('https://musixquare.com/admin.js?v=release');
    let staleEntryExists = true;
    cacheEntryDelete.mockImplementation(() => {
      staleEntryExists = false;
      return true;
    });
    cacheKeys.mockResolvedValue([
      `musixquare-static-${ACTIVE_CACHE_VERSION}`,
      `musixquare-static-${RETIRED_CACHE_VERSION}`,
      `musixquare-runtime-${RETIRED_CACHE_VERSION}`,
    ]);
    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const url = typeof candidate === 'string' ? candidate : candidate.url;
        return staleEntryExists &&
          options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          url === request.url
          ? new Response('stale admin asset', { status: 200 })
          : undefined;
      },
    );
    fetchMock.mockResolvedValueOnce(
      new Response('fresh private admin asset', {
        status: 200,
        headers: { 'Cache-Control': 'NO-STORE, max-age=0' },
      }),
    );

    // The cache-first request may finish with its incumbent body, but the
    // background revalidation must retire it before any later request.
    const online = await dispatch(request);
    expect(await online.text()).toBe('stale admin asset');
    expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-static-${RETIRED_CACHE_VERSION}`);
    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-runtime-${RETIRED_CACHE_VERSION}`);

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch(request);
    expect(offline.status).toBe(503);
  });

  it('evicts a cached stable asset when a fresh removal response forbids storage', async () => {
    const request = new Request('https://musixquare.com/admin.js?v=release');
    let staleEntryExists = true;
    cacheEntryDelete.mockImplementation(() => {
      staleEntryExists = false;
      return true;
    });
    cacheKeys.mockResolvedValue([
      `musixquare-static-${ACTIVE_CACHE_VERSION}`,
      `musixquare-static-${RETIRED_CACHE_VERSION}`,
    ]);
    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const url = typeof candidate === 'string' ? candidate : candidate.url;
        return staleEntryExists &&
          options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          url === request.url
          ? new Response('stale privileged asset', { status: 200 })
          : undefined;
      },
    );
    fetchMock.mockResolvedValueOnce(
      new Response('asset removed', {
        status: 410,
        headers: { 'Cache-Control': 'no-store' },
      }),
    );

    const online = await dispatch(request);
    expect(await online.text()).toBe('stale privileged asset');
    expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-static-${RETIRED_CACHE_VERSION}`);
    expect(cachePut).not.toHaveBeenCalled();

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch(request);
    expect(offline.status).toBe(503);
  });

  it('serves the precached wordmark timing script during a cold-offline launch', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    cacheMatch.mockImplementation(async (request: Request, options?: { cacheName?: string }) => {
      return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
        request.url.endsWith('/wordmark-anim.js')
        ? new Response('cached wordmark timing', { status: 200 })
        : undefined;
    });

    const response = await dispatch(new Request('https://musixquare.com/wordmark-anim.js'));

    expect(await response.text()).toBe('cached wordmark timing');
    expect(cacheMatch).toHaveBeenCalledWith(expect.any(Request), {
      cacheName: `musixquare-static-${ACTIVE_CACHE_VERSION}`,
    });
  });

  it.each([
    'https://musixquare.com/assets/font-noto-kr-AbC12_-9.css',
    'https://musixquare.com/assets/PbykFmXiEBPT4ITbgNA5Cgm20xz64px_1hVWr0wuPNGmlQNMEfD4.119-AbC12_-9.woff2',
    'https://musixquare.com/assets/inter-latin-AbC12_-9.woff2',
  ])('serves the app font asset %s cache-first through the hashed-asset path', async (url) => {
    const request = new Request(url);
    cacheMatch.mockImplementation(async (candidate: RequestInfo, options) => {
      const candidateUrl = typeof candidate === 'string' ? candidate : candidate.url;
      return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
        candidateUrl === url
        ? new Response('cached font asset', { status: 200 })
        : undefined;
    });

    const cached = await dispatch(request);
    expect(await cached.text()).toBe('cached font asset');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cachePut).not.toHaveBeenCalled();

    cacheMatch.mockResolvedValue(undefined);
    fetchMock.mockResolvedValue(new Response('network font asset', { status: 200 }));
    const fresh = await dispatch(new Request(url));
    expect(await fresh.text()).toBe('network font asset');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[1]).toBeUndefined();
    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-static-${ACTIVE_CACHE_VERSION}`);
    expect(cachePut).toHaveBeenCalledOnce();
  });

  it.each(['first', 'rest', 'stacks'])(
    "takes the ordinary static path for a public page's %s.css on a cache miss",
    async (sheet) => {
      const url = `https://musixquare.com/web-fonts/${sheet}.css`;
      fetchMock.mockResolvedValue(new Response('public page font sheet', { status: 200 }));

      const online = await dispatch(new Request(url));

      expect(await online.text()).toBe('public page font sheet');
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(expect.any(Request));
      expect(cacheOpen).toHaveBeenCalledWith(`musixquare-static-${ACTIVE_CACHE_VERSION}`);
      expect(cachePut).toHaveBeenCalledOnce();
    },
  );

  it('never serves a font from a legacy optional cache', async () => {
    const legacyOptionalCache = `musixquare-optional-${RETIRED_CACHE_VERSION}`;
    cacheKeys.mockResolvedValue([legacyOptionalCache]);
    cacheMatch.mockImplementation(async (_candidate, options) =>
      options?.cacheName === legacyOptionalCache
        ? new Response('legacy optional font', { status: 200 })
        : undefined,
    );
    fetchMock.mockRejectedValue(new Error('offline'));

    const response = await dispatch(new Request('https://musixquare.com/web-fonts/first.css'));

    expect(response.status).toBe(503);
    expect(cacheMatch).not.toHaveBeenCalledWith(expect.anything(), {
      cacheName: legacyOptionalCache,
    });
  });

  it("retires a legacy musixquare-optional-vN cache on activate, the current epoch's name included", async () => {
    const futureVersion = `v${Number(ACTIVE_CACHE_VERSION.slice(1)) + 1}`;
    cacheKeys.mockResolvedValue([
      `musixquare-optional-${RETIRED_CACHE_VERSION}`,
      `musixquare-optional-${ACTIVE_CACHE_VERSION}`,
      `musixquare-static-${ACTIVE_CACHE_VERSION}`,
      `musixquare-runtime-${ACTIVE_CACHE_VERSION}`,
      `musixquare-optional-${futureVersion}`,
    ]);

    await dispatchExtendable(activateListener);

    expect(cacheDelete.mock.calls.map(([name]) => name).sort()).toEqual(
      [
        `musixquare-optional-${ACTIVE_CACHE_VERSION}`,
        `musixquare-optional-${RETIRED_CACHE_VERSION}`,
      ].sort(),
    );
  });

  it('serves an offline byte range from the canonical precached audio primer', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    cacheMatch.mockImplementation(
      async (request: Request | string, options?: { cacheName?: string }) =>
        options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
        String(request).endsWith('dummy_audio.mp3')
          ? new Response(Uint8Array.from([0, 1, 2, 3, 4]), {
              status: 200,
              headers: {
                'Content-Type': 'audio/mpeg',
                'Content-Encoding': 'gzip',
                'Transfer-Encoding': 'chunked',
              },
            })
          : undefined,
    );

    const response = await dispatch(
      new Request('https://musixquare.com/dummy_audio.mp3', {
        headers: { Range: 'bytes=1-3' },
      }),
    );

    expect(response.status).toBe(206);
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3]);
    expect(response.headers.get('Content-Type')).toBe('audio/mpeg');
    expect(response.headers.get('Content-Range')).toBe('bytes 1-3/5');
    expect(response.headers.get('Accept-Ranges')).toBe('bytes');
    expect(response.headers.get('Content-Length')).toBe('3');
    expect(response.headers.has('Content-Encoding')).toBe(false);
    expect(response.headers.has('Transfer-Encoding')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves suffix audio-primer ranges and clamps them to the cached body', async () => {
    cacheMatch.mockResolvedValue(
      new Response(Uint8Array.from([0, 1, 2, 3, 4]), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      }),
    );

    const response = await dispatch(
      new Request('https://musixquare.com/dummy_audio.mp3', {
        headers: { Range: 'bytes=-2' },
      }),
    );

    expect(response.status).toBe(206);
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([3, 4]);
    expect(response.headers.get('Content-Range')).toBe('bytes 3-4/5');
    expect(response.headers.get('Content-Length')).toBe('2');
  });

  it.each(['bytes=5-', 'bytes=3-1', 'bytes=-0', 'bytes=0-1,3-4', 'items=0-1'])(
    'returns 416 for an invalid or unsatisfiable audio-primer range: %s',
    async (range) => {
      cacheMatch.mockResolvedValue(
        new Response(Uint8Array.from([0, 1, 2, 3, 4]), {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        }),
      );

      const response = await dispatch(
        new Request('https://musixquare.com/dummy_audio.mp3', {
          headers: { Range: range },
        }),
      );

      expect(response.status).toBe(416);
      expect(response.headers.get('Content-Range')).toBe('bytes */5');
      expect(response.headers.get('Accept-Ranges')).toBe('bytes');
      expect(response.headers.get('Content-Length')).toBe('0');
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('keeps non-primer and HEAD range requests outside the service-worker media pipeline', () => {
    expectIgnored(
      new Request('https://musixquare.com/uploads/track.mp3', {
        headers: { Range: 'bytes=0-' },
      }),
    );
    expectIgnored(
      new Request('https://musixquare.com/dummy_audio.mp3', {
        method: 'HEAD',
        headers: { Range: 'bytes=0-' },
      }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(cacheMatch).not.toHaveBeenCalled();
  });

  it('keeps the canonical full audio-primer request on the normal stable-asset path', async () => {
    cacheMatch.mockImplementation(async (request: Request, options?: { cacheName?: string }) =>
      options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
      request.url.endsWith('/dummy_audio.mp3')
        ? new Response('full primer', { status: 200 })
        : undefined,
    );
    fetchMock.mockRejectedValue(new Error('offline'));

    const response = await dispatch(new Request('https://musixquare.com/dummy_audio.mp3'));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('full primer');
  });

  it('registers static revalidation work before the fetch listener returns', async () => {
    cacheMatch.mockResolvedValue(new Response('cached asset', { status: 200 }));
    fetchMock.mockResolvedValue(new Response('fresh asset', { status: 200 }));

    const { response, work, waitUntilWasSynchronous } = await dispatchWithWork(
      new Request('https://musixquare.com/assets/app.js'),
    );
    await Promise.all(work);

    expect(await response.text()).toBe('cached asset');
    expect(waitUntilWasSynchronous).toBe(true);
    expect(work).toHaveLength(1);
    expect(cachePut).toHaveBeenCalledOnce();
  });

  it.each(['headers', 'body'] as const)(
    'releases cached static revalidation after stalled %s without replacing the cached body',
    async (stage) => {
      vi.useFakeTimers();
      let fetchSignal: AbortSignal | null | undefined;
      let finishHeaders!: (response: Response) => void;
      const cancel = vi.fn(() => new Promise<void>(() => {}));
      const incomplete = new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('incomplete'));
          },
          cancel,
        }),
      );
      cacheMatch.mockResolvedValue(new Response('cached stable asset'));
      fetchMock.mockImplementation((_request, init) => {
        fetchSignal = init?.signal;
        return stage === 'body'
          ? Promise.resolve(incomplete)
          : new Promise<Response>((resolve) => {
              finishHeaders = resolve;
            });
      });
      try {
        const { response, work, waitUntilWasSynchronous } = await dispatchWithWork(
          new Request('https://musixquare.com/fouc-cleanup.js'),
        );
        expect(await response.text()).toBe('cached stable asset');
        expect(waitUntilWasSynchronous).toBe(true);
        let finished = false;
        const completion = Promise.all(work).then(() => {
          finished = true;
        });
        await vi.advanceTimersByTimeAsync(STATIC_REVALIDATION_TIMEOUT_MS - 1);
        expect(finished).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await completion;
        expect(fetchSignal?.aborted).toBe(true);
        expect(cachePut).not.toHaveBeenCalled();
        if (stage === 'headers') {
          // Even a transport that ignores abort must not resurrect late data.
          finishHeaders(incomplete);
          await vi.advanceTimersByTimeAsync(0);
        }
        expect(cancel).toHaveBeenCalledOnce();
        expect(cachePut).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('applies no-store revocation at headers even when its denial body stalls', async () => {
    vi.useFakeTimers();
    const request = new Request('https://musixquare.com/fouc-cleanup.js');
    let stale = true;
    cacheMatch.mockImplementation(async () => (stale ? new Response('old asset') : undefined));
    cacheEntryDelete.mockImplementation(() => {
      stale = false;
      return true;
    });
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    fetchMock.mockResolvedValueOnce(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('denied'));
          },
          cancel,
        }),
        { status: 410, headers: { 'Cache-Control': 'no-store' } },
      ),
    );
    try {
      const { work } = await dispatchWithWork(request);
      await Promise.all(work);
      expect(stale).toBe(false);
      expect(cacheEntryDelete).toHaveBeenCalledWith(request, { ignoreVary: true });
      expect(cachePut).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(STATIC_REVALIDATION_TIMEOUT_MS);
      expect(cancel).toHaveBeenCalledOnce();
      fetchMock.mockRejectedValueOnce(new TypeError('offline'));
      expect((await dispatch(request)).status).toBe(503);
    } finally {
      vi.useRealTimers();
    }
  });

  it('revalidates a stable asset once its complete body arrives before the deadline', async () => {
    vi.useFakeTimers();
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const received = new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => {
          body = controller;
        },
      }),
    );
    cacheMatch.mockResolvedValue(new Response('cached stable asset'));
    fetchMock.mockResolvedValue(received);
    try {
      const { response, work } = await dispatchWithWork(
        new Request('https://musixquare.com/fouc-cleanup.js'),
      );
      expect(await response.text()).toBe('cached stable asset');
      body.enqueue(new TextEncoder().encode('complete replacement'));
      await vi.advanceTimersByTimeAsync(1);
      expect(cachePut).not.toHaveBeenCalled();
      body.close();
      await Promise.all(work);
      expect(cachePut).toHaveBeenCalledOnce();
      expect(await cachePut.mock.calls[0]![1].text()).toBe('complete replacement');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not pair a new screensaver document with a cached older renderer', async () => {
    cacheMatch.mockImplementation(async (request: RequestInfo) => {
      const url = typeof request === 'string' ? request : request.url;
      return /\/(?:screensaver\.js|screensaver-runtime-11111111\.js)$/u.test(url)
        ? new Response('old screensaver renderer')
        : undefined;
    });
    fetchMock.mockResolvedValue(new Response('new matching screensaver renderer'));
    const request = new Request('https://musixquare.com/assets/screensaver-runtime-22222222.js');
    const response = await dispatch(request);
    expect(await response.text()).toBe('new matching screensaver renderer');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(cachePut).toHaveBeenCalledWith(request, expect.any(Response));
  });

  it('serves an immutable hashed asset without re-fetching or rewriting it', async () => {
    cacheMatch.mockImplementation(async (_request: Request, options?: { cacheName?: string }) => {
      return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}`
        ? new Response('cached immutable asset', { status: 200 })
        : undefined;
    });

    const response = await dispatch(new Request('https://musixquare.com/assets/main-BGnE1MXw.js'));

    expect(await response.text()).toBe('cached immutable asset');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cachePut).not.toHaveBeenCalled();
  });

  it('fetches and stores an immutable hashed asset on its first cache miss', async () => {
    fetchMock.mockResolvedValue(new Response('new immutable asset', { status: 200 }));

    const response = await dispatch(new Request('https://musixquare.com/assets/main-BGnE1MXw.js'));

    expect(await response.text()).toBe('new immutable asset');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(cacheOpen).toHaveBeenCalledWith(`musixquare-static-${ACTIVE_CACHE_VERSION}`);
    expect(cachePut).toHaveBeenCalledOnce();
  });

  it('loads a hashed asset past a stored 404 and stores the file', async () => {
    fetchMock.mockImplementation(async (_request, init) =>
      init?.cache === 'reload'
        ? new Response('the file', { status: 200 })
        : new Response('not found', { status: 404 }),
    );

    const response = await dispatch(new Request('https://musixquare.com/assets/chat-BGnE1MXw.js'));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('the file');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cachePut).toHaveBeenCalledOnce();
  });

  it('answers the 404 of a hashed asset when the file is really gone or cannot be asked for again', async () => {
    const url = 'https://musixquare.com/assets/chat-BGnE1MXw.js';
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }));
    expect((await dispatch(new Request(url))).status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect((await dispatch(new Request(url))).status).toBe(404);
    expect(cachePut).not.toHaveBeenCalled();
  });

  it('does not duplicate the installed SPA shell under each room URL', async () => {
    fetchMock.mockResolvedValue(new Response('<!doctype html>', { status: 200 }));

    await dispatch(
      new Request('https://musixquare.com/000001', { headers: { accept: 'text/html' } }),
    );
    await dispatch(
      new Request('https://musixquare.com/123456', { headers: { accept: 'text/html' } }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cachePut).not.toHaveBeenCalled();
  });

  it('uses the canonical installed shell for an offline room navigation', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    cacheMatch.mockImplementation(
      async (request: RequestInfo, options?: { cacheName?: string }) => {
        const requestUrl = typeof request === 'string' ? request : request.url;
        return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          requestUrl.endsWith('index.html')
          ? new Response('canonical room shell', { status: 200 })
          : undefined;
      },
    );

    const response = await dispatch(
      new Request('https://musixquare.com/000001', { headers: { accept: 'text/html' } }),
    );

    expect(await response.text()).toBe('canonical room shell');
    expect(cachePut).not.toHaveBeenCalled();
  });

  it.each([
    '/translate',
    '/translate/',
    '/translate.html',
    '/sitemap',
    '/sitemap/',
    '/sitemap.html',
    '/SITEMAP.HTML',
    '/screensaver',
    '/screensaver.html',
    '/screensaver.html?v=1',
    ...PUBLIC_DOCUMENT_PATHS,
  ])(
    'does not replace the public document %s with the room shell when offline',
    async (pathname) => {
      fetchMock.mockRejectedValue(new Error('offline'));
      cacheMatch.mockImplementation(
        async (request: RequestInfo, options?: { cacheName?: string }) => {
          const url = typeof request === 'string' ? request : request.url;
          return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
            url.endsWith('index.html')
            ? new Response('room shell')
            : undefined;
        },
      );
      const response = await dispatch(
        new Request(`https://musixquare.com${pathname}`, { headers: { accept: 'text/html' } }),
      );
      expect(response.status).toBe(503);
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.text()).toBe(OFFLINE_PAGE);
      expect(cacheMatch).not.toHaveBeenCalledWith('./index.html', expect.anything());
      expect(cachePut).not.toHaveBeenCalled();
    },
  );

  it.each(['translate', 'sitemap', 'screensaver.html', 'about', 'designsystem', 'ko/about'])(
    'reopens the previously visited %s document offline without using the room shell',
    async (page) => {
      fetchMock.mockRejectedValue(new Error('offline'));
      cacheMatch.mockImplementation(
        async (request: RequestInfo, options?: { cacheName?: string }) => {
          const url = typeof request === 'string' ? request : request.url;
          return options?.cacheName === `musixquare-runtime-${ACTIVE_CACHE_VERSION}` &&
            url === `https://musixquare.com/${page}`
            ? new Response(`${page} document`)
            : undefined;
        },
      );
      const response = await dispatch(
        new Request(`https://musixquare.com/${page}`, { headers: { accept: 'text/html' } }),
      );
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(`${page} document`);
      expect(cacheMatch).not.toHaveBeenCalledWith('./index.html', expect.anything());
    },
  );

  it.each(PUBLIC_DOCUMENT_PATHS)(
    'waits for the slow public page %s instead of showing the room shell after the deadline',
    async (pathname) => {
      vi.useFakeTimers();
      const arrival = NAVIGATION_NETWORK_TIMEOUT_MS + 2_000;
      fetchMock.mockImplementation(
        (_request: Request, init?: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            const timer = setTimeout(
              () => resolve(new Response(`${pathname} page`, { status: 200 })),
              arrival,
            );
            init?.signal?.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                reject(new DOMException('navigation timed out', 'AbortError'));
              },
              { once: true },
            );
          }),
      );
      cacheMatch.mockImplementation(
        async (request: RequestInfo, options?: { cacheName?: string }) => {
          const url = typeof request === 'string' ? request : request.url;
          return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
            url.endsWith('index.html')
            ? new Response('room shell', { status: 200 })
            : undefined;
        },
      );

      try {
        const responsePromise = dispatch(
          new Request(`https://musixquare.com${pathname}`, { headers: { accept: 'text/html' } }),
        );
        await vi.advanceTimersByTimeAsync(arrival);
        const response = await responsePromise;

        expect(response.status).toBe(200);
        expect(await response.text()).toBe(`${pathname} page`);
        expect(response.headers.get('X-Musixquare-Navigation-Source')).toBeNull();
        expect(cacheMatch).not.toHaveBeenCalledWith('./index.html', expect.anything());
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([
    '/',
    '/index.html',
    '/123456',
    '/123456/',
    '/ko',
    '/KO/',
    '/ja/index.html',
    ...LANGUAGE_OPTIONS.map(({ code }) => `/${code}/`),
  ])(
    'still opens the installed shell after the deadline for the app address %s',
    async (pathname) => {
      vi.useFakeTimers();
      fetchMock.mockImplementation(
        (_request: Request, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener(
              'abort',
              () => reject(new DOMException('navigation timed out', 'AbortError')),
              { once: true },
            );
          }),
      );
      cacheMatch.mockImplementation(
        async (request: RequestInfo, options?: { cacheName?: string }) => {
          const url = typeof request === 'string' ? request : request.url;
          return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
            url.endsWith('index.html')
            ? new Response('installed shell', { status: 200 })
            : undefined;
        },
      );

      try {
        const responsePromise = dispatch(
          new Request(`https://musixquare.com${pathname}`, { headers: { accept: 'text/html' } }),
        );
        await vi.advanceTimersByTimeAsync(NAVIGATION_NETWORK_TIMEOUT_MS);
        const response = await responsePromise;

        expect(await response.text()).toBe('installed shell');
        expect(response.headers.get('X-Musixquare-Navigation-Source')).toBe('cache-fallback');
      } finally {
        vi.useRealTimers();
      }
    },
  );

  function stalledBody(text: string): ReadableStream<Uint8Array> {
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text));
      },
    });
  }

  it('ends its own work on a stalled public page body within the navigation deadline and stores nothing', async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(
      new Response(stalledBody('<!doctype html><title>About</title>'), { status: 200 }),
    );
    // A real Cache.put reads the whole body before it settles.
    cachePut.mockImplementation(async (_request: Request, response: Response) => {
      await response.arrayBuffer();
    });

    try {
      const { response, work } = await dispatchWithWork(
        new Request('https://musixquare.com/about', { headers: { accept: 'text/html' } }),
      );
      expect(response.status).toBe(200);
      let settled = false;
      const workSettled = Promise.all(work).then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(NAVIGATION_NETWORK_TIMEOUT_MS);

      expect(settled).toBe(true);
      expect(cachePut).not.toHaveBeenCalled();
      await workSettled;
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns a stable asset that misses the cache when it arrives after the revalidation bound', async () => {
    vi.useFakeTimers();
    const arrival = STATIC_REVALIDATION_TIMEOUT_MS + 1_000;
    fetchMock.mockImplementation(
      (_request: Request, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(
            () => resolve(new Response('.lp-hero{}', { status: 200 })),
            arrival,
          );
          init?.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(new DOMException('revalidation timed out', 'AbortError'));
            },
            { once: true },
          );
        }),
    );

    try {
      const responsePromise = dispatch(new Request('https://musixquare.com/editorial-design.css'));
      await vi.advanceTimersByTimeAsync(arrival);
      const response = await responsePromise;

      expect(response.status).toBe(200);
      expect(await response.text()).toBe('.lp-hero{}');
      expect(cachePut).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('hands a stalled stable asset miss to the page and ends its own work within the revalidation bound', async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(new Response(stalledBody('.lp-hero{'), { status: 200 }));
    cachePut.mockImplementation(async (_request: Request, response: Response) => {
      await response.arrayBuffer();
    });

    try {
      let answered: Awaited<ReturnType<typeof dispatchWithWork>> | undefined;
      const dispatched = dispatchWithWork(
        new Request('https://musixquare.com/editorial-design.css'),
      ).then((result) => {
        answered = result;
      });
      await vi.advanceTimersByTimeAsync(0);
      // The page receives the network response at its headers, as without a worker.
      expect(answered?.response.status).toBe(200);
      let settled = false;
      const workSettled = Promise.all(answered?.work ?? []).then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(STATIC_REVALIDATION_TIMEOUT_MS);

      expect(settled).toBe(true);
      expect(cachePut).not.toHaveBeenCalled();
      await Promise.all([dispatched, workSettled]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves translation reference refresh requests outside the service-worker cache', () => {
    for (const pathname of [
      '/translation-catalogs.json',
      '/assets/translation-catalog-pt-br-aBcD1234.json',
    ]) {
      expectIgnored(new Request(`https://musixquare.com${pathname}`, { cache: 'no-store' }));
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cacheMatch).not.toHaveBeenCalled();
    expect(cachePut).not.toHaveBeenCalled();
  });

  it('marks a cached navigation and reports the degraded source on the page probe', async () => {
    fetchMock.mockRejectedValue(new Error('radio path interrupted'));
    cacheMatch.mockImplementation(
      async (request: RequestInfo, options?: { cacheName?: string }) => {
        const requestUrl = typeof request === 'string' ? request : request.url;
        if (
          options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          requestUrl.endsWith('index.html')
        ) {
          return new Response('cached shell', { status: 200 });
        }
        if (
          options?.cacheName === `musixquare-runtime-${ACTIVE_CACHE_VERSION}` &&
          requestUrl.includes('.mxqr-navigation-fallback/client-reopen')
        ) {
          return new Response(ACTIVE_CACHE_VERSION, { status: 200 });
        }
        return undefined;
      },
    );

    const response = await dispatch(
      new Request('https://musixquare.com/123456', { headers: { accept: 'text/html' } }),
      { resultingClientId: 'client-reopen' },
    );

    expect(await response.text()).toBe('cached shell');
    expect(response.headers.get('X-Musixquare-Navigation-Source')).toBe('cache-fallback');
    expect(cachePut).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://musixquare.com/.mxqr-navigation-fallback/client-reopen',
      }),
      expect.any(Response),
    );

    const client = { id: 'client-reopen', postMessage: vi.fn() };
    await dispatchMessage(client, { type: 'MXQR_CACHE_STATUS_PROBE' });
    expect(client.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_CACHE_STATUS_REQUEST',
      cacheVersion: ACTIVE_CACHE_VERSION,
      proactive: true,
      navigationFallback: true,
    });
    // The early bootstrap and the later module registration both probe. Keep
    // the marker for this document lifetime so the second probe cannot erase
    // the degraded result set before app readiness observes it.
    expect(cacheEntryDelete).not.toHaveBeenCalled();
  });

  it('preserves a fallback marker when a redirect hop succeeds before the final navigation fails', async () => {
    cacheMatch.mockImplementation(
      async (request: RequestInfo, options?: { cacheName?: string }) => {
        const requestUrl = typeof request === 'string' ? request : request.url;
        if (
          options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          requestUrl.endsWith('index.html')
        ) {
          return new Response('cached shell', { status: 200 });
        }
        return undefined;
      },
    );
    const navigationRequest = new Request('https://musixquare.com/en', {
      headers: { accept: 'text/html' },
    });
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'https://musixquare.com/en/' },
      }),
    );

    await dispatch(navigationRequest, {
      resultingClientId: 'redirect-client',
    });
    expect(cacheEntryDelete).not.toHaveBeenCalled();

    fetchMock.mockRejectedValueOnce(new Error('final redirect hop interrupted'));
    const response = await dispatch(
      new Request('https://musixquare.com/en/', { headers: { accept: 'text/html' } }),
      { resultingClientId: 'redirect-client' },
    );
    expect(await response.text()).toBe('cached shell');
    expect(cachePut).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://musixquare.com/.mxqr-navigation-fallback/redirect-client',
      }),
      expect.any(Response),
    );

    const client = { id: 'redirect-client', postMessage: vi.fn() };
    await dispatchMessage(client, { type: 'MXQR_CACHE_STATUS_PROBE' });
    expect(client.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_CACHE_STATUS_REQUEST',
      cacheVersion: ACTIVE_CACHE_VERSION,
      proactive: true,
      navigationFallback: true,
    });
    expect(cacheEntryDelete).not.toHaveBeenCalled();
  });

  it('scrubs only a proven orphan marker and preserves the current and another live tab', async () => {
    const currentMarker = new Request(
      'https://musixquare.com/.mxqr-navigation-fallback/current-client',
    );
    const liveMarker = new Request(
      'https://musixquare.com/.mxqr-navigation-fallback/other-live-client',
    );
    const orphanMarker = new Request(
      'https://musixquare.com/.mxqr-navigation-fallback/orphan-client',
    );
    const ordinaryRuntimeEntry = new Request('https://musixquare.com/session');
    cacheEntryKeys.mockResolvedValue([
      currentMarker,
      liveMarker,
      orphanMarker,
      ordinaryRuntimeEntry,
    ]);
    const liveClient = { id: 'other-live-client', postMessage: vi.fn() };
    clientsGet.mockImplementation(async (clientId: string) =>
      clientId === liveClient.id ? liveClient : undefined,
    );

    const currentClient = { id: 'current-client', postMessage: vi.fn() };
    await dispatchMessage(currentClient, { type: 'MXQR_CACHE_STATUS_PROBE' });

    expect(currentClient.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_CACHE_STATUS_REQUEST',
      cacheVersion: ACTIVE_CACHE_VERSION,
      proactive: true,
      navigationFallback: false,
    });
    expect(clientsGet.mock.calls.map(([clientId]) => clientId).sort()).toEqual([
      'orphan-client',
      'other-live-client',
    ]);
    expect(cacheEntryDelete).toHaveBeenCalledOnce();
    expect(cacheEntryDelete).toHaveBeenCalledWith(orphanMarker);
  });

  it('preserves a fallback marker when the client lookup rejects', async () => {
    const uncertainMarker = new Request(
      'https://musixquare.com/.mxqr-navigation-fallback/uncertain-client',
    );
    cacheEntryKeys.mockResolvedValue([uncertainMarker]);
    clientsGet.mockRejectedValueOnce(new Error('client registry unavailable'));

    await dispatchMessage(
      { id: 'current-client', postMessage: vi.fn() },
      { type: 'MXQR_CACHE_STATUS_PROBE' },
    );

    expect(cacheEntryDelete).not.toHaveBeenCalled();
  });

  it('preserves in-memory fallback state when orphan-marker deletion is not confirmed', async () => {
    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const requestUrl = typeof candidate === 'string' ? candidate : candidate.url;
        return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          requestUrl.endsWith('index.html')
          ? new Response('cached shell', { status: 200 })
          : undefined;
      },
    );
    fetchMock.mockRejectedValueOnce(new Error('radio path interrupted'));
    await dispatch(new Request('https://musixquare.com/', { headers: { accept: 'text/html' } }), {
      resultingClientId: 'orphan-client',
    });

    const orphanMarker = new Request(
      'https://musixquare.com/.mxqr-navigation-fallback/orphan-client',
    );
    cacheEntryKeys.mockResolvedValue([orphanMarker]);
    cacheEntryDelete.mockResolvedValueOnce(false);
    clientsGet.mockResolvedValueOnce(undefined);

    const currentClient = { id: 'current-client', postMessage: vi.fn() };
    await dispatchMessage(currentClient, { type: 'MXQR_CACHE_STATUS_PROBE' });
    expect(cacheEntryDelete).toHaveBeenCalledWith(orphanMarker);

    cacheEntryKeys.mockResolvedValue([]);
    cacheMatch.mockResolvedValue(undefined);
    const orphanClient = { id: 'orphan-client', postMessage: vi.fn() };
    await dispatchMessage(orphanClient, { type: 'MXQR_CACHE_STATUS_PROBE' });
    expect(orphanClient.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_CACHE_STATUS_REQUEST',
      cacheVersion: ACTIVE_CACHE_VERSION,
      proactive: true,
      navigationFallback: true,
    });
  });

  it('preserves a provisional fallback marker when the client lookup times out', async () => {
    vi.useFakeTimers();
    const provisionalMarker = new Request(
      'https://musixquare.com/.mxqr-navigation-fallback/provisional-client',
    );
    cacheEntryKeys.mockResolvedValue([provisionalMarker]);
    clientsGet.mockImplementation(() => new Promise(() => undefined));

    try {
      const probe = dispatchMessage(
        { id: 'current-client', postMessage: vi.fn() },
        { type: 'MXQR_CACHE_STATUS_PROBE' },
      );
      await vi.advanceTimersByTimeAsync(NAVIGATION_STATE_CLIENT_LOOKUP_TIMEOUT_MS);
      await probe;

      expect(cacheEntryDelete).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves a provisional fallback marker when the client becomes ready before timeout', async () => {
    vi.useFakeTimers();
    const provisionalMarker = new Request(
      'https://musixquare.com/.mxqr-navigation-fallback/provisional-client',
    );
    cacheEntryKeys.mockResolvedValue([provisionalMarker]);
    const provisionalClient = { id: 'provisional-client', postMessage: vi.fn() };
    clientsGet.mockImplementation(
      async () =>
        new Promise<TestClient>((resolve) => {
          setTimeout(() => resolve(provisionalClient), 1_000);
        }),
    );

    try {
      const probe = dispatchMessage(
        { id: 'current-client', postMessage: vi.fn() },
        { type: 'MXQR_CACHE_STATUS_PROBE' },
      );
      await vi.advanceTimersByTimeAsync(1_000);
      await probe;

      expect(cacheEntryDelete).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('never transfers navigation state from an initiating client to the resulting document', async () => {
    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const requestUrl = typeof candidate === 'string' ? candidate : candidate.url;
        return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          requestUrl.endsWith('index.html')
          ? new Response('cached shell', { status: 200 })
          : undefined;
      },
    );
    fetchMock.mockRejectedValueOnce(new Error('radio path interrupted'));
    const navigationRequest = new Request('https://musixquare.com/', {
      headers: { accept: 'text/html' },
    });
    await dispatch(navigationRequest, { resultingClientId: 'opener-client' });

    cacheEntryDelete.mockClear();
    fetchMock.mockResolvedValueOnce(new Response('<!doctype html>', { status: 200 }));
    await dispatch(navigationRequest, {
      clientId: 'opener-client',
      resultingClientId: 'new-document',
    });

    expect(cacheEntryDelete).not.toHaveBeenCalled();
    const opener = { id: 'opener-client', postMessage: vi.fn() };
    await dispatchMessage(opener, { type: 'MXQR_CACHE_STATUS_PROBE' });
    expect(opener.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_CACHE_STATUS_REQUEST',
      cacheVersion: ACTIVE_CACHE_VERSION,
      proactive: true,
      navigationFallback: true,
    });

    const resultingDocument = { id: 'new-document', postMessage: vi.fn() };
    await dispatchMessage(resultingDocument, { type: 'MXQR_CACHE_STATUS_PROBE' });
    expect(resultingDocument.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_CACHE_STATUS_REQUEST',
      cacheVersion: ACTIVE_CACHE_VERSION,
      proactive: true,
      navigationFallback: false,
    });
  });

  it('does not infer navigation-state ownership when resultingClientId is absent', async () => {
    cacheMatch.mockImplementation(
      async (candidate: RequestInfo, options?: { cacheName?: string }) => {
        const requestUrl = typeof candidate === 'string' ? candidate : candidate.url;
        return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          requestUrl.endsWith('index.html')
          ? new Response('cached shell', { status: 200 })
          : undefined;
      },
    );
    const navigationRequest = new Request('https://musixquare.com/', {
      headers: { accept: 'text/html' },
    });
    fetchMock.mockRejectedValueOnce(new Error('radio path interrupted'));
    await dispatch(navigationRequest, { clientId: 'initiating-client' });
    expect(cachePut).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(new Response('<!doctype html>', { status: 200 }));
    await dispatch(navigationRequest, { clientId: 'initiating-client' });
    expect(cacheEntryDelete).not.toHaveBeenCalled();
  });

  it('bounds a stalled navigation and falls back only to the active canonical shell', async () => {
    vi.useFakeTimers();
    let fetchSignal: AbortSignal | undefined;
    fetchMock.mockImplementation(
      (_request: Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          fetchSignal = init?.signal ?? undefined;
          fetchSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('navigation timed out', 'AbortError')),
            { once: true },
          );
        }),
    );
    cacheMatch.mockImplementation(
      async (request: RequestInfo, options?: { cacheName?: string }) => {
        const requestUrl = typeof request === 'string' ? request : request.url;
        return options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}` &&
          requestUrl.endsWith('index.html')
          ? new Response('bounded cached shell', { status: 200 })
          : undefined;
      },
    );

    try {
      const responsePromise = dispatch(
        new Request('https://musixquare.com/123456', { headers: { accept: 'text/html' } }),
      );
      await vi.advanceTimersByTimeAsync(NAVIGATION_NETWORK_TIMEOUT_MS - 1);
      expect(fetchSignal?.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      const response = await responsePromise;

      expect(fetchSignal?.aborted).toBe(true);
      expect(await response.text()).toBe('bounded cached shell');
      expect(cacheMatch).toHaveBeenCalledTimes(1);
      expect(cacheMatch).toHaveBeenCalledWith('./index.html', {
        cacheName: `musixquare-static-${ACTIVE_CACHE_VERSION}`,
      });
      expect(cachePut).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the navigation deadline armed through a stalled HTML body and cancels both branches', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('<!doctype html>'));
      },
      cancel,
    });
    let fetchSignal: AbortSignal | undefined;
    fetchMock.mockImplementation(async (_request, init) => {
      fetchSignal = init?.signal ?? undefined;
      return new Response(body, { headers: { 'content-type': 'text/html' } });
    });
    cacheMatch.mockResolvedValue(new Response('complete cached shell'));

    try {
      const pending = dispatch(
        new Request('https://musixquare.com/en/', { headers: { accept: 'text/html' } }),
        { resultingClientId: 'body-timeout-client' },
      );
      let settled = false;
      void pending
        .then(() => {
          settled = true;
        })
        .catch(() => undefined);
      await vi.advanceTimersByTimeAsync(NAVIGATION_NETWORK_TIMEOUT_MS - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const response = await pending;
      expect(fetchSignal?.aborted).toBe(true);
      expect(await response.text()).toBe('complete cached shell');
      expect(response.headers.get('X-Musixquare-Navigation-Source')).toBe('cache-fallback');
      expect(cancel).toHaveBeenCalledOnce();
      expect(
        cachePut.mock.calls.some(([request]) => request.url === 'https://musixquare.com/en/'),
      ).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns the original navigation response only after its complete body is available', async () => {
    vi.useFakeTimers();
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          body = controller;
        },
      }),
      {
        status: 203,
        statusText: 'Non-Authoritative Information',
        headers: { 'x-original': 'preserved' },
      },
    );
    Object.defineProperties(response, {
      url: { value: 'https://musixquare.com/en/' },
      redirected: { value: true },
    });
    fetchMock.mockResolvedValue(response);
    try {
      const pending = dispatch(
        new Request('https://musixquare.com/123456', { headers: { accept: 'text/html' } }),
      );
      let settled = false;
      void pending
        .then(() => {
          settled = true;
        })
        .catch(() => undefined);
      body.enqueue(new TextEncoder().encode('first '));
      await vi.advanceTimersByTimeAsync(1000);
      expect(settled).toBe(false);
      body.enqueue(new TextEncoder().encode('second'));
      body.close();
      const received = await pending;
      expect(received).toBe(response);
      expect(received.url).toBe('https://musixquare.com/en/');
      expect(received.redirected).toBe(true);
      expect(received.status).toBe(203);
      expect(received.headers.get('x-original')).toBe('preserved');
      expect(await received.text()).toBe('first second');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels a late navigation body when fetch ignores the elapsed deadline', async () => {
    vi.useFakeTimers();
    let complete!: (response: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          complete = resolve;
        }),
    );
    cacheMatch.mockResolvedValue(new Response('cached shell'));
    const cancel = vi.fn();
    try {
      const pending = dispatch(
        new Request('https://musixquare.com/123456', { headers: { accept: 'text/html' } }),
      );
      await vi.advanceTimersByTimeAsync(NAVIGATION_NETWORK_TIMEOUT_MS);
      expect(await (await pending).text()).toBe('cached shell');
      complete(new Response(new ReadableStream({ cancel })));
      await vi.advanceTimersByTimeAsync(0);
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes through a complete non-OK HTML response without using the cached shell', async () => {
    vi.useFakeTimers();
    const response = new Response('<html>Temporarily unavailable</html>', {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'content-type': 'text/html', 'retry-after': '120' },
    });
    fetchMock.mockResolvedValue(response);
    cacheMatch.mockResolvedValue(new Response('cached shell'));
    try {
      const received = await dispatch(
        new Request('https://musixquare.com/123456', { headers: { accept: 'text/html' } }),
      );
      expect(received).toBe(response);
      expect(received.status).toBe(503);
      expect(received.headers.get('retry-after')).toBe('120');
      expect(received.headers.has('X-Musixquare-Navigation-Source')).toBe(false);
      expect(await received.text()).toContain('Temporarily unavailable');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back when an HTML body rejects after its headers arrive', async () => {
    vi.useFakeTimers();
    let body!: ReadableStreamDefaultController<Uint8Array>;
    fetchMock.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            body = controller;
            controller.enqueue(new TextEncoder().encode('<html>partial'));
          },
        }),
      ),
    );
    cacheMatch.mockResolvedValue(new Response('cached shell'));
    try {
      const pending = dispatch(
        new Request('https://musixquare.com/123456', { headers: { accept: 'text/html' } }),
      );
      await vi.advanceTimersByTimeAsync(1);
      body.error(new TypeError('network body interrupted'));
      const received = await pending;
      expect(await received.text()).toBe('cached shell');
      expect(received.headers.get('X-Musixquare-Navigation-Source')).toBe('cache-fallback');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['before fetch', 'during body'])(
    'forwards a navigation request abort %s and releases its listener',
    async (stage) => {
      vi.useFakeTimers();
      const controller = new AbortController();
      const request = new Request('https://musixquare.com/123456', {
        headers: { accept: 'text/html' },
        signal: controller.signal,
      });
      const removeListener = vi.spyOn(request.signal, 'removeEventListener');
      let fetchSignal: AbortSignal | undefined;
      fetchMock.mockImplementation(async (_request, init) => {
        fetchSignal = init?.signal ?? undefined;
        if (fetchSignal?.aborted) throw new DOMException('aborted', 'AbortError');
        return new Response(
          new ReadableStream<Uint8Array>({
            start(body) {
              fetchSignal?.addEventListener(
                'abort',
                () => {
                  body.error(new DOMException('aborted', 'AbortError'));
                },
                { once: true },
              );
            },
          }),
        );
      });
      cacheMatch.mockResolvedValue(new Response('cached shell'));
      try {
        if (stage === 'before fetch') controller.abort();
        const pending = dispatch(request);
        if (stage === 'during body') {
          await vi.advanceTimersByTimeAsync(1);
          controller.abort();
        }
        expect(await (await pending).text()).toBe('cached shell');
        expect(fetchSignal?.aborted).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
        if (stage === 'during body') {
          expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
        }
      } finally {
        removeListener.mockRestore();
        vi.useRealTimers();
      }
    },
  );

  it.each(['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'aif', 'aiff', 'caf'])(
    'does not intercept local .%s media files for CacheStorage',
    (extension) => {
      expectIgnored(new Request(`https://musixquare.com/uploads/track.${extension}`));
      expect(fetchMock).not.toHaveBeenCalled();
      expect(cacheOpen).not.toHaveBeenCalled();
    },
  );

  it('keeps retired caches while any live tab has not approved the new controller', async () => {
    const oldTab = { id: 'old-tab', postMessage: vi.fn() };
    const newTab = { id: 'new-tab', postMessage: vi.fn() };
    windowClients = [oldTab, newTab];
    cacheKeys.mockResolvedValue([
      `musixquare-static-${RETIRED_CACHE_VERSION}`,
      `musixquare-runtime-${RETIRED_CACHE_VERSION}`,
      `musixquare-static-${ACTIVE_CACHE_VERSION}`,
      `musixquare-runtime-${ACTIVE_CACHE_VERSION}`,
    ]);

    await dispatchExtendable(activateListener);

    expect(clientsClaim).toHaveBeenCalledOnce();
    expect(oldTab.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_CACHE_STATUS_REQUEST',
      cacheVersion: ACTIVE_CACHE_VERSION,
    });
    expect(cacheDelete).not.toHaveBeenCalled();

    await dispatchMessage(newTab, {
      type: 'MXQR_CACHE_CLIENT_STATUS',
      cacheVersion: ACTIVE_CACHE_VERSION,
      ready: true,
      replyToRequest: true,
    });
    expect(cacheDelete).not.toHaveBeenCalled();

    await dispatchMessage(oldTab, {
      type: 'MXQR_CACHE_CLIENT_STATUS',
      cacheVersion: ACTIVE_CACHE_VERSION,
      ready: false,
      replyToRequest: true,
    });
    expect(cacheDelete).not.toHaveBeenCalled();
  });

  it('keeps only the exact retired generation reported by a mixed-version live tab', async () => {
    const oldTab = { id: 'old-tab', postMessage: vi.fn() };
    const newTab = { id: 'new-tab', postMessage: vi.fn() };
    const olderVersion = 'v193';
    windowClients = [oldTab, newTab];
    cacheKeys.mockResolvedValue([
      `musixquare-static-${olderVersion}`,
      `musixquare-runtime-${olderVersion}`,
      `musixquare-static-${RETIRED_CACHE_VERSION}`,
      `musixquare-runtime-${RETIRED_CACHE_VERSION}`,
      `musixquare-static-${ACTIVE_CACHE_VERSION}`,
      `musixquare-runtime-${ACTIVE_CACHE_VERSION}`,
    ]);

    await dispatchExtendable(activateListener);
    await dispatchMessage(newTab, {
      type: 'MXQR_CACHE_CLIENT_STATUS',
      cacheVersion: ACTIVE_CACHE_VERSION,
      ready: true,
      pageCacheVersion: ACTIVE_CACHE_VERSION,
      replyToRequest: true,
    });
    await dispatchMessage(oldTab, {
      type: 'MXQR_CACHE_CLIENT_STATUS',
      cacheVersion: ACTIVE_CACHE_VERSION,
      ready: false,
      pageCacheVersion: RETIRED_CACHE_VERSION,
      replyToRequest: true,
    });

    expect(cacheDelete).toHaveBeenCalledWith(`musixquare-static-${olderVersion}`);
    expect(cacheDelete).toHaveBeenCalledWith(`musixquare-runtime-${olderVersion}`);
    expect(cacheDelete).not.toHaveBeenCalledWith(`musixquare-static-${RETIRED_CACHE_VERSION}`);
    expect(cacheDelete).not.toHaveBeenCalledWith(`musixquare-runtime-${RETIRED_CACHE_VERSION}`);
  });

  it('leaves the entries of a retained runtime cache alone on activation', async () => {
    const oldTab = { id: 'old-tab', postMessage: vi.fn() };
    windowClients = [oldTab];
    const sensitive = new Request(
      'https://musixquare.com/?code=one-time-code&state=oauth-correlation',
    );
    const ordinary = new Request('https://musixquare.com/session?view=setup');
    cacheKeys.mockResolvedValue([
      `musixquare-runtime-${RETIRED_CACHE_VERSION}`,
      `musixquare-runtime-${ACTIVE_CACHE_VERSION}`,
    ]);
    cacheEntryKeys.mockResolvedValue([sensitive, ordinary]);

    await dispatchExtendable(activateListener);

    // Activation no longer opens a retained runtime cache to scrub sensitive
    // navigations (old-version removal train 2, OV-A18): only runtime caches
    // of v390 and older could hold one, and no worker since then stores one
    // ("returns but never caches a navigation with sensitive query state").
    expect(cacheOpen).not.toHaveBeenCalled();
    expect(cacheEntryDelete).not.toHaveBeenCalled();
    // The old tab still needs its retired generation until it approves the
    // active one.
    expect(cacheDelete).not.toHaveBeenCalled();
  });

  it('retires old caches only after every live tab approves the active generation', async () => {
    const first = { id: 'first', postMessage: vi.fn() };
    const second = { id: 'second', postMessage: vi.fn() };
    const futureVersion = `v${Number(ACTIVE_CACHE_VERSION.slice(1)) + 1}`;
    const futureCaches = [
      `musixquare-static-${futureVersion}`,
      `musixquare-runtime-${futureVersion}`,
      `musixquare-optional-${futureVersion}`,
    ];
    windowClients = [first, second];
    cacheKeys.mockResolvedValue([
      `musixquare-static-${RETIRED_CACHE_VERSION}`,
      `musixquare-runtime-${RETIRED_CACHE_VERSION}`,
      `musixquare-static-${ACTIVE_CACHE_VERSION}`,
      `musixquare-runtime-${ACTIVE_CACHE_VERSION}`,
      ...futureCaches,
      'unrelated-cache',
    ]);

    await dispatchExtendable(activateListener);
    await dispatchMessage(first, {
      type: 'MXQR_CACHE_CLIENT_STATUS',
      cacheVersion: ACTIVE_CACHE_VERSION,
      ready: true,
      replyToRequest: true,
    });
    await dispatchMessage(second, {
      type: 'MXQR_CACHE_CLIENT_STATUS',
      cacheVersion: ACTIVE_CACHE_VERSION,
      ready: true,
      replyToRequest: true,
    });

    expect(cacheDelete).toHaveBeenCalledTimes(2);
    expect(cacheDelete).toHaveBeenCalledWith(`musixquare-static-${RETIRED_CACHE_VERSION}`);
    expect(cacheDelete).toHaveBeenCalledWith(`musixquare-runtime-${RETIRED_CACHE_VERSION}`);
    for (const futureCache of futureCaches) {
      expect(cacheDelete).not.toHaveBeenCalledWith(futureCache);
    }
    expect(cacheOpen).not.toHaveBeenCalledWith(`musixquare-runtime-${futureVersion}`);
    expect(cacheDelete).not.toHaveBeenCalledWith('unrelated-cache');
  });

  it('rebuilds a lost ready set by querying all tabs after a fresh-page probe', async () => {
    const fresh = { id: 'fresh', postMessage: vi.fn() };
    const deferred = { id: 'deferred', postMessage: vi.fn() };
    windowClients = [fresh, deferred];

    // A restarted worker has an empty in-memory ready set. The freshly loaded
    // page probes it, receives the current generation, and proactively reports
    // ready (replyToRequest=false).
    await dispatchMessage(fresh, { type: 'MXQR_CACHE_STATUS_PROBE' });
    expect(fresh.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_CACHE_STATUS_REQUEST',
      cacheVersion: ACTIVE_CACHE_VERSION,
      proactive: true,
      navigationFallback: false,
    });

    await dispatchMessage(fresh, {
      type: 'MXQR_CACHE_CLIENT_STATUS',
      cacheVersion: ACTIVE_CACHE_VERSION,
      ready: true,
      replyToRequest: false,
    });

    expect(fresh.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_CACHE_STATUS_REQUEST',
      cacheVersion: ACTIVE_CACHE_VERSION,
    });
    expect(deferred.postMessage).toHaveBeenCalledWith({
      type: 'MXQR_CACHE_STATUS_REQUEST',
      cacheVersion: ACTIVE_CACHE_VERSION,
    });
    expect(cacheDelete).not.toHaveBeenCalled();
  });

  it('serves an old hashed lazy chunk while a live tab defers reload', async () => {
    const retiredStaticCache = `musixquare-static-${RETIRED_CACHE_VERSION}`;
    cacheKeys.mockResolvedValue([
      'unrelated-product-cache-v999',
      `musixquare-static-v${Number(ACTIVE_CACHE_VERSION.slice(1)) + 1}`,
      retiredStaticCache,
    ]);
    cacheMatch.mockImplementation(async (request: Request, options?: { cacheName?: string }) => {
      if (
        options?.cacheName === retiredStaticCache &&
        String(request.url).endsWith('/assets/locale-OldHash1.js')
      ) {
        return new Response('old lazy chunk', { status: 200 });
      }
      return undefined;
    });
    fetchMock.mockResolvedValue(new Response('not found', { status: 404 }));

    const response = await dispatch(
      new Request('https://musixquare.com/assets/locale-OldHash1.js'),
    );

    expect(await response.text()).toBe('old lazy chunk');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cacheMatch).toHaveBeenNthCalledWith(1, expect.any(Request), {
      cacheName: `musixquare-static-${ACTIVE_CACHE_VERSION}`,
    });
    expect(cacheMatch).toHaveBeenCalledWith(expect.any(Request), {
      cacheName: retiredStaticCache,
    });
    expect(cacheMatch).not.toHaveBeenCalledWith(expect.any(Request), {
      cacheName: 'unrelated-product-cache-v999',
    });
  });

  it('prefers the active cache generation for stable paths', async () => {
    cacheMatch.mockImplementation(async (_request: Request, options?: { cacheName?: string }) => {
      if (options?.cacheName === `musixquare-static-${ACTIVE_CACHE_VERSION}`) {
        return new Response('current asset', { status: 200 });
      }
      return new Response('retired asset', { status: 200 });
    });
    fetchMock.mockResolvedValue(new Response('network asset', { status: 200 }));

    const response = await dispatch(new Request('https://musixquare.com/favicon.svg'));

    expect(await response.text()).toBe('current asset');
  });

  it('uses the network before a retired generation for stable paths', async () => {
    cacheMatch.mockImplementation(async (_request: Request, options?: { cacheName?: string }) => {
      if (options?.cacheName) return undefined;
      return new Response('retired asset', { status: 200 });
    });
    fetchMock.mockResolvedValue(new Response('network asset', { status: 200 }));

    const response = await dispatch(new Request('https://musixquare.com/css/style.css'));

    expect(await response.text()).toBe('network asset');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(cacheMatch).toHaveBeenCalledTimes(2);
  });

  it('falls back to a retired stable asset only when the network fails', async () => {
    const retiredRuntimeCache = `musixquare-runtime-${RETIRED_CACHE_VERSION}`;
    const futureStaticCache = `musixquare-static-v${Number(ACTIVE_CACHE_VERSION.slice(1)) + 1}`;
    cacheKeys.mockResolvedValue([
      'unrelated-product-cache-v999',
      futureStaticCache,
      retiredRuntimeCache,
    ]);
    cacheMatch.mockImplementation(async (_request: Request, options?: { cacheName?: string }) => {
      if (!options?.cacheName) {
        return new Response('untrusted cache asset', { status: 200 });
      }
      if (options?.cacheName === retiredRuntimeCache) {
        return new Response('retired offline asset', { status: 200 });
      }
      if (
        options?.cacheName === 'unrelated-product-cache-v999' ||
        options?.cacheName === futureStaticCache
      ) {
        return new Response('untrusted cache asset', { status: 200 });
      }
      return undefined;
    });
    fetchMock.mockRejectedValue(new Error('offline'));

    const response = await dispatch(new Request('https://musixquare.com/css/style.css'));

    expect(await response.text()).toBe('retired offline asset');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(cacheMatch).toHaveBeenNthCalledWith(3, expect.any(Request), {
      cacheName: retiredRuntimeCache,
    });
    expect(cacheMatch).not.toHaveBeenCalledWith(expect.any(Request), {
      cacheName: 'unrelated-product-cache-v999',
    });
    expect(cacheMatch).not.toHaveBeenCalledWith(expect.any(Request), {
      cacheName: futureStaticCache,
    });
  });

  it('does not use unrelated or future caches as an offline stable-asset fallback', async () => {
    const futureRuntimeCache = `musixquare-runtime-v${Number(ACTIVE_CACHE_VERSION.slice(1)) + 1}`;
    cacheKeys.mockResolvedValue(['unrelated-product-cache-v999', futureRuntimeCache]);
    cacheMatch.mockImplementation(async (_request: Request, options?: { cacheName?: string }) => {
      if (!options?.cacheName) {
        return new Response('untrusted cache asset', { status: 200 });
      }
      if (
        options?.cacheName === 'unrelated-product-cache-v999' ||
        options?.cacheName === futureRuntimeCache
      ) {
        return new Response('untrusted cache asset', { status: 200 });
      }
      return undefined;
    });
    fetchMock.mockRejectedValue(new Error('offline'));

    const response = await dispatch(new Request('https://musixquare.com/css/style.css'));

    expect(response.status).toBe(503);
    expect(await response.text()).toBe('Offline');
    expect(cacheMatch).not.toHaveBeenCalledWith(expect.any(Request), {
      cacheName: 'unrelated-product-cache-v999',
    });
    expect(cacheMatch).not.toHaveBeenCalledWith(expect.any(Request), {
      cacheName: futureRuntimeCache,
    });
  });
});
