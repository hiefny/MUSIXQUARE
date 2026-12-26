/**
 * @vitest-environment jsdom
 *
 * Regression tests for YouTube stale-async guards.
 *
 * The YT→YT reuse path deliberately skips stopYouTubeMode (gesture
 * preservation), which is the timer-clear owner for the scrape poll, the
 * playlist snapshot, and the first-track fisher. Those tasks must be canceled
 * or identity-guarded across a track switch so they cannot reload the current
 * track or write a new player's list under the prior playlist ID. Likewise,
 * onYouTubePlayerError needs the same mode and video-identity gates as its
 * state-change sibling so an abandoned video's late error cannot advance the
 * active room playlist.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { MSG } from '../../core/constants.ts';
import {
  IOS_WATCHDOG_MS,
  UNAVAILABLE_STUCK_THRESHOLD_MS,
  YOUTUBE_PRIME_VIDEO_ID,
} from '../constants.ts';
import { log } from '../../core/log.ts';
import { setManagedTimer } from '../../core/timers.ts';
import { showToast } from '../../ui/toast.ts';
import { broadcast } from '../../network/peer.ts';
import { broadcastSystemMessage } from '../../chat/protocol.ts';
import {
  setPlaybackFilePlaying,
  setPlaybackTrackMeta,
  setPlaybackYouTubePaused,
  setPlaybackYouTubePlaying,
} from '../../player/ownership.ts';
import type { DataConnection, PlaylistItem, QueueItemId, TrackMeta } from '../../types/index.ts';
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

// This suite exercises the persistent-player and gesture-gate paths that are
// specific to iOS WebKit. Other YouTube suites retain the default jsdom
// (non-iOS) platform, so both branches remain covered.
vi.mock('../../core/platform.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/platform.ts')>()),
  IS_IOS: true,
  IS_ANDROID: false,
}));

vi.mock('../../i18n/index.ts', () => ({
  t: vi.fn((key: string) => key),
}));

vi.mock('../../core/timers.ts', () => ({
  setManagedTimer: vi.fn(),
  clearManagedTimer: vi.fn(),
  getManagedTimer: vi.fn(() => null),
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

vi.mock('../sync.ts', () => ({
  broadcastYouTubeSync: vi.fn(),
  guestRendezvousSync: vi.fn(() => ({ status: 'not-ready' })),
  isGuestYouTubeTransitionPending: vi.fn(() => false),
  invalidateGuestYouTubeTimeline: vi.fn(),
  resetAdDetection: vi.fn(),
  initYouTubeSync: vi.fn(),
  resetYouTubeSyncState: vi.fn(),
  suppressDriftUntil: vi.fn(),
}));

vi.mock('../standard-host-manual-offset-gate.ts', () => ({
  adoptPendingManualOffsetInput: vi.fn(),
  afterStandardHostManualOffsetTransaction: vi.fn(() => true),
  cancelStandardHostManualOffsetTransaction: vi.fn(() => false),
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

const setManagedTimerMock = vi.mocked(setManagedTimer);
/** The reason stays readable, whatever the next track says. */
const KEEP = { keepReadable: true };
const showToastMock = vi.mocked(showToast);
const broadcastMock = vi.mocked(broadcast);
const broadcastSystemMessageMock = vi.mocked(broadcastSystemMessage);

/** Latest registered callback for a managed timer name (timers are mocked —
 *  poll/timeout steps must be driven manually). */
function lastTimerCallback(name: string): (() => void) | undefined {
  const calls = setManagedTimerMock.mock.calls.filter(([timerName]) => timerName === name);
  return calls.length > 0 ? calls[calls.length - 1][1] : undefined;
}

function timerArmCount(name: string): number {
  return setManagedTimerMock.mock.calls.filter(([timerName]) => timerName === name).length;
}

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

function wireStopAllMediaChain(): void {
  bus.on('player:stop-all-media', () => {
    bus.emit('youtube:stop-mode', { silent: false });
  });
}

beforeEach(async () => {
  resetState();
  bus.clear();
  vi.clearAllMocks();
  zeroStartFacade.inFlight = false;
  zeroStartFacade.active = false;
  zeroStartFacade.handlePlayerState.mockReset();
  zeroStartFacade.handlePlayerState.mockReturnValue(false);
  // mockReset() restores each factory reader of the facade flags above after
  // a row routed it to a real controller.
  const zeroStartModule = await import('../zero-start.ts');
  vi.mocked(zeroStartModule.isYouTubeZeroStartInFlight).mockReset();
  vi.mocked(zeroStartModule.isYouTubeZeroStartProtocolActive).mockReset();
  // iframe.ts asks the start ledger (start-ownership.ts), which holds only the
  // claims player.ts registers when it loads, as src/app.ts loads it at
  // startup. Most rows import player.ts lazily, and the ledger keeps its
  // claims between rows, so without this a row that never imports player.ts
  // (the zero-start iframe projection barrier rows) read the facades above
  // only when an earlier row had loaded it. Every row now starts with the
  // claims player.ts registers over these facades, whatever ran before it.
  await import('../player.ts');
  const stateMod = await import('../_state.ts');
  stateMod.resetYouTubeModuleState();
  // resetYouTubeModuleState() leaves the local-pause flag to
  // resetYouTubeSyncState(), which this file mocks out with sync.ts.
  stateMod.setLocalYouTubePaused(false);
  (await import('../refused-videos.ts')).forgetRefusedVideos();

  const wrapper = document.createElement('div');
  wrapper.className = 'video-wrapper';
  const container = document.createElement('div');
  container.id = 'youtube-player-container';
  const playerDiv = document.createElement('div');
  playerDiv.id = 'youtube-player';
  container.appendChild(playerDiv);
  wrapper.appendChild(container);
  document.body.appendChild(wrapper);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  delete (window as unknown as { YT?: unknown }).YT;
  delete (window as unknown as { onYouTubeIframeAPIReady?: unknown }).onYouTubeIframeAPIReady;
});

/** Host-side scrape load: mode youtube, no hostConn, playlistId present. */
async function startHostScrapeLoad(
  handlePlayer: YouTubePlayerInstance,
  playlistId: string,
): Promise<YtTestHandle> {
  const { loadYouTubeVideo } = await import('../iframe.ts');
  const handle = installYtNamespace(handlePlayer);
  setPlaybackYouTubePlaying();
  wireStopAllMediaChain();
  loadYouTubeVideo(null, playlistId, false, 0);
  return handle;
}

// ─── Scrape poll supersession ──────────────────────────────────────────────

describe('IFrame runtime readiness identity', () => {
  it('keeps the player when its position cannot be read for a while', async () => {
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const { initYouTube } = await import('../player.ts');
    initYouTube();
    wireStopAllMediaChain();
    const item: PlaylistItem = {
      queueItemId: QUEUE_ITEM_ID,
      type: 'youtube',
      name: 'Recoverable video',
      videoId: 'recoverVid1',
      playlistId: null,
    };
    setState('playlist.items', [item]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setPlaybackTrackMeta({ ...item, title: item.name } as TrackMeta);
    const player = createMockYtPlayer();
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: item.videoId! });
    const handle = installYtNamespace(player);
    loadYouTubeVideo(item.videoId, null, true, 0);
    handle.fireReady();
    handle.fireStateChange(1);
    const tick = lastTimerCallback('youtubeUILoop')!;
    vi.mocked(player.getCurrentTime).mockImplementation(() => {
      throw new Error('unreadable iframe');
    });

    for (let attempt = 0; attempt < 6; attempt += 1) tick();

    expect(player.destroy).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBe('youtube');
  });

  it('does not expose the synchronous player facade as ready before onReady', async () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const { isYtPlayerReady } = await import('../_state.ts');
    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();

    loadYouTubeVideo('readyEpoch1', null, false, 0);
    expect(isYtPlayerReady()).toBe(false);

    handle.fireReady();
    expect(isYtPlayerReady()).toBe(true);
  });

  it('keeps a successor load guarded while a shared API attempt flushes its stale predecessor', async () => {
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const { isYtLoadInProgress } = await import('../_state.ts');
    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();

    loadYouTubeVideo('staleLoad01', null, false, 0);
    loadYouTubeVideo('freshLoad02', null, false, 0);

    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    const script = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]',
    );
    expect(script).not.toBeNull();

    script!.dispatchEvent(new Event('load'));

    // The stale task runs first, but only the successor owns this shared flag.
    expect(isYtLoadInProgress()).toBe(true);

    handle.fireReady();
    expect(isYtLoadInProgress()).toBe(false);
  });

  it.each([
    { capabilities: [] as const, label: 'ordinary member' },
    { capabilities: ['playback.control'] as const, label: 'authorized controller' },
  ])('reports YouTube readiness independently for a PRO $label', async ({ capabilities }) => {
    const player = createMockYtPlayer();
    installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [...capabilities],
    });
    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    const buttonStates: boolean[] = [];
    bus.on('ui:play-btn-state', (enabled) => buttonStates.push(enabled));

    loadYouTubeVideo('readyEpoch2', null, false, 0);

    expect(buttonStates.at(-1)).toBe(true);
  });

  it('applies caption policy only to the current player while YouTube mode is active', async () => {
    const setOption = vi.fn();
    const player = {
      ...createMockYtPlayer(),
      getOptions: vi.fn((module?: string) => (module ? ['track', 'fontSize'] : ['captions'])),
      getOption: vi.fn(() => ({ languageCode: 'en' })),
      setOption,
    } satisfies YouTubePlayerInstance;
    const staleSetOption = vi.fn();
    const stalePlayer = {
      ...createMockYtPlayer(),
      getOptions: vi.fn((module?: string) => (module ? ['track', 'fontSize'] : ['captions'])),
      getOption: vi.fn(() => ({ languageCode: 'ko' })),
      setOption: staleSetOption,
    } satisfies YouTubePlayerInstance;
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();

    loadYouTubeVideo('captionVid1', null, false, 0);
    handle.fireApiChange();
    expect(setOption).toHaveBeenCalledWith('captions', 'track', {});
    expect(setOption).toHaveBeenCalledWith('captions', 'fontSize', -1);

    handle.fireApiChange(stalePlayer);
    expect(staleSetOption).not.toHaveBeenCalled();

    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'captionVid2' });
    setPlaybackFilePlaying();
    handle.fireApiChange();
    expect(setOption).toHaveBeenCalledTimes(2);
  });
});

describe('autoplay-policy recovery', () => {
  it.each([
    ['CUED', 5],
    ['UNSTARTED', -1],
  ])(
    'does not gate or classify an intentional %s iOS pause before play is requested',
    async (_stateName, intentionalPausedState) => {
      const player = createMockYtPlayer(['firstVideo1', 'secondVideo']);
      vi.mocked(player.getPlayerState!).mockReturnValue(intentionalPausedState);
      vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'firstVideo1' });
      const handle = installYtNamespace(player);
      const { loadYouTubeVideo } = await import('../iframe.ts');

      setPlaybackYouTubePlaying();
      wireStopAllMediaChain();
      setState('playlist.items', [
        {
          queueItemId: QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'Manual-start playlist',
          videoId: 'firstVideo1',
          playlistId: 'PL_MANUAL',
        } as unknown as PlaylistItem,
      ]);
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      setState('youtube.subItemsMap', {
        PL_MANUAL: {
          ids: ['firstVideo1', 'secondVideo'],
          titles: ['First', 'Second'],
        },
      });

      const now = vi.spyOn(Date, 'now');
      now.mockReturnValue(20_000);
      loadYouTubeVideo('firstVideo1', null, false, 0);
      handle.fireReady();
      const uiTick = lastTimerCallback('youtubeUILoop');
      expect(uiTick).toBeTypeOf('function');

      const tryNext = vi.fn();
      const nextTrack = vi.fn();
      bus.on('youtube:try-next-internal', tryNext);
      bus.on('playlist:next-track', nextTrack);

      uiTick?.();
      now.mockReturnValue(20_000 + UNAVAILABLE_STUCK_THRESHOLD_MS + IOS_WATCHDOG_MS + 1);
      uiTick?.();

      expect(document.getElementById('youtube-ios-sync-overlay')).toBeNull();
      expect(tryNext).not.toHaveBeenCalled();
      expect(nextTrack).not.toHaveBeenCalled();
      expect(getState('youtube.currentSubIndex')).toBe(0);
    },
  );

  it('turns a persistently CUED iOS play attempt into a tap gate before unavailable recovery can advance it', async () => {
    const player = createMockYtPlayer(['firstVideo1', 'secondVideo']);
    vi.mocked(player.getPlayerState!).mockReturnValue(5);
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'firstVideo1' });
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const { setYtAutoplayIntent } = await import('../_state.ts');

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Indexed playlist',
        videoId: 'firstVideo1',
        playlistId: 'PL_INDEXED',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setState('youtube.subItemsMap', {
      PL_INDEXED: {
        ids: ['firstVideo1', 'secondVideo'],
        titles: ['First', 'Second'],
      },
    });

    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(10_000);
    loadYouTubeVideo('firstVideo1', null, false, 0);
    handle.fireReady();
    setYtAutoplayIntent(true);
    const uiTick = lastTimerCallback('youtubeUILoop');
    expect(uiTick).toBeTypeOf('function');

    const tryNext = vi.fn();
    const nextTrack = vi.fn();
    bus.on('youtube:try-next-internal', tryNext);
    bus.on('playlist:next-track', nextTrack);

    uiTick?.();
    now.mockReturnValue(10_000 + IOS_WATCHDOG_MS + 1);
    uiTick?.();

    expect(document.getElementById('youtube-ios-sync-overlay')).not.toBeNull();
    expect(getState('youtube.currentSubIndex')).toBe(0);

    // Even after the generic unavailable threshold, the visible policy gate
    // owns this stall and must protect the selected first item from #2.
    now.mockReturnValue(10_000 + UNAVAILABLE_STUCK_THRESHOLD_MS + IOS_WATCHDOG_MS + 2);
    uiTick?.();
    expect(tryNext).not.toHaveBeenCalled();
    expect(nextTrack).not.toHaveBeenCalled();
    expect(getState('youtube.currentSubIndex')).toBe(0);
  });

  it('keeps the first indexed playlist video selected and asks for a tap when scripted play is blocked', async () => {
    const player = createMockYtPlayer(['firstVideo1', 'secondVideo']);
    vi.mocked(player.getPlayerState!).mockReturnValue(-1);
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'firstVideo1' });
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const { setYtAutoplayIntent } = await import('../_state.ts');

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Indexed playlist',
        videoId: 'firstVideo1',
        playlistId: 'PL_INDEXED',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setState('youtube.subItemsMap', {
      PL_INDEXED: {
        ids: ['firstVideo1', 'secondVideo'],
        titles: ['First', 'Second'],
      },
    });

    // Mirrors the post-indexing handoff: the native playlist indexer has
    // resolved IDs and playback is forced to the first concrete video.
    loadYouTubeVideo('firstVideo1', null, false, 0);
    // The rendezvous/zero-start owner has now committed to scripted playback.
    // A policy block before this point is only a harmless cue/indexing event;
    // after this point it needs one explicit user gesture.
    setYtAutoplayIntent(true);

    const tryNext = vi.fn();
    const nextTrack = vi.fn();
    bus.on('youtube:try-next-internal', tryNext);
    bus.on('playlist:next-track', nextTrack);
    showToastMock.mockClear();
    broadcastSystemMessageMock.mockClear();

    handle.fireAutoplayBlocked();

    const gate = document.getElementById('youtube-ios-sync-overlay');
    expect(gate).toBeInstanceOf(HTMLButtonElement);
    expect((gate as HTMLButtonElement | null)?.type).toBe('button');
    expect(gate?.getAttribute('aria-label')).toBe('youtube.tap_to_play');
    expect(gate?.getAttribute('data-i18n-aria-label')).toBe('youtube.tap_to_play');
    const pill = gate?.querySelector(':scope > span.dialog-primary');
    expect(pill?.textContent).toBe('youtube.tap_to_play');
    // The key sits beside the icon: it replaces its own element's whole text.
    expect(pill?.querySelector(':scope > [data-i18n="youtube.tap_to_play"]')).not.toBeNull();
    expect(pill?.hasAttribute('style')).toBe(false);
    const icon = pill?.querySelector('svg');
    expect(icon?.getAttribute('fill')).toBe('currentColor');
    expect(icon?.getAttribute('width')).toBe('20');
    expect(icon?.getAttribute('height')).toBe('20');
    expect(icon?.getAttribute('viewBox')).toBe('0 0 24 24');
    // The gate covers the video and centres its pill.
    const layout = (gate as HTMLButtonElement).style;
    expect({
      position: layout.position,
      top: layout.top,
      left: layout.left,
      width: layout.width,
      height: layout.height,
      padding: layout.padding,
      display: layout.display,
      alignItems: layout.alignItems,
      justifyContent: layout.justifyContent,
    }).toEqual({
      position: 'absolute',
      top: '0px',
      left: '0px',
      width: '100%',
      height: '100%',
      padding: '0px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    });
    expect(getState('youtube.currentSubIndex')).toBe(0);
    expect(getState('playlist.currentQueueItemId')).toBe(QUEUE_ITEM_ID);
    expect(tryNext).not.toHaveBeenCalled();
    expect(nextTrack).not.toHaveBeenCalled();
    expect(showToastMock).not.toHaveBeenCalledWith('youtube.video_unavailable');
    expect(broadcastSystemMessageMock).not.toHaveBeenCalledWith('youtube.video_unavailable');

    // A canonical pause must remove the stale shield. If a later scripted
    // PLAY is blocked again, the same occurrence can recreate the gate.
    handle.fireStateChange(2);
    expect(document.getElementById('youtube-ios-sync-overlay')).toBeNull();
    handle.fireAutoplayBlocked();
    expect(document.getElementById('youtube-ios-sync-overlay')).not.toBeNull();

    vi.mocked(player.playVideo!).mockClear();
    vi.mocked(player.pauseVideo!).mockClear();
    document.getElementById('youtube-ios-sync-overlay')?.click();

    // Host tap: synchronously acquire the iframe gesture with play/pause,
    // dismiss the gate, then retry the selected first video in-place.
    expect(player.playVideo).toHaveBeenCalledTimes(2);
    expect(player.pauseVideo).toHaveBeenCalledTimes(1);
    expect(document.getElementById('youtube-ios-sync-overlay')).toBeNull();
    expect(getState('youtube.currentSubIndex')).toBe(0);
    expect(tryNext).not.toHaveBeenCalled();
    expect(nextTrack).not.toHaveBeenCalled();
  });

  it('opens Main for the prompt only after a press on that row in the Playlist tab', async () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState!).mockReturnValue(-1);
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'firstVideo1' });
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const { notePressedRow, setYtAutoplayIntent } = await import('../_state.ts');
    document.body.insertAdjacentHTML('beforeend', '<div id="tab-playlist" class="active"></div>');
    const playlistTab = document.getElementById('tab-playlist')!;

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      { queueItemId: QUEUE_ITEM_ID, type: 'youtube', name: 'Video', videoId: 'firstVideo1' },
    ] as unknown as PlaylistItem[]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    const switchTab = vi.fn();
    bus.on('ui:switch-tab', switchTab);
    const block = (): void => {
      loadYouTubeVideo('firstVideo1', null, false, 0);
      setYtAutoplayIntent(true);
      handle.fireAutoplayBlocked();
      expect(document.getElementById('youtube-ios-sync-overlay')).not.toBeNull();
    };

    // Nobody pressed a row here: another device or the track before chose it.
    block();
    // The pressed video played, and only a later start was refused.
    notePressedRow(QUEUE_ITEM_ID);
    handle.fireStateChange(1);
    block();
    notePressedRow(SECOND_QUEUE_ITEM_ID);
    block();
    expect(switchTab).not.toHaveBeenCalled();

    notePressedRow(QUEUE_ITEM_ID);
    block();
    expect(switchTab).toHaveBeenCalledExactlyOnceWith('play');
    // One press opens Main once. Whoever goes back to the playlist stays there.
    handle.fireAutoplayBlocked();
    block();
    expect(switchTab).toHaveBeenCalledOnce();

    // The prompt is already in sight.
    playlistTab.classList.remove('active');
    notePressedRow(QUEUE_ITEM_ID);
    block();
    expect(switchTab).toHaveBeenCalledOnce();
    playlistTab.remove();
  });

  it('times each wanted start afresh, without forgetting a stuck one that buffers', async () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState!).mockReturnValue(-1);
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'firstVideo1' });
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const { setYtAutoplayIntent } = await import('../_state.ts');

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('network.hostConn', { peer: 'gate-host', open: true } as DataConnection);
    setState('playlist.items', [
      { queueItemId: QUEUE_ITEM_ID, type: 'youtube', name: 'Video', videoId: 'firstVideo1' },
    ] as unknown as PlaylistItem[]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(10_000);
    loadYouTubeVideo('firstVideo1', null, false, 0);
    handle.fireReady();
    const uiTick = lastTimerCallback('youtubeUILoop');
    const gate = () => document.getElementById('youtube-ios-sync-overlay');

    setYtAutoplayIntent(true);
    uiTick?.();
    // The host pauses before this video ever started, then plays it again.
    setYtAutoplayIntent(false);
    now.mockReturnValue(10_000 + IOS_WATCHDOG_MS + 1);
    setYtAutoplayIntent(true);
    uiTick?.();
    expect(gate()).toBeNull();

    // A buffering flicker inside this start does not restart its clock.
    vi.mocked(player.getPlayerState!).mockReturnValue(3);
    now.mockReturnValue(10_000 + IOS_WATCHDOG_MS * 1.5);
    uiTick?.();
    vi.mocked(player.getPlayerState!).mockReturnValue(-1);
    now.mockReturnValue(10_000 + IOS_WATCHDOG_MS * 2 + 2);
    uiTick?.();
    expect(gate()).not.toBeNull();
  });

  it("aligns a guest's gate tap as a play prompt and shows the gate again if play stays blocked", async () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState!).mockReturnValue(-1);
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'firstVideo1' });
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const { setYtAutoplayIntent } = await import('../_state.ts');
    const { guestRendezvousSync } = await import('../sync.ts');

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('network.hostConn', { peer: 'gate-host', open: true } as DataConnection);
    setState('playlist.items', [
      { queueItemId: QUEUE_ITEM_ID, type: 'youtube', name: 'Video', videoId: 'firstVideo1' },
    ] as unknown as PlaylistItem[]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('firstVideo1', null, false, 0);
    setYtAutoplayIntent(true);
    handle.fireAutoplayBlocked();
    vi.mocked(guestRendezvousSync).mockClear();

    document.getElementById('youtube-ios-sync-overlay')?.click();
    expect(document.getElementById('youtube-ios-sync-overlay')).toBeNull();
    expect(guestRendezvousSync).toHaveBeenCalledExactlyOnceWith({ playPrompt: true });

    handle.fireAutoplayBlocked();
    expect(document.getElementById('youtube-ios-sync-overlay')).not.toBeNull();
  });

  it('uses a PRO gate tap only to unlock the iframe before rejoining the server timeline', async () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState!).mockReturnValue(5);
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'proVideo001' });
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const { setYtAutoplayIntent } = await import('../_state.ts');

    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'PRO playlist entry',
        videoId: 'proVideo001',
        playlistId: 'PL_PRO',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);

    loadYouTubeVideo('proVideo001', null, false, 0);
    setYtAutoplayIntent(true);

    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    handle.fireAutoplayBlocked();
    expect(document.getElementById('youtube-ios-sync-overlay')).not.toBeNull();

    vi.mocked(player.playVideo!).mockClear();
    vi.mocked(player.pauseVideo!).mockClear();
    document.getElementById('youtube-ios-sync-overlay')?.click();

    // The synchronous pair captures WebKit's gesture for this endpoint.
    // Canonical playback still comes from the PRO server rejoin path, so
    // there must be no second direct local play command.
    expect(player.playVideo).toHaveBeenCalledTimes(1);
    expect(player.pauseVideo).toHaveBeenCalledTimes(1);
    expect(rejoin).toHaveBeenCalledOnce();
    expect(rejoin).toHaveBeenCalledWith({
      reason: 'media-session-play',
      mode: 'youtube',
    });
    expect(document.getElementById('youtube-ios-sync-overlay')).toBeNull();
  });

  it('asks a never-primed PRO iOS endpoint for one tap, then lets that iframe prepare', async () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState!).mockReturnValue(5);
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'proVideo001' });
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo, prepareYouTubeAuthorityOccurrence } = await import('../iframe.ts');
    const { isYtPrimed } = await import('../_state.ts');

    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'PRO late join',
        videoId: 'proVideo001',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('proVideo001', null, false, 0);
    handle.fireReady();
    expect(isYtPrimed()).toBe(false);

    const request = {
      authorityKey: 'snapshot-restore',
      queueItemId: QUEUE_ITEM_ID as never,
      videoId: 'proVideo001',
      subIndex: 0,
      positionSeconds: 42,
    };
    // A refused scripted start used to fail silently; the participant now
    // gets the explicit tap gate that can unlock this exact iframe.
    await expect(prepareYouTubeAuthorityOccurrence(request)).resolves.toEqual({
      ready: false,
      reason: 'audio-locked',
    });
    expect(document.getElementById('youtube-ios-sync-overlay')).not.toBeNull();

    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    document.getElementById('youtube-ios-sync-overlay')?.click();
    expect(rejoin).toHaveBeenCalledOnce();

    // The tap is the unlock proof even though WebKit never reported a prime
    // PLAYING, so the canonical rejoin can arm this iframe.
    expect(isYtPrimed()).toBe(false);
    await expect(prepareYouTubeAuthorityOccurrence(request)).resolves.not.toEqual(
      expect.objectContaining({ reason: 'audio-locked' }),
    );
    expect(document.getElementById('youtube-ios-sync-overlay')).toBeNull();
  });
});

describe('scrape poll supersession (F-2401)', () => {
  it('a stale scrape poll step must not touch the player after the load was superseded', async () => {
    const player = createMockYtPlayer([]);
    const handle = await startHostScrapeLoad(player, 'PL_A');

    // CUED during scrape → first poll step runs inline, next step scheduled.
    handle.fireStateChange(5);
    const stalePoll = lastTimerCallback('yt-scrape-poll');
    expect(stalePoll).toBeDefined();

    // Supersede: YT→YT switch to a plain video (reuse path — no scrape armed).
    const { loadYouTubeVideo } = await import('../iframe.ts');
    vi.mocked(player.pauseVideo!).mockClear();
    vi.mocked(player.stopVideo!).mockClear();
    loadYouTubeVideo('vidB000000B', null, false, 0);
    expect(player.loadVideoById).toHaveBeenCalledWith('vidB000000B');
    expect(player.pauseVideo).toHaveBeenCalledOnce();
    expect(player.stopVideo).not.toHaveBeenCalled();

    // The stale chain must die at its identity guard: no player reads, no
    // _finishScrape (which would loadVideoById+playVideo the current track),
    // no rescheduling.
    vi.mocked(player.getPlaylist!).mockClear();
    vi.mocked(player.loadVideoById!).mockClear();
    vi.mocked(player.playVideo!).mockClear();
    const armsBefore = timerArmCount('yt-scrape-poll');
    stalePoll!();
    expect(player.getPlaylist).not.toHaveBeenCalled();
    expect(player.loadVideoById).not.toHaveBeenCalled();
    expect(player.playVideo).not.toHaveBeenCalled();
    expect(timerArmCount('yt-scrape-poll')).toBe(armsBefore);
  });

  it('a live (non-superseded) scrape poll still completes and applies the scrape', async () => {
    const player = createMockYtPlayer(['subA1AAAAAA', 'subA2AAAAAA']);
    const handle = await startHostScrapeLoad(player, 'PL_A');
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Row A',
        playlistId: 'PL_A',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);

    handle.fireStateChange(5);
    // Poll 1 scheduled with prevCount=2 → poll 2 stabilizes and finishes.
    lastTimerCallback('yt-scrape-poll')!();
    expect(player.loadVideoById).toHaveBeenCalledWith('subA1AAAAAA', 0);
    expect((getState('youtube.subItemsMap') || {})['PL_A']?.ids).toEqual([
      'subA1AAAAAA',
      'subA2AAAAAA',
    ]);
  });
});

// ─── YT→YT reuse cancels the pending seek-play timer ───────────────────────

describe('YT→YT reuse timer cleanup (F-2407)', () => {
  it('clears yt-seek-play on the reuse branch so a stale delayed play cannot fire against the new video', async () => {
    const { clearManagedTimer } = await import('../../core/timers.ts');
    const clearMock = vi.mocked(clearManagedTimer);
    const player = createMockYtPlayer([]);

    // First load establishes the player (non-reuse construct path).
    await startHostScrapeLoad(player, 'PL_A');
    clearMock.mockClear();

    // YT→YT switch to a plain video → skip-teardown reuse branch (player kept).
    const { loadYouTubeVideo } = await import('../iframe.ts');
    loadYouTubeVideo('vidB000000B', null, false, 0);
    expect(player.loadVideoById).toHaveBeenCalledWith('vidB000000B');

    // The reuse branch must cancel the pending seek-play timer — parity with
    // stopYouTubeMode — so a delayed playVideo scheduled for the outgoing
    // video cannot fire against vidB. The pending clock action is retired by
    // resetYouTubeSyncState (cancelClockAction), which this suite mocks; the
    // adoptResidentYouTubeOccurrence row in youtube-timer-owner-queries.test.ts
    // pins that with the real sync.ts.
    expect(clearMock).toHaveBeenCalledWith('yt-seek-play');
  });
});

// ─── Snapshot / fisher fire-time pid identity ──────────────────────────────

describe('playlist snapshot pid identity (F-2401)', () => {
  async function armSnapshotForPidA(player: YouTubePlayerInstance): Promise<YtTestHandle> {
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const handle = installYtNamespace(player);
    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('player.currentTrackMeta', {
      name: 'Row A',
      playlistId: 'PL_A',
    } as unknown as TrackMeta);
    loadYouTubeVideo(null, 'PL_A', false, 0);
    handle.fireReady(); // arms 'yt-playlist-snapshot' + 'yt-first-track-fisher' for PL_A
    return handle;
  }

  it('a snapshot firing after the track changed must not write or broadcast under the old pid', async () => {
    const player = createMockYtPlayer(['c1CCCCCCCCC', 'c2CCCCCCCCC']);
    await armSnapshotForPidA(player);
    const snapshotCb = lastTimerCallback('yt-playlist-snapshot');
    expect(snapshotCb).toBeDefined();

    // Track switched (YT→YT reuse keeps the player; timers were armed for PL_A).
    setState('player.currentTrackMeta', {
      name: 'Row C',
      playlistId: 'PL_C',
    } as unknown as TrackMeta);

    broadcastMock.mockClear();
    snapshotCb!();
    expect((getState('youtube.subItemsMap') || {})['PL_A']).toBeUndefined();
    expect(broadcastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.YOUTUBE_PLAYLIST_INFO }),
    );
  });

  it('a snapshot for the still-current pid keeps working (positive control)', async () => {
    const player = createMockYtPlayer(['a1AAAAAAAAA', 'a2AAAAAAAAA']);
    await armSnapshotForPidA(player);
    const snapshotCb = lastTimerCallback('yt-playlist-snapshot');

    broadcastMock.mockClear();
    snapshotCb!();
    expect((getState('youtube.subItemsMap') || {})['PL_A']?.ids).toEqual([
      'a1AAAAAAAAA',
      'a2AAAAAAAAA',
    ]);
    expect(broadcastMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.YOUTUBE_PLAYLIST_INFO, playlistId: 'PL_A' }),
    );
  });

  it('a changed snapshot preserves cached titles by video ID before broadcasting', async () => {
    const player = createMockYtPlayer(['a2AAAAAAAAA', 'a3AAAAAAAAA', 'a1AAAAAAAAA']);
    await armSnapshotForPidA(player);
    setState('youtube.subItemsMap', {
      PL_A: { ids: ['a1AAAAAAAAA', 'a2AAAAAAAAA'], titles: ['Title A1', 'Title A2'] },
    });

    broadcastMock.mockClear();
    lastTimerCallback('yt-playlist-snapshot')!();

    expect(getState('youtube.subItemsMap')['PL_A']?.titles).toEqual(['Title A2', '', 'Title A1']);
    expect(broadcastMock).toHaveBeenCalledWith({
      type: MSG.YOUTUBE_PLAYLIST_INFO,
      playlistId: 'PL_A',
      ids: ['a2AAAAAAAAA', 'a3AAAAAAAAA', 'a1AAAAAAAAA'],
      titles: ['Title A2', '', 'Title A1'],
    });
  });

  it('a first-track fisher firing after the track changed must not write under the old pid', async () => {
    const player = createMockYtPlayer([]);
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'cFirstCCCCC' });
    await armSnapshotForPidA(player);
    const fisherCb = lastTimerCallback('yt-first-track-fisher');
    expect(fisherCb).toBeDefined();

    setState('player.currentTrackMeta', {
      name: 'Row C',
      playlistId: 'PL_C',
    } as unknown as TrackMeta);

    fisherCb!();
    expect((getState('youtube.subItemsMap') || {})['PL_A']).toBeUndefined();
  });
});

// ─── onYouTubePlayerError gating ───────────────────────────────────────────

describe('onYouTubePlayerError supersession gates (F-2402)', () => {
  async function createPlayerInYouTubeMode(player: YouTubePlayerInstance): Promise<YtTestHandle> {
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const handle = installYtNamespace(player);
    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    loadYouTubeVideo('vidA000000A', null, false, 0);
    return handle;
  }

  async function createCompensatedHostEnd() {
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState).mockReturnValue(0);
    vi.mocked(player.getCurrentTime).mockReturnValue(120);
    vi.mocked(player.getDuration).mockReturnValue(120);
    vi.mocked(player.getPlaylistIndex!).mockReturnValue(-1);
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'A',
        videoId: 'vidA000000A',
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    const handle = await createPlayerInYouTubeMode(player);
    setState('network.appRole', 'host');
    setState('network.sessionCode', '123456');
    setState('setup.sessionStarted', true);
    setPlaybackYouTubePlaying();
    const offsets = await import('../local-offset.ts');
    offsets.recordStandardHostYouTubeAutomaticOffset(0.25);
    setState('sync.youtubeCoordinatorAppliedOffset', 0.25);
    return { player, handle, offsets };
  }

  it('keeps a pending local start playing before its timer exists while UI follows canonical time', async () => {
    const { player, handle, offsets } = await createCompensatedHostEnd();
    vi.mocked(player.getPlayerState).mockReturnValue(2);
    vi.mocked(player.getCurrentTime).mockReturnValue(0);
    const timeUpdate = vi.fn();
    bus.on('ui:time-update', timeUpdate);
    offsets.setStandardHostYouTubeLocalStartTimelineReader(() => 0.5);
    broadcastMock.mockClear();
    try {
      handle.fireStateChange(2);
      expect(getState('playback.activity')).toBe('playing');
      expect(broadcastMock).not.toHaveBeenCalled();
      (await import('../iframe.ts')).updateYouTubeUIForTests();
      expect(getState('playback.activity')).toBe('playing');
      expect(timeUpdate.mock.lastCall?.slice(2)).toEqual([0.5, 120, undefined]);
      expect(broadcastMock).not.toHaveBeenCalled();
    } finally {
      offsets.setStandardHostYouTubeLocalStartTimelineReader(null);
    }
    handle.fireStateChange(2);
    expect(getState('playback.activity')).toBe('paused');
  });

  it.each([0, 2])(
    'holds automatic output ENDED until canonical end exactly once (repeat %s)',
    async (repeatMode) => {
      let monotonicNow = 10_000;
      vi.spyOn(performance, 'now').mockImplementation(() => monotonicNow);
      const { player, handle, offsets } = await createCompensatedHostEnd();
      setState('playlist.repeatMode', repeatMode);
      const next = vi.fn();
      const repeat = vi.fn();
      const manual = vi.fn();
      bus.on('playlist:next-track', next);
      bus.on('youtube:auto-play', repeat);
      bus.on('youtube:set-coordinator-manual-offset', manual);
      handle.fireStateChange(0);
      handle.fireStateChange(0);
      const timer = offsets.STANDARD_HOST_YOUTUBE_END_HOLD_TIMER;
      const release = lastTimerCallback(timer)!;
      expect(release).toBeTypeOf('function');
      expect(timerArmCount(timer)).toBe(1);
      expect(setManagedTimerMock.mock.calls.find(([name]) => name === timer)?.[2]).toBe(250);
      expect(offsets.isStandardHostYouTubeEndHoldActive()).toBe(true);
      expect(offsets.toCanonicalYouTubeTime(120, 120)).toBeCloseTo(119.75);
      expect(next).not.toHaveBeenCalled();
      expect(repeat).not.toHaveBeenCalled();
      expect(manual).not.toHaveBeenCalled();
      expect(player.playVideo).not.toHaveBeenCalled();
      monotonicNow += 100;
      release();
      expect(offsets.toCanonicalYouTubeTime(120, 120)).toBeCloseTo(119.85);
      expect(next).not.toHaveBeenCalled();
      expect(repeat).not.toHaveBeenCalled();
      monotonicNow += 150;
      lastTimerCallback(timer)?.();
      release();
      handle.fireStateChange(0);
      expect(next).toHaveBeenCalledTimes(repeatMode === 0 ? 1 : 0);
      expect(repeat).toHaveBeenCalledTimes(repeatMode === 2 ? 1 : 0);
      expect(offsets.isStandardHostYouTubeEndHoldActive()).toBe(false);
      expect(offsets.getStandardHostYouTubeAutomaticOffset()).toBe(0);
      expect(getState('sync.youtubeCoordinatorAppliedOffset')).toBe(0);
    },
  );

  it.each([
    'pause',
    'seek',
    'stop',
    'session',
    'queue',
    'subindex',
    'video',
    'player',
    'guest',
    'load',
  ] as const)('does not release a compensated host end after %s invalidates it', async (change) => {
    let monotonicNow = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => monotonicNow);
    const { player, handle, offsets } = await createCompensatedHostEnd();
    const next = vi.fn();
    bus.on('playlist:next-track', next);
    handle.fireStateChange(0);
    const release = lastTimerCallback(offsets.STANDARD_HOST_YOUTUBE_END_HOLD_TIMER)!;
    expect(release).toBeTypeOf('function');
    if (change === 'pause') {
      vi.mocked(player.getPlayerState).mockReturnValue(2);
      handle.fireStateChange(2);
    }
    if (change === 'seek') offsets.clearStandardHostYouTubeEndHold();
    if (change === 'stop') (await import('../../player/ownership.ts')).setPlaybackIdle();
    if (change === 'session') (await import('../_state.ts')).incrementSessionId();
    if (change === 'queue') setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    if (change === 'subindex') setState('youtube.currentSubIndex', 1);
    if (change === 'video')
      vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidB000000B' });
    if (change === 'player') (await import('../_state.ts')).setYouTubePlayer(createMockYtPlayer());
    if (change === 'guest')
      setState('network.hostConn', { peer: 'host', open: true } as DataConnection);
    if (change === 'load')
      (await import('../iframe.ts')).loadYouTubeVideo('vidB000000B', null, false);
    monotonicNow += 300;
    release();
    expect(next).not.toHaveBeenCalled();
    expect(offsets.isStandardHostYouTubeEndHoldActive()).toBe(false);
  });

  it.each([0, 0.25])(
    'stops synthesizing a consumed end without suppressing the next occurrence (output %s)',
    async (nextOutput) => {
      let monotonicNow = 10_000;
      vi.spyOn(performance, 'now').mockImplementation(() => monotonicNow);
      const { player, handle, offsets } = await createCompensatedHostEnd();
      const { updateYouTubeUIForTests } = await import('../iframe.ts');
      const next = vi.fn();
      bus.on('playlist:next-track', next);
      handle.fireStateChange(0);
      monotonicNow += 250;
      lastTimerCallback(offsets.STANDARD_HOST_YOUTUBE_END_HOLD_TIMER)!();
      expect(next).toHaveBeenCalledOnce();
      zeroStartFacade.handlePlayerState.mockClear();
      for (let tick = 0; tick < 10; tick += 1) updateYouTubeUIForTests();
      // This callback runs at the entry to the real state-change handler.
      // A deduplicated queue event alone would not prove work stopped.
      expect(zeroStartFacade.handlePlayerState).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledOnce();

      // Replace the occurrence without a load callback clearing the old latch.
      // Its consumed status must not quarantine this new video's real end.
      setState('playlist.items', [
        ...getState('playlist.items'),
        {
          queueItemId: SECOND_QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'B',
          videoId: 'vidB000000B',
          playlistId: null,
        },
      ]);
      setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
      vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidB000000B' });
      offsets.recordStandardHostYouTubeAutomaticOffset(nextOutput);
      setState('sync.youtubeCoordinatorAppliedOffset', nextOutput);
      updateYouTubeUIForTests();
      expect(zeroStartFacade.handlePlayerState).toHaveBeenCalledWith(0);
      if (nextOutput > 0) {
        expect(offsets.isStandardHostYouTubeEndHoldActive()).toBe(true);
        expect(next).toHaveBeenCalledOnce();
        monotonicNow += 250;
        lastTimerCallback(offsets.STANDARD_HOST_YOUTUBE_END_HOLD_TIMER)!();
      }
      expect(next).toHaveBeenCalledTimes(2);
      expect(offsets.isStandardHostYouTubeEndHoldActive()).toBe(false);
    },
  );

  it('neutralizes a manual residual before holding the automatic output component', async () => {
    const { handle, offsets } = await createCompensatedHostEnd();
    setState('sync.youtubeLocalOffset', 0.4);
    setState('sync.youtubeCoordinatorAppliedOffset', 0.65);
    const manual = vi.fn();
    const next = vi.fn();
    bus.on('youtube:set-coordinator-manual-offset', manual);
    bus.on('playlist:next-track', next);
    handle.fireStateChange(0);
    expect(manual).toHaveBeenCalledExactlyOnceWith(0);
    expect(next).not.toHaveBeenCalled();
    expect(lastTimerCallback(offsets.STANDARD_HOST_YOUTUBE_END_HOLD_TIMER)).toBeUndefined();
  });

  it('uses canonical remaining time for native playlist preemption and preserves automatic output compensation', async () => {
    const { player } = await createCompensatedHostEnd();
    vi.mocked(player.getPlayerState).mockReturnValue(1);
    vi.mocked(player.getPlaylistIndex!).mockReturnValue(0);
    vi.mocked(player.getCurrentTime).mockReturnValue(119.3);
    const nextInternal = vi.fn();
    const manual = vi.fn();
    bus.on('youtube:try-next-internal', nextInternal);
    bus.on('youtube:set-coordinator-manual-offset', manual);
    const { updateYouTubeUIForTests } = await import('../iframe.ts');
    updateYouTubeUIForTests();
    expect(nextInternal).not.toHaveBeenCalled();
    expect(manual).not.toHaveBeenCalled();
    vi.mocked(player.getCurrentTime).mockReturnValue(119.5);
    updateYouTubeUIForTests();
    expect(nextInternal).toHaveBeenCalledOnce();
    expect(manual).not.toHaveBeenCalled();
  });

  async function createCommittedProErrorObserver(canControl: boolean) {
    const player = createMockYtPlayer();
    const handle = await createPlayerInYouTubeMode(player);
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'A',
        videoId: 'vidA000000A',
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setState('youtube.currentSubIndex', 0);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 10,
      capabilities: canControl ? ['playback.control'] : [],
    });
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    vi.mocked(player.getPlayerState).mockReturnValue(3);
    vi.mocked(player.getCurrentTime).mockReturnValue(25);
    vi.mocked(player.getDuration).mockReturnValue(120);
    const authority = await import('../../pro-room/playback-authority-hooks.ts');
    authority.resetProPlaybackAuthorityHooks();
    const unregisterEndpoint = authority.registerProPlaybackMediaEndpoint({
      prepare: vi.fn(),
      commit: async (request) => ({ status: 'applied', authority: request.authority }),
    });
    const stamp = authority.createProPlaybackAuthorityToken({
      roomId: '000001',
      roomEpoch: 1,
      basePlaybackRevision: 6,
      transitionId: null,
    });
    await expect(
      authority.commitProPlaybackAuthority({
        authority: stamp,
        committedPlaybackRevision: 7,
        queueItemId: QUEUE_ITEM_ID,
        state: 'playing',
        positionSeconds: 25,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
        youtubeVideoId: 'vidA000000A',
        youtubeSubIndex: 0,
      }),
    ).resolves.toMatchObject({ status: 'applied' });
    const command = vi.fn(async () => {});
    const unregisterHandler = authority.registerProPlaybackCommandHandler(command);
    return {
      player,
      handle,
      command,
      dispose() {
        unregisterHandler();
        unregisterEndpoint();
        authority.resetProPlaybackAuthorityHooks();
      },
    };
  }

  it.each([2, 5, 153])(
    'keeps generic player error %i local even for a committed PRO controller',
    async (code) => {
      const observer = await createCommittedProErrorObserver(true);
      try {
        observer.handle.fireError(code);
        expect(showToastMock).toHaveBeenLastCalledWith('youtube.device_unavailable', KEEP);
        expect(observer.command).not.toHaveBeenCalled();
        expect(broadcastSystemMessageMock).not.toHaveBeenCalled();
      } finally {
        observer.dispose();
      }
    },
  );

  it('keeps a PRO listener engine error local', async () => {
    const observer = await createCommittedProErrorObserver(false);
    try {
      observer.handle.fireError(5);
      expect(showToastMock).toHaveBeenLastCalledWith('youtube.device_unavailable', KEEP);
      expect(observer.command).not.toHaveBeenCalled();
    } finally {
      observer.dispose();
    }
  });

  it.each([100, 101, 150])(
    'preserves content-unavailable error %i with exact PRO revision authority',
    async (code) => {
      const observer = await createCommittedProErrorObserver(true);
      try {
        observer.handle.fireError(code);
        expect(observer.command).toHaveBeenCalledWith(
          expect.objectContaining({
            kind: 'unavailable',
            queueItemId: QUEUE_ITEM_ID,
            observedPlaybackRevision: 7,
            youtubeVideoId: 'vidA000000A',
            youtubeSubIndex: 0,
          }),
        );
      } finally {
        observer.dispose();
      }
    },
  );

  it('does not grant a PRO listener room-wide skip authority for unavailable content', async () => {
    const observer = await createCommittedProErrorObserver(false);
    try {
      observer.handle.fireError(150);
      expect(showToastMock).toHaveBeenLastCalledWith('youtube.device_unavailable', KEEP);
      expect(observer.command).not.toHaveBeenCalled();
    } finally {
      observer.dispose();
    }
  });

  it('preserves a committed PRO controller end observation', async () => {
    const observer = await createCommittedProErrorObserver(true);
    try {
      vi.mocked(observer.player.getPlayerState).mockReturnValue(0);
      vi.mocked(observer.player.getCurrentTime).mockReturnValue(120);
      observer.handle.fireStateChange(0);
      expect(observer.command).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'ended',
          observedPlaybackRevision: 7,
          queueItemId: QUEUE_ITEM_ID,
          youtubeVideoId: 'vidA000000A',
          youtubeSubIndex: 0,
        }),
      );
    } finally {
      observer.dispose();
    }
  });

  it.each([false, true])(
    'does not escalate a PRO buffering stall to a room skip after engine error=%s',
    async (hasError) => {
      const observer = await createCommittedProErrorObserver(true);
      const { updateYouTubeUIForTests } = await import('../iframe.ts');
      const now = vi.spyOn(Date, 'now').mockReturnValue(10_000);
      try {
        if (hasError) observer.handle.fireError(5);
        observer.command.mockClear();
        updateYouTubeUIForTests();
        now.mockReturnValue(10_000 + UNAVAILABLE_STUCK_THRESHOLD_MS + 1);
        updateYouTubeUIForTests();
        expect(observer.command).not.toHaveBeenCalled();
        expect(broadcastSystemMessageMock).not.toHaveBeenCalled();
      } finally {
        now.mockRestore();
        observer.dispose();
      }
    },
  );

  it('retains Standard host recovery for a persistently buffering video', async () => {
    const player = createMockYtPlayer();
    await createPlayerInYouTubeMode(player);
    vi.mocked(player.getPlayerState).mockReturnValue(3);
    const { updateYouTubeUIForTests } = await import('../iframe.ts');
    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    const now = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    try {
      updateYouTubeUIForTests();
      now.mockReturnValue(10_000 + UNAVAILABLE_STUCK_THRESHOLD_MS + 1);
      updateYouTubeUIForTests();
      expect(broadcastSystemMessageMock).toHaveBeenCalledWith('youtube.video_unavailable');
      expect(nextTrack).toHaveBeenCalledOnce();
    } finally {
      now.mockRestore();
    }
  });

  describe('a Standard host whose video does not play', () => {
    const videos = (...ids: string[]): PlaylistItem[] =>
      ids.map((videoId, index) => ({
        queueItemId: `7100000${index}-0000-4000-8000-00000000000${index}` as QueueItemId,
        type: 'youtube',
        name: videoId,
        videoId,
        playlistId: null,
      }));

    /** Every video of the queue is refused; the queue steps as the playlist module does. */
    async function setup(items: PlaylistItem[]) {
      const player = createMockYtPlayer();
      const handle = await createPlayerInYouTubeMode(player);
      const { updateYouTubeUIForTests } = await import('../iframe.ts');
      const { setYtAutoplayIntent } = await import('../_state.ts');
      setYtAutoplayIntent(true);
      setState('playlist.items', items);
      const show = (index: number) => {
        setState('playlist.currentQueueItemId', items[index]?.queueItemId ?? null);
        vi.mocked(player.getVideoData!).mockReturnValue({ video_id: items[index]?.videoId ?? '' });
      };
      show(0);
      vi.mocked(player.getPlayerState!).mockReturnValue(3);
      const nextTrack = vi.fn(() => {
        const index = items.findIndex(
          (item) => item.queueItemId === getState('playlist.currentQueueItemId'),
        );
        const next =
          index + 1 < items.length ? index + 1 : getState('playlist.repeatMode') ? 0 : -1;
        show(next);
      });
      const nothingPlayable = vi.fn(() => show(-1));
      bus.on('playlist:next-track', nextTrack);
      bus.on('playlist:nothing-playable', nothingPlayable);
      const now = vi.spyOn(Date, 'now').mockReturnValue(10_000);
      showToastMock.mockClear();
      broadcastSystemMessageMock.mockClear();
      let clock = 10_000;
      return {
        player,
        handle,
        nextTrack,
        nothingPlayable,
        /** Look at the player, then again once a stuck video has run out of time. */
        waitPastStuckLimit() {
          now.mockReturnValue(clock);
          updateYouTubeUIForTests();
          clock += UNAVAILABLE_STUCK_THRESHOLD_MS + 1;
          now.mockReturnValue(clock);
          updateYouTubeUIForTests();
        },
      };
    }

    it('says that the room goes on only when a track follows', async () => {
      const host = await setup(videos('vidA000000A', 'vidB000000B'));
      host.handle.fireError(150);
      expect(showToastMock).toHaveBeenLastCalledWith('youtube.video_unavailable', KEEP);
      expect(broadcastSystemMessageMock).toHaveBeenLastCalledWith('youtube.video_unavailable');

      host.handle.fireError(150);
      expect(host.nextTrack).toHaveBeenCalledTimes(2);
      expect(showToastMock).toHaveBeenLastCalledWith('youtube.video_unplayable', KEEP);
      expect(broadcastSystemMessageMock).toHaveBeenLastCalledWith('youtube.video_unplayable');
    });

    it('stops a repeating queue after one pass in which nothing played', async () => {
      const host = await setup(videos('vidA000000A', 'vidB000000B'));
      setState('playlist.repeatMode', 1);
      host.handle.fireError(150);
      expect(host.nothingPlayable).not.toHaveBeenCalled();
      host.handle.fireError(150);
      expect(host.nothingPlayable).toHaveBeenCalledOnce();
      expect(host.nextTrack).toHaveBeenCalledOnce();
      expect(broadcastSystemMessageMock).toHaveBeenCalledTimes(2);
    });

    it('stops when one refused video repeats itself in shuffle', async () => {
      const host = await setup(videos('vidA000000A'));
      setState('playlist.isShuffle', true);
      setState('playlist.repeatMode', 2);
      host.handle.fireError(150);
      expect(host.nothingPlayable).toHaveBeenCalledOnce();
      expect(host.nextTrack).not.toHaveBeenCalled();
      expect(broadcastSystemMessageMock).toHaveBeenCalledExactlyOnceWith(
        'youtube.video_unplayable',
      );
    });

    it.each([
      ['a video', (host: Awaited<ReturnType<typeof setup>>) => host.handle.fireStateChange(1)],
      ['a file', () => setPlaybackFilePlaying()],
    ] as const)('starts the pass again once %s played', async (_label, play) => {
      const host = await setup(videos('vidA000000A', 'vidB000000B'));
      setState('playlist.repeatMode', 1);
      host.handle.fireError(150);
      play(host);
      setPlaybackYouTubePlaying();
      host.handle.fireError(150);
      expect(host.nothingPlayable).not.toHaveBeenCalled();
      expect(host.nextTrack).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['starts', 'playing', false],
      ['does not start', 'paused', true],
    ])('%s the track after a refused video in a %s room', async (_name, room, startPaused) => {
      const host = await setup(videos('vidA000000A', 'vidB000000B'));
      host.handle.fireStateChange(1);
      if (room === 'paused') host.handle.fireStateChange(2);
      host.handle.fireError(150);
      expect(host.nextTrack).toHaveBeenCalledExactlyOnceWith({ startPaused });
      expect(showToastMock).toHaveBeenLastCalledWith('youtube.video_unavailable', KEEP);
    });

    it('does not pass over a paused video whose seek takes long', async () => {
      const host = await setup(videos('vidA000000A', 'vidB000000B'));
      const { setYtAutoplayIntent } = await import('../_state.ts');
      host.handle.fireStateChange(1);
      host.waitPastStuckLimit();
      host.nextTrack.mockClear();
      setState('playlist.currentQueueItemId', getState('playlist.items')[0]!.queueItemId);

      host.handle.fireStateChange(1);
      host.handle.fireStateChange(2);
      vi.mocked(host.player.getPlayerState!).mockReturnValue(3);
      host.waitPastStuckLimit();
      host.waitPastStuckLimit();
      expect(host.nextTrack).not.toHaveBeenCalled();

      // Play again: the same buffering is a start that fails.
      setYtAutoplayIntent(true);
      host.waitPastStuckLimit();
      expect(host.nextTrack).toHaveBeenCalledOnce();
    });

    it('passes over a video whose start failed and left it unstarted', async () => {
      const host = await setup(videos('vidA000000A', 'vidB000000B'));
      const { setYtAutoplayIntent, setYtPrimed } = await import('../_state.ts');
      const { updateYouTubeUIForTests } = await import('../iframe.ts');
      setYtPrimed(true);
      updateYouTubeUIForTests();
      // The failed start clears the intent; the player goes back to UNSTARTED.
      setYtAutoplayIntent(false);
      setPlaybackYouTubePaused();
      vi.mocked(host.player.getPlayerState!).mockReturnValue(-1);
      host.waitPastStuckLimit();
      expect(host.nextTrack).toHaveBeenCalledOnce();
      expect(showToastMock).toHaveBeenLastCalledWith('youtube.video_unavailable', KEEP);
    });

    it('leaves a first video that waits for Play alone while it is unstarted', async () => {
      const host = await setup(videos('vidA000000A', 'vidB000000B'));
      const { loadYouTubeVideo } = await import('../iframe.ts');
      const { setYtAutoplayIntent, setYtPrimed } = await import('../_state.ts');
      loadYouTubeVideo('vidA000000A', null, false, 0);
      setYtPrimed(true);
      expect(getState('playback.activity')).toBe('playing');
      vi.mocked(host.player.getPlayerState!).mockReturnValue(-1);
      host.waitPastStuckLimit();
      host.waitPastStuckLimit();
      expect(host.nextTrack).not.toHaveBeenCalled();
      expect(broadcastSystemMessageMock).not.toHaveBeenCalled();

      // Play was pressed, and the start that failed cleared its intent again.
      setYtAutoplayIntent(true);
      setYtAutoplayIntent(false);
      host.waitPastStuckLimit();
      expect(host.nextTrack).toHaveBeenCalledOnce();
    });

    it('passes over an unstarted video whose shared start still waits for it', async () => {
      const host = await setup(videos('vidA000000A', 'vidB000000B'));
      const { loadYouTubeVideo } = await import('../iframe.ts');
      const { setYtPrimed } = await import('../_state.ts');
      const { setPendingAutoSyncOnReady } = await import('../player.ts');
      loadYouTubeVideo('vidA000000A', null, false, 0);
      setYtPrimed(true);
      setPendingAutoSyncOnReady(true, { zeroStart: true, targetTime: 0, videoId: 'vidA000000A' });
      vi.mocked(host.player.getPlayerState!).mockReturnValue(-1);
      try {
        host.waitPastStuckLimit();
        expect(host.nextTrack).toHaveBeenCalledOnce();
      } finally {
        setPendingAutoSyncOnReady(false);
      }
    });

    it('does not blame the video while this device is offline', async () => {
      const host = await setup(videos('vidA000000A', 'vidB000000B'));
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      host.waitPastStuckLimit();
      host.waitPastStuckLimit();
      expect(host.nextTrack).not.toHaveBeenCalled();

      online.mockReturnValue(true);
      host.waitPastStuckLimit();
      expect(host.nextTrack).toHaveBeenCalledOnce();
    });

    it.each([2, 5, 153])(
      'keeps the track after player error %i and points to the next one',
      async (code) => {
        const host = await setup(videos('vidA000000A', 'vidB000000B'));
        host.handle.fireError(code);
        expect(showToastMock).toHaveBeenCalledExactlyOnceWith(
          'youtube.device_unavailable_next',
          KEEP,
        );
        expect(host.nextTrack).not.toHaveBeenCalled();
      },
    );
  });

  it('ignores an unavailable callback emitted by a retired player after replacement', async () => {
    const retiredPlayer = createMockYtPlayer();
    const handle = await createPlayerInYouTubeMode(retiredPlayer);
    const replacementPlayer = createMockYtPlayer();
    vi.mocked(replacementPlayer.getVideoData!).mockReturnValue({ video_id: 'vidB000000B' });
    vi.mocked(replacementPlayer.getPlayerState!).mockReturnValue(3);

    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'B',
        videoId: 'vidB000000B',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    const stateMod = await import('../_state.ts');
    stateMod.setYouTubePlayer(replacementPlayer);
    stateMod.setYtLoadInProgress(true);

    const nextTrack = vi.fn();
    const tryNext = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    bus.on('youtube:try-next-internal', tryNext);
    showToastMock.mockClear();

    handle.fireError(150, retiredPlayer);

    expect(stateMod.getYouTubePlayer()).toBe(replacementPlayer);
    expect(stateMod.isYtLoadInProgress()).toBe(true);
    expect(nextTrack).not.toHaveBeenCalled();
    expect(tryNext).not.toHaveBeenCalled();
    expect(showToastMock).not.toHaveBeenCalled();
    expect(broadcastSystemMessageMock).not.toHaveBeenCalled();
  });

  it('ignores an ENDED callback emitted by a retired player after replacement', async () => {
    const retiredPlayer = createMockYtPlayer();
    const handle = await createPlayerInYouTubeMode(retiredPlayer);
    const replacementPlayer = createMockYtPlayer();

    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'B',
        videoId: 'vidB000000B',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    const { setYouTubePlayer } = await import('../_state.ts');
    setYouTubePlayer(replacementPlayer);

    const nextTrack = vi.fn();
    const tryNext = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    bus.on('youtube:try-next-internal', tryNext);

    handle.fireStateChange(0, retiredPlayer);

    expect(nextTrack).not.toHaveBeenCalled();
    expect(tryNext).not.toHaveBeenCalled();
    expect(setManagedTimerMock).not.toHaveBeenCalledWith(
      'yt-guest-ended-fallback',
      expect.any(Function),
      expect.any(Number),
    );
  });

  it.each([
    'playing',
    'paused',
    'buffering',
    'queue',
    'subindex',
    'session',
    'player',
    'host',
    'file',
  ] as const)(
    'a guest-ended timeout cannot retire playback after %s supersedes the ended occurrence',
    async (change) => {
      const player = createMockYtPlayer();
      vi.mocked(player.getPlayerState).mockReturnValue(0);
      vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
      setState('playlist.items', [
        {
          queueItemId: QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'A',
          videoId: 'vidA000000A',
          playlistId: null,
        },
      ]);
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      const handle = await createPlayerInYouTubeMode(player);
      setState('network.hostConn', { peer: 'host-a', open: true } as DataConnection);
      handle.fireStateChange(0);
      const ended = lastTimerCallback('yt-guest-ended-fallback');
      expect(ended).toBeDefined();
      const stop = vi.fn();
      bus.on('youtube:stop-mode', stop);
      const stateMod = await import('../_state.ts');
      if (change === 'playing') vi.mocked(player.getPlayerState).mockReturnValue(1);
      if (change === 'paused') vi.mocked(player.getPlayerState).mockReturnValue(2);
      if (change === 'buffering') vi.mocked(player.getPlayerState).mockReturnValue(3);
      if (change === 'queue') setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
      if (change === 'subindex') setState('youtube.currentSubIndex', 1);
      if (change === 'session') stateMod.incrementSessionId();
      if (change === 'player') stateMod.setYouTubePlayer(createMockYtPlayer());
      if (change === 'host')
        setState('network.hostConn', { peer: 'host-b', open: true } as DataConnection);
      if (change === 'file') setPlaybackFilePlaying();
      const { clearManagedTimer } = await import('../../core/timers.ts');
      vi.mocked(clearManagedTimer).mockClear();
      ended?.();
      expect(stop).not.toHaveBeenCalled();
      expect(getState('playback.mode')).toBe(change === 'file' ? 'file' : 'youtube');
      expect(clearManagedTimer).not.toHaveBeenCalledWith('youtubeUILoop');
    },
  );

  it('an ENDED callback for a superseded video cannot arm the guest fallback', async () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState).mockReturnValue(0);
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    const handle = await createPlayerInYouTubeMode(player);
    setState('network.hostConn', { peer: 'host-a', open: true } as DataConnection);
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'B',
        videoId: 'vidB000000B',
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    handle.fireStateChange(0);
    expect(lastTimerCallback('yt-guest-ended-fallback')).toBeUndefined();
  });

  it('only the current guest-ended timeout can retire an occurrence that is still ended', async () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState).mockReturnValue(0);
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'A',
        videoId: 'vidA000000A',
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    const handle = await createPlayerInYouTubeMode(player);
    setState('network.hostConn', { peer: 'host-a', open: true } as DataConnection);
    handle.fireStateChange(0);
    const oldEnd = lastTimerCallback('yt-guest-ended-fallback');
    const { cancelGuestEndedFallbackFromSync } = await import('../iframe-runtime-bridge.ts');
    cancelGuestEndedFallbackFromSync();
    const stop = vi.fn();
    bus.on('youtube:stop-mode', stop);
    // A repeated occurrence can end on the same player/video before an old
    // cancelled browser task has been drained.
    handle.fireStateChange(0);
    const currentEnd = lastTimerCallback('yt-guest-ended-fallback');
    expect(currentEnd).not.toBe(oldEnd);
    oldEnd?.();
    expect(stop).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBe('youtube');
    currentEnd?.();
    expect(stop).toHaveBeenCalledOnce();
    expect(getState('playback.mode')).toBeNull();
    currentEnd?.();
    expect(stop).toHaveBeenCalledOnce();
  });

  it.each(['before-ended', 'before-timeout'] as const)(
    'a guest rendezvous owns a transient ENDED %s',
    async (when) => {
      const player = createMockYtPlayer();
      vi.mocked(player.getPlayerState).mockReturnValue(0);
      vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
      setState('playlist.items', [
        {
          queueItemId: QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'A',
          videoId: 'vidA000000A',
          playlistId: null,
        },
      ]);
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      const handle = await createPlayerInYouTubeMode(player);
      setState('network.hostConn', { peer: 'host-a', open: true } as DataConnection);
      const sync = await import('../sync.ts');
      const pending = vi.mocked(sync.isGuestYouTubeTransitionPending);
      const stop = vi.fn();
      bus.on('youtube:stop-mode', stop);
      try {
        pending.mockReturnValue(when === 'before-ended');
        handle.fireStateChange(0);
        const ended = lastTimerCallback('yt-guest-ended-fallback');
        if (when === 'before-ended') expect(ended).toBeUndefined();
        else {
          expect(ended).toBeTypeOf('function');
          pending.mockReturnValue(true);
          ended?.();
        }
        expect(stop).not.toHaveBeenCalled();
        expect(getState('playback.mode')).toBe('youtube');
      } finally {
        pending.mockReturnValue(false);
      }
    },
  );

  it.each([9.999, -9.999])(
    'retries an ended PRO endpoint once at canonical end with a %ss personal offset',
    async (offset) => {
      const player = createMockYtPlayer();
      vi.mocked(player.getPlayerState).mockReturnValue(0);
      vi.mocked(player.getCurrentTime).mockReturnValue(120);
      vi.mocked(player.getDuration).mockReturnValue(120);
      vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
      setState('playlist.items', [
        {
          queueItemId: QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'A',
          videoId: 'vidA000000A',
          playlistId: null,
        },
      ]);
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      const handle = await createPlayerInYouTubeMode(player);
      setState('room.context', {
        ...getState('room.context'),
        kind: 'pro',
        roomId: '000001',
        capabilities: ['playback.control'],
      });
      setState('sync.youtubeLocalOffset', offset);
      setState('sync.youtubeCoordinatorAppliedOffset', offset);
      const timelineModule = await import('../../pro-room/local-playback-timeline.ts');
      const timeline = {
        roomId: '000001',
        roomEpoch: getState('room.context').epoch,
        queueItemId: QUEUE_ITEM_ID,
        videoId: 'vidA000000A',
        subIndex: 0,
        playing: true,
        positionSeconds: 110,
        isCurrent: () => true,
      };
      vi.spyOn(timelineModule, 'captureProRoomLocalPlaybackTimeline').mockReturnValue(timeline);
      const authority = await import('../../pro-room/playback-authority-hooks.ts');
      const command = vi.fn(async () => {});
      const unregister = authority.registerProPlaybackCommandHandler(command);
      const { updateYouTubeUIForTests } = await import('../iframe.ts');
      try {
        handle.fireStateChange(0);
        expect(command).toHaveBeenCalledOnce();
        command.mockClear();
        updateYouTubeUIForTests();
        expect(command).not.toHaveBeenCalled();
        timeline.positionSeconds = 120;
        updateYouTubeUIForTests();
        updateYouTubeUIForTests();
        expect(command).toHaveBeenCalledOnce();
        expect(command).toHaveBeenCalledWith(
          expect.objectContaining({
            kind: 'ended',
            queueItemId: QUEUE_ITEM_ID,
            observedPositionSeconds: 120,
            youtubeVideoId: 'vidA000000A',
          }),
        );
      } finally {
        unregister();
      }
    },
  );

  it.each(['pause', 'local-pause', 'revision', 'queue', 'video', 'subindex', 'listener'] as const)(
    'does not retry a prior PRO local end after %s changes',
    async (change) => {
      const player = createMockYtPlayer();
      vi.mocked(player.getPlayerState).mockReturnValue(0);
      vi.mocked(player.getCurrentTime).mockReturnValue(120);
      vi.mocked(player.getDuration).mockReturnValue(120);
      vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
      setState('playlist.items', [
        {
          queueItemId: QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'A',
          videoId: 'vidA000000A',
          playlistId: null,
        },
      ]);
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      await createPlayerInYouTubeMode(player);
      setState('room.context', {
        ...getState('room.context'),
        kind: 'pro',
        roomId: '000001',
        capabilities: change === 'listener' ? [] : ['playback.control'],
      });
      if (change === 'local-pause') {
        const { setLocalYouTubePaused } = await import('../_state.ts');
        setLocalYouTubePaused(true);
      }
      const timelineModule = await import('../../pro-room/local-playback-timeline.ts');
      vi.spyOn(timelineModule, 'captureProRoomLocalPlaybackTimeline').mockReturnValue({
        roomId: '000001',
        roomEpoch: getState('room.context').epoch,
        queueItemId: change === 'queue' ? SECOND_QUEUE_ITEM_ID : QUEUE_ITEM_ID,
        videoId: change === 'video' ? 'vidB000000B' : 'vidA000000A',
        subIndex: change === 'subindex' ? 1 : 0,
        playing: change !== 'pause',
        positionSeconds: 120,
        isCurrent: () => change !== 'revision',
      });
      const authority = await import('../../pro-room/playback-authority-hooks.ts');
      const command = vi.fn(async () => {});
      const unregister = authority.registerProPlaybackCommandHandler(command);
      const { updateYouTubeUIForTests } = await import('../iframe.ts');
      try {
        updateYouTubeUIForTests();
        expect(command).not.toHaveBeenCalled();
      } finally {
        unregister();
      }
    },
  );

  it.each(['standard', 'pro'] as const)(
    'does not advance %s playback for an old ENDED notification after live playback resumed',
    async (kind) => {
      const player = createMockYtPlayer();
      vi.mocked(player.getPlayerState).mockReturnValue(1);
      vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
      setState('playlist.items', [
        {
          queueItemId: QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'A',
          videoId: 'vidA000000A',
          playlistId: null,
        },
      ]);
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      const handle = await createPlayerInYouTubeMode(player);
      if (kind === 'pro')
        setState('room.context', { ...getState('room.context'), kind: 'pro', roomId: '000001' });
      const authority = await import('../../pro-room/playback-authority-hooks.ts');
      const proCommand = vi.fn(async () => {});
      const unregister = authority.registerProPlaybackCommandHandler(proCommand);
      const next = vi.fn();
      const repeat = vi.fn();
      bus.on('playlist:next-track', next);
      bus.on('youtube:auto-play', repeat);
      setState('playlist.repeatMode', 2);
      try {
        handle.fireStateChange(0);
        expect(next).not.toHaveBeenCalled();
        expect(repeat).not.toHaveBeenCalled();
        expect(proCommand).not.toHaveBeenCalled();
        expect(lastTimerCallback('yt-guest-ended-fallback')).toBeUndefined();
      } finally {
        unregister();
      }
    },
  );

  it.each(['stop', 'repeat-disabled', 'session', 'guest', 'pro'] as const)(
    'does not release a deferred host repeat after %s supersedes its end',
    async (change) => {
      const player = createMockYtPlayer();
      vi.mocked(player.getPlayerState).mockReturnValue(0);
      vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
      setState('playlist.items', [
        {
          queueItemId: QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'A',
          videoId: 'vidA000000A',
          playlistId: null,
        },
      ]);
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      setState('playlist.repeatMode', 2);
      const handle = await createPlayerInYouTubeMode(player);
      const gate = await import('../standard-host-manual-offset-gate.ts');
      vi.mocked(gate.isStandardHostManualOffsetTransactionPending).mockReturnValue(true);
      const autoPlay = vi.fn();
      bus.on('youtube:auto-play', autoPlay);
      handle.fireStateChange(0);
      const settled = vi
        .mocked(gate.afterStandardHostManualOffsetTransaction)
        .mock.calls.at(-1)?.[0];
      expect(settled).toBeTypeOf('function');
      if (change === 'stop') (await import('../../player/ownership.ts')).setPlaybackIdle();
      if (change === 'repeat-disabled') setState('playlist.repeatMode', 0);
      if (change === 'session') (await import('../_state.ts')).incrementSessionId();
      if (change === 'guest')
        setState('network.hostConn', { peer: 'host-a', open: true } as DataConnection);
      if (change === 'pro')
        setState('room.context', { ...getState('room.context'), kind: 'pro', roomId: '000001' });
      vi.mocked(gate.isStandardHostManualOffsetTransactionPending).mockReturnValue(false);
      settled?.();
      expect(autoPlay).not.toHaveBeenCalled();
    },
  );

  it('consumes one physical repeat-one end once until a live non-ended state proves a new episode', async () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState).mockReturnValue(0);
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'A',
        videoId: 'vidA000000A',
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setState('playlist.repeatMode', 2);
    const handle = await createPlayerInYouTubeMode(player);
    const repeat = vi.fn();
    bus.on('youtube:auto-play', repeat);
    handle.fireStateChange(0);
    handle.fireStateChange(0);
    // A delayed PAUSED notification is not proof that the live iframe left
    // ENDED while the first restart is still awaiting its pause boundary.
    handle.fireStateChange(2);
    handle.fireStateChange(0);
    expect(repeat).toHaveBeenCalledOnce();
    vi.mocked(player.getPlayerState).mockReturnValue(2);
    handle.fireStateChange(2);
    vi.mocked(player.getPlayerState).mockReturnValue(0);
    handle.fireStateChange(0);
    expect(repeat).toHaveBeenCalledTimes(2);
  });

  it('bounds unreadable repeat metadata and never resurrects its expired end', async () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getPlayerState).mockReturnValue(0);
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'A',
        videoId: 'vidA000000A',
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setState('playlist.repeatMode', 2);
    const handle = await createPlayerInYouTubeMode(player);
    const gate = await import('../standard-host-manual-offset-gate.ts');
    vi.mocked(gate.isStandardHostManualOffsetTransactionPending).mockReturnValue(true);
    handle.fireStateChange(0);
    const settled = vi.mocked(gate.afterStandardHostManualOffsetTransaction).mock.calls.at(-1)?.[0];
    expect(settled).toBeTypeOf('function');
    vi.mocked(gate.isStandardHostManualOffsetTransactionPending).mockReturnValue(false);
    vi.mocked(player.getVideoData).mockReturnValue({});
    let now = 10_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const repeat = vi.fn();
    bus.on('youtube:auto-play', repeat);
    settled?.();
    const poll = lastTimerCallback('yt-standard-host-manual-repeat-one');
    expect(poll).toBeTypeOf('function');
    const armed = timerArmCount('yt-standard-host-manual-repeat-one');
    now += 2_000;
    poll?.();
    expect(timerArmCount('yt-standard-host-manual-repeat-one')).toBe(armed);
    vi.mocked(player.getVideoData).mockReturnValue({ video_id: 'vidA000000A' });
    poll?.();
    settled?.();
    expect(repeat).not.toHaveBeenCalled();
  });

  it('a late unavailable error outside YouTube mode (retained player) must not toast or advance', async () => {
    const player = createMockYtPlayer();
    const handle = await createPlayerInYouTubeMode(player);

    // Room moved on to a local file (stopYouTubeMode retains the player on
    // iOS — here we just flip the decomposed mode/activity contract).
    setPlaybackFilePlaying();

    const nextTrack = vi.fn();
    const tryNext = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    bus.on('youtube:try-next-internal', tryNext);
    showToastMock.mockClear();

    handle.fireError(150);
    expect(nextTrack).not.toHaveBeenCalled();
    expect(tryNext).not.toHaveBeenCalled();
    expect(showToastMock).not.toHaveBeenCalled();
    expect(broadcastSystemMessageMock).not.toHaveBeenCalled();
  });

  it('an unavailable error whose video does not match the intended track must not advance', async () => {
    const player = createMockYtPlayer();
    const handle = await createPlayerInYouTubeMode(player);
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'B',
        videoId: 'vidB000000B',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);

    // Late error from abandoned video A while B is loading (BUFFERING).
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'vidA000000A' });
    vi.mocked(player.getPlayerState!).mockReturnValue(3);

    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    showToastMock.mockClear();

    handle.fireError(150);
    expect(nextTrack).not.toHaveBeenCalled();
    expect(showToastMock).not.toHaveBeenCalled();
    expect(broadcastSystemMessageMock).not.toHaveBeenCalled();
  });

  it('a genuine unavailable error for the intended track still toasts and advances (positive control)', async () => {
    const player = createMockYtPlayer();
    const handle = await createPlayerInYouTubeMode(player);
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'B',
        videoId: 'vidB000000B',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);

    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'vidB000000B' });
    vi.mocked(player.getPlayerState!).mockReturnValue(3);

    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    showToastMock.mockClear();

    handle.fireError(150);
    expect(showToastMock).toHaveBeenCalledWith('youtube.video_unavailable', KEEP);
    expect(broadcastSystemMessageMock).toHaveBeenCalledWith('youtube.video_unavailable');
    expect(nextTrack).toHaveBeenCalledTimes(1);
  });

  it('a guest-local unavailable error gives feedback but leaves the room-wide skip to the host', async () => {
    const player = createMockYtPlayer();
    const handle = await createPlayerInYouTubeMode(player);
    setState('network.hostConn', { open: true } as unknown as DataConnection);
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'B',
        videoId: 'vidB000000B',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);

    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'vidB000000B' });
    vi.mocked(player.getPlayerState!).mockReturnValue(3);

    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    showToastMock.mockClear();

    handle.fireError(150);
    expect(showToastMock).toHaveBeenCalledExactlyOnceWith('youtube.device_unavailable', KEEP);
    expect(broadcastSystemMessageMock).not.toHaveBeenCalled();
    expect(nextTrack).not.toHaveBeenCalled();

    // The heartbeats of the host start it again: the same refusal stays quiet.
    handle.fireError(150);
    handle.fireError(150);
    expect(showToastMock).toHaveBeenCalledOnce();
  });

  it('an indexing-time unavailable error gives feedback but never advances the room playlist', async () => {
    const stateMod = await import('../_state.ts');
    const { initYouTube } = await import('../player.ts');
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    initYouTube();
    wireStopAllMediaChain();
    // The retained low-level iframe indexer still fences errors. Standard
    // additions use the complete manifest API rather than this partial view.
    setPlaybackFilePlaying();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Broken playlist',
        videoId: 'vidEntry000',
        playlistId: 'PL_BROKEN',
      },
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    loadYouTubeVideo('vidEntry000', 'PL_BROKEN', false, 0, { indexingCallback: vi.fn() });
    expect(stateMod.isYtIndexing()).toBe(true);

    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    showToastMock.mockClear();

    handle.fireError(150);
    expect(stateMod.isYtIndexing()).toBe(false);
    expect(showToastMock).toHaveBeenCalledWith('youtube.video_unplayable');
    expect(broadcastSystemMessageMock).not.toHaveBeenCalled();
    expect(nextTrack).not.toHaveBeenCalled();
  });
});

describe('retained iOS player teardown', () => {
  async function startActivePlayer(player: YouTubePlayerInstance): Promise<YtTestHandle> {
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const handle = installYtNamespace(player);
    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Last YouTube item',
        videoId: 'lastVideo01',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('lastVideo01', null, true, 0);
    handle.fireReady();
    return handle;
  }

  it('mutes and parks a retained cross-mode iframe, then fences its stale ENDED callback', async () => {
    let residentVideoId = 'lastVideo01';
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
    } satisfies YouTubePlayerInstance;
    const handle = await startActivePlayer(player);
    const { initYouTube, stopYouTubeMode } = await import('../player.ts');
    const stateMod = await import('../_state.ts');
    stateMod.setYtPrimed(true);
    initYouTube();

    vi.mocked(player.pauseVideo).mockClear();
    stopYouTubeMode({ silent: true });

    expect(stateMod.getYouTubePlayer()).toBe(player);
    expect(player.mute).toHaveBeenCalledOnce();
    expect(player.pauseVideo).toHaveBeenCalledOnce();
    expect(player.cueVideoById).toHaveBeenCalledWith(YOUTUBE_PRIME_VIDEO_ID, 0);
    expect(player.destroy).not.toHaveBeenCalled();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();

    // Desired volume may change while another mode owns the page, but the
    // parked iframe must stay physically muted until the intended next-video
    // state completes the parking handoff.
    bus.emit('youtube:set-volume', 80);
    expect(player.setVolume).toHaveBeenCalledWith(80);
    expect(player.unMute).not.toHaveBeenCalled();
    expect(player.mute).toHaveBeenCalledTimes(2);

    // The transport claims file mode immediately after its silent stop. A
    // queued native PLAYING callback must close physical output again.
    setPlaybackFilePlaying();
    handle.fireStateChange(1);
    expect(player.mute).toHaveBeenCalledTimes(3);
    expect(player.pauseVideo).toHaveBeenCalledTimes(2);

    // Reuse the exact iframe for a later item. An outgoing ENDED callback may
    // arrive after cueVideoById(next), while getVideoData still reports the
    // parked prime; it must not advance the new occurrence.
    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Next YouTube item',
        videoId: 'nextVideo02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    zeroStartFacade.handlePlayerState.mockClear();
    loadYouTubeVideo('nextVideo02', null, false, 0);
    handle.fireStateChange(0);
    handle.fireStateChange(2);
    handle.fireStateChange(5);
    expect(nextTrack).not.toHaveBeenCalled();
    expect(zeroStartFacade.handlePlayerState).not.toHaveBeenCalled();

    // Only two stable post-command snapshots may release the fence. All
    // native states above can be queued from the outgoing occurrence even
    // though getVideoData() already flipped to the requested target.
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(nextTrack).not.toHaveBeenCalled();
    expect(zeroStartFacade.handlePlayerState).toHaveBeenCalledTimes(1);
    expect(zeroStartFacade.handlePlayerState).toHaveBeenLastCalledWith(5);

    // Even after release, a queued event must agree with the exact player's
    // live state. A stale PAUSED cannot mutate the active target whose live
    // snapshot remains CUED.
    handle.fireStateChange(2);
    expect(zeroStartFacade.handlePlayerState).toHaveBeenCalledTimes(1);
    handle.fireStateChange(5);
    expect(zeroStartFacade.handlePlayerState).toHaveBeenCalledTimes(2);
    bus.emit('youtube:set-volume', 80);
    expect(player.unMute).toHaveBeenCalledOnce();
  });

  it('fences parked PRIME metadata while a retained target load is deferred', async () => {
    let residentVideoId = 'lastVideo01';
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      getVideoData: vi.fn(() =>
        residentVideoId === YOUTUBE_PRIME_VIDEO_ID
          ? {
              video_id: residentVideoId,
              title: 'Silent prime title',
              author: 'Silent prime channel',
            }
          : { video_id: residentVideoId, title: 'Previous title', author: 'Previous channel' },
      ),
      getPlayerState: vi.fn(() => 5),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(player);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode({ silent: true });
    expect(residentVideoId).toBe(YOUTUBE_PRIME_VIDEO_ID);

    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Requested target',
        videoId: 'nextVideo02',
      } as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    setPlaybackTrackMeta({
      queueItemId: SECOND_QUEUE_ITEM_ID,
      type: 'youtube',
      name: 'Requested target',
      title: 'Requested target',
      videoId: 'nextVideo02',
    });

    // Do not complete the two-sample PRIME parking proof. The controller must
    // defer the physical target cue while the metadata fence is already live.
    loadYouTubeVideo('nextVideo02', null, false, 0);
    lastTimerCallback('youtubeUILoop')?.();

    expect(residentVideoId).toBe(YOUTUBE_PRIME_VIDEO_ID);
    expect(getState('player.currentTrackMeta')).toMatchObject({ title: 'Requested target' });
    expect(getState('player.currentTrackMeta')?.artist).toBeUndefined();
  });

  it('publishes prime readiness only after live PRIME and delayed hard-mute convergence', async () => {
    let residentVideoId = 'lastVideo01';
    let physicallyMuted = false;
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      mute: vi.fn(),
      isMuted: vi.fn(() => physicallyMuted),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 5),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(player);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    stateMod.setYtPrimed(false);

    stopYouTubeMode();

    // mute() is a postMessage command: a synchronous false snapshot does not
    // force destruction, but neither cue acceptance nor player readiness may
    // expose a gesture bounce against the still-unconfirmed occurrence.
    expect(stateMod.getYouTubePlayer()).toBe(player);
    expect(stateMod.isYtPrimeReady()).toBe(false);
    physicallyMuted = true;
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(stateMod.isYtPrimeReady()).toBe(false);
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(stateMod.isYtPrimeReady()).toBe(true);
    expect(player.destroy).not.toHaveBeenCalled();
  });

  it('requires consecutive PRIME samples after an uncertain hard-mute interval', async () => {
    let residentVideoId = 'lastVideo01';
    let physicallyMuted = false;
    let muteConverges = true;
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      mute: vi.fn(() => {
        if (muteConverges) physicallyMuted = true;
      }),
      isMuted: vi.fn(() => physicallyMuted),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 5),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(player);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    stateMod.setYtPrimed(false);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(stateMod.isYtPrimeReady()).toBe(false);

    // A false read followed by an ineffective re-mute breaks the stable PRIME
    // sequence even though identity itself never changed.
    muteConverges = false;
    physicallyMuted = false;
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    physicallyMuted = true;
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(stateMod.isYtPrimeReady()).toBe(false);

    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(stateMod.isYtPrimeReady()).toBe(true);
    expect(player.destroy).not.toHaveBeenCalled();
  });

  it('allows only a live silent-PRIME gesture bounce through the off-mode fence', async () => {
    let residentVideoId = 'lastVideo01';
    let liveState = 5;
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
        liveState = 5;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => liveState),
    } satisfies YouTubePlayerInstance;
    const handle = await startActivePlayer(player);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { primeYouTubePlayer } = await import('../iframe.ts');
    stateMod.setYtPrimed(false);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(stateMod.isYtPrimeReady()).toBe(true);
    expect(primeYouTubePlayer()).toBe(true);

    // A queued PLAYING event is not proof while the exact iframe still says
    // CUED, even though the gesture bounce is pending on the silent ID.
    handle.fireStateChange(1);
    expect(stateMod.isYtPrimed()).toBe(false);
    expect(stateMod.isYtPrimeBouncePending()).toBe(true);

    // Only the matching live PLAYING snapshot may establish WebKit gesture
    // proof. The normal prime handler pauses and re-mutes the parked iframe.
    liveState = 1;
    handle.fireStateChange(1);
    expect(stateMod.isYtPrimed()).toBe(true);
    expect(stateMod.isYtPrimeBouncePending()).toBe(false);
    expect(player.pauseVideo).toHaveBeenCalled();
    expect(player.isMuted?.()).toBe(true);

    // Even during a new bounce attempt, old room-media identity is forbidden.
    stateMod.setYtPrimed(false);
    stateMod.setYtPrimeReady(true);
    liveState = 2;
    expect(primeYouTubePlayer()).toBe(true);
    residentVideoId = 'lastVideo01';
    liveState = 1;
    handle.fireStateChange(1);
    expect(stateMod.isYtPrimed()).toBe(false);
    expect(player.isMuted?.()).toBe(true);
  });

  it('retains gesture proof when post-bounce mute converges at live PRIME PAUSED', async () => {
    let residentVideoId = 'lastVideo01';
    let liveState = 5;
    let physicallyMuted = false;
    let muteConvergesImmediately = true;
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
        liveState = 5;
      }),
      mute: vi.fn(() => {
        if (muteConvergesImmediately) physicallyMuted = true;
      }),
      unMute: vi.fn(() => {
        physicallyMuted = false;
      }),
      isMuted: vi.fn(() => physicallyMuted),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => liveState),
    } satisfies YouTubePlayerInstance;
    const handle = await startActivePlayer(player);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { primeYouTubePlayer } = await import('../iframe.ts');
    stateMod.setYtPrimed(false);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(primeYouTubePlayer()).toBe(true);
    muteConvergesImmediately = false;
    liveState = 1;
    handle.fireStateChange(1);
    expect(stateMod.isYtPrimed()).toBe(true);
    expect(physicallyMuted).toBe(false);

    // WebKit applies pause/mute asynchronously after the proven bounce. This
    // post-bounce confirmation may accept PAUSED, but never PLAYING.
    physicallyMuted = true;
    liveState = 2;
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(player.destroy).not.toHaveBeenCalled();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    for (let poll = 0; poll < 25; poll += 1) {
      lastTimerCallback('yt-retained-player-park-confirm')?.();
    }

    expect(stateMod.getYouTubePlayer()).toBe(player);
    expect(stateMod.isYtPrimed()).toBe(true);
    expect(player.destroy).not.toHaveBeenCalled();
  });

  it('revalidates retained PRIME identity at the gesture-bound unmute seam', async () => {
    let residentVideoId = 'lastVideo01';
    let liveState = 5;
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
        liveState = 5;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => liveState),
    } satisfies YouTubePlayerInstance;
    const handle = await startActivePlayer(player);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { primeYouTubePlayer } = await import('../iframe.ts');
    stateMod.setYtPrimed(false);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(stateMod.isYtPrimeReady()).toBe(true);
    vi.mocked(player.cueVideoById).mockClear();
    vi.mocked(player.playVideo).mockClear();
    vi.mocked(player.unMute!).mockClear();

    // A non-PLAYING native transition can be queued after ready publication
    // and replace the resident ID without entering the audible-state guard.
    residentVideoId = 'lastVideo01';
    liveState = 2;
    handle.fireStateChange(2);
    expect(stateMod.isYtPrimeReady()).toBe(true);

    expect(primeYouTubePlayer()).toBe(false);
    expect(player.unMute).not.toHaveBeenCalled();
    expect(player.playVideo).not.toHaveBeenCalled();
    expect(player.cueVideoById).toHaveBeenCalledWith(YOUTUBE_PRIME_VIDEO_ID, 0);
    expect(stateMod.isYtPrimeReady()).toBe(false);
    expect(player.destroy).not.toHaveBeenCalled();
  });

  it.each(['timeout', 'throw', 'iframe-error'] as const)(
    'recovers retained PRIME silence before retrying a %s bounce',
    async (failure) => {
      let residentVideoId = 'lastVideo01';
      let liveState = 5;
      let physicallyMuted = false;
      let rejectNextPlay = failure === 'throw';
      const playVideo = vi.fn(() => {
        if (!rejectNextPlay) return;
        rejectNextPlay = false;
        throw new Error('transient gesture rejection');
      });
      const player = {
        ...createMockYtPlayer(),
        playVideo,
        cueVideoById: vi.fn((videoId: string) => {
          residentVideoId = videoId;
          liveState = 5;
        }),
        mute: vi.fn(() => {
          physicallyMuted = true;
        }),
        unMute: vi.fn(() => {
          physicallyMuted = false;
        }),
        isMuted: vi.fn(() => physicallyMuted),
        getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
        getPlayerState: vi.fn(() => liveState),
      } satisfies YouTubePlayerInstance;
      const handle = await startActivePlayer(player);
      const stateMod = await import('../_state.ts');
      const { stopYouTubeMode } = await import('../player.ts');
      const { primeYouTubePlayer } = await import('../iframe.ts');
      stateMod.setYtPrimed(false);

      stopYouTubeMode();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      expect(stateMod.isYtPrimeReady()).toBe(true);

      primeYouTubePlayer();
      expect(playVideo).toHaveBeenCalledOnce();
      if (failure === 'timeout') {
        lastTimerCallback('yt-prime-bounce-timeout')?.();
      } else if (failure === 'iframe-error') {
        showToastMock.mockClear();
        handle.fireError(5);
        expect(showToastMock).not.toHaveBeenCalled();
      }

      // Every retained failure branch must undo the gesture-bound unMute and
      // withhold readiness until the exact PRIME occurrence is parked again.
      expect(physicallyMuted).toBe(true);
      expect(stateMod.isYtPrimeBouncePending()).toBe(false);
      expect(stateMod.isYtPrimeReady()).toBe(false);
      expect(player.cueVideoById).toHaveBeenCalledTimes(2);
      expect(player.destroy).not.toHaveBeenCalled();

      lastTimerCallback('yt-retained-player-park-confirm')?.();
      expect(stateMod.isYtPrimeReady()).toBe(false);
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      expect(stateMod.isYtPrimeReady()).toBe(true);

      // Recovery itself never plays asynchronously. The next direct gesture
      // spends its activation on a new playVideo(), rather than only reparking.
      expect(playVideo).toHaveBeenCalledOnce();
      expect(primeYouTubePlayer()).toBe(true);
      expect(playVideo).toHaveBeenCalledTimes(2);
      expect(stateMod.isYtPrimeBouncePending()).toBe(true);
      expect(stateMod.isYtPrimeReady()).toBe(false);
    },
  );

  it('keeps a false-intent retained target muted until PLAYING pause-back converges', async () => {
    let residentVideoId = 'lastVideo01';
    let liveState = 5;
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
        liveState = videoId === YOUTUBE_PRIME_VIDEO_ID ? 5 : 1;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => liveState),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(player);
    const stateMod = await import('../_state.ts');
    const { initYouTube, stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);
    initYouTube();

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Paused target',
        videoId: 'nextVideo02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    loadYouTubeVideo('nextVideo02', null, false, 0);

    lastTimerCallback('yt-retained-player-target-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(player.pauseVideo).toHaveBeenCalled();
    bus.emit('youtube:set-volume', 80);
    expect(player.unMute).not.toHaveBeenCalled();

    liveState = 2;
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    bus.emit('youtube:set-volume', 80);
    expect(player.unMute).toHaveBeenCalledOnce();
  });

  it('does not release when the synthetic callback live snapshot changes before admission', async () => {
    let residentVideoId = 'lastVideo01';
    let targetSnapshotReads = 0;
    let settledTargetState: number | null = null;
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => {
        if (residentVideoId !== 'nextVideo02') return 5;
        if (settledTargetState !== null) return settledTargetState;
        targetSnapshotReads += 1;
        return targetSnapshotReads <= 2 ? 5 : 1;
      }),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(player);
    const stateMod = await import('../_state.ts');
    const { initYouTube, stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);
    initYouTube();

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Racing target',
        videoId: 'nextVideo02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    zeroStartFacade.handlePlayerState.mockClear();
    loadYouTubeVideo('nextVideo02', null, false, 0);

    lastTimerCallback('yt-retained-player-target-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(zeroStartFacade.handlePlayerState).not.toHaveBeenCalled();
    bus.emit('youtube:set-volume', 80);
    expect(player.unMute).not.toHaveBeenCalled();

    settledTargetState = 2;
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(zeroStartFacade.handlePlayerState).toHaveBeenCalledWith(2);
    bus.emit('youtube:set-volume', 80);
    expect(player.unMute).toHaveBeenCalledOnce();
  });

  it('destroys an active retained target if IDLE-before-stop receives PLAYING after mute breaks', async () => {
    let residentVideoId = 'lastVideo01';
    let liveState = 5;
    let physicallyMuted = false;
    let muteThrows = false;
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      mute: vi.fn(() => {
        if (muteThrows) throw new Error('mute broke after handoff');
        physicallyMuted = true;
      }),
      unMute: vi.fn(() => {
        physicallyMuted = false;
      }),
      isMuted: vi.fn(() => physicallyMuted),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => liveState),
    } satisfies YouTubePlayerInstance;
    const handle = await startActivePlayer(player);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const { setPlaybackIdle } = await import('../../player/ownership.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Active target',
        videoId: 'nextVideo02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    liveState = 2;
    loadYouTubeVideo('nextVideo02', null, false, 0);
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();

    physicallyMuted = false;
    muteThrows = true;
    liveState = 1;
    setPlaybackIdle();
    const freshPrime = createMockYtPlayer();
    const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
    ytConstructor.mockImplementationOnce(function () {
      return freshPrime;
    });

    handle.fireStateChange(1);

    expect(player.destroy).toHaveBeenCalledOnce();
    expect(stateMod.getYouTubePlayer()).toBe(freshPrime);
  });

  it('parks the final ended occurrence on the silent prime without losing its gesture proof', async () => {
    let residentVideoId = 'lastVideo01';
    const endedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 0),
    } satisfies YouTubePlayerInstance;
    const handle = await startActivePlayer(endedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    stateMod.setYtPrimed(true);

    const nextTrack = vi.fn(() => stopYouTubeMode());
    bus.on('playlist:next-track', nextTrack);
    vi.mocked(endedPlayer.pauseVideo).mockClear();

    handle.fireStateChange(0);

    expect(nextTrack).toHaveBeenCalledOnce();
    expect(endedPlayer.mute).toHaveBeenCalledOnce();
    expect(endedPlayer.pauseVideo).toHaveBeenCalledOnce();
    expect(endedPlayer.cueVideoById).toHaveBeenCalledWith(YOUTUBE_PRIME_VIDEO_ID, 0);
    expect(endedPlayer.stopVideo).not.toHaveBeenCalled();
    expect(endedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(endedPlayer);
    expect(stateMod.isYtPrimed()).toBe(true);

    // The same object can flush an outgoing ENDED after parking; occurrence
    // fencing must keep it from advancing again.
    handle.fireStateChange(0, endedPlayer);
    expect(nextTrack).toHaveBeenCalledOnce();
    expect(stateMod.getYouTubePlayer()).toBe(endedPlayer);
  });

  it('quiesces a guest-ended occurrence even when IDLE was written before stop-mode', async () => {
    const endedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn(),
      getVideoData: vi.fn(() => ({ video_id: 'lastVideo01' })),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(endedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    stateMod.setYtPrimed(true);

    // Mirrors the guest ENDED fallback: it fences queue advancement by
    // writing IDLE first, then asks the YouTube teardown owner to quiesce the
    // still-resident room occurrence.
    setPlaybackFilePlaying();
    const { setPlaybackIdle } = await import('../../player/ownership.ts');
    setPlaybackIdle();
    stopYouTubeMode();

    expect(endedPlayer.mute).toHaveBeenCalledOnce();
    expect(endedPlayer.cueVideoById).toHaveBeenCalledWith(YOUTUBE_PRIME_VIDEO_ID, 0);
    expect(endedPlayer.stopVideo).not.toHaveBeenCalled();
    expect(endedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(endedPlayer);
  });

  it('carries explicit Stop ownership across its IDLE-before-stop-mode ordering', async () => {
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn(),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(player);
    const { initYouTube } = await import('../player.ts');
    const stateMod = await import('../_state.ts');
    const { setPlaybackIdle } = await import('../../player/ownership.ts');
    stateMod.setYtPrimed(true);
    initYouTube();

    // Make resident identity unreadable so this exercises the explicit
    // stop-playback marker, not the guest-ended identity fallback.
    vi.mocked(player.getVideoData).mockReturnValue({});
    setPlaybackIdle();
    bus.emit('youtube:stop-playback');
    bus.emit('youtube:stop-mode');

    expect(player.mute).toHaveBeenCalledOnce();
    expect(player.cueVideoById).toHaveBeenCalledWith(YOUTUBE_PRIME_VIDEO_ID, 0);
    expect(player.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(player);
  });

  it('revokes a pending PRO pause gate before a late settlement can unmute parking', async () => {
    let residentVideoId = 'lastVideo01';
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(player);
    const stateMod = await import('../_state.ts');
    const { initYouTube, stopYouTubeMode } = await import('../player.ts');
    stateMod.setYtPrimed(true);
    setState('audio.masterVolume', 0.8);
    initYouTube();

    bus.emit('pro-playback:ui-control-pending', {
      token: 91,
      kind: 'pause',
      queueItemId: QUEUE_ITEM_ID,
      targetSeconds: 12,
      wasPlaying: true,
    });
    stopYouTubeMode();
    vi.mocked(player.unMute!).mockClear();

    bus.emit('pro-playback:ui-control-settled', {
      token: 91,
      kind: 'pause',
      queueItemId: QUEUE_ITEM_ID,
      status: 'applied',
      positionSeconds: 12.7,
    });

    expect(player.unMute).not.toHaveBeenCalled();
    expect(player.isMuted?.()).toBe(true);
    expect(stateMod.getYouTubePlayer()).toBe(player);
  });

  it('destroys and rebuilds only when silent-prime parking is unavailable', async () => {
    const unsafePlayer = {
      ...createMockYtPlayer(),
      getVideoData: vi.fn(() => ({ video_id: 'lastVideo01' })),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(unsafePlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    stateMod.setYtPrimed(true);

    const freshPrime = {
      ...createMockYtPlayer(),
      getVideoData: vi.fn(() => ({ video_id: YOUTUBE_PRIME_VIDEO_ID })),
    } satisfies YouTubePlayerInstance;
    const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
    ytConstructor.mockImplementationOnce(function () {
      return freshPrime;
    });

    stopYouTubeMode();

    expect(unsafePlayer.stopVideo).toHaveBeenCalled();
    expect(unsafePlayer.destroy).toHaveBeenCalledOnce();
    expect(stateMod.getYouTubePlayer()).toBe(freshPrime);
    expect(stateMod.isYtPrimed()).toBe(false);
  });

  it('clears transient fresh-prime state when a failed park hands off to a real target', async () => {
    const unsafePlayer = {
      ...createMockYtPlayer(),
      cueVideoById: undefined,
      getVideoData: vi.fn(() => ({ video_id: 'lastVideo01' })),
    } satisfies YouTubePlayerInstance;
    const handle = await startActivePlayer(unsafePlayer);
    const stateMod = await import('../_state.ts');
    const { initYouTube } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);
    initYouTube();

    const freshPrime = {
      ...createMockYtPlayer(),
      // Real pre-ready IFrame postMessages can no-op. The outer real load must
      // never depend on this facade accepting loadVideoById synchronously.
      loadVideoById: vi.fn(),
      getVideoData: vi.fn(() => ({ video_id: YOUTUBE_PRIME_VIDEO_ID })),
      getPlayerState: vi.fn(() => -1),
    } satisfies YouTubePlayerInstance;
    const freshTarget = {
      ...createMockYtPlayer(),
      getVideoData: vi.fn(() => ({ video_id: 'nextVideo02' })),
      getPlayerState: vi.fn(() => -1),
    } satisfies YouTubePlayerInstance;
    const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
    ytConstructor.mockImplementationOnce(function () {
      return freshPrime;
    });
    ytConstructor.mockImplementationOnce(function () {
      return freshTarget;
    });
    setPlaybackFilePlaying();
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Real target after failed park',
        videoId: 'nextVideo02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);

    loadYouTubeVideo('nextVideo02', null, true, 0);

    expect(unsafePlayer.destroy).toHaveBeenCalledOnce();
    expect(freshPrime.loadVideoById).not.toHaveBeenCalled();
    expect(freshPrime.destroy).toHaveBeenCalledOnce();
    expect(stateMod.getYouTubePlayer()).toBe(freshTarget);
    expect(stateMod.isYtPriming()).toBe(false);
    expect(ytConstructor).toHaveBeenLastCalledWith(
      'youtube-player',
      expect.objectContaining({ videoId: 'nextVideo02' }),
    );

    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    showToastMock.mockClear();
    handle.fireError(150, freshTarget);

    expect(showToastMock).toHaveBeenCalledWith('youtube.video_unavailable', KEEP);
    expect(nextTrack).toHaveBeenCalledOnce();
  });

  it('retires a prime player that is not ready yet instead of loading the video on it', async () => {
    const stateMod = await import('../_state.ts');
    const { initYouTube } = await import('../player.ts');
    const { loadYouTubeVideo, precreateYouTubePlayer } = await import('../iframe.ts');
    initYouTube();
    wireStopAllMediaChain();
    // The real API adds the commands to a player only as it gets ready.
    const prime = { destroy: vi.fn() } as unknown as YouTubePlayerInstance;
    const primeHandle = installYtNamespace(prime);
    precreateYouTubePlayer();
    expect(stateMod.getYouTubePlayer()).toBe(prime);
    expect(stateMod.isYtPriming()).toBe(true);
    const primeHost = document.getElementById('youtube-player');

    const target = {
      ...createMockYtPlayer(),
      getVideoData: vi.fn(() => ({ video_id: 'realVideo01' })),
    } satisfies YouTubePlayerInstance;
    const targetHandle = installYtNamespace(target);
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Real target',
        videoId: 'realVideo01',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);

    loadYouTubeVideo('realVideo01', null, false, 0);

    expect(prime.destroy).toHaveBeenCalledOnce();
    // The new player gets an empty element, not the prime iframe.
    expect(document.getElementById('youtube-player')).not.toBe(primeHost);
    expect(stateMod.getYouTubePlayer()).toBe(target);
    primeHandle.fireReady();
    expect(stateMod.isYtPlayerReady()).toBe(false);
    targetHandle.fireReady();
    expect(stateMod.isYtPlayerReady()).toBe(true);
  });

  it('keeps a ready prime player for the chosen video', async () => {
    const stateMod = await import('../_state.ts');
    const { initYouTube } = await import('../player.ts');
    const { loadYouTubeVideo, precreateYouTubePlayer } = await import('../iframe.ts');
    initYouTube();
    wireStopAllMediaChain();
    const prime = {
      ...createMockYtPlayer(),
      getVideoData: vi.fn(() => ({ video_id: YOUTUBE_PRIME_VIDEO_ID })),
    } satisfies YouTubePlayerInstance;
    const handle = installYtNamespace(prime);
    precreateYouTubePlayer();
    handle.fireReady();

    loadYouTubeVideo('realVideo01', null, true, 0);

    expect(prime.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(prime);
    expect(prime.loadVideoById).toHaveBeenCalledWith('realVideo01');
  });

  it.each(['missing', 'throwing'] as const)(
    'destroys the exact iframe when its hard-mute method is %s',
    async (muteFailure) => {
      const base = createMockYtPlayer();
      const unsafePlayer = {
        ...base,
        cueVideoById: vi.fn(),
        mute:
          muteFailure === 'missing'
            ? undefined
            : vi.fn(() => {
                throw new Error('mute unavailable');
              }),
        getVideoData: vi.fn(() => ({ video_id: 'lastVideo01' })),
      } satisfies YouTubePlayerInstance;
      await startActivePlayer(unsafePlayer);
      const stateMod = await import('../_state.ts');
      const { stopYouTubeMode } = await import('../player.ts');
      stateMod.setYtPrimed(true);

      const freshPrime = createMockYtPlayer();
      const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
      ytConstructor.mockImplementationOnce(function () {
        return freshPrime;
      });

      stopYouTubeMode();

      expect(unsafePlayer.cueVideoById).not.toHaveBeenCalled();
      expect(unsafePlayer.destroy).toHaveBeenCalledOnce();
      expect(stateMod.getYouTubePlayer()).toBe(freshPrime);
      expect(stateMod.isYtPrimed()).toBe(false);
    },
  );

  it('keeps a hard-muted off-mode iframe past 3 seconds while PRIME is still cold', async () => {
    let residentVideoId = 'lastVideo01';
    let liveState = 0;
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn(),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => liveState),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode();
    for (let poll = 0; poll < 80; poll += 1) {
      lastTimerCallback('yt-retained-player-park-confirm')?.();
    }

    expect(retainedPlayer.isMuted?.()).toBe(true);
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);

    residentVideoId = YOUTUBE_PRIME_VIDEO_ID;
    liveState = 2;
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();

    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
    expect(stateMod.isYtPrimed()).toBe(true);
  });

  it.each(['empty video ID', 'throwing video data'] as const)(
    'keeps a hard-muted off-mode iframe while PRIME identity is %s',
    async (identityFailure) => {
      let residentVideoId = 'lastVideo01';
      let liveState = 5;
      let identityReadable = true;
      const retainedPlayer = {
        ...createMockYtPlayer(),
        cueVideoById: vi.fn((videoId: string) => {
          residentVideoId = videoId;
          liveState = 2;
        }),
        getVideoData: vi.fn(() => {
          if (identityReadable) return { video_id: residentVideoId };
          if (identityFailure === 'throwing video data') {
            throw new Error('video identity not ready');
          }
          return {};
        }),
        getPlayerState: vi.fn(() => liveState),
      } satisfies YouTubePlayerInstance;
      await startActivePlayer(retainedPlayer);
      const stateMod = await import('../_state.ts');
      const { stopYouTubeMode } = await import('../player.ts');
      stateMod.setYtPrimed(true);

      identityReadable = false;
      stopYouTubeMode();
      for (let poll = 0; poll < 80; poll += 1) {
        lastTimerCallback('yt-retained-player-park-confirm')?.();
      }

      // Identity can be cold for longer than three seconds, but every sample
      // independently proves the exact offscreen iframe is still muted.
      expect(retainedPlayer.isMuted?.()).toBe(true);
      expect(retainedPlayer.destroy).not.toHaveBeenCalled();
      expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);

      identityReadable = true;
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      lastTimerCallback('yt-retained-player-park-confirm')?.();

      expect(retainedPlayer.destroy).not.toHaveBeenCalled();
      expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
    },
  );

  it.each(['false', 'unreadable'] as const)(
    'quickly rebuilds an off-mode iframe whose hard-mute proof stays %s',
    async (muteFailure) => {
      let residentVideoId = 'lastVideo01';
      let physicallyMuted = false;
      let muteProofBroken = false;
      const unsafePlayer = {
        ...createMockYtPlayer(),
        cueVideoById: vi.fn((videoId: string) => {
          residentVideoId = videoId;
        }),
        mute: vi.fn(() => {
          if (!muteProofBroken) physicallyMuted = true;
        }),
        isMuted: vi.fn(() => {
          if (muteProofBroken && muteFailure === 'unreadable') {
            throw new Error('mute state unreadable');
          }
          return physicallyMuted;
        }),
        getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
        getPlayerState: vi.fn(() => 5),
      } satisfies YouTubePlayerInstance;
      await startActivePlayer(unsafePlayer);
      const stateMod = await import('../_state.ts');
      const { stopYouTubeMode } = await import('../player.ts');
      stateMod.setYtPrimed(true);

      const freshPrime = createMockYtPlayer();
      const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
      ytConstructor.mockImplementationOnce(function () {
        return freshPrime;
      });
      muteProofBroken = true;
      physicallyMuted = false;
      stopYouTubeMode();
      vi.mocked(unsafePlayer.unMute!).mockClear();

      for (let poll = 0; poll < 25; poll += 1) {
        lastTimerCallback('yt-retained-player-park-confirm')?.();
      }

      expect(unsafePlayer.mute).toHaveBeenCalled();
      expect(unsafePlayer.unMute).not.toHaveBeenCalled();
      expect(unsafePlayer.destroy).toHaveBeenCalledOnce();
      expect(stateMod.getYouTubePlayer()).toBe(freshPrime);
    },
  );

  it('destroys a hard-muted iframe when the silent-prime cue never becomes resident', async () => {
    const unsafePlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn(), // accepted/no-op: live identity never changes
      getVideoData: vi.fn(() => ({ video_id: 'lastVideo01' })),
      getPlayerState: vi.fn(() => 5),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(unsafePlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    stateMod.setYtPrimed(true);

    const freshPrime = createMockYtPlayer();
    const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
    ytConstructor.mockImplementationOnce(function () {
      return freshPrime;
    });

    stopYouTubeMode();
    for (let poll = 0; poll < 250; poll += 1) {
      lastTimerCallback('yt-retained-player-park-confirm')?.();
    }

    expect(unsafePlayer.destroy).toHaveBeenCalledOnce();
    expect(stateMod.getYouTubePlayer()).toBe(freshPrime);
    expect(stateMod.isYtPrimed()).toBe(false);
  });

  it.each(['late PLAYING callback', 'parked volume update'] as const)(
    'destroys a parked iframe when hard mute later throws during a %s',
    async (trigger) => {
      let residentVideoId = 'lastVideo01';
      let physicallyMuted = false;
      let muteThrows = false;
      const player = {
        ...createMockYtPlayer(),
        cueVideoById: vi.fn((videoId: string) => {
          residentVideoId = videoId;
        }),
        mute: vi.fn(() => {
          if (muteThrows) throw new Error('late mute failure');
          physicallyMuted = true;
        }),
        unMute: vi.fn(() => {
          physicallyMuted = false;
        }),
        isMuted: vi.fn(() => physicallyMuted),
        getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
        getPlayerState: vi.fn(() => 5),
      } satisfies YouTubePlayerInstance;
      const handle = await startActivePlayer(player);
      const stateMod = await import('../_state.ts');
      const { initYouTube, stopYouTubeMode } = await import('../player.ts');
      stateMod.setYtPrimed(true);
      initYouTube();

      stopYouTubeMode();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      physicallyMuted = false;
      muteThrows = true;
      const freshPrime = createMockYtPlayer();
      const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
      ytConstructor.mockImplementationOnce(function () {
        return freshPrime;
      });

      if (trigger === 'late PLAYING callback') {
        setPlaybackFilePlaying();
        handle.fireStateChange(1);
      } else {
        expect(() => bus.emit('youtube:set-volume', 80)).not.toThrow();
      }

      expect(player.destroy).toHaveBeenCalledOnce();
      expect(stateMod.getYouTubePlayer()).toBe(freshPrime);
    },
  );

  it('rebuilds and preserves the requested target when a retained target cue is unconfirmed', async () => {
    let residentVideoId = 'lastVideo01';
    let acceptCue = true;
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        if (acceptCue) residentVideoId = videoId;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 5),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    acceptCue = false;

    const freshTarget = createMockYtPlayer();
    const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
    ytConstructor.mockImplementationOnce(function () {
      return freshTarget;
    });
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Requested target',
        videoId: 'nextVideo02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);

    loadYouTubeVideo('nextVideo02', null, false, 0);
    for (let poll = 0; poll < 250; poll += 1) {
      lastTimerCallback('yt-retained-player-target-confirm')?.();
    }

    expect(retainedPlayer.destroy).toHaveBeenCalledOnce();
    expect(stateMod.getYouTubePlayer()).toBe(freshTarget);
    expect(ytConstructor).toHaveBeenLastCalledWith(
      'youtube-player',
      expect.objectContaining({ videoId: 'nextVideo02' }),
    );
  });

  it.each(['empty video ID', 'throwing video data'] as const)(
    'keeps a hard-muted target handoff while target identity is %s',
    async (identityFailure) => {
      let residentVideoId = 'lastVideo01';
      let liveState = 5;
      let identityReadable = true;
      const retainedPlayer = {
        ...createMockYtPlayer(),
        cueVideoById: vi.fn((videoId: string) => {
          residentVideoId = videoId;
          liveState = 5;
        }),
        getVideoData: vi.fn(() => {
          if (identityReadable) return { video_id: residentVideoId };
          if (identityFailure === 'throwing video data') {
            throw new Error('target identity not ready');
          }
          return {};
        }),
        getPlayerState: vi.fn(() => liveState),
      } satisfies YouTubePlayerInstance;
      await startActivePlayer(retainedPlayer);
      const stateMod = await import('../_state.ts');
      const { stopYouTubeMode } = await import('../player.ts');
      const { loadYouTubeVideo } = await import('../iframe.ts');
      stateMod.setYtPrimed(true);

      stopYouTubeMode();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      setState('playlist.items', [
        {
          queueItemId: SECOND_QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'Cold target identity',
          videoId: 'nextVideo02',
        } as unknown as PlaylistItem,
      ]);
      setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
      loadYouTubeVideo('nextVideo02', null, false, 0);
      identityReadable = false;

      for (let poll = 0; poll < 80; poll += 1) {
        lastTimerCallback('yt-retained-player-target-confirm')?.();
      }

      expect(retainedPlayer.isMuted?.()).toBe(true);
      expect(retainedPlayer.destroy).not.toHaveBeenCalled();
      expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
      expect(stateMod.isYtLoadInProgress()).toBe(true);

      identityReadable = true;
      liveState = 2;
      lastTimerCallback('yt-retained-player-target-confirm')?.();
      lastTimerCallback('yt-retained-player-target-confirm')?.();

      expect(retainedPlayer.destroy).not.toHaveBeenCalled();
      expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
      expect(stateMod.isYtLoadInProgress()).toBe(false);
    },
  );

  it('requires consecutive target samples after an uncertain hard-mute interval', async () => {
    let residentVideoId = 'lastVideo01';
    let physicallyMuted = false;
    let muteConverges = true;
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      mute: vi.fn(() => {
        if (muteConverges) physicallyMuted = true;
      }),
      isMuted: vi.fn(() => physicallyMuted),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 2),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Target across mute uncertainty',
        videoId: 'nextVideo02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    loadYouTubeVideo('nextVideo02', null, false, 0);

    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(stateMod.isYtLoadInProgress()).toBe(true);
    muteConverges = false;
    physicallyMuted = false;
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    physicallyMuted = true;
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(stateMod.isYtLoadInProgress()).toBe(true);

    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(stateMod.isYtLoadInProgress()).toBe(false);
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
  });

  it.each(['false', 'unreadable'] as const)(
    'rebuilds the latest retained target whose hard-mute proof stays %s',
    async (muteFailure) => {
      let residentVideoId = 'lastVideo01';
      let physicallyMuted = false;
      let muteProofBroken = false;
      const retainedPlayer = {
        ...createMockYtPlayer(),
        cueVideoById: vi.fn((videoId: string) => {
          residentVideoId = videoId;
        }),
        mute: vi.fn(() => {
          if (!muteProofBroken) physicallyMuted = true;
        }),
        isMuted: vi.fn(() => {
          if (muteProofBroken && muteFailure === 'unreadable') {
            throw new Error('target mute state unreadable');
          }
          return physicallyMuted;
        }),
        getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
        getPlayerState: vi.fn(() => 5),
      } satisfies YouTubePlayerInstance;
      await startActivePlayer(retainedPlayer);
      const stateMod = await import('../_state.ts');
      const { stopYouTubeMode } = await import('../player.ts');
      const { loadYouTubeVideo } = await import('../iframe.ts');
      stateMod.setYtPrimed(true);

      stopYouTubeMode();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      const freshTarget = createMockYtPlayer();
      const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
      ytConstructor.mockImplementationOnce(function () {
        return freshTarget;
      });
      setState('playlist.items', [
        {
          queueItemId: QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'Superseding unsafe target',
          videoId: 'latestTarget03',
        } as unknown as PlaylistItem,
        {
          queueItemId: SECOND_QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'Unsafe target mute',
          videoId: 'nextVideo02',
        } as unknown as PlaylistItem,
      ]);
      setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
      muteProofBroken = true;
      physicallyMuted = false;
      vi.mocked(retainedPlayer.unMute!).mockClear();
      loadYouTubeVideo('nextVideo02', null, false, 0);

      for (let poll = 0; poll < 20; poll += 1) {
        lastTimerCallback('yt-retained-player-target-confirm')?.();
      }
      expect(retainedPlayer.destroy).not.toHaveBeenCalled();

      // A-to-B supersession changes target identity/session, but not the physical
      // iframe whose mute is still unproven. It must not buy a fresh safety
      // window or an attacker could keep unknown hidden audio resident.
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      loadYouTubeVideo('latestTarget03', null, false, 0);
      for (let poll = 0; poll < 5; poll += 1) {
        lastTimerCallback('yt-retained-player-target-confirm')?.();
      }

      expect(retainedPlayer.mute).toHaveBeenCalled();
      expect(retainedPlayer.unMute).not.toHaveBeenCalled();
      expect(retainedPlayer.destroy).toHaveBeenCalledOnce();
      expect(stateMod.getYouTubePlayer()).toBe(freshTarget);
      expect(ytConstructor).toHaveBeenLastCalledWith(
        'youtube-player',
        expect.objectContaining({ videoId: 'latestTarget03' }),
      );
    },
  );

  it('queues a new target behind silent-prime confirmation without replacing the iframe', async () => {
    let residentVideoId = 'lastVideo01';
    let liveState = 0;
    let settlePrimeCue = false;
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        if (videoId !== YOUTUBE_PRIME_VIDEO_ID || settlePrimeCue) {
          residentVideoId = videoId;
          liveState = videoId === YOUTUBE_PRIME_VIDEO_ID ? 2 : 5;
        }
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => liveState),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);
    const applyVolume = vi.fn();
    bus.on('audio:apply-youtube-volume', applyVolume);

    stopYouTubeMode();
    vi.mocked(retainedPlayer.unMute!).mockClear();
    // Deliberately do not run the PRIME confirmation timer.
    const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
    const constructorCallsBeforeTarget = ytConstructor.mock.calls.length;
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Immediate target',
        videoId: 'nextVideo02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);

    loadYouTubeVideo('nextVideo02', null, false, 0);

    // The target is not allowed to overwrite the old occurrence until PRIME
    // itself has produced the stable identity boundary.
    expect(retainedPlayer.cueVideoById).toHaveBeenCalledTimes(1);
    expect(retainedPlayer.cueVideoById).toHaveBeenLastCalledWith(YOUTUBE_PRIME_VIDEO_ID, 0);
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();

    // Model a cold iPhone iframe taking longer than the former 1 s limit to
    // expose the cue. It remains hard-muted, so the exact gesture-bearing
    // iframe is safe to retain while the real target waits.
    for (let poll = 0; poll < 30; poll += 1) {
      lastTimerCallback('yt-retained-player-park-confirm')?.();
    }
    expect(retainedPlayer.cueVideoById).toHaveBeenCalledTimes(1);
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.isYtLoadInProgress()).toBe(true);
    expect(applyVolume).not.toHaveBeenCalled();
    expect(retainedPlayer.unMute).not.toHaveBeenCalled();

    // iOS may settle cueVideoById at PAUSED rather than CUED after ENDED. The
    // exact muted PRIME identity is still a valid occurrence boundary.
    settlePrimeCue = true;
    residentVideoId = YOUTUBE_PRIME_VIDEO_ID;
    liveState = 2;
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();

    expect(retainedPlayer.cueVideoById).toHaveBeenLastCalledWith('nextVideo02', 0);
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
    expect(stateMod.isYtPrimed()).toBe(true);
    expect(ytConstructor).toHaveBeenCalledTimes(constructorCallsBeforeTarget);

    // Loading remains owned by the hard-muted handoff until two target
    // snapshots agree. No control or volume path may reopen output earlier.
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(stateMod.isYtLoadInProgress()).toBe(true);
    expect(applyVolume).not.toHaveBeenCalled();
    expect(retainedPlayer.unMute).not.toHaveBeenCalled();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(stateMod.isYtLoadInProgress()).toBe(false);
    expect(applyVolume).toHaveBeenCalledOnce();
  });

  it('supersedes a deferred retained target without loading the stale occurrence', async () => {
    let residentVideoId = 'lastVideo01';
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 5),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Deferred A',
        videoId: 'deferredA01',
      } as unknown as PlaylistItem,
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Deferred B',
        videoId: 'deferredB02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('deferredA01', null, false, 0);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    loadYouTubeVideo('deferredB02', null, false, 0);

    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();

    expect(retainedPlayer.cueVideoById).not.toHaveBeenCalledWith('deferredA01', 0);
    expect(retainedPlayer.cueVideoById).toHaveBeenLastCalledWith('deferredB02', 0);
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
  });

  it('renews the PRIME proof window when a target arrives near the parking deadline', async () => {
    let residentVideoId = 'lastVideo01';
    let liveState = 0;
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        if (videoId !== YOUTUBE_PRIME_VIDEO_ID) {
          residentVideoId = videoId;
          liveState = 5;
        }
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => liveState),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode();
    for (let poll = 0; poll < 70; poll += 1) {
      lastTimerCallback('yt-retained-player-park-confirm')?.();
    }
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Late target',
        videoId: 'lateTarget01',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    loadYouTubeVideo('lateTarget01', null, false, 0);

    // Cross both the old absolute deadline and a fresh 3 s deadline after the
    // request. A user-visible target gets the 10 s handoff budget while every
    // sample keeps proving hard mute, so a 3.2 s cold iPhone cue stays resident.
    for (let poll = 0; poll < 80; poll += 1) {
      lastTimerCallback('yt-retained-player-park-confirm')?.();
    }
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();

    residentVideoId = YOUTUBE_PRIME_VIDEO_ID;
    liveState = 2;
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();

    expect(retainedPlayer.cueVideoById).toHaveBeenLastCalledWith('lateTarget01', 0);
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
  });

  it('drops a deferred target when playback ownership leaves YouTube before PRIME settles', async () => {
    let residentVideoId = 'lastVideo01';
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 5),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode();
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Stale deferred target',
        videoId: 'staleTarget',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    loadYouTubeVideo('staleTarget', null, false, 0);
    setPlaybackFilePlaying();

    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();

    expect(retainedPlayer.cueVideoById).not.toHaveBeenCalledWith('staleTarget', 0);
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(retainedPlayer.unMute).not.toHaveBeenCalled();
  });

  it('reuses a confirmed PRIME iframe when replaying the just-ended video', async () => {
    let residentVideoId = 'lastVideo01';
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 5),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();

    const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
    const constructorCallsBeforeReplay = ytConstructor.mock.calls.length;
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Replay target',
        videoId: 'lastVideo01',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);

    loadYouTubeVideo('lastVideo01', null, false, 0);

    expect(retainedPlayer.cueVideoById).toHaveBeenLastCalledWith('lastVideo01', 0);
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
    expect(stateMod.isYtPrimed()).toBe(true);
    expect(ytConstructor).toHaveBeenCalledTimes(constructorCallsBeforeReplay);
  });

  it('accepts a watch-plus-list target whose live playlist item differs from the URL video', async () => {
    let residentVideoId = 'lastVideo01';
    let livePlaylistIndex = -1;
    let livePlaylistIds: string[] = [];
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      cuePlaylist: vi.fn(({ index = 0 }: { index?: number }) => {
        livePlaylistIds = ['actualListItem02'];
        livePlaylistIndex = index;
        residentVideoId = livePlaylistIds[index] || '';
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 5),
      getPlaylistIndex: vi.fn(() => livePlaylistIndex),
      getPlaylist: vi.fn(() => livePlaylistIds),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);
    const applyVolume = vi.fn();
    bus.on('audio:apply-youtube-volume', applyVolume);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Playlist target',
        videoId: 'urlEntryVideo01',
        playlistId: 'playlist01',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);

    loadYouTubeVideo('urlEntryVideo01', 'playlist01', false, 0);

    expect(retainedPlayer.cuePlaylist).toHaveBeenCalledOnce();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(applyVolume).not.toHaveBeenCalled();
    lastTimerCallback('yt-retained-player-target-confirm')?.();

    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
    expect(stateMod.isYtPrimed()).toBe(true);
    expect(applyVolume).toHaveBeenCalledOnce();
  });

  it('completes a pure-playlist target on the confirmed PRIME iframe', async () => {
    let residentVideoId = 'lastVideo01';
    let livePlaylistIndex = -1;
    const livePlaylistIds = ['pureListItem01', 'pureListItem02'];
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      cuePlaylist: vi.fn(({ index = 0 }: { index?: number }) => {
        livePlaylistIndex = index;
        residentVideoId = livePlaylistIds[index] || '';
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 2),
      getPlaylistIndex: vi.fn(() => livePlaylistIndex),
      getPlaylist: vi.fn(() => livePlaylistIds),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    // Model the early guest fallback that still has only a playlist ID.
    setState('network.hostConn', {} as DataConnection);
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Pure playlist target',
        playlistId: 'purePlaylist01',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);

    loadYouTubeVideo(null, 'purePlaylist01', false, 1.8);

    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(retainedPlayer.cuePlaylist).toHaveBeenLastCalledWith(
      expect.objectContaining({ list: 'purePlaylist01', index: 1 }),
    );
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(stateMod.isYtLoadInProgress()).toBe(true);
    lastTimerCallback('yt-retained-player-target-confirm')?.();

    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
    expect(stateMod.isYtLoadInProgress()).toBe(false);
  });

  it.each(['wrong live index', 'playlist entry mismatch'] as const)(
    'rebuilds when playlist handoff proof has a %s',
    async (mismatch) => {
      let residentVideoId = 'lastVideo01';
      let livePlaylistIndex = -1;
      let livePlaylistIds: string[] = [];
      const retainedPlayer = {
        ...createMockYtPlayer(),
        cueVideoById: vi.fn((videoId: string) => {
          residentVideoId = videoId;
        }),
        cuePlaylist: vi.fn(() => {
          livePlaylistIndex = mismatch === 'wrong live index' ? 0 : 1;
          livePlaylistIds = ['liveAtZero01', 'listedAtOne02'];
          residentVideoId =
            mismatch === 'wrong live index' ? livePlaylistIds[0] || '' : 'unlistedLive03';
        }),
        getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
        getPlayerState: vi.fn(() => 5),
        getPlaylistIndex: vi.fn(() => livePlaylistIndex),
        getPlaylist: vi.fn(() => livePlaylistIds),
      } satisfies YouTubePlayerInstance;
      await startActivePlayer(retainedPlayer);
      const stateMod = await import('../_state.ts');
      const { stopYouTubeMode } = await import('../player.ts');
      const { loadYouTubeVideo } = await import('../iframe.ts');
      stateMod.setYtPrimed(true);

      stopYouTubeMode();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      const freshTarget = createMockYtPlayer();
      const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
      ytConstructor.mockImplementationOnce(function () {
        return freshTarget;
      });
      setState('playlist.items', [
        {
          queueItemId: SECOND_QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'Mismatched playlist target',
          videoId: 'urlEntryVideo01',
          playlistId: 'playlistMismatch01',
        } as unknown as PlaylistItem,
      ]);
      setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);

      loadYouTubeVideo('urlEntryVideo01', 'playlistMismatch01', false, 1);
      for (let poll = 0; poll < 250; poll += 1) {
        lastTimerCallback('yt-retained-player-target-confirm')?.();
      }

      expect(retainedPlayer.destroy).toHaveBeenCalledOnce();
      expect(stateMod.getYouTubePlayer()).toBe(freshTarget);
      expect(ytConstructor).toHaveBeenLastCalledWith(
        'youtube-player',
        expect.objectContaining({ videoId: 'urlEntryVideo01' }),
      );
    },
  );

  it('releases only the latest superseding playlist target generation', async () => {
    let residentVideoId = 'lastVideo01';
    let livePlaylistIndex = -1;
    let livePlaylistIds: string[] = [];
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      cuePlaylist: vi.fn(({ list, index = 0 }: { list: string; index?: number }) => {
        livePlaylistIds =
          list === 'playlistLatest02' ? ['latestZero01', 'latestLive02'] : ['staleLive01'];
        livePlaylistIndex = index;
        residentVideoId = livePlaylistIds[index] || '';
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 5),
      getPlaylistIndex: vi.fn(() => livePlaylistIndex),
      getPlaylist: vi.fn(() => livePlaylistIds),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);
    const applyVolume = vi.fn();
    bus.on('audio:apply-youtube-volume', applyVolume);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Stale playlist target',
        videoId: 'staleUrl01',
        playlistId: 'playlistStale01',
      } as unknown as PlaylistItem,
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Latest playlist target',
        videoId: 'latestUrl02',
        playlistId: 'playlistLatest02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('staleUrl01', 'playlistStale01', false, 0);
    const staleGenerationPoll = lastTimerCallback('yt-retained-player-target-confirm');

    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    loadYouTubeVideo('latestUrl02', 'playlistLatest02', false, 1);
    staleGenerationPoll?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(applyVolume).not.toHaveBeenCalled();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(applyVolume).not.toHaveBeenCalled();
    lastTimerCallback('yt-retained-player-target-confirm')?.();

    expect(retainedPlayer.cuePlaylist).toHaveBeenLastCalledWith(
      expect.objectContaining({ list: 'playlistLatest02', index: 1 }),
    );
    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
    expect(applyVolume).toHaveBeenCalledOnce();
  });

  it('returns an active playlist through PRIME before accepting an identical live tuple', async () => {
    let residentVideoId = 'lastVideo01';
    let livePlaylistIndex = -1;
    let livePlaylistIds: string[] = [];
    let holdNextPrimeCue = false;
    let holdSecondPlaylistCue = false;
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        if (videoId === YOUTUBE_PRIME_VIDEO_ID && holdNextPrimeCue) return;
        residentVideoId = videoId;
        livePlaylistIndex = -1;
        livePlaylistIds = [];
      }),
      cuePlaylist: vi.fn(({ list }: { list: string }) => {
        if (list === 'playlistBoundary02' && holdSecondPlaylistCue) return;
        residentVideoId = 'sharedLiveTuple01';
        livePlaylistIndex = 0;
        livePlaylistIds = ['sharedLiveTuple01'];
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 5),
      getPlaylistIndex: vi.fn(() => livePlaylistIndex),
      getPlaylist: vi.fn(() => livePlaylistIds),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);
    const applyVolume = vi.fn();
    bus.on('audio:apply-youtube-volume', applyVolume);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'First shared tuple playlist',
        videoId: 'firstUrl01',
        playlistId: 'playlistBoundary01',
      } as unknown as PlaylistItem,
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Second shared tuple playlist',
        videoId: 'secondUrl02',
        playlistId: 'playlistBoundary02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('firstUrl01', 'playlistBoundary01', false, 0);
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(applyVolume).toHaveBeenCalledOnce();

    applyVolume.mockClear();
    vi.mocked(retainedPlayer.unMute!).mockClear();
    holdNextPrimeCue = true;
    holdSecondPlaylistCue = true;
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    loadYouTubeVideo('secondUrl02', 'playlistBoundary02', false, 0);

    // The outgoing playlist already exposes the exact video/index/state tuple
    // that the new list will eventually resolve to. It is not command proof:
    // no target command or release occurs until PRIME itself is observed.
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(retainedPlayer.cuePlaylist).not.toHaveBeenCalledWith(
      expect.objectContaining({ list: 'playlistBoundary02' }),
    );
    expect(applyVolume).not.toHaveBeenCalled();
    expect(retainedPlayer.unMute).not.toHaveBeenCalled();
    expect(stateMod.isYtLoadInProgress()).toBe(true);

    holdNextPrimeCue = false;
    residentVideoId = YOUTUBE_PRIME_VIDEO_ID;
    livePlaylistIndex = -1;
    livePlaylistIds = [];
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    expect(retainedPlayer.cuePlaylist).toHaveBeenCalledWith(
      expect.objectContaining({ list: 'playlistBoundary02', index: 0 }),
    );

    // Even after the command is issued, PRIME (or any non-matching tuple) is
    // not enough. The requested list occurrence needs two stable live samples.
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(applyVolume).not.toHaveBeenCalled();
    holdSecondPlaylistCue = false;
    residentVideoId = 'sharedLiveTuple01';
    livePlaylistIndex = 0;
    livePlaylistIds = ['sharedLiveTuple01'];
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();

    expect(retainedPlayer.destroy).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBe(retainedPlayer);
    expect(applyVolume).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    'rebuilds a failed legacy retained handoff with autoplay=%s',
    async (autoplay) => {
      let residentVideoId = 'lastVideo01';
      const retainedPlayer = {
        ...createMockYtPlayer(),
        cueVideoById: vi.fn((videoId: string) => {
          residentVideoId = videoId;
        }),
        getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      } satisfies YouTubePlayerInstance;
      await startActivePlayer(retainedPlayer);
      const stateMod = await import('../_state.ts');
      const { stopYouTubeMode } = await import('../player.ts');
      const { loadYouTubeVideo, isRetainedYouTubePlayerParked } = await import('../iframe.ts');
      const { prepareYouTubeMediaReplacementFromSync } =
        await import('../iframe-runtime-bridge.ts');
      stateMod.setYtPrimed(true);
      stopYouTubeMode();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      lastTimerCallback('yt-retained-player-park-confirm')?.();
      setState('playlist.items', [
        {
          queueItemId: SECOND_QUEUE_ITEM_ID,
          type: 'youtube',
          name: 'Playlist',
          videoId: 'nextVideo02',
          playlistId: 'PL_RECOVERY',
        },
      ]);
      setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
      loadYouTubeVideo('nextVideo02', null, false, 0);
      lastTimerCallback('yt-retained-player-target-confirm')?.();
      lastTimerCallback('yt-retained-player-target-confirm')?.();
      expect(isRetainedYouTubePlayerParked(retainedPlayer)).toBe(false);
      const sessionId = stateMod.getCurrentSessionId();
      const freshTarget = createMockYtPlayer();
      const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
      ytConstructor.mockImplementationOnce(function () {
        return freshTarget;
      });
      vi.mocked(retainedPlayer.mute!).mockImplementation(() => {
        throw new Error('mute unavailable');
      });

      expect(
        prepareYouTubeMediaReplacementFromSync(retainedPlayer, {
          videoId: 'finalVideo3',
          subIndex: 1,
          autoplay,
          queueItemId: SECOND_QUEUE_ITEM_ID,
          sessionId,
        }),
      ).toBe(false);

      expect(retainedPlayer.destroy).toHaveBeenCalledOnce();
      expect(stateMod.getYouTubePlayer()).toBe(freshTarget);
      expect(stateMod.getCurrentSessionId()).toBeGreaterThan(sessionId);
      expect(stateMod.getYtAutoplayIntent()).toBe(autoplay);
      expect(ytConstructor).toHaveBeenLastCalledWith(
        'youtube-player',
        expect.objectContaining({ videoId: 'finalVideo3' }),
      );
      expect(retainedPlayer.loadVideoById).not.toHaveBeenCalled();
    },
  );

  async function startGuestPrepareHarness(retained = true) {
    let residentVideoId = 'lastVideo01';
    let playerState = 5;
    let holdCommands = false;
    const player = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        if (!holdCommands) residentVideoId = videoId;
      }),
      loadVideoById: vi.fn(),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => playerState),
      getPlaylistIndex: vi.fn(() => -1),
      getVolume: vi.fn(() => 70),
      getVideoLoadedFraction: vi.fn(() => 1),
    } satisfies YouTubePlayerInstance;
    const handle = await startActivePlayer(player);
    const state = await import('../_state.ts');
    const iframe = await import('../iframe.ts');
    const playerModule = await import('../player.ts');
    const zeroModule = await import('../zero-start.ts');
    state.setYtPrimed(true);
    playerModule.stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Playlist',
        videoId: 'targetVid01',
        playlistId: 'PL_PREPARE',
      },
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    iframe.loadYouTubeVideo('targetVid01', null, false, 0);
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    lastTimerCallback('yt-retained-player-target-confirm')?.();
    expect(iframe.isRetainedYouTubePlayerParked(player)).toBe(false);
    if (!retained) iframe.forgetRetainedYouTubePlayer(player);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { peer: 'host', open: true } as DataConnection);
    setState('network.myId', 'guest');
    const init = vi
      .spyOn(zeroModule, 'initYouTubeZeroStart')
      .mockImplementation(
        (dependencies) => new zeroModule.YouTubeZeroStartControllerForTests(dependencies),
      );
    playerModule.initYouTube();
    const zero = new zeroModule.YouTubeZeroStartControllerForTests({
      ...init.mock.calls.at(-1)![0],
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
    });
    init.mockRestore();
    // The three zero-start facades answer from the real controller `zero`.
    vi.mocked(zeroModule.isYouTubeZeroStartInFlight).mockImplementation(() => zero.isInFlight());
    vi.mocked(zeroModule.isYouTubeZeroStartProtocolActive).mockImplementation(() =>
      zero.isProtocolActive(),
    );
    zeroStartFacade.handlePlayerState.mockImplementation((nextState) =>
      zero.handlePlayerStateChange(nextState),
    );
    holdCommands = true;
    vi.mocked(player.cueVideoById).mockClear();
    vi.mocked(player.loadVideoById).mockClear();
    const prepare = (videoId: string, sequence = 1) =>
      ({
        type: MSG.YOUTUBE_ZERO_START_PREPARE,
        version: 1,
        runId: `legacy-${sequence}`,
        sequence,
        queueItemId: SECOND_QUEUE_ITEM_ID,
        videoId,
        subIndex: 1,
        prepareAtHost: Date.now(),
        decisionAtHost: Date.now() + 2300,
        startDeadlineAtHost: Date.now() + 10000,
        hostPlatform: 'other',
      }) as const;
    return {
      player,
      handle,
      state,
      iframe,
      zero,
      prepare,
      setIdentity(videoId: string, nextState: number) {
        residentVideoId = videoId;
        playerState = nextState;
      },
    };
  }

  it.each(['legacy', 'canonical', 'resident-return'] as const)(
    'admits a newer PREPARE over a pending %s target through the canonical loader',
    async (pending) => {
      vi.useFakeTimers();
      try {
        const h = await startGuestPrepareHarness();
        if (pending === 'legacy') {
          expect(h.zero.handlePrepare('host', h.prepare('targetVid02'))).toBe(true);
          vi.advanceTimersByTime(100);
        } else h.iframe.loadYouTubeVideo('targetVid02', null, false, 1);
        expect(h.iframe.isRetainedYouTubePlayerParked(h.player)).toBe(true);
        const oldPoll = lastTimerCallback('yt-retained-player-target-confirm');
        const oldSession = h.state.getCurrentSessionId();
        const finalVideo = pending === 'resident-return' ? 'targetVid01' : 'targetVid03';
        expect(h.zero.handlePrepare('host', h.prepare(finalVideo, 2))).toBe(true);
        expect(h.state.getCurrentSessionId()).toBe(oldSession + 1);
        expect(h.state.getYtAutoplayIntent()).toBe(true);
        if (pending === 'resident-return')
          lastTimerCallback('yt-same-video-occurrence-handoff')?.();
        expect(h.player.cueVideoById).toHaveBeenLastCalledWith(finalVideo, 0);
        oldPoll?.();
        vi.advanceTimersByTime(100);
        expect(h.player.loadVideoById).toHaveBeenLastCalledWith(finalVideo, 0);
        zeroStartFacade.handlePlayerState.mockClear();
        h.setIdentity('targetVid02', 1);
        h.handle.fireStateChange(1);
        expect(zeroStartFacade.handlePlayerState).not.toHaveBeenCalled();
        h.setIdentity(finalVideo, 1);
        h.handle.fireStateChange(1);
        expect(zeroStartFacade.handlePlayerState).not.toHaveBeenCalled();
        lastTimerCallback('yt-retained-player-target-confirm')?.();
        lastTimerCallback('yt-retained-player-target-confirm')?.();
        expect(zeroStartFacade.handlePlayerState).toHaveBeenCalledWith(1);
        vi.advanceTimersByTime(500);
        expect(h.zero.getSnapshot().phase).toBe('settling');
        h.zero.cancel('cancelled', false);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([true, false])(
    'preserves a matching canonical PREPARE with retained=%s',
    async (retained) => {
      vi.useFakeTimers();
      try {
        const h = await startGuestPrepareHarness(retained);
        h.iframe.loadYouTubeVideo('targetVid02', null, false, 1);
        const session = h.state.getCurrentSessionId();
        const poll = lastTimerCallback('yt-retained-player-target-confirm');
        const cues = vi.mocked(h.player.cueVideoById).mock.calls.length;
        expect(h.zero.handlePrepare('host', h.prepare('targetVid02'))).toBe(true);
        expect(h.state.getCurrentSessionId()).toBe(session);
        expect(lastTimerCallback('yt-retained-player-target-confirm')).toBe(poll);
        expect(h.player.cueVideoById).toHaveBeenCalledTimes(cues);
        h.zero.cancel('cancelled', false);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([true, false])(
    'prepares a missing legacy descriptor with retained=%s',
    async (retained) => {
      vi.useFakeTimers();
      try {
        const h = await startGuestPrepareHarness(retained);
        expect(h.zero.handlePrepare('host', h.prepare('targetVid02'))).toBe(true);
        vi.advanceTimersByTime(100);
        expect(h.player.loadVideoById).toHaveBeenCalledWith('targetVid02', 0);
        h.setIdentity('targetVid02', 1);
        h.handle.fireStateChange(1);
        if (retained) {
          lastTimerCallback('yt-retained-player-target-confirm')?.();
          lastTimerCallback('yt-retained-player-target-confirm')?.();
        }
        vi.advanceTimersByTime(500);
        expect(h.zero.getSnapshot().phase).toBe('settling');
        h.zero.cancel('cancelled', false);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('keeps same-video reuse and rejects unauthorized or superseded PREPARE frames', async () => {
    vi.useFakeTimers();
    try {
      const h = await startGuestPrepareHarness();
      const session = h.state.getCurrentSessionId();
      expect(h.zero.handlePrepare('other', h.prepare('targetVid02'))).toBe(false);
      expect(h.zero.handlePrepare('host', h.prepare('targetVid01'))).toBe(true);
      expect(h.zero.getSnapshot().mediaAction).toBe('resident-reposition');
      expect(h.zero.handlePrepare('host', h.prepare('targetVid03'))).toBe(false);
      expect(h.state.getCurrentSessionId()).toBe(session);
      expect(h.player.cueVideoById).not.toHaveBeenCalled();
      expect(h.player.loadVideoById).not.toHaveBeenCalled();
      h.zero.cancel('cancelled', false);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([true, false])(
    'keeps a cold guest waiting for readiness with player=%s',
    async (hasPlayer) => {
      vi.useFakeTimers();
      try {
        const h = await startGuestPrepareHarness(false);
        h.state.setYouTubePlayer(null);
        const fresh = { ...h.player, cueVideoById: vi.fn(), loadVideoById: vi.fn() };
        const handle = installYtNamespace(fresh);
        if (hasPlayer) h.iframe.loadYouTubeVideo('targetVid02', null, false, 1);
        expect(h.state.isYtPlayerReady()).toBe(false);
        const session = h.state.getCurrentSessionId();
        expect(h.zero.handlePrepare('host', h.prepare('targetVid03'))).toBe(true);
        expect(h.zero.getSnapshot().phase).toBe('waiting-ready');
        expect(h.state.getCurrentSessionId()).toBe(session + (hasPlayer ? 1 : 0));
        expect(fresh.loadVideoById).not.toHaveBeenCalled();
        if (hasPlayer) {
          handle.fireReady();
          vi.advanceTimersByTime(100);
          expect(fresh.loadVideoById).toHaveBeenCalledWith('targetVid03', 0);
        }
        h.zero.cancel('cancelled', false);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('hands a failed PREPARE hard-mute to a fresh player and waits for its readiness', async () => {
    vi.useFakeTimers();
    try {
      const h = await startGuestPrepareHarness();
      const session = h.state.getCurrentSessionId();
      const fresh = { ...h.player, cueVideoById: vi.fn(), loadVideoById: vi.fn(), mute: vi.fn() };
      const handle = installYtNamespace(fresh);
      vi.mocked(h.player.mute!).mockImplementation(() => {
        throw new Error('mute failed');
      });
      expect(h.zero.handlePrepare('host', h.prepare('targetVid02'))).toBe(true);
      expect(h.player.destroy).toHaveBeenCalledOnce();
      expect(h.state.getYouTubePlayer()).toBe(fresh);
      expect(h.state.getCurrentSessionId()).toBe(session + 1);
      expect(h.state.getYtAutoplayIntent()).toBe(true);
      expect(h.zero.getSnapshot().phase).toBe('waiting-ready');
      handle.fireReady();
      vi.advanceTimersByTime(100);
      // Rebuilding loses iOS gesture readiness. PREPARE must not bypass it.
      expect(fresh.loadVideoById).not.toHaveBeenCalled();
      h.state.setYtPrimed(true);
      vi.advanceTimersByTime(100);
      expect(fresh.loadVideoById).toHaveBeenCalledWith('targetVid02', 0);
      expect(h.player.loadVideoById).not.toHaveBeenCalled();
      h.zero.cancel('cancelled', false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a matching single-video handoff while PREPARE selects its duplicate sub-index', async () => {
    vi.useFakeTimers();
    try {
      const h = await startGuestPrepareHarness();
      h.iframe.loadYouTubeVideo('targetVid02', null, false, 1);
      const session = h.state.getCurrentSessionId();
      const poll = lastTimerCallback('yt-retained-player-target-confirm');
      expect(h.zero.handlePrepare('host', { ...h.prepare('targetVid02'), subIndex: 3 })).toBe(true);
      expect(getState('youtube.currentSubIndex')).toBe(3);
      expect(h.state.getCurrentSessionId()).toBe(session);
      expect(lastTimerCallback('yt-retained-player-target-confirm')).toBe(poll);
      h.zero.cancel('cancelled', false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('rebuilds instead of loading the silent-prime sentinel as room media', async () => {
    let residentVideoId = 'lastVideo01';
    const retainedPlayer = {
      ...createMockYtPlayer(),
      cueVideoById: vi.fn((videoId: string) => {
        residentVideoId = videoId;
      }),
      getVideoData: vi.fn(() => ({ video_id: residentVideoId })),
      getPlayerState: vi.fn(() => 5),
    } satisfies YouTubePlayerInstance;
    await startActivePlayer(retainedPlayer);
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    stateMod.setYtPrimed(true);

    stopYouTubeMode();
    lastTimerCallback('yt-retained-player-park-confirm')?.();
    lastTimerCallback('yt-retained-player-park-confirm')?.();

    const freshTarget = createMockYtPlayer();
    const ytConstructor = window.YT!.Player as unknown as ReturnType<typeof vi.fn>;
    ytConstructor.mockImplementationOnce(function () {
      return freshTarget;
    });
    setState('playlist.items', [
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Invalid sentinel target',
        videoId: YOUTUBE_PRIME_VIDEO_ID,
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);

    loadYouTubeVideo(YOUTUBE_PRIME_VIDEO_ID, null, false, 0);

    expect(retainedPlayer.destroy).toHaveBeenCalledOnce();
    expect(stateMod.getYouTubePlayer()).toBe(freshTarget);
  });
});

describe('setup prime readiness observation', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('waits through a cold API load and iframe onReady without playing outside a gesture', async () => {
    const {
      precreateYouTubePlayer,
      primeYouTubePlayer,
      isYouTubePrimeReadyForGesture,
      waitForYouTubePrimeReady,
    } = await import('../iframe.ts');
    const { getYouTubePlayer } = await import('../_state.ts');
    const player = createMockYtPlayer();
    precreateYouTubePlayer();
    // The pre-created player parks before any playback mode exists, so the
    // parking helper itself must apply the accessibility state.
    const parkedWrapper = document.querySelector('.video-wrapper') as HTMLElement;
    expect(parkedWrapper.style.left).toBe('-9999px');
    expect(parkedWrapper.hasAttribute('inert')).toBe(true);
    const settled = vi.fn();
    const wait = waitForYouTubePrimeReady().then(settled);
    const script = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]',
    );
    expect(script).not.toBeNull();
    expect(isYouTubePrimeReadyForGesture()).toBe(false);
    expect(primeYouTubePlayer()).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).not.toHaveBeenCalled();

    const handle = installYtNamespace(player);
    // An API global callback alone does not prove this request loaded, and an
    // API load does not prove the iframe is ready to consume the setup gesture.
    window.onYouTubeIframeAPIReady?.();
    expect(getYouTubePlayer()).toBeNull();
    script!.dispatchEvent(new Event('load'));
    expect(getYouTubePlayer()).toBe(player);
    await vi.advanceTimersByTimeAsync(100);
    expect(isYouTubePrimeReadyForGesture()).toBe(false);
    expect(settled).not.toHaveBeenCalled();
    expect(player.playVideo).not.toHaveBeenCalled();

    handle.fireReady();
    expect(isYouTubePrimeReadyForGesture()).toBe(true);
    await vi.advanceTimersByTimeAsync(25);
    await wait;
    expect(settled).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    expect(player.playVideo).not.toHaveBeenCalled();
    expect(player.unMute).not.toHaveBeenCalled();

    // Setup must spend a later actual gesture on the synchronous prime seam.
    expect(primeYouTubePlayer()).toBe(true);
    expect(player.unMute).toHaveBeenCalledOnce();
    expect(player.playVideo).toHaveBeenCalledOnce();
    expect(vi.mocked(player.unMute!).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(player.playVideo).mock.invocationCallOrder[0],
    );
  });

  it('releases a failed API preparation at once without claiming readiness or retrying it', async () => {
    const { precreateYouTubePlayer, isYouTubePrimeReadyForGesture, waitForYouTubePrimeReady } =
      await import('../iframe.ts');
    const { isYtPriming, getYouTubePlayer } = await import('../_state.ts');
    precreateYouTubePlayer();
    const script = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]',
    );
    expect(script).not.toBeNull();
    const settled = vi.fn();
    const wait = waitForYouTubePrimeReady().then(settled);
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).not.toHaveBeenCalled();
    script!.dispatchEvent(new Event('error'));
    expect(isYtPriming()).toBe(false);
    // The quoted line the device check reads (pinned 2026-10-31).
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      ['[YouTube Prime] API load failed; tap-to-play fallback remains available'],
    ]);

    await vi.advanceTimersByTimeAsync(25);
    expect(settled).toHaveBeenCalledOnce();
    await wait;
    expect(isYouTubePrimeReadyForGesture()).toBe(false);
    expect(getYouTubePlayer()).toBeNull();
    expect(document.querySelector('script[src*="youtube.com/iframe_api"]')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    // A later setup prepares again, and its wait does not end on the old failure.
    precreateYouTubePlayer();
    const again = vi.fn();
    const retry = new AbortController();
    const rewait = waitForYouTubePrimeReady(retry.signal).then(again, () => undefined);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(again).not.toHaveBeenCalled();
    retry.abort();
    await rewait;
  });

  it('gives a preparation without an answer the whole deadline', async () => {
    const { precreateYouTubePlayer, isYouTubePrimeReadyForGesture, waitForYouTubePrimeReady } =
      await import('../iframe.ts');
    precreateYouTubePlayer();
    const settled = vi.fn();
    const wait = waitForYouTubePrimeReady().then(settled);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await wait;
    expect(isYouTubePrimeReadyForGesture()).toBe(false);
  });

  it.each(['constructor', 'player error'] as const)(
    'releases the wait at once when the silent player fails (%s)',
    async (failure) => {
      const { precreateYouTubePlayer, isYouTubePrimeReadyForGesture, waitForYouTubePrimeReady } =
        await import('../iframe.ts');
      const handle = installYtNamespace(createMockYtPlayer());
      if (failure === 'constructor') {
        vi.mocked(window.YT!.Player as unknown as ReturnType<typeof vi.fn>).mockImplementation(
          function () {
            throw new Error('blocked');
          },
        );
      }
      precreateYouTubePlayer();
      const settled = vi.fn();
      const wait = waitForYouTubePrimeReady().then(settled);
      if (failure === 'player error') handle.fireError(150);
      await vi.advanceTimersByTimeAsync(25);
      expect(settled).toHaveBeenCalledOnce();
      await wait;
      expect(isYouTubePrimeReadyForGesture()).toBe(false);
    },
  );

  it('cancels one setup waiter without cancelling another or modifying prime preparation', async () => {
    const { waitForYouTubePrimeReady } = await import('../iframe.ts');
    const { setYtPriming, isYtPriming, setYtPrimeReady } = await import('../_state.ts');
    setYtPriming(true);
    const controller = new AbortController();
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener');
    const firstWait = waitForYouTubePrimeReady(controller.signal);
    const cancelled = expect(firstWait).rejects.toMatchObject({ name: 'AbortError' });
    const secondSettled = vi.fn();
    const secondWait = waitForYouTubePrimeReady().then(secondSettled);
    expect(vi.getTimerCount()).toBe(2);

    controller.abort();
    await cancelled;
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(isYtPriming()).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    expect(secondSettled).not.toHaveBeenCalled();

    setYtPrimeReady(true);
    await vi.advanceTimersByTimeAsync(25);
    await secondWait;
    expect(secondSettled).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects a pre-aborted caller even when the player is already ready', async () => {
    const { waitForYouTubePrimeReady } = await import('../iframe.ts');
    const { setYtPrimeReady } = await import('../_state.ts');
    setYtPrimeReady(true);
    const controller = new AbortController();
    controller.abort();
    await expect(waitForYouTubePrimeReady(controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['ready', 'pending-bounce', 'primed'] as const)(
    'immediately accepts the existing %s state without changing the resident player',
    async (state) => {
      const { isYouTubePrimeReadyForGesture, waitForYouTubePrimeReady } =
        await import('../iframe.ts');
      const stateMod = await import('../_state.ts');
      const player = createMockYtPlayer();
      stateMod.setYouTubePlayer(player);
      if (state === 'ready') stateMod.setYtPrimeReady(true);
      else if (state === 'pending-bounce') stateMod.setYtPrimeBouncePending(true);
      else stateMod.setYtPrimed(true);

      expect(isYouTubePrimeReadyForGesture()).toBe(true);
      await waitForYouTubePrimeReady();
      expect(stateMod.getYouTubePlayer()).toBe(player);
      expect(player.playVideo).not.toHaveBeenCalled();
      expect(player.destroy).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    },
  );
});

describe('persistent prime transition supersession', () => {
  it('keeps a precreated player retryable when the setup tap beats onReady', async () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    const { precreateYouTubePlayer, primeYouTubePlayer } = await import('../iframe.ts');
    const stateMod = await import('../_state.ts');

    precreateYouTubePlayer();

    // The setup-start gesture arrived before the iframe was ready. It must not
    // invent an asynchronous play later from onReady.
    primeYouTubePlayer();
    expect(player.playVideo).not.toHaveBeenCalled();

    handle.fireReady();
    expect(stateMod.isYtPrimeReady()).toBe(true);
    expect(player.playVideo).not.toHaveBeenCalled();

    // A later, direct media gesture calls the same synchronous seam again.
    primeYouTubePlayer();
    expect(player.playVideo).toHaveBeenCalledOnce();
    expect(stateMod.isYtPrimeReady()).toBe(false);
    expect(stateMod.isYtPrimeBouncePending()).toBe(true);
  });

  it('re-arms a timed-out bounce without replaying outside the next gesture', async () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    const { precreateYouTubePlayer, primeYouTubePlayer } = await import('../iframe.ts');
    const stateMod = await import('../_state.ts');

    precreateYouTubePlayer();
    handle.fireReady();
    primeYouTubePlayer();
    expect(player.playVideo).toHaveBeenCalledOnce();

    const timeout = lastTimerCallback('yt-prime-bounce-timeout');
    expect(timeout).toBeDefined();
    timeout?.();

    // The timer is intentionally state-only: autoplay from this async callback
    // would lose the iOS user-activation token.
    expect(player.playVideo).toHaveBeenCalledOnce();
    expect(stateMod.isYtPrimeBouncePending()).toBe(false);
    expect(stateMod.isYtPrimeReady()).toBe(true);

    primeYouTubePlayer();
    expect(player.playVideo).toHaveBeenCalledTimes(2);
    expect(stateMod.isYtPrimeBouncePending()).toBe(true);
    expect(stateMod.isYtPrimeReady()).toBe(false);
  });

  it('lets the final gesture replace a pending bounce without an old timeout clearing it', async () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    const { precreateYouTubePlayer, primeYouTubePlayer } = await import('../iframe.ts');
    const stateMod = await import('../_state.ts');

    precreateYouTubePlayer();
    handle.fireReady();
    expect(primeYouTubePlayer()).toBe(true);
    expect(player.playVideo).toHaveBeenCalledOnce();
    const staleTimeout = lastTimerCallback('yt-prime-bounce-timeout');

    // The media-submit tap is the final usable activation. It must spend that
    // gesture on a fresh playVideo() call even while popup-open priming is
    // pending, and supersede every callback owned by the earlier attempt.
    expect(primeYouTubePlayer({ retryPending: true })).toBe(true);
    expect(player.playVideo).toHaveBeenCalledTimes(2);
    const activeTimeout = lastTimerCallback('yt-prime-bounce-timeout');
    expect(activeTimeout).not.toBe(staleTimeout);

    staleTimeout?.();
    expect(stateMod.isYtPrimeBouncePending()).toBe(true);
    expect(stateMod.isYtPrimeReady()).toBe(false);

    activeTimeout?.();
    expect(stateMod.isYtPrimeBouncePending()).toBe(false);
    expect(stateMod.isYtPrimeReady()).toBe(true);
    expect(player.playVideo).toHaveBeenCalledTimes(2);
  });

  it('re-arms a synchronous bounce failure for a later direct gesture', async () => {
    const player = createMockYtPlayer();
    const playVideo = vi
      .fn<() => void>()
      .mockImplementationOnce(() => {
        throw new Error('transient iframe rejection');
      })
      .mockImplementation(() => {});
    player.playVideo = playVideo;
    const handle = installYtNamespace(player);
    const { precreateYouTubePlayer, primeYouTubePlayer } = await import('../iframe.ts');
    const stateMod = await import('../_state.ts');

    precreateYouTubePlayer();
    handle.fireReady();
    primeYouTubePlayer();

    expect(playVideo).toHaveBeenCalledOnce();
    expect(stateMod.isYtPrimeBouncePending()).toBe(false);
    expect(stateMod.isYtPrimeReady()).toBe(true);
    // The quoted line the device check reads (pinned 2026-10-31).
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      [
        '[YouTube Prime] gesture bounce failed; tap-to-play fallback remains available',
        new Error('transient iframe rejection'),
      ],
    ]);

    primeYouTubePlayer();
    expect(playVideo).toHaveBeenCalledTimes(2);
    expect(stateMod.isYtPrimeBouncePending()).toBe(true);
    expect(stateMod.isYtPrimeReady()).toBe(false);
  });

  it('keeps an iframe-reported bounce error retryable and silent', async () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    const { precreateYouTubePlayer, primeYouTubePlayer } = await import('../iframe.ts');
    const stateMod = await import('../_state.ts');

    precreateYouTubePlayer();
    handle.fireReady();
    primeYouTubePlayer();
    showToastMock.mockClear();

    handle.fireError(5);

    expect(showToastMock).not.toHaveBeenCalled();
    expect(stateMod.isYtPrimeBouncePending()).toBe(false);
    expect(stateMod.isYtPrimeReady()).toBe(true);
    // The quoted line the device check reads (pinned 2026-10-31).
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      ['[YouTube Prime] player error during prime; tap-to-play fallback remains', 5],
    ]);

    primeYouTubePlayer();
    expect(player.playVideo).toHaveBeenCalledTimes(2);
    expect(stateMod.isYtPrimeBouncePending()).toBe(true);
    expect(stateMod.isYtPrimeReady()).toBe(false);
  });

  it('accepts a late PLAYING proof after the retry timeout without another play call', async () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    const { precreateYouTubePlayer, primeYouTubePlayer } = await import('../iframe.ts');
    const stateMod = await import('../_state.ts');

    precreateYouTubePlayer();
    handle.fireReady();
    primeYouTubePlayer();
    lastTimerCallback('yt-prime-bounce-timeout')?.();

    expect(stateMod.isYtPrimeReady()).toBe(true);
    expect(player.playVideo).toHaveBeenCalledOnce();

    handle.fireStateChange(1);

    expect(player.playVideo).toHaveBeenCalledOnce();
    expect(player.pauseVideo).toHaveBeenCalledOnce();
    expect(stateMod.isYtPrimed()).toBe(true);
    expect(stateMod.isYtPrimeReady()).toBe(false);
  });

  it('publishes runtime readiness when the iOS gesture bounce reaches PLAYING', async () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    const stateMod = await import('../_state.ts');
    const { loadYouTubeVideo } = await import('../iframe.ts');
    const readinessChanged = vi.fn();
    bus.on('youtube:zero-start-readiness-changed', readinessChanged);

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Prime target',
        videoId: 'realVideo01',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('realVideo01', null, false, 0);
    stateMod.setYtPrimed(false);
    stateMod.setYtPrimeBouncePending(true);

    handle.fireStateChange(1);

    expect(stateMod.isYtPrimed()).toBe(true);
    expect(stateMod.isYtPrimeBouncePending()).toBe(false);
    expect(readinessChanged).toHaveBeenCalledOnce();
    expect(player.pauseVideo).toHaveBeenCalled();
  });

  it('does not project a late silent-prime PLAYING event into the real room track', async () => {
    const player = createMockYtPlayer();
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Real',
        videoId: 'realVideo01',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('realVideo01', null, true, 0);

    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: YOUTUBE_PRIME_VIDEO_ID });
    vi.mocked(player.pauseVideo!).mockClear();
    broadcastMock.mockClear();

    handle.fireStateChange(1);

    expect(player.pauseVideo).toHaveBeenCalledTimes(1);
    expect(broadcastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.YOUTUBE_STATE }),
    );
  });
});

describe('same-video queue occurrence handoff', () => {
  it('does not depend on a fresh CUED event and ignores the late old callback', async () => {
    const player = createMockYtPlayer();
    const cueVideoById = vi.fn();
    player.cueVideoById = cueVideoById;
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'sameVideo01' });
    const handle = installYtNamespace(player);
    const {
      handoffSameVideoOccurrenceRestart,
      loadYouTubeVideo,
      prepareSameVideoOccurrenceRestart,
    } = await import('../iframe.ts');
    const { setPendingAutoSyncOnReady } = await import('../player.ts');

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'First occurrence',
        videoId: 'sameVideo01',
      } as unknown as PlaylistItem,
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Second occurrence',
        videoId: 'sameVideo01',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('sameVideo01', null, false, 0);
    // The outgoing resident iframe has already completed its own onReady.
    handle.fireReady();

    vi.mocked(player.pauseVideo!).mockClear();
    vi.mocked(player.stopVideo!).mockClear();
    vi.mocked(player.loadVideoById!).mockClear();
    vi.mocked(player.loadPlaylist!).mockClear();
    vi.mocked(player.cuePlaylist!).mockClear();
    cueVideoById.mockClear();
    setManagedTimerMock.mockClear();

    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    expect(prepareSameVideoOccurrenceRestart(SECOND_QUEUE_ITEM_ID, 'sameVideo01')).toBe(true);
    vi.mocked(player.getPlayerState!).mockReturnValue(1);
    loadYouTubeVideo('sameVideo01', 'resolved-playlist', false, 0);

    expect(player.pauseVideo).toHaveBeenCalledOnce();
    expect(player.stopVideo).not.toHaveBeenCalled();
    expect(player.loadVideoById).not.toHaveBeenCalled();
    expect(player.loadPlaylist).not.toHaveBeenCalled();
    expect(player.cuePlaylist).not.toHaveBeenCalled();
    expect(cueVideoById).not.toHaveBeenCalled();
    const staleFallback = lastTimerCallback('yt-same-video-occurrence-handoff');
    expect(staleFallback).toBeDefined();

    setPendingAutoSyncOnReady(true, {
      isTrackTransition: true,
      zeroStart: true,
      targetTime: 0,
      videoId: 'sameVideo01',
      skipSeek: true,
    });
    const autoPlay = vi.fn();
    bus.on('youtube:auto-play', autoPlay);

    expect(handoffSameVideoOccurrenceRestart(SECOND_QUEUE_ITEM_ID, 'sameVideo01')).toBe(true);
    expect(autoPlay).not.toHaveBeenCalled();

    // The outgoing occurrence's delayed PLAYING cannot consume the new start.
    handle.fireStateChange(1);
    expect(autoPlay).not.toHaveBeenCalled();

    vi.mocked(player.getPlayerState!).mockReturnValue(2);
    handle.fireStateChange(2);
    expect(autoPlay).toHaveBeenCalledOnce();
    expect(autoPlay).toHaveBeenCalledWith(
      expect.objectContaining({
        isTrackTransition: true,
        zeroStart: true,
        videoId: 'sameVideo01',
      }),
    );

    // A CUED callback from the outgoing occurrence has no pending intent left
    // to consume, and a manually invoked stale fallback cannot cue it again.
    handle.fireStateChange(5);
    staleFallback!();
    expect(autoPlay).toHaveBeenCalledOnce();
    expect(cueVideoById).not.toHaveBeenCalled();
  });

  it('completes same-video occurrence handoff immediately when player is in ended state', async () => {
    const player = createMockYtPlayer();
    player.cueVideoById = vi.fn();
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'sameVideoEnded' });
    const handle = installYtNamespace(player);
    const {
      handoffSameVideoOccurrenceRestart,
      loadYouTubeVideo,
      prepareSameVideoOccurrenceRestart,
    } = await import('../iframe.ts');
    const { setPendingAutoSyncOnReady } = await import('../player.ts');

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'First occurrence',
        videoId: 'sameVideoEnded',
      } as unknown as PlaylistItem,
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Second occurrence',
        videoId: 'sameVideoEnded',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('sameVideoEnded', null, false, 0);
    // The outgoing resident iframe has already completed its own onReady.
    handle.fireReady();

    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    expect(prepareSameVideoOccurrenceRestart(SECOND_QUEUE_ITEM_ID, 'sameVideoEnded')).toBe(true);
    // Simulate player having naturally finished playback and currently in ENDED (0) state
    vi.mocked(player.getPlayerState!).mockReturnValue(0);
    loadYouTubeVideo('sameVideoEnded', 'resolved-playlist', false, 0);

    setPendingAutoSyncOnReady(true, {
      isTrackTransition: true,
      zeroStart: true,
      targetTime: 0,
      videoId: 'sameVideoEnded',
      skipSeek: true,
    });
    const autoPlay = vi.fn();
    bus.on('youtube:auto-play', autoPlay);

    // Handoff should succeed immediately without waiting for any timer
    expect(handoffSameVideoOccurrenceRestart(SECOND_QUEUE_ITEM_ID, 'sameVideoEnded')).toBe(true);
    expect(autoPlay).toHaveBeenCalledOnce();
    expect(autoPlay).toHaveBeenCalledWith(
      expect.objectContaining({
        isTrackTransition: true,
        zeroStart: true,
        videoId: 'sameVideoEnded',
      }),
    );
  });

  it('keeps the old cue behavior for a same-video load without playlist handoff', async () => {
    const player = createMockYtPlayer();
    const cueVideoById = vi.fn();
    player.cueVideoById = cueVideoById;
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'sameVideo02' });
    installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Repeated URL',
        videoId: 'sameVideo02',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('sameVideo02', null, false, 0);
    cueVideoById.mockClear();
    setManagedTimerMock.mockClear();

    loadYouTubeVideo('sameVideo02', null, false, 0);
    expect(cueVideoById).not.toHaveBeenCalled();

    lastTimerCallback('yt-same-video-occurrence-handoff')!();
    expect(cueVideoById).toHaveBeenCalledOnce();
    expect(cueVideoById).toHaveBeenCalledWith('sameVideo02', 0);
  });

  it('forces a bounded handoff when PAUSED never arrives', async () => {
    const player = createMockYtPlayer();
    player.cueVideoById = vi.fn();
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'sameVideo03' });
    vi.mocked(player.getPlayerState!).mockReturnValue(1);
    const handle = installYtNamespace(player);
    const {
      handoffSameVideoOccurrenceRestart,
      loadYouTubeVideo,
      prepareSameVideoOccurrenceRestart,
    } = await import('../iframe.ts');
    const { isYtLoadInProgress } = await import('../_state.ts');
    const { setPendingAutoSyncOnReady } = await import('../player.ts');
    let now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'First occurrence',
        videoId: 'sameVideo03',
      } as unknown as PlaylistItem,
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Second occurrence',
        videoId: 'sameVideo03',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('sameVideo03', null, false, 0);
    // The outgoing resident iframe has already completed its own onReady.
    handle.fireReady();
    setManagedTimerMock.mockClear();

    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    expect(prepareSameVideoOccurrenceRestart(SECOND_QUEUE_ITEM_ID, 'sameVideo03')).toBe(true);
    loadYouTubeVideo('sameVideo03', null, false, 0);
    setPendingAutoSyncOnReady(true, {
      isTrackTransition: true,
      zeroStart: true,
      videoId: 'sameVideo03',
    });
    const autoPlay = vi.fn();
    bus.on('youtube:auto-play', autoPlay);

    expect(handoffSameVideoOccurrenceRestart(SECOND_QUEUE_ITEM_ID, 'sameVideo03')).toBe(true);
    expect(isYtLoadInProgress()).toBe(true);
    expect(autoPlay).not.toHaveBeenCalled();

    now += 501;
    lastTimerCallback('yt-same-video-occurrence-handoff')!();
    expect(autoPlay).toHaveBeenCalledOnce();
    expect(isYtLoadInProgress()).toBe(false);
  });

  it('releases quarantine and loading when pending consumption fails', async () => {
    const player = createMockYtPlayer();
    player.cueVideoById = vi.fn();
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'sameVideo04' });
    const handle = installYtNamespace(player);
    const {
      handoffSameVideoOccurrenceRestart,
      loadYouTubeVideo,
      prepareSameVideoOccurrenceRestart,
    } = await import('../iframe.ts');
    const { isYtLoadInProgress } = await import('../_state.ts');
    const { setPendingAutoSyncOnReady } = await import('../player.ts');

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'First occurrence',
        videoId: 'sameVideo04',
      } as unknown as PlaylistItem,
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Second occurrence',
        videoId: 'sameVideo04',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('sameVideo04', null, false, 0);
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    expect(prepareSameVideoOccurrenceRestart(SECOND_QUEUE_ITEM_ID, 'sameVideo04')).toBe(true);
    loadYouTubeVideo('sameVideo04', null, false, 0);
    setPendingAutoSyncOnReady(true, {
      isTrackTransition: true,
      zeroStart: true,
      videoId: 'differentVideo',
    });
    const autoPlay = vi.fn();
    bus.on('youtube:auto-play', autoPlay);

    expect(handoffSameVideoOccurrenceRestart(SECOND_QUEUE_ITEM_ID, 'sameVideo04')).toBe(true);
    expect(autoPlay).not.toHaveBeenCalled();
    expect(isYtLoadInProgress()).toBe(false);

    zeroStartFacade.handlePlayerState.mockClear();
    handle.fireStateChange(1);
    expect(zeroStartFacade.handlePlayerState).toHaveBeenCalledWith(1);
    setPendingAutoSyncOnReady(false);
  });

  it('releases a superseded occurrence without cueing or leaving loading active', async () => {
    const player = createMockYtPlayer();
    const cueVideoById = vi.fn();
    player.cueVideoById = cueVideoById;
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'sameVideo05' });
    installYtNamespace(player);
    const { loadYouTubeVideo, prepareSameVideoOccurrenceRestart } = await import('../iframe.ts');
    const { isYtLoadInProgress } = await import('../_state.ts');

    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'First occurrence',
        videoId: 'sameVideo05',
      } as unknown as PlaylistItem,
      {
        queueItemId: SECOND_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Second occurrence',
        videoId: 'sameVideo05',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    loadYouTubeVideo('sameVideo05', null, false, 0);
    setManagedTimerMock.mockClear();
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    expect(prepareSameVideoOccurrenceRestart(SECOND_QUEUE_ITEM_ID, 'sameVideo05')).toBe(true);
    loadYouTubeVideo('sameVideo05', null, false, 0);
    const staleFallback = lastTimerCallback('yt-same-video-occurrence-handoff');

    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    staleFallback!();
    expect(cueVideoById).not.toHaveBeenCalled();
    expect(isYtLoadInProgress()).toBe(false);
  });
});

describe('zero-start iframe projection barrier', () => {
  async function startPlainYouTubeVideo(player: YouTubePlayerInstance): Promise<YtTestHandle> {
    const handle = installYtNamespace(player);
    const { loadYouTubeVideo } = await import('../iframe.ts');
    setPlaybackYouTubePlaying();
    wireStopAllMediaChain();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Zero start video',
        videoId: 'zeroStart01',
      } as unknown as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    vi.mocked(player.getVideoData!).mockReturnValue({ video_id: 'zeroStart01' });
    loadYouTubeVideo('zeroStart01', null, true, 0);
    return handle;
  }

  it('consumes warm-up states before UI, ownership, and room broadcast projection', async () => {
    const player = createMockYtPlayer();
    const handle = await startPlainYouTubeVideo(player);
    const playStateUpdates = vi.fn();
    bus.on('ui:update-play-state', playStateUpdates);
    broadcastMock.mockClear();
    zeroStartFacade.inFlight = true;
    zeroStartFacade.active = true;
    zeroStartFacade.handlePlayerState.mockReturnValue(true);

    for (const state of [1, 2, 3, 5]) handle.fireStateChange(state);

    expect(zeroStartFacade.handlePlayerState.mock.calls.map(([state]) => state)).toEqual([
      1, 2, 3, 5,
    ]);
    expect(getState('playback.activity')).toBe('playing');
    expect(playStateUpdates).not.toHaveBeenCalled();
    expect(broadcastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.YOUTUBE_STATE }),
    );
  });

  it('projects the real release PLAYING once without emitting a second legacy release', async () => {
    const player = createMockYtPlayer();
    const handle = await startPlainYouTubeVideo(player);
    const { isYouTubeZeroStartProtocolActive } = await import('../zero-start.ts');
    const playStateUpdates = vi.fn();
    bus.on('ui:update-play-state', playStateUpdates);
    broadcastMock.mockClear();
    zeroStartFacade.inFlight = false;
    zeroStartFacade.active = true;
    zeroStartFacade.handlePlayerState.mockReturnValue(false);
    vi.mocked(isYouTubeZeroStartProtocolActive).mockClear();

    handle.fireStateChange(1);

    // The auxiliary state broadcast reads the protocol export, which holds it.
    expect(isYouTubeZeroStartProtocolActive).toHaveBeenCalled();
    expect(getState('playback.activity')).toBe('playing');
    expect(playStateUpdates).toHaveBeenCalledTimes(1);
    expect(playStateUpdates).toHaveBeenCalledWith(true);
    expect(
      broadcastMock.mock.calls.filter(([message]) => message.type === MSG.YOUTUBE_STATE),
    ).toHaveLength(0);
  });

  it('broadcasts the same release PLAYING once when no zero-start protocol holds it', async () => {
    // Control for the row above: the 300 ms state dedupe does not hold this frame.
    const player = createMockYtPlayer();
    const handle = await startPlainYouTubeVideo(player);
    const playStateUpdates = vi.fn();
    bus.on('ui:update-play-state', playStateUpdates);
    broadcastMock.mockClear();
    zeroStartFacade.inFlight = false;
    zeroStartFacade.active = false;
    zeroStartFacade.handlePlayerState.mockReturnValue(false);

    handle.fireStateChange(1);

    expect(getState('playback.activity')).toBe('playing');
    expect(playStateUpdates).toHaveBeenCalledTimes(1);
    expect(playStateUpdates).toHaveBeenCalledWith(true);
    expect(
      broadcastMock.mock.calls.filter(([message]) => message.type === MSG.YOUTUBE_STATE),
    ).toHaveLength(1);
  });

  it('does not broadcast iframe state as legacy host authority in a PRO room', async () => {
    const player = createMockYtPlayer();
    const handle = await startPlainYouTubeVideo(player);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    zeroStartFacade.inFlight = false;
    zeroStartFacade.active = false;
    zeroStartFacade.handlePlayerState.mockReturnValue(false);
    broadcastMock.mockClear();

    handle.fireStateChange(1);

    expect(
      broadcastMock.mock.calls.filter(([message]) => message.type === MSG.YOUTUBE_STATE),
    ).toHaveLength(0);
  });

  it('rejects stale outgoing metadata while an explicit playlist target is loading', async () => {
    const player = createMockYtPlayer(['oldVideo01', 'newVideo02']);
    vi.mocked(player.getPlaylistIndex!).mockReturnValue(0);
    const handle = await startPlainYouTubeVideo(player);
    handle.fireReady();
    vi.mocked(player.getVideoData!).mockReturnValue({
      video_id: 'oldVideo01',
      title: 'Outgoing title',
      author: 'Outgoing channel',
    });

    const stateMod = await import('../_state.ts');
    stateMod.setCachedYtPlaylistIdx(0);
    const { expectYouTubeMetadataVideoIdFromSync } = await import('../iframe-runtime-bridge.ts');
    // This fixture morphs the initial plain-video player into native-playlist
    // state without calling loadYouTubeVideo(null, playlistId), so mirror that
    // load's metadata-target reset explicitly.
    expectYouTubeMetadataVideoIdFromSync(null);
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Playlist',
        title: 'Playlist',
        videoId: 'oldVideo01',
        playlistId: 'PL_METADATA',
      } as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setState('youtube.currentSubIndex', 1);
    setState('youtube.subItemsMap', {
      PL_METADATA: {
        ids: ['oldVideo01', 'newVideo02'],
        titles: ['Outgoing title', 'Expected next title'],
      },
    });
    setPlaybackTrackMeta({
      queueItemId: QUEUE_ITEM_ID,
      type: 'youtube',
      name: 'Expected next title',
      title: 'Expected next title',
      videoId: 'oldVideo01',
      playlistId: 'PL_METADATA',
    });

    lastTimerCallback('youtubeUILoop')?.();

    expect(getState('player.currentTrackMeta')).toMatchObject({ title: 'Expected next title' });
    expect(getState('player.currentTrackMeta')?.artist).toBeUndefined();
  });

  it('keeps the explicit video identity fence closed before a playlist manifest arrives', async () => {
    const player = createMockYtPlayer(['oldVideo01', 'newVideo02']);
    vi.mocked(player.getPlaylistIndex!).mockReturnValue(0);
    const handle = await startPlainYouTubeVideo(player);
    handle.fireReady();
    vi.mocked(player.getVideoData!).mockReturnValue({
      video_id: 'oldVideo01',
      title: 'Outgoing title',
      author: 'Outgoing channel',
    });

    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Playlist',
        title: 'Playlist',
        videoId: 'oldVideo01',
        playlistId: 'PL_METADATA',
      } as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setState('youtube.currentSubIndex', 1);
    setState('youtube.subItemsMap', {});
    setPlaybackTrackMeta({
      queueItemId: QUEUE_ITEM_ID,
      type: 'youtube',
      name: 'Expected next title',
      title: 'Expected next title',
      videoId: 'oldVideo01',
      playlistId: 'PL_METADATA',
    });

    const { loadYouTubeVideo } = await import('../iframe.ts');
    loadYouTubeVideo('newVideo02', null, false, 1);
    lastTimerCallback('youtubeUILoop')?.();

    expect(getState('player.currentTrackMeta')).toMatchObject({ title: 'Expected next title' });
    expect(getState('player.currentTrackMeta')?.artist).toBeUndefined();
  });

  it('accepts exact metadata from a native playlist index transition', async () => {
    const player = createMockYtPlayer(['oldVideo01', 'newVideo02']);
    vi.mocked(player.getPlaylistIndex!).mockReturnValue(1);
    const handle = await startPlainYouTubeVideo(player);
    handle.fireReady();
    vi.mocked(player.getVideoData!).mockReturnValue({
      video_id: 'newVideo02',
      title: 'New exact title',
      author: 'New exact channel',
    });

    const stateMod = await import('../_state.ts');
    stateMod.setCachedYtPlaylistIdx(0);
    const { expectYouTubeMetadataVideoIdFromSync } = await import('../iframe-runtime-bridge.ts');
    expectYouTubeMetadataVideoIdFromSync(null);
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Playlist',
        title: 'Playlist',
        videoId: 'oldVideo01',
        playlistId: 'PL_METADATA',
      } as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setState('youtube.currentSubIndex', 0);
    setState('youtube.subItemsMap', {
      PL_METADATA: {
        ids: ['oldVideo01', 'newVideo02'],
        titles: ['Outgoing title', 'New exact title'],
      },
    });
    setPlaybackTrackMeta({
      queueItemId: QUEUE_ITEM_ID,
      type: 'youtube',
      name: 'Outgoing title',
      title: 'Outgoing title',
      artist: 'Outgoing channel',
      videoId: 'oldVideo01',
      playlistId: 'PL_METADATA',
    });
    const metadataEvents: Array<TrackMeta | null> = [];
    bus.on('state:player.currentTrackMeta', (metadata) =>
      metadataEvents.push(metadata as TrackMeta | null),
    );

    lastTimerCallback('youtubeUILoop')?.();

    expect(getState('youtube.currentSubIndex')).toBe(1);
    expect(metadataEvents).toContainEqual(
      expect.objectContaining({ title: 'New exact title', artist: 'New exact channel' }),
    );
    expect(getState('player.currentTrackMeta')).toMatchObject({
      title: 'New exact title',
      artist: 'New exact channel',
    });
  });

  it('clears the outgoing channel when exact native metadata has no author yet', async () => {
    const player = createMockYtPlayer(['oldVideo01', 'newVideo02']);
    vi.mocked(player.getPlaylistIndex!).mockReturnValue(1);
    const handle = await startPlainYouTubeVideo(player);
    handle.fireReady();
    vi.mocked(player.getVideoData!).mockReturnValue({
      video_id: 'newVideo02',
      title: 'New exact title',
    });

    const stateMod = await import('../_state.ts');
    stateMod.setCachedYtPlaylistIdx(0);
    const { expectYouTubeMetadataVideoIdFromSync } = await import('../iframe-runtime-bridge.ts');
    expectYouTubeMetadataVideoIdFromSync(null);
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'Playlist',
        title: 'Playlist',
        videoId: 'oldVideo01',
        playlistId: 'PL_METADATA',
      } as PlaylistItem,
    ]);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setState('youtube.currentSubIndex', 0);
    setState('youtube.subItemsMap', {
      PL_METADATA: {
        ids: ['oldVideo01', 'newVideo02'],
        titles: ['Outgoing title', 'New exact title'],
      },
    });
    setPlaybackTrackMeta({
      queueItemId: QUEUE_ITEM_ID,
      type: 'youtube',
      name: 'Outgoing title',
      title: 'Outgoing title',
      artist: 'Outgoing channel',
      videoId: 'oldVideo01',
      playlistId: 'PL_METADATA',
    });

    lastTimerCallback('youtubeUILoop')?.();

    expect(getState('player.currentTrackMeta')).toMatchObject({ title: 'New exact title' });
    expect(getState('player.currentTrackMeta')?.artist).toBeUndefined();
  });

  it('keeps the legacy UI heartbeat and auto-advance loop inert while in-flight', async () => {
    const player = createMockYtPlayer();
    vi.mocked(player.getCurrentTime!).mockReturnValue(9.5);
    vi.mocked(player.getDuration!).mockReturnValue(10);
    vi.mocked(player.getPlayerState!).mockReturnValue(1);
    vi.mocked(player.getPlaylistIndex!).mockReturnValue(0);
    const handle = await startPlainYouTubeVideo(player);
    handle.fireReady();
    const uiTick = lastTimerCallback('youtubeUILoop');
    expect(uiTick).toBeDefined();

    const timeUpdates = vi.fn();
    const autoAdvance = vi.fn();
    bus.on('ui:time-update', timeUpdates);
    bus.on('youtube:try-next-internal', autoAdvance);
    setManagedTimerMock.mockClear();
    zeroStartFacade.inFlight = true;
    zeroStartFacade.active = true;
    const { isYouTubeZeroStartInFlight } = await import('../zero-start.ts');
    vi.mocked(isYouTubeZeroStartInFlight).mockClear();

    uiTick!();

    // The UI loop's gate reads the in-flight export.
    expect(isYouTubeZeroStartInFlight).toHaveBeenCalled();
    expect(timeUpdates).not.toHaveBeenCalled();
    expect(autoAdvance).not.toHaveBeenCalled();
    expect(setManagedTimerMock.mock.calls.some(([name]) => name === 'youtubeSyncLoop')).toBe(false);
  });
});
