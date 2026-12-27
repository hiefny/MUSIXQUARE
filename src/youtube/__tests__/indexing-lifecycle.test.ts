/**
 * @vitest-environment jsdom
 *
 * Regression tests for the YouTube load lifecycle: the reuse of a retained
 * iframe, the IFrame API script, a stop, and playlist rows that load one video
 * from their complete server manifest.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { MSG } from '../../core/constants.ts';
import { clearManagedTimer, setManagedTimer } from '../../core/timers.ts';
import { showToast } from '../../ui/toast.ts';
import { broadcast } from '../../network/peer.ts';
import { setPlaybackFilePlaying, setPlaybackYouTubePlaying } from '../../player/ownership.ts';
import type { PlaylistItem } from '../../types/index.ts';
import type { YouTubePlayerInstance } from '../_state.ts';
import { SCRIPT_LOAD_TIMEOUT_MS } from '../constants.ts';

const FILE_QUEUE_ITEM_ID = '66666666-6666-4666-8666-666666666666';
const YOUTUBE_QUEUE_ITEM_ID = '77777777-7777-4777-8777-777777777777';

// ─── Mocks (cloned from player.test.ts — keep in sync) ────────────────────

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const i18nFixture = vi.hoisted(() => ({ locale: 'en' as 'en' | 'ja' }));

vi.mock('../../i18n/index.ts', () => ({
  t: vi.fn((key: string) =>
    i18nFixture.locale === 'ja' && key === 'common.youtube_video' ? 'YouTube動画' : key,
  ),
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

vi.mock('../../network/protocol.ts', () => ({
  registerHandlers: vi.fn(),
  verifyOperator: vi.fn(() => true),
}));

vi.mock('../../audio/engine.ts', () => ({
  initAudio: vi.fn(async () => {}),
}));

vi.mock('../../audio/effects.ts', () => ({
  applySettings: vi.fn(async () => {}),
}));

vi.mock('../../ui/player-controls.ts', () => ({
  showPlacementToastForChannel: vi.fn(),
  updateRoleBadge: vi.fn(),
  updateInviteCodeUI: vi.fn(),
}));

vi.mock('../search.ts', () => ({
  extractYouTubeVideoId: vi.fn((url: string) => {
    const m = url.match(/v=([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
  }),
  extractYouTubePlaylistId: vi.fn(() => null),
  getYouTubeInputIntent: vi.fn(() => ({ kind: 'invalid-url' })),
  getPrefetchedYouTubePlaylistManifest: vi.fn(() => null),
  resolveYouTubePlaylistManifest: vi.fn(),
  getSelectedYouTubeSearchResult: vi.fn(() => null),
  isPreviewedYouTubePlaylistRefused: vi.fn(() => false),
  searchYouTubeFromInput: vi.fn(),
  clearYouTubeInputState: vi.fn(),
  fetchYouTubePreview: vi.fn(),
  fetchPlaylistSubTitles: vi.fn(),
  cancelSubTitleFetch: vi.fn(),
}));

// player.ts imports the oEmbed fetcher from the oembed.ts leaf (not search.ts).
vi.mock('../oembed.ts', () => ({
  fetchOEmbedTitle: vi.fn(async () => 'Test Title'),
  getCachedOEmbedMetadata: vi.fn(() => null),
}));

vi.mock('../sync.ts', () => ({
  broadcastYouTubeSync: vi.fn(),
  invalidateGuestYouTubeTimeline: vi.fn(),
  guestRendezvousSync: vi.fn(() => ({ status: 'not-ready' })),
  isGuestYouTubeTransitionPending: vi.fn(() => false),
  resetAdDetection: vi.fn(),
  initYouTubeSync: vi.fn(),
  resetYouTubeSyncState: vi.fn(),
  suppressDriftUntil: vi.fn(),
}));

vi.mock('../standard-host-manual-offset-gate.ts', () => ({
  adoptPendingManualOffsetInput: vi.fn(),
  deferPastStandardHostManualOffset: vi.fn(() => false),
  isStandardHostManualOffsetTransactionPending: vi.fn(() => false),
  resetStandardHostManualOffsetTransaction: vi.fn(),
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
const clearManagedTimerMock = vi.mocked(clearManagedTimer);
const showToastMock = vi.mocked(showToast);
const broadcastMock = vi.mocked(broadcast);

/** Latest registered callback for a managed timer name (timers are mocked —
 *  poll/timeout steps must be driven manually; vi.useFakeTimers does NOT
 *  fire managed timers). SessionScope.timer routes through the same mock. */
function matchesTimerName(actual: string, logicalName: string): boolean {
  return actual === logicalName || actual.endsWith(`:${logicalName}`);
}

function lastTimerCallback(name: string): (() => void) | undefined {
  const calls = setManagedTimerMock.mock.calls.filter(([timerName]) =>
    matchesTimerName(timerName, name),
  );
  return calls.length > 0 ? calls[calls.length - 1][1] : undefined;
}

function createMockYtPlayer(playlistIds: string[] = []): YouTubePlayerInstance {
  let muted = false;
  return {
    cueVideoById: vi.fn(),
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
  fireStateChange: (state: number) => void;
}

function installYtNamespace(player: YouTubePlayerInstance): YtTestHandle {
  let capturedOnStateChange:
    ((event: { data: number; target: YouTubePlayerInstance }) => void) | undefined;
  (window as unknown as { YT: unknown }).YT = {
    Player: vi.fn(function (
      _target: string,
      options: {
        events: {
          onStateChange?: (event: { data: number; target: YouTubePlayerInstance }) => void;
        };
      },
    ) {
      capturedOnStateChange = options.events.onStateChange;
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
    fireStateChange: (state: number) => {
      if (!capturedOnStateChange) throw new Error('onStateChange was never captured');
      capturedOnStateChange({ data: state, target: player });
    },
  };
}

/** Mirror the prod stop chain: loadYouTubeVideo's player:stop-all-media emit
 *  reaches stopYouTubeMode via stopAllMedia → 'youtube:stop-mode'
 *  (transport.ts). initYouTube registers the youtube:stop-mode listener. */
function wireStopAllMediaChain(): void {
  bus.on('player:stop-all-media', () => {
    bus.emit('youtube:stop-mode', { silent: false });
  });
}

beforeEach(async () => {
  resetState();
  bus.clear();
  vi.clearAllMocks();
  vi.useFakeTimers();
  i18nFixture.locale = 'en';
  const stateMod = await import('../_state.ts');
  stateMod.resetYouTubeModuleState();

  // loadYouTubeVideo requires a .video-wrapper host for the iframe container.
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document
    .querySelectorAll('script[src*="youtube.com/iframe_api"]')
    .forEach((script) => script.remove());
  delete (window as unknown as { YT?: unknown }).YT;
  delete (window as unknown as { onYouTubeIframeAPIReady?: unknown }).onYouTubeIframeAPIReady;
});

/** Load one video of a playlist row into the iframe, as every load does. */
async function loadPlaylistRowVideo(videoId: string, playlistId: string): Promise<void> {
  const { initYouTube } = await import('../player.ts');
  const items = getState('playlist.items');
  if (!items.some((item) => item.queueItemId === YOUTUBE_QUEUE_ITEM_ID)) {
    setState('playlist.items', [
      ...items,
      {
        queueItemId: YOUTUBE_QUEUE_ITEM_ID,
        type: 'youtube',
        name: playlistId,
        videoId,
        playlistId,
      },
    ]);
  }
  setState('playlist.currentQueueItemId', YOUTUBE_QUEUE_ITEM_ID);
  initYouTube();
  wireStopAllMediaChain();
  const { loadYouTubeVideo } = await import('../iframe.ts');
  loadYouTubeVideo(videoId, null, false);
}

// ─── Tests ─────────────────────────────────────────────────────────────────

describe('YouTube load lifecycle', () => {
  it('projects the active non-English locale into the created iframe title', async () => {
    const player = createMockYtPlayer();
    installYtNamespace(player);
    setPlaybackYouTubePlaying();
    i18nFixture.locale = 'ja';
    const iframe = document.createElement('iframe');
    document.getElementById('youtube-player-container')?.appendChild(iframe);
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    const { loadYouTubeVideo } = await import('../iframe.ts');

    loadYouTubeVideo('localized01', null, false, 0);
    expect(window.YT?.Player).toHaveBeenCalledOnce();
    expect(iframe.title).toBe('');

    frames.forEach((callback) => callback(0));
    expect(iframe.title).toBe('YouTube動画');
    expect(iframe.getAttribute('data-i18n-title')).toBe('common.youtube_video');
  });

  it('routes sync-owned iframe mutations through the initialized runtime bridge', async () => {
    const stateMod = await import('../_state.ts');
    await import('../iframe.ts');
    const { hideYouTubeTapToPlayGateFromSync, invalidateYtDurationCacheFromSync } =
      await import('../iframe-runtime-bridge.ts');
    const overlay = document.createElement('button');
    overlay.id = 'youtube-ios-sync-overlay';
    document.body.appendChild(overlay);
    stateMod.setCachedYtDuration(123);

    invalidateYtDurationCacheFromSync();
    hideYouTubeTapToPlayGateFromSync();

    expect(stateMod.getCachedYtDuration()).toBe(0);
    expect(document.getElementById('youtube-ios-sync-overlay')).toBeNull();
  });

  it('activates the complete host runtime when a retained player is reused', async () => {
    const stateMod = await import('../_state.ts');
    const syncMod = await import('../sync.ts');
    const { initYouTube, loadYouTubeVideo } = await import('../player.ts');
    const player = createMockYtPlayer();
    const volumeApply = vi.fn();

    installYtNamespace(player);
    stateMod.setYouTubePlayer(player);
    stateMod.markYtPlayerReady(player);
    stateMod.setYtPrimed(true); // Retention path used by the persistent iOS iframe.
    setPlaybackFilePlaying();
    setState('network.appRole', 'host');
    bus.on('audio:apply-youtube-volume', volumeApply);
    initYouTube();
    wireStopAllMediaChain();

    loadYouTubeVideo('persistent1', null, true, 0);

    expect(player.destroy).not.toHaveBeenCalled();
    expect(player.pauseVideo).toHaveBeenCalled();
    expect(player.stopVideo).not.toHaveBeenCalled();
    expect(player.loadVideoById).toHaveBeenCalledWith('persistent1');
    expect(lastTimerCallback('youtubeUILoop')).toBeTypeOf('function');
    expect(lastTimerCallback('youtubeSyncLoop')).toBeTypeOf('function');
    expect(volumeApply).toHaveBeenCalledTimes(1);

    lastTimerCallback('youtubeSyncLoop')?.();
    expect(syncMod.broadcastYouTubeSync).toHaveBeenCalledWith(false);
  });

  it('does not inherit the host heartbeat when a retained player is reused as a guest', async () => {
    const stateMod = await import('../_state.ts');
    const { initYouTube, loadYouTubeVideo } = await import('../player.ts');
    const player = createMockYtPlayer();

    installYtNamespace(player);
    stateMod.setYouTubePlayer(player);
    stateMod.markYtPlayerReady(player);
    stateMod.setYtPrimed(true);
    setPlaybackFilePlaying();
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as never);
    initYouTube();
    wireStopAllMediaChain();

    loadYouTubeVideo('persistent2', null, false, 0);

    expect(lastTimerCallback('youtubeUILoop')).toBeTypeOf('function');
    expect(lastTimerCallback('youtubeSyncLoop')).toBeUndefined();
    expect(clearManagedTimerMock).toHaveBeenCalledWith('youtubeSyncLoop');
  });

  it('does not mistake a coordinator-free PRO endpoint for a legacy host', async () => {
    const stateMod = await import('../_state.ts');
    const { initYouTube, loadYouTubeVideo } = await import('../player.ts');
    const player = createMockYtPlayer();

    installYtNamespace(player);
    stateMod.setYouTubePlayer(player);
    stateMod.markYtPlayerReady(player);
    stateMod.setYtPrimed(true);
    setPlaybackFilePlaying();
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    initYouTube();
    wireStopAllMediaChain();

    loadYouTubeVideo('persistent-pro', null, true, 0);

    expect(lastTimerCallback('youtubeUILoop')).toBeTypeOf('function');
    expect(lastTimerCallback('youtubeSyncLoop')).toBeUndefined();
    expect(clearManagedTimerMock).toHaveBeenCalledWith('youtubeSyncLoop');
  });

  it('self-heals a missing host heartbeat while the retained UI runtime is alive', async () => {
    const stateMod = await import('../_state.ts');
    const { initYouTube, loadYouTubeVideo } = await import('../player.ts');
    const player = createMockYtPlayer();

    installYtNamespace(player);
    stateMod.setYouTubePlayer(player);
    stateMod.markYtPlayerReady(player);
    stateMod.setYtPrimed(true);
    setPlaybackFilePlaying();
    setState('network.appRole', 'host');
    initYouTube();
    wireStopAllMediaChain();
    loadYouTubeVideo('persistent3', null, true, 0);

    const uiTick = lastTimerCallback('youtubeUILoop');
    expect(uiTick).toBeTypeOf('function');
    setManagedTimerMock.mockClear();

    uiTick?.();

    expect(lastTimerCallback('youtubeSyncLoop')).toBeTypeOf('function');
  });

  it('deferred navigation acquires a complete server manifest without cueing a native playlist', async () => {
    const stateMod = await import('../_state.ts');
    const { initYouTube } = await import('../player.ts');
    const { resolveYouTubePlaylistManifest } = await import('../search.ts');
    const player = createMockYtPlayer(['partial']);
    installYtNamespace(player);
    vi.mocked(resolveYouTubePlaylistManifest).mockResolvedValueOnce({
      playlistId: 'PL_HAPPY',
      videoId: 'a',
      videoIds: ['a', 'b', 'c'],
      title: 'Playlist',
    });
    setPlaybackFilePlaying();
    setState('playlist.items', [
      {
        queueItemId: YOUTUBE_QUEUE_ITEM_ID,
        type: 'youtube',
        videoId: 'a',
        playlistId: 'PL_HAPPY',
        name: 'Playlist',
      },
    ]);
    setState('playlist.currentQueueItemId', YOUTUBE_QUEUE_ITEM_ID);
    initYouTube();
    wireStopAllMediaChain();
    bus.emit('youtube:load', 'a', 'PL_HAPPY', YOUTUBE_QUEUE_ITEM_ID, false, 1);
    await vi.waitFor(() => expect(stateMod.getYouTubePlayer()).toBe(player));
    expect(getState('youtube.subItemsMap').PL_HAPPY).toMatchObject({
      ids: ['a', 'b', 'c'],
      manifestComplete: true,
    });
    expect(window.YT?.Player).toHaveBeenCalledWith(
      'youtube-player',
      expect.objectContaining({ videoId: 'b' }),
    );
    expect(player.cuePlaylist).not.toHaveBeenCalled();
  });

  it('loads a prepared manifest as one concrete video and keeps fetching titles', async () => {
    const { initYouTube } = await import('../player.ts');
    const { cancelSubTitleFetch, fetchPlaylistSubTitles } = await import('../search.ts');
    const player = createMockYtPlayer();
    installYtNamespace(player);

    setPlaybackFilePlaying();
    setState('playlist.items', [
      {
        queueItemId: YOUTUBE_QUEUE_ITEM_ID,
        type: 'youtube',
        videoId: 'cachedFirst',
        playlistId: 'PL_CACHED',
        name: 'Cached Playlist',
      },
    ] satisfies PlaylistItem[]);
    setState('playlist.currentQueueItemId', YOUTUBE_QUEUE_ITEM_ID);
    setState('youtube.subItemsMap', {
      PL_CACHED: {
        ids: ['cachedFirst', 'cachedSecond', 'cachedThird'],
        manifestComplete: true,
        titles: [],
      },
    });

    initYouTube();
    wireStopAllMediaChain();
    // playlist.ts resolves the concrete video and deliberately removes the
    // playlist ID at the physical iframe boundary.
    bus.emit('youtube:load', 'cachedSecond', null, YOUTUBE_QUEUE_ITEM_ID, false, 1);

    expect(window.YT?.Player).toHaveBeenCalledOnce();
    expect(window.YT?.Player).toHaveBeenCalledWith(
      'youtube-player',
      expect.objectContaining({
        playerVars: expect.objectContaining({ origin: window.location.origin, controls: 0 }),
      }),
    );
    const playerConfig = vi.mocked(window.YT!.Player).mock.calls[0]?.[1];
    expect(playerConfig?.playerVars).not.toHaveProperty('cc_load_policy');
    expect(window.YT?.Player).toHaveBeenCalledWith(
      'youtube-player',
      expect.objectContaining({
        videoId: 'cachedSecond',
        playerVars: expect.not.objectContaining({
          list: 'PL_CACHED',
          listType: 'playlist',
        }),
      }),
    );
    expect(player.cuePlaylist).not.toHaveBeenCalled();
    expect(player.loadPlaylist).not.toHaveBeenCalled();
    expect(fetchPlaylistSubTitles).toHaveBeenCalledWith('PL_CACHED', [
      'cachedFirst',
      'cachedSecond',
      'cachedThird',
    ]);
    expect(cancelSubTitleFetch).not.toHaveBeenCalled();
    expect(getState('playlist.items')[0]).toMatchObject({
      playlistId: 'PL_CACHED',
      videoId: 'cachedFirst',
    });
  });

  it('does not re-index a complete one-item server manifest', async () => {
    const stateMod = await import('../_state.ts');
    const { initYouTube } = await import('../player.ts');
    const player = createMockYtPlayer();
    installYtNamespace(player);

    setPlaybackFilePlaying();
    setState('playlist.items', [
      {
        queueItemId: YOUTUBE_QUEUE_ITEM_ID,
        type: 'youtube',
        videoId: 'singleVideo',
        playlistId: 'PL_SINGLE',
        name: 'Single-item playlist',
      },
    ] satisfies PlaylistItem[]);
    setState('playlist.currentQueueItemId', YOUTUBE_QUEUE_ITEM_ID);
    stateMod.updateSubItemIds('PL_SINGLE', ['singleVideo'], { manifestComplete: true });

    initYouTube();
    wireStopAllMediaChain();
    bus.emit('youtube:load', 'singleVideo', 'PL_SINGLE', YOUTUBE_QUEUE_ITEM_ID, false, 0);

    expect(window.YT?.Player).toHaveBeenCalledWith(
      'youtube-player',
      expect.objectContaining({
        videoId: 'singleVideo',
        playerVars: expect.not.objectContaining({
          list: 'PL_SINGLE',
          listType: 'playlist',
        }),
      }),
    );
    expect(player.cuePlaylist).not.toHaveBeenCalled();
  });

  it('loads the one video of a PRO row whose list is not here, never the list', async () => {
    const { initYouTube } = await import('../player.ts');
    const player = createMockYtPlayer(['native1', 'native2']);
    const yt = installYtNamespace(player);
    setState('room.context', {
      kind: 'pro',
      roomId: 'pro-list-room',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    setState('playlist.items', [
      {
        queueItemId: YOUTUBE_QUEUE_ITEM_ID,
        type: 'youtube',
        videoId: 'rowVideo',
        playlistId: 'PL_UNKNOWN',
        name: 'Playlist without a list',
      },
    ]);
    setState('playlist.currentQueueItemId', YOUTUBE_QUEUE_ITEM_ID);

    initYouTube();
    wireStopAllMediaChain();
    bus.emit('youtube:load', 'rowVideo', 'PL_UNKNOWN', YOUTUBE_QUEUE_ITEM_ID, false, 0);
    yt.fireStateChange(5);

    const options = vi.mocked(window.YT!.Player).mock.calls[0]?.[1];
    expect(options).toMatchObject({ videoId: 'rowVideo' });
    expect(options?.playerVars).not.toHaveProperty('list');
    expect(player.getPlaylist).not.toHaveBeenCalled();
    expect(getState('youtube.subItemsMap').PL_UNKNOWN).toBeUndefined();
  });

  it.each([
    ['nothing plays and no track is selected', true, null],
    ['a loaded file is selected but was not played yet', false, FILE_QUEUE_ITEM_ID],
  ] as const)('adds a complete playlist while %s: starts %s', async (_case, starts, selected) => {
    const { initYouTube } = await import('../player.ts');
    const { getYouTubeInputIntent, resolveYouTubePlaylistManifest } = await import('../search.ts');
    const player = createMockYtPlayer(['partial']);
    installYtNamespace(player);
    setState('playlist.items', [
      {
        queueItemId: FILE_QUEUE_ITEM_ID,
        type: 'file',
        name: 'song.mp3',
        videoId: null,
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', selected);
    const url = 'https://www.youtube.com/watch?v=ibaEntry000&list=PL_IBA';
    const input = document.createElement('div');
    input.id = 'youtube-url-input';
    input.textContent = url;
    document.body.appendChild(input);
    vi.mocked(getYouTubeInputIntent).mockReturnValueOnce({
      kind: 'video-url',
      raw: url,
      videoId: 'ibaEntry000',
      playlistId: 'PL_IBA',
      query: null,
    });
    vi.mocked(resolveYouTubePlaylistManifest).mockResolvedValueOnce({
      playlistId: 'PL_IBA',
      videoId: 'iba1',
      videoIds: ['iba1', 'iba2', 'iba3'],
      title: 'Playlist',
    });
    initYouTube();
    wireStopAllMediaChain();
    bus.emit('youtube:load-from-input');
    await vi.waitFor(() => expect(getState('playlist.items')).toHaveLength(2));
    expect(getState('youtube.subItemsMap').PL_IBA).toMatchObject({
      ids: ['iba1', 'iba2', 'iba3'],
      manifestComplete: true,
    });
    const added = getState('playlist.items')[1]!.queueItemId;
    expect(getState('playlist.currentQueueItemId')).toBe(starts ? added : selected);
    expect(
      showToastMock.mock.calls.filter(([text]) => text === 'youtube.added_to_playlist'),
    ).toEqual(starts ? [] : [['youtube.added_to_playlist', { afterWindow: expect.any(Function) }]]);
    expect(
      broadcastMock.mock.calls
        .map(([message]) => message)
        .filter((message) => message.type === MSG.YOUTUBE_PLAY),
    ).toEqual(starts ? [expect.objectContaining({ queueItemId: added, videoId: 'iba1' })] : []);
    expect(player.cuePlaylist).not.toHaveBeenCalled();
  });

  it('stray CUED on a retained player after a real exit is a no-op', async () => {
    const stateMod = await import('../_state.ts');
    const { stopYouTubeMode } = await import('../player.ts');
    const player = createMockYtPlayer(['r1', 'r2']);
    const yt = installYtNamespace(player);

    await loadPlaylistRowVideo('vidEntry', 'PL_RETAIN');

    // The exact room occurrence is parked on the owned silent prime while the
    // gesture-proven iframe survives. A queued CUED still belongs to teardown.
    stateMod.setYtPrimed(true);
    stopYouTubeMode();
    expect(stateMod.getYouTubePlayer()).not.toBeNull();

    broadcastMock.mockClear();
    setManagedTimerMock.mockClear();
    yt.fireStateChange(5);

    expect(setManagedTimerMock).not.toHaveBeenCalled();
    expect(broadcastMock).not.toHaveBeenCalled();
  });

  it('ends a load whose API script never answers', async () => {
    const stateMod = await import('../_state.ts');
    // No window.YT: the script attempt itself must own a real bounded deadline;
    // managed outer timers are mocked in this suite and cannot rescue it.
    await loadPlaylistRowVideo('vidEntry', 'PL_TIMEOUT');
    expect(stateMod.isYtScriptLoading()).toBe(true);

    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS);

    expect(stateMod.isYtScriptLoading()).toBe(false);
    expect(getState('playback.mode')).toBeNull();
    expect(showToastMock).toHaveBeenCalledWith('youtube.load_timeout');
    expect(document.querySelector('script[src*="youtube.com/iframe_api"]')).toBeNull();
  });

  it('recovers from a hung script and fences late settlement away from the retry', async () => {
    const stateMod = await import('../_state.ts');
    await loadPlaylistRowVideo('vidEntry', 'PL_HUNG');
    const firstScript = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]',
    );
    const lateReady = window.onYouTubeIframeAPIReady;
    expect(firstScript).not.toBeNull();

    vi.advanceTimersByTime(SCRIPT_LOAD_TIMEOUT_MS);
    expect(firstScript?.isConnected).toBe(false);
    expect(stateMod.isYtScriptLoading()).toBe(false);

    showToastMock.mockClear();
    const { loadYouTubeVideo } = await import('../iframe.ts');
    loadYouTubeVideo('retryVideo', null, false);
    const secondScript = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]',
    );
    expect(secondScript).not.toBeNull();
    expect(secondScript).not.toBe(firstScript);
    expect(stateMod.isYtScriptLoading()).toBe(true);

    const retryPlayer = createMockYtPlayer(['retryVideo']);
    installYtNamespace(retryPlayer);
    const playerConstructor = vi.mocked(window.YT!.Player);

    // A removed predecessor can still have an already-queued event/callback.
    // Neither may flush the current attempt before its own script loads.
    firstScript?.dispatchEvent(new Event('load'));
    lateReady?.();
    expect(playerConstructor).not.toHaveBeenCalled();
    expect(stateMod.getYouTubePlayer()).toBeNull();

    secondScript?.dispatchEvent(new Event('load'));

    expect(playerConstructor).toHaveBeenCalledOnce();
    expect(stateMod.getYouTubePlayer()).toBe(retryPlayer);
    expect(stateMod.isYtScriptLoading()).toBe(false);
    expect(
      showToastMock.mock.calls.filter(
        ([message]) => message === 'youtube.load_timeout' || message === 'youtube.load_fail',
      ),
    ).toHaveLength(0);
  });
});
