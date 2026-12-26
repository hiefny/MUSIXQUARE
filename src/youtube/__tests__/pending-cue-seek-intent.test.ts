/**
 * @vitest-environment jsdom
 * Real playlist selection, YouTube load listener, and native indexing callbacks.
 * External peers/metadata and iframe are modeled; timers, ownership, sync and UI handlers are real.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { MSG } from '../../core/constants.ts';
import { broadcast, safeSend } from '../../network/peer.ts';
import { verifyOperator } from '../../network/protocol.ts';
import type { DataConnection } from '../../types/index.ts';
import type { YouTubePlayerInstance } from '../_state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { SCRIPT_LOAD_TIMEOUT_MS } from '../constants.ts';
import { makeFakeYtPlayer } from './__helpers__/fake-yt-player.ts';
import { makeIframeLive } from './__helpers__/live-iframe.ts';
import { setPlaybackYouTubePaused, setPlaybackSystemAudioPlaying } from '../../player/ownership.ts';

// Only external peers, metadata, audio initialization and incidental UI are mocked.

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../i18n/index.ts', () => ({
  t: vi.fn((key: string) => key),
}));

vi.mock('../../network/peer.ts', () => ({
  broadcast: vi.fn(),
  safeSend: vi.fn(() => true),
  sendToHost: vi.fn(),
}));

type Handler = (data: Record<string, unknown>, conn: DataConnection) => unknown;
const registered = vi.hoisted(() => new Map<string, Handler>());
vi.mock('../../network/protocol.ts', () => ({
  registerHandlers: vi.fn((handlers: Record<string, Handler>) => {
    for (const [type, handler] of Object.entries(handlers)) registered.set(type, handler);
  }),
  verifyOperator: vi.fn(() => true),
}));

vi.mock('../../audio/engine.ts', () => ({
  initAudio: vi.fn(async () => {}),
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
  fetchPlaylistSubTitles: vi.fn(async () => {}),
  cancelSubTitleFetch: vi.fn(),
}));

// player.ts imports the oEmbed fetcher from the oembed.ts leaf (not search.ts).
vi.mock('../oembed.ts', () => ({
  fetchOEmbedTitle: vi.fn(async () => 'Test Title'),
}));

vi.mock('../../ui/toast.ts', () => ({
  showToast: vi.fn(),
  showLoader: vi.fn(),
}));

vi.mock('../../ui/dom.ts', () => ({
  animateTransition: vi.fn((fn: () => void) => fn()),
}));

// ─── Harness ───────────────────────────────────────────────────────────────

const broadcastMock = vi.mocked(broadcast);

interface YtTestHandle {
  fireReady: () => void;
  fireStateChange: (state: number) => void;
  fireError: (code: number) => void;
}

function installYtNamespace(player: YouTubePlayerInstance): YtTestHandle {
  let capturedOnReady: ((event: { target: YouTubePlayerInstance }) => void) | undefined;
  let capturedOnStateChange:
    ((event: { data: number; target: YouTubePlayerInstance }) => void) | undefined;
  let capturedOnError: typeof capturedOnStateChange;
  (window as unknown as { YT: unknown }).YT = {
    Player: vi.fn(function (
      _target: string,
      options: {
        events: {
          onReady?: (event: { target: YouTubePlayerInstance }) => void;
          onStateChange?: (event: { data: number; target: YouTubePlayerInstance }) => void;
          onError?: (event: { data: number; target: YouTubePlayerInstance }) => void;
        };
      },
    ) {
      capturedOnStateChange = options.events.onStateChange;
      capturedOnReady = options.events.onReady;
      capturedOnError = options.events.onError;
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
    fireReady: () => {
      if (!capturedOnReady) throw new Error('onReady was never captured');
      capturedOnReady({ target: player });
    },
    fireStateChange: (state: number) => {
      if (!capturedOnStateChange) throw new Error('onStateChange was never captured');
      capturedOnStateChange({ data: state, target: player });
    },
    fireError: (code: number) => {
      if (!capturedOnError) throw new Error('onError was never captured');
      capturedOnError({ data: code, target: player });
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
  registered.clear();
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
  clearAllManagedTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document
    .querySelectorAll('script[src*="youtube.com/iframe_api"]')
    .forEach((script) => script.remove());
  delete (window as unknown as { YT?: unknown }).YT;
  delete (window as unknown as { onYouTubeIframeAPIReady?: unknown }).onYouTubeIframeAPIReady;
});

const A = '77777777-7777-4777-8777-777777777777';
const B = '88888888-8888-4888-8888-888888888888';
const VID_A = 'abcdefghijk';
const VID_B = 'lmnopqrstuv';

function makeNativePlayer(initial: Parameters<typeof makeFakeYtPlayer>[0]) {
  return Object.assign(makeFakeYtPlayer(initial), {
    loadPlaylist: vi.fn(),
    cuePlaylist: vi.fn(),
  });
}

async function fixture() {
  const { playTrack } = await import('../../player/playlist.ts');
  const { seekTo, stopPlayback } = await import('../../player/transport.ts');
  const playerMod = await import('../player.ts');
  const state = await import('../_state.ts');
  await (
    await import('../standard-host-manual-offset-gate.ts')
  ).prepareStandardHostManualOffsetRuntimeForTests();
  setState('network.appRole', 'host');
  setState('network.myId', 'host');
  setState('network.sessionCode', '100001');
  setState('setup.sessionStarted', true);
  (await import('../../network/shared-clock.ts')).setIsHostClock(true);
  setState('room.context', {
    kind: 'standard',
    roomId: '100001',
    role: 'coordinator',
    coordinatorId: 'host',
    epoch: 1,
    snapshotRevision: 1,
    capabilities: ['playback.control', 'queue.mutate'],
  });
  setState('playlist.items', [
    { queueItemId: A, type: 'youtube', name: 'A', videoId: VID_A, playlistId: null },
    { queueItemId: B, type: 'youtube', name: 'B', videoId: VID_B, playlistId: null },
  ]);
  const player = makeNativePlayer({
    __videoId: VID_A,
    __state: 2,
    __currentTime: 20,
    __duration: 180,
    __advanceClock: true,
    __autoPlayOnLoad: true,
  });
  const completeCue = player.cueVideoById;
  const cues: Array<[string, number]> = [];
  player.cueVideoById = (id, seconds = 0) => {
    cues.push([id, seconds]);
  };
  const yt = installYtNamespace(player);
  const sync = await import('../sync.ts');
  sync.resetYouTubeSyncState();
  sync.initYouTubeSync();
  playerMod.initYouTube();
  wireStopAllMediaChain();
  // Build one real iframe ownership epoch before issuing successor selections.
  await playTrack(A, 0, { explicitPlaybackIntent: false });
  yt.fireReady();
  player.__onStateChange = (e) => yt.fireStateChange(e.data);
  playerMod.cancelYtAutoSync();
  setPlaybackYouTubePaused();
  player.__setState(2, false);
  cues.length = 0;
  player.__log.length = 0;
  broadcastMock.mockClear();
  return {
    player,
    state,
    playerMod,
    playTrack,
    seekTo,
    stopPlayback,
    cues,
    yt,
    /** Complete every later cue inside its command, as a fast player does. */
    cueAtOnce() {
      player.cueVideoById = completeCue;
    },
    finishCue() {
      const cue = cues.shift();
      expect(cue).toBeDefined();
      completeCue(...cue!);
    },
  };
}

describe('pending cue and latest accepted playback intent', () => {
  it.each([
    { readyDelayMs: 0, latestIntent: 'replay', expectedTarget: 0 },
    { readyDelayMs: 100, latestIntent: 'replay', expectedTarget: 0 },
    { readyDelayMs: 0, latestIntent: 'replay-then-seek', expectedTarget: 70 },
    { readyDelayMs: 0, latestIntent: 'seek-then-replay', expectedTarget: 0 },
    { readyDelayMs: 0, latestIntent: 'replay-then-pause', expectedTarget: 0 },
    { readyDelayMs: 0, latestIntent: 'replay-then-stop', expectedTarget: 0 },
  ])(
    'keeps cold same-qid $latestIntent stable after READY at $readyDelayMs ms',
    async ({ readyDelayMs, latestIntent, expectedTarget }) => {
      const { playTrack } = await import('../../player/playlist.ts');
      const playerMod = await import('../player.ts');
      const state = await import('../_state.ts');
      await (
        await import('../standard-host-manual-offset-gate.ts')
      ).prepareStandardHostManualOffsetRuntimeForTests();
      setState('network.appRole', 'host');
      setState('network.myId', 'host');
      setState('network.sessionCode', '100001');
      setState('setup.sessionStarted', true);
      (await import('../../network/shared-clock.ts')).setIsHostClock(true);
      setState('room.context', {
        kind: 'standard',
        roomId: '100001',
        role: 'coordinator',
        coordinatorId: 'host',
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['playback.control', 'queue.mutate'],
      });
      const player = makeNativePlayer({
        __videoId: VID_A,
        __state: -1,
        __currentTime: 0,
        __duration: 180,
        __advanceClock: true,
        __autoPlayOnLoad: true,
      });
      const yt = installYtNamespace(player);
      player.__onStateChange = (event) => yt.fireStateChange(event.data);
      const sync = await import('../sync.ts');
      sync.resetYouTubeSyncState();
      sync.initYouTubeSync();
      playerMod.initYouTube();
      wireStopAllMediaChain();

      // The real chat path arms the first paused load. Its facade already exposes
      // the target video, but its independently controlled READY has not arrived.
      bus.emit('youtube:load-from-chat', `https://www.youtube.com/watch?v=${VID_A}`);
      const qid = getState('playlist.currentQueueItemId');
      expect(qid).not.toBeNull();
      expect(state.getYouTubePlayer()).toBe(player);
      expect(state.isYtPlayerReady()).toBe(false);
      expect(playerMod.getPendingAutoSyncOnReadyForTests()).toBe(true);
      const initialSession = state.getCurrentSessionId();
      const physicalLoads = () =>
        player.__log.filter((call) => ['loadVideoById', 'cueVideoById'].includes(call.op));
      const initialPhysicalLoads = physicalLoads().length;
      const repeatedLoad = vi.fn();
      bus.on('youtube:load', repeatedLoad);

      // Match the product QA helper's second, explicit intent on this same qid.
      await playTrack(qid!, undefined, { explicitPlaybackIntent: true });
      if (latestIntent === 'replay-then-seek' || latestIntent === 'seek-then-replay') {
        const { seekTo } = await import('../../player/transport.ts');
        seekTo(70);
        if (latestIntent === 'seek-then-replay') {
          await playTrack(qid!, undefined, { explicitPlaybackIntent: true });
        }
      }
      const pendingAfterReplay = playerMod.getPendingAutoSyncOnReadyForTests();
      // The explicit replay must retain a readiness-owned intent, rather than
      // replacing it with one physical command against an unready facade.
      expect.soft(pendingAfterReplay).toBe(true);
      expect.soft(state.getCurrentSessionId()).toBe(initialSession);
      expect.soft(repeatedLoad).not.toHaveBeenCalled();
      expect.soft(physicalLoads()).toHaveLength(initialPhysicalLoads);
      // Exercise both orderings: READY before any deferred cue timer, or after
      // two readiness-watchdog opportunities. Neither may lose the latest intent.
      if (readyDelayMs > 0) await vi.advanceTimersByTimeAsync(readyDelayMs);
      expect.soft(state.isYtPlayerReady()).toBe(false);
      expect.soft(playerMod.getPendingAutoSyncOnReadyForTests()).toBe(true);
      const cancelled = latestIntent === 'replay-then-pause' || latestIntent === 'replay-then-stop';
      if (latestIntent === 'replay-then-pause') bus.emit('youtube:set-local-paused', true);
      if (latestIntent === 'replay-then-stop') {
        (await import('../../player/transport.ts')).stopPlayback();
      }
      if (cancelled) expect(playerMod.getPendingAutoSyncOnReadyForTests()).toBe(false);
      const beforeLateReady = player.__log.length;

      // Match the existing fake iframe's cold READY boundary: it reports CUED,
      // invokes onReady, then delivers the CUED callback. A pre-ready play call is
      // not evidence that the newly ready iframe will keep playing afterwards.
      player.__setState(5, false);
      yt.fireReady();
      yt.fireStateChange(5);
      await vi.advanceTimersByTimeAsync(4000);

      if (cancelled) {
        expect(player.getPlayerState()).not.toBe(1);
        expect(
          player.__log.slice(beforeLateReady).filter((call) => call.op === 'playVideo'),
        ).toHaveLength(0);
        expect(playerMod.getPendingAutoSyncOnReadyForTests()).toBe(false);
        return;
      }
      expect(state.isYtPlayerReady()).toBe(true);
      expect(state.getCurrentSessionId()).toBe(initialSession);
      expect(physicalLoads()).toHaveLength(initialPhysicalLoads);
      expect(getState('playlist.currentQueueItemId')).toBe(qid);
      expect(player.getPlayerState(), `pending after early replay: ${pendingAfterReplay}`).toBe(1);
      expect(player.getCurrentTime()).toBeGreaterThanOrEqual(expectedTarget);
      expect(player.getCurrentTime()).toBeLessThan(expectedTarget + 6);
    },
  );

  it('keeps a same-qid replay readiness-owned while a ready iframe is still loading', async () => {
    const h = await fixture();
    await h.playTrack(B, 0, { explicitPlaybackIntent: true });
    // The target metadata can arrive before the cue's completion notification.
    const callback = h.player.__onStateChange;
    h.player.__onStateChange = undefined;
    h.finishCue();
    h.player.__onStateChange = callback;
    h.state.setYtLoadInProgress(true);
    expect(h.state.isYtPlayerReady()).toBe(true);
    expect(h.player.getVideoData().video_id).toBe(VID_B);
    expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(true);
    const autoPlay = vi.fn();
    const remove = bus.on('youtube:auto-play', autoPlay);

    await h.playTrack(B, 0, { explicitPlaybackIntent: true });

    expect.soft(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(true);
    expect.soft(autoPlay).not.toHaveBeenCalled();
    h.state.setYtLoadInProgress(false);
    h.yt.fireStateChange(5);
    await vi.advanceTimersByTimeAsync(4000);
    expect(h.player.getPlayerState()).toBe(1);
    expect(getState('playlist.currentQueueItemId')).toBe(B);
    remove();
  });

  it('control: resolved successor cue starts at zero', async () => {
    const h = await fixture();
    await h.playTrack(B, 0, { explicitPlaybackIntent: true });
    h.finishCue();
    await vi.advanceTimersByTimeAsync(4000);
    expect(h.player.getVideoData().video_id).toBe(VID_B);
    expect(h.player.getPlayerState()).toBe(1);
    expect(h.player.getCurrentTime()).toBeLessThan(6);
  });

  it('pending cue must retain latest pause after user selects next track', async () => {
    const h = await fixture();
    await h.playTrack(B, 0, { explicitPlaybackIntent: true });
    bus.emit('youtube:set-local-paused', true);
    h.finishCue();
    await vi.advanceTimersByTimeAsync(4000);
    expect(h.player.getPlayerState()).not.toBe(1);
  });
});
it.each([
  ['legacy', 'event'],
  ['legacy', 'watchdog'],
  ['v2', 'event'],
  ['v2', 'watchdog'],
] as const)(
  'physical cue before event: %s UI seek remains authoritative through %s readiness',
  async (protocol, readiness) => {
    const h = await fixture();
    document.body.insertAdjacentHTML(
      'beforeend',
      '<input id="seek-slider" type="range" min="0" max="180" step="1"><span id="time-curr"></span><span id="time-dur"></span>',
    );
    const { initSeekBar } = await import('../../ui/seekbar.ts');
    initSeekBar();
    const peer = { peer: 'peer-guest', open: true, send: vi.fn(), close: vi.fn(), on: vi.fn() };
    setState('network.activeHostConnByPeerId', new Map([['peer-guest', peer]]));
    if (protocol === 'v2') {
      const z = await import('../zero-start.ts');
      expect(
        z.handleYouTubeZeroStartCapability('peer-guest', {
          type: MSG.YOUTUBE_ZERO_START_CAPABILITY,
          version: 2,
          platform: 'other',
          ready: true,
        }),
      ).toBe(true);
      expect(z.canUseYouTubeZeroStart()).toBe(true);
    }
    await h.playTrack(B, 0, { explicitPlaybackIntent: true });
    // Complete the cue command before the seek. Delay only delivery of its CUED event.
    const callback = h.player.__onStateChange;
    h.player.__onStateChange = undefined;
    h.finishCue();
    h.player.__onStateChange = callback;
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    expect(slider.getAttribute('aria-disabled')).toBe('false');
    // Existing duration is still present until the iframe UI refresh; no product state injection.
    expect(Number(slider.max)).toBeGreaterThanOrEqual(70);
    slider.value = '70';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.dispatchEvent(new Event('change', { bubbles: true }));
    expect(h.player.getCurrentTime()).toBe(70);
    broadcastMock.mockClear();
    if (readiness === 'event') h.yt.fireStateChange(5);
    await vi.advanceTimersByTimeAsync(100);
    const stateFrames = broadcastMock.mock.calls
      .map((c) => c[0])
      .filter((m) => m.type === MSG.YOUTUBE_STATE);
    expect(stateFrames).not.toHaveLength(0);
    expect(stateFrames.every((frame) => frame.time >= 70)).toBe(true);
    if (protocol === 'v2') {
      await vi.advanceTimersByTimeAsync(4000);
      expect(h.player.getCurrentTime()).toBeGreaterThanOrEqual(70);
    } else {
      h.playerMod.cancelYtAutoSync();
      clearAllManagedTimers();
      const sync = await import('../sync.ts');
      sync.resetYouTubeSyncState();
      const host = { ...peer, peer: 'host' };
      setState('network.appRole', 'guest');
      setState('network.hostConn', host);
      setState('room.context', { ...getState('room.context'), role: 'member', capabilities: [] });
      const guest = makeNativePlayer({
        __videoId: VID_B,
        __state: 2,
        __currentTime: 70,
        __duration: 180,
      });
      h.state.setYouTubePlayer(guest);
      h.state.markYtPlayerReady(guest);
      setPlaybackYouTubePaused();
      for (const frame of stateFrames) registered.get(MSG.YOUTUBE_STATE)!(frame, host);
      expect(guest.getCurrentTime()).toBeGreaterThanOrEqual(70);
    }
  },
);

async function cueWithoutNotification(h: Awaited<ReturnType<typeof fixture>>) {
  await h.playTrack(B, 0, { explicitPlaybackIntent: true });
  const callback = h.player.__onStateChange;
  h.player.__onStateChange = undefined;
  h.finishCue();
  h.player.__onStateChange = callback;
}

it.each(['paused', 'stale-playing'] as const)(
  'retains readiness while native cue and later seeks are queued FIFO (%s)',
  async (reportedState) => {
    const h = await fixture();
    await h.playTrack(B, 0, { explicitPlaybackIntent: true });
    const seek = h.player.seekTo;
    const getPlayerState = h.player.getPlayerState;
    const queuedSeeks: Array<[number, boolean?]> = [];
    h.player.seekTo = (...args) => {
      queuedSeeks.push(args);
    };
    // Native API state can lag behind the earlier stop/cue commands. This
    // models only the external iframe boundary, not application ownership.
    if (reportedState === 'stale-playing') h.player.getPlayerState = () => 1;
    h.seekTo(70);
    h.seekTo(95);
    expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(true);
    expect(h.player.getVideoData().video_id).toBe(VID_A);
    const callback = h.player.__onStateChange;
    h.player.__onStateChange = undefined;
    h.player.getPlayerState = getPlayerState;
    h.player.seekTo = seek;
    h.finishCue();
    for (const args of queuedSeeks) seek(...args);
    h.player.__onStateChange = callback;
    broadcastMock.mockClear();
    h.yt.fireStateChange(5);
    await vi.advanceTimersByTimeAsync(4500);
    expect(h.player.getVideoData().video_id).toBe(VID_B);
    expect(h.player.getPlayerState()).toBe(1);
    expect(h.player.getCurrentTime()).toBeGreaterThanOrEqual(95);
    const starts = broadcastMock.mock.calls
      .map((call) => call[0])
      .filter((frame) => frame.type === MSG.YOUTUBE_STATE)
      .filter((frame) => frame.state === 1);
    // The native PLAYING event also broadcasts; the scheduled Stage 1
    // must be emitted only once, and every frame must carry the new target.
    expect(starts.filter((frame) => frame.hostPlayAt === 0)).toHaveLength(1);
    expect(starts.every((frame) => frame.videoId === VID_B && frame.time === 95)).toBe(true);
    expect(starts[0]).toMatchObject({ videoId: VID_B, time: 95 });
  },
);

it('keeps the last absolute/relative seek and the canonical target with a host offset', async () => {
  const h = await fixture();
  await cueWithoutNotification(h);
  setState('sync.youtubeLocalOffset', 0.75);
  h.seekTo(70);
  h.seekTo(95);
  bus.emit('youtube:skip-time', -5);
  broadcastMock.mockClear();
  h.yt.fireStateChange(5);
  await vi.advanceTimersByTimeAsync(100);
  const frames = broadcastMock.mock.calls
    .map((call) => call[0])
    .filter((frame) => frame.type === MSG.YOUTUBE_STATE);
  expect(frames).not.toHaveLength(0);
  expect(frames.every((frame) => frame.time === 90)).toBe(true);
  await vi.advanceTimersByTimeAsync(4500);
  expect(h.player.getCurrentTime()).toBeGreaterThan(89);
  expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(false);
});

describe('a newcomer during a video switch', () => {
  const newcomer = {
    peer: 'peer-newcomer',
    open: true,
    send: vi.fn(),
    close: vi.fn(),
    on: vi.fn(),
  };
  const framesTo = (type: string) =>
    vi
      .mocked(safeSend)
      .mock.calls.filter(([target]) => target === newcomer)
      .map(([, frame]) => frame as Record<string, unknown>)
      .filter((frame) => frame.type === type);

  it('gets only the selected video at once and takes part in its start', async () => {
    const h = await fixture();
    const zeroStart = await import('../zero-start.ts');
    await h.playTrack(B, 0, { explicitPlaybackIntent: true });
    setState('network.activeHostConnByPeerId', new Map([[newcomer.peer, newcomer]]));
    h.player.__setState(1, false);
    bus.emit('network:peer-connected', newcomer);
    zeroStart.handleYouTubeZeroStartCapability(newcomer.peer, {
      type: MSG.YOUTUBE_ZERO_START_CAPABILITY,
      version: 2,
      platform: 'other',
      ready: true,
    });
    const selected = [{ queueItemId: B, videoId: VID_B, autoplay: false }];
    expect(framesTo(MSG.YOUTUBE_PLAY)).toMatchObject(selected);
    expect(framesTo(MSG.YOUTUBE_SYNC)).toMatchObject([{ videoId: VID_B, state: 2, time: 0 }]);

    await vi.advanceTimersByTimeAsync(300);
    expect(framesTo(MSG.YOUTUBE_ZERO_START_PREPARE)).toEqual([]);
    h.finishCue();
    await vi.advanceTimersByTimeAsync(100);
    expect(framesTo(MSG.YOUTUBE_ZERO_START_PREPARE)).toMatchObject([{ videoId: VID_B }]);
    expect(framesTo(MSG.YOUTUBE_PLAY)).toMatchObject(selected);
  });

  it.each([
    ['another track', false],
    ['another video of the same playlist', true],
  ])('hears of no outgoing video while the host switches to %s', async (_target, inPlaylist) => {
    const h = await fixture();
    const target = inPlaylist ? A : B;
    if (inPlaylist) {
      const playlistId = 'PLswitch0001';
      setState('youtube.subItemsMap', {
        [playlistId]: { ids: [VID_A, VID_B], titles: ['A', 'B'], manifestComplete: true },
      });
      setState(
        'playlist.items',
        getState('playlist.items').map((item) =>
          item.queueItemId === A ? { ...item, playlistId } : item,
        ),
      );
      setState('youtube.currentSubIndex', 0);
    }
    // It arrives while the outgoing video plays, so its second alignment is still owed.
    h.player.__setState(1, false);
    bus.emit('network:peer-connected', newcomer);
    expect(framesTo(MSG.YOUTUBE_STATE)).toMatchObject([{ videoId: VID_A, state: 1 }]);
    vi.mocked(safeSend).mockClear();

    await h.playTrack(target, inPlaylist ? 1 : 0, { explicitPlaybackIntent: true });
    h.player.__setState(1, false);
    broadcastMock.mockClear();
    await vi.advanceTimersByTimeAsync(7_000);
    const named = () =>
      [
        ...broadcastMock.mock.calls.map(([frame]) => frame as Record<string, unknown>),
        ...framesTo(MSG.YOUTUBE_SYNC),
      ]
        .filter((frame) => frame.type === MSG.YOUTUBE_SYNC || frame.type === MSG.YOUTUBE_STATE)
        .map((frame) => frame.videoId);
    expect(named()).toEqual([]);

    // The switch ends, and with it the silence.
    h.finishCue();
    await vi.advanceTimersByTimeAsync(7_000);
    expect(new Set(named())).toEqual(new Set([VID_B]));
    expect(
      broadcastMock.mock.calls.filter(([frame]) => frame.type === MSG.YOUTUBE_SYNC).length,
    ).toBeGreaterThan(1);
  });

  it('gets the selected video from its beginning when the switch never settles', async () => {
    const h = await fixture();
    await h.playTrack(B, 0, { explicitPlaybackIntent: true });
    setState('network.activeHostConnByPeerId', new Map([[newcomer.peer, newcomer]]));
    h.player.__setState(1, false);
    bus.emit('network:peer-connected', newcomer);
    broadcastMock.mockClear();
    await vi.advanceTimersByTimeAsync(SCRIPT_LOAD_TIMEOUT_MS + 1_000);
    expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(false);
    expect(framesTo(MSG.YOUTUBE_PLAY)).toMatchObject([
      { queueItemId: B, videoId: VID_B, autoplay: false },
    ]);
    expect(framesTo(MSG.YOUTUBE_SYNC)).toMatchObject([{ videoId: VID_B, state: 2, time: 0 }]);
    // The host gives the switch up at the same limit, so the room is not taken
    // back to the outgoing video either.
    await vi.advanceTimersByTimeAsync(7_000);
    expect(getState('playback.mode')).not.toBe('youtube');
    expect(
      broadcastMock.mock.calls.filter(([frame]) => 'videoId' in frame && frame.videoId === VID_A),
    ).toEqual([]);
  });
});

it.each([false, true])(
  'a newer play while cue is pending preserves the intended target (seek=%s)',
  async (seek) => {
    const h = await fixture();
    const peer = { peer: 'peer-guest', open: true, send: vi.fn(), close: vi.fn(), on: vi.fn() };
    setState('network.activeHostConnByPeerId', new Map([['peer-guest', peer]]));
    const zeroStart = await import('../zero-start.ts');
    zeroStart.handleYouTubeZeroStartCapability('peer-guest', {
      type: MSG.YOUTUBE_ZERO_START_CAPABILITY,
      version: 2,
      platform: 'other',
      ready: true,
    });
    // Leave the previous native video at zero: an explicit PLAY must not start
    // a zero-start barrier for that old video before B's cue completes.
    h.player.seekTo(0, true);
    await h.playTrack(B, 0, { explicitPlaybackIntent: true });
    if (seek) h.seekTo(70);
    h.player.__log.length = 0;
    const { handleRequestYouTubePlay } = await import('../handlers.ts');
    handleRequestYouTubePlay({ queueItemId: B }, peer);
    expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(true);
    expect(h.player.__log.filter((call) => call.op === 'playVideo')).toHaveLength(0);
    h.finishCue();
    await vi.advanceTimersByTimeAsync(4500);
    expect(h.player.getVideoData().video_id).toBe(VID_B);
    expect(h.player.getPlayerState()).toBe(1);
    if (seek) expect(h.player.getCurrentTime()).toBeGreaterThanOrEqual(70);
    else expect(h.player.getCurrentTime()).toBeLessThan(6);
  },
);

it.each(['play', 'seek', 'seek-then-play'] as const)(
  'paused room restoration honors a newer %s without borrowing the old iframe position',
  async (action) => {
    const h = await fixture();
    bus.emit('youtube:restore-room-playback', {
      queueItemId: B,
      videoId: VID_B,
      playlistId: null,
      positionSeconds: 42,
      autoplay: false,
    });
    expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(true);
    // Until the native cue arrives, its old PLAYING value cannot turn a seek
    // of a paused restoration into an explicit PLAY command.
    const getPlayerState = h.player.getPlayerState;
    if (action !== 'play') {
      h.player.getPlayerState = () => 1;
      h.seekTo(70);
      h.player.getPlayerState = getPlayerState;
    }
    if (action !== 'seek') {
      const { handleRequestYouTubePlay } = await import('../handlers.ts');
      handleRequestYouTubePlay({ queueItemId: B }, {
        peer: 'operator',
        open: true,
      } as DataConnection);
    }
    h.finishCue();
    await vi.advanceTimersByTimeAsync(4500);
    expect(h.player.getVideoData().video_id).toBe(VID_B);
    expect(h.player.getPlayerState()).toBe(action === 'seek' ? 2 : 1);
    expect(h.player.getCurrentTime()).toBeGreaterThanOrEqual(action === 'play' ? 42 : 70);
  },
);

it.each(['local-pause', 'operator-pause', 'stop', 'system-audio'] as const)(
  'a newer %s retires the pending seek/start before late readiness',
  async (action) => {
    const h = await fixture();
    await cueWithoutNotification(h);
    h.seekTo(70);
    if (action === 'local-pause') bus.emit('youtube:set-local-paused', true);
    else if (action === 'operator-pause') {
      const { handleRequestYouTubePause } = await import('../handlers.ts');
      handleRequestYouTubePause({ queueItemId: B }, {
        peer: 'operator',
        open: true,
      } as DataConnection);
    } else if (action === 'stop') h.stopPlayback();
    else {
      bus.emit('youtube:stop-mode', { silent: true });
      setPlaybackSystemAudioPlaying();
    }
    // An operator's Pause keeps the video at the new position, held paused.
    expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(action === 'operator-pause');
    h.player.__log.length = 0;
    broadcastMock.mockClear();
    h.yt.fireStateChange(5);
    await vi.advanceTimersByTimeAsync(9000);
    expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(false);
    expect(h.player.__log.filter((call) => call.op === 'playVideo')).toHaveLength(0);
    expect(
      broadcastMock.mock.calls
        .map((call) => call[0])
        .filter((frame) => frame.type === MSG.YOUTUBE_STATE && frame.state === 1),
    ).toHaveLength(0);
    if (action === 'system-audio') expect(getState('playback.mode')).toBe('system-audio');
  },
);

it.each(['pause', 'pause-then-play', 'headset-pause'] as const)(
  'keeps a %s pressed while the next video loads',
  async (presses) => {
    const h = await fixture();
    const { togglePlay } = await import('../../player/transport.ts');
    await h.playTrack(B, 0, { explicitPlaybackIntent: true });
    const icon = vi.fn();
    bus.on('ui:update-play-state', icon);

    togglePlay(
      presses === 'headset-pause' ? { desiredPlaying: false } : { displayedPlaying: true },
    );
    expect(getState('playback.activity')).toBe('paused');
    expect(icon).toHaveBeenLastCalledWith(false);
    if (presses === 'pause-then-play') togglePlay({ displayedPlaying: false });

    broadcastMock.mockClear();
    h.finishCue();
    await vi.advanceTimersByTimeAsync(9000);
    const plays = presses === 'pause-then-play';
    expect(h.player.getVideoData().video_id).toBe(VID_B);
    expect(h.player.getPlayerState()).toBe(plays ? 1 : 2);
    expect(getState('playback.activity')).toBe(plays ? 'playing' : 'paused');
    // Guests get the held position too, not only the host's own silence.
    const states = broadcastMock.mock.calls
      .map((call) => call[0])
      .filter((frame) => frame.type === MSG.YOUTUBE_STATE)
      .map((frame) => frame.state);
    expect(states).not.toHaveLength(0);
    expect(states.at(-1)).toBe(plays ? 1 : 2);
    if (!plays) expect(states).not.toContain(1);
  },
);

it.each([
  'host-pause',
  'host-seek',
  'host-skip',
  'operator-pause',
  'operator-seek',
  'revoked-operator-seek',
] as const)('carries out a %s made while the host sets its YouTube timing', async (command) => {
  const h = await fixture();
  const { togglePlay } = await import('../../player/transport.ts');
  const { isStandardHostManualOffsetTransactionPending } =
    await import('../standard-host-manual-offset-gate.ts');
  const { handleRequestYouTubePause } = await import('../handlers.ts');
  // A single video is in no iframe playlist.
  h.player.getPlaylistIndex = () => -1;
  togglePlay({ desiredPlaying: true });
  await vi.advanceTimersByTimeAsync(6000);
  expect(h.player.getPlayerState()).toBe(1);
  bus.emit('youtube:set-coordinator-manual-offset', 0.25, 'committed');
  expect(isStandardHostManualOffsetTransactionPending()).toBe(true);
  broadcastMock.mockClear();

  const operator = { peer: 'operator', open: true } as DataConnection;
  if (command === 'host-pause') togglePlay({ displayedPlaying: true });
  else if (command === 'host-seek') h.seekTo(70);
  else if (command === 'host-skip') bus.emit('youtube:skip-time', 60);
  else if (command.endsWith('operator-seek')) {
    (await import('../../player/playback.ts')).initPlayback();
    registered.get(MSG.REQUEST_SEEK)!({ queueItemId: A, time: 70 }, operator);
  } else handleRequestYouTubePause({ queueItemId: A }, operator);
  if (command === 'revoked-operator-seek') vi.mocked(verifyOperator).mockReturnValue(false);

  await vi.advanceTimersByTimeAsync(9000);
  vi.mocked(verifyOperator).mockReturnValue(true);
  expect(isStandardHostManualOffsetTransactionPending()).toBe(false);
  expect(getState('sync.youtubeLocalOffset')).toBe(0.25);
  const pauses = command === 'host-pause' || command === 'operator-pause';
  expect(h.player.getPlayerState()).toBe(pauses ? 2 : 1);
  const states = broadcastMock.mock.calls
    .map((call) => call[0])
    .filter((frame) => frame.type === MSG.YOUTUBE_STATE)
    .map((frame) => frame.state);
  if (pauses) expect(states).toContain(2);
  else expect(states).not.toContain(2);
  if (['host-seek', 'host-skip', 'operator-seek'].includes(command))
    expect(h.player.getCurrentTime()).toBeGreaterThan(65);
  else expect(h.player.getCurrentTime()).toBeLessThan(45);
});

describe('a Pause pressed while the host sets its YouTube timing', () => {
  /** The host's room plays with a timing edit that has just begun. */
  async function editing(prepare: (h: Awaited<ReturnType<typeof fixture>>) => void) {
    const h = await fixture();
    const { togglePlay } = await import('../../player/transport.ts');
    const { handleRequestYouTubePause, handleRequestYouTubePlay } = await import('../handlers.ts');
    const { isStandardHostManualOffsetTransactionPending } =
      await import('../standard-host-manual-offset-gate.ts');
    h.player.getPlaylistIndex = () => -1;
    togglePlay({ desiredPlaying: true });
    await vi.advanceTimersByTimeAsync(6000);
    prepare(h);
    bus.emit('youtube:set-coordinator-manual-offset', 0.25, 'committed');
    broadcastMock.mockClear();
    const operator = { peer: 'operator', open: true } as DataConnection;
    const press = (by: string, playing: boolean): void => {
      if (by === 'host') togglePlay({ desiredPlaying: playing });
      else if (playing) handleRequestYouTubePlay({ queueItemId: A }, operator);
      else handleRequestYouTubePause({ queueItemId: A }, operator);
    };
    return { ...h, press, isEditing: isStandardHostManualOffsetTransactionPending };
  }

  const sentStates = () =>
    broadcastMock.mock.calls
      .map((call) => call[0])
      .filter((frame) => frame.type === MSG.YOUTUBE_STATE);

  it.each(['host', 'operator'])(
    'pauses the room at once when the video stalls in the edit (%s)',
    async (by) => {
      // The resume of the edit buffers and never plays.
      const h = await editing(({ player }) => {
        player.playVideo = () => player.__setState(3);
        player.__autoPlayOnLoad = false;
      });
      await vi.advanceTimersByTimeAsync(8000);
      expect(h.isEditing()).toBe(true);
      expect(h.player.getPlayerState()).toBe(3);

      h.press(by, false);
      await vi.advanceTimersByTimeAsync(100);
      expect(h.isEditing()).toBe(false);
      // The guests played on during the stall: 20 s at the start, 14 s of play.
      expect(sentStates().map(({ state }) => state)).toEqual([2]);
      expect(sentStates()[0]!.time).toBeGreaterThan(33.5);
      expect(sentStates()[0]!.time).toBeLessThan(34.5);
      expect(h.player.getCurrentTime()).toBeCloseTo(
        sentStates()[0]!.time + getState('sync.youtubeLocalOffset'),
        1,
      );
      await vi.advanceTimersByTimeAsync(9000);
      expect(h.player.getPlayerState()).toBe(2);
      expect(getState('playback.activity')).toBe('paused');
    },
  );

  it.each([
    ['host', 15],
    ['host', 60],
    ['operator', 60],
  ])('lets a Play pressed after it start the room (%s, %i ms state lag)', async (by, lagMs) => {
    // The real iframe answers its state from the last message it sent.
    const h = await editing(({ player }) => {
      let answered = player.__state;
      const notify = player.__onStateChange;
      player.getPlayerState = () => answered;
      player.__onStateChange = (event) => {
        setTimeout(() => {
          answered = event.data;
          notify?.(event);
        }, lagMs);
      };
    });
    h.press(by, false);
    await vi.advanceTimersByTimeAsync(150);
    h.press(by, true);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(h.player.__state).toBe(1);
    expect(getState('playback.activity')).toBe('playing');
    expect(sentStates().at(-1)!.state).toBe(1);
  });

  it.each([
    ['goes on with', false],
    ['keeps the Pause for', true],
  ])('%s the next video when the playing one fails in the edit', async (_name, paused) => {
    const h = await editing(() => {});
    (await import('../../player/playlist.ts')).initPlaylist();
    // The edit rests this speaker, not the room.
    expect(h.player.getPlayerState()).toBe(2);
    if (paused) h.press('host', false);
    h.player.__state = -1;
    h.yt.fireError(150);
    // The next video is loaded once the edit has ended.
    for (let second = 0; second < 15 && h.cues.length === 0; second += 1) {
      await vi.advanceTimersByTimeAsync(1000);
    }
    h.finishCue();
    await vi.advanceTimersByTimeAsync(9000);

    expect(h.player.getVideoData().video_id).toBe(VID_B);
    expect(h.player.getPlayerState() === 1).toBe(!paused);
    expect(getState('playback.activity')).toBe(paused ? 'paused' : 'playing');
  });
});

it('does not lend a superseded seek to a new queue occurrence', async () => {
  const h = await fixture();
  await cueWithoutNotification(h);
  h.seekTo(70);
  await h.playTrack(A, 0, { explicitPlaybackIntent: true });
  // B's late event still observes B; it cannot consume A's fresh intent.
  h.yt.fireStateChange(5);
  expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(true);
  h.finishCue();
  await vi.advanceTimersByTimeAsync(4500);
  expect(h.player.getVideoData().video_id).toBe(VID_A);
  expect(h.player.getPlayerState()).toBe(1);
  expect(h.player.getCurrentTime()).toBeLessThan(6);
});

it('healthy control: new seek after completed CUED/start remains at the latest target', async () => {
  const h = await fixture();
  await h.playTrack(B, 0, { explicitPlaybackIntent: true });
  h.finishCue();
  await vi.advanceTimersByTimeAsync(4000);
  h.seekTo(70);
  await vi.advanceTimersByTimeAsync(2500);
  expect(h.player.getCurrentTime()).toBeGreaterThanOrEqual(70);
  expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(false);
});

describe.each([5, -1])('a next video the browser refused to start, left in state %i', (state) => {
  async function refusedNextVideo() {
    const native = await import('../native-control-authority.ts');
    const h = await fixture();
    // The listener does not watch a player that carries mocked methods.
    Object.assign(h.player, { loadPlaylist: () => {}, cuePlaylist: () => {} });
    const { playVideo, pauseVideo } = h.player;
    let refused = true;
    h.player.playVideo = () => {
      if (!refused) playVideo();
    };
    // A pause changes nothing before the video has started.
    h.player.pauseVideo = () => {
      if ([1, 2, 3].includes(h.player.__state)) pauseVideo();
    };
    h.player.loadVideoById = (id) => {
      h.player.__videoId = id;
      h.player.__currentTime = 0;
      h.player.__setState(5);
    };
    h.player.cueVideoById = h.player.loadVideoById;
    native.initYouTubeNativeControlAuthority();
    await h.playTrack(B, 0, { explicitPlaybackIntent: true });
    await vi.advanceTimersByTimeAsync(6_000);
    h.player.__state = state;
    expect(h.player.getVideoData().video_id).toBe(VID_B);
    expect(getState('playback.activity')).toBe('playing');
    broadcastMock.mockClear();
    return { ...h, allowPlay: () => (refused = false) };
  }

  it('shows Play after a press on Pause, and starts with the next press', async () => {
    const { togglePlay } = await import('../../player/transport.ts');
    const h = await refusedNextVideo();
    const shown = vi.fn();
    bus.on('ui:update-play-state', shown);
    const skipped = vi.fn();
    bus.on('youtube:try-next-internal', skipped);

    togglePlay({ displayedPlaying: true });
    expect(getState('playback.activity')).toBe('paused');
    expect(shown).toHaveBeenLastCalledWith(false);
    const pauses = broadcastMock.mock.calls.filter(
      ([message]) => message.type === MSG.YOUTUBE_STATE,
    );
    expect(pauses).toEqual([[expect.objectContaining({ queueItemId: B, state: 2 })]]);
    // A video that was paused on purpose is not taken for an unavailable one.
    await vi.advanceTimersByTimeAsync(40_000);
    expect(skipped).not.toHaveBeenCalled();
    expect(getState('playback.activity')).toBe('paused');

    h.allowPlay();
    togglePlay({ displayedPlaying: false });
    await vi.advanceTimersByTimeAsync(6_000);
    expect(h.player.getPlayerState()).toBe(1);
    expect(getState('playback.activity')).toBe('playing');
  });

  it('shows Play after an operator paused the room', async () => {
    await refusedNextVideo();
    const operator = { peer: 'operator-peer', open: true } as DataConnection;
    await registered.get(MSG.REQUEST_YOUTUBE_PAUSE)!({ queueItemId: B }, operator);
    expect(getState('playback.activity')).toBe('paused');
  });
});

describe('the next video after a removal', () => {
  const C = '99999999-9999-4999-8999-999999999999';
  const VID_C = 'wxyzabcdefg';
  const row = (queueItemId: string, name: string, videoId: string) =>
    ({ queueItemId, type: 'youtube', name, videoId, playlistId: null }) as const;

  /** The host has played A, and either still plays it or has paused it. */
  async function roomOnA(playing: boolean, next: 'row' | 'video in the row') {
    const h = await fixture();
    (await import('../../player/playlist.ts')).initPlaylist();
    setState(
      'playlist.items',
      next === 'row'
        ? [row(A, 'A', VID_A), row(B, 'B', VID_B), row(C, 'C', VID_C)]
        : [
            row(A, 'A', VID_A),
            {
              queueItemId: B,
              type: 'youtube',
              name: 'B',
              videoId: VID_B,
              playlistId: 'PLfakelist0000001',
              youtubeVideoIds: [VID_B, VID_C],
            },
          ],
    );
    if (playing) {
      bus.emit('youtube:toggle-play', true);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(h.player.getPlayerState()).toBe(1);
    }
    h.player.__log.length = 0;
    bus.emit('playlist:remove-tracks', [A]);
    expect(getState('playlist.currentQueueItemId')).toBe(B);
    return h;
  }

  /** The player holds B without a picture and reports why. */
  function failB(h: Awaited<ReturnType<typeof fixture>>, code: number): void {
    h.cues.length = 0;
    h.player.__videoId = VID_B;
    h.player.__state = -1;
    h.yt.fireError(code);
  }

  it.each([
    { code: 100, next: 'row' },
    { code: 150, next: 'row' },
    { code: 150, next: 'video in the row' },
  ] as const)(
    'leaves a paused room paused on the next $next after error $code',
    async ({ code, next }) => {
      const h = await roomOnA(false, next);
      failB(h, code);

      expect(getState('playlist.currentQueueItemId')).toBe(next === 'row' ? C : B);
      expect(getState('youtube.currentSubIndex')).toBe(next === 'row' ? 0 : 1);
      expect(h.cues).toEqual([[VID_C, 0]]);
      h.finishCue();
      await vi.advanceTimersByTimeAsync(6_000);

      expect(h.player.getVideoData().video_id).toBe(VID_C);
      expect(h.player.getPlayerState()).not.toBe(1);
      expect(getState('playback.activity')).toBe('paused');
      expect(h.player.__log.map(({ op }) => op)).not.toContain('playVideo');
      expect(broadcastMock).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: MSG.YOUTUBE_STATE, state: 1 }),
      );
    },
  );

  it('leaves the room paused when the error comes after the cue has settled', async () => {
    const h = await roomOnA(false, 'row');
    h.finishCue();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(false);
    failB(h, 150);
    h.finishCue();
    await vi.advanceTimersByTimeAsync(6_000);

    expect(getState('playlist.currentQueueItemId')).toBe(C);
    expect(getState('playback.activity')).toBe('paused');
    expect(h.player.__log.map(({ op }) => op)).not.toContain('playVideo');
  });

  it.each(['row', 'video in the row'] as const)(
    'goes on with the next %s while the room plays',
    async (next) => {
      const h = await roomOnA(true, next);
      failB(h, 150);
      h.finishCue();
      await vi.advanceTimersByTimeAsync(6_000);

      expect(h.player.getVideoData().video_id).toBe(VID_C);
      expect(h.player.getPlayerState()).toBe(1);
      expect(getState('playback.activity')).toBe('playing');
    },
  );

  it('goes on when Play was pressed on the video before it failed', async () => {
    const h = await roomOnA(false, 'row');
    h.finishCue();
    await vi.advanceTimersByTimeAsync(1_000);
    h.player.playVideo = () => h.player.__setState(3);
    bus.emit('youtube:toggle-play', true);
    await vi.advanceTimersByTimeAsync(500);
    h.player.playVideo = () => h.player.__setState(1);
    failB(h, 150);
    h.finishCue();
    await vi.advanceTimersByTimeAsync(6_000);

    expect(getState('playlist.currentQueueItemId')).toBe(C);
    expect(h.player.getPlayerState()).toBe(1);
  });

  it.each([
    ['is removed', 'host'],
    ['is removed', 'operator'],
    ['is unavailable', 'host'],
  ] as const)('keeps a Pause made while a video loads that then %s (%s)', async (outcome, by) => {
    const h = await roomOnA(true, 'row');
    if (by === 'host') bus.emit('youtube:toggle-play', false);
    else {
      const operator = { peer: 'operator-peer', open: true } as DataConnection;
      await registered.get(MSG.REQUEST_YOUTUBE_PAUSE)!({ queueItemId: B }, operator);
    }
    broadcastMock.mockClear();
    if (outcome === 'is removed') {
      h.cues.length = 0;
      bus.emit('playlist:remove-tracks', [B]);
    } else failB(h, 150);

    expect(getState('playlist.currentQueueItemId')).toBe(C);
    h.finishCue();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(h.player.getVideoData().video_id).toBe(VID_C);
    expect(h.player.getPlayerState()).not.toBe(1);
    expect(getState('playback.activity')).toBe('paused');
    expect(broadcastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.YOUTUBE_STATE, state: 1 }),
    );
  });

  it.each([
    ['a video', false],
    ['a live', true],
  ] as const)('starts %s on which Play is pressed while it loads', async (_name, live) => {
    const h = await roomOnA(false, 'row');
    if (live) makeIframeLive(h.player, { ageSec: 5_000, rewindSec: 1_800 });
    bus.emit('youtube:toggle-play', true);
    h.finishCue();
    await vi.advanceTimersByTimeAsync(9_000);

    expect(h.player.getVideoData().video_id).toBe(VID_B);
    expect(h.player.getPlayerState()).toBe(1);
    expect(getState('playback.activity')).toBe('playing');
    if (live) expect(h.player.getCurrentTime()).toBeGreaterThan(4_900);
    else expect(h.player.getCurrentTime()).toBeLessThan(10);
  });

  it('goes on when Play was pressed on a video that fails while it loads', async () => {
    const h = await roomOnA(false, 'row');
    bus.emit('youtube:toggle-play', true);
    failB(h, 150);
    h.finishCue();
    await vi.advanceTimersByTimeAsync(6_000);

    expect(getState('playlist.currentQueueItemId')).toBe(C);
    expect(h.player.getPlayerState()).toBe(1);
  });
});

describe('a paused room restoration', () => {
  const restoreAt = (positionSeconds: number, autoplay = false) =>
    bus.emit('youtube:restore-room-playback', {
      queueItemId: B,
      videoId: VID_B,
      playlistId: null,
      positionSeconds,
      autoplay,
    });
  const readPosition = () => {
    let position = -1;
    bus.emit('youtube:get-position', (value) => (position = value));
    return position;
  };

  it.each([
    { positionSeconds: 42, autoplay: false, reported: 'paused' },
    { positionSeconds: 0, autoplay: false, reported: 'paused' },
    { positionSeconds: 42, autoplay: true, reported: 'playing' },
  ])(
    'at $positionSeconds with autoplay $autoplay reports $reported before the cue settles',
    async ({ positionSeconds, autoplay, reported }) => {
      const h = await fixture();
      restoreAt(positionSeconds, autoplay);
      expect(getState('playback.mode')).toBe('youtube');
      expect(getState('playback.activity')).toBe(reported);
      expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(true);
      h.finishCue();
      await vi.advanceTimersByTimeAsync(500);
      expect(getState('playback.activity')).toBe(reported);
      expect(h.player.getPlayerState()).toBe(autoplay ? 1 : 2);
    },
  );

  it('answers its position until the cue settles, then the position of the player', async () => {
    const h = await fixture();
    expect(readPosition()).toBe(20);
    restoreAt(42);
    expect(readPosition()).toBe(42);
    h.finishCue();
    await vi.advanceTimersByTimeAsync(500);
    expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(false);
    h.player.__currentTime = 50;
    expect(readPosition()).toBe(50);
  });

  it('leaves a pending start at zero to the position of the player', async () => {
    const h = await fixture();
    restoreAt(0);
    h.player.__currentTime = 7;
    expect(h.playerMod.getPendingAutoSyncOnReadyForTests()).toBe(true);
    expect(readPosition()).toBe(7);
  });

  it('selects the video inside a playlist row before the load', async () => {
    const seen: Array<number | null> = [];
    bus.on('youtube:load', () => seen.push(getState('youtube.currentSubIndex')));
    await fixture();
    const ids = [VID_A, VID_B, 'wxyzabcdefg'];
    setState('playlist.items', [
      ...getState('playlist.items').slice(0, 1),
      {
        queueItemId: B,
        type: 'youtube',
        name: 'B',
        videoId: VID_A,
        playlistId: 'PLfakelist0000001',
        youtubeVideoIds: ids,
      },
    ]);
    seen.length = 0;
    bus.emit('youtube:restore-room-playback', {
      queueItemId: B,
      videoId: VID_A,
      playlistId: 'PLfakelist0000001',
      positionSeconds: 30,
      subIndex: 2,
      autoplay: false,
    });
    expect(seen).toEqual([2]);
    expect(broadcastMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.YOUTUBE_PLAY, videoId: ids[2], autoplay: false }),
    );
  });

  it('leaves YouTube mode to a load that failed at once', async () => {
    const h = await fixture();
    h.stopPlayback();
    expect(h.state.getYouTubePlayer()).toBeNull();
    window.YT!.Player = function () {
      throw new Error('no player');
    } as unknown as NonNullable<typeof window.YT>['Player'];
    restoreAt(42);
    expect(getState('playback.mode')).toBeNull();
    expect(getState('playback.activity')).toBe('idle');
    expect(getState('playlist.currentQueueItemId')).toBe(B);
  });

  it.each(['resident', 'new', 'parked'] as const)(
    'on a %s player is not taken for a press on the iframe when its seek starts the video',
    async (kind) => {
      const native = await import('../native-control-authority.ts');
      const h = await fixture();
      // The listener does not watch a player that carries mocked methods.
      Object.assign(h.player, { loadPlaylist: () => {}, cuePlaylist: () => {} });
      h.cueAtOnce();
      if (kind === 'parked') h.state.setYtPrimed(true);
      if (kind !== 'resident') {
        h.stopPlayback();
        expect(h.state.getYouTubePlayer() === null).toBe(kind === 'new');
      }
      // Started here, the listener first meets a new player when it is ready.
      native.initYouTubeNativeControlAuthority();
      h.player.__seekStateSequence = [3, 1];
      // The states arrive after the commands, as they do from an iframe. PAUSED
      // of the first pause is not among them: the start overtakes it.
      h.player.__stateNotifyDelayMs = 5;
      h.player.__log.length = 0;
      broadcastMock.mockClear();

      restoreAt(42);
      expect(getState('playback.activity')).toBe('paused');
      if (kind === 'new') {
        h.player.__state = 5;
        h.player.__videoId = VID_B;
        h.yt.fireReady();
      }
      await vi.advanceTimersByTimeAsync(4_500);

      expect(h.player.getVideoData().video_id).toBe(VID_B);
      expect(h.player.__log).toContainEqual(
        expect.objectContaining({ op: 'seekTo', args: [42, true] }),
      );
      expect(h.player.getPlayerState()).toBe(2);
      expect(h.player.getCurrentTime()).toBeCloseTo(42, 0);
      expect(getState('playback.activity')).toBe('paused');
      expect(h.player.__log.map(({ op }) => op)).not.toContain('playVideo');
      expect(broadcastMock).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: MSG.YOUTUBE_STATE, state: 1 }),
      );
    },
  );

  describe.each(['resident', 'new', 'parked'] as const)(
    'on a %s player whose start buffers and is then refused',
    (kind) => {
      async function refusedRestore() {
        const native = await import('../native-control-authority.ts');
        const h = await fixture();
        // The listener does not watch a player that carries mocked methods.
        Object.assign(h.player, { loadPlaylist: () => {}, cuePlaylist: () => {} });
        // A pause changes nothing before the video has started.
        const pause = h.player.pauseVideo;
        h.player.pauseVideo = () => {
          if ([1, 2].includes(h.player.__state)) pause();
        };
        h.cueAtOnce();
        if (kind === 'parked') h.state.setYtPrimed(true);
        if (kind !== 'resident') {
          h.stopPlayback();
          expect(h.state.getYouTubePlayer() === null).toBe(kind === 'new');
        }
        native.initYouTubeNativeControlAuthority();
        h.player.__seekStateSequence = [3];
        h.player.__stateNotifyDelayMs = 5;
        h.player.__log.length = 0;
        broadcastMock.mockClear();

        restoreAt(42);
        if (kind === 'new') {
          h.player.__state = 5;
          h.player.__videoId = VID_B;
          h.yt.fireReady();
        }
        await vi.advanceTimersByTimeAsync(300);
        expect(h.player.getPlayerState()).toBe(3);
        h.player.__setState(-1);
        await vi.advanceTimersByTimeAsync(6_000);
        expect(h.player.__log).toContainEqual(
          expect.objectContaining({ op: 'seekTo', args: [42, true] }),
        );
        return h;
      }

      it('starts the room with a later press on the player', async () => {
        const h = await refusedRestore();
        h.player.__seekStateSequence = [];
        h.player.__log.length = 0;

        h.player.__setState(3);
        await vi.advanceTimersByTimeAsync(200);
        h.player.__setState(1);
        await vi.advanceTimersByTimeAsync(6_000);

        expect(h.player.getPlayerState()).toBe(1);
        expect(getState('playback.activity')).toBe('playing');
        expect(broadcastMock).toHaveBeenCalledWith(
          expect.objectContaining({ type: MSG.YOUTUBE_STATE, state: 1 }),
        );
      });

      it('stays paused while nobody presses', async () => {
        const h = await refusedRestore();
        await vi.advanceTimersByTimeAsync(6_000);

        expect(h.player.getPlayerState()).toBe(-1);
        expect(getState('playback.activity')).toBe('paused');
        expect(h.player.__log.map(({ op }) => op)).not.toContain('playVideo');
        expect(broadcastMock).not.toHaveBeenCalledWith(
          expect.objectContaining({ type: MSG.YOUTUBE_STATE, state: 1 }),
        );
      });
    },
  );

  // The threshold for a video that never loads is 18 s of BUFFERING.
  describe('whose seek leaves the video buffering', () => {
    /** On a stalled network the video neither starts nor pauses. */
    async function stalledFixture() {
      const h = await fixture();
      const skipped = vi.fn();
      bus.on('youtube:try-next-internal', skipped);
      bus.on('playlist:next-track', skipped);
      h.player.__seekStateSequence = [3];
      h.player.pauseVideo = () => {};
      h.player.playVideo = () => h.player.__setState(3);
      const load = h.player.loadVideoById;
      h.player.loadVideoById = (id, seconds) => {
        load(id, seconds);
        h.player.__setState(3);
      };
      return { ...h, skipped };
    }

    async function stalledRestore(positionSeconds: number) {
      const h = await stalledFixture();
      restoreAt(positionSeconds);
      h.finishCue();
      if (positionSeconds === 0) h.player.__setState(3);
      expect(h.player.getPlayerState()).toBe(3);
      return h;
    }

    /** With this guest, a press at the start of a video runs the zero-start barrier. */
    async function connectZeroStartGuest() {
      const peer = { peer: 'peer-guest', open: true, send: vi.fn(), close: vi.fn(), on: vi.fn() };
      setState('network.activeHostConnByPeerId', new Map([['peer-guest', peer]]));
      const zeroStart = await import('../zero-start.ts');
      zeroStart.handleYouTubeZeroStartCapability('peer-guest', {
        type: MSG.YOUTUBE_ZERO_START_CAPABILITY,
        version: 2,
        platform: 'other',
        ready: true,
      });
      expect(zeroStart.canUseYouTubeZeroStart()).toBe(true);
    }

    it.each([42, 0])('at %i is not skipped as unavailable', async (positionSeconds) => {
      const h = await stalledRestore(positionSeconds);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(h.player.getPlayerState()).toBe(3);
      expect(h.skipped).not.toHaveBeenCalled();
      expect(getState('playlist.currentQueueItemId')).toBe(B);
      expect(getState('playback.activity')).toBe('paused');
    });

    it.each([42, 0])('at %i is skipped after a press on Play', async (positionSeconds) => {
      const h = await stalledRestore(positionSeconds);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(h.skipped).not.toHaveBeenCalled();
      bus.emit('youtube:toggle-play');
      await vi.advanceTimersByTimeAsync(40_000);
      expect(h.skipped).toHaveBeenCalled();
    });

    it.each(['put back', 'only paused'])(
      'is skipped after a start at zero that failed when it was %s',
      async (kind) => {
        const h = kind === 'put back' ? await stalledRestore(0) : await stalledFixture();
        await connectZeroStartGuest();
        h.player.__currentTime = 0;
        bus.emit('youtube:toggle-play');
        await vi.advanceTimersByTimeAsync(20_000);
        // The barrier and its recovery gave up, and the room still reads paused.
        expect(h.state.getYtAutoplayIntent()).toBe(false);
        expect(getState('playback.activity')).toBe('paused');
        await vi.advanceTimersByTimeAsync(30_000);
        expect(h.skipped).toHaveBeenCalled();
      },
    );
  });
});
