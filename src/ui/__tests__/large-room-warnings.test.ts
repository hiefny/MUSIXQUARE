/** @vitest-environment jsdom */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { initOrchestrator } from '../../network/orchestrator.ts';
import { initRemoteShare, shareRemoteFileIfNeeded } from '../../share/remote-share.ts';
import type {
  ConnectedPeer,
  DataConnection,
  PlaylistItem,
  RemoteFileSharePayload,
} from '../../types/index.ts';
import { hasFileShareWarned, markFileShareWarned } from '../large-room-warnings.ts';

const mocks = vi.hoisted(() => ({ showToast: vi.fn(), uploadRemoteFile: vi.fn() }));
vi.mock('../toast.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../toast.ts')>();
  mocks.showToast.mockImplementation(actual.showToast);
  return { ...actual, showToast: mocks.showToast };
});
vi.mock('../../share/remote-upload.ts', () => ({ uploadRemoteFile: mocks.uploadRemoteFile }));
vi.mock('../../i18n/index.ts', () => ({ t: (key: string) => key }));

const NOTICE = 'toast.many_local_participants';
const FILE = { queueItemId: 'file', type: 'file', name: 'a.wav' } as unknown as PlaylistItem;
const VIDEO = { queueItemId: 'video', type: 'youtube', name: 'b' } as unknown as PlaylistItem;

function guests(count: number, connectionType = 'local'): ConnectedPeer[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${connectionType}-${index}`,
    status: 'connected',
    conn: { open: true, peer: `${connectionType}-${index}` },
    connectionType,
  })) as unknown as ConnectedPeer[];
}

function joined(peers: ConnectedPeer[]): void {
  setState('network.connectedPeers', peers);
  bus.emit('orchestrator:peer-evaluated', peers.at(-1)!.id);
}

beforeEach(() => {
  resetState();
  mocks.showToast.mockClear();
  bus.emit('state:network.sessionCode', null, 'network.sessionCode');
  setState('playlist.items', [VIDEO, FILE]);
});

it('tells the host once per room when a ninth local participant joins', () => {
  joined([...guests(8), ...guests(3, 'remote')]);
  expect(mocks.showToast).not.toHaveBeenCalled();
  joined(guests(9));
  expect(mocks.showToast).toHaveBeenCalledExactlyOnceWith(NOTICE, { keepReadable: true });
  // Hearing about it is not the answer to the question for added files.
  expect(hasFileShareWarned()).toBe(false);
  joined(guests(8));
  joined(guests(10));
  expect(mocks.showToast).toHaveBeenCalledOnce();

  bus.emit('state:network.sessionCode', null, 'network.sessionCode');
  joined(guests(9));
  expect(mocks.showToast).toHaveBeenCalledTimes(2);
});

it('says nothing when the host already agreed while adding files', () => {
  markFileShareWarned();
  joined(guests(9));
  expect(mocks.showToast).not.toHaveBeenCalled();
});

it('leaves the question to the first added file when the list has none', () => {
  setState('playlist.items', [VIDEO]);
  joined(guests(9));
  expect(mocks.showToast).not.toHaveBeenCalled();
  expect(hasFileShareWarned()).toBe(false);
});

it('says nothing in a PRO room', () => {
  setState('room.context', {
    kind: 'pro',
    roomId: '000001',
    role: 'coordinator',
    coordinatorId: 'local-device',
    epoch: 5,
    snapshotRevision: 9,
    capabilities: ['playback.control'],
  });
  joined(guests(9));
  expect(mocks.showToast).not.toHaveBeenCalled();
});

describe('while the current file is uploaded for the ninth participant', () => {
  const TRACK = '90000000-0000-4000-8000-000000000091';
  const SESSION = 7;
  const file = new File(['aaaa'], 'a.wav', { type: 'audio/wav' });
  const asked = (key: string) => mocks.showToast.mock.calls.some(([text]) => text === key);
  const toastText = () => document.getElementById('toast-msg')!.innerText;
  const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

  function room(...peers: ConnectedPeer[]): void {
    for (const peer of peers) {
      Object.assign(peer.conn!, { send: vi.fn(), dataChannel: { readyState: 'open' } });
    }
    setState('network.connectedPeers', peers);
    setState(
      'network.activeHostConnByPeerId',
      new Map(peers.map((peer) => [peer.id, peer.conn as DataConnection])),
    );
  }

  /** The route of the file is settled while the room still fits the direct budget. */
  async function startWithEight(...others: ConnectedPeer[]): Promise<void> {
    room(...guests(8), ...others);
    await shareRemoteFileIfNeeded(file, SESSION, undefined, { queueItemId: TRACK });
  }

  function joinNinth(): void {
    const present = getState('network.connectedPeers');
    room(...present, guests(9)[8]!);
    bus.emit('orchestrator:peer-type-detected', 'local-8', true);
  }

  beforeAll(() => {
    initOrchestrator();
    initRemoteShare();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(window, '__MUSIXQUARE_REMOTE_SHARE_ENDPOINT__', {
      configurable: true,
      value: 'http://127.0.0.1/share',
    });
    document.body.innerHTML = '<div id="toast"><span id="toast-msg"></span></div>';
    bus.emit('state:network.sessionCode', null, 'network.sessionCode');
    setState('network.appRole', 'host');
    setState('playlist.items', [
      { queueItemId: TRACK, type: 'file', name: file.name, file, videoId: null, playlistId: null },
    ]);
    setState('playlist.currentQueueItemId', TRACK);
    setState('files.current', {
      queueItemId: TRACK,
      indexHint: 0,
      name: file.name,
      sessionId: SESSION,
      size: file.size,
      mime: file.type,
      blob: file,
    });
    const descriptor: RemoteFileSharePayload = {
      roomId: 'room',
      objectId: '00000000-0000-4000-8000-000000000001',
      downloadUrl: 'http://127.0.0.1/share/object',
      storageFormat: 'whole-v1',
      storedSize: 4,
      downloadToken: 'token',
      name: file.name,
      mime: file.type,
      size: file.size,
      queueItemId: TRACK,
      sessionId: SESSION,
      expiresAt: Date.now() + 3_600_000,
    };
    mocks.uploadRemoteFile.mockReset().mockResolvedValue(descriptor);
  });

  afterEach(() => {
    clearAllManagedTimers();
    document.body.innerHTML = '';
    Reflect.deleteProperty(window, '__MUSIXQUARE_REMOTE_SHARE_ENDPOINT__');
    vi.useRealTimers();
  });

  it('keeps the notice on screen until it was read', async () => {
    await startWithEight();
    expect(mocks.uploadRemoteFile).not.toHaveBeenCalled();
    joinNinth();
    await tick(500);
    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(asked('share.remote.upload_ready')).toBe(true);
    expect(toastText()).toBe(NOTICE);
    expect(document.getElementById('toast')!.classList.contains('show')).toBe(true);
  });

  it('keeps the notice when the file was already uploaded, and calls it ready no second time', async () => {
    await startWithEight(...guests(1, 'remote'));
    await tick(5_000);
    expect(asked('share.remote.upload_ready')).toBe(true);
    mocks.showToast.mockClear();
    joinNinth();
    await tick(500);
    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    expect(asked('share.remote.upload_ready')).toBe(false);
    expect(toastText()).toBe(NOTICE);
  });

  it('tells about an upload that ends after the notice', async () => {
    await startWithEight();
    const done = await mocks.uploadRemoteFile();
    mocks.uploadRemoteFile.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(done), 10_000)),
    );
    joinNinth();
    await tick(1_000);
    expect(asked('share.remote.uploading')).toBe(true);
    expect(toastText()).toBe(NOTICE);
    await tick(10_000);
    expect(toastText()).toBe('share.remote.upload_ready');
  });
});
