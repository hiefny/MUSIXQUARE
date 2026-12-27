// MUSIXQUARE-authored file: AGPLv3 section 7 terms are in ADDITIONAL_TERMS.md; trademark use is addressed separately in TRADEMARKS.md.
/* service-worker.js
 * MUSIXQUARE PWA Service Worker (App Shell Cache)
 * - Caches core static assets for faster loads + basic offline support
 * - Avoids caching large media downloads and dynamic endpoints
 */

'use strict';

function isServiceWorkerScope(scope: WorkerGlobalScope): scope is ServiceWorkerGlobalScope {
  return 'clients' in scope && 'skipWaiting' in scope && 'registration' in scope;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isClientMessageSource(
  source: Client | ServiceWorker | MessagePort | null,
): source is Client {
  return source !== null && 'id' in source && typeof source.id === 'string';
}

if (!isServiceWorkerScope(self)) {
  throw new Error('MUSIXQUARE_SERVICE_WORKER_SCOPE_REQUIRED');
}
const serviceWorker: ServiceWorkerGlobalScope = self;

// Bump this whenever a stable-path app-shell asset changes so existing clients
// migrate to a fresh cache.
const CACHE_VERSION = '__MUSIXQUARE_CACHE_VERSION__';
const STATIC_CACHE = `musixquare-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `musixquare-runtime-${CACHE_VERSION}`;
const BOOTSTRAP_CACHE_KEY = `./bootstrap.js?cache=${CACHE_VERSION}`;
// iOS can resume a standalone app with a half-open radio path where fetch()
// neither succeeds nor rejects for a long time. A navigation must reach the
// active cached shell instead of leaving WebKit on its blank provisional page.
// The page's reset screen outlasts this wait (NAVIGATION_COMMIT_TIMEOUT_MS in
// src/core/navigation-contract.ts; navigation-contract.test.ts pins it).
const NAVIGATION_NETWORK_TIMEOUT_MS = 3_000;
// Cached stable assets can paint immediately, but their background fetch
// still owns the incumbent worker's fetch event and can delay an approved
// update. Bound headers AND body before attempting a cache replacement.
const STATIC_REVALIDATION_TIMEOUT_MS = 5_000;
const NAVIGATION_STATE_CLIENT_LOOKUP_TIMEOUT_MS = 2_000;
const NAVIGATION_STATE_PATH_PREFIX = '/.mxqr-navigation-fallback/';
const CACHE_STATUS_REQUEST = 'MXQR_CACHE_STATUS_REQUEST';
const CACHE_CLIENT_STATUS = 'MXQR_CACHE_CLIENT_STATUS';
const CACHE_STATUS_PROBE = 'MXQR_CACHE_STATUS_PROBE';
const SW_GENERATION_REQUEST = 'MXQR_SW_GENERATION_REQUEST';
const SW_GENERATION_RESPONSE = 'MXQR_SW_GENERATION_RESPONSE';
const SW_WINDOWS_REQUEST = 'MXQR_SW_WINDOWS_REQUEST';
const SW_WINDOWS_RESPONSE = 'MXQR_SW_WINDOWS_RESPONSE';
const ACCOUNT_COMPLETION_PATH = '/account-complete.html';
const ACCOUNT_COMPLETION_SHELL = './account-complete.html';
const cacheReadyClientIds = new Set<string>();
const cacheStatusClientIds = new Set<string>();
const retainedCacheVersionsByClientId = new Map<string, string>();
const cachedNavigationClientIds = new Set<string>();

interface CacheMutationState {
  nextRequestSequence: number;
  latestNoStoreSequence: number;
  latestCommittedCacheSequence: number;
  activeTickets: number;
  pendingMutations: number;
  tail: Promise<void>;
}

interface CacheMutationTicket {
  readonly key: string;
  readonly sequence: number;
  readonly state: CacheMutationState;
  finished: boolean;
}

const cacheMutationStatesByUrl = new Map<string, CacheMutationState>();

// CacheStorage keys retain the full query string. Authentication completion
// markers, client correlation IDs, and credential-like values are one-time or
// sensitive navigation state and must never become persistent runtime keys.
// Keep this fail-closed list aligned with the return-URL sanitizer in
// src/account/login-return.ts.
const SENSITIVE_NAVIGATION_QUERY_PARAMETER =
  /^(?:account[-_]?auth|account[-_]?client|pin|pro[-_]?pin|password|passcode|token|access[-_]?token|refresh[-_]?token|id[-_]?token|claim(?:[-_]?token)?|pro[-_]?claim|pro[-_]?recovery|pro[-_]?transfer|session(?:[-_]?(?:id|secret|token))?|secret|credential|authorization|auth[-_]?code|oauth[-_]?code|code|state|nonce|api[-_]?key|jwt)$/i;

// Only list assets that keep stable paths after Vite build. index.html is the
// canonical navigation shell; caching './' as well would store the same body
// twice under different keys.
// Vite injects the canonical app entry plus reviewed deferred roots and their
// static JS/CSS closure at build time.
// Keeping this manifest deterministic makes a first successful install usable
// offline, rather than depending on each hashed asset having been requested.
const BUILD_ENTRY_ASSETS: readonly string[] = [/* __MUSIXQUARE_BUILD_ENTRY_ASSETS__ */];

const APP_SHELL = [
  './index.html',
  './account-complete.html',
  './account-complete.js',
  './notice-window.css',
  './notice-page.js',
  './events/theme.js',
  BOOTSTRAP_CACHE_KEY,
  './fouc-cleanup.js',
  './noscript.css',
  './wordmark-anim.js',
  './dummy_audio.mp3',
  './icons/icon-512.png?v=252f0e5f1c12',
  './icons/youtube/grey-12.svg',
  './icons/youtube/grey-14.svg',
  './icons/youtube/white-12.svg',
  './icons/youtube/red-14.svg',
  './icons/youtube/red-16.svg',
  './icons/youtube/white-14.svg',
  './favicon.ico?v=fed624cb640e',
  './favicon.svg?v=8427697ea030',
  ...BUILD_ENTRY_ASSETS,
];

// What a page shows that neither the network nor a cache can answer: the lone
// notice of a missing page (public/404.html) with its own words. Its sheet and
// scripts are in APP_SHELL; browser/classic-runtime/notice-page.ts puts the
// text in the visitor's language. Retry opens the same address again.
const OFFLINE_PAGE = `<!doctype html>
<html lang="en" data-notice="offline">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="theme-color" content="#121212" />
    <title>You're offline · MUSIXQUARE</title>
    <script src="/events/theme.js"></script>
    <link rel="stylesheet" href="/notice-window.css" />
    <script src="/notice-page.js" defer></script>
  </head>
  <body>
    <main class="notice">
      <h1 id="notice-title" class="notice-title">You're offline</h1>
      <p id="notice-message" class="notice-message">Check your internet connection and try again.</p>
      <div class="notice-actions">
        <a id="notice-action" class="notice-action" href="">Retry</a>
      </div>
    </main>
  </body>
</html>
`;

// Every app language has one app entry (`/<code>/`) on the App Worker. A unit
// row pins this list to LANGUAGE_OPTIONS. Each language's install metadata
// (`/manifests/<code>.webmanifest`) is stored only when a page asks for it:
// starting offline needs none of them, and one that fails must not cancel an
// update.
const APP_LANGUAGE_ENTRY_CODES: ReadonlySet<string> = new Set([
  'en',
  'ko',
  'ja',
  'zh-hans',
  'zh-hant',
  'es',
  'pt-br',
  'fr',
  'de',
  'nl',
  'it',
  'pl',
  'ru',
  'tr',
  'id',
  'vi',
  'th',
  'hi',
  'bn',
  'ta',
  'te',
  'ms',
  'fil',
  'ar',
  'ur',
  'he',
  'uk',
  'ro',
  'cs',
  'el',
  'fa',
  'mr',
  'gu',
  'kn',
  'ml',
  'pa',
  'sv',
  'da',
  'nb',
  'fi',
  'hu',
  'bg',
]);

serviceWorker.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);

      // APP_SHELL is a build-owned allowlist of public boot assets, not a
      // response-discovered runtime cache. Its atomic snapshot deliberately
      // survives the origin's no-store HTTP policy for index.html so an
      // installed generation can boot offline; dynamic responses still honor
      // no-store below before entering CacheStorage.
      try {
        await cache.addAll(APP_SHELL);
      } catch (error) {
        if (!(await reloadStoredMisses())) throw error;
        await cache.addAll(APP_SHELL);
      }

      // No font is staged here. The app's font sheets and files are hashed
      // assets that its font owner (src/i18n/locale-fonts.ts) requests
      // lazily; they take the cache-first hashed-asset path below.
    })(),
  );
});

// Static Assets sends `/assets/*` with a one-year immutable lifetime whatever
// the status (cloudflare/app-static-assets/_headers). A file asked for while a
// deploy still spreads can answer 404, and the browser's own cache then repeats
// that 404 after the file is there. The two helpers below load such a file past
// that cache; only a 404 costs a second request.

/** Load every app shell file again whose stored answer is a 404. */
async function reloadStoredMisses(): Promise<boolean> {
  const reloads = await Promise.all(
    APP_SHELL.map(async (asset) => {
      try {
        const stored = await fetch(asset, { cache: 'only-if-cached', mode: 'same-origin' });
        if (stored.status !== 404) return false;
        // Read to the end, so that the browser's cache keeps the new file.
        await (await fetch(asset, { cache: 'reload' })).arrayBuffer();
        return true;
      } catch (_) {
        // Not in the browser's cache, or the network is gone.
        return false;
      }
    }),
  );
  return reloads.some(Boolean);
}

async function fetchPastStoredMiss(request: Request): Promise<Response> {
  const response = await fetch(request);
  if (response.status !== 404) return response;
  return fetch(request, { cache: 'reload' }).catch(() => response);
}

/** Honor an origin's explicit prohibition before writing into CacheStorage. */
function responseAllowsCacheStorage(response: Response): boolean {
  const cacheControl = response.headers.get('cache-control');
  if (!cacheControl) return true;

  return !cacheControl.split(',').some((rawDirective) => {
    const [rawName] = rawDirective.trim().split('=', 1);
    return rawName?.trim().toLowerCase() === 'no-store';
  });
}

// The page may opt into immediate activation after presenting its update UI.
serviceWorker.addEventListener('message', (event) => {
  const data: unknown = event.data;
  if (!isRecord(data)) return;

  if (data.type === SW_GENERATION_REQUEST) {
    if (typeof data.requestId !== 'string' || data.requestId.length > 128) return;
    try {
      event.source?.postMessage({
        type: SW_GENERATION_RESPONSE,
        requestId: data.requestId,
        cacheVersion: CACHE_VERSION,
      });
    } catch (_) {
      /* the requesting page disappeared before the version reply */
    }
    return;
  }

  // A page that already runs this worker's build asks, before it lets this
  // worker activate without its update dialog, how many other windows of the
  // origin are open: one of them could still run older code (App 9.0.854).
  // Every same-origin window counts, controlled or not, nested frames too.
  // Null when this worker cannot tell: no window list, or the asking page is
  // not in it.
  if (data.type === SW_WINDOWS_REQUEST) {
    const source = event.source;
    if (typeof data.requestId !== 'string' || data.requestId.length > 128) return;
    if (!isClientMessageSource(source)) return;
    const requestId = data.requestId;
    const work = (async () => {
      let otherWindows: number | null = null;
      try {
        const windows = await getWindowClients();
        if (windows.some((client) => client.id === source.id)) {
          otherWindows = windows.filter((client) => client.id !== source.id).length;
        }
      } catch (_) {
        // Unknown: the page keeps its update dialog.
      }
      try {
        source.postMessage({ type: SW_WINDOWS_RESPONSE, requestId, otherWindows });
      } catch (_) {
        /* the asking page disappeared before the answer */
      }
    })();
    if (typeof event.waitUntil === 'function') event.waitUntil(work);
    return;
  }

  if (data.type === 'SKIP_WAITING') {
    const activation = serviceWorker.skipWaiting();
    if (typeof event.waitUntil === 'function') event.waitUntil(activation);
    return;
  }

  if (data.type === CACHE_STATUS_PROBE) {
    const work = (async () => {
      const clientId = isClientMessageSource(event.source) ? event.source.id : '';
      const navigationFallback = clientId ? await readCachedNavigationState(clientId) : false;
      try {
        event.source?.postMessage({
          type: CACHE_STATUS_REQUEST,
          cacheVersion: CACHE_VERSION,
          proactive: true,
          navigationFallback,
        });
      } catch (_) {
        /* the probing page disappeared */
      }
      await scrubOrphanedCachedNavigationStates(clientId);
    })();
    if (typeof event.waitUntil === 'function') event.waitUntil(work);
    return;
  }

  if (data.type !== CACHE_CLIENT_STATUS || data.cacheVersion !== CACHE_VERSION) {
    return;
  }

  const clientId = isClientMessageSource(event.source) ? event.source.id : '';
  if (!clientId) return;
  cacheStatusClientIds.add(clientId);
  if (data.ready === true) {
    cacheReadyClientIds.add(clientId);
    retainedCacheVersionsByClientId.delete(clientId);
  } else {
    cacheReadyClientIds.delete(clientId);
    if (
      typeof data.pageCacheVersion === 'string' &&
      /^v[1-9]\d*$/.test(data.pageCacheVersion) &&
      data.pageCacheVersion !== CACHE_VERSION
    ) {
      retainedCacheVersionsByClientId.set(clientId, data.pageCacheVersion);
    } else {
      retainedCacheVersionsByClientId.delete(clientId);
    }
  }
  const repliesToRequest = data.replyToRequest === true;

  const work = (async () => {
    const retired = await retireOldCachesIfSafe();
    // A proactive status from a freshly loaded page also recovers the
    // handshake after the service worker was suspended and lost its in-memory
    // ready set. Query every remaining client once; replies are marked so they
    // do not trigger another broadcast loop.
    if (!retired && !repliesToRequest) {
      await requestClientCacheStatuses();
    }
  })();
  if (typeof event.waitUntil === 'function') event.waitUntil(work);
});

async function getWindowClients(): Promise<readonly Client[]> {
  if (!serviceWorker.clients || typeof serviceWorker.clients.matchAll !== 'function') return [];
  return serviceWorker.clients.matchAll({ type: 'window', includeUncontrolled: true });
}

// 'optional' names the font group that older generations staged. It stays an
// owned family so retirement deletes those caches like any other.
function cacheVersionFromName(cacheName: string): string | null {
  return /^musixquare-(?:static|runtime|optional)-(v[1-9]\d*)$/.exec(cacheName)?.[1] || null; // brand-capitalization: allow-technical
}

async function deleteRetiredCaches(
  preservedVersions: ReadonlySet<string> = new Set(),
): Promise<void> {
  const keys = await caches.keys();
  const currentEpoch = cacheVersionEpoch(CACHE_VERSION);
  await Promise.all(
    keys
      .filter((key) => {
        const keyVersion = cacheVersionFromName(key);
        const identity = ownedCacheIdentity(key);
        // A controlling worker must never mutate a newer generation that is
        // installing or waiting in the same origin-wide CacheStorage.
        if (identity && (currentEpoch === null || identity.epoch > currentEpoch)) return false;
        return (
          key.startsWith('musixquare-') && // brand-capitalization: allow-technical
          ![STATIC_CACHE, RUNTIME_CACHE].includes(key) &&
          (!keyVersion || !preservedVersions.has(keyVersion))
        );
      })
      .map((key) => caches.delete(key)),
  );
}

function cachedNavigationStateRequest(clientId: string): Request {
  const encodedClientId = encodeURIComponent(String(clientId));
  return new Request(
    new URL(`${NAVIGATION_STATE_PATH_PREFIX}${encodedClientId}`, serviceWorker.location.origin),
  );
}

async function recordCachedNavigationState(clientId: string): Promise<void> {
  if (!clientId) return;
  // Set memory first so an immediate page probe cannot race CacheStorage.
  cachedNavigationClientIds.add(clientId);
  try {
    const cache = await caches.open(RUNTIME_CACHE);
    await cache.put(
      cachedNavigationStateRequest(clientId),
      new Response(CACHE_VERSION, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      }),
    );
  } catch (_) {
    // The in-memory marker still covers the ordinary uninterrupted worker
    // lifetime; persistence is a reliability enhancement, not a boot gate.
  }
}

async function readCachedNavigationState(clientId: string): Promise<boolean> {
  if (!clientId) return false;
  const stateRequest = cachedNavigationStateRequest(clientId);
  let found = cachedNavigationClientIds.has(clientId);
  try {
    const persisted = await caches.match(stateRequest, { cacheName: RUNTIME_CACHE });
    if (persisted) found = true;
  } catch (_) {
    // Preserve the in-memory result when CacheStorage is unavailable.
  }
  return found;
}

function cachedNavigationStateClientId(request: Request): string | null {
  try {
    const url = new URL(request.url);
    if (
      url.origin !== serviceWorker.location.origin ||
      !url.pathname.startsWith(NAVIGATION_STATE_PATH_PREFIX)
    ) {
      return null;
    }
    const encodedClientId = url.pathname.slice(NAVIGATION_STATE_PATH_PREFIX.length);
    if (!encodedClientId || encodedClientId.includes('/') || url.search) return null;
    return decodeURIComponent(encodedClientId) || null;
  } catch (_) {
    return null;
  }
}

async function lookupNavigationClient(clientId: string): Promise<Client | null | undefined> {
  if (!serviceWorker.clients || typeof serviceWorker.clients.get !== 'function') return null;
  let timeoutId: number | undefined;
  try {
    return await Promise.race([
      serviceWorker.clients.get(clientId),
      new Promise<null>((resolve) => {
        timeoutId = setTimeout(() => resolve(null), NAVIGATION_STATE_CLIENT_LOOKUP_TIMEOUT_MS);
      }),
    ]);
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function scrubOrphanedCachedNavigationStates(protectedClientId: string): Promise<void> {
  let cache: Cache;
  let requests: readonly Request[];
  try {
    cache = await caches.open(RUNTIME_CACHE);
    requests = await cache.keys();
  } catch (_) {
    return;
  }

  await Promise.all(
    requests.map(async (request) => {
      const clientId = cachedNavigationStateClientId(request);
      if (!clientId || clientId === protectedClientId) return;
      const client = await lookupNavigationClient(clientId);
      // null means the lookup was unavailable, rejected, or timed out. Preserve
      // the marker and retry on a later probe; only undefined proves an orphan.
      if (client !== undefined) {
        if (client) cachedNavigationClientIds.add(clientId);
        return;
      }
      try {
        const deleted = await cache.delete(request);
        if (!deleted) return;
        cachedNavigationClientIds.delete(clientId);
      } catch (_) {
        // A failed delete is fail-closed: retain in-memory state for a retry.
      }
    }),
  );
}

async function retireOldCachesIfSafe(): Promise<boolean> {
  const clients = await getWindowClients();
  const liveClientIds = new Set<string>();
  for (const client of clients) {
    if (client.id) liveClientIds.add(client.id);
  }
  for (const clientId of cacheReadyClientIds) {
    if (!liveClientIds.has(clientId)) cacheReadyClientIds.delete(clientId);
  }
  for (const clientId of cacheStatusClientIds) {
    if (!liveClientIds.has(clientId)) cacheStatusClientIds.delete(clientId);
  }
  for (const clientId of retainedCacheVersionsByClientId.keys()) {
    if (!liveClientIds.has(clientId)) retainedCacheVersionsByClientId.delete(clientId);
  }

  if (clients.length > 0) {
    const allClientsReported = clients.every((client) => cacheStatusClientIds.has(client.id));
    if (!allClientsReported) return false;

    const hasUnknownRetainedGeneration = clients.some(
      (client) =>
        !cacheReadyClientIds.has(client.id) && !retainedCacheVersionsByClientId.has(client.id),
    );
    if (hasUnknownRetainedGeneration) return false;
  }

  await deleteRetiredCaches(new Set(retainedCacheVersionsByClientId.values()));
  return true;
}

async function requestClientCacheStatuses(clients?: readonly Client[]): Promise<void> {
  const targets = clients || (await getWindowClients());
  for (const client of targets) {
    try {
      client.postMessage({ type: CACHE_STATUS_REQUEST, cacheVersion: CACHE_VERSION });
    } catch (_) {
      // A client may disappear between matchAll() and postMessage(). Its stale
      // cache remains until the next handshake, which is the safe failure mode.
    }
  }
}

serviceWorker.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Claim first so each existing tab can compare the active controller
      // with the controller under which its current JS was loaded.
      await serviceWorker.clients.claim();
      const clients = await getWindowClients();
      if (clients.length === 0) {
        await deleteRetiredCaches();
        return;
      }

      // Do not delete old hashed chunks while a live room tab is deliberately
      // deferring reload. Cache retirement happens only after every live tab
      // confirms it was loaded under this controller generation.
      await requestClientCacheStatuses(clients);
    })(),
  );
});

function isCacheableRequest(request: Request): boolean {
  if (request.method !== 'GET') return false;

  // Callers use Request.cache=no-store for private/capability-backed media
  // whose URL shape is not guaranteed to live under /api/ or carry a media
  // extension. Bypass the Service Worker entirely so neither an incumbent
  // CacheStorage body nor a new write can weaken that freshness contract.
  if (request.cache === 'no-store') return false;

  const url = new URL(request.url);

  // Range responses are not safe Cache.put candidates across Safari and
  // embedded WebViews. The one exception is the canonical, install-owned
  // 2.4 KiB iOS primer, whose full body is already in APP_SHELL and is served
  // by the dedicated range path below.
  if (request.headers && request.headers.has('range') && !isCanonicalAudioPrimerUrl(url)) {
    return false;
  }

  // Leave cross-origin assets to their own HTTP caches. Returning opaque
  // responses through this worker has broken media previews on Safari and
  // embedded WebViews.
  if (url.origin !== serviceWorker.location.origin) return false;

  const path = url.pathname || '';

  // Never cache backend functions — they return per-request data (e.g.
  // TURN credentials). CacheStorage doesn't honour Cache-Control: no-store,
  // so the only safe move is to skip them entirely from the SW pipeline.
  if (path.startsWith('/api/')) return false;

  // Keep the tiny iOS AudioContext primer available offline despite the media
  // extension exclusion below.
  if (isCanonicalAudioPrimerUrl(url)) return true;

  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  // Exclude common audio/video containers to prevent storage bloat.
  if (
    [
      'mp4',
      'webm',
      'mkv',
      'mp3',
      'wav',
      'ogg',
      'm4a',
      'aac',
      'flac',
      'opus',
      'aif',
      'aiff',
      'caf',
    ].includes(ext)
  )
    return false;

  return true;
}

function isCanonicalAudioPrimerUrl(url: URL): boolean {
  return (
    url.origin === serviceWorker.location.origin &&
    url.pathname === '/dummy_audio.mp3' &&
    url.search === ''
  );
}

function isAudioPrimerRangeRequest(request: Request): boolean {
  return (
    request.method === 'GET' &&
    request.headers &&
    request.headers.has('range') &&
    isCanonicalAudioPrimerUrl(new URL(request.url))
  );
}

function primerRangeHeaders(sourceHeaders: Headers, contentLength: number): Headers {
  const headers = new Headers();
  sourceHeaders.forEach((value, name) => {
    const normalized = name.toLowerCase();
    if (
      normalized === 'content-encoding' ||
      normalized === 'transfer-encoding' ||
      normalized === 'content-length' ||
      normalized === 'content-range'
    ) {
      return;
    }
    headers.set(name, value);
  });
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Length', String(contentLength));
  return headers;
}

interface ByteRange {
  readonly start: number;
  readonly end: number;
}

function parseSingleByteRange(
  value: string | null | undefined,
  totalLength: number,
): ByteRange | null {
  const match = /^bytes=(\d*)-(\d*)$/iu.exec(String(value || '').trim());
  if (!match || totalLength <= 0) return null;
  const startText = match[1] ?? '';
  const endText = match[2] ?? '';
  if (!startText && !endText) return null;

  if (!startText) {
    const suffixLength = Number(endText);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null;
    return {
      start: Math.max(0, totalLength - suffixLength),
      end: totalLength - 1,
    };
  }

  const start = Number(startText);
  const requestedEnd = endText ? Number(endText) : totalLength - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(requestedEnd) ||
    start < 0 ||
    start >= totalLength ||
    requestedEnd < start
  ) {
    return null;
  }
  return { start, end: Math.min(requestedEnd, totalLength - 1) };
}

async function serveAudioPrimerRange(request: Request): Promise<Response> {
  let cached: Response | null | undefined;
  try {
    cached = await caches.match('./dummy_audio.mp3', { cacheName: STATIC_CACHE });
  } catch (_) {
    cached = null;
  }

  if (!cached || cached.status !== 200) {
    try {
      return await fetch(request);
    } catch (_) {
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    }
  }

  let fullBody: ArrayBuffer;
  try {
    fullBody = await cached.arrayBuffer();
  } catch (_) {
    try {
      return await fetch(request);
    } catch (_) {
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    }
  }

  const range = parseSingleByteRange(request.headers.get('range'), fullBody.byteLength);
  if (!range) {
    const headers = primerRangeHeaders(cached.headers, 0);
    headers.set('Content-Range', `bytes */${fullBody.byteLength}`);
    return new Response(null, { status: 416, statusText: 'Range Not Satisfiable', headers });
  }

  const body = fullBody.slice(range.start, range.end + 1);
  const headers = primerRangeHeaders(cached.headers, body.byteLength);
  headers.set('Content-Range', `bytes ${range.start}-${range.end}/${fullBody.byteLength}`);
  return new Response(body, { status: 206, statusText: 'Partial Content', headers });
}

function isRoomNavigation(request: Request): boolean {
  const url = new URL(request.url);
  return url.origin === serviceWorker.location.origin && /^\/\d{6}\/?$/u.test(url.pathname);
}

function hasSensitiveNavigationQuery(request: Request): boolean {
  const url = new URL(request.url);
  if (url.origin !== serviceWorker.location.origin) return false;

  for (const parameter of url.searchParams.keys()) {
    if (SENSITIVE_NAVIGATION_QUERY_PARAMETER.test(parameter)) return true;
  }
  return false;
}

// The installed shells run only the app's own documents: the root, a six-digit
// room, a language's app entry (`/<code>/`, the App Worker's localized app
// route) and the account completion page. Every other same-origin document
// (About, Design System, Admin, History, the blog, legal pages, events,
// translate, sitemap, the screensaver) is its own page, so a slow or failed
// load must never answer with the room App UI.
function isInstalledShellNavigation(request: Request): boolean {
  const url = new URL(request.url);
  if (url.origin !== serviceWorker.location.origin) return false;
  if (url.pathname === '/' || url.pathname === '/index.html') return true;
  if (url.pathname === ACCOUNT_COMPLETION_PATH || isRoomNavigation(request)) return true;
  const languageEntry = /^\/([^/]+)(?:\/index\.html)?\/*$/u.exec(url.pathname.toLowerCase())?.[1];
  return languageEntry !== undefined && APP_LANGUAGE_ENTRY_CODES.has(languageEntry);
}

function canonicalNavigationShell(request: Request): string {
  const url = new URL(request.url);
  return url.origin === serviceWorker.location.origin && url.pathname === ACCOUNT_COMPLETION_PATH
    ? ACCOUNT_COMPLETION_SHELL
    : './index.html';
}

function isImmutableHashedAsset(request: Request): boolean {
  const url = new URL(request.url);
  if (url.origin !== serviceWorker.location.origin || !url.pathname.startsWith('/assets/')) {
    return false;
  }

  // Vite content hashes are eight URL-safe characters. Require the final
  // filename segment so stable files under /assets keep revalidation.
  return /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/.test(url.pathname);
}

async function matchRetiredAsset(request: Request): Promise<Response | null> {
  try {
    const currentMatch = /^v(\d+)$/.exec(CACHE_VERSION);
    if (!currentMatch) return null;
    const currentEpoch = Number(currentMatch[1]);
    const keys = await caches.keys();
    for (const key of keys) {
      const retiredMatch = /^musixquare-(?:static|runtime)-v(\d+)$/.exec(key); // brand-capitalization: allow-technical
      if (!retiredMatch || Number(retiredMatch[1]) >= currentEpoch) continue;
      const cached = await caches.match(request, { cacheName: key });
      if (cached) return cached;
    }
    return null;
  } catch (_) {
    return null;
  }
}

function beginCacheMutation(request: Request): CacheMutationTicket {
  const url = new URL(request.url);
  url.hash = '';
  const key = `GET ${url.href}`;
  let state = cacheMutationStatesByUrl.get(key);
  if (!state) {
    state = {
      nextRequestSequence: 1,
      latestNoStoreSequence: 0,
      latestCommittedCacheSequence: 0,
      activeTickets: 0,
      pendingMutations: 0,
      tail: Promise.resolve(),
    };
    cacheMutationStatesByUrl.set(key, state);
  }
  const ticket: CacheMutationTicket = {
    key,
    sequence: state.nextRequestSequence,
    state,
    finished: false,
  };
  state.nextRequestSequence += 1;
  state.activeTickets += 1;
  return ticket;
}

function queueCacheMutation(
  ticket: CacheMutationTicket,
  mutation: () => Promise<void>,
): Promise<void> {
  let mutationResult: Promise<void>;
  if (ticket.state.pendingMutations === 0) {
    // Preserve the existing eager first-write behavior: invoking an async
    // mutation directly lets CacheStorage.open() start before the page begins
    // consuming the returned response. Later mutations still join the lane.
    try {
      mutationResult = mutation();
    } catch (error) {
      mutationResult = Promise.reject(error);
    }
  } else {
    mutationResult = ticket.state.tail.then(mutation);
  }
  ticket.state.pendingMutations += 1;
  // A failed best-effort cache operation must not poison later mutations for
  // this URL. The caller still observes the original result at its existing
  // error boundary, while subsequent work follows a fulfilled lane tail.
  ticket.state.tail = mutationResult
    .catch(() => undefined)
    .then(() => {
      ticket.state.pendingMutations = Math.max(0, ticket.state.pendingMutations - 1);
    });
  return mutationResult;
}

function finishCacheMutation(ticket: CacheMutationTicket): void {
  if (ticket.finished) return;
  ticket.finished = true;
  ticket.state.activeTickets = Math.max(0, ticket.state.activeTickets - 1);
  if (ticket.state.activeTickets !== 0) return;

  const settledTail = ticket.state.tail;
  void settledTail.then(
    () => {
      if (
        ticket.state.activeTickets === 0 &&
        ticket.state.tail === settledTail &&
        cacheMutationStatesByUrl.get(ticket.key) === ticket.state
      ) {
        cacheMutationStatesByUrl.delete(ticket.key);
      }
    },
    () => undefined,
  );
}

async function cacheResponse(
  cacheName: string,
  request: Request,
  response: Response,
  ticket: CacheMutationTicket,
): Promise<void> {
  try {
    const allowsStorage = responseAllowsCacheStorage(response);
    // Clone before the first await. The response may be returned to and
    // consumed by the page while CacheStorage.open() is still pending.
    const cacheCopy = allowsStorage ? response.clone() : null;
    if (!allowsStorage) {
      ticket.state.latestNoStoreSequence = Math.max(
        ticket.state.latestNoStoreSequence,
        ticket.sequence,
      );
    }
    await queueCacheMutation(ticket, async () => {
      if (!allowsStorage) {
        // A newer request may already have committed a cacheable replacement
        // while this older no-store response was still in flight. Preserve
        // request order: the older revocation must not delete newer state.
        // Failed cache puts never advance this fence, so no-store remains the
        // fail-closed winner when the newer response was not persisted.
        if (ticket.sequence < ticket.state.latestCommittedCacheSequence) return;
        // A URL can change from cacheable to no-store without changing its
        // identity. Retire the prior body so cache-first assets and offline
        // navigation fallback cannot keep exposing the superseded response.
        await deleteCachedResponseEverywhere(cacheName, request);
        return;
      }
      // A later request for this URL has already observed a revoking no-store
      // response. An older response that arrived late must not resurrect it.
      if (
        ticket.sequence <= ticket.state.latestNoStoreSequence ||
        ticket.sequence < ticket.state.latestCommittedCacheSequence
      )
        return;
      const cache = await caches.open(cacheName);
      await cache.put(request, cacheCopy!);
      ticket.state.latestCommittedCacheSequence = Math.max(
        ticket.state.latestCommittedCacheSequence,
        ticket.sequence,
      );
    });
  } catch (_) {
    // Cache writes are best-effort, but the promise is still kept alive by
    // the fetch event so a successful write cannot be abandoned mid-flight.
  }
}

async function updateCacheFromNetworkResponse(
  cacheName: string,
  request: Request,
  response: Response | null,
  ticket: CacheMutationTicket,
): Promise<void> {
  try {
    // Partial responses must never replace a complete cached body.
    if (!response || response.status === 206) return;

    // A denial/removal response can carry no-store as the origin revokes a URL.
    // Purge the former body before the normal success/cacheability gate so a
    // cached 200 cannot survive a fresh 401/404/410 response.
    if (!responseAllowsCacheStorage(response)) {
      await cacheResponse(cacheName, request, response, ticket);
      return;
    }

    if (!response.ok && response.type !== 'opaque') return;
    await cacheResponse(cacheName, request, response, ticket);
  } finally {
    finishCacheMutation(ticket);
  }
}

function scheduleNetworkCacheUpdate(
  cacheName: string,
  request: Request,
  networkResponse: Promise<Response | null>,
): Promise<void> {
  // Reserve the sequence synchronously, before the network settles, so a late
  // response from an older request cannot be mistaken for newer cache state.
  const ticket = beginCacheMutation(request);
  return networkResponse.then(
    (response) => updateCacheFromNetworkResponse(cacheName, request, response, ticket),
    () => updateCacheFromNetworkResponse(cacheName, request, null, ticket),
  );
}

async function deleteCachedResponseEverywhere(
  primaryCacheName: string,
  request: Request,
): Promise<void> {
  let knownCacheNames: string[] = [];
  try {
    knownCacheNames = await caches.keys();
  } catch (_) {
    // Still attempt the active cache below.
  }

  const primaryFamily = ownedCacheFamily(primaryCacheName);
  if (!primaryFamily) return;
  const currentEpoch = cacheVersionEpoch(CACHE_VERSION);
  if (currentEpoch === null) return;

  const installOwned = isInstallOwnedAppShellRequest(request);
  const families = new Set<OwnedCacheFamily>(installOwned ? ['runtime'] : ['static', 'runtime']);
  const currentCacheNames = [STATIC_CACHE, RUNTIME_CACHE];
  const cacheNames = new Set(
    [...currentCacheNames, ...knownCacheNames].filter((cacheName) => {
      const identity = ownedCacheIdentity(cacheName);
      return identity !== null && identity.epoch <= currentEpoch && families.has(identity.family);
    }),
  );
  await Promise.all(
    [...cacheNames].map(async (cacheName) => {
      try {
        const cache = await caches.open(cacheName);
        // A revocation applies to every stored Vary variant of this URL, not
        // only the request headers that happened to receive the no-store reply.
        await cache.delete(request, { ignoreVary: true });
      } catch (_) {
        // Try every generation even if one retired cache is unavailable.
      }
    }),
  );
}

type OwnedCacheFamily = 'static' | 'runtime' | 'optional';

function cacheVersionEpoch(version: string): number | null {
  const match = /^v(\d+)$/u.exec(version);
  if (!match) return null;
  const epoch = Number(match[1]);
  return Number.isSafeInteger(epoch) ? epoch : null;
}

function ownedCacheIdentity(cacheName: string): { family: OwnedCacheFamily; epoch: number } | null {
  const match = /^musixquare-(static|runtime|optional)-(v\d+)$/u.exec(cacheName); // brand-capitalization: allow-technical
  if (!match) return null;
  const epoch = cacheVersionEpoch(match[2]!);
  if (epoch === null) return null;
  return { family: match[1] as OwnedCacheFamily, epoch };
}

function ownedCacheFamily(cacheName: string): OwnedCacheFamily | null {
  return ownedCacheIdentity(cacheName)?.family ?? null;
}

function isInstallOwnedAppShellRequest(request: Request): boolean {
  const requestUrl = new URL(request.url).href;
  return APP_SHELL.some((asset) => {
    try {
      return new URL(asset, serviceWorker.location.href).href === requestUrl;
    } catch (_) {
      return false;
    }
  });
}

function fetchCompleteResponseWithTimeout(
  request: Request,
  timeoutMs: number,
  onHeaders?: (response: Response) => void,
): Promise<Response> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timeoutId: number | undefined;
  let removeRequestAbortListener: () => void = () => undefined;
  let abandoned = false;
  let response: Response | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

  const cancelBody = (): void => {
    // Cancelling one tee branch can wait for its sibling. Cancel both without
    // awaiting either promise so cleanup cannot delay the cached fallback.
    try {
      if (reader) reader.cancel().catch(() => undefined);
    } catch (_) {
      /* cancellation is best effort */
    }
    try {
      if (response?.body) response.body.cancel().catch(() => undefined);
    } catch (_) {
      /* cancellation is best effort */
    }
  };

  if (controller && request.signal) {
    // Avoid AbortSignal.reason here: older WebKit releases support aborting a
    // fetch but do not expose the reason property consistently.
    const abortFromRequest = () => controller.abort();
    if (request.signal.aborted) abortFromRequest();
    else {
      request.signal.addEventListener('abort', abortFromRequest, { once: true });
      removeRequestAbortListener = () =>
        request.signal.removeEventListener('abort', abortFromRequest);
    }
  }

  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      abandoned = true;
      try {
        controller?.abort();
      } catch (_) {
        /* an already-settled fetch needs no further cancellation */
      }
      cancelBody();
      reject(new Error('NETWORK_BODY_TIMEOUT'));
    }, timeoutMs);
  });
  const network = (
    controller ? fetch(request, { signal: controller.signal }) : fetch(request)
  ).then(async (received) => {
    response = received;
    if (abandoned) {
      cancelBody();
      throw new Error('NETWORK_BODY_TIMEOUT');
    }
    onHeaders?.(received);
    // fetch resolves at headers. Drain a clone before committing the response
    // so an incomplete body still reaches the caller's bounded fallback.
    // Return the original Response to retain its URL, redirect, status and
    // header semantics. The original tee buffers this cacheable body; the
    // probe discards chunks instead of allocating a second complete copy.
    reader = received.clone().body?.getReader();
    if (reader) {
      try {
        while (!(await reader.read()).done) {
          if (abandoned) throw new Error('NETWORK_BODY_TIMEOUT');
        }
      } finally {
        reader.releaseLock();
        reader = undefined;
      }
    }
    return received;
  });

  return Promise.race([network, timeout])
    .catch((error: unknown) => {
      abandoned = true;
      cancelBody();
      throw error;
    })
    .finally(() => {
      clearTimeout(timeoutId);
      removeRequestAbortListener();
    });
}

async function matchActiveNavigationShell(request: Request): Promise<Response | null> {
  try {
    // Only the active cache generation is safe for HTML. Falling through to an
    // unrestricted caches.match() can combine a retired index with current
    // stable assets while an update-aware room tab is still alive.
    if (!isRoomNavigation(request) && !hasSensitiveNavigationQuery(request)) {
      const cachedNavigation = await caches.match(request, { cacheName: RUNTIME_CACHE });
      if (cachedNavigation) return cachedNavigation;
    }
    return (
      (await caches.match(canonicalNavigationShell(request), { cacheName: STATIC_CACHE })) || null
    );
  } catch (_) {
    return null;
  }
}

// The worker's own copy of a response for CacheStorage, read under a deadline.
// The page keeps the original response with no limit; only this copy is
// cancelled, so a stalled body cannot hold the fetch event (and with it an
// approved update) open. A response whose cache step reads only its headers
// (partial, not OK, or a no-store revocation) passes through unchanged. Call
// it from a reaction registered before the page's, so the clone comes first.
async function readCacheCopyWithin(
  response: Response,
  timeoutMs: number,
): Promise<Response | null> {
  if (response.status === 206 || !response.ok || !responseAllowsCacheStorage(response)) {
    return response;
  }
  const copy = response.clone();
  const reader = copy.body?.getReader();
  if (!reader) return copy;
  const chunks: Uint8Array[] = [];
  let length = 0;
  let timeoutId: number | undefined;
  const deadline = new Promise<false>((resolve) => {
    timeoutId = setTimeout(() => resolve(false), timeoutMs);
  });
  const drained = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return true;
      chunks.push(value);
      length += value.byteLength;
    }
  })().catch(() => false);
  const complete = await Promise.race([drained, deadline]);
  clearTimeout(timeoutId);
  if (!complete) {
    // Cancelling this tee branch leaves the page's branch reading.
    reader.cancel().catch(() => undefined);
    return null;
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

async function matchVisitedPublicDocument(request: Request): Promise<Response | null> {
  // Only this page's own copy from the active generation, never another document.
  if (hasSensitiveNavigationQuery(request)) return null;
  try {
    return (await caches.match(request, { cacheName: RUNTIME_CACHE })) || null;
  } catch (_) {
    return null;
  }
}

function offlinePageResponse(): Response {
  return new Response(OFFLINE_PAGE, {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// A public document loads like an uncontrolled page: no navigation deadline and
// no shell substitution. Only a failed network falls back to the page's own
// visited copy; without one the page says that there is no internet. The
// worker's own copy for the cache keeps the navigation deadline, so its work
// still ends in time.
function respondWithPublicDocument(event: FetchEvent, request: Request): void {
  const networkResponse = fetch(request);
  const visitedCopy = matchVisitedPublicDocument(request);
  const cacheUpdate = hasSensitiveNavigationQuery(request)
    ? networkResponse.then(
        () => undefined,
        () => undefined,
      )
    : scheduleNetworkCacheUpdate(
        RUNTIME_CACHE,
        request,
        networkResponse.then((response) =>
          readCacheCopyWithin(response, NAVIGATION_NETWORK_TIMEOUT_MS),
        ),
      );
  // Registered while the fetch event is still dispatching, as for app documents.
  const navigationStateUpdate = networkResponse.then(
    () => undefined,
    async () => {
      const fallback = await visitedCopy;
      const resultingClientId = event.resultingClientId;
      if (fallback && resultingClientId) {
        await recordCachedNavigationState(resultingClientId);
      }
    },
  );
  event.waitUntil(Promise.all([cacheUpdate, navigationStateUpdate]));
  event.respondWith(
    (async () => {
      try {
        return await networkResponse;
      } catch (_) {
        const fallback = await visitedCopy;
        return fallback ? markCachedNavigationResponse(fallback) : offlinePageResponse();
      }
    })(),
  );
}

function markCachedNavigationResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Musixquare-Navigation-Source', 'cache-fallback');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function matchActiveStaticAsset(request: Request): Promise<Response | null> {
  try {
    return (
      (await caches.match(request, { cacheName: STATIC_CACHE })) ||
      (await caches.match(request, { cacheName: RUNTIME_CACHE })) ||
      null
    );
  } catch (_) {
    // A browser can deny CacheStorage after this worker was installed. Keep
    // public static assets reachable through the ordinary network fallback.
    return null;
  }
}

// Network-first for navigations, cache-first for static assets
serviceWorker.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!isCacheableRequest(request)) return;

  if (isAudioPrimerRangeRequest(request)) {
    event.respondWith(serveAudioPrimerRange(request));
    return;
  }

  // Navigation (HTML). The app's own documents are network-first with a bounded
  // deadline and the installed shell; every other page loads like an
  // uncontrolled page and never turns into the room App UI.
  if (request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')) {
    if (!isInstalledShellNavigation(request)) {
      respondWithPublicDocument(event, request);
      return;
    }
    const networkResponse = fetchCompleteResponseWithTimeout(
      request,
      NAVIGATION_NETWORK_TIMEOUT_MS,
    );
    // Start CacheStorage lookup while the radio fetch is in flight. If the
    // timeout wins, the already-resolved active shell can paint immediately.
    const cachedShell = matchActiveNavigationShell(request);
    // Six-digit room URLs all execute the installed SPA shell. Their online
    // responses differ only in invite metadata, so storing each URL creates
    // duplicate cache entries. index.html is already the canonical offline
    // shell in APP_SHELL.
    const cacheUpdate =
      isRoomNavigation(request) || hasSensitiveNavigationQuery(request)
        ? networkResponse.then(
            () => undefined,
            () => undefined,
          )
        : scheduleNetworkCacheUpdate(RUNTIME_CACHE, request, networkResponse);

    // Register background work while the fetch event is still dispatching.
    // Calling waitUntil only after an awaited cache/network lookup is not
    // portable, and leaving Cache.put unchained lets the worker be suspended
    // before the offline fallback is actually written.
    const navigationStateUpdate = networkResponse.then(
      () => undefined,
      async () => {
        const fallback = await cachedShell;
        const resultingClientId = event.resultingClientId;
        if (fallback && resultingClientId) {
          await recordCachedNavigationState(resultingClientId);
        }
      },
    );
    event.waitUntil(Promise.all([cacheUpdate, navigationStateUpdate]));
    event.respondWith(
      (async () => {
        try {
          // Cache population runs under waitUntil and does not delay the
          // network response returned to the navigation.
          return await networkResponse;
        } catch (_) {
          const fallback = await cachedShell;
          return fallback ? markCachedNavigationResponse(fallback) : offlinePageResponse();
        }
      })(),
    );
    return;
  }

  // Content-hashed assets are immutable. Do not re-fetch and rewrite them on
  // every hit. Search retired generations as a final fallback so a room tab
  // that deliberately deferred reload can still import its old lazy chunks.
  if (isImmutableHashedAsset(request)) {
    const cachedResponse = (async () => {
      return (await matchActiveStaticAsset(request)) || (await matchRetiredAsset(request)) || null;
    })();
    const networkResponse = cachedResponse.then((cached) => {
      if (cached) return null;
      return fetchPastStoredMiss(request).catch(() => null);
    });
    const cacheUpdate = scheduleNetworkCacheUpdate(STATIC_CACHE, request, networkResponse);
    event.waitUntil(cacheUpdate);
    event.respondWith(
      (async () => {
        const cached = await cachedResponse;
        if (cached) return cached;
        const fresh = await networkResponse;
        return fresh || new Response('Offline', { status: 503, statusText: 'Offline' });
      })(),
    );
    return;
  }

  // Stable same-origin static: use only the active generation cache before
  // revalidating. A retired cache is a last-resort offline fallback, never a
  // normal cache miss response: otherwise the first request after an update
  // can combine the new HTML/JS generation with an old stable CSS or icon.
  // A cached copy answers at once and is revalidated in the background within
  // STATIC_REVALIDATION_TIMEOUT_MS. A miss is the page's own load (a public
  // page's CSS or JS right after an update): it reaches the page whenever the
  // network delivers it, and only the worker's copy for the cache keeps that
  // bound.
  const activeCached = matchActiveStaticAsset(request);
  let resolveCacheResponse!: (response: Response | null | PromiseLike<Response | null>) => void;
  const cacheResponse = new Promise<Response | null>((resolve) => {
    resolveCacheResponse = resolve;
  });
  const networkResponse = activeCached.then((cached) => {
    if (!cached) {
      const fresh = fetch(request).catch(() => null);
      resolveCacheResponse(
        fresh.then((response) =>
          response ? readCacheCopyWithin(response, STATIC_REVALIDATION_TIMEOUT_MS) : null,
        ),
      );
      return fresh;
    }
    const revalidated = fetchCompleteResponseWithTimeout(
      request,
      STATIC_REVALIDATION_TIMEOUT_MS,
      (response) => {
        // Revocation is authoritative at headers, even if its body stalls.
        // Keep the normal request-order fence without caching partial bodies.
        if (response.status !== 206 && !responseAllowsCacheStorage(response)) {
          resolveCacheResponse(response);
        }
      },
    ).catch(() => null);
    revalidated.then(resolveCacheResponse, () => resolveCacheResponse(null));
    return revalidated;
  });
  const cacheUpdate = scheduleNetworkCacheUpdate(STATIC_CACHE, request, cacheResponse);
  event.waitUntil(cacheUpdate);
  event.respondWith(
    (async () => {
      const cached = await activeCached;
      if (cached) return cached;

      const fresh = await networkResponse;
      if (fresh) return fresh;

      // A live tab that deliberately deferred reload may still need a stable
      // asset from its retired generation while truly offline. The helper
      // restricts lookup to owned generations older than this worker.
      return (
        (await matchRetiredAsset(request)) ||
        new Response('Offline', { status: 503, statusText: 'Offline' })
      );
    })(),
  );
});
