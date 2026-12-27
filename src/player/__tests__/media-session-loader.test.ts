/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  initMediaSession: vi.fn(),
}));

vi.mock('../media-session.ts', () => ({ initMediaSession: mocks.initMediaSession }));

import { prepareMediaSession } from '../media-session-loader.ts';

describe('Media Session deferred loader', () => {
  it('shares one initialization between demo and room entry callers', async () => {
    const demo = prepareMediaSession();
    const room = prepareMediaSession();

    expect(room).toBe(demo);
    await expect(Promise.all([demo, room])).resolves.toEqual([undefined, undefined]);
    expect(mocks.initMediaSession).toHaveBeenCalledOnce();
  });
});

describe('Media Session loader after a failed load', () => {
  /** Fails the first `failures` loads, then gives the module. */
  async function failingLoader(failures: number) {
    vi.resetModules();
    const load = vi.fn(() => {
      if (load.mock.calls.length <= failures)
        throw new TypeError('Failed to fetch dynamically imported module');
      return { initMediaSession: mocks.initMediaSession };
    });
    vi.doMock('../media-session.ts', load);
    const loader = await import('../media-session-loader.ts');
    const ownership = await import('../ownership.ts');
    await expect(loader.prepareMediaSession()).resolves.toBeUndefined();
    expect(load).toHaveBeenCalledTimes(1);
    expect(mocks.initMediaSession).not.toHaveBeenCalled();
    return { load, ownership };
  }

  beforeEach(() => {
    mocks.initMediaSession.mockReset();
  });

  it.each([
    ['the next playback start', 'playing'],
    ['the next track of a playing room', 'track'],
    ['the return of the network', 'online'],
  ])('loads again at %s and initializes once', async (_name, trigger) => {
    const { load, ownership } = await failingLoader(1);
    const next = () => {
      if (trigger === 'playing') ownership.setPlaybackFilePlaying();
      else if (trigger === 'track')
        ownership.setPlaybackTrackMeta({ name: 'b.mp3', type: 'file' } as never);
      else window.dispatchEvent(new Event('online'));
    };
    next();
    await vi.waitFor(() => expect(mocks.initMediaSession).toHaveBeenCalledOnce());
    ownership.setPlaybackIdle();
    next();
    window.dispatchEvent(new Event('online'));
    await vi.dynamicImportSettled();
    expect(load).toHaveBeenCalledTimes(2);
    expect(mocks.initMediaSession).toHaveBeenCalledOnce();
  });

  it('keeps trying while the load fails, one load at a time', async () => {
    const { load } = await failingLoader(3);
    for (const loads of [2, 3, 4]) {
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('online'));
      await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(loads));
      await vi.dynamicImportSettled();
    }
    await vi.waitFor(() => expect(mocks.initMediaSession).toHaveBeenCalledOnce());
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('does not install its handlers twice when their installation failed', async () => {
    mocks.initMediaSession.mockImplementation(() => {
      throw new Error('unsupported action');
    });
    vi.resetModules();
    vi.doMock('../media-session.ts', () => ({ initMediaSession: mocks.initMediaSession }));
    const { prepareMediaSession: prepare } = await import('../media-session-loader.ts');
    await expect(prepare()).resolves.toBeUndefined();
    window.dispatchEvent(new Event('online'));
    await expect(prepare()).resolves.toBeUndefined();
    expect(mocks.initMediaSession).toHaveBeenCalledOnce();
  });
});
