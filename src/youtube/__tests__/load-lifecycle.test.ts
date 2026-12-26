/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { MSG } from '../../core/constants.ts';
import { showToast } from '../../ui/toast.ts';
import { broadcast } from '../../network/peer.ts';
import { registerHandlers } from '../../network/protocol.ts';
import { setPlaybackFilePlaying, setPlaybackTrackMeta } from '../../player/ownership.ts';
import type { DataConnection, TrackMeta } from '../../types/index.ts';
import type { YouTubePlayerInstance } from '../_state.ts';

const QUEUE_ITEM_ID = '88888888-8888-4888-8888-888888888888';
const SECOND_QUEUE_ITEM_ID = '99999999-9999-4999-8999-999999999999';

const zeroStartFacade = vi.hoisted(() => ({
  handlePlayerState: vi.fn<(state: number) => boolean>(() => false),
  inFlight: false,
  active: false,
}));

// ─── Mocks (cloned from indexing-lifecycle.test.ts — keep in sync) ─────────

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Provider events are synthetic. Physical iOS behavior remains separately verified.
vi.mock('../../core/platform.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/platform.ts')>()),
  IS_IOS: false,
  IS_ANDROID: false,
}));

vi.mock('../../i18n/index.ts', () => ({
  t: vi.fn((key: string) => key),
}));

vi.mock('../../network/peer.ts', () => ({
  broadcast: vi.fn(),
  safeSend: vi.fn(),
  sendToHost: vi.fn(),
}));

vi.mock('../../chat/protocol.ts', () => ({
  broadcastSystemMessage: vi.fn(),
}));

vi.mock('../../network/protocol.ts', () => ({
  registerHandlers: vi.fn(),
  verifyOperator: vi.fn(() => true),
}));

vi.mock('../../audio/engine.ts', () => ({
  initAudio: vi.fn(async () => {}),
}));

vi.mock('../../audio/effects.ts', () => ({
  applySettings: vi.fn(async () => {}),
  setEngineMode: vi.fn(),
}));

vi.mock('../../ui/player-controls.ts', () => ({
  fmtTime: vi.fn(
    (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`,
  ),
  showPlacementToastForChannel: vi.fn(),
  updateRoleBadge: vi.fn(),
  updateInviteCodeUI: vi.fn(),
  getRoleLabelByChannelMode: vi.fn(),
}));

vi.mock('../search.ts', () => ({
  extractYouTubeVideoId: vi.fn((url: string) => {
    const m = url.match(/v=([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
  }),
  extractYouTubePlaylistId: vi.fn(() => null),
  isYouTubeLiveUrl: vi.fn(() => false),
  getYouTubeInputIntent: vi.fn(() => ({ kind: 'invalid-url' })),
  getPrefetchedYouTubePlaylistManifest: vi.fn(() => null),
  getSelectedYouTubeSearchResult: vi.fn(() => null),
  searchYouTubeFromInput: vi.fn(),
  clearYouTubeInputState: vi.fn(),
  fetchYouTubePreview: vi.fn(),
  fetchPlaylistSubTitles: vi.fn(),
  cancelSubTitleFetch: vi.fn(),
}));

vi.mock('../oembed.ts', () => ({
  fetchOEmbedTitle: vi.fn(async () => 'Test Title'),
}));

vi.mock('../standard-host-manual-offset-gate.ts', () => ({
  adoptPendingManualOffsetInput: vi.fn(),
  afterStandardHostManualOffsetTransaction: vi.fn(() => true),
  cancelStandardHostManualOffsetTransaction: vi.fn(() => false),
  deferPastStandardHostManualOffset: vi.fn(() => false),
  isStandardHostManualOffsetTransactionPending: vi.fn(() => false),
  resetStandardHostManualOffsetTransaction: vi.fn(),
}));

vi.mock('../zero-start.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../zero-start.ts')>()),
  handleYouTubeZeroStartPlayerState: zeroStartFacade.handlePlayerState,
  isYouTubeZeroStartInFlight: vi.fn(() => zeroStartFacade.inFlight),
  isYouTubeZeroStartProtocolActive: vi.fn(() => zeroStartFacade.active),
}));

vi.mock('../../ui/toast.ts', () => ({
  showToast: vi.fn(),
  showLoader: vi.fn(),
}));

vi.mock('../../ui/dom.ts', () => ({
  animateTransition: vi.fn((fn: () => void) => fn()),
}));

// ─── Harness ───────────────────────────────────────────────────────────────

const showToastMock = vi.mocked(showToast);
const broadcastMock = vi.mocked(broadcast);

function createMockYtPlayer(playlistIds: string[] = []): YouTubePlayerInstance {
  let muted = false;
  return {
    loadVideoById: vi.fn(),
    loadPlaylist: vi.fn(),
    cuePlaylist: vi.fn(),
    pauseVideo: vi.fn(),
    playVideo: vi.fn(),
    stopVideo: vi.fn(),
    destroy: vi.fn(),
    seekTo: vi.fn(),
    getCurrentTime: vi.fn(() => 0),
    getDuration: vi.fn(() => 0),
    getPlayerState: vi.fn(() => 5),
    getPlaylistIndex: vi.fn(() => 0),
    getVideoData: vi.fn(() => ({ video_id: 'mockVideo' })),
    getPlaylist: vi.fn(() => playlistIds),
    setVolume: vi.fn(),
    mute: vi.fn(() => {
      muted = true;
    }),
    unMute: vi.fn(() => {
      muted = false;
    }),
    isMuted: vi.fn(() => muted),
  };
}

interface YtTestHandle {
  fireStateChange: (state: number, target?: YouTubePlayerInstance) => void;
  fireReady: () => void;
  fireError: (code: number, target?: YouTubePlayerInstance) => void;
  fireAutoplayBlocked: () => void;
  fireApiChange: (target?: YouTubePlayerInstance) => void;
}

function installYtNamespace(player: YouTubePlayerInstance): YtTestHandle {
  let capturedOnStateChange:
    ((event: { data: number; target: YouTubePlayerInstance }) => void) | undefined;
  let capturedOnReady: ((event: { target: YouTubePlayerInstance }) => void) | undefined;
  let capturedOnError:
    ((event: { data: number; target: YouTubePlayerInstance }) => void) | undefined;
  let capturedOnAutoplayBlocked: ((event: { target: YouTubePlayerInstance }) => void) | undefined;
  let capturedOnApiChange: ((event: { target: YouTubePlayerInstance }) => void) | undefined;
  (window as unknown as { YT: unknown }).YT = {
    Player: vi.fn(function (
      _target: string,
      options: {
        events: {
          onStateChange?: (event: { data: number; target: YouTubePlayerInstance }) => void;
          onReady?: (event: { target: YouTubePlayerInstance }) => void;
          onError?: (event: { data: number; target: YouTubePlayerInstance }) => void;
          onAutoplayBlocked?: (event: { target: YouTubePlayerInstance }) => void;
          onApiChange?: (event: { target: YouTubePlayerInstance }) => void;
        };
      },
    ) {
      capturedOnStateChange = options.events.onStateChange;
      capturedOnReady = options.events.onReady;
      capturedOnError = options.events.onError;
      capturedOnAutoplayBlocked = options.events.onAutoplayBlocked;
      capturedOnApiChange = options.events.onApiChange;
      return player;
    }),
    PlayerState: {
      UNSTARTED: -1,
      ENDED: 0,
      PLAYING: 1,
      PAUSED: 2,
      BUFFERING: 3,
      CUED: 5,
    },
  };
  return {
    fireStateChange: (state: number, target = player) => {
      if (!capturedOnStateChange) throw new Error('onStateChange was never captured');
      capturedOnStateChange({ data: state, target });
    },
    fireReady: () => {
      if (!capturedOnReady) throw new Error('onReady was never captured');
      capturedOnReady({ target: player });
    },
    fireError: (code: number, target = player) => {
      if (!capturedOnError) throw new Error('onError was never captured');
      capturedOnError({ data: code, target });
    },
    fireAutoplayBlocked: () => {
      if (!capturedOnAutoplayBlocked) throw new Error('onAutoplayBlocked was never captured');
      capturedOnAutoplayBlocked({ target: player });
    },
    fireApiChange: (target = player) => {
      if (!capturedOnApiChange) throw new Error('onApiChange was never captured');
      capturedOnApiChange({ target });
    },
  };
}
import { clearAllManagedTimers, getManagedTimer } from '../../core/timers.ts';
import {
  RENDEZVOUS_SNAPSHOT_MAX_AGE_MS,
  SCRIPT_LOAD_TIMEOUT_MS,
  UI_LOOP_INTERVAL_MS,
  VIDEO_DATA_POLL_EVERY_NTH_TICK,
} from '../constants.ts';
import {
  getPendingAutoSyncOnReadyForTests,
  initYouTube,
  setPendingAutoSyncOnReady,
} from '../player.ts';
import {
  handoffSameVideoOccurrenceRestart,
  loadYouTubeVideo,
  preloadYouTubeApi,
  updateYouTubeUIForTests,
} from '../iframe.ts';
import { retryGuestYouTubeLoad } from '../handlers.ts';
import { initPlayback } from '../../player/playback.ts';
import { stopAllMedia } from '../../player/transport.ts';
import * as ytState from '../_state.ts';
import { isYouTubeZeroStartInFlight } from '../zero-start.ts';

function choose(id: string, videoId: string): void {
  const items = getState('playlist.items');
  if (!items.some((item) => item.queueItemId === id)) {
    setState('playlist.items', [
      ...items,
      { queueItemId: id, type: 'youtube', name: videoId, videoId, playlistId: null },
    ]);
  }
  setState('playlist.currentQueueItemId', id);
  setPlaybackTrackMeta({ name: videoId, videoId, playlistId: null } as TrackMeta);
}
function registeredLoad(id = QUEUE_ITEM_ID, videoId = 'vidA000000A', autoplay = false): void {
  choose(id, videoId);
  bus.emit('youtube:load', videoId, null, id, autoplay, 0);
}
beforeEach(() => {
  vi.useFakeTimers();
  clearAllManagedTimers();
  resetState();
  bus.clear();
  vi.clearAllMocks();
  ytState.resetYouTubeModuleState();
  zeroStartFacade.inFlight = false;
  zeroStartFacade.active = false;
  zeroStartFacade.handlePlayerState.mockReturnValue(false);
  document.body.innerHTML =
    '<div class="video-wrapper"><div id="youtube-player-container"><div id="youtube-player"></div></div></div>';
  setState('network.appRole', 'host');
  initPlayback();
  initYouTube();
  initYouTubeSync();
});
afterEach(() => {
  clearAllManagedTimers();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document.querySelectorAll('script[src*="youtube.com/"]').forEach((script) => script.remove());
  delete window.YT;
  delete window.onYouTubeIframeAPIReady;
});

import { initYouTubeSync } from '../sync.ts';

describe('YouTube API in two files', () => {
  const apiScript = () =>
    document.querySelector<HTMLScriptElement>('script[src*="youtube.com/iframe_api"]');
  const widgetScripts = () =>
    document.querySelectorAll<HTMLScriptElement>('script[src*="/www-widgetapi"]');

  /** The first file as it runs: it asks for the second one only when nothing marks it as loading. */
  function runFirstFile(): void {
    const api = apiScript()!;
    const global = window as unknown as { YT?: { loading?: number } };
    global.YT ??= { loading: 0 };
    if (!global.YT.loading) {
      global.YT.loading = 1;
      const widget = document.createElement('script');
      widget.id = 'www-widgetapi-script';
      widget.src = 'https://www.youtube.com/s/player/test/www-widgetapi.vflset/www-widgetapi.js';
      document.head.appendChild(widget);
    }
    api.dispatchEvent(new Event('load'));
  }
  /** The second file as it runs: the namespace, then the global callback. */
  function runSecondFile(player: YouTubePlayerInstance): YtTestHandle {
    const handle = installYtNamespace(player);
    window.onYouTubeIframeAPIReady?.();
    return handle;
  }

  it.each(['fails', 'never arrives'] as const)(
    'asks for both files again after the second one %s',
    (outcome) => {
      registeredLoad();
      runFirstFile();
      expect(widgetScripts()).toHaveLength(1);
      if (outcome === 'fails') {
        widgetScripts()[0]!.dispatchEvent(new Event('error'));
        expect(showToast).toHaveBeenCalledWith('youtube.load_fail');
      } else {
        vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS + 1);
        expect(showToast).toHaveBeenCalledWith('youtube.load_timeout');
      }
      expect(getState('playback.mode')).toBeNull();
      const lost = widgetScripts()[0]!;

      registeredLoad();
      runFirstFile();

      expect(widgetScripts()).toHaveLength(1);
      expect(widgetScripts()[0]).not.toBe(lost);
      const player = createMockYtPlayer();
      const handle = runSecondFile(player);
      expect(ytState.getYouTubePlayer()).toBe(player);
      handle.fireReady();
      expect(ytState.isYtPlayerReady()).toBe(true);
    },
  );

  it('uses a second file that arrives after its attempt timed out', () => {
    registeredLoad();
    runFirstFile();
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS + 1);
    const player = createMockYtPlayer();
    runSecondFile(player);

    registeredLoad();

    expect(ytState.getYouTubePlayer()).toBe(player);
  });

  it('preloads both files without a player, and the video then uses them', () => {
    preloadYouTubeApi();
    preloadYouTubeApi();
    expect(document.querySelectorAll('script[src*="youtube.com/iframe_api"]')).toHaveLength(1);
    runFirstFile();
    const player = createMockYtPlayer();
    runSecondFile(player);
    expect(ytState.getYouTubePlayer()).toBeNull();
    registeredLoad();
    expect(ytState.getYouTubePlayer()).toBe(player);
  });

  it('says nothing about a failed preload and loads the video from the start', () => {
    preloadYouTubeApi();
    runFirstFile();
    widgetScripts()[0]!.dispatchEvent(new Event('error'));
    expect(showToast).not.toHaveBeenCalled();
    expect(ytState.isYtScriptLoading()).toBe(false);

    registeredLoad();
    runFirstFile();
    expect(widgetScripts()).toHaveLength(1);
    const player = createMockYtPlayer();
    runSecondFile(player);
    expect(ytState.getYouTubePlayer()).toBe(player);
  });

  it('gives a video that joins a slow preload the whole time limit', () => {
    preloadYouTubeApi();
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS - 1_000);
    registeredLoad();
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS - 1_000);
    expect(getState('playback.mode')).toBe('youtube');
    runFirstFile();
    const player = createMockYtPlayer();
    runSecondFile(player);
    expect(ytState.getYouTubePlayer()).toBe(player);
  });
});

describe('a guest whose YouTube load failed', () => {
  const hostConn = { open: true, peer: 'host-1' } as unknown as DataConnection;
  type Handler = (data: Record<string, unknown>, conn?: DataConnection) => void;
  const handle = (type: string, data: Record<string, unknown>) => {
    const maps = vi
      .mocked(registerHandlers)
      .mock.calls.map(([map]) => map as unknown as Record<string, Handler | undefined>);
    const handler = maps.map((map) => map[type]).find(Boolean)!;
    handler({ queueItemId: QUEUE_ITEM_ID, ...data }, hostConn);
  };
  const heartbeat = () =>
    handle(MSG.YOUTUBE_SYNC, {
      time: 42,
      state: 1,
      subIndex: 0,
      videoId: 'vidB000000B',
      hostClock: Date.now(),
    });
  const apiScript = () =>
    document.querySelector<HTMLScriptElement>('script[src*="youtube.com/iframe_api"]');

  beforeEach(() => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn);
    choose(QUEUE_ITEM_ID, 'vidA000000A');
    handle(MSG.YOUTUBE_PLAY, { videoId: 'vidA000000A', playlistId: null, subIndex: 0 });
    apiScript()!.dispatchEvent(new Event('error'));
    expect(getState('playback.mode')).toBeNull();
  });

  it('loads what the host plays now and joins its position', () => {
    heartbeat();
    expect(getState('playback.mode')).toBeNull();

    expect(retryGuestYouTubeLoad()).toBe(true);

    expect(getState('playback.mode')).toBe('youtube');
    const player = createMockYtPlayer();
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidB000000B' });
    vi.mocked(player.getDuration).mockReturnValue(300);
    const ready = installYtNamespace(player);
    apiScript()!.dispatchEvent(new Event('load'));
    expect(window.YT!.Player).toHaveBeenCalledWith(
      'youtube-player',
      expect.objectContaining({ videoId: 'vidB000000B' }),
    );
    ready.fireReady();
    const target = vi.mocked(player.seekTo!).mock.calls.at(-1)![0];
    expect(target).toBeGreaterThan(42);
    expect(target).toBeLessThan(50);
    // A second press while the track plays is the ordinary Sync press.
    expect(retryGuestYouTubeLoad()).toBe(false);
  });

  it('waits for the host when its last heartbeat is missing or old', () => {
    expect(retryGuestYouTubeLoad()).toBe(false);
    heartbeat();
    vi.advanceTimersByTime(RENDEZVOUS_SNAPSHOT_MAX_AGE_MS + 1);
    expect(retryGuestYouTubeLoad()).toBe(false);
    expect(getState('playback.mode')).toBeNull();
  });

  it('does not load a track that the host has stopped or left', () => {
    heartbeat();
    handle(MSG.YOUTUBE_STOP, {});
    expect(retryGuestYouTubeLoad()).toBe(false);

    heartbeat();
    setState('playlist.currentQueueItemId', null);
    expect(retryGuestYouTubeLoad()).toBe(false);
    expect(getState('playback.mode')).toBeNull();
  });
});

describe('a start waiting for a slow load', () => {
  it.each([9_000, 14_000])('still starts when the player gets ready after %i ms', (readyAfter) => {
    const player = createMockYtPlayer();
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    const handle = installYtNamespace(player);
    const autoPlay = vi.fn();
    registeredLoad();
    setPendingAutoSyncOnReady(true, { targetTime: 42, videoId: 'vidA000000A' });
    bus.on('youtube:auto-play', autoPlay);
    vi.advanceTimersByTime(readyAfter);
    handle.fireReady();
    expect(autoPlay).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ targetTime: 42 }));
  });

  it('ends with the load that times out', () => {
    installYtNamespace(createMockYtPlayer());
    registeredLoad();
    setPendingAutoSyncOnReady(true, { targetTime: 42 });
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS + 1);
    expect(getPendingAutoSyncOnReadyForTests()).toBe(false);
  });
});

describe('a second video chosen while the player still loads', () => {
  it.each(['the API files', 'its first player'] as const)(
    'keeps the participants in YouTube while the host waits for %s',
    (waitsFor) => {
      // A player takes no commands before it is ready, so it cannot be reused.
      const notReady = { destroy: vi.fn() } as unknown as YouTubePlayerInstance;
      if (waitsFor === 'its first player') installYtNamespace(notReady);
      registeredLoad();
      expect(ytState.getYouTubePlayer()).toBe(waitsFor === 'its first player' ? notReady : null);
      const commonStop = vi.fn();
      bus.on('player:stop-all-media', commonStop);

      registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
      if (waitsFor === 'the API files') {
        installYtNamespace(createMockYtPlayer());
        document
          .querySelector('script[src*="youtube.com/iframe_api"]')!
          .dispatchEvent(new Event('load'));
      }

      // The second video is selected by now. A stop message would name it and
      // take every participant out of the video they were just told to play.
      expect(commonStop).toHaveBeenCalledOnce();
      expect(broadcastMock.mock.calls.map(([message]) => message.type)).not.toContain(
        MSG.YOUTUBE_STOP,
      );
      expect(getState('playback.mode')).toBe('youtube');
      expect(window.YT!.Player).toHaveBeenLastCalledWith(
        'youtube-player',
        expect.objectContaining({ videoId: 'vidB000000B' }),
      );
    },
  );
});

describe('QA3 R17 actual registered lifecycle probes', () => {
  it('script error tears down the actual registered load and retry ignores predecessor events', () => {
    registeredLoad();
    const failed = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]',
    )!;
    expect(failed).toBeTruthy();
    expect(ytState.isYtScriptLoading()).toBe(true);
    failed.dispatchEvent(new Event('error'));
    expect(getState('playback.mode')).toBeNull();
    expect(ytState.isYtLoadInProgress()).toBe(false);
    expect(failed.isConnected).toBe(false);
    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
    const retry = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]',
    )!;
    expect(retry).not.toBe(failed);
    failed.dispatchEvent(new Event('load'));
    expect(ytState.getYouTubePlayer()).toBeNull();
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    retry.dispatchEvent(new Event('load'));
    expect(ytState.getYouTubePlayer()).toBe(player);
    expect(ytState.isYtLoadInProgress()).toBe(true);
    handle.fireReady();
    expect(ytState.isYtLoadInProgress()).toBe(false);
    expect(ytState.isYtPlayerReady()).toBe(true);
  });
  it('cold API timeout clears the attempt and permits a later healthy script load', () => {
    registeredLoad();
    const first = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]',
    )!;
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS + 1);
    expect(first.isConnected).toBe(false);
    expect(ytState.isYtScriptLoading()).toBe(false);
    expect(ytState.isYtLoadInProgress()).toBe(false);
    expect(getState('playback.mode')).toBeNull();
    const player = createMockYtPlayer();
    const ready = installYtNamespace(player);
    registeredLoad();
    ready.fireReady();
    expect(ytState.isYtPlayerReady()).toBe(true);
  });
  it('constructor exception cleans up the load and permits retry', () => {
    const player = createMockYtPlayer();
    installYtNamespace(player);
    vi.mocked(window.YT!.Player).mockImplementationOnce(function () {
      throw new Error('controlled constructor failure');
    });
    registeredLoad();
    expect(window.YT!.Player).toHaveBeenCalledOnce();
    expect(ytState.getYouTubePlayer()).toBeNull();
    expect(ytState.isYtLoadInProgress()).toBe(false);
    expect(getManagedTimer('yt-load-timeout')).toBeNull();
    expect(getState('playback.mode')).toBeNull();
    expect(showToast).toHaveBeenCalledWith('youtube.load_fail');
    registeredLoad();
    expect(ytState.getYouTubePlayer()).toBe(player);
    expect(ytState.isYtLoadInProgress()).toBe(true);
  });
  it('healthy onReady activates runtime and keeps its current player across the deadline', () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    registeredLoad();
    expect(ytState.isYtPlayerReady()).toBe(false);
    handle.fireReady();
    expect(ytState.isYtPlayerReady()).toBe(true);
    expect(ytState.isYtLoadInProgress()).toBe(false);
    expect(getManagedTimer('youtubeUILoop')).not.toBeNull();
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS + 1);
    expect(ytState.getYouTubePlayer()).toBe(player);
    expect(getState('playback.mode')).toBe('youtube');
  });
  it('says once that the effects are off, not again from one video to the next', () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    const handle = installYtNamespace(player);
    const notices = () =>
      showToastMock.mock.calls.filter(([message]) => message === 'youtube.effects_disabled');
    registeredLoad();
    // It waits behind the keep-open window of the first YouTube track, and
    // only while YouTube still plays.
    const { afterWindow } = notices()[0]![1]!;
    expect(afterWindow!()).toBe(true);
    handle.fireReady();

    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
    expect(player.loadVideoById).toHaveBeenCalled();
    expect(notices()).toHaveLength(1);

    // Coming back from another source, the effects go off again.
    bus.emit('youtube:stop-mode');
    expect(afterWindow!()).toBe(false);
    registeredLoad();
    expect(notices()).toHaveLength(2);
  });
  it('leaves the reason in view when the app puts the video back by itself', () => {
    installYtNamespace(createMockYtPlayer());
    choose(QUEUE_ITEM_ID, 'vidA000000A');
    bus.emit('youtube:load', 'vidA000000A', null, QUEUE_ITEM_ID, false, 0, true);
    expect(getState('playback.mode')).toBe('youtube');
    expect(showToastMock).not.toHaveBeenCalledWith('youtube.effects_disabled', expect.anything());
  });
  it('warns about a live stream after the other notices of adding it', async () => {
    const { isYouTubeLiveUrl } = await import('../search.ts');
    vi.mocked(isYouTubeLiveUrl).mockReturnValue(true);
    installYtNamespace(createMockYtPlayer());
    const messages = () => showToastMock.mock.calls.map(([message]) => message);

    // The first track of the room starts right away.
    bus.emit('youtube:load-from-chat', 'https://www.youtube.com/watch?v=vidA000000A');
    expect(messages()).toEqual(['youtube.effects_disabled', 'youtube.live_sync_warning']);

    // The next one waits in the playlist behind a video that is not live.
    vi.mocked(isYouTubeLiveUrl).mockReturnValue(false);
    vi.advanceTimersByTime(5_000);
    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
    showToastMock.mockClear();
    vi.mocked(isYouTubeLiveUrl).mockReturnValue(true);
    bus.emit('youtube:load-from-chat', 'https://www.youtube.com/watch?v=vidC000000C');
    expect(messages()).toEqual(['youtube.added_to_playlist', 'youtube.live_sync_warning']);
    vi.mocked(isYouTubeLiveUrl).mockReturnValue(false);
  });
  it('retires a noReady facade at the deadline and ignores its late callbacks after retry', () => {
    const player = createMockYtPlayer();
    const retired = installYtNamespace(player);
    registeredLoad();
    expect(ytState.getYouTubePlayer()).toBe(player);
    expect(ytState.isYtLoadInProgress()).toBe(true);
    expect(ytState.isYtPlayerReady()).toBe(false);
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS + 1);
    expect(ytState.isYtLoadInProgress()).toBe(false);
    expect(ytState.isYtPlayerReady()).toBe(false);
    expect(getManagedTimer('yt-load-timeout')).toBeNull();
    expect(getManagedTimer('youtubeUILoop')).toBeNull();
    expect(getState('playback.mode')).toBeNull();
    expect(player.destroy).toHaveBeenCalledOnce();
    expect(ytState.getYouTubePlayer()).toBeNull();
    expect(showToast).toHaveBeenCalledWith('youtube.load_timeout');
    const healthy = createMockYtPlayer();
    const ready = installYtNamespace(healthy);
    registeredLoad();
    retired.fireReady();
    retired.fireStateChange(2);
    retired.fireError(150);
    expect(ytState.isYtPlayerReady()).toBe(false);
    expect(ytState.isYtLoadInProgress()).toBe(true);
    ready.fireReady();
    expect(ytState.isYtPlayerReady()).toBe(true);
    expect(ytState.isYtLoadInProgress()).toBe(false);
  });
  it('replacement made by real reuse failure rejects all retired callbacks', () => {
    const old = createMockYtPlayer();
    vi.mocked(old.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    const oldHandle = installYtNamespace(old);
    registeredLoad();
    oldHandle.fireReady();
    const fresh = createMockYtPlayer();
    vi.mocked(fresh.getVideoData).mockReturnValue({ video_id: 'vidB000000B' });
    const freshHandle = installYtNamespace(fresh);
    vi.mocked(old.loadVideoById).mockImplementationOnce(() => {
      throw new Error('retired iframe refuses new command');
    });
    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
    expect(old.destroy).toHaveBeenCalledOnce();
    expect(ytState.getYouTubePlayer()).toBe(fresh);
    showToastMock.mockClear();
    broadcastMock.mockClear();
    const next = vi.fn();
    bus.on('playlist:next-track', next);
    oldHandle.fireReady();
    oldHandle.fireStateChange(1);
    oldHandle.fireStateChange(2);
    oldHandle.fireStateChange(0);
    oldHandle.fireError(150);
    oldHandle.fireAutoplayBlocked();
    oldHandle.fireApiChange();
    expect(ytState.isYtPlayerReady()).toBe(false);
    expect(ytState.isYtLoadInProgress()).toBe(true);
    expect(showToastMock).not.toHaveBeenCalled();
    expect(broadcastMock).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    freshHandle.fireReady();
    expect(ytState.isYtPlayerReady()).toBe(true);
  });
  it('rejects the outgoing pause while metadata still belongs to the previous queue occurrence', () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    vi.mocked(player.getPlayerState).mockReturnValue(1);
    const handle = installYtNamespace(player);
    registeredLoad();
    handle.fireReady();
    player.cueVideoById = vi.fn();
    vi.mocked(player.pauseVideo).mockImplementationOnce(() => {
      setTimeout(() => {
        vi.mocked(player.getPlayerState).mockReturnValue(2);
        handle.fireStateChange(2);
      }, 0);
    });
    broadcastMock.mockClear();
    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
    expect(player.pauseVideo).toHaveBeenCalled();
    expect(player.cueVideoById).toHaveBeenCalledWith('vidB000000B', 0);
    expect(ytState.getYouTubePlayer()).toBe(player);
    vi.advanceTimersByTime(0);
    expect(broadcastMock.mock.calls.some((call) => call[0].type === MSG.YOUTUBE_STATE)).toBe(false);
    expect(getState('playlist.currentQueueItemId')).toBe(SECOND_QUEUE_ITEM_ID);
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidB000000B' });
    handle.fireStateChange(2);
    expect(broadcastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.YOUTUBE_STATE,
        queueItemId: SECOND_QUEUE_ITEM_ID,
        videoId: 'vidB000000B',
        state: 2,
      }),
    );
  });
  it('matching reused target PAUSED is accepted as a healthy state', () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    const handle = installYtNamespace(player);
    registeredLoad();
    handle.fireReady();
    player.cueVideoById = vi.fn();
    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidB000000B' });
    vi.mocked(player.getPlayerState).mockReturnValue(2);
    broadcastMock.mockClear();
    handle.fireStateChange(2);
    expect(getState('playback.activity')).toBe('paused');
    expect(broadcastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.YOUTUBE_STATE,
        queueItemId: SECOND_QUEUE_ITEM_ID,
        videoId: 'vidB000000B',
        state: 2,
      }),
    );
  });
  it('a ready reused iframe needs no second onReady and survives the new load deadline', () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    registeredLoad();
    handle.fireReady();
    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidB000000B' });
    vi.mocked(player.getPlayerState).mockReturnValue(2);
    handle.fireStateChange(2);
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS + 1);
    expect(ytState.getYouTubePlayer()).toBe(player);
    expect(ytState.isYtPlayerReady()).toBe(true);
    expect(ytState.isYtLoadInProgress()).toBe(false);
    expect(player.destroy).not.toHaveBeenCalled();
  });
  it('a superseded noReady deadline cannot cancel a later load attempt', () => {
    const old = createMockYtPlayer();
    installYtNamespace(old);
    registeredLoad();
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS - 1000);
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    vi.mocked(old.loadVideoById).mockImplementationOnce(() => {
      throw new Error('controlled stale facade');
    });
    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
    vi.advanceTimersByTime(1001);
    expect(getState('playback.mode')).toBe('youtube');
    expect(ytState.isYtLoadInProgress()).toBe(true);
    handle.fireReady();
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS);
    expect(ytState.getYouTubePlayer()).toBe(player);
    expect(ytState.isYtPlayerReady()).toBe(true);
  });
  it('duplicate same-video occurrences wait for command progress and reject queued stale state', () => {
    const player = createMockYtPlayer();
    player.cueVideoById = vi.fn();
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    vi.mocked(player.getPlayerState).mockReturnValue(1);
    const handle = installYtNamespace(player);
    registeredLoad();
    handle.fireReady();
    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidA000000A');
    vi.advanceTimersByTime(0); // same-video cue fallback, no playlist-owned handoff
    broadcastMock.mockClear();
    vi.mocked(player.getPlayerState).mockReturnValue(2);
    handle.fireStateChange(2);
    handle.fireStateChange(2);
    expect(broadcastMock).not.toHaveBeenCalled();
    vi.mocked(player.getPlayerState).mockReturnValue(5);
    handle.fireStateChange(5);
    broadcastMock.mockClear();
    handle.fireStateChange(2); // queued PAUSED disagrees with live CUED
    expect(broadcastMock).not.toHaveBeenCalled();
    vi.mocked(player.getPlayerState).mockReturnValue(2);
    handle.fireStateChange(2);
    handle.fireStateChange(2);
    expect(broadcastMock).toHaveBeenCalledTimes(1);
    expect(broadcastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.YOUTUBE_STATE,
        queueItemId: SECOND_QUEUE_ITEM_ID,
        videoId: 'vidA000000A',
        state: 2,
      }),
    );
    expect(player.destroy).not.toHaveBeenCalled();
  });
  it('the explicit same-video handoff settles feedback ownership before zero-start takes over', () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    vi.mocked(player.getPlayerState).mockReturnValue(2);
    const handle = installYtNamespace(player);
    registeredLoad();
    handle.fireReady();
    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidA000000A');
    setPendingAutoSyncOnReady(true, { videoId: 'vidA000000A', zeroStart: true, targetTime: 0 });
    expect(handoffSameVideoOccurrenceRestart(SECOND_QUEUE_ITEM_ID, 'vidA000000A')).toBe(true);
    expect(getManagedTimer('yt-reused-feedback-timeout')).toBeNull();
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS + 1);
    expect(ytState.getYouTubePlayer()).toBe(player);
    expect(getState('playback.mode')).toBe('youtube');
  });
  it('a target CUED event consumed by zero-start settles proof during a long owned hold', () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    registeredLoad();
    handle.fireReady();
    registeredLoad(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
    zeroStartFacade.handlePlayerState.mockReturnValue(true);
    zeroStartFacade.inFlight = true;
    zeroStartFacade.active = true;
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidB000000B' });
    vi.mocked(player.getPlayerState).mockReturnValue(5);
    zeroStartFacade.handlePlayerState.mockClear();
    handle.fireStateChange(5);
    // The iframe dispatch hands the target CUED to the zero-start owner.
    expect(zeroStartFacade.handlePlayerState).toHaveBeenCalledWith(5);
    expect(getManagedTimer('yt-reused-feedback-timeout')).toBeNull();
    vi.mocked(isYouTubeZeroStartInFlight).mockClear();
    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS + 1);
    // The UI loop runs through the hold and reads the in-flight export.
    expect(isYouTubeZeroStartInFlight).toHaveBeenCalled();
    expect(ytState.getYouTubePlayer()).toBe(player);
    expect(getState('playback.mode')).toBe('youtube');
    expect(player.destroy).not.toHaveBeenCalled();
  });
  it.each(['mismatched-video', 'missing-playlist-identity'])(
    'bounds %s target proof and allows a healthy retry',
    (failure) => {
      const player = createMockYtPlayer();
      vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
      const handle = installYtNamespace(player);
      registeredLoad();
      handle.fireReady();
      choose(SECOND_QUEUE_ITEM_ID, 'vidB000000B');
      loadYouTubeVideo(
        failure === 'mismatched-video' ? 'vidB000000B' : null,
        failure === 'missing-playlist-identity' ? 'PLunknown' : null,
        false,
        1,
      );
      vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS + 1);
      expect(getState('playback.mode')).toBeNull();
      expect(showToast).toHaveBeenCalledWith('youtube.load_timeout');
      expect(getManagedTimer('yt-reused-feedback-timeout')).toBeNull();
      const healthy = createMockYtPlayer();
      const ready = installYtNamespace(healthy);
      registeredLoad();
      ready.fireReady();
      expect(ytState.isYtPlayerReady()).toBe(true);
      expect(getState('playback.mode')).toBe('youtube');
    },
  );
  it.each(['PLlifecycle', 'RDlifecycle'])(
    '%s transition rejects old subindex and accepts target pause after progress',
    (playlistId) => {
      const player = createMockYtPlayer(['vidA000000A', 'vidA000000A', 'vidC000000C']);
      vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
      vi.mocked(player.getPlayerState).mockReturnValue(1);
      const handle = installYtNamespace(player);
      registeredLoad();
      handle.fireReady();
      choose(SECOND_QUEUE_ITEM_ID, 'vidA000000A');
      setState(
        'playlist.items',
        getState('playlist.items').map((item) =>
          item.queueItemId === SECOND_QUEUE_ITEM_ID ? { ...item, playlistId } : item,
        ),
      );
      setPlaybackTrackMeta({
        name: 'duplicate list',
        videoId: 'vidA000000A',
        playlistId,
      } as TrackMeta);
      ytState.updateSubItemIds(playlistId, ['vidA000000A', 'vidA000000A', 'vidC000000C']);
      // Native playlist discovery uses the iframe loader before the public
      // queue path can resolve its manifest into single-video commands.
      loadYouTubeVideo('vidA000000A', playlistId, false, 1);
      broadcastMock.mockClear();
      vi.mocked(player.getPlayerState).mockReturnValue(2);
      handle.fireStateChange(2);
      expect(broadcastMock).not.toHaveBeenCalled();
      vi.mocked(player.getPlaylistIndex).mockReturnValue(1);
      handle.fireStateChange(2); // duplicate ID/index alone cannot prove new cue
      expect(broadcastMock).not.toHaveBeenCalled();
      vi.mocked(player.getPlayerState).mockReturnValue(5);
      handle.fireStateChange(5);
      vi.mocked(player.getPlayerState).mockReturnValue(2);
      handle.fireStateChange(2);
      expect(broadcastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MSG.YOUTUBE_STATE,
          queueItemId: SECOND_QUEUE_ITEM_ID,
          videoId: 'vidA000000A',
          subIndex: 1,
          state: 2,
        }),
      );
      expect(player.destroy).not.toHaveBeenCalled();

      const nativeAdvance = vi.fn();
      bus.on('youtube:sub-video-advanced', nativeAdvance);
      ytState.setCachedYtPlaylistIdx(1);
      vi.mocked(player.getPlaylistIndex).mockReturnValue(2);
      vi.mocked(player.getPlayerState).mockReturnValue(1);
      vi.mocked(player.getDuration).mockReturnValue(120);
      // Native index updates first; the existing UI owner resolves the new
      // playlist ID for its synchronized handoff while metadata still lags.
      updateYouTubeUIForTests();
      expect(nativeAdvance).toHaveBeenCalledOnce();
      expect(getState('youtube.currentSubIndex')).toBe(2);
      expect(broadcastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MSG.YOUTUBE_STATE,
          videoId: 'vidC000000C',
          subIndex: 2,
        }),
      );
      expect(getManagedTimer('yt-reused-feedback-timeout')).toBeNull();
    },
  );
  it.each(['file', 'system-audio'] as const)(
    'real teardown before %s ownership rejects abandoned iframe callbacks',
    async (mode) => {
      const player = createMockYtPlayer();
      const handle = installYtNamespace(player);
      registeredLoad();
      handle.fireReady();
      if (mode === 'file') {
        stopAllMedia({ silent: true, cancelInFlight: true });
        setPlaybackFilePlaying();
      } else {
        const { beginTrustedSystemAudioReception } =
          await import('../../network/system-audio-receive-slot.ts');
        expect(beginTrustedSystemAudioReception(undefined, { deadline: 'slot' })).toBe(true);
      }
      expect(player.destroy).toHaveBeenCalledOnce();
      expect(ytState.getYouTubePlayer()).toBeNull();
      showToastMock.mockClear();
      broadcastMock.mockClear();
      const next = vi.fn();
      bus.on('playlist:next-track', next);
      handle.fireReady();
      handle.fireStateChange(1);
      handle.fireStateChange(2);
      handle.fireStateChange(0);
      handle.fireError(150);
      expect(getState('playback.mode')).toBe(mode);
      expect(next).not.toHaveBeenCalled();
      expect(showToastMock).not.toHaveBeenCalled();
      expect(broadcastMock).not.toHaveBeenCalled();
      expect(getManagedTimer('youtubeUILoop')).toBeNull();
    },
  );
});

describe('YouTube UI loop cadence', () => {
  /** iframe.ts's module-private UI_LOOP_IDLE_INTERVAL_MS. */
  const IDLE_INTERVAL_MS = 2_000;

  function readyHost(initialState: number) {
    let state = initialState;
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState).mockImplementation(() => state);
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    const handle = installYtNamespace(player);
    registeredLoad();
    handle.fireReady();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    // Every completed UI tick publishes one time update.
    let ticks = 0;
    bus.on('ui:time-update', () => {
      ticks += 1;
    });
    return {
      player,
      hidden,
      /** Completed UI ticks since the last call. */
      takeTicks(): number {
        const count = ticks;
        ticks = 0;
        return count;
      },
      setState(next: number) {
        state = next;
      },
      emit(next: number) {
        state = next;
        handle.fireStateChange(next);
      },
      setVisibility(isHidden: boolean) {
        hidden.mockReturnValue(isHidden);
        document.dispatchEvent(new Event('visibilitychange'));
      },
    };
  }

  it('slows a hidden paused player and restores the normal cadence on any change', () => {
    const h = readyHost(2);
    h.emit(2);
    h.takeTicks();
    vi.advanceTimersByTime(4 * UI_LOOP_INTERVAL_MS);
    // Visible and paused keeps the normal cadence (native seek needs <1.5s gaps).
    expect(h.takeTicks()).toBe(4);

    h.setVisibility(true);
    vi.advanceTimersByTime(UI_LOOP_INTERVAL_MS);
    expect(h.takeTicks()).toBe(1); // still the normal cadence; this tick re-decides
    vi.advanceTimersByTime(4 * IDLE_INTERVAL_MS);
    expect(h.takeTicks()).toBe(4);

    // A state change restores the normal cadence at once, hidden or not.
    ytState.setYtAutoplayIntent(true);
    h.emit(1);
    vi.advanceTimersByTime(4 * UI_LOOP_INTERVAL_MS);
    expect(h.takeTicks()).toBe(4);

    h.emit(2);
    vi.advanceTimersByTime(UI_LOOP_INTERVAL_MS + 2 * IDLE_INTERVAL_MS);
    expect(h.takeTicks()).toBe(3);
    // So does showing the page again.
    h.setVisibility(false);
    vi.advanceTimersByTime(4 * UI_LOOP_INTERVAL_MS);
    expect(h.takeTicks()).toBe(4);
  });

  it.each([
    { state: 1, intent: true, idle: false },
    { state: 3, intent: true, idle: false },
    { state: 0, intent: false, idle: false },
    { state: 5, intent: true, idle: false },
    { state: -1, intent: true, idle: false },
    { state: 5, intent: false, idle: true },
    { state: -1, intent: false, idle: true },
    { state: 2, intent: true, idle: true },
  ])('ticks a hidden player in state $state (play intent $intent) idly: $idle', (c) => {
    const h = readyHost(5);
    ytState.setYtAutoplayIntent(c.intent);
    h.setState(c.state);
    h.setVisibility(true);
    vi.advanceTimersByTime(UI_LOOP_INTERVAL_MS);
    h.takeTicks();
    vi.advanceTimersByTime(4 * IDLE_INTERVAL_MS);
    expect(h.takeTicks()).toBe(c.idle ? 4 : (4 * IDLE_INTERVAL_MS) / UI_LOOP_INTERVAL_MS);
  });

  it('never revives a stopped UI loop when pacing it', () => {
    const h = readyHost(2);
    h.emit(2);
    h.setVisibility(true);
    vi.advanceTimersByTime(UI_LOOP_INTERVAL_MS);
    stopAllMedia({ silent: true, cancelInFlight: true });
    expect(getManagedTimer('youtubeUILoop')).toBeNull();
    h.setVisibility(false);
    expect(getManagedTimer('youtubeUILoop')).toBeNull();
  });

  it('shares one getVideoData() read per host tick, including the title poll', () => {
    const h = readyHost(2);
    h.emit(2);
    const reads = vi.mocked(h.player.getVideoData);
    for (let tick = 0; tick < VIDEO_DATA_POLL_EVERY_NTH_TICK; tick += 1) {
      reads.mockClear();
      updateYouTubeUIForTests();
      // The host title sync and the every-Nth-tick metadata poll read it once.
      expect(reads).toHaveBeenCalledOnce();
    }
    expect(h.takeTicks()).toBe(VIDEO_DATA_POLL_EVERY_NTH_TICK);
  });
});
