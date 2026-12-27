import { afterEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';

import {
  ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME,
  ADMIN_ANNOUNCEMENT_MIGRATION_HEADER,
  ADMIN_ANNOUNCEMENT_STATE_PATH,
  ADMIN_ANNOUNCEMENT_STATUS_PATH,
  ABUSE_RATE_IDEMPOTENT_CONSUME_PATH,
  ABUSE_RATE_PAIR_CONSUME_PATH,
  ABUSE_RATE_RESPONSE_PROTOCOL,
  ABUSE_RATE_RESPONSE_PROTOCOL_HEADER,
  ABUSE_RATE_RESPONSE_RESULT_HEADER,
  APP_BUILD_FLOOR_STATE_PATH,
  APP_BUILD_FLOOR_STATUS_HEADERS,
  APP_BUILD_FLOOR_STATUS_PATH,
  SERVICE_CONTROL_MUTATION_MAX_MS,
  SERVICE_CONTROL_MUTATION_UNKNOWN_MAX_MS,
  SERVICE_CONTROL_OBJECT_NAME,
  SERVICE_CONTROL_READ_TIMEOUT_MS,
  SERVICE_CONTROL_SHARED_READ_MAX_MS,
  SERVICE_CONTROL_HISTORY_PATH,
  SERVICE_CONTROL_STATE_PATH,
  SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER,
  SERVICE_CONTROL_STATUS_ENABLED_HEADER,
  SERVICE_CONTROL_STATUS_PATH,
  SERVICE_CONTROL_STATUS_REVISION_HEADER,
  SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER,
  SERVICE_CONTROL_STATUS_VERSION_HEADER,
  STATUS_NOTE_CONTROL_OBJECT_NAME,
  clearServiceMaintenanceCacheForTests,
  consumeAbuseRateLimit,
  consumeAbuseRateLimitPair,
  gateFailStaticServiceMaintenance,
  gateServiceMaintenance,
  inactiveServiceMaintenanceState,
  normalizeServiceMaintenanceState,
  readAdminAnnouncementControl,
  readAppBuildFloor,
  readAppBuildFloorHistory,
  readCachedServiceMaintenance,
  readFailStaticServiceMaintenance,
  readServiceMaintenance,
  readServiceMaintenanceHistory,
  readSettledServiceMaintenance,
  readStatusNoteControl,
  serviceMaintenancePreviewResponse,
  serviceMaintenanceResponse,
  reportLiveAppBuild,
  updateAppBuildFloor,
  updateServiceMaintenance,
  updateAdminAnnouncementControl,
  updateStatusNoteControl,
  type ServiceMaintenanceState,
} from '../../../cloudflare/service-maintenance.ts';
import { createAtomicRateControlBinding } from './service-control-rate-limit-fixture.ts';

function activeState(overrides: Partial<ServiceMaintenanceState> = {}): ServiceMaintenanceState {
  return {
    enabled: true,
    revision: 4,
    updatedAt: 1_800_000_000_000,
    activatedAt: 1_799_999_999_000,
    settlesAt: 1_800_000_002_000,
    ...overrides,
  };
}

function announcementControlPayload(revision: number) {
  if (revision === 0) {
    return {
      announcementState: {
        revision: 0,
        announcement: {
          id: '',
          message: '',
          enabled: false,
          expiresAt: null,
          updatedAt: '',
        },
        history: [],
      },
    };
  }
  const updatedAt = new Date(Date.UTC(2026, 0, revision)).toISOString();
  const announcement = {
    id: `announcement-${revision}`,
    message: `Revision ${revision}`,
    enabled: true,
    expiresAt: null,
    updatedAt,
  };
  return {
    announcementState: {
      revision,
      announcement,
      history: [{ ...announcement, action: 'published' }],
    },
  };
}

function serviceControlEnv(
  handler: (request: Request) => Response | Promise<Response>,
  options: {
    legacyNamespace?: boolean;
    legacyAnnouncementHandler?: (request: Request) => Response | Promise<Response>;
    separatedAnnouncementStatusHandler?: (request: Request) => Response | Promise<Response>;
  } = {},
): {
  env: Record<string, unknown>;
  fetch: ReturnType<typeof vi.fn>;
  legacyAnnouncementFetch: ReturnType<typeof vi.fn>;
  objectNames: string[];
} {
  const fetch = vi.fn(handler);
  const legacyAnnouncementFetch = vi.fn(
    options.legacyAnnouncementHandler || (() => Response.json(announcementControlPayload(0))),
  );
  const objectNames: string[] = [];
  const stubForName = (name: string) => {
    objectNames.push(name);
    if (name === ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME) {
      return {
        fetch: (request: Request) =>
          options.separatedAnnouncementStatusHandler &&
          new URL(request.url).pathname === ADMIN_ANNOUNCEMENT_STATUS_PATH
            ? options.separatedAnnouncementStatusHandler(request)
            : fetch(request),
      };
    }
    return {
      fetch: (request: Request) => {
        const pathname = new URL(request.url).pathname;
        if (request.method === 'HEAD' && pathname === SERVICE_CONTROL_STATUS_PATH) {
          return new Response(null, { status: 404 });
        }
        return pathname === ADMIN_ANNOUNCEMENT_STATUS_PATH
          ? legacyAnnouncementFetch(request)
          : fetch(request);
      },
    };
  };
  const namespace = options.legacyNamespace
    ? {
        idFromName: vi.fn((name: string) => `id:${name}`),
        get: vi.fn((id: string) => stubForName(id.slice(3))),
      }
    : { getByName: vi.fn((name: string) => stubForName(name)) };
  return {
    env: { MUSIXQUARE_SERVICE_CONTROL: namespace },
    fetch,
    legacyAnnouncementFetch,
    objectNames,
  };
}

afterEach(() => {
  clearServiceMaintenanceCacheForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('shared service-maintenance control', () => {
  it('reads maintenance history without changing the cached maintenance gate', async () => {
    const history = [{ enabled: true, revision: 3, updatedAt: 1_800_000_000_000 }];
    const { env, fetch } = serviceControlEnv((request) => {
      expect(new URL(request.url).pathname).toBe(SERVICE_CONTROL_HISTORY_PATH);
      expect(request.method).toBe('GET');
      return Response.json({ history, truncated: true });
    });
    await expect(readServiceMaintenanceHistory(env)).resolves.toEqual({
      status: 'ok',
      history,
      truncated: true,
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(readCachedServiceMaintenance(env).state).toBeNull();
  });

  it.each([
    {
      history: Array.from({ length: 65 }, (_, index) => ({
        enabled: true,
        revision: 65 - index,
        updatedAt: 1_800_000_000_000,
      })),
      truncated: false,
    },
    { history: [{ enabled: true, revision: 0, updatedAt: 1_800_000_000_000 }], truncated: false },
    {
      history: [{ enabled: true, revision: 1, updatedAt: Number.MAX_SAFE_INTEGER }],
      truncated: false,
    },
    {
      history: [
        { enabled: true, revision: 1, updatedAt: 1_800_000_000_000 },
        { enabled: true, revision: 1, updatedAt: 1_800_000_000_000 },
      ],
      truncated: false,
    },
    { history: [{ enabled: true, revision: 2, updatedAt: 1_800_000_000_000 }], truncated: false },
    { history: [], truncated: true },
  ])(
    'does not turn invalid maintenance history into a successful empty list (%#)',
    async (value) => {
      const { env } = serviceControlEnv(() => Response.json(value));
      await expect(readServiceMaintenanceHistory(env)).resolves.toEqual({ status: 'unavailable' });
    },
  );

  it('bounds an unavailable maintenance history read and supports an older producer without changing control state', async () => {
    await expect(readServiceMaintenanceHistory({})).resolves.toEqual({ status: 'unavailable' });
    const oldProducer = serviceControlEnv(() => new Response(null, { status: 404 }));
    await expect(readServiceMaintenanceHistory(oldProducer.env)).resolves.toEqual({
      status: 'unavailable',
    });
    vi.useFakeTimers();
    const stalled = serviceControlEnv(() => new Promise<Response>(() => {}));
    const read = readServiceMaintenanceHistory(stalled.env);
    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS);
    await expect(read).resolves.toEqual({ status: 'unavailable' });
    expect(readCachedServiceMaintenance(stalled.env).state).toBeNull();
  });

  it('hard-limits 121 barrier-concurrent consumes through a named rate object', async () => {
    // The rate object counts fixed calendar windows. Freeze the wall clock so a
    // slow, coverage-instrumented run cannot cross a minute boundary midway
    // through the burst and make the limit appear to reset.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const control = createAtomicRateControlBinding(121);
    const input = {
      scope: 'signaling-ws-open',
      identity: 'opaque-signaling-rate-identity',
      limit: 120,
      windowMs: 60_000,
    };

    const outcomes = await Promise.all(
      Array.from({ length: 121 }, () =>
        consumeAbuseRateLimit({ MUSIXQUARE_SERVICE_CONTROL: control.binding }, input),
      ),
    );

    expect(outcomes.filter((outcome) => outcome.status === 'ok' && outcome.allowed)).toHaveLength(
      120,
    );
    expect(outcomes.filter((outcome) => outcome.status === 'ok' && !outcome.allowed)).toHaveLength(
      1,
    );
    expect(
      new Set(outcomes.map((outcome) => (outcome.status === 'ok' ? outcome.resetAtMs : null))),
    ).toEqual(new Set([1_800_000_060_000]));
    expect(control.rateFetchCount()).toBe(121);
    expect(control.objectNames()).toEqual([
      'musixquare-abuse-rate-v1:signaling-ws-open:opaque-signaling-rate-identity',
    ]);
  });

  it('accepts base64url rate identities that begin with URL-safe punctuation', async () => {
    const fetch = vi.fn((_request: Request) =>
      Response.json({
        allowed: true,
        limit: 4,
        remaining: 3,
        resetAtMs: 1_800_000_060_000,
        retryAfterSeconds: 0,
      }),
    );
    const getByName = vi.fn(() => ({ fetch }));

    await expect(
      consumeAbuseRateLimit(
        { MUSIXQUARE_SERVICE_CONTROL: { getByName } },
        { scope: 'app-turn-capability', identity: '_base64url', limit: 4, windowMs: 60_000 },
      ),
    ).resolves.toMatchObject({ status: 'ok', allowed: true, remaining: 3 });
    expect(getByName).toHaveBeenCalledWith(
      'musixquare-abuse-rate-v1:app-turn-capability:_base64url',
    );
    const request = fetch.mock.calls[0]?.[0] as Request;
    expect(request.headers.get(ABUSE_RATE_RESPONSE_PROTOCOL_HEADER)).toBe(
      ABUSE_RATE_RESPONSE_PROTOCOL,
    );
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('consumes a negotiated single-counter result from headers without touching its body', async () => {
    const getReader = vi.fn();
    const cancel = vi.fn();
    const fetch = vi.fn(() => ({
      ok: true,
      status: 200,
      headers: new Headers({
        [ABUSE_RATE_RESPONSE_PROTOCOL_HEADER]: ABUSE_RATE_RESPONSE_PROTOCOL,
        [ABUSE_RATE_RESPONSE_RESULT_HEADER]: JSON.stringify({
          allowed: true,
          limit: 4,
          remaining: 3,
          resetAtMs: 1_800_000_060_000,
          retryAfterSeconds: 0,
        }),
      }),
      body: { getReader, cancel },
    }));
    const env = { MUSIXQUARE_SERVICE_CONTROL: { getByName: vi.fn(() => ({ fetch })) } };

    await expect(
      consumeAbuseRateLimit(env, {
        scope: 'app-turn-capability',
        identity: 'header-result',
        limit: 4,
        windowMs: 60_000,
      }),
    ).resolves.toMatchObject({ status: 'ok', allowed: true, remaining: 3 });
    expect(fetch).toHaveBeenCalledOnce();
    expect(getReader).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('falls back to one legacy response body without replaying the rate mutation', async () => {
    const encoded = new TextEncoder().encode(
      JSON.stringify({
        allowed: true,
        limit: 4,
        remaining: 3,
        resetAtMs: 1_800_000_060_000,
        retryAfterSeconds: 0,
      }),
    );
    const reader = {
      read: vi
        .fn()
        .mockResolvedValueOnce({ done: false, value: encoded })
        .mockResolvedValueOnce({ done: true }),
      cancel: vi.fn(),
      releaseLock: vi.fn(),
    };
    const getReader = vi.fn(() => reader);
    const fetch = vi.fn(() => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-length': String(encoded.byteLength) }),
      body: { getReader, cancel: vi.fn() },
    }));
    const env = { MUSIXQUARE_SERVICE_CONTROL: { getByName: vi.fn(() => ({ fetch })) } };

    await expect(
      consumeAbuseRateLimit(env, {
        scope: 'app-turn-capability',
        identity: 'legacy-body-result',
        limit: 4,
        windowMs: 60_000,
      }),
    ).resolves.toMatchObject({ status: 'ok', allowed: true, remaining: 3 });
    expect(fetch).toHaveBeenCalledOnce();
    expect(getReader).toHaveBeenCalledOnce();
    expect(reader.read).toHaveBeenCalledTimes(2);
    expect(reader.cancel).not.toHaveBeenCalled();
    expect(reader.releaseLock).toHaveBeenCalledOnce();
  });

  it('fails a malformed negotiated rate result closed without falling back to its body', async () => {
    const getReader = vi.fn();
    const cancel = vi.fn();
    const fetch = vi.fn(() => ({
      ok: true,
      status: 200,
      headers: new Headers({
        [ABUSE_RATE_RESPONSE_PROTOCOL_HEADER]: ABUSE_RATE_RESPONSE_PROTOCOL,
        [ABUSE_RATE_RESPONSE_RESULT_HEADER]: '{invalid',
      }),
      body: { getReader, cancel },
    }));
    const env = { MUSIXQUARE_SERVICE_CONTROL: { getByName: vi.fn(() => ({ fetch })) } };

    await expect(
      consumeAbuseRateLimit(env, {
        scope: 'app-turn-capability',
        identity: 'malformed-header-result',
        limit: 4,
        windowMs: 60_000,
      }),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(fetch).toHaveBeenCalledOnce();
    expect(getReader).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('fails an unknown negotiated rate protocol closed without opening its body', async () => {
    const getReader = vi.fn();
    const cancel = vi.fn();
    const fetch = vi.fn(() => ({
      ok: true,
      status: 200,
      headers: new Headers({
        [ABUSE_RATE_RESPONSE_PROTOCOL_HEADER]: 'headers-v999',
        [ABUSE_RATE_RESPONSE_RESULT_HEADER]: '{}',
      }),
      body: { getReader, cancel },
    }));
    const env = { MUSIXQUARE_SERVICE_CONTROL: { getByName: vi.fn(() => ({ fetch })) } };

    await expect(
      consumeAbuseRateLimit(env, {
        scope: 'app-turn-capability',
        identity: 'unknown-header-protocol',
        limit: 4,
        windowMs: 60_000,
      }),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(fetch).toHaveBeenCalledOnce();
    expect(getReader).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('does not touch a negotiated non-success rate body', async () => {
    const getReader = vi.fn();
    const cancel = vi.fn();
    const fetch = vi.fn(() => ({
      ok: false,
      status: 503,
      headers: new Headers({
        [ABUSE_RATE_RESPONSE_PROTOCOL_HEADER]: ABUSE_RATE_RESPONSE_PROTOCOL,
      }),
      body: { getReader, cancel },
    }));
    const env = { MUSIXQUARE_SERVICE_CONTROL: { getByName: vi.fn(() => ({ fetch })) } };

    await expect(
      consumeAbuseRateLimit(env, {
        scope: 'app-turn-capability',
        identity: 'status-only-error',
        limit: 4,
        windowMs: 60_000,
      }),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(fetch).toHaveBeenCalledOnce();
    expect(getReader).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('routes an opaque operation id through the idempotent v2 consume contract', async () => {
    const { env, fetch } = serviceControlEnv(() =>
      Response.json({
        allowed: true,
        limit: 4,
        remaining: 3,
        resetAtMs: 1_800_000_060_000,
        retryAfterSeconds: 0,
      }),
    );
    const operationId = `rs_${'A'.repeat(43)}`;

    await expect(
      consumeAbuseRateLimit(env, {
        scope: 'remote-share-upload',
        identity: 'session-ip:test',
        limit: 4,
        windowMs: 60_000,
        operationId,
      }),
    ).resolves.toMatchObject({ status: 'ok', allowed: true, remaining: 3 });
    const request = fetch.mock.calls[0]?.[0] as Request;
    expect(new URL(request.url).pathname).toBe(ABUSE_RATE_IDEMPOTENT_CONSUME_PATH);
    await expect(request.json()).resolves.toEqual({
      limit: 4,
      windowMs: 60_000,
      cost: 1,
      operationId,
    });
  });

  it('routes two ordered buckets through one named pair object and one fetch', async () => {
    const control = createAtomicRateControlBinding();

    const outcome = await consumeAbuseRateLimitPair(
      { MUSIXQUARE_SERVICE_CONTROL: control.binding },
      {
        scope: 'app-turn-config',
        identity: 'opaque-ip',
        limit: 150,
        windowMs: 60_000,
        secondary: { identity: 'opaque-token', limit: 4 },
      },
    );

    expect(outcome).toMatchObject({
      status: 'ok',
      allowed: true,
      deniedBy: null,
      primary: { remaining: 149 },
      secondary: { remaining: 3 },
    });
    expect(control.rateFetchCount()).toBe(1);
    expect(control.objectNames()).toEqual([
      'musixquare-abuse-rate-pair-v1:app-turn-config:opaque-ip',
    ]);
  });

  it('does not charge the shared primary bucket when only one secondary identity is exhausted', async () => {
    const control = createAtomicRateControlBinding();
    const env = { MUSIXQUARE_SERVICE_CONTROL: control.binding };
    const consume = (secondaryIdentity: string) =>
      consumeAbuseRateLimitPair(env, {
        scope: 'app-turn-config',
        identity: 'shared-private-relay-ip',
        limit: 2,
        windowMs: 60_000,
        secondary: { identity: secondaryIdentity, limit: 1 },
      });

    await expect(consume('browser-a')).resolves.toMatchObject({
      status: 'ok',
      allowed: true,
      primary: { remaining: 1 },
      secondary: { remaining: 0 },
    });
    await expect(consume('browser-a')).resolves.toMatchObject({
      status: 'ok',
      allowed: false,
      deniedBy: 'secondary',
      primary: { remaining: 1 },
    });
    await expect(consume('browser-b')).resolves.toMatchObject({
      status: 'ok',
      allowed: true,
      primary: { remaining: 0 },
    });
  });

  it('validates a primary denial without requiring a secondary projection', async () => {
    const { env } = serviceControlEnv(() =>
      Response.json({
        allowed: false,
        deniedBy: 'primary',
        primary: {
          allowed: false,
          limit: 150,
          remaining: 0,
          resetAtMs: 1_800_000_060_000,
          retryAfterSeconds: 30,
        },
        secondary: null,
      }),
    );

    await expect(
      consumeAbuseRateLimitPair(env, {
        scope: 'app-turn-config',
        identity: 'opaque-ip',
        limit: 150,
        windowMs: 60_000,
        secondary: { identity: 'opaque-token', limit: 4 },
      }),
    ).resolves.toMatchObject({
      status: 'ok',
      allowed: false,
      deniedBy: 'primary',
      retryAfterSeconds: 30,
      secondary: null,
    });
  });

  it('consumes a negotiated pair result from headers without touching its body', async () => {
    const getReader = vi.fn();
    const cancel = vi.fn();
    const resetAtMs = 1_800_000_060_000;
    const fetch = vi.fn(() => ({
      ok: true,
      status: 200,
      headers: new Headers({
        [ABUSE_RATE_RESPONSE_PROTOCOL_HEADER]: ABUSE_RATE_RESPONSE_PROTOCOL,
        [ABUSE_RATE_RESPONSE_RESULT_HEADER]: JSON.stringify({
          allowed: false,
          deniedBy: 'secondary',
          primary: {
            allowed: true,
            limit: 150,
            remaining: 149,
            resetAtMs,
            retryAfterSeconds: 0,
          },
          secondary: {
            allowed: false,
            limit: 4,
            remaining: 0,
            resetAtMs,
            retryAfterSeconds: 30,
          },
        }),
      }),
      body: { getReader, cancel },
    }));
    const env = { MUSIXQUARE_SERVICE_CONTROL: { getByName: vi.fn(() => ({ fetch })) } };

    await expect(
      consumeAbuseRateLimitPair(env, {
        scope: 'app-turn-config',
        identity: 'header-pair-result',
        limit: 150,
        windowMs: 60_000,
        secondary: { identity: 'opaque-token', limit: 4 },
      }),
    ).resolves.toMatchObject({
      status: 'ok',
      allowed: false,
      deniedBy: 'secondary',
      retryAfterSeconds: 30,
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(getReader).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('fails pair consumption closed on a contradictory internal response', async () => {
    const { env, fetch } = serviceControlEnv(() =>
      Response.json({
        allowed: true,
        deniedBy: null,
        primary: {
          allowed: true,
          limit: 150,
          remaining: 149,
          resetAtMs: 1_800_000_060_000,
          retryAfterSeconds: 0,
        },
        secondary: null,
      }),
    );

    await expect(
      consumeAbuseRateLimitPair(env, {
        scope: 'app-turn-config',
        identity: 'opaque-ip',
        limit: 150,
        windowMs: 60_000,
        secondary: { identity: 'opaque-token', limit: 4 },
      }),
    ).resolves.toEqual({ status: 'unavailable' });
    const request = fetch.mock.calls[0]?.[0] as Request;
    expect(new URL(request.url).pathname).toBe(ABUSE_RATE_PAIR_CONSUME_PATH);
    await expect(request.json()).resolves.toEqual({
      limit: 150,
      windowMs: 60_000,
      cost: 1,
      secondaryIdentity: 'opaque-token',
      secondaryLimit: 4,
      secondaryCost: 1,
    });
  });

  it('fails pair consumption closed on impossible cost, retry, and reset projections', async () => {
    const resetAtMs = 1_800_000_060_000;
    const canonical = {
      allowed: true,
      deniedBy: null,
      primary: {
        allowed: true,
        limit: 150,
        remaining: 149,
        resetAtMs,
        retryAfterSeconds: 0,
      },
      secondary: {
        allowed: true,
        limit: 4,
        remaining: 3,
        resetAtMs,
        retryAfterSeconds: 0,
      },
    };
    const cases = [
      {
        payload: canonical,
        cost: 2,
        secondaryCost: 1,
      },
      {
        payload: {
          ...canonical,
          primary: { ...canonical.primary, retryAfterSeconds: 1 },
        },
        cost: 1,
        secondaryCost: 1,
      },
      {
        payload: {
          ...canonical,
          secondary: { ...canonical.secondary, resetAtMs: resetAtMs + 60_000 },
        },
        cost: 1,
        secondaryCost: 1,
      },
      {
        payload: {
          ...canonical,
          allowed: false,
          deniedBy: 'secondary',
          secondary: {
            ...canonical.secondary,
            allowed: false,
            remaining: 0,
            retryAfterSeconds: 0,
          },
        },
        cost: 1,
        secondaryCost: 1,
      },
    ];

    for (const testCase of cases) {
      const { env } = serviceControlEnv(() => Response.json(testCase.payload));
      await expect(
        consumeAbuseRateLimitPair(env, {
          scope: 'app-turn-config',
          identity: 'opaque-ip',
          limit: 150,
          windowMs: 60_000,
          cost: testCase.cost,
          secondary: {
            identity: 'opaque-token',
            limit: 4,
            cost: testCase.secondaryCost,
          },
        }),
      ).resolves.toEqual({ status: 'unavailable' });
    }
  });

  it('rejects a pair request whose secondary cost can outrun its primary count', async () => {
    const { env, fetch } = serviceControlEnv(() => {
      throw new Error('invalid pair input must not reach the binding');
    });

    await expect(
      consumeAbuseRateLimitPair(env, {
        scope: 'app-turn-config',
        identity: 'opaque-ip',
        limit: 150,
        windowMs: 60_000,
        cost: 1,
        secondary: { identity: 'opaque-token', limit: 4, cost: 2 },
      }),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps an intentionally unbound local environment operational but observable', async () => {
    expect(inactiveServiceMaintenanceState()).toEqual({
      enabled: false,
      revision: 0,
      updatedAt: null,
      activatedAt: null,
      settlesAt: null,
      controlUnavailable: true,
    });
    await expect(readServiceMaintenance({})).resolves.toEqual(inactiveServiceMaintenanceState());
    await expect(
      gateServiceMaintenance(new Request('https://musixquare.com/api/security-config'), {}),
    ).resolves.toBeNull();
  });

  it('normalizes only complete canonical control states', () => {
    expect(
      normalizeServiceMaintenanceState({
        enabled: true,
        revision: 8,
        updatedAt: 1_800_000_000_000,
        activatedAt: 1_799_999_999_000,
      }),
    ).toEqual({
      enabled: true,
      revision: 8,
      updatedAt: 1_800_000_000_000,
      activatedAt: 1_799_999_999_000,
      settlesAt: 1_800_000_002_000,
    });
    expect(normalizeServiceMaintenanceState({ enabled: true, revision: 1 })).toBeNull();
    expect(normalizeServiceMaintenanceState({ enabled: false, revision: -1 })).toBeNull();
    expect(normalizeServiceMaintenanceState(null)).toBeNull();
  });

  it('reads versioned status headers without opening or cancelling the response body', async () => {
    const getReader = vi.fn(() => {
      throw new Error('status body must remain untouched');
    });
    const cancel = vi.fn(() => {
      throw new Error('status body must not be cancelled');
    });
    const fetch = vi.fn((_request: Request) =>
      Promise.resolve({
        body: { getReader, cancel },
        headers: new Headers({
          [SERVICE_CONTROL_STATUS_VERSION_HEADER]: '1',
          [SERVICE_CONTROL_STATUS_ENABLED_HEADER]: '1',
          [SERVICE_CONTROL_STATUS_REVISION_HEADER]: '8',
          [SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER]: '1800000000000',
          [SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER]: '1799999999000',
        }),
        ok: true,
        status: 200,
      }),
    );
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn(() => ({ fetch })),
      },
    };

    await expect(readServiceMaintenance(env)).resolves.toEqual({
      enabled: true,
      revision: 8,
      updatedAt: 1_800_000_000_000,
      activatedAt: 1_799_999_999_000,
      settlesAt: 1_800_000_002_000,
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ method: 'HEAD' }));
    expect(getReader).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('fails closed on malformed versioned status headers without falling back to the body', async () => {
    const getReader = vi.fn();
    const cancel = vi.fn();
    const fetch = vi.fn(() =>
      Promise.resolve({
        body: { getReader, cancel },
        headers: new Headers({
          [SERVICE_CONTROL_STATUS_VERSION_HEADER]: '1',
          [SERVICE_CONTROL_STATUS_ENABLED_HEADER]: '1',
          [SERVICE_CONTROL_STATUS_REVISION_HEADER]: 'not-a-revision',
          [SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER]: '1800000000000',
          [SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER]: '1799999999000',
        }),
        ok: true,
        status: 200,
      }),
    );
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn(() => ({ fetch })),
      },
    };

    await expect(readServiceMaintenance(env)).resolves.toMatchObject({
      enabled: true,
      controlUnavailable: true,
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(getReader).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('falls back to legacy JSON only when the status HEAD route is explicitly unavailable', async () => {
    const methods: string[] = [];
    const fetch = vi.fn((request: Request) => {
      methods.push(request.method);
      if (request.method === 'HEAD') return Promise.resolve(new Response(null, { status: 404 }));
      return Promise.resolve(Response.json({ serviceStatus: activeState() }));
    });
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn(() => ({ fetch })),
      },
    };

    await expect(readServiceMaintenance(env)).resolves.toMatchObject({
      enabled: true,
      revision: 4,
    });
    expect(methods).toEqual(['HEAD', 'GET']);
  });

  it('does not reopen the legacy body path for a headerless successful HEAD response', async () => {
    const fetch = vi.fn((_request: Request) =>
      Promise.resolve(Response.json({ serviceStatus: activeState() })),
    );
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn(() => ({ fetch })),
      },
    };

    await expect(readServiceMaintenance(env)).resolves.toMatchObject({
      enabled: true,
      controlUnavailable: true,
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ method: 'HEAD' }));
  });

  it('bounds a stalled status HEAD without attempting a legacy GET', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn((_request: Request) => new Promise<Response>(() => {}));
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn(() => ({ fetch })),
      },
    };
    const read = readServiceMaintenance(env);

    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS);
    await expect(read).resolves.toMatchObject({ enabled: true, controlUnavailable: true });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ method: 'HEAD' }));
  });

  it('deduplicates and caches ordinary reads while fresh reads bypass the cache', async () => {
    const first = activeState();
    const second = activeState({ revision: 5, updatedAt: 1_800_000_001_000 });
    const control = serviceControlEnv((request) => {
      expect(new URL(request.url).pathname).toBe(SERVICE_CONTROL_STATUS_PATH);
      return Response.json({
        serviceStatus: control.fetch.mock.calls.length === 1 ? first : second,
      });
    });

    const context = { waitUntil: vi.fn() };
    const [left, right] = await Promise.all([
      readServiceMaintenance(control.env, { context }),
      readServiceMaintenance(control.env, { context }),
    ]);
    expect(left.revision).toBe(4);
    expect(right.revision).toBe(4);
    expect(context.waitUntil).toHaveBeenCalledTimes(1);
    expect(control.fetch).toHaveBeenCalledTimes(1);

    expect((await readServiceMaintenance(control.env)).revision).toBe(4);
    expect(control.fetch).toHaveBeenCalledTimes(1);
    expect((await readServiceMaintenance(control.env, { fresh: true })).revision).toBe(5);
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['maintenance', 'failure'],
    ['maintenance', 'lower'],
    ['maintenance', 'equal'],
    ['announcement', 'failure'],
    ['announcement', 'lower'],
    ['announcement', 'equal'],
  ] as const)(
    'does not let an older unowned %s %s replace a newer successful read or extend its TTL',
    async (kind, outcome) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const cacheTtl = kind === 'maintenance' ? 1_000 : 30_000;
      let finishOlder!: (response: Response) => void;
      const olderResponse = new Promise<Response>((resolve) => {
        finishOlder = resolve;
      });
      const expected =
        kind === 'maintenance'
          ? activeState({ enabled: false, activatedAt: null })
          : { status: 'ok', payload: announcementControlPayload(4) };
      const control = serviceControlEnv(() =>
        control.fetch.mock.calls.length === 1
          ? olderResponse
          : Response.json(
              kind === 'maintenance' ? { serviceStatus: expected } : announcementControlPayload(4),
            ),
      );
      const read = () =>
        kind === 'maintenance'
          ? readServiceMaintenance(control.env)
          : readAdminAnnouncementControl(control.env);
      const older = read();
      await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
      await expect(read()).resolves.toEqual(expected);
      const cachedAt = Date.now();
      vi.setSystemTime(cachedAt + cacheTtl - 1);
      const oldRevision = outcome === 'lower' ? 3 : 4;
      finishOlder(
        outcome === 'failure'
          ? Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 })
          : Response.json(
              kind === 'maintenance'
                ? {
                    serviceStatus: activeState({
                      enabled: false,
                      activatedAt: null,
                      revision: oldRevision,
                    }),
                  }
                : announcementControlPayload(oldRevision),
            ),
      );
      await expect(older).resolves.toEqual(expected);
      await expect(read()).resolves.toEqual(expected);
      expect(control.fetch).toHaveBeenCalledTimes(2);
      vi.setSystemTime(cachedAt + cacheTtl + 1);
      await expect(read()).resolves.toEqual(expected);
      expect(control.fetch).toHaveBeenCalledTimes(3);
    },
  );

  it.each(['maintenance', 'announcement'] as const)(
    'retains a higher canonical revision from an older unowned %s read',
    async (kind) => {
      let finishOlder!: (response: Response) => void;
      const olderResponse = new Promise<Response>((resolve) => {
        finishOlder = resolve;
      });
      const olderValue =
        kind === 'maintenance' ? activeState({ revision: 5 }) : announcementControlPayload(5);
      const newerValue =
        kind === 'maintenance'
          ? activeState({ enabled: false, activatedAt: null, revision: 4 })
          : announcementControlPayload(4);
      const control = serviceControlEnv(() =>
        control.fetch.mock.calls.length === 1
          ? olderResponse
          : Response.json(kind === 'maintenance' ? { serviceStatus: newerValue } : newerValue),
      );
      const read = () =>
        kind === 'maintenance'
          ? readServiceMaintenance(control.env)
          : readAdminAnnouncementControl(control.env);
      const older = read();
      await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
      await expect(read()).resolves.toEqual(
        kind === 'maintenance' ? newerValue : { status: 'ok', payload: newerValue },
      );
      finishOlder(
        Response.json(kind === 'maintenance' ? { serviceStatus: olderValue } : olderValue),
      );
      const expected = kind === 'maintenance' ? olderValue : { status: 'ok', payload: olderValue };
      await expect(older).resolves.toEqual(expected);
      await expect(read()).resolves.toEqual(expected);
    },
  );

  it.each(['maintenance', 'announcement'] as const)(
    'does not reopen a newer unavailable %s outcome from an older higher-revision success',
    async (kind) => {
      let finishOlder!: (response: Response) => void;
      const olderResponse = new Promise<Response>((resolve) => {
        finishOlder = resolve;
      });
      const control = serviceControlEnv(() =>
        control.fetch.mock.calls.length === 1
          ? olderResponse
          : Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 }),
      );
      const read = () =>
        kind === 'maintenance'
          ? readServiceMaintenance(control.env)
          : readAdminAnnouncementControl(control.env);
      const older = read();
      await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
      const unavailable = await read();
      expect(unavailable).toMatchObject(
        kind === 'maintenance'
          ? { enabled: true, controlUnavailable: true }
          : { status: 'unavailable' },
      );
      finishOlder(
        Response.json(
          kind === 'maintenance'
            ? { serviceStatus: activeState({ revision: 5, enabled: false, activatedAt: null }) }
            : announcementControlPayload(5),
        ),
      );
      await expect(older).resolves.toEqual(unavailable);
      await expect(read()).resolves.toEqual(unavailable);
      expect(control.fetch).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    ['maintenance', 'failure'],
    ['maintenance', 'higher'],
    ['announcement', 'failure'],
    ['announcement', 'higher'],
  ] as const)(
    'does not return expired %s cache from an older %s completion while a newer read is pending',
    async (kind, outcome) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      let finishOlder!: (response: Response) => void;
      let finishNewest!: (response: Response) => void;
      const olderResponse = new Promise<Response>((resolve) => {
        finishOlder = resolve;
      });
      const newestResponse = new Promise<Response>((resolve) => {
        finishNewest = resolve;
      });
      const responseAtRevision = (revision: number) =>
        Response.json(
          kind === 'maintenance'
            ? { serviceStatus: activeState({ revision, enabled: false, activatedAt: null }) }
            : announcementControlPayload(revision),
        );
      const control = serviceControlEnv(() =>
        control.fetch.mock.calls.length === 1
          ? olderResponse
          : control.fetch.mock.calls.length === 2
            ? responseAtRevision(4)
            : newestResponse,
      );
      const read = () =>
        kind === 'maintenance'
          ? readServiceMaintenance(control.env)
          : readAdminAnnouncementControl(control.env);
      const older = read();
      await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
      await read();
      vi.setSystemTime(Date.now() + (kind === 'maintenance' ? 1_000 : 30_000));
      const newest = read();
      await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(3));
      finishOlder(
        outcome === 'failure'
          ? Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 })
          : responseAtRevision(5),
      );
      await expect(older).resolves.toMatchObject(
        kind === 'maintenance'
          ? { enabled: true, controlUnavailable: true }
          : { status: 'unavailable' },
      );
      finishNewest(responseAtRevision(4));
      const expectedRevision = outcome === 'higher' ? 5 : 4;
      await expect(newest).resolves.toMatchObject(
        kind === 'maintenance'
          ? { enabled: false, revision: expectedRevision }
          : { status: 'ok', payload: { announcementState: { revision: expectedRevision } } },
      );
      expect(control.fetch).toHaveBeenCalledTimes(3);
    },
  );

  it('never lets an older status read reopen maintenance after a mutation', async () => {
    const oldState = activeState({
      enabled: false,
      revision: 1,
      updatedAt: 1_800_000_000_000,
      activatedAt: null,
    });
    const enabledState = activeState({
      enabled: true,
      revision: 2,
      updatedAt: 1_800_000_001_000,
      activatedAt: 1_800_000_001_000,
      settlesAt: 1_800_000_003_000,
    });
    let oldBody!: ReadableStreamDefaultController<Uint8Array>;
    const control = serviceControlEnv((request) => {
      const path = new URL(request.url).pathname;
      if (path === SERVICE_CONTROL_STATE_PATH) {
        return Response.json({ serviceStatus: enabledState });
      }
      expect(path).toBe(SERVICE_CONTROL_STATUS_PATH);
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            oldBody = controller;
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      );
    });

    const oldRead = readServiceMaintenance(control.env, { fresh: true });
    await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
    await expect(
      updateServiceMaintenance(control.env, {
        enabled: true,
        expectedRevision: 1,
        requestId: 'maintenance-generation-fence',
      }),
    ).resolves.toEqual({ status: 'ok', state: enabledState });

    oldBody.enqueue(new TextEncoder().encode(JSON.stringify({ serviceStatus: oldState })));
    oldBody.close();

    await expect(oldRead).resolves.toEqual(enabledState);
    await expect(readServiceMaintenance(control.env)).resolves.toEqual(enabledState);
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps the newest-started maintenance mutation in cache when responses finish out of order', async () => {
    const enabledState = activeState({
      enabled: true,
      revision: 2,
      updatedAt: 1_800_000_001_000,
      activatedAt: 1_800_000_001_000,
      settlesAt: 1_800_000_003_000,
    });
    const disabledState = activeState({
      enabled: false,
      revision: 3,
      updatedAt: 1_800_000_002_000,
      activatedAt: null,
      settlesAt: 1_800_000_004_000,
    });
    let firstBody!: ReadableStreamDefaultController<Uint8Array>;
    let mutations = 0;
    const control = serviceControlEnv((request) => {
      expect(new URL(request.url).pathname).toBe(SERVICE_CONTROL_STATE_PATH);
      mutations += 1;
      if (mutations > 1) return Response.json({ serviceStatus: disabledState });
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            firstBody = controller;
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      );
    });

    const first = updateServiceMaintenance(control.env, {
      enabled: true,
      expectedRevision: 1,
      requestId: 'maintenance-out-of-order-first',
    });
    await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
    await expect(
      updateServiceMaintenance(control.env, {
        enabled: false,
        expectedRevision: 2,
        requestId: 'maintenance-out-of-order-second',
      }),
    ).resolves.toEqual({ status: 'ok', state: disabledState });

    firstBody.enqueue(new TextEncoder().encode(JSON.stringify({ serviceStatus: enabledState })));
    firstBody.close();
    await expect(first).resolves.toEqual({ status: 'ok', state: enabledState });
    await expect(readServiceMaintenance(control.env)).resolves.toEqual(disabledState);
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('promotes a superseded maintenance response only when it carries a higher canonical revision', async () => {
    const revisionTwo = activeState({
      enabled: false,
      revision: 2,
      updatedAt: 1_800_000_001_000,
      activatedAt: null,
      settlesAt: 1_800_000_003_000,
    });
    const revisionThree = activeState({
      enabled: true,
      revision: 3,
      updatedAt: 1_800_000_002_000,
      activatedAt: 1_800_000_002_000,
      settlesAt: 1_800_000_004_000,
    });
    let firstBody!: ReadableStreamDefaultController<Uint8Array>;
    let mutations = 0;
    const control = serviceControlEnv((request) => {
      expect(new URL(request.url).pathname).toBe(SERVICE_CONTROL_STATE_PATH);
      mutations += 1;
      if (mutations > 1) return Response.json({ serviceStatus: revisionTwo });
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            firstBody = controller;
          },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const first = updateServiceMaintenance(control.env, {
      enabled: true,
      expectedRevision: 1,
      requestId: 'maintenance-higher-revision-first',
    });
    await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
    await expect(
      updateServiceMaintenance(control.env, {
        enabled: false,
        expectedRevision: 1,
        requestId: 'maintenance-higher-revision-second',
      }),
    ).resolves.toEqual({ status: 'ok', state: revisionTwo });

    firstBody.enqueue(new TextEncoder().encode(JSON.stringify({ serviceStatus: revisionThree })));
    firstBody.close();
    await expect(first).resolves.toEqual({ status: 'conflict', state: revisionThree });
    await expect(readServiceMaintenance(control.env)).resolves.toEqual(revisionThree);
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps maintenance fail-closed when the newest mutation is unavailable', async () => {
    const revisionThree = activeState({
      enabled: false,
      revision: 3,
      updatedAt: 1_800_000_002_000,
      activatedAt: null,
      settlesAt: 1_800_000_004_000,
    });
    let firstBody!: ReadableStreamDefaultController<Uint8Array>;
    let mutations = 0;
    const control = serviceControlEnv((request) => {
      expect(new URL(request.url).pathname).toBe(SERVICE_CONTROL_STATE_PATH);
      mutations += 1;
      if (mutations > 1) return Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 });
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            firstBody = controller;
          },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const first = updateServiceMaintenance(control.env, {
      enabled: false,
      expectedRevision: 1,
      requestId: 'maintenance-unavailable-first',
    });
    await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
    await expect(
      updateServiceMaintenance(control.env, {
        enabled: true,
        expectedRevision: 2,
        requestId: 'maintenance-unavailable-second',
      }),
    ).resolves.toMatchObject({ status: 'unavailable', state: { controlUnavailable: true } });

    firstBody.enqueue(new TextEncoder().encode(JSON.stringify({ serviceStatus: revisionThree })));
    firstBody.close();
    await expect(first).resolves.toEqual({ status: 'conflict', state: revisionThree });
    await expect(readServiceMaintenance(control.env)).resolves.toMatchObject({
      enabled: true,
      controlUnavailable: true,
    });
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps public cached reads closed when a status read overtakes an ambiguous mutation', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-21T00:00:00.000Z'));
    const disabledState = activeState({
      enabled: false,
      revision: 3,
      updatedAt: 1_800_000_002_000,
      activatedAt: null,
      settlesAt: 1_800_000_004_000,
    });
    const enabledState = activeState({
      enabled: true,
      revision: 4,
      updatedAt: 1_800_000_003_000,
      activatedAt: 1_800_000_003_000,
      settlesAt: 1_800_000_005_000,
    });
    let statusReadCount = 0;
    const control = serviceControlEnv((request) => {
      const path = new URL(request.url).pathname;
      if (path === SERVICE_CONTROL_STATUS_PATH) {
        statusReadCount += 1;
        return Response.json({
          serviceStatus: statusReadCount < 3 ? disabledState : enabledState,
        });
      }
      expect(path).toBe(SERVICE_CONTROL_STATE_PATH);
      return Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 });
    });

    await expect(readServiceMaintenance(control.env, { fresh: true })).resolves.toEqual(
      disabledState,
    );
    await expect(
      updateServiceMaintenance(control.env, {
        enabled: true,
        expectedRevision: disabledState.revision,
        requestId: 'maintenance-ambiguous-enable',
      }),
    ).resolves.toMatchObject({ status: 'unavailable', state: { controlUnavailable: true } });

    expect(readCachedServiceMaintenance(control.env)).toMatchObject({
      state: { enabled: true, controlUnavailable: true },
      refreshNeeded: false,
    });

    await vi.advanceTimersByTimeAsync(1_001);
    expect(readCachedServiceMaintenance(control.env)).toMatchObject({
      state: { enabled: true, controlUnavailable: true },
      refreshNeeded: true,
    });

    await expect(readServiceMaintenance(control.env, { fresh: true })).resolves.toMatchObject({
      enabled: true,
      controlUnavailable: true,
    });
    expect(readCachedServiceMaintenance(control.env)).toMatchObject({
      state: { enabled: true, controlUnavailable: true },
      refreshNeeded: false,
    });

    await vi.advanceTimersByTimeAsync(1_001);
    await expect(readServiceMaintenance(control.env, { fresh: true })).resolves.toEqual(
      enabledState,
    );
    expect(readCachedServiceMaintenance(control.env)).toEqual({
      state: enabledState,
      refreshNeeded: false,
    });
  });

  it('keeps every ambiguous mutation fenced when a newer no-op mutation completes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-21T00:00:00.000Z'));
    const disabledState = activeState({
      enabled: false,
      revision: 3,
      updatedAt: 1_800_000_002_000,
      activatedAt: null,
      settlesAt: 1_800_000_004_000,
    });
    const enabledState = activeState({
      enabled: true,
      revision: 4,
      updatedAt: 1_800_000_003_000,
      activatedAt: 1_800_000_003_000,
      settlesAt: 1_800_000_005_000,
    });
    let statusReadCount = 0;
    const control = serviceControlEnv(async (request) => {
      const path = new URL(request.url).pathname;
      if (path === SERVICE_CONTROL_STATUS_PATH) {
        statusReadCount += 1;
        return Response.json({
          serviceStatus: statusReadCount < 3 ? disabledState : enabledState,
        });
      }
      expect(path).toBe(SERVICE_CONTROL_STATE_PATH);
      const body = (await request.json()) as { requestId?: string };
      return body.requestId === 'maintenance-stalled-enable'
        ? Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 })
        : Response.json({ serviceStatus: disabledState });
    });

    await expect(readServiceMaintenance(control.env, { fresh: true })).resolves.toEqual(
      disabledState,
    );
    await expect(
      updateServiceMaintenance(control.env, {
        enabled: true,
        expectedRevision: disabledState.revision,
        requestId: 'maintenance-stalled-enable',
      }),
    ).resolves.toMatchObject({ status: 'unavailable' });
    await expect(
      updateServiceMaintenance(control.env, {
        enabled: false,
        expectedRevision: disabledState.revision,
        requestId: 'maintenance-definitive-noop-disable',
      }),
    ).resolves.toEqual({ status: 'ok', state: disabledState });

    expect(readCachedServiceMaintenance(control.env)).toMatchObject({
      state: { enabled: true, controlUnavailable: true },
      refreshNeeded: false,
    });

    await vi.advanceTimersByTimeAsync(1_001);
    await expect(readServiceMaintenance(control.env, { fresh: true })).resolves.toMatchObject({
      enabled: true,
      controlUnavailable: true,
    });

    await vi.advanceTimersByTimeAsync(1_001);
    await expect(readServiceMaintenance(control.env, { fresh: true })).resolves.toEqual(
      enabledState,
    );
    expect(readCachedServiceMaintenance(control.env)).toEqual({
      state: enabledState,
      refreshNeeded: false,
    });
  });

  it('reads the stored state again after a maintenance change lost its request', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-21T00:00:00.000Z'));
    const maintenance = activeState({ revision: 4 });
    const resumed = activeState({ enabled: false, revision: 5, activatedAt: null });
    let stored = maintenance;
    const control = serviceControlEnv((request) =>
      new URL(request.url).pathname === SERVICE_CONTROL_STATE_PATH
        ? new Promise<Response>(() => {})
        : Response.json({ serviceStatus: stored }),
    );
    await readServiceMaintenance(control.env, { fresh: true });
    const startedAt = Date.now();
    updateServiceMaintenance(control.env, {
      enabled: false,
      expectedRevision: maintenance.revision,
      requestId: 'maintenance-closed-page',
    }).catch(() => undefined);
    // The runtime cancels an ended request together with its timers, so the
    // change never reports back. The object stored it all the same.
    vi.clearAllTimers();
    stored = resumed;

    vi.setSystemTime(startedAt + SERVICE_CONTROL_MUTATION_MAX_MS);
    expect(readCachedServiceMaintenance(control.env)).toMatchObject({
      state: { enabled: true, controlUnavailable: true },
      refreshNeeded: false,
    });
    vi.setSystemTime(startedAt + SERVICE_CONTROL_MUTATION_MAX_MS + 1);
    expect(readCachedServiceMaintenance(control.env)).toMatchObject({
      state: { enabled: true, controlUnavailable: true },
      refreshNeeded: true,
    });
    await expect(readServiceMaintenance(control.env)).resolves.toEqual(resumed);
    expect(readCachedServiceMaintenance(control.env).state).toEqual(resumed);
  });

  it('follows an unchanged stored state once an unknown change can no longer arrive', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-21T00:00:00.000Z'));
    const open = activeState({ enabled: false, revision: 3, activatedAt: null });
    const control = serviceControlEnv((request) =>
      new URL(request.url).pathname === SERVICE_CONTROL_STATE_PATH
        ? Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 })
        : Response.json({ serviceStatus: open }),
    );
    const startedAt = Date.now();
    await updateServiceMaintenance(control.env, {
      enabled: true,
      expectedRevision: open.revision,
      requestId: 'maintenance-never-stored',
    });

    vi.setSystemTime(startedAt + SERVICE_CONTROL_MUTATION_UNKNOWN_MAX_MS);
    await expect(readServiceMaintenance(control.env, { fresh: true })).resolves.toMatchObject({
      enabled: true,
      controlUnavailable: true,
    });
    vi.setSystemTime(startedAt + SERVICE_CONTROL_MUTATION_UNKNOWN_MAX_MS + 1);
    await expect(readServiceMaintenance(control.env, { fresh: true })).resolves.toEqual(open);
    expect(readCachedServiceMaintenance(control.env).state).toEqual(open);
  });

  it('supports the idFromName namespace shape and fails closed on bound RPC failure', async () => {
    const healthy = serviceControlEnv(() => Response.json({ serviceStatus: activeState() }), {
      legacyNamespace: true,
    });
    await expect(readServiceMaintenance(healthy.env)).resolves.toMatchObject({
      enabled: true,
      revision: 4,
    });

    const failing = serviceControlEnv(() => Promise.reject(new Error('control unavailable')));
    await expect(readServiceMaintenance(failing.env)).resolves.toEqual({
      enabled: true,
      revision: 0,
      updatedAt: null,
      activatedAt: null,
      settlesAt: null,
      controlUnavailable: true,
    });
  });

  it('keeps maintenance available while the separated announcement object is stalled', async () => {
    let releaseAnnouncement!: (response: Response) => void;
    const announcementFetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          releaseAnnouncement = resolve;
        }),
    );
    const maintenanceFetch = vi.fn((request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === SERVICE_CONTROL_STATUS_PATH) {
        if (request.method === 'HEAD') return new Response(null, { status: 404 });
        return Response.json({ serviceStatus: activeState({ enabled: false }) });
      }
      if (path === SERVICE_CONTROL_STATE_PATH) {
        return Response.json({
          serviceStatus: activeState({
            enabled: false,
            revision: 5,
            updatedAt: 1_800_000_001_000,
            activatedAt: null,
            settlesAt: 1_800_000_003_000,
          }),
        });
      }
      return Response.json(announcementControlPayload(0));
    });
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn((name: string) => ({
          fetch:
            name === ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME ? announcementFetch : maintenanceFetch,
        })),
      },
    };

    const stalled = readAdminAnnouncementControl(env, { fresh: true });
    await vi.waitFor(() => expect(announcementFetch).toHaveBeenCalledTimes(1));
    await expect(readServiceMaintenance(env, { fresh: true })).resolves.toMatchObject({
      enabled: false,
      revision: 4,
    });
    await expect(
      updateServiceMaintenance(env, {
        enabled: false,
        expectedRevision: 4,
        requestId: 'maintenance-during-announcement-stall',
      }),
    ).resolves.toMatchObject({ status: 'ok', state: { enabled: false, revision: 5 } });
    expect(maintenanceFetch).toHaveBeenCalledWith(expect.objectContaining({ method: 'GET' }));
    expect(maintenanceFetch).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST' }));

    releaseAnnouncement(Response.json(announcementControlPayload(1)));
    await expect(stalled).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(1),
    });
  });

  it('falls back to the old shared announcement and atomically migrates its revision and history', async () => {
    const legacy = announcementControlPayload(2);
    const migrated = announcementControlPayload(3);
    let separated = announcementControlPayload(0);
    const separatedFetch = vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === ADMIN_ANNOUNCEMENT_STATUS_PATH) return Response.json(separated);
      expect(path).toBe(ADMIN_ANNOUNCEMENT_STATE_PATH);
      expect(request.headers.get('X-Musixquare-Admin-Announcement-Migration')).toBe('1');
      await expect(request.clone().json()).resolves.toMatchObject({
        expectedRevision: 2,
        baseHistory: legacy.announcementState.history,
      });
      separated = migrated;
      return Response.json(migrated);
    });
    const legacyFetch = vi.fn(() => Response.json(legacy));
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn((name: string) => ({
          fetch: name === ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME ? separatedFetch : legacyFetch,
        })),
      },
    };

    await expect(readAdminAnnouncementControl(env, { fresh: true })).resolves.toEqual({
      status: 'ok',
      payload: legacy,
    });
    await expect(
      updateAdminAnnouncementControl(env, {
        message: 'Revision 3',
        enabled: true,
        expiresAt: null,
        expectedRevision: 2,
        requestId: 'announcement-separated-migration',
        baseHistory: [],
      }),
    ).resolves.toEqual({ status: 'ok', payload: migrated });
    await expect(readAdminAnnouncementControl(env, { fresh: true })).resolves.toEqual({
      status: 'ok',
      payload: migrated,
    });
    expect(legacyFetch).toHaveBeenCalledTimes(2);
  });

  it('serializes concurrent first writes into the separated announcement object', async () => {
    const legacy = announcementControlPayload(2);
    const migrated = announcementControlPayload(3);
    let separated = announcementControlPayload(0);
    const separatedFetch = vi.fn(async (request: Request) => {
      if (new URL(request.url).pathname === ADMIN_ANNOUNCEMENT_STATUS_PATH) {
        return Response.json(separated);
      }
      if (separated.announcementState.revision !== 0) {
        return Response.json(separated, { status: 409 });
      }
      separated = migrated;
      return Response.json(migrated);
    });
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn((name: string) => ({
          fetch:
            name === ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME
              ? separatedFetch
              : () => Response.json(legacy),
        })),
      },
    };
    await readAdminAnnouncementControl(env, { fresh: true });

    const results = await Promise.all([
      updateAdminAnnouncementControl(env, {
        message: 'Concurrent A',
        enabled: true,
        expiresAt: null,
        expectedRevision: 2,
        requestId: 'announcement-separated-concurrent-a',
        baseHistory: [],
      }),
      updateAdminAnnouncementControl(env, {
        message: 'Concurrent B',
        enabled: true,
        expiresAt: null,
        expectedRevision: 2,
        requestId: 'announcement-separated-concurrent-b',
        baseHistory: [],
      }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['conflict', 'ok']);
  });

  it('rechecks both stores before the first mutation when an empty separated cache is stale', async () => {
    let legacy = announcementControlPayload(0);
    let separatedMutations = 0;
    const separatedFetch = vi.fn((request: Request) => {
      if (new URL(request.url).pathname === ADMIN_ANNOUNCEMENT_STATUS_PATH) {
        return Response.json(announcementControlPayload(0));
      }
      separatedMutations += 1;
      return Response.json(announcementControlPayload(1));
    });
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn((name: string) => ({
          fetch:
            name === ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME
              ? separatedFetch
              : () => Response.json(legacy),
        })),
      },
    };

    await expect(readAdminAnnouncementControl(env, { fresh: true })).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(0),
    });
    legacy = announcementControlPayload(1);

    await expect(
      updateAdminAnnouncementControl(env, {
        message: 'Would overwrite a rollout write',
        enabled: true,
        expiresAt: null,
        expectedRevision: 0,
        requestId: 'announcement-stale-empty-separated-cache',
        baseHistory: [],
      }),
    ).resolves.toEqual({ status: 'conflict', payload: legacy });
    expect(separatedMutations).toBe(0);
  });

  it('keeps a positive separated result ahead of a higher-revision delayed legacy fallback', async () => {
    const legacyOne = announcementControlPayload(1);
    const delayedLegacyThree = announcementControlPayload(3);
    const separatedAnnouncement = {
      id: 'separated-announcement-2',
      message: 'Separated revision 2',
      enabled: true,
      expiresAt: null,
      updatedAt: '2026-02-02T00:00:00.000Z',
    };
    const separatedTwo = {
      announcementState: {
        revision: 2,
        announcement: separatedAnnouncement,
        history: [{ ...separatedAnnouncement, action: 'published' }],
      },
    };
    let legacyReads = 0;
    let delayedLegacyBody!: ReadableStreamDefaultController<Uint8Array>;
    const separatedFetch = vi.fn((request: Request) => {
      const path = new URL(request.url).pathname;
      return path === ADMIN_ANNOUNCEMENT_STATUS_PATH
        ? Response.json(announcementControlPayload(0))
        : Response.json(separatedTwo);
    });
    const legacyFetch = vi.fn(() => {
      legacyReads += 1;
      if (legacyReads > 1) return Response.json(legacyOne);
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            delayedLegacyBody = controller;
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      );
    });
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn((name: string) => ({
          fetch: name === ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME ? separatedFetch : legacyFetch,
        })),
      },
    };

    const delayedRead = readAdminAnnouncementControl(env, { fresh: true });
    await vi.waitFor(() => expect(legacyFetch).toHaveBeenCalledTimes(1));
    await expect(
      updateAdminAnnouncementControl(env, {
        message: 'Separated revision 2',
        enabled: true,
        expiresAt: null,
        expectedRevision: 1,
        requestId: 'announcement-separated-source-priority',
        baseHistory: [],
      }),
    ).resolves.toEqual({ status: 'ok', payload: separatedTwo });

    delayedLegacyBody.enqueue(new TextEncoder().encode(JSON.stringify(delayedLegacyThree)));
    delayedLegacyBody.close();
    await expect(delayedRead).resolves.toEqual({ status: 'ok', payload: separatedTwo });
    await expect(readAdminAnnouncementControl(env)).resolves.toEqual({
      status: 'ok',
      payload: separatedTwo,
    });
  });

  it('coalesces and caches announcement reads while fresh reads bypass the cache', async () => {
    let statusReads = 0;
    const control = serviceControlEnv(async (request) => {
      const url = new URL(request.url);
      if (url.pathname === ADMIN_ANNOUNCEMENT_STATE_PATH) {
        expect(request.method).toBe('POST');
        expect(await request.json()).toMatchObject({
          message: 'Updated notice',
          expectedRevision: 2,
          requestId: 'announcement-request-1',
        });
        return Response.json(announcementControlPayload(3));
      }
      expect(url.pathname).toBe(ADMIN_ANNOUNCEMENT_STATUS_PATH);
      statusReads += 1;
      return Response.json(announcementControlPayload(statusReads));
    });

    const context = { waitUntil: vi.fn() };
    const [left, right] = await Promise.all([
      readAdminAnnouncementControl(control.env, { context }),
      readAdminAnnouncementControl(control.env, { context }),
    ]);
    expect(left).toEqual({ status: 'ok', payload: announcementControlPayload(1) });
    expect(right).toEqual(left);
    expect(statusReads).toBe(1);
    expect(context.waitUntil).toHaveBeenCalledTimes(1);
    expect(control.fetch).toHaveBeenCalledTimes(1);

    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual(left);
    expect(control.fetch).toHaveBeenCalledTimes(1);
    await expect(readAdminAnnouncementControl(control.env, { fresh: true })).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(2),
    });
    expect(statusReads).toBe(2);

    await expect(
      updateAdminAnnouncementControl(control.env, {
        message: 'Updated notice',
        enabled: true,
        expiresAt: null,
        expectedRevision: 2,
        requestId: 'announcement-request-1',
        baseHistory: [],
      }),
    ).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(3),
    });
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(3),
    });
    expect(control.fetch).toHaveBeenCalledTimes(3);
  });

  it('negative-caches a malformed high-revision announcement without poisoning later state', async () => {
    vi.useFakeTimers();
    const malformed = {
      announcementState: { revision: 999, announcement: null, history: [] },
    };
    let reads = 0;
    const control = serviceControlEnv(() => {
      reads += 1;
      return Response.json(reads === 1 ? malformed : announcementControlPayload(1));
    });

    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'unavailable',
      payload: malformed,
    });
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'unavailable',
      payload: malformed,
    });
    expect(control.fetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_001);
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(1),
    });
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(1),
    });
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('starts a new fresh announcement read after a mutation generation change', async () => {
    const revisionOne = announcementControlPayload(1);
    const revisionTwo = announcementControlPayload(2);
    let oldBody!: ReadableStreamDefaultController<Uint8Array>;
    let statusReads = 0;
    const control = serviceControlEnv((request) => {
      const path = new URL(request.url).pathname;
      if (path === ADMIN_ANNOUNCEMENT_STATE_PATH) return Response.json(revisionTwo);
      expect(path).toBe(ADMIN_ANNOUNCEMENT_STATUS_PATH);
      statusReads += 1;
      if (statusReads > 1) return Response.json(revisionTwo);
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            oldBody = controller;
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      );
    });

    const oldRead = readAdminAnnouncementControl(control.env, { fresh: true });
    await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
    await expect(
      updateAdminAnnouncementControl(control.env, {
        message: 'Revision two',
        enabled: true,
        expiresAt: null,
        expectedRevision: 1,
        requestId: 'announcement-generation-fence',
        baseHistory: [],
      }),
    ).resolves.toEqual({ status: 'ok', payload: revisionTwo });

    const freshRead = readAdminAnnouncementControl(control.env, { fresh: true });
    await expect(freshRead).resolves.toEqual({ status: 'ok', payload: revisionTwo });
    expect(statusReads).toBe(3);

    oldBody.enqueue(new TextEncoder().encode(JSON.stringify(revisionOne)));
    oldBody.close();
    await expect(oldRead).resolves.toEqual({ status: 'ok', payload: revisionTwo });
    expect(control.fetch).toHaveBeenCalledTimes(4);
  });

  it('keeps the newest-started announcement mutation when responses finish out of order', async () => {
    const revisionTwo = announcementControlPayload(2);
    const revisionThree = announcementControlPayload(3);
    let firstBody!: ReadableStreamDefaultController<Uint8Array>;
    let mutations = 0;
    const control = serviceControlEnv(
      (request) => {
        expect(new URL(request.url).pathname).toBe(ADMIN_ANNOUNCEMENT_STATE_PATH);
        mutations += 1;
        if (mutations > 1) return Response.json(revisionThree);
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              firstBody = controller;
            },
          }),
          { headers: { 'Content-Type': 'application/json' } },
        );
      },
      {
        separatedAnnouncementStatusHandler: () => Response.json(announcementControlPayload(1)),
      },
    );

    const first = updateAdminAnnouncementControl(control.env, {
      message: 'Revision two',
      enabled: true,
      expiresAt: null,
      expectedRevision: 1,
      requestId: 'announcement-out-of-order-first',
      baseHistory: [],
    });
    await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
    await expect(
      updateAdminAnnouncementControl(control.env, {
        message: 'Revision three',
        enabled: false,
        expiresAt: null,
        expectedRevision: 2,
        requestId: 'announcement-out-of-order-second',
        baseHistory: [],
      }),
    ).resolves.toEqual({ status: 'ok', payload: revisionThree });

    firstBody.enqueue(new TextEncoder().encode(JSON.stringify(revisionTwo)));
    firstBody.close();
    await expect(first).resolves.toEqual({ status: 'ok', payload: revisionTwo });
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'ok',
      payload: revisionThree,
    });
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('promotes a superseded announcement response only when it carries a higher revision', async () => {
    const revisionTwo = announcementControlPayload(2);
    const revisionThree = announcementControlPayload(3);
    let firstBody!: ReadableStreamDefaultController<Uint8Array>;
    let mutations = 0;
    const control = serviceControlEnv(
      (request) => {
        expect(new URL(request.url).pathname).toBe(ADMIN_ANNOUNCEMENT_STATE_PATH);
        mutations += 1;
        if (mutations > 1) return Response.json(revisionTwo);
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              firstBody = controller;
            },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        );
      },
      {
        separatedAnnouncementStatusHandler: () => Response.json(announcementControlPayload(1)),
      },
    );

    const first = updateAdminAnnouncementControl(control.env, {
      message: 'Revision three elsewhere',
      enabled: true,
      expiresAt: null,
      expectedRevision: 1,
      requestId: 'announcement-higher-revision-first',
      baseHistory: [],
    });
    await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
    await expect(
      updateAdminAnnouncementControl(control.env, {
        message: 'Revision two here',
        enabled: false,
        expiresAt: null,
        expectedRevision: 1,
        requestId: 'announcement-higher-revision-second',
        baseHistory: [],
      }),
    ).resolves.toEqual({ status: 'ok', payload: revisionTwo });

    firstBody.enqueue(new TextEncoder().encode(JSON.stringify(revisionThree)));
    firstBody.close();
    await expect(first).resolves.toEqual({ status: 'conflict', payload: revisionThree });
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'ok',
      payload: revisionThree,
    });
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('forces a fresh announcement read when the newest mutation is unavailable', async () => {
    const revisionThree = announcementControlPayload(3);
    const revisionFour = announcementControlPayload(4);
    let firstBody!: ReadableStreamDefaultController<Uint8Array>;
    let mutations = 0;
    let separatedStatusReads = 0;
    const control = serviceControlEnv(
      (request) => {
        const path = new URL(request.url).pathname;
        if (path === ADMIN_ANNOUNCEMENT_STATUS_PATH) return Response.json(revisionFour);
        expect(path).toBe(ADMIN_ANNOUNCEMENT_STATE_PATH);
        mutations += 1;
        if (mutations > 1) return Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 });
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              firstBody = controller;
            },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        );
      },
      {
        separatedAnnouncementStatusHandler: () => {
          separatedStatusReads += 1;
          return Response.json(
            separatedStatusReads > 2 ? revisionFour : announcementControlPayload(1),
          );
        },
      },
    );

    const first = updateAdminAnnouncementControl(control.env, {
      message: 'Revision three elsewhere',
      enabled: true,
      expiresAt: null,
      expectedRevision: 1,
      requestId: 'announcement-unavailable-first',
      baseHistory: [],
    });
    await vi.waitFor(() => expect(control.fetch).toHaveBeenCalledTimes(1));
    await expect(
      updateAdminAnnouncementControl(control.env, {
        message: 'Unknown latest outcome',
        enabled: false,
        expiresAt: null,
        expectedRevision: 2,
        requestId: 'announcement-unavailable-second',
        baseHistory: [],
      }),
    ).resolves.toEqual({
      status: 'unavailable',
      payload: { error: 'CONTROL_UNAVAILABLE' },
    });

    firstBody.enqueue(new TextEncoder().encode(JSON.stringify(revisionThree)));
    firstBody.close();
    await expect(first).resolves.toEqual({ status: 'conflict', payload: revisionThree });
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'ok',
      payload: revisionFour,
    });
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('reads the announcement again after a change lost its request', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-21T00:00:00.000Z'));
    let stored = announcementControlPayload(1);
    const control = serviceControlEnv((request) =>
      new URL(request.url).pathname === ADMIN_ANNOUNCEMENT_STATE_PATH
        ? new Promise<Response>(() => {})
        : Response.json(stored),
    );
    await readAdminAnnouncementControl(control.env);
    const startedAt = Date.now();
    updateAdminAnnouncementControl(control.env, {
      message: 'Revision 2',
      enabled: true,
      expiresAt: null,
      expectedRevision: 1,
      requestId: 'announcement-closed-page',
      baseHistory: [],
    }).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    vi.clearAllTimers();
    stored = announcementControlPayload(2);

    vi.setSystemTime(startedAt + SERVICE_CONTROL_MUTATION_MAX_MS);
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'unavailable',
      payload: null,
    });
    vi.setSystemTime(startedAt + SERVICE_CONTROL_MUTATION_MAX_MS + 1);
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'ok',
      payload: stored,
    });
  });

  it('returns the canonical announcement when a recovery read finishes behind a newer observed revision', async () => {
    const revisionOne = announcementControlPayload(1);
    const revisionTwo = announcementControlPayload(2);
    const revisionThree = announcementControlPayload(3);
    let oldResponse!: (response: Response) => void;
    let recoveryBody!: ReadableStreamDefaultController<Uint8Array>;
    let reads = 0;
    const control = serviceControlEnv((request) => {
      if (request.method === 'POST') {
        return Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 });
      }
      reads += 1;
      if (reads === 1) return Response.json(revisionOne);
      if (reads === 2) {
        // This earlier request reaches the DO after the recovery read below.
        return new Promise<Response>((resolve) => {
          oldResponse = resolve;
        });
      }
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            recoveryBody = controller;
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      );
    });
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'ok',
      payload: revisionOne,
    });
    const oldRead = readAdminAnnouncementControl(control.env, { fresh: true });
    await vi.waitFor(() => expect(reads).toBe(2));
    await expect(
      updateAdminAnnouncementControl(control.env, {
        message: 'Unknown mutation outcome',
        enabled: false,
        expiresAt: null,
        expectedRevision: 1,
        requestId: 'announcement-recovery-read',
        baseHistory: [],
      }),
    ).resolves.toMatchObject({ status: 'unavailable' });
    const recoveryRead = readAdminAnnouncementControl(control.env, { fresh: true });
    await vi.waitFor(() => expect(reads).toBe(3));
    // Another operator has advanced to revision 3 after the recovery response
    // took its revision-2 snapshot. Its body is still arriving.
    oldResponse(Response.json(revisionThree));
    await expect(oldRead).resolves.toMatchObject({ status: 'unavailable' });
    recoveryBody.enqueue(new TextEncoder().encode(JSON.stringify(revisionTwo)));
    recoveryBody.close();
    await expect(recoveryRead).resolves.toEqual({ status: 'ok', payload: revisionThree });
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'ok',
      payload: revisionThree,
    });
    expect(reads).toBe(3);
  });

  it('bounds an announcement control stall and consumes a later rejection', async () => {
    vi.useFakeTimers();
    let rejectControl!: (error: Error) => void;
    const control = serviceControlEnv(
      () =>
        new Promise<Response>((_resolve, reject) => {
          rejectControl = reject;
        }),
    );
    let settled = false;
    const read = readAdminAnnouncementControl(control.env, { fresh: true }).then((result) => {
      settled = true;
      return result;
    });

    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(read).resolves.toEqual({
      status: 'unavailable',
      payload: null,
      failure: 'timeout',
    });

    rejectControl(new Error('late announcement control failure'));
    await Promise.resolve();
    await Promise.resolve();
    expect(control.fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('bounds a response whose announcement JSON body never finishes', async () => {
    vi.useFakeTimers();
    let bodyCancelled = false;
    const control = serviceControlEnv(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"announcementState":'));
            },
            cancel() {
              bodyCancelled = true;
            },
          }),
          { headers: { 'Content-Type': 'application/json' } },
        ),
    );
    const read = readAdminAnnouncementControl(control.env, { fresh: true });

    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS);
    await expect(read).resolves.toEqual({
      status: 'unavailable',
      payload: null,
      failure: 'timeout',
    });
    expect(bodyCancelled).toBe(true);
    expect(control.fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels a control response that arrives only after its deadline', async () => {
    vi.useFakeTimers();
    let resolveControl!: (response: Response) => void;
    let bodyCancelled = false;
    const control = serviceControlEnv(
      () =>
        new Promise<Response>((resolve) => {
          resolveControl = resolve;
        }),
    );
    const read = readAdminAnnouncementControl(control.env, { fresh: true });
    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS);
    await expect(read).resolves.toEqual({
      status: 'unavailable',
      payload: null,
      failure: 'timeout',
    });

    resolveControl(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{}'));
          },
          cancel() {
            bodyCancelled = true;
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(bodyCancelled).toBe(true);
  });

  it('briefly negative-caches an unavailable announcement control', async () => {
    const control = serviceControlEnv(() =>
      Response.json({ error: 'ADMIN_ANNOUNCEMENT_STATE_INVALID' }, { status: 503 }),
    );

    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'unavailable',
      payload: { error: 'ADMIN_ANNOUNCEMENT_STATE_INVALID' },
    });
    await expect(readAdminAnnouncementControl(control.env)).resolves.toEqual({
      status: 'unavailable',
      payload: { error: 'ADMIN_ANNOUNCEMENT_STATE_INVALID' },
    });
    expect(control.fetch).toHaveBeenCalledTimes(1);

    await readAdminAnnouncementControl(control.env, { fresh: true });
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('accepts the maximum canonical announcement history payload within the cap', async () => {
    const history = Array.from({ length: 100 }, (_, index) => ({
      id: `history-${index}`,
      message: '\u0000'.repeat(280),
      enabled: true,
      expiresAt: null,
      updatedAt: '2026-08-08T00:00:00.000Z',
      action: 'published',
    }));
    const responsePayload = {
      announcementState: {
        revision: 100,
        announcement: history[0],
        history,
      },
    };
    expect(new TextEncoder().encode(JSON.stringify(responsePayload)).byteLength).toBeGreaterThan(
      64 * 1024,
    );
    const control = serviceControlEnv(() => Response.json(responsePayload));

    await expect(readAdminAnnouncementControl(control.env, { fresh: true })).resolves.toEqual({
      status: 'ok',
      payload: responsePayload,
    });
  });

  it('rejects malformed UTF-8 in a service-control response', async () => {
    const prefix = new TextEncoder().encode('{"value":"');
    const suffix = new TextEncoder().encode('"}');
    const bytes = new Uint8Array(prefix.byteLength + 2 + suffix.byteLength);
    bytes.set(prefix, 0);
    bytes.set([0xc3, 0x28], prefix.byteLength);
    bytes.set(suffix, prefix.byteLength + 2);
    const control = serviceControlEnv(
      () => new Response(bytes, { headers: { 'Content-Type': 'application/json' } }),
    );

    await expect(readAdminAnnouncementControl(control.env, { fresh: true })).resolves.toEqual({
      status: 'unavailable',
      payload: null,
    });
  });

  it('fails closed within a bounded interval when the control read never settles', async () => {
    vi.useFakeTimers();
    const control = serviceControlEnv(() => new Promise<Response>(() => {}));
    let settled = false;
    const read = readServiceMaintenance(control.env).then((state) => {
      settled = true;
      return state;
    });

    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS - 1);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(read).resolves.toEqual({
      enabled: true,
      revision: 0,
      updatedAt: null,
      activatedAt: null,
      settlesAt: null,
      controlUnavailable: true,
    });
    expect(control.fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('consumes a late control rejection after timeout and clears the deadline timer', async () => {
    vi.useFakeTimers();
    let rejectControl!: (error: Error) => void;
    const control = serviceControlEnv(
      () =>
        new Promise<Response>((_resolve, reject) => {
          rejectControl = reject;
        }),
    );

    const read = readServiceMaintenance(control.env);
    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS);
    await expect(read).resolves.toMatchObject({ enabled: true, controlUnavailable: true });

    rejectControl(new Error('late control failure'));
    await Promise.resolve();
    await Promise.resolve();

    await expect(readServiceMaintenance(control.env)).resolves.toMatchObject({
      enabled: true,
      controlUnavailable: true,
    });
    expect(control.fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('forwards a bounded desired-state update and records successful and conflicting read-back', async () => {
    const current = activeState({ revision: 9 });
    const control = serviceControlEnv(async (request) => {
      expect(new URL(request.url).pathname).toBe(SERVICE_CONTROL_STATE_PATH);
      expect(request.method).toBe('POST');
      expect(request.headers.get('Content-Type')).toBe('application/json');
      expect(await request.json()).toEqual({
        enabled: true,
        expectedRevision: 8,
        requestId: 'maintenance-request-1',
      });
      return Response.json({ serviceStatus: current });
    });

    await expect(
      updateServiceMaintenance(control.env, {
        enabled: true,
        expectedRevision: 8,
        requestId: 'maintenance-request-1',
      }),
    ).resolves.toEqual({ status: 'ok', state: current });
    expect((await readServiceMaintenance(control.env)).revision).toBe(9);
    expect(control.fetch).toHaveBeenCalledTimes(1);

    clearServiceMaintenanceCacheForTests();
    const conflict = serviceControlEnv(() =>
      Response.json({ serviceStatus: current }, { status: 409 }),
    );
    await expect(
      updateServiceMaintenance(conflict.env, {
        enabled: false,
        expectedRevision: 8,
        requestId: 'maintenance-request-2',
      }),
    ).resolves.toEqual({ status: 'conflict', state: current });
  });

  it('returns the exact no-store JSON maintenance contract for APIs', async () => {
    const request = new Request('https://musixquare.com/api/security-config', {
      headers: { Accept: 'application/json', 'Accept-Language': 'en-US' },
    });
    const response = serviceMaintenanceResponse(request, activeState(), { format: 'json' });

    expect(response.status).toBe(503);
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(response.headers.get('Content-Language')).toBe('en');
    expect(response.headers.get('Vary')).toBe('Accept-Language');
    await expect(response.json()).resolves.toEqual({
      error: 'SERVICE_MAINTENANCE',
      maintenance: true,
      revision: 4,
      activatedAt: 1_799_999_999_000,
      settlesAt: 1_800_000_002_000,
    });
  });

  it('renders one notice in the weighted supported system language', async () => {
    const request = new Request('https://musixquare.com/000002', {
      headers: {
        Accept: 'text/html',
        'Accept-Language': 'fr-FR;q=0.4, ko-KR;q=0.9, en;q=0.7',
      },
    });
    const response = serviceMaintenanceResponse(request, activeState());
    const body = await response.text();

    expect(response.status).toBe(503);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('Content-Language')).toBe('ko');
    expect(body).toContain('<html lang="ko" dir="ltr">');
    expect(body).toContain('<title lang="en">MUSIXQUARE: Service check</title>');
    const { document } = new JSDOM(body).window;
    // Its look is src/ui/__tests__/notice-window.test.ts.
    expect([...document.body.children].map((element) => element.outerHTML)).toHaveLength(1);
    expect(
      [...document.querySelectorAll('main > *')].map(({ textContent }) => textContent),
    ).toEqual([
      '서비스를 점검하고 있어요',
      '안전한 서비스를 위해 점검을 진행 중이에요. 잠시 후 다시 시도해 주세요.',
      expect.stringMatching(/^\s*다시 시도\s*$/u),
    ]);
    expect(body).not.toMatch(/(?:class="[^"]*\b(?:card|dot|pulse)\b|[.#](?:card|dot|pulse)\b)/u);
    expect(body).not.toMatch(/@keyframes|\banimation(?:-name)?\s*:/u);
  });

  it.each(['en-US', 'ko-KR', 'ar-EG'])(
    'shares a maintenance image and matching visible description for %s without relaxing the outage response',
    async (language) => {
      const response = serviceMaintenanceResponse(
        new Request('https://musixquare.com/about', {
          headers: { Accept: 'text/html', 'Accept-Language': language },
        }),
        activeState(),
      );
      const dom = new JSDOM(await response.text());
      try {
        const { document } = dom.window;
        const content = (selector: string) =>
          document.querySelector<HTMLMetaElement>(selector)?.content;
        const description = document.querySelector('main p')?.textContent;

        expect(description).toBeTruthy();
        expect(content('meta[name="description"]')).toBe(description);
        expect(content('meta[property="og:description"]')).toBe(description);
        expect(content('meta[name="twitter:description"]')).toBe(description);
        expect(content('meta[property="og:title"]')).toBe(document.title);
        expect(content('meta[name="twitter:title"]')).toBe(document.title);
        expect(content('meta[property="og:image"]')).toBe(
          'https://musixquare.com/og-maintenance.png',
        );
        expect(content('meta[name="twitter:image"]')).toBe(content('meta[property="og:image"]'));
        expect(content('meta[property="og:image:width"]')).toBe('1200');
        expect(content('meta[property="og:image:height"]')).toBe('630');
        expect(content('meta[property="og:image:alt"]')).toBe('Maintenance · MUSIXQUARE');
        expect(content('meta[name="twitter:image:alt"]')).toBe('Maintenance · MUSIXQUARE');
        expect(content('meta[name="twitter:card"]')).toBe('summary_large_image');
        expect(content('meta[name="robots"]')).toBe('noindex,nofollow');
        expect(response.status).toBe(503);
        expect(response.headers.get('Retry-After')).toBe('60');
        expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
        expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0');
        expect(response.headers.get('Content-Security-Policy')).toBe(
          "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        );
      } finally {
        dom.window.close();
      }
    },
  );

  it('serves a visually exact, no-store maintenance preview without 503 semantics', async () => {
    const headers = { Accept: 'text/html', 'Accept-Language': 'ko-KR, en;q=0.8' };
    const actual = serviceMaintenanceResponse(
      new Request('https://musixquare.com/000002', { headers }),
      activeState(),
    );
    const preview = serviceMaintenancePreviewResponse(
      new Request('https://musixquare.com/admin/maintenance-preview', { headers }),
    );

    expect(actual.status).toBe(503);
    expect(actual.headers.get('Retry-After')).toBe('60');
    expect(preview.status).toBe(200);
    expect(preview.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    expect(preview.headers.get('Retry-After')).toBeNull();
    expect(preview.headers.get('X-MXQR-Maintenance-Preview')).toBe('1');
    expect(preview.headers.get('Content-Language')).toBe('ko');
    await expect(preview.text()).resolves.toBe(await actual.text());
  });

  it('maps every regional Portuguese preference to the supported Brazilian copy', async () => {
    const response = serviceMaintenanceResponse(
      new Request('https://musixquare.com/', {
        headers: { Accept: 'text/html', 'Accept-Language': 'pt-PT' },
      }),
      activeState(),
    );
    const body = await response.text();

    expect(response.headers.get('Content-Language')).toBe('pt-br');
    expect(body).toContain('<html lang="pt-br" dir="ltr">');
    expect(body).toContain(
      'Estamos fazendo uma manutenção no serviço. Tente novamente em instantes.',
    );
  });

  it('maps the generic Norwegian language tag to supported Bokmål copy', async () => {
    const response = serviceMaintenanceResponse(
      new Request('https://musixquare.com/', {
        headers: { Accept: 'text/html', 'Accept-Language': 'no-NO' },
      }),
      activeState(),
    );
    const body = await response.text();

    expect(response.headers.get('Content-Language')).toBe('nb');
    expect(body).toContain('<html lang="nb" dir="ltr">');
    expect(body).toContain('Vi utfører vedlikehold på tjenesten. Prøv igjen om en liten stund.');
  });

  it('falls back to English for English, unsupported, wildcard, and missing language headers', () => {
    for (const language of ['en-GB', 'zu-ZA', '*', '']) {
      const headers = new Headers({ Accept: 'text/html' });
      if (language) headers.set('Accept-Language', language);
      const response = serviceMaintenanceResponse(
        new Request('https://musixquare.com/', { headers }),
        activeState(),
      );
      expect(response.headers.get('Content-Language'), language || 'missing').toBe('en');
    }
  });

  it('serves right-to-left maintenance copy with an explicit document direction', async () => {
    const response = serviceMaintenanceResponse(
      new Request('https://musixquare.com/', {
        headers: { Accept: 'text/html', 'Accept-Language': 'ar-EG, en;q=0.5' },
      }),
      activeState(),
    );
    const body = await response.text();

    expect(response.headers.get('Content-Language')).toBe('ar');
    expect(body).toContain('<html lang="ar" dir="rtl">');
    expect(body).toContain('نجري فحصًا للخدمة حاليًا. يُرجى المحاولة مرة أخرى بعد قليل.');
  });

  it('returns headers without a response body for maintenance HEAD requests', async () => {
    const response = serviceMaintenanceResponse(
      new Request('https://musixquare.com/', {
        method: 'HEAD',
        headers: { Accept: 'text/html', 'Accept-Language': 'ja-JP' },
      }),
      activeState(),
    );

    expect(response.status).toBe(503);
    expect(response.headers.get('Content-Language')).toBe('ja');
    expect(await response.text()).toBe('');
  });
});

describe('fail-static maintenance gate for PRO sessions', () => {
  type ControlMode = 'open' | 'maintenance' | 'hang' | 'error' | 'status' | 'invalid';
  const openState = activeState({ enabled: false, activatedAt: null, revision: 4 });
  const maintenanceState = activeState({
    revision: 5,
    updatedAt: 1_800_000_001_000,
    activatedAt: 1_800_000_001_000,
    settlesAt: 1_800_000_003_000,
  });

  function switchableControl(initial: ControlMode = 'open') {
    let mode = initial;
    const control = serviceControlEnv((request) => {
      expect(new URL(request.url).pathname).toBe(SERVICE_CONTROL_STATUS_PATH);
      if (mode === 'hang') return new Promise<Response>(() => {});
      if (mode === 'error') return Promise.reject(new Error('control unavailable'));
      if (mode === 'status') {
        return Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 });
      }
      if (mode === 'invalid') return Response.json({ serviceStatus: { enabled: 'yes' } });
      return Response.json({
        serviceStatus: mode === 'maintenance' ? maintenanceState : openState,
      });
    });
    return {
      ...control,
      set(next: ControlMode) {
        mode = next;
      },
    };
  }

  function gateRequest() {
    return new Request('https://pro-room.internal/v1/rooms/123456/presence/heartbeat', {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
  }

  // Lets settled reads apply without moving time past any deadline.
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it('answers from the last known state at once while a refresh stalls, then names the failed refresh', async () => {
    vi.useFakeTimers();
    const control = switchableControl();
    const context = { waitUntil: vi.fn() };
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual({
      state: openState,
      basis: 'known',
      failure: null,
    });
    expect(control.fetch).toHaveBeenCalledTimes(1);

    control.set('hang');
    await vi.advanceTimersByTimeAsync(1_000);
    let answered: unknown = 'waiting';
    const pending = readFailStaticServiceMaintenance(control.env, { context }).then((read) => {
      answered = read;
    });
    await settle();
    expect(answered).toEqual({ state: openState, basis: 'known', failure: null });
    await pending;
    // The refresh started without being waited on, and its owner keeps it.
    expect(control.fetch).toHaveBeenCalledTimes(2);
    expect(context.waitUntil).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS);
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual({
      state: openState,
      basis: 'stale',
      failure: 'timeout',
    });
    await expect(gateFailStaticServiceMaintenance(gateRequest(), control.env)).resolves.toBeNull();
    // A failed refresh is not retried before its short failure cache expires.
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps refusing without waiting while the last known state says maintenance', async () => {
    vi.useFakeTimers();
    const control = switchableControl('maintenance');
    const context = { waitUntil: vi.fn() };
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual({
      state: maintenanceState,
      basis: 'known',
      failure: null,
    });

    control.set('error');
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual({
      state: maintenanceState,
      basis: 'known',
      failure: null,
    });
    await settle();
    const refused = await gateFailStaticServiceMaintenance(gateRequest(), control.env, {
      context,
      format: 'json',
    });
    expect(refused?.status).toBe(503);
    await expect(refused?.json()).resolves.toMatchObject({
      error: 'SERVICE_MAINTENANCE',
      maintenance: true,
      revision: 5,
    });
  });

  it.each([
    ['error', 'error'],
    ['status', 'status'],
    ['invalid', 'invalid'],
    ['hang', 'timeout'],
  ] as const)(
    'refuses a cold isolate whose bounded first read fails (%s) and names why',
    async (mode, failure) => {
      vi.useFakeTimers();
      const control = switchableControl(mode);
      const context = { waitUntil: vi.fn() };
      let answered: unknown = 'waiting';
      const pending = readFailStaticServiceMaintenance(control.env, { context }).then((read) => {
        answered = read;
      });
      await settle();
      if (mode === 'hang') {
        expect(answered).toBe('waiting');
        await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS);
      }
      await pending;
      expect(answered).toEqual({
        state: expect.objectContaining({ enabled: true, controlUnavailable: true }),
        basis: 'unavailable',
        failure,
      });

      const refused = await gateFailStaticServiceMaintenance(gateRequest(), control.env, {
        context,
        format: 'json',
      });
      expect(refused?.status).toBe(503);
      await expect(refused?.json()).resolves.toMatchObject({
        error: 'SERVICE_MAINTENANCE_STATUS_UNAVAILABLE',
      });
      expect(control.fetch).toHaveBeenCalledTimes(1);

      // Once a read succeeds, that state is the last known one.
      control.set('open');
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual({
        state: openState,
        basis: 'known',
        failure: null,
      });
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('applies a refresh that sees maintenance switched on to the next request', async () => {
    vi.useFakeTimers();
    const control = switchableControl();
    const context = { waitUntil: vi.fn() };
    await readFailStaticServiceMaintenance(control.env, { context });

    control.set('maintenance');
    await vi.advanceTimersByTimeAsync(1_000);
    // The request that starts the refresh is answered before it lands.
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual({
      state: openState,
      basis: 'known',
      failure: null,
    });
    await settle();
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual({
      state: maintenanceState,
      basis: 'known',
      failure: null,
    });
    const refused = await gateFailStaticServiceMaintenance(gateRequest(), control.env, {
      format: 'json',
    });
    await expect(refused?.json()).resolves.toMatchObject({ error: 'SERVICE_MAINTENANCE' });
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('shares one refresh among concurrent requests of an isolate', async () => {
    vi.useFakeTimers();
    const control = switchableControl();
    const first = { waitUntil: vi.fn() };
    await readFailStaticServiceMaintenance(control.env, { context: first });

    control.set('hang');
    await vi.advanceTimersByTimeAsync(1_000);
    const contexts = Array.from({ length: 4 }, () => ({ waitUntil: vi.fn() }));
    const reads = await Promise.all(
      contexts.map((context) => readFailStaticServiceMaintenance(control.env, { context })),
    );
    expect(reads.every((read) => read.basis === 'known' && !read.state.enabled)).toBe(true);
    await settle();
    expect(control.fetch).toHaveBeenCalledTimes(2);
    expect(contexts.map((context) => context.waitUntil.mock.calls.length)).toEqual([1, 0, 0, 0]);
  });

  it('never reopens while a local maintenance mutation is in flight or uncertain', async () => {
    vi.useFakeTimers();
    let statusState: ServiceMaintenanceState = openState;
    let finishMutation!: (response: Response) => void;
    const control = serviceControlEnv((request) => {
      if (new URL(request.url).pathname === SERVICE_CONTROL_STATE_PATH) {
        return new Promise<Response>((resolve) => {
          finishMutation = resolve;
        });
      }
      return Response.json({ serviceStatus: statusState });
    });
    const context = { waitUntil: vi.fn() };
    await readFailStaticServiceMaintenance(control.env, { context });

    const mutation = updateServiceMaintenance(control.env, {
      enabled: true,
      expectedRevision: openState.revision,
      requestId: 'fail-static-fence-0001',
    });
    await settle();
    const fenced = {
      state: expect.objectContaining({ enabled: true, controlUnavailable: true }),
      basis: 'unavailable',
      failure: 'fenced',
    };
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual(
      fenced,
    );

    // The outcome stays unknown: the gate stays closed, and a read that only
    // repeats the revision the mutation expected cannot reconcile it.
    finishMutation(Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 }));
    await expect(mutation).resolves.toMatchObject({ status: 'unavailable' });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual(
      fenced,
    );
    await settle();
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual(
      fenced,
    );

    // A read past the expected revision settles the mutation.
    statusState = maintenanceState;
    await vi.advanceTimersByTimeAsync(1_000);
    await readFailStaticServiceMaintenance(control.env, { context });
    await settle();
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual({
      state: maintenanceState,
      basis: 'known',
      failure: null,
    });
  });

  it('refuses a cold isolate whose first read its owner could not keep, then answers from that read', async () => {
    vi.useFakeTimers();
    const control = switchableControl();
    const ended = {
      waitUntil: vi.fn(() => {
        throw new Error('request already ended');
      }),
    };
    await expect(
      readFailStaticServiceMaintenance(control.env, { context: ended }),
    ).resolves.toEqual({
      state: expect.objectContaining({ enabled: true, controlUnavailable: true }),
      basis: 'unavailable',
      failure: 'cancelled',
    });
    await settle();
    await expect(
      readFailStaticServiceMaintenance(control.env, { context: { waitUntil: vi.fn() } }),
    ).resolves.toEqual({ state: openState, basis: 'known', failure: null });
  });

  // A shared refresh whose owner was reset in flight (a room object, whose
  // waitUntil keeps nothing alive) never answers, and its deadline timer never
  // runs: the clock moves on without firing it.
  async function abandonSharedRefresh(control: ReturnType<typeof switchableControl>) {
    const owner = { waitUntil: vi.fn() };
    await readFailStaticServiceMaintenance(control.env, { context: owner });
    control.set('hang');
    vi.setSystemTime(Date.now() + 1_000);
    await expect(
      readFailStaticServiceMaintenance(control.env, { context: owner }),
    ).resolves.toEqual({ state: openState, basis: 'known', failure: null });
    await settle();
    expect(control.fetch).toHaveBeenCalledTimes(2);
    expect(owner.waitUntil).toHaveBeenCalledTimes(2);
    return { owner, startedAt: Date.now() };
  }

  it('drops a shared refresh its owner can no longer settle once it outlives its longest span', async () => {
    vi.useFakeTimers();
    const control = switchableControl();
    const { owner, startedAt } = await abandonSharedRefresh(control);
    control.set('maintenance');

    // Within its span the refresh is still trusted, and nothing reads again.
    vi.setSystemTime(startedAt + SERVICE_CONTROL_SHARED_READ_MAX_MS);
    await expect(
      readFailStaticServiceMaintenance(control.env, { context: owner }),
    ).resolves.toEqual({ state: openState, basis: 'known', failure: null });
    await settle();
    expect(control.fetch).toHaveBeenCalledTimes(2);

    // The first request after it starts exactly one new read, which applies
    // maintenance to the requests after it.
    vi.setSystemTime(startedAt + SERVICE_CONTROL_SHARED_READ_MAX_MS + 1);
    const context = { waitUntil: vi.fn() };
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual({
      state: openState,
      basis: 'known',
      failure: null,
    });
    await readFailStaticServiceMaintenance(control.env, { context });
    await settle();
    expect(control.fetch).toHaveBeenCalledTimes(3);
    expect(context.waitUntil).toHaveBeenCalledTimes(1);
    await expect(readFailStaticServiceMaintenance(control.env, { context })).resolves.toEqual({
      state: maintenanceState,
      basis: 'known',
      failure: null,
    });
    const refused = await gateFailStaticServiceMaintenance(gateRequest(), control.env, {
      context,
      format: 'json',
    });
    await expect(refused?.json()).resolves.toMatchObject({ error: 'SERVICE_MAINTENANCE' });
    expect(control.fetch).toHaveBeenCalledTimes(3);
  });

  it('lets a blocking reader read again instead of joining a shared refresh past its span', async () => {
    vi.useFakeTimers();
    const control = switchableControl();
    const { startedAt } = await abandonSharedRefresh(control);
    control.set('maintenance');
    vi.setSystemTime(startedAt + SERVICE_CONTROL_SHARED_READ_MAX_MS + 1);
    let answered: unknown = 'waiting';
    const pending = readServiceMaintenance(control.env).then((state) => {
      answered = state;
    });
    await settle();
    expect(answered).toEqual(maintenanceState);
    expect(control.fetch).toHaveBeenCalledTimes(3);
    await pending;
  });

  it("lets the App's cached gate ask for a new refresh once a shared one outlives its span", async () => {
    vi.useFakeTimers();
    const control = switchableControl();
    const { startedAt } = await abandonSharedRefresh(control);
    vi.setSystemTime(startedAt + SERVICE_CONTROL_SHARED_READ_MAX_MS);
    expect(readCachedServiceMaintenance(control.env)).toEqual({
      state: openState,
      refreshNeeded: false,
    });
    vi.setSystemTime(startedAt + SERVICE_CONTROL_SHARED_READ_MAX_MS + 1);
    expect(readCachedServiceMaintenance(control.env)).toEqual({
      state: openState,
      refreshNeeded: true,
    });
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('answers the newest settled read without waiting for or starting a read', async () => {
    vi.useFakeTimers();
    const control = switchableControl();
    const unavailable = expect.objectContaining({ enabled: true, controlUnavailable: true });
    // An isolate that has not read yet knows no state, so it stays closed.
    expect(readSettledServiceMaintenance(control.env)).toEqual(unavailable);
    expect(control.fetch).not.toHaveBeenCalled();

    await readServiceMaintenance(control.env);
    expect(readSettledServiceMaintenance(control.env)).toEqual(openState);
    // An expired answer is still the newest settled one; a refresh in flight
    // is not waited for.
    control.set('hang');
    vi.setSystemTime(Date.now() + 10_000);
    const stalled = readServiceMaintenance(control.env, { context: { waitUntil: vi.fn() } });
    await settle();
    expect(readSettledServiceMaintenance(control.env)).toEqual(openState);
    expect(control.fetch).toHaveBeenCalledTimes(2);

    // A failed read closes it, as it closes every other background reader.
    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS);
    await expect(stalled).resolves.toEqual(unavailable);
    expect(readSettledServiceMaintenance(control.env)).toEqual(unavailable);
    control.set('maintenance');
    vi.setSystemTime(Date.now() + 1_000);
    await readServiceMaintenance(control.env);
    expect(readSettledServiceMaintenance(control.env)).toEqual(maintenanceState);
    expect(control.fetch).toHaveBeenCalledTimes(3);
    expect(readSettledServiceMaintenance({})).toEqual(inactiveServiceMaintenanceState());
  });

  it('keeps an unbound local environment open', async () => {
    await expect(readFailStaticServiceMaintenance({})).resolves.toEqual({
      state: inactiveServiceMaintenanceState(),
      basis: 'known',
      failure: null,
    });
    await expect(gateFailStaticServiceMaintenance(gateRequest(), {})).resolves.toBeNull();
  });
});

describe('shared status note control', () => {
  const noteInput = {
    message: 'Checks are delayed',
    enabled: true,
    expiresAt: null,
    expectedRevision: 0,
    requestId: '123e4567-e89b-42d3-a456-426614174090',
  };

  function recordingEnv(
    handlers: Readonly<Record<string, (request: Request) => Response | Promise<Response>>>,
  ) {
    const calls: Array<{ name: string; request: Request }> = [];
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        getByName: vi.fn((name: string) => ({
          fetch: (request: Request) => {
            calls.push({ name, request: request.clone() });
            const handler = handlers[name];
            if (!handler) throw new Error(`Unexpected service-control object ${name}`);
            return handler(request);
          },
        })),
      },
    };
    return { env, calls };
  }

  it('answers unbound without a binding', async () => {
    await expect(readStatusNoteControl({})).resolves.toEqual({ status: 'unbound', payload: null });
    await expect(updateStatusNoteControl({}, noteInput)).resolves.toEqual({
      status: 'unbound',
      payload: null,
    });
  });

  it('addresses only the note object, never migrates or inherits history, and caches nothing', async () => {
    const { env, calls } = recordingEnv({
      [STATUS_NOTE_CONTROL_OBJECT_NAME]: (request) =>
        Response.json(announcementControlPayload(request.method === 'POST' ? 1 : 0)),
    });

    // An empty note never falls back to the main object or any other store.
    await expect(readStatusNoteControl(env)).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(0),
    });
    await expect(readStatusNoteControl(env)).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(0),
    });
    await expect(updateStatusNoteControl(env, noteInput)).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(1),
    });

    expect(calls.map(({ name }) => name)).toEqual([
      STATUS_NOTE_CONTROL_OBJECT_NAME,
      STATUS_NOTE_CONTROL_OBJECT_NAME,
      STATUS_NOTE_CONTROL_OBJECT_NAME,
    ]);
    const [read, , write] = calls.map(({ request }) => request);
    expect(read?.method).toBe('GET');
    expect(new URL(String(read?.url)).pathname).toBe(ADMIN_ANNOUNCEMENT_STATUS_PATH);
    expect(write?.method).toBe('POST');
    expect(new URL(String(write?.url)).pathname).toBe(ADMIN_ANNOUNCEMENT_STATE_PATH);
    expect(write?.headers.get('Content-Type')).toBe('application/json');
    expect(write?.headers.get(ADMIN_ANNOUNCEMENT_MIGRATION_HEADER)).toBeNull();
    await expect(write?.json()).resolves.toEqual({ ...noteInput, baseHistory: [] });
  });

  it('never changes the cached in-room announcement', async () => {
    let announcementReads = 0;
    const { env, calls } = recordingEnv({
      [ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME]: () => {
        announcementReads += 1;
        return Response.json(announcementControlPayload(2));
      },
      [STATUS_NOTE_CONTROL_OBJECT_NAME]: (request) =>
        Response.json(announcementControlPayload(request.method === 'POST' ? 1 : 0)),
    });

    const cached = await readAdminAnnouncementControl(env);
    expect(cached).toEqual({ status: 'ok', payload: announcementControlPayload(2) });
    await expect(updateStatusNoteControl(env, noteInput)).resolves.toMatchObject({ status: 'ok' });
    await expect(readStatusNoteControl(env)).resolves.toEqual({
      status: 'ok',
      payload: announcementControlPayload(0),
    });

    await expect(readAdminAnnouncementControl(env)).resolves.toBe(cached);
    expect(announcementReads).toBe(1);
    expect(calls.map(({ name }) => name)).toEqual([
      ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME,
      STATUS_NOTE_CONTROL_OBJECT_NAME,
      STATUS_NOTE_CONTROL_OBJECT_NAME,
    ]);
  });

  it('keeps the note at revision 0 beside a revision-1 room announcement on real objects', async () => {
    const control = createAtomicRateControlBinding();
    const names: string[] = [];
    const kvGet = vi.fn(async () => null);
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        idFromName: (name: string) => {
          names.push(name);
          return control.binding.idFromName(name);
        },
        get: (id: string) => control.binding.get(id),
      },
      // The App's legacy announcement stores. The note never reads them.
      MUSIXQUARE_ADMIN_CONFIG: { get: kvGet },
      SORO_RSS_BACKUP: { get: kvGet },
    };
    const main = control.binding.get(control.binding.idFromName(SERVICE_CONTROL_OBJECT_NAME));
    const seeded = await main.fetch(
      new Request(`https://service-control.internal${ADMIN_ANNOUNCEMENT_STATE_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Room notice',
          enabled: true,
          expiresAt: null,
          expectedRevision: 0,
          requestId: 'room-notice-0001',
          baseHistory: [],
        }),
      }),
    );
    expect(seeded.status).toBe(200);

    await expect(readStatusNoteControl(env)).resolves.toMatchObject({
      status: 'ok',
      payload: { announcementState: { revision: 0, announcement: { message: '' }, history: [] } },
    });
    await expect(updateStatusNoteControl(env, noteInput)).resolves.toMatchObject({
      status: 'ok',
      payload: {
        replayed: false,
        announcementState: {
          revision: 1,
          announcement: { message: 'Checks are delayed', enabled: true, expiresAt: null },
          history: [{ message: 'Checks are delayed', action: 'published' }],
        },
      },
    });
    await expect(updateStatusNoteControl(env, noteInput)).resolves.toMatchObject({
      status: 'ok',
      payload: { replayed: true, announcementState: { revision: 1 } },
    });
    await expect(
      updateStatusNoteControl(env, { ...noteInput, requestId: 'status-note-stale-0002' }),
    ).resolves.toMatchObject({
      status: 'conflict',
      payload: { announcementState: { revision: 1 } },
    });
    await expect(
      updateStatusNoteControl(env, {
        ...noteInput,
        expectedRevision: 1,
        expiresAt: '2020-01-01T00:00:00.000Z',
        requestId: 'status-note-past-0003',
      }),
    ).resolves.toEqual({
      status: 'rejected',
      payload: { error: 'EXPIRES_AT_IN_PAST' },
      responseStatus: 400,
    });
    expect(names).toEqual(Array(5).fill(STATUS_NOTE_CONTROL_OBJECT_NAME));

    // The in-room announcement still reads the older shared copy, never the note.
    await expect(readAdminAnnouncementControl(env, { fresh: true })).resolves.toMatchObject({
      status: 'ok',
      payload: { announcementState: { revision: 1, announcement: { message: 'Room notice' } } },
    });
    expect(kvGet).not.toHaveBeenCalled();
  });
});

describe('shared App build floor read', () => {
  const FLOOR_NOW = 1_800_000_000_000;

  function floorHeaders(overrides: Record<string, string | null> = {}): Headers {
    const values: Record<string, string | null> = {
      version: '1',
      minAppBuild: '785',
      effectiveMinAppBuild: '785',
      revision: '2',
      updatedAt: String(FLOOR_NOW - 5_000),
      liveAppBuild: '786',
      liveReportedAt: String(FLOOR_NOW - 1_000),
      state: 'valid',
      ...overrides,
    };
    const headers = new Headers();
    for (const [key, name] of Object.entries(APP_BUILD_FLOOR_STATUS_HEADERS)) {
      const value = values[key];
      if (value !== null && value !== undefined) headers.set(name, value);
    }
    return headers;
  }

  function floorEnv(handler: (request: Request) => unknown): {
    env: Record<string, unknown>;
    fetch: ReturnType<typeof vi.fn>;
    objectNames: string[];
  } {
    const fetch = vi.fn(handler);
    const objectNames: string[] = [];
    return {
      env: {
        MUSIXQUARE_SERVICE_CONTROL: {
          getByName: vi.fn((name: string) => {
            objectNames.push(name);
            return { fetch };
          }),
        },
      },
      fetch,
      objectNames,
    };
  }

  const liveFloor = {
    effectiveMinAppBuild: 785,
    minAppBuild: 785,
    revision: 2,
    updatedAt: FLOOR_NOW - 5_000,
    liveAppBuild: 786,
    liveReportedAt: FLOOR_NOW - 1_000,
    state: 'valid',
    source: 'live',
  };

  const offFloor = {
    effectiveMinAppBuild: 0,
    minAppBuild: 0,
    revision: 0,
    updatedAt: null,
    liveAppBuild: null,
    liveReportedAt: null,
    state: null,
  };

  it('answers floor 0 without a binding', async () => {
    await expect(readAppBuildFloor({})).resolves.toEqual({ ...offFloor, source: 'unbound' });
    await expect(readAppBuildFloor({ MUSIXQUARE_SERVICE_CONTROL: null })).resolves.toEqual({
      ...offFloor,
      source: 'unbound',
    });
  });

  it('reads versioned floor headers from the global object without opening the body', async () => {
    const getReader = vi.fn(() => {
      throw new Error('floor body must remain untouched');
    });
    const cancel = vi.fn(() => {
      throw new Error('floor body must not be cancelled');
    });
    const control = floorEnv(() =>
      Promise.resolve({
        body: { getReader, cancel },
        headers: floorHeaders(),
        ok: true,
        status: 200,
      }),
    );

    await expect(readAppBuildFloor(control.env)).resolves.toEqual(liveFloor);
    expect(control.objectNames).toEqual(['musixquare-global-service-control-v1']);
    const request = control.fetch.mock.calls[0]?.[0] as Request;
    expect(request.method).toBe('HEAD');
    expect(new URL(request.url).pathname).toBe(APP_BUILD_FLOOR_STATUS_PATH);
    expect(getReader).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('reads an off, report-clamped, unreported or invalid stored floor as the object states it', async () => {
    const cases: Array<[Record<string, string | null>, Record<string, unknown>]> = [
      [
        {
          minAppBuild: '0',
          effectiveMinAppBuild: '0',
          revision: '0',
          updatedAt: 'null',
          liveAppBuild: 'null',
          liveReportedAt: 'null',
        },
        { ...offFloor, state: 'valid', source: 'live' },
      ],
      [
        { effectiveMinAppBuild: '784', liveAppBuild: '784' },
        { ...liveFloor, effectiveMinAppBuild: 784, liveAppBuild: 784 },
      ],
      [
        { effectiveMinAppBuild: '0', liveAppBuild: 'null', liveReportedAt: 'null' },
        { ...liveFloor, effectiveMinAppBuild: 0, liveAppBuild: null, liveReportedAt: null },
      ],
      [{ effectiveMinAppBuild: '0' }, { ...liveFloor, effectiveMinAppBuild: 0 }],
      [
        { minAppBuild: '0', effectiveMinAppBuild: '0', updatedAt: 'null', state: 'invalid' },
        {
          ...liveFloor,
          minAppBuild: 0,
          effectiveMinAppBuild: 0,
          updatedAt: null,
          state: 'invalid',
        },
      ],
    ];
    for (const [overrides, expected] of cases) {
      clearServiceMaintenanceCacheForTests();
      const control = floorEnv(() => new Response(null, { headers: floorHeaders(overrides) }));
      await expect(readAppBuildFloor(control.env), JSON.stringify(overrides)).resolves.toEqual(
        expected,
      );
    }
  });

  it('reads an object without the floor route as unsupported floor 0', async () => {
    for (const status of [404, 405]) {
      clearServiceMaintenanceCacheForTests();
      const control = floorEnv(() => Response.json({ error: 'NOT_FOUND' }, { status }));
      await expect(readAppBuildFloor(control.env)).resolves.toEqual({
        ...offFloor,
        source: 'unsupported',
      });
    }
  });

  it('forgets an earlier floor once the object stops supporting it, so a failure stays off', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FLOOR_NOW);
    const outcomes: Array<() => Response> = [
      () => new Response(null, { headers: floorHeaders() }),
      () => Response.json({ error: 'NOT_FOUND' }, { status: 404 }),
      () => new Response(null, { status: 503 }),
      () => new Response(null, { headers: floorHeaders({ revision: '1' }) }),
    ];
    const control = floorEnv(() => outcomes.shift()?.());
    await expect(readAppBuildFloor(control.env)).resolves.toEqual(liveFloor);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(readAppBuildFloor(control.env)).resolves.toEqual({
      ...offFloor,
      source: 'unsupported',
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(readAppBuildFloor(control.env)).resolves.toEqual({ ...offFloor, source: 'stale' });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(readAppBuildFloor(control.env)).resolves.toEqual({ ...liveFloor, revision: 1 });
  });

  it('rejects malformed or contradictory floor headers as a failed read', async () => {
    const malformed: Array<Record<string, string | null>> = [
      { version: '2' },
      { minAppBuild: null },
      { revision: null },
      { liveAppBuild: '786.0' },
      { minAppBuild: '0785' },
      { minAppBuild: '2147483648' },
      { effectiveMinAppBuild: '786' },
      { effectiveMinAppBuild: '700' },
      { revision: '-1' },
      { revision: 'two' },
      { updatedAt: '0' },
      { updatedAt: 'null' },
      { revision: '0' },
      { liveAppBuild: 'null' },
      { liveReportedAt: 'null' },
      { liveReportedAt: 'soon' },
      { state: 'unknown' },
      { state: 'invalid' },
      { minAppBuild: '0', effectiveMinAppBuild: '0', state: 'invalid' },
    ];
    for (const overrides of malformed) {
      clearServiceMaintenanceCacheForTests();
      const control = floorEnv(() => new Response(null, { headers: floorHeaders(overrides) }));
      await expect(readAppBuildFloor(control.env), JSON.stringify(overrides)).resolves.toEqual({
        ...offFloor,
        source: 'stale',
      });
    }
  });

  it('keeps the last canonical floor as stale when a later read fails, and 0 before any', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FLOOR_NOW);
    const outcomes: Array<() => unknown> = [
      () => new Response(null, { status: 503 }),
      () => new Response(null, { headers: floorHeaders() }),
      () => new Response(null, { status: 500, headers: floorHeaders() }),
      () => new Response(null, { status: 200 }),
      () => {
        throw new Error('binding failed');
      },
      () => Promise.reject(new Error('binding rejected')),
      () => ({ not: 'a response' }),
    ];
    const control = floorEnv(() => outcomes.shift()?.());

    await expect(readAppBuildFloor(control.env)).resolves.toEqual({ ...offFloor, source: 'stale' });
    for (let index = 0; index < 6; index += 1) {
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(readAppBuildFloor(control.env)).resolves.toEqual(
        index === 0 ? liveFloor : { ...liveFloor, source: 'stale' },
      );
    }
    expect(control.fetch).toHaveBeenCalledTimes(7);
  });

  it('fails open as stale when the binding or its response headers throw', async () => {
    const throwingHeaders = {
      get(name: string) {
        if (name === APP_BUILD_FLOOR_STATUS_HEADERS.version) return '1';
        throw new Error('header read failed');
      },
    };
    const bindings: unknown[] = [
      {
        getByName: () => ({
          fetch: () =>
            Promise.resolve({ body: null, headers: throwingHeaders, ok: true, status: 200 }),
        }),
      },
      { getByName: () => ({ notFetch: true }) },
      {
        getByName: () => {
          throw new Error('namespace failed');
        },
      },
    ];
    for (const binding of bindings) {
      clearServiceMaintenanceCacheForTests();
      await expect(readAppBuildFloor({ MUSIXQUARE_SERVICE_CONTROL: binding })).resolves.toEqual({
        ...offFloor,
        source: 'stale',
      });
    }
  });

  it('bounds a stalled floor read to the service-control read timeout', async () => {
    vi.useFakeTimers();
    const control = floorEnv(() => new Promise<Response>(() => {}));
    const read = readAppBuildFloor(control.env);
    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS);
    await expect(read).resolves.toEqual({ ...offFloor, source: 'stale' });
  });

  it('never lets a lower revision replace a higher one, while an equal revision replaces', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FLOOR_NOW);
    const responses = [
      floorHeaders({ revision: '3' }),
      floorHeaders({ revision: '2', minAppBuild: '700', effectiveMinAppBuild: '700' }),
      floorHeaders({ revision: '3', effectiveMinAppBuild: '0' }),
      floorHeaders({ revision: '3' }),
    ];
    const control = floorEnv(() => new Response(null, { headers: responses.shift() }));

    const higher = { ...liveFloor, revision: 3 };
    await expect(readAppBuildFloor(control.env)).resolves.toEqual(higher);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(readAppBuildFloor(control.env)).resolves.toEqual(higher);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(readAppBuildFloor(control.env)).resolves.toEqual({
      ...higher,
      effectiveMinAppBuild: 0,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(readAppBuildFloor(control.env)).resolves.toEqual(higher);
  });

  it('reuses a read for the service-control TTL and shares only context-owned I/O', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FLOOR_NOW);
    const control = floorEnv(() => new Response(null, { headers: floorHeaders() }));
    const context = { waitUntil: vi.fn() };

    const [left, right] = await Promise.all([
      readAppBuildFloor(control.env, { context }),
      readAppBuildFloor(control.env, { context }),
    ]);
    expect(left).toEqual(liveFloor);
    expect(right).toEqual(liveFloor);
    expect(control.fetch).toHaveBeenCalledOnce();
    expect(context.waitUntil).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(999);
    await expect(readAppBuildFloor(control.env)).resolves.toEqual(liveFloor);
    expect(control.fetch).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(1);
    await Promise.all([readAppBuildFloor(control.env), readAppBuildFloor(control.env)]);
    expect(control.fetch).toHaveBeenCalledTimes(3);
  });

  it('keeps a newer settled read when an older unowned read finishes later', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FLOOR_NOW);
    let releaseFirst!: (response: Response) => void;
    const responses: Array<() => Promise<Response>> = [
      () =>
        new Promise<Response>((resolve) => {
          releaseFirst = resolve;
        }),
      () => Promise.resolve(new Response(null, { headers: floorHeaders({ revision: '3' }) })),
    ];
    const control = floorEnv(() => responses.shift()?.());

    const older = readAppBuildFloor(control.env);
    const newer = await readAppBuildFloor(control.env);
    expect(newer).toEqual({ ...liveFloor, revision: 3 });
    releaseFirst(new Response(null, { status: 503 }));
    await expect(older).resolves.toEqual({ ...liveFloor, revision: 3, source: 'stale' });
    await expect(readAppBuildFloor(control.env)).resolves.toEqual({ ...liveFloor, revision: 3 });
    expect(control.fetch).toHaveBeenCalledTimes(2);
  });

  it('reads the floor a real service-control object holds', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FLOOR_NOW);
    const control = createAtomicRateControlBinding();
    const env = { MUSIXQUARE_SERVICE_CONTROL: control.binding };
    await expect(readAppBuildFloor(env)).resolves.toEqual({
      ...offFloor,
      state: 'valid',
      source: 'live',
    });

    const object = control.binding.get(control.binding.idFromName(SERVICE_CONTROL_OBJECT_NAME));
    const raised = await object.fetch(
      new Request(`https://service-control.internal${APP_BUILD_FLOOR_STATE_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minAppBuild: 785,
          expectedRevision: 0,
          requestId: 'consumer-floor-raise',
          liveAppBuild: 785,
          reason: 'consumer contract',
        }),
      }),
    );
    expect(raised.status).toBe(200);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(readAppBuildFloor(env)).resolves.toEqual({
      effectiveMinAppBuild: 785,
      minAppBuild: 785,
      revision: 1,
      updatedAt: FLOOR_NOW,
      liveAppBuild: 785,
      liveReportedAt: FLOOR_NOW,
      state: 'valid',
      source: 'live',
    });
    await expect(readServiceMaintenance(env)).resolves.toMatchObject({ enabled: false });
  });
});

describe('shared App build floor writes', () => {
  function writeEnv(handler: (request: Request) => unknown) {
    const fetch = vi.fn(handler);
    return {
      env: { MUSIXQUARE_SERVICE_CONTROL: { getByName: vi.fn(() => ({ fetch })) } },
      fetch,
    };
  }

  const lower = {
    minAppBuild: 0,
    expectedRevision: 1,
    requestId: 'consumer-floor-lower',
    reason: 'consumer contract',
  };

  it('answers unavailable without a binding, from an object without the floor routes or with a broken answer', async () => {
    await expect(updateAppBuildFloor({}, lower)).resolves.toEqual({ status: 'unavailable' });
    await expect(reportLiveAppBuild({}, 785)).resolves.toBe(false);
    await expect(readAppBuildFloorHistory({})).resolves.toEqual({ status: 'unavailable' });
    for (const answer of [
      () => Response.json({ error: 'NOT_FOUND' }, { status: 404 }),
      () => new Response(null, { status: 503 }),
      () => Response.json({ ok: true }),
      () => {
        throw new Error('binding failed');
      },
      () => 'not a response',
    ]) {
      const { env } = writeEnv(answer);
      await expect(updateAppBuildFloor(env, lower)).resolves.toEqual({ status: 'unavailable' });
      await expect(reportLiveAppBuild(env, 785)).resolves.toBe(false);
      await expect(readAppBuildFloorHistory(env)).resolves.toEqual({ status: 'unavailable' });
    }
  });

  it("maps the object's validation refusals and sends the live build only when named", async () => {
    const { env, fetch } = writeEnv(() =>
      Response.json({ error: 'INVALID_REQUEST' }, { status: 400 }),
    );
    await expect(updateAppBuildFloor(env, lower)).resolves.toEqual({
      status: 'rejected',
      error: 'INVALID_REQUEST',
    });
    await updateAppBuildFloor(env, { ...lower, liveAppBuild: null });
    await updateAppBuildFloor(env, { ...lower, minAppBuild: 785, liveAppBuild: 785 });
    const bodies = await Promise.all(
      fetch.mock.calls.map(async ([request]) => {
        expect(new URL(request.url).pathname).toBe(APP_BUILD_FLOOR_STATE_PATH);
        expect(request.method).toBe('POST');
        return JSON.parse(await request.text()) as Record<string, unknown>;
      }),
    );
    expect(bodies[0]).toEqual(lower);
    expect(bodies[1]).toEqual(lower);
    expect(bodies[2]).toEqual({ ...lower, minAppBuild: 785, liveAppBuild: 785 });

    const tooLarge = writeEnv(() => new Response(null, { status: 413 }));
    await expect(updateAppBuildFloor(tooLarge.env, lower)).resolves.toEqual({
      status: 'rejected',
      error: 'INVALID_REQUEST',
    });
  });

  it('refuses a malformed or inconsistent history', async () => {
    const row = (revision: number, overrides: Record<string, unknown> = {}) => ({
      minAppBuild: 785,
      revision,
      updatedAt: 1_800_000_000_000 + revision,
      reason: 'consumer contract',
      note: null,
      ...overrides,
    });
    const answer = (payload: unknown) => writeEnv(() => Response.json(payload)).env;
    await expect(
      readAppBuildFloorHistory(answer({ history: [row(2), row(1)], truncated: false })),
    ).resolves.toEqual({ status: 'ok', history: [row(2), row(1)], truncated: false });
    await expect(
      readAppBuildFloorHistory(answer({ history: [row(3)], truncated: true })),
    ).resolves.toEqual({ status: 'ok', history: [row(3)], truncated: true });
    for (const payload of [
      { history: [row(2), row(1)], truncated: true },
      { history: [row(1), row(2)], truncated: false },
      { history: [row(1), row(1)], truncated: false },
      { history: [row(1, { minAppBuild: '785' })], truncated: false },
      { history: [row(1, { minAppBuild: -1 })], truncated: false },
      { history: [row(1, { revision: 0 })], truncated: false },
      { history: [row(1, { updatedAt: null })], truncated: false },
      { history: [row(1, { reason: 7 })], truncated: false },
      { history: [row(1, { note: false })], truncated: false },
      { history: [null], truncated: false },
      { history: 'none', truncated: false },
      { history: [], truncated: 'no' },
      { history: Array.from({ length: 65 }, (_entry, index) => row(65 - index)), truncated: false },
      [],
    ]) {
      await expect(
        readAppBuildFloorHistory(answer(payload)),
        JSON.stringify(payload),
      ).resolves.toEqual({ status: 'unavailable' });
    }
  });
});
