/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, setState, resetState } from '../../core/state.ts';
import { clearAllManagedTimers, getManagedTimer } from '../../core/timers.ts';
import { initPlaylist, playTrack, setRepeatMode } from '../../player/playlist.ts';
import { initPlayback } from '../../player/playback.ts';
import { initMediaSession } from '../../player/media-session.ts';
import {
  clearFailedTracks,
  getTrackKeyFromItem,
  markTrackFailed,
  setCurrentAudioBuffer,
} from '../../player/_state.ts';
import { isEndedAdvanceWaiting } from '../../player/ended-advance.ts';
import {
  getTrackPosition,
  handleEnded,
  isFilePlayStarting,
  seekTo,
  skipTime,
  stopAllMedia,
} from '../../player/transport.ts';
import { LOCAL_FILE_START_LEAD_MS } from '../../player/file-play-timing.ts';
import {
  registerProPlaybackCommandHandler,
  resetProPlaybackAuthorityHooks,
} from '../../pro-room/playback-authority-hooks.ts';
import { requestControlledPlayback } from '../../ui/player-controls.ts';
import { resetAllStoredFiles } from '../../storage/storage.ts';
import { MSG } from '../../core/constants.ts';
import { handleData } from '../../network/protocol.ts';
import type { ConnectedPeer, DataConnection, PlaylistItem } from '../../types/index.ts';

const native = vi.hoisted(() => ({
  decode: vi.fn(),
  starts: vi.fn(),
  resume: vi.fn(async () => {}),
  clock: 100,
}));
vi.mock('../../audio/engine.ts', () => ({
  initAudio: async () => {},
  getFilePlaybackDestination: () => null,
}));
vi.mock('../../audio/context.ts', () => ({
  getCurrentTime: () => native.clock,
  ensureRunning: native.resume,
  getAudioContext: () => ({
    state: 'running',
    sampleRate: 48000,
    currentTime: native.clock,
    decodeAudioData: native.decode,
    createBufferSource: () => ({
      buffer: null,
      onended: null,
      connect() {},
      disconnect() {},
      stop() {},
      start: native.starts,
    }),
  }),
}));
const handlers: Record<string, MediaSessionActionHandler> = {};
const setPositionState = vi.fn();
Object.defineProperty(navigator, 'mediaSession', {
  configurable: true,
  value: {
    metadata: null,
    playbackState: 'none',
    setPositionState,
    setActionHandler(action: string, handler: MediaSessionActionHandler | null) {
      if (handler) handlers[action] = handler;
      else delete handlers[action];
    },
  },
});
globalThis.MediaMetadata = class {
  constructor(init: unknown) {
    Object.assign(this, init);
  }
} as typeof MediaMetadata;
const A = '91300000-0000-4000-8000-000000000001';
const B = '91300000-0000-4000-8000-000000000002';
const C = '91300000-0000-4000-8000-000000000003';
function item(qid: string): PlaylistItem {
  const file = new File(['synthetic encoded boundary'], `${qid}.mp3`, { type: 'audio/mpeg' });
  return { queueItemId: qid, name: file.name, type: 'file', file, videoId: null, playlistId: null };
}
function buffer(duration = 60): AudioBuffer {
  return {
    duration,
    sampleRate: 48000,
    length: duration * 48000,
    numberOfChannels: 2,
  } as AudioBuffer;
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  native.decode.mockReset();
  native.resume.mockReset().mockResolvedValue(undefined);
  native.clock = 100;
  clearAllManagedTimers();
  resetState();
  bus.clear();
  resetAllStoredFiles();
  setCurrentAudioBuffer(null);
  clearFailedTracks();
  setState('network.appRole', 'host');
  setState('network.sessionCode', '123456');
  setState('setup.sessionStarted', true);
  setState('player.isFirstTrackLoad', false);
  setState('room.context', {
    kind: 'standard',
    roomId: '123456',
    role: 'coordinator',
    coordinatorId: 'host',
    epoch: 1,
    snapshotRevision: 1,
    capabilities: ['playback.control', 'queue.mutate'],
  });
  setState('playlist.items', [item(A), item(B), item(C)]);
  setState('playlist.revision', 3);
  initPlayback();
  initPlaylist();
  initMediaSession();
});
afterEach(async () => {
  stopAllMedia({ cancelInFlight: true, clearBuffer: true });
  resetAllStoredFiles();
  clearAllManagedTimers();
  bus.clear();
  vi.useRealTimers();
});

function action(name: string) {
  expect(handlers[name]).toBeTypeOf('function');
  handlers[name]({ action: name as MediaSessionAction });
}
async function naturalEnd(repeatMode: 0 | 2, track = A) {
  native.decode.mockResolvedValue(buffer());
  await playTrack(track);
  await vi.advanceTimersByTimeAsync(1);
  setRepeatMode(repeatMode, false);
  native.starts.mockClear();
  native.clock = 161;
  // Standard host completion owns the canonical wall/monotonic timer, not a
  // synthetic jump of AudioContext.currentTime. Let that actual timer call
  // handleEnded, which synchronously invokes the real playlist listener.
  // With another device in the room the shared start waits for its lead first.
  const startLeadMs = getState('network.connectedPeers').length > 0 ? LOCAL_FILE_START_LEAD_MS : 0;
  await vi.advanceTimersByTimeAsync(60_010 + startLeadMs);
  // The ended file stays on the player while another start waits.
  const followed = repeatMode === 2 || track !== C;
  expect(getState('playback.mode')).toBe(followed ? 'file' : null);
  expect(getState('playback.activity')).toBe(followed ? 'paused' : 'idle');
  expect(getTrackPosition()).toBe(0);
  expect(
    getManagedTimer(repeatMode === 2 ? 'ended-advance-retry' : 'ended-advance-next'),
  ).not.toBeNull();
}
it.each([0, 2] as const)(
  'control: natural end performs intended delayed transition for repeat %s',
  async (mode) => {
    await naturalEnd(mode);
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(mode === 2 ? A : B);
    expect(native.starts).toHaveBeenCalledOnce();
  },
);
it.each([0, 2] as const)(
  'registered native STOP cancels the pending natural-end transition for repeat %s',
  async (mode) => {
    await naturalEnd(mode);
    await vi.advanceTimersByTimeAsync(100);
    action('stop');
    await vi.advanceTimersByTimeAsync(600);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(getState('playback.activity')).toBe('paused');
    expect(native.starts).not.toHaveBeenCalled();
  },
);
it('control: registered native STOP before natural end suppresses any subsequent transition', async () => {
  native.decode.mockResolvedValue(buffer());
  await playTrack(A);
  await vi.advanceTimersByTimeAsync(1);
  native.starts.mockClear();
  action('stop');
  native.clock = 161;
  expect(handleEnded()).toBe(false);
  await vi.advanceTimersByTimeAsync(700);
  expect(getState('playlist.currentQueueItemId')).toBe(A);
  expect(native.starts).not.toHaveBeenCalled();
});

it.each(['plays', 'waits for its first Play'] as const)(
  'registered native STOP leaves a file that %s ready at its start',
  async (state) => {
    native.decode.mockResolvedValue(buffer());
    await playTrack(A, undefined, { startPaused: state !== 'plays' });
    await vi.advanceTimersByTimeAsync(1);
    expect(getState('playback.activity')).toBe(state === 'plays' ? 'playing' : 'pending');
    if (state === 'plays') await vi.advanceTimersByTimeAsync(20_000);
    native.starts.mockClear();

    action('stop');

    expect(getState('playback.mode')).toBe('file');
    expect(getState('playback.activity')).toBe('paused');
    expect(getTrackPosition()).toBe(0);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(native.starts).not.toHaveBeenCalled();

    action('play');
    await vi.advanceTimersByTimeAsync(1);
    expect(getState('playback.activity')).toBe('playing');
    expect(native.starts).toHaveBeenCalledOnce();
    expect(native.decode).toHaveBeenCalledOnce();
  },
);
it.each(['playing', 'paused'] as const)(
  'registered native STOP of a %s file is announced once',
  async (state) => {
    const { conn, sent } = joinAdministrator();
    native.decode.mockResolvedValue(buffer());
    await playTrack(A);
    await vi.advanceTimersByTimeAsync(LOCAL_FILE_START_LEAD_MS + 1);
    if (state === 'paused') action('pause');
    expect(getState('playback.activity')).toBe(state);
    vi.mocked(conn.send).mockClear();
    const reset = vi.fn();
    bus.on('ui:seek-reset', reset);

    action('stop');

    expect(sent()).toEqual([{ type: MSG.PAUSE, time: 0, queueItemId: A, reason: 'stop' }]);
    expect(reset).toHaveBeenCalledOnce();
  },
);
it('resets the seek bar once at the natural end', async () => {
  native.decode.mockResolvedValue(buffer());
  await playTrack(A);
  await vi.advanceTimersByTimeAsync(1);
  native.clock = 161;
  const reset = vi.fn();
  bus.on('ui:seek-reset', reset);
  await vi.advanceTimersByTimeAsync(60_010);
  expect(getState('playback.activity')).toBe('paused');
  expect(reset).toHaveBeenCalledOnce();
});
it('registered native STOP shows no ready file while the next one is being prepared', async () => {
  native.decode.mockResolvedValue(buffer());
  await playTrack(A);
  await vi.advanceTimersByTimeAsync(1);
  native.decode.mockReturnValue(new Promise(() => {}));
  playTrack(B).catch(() => {});
  await vi.advanceTimersByTimeAsync(1);

  action('stop');

  expect(getState('playlist.currentQueueItemId')).toBe(B);
  expect(getState('playback.activity')).toBe('idle');
});

it.each([0, 2] as const)(
  'registered native PAUSE cancels the pending natural-end transition for repeat %s',
  async (mode) => {
    await naturalEnd(mode);
    await vi.advanceTimersByTimeAsync(100);
    action('pause');
    await vi.advanceTimersByTimeAsync(600);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(native.starts).not.toHaveBeenCalled();
    action('play');
    await vi.advanceTimersByTimeAsync(1);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(native.starts).toHaveBeenCalledOnce();
  },
);
it('registered native PLAY goes to the next track while it waits', async () => {
  await naturalEnd(0);
  action('play');
  await vi.advanceTimersByTimeAsync(100);
  expect(getState('playlist.currentQueueItemId')).toBe(B);
  await vi.advanceTimersByTimeAsync(700);
  expect(getState('playlist.currentQueueItemId')).toBe(B);
  expect(native.starts).toHaveBeenCalledOnce();
});
it('a pause command holds the next track once and then finds nothing to change', async () => {
  await naturalEnd(0);
  expect(requestControlledPlayback(false)).toBe('pending');
  expect(requestControlledPlayback(false)).toBe('unchanged');
  await vi.advanceTimersByTimeAsync(700);
  expect(getState('playlist.currentQueueItemId')).toBe(A);
  expect(native.starts).not.toHaveBeenCalled();
});

describe('a pause while a start from the gap or after Stop is being prepared', () => {
  const starts: [string, 0 | 2, () => void][] = [
    ['the repeat-one replay', 2, () => {}],
    ['a new position', 0, () => seekTo(20)],
    ['Previous', 0, () => action('previoustrack')],
    [
      'Play after Stop',
      0,
      () => {
        action('stop');
        action('play');
      },
    ],
  ];
  const pauses: [string, () => void][] = [
    ['registered native PAUSE', () => action('pause')],
    [
      'a pause command',
      () => {
        expect(requestControlledPlayback(false)).toBe('pending');
        expect(requestControlledPlayback(false)).toBe('unchanged');
      },
    ],
  ];
  it.each(
    starts.flatMap(([start, mode, begin]) =>
      pauses.map(([command, pause]) => [command, start, mode, begin, pause] as const),
    ),
  )('%s cancels %s', async (_command, _start, mode, begin, pause) => {
    await naturalEnd(mode);
    native.resume.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 300)));
    begin();
    await vi.advanceTimersByTimeAsync(mode === 2 ? 400 : 100);
    expect(isFilePlayStarting()).toBe(true);
    pause();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(getState('playback.activity')).not.toBe('playing');
    expect(native.starts).not.toHaveBeenCalled();
    action('play');
    await vi.advanceTimersByTimeAsync(400);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(native.starts).toHaveBeenCalledOnce();
  });
});

function joinAdministrator() {
  const send = vi.fn();
  const conn = { peer: 'admin-1', open: true, send, close() {}, on() {} } as DataConnection;
  const peer: ConnectedPeer = {
    id: conn.peer,
    slot: 1,
    label: 'Admin',
    conn,
    isOp: true,
    roomCapabilities: ['playback.control', 'queue.mutate'],
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: true,
    joinOrder: 1,
    connectionType: 'local',
    lastHeartbeat: 0,
  };
  setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
  setState('network.connectedPeers', [peer]);
  return {
    conn,
    sent: () => send.mock.calls.map(([message]) => message as Record<string, unknown>),
    request: (message: { type: string; [key: string]: unknown }) =>
      handleData({ queueItemId: A, ...message }, conn),
  };
}

describe('a command in the gap after a natural end', () => {
  it.each([0, 2] as const)(
    'plays on from the position the host moves to for repeat %s',
    async (mode) => {
      await naturalEnd(mode);
      seekTo(20);
      await vi.advanceTimersByTimeAsync(700);
      expect(getState('playlist.currentQueueItemId')).toBe(A);
      expect(getState('playback.activity')).toBe('playing');
      expect(getTrackPosition()).toBeGreaterThanOrEqual(20);
      expect(getTrackPosition()).toBeLessThan(22);
      expect(native.starts).toHaveBeenCalledOnce();
    },
  );

  it.each([0, 2] as const)(
    'plays on for the room from the position an administrator moves to for repeat %s',
    async (mode) => {
      const administrator = joinAdministrator();
      await naturalEnd(mode);
      await administrator.request({ type: MSG.REQUEST_SEEK, time: 20 });
      await vi.advanceTimersByTimeAsync(700);
      expect(getState('playlist.currentQueueItemId')).toBe(A);
      expect(getState('playback.activity')).toBe('playing');
      expect(native.starts).toHaveBeenCalledOnce();
      expect(administrator.sent().at(-1)).toMatchObject({
        type: MSG.PLAY,
        time: 20,
        queueItemId: A,
      });
    },
  );

  it("stays silent after an administrator's Stop, a pause and a move to the start", async () => {
    const administrator = joinAdministrator();
    await naturalEnd(0);
    await administrator.request({ type: MSG.REQUEST_PAUSE });
    await administrator.request({ type: MSG.REQUEST_SEEK, time: 0 });
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(getState('playback.activity')).not.toBe('playing');
    expect(native.starts).not.toHaveBeenCalled();
  });

  it("goes to the next track at once on an administrator's Play", async () => {
    const administrator = joinAdministrator();
    await naturalEnd(0);
    await administrator.request({ type: MSG.REQUEST_PLAY, time: 0 });
    await vi.advanceTimersByTimeAsync(100);
    expect(getState('playlist.currentQueueItemId')).toBe(B);
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(B);
    expect(native.starts).toHaveBeenCalledOnce();
  });

  it("skips no track when an administrator's Play arrives twice", async () => {
    const administrator = joinAdministrator();
    await naturalEnd(0);
    await Promise.all([
      administrator.request({ type: MSG.REQUEST_PLAY, time: 0 }),
      administrator.request({ type: MSG.REQUEST_PLAY, time: 0 }),
    ]);
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(B);
  });

  it("repeats the track once on an administrator's Play under repeat-one", async () => {
    const administrator = joinAdministrator();
    await naturalEnd(2);
    await administrator.request({ type: MSG.REQUEST_PLAY, time: 0 });
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(native.starts).toHaveBeenCalledOnce();
  });

  it('keeps the next track waiting when a Play for another track arrives', async () => {
    const administrator = joinAdministrator();
    await naturalEnd(0);
    await administrator.request({ type: MSG.REQUEST_PLAY, time: 0, queueItemId: C });
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(B);
    expect(native.starts).toHaveBeenCalledOnce();
  });

  it.each([0, 2] as const)(
    'starts the ended track again with Previous for repeat %s',
    async (mode) => {
      const administrator = joinAdministrator();
      await naturalEnd(mode, B);
      action('previoustrack');
      await vi.advanceTimersByTimeAsync(700);
      expect(getState('playlist.currentQueueItemId')).toBe(B);
      expect(getState('playback.activity')).toBe('playing');
      expect(native.starts).toHaveBeenCalledOnce();
      expect(administrator.sent().at(-1)).toMatchObject({
        type: MSG.PLAY,
        time: 0,
        queueItemId: B,
      });
    },
  );

  it("starts the ended track again on an administrator's Previous", async () => {
    const administrator = joinAdministrator();
    await naturalEnd(0, B);
    await administrator.request({ type: MSG.REQUEST_PREV_TRACK, queueItemId: B });
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(B);
    expect(getState('playback.activity')).toBe('playing');
    expect(native.starts).toHaveBeenCalledOnce();
  });

  it('goes back one more track when Previous is pressed again', async () => {
    await naturalEnd(0, B);
    action('previoustrack');
    await vi.advanceTimersByTimeAsync(200);
    action('previoustrack');
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(getState('playback.activity')).toBe('playing');
  });

  it.each([
    [0, 2, A],
    [2, 0, B],
    [2, 1, B],
  ] as const)(
    'goes by the repeat setting of the gap when it changes from %s to %s',
    async (before, after, expected) => {
      await naturalEnd(before);
      await vi.advanceTimersByTimeAsync(100);
      setRepeatMode(after);
      await vi.advanceTimersByTimeAsync(700);
      expect(getState('playlist.currentQueueItemId')).toBe(expected);
      expect(getState('playback.activity')).toBe('playing');
      expect(native.starts).toHaveBeenCalledOnce();
    },
  );

  it('starts the last track again when an administrator turns on repeat-one', async () => {
    const administrator = joinAdministrator();
    await naturalEnd(0, C);
    await handleData(
      { type: MSG.REQUEST_SETTING, settingType: MSG.REPEAT_MODE, value: 2 },
      administrator.conn,
    );
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(C);
    expect(getState('playback.activity')).toBe('playing');
  });

  it.each([
    [0, 2, A],
    [2, 0, B],
  ] as const)(
    'goes by the repeat setting of the gap on Play when it changes from %s to %s',
    async (before, after, expected) => {
      await naturalEnd(before);
      setRepeatMode(after);
      action('play');
      await vi.advanceTimersByTimeAsync(100);
      expect(getState('playlist.currentQueueItemId')).toBe(expected);
      await vi.advanceTimersByTimeAsync(700);
      expect(getState('playlist.currentQueueItemId')).toBe(expected);
      expect(native.starts).toHaveBeenCalledOnce();
    },
  );

  it.each([1, 0] as const)(
    'keeps the last file under repeat-all and empties the player when repeat becomes %s',
    async (after) => {
      await naturalEnd(0, C);
      setRepeatMode(1);
      expect(getState('playback.activity')).toBe('paused');
      setRepeatMode(after);
      expect(getState('playback.mode')).toBe(after === 1 ? 'file' : null);
      await vi.advanceTimersByTimeAsync(700);
      expect(getState('playlist.currentQueueItemId')).toBe(after === 1 ? A : null);
    },
  );

  it('empties the player when only files that no device can play follow', async () => {
    markTrackFailed(getTrackKeyFromItem(getState('playlist.items')[1]));
    markTrackFailed(getTrackKeyFromItem(getState('playlist.items')[2]));
    native.decode.mockResolvedValue(buffer());
    await playTrack(A);
    await vi.advanceTimersByTimeAsync(60_020);
    expect(getManagedTimer('ended-advance-next')).not.toBeNull();
    expect(getState('playback.mode')).toBeNull();
  });

  it.each([5, -5])('does not play the ended track again on a skip of %s seconds', async (sec) => {
    await naturalEnd(0);
    skipTime(sec);
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(B);
    expect(native.starts).toHaveBeenCalledOnce();
  });

  it('tells the player when the wait begins, is cancelled and is over', async () => {
    const waiting: boolean[] = [];
    bus.on('player:ended-advance-changed', () => waiting.push(isEndedAdvanceWaiting()));
    await naturalEnd(0);
    expect(waiting).toEqual([true]);
    await vi.advanceTimersByTimeAsync(700);
    expect(waiting).toEqual([true, false]);
    action('pause');
    waiting.length = 0;
    await naturalEnd(2, B);
    action('pause');
    expect(waiting).toEqual([true, false]);
  });

  it('stays silent when repeat changes after a pause in the gap', async () => {
    await naturalEnd(0);
    action('pause');
    setRepeatMode(2);
    await vi.advanceTimersByTimeAsync(700);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(native.starts).not.toHaveBeenCalled();
  });
});

describe('the length and position the system shows for a file', () => {
  const at = (position: number) => ({ duration: 60, playbackRate: 1, position });

  async function startPlaying(): Promise<void> {
    native.decode.mockResolvedValue(buffer());
    await playTrack(A);
    await vi.advanceTimersByTimeAsync(1);
    expect(setPositionState).toHaveBeenLastCalledWith(at(0));
  }

  async function listen(seconds: number): Promise<void> {
    native.clock += seconds;
    await vi.advanceTimersByTimeAsync(seconds * 1_000);
  }

  it('follows a start, a pause, a seek and the resume', async () => {
    await startPlaying();
    await listen(10);

    action('pause');
    await vi.advanceTimersByTimeAsync(0);
    expect(setPositionState).toHaveBeenLastCalledWith(at(expect.closeTo(10, 1)));

    handlers.seekto({ action: 'seekto', seekTime: 45 });
    await vi.advanceTimersByTimeAsync(0);
    expect(setPositionState).toHaveBeenLastCalledWith(at(45));

    action('play');
    await vi.advanceTimersByTimeAsync(1);
    expect(getState('playback.activity')).toBe('playing');
    expect(setPositionState).toHaveBeenLastCalledWith(at(expect.closeTo(45, 1)));
  });

  it('reports the new position, not the old one, for a seek while the file plays', async () => {
    await startPlaying();
    await listen(10);
    setPositionState.mockClear();

    handlers.seekto({ action: 'seekto', seekTime: 30 });
    await vi.advanceTimersByTimeAsync(1);

    expect(setPositionState).toHaveBeenCalled();
    for (const [state] of setPositionState.mock.calls) expect(state.position).toBeCloseTo(30, 1);
  });

  it('clears the bar after the end and for a share', async () => {
    await startPlaying();
    stopAllMedia();
    await vi.advanceTimersByTimeAsync(0);
    expect(setPositionState).toHaveBeenLastCalledWith();

    await startPlaying();
    setState('playback.mode', 'system-audio');
    await vi.advanceTimersByTimeAsync(0);
    expect(setPositionState).toHaveBeenLastCalledWith();
  });

  it('clears the bar while the next track still loads', async () => {
    await startPlaying();
    setState('playlist.currentQueueItemId', B);
    await vi.advanceTimersByTimeAsync(0);
    expect(setPositionState).toHaveBeenLastCalledWith();
  });

  describe('in a PRO room', () => {
    afterEach(() => {
      registerProPlaybackCommandHandler(null);
      resetProPlaybackAuthorityHooks();
    });

    async function pauseAtTwelveSeconds(): Promise<void> {
      await startPlaying();
      await listen(10);
      action('pause');
      seekTo(12);
      setState('room.context', {
        kind: 'pro',
        roomId: '012345',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['playback.control'],
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(setPositionState).toHaveBeenLastCalledWith(at(12));
      setPositionState.mockClear();
    }

    it('goes back when the server refuses the move', async () => {
      await pauseAtTwelveSeconds();
      registerProPlaybackCommandHandler(() => Promise.reject(new Error('refused')));

      handlers.seekto({ action: 'seekto', seekTime: 45 });
      await vi.advanceTimersByTimeAsync(0);

      expect(setPositionState).toHaveBeenLastCalledWith(at(12));
    });

    it('keeps the move while the room prepares it and goes back without an answer', async () => {
      await pauseAtTwelveSeconds();
      registerProPlaybackCommandHandler(() => {});

      handlers.seekto({ action: 'seekto', seekTime: 45 });
      await vi.advanceTimersByTimeAsync(0);
      expect(setPositionState).toHaveBeenLastCalledWith(at(45));

      // Preparing the file can report another position on the way.
      setState('player.pausedAt', 0);
      await vi.advanceTimersByTimeAsync(0);
      expect(setPositionState).toHaveBeenLastCalledWith(at(45));

      setState('player.pausedAt', 12);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(setPositionState).toHaveBeenLastCalledWith(at(12));
    });

    it('goes back at once while the room takes no commands yet', async () => {
      await pauseAtTwelveSeconds();

      handlers.seekto({ action: 'seekto', seekTime: 45 });

      expect(setPositionState).toHaveBeenLastCalledWith(at(12));
    });
  });
});
