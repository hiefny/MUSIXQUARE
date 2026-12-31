import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import {
  PRODUCTION_API_PROXY_PATHS,
  collectProRoomRuntimeUrls,
  collectStaticAppEntryAssets,
  createViteConfig,
  injectBuildEntryAssets,
  isExpectedPlaylistImportOverlapWarning,
  pageAliasTarget,
  productionApiProxyEnabled,
} from '../../../vite.config.ts';
import {
  CLASSIC_RUNTIME_ASSETS,
  compileClassicRuntimeAsset,
} from '../../../scripts/classic-runtime-assets.ts';
import {
  collectActiveStartupAssets,
  collectRenderedWorkerAssets,
  parseServiceWorkerAppShell,
} from '../../../scripts/service-worker-app-shell-guard-lib.mts';
import { SERVICE_WORKER_CACHE_VERSION } from '../../../scripts/service-worker-asset.ts';

type DevMiddleware = (
  request: { method?: string; url?: string },
  response: {
    statusCode: number;
    setHeader(name: string, value: string): void;
    end(body?: string): void;
  },
  next: () => void,
) => void;

function failClosedMiddleware(
  env: Record<string, string | undefined>,
  surface: 'dev' | 'preview' = 'dev',
): DevMiddleware | null {
  const config = createViteConfig(env);
  const plugin = (config.plugins || []).find(
    (candidate) =>
      candidate &&
      typeof candidate === 'object' &&
      !Array.isArray(candidate) &&
      'name' in candidate &&
      candidate.name === 'fail-closed-dev-api',
  ) as { configureServer?: unknown; configurePreviewServer?: unknown } | undefined;
  if (!plugin) {
    throw new Error('fail-closed-dev-api plugin is missing');
  }

  let middleware: DevMiddleware | null = null;
  const configure = (surface === 'preview'
    ? plugin.configurePreviewServer
    : plugin.configureServer) as unknown as (server: {
    middlewares: { use(value: DevMiddleware): void };
  }) => void;
  configure({ middlewares: { use: (value) => (middleware = value) } });
  return middleware;
}

function invoke(middleware: DevMiddleware, url: string, method = 'GET') {
  const headers = new Map<string, string>();
  let body: string | undefined;
  const next = vi.fn();
  const response = {
    statusCode: 200,
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
    },
    end(value?: string) {
      body = value;
    },
  };
  middleware({ method, url }, response, next);
  return { body, headers, next, response };
}

type StatusFixtureMiddleware = (
  request: { method?: string; url?: string; headers: { referer?: string } },
  response: {
    statusCode: number;
    setHeader(name: string, value: string): void;
    end(body?: string): void;
  },
  next: () => void,
) => void;

interface StatusFixturePlugin {
  apply?: unknown;
  configureServer(server: { middlewares: { use(value: StatusFixtureMiddleware): void } }): void;
  configurePreviewServer?: unknown;
}

function statusFixturePlugin(env: Record<string, string | undefined>): StatusFixturePlugin {
  const plugin = (createViteConfig(env).plugins || []).find(
    (candidate) =>
      candidate &&
      typeof candidate === 'object' &&
      !Array.isArray(candidate) &&
      'name' in candidate &&
      candidate.name === 'dev-status-fixtures',
  ) as StatusFixturePlugin | undefined;
  if (!plugin) {
    throw new Error('dev-status-fixtures plugin is missing');
  }
  return plugin;
}

function statusFixtureMiddleware(
  env: Record<string, string | undefined>,
): StatusFixtureMiddleware | null {
  let middleware: StatusFixtureMiddleware | null = null;
  statusFixturePlugin(env).configureServer({
    middlewares: { use: (value) => (middleware = value) },
  });
  return middleware;
}

interface StatusFixtureResult {
  readonly body: string | undefined;
  readonly headers: Map<string, string>;
  readonly passedOn: boolean;
  readonly statusCode: number;
}

/** Settles once the middleware answers or passes the request on (it reads files). */
function invokeStatusFixture(
  middleware: StatusFixtureMiddleware,
  url: string,
  { method = 'GET', referer }: { method?: string; referer?: string } = {},
): Promise<StatusFixtureResult> {
  return new Promise((settle) => {
    const headers = new Map<string, string>();
    const response = {
      statusCode: 200,
      setHeader(name: string, value: string) {
        headers.set(name.toLowerCase(), value);
      },
      end(body?: string) {
        settle({ body, headers, passedOn: false, statusCode: response.statusCode });
      },
    };
    middleware({ method, url, headers: referer === undefined ? {} : { referer } }, response, () =>
      settle({ body: undefined, headers, passedOn: true, statusCode: response.statusCode }),
    );
  });
}

describe('Vite local API safety', () => {
  it('embeds the canonical app and cache identities in the executing client build', async () => {
    const manifest = JSON.parse(await readFile(resolve('package.json'), 'utf8')) as {
      version: string;
    };
    expect(createViteConfig({}).define).toMatchObject({
      __MXQR_APP_VERSION__: JSON.stringify(manifest.version),
      __MXQR_BUILD_CACHE_VERSION__: JSON.stringify(SERVICE_WORKER_CACHE_VERSION),
    });
  });

  it.each(['privacy', 'terms', 'faq', 'developers', 'sitemap', 'status'])(
    'serves flattened %s output through the actual preview alias middleware',
    (page) => {
      const plugins = createViteConfig({}).plugins || [];
      const pluginNamed = (name: string) =>
        plugins.find(
          (candidate) =>
            candidate &&
            typeof candidate === 'object' &&
            !Array.isArray(candidate) &&
            'name' in candidate &&
            candidate.name === name,
        );
      const flatten = pluginNamed('flatten-workshop-html') as unknown as {
        generateBundle(
          options: object,
          bundle: Record<string, { source: string; fileName: string; type: string }>,
        ): void;
      };
      const authored = `.workshop/${page}/${page}.html`;
      const bundle = {
        [authored]: { type: 'asset', fileName: authored, source: `<title>${page}</title>` },
      };
      flatten.generateBundle.call(
        {
          ...flatten,
          emitFile(asset: { source: string; fileName: string; type: string }) {
            bundle[asset.fileName] = asset;
            return asset.fileName;
          },
        },
        {},
        bundle,
      );
      expect(bundle[authored]).toBeUndefined();
      const aliases = pluginNamed('dev-page-aliases') as {
        configureServer(server: { middlewares: { use(value: DevMiddleware): void } }): void;
        configurePreviewServer(server: { middlewares: { use(value: DevMiddleware): void } }): void;
      };
      for (const surface of ['configureServer', 'configurePreviewServer'] as const) {
        let middleware: DevMiddleware | undefined;
        aliases[surface]({
          middlewares: {
            use(value) {
              middleware = value;
            },
          },
        });
        expect(middleware).toBeDefined();
        for (const pathname of [`/${page}`, `/${page}.html`, `/${page.toUpperCase()}/`]) {
          const request = { url: `${pathname}?fixture=1` };
          const next = vi.fn();
          middleware!(request, { statusCode: 200, setHeader() {}, end() {} }, next);
          expect(next).toHaveBeenCalledOnce();
          if (surface === 'configurePreviewServer') {
            expect(request.url).toBe(`/${page}.html?fixture=1`);
            expect(bundle[request.url.slice(1).split('?')[0]!]?.source).toBe(
              `<title>${page}</title>`,
            );
          } else {
            expect(request.url).toBe(`/${authored}?fixture=1`);
          }
        }
        for (const url of ['/123456', '/not-a-page', '/assets/example.js']) {
          const request = { url };
          const next = vi.fn();
          middleware!(request, { statusCode: 200, setHeader() {}, end() {} }, next);
          expect(request.url).toBe(url);
          expect(next).toHaveBeenCalledOnce();
        }
      }
    },
  );

  it.each([
    ['/blog', '/blog/index.html'],
    ['/history', '/history/index.html'],
    ['/changelog', '/history/index.html'],
    ['/roadmap', '/history/index.html'],
    ['/designsystem', '/designsystem/index.html'],
    ['/designsystem/loading', '/designsystem/loading.html'],
    ['/events/example', '/events/index.html'],
    ['/events/example/1', '/events/index.html'],
  ])('keeps public static alias %s identical in development and preview', (route, target) => {
    expect(pageAliasTarget(`${route}?fixture=1`)).toBe(`${target}?fixture=1`);
    expect(pageAliasTarget(`${route}?fixture=1`, true)).toBe(`${target}?fixture=1`);
  });

  it('maps localized app and About routes to source and built counterparts', () => {
    expect(pageAliasTarget('/en/?campaign=launch')).toBe('/index.html?campaign=launch');
    expect(pageAliasTarget('/en/?campaign=launch', true)).toBe('/index.html?campaign=launch');
    expect(pageAliasTarget('/ko/?campaign=launch')).toBe('/index.html?campaign=launch');
    expect(pageAliasTarget('/ko/about?campaign=launch')).toBe(
      '/.workshop/landing/landing.html?campaign=launch',
    );
    expect(pageAliasTarget('/ko/?campaign=launch', true)).toBe('/ko/index.html?campaign=launch');
    expect(pageAliasTarget('/ko/about?campaign=launch', true)).toBe(
      '/ko/about.html?campaign=launch',
    );
    expect(pageAliasTarget('/about', true)).toBe('/about.html');
    expect(pageAliasTarget('/en/about?campaign=launch')).toBe(
      '/.workshop/landing/landing.html?campaign=launch',
    );
    expect(pageAliasTarget('/en/about?campaign=launch', true)).toBe('/about.html?campaign=launch');
    expect(pageAliasTarget('/123456')).toBeNull();
  });

  it('keeps the local Worker guide aligned with the loopback fail-closed contract', async () => {
    const guide = (await readFile(resolve('docs/local-worker-integration.md'), 'utf8')).replace(
      /\s+/g,
      ' ',
    );

    expect(guide).toContain('browser API clients also fail closed on loopback by default');
    expect(guide).toContain(
      'VITE_MUSIXQUARE_ALLOW_LOCAL_PRODUCTION_API_FALLBACK` resolves to the exact `true` string after trim/case normalization',
    );
    expect(guide).toContain('E2E builds ignore that implicit fallback flag');
    expect(guide).toContain(
      'Public production and staging origins retain their canonical fallback',
    );
    expect(guide).not.toContain(
      'In every build mode, the PRO facade uses its canonical production endpoint',
    );
    expect(guide).not.toContain(
      'TURN and Realtime paths try the local relative route first and then',
    );
  });

  it('keeps production API proxying disabled unless the exact opt-in is true', () => {
    expect(productionApiProxyEnabled({})).toBe(false);
    expect(productionApiProxyEnabled({ MUSIXQUARE_DEV_PROXY_PRODUCTION_API: 'false' })).toBe(false);
    expect(productionApiProxyEnabled({ MUSIXQUARE_DEV_PROXY_PRODUCTION_API: '1' })).toBe(false);
    expect(productionApiProxyEnabled({ MUSIXQUARE_DEV_PROXY_PRODUCTION_API: ' TRUE ' })).toBe(true);
    expect(createViteConfig({}).server?.proxy).toBeUndefined();
  });

  it.each(PRODUCTION_API_PROXY_PATHS)('fails closed before SPA fallback for %s', (pathname) => {
    const middleware = failClosedMiddleware({});
    expect(middleware).not.toBeNull();
    const result = invoke(middleware!, `${pathname}?local-safety=1`);

    expect(result.next).not.toHaveBeenCalled();
    expect(result.response.statusCode).toBe(503);
    expect(result.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(JSON.parse(result.body || '{}')).toMatchObject({
      error: 'LOCAL_API_PROXY_DISABLED',
    });
  });

  it('leaves unrelated local routes to the Vite middleware chain', () => {
    const middleware = failClosedMiddleware({});
    expect(middleware).not.toBeNull();
    const result = invoke(middleware!, '/about?local=1');

    expect(result.next).toHaveBeenCalledOnce();
    expect(result.response.statusCode).toBe(200);
    expect(result.body).toBeUndefined();
  });

  it('fails closed for unconfigured local API routes instead of serving the SPA', () => {
    const middleware = failClosedMiddleware({});
    expect(middleware).not.toBeNull();
    const result = invoke(middleware!, '/api/announcement/current');

    expect(result.next).not.toHaveBeenCalled();
    expect(result.response.statusCode).toBe(503);
    expect(JSON.parse(result.body || '{}')).toMatchObject({
      error: 'LOCAL_API_NOT_CONFIGURED',
    });
  });

  it.each([
    '/api/get-turn-config',
    '/api/cloudflare-realtime',
    '/api/pro-room/v1/rooms/000001/bootstrap',
  ])('keeps the loopback network fallback boundary on a same-origin 503 for %s', (pathname) => {
    const middleware = failClosedMiddleware({});
    expect(middleware).not.toBeNull();
    const result = invoke(middleware!, `${pathname}?local-safety=1`);

    expect(result.next).not.toHaveBeenCalled();
    expect(result.response.statusCode).toBe(503);
    expect(result.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(JSON.parse(result.body || '{}')).toEqual({
      error: 'LOCAL_API_NOT_CONFIGURED',
      message: 'This API route needs an explicit local mock or Worker backend.',
    });
  });

  it('installs the same fail-closed API boundary on Vite preview', () => {
    const middleware = failClosedMiddleware(
      { MUSIXQUARE_DEV_PROXY_PRODUCTION_API: 'true' },
      'preview',
    );
    expect(middleware).not.toBeNull();

    const unconfigured = invoke(middleware!, '/api/pro-room/v1/rooms/000001/bootstrap');
    expect(unconfigured.next).not.toHaveBeenCalled();
    expect(unconfigured.response.statusCode).toBe(503);
    expect(JSON.parse(unconfigured.body || '{}')).toMatchObject({
      error: 'LOCAL_API_NOT_CONFIGURED',
    });

    const devProxyOnly = invoke(middleware!, '/api/security-config');
    expect(devProxyOnly.next).not.toHaveBeenCalled();
    expect(devProxyOnly.response.statusCode).toBe(503);
    expect(JSON.parse(devProxyOnly.body || '{}')).toMatchObject({
      error: 'LOCAL_API_PROXY_DISABLED',
    });
  });

  it('installs the five production proxies only after explicit opt-in', () => {
    const config = createViteConfig({ MUSIXQUARE_DEV_PROXY_PRODUCTION_API: 'true' });
    const proxy = config.server?.proxy;

    expect(Object.keys(proxy || {})).toEqual(PRODUCTION_API_PROXY_PATHS);
    expect([...PRODUCTION_API_PROXY_PATHS]).toEqual([
      '/api/security-config',
      '/api/capability-token',
      '/api/capability-challenge',
      '/api/youtube-search',
      '/api/youtube-playlist-manifest',
    ]);
    for (const pathname of PRODUCTION_API_PROXY_PATHS) {
      expect(proxy?.[pathname]).toMatchObject({
        target: 'https://musixquare.com',
        changeOrigin: true,
        secure: true,
      });
    }
    const middleware = failClosedMiddleware({ MUSIXQUARE_DEV_PROXY_PRODUCTION_API: 'true' });
    expect(middleware).not.toBeNull();
    const proxied = invoke(middleware!, '/api/security-config');
    expect(proxied.next).toHaveBeenCalledOnce();

    const playlistManifest = invoke(
      middleware!,
      '/api/youtube-playlist-manifest?playlistId=PL_VALID_01',
    );
    expect(playlistManifest.next).toHaveBeenCalledOnce();

    // The App Worker no longer serves the playlist entry route of Apps up to
    // 8.10.9 (old-version removal train 2, W-4), so the dev proxy no longer
    // forwards it either: it is an unconfigured local route.
    const playlistEntry = invoke(middleware!, '/api/youtube-playlist-entry?playlistId=PL_VALID_01');
    expect(playlistEntry.next).not.toHaveBeenCalled();
    expect(playlistEntry.response.statusCode).toBe(503);
    expect(JSON.parse(playlistEntry.body || '{}')).toMatchObject({
      error: 'LOCAL_API_NOT_CONFIGURED',
    });

    const siblingPrefix = invoke(middleware!, '/api/security-config-backup');
    expect(siblingPrefix.next).not.toHaveBeenCalled();
    expect(siblingPrefix.response.statusCode).toBe(503);
    expect(JSON.parse(siblingPrefix.body || '{}')).toMatchObject({
      error: 'LOCAL_API_NOT_CONFIGURED',
    });

    const localOnly = invoke(middleware!, '/api/announcement/current');
    expect(localOnly.next).not.toHaveBeenCalled();
    expect(localOnly.response.statusCode).toBe(503);
  });
});

describe('Vite dev status fixtures', () => {
  const FLAG = 'MXQR_DEV_STATUS_FIXTURES';
  const STATUS_PAGE = 'http://localhost:5173/status';

  it.each([{}, { [FLAG]: 'false' }, { [FLAG]: '1' }, { [FLAG]: 'TRUE' }])(
    'keeps /api/status failing closed unless the flag is exactly true (%j)',
    (env) => {
      expect(statusFixtureMiddleware(env)).toBeNull();

      const middleware = failClosedMiddleware(env);
      expect(middleware).not.toBeNull();
      const result = invoke(middleware!, '/api/status');
      expect(result.next).not.toHaveBeenCalled();
      expect(result.response.statusCode).toBe(503);
      expect(result.headers.get('cache-control')).toBe('no-store');
      expect(JSON.parse(result.body || '{}')).toMatchObject({
        error: 'LOCAL_API_NOT_CONFIGURED',
      });
    },
  );

  it('answers /api/status from the fixture the page named, with no-store', async () => {
    const middleware = statusFixtureMiddleware({ [FLAG]: 'true' });
    expect(middleware).not.toBeNull();
    const fixture = await readFile(resolve('e2e/fixtures/status/ok.json'), 'utf8');

    const result = await invokeStatusFixture(middleware!, '/api/status', {
      referer: `${STATUS_PAGE}?fixture=ok`,
    });
    expect(result.passedOn).toBe(false);
    expect(result.statusCode).toBe(200);
    expect(result.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(result.body).toBe(fixture);
    expect(JSON.parse(result.body || '{}')).toMatchObject({ schemaVersion: 1 });

    const head = await invokeStatusFixture(middleware!, '/api/status?refresh=1', {
      method: 'HEAD',
      referer: `${STATUS_PAGE}?fixture=problem`,
    });
    expect(head.passedOn).toBe(false);
    expect(head.statusCode).toBe(200);
    expect(head.headers.get('cache-control')).toBe('no-store');
    expect(head.body).toBeUndefined();
  });

  it.each([
    ['no Referer', '/api/status', undefined, 'GET'],
    ['a page without a fixture', '/api/status', STATUS_PAGE, 'GET'],
    ['a fixture named only in the API query', '/api/status?fixture=ok', undefined, 'GET'],
    ['a path outside the fixture folder', '/api/status', `${STATUS_PAGE}?fixture=../ok`, 'GET'],
    ['an upper-case name', '/api/status', `${STATUS_PAGE}?fixture=OK`, 'GET'],
    ['a name over 40 characters', '/api/status', `${STATUS_PAGE}?fixture=${'a'.repeat(41)}`, 'GET'],
    ['a valid name with no file', '/api/status', `${STATUS_PAGE}?fixture=missing`, 'GET'],
    ['a write method', '/api/status', `${STATUS_PAGE}?fixture=ok`, 'POST'],
    ['another API route', '/api/statuses', `${STATUS_PAGE}?fixture=ok`, 'GET'],
    ['a longer path', '/api/status/ok', `${STATUS_PAGE}?fixture=ok`, 'GET'],
  ] as const)(
    'passes %s on to the fail-closed API boundary',
    async (_case, url, referer, method) => {
      const middleware = statusFixtureMiddleware({ [FLAG]: 'true' });
      expect(middleware).not.toBeNull();
      const result = await invokeStatusFixture(middleware!, url, {
        method,
        ...(referer === undefined ? {} : { referer }),
      });
      expect(result.passedOn).toBe(true);
      expect(result.body).toBeUndefined();
      expect(result.headers.size).toBe(0);
    },
  );

  it('runs before the fail-closed API boundary on the dev server and never on preview', () => {
    const env = { [FLAG]: 'true' };
    const names = (createViteConfig(env).plugins || []).map((candidate) =>
      candidate && typeof candidate === 'object' && !Array.isArray(candidate) && 'name' in candidate
        ? candidate.name
        : null,
    );
    expect(names.indexOf('dev-status-fixtures')).toBeGreaterThan(-1);
    expect(names.indexOf('dev-status-fixtures')).toBeLessThan(names.indexOf('fail-closed-dev-api'));

    const plugin = statusFixturePlugin(env);
    expect(plugin.apply).toBe('serve');
    expect(plugin.configurePreviewServer).toBeUndefined();

    const preview = failClosedMiddleware(env, 'preview');
    expect(preview).not.toBeNull();
    const result = invoke(preview!, '/api/status');
    expect(result.next).not.toHaveBeenCalled();
    expect(result.response.statusCode).toBe(503);
    expect(JSON.parse(result.body || '{}')).toMatchObject({
      error: 'LOCAL_API_NOT_CONFIGURED',
    });
  });
});

describe('Vite dynamic/static overlap policy', () => {
  const reviewedWarning = `[plugin vite:reporter]
(!) C:/repo/src/player/playlist.ts is dynamically imported by C:/repo/src/player/playlist-loader.ts, C:/repo/src/storage/preload.ts but also statically imported by C:/repo/src/app.ts, C:/repo/src/pro-room/runtime.ts, C:/repo/src/ui/player-controls.ts, C:/repo/src/ui/playlist-slots-dialog.ts, dynamic import will not move module into another chunk.`;

  it('allows only the reviewed playlist importer multiset', () => {
    expect(isExpectedPlaylistImportOverlapWarning(reviewedWarning)).toBe(true);
  });

  it('accepts the same reviewed multiset from a native Rolldown warning', () => {
    const rolldownWarning =
      '\u001b[33m[INEFFECTIVE_DYNAMIC_IMPORT] \u001b[0msrc/player/playlist.ts is dynamically ' +
      'imported by src/player/playlist-loader.ts, src/storage/preload.ts but also statically ' +
      'imported by src/app.ts, src/pro-room/runtime.ts, src/ui/player-controls.ts, ' +
      'src/ui/playlist-slots-dialog.ts, dynamic import will not move module into another chunk.';
    expect(isExpectedPlaylistImportOverlapWarning(rolldownWarning)).toBe(true);
    expect(
      isExpectedPlaylistImportOverlapWarning(
        rolldownWarning.replace(', src/ui/playlist-slots-dialog.ts', ''),
      ),
    ).toBe(false);
  });

  it('accepts the same reviewed multiset from a raw Rollup warning message', () => {
    const rawWarning = reviewedWarning.replace('[plugin vite:reporter]\n', '');
    expect(isExpectedPlaylistImportOverlapWarning(rawWarning)).toBe(true);
  });

  it('rejects a synthetic importer even when the warning still targets playlist.ts', () => {
    const changedWarning = reviewedWarning.replace(
      ' but also statically imported by',
      ', C:/repo/src/youtube/player.ts but also statically imported by',
    );
    expect(isExpectedPlaylistImportOverlapWarning(changedWarning)).toBe(false);

    const onwarn = createViteConfig({}).build?.rolldownOptions?.onwarn;
    expect(typeof onwarn).toBe('function');
    expect(() =>
      (onwarn as unknown as (warning: { message: string }, warn: () => void) => void)(
        { message: changedWarning },
        vi.fn(),
      ),
    ).toThrow('Unreviewed static/dynamic import overlap');
  });

  it('rejects a missing reviewed importer occurrence', () => {
    const changedWarning = reviewedWarning.replace('C:/repo/src/player/playlist-loader.ts, ', '');
    expect(isExpectedPlaylistImportOverlapWarning(changedWarning)).toBe(false);
  });
});

describe('service-worker build entry manifest', () => {
  it('minifies the readable early bootstrap before release output', async () => {
    const asset = CLASSIC_RUNTIME_ASSETS.find(
      (candidate) => candidate.outputPath === 'bootstrap.js',
    );
    if (!asset) throw new Error('Classic bootstrap runtime is missing from the manifest.');
    const source = await readFile(resolve(asset.sourcePath), 'utf8');
    const minified = (await compileClassicRuntimeAsset(resolve('.'), asset)).code;

    expect(minified.length).toBeLessThan(source.length);
    // The bootstrap no longer schedules a font runtime.
    expect(minified).not.toContain('/primary-font-loader.js');
    expect(minified).not.toContain('mxqr-primary-font');
    expect(minified).not.toContain('Synchronous setup that must run before first paint');
  });

  it('collects the canonical entry JS/CSS and emitted Worker/file closure', () => {
    const bundle = {
      'assets/app.js': {
        type: 'chunk',
        fileName: 'assets/app.js',
        isEntry: true,
        imports: ['assets/vendor.js'],
        referencedFiles: ['assets/static-runtime.bin'],
        code: 'new Worker(new URL("/assets/sync.worker.js", import.meta.url), { type: "module" });',
        modules: { 'C:/repo/src/app.ts': {} },
        viteMetadata: { importedCss: new Set(['assets/app.css']) },
      },
      'assets/vendor.js': {
        type: 'chunk',
        fileName: 'assets/vendor.js',
        isEntry: false,
        imports: [],
        modules: { 'C:/repo/src/vendor.ts': {} },
        viteMetadata: { importedCss: new Set(['assets/vendor.css']) },
      },
      'assets/lazy.js': {
        type: 'chunk',
        fileName: 'assets/lazy.js',
        isEntry: false,
        imports: [],
        modules: { 'C:/repo/src/lazy.ts': {} },
      },
      'assets/connect.js': {
        type: 'chunk',
        fileName: 'assets/connect.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/ui/connect-session-runtime.ts': {} },
      },
      'assets/demo-mode.js': {
        type: 'chunk',
        fileName: 'assets/demo-mode.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/demo/mode.ts': {} },
      },
      'assets/sync-flight-recorder.js': {
        type: 'chunk',
        fileName: 'assets/sync-flight-recorder.js',
        isEntry: false,
        imports: ['assets/diagnostic-helper.js'],
        modules: { 'C:/repo/src/diagnostics/sync-flight-recorder.ts': {} },
      },
      'assets/diagnostic-helper.js': {
        type: 'chunk',
        fileName: 'assets/diagnostic-helper.js',
        isEntry: false,
        imports: [],
        modules: { 'C:/repo/src/diagnostics/helper.ts': {} },
      },
      'assets/localized-app-head.js': {
        type: 'chunk',
        fileName: 'assets/localized-app-head.js',
        isEntry: false,
        imports: [],
        modules: { 'C:/repo/src/i18n/localized-app-head.ts': {} },
      },
      'assets/announcement.js': {
        type: 'chunk',
        fileName: 'assets/announcement.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/ui/announcement.ts': {} },
      },
      'assets/room-features.js': {
        type: 'chunk',
        fileName: 'assets/room-features.js',
        isEntry: false,
        imports: ['assets/room-audio.js'],
        modules: { 'C:/repo/src/network/room-session-feature-runtime.ts': {} },
      },
      'assets/room-audio.js': {
        type: 'chunk',
        fileName: 'assets/room-audio.js',
        isEntry: false,
        imports: [],
        modules: { 'C:/repo/src/network/system-audio-host.ts': {} },
      },
      'assets/media-session.js': {
        type: 'chunk',
        fileName: 'assets/media-session.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/player/media-session.ts': {} },
      },
      'assets/sw-hard-reset.js': {
        type: 'chunk',
        fileName: 'assets/sw-hard-reset.js',
        isEntry: false,
        imports: [],
        modules: { 'C:/repo/src/core/sw-hard-reset.ts': {} },
      },
      'assets/manual-sync-overlay.js': {
        type: 'chunk',
        fileName: 'assets/manual-sync-overlay.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/ui/manual-sync-overlay-runtime.ts': {} },
      },
      'assets/playlist-removal.js': {
        type: 'chunk',
        fileName: 'assets/playlist-removal.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/ui/playlist-removal.ts': {} },
      },
      'assets/playlist-reorder.js': {
        type: 'chunk',
        fileName: 'assets/playlist-reorder.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/ui/playlist-reorder.ts': {} },
      },
      'assets/playlist-selection-morph.js': {
        type: 'chunk',
        fileName: 'assets/playlist-selection-morph.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/ui/playlist-selection-morph.ts': {} },
      },
      'assets/playlist-slots-dialog.js': {
        type: 'chunk',
        fileName: 'assets/playlist-slots-dialog.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/ui/playlist-slots-dialog.ts': {} },
      },
      'assets/background-return-sync.js': {
        type: 'chunk',
        fileName: 'assets/background-return-sync.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/player/background-return-sync.ts': {} },
      },
      'assets/visualizer-spectrum.js': {
        type: 'chunk',
        fileName: 'assets/visualizer-spectrum.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: { 'C:/repo/src/ui/visualizer-spectrum.ts': {} },
      },
      'assets/standard-host-manual-offset.js': {
        type: 'chunk',
        fileName: 'assets/standard-host-manual-offset.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        modules: {
          'C:/repo/src/youtube/standard-host-manual-offset-runtime.ts': {},
        },
      },
      // The app font owner installs with the app shell so a failed import
      // can be retried offline; the sheets it imports on demand do not.
      'assets/locale-fonts.js': {
        type: 'chunk',
        fileName: 'assets/locale-fonts.js',
        isEntry: false,
        imports: ['assets/vendor.js'],
        dynamicImports: ['assets/font-inter.js'],
        modules: { 'C:/repo/src/i18n/locale-fonts.ts': {} },
      },
      // Korean installs with the app shell so it stays available offline.
      'assets/ko.js': {
        type: 'chunk',
        fileName: 'assets/ko.js',
        isEntry: false,
        imports: [],
        modules: { 'C:/repo/src/i18n/ko.ts': {} },
      },
      // The language window's own words, which a press needs at once.
      'assets/language-window-words.js': {
        type: 'chunk',
        fileName: 'assets/language-window-words.js',
        isEntry: false,
        imports: [],
        modules: { 'C:/repo/src/i18n/language-window-words.ts': {} },
      },
      'assets/font-inter.js': {
        type: 'chunk',
        fileName: 'assets/font-inter.js',
        isEntry: false,
        imports: [],
        modules: { 'C:/repo/css/fonts/app/font-inter.css': {} },
        viteMetadata: { importedCss: new Set(['assets/font-inter.css']) },
      },
      'assets/font-inter.css': {
        type: 'asset',
        fileName: 'assets/font-inter.css',
        source: "@font-face{font-family:Inter;src:url(/assets/inter-latin.woff2)format('woff2')}",
      },
      'assets/inter-latin.woff2': {
        type: 'asset',
        fileName: 'assets/inter-latin.woff2',
        source: 'wOF2',
      },
      'assets/sync.worker.js': {
        type: 'asset',
        fileName: 'assets/sync.worker.js',
        source: 'self.onmessage = () => undefined;',
      },
      'assets/static-runtime.bin': {
        type: 'asset',
        fileName: 'assets/static-runtime.bin',
        source: 'runtime',
      },
    };

    expect(collectStaticAppEntryAssets(bundle)).toEqual([
      './assets/announcement.js',
      './assets/app.css',
      './assets/app.js',
      './assets/background-return-sync.js',
      './assets/connect.js',
      './assets/demo-mode.js',
      './assets/diagnostic-helper.js',
      './assets/ko.js',
      './assets/language-window-words.js',
      './assets/locale-fonts.js',
      './assets/localized-app-head.js',
      './assets/manual-sync-overlay.js',
      './assets/media-session.js',
      './assets/playlist-removal.js',
      './assets/playlist-reorder.js',
      './assets/playlist-selection-morph.js',
      './assets/playlist-slots-dialog.js',
      './assets/room-audio.js',
      './assets/room-features.js',
      './assets/standard-host-manual-offset.js',
      './assets/static-runtime.bin',
      './assets/sw-hard-reset.js',
      './assets/sync-flight-recorder.js',
      './assets/sync.worker.js',
      './assets/vendor.css',
      './assets/vendor.js',
      './assets/visualizer-spectrum.js',
    ]);
    expect(
      collectStaticAppEntryAssets(bundle).filter((asset) => /font-inter|.woff2$/u.test(asset)),
    ).toEqual([]);
    const { 'assets/locale-fonts.js': _fonts, ...withoutFontOwner } = bundle;
    expect(() => collectStaticAppEntryAssets(withoutFontOwner)).toThrow(
      'Could not locate reviewed deferred app-shell root /src/i18n/locale-fonts.ts.',
    );
    const { 'assets/sync-flight-recorder.js': _recorder, ...withoutRecorder } = bundle;
    expect(() => collectStaticAppEntryAssets(withoutRecorder)).toThrow(
      'Could not locate reviewed deferred app-shell root /src/diagnostics/sync-flight-recorder.ts.',
    );
  });

  it('names the PRO runtime files that the app entry does not load', () => {
    const chunk = (fileName: string, module: string, imports: string[] = [], isEntry = false) => ({
      fileName,
      isEntry,
      imports,
      modules: { [`C:\\repo\\src\\${module.replaceAll('/', '\\')}`]: {} },
    });
    const chunks = {
      'assets/main.js': chunk('assets/main.js', 'app.ts', ['assets/shared.js'], true),
      'assets/shared.js': chunk('assets/shared.js', 'core/state.ts'),
      'assets/bridge.js': chunk('assets/bridge.js', 'pro-room/network-bridge.ts'),
      'assets/demo.js': chunk('assets/demo.js', 'demo/mode.ts'),
      'assets/runtime.js': chunk('assets/runtime.js', 'pro-room/runtime.ts', [
        'assets/main.js',
        'assets/shared.js',
        'assets/bridge.js',
      ]),
    };
    expect(collectProRoomRuntimeUrls(chunks)).toEqual(['/assets/bridge.js', '/assets/runtime.js']);
    const { 'assets/runtime.js': _runtime, ...withoutRuntime } = chunks;
    expect(() => collectProRoomRuntimeUrls(withoutRuntime)).toThrow(
      'Could not locate the PRO runtime files.',
    );
  });

  it('discovers Vite 8 static templates and string-coerced Worker URL bases', () => {
    const source = [
      'new Worker(new URL(`/assets/sync.worker.js`, `` + import.meta.url));',
      'new SharedWorker(new URL(`/assets/shared.worker.js`, import.meta.url + ""));',
      'new Worker(new URL(`/assets/${name}.js`, `` + import.meta.url));',
      'new Worker(new URL(`/assets/prefixed.js`, "/prefix" + import.meta.url));',
      'new Worker(new URL(`https://outside.test/worker.js`, `` + import.meta.url));',
    ].join('\n');
    expect(collectRenderedWorkerAssets(source)).toEqual([
      '/assets/shared.worker.js',
      '/assets/sync.worker.js',
    ]);
  });

  it('rejects invalid module syntax instead of silently omitting Worker dependencies', () => {
    expect(() => collectRenderedWorkerAssets('return;')).toThrow('Invalid startup module');
    expect(() => collectRenderedWorkerAssets('new Worker(')).toThrow('Invalid startup module');
  });

  it('discovers only same-origin rendered Worker URL module expressions', () => {
    const source = `
      const primary = new Worker(new URL('/assets/sync.worker-hash.js', import.meta.url), { type: 'module' });
      const shared = new SharedWorker(new URL('./assets/shared.worker.js', import.meta.url));
      new Worker('/assets/string-worker.js');
      new Worker(new URL('https://cdn.example/foreign-worker.js', import.meta.url));
      const inert = "new Worker(new URL('/assets/not-code.js', import.meta.url))";
    `;

    expect(collectRenderedWorkerAssets(source)).toEqual([
      '/assets/shared.worker.js',
      '/assets/sync.worker-hash.js',
    ]);
  });

  it('injects exactly one non-empty manifest and rejects missing contracts', () => {
    const source = `
      const CACHE_VERSION = '__MUSIXQUARE_CACHE_VERSION__';
      const BUILD_ENTRY_ASSETS = [/* __MUSIXQUARE_BUILD_ENTRY_ASSETS__ */];
    `;
    const injected = injectBuildEntryAssets(source, ['./assets/app.js', './assets/app.css']);

    expect(injected).toContain('"./assets/app.js"');
    expect(injected).toContain('"./assets/app.css"');
    expect(injected).toContain(`const CACHE_VERSION = '${SERVICE_WORKER_CACHE_VERSION}';`);
    expect(injected).not.toContain('__MUSIXQUARE_CACHE_VERSION__');
    expect(injected).not.toContain('__MUSIXQUARE_BUILD_ENTRY_ASSETS__');
    expect(() => injectBuildEntryAssets(source, [])).toThrow('manifest is empty');
    expect(() => injectBuildEntryAssets('const BUILD_ENTRY_ASSETS = [];', ['./app.js'])).toThrow(
      'Expected one',
    );
  });

  it('finds module and classic startup scripts while excluding inert or non-cacheable sources', () => {
    const html = `<!doctype html><html><head>
      <script src="/assets/app.js" crossorigin type="module"></script>
      <link href="/assets/app.css" media="screen" rel="preload stylesheet">
      <script src="/classic.js"></script>
      <script defer src="/deferred.js"></script>
      <script src="/typed-classic.js" type="text/javascript; charset=utf-8"></script>
      <script src="/data-block.js" type="application/json"></script>
      <script src="https://cdn.example/external.js"></script>
      <script src="data:text/javascript,void 0"></script>
      <script src="blob:https://musixquare.invalid/not-cacheable"></script>
      <script>window.inlineStartup = true;</script>
      <template><script src="/template.js" type="module"></script></template>
      <noscript><link href="/noscript.css" rel="stylesheet"></noscript>
      <svg><script href="/foreign.js" type="module"></script></svg>
    </head></html>`;

    expect(collectActiveStartupAssets(html)).toEqual([
      '/assets/app.js',
      '/assets/app.css',
      '/classic.js',
      '/deferred.js',
      '/typed-classic.js',
    ]);
  });

  it('resolves the symbolic bootstrap cache key with the built cache epoch', () => {
    const worker = `
      const CACHE_VERSION = 'v401';
      const BOOTSTRAP_CACHE_KEY = \`./bootstrap.js?cache=\${CACHE_VERSION}\`;
      const BUILD_ENTRY_ASSETS = ['./assets/app.js'];
      const APP_SHELL = ['./index.html', BOOTSTRAP_CACHE_KEY, ...BUILD_ENTRY_ASSETS];
    `;

    expect(parseServiceWorkerAppShell(worker)).toEqual({
      entries: ['./index.html', './bootstrap.js?cache=v401', './assets/app.js'],
      buildEntries: ['./assets/app.js'],
    });
    expect(() =>
      parseServiceWorkerAppShell(worker.replace('?cache=${CACHE_VERSION}', '?v=${CACHE_VERSION}')),
    ).toThrow('Could not resolve BOOTSTRAP_CACHE_KEY');
  });
});
