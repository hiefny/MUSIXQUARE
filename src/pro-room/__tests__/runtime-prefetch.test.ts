import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  prefetchProRoomRuntime,
  reloadMissedProRoomRuntime,
  resetProRoomRuntimePrefetchForTests,
} from '../runtime-prefetch.ts';

describe('PRO runtime prefetch', () => {
  const arrayBuffer = vi.fn(async () => new ArrayBuffer(0));
  const fetchFile = vi.fn(async (_url: string, _init?: RequestInit) => ({
    ok: true,
    status: 200,
    arrayBuffer,
  }));

  beforeEach(() => {
    vi.clearAllMocks();
    resetProRoomRuntimePrefetchForTests();
    vi.stubGlobal('fetch', fetchFile);
    vi.stubGlobal('__MXQR_PRO_ROOM_RUNTIME_URLS__', ['/assets/bridge.js', '/assets/runtime.js']);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('downloads the files once for a whole PRO code and nothing for another one', async () => {
    for (const code of ['', '0', '00000', '123456']) prefetchProRoomRuntime(code);
    expect(fetchFile).not.toHaveBeenCalled();

    prefetchProRoomRuntime('000001');
    prefetchProRoomRuntime('000002');

    expect(fetchFile.mock.calls).toEqual([['/assets/bridge.js'], ['/assets/runtime.js']]);
    await vi.waitFor(() => expect(arrayBuffer).toHaveBeenCalledTimes(2));
  });

  it('keeps a failed download to itself and lets the next code try again', async () => {
    fetchFile.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    prefetchProRoomRuntime('000001');
    await vi.waitFor(() => {
      prefetchProRoomRuntime('000001');
      expect(fetchFile).toHaveBeenCalledTimes(4);
    });
  });

  it('asks past the cache for exactly the files that were missing', async () => {
    fetchFile.mockResolvedValueOnce({ ok: false, status: 404, arrayBuffer });
    prefetchProRoomRuntime('000001');
    await vi.waitFor(() => expect(arrayBuffer).toHaveBeenCalledTimes(2));
    fetchFile.mockClear();

    await reloadMissedProRoomRuntime();
    await reloadMissedProRoomRuntime();

    expect(fetchFile.mock.calls).toEqual([
      ['/assets/bridge.js', { cache: 'reload', signal: expect.any(AbortSignal) }],
    ]);
    expect(arrayBuffer).toHaveBeenCalledTimes(3);
  });

  it('waits for the answers when a scanned code starts in the same moment', async () => {
    let answer: (response: Awaited<ReturnType<typeof fetchFile>>) => void = () => {};
    fetchFile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    prefetchProRoomRuntime('000001');
    const start = reloadMissedProRoomRuntime();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchFile).toHaveBeenCalledTimes(2);

    answer({ ok: false, status: 404, arrayBuffer });
    await start;

    expect(fetchFile.mock.calls.slice(2)).toEqual([
      ['/assets/bridge.js', { cache: 'reload', signal: expect.any(AbortSignal) }],
    ]);
  });

  it('loads a missing file again while the answer for another one still hangs', async () => {
    fetchFile.mockResolvedValueOnce({ ok: false, status: 404, arrayBuffer });
    fetchFile.mockImplementationOnce(() => new Promise(() => {}));
    prefetchProRoomRuntime('000001');
    vi.useFakeTimers();
    try {
      const start = reloadMissedProRoomRuntime();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchFile.mock.calls.slice(2)).toEqual([
        ['/assets/bridge.js', { cache: 'reload', signal: expect.any(AbortSignal) }],
      ]);
      await vi.advanceTimersByTimeAsync(5_000);
      await start;
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['early answer', 'second download'] as const)(
    'lets Start go on after 5 seconds when the %s hangs',
    async (hanging) => {
      vi.useFakeTimers();
      try {
        const hangs = (_url: string, init?: RequestInit) =>
          new Promise<never>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
          });
        if (hanging === 'second download') {
          fetchFile.mockResolvedValueOnce({ ok: false, status: 404, arrayBuffer });
          fetchFile.mockResolvedValueOnce({ ok: true, status: 200, arrayBuffer });
        }
        fetchFile.mockImplementationOnce(hangs);
        prefetchProRoomRuntime('000001');
        const wentOn = vi.fn();
        const start = reloadMissedProRoomRuntime().then(wentOn);

        await vi.advanceTimersByTimeAsync(4_999);
        expect(wentOn).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await start;
        expect(wentOn).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('leaves the load of a file that is still missing to Start', async () => {
    fetchFile.mockResolvedValueOnce({ ok: false, status: 404, arrayBuffer });
    prefetchProRoomRuntime('000001');
    await vi.waitFor(() => expect(arrayBuffer).toHaveBeenCalledTimes(2));

    fetchFile.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(reloadMissedProRoomRuntime()).resolves.toBeUndefined();
  });

  it('loads nothing again when every file was there', async () => {
    prefetchProRoomRuntime('000001');
    await vi.waitFor(() => expect(arrayBuffer).toHaveBeenCalledTimes(2));
    fetchFile.mockClear();

    await reloadMissedProRoomRuntime();

    expect(fetchFile).not.toHaveBeenCalled();
  });

  it('does nothing in a page without built files', () => {
    vi.stubGlobal('__MXQR_PRO_ROOM_RUNTIME_URLS__', undefined);
    prefetchProRoomRuntime('000001');
    expect(fetchFile).not.toHaveBeenCalled();
  });
});
