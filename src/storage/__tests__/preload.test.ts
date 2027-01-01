/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  GUEST_FILE_ROUTE_WAIT_TIMEOUT_MS,
  MSG,
  PLAYBACK_STATE,
  CHUNK_SIZE,
  LOAD_SOURCE,
  TRANSFER_STATE,
} from '../../core/constants.ts';
import { resetState, getState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { handleData } from '../../network/protocol.ts';
import { LinkLiveness } from '../../network/transport/link-liveness.ts';
import { arrivingNextTrackId } from '../arriving-next-track.ts';
import {
  cancelPreloadTransfer,
  getPreloadMemoryStats,
  initPreload,
  schedulePreload,
  unicastPreload,
} from '../preload.ts';
import { claimPlaybackOwner } from '../../player/ownership.ts';
import { setRepeatMode, setShuffle } from '../../player/playlist.ts';
import { markTrackFailed } from '../../player/_state.ts';
import {
  freezeFileDeliveryMode,
  resetFileDeliveryPolicies,
} from '../../share/file-delivery-policy.ts';
import type {
  ConnectedPeer,
  DataConnection,
  PlaylistItem,
  RoomContext,
} from '../../types/index.ts';
import { showLoader } from '../../ui/toast.ts';
import * as r2Client from '../../share/r2-client.ts';
import * as remoteShare from '../../share/remote-share.ts';

const storageMocks = vi.hoisted(() => ({
  readStoredFile: vi.fn(),
  postCommand: vi.fn(),
}));
const proRoomMocks = vi.hoisted(() => ({
  preloadFile: vi.fn(),
  hasPreloadedFile: vi.fn(),
  cancelPreload: vi.fn(),
}));

const Q0 = '00000000-0000-4000-8000-000000000001';
const Q1 = '00000000-0000-4000-8000-000000000002';
const Q2 = '00000000-0000-4000-8000-000000000003';
let queueSequence = 10;
const nextQueueItemId = () =>
  `00000000-0000-4000-8000-${String(queueSequence++).padStart(12, '0')}`;

function connectedPeer(
  conn: DataConnection,
  overrides: Partial<ConnectedPeer> = {},
): ConnectedPeer {
  const joinOrder = overrides.joinOrder ?? 1;
  return {
    id: conn.peer,
    slot: joinOrder,
    label: conn.peer,
    conn,
    isOp: false,
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: true,
    joinOrder,
    connectionType: 'local',
    lastHeartbeat: 0,
    ...overrides,
  };
}

vi.mock('../storage.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../storage.ts')>();
  storageMocks.postCommand.mockImplementation(actual.postCommand);
  return {
    ...actual,
    readStoredFile: storageMocks.readStoredFile,
    postCommand: storageMocks.postCommand,
  };
});

vi.mock('../../pro-room/media-hooks.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pro-room/media-hooks.ts')>();
  return {
    ...actual,
    preloadProRoomPlaylistFile: proRoomMocks.preloadFile,
    hasProRoomPlaylistFilePreload: proRoomMocks.hasPreloadedFile,
    cancelProRoomPlaylistFilePreload: proRoomMocks.cancelPreload,
  };
});

beforeEach(() => {
  resetState();
  resetFileDeliveryPolicies();
  bus.clear();
  storageMocks.readStoredFile.mockReset();
  storageMocks.readStoredFile.mockResolvedValue(null);
  storageMocks.postCommand.mockClear();
  proRoomMocks.preloadFile.mockReset();
  proRoomMocks.hasPreloadedFile.mockReset();
  proRoomMocks.hasPreloadedFile.mockReturnValue(false);
  proRoomMocks.cancelPreload.mockReset();
  queueSequence = 10;
});

afterEach(() => {
  showLoader(false);
  clearAllManagedTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ─── schedulePreload ─────────────────────────────────────────────────

describe('schedulePreload', () => {
  it('can be called without error', () => {
    expect(() => schedulePreload()).not.toThrow();
  });

  it('does not crash when playlist is empty', () => {
    // playlist.items defaults to [] in initial state
    expect(getState('playlist.items')).toEqual([]);
    expect(() => schedulePreload()).not.toThrow();
  });

  it('warms the next PRO file from R2 on this participant without sending any frame', async () => {
    vi.useFakeTimers();
    const current = makeFileTrack('current.flac', Q0);
    const next = makeFileTrack('next.flac', Q1);
    const downloaded = new File(['persistent-r2'], 'next.flac', { type: 'audio/flac' });
    const conn = {
      open: true,
      peer: 'pro-member',
      send: vi.fn(),
    } as unknown as DataConnection;
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'participant-1',
      epoch: 2,
      snapshotRevision: 4,
      capabilities: ['playback.control'],
    });
    setState('playlist.items', [current, { ...next, file: undefined }]);
    setState('playlist.currentQueueItemId', Q0);
    setState('network.connectedPeers', [connectedPeer(conn)]);
    proRoomMocks.preloadFile.mockResolvedValueOnce(downloaded);

    schedulePreload(0);
    await vi.runOnlyPendingTimersAsync();
    await vi.waitFor(() => expect(getState('preload.isPreloading')).toBe(false));

    expect(proRoomMocks.preloadFile).toHaveBeenCalledWith(Q1);
    expect(getState('preload.isPreloading')).toBe(false);
    expect(getState('preload.nextQueueItemId')).toBe(Q1);
    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q1 });
    expect(getState('preload.ready')).toBeNull();
    // Every PRO member warms the same canonical object itself. Not even a
    // stale browser peer is told about it: no hint, no legacy chunk frames.
    expect(conn.send).not.toHaveBeenCalled();
  });

  it('does not download a PRO file that this participant gave up', async () => {
    vi.useFakeTimers();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 2,
      snapshotRevision: 4,
      capabilities: [],
    });
    setState('playlist.items', [
      makeFileTrack('current.flac', Q0),
      { ...makeFileTrack('given-up.flac', Q1), file: undefined },
      { ...makeFileTrack('after.flac', Q2), file: undefined },
    ]);
    setState('playlist.currentQueueItemId', Q0);
    markTrackFailed(`queue:${Q1}`);
    proRoomMocks.preloadFile.mockResolvedValue(new File(['r2'], 'after.flac'));

    schedulePreload(0);
    await vi.runOnlyPendingTimersAsync();

    expect(proRoomMocks.preloadFile.mock.calls).toEqual([[Q2]]);
  });

  it('clears a skipped PRO preload so the same target can be retried', async () => {
    vi.useFakeTimers();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'participant-1',
      epoch: 2,
      snapshotRevision: 4,
      capabilities: ['playback.control'],
    });
    setState('playlist.items', [
      makeFileTrack('current.flac', Q0),
      { ...makeFileTrack('next.flac', Q1), file: undefined },
    ]);
    setState('playlist.currentQueueItemId', Q0);
    proRoomMocks.preloadFile.mockResolvedValueOnce(null);

    schedulePreload(0);
    await vi.runOnlyPendingTimersAsync();
    await vi.waitFor(() => expect(getState('preload.isPreloading')).toBe(false));
    expect(getState('preload.nextQueueItemId')).toBeNull();
    expect(getState('preload.activeTarget')).toBeNull();

    const retry = new File(['retry'], 'next.flac', { type: 'audio/flac' });
    proRoomMocks.preloadFile.mockResolvedValueOnce(retry);
    schedulePreload(0);
    await vi.runOnlyPendingTimersAsync();
    await vi.waitFor(() => expect(getState('preload.isPreloading')).toBe(false));
    expect(proRoomMocks.preloadFile).toHaveBeenCalledTimes(2);
    expect(getState('preload.nextQueueItemId')).toBe(Q1);
  });

  it('restarts a completed PRO target after its cache entry was evicted', async () => {
    vi.useFakeTimers();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'participant-1',
      epoch: 2,
      snapshotRevision: 4,
      capabilities: ['playback.control'],
    });
    setState('playlist.items', [
      makeFileTrack('current.flac', Q0),
      { ...makeFileTrack('next.flac', Q1), file: undefined },
    ]);
    setState('playlist.currentQueueItemId', Q0);
    proRoomMocks.preloadFile.mockResolvedValue(
      new File(['cached'], 'next.flac', { type: 'audio/flac' }),
    );

    schedulePreload(0);
    await vi.runOnlyPendingTimersAsync();
    await vi.waitFor(() => expect(getState('preload.isPreloading')).toBe(false));
    expect(proRoomMocks.preloadFile).toHaveBeenCalledOnce();

    // Metadata remains, but the runtime's byte-limited LRU no longer owns the
    // bytes. A new schedule must verify residency and warm the target again.
    proRoomMocks.hasPreloadedFile.mockReturnValue(false);
    schedulePreload(0);
    await vi.runOnlyPendingTimersAsync();
    await vi.waitFor(() => expect(proRoomMocks.preloadFile).toHaveBeenCalledTimes(2));
  });

  it('restarts its own PRO preload when a host connection left from a Standard room clears', async () => {
    vi.useFakeTimers();
    initPreload();
    const staleHost = {
      open: true,
      peer: 'standard-host',
      send: vi.fn(),
    } as unknown as DataConnection;
    // A Standard guest's host connection can still be projected when the room
    // context turns PRO. The participant warms the next R2 object itself.
    setState('network.hostConn', staleHost);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 2,
      snapshotRevision: 4,
      capabilities: ['playback.control'],
    });
    setState('playlist.items', [
      makeFileTrack('current.flac', Q0),
      { ...makeFileTrack('next.flac', Q1), file: undefined },
    ]);
    setState('playlist.currentQueueItemId', Q0);
    let resolveFirstPreload: (file: File | null) => void = () => {};
    proRoomMocks.preloadFile
      .mockImplementationOnce(
        () =>
          new Promise<File | null>((resolve) => {
            resolveFirstPreload = resolve;
          }),
      )
      .mockResolvedValueOnce(new File(['next'], 'next.flac', { type: 'audio/flac' }));

    schedulePreload(0);
    await vi.runOnlyPendingTimersAsync();
    await vi.waitFor(() => expect(proRoomMocks.preloadFile).toHaveBeenCalledOnce());
    expect(getState('preload.isPreloading')).toBe(true);
    const firstSessionId = Number(getState('preload.activeTarget')?.sessionId);
    expect(firstSessionId).toBeGreaterThan(0);
    proRoomMocks.cancelPreload.mockClear();

    // The PRO projection clears the leftover connection. Its preload session
    // belongs to the old connection scope, so it is dropped and warmed again.
    setState('network.hostConn', null);
    expect(proRoomMocks.cancelPreload).toHaveBeenCalledOnce();
    await vi.runOnlyPendingTimersAsync();
    await vi.waitFor(() => expect(proRoomMocks.preloadFile).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(getState('preload.isPreloading')).toBe(false));

    // The dropped owner's late result cannot replace the new session.
    resolveFirstPreload(new File(['stale'], 'next.flac', { type: 'audio/flac' }));
    await vi.runOnlyPendingTimersAsync();
    const target = getState('preload.activeTarget');
    expect(target).toMatchObject({ queueItemId: Q1 });
    expect(Number(target?.sessionId)).toBeGreaterThan(firstSessionId);
    expect(getState('preload.nextQueueItemId')).toBe(Q1);
  });

  it('drops the previous room preload and warms again on entering another PRO room', async () => {
    vi.useFakeTimers();
    initPreload();
    setState('network.hostConn', null);
    setState('playlist.items', [
      makeFileTrack('current.flac', Q0),
      { ...makeFileTrack('next.flac', Q1), file: undefined },
    ]);
    setState('playlist.currentQueueItemId', Q0);
    proRoomMocks.preloadFile
      .mockImplementationOnce(() => new Promise<File | null>(() => {}))
      .mockResolvedValueOnce(new File(['next'], 'next.flac', { type: 'audio/flac' }));
    const proContext: RoomContext = {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 2,
      snapshotRevision: 4,
      capabilities: ['playback.control'],
    };

    // Entering a PRO room schedules this participant's own R2 preload.
    setState('room.context', proContext);
    await vi.runOnlyPendingTimersAsync();
    await vi.waitFor(() => expect(proRoomMocks.preloadFile).toHaveBeenCalledOnce());
    const firstSessionId = Number(getState('preload.activeTarget')?.sessionId);
    proRoomMocks.cancelPreload.mockClear();

    // Another persistent room owns its own preload scope, even for a queue
    // item id that looks the same.
    setState('room.context', { ...proContext, roomId: '000002' });
    expect(proRoomMocks.cancelPreload).toHaveBeenCalledOnce();
    await vi.runOnlyPendingTimersAsync();
    await vi.waitFor(() => expect(proRoomMocks.preloadFile).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(getState('preload.isPreloading')).toBe(false));
    expect(Number(getState('preload.activeTarget')?.sessionId)).toBeGreaterThan(firstSessionId);
  });

  it('keeps its R2 preload when only the obsolete PRO role label changes', async () => {
    vi.useFakeTimers();
    initPreload();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 2,
      snapshotRevision: 4,
      capabilities: ['playback.control'],
    });
    setState('network.hostConn', null);
    setState('playlist.items', [
      makeFileTrack('current.flac', Q0),
      { ...makeFileTrack('next.flac', Q1), file: undefined },
    ]);
    setState('playlist.currentQueueItemId', Q0);
    setState('network.connectedPeers', []);
    proRoomMocks.preloadFile.mockResolvedValue(
      new File(['next'], 'next.flac', { type: 'audio/flac' }),
    );
    schedulePreload(0);
    await vi.runOnlyPendingTimersAsync();
    await vi.waitFor(() => expect(getState('preload.isPreloading')).toBe(false));
    const preparedTarget = getState('preload.activeTarget');
    expect(preparedTarget).toMatchObject({ queueItemId: Q1 });

    setState('room.context', {
      ...getState('room.context'),
      role: 'coordinator',
      coordinatorId: null,
      epoch: 3,
    });
    expect(getState('preload.activeTarget')).toBe(preparedTarget);
    expect(getState('preload.nextQueueItemId')).toBe(Q1);
  });

  it('sends no PRO preload hint to an initial or promoted late peer', () => {
    initPreload();
    const conn = {
      open: true,
      peer: 'late-pro-member',
      send: vi.fn(),
    } as unknown as DataConnection;
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'participant-1',
      epoch: 2,
      snapshotRevision: 4,
      capabilities: ['playback.control'],
    });
    setState('network.connectedPeers', [connectedPeer(conn, { connectionType: 'remote' })]);
    setState('preload.nextQueueItemId', Q1);
    setState('preload.activeTarget', {
      queueItemId: Q1,
      indexHint: 1,
      name: 'next.flac',
      sessionId: 14,
    });

    bus.emit('orchestrator:peer-joined', conn.peer);
    bus.emit('orchestrator:peer-data-target-ready', conn.peer);

    // Late PRO participants warm the canonical object themselves.
    expect(conn.send).not.toHaveBeenCalled();
    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q1, sessionId: 14 });
  });
});

// ─── Initial Preload State ───────────────────────────────────────────

describe('initial preload state', () => {
  it('isPreloading is false', () => {
    expect(getState('preload.isPreloading')).toBe(false);
  });

  it('nextQueueItemId is null', () => {
    expect(getState('preload.nextQueueItemId')).toBeNull();
  });

  it('ready is null', () => {
    expect(getState('preload.ready')).toBeNull();
  });
});

describe('preload MIME preservation', () => {
  it('opens the preload storage slot with the PRELOAD_START MIME', async () => {
    vi.useFakeTimers();
    initPreload();
    const hostConn = { open: true, peer: 'host-mime', send: vi.fn() } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('network.sessionCode', '123456');
    setState('playlist.items', [makeFileTrack('concert.flac', Q0)]);

    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: 30,
        queueItemId: Q0,
        name: 'concert.flac',
        mime: 'audio/flac',
        total: 1,
        size: 3,
      },
      hostConn,
    );

    expect(storageMocks.postCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'STORAGE_START',
        queueItemId: Q0,
        filename: 'concert.flac',
        mime: 'audio/flac',
        isPreload: true,
        sessionId: 30,
      }),
    );

    setState('network.sessionCode', '');
    const { resetStoredFileAdmissionsForTests } = await import('../storage.ts');
    resetStoredFileAdmissionsForTests();
  });

  it('does not receive a file that this device gave up, and stays quiet about it', async () => {
    vi.useFakeTimers();
    initPreload();
    const hostConn = { open: true, peer: 'host-quiet', send: vi.fn() } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('network.sessionCode', '123456');
    setState('playlist.items', [makeFileTrack('good.mp3', Q0), makeFileTrack('bad.mp3', Q1)]);
    setState('playlist.currentQueueItemId', Q0);
    markTrackFailed(`queue:${Q1}`);
    const exact = { sessionId: 31, queueItemId: Q1 };

    await handleData(
      { type: MSG.PRELOAD_START, ...exact, name: 'bad.mp3', mime: 'audio/mpeg', total: 1, size: 3 },
      hostConn,
    );
    await handleData(
      { type: MSG.PRELOAD_CHUNK, ...exact, chunkIndex: 0, chunk: new Uint8Array(3) },
      hostConn,
    );
    await handleData({ type: MSG.PRELOAD_END, ...exact, name: 'bad.mp3' }, hostConn);
    await vi.advanceTimersByTimeAsync(40_000);

    expect(getState('preload.sessionState').get(31)).toMatchObject({ skipped: true });
    expect(getState('preload.activeTarget')).toBeNull();
    expect(storageMocks.postCommand).not.toHaveBeenCalled();
    expect(hostConn.send).not.toHaveBeenCalled();
    expect(document.getElementById('header-loader')?.classList.contains('show') ?? false).toBe(
      false,
    );
  });

  it('stores a decomposed (NFD) name as the host sent it', async () => {
    vi.useFakeTimers();
    initPreload();
    const hostConn = { open: true, peer: 'host-nfd', send: vi.fn() } as unknown as DataConnection;
    const decomposed = '밤의 드라이브.mp3'.normalize('NFD');
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('network.sessionCode', '123456');
    setState('playlist.items', [makeFileTrack(decomposed, Q0)]);

    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: 61,
        queueItemId: Q0,
        name: decomposed,
        mime: 'audio/mpeg',
        total: 1,
        size: 3,
      },
      hostConn,
    );

    expect(storageMocks.postCommand).toHaveBeenCalledWith(
      expect.objectContaining({ command: 'STORAGE_START', filename: decomposed }),
    );

    setState('network.sessionCode', '');
    const { resetStoredFileAdmissionsForTests } = await import('../storage.ts');
    resetStoredFileAdmissionsForTests();
  });

  it('says that a refused preload could not be loaded without the internal reason', async () => {
    vi.useFakeTimers();
    initPreload();
    const toast = vi.spyOn(await import('../../ui/toast.ts'), 'showToast');
    vi.spyOn(await import('../storage.ts'), 'admitIncomingStoredFile').mockImplementationOnce(
      () => {
        throw new Error('Audio requires about 900 MiB of decode memory');
      },
    );
    const hostConn = { open: true, peer: 'host-full', send: vi.fn() } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('playlist.items', [makeFileTrack('long.flac', Q0)]);

    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: 31,
        queueItemId: Q0,
        name: 'long.flac',
        mime: 'audio/flac',
        total: 1,
        size: 3,
      },
      hostConn,
    );

    expect(toast).toHaveBeenCalledExactlyOnceWith("Couldn't load the track");
  });

  it('names an arriving next track to the playlist and nothing to the header', async () => {
    vi.useFakeTimers();
    initPreload();
    const toast = await import('../../ui/toast.ts');
    const show = vi.spyOn(toast, 'showLoader');
    const notice = vi.spyOn(toast, 'showToast');
    const hostConn = {
      open: true,
      peer: 'host-silent-preload',
      send: vi.fn(),
    } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('playlist.items', [makeFileTrack('next.mp3', Q0)]);
    expect(arrivingNextTrackId()).toBeNull();

    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: 31,
        queueItemId: Q0,
        name: 'next.mp3',
        mime: 'audio/mpeg',
        total: 2,
        size: CHUNK_SIZE + 1,
      },
      hostConn,
    );
    expect(arrivingNextTrackId()).toBe(Q0);
    await handleData(
      {
        type: MSG.PRELOAD_CHUNK,
        sessionId: 31,
        queueItemId: Q0,
        chunkIndex: 0,
        chunk: new Uint8Array([1]),
      },
      hostConn,
    );
    await vi.advanceTimersByTimeAsync(14_999);
    expect(arrivingNextTrackId()).toBe(Q0);

    // No progress for 15 seconds ends the receive, and the row's ring with it.
    await vi.advanceTimersByTimeAsync(1);
    expect(arrivingNextTrackId()).toBeNull();
    expect(show).not.toHaveBeenCalled();
    expect(notice).not.toHaveBeenCalled();
  });

  it("leaves another operation's loader alone while the next track arrives and stalls", async () => {
    vi.useFakeTimers();
    initPreload();
    document.body.innerHTML = `
      <header id="main-header">
        <span id="header-loading-text"><span class="header-loading-text-content"></span></span>
        <span id="header-progress-bg"></span>
        <span id="header-progress"></span>
      </header>
    `;
    const hostConn = {
      open: true,
      peer: 'host-overlapping-loader',
      send: vi.fn(),
    } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('playlist.items', [makeFileTrack('next.mp3', Q0)]);
    showLoader(true, 'Current file transfer');
    setState('transfer.state', TRANSFER_STATE.RECEIVING);

    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: 32,
        queueItemId: Q0,
        name: 'next.mp3',
        mime: 'audio/mpeg',
        total: 2,
        size: CHUNK_SIZE + 1,
      },
      hostConn,
    );
    await handleData(
      {
        type: MSG.PRELOAD_CHUNK,
        sessionId: 32,
        queueItemId: Q0,
        chunkIndex: 0,
        chunk: new Uint8Array([1]),
      },
      hostConn,
    );
    await vi.advanceTimersByTimeAsync(15_000);

    expect(getState('preload.sessionState').get(32)?.skipped).toBe(true);
    expect(document.getElementById('main-header')?.classList.contains('loading')).toBe(true);
    expect(document.querySelector('.header-loading-text-content')?.textContent).toBe(
      'Current file transfer',
    );
  });
});

describe('preload receive buffer bounds', () => {
  it('clears high-water marks and reordered chunks on a direct room-code switch', async () => {
    initPreload();
    const hostConn = {
      open: true,
      peer: 'host-room-switch',
      send: vi.fn(),
    } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('playlist.items', [makeFileTrack('room-b.mp3', Q0)]);
    setState('network.sessionCode', '111111');

    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: 50,
        queueItemId: Q0,
        name: 'room-b.mp3',
        mime: 'audio/mpeg',
        total: 2,
        size: CHUNK_SIZE + 1,
      },
      hostConn,
    );
    // Chunk 1 ahead of chunk 0 waits in the admitted session's reorder buffer.
    await handleData(
      {
        type: MSG.PRELOAD_CHUNK,
        sessionId: 50,
        queueItemId: Q0,
        chunkIndex: 1,
        chunk: new Uint8Array([1]),
      },
      hostConn,
    );
    expect(getPreloadMemoryStats()).toMatchObject({
      reorderSessions: 1,
      reorderChunks: 1,
      latestSessionId: 50,
    });
    setState('preload.isPreloading', true);
    setState('preload.nextQueueItemId', Q0);

    setState('network.sessionCode', '222222');

    expect(getPreloadMemoryStats()).toMatchObject({
      reorderSessions: 0,
      reorderChunks: 0,
      latestSessionId: 0,
    });
    expect(getState('preload.isPreloading')).toBe(false);
    expect(getState('preload.nextQueueItemId')).toBeNull();

    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: 1,
        queueItemId: Q0,
        name: 'room-b.mp3',
        mime: 'audio/mpeg',
        total: 1,
        size: 1,
      },
      hostConn,
    );
    expect(storageMocks.postCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'STORAGE_START',
        sessionId: 1,
        queueItemId: Q0,
      }),
    );

    setState('network.sessionCode', '');
    const { resetStoredFileAdmissionsForTests } = await import('../storage.ts');
    resetStoredFileAdmissionsForTests();
  });

  // Survey OV-B04: since 8.11.23 (#410) PRELOAD_START travels on the ordered
  // bulk lane ahead of its chunks, so a chunk of a session this guest has not
  // admitted belongs to an older host or to an ignored or skipped START. It is
  // dropped, not held until a START that may never come.
  it('drops preload chunks of a session whose START has not arrived', async () => {
    vi.useFakeTimers();
    initPreload();
    const hostConn = { open: true, peer: 'host-early', send: vi.fn() } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('network.sessionCode', '123456');
    setState('playlist.items', [makeFileTrack('newest.mp3', Q0)]);

    for (let sessionId = 1; sessionId <= 5; sessionId++) {
      // Stay below the generic 60-frame peer burst. Unknown/pre-header chunks
      // deliberately do not receive the active-transfer rate-limit exemption.
      for (let index = 0; index < 11; index++) {
        await handleData(
          {
            type: MSG.PRELOAD_CHUNK,
            sessionId,
            queueItemId: Q0,
            chunkIndex: index,
            chunk: new Uint8Array([index]),
          },
          hostConn,
        );
      }
    }

    expect(getPreloadMemoryStats()).toMatchObject({
      reorderSessions: 0,
      reorderChunks: 0,
      reorderBytes: 0,
    });

    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: 5,
        queueItemId: Q0,
        name: 'newest.mp3',
        total: 11,
        size: 10 * CHUNK_SIZE + 1,
      },
      hostConn,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(getState('preload.sessionState').get(5)).toMatchObject({
      progress: 0,
      nextExpectedChunk: 0,
      finalized: false,
    });
    expect(storageMocks.postCommand).not.toHaveBeenCalledWith(
      expect.objectContaining({ command: 'STORAGE_WRITE', sessionId: 5 }),
    );

    setState('network.sessionCode', '');
    const { resetStoredFileAdmissionsForTests } = await import('../storage.ts');
    resetStoredFileAdmissionsForTests();
  });

  it('releases an admitted partial preload when no progress arrives', async () => {
    vi.useFakeTimers();
    initPreload();
    const hostConn = { open: true, peer: 'host-stall', send: vi.fn() } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('network.sessionCode', '123456');
    setState('playlist.items', [
      makeFileTrack('stalled.mp3', Q0),
      makeFileTrack('also-stalled.mp3', Q1),
    ]);

    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: 21,
        queueItemId: Q0,
        name: 'stalled.mp3',
        total: 1,
        size: 1,
      },
      hostConn,
    );
    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: 22,
        queueItemId: Q1,
        name: 'also-stalled.mp3',
        total: 1,
        size: 1,
      },
      hostConn,
    );
    const { storedFileAdmissionStatsForTests, resetStoredFileAdmissionsForTests } =
      await import('../storage.ts');
    expect(storedFileAdmissionStatsForTests()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sessionId: 21, phase: 'assembling' }),
        expect.objectContaining({ sessionId: 22, phase: 'assembling' }),
      ]),
    );

    await vi.advanceTimersByTimeAsync(30_000);
    expect(getState('preload.sessionState').get(21)?.skipped).toBe(true);
    expect(getState('preload.sessionState').get(22)?.skipped).toBe(true);
    expect(storedFileAdmissionStatsForTests()).toEqual([]);

    setState('network.sessionCode', '');
    resetStoredFileAdmissionsForTests();
  });

  it('gives an idle preload 30 s after PRELOAD_START and 15 s after each progress', async () => {
    vi.useFakeTimers();
    initPreload();
    const hostConn = {
      open: true,
      peer: 'host-deadline',
      send: vi.fn(),
    } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('network.sessionCode', '123456');
    setState('playlist.items', [makeFileTrack('idle.mp3', Q0), makeFileTrack('slow.mp3', Q1)]);
    const start = (sessionId: number, queueItemId: string, name: string) =>
      handleData(
        {
          type: MSG.PRELOAD_START,
          sessionId,
          queueItemId,
          name,
          total: 3,
          size: 2 * CHUNK_SIZE + 1,
        },
        hostConn,
      );

    await start(23, Q0, 'idle.mp3');
    await vi.advanceTimersByTimeAsync(29_999);
    expect(getState('preload.sessionState').get(23)?.skipped).toBe(false);
    expect(arrivingNextTrackId()).toBe(Q0);
    await vi.advanceTimersByTimeAsync(1);
    expect(getState('preload.sessionState').get(23)?.skipped).toBe(true);
    expect(arrivingNextTrackId()).toBeNull();

    await start(24, Q1, 'slow.mp3');
    await vi.advanceTimersByTimeAsync(10_000);
    await handleData(
      {
        type: MSG.PRELOAD_CHUNK,
        sessionId: 24,
        queueItemId: Q1,
        chunkIndex: 0,
        chunk: new Uint8Array([1]),
      },
      hostConn,
    );
    expect(getState('preload.sessionState').get(24)?.progress).toBe(1);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(getState('preload.sessionState').get(24)?.skipped).toBe(false);
    expect(arrivingNextTrackId()).toBe(Q1);
    await vi.advanceTimersByTimeAsync(1);
    expect(getState('preload.sessionState').get(24)?.skipped).toBe(true);
    expect(arrivingNextTrackId()).toBeNull();

    setState('network.sessionCode', '');
    const { resetStoredFileAdmissionsForTests } = await import('../storage.ts');
    resetStoredFileAdmissionsForTests();
  });
});

// ─── Shuffle end-of-pass preload ─────────────────────────────────────

function makeFileTrack(name: string, queueItemId = nextQueueItemId()): PlaylistItem {
  return {
    queueItemId,
    type: 'file',
    name,
    title: name,
    file: new File([new Uint8Array([1, 2, 3])], name, { type: 'audio/mpeg' }),
    videoId: null,
    playlistId: null,
  };
}

describe('preloadNextTrack shuffle target (SA-01)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Deterministic Fisher-Yates: random=0.99 → j===i every pass → order [0,1,2]
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    setState('playlist.items', [
      makeFileTrack('a.mp3'),
      makeFileTrack('b.mp3'),
      makeFileTrack('c.mp3'),
    ]);
  });

  it('does NOT stage a random preload at shuffle pass end with repeat OFF', async () => {
    setRepeatMode(0, false);
    setShuffle(true, false);
    setState('playlist.currentQueueItemId', getState('playlist.items')[2]!.queueItemId);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(600);

    // No preload target may be staged after a non-repeating shuffle pass ends.
    expect(getState('preload.nextQueueItemId')).toBeNull();
    expect(getState('preload.ready')).toBeNull();
    expect(getState('preload.isPreloading')).toBe(false);
  });

  it.each(['shuffle', 'sequential'] as const)(
    'passes over a file that is known not to play (%s)',
    async (order) => {
      const [first, second, third] = getState('playlist.items');
      setState('playlist.currentQueueItemId', first!.queueItemId);
      setRepeatMode(0, false);
      setShuffle(order === 'shuffle', false);
      markTrackFailed(`queue:${second!.queueItemId}`);

      schedulePreload(0);
      await vi.advanceTimersByTimeAsync(600);
      expect(getState('preload.ready')?.queueItemId).toBe(third!.queueItemId);

      markTrackFailed(`queue:${third!.queueItemId}`);
      schedulePreload(0);
      await vi.advanceTimersByTimeAsync(600);
      expect(getState('preload.nextQueueItemId')).toBeNull();
      expect(getState('preload.ready')).toBeNull();
    },
  );

  it('still preloads the shuffle-next mid-pass', async () => {
    setState('playlist.currentQueueItemId', getState('playlist.items')[0]!.queueItemId);
    setRepeatMode(0, false);
    setShuffle(true, false);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(600);

    expect(getState('preload.nextQueueItemId')).toBe(getState('playlist.items')[1]!.queueItemId);
    expect(getState('preload.ready')).not.toBeNull();
  });

  it('still preloads the wrap target at pass end with repeat ALL', async () => {
    setRepeatMode(1, false);
    setShuffle(true, false);
    setState('playlist.currentQueueItemId', getState('playlist.items')[2]!.queueItemId);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(600);

    expect(getState('preload.nextQueueItemId')).toBe(getState('playlist.items')[0]!.queueItemId);
    expect(getState('preload.ready')).not.toBeNull();
  });

  it('does not duplicate the current resident for repeat-one replay', async () => {
    const current = getState('playlist.items')[0]!;
    const currentFile = current.file!;
    setState('playlist.currentQueueItemId', current.queueItemId);
    setState('files.current', {
      queueItemId: current.queueItemId,
      indexHint: 0,
      name: currentFile.name,
      size: currentFile.size,
      mime: currentFile.type,
      sessionId: 7,
      blob: currentFile,
    });
    setRepeatMode(2, false);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(600);

    expect(getState('preload.nextQueueItemId')).toBeNull();
    expect(getState('preload.activeTarget')).toBeNull();
    expect(getState('preload.ready')).toBeNull();
    expect(getState('preload.isPreloading')).toBe(false);
  });
});

// ─── Per-peer backpressure exclusion ────────────────────────
//
// Pins the shared chunk-pump behavior in backgroundTransfer: one
// backpressure-stalled peer must neither stall the whole preload broadcast
// nor keep receiving chunks after timing out — it gets a targeted
// PRELOAD_ABORT and the session stays alive for everyone else.

/** Two chunks so progress beyond a stalled peer's first chunk is observable. */
function makeChunkyFileTrack(name: string, queueItemId = nextQueueItemId()): PlaylistItem {
  return {
    queueItemId,
    type: 'file',
    name,
    title: name,
    file: new File([new Uint8Array(CHUNK_SIZE + 16)], name, { type: 'audio/mpeg' }),
    videoId: null,
    playlistId: null,
  };
}

function makeBulkConn(peer: string, bufferedAmount = 0, readyState = 'open'): DataConnection {
  return {
    open: true,
    peer,
    send: vi.fn(),
    dataChannel: { readyState, bufferedAmount },
  } as unknown as DataConnection;
}

function connectBulkPeers(conns: DataConnection[]): void {
  setState(
    'network.connectedPeers',
    conns.map((conn, i) => connectedPeer(conn, { joinOrder: i + 1 })),
  );
  setState('network.activeHostConnByPeerId', new Map(conns.map((conn) => [conn.peer, conn])));
}

function msgsOf(conn: DataConnection, type: string): Array<Record<string, unknown>> {
  return (conn.send as ReturnType<typeof vi.fn>).mock.calls
    .map((c) => c[0] as Record<string, unknown>)
    .filter((m) => m.type === type);
}

describe('backgroundTransfer per-peer backpressure exclusion', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Sequential mode (decoupled from shuffle internals): current 0 → preload 1.
    setState('playlist.items', [makeFileTrack('now.mp3'), makeChunkyFileTrack('next.mp3')]);
    setState('playlist.currentQueueItemId', getState('playlist.items')[0]!.queueItemId);
    setState('playlist.repeatMode', 0);
    setState('playlist.isShuffle', false);
  });

  it('resolves a serialized preload target by stable queue identity after reorder', async () => {
    const now = makeFileTrack('now.mp3');
    const middle = makeChunkyFileTrack('middle.mp3');
    const target = makeChunkyFileTrack('target.mp3');
    setState('playlist.items', [now, middle, target]);
    setState('playlist.currentQueueItemId', now.queueItemId);

    const frozenConn = makeBulkConn('peer-frozen', 10 * 1024 * 1024);
    connectBulkPeers([frozenConn]);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(getState('preload.nextQueueItemId')).toBe(middle.queueItemId);

    // The successor snapshots target before awaiting the congested transfer.
    setState('playlist.currentQueueItemId', middle.queueItemId);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(1);

    // Reorder without changing the target occurrence or its File identity.
    // Drop future peers so the successor completes immediately once admitted.
    setState('playlist.items', [now, target, middle]);
    setState('network.connectedPeers', []);
    setState('network.activeHostConnByPeerId', new Map());
    await vi.advanceTimersByTimeAsync(31_000);

    expect(getState('preload.nextQueueItemId')).toBe(target.queueItemId);
    expect(getState('preload.activeTarget')).toMatchObject({
      queueItemId: target.queueItemId,
      indexHint: 1,
    });
    expect(getState('preload.ready')?.blob).toBe(target.file);
    expect(getState('preload.isPreloading')).toBe(false);
  });

  it('excludes a backpressure-stalled peer and keeps streaming to healthy peers', async () => {
    const healthyConn = makeBulkConn('peer-healthy', 0);
    const frozenConn = makeBulkConn('peer-frozen', 10 * 1024 * 1024); // frozen above 256KB limit
    connectBulkPeers([healthyConn, frozenConn]);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);

    const sid = getState('preload.sessionId');

    // Healthy peer reaches END while the stalled peer is still waiting for
    // its first chunk, well before the independent 30-second exclusion limit.
    expect(msgsOf(healthyConn, MSG.PRELOAD_START)).toHaveLength(1);
    expect(msgsOf(healthyConn, MSG.PRELOAD_CHUNK).map((message) => message.chunkIndex)).toEqual([
      0, 1,
    ]);
    expect(msgsOf(healthyConn, MSG.PRELOAD_END)).toHaveLength(1);
    expect(msgsOf(healthyConn, MSG.PRELOAD_ABORT)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_CHUNK)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_END)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_ABORT)).toHaveLength(0);
    expect(getState('preload.isPreloading')).toBe(true);

    await vi.advanceTimersByTimeAsync(35_000);

    // Frozen peer: header, then exactly ONE targeted ABORT for the live sid.
    // No chunks at all (the per-peer wait runs before the send, so a
    // non-draining channel is never flooded) and no END (END would arm the
    // guest's 10s deferred-END timer churn — ABORT is the teardown signal).
    expect(msgsOf(frozenConn, MSG.PRELOAD_START)).toHaveLength(1);
    const aborts = msgsOf(frozenConn, MSG.PRELOAD_ABORT);
    expect(aborts).toHaveLength(1);
    expect(aborts[0].sessionId).toBe(sid);
    expect(msgsOf(frozenConn, MSG.PRELOAD_CHUNK)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_END)).toHaveLength(0);
  });

  function withIceState(conn: DataConnection) {
    const pc: { connectionState: RTCPeerConnectionState } = { connectionState: 'connected' };
    Object.assign(conn, { peerConnection: pc, reportsIceRecovery: true });
    return pc;
  }

  /**
   * The same route under a real link-liveness owner, as a Standard-room
   * Cloudflare connection exposes it (Phase 4 C5-8): `state` is the owner's
   * connectionstatechange.
   */
  function withLinkLiveness(conn: DataConnection) {
    const pc = withIceState(conn);
    const route = pc as unknown as RTCPeerConnection;
    const liveness: LinkLiveness = new LinkLiveness(`preload-test-grace-${conn.peer}`, {
      route: () => route,
      open: () => conn.open,
      snapshot: () => ({
        original: route,
        side: undefined,
        channelsOpen: true,
        sideChannelDown: false,
        controlOpen: true,
      }),
      ping: () => undefined,
      close: () => liveness.stop(),
      changed: () => undefined,
      sideMayRestart: () => undefined,
      recovered: () => undefined,
    });
    liveness.binding = 'negotiation_preload_test_01';
    Object.assign(conn, { linkLiveness: liveness });
    return (state: RTCPeerConnectionState): void => {
      pc.connectionState = state;
      liveness.routeChanged(route);
    };
  }

  it('keeps a lane paused while its link owner holds the interruption through connecting (C5-8)', async () => {
    const healthyConn = makeBulkConn('peer-healthy');
    const flakyConn = makeBulkConn('peer-flaky', 10 * 1024 * 1024);
    const state = withLinkLiveness(flakyConn);
    connectBulkPeers([healthyConn, flakyConn]);
    initPreload();

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    const sessionId = getState('preload.sessionId');
    expect(msgsOf(healthyConn, MSG.PRELOAD_END)).toHaveLength(1);
    state('disconnected');
    await vi.advanceTimersByTimeAsync(500);
    expect(msgsOf(flakyConn, MSG.PRELOAD_ABORT)).toHaveLength(0);

    // The restart reads connecting and a selected-pair change reports
    // recovery; the owner still holds the interruption.
    state('connecting');
    (flakyConn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    bus.emit('network:peer-ice-recovered', flakyConn);
    await vi.advanceTimersByTimeAsync(100);
    expect(msgsOf(flakyConn, MSG.PRELOAD_START)).toHaveLength(1);

    state('connected');
    bus.emit('network:peer-ice-recovered', flakyConn);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(msgsOf(flakyConn, MSG.PRELOAD_START)).toEqual([
      expect.not.objectContaining({ restart: true }),
      expect.objectContaining({ sessionId, restart: true }),
    ]);
    expect(msgsOf(flakyConn, MSG.PRELOAD_CHUNK).map((message) => message.chunkIndex)).toEqual([
      0, 1,
    ]);
    expect(msgsOf(flakyConn, MSG.PRELOAD_END)).toHaveLength(1);
    expect(msgsOf(flakyConn, MSG.PRELOAD_ABORT)).toHaveLength(0);
  });

  it('pauses an ICE-interrupted lane and restarts it when the exact connection recovers', async () => {
    const healthyConn = makeBulkConn('peer-healthy');
    const flakyConn = makeBulkConn('peer-flaky', 10 * 1024 * 1024);
    const pc = withIceState(flakyConn);
    connectBulkPeers([healthyConn, flakyConn]);
    initPreload();

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    const sessionId = getState('preload.sessionId');
    expect(msgsOf(healthyConn, MSG.PRELOAD_END)).toHaveLength(1);
    pc.connectionState = 'disconnected';
    await vi.advanceTimersByTimeAsync(500);
    expect(msgsOf(flakyConn, MSG.PRELOAD_ABORT)).toHaveLength(0);

    // A recovery report while the route is still down keeps the lane paused.
    bus.emit('network:peer-ice-recovered', flakyConn);
    await vi.advanceTimersByTimeAsync(100);
    expect(msgsOf(flakyConn, MSG.PRELOAD_START)).toHaveLength(1);

    pc.connectionState = 'connected';
    (flakyConn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    bus.emit('network:peer-ice-recovered', flakyConn);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(msgsOf(flakyConn, MSG.PRELOAD_START)).toEqual([
      expect.not.objectContaining({ restart: true }),
      expect.objectContaining({ sessionId, restart: true }),
    ]);
    expect(msgsOf(flakyConn, MSG.PRELOAD_CHUNK).map((message) => message.chunkIndex)).toEqual([
      0, 1,
    ]);
    expect(msgsOf(flakyConn, MSG.PRELOAD_END)).toHaveLength(1);
    expect(msgsOf(flakyConn, MSG.PRELOAD_ABORT)).toHaveLength(0);
  });

  it('sends a paused lane its deferred abort when the streaming preload is cancelled', async () => {
    const frozenConn = makeBulkConn('peer-frozen', 10 * 1024 * 1024);
    const flakyConn = makeBulkConn('peer-flaky', 10 * 1024 * 1024);
    const pc = withIceState(flakyConn);
    connectBulkPeers([frozenConn, flakyConn]);
    initPreload();

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    const sessionId = getState('preload.sessionId');
    pc.connectionState = 'disconnected';
    await vi.advanceTimersByTimeAsync(500);
    expect(msgsOf(flakyConn, MSG.PRELOAD_ABORT)).toHaveLength(0);

    // The frozen sibling keeps the owner streaming, so its cancellation owes both aborts.
    cancelPreloadTransfer();
    expect(msgsOf(flakyConn, MSG.PRELOAD_ABORT)).toEqual([expect.objectContaining({ sessionId })]);
    expect(msgsOf(frozenConn, MSG.PRELOAD_ABORT)).toEqual([expect.objectContaining({ sessionId })]);

    pc.connectionState = 'connected';
    bus.emit('network:peer-ice-recovered', flakyConn);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(msgsOf(flakyConn, MSG.PRELOAD_START)).toHaveLength(1);
    expect(msgsOf(flakyConn, MSG.PRELOAD_ABORT)).toHaveLength(1);
  });

  it('aborts only unfinished peers when a partly completed preload is cancelled', async () => {
    const healthyConn = makeBulkConn('peer-healthy');
    const frozenConn = makeBulkConn('peer-frozen', 10 * 1024 * 1024);
    connectBulkPeers([healthyConn, frozenConn]);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    const sessionId = getState('preload.sessionId');
    const queueItemId = getState('playlist.items')[1]!.queueItemId;
    expect(msgsOf(healthyConn, MSG.PRELOAD_END)).toHaveLength(1);

    cancelPreloadTransfer();
    (frozenConn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(msgsOf(healthyConn, MSG.PRELOAD_END)).toEqual([
      expect.objectContaining({ queueItemId, sessionId }),
    ]);
    expect(msgsOf(healthyConn, MSG.PRELOAD_ABORT)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_ABORT)).toEqual([
      expect.objectContaining({ queueItemId, sessionId }),
    ]);
    expect(msgsOf(frozenConn, MSG.PRELOAD_CHUNK)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_END)).toHaveLength(0);
  });

  it('settles skipped peers immediately and never aborts them after cancellation', async () => {
    const skippedConn = makeBulkConn('peer-skipped');
    const frozenConn = makeBulkConn('peer-frozen', 10 * 1024 * 1024);
    connectBulkPeers([skippedConn, frozenConn]);
    const queueItemId = getState('playlist.items')[1]!.queueItemId;
    setState(
      'network.connectedPeers',
      getState('network.connectedPeers').map((peer) =>
        peer.id === skippedConn.peer
          ? { ...peer, preloadedQueueItemIds: new Set([queueItemId]) }
          : peer,
      ),
    );

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    const sessionId = getState('preload.sessionId');

    expect(msgsOf(skippedConn, MSG.PRELOAD_START)).toEqual([
      expect.objectContaining({ queueItemId, sessionId, skipped: true }),
    ]);
    expect(msgsOf(skippedConn, MSG.PRELOAD_END)).toHaveLength(1);
    expect(msgsOf(skippedConn, MSG.PRELOAD_CHUNK)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_END)).toHaveLength(0);

    cancelPreloadTransfer();
    await vi.advanceTimersByTimeAsync(100);

    expect(msgsOf(skippedConn, MSG.PRELOAD_ABORT)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_ABORT)).toHaveLength(1);
  });

  it('preserves a completed peer when another peer encounters a later source read failure', async () => {
    const healthyConn = makeBulkConn('peer-healthy');
    const frozenConn = makeBulkConn('peer-frozen', 10 * 1024 * 1024);
    connectBulkPeers([healthyConn, frozenConn]);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    const sessionId = getState('preload.sessionId');
    const target = getState('playlist.items')[1]!;
    expect(msgsOf(healthyConn, MSG.PRELOAD_END)).toHaveLength(1);

    const failedSlice = new Blob();
    vi.spyOn(failedSlice, 'arrayBuffer').mockRejectedValue(
      new Error('Source storage became unavailable'),
    );
    vi.spyOn(target.file!, 'slice').mockReturnValue(failedSlice);
    (frozenConn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(msgsOf(healthyConn, MSG.PRELOAD_END)).toEqual([
      expect.objectContaining({ queueItemId: target.queueItemId, sessionId }),
    ]);
    expect(msgsOf(healthyConn, MSG.PRELOAD_ABORT)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_ABORT)).toEqual([
      expect.objectContaining({ queueItemId: target.queueItemId, sessionId }),
    ]);
    expect(msgsOf(frozenConn, MSG.PRELOAD_CHUNK)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_END)).toHaveLength(0);
    expect(getState('preload.isPreloading')).toBe(false);
  });

  it('preserves completed peers while a successor waits for the remaining transfer', async () => {
    const healthyConn = makeBulkConn('peer-healthy');
    const frozenConn = makeBulkConn('peer-frozen', 10 * 1024 * 1024);
    connectBulkPeers([healthyConn, frozenConn]);
    const target = getState('playlist.items')[1]!;
    const successor = makeChunkyFileTrack('successor.mp3');
    setState('playlist.items', [...getState('playlist.items'), successor]);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    const firstSessionId = getState('preload.sessionId');
    expect(msgsOf(healthyConn, MSG.PRELOAD_END)).toHaveLength(1);

    setState('playlist.currentQueueItemId', target.queueItemId);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(getState('preload.sessionId')).toBe(firstSessionId);
    expect(msgsOf(healthyConn, MSG.PRELOAD_START)).toHaveLength(1);

    (frozenConn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(msgsOf(healthyConn, MSG.PRELOAD_END)).toEqual([
      expect.objectContaining({ queueItemId: target.queueItemId, sessionId: firstSessionId }),
      expect.objectContaining({ queueItemId: successor.queueItemId }),
    ]);
    expect(msgsOf(healthyConn, MSG.PRELOAD_ABORT)).toHaveLength(0);
    expect(msgsOf(frozenConn, MSG.PRELOAD_END)).toHaveLength(2);
    expect(msgsOf(frozenConn, MSG.PRELOAD_ABORT)).toHaveLength(0);
    expect(getState('preload.ready')?.queueItemId).toBe(successor.queueItemId);
  });

  /** Mirror loadPreloadedTrack's atomic cache-to-current promotion. */
  function promoteReadyPreload(): void {
    const ready = getState('preload.ready')!;
    setState('playlist.currentQueueItemId', ready.queueItemId);
    setState('files.current', ready);
    setState('preload.ready', null);
    setState('preload.activeTarget', null);
    setState('preload.nextQueueItemId', null);
  }

  it('preloads the track after next to finished peers while a slow one still receives the current', async () => {
    const healthyConn = makeBulkConn('peer-healthy');
    const slowConn = makeBulkConn('peer-slow', 10 * 1024 * 1024);
    connectBulkPeers([healthyConn, slowConn]);
    const current = getState('playlist.items')[1]!;
    const successor = makeChunkyFileTrack('successor.mp3');
    setState('playlist.items', [...getState('playlist.items'), successor]);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    const currentSessionId = getState('preload.sessionId');
    promoteReadyPreload();
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(500);

    expect(msgsOf(healthyConn, MSG.PRELOAD_END).map((m) => m.queueItemId)).toEqual([
      current.queueItemId,
      successor.queueItemId,
    ]);
    expect(getState('preload.ready')?.queueItemId).toBe(successor.queueItemId);
    // The slow peer keeps its current file and hears nothing of the successor yet.
    expect(msgsOf(slowConn, MSG.PRELOAD_START)).toEqual([
      expect.objectContaining({
        queueItemId: current.queueItemId,
        sessionId: currentSessionId,
      }),
    ]);

    (slowConn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(1_000);
    const slowFrames = (slowConn.send as ReturnType<typeof vi.fn>).mock.calls.map(
      ([message]) => message as { type: string; queueItemId: string },
    );
    expect(slowFrames.map(({ type, queueItemId }) => [type, queueItemId])).toEqual(
      [current, successor].flatMap(({ queueItemId }) => [
        [MSG.PRELOAD_START, queueItemId],
        [MSG.PRELOAD_CHUNK, queueItemId],
        [MSG.PRELOAD_CHUNK, queueItemId],
        [MSG.PRELOAD_END, queueItemId],
      ]),
    );
    expect(getState('preload.isPreloading')).toBe(false);
  });

  it('ends the slow lane of a track that the host has already left', async () => {
    const slowConn = makeBulkConn('peer-slow', 10 * 1024 * 1024);
    connectBulkPeers([slowConn]);
    const left = getState('playlist.items')[1]!;
    const successor = makeChunkyFileTrack('successor.mp3');
    setState('playlist.items', [...getState('playlist.items'), successor]);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    promoteReadyPreload();
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    promoteReadyPreload();
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(msgsOf(slowConn, MSG.PRELOAD_ABORT)).toEqual([
      expect.objectContaining({ queueItemId: left.queueItemId }),
    ]);

    (slowConn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(msgsOf(slowConn, MSG.PRELOAD_CHUNK).map((m) => m.queueItemId)).toEqual([
      successor.queueItemId,
      successor.queueItemId,
    ]);
  });

  it.each([false, true])(
    'cancels every running lane at once (current kept: %s)',
    async (preserveCurrent) => {
      const slowConn = makeBulkConn('peer-slow', 10 * 1024 * 1024);
      const slowNextConn = makeBulkConn('peer-slow-next');
      connectBulkPeers([slowConn, slowNextConn]);
      const current = getState('playlist.items')[1]!;
      const successor = makeChunkyFileTrack('successor.mp3');
      setState('playlist.items', [...getState('playlist.items'), successor]);

      schedulePreload(0);
      await vi.advanceTimersByTimeAsync(100);
      promoteReadyPreload();
      (slowNextConn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount =
        10 * 1024 * 1024;
      schedulePreload(0);
      await vi.advanceTimersByTimeAsync(100);
      cancelPreloadTransfer(undefined, preserveCurrent);

      expect(msgsOf(slowNextConn, MSG.PRELOAD_ABORT)).toEqual([
        expect.objectContaining({ queueItemId: successor.queueItemId }),
      ]);
      (slowConn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
      (slowNextConn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
      await vi.advanceTimersByTimeAsync(1_000);
      expect(msgsOf(slowNextConn, MSG.PRELOAD_END).map((m) => m.queueItemId)).toEqual([
        current.queueItemId,
      ]);
      expect(msgsOf(slowConn, MSG.PRELOAD_END).map((m) => m.queueItemId)).toEqual(
        preserveCurrent ? [current.queueItemId] : [],
      );
    },
  );

  it('does not hold direct peers back for an upload to remote ones', async () => {
    const upload = vi
      .spyOn(remoteShare, 'preloadRemoteFileIfNeeded')
      .mockReturnValue(new Promise(() => undefined));
    const conn = makeBulkConn('peer-direct');
    connectBulkPeers([conn]);
    const next = getState('playlist.items')[1]!;
    const successor = makeChunkyFileTrack('successor.mp3');
    setState('playlist.items', [...getState('playlist.items'), successor]);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    // Moving on without the preload keeps its session out of files.current.
    setState('playlist.currentQueueItemId', next.queueItemId);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(500);

    expect(upload).toHaveBeenCalledTimes(2);
    expect(msgsOf(conn, MSG.PRELOAD_END).map((m) => m.queueItemId)).toEqual([
      next.queueItemId,
      successor.queueItemId,
    ]);
  });

  it('finishes an in-flight preload after the host promotes its cache into the current track', async () => {
    const conn = makeBulkConn('peer-promoted', 10 * 1024 * 1024);
    connectBulkPeers([conn]);

    const target = getState('playlist.items')[1]!;
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(1);

    const sessionId = getState('preload.sessionId');
    expect(msgsOf(conn, MSG.PRELOAD_START)).toEqual([
      expect.objectContaining({ queueItemId: target.queueItemId, sessionId }),
    ]);

    // Mirror loadPreloadedTrack's atomic cache-to-current promotion while the
    // first chunk is still held behind backpressure. These consumer fields no
    // longer own the outbound transfer lifetime.
    setState('preload.ready', null);
    setState('preload.activeTarget', null);
    setState('preload.nextQueueItemId', null);
    setState('preload.isPreloading', false);

    (conn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(msgsOf(conn, MSG.PRELOAD_CHUNK)).toHaveLength(2);
    expect(msgsOf(conn, MSG.PRELOAD_END)).toEqual([
      expect.objectContaining({ queueItemId: target.queueItemId, sessionId }),
    ]);
    expect(msgsOf(conn, MSG.PRELOAD_ABORT)).toHaveLength(0);
  });

  it('can still abort the exact outbound preload after local cache promotion', async () => {
    const conn = makeBulkConn('peer-promoted-cancel', 10 * 1024 * 1024);
    connectBulkPeers([conn]);

    const target = getState('playlist.items')[1]!;
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(1);
    const sessionId = getState('preload.sessionId');

    setState('preload.ready', null);
    setState('preload.activeTarget', null);
    setState('preload.nextQueueItemId', null);
    setState('preload.isPreloading', false);
    cancelPreloadTransfer();

    expect(msgsOf(conn, MSG.PRELOAD_ABORT)).toEqual([
      expect.objectContaining({ queueItemId: target.queueItemId, sessionId }),
    ]);

    (conn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(msgsOf(conn, MSG.PRELOAD_END)).toHaveLength(0);
    expect(msgsOf(conn, MSG.PRELOAD_ABORT)).toHaveLength(1);
  });

  it('does not escalate a single stalled peer to session-level teardown', async () => {
    const healthyConn = makeBulkConn('peer-healthy', 0);
    const frozenConn = makeBulkConn('peer-frozen', 10 * 1024 * 1024);
    connectBulkPeers([healthyConn, frozenConn]);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(35_000);

    // The preload session survived the stalled peer: cache intact and
    // consistent (atomic snapshot), sessionId never bumped by a cancel,
    // and isPreloading settled false through the natural completion path.
    expect(getState('preload.nextQueueItemId')).toBe(getState('playlist.items')[1]!.queueItemId);
    expect(getState('preload.ready')).not.toBeNull();
    expect(getState('preload.activeTarget')?.sessionId).toBe(getState('preload.sessionId'));
    expect(getState('preload.isPreloading')).toBe(false);
  });

  it('pre-excludes peers with dead data channels from the preload broadcast entirely', async () => {
    const healthyConn = makeBulkConn('peer-healthy', 0);
    const deadConn = makeBulkConn('peer-dead', 0, 'closed');
    connectBulkPeers([healthyConn, deadConn]);

    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(2_000);

    // Dead channel: not even a PRELOAD_START header (writability pre-filter,
    // parity with broadcastFile) — no stream that can never arrive.
    expect(deadConn.send).not.toHaveBeenCalled();

    // Healthy peer: unaffected full stream.
    expect(msgsOf(healthyConn, MSG.PRELOAD_START)).toHaveLength(1);
    expect(msgsOf(healthyConn, MSG.PRELOAD_CHUNK)).toHaveLength(2);
    expect(msgsOf(healthyConn, MSG.PRELOAD_END)).toHaveLength(1);
  });
});

describe('PLAY_PRELOADED guard', () => {
  it('does not enter preload activation while a system-audio placeholder owns playback', async () => {
    initPreload();
    const hostConn = { open: true, peer: 'host-1', send: vi.fn() } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('player.currentTrackMeta', {
      type: 'file',
      name: 'system-audio-receiving',
      systemAudioPlaceholder: true,
    });
    const blob = new Blob(['should-not-activate']);
    setState('playlist.items', [makeFileTrack('song.mp3', Q0)]);
    setState('playlist.currentQueueItemId', Q0);
    setState('preload.nextQueueItemId', Q0);
    setState('preload.ready', {
      queueItemId: Q0,
      indexHint: 0,
      name: 'song.mp3',
      sessionId: 9,
      size: blob.size,
      mime: blob.type,
      blob,
    });
    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);

    await handleData(
      {
        type: MSG.PLAY_PRELOADED,
        queueItemId: Q0,
        name: 'song.mp3',
      },
      hostConn,
    );

    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.IDLE);
    expect(getState('preload.nextQueueItemId')).toBe(Q0);
    expect(getState('preload.ready')).not.toBeNull();
    expect(usePreloaded).not.toHaveBeenCalled();
  });
});

describe('PLAY_PRELOADED receiving progress', () => {
  const sessionId = 41;
  const total = 25;
  let hostConn: DataConnection;

  async function startPreload(
    sid = sessionId,
    queueItemId = Q1,
    pieces: number = total,
  ): Promise<void> {
    await handleData(
      {
        type: MSG.PRELOAD_START,
        sessionId: sid,
        queueItemId,
        name: 'next.mp3',
        mime: 'audio/mpeg',
        total: pieces,
        size: pieces * CHUNK_SIZE,
      },
      hostConn,
    );
  }

  async function receiveChunk(
    chunkIndex: number,
    sid = sessionId,
    queueItemId = Q1,
  ): Promise<void> {
    await handleData(
      {
        type: MSG.PRELOAD_CHUNK,
        sessionId: sid,
        queueItemId,
        chunkIndex,
        chunk: new Uint8Array(CHUNK_SIZE).fill(chunkIndex + 1),
      },
      hostConn,
    );
  }

  async function receiveTo84Percent(): Promise<void> {
    await startPreload();
    for (let chunkIndex = 0; chunkIndex < 21; chunkIndex++) {
      await receiveChunk(chunkIndex);
    }
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    // jsdom's Blob lacks arrayBuffer(); use the native implementation only
    // for this fixture, which verifies the bytes that the storage holds.
    const { Blob } = await import('node:buffer');
    vi.stubGlobal('Blob', Blob);
    const { resetStoredFileAdmissionsForTests } = await import('../storage.ts');
    const { ramReset } = await import('../ramstore.ts');
    resetStoredFileAdmissionsForTests();
    ramReset(true);
    initPreload();
    document.body.innerHTML = `
      <header id="main-header">
        <span id="header-loading-text"><span class="header-loading-text-content"></span></span>
        <span id="header-progress-bg"></span>
        <span id="header-progress"></span>
      </header>
    `;
    hostConn = {
      open: true,
      // The inbound rate limit counts per peer, across the tests.
      peer: `host-preload-progress ${expect.getState().currentTestName}`,
      send: vi.fn(),
    } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.connectionType', 'local');
    setState('playlist.items', [
      makeFileTrack('current.mp3', Q0),
      makeFileTrack('next.mp3', Q1),
      makeFileTrack('next.mp3', Q2),
    ]);
    setState('playlist.currentQueueItemId', Q0);
  });

  afterEach(async () => {
    const { resetStoredFileAdmissionsForTests } = await import('../storage.ts');
    const { ramReset } = await import('../ramstore.ts');
    resetStoredFileAdmissionsForTests();
    ramReset(true);
    vi.unstubAllGlobals();
  });

  it('speaks from the promotion on, at the existing 84%, and keeps the progress moving', async () => {
    const toast = await import('../../ui/toast.ts');
    const show = vi.spyOn(toast, 'showLoader');
    const { ramContiguousCount, ramReadBlob } = await import('../ramstore.ts');
    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);
    await receiveTo84Percent();

    expect(show).not.toHaveBeenCalled();
    expect(arrivingNextTrackId()).toBe(Q1);
    expect(ramContiguousCount(Q1, true, sessionId)).toBe(21);
    const sessionBeforePromotion = getState('preload.sessionState').get(sessionId);
    storageMocks.postCommand.mockClear();

    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'next.mp3' }, hostConn);

    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
    expect(getState('preload.sessionState').get(sessionId)).toBe(sessionBeforePromotion);
    expect(usePreloaded).toHaveBeenCalledExactlyOnceWith(Q1, 'next.mp3', sessionId);
    expect(show).toHaveBeenLastCalledWith(true, 'Receiving track...', undefined, {
      transferPercent: 84,
    });
    expect(document.querySelector('.header-loading-text-content')?.textContent).toBe(
      'Receiving track... 84%',
    );
    expect(storageMocks.postCommand).not.toHaveBeenCalled();

    // A stale main-transfer state must not mask the exact preload now awaited.
    setState('transfer.state', TRANSFER_STATE.RECEIVING);
    for (const [chunkIndex, pct] of [
      [21, 88],
      [22, 92],
    ] as const) {
      await receiveChunk(chunkIndex);
      expect(show).toHaveBeenLastCalledWith(true, 'Receiving track...', undefined, {
        transferPercent: pct,
      });
      expect(document.querySelector('.header-loading-text-content')?.textContent).toBe(
        `Receiving track... ${pct}%`,
      );
    }
    await vi.advanceTimersByTimeAsync(400);

    expect(getState('preload.sessionState').get(sessionId)).toMatchObject({
      queueItemId: Q1,
      nextExpectedChunk: 23,
      progress: 23,
      total,
      finalized: false,
    });
    expect(ramContiguousCount(Q1, true, sessionId)).toBe(23);
    expect(storageMocks.postCommand.mock.calls.map(([command]) => command)).toEqual([
      expect.objectContaining({
        command: 'STORAGE_WRITE',
        queueItemId: Q1,
        sessionId,
        chunkIndex: 21,
      }),
      expect.objectContaining({
        command: 'STORAGE_WRITE',
        queueItemId: Q1,
        sessionId,
        chunkIndex: 22,
      }),
    ]);
    expect(hostConn.send).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.REQUEST_DATA_RECOVERY }),
    );

    // The finished file holds the bytes from before and after the promotion.
    for (let chunkIndex = 23; chunkIndex < total; chunkIndex++) await receiveChunk(chunkIndex);
    await vi.advanceTimersByTimeAsync(400);
    const file = ramReadBlob(Q1, true, sessionId);
    const bytes = new Uint8Array(await file!.arrayBuffer());
    expect(bytes.byteLength).toBe(total * CHUNK_SIZE);
    for (let chunkIndex = 0; chunkIndex < total; chunkIndex++) {
      const piece = bytes.subarray(chunkIndex * CHUNK_SIZE, (chunkIndex + 1) * CHUNK_SIZE);
      expect(piece.every((byte) => byte === chunkIndex + 1)).toBe(true);
    }
  });

  it('draws a whole percent once, and the same percent again for another track', async () => {
    const toast = await import('../../ui/toast.ts');
    const show = vi.spyOn(toast, 'showLoader');
    const percents = () => show.mock.calls.map(([, , , options]) => options?.transferPercent);
    await startPreload(sessionId, Q1, 250);
    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'next.mp3' }, hostConn);
    show.mockClear();
    for (let chunkIndex = 0; chunkIndex < 6; chunkIndex++) await receiveChunk(chunkIndex);
    expect(percents()).toEqual([0, 1, 2]);

    await startPreload(42, Q2, 250);
    for (let chunkIndex = 0; chunkIndex < 3; chunkIndex++) await receiveChunk(chunkIndex, 42, Q2);
    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q2, name: 'next.mp3' }, hostConn);
    expect(percents().at(-1)).toBe(1);
    show.mockClear();
    await receiveChunk(3, 42, Q2);
    expect(percents()).toEqual([2]);
  });

  it('leaves the text of another selected track alone during the last pieces', async () => {
    const { handleFilePrepare } = await import('../transfer-receive.ts');
    const text = () => document.querySelector('.header-loading-text-content')?.textContent;
    const header = document.getElementById('main-header')!;
    await startPreload();
    for (let chunkIndex = 0; chunkIndex < total - 1; chunkIndex++) await receiveChunk(chunkIndex);
    expect(header.classList.contains('loading')).toBe(false);

    await handleFilePrepare(
      { type: MSG.FILE_PREPARE, queueItemId: Q2, name: 'next.mp3', size: 4, sessionId: 5 },
      hostConn,
    );
    expect(getState('playlist.currentQueueItemId')).toBe(Q2);
    expect(text()).toBe('Waiting for track...');

    // The host had already sent the last piece. The dropped preload stays quiet.
    await receiveChunk(total - 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(getState('preload.sessionState').get(sessionId)?.finalized).toBe(true);
    expect(text()).toBe('Waiting for track...');
    // The selected track ends its own text when it starts.
    showLoader(false);
    expect(header.classList.contains('loading')).toBe(false);
  });

  it('keeps other queue items and older same-item sessions out of the awaited foreground', async () => {
    await startPreload(40);
    await receiveTo84Percent();
    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'next.mp3' }, hostConn);
    const toast = await import('../../ui/toast.ts');
    const show = vi.spyOn(toast, 'showLoader');
    const update = vi.spyOn(toast, 'updateLoader');

    await receiveChunk(0, 40);
    await startPreload(42, Q2);
    await receiveChunk(0, 42, Q2);
    await vi.advanceTimersByTimeAsync(0);

    expect(getState('preload.sessionState').get(40)?.progress).toBe(1);
    expect(getState('preload.sessionState').get(42)?.progress).toBe(1);
    expect(getState('preload.sessionState').get(sessionId)?.progress).toBe(21);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
    expect(show).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(document.querySelector('.header-loading-text-content')?.textContent).toBe(
      'Receiving track... 84%',
    );

    await receiveChunk(21);
    expect(show).toHaveBeenLastCalledWith(true, 'Receiving track...', undefined, {
      transferPercent: 88,
    });
    expect(document.querySelector('.header-loading-text-content')?.textContent).toBe(
      'Receiving track... 88%',
    );
  });
});

describe('PLAY_PRELOADED exact track identity', () => {
  function makeHostConnection(): DataConnection {
    return {
      open: true,
      peer: 'host-identity',
      send: vi.fn(),
    } as unknown as DataConnection;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    initPreload();
    setState('network.connectionType', 'local');
  });

  it('does not promote a finalized same-name Blob from another queue item', async () => {
    const hostConn = makeHostConnection();
    setState('network.hostConn', hostConn);
    const items = [makeFileTrack('same.mp3', Q0), makeFileTrack('same.mp3', Q1)];
    const blob = new Blob(['index-zero']);
    setState('playlist.items', items);
    setState('preload.nextQueueItemId', Q0);
    setState('preload.ready', {
      queueItemId: Q0,
      indexHint: 0,
      name: 'same.mp3',
      sessionId: 11,
      size: blob.size,
      mime: blob.type,
      blob,
    });

    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);

    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'same.mp3' }, hostConn);
    await vi.advanceTimersByTimeAsync(400);

    expect(usePreloaded).not.toHaveBeenCalled();
    expect(hostConn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.REQUEST_DATA_RECOVERY,
        queueItemId: Q1,
        fileName: 'same.mp3',
      }),
    );
  });

  it('does not wait on an in-progress same-name preload for another queue item', async () => {
    const hostConn = makeHostConnection();
    setState('network.hostConn', hostConn);
    setState('playlist.items', [makeFileTrack('same.mp3', Q0), makeFileTrack('same.mp3', Q1)]);
    setState(
      'preload.sessionState',
      new Map([
        [
          12,
          {
            skipped: false,
            progress: 1,
            total: 2,
            name: 'same.mp3',
            queueItemId: Q0,
            indexHint: 0,
            size: 2,
            mime: 'audio/mpeg',
            nextExpectedChunk: 1,
            finalized: false,
          },
        ],
      ]),
    );

    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);

    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'same.mp3' }, hostConn);
    await vi.advanceTimersByTimeAsync(400);

    expect(usePreloaded).not.toHaveBeenCalled();
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.DOWNLOADING);
    expect(hostConn.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.REQUEST_DATA_RECOVERY, queueItemId: Q1 }),
    );
  });

  it('does not let a same-name different-queue-item Blob win the recovery jitter race', async () => {
    const hostConn = makeHostConnection();
    setState('network.hostConn', hostConn);
    setState('playlist.items', [makeFileTrack('same.mp3', Q0), makeFileTrack('same.mp3', Q1)]);

    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);

    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'same.mp3' }, hostConn);

    // A different track completes before the jitter fires. Filename equality
    // must not suppress the fresh recovery request for Q1.
    const staleBlob = new Blob(['index-zero']);
    setState('preload.nextQueueItemId', Q0);
    setState('preload.ready', {
      queueItemId: Q0,
      indexHint: 0,
      name: 'same.mp3',
      sessionId: 13,
      size: staleBlob.size,
      mime: staleBlob.type,
      blob: staleBlob,
    });
    await vi.advanceTimersByTimeAsync(400);

    expect(usePreloaded).not.toHaveBeenCalled();
    expect(hostConn.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.REQUEST_DATA_RECOVERY, queueItemId: Q1 }),
    );
  });

  it.each(['queue', 'host', 'session'] as const)(
    'leaves successor UI and recovery alone after %s ownership changes during jitter',
    async (replacement) => {
      document.body.innerHTML = `
        <header id="main-header">
          <span id="header-loading-text"><span class="header-loading-text-content"></span></span>
          <span id="header-progress-bg"></span>
          <span id="header-progress"></span>
        </header>
      `;
      const hostConn = makeHostConnection();
      setState('network.hostConn', hostConn);
      setState('playlist.items', [makeFileTrack('a.mp3', Q0), makeFileTrack('b.mp3', Q1)]);
      await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'b.mp3' }, hostConn);
      const successor = makeHostConnection();
      if (replacement === 'queue') setState('playlist.currentQueueItemId', Q0);
      if (replacement === 'host') setState('network.hostConn', successor);
      if (replacement === 'session') setState('transfer.localSessionId', 25);
      showLoader(true, 'Successor file transfer');
      setState('transfer.state', TRANSFER_STATE.RECEIVING);

      await vi.advanceTimersByTimeAsync(400);

      expect(document.getElementById('main-header')?.classList.contains('loading')).toBe(true);
      expect(document.querySelector('.header-loading-text-content')?.textContent).toBe(
        'Successor file transfer',
      );
      expect(hostConn.send).not.toHaveBeenCalled();
      expect(successor.send).not.toHaveBeenCalled();
    },
  );

  it('does not publish a late cached Blob activation after the jitter target was superseded', async () => {
    const hostConn = makeHostConnection();
    setState('network.hostConn', hostConn);
    setState('playlist.items', [makeFileTrack('a.mp3', Q0), makeFileTrack('b.mp3', Q1)]);
    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);
    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'b.mp3' }, hostConn);
    setState('playlist.currentQueueItemId', Q0);
    const blob = new Blob(['late-b']);
    setState('preload.ready', {
      queueItemId: Q1,
      sessionId: 13,
      name: 'b.mp3',
      indexHint: 1,
      size: blob.size,
      mime: blob.type,
      blob,
    });

    await vi.advanceTimersByTimeAsync(400);

    expect(usePreloaded).not.toHaveBeenCalled();
    expect(hostConn.send).not.toHaveBeenCalled();
  });

  it('activates a late cached Blob while the jitter owner remains current', async () => {
    const hostConn = makeHostConnection();
    setState('network.hostConn', hostConn);
    setState('playlist.items', [makeFileTrack('b.mp3', Q1)]);
    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);
    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'b.mp3' }, hostConn);
    const blob = new Blob(['late-b']);
    setState('preload.ready', {
      queueItemId: Q1,
      sessionId: 13,
      name: 'b.mp3',
      indexHint: 0,
      size: blob.size,
      mime: blob.type,
      blob,
    });

    await vi.advanceTimersByTimeAsync(400);

    expect(usePreloaded).toHaveBeenCalledExactlyOnceWith(Q1, 'b.mp3', 13);
    // The decode result is only accepted from DECODING.
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.DECODING);
    expect(getState('playback.loadSource')).toBe(LOAD_SOURCE.PRELOAD_PROMOTED);
    expect(hostConn.send).not.toHaveBeenCalled();
  });

  function startFrame(sessionId: number, queueItemId = Q1): Record<string, unknown> {
    return {
      type: MSG.PRELOAD_START,
      name: 'b.mp3',
      mime: 'audio/mpeg',
      total: 2,
      size: CHUNK_SIZE + 1,
      queueItemId,
      sessionId,
      skipped: false,
    };
  }

  it.each(['before', 'after'] as const)(
    'waits for the preload that starts %s the file request of the selected track',
    async (order) => {
      document.body.innerHTML = `
        <header id="main-header">
          <span id="header-loading-text"><span class="header-loading-text-content"></span></span>
          <span id="header-progress-bg"></span>
          <span id="header-progress"></span>
        </header>
      `;
      const hostConn = makeHostConnection();
      setState('network.hostConn', hostConn);
      setState('playlist.items', [makeFileTrack('a.mp3', Q0), makeFileTrack('b.mp3', Q1)]);
      const usePreloaded = vi.fn();
      bus.on('storage:use-preloaded', usePreloaded);

      await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'b.mp3' }, hostConn);
      if (order === 'after') await vi.advanceTimersByTimeAsync(400);
      await handleData(startFrame(13), hostConn);
      await vi.advanceTimersByTimeAsync(400);

      expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
      expect(usePreloaded).toHaveBeenCalledExactlyOnceWith(Q1, 'b.mp3', 13);
      expect(hostConn.send).toHaveBeenCalledTimes(order === 'after' ? 1 : 0);
      expect(document.querySelector('.header-loading-text-content')?.textContent).toBe(
        'Receiving track... 0%',
      );
    },
  );

  it('keeps asking for the selected track when another track is preloaded meanwhile', async () => {
    const hostConn = makeHostConnection();
    setState('network.hostConn', hostConn);
    setState('playlist.items', [makeFileTrack('b.mp3', Q0), makeFileTrack('b.mp3', Q1)]);

    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'b.mp3' }, hostConn);
    await handleData(startFrame(13, Q0), hostConn);
    await vi.advanceTimersByTimeAsync(400);

    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.DOWNLOADING);
    expect(hostConn.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: MSG.REQUEST_DATA_RECOVERY, queueItemId: Q1 }),
    );
  });

  describe('while the route of the recovered link is unknown', () => {
    beforeEach(() => {
      setState('network.connectionType', 'unknown');
      vi.spyOn(r2Client, 'isRemoteShareConfigured').mockReturnValue(true);
    });

    async function select(): Promise<{
      hostConn: ReturnType<typeof makeHostConnection>;
      remoteWait: ReturnType<typeof vi.spyOn>;
      show: ReturnType<typeof vi.spyOn>;
    }> {
      const show = vi.spyOn(await import('../../ui/toast.ts'), 'showLoader');
      const hostConn = makeHostConnection();
      setState('network.hostConn', hostConn);
      setState('playlist.items', [makeFileTrack('a.mp3', Q0), makeFileTrack('b.mp3', Q1)]);
      const remoteWait = vi.spyOn(remoteShare, 'prepareRemoteShareWait');
      await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'b.mp3' }, hostConn);
      expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.DOWNLOADING);
      await vi.advanceTimersByTimeAsync(400);
      expect(hostConn.send).not.toHaveBeenCalled();
      expect(remoteWait).not.toHaveBeenCalled();
      expect(show).toHaveBeenLastCalledWith(true, 'Waiting for track...', expect.any(String));
      return { hostConn, remoteWait, show };
    }

    it('asks the host for the file once the route is local', async () => {
      const { hostConn, remoteWait, show } = await select();

      setState('network.connectionType', 'local');
      await vi.advanceTimersByTimeAsync(1000);

      // The same words, now while the host prepares its answer.
      expect(show).toHaveBeenLastCalledWith(true, 'Waiting for track...');
      expect(remoteWait).not.toHaveBeenCalled();
      expect(hostConn.send).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ type: MSG.REQUEST_DATA_RECOVERY, queueItemId: Q1 }),
      );
    });

    it.each(['classified', 'timed out'] as const)(
      'waits for the shared file once the route is remote (%s)',
      async (how) => {
        const { hostConn, remoteWait } = await select();

        if (how === 'classified') setState('network.connectionType', 'remote');
        await vi.advanceTimersByTimeAsync(GUEST_FILE_ROUTE_WAIT_TIMEOUT_MS);

        expect(remoteWait).toHaveBeenCalledExactlyOnceWith(Q1, 'b.mp3', 0);
        expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
        expect(hostConn.send).not.toHaveBeenCalled();
      },
    );

    it.each(['selection', 'host connection', 'transfer', 'system audio'] as const)(
      'does nothing for the track after a newer %s took over',
      async (successor) => {
        const { hostConn, remoteWait } = await select();
        const other = makeHostConnection();

        if (successor === 'selection') setState('playlist.currentQueueItemId', Q0);
        else if (successor === 'host connection') setState('network.hostConn', other);
        else if (successor === 'transfer') setState('transfer.localSessionId', 25);
        else claimPlaybackOwner('system-audio');
        setState('network.connectionType', 'local');
        await vi.advanceTimersByTimeAsync(GUEST_FILE_ROUTE_WAIT_TIMEOUT_MS + 1000);

        expect(remoteWait).not.toHaveBeenCalled();
        expect(hostConn.send).not.toHaveBeenCalled();
        expect(other.send).not.toHaveBeenCalled();
      },
    );

    it('uses the preload that starts before the route is known', async () => {
      const { hostConn, remoteWait } = await select();

      await handleData(startFrame(13), hostConn);
      setState('network.connectionType', 'local');
      await vi.advanceTimersByTimeAsync(1000);

      expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
      expect(remoteWait).not.toHaveBeenCalled();
      expect(hostConn.send).not.toHaveBeenCalled();
    });
  });

  it('leaves a main transfer of the selected track alone when its preload starts later', async () => {
    const hostConn = makeHostConnection();
    setState('network.hostConn', hostConn);
    setState('playlist.items', [makeFileTrack('a.mp3', Q0), makeFileTrack('b.mp3', Q1)]);

    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'b.mp3' }, hostConn);
    await vi.advanceTimersByTimeAsync(400);
    // FILE_START of the requested transfer moves the receive session.
    setState('transfer.localSessionId', 13);
    await handleData(startFrame(13), hostConn);

    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.DOWNLOADING);
  });
});

describe('preload completion session identity', () => {
  beforeEach(async () => {
    setState('network.connectionType', 'local');
    const { resetFileRequestAuthority } = await import('../../network/file-request-authority.ts');
    resetFileRequestAuthority();
  });

  function hostConnection(): DataConnection {
    return {
      open: true,
      peer: 'host-completion',
      send: vi.fn(),
    } as unknown as DataConnection;
  }

  async function sendStart(
    conn: DataConnection,
    sessionId: number,
    queueItemId: string,
    name: string,
  ): Promise<void> {
    await handleData(
      {
        type: MSG.PRELOAD_START,
        name,
        mime: 'audio/mpeg',
        total: 1,
        size: 3,
        queueItemId,
        sessionId,
        skipped: false,
      },
      conn,
    );
  }

  it('revalidates the exact session after a deferred RAM read', async () => {
    initPreload();
    const conn = hostConnection();
    setState('network.hostConn', conn);
    setState('playlist.items', [makeFileTrack('now.mp3', Q0), makeFileTrack('same.mp3', Q1)]);

    await sendStart(conn, 5, Q1, 'same.mp3');
    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'same.mp3' }, conn);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);

    let resolveRead: (file: File | null) => void = () => undefined;
    storageMocks.readStoredFile.mockReturnValueOnce(
      new Promise<File | null>((resolve) => {
        resolveRead = resolve;
      }),
    );
    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);

    bus.emit('storage:preload-file-ready', 'same.mp3', 5, Q1);
    await vi.waitFor(() =>
      expect(storageMocks.readStoredFile).toHaveBeenCalledWith(Q1, 'same.mp3', true, 5),
    );

    // The same queue occurrence and filename are reused by a newer transfer while
    // the exact old RAM slot is being wrapped. Session identity must win.
    await sendStart(conn, 6, Q1, 'same.mp3');
    resolveRead(new File(['old'], 'same.mp3', { type: 'audio/mpeg' }));
    await Promise.resolve();
    await Promise.resolve();

    expect(getState('preload.activeTarget')?.sessionId).toBe(6);
    expect(getState('preload.nextQueueItemId')).toBeNull();
    expect(getState('preload.ready')).toBeNull();
    expect(usePreloaded).not.toHaveBeenCalled();
  });

  it('does not use an older same-queue completion for a different awaited name', async () => {
    initPreload();
    const conn = hostConnection();
    setState('network.hostConn', conn);
    setState('playlist.items', [makeFileTrack('now.mp3', Q0), makeFileTrack('old.mp3', Q1)]);

    await sendStart(conn, 10, Q1, 'old.mp3');
    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'old.mp3' }, conn);
    await sendStart(conn, 11, Q1, 'new.mp3');

    bus.emit('storage:preload-file-ready', 'old.mp3', 10, Q1);
    await Promise.resolve();

    expect(storageMocks.readStoredFile).not.toHaveBeenCalled();
    expect(getState('preload.activeTarget')).toEqual(
      expect.objectContaining({ sessionId: 11, queueItemId: Q1, name: 'new.mp3' }),
    );
  });

  it('settles the exact file request when its awaited preload becomes ready', async () => {
    initPreload();
    const conn = hostConnection();
    setState('network.hostConn', conn);
    setState('playlist.items', [makeFileTrack('now.mp3', Q0), makeFileTrack('same.mp3', Q1)]);
    await sendStart(conn, 5, Q1, 'same.mp3');
    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: Q1, name: 'same.mp3' }, conn);
    const { beginFileRequest, getCurrentFileRequestOwnerForTests } =
      await import('../../network/file-request-authority.ts');
    beginFileRequest(conn, Q1, 5);
    storageMocks.readStoredFile.mockResolvedValueOnce(
      new File(['abc'], 'same.mp3', { type: 'audio/mpeg' }),
    );

    bus.emit('storage:preload-file-ready', 'same.mp3', 5, Q1);
    await vi.waitFor(() => expect(getState('preload.ready')?.queueItemId).toBe(Q1));

    expect(getCurrentFileRequestOwnerForTests()).toBeNull();
  });
});

describe('unicastPreload source liveness', () => {
  it('never sends PRELOAD frames for persistent PRO media', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'participant-1',
      epoch: 2,
      snapshotRevision: 4,
      capabilities: ['playback.control'],
    });
    const conn = { open: true, peer: 'pro-member', send: vi.fn() } as unknown as DataConnection;
    const file = new File([new Uint8Array([1, 2, 3])], 'next.flac', {
      type: 'audio/flac',
    });

    await unicastPreload(conn, file, Q1, 7);

    expect(conn.send).not.toHaveBeenCalled();
  });

  function installPeer(file: Blob, bufferedAmount = 0): DataConnection {
    const conn = {
      open: true,
      peer: 'preload-peer',
      send: vi.fn(),
      peerConnection: { connectionState: 'connected' },
      dataChannel: { readyState: 'open', bufferedAmount },
    } as unknown as DataConnection;
    setState('network.connectedPeers', [connectedPeer(conn)]);
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
    const ready = {
      queueItemId: Q2,
      indexHint: 2,
      name: 'next.mp3',
      sessionId: 20,
      size: file.size,
      mime: file.type,
      blob: file,
    };
    setState('preload.ready', ready);
    setState('preload.nextQueueItemId', Q2);
    setState('preload.activeTarget', ready);
    return conn;
  }

  function messages(conn: DataConnection, type: string): Array<Record<string, unknown>> {
    return vi
      .mocked(conn.send)
      .mock.calls.map(([message]) => message as Record<string, unknown>)
      .filter((message) => message.type === type);
  }

  it('never emits speculative preload frames in a PRO room', async () => {
    const selected = new Blob(['persistent-r2'], { type: 'audio/flac' });
    const conn = installPeer(selected);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'local-device',
      epoch: 8,
      snapshotRevision: 20,
      capabilities: ['playback.control'],
    });

    await unicastPreload(conn, selected, Q2, 20);

    expect(messages(conn, MSG.PRELOAD_START)).toHaveLength(0);
    expect(messages(conn, MSG.PRELOAD_CHUNK)).toHaveLength(0);
    expect(messages(conn, MSG.PRELOAD_END)).toHaveLength(0);
  });

  it('does not send preload bytes directly in a nine-local-guest R2 session', async () => {
    const selected = new Blob(['large-room-preload'], { type: 'audio/mpeg' });
    const conn = installPeer(selected);
    const firstPeer = getState('network.connectedPeers')[0]!;
    const peers = [
      firstPeer,
      ...Array.from({ length: 8 }, (_, index) => {
        const id = `preload-peer-${index + 2}`;
        return {
          ...firstPeer,
          id,
          conn: { open: true, peer: id, send: vi.fn() } as unknown as DataConnection,
          joinOrder: index + 2,
        };
      }),
    ];
    setState('network.connectedPeers', peers);

    expect(freezeFileDeliveryMode(20)).toBe('r2-fanout');
    await unicastPreload(conn, selected, Q2, 20);

    expect(messages(conn, MSG.PRELOAD_START)).toHaveLength(0);
    expect(messages(conn, MSG.PRELOAD_CHUNK)).toHaveLength(0);
    expect(messages(conn, MSG.PRELOAD_END)).toHaveLength(0);
  });

  it('lets only the exact successor emit when two unicasts overlap', async () => {
    const first = new Blob(['first'], { type: 'audio/mpeg' });
    const conn = installPeer(first);
    const firstSend = unicastPreload(conn, first, Q2, 20);

    const successor = new Blob(['successor'], { type: 'audio/mpeg' });
    setState('preload.ready', {
      ...getState('preload.ready')!,
      size: successor.size,
      mime: successor.type,
      blob: successor,
    });
    const successorSend = unicastPreload(conn, successor, Q2, 20);
    await Promise.all([firstSend, successorSend]);

    expect(messages(conn, MSG.PRELOAD_START)).toHaveLength(1);
    expect(messages(conn, MSG.PRELOAD_CHUNK)).toHaveLength(1);
    expect(messages(conn, MSG.PRELOAD_END)).toHaveLength(1);
  });

  it('stops after backpressure when the source tuple is replaced', async () => {
    vi.useFakeTimers();
    const selected = new Blob(['blocked'], { type: 'audio/mpeg' });
    const conn = installPeer(selected, 1024 * 1024) as DataConnection & {
      dataChannel: { readyState: string; bufferedAmount: number };
    };

    const pending = unicastPreload(conn, selected, Q2, 20);
    await vi.advanceTimersByTimeAsync(0);
    expect(messages(conn, MSG.PRELOAD_START)).toHaveLength(1);

    setState('preload.ready', {
      ...getState('preload.ready')!,
      blob: new Blob(['replacement']),
    });
    await vi.advanceTimersByTimeAsync(100);
    await pending;

    expect(messages(conn, MSG.PRELOAD_CHUNK)).toHaveLength(0);
    expect(messages(conn, MSG.PRELOAD_END)).toHaveLength(0);
  });

  it('finishes a late-join unicast when the same preload resident is promoted current', async () => {
    vi.useFakeTimers();
    const selected = new Blob(['promoted-late-join'], { type: 'audio/mpeg' });
    const conn = installPeer(selected, 1024 * 1024) as DataConnection & {
      dataChannel: { readyState: string; bufferedAmount: number };
    };

    const pending = unicastPreload(conn, selected, Q2, 20);
    await vi.advanceTimersByTimeAsync(0);
    expect(messages(conn, MSG.PRELOAD_START)).toHaveLength(1);

    const ready = getState('preload.ready')!;
    setState('files.current', {
      queueItemId: Q2,
      indexHint: ready.indexHint,
      name: ready.name,
      sessionId: 20,
      blob: selected,
      mime: selected.type,
      size: selected.size,
    });
    setState('preload.ready', null);
    setState('preload.activeTarget', null);
    setState('preload.nextQueueItemId', null);
    conn.dataChannel.bufferedAmount = 0;

    await vi.advanceTimersByTimeAsync(1_000);
    await pending;

    expect(messages(conn, MSG.PRELOAD_CHUNK)).toHaveLength(1);
    expect(messages(conn, MSG.PRELOAD_END)).toEqual([
      expect.objectContaining({ queueItemId: Q2, sessionId: 20 }),
    ]);
  });

  it('rechecks the exact source after an asynchronous slice read', async () => {
    let resolveRead: (value: ArrayBuffer) => void = () => undefined;
    const read = new Promise<ArrayBuffer>((resolve) => {
      resolveRead = resolve;
    });
    const selected = {
      size: 3,
      type: 'audio/mpeg',
      slice: vi.fn(() => ({ arrayBuffer: () => read })),
    } as unknown as Blob;
    const conn = installPeer(selected);

    const pending = unicastPreload(conn, selected, Q2, 20);
    await vi.waitFor(() => expect(messages(conn, MSG.PRELOAD_START)).toHaveLength(1));
    setState('preload.ready', {
      ...getState('preload.ready')!,
      blob: new Blob(['replacement']),
    });
    resolveRead(new Uint8Array([1, 2, 3]).buffer);
    await pending;

    expect(messages(conn, MSG.PRELOAD_CHUNK)).toHaveLength(0);
    expect(messages(conn, MSG.PRELOAD_END)).toHaveLength(0);
  });
});
