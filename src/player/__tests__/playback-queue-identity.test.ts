/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { MSG, PLAYBACK_STATE } from '../../core/constants.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { handleData, resetInboundRateLimit } from '../../network/protocol.ts';
import type {
  ConnectedPeer,
  DataConnection,
  PlaylistItem,
  ResidentFile,
} from '../../types/index.ts';
import {
  freezeFileDeliveryMode,
  resetFileDeliveryPolicies,
} from '../../share/file-delivery-policy.ts';
import { setCurrentAudioBuffer } from '../_state.ts';
import {
  setPlaybackFilePaused,
  setPlaybackFilePlaying,
  setPlaybackIdle,
  claimPlaybackOwner,
  setPlaybackYouTubePlaying,
} from '../ownership.ts';
import { administratorCapabilities } from '../../network/__tests__/__helpers__/administrator-capabilities.ts';

const QID_A = '00000000-0000-4000-8000-000000000001';
const QID_B = '00000000-0000-4000-8000-000000000002';
const QID_C = '00000000-0000-4000-8000-000000000003';

const mocks = vi.hoisted(() => ({
  play: vi.fn(),
  pause: vi.fn(),
  startHostFileAndBroadcastPlay: vi.fn(),
  finalizeGuestFile: vi.fn(),
  loadPreloadedTrack: vi.fn(),
  readStoredFile: vi.fn(),
  cleanupStoredFile: vi.fn(),
  rememberMissedCurrentFile: vi.fn(),
  unicastFile: vi.fn(),
  unicastPreload: vi.fn(),
  sendToHost: vi.fn(),
  safeSend: vi.fn(),
  broadcast: vi.fn(),
}));

vi.mock('../transport.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../transport.ts')>();
  return {
    ...actual,
    play: mocks.play,
    pause: mocks.pause,
    startHostFileAndBroadcastPlay: mocks.startHostFileAndBroadcastPlay,
  };
});

vi.mock('../decode.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../decode.ts')>();
  return {
    ...actual,
    finalizeGuestFile: mocks.finalizeGuestFile,
    loadPreloadedTrack: mocks.loadPreloadedTrack,
  };
});

vi.mock('../../storage/storage.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../storage/storage.ts')>();
  return {
    ...actual,
    readStoredFile: mocks.readStoredFile,
    cleanupStoredFile: mocks.cleanupStoredFile,
  };
});

vi.mock('../../storage/transfer.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../storage/transfer.ts')>();
  return {
    ...actual,
    unicastFile: mocks.unicastFile,
    rememberMissedCurrentFile: mocks.rememberMissedCurrentFile,
  };
});

vi.mock('../../storage/preload.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../storage/preload.ts')>();
  return { ...actual, unicastPreload: mocks.unicastPreload };
});

vi.mock('../../network/peer.ts', () => ({
  broadcast: mocks.broadcast,
  safeSend: mocks.safeSend,
  sendToHost: mocks.sendToHost,
  isRemoteGuest: vi.fn(() => false),
  waitForGuestConnectionType: vi.fn(async () => 'local' as const),
}));

const { initPlayback } = await import('../playback.ts');
const { togglePlay } = await import('../transport.ts');

function item(queueItemId: string, name: string): PlaylistItem {
  return { queueItemId, type: 'file', name, title: name, videoId: null, playlistId: null };
}

function resident(
  queueItemId: string,
  indexHint: number,
  name: string,
  sessionId: number,
): ResidentFile {
  const blob = new File(['audio'], name, { type: 'audio/mpeg' });
  return {
    queueItemId,
    indexHint,
    name,
    sessionId,
    blob,
    mime: blob.type,
    size: blob.size,
  };
}

beforeEach(() => {
  resetState();
  bus.clear();
  clearAllManagedTimers();
  resetInboundRateLimit('host-1');
  setCurrentAudioBuffer(null);
  vi.clearAllMocks();
  mocks.play.mockResolvedValue(true);
  mocks.startHostFileAndBroadcastPlay.mockResolvedValue(true);
  mocks.finalizeGuestFile.mockResolvedValue(undefined);
  mocks.loadPreloadedTrack.mockResolvedValue(undefined);
  mocks.unicastFile.mockResolvedValue(undefined);
  mocks.unicastPreload.mockResolvedValue(undefined);
});

describe('PLAY/PAUSE queue identity guards', () => {
  const hostConn = { open: true, peer: 'host-1' } as DataConnection;

  it('does not replay a decoded buffer owned by another queue occurrence', async () => {
    setState('network.hostConn', hostConn);
    setState('playlist.items', [item(QID_A, 'a.mp3'), item(QID_B, 'b.mp3')]);
    setState('playlist.currentQueueItemId', QID_B);
    setState('files.current', resident(QID_A, 0, 'a.mp3', 1));
    setState('playback.lifecycle', PLAYBACK_STATE.READY);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    initPlayback();

    await handleData({ type: 'play', time: 12, queueItemId: QID_B, name: 'b.mp3' }, hostConn);

    expect(mocks.play).not.toHaveBeenCalled();
    expect(getState('playlist.currentQueueItemId')).toBe(QID_B);
  });

  it('drops a delayed PAUSE for the previous queue occurrence', async () => {
    setState('network.hostConn', hostConn);
    setState('playlist.items', [item(QID_A, 'a.mp3'), item(QID_B, 'b.mp3')]);
    setState('playlist.currentQueueItemId', QID_B);
    setPlaybackFilePlaying();
    initPlayback();

    await handleData({ type: 'pause', time: 33, queueItemId: QID_A, reason: 'pause' }, hostConn);

    expect(mocks.pause).not.toHaveBeenCalled();
    expect(getState('playlist.currentQueueItemId')).toBe(QID_B);
    expect(getState('player.pausedAt')).toBe(0);
  });

  it('tells the sync recorder each host PLAY and PAUSE it takes, and no late PAUSE', async () => {
    setState('network.hostConn', hostConn);
    setState('playlist.items', [item(QID_A, 'a.mp3'), item(QID_B, 'b.mp3')]);
    setState('playlist.currentQueueItemId', QID_B);
    const commands: unknown[] = [];
    bus.on('sync:diagnostic-standard-command', (command) => commands.push(command));
    initPlayback();

    await handleData(
      { type: MSG.PLAY, time: 12, queueItemId: QID_B, name: 'b.mp3', hostStartAt: 9_000 },
      hostConn,
    );
    await handleData({ type: MSG.PAUSE, time: 13, queueItemId: QID_B, reason: 'pause' }, hostConn);
    await handleData({ type: MSG.PAUSE, time: 40, queueItemId: QID_A, reason: 'pause' }, hostConn);
    await handleData(
      {
        type: MSG.PAUSE,
        time: 0,
        queueItemId: null,
        endOfPlaylist: true,
        reason: 'end-of-playlist',
      },
      hostConn,
    );

    expect(commands).toEqual([
      { trackKey: QID_B, playing: true, positionSeconds: 12, hostStartAtMs: 9_000 },
      { trackKey: QID_B, playing: false, positionSeconds: 13 },
      { trackKey: null, playing: false, positionSeconds: 0 },
    ]);
  });
});

describe('operator request queue identity guards', () => {
  it('drops delayed play, pause, seek, and skip requests for a previous occurrence', async () => {
    const opConn = { open: true, peer: 'op-1' } as DataConnection;
    const current = resident(QID_B, 1, 'b.mp3', 5);
    const peer: ConnectedPeer = {
      id: 'op-1',
      slot: 1,
      label: 'Operator',
      conn: opConn,
      isOp: true,
      roomCapabilities: administratorCapabilities(),
      preloadedQueueItemIds: new Set(),
      status: 'connected',
      isDataTarget: true,
      joinOrder: 1,
      connectionType: 'local',
      lastHeartbeat: 0,
    };
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[opConn.peer, opConn]]));
    setState('network.connectedPeers', [peer]);
    setState('playlist.items', [item(QID_A, 'a.mp3'), item(QID_B, 'b.mp3')]);
    setState('playlist.currentQueueItemId', QID_B);
    setState('files.current', current);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    setPlaybackFilePlaying();
    initPlayback();

    await handleData({ type: 'request-play', time: 4, queueItemId: QID_A }, opConn);
    await handleData({ type: 'request-pause', queueItemId: QID_A }, opConn);
    await handleData({ type: 'request-seek', time: 20, queueItemId: QID_A }, opConn);
    await handleData({ type: 'request-skip-time', sec: 10, queueItemId: QID_A }, opConn);

    expect(mocks.play).not.toHaveBeenCalled();
    expect(mocks.startHostFileAndBroadcastPlay).not.toHaveBeenCalled();
    expect(mocks.pause).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(getState('playlist.currentQueueItemId')).toBe(QID_B);
  });
});

describe('operator current-occurrence control boundary', () => {
  function arrangeOperatorHost(): DataConnection {
    const opConn = { open: true, peer: 'op-start' } as DataConnection;
    const current = resident(QID_B, 0, 'b.mp3', 5);
    const peer: ConnectedPeer = {
      id: opConn.peer,
      slot: 1,
      label: 'Operator',
      conn: opConn,
      isOp: true,
      roomCapabilities: administratorCapabilities(),
      preloadedQueueItemIds: new Set(),
      status: 'connected',
      isDataTarget: true,
      joinOrder: 1,
      connectionType: 'local',
      lastHeartbeat: 0,
    };
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[opConn.peer, opConn]]));
    setState('network.connectedPeers', [peer]);
    setState('playlist.items', [item(QID_B, 'b.mp3')]);
    setState('playlist.currentQueueItemId', QID_B);
    setState('files.current', current);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    setPlaybackFilePlaying();
    initPlayback();
    return opConn;
  }

  it('accepts a current-occurrence PAUSE from the exact active operator connection', async () => {
    const opConn = arrangeOperatorHost();

    await handleData({ type: MSG.REQUEST_PAUSE, queueItemId: QID_B }, opConn);

    expect(mocks.pause).toHaveBeenCalledOnce();
    expect(mocks.broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.PAUSE, queueItemId: QID_B, reason: 'pause' }),
    );
  });

  it('pauses the video, and nothing else, for a file PAUSE that meets YouTube', async () => {
    const opConn = arrangeOperatorHost();
    setPlaybackYouTubePlaying();
    const toggle = vi.fn();
    bus.on('youtube:toggle-play', toggle);

    await handleData({ type: MSG.REQUEST_PAUSE, queueItemId: QID_B }, opConn);
    await handleData({ type: MSG.REQUEST_PAUSE, queueItemId: QID_B }, opConn);

    expect(toggle.mock.calls).toEqual([[false], [false]]);
    expect(mocks.pause).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBe('youtube');
  });

  it('leaves a share alone and says why when an operator asks to pause or to move', async () => {
    const opConn = arrangeOperatorHost();
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');
    setState('player.pausedAt', 33);

    await handleData({ type: MSG.REQUEST_PAUSE, queueItemId: QID_B }, opConn);
    await handleData({ type: MSG.REQUEST_SEEK, time: 0, queueItemId: QID_B }, opConn);

    expect(mocks.pause).not.toHaveBeenCalled();
    expect(mocks.startHostFileAndBroadcastPlay).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(mocks.safeSend).toHaveBeenCalledExactlyOnceWith(opConn, {
      type: MSG.OPERATOR_TOAST,
      i18nKey: 'system_audio.sharing',
    });
    expect(getState('playback.mode')).toBe('system-audio');
    expect(getState('player.pausedAt')).toBe(33);
  });

  it.each([
    { type: 'youtube', request: { type: MSG.REQUEST_YOUTUBE_PLAY, needsVideo: true } },
    { type: 'file', request: { type: MSG.REQUEST_PLAY, time: 0 } },
  ] as const)(
    'asks the host for Play, not for the $type row again, from an operator device that plays nothing',
    ({ type, request }) => {
      setState('network.appRole', 'guest');
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      setState('network.isOperator', true);
      setState('network.standardRoomCapabilities', ['playback.control']);
      setState('playlist.items', [{ ...item(QID_A, 'a'), type }]);
      setState('playlist.currentQueueItemId', QID_A);

      togglePlay({ displayedPlaying: false });

      expect(mocks.sendToHost).toHaveBeenCalledExactlyOnceWith({ ...request, queueItemId: QID_A });
    },
  );

  it('answers Play for a file that already plays to the sender alone', async () => {
    const opConn = Object.assign(arrangeOperatorHost(), { send: vi.fn() });

    await handleData({ type: MSG.REQUEST_PLAY, time: 4, queueItemId: QID_B }, opConn);

    expect(mocks.startHostFileAndBroadcastPlay).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(mocks.safeSend).toHaveBeenCalledExactlyOnceWith(
      opConn,
      expect.objectContaining({ type: MSG.PLAY, queueItemId: QID_B, name: 'b.mp3' }),
    );
  });

  it('does not broadcast canonical PLAY when play returns false', async () => {
    const opConn = arrangeOperatorHost();
    setPlaybackFilePaused();
    mocks.startHostFileAndBroadcastPlay.mockResolvedValueOnce(false);

    await handleData({ type: MSG.REQUEST_PLAY, time: 4, queueItemId: QID_B }, opConn);

    expect(mocks.broadcast).not.toHaveBeenCalledWith(expect.objectContaining({ type: MSG.PLAY }));
  });

  it('contains a rejected play and does not broadcast canonical PLAY', async () => {
    const opConn = arrangeOperatorHost();
    setPlaybackFilePaused();
    mocks.startHostFileAndBroadcastPlay.mockRejectedValueOnce(new Error('source start failed'));

    await handleData({ type: MSG.REQUEST_PLAY, time: 4, queueItemId: QID_B }, opConn);

    expect(mocks.broadcast).not.toHaveBeenCalledWith(expect.objectContaining({ type: MSG.PLAY }));
  });

  it('delegates the operator occurrence fence to the canonical start kernel', async () => {
    const opConn = arrangeOperatorHost();
    setPlaybackFilePaused();

    await handleData({ type: MSG.REQUEST_PLAY, time: 4, queueItemId: QID_B }, opConn);
    expect(mocks.startHostFileAndBroadcastPlay).toHaveBeenCalledWith(
      expect.objectContaining({
        time: 4,
        queueItemId: QID_B,
        context: 'operator play request',
        shouldApply: expect.any(Function),
      }),
    );

    const options = mocks.startHostFileAndBroadcastPlay.mock.calls[0]?.[0] as
      { shouldApply?: () => boolean } | undefined;
    expect(options?.shouldApply?.()).toBe(true);
    setState('network.connectedPeers', []);
    expect(options?.shouldApply?.()).toBe(false);
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });
});

describe('storage completion identity', () => {
  const hostConn = { open: true, peer: 'host-1' } as DataConnection;

  function arrangeTransfer(): File {
    const file = new File(['audio'], 'b.mp3', { type: 'audio/mpeg' });
    setState('network.hostConn', hostConn);
    setState('playlist.items', [item(QID_A, 'a.mp3'), item(QID_B, 'b.mp3')]);
    setState('playlist.currentQueueItemId', QID_B);
    setState('transfer.localSessionId', 7);
    setState('transfer.meta', {
      name: 'b.mp3',
      type: 'file',
      queueItemId: QID_B,
      indexHint: 1,
      size: file.size,
      mime: file.type,
      sessionId: 7,
      total: 1,
    });
    setState('playback.lifecycle', PLAYBACK_STATE.DOWNLOADING);
    mocks.readStoredFile.mockResolvedValue(file);
    initPlayback();
    return file;
  }

  it('finalizes only the exact queue item and session from file-ready', async () => {
    const file = arrangeTransfer();

    bus.emit('storage:file-ready', 'b.mp3', 7, false, QID_B);

    await vi.waitFor(() => {
      expect(mocks.finalizeGuestFile).toHaveBeenCalledWith(file, QID_B, 7);
    });
    expect(mocks.readStoredFile).toHaveBeenCalledWith(QID_B, 'b.mp3', false, 7);
  });

  it('waits for the selected track when a completed file lost its queue identity, and drops that file by its stored name', async () => {
    const toast = await import('../../ui/toast.ts');
    const show = vi.spyOn(toast, 'showLoader');
    // The store keeps the name as it came, here with decomposed (NFD) Hangul.
    const decomposed = '밤의 드라이브.mp3'.normalize('NFD');
    arrangeTransfer();
    setState('transfer.meta', { ...getState('transfer.meta'), name: decomposed });
    setState('playlist.currentQueueItemId', QID_A);

    bus.emit('storage:file-ready', decomposed, 7, false, QID_B);

    await vi.waitFor(() => {
      expect(show).toHaveBeenCalledWith(true, 'Waiting for track...');
    });
    expect(mocks.cleanupStoredFile).toHaveBeenCalledWith(QID_B, decomposed, false, 7);
    show.mockRestore();
  });

  it('drops a file-ready completion for a superseded session', async () => {
    arrangeTransfer();

    bus.emit('storage:file-ready', 'b.mp3', 6, false, QID_B);
    await Promise.resolve();

    expect(mocks.readStoredFile).not.toHaveBeenCalled();
    expect(mocks.finalizeGuestFile).not.toHaveBeenCalled();
  });
});

describe('preload and late-join resident identity', () => {
  it.each([
    ['orchestrator:peer-joined', false],
    ['orchestrator:peer-data-target-ready', false],
    ['orchestrator:peer-joined', true],
    ['orchestrator:peer-data-target-ready', true],
  ] as const)(
    'bootstraps the next file while YouTube is current via %s (stale current resident: %s)',
    async (event, staleCurrent) => {
      const conn = {
        open: true,
        peer: 'guest-youtube',
        send: vi.fn(),
      } as unknown as DataConnection;
      const ready = resident(QID_B, 1, 'next.mp3', 12);
      setState('playlist.items', [
        { ...item(QID_A, 'Current YouTube'), type: 'youtube', videoId: 'dQw4w9WgXcQ' },
        item(QID_B, ready.name),
      ]);
      setState('playlist.currentQueueItemId', QID_A);
      // Even a stale file resident with this same occurrence ID is not the
      // selected YouTube media and must never be bootstrapped as a file.
      if (staleCurrent) setState('files.current', resident(QID_A, 0, 'stale.mp3', 11));
      setState('preload.ready', ready);
      setState('preload.nextQueueItemId', QID_B);
      setState('preload.activeTarget', { ...ready, total: 1 });
      setState('network.connectedPeers', [
        {
          id: conn.peer,
          slot: 1,
          label: 'Guest',
          conn,
          isOp: false,
          preloadedQueueItemIds: new Set(),
          status: 'connected',
          isDataTarget: true,
          joinOrder: 1,
          connectionType: 'local',
          lastHeartbeat: 0,
        },
      ]);
      initPlayback();

      bus.emit(event, conn.peer);

      await vi.waitFor(() =>
        expect(mocks.unicastPreload).toHaveBeenCalledWith(conn, ready.blob, QID_B, ready.sessionId),
      );
      expect(mocks.unicastFile).not.toHaveBeenCalled();
      expect(conn.send).not.toHaveBeenCalled();
      expect(mocks.play).not.toHaveBeenCalled();
      expect(mocks.pause).not.toHaveBeenCalled();
      expect(getState('playlist.currentQueueItemId')).toBe(QID_A);
      expect(getState('preload.ready')).toBe(ready);
    },
  );

  it('sends a newcomer of a system audio share the next file but not the parked one', async () => {
    const conn = { open: true, peer: 'share-guest', send: vi.fn() } as unknown as DataConnection;
    const current = resident(QID_A, 0, 'current.mp3', 11);
    const ready = resident(QID_B, 1, 'next.mp3', 12);
    setState('playlist.items', [item(QID_A, current.name), item(QID_B, ready.name)]);
    setState('playlist.currentQueueItemId', QID_A);
    setState('files.current', current);
    setState('preload.ready', ready);
    setState('network.connectedPeers', [
      {
        id: conn.peer,
        slot: 1,
        label: 'Guest',
        conn,
        isOp: false,
        preloadedQueueItemIds: new Set(),
        status: 'connected',
        isDataTarget: true,
        joinOrder: 1,
        connectionType: 'local',
        lastHeartbeat: 0,
      },
    ]);
    initPlayback();
    claimPlaybackOwner('system-audio');
    bus.emit('orchestrator:peer-joined', conn.peer);
    await vi.waitFor(() => expect(mocks.unicastPreload).toHaveBeenCalledOnce());
    expect(mocks.unicastFile).not.toHaveBeenCalled();
    expect(mocks.rememberMissedCurrentFile).toHaveBeenCalledExactlyOnceWith(conn);

    // A transfer that waits for its route when the share starts stops as well.
    setPlaybackIdle();
    bus.emit('orchestrator:peer-joined', conn.peer);
    await vi.waitFor(() => expect(mocks.unicastFile).toHaveBeenCalledOnce());
    const { isSourceCurrent } = mocks.unicastFile.mock.calls[0]![4] as {
      isSourceCurrent: () => boolean;
    };
    expect(isSourceCurrent()).toBe(true);
    claimPlaybackOwner('system-audio');
    expect(isSourceCurrent()).toBe(false);
  });

  it('routes a late ninth local guest through R2', async () => {
    resetFileDeliveryPolicies();
    setState('network.sessionCode', '246810');
    const current = resident(QID_A, 0, 'current.mp3', 31);
    setState('playlist.items', [item(QID_A, current.name)]);
    setState('playlist.currentQueueItemId', QID_A);
    setState('files.current', current);
    setState('transfer.currentSessionId', 31);
    const guest = (index: number): ConnectedPeer => {
      const id = `late-room-guest-${index}`;
      return {
        id,
        slot: index,
        label: id,
        conn: { open: true, peer: id, send: vi.fn() } as unknown as DataConnection,
        isOp: false,
        preloadedQueueItemIds: new Set(),
        status: 'connected',
        isDataTarget: true,
        joinOrder: index,
        connectionType: 'local',
        lastHeartbeat: 0,
      };
    };
    const firstEight = Array.from({ length: 8 }, (_, index) => guest(index + 1));
    setState('network.connectedPeers', firstEight);
    expect(freezeFileDeliveryMode(31)).toBe('direct-local');
    // ICE has already classified the ninth guest as local. The room size alone
    // routes it (guests stopped advertising R2 support in old-version removal
    // train 2, OV-F06).
    const ninth = guest(9);
    setState('network.connectedPeers', [...firstEight, ninth]);
    initPlayback();

    bus.emit('orchestrator:peer-joined', ninth.id);

    await vi.waitFor(() =>
      expect(mocks.safeSend).toHaveBeenCalledWith(
        ninth.conn,
        expect.objectContaining({
          type: MSG.FILE_PREPARE,
          queueItemId: QID_A,
          sessionId: 31,
          delivery: 'r2',
        }),
      ),
    );
    expect(mocks.safeSend).not.toHaveBeenCalledWith(
      ninth.conn,
      expect.objectContaining({ type: MSG.REMOTE_FILE_UNAVAILABLE }),
    );
    expect(mocks.unicastFile).not.toHaveBeenCalled();
  });

  it.each(['no-selection', 'missing-item'] as const)(
    'retains the late-join bootstrap guard for %s',
    async (selection) => {
      const conn = { open: true, peer: 'guest-unselected' } as DataConnection;
      const ready = resident(QID_B, 1, 'next.mp3', 12);
      setState('playlist.items', [item(QID_B, ready.name)]);
      setState('playlist.currentQueueItemId', selection === 'missing-item' ? QID_A : null);
      setState('preload.ready', ready);
      setState('network.connectedPeers', [
        {
          id: conn.peer,
          slot: 1,
          label: 'Guest',
          conn,
          isOp: false,
          preloadedQueueItemIds: new Set(),
          status: 'connected',
          isDataTarget: true,
          joinOrder: 1,
          connectionType: 'local',
          lastHeartbeat: 0,
        },
      ]);
      initPlayback();

      bus.emit('orchestrator:peer-joined', conn.peer);
      await Promise.resolve();

      expect(mocks.unicastFile).not.toHaveBeenCalled();
      expect(mocks.unicastPreload).not.toHaveBeenCalled();
    },
  );

  it('activates only a preload resident with the requested queue identity', async () => {
    const ready = resident(QID_B, 1, 'b.mp3', 9);
    setState('playlist.items', [item(QID_A, 'a.mp3'), item(QID_B, 'b.mp3')]);
    setState('playlist.currentQueueItemId', QID_B);
    setState('preload.ready', ready);
    initPlayback();

    bus.emit('storage:use-preloaded', QID_B, 'b.mp3', 9);

    await vi.waitFor(() => {
      expect(mocks.loadPreloadedTrack).toHaveBeenCalledWith(QID_B, expect.any(Number), undefined);
    });
  });

  it('unicasts current and preload residents with their own queue IDs', async () => {
    const conn = { open: true, peer: 'guest-1' } as DataConnection;
    const current = resident(QID_B, 1, 'b.mp3', 11);
    const ready = resident(QID_C, 2, 'c.mp3', 12);
    const peer: ConnectedPeer = {
      id: 'guest-1',
      slot: 1,
      label: 'Guest 1',
      conn,
      isOp: false,
      preloadedQueueItemIds: new Set(),
      status: 'connected',
      isDataTarget: true,
      joinOrder: 1,
      connectionType: 'local',
      lastHeartbeat: 0,
    };
    setState('playlist.items', [item(QID_A, 'a.mp3'), item(QID_B, 'b.mp3'), item(QID_C, 'c.mp3')]);
    setState('playlist.currentQueueItemId', QID_B);
    setState('files.current', current);
    setState('preload.ready', ready);
    setState('network.connectedPeers', [peer]);
    initPlayback();

    bus.emit('orchestrator:peer-joined', 'guest-1');

    await vi.waitFor(() => {
      expect(mocks.unicastFile).toHaveBeenCalled();
      expect(mocks.unicastPreload).toHaveBeenCalledWith(conn, ready.blob, QID_C, 12);
    });
    expect(mocks.unicastFile).toHaveBeenCalledWith(
      conn,
      current.blob,
      0,
      11,
      expect.objectContaining({ queueItemId: QID_B }),
    );
  });
});
