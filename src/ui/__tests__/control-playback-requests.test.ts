/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import {
  setPlaybackFilePaused,
  setPlaybackFilePlaying,
  setPlaybackIdle,
  setPlaybackYouTubePlaying,
} from '../../player/ownership.ts';
import { setCurrentAudioBuffer } from '../../player/_state.ts';
import { initPlaylist } from '../../player/playlist.ts';
import { MAX_QUEUE_ITEMS } from '../../player/queue-model.ts';
import { claimTrackLoadFailureNotice } from '../../player/track-load-notice.ts';
import { stopAllMedia } from '../../player/transport.ts';
import {
  registerProPlaybackCommandHandler,
  resetProPlaybackAuthorityHooks,
  type ProPlaybackUserIntent,
} from '../../pro-room/playback-authority-hooks.ts';
import type { DataConnection, PlaylistItem } from '../../types/index.ts';
import { makeFakeYtPlayer } from '../../youtube/__tests__/__helpers__/fake-yt-player.ts';
import { setYouTubePlayer, type YouTubePlayerInstance } from '../../youtube/_state.ts';
import { instrumentYouTubeStableControls } from '../../youtube/native-control-origin.ts';
import { initYouTube, stopYouTubeMode } from '../../youtube/player.ts';
import { runBrowserCommand } from '../control-runtime.ts';
import { initPlayerControls } from '../player-controls.ts';

const audio = vi.hoisted(() => ({
  resume: vi.fn<() => Promise<void>>(async () => undefined),
  start: vi.fn(),
}));
/** A host that answers nothing: what a guest would send is held, by message type. */
const silentHost = vi.hoisted(() => ({ on: false, held: [] as string[] }));
vi.mock('../../network/host-presence.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../network/host-presence.ts')>()),
  refuseHostCommand: (conn: unknown, message: { type: string }) => {
    if (!conn || !silentHost.on) return false;
    silentHost.held.push(message.type);
    return true;
  },
}));
vi.mock('../../audio/context.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/context.ts')>()),
  ensureRunning: audio.resume,
  getCurrentTime: () => 100,
  getAudioContext: () => ({
    state: 'running',
    currentTime: 100,
    createBufferSource: () => ({
      buffer: null,
      onended: null,
      connect() {},
      disconnect() {},
      start: audio.start,
      stop() {},
    }),
  }),
}));
vi.mock('../../audio/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/engine.ts')>()),
  initAudio: vi.fn(async () => undefined),
  getFilePlaybackDestination: () => null,
}));

const FILE = '22000000-0000-4000-8000-000000000001';
const VIDEO = '22000000-0000-4000-8000-000000000002';
const items: PlaylistItem[] = [
  { queueItemId: FILE, type: 'file', name: 'one.wav', videoId: null, playlistId: null },
  { queueItemId: VIDEO, type: 'youtube', name: 'two', videoId: 'VIDEO_ID_01', playlistId: null },
];
const run = (command: string, params = {}) => runBrowserCommand(command, params);
const notReady = { ok: false, error: { code: 'NOT_READY' } };
const accepted = { ok: true, data: { status: 'accepted' } };
const unchanged = { ok: true, data: { status: 'unchanged' } };

function operatorGuest() {
  const send = vi.fn();
  const conn = {
    open: true,
    peer: 'host',
    send,
    close: vi.fn(),
    on: vi.fn(),
  } satisfies DataConnection;
  setState('network.appRole', 'guest');
  setState('network.hostConn', conn);
  setState('network.isOperator', true);
  setState('network.standardRoomCapabilities', [
    'playback.control',
    'queue.mutate',
    'media.add',
    'asset.upload',
  ]);
  return { send, sentTypes: () => send.mock.calls.map(([message]) => message.type) };
}

function proRoom() {
  const intents: ProPlaybackUserIntent[] = [];
  setState('network.appRole', 'idle');
  setState('room.context', {
    kind: 'pro',
    roomId: '000001',
    role: 'member',
    coordinatorId: 'coordinator-1',
    epoch: 1,
    snapshotRevision: 1,
    capabilities: ['playback.control', 'queue.mutate'],
  });
  let finish!: () => void;
  const answer = new Promise<void>((resolve) => {
    finish = resolve;
  });
  registerProPlaybackCommandHandler((intent) => {
    intents.push(intent);
    return answer;
  });
  return { intents, finish };
}

async function flush() {
  for (let n = 0; n < 25; n++) await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
  clearAllManagedTimers();
  resetState();
  silentHost.on = false;
  silentHost.held = [];
  bus.clear();
  vi.clearAllMocks();
  document.body.replaceChildren();
  initPlaylist();
  initPlayerControls();
  setState('setup.sessionStarted', true);
  setState('network.appRole', 'host');
  setState('network.sessionCode', '123456');
  setState('playlist.items', items);
  setState('playlist.currentQueueItemId', FILE);
  setPlaybackFilePaused();
});

afterEach(() => {
  stopAllMedia({ cancelInFlight: true, clearBuffer: true });
  resetProPlaybackAuthorityHooks();
  clearAllManagedTimers();
  bus.clear();
  vi.useRealTimers();
});

describe('a Play or Pause that follows one still on its way', () => {
  it('ends a host start that is still being prepared', async () => {
    let resume!: () => void;
    audio.resume.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resume = resolve;
      }),
    );
    const blob = new Blob(['wave']);
    setState('files.current', {
      queueItemId: FILE,
      name: 'one.wav',
      indexHint: 0,
      sessionId: 1,
      size: blob.size,
      mime: 'audio/wav',
      blob,
    });
    setCurrentAudioBuffer({ duration: 120, sampleRate: 48_000, length: 5_760_000 } as AudioBuffer);

    expect(await run('playback.play')).toMatchObject(accepted);
    expect(await run('playback.pause')).toMatchObject(accepted);
    expect(await run('playback.pause')).toMatchObject(unchanged);
    resume();
    await flush();

    expect(audio.start).not.toHaveBeenCalled();
    expect(getState('playback.activity')).toBe('paused');
  });

  it('plays a host video again that has not reported its Pause', async () => {
    initYouTube();
    const video = makeFakeYtPlayer({ __state: 1, __currentTime: 30, __videoId: 'VIDEO_ID_01' });
    const commands: string[] = [];
    // The iframe reads as playing until it reports the pause.
    video.pauseVideo = () => void commands.push('pause');
    video.playVideo = () => void commands.push('play');
    const player = video as unknown as YouTubePlayerInstance;
    setYouTubePlayer(player);
    instrumentYouTubeStableControls(player);
    setState('playlist.currentQueueItemId', VIDEO);
    setPlaybackYouTubePlaying();
    bus.emit('ui:update-play-state', true);

    expect(await run('playback.play')).toMatchObject(unchanged);
    expect(await run('playback.pause')).toMatchObject(accepted);
    expect(await run('playback.pause')).toMatchObject(unchanged);
    expect(await run('playback.play')).toMatchObject(accepted);
    expect(await run('playback.play')).toMatchObject(unchanged);
    expect(commands).toEqual(['pause', 'play']);
    stopYouTubeMode({ silent: true });
    setYouTubePlayer(null);
  });

  it('sends an administrator’s Pause behind the Play the host has not answered', async () => {
    const { sentTypes } = operatorGuest();
    expect(await run('playback.pause')).toMatchObject(unchanged);
    expect(await run('playback.play')).toMatchObject(accepted);
    expect(await run('playback.pause')).toMatchObject(accepted);
    expect(await run('playback.pause')).toMatchObject(unchanged);
    expect(sentTypes()).toEqual([MSG.REQUEST_PLAY, MSG.REQUEST_PAUSE]);
  });

  it('sends an administrator’s Play behind the Pause the host has not answered', async () => {
    const { sentTypes } = operatorGuest();
    setPlaybackFilePlaying();
    expect(await run('playback.play')).toMatchObject(unchanged);
    expect(await run('playback.pause')).toMatchObject(accepted);
    expect(await run('playback.play')).toMatchObject(accepted);
    expect(sentTypes()).toEqual([MSG.REQUEST_PAUSE, MSG.REQUEST_PLAY]);
  });

  it('counts a press of the button as a request too', async () => {
    const { sentTypes } = operatorGuest();
    bus.emit('player:toggle-play', false);
    expect(await run('playback.pause')).toMatchObject(accepted);
    expect(sentTypes()).toEqual([MSG.REQUEST_PLAY, MSG.REQUEST_PAUSE]);
  });

  it('lets a video this device cannot play be told again after a Play, not after a Pause', () => {
    operatorGuest();
    initYouTube();
    setState('playlist.currentQueueItemId', VIDEO);
    expect(claimTrackLoadFailureNotice(VIDEO)).toBe(true);
    bus.emit('youtube:toggle-play', false);
    expect(claimTrackLoadFailureNotice(VIDEO)).toBe(false);
    bus.emit('youtube:toggle-play', true);
    expect(claimTrackLoadFailureNotice(VIDEO)).toBe(true);
  });

  it('pauses a requested video by its own message', async () => {
    const { sentTypes } = operatorGuest();
    setState('playlist.currentQueueItemId', VIDEO);
    setPlaybackIdle();
    expect(await run('playback.play')).toMatchObject(accepted);
    expect(await run('playback.pause')).toMatchObject(accepted);
    expect(sentTypes()).toEqual([MSG.REQUEST_YOUTUBE_PLAY, MSG.REQUEST_YOUTUBE_PAUSE]);
  });

  it('cannot pause a first track that only the host can name', async () => {
    const { sentTypes } = operatorGuest();
    setState('playlist.currentQueueItemId', null);
    setPlaybackIdle();
    expect(await run('playback.play')).toMatchObject(accepted);
    expect(await run('playback.pause')).toMatchObject(notReady);
    expect(sentTypes()).toEqual([MSG.REQUEST_TRACK_CHANGE]);
  });

  it('goes by the room again once the host answered, or never did', async () => {
    const { send } = operatorGuest();
    await run('playback.play');
    setPlaybackFilePlaying();
    setPlaybackFilePaused();
    expect(await run('playback.pause')).toMatchObject(unchanged);

    await run('playback.play');
    vi.advanceTimersByTime(15_000);
    expect(await run('playback.pause')).toMatchObject(unchanged);
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('a command that this device does not pass on', () => {
  it('is not ready while the host answers nothing, and nothing changes here', async () => {
    const { send } = operatorGuest();
    silentHost.on = true;
    setPlaybackFilePlaying();

    for (const [command, params] of [
      ['playback.pause', {}],
      ['playback.next', {}],
      ['playback.previous', {}],
      ['playback.seek', { positionSeconds: 3 }],
      ['playback.playItem', { queueItemId: VIDEO }],
      ['queue.setMode', { repeatMode: 'all', shuffleEnabled: true }],
      ['queue.remove', { queueItemId: VIDEO }],
      ['queue.add', { videoId: 'VIDEO_ID_02' }],
      ['queue.addFiles', { files: [new File(['a'], 'a.wav', { type: 'audio/wav' })] }],
    ] as const)
      expect(await run(command, params), command).toMatchObject(notReady);

    expect(send).not.toHaveBeenCalled();
    // Each is held once, so the person is told once.
    expect(silentHost.held).toHaveLength(9);
    expect(getState('playlist.repeatMode')).toBe(0);
    // A mode that is already set needs no host.
    expect(await run('queue.setMode', { repeatMode: 'off', shuffleEnabled: false })).toMatchObject(
      accepted,
    );
  });

  it('is not ready while the playlist is full', async () => {
    const full = Array.from({ length: MAX_QUEUE_ITEMS }, (_, index) => ({
      ...items[0]!,
      queueItemId: `33000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    }));
    setState('playlist.items', full);
    const files = [new File(['a'], 'a.wav', { type: 'audio/wav' })];
    const selected = vi.fn();
    bus.on('app:files-selected', selected);
    expect(await run('queue.addFiles', { files })).toMatchObject(notReady);
    expect(await run('queue.add', { videoId: 'VIDEO_ID_02' })).toMatchObject(notReady);
    expect(getState('playlist.items')).toHaveLength(full.length);
    // The app still gets both, so that it says why nothing was added.
    expect(selected).toHaveBeenCalledOnce();
  });

  it('is invalid when none of the files is audio', async () => {
    const files = [new File(['a'], 'cover.png', { type: 'image/png' })];
    expect(await run('queue.addFiles', { files })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_REQUEST' },
    });
  });
});

describe('audio files that a browser calls a video', () => {
  // A segment of unknown length with one audio track.
  const bytes = new Uint8Array([
    ...[0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x82, 0x81, 0x77],
    ...[0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
    ...[0x16, 0x54, 0xae, 0x6b, 0x88, 0xae, 0x86, 0xd7, 0x81, 0x01, 0x83, 0x81, 0x02],
  ]);
  const webm = new File([bytes], 'song.webm', { type: 'video/webm' });
  const ogg = new File(['a'], 'song.ogg', { type: 'video/ogg' });

  it.each([
    ['song.webm', webm],
    ['song.ogg', ogg],
  ])('are accepted, as the playlist adds them (%s)', async (name, file) => {
    expect(await run('queue.addFiles', { files: [file] })).toMatchObject(accepted);
    expect(getState('playlist.items').map((item) => item.name)).toEqual(['one.wav', 'two', name]);
  });

  it('are added as far as the playlist has room', async () => {
    const almostFull = Array.from({ length: MAX_QUEUE_ITEMS - 1 }, (_, index) => ({
      ...items[0]!,
      queueItemId: `33000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    }));
    setState('playlist.items', almostFull);
    const files = [new File(['a'], 'a.wav', { type: 'audio/wav' }), webm];
    expect(await run('queue.addFiles', { files })).toMatchObject(accepted);
    expect(getState('playlist.items')).toHaveLength(MAX_QUEUE_ITEMS);
    expect(getState('playlist.items').at(-1)?.name).toBe('a.wav');
    expect(await run('queue.addFiles', { files: [webm] })).toMatchObject(notReady);
  });
});

describe('Play and Pause in a PRO room', () => {
  it('brings a silent device back in without pausing the room', async () => {
    const { intents } = proRoom();
    setState('playlist.currentQueueItemId', VIDEO);
    setPlaybackYouTubePlaying();
    // The room plays, but the video on this device is blocked.
    bus.emit('ui:update-play-state', false);
    expect(await run('playback.play')).toMatchObject(accepted);
    expect(intents.map(({ kind }) => kind)).toEqual(['play']);
  });

  it('leaves a device that already plays alone, and pauses the room for Pause', async () => {
    const { intents } = proRoom();
    setPlaybackFilePlaying();
    expect(await run('playback.play')).toMatchObject(unchanged);
    expect(await run('playback.pause')).toMatchObject(accepted);
    expect(intents.map(({ kind }) => kind)).toEqual(['pause']);
  });

  it('pauses the room while this device goes back to what it plays', async () => {
    const { intents } = proRoom();
    setPlaybackFilePlaying();
    bus.emit('pro-playback:transition-loading', true, true);
    setPlaybackFilePaused();
    expect(await run('playback.play')).toMatchObject(unchanged);
    expect(await run('playback.pause')).toMatchObject(accepted);
    expect(intents.map(({ kind }) => kind)).toEqual(['pause']);
  });

  it.each(['playing', 'paused'])('keeps a chosen track from starting (%s room)', async (state) => {
    const { intents } = proRoom();
    if (state === 'playing') setPlaybackFilePlaying();
    expect(await run('playback.playItem', { queueItemId: VIDEO })).toMatchObject(accepted);
    expect(await run('playback.pause')).toMatchObject(accepted);
    expect(intents.map(({ kind }) => kind)).toEqual(['select', 'pause']);
  });

  it('waits for a chosen track before Play', async () => {
    const { intents, finish } = proRoom();
    expect(await run('playback.playItem', { queueItemId: VIDEO })).toMatchObject(accepted);
    expect(intents.map(({ kind }) => kind)).toEqual(['select']);
    expect(await run('playback.play')).toMatchObject(notReady);
    expect(await run('playback.playItem', { queueItemId: FILE })).toMatchObject(accepted);
    // Next steps on from the chosen track, so the room does get it.
    expect(await run('playback.next')).toMatchObject(accepted);
    expect(intents.map(({ kind }) => kind)).toEqual(['select', 'select', 'next']);
    finish();
    await flush();
    expect(await run('playback.get')).toMatchObject({ data: { controlReady: true } });
  });
});

it('passes on the video of an address, and never its list', async () => {
  const queued = vi.fn();
  bus.on('youtube:queue-video', queued);
  await run('queue.add', { url: 'https://www.youtube.com/live/VIDEO_ID_02?list=PL_test' });
  await run('queue.add', { url: 'https://www.youtube.com/watch?v=VIDEO_ID_02&list=PL_test' });
  await run('queue.add', { videoId: 'VIDEO_ID_02' });
  expect(queued.mock.calls).toEqual([['VIDEO_ID_02'], ['VIDEO_ID_02'], ['VIDEO_ID_02']]);
});
