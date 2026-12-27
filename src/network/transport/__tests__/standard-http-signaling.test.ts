/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../core/capability.ts', () => ({
  fetchWithCapability: vi.fn(),
}));

import { fetchWithCapability } from '../../../core/capability.ts';
import { StandardHttpSignalingSocket } from '../standard-http-signaling.ts';

const SESSION_TOKEN = `session.${'a'.repeat(48)}`;
const fetchWithCapabilityMock = vi.mocked(fetchWithCapability);

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function openResponse(): Response {
  return jsonResponse({ sessionToken: SESSION_TOKEN });
}

function sendResponse(ack: number): Response {
  return jsonResponse({ v: 1, ack });
}

function pollResponse(
  events: Array<{ sseq: number; data: string }> = [],
  terminal?: { code: number; reason: string },
): Response {
  return jsonResponse({ v: 1, events, ...(terminal ? { terminal } : {}) });
}

function closeResponse(): Response {
  return jsonResponse({ ok: true });
}

function abortablePendingFetch(init?: RequestInit): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal;
    const abort = () => reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}

async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('StandardHttpSignalingSocket', () => {
  beforeEach(() => {
    fetchWithCapabilityMock.mockReset();
    fetchWithCapabilityMock.mockImplementation(async () => openResponse());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens through capability and relays split send/poll lanes without exposing its bearer', async () => {
    let pollCalls = 0;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith('/send')) return Promise.resolve(sendResponse(1));
      if (url.endsWith('/poll')) {
        pollCalls += 1;
        if (pollCalls === 1) {
          return Promise.resolve(
            pollResponse([
              {
                sseq: 1,
                data: JSON.stringify({ type: 'peer-open', peerId: '123456', roomId: '123456' }),
              },
            ]),
          );
        }
        return abortablePendingFetch(init);
      }
      if (url.endsWith('/close')) return Promise.resolve(closeResponse());
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    const hostAuth = JSON.stringify({ type: 'host-auth', secret: 'host-secret' });
    const messages: string[] = [];
    socket.addEventListener('open', () => socket.send(hostAuth));
    socket.addEventListener('message', (event) => {
      messages.push((event as MessageEvent).data as string);
    });

    await vi.waitFor(() => expect(messages).toHaveLength(1));
    expect(fetchWithCapabilityMock).toHaveBeenCalledWith(
      '/api/standard-signaling/v1/bridge/open',
      'standard-signaling',
      expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
    );
    const openInit = fetchWithCapabilityMock.mock.calls[0]?.[2];
    expect(JSON.parse(String(openInit?.body))).toEqual({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });

    const sendCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/send'));
    expect(sendCall).toBeDefined();
    const [sendUrl, sendInit] = sendCall!;
    expect(String(sendUrl)).toBe('/api/standard-signaling/v1/bridge/send');
    expect(String(sendUrl)).not.toContain(SESSION_TOKEN);
    expect(new Headers(sendInit?.headers).get('Authorization')).toBe(`Bearer ${SESSION_TOKEN}`);
    expect(JSON.parse(String(sendInit?.body))).toEqual({ v: 1, cseq: 1, frame: hostAuth });

    const pollCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/poll'));
    expect(pollCall).toBeDefined();
    expect(JSON.parse(String(pollCall?.[1]?.body))).toEqual({
      v: 1,
      requestEpoch: 1,
      ack: 0,
      waitMs: 15_000,
    });
    expect(messages[0]).toContain('peer-open');
    socket.close();
  });

  it('keeps one idle poll while the independent uplink sends on its own cseq', async () => {
    const firstPoll = deferred<Response>();
    const polls: Array<{ body: Record<string, unknown>; signal: AbortSignal | null }> = [];
    const sends: Record<string, unknown>[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith('/poll')) {
        polls.push({
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
          signal: init?.signal ?? null,
        });
        if (polls.length === 1) return firstPoll.promise;
        return abortablePendingFetch(init);
      }
      if (url.endsWith('/send')) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        sends.push(body);
        return Promise.resolve(sendResponse(Number(body.cseq)));
      }
      if (url.endsWith('/close')) return Promise.resolve(closeResponse());
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'guest',
      peerId: 'guest-one',
    });

    await vi.waitFor(() => expect(polls).toHaveLength(1));
    const guestAuth = JSON.stringify({
      type: 'guest-auth',
      password: '',
      reconnectSecret: 'proof',
    });
    socket.send(guestAuth);

    await vi.waitFor(() => expect(sends).toHaveLength(1));
    expect(polls).toHaveLength(1);
    expect(polls[0]?.signal?.aborted).toBe(false);
    expect(polls[0]?.body).toMatchObject({ v: 1, requestEpoch: 1, ack: 0 });
    expect(sends[0]).toEqual({ v: 1, cseq: 1, frame: guestAuth });

    firstPoll.resolve(pollResponse());
    await vi.waitFor(() => expect(polls).toHaveLength(2));
    expect(polls[1]?.body).toMatchObject({ v: 1, requestEpoch: 2, ack: 0 });
    socket.close();
  });

  it('retries a failed outbound send once with the exact same cseq and body', async () => {
    const sendBodies: string[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith('/send')) {
        sendBodies.push(String(init?.body ?? ''));
        if (sendBodies.length === 1) return Promise.reject(new TypeError('route changed'));
        return Promise.resolve(sendResponse(1));
      }
      if (url.endsWith('/poll')) return abortablePendingFetch(init);
      if (url.endsWith('/close')) return Promise.resolve(closeResponse());
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ type: 'host-auth', secret: 'stable-proof' }));
    });

    await vi.waitFor(() => expect(sendBodies).toHaveLength(2));
    expect(sendBodies[0]).toBe(sendBodies[1]);
    expect(JSON.parse(sendBodies[0]!)).toMatchObject({ v: 1, cseq: 1 });
    socket.close();
  });

  it('waits before it repeats a failed outbound send', async () => {
    vi.useFakeTimers();
    let sends = 0;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith('/send')) {
        sends += 1;
        return Promise.resolve(sends === 1 ? jsonResponse({}, 502) : sendResponse(1));
      }
      if (url.endsWith('/close')) return Promise.resolve(closeResponse());
      return abortablePendingFetch(init);
    });
    vi.stubGlobal('fetch', fetchMock);
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    socket.addEventListener('open', () => socket.send('{"type":"host-auth"}'));

    await vi.advanceTimersByTimeAsync(499);
    expect(sends).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sends).toBe(2);
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.close();
  });

  it.each([
    { fault: 'a server error', first: () => Promise.resolve(jsonResponse({}, 502)) },
    { fault: 'no answer', first: () => Promise.reject(new TypeError('Failed to fetch')) },
  ])('opens on a second try after $fault', async ({ first }) => {
    vi.useFakeTimers();
    fetchWithCapabilityMock.mockImplementationOnce(first);
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation((_input, init) => abortablePendingFetch(init)),
    );
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'guest',
      peerId: 'guest-one',
    });
    const onError = vi.fn();
    socket.addEventListener('error', onError);

    await vi.advanceTimersByTimeAsync(499);
    expect(fetchWithCapabilityMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchWithCapabilityMock).toHaveBeenCalledTimes(2);
    expect(fetchWithCapabilityMock.mock.calls[1]![2]!.body).toBe(
      fetchWithCapabilityMock.mock.calls[0]![2]!.body,
    );
    expect(socket.readyState).toBe(WebSocket.OPEN);
    expect(onError).not.toHaveBeenCalled();
    socket.close();
  });

  it('gives both tries of an open one deadline', async () => {
    vi.useFakeTimers();
    fetchWithCapabilityMock
      .mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(() => resolve(jsonResponse({}, 502)), 5_000)),
      )
      .mockImplementationOnce((_input, _scope, init) => abortablePendingFetch(init));
    vi.stubGlobal('fetch', vi.fn<typeof fetch>());
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'guest',
      peerId: 'guest-one',
    });
    await vi.advanceTimersByTimeAsync(7_999);
    expect(fetchWithCapabilityMock).toHaveBeenCalledTimes(2);
    expect(socket.readyState).toBe(WebSocket.CONNECTING);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.readyState).toBe(WebSocket.CLOSED);
  });

  it.each([
    { status: 403, tries: 1 },
    { status: 429, tries: 1 },
    { status: 503, tries: 2 },
  ])('ends an open that keeps failing with $status after $tries try', async ({ status, tries }) => {
    vi.useFakeTimers();
    fetchWithCapabilityMock.mockImplementation(async () => jsonResponse({}, status));
    vi.stubGlobal('fetch', vi.fn<typeof fetch>());
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'guest',
      peerId: 'guest-one',
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetchWithCapabilityMock).toHaveBeenCalledTimes(tries);
    expect(socket.readyState).toBe(WebSocket.CLOSED);
    expect(socket.diagnostic).toEqual({ phase: 'open', status });
  });

  /** The bridge as the Workers run it: one request limit for both lanes of a session. */
  function serveRateLimitedBridge(roundTripMs: number) {
    const limit = Number(
      /const STANDARD_SIGNALING_BRIDGE_SESSION_REQUEST_LIMIT = (\d+);/u.exec(
        readFileSync(resolve(process.cwd(), 'cloudflare/app-worker.ts'), 'utf8'),
      )?.[1],
    );
    expect(limit).toBeGreaterThan(0);
    const bridge = {
      limit,
      received: [] as string[],
      requestTimes: [] as number[],
      refused: 0,
      roomEvents: [] as string[],
    };
    let released = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith('/close')) return closeResponse();
        const now = Date.now();
        await new Promise((resolve) => setTimeout(resolve, roundTripMs));
        init?.signal?.throwIfAborted();
        const windowStart = Math.floor(now / 60_000) * 60_000;
        if (bridge.requestTimes.filter((at) => at >= windowStart).length >= limit) {
          bridge.refused += 1;
          return new Response('{}', { status: 429, headers: { 'Retry-After': '60' } });
        }
        bridge.requestTimes.push(now);
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (url.endsWith('/send')) {
          const frames = (body.frames as string[] | undefined) ?? [String(body.frame)];
          expect(frames.length).toBeLessThanOrEqual(64);
          bridge.received.push(...frames);
          return sendResponse(Number(body.cseq));
        }
        const ack = Number(body.ack);
        const waitUntil = Date.now() + 15_000;
        while (bridge.roomEvents.length <= ack && Date.now() < waitUntil) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          init?.signal?.throwIfAborted();
        }
        released = Math.min(bridge.roomEvents.length, ack + 128);
        return pollResponse(
          bridge.roomEvents
            .slice(ack, released)
            .map((data, index) => ({ sseq: ack + index + 1, data })),
        );
      }),
    );
    return bridge;
  }

  it.each([
    { people: 20, overMs: 1_000 },
    { people: 100, overMs: 20_000 },
  ])('lets a host answer $people people who join within $overMs ms', async ({ people, overMs }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-15T00:00:00.000Z'));
    const bridge = serveRateLimitedBridge(150);
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    const closed = vi.fn();
    socket.addEventListener('close', closed);
    const answeredAt = new Map<string, number>();
    const offeredAt = new Map<string, number>();
    const sent: string[] = [];
    const send = (frame: string) => {
      sent.push(frame);
      socket.send(frame);
    };
    // Each newcomer: an offer and nine candidates in, an answer and nine out.
    socket.addEventListener('message', (event) => {
      const { type, from } = JSON.parse((event as MessageEvent).data as string) as {
        type: string;
        from: string;
      };
      if (type !== 'signal-offer') return;
      send(JSON.stringify({ type: 'signal-answer', to: from, sdp: 's'.repeat(1_200) }));
      for (let index = 0; index < 9; index += 1) {
        setTimeout(() => {
          send(JSON.stringify({ type: 'signal-candidate', to: from, index }));
        }, index * 40);
      }
    });
    const watch = setInterval(() => {
      for (const frame of bridge.received) {
        const { type, to } = JSON.parse(frame) as { type: string; to: string };
        if (type === 'signal-answer' && !answeredAt.has(to)) answeredAt.set(to, Date.now());
      }
    }, 50);
    await vi.advanceTimersByTimeAsync(0);
    for (let person = 0; person < people; person += 1) {
      const from = `guest-${person}`;
      setTimeout(
        () => {
          offeredAt.set(from, Date.now());
          bridge.roomEvents.push(JSON.stringify({ type: 'signal-offer', from }));
          for (let index = 0; index < 9; index += 1) {
            setTimeout(() => {
              bridge.roomEvents.push(JSON.stringify({ type: 'signal-candidate', from, index }));
            }, index * 40);
          }
        },
        (person * overMs) / people,
      );
    }

    await vi.advanceTimersByTimeAsync(overMs + 15_000);
    clearInterval(watch);
    expect(closed).not.toHaveBeenCalled();
    expect(bridge.refused).toBe(0);
    expect(bridge.received).toEqual(sent);
    expect(sent).toHaveLength(people * 10);
    expect(answeredAt.size).toBe(people);
    for (const [from, at] of answeredAt) {
      expect(at - offeredAt.get(from)!).toBeLessThan(5_000);
    }
    socket.close();
  });

  it('starts fewer requests in a minute than the App Worker allows one session', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-15T00:00:00.000Z'));
    const bridge = serveRateLimitedBridge(1);
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    let index = 0;
    const busy = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;
      socket.send(`frame-${(index += 1)}`);
      bridge.roomEvents.push(`event-${index}`);
    }, 50);
    await vi.advanceTimersByTimeAsync(180_000);
    clearInterval(busy);
    expect(bridge.refused).toBe(0);
    expect(socket.readyState).toBe(WebSocket.OPEN);
    const busiest = Math.max(
      ...bridge.requestTimes.map(
        (start) => bridge.requestTimes.filter((at) => at >= start && at < start + 60_000).length,
      ),
    );
    expect(busiest).toBeLessThan(bridge.limit);
    socket.close();
  });

  it.each(['send', 'poll'])('waits out a 429 of a %s and goes on', async (lane) => {
    vi.useFakeTimers();
    const requests: { lane: string; body: string; at: number }[] = [];
    let refusals = 1;
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation((input, init) => {
        const requestLane = String(input).split('/').at(-1)!;
        if (requestLane === 'close') return Promise.resolve(closeResponse());
        const body = String(init?.body);
        requests.push({ lane: requestLane, body, at: Date.now() });
        if (requestLane === lane && refusals > 0) {
          refusals -= 1;
          return Promise.resolve(
            new Response('{}', { status: 429, headers: { 'Retry-After': '7' } }),
          );
        }
        if (requestLane === 'send') {
          return Promise.resolve(sendResponse(Number(JSON.parse(body).cseq)));
        }
        return abortablePendingFetch(init);
      }),
    );
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    const onError = vi.fn();
    socket.addEventListener('error', onError);
    socket.addEventListener('open', () => socket.send('{"type":"host-auth"}'));

    await vi.advanceTimersByTimeAsync(7_100);
    const own = requests.filter((request) => request.lane === lane);
    expect(own).toHaveLength(2);
    expect(own[1]!.at - own[0]!.at).toBeGreaterThanOrEqual(7_000);
    if (lane === 'send') expect(own[1]!.body).toBe(own[0]!.body);
    expect(onError).not.toHaveBeenCalled();
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.close();
  });

  /** Refuses every request of one lane; the other lane is served. */
  function refuseLane(lane: string, retryAfterSeconds: number) {
    const refusedAt: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation((input, init) => {
        const requestLane = String(input).split('/').at(-1)!;
        if (requestLane === 'close') return Promise.resolve(closeResponse());
        if (requestLane === lane) {
          refusedAt.push(Date.now());
          return Promise.resolve(
            new Response('{}', {
              status: 429,
              headers: { 'Retry-After': String(retryAfterSeconds) },
            }),
          );
        }
        if (requestLane === 'send') {
          return Promise.resolve(sendResponse(Number(JSON.parse(String(init?.body)).cseq)));
        }
        return abortablePendingFetch(init);
      }),
    );
    return refusedAt;
  }

  it.each(['send', 'poll'])(
    'ends the connection at once when a 429 of a %s outlasts the bridge lease',
    async (lane) => {
      vi.useFakeTimers();
      const refusedAt = refuseLane(lane, 60);
      const socket = new StandardHttpSignalingSocket({
        roomId: '123456',
        role: 'host',
        peerId: '123456',
      });
      const closed = vi.fn();
      socket.addEventListener('close', closed);
      socket.addEventListener('open', () => socket.send('{"type":"host-auth"}'));

      await vi.advanceTimersByTimeAsync(100);
      expect(refusedAt).toHaveLength(1);
      expect(closed).toHaveBeenCalledOnce();
      expect(socket.readyState).toBe(WebSocket.CLOSED);
      expect(socket.diagnostic).toEqual({ phase: lane, status: 429 });
    },
  );

  it('counts 429 waits in a row together against the bridge lease', async () => {
    vi.useFakeTimers();
    const refusedAt = refuseLane('send', 15);
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    const startedAt = Date.now();
    let closedAt = 0;
    socket.addEventListener('close', () => {
      closedAt = Date.now();
    });
    socket.addEventListener('open', () => socket.send('{"type":"host-auth"}'));

    await vi.advanceTimersByTimeAsync(60_000);
    expect(refusedAt).toHaveLength(3);
    expect(closedAt - startedAt).toBeGreaterThanOrEqual(30_000);
    expect(closedAt - startedAt).toBeLessThan(31_000);
  });

  it('counts a 429 wait from the last request that the bridge accepted', async () => {
    vi.useFakeTimers();
    const sends: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation((input, init) => {
        const url = String(input);
        if (url.endsWith('/close')) return Promise.resolve(closeResponse());
        if (url.endsWith('/poll')) {
          return new Promise((resolve) => setTimeout(() => resolve(pollResponse()), 15_000));
        }
        sends.push(Date.now());
        return Promise.resolve(
          sends.length === 1
            ? new Response('{}', { status: 429, headers: { 'Retry-After': '20' } })
            : sendResponse(Number(JSON.parse(String(init?.body)).cseq)),
        );
      }),
    );
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    // Long after the open, only the polls have kept the lease alive.
    await vi.advanceTimersByTimeAsync(92_000);
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.send('{"type":"signal-answer"}');
    await vi.advanceTimersByTimeAsync(20_100);
    expect(sends).toHaveLength(2);
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.close();
  });

  it('knows the bridge lease of the signaling Worker', () => {
    const lease = (file: string, name: string) =>
      new RegExp(`const ${name} = ([\\d_]+);`, 'u').exec(
        readFileSync(resolve(process.cwd(), file), 'utf8'),
      )?.[1];
    const server = lease('cloudflare/signaling-worker.ts', 'STANDARD_HTTP_BRIDGE_LEASE_MS');
    expect(server).toBeDefined();
    expect(lease('src/network/transport/standard-http-signaling.ts', 'BRIDGE_LEASE_MS')).toBe(
      server,
    );
  });

  it('ends a connection that the server keeps refusing with 429', async () => {
    vi.useFakeTimers();
    let sends = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation((input, init) => {
        const url = String(input);
        if (url.endsWith('/send')) {
          sends += 1;
          return Promise.resolve(jsonResponse({}, 429));
        }
        if (url.endsWith('/close')) return Promise.resolve(closeResponse());
        return abortablePendingFetch(init);
      }),
    );
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    socket.addEventListener('open', () => socket.send('{"type":"host-auth"}'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sends).toBe(4);
    expect(socket.readyState).toBe(WebSocket.CLOSED);
    expect(socket.diagnostic).toEqual({ phase: 'send', status: 429 });
  });

  it('sends frames that wait for the uplink together, and a large one alone', async () => {
    const firstSend = deferred<Response>();
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation((input, init) => {
        const url = String(input);
        if (url.endsWith('/send')) {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          bodies.push(body);
          return bodies.length === 1
            ? firstSend.promise
            : Promise.resolve(sendResponse(Number(body.cseq)));
        }
        if (url.endsWith('/close')) return Promise.resolve(closeResponse());
        return abortablePendingFetch(init);
      }),
    );
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    socket.addEventListener('open', () => socket.send('auth'));
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    const large = 'l'.repeat(63 * 1024);
    const frames = ['a', 'b', large, 'c', ...Array.from({ length: 70 }, (_, index) => `n${index}`)];
    for (const frame of frames) socket.send(frame);
    firstSend.resolve(sendResponse(1));

    await vi.waitFor(() =>
      expect(bodies.flatMap((body) => body.frames ?? body.frame)).toHaveLength(75),
    );
    expect(bodies[0]).toEqual({ v: 1, cseq: 1, frame: 'auth' });
    expect(bodies.slice(1).flatMap((body) => body.frames ?? body.frame)).toEqual(frames);
    expect(bodies.map((body) => body.cseq)).toEqual(bodies.map((_, index) => index + 1));
    for (const body of bodies) {
      expect(((body.frames as string[] | undefined) ?? ['one']).length).toBeLessThanOrEqual(64);
      expect(JSON.stringify(body).length).toBeLessThan(65 * 1024);
    }
    socket.close();
  });

  it('bounds its RAM queue and measures frame limits in UTF-8 bytes', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith('/send') || url.endsWith('/poll')) return abortablePendingFetch(init);
      if (url.endsWith('/close')) return Promise.resolve(closeResponse());
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    await new Promise<void>((resolve) =>
      socket.addEventListener('open', () => resolve(), { once: true }),
    );

    expect(() => socket.send('가'.repeat(22_000))).toThrowError(DOMException);
    const sensitiveFrame = JSON.stringify({
      type: 'host-auth',
      secret: 'host-secret',
      password: 'room-password',
      reconnectSecret: 'reconnect-proof',
    });
    socket.send(sensitiveFrame);
    for (let index = 1; index < 2_048; index += 1) socket.send(`frame-${index}`);
    expect(() => socket.send('overflow')).toThrowError(DOMException);
    const serializedSocket = JSON.stringify(socket);
    expect(serializedSocket).not.toContain(SESSION_TOKEN);
    expect(serializedSocket).not.toContain('host-secret');
    expect(serializedSocket).not.toContain('room-password');
    expect(serializedSocket).not.toContain('reconnect-proof');
    expect(serializedSocket).not.toContain('123456');
    socket.close();
  });

  it('enforces the total pending-frame byte budget independently of frame count', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith('/send') || url.endsWith('/poll')) return abortablePendingFetch(init);
      if (url.endsWith('/close')) return Promise.resolve(closeResponse());
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    await new Promise<void>((resolve) =>
      socket.addEventListener('open', () => resolve(), { once: true }),
    );
    for (let index = 0; index < 17; index += 1) socket.send('a'.repeat(60 * 1024));
    expect(() => socket.send('b'.repeat(5 * 1024))).toThrowError(DOMException);
    socket.close();
  });

  it('deduplicates replayed poll events and fails closed on a server sequence gap', async () => {
    let pollCalls = 0;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith('/poll')) {
        pollCalls += 1;
        if (pollCalls === 1) {
          return Promise.resolve(
            pollResponse([
              { sseq: 1, data: JSON.stringify({ type: 'first' }) },
              { sseq: 1, data: JSON.stringify({ type: 'duplicate' }) },
              { sseq: 2, data: JSON.stringify({ type: 'second' }) },
            ]),
          );
        }
        return Promise.resolve(pollResponse([{ sseq: 4, data: JSON.stringify({ type: 'gap' }) }]));
      }
      if (url.endsWith('/close')) return Promise.resolve(closeResponse());
      return abortablePendingFetch(init);
    });
    vi.stubGlobal('fetch', fetchMock);
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'guest',
      peerId: 'guest-one',
    });
    const messages: string[] = [];
    const errors: Event[] = [];
    socket.addEventListener('message', (event) => {
      messages.push((event as MessageEvent).data as string);
    });
    socket.addEventListener('error', (event) => errors.push(event));

    await vi.waitFor(() => expect(socket.readyState).toBe(WebSocket.CLOSED));
    expect(messages).toEqual([
      JSON.stringify({ type: 'first' }),
      JSON.stringify({ type: 'second' }),
    ]);
    expect(errors).toHaveLength(1);
    expect(socket.diagnostic).toEqual({ phase: 'poll', status: 200 });
  });

  it.each([
    { code: 1008, reason: 'ROOM_FULL' },
    { code: 1012, reason: 'ROOM_EXPIRED' },
  ])(
    'delivers poll messages before exact terminal metadata $code/$reason',
    async ({ code, reason }) => {
      const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
        const url = String(input);
        if (url.endsWith('/poll')) {
          return Promise.resolve(
            pollResponse(
              [{ sseq: 1, data: JSON.stringify({ type: 'error', errorType: 'room-full' }) }],
              { code, reason },
            ),
          );
        }
        if (url.endsWith('/close')) return Promise.resolve(closeResponse());
        return abortablePendingFetch(init);
      });
      vi.stubGlobal('fetch', fetchMock);
      const socket = new StandardHttpSignalingSocket({
        roomId: '123456',
        role: 'guest',
        peerId: 'guest-one',
      });
      const order: string[] = [];
      socket.addEventListener('message', () => order.push('message'));
      socket.addEventListener('close', (event) => {
        order.push(`close:${(event as CloseEvent).code}:${(event as CloseEvent).reason}`);
      });

      await vi.waitFor(() => expect(order).toHaveLength(2));
      expect(order).toEqual(['message', `close:${code}:${reason}`]);
    },
  );

  // Offline room guidance reads this shape: an open that got no HTTP answer
  // reports status null, and only then may setup name the network.
  it('reports an open with no HTTP answer as an error event with status null and the fetch error as cause', async () => {
    const fetchError = new TypeError('Failed to fetch');
    fetchWithCapabilityMock.mockRejectedValue(fetchError);
    vi.stubGlobal('fetch', vi.fn<typeof fetch>());
    const socket = new StandardHttpSignalingSocket({
      roomId: '482913',
      role: 'guest',
      peerId: 'guest-one',
    });
    const order: string[] = [];
    const errors: Event[] = [];
    socket.addEventListener('error', (event) => {
      order.push('error');
      errors.push(event);
    });
    socket.addEventListener('close', (event) => {
      order.push(`close:${(event as CloseEvent).code}`);
    });

    await vi.waitFor(() => expect(socket.readyState).toBe(WebSocket.CLOSED));
    expect(order).toEqual(['error', 'close:1006']);
    expect(errors[0]).toMatchObject({ phase: 'open', status: null });
    expect((errors[0] as Event & { cause?: unknown }).cause).toBe(fetchError);
    expect(socket.diagnostic).toEqual({ phase: 'open', status: null });
  });

  it.each([
    // Maintenance is an answer. Any other 503 can pass, so the open is tried once more.
    [{ error: 'SERVICE_MAINTENANCE', maintenance: true }, 'SERVICE_MAINTENANCE', 1],
    [{ error: 'SERVICE_MAINTENANCE_STATUS_UNAVAILABLE' }, 'HTTP_SIGNALING_OPEN_503', 2],
    [{ error: 'TEST_BRIDGE_UNAVAILABLE' }, 'HTTP_SIGNALING_OPEN_503', 2],
  ])('keeps why an open was refused with 503: %o', async (body, cause, tries) => {
    vi.useFakeTimers();
    fetchWithCapabilityMock.mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    vi.stubGlobal('fetch', vi.fn<typeof fetch>());
    const socket = new StandardHttpSignalingSocket({
      roomId: '482913',
      role: 'guest',
      peerId: 'guest-one',
    });
    const errors: Event[] = [];
    socket.addEventListener('error', (event) => errors.push(event));

    await vi.advanceTimersByTimeAsync(5_000);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ phase: 'open', status: 503, cause: { message: cause } });
    expect(fetchWithCapabilityMock).toHaveBeenCalledTimes(tries);
  });

  it('rejects non-canonical bridge responses', async () => {
    fetchWithCapabilityMock.mockResolvedValueOnce(
      jsonResponse({ sessionToken: SESSION_TOKEN, expiresAt: Date.now() + 60_000 }),
    );
    vi.stubGlobal('fetch', vi.fn<typeof fetch>());
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    const errors: Event[] = [];
    socket.addEventListener('error', (event) => errors.push(event));

    await vi.waitFor(() => expect(socket.readyState).toBe(WebSocket.CLOSED));
    expect(errors).toHaveLength(1);
    expect(socket.diagnostic).toEqual({ phase: 'open', status: 200 });
  });

  it('aborts provisional work and never stores the bearer outside memory', async () => {
    const pendingOpen = deferred<Response>();
    fetchWithCapabilityMock.mockReturnValueOnce(pendingOpen.promise);
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const socket = new StandardHttpSignalingSocket({
      roomId: '123456',
      role: 'host',
      peerId: '123456',
    });
    const onOpen = vi.fn();
    socket.addEventListener('open', onOpen);

    await flushAsync();
    socket.close();
    pendingOpen.resolve(openResponse());
    await flushAsync();

    expect(onOpen).not.toHaveBeenCalled();
    expect(socket.readyState).toBe(WebSocket.CLOSED);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.stringify(socket)).not.toContain(SESSION_TOKEN);
  });
});
