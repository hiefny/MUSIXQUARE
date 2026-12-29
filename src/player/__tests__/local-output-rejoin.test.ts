/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  reconcilePro: vi.fn(
    async (_options?: {
      showLoading?: boolean;
      liveness?: { identity: object; isCurrent: () => boolean };
    }) => true,
  ),
  rendezvous: vi.fn(
    (_options?: {
      silent?: boolean;
      suppressProgressToast?: boolean;
      onComplete?: () => void;
    }): {
      status: 'started' | 'completed' | 'busy' | 'not-ready' | 'no-data';
      retryAfterMs?: number;
      awaitHostSnapshot?: true;
    } => ({
      status: 'started',
    }),
  ),
}));

vi.mock('../../pro-room/runtime.ts', () => ({
  requestActiveProRoomPlaybackReconciliation: mocks.reconcilePro,
}));
vi.mock('../../youtube/sync.ts', () => ({
  guestRendezvousSync: mocks.rendezvous,
}));

import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { setLocalYouTubePaused, isLocalYouTubePaused } from '../../youtube/_state.ts';
import {
  setLocalFilePaused,
  isLocalFilePaused,
  setPlayerNode,
  setCurrentAudioBuffer,
  newLoadEpoch,
} from '../_state.ts';
import { initLocalOutputRejoin } from '../local-output-rejoin.ts';
import { initMediaSession } from '../media-session.ts';
import {
  setPlaybackFilePaused,
  setPlaybackFilePlaying,
  setPlaybackYouTubePlaying,
} from '../ownership.ts';

function startSession(): void {
  setState('setup.sessionStarted', true);
}

function setStandardGuest(): void {
  setState('network.appRole', 'guest');
  setState('network.hostConn', { open: true } as never);
}

function setStandardHost(): void {
  setState('network.appRole', 'host');
  setState('network.sessionCode', '123456');
  setState('network.hostConn', null);
}

function setProRoom(): void {
  setState('room.context', {
    kind: 'pro',
    roomId: '000001',
    role: 'member',
    coordinatorId: null,
    epoch: 1,
    snapshotRevision: 1,
    capabilities: [],
  });
}

beforeEach(() => {
  resetState();
  bus.clear();
  vi.clearAllMocks();
  mocks.reconcilePro.mockResolvedValue(true);
  mocks.rendezvous.mockReturnValue({ status: 'started' });
  setLocalFilePaused(false);
  setLocalYouTubePaused(false);
  initLocalOutputRejoin();
});

describe('participant-local output rejoin', () => {
  it('keeps a newer demo buffer rejoin out of the old null-queue cooldown and pending flight', async () => {
    startSession();
    setStandardHost();
    setPlaybackFilePlaying();
    setState('demo.active', true);
    setState('demo.currentTrackIndex', 0);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    const refreshPosition = vi.fn();
    bus.on('playback:refresh-current-position', refreshPosition);
    const request = { reason: 'background-resume' as const, mode: 'file' as const };
    bus.emit('playback:local-output-rejoin', request);
    expect(refreshPosition).toHaveBeenCalledOnce();
    newLoadEpoch();
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    bus.emit('playback:local-output-rejoin', request);
    await vi.waitFor(() => expect(refreshPosition).toHaveBeenCalledTimes(2));
    bus.emit('playback:local-output-rejoin', request);
    await Promise.resolve();
    expect(refreshPosition).toHaveBeenCalledTimes(2);
    setCurrentAudioBuffer(null);
  });
  it('cancels a reserved PRO retry when a later hardware PAUSE arrives after the miss', async () => {
    vi.useFakeTimers();
    try {
      const handlers = new Map<MediaSessionAction, MediaSessionActionHandler>();
      Object.defineProperty(navigator, 'mediaSession', {
        configurable: true,
        value: {
          setActionHandler: (
            action: MediaSessionAction,
            handler: MediaSessionActionHandler | null,
          ) => {
            if (handler) handlers.set(action, handler);
          },
        },
      });
      initMediaSession();
      startSession();
      setProRoom();
      setPlaybackFilePaused();
      setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000001');
      setLocalFilePaused(true);
      mocks.reconcilePro.mockResolvedValueOnce(false).mockResolvedValue(true);
      handlers.get('play')!({ action: 'play' });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.reconcilePro).toHaveBeenCalledOnce();
      expect(isLocalFilePaused()).toBe(true);
      handlers.get('pause')!({ action: 'pause' });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.reconcilePro).toHaveBeenCalledOnce();
      expect(isLocalFilePaused()).toBe(true);
      handlers.get('play')!({ action: 'play' });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.reconcilePro).toHaveBeenCalledTimes(2);
      expect(isLocalFilePaused()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retains a newer hardware PAUSE across a controlled pending PRO reconciliation result', async () => {
    vi.useFakeTimers();
    try {
      const handlers = new Map<MediaSessionAction, MediaSessionActionHandler>();
      Object.defineProperty(navigator, 'mediaSession', {
        configurable: true,
        value: {
          setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
            if (handler) handlers.set(action, handler);
          },
        },
      });
      initMediaSession();
      startSession();
      setProRoom();
      setPlaybackFilePaused();
      setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000001');
      setLocalFilePaused(true);
      let finishReconciliation!: (reconciled: boolean) => void;
      // This is a wrapper control at the mocked runtime boundary. The real
      // standard-room wire regression separately proves the resume defect.
      mocks.reconcilePro.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            finishReconciliation = resolve;
          }),
      );

      handlers.get('play')!({ action: 'play' });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.reconcilePro).toHaveBeenCalledOnce();
      expect(isLocalFilePaused()).toBe(false);
      const liveness = mocks.reconcilePro.mock.calls[0]?.[0]?.liveness;
      expect(liveness?.isCurrent()).toBe(true);

      handlers.get('pause')!({ action: 'pause' });
      expect(isLocalFilePaused()).toBe(true);
      expect(liveness?.isCurrent()).toBe(false);
      finishReconciliation(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.reconcilePro).toHaveBeenCalledOnce();
      expect(isLocalFilePaused()).toBe(true);

      handlers.get('play')!({ action: 'play' });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.reconcilePro).toHaveBeenCalledTimes(2);
      expect(isLocalFilePaused()).toBe(false);
      expect(mocks.reconcilePro.mock.calls[1]?.[0]?.liveness?.isCurrent()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels a busy YouTube retry on explicit PAUSE and permits the next PLAY', async () => {
    vi.useFakeTimers();
    try {
      startSession();
      setStandardGuest();
      setPlaybackYouTubePlaying();
      setLocalYouTubePaused(true);
      mocks.rendezvous.mockReturnValueOnce({ status: 'busy', retryAfterMs: 250 });
      bus.emit('playback:local-output-rejoin', { reason: 'media-session-play', mode: 'youtube' });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.rendezvous).toHaveBeenCalledOnce();
      setLocalYouTubePaused(true);
      bus.emit('youtube:set-local-paused', true);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.rendezvous).toHaveBeenCalledOnce();
      expect(isLocalYouTubePaused()).toBe(true);
      bus.emit('playback:local-output-rejoin', { reason: 'media-session-play', mode: 'youtube' });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.rendezvous).toHaveBeenCalledTimes(2);
      expect(isLocalYouTubePaused()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends a reserved PRO YouTube retry on a PRO listener visible PAUSE and permits the next PLAY', async () => {
    vi.useFakeTimers();
    try {
      startSession();
      setProRoom();
      setPlaybackYouTubePlaying();
      mocks.reconcilePro.mockResolvedValueOnce(false).mockResolvedValue(true);
      bus.emit('playback:local-output-rejoin', { reason: 'media-session-play', mode: 'youtube' });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.reconcilePro).toHaveBeenCalledOnce();
      // The native-control route writes the local pause, then reports it.
      setLocalYouTubePaused(true);
      bus.emit('youtube:pro-listener-visible-pause');
      await vi.advanceTimersByTimeAsync(15_000);
      expect(mocks.reconcilePro).toHaveBeenCalledOnce();
      expect(isLocalYouTubePaused()).toBe(true);
      bus.emit('playback:local-output-rejoin', { reason: 'media-session-play', mode: 'youtube' });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.reconcilePro).toHaveBeenCalledTimes(2);
      expect(isLocalYouTubePaused()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejoins a standard file guest through a fresh SYNC_PONG, never pausedAt', async () => {
    startSession();
    setStandardGuest();
    setPlaybackFilePaused();
    setLocalFilePaused(true);
    setState('player.pausedAt', 12);
    const forceResync = vi.fn();
    bus.on('sync:force-resync', forceResync);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'file',
    });

    await vi.waitFor(() => expect(forceResync).toHaveBeenCalledOnce());
    expect(isLocalFilePaused()).toBe(false);
    expect(mocks.reconcilePro).not.toHaveBeenCalled();
  });

  it('does not automatically resume a room-paused standard file without local pause intent', async () => {
    startSession();
    setStandardGuest();
    setPlaybackFilePaused();
    const forceResync = vi.fn();
    bus.on('sync:force-resync', forceResync);

    bus.emit('playback:local-output-rejoin', {
      reason: 'audio-context-recovered',
      mode: 'file',
    });
    await Promise.resolve();

    expect(forceResync).not.toHaveBeenCalled();
  });

  it('never re-seeks a standard host that has no external authoritative timeline', async () => {
    startSession();
    setPlaybackFilePlaying();
    const forceResync = vi.fn();
    bus.on('sync:force-resync', forceResync);

    bus.emit('playback:local-output-rejoin', {
      reason: 'audio-context-recovered',
      mode: 'file',
    });
    await Promise.resolve();

    expect(forceResync).not.toHaveBeenCalled();
    expect(mocks.reconcilePro).not.toHaveBeenCalled();
    expect(mocks.rendezvous).not.toHaveBeenCalled();
  });

  it('rebuilds only the active standard host file after an explicit audio recovery gesture', async () => {
    startSession();
    setStandardHost();
    setPlaybackFilePlaying();
    const refreshPosition = vi.fn();
    const forceResync = vi.fn();
    bus.on('playback:refresh-current-position', refreshPosition);
    bus.on('sync:force-resync', forceResync);

    bus.emit('playback:local-output-rejoin', {
      reason: 'audio-recovery-gesture',
      mode: 'file',
    });

    await vi.waitFor(() => expect(refreshPosition).toHaveBeenCalledOnce());
    expect(forceResync).not.toHaveBeenCalled();
    expect(mocks.reconcilePro).not.toHaveBeenCalled();
  });

  it('does not let a stale audio recovery gesture restart a paused standard host', async () => {
    startSession();
    setStandardHost();
    setPlaybackFilePaused();
    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000001');
    const refreshPosition = vi.fn();
    bus.on('playback:refresh-current-position', refreshPosition);

    bus.emit('playback:local-output-rejoin', {
      reason: 'audio-recovery-gesture',
      mode: 'file',
    });
    await Promise.resolve();

    expect(refreshPosition).not.toHaveBeenCalled();
  });

  it('does not mistake a disconnected standard guest for the host authority', async () => {
    startSession();
    setState('network.appRole', 'guest');
    setState('network.sessionCode', '123456');
    setState('network.hostConn', null);
    setPlaybackFilePlaying();
    const refreshPosition = vi.fn();
    bus.on('playback:refresh-current-position', refreshPosition);

    bus.emit('playback:local-output-rejoin', {
      reason: 'audio-recovery-gesture',
      mode: 'file',
    });
    await Promise.resolve();

    expect(refreshPosition).not.toHaveBeenCalled();
  });

  it('uses participant-local authoritative sync for a healthy standard guest resume', async () => {
    startSession();
    setStandardGuest();
    setPlaybackFilePlaying();
    const forceResync = vi.fn();
    bus.on('sync:force-resync', forceResync);

    bus.emit('playback:local-output-rejoin', {
      reason: 'background-resume',
      mode: 'file',
    });

    await vi.waitFor(() => expect(forceResync).toHaveBeenCalledOnce());
    expect(mocks.reconcilePro).not.toHaveBeenCalled();
  });

  it('reconciles a healthy PRO file resume without publishing a legacy room command', async () => {
    startSession();
    setProRoom();
    setPlaybackFilePlaying();
    const forceResync = vi.fn();
    const refreshPosition = vi.fn();
    bus.on('sync:force-resync', forceResync);
    bus.on('playback:refresh-current-position', refreshPosition);

    bus.emit('playback:local-output-rejoin', {
      reason: 'background-resume',
      mode: 'file',
    });

    await vi.waitFor(() => expect(mocks.reconcilePro).toHaveBeenCalledOnce());
    expect(forceResync).not.toHaveBeenCalled();
    expect(refreshPosition).not.toHaveBeenCalled();
  });

  it('tells a guest start apart when it follows a verified audio recovery', async () => {
    startSession();
    setStandardGuest();
    setPlaybackFilePlaying();
    const forceResync = vi.fn();
    bus.on('sync:force-resync', forceResync);

    bus.emit('playback:local-output-rejoin', { reason: 'background-resume', mode: 'file' });
    expect(forceResync).toHaveBeenLastCalledWith();
    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000002');
    await vi.waitFor(() => {
      bus.emit('playback:local-output-rejoin', { reason: 'audio-context-recovered', mode: 'file' });
      expect(forceResync).toHaveBeenLastCalledWith({ afterAudioRecovery: true });
    });
  });

  it.each([
    ['audio-context-recovered', true, 1],
    ['audio-context-recovered', false, 0],
    ['background-resume', true, 0],
  ] as const)(
    'reports the PRO source that a %s reconciliation (result %s) started',
    async (reason, reconciled, reports) => {
      startSession();
      setProRoom();
      setPlaybackFilePlaying();
      const replaced = vi.fn();
      bus.on('player:recovered-output-replaced', replaced);
      const started = {} as AudioBufferSourceNode;
      const settled = vi.fn();
      mocks.reconcilePro.mockImplementationOnce(async () => {
        setPlayerNode(started);
        queueMicrotask(settled);
        return reconciled;
      });
      try {
        bus.emit('playback:local-output-rejoin', { reason, mode: 'file' });
        await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce());
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(replaced.mock.calls).toEqual(Array.from({ length: reports }, () => [null, started]));
      } finally {
        setPlayerNode(null);
      }
    },
  );

  it('uses the local YouTube rendezvous for a standard guest', async () => {
    startSession();
    setStandardGuest();
    setPlaybackYouTubePlaying();
    setLocalYouTubePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'youtube',
    });

    await vi.waitFor(() => expect(mocks.rendezvous).toHaveBeenCalledOnce());
    expect(mocks.rendezvous).toHaveBeenCalledWith({
      silent: true,
      suppressProgressToast: true,
      onComplete: expect.any(Function),
    });
    const onComplete = mocks.rendezvous.mock.calls[0]![0]?.onComplete;
    expect(onComplete).toBeTypeOf('function');
    expect(() => onComplete?.()).not.toThrow();
    expect(isLocalYouTubePaused()).toBe(false);
  });

  it('lets an explicit YouTube PLAY query authority even when the local pause bit was lost', async () => {
    startSession();
    setStandardGuest();
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'paused');

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'youtube',
    });

    await vi.waitFor(() => expect(mocks.rendezvous).toHaveBeenCalledOnce());
  });

  it('judges a YouTube background rejoin by the YouTube pause gate, not the file one', async () => {
    startSession();
    setStandardGuest();
    setPlaybackYouTubePlaying();
    // A stale file pause bit from the previous source must not veto YouTube.
    setLocalFilePaused(true);
    bus.emit('playback:local-output-rejoin', { reason: 'background-resume', mode: 'youtube' });
    await vi.waitFor(() => expect(mocks.rendezvous).toHaveBeenCalledOnce());

    mocks.rendezvous.mockClear();
    setLocalFilePaused(false);
    setLocalYouTubePaused(true);
    initLocalOutputRejoin();
    bus.emit('playback:local-output-rejoin', { reason: 'background-resume', mode: 'youtube' });
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.rendezvous).not.toHaveBeenCalled();
  });

  it('lets an explicit PRO PLAY reconcile even when the local pause bit was lost', async () => {
    startSession();
    setProRoom();
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'paused');

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'youtube',
    });

    await vi.waitFor(() => expect(mocks.reconcilePro).toHaveBeenCalledOnce());
  });

  it('retries a busy YouTube rendezvous instead of treating it as success', async () => {
    vi.useFakeTimers();
    mocks.rendezvous
      .mockReturnValueOnce({ status: 'busy', retryAfterMs: 25 })
      .mockReturnValueOnce({ status: 'started' });
    startSession();
    setStandardGuest();
    setPlaybackYouTubePlaying();
    setLocalYouTubePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'youtube',
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.rendezvous).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(25);
    expect(mocks.rendezvous).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('waits for the next host heartbeat or state message while only a new snapshot can help', async () => {
    vi.useFakeTimers();
    // Lock-screen PLAY is the usual source, so the wait must not need focus.
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    try {
      const snapshotBound = {
        status: 'busy' as const,
        retryAfterMs: 250,
        awaitHostSnapshot: true as const,
      };
      mocks.rendezvous
        .mockReturnValueOnce(snapshotBound)
        .mockReturnValueOnce(snapshotBound)
        .mockReturnValueOnce({ status: 'started' });
      startSession();
      setStandardGuest();
      setPlaybackYouTubePlaying();
      setLocalYouTubePaused(true);
      const hostConn = getState('network.hostConn')!;

      bus.emit('playback:local-output-rejoin', { reason: 'media-session-play', mode: 'youtube' });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.rendezvous).toHaveBeenCalledOnce();

      // Unrelated frames, and snapshots from any other connection, do not count.
      bus.emit('network:data', { type: MSG.CHAT }, hostConn);
      bus.emit('network:data', { type: MSG.YOUTUBE_SYNC }, { open: true } as never);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.rendezvous).toHaveBeenCalledOnce();

      bus.emit('network:data', { type: MSG.YOUTUBE_SYNC }, hostConn);
      await vi.advanceTimersByTimeAsync(10);
      expect(mocks.rendezvous).toHaveBeenCalledTimes(2);

      // Still bound to the snapshot: the following state message retries again.
      bus.emit('network:data', { type: MSG.YOUTUBE_STATE }, hostConn);
      bus.emit('network:data', { type: MSG.YOUTUBE_STATE }, hostConn);
      await vi.advanceTimersByTimeAsync(10);
      expect(mocks.rendezvous).toHaveBeenCalledTimes(3);
      expect(isLocalYouTubePaused()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels a host-snapshot wait on explicit PAUSE', async () => {
    vi.useFakeTimers();
    try {
      mocks.rendezvous.mockReturnValueOnce({
        status: 'busy',
        retryAfterMs: 250,
        awaitHostSnapshot: true,
      });
      startSession();
      setStandardGuest();
      setPlaybackYouTubePlaying();
      setLocalYouTubePaused(true);
      bus.emit('playback:local-output-rejoin', { reason: 'media-session-play', mode: 'youtube' });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.rendezvous).toHaveBeenCalledOnce();

      bus.emit('youtube:set-local-paused', true);
      bus.emit('network:data', { type: MSG.YOUTUBE_SYNC }, getState('network.hostConn')!);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.rendezvous).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a scheduled busy retry after the queue occurrence changes', async () => {
    vi.useFakeTimers();
    mocks.rendezvous.mockReturnValue({ status: 'busy', retryAfterMs: 25 });
    startSession();
    setStandardGuest();
    setPlaybackYouTubePlaying();
    setLocalYouTubePaused(true);
    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000001');

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'youtube',
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.rendezvous).toHaveBeenCalledOnce();

    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000002');
    await vi.advanceTimersByTimeAsync(25);

    expect(mocks.rendezvous).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('drops a scheduled busy retry after the room epoch changes', async () => {
    vi.useFakeTimers();
    mocks.rendezvous.mockReturnValue({ status: 'busy', retryAfterMs: 25 });
    startSession();
    setStandardGuest();
    setState('room.context', {
      kind: 'standard',
      roomId: '123456',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    setPlaybackYouTubePlaying();
    setLocalYouTubePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'youtube',
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.rendezvous).toHaveBeenCalledOnce();

    setState('room.context', {
      kind: 'standard',
      roomId: '123456',
      role: 'member',
      coordinatorId: null,
      epoch: 2,
      snapshotRevision: 1,
      capabilities: [],
    });
    await vi.advanceTimersByTimeAsync(25);

    expect(mocks.rendezvous).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('does not let a stale busy result schedule work into a restarted session', async () => {
    vi.useFakeTimers();
    mocks.rendezvous.mockReturnValue({ status: 'busy', retryAfterMs: 25 });
    startSession();
    setStandardGuest();
    setPlaybackYouTubePlaying();
    setLocalYouTubePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'youtube',
    });
    expect(mocks.rendezvous).toHaveBeenCalledOnce();
    setState('setup.sessionStarted', false);
    setState('setup.sessionStarted', true);

    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(25);

    expect(mocks.rendezvous).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('retains local YouTube pause intent when rendezvous data is not ready', async () => {
    mocks.rendezvous.mockReturnValue({ status: 'no-data' });
    startSession();
    setStandardGuest();
    setPlaybackYouTubePlaying();
    setLocalYouTubePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'youtube',
    });

    await vi.waitFor(() => expect(mocks.rendezvous).toHaveBeenCalledOnce());
    expect(isLocalYouTubePaused()).toBe(true);
  });

  it.each(['a track change', 'leaving the room'])(
    'ends the wait for rendezvous data on %s',
    async (end) => {
      vi.useFakeTimers();
      try {
        mocks.rendezvous.mockReturnValueOnce({ status: 'no-data' });
        startSession();
        setStandardGuest();
        setPlaybackYouTubePlaying();
        setLocalYouTubePaused(true);
        const hostConn = getState('network.hostConn')!;
        bus.emit('playback:local-output-rejoin', { reason: 'media-session-play', mode: 'youtube' });
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.rendezvous).toHaveBeenCalledOnce();

        if (end === 'a track change') {
          setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000002');
        } else {
          setState('setup.sessionStarted', false);
          setState('setup.sessionStarted', true);
        }
        bus.emit('network:data', { type: MSG.YOUTUBE_SYNC }, hostConn);
        await vi.advanceTimersByTimeAsync(5_000);

        expect(mocks.rendezvous).toHaveBeenCalledOnce();
        expect(isLocalYouTubePaused()).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('uses a silent participant-local PRO rendezvous without a room command', async () => {
    startSession();
    setProRoom();
    setPlaybackFilePaused();
    setLocalFilePaused(true);
    const forceResync = vi.fn();
    bus.on('sync:force-resync', forceResync);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'file',
    });

    await vi.waitFor(() => expect(mocks.reconcilePro).toHaveBeenCalledOnce());
    expect(mocks.reconcilePro).toHaveBeenCalledWith({
      showLoading: false,
      liveness: {
        identity: expect.any(Object),
        isCurrent: expect.any(Function),
      },
    });
    expect(mocks.reconcilePro.mock.calls[0]?.[0]?.liveness?.isCurrent()).toBe(true);
    expect(forceResync).not.toHaveBeenCalled();
    expect(isLocalFilePaused()).toBe(false);
  });

  it('drops A after the lazy PRO import when the queue occurrence has already become B', async () => {
    startSession();
    setProRoom();
    setPlaybackFilePaused();
    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000001');
    setLocalFilePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'file',
    });
    expect(isLocalFilePaused()).toBe(false);

    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000002');
    setLocalFilePaused(true);
    await vi.dynamicImportSettled();

    expect(mocks.reconcilePro).not.toHaveBeenCalled();
    expect(isLocalFilePaused()).toBe(true);
  });

  it('does not let A false restore its pause gate or retry after queue B owns output', async () => {
    vi.useFakeTimers();
    let resolveA!: (value: boolean) => void;
    mocks.reconcilePro.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveA = resolve;
        }),
    );
    startSession();
    setProRoom();
    setPlaybackFilePaused();
    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000001');
    setLocalFilePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'file',
    });
    await vi.waitFor(() => expect(mocks.reconcilePro).toHaveBeenCalledOnce());
    const liveness = mocks.reconcilePro.mock.calls[0]?.[0]?.liveness;

    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000002');
    setLocalFilePaused(false);
    expect(liveness?.isCurrent()).toBe(false);
    resolveA(false);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(mocks.reconcilePro).toHaveBeenCalledOnce();
    expect(isLocalFilePaused()).toBe(false);
    vi.useRealTimers();
  });

  it('treats a newer local PAUSE as B and does not retry late A in the same queue occurrence', async () => {
    vi.useFakeTimers();
    let resolveA!: (value: boolean) => void;
    mocks.reconcilePro.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveA = resolve;
        }),
    );
    startSession();
    setProRoom();
    setPlaybackFilePaused();
    setLocalFilePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'file',
    });
    await vi.waitFor(() => expect(mocks.reconcilePro).toHaveBeenCalledOnce());
    const liveness = mocks.reconcilePro.mock.calls[0]?.[0]?.liveness;

    setLocalFilePaused(true);
    expect(liveness?.isCurrent()).toBe(false);
    resolveA(false);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(mocks.reconcilePro).toHaveBeenCalledOnce();
    expect(isLocalFilePaused()).toBe(true);
    vi.useRealTimers();
  });

  it('does not let A rejection restore its pause gate or retry after queue B owns output', async () => {
    vi.useFakeTimers();
    let rejectA!: (reason: unknown) => void;
    mocks.reconcilePro.mockImplementationOnce(
      () =>
        new Promise<boolean>((_resolve, reject) => {
          rejectA = reject;
        }),
    );
    startSession();
    setProRoom();
    setPlaybackFilePaused();
    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000001');
    setLocalFilePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'file',
    });
    await vi.waitFor(() => expect(mocks.reconcilePro).toHaveBeenCalledOnce());

    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000002');
    setLocalFilePaused(false);
    rejectA(new Error('late A failure'));
    await vi.advanceTimersByTimeAsync(5_000);

    expect(mocks.reconcilePro).toHaveBeenCalledOnce();
    expect(isLocalFilePaused()).toBe(false);
    vi.useRealTimers();
  });

  it('keeps local pause intent when PRO authority is temporarily unavailable', async () => {
    mocks.reconcilePro.mockResolvedValue(false);
    startSession();
    setProRoom();
    setPlaybackFilePaused();
    setLocalFilePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'file',
    });

    await vi.waitFor(() => expect(mocks.reconcilePro).toHaveBeenCalledOnce());
    expect(isLocalFilePaused()).toBe(true);
  });

  it('retries a transient PRO reconciliation miss and rejoins without another OS event', async () => {
    vi.useFakeTimers();
    mocks.reconcilePro.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    startSession();
    setProRoom();
    setPlaybackFilePaused();
    setLocalFilePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'file',
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.reconcilePro).toHaveBeenCalledTimes(1);
    expect(isLocalFilePaused()).toBe(true);

    await vi.advanceTimersByTimeAsync(250);

    expect(mocks.reconcilePro).toHaveBeenCalledTimes(2);
    expect(mocks.reconcilePro.mock.calls[1]?.[0]?.liveness?.identity).toBe(
      mocks.reconcilePro.mock.calls[0]?.[0]?.liveness?.identity,
    );
    expect(isLocalFilePaused()).toBe(false);
    vi.useRealTimers();
  });

  it('spaces repeated PRO reconciliation misses on the bounded re-align schedule', async () => {
    vi.useFakeTimers();
    mocks.reconcilePro.mockResolvedValue(false);
    startSession();
    setProRoom();
    setPlaybackFilePaused();
    setLocalFilePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'file',
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.reconcilePro).toHaveBeenCalledTimes(1);

    for (const [index, delayMs] of [250, 750, 1_500, 3_000, 5_000].entries()) {
      await vi.advanceTimersByTimeAsync(delayMs - 1);
      expect(mocks.reconcilePro).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(mocks.reconcilePro).toHaveBeenCalledTimes(index + 2);
    }
    await vi.advanceTimersByTimeAsync(60_000);

    // The first attempt plus five bounded retries.
    expect(mocks.reconcilePro).toHaveBeenCalledTimes(6);
    expect(isLocalFilePaused()).toBe(true);
    vi.useRealTimers();
  });

  it('restores and retries the exact current A after a transient PRO rejection', async () => {
    vi.useFakeTimers();
    mocks.reconcilePro.mockRejectedValueOnce(new Error('temporary')).mockResolvedValueOnce(true);
    startSession();
    setProRoom();
    setPlaybackFilePaused();
    setLocalFilePaused(true);

    bus.emit('playback:local-output-rejoin', {
      reason: 'media-session-play',
      mode: 'file',
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.reconcilePro).toHaveBeenCalledOnce();
    expect(isLocalFilePaused()).toBe(true);

    await vi.advanceTimersByTimeAsync(250);

    expect(mocks.reconcilePro).toHaveBeenCalledTimes(2);
    expect(isLocalFilePaused()).toBe(false);
    vi.useRealTimers();
  });

  it('drops a transient PRO retry after the room lease changes', async () => {
    vi.useFakeTimers();
    mocks.reconcilePro.mockResolvedValue(false);
    startSession();
    setProRoom();
    setPlaybackYouTubePlaying();
    setLocalYouTubePaused(false);

    bus.emit('playback:local-output-rejoin', {
      reason: 'audio-context-recovered',
      mode: 'youtube',
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.reconcilePro).toHaveBeenCalledTimes(1);

    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 2,
      snapshotRevision: 2,
      capabilities: [],
    });
    await vi.advanceTimersByTimeAsync(250);

    expect(mocks.reconcilePro).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('ignores startup/no-session events and coalesces duplicate active requests', async () => {
    setStandardGuest();
    setPlaybackFilePlaying();
    const forceResync = vi.fn();
    bus.on('sync:force-resync', forceResync);
    const request = {
      reason: 'audio-context-recovered' as const,
      mode: 'file' as const,
    };

    bus.emit('playback:local-output-rejoin', request);
    await Promise.resolve();
    expect(forceResync).not.toHaveBeenCalled();

    startSession();
    bus.emit('playback:local-output-rejoin', request);
    bus.emit('playback:local-output-rejoin', request);
    await vi.waitFor(() => expect(forceResync).toHaveBeenCalledOnce());
  });

  it('applies the success cooldown only to the same room playback identity', async () => {
    startSession();
    setStandardHost();
    setPlaybackFilePlaying();
    const firstQueueItemId = '00000000-0000-4000-8000-000000000001';
    const secondQueueItemId = '00000000-0000-4000-8000-000000000002';
    setState('playlist.currentQueueItemId', firstQueueItemId);
    const refreshPosition = vi.fn();
    bus.on('playback:refresh-current-position', refreshPosition);
    const request = {
      reason: 'background-resume' as const,
      mode: 'file' as const,
    };

    bus.emit('playback:local-output-rejoin', request);
    await vi.waitFor(() => expect(refreshPosition).toHaveBeenCalledTimes(1));
    bus.emit('playback:local-output-rejoin', request);
    await Promise.resolve();
    expect(refreshPosition).toHaveBeenCalledTimes(1);

    setState('playlist.currentQueueItemId', secondQueueItemId);
    bus.emit('playback:local-output-rejoin', request);
    await vi.waitFor(() => expect(refreshPosition).toHaveBeenCalledTimes(2));

    // The same track in a later visit to the room is not the one that succeeded.
    const room = getState('room.context');
    setState('room.context', { ...room, epoch: room.epoch + 1 });
    bus.emit('playback:local-output-rejoin', request);
    await vi.waitFor(() => expect(refreshPosition).toHaveBeenCalledTimes(3));
  });

  it('ends the success cooldown on time after the device clock was set back', async () => {
    vi.useFakeTimers();
    startSession();
    setStandardHost();
    setPlaybackFilePlaying();
    setState('playlist.currentQueueItemId', '00000000-0000-4000-8000-000000000001');
    const refreshPosition = vi.fn();
    bus.on('playback:refresh-current-position', refreshPosition);
    const request = { reason: 'background-resume' as const, mode: 'file' as const };

    bus.emit('playback:local-output-rejoin', request);
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshPosition).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() - 300_000);
    bus.emit('playback:local-output-rejoin', request);
    await vi.advanceTimersByTimeAsync(500);
    expect(refreshPosition).toHaveBeenCalledTimes(1);
    bus.emit('playback:local-output-rejoin', request);
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshPosition).toHaveBeenCalledTimes(2);
  });
});

describe('participant-local output rejoin intent', () => {
  // The intent gate decides from the trigger, the room activity and the local
  // pause bit alone. An earlier OS PLAY that released a paused local output
  // leaves nothing behind that changes the decision: it neither lets a later
  // automatic trigger resume a paused room nor stops one the gate admits.
  const reasons = [
    'media-session-play',
    'audio-context-recovered',
    'audio-recovery-gesture',
    'background-resume',
    'output-behind-room',
  ] as const;
  const activities = ['playing', 'paused', 'pending', 'idle'] as const;
  const cases = (['file', 'youtube'] as const).flatMap((mode) =>
    reasons.flatMap((reason) =>
      activities.flatMap((activity) =>
        [false, true].flatMap((localPaused) =>
          [false, true].map((earlierReleasedPause) => ({
            mode,
            reason,
            activity,
            localPaused,
            earlierReleasedPause,
            aligns: reason === 'media-session-play' || (activity === 'playing' && !localPaused),
          })),
        ),
      ),
    ),
  );

  it.each(cases)(
    '$mode $reason while $activity (local pause $localPaused, earlier PLAY released a pause: $earlierReleasedPause) aligns: $aligns',
    async ({ mode, reason, activity, localPaused, earlierReleasedPause, aligns }) => {
      vi.useFakeTimers();
      try {
        startSession();
        setStandardGuest();
        setState('playback.mode', mode);
        setState('playback.activity', activity);
        const setLocalPaused = mode === 'file' ? setLocalFilePaused : setLocalYouTubePaused;
        const forceResync = vi.fn();
        bus.on('sync:force-resync', forceResync);
        const alignments = (): number =>
          mode === 'file' ? forceResync.mock.calls.length : mocks.rendezvous.mock.calls.length;

        setLocalPaused(earlierReleasedPause);
        bus.emit('playback:local-output-rejoin', { reason: 'media-session-play', mode });
        await vi.advanceTimersByTimeAsync(0);
        expect(alignments()).toBe(1);
        expect(mode === 'file' ? isLocalFilePaused() : isLocalYouTubePaused()).toBe(false);
        // Past the success cooldown, so the trigger itself reaches the gate.
        await vi.advanceTimersByTimeAsync(1_000);

        setLocalPaused(localPaused);
        bus.emit('playback:local-output-rejoin', { reason, mode });
        await vi.advanceTimersByTimeAsync(0);
        expect(alignments()).toBe(aligns ? 2 : 1);
      } finally {
        vi.useRealTimers();
      }
    },
  );
});
