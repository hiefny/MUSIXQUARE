/** @vitest-environment jsdom */
// A guest of a room whose upload fails, with the real receive, preload and
// playback handlers: the wait must end instead of running into its timeout, and
// start again only when the host really uploads the file once more.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CHUNK_SIZE, MSG, PLAYBACK_STATE, TRANSFER_STATE } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { t } from '../../i18n/index.ts';
import { handleData, resetInboundRateLimit } from '../../network/protocol.ts';
import { initPlayback } from '../../player/playback.ts';
import { initPreload } from '../../storage/preload.ts';
import { initTransfer } from '../../storage/transfer.ts';
import type { AnyProtocolMsg, ConnectedPeer, DataConnection } from '../../types/index.ts';
import {
  cancelRemoteShareWait,
  initRemoteShare,
  shareRemoteFileIfNeeded,
} from '../remote-share.ts';

const mocks = vi.hoisted(() => ({ uploadRemoteFile: vi.fn() }));
vi.mock('../remote-upload.ts', () => ({ uploadRemoteFile: mocks.uploadRemoteFile }));

const PREVIOUS = '90000000-0000-4000-8000-000000000071';
const NEXT = '90000000-0000-4000-8000-000000000072';
const PREVIOUS_SESSION = 5;
const SESSION = 6;

const send = vi.fn();
const conn = { open: true, peer: 'host-1', send } as unknown as DataConnection;
const PREPARE: AnyProtocolMsg = {
  type: MSG.FILE_PREPARE,
  queueItemId: NEXT,
  name: 'next.wav',
  mime: 'audio/wav',
  size: 100,
  sessionId: SESSION,
  delivery: 'r2',
};
const UNAVAILABLE: AnyProtocolMsg = {
  type: MSG.REMOTE_FILE_UNAVAILABLE,
  queueItemId: NEXT,
  name: 'next.wav',
  sessionId: SESSION,
  delivery: 'r2',
  limited: true,
};
const PLAY: AnyProtocolMsg = { type: MSG.PLAY, time: 0, queueItemId: NEXT, name: 'next.wav' };
const PLAY_PRELOADED: AnyProtocolMsg = {
  type: MSG.PLAY_PRELOADED,
  queueItemId: NEXT,
  name: 'next.wav',
};

const lifecycle = () => getState('playback.lifecycle');
const requests = () =>
  send.mock.calls.filter(([message]) => message.type === MSG.REQUEST_CURRENT_FILE).length;

function item(queueItemId: string, name: string) {
  return { queueItemId, name, type: 'file' as const, videoId: null, playlistId: null };
}

function joinAsGuest(): void {
  resetState();
  setState('network.hostConn', conn);
  setState('network.connectionType', 'local');
  setState('playlist.items', [item(PREVIOUS, 'previous.wav'), item(NEXT, 'next.wav')]);
  setState('playlist.currentQueueItemId', PREVIOUS);
  // The previous track came straight from the host.
  setState('transfer.localSessionId', PREVIOUS_SESSION);
}

/** The message a host really sends once its upload has run for a minute. */
async function renewalFromUploadingHost(): Promise<AnyProtocolMsg> {
  resetState();
  const file = new File([new Uint8Array(100)], 'next.wav', { type: 'audio/wav' });
  const guestConn = { open: true, peer: 'guest-1', send: vi.fn() };
  const guest = { id: 'guest-1', conn: guestConn, status: 'connected', connectionType: 'remote' };
  setState('network.connectedPeers', [guest as unknown as ConnectedPeer]);
  setState('playlist.items', [{ ...item(NEXT, file.name), file }]);
  setState('playlist.currentQueueItemId', NEXT);
  let endUpload!: (reason: Error) => void;
  mocks.uploadRemoteFile.mockReturnValue(new Promise((_, reject) => (endUpload = reject)));
  const share = shareRemoteFileIfNeeded(file, SESSION, undefined, { queueItemId: NEXT });
  await vi.advanceTimersByTimeAsync(60_000);
  mocks.uploadRemoteFile.mock.lastCall![3].onUploadProgress(0.5);
  endUpload(new Error('REMOTE_SHARE_ABORTED'));
  await share;
  expect(guestConn.send).toHaveBeenCalledOnce();
  return guestConn.send.mock.lastCall![0];
}

/** Everything a host sends from its failed upload to the start of the next one. */
async function messagesOfRetryingHost(): Promise<AnyProtocolMsg[]> {
  resetState();
  const file = new File([new Uint8Array(100)], 'next.wav', { type: 'audio/wav' });
  const guestConn = { open: true, peer: 'guest-1', send: vi.fn() };
  const guest = { id: 'guest-1', conn: guestConn, status: 'connected', connectionType: 'remote' };
  setState('network.connectedPeers', [guest as unknown as ConnectedPeer]);
  setState('playlist.items', [{ ...item(NEXT, file.name), file }]);
  setState('playlist.currentQueueItemId', NEXT);
  mocks.uploadRemoteFile.mockRejectedValue(new Error('REMOTE_SHARE_UPLOAD_NETWORK'));
  const failed = shareRemoteFileIfNeeded(file, SESSION, undefined, { queueItemId: NEXT });
  await vi.advanceTimersByTimeAsync(22_000);
  await failed;
  let endUpload!: (reason: Error) => void;
  mocks.uploadRemoteFile.mockReturnValue(new Promise((_, reject) => (endUpload = reject)));
  const again = shareRemoteFileIfNeeded(file, SESSION, undefined, { queueItemId: NEXT });
  const sent = guestConn.send.mock.calls
    .map(([message]) => message as AnyProtocolMsg)
    .filter(({ type }) => type === MSG.FILE_PREPARE || type === MSG.REMOTE_FILE_UNAVAILABLE);
  endUpload(new Error('REMOTE_SHARE_ABORTED'));
  await again;
  return sent;
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window, '__MUSIXQUARE_REMOTE_SHARE_ENDPOINT__', {
    configurable: true,
    value: 'http://127.0.0.1/share',
  });
  resetState();
  bus.clear();
  clearAllManagedTimers();
  resetInboundRateLimit('host-1');
  send.mockClear();
  initTransfer();
  initPreload();
  initPlayback();
  initRemoteShare();
  joinAsGuest();
});

afterEach(() => {
  cancelRemoteShareWait('test-cleanup');
  clearAllManagedTimers();
  bus.clear();
  Reflect.deleteProperty(window, '__MUSIXQUARE_REMOTE_SHARE_ENDPOINT__');
  vi.useRealTimers();
});

it('ends the wait that a preloaded track change opened under the previous session', async () => {
  await handleData(PREPARE, conn);
  await handleData(PLAY_PRELOADED, conn);
  await handleData(PLAY, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);

  await handleData(UNAVAILABLE, conn);

  expect(lifecycle()).toBe(PLAYBACK_STATE.FAILED);
  expect(getState('share.remote').download.status).toBe('error');
});

it('does not wait again for the repeated prepare of a transfer that already failed', async () => {
  await handleData(PREPARE, conn);
  await handleData(UNAVAILABLE, conn);
  await handleData(PREPARE, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.FAILED);

  // The next PLAY asks the host once more, and a second failure ends that wait too.
  await handleData(PLAY, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
  expect(requests()).toBe(1);
  await handleData(UNAVAILABLE, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.FAILED);
});

it('waits again when the host says that its upload of the failed transfer moves forward', async () => {
  const renewal = await renewalFromUploadingHost();
  joinAsGuest();
  await handleData(PREPARE, conn);
  await handleData(UNAVAILABLE, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.FAILED);

  await handleData(renewal, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);

  // That upload can fail as well.
  await handleData(UNAVAILABLE, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.FAILED);
});

it('waits again as soon as the host uploads a failed track once more', async () => {
  const fromHost = await messagesOfRetryingHost();
  joinAsGuest();
  await handleData(PREPARE, conn);
  const [refusal, announcement, ...rest] = fromHost;
  expect(rest).toEqual([]);
  await handleData(refusal!, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.FAILED);
  expect(getState('share.remote').download.status).toBe('error');

  await handleData(announcement!, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
  expect(getState('playlist.currentQueueItemId')).toBe(NEXT);

  // The new upload can fail as well.
  await handleData(refusal!, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.FAILED);
});

it('waits for a new transfer of the same track after a failed one', async () => {
  await handleData(PREPARE, conn);
  await handleData(UNAVAILABLE, conn);
  await handleData({ ...PREPARE, sessionId: SESSION + 1 } as AnyProtocolMsg, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);

  // The late failure of the first transfer does not end the second wait.
  await handleData(UNAVAILABLE, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
});

it.each([
  ['while it still waits', false],
  ['after it heard of the failure', true],
])('takes the file from the host itself %s', async (_label, heardOfFailure) => {
  await handleData(PREPARE, conn);
  await handleData({ ...PLAY, time: 3 } as AnyProtocolMsg, conn);
  if (heardOfFailure) await handleData(UNAVAILABLE, conn);
  expect(getState('playback.pendingPlayTime')).toBe(3);

  // The guest is in the line first, then its turn comes.
  await handleData({ ...PREPARE, uploading: true } as AnyProtocolMsg, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.AWAITING_PRELOAD);
  // Two chunks, so that the first one does not start the decoder.
  const file = { ...PREPARE, size: CHUNK_SIZE + 100 } as AnyProtocolMsg & { delivery?: string };
  const { delivery: _delivery, ...direct } = file;
  await handleData(direct as AnyProtocolMsg, conn);
  await handleData({ ...direct, type: MSG.FILE_START, total: 2 } as AnyProtocolMsg, conn);
  expect(lifecycle()).toBe(PLAYBACK_STATE.DOWNLOADING);
  expect(getState('transfer.state')).toBe(TRANSFER_STATE.RECEIVING);
  expect(getState('playback.pendingPlayTime')).toBe(3);

  const chunk = { ...direct, type: MSG.FILE_CHUNK, total: 2, chunkIndex: 0 };
  await handleData({ ...chunk, chunk: new Uint8Array(CHUNK_SIZE) } as AnyProtocolMsg, conn);
  expect(getState('transfer.receivedCount')).toBe(1);

  // The wait for the upload is over and does not end in its timeout notice.
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  expect(getState('share.remote').download.error).not.toBe(t('share.remote.timeout'));
});
