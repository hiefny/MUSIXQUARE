import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { main } from '../../../scripts/live-pro-media-cors-smoke.mts';

function preflight(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers });
}

function allowed(origin = 'https://musixquare.com'): Response {
  return preflight(204, {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, HEAD',
    'Access-Control-Allow-Headers': 'range',
  });
}

function connectionReset(): TypeError {
  return new TypeError('fetch failed', {
    cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }),
  });
}

describe('live PRO media CORS smoke', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ['a reset connection', () => Promise.reject(connectionReset())],
    ['a request timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
    ['one server error', () => Promise.resolve(preflight(503))],
    ['a policy that has not propagated', () => Promise.resolve(preflight(403))],
  ])('asks again after %s', async (_case, firstAnswer) => {
    fetchMock.mockImplementationOnce(firstAnswer).mockResolvedValueOnce(allowed());

    const smoke = main();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await smoke;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['request failed: ECONNRESET', () => Promise.reject(connectionReset())],
    ['HTTP 503', () => Promise.resolve(preflight(503))],
  ])(
    'stops at the end of the propagation window with the last reason: %s',
    async (reason, answer) => {
      fetchMock.mockImplementation(answer);

      const smoke = expect(main()).rejects.toThrow(`PRO media R2 CORS preflight ${reason}`);
      await vi.advanceTimersByTimeAsync(44_999);
      const beforeTheEnd = fetchMock.mock.calls.length;
      await vi.advanceTimersByTimeAsync(1);
      await smoke;
      expect(fetchMock).toHaveBeenCalledTimes(beforeTheEnd + 1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchMock).toHaveBeenCalledTimes(beforeTheEnd + 1);
    },
  );

  it.each([
    ['a wrong allowed origin', () => allowed('https://example.test'), 'wrong allowed origin'],
    ['a status no wait can repair', () => preflight(404), 'HTTP 404'],
  ])('fails at once on %s', async (_case, answer, message) => {
    fetchMock.mockResolvedValueOnce(answer());

    await expect(main()).rejects.toThrow(message);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
