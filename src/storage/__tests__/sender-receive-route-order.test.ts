/** @vitest-environment jsdom */
import { Buffer } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CHUNK_SIZE, MSG, PLAYBACK_STATE, TRANSFER_STATE } from '../../core/constants.ts';
import * as audioContext from '../../audio/context.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { handleData, resetInboundRateLimit } from '../../network/protocol.ts';
import { markQueueAuthorityReady } from '../../network/queue-authority.ts';
import { initGuestProtocolHandlers } from '../../network/guest.ts';
import { CloudflareDataConnection } from '../../network/transport/cloudflare-signaling.ts';
import { admitAcknowledgingPeer } from '../../network/transport/__tests__/fixtures/acknowledging-peer.ts';
import { canSendFileTo } from '../../network/peer-state.ts';

import {
  beginTrustedSystemAudioReception,
  endTrustedSystemAudioReception,
} from '../../network/system-audio-receive-slot.ts';
import { getCurrentAudioBuffer } from '../../player/_state.ts';
import { initPlayback } from '../../player/playback.ts';
import { finalizeGuestFile } from '../../player/decode.ts';
import {
  recordGuestFileDelivery,
  resetFileDeliveryPolicies,
  resolvePeerFileDelivery,
} from '../../share/file-delivery-policy.ts';
import { cancelRemoteShareWait } from '../../share/remote-share.ts';

import {
  initRecovery,
  resetRecoveryAuthority,
  sendRecoveryRequest,
} from '../../storage/recovery.ts';
import {
  cancelPreloadTransfer,
  initPreload,
  resetPreloadReceiveAuthority,
  unicastPreload,
} from '../../storage/preload.ts';
import {
  readStoredFile,
  resetAllStoredFiles,
  retainStoredFileAdmission,
  storedFileAdmissionStatsForTests,
} from '../../storage/storage.ts';
import { initTransfer, resetIncomingTransferAuthority } from '../../storage/transfer.ts';
import { ramContiguousCount, ramStats } from '../../storage/ramstore.ts';
import {
  broadcastFile,
  cancelOutgoingFileTransfers,
  sendFilePrepareByDelivery,
} from '../../storage/transfer-send.ts';
import type { ConnectedPeer, DataConnection } from '../../types/index.ts';

// Native audio output alone is stubbed; sender, binary codec, protocol authority,
// guest device-list receiver, lifecycle, receive buffer and RAM store are real imports.
vi.mock('../../player/decode.ts', async (original) => ({
  ...(await original<typeof import('../../player/decode.ts')>()),
  finalizeGuestFile: vi.fn(async () => {}),
}));
const A = '90000000-0000-4000-8000-000000000071';
const B = '90000000-0000-4000-8000-000000000072';
const SID = 71;
class Channel extends EventTarget {
  readyState = 'open';
  bufferedAmount = 0;
  binaryType = 'arraybuffer';
  sent: Array<string | ArrayBuffer> = [];
  constructor(readonly label: string) {
    super();
  }
  send(frame: string | ArrayBuffer) {
    this.sent.push(frame);
  }
  close() {
    this.readyState = 'closed';
  }
  deliver(data: string | ArrayBuffer) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}
function endpoint(id: string) {
  const transport = new CloudflareDataConnection(id);
  const pc = Object.assign(new EventTarget(), {
    connectionState: 'connected',
    iceConnectionState: 'connected',
  });
  const bulk = new Channel('musixquare-data'),
    control = new Channel('musixquare-control');
  // These application-ordering fixtures omit the already-settled room join.
  // RTC open alone must remain silent; explicitly cross the post-join boundary
  // before asserting the private hello separately from application frames.
  const flow = { hello: '' };
  transport.on('open', () => {
    expect(control.sent).toEqual([]);
    transport.startBulkFlowControl();
    flow.hello = control.sent.shift() as string;
    expect(JSON.parse(flow.hello)).toMatchObject({
      type: 'mxqr-bulk-flow',
      version: 1,
      kind: 'hello',
    });
  });
  transport.attach(pc as unknown as RTCPeerConnection, bulk as unknown as RTCDataChannel);
  transport.attach(pc as unknown as RTCPeerConnection, control as unknown as RTCDataChannel);
  return { transport, conn: transport as unknown as DataConnection, bulk, control, flow };
}

/** The receiver is created only after capture: a current peer's credit stands in for it. */
async function acknowledgeCapture(sender: ReturnType<typeof endpoint>): Promise<void> {
  await admitAcknowledgingPeer(sender.transport, sender.control, sender.flow.hello, () =>
    sender.control.sent.shift(),
  );
}
function item(queueItemId: string, file?: File) {
  return {
    queueItemId,
    name: file?.name ?? 'normal.bin',
    type: 'file' as const,
    file,
    videoId: null,
    playlistId: null,
  };
}
function reset(initialize = true) {
  cancelPreloadTransfer();
  cancelOutgoingFileTransfers();
  cancelRemoteShareWait('qa-cleanup');
  resetRecoveryAuthority();
  bus.clear();
  clearAllManagedTimers();
  resetState();
  resetAllStoredFiles();
  resetPreloadReceiveAuthority();
  resetIncomingTransferAuthority();
  resetFileDeliveryPolicies();
  resetInboundRateLimit('host');
  vi.mocked(finalizeGuestFile).mockClear();
  if (initialize) {
    initTransfer();
    initPreload();
    initPlayback();
    initGuestProtocolHandlers();
    initRecovery();
  }
}
beforeEach(() => {
  vi.useFakeTimers();
  reset();
});
afterEach(async () => {
  reset(false);
  await vi.advanceTimersByTimeAsync(0);
  clearAllManagedTimers();
  bus.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
async function capture(size: number, kind: 'main' | 'preload' = 'main', mime = 'audio/mpeg') {
  const bytes = Uint8Array.from({ length: size }, (_, i) => (i * 43 + 17) % 251);
  const file = new File([bytes], 'normal.bin', { type: mime });
  const qid = kind === 'main' ? A : B;
  setState('playlist.items', [
    item(A, kind === 'main' ? file : undefined),
    item(B, kind === 'preload' ? file : undefined),
  ]);
  setState('playlist.currentQueueItemId', A);
  const sender = endpoint('guest');
  await vi.advanceTimersByTimeAsync(0);
  await acknowledgeCapture(sender);
  const peer = {
    id: 'guest',
    conn: sender.conn,
    status: 'connected',
    connectionType: 'local',
    isDataTarget: true,
    preloadedQueueItemIds: new Set(),
    slot: 1,
    label: 'guest',
    isOp: false,
    joinOrder: 1,
    lastHeartbeat: 0,
  } as ConnectedPeer;
  setState('network.connectedPeers', [peer]);
  setState('network.activeHostConnByPeerId', new Map([['guest', sender.conn]]));
  const meta = {
    queueItemId: qid,
    indexHint: kind === 'main' ? 0 : 1,
    sessionId: SID,
    name: file.name,
    size,
    mime,
    total: Math.ceil(size / CHUNK_SIZE),
    blob: file,
  };
  if (kind === 'main') {
    setState('files.current', meta);
    setState('transfer.currentSessionId', SID);
    sendFilePrepareByDelivery(
      { type: MSG.FILE_PREPARE, queueItemId: qid, sessionId: SID, name: file.name, size, mime },
      SID,
    );
    const sending = broadcastFile(file, qid, SID);
    await vi.advanceTimersByTimeAsync(50);
    await sending;
  } else {
    setState('preload.ready', meta);
    setState('preload.activeTarget', meta);
    setState('preload.nextQueueItemId', B);
    const sending = unicastPreload(sender.conn, file, B, SID);
    await vi.advanceTimersByTimeAsync(50);
    await sending;
  }
  expect(sender.bulk.sent).toHaveLength(meta.total + 2);
  const start = sender.bulk.sent[0] as string;
  expect(JSON.parse(start).type).toBe(kind === 'main' ? MSG.FILE_START : MSG.PRELOAD_START);
  expect(sender.bulk.sent.slice(1, -1).every((frame) => frame instanceof ArrayBuffer)).toBe(true);
  expect(JSON.parse(sender.bulk.sent.at(-1) as string).type).toBe(
    kind === 'main' ? MSG.FILE_END : MSG.PRELOAD_END,
  );
  return { file, bytes, sender, peer, qid, kind, total: meta.total, start };
}
async function guest(trace: Awaited<ReturnType<typeof capture>>) {
  reset();
  setState('playlist.items', [item(A), item(B)]);
  setState('playlist.currentQueueItemId', A);
  const receiver = endpoint('host');
  await vi.advanceTimersByTimeAsync(0);
  setState('network.appRole', 'guest');
  setState('network.myId', 'guest');
  setState('network.connectionType', 'local');
  setState('network.hostConn', receiver.conn);
  markQueueAuthorityReady(receiver.conn);
  const deliveries: Promise<void>[] = [];
  receiver.transport.on('data', (frame) => deliveries.push(handleData(frame, receiver.conn)));
  const deliver = async (frame: string | ArrayBuffer, lane: 'control' | 'bulk') => {
    receiver[lane].deliver(frame);
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all(deliveries);
  };
  const deviceList = async (connectionType: 'local' | 'remote') => {
    // Valid standard projection, same authenticated host and exact guest id.
    trace.sender.conn.send({
      type: MSG.DEVICE_LIST_UPDATE,
      list: [
        {
          id: 'host',
          label: 'Host',
          status: 'connected',
          isHost: true,
          isOp: true,
          joinOrder: 0,
          devicePlatform: 'windows',
        },
        {
          id: 'guest',
          label: 'Guest',
          status: 'connected',
          isHost: false,
          isOp: false,
          connectionType,
          devicePlatform: 'android',
          joinOrder: 1,
        },
      ],
    });
    await deliver(trace.sender.control.sent.at(-1)!, 'control');
    expect(getState('network.connectionType')).toBe(connectionType);
  };
  return { receiver, deliver, deviceList };
}
async function assertBytes(trace: Awaited<ReturnType<typeof capture>>) {
  const stored = await readStoredFile(trace.qid, trace.file.name, trace.kind === 'preload', SID);
  expect(stored?.size).toBe(trace.file.size);
  // Compare every byte natively. Vitest's recursive TypedArray matcher walks
  // millions of indexed properties under coverage and can exhaust the test
  // deadline after a successful transfer.
  expect(Buffer.from(await stored!.arrayBuffer()).equals(Buffer.from(trace.bytes))).toBe(true);
}

// Exercise the real sender, codec and receiver with only channel delivery controlled.
for (const kind of ['main', 'preload'] as const) {
  for (const route of ['local', 'remote'] as const) {
    it(
      'normal sender ' + kind + ' after two chunks remains complete with ' + route + ' projection',
      async () => {
        const trace = await capture(2 * CHUNK_SIZE + 11, kind);
        const controls = [...trace.sender.control.sent];
        const reclassified = {
          ...trace.peer,
          connectionType: route,
          isDataTarget: route === 'local',
        };
        setState('network.connectedPeers', [reclassified]);
        expect(resolvePeerFileDelivery(reclassified, SID)).toBe('direct-local');
        expect(await canSendFileTo(trace.sender.conn, SID)).toBe(true);
        const g = await guest(trace);
        for (const frame of controls) await g.deliver(frame, 'control');
        // Actual current routing: START and the first two payload chunks all
        // arrive on the original ordered bulk lane.
        for (const frame of trace.sender.bulk.sent.slice(0, 3)) await g.deliver(frame, 'bulk');
        expect(ramContiguousCount(trace.qid, kind === 'preload', SID)).toBe(2);
        await g.deviceList(route);
        for (const frame of trace.sender.bulk.sent.slice(3)) await g.deliver(frame, 'bulk');
        expect(ramContiguousCount(trace.qid, kind === 'preload', SID)).toBe(3);
        await assertBytes(trace);
      },
    );
  }
}

it.each([0, 2])(
  'completes the file sent again after a system audio share that began after %i chunks',
  async (received) => {
    const trace = await capture(2 * CHUNK_SIZE + 11);
    const controls = [...trace.sender.control.sent];
    const g = await guest(trace);
    if (received > 0) {
      for (const frame of controls) await g.deliver(frame, 'control');
      for (const frame of trace.sender.bulk.sent.slice(0, received + 1))
        await g.deliver(frame, 'bulk');
      expect(ramContiguousCount(trace.qid, false, SID)).toBe(received);
    }

    expect(beginTrustedSystemAudioReception('display', { deadline: 'route' })).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(ramContiguousCount(trace.qid, false, SID)).toBe(0);
    endTrustedSystemAudioReception();
    await handleData({ type: MSG.PAUSE, time: 0, queueItemId: A, reason: 'seek' }, g.receiver.conn);

    for (const frame of trace.sender.bulk.sent) await g.deliver(frame, 'bulk');
    await assertBytes(trace);
    expect(finalizeGuestFile).toHaveBeenCalledOnce();
  },
);

for (const chunks of [60, 64, 65]) {
  it(`admits ${chunks} preload chunks behind a legacy control START that arrives first`, async () => {
    const trace = await capture(chunks * CHUNK_SIZE, 'preload');
    // The new sender's START is captured on bulk, then replayed on the legacy
    // control lane ahead of its chunks.
    const headers = [...trace.sender.control.sent, trace.start];
    const g = await guest(trace);
    for (const frame of headers) await g.deliver(frame, 'control');
    for (const frame of trace.sender.bulk.sent.slice(1)) await g.deliver(frame, 'bulk');
    await assertBytes(trace);
  });

  // Survey OV-B04: only hosts before 8.11.23 (#410) sent PRELOAD_START on the
  // control lane, where their chunks could overtake it. Those chunks are no
  // longer held for a later START; that host's preload stalls and its
  // watchdog hands the track to the main lane.
  it(`drops ${chunks} preload chunks that overtake a legacy control START`, async () => {
    const trace = await capture(chunks * CHUNK_SIZE, 'preload');
    const headers = [...trace.sender.control.sent, trace.start];
    const g = await guest(trace);
    for (const frame of trace.sender.bulk.sent.slice(1)) await g.deliver(frame, 'bulk');
    for (const frame of headers) await g.deliver(frame, 'control');
    expect(getState('preload.sessionState').get(SID)).toMatchObject({
      nextExpectedChunk: 0,
      total: chunks,
      finalized: false,
    });
    expect(ramContiguousCount(trace.qid, true, SID)).toBe(0);
  });
}

it('retains ordinary partial direct-file recovery after the same connection becomes remote', async () => {
  const trace = await capture(2 * CHUNK_SIZE + 11);
  const headers = [...trace.sender.control.sent];
  const g = await guest(trace);
  for (const frame of headers) await g.deliver(frame, 'control');
  for (const frame of trace.sender.bulk.sent.slice(0, 3)) await g.deliver(frame, 'bulk');
  await g.deviceList('remote');
  sendRecoveryRequest();
  await vi.advanceTimersByTimeAsync(2001);
  const controls = g.receiver.control.sent.map(
    (frame) => JSON.parse(frame as string) as Record<string, unknown>,
  );
  expect(controls).toContainEqual(
    expect.objectContaining({
      type: MSG.REQUEST_DATA_RECOVERY,
      queueItemId: A,
      sessionId: SID,
      nextChunk: 2,
    }),
  );
  for (const frame of trace.sender.bulk.sent.slice(3)) await g.deliver(frame, 'bulk');
  await assertBytes(trace);
});

it('receives a preload that its host still sends directly after the connection became remote', async () => {
  const trace = await capture(2 * CHUNK_SIZE + 11, 'preload');
  const relabeled = { ...trace.peer, connectionType: 'remote' as const, isDataTarget: false };
  setState('network.connectedPeers', [relabeled]);
  expect(resolvePeerFileDelivery(relabeled, SID)).toBe('direct-local');

  const g = await guest(trace);
  await g.deviceList('remote');
  for (const frame of trace.sender.bulk.sent) await g.deliver(frame, 'bulk');

  await assertBytes(trace);
  expect(getState('preload.ready')).toMatchObject({ queueItemId: B, sessionId: SID });
});

it.each(['complete', 'in progress'] as const)(
  'keeps the selected preload (%s) when frames of the track before it arrive late',
  async (preload) => {
    const skipped = await capture(2 * CHUNK_SIZE + 11);
    const [prepare] = skipped.sender.control.sent;
    expect(JSON.parse(prepare as string).type).toBe(MSG.FILE_PREPARE);
    const g = await guest(skipped);
    await g.deliver(prepare!, 'control');
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    const total = 2;
    const host = g.receiver.conn;
    // The preload may be older than the transfer of the track the host skipped.
    const preloadSessionId = SID - 1;
    const identity = { queueItemId: B, sessionId: preloadSessionId };
    await handleData(
      { type: MSG.PRELOAD_START, ...identity, name: 'normal.bin', total, size: total * CHUNK_SIZE },
      host,
    );
    for (let chunkIndex = 0; chunkIndex < (preload === 'complete' ? total : 1); chunkIndex++) {
      const chunk = new Uint8Array(CHUNK_SIZE);
      await handleData({ type: MSG.PRELOAD_CHUNK, ...identity, chunkIndex, chunk }, host);
    }
    await vi.advanceTimersByTimeAsync(1);
    await handleData({ type: MSG.PLAY_PRELOADED, queueItemId: B, name: 'normal.bin' }, host);
    const selected = getState('playback.lifecycle');

    for (const frame of skipped.sender.bulk.sent) await g.deliver(frame, 'bulk');

    expect(getState('playlist.currentQueueItemId')).toBe(B);
    expect(getState('playback.lifecycle')).toBe(selected);
    expect(getState('transfer.state')).not.toBe(TRANSFER_STATE.RECEIVING);
    expect(ramContiguousCount(A, false, SID)).toBe(0);

    // The host can still send the selected track itself, and select the other again.
    const again = JSON.parse(prepare as string) as Record<string, unknown>;
    await handleData({ ...again, sessionId: SID + 1 }, host);
    expect(getState('playlist.currentQueueItemId')).toBe(A);
  },
);

/** The guest received the whole file and still holds it, as its current file or as its next one. */
async function holdReceivedFile(
  trace: Awaited<ReturnType<typeof capture>>,
  g: Awaited<ReturnType<typeof guest>>,
) {
  for (const frame of trace.sender.control.sent) await g.deliver(frame, 'control');
  for (const frame of trace.sender.bulk.sent) await g.deliver(frame, 'bulk');
  const identity = { queueItemId: trace.qid, name: trace.file.name };
  if (trace.kind === 'main') {
    const blob = (await readStoredFile(trace.qid, trace.file.name, false, SID))!;
    expect(retainStoredFileAdmission(trace.qid, trace.file.name, false, SID, blob)).toBe(true);
    setState('files.current', {
      ...identity,
      indexHint: 0,
      sessionId: SID,
      size: blob.size,
      mime: blob.type,
      blob,
    });
    // The room was on another track in between.
    setState('playlist.currentQueueItemId', B);
    setState('playback.lifecycle', PLAYBACK_STATE.IDLE);
  }
  const held = getState(trace.kind === 'main' ? 'files.current' : 'preload.ready')!;
  expect(held.sessionId).toBe(SID);
  g.receiver.control.sent.length = 0;
  return { identity, held };
}

it.each(['main', 'preload'] as const)(
  'plays the held %s copy for a new session and takes none of its bytes again',
  async (kind) => {
    // The decode never ends: only what the guest receives and keeps matters here.
    vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
      state: 'suspended',
      sampleRate: 48_000,
      decodeAudioData: () => new Promise(() => {}),
    } as unknown as AudioContext);
    const trace = await capture(2 * CHUNK_SIZE + 11, kind);
    const g = await guest(trace);
    const { identity, held } = await holdReceivedFile(trace, g);

    const { size, type: mime } = trace.file;
    const sessionId = SID + 4;
    const total = trace.total;
    const resend = [
      { type: MSG.FILE_PREPARE, ...identity, sessionId, size, mime },
      { type: MSG.FILE_PREPARE, ...identity, sessionId, size, mime },
      { type: MSG.FILE_START, ...identity, sessionId, size, mime, total },
      {
        type: MSG.FILE_CHUNK,
        ...identity,
        sessionId,
        size,
        mime,
        total,
        chunkIndex: 0,
        chunk: trace.bytes.slice(0, CHUNK_SIZE),
      },
    ];
    for (const frame of resend) await handleData(frame, g.receiver.conn);

    expect(getState('playlist.currentQueueItemId')).toBe(trace.qid);
    expect(getState('files.current')).toMatchObject({ ...identity, sessionId, blob: held.blob });
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.DECODING);
    expect(getState('transfer.state')).not.toBe(TRANSFER_STATE.RECEIVING);
    expect(ramContiguousCount(trace.qid, false, sessionId)).toBe(0);
    const answers = g.receiver.control.sent.map(
      (frame) => JSON.parse(frame as string) as Record<string, unknown>,
    );
    expect(answers.filter(({ type }) => type === MSG.PRELOAD_ACK)).toEqual([
      { type: MSG.PRELOAD_ACK, queueItemId: trace.qid, sessionId },
    ]);
    expect(storedFileAdmissionStatsForTests()).toEqual([
      expect.objectContaining({ queueItemId: trace.qid, isPreload: false, sessionId }),
    ]);
    expect(ramStats()).toMatchObject({ mainBytes: 0, preloadBytes: 0 });
  },
);

it.each([
  ['main', MSG.FILE_PREPARE],
  ['preload', MSG.FILE_PREPARE],
  ['preload', MSG.PLAY_PRELOADED],
] as const)(
  'plays the held %s copy when a newer session follows %s during the decode',
  async (kind, first) => {
    const decodes: Array<(buffer: AudioBuffer) => void> = [];
    vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
      state: 'suspended',
      sampleRate: 48_000,
      decodeAudioData: () => new Promise<AudioBuffer>((resolve) => decodes.push(resolve)),
    } as unknown as AudioContext);
    const trace = await capture(2 * CHUNK_SIZE + 11, kind);
    const g = await guest(trace);
    const { identity, held } = await holdReceivedFile(trace, g);
    const { size, type: mime } = trace.file;
    const prepare = { type: MSG.FILE_PREPARE, ...identity, size, mime };
    const select =
      first === MSG.FILE_PREPARE
        ? { ...prepare, sessionId: SID + 4 }
        : { type: first, ...identity };

    await handleData(select, g.receiver.conn);
    await vi.waitFor(() => expect(decodes).toHaveLength(1));
    // The host selects the same track once more before this device has decoded it.
    const again = { ...prepare, sessionId: SID + 5 };
    await handleData(again, g.receiver.conn);
    await handleData(again, g.receiver.conn);
    await vi.waitFor(() => expect(decodes).toHaveLength(2));
    const buffers = decodes.map((resolve) => {
      const buffer = { duration: 1, length: 48_000, sampleRate: 48_000, numberOfChannels: 2 };
      resolve(buffer as AudioBuffer);
      return buffer;
    });
    await vi.advanceTimersByTimeAsync(1);

    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.READY);
    expect(getCurrentAudioBuffer()).toBe(buffers[1]);
    expect(getState('files.current')).toMatchObject({
      ...identity,
      sessionId: SID + 5,
      blob: held.blob,
    });
    expect(decodes).toHaveLength(2);
  },
);

it('refuses direct preload bytes of a session that its host delivers through remote share', async () => {
  const trace = await capture(2 * CHUNK_SIZE + 11, 'preload');
  const g = await guest(trace);
  recordGuestFileDelivery(B, SID, 'r2');
  for (const frame of trace.sender.bulk.sent) await g.deliver(frame, 'bulk');

  expect(getState('preload.sessionState').has(SID)).toBe(false);
  expect(getState('preload.ready')).toBeNull();
});
