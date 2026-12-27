/**
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  routeProPlaybackCommand: vi.fn(() => true),
  safeSend: vi.fn(() => true),
  runBackgroundStopSync: vi.fn(() => undefined),
}));
const platform = vi.hoisted(() => ({ ios: false, android: false }));

vi.mock('../../pro-room/playback-authority-hooks.ts', () => ({
  routeProPlaybackCommand: mocks.routeProPlaybackCommand,
}));

vi.mock('../../network/peer.ts', () => ({
  safeSend: mocks.safeSend,
}));

vi.mock('../../player/background-return-sync.ts', () => ({
  runBackgroundStopSync: mocks.runBackgroundStopSync,
}));

// Only phone browsers stop a hidden iframe; most rows run elsewhere.
vi.mock('../../core/platform.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/platform.ts')>()),
  get IS_IOS() {
    return platform.ios;
  },
  get IS_ANDROID() {
    return platform.android;
  },
}));

import {
  initBackgroundResumeGuard,
  type BackgroundResumeGuardHandle,
} from '../../core/background-resume-guard.ts';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import {
  setPlaybackFilePlaying,
  setPlaybackYouTubePaused,
  setPlaybackYouTubePlaying,
} from '../../player/ownership.ts';
import type { PlaylistItem, QueueItemId } from '../../types/index.ts';
import {
  isLocalYouTubePaused,
  markYtPlayerReady,
  resetYouTubeModuleState,
  setLocalYouTubePaused,
  setYouTubePlayer,
  setYtAutoplayIntent,
  type YouTubePlayerInstance,
} from '../_state.ts';
import { BACKGROUND_STOP_RETURN_GRACE_MS, LOCAL_OUTPUT_REALIGN_RETRY_MS } from '../constants.ts';
import {
  initYouTubeNativeControlAuthority,
  shouldIgnoreRecentNativeYouTubeMediaAction,
} from '../native-control-authority.ts';

const QUEUE_ITEM_ID = '00000000-0000-4000-8000-000000000001' as QueueItemId;
const VIDEO_ID = 'abcdefghijk';

interface FakePlayer extends YouTubePlayerInstance {
  state: number;
}

function createPlayer(initialState = 1): FakePlayer {
  let state = initialState;
  return {
    get state() {
      return state;
    },
    set state(value: number) {
      state = value;
    },
    playVideo: () => {
      state = 1;
    },
    pauseVideo: () => {
      state = 2;
    },
    loadVideoById: () => {
      state = 1;
    },
    loadPlaylist: () => {
      state = 1;
    },
    cueVideoById: () => {
      state = 2;
    },
    cuePlaylist: () => {
      state = 2;
    },
    stopVideo: () => {
      state = 0;
    },
    destroy: () => undefined,
    seekTo: () => undefined,
    getCurrentTime: () => 42.25,
    getDuration: () => 300,
    getPlayerState: () => state,
    getPlaylistIndex: () => 0,
    getVideoData: () => ({ video_id: VIDEO_ID, title: 'Video' }),
    getPlaylist: () => [VIDEO_ID],
    setVolume: () => undefined,
  };
}

function installCurrentYouTube(player: FakePlayer): void {
  const item = {
    queueItemId: QUEUE_ITEM_ID,
    type: 'youtube',
    name: 'Video',
    title: 'Video',
    videoId: VIDEO_ID,
    playlistId: null,
  } as PlaylistItem;
  setState('playlist.items', [item]);
  setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
  setYouTubePlayer(player);
  markYtPlayerReady(player);
  setYtAutoplayIntent(true);
  setPlaybackYouTubePlaying();
  initYouTubeNativeControlAuthority();
  bus.emit('youtube:player-ready');
}

beforeEach(() => {
  clearAllManagedTimers();
  bus.clear();
  resetState();
  resetYouTubeModuleState();
  setLocalYouTubePaused(false);
  vi.clearAllMocks();
});

afterEach(() => {
  clearAllManagedTimers();
});

describe('iframe-native YouTube control authority', () => {
  it('promotes a standard-host native PAUSE to the room authority path', () => {
    const player = createPlayer();
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    installCurrentYouTube(player);
    const autoPlay = vi.fn();
    bus.on('youtube:auto-play', autoPlay);

    player.state = 2;
    setPlaybackYouTubePaused();

    expect(autoPlay).toHaveBeenCalledWith({
      targetTime: 42.25,
      skipSeek: false,
      zeroStart: false,
      state: 2,
    });
    expect(mocks.routeProPlaybackCommand).not.toHaveBeenCalled();
  });

  it('routes a PRO-controller native PAUSE through server authority', () => {
    const player = createPlayer();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 7,
      snapshotRevision: 11,
      capabilities: ['playback.control'],
    });
    installCurrentYouTube(player);

    player.state = 2;
    setPlaybackYouTubePaused();

    expect(mocks.routeProPlaybackCommand).toHaveBeenCalledWith(
      {
        kind: 'pause',
        queueItemId: QUEUE_ITEM_ID,
        positionSeconds: 42.25,
      },
      { wasPlaying: true },
    );
  });

  it.each([
    { room: 'standard', visibility: 'visible', published: true, endsProRejoin: false },
    { room: 'standard', visibility: 'hidden', published: false, endsProRejoin: false },
    { room: 'pro', visibility: 'visible', published: false, endsProRejoin: true },
    { room: 'pro', visibility: 'hidden', published: false, endsProRejoin: false },
  ] as const)(
    'records a $visibility $room listener iframe PAUSE as a local pause, published as intent: $published',
    ({ room, visibility, published, endsProRejoin }) => {
      // WebKit stops a hidden iframe by itself; only a visible PAUSE is the
      // participant's own, like a lock-screen or media-key PAUSE. A PRO
      // listener keeps its iframe PLAY able to rejoin, so no intent is
      // published; its visible PAUSE only ends a pending rejoin (P4-D7 B).
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: visibility });
      try {
        const player = createPlayer();
        if (room === 'pro') {
          setState('room.context', {
            kind: 'pro',
            roomId: '000001',
            role: 'member',
            coordinatorId: null,
            epoch: 7,
            snapshotRevision: 11,
            capabilities: [],
          });
        } else {
          setState('network.appRole', 'guest');
          setState('network.hostConn', { open: true, peer: 'host', send: vi.fn() } as never);
          setState('network.isOperator', false);
          setState('network.standardRoomCapabilities', []);
        }
        installCurrentYouTube(player);
        const localPause = vi.fn();
        bus.on('youtube:set-local-paused', localPause);
        const proRejoinEnd = vi.fn();
        bus.on('youtube:pro-listener-visible-pause', proRejoinEnd);

        player.state = 2;
        setPlaybackYouTubePaused();

        expect(isLocalYouTubePaused()).toBe(true);
        if (published) expect(localPause).toHaveBeenCalledExactlyOnceWith(true);
        else expect(localPause).not.toHaveBeenCalled();
        expect(proRejoinEnd).toHaveBeenCalledTimes(endsProRejoin ? 1 : 0);
        expect(mocks.safeSend).not.toHaveBeenCalled();
      } finally {
        Reflect.deleteProperty(document, 'visibilityState');
      }
    },
  );

  describe('a Standard listener iframe PAUSE around a return from hidden (RO-05)', () => {
    let guard: BackgroundResumeGuardHandle | null = null;

    function showPage(visibility: DocumentVisibilityState): void {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: visibility });
      document.dispatchEvent(new Event('visibilitychange'));
    }

    function installStandardListener(): FakePlayer {
      const player = createPlayer();
      setState('network.appRole', 'guest');
      setState('network.hostConn', { open: true, peer: 'host', send: vi.fn() } as never);
      setState('network.isOperator', false);
      setState('network.standardRoomCapabilities', []);
      installCurrentYouTube(player);
      // The guard measures the hidden period; the route reads its classification.
      guard = initBackgroundResumeGuard({ recover: () => undefined, warn: () => undefined });
      return player;
    }

    function pauseInIframe(player: FakePlayer): void {
      player.state = 2;
      setPlaybackYouTubePaused();
    }

    /** A click or tap into the YouTube iframe moves focus into it and blurs the window. */
    function tapIntoIframe(): void {
      const container = document.createElement('div');
      container.id = 'youtube-player-container';
      const iframe = document.createElement('iframe');
      container.append(iframe);
      document.body.append(container);
      iframe.focus();
      window.dispatchEvent(new Event('blur'));
    }

    afterEach(() => {
      guard?.dispose();
      guard = null;
      platform.ios = false;
      platform.android = false;
      vi.useRealTimers();
      document.getElementById('youtube-player-container')?.remove();
      Reflect.deleteProperty(document, 'visibilityState');
    });

    it.each([
      { processed: 'while hidden', afterReturnMs: null, browserStop: true },
      { processed: 'at the return', afterReturnMs: 0, browserStop: true },
      {
        processed: 'just inside the grace',
        afterReturnMs: BACKGROUND_STOP_RETURN_GRACE_MS - 1,
        browserStop: true,
      },
      {
        processed: 'at the end of the grace',
        afterReturnMs: BACKGROUND_STOP_RETURN_GRACE_MS,
        browserStop: false,
      },
    ] as const)(
      'on an iPhone, takes a PAUSE processed $processed for the browser stop: $browserStop',
      async ({ afterReturnMs, browserStop }) => {
        platform.ios = true;
        vi.useFakeTimers();
        showPage('visible');
        const player = installStandardListener();
        const pauseIntent = vi.fn();
        bus.on('youtube:set-local-paused', pauseIntent);

        showPage('hidden');
        vi.advanceTimersByTime(800);
        if (afterReturnMs === null) {
          pauseInIframe(player);
          // While hidden the bit keeps heartbeats off the stopped iframe.
          expect(isLocalYouTubePaused()).toBe(true);
          expect(mocks.runBackgroundStopSync).not.toHaveBeenCalled();
        }
        showPage('visible');
        if (afterReturnMs !== null) {
          vi.advanceTimersByTime(afterReturnMs);
          pauseInIframe(player);
        }
        await vi.dynamicImportSettled();

        if (browserStop) {
          // Handed once to the return, no pause intent, and the bit is down
          // again so a later stop cannot leave heartbeats off.
          expect(mocks.runBackgroundStopSync).toHaveBeenCalledOnce();
          expect(pauseIntent).not.toHaveBeenCalled();
          expect(isLocalYouTubePaused()).toBe(false);
        } else {
          expect(mocks.runBackgroundStopSync).not.toHaveBeenCalled();
          expect(pauseIntent).toHaveBeenCalledExactlyOnceWith(true);
          expect(isLocalYouTubePaused()).toBe(true);
        }
      },
    );

    it.each([
      { processed: 'while hidden', afterReturnMs: null },
      { processed: 'at the return', afterReturnMs: 0 },
      { processed: 'inside the iPhone grace', afterReturnMs: BACKGROUND_STOP_RETURN_GRACE_MS / 2 },
    ] as const)(
      'on a computer or Android phone, keeps a PAUSE processed $processed the participant pause',
      async ({ afterReturnMs }) => {
        // These browsers never stop a hidden iframe, so no grace opens.
        vi.useFakeTimers();
        showPage('visible');
        const player = installStandardListener();
        const pauseIntent = vi.fn();
        bus.on('youtube:set-local-paused', pauseIntent);

        showPage('hidden');
        vi.advanceTimersByTime(800);
        if (afterReturnMs === null) pauseInIframe(player);
        showPage('visible');
        if (afterReturnMs !== null) {
          vi.advanceTimersByTime(afterReturnMs);
          pauseInIframe(player);
        }
        await vi.dynamicImportSettled();

        expect(mocks.runBackgroundStopSync).not.toHaveBeenCalled();
        expect(isLocalYouTubePaused()).toBe(true);
        if (afterReturnMs === null) expect(pauseIntent).not.toHaveBeenCalled();
        else expect(pauseIntent).toHaveBeenCalledExactlyOnceWith(true);
      },
    );

    it('on an iPhone, takes a PAUSE after a tap into the iframe for the participant pause, inside the grace', async () => {
      platform.ios = true;
      vi.useFakeTimers();
      showPage('visible');
      const player = installStandardListener();
      const pauseIntent = vi.fn();
      bus.on('youtube:set-local-paused', pauseIntent);

      showPage('hidden');
      vi.advanceTimersByTime(800);
      showPage('visible');
      vi.advanceTimersByTime(BACKGROUND_STOP_RETURN_GRACE_MS / 4);
      tapIntoIframe();
      vi.advanceTimersByTime(BACKGROUND_STOP_RETURN_GRACE_MS / 4);
      pauseInIframe(player);
      await vi.dynamicImportSettled();

      expect(mocks.runBackgroundStopSync).not.toHaveBeenCalled();
      expect(pauseIntent).toHaveBeenCalledExactlyOnceWith(true);
      expect(isLocalYouTubePaused()).toBe(true);
    });

    it('on an iPhone, keeps a tap from before the trip home out of the next return', async () => {
      platform.ios = true;
      vi.useFakeTimers();
      showPage('visible');
      const player = installStandardListener();
      const pauseIntent = vi.fn();
      bus.on('youtube:set-local-paused', pauseIntent);

      tapIntoIframe();
      showPage('hidden');
      vi.advanceTimersByTime(800);
      showPage('visible');
      pauseInIframe(player);
      await vi.dynamicImportSettled();

      expect(mocks.runBackgroundStopSync).toHaveBeenCalledOnce();
      expect(pauseIntent).not.toHaveBeenCalled();
    });

    it('on an iPhone, hands a hidden stop to the next return when the page hides again before the chain loads', async () => {
      platform.ios = true;
      vi.useFakeTimers();
      showPage('visible');
      const player = installStandardListener();

      showPage('hidden');
      vi.advanceTimersByTime(800);
      pauseInIframe(player);
      showPage('visible');
      // Hidden again in the same task, before the lazy chain module settles.
      showPage('hidden');
      await vi.dynamicImportSettled();
      expect(mocks.runBackgroundStopSync).not.toHaveBeenCalled();
      // Hidden, the bit keeps heartbeats off the stopped iframe again.
      expect(isLocalYouTubePaused()).toBe(true);

      vi.advanceTimersByTime(800);
      showPage('visible');
      await vi.dynamicImportSettled();
      expect(mocks.runBackgroundStopSync).toHaveBeenCalledOnce();
      expect(isLocalYouTubePaused()).toBe(false);
    });

    it('on an iPhone, hands the stop on once a failed load of the chain succeeds', async () => {
      platform.ios = true;
      vi.useFakeTimers();
      showPage('visible');
      const player = installStandardListener();
      let failed = false;
      vi.doMock('../../player/background-return-sync.ts', () => {
        if (!failed) {
          failed = true;
          throw new TypeError('Failed to fetch dynamically imported module');
        }
        return { runBackgroundStopSync: mocks.runBackgroundStopSync };
      });

      showPage('hidden');
      vi.advanceTimersByTime(800);
      pauseInIframe(player);
      showPage('visible');
      await vi.dynamicImportSettled();
      expect(failed).toBe(true);
      expect(mocks.runBackgroundStopSync).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(LOCAL_OUTPUT_REALIGN_RETRY_MS[0]);
      await vi.dynamicImportSettled();
      expect(mocks.runBackgroundStopSync).toHaveBeenCalledOnce();
    });

    it('on an iPhone, lets a pause intent before the chain loads cancel the hand-off', async () => {
      platform.ios = true;
      vi.useFakeTimers();
      showPage('visible');
      const player = installStandardListener();

      showPage('hidden');
      vi.advanceTimersByTime(800);
      pauseInIframe(player);
      showPage('visible');
      // A lock-screen or media-key PAUSE in the same task.
      bus.emit('youtube:set-local-paused', true);
      await vi.dynamicImportSettled();

      expect(mocks.runBackgroundStopSync).not.toHaveBeenCalled();
    });

    it('on an iPhone, takes a visible PAUSE without an observed hidden period for the participant pause', async () => {
      platform.ios = true;
      vi.useFakeTimers();
      showPage('visible');
      const player = installStandardListener();
      const pauseIntent = vi.fn();
      bus.on('youtube:set-local-paused', pauseIntent);

      // A visibility event that ends no hidden period opens no grace.
      showPage('visible');
      pauseInIframe(player);
      await vi.dynamicImportSettled();

      expect(mocks.runBackgroundStopSync).not.toHaveBeenCalled();
      expect(pauseIntent).toHaveBeenCalledExactlyOnceWith(true);
    });
  });

  describe('a phone browser stop of a controller iframe (RO-05)', () => {
    let guard: BackgroundResumeGuardHandle | null = null;

    function showPage(visibility: DocumentVisibilityState): void {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: visibility });
      document.dispatchEvent(new Event('visibilitychange'));
    }

    function installController(room: 'standard' | 'pro'): FakePlayer {
      const player = createPlayer();
      if (room === 'pro') {
        setState('room.context', {
          kind: 'pro',
          roomId: '000001',
          role: 'member',
          coordinatorId: null,
          epoch: 7,
          snapshotRevision: 11,
          capabilities: ['playback.control'],
        });
      } else {
        setState('network.appRole', 'guest');
        setState('network.hostConn', { open: true, peer: 'host', send: vi.fn() } as never);
        setState('network.isOperator', true);
        setState('network.standardRoomCapabilities', ['playback.control']);
      }
      installCurrentYouTube(player);
      guard = initBackgroundResumeGuard({ recover: () => undefined, warn: () => undefined });
      return player;
    }

    function iframeState(player: FakePlayer, state: 1 | 2): void {
      player.state = state;
      if (state === 1) setPlaybackYouTubePlaying();
      else setPlaybackYouTubePaused();
    }

    function roomCommands(): number {
      return mocks.routeProPlaybackCommand.mock.calls.length + mocks.safeSend.mock.calls.length;
    }

    beforeEach(() => {
      vi.useFakeTimers();
      showPage('visible');
    });

    afterEach(() => {
      guard?.dispose();
      guard = null;
      platform.ios = false;
      platform.android = false;
      vi.useRealTimers();
      Reflect.deleteProperty(document, 'visibilityState');
    });

    it.each([
      { room: 'pro', device: 'ios' },
      { room: 'standard', device: 'ios' },
      { room: 'pro', device: 'android' },
      { room: 'standard', device: 'android' },
    ] as const)(
      'keeps the stop of a hidden $device iframe local in a $room room',
      async ({ room, device }) => {
        platform[device] = true;
        const player = installController(room);

        showPage('hidden');
        iframeState(player, 2);
        expect(isLocalYouTubePaused()).toBe(true);
        vi.advanceTimersByTime(800);
        showPage('visible');
        await vi.dynamicImportSettled();

        expect(roomCommands()).toBe(0);
        // A PRO room re-applies its checkpoint on every return by itself.
        expect(mocks.runBackgroundStopSync).toHaveBeenCalledTimes(room === 'pro' ? 0 : 1);
        expect(isLocalYouTubePaused()).toBe(false);
      },
    );

    it('takes the media key again after its guard although the device clock was set back', () => {
      const player = installController('pro');
      iframeState(player, 2);
      expect(shouldIgnoreRecentNativeYouTubeMediaAction('pause')).toBe(true);
      vi.setSystemTime(Date.now() - 300_000);
      vi.advanceTimersByTime(2_501);
      expect(shouldIgnoreRecentNativeYouTubeMediaAction('pause')).toBe(false);
    });

    it('does not keep the stop of a hidden iframe past the video it stopped', () => {
      platform.ios = true;
      const player = installController('pro');

      showPage('hidden');
      iframeState(player, 2);
      expect(isLocalYouTubePaused()).toBe(true);
      setPlaybackFilePlaying();
      showPage('visible');

      expect(isLocalYouTubePaused()).toBe(false);
    });

    it('keeps the pause a PRO controller made while hidden after the browser stop', () => {
      platform.ios = true;
      const player = installController('pro');

      showPage('hidden');
      iframeState(player, 2);
      bus.emit('youtube:set-local-paused', true);
      showPage('visible');

      expect(isLocalYouTubePaused()).toBe(true);
    });

    it.each(['pro', 'standard'] as const)(
      'rejoins the %s room when the stop is processed just after the return',
      async (room) => {
        platform.ios = true;
        const player = installController(room);
        const rejoin = vi.fn();
        bus.on('playback:local-output-rejoin', rejoin);

        showPage('hidden');
        vi.advanceTimersByTime(800);
        showPage('visible');
        iframeState(player, 2);
        await vi.dynamicImportSettled();

        expect(roomCommands()).toBe(0);
        expect(isLocalYouTubePaused()).toBe(false);
        expect(rejoin).toHaveBeenCalledTimes(room === 'pro' ? 1 : 0);
        expect(mocks.runBackgroundStopSync).toHaveBeenCalledTimes(room === 'pro' ? 0 : 1);
      },
    );

    it('pauses the room with the PAUSE that follows a PLAY made while hidden', () => {
      platform.ios = true;
      const player = installController('pro');
      showPage('hidden');
      iframeState(player, 2);
      iframeState(player, 1);
      expect(mocks.routeProPlaybackCommand).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: 'play' }),
      );
      iframeState(player, 2);
      expect(mocks.routeProPlaybackCommand).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: 'pause' }),
        { wasPlaying: true },
      );
    });

    it('does not send the PLAY of an Android browser that resumes the iframe on the return', () => {
      platform.android = true;
      const player = installController('pro');
      const rejoin = vi.fn();
      bus.on('youtube:set-local-paused', rejoin);

      showPage('hidden');
      iframeState(player, 2);
      vi.advanceTimersByTime(5_000);
      showPage('visible');
      vi.advanceTimersByTime(200);
      iframeState(player, 1);
      vi.advanceTimersByTime(300);

      expect(roomCommands()).toBe(0);
      expect(rejoin).toHaveBeenCalledExactlyOnceWith(false, 'media-session-play');
    });

    it('still pauses the room from a hidden iframe on a computer', () => {
      const player = installController('pro');
      showPage('hidden');
      iframeState(player, 2);
      expect(mocks.routeProPlaybackCommand).toHaveBeenCalledOnce();
    });
  });

  it('does not promote an application-owned pauseVideo transition', () => {
    const player = createPlayer();
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    installCurrentYouTube(player);
    const autoPlay = vi.fn();
    bus.on('youtube:auto-play', autoPlay);

    player.pauseVideo();
    setPlaybackYouTubePaused();

    expect(autoPlay).not.toHaveBeenCalled();
    expect(mocks.routeProPlaybackCommand).not.toHaveBeenCalled();
  });
});
