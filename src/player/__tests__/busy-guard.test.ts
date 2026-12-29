/**
 * @vitest-environment jsdom
 *
 * Every control entry point that can start file playback must drop the action
 * while the pipeline is preparing (DOWNLOADING / AWAITING_PRELOAD / DECODING) — the
 * resident AudioBuffer still belongs to the PREVIOUS track during that
 * window, so playing would emit stale audio and broadcast the NEW index.
 *
 * If you add a new caller of transport.play() that can fire from user/
 * network input, add a case here.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetState, getState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { MSG } from '../../core/constants.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { handleData } from '../../network/protocol.ts';
import { transition } from '../lifecycle.ts';
import { setPlaybackFilePaused, setPlaybackFilePlaying } from '../ownership.ts';
import { getPendingPlayTime, setCurrentAudioBuffer } from '../_state.ts';
import { play, seekTo, skipTime, togglePlay } from '../transport.ts';
import { initPlaylist, playPrevTrack } from '../playlist.ts';
import {
  registerProPlaybackCommandHandler,
  resetProPlaybackAuthorityHooks,
  routeProPlaybackCommand,
  type ProPlaybackUserIntent,
} from '../../pro-room/playback-authority-hooks.ts';
import { initPlayback } from '../playback.ts';
import { showToast } from '../../ui/toast.ts';
import { t } from '../../i18n/index.ts';
import type {
  ConnectedPeer,
  DataConnection,
  PlaylistItem,
  QueueItemId,
} from '../../types/index.ts';
import { administratorCapabilities } from '../../network/__tests__/__helpers__/administrator-capabilities.ts';

vi.mock('../../ui/toast.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../ui/toast.ts')>()),
  showToast: vi.fn(),
}));

let nextQueueItemIdValue = 1;

function nextQueueItemId(): QueueItemId {
  const suffix = String(nextQueueItemIdValue++).padStart(12, '0');
  return `00000000-0000-4000-8000-${suffix}`;
}

function makeTrack(name: string): PlaylistItem {
  return {
    queueItemId: nextQueueItemId(),
    type: 'file',
    name,
    title: name,
    videoId: null,
    playlistId: null,
  };
}

function makePeerWithSpy(
  id: string,
  isOp: boolean,
): { peer: ConnectedPeer; send: ReturnType<typeof vi.fn> } {
  const send = vi.fn();
  const conn = { peer: id, open: true, send } as unknown as DataConnection;
  return {
    peer: {
      id,
      slot: 1,
      label: id,
      conn,
      isOp,
      roomCapabilities: isOp ? administratorCapabilities() : [],
      preloadedQueueItemIds: new Set<QueueItemId>(),
      status: 'connected',
      isDataTarget: true,
      joinOrder: 1,
      connectionType: 'local',
      lastHeartbeat: Date.now(),
    },
    send,
  };
}

/** Enter a host track-change window with the previous file mode still active. */
function enterBusyWindow(index = 1, name = 'next.mp3'): void {
  transition({
    type: 'FILE_PREPARE',
    variant: 'fresh',
    queueItemId: getState('playlist.items')[index]?.queueItemId ?? null,
    name,
  });
  setPlaybackFilePlaying();
}

let send: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetState();
  bus.clear();
  clearAllManagedTimers();
  vi.clearAllMocks();

  const made = makePeerWithSpy('guest-op', true);
  send = made.send;
  setState('network.connectedPeers', [made.peer]);
  setState('playlist.items', [makeTrack('prev.mp3'), makeTrack('next.mp3')]);
  setState('playlist.currentQueueItemId', getState('playlist.items')[1]?.queueItemId ?? null);
});

afterEach(() => {
  clearAllManagedTimers();
  setCurrentAudioBuffer(null);
});

describe('a seek past the end of the track', () => {
  function pauseThirtySeconds(): void {
    setState('network.appRole', 'host');
    setCurrentAudioBuffer({ duration: 30 } as AudioBuffer);
    setPlaybackFilePaused();
  }

  it('keeps the paused host and its guests inside the track', () => {
    pauseThirtySeconds();

    seekTo(1170);

    expect(getState('player.pausedAt')).toBeCloseTo(29.9, 6);
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: MSG.PAUSE, time: 29.9, reason: 'seek' }),
    );
  });

  it('still allows the exact end and a length not known yet', () => {
    pauseThirtySeconds();
    seekTo(30);
    expect(getState('player.pausedAt')).toBe(30);

    setCurrentAudioBuffer(null);
    seekTo(1170);
    expect(getState('player.pausedAt')).toBe(1170);
  });

  it('gives a PRO room the same position for a seek and a skip', () => {
    pauseThirtySeconds();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    const command = vi.fn();
    const unregister = registerProPlaybackCommandHandler(command);
    try {
      seekTo(1170);
      skipTime(60);
      expect(command.mock.calls.map(([intent]) => intent.positionSeconds)).toEqual([29.9, 29.9]);
    } finally {
      unregister();
    }
  });
});

describe('busy-window guards (SA-04 family)', () => {
  it('togglePlay drops the action before the selected-track fallback can run', () => {
    enterBusyWindow();

    togglePlay();

    expect(getPendingPlayTime()).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('does not toggle the previous YouTube owner during a PRO member request gap', () => {
    const youtubeToggle = vi.fn();
    bus.on('youtube:toggle-play', youtubeToggle);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    setState(
      'network.pendingTrackChangeQueueItemId',
      getState('playlist.items')[0]?.queueItemId ?? null,
    );

    togglePlay();

    expect(youtubeToggle).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('seekTo drops the seek and broadcasts nothing while preparing', () => {
    enterBusyWindow();
    seekTo(42);
    expect(send).not.toHaveBeenCalled();
    expect(getState('player.pausedAt')).toBe(0);
  });

  it('skipTime drops the skip and broadcasts nothing while preparing', () => {
    enterBusyWindow();
    skipTime(10);
    expect(send).not.toHaveBeenCalled();
    expect(getState('player.pausedAt')).toBe(0);
  });

  function enterProRoom(): void {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 7,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
  }

  it('says that a chosen PRO track is not ready when a time link or skip is pressed', () => {
    enterProRoom();
    const handler = vi.fn(() => new Promise<void>(() => undefined));
    const unregister = registerProPlaybackCommandHandler(handler);
    try {
      setPlaybackFilePlaying();
      routeProPlaybackCommand({
        kind: 'select',
        queueItemId: getState('playlist.items')[0]!.queueItemId!,
        positionSeconds: 0,
        youtubeSubIndex: null,
        youtubeVideoId: null,
      });
      seekTo(90);
      skipTime(10);
      expect(handler).toHaveBeenCalledOnce();
      expect(vi.mocked(showToast).mock.calls).toEqual([
        [t('toast.sync_not_ready')],
        [t('toast.sync_not_ready')],
      ]);
    } finally {
      unregister();
      resetProPlaybackAuthorityHooks();
    }
  });

  it('skipTime adds up in a PRO room while the new position is being prepared', () => {
    enterProRoom();
    const intents: ProPlaybackUserIntent[] = [];
    let roomTarget: number | null = null;
    const unregister = registerProPlaybackCommandHandler(
      (intent) => {
        intents.push(intent);
      },
      () => roomTarget,
    );
    const positions = () => intents.splice(0).map((intent) => intent.positionSeconds);
    try {
      setPlaybackFilePlaying();
      setState('player.pausedAt', 104);
      setState('playback.activity', 'paused');
      skipTime(10);
      // Preparing the file again leaves the local position at 0.
      enterBusyWindow();
      skipTime(10);
      skipTime(-30);
      expect(positions()).toEqual([114, 124, 94]);

      // Another device moved the room: count from where the room is going.
      resetProPlaybackAuthorityHooks();
      roomTarget = 60;
      skipTime(10);
      expect(positions()).toEqual([70]);

      // The target belongs to its own track only.
      setState('playlist.currentQueueItemId', getState('playlist.items')[0]?.queueItemId ?? null);
      roomTarget = null;
      skipTime(10);
      expect(positions()).toEqual([10]);
    } finally {
      unregister();
      resetProPlaybackAuthorityHooks();
    }
  });

  it.each([
    { type: MSG.REQUEST_SEEK, time: 42 },
    { type: MSG.REQUEST_PLAY, time: 42 },
    { type: MSG.REQUEST_SKIP_TIME, sec: 10 },
    { type: MSG.REQUEST_PREV_TRACK },
  ])('drops an administrator request while preparing and says so: $type', async (request) => {
    initPlayback();
    initPlaylist();
    setState('playlist.currentQueueItemId', getState('playlist.items')[0]?.queueItemId ?? null);
    enterBusyWindow(0);

    const opConn = getState('network.connectedPeers')[0].conn as DataConnection;
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[opConn.peer, opConn]]));
    await handleData({ ...request, queueItemId: getState('playlist.currentQueueItemId')! }, opConn);

    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: MSG.OPERATOR_TOAST,
      i18nKey: 'toast.sync_not_ready',
    });
    expect(getState('player.pausedAt')).toBe(0);
  });

  it('keeps legacy OP seek silent when the selected resident file is unavailable', async () => {
    initPlayback();
    setPlaybackFilePlaying();

    const opConn = getState('network.connectedPeers')[0].conn as DataConnection;
    await handleData(
      {
        type: MSG.REQUEST_SEEK,
        time: 42,
        queueItemId: getState('playlist.currentQueueItemId')!,
      },
      opConn,
    );

    expect(send).not.toHaveBeenCalled();
    expect(getState('player.pausedAt')).toBe(0);
  });

  it('keeps legacy OP play silent when the selected resident file is unavailable', async () => {
    initPlayback();
    setPlaybackFilePlaying();

    const opConn = getState('network.connectedPeers')[0].conn as DataConnection;
    await handleData(
      {
        type: MSG.REQUEST_PLAY,
        time: 42,
        queueItemId: getState('playlist.currentQueueItemId')!,
      },
      opConn,
    );

    expect(send).not.toHaveBeenCalled();
    expect(getState('player.pausedAt')).toBe(0);
  });

  it('playPrevTrack restart-current branch drops while preparing (first track)', () => {
    setState('playlist.currentQueueItemId', getState('playlist.items')[0]?.queueItemId ?? null);
    enterBusyWindow(0, 'prev.mp3');
    playPrevTrack();
    expect(send).not.toHaveBeenCalled();
  });

  it('refresh-current-position does not restart the stale buffer while preparing', () => {
    initPlayback();
    enterBusyWindow();
    setCurrentAudioBuffer({ duration: 100 } as unknown as AudioBuffer);

    bus.emit('playback:refresh-current-position');

    // Listener must bail BEFORE play(): even the source-level deferral
    // (pendingPlayTime queue) must not be reached from this path.
    expect(getPendingPlayTime()).toBeUndefined();
  });

  it('play() itself defers to pendingPlayTime as a source-level safety net', async () => {
    enterBusyWindow();
    await play(7);
    expect(getPendingPlayTime()).toBe(7);
    expect(getState('player.startedAt')).toBe(0);
  });
});
