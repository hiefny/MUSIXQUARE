/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { PLAYBACK_STATE } from '../../core/constants.ts';
import {
  createSystemAudioTrackMeta,
  setPlaybackFilePaused,
  setPlaybackFilePlaying,
  setPlaybackIdle,
  setPlaybackYouTubePaused,
  setPlaybackYouTubePlaying,
  updatePlaybackTrackDetails,
} from '../ownership.ts';
import { registerYouTubeStartClaim } from '../../youtube/start-ownership.ts';

// Mock transport.ts to avoid browser Web Audio setup.
vi.mock('../transport.ts', () => ({
  togglePlay: vi.fn(),
  stopPlayback: vi.fn(),
  seekTo: vi.fn(() => true),
  skipTime: vi.fn(),
  play: vi.fn(),
  pause: vi.fn(),
  holdUpcomingFileStart: vi.fn(),
  peekTrackPosition: vi.fn(() => 12),
}));

const reapplying = vi.hoisted(() => ({ on: false }));
vi.mock('../../pro-room/playback-authority-hooks.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../pro-room/playback-authority-hooks.ts')>()),
  isReapplyingProPlaybackCheckpoint: () => reapplying.on,
}));

// Mock video.ts
vi.mock('../video.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../video.ts')>();
  return {
    ...actual,
  };
});

// Polyfill navigator.mediaSession for jsdom
const _handlers: Record<string, (details?: Record<string, unknown>) => void> = {};
const installActionHandler = (
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null,
): void => {
  if (handler) {
    _handlers[action] = handler as unknown as (details?: Record<string, unknown>) => void;
  } else {
    delete _handlers[action];
  }
};
Object.defineProperty(navigator, 'mediaSession', {
  value: {
    metadata: null,
    playbackState: 'none',
    setActionHandler: vi.fn(installActionHandler),
  },
  configurable: true,
  writable: true,
});
Object.defineProperty(navigator, 'audioSession', {
  value: { type: 'auto' },
  configurable: true,
  writable: true,
});

// Polyfill MediaMetadata
globalThis.MediaMetadata = class MediaMetadata {
  title: string;
  artist: string;
  album: string;
  artwork: MediaImage[];
  constructor(init: { title?: string; artist?: string; album?: string; artwork?: MediaImage[] }) {
    this.title = init.title || '';
    this.artist = init.artist || '';
    this.album = init.album || '';
    this.artwork = init.artwork || [];
  }
} as unknown as typeof MediaMetadata;

import { updateMediaSessionMetadata, initMediaSession } from '../media-session.ts';
import { isLocalFilePaused, setCurrentAudioBuffer, setLocalFilePaused } from '../_state.ts';
import { expectOperatorSeek, forgetOperatorSeek } from '../operator-seek.ts';
import { setLocalYouTubePaused } from '../../youtube/_state.ts';
import {
  holdUpcomingFileStart,
  togglePlay,
  stopPlayback,
  seekTo,
  skipTime,
  pause,
} from '../transport.ts';
import { bindAudioContextInterruptionRecovery } from '../../audio/context-recovery.ts';
import { getResolvedLanguage, setLanguageMode, t } from '../../i18n/index.ts';

const CURRENT_QUEUE_ITEM_ID = '00000000-0000-4000-8000-000000000001';
const SECOND_QUEUE_ITEM_ID = '00000000-0000-4000-8000-000000000002';

class FakeInterruptedAudioContext {
  state = 'running';
  readonly resume = vi.fn(async () => undefined);
  readonly suspend = vi.fn(async () => {
    this.dispatchState('suspended');
  });
  private readonly listeners = new Set<() => void>();
  private clock = 0;
  private clockFrozen = false;

  get currentTime(): number {
    if (!this.clockFrozen) this.clock += 0.25;
    return this.clock;
  }

  freezeClock(): void {
    this.clockFrozen = true;
  }

  addEventListener(type: string, listener: () => void): void {
    if (type === 'statechange') this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    if (type === 'statechange') this.listeners.delete(listener);
  }

  dispatchState(state: string): void {
    this.state = state;
    for (const listener of [...this.listeners]) listener();
  }
}

/** The playback:local-output-rejoin reasons one listener heard, in order. */
function rejoinReasons(rejoin: ReturnType<typeof vi.fn>): string[] {
  return rejoin.mock.calls.map(([request]) => (request as { reason: string }).reason);
}

/** The audio:output-recovery-needed requests one listener heard, as `source:reason`. */
function recoveryRequests(recoveryNeeded: ReturnType<typeof vi.fn>): string[] {
  return recoveryNeeded.mock.calls.map(([request]) => {
    const { source, reason } = request as { source: string; reason: string };
    return `${source}:${reason}`;
  });
}

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  resetState();
  bus.clear();
  vi.clearAllMocks();
  for (const action of Object.keys(_handlers)) delete _handlers[action];
  vi.mocked(navigator.mediaSession.setActionHandler).mockImplementation(installActionHandler);
  setLocalFilePaused(false);
  setLocalYouTubePaused(false);
  navigator.mediaSession.metadata = null;
  navigator.mediaSession.playbackState = 'none';
  (navigator as Navigator & { audioSession: { type: string } }).audioSession.type = 'auto';
});

describe('updateMediaSessionMetadata', () => {
  it('sets metadata for audio track', () => {
    updateMediaSessionMetadata({ name: 'My Song', type: 'audio' } as never);
    expect(navigator.mediaSession.metadata).not.toBeNull();
    expect(navigator.mediaSession.metadata!.title).toBe('My Song');
    expect(navigator.mediaSession.metadata!.artist).toBe('MUSIXQUARE');
  });

  it('sets metadata for YouTube track', () => {
    updateMediaSessionMetadata({
      name: 'YT Video',
      title: 'YT Video',
      type: 'youtube',
      thumbnail: 'https://example.com/thumb.jpg',
    } as never);
    expect(navigator.mediaSession.metadata!.artist).toBe('YouTube');
    expect(navigator.mediaSession.metadata!.artwork[0].src).toBe('https://example.com/thumb.jpg');
  });

  it('numbers a playlist video only while the playlist name stands in for its title', () => {
    const row = {
      queueItemId: CURRENT_QUEUE_ITEM_ID,
      type: 'youtube' as const,
      name: 'Playlist name',
      title: 'Playlist name',
      playlistId: 'PL-test',
    };
    setState('playlist.items', [row] as never);
    setState('youtube.subItemsMap', { 'PL-test': { ids: ['firstVideo1'], titles: [''] } });
    setState('youtube.currentSubIndex', 0);
    initMediaSession();

    setState('player.currentTrackMeta', row as never);
    expect(navigator.mediaSession.metadata!.title).toBe('Playlist name (1)');

    // The player names the video before the list titles are fetched.
    setState('player.currentTrackMeta', { ...row, title: 'Video title' } as never);
    expect(navigator.mediaSession.metadata!.title).toBe('Video title');
  });

  it('names the channel of a YouTube video and the artist of a file once they are known', () => {
    initMediaSession();
    const video = {
      type: 'youtube' as const,
      name: 'Video',
      title: 'Video',
      videoId: 'video000001',
    };
    const publishedArtist = () => navigator.mediaSession.metadata!.artist;

    setState('player.currentTrackMeta', video as never);
    expect(publishedArtist()).toBe('YouTube');
    updatePlaybackTrackDetails({ artist: 'Channel name' });
    expect(publishedArtist()).toBe('Channel name');
    // The next video of a playlist clears the channel until its own is known.
    updatePlaybackTrackDetails({ artist: null });
    expect(publishedArtist()).toBe('YouTube');

    setState('player.currentTrackMeta', { type: 'file', name: 'a.mp3', artist: 'Artist' } as never);
    expect(publishedArtist()).toBe('Artist');
    setState('player.currentTrackMeta', { type: 'file', name: 'b.mp3' } as never);
    expect(publishedArtist()).toBe('MUSIXQUARE');
    setState('player.currentTrackMeta', createSystemAudioTrackMeta('receiving'));
    expect(publishedArtist()).toBe('MUSIXQUARE');
  });

  it('shows the picture of the playing YouTube video, and the app icon while it is unknown', () => {
    const picture = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    const publishedPicture = () => navigator.mediaSession.metadata!.artwork[0].src;
    initMediaSession();
    setPlaybackYouTubePlaying();

    setState('player.currentTrackMeta', {
      type: 'youtube',
      name: 'Video',
      videoId: 'video000001',
    } as never);
    expect(publishedPicture()).toBe(picture('video000001'));

    const row = {
      queueItemId: CURRENT_QUEUE_ITEM_ID,
      type: 'youtube' as const,
      name: 'Playlist',
      title: 'Playlist',
      videoId: 'video000001',
      playlistId: 'PL-test',
      thumbnail: 'https://example.com/playlist.jpg',
    };
    setState('playlist.items', [row] as never);
    setState('youtube.subItemsMap', {
      'PL-test': { ids: ['video000001', 'video000002'], titles: ['First', 'Second'] },
    });
    setState('player.currentTrackMeta', row as never);
    setState('youtube.currentSubIndex', 1);
    expect(publishedPicture()).toBe(picture('video000002'));
    setState('youtube.currentSubIndex', 0);
    expect(publishedPicture()).toBe(picture('video000001'));

    setState('player.currentTrackMeta', { type: 'youtube', name: 'Link' } as never);
    expect(publishedPicture()).toMatch(/^\/favicon\.svg/u);
  });

  it.each(['http://', 'not an address'])(
    'shows the new title without a picture when the picture address is %s',
    (thumbnail) => {
      // The browser refuses the whole metadata object for an address it cannot parse.
      vi.spyOn(globalThis, 'MediaMetadata').mockImplementation(function (init) {
        for (const { src } of init?.artwork ?? []) new URL(src, 'https://musixquare.com/');
        return init as MediaMetadata;
      });
      try {
        updateMediaSessionMetadata({ name: 'Previous Song', type: 'audio' } as never);
        updateMediaSessionMetadata({ name: 'Next Video', type: 'youtube', thumbnail } as never);
      } finally {
        vi.mocked(globalThis.MediaMetadata).mockRestore();
      }
      expect(navigator.mediaSession.metadata!.title).toBe('Next Video');
      expect(navigator.mediaSession.metadata!.artwork[0].src).toMatch(/^\/favicon\.svg/u);
    },
  );

  it('clears previously published metadata for a null item', () => {
    updateMediaSessionMetadata({ name: 'Previous Song', type: 'audio' } as never);
    expect(navigator.mediaSession.metadata).not.toBeNull();

    updateMediaSessionMetadata(null);
    expect(navigator.mediaSession.metadata).toBeNull();
  });

  it('uses the localized unknown label for an item without a name', () => {
    updateMediaSessionMetadata({ type: 'audio' } as never);
    expect(navigator.mediaSession.metadata!.title).toBe(t('common.unknown'));
  });

  it('localizes fallback and system-audio titles in a non-English locale', async () => {
    setLanguageMode('ja');
    await vi.waitFor(() => {
      expect(getResolvedLanguage()).toBe('ja');
      expect(t('common.unknown')).toBe('不明');
    });

    try {
      updateMediaSessionMetadata({ type: 'audio' } as never);
      expect(navigator.mediaSession.metadata!.title).toBe(t('common.unknown'));

      setState('youtube.currentSubIndex', 0);
      updateMediaSessionMetadata({ type: 'youtube', playlistId: 'PL-test' } as never);
      expect(navigator.mediaSession.metadata!.title).toBe(`${t('nav.playlist')} (1)`);

      updateMediaSessionMetadata(createSystemAudioTrackMeta('sharing'));
      expect(navigator.mediaSession.metadata!.title).toBe(t('system_audio.sharing'));

      updateMediaSessionMetadata(createSystemAudioTrackMeta('receiving'));
      expect(navigator.mediaSession.metadata!.title).toBe(t('system_audio.receiving'));
    } finally {
      setLanguageMode('en');
      await vi.waitFor(() => expect(getResolvedLanguage()).toBe('en'));
    }
  });

  it.each([
    ['sharing', 'system_audio.sharing'],
    ['receiving', 'system_audio.receiving'],
  ] as const)(
    're-publishes synthetic %s metadata when the active locale changes',
    async (mode, key) => {
      initMediaSession();
      setState('player.currentTrackMeta', createSystemAudioTrackMeta(mode));
      expect(navigator.mediaSession.metadata!.title).toBe(t(key));

      setLanguageMode('ja');
      try {
        await vi.waitFor(() => {
          expect(getResolvedLanguage()).toBe('ja');
          expect(t('common.unknown')).toBe('不明');
          expect(navigator.mediaSession.metadata!.title).toBe(t(key));
        });
      } finally {
        setLanguageMode('en');
        await vi.waitFor(() => expect(getResolvedLanguage()).toBe('en'));
      }
    },
  );

  it.each(['system-audio', 'system-audio-receiving'])(
    'preserves the explicit title of an ordinary upload named %s',
    (name) => {
      updateMediaSessionMetadata({
        type: 'file',
        name,
        title: 'User-provided upload title',
      });

      expect(navigator.mediaSession.metadata!.title).toBe('User-provided upload title');
    },
  );

  it('preserves an explicit ordinary track title', () => {
    updateMediaSessionMetadata({
      type: 'file',
      name: 'fallback-file-name.mp3',
      title: 'Artist-provided title',
    } as never);
    expect(navigator.mediaSession.metadata!.title).toBe('Artist-provided title');
  });

  it('uses favicon for non-YouTube artwork', () => {
    updateMediaSessionMetadata({ name: 'Song', type: 'audio' } as never);
    const artwork = navigator.mediaSession.metadata!.artwork[0].src;
    expect(artwork).toMatch(/^\/favicon\.svg\?v=[a-f0-9]{12}$/u);
    expect(new URL(artwork, 'https://musixquare.com/123456/').pathname).toBe('/favicon.svg');
  });
});

describe('demo native media controls', () => {
  beforeEach(() => {
    initMediaSession();
    setState('demo.active', true);
    setState('demo.currentTrackIndex', 0);
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('network.sessionCode', '123456');
  });

  it('resumes a demo host without a playlist row through the demo protocol', () => {
    const demoToggle = vi.fn();
    bus.on('demo:toggle-play', demoToggle);
    setPlaybackFilePaused();
    _handlers['play']();
    expect(demoToggle).toHaveBeenCalledOnce();
    expect(togglePlay).not.toHaveBeenCalled();
    setPlaybackFilePlaying();
    _handlers['play']();
    expect(demoToggle).toHaveBeenCalledOnce();
  });

  it.each([false, true])('keeps guest demo controls local (operator=%s)', (isOperator) => {
    const rejoin = vi.fn();
    const demoToggle = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    bus.on('demo:toggle-play', demoToggle);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as never);
    setState('network.isOperator', isOperator);
    setPlaybackFilePlaying();
    _handlers['pause']();
    expect(isLocalFilePaused()).toBe(true);
    expect(pause).toHaveBeenCalledWith();
    setPlaybackFilePaused();
    _handlers['play']();
    expect(rejoin).toHaveBeenCalledWith({
      reason: 'media-session-play',
      mode: 'file',
      isCurrent: expect.any(Function),
    });
    expect(demoToggle).not.toHaveBeenCalled();
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('pauses or stops a demo host through the demo protocol only while playing', () => {
    const demoToggle = vi.fn();
    bus.on('demo:toggle-play', demoToggle);
    setPlaybackFilePlaying();
    _handlers['pause']();
    expect(demoToggle).toHaveBeenCalledOnce();
    setPlaybackFilePaused();
    _handlers['pause']();
    _handlers['stop']();
    expect(demoToggle).toHaveBeenCalledOnce();
    expect(togglePlay).not.toHaveBeenCalled();
    expect(stopPlayback).not.toHaveBeenCalled();
  });

  it.each(['pause', 'stop'])(
    'keeps a newer guest %s while native PLAY awaits host sync',
    (action) => {
      setState('network.appRole', 'guest');
      setState('network.hostConn', { open: true } as never);
      setPlaybackFilePaused();
      setLocalFilePaused(true);
      // A local rejoin releases the pause gate before its sync reply arrives.
      bus.on('playback:local-output-rejoin', () => setLocalFilePaused(false));
      _handlers['play']();
      expect(isLocalFilePaused()).toBe(false);
      _handlers[action]();
      expect(isLocalFilePaused()).toBe(true);
      expect(pause).toHaveBeenCalledWith();
    },
  );

  it('does not send demo hardware navigation to the saved normal playlist', () => {
    const previous = vi.fn();
    const next = vi.fn();
    bus.on('playlist:prev-track', previous);
    bus.on('playlist:next-track', next);
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    _handlers['previoustrack']();
    _handlers['nexttrack']();
    _handlers['seekbackward']({ seekOffset: 30 });
    _handlers['seekforward']({ seekOffset: 30 });
    _handlers['seekto']({ seekTime: 30 });
    expect(seekTo).not.toHaveBeenCalled();
    expect(previous).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(skipTime).not.toHaveBeenCalled();
  });

  it('leaves an in-flight demo load in charge of playback', () => {
    const demoToggle = vi.fn();
    bus.on('demo:toggle-play', demoToggle);
    setState('demo.loading', true);
    setPlaybackFilePaused();
    _handlers['play']();
    expect(demoToggle).not.toHaveBeenCalled();
    expect(togglePlay).not.toHaveBeenCalled();
  });
});

describe('initMediaSession with partial browser support', () => {
  it('requests the playback audio-session category when Safari exposes it', () => {
    initMediaSession();

    expect((navigator as Navigator & { audioSession: { type: string } }).audioSession.type).toBe(
      'playback',
    );
  });

  it('keeps Media Session initialization alive when the audio-session hint rejects writes', () => {
    const original = (navigator as Navigator & { audioSession: { type: string } }).audioSession;
    Object.defineProperty(navigator, 'audioSession', {
      configurable: true,
      value: Object.defineProperty({}, 'type', {
        configurable: true,
        get: () => 'auto',
        set: () => {
          throw new DOMException('unsupported', 'NotSupportedError');
        },
      }),
    });

    try {
      expect(() => initMediaSession()).not.toThrow();
      expect(navigator.mediaSession.setActionHandler).toHaveBeenCalledTimes(8);
    } finally {
      Object.defineProperty(navigator, 'audioSession', {
        configurable: true,
        writable: true,
        value: original,
      });
    }
  });

  it('seeds metadata and playback state that committed before deferred initialization', () => {
    setState('player.currentTrackMeta', {
      type: 'file',
      name: 'Late-bound demo.mp3',
      title: 'Late-bound demo',
    });
    setState('playback.activity', 'playing');

    initMediaSession();

    expect(navigator.mediaSession.metadata?.title).toBe('Late-bound demo');
    expect(navigator.mediaSession.playbackState).toBe('playing');
  });

  it('keeps later actions and state observers when one action is unsupported', () => {
    vi.mocked(navigator.mediaSession.setActionHandler).mockImplementation((action, handler) => {
      if (action === 'seekbackward') throw new DOMException('unsupported', 'NotSupportedError');
      if (handler) {
        _handlers[action] = handler as unknown as (details?: Record<string, unknown>) => void;
      }
    });

    expect(() => initMediaSession()).not.toThrow();

    expect(_handlers.seekbackward).toBeUndefined();
    expect(_handlers.seekforward).toBeTypeOf('function');
    expect(_handlers.stop).toBeTypeOf('function');
    expect(_handlers.nexttrack).toBeTypeOf('function');
    setState('playback.activity', 'playing');
    expect(navigator.mediaSession.playbackState).toBe('playing');
  });

  it('still initializes observers when every action is unsupported', () => {
    vi.mocked(navigator.mediaSession.setActionHandler).mockImplementation(() => {
      throw new DOMException('unsupported', 'NotSupportedError');
    });

    expect(() => initMediaSession()).not.toThrow();
    expect(navigator.mediaSession.setActionHandler).toHaveBeenCalledTimes(8);

    setState('player.currentTrackMeta', {
      type: 'file',
      name: 'Observer Track.mp3',
      title: 'Observer Track',
    });
    setState('playback.activity', 'paused');
    expect(navigator.mediaSession.metadata?.title).toBe('Observer Track');
    expect(navigator.mediaSession.playbackState).toBe('paused');
  });
});

describe('initMediaSession', () => {
  beforeEach(() => {
    initMediaSession();
  });

  it('registers all 8 action handlers', () => {
    expect(navigator.mediaSession.setActionHandler).toHaveBeenCalledTimes(8);
    const actions = (
      navigator.mediaSession.setActionHandler as ReturnType<typeof vi.fn>
    ).mock.calls.map((c: unknown[]) => c[0]);
    expect(actions).toContain('play');
    expect(actions).toContain('pause');
    expect(actions).toContain('previoustrack');
    expect(actions).toContain('nexttrack');
    expect(actions).toContain('seekbackward');
    expect(actions).toContain('seekforward');
    expect(actions).toContain('seekto');
    expect(actions).toContain('stop');
  });

  it('play handler calls togglePlay when paused with valid track', () => {
    setPlaybackFilePaused();
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    _handlers['play']();
    expect(togglePlay).toHaveBeenCalled();
  });

  it('play handler does not turn a duplicate YouTube PLAY action into a pause', () => {
    setPlaybackYouTubePlaying();
    _handlers['play']();
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('play handler emits playlist:play-track when idle with valid track', () => {
    const fn = vi.fn();
    bus.on('playlist:play-track', fn);
    setPlaybackIdle();
    setState('network.appRole', 'host');
    setState('playlist.items', [
      {
        queueItemId: CURRENT_QUEUE_ITEM_ID,
        type: 'file',
        name: 'a.wav',
        videoId: null,
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    _handlers['play']();
    // A lock-screen or media-key start leaves the screen where it is.
    expect(fn).toHaveBeenCalledWith(CURRENT_QUEUE_ITEM_ID, undefined, {
      explicitPlaybackIntent: true,
    });
  });

  it.each([
    { who: 'the host', guest: false, capabilities: [], moves: true },
    { who: 'an administrator', guest: true, capabilities: ['playback.control'], moves: true },
    { who: 'a participant', guest: true, capabilities: [], moves: false },
  ] as const)(
    'moves the room from the progress bar of $who: $moves',
    ({ guest, capabilities, moves }) => {
      const setPositionState = vi.fn();
      Object.assign(navigator.mediaSession, { setPositionState });
      try {
        setState('network.appRole', guest ? 'guest' : 'host');
        if (guest) setState('network.hostConn', { open: true } as never);
        setState('network.isOperator', capabilities.length > 0);
        setState('network.standardRoomCapabilities', [...capabilities]);
        setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
        setState('files.current', { queueItemId: CURRENT_QUEUE_ITEM_ID } as never);
        setCurrentAudioBuffer({ duration: 60 } as AudioBuffer);
        setPlaybackFilePlaying();

        _handlers['seekto']({ seekTime: 20, fastSeek: true });
        expect(seekTo).not.toHaveBeenCalled();
        _handlers['seekto']({ seekTime: 21 });

        expect(vi.mocked(seekTo).mock.calls).toEqual(moves ? [[21]] : []);
        // A refused move puts the bar back where the room is.
        const back = [[{ duration: 60, playbackRate: 1, position: 12 }]];
        expect(setPositionState.mock.calls).toEqual(moves ? [] : back);

        setPositionState.mockClear();
        vi.mocked(seekTo).mockReturnValueOnce(false);
        _handlers['seekto']({ seekTime: 22 });
        expect(setPositionState.mock.calls).toEqual(back);
      } finally {
        setCurrentAudioBuffer(null);
        Reflect.deleteProperty(navigator.mediaSession, 'setPositionState');
      }
    },
  );

  it("shows an administrator's own move until the host answers it", async () => {
    const setPositionState = vi.fn();
    Object.assign(navigator.mediaSession, { setPositionState });
    const at = (position: number) => [{ duration: 60, playbackRate: 1, position }];
    try {
      setState('network.appRole', 'guest');
      setState('network.hostConn', { open: true } as never);
      setState('network.standardRoomCapabilities', ['playback.control']);
      setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
      setState('files.current', { queueItemId: CURRENT_QUEUE_ITEM_ID } as never);
      setCurrentAudioBuffer({ duration: 60 } as AudioBuffer);
      setPlaybackFilePlaying();

      expectOperatorSeek(40);
      await Promise.resolve();
      expect(setPositionState.mock.lastCall).toEqual(at(40));

      // The host refused it, or did not answer in time.
      forgetOperatorSeek();
      await Promise.resolve();
      expect(setPositionState.mock.lastCall).toEqual(at(12));
    } finally {
      forgetOperatorSeek();
      setCurrentAudioBuffer(null);
      Reflect.deleteProperty(navigator.mediaSession, 'setPositionState');
    }
  });

  it.each([
    { who: 'the host', guest: false, capabilities: [], plays: true },
    { who: 'an administrator', guest: true, capabilities: ['playback.control'], plays: true },
    { who: 'a participant', guest: true, capabilities: [], plays: false },
  ] as const)(
    'with no track selected after the end of the playlist, Play by $who starts it over: $plays',
    ({ guest, capabilities, plays }) => {
      setPlaybackIdle();
      setState('network.appRole', guest ? 'guest' : 'host');
      if (guest) setState('network.hostConn', { open: true } as never);
      setState('network.isOperator', capabilities.length > 0);
      setState('network.standardRoomCapabilities', [...capabilities]);

      _handlers['play']();
      expect(togglePlay).not.toHaveBeenCalled();

      setState('playlist.items', [
        {
          queueItemId: CURRENT_QUEUE_ITEM_ID,
          type: 'file',
          name: 'a.wav',
          videoId: null,
          playlistId: null,
        },
      ]);
      _handlers['play']();
      expect(vi.mocked(togglePlay).mock.calls).toEqual(plays ? [[{ desiredPlaying: true }]] : []);
    },
  );

  it('asks for Play on an idle host that stopped a video, so the same video starts', () => {
    const select = vi.fn();
    bus.on('playlist:play-track', select);
    setPlaybackIdle();
    setState('network.appRole', 'host');
    setState('playlist.items', [
      {
        queueItemId: CURRENT_QUEUE_ITEM_ID,
        type: 'youtube',
        name: 'List',
        videoId: 'FAKEVID0001',
        playlistId: 'PL_STOPPED',
      },
    ]);
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    _handlers['play']();
    expect(togglePlay).toHaveBeenCalledExactlyOnceWith({ desiredPlaying: true });
    expect(select).not.toHaveBeenCalled();
  });

  it('asks for Play without selecting the track again on an idle operator guest', () => {
    // The room may be playing while only this device is silent. Selecting the
    // current track again would restart it for everyone.
    const local = vi.fn();
    const send = vi.fn();
    bus.on('playlist:play-track', local);
    setPlaybackIdle();
    setState('network.appRole', 'guest');
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['playback.control']);
    setState('network.hostConn', { open: true, send } as never);
    setState('playlist.items', [
      {
        queueItemId: CURRENT_QUEUE_ITEM_ID,
        type: 'file',
        name: 'a.wav',
        videoId: null,
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    _handlers['play']();
    expect(togglePlay).toHaveBeenCalledExactlyOnceWith({ desiredPlaying: true });
    expect(send).not.toHaveBeenCalled();
    expect(local).not.toHaveBeenCalled();
  });

  it('asks for Play without selecting the track again on an idle PRO controller', () => {
    const select = vi.fn();
    bus.on('playlist:play-track', select);
    setPlaybackIdle();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('playlist.items', [
      {
        queueItemId: CURRENT_QUEUE_ITEM_ID,
        type: 'file',
        name: 'a.wav',
        videoId: null,
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    _handlers['play']();
    expect(togglePlay).toHaveBeenCalledExactlyOnceWith({ desiredPlaying: true });
    expect(select).not.toHaveBeenCalled();
  });

  it('names the target of a YouTube Play and Pause, also while a shared start is prepared', () => {
    setState('network.appRole', 'host');
    setPlaybackYouTubePlaying();
    _handlers['pause']();
    expect(togglePlay).toHaveBeenLastCalledWith({ desiredPlaying: false });

    setPlaybackYouTubePaused();
    _handlers['pause']();
    expect(togglePlay).toHaveBeenCalledOnce();
    _handlers['play']();
    expect(togglePlay).toHaveBeenLastCalledWith({ desiredPlaying: true });

    const no = () => false;
    registerYouTubeStartClaim('standard-run', [() => true, no, no]);
    try {
      _handlers['pause']();
      expect(togglePlay).toHaveBeenLastCalledWith({ desiredPlaying: false });
    } finally {
      registerYouTubeStartClaim('standard-run', [no, no, no]);
    }
  });

  // Non-OP guests must still be able to pause/resume their OWN local pause —
  // lock screen and hardware media buttons should always work (see
  // media-session.ts isPlaybackBlocked comment). Resume queries the room's
  // authoritative timeline and never manufactures a room-wide PLAY.
  it('play handler rejoins a LOCALLY-paused file at the authoritative position', () => {
    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { fake: true } as never);
    setState('network.isOperator', false);
    setPlaybackFilePaused();
    setLocalFilePaused(true); // pause came from this guest's lock screen
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    setState('player.pausedAt', 12);
    _handlers['play']();
    expect(rejoin).toHaveBeenCalledWith({
      reason: 'media-session-play',
      mode: 'file',
      isCurrent: expect.any(Function),
    });
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('keeps PLAY local when a standard member temporarily loses its host connection', () => {
    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', null);
    setPlaybackFilePaused();
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    setLocalFilePaused(true);

    _handlers['play']();

    expect(rejoin).toHaveBeenCalledWith({
      reason: 'media-session-play',
      mode: 'file',
      isCurrent: expect.any(Function),
    });
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('queries file authority when a non-operator lost its local pause bit', () => {
    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { fake: true } as never);
    setState('network.isOperator', false);
    setPlaybackFilePaused();
    setLocalFilePaused(false); // host paused the room → flag cleared by handlePauseMsg
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    setState('player.pausedAt', 12);
    _handlers['play']();
    expect(rejoin).toHaveBeenCalledWith({
      reason: 'media-session-play',
      mode: 'file',
      isCurrent: expect.any(Function),
    });
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('play handler rejoins a locally-paused YouTube guest without toggling room playback', () => {
    const localState = vi.fn();
    bus.on('youtube:set-local-paused', localState);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { fake: true } as never);
    setState('network.isOperator', false);
    setPlaybackYouTubePlaying();
    setLocalYouTubePaused(true);

    _handlers['play']();

    expect(localState).toHaveBeenCalledWith(false, 'media-session-play');
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('ignores a duplicate YouTube play action while a non-operator is already live', () => {
    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { fake: true } as never);
    setState('network.isOperator', false);
    setPlaybackYouTubePlaying();

    _handlers['play']();

    expect(rejoin).not.toHaveBeenCalled();
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('queries standard YouTube authority from semantic PAUSED even when the local bit was lost', () => {
    const localState = vi.fn();
    bus.on('youtube:set-local-paused', localState);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as never);
    setState('network.isOperator', false);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'paused');

    _handlers['play']();

    expect(localState).toHaveBeenCalledWith(false, 'media-session-play');
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('queries PRO authority from semantic PAUSED for a member without playback control', () => {
    const localState = vi.fn();
    bus.on('youtube:set-local-paused', localState);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'paused');

    _handlers['play']();

    expect(localState).toHaveBeenCalledWith(false, 'media-session-play');
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('emits exactly one rejoin after a trusted gesture resumes an interrupted context', async () => {
    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    setState('setup.sessionStarted', true);
    setState('network.hostConn', { open: true } as never);
    setState('network.isOperator', false);
    setPlaybackFilePlaying();
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    const context = new FakeInterruptedAudioContext();
    context.resume
      .mockRejectedValueOnce(new Error('autoplay blocked'))
      .mockImplementationOnce(async () => {
        context.state = 'running';
      });
    const dispose = bindAudioContextInterruptionRecovery(context as unknown as AudioContext);

    context.dispatchState('suspended');
    await vi.waitFor(() => expect(context.resume).toHaveBeenCalledOnce());
    _handlers['play']();

    await vi.waitFor(() => expect(rejoin).toHaveBeenCalled());
    await Promise.resolve();
    expect(rejoinReasons(rejoin)).toEqual(['audio-context-recovered']);
    expect(rejoin).toHaveBeenCalledWith({ reason: 'audio-context-recovered', mode: 'file' });
    dispose();
  });

  it('adds its own rejoin after the recovered one when the trusted PLAY clears a local pause', async () => {
    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as never);
    setState('network.isOperator', false);
    setPlaybackFilePlaying();
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    const context = new FakeInterruptedAudioContext();
    context.resume
      .mockRejectedValueOnce(new Error('autoplay blocked'))
      .mockImplementationOnce(async () => {
        context.state = 'running';
      });
    const dispose = bindAudioContextInterruptionRecovery(context as unknown as AudioContext);

    context.dispatchState('suspended');
    await vi.waitFor(() => expect(context.resume).toHaveBeenCalledOnce());
    // The guest's PAUSE sets its local pause flag. transport is mocked in this
    // file, so the output itself stays 'playing': the state the explicit-pause
    // rejoin decision in media-session.ts is written for. With the real
    // transport the PAUSE also stops the output, and the same steps take the
    // stale-attempt path pinned in media-session-lock-screen-pause.test.ts
    // (['media-session-play'] only).
    _handlers['pause']();
    expect(isLocalFilePaused()).toBe(true);
    _handlers['play']();

    await vi.waitFor(() => expect(rejoin).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    // The recovery's own rejoin, which the router does not apply while the
    // local pause stands, then this PLAY's, which clears it.
    expect(rejoinReasons(rejoin)).toEqual(['audio-context-recovered', 'media-session-play']);
    expect(context.resume).toHaveBeenCalledTimes(2);
    dispose();
  });

  it('escalates a trusted PLAY whose resumed context clock is still frozen', async () => {
    const rejoin = vi.fn();
    const recoveryNeeded = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    bus.on('audio:output-recovery-needed', recoveryNeeded);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as never);
    setPlaybackFilePlaying();
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    const context = new FakeInterruptedAudioContext();
    context.resume
      .mockRejectedValueOnce(new Error('autoplay blocked'))
      .mockImplementationOnce(async () => {
        context.state = 'running';
      });
    const dispose = bindAudioContextInterruptionRecovery(context as unknown as AudioContext);

    context.dispatchState('suspended');
    await vi.waitFor(() => expect(context.resume).toHaveBeenCalledOnce());
    context.freezeClock();
    _handlers['play']();

    await vi.waitFor(() => expect(context.suspend).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(recoveryNeeded).toHaveBeenCalledOnce());
    expect(recoveryNeeded).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'clock-stalled',
        source: 'background-resume',
        queueItemId: CURRENT_QUEUE_ITEM_ID,
      }),
    );
    expect(rejoin).not.toHaveBeenCalled();
    expect(context.resume).toHaveBeenCalledTimes(2);
    dispose();
  });

  it('announces a slow PLAY escalation only once its native suspension arrives', async () => {
    vi.useFakeTimers();
    const rejoin = vi.fn();
    const recoveryNeeded = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    bus.on('audio:output-recovery-needed', recoveryNeeded);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as never);
    setPlaybackFilePlaying();
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    const context = new FakeInterruptedAudioContext();
    context.resume
      .mockRejectedValueOnce(new Error('autoplay blocked'))
      .mockImplementationOnce(async () => {
        context.state = 'running';
      });
    // The native suspend is slow: its state change arrives only later.
    context.suspend.mockImplementationOnce(() => new Promise<void>(() => undefined));
    const dispose = bindAudioContextInterruptionRecovery(context as unknown as AudioContext);
    try {
      context.dispatchState('suspended');
      await vi.advanceTimersByTimeAsync(0);
      expect(context.resume).toHaveBeenCalledOnce();
      context.freezeClock();
      _handlers['play']();
      // Two frozen clock samples, then the 500 ms suspend preparation window
      // passes (the suspend lease's watchdog has not run yet).
      await vi.advanceTimersByTimeAsync(1_000);
      expect(context.suspend).toHaveBeenCalledOnce();
      expect(recoveryRequests(recoveryNeeded)).toEqual([]);

      context.dispatchState('suspended');
      expect(recoveryRequests(recoveryNeeded)).toEqual(['background-resume:clock-stalled']);
      expect(recoveryNeeded).toHaveBeenCalledWith(
        expect.objectContaining({ queueItemId: CURRENT_QUEUE_ITEM_ID }),
      );
      expect(rejoinReasons(rejoin)).toEqual([]);
      expect(context.resume).toHaveBeenCalledTimes(2);
    } finally {
      dispose();
      vi.useRealTimers();
    }
  });

  it('adds no second rejoin when a trusted PLAY meets the foreground automatic clock probe', async () => {
    vi.useFakeTimers();
    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    setState('setup.sessionStarted', true);
    setState('network.hostConn', { open: true } as never);
    setState('network.isOperator', false);
    setPlaybackFilePlaying();
    setState('playback.lifecycle', PLAYBACK_STATE.PLAYING);
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    const context = new FakeInterruptedAudioContext();
    context.resume.mockImplementation(async () => {
      context.state = 'running';
    });
    const dispose = bindAudioContextInterruptionRecovery(context as unknown as AudioContext);
    try {
      // An interruption while hidden: the playing file resumes at once, and
      // its clock proof waits for the return.
      setVisibility('hidden');
      context.dispatchState('suspended');
      await vi.advanceTimersByTimeAsync(0);
      expect(context.resume).toHaveBeenCalledOnce();

      // On return the owner starts its clock probe, and a PLAY arrives with
      // it. The owner's probe ends first and publishes the one rejoin; the
      // PLAY resumes nothing (the context runs) and adds no rejoin.
      setVisibility('visible');
      _handlers['play']();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(rejoinReasons(rejoin)).toEqual(['audio-context-recovered']);
      expect(context.resume).toHaveBeenCalledOnce();
    } finally {
      dispose();
      vi.useRealTimers();
      Reflect.deleteProperty(document, 'visibilityState');
    }
  });

  it.each(['pause', 'pause-play', 'current'] as const)(
    'honors %s while local YouTube PLAY recovery is pending',
    async (intent) => {
      setState('setup.sessionStarted', true);
      setState('network.appRole', 'guest');
      setState('network.hostConn', { open: true } as never);
      setPlaybackYouTubePlaying();
      setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
      setLocalYouTubePaused(true);
      const localState = vi.fn((paused: boolean) => setLocalYouTubePaused(paused));
      bus.on('youtube:set-local-paused', localState);
      let finishGestureResume!: () => void;
      const gestureResume = new Promise<undefined>((resolve) => {
        finishGestureResume = () => resolve(undefined);
      });
      const context = new FakeInterruptedAudioContext();
      context.resume
        .mockRejectedValueOnce(new Error('autoplay blocked'))
        .mockImplementationOnce(() => gestureResume);
      const dispose = bindAudioContextInterruptionRecovery(context as unknown as AudioContext);
      try {
        context.dispatchState('suspended');
        await vi.waitFor(() => expect(context.resume).toHaveBeenCalledOnce());
        _handlers['play']();
        await vi.waitFor(() => expect(context.resume).toHaveBeenCalledTimes(2));
        if (intent !== 'current') _handlers['pause']();
        if (intent === 'pause-play') _handlers['play']();
        context.state = 'running';
        finishGestureResume();
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (intent === 'pause') {
          expect(localState).not.toHaveBeenCalledWith(false, 'media-session-play');
        } else if (intent === 'pause-play') {
          expect(localState.mock.calls).toEqual([[true], [false, 'media-session-play']]);
        } else {
          expect(localState).toHaveBeenCalledExactlyOnceWith(false, 'media-session-play');
        }
      } finally {
        dispose();
      }
    },
  );

  it.each([
    ['file', 'youtube'],
    ['youtube', 'file'],
  ] as const)(
    'does not transfer an in-flight %s recovery gesture to a new %s identity',
    async (initialMode, currentMode) => {
      const rejoin = vi.fn();
      const localYouTubeState = vi.fn();
      bus.on('playback:local-output-rejoin', rejoin);
      bus.on('youtube:set-local-paused', localYouTubeState);
      setState('setup.sessionStarted', true);
      setState('network.hostConn', { open: true } as never);
      setState('network.isOperator', false);
      if (initialMode === 'youtube') setPlaybackYouTubePlaying();
      else setPlaybackFilePlaying();
      setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);

      let finishGestureResume: (() => void) | undefined;
      const gestureResume = new Promise<undefined>((resolve) => {
        finishGestureResume = () => resolve(undefined);
      });
      const context = new FakeInterruptedAudioContext();
      context.resume
        .mockRejectedValueOnce(new Error('autoplay blocked'))
        .mockImplementationOnce(() => gestureResume);
      const dispose = bindAudioContextInterruptionRecovery(context as unknown as AudioContext);

      context.dispatchState('suspended');
      await vi.waitFor(() => expect(context.resume).toHaveBeenCalledOnce());
      _handlers['play']();
      _handlers['play']();
      await vi.waitFor(() => expect(context.resume).toHaveBeenCalledTimes(2));

      if (currentMode === 'youtube') setPlaybackYouTubePlaying();
      else setPlaybackFilePlaying();
      setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
      context.state = 'running';
      finishGestureResume?.();

      await gestureResume;
      await Promise.resolve();
      expect(rejoin).not.toHaveBeenCalled();
      expect(localYouTubeState).not.toHaveBeenCalled();
      dispose();
    },
  );

  it('does not rejoin current playback when a pending gesture recovery is disposed', async () => {
    const rejoin = vi.fn();
    const localYouTubeState = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    bus.on('youtube:set-local-paused', localYouTubeState);
    setState('setup.sessionStarted', true);
    setState('network.hostConn', { open: true } as never);
    setState('network.isOperator', false);
    setPlaybackFilePlaying();
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);

    let finishGestureResume: (() => void) | undefined;
    const gestureResume = new Promise<undefined>((resolve) => {
      finishGestureResume = () => resolve(undefined);
    });
    const context = new FakeInterruptedAudioContext();
    context.resume
      .mockRejectedValueOnce(new Error('autoplay blocked'))
      .mockImplementationOnce(() => gestureResume);
    const dispose = bindAudioContextInterruptionRecovery(context as unknown as AudioContext);

    context.dispatchState('suspended');
    await vi.waitFor(() => expect(context.resume).toHaveBeenCalledOnce());
    _handlers['play']();
    await vi.waitFor(() => expect(context.resume).toHaveBeenCalledTimes(2));

    setPlaybackYouTubePlaying();
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    context.state = 'running';
    dispose();
    finishGestureResume?.();
    await gestureResume;
    await Promise.resolve();
    await Promise.resolve();

    expect(rejoin).not.toHaveBeenCalled();
    expect(localYouTubeState).not.toHaveBeenCalled();
  });

  it('coalesces PLAY across a running statechange before the gesture Promise settles', async () => {
    const rejoin = vi.fn();
    const localYouTubeState = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    bus.on('youtube:set-local-paused', localYouTubeState);
    setState('setup.sessionStarted', true);
    setState('network.hostConn', { open: true } as never);
    setState('network.isOperator', false);
    setPlaybackFilePlaying();
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);

    let finishGestureResume: (() => void) | undefined;
    const gestureResume = new Promise<undefined>((resolve) => {
      finishGestureResume = () => resolve(undefined);
    });
    const context = new FakeInterruptedAudioContext();
    context.resume
      .mockRejectedValueOnce(new Error('autoplay blocked'))
      .mockImplementationOnce(() => gestureResume);
    const dispose = bindAudioContextInterruptionRecovery(context as unknown as AudioContext);

    context.dispatchState('suspended');
    await vi.waitFor(() => expect(context.resume).toHaveBeenCalledOnce());
    _handlers['play']();
    await vi.waitFor(() => expect(context.resume).toHaveBeenCalledTimes(2));

    setPlaybackYouTubePlaying();
    setState('playlist.currentQueueItemId', SECOND_QUEUE_ITEM_ID);
    context.dispatchState('running');
    _handlers['play']();
    expect(localYouTubeState).toHaveBeenCalledWith(false, 'media-session-play');

    finishGestureResume?.();
    await gestureResume;
    await Promise.resolve();
    expect(rejoin).not.toHaveBeenCalled();
    expect(localYouTubeState).toHaveBeenCalledTimes(1);
    dispose();
  });

  it('lets a successor context recover while the disposed predecessor resume is unresolved', async () => {
    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    setState('setup.sessionStarted', true);
    setState('network.hostConn', { open: true } as never);
    setState('network.isOperator', false);
    setPlaybackFilePlaying();
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);

    let finishOldGestureResume: (() => void) | undefined;
    const oldGestureResume = new Promise<undefined>((resolve) => {
      finishOldGestureResume = () => resolve(undefined);
    });
    const oldContext = new FakeInterruptedAudioContext();
    oldContext.resume
      .mockRejectedValueOnce(new Error('old autoplay blocked'))
      .mockImplementationOnce(() => oldGestureResume);
    const disposeOld = bindAudioContextInterruptionRecovery(oldContext as unknown as AudioContext);
    oldContext.dispatchState('suspended');
    await vi.waitFor(() => expect(oldContext.resume).toHaveBeenCalledOnce());
    _handlers['play']();
    await vi.waitFor(() => expect(oldContext.resume).toHaveBeenCalledTimes(2));

    disposeOld();
    const newContext = new FakeInterruptedAudioContext();
    newContext.resume
      .mockRejectedValueOnce(new Error('new autoplay blocked'))
      .mockImplementationOnce(async () => {
        newContext.state = 'running';
      });
    const disposeNew = bindAudioContextInterruptionRecovery(newContext as unknown as AudioContext);
    newContext.dispatchState('suspended');
    await vi.waitFor(() => expect(newContext.resume).toHaveBeenCalledOnce());
    _handlers['play']();

    await vi.waitFor(() => expect(newContext.resume).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(rejoin).toHaveBeenCalledWith({ reason: 'audio-context-recovered', mode: 'file' }),
    );
    expect(rejoinReasons(rejoin)).toEqual(['audio-context-recovered']);

    finishOldGestureResume?.();
    await oldGestureResume;
    await Promise.resolve();
    expect(rejoinReasons(rejoin)).toEqual(['audio-context-recovered']);
    disposeNew();
  });

  it('commits nothing when a PAUSE comes while a trusted PLAY checks the resumed clock', async () => {
    vi.useFakeTimers();
    const rejoin = vi.fn();
    const recoveryNeeded = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);
    bus.on('audio:output-recovery-needed', recoveryNeeded);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as never);
    setState('network.isOperator', false);
    setPlaybackFilePlaying();
    setState('playlist.currentQueueItemId', CURRENT_QUEUE_ITEM_ID);
    const context = new FakeInterruptedAudioContext();
    context.resume
      .mockRejectedValueOnce(new Error('autoplay blocked'))
      .mockImplementationOnce(async () => {
        context.state = 'running';
      });
    const dispose = bindAudioContextInterruptionRecovery(context as unknown as AudioContext);
    try {
      context.dispatchState('suspended');
      await vi.advanceTimersByTimeAsync(0);
      expect(context.resume).toHaveBeenCalledOnce();
      // The PLAY's resume lands at once; its clock check takes a 180 ms sample.
      _handlers['play']();
      await vi.advanceTimersByTimeAsync(50);
      expect(context.resume).toHaveBeenCalledTimes(2);
      // transport is mocked here, so the output still reads as playing and only
      // the PLAY's own flight ends: the healthy clock is never committed.
      _handlers['pause']();
      expect(isLocalFilePaused()).toBe(true);
      await vi.advanceTimersByTimeAsync(1_000);

      expect(rejoinReasons(rejoin)).toEqual([]);
      expect(recoveryRequests(recoveryNeeded)).toEqual([]);
      expect(context.resume).toHaveBeenCalledTimes(2);
      expect(context.suspend).not.toHaveBeenCalled();
    } finally {
      dispose();
      vi.useRealTimers();
    }
  });

  it('pause handler pauses a PRO room while this device goes back to what it plays', () => {
    setPlaybackFilePaused();
    reapplying.on = true;
    try {
      _handlers.pause!();
    } finally {
      reapplying.on = false;
    }
    expect(togglePlay).toHaveBeenCalledExactlyOnceWith({
      displayedPlaying: true,
      desiredPlaying: false,
    });
  });

  it.each(['youtube', 'file'] as const)(
    'pause handler silences only this device for a PRO listener who may not control the room (%s)',
    (mode) => {
      const localYouTube = vi.fn();
      bus.on('youtube:set-local-paused', localYouTube);
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: [],
      });
      setState('playback.mode', mode);
      setState('playback.activity', 'paused');
      reapplying.on = true;
      try {
        _handlers.pause!();
      } finally {
        reapplying.on = false;
      }
      expect(togglePlay).not.toHaveBeenCalled();
      expect(localYouTube.mock.calls).toEqual(mode === 'youtube' ? [[true]] : []);
      expect(isLocalFilePaused()).toBe(mode === 'file');
      expect(pause).toHaveBeenCalledTimes(mode === 'file' ? 1 : 0);
    },
  );

  it('pause handler calls togglePlay when playing', () => {
    setPlaybackFilePlaying();
    _handlers['pause']();
    expect(togglePlay).toHaveBeenCalled();
  });

  it('pause handler holds a coming start when nothing plays', () => {
    setPlaybackFilePaused();
    _handlers['pause']();
    expect(holdUpcomingFileStart).toHaveBeenCalledOnce();
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('pause handler pauses local file playback for non-operator guests', () => {
    setState('network.hostConn', { fake: true } as never);
    setState('network.appRole', 'guest');
    setState('network.isOperator', false);
    setPlaybackFilePlaying();
    _handlers['pause']();
    expect(pause).toHaveBeenCalledWith();
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('pause handler delegates to YouTube mode', () => {
    setPlaybackYouTubePlaying();
    _handlers['pause']();
    expect(togglePlay).toHaveBeenCalled();
  });

  it('YouTube handler toggles only the local player for non-operator guests', () => {
    const fn = vi.fn();
    bus.on('youtube:set-local-paused', fn);
    setState('network.hostConn', { fake: true } as never);
    setState('network.appRole', 'guest');
    setState('network.isOperator', false);
    setPlaybackYouTubePlaying();
    _handlers['pause']();
    expect(fn).toHaveBeenCalledWith(true);
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('keeps a non-operator YouTube PAUSE intent while rendezvous preparation is semantically paused', () => {
    const localState = vi.fn();
    bus.on('youtube:set-local-paused', localState);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as never);
    setState('network.isOperator', false);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'paused');

    _handlers['pause']();

    expect(localState).toHaveBeenCalledWith(true);
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('keeps coordinator-free PRO member media keys local and blocks room controls', () => {
    const localYouTubeToggle = vi.fn();
    const nextTrack = vi.fn();
    bus.on('youtube:set-local-paused', localYouTubeToggle);
    bus.on('playlist:next-track', nextTrack);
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

    _handlers['pause']();
    _handlers['nexttrack']();
    _handlers['seekforward']({ seekOffset: 30 });
    _handlers['stop']();

    expect(localYouTubeToggle).toHaveBeenCalledOnce();
    expect(localYouTubeToggle).toHaveBeenCalledWith(true);
    expect(togglePlay).not.toHaveBeenCalled();
    expect(nextTrack).not.toHaveBeenCalled();
    expect(skipTime).not.toHaveBeenCalled();
    expect(stopPlayback).not.toHaveBeenCalled();
  });

  it('allows a PRO controller with explicit playback authority to use room media keys', () => {
    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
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

    _handlers['pause']();
    _handlers['nexttrack']();

    expect(togglePlay).toHaveBeenCalledOnce();
    expect(nextTrack).toHaveBeenCalledOnce();
  });

  it('keeps explicit PRO controller PLAY as a room-wide action', () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'paused');

    _handlers['play']();

    expect(togglePlay).toHaveBeenCalledOnce();
  });

  it('pause handler does nothing when already paused', () => {
    setPlaybackFilePaused();
    _handlers['pause']();
    expect(togglePlay).not.toHaveBeenCalled();
  });

  it('previoustrack emits playlist:prev-track', () => {
    const fn = vi.fn();
    bus.on('playlist:prev-track', fn);
    _handlers['previoustrack']();
    expect(fn).toHaveBeenCalled();
  });

  it('nexttrack emits playlist:next-track', () => {
    const fn = vi.fn();
    bus.on('playlist:next-track', fn);
    _handlers['nexttrack']();
    expect(fn).toHaveBeenCalled();
  });

  it.each(['system-audio', 'system-audio-receiving'])(
    'ignores the skip keys while a share holds the player (%s)',
    (name) => {
      setState('player.currentTrackMeta', { type: 'file', name, systemAudioPlaceholder: true });
      setState('playback.mode', 'system-audio');
      setState('playback.activity', 'playing');
      const step = vi.fn();
      bus.on('playlist:prev-track', step);
      bus.on('playlist:next-track', step);

      _handlers['previoustrack']();
      _handlers['nexttrack']();

      expect(step).not.toHaveBeenCalled();
    },
  );

  it('pauses and plays a received share on this device only', () => {
    const roomCommands = vi.fn();
    bus.on('system-audio:force-stop', roomCommands);
    setState('network.appRole', 'guest');
    setState('player.currentTrackMeta', createSystemAudioTrackMeta('receiving'));
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');

    _handlers['pause']();
    expect(getState('systemAudio.isLocallyPaused')).toBe(true);
    expect(navigator.mediaSession.playbackState).toBe('paused');

    _handlers['play']();
    expect(getState('systemAudio.isLocallyPaused')).toBe(false);
    expect(navigator.mediaSession.playbackState).toBe('playing');
    expect(togglePlay).not.toHaveBeenCalled();
    expect(roomCommands).not.toHaveBeenCalled();
  });

  it('does not silence the share that this device sends', () => {
    setState('network.appRole', 'host');
    setState('player.currentTrackMeta', createSystemAudioTrackMeta('sharing'));
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');

    _handlers['pause']();

    expect(getState('systemAudio.isLocallyPaused')).toBe(false);
    expect(navigator.mediaSession.playbackState).toBe('playing');
  });

  it('seekbackward calls skipTime with negative offset', () => {
    _handlers['seekbackward']({ seekOffset: 15 });
    expect(skipTime).toHaveBeenCalledWith(-15);
  });

  it('seekforward calls skipTime with positive offset', () => {
    _handlers['seekforward']({ seekOffset: 30 });
    expect(skipTime).toHaveBeenCalledWith(30);
  });

  it('seekbackward defaults to -10 when no seekOffset', () => {
    _handlers['seekbackward']({});
    expect(skipTime).toHaveBeenCalledWith(-10);
  });

  it('seekforward defaults to 10 when no seekOffset', () => {
    _handlers['seekforward']({});
    expect(skipTime).toHaveBeenCalledWith(10);
  });

  it('stop handler calls stopPlayback', () => {
    _handlers['stop']();
    expect(stopPlayback).toHaveBeenCalled();
  });

  it('responds to state:player.currentTrackMeta change', () => {
    const item = { name: 'Bus Track', type: 'file' as const };
    setState('player.currentTrackMeta', item);
    expect(navigator.mediaSession.metadata).not.toBeNull();
    expect(navigator.mediaSession.metadata!.title).toBe('Bus Track');
  });

  it('syncs OS playback state from playback activity', () => {
    setPlaybackFilePlaying();
    expect(navigator.mediaSession.playbackState).toBe('playing');

    setPlaybackFilePaused();
    expect(navigator.mediaSession.playbackState).toBe('paused');

    setPlaybackIdle();
    expect(navigator.mediaSession.playbackState).toBe('none');
  });

  it("maps pending activity to 'paused' to keep iOS AudioContext alive", () => {
    // 'pending' covers transient windows (file preload/decode, system-audio
    // placeholder receive) where the guest expects playback to resume.
    // Mapping pending to 'none' would let iOS suspend AudioContext while the
    // screen is locked mid-preload, killing audio when playback actually
    // starts. The hint must stay 'paused' (not 'none') for that window.
    setState('playback.mode', 'file');
    setState('playback.activity', 'pending');
    expect(navigator.mediaSession.playbackState).toBe('paused');
  });

  // External sink contract: mode × activity matrix.
  //
  // Each row pins the expected OS playback hint for one (mode, activity)
  // combination. The mapping is deliberate per row: an automated migration
  // that introduces a new value or changes a row's output must update the
  // table here, not silently drift through a default branch. The mediaSession
  // In particular, pending work must retain the paused OS hint so iOS can keep
  // the AudioContext available through preload.
  describe('mediaSession.playbackState (mode × activity matrix)', () => {
    type Row = {
      mode: 'file' | 'youtube' | 'system-audio' | null;
      activity: 'idle' | 'paused' | 'playing' | 'pending';
      expected: 'none' | 'paused' | 'playing';
    };

    const MATRIX: Row[] = [
      // mode = null
      { mode: null, activity: 'idle', expected: 'none' },
      { mode: null, activity: 'paused', expected: 'paused' },
      { mode: null, activity: 'playing', expected: 'playing' },
      { mode: null, activity: 'pending', expected: 'paused' },
      // mode = 'file'
      { mode: 'file', activity: 'idle', expected: 'none' },
      { mode: 'file', activity: 'paused', expected: 'paused' },
      { mode: 'file', activity: 'playing', expected: 'playing' },
      { mode: 'file', activity: 'pending', expected: 'paused' },
      // mode = 'youtube' (pending coerced away by deriveModeActivity in
      // production, but the sink itself must still produce a sensible value)
      { mode: 'youtube', activity: 'idle', expected: 'none' },
      { mode: 'youtube', activity: 'paused', expected: 'paused' },
      { mode: 'youtube', activity: 'playing', expected: 'playing' },
      { mode: 'youtube', activity: 'pending', expected: 'paused' },
      // mode = 'system-audio'
      { mode: 'system-audio', activity: 'idle', expected: 'none' },
      { mode: 'system-audio', activity: 'paused', expected: 'paused' },
      { mode: 'system-audio', activity: 'playing', expected: 'playing' },
      { mode: 'system-audio', activity: 'pending', expected: 'paused' },
    ];

    for (const { mode, activity, expected } of MATRIX) {
      it(`(${mode ?? 'null'}, ${activity}) -> '${expected}'`, () => {
        setState('playback.mode', mode);
        setState('playback.activity', activity);
        expect(navigator.mediaSession.playbackState).toBe(expected);
      });
    }
  });
});
