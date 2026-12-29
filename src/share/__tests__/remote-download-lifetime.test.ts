/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { MSG, PLAYBACK_STATE } from '../../core/constants.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import type { DataConnection, RemoteFileSharePayload } from '../../types/index.ts';

vi.mock('../../network/peer.ts', () => ({
  broadcast: vi.fn(),
  isRemoteGuest: vi.fn(() => true),
  safeSend: vi.fn(),
  sendToHost: vi.fn(),
  waitForGuestConnectionType: vi.fn(async () => 'remote'),
}));
vi.mock('../../ui/toast.ts', () => ({
  showLoader: vi.fn(),
  showToast: vi.fn(),
  updateLoader: vi.fn(),
}));
vi.mock('../../chat/protocol.ts', () => ({
  broadcastSystemMessage: vi.fn(),
  sendSystemMessage: vi.fn(),
}));
vi.mock('../../i18n/index.ts', () => ({ t: vi.fn((key: string) => key) }));
vi.mock('../../player/decode-admission.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../player/decode-admission.ts')>();
  return { ...actual, resolveDecodeMemoryBudget: vi.fn(actual.resolveDecodeMemoryBudget) };
});

import { handleData } from '../../network/protocol.ts';
import { markQueueAuthorityReady } from '../../network/queue-authority.ts';
import { handleFilePrepare } from '../../storage/transfer-receive.ts';
import { resetStoredFileAdmissionsForTests } from '../../storage/storage.ts';
import { sendToHost } from '../../network/peer.ts';
import { showLoader, showToast, updateLoader } from '../../ui/toast.ts';
import { cancelRemoteShareWait, initRemoteShare, isRemoteFileRefused } from '../remote-share.ts';
import {
  reserveRemoteTransportMemoryWithinBudget,
  resolveDecodeMemoryBudget,
} from '../../player/decode-admission.ts';

const Q1 = '10000000-0000-4000-8000-000000000001';
const Q2 = '10000000-0000-4000-8000-000000000002';
const OBJECT = '20000000-0000-4000-8000-000000000001';
const ENDPOINT = 'https://share.example.test';
const SIZE = 400;

class DownloadXhr {
  static instances: DownloadXhr[] = [];
  status = 200;
  response: unknown = null;
  responseURL = '';
  responseType = '';
  aborted = false;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onprogress: ((event: ProgressEvent) => void) | null = null;
  constructor() {
    DownloadXhr.instances.push(this);
  }
  open(_method: string, url: string): void {
    this.responseURL = url;
  }
  setRequestHeader(): void {}
  send(): void {}
  abort(): void {
    this.aborted = true;
  }
  progress(loaded: number): void {
    if (!this.aborted)
      this.onprogress?.(
        new ProgressEvent('progress', {
          lengthComputable: true,
          loaded,
          total: SIZE,
        }),
      );
  }
  /** The Worker refuses with a short JSON body. */
  refuse(status: number): void {
    this.status = status;
    this.response = new ArrayBuffer(31);
    this.onprogress?.(
      new ProgressEvent('progress', { lengthComputable: true, loaded: 31, total: 31 }),
    );
    if (!this.aborted) this.onload?.();
  }
  finish(): void {
    if (this.aborted) return;
    this.response = new ArrayBuffer(SIZE);
    this.onload?.();
  }
}

let conn: DataConnection;
function descriptor(sessionId: number): RemoteFileSharePayload {
  return {
    roomId: '123456',
    objectId: OBJECT,
    downloadUrl: `${ENDPOINT}/download/123456/${OBJECT}`,
    storageFormat: 'whole-v1',
    storedSize: SIZE,
    size: SIZE,
    downloadToken: `eyJ2IjoxLCJraW5kIjoid2hvbGUtZG93bmxvYWQifQ.${'a'.repeat(43)}`,
    name: 'a.mp3',
    mime: 'audio/mpeg',
    queueItemId: Q1,
    sessionId,
    expiresAt: Date.now() + 60 * 60_000,
    delivery: 'r2',
  };
}
async function prepare(queueItemId: string, sessionId: number, uploading?: true): Promise<void> {
  await handleFilePrepare(
    {
      type: MSG.FILE_PREPARE,
      queueItemId,
      sessionId,
      delivery: 'r2',
      name: queueItemId === Q1 ? 'a.mp3' : 'b.mp3',
      size: SIZE,
      mime: 'audio/mpeg',
      ...(uploading ? { uploading } : {}),
    },
    conn,
  );
}

beforeEach(async () => {
  vi.useFakeTimers();
  resetState();
  bus.emit('state:network.sessionCode', null, 'network.sessionCode');
  bus.clear();
  clearAllManagedTimers();
  resetStoredFileAdmissionsForTests();
  vi.clearAllMocks();
  const admission = await vi.importActual<typeof import('../../player/decode-admission.ts')>(
    '../../player/decode-admission.ts',
  );
  vi.mocked(resolveDecodeMemoryBudget).mockImplementation(admission.resolveDecodeMemoryBudget);
  DownloadXhr.instances = [];
  vi.stubGlobal('XMLHttpRequest', DownloadXhr);
  Object.defineProperty(window, '__MUSIXQUARE_REMOTE_SHARE_ENDPOINT__', {
    configurable: true,
    value: ENDPOINT,
  });
  conn = { peer: 'host', open: true, send: vi.fn(), close: vi.fn(), on: () => undefined };
  markQueueAuthorityReady(conn);
  setState('network.appRole', 'guest');
  setState('network.hostConn', conn);
  setState('network.connectionType', 'remote');
  setState('network.sessionCode', '123456');
  setState(
    'playlist.items',
    [Q1, Q2].map((queueItemId, index) => ({
      queueItemId,
      type: 'file' as const,
      name: index === 0 ? 'a.mp3' : 'b.mp3',
      videoId: null,
      playlistId: null,
    })),
  );
  setState('playlist.currentQueueItemId', Q1);
  initRemoteShare();
});

afterEach(() => {
  bus.emit('state:network.sessionCode', null, 'network.sessionCode');
  clearAllManagedTimers();
  resetStoredFileAdmissionsForTests();
  bus.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, '__MUSIXQUARE_REMOTE_SHARE_ENDPOINT__');
});

describe('remote wait of a guest that is still decoding', () => {
  it('reports a failed upload at once when the host changed the track during the decode', async () => {
    setState('playback.lifecycle', PLAYBACK_STATE.DECODING);
    await prepare(Q2, 8);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);

    await handleData(
      {
        type: MSG.REMOTE_FILE_UNAVAILABLE,
        name: 'b.mp3',
        queueItemId: Q2,
        sessionId: 8,
        delivery: 'r2',
      },
      conn,
    );
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);
    expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.remote_upload_failed_system_message');
    expect(showLoader).toHaveBeenLastCalledWith(false);
    await vi.advanceTimersByTimeAsync(315_001);
    expect(showToast).toHaveBeenCalledOnce();
  });
});

describe('remote wait while the host is still uploading', () => {
  it('waits as long as the host keeps announcing the file, then ends on time', async () => {
    await prepare(Q1, 7);
    for (let minute = 1; minute <= 12; minute++) {
      await vi.advanceTimersByTimeAsync(60_000);
      await prepare(Q1, 7, true);
    }
    expect(showToast).not.toHaveBeenCalled();
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
    await vi.advanceTimersByTimeAsync(314_999);
    expect(showToast).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(showToast).toHaveBeenCalledExactlyOnceWith('share.remote.timeout');
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);
  });

  it('starts over with a full deadline when a stalled upload goes on after all', async () => {
    await prepare(Q1, 7);
    await vi.advanceTimersByTimeAsync(315_000);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);

    await prepare(Q1, 7, true);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
    const [shown, message] = vi.mocked(showLoader).mock.lastCall!;
    expect(shown).toBe(true);
    expect(typeof message === 'function' ? message() : message).toBe('share.remote.waiting');
    await vi.advanceTimersByTimeAsync(314_999);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
    await vi.advanceTimersByTimeAsync(1);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);
  });

  it('does not put a running download back under the wait deadline', async () => {
    await prepare(Q1, 7);
    const pending = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(7) }, conn);
    const xhr = DownloadXhr.instances[0]!;
    await prepare(Q1, 7);
    for (let minute = 1; minute <= 6; minute++) {
      await vi.advanceTimersByTimeAsync(60_000);
      xhr.progress(minute);
    }
    xhr.finish();
    await pending;
    expect(showToast).not.toHaveBeenCalled();
  });
});

it('plays the file when the host uploads it again after the guest gave up', async () => {
  await prepare(Q1, 7);
  await handleData(
    {
      type: MSG.REMOTE_FILE_UNAVAILABLE,
      queueItemId: Q1,
      sessionId: 7,
      name: 'track.mp3',
      limited: false,
      delivery: 'r2',
    },
    conn,
  );
  expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);
  const pending = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(7) }, conn);
  expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
  DownloadXhr.instances.at(-1)!.finish();
  await pending;
  expect(getState('playback.lifecycle')).not.toBe(PLAYBACK_STATE.FAILED);
  expect(getState('files.current')?.queueItemId ?? getState('preload.ready')?.queueItemId).toBe(Q1);
});

it('stays failed when the repeat right after a selection follows its own failed download', async () => {
  await prepare(Q1, 7);
  const pending = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(7) }, conn);
  DownloadXhr.instances[0]!.refuse(404);
  await pending;
  expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);
  // The host cannot know of this failure, and nothing else follows its repeat.
  await prepare(Q1, 7);
  expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);
});

describe('a file its host can never share', () => {
  const refuse = (sessionId: number, reason?: string) =>
    handleData(
      {
        type: MSG.REMOTE_FILE_UNAVAILABLE,
        name: 'a.mp3',
        queueItemId: Q1,
        sessionId,
        delivery: 'r2',
        ...(reason ? { reason } : {}),
      },
      conn,
    );

  it('keeps the warm next track and stays quiet until the host selects the file again', async () => {
    await prepare(Q1, 7);
    await refuse(7, 'too-large');
    expect(isRemoteFileRefused(Q1)).toBe(true);
    expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.remote_file_too_large_system_message');

    const preload = handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor(8),
        queueItemId: Q2,
        name: 'b.mp3',
        preload: true,
      },
      conn,
    );
    DownloadXhr.instances[0]!.finish();
    await preload;
    await prepare(Q1, 7);
    await refuse(7, 'too-large');
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);
    expect(getState('preload.ready')).toMatchObject({ queueItemId: Q2, sessionId: 8 });
    expect(showToast).toHaveBeenCalledOnce();

    await prepare(Q1, 9);
    expect(isRemoteFileRefused(Q1)).toBe(false);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
  });

  it('waits again after any other failure, and in another room', async () => {
    await prepare(Q1, 7);
    await refuse(7);
    expect(isRemoteFileRefused(Q1)).toBe(false);
    await prepare(Q1, 7, true);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);

    await refuse(7, 'too-large');
    expect(isRemoteFileRefused(Q1)).toBe(true);
    setState('network.hostConn', { ...conn, peer: 'replacement-host' });
    expect(isRemoteFileRefused(Q1)).toBe(false);
  });
});

describe('remote download ownership across selection', () => {
  it('keeps a progressing GET alive when returning to its object under a newer session', async () => {
    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);
    await prepare(Q1, 7);
    const pending = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(7) }, conn);
    expect(DownloadXhr.instances).toHaveLength(1);
    const xhr = DownloadXhr.instances[0]!;
    xhr.progress(1);

    // Host selects B and returns to A before B's new upload is ready. The
    // cached A descriptor reuses its current GET with the new transfer SID.
    await prepare(Q2, 8);
    await prepare(Q1, 9);
    await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(9) }, conn);
    expect(DownloadXhr.instances).toHaveLength(1);
    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q1, sessionId: 9 });

    // Every interval is shorter than the real transport's 90-second stall
    // watchdog; only the obsolete room-level 315-second timer can abort it.
    for (let minute = 1; minute <= 6; minute++) {
      await vi.advanceTimersByTimeAsync(60_000);
      xhr.progress(minute + 1);
    }
    expect.soft(xhr.aborted).toBe(false);
    expect.soft(showToast).not.toHaveBeenCalledWith('share.remote.timeout');
    xhr.finish();
    await pending;
    expect(getState('preload.ready')).toMatchObject({ queueItemId: Q1, sessionId: 9 });
    expect(usePreloaded).toHaveBeenCalledExactlyOnceWith(Q1, 'a.mp3', 9);
  });

  it('keeps the admission wait deadline when the same object has not started its GET', async () => {
    // The production ledger also supports explicit finite budgets. Exercise
    // its real lease wait rather than delaying an already-resolved operation.
    const budget = {
      tier: 'standard' as const,
      maxDecodedPcmBytes: 320 * 1024 * 1024,
      maxDecodeWorkingSetBytes: 320 * 1024 * 1024,
    };
    vi.mocked(resolveDecodeMemoryBudget).mockReturnValue(budget);
    const olderTransport = reserveRemoteTransportMemoryWithinBudget(160 * 1024 * 1024, { budget });
    try {
      await prepare(Q1, 7);
      const pending = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(7) }, conn);
      expect(DownloadXhr.instances).toHaveLength(0);
      await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(9) }, conn);
      await vi.advanceTimersByTimeAsync(315_001);
      await pending;
      expect(DownloadXhr.instances).toHaveLength(0);
      expect(showToast).toHaveBeenCalledExactlyOnceWith('share.remote.timeout');
    } finally {
      olderTransport.release();
    }
  });

  it('still lets the transport stall watchdog retry and fail a rebound GET', async () => {
    await prepare(Q1, 7);
    const pending = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(7) }, conn);
    await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(9) }, conn);
    await vi.advanceTimersByTimeAsync(180_001);
    await pending;
    expect(DownloadXhr.instances).toHaveLength(2);
    expect(DownloadXhr.instances.every((xhr) => xhr.aborted)).toBe(true);
    expect(getState('share.remote').download.status).toBe('error');
    expect(showToast).toHaveBeenCalledWith('share.remote.download_network_error');
    expect(showToast).not.toHaveBeenCalledWith('share.remote.timeout');
  });

  it('waits out a passing server fault whose answer carries a body of its own', async () => {
    await prepare(Q1, 7);
    const pending = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(7) }, conn);
    for (const [index, waitMs] of [1_000, 3_000].entries()) {
      DownloadXhr.instances[index]!.refuse(503);
      await vi.advanceTimersByTimeAsync(waitMs - 1);
      expect(DownloadXhr.instances).toHaveLength(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(DownloadXhr.instances).toHaveLength(index + 2);
    }
    DownloadXhr.instances[2]!.finish();
    await pending;
    expect(getState('preload.ready')).toMatchObject({ queueItemId: Q1, sessionId: 7 });
    expect(showToast).not.toHaveBeenCalled();
  });

  it('ends the repeats after the third wait, and at once for a refusal', async () => {
    await prepare(Q1, 7);
    const offline = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(7) }, conn);
    for (const waitMs of [1_000, 3_000, 8_000]) {
      DownloadXhr.instances.at(-1)!.onerror?.();
      await vi.advanceTimersByTimeAsync(waitMs);
    }
    expect(DownloadXhr.instances).toHaveLength(4);
    DownloadXhr.instances.at(-1)!.onerror?.();
    await offline;
    expect(getState('share.remote').download.error).toBe('share.remote.download_network_error');
    // The sentence stands alone and says that receiving failed, not sharing.
    expect(showToast).toHaveBeenLastCalledWith('share.remote.download_network_error');

    await prepare(Q1, 8);
    const expired = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(8) }, conn);
    DownloadXhr.instances.at(-1)!.refuse(404);
    await expired;
    expect(DownloadXhr.instances).toHaveLength(5);
    expect(getState('share.remote').download.error).toBe('share.remote.expired');

    // The Worker answers a download token whose time is over with 401. A clock
    // that is hours fast here says nothing about it: only the answer does.
    for (const [sessionId, status, error, expiresInMs] of [
      [9, 401, 'share.remote.expired', 3_600_000],
      [10, 401, 'share.remote.expired', -3 * 3_600_000],
      [11, 400, 'transfer.recovery_failed', -3 * 3_600_000],
    ] as const) {
      await prepare(Q1, sessionId);
      const refused = handleData(
        {
          type: MSG.REMOTE_FILE_SHARE,
          ...descriptor(sessionId),
          expiresAt: Date.now() + expiresInMs,
        },
        conn,
      );
      DownloadXhr.instances.at(-1)!.refuse(status);
      await refused;
      expect(getState('share.remote').download.error).toBe(error);
      expect(showToast).toHaveBeenLastCalledWith(error);
    }
  });

  it('repeats a next-track GET the same way and drops its wait when the host changes', async () => {
    const preload = handleData(
      {
        type: MSG.REMOTE_FILE_SHARE,
        ...descriptor(8),
        queueItemId: Q2,
        name: 'b.mp3',
        preload: true,
      },
      conn,
    );
    DownloadXhr.instances[0]!.onerror?.();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(DownloadXhr.instances).toHaveLength(2);
    DownloadXhr.instances[1]!.onerror?.();
    await vi.advanceTimersByTimeAsync(1_000);
    setState('network.hostConn', { ...conn, peer: 'replacement-host' });
    await preload;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(DownloadXhr.instances).toHaveLength(2);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('aborts a rebound GET and stays silent after the host connection is replaced', async () => {
    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);
    await prepare(Q1, 7);
    const pending = handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(7) }, conn);
    await handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(9) }, conn);
    setState('network.hostConn', { ...conn, peer: 'replacement-host' });
    await pending;
    await vi.advanceTimersByTimeAsync(360_000);
    expect(DownloadXhr.instances).toHaveLength(1);
    expect(DownloadXhr.instances[0]?.aborted).toBe(true);
    expect(getState('share.remote').download.status).toBe('idle');
    expect(usePreloaded).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('a file offered as the current track', () => {
  const offer = (sessionId: number, queueItemId = Q1): Promise<void> =>
    handleData({ type: MSG.REMOTE_FILE_SHARE, ...descriptor(sessionId), queueItemId }, conn);

  it('shows the download from its beginning and hands the file over once it is complete', async () => {
    const order: string[] = [];
    bus.on('state:preload.ready', () => order.push('ready'));
    bus.on('storage:use-preloaded', (...item) => order.push(item.join()));
    await prepare(Q1, 7);
    const pending = offer(7);
    expect(getState('share.remote').download).toEqual({
      status: 'fetching',
      progress: 0,
      error: null,
    });
    const [shown, message, holder, options] = vi.mocked(showLoader).mock.lastCall!;
    expect([shown, (message as () => string)(), holder, options]).toEqual([
      true,
      'share.remote.downloading',
      undefined,
      { transferPercent: 0 },
    ]);

    const xhr = DownloadXhr.instances[0]!;
    xhr.progress(140);
    expect(updateLoader).toHaveBeenLastCalledWith(35);
    expect(getState('share.remote').download).toEqual({
      status: 'fetching',
      progress: 0.35,
      error: null,
    });
    xhr.finish();
    await pending;

    const meta = {
      name: 'a.mp3',
      title: 'a',
      queueItemId: Q1,
      indexHint: 0,
      size: SIZE,
      mime: 'audio/mpeg',
      sessionId: 7,
      objectId: OBJECT,
    };
    expect(getState('preload.activeTarget')).toEqual(meta);
    const { blob, ...ready } = getState('preload.ready')!;
    expect(ready).toEqual(meta);
    expect(blob.size).toBe(SIZE);
    expect(getState('preload.nextQueueItemId')).toBe(Q1);
    expect(getState('share.remote').download).toEqual({
      status: 'ready',
      progress: 1,
      error: null,
    });
    expect(order).toEqual(['ready', `${Q1},a.mp3,7`]);
  });

  it('keeps the wait of a repeated offer when the cancelled download before it ends', async () => {
    const usePreloaded = vi.fn();
    bus.on('storage:use-preloaded', usePreloaded);
    await prepare(Q1, 7);
    const cancelled = offer(7);
    cancelRemoteShareWait('test');
    const repeated = offer(7);
    await cancelled;
    expect(DownloadXhr.instances).toHaveLength(2);
    expect(getState('preload.activeTarget')).toMatchObject({ queueItemId: Q1, objectId: OBJECT });

    DownloadXhr.instances[0]!.progress(200);
    expect(updateLoader).not.toHaveBeenCalled();
    DownloadXhr.instances[1]!.finish();
    await repeated;
    expect(usePreloaded).toHaveBeenCalledExactlyOnceWith(Q1, 'a.mp3', 7);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('tells the host which offer had no memory, also when the wait has moved on', async () => {
    const budget = {
      tier: 'standard' as const,
      maxDecodedPcmBytes: 320 * 1024 * 1024,
      maxDecodeWorkingSetBytes: 320 * 1024 * 1024,
    };
    vi.mocked(resolveDecodeMemoryBudget).mockReturnValue(budget);
    const olderTransport = reserveRemoteTransportMemoryWithinBudget(160 * 1024 * 1024, { budget });
    await prepare(Q1, 7);
    const pending = offer(7);
    await offer(9, Q2);
    budget.maxDecodeWorkingSetBytes = 1;
    olderTransport.release();
    await pending;

    expect(DownloadXhr.instances).toHaveLength(0);
    expect(sendToHost).toHaveBeenCalledExactlyOnceWith({
      type: MSG.GUEST_DECODE_FAILED,
      queueItemId: Q1,
    });
    expect(getState('share.remote').download.status).toBe('error');
    expect(showToast).toHaveBeenCalledOnce();
  });
});
