/** @vitest-environment jsdom */
// The host of a room with more than eight participants on its own network, whose
// upload fails: with the real route policy, senders and recovery handler.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHUNK_SIZE, MSG, REMOTE_SHARE_MAX_BYTES } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { t } from '../../i18n/index.ts';
import { handleData, resetInboundRateLimit } from '../../network/protocol.ts';
import { initRecovery } from '../../storage/recovery.ts';
import { completeHeldFileTransfer } from '../../storage/transfer-send.ts';
import type {
  AnyProtocolMsg,
  ConnectedPeer,
  DataConnection,
  RemoteFileSharePayload,
} from '../../types/index.ts';
import { initRemoteShare, shareRemoteFileIfNeeded } from '../remote-share.ts';

const mocks = vi.hoisted(() => ({
  uploadRemoteFile: vi.fn(),
  showDialog: vi.fn(),
  showToast: vi.fn(),
}));
vi.mock('../remote-upload.ts', () => ({ uploadRemoteFile: mocks.uploadRemoteFile }));
vi.mock('../../ui/dialog.ts', () => ({ showDialog: mocks.showDialog }));
vi.mock('../../ui/toast.ts', () => ({
  showLoader: vi.fn(),
  showToast: mocks.showToast,
  updateLoader: vi.fn(),
}));

const TRACK = '90000000-0000-4000-8000-000000000081';
const NEXT = '90000000-0000-4000-8000-000000000082';
const SESSION = 7;
const QUOTA = new Error('REMOTE_SHARE_SESSION_HTTP_409');
const LIMIT = new Error('REMOTE_SHARE_SESSION_HTTP_429');
const REFUSED = new Error('REMOTE_SHARE_SESSION_HTTP_403');
const NETWORK = new Error('REMOTE_SHARE_UPLOAD_NETWORK');

type Guest = ConnectedPeer & { sent: AnyProtocolMsg[]; channel: { bufferedAmount: number } };

/** A guest whose channel takes one chunk each time a test empties it. */
function guest(index: number, connectionType: 'local' | 'remote' = 'local'): Guest {
  const id = `guest-${index}`;
  const sent: AnyProtocolMsg[] = [];
  const channel = { readyState: 'open', bufferedAmount: 1_000_000, bufferedAmountLowThreshold: 0 };
  const conn = {
    open: true,
    peer: id,
    dataChannel: channel,
    send: (message: AnyProtocolMsg) => {
      if (message.type === MSG.FILE_CHUNK) channel.bufferedAmount = 1_000_000;
      sent.push(message);
    },
  };
  return {
    id,
    slot: index,
    label: id,
    conn: conn as unknown as DataConnection,
    isOp: false,
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: connectionType === 'local',
    joinOrder: index,
    connectionType,
    lastHeartbeat: 0,
    sent,
    channel,
  };
}

const kinds = (peer: Guest) =>
  peer.sent
    .map((message) => {
      const { type, uploading } = message as { type: string; uploading?: boolean };
      return uploading ? 'wait' : type;
    })
    .filter((type) => type !== MSG.FILE_CHUNK && type !== MSG.CHAT_SYSTEM);
const DIRECT = [MSG.FILE_PREPARE, MSG.FILE_START];
const streaming = (guests: Guest[]) =>
  guests.filter((peer) => kinds(peer).includes(MSG.FILE_START)).map((peer) => peer.id);

let file: File;
let guests: Guest[];

function room(...peers: Guest[]): void {
  guests = peers;
  setState('network.connectedPeers', peers);
  setState(
    'network.activeHostConnByPeerId',
    new Map(peers.map((peer) => [peer.id, peer.conn as DataConnection])),
  );
  for (const peer of peers) resetInboundRateLimit(peer.id);
}

function play(current: File): void {
  file = current;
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
}

const share = (target?: Guest) =>
  shareRemoteFileIfNeeded(file, SESSION, target?.conn ?? undefined, { queueItemId: TRACK });

function descriptor(): RemoteFileSharePayload {
  return {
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
}

const tick = (ms = 600) => vi.advanceTimersByTimeAsync(ms);
async function askForFile(peer: Guest): Promise<void> {
  const request = { queueItemId: TRACK, requestId: 1, sessionId: SESSION, name: file.name };
  await handleData(
    { type: MSG.REQUEST_CURRENT_FILE, ...request } as AnyProtocolMsg,
    peer.conn as DataConnection,
  );
  await tick(0);
}
const locals = (count: number) => Array.from({ length: count }, (_, index) => guest(index + 1));
const toldMissing = () =>
  guests.filter((peer) => kinds(peer).includes(MSG.REMOTE_FILE_UNAVAILABLE)).map((peer) => peer.id);
const chatLines = () =>
  guests.flatMap((peer) => peer.sent.filter(({ type }) => type === MSG.CHAT_SYSTEM));
const hostNotices = () => mocks.showToast.mock.calls.map(([message]) => String(message));

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window, '__MUSIXQUARE_REMOTE_SHARE_ENDPOINT__', {
    configurable: true,
    value: 'http://127.0.0.1/share',
  });
  resetState();
  bus.clear();
  clearAllManagedTimers();
  vi.clearAllMocks();
  mocks.showDialog.mockResolvedValue({ action: 'close' });
  initRemoteShare();
  initRecovery();
  bus.emit('state:network.sessionCode', null, 'network.sessionCode');
  setState('network.appRole', 'host');
  play(new File(['aaaa'], 'track.wav', { type: 'audio/wav' }));
});

afterEach(async () => {
  setState('playlist.currentQueueItemId', null);
  await tick(60_000);
  bus.clear();
  clearAllManagedTimers();
  Reflect.deleteProperty(window, '__MUSIXQUARE_REMOTE_SHARE_ENDPOINT__');
  vi.useRealTimers();
});

describe('a file whose upload failed for good', () => {
  it('goes directly to eight local guests at a time, and remote guests hear of the failure', async () => {
    room(...locals(10), guest(11, 'remote'));
    mocks.uploadRemoteFile.mockRejectedValue(QUOTA);
    await share();

    expect(streaming(guests)).toEqual(guests.slice(0, 8).map((peer) => peer.id));
    expect(kinds(guests[0]!)).toEqual(DIRECT);
    expect(guests[0]!.sent[0]).not.toHaveProperty('delivery');
    expect(kinds(guests[8]!)).toEqual(['wait']);
    expect(kinds(guests[9]!)).toEqual(['wait']);
    expect(kinds(guests[10]!)).toContain(MSG.REMOTE_FILE_UNAVAILABLE);

    await tick(20_000);
    expect(streaming(guests)).toHaveLength(8);
    guests[3]!.channel.bufferedAmount = 0;
    await tick(1_500);
    expect(kinds(guests[3]!)).toEqual([...DIRECT, MSG.FILE_END]);
    expect(streaming(guests)).toHaveLength(9);
    expect(kinds(guests[8]!)).toEqual(['wait', ...DIRECT]);
    expect(kinds(guests[9]!)).toEqual(['wait']);
  });

  it('keeps the wait of the others alive while the line is long', async () => {
    play(new File([new Uint8Array(CHUNK_SIZE * 5)], 'long.wav', { type: 'audio/wav' }));
    room(...locals(9));
    mocks.uploadRemoteFile.mockRejectedValue(QUOTA);
    await share();
    for (let chunk = 0; chunk < 4; chunk++) {
      await tick(20_000);
      for (const peer of guests.slice(0, 8)) peer.channel.bufferedAmount = 0;
    }
    expect(kinds(guests[8]!)).toEqual(['wait', 'wait']);
  });

  it('answers a waiting guest that asks again without another upload', async () => {
    room(...locals(9));
    mocks.uploadRemoteFile.mockRejectedValue(QUOTA);
    await share();
    await askForFile(guests[8]!);
    expect(kinds(guests[8]!)).toEqual(['wait', 'wait']);
    expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
  });

  it('gives the rest of the line to a later upload that works', async () => {
    room(...locals(9));
    mocks.uploadRemoteFile.mockRejectedValueOnce(QUOTA);
    await share();
    const late = guest(12);
    room(...guests, late);
    mocks.uploadRemoteFile.mockResolvedValue(descriptor());
    await share(late);

    expect(kinds(guests[8]!)).toEqual(['wait', MSG.REMOTE_FILE_SHARE]);
    expect(kinds(late)).toEqual([MSG.REMOTE_FILE_SHARE]);
    guests[0]!.channel.bufferedAmount = 0;
    await tick(5_000);
    expect(streaming(guests)).toHaveLength(8);
  });

  it('stops with the track', async () => {
    room(...locals(9));
    mocks.uploadRemoteFile.mockRejectedValue(QUOTA);
    await share();
    setState('playlist.currentQueueItemId', NEXT);
    for (const peer of guests) peer.channel.bufferedAmount = 0;
    await tick(5_000);
    expect(kinds(guests[0]!)).toEqual(DIRECT);
    expect(kinds(guests[8]!)).toEqual(['wait']);
  });

  it('is silent during the demo and goes on for a guest that asks again after it', async () => {
    room(...locals(9));
    mocks.uploadRemoteFile.mockRejectedValue(QUOTA);
    await share();
    setState('demo.active', true);
    for (const peer of guests) peer.channel.bufferedAmount = 0;
    await tick(70_000);
    expect(kinds(guests[0]!)).toEqual(DIRECT);
    expect(kinds(guests[8]!)).toEqual(['wait']);

    setState('demo.active', false);
    for (const peer of guests) peer.sent.length = 0;
    await askForFile(guests[8]!);
    expect(streaming(guests)).toEqual(['guest-9']);
  });

  it('ends with a failure notice for a guest that left the network while it waited', async () => {
    room(...locals(9));
    mocks.uploadRemoteFile.mockRejectedValue(QUOTA);
    await share();
    room(...guests.slice(0, 8), { ...guests[8]!, connectionType: 'remote' });
    await tick();
    expect(kinds(guests[8]!)).toEqual(['wait', MSG.REMOTE_FILE_UNAVAILABLE]);
  });

  it('is not sent to a guest that already got the uploaded file, until that guest asks', async () => {
    room(...locals(9));
    mocks.uploadRemoteFile.mockResolvedValueOnce(descriptor());
    await share();
    await tick(3_600_000);
    for (const peer of guests) peer.sent.length = 0;

    mocks.uploadRemoteFile.mockRejectedValue(QUOTA);
    await share();
    expect(streaming(guests)).toEqual([]);

    await askForFile(guests[4]!);
    expect(streaming(guests)).toEqual(['guest-5']);
  });

  it('is also how a file over the upload limit reaches them', async () => {
    const large = new File(['aaaa'], 'large.wav', { type: 'audio/wav' });
    Object.defineProperty(large, 'size', { value: REMOTE_SHARE_MAX_BYTES + 1 });
    play(large);
    room(...locals(9));
    await share();
    expect(streaming(guests)).toHaveLength(8);
    expect(kinds(guests[8]!)).toEqual(['wait']);
    expect(mocks.uploadRemoteFile).not.toHaveBeenCalled();
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  describe('and what the host hears of it', () => {
    const limitNotice = () => t('share.remote.upload_limited');

    /** An upload for the room that the server refuses after these guests asked for it too. */
    async function failWhileTheyAsk(...asking: Guest[]): Promise<void> {
      let refuse!: () => void;
      mocks.uploadRemoteFile.mockImplementation(
        () => new Promise((_resolve, reject) => (refuse = () => reject(LIMIT))),
      );
      const calls = [share(), ...asking.map((peer) => share(peer))];
      await tick(0);
      refuse();
      await Promise.all(calls);
      expect(mocks.uploadRemoteFile).toHaveBeenCalledOnce();
    }

    it.each([QUOTA, LIMIT, REFUSED])(
      'is no failure when everybody gets the file directly (%s)',
      async (refusal) => {
        room(...locals(9));
        mocks.uploadRemoteFile.mockRejectedValue(refusal);
        await share();
        expect(streaming(guests)).toHaveLength(8);
        expect(kinds(guests[8]!)).toEqual(['wait']);
        expect(hostNotices()).toEqual([t('share.remote.uploading')]);
        expect(getState('share.remote').upload.status).toBe('idle');
        expect(chatLines()).toEqual([]);
      },
    );

    it('is no failure either when one of them asked for the file during the upload', async () => {
      room(...locals(9));
      await failWhileTheyAsk(guests[0]!);
      expect(streaming(guests)).toHaveLength(8);
      expect(hostNotices()).toEqual([t('share.remote.uploading')]);
      expect(getState('share.remote').upload.status).toBe('idle');
    });

    it('is the failure while a remote guest lacks the file, whoever asked last', async () => {
      room(...locals(9), guest(10, 'remote'));
      await failWhileTheyAsk(guests[8]!);
      expect(streaming(guests)).toHaveLength(8);
      expect(toldMissing()).toEqual(['guest-10']);
      expect(hostNotices()).toEqual([t('share.remote.uploading'), limitNotice()]);
      expect(getState('share.remote').upload.status).toBe('error');
    });

    it('is no failure when the others have the file from an earlier upload', async () => {
      room(...locals(9));
      mocks.uploadRemoteFile.mockResolvedValueOnce(descriptor());
      await share();
      await tick(3_600_000);
      room(...guests, guest(10));
      for (const peer of guests) peer.sent.length = 0;
      mocks.showToast.mockClear();

      mocks.uploadRemoteFile.mockRejectedValue(LIMIT);
      await share();
      expect(streaming(guests)).toEqual(['guest-10']);
      expect(toldMissing()).toEqual([]);
      expect(chatLines()).toEqual([]);
      expect(hostNotices()).toEqual([t('share.remote.uploading')]);
    });

    it.each([
      { refusal: LIMIT, questions: 0, notices: 1 },
      { refusal: NETWORK, questions: 1, notices: 0 },
    ])(
      'is the failure for a guest that cannot open the copy it reported ($refusal.message)',
      async ({ refusal, questions, notices }) => {
        room(guest(1, 'remote'), guest(2, 'remote'));
        setState('transfer.currentSessionId', SESSION);
        for (const { conn } of guests) completeHeldFileTransfer(conn!, TRACK, SESSION);
        mocks.uploadRemoteFile.mockRejectedValue(refusal);
        const start = share();
        await tick(22_000);
        await start;
        expect(toldMissing()).toEqual([]);
        expect(mocks.showDialog).not.toHaveBeenCalled();

        await askForFile(guests[0]!);
        await tick(22_000);
        expect(toldMissing()).toEqual(['guest-1']);
        expect(mocks.showDialog).toHaveBeenCalledTimes(questions);
        expect(hostNotices().filter((notice) => notice === limitNotice())).toHaveLength(notices);
      },
    );
  });
});

describe('a file whose upload may still be tried again', () => {
  async function failWithQuestion(): Promise<(action: string) => Promise<void>> {
    let answer!: (action: string) => void;
    mocks.showDialog.mockImplementation(
      () => new Promise((resolve) => (answer = (action) => resolve({ action }))),
    );
    room(...locals(9));
    mocks.uploadRemoteFile.mockRejectedValue(NETWORK);
    const result = share();
    await tick(22_000);
    await result;
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(streaming(guests)).toEqual([]);
    for (const peer of guests) peer.sent.length = 0;
    return async (action) => {
      answer(action);
      await tick(0);
    };
  }

  it.each(['close', 'superseded'])(
    'goes directly once the question ends with %s',
    async (action) => {
      const answer = await failWithQuestion();
      await tick(30_000);
      expect(streaming(guests)).toEqual([]);
      await answer(action);
      expect(streaming(guests)).toHaveLength(8);
      expect(kinds(guests[8]!)).toEqual(['wait']);

      // The question is not asked again for this track, so a late guest gets it at once.
      const late = guest(12);
      room(...guests, late);
      const result = share(late);
      await tick(22_000);
      await result;
      expect(mocks.showDialog).toHaveBeenCalledOnce();
      expect(kinds(late)[0]).toBe('wait');
      // The host already answered for this track, and nobody goes without it.
      expect(hostNotices().filter((notice) => notice !== t('share.remote.uploading'))).toEqual([]);
    },
  );

  it('is not sent directly when the new try works', async () => {
    const answer = await failWithQuestion();
    mocks.uploadRemoteFile.mockResolvedValue(descriptor());
    await answer('ok');
    await tick(5_000);
    // They hear of the new try at once, then get its address.
    expect(guests.map(kinds)).toEqual(guests.map(() => ['wait', MSG.REMOTE_FILE_SHARE]));
  });

  it('does not come back when the track changed under the question', async () => {
    const answer = await failWithQuestion();
    setState('playlist.currentQueueItemId', NEXT);
    await answer('close');
    await tick(5_000);
    expect(streaming(guests)).toEqual([]);
    expect(getState('playlist.currentQueueItemId')).toBe(NEXT);
  });
});
