/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { MSG, PLAYBACK_STATE, REMOTE_SHARE_MAX_BYTES } from '../../core/constants.ts';
import { DEMO_TRACK } from '../../demo/tracks.ts';
import { setPlaybackFilePlaying, setPlaybackYouTubePlaying } from '../../player/ownership.ts';
import { arrivingNextTrackId } from '../../storage/arriving-next-track.ts';
import type {
  ConnectedPeer,
  DataConnection,
  PlaylistItem,
  RemoteFileSharePayload,
} from '../../types/index.ts';

const mocks = vi.hoisted(() => ({
  downloadRemoteFile: vi.fn(),
  uploadRemoteFile: vi.fn(),
  transition: vi.fn(),
  readUploadedOriginal: vi.fn<(...args: unknown[]) => Promise<File | null> | null>(() => null),
}));

vi.mock('../remote-download.ts', () => ({
  downloadRemoteFile: mocks.downloadRemoteFile,
}));

vi.mock('../remote-upload.ts', () => ({
  uploadRemoteFile: mocks.uploadRemoteFile,
}));

vi.mock('../r2-client.ts', () => ({
  isRemoteShareConfigured: vi.fn(() => true),
}));

vi.mock('../../network/operator-file-uplink-port.ts', () => ({
  readUploadedOriginal: mocks.readUploadedOriginal,
}));

vi.mock('../../network/peer.ts', () => ({
  broadcast: vi.fn(),
  isRemoteGuest: vi.fn(() => true),
  safeSend: vi.fn(),
  sendToHost: vi.fn(),
  waitForGuestConnectionType: vi.fn(async () => 'remote'),
}));

vi.mock('../../player/lifecycle.ts', () => ({
  transition: mocks.transition,
}));

vi.mock('../../ui/toast.ts', () => ({
  showLoader: vi.fn(),
  showToast: vi.fn(),
  updateLoader: vi.fn(),
}));

vi.mock('../../ui/dialog.ts', () => ({
  showDialog: vi.fn(async () => ({ action: 'close' })),
}));

vi.mock('../../chat/protocol.ts', () => ({
  broadcastSystemMessage: vi.fn(),
  sendSystemMessage: vi.fn(),
}));

vi.mock('../../i18n/index.ts', () => ({
  t: vi.fn((key: string) => key),
}));

vi.mock('../../core/log.ts', () => ({
  log: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

function dataConnection(peer: string, send = vi.fn()): DataConnection {
  return {
    open: true,
    peer,
    send,
    close: vi.fn(),
    on: () => undefined,
  };
}

const conn = dataConnection('host-1');
const OBJECT_1 = '00000000-0000-4000-8000-000000000001';
const OBJECT_2 = '00000000-0000-4000-8000-000000000002';
const OBJECT_A = '00000000-0000-4000-8000-00000000000a';
const OBJECT_B = '00000000-0000-4000-8000-00000000000b';
const Q0 = '10000000-0000-4000-8000-000000000001';
const Q1 = '10000000-0000-4000-8000-000000000002';
const Q2 = '10000000-0000-4000-8000-000000000003';
const Q3 = '10000000-0000-4000-8000-000000000004';

function descriptor(overrides: Partial<RemoteFileSharePayload> = {}): RemoteFileSharePayload {
  return {
    roomId: '123456',
    objectId: OBJECT_1,
    downloadUrl: `https://share.musixquare.com/download/123456/${OBJECT_1}`,
    storageFormat: 'whole-v1',
    storedSize: 4,
    downloadToken: `eyJ2IjoxLCJraW5kIjoid2hvbGUtZG93bmxvYWQifQ.${'a'.repeat(43)}`,
    name: 'song.mp3',
    mime: 'audio/mpeg',
    size: 4,
    queueItemId: Q0,
    sessionId: 7,
    expiresAt: Date.now() + 300_000,
    // Every current host marks a REMOTE_FILE_SHARE frame for R2 delivery.
    delivery: 'r2',
    ...overrides,
  };
}

describe('remote file share policy', () => {
  beforeEach(async () => {
    resetState();
    const { resetStoredFileAdmissionsForTests } = await import('../../storage/storage.ts');
    resetStoredFileAdmissionsForTests();
    // Session boundary: resets module-local remote-share state (adopted
    // context gate, active download) registered by prior initRemoteShare
    // calls — module state would otherwise leak across tests.
    bus.emit('state:network.sessionCode', null, 'network.sessionCode');
    bus.clear();
    const { resetFileRequestAuthority } = await import('../../network/file-request-authority.ts');
    resetFileRequestAuthority();
    const { resetInboundRateLimit } = await import('../../network/protocol.ts');
    resetInboundRateLimit(conn.peer);
    vi.clearAllMocks();
    const { isRemoteGuest, waitForGuestConnectionType } = await import('../../network/peer.ts');
    vi.mocked(isRemoteGuest).mockReturnValue(true);
    vi.mocked(waitForGuestConnectionType).mockReset();
    vi.mocked(waitForGuestConnectionType).mockResolvedValue('remote');
    // Keep the lifecycle spy observable while preserving the production state
    // changes that remote-share's completion ownership checks depend on.
    mocks.transition.mockImplementation((event: { type: string; variant?: string }) => {
      if (event.type === 'FILE_PREPARE' && event.variant === 'preload-waiting') {
        setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);
      } else if (
        event.type === 'PRELOAD_FILE_READY' ||
        (event.type === 'FILE_PREPARE' && event.variant === 'preload-match')
      ) {
        setState('playback.lifecycle', PLAYBACK_STATE.DECODING);
      } else if (event.type === 'REMOTE_FILE_UNAVAILABLE') {
        setState('playback.lifecycle', PLAYBACK_STATE.FAILED);
      }
      return getState('playback.lifecycle');
    });
    mocks.downloadRemoteFile.mockResolvedValue(
      new File(['data'], 'song.mp3', { type: 'audio/mpeg' }),
    );
    setState('network.hostConn', conn);
    setState('network.connectionType', 'remote');
    setState(
      'playlist.items',
      [Q0, Q1, Q2, Q3].map((queueItemId) => ({
        queueItemId,
        type: 'file' as const,
        name: 'song.mp3',
        videoId: null,
        playlistId: null,
      })),
    );
    setState('playlist.currentQueueItemId', Q0);

    const { initRemoteShare } = await import('../remote-share.ts');
    initRemoteShare();
  });

  it('downloads a user file even when its filename matches a bundled demo asset', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    mocks.downloadRemoteFile.mockResolvedValueOnce(
      new File(['user-data'], DEMO_TRACK.fileName, { type: DEMO_TRACK.mime }),
    );

    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ name: DEMO_TRACK.fileName, mime: DEMO_TRACK.mime }),
      },
      conn,
    );

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(mocks.downloadRemoteFile.mock.calls[0]?.[0]).toMatchObject({
      queueItemId: Q0,
      name: DEMO_TRACK.fileName,
    });
  });

  it('warms an R2 preload silently without entering the current-track lifecycle', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { showLoader, showToast } = await import('../../ui/toast.ts');

    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ queueItemId: Q1, preload: true }),
      },
      conn,
    );

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(getState('preload.ready')).toMatchObject({
      queueItemId: Q1,
      sessionId: 7,
      objectId: OBJECT_1,
    });
    expect(getState('playlist.currentQueueItemId')).toBe(Q0);
    expect(getState('share.remote').download.status).toBe('idle');
    expect(mocks.transition).not.toHaveBeenCalled();
    expect(showLoader).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('does not download a fresh-session preload for the current immutable object', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const current = new File(['data'], 'song.mp3', { type: 'audio/mpeg' });
    setState('files.current', {
      queueItemId: Q0,
      indexHint: 0,
      name: current.name,
      size: current.size,
      mime: current.type,
      sessionId: 7,
      objectId: OBJECT_1,
      blob: current,
    });

    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ queueItemId: Q0, sessionId: 8, preload: true }),
      },
      conn,
    );

    expect(mocks.downloadRemoteFile).not.toHaveBeenCalled();
    expect(getState('preload.ready')).toBeNull();
    expect(getState('files.current')?.blob).toBe(current);
  });

  it.each([false, true])(
    'uses the file that this device uploaded instead of downloading it (preload: %s)',
    async (preload) => {
      const { handleData } = await import('../../network/protocol.ts');
      const original = new File(['data'], 'song.mp3');
      mocks.readUploadedOriginal.mockResolvedValueOnce(original);

      await handleData(
        {
          type: MSG.REMOTE_FILE_SHARE,
          ...descriptor({ queueItemId: Q1, ...(preload && { preload }) }),
        },
        conn,
      );

      expect(mocks.readUploadedOriginal).toHaveBeenCalledWith(Q1, 'song.mp3', 4);
      expect(mocks.downloadRemoteFile).not.toHaveBeenCalled();
      const ready = getState('preload.ready');
      expect(ready).toMatchObject({ queueItemId: Q1, sessionId: 7, objectId: OBJECT_1, size: 4 });
      expect(ready!.blob.type).toBe('audio/mpeg');
      const played = mocks.transition.mock.calls.filter(
        ([event]) => event.type === 'PRELOAD_FILE_READY',
      );
      expect(played).toHaveLength(preload ? 0 : 1);
    },
  );

  it('promotes the exact in-flight R2 preload without restarting its download', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    let resolveDownload!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      () =>
        new Promise<File>((resolve) => {
          resolveDownload = resolve;
        }),
    );

    const preload = handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ queueItemId: Q1, preload: true }),
      },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    expect(arrivingNextTrackId()).toBe(Q1);

    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ queueItemId: Q1 }),
      },
      conn,
    );
    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
    // It goes on as the selected track, no longer as the next one.
    expect(arrivingNextTrackId()).toBeNull();

    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await preload;

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(getState('preload.ready')).toMatchObject({
      queueItemId: Q1,
      sessionId: 7,
      objectId: OBJECT_1,
    });
    expect(mocks.transition).toHaveBeenCalledWith({
      type: 'PRELOAD_FILE_READY',
      queueItemId: Q1,
    });
  });

  it('lets PLAY_PRELOADED promote the background owner before a current descriptor arrives', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { promoteRemotePreloadWait } = await import('../remote-share.ts');
    let resolveDownload!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      () =>
        new Promise<File>((resolve) => {
          resolveDownload = resolve;
        }),
    );

    const preload = handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ queueItemId: Q1, preload: true }),
      },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    expect(arrivingNextTrackId()).toBe(Q1);

    expect(promoteRemotePreloadWait(Q1, 'song.mp3')).toBe(true);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
    expect(arrivingNextTrackId()).toBeNull();
    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await preload;

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(getState('preload.ready')).toMatchObject({ queueItemId: Q1, sessionId: 7 });
    expect(mocks.transition).toHaveBeenCalledWith({
      type: 'PRELOAD_FILE_READY',
      queueItemId: Q1,
    });
  });

  it('keeps an almost-finished preload owned across FILE_PREPARE before PLAY_PRELOADED', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { prepareRemoteShareWait } = await import('../remote-share.ts');
    let resolveDownload!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      () =>
        new Promise<File>((resolve) => {
          resolveDownload = resolve;
        }),
    );

    const preload = handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ queueItemId: Q1, preload: true }),
      },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());

    // This is the production ordering: FILE_PREPARE establishes foreground
    // intent just before PLAY_PRELOADED promotes (or consumes) the warm bytes.
    prepareRemoteShareWait(Q1, 'song.mp3', 7);
    expect(getState('preload.activeTarget')).toMatchObject({
      queueItemId: Q1,
      sessionId: 7,
      objectId: OBJECT_1,
    });

    // Completion in that exact gap must remain publishable, not be discarded
    // and fetched again from 0% by the later current-track descriptor.
    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await preload;
    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(getState('preload.ready')).toMatchObject({
      queueItemId: Q1,
      sessionId: 7,
      objectId: OBJECT_1,
    });
  });

  it('starts the wait for a new track at its beginning, not at the place of the last one', async () => {
    const { prepareRemoteShareWait } = await import('../remote-share.ts');
    const { getPendingPlayTime, setPendingPlayTime } = await import('../../player/_state.ts');
    setState('playback.lifecycle', PLAYBACK_STATE.PLAYING);
    setState('player.pausedAt', 42);
    setPendingPlayTime(3);

    prepareRemoteShareWait(Q1, 'song.mp3', 8);

    expect(getState('playlist.currentQueueItemId')).toBe(Q1);
    expect(getState('player.pausedAt')).toBe(0);
    expect(getPendingPlayTime()).toBe(3);
  });

  it('keeps the position the host has paused the awaited track at', async () => {
    const { prepareRemoteShareWait } = await import('../remote-share.ts');
    const { rememberGuestFilePause } = await import('../../player/guest-file-pause.ts');
    setState('player.pausedAt', 42);
    rememberGuestFilePause(Q0, 42);

    prepareRemoteShareWait(Q0, 'song.mp3', 7);
    expect(getState('player.pausedAt')).toBe(42);

    prepareRemoteShareWait(Q1, 'song.mp3', 8);
    expect(getState('player.pausedAt')).toBe(0);
  });

  it('shows a prepared track from its beginning when its descriptor arrives', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q1, preload: true }) },
      conn,
    );
    setState('player.pausedAt', 42);

    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q1, sessionId: 8 }) },
      conn,
    );

    expect(getState('playlist.currentQueueItemId')).toBe(Q1);
    expect(getState('player.pausedAt')).toBe(0);
  });

  it('carries background download progress into foreground promotion', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { promoteRemotePreloadWait } = await import('../remote-share.ts');
    const { showLoader, updateLoader } = await import('../../ui/toast.ts');
    let resolveDownload!: (file: File) => void;
    let reportProgress!: (fraction: number) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      (_descriptor, onProgress: (fraction: number) => void) =>
        new Promise<File>((resolve) => {
          resolveDownload = resolve;
          reportProgress = onProgress;
        }),
    );

    const preload = handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ queueItemId: Q1, preload: true }),
      },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    reportProgress(0.37);
    vi.mocked(updateLoader).mockClear();

    expect(promoteRemotePreloadWait(Q1, 'song.mp3')).toBe(true);
    expect(showLoader).toHaveBeenLastCalledWith(true, expect.any(Function), undefined, {
      transferPercent: 37,
    });
    expect(getState('share.remote').download.progress).toBe(0.37);

    reportProgress(0.6);
    expect(updateLoader).toHaveBeenLastCalledWith(60);
    expect(getState('share.remote').download.progress).toBe(0.6);
    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await preload;
    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
  });

  it('cancels a different speculative owner when the current track needs another object', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    let resolvePreload!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      (_descriptor, _onProgress, signal: AbortSignal) =>
        new Promise<File>((resolve) => {
          resolvePreload = resolve;
          expect(signal.aborted).toBe(false);
        }),
    );

    const preload = handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ queueItemId: Q1, preload: true }),
      },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    const preloadSignal = mocks.downloadRemoteFile.mock.calls[0]?.[2] as AbortSignal;
    expect(arrivingNextTrackId()).toBe(Q1);

    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({
          objectId: OBJECT_2,
          queueItemId: Q2,
          sessionId: 8,
        }),
      },
      conn,
    );

    expect(preloadSignal.aborted).toBe(true);
    expect(getState('preload.downloadingQueueItemId')).toBeNull();
    expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2);
    expect(getState('preload.ready')).toMatchObject({
      queueItemId: Q2,
      sessionId: 8,
      objectId: OBJECT_2,
    });
    resolvePreload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await preload;
  });

  it.each([
    ['right', 300_000],
    ['more than an hour fast', -300_000],
  ])(
    'queues a speculative descriptor until the active current-file download releases, with a device clock that is %s',
    async (_clock, expiresInMs) => {
      const { handleData } = await import('../../network/protocol.ts');
      const { getRemotePreloadOwnershipForTests } = await import('../remote-share.ts');
      let resolveCurrent!: (file: File) => void;
      mocks.downloadRemoteFile.mockImplementationOnce(
        () =>
          new Promise<File>((resolve) => {
            resolveCurrent = resolve;
          }),
      );

      const current = handleData(
        { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0 }) },
        conn,
      );
      await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());

      await handleData(
        {
          type: MSG.REMOTE_FILE_SHARE,
          ...descriptor({
            objectId: OBJECT_2,
            queueItemId: Q1,
            sessionId: 8,
            preload: true,
            expiresAt: Date.now() + expiresInMs,
          }),
        },
        conn,
      );
      expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
      expect(getState('preload.activeTarget')).toMatchObject({
        queueItemId: Q0,
        objectId: OBJECT_1,
      });
      expect(getRemotePreloadOwnershipForTests()).toMatchObject({
        foregroundQueueItemId: Q0,
        deferredQueueItemId: Q1,
      });
      // It waits its turn: nothing of the next track is on its way yet.
      expect(arrivingNextTrackId()).toBeNull();

      resolveCurrent(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
      await current;
      expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
      const currentReady = getState('preload.ready');
      expect(currentReady).toMatchObject({ queueItemId: Q0, objectId: OBJECT_1 });
      if (!currentReady) throw new Error('expected completed current resident');
      setState('files.current', currentReady);
      setState('preload.ready', null);
      setState('preload.activeTarget', null);
      setState('preload.nextQueueItemId', null);
      setState('playback.pendingRecoveryTarget', null);
      setState('playback.lifecycle', PLAYBACK_STATE.READY);
      await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2));
      await vi.waitFor(() =>
        expect(getState('preload.ready')).toMatchObject({
          queueItemId: Q1,
          sessionId: 8,
          objectId: OBJECT_2,
        }),
      );
    },
  );

  it('queues the next descriptor while FILE_PREPARE is waiting for the current descriptor', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getRemotePreloadOwnershipForTests, prepareRemoteShareWait } =
      await import('../remote-share.ts');

    prepareRemoteShareWait(Q0, 'song.mp3', 7);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
    expect(getRemotePreloadOwnershipForTests().foregroundQueueItemId).toBeNull();

    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8, preload: true }),
      },
      conn,
    );
    expect(mocks.downloadRemoteFile).not.toHaveBeenCalled();
    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q0, sessionId: 7 });
    expect(getRemotePreloadOwnershipForTests()).toMatchObject({
      foregroundQueueItemId: null,
      preloadQueueItemId: null,
      deferredQueueItemId: Q1,
    });

    let resolveCurrent!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      () =>
        new Promise<File>((resolve) => {
          resolveCurrent = resolve;
        }),
    );
    const current = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    expect(getRemotePreloadOwnershipForTests()).toMatchObject({
      foregroundQueueItemId: Q0,
      deferredQueueItemId: Q1,
    });

    resolveCurrent(new File(['current'], 'song.mp3', { type: 'audio/mpeg' }));
    await current;
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(getState('preload.ready')).toMatchObject({
        queueItemId: Q1,
        sessionId: 8,
        objectId: OBJECT_2,
      }),
    );
  });

  it('uses a late preload descriptor immediately when FILE_PREPARE already selected that row', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { prepareRemoteShareWait } = await import('../remote-share.ts');

    prepareRemoteShareWait(Q1, 'song.mp3', 8);
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8, preload: true }),
      },
      conn,
    );

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(mocks.downloadRemoteFile.mock.calls[0]?.[0]).toMatchObject({
      objectId: OBJECT_2,
      queueItemId: Q1,
      sessionId: 8,
    });
    expect(getState('preload.ready')).toMatchObject({
      objectId: OBJECT_2,
      queueItemId: Q1,
      sessionId: 8,
    });
  });

  it('ends the download of another next track when the selected file is offered late', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { prepareRemoteShareWait } = await import('../remote-share.ts');
    mocks.downloadRemoteFile.mockImplementationOnce(
      (_descriptor, _onProgress, signal: AbortSignal) =>
        new Promise<File>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('ended', 'AbortError')), {
            once: true,
          });
        }),
    );
    const other = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q2, preload: true }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    expect(arrivingNextTrackId()).toBe(Q2);

    prepareRemoteShareWait(Q1, 'song.mp3', 8);
    // Its download runs on until the host offers the selected file, for nothing.
    expect(getState('preload.downloadingQueueItemId')).toBe(Q2);
    expect(arrivingNextTrackId()).toBeNull();
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8, preload: true }),
      },
      conn,
    );
    await other;

    expect(getState('preload.ready')).toMatchObject({ queueItemId: Q1, sessionId: 8 });
    expect(getState('preload.downloadingQueueItemId')).toBeNull();
  });

  it.each(['is here', 'cannot come'])(
    'names a next track as on its way until its file %s',
    async (end) => {
      const { handleData } = await import('../../network/protocol.ts');
      let settle!: () => void;
      mocks.downloadRemoteFile.mockImplementationOnce(
        () =>
          new Promise<File>((resolve, reject) => {
            settle = () =>
              end === 'is here'
                ? resolve(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }))
                : reject(new Error('REMOTE_SHARE_DOWNLOAD_HTTP_404'));
          }),
      );

      const preload = handleData(
        { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q1, preload: true }) },
        conn,
      );
      await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
      expect(arrivingNextTrackId()).toBe(Q1);
      settle();
      await preload;

      expect(arrivingNextTrackId()).toBeNull();
      expect(getState('preload.ready')?.queueItemId).toBe(end === 'is here' ? Q1 : undefined);
    },
  );

  it('lets a selected late preload supersede the previous foreground GET', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { prepareRemoteShareWait } = await import('../remote-share.ts');
    let resolveCurrent!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      (_descriptor, _onProgress, signal: AbortSignal) =>
        new Promise<File>((resolve) => {
          resolveCurrent = resolve;
          expect(signal.aborted).toBe(false);
        }),
    );

    const current = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 7 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    const currentSignal = mocks.downloadRemoteFile.mock.calls[0]?.[2] as AbortSignal;

    prepareRemoteShareWait(Q1, 'song.mp3', 8);
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8, preload: true }),
      },
      conn,
    );

    expect(currentSignal.aborted).toBe(true);
    expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2);
    expect(getState('preload.ready')).toMatchObject({ queueItemId: Q1, sessionId: 8 });
    resolveCurrent(new File(['stale'], 'song.mp3', { type: 'audio/mpeg' }));
    await current;
  });

  it('drains an R2 next-track hint after a local current-file wait completes', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { prepareRemoteShareWait } = await import('../remote-share.ts');

    prepareRemoteShareWait(Q0, 'song.mp3', 7);
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8, preload: true }),
      },
      conn,
    );
    expect(mocks.downloadRemoteFile).not.toHaveBeenCalled();

    const localFile = new File(['local'], 'song.mp3', { type: 'audio/mpeg' });
    setState('files.current', {
      queueItemId: Q0,
      indexHint: 0,
      name: localFile.name,
      sessionId: 7,
      size: localFile.size,
      mime: localFile.type,
      blob: localFile,
    });
    setState('preload.ready', null);
    setState('preload.activeTarget', null);
    setState('playback.pendingRecoveryTarget', null);
    setState('playback.lifecycle', PLAYBACK_STATE.READY);

    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    expect(getState('preload.ready')).toMatchObject({ queueItemId: Q1, sessionId: 8 });
  });

  it('aborts a speculative GET as soon as its queue occurrence is removed', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getRemotePreloadOwnershipForTests } = await import('../remote-share.ts');
    const observedSignal: { current: AbortSignal | null } = { current: null };
    mocks.downloadRemoteFile.mockImplementationOnce(
      async (_descriptor, _onProgress, signal: AbortSignal) => {
        observedSignal.current = signal;
        return await new Promise<File>((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => reject(new DOMException('Removed queue item', 'AbortError')),
            { once: true },
          );
        });
      },
    );

    const preload = handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8, preload: true }),
      },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    expect(arrivingNextTrackId()).toBe(Q1);
    setState(
      'playlist.items',
      getState('playlist.items').filter((item) => item.queueItemId !== Q1),
    );

    expect(observedSignal.current?.aborted).toBe(true);
    expect(getState('preload.downloadingQueueItemId')).toBeNull();
    await preload;
    expect(getRemotePreloadOwnershipForTests().preloadQueueItemId).toBeNull();
  });

  it('discards a deferred next target when a newer direct jump becomes authoritative', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getRemotePreloadOwnershipForTests } = await import('../remote-share.ts');
    let resolveCurrent!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      () =>
        new Promise<File>((resolve) => {
          resolveCurrent = resolve;
        }),
    );

    const current = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 7 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8, preload: true }),
      },
      conn,
    );
    expect(getRemotePreloadOwnershipForTests().deferredQueueItemId).toBe(Q1);

    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_A, queueItemId: Q2, sessionId: 9 }),
      },
      conn,
    );
    expect(getRemotePreloadOwnershipForTests().deferredQueueItemId).toBeNull();
    expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2);

    resolveCurrent(new File(['stale'], 'song.mp3', { type: 'audio/mpeg' }));
    await current;
    await Promise.resolve();
    expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2);
  });

  it('does not revive a deferred preload after its foreground barrier is cancelled', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { cancelRemoteShareWait, getRemotePreloadOwnershipForTests } =
      await import('../remote-share.ts');
    let resolveCurrent!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      (_descriptor, _onProgress, signal: AbortSignal) =>
        new Promise<File>((resolve) => {
          resolveCurrent = resolve;
          expect(signal.aborted).toBe(false);
        }),
    );

    const current = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    const currentSignal = mocks.downloadRemoteFile.mock.calls[0]?.[2] as AbortSignal;
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8, preload: true }),
      },
      conn,
    );
    expect(getRemotePreloadOwnershipForTests().deferredQueueItemId).toBe(Q1);

    cancelRemoteShareWait('superseded-playback-owner');
    expect(currentSignal.aborted).toBe(true);
    expect(getRemotePreloadOwnershipForTests()).toMatchObject({
      foregroundQueueItemId: null,
      deferredQueueItemId: null,
    });

    resolveCurrent(new File(['stale'], 'song.mp3', { type: 'audio/mpeg' }));
    await current;
    await Promise.resolve();
    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
  });

  it('preserves the deferred successor when removing the current queue occurrence', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { cancelRemoteShareWait, getRemotePreloadOwnershipForTests, prepareRemoteShareWait } =
      await import('../remote-share.ts');

    prepareRemoteShareWait(Q0, 'song.mp3', 7);
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8, preload: true }),
      },
      conn,
    );
    expect(getRemotePreloadOwnershipForTests().deferredQueueItemId).toBe(Q1);

    setState(
      'playlist.items',
      getState('playlist.items').filter((item) => item.queueItemId !== Q0),
    );
    setState('playlist.currentQueueItemId', Q1);
    cancelRemoteShareWait('playlist-current-removed');
    expect(getRemotePreloadOwnershipForTests().deferredQueueItemId).toBe(Q1);

    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    expect(getState('preload.ready')).toMatchObject({ queueItemId: Q1, sessionId: 8 });
  });

  it('promotes a queued descriptor immediately when its track is selected', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getRemotePreloadOwnershipForTests, promoteRemotePreloadWait } =
      await import('../remote-share.ts');
    let resolveCurrent!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      (_descriptor, _onProgress, signal: AbortSignal) =>
        new Promise<File>((resolve) => {
          resolveCurrent = resolve;
          expect(signal.aborted).toBe(false);
        }),
    );

    const current = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    const currentSignal = mocks.downloadRemoteFile.mock.calls[0]?.[2] as AbortSignal;
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8, preload: true }),
      },
      conn,
    );

    expect(promoteRemotePreloadWait(Q1, 'song.mp3')).toBe(true);
    expect(currentSignal.aborted).toBe(true);
    expect(getRemotePreloadOwnershipForTests()).toMatchObject({
      foregroundQueueItemId: Q1,
      deferredQueueItemId: null,
    });
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2));

    resolveCurrent(new File(['stale'], 'song.mp3', { type: 'audio/mpeg' }));
    await current;
  });

  it('holds an explicit R2 preload descriptor until the current download completes', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    let resolveCurrent!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementationOnce(
      () =>
        new Promise<File>((resolve) => {
          resolveCurrent = resolve;
        }),
    );

    const current = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, delivery: 'r2' }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({
          objectId: OBJECT_2,
          queueItemId: Q1,
          sessionId: 8,
          delivery: 'r2',
          preload: true,
        }),
      },
      conn,
    );

    resolveCurrent(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await current;
    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    const currentReady = getState('preload.ready');
    if (!currentReady) throw new Error('expected completed current resident');
    setState('files.current', currentReady);
    setState('preload.ready', null);
    setState('preload.activeTarget', null);
    setState('preload.nextQueueItemId', null);
    setState('playback.pendingRecoveryTarget', null);
    setState('playback.lifecycle', PLAYBACK_STATE.READY);
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2));
  });

  it('accepts only an explicitly R2-routed descriptor', async () => {
    const { handleData } = await import('../../network/protocol.ts');

    const { delivery: _delivery, ...unrouted } = descriptor();
    await handleData({ type: MSG.REMOTE_FILE_SHARE, ...unrouted }, conn);
    expect(mocks.downloadRemoteFile).not.toHaveBeenCalled();

    await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor({ delivery: 'r2' }) }, conn);
    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
  });

  it('rejects a descriptor issued for a different room', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    setState('network.sessionCode', '654321');

    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ roomId: '123456', delivery: 'r2' }),
      },
      conn,
    );

    expect(mocks.downloadRemoteFile).not.toHaveBeenCalled();
  });

  it('clears guest delivery markers when switching directly between room codes', async () => {
    const { isGuestR2FileDelivery, recordGuestFileDelivery } =
      await import('../file-delivery-policy.ts');
    recordGuestFileDelivery(Q0, 7, 'r2');
    expect(isGuestR2FileDelivery(Q0, 7)).toBe(true);

    bus.emit('state:network.sessionCode', '654321', 'network.sessionCode');

    expect(isGuestR2FileDelivery(Q0, 7)).toBe(false);
  });

  it('clears guest R2 authority and aborts its download when the host connection is replaced', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { isGuestR2FileDelivery, recordGuestFileDelivery } =
      await import('../file-delivery-policy.ts');
    const observedSignal: { current: AbortSignal | null } = { current: null };
    mocks.downloadRemoteFile.mockImplementationOnce(
      async (_descriptor, _onProgress, signal: AbortSignal) => {
        observedSignal.current = signal;
        return await new Promise<File>((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => reject(new DOMException('Replaced host connection', 'AbortError')),
            { once: true },
          );
        });
      },
    );
    recordGuestFileDelivery(Q0, 7, 'r2');

    const pending = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ delivery: 'r2' }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());

    const replacement = dataConnection('host-2');
    setState('network.hostConn', replacement);

    expect(isGuestR2FileDelivery(Q0, 7)).toBe(false);
    expect(observedSignal.current?.aborted).toBe(true);
    await pending;
    expect(getState('share.remote').download.status).toBe('idle');
  });

  it('sends the host nothing when the guest host connection opens', async () => {
    // Old-version removal train 2 (OV-F06): hosts route local guests by room
    // size alone since train 1, so the guest no longer advertises R2 support.
    const { safeSend } = await import('../../network/peer.ts');
    setState('network.appRole', 'guest');
    setState('network.hostConn', conn);

    bus.emit('network:peer-connected', conn);

    expect(safeSend).not.toHaveBeenCalled();
  });

  it('routes nine local guests through R2 and ignores a 9.0.14 guest capability frame', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const { freezeFileDeliveryMode, getDirectFilePeers, getR2FileTargets } =
      await import('../file-delivery-policy.ts');
    setState('network.appRole', 'host');
    setState('network.hostConn', null);

    const peers = Array.from({ length: 9 }, (_, index) => {
      const id = `local-guest-${index + 1}`;
      return {
        id,
        status: 'connected' as const,
        slot: index + 1,
        label: id,
        conn: dataConnection(id),
        isOp: false,
        preloadedQueueItemIds: new Set(),
        isDataTarget: true,
        connectionType: 'local' as const,
        joinOrder: index + 1,
        lastHeartbeat: 0,
      } satisfies ConnectedPeer;
    });
    const target = peers[8]!;
    setState('network.connectedPeers', peers);
    setState(
      'network.activeHostConnByPeerId',
      new Map(peers.map((peer) => [peer.id, peer.conn as DataConnection])),
    );
    expect(freezeFileDeliveryMode(11)).toBe('r2-fanout');
    expect(getDirectFilePeers(11)).toHaveLength(0);
    expect(getR2FileTargets(11)).toHaveLength(9);

    const next = new File(['next'], 'next.flac', { type: 'audio/flac' });
    setState(
      'playlist.items',
      getState('playlist.items').map((item) =>
        item.queueItemId === Q1 ? { ...item, name: next.name, file: next } : item,
      ),
    );
    setState('preload.activeTarget', {
      queueItemId: Q1,
      indexHint: 1,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 11,
    });
    setState('preload.ready', {
      queueItemId: Q1,
      indexHint: 1,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 11,
      blob: next,
    });

    // A 9.0.14 guest still sends this frame once. The kind is gone, so it has
    // no validator or handler, and the route was already R2 when the session
    // froze: nothing to recover and no descriptor replay.
    await handleData(
      { type: 'file-r2-capability', version: 1, localAudience: true },
      target.conn as DataConnection,
    );

    expect(getDirectFilePeers(11)).toHaveLength(0);
    expect(getR2FileTargets(11)).toHaveLength(9);
    expect(mocks.uploadRemoteFile).not.toHaveBeenCalled();
    expect(safeSend).not.toHaveBeenCalled();
  });

  it('does not let a stale descriptor replace a newer transfer owner', async () => {
    const { handleData } = await import('../../network/protocol.ts');

    setState('playlist.currentQueueItemId', Q1);
    setState('playback.pendingRecoveryTarget', {
      queueItemId: Q1,
      indexHint: 1,
      name: 'newer.mp3',
    });
    setState('transfer.meta', {
      queueItemId: Q1,
      indexHint: 1,
      name: 'newer.mp3',
      sessionId: 9,
    });
    setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);

    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 7 }) },
      conn,
    );

    expect(mocks.downloadRemoteFile).not.toHaveBeenCalled();
    expect(getState('playlist.currentQueueItemId')).toBe(Q1);
    expect(getState('playback.pendingRecoveryTarget')?.queueItemId).toBe(Q1);
    expect(getState('transfer.meta')).toEqual(
      expect.objectContaining({ queueItemId: Q1, sessionId: 9 }),
    );
  });

  it('allows a descriptor to bootstrap when the current target stayed null', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    setState('playlist.currentQueueItemId', null);
    setState('playback.pendingRecoveryTarget', null);
    setState('transfer.meta', null);

    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 7 }) },
      conn,
    );

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(getState('playlist.currentQueueItemId')).toBe(Q0);
  });

  it('does not reject an iOS download from a predicted crypto memory peak', async () => {
    vi.useFakeTimers();
    const originalUserAgent = Object.getOwnPropertyDescriptor(navigator, 'userAgent');
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone)',
    });
    try {
      const { handleData } = await import('../../network/protocol.ts');
      const { sendToHost } = await import('../../network/peer.ts');
      const { showToast } = await import('../../ui/toast.ts');
      setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);
      const size = 81 * 1024 * 1024;
      await handleData(
        {
          type: MSG.REMOTE_FILE_SHARE,
          ...descriptor({ size, storedSize: size }),
        },
        conn,
      );

      expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
      expect(getState('share.remote').download.status).toBe('ready');
      expect(mocks.transition).not.toHaveBeenCalledWith({ type: 'REMOTE_FILE_UNAVAILABLE' });
      expect(sendToHost).not.toHaveBeenCalledWith({
        type: MSG.GUEST_DECODE_FAILED,
        queueItemId: Q0,
      });

      vi.mocked(showToast).mockClear();
      await vi.advanceTimersByTimeAsync(6 * 60_000);
      expect(showToast).not.toHaveBeenCalledWith('share.remote.timeout');
    } finally {
      vi.useRealTimers();
      if (originalUserAgent) Object.defineProperty(navigator, 'userAgent', originalUserAgent);
    }
  });

  it('starts remote XHR without waiting for a native decode lease', async () => {
    const originalUserAgent = Object.getOwnPropertyDescriptor(navigator, 'userAgent');
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone)',
    });
    const { setCurrentAudioBuffer } = await import('../../player/_state.ts');
    const { reserveDecodeMemory } = await import('../../player/decode-admission.ts');
    setCurrentAudioBuffer(null);
    const decodeLease = reserveDecodeMemory(1);

    try {
      const { handleData } = await import('../../network/protocol.ts');
      setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);
      const size = 80 * 1024 * 1024;
      const pending = handleData(
        {
          type: MSG.REMOTE_FILE_SHARE,
          ...descriptor({ size, storedSize: size }),
        },
        conn,
      );

      await Promise.resolve();
      expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();

      await pending;
      expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
      expect(getState('share.remote').download.status).toBe('ready');
    } finally {
      decodeLease.release();
      if (originalUserAgent) Object.defineProperty(navigator, 'userAgent', originalUserAgent);
    }
  });

  it('does not apply the room wait deadline to a progressing remote XHR', async () => {
    vi.useFakeTimers();
    try {
      const { handleData } = await import('../../network/protocol.ts');
      const { showToast } = await import('../../ui/toast.ts');
      setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);
      let resolveDownload!: (file: File) => void;
      mocks.downloadRemoteFile.mockImplementationOnce(
        () =>
          new Promise<File>((resolve) => {
            resolveDownload = resolve;
          }),
      );

      const pending = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor() }, conn);
      await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
      await vi.advanceTimersByTimeAsync(6 * 60_000);

      expect(showToast).not.toHaveBeenCalledWith('share.remote.timeout');
      expect(mocks.transition).not.toHaveBeenCalledWith({ type: 'REMOTE_FILE_UNAVAILABLE' });

      resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
      await pending;
      expect(getState('share.remote').download.status).toBe('ready');
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases the remote wait immediately after a terminal download failure', async () => {
    vi.useFakeTimers();
    try {
      const { handleData } = await import('../../network/protocol.ts');
      const { showToast } = await import('../../ui/toast.ts');
      setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);
      mocks.downloadRemoteFile.mockRejectedValueOnce(
        new Error('REMOTE_SHARE_DOWNLOAD_SIZE_MISMATCH'),
      );

      await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor() }, conn);

      expect(getState('share.remote').download.status).toBe('error');
      expect(mocks.transition).toHaveBeenCalledWith({ type: 'REMOTE_FILE_UNAVAILABLE' });
      vi.mocked(showToast).mockClear();
      await vi.advanceTimersByTimeAsync(6 * 60_000);
      expect(showToast).not.toHaveBeenCalledWith('share.remote.timeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not let a superseded download failure detach its successor', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);

    let rejectSuccessor!: (error: Error) => void;
    mocks.downloadRemoteFile
      .mockImplementationOnce(
        (_descriptor, _onProgress, signal: AbortSignal) =>
          new Promise<File>((_resolve, reject) => {
            signal.addEventListener(
              'abort',
              () => reject(new DOMException('superseded', 'AbortError')),
              { once: true },
            );
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<File>((_resolve, reject) => {
            rejectSuccessor = reject;
          }),
      );

    const predecessor = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ objectId: OBJECT_1 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    const successor = handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 8 }),
      },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2));
    await predecessor;

    mocks.transition.mockClear();
    rejectSuccessor(new Error('REMOTE_SHARE_DOWNLOAD_SIZE_MISMATCH'));
    await successor;

    expect(getState('share.remote').download.status).toBe('error');
    expect(mocks.transition).toHaveBeenCalledWith({ type: 'REMOTE_FILE_UNAVAILABLE' });
  });

  it('does not let a cancelled same-object predecessor detach its retry successor', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { cancelRemoteShareWait } = await import('../remote-share.ts');
    setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);

    let rejectPredecessor!: (error: Error) => void;
    let rejectSuccessor!: (error: Error) => void;
    mocks.downloadRemoteFile
      .mockImplementationOnce(
        () =>
          new Promise<File>((_resolve, reject) => {
            rejectPredecessor = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<File>((_resolve, reject) => {
            rejectSuccessor = reject;
          }),
      );

    const predecessor = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ objectId: OBJECT_1 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());

    // Cancellation clears the active slot immediately even though the browser
    // operation may settle later. A retry for the same R2 object can therefore
    // become the new owner before the predecessor's Promise rejects.
    cancelRemoteShareWait('same-object-retry');
    setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);
    const successor = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ objectId: OBJECT_1 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2));

    rejectPredecessor(new DOMException('cancelled', 'AbortError'));
    await predecessor;

    mocks.transition.mockClear();
    rejectSuccessor(new Error('REMOTE_SHARE_DOWNLOAD_SIZE_MISMATCH'));
    await successor;

    expect(getState('share.remote').download.status).toBe('error');
    expect(mocks.transition).toHaveBeenCalledWith({ type: 'REMOTE_FILE_UNAVAILABLE' });
  });

  it('accepts the active remote descriptor while currently in YouTube playback', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    setPlaybackYouTubePlaying();

    await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor() }, conn);

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(mocks.transition).toHaveBeenCalledWith({ type: 'PRELOAD_FILE_READY', queueItemId: Q0 });
  });

  it('does not treat same-name/size bytes from another R2 object as already loaded', async () => {
    const { handleData } = await import('../../network/protocol.ts');

    const current = new File(['data'], 'song.mp3', { type: 'audio/mpeg' });
    setState('files.current', {
      queueItemId: Q0,
      indexHint: 0,
      name: 'song.mp3',
      size: 4,
      mime: 'audio/mpeg',
      sessionId: 7,
      objectId: 'different-object',
      blob: current,
    });

    await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor() }, conn);

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
  });

  it.each([
    { lifecycle: PLAYBACK_STATE.PLAYING, decoded: true, downloads: 0 },
    { lifecycle: PLAYBACK_STATE.PAUSED, decoded: true, downloads: 0 },
    { lifecycle: PLAYBACK_STATE.READY, decoded: true, downloads: 0 },
    { lifecycle: PLAYBACK_STATE.DECODING, decoded: false, downloads: 0 },
    { lifecycle: PLAYBACK_STATE.FAILED, decoded: false, downloads: 1 },
    { lifecycle: PLAYBACK_STATE.PAUSED, decoded: false, downloads: 1 },
  ])(
    'downloads a renewed object of the current transfer $downloads times ($lifecycle, decoded: $decoded)',
    async ({ lifecycle, decoded, downloads }) => {
      const { handleData } = await import('../../network/protocol.ts');
      const { getCurrentAudioBuffer, setCurrentAudioBuffer } =
        await import('../../player/_state.ts');
      const resident = {
        queueItemId: Q0,
        indexHint: 0,
        name: 'song.mp3',
        size: 4,
        mime: 'audio/mpeg',
        sessionId: 7,
        objectId: 'object-that-expired',
        blob: new File(['data'], 'song.mp3', { type: 'audio/mpeg' }),
      };
      const buffer = decoded ? ({ duration: 60 } as unknown as AudioBuffer) : null;
      setState('files.current', resident);
      setState('playback.lifecycle', lifecycle);
      setCurrentAudioBuffer(buffer);
      try {
        await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor() }, conn);

        expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(downloads);
        if (downloads === 0) {
          expect(getState('files.current')).toEqual(resident);
          expect(getCurrentAudioBuffer()).toBe(buffer);
          expect(getState('playback.lifecycle')).toBe(lifecycle);
        }
      } finally {
        setCurrentAudioBuffer(null);
      }
    },
  );

  it('does not promote a same-name/size preload from another R2 object', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getState } = await import('../../core/state.ts');

    const preloaded = new File(['data'], 'song.mp3', { type: 'audio/mpeg' });
    setState('preload.ready', {
      queueItemId: Q0,
      indexHint: 0,
      name: 'song.mp3',
      size: 4,
      mime: 'audio/mpeg',
      sessionId: 7,
      objectId: 'different-object',
      blob: preloaded,
    });

    await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor() }, conn);

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(getState('preload.activeTarget')).toMatchObject({ objectId: OBJECT_1 });
  });

  it('does not let synchronous preload activation clear a successor request', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { beginFileRequest, getCurrentFileRequestOwnerForTests } =
      await import('../../network/file-request-authority.ts');
    const preloaded = new File(['data'], 'song.mp3', { type: 'audio/mpeg' });
    setState('preload.ready', {
      queueItemId: Q0,
      indexHint: 0,
      name: 'song.mp3',
      size: 4,
      mime: 'audio/mpeg',
      sessionId: 7,
      objectId: OBJECT_1,
      blob: preloaded,
    });
    beginFileRequest(conn, Q0, 7);
    let successor: ReturnType<typeof beginFileRequest> | null = null;
    const unsubscribe = bus.on('storage:use-preloaded', () => {
      successor = beginFileRequest(conn, Q0, 7);
    });

    try {
      await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor() }, conn);
    } finally {
      unsubscribe();
    }

    expect(successor).not.toBeNull();
    expect(getCurrentFileRequestOwnerForTests()).toBe(successor);
  });

  it('releases an active remote-share wait when the host reports the file unavailable', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getState } = await import('../../core/state.ts');
    const { showToast } = await import('../../ui/toast.ts');

    setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);
    setState('playback.pendingRecoveryTarget', {
      queueItemId: Q2,
      indexHint: 2,
      name: 'missing.mp3',
    });
    setState('transfer.meta', {
      queueItemId: Q2,
      indexHint: 2,
      name: 'missing.mp3',
      sessionId: 11,
    });

    await handleData(
      {
        type: MSG.REMOTE_FILE_UNAVAILABLE,
        name: 'missing.mp3',
        queueItemId: Q2,
        sessionId: 11,
        delivery: 'r2',
      },
      conn,
    );

    expect(showToast).toHaveBeenCalledWith('chat.remote_upload_failed_system_message');
    expect(getState('share.remote').download).toMatchObject({
      status: 'error',
      progress: 0,
      error: 'chat.remote_upload_failed_system_message',
    });
    expect(mocks.transition).toHaveBeenCalledWith({ type: 'REMOTE_FILE_UNAVAILABLE' });
  });

  it('settles only the exact pending request on a remote descriptor', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { beginFileRequest, getCurrentFileRequestOwnerForTests } =
      await import('../../network/file-request-authority.ts');

    beginFileRequest(conn, Q0, 7);
    await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor() }, conn);
    expect(getCurrentFileRequestOwnerForTests()).toBeNull();

    const successor = beginFileRequest(conn, Q1, 9);
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q0, sessionId: 7 }),
      },
      conn,
    );
    expect(getCurrentFileRequestOwnerForTests()).toBe(successor);
  });

  it('does not settle an unscoped successor with a stale same-queue descriptor', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { beginFileRequest, getCurrentFileRequestOwnerForTests } =
      await import('../../network/file-request-authority.ts');

    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_1, queueItemId: Q0, sessionId: 9 }),
      },
      conn,
    );
    const successor = beginFileRequest(conn, Q0);

    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q0, sessionId: 7 }),
      },
      conn,
    );

    expect(getCurrentFileRequestOwnerForTests()).toBe(successor);
  });

  it('settles the exact pending request when remote bytes are unavailable', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { beginFileRequest, getCurrentFileRequestOwnerForTests } =
      await import('../../network/file-request-authority.ts');

    setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);
    setState('playback.pendingRecoveryTarget', {
      queueItemId: Q2,
      indexHint: 2,
      name: 'missing.mp3',
    });
    setState('transfer.meta', {
      queueItemId: Q2,
      indexHint: 2,
      name: 'missing.mp3',
      sessionId: 11,
    });
    beginFileRequest(conn, Q2, 11);

    await handleData(
      {
        type: MSG.REMOTE_FILE_UNAVAILABLE,
        name: 'missing.mp3',
        queueItemId: Q2,
        sessionId: 11,
        delivery: 'r2',
      },
      conn,
    );

    expect(getCurrentFileRequestOwnerForTests()).toBeNull();
  });

  it('ignores stale remote-file-unavailable notices outside the active wait context', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { beginFileRequest, getCurrentFileRequestOwnerForTests } =
      await import('../../network/file-request-authority.ts');

    setState('playback.lifecycle', PLAYBACK_STATE.AWAITING_PRELOAD);
    setState('playback.pendingRecoveryTarget', {
      queueItemId: Q2,
      indexHint: 2,
      name: 'target.mp3',
    });
    setState('transfer.meta', { queueItemId: Q2, indexHint: 2, name: 'target.mp3', sessionId: 11 });
    const successor = beginFileRequest(conn, Q1, 11);

    await handleData(
      {
        type: MSG.REMOTE_FILE_UNAVAILABLE,
        name: 'old.mp3',
        queueItemId: Q1,
        sessionId: 11,
        delivery: 'r2',
      },
      conn,
    );

    expect(mocks.transition).not.toHaveBeenCalledWith({ type: 'REMOTE_FILE_UNAVAILABLE' });
    expect(getCurrentFileRequestOwnerForTests()).toBe(successor);
  });

  // The same object may be rebased to a newer playback context while its bytes
  // are downloading. Deduplicate the bytes but publish the newest context.
  it('publishes the latest context when a same-object descriptor arrives mid-download', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getState } = await import('../../core/state.ts');

    let resolveDownload!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementation(
      () =>
        new Promise<File>((resolve) => {
          resolveDownload = resolve;
        }),
    );
    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);

    const first = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q3, sessionId: 7 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());

    // Same objectId, rebased context — must dedup the download, not the context.
    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 9 }) },
      conn,
    );
    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    // Wait machinery re-pointed to the new context.
    expect(getState('playback.pendingRecoveryTarget')).toMatchObject({ queueItemId: Q0 });
    expect(getState('playlist.currentQueueItemId')).toBe(Q0);

    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await first;

    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q0, sessionId: 9 });
    expect(getState('preload.nextQueueItemId')).toBe(Q0);
    expect(mocks.transition).toHaveBeenCalledWith({ type: 'PRELOAD_FILE_READY', queueItemId: Q0 });
    expect(usePreloaded).toHaveBeenCalledWith(Q0, 'song.mp3', 9);
  });

  it('rebinds an in-flight same-qid/object download to only the newer session', async () => {
    const { handleData } = await import('../../network/protocol.ts');

    let resolveDownload!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementation(
      () =>
        new Promise<File>((resolve) => {
          resolveDownload = resolve;
        }),
    );
    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);

    const first = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 7 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());

    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 9 }) },
      conn,
    );

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(getState('preload.activeTarget')).toMatchObject({
      queueItemId: Q0,
      sessionId: 9,
      objectId: OBJECT_1,
    });
    expect(getState('transfer.meta')).toMatchObject({ queueItemId: Q0, sessionId: 9 });

    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await first;

    expect(getState('preload.ready')).toMatchObject({
      queueItemId: Q0,
      sessionId: 9,
      objectId: OBJECT_1,
    });
    expect(usePreloaded).toHaveBeenCalledTimes(1);
    expect(usePreloaded).toHaveBeenCalledWith(Q0, 'song.mp3', 9);
    expect(usePreloaded).not.toHaveBeenCalledWith(Q0, 'song.mp3', 7);
  });

  // A targeted response may pair the current sessionId with an older requested
  // queue occurrence. Same-object re-pointing requires a strictly newer session.
  it('does not rewind the wait when a late same-object descriptor carries a non-newer context', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getState } = await import('../../core/state.ts');

    let resolveDownload!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementation(
      () =>
        new Promise<File>((resolve) => {
          resolveDownload = resolve;
        }),
    );

    // Active download for the CURRENT context: Q1, sessionId 9.
    const first = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q1, sessionId: 9 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());

    // Late composed-stale response: same object, same (current) sessionId,
    // stale Q0 occurrence. It must be pure-deduped with no context rewind.
    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 9 }) },
      conn,
    );
    // Genuinely old descriptor (older sessionId) — also ignored.
    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 7 }) },
      conn,
    );

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();
    expect(getState('playback.pendingRecoveryTarget')).toMatchObject({ queueItemId: Q1 });
    expect(getState('playlist.currentQueueItemId')).toBe(Q1);

    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await first;

    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q1, sessionId: 9 });
    expect(getState('preload.nextQueueItemId')).toBe(Q1);
    expect(mocks.transition).toHaveBeenCalledWith({ type: 'PRELOAD_FILE_READY', queueItemId: Q1 });
    expect(mocks.transition).not.toHaveBeenCalledWith({
      type: 'PRELOAD_FILE_READY',
      queueItemId: Q0,
    });
  });

  // The monotonic context gate must outlive the download because control
  // responses and R2 completion are independently ordered.
  it('ignores a stale same-object descriptor arriving after the download completed', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getState } = await import('../../core/state.ts');

    let resolveDownload!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementation(
      () =>
        new Promise<File>((resolve) => {
          resolveDownload = resolve;
        }),
    );

    const first = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q1, sessionId: 9 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await first; // download done, _activeDownload cleared

    // Late composed-stale responses — same object, non-newer context.
    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 9 }) },
      conn,
    );
    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 7 }) },
      conn,
    );

    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce(); // no re-download
    expect(getState('playback.pendingRecoveryTarget')).toMatchObject({ queueItemId: Q1 });
    expect(getState('playlist.currentQueueItemId')).toBe(Q1);
    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q1, sessionId: 9 });
    expect(mocks.transition).not.toHaveBeenCalledWith({
      type: 'PRELOAD_FILE_READY',
      queueItemId: Q0,
    });
  });

  // Recovery may re-upload the same playback context as a new R2 object after
  // descriptor expiry, so the retry exemption cannot depend on objectId.
  it('accepts a re-issued object for the same playback context (host cache expired)', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getState } = await import('../../core/state.ts');

    let resolveDownload!: (file: File) => void;
    let rejectDownload!: (err: unknown) => void;
    mocks.downloadRemoteFile.mockImplementation(
      () =>
        new Promise<File>((resolve, reject) => {
          resolveDownload = resolve;
          rejectDownload = reject;
        }),
    );

    // Adopt the context, then fail before retaining a blob so recovery must
    // fetch the replacement object rather than use the promotion fast path.
    const first = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q1, sessionId: 9 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    rejectDownload(new Error('REMOTE_SHARE_DOWNLOAD_EXPIRED'));
    await first;

    // Composed-stale under the new object: different queue occurrence, same sid.
    // still blocked (rewind protection must not regress).
    await handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q0, sessionId: 9 }),
      },
      conn,
    );
    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();

    // Legit recovery re-issue: same context {Q1, sid 9}, new objectId.
    const second = handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor({ objectId: OBJECT_2, queueItemId: Q1, sessionId: 9 }),
      },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2));
    const reissued = new File(['newB'], 'song.mp3', { type: 'audio/mpeg' });
    resolveDownload(reissued);
    await second;

    expect(getState('preload.ready')?.blob).toBe(reissued);
    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q1, sessionId: 9 });
    expect(getState('playback.pendingRecoveryTarget')).toMatchObject({ queueItemId: Q1 });
  });

  it('still accepts a genuinely newer same-object context after the download completed', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getState } = await import('../../core/state.ts');

    let resolveDownload!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementation(
      () =>
        new Promise<File>((resolve) => {
          resolveDownload = resolve;
        }),
    );

    const first = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q1, sessionId: 9 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());
    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await first;

    // Host re-selected the duplicate entry — strictly newer sessionId.
    const second = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q0, sessionId: 10 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2));
    expect(getState('playback.pendingRecoveryTarget')).toMatchObject({ queueItemId: Q0 });
    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await second;

    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q0, sessionId: 10 });
  });

  it('still dedups an identical re-sent descriptor without disturbing the wait', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    const { getState } = await import('../../core/state.ts');

    let resolveDownload!: (file: File) => void;
    mocks.downloadRemoteFile.mockImplementation(
      () =>
        new Promise<File>((resolve) => {
          resolveDownload = resolve;
        }),
    );

    const first = handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q3, sessionId: 7 }) },
      conn,
    );
    await vi.waitFor(() => expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce());

    // Identical context re-send (e.g. REQUEST_CURRENT_FILE response racing
    // the original broadcast) — pure dedup, single download, same publish.
    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ queueItemId: Q3, sessionId: 7 }) },
      conn,
    );
    expect(mocks.downloadRemoteFile).toHaveBeenCalledOnce();

    resolveDownload(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));
    await first;

    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q3, sessionId: 7 });
    expect(mocks.transition).toHaveBeenCalledWith({ type: 'PRELOAD_FILE_READY', queueItemId: Q3 });
  });

  it('retries one no-progress download stall as a transient transport failure', async () => {
    const { handleData } = await import('../../network/protocol.ts');
    mocks.downloadRemoteFile
      .mockRejectedValueOnce(new Error('REMOTE_SHARE_DOWNLOAD_STALLED'))
      .mockResolvedValueOnce(new File(['data'], 'song.mp3', { type: 'audio/mpeg' }));

    // The file looks expired to a device whose clock is fast.
    await handleData(
      { type: MSG.REMOTE_FILE_SHARE, ...descriptor({ expiresAt: Date.now() - 300_000 }) },
      conn,
    );

    expect(mocks.downloadRemoteFile).toHaveBeenCalledTimes(2);
    expect(getState('preload.activeTarget')).toMatchObject({ objectId: OBJECT_1, sessionId: 7 });
  });
});

// Uploads may finish after navigation to warm the descriptor cache and serve
// shared recovery waiters. Completion-time target, identity, and ownership
// gates decide whether the descriptor may still be broadcast.
describe('host-side completion-time broadcast gate (HET-3)', () => {
  function remotePeer(): ConnectedPeer {
    return {
      id: 'guest-remote-1',
      slot: 1,
      label: 'Guest 1',
      conn: { open: true, peer: 'guest-remote-1' } as DataConnection,
      isOp: false,
      preloadedQueueItemIds: new Set<string>(),
      status: 'connected',
      isDataTarget: true,
      joinOrder: 1,
      connectionType: 'remote',
      lastHeartbeat: Date.now(),
    };
  }

  function localPeer(): ConnectedPeer {
    return {
      id: 'guest-local-1',
      slot: 2,
      label: 'Guest 2',
      conn: { open: true, peer: 'guest-local-1' } as DataConnection,
      isOp: false,
      preloadedQueueItemIds: new Set<string>(),
      status: 'connected',
      isDataTarget: true,
      joinOrder: 2,
      connectionType: 'local',
      lastHeartbeat: Date.now(),
    };
  }

  function fileItem(file: File, queueItemId = Q0): PlaylistItem {
    return { queueItemId, type: 'file', file, name: file.name, videoId: null, playlistId: null };
  }

  function setHostFile(file: File, queueItemId: string, sessionId: number): void {
    setState('playlist.currentQueueItemId', queueItemId);
    setState('files.current', {
      queueItemId,
      indexHint: queueItemId === Q0 ? 0 : 1,
      name: file.name,
      sessionId,
      size: file.size,
      mime: file.type,
      blob: file,
    });
  }

  let resolveUpload!: (d: RemoteFileSharePayload) => void;

  /** Let an upload that keeps failing use up its repeats. */
  async function settleRetries(share: Promise<void>): Promise<void> {
    await vi.advanceTimersByTimeAsync(22_000);
    await share;
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    resetState();
    // Session boundary: resets module-local remote-share state (upload map,
    // descriptor cache) registered by prior initRemoteShare calls — module
    // state would otherwise leak across tests.
    bus.emit('state:network.sessionCode', null, 'network.sessionCode');
    bus.clear();
    vi.clearAllMocks();

    // Host role: no hostConn, one connected remote guest as broadcast target.
    setState('network.hostConn', null);
    setState('network.connectedPeers', [remotePeer()]);

    mocks.uploadRemoteFile.mockImplementation(
      () =>
        new Promise<RemoteFileSharePayload>((resolve) => {
          resolveUpload = resolve;
        }),
    );

    const { initRemoteShare } = await import('../remote-share.ts');
    initRemoteShare();
  });

  it('never creates a second remote-share object for PRO room media', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const file = new File(['canonical-r2'], 'persistent.flac', { type: 'audio/flac' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'local-device',
      epoch: 5,
      snapshotRevision: 9,
      capabilities: ['playback.control'],
    });

    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });

    expect(mocks.uploadRemoteFile).not.toHaveBeenCalled();
  });

  it('refuses a file over the size limit once for each guest, however often it is replayed', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { isR2DeliveryRefused } = await import('../file-delivery-policy.ts');
    const { sendSystemMessage } = await import('../../chat/protocol.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const { showLoader, showToast } = await import('../../ui/toast.ts');
    const file = new File(['aaaa'], 'long-mix.flac', { type: 'audio/flac' });
    Object.defineProperty(file, 'size', { value: REMOTE_SHARE_MAX_BYTES + 1 });
    const first = remotePeer();
    const late = { ...remotePeer(), id: 'late', conn: dataConnection('late') };
    setState('network.connectedPeers', [first]);
    setState('playlist.items', [fileItem(file, Q0)]);

    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0, preload: true });
    expect(safeSend).not.toHaveBeenCalled();

    setHostFile(file, Q0, 7);
    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    await shareRemoteFileIfNeeded(file, 7, first.conn!, { queueItemId: Q0 });
    setState('network.connectedPeers', [first, late]);
    await shareRemoteFileIfNeeded(file, 7, late.conn, { queueItemId: Q0 });

    const unavailable = expect.objectContaining({
      type: MSG.REMOTE_FILE_UNAVAILABLE,
      reason: 'too-large',
    });
    expect(vi.mocked(safeSend).mock.calls).toEqual([
      [first.conn, unavailable],
      [first.conn, unavailable],
      [late.conn, unavailable],
    ]);
    expect(vi.mocked(sendSystemMessage).mock.calls).toEqual([
      [first.conn, 'chat.remote_file_too_large_system_message'],
      [late.conn, 'chat.remote_file_too_large_system_message'],
    ]);
    expect(isR2DeliveryRefused(late.conn, 7)).toBe(true);
    expect(showToast).toHaveBeenCalledExactlyOnceWith('share.remote.upload_failed');
    expect(showLoader).not.toHaveBeenCalled();
    expect(mocks.uploadRemoteFile).not.toHaveBeenCalled();

    // Selecting it again later is a new occurrence with a new session.
    setHostFile(file, Q0, 9);
    await shareRemoteFileIfNeeded(file, 9, undefined, { queueItemId: Q0 });
    expect(showToast).toHaveBeenCalledTimes(2);
  });

  it('marks a failed upload as refused until the next try of the same session', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { isR2DeliveryRefused } = await import('../file-delivery-policy.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    const peer = remotePeer();
    setState('network.connectedPeers', [peer]);
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    mocks.uploadRemoteFile.mockRejectedValueOnce(new Error('REMOTE_SHARE_SESSION_HTTP_429'));

    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    expect(isR2DeliveryRefused(peer.conn!, 7)).toBe(true);

    const retry = shareRemoteFileIfNeeded(file, 7, peer.conn!, { queueItemId: Q0 });
    expect(isR2DeliveryRefused(peer.conn!, 7)).toBe(false);
    resolveUpload(descriptor());
    await retry;
  });

  it('uploads again by itself after a passing fault, without telling the guests', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const { showLoader, showToast } = await import('../../ui/toast.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    mocks.uploadRemoteFile
      .mockRejectedValueOnce(new Error('REMOTE_SHARE_UPLOAD_NETWORK'))
      .mockRejectedValueOnce(new Error('REMOTE_SHARE_SESSION_NETWORK'))
      .mockResolvedValueOnce(descriptor());

    const share = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    // The load of the track may just have said the same: one notice is enough.
    expect(showToast).toHaveBeenCalledExactlyOnceWith('transfer.sending', {
      givesWay: true,
      yields: true,
    });
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2);
    expect(showLoader).not.toHaveBeenCalledWith(false, undefined, 'remote-share-upload');
    await vi.advanceTimersByTimeAsync(5_000);
    await share;

    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(3);
    expect(vi.mocked(safeSend).mock.calls).toEqual([
      [
        expect.objectContaining({ peer: 'guest-remote-1' }),
        expect.objectContaining({ type: MSG.REMOTE_FILE_SHARE, sessionId: 7 }),
      ],
    ]);
    expect(showToast).toHaveBeenLastCalledWith('share.remote.upload_ready', { givesWay: true });
  });

  it.each([
    'REMOTE_SHARE_SESSION_HTTP_403',
    'REMOTE_SHARE_SESSION_HTTP_500',
    'REMOTE_SHARE_BAD_COMPLETE_RESPONSE',
  ])('uploads again for the guest that asks at the next play after %s', async (failure) => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const { showDialog } = await import('../../ui/dialog.ts');
    vi.mocked(showDialog).mockClear();
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    mocks.uploadRemoteFile.mockRejectedValueOnce(new Error(failure));
    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    const [guest] = getState('network.connectedPeers') as ConnectedPeer[];
    expect(safeSend).toHaveBeenCalledWith(
      guest!.conn,
      expect.objectContaining({ type: MSG.REMOTE_FILE_UNAVAILABLE, limited: false }),
    );
    expect(showDialog).not.toHaveBeenCalled();

    vi.mocked(safeSend).mockClear();
    mocks.uploadRemoteFile.mockResolvedValueOnce(descriptor());
    await shareRemoteFileIfNeeded(file, 7, guest!.conn!, { queueItemId: Q0 });
    expect(safeSend).toHaveBeenCalledExactlyOnceWith(
      guest!.conn,
      expect.objectContaining({ type: MSG.REMOTE_FILE_SHARE, sessionId: 7 }),
    );
  });

  it('starts the wait after a refusal by the server only when the next upload moves', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    const announced = () =>
      vi.mocked(safeSend).mock.calls.filter(([, message]) => message.type === MSG.FILE_PREPARE);
    mocks.uploadRemoteFile.mockRejectedValueOnce(new Error('REMOTE_SHARE_SESSION_HTTP_409'));
    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    // A room that is still full refuses again, which must not show as a new wait.
    mocks.uploadRemoteFile.mockRejectedValueOnce(new Error('REMOTE_SHARE_SESSION_HTTP_409'));
    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    expect(announced()).toEqual([]);

    // A try that starts over after a passing fault has not moved anything either.
    for (const tryTakesMs of [0, 60_000]) {
      for (const reason of ['REMOTE_SHARE_SESSION_NETWORK', 'REMOTE_SHARE_SESSION_HTTP_409']) {
        mocks.uploadRemoteFile.mockImplementationOnce(async (...[, , , options]) => {
          options.onUploadProgress(0);
          await new Promise((resolve) => setTimeout(resolve, tryTakesMs));
          throw new Error(reason);
        });
      }
      const refused = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
      await vi.advanceTimersByTimeAsync(2 * tryTakesMs + 3_000);
      await refused;
      expect(announced()).toEqual([]);
    }
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(6);

    const share = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    expect(announced()).toEqual([]);
    const { onUploadProgress } = mocks.uploadRemoteFile.mock.lastCall![3];
    onUploadProgress(0.01);
    onUploadProgress(0.02);
    expect(announced()).toEqual([
      [
        expect.objectContaining({ peer: 'guest-remote-1' }),
        expect.objectContaining({ sessionId: 7, uploading: true }),
      ],
    ]);
    resolveUpload(descriptor());
    await share;
  });

  it('tells a guest that gave up nothing during the demo, and of the upload once the demo is over', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    mocks.uploadRemoteFile.mockRejectedValueOnce(new Error('REMOTE_SHARE_SESSION_HTTP_409'));
    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    vi.mocked(safeSend).mockClear();

    const share = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    const { onUploadProgress } = mocks.uploadRemoteFile.mock.lastCall![3];
    setState('demo.active', true);
    onUploadProgress(0.1);
    expect(safeSend).not.toHaveBeenCalled();
    setState('demo.active', false);
    onUploadProgress(0.2);
    expect(safeSend).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ peer: 'guest-remote-1' }),
      expect.objectContaining({ type: MSG.FILE_PREPARE, sessionId: 7, uploading: true }),
    );
    resolveUpload(descriptor());
    await share;
  });

  describe('the retry dialog of a failed upload', () => {
    async function failCurrentUpload(
      file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' }),
    ) {
      const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
      const { safeSend } = await import('../../network/peer.ts');
      const { showDialog } = await import('../../ui/dialog.ts');
      const { showToast } = await import('../../ui/toast.ts');
      let answer!: (action: string) => void;
      vi.mocked(showDialog).mockReset();
      vi.mocked(showDialog).mockImplementation(
        () => new Promise((resolve) => (answer = (action) => resolve({ action }))),
      );
      setState('playlist.items', [fileItem(file, Q0)]);
      setHostFile(file, Q0, 7);
      const fail = async () => {
        mocks.uploadRemoteFile.mockRejectedValue(new Error('REMOTE_SHARE_UPLOAD_NETWORK'));
        await settleRetries(shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 }));
      };
      await fail();
      return {
        fail,
        safeSend: vi.mocked(safeSend),
        showDialog: vi.mocked(showDialog),
        showToast: vi.mocked(showToast),
        answer: async (action: string) => {
          answer(action);
          await vi.advanceTimersByTimeAsync(0);
        },
      };
    }

    it('uploads again for the guests that got nothing when the host asks for it', async () => {
      const { showDialog, showToast, safeSend, answer } = await failCurrentUpload();
      expect(showDialog).toHaveBeenCalledOnce();
      expect(showToast).not.toHaveBeenCalledWith('share.remote.network_error');
      // The layout for long notices breaks Korean inside a word.
      expect(showDialog.mock.calls[0]![0]).not.toHaveProperty('contentLayout');
      const served = { ...remotePeer(), id: 'served', conn: dataConnection('served') };
      setState('network.connectedPeers', [
        ...(getState('network.connectedPeers') as ConnectedPeer[]),
        served,
      ]);
      safeSend.mockClear();
      mocks.uploadRemoteFile.mockReset();
      mocks.uploadRemoteFile.mockResolvedValue(descriptor());
      await answer('ok');
      expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
      const guest = expect.objectContaining({ peer: 'guest-remote-1' });
      expect(safeSend.mock.calls).toEqual([
        [guest, expect.objectContaining({ type: MSG.FILE_PREPARE, uploading: true })],
        [guest, expect.objectContaining({ type: MSG.REMOTE_FILE_SHARE, sessionId: 7 })],
      ]);
    });

    it('tells every guest that gave up at once, and only once, that the upload began again', async () => {
      const second = { ...remotePeer(), id: 'second', conn: dataConnection('second') };
      setState('network.connectedPeers', [remotePeer(), second]);
      const { safeSend, answer } = await failCurrentUpload();
      const [first] = getState('network.connectedPeers') as ConnectedPeer[];
      const announced = () =>
        safeSend.mock.calls.filter(([, message]) => message.type === MSG.FILE_PREPARE);
      // Neither the first try nor the ones that the app repeats by itself say so.
      expect(announced()).toEqual([]);

      mocks.uploadRemoteFile.mockReset();
      mocks.uploadRemoteFile.mockReturnValue(new Promise(() => undefined));
      safeSend.mockClear();
      await answer('ok');
      const prepare = {
        type: MSG.FILE_PREPARE,
        name: 'track-a.mp3',
        queueItemId: Q0,
        sessionId: 7,
        mime: 'audio/mpeg',
        size: 4,
        delivery: 'r2',
        uploading: true,
      };
      expect(safeSend.mock.calls).toEqual([
        [first!.conn, prepare],
        [second.conn, prepare],
      ]);

      const { onUploadProgress } = mocks.uploadRemoteFile.mock.lastCall![3];
      bus.emit('orchestrator:peer-evaluated', 'second');
      await vi.advanceTimersByTimeAsync(59_000);
      onUploadProgress(0.1);
      expect(announced()).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1_000);
      onUploadProgress(0.2);
      expect(announced()).toHaveLength(4);
      expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    });

    it('leaves the guests alone that hold the file while it uploads again for another', async () => {
      const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
      const { completeHeldFileTransfer } = await import('../../storage/transfer-send.ts');
      const { safeSend } = await import('../../network/peer.ts');
      vi.mocked(safeSend).mockReturnValue(true);
      const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
      const described = remotePeer();
      setState('network.connectedPeers', [described]);
      setState('playlist.items', [fileItem(file, Q0)]);
      setHostFile(file, Q0, 7);
      mocks.uploadRemoteFile.mockResolvedValueOnce({
        ...descriptor(),
        expiresAt: Date.now() + 60_000,
      });
      await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
      await vi.advanceTimersByTimeAsync(60_000);

      const holding = { ...remotePeer(), id: 'holding', conn: dataConnection('holding') };
      const waiting = { ...remotePeer(), id: 'waiting', conn: dataConnection('waiting') };
      setState('network.connectedPeers', [described, holding, waiting]);
      setState('transfer.currentSessionId', 7);
      completeHeldFileTransfer(holding.conn, Q0, 7);
      const { answer } = await failCurrentUpload(file);
      vi.mocked(safeSend).mockClear();
      mocks.uploadRemoteFile.mockReset();
      mocks.uploadRemoteFile.mockReturnValue(new Promise(() => undefined));
      await answer('ok');

      expect(safeSend).toHaveBeenCalledExactlyOnceWith(
        waiting.conn,
        expect.objectContaining({ type: MSG.FILE_PREPARE, uploading: true }),
      );
    });

    it('asks again after a retry that failed, but not after the host closed it', async () => {
      const { showDialog, showToast, answer, fail } = await failCurrentUpload();
      await answer('ok');
      await vi.advanceTimersByTimeAsync(22_000);
      expect(showDialog).toHaveBeenCalledTimes(2);
      await answer('close');
      await fail();
      expect(showDialog).toHaveBeenCalledTimes(2);
      expect(showToast).toHaveBeenLastCalledWith('share.remote.network_error');
    });

    it('goes away with the track it is about', async () => {
      const { showDialog, answer } = await failCurrentUpload();
      const { signal } = showDialog.mock.calls[0]![0] as { signal: AbortSignal };
      setState('playlist.currentQueueItemId', Q1);
      expect(signal.aborted).toBe(true);
      mocks.uploadRemoteFile.mockClear();
      await answer('ok');
      expect(mocks.uploadRemoteFile).not.toHaveBeenCalled();
    });
  });

  it('uploads again after a passing fault during the demo, but says and sends nothing until it is over', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const { showToast } = await import('../../ui/toast.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('network.appRole', 'host');
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    mocks.uploadRemoteFile.mockRejectedValueOnce(new Error('REMOTE_SHARE_UPLOAD_NETWORK'));
    mocks.uploadRemoteFile.mockResolvedValueOnce(descriptor());
    const share = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    vi.mocked(showToast).mockClear();
    setState('demo.active', true);
    await vi.advanceTimersByTimeAsync(60_000);
    await share;
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2);
    expect(showToast).not.toHaveBeenCalled();
    expect(safeSend).not.toHaveBeenCalled();

    // The guest that asks after the demo gets the finished upload.
    setState('demo.active', false);
    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2);
    expect(safeSend).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ peer: 'guest-remote-1' }),
      expect.objectContaining({ type: MSG.REMOTE_FILE_SHARE, sessionId: 7 }),
    );
  });

  it.each([
    ['the track changes', () => setState('playlist.currentQueueItemId', Q1)],
    [
      'the last remote guest leaves',
      () => {
        setState('network.connectedPeers', []);
        bus.emit('network:peer-disconnected', 'guest-remote-1');
      },
    ],
    ['the room ends', () => bus.emit('state:network.sessionCode', null, 'network.sessionCode')],
  ])('does not upload again once %s during the wait', async (_label, change) => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('network.appRole', 'host');
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    mocks.uploadRemoteFile.mockRejectedValueOnce(new Error('REMOTE_SHARE_UPLOAD_NETWORK'));
    const share = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    await vi.advanceTimersByTimeAsync(1_000);
    change();
    await vi.advanceTimersByTimeAsync(60_000);
    await share;
    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(safeSend).not.toHaveBeenCalled();
  });

  /** A playing track, and the next one whose upload the preload plan asks for. */
  function setCurrentAndNextFile(): File {
    const current = new File(['aaaa'], 'current.mp3', { type: 'audio/mpeg' });
    const next = new File(['bbbb'], 'next.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(current, Q0), fileItem(next, Q1)]);
    setHostFile(current, Q0, 6);
    const meta = {
      queueItemId: Q1,
      indexHint: 1,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 7,
    };
    setState('preload.activeTarget', meta);
    setState('preload.ready', { ...meta, blob: next });
    return next;
  }

  it.each([
    'REMOTE_SHARE_PROTOCOL_UNAVAILABLE',
    'REMOTE_SHARE_UPLOAD_ASSERTION_TIMEOUT',
    'REMOTE_SHARE_UPLOAD_ASSERTION_SOCKET_CLOSED',
    'REMOTE_SHARE_SESSION_HTTP_503',
    'REMOTE_SHARE_SESSION_TIMEOUT',
    'REMOTE_SHARE_UPLOAD_NETWORK',
  ])('uploads the next track again without a word after %s', async (failure) => {
    const { preloadRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const { showLoader, showToast } = await import('../../ui/toast.ts');
    const next = setCurrentAndNextFile();
    mocks.uploadRemoteFile
      .mockRejectedValueOnce(new Error(failure))
      .mockResolvedValueOnce(descriptor({ name: next.name, queueItemId: Q1, sessionId: 7 }));

    const preload = preloadRemoteFileIfNeeded(next, 7, Q1);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await preload;

    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2);
    expect(safeSend).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ peer: 'guest-remote-1' }),
      expect.objectContaining({ type: MSG.REMOTE_FILE_SHARE, queueItemId: Q1, preload: true }),
    );
    expect(showLoader).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each([
    ['the limit was reached', 'REMOTE_SHARE_SESSION_HTTP_429', () => undefined],
    ['another track is next', 'REMOTE_SHARE_UPLOAD_NETWORK', () => setState('preload.ready', null)],
    [
      'no guest is left that needs it',
      'REMOTE_SHARE_UPLOAD_NETWORK',
      () => setState('network.connectedPeers', []),
    ],
  ])('gives the next track up when %s', async (_name, failure, change) => {
    const { preloadRemoteFileIfNeeded } = await import('../remote-share.ts');
    const next = setCurrentAndNextFile();
    mocks.uploadRemoteFile.mockRejectedValueOnce(new Error(failure));

    const preload = preloadRemoteFileIfNeeded(next, 7, Q1);
    await vi.advanceTimersByTimeAsync(1_000);
    change();
    await vi.advanceTimersByTimeAsync(60_000);
    await preload;

    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
  });

  it('goes on at once when the host selects the track during the pause of its next try', async () => {
    const { preloadRemoteFileIfNeeded, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const { showToast } = await import('../../ui/toast.ts');
    const next = setCurrentAndNextFile();
    mocks.uploadRemoteFile
      .mockRejectedValueOnce(new Error('REMOTE_SHARE_UPLOAD_NETWORK'))
      .mockRejectedValueOnce(new Error('REMOTE_SHARE_UPLOAD_NETWORK'))
      .mockRejectedValueOnce(new Error('REMOTE_SHARE_UPLOAD_NETWORK'));

    const preload = preloadRemoteFileIfNeeded(next, 7, Q1);
    // The third try failed after 7 s; the pause before the fourth lasts 15 s.
    await vi.advanceTimersByTimeAsync(7_500);
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(3);
    setHostFile(next, Q1, 7);
    const selected = shareRemoteFileIfNeeded(next, 7, undefined, { queueItemId: Q1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(4);

    resolveUpload(descriptor({ name: next.name, queueItemId: Q1, sessionId: 7 }));
    await selected;
    await preload;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(4);
    // The room waited for this try from the change on, so its end is announced.
    expect(showToast).toHaveBeenCalledExactlyOnceWith('share.remote.upload_ready', {
      givesWay: true,
    });
  });

  it('announces the file again only while a long upload moves forward for a waiting guest', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const file = new File(['aaaa'], 'long.flac', { type: 'audio/flac' });
    const waiting = remotePeer();
    const uninvolved = { ...remotePeer(), id: 'other', conn: dataConnection('other') };
    setState('network.connectedPeers', [waiting, uninvolved]);
    setState('playlist.items', [fileItem(file, Q0), fileItem(file, Q1)]);
    setHostFile(file, Q0, 7);
    const share = shareRemoteFileIfNeeded(file, 7, waiting.conn!, { queueItemId: Q0 });
    const { onUploadProgress } = mocks.uploadRemoteFile.mock.calls[0]![3] as {
      onUploadProgress: (progress: number) => void;
    };

    await vi.advanceTimersByTimeAsync(59_000);
    onUploadProgress(0.1);
    expect(safeSend).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    onUploadProgress(0.11);
    onUploadProgress(0.12);
    expect(safeSend).toHaveBeenCalledExactlyOnceWith(waiting.conn, {
      type: MSG.FILE_PREPARE,
      name: 'long.flac',
      queueItemId: Q0,
      sessionId: 7,
      mime: 'audio/flac',
      size: 4,
      delivery: 'r2',
      uploading: true,
    });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(safeSend).toHaveBeenCalledOnce();

    setState('demo.active', true);
    onUploadProgress(0.4);
    expect(safeSend).toHaveBeenCalledOnce();
    setState('demo.active', false);

    setState('playlist.currentQueueItemId', Q1);
    onUploadProgress(0.5);
    expect(safeSend).toHaveBeenCalledOnce();
    resolveUpload(descriptor());
    await share;
  });

  it('announces room storage exhaustion as a gray system message', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { broadcastSystemMessage, sendSystemMessage } = await import('../../chat/protocol.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    const directLocalPeer = localPeer();
    setState('network.connectedPeers', [remotePeer(), directLocalPeer]);
    mocks.uploadRemoteFile.mockRejectedValueOnce(new Error('REMOTE_SHARE_SESSION_HTTP_409'));

    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });

    expect(broadcastSystemMessage).toHaveBeenCalledWith('chat.remote_storage_quota_system_message');
    expect(sendSystemMessage).not.toHaveBeenCalled();
    expect(safeSend).toHaveBeenCalledWith(
      expect.objectContaining({ peer: 'guest-remote-1' }),
      expect.objectContaining({ type: MSG.REMOTE_FILE_UNAVAILABLE, limited: true }),
    );
    expect(safeSend).not.toHaveBeenCalledWith(
      directLocalPeer.conn,
      expect.objectContaining({ type: MSG.REMOTE_FILE_UNAVAILABLE }),
    );
    expect(getState('share.remote').upload.error).toBe('share.remote.quota_reached');
  });

  it.each([false, true])(
    'keeps a targeted upload failure scoped to its original recipient (closed=%s)',
    async (closed) => {
      const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
      const { safeSend } = await import('../../network/peer.ts');
      const { sendSystemMessage } = await import('../../chat/protocol.ts');
      const target = remotePeer();
      const other = {
        ...remotePeer(),
        id: 'guest-remote-2',
        conn: dataConnection('guest-remote-2'),
      };
      const targetConn = target.conn!;
      const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
      setState('network.appRole', 'host');
      setState('network.connectedPeers', [target, other]);
      setState('playlist.items', [fileItem(file, Q0)]);
      setHostFile(file, Q0, 7);
      let rejectUpload!: (error: Error) => void;
      mocks.uploadRemoteFile.mockImplementationOnce(
        () =>
          new Promise<RemoteFileSharePayload>((_resolve, reject) => {
            rejectUpload = reject;
          }),
      );
      const share = shareRemoteFileIfNeeded(file, 7, targetConn, { queueItemId: Q0 });
      await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
      if (closed) {
        targetConn.open = false;
        setState('network.connectedPeers', [other]);
        bus.emit('network:peer-disconnected', target.id);
      }

      rejectUpload(new Error('REMOTE_SHARE_DIRECT_UPLOAD_HTTP_403'));
      await share;

      expect(safeSend).not.toHaveBeenCalledWith(
        other.conn,
        expect.objectContaining({ type: MSG.REMOTE_FILE_UNAVAILABLE }),
      );
      expect(sendSystemMessage).not.toHaveBeenCalledWith(other.conn, expect.anything());
      if (closed) expect(safeSend).not.toHaveBeenCalled();
      else
        expect(safeSend).toHaveBeenCalledWith(
          targetConn,
          expect.objectContaining({ type: MSG.REMOTE_FILE_UNAVAILABLE }),
        );
    },
  );

  it('shows a friendly network error when the room quota check is temporarily unavailable', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    mocks.uploadRemoteFile.mockRejectedValue(new Error('REMOTE_SHARE_SESSION_HTTP_503'));

    await settleRetries(shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 }));

    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(4);
    expect(getState('share.remote').upload.error).toBe('share.remote.network_error');
  });

  it.each([false, true])(
    'notifies every shared-upload recipient once when a newcomer overlaps (targeted first=%s)',
    async (targetedFirst) => {
      const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
      const { safeSend } = await import('../../network/peer.ts');
      const { showToast } = await import('../../ui/toast.ts');
      const existing = remotePeer();
      const newcomer = {
        ...remotePeer(),
        id: 'newcomer',
        conn: dataConnection('newcomer'),
      };
      const file = new File(['shared'], 'shared.mp3', { type: 'audio/mpeg' });
      setState('network.connectedPeers', [existing, newcomer]);
      setState('playlist.items', [fileItem(file, Q0)]);
      setHostFile(file, Q0, 7);
      let rejectUpload!: (error: Error) => void;
      mocks.uploadRemoteFile.mockImplementationOnce(
        () => new Promise<RemoteFileSharePayload>((_resolve, reject) => (rejectUpload = reject)),
      );

      const first = shareRemoteFileIfNeeded(file, 7, targetedFirst ? newcomer.conn : undefined, {
        queueItemId: Q0,
      });
      const second = shareRemoteFileIfNeeded(file, 7, targetedFirst ? undefined : newcomer.conn, {
        queueItemId: Q0,
      });
      expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
      vi.mocked(showToast).mockClear();
      rejectUpload(new Error('REMOTE_SHARE_DIRECT_UPLOAD_HTTP_403'));
      await Promise.all([first, second]);

      const failures = vi
        .mocked(safeSend)
        .mock.calls.filter(([, message]) => message.type === MSG.REMOTE_FILE_UNAVAILABLE);
      expect(failures).toHaveLength(2);
      expect(failures.map(([recipient]) => recipient)).toEqual(
        expect.arrayContaining([existing.conn, newcomer.conn]),
      );
      expect(showToast).toHaveBeenCalledExactlyOnceWith('share.remote.unavailable');
      expect(getState('share.remote').upload.status).toBe('error');
    },
  );

  it('keeps overlapping targeted upload failures isolated from uninvolved peers', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const first = remotePeer();
    const second = { ...remotePeer(), id: 'second', conn: dataConnection('second') };
    const uninvolved = { ...remotePeer(), id: 'third', conn: dataConnection('third') };
    const file = new File(['shared'], 'shared.mp3', { type: 'audio/mpeg' });
    setState('network.connectedPeers', [first, second, uninvolved]);
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    let rejectUpload!: (error: Error) => void;
    mocks.uploadRemoteFile.mockImplementationOnce(
      () => new Promise<RemoteFileSharePayload>((_resolve, reject) => (rejectUpload = reject)),
    );
    const requests = [first, second].map((peer) =>
      shareRemoteFileIfNeeded(file, 7, peer.conn!, { queueItemId: Q0 }),
    );
    rejectUpload(new Error('REMOTE_SHARE_DIRECT_UPLOAD_HTTP_403'));
    await Promise.all(requests);
    expect(safeSend).toHaveBeenCalledTimes(2);
    expect(safeSend).not.toHaveBeenCalledWith(uninvolved.conn, expect.anything());
  });

  it.each([
    ['REMOTE_SHARE_UPLOAD_ASSERTION_UNAVAILABLE', 'share.remote.network_error'],
    ['REMOTE_SHARE_UPLOAD_ASSERTION_TIMEOUT', 'share.remote.network_error'],
    ['REMOTE_SHARE_UPLOAD_ASSERTION_INVALID', 'share.remote.unavailable'],
    ['REMOTE_SHARE_UPLOAD_ASSERTION_RATE_LIMITED', 'share.remote.rate_limited'],
    ['REMOTE_SHARE_SESSION_HTTP_400', 'share.remote.unavailable'],
    ['REMOTE_SHARE_SESSION_HTTP_401', 'share.remote.unavailable'],
    ['REMOTE_SHARE_SESSION_HTTP_500', 'share.remote.unavailable'],
    ['REMOTE_SHARE_SESSION_HTTP_504', 'share.remote.network_error'],
    ['REMOTE_SHARE_COMPLETE_HTTP_502', 'share.remote.network_error'],
    ['REMOTE_SHARE_COMPLETE_HTTP_500', 'share.remote.unavailable'],
    ['REMOTE_SHARE_DIRECT_UPLOAD_HTTP_413', 'share.remote.too_large'],
    ['REMOTE_SHARE_ENDPOINT_MISSING', 'share.remote.unavailable'],
    ['A sentence of the browser', 'share.remote.unavailable'],
    ['REMOTE_SHARE_SESSION_HTTP_409', 'share.remote.quota_reached'],
    ['REMOTE_SHARE_SESSION_HTTP_429', 'share.remote.upload_limited'],
    ['REMOTE_SHARE_DIRECT_UPLOAD_HTTP_429', 'share.remote.rate_limited'],
    ['REMOTE_SHARE_SESSION_CONFLICT', 'share.remote.network_error'],
    ['REMOTE_SHARE_SESSION_TIMEOUT', 'share.remote.network_error'],
    ['REMOTE_SHARE_COMPLETE_TIMEOUT', 'share.remote.network_error'],
    ['REMOTE_SHARE_DIRECT_UPLOAD_HTTP_412', 'share.remote.network_error'],
    ['REMOTE_SHARE_DIRECT_UPLOAD_HTTP_502', 'share.remote.network_error'],
  ] as const)('maps upload failure %s to a user-facing message', async (code, expected) => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { showToast } = await import('../../ui/toast.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    mocks.uploadRemoteFile.mockRejectedValue(new Error(code));

    await settleRetries(shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 }));
    const passing = expected === 'share.remote.network_error' && !code.endsWith('_CONFLICT');
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(passing ? 4 : 1);

    expect(getState('share.remote').upload.error).toBe(expected);
    // A passing failure asks in a dialog. Only the size, a bare reason, is told behind a beginning.
    if (passing) return;
    expect(showToast).toHaveBeenLastCalledWith(
      expected === 'share.remote.too_large' ? 'share.remote.upload_failed' : expected,
    );
  });

  it('names a file that is gone from this device instead of asking for another try', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { showDialog } = await import('../../ui/dialog.ts');
    const { showToast } = await import('../../ui/toast.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    vi.spyOn(file, 'slice').mockReturnValue({
      arrayBuffer: () => Promise.reject(new DOMException('', 'NotReadableError')),
    } as unknown as Blob);
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    mocks.uploadRemoteFile.mockRejectedValue(new Error('REMOTE_SHARE_UPLOAD_NETWORK'));

    await settleRetries(shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 }));

    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(showDialog).not.toHaveBeenCalled();
    expect(getState('share.remote').upload.error).toBe('transfer.source_unreadable');
    const notices = vi
      .mocked(showToast)
      .mock.calls.filter(([text]) => text === 'transfer.source_unreadable');
    expect(notices).toHaveLength(1);
  });

  it('keeps the newer foreground upload UI when an older upload reports progress and completes', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { showLoader, showToast, updateLoader } = await import('../../ui/toast.ts');
    const fileA = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    const fileB = new File(['bbbb'], 'track-b.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0), fileItem(fileB, Q1)]);

    const uploadResolvers: Array<(value: RemoteFileSharePayload) => void> = [];
    mocks.uploadRemoteFile.mockImplementation(
      () =>
        new Promise<RemoteFileSharePayload>((resolve) => {
          uploadResolvers.push(resolve);
        }),
    );

    setHostFile(fileA, Q0, 7);
    const shareA = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    const optionsA = mocks.uploadRemoteFile.mock.calls[0]?.[3];
    optionsA?.onUploadProgress?.(0.35);

    setHostFile(fileB, Q1, 8);
    const shareB = shareRemoteFileIfNeeded(fileB, 8, undefined, { queueItemId: Q1 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2));
    const optionsB = mocks.uploadRemoteFile.mock.calls[1]?.[3];
    optionsB?.onUploadProgress?.(0.2);
    expect(showLoader).toHaveBeenLastCalledWith(true, expect.any(Function), 'remote-share-upload', {
      transferPercent: 20,
    });
    expect(getState('share.remote').upload).toMatchObject({
      status: 'uploading',
      progress: 0.2,
      objectId: null,
    });

    vi.mocked(showLoader).mockClear();
    vi.mocked(showToast).mockClear();
    vi.mocked(updateLoader).mockClear();
    optionsA?.onUploadProgress?.(0.9);
    expect(getState('share.remote').upload).toMatchObject({
      status: 'uploading',
      progress: 0.2,
      objectId: null,
    });
    expect(showLoader).not.toHaveBeenCalled();
    expect(updateLoader).not.toHaveBeenCalled();

    uploadResolvers[0]?.(
      descriptor({
        objectId: OBJECT_A,
        name: fileA.name,
        queueItemId: Q0,
        sessionId: 7,
      }),
    );
    await shareA;

    expect(getState('share.remote').upload).toMatchObject({
      status: 'uploading',
      progress: 0.2,
      objectId: null,
    });
    expect(showLoader).not.toHaveBeenCalledWith(false, undefined, 'remote-share-upload');
    expect(showToast).not.toHaveBeenCalled();

    uploadResolvers[1]?.(
      descriptor({
        objectId: OBJECT_B,
        name: fileB.name,
        queueItemId: Q1,
        sessionId: 8,
      }),
    );
    await shareB;
  });

  it('keeps the newer foreground upload UI and notifications untouched when an older upload fails', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { showLoader, showToast, updateLoader } = await import('../../ui/toast.ts');
    const { broadcastSystemMessage, sendSystemMessage } = await import('../../chat/protocol.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const fileA = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    const fileB = new File(['bbbb'], 'track-b.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0), fileItem(fileB, Q1)]);

    const uploadResolvers: Array<(value: RemoteFileSharePayload) => void> = [];
    const uploadRejecters: Array<(reason: unknown) => void> = [];
    mocks.uploadRemoteFile.mockImplementation(
      () =>
        new Promise<RemoteFileSharePayload>((resolve, reject) => {
          uploadResolvers.push(resolve);
          uploadRejecters.push(reject);
        }),
    );

    setHostFile(fileA, Q0, 7);
    const shareA = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    const optionsA = mocks.uploadRemoteFile.mock.calls[0]?.[3];
    optionsA?.onUploadProgress?.(0.35);

    setHostFile(fileB, Q1, 8);
    const shareB = shareRemoteFileIfNeeded(fileB, 8, undefined, { queueItemId: Q1 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2));
    const optionsB = mocks.uploadRemoteFile.mock.calls[1]?.[3];
    optionsB?.onUploadProgress?.(0.25);

    vi.mocked(showLoader).mockClear();
    vi.mocked(showToast).mockClear();
    vi.mocked(updateLoader).mockClear();
    vi.mocked(broadcastSystemMessage).mockClear();
    vi.mocked(sendSystemMessage).mockClear();
    vi.mocked(safeSend).mockClear();
    optionsA?.onUploadProgress?.(0.8);
    uploadRejecters[0]?.(new Error('REMOTE_SHARE_UPLOAD_NETWORK'));
    await shareA;

    expect(getState('share.remote').upload).toMatchObject({
      status: 'uploading',
      progress: 0.25,
      objectId: null,
      error: null,
    });
    expect(updateLoader).not.toHaveBeenCalled();
    expect(showLoader).not.toHaveBeenCalledWith(false, undefined, 'remote-share-upload');
    expect(showToast).not.toHaveBeenCalled();
    expect(broadcastSystemMessage).not.toHaveBeenCalled();
    expect(sendSystemMessage).not.toHaveBeenCalled();
    expect(safeSend).not.toHaveBeenCalled();

    uploadResolvers[1]?.(
      descriptor({
        objectId: OBJECT_B,
        name: fileB.name,
        queueItemId: Q1,
        sessionId: 8,
      }),
    );
    await shareB;
  });

  it('immediately clears a pending upload on external takeover without waiting for a callback', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { showLoader, showToast, updateLoader } = await import('../../ui/toast.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);

    const share = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    const uploadOptions = mocks.uploadRemoteFile.mock.calls[0]?.[3];
    uploadOptions?.onUploadProgress?.(0.3);
    expect(getState('share.remote').upload).toMatchObject({
      status: 'uploading',
      progress: 0.3,
    });

    vi.mocked(showLoader).mockClear();
    vi.mocked(showToast).mockClear();
    vi.mocked(updateLoader).mockClear();
    setPlaybackYouTubePlaying();

    expect((uploadOptions?.signal as AbortSignal | undefined)?.aborted).toBe(false);
    expect(getState('share.remote').upload).toEqual({
      status: 'idle',
      progress: 0,
      objectId: null,
      expiresAt: null,
      error: null,
    });
    expect(vi.mocked(showLoader).mock.calls).toEqual([[false, undefined, 'remote-share-upload']]);
    expect(updateLoader).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();

    resolveUpload(descriptor({ name: file.name, queueItemId: Q0, sessionId: 7 }));
    await share;
    expect(getState('share.remote').upload.status).toBe('idle');
  });

  it('releases only the Remote Share loader holder at an authority boundary', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { showLoader } = await import('../../ui/toast.ts');
    const file = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);

    const share = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    const uploadOptions = mocks.uploadRemoteFile.mock.calls[0]?.[3];
    uploadOptions?.onUploadProgress?.(0.4);
    expect(getState('share.remote').upload).toMatchObject({
      status: 'uploading',
      progress: 0.4,
    });

    vi.mocked(showLoader).mockClear();
    bus.emit('state:network.sessionCode', '654321', 'network.sessionCode');

    expect((uploadOptions?.signal as AbortSignal | undefined)?.aborted).toBe(true);
    expect(getState('share.remote').upload).toEqual({
      status: 'idle',
      progress: 0,
      objectId: null,
      expiresAt: null,
      error: null,
    });
    expect(vi.mocked(showLoader).mock.calls).toEqual([[false, undefined, 'remote-share-upload']]);

    resolveUpload(descriptor({ name: file.name, queueItemId: Q0, sessionId: 7 }));
    await share;
  });

  it('ignores a late network rejection after shared upload authority was reset', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const { showToast } = await import('../../ui/toast.ts');
    const file = new File(['same-file'], 'same-file.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    let rejectUpload!: (error: Error) => void;
    mocks.uploadRemoteFile.mockImplementationOnce(
      () => new Promise<RemoteFileSharePayload>((_resolve, reject) => (rejectUpload = reject)),
    );
    const pending = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    bus.emit('state:network.sessionCode', null, 'network.sessionCode');
    const successor = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    vi.mocked(showToast).mockClear();
    vi.mocked(safeSend).mockClear();
    rejectUpload(new Error('REMOTE_SHARE_UPLOAD_NETWORK'));
    await pending;
    expect(safeSend).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(getState('share.remote').upload.status).toBe('uploading');
    resolveUpload(descriptor({ name: file.name, queueItemId: Q0, sessionId: 7 }));
    await successor;
  });

  it('uploads the next R2 file silently and reuses that object when it becomes current', async () => {
    const { preloadRemoteFileIfNeeded, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const { showLoader, showToast } = await import('../../ui/toast.ts');

    const current = new File(['aaaa'], 'current.mp3', { type: 'audio/mpeg' });
    const next = new File(['bbbb'], 'next.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(current, Q0), fileItem(next, Q1)]);
    setHostFile(current, Q0, 6);
    setState('preload.activeTarget', {
      queueItemId: Q1,
      indexHint: 1,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 7,
    });
    setState('preload.ready', {
      queueItemId: Q1,
      indexHint: 1,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 7,
      blob: next,
    });

    const preload = preloadRemoteFileIfNeeded(next, 7, Q1);
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    mocks.uploadRemoteFile.mock.calls[0]?.[3]?.onUploadProgress?.(0.4);
    expect(getState('share.remote').upload.status).toBe('idle');
    resolveUpload(descriptor({ name: next.name, queueItemId: Q1, sessionId: 7 }));
    await preload;

    expect(safeSend).toHaveBeenCalledWith(
      expect.objectContaining({ peer: 'guest-remote-1' }),
      expect.objectContaining({
        type: MSG.REMOTE_FILE_SHARE,
        queueItemId: Q1,
        sessionId: 7,
        preload: true,
      }),
    );
    expect(showLoader).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();

    setHostFile(next, Q1, 7);
    await shareRemoteFileIfNeeded(next, 7, undefined, { queueItemId: Q1 });

    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(safeSend).toHaveBeenLastCalledWith(
      expect.objectContaining({ peer: 'guest-remote-1' }),
      expect.not.objectContaining({ preload: true }),
    );
    // Nothing was uploaded for this change, so no finished upload is announced.
    expect(showToast).not.toHaveBeenCalled();
    expect(getState('share.remote').upload).toMatchObject({ status: 'done', progress: 1 });
  });

  it('announces the end of a preload upload that the host waited for', async () => {
    const { preloadRemoteFileIfNeeded, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const { showLoader, showToast } = await import('../../ui/toast.ts');
    const next = new File(['bbbb'], 'next.mp3', { type: 'audio/mpeg' });
    const target = {
      queueItemId: Q1,
      indexHint: 0,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 7,
    };
    setState('playlist.items', [fileItem(next, Q1)]);
    setState('preload.activeTarget', target);
    setState('preload.ready', { ...target, blob: next });

    const preload = preloadRemoteFileIfNeeded(next, 7, Q1);
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    setHostFile(next, Q1, 7);
    const share = shareRemoteFileIfNeeded(next, 7, undefined, { queueItemId: Q1 });
    const [shown, message, loader] = vi.mocked(showLoader).mock.lastCall!;
    expect([shown, loader]).toEqual([true, 'remote-share-upload']);
    expect(typeof message === 'function' ? message() : message).toBe('transfer.sending');
    resolveUpload(descriptor({ name: next.name, queueItemId: Q1, sessionId: 7 }));
    await Promise.all([preload, share]);

    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(showToast).toHaveBeenCalledExactlyOnceWith('share.remote.upload_ready', {
      givesWay: true,
    });
  });

  it('uploads no expired file again for a guest that already has its descriptor', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { safeSend } = await import('../../network/peer.ts');
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    vi.mocked(safeSend).mockReturnValue(true);
    const file = new File(['aaaa'], 'long-mix.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    mocks.uploadRemoteFile.mockImplementation(async () =>
      descriptor({ name: file.name, expiresAt: Date.now() + 3_600_000 }),
    );
    await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    const sent = () =>
      vi.mocked(safeSend).mock.calls.filter(([, m]) => m.type === MSG.REMOTE_FILE_SHARE).length;
    expect(sent()).toBe(1);

    // While the object is fresh, repeating the small descriptor stays useful.
    bus.emit('orchestrator:peer-evaluated', 'guest-remote-1');
    await vi.waitFor(() => expect(sent()).toBe(2));

    vi.setSystemTime(Date.now() + 3_600_000);
    bus.emit('orchestrator:peer-evaluated', 'guest-remote-1');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(sent()).toBe(2);

    // A guest that comes back on another connection may have lost the file.
    const [peer] = getState('network.connectedPeers');
    const conn = dataConnection('guest-remote-1');
    setState('network.connectedPeers', [{ ...peer!, conn }]);
    setState('network.activeHostConnByPeerId', new Map([['guest-remote-1', conn]]));
    bus.emit('orchestrator:peer-evaluated', 'guest-remote-1');
    await vi.waitFor(() => expect(sent()).toBe(3));
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2);
  });

  it('hands out an uploaded file again although the clock of the host is hours fast', async () => {
    const { safeSend } = await import('../../network/peer.ts');
    const { showToast } = await import('../../ui/toast.ts');
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { noteRemoteShareServerTime } = await import('../server-clock.ts');
    vi.mocked(safeSend).mockReturnValue(true);
    const file = new File(['aaaa'], 'long-mix.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0)]);
    setHostFile(file, Q0, 7);
    const serverNow = Date.now() - 3 * 3_600_000;
    mocks.uploadRemoteFile.mockImplementation(async () => {
      noteRemoteShareServerTime(serverNow);
      return descriptor({ name: file.name, expiresAt: serverNow + 3_600_000 });
    });
    try {
      await shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
      await shareRemoteFileIfNeeded(file, 9, undefined, { queueItemId: Q0 });
      expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
      expect(
        vi.mocked(safeSend).mock.calls.filter(([, m]) => m.type === MSG.REMOTE_FILE_SHARE),
      ).toHaveLength(2);
      // Only the upload was waited for, not the second hand-out.
      expect(
        vi.mocked(showToast).mock.calls.filter(([key]) => key === 'share.remote.upload_ready'),
      ).toHaveLength(1);
    } finally {
      noteRemoteShareServerTime(Date.now());
    }
  });

  describe('while the current track is still uploading', () => {
    const current = new File(['aaaa'], 'current.mp3', { type: 'audio/mpeg' });
    const next = new File(['bbbb'], 'next.mp3', { type: 'audio/mpeg' });
    let uploads: Map<string, (value: RemoteFileSharePayload) => void>;
    let settleUploads: Array<() => void>;
    let running: Array<Promise<void>>;

    afterEach(async () => {
      for (const settle of settleUploads) settle();
      await Promise.all(running);
    });

    function readyNext(sessionId = 8): void {
      const meta = {
        queueItemId: Q1,
        indexHint: 1,
        name: next.name,
        mime: next.type,
        size: next.size,
        sessionId,
      };
      setState('preload.activeTarget', meta);
      setState('preload.ready', { ...meta, blob: next });
    }

    beforeEach(() => {
      uploads = new Map();
      settleUploads = [];
      running = [];
      mocks.uploadRemoteFile.mockImplementation(
        (file: File) =>
          new Promise<RemoteFileSharePayload>((resolve) => {
            uploads.set(file.name, resolve);
            settleUploads.push(() => resolve(descriptor({ name: file.name })));
          }),
      );
      setState('playlist.items', [fileItem(current, Q0), fileItem(next, Q1)]);
      setHostFile(current, Q0, 7);
      readyNext();
    });

    it('uploads the next one after it', async () => {
      const { preloadRemoteFileIfNeeded, shareRemoteFileIfNeeded } =
        await import('../remote-share.ts');
      const foreground = shareRemoteFileIfNeeded(current, 7, undefined, { queueItemId: Q0 });
      const preload = preloadRemoteFileIfNeeded(next, 8, Q1);
      await Promise.resolve();
      expect([...uploads.keys()]).toEqual([current.name]);

      uploads.get(current.name)!(
        descriptor({ objectId: OBJECT_1, name: current.name, queueItemId: Q0, sessionId: 7 }),
      );
      await foreground;
      await vi.waitFor(() => expect(uploads.has(next.name)).toBe(true));
      uploads.get(next.name)!(
        descriptor({ objectId: OBJECT_2, name: next.name, queueItemId: Q1, sessionId: 8 }),
      );
      await preload;
      expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2);
    });

    it('starts the next one at once when the host selects it', async () => {
      const { preloadRemoteFileIfNeeded, shareRemoteFileIfNeeded } =
        await import('../remote-share.ts');
      const skipped = shareRemoteFileIfNeeded(current, 7, undefined, { queueItemId: Q0 });
      const preload = preloadRemoteFileIfNeeded(next, 8, Q1);
      setHostFile(next, Q1, 8);
      setState('preload.ready', null);
      setState('preload.activeTarget', null);
      const selected = shareRemoteFileIfNeeded(next, 8, undefined, { queueItemId: Q1 });
      expect([...uploads.keys()]).toEqual([current.name, next.name]);

      uploads.get(current.name)!(
        descriptor({ objectId: OBJECT_1, name: current.name, queueItemId: Q0, sessionId: 7 }),
      );
      uploads.get(next.name)!(
        descriptor({ objectId: OBJECT_2, name: next.name, queueItemId: Q1, sessionId: 8 }),
      );
      await Promise.all([skipped, preload, selected]);
      expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2);
    });

    async function select(file: File, queueItemId: string, sessionId: number): Promise<void> {
      const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
      setHostFile(file, queueItemId, sessionId);
      setState('preload.ready', null);
      setState('preload.activeTarget', null);
      await shareRemoteFileIfNeeded(file, sessionId, undefined, { queueItemId });
    }

    /** Selects a track whose upload stays open, and returns once that upload has started. */
    async function selectUploading(file: File, queueItemId: string, sessionId: number) {
      const uploadCount = mocks.uploadRemoteFile.mock.calls.length;
      const share = select(file, queueItemId, sessionId);
      running.push(share);
      await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(uploadCount + 1));
      return { share };
    }

    const endedUploads = (): boolean[] =>
      mocks.uploadRemoteFile.mock.calls.map(([, , , options]) => options.signal.aborted);

    it('gives the uplink to the selected track and uploads a skipped one again on return', async () => {
      const { safeSend } = await import('../../network/peer.ts');
      await selectUploading(current, Q0, 7);
      await selectUploading(next, Q1, 8);
      expect(endedUploads()).toEqual([true, false]);

      const { share: returned } = await selectUploading(current, Q0, 9);
      expect(endedUploads()).toEqual([true, true, false]);
      uploads.get(current.name)!(
        descriptor({ objectId: OBJECT_1, name: current.name, queueItemId: Q0, sessionId: 9 }),
      );
      await returned;
      expect(vi.mocked(safeSend).mock.calls.map(([, message]) => message)).toEqual([
        expect.objectContaining({ queueItemId: Q0, sessionId: 9 }),
      ]);
    });

    it('lets the upload of every track finish when each one takes longer than a track plays', async () => {
      const { safeSend } = await import('../../network/peer.ts');
      await selectUploading(current, Q0, 7);
      await selectUploading(next, Q1, 8);
      const { share: secondUpload } = await selectUploading(current, Q0, 9);
      await selectUploading(next, Q1, 10);
      expect(endedUploads()).toEqual([true, true, false, false]);

      uploads.get(current.name)!(
        descriptor({ objectId: OBJECT_1, name: current.name, queueItemId: Q0, sessionId: 9 }),
      );
      await secondUpload;
      expect(safeSend).not.toHaveBeenCalled();
      await select(current, Q0, 11);
      expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(4);
      expect(vi.mocked(safeSend).mock.calls.map(([, message]) => message)).toEqual([
        expect.objectContaining({ objectId: OBJECT_1, queueItemId: Q0, sessionId: 11 }),
      ]);
    });

    it('ends a skipped upload again when the file had finished one that expired since', async () => {
      await selectUploading(current, Q0, 7);
      await selectUploading(next, Q1, 8);
      const { share: finished } = await selectUploading(current, Q0, 9);
      uploads.get(current.name)!(
        descriptor({ name: current.name, queueItemId: Q0, sessionId: 9, expiresAt: Date.now() }),
      );
      await finished;

      await selectUploading(current, Q0, 11);
      await selectUploading(next, Q1, 12);
      expect(endedUploads()).toEqual([true, true, false, true, false]);
    });

    it('ends an older upload of the selected track itself, but never its newer one', async () => {
      const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
      running.push(shareRemoteFileIfNeeded(current, 7, undefined, { queueItemId: Q0 }));
      setHostFile(current, Q0, 9);
      running.push(shareRemoteFileIfNeeded(current, 9, undefined, { queueItemId: Q0 }));
      running.push(shareRemoteFileIfNeeded(current, 8, undefined, { queueItemId: Q0 }));
      const signals = mocks.uploadRemoteFile.mock.calls.map(([, , , options]) => options.signal);
      expect(signals.map(({ aborted }) => aborted)).toEqual([true, false, false]);
    });

    it('ends a skipped upload when the selected track joins its own running one', async () => {
      const { preloadRemoteFileIfNeeded, shareRemoteFileIfNeeded } =
        await import('../remote-share.ts');
      const left = new File(['zz'], 'left.mp3', { type: 'audio/mpeg' });
      setState('playlist.items', [...getState('playlist.items'), fileItem(left, Q2)]);
      setHostFile(left, Q2, 6);
      running.push(shareRemoteFileIfNeeded(left, 6, undefined, { queueItemId: Q2 }));
      setHostFile(current, Q0, 7);
      running.push(preloadRemoteFileIfNeeded(next, 8, Q1));
      setHostFile(next, Q1, 8);
      running.push(shareRemoteFileIfNeeded(next, 8, undefined, { queueItemId: Q1 }));
      const signals = mocks.uploadRemoteFile.mock.calls.map(([, , , options]) => options.signal);
      expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
    });

    it.each([
      { name: 'has all its bytes sent', progress: 1, external: false },
      { name: 'was left for YouTube', progress: 0.5, external: true },
    ])('lets a skipped upload finish that $name', async ({ progress, external }) => {
      const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
      running.push(shareRemoteFileIfNeeded(current, 7, undefined, { queueItemId: Q0 }));
      const options = mocks.uploadRemoteFile.mock.calls[0]![3];
      options.onUploadProgress(progress);
      setHostFile(next, Q1, 8);
      if (external) setPlaybackYouTubePlaying();
      running.push(shareRemoteFileIfNeeded(next, 8, undefined, { queueItemId: Q1 }));
      expect(options.signal.aborted).toBe(false);
    });

    it('does not wait for a track that the host has already left', async () => {
      const { preloadRemoteFileIfNeeded, shareRemoteFileIfNeeded } =
        await import('../remote-share.ts');
      const left = new File(['zz'], 'left.mp3', { type: 'audio/mpeg' });
      setState('playlist.items', [...getState('playlist.items'), fileItem(left, Q2)]);
      setHostFile(left, Q2, 6);
      const skipped = shareRemoteFileIfNeeded(left, 6, undefined, { queueItemId: Q2 });
      setHostFile(current, Q0, 7);
      const preload = preloadRemoteFileIfNeeded(next, 8, Q1);
      await vi.waitFor(() => expect([...uploads.keys()]).toEqual([left.name, next.name]));
      uploads.get(left.name)!(
        descriptor({ objectId: OBJECT_1, name: left.name, queueItemId: Q2, sessionId: 6 }),
      );
      uploads.get(next.name)!(
        descriptor({ objectId: OBJECT_2, name: next.name, queueItemId: Q1, sessionId: 8 }),
      );
      await Promise.all([skipped, preload]);
    });
  });

  it('replays the warm descriptor after a late peer finishes route evaluation', async () => {
    const { safeSend } = await import('../../network/peer.ts');
    const next = new File(['bbbb'], 'next.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(next, Q1)]);
    setState('preload.activeTarget', {
      queueItemId: Q1,
      indexHint: 0,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 7,
    });
    setState('preload.ready', {
      queueItemId: Q1,
      indexHint: 0,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 7,
      blob: next,
    });

    bus.emit('orchestrator:peer-evaluated', 'guest-remote-1');
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    resolveUpload(descriptor({ name: next.name, queueItemId: Q1, sessionId: 7 }));
    await vi.waitFor(() =>
      expect(safeSend).toHaveBeenCalledWith(
        expect.objectContaining({ peer: 'guest-remote-1' }),
        expect.objectContaining({
          type: MSG.REMOTE_FILE_SHARE,
          queueItemId: Q1,
          preload: true,
        }),
      ),
    );
  });

  it('serializes late-peer current and next descriptors so the warm GET is not aborted', async () => {
    const { safeSend } = await import('../../network/peer.ts');
    const current = new File(['aaaa'], 'current.mp3', { type: 'audio/mpeg' });
    const next = new File(['bbbb'], 'next.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(current, Q0), fileItem(next, Q1)]);
    setHostFile(current, Q0, 7);
    setState('preload.activeTarget', {
      queueItemId: Q1,
      indexHint: 1,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 8,
    });
    setState('preload.ready', {
      queueItemId: Q1,
      indexHint: 1,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 8,
      blob: next,
    });

    const uploadResolvers: Array<(value: RemoteFileSharePayload) => void> = [];
    mocks.uploadRemoteFile.mockImplementation(
      () =>
        new Promise<RemoteFileSharePayload>((resolve) => {
          uploadResolvers.push(resolve);
        }),
    );

    bus.emit('orchestrator:peer-evaluated', 'guest-remote-1');
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    expect(uploadResolvers[0]).toBeDefined();
    uploadResolvers[0]!(
      descriptor({ objectId: OBJECT_1, name: current.name, queueItemId: Q0, sessionId: 7 }),
    );
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2));
    expect(uploadResolvers[1]).toBeDefined();
    uploadResolvers[1]!(
      descriptor({ objectId: OBJECT_2, name: next.name, queueItemId: Q1, sessionId: 8 }),
    );

    await vi.waitFor(() => {
      const descriptors = vi
        .mocked(safeSend)
        .mock.calls.map(
          (call) => call[1] as { type?: string; queueItemId?: string; preload?: true },
        )
        .filter((message) => message.type === MSG.REMOTE_FILE_SHARE);
      const firstCurrent = descriptors.findIndex((message) => message.queueItemId === Q0);
      const firstNext = descriptors.findIndex((message) => message.queueItemId === Q1);
      expect(firstCurrent).toBeGreaterThanOrEqual(0);
      expect(firstNext).toBeGreaterThan(firstCurrent);
      expect(descriptors[firstCurrent]).not.toHaveProperty('preload');
      expect(descriptors[firstNext]).toMatchObject({ queueItemId: Q1, preload: true });
    });
  });

  it('cancels a host speculative upload but preserves it once foreground playback joins', async () => {
    const { cancelRemoteFilePreload, preloadRemoteFileIfNeeded, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const next = new File(['bbbb'], 'next.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(next, Q1)]);
    setState('preload.activeTarget', {
      queueItemId: Q1,
      indexHint: 0,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 7,
    });
    setState('preload.ready', {
      queueItemId: Q1,
      indexHint: 0,
      name: next.name,
      mime: next.type,
      size: next.size,
      sessionId: 7,
      blob: next,
    });

    const preload = preloadRemoteFileIfNeeded(next, 7, Q1);
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    const firstSignal = mocks.uploadRemoteFile.mock.calls[0]?.[3]?.signal as AbortSignal;
    cancelRemoteFilePreload('target-changed');
    expect(firstSignal.aborted).toBe(true);
    resolveUpload(descriptor({ name: next.name, queueItemId: Q1, sessionId: 7 }));
    await preload;

    mocks.uploadRemoteFile.mockClear();
    const secondPreload = preloadRemoteFileIfNeeded(next, 8, Q1);
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    const secondOptions = mocks.uploadRemoteFile.mock.calls[0]?.[3];
    const secondSignal = secondOptions?.signal as AbortSignal;
    setHostFile(next, Q1, 8);
    const foreground = shareRemoteFileIfNeeded(next, 8, undefined, { queueItemId: Q1 });
    secondOptions?.onStageChange?.('uploading');
    secondOptions?.onUploadProgress?.(0.42);
    expect(getState('share.remote').upload).toMatchObject({
      status: 'uploading',
      progress: 0.42,
    });
    cancelRemoteFilePreload('promoted');
    expect(secondSignal.aborted).toBe(false);
    resolveUpload(descriptor({ name: next.name, queueItemId: Q1, sessionId: 8 }));
    await Promise.all([secondPreload, foreground]);
    expect(getState('share.remote').upload).toMatchObject({ status: 'done', progress: 1 });
  });

  it('silently clears its foreground UI when the host advances without a successor upload', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { broadcast, safeSend } = await import('../../network/peer.ts');
    const { showLoader, showToast } = await import('../../ui/toast.ts');

    const fileA = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    const fileB = new File(['bbbb'], 'track-b.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0), fileItem(fileB, Q1)]);
    setHostFile(fileA, Q0, 7);

    const share = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    mocks.uploadRemoteFile.mock.calls[0]?.[3]?.onUploadProgress?.(0.4);
    expect(getState('share.remote').upload).toMatchObject({
      status: 'uploading',
      progress: 0.4,
    });

    // Host moves to the next track mid-upload — the upload still completes
    // (no cancel by design), but the completed descriptor is stale.
    vi.mocked(showLoader).mockClear();
    vi.mocked(showToast).mockClear();
    setHostFile(fileB, Q1, 8);

    resolveUpload(descriptor({ name: 'track-a.mp3', sessionId: 7, queueItemId: Q0 }));
    await share;

    expect(getState('share.remote').upload).toEqual({
      status: 'idle',
      progress: 0,
      objectId: null,
      expiresAt: null,
      error: null,
    });
    expect(showLoader).toHaveBeenCalledWith(false, undefined, 'remote-share-upload');
    expect(showToast).not.toHaveBeenCalled();
    expect(broadcast).not.toHaveBeenCalled();
    expect(safeSend).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'an external owner takes over', takeOver: () => setPlaybackYouTubePlaying() },
    { name: 'the demo starts', takeOver: () => setState('demo.active', true) },
  ])('silently clears its foreground UI when $name before failure', async ({ takeOver }) => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const { broadcastSystemMessage, sendSystemMessage } = await import('../../chat/protocol.ts');
    const { showLoader, showToast } = await import('../../ui/toast.ts');
    const fileA = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0)]);
    setHostFile(fileA, Q0, 7);

    let rejectUpload!: (reason: unknown) => void;
    mocks.uploadRemoteFile.mockImplementationOnce(
      () =>
        new Promise<RemoteFileSharePayload>((_resolve, reject) => {
          rejectUpload = reject;
        }),
    );

    const share = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    mocks.uploadRemoteFile.mock.calls[0]?.[3]?.onUploadProgress?.(0.4);
    expect(getState('share.remote').upload).toMatchObject({
      status: 'uploading',
      progress: 0.4,
    });

    vi.mocked(showLoader).mockClear();
    vi.mocked(showToast).mockClear();
    vi.mocked(broadcastSystemMessage).mockClear();
    vi.mocked(sendSystemMessage).mockClear();
    vi.mocked(safeSend).mockClear();
    takeOver();
    rejectUpload(new Error('REMOTE_SHARE_SESSION_HTTP_403'));
    await share;

    expect(getState('share.remote').upload).toEqual({
      status: 'idle',
      progress: 0,
      objectId: null,
      expiresAt: null,
      error: null,
    });
    expect(showLoader).toHaveBeenCalledWith(false, undefined, 'remote-share-upload');
    expect(showToast).not.toHaveBeenCalled();
    expect(broadcastSystemMessage).not.toHaveBeenCalled();
    expect(sendSystemMessage).not.toHaveBeenCalled();
    expect(safeSend).not.toHaveBeenCalled();
  });

  it('suppresses the broadcast when external playback owns the room at completion (HET-3)', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { broadcast, safeSend } = await import('../../network/peer.ts');

    const fileA = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0)]);
    setHostFile(fileA, Q0, 7);

    const share = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());

    // Host flips file→YouTube mid-upload. The switch does NOT clear
    // The resident Blob remains published, so isHostActiveFile still passes,
    // identity — only the external-owner gate blocks this stale broadcast.
    setPlaybackYouTubePlaying();

    resolveUpload(descriptor({ name: 'track-a.mp3', sessionId: 7, queueItemId: Q0 }));
    await share;

    expect(broadcast).not.toHaveBeenCalled();
    expect(safeSend).not.toHaveBeenCalled();
  });

  it('publishes nothing when the upload ends during the demo, and answers a later request at once', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { broadcast, safeSend } = await import('../../network/peer.ts');
    const { showToast } = await import('../../ui/toast.ts');

    const fileA = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0)]);
    setHostFile(fileA, Q0, 7);

    const share = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    // The demo keeps the room's row and file selected under its own track.
    setState('demo.active', true);
    vi.mocked(showToast).mockClear();
    resolveUpload(descriptor({ name: 'track-a.mp3', sessionId: 7, queueItemId: Q0 }));
    await share;

    expect(broadcast).not.toHaveBeenCalled();
    expect(safeSend).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(getState('share.remote').upload.status).toBe('idle');

    setState('demo.active', false);
    await shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(
      vi.mocked(broadcast).mock.calls.length + vi.mocked(safeSend).mock.calls.length,
    ).toBeGreaterThan(0);
  });

  it('suppresses the broadcast when no remote targets remain at completion', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { broadcast, safeSend } = await import('../../network/peer.ts');

    const fileA = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0)]);
    setHostFile(fileA, Q0, 7);

    const share = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());

    // The only remote guest disconnects mid-upload (no orchestrator event in
    // this test — the completion-time re-check is the gate under test).
    setState('network.connectedPeers', []);

    resolveUpload(descriptor({ name: 'track-a.mp3', sessionId: 7, queueItemId: Q0 }));
    await share;

    expect(broadcast).not.toHaveBeenCalled();
    expect(safeSend).not.toHaveBeenCalled();
  });

  it('suppresses a targeted late-join descriptor after the host advances tracks and keeps the cached upload reusable', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');

    const targetConn = getState('network.connectedPeers')[0]?.conn;
    if (!targetConn) throw new Error('expected remote target connection');

    const fileA = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    const fileB = new File(['bbbb'], 'track-b.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0), fileItem(fileB, Q1)]);
    setHostFile(fileA, Q0, 7);

    const first = shareRemoteFileIfNeeded(fileA, 7, targetConn, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());

    setHostFile(fileB, Q1, 8);
    resolveUpload(descriptor({ name: 'track-a.mp3', sessionId: 7, queueItemId: Q0 }));
    await first;

    expect(safeSend).not.toHaveBeenCalled();

    // The completed upload still warms the cache and leaves no active waiter.
    // Returning to the same queue occurrence can therefore publish without a
    // second upload, rebased onto the new playback session.
    setHostFile(fileA, Q0, 9);
    await shareRemoteFileIfNeeded(fileA, 9, targetConn, { queueItemId: Q0 });

    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(safeSend).toHaveBeenCalledOnce();
    expect(safeSend).toHaveBeenCalledWith(
      targetConn,
      expect.objectContaining({
        type: MSG.REMOTE_FILE_SHARE,
        queueItemId: Q0,
        sessionId: 9,
        objectId: OBJECT_1,
      }),
    );
  });

  it('suppresses a targeted recovery descriptor when YouTube takes playback ownership', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');

    const targetConn = getState('network.connectedPeers')[0]?.conn;
    if (!targetConn) throw new Error('expected remote target connection');

    const fileA = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0)]);
    setHostFile(fileA, Q0, 7);

    const first = shareRemoteFileIfNeeded(fileA, 7, targetConn, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());

    setPlaybackYouTubePlaying();
    resolveUpload(descriptor({ name: 'track-a.mp3', sessionId: 7, queueItemId: Q0 }));
    await first;

    expect(safeSend).not.toHaveBeenCalled();

    // Ownership suppression is publication-only: cleanup and cache warming
    // still let a later file-mode retry use the completed descriptor.
    setPlaybackFilePlaying();
    setHostFile(fileA, Q0, 9);
    await shareRemoteFileIfNeeded(fileA, 9, targetConn, { queueItemId: Q0 });

    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(safeSend).toHaveBeenCalledOnce();
  });

  it('sends once per R2 target and rebases a cached descriptor onto the current context', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');

    const fileA = new File(['aaaa'], 'track-a.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0)]);
    setHostFile(fileA, Q0, 7);

    // Control case: context unchanged at completion — broadcast goes out.
    const first = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    resolveUpload(descriptor({ name: 'track-a.mp3', sessionId: 7, queueItemId: Q0 }));
    await first;

    expect(safeSend).toHaveBeenCalledOnce();
    expect(safeSend).toHaveBeenCalledWith(
      expect.objectContaining({ peer: 'guest-remote-1' }),
      expect.objectContaining({
        type: MSG.REMOTE_FILE_SHARE,
        objectId: OBJECT_1,
        sessionId: 7,
        queueItemId: Q0,
        delivery: 'r2',
      }),
    );

    // Host re-selects the same track under a new sessionId: the still-fresh
    // cached descriptor is reused (no second upload) and withPlaybackContext
    // rebases the wire descriptor onto the CURRENT playback context.
    setHostFile(fileA, Q0, 9);
    await shareRemoteFileIfNeeded(fileA, 9, undefined, { queueItemId: Q0 });

    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(safeSend).toHaveBeenCalledTimes(2);
    expect(safeSend).toHaveBeenLastCalledWith(
      expect.objectContaining({ peer: 'guest-remote-1' }),
      expect.objectContaining({
        type: MSG.REMOTE_FILE_SHARE,
        objectId: OBJECT_1,
        sessionId: 9,
        queueItemId: Q0,
      }),
    );
  });

  it('does not reuse an R2 descriptor for a different File with colliding metadata', async () => {
    const { shareRemoteFileIfNeeded } = await import('../remote-share.ts');

    const lastModified = 1_700_000_000_000;
    const fileA = new File(['aaaa'], 'same.mp3', { type: 'audio/mpeg', lastModified });
    const fileB = new File(['bbbb'], 'same.mp3', { type: 'audio/mpeg', lastModified });
    setState('playlist.items', [fileItem(fileA, Q0)]);
    setHostFile(fileA, Q0, 7);

    const first = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce());
    resolveUpload(descriptor({ objectId: OBJECT_A, name: fileA.name }));
    await first;

    setState('playlist.items', [fileItem(fileB, Q0)]);
    setHostFile(fileB, Q0, 8);
    const second = shareRemoteFileIfNeeded(fileB, 8, undefined, { queueItemId: Q0 });
    await vi.waitFor(() => expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2));
    resolveUpload(descriptor({ objectId: OBJECT_B, name: fileB.name, sessionId: 8 }));
    await second;

    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2);
  });

  it('releases removed foreground uploads during repeated queue replacement', async () => {
    const { getRemoteUploadRetentionForTests, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const pending: Promise<void>[] = [];
    const signals: AbortSignal[] = [];
    mocks.uploadRemoteFile.mockImplementation(
      (_file, _sid, _qid, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signals.push(options.signal);
          options.signal.addEventListener('abort', () => reject(new Error('REMOTE_SHARE_ABORTED')));
        }),
    );

    for (let index = 0; index < 30; index++) {
      const file = new File(['data'], `removed-${index}.mp3`, { type: 'audio/mpeg' });
      setState('playlist.items', [fileItem(file, Q0)]);
      setHostFile(file, Q0, index + 1);
      pending.push(shareRemoteFileIfNeeded(file, index + 1, undefined, { queueItemId: Q0 }));
      setState('playlist.items', []);
      setState('playlist.currentQueueItemId', null);
      setState('files.current', null);
    }
    await Promise.all(pending);

    expect(signals).toHaveLength(30);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(getRemoteUploadRetentionForTests()).toEqual({ activeUploads: 0, cachedDescriptors: 0 });
    expect(getState('share.remote').upload.status).toBe('idle');
  });

  it('cancels removed shared waiters without clearing a surviving successor upload', async () => {
    const { getRemoteUploadRetentionForTests, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const { safeSend } = await import('../../network/peer.ts');
    const fileA = new File(['aaaa'], 'removed.mp3', { type: 'audio/mpeg' });
    const fileB = new File(['bbbb'], 'surviving.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(fileA, Q0), fileItem(fileB, Q1)]);
    const uploads: Array<{
      signal: AbortSignal;
      resolve: (value: RemoteFileSharePayload) => void;
    }> = [];
    mocks.uploadRemoteFile.mockImplementation(
      (_file, _sid, _qid, options: { signal: AbortSignal }) =>
        new Promise<RemoteFileSharePayload>((resolve) => {
          uploads.push({ signal: options.signal, resolve });
        }),
    );

    setHostFile(fileA, Q0, 7);
    const first = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    const waiter = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
    setHostFile(fileB, Q1, 8);
    const successor = shareRemoteFileIfNeeded(fileB, 8, undefined, { queueItemId: Q1 });
    setState('playlist.items', [fileItem(fileB, Q1)]);

    expect(uploads).toHaveLength(2);
    expect(uploads[0]!.signal.aborted).toBe(true);
    expect(uploads[1]!.signal.aborted).toBe(false);
    expect(getRemoteUploadRetentionForTests().activeUploads).toBe(1);
    expect(getState('share.remote').upload.status).toBe('uploading');
    // Even a transport that settles after cancellation cannot repopulate cache
    // or publish through either waiter belonging to the removed occurrence.
    uploads[0]!.resolve(descriptor({ name: fileA.name, queueItemId: Q0, sessionId: 7 }));
    await Promise.all([first, waiter]);
    expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(0);
    expect(getState('share.remote').upload.status).toBe('uploading');
    expect(safeSend).not.toHaveBeenCalled();
    uploads[1]!.resolve(descriptor({ name: fileB.name, queueItemId: Q1, sessionId: 8 }));
    await successor;
    expect(safeSend).toHaveBeenCalledOnce();
  });

  it('cancels a removed preload upload after its foreground promotion', async () => {
    const { cancelRemoteFilePreload, preloadRemoteFileIfNeeded, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const file = new File(['data'], 'promoted.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q1)]);
    const preload = preloadRemoteFileIfNeeded(file, 7, Q1);
    const signal = mocks.uploadRemoteFile.mock.calls[0]![3].signal as AbortSignal;
    setHostFile(file, Q1, 7);
    const foreground = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q1 });
    cancelRemoteFilePreload('promotion');
    expect(signal.aborted).toBe(false);

    setState('playlist.items', []);
    expect(signal.aborted).toBe(true);
    resolveUpload(descriptor({ name: file.name, queueItemId: Q1, sessionId: 7 }));
    await Promise.all([preload, foreground]);
  });

  it('keeps a shared File descriptor when another queue occurrence still owns that File', async () => {
    const { getRemoteUploadRetentionForTests, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const file = new File(['data'], 'shared.mp3', { type: 'audio/mpeg' });
    setState('playlist.items', [fileItem(file, Q0), fileItem(file, Q1)]);
    setHostFile(file, Q0, 7);
    const first = shareRemoteFileIfNeeded(file, 7, undefined, { queueItemId: Q0 });
    resolveUpload(descriptor({ name: file.name, queueItemId: Q0, sessionId: 7 }));
    await first;

    setState('playlist.items', [fileItem(file, Q1)]);
    expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(1);
    setHostFile(file, Q1, 8);
    await shareRemoteFileIfNeeded(file, 8, undefined, { queueItemId: Q1 });
    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    setState('playlist.items', []);
    expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(0);
  });

  it('reuses finished and running uploads of a playlist that the host left and came back to', async () => {
    const { getRemoteUploadRetentionForTests, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const { resetPlaylistSlots, swapActivePlaylist } =
      await import('../../player/playlist-slots.ts');
    const switchTo = (slot: number): void =>
      setState('playlist.items', swapActivePlaylist(slot, getState('playlist.items'))!);
    const signals: AbortSignal[] = [];
    mocks.uploadRemoteFile.mockImplementation(
      (_file, _sid, _qid, options: { signal: AbortSignal }) =>
        new Promise<RemoteFileSharePayload>((resolve) => {
          signals.push(options.signal);
          resolveUpload = resolve;
        }),
    );
    const done = new File(['aaaa'], 'done.mp3', { type: 'audio/mpeg' });
    const running = new File(['bbbb'], 'running.mp3', { type: 'audio/mpeg' });
    try {
      setState('playlist.items', [fileItem(done, Q0), fileItem(running, Q1)]);
      setHostFile(done, Q0, 7);
      const first = shareRemoteFileIfNeeded(done, 7, undefined, { queueItemId: Q0 });
      resolveUpload(descriptor({ name: done.name }));
      await first;
      setHostFile(running, Q1, 8);
      const second = shareRemoteFileIfNeeded(running, 8, undefined, { queueItemId: Q1 });

      switchTo(1);
      setState('files.current', null);
      expect(signals[1]!.aborted).toBe(false);
      resolveUpload(descriptor({ name: running.name, queueItemId: Q1, sessionId: 8 }));
      await second;
      expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(2);

      switchTo(0);
      setHostFile(done, Q0, 9);
      await shareRemoteFileIfNeeded(done, 9, undefined, { queueItemId: Q0 });
      setHostFile(running, Q1, 10);
      await shareRemoteFileIfNeeded(running, 10, undefined, { queueItemId: Q1 });
      expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(2);

      setState('playlist.items', []);
      setState('files.current', null);
      expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(0);
    } finally {
      resetPlaylistSlots();
    }
  });

  it('expires idle descriptors on their own deadlines and releases the timer on room exit', async () => {
    vi.useFakeTimers();
    const { getRemoteUploadRetentionForTests, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const { getManagedTimer } = await import('../../core/timers.ts');
    try {
      const fileA = new File(['aaaa'], 'first.mp3', { type: 'audio/mpeg' });
      const fileB = new File(['bbbb'], 'second.mp3', { type: 'audio/mpeg' });
      setState('playlist.items', [fileItem(fileA, Q0), fileItem(fileB, Q1)]);
      setHostFile(fileA, Q0, 7);
      const first = shareRemoteFileIfNeeded(fileA, 7, undefined, { queueItemId: Q0 });
      resolveUpload(descriptor({ expiresAt: Date.now() + 90_000 }));
      await first;
      setHostFile(fileB, Q1, 8);
      const second = shareRemoteFileIfNeeded(fileB, 8, undefined, { queueItemId: Q1 });
      resolveUpload(descriptor({ queueItemId: Q1, sessionId: 8, expiresAt: Date.now() + 150_000 }));
      await second;
      expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(2);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(1);
      expect(getManagedTimer('remote-share-descriptor-expiry')).not.toBeNull();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(0);
      expect(getManagedTimer('remote-share-descriptor-expiry')).toBeNull();

      const renewed = shareRemoteFileIfNeeded(fileB, 9, undefined, { queueItemId: Q1 });
      resolveUpload(descriptor({ queueItemId: Q1, sessionId: 9 }));
      await renewed;
      expect(getManagedTimer('remote-share-descriptor-expiry')).not.toBeNull();
      bus.emit('state:network.sessionCode', null, 'network.sessionCode');
      expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(0);
      expect(getManagedTimer('remote-share-descriptor-expiry')).toBeNull();
    } finally {
      bus.emit('state:network.sessionCode', null, 'network.sessionCode');
      vi.useRealTimers();
    }
  });

  it('bounds descriptor metadata for a large live queue while preserving recent reuse', async () => {
    const { getRemoteUploadRetentionForTests, shareRemoteFileIfNeeded } =
      await import('../remote-share.ts');
    const items = Array.from({ length: 257 }, (_, index) =>
      fileItem(
        new File(['data'], `track-${index}.mp3`, { type: 'audio/mpeg' }),
        `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      ),
    );
    setState('playlist.items', items);
    for (const [index, item] of items.entries()) {
      setHostFile(item.file!, item.queueItemId, index + 1);
      const upload = shareRemoteFileIfNeeded(item.file!, index + 1, undefined, {
        queueItemId: item.queueItemId,
      });
      resolveUpload(
        descriptor({ name: item.name, queueItemId: item.queueItemId, sessionId: index + 1 }),
      );
      await upload;
    }
    expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(256);
    const last = items.at(-1)!;
    await shareRemoteFileIfNeeded(last.file!, 300, undefined, { queueItemId: last.queueItemId });
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(257);
    const first = items[0]!;
    setHostFile(first.file!, first.queueItemId, 301);
    const reload = shareRemoteFileIfNeeded(first.file!, 301, undefined, {
      queueItemId: first.queueItemId,
    });
    expect(mocks.uploadRemoteFile).toHaveBeenCalledTimes(258);
    resolveUpload(descriptor({ queueItemId: first.queueItemId, sessionId: 301 }));
    await reload;
    expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(256);
    setState('playlist.items', []);
    expect(getRemoteUploadRetentionForTests().cachedDescriptors).toBe(0);
  });
});
