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

    expect(fetchFile.mock.calls).toEqual([['/assets/bridge.js', { cache: 'reload' }]]);
    expect(arrayBuffer).toHaveBeenCalledTimes(3);
  });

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
