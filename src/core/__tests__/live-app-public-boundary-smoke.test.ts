import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  verifyAppBuildFloorClientReadBoundary,
  type AppBuildFloorClientReadBoundaryRead,
} from '../../../scripts/live-app-public-boundary-smoke.mts';
import {
  APP_PUBLIC_BOUNDARY_TIMEOUT_MS,
  RELEASED_APP_TIMEOUT_MS,
  verifyAnonymousAccountSessionBoundary,
  verifyLocalizedSeoBoundary,
  verifyProductionCapabilityBoundary,
  verifyProductionOriginBoundary,
  verifyReleasedAppBoundary,
  verifyUnknownHtmlRouteBoundary,
} from '../../../scripts/live-app-public-boundary-smoke.mts';
import { REJECTED_TOSS_ORIGINS } from '../../../scripts/lib/rejected-toss-origins.mts';
import ja from '../../i18n/ja.ts';
import ko from '../../i18n/ko.ts';
import { LANGUAGE_OPTIONS } from '../../i18n/locales.ts';

describe('live app public boundary smoke', () => {
  it('accepts the representative localized SEO matrix only with canonical metadata and cache policy', async () => {
    const records = [
      ['/', 'en', 'MUSIXQUARE', 'https://musixquare.com/', 'no-store'],
      ['/en/', 'en', 'MUSIXQUARE', 'https://musixquare.com/', 'no-store'],
      ['/ko/', 'ko', ko['app.search_title'], 'https://musixquare.com/ko/', 'no-store'],
      ['/ja/', 'ja', ja['app.search_title'], 'https://musixquare.com/ja/', 'no-store'],
      [
        '/zh-hans/about',
        'zh-Hans',
        '关于 MUSIXQUARE',
        'https://musixquare.com/zh-hans/about',
        'public, s-maxage=86400',
      ],
      [
        '/pt-br/about',
        'pt-BR',
        'Sobre o MUSIXQUARE',
        'https://musixquare.com/pt-br/about',
        'public, s-maxage=86400',
      ],
      [
        '/th/about',
        'th',
        'เกี่ยวกับ MUSIXQUARE',
        'https://musixquare.com/th/about',
        'public, s-maxage=86400',
      ],
    ] as const;
    const read = vi.fn(async () =>
      records.map(([path, lang, title, canonical, cacheControl]) => ({
        path,
        status: 200,
        cacheControl,
        lang,
        title,
        canonical,
        description: 'Localized product description',
        openGraphUrl: canonical,
        alternateCount: LANGUAGE_OPTIONS.length + 1,
        xDefault: path.includes('/about')
          ? 'https://musixquare.com/about'
          : 'https://musixquare.com/',
      })),
    );

    await expect(verifyLocalizedSeoBoundary({ read })).resolves.toEqual({
      localizedSeoReady: true,
      pages: 7,
    });
    expect(read).toHaveBeenCalledOnce();
  });

  it('rejects localized SEO metadata drift', async () => {
    await expect(
      verifyLocalizedSeoBoundary({
        read: async () => [
          {
            path: '/ko/',
            status: 200,
            cacheControl: 'no-store',
            lang: 'ko',
            title: 'MUSIXQUARE',
            canonical: 'https://musixquare.com/',
            description: '',
            openGraphUrl: 'https://musixquare.com/',
            alternateCount: 0,
            xDefault: '',
          },
        ],
      }),
    ).rejects.toThrow('incomplete page matrix');
  });

  it('requires unknown HTML GET and HEAD requests to remain true 404 responses', async () => {
    const read = vi.fn(async () => [
      {
        method: 'GET' as const,
        status: 404,
        contentType: 'text/html; charset=utf-8',
        cacheControl: 'no-store, max-age=0, must-revalidate',
        robotsTag: 'noindex, nofollow',
        body: '<html data-notice="not-found"><h1>Page not found</h1></html>',
      },
      {
        method: 'HEAD' as const,
        status: 404,
        contentType: 'text/html; charset=utf-8',
        cacheControl: 'no-store, max-age=0, must-revalidate',
        robotsTag: 'noindex, nofollow',
        body: '',
      },
    ]);

    await expect(verifyUnknownHtmlRouteBoundary({ read })).resolves.toEqual({
      unknownHtmlRoutesRejected: true,
    });
    expect(read).toHaveBeenCalledOnce();
  });

  it.each([
    {
      result: [
        {
          method: 'GET' as const,
          status: 200,
          contentType: 'text/html',
          cacheControl: 'no-store',
          robotsTag: 'noindex, nofollow',
          body: '<html data-notice="not-found"><h1>Page not found</h1></html>',
        },
        {
          method: 'HEAD' as const,
          status: 404,
          contentType: 'text/html',
          cacheControl: 'no-store',
          robotsTag: 'noindex, nofollow',
          body: '',
        },
      ],
    },
    {
      result: [
        {
          method: 'GET' as const,
          status: 404,
          contentType: 'text/html',
          cacheControl: 'no-store',
          robotsTag: 'noindex, nofollow',
          body: '<html data-notice="not-found"><h1>Page not found</h1></html>',
        },
      ],
    },
  ])('rejects a soft-404 or incomplete unknown HTML route matrix %#', async ({ result }) => {
    await expect(verifyUnknownHtmlRouteBoundary({ read: async () => result })).rejects.toThrow(
      'branded true 404 responses',
    );
  });

  it.each([
    { field: 'contentType', value: 'text/plain' },
    { field: 'cacheControl', value: 'public, max-age=300' },
    { field: 'robotsTag', value: '' },
    { field: 'body', value: '<h1>Not found</h1>' },
  ] as const)('rejects a branded 404 with invalid $field', async ({ field, value }) => {
    const get = {
      method: 'GET' as const,
      status: 404,
      contentType: 'text/html; charset=utf-8',
      cacheControl: 'no-store',
      robotsTag: 'noindex, nofollow',
      body: '<html data-notice="not-found"><h1>Page not found</h1></html>',
      [field]: value,
    };
    const head = {
      method: 'HEAD' as const,
      status: 404,
      contentType: 'text/html; charset=utf-8',
      cacheControl: 'no-store',
      robotsTag: 'noindex, nofollow',
      body: '',
    };

    await expect(verifyUnknownHtmlRouteBoundary({ read: async () => [get, head] })).rejects.toThrow(
      'branded true 404 responses',
    );
  });

  it('accepts only the no-store anonymous account-session projection', async () => {
    const read = vi.fn(async () => ({
      status: 200,
      cacheControl: 'no-store, max-age=0',
      setCookie: null,
      payload: { configured: true, authenticated: false, account: null },
    }));

    await expect(verifyAnonymousAccountSessionBoundary({ read })).resolves.toEqual({
      configured: true,
      anonymousSessionRejected: true,
    });
    expect(read).toHaveBeenCalledOnce();
    expect(APP_PUBLIC_BOUNDARY_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
  });

  it.each([
    {
      status: 200,
      cacheControl: 'no-store',
      setCookie: null,
      payload: { configured: true, authenticated: true, account: {} },
    },
    {
      status: 200,
      cacheControl: 'public, max-age=60',
      setCookie: null,
      payload: { configured: true, authenticated: false, account: null },
    },
    {
      status: 200,
      cacheControl: 'no-store',
      setCookie: '__Host-mxqr_account=unexpected',
      payload: { configured: true, authenticated: false, account: null },
    },
  ])('rejects a permissive or cacheable boundary %#', async (result) => {
    await expect(
      verifyAnonymousAccountSessionBoundary({ read: async () => result }),
    ).rejects.toThrow();
  });

  it('allows unrelated infrastructure cookies', async () => {
    const read = vi.fn(async () => ({
      status: 200,
      cacheControl: 'private, no-store',
      setCookie: '__cf_bm=opaque; Path=/; Secure; HttpOnly',
      payload: { configured: true, authenticated: false, account: null },
    }));

    await expect(verifyAnonymousAccountSessionBoundary({ read })).resolves.toEqual({
      configured: true,
      anonymousSessionRejected: true,
    });
  });

  it('requires production capability auth and an anonymous paid-API rejection', async () => {
    const read = vi.fn(async () => ({
      configStatus: 200,
      config: { capabilityRequired: true },
      paidStatus: 401,
      paid: { error: 'CAPABILITY_REQUIRED' },
    }));

    await expect(verifyProductionCapabilityBoundary({ read })).resolves.toEqual({
      capabilityRequired: true,
      anonymousPaidApiRejected: true,
    });
    expect(read).toHaveBeenCalledOnce();
  });

  it.each([
    {
      configStatus: 200,
      config: { capabilityRequired: false },
      paidStatus: 503,
      paid: { error: 'TURN_CONFIG_UNAVAILABLE' },
    },
    {
      configStatus: 200,
      config: { capabilityRequired: true },
      paidStatus: 200,
      paid: { turn: true },
    },
  ])('fails closed on production capability drift %#', async (result) => {
    await expect(
      verifyProductionCapabilityBoundary({ read: async () => result }),
    ).rejects.toThrow();
  });

  it('probes the retired Apps-in-Toss origins and an unrelated Toss origin', () => {
    expect(REJECTED_TOSS_ORIGINS).toEqual([
      'https://musixquare.apps.tossmini.com',
      'https://musixquare.private-apps.tossmini.com',
      'https://unrelated.apps.tossmini.com',
    ]);
  });

  it.each([401, 403])(
    'requires the live App Worker to reject every Toss origin with HTTP %i',
    async (status) => {
      const read = vi.fn(async (_origin: string) => ({ status, allowOrigin: null }));

      await expect(verifyProductionOriginBoundary({ read })).resolves.toEqual({
        tossOriginsRejected: true,
      });
      expect(read.mock.calls.map(([origin]) => origin)).toEqual([...REJECTED_TOSS_ORIGINS]);
    },
  );

  it.each(REJECTED_TOSS_ORIGINS)(
    'fails closed when the live App Worker still reflects %s',
    async (trustedOrigin) => {
      const read = async (origin: string) => ({
        status: origin === trustedOrigin ? 401 : 403,
        allowOrigin: origin === trustedOrigin ? origin : null,
      });

      await expect(verifyProductionOriginBoundary({ read })).rejects.toThrow(
        `Production App still trusts the Toss origin ${trustedOrigin}`,
      );
    },
  );

  it.each([
    { status: 200, allowOrigin: null },
    { status: 403, allowOrigin: '*' },
  ])('fails closed when the live App origin boundary is permissive %#', async (result) => {
    await expect(verifyProductionOriginBoundary({ read: async () => result })).rejects.toThrow(
      `Production App still trusts the Toss origin ${REJECTED_TOSS_ORIGINS[0]}`,
    );
  });
});

describe('live App public boundary transport', () => {
  const config = '/api/security-config';
  const paid = '/api/get-turn-config';
  const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
  const socketError = (code: string) =>
    new TypeError('private transport detail', { cause: { code, message: 'private token' } });
  const brokenBody = () =>
    new ReadableStream({
      start(controller) {
        controller.error(socketError('UND_ERR_SOCKET'));
      },
    });

  function stubRequests(respond: (path: string, method: string) => Response) {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation(() => new AbortController().signal);
    const paths: string[] = [];
    const methods: string[] = [];
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const method = init?.method ?? 'GET';
      paths.push(url.pathname);
      methods.push(method);
      return respond(url.pathname, method);
    });
    vi.stubGlobal('fetch', fetch);
    return { paths, methods, fetch, timeout, warnings: () => warn.mock.calls.flat().join(' ') };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([config, paid])(
    'retries just %s after a connection reset with a fresh deadline',
    async (failed) => {
      let first = true;
      const { paths, fetch, timeout, warnings } = stubRequests((path) => {
        if (path === failed && first) {
          first = false;
          throw socketError('ECONNRESET');
        }
        return path === config
          ? Response.json({ capabilityRequired: true })
          : Response.json({ error: 'CAPABILITY_REQUIRED' }, { status: 401 });
      });
      const result = verifyProductionCapabilityBoundary().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(1_999);
      expect([...paths].sort()).toEqual([paid, config]);
      await vi.advanceTimersByTimeAsync(1);
      expect(paths.slice(2)).toEqual([failed]);
      expect(await result).toMatchObject({ anonymousPaidApiRejected: true });
      expect(timeout.mock.calls).toEqual([[10_000], [10_000], [10_000]]);
      const signals = fetch.mock.calls.map(([, init]) => init?.signal);
      expect(new Set(signals).size).toBe(3);
      for (const signal of signals) expect(signal).toBeInstanceOf(AbortSignal);
      for (const field of [
        'method=GET',
        `path=${failed}`,
        'retryInMs=2000',
        'phase=fetch',
        'attempt=1',
        'elapsedMs=',
        'code=ECONNRESET',
      ]) {
        expect(warnings()).toContain(field);
      }
      expect(warnings()).not.toContain('private');
    },
  );

  it.each(['fetch', 'body'])(
    'retries only the missing HTML GET on a %s interruption',
    async (phase) => {
      let first = true;
      const { methods, warnings } = stubRequests((_path, method) => {
        const interrupted = method === 'GET' && first;
        if (interrupted) {
          first = false;
          if (phase === 'fetch') throw new DOMException('private timeout detail', 'TimeoutError');
        }
        const html = '<html data-notice="not-found"><h1>Page not found</h1></html>';
        return new Response(interrupted ? brokenBody() : method === 'GET' ? html : null, {
          status: 404,
          headers: {
            'Content-Type': 'text/html',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
            'CF-Ray': interrupted ? '0123456789abcdef-SEA' : 'private identifier',
          },
        });
      });
      const result = verifyUnknownHtmlRouteBoundary().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(methods).toEqual(['GET', 'HEAD', 'GET']);
      expect(await result).toEqual({ unknownHtmlRoutesRejected: true });
      expect(warnings()).toContain(`phase=${phase}`);
      expect(warnings()).toContain('attempt=2 phase=received');
      if (phase === 'body') {
        expect(warnings()).toContain('code=UND_ERR_SOCKET');
        expect(warnings()).toContain('status=404 ray=0123456789abcdef-SEA');
      }
      expect(warnings()).not.toContain('private');
    },
  );

  it('fails after two timeouts without a third attempt', async () => {
    const { fetch } = stubRequests(() => {
      throw new DOMException('private timeout detail', 'TimeoutError');
    });
    const result = verifyAnonymousAccountSessionBoundary().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await result).toBeInstanceOf(Error);
    expect(String(await result)).toContain('attempt=2 phase=fetch');
    expect(String(await result)).toContain('name=TimeoutError code=TIMEOUT');
    expect(String(await result)).not.toContain('private');
  });

  it.each([
    [
      'generic TypeError',
      () => {
        throw new TypeError('invalid options');
      },
    ],
    [
      'abort without a deadline',
      () => {
        throw new DOMException('cancelled', 'AbortError');
      },
    ],
    [
      'unrecognized cause',
      () => {
        throw socketError('PRIVATE_CODE');
      },
    ],
    ['HTTP rate limit', () => new Response(null, { status: 429, headers })],
    [
      'session cookie and a broken body',
      () =>
        new Response(brokenBody(), {
          headers: { ...headers, 'Set-Cookie': '__Host-mxqr_session=private' },
        }),
    ],
    ['HTTP failure', () => new Response('unavailable', { status: 503, headers })],
    ['HTTP failure with a broken body', () => new Response(brokenBody(), { status: 503, headers })],
    ['malformed JSON', () => new Response('{', { headers })],
    [
      'permissive projection',
      () => Response.json({ configured: true, authenticated: true, account: {} }, { headers }),
    ],
  ] as const)('does not repeat an anonymous session read on %s', async (_label, response) => {
    const { fetch } = stubRequests(response);
    const result = verifyAnonymousAccountSessionBoundary().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fetch).toHaveBeenCalledOnce();
    expect(await result).toBeInstanceOf(Error);
    expect(String(await result)).not.toMatch(/private/i);
  });
});

describe('the release run right after its App deploy', () => {
  const RELEASE_BUILD = 785;
  const boundary = (strict: boolean) => ({
    appBuildFloorClientRead: {
      clientFloorRead: strict ? ('verified' as const) : ('absent-on-older-app' as const),
      strict,
      effectiveMinAppBuild: strict ? 785 : null,
    },
  });
  const run = (
    builds: Array<number | null>,
    results: boolean[],
    fallbackBuild: number | null = RELEASE_BUILD,
  ) => {
    let time = 0;
    const read = vi.fn(async () => (builds.length > 0 ? builds.shift()! : fallbackBuild));
    const probe = vi.fn(async () => boundary(results.shift() ?? false));
    const outcome = verifyReleasedAppBoundary({
      probe,
      readLiveAppBuild: read,
      releaseBuild: () => RELEASE_BUILD,
      log: () => undefined,
      now: () => time,
      wait: async (milliseconds) => {
        time += milliseconds;
      },
    });
    return { read, probe, outcome, elapsed: () => time };
  };

  it('probes only after the previous build stopped answering', async () => {
    const { read, probe, outcome } = run([784, 785, null, 785, 784, 785, 785, 785], [true]);
    await expect(outcome).resolves.toEqual(boundary(true));
    expect(read).toHaveBeenCalledTimes(8);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('probes again when the previous build answered during the probes', async () => {
    const { read, probe, outcome } = run([], [false, true]);
    await expect(outcome).resolves.toEqual(boundary(true));
    expect(read).toHaveBeenCalledTimes(6);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('fails within its budget while the previous build keeps answering', async () => {
    const stale = run([], [], 784);
    await expect(stale.outcome).rejects.toThrow("did not settle on this release's build 785");
    expect(stale.probe).not.toHaveBeenCalled();
    expect(stale.elapsed()).toBe(RELEASED_APP_TIMEOUT_MS);

    const alternating = run([], []);
    await expect(alternating.outcome).rejects.toThrow('did not settle');
    expect(alternating.elapsed()).toBe(RELEASED_APP_TIMEOUT_MS);
  });

  it('does not repeat a boundary that this release breaks', async () => {
    const probe = vi.fn(async () => {
      throw new Error('Anonymous account session boundary is not no-store');
    });
    await expect(
      verifyReleasedAppBoundary({
        probe,
        readLiveAppBuild: async () => RELEASE_BUILD,
        releaseBuild: () => RELEASE_BUILD,
        log: () => undefined,
        now: () => 0,
        wait: async () => undefined,
      }),
    ).rejects.toThrow('is not no-store');
    expect(probe).toHaveBeenCalledTimes(1);
  });
});

describe('live App build floor client read boundary', () => {
  const RELEASE_BUILD = 785;
  const okRead = (overrides: Partial<AppBuildFloorClientReadBoundaryRead> = {}) => ({
    liveAppBuild: RELEASE_BUILD,
    status: 200,
    cacheControl: 'no-store',
    setCookie: null,
    body: JSON.stringify({ effectiveMinAppBuild: 785 }),
    ...overrides,
  });
  const verify = (
    read: AppBuildFloorClientReadBoundaryRead,
    log: (line: string) => void = () => undefined,
  ) =>
    verifyAppBuildFloorClientReadBoundary({
      read: async () => read,
      releaseBuild: () => RELEASE_BUILD,
      log,
      wait: async () => undefined,
    });

  describe('one repeat after a brief failure', () => {
    const verifySequence = (reads: Array<AppBuildFloorClientReadBoundaryRead | Error>) => {
      const read = vi.fn(async () => {
        const next = reads.shift();
        if (next === undefined) throw new Error('no read left');
        if (next instanceof Error) throw next;
        return next;
      });
      const wait = vi.fn(async (_milliseconds: number) => undefined);
      const outcome = verifyAppBuildFloorClientReadBoundary({
        read,
        releaseBuild: () => RELEASE_BUILD,
        log: () => undefined,
        wait,
      });
      return { read, wait, outcome };
    };

    it.each([
      ['a failed request', new Error('App build floor client read request failed')],
      ['a 502', okRead({ status: 502, body: 'Bad Gateway' })],
      ['a 503', okRead({ status: 503, body: '{"error":"SERVICE_MAINTENANCE"}' })],
      ['an unreadable live App build', okRead({ liveAppBuild: null })],
    ])('passes when %s is followed by a valid answer', async (_label, first) => {
      const { read, wait, outcome } = verifySequence([first, okRead()]);
      await expect(outcome).resolves.toMatchObject({ clientFloorRead: 'verified', strict: true });
      expect(read).toHaveBeenCalledTimes(2);
      expect(wait).toHaveBeenCalledTimes(1);
      expect(wait.mock.calls[0]?.[0]).toBeGreaterThan(0);
    });

    it('fails when the repeat fails too, without a third read', async () => {
      const { read, outcome } = verifySequence([
        new Error('App build floor client read request failed'),
        okRead({ status: 502, body: 'Bad Gateway' }),
        okRead(),
      ]);
      await expect(outcome).rejects.toThrow('App build floor client read');
      expect(read).toHaveBeenCalledTimes(2);
    });

    it('does not repeat a definite answer', async () => {
      for (const first of [
        okRead({ status: 404, body: '{"error":"NOT_FOUND"}' }),
        okRead({ body: JSON.stringify({ effectiveMinAppBuild: 785, extra: 1 }) }),
      ]) {
        const { read, wait, outcome } = verifySequence([first, okRead()]);
        await expect(outcome).rejects.toThrow('App build floor client read');
        expect(read).toHaveBeenCalledTimes(1);
        expect(wait).not.toHaveBeenCalled();
      }
    });
  });

  it('accepts exactly {effectiveMinAppBuild} right after the release App deploy', async () => {
    await expect(verify(okRead())).resolves.toEqual({
      clientFloorRead: 'verified',
      strict: true,
      effectiveMinAppBuild: 785,
    });
    await expect(
      verify(okRead({ body: JSON.stringify({ effectiveMinAppBuild: 0 }) })),
    ).resolves.toMatchObject({ effectiveMinAppBuild: 0 });
  });

  it.each([
    ['an extra key', okRead({ body: JSON.stringify({ effectiveMinAppBuild: 785, extra: 1 }) })],
    ['a negative build', okRead({ body: JSON.stringify({ effectiveMinAppBuild: -1 }) })],
    ['a fractional build', okRead({ body: JSON.stringify({ effectiveMinAppBuild: 784.5 }) })],
    ['a string build', okRead({ body: JSON.stringify({ effectiveMinAppBuild: '785' }) })],
    ['a missing build', okRead({ body: JSON.stringify({}) })],
    ['a build above the App that answers', okRead({ body: '{"effectiveMinAppBuild":786}' })],
    ['a cacheable answer', okRead({ cacheControl: 'public, max-age=30' })],
    ['a session cookie', okRead({ setCookie: '__Host-mxqr_session=x; Path=/; Secure' })],
    ['a 404', okRead({ status: 404, body: '{"error":"NOT_FOUND"}' })],
    ['an HTML fallback', okRead({ body: '<!doctype html><title>MUSIXQUARE</title>' })],
    ['a maintenance answer', okRead({ status: 503, body: '{"error":"SERVICE_MAINTENANCE"}' })],
  ])('fails the release App smoke on %s', async (_label, read) => {
    await expect(verify(read)).rejects.toThrow('App build floor client read');
  });

  it('passes an older App without the read in a manual run and logs it', async () => {
    for (const read of [
      okRead({ liveAppBuild: 784, status: 404, body: '{"error":"NOT_FOUND"}' }),
      okRead({ liveAppBuild: 784, body: '<!doctype html>' }),
    ]) {
      const log = vi.fn();
      await expect(verify(read, log)).resolves.toEqual({
        clientFloorRead: 'absent-on-older-app',
        strict: false,
        effectiveMinAppBuild: null,
      });
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('App without the client floor read'),
      );
    }
  });

  it('still requires the exact shape from any App that answers 200 JSON', async () => {
    await expect(
      verify(
        okRead({
          liveAppBuild: 784,
          body: JSON.stringify({ effectiveMinAppBuild: 784, minAppBuild: 785 }),
        }),
      ),
    ).rejects.toThrow('App build floor client read');
    await expect(
      verify(okRead({ liveAppBuild: 786, body: JSON.stringify({ effectiveMinAppBuild: 785 }) })),
    ).resolves.toEqual({ clientFloorRead: 'verified', strict: false, effectiveMinAppBuild: 785 });
  });

  it('fails when the live App build cannot be read', async () => {
    await expect(verify(okRead({ liveAppBuild: null }))).rejects.toThrow(
      'live App build is unreadable',
    );
  });
});
