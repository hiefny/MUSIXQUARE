import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ProRoomDiagnostics,
  maintenanceGateDiagnostic,
  reportProRoomFrontDiagnostic,
  type ProRoomDiagnosticContext,
  type ProRoomDiagnosticDetail,
  type ProRoomDiagnosticEvent,
} from '../../../cloudflare/pro-room-diagnostics.ts';

const VERSION_ID = '440b001f-acde-4321-9876-abcdefabcdef';
const context: ProRoomDiagnosticContext = {
  scope: 'room',
  roomCode: '098765',
  roomGeneration: 3,
  versionId: VERSION_ID,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('bounded PRO server diagnostics', () => {
  it('bounds maintenance outage details while retaining every failed gate in the summary', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    for (let i = 0; i < 500; i += 1) {
      diagnostics.record('maintenance_unavailable', { operation: 'maintenance_gate', status: 503 });
    }
    expect(log).toHaveBeenCalledTimes(5);
    expect(log.mock.calls[0]?.[0]).toMatchObject({
      kind: 'event',
      event: 'maintenance_unavailable',
      operation: 'maintenance_gate',
      reason: null,
      status: 503,
    });
    diagnostics.record('room_full', { status: 409 });
    expect(log).toHaveBeenCalledTimes(6);
    vi.setSystemTime(1_060_000);
    diagnostics.flushIfDue();
    expect(log.mock.calls[6]?.[0]).toMatchObject({
      kind: 'summary',
      counts: { maintenance_unavailable: 500, room_full: 1 },
      suppressedDetails: 495,
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('emits media copy outcomes, the first success included, with only bounded timing and size buckets', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    diagnostics.record('media_copy', {
      operation: 'media_complete',
      reason: 'ok',
      status: 200,
      elapsedMs: 1_234,
      sizeBucketMiB: 256,
    });
    diagnostics.record('media_copy', {
      operation: 'media_complete',
      reason: 'status_4xx',
      status: 403,
      elapsedMs: 80,
      sizeBucketMiB: 1,
    });
    diagnostics.record('media_copy_fallback', {
      operation: 'media_complete',
      reason: 'ok',
      elapsedMs: 3_000,
      sizeBucketMiB: 1,
    });
    const base = {
      diagnostic: 'pro_room',
      schema: 1,
      kind: 'event',
      ...context,
      observedAtMs: 1_000_000,
      operation: 'media_complete',
      retryAfterSeconds: null,
    };
    expect(log.mock.calls.map(([record]) => record)).toEqual([
      {
        ...base,
        event: 'media_copy',
        reason: 'ok',
        status: 200,
        elapsedMs: 1_234,
        sizeBucketMiB: 256,
      },
      {
        ...base,
        event: 'media_copy',
        reason: 'status_4xx',
        status: 403,
        elapsedMs: 80,
        sizeBucketMiB: 1,
      },
      {
        ...base,
        event: 'media_copy_fallback',
        reason: 'ok',
        status: null,
        elapsedMs: 3_000,
        sizeBucketMiB: 1,
      },
    ]);

    // An exact byte count, a non-power-of-two bucket, negative or fractional
    // timings and unknown reasons never reach the log as plausible values.
    diagnostics.record('media_copy', {
      reason: 'timeout',
      elapsedMs: -1,
      sizeBucketMiB: 171_657_316,
    });
    diagnostics.record('media_copy', {
      reason: 'private-reason',
      elapsedMs: 1.5,
      sizeBucketMiB: 3,
    } as unknown as ProRoomDiagnosticDetail);
    expect(log.mock.calls.slice(-2).map(([record]) => record)).toEqual([
      expect.objectContaining({ reason: 'timeout', elapsedMs: null, sizeBucketMiB: null }),
      expect.objectContaining({ reason: null, elapsedMs: null, sizeBucketMiB: null }),
    ]);
    diagnostics.record('room_full', { elapsedMs: 5, sizeBucketMiB: 1 } as ProRoomDiagnosticDetail);
    expect(log.mock.calls.at(-1)?.[0]).not.toHaveProperty('elapsedMs');
    expect(log.mock.calls.at(-1)?.[0]).not.toHaveProperty('sizeBucketMiB');

    // A repeated plain success is a summary count only: it neither logs a
    // detail nor counts as a suppressed one.
    for (let i = 0; i < 10; i += 1) {
      diagnostics.record('media_copy', { reason: 'ok', elapsedMs: 900, sizeBucketMiB: 1 });
    }
    expect(log).toHaveBeenCalledTimes(6);
    vi.advanceTimersByTime(60_000);
    diagnostics.flushIfDue();
    expect(log.mock.calls.at(-1)?.[0]).toMatchObject({
      kind: 'summary',
      counts: {
        'media_copy:ok': 11,
        'media_copy:status_4xx': 1,
        'media_copy:timeout': 1,
        'media_copy_fallback:ok': 1,
        media_copy: 1,
        room_full: 1,
      },
      suppressedDetails: 0,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('private');
  });

  it('keeps the repeated detail budget for copy failures and fallbacks in a room full of successes', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    const copied = () =>
      diagnostics.record('media_copy', { reason: 'ok', status: 200, elapsedMs: 700 });
    for (let i = 0; i < 20; i += 1) copied();
    // Every failed copy and its fallback still log, up to the shared budget.
    for (let i = 0; i < 3; i += 1) {
      diagnostics.record('media_copy', { reason: 'timeout', elapsedMs: 8_000 });
      diagnostics.record('media_copy_fallback', { reason: 'ok', elapsedMs: 3_000 });
      copied();
    }
    const details = () =>
      log.mock.calls
        .map(([record]) => record as Record<string, unknown>)
        .filter((record) => record.kind === 'event')
        .map((record) => `${record.event}:${record.reason}`);
    expect(details()).toEqual([
      'media_copy:ok',
      ...Array.from({ length: 3 }, () => ['media_copy:timeout', 'media_copy_fallback:ok']).flat(),
    ]);

    // Past the budget only failures and fallbacks are suppressed, and the
    // summary still counts every attempt.
    diagnostics.record('media_copy', { reason: 'timeout', elapsedMs: 8_000 });
    diagnostics.record('media_copy_fallback', { reason: 'ok', elapsedMs: 3_000 });
    copied();
    expect(details()).toHaveLength(7);
    vi.advanceTimersByTime(60_000);
    diagnostics.flushIfDue();
    expect(log.mock.calls.at(-1)?.[0]).toMatchObject({
      kind: 'summary',
      counts: {
        'media_copy:ok': 24,
        'media_copy:timeout': 4,
        'media_copy_fallback:ok': 4,
      },
      suppressedDetails: 2,
    });
  });

  it('distinguishes resident, current, and affected presence and preserves aggregate affected totals', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    diagnostics.record('presence_expire', {
      livePresence: 5,
      residentPresence: 5,
      affectedCount: 30,
    });
    diagnostics.record('presence_expire', {
      livePresence: 2,
      residentPresence: 2,
      affectedCount: 3,
    });
    diagnostics.flush('sleep');
    expect(log.mock.calls[0]?.[0]).toMatchObject({
      counts: { presence_expire: 2 },
      affectedCounts: { presence_expire: 33 },
      latest: { livePresence: 2, residentPresence: 2, affectedCount: 3 },
    });
  });

  it('records signaling capacity and authority lag without socket or participant identities', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => ({ ...context, scope: 'signaling' }));
    diagnostics.record('room_full', {
      reason: 'signaling_connections',
      socketCount: 100,
      authorityTargetCount: 2,
      authorityPresenceRevision: 2 ** 32,
      ticketPresenceRevision: 2 ** 32 + 1,
    });
    expect(log.mock.calls[0]?.[0]).toMatchObject({
      scope: 'signaling',
      event: 'room_full',
      reason: 'signaling_connections',
      socketCount: 100,
      authorityTargetCount: 2,
      authorityPresenceRevision: 2 ** 32,
      ticketPresenceRevision: 2 ** 32 + 1,
    });
  });

  it('records actual rejection counts and release identity, ignoring credentials and extra fields', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    diagnostics.record('room_full', {
      operation: 'sessions',
      reason: 'signaling_connections',
      livePresence: 99,
      nonOwnerPresence: 99,
      storedSessions: 128,
      maxPeerOrdinal: 99,
      sessionReceipts: 240,
      status: 409,
      pin: 'private-pin',
      participantId: 'private-participant',
      error: new Error('private-message'),
      url: 'https://private.example/?token=secret',
    } as ProRoomDiagnosticDetail);

    expect(log).toHaveBeenCalledExactlyOnceWith({
      diagnostic: 'pro_room',
      schema: 1,
      kind: 'event',
      ...context,
      observedAtMs: 1_000_000,
      event: 'room_full',
      reason: 'signaling_connections',
      operation: 'sessions',
      livePresence: 99,
      nonOwnerPresence: 99,
      storedSessions: 128,
      maxPeerOrdinal: 99,
      sessionReceipts: 240,
      status: 409,
      retryAfterSeconds: null,
    });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|secret|participantId|url|pin/);
  });

  it('coalesces successful lifecycle events and records window peak without heartbeat output or timers', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    diagnostics.record('presence_join', { livePresence: 1, storedSessions: 1 });
    diagnostics.record('presence_join', { livePresence: 2, storedSessions: 2 });
    diagnostics.record('presence_reenter', { livePresence: 3 });
    diagnostics.record('presence_takeover', { livePresence: 3 });
    diagnostics.record('presence_expire', { livePresence: 2 });
    diagnostics.record('presence_close', { livePresence: 1 });
    diagnostics.record('presence_leave', { livePresence: 0 });
    for (let i = 0; i < 100; i += 1) diagnostics.flushIfDue();
    expect(log).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(60_000);
    expect(log).not.toHaveBeenCalled();
    diagnostics.flushIfDue();
    expect(log).toHaveBeenCalledExactlyOnceWith({
      diagnostic: 'pro_room',
      schema: 1,
      kind: 'summary',
      ...context,
      windowStartMs: 1_000_000,
      windowEndMs: 1_060_000,
      trigger: 'interval',
      counts: {
        presence_join: 2,
        presence_reenter: 1,
        presence_takeover: 1,
        presence_expire: 1,
        presence_close: 1,
        presence_leave: 1,
      },
      suppressedDetails: 0,
      peakPresence: 3,
      latest: { livePresence: 0, storedSessions: 2 },
    });
    diagnostics.flushIfDue();
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('keeps the first later failure reason even after PIN spam exhausts repeated detail allowance', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    for (let i = 0; i < 500; i += 1) {
      diagnostics.record('rate_limited', { reason: 'pin', retryAfterSeconds: 3600 });
    }
    diagnostics.record('rate_limited', { reason: 'admission', retryAfterSeconds: 600 });
    diagnostics.record('room_full', { reason: 'signaling_connections', livePresence: 99 });
    diagnostics.record('state_capacity', { reason: 'session_receipt', sessionReceipts: 240 });
    expect(log).toHaveBeenCalledTimes(8);
    expect(log.mock.calls.slice(-3).map(([record]) => [record.event, record.reason])).toEqual([
      ['rate_limited', 'admission'],
      ['room_full', 'signaling_connections'],
      ['state_capacity', 'session_receipt'],
    ]);

    vi.advanceTimersByTime(60_000);
    diagnostics.flushIfDue();
    expect(log.mock.calls.at(-1)?.[0]).toMatchObject({
      counts: {
        'rate_limited:pin': 500,
        'rate_limited:admission': 1,
        'room_full:signaling_connections': 1,
        'state_capacity:session_receipt': 1,
      },
      suppressedDetails: 495,
      peakPresence: 99,
    });
    diagnostics.record('rate_limited', { reason: 'pin' });
    expect(log.mock.calls.at(-1)?.[0]).toMatchObject({ kind: 'event', reason: 'pin' });
  });

  it('names each state capacity cause and the caller that met it, and drops unknown ones', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    const refusals: ProRoomDiagnosticDetail[] = [
      { reason: 'browser_receipt', operation: 'snapshot', status: 409 },
      { reason: 'developer_receipt', operation: 'developer', status: 409 },
      { reason: 'developer_receipt', operation: 'bot', status: 409 },
      { reason: 'playlist_budget', operation: 'snapshot', status: 409 },
    ];
    for (const detail of refusals) diagnostics.record('state_capacity', detail);
    diagnostics.record('state_capacity', {
      reason: 'private-reason',
      operation: 'private-operation',
      status: 409,
    } as unknown as ProRoomDiagnosticDetail);
    expect(log.mock.calls.map(([record]) => [record.reason, record.operation])).toEqual([
      ['browser_receipt', 'snapshot'],
      ['developer_receipt', 'developer'],
      ['developer_receipt', 'bot'],
      ['playlist_budget', 'snapshot'],
      [null, null],
    ]);

    // The counter keys stay event:reason; the caller is in the detail lines only.
    vi.advanceTimersByTime(60_000);
    diagnostics.flushIfDue();
    expect(log.mock.calls.at(-1)?.[0]).toMatchObject({
      kind: 'summary',
      counts: {
        'state_capacity:browser_receipt': 1,
        'state_capacity:developer_receipt': 2,
        'state_capacity:playlist_budget': 1,
        state_capacity: 1,
      },
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('private');
  });

  it('cannot reset the failure budget through repeated sleep/close flushes', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    for (let i = 0; i < 100; i += 1) {
      diagnostics.record('rate_limited', { reason: 'pin' });
      diagnostics.flush(i % 2 === 0 ? 'sleep' : 'close');
    }
    expect(log.mock.calls.filter(([record]) => record.kind === 'event')).toHaveLength(5);
    expect(log.mock.calls.filter(([record]) => record.kind === 'summary')).toHaveLength(1);
    vi.advanceTimersByTime(60_000);
    diagnostics.flushIfDue();
    expect(log.mock.calls.at(-1)?.[0]).toMatchObject({
      counts: { 'rate_limited:pin': 99 },
      suppressedDetails: 95,
    });
  });

  it('drops unknown strings, mismatched reasons, object getters and non-numeric measurements', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const valueOf = vi.fn(() => 99);
    const diagnostics = new ProRoomDiagnostics(() => ({
      scope: 'room',
      roomCode: '098765?private-token',
      roomGeneration: '3',
      versionId: `${VERSION_ID}?private-token`,
    }));
    diagnostics.record('room_full', {
      operation: 'private-operation',
      reason: 'pin',
      livePresence: { valueOf },
      nonOwnerPresence: '99',
      storedSessions: NaN,
      maxPeerOrdinal: -1,
      sessionReceipts: Infinity,
      status: 99,
      retryAfterSeconds: 86_401,
    } as unknown as ProRoomDiagnosticDetail);
    expect(log.mock.calls[0]?.[0]).toMatchObject({
      roomCode: null,
      roomGeneration: null,
      versionId: null,
      reason: null,
      operation: null,
      livePresence: null,
      nonOwnerPresence: null,
      storedSessions: null,
      maxPeerOrdinal: null,
      sessionReceipts: null,
      status: null,
      retryAfterSeconds: null,
    });
    expect(valueOf).not.toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain('private');
    diagnostics.flush('close');
    expect(log.mock.calls.at(-1)?.[0]).toMatchObject({
      counts: { room_full: 1 },
      peakPresence: null,
    });
  });

  it.each(['__proto__', 'constructor', 'private-event', '', null, undefined])(
    'ignores invalid event %s without allocating a counter or emitting a summary',
    (event) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const diagnostics = new ProRoomDiagnostics(() => context);
      diagnostics.record(event as ProRoomDiagnosticEvent);
      diagnostics.flush('sleep');
      expect(log).not.toHaveBeenCalled();
    },
  );

  it('does not retain arbitrary reasons as counter keys or grow first-failure slots', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    for (let i = 0; i < 1000; i += 1) {
      diagnostics.record('rate_limited', {
        reason: `private-${i}`,
      } as unknown as ProRoomDiagnosticDetail);
    }
    diagnostics.flush('sleep');
    expect(log).toHaveBeenCalledTimes(6);
    expect(log.mock.calls.at(-1)?.[0]).toMatchObject({
      counts: { rate_limited: 1000 },
      suppressedDetails: 995,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('private');
  });

  it('never throws when the sink, provider, or hostile property getter fails', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {
      throw new Error('private-logger-failure');
    });
    const diagnostics = new ProRoomDiagnostics(() => context);
    const hostile = new Proxy(
      {},
      {
        get: () => {
          throw new Error('private-getter');
        },
      },
    );
    expect(() => diagnostics.record('room_full', hostile)).not.toThrow();
    expect(() => diagnostics.flush('close')).not.toThrow();
    expect(log).toHaveBeenCalledTimes(2);

    const missingContext = new ProRoomDiagnostics(() => {
      throw new Error('private-provider');
    });
    expect(() => missingContext.record('room_full')).not.toThrow();
    expect(() => missingContext.flush('sleep')).not.toThrow();
    expect(() =>
      reportProRoomFrontDiagnostic(hostile as ProRoomDiagnosticContext, 'upstream_failure'),
    ).not.toThrow();
  });

  it('starts a new summary without carrying over the preceding window peak or counts', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    diagnostics.record('presence_join', { livePresence: 99 });
    vi.advanceTimersByTime(60_000);
    diagnostics.record('presence_expire', { livePresence: 1 });
    vi.advanceTimersByTime(60_000);
    diagnostics.flushIfDue();
    expect(
      log.mock.calls.map(([record]) => ({ peak: record.peakPresence, counts: record.counts })),
    ).toEqual([
      { peak: 99, counts: { presence_join: 1 } },
      { peak: 1, counts: { presence_expire: 1 } },
    ]);
  });

  it('keeps facade failure detail room context but aggregates without room attribution', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    reportProRoomFrontDiagnostic({ ...context, scope: 'app' }, 'upstream_timeout', {
      operation: 'heartbeat',
      reason: 'response',
      status: 502,
    });
    reportProRoomFrontDiagnostic(
      { ...context, roomCode: '098766', scope: 'app' },
      'upstream_failure',
      {
        operation: 'sessions',
        reason: 'fetch',
      },
    );
    expect(log.mock.calls[0]?.[0]).toMatchObject({
      scope: 'app',
      roomCode: '098765',
      roomGeneration: 3,
    });
    expect(log.mock.calls[1]?.[0]).toMatchObject({ scope: 'app', roomCode: '098766' });
    vi.advanceTimersByTime(60_000);
    reportProRoomFrontDiagnostic({ ...context, scope: 'app' }, 'upstream_timeout', {
      reason: 'body',
    });
    expect(log.mock.calls[2]?.[0]).toMatchObject({
      kind: 'summary',
      scope: 'app',
      roomCode: null,
      roomGeneration: null,
      versionId: VERSION_ID,
      counts: { 'upstream_timeout:response': 1, 'upstream_failure:fetch': 1 },
    });
  });

  it('does not log facade successes or accept a room scope in the isolate reporter', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    reportProRoomFrontDiagnostic({ ...context, scope: 'front' }, 'presence_join');
    reportProRoomFrontDiagnostic(context, 'upstream_failure');
    expect(log).not.toHaveBeenCalled();
  });

  it('names why a maintenance gate refused and counts stale answers outside the failure budget', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    diagnostics.record('maintenance_unavailable', {
      operation: 'maintenance_gate',
      reason: 'timeout',
      status: 503,
    });
    for (let i = 0; i < 50; i += 1) {
      diagnostics.record('maintenance_stale', { operation: 'maintenance_gate', reason: 'error' });
    }
    diagnostics.record('maintenance_stale', { operation: 'maintenance_gate', reason: 'timeout' });
    // Stale answers never spend the repeated-detail budget of real failures.
    for (let i = 0; i < 4; i += 1) {
      diagnostics.record('room_full', { reason: 'signaling_connections', status: 409 });
    }
    // A reason the event does not list never becomes a counter key.
    diagnostics.record('maintenance_stale', {
      reason: 'fenced',
    } as unknown as ProRoomDiagnosticDetail);
    const details = log.mock.calls
      .map(([record]) => record as Record<string, unknown>)
      .filter((record) => record.kind === 'event')
      .map((record) => [record.event, record.reason, record.operation, record.status]);
    expect(details).toEqual([
      ['maintenance_unavailable', 'timeout', 'maintenance_gate', 503],
      ['maintenance_stale', 'error', 'maintenance_gate', null],
      ['maintenance_stale', 'timeout', 'maintenance_gate', null],
      ['room_full', 'signaling_connections', null, 409],
      ['room_full', 'signaling_connections', null, 409],
      ['room_full', 'signaling_connections', null, 409],
      ['room_full', 'signaling_connections', null, 409],
      ['maintenance_stale', null, null, null],
    ]);
    vi.advanceTimersByTime(60_000);
    diagnostics.flushIfDue();
    expect(log.mock.calls.at(-1)?.[0]).toMatchObject({
      kind: 'summary',
      counts: {
        'maintenance_unavailable:timeout': 1,
        'maintenance_stale:error': 50,
        'maintenance_stale:timeout': 1,
        maintenance_stale: 1,
        'room_full:signaling_connections': 4,
      },
      suppressedDetails: 0,
    });
  });

  it.each(['cancelled', 'fenced', 'status', 'invalid'] as const)(
    'keeps the %s refusal reason of a maintenance gate',
    (reason) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      new ProRoomDiagnostics(() => context).record('maintenance_unavailable', {
        operation: 'maintenance_gate',
        reason,
        status: 503,
      });
      expect(log.mock.calls[0]?.[0]).toMatchObject({ event: 'maintenance_unavailable', reason });
    },
  );

  it('keeps refusals on a stale maintenance state apart from admissions, as failures with a reason', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const diagnostics = new ProRoomDiagnostics(() => context);
    diagnostics.record('maintenance_stale', { operation: 'maintenance_gate', reason: 'error' });
    diagnostics.record('maintenance_stale_refused', {
      operation: 'maintenance_gate',
      reason: 'error',
      status: 503,
    });
    diagnostics.record('maintenance_stale_refused', {
      operation: 'maintenance_gate',
      reason: 'error',
      status: 503,
    });
    // Only the read failures name a stale refusal.
    diagnostics.record('maintenance_stale_refused', {
      reason: 'fenced',
    } as unknown as ProRoomDiagnosticDetail);
    expect(
      log.mock.calls
        .map(([record]) => record as Record<string, unknown>)
        .filter((record) => record.kind === 'event')
        .map((record) => [record.event, record.reason, record.status]),
    ).toEqual([
      ['maintenance_stale', 'error', null],
      ['maintenance_stale_refused', 'error', 503],
      // A repeated refusal spends the failures' detail budget.
      ['maintenance_stale_refused', 'error', 503],
      ['maintenance_stale_refused', null, null],
    ]);
    vi.advanceTimersByTime(60_000);
    diagnostics.flushIfDue();
    expect(log.mock.calls.at(-1)?.[0]).toMatchObject({
      kind: 'summary',
      counts: {
        'maintenance_stale:error': 1,
        'maintenance_stale_refused:error': 2,
        maintenance_stale_refused: 1,
      },
    });
  });

  it('lets the isolate reporter count front requests served from a stale maintenance state', () => {
    // Isolate reporters outlive each test; a later window keeps these lines apart.
    vi.setSystemTime(9_000_000);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    for (let i = 0; i < 3; i += 1) {
      reportProRoomFrontDiagnostic({ ...context, scope: 'front' }, 'maintenance_stale', {
        operation: 'maintenance_gate',
        reason: 'timeout',
      });
    }
    expect(log.mock.calls.map(([record]) => record)).toEqual([
      expect.objectContaining({
        kind: 'event',
        scope: 'front',
        roomCode: '098765',
        event: 'maintenance_stale',
        reason: 'timeout',
        operation: 'maintenance_gate',
        status: null,
      }),
    ]);
    vi.setSystemTime(9_060_000);
    reportProRoomFrontDiagnostic({ ...context, scope: 'front' }, 'maintenance_stale', {
      operation: 'maintenance_gate',
      reason: 'timeout',
    });
    expect(log.mock.calls[1]?.[0]).toMatchObject({
      kind: 'summary',
      scope: 'front',
      roomCode: null,
      counts: { 'maintenance_stale:timeout': 3 },
    });
  });

  it("gives the signaling edge's gate its own isolate reporter", () => {
    vi.setSystemTime(11_000_000);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    for (let i = 0; i < 2; i += 1) {
      reportProRoomFrontDiagnostic(
        { ...context, scope: 'signaling_edge' },
        'maintenance_unavailable',
        {
          operation: 'maintenance_gate',
          reason: 'timeout',
          status: 503,
        },
      );
    }
    // The room objects' own scope is never an isolate reporter.
    reportProRoomFrontDiagnostic({ ...context, scope: 'signaling' }, 'maintenance_unavailable');
    expect(log.mock.calls.map(([record]) => record)).toEqual([
      expect.objectContaining({
        kind: 'event',
        scope: 'signaling_edge',
        roomCode: '098765',
        event: 'maintenance_unavailable',
        reason: 'timeout',
        operation: 'maintenance_gate',
        status: 503,
      }),
      expect.objectContaining({ kind: 'event', scope: 'signaling_edge', reason: 'timeout' }),
    ]);
    vi.setSystemTime(11_060_000);
    reportProRoomFrontDiagnostic({ ...context, scope: 'signaling_edge' }, 'maintenance_stale', {
      operation: 'maintenance_gate',
      reason: 'error',
    });
    expect(log.mock.calls[2]?.[0]).toMatchObject({
      kind: 'summary',
      scope: 'signaling_edge',
      roomCode: null,
      roomGeneration: null,
      counts: { 'maintenance_unavailable:timeout': 2 },
    });
  });

  it('maps a fail-static maintenance read to the one diagnostic it leaves', () => {
    const open = { enabled: false };
    const closed = { enabled: true };
    expect(
      maintenanceGateDiagnostic({ state: closed, basis: 'unavailable', failure: 'timeout' }, 503),
    ).toEqual({
      event: 'maintenance_unavailable',
      detail: { operation: 'maintenance_gate', reason: 'timeout', status: 503 },
    });
    expect(
      maintenanceGateDiagnostic({ state: closed, basis: 'unavailable', failure: 'fenced' }),
    ).toEqual({
      event: 'maintenance_unavailable',
      detail: { operation: 'maintenance_gate', reason: 'fenced' },
    });
    expect(
      maintenanceGateDiagnostic({ state: open, basis: 'stale', failure: 'error' }, 503),
    ).toEqual({
      event: 'maintenance_stale',
      detail: { operation: 'maintenance_gate', reason: 'error' },
    });
    // A refusal that rests on an old maintenance state, because the newest
    // refresh failed, is told apart from the operator's maintenance.
    expect(
      maintenanceGateDiagnostic({ state: closed, basis: 'stale', failure: 'error' }, 503),
    ).toEqual({
      event: 'maintenance_stale_refused',
      detail: { operation: 'maintenance_gate', reason: 'error', status: 503 },
    });
    expect(
      maintenanceGateDiagnostic({ state: closed, basis: 'stale', failure: 'timeout' }),
    ).toEqual({
      event: 'maintenance_stale_refused',
      detail: { operation: 'maintenance_gate', reason: 'timeout' },
    });
    // Maintenance the newest read answered is the operator's intent and stays silent.
    expect(maintenanceGateDiagnostic({ state: closed, basis: 'known', failure: null })).toBeNull();
    expect(maintenanceGateDiagnostic({ state: open, basis: 'known', failure: null })).toBeNull();
  });
});
