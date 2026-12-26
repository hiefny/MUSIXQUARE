/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { setLanguageMode } from '../../i18n/index.ts';
import { bus } from '../../core/events.ts';
import { getState, setState } from '../../core/state.ts';
import * as peerState from '../../network/peer-state.ts';
import {
  cancelSubTitleFetch,
  clearPreviewDebounce,
  clearYouTubeInputState,
  extractYouTubeVideoId,
  extractYouTubePlaylistId,
  fetchYouTubePreview,
  fetchYouTubeSearchResults,
  fetchPlaylistSubTitles,
  getPrefetchedYouTubePlaylistManifest,
  getSelectedYouTubeSearchResult,
  getYouTubeInputIntent,
  isPreviewedYouTubePlaylistRefused,
  isYouTubeLiveUrl,
  resolveYouTubePlaylistManifest,
  searchYouTubeFromInput,
} from '../search.ts';
import { fetchOEmbedTitle, fetchWithTimeout } from '../oembed.ts';
import { getYouTubeSourceUrl, YouTubePlaylistRefusedError } from '../playlist-source.ts';
import {
  hasServerAnsweredTitles,
  isTitleRefused,
  resetYouTubeModuleState,
  updateSubItemIds,
} from '../_state.ts';
import { OEMBED_INITIAL_BATCH_SIZE, OEMBED_MAX_RATE_REFUSALS } from '../constants.ts';
import type { DataConnection } from '../../types/index.ts';

/** search.ts's guest quiet window (module-private OEMBED_GUEST_QUIET_MS). */
const GUEST_QUIET_MS = 15_000;

const animationFrames = new Map<number, FrameRequestCallback>();
let nextAnimationFrameId = 0;

function installAnimationFrameQueue(): void {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = ++nextAnimationFrameId;
    animationFrames.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => animationFrames.delete(id));
}

function flushAnimationFrame(): void {
  const callbacks = [...animationFrames.values()];
  animationFrames.clear();
  for (const callback of callbacks) callback(16);
}

function useSearchFakeTimers(): void {
  vi.useFakeTimers();
  // Keep render frames owned by this fixture when a test replaces the clock.
  installAnimationFrameQueue();
}

beforeEach(() => {
  expect(animationFrames.size).toBe(0);
  installAnimationFrameQueue();
});

afterEach(() => {
  try {
    clearPreviewDebounce();
    clearYouTubeInputState();
    // Cleanup also schedules a frame. Deliver it before restoring timers so the
    // module's coalescing flag never outlives a discarded fake RAF callback.
    flushAnimationFrame();
    expect(animationFrames.size).toBe(0);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

describe('YouTube playlist title batch completion', () => {
  const playlistId = 'PLauditTitleBatch';
  const ids = Array.from(
    { length: OEMBED_INITIAL_BATCH_SIZE + 2 },
    (_, index) => `video${index.toString().padStart(6, '0')}`,
  );
  const partialIndex = OEMBED_INITIAL_BATCH_SIZE;
  const lastIndex = ids.length - 1;

  afterEach(() => {
    cancelSubTitleFetch();
    setState('youtube.subItemsMap', {});
    setState('network.connectedPeers', []);
    vi.restoreAllMocks();
  });

  function prepareTitleFetch(
    responseForIndex: (index: number) => Response | Promise<Response> = (index) =>
      Response.json({ title: `Title ${index}` }),
  ) {
    useSearchFakeTimers();
    setState('network.hostConn', null);
    setState('youtube.currentSubIndex', 0);
    setState('youtube.subItemsMap', { [playlistId]: { ids: [...ids], titles: [] } });
    const broadcast = vi.spyOn(peerState, 'broadcast').mockImplementation(() => undefined);
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const target = new URL(new URL(String(input)).searchParams.get('url')!);
      return await responseForIndex(ids.indexOf(target.searchParams.get('v')!));
    });
    vi.stubGlobal('fetch', fetch);
    return { broadcast, fetch };
  }

  it.each(['success', 'unavailable', 'empty-title', 'failure', 'already-known'] as const)(
    'flushes successful partial results when the final item is %s',
    async (ending) => {
      const { broadcast, fetch } = prepareTitleFetch((index) => {
        if (ending === 'already-known' && index === partialIndex) {
          const titles: string[] = [];
          titles[lastIndex] = 'Known final title';
          setState('youtube.subItemsMap', { [playlistId]: { ids: [...ids], titles } });
        }
        if (index === lastIndex) {
          if (ending === 'unavailable') return new Response('', { status: 404 });
          if (ending === 'empty-title') return Response.json({ title: '' });
          if (ending === 'failure') throw new Error('oEmbed unavailable');
        }
        return Response.json({ title: `Title ${index}` });
      });
      const pending = fetchPlaylistSubTitles(playlistId, ids);
      await vi.runAllTimersAsync();
      await pending;

      expect(getState('youtube.subItemsMap')[playlistId]?.titles[partialIndex]).toBe(
        `Title ${partialIndex}`,
      );
      expect(broadcast).toHaveBeenCalledWith({
        type: 'youtube-sub-title-update',
        playlistId,
        updates: expect.arrayContaining([
          { index: partialIndex, title: `Title ${partialIndex}` },
        ]) as unknown,
      });
      expect(fetch).toHaveBeenCalledTimes(ids.length - (ending === 'already-known' ? 1 : 0));
    },
  );

  it.each(['cancelled', 'replaced', 'removed'] as const)(
    'does not flush buffered titles after their owner is %s',
    async (ending) => {
      const { broadcast } = prepareTitleFetch((index) => {
        if (index === lastIndex) {
          if (ending === 'cancelled') cancelSubTitleFetch();
          else if (ending === 'removed') setState('youtube.subItemsMap', {});
          else {
            setState('youtube.subItemsMap', {
              [playlistId]: { ids: ids.map(() => 'replacement'), titles: [] },
            });
          }
          return new Response('', { status: 404 });
        }
        return Response.json({ title: `Title ${index}` });
      });
      const pending = fetchPlaylistSubTitles(playlistId, ids);
      await vi.runAllTimersAsync();
      await pending;

      expect(getState('youtube.subItemsMap')[playlistId]?.titles[partialIndex]).toBeUndefined();
      expect(JSON.stringify(broadcast.mock.calls)).not.toContain(`"index":${partialIndex},`);
    },
  );

  it('does not overwrite existing host-provided titles when host title arrives while guest oEmbed is in flight', async () => {
    let resolveIndex0!: (res: Response) => void;
    const index0Promise = new Promise<Response>((resolve) => {
      resolveIndex0 = resolve;
    });

    const { broadcast } = prepareTitleFetch((index) => {
      if (index === 0) return index0Promise;
      return Response.json({ title: `Guest Title ${index}` });
    });
    setState('network.hostConn', { open: true } as never);

    // Initial state has NO title for index 0, so index 0 is included in pendingIndices
    const pending = fetchPlaylistSubTitles(playlistId, ids);
    // A guest first waits out a quiet window with no host titles.
    await vi.advanceTimersByTimeAsync(GUEST_QUIET_MS);

    // Host title arrives while index 0 oEmbed fetch is pending in flight
    const subItemsMap = getState('youtube.subItemsMap');
    subItemsMap[playlistId].titles[0] = 'Host Canonical Title 0';

    // Now guest oEmbed response for index 0 resolves
    resolveIndex0(Response.json({ title: 'Guest Title 0' }));

    await vi.runAllTimersAsync();
    await pending;

    // Host title was preserved and NOT overwritten by guest oEmbed
    expect(getState('youtube.subItemsMap')[playlistId]?.titles[0]).toBe('Host Canonical Title 0');
    // Missing title was populated
    expect(getState('youtube.subItemsMap')[playlistId]?.titles[1]).toBe('Guest Title 1');
    // Guest did not broadcast sub-title update
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('lets a guest wait while host titles keep arriving, then fetch only the missing ones', async () => {
    const { fetch } = prepareTitleFetch((index) =>
      Response.json({ title: `Guest Title ${index}` }),
    );
    setState('network.hostConn', { open: true } as never);
    const hostTitles = (count: number) =>
      ids.map((_, index) => (index < count ? `Host Title ${index}` : ''));
    const publishHostTitles = (count: number) =>
      setState('youtube.subItemsMap', {
        [playlistId]: { ids: [...ids], titles: hostTitles(count) },
      });

    const pending = fetchPlaylistSubTitles(playlistId, ids);
    // The host's flushes keep landing inside each quiet window.
    for (const count of [1, 6, OEMBED_INITIAL_BATCH_SIZE]) {
      await vi.advanceTimersByTimeAsync(GUEST_QUIET_MS - 1_000);
      publishHostTitles(count);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(fetch).not.toHaveBeenCalled();
    }

    // Once a whole window passes without one, only the gaps are fetched.
    await vi.runAllTimersAsync();
    await pending;
    expect(
      fetch.mock.calls.map(([input]) =>
        new URL(new URL(String(input)).searchParams.get('url')!).searchParams.get('v'),
      ),
    ).toEqual(ids.slice(OEMBED_INITIAL_BATCH_SIZE));
    expect(getState('youtube.subItemsMap')[playlistId]?.titles).toEqual([
      ...hostTitles(OEMBED_INITIAL_BATCH_SIZE).slice(0, OEMBED_INITIAL_BATCH_SIZE),
      ...ids.slice(OEMBED_INITIAL_BATCH_SIZE).map((_, offset) => {
        return `Guest Title ${OEMBED_INITIAL_BATCH_SIZE + offset}`;
      }),
    ]);
  });

  it('pauses a hidden crawl until the page is visible again', async () => {
    const { fetch } = prepareTitleFetch();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);

    const pending = fetchPlaylistSubTitles(playlistId, ids);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).not.toHaveBeenCalled();

    hidden.mockReturnValue(false);
    await vi.runAllTimersAsync();
    await pending;
    expect(fetch).toHaveBeenCalledTimes(ids.length);
  });

  it('keeps a hidden host crawling for its connected guests, and pauses once they leave', async () => {
    const { fetch } = prepareTitleFetch();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    setState('network.connectedPeers', [{ id: 'guest-a', status: 'connected' } as never]);

    const pending = fetchPlaylistSubTitles(playlistId, ids);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);

    setState('network.connectedPeers', []);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch.mock.calls.length).toBeLessThan(ids.length);
    const fetchedWhileAlone = fetch.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(fetchedWhileAlone);

    setState('network.connectedPeers', [{ id: 'guest-b', status: 'connected' } as never]);
    await vi.runAllTimersAsync();
    await pending;
    expect(fetch).toHaveBeenCalledTimes(ids.length);
  });
});

describe('YouTube playlist titles of several lists', () => {
  const makeList = (letter: string, length: number) =>
    Array.from({ length }, (_, index) => `${letter}${index.toString().padStart(10, '0')}`);
  const LONG = 'PL_TITLES_LONG';
  const NEXT = 'PL_TITLES_NEXT';
  const longIds = makeList('L', 24);
  const nextIds = makeList('N', 3);
  const missing = (key: string) => {
    const entry = getState('youtube.subItemsMap')[key]!;
    return entry.ids.filter((_, index) => !entry.titles[index]).length;
  };
  const asked = (fetch: ReturnType<typeof vi.fn>) =>
    fetch.mock.calls
      .map(([input]) => new URL(String(input), 'https://musixquare.com'))
      .filter((url) => url.pathname === '/oembed');

  /** Starts a fetch that the test steers with the clock. */
  function start(...args: Parameters<typeof fetchPlaylistSubTitles>): void {
    fetchPlaylistSubTitles(...args).catch((error: unknown) => {
      throw error;
    });
  }

  function prepare(respond: (url: URL) => Response): ReturnType<typeof vi.fn> {
    useSearchFakeTimers();
    setState('network.hostConn', null);
    setState('youtube.currentSubIndex', 0);
    setState('youtube.subItemsMap', {
      [LONG]: { ids: longIds, titles: [] },
      [NEXT]: { ids: nextIds, titles: [] },
    });
    vi.spyOn(peerState, 'broadcast').mockImplementation(() => undefined);
    const fetch = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('/api/security-config')
        ? Response.json({ capabilityRequired: false })
        : respond(new URL(String(input), 'https://musixquare.com')),
    );
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }

  afterEach(() => {
    cancelSubTitleFetch();
    setState('youtube.subItemsMap', {});
    setState('playlist.items', []);
    resetYouTubeModuleState();
    vi.restoreAllMocks();
  });

  it('goes on with an interrupted list once the newer one has its titles', async () => {
    prepare(() => Response.json({ title: 'Title' }));
    start(LONG, longIds);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(missing(LONG)).toBeGreaterThan(0);

    start(NEXT, nextIds);
    await vi.runAllTimersAsync();
    expect(missing(NEXT)).toBe(0);
    expect(missing(LONG)).toBe(0);
  });

  it('is not interrupted by a list that came with all its titles', async () => {
    const fetch = prepare(() => Response.json({ title: 'Title' }));
    setState('youtube.subItemsMap', {
      [LONG]: { ids: longIds, titles: [] },
      [NEXT]: { ids: nextIds, titles: ['One', 'Two', 'Three'] },
    });
    start(LONG, longIds);
    await vi.advanceTimersByTimeAsync(1_000);
    await fetchPlaylistSubTitles(NEXT, nextIds);
    await vi.runAllTimersAsync();
    expect(missing(LONG)).toBe(0);
    expect(asked(fetch)).toHaveLength(longIds.length);
  });

  it('drops the waiting lists too when the room is left', async () => {
    const fetch = prepare(() => Response.json({ title: 'Title' }));
    start(LONG, longIds);
    await vi.advanceTimersByTimeAsync(1_000);
    start(NEXT, nextIds);
    cancelSubTitleFetch();
    const before = fetch.mock.calls.length;
    await vi.runAllTimersAsync();
    expect(fetch.mock.calls.length).toBe(before);
  });

  it('keeps its pace after a refused title and asks for all the others', async () => {
    const fetch = prepare(() => new Response('', { status: 401 }));
    start(LONG, longIds);
    await vi.advanceTimersByTimeAsync(300);
    expect(asked(fetch).length).toBeLessThanOrEqual(2);
    await vi.runAllTimersAsync();
    expect(asked(fetch)).toHaveLength(longIds.length);
  });

  it('stops once YouTube keeps answering that there are too many requests', async () => {
    const fetch = prepare(() => new Response('', { status: 429 }));
    start(NEXT, nextIds);
    start(LONG, longIds);
    await vi.runAllTimersAsync();
    // One request had left for the interrupted list.
    expect(asked(fetch)).toHaveLength(OEMBED_MAX_RATE_REFUSALS + 1);
  });

  it('fills an opened PRO list from one server answer and asks YouTube only for the rest', async () => {
    const queueItemId = '10000000-0000-4000-8000-0000000000aa';
    const fetch = prepare((url) =>
      url.pathname === '/oembed'
        ? Response.json({ title: 'From YouTube' })
        : Response.json({
            playlistId: LONG,
            videoId: longIds[0],
            videoIds: longIds.slice(0, -1),
            title: 'Title 0',
            titles: longIds.slice(0, -1).map((_, index) => `Title ${index}`),
          }),
    );
    setState('playlist.items', [
      {
        queueItemId,
        type: 'youtube',
        name: 'Saved list',
        videoId: longIds[0],
        playlistId: LONG,
        youtubeVideoIds: longIds,
      },
    ]);
    const key = `pro-queue:${queueItemId}`;
    setState('youtube.subItemsMap', { [key]: { ids: longIds, titles: [] } });

    start(LONG, longIds, { queueItemId, askServer: true });
    await vi.runAllTimersAsync();
    expect(getState('youtube.subItemsMap')[key]?.titles).toEqual([
      ...longIds.slice(0, -1).map((_, index) => `Title ${index}`),
      'From YouTube',
    ]);
    expect(asked(fetch)).toHaveLength(1);
  });

  it.each([
    ['the server is still answering', false],
    ['the list waits behind another one', true],
  ])('still asks the server for an opened PRO list played while %s', async (_, waits) => {
    const queueItemId = '10000000-0000-4000-8000-0000000000ab';
    prepare((url) =>
      url.pathname === '/oembed'
        ? Response.json({ title: 'From YouTube' })
        : Response.json({
            playlistId: LONG,
            videoId: longIds[0],
            videoIds: longIds,
            title: 'Title 0',
            titles: longIds.map((_id, index) => `Title ${index}`),
          }),
    );
    setState('playlist.items', [
      {
        queueItemId,
        type: 'youtube',
        name: 'Saved list',
        videoId: longIds[0],
        playlistId: LONG,
        youtubeVideoIds: longIds,
      },
    ]);
    const key = `pro-queue:${queueItemId}`;
    setState('youtube.subItemsMap', {
      [key]: { ids: longIds, titles: [] },
      [NEXT]: { ids: nextIds, titles: [] },
    });

    start(LONG, longIds, { queueItemId, askServer: true });
    if (waits) start(NEXT, nextIds);
    start(LONG, longIds, { queueItemId });
    await vi.runAllTimersAsync();
    expect(getState('youtube.subItemsMap')[key]?.titles).toEqual(
      longIds.map((_id, index) => `Title ${index}`),
    );
  });

  it.each([400, 401, 403, 404])(
    'remembers a title that YouTube refuses with %i',
    async (status) => {
      prepare((url) =>
        url.searchParams.get('url')?.includes(nextIds[1]!)
          ? new Response('', { status })
          : Response.json({ title: 'Title' }),
      );
      start(NEXT, nextIds);
      await vi.runAllTimersAsync();
      expect(nextIds.map((id) => isTitleRefused(id))).toEqual([false, true, false]);
    },
  );

  it.each(['too many requests', 'a server error', 'no connection'])(
    'takes %s for no refusal and asks again the next time',
    async (failure) => {
      let failing = true;
      prepare(() => {
        if (!failing) return Response.json({ title: 'Title' });
        if (failure === 'no connection') throw new TypeError('Failed to fetch');
        return new Response('', { status: failure === 'a server error' ? 503 : 429 });
      });
      start(NEXT, nextIds);
      await vi.runAllTimersAsync();
      expect(nextIds.some((id) => isTitleRefused(id))).toBe(false);
      failing = false;
      start(NEXT, nextIds);
      await vi.runAllTimersAsync();
      expect(missing(NEXT)).toBe(0);
    },
  );

  it.each([
    { answer: 'names it', named: true, answered: true },
    { answer: 'does not have it', named: false, answered: true },
    { answer: 'says that the list is private', named: false, answered: true },
    { answer: 'fails', named: false, answered: false },
  ])(
    'asks the server about a short opened PRO list only for a refused title, which it $answer',
    async ({ answer, named, answered }) => {
      const queueItemId = '10000000-0000-4000-8000-0000000000ad';
      const refused = nextIds[1]!;
      const fetch = prepare((url) => {
        if (url.pathname === '/oembed') {
          return url.searchParams.get('url')?.includes(refused)
            ? new Response('', { status: 401 })
            : Response.json({ title: 'From YouTube' });
        }
        if (answer === 'fails') return new Response('', { status: 400 });
        if (answer === 'says that the list is private') {
          return Response.json(
            { error: 'YOUTUBE_PLAYLIST_RESOLUTION_FAILED', reason: 'playlistItemsNotAccessible' },
            { status: 400 },
          );
        }
        const known = named ? nextIds : nextIds.filter((id) => id !== refused);
        return Response.json({
          playlistId: NEXT,
          videoId: known[0],
          videoIds: known,
          title: 'Title',
          titles: known.map(() => 'From the server'),
        });
      });
      const askedServer = () =>
        fetch.mock.calls.filter(([input]) => String(input).includes(NEXT)).length;
      setState('playlist.items', [
        {
          queueItemId,
          type: 'youtube',
          name: 'Saved list',
          videoId: nextIds[0],
          playlistId: NEXT,
          youtubeVideoIds: nextIds,
        },
      ]);
      const key = `pro-queue:${queueItemId}`;
      setState('youtube.subItemsMap', {});
      updateSubItemIds(key, nextIds, { manifestComplete: true });

      // Played without being opened, it asks YouTube alone, as before.
      start(NEXT, nextIds, { queueItemId });
      await vi.runAllTimersAsync();
      expect(askedServer()).toBe(0);
      expect(hasServerAnsweredTitles(NEXT)).toBe(false);

      start(NEXT, nextIds, { queueItemId, askServer: true });
      await vi.runAllTimersAsync();
      expect(askedServer()).toBeGreaterThan(0);
      expect(hasServerAnsweredTitles(NEXT)).toBe(answered);
      expect(getState('youtube.subItemsMap')[key]?.titles).toEqual([
        'From YouTube',
        named ? 'From the server' : '',
        'From YouTube',
      ]);

      if (!answered) return;
      const before = askedServer();
      start(NEXT, nextIds, { queueItemId, askServer: true });
      await vi.runAllTimersAsync();
      expect(askedServer()).toBe(before);
    },
  );

  it('asks a failing server once for an opened PRO list, however often it is played', async () => {
    const queueItemId = '10000000-0000-4000-8000-0000000000ac';
    const fetch = prepare((url) =>
      url.pathname === '/oembed'
        ? Response.json({ title: 'From YouTube' })
        : new Response('', { status: 400 }),
    );
    setState('playlist.items', [
      {
        queueItemId,
        type: 'youtube',
        name: 'Saved list',
        videoId: longIds[0],
        playlistId: LONG,
        youtubeVideoIds: longIds,
      },
    ]);
    const key = `pro-queue:${queueItemId}`;
    setState('youtube.subItemsMap', { [key]: { ids: longIds, titles: [] } });
    const askedServer = () =>
      fetch.mock.calls.filter(([input]) => String(input).includes(LONG)).length;

    start(LONG, longIds, { queueItemId, askServer: true });
    await vi.advanceTimersByTimeAsync(1_000);
    const before = askedServer();
    expect(before).toBeGreaterThan(0);
    start(LONG, longIds, { queueItemId });
    await vi.runAllTimersAsync();
    expect(askedServer()).toBe(before);
    expect(missing(key)).toBe(0);
  });
});

describe('YouTube request lifetime', () => {
  it('settles at the deadline when fetch never returns response headers', async () => {
    useSearchFakeTimers();
    let requestSignal: AbortSignal | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        requestSignal = init?.signal ?? null;
        return new Promise<Response>(() => undefined);
      }),
    );

    const pending = fetchWithTimeout('https://www.youtube.com/oembed', 1_000);
    const rejection = expect(pending).rejects.toMatchObject({
      name: 'TimeoutError',
      message: 'YOUTUBE_REQUEST_TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(1_000);

    await rejection;
    expect((requestSignal as AbortSignal | null)?.aborted).toBe(true);
  });

  it('settles and cancels when response headers arrive but its body never progresses', async () => {
    useSearchFakeTimers();
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const response = new Response(
      new ReadableStream<Uint8Array>({
        pull: () => new Promise<void>(() => undefined),
        cancel,
      }),
    );
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(response));

    const boundedResponse = await fetchWithTimeout('https://www.youtube.com/oembed', 1_000);
    const body = boundedResponse.text();
    const rejection = expect(body).rejects.toMatchObject({
      name: 'TimeoutError',
      message: 'YOUTUBE_REQUEST_TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(1_000);

    await rejection;
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe('extractYouTubeVideoId', () => {
  it.each([
    'https://WWW.YouTube.com/watch?v=aB3dE5gH7_j',
    'https://Youtu.Be/aB3dE5gH7_j',
    'https://YouTube.com/shorts/aB3dE5gH7_j',
    'https://YouTube.com/live/aB3dE5gH7_j',
    'YouTube.com/embed/aB3dE5gH7_j',
  ])('normalizes hostname case while preserving the video ID: %s', (url) => {
    expect(extractYouTubeVideoId(url)).toBe('aB3dE5gH7_j');
    expect(getYouTubeInputIntent(url)).toMatchObject({ kind: 'video-url', videoId: 'aB3dE5gH7_j' });
  });

  it.each([
    'https://YouTube.com/WATCH?v=aB3dE5gH7_j',
    'https://YouTube.com/watch?V=aB3dE5gH7_j',
    'https://Youtu.Be/aB3dE5gH7_jx',
  ])('preserves path, parameter and video length validation: %s', (url) => {
    expect(extractYouTubeVideoId(url)).toBeNull();
    expect(getYouTubeInputIntent(url).kind).toBe('invalid-url');
  });
  it('extracts from standard watch URL', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'dQw4w9WgXcQ',
    );
  });

  it('extracts from short URL', () => {
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });

  it('extracts from shorts URL', () => {
    expect(extractYouTubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });

  it('extracts from embed URL', () => {
    expect(extractYouTubeVideoId('https://youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });

  it('extracts from live URL', () => {
    expect(extractYouTubeVideoId('https://youtube.com/live/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });

  it('extracts when v= is not the first query param', () => {
    expect(extractYouTubeVideoId('https://youtube.com/watch?t=10&v=dQw4w9WgXcQ')).toBe(
      'dQw4w9WgXcQ',
    );
  });

  it('extracts from URL with extra params', () => {
    expect(
      extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLxxx&index=1'),
    ).toBe('dQw4w9WgXcQ');
  });

  it.each([
    'https://www.youtube.com/watch?v=',
    'https://youtu.be/',
    'https://youtube.com/shorts/',
    'https://youtube.com/embed/',
    'https://youtube.com/live/',
  ])('does not substitute an eleven-character prefix in %s', (prefix) => {
    const videoId = 'dQw4w9WgXcQ';
    for (const extra of ['x', '-', '_']) {
      const malformed = `${prefix}${videoId}${extra}`;
      expect(extractYouTubeVideoId(malformed)).toBeNull();
      expect(getYouTubeInputIntent(malformed).kind).toBe('invalid-url');
    }
    expect(extractYouTubeVideoId(`${prefix}${videoId}`)).toBe(videoId);
    expect(extractYouTubeVideoId(`${prefix}${videoId}#t=12`)).toBe(videoId);
  });

  it('returns null for invalid URL', () => {
    expect(extractYouTubeVideoId('https://example.com')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(extractYouTubeVideoId('')).toBeNull();
  });

  it('returns null for non-YouTube URL', () => {
    expect(extractYouTubeVideoId('https://vimeo.com/123456')).toBeNull();
  });
});

describe('isYouTubeLiveUrl', () => {
  it('detects /live/ links', () => {
    expect(isYouTubeLiveUrl('https://youtube.com/live/dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeLiveUrl('https://www.youtube.com/live/dQw4w9WgXcQ?si=abc')).toBe(true);
    expect(isYouTubeLiveUrl('https://m.youtube.com/live/dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeLiveUrl('m.youtube.com/live/dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeLiveUrl('https://notyoutube.com/live/dQw4w9WgXcQ')).toBe(false);
  });

  it('detects a live link inside shared text, but only as the link that is used', () => {
    expect(isYouTubeLiveUrl('On air https://www.youtube.com/live/AAAAAAAAAAA now')).toBe(true);
    expect(
      isYouTubeLiveUrl('https://youtu.be/BBBBBBBBBBB https://www.youtube.com/live/AAAAAAAAAAA'),
    ).toBe(false);
  });

  it.each([null, 'PL_LIVE'])('still tells a live link by its plain address (list %s)', (list) => {
    const address = getYouTubeSourceUrl('AAAAAAAAAAA', list, true);
    expect(isYouTubeLiveUrl(address)).toBe(true);
    expect(extractYouTubeVideoId(address)).toBe('AAAAAAAAAAA');
    expect(extractYouTubePlaylistId(address)).toBe(list);
  });

  it('does not treat ordinary watch links as live from URL alone', () => {
    expect(isYouTubeLiveUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(false);
  });
});

describe('extractYouTubePlaylistId', () => {
  it('extracts playlist ID from list param', () => {
    expect(
      extractYouTubePlaylistId(
        'https://youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
      ),
    ).toBe('PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
  });

  it('extracts playlist ID when combined with video', () => {
    expect(extractYouTubePlaylistId('https://youtube.com/watch?v=dQw4w9WgXcQ&list=PLtest123')).toBe(
      'PLtest123',
    );
  });

  it('returns null when no list param', () => {
    expect(extractYouTubePlaylistId('https://youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(extractYouTubePlaylistId('')).toBeNull();
  });
});

describe('getYouTubeInputIntent', () => {
  it('classifies a video URL', () => {
    expect(getYouTubeInputIntent('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({
      kind: 'video-url',
      videoId: 'dQw4w9WgXcQ',
      playlistId: null,
      query: null,
    });
  });

  it('classifies a playlist URL', () => {
    expect(getYouTubeInputIntent('https://youtube.com/playlist?list=PLtest123')).toMatchObject({
      kind: 'playlist-url',
      videoId: null,
      playlistId: 'PLtest123',
      query: null,
    });
  });

  it('classifies plain text as a search query', () => {
    expect(getYouTubeInputIntent('  city pop   live  ')).toMatchObject({
      kind: 'search-query',
      query: 'city pop live',
    });
  });

  it('finds the link in shared text and takes the first of two links', () => {
    expect(getYouTubeInputIntent('Me at the zoo https://youtu.be/jNQXAC9IVRw')).toMatchObject({
      kind: 'video-url',
      videoId: 'jNQXAC9IVRw',
      playlistId: null,
    });
    expect(
      getYouTubeInputIntent(
        'https://youtu.be/AAAAAAAAAAA\nhttps://www.youtube.com/watch?v=BBBBBBBBBBB&list=PLsecond',
      ),
    ).toMatchObject({ kind: 'video-url', videoId: 'AAAAAAAAAAA', playlistId: null });
  });

  it('reads a playlist embed address as its playlist, not as a video', () => {
    expect(
      getYouTubeInputIntent('https://www.youtube.com/embed/videoseries?si=x&list=PLembed'),
    ).toMatchObject({ kind: 'playlist-url', videoId: null, playlistId: 'PLembed' });
  });

  it.each([
    'https://example.com/shop?list=abc',
    'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
    'https://notyoutube.com/playlist?list=PLtest123',
    'https://www.youtube.com/@channel',
    'youtube.com/@channel',
    'm.youtube.com/channel/UCtest',
    'https://www.youtube.com/embed/live_stream?channel=UCtest',
  ])('calls %s an invalid link, never a list or a search', (value) => {
    expect(getYouTubeInputIntent(value)).toMatchObject({
      kind: 'invalid-url',
      videoId: null,
      playlistId: null,
    });
  });

  it.each([
    ['m.youtube.com/playlist?list=PLtest123', null, 'PLtest123'],
    ['https://music.youtube.com/playlist?list=PLtest123&si=x', null, 'PLtest123'],
    ['https://youtu.be/dQw4w9WgXcQ?list=PLtest123', 'dQw4w9WgXcQ', 'PLtest123'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ?si=x', 'dQw4w9WgXcQ', null],
    ['https://www.youtube-nocookie.com/embed/videoseries?list=PLtest123', null, 'PLtest123'],
    ['보세요:https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ', null],
    ['https://www.google.com/url?q=https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ', null],
    ['HTTPS://WWW.YOUTUBE.COM/playlist?list=PLtest123', null, 'PLtest123'],
  ])('still reads the link %s', (value, videoId, playlistId) => {
    expect(getYouTubeInputIntent(value)).toMatchObject({ videoId, playlistId });
  });

  it('searches words that only mention YouTube', () => {
    for (const query of ['youtube.com', 'youtube live list=abc', 'lofi youtube']) {
      expect(getYouTubeInputIntent(query)).toMatchObject({ kind: 'search-query', query });
    }
  });

  it('keeps non-YouTube URLs invalid instead of searching them', () => {
    expect(getYouTubeInputIntent('https://example.com/watch?v=dQw4w9WgXcQ')).toMatchObject({
      kind: 'invalid-url',
    });
  });
});

describe('YouTube input i18n state', () => {
  it('keeps dynamic status text translatable', async () => {
    document.body.innerHTML = `
      <div id="youtube-preview"></div>
      <div id="youtube-preview-status"></div>
      <div id="youtube-search-results" role="group" aria-label="Search results"></div>
      <button id="youtube-play-btn"></button>
    `;
    setLanguageMode('ko');
    await vi.dynamicImportSettled();

    clearYouTubeInputState();

    const status = document.getElementById('youtube-preview-status');
    expect(status?.getAttribute('data-i18n')).toBe('youtube.enter_link_prompt');
    expect(status?.getAttribute('role')).toBe('status');
    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.getAttribute('aria-atomic')).toBe('true');

    setLanguageMode('en');

    expect(status?.textContent).toBe('Enter a YouTube link or search term');

    const idleText = status?.textContent;
    fetchYouTubePreview('Gangnam Style');
    expect(status?.getAttribute('data-i18n')).toBe('youtube.search_prompt');
    fetchYouTubePreview('');
    expect(status?.getAttribute('data-i18n')).toBe('youtube.enter_link_prompt');
    expect(status?.textContent).toBe(idleText);
  });
});

describe('YouTube primary button and status line states', () => {
  // Owner decision (2026-11-03, the input system): the sheet's big button
  // reads Search while a query is typed and nothing is picked, Please wait...
  // while a search or a link lookup runs, and Add to playlist once a result is
  // chosen or a link previews; it is off on an empty box. Enter and the
  // magnifier keep searching. One setter in src/youtube/search.ts writes the
  // button: disabled (the stylesheet dims a disabled button), label, data-mode
  // (the click routing reads it) and aria-busy. The line under the box takes
  // .error for a failed search, an invalid link or a failed lookup, never an
  // inline colour, and only an invalid link marks the box itself invalid.
  type Mode = 'off' | 'search' | 'busy' | 'add' | 'retry';
  const BUTTON: Record<Mode, Record<string, unknown>> = {
    off: {
      mode: 'off',
      disabled: true,
      i18n: 'player.play_start',
      text: 'Add to playlist',
      busy: null,
    },
    search: {
      mode: 'search',
      disabled: false,
      i18n: 'youtube.search_button',
      text: 'Search',
      busy: null,
    },
    busy: {
      mode: 'busy',
      disabled: true,
      i18n: 'common.wait',
      text: 'Please wait...',
      busy: 'true',
    },
    add: {
      mode: 'add',
      disabled: false,
      i18n: 'player.play_start',
      text: 'Add to playlist',
      busy: null,
    },
    retry: {
      mode: 'retry',
      disabled: false,
      i18n: 'common.retry',
      text: 'Retry',
      busy: null,
    },
  };
  const RESULT = { videoId: 'KKKKKKKKKKK', title: 'Found track', channelTitle: 'Channel' };

  interface Expected {
    button: Mode;
    line: string;
    error?: boolean;
    invalid?: boolean;
    magnifier: 'off' | 'on' | 'busy';
  }

  let queryNumber = 0;
  const query = (): string => `primary button state ${++queryNumber}`;
  const searches = new Map<
    string,
    { resolve: (response: Response) => void; reject: (reason: Error) => void }
  >();
  let oembed: () => Response | Promise<Response>;

  function mount(): void {
    document.body.innerHTML = `
      <div class="yt-search-input-wrapper">
        <div id="youtube-url-input" contenteditable="true" role="textbox"></div>
        <button id="youtube-search-btn" disabled></button>
      </div>
      <p id="youtube-preview-status" class="yt-preview-meta"></p>
      <div id="youtube-preview" hidden></div>
      <img id="youtube-preview-thumb">
      <div id="youtube-preview-title"></div>
      <div id="youtube-preview-channel"></div>
      <div id="youtube-search-results" role="group" hidden></div>
      <button id="youtube-play-btn" disabled></button>
    `;
    setLanguageMode('en');
    searches.clear();
    oembed = () => Response.json({ title: 'Linked video', author_name: 'Channel' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), 'http://localhost');
        if (url.pathname.includes('/api/security-config'))
          return Response.json({ capabilityRequired: false });
        if (url.pathname.includes('/api/youtube-search')) {
          return new Promise<Response>((resolve, reject) => {
            searches.set(url.searchParams.get('q')!, { resolve, reject });
          });
        }
        if (url.hostname === 'www.youtube.com' && url.pathname === '/oembed') return oembed();
        throw new Error(`Unexpected request: ${url}`);
      }),
    );
    clearYouTubeInputState();
  }

  function sheet() {
    const play = document.getElementById('youtube-play-btn') as HTMLButtonElement;
    const status = document.getElementById('youtube-preview-status')!;
    const magnifier = document.getElementById('youtube-search-btn') as HTMLButtonElement;
    return {
      button: {
        mode: play.getAttribute('data-mode'),
        disabled: play.disabled,
        i18n: play.getAttribute('data-i18n'),
        text: play.textContent,
        busy: play.getAttribute('aria-busy'),
      },
      line: {
        i18n: status.getAttribute('data-i18n'),
        error: status.classList.contains('error'),
        inlineColor: status.style.color,
      },
      invalid: document.getElementById('youtube-url-input')!.getAttribute('aria-invalid'),
      magnifier: magnifier.disabled
        ? magnifier.getAttribute('aria-busy') === 'true'
          ? 'busy'
          : 'off'
        : 'on',
    };
  }

  function expectSheet(expected: Expected): void {
    expect(sheet()).toEqual({
      button: BUTTON[expected.button],
      line: { i18n: expected.line, error: expected.error ?? false, inlineColor: '' },
      invalid: expected.invalid ? 'true' : null,
      magnifier: expected.magnifier,
    });
  }

  /** Types q and starts its search; resolves once the request is out (an
   *  object, so awaiting it does not wait for the search itself). */
  async function startSearch(q: string): Promise<{ search: Promise<void> }> {
    fetchYouTubePreview(q);
    const search = searchYouTubeFromInput(q);
    await vi.waitFor(() => expect(searches.has(q)).toBe(true));
    return { search };
  }

  afterEach(() => {
    clearPreviewDebounce();
    clearYouTubeInputState();
    document.body.innerHTML = '';
  });

  it('starts off in the app markup', () => {
    const markup = new DOMParser().parseFromString(
      readFileSync(resolve('index.html'), 'utf8'),
      'text/html',
    );
    const play = markup.getElementById('youtube-play-btn')!;
    expect({
      disabled: play.hasAttribute('disabled'),
      i18n: play.getAttribute('data-i18n'),
      mode: play.getAttribute('data-mode'),
    }).toEqual({ disabled: true, i18n: 'player.play_start', mode: 'off' });
  });

  it('is dimmed while disabled and at full strength otherwise', () => {
    // The stylesheet dims the button through its disabled state; the setter
    // writes no opacity of its own.
    const css = readFileSync(resolve('css/style.css'), 'utf8');
    const button = css.match(/\n\s*\.yt-play-btn-flex2\s*\{([^}]*)\}/)?.[1] ?? '';
    const disabled = css.match(/\n\s*\.yt-play-btn-flex2:disabled\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(button).toContain('flex: 2;');
    expect(button).not.toContain('opacity');
    expect(disabled).toContain('opacity: var(--unavailable-opacity);');
  });

  it('breaks a long label inside the pill, or gives each action its own row', () => {
    const css = readFileSync(resolve('css/style.css'), 'utf8');
    expect(css).toMatch(
      /\n {2}\.btn-ob-primary,\s*\.btn-ob-secondary\s*\{[^}]*padding-inline: 10px;/u,
    );
    expect(css).toMatch(/\.setup-card-mt-8-row\s*\{[^}]*flex-wrap: wrap;/u);
  });

  it('is off with the resting prompt on an empty or cleared box', () => {
    mount();
    expectSheet({ button: 'off', line: 'youtube.enter_link_prompt', magnifier: 'off' });
    fetchYouTubePreview(query());
    fetchYouTubePreview('');
    expectSheet({ button: 'off', line: 'youtube.enter_link_prompt', magnifier: 'off' });
  });

  it('searches while a query is typed and nothing is picked', () => {
    mount();
    fetchYouTubePreview(query());
    expectSheet({ button: 'search', line: 'youtube.search_prompt', magnifier: 'on' });
  });

  it('says that only the start of a long query is searched, and sends only that', async () => {
    const readLimit = (file: string, name: string): number =>
      Number(readFileSync(resolve(file), 'utf8').match(new RegExp(`const ${name} = (\\d+);`))?.[1]);
    const limit = readLimit('src/youtube/search.ts', 'YOUTUBE_SEARCH_QUERY_MAX_LENGTH');
    expect(limit).toBeGreaterThan(0);
    expect(readLimit('cloudflare/app-worker.ts', 'QUERY_MAX_LENGTH')).toBe(limit);
    mount();
    const start = query().padEnd(limit, 'x');
    fetchYouTubePreview(start);
    expectSheet({ button: 'search', line: 'youtube.search_prompt', magnifier: 'on' });
    fetchYouTubePreview(`${start}y`);
    expectSheet({ button: 'search', line: 'youtube.search_prompt_long', magnifier: 'on' });
    expect(document.getElementById('youtube-preview-status')!.textContent).toContain(String(limit));

    // The cut falls inside the emoji, which has no address form of its own.
    const long = `${start.slice(0, -1)}\u{1F3B5} and more`;
    const search = searchYouTubeFromInput(long);
    await vi.waitFor(() => expect([...searches.keys()]).toEqual([start.slice(0, -1)]));
    searches
      .get(start.slice(0, -1))!
      .resolve(Response.json({ results: [{ videoId: 'AAAAAAAAAAA', title: 'Found' }] }));
    await search;
    expect(getSelectedYouTubeSearchResult(long)?.videoId).toBe('AAAAAAAAAAA');
  });

  it('drops the list fade once a resized window shows every row', async () => {
    const resized: Array<() => void> = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized.push(callback);
        }
        observe(): void {}
      },
    );
    mount();
    const list = document.getElementById('youtube-search-results')!;
    let height = 300;
    vi.spyOn(list, 'scrollHeight', 'get').mockReturnValue(740);
    vi.spyOn(list, 'clientHeight', 'get').mockImplementation(() => height);
    const q = query();
    const { search } = await startSearch(q);
    searches
      .get(q)!
      .resolve(Response.json({ results: [{ videoId: 'AAAAAAAAAAA', title: 'Found' }] }));
    await search;
    flushAnimationFrame();
    expect(list.classList.contains('can-scroll-down')).toBe(true);

    height = 740;
    for (const callback of resized) callback();
    expect(list.classList.contains('can-scroll-down')).toBe(false);
  });

  it('waits while a search runs, also when the same query is drawn again', async () => {
    mount();
    const q = query();
    const { search } = await startSearch(q);
    expectSheet({ button: 'busy', line: 'youtube.searching', magnifier: 'busy' });
    // Today the redraw set a disabled Add to playlist.
    fetchYouTubePreview(q);
    expectSheet({ button: 'busy', line: 'youtube.searching', magnifier: 'busy' });
    searches.get(q)!.resolve(Response.json({ results: [] }));
    await search;
  });

  it('adds once the first result is picked, and searches again after an edit', async () => {
    mount();
    const q = query();
    const { search } = await startSearch(q);
    searches.get(q)!.resolve(Response.json({ results: [RESULT] }));
    await search;
    expectSheet({ button: 'add', line: 'youtube.search_selected', magnifier: 'on' });
    fetchYouTubePreview(`  ${q}  `);
    expectSheet({ button: 'add', line: 'youtube.search_selected', magnifier: 'on' });
    fetchYouTubePreview(`${q} live`);
    expect(getSelectedYouTubeSearchResult()).toBeNull();
    expectSheet({ button: 'search', line: 'youtube.search_prompt', magnifier: 'on' });
  });

  it('searches again after no results, with a grey line', async () => {
    mount();
    const q = query();
    const { search } = await startSearch(q);
    searches.get(q)!.resolve(Response.json({ results: [] }));
    await search;
    expectSheet({ button: 'search', line: 'youtube.search_no_results', magnifier: 'on' });
  });

  it('searches again after a failed search; only the line turns red', async () => {
    mount();
    const q = query();
    const { search } = await startSearch(q);
    searches.get(q)!.reject(new Error('offline'));
    await search;
    expectSheet({ button: 'search', line: 'youtube.search_failed', error: true, magnifier: 'on' });
  });

  it.each([
    ['a spent quota or rate limit', 'youtube.search_limited'],
    ['no connection', 'error.network_issue'],
    ['a server failure', 'youtube.search_failed'],
  ])('says what stopped the search: %s', async (reason, line) => {
    mount();
    const q = query();
    const { search } = await startSearch(q);
    const request = searches.get(q)!;
    if (reason === 'no connection') request.reject(new TypeError('Failed to fetch'));
    else {
      request.resolve(
        reason === 'a server failure'
          ? Response.json({ error: 'YOUTUBE_SEARCH_PROXY_FAILED' }, { status: 502 })
          : Response.json({ reason: 'quotaExceeded' }, { status: 429 }),
      );
    }
    await search;
    expectSheet({ button: 'search', line, error: true, magnifier: 'on' });
  });

  it('still shows results that the server got just before its own limit', async () => {
    useSearchFakeTimers();
    mount();
    const q = query();
    fetchYouTubePreview(q);
    const search = searchYouTubeFromInput(q);
    await vi.advanceTimersByTimeAsync(10_500);
    searches.get(q)!.resolve(Response.json({ results: [RESULT] }));
    await search;
    expect(sheet().button).toEqual(BUTTON.add);
    expect(getSelectedYouTubeSearchResult()?.videoId).toBe(RESULT.videoId);
  });

  it('searches again with the query prompt after the Turnstile challenge is cancelled', async () => {
    mount();
    const q = query();
    const { search } = await startSearch(q);
    // Today the line went back to the empty-box prompt and the button off.
    searches
      .get(q)!
      .reject(Object.assign(new Error('cancelled'), { name: 'CapabilityChallengeCancelled' }));
    await search;
    expectSheet({ button: 'search', line: 'youtube.search_prompt', magnifier: 'on' });
  });

  it('aborts a running search for a typed link, and the old search touches nothing', async () => {
    mount();
    oembed = () => new Promise<Response>(() => undefined);
    const q = query();
    const { search } = await startSearch(q);
    fetchYouTubePreview('https://www.youtube.com/watch?v=AAAAAAAAAAA');
    expectSheet({ button: 'busy', line: 'youtube.fetching_info', magnifier: 'off' });
    searches.get(q)!.resolve(Response.json({ results: [RESULT] }));
    await search;
    expect(getSelectedYouTubeSearchResult()).toBeNull();
    expectSheet({ button: 'busy', line: 'youtube.fetching_info', magnifier: 'off' });
  });

  it('adds once a link previews, and the card replaces the line', async () => {
    useSearchFakeTimers();
    mount();
    fetchYouTubePreview('https://www.youtube.com/watch?v=AAAAAAAAAAA');
    expectSheet({ button: 'busy', line: 'youtube.fetching_info', magnifier: 'off' });
    const cardsReady: boolean[] = [];
    bus.on('youtube:link-preview-ready', () =>
      cardsReady.push(!document.getElementById('youtube-preview')!.hidden),
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(cardsReady).toEqual([true]);
    expect(sheet().button).toEqual(BUTTON.add);
    expect(document.getElementById('youtube-preview')!.hidden).toBe(false);
    expect(document.getElementById('youtube-preview-status')!.hidden).toBe(true);
  });

  it('tells a screen reader once that a previewed link can be added', async () => {
    useSearchFakeTimers();
    mount();
    const announcement = document.createElement('p');
    announcement.id = 'youtube-preview-announcement';
    document.body.append(announcement);
    const line = document.getElementById('youtube-preview-status')!;

    fetchYouTubePreview('https://www.youtube.com/watch?v=AAAAAAAAAAA');
    expect(announcement.textContent).toBe('');
    await vi.advanceTimersByTimeAsync(500);
    expect(announcement.textContent).toBe('Linked video\nChannel\nSelected video ready to add');
    // The box is described by the hidden line.
    expect(line.hidden).toBe(true);
    expect(line.textContent).toBe('Selected video ready to add');

    fetchYouTubePreview('https://www.youtube.com/watch?v=BBBBBBBBBBB');
    expect(announcement.textContent).toBe('');
    expect(line.textContent).toBe('Loading video info...');
    await vi.advanceTimersByTimeAsync(500);
    expect(announcement.textContent).not.toBe('');
    clearYouTubeInputState();
    expect(announcement.textContent).toBe('');
  });

  it('stays off for an invalid link; the line and the field turn red until the next edit', () => {
    mount();
    fetchYouTubePreview('https://example.com/watch?v=AAAAAAAAAAA');
    expectSheet({
      button: 'off',
      line: 'youtube.invalid_link',
      error: true,
      invalid: true,
      magnifier: 'off',
    });
    fetchYouTubePreview(query());
    expectSheet({ button: 'search', line: 'youtube.search_prompt', magnifier: 'on' });
  });

  it('keeps its text nodes while a query is typed but renews a repeated error', () => {
    mount();
    fetchYouTubePreview(query());
    const line = document.getElementById('youtube-preview-status')!;
    const label = document.getElementById('youtube-play-btn')!.firstChild;
    const prompt = line.firstChild;
    // Ctrl+Z takes back single letters when typing removes a node.
    fetchYouTubePreview(`${query()} live`);
    expect(line.firstChild).toBe(prompt);
    expect(document.getElementById('youtube-play-btn')!.firstChild).toBe(label);

    fetchYouTubePreview('https://example.com/watch?v=AAAAAAAAAAA');
    const error = line.firstChild;
    fetchYouTubePreview('https://example.com/watch?v=BBBBBBBBBBB');
    // The live region speaks the same error again only for a new node.
    expect(line.dataset.i18n).toBe('youtube.invalid_link');
    expect(line.firstChild).not.toBe(error);
  });

  it.each([400, 401, 403, 404])(
    'stays off when YouTube refuses the link with %s; only the line turns red',
    async (status) => {
      useSearchFakeTimers();
      mount();
      oembed = () => new Response('', { status });
      fetchYouTubePreview('https://www.youtube.com/watch?v=BBBBBBBBBBB');
      await vi.advanceTimersByTimeAsync(500);
      expectSheet({ button: 'off', line: 'youtube.link_refused', error: true, magnifier: 'off' });
    },
  );

  it.each(['503', '429', 'offline'])(
    'offers another try when the lookup got no answer about the link (%s)',
    async (failure) => {
      useSearchFakeTimers();
      mount();
      const link = 'https://www.youtube.com/watch?v=BBBBBBBBBBB';
      oembed = () => {
        if (failure === 'offline') throw new TypeError('Failed to fetch');
        return new Response('', { status: Number(failure) });
      };
      fetchYouTubePreview(link);
      await vi.advanceTimersByTimeAsync(500);
      expectSheet({
        button: 'retry',
        line: failure === 'offline' ? 'error.network_issue' : 'youtube.fetch_failed',
        error: true,
        magnifier: 'off',
      });

      oembed = () => Response.json({ title: 'Linked video', author_name: 'Channel' });
      fetchYouTubePreview(link);
      await vi.advanceTimersByTimeAsync(500);
      expect(sheet().button).toEqual(BUTTON.add);
    },
  );

  it.each([
    ['text around a link', 'Me at the zoo https://youtu.be/jNQXAC9IVRw', 'jNQXAC9IVRw'],
    ['an embed address', 'https://www.youtube.com/embed/jNQXAC9IVRw?rel=0', 'jNQXAC9IVRw'],
    ['a link without https', 'youtu.be/jNQXAC9IVRw', 'jNQXAC9IVRw'],
    ['a Watch later link', 'https://www.youtube.com/watch?v=jNQXAC9IVRw&list=WL', 'jNQXAC9IVRw'],
  ])('looks up the video address itself for %s', async (_name, text, videoId) => {
    useSearchFakeTimers();
    mount();
    fetchYouTubePreview(text);
    await vi.advanceTimersByTimeAsync(500);
    expect(sheet().button).toEqual(BUTTON.add);
    const lookups = vi
      .mocked(fetch)
      .mock.calls.map(([input]) => new URL(String(input), 'http://localhost'))
      .filter((url) => url.pathname === '/oembed')
      .map((url) => url.searchParams.get('url'));
    expect(lookups).toEqual([`https://www.youtube.com/watch?v=${videoId}`]);
  });
  // A search disables the button that started it, and a browser moves focus
  // off a disabled button to the page. The big button and the magnifier take
  // keyboard focus back once they can act again, so a second Enter adds the
  // picked result or searches again, unless the person moved focus meanwhile.
  describe('keyboard focus across a search', () => {
    const play = (): HTMLButtonElement =>
      document.getElementById('youtube-play-btn') as HTMLButtonElement;
    const magnifier = (): HTMLButtonElement =>
      document.getElementById('youtube-search-btn') as HTMLButtonElement;

    /** The browser's focus fix-up: focus leaves a disabled button for the page.
     *  jsdom neither does it nor blurs a disabled button, so focus passes
     *  through a removed element. */
    function dropFocusToPage(): void {
      const passing = document.createElement('button');
      document.body.append(passing);
      passing.focus();
      passing.remove();
    }

    /** Types q, focuses control and starts the search from it.
     *  Resolves to an object, so awaiting it does not wait for the search. */
    async function searchFrom(
      control: HTMLButtonElement,
      q: string,
    ): Promise<{ search: Promise<void> }> {
      fetchYouTubePreview(q);
      control.focus();
      expect(document.activeElement).toBe(control);
      const search = searchYouTubeFromInput(q);
      await vi.waitFor(() => expect(searches.has(q)).toBe(true));
      expect(control.disabled).toBe(true);
      dropFocusToPage();
      expect(document.activeElement).toBe(document.body);
      return { search };
    }

    it('gives focus back to the big button once the first result is picked', async () => {
      mount();
      const q = query();
      const { search } = await searchFrom(play(), q);
      // The same query drawn again while its search runs stays busy.
      fetchYouTubePreview(q);
      expectSheet({ button: 'busy', line: 'youtube.searching', magnifier: 'busy' });
      searches.get(q)!.resolve(Response.json({ results: [RESULT] }));
      await search;
      expectSheet({ button: 'add', line: 'youtube.search_selected', magnifier: 'on' });
      expect(document.activeElement).toBe(play());
    });

    it('gives focus back to the big button when the search fails', async () => {
      mount();
      const q = query();
      const { search } = await searchFrom(play(), q);
      searches.get(q)!.reject(new Error('offline'));
      await search;
      expectSheet({
        button: 'search',
        line: 'youtube.search_failed',
        error: true,
        magnifier: 'on',
      });
      expect(document.activeElement).toBe(play());
    });

    it('gives focus back to the magnifier once its search settles', async () => {
      mount();
      const q = query();
      const { search } = await searchFrom(magnifier(), q);
      searches.get(q)!.resolve(Response.json({ results: [RESULT] }));
      await search;
      expectSheet({ button: 'add', line: 'youtube.search_selected', magnifier: 'on' });
      expect(document.activeElement).toBe(magnifier());
    });

    it('leaves focus where the person moved it during the search', async () => {
      mount();
      const cancel = document.createElement('button');
      cancel.id = 'btn-yt-cancel';
      document.body.append(cancel);
      const q = query();
      const { search } = await searchFrom(play(), q);
      cancel.focus();
      searches.get(q)!.resolve(Response.json({ results: [RESULT] }));
      await search;
      expectSheet({ button: 'add', line: 'youtube.search_selected', magnifier: 'on' });
      expect(document.activeElement).toBe(cancel);
    });

    it('does not focus either button after the box is cleared during the search', async () => {
      mount();
      const q = query();
      const { search } = await searchFrom(play(), q);
      clearYouTubeInputState();
      fetchYouTubePreview(q);
      expectSheet({ button: 'search', line: 'youtube.search_prompt', magnifier: 'on' });
      expect(document.activeElement).toBe(document.body);
      searches.get(q)!.resolve(Response.json({ results: [RESULT] }));
      await search;
      expect(document.activeElement).toBe(document.body);
    });
  });
});

describe('YouTube search loading lifecycle', () => {
  let queryNumber = 0;
  const result = { videoId: 'KKKKKKKKKKK', title: 'Found song', channelTitle: 'Channel' };

  function setup() {
    document.body.innerHTML = `
      <div id="youtube-preview" hidden></div>
      <div id="youtube-preview-status"></div>
      <div id="youtube-search-results" role="group" hidden></div>
      <button id="youtube-search-btn" disabled></button>
      <button id="youtube-play-btn" disabled></button>
    `;
    clearYouTubeInputState();
    const requests = new Map<
      string,
      { resolve: (response: Response) => void; reject: (reason: Error) => void }
    >();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), 'http://localhost');
        if (url.pathname.includes('/api/security-config'))
          return Response.json({ capabilityRequired: false });
        if (url.pathname.includes('/api/youtube-search')) {
          return new Promise<Response>((resolve, reject) => {
            requests.set(url.searchParams.get('q')!, { resolve, reject });
          });
        }
        throw new Error(`Unexpected request: ${url}`);
      }),
    );
    return {
      query: `skeleton lifecycle ${++queryNumber}`,
      requests,
      container: document.getElementById('youtube-search-results')!,
      add: document.getElementById('youtube-play-btn') as HTMLButtonElement,
    };
  }

  afterEach(() => {
    clearYouTubeInputState();
    document.body.innerHTML = '';
  });

  it('fills the result viewport with inert rows until real results replace them', async () => {
    const { query, requests, container, add } = setup();
    const search = searchYouTubeFromInput(query);
    expect(container.hidden).toBe(false);
    expect(container.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelectorAll('.yt-search-result.yt-search-skeleton')).toHaveLength(5);
    expect(container.querySelectorAll('.yt-skeleton-block')).toHaveLength(15);
    expect(container.querySelectorAll('button, img, [tabindex]')).toHaveLength(0);
    expect(
      Array.from(container.children).every((row) => row.getAttribute('aria-hidden') === 'true'),
    ).toBe(true);
    expect(add.disabled).toBe(true);
    expect(getSelectedYouTubeSearchResult(query)).toBeNull();
    await vi.waitFor(() => expect(requests.has(query)).toBe(true));
    requests.get(query)!.resolve(Response.json({ results: [result] }));
    await search;
    expect(container.hasAttribute('aria-busy')).toBe(false);
    expect(container.querySelectorAll('.yt-search-skeleton')).toHaveLength(0);
    expect(container.querySelectorAll('button')).toHaveLength(1);
    expect(getSelectedYouTubeSearchResult(query)?.videoId).toBe(result.videoId);
    expect(add.disabled).toBe(false);
    fetchYouTubePreview(`  ${query}  `);
    expect(add.disabled).toBe(false);
    expect(getSelectedYouTubeSearchResult(query)?.videoId).toBe(result.videoId);
  });

  it.each(['empty', 'failure'] as const)(
    'clears loading on %s and leaves search retryable',
    async (outcome) => {
      const { query, requests, container, add } = setup();
      const search = searchYouTubeFromInput(query);
      await vi.waitFor(() => expect(requests.has(query)).toBe(true));
      if (outcome === 'empty') requests.get(query)!.resolve(Response.json({ results: [] }));
      else requests.get(query)!.reject(new Error('offline'));
      await search;
      expect(container.hidden).toBe(true);
      expect(container.childElementCount).toBe(0);
      expect(container.hasAttribute('aria-busy')).toBe(false);
      // The big button offers the search again (owner decision 2026-11-03).
      expect(add.disabled).toBe(false);
      expect(add.dataset.mode).toBe('search');
      expect((document.getElementById('youtube-search-btn') as HTMLButtonElement).disabled).toBe(
        false,
      );
    },
  );

  it.each(['changed-query', 'cleared-popup'] as const)(
    'ignores late results after %s',
    async (action) => {
      const { query, requests, container, add } = setup();
      const search = searchYouTubeFromInput(query);
      await vi.waitFor(() => expect(requests.has(query)).toBe(true));
      if (action === 'changed-query') fetchYouTubePreview('a new search');
      else clearYouTubeInputState();
      expect(container.hidden).toBe(true);
      expect(container.hasAttribute('aria-busy')).toBe(false);
      requests.get(query)!.resolve(Response.json({ results: [result] }));
      await search;
      expect(container.childElementCount).toBe(0);
      expect(getSelectedYouTubeSearchResult()).toBeNull();
      // The new query offers Search; a cleared box is off. The late results
      // change neither.
      const mode = action === 'changed-query' ? 'search' : 'off';
      expect(add.dataset.mode).toBe(mode);
      expect(add.disabled).toBe(mode === 'off');
    },
  );

  it('keeps the newer search busy when an older aborted request finishes', async () => {
    const { query, requests, container, add } = setup();
    const oldSearch = searchYouTubeFromInput(query);
    await vi.waitFor(() => expect(requests.has(query)).toBe(true));
    const nextQuery = `${query} next`;
    const nextSearch = searchYouTubeFromInput(nextQuery);
    await vi.waitFor(() => expect(requests.has(nextQuery)).toBe(true));
    requests.get(query)!.resolve(Response.json({ results: [result] }));
    await oldSearch;
    expect(container.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelectorAll('.yt-search-skeleton')).toHaveLength(5);
    expect(add.disabled).toBe(true);
    requests
      .get(nextQuery)!
      .resolve(Response.json({ results: [{ ...result, title: 'New result' }] }));
    await nextSearch;
    expect(container.hasAttribute('aria-busy')).toBe(false);
    expect(getSelectedYouTubeSearchResult(nextQuery)?.title).toBe('New result');
  });
});

describe('YouTube search result normalization', () => {
  // Exercise the response-hardening layer of normalizeSearchResults: the
  // proxy is trusted-ish, but defense-in-depth drops malformed rows, rejects
  // non-https thumbnails to block data:/javascript: if the backend ever drifts,
  // and rebuilds any URL that doesn't contain the
  // row's own videoId from the canonical watch URL.
  it('drops malformed rows and sanitizes thumbnail/url fields from the search proxy', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/security-config')) {
          return Response.json({ capabilityRequired: false });
        }
        return Response.json({
          results: [
            'not-an-object',
            { videoId: 'tooShort', title: 'invalid id length — dropped' },
            {
              videoId: 'AAAAAAAAAAA',
              title: 'Valid & Co',
              channelTitle: 'Chan',
              thumbnailUrl: 'http://i.ytimg.com/vi/AAAAAAAAAAA/insecure.jpg',
              url: 'https://evil.example/page-without-the-id',
            },
            {
              videoId: 'BBBBBBBBBBB',
              title: 'Keeps own url',
              channelTitle: 'Chan B',
              thumbnailUrl: 'https://i.ytimg.com/vi/BBBBBBBBBBB/mqdefault.jpg',
              url: 'https://www.youtube.com/watch?v=BBBBBBBBBBB&t=10s',
            },
          ],
        });
      }),
    );

    const results = await fetchYouTubeSearchResults('normalize hardening probe 20260613');

    expect(results).toHaveLength(2);
    // http:// thumbnail rejected → '' (renderer falls back to canonical
    // mqdefault.jpg); foreign url without the videoId → canonical watch URL.
    expect(results[0]).toMatchObject({
      videoId: 'AAAAAAAAAAA',
      title: 'Valid & Co',
      thumbnailUrl: '',
      url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA',
    });
    // https thumbnail and an own-videoId url pass through untouched.
    expect(results[1]).toMatchObject({
      videoId: 'BBBBBBBBBBB',
      thumbnailUrl: 'https://i.ytimg.com/vi/BBBBBBBBBBB/mqdefault.jpg',
      url: 'https://www.youtube.com/watch?v=BBBBBBBBBBB&t=10s',
    });
  });
});

describe('YouTube playlist manifest resolution', () => {
  it('rejects invalid playlist IDs before making a request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(resolveYouTubePlaylistManifest('bad/id')).rejects.toThrow(
      'Invalid YouTube playlist ID',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts a complete ordered manifest, including duplicate video IDs', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/security-config')) {
        return Response.json({ capabilityRequired: false });
      }
      expect(url).toContain('/api/youtube-playlist-manifest?playlistId=PL_MANIFEST_01&titles=1');
      return Response.json({
        playlistId: 'PL_MANIFEST_01',
        videoId: 'AAAAAAAAAAA',
        videoIds: ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'BBBBBBBBBBB'],
        title: 'First &lt;b&gt; playable',
        titles: ['First &lt;b&gt; playable', 'Second', 'Second again'],
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    // The server has already decoded the titles, so an entity in one is text.
    await expect(resolveYouTubePlaylistManifest('PL_MANIFEST_01')).resolves.toEqual({
      playlistId: 'PL_MANIFEST_01',
      videoId: 'AAAAAAAAAAA',
      videoIds: ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'BBBBBBBBBBB'],
      title: 'First &lt;b&gt; playable',
      titles: ['First &lt;b&gt; playable', 'Second', 'Second again'],
    });
  });

  it.each([
    {
      playlistId: 'PL_MANIFEST_01',
      videoId: 'AAAAAAAAAAA',
      videoIds: ['AAAAAAAAAAA'],
      title: 'First',
      unexpected: true,
    },
    {
      playlistId: 'PL_MANIFEST_01',
      videoId: 'AAAAAAAAAAA',
      videoIds: [],
      title: 'First',
    },
    {
      playlistId: 'PL_MANIFEST_01',
      videoId: 'AAAAAAAAAAA',
      videoIds: ['BBBBBBBBBBB'],
      title: 'First',
    },
    {
      playlistId: 'PL_MANIFEST_01',
      videoId: 'AAAAAAAAAAA',
      videoIds: ['AAAAAAAAAAA', 'invalid'],
      title: 'First',
    },
    {
      playlistId: 'PL_MANIFEST_01',
      videoId: 'AAAAAAAAAAA',
      videoIds: ['AAAAAAAAAAA'],
      title: 'First',
      titles: ['First', 'One too many'],
    },
    {
      playlistId: 'PL_OTHER',
      videoId: 'AAAAAAAAAAA',
      videoIds: ['AAAAAAAAAAA'],
      title: 'First',
    },
  ])('rejects an invalid manifest response %#', async (payload) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes('/api/security-config')
          ? Response.json({ capabilityRequired: false })
          : Response.json(payload),
      ),
    );

    await expect(resolveYouTubePlaylistManifest('PL_MANIFEST_01')).rejects.toThrow(
      'Invalid YouTube playlist manifest response',
    );
  });

  it('rejects manifests above the 5,000-video contract bound', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes('/api/security-config')
          ? Response.json({ capabilityRequired: false })
          : Response.json({
              playlistId: 'PL_MANIFEST_01',
              videoId: 'AAAAAAAAAAA',
              videoIds: Array.from({ length: 5_001 }, () => 'AAAAAAAAAAA'),
              title: 'First',
            }),
      ),
    );

    await expect(resolveYouTubePlaylistManifest('PL_MANIFEST_01')).rejects.toThrow(
      'Invalid YouTube playlist manifest response',
    );
  });

  it('takes the titles of a very long list', async () => {
    const title = '가'.repeat(100);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes('/api/security-config')
          ? Response.json({ capabilityRequired: false })
          : Response.json({
              playlistId: 'PL_MANIFEST_01',
              videoId: 'AAAAAAAAAAA',
              videoIds: Array.from({ length: 5_000 }, () => 'AAAAAAAAAAA'),
              title,
              titles: Array.from({ length: 5_000 }, () => title),
            }),
      ),
    );

    const manifest = await resolveYouTubePlaylistManifest('PL_MANIFEST_01');
    expect(manifest.titles).toHaveLength(5_000);
  });

  it('rejects an oversized manifest without waiting for body cancellation', async () => {
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes('/api/security-config')
          ? Response.json({ capabilityRequired: false })
          : (new Response(new ReadableStream<Uint8Array>({ cancel }), {
              headers: { 'content-length': String(2 * 1024 * 1024 + 1) },
            }) as Response),
      ),
    );

    await expect(resolveYouTubePlaylistManifest('PL_MANIFEST_01')).rejects.toThrow(
      'CONTROL_RESPONSE_TOO_LARGE',
    );
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});

describe('YouTube playlist manifest preview prefetch', () => {
  function mountYouTubePreview(): HTMLButtonElement {
    document.body.innerHTML = `
      <div id="youtube-preview" hidden></div>
      <div id="youtube-preview-status"></div>
      <img id="youtube-preview-thumb">
      <div id="youtube-preview-title"></div>
      <div id="youtube-preview-channel"></div>
      <div id="youtube-search-results"></div>
      <button id="youtube-play-btn"></button>
    `;
    return document.getElementById('youtube-play-btn') as HTMLButtonElement;
  }

  it('prefetches and synchronously exposes a playlist manifest before enabling play', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    const manifestRequests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/security-config')) {
          return Response.json({ capabilityRequired: false });
        }
        if (url.includes('/api/youtube-playlist-manifest')) {
          manifestRequests.push(url);
          return Response.json({
            playlistId: 'PL_PREVIEW_READY',
            videoId: 'AAAAAAAAAAA',
            videoIds: ['AAAAAAAAAAA', 'BBBBBBBBBBB'],
            title: 'Preview playlist',
          });
        }
        if (url.includes('youtube.com/oembed')) {
          return Response.json({
            title: 'Preview playlist',
            author_name: 'MUSIXQUARE',
            thumbnail_url: 'https://i.ytimg.com/vi/AAAAAAAAAAA/mqdefault.jpg',
          });
        }
        throw new Error(`Unexpected request: ${url}`);
      }),
    );

    fetchYouTubePreview('https://youtube.com/playlist?list=PL_PREVIEW_READY');
    expect(playButton.disabled).toBe(true);

    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.disabled).toBe(false);
    expect(manifestRequests).toHaveLength(1);

    const prefetched = getPrefetchedYouTubePlaylistManifest('PL_PREVIEW_READY');
    expect(prefetched).toEqual({
      playlistId: 'PL_PREVIEW_READY',
      videoId: 'AAAAAAAAAAA',
      videoIds: ['AAAAAAAAAAA', 'BBBBBBBBBBB'],
      title: 'Preview playlist',
    });

    prefetched!.videoIds[0] = 'CCCCCCCCCCC';
    expect(getPrefetchedYouTubePlaylistManifest('PL_PREVIEW_READY')?.videoIds[0]).toBe(
      'AAAAAAAAAAA',
    );
  });

  function stubListLookup(
    manifest: () => Response | Promise<Response>,
    oembed: (address: string) => Response,
  ): void {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/security-config')) {
          return Response.json({ capabilityRequired: false });
        }
        if (url.includes('/api/youtube-playlist-manifest')) return manifest();
        if (url.includes('youtube.com/oembed'))
          return oembed(new URL(url).searchParams.get('url')!);
        throw new Error(`Unexpected request: ${url}`);
      }),
    );
  }
  const previewTitle = () => document.getElementById('youtube-preview-title')!.innerText;
  /** YouTube names a list only at the list's own address. */
  const namedList = (address: string) =>
    Response.json({ title: address.includes('/playlist?') ? 'List name' : 'Video name' });
  const readable = (playlistId: string) =>
    Response.json({
      playlistId,
      videoId: 'AAAAAAAAAAA',
      videoIds: ['AAAAAAAAAAA', 'BBBBBBBBBBB'],
      title: 'Video name',
    });
  const LINKED = 'https://www.youtube.com/watch?v=AAAAAAAAAAA&list=PL_LINKED';
  const tooLong = () =>
    Response.json({ error: 'YOUTUBE_PLAYLIST_MANIFEST_TOO_LARGE' }, { status: 413 });
  const statusKey = () =>
    document.getElementById('youtube-preview-status')!.getAttribute('data-i18n');
  const unreadable = () =>
    Response.json(
      { error: 'YOUTUBE_PLAYLIST_RESOLUTION_FAILED', upstreamStatus: 404, reason: 'x' },
      { status: 502 },
    );

  it('adds a public list whose name YouTube does not give, with or without a video', async () => {
    for (const link of [
      'https://music.youtube.com/playlist?list=RDCLAK5uy_official',
      'https://music.youtube.com/watch?v=AAAAAAAAAAA&list=RDCLAK5uy_official',
    ]) {
      useSearchFakeTimers();
      const playButton = mountYouTubePreview();
      stubListLookup(
        () =>
          Response.json({
            playlistId: 'RDCLAK5uy_official',
            videoId: 'AAAAAAAAAAA',
            videoIds: ['AAAAAAAAAAA', 'BBBBBBBBBBB'],
            title: 'First video',
          }),
        () => new Response('', { status: 404 }),
      );
      fetchYouTubePreview(link);
      await vi.advanceTimersByTimeAsync(500);
      expect(playButton.disabled).toBe(false);
      expect(statusKey()).toBe('youtube.playlist_name_unknown');
      expect(document.getElementById('youtube-preview')!.hidden).toBe(true);
    }
  });

  it.each([404, 200])(
    'turns the button off for a list nobody can read (name lookup answers %s)',
    async (status) => {
      useSearchFakeTimers();
      const playButton = mountYouTubePreview();
      stubListLookup(unreadable, () =>
        status === 200 ? Response.json({ title: 'List' }) : new Response('', { status }),
      );
      fetchYouTubePreview('https://www.youtube.com/playlist?list=PL_UNREADABLE');
      await vi.advanceTimersByTimeAsync(500);
      expect(playButton.disabled).toBe(true);
      expect(statusKey()).toBe('youtube.link_refused');
      expect(document.getElementById('youtube-preview')!.hidden).toBe(true);
    },
  );

  it('names the list that a link to one of its videos adds', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    stubListLookup(() => readable('PL_LINKED'), namedList);
    fetchYouTubePreview(LINKED);
    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.dataset.mode).toBe('add');
    expect(previewTitle()).toBe('List name');
    expect(isPreviewedYouTubePlaylistRefused('PL_LINKED')).toBe(false);
  });

  it('keeps the title of the video for a list YouTube does not name', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    stubListLookup(
      () => readable('PL_LINKED'),
      (address) =>
        address.includes('/playlist?') ? new Response('', { status: 404 }) : namedList(address),
    );
    fetchYouTubePreview(LINKED);
    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.dataset.mode).toBe('add');
    expect(previewTitle()).toBe('Video name');
  });

  it('says that a list is too long and turns the button off', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    stubListLookup(tooLong, namedList);
    fetchYouTubePreview('https://www.youtube.com/playlist?list=PL_LONG');
    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.disabled).toBe(true);
    expect(statusKey()).toBe('youtube.playlist_too_long');
    expect(document.getElementById('youtube-preview')!.hidden).toBe(true);
  });

  it('offers the video itself, by its own title, beside a list that cannot be added', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    stubListLookup(tooLong, namedList);
    fetchYouTubePreview('https://www.youtube.com/watch?v=AAAAAAAAAAA&list=PL_REFUSED');
    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.dataset.mode).toBe('add');
    expect(previewTitle()).toBe('Video name');
    expect(document.getElementById('youtube-preview')!.hidden).toBe(false);
    expect(statusKey()).toBe('youtube.playlist_refused_video_added');
    expect(document.getElementById('youtube-preview-status')!.hidden).toBe(false);
    expect(isPreviewedYouTubePlaylistRefused('PL_REFUSED')).toBe(true);

    clearYouTubeInputState();
    expect(isPreviewedYouTubePlaylistRefused('PL_REFUSED')).toBe(false);
  });

  it.each([
    ['fetch', 'error.network_issue'],
    ['server', 'youtube.fetch_failed'],
  ])('keeps the link and offers another try when a named list fails (%s)', async (from, line) => {
    const playlistId = `PL_FAILS_${from}`;
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    stubListLookup(() => {
      if (from === 'fetch') throw new TypeError('Failed to fetch');
      return new Response('', { status: 502 });
    }, namedList);
    const link = `https://www.youtube.com/playlist?list=${playlistId}`;
    fetchYouTubePreview(link);
    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.dataset.mode).toBe('retry');
    expect(statusKey()).toBe(line);

    stubListLookup(() => readable(playlistId), namedList);
    fetchYouTubePreview(link);
    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.dataset.mode).toBe('add');
  });

  it('lets a Standard guest add as soon as the link has a title, without reading the list', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    setState('network.hostConn', { peer: 'host', open: true } as unknown as DataConnection);
    const manifest = vi.fn(() => new Promise<Response>(() => undefined));
    try {
      stubListLookup(manifest, namedList);
      fetchYouTubePreview('https://www.youtube.com/playlist?list=PL_GUEST');
      await vi.advanceTimersByTimeAsync(500);
      expect(playButton.dataset.mode).toBe('add');
      expect(manifest).not.toHaveBeenCalled();

      // Without a name, only the list itself can tell whether it can be added.
      manifest.mockImplementation(async () => unreadable());
      stubListLookup(manifest, () => new Response('', { status: 404 }));
      fetchYouTubePreview('https://www.youtube.com/playlist?list=PL_GUEST_PRIVATE');
      await vi.advanceTimersByTimeAsync(500);
      expect(statusKey()).toBe('youtube.link_refused');
    } finally {
      setState('network.hostConn', null);
    }
  });

  it('offers another try while the list itself got no answer', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    stubListLookup(
      () => new Response('', { status: 502 }),
      () => new Response('', { status: 404 }),
    );
    fetchYouTubePreview('https://www.youtube.com/playlist?list=PL_NO_ANSWER');
    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.dataset.mode).toBe('retry');
    expect(statusKey()).toBe('youtube.fetch_failed');
  });

  it('keeps the video of a link addable when its list cannot be read', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    stubListLookup(unreadable, () => Response.json({ title: 'Linked video' }));
    fetchYouTubePreview('https://www.youtube.com/watch?v=AAAAAAAAAAA&list=PL_UNREADABLE');
    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.dataset.mode).toBe('add');
    expect(document.getElementById('youtube-preview')!.hidden).toBe(false);
  });

  it.each([
    [404, { error: 'YOUTUBE_PLAYLIST_HAS_NO_PLAYABLE_ENTRY' }, true],
    [502, { error: 'YOUTUBE_PLAYLIST_RESOLUTION_FAILED', upstreamStatus: 404 }, true],
    [403, { error: 'x', upstreamStatus: 403, reason: 'playlistItemsNotAccessible' }, true],
    [403, { error: 'x', upstreamStatus: 400, reason: 'playlistOperationUnsupported' }, true],
    [403, { error: 'x', upstreamStatus: 403, reason: 'accessNotConfigured' }, false],
    [429, { error: 'x', upstreamStatus: 403, reason: 'quotaExceeded' }, false],
    [502, { error: 'YOUTUBE_PLAYLIST_RESOLUTION_PROXY_FAILED' }, false],
  ])('tells an unreadable list from a passing failure (%s %o)', async (status, body, refused) => {
    stubListLookup(
      () => Response.json(body, { status }),
      () => new Response(''),
    );
    const error = await resolveYouTubePlaylistManifest('PL_TEST').catch(
      (reason: unknown) => reason,
    );
    expect(error instanceof YouTubePlaylistRefusedError).toBe(refused);
  });

  it('keeps a video-attached Mix URL on the immediate single-video preview path', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    const requests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requests.push(url);
        if (url.includes('/api/security-config')) {
          return Response.json({ capabilityRequired: false });
        }
        if (url.includes('youtube.com/oembed')) {
          return Response.json({
            title: 'Mix-attached video',
            author_name: 'MUSIXQUARE',
          });
        }
        throw new Error(`Unexpected request: ${url}`);
      }),
    );

    fetchYouTubePreview('https://www.youtube.com/watch?v=AAAAAAAAAAA&list=RDAAAAAAAAAAA');
    await vi.advanceTimersByTimeAsync(500);

    expect(playButton.disabled).toBe(false);
    expect(requests.some((url) => url.includes('/api/youtube-playlist-manifest'))).toBe(false);
  });

  it('keeps play gated only for the bounded manifest budget, then permits submit-time complete manifest acquisition', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    let resolveManifest!: (response: Response) => void;
    const pendingManifest = new Promise<Response>((resolve) => {
      resolveManifest = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/security-config')) {
          return Response.json({ capabilityRequired: false });
        }
        if (url.includes('/api/youtube-playlist-manifest')) return pendingManifest;
        if (url.includes('youtube.com/oembed')) {
          return Response.json({
            title: 'Slow manifest playlist',
            author_name: 'MUSIXQUARE',
          });
        }
        throw new Error(`Unexpected request: ${url}`);
      }),
    );

    fetchYouTubePreview('https://youtube.com/playlist?list=PL_PREVIEW_SLOW');
    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.disabled).toBe(true);

    await vi.advanceTimersByTimeAsync(7_999);
    expect(playButton.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(playButton.disabled).toBe(false);
    expect(getPrefetchedYouTubePlaylistManifest('PL_PREVIEW_SLOW')).toBeNull();

    resolveManifest(
      Response.json({
        playlistId: 'PL_PREVIEW_SLOW',
        videoId: 'AAAAAAAAAAA',
        videoIds: ['AAAAAAAAAAA'],
        title: 'Slow manifest playlist',
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(getPrefetchedYouTubePlaylistManifest('PL_PREVIEW_SLOW')?.videoId).toBe('AAAAAAAAAAA');
  });

  it('drops a stale manifest when the URL changes before its prefetch resolves', async () => {
    useSearchFakeTimers();
    mountYouTubePreview();
    let resolveStaleManifest!: (response: Response) => void;
    const staleManifest = new Promise<Response>((resolve) => {
      resolveStaleManifest = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/security-config')) {
          return Response.json({ capabilityRequired: false });
        }
        if (url.includes('playlistId=PL_PREVIEW_STALE')) return staleManifest;
        if (url.includes('playlistId=PL_PREVIEW_CURRENT')) {
          return Response.json({
            playlistId: 'PL_PREVIEW_CURRENT',
            videoId: 'BBBBBBBBBBB',
            videoIds: ['BBBBBBBBBBB'],
            title: 'Current playlist',
          });
        }
        if (url.includes('youtube.com/oembed')) {
          return Response.json({ title: 'Playlist', author_name: 'MUSIXQUARE' });
        }
        throw new Error(`Unexpected request: ${url}`);
      }),
    );

    fetchYouTubePreview('https://youtube.com/playlist?list=PL_PREVIEW_STALE');
    await vi.advanceTimersByTimeAsync(500);
    fetchYouTubePreview('https://youtube.com/playlist?list=PL_PREVIEW_CURRENT');
    await vi.advanceTimersByTimeAsync(500);

    resolveStaleManifest(
      Response.json({
        playlistId: 'PL_PREVIEW_STALE',
        videoId: 'AAAAAAAAAAA',
        videoIds: ['AAAAAAAAAAA'],
        title: 'Stale playlist',
      }),
    );
    await vi.advanceTimersByTimeAsync(0);

    expect(getPrefetchedYouTubePlaylistManifest('PL_PREVIEW_STALE')).toBeNull();
    expect(getPrefetchedYouTubePlaylistManifest('PL_PREVIEW_CURRENT')?.videoId).toBe('BBBBBBBBBBB');
  });

  it('aborts an unfinished manifest prefetch when the preview overlay closes', async () => {
    useSearchFakeTimers();
    const playButton = mountYouTubePreview();
    const manifestRequest: { signal: AbortSignal | null } = { signal: null };
    let resolveManifest!: (response: Response) => void;
    const pendingManifest = new Promise<Response>((resolve) => {
      resolveManifest = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/security-config')) {
          return Response.json({ capabilityRequired: false });
        }
        if (url.includes('/api/youtube-playlist-manifest')) {
          manifestRequest.signal = init?.signal ?? null;
          return pendingManifest;
        }
        if (url.includes('youtube.com/oembed')) {
          return Response.json({ title: 'Closing playlist', author_name: 'MUSIXQUARE' });
        }
        throw new Error(`Unexpected request: ${url}`);
      }),
    );

    fetchYouTubePreview('https://youtube.com/playlist?list=PL_PREVIEW_CLOSED');
    await vi.advanceTimersByTimeAsync(500);
    expect(playButton.disabled).toBe(true);

    clearPreviewDebounce();
    expect(manifestRequest.signal?.aborted).toBe(true);

    resolveManifest(
      Response.json({
        playlistId: 'PL_PREVIEW_CLOSED',
        videoId: 'AAAAAAAAAAA',
        videoIds: ['AAAAAAAAAAA'],
        title: 'Closing playlist',
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(getPrefetchedYouTubePlaylistManifest('PL_PREVIEW_CLOSED')).toBeNull();
    expect(playButton.disabled).toBe(true);
  });
});

describe('YouTube input response body ownership', () => {
  function pendingBody(value: unknown) {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    let finishCancellation!: () => void;
    const cancel = vi.fn(() => new Promise<void>((resolve) => (finishCancellation = resolve)));
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes.slice(0, Math.max(1, bytes.length - 1)));
        },
        cancel,
      }),
    );
    return { response, cancel, finishCancellation: () => finishCancellation() };
  }

  function mount() {
    document.body.innerHTML = `
      <div id="youtube-preview" hidden></div>
      <div id="youtube-preview-status"></div>
      <img id="youtube-preview-thumb">
      <div id="youtube-preview-title"></div>
      <div id="youtube-preview-channel"></div>
      <div id="youtube-search-results" hidden></div>
      <button id="youtube-search-btn" disabled></button>
      <button id="youtube-play-btn" disabled></button>
    `;
    clearYouTubeInputState();
    return document.getElementById('youtube-play-btn') as HTMLButtonElement;
  }

  afterEach(() => {
    clearYouTubeInputState();
    document.body.innerHTML = '';
  });

  it('lets a replacement search finish while the old streamed body cancellation is pending', async () => {
    const playButton = mount();
    const oldQuery = 'round7 streamed search old';
    const newQuery = 'round7 streamed search new';
    const result = { videoId: 'AAAAAAAAAAA', title: 'Old result', channelTitle: 'Channel' };
    const oldBody = pendingBody({ results: [result] });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), 'http://localhost');
        if (url.pathname.includes('/api/security-config'))
          return Response.json({ capabilityRequired: false });
        if (url.searchParams.get('q') === oldQuery) return oldBody.response;
        if (url.searchParams.get('q') === newQuery)
          return Response.json({ results: [{ ...result, title: 'Current result' }] });
        throw new Error(`Unexpected request: ${url}`);
      }),
    );

    const oldSearch = searchYouTubeFromInput(oldQuery);
    await vi.waitFor(() => expect(oldBody.response.body?.locked).toBe(true));
    // Production input events run preview invalidation before the next search gesture.
    fetchYouTubePreview(newQuery);
    const newSearch = searchYouTubeFromInput(newQuery);
    await Promise.all([oldSearch, newSearch]);

    expect(oldBody.cancel).toHaveBeenCalledOnce();
    expect(getSelectedYouTubeSearchResult(newQuery)?.title).toBe('Current result');
    expect(playButton.disabled).toBe(false);
    oldBody.finishCancellation();
    await Promise.resolve();
    expect(document.querySelector('.yt-search-title')?.textContent).toBe('Current result');
    expect(document.getElementById('youtube-search-results')?.hasAttribute('aria-busy')).toBe(
      false,
    );
  });

  it('keeps the reopened playlist preview when the old metadata and manifest bodies cancel late', async () => {
    useSearchFakeTimers();
    const playButton = mount();
    const playlistId = 'PL_ROUND7_REOPEN_BODY';
    const url = `https://youtube.com/playlist?list=${playlistId}`;
    const metadata = { title: 'Old preview', author_name: 'Channel' };
    const manifest = {
      playlistId,
      videoId: 'AAAAAAAAAAA',
      videoIds: ['AAAAAAAAAAA'],
      title: 'Old manifest',
    };
    const oldMetadata = pendingBody(metadata);
    const oldManifest = pendingBody(manifest);
    let metadataRequests = 0;
    let manifestRequests = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const requestUrl = String(input);
        if (requestUrl.includes('/api/security-config'))
          return Response.json({ capabilityRequired: false });
        if (requestUrl.includes('/api/youtube-playlist-manifest'))
          return ++manifestRequests === 1
            ? oldManifest.response
            : Response.json({ ...manifest, title: 'Current manifest' });
        if (requestUrl.includes('youtube.com/oembed'))
          return ++metadataRequests === 1
            ? oldMetadata.response
            : Response.json({ ...metadata, title: 'Current preview' });
        throw new Error(`Unexpected request: ${requestUrl}`);
      }),
    );

    fetchYouTubePreview(url);
    await vi.advanceTimersByTimeAsync(500);
    expect(oldMetadata.response.body?.locked).toBe(true);
    expect(oldManifest.response.body?.locked).toBe(true);
    expect(playButton.disabled).toBe(true);

    // Both close and reopen clear the input state before input restarts the same URL.
    clearYouTubeInputState();
    clearYouTubeInputState();
    fetchYouTubePreview(url);
    await vi.advanceTimersByTimeAsync(500);
    expect(oldMetadata.cancel).toHaveBeenCalledOnce();
    expect(oldManifest.cancel).toHaveBeenCalledOnce();
    expect(getPrefetchedYouTubePlaylistManifest(playlistId)?.title).toBe('Current manifest');
    expect(playButton.disabled).toBe(false);

    oldMetadata.finishCancellation();
    oldManifest.finishCancellation();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.getElementById('youtube-preview-title')?.innerText).toBe('Current preview');
    expect(document.getElementById('youtube-preview')?.hidden).toBe(false);
    expect(getPrefetchedYouTubePlaylistManifest(playlistId)?.title).toBe('Current manifest');
    expect(playButton.disabled).toBe(false);
  });
});

describe('YouTube search result rendering sink', () => {
  it('coalesces a rendered result list into one scrollbar reveal per frame', async () => {
    document.body.innerHTML = `
      <div id="youtube-preview"></div>
      <div id="youtube-preview-status"></div>
      <div id="youtube-search-results" role="group"></div>
      <button id="youtube-play-btn"></button>
    `;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          results: [
            {
              videoId: 'EEEEEEEEEEE',
              title: 'Single reveal',
              channelTitle: 'MUSIXQUARE',
              thumbnailUrl: '',
              url: 'https://www.youtube.com/watch?v=EEEEEEEEEEE',
            },
          ],
        }),
      ),
    );
    const reveal = vi.fn();
    const cleanup = bus.on('ui:scrollbar-reveal', reveal);

    try {
      await searchYouTubeFromInput('single reveal probe 20260723');
      expect(reveal).not.toHaveBeenCalled();
      expect(animationFrames.size).toBe(1);
      flushAnimationFrame();

      expect(reveal).toHaveBeenCalledTimes(1);
      expect(reveal).toHaveBeenCalledWith(document.getElementById('youtube-search-results'));
    } finally {
      cleanup();
      clearYouTubeInputState();
      document.body.innerHTML = '';
    }
  });

  // HTML entities are decoded BEFORE the title reaches the DOM; that is only
  // safe because every title sink is textContent/innerText. Exercise that
  // The server decodes the titles: markup in one must
  // render as literal text, never as elements — and the auto-selected result
  // stays bound to the query it was rendered for.
  it('renders decoded titles through textContent and binds selection to the originating query', async () => {
    document.body.innerHTML = `
      <div id="youtube-preview"></div>
      <div id="youtube-preview-status"></div>
      <div id="youtube-search-results" role="group" aria-label="Search results"></div>
      <button id="youtube-play-btn"></button>
    `;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/security-config')) {
          return Response.json({ capabilityRequired: false });
        }
        return Response.json({
          results: [
            {
              videoId: 'CCCCCCCCCCC',
              title: 'Tom & Jerry <img src=x onerror=boom()>',
              channelTitle: 'Cartoon & Co',
              thumbnailUrl: 'https://i.ytimg.com/vi/CCCCCCCCCCC/mqdefault.jpg',
              url: 'https://www.youtube.com/watch?v=CCCCCCCCCCC',
            },
          ],
        });
      }),
    );

    await searchYouTubeFromInput('sink probe 20260613');

    // Markup is inert: the "<img …>" is
    // literal text under the title node, and the only <img> in the results
    // list is the thumbnail itself.
    const titleEl = document.querySelector('.yt-search-title');
    expect(titleEl?.textContent).toBe('Tom & Jerry <img src=x onerror=boom()>');
    expect(titleEl?.children).toHaveLength(0);
    expect(document.querySelectorAll('#youtube-search-results img')).toHaveLength(1);
    const resultButton = document.querySelector<HTMLElement>('.yt-search-result');
    expect(document.getElementById('youtube-search-results')?.getAttribute('role')).toBe('group');
    expect(resultButton?.getAttribute('role')).toBeNull();
    expect(resultButton?.getAttribute('aria-pressed')).toBe('true');

    // The first result auto-selects for the query that produced it; a changed
    // input invalidates the selection (stale-pick guard in the play button path).
    expect(getSelectedYouTubeSearchResult('sink probe 20260613')?.videoId).toBe('CCCCCCCCCCC');
    expect(getSelectedYouTubeSearchResult('some other query')).toBeNull();

    clearYouTubeInputState();
    document.body.innerHTML = '';
  });

  it('marks multilingual search-result metadata with its detected script fonts', async () => {
    document.body.innerHTML = `
      <div id="youtube-preview"></div>
      <div id="youtube-preview-status"></div>
      <div id="youtube-search-results" role="group"></div>
      <button id="youtube-play-btn"></button>
    `;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          results: [
            {
              videoId: 'DDDDDDDDDDD',
              title: '练习中文',
              channelTitle: '這本書',
              thumbnailUrl: '',
              url: 'https://www.youtube.com/watch?v=DDDDDDDDDDD',
            },
          ],
        }),
      ),
    );

    await searchYouTubeFromInput('font probe 20260722');

    expect(document.querySelector('.yt-search-title')?.classList).toContain(
      'user-text-font-zh-hans',
    );
    expect(document.querySelector('.yt-search-channel')?.classList).toContain(
      'user-text-font-zh-hant',
    );
  });
});

describe('YouTube metadata entity decoding', () => {
  it('shows a search title as the server decoded it and decodes oEmbed metadata itself', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/security-config')) {
          return Response.json({ capabilityRequired: false });
        }
        if (url.includes('/api/youtube-search')) {
          return Response.json({
            results: [
              {
                videoId: 'dQw4w9WgXcQ',
                title: 'How to write &lt;b&gt; in HTML',
                channelTitle: 'Tags &amp; Co',
                thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
                url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
              },
            ],
          });
        }
        return Response.json({
          title: 'Rock &amp; Roll &#x27;Tonight&#x27; &mdash; Live',
          author_name: 'LunchMoney &amp; Crew',
        });
      }),
    );

    const results = await fetchYouTubeSearchResults('entity decode smoke 20260602');
    expect(results[0]?.title).toBe('How to write &lt;b&gt; in HTML');
    expect(results[0]?.channelTitle).toBe('Tags &amp; Co');

    const onMetadata = vi.fn();
    await expect(
      fetchOEmbedTitle('https://www.youtube.com/watch?v=entityDecode01', onMetadata),
    ).resolves.toBe("Rock & Roll 'Tonight' \u2014 Live");
    expect(onMetadata).toHaveBeenCalledWith({
      title: "Rock & Roll 'Tonight' \u2014 Live",
      authorName: 'LunchMoney & Crew',
    });
  });
});
