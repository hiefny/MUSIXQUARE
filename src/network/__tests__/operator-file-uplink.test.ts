/**
 * @vitest-environment jsdom
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { CHUNK_SIZE, MSG } from '../../core/constants.ts';
import { resetState, setState } from '../../core/state.ts';
import {
  getActivePlaylistSlot,
  resetPlaylistSlots,
  swapActivePlaylist,
} from '../../player/playlist-slots.ts';
import type {
  ConnectedPeer,
  DataConnection,
  StandardOperatorFileUplinkProgress,
} from '../../types/index.ts';
import type { FileNotAdded } from '../../ui/files-not-added.ts';
import { t } from '../../i18n/index.ts';
import { cancelProRoomUpload, getProRoomUploadRows } from '../../pro-room/active-upload-queue.ts';
import {
  getHostPresence,
  hostPresenceTimingForTests,
  initHostPresence,
  resetHostPresenceForTests,
} from '../host-presence.ts';
import { handleData, resetInboundRateLimit } from '../protocol.ts';
import { initStandardOperatorFileUplink } from '../operator-file-uplink.ts';
import { readUploadedOriginal, uploadStandardOperatorFiles } from '../operator-file-uplink-port.ts';
import { administratorCapabilities } from './__helpers__/administrator-capabilities.ts';

const hostStoppedAnswering = vi.hoisted(() => ({ value: false }));
vi.mock('../host-presence.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../host-presence.ts')>();
  const getHostPresence: typeof actual.getHostPresence = () =>
    hostStoppedAnswering.value ? 'unresponsive' : actual.getHostPresence();
  return { ...actual, getHostPresence };
});

/** The files that each window for files that were not added names. */
const windows = vi.hoisted((): { shown: (readonly FileNotAdded[])[] } => ({ shown: [] }));
vi.mock('../../ui/files-not-added.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../ui/files-not-added.ts')>();
  const showFilesNotAdded: typeof actual.showFilesNotAdded = async (files) => {
    windows.shown.push(files);
    return { action: 'ok' };
  };
  return { ...actual, showFilesNotAdded };
});

const REQUEST_ID = '10000000-0000-4000-8000-000000000001';
const SESSION_ID = '20000000-0000-4000-8000-000000000001';

function makeConnection(peer: string, onSend?: (message: Record<string, unknown>) => void) {
  const send = vi.fn((value: unknown) => onSend?.(value as Record<string, unknown>));
  const conn = {
    peer,
    open: true,
    send,
    close: vi.fn(),
    on: vi.fn(),
  } as unknown as DataConnection;
  return { conn, send };
}

function queueInboundData(
  data: Record<string, unknown>,
  conn: DataConnection,
  pending: Promise<void>[],
): void {
  queueMicrotask(() => {
    pending.push(handleData(data, conn));
  });
}

function makeConnectedPeer(conn: DataConnection, isOp = true): ConnectedPeer {
  return {
    id: conn.peer,
    slot: 1,
    label: conn.peer,
    conn,
    isOp,
    roomCapabilities: isOp ? administratorCapabilities() : [],
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: true,
    joinOrder: 1,
    connectionType: 'local',
    lastHeartbeat: Date.now(),
  };
}

function enterHost(connections: Array<{ conn: DataConnection; isOp?: boolean }>): void {
  const peers = connections.map(({ conn, isOp }) => makeConnectedPeer(conn, isOp ?? true));
  setState('network.appRole', 'host');
  setState('network.sessionCode', '123456');
  setState('network.hostConn', null);
  setState(
    'network.activeHostConnByPeerId',
    new Map(peers.map((peer) => [peer.id, peer.conn!] as const)),
  );
  setState('network.connectedPeers', peers);
}

function enterOperatorGuest(conn: DataConnection): void {
  setState('network.appRole', 'guest');
  setState('network.sessionCode', '123456');
  setState('network.hostConn', conn);
  setState('network.isOperator', true);
  setState('network.standardRoomCapabilities', ['asset.upload']);
}

function startMessage(size: number, overrides: Record<string, unknown> = {}) {
  return {
    type: MSG.OPERATOR_FILE_UPLOAD_START,
    requestId: REQUEST_ID,
    sessionId: SESSION_ID,
    name: 'admin.mp3',
    mime: 'audio/mpeg',
    size,
    total: Math.ceil(size / CHUNK_SIZE),
    ...overrides,
  };
}

function sentStatuses(send: ReturnType<typeof vi.fn>) {
  return send.mock.calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_STATUS);
}

function makeAcknowledgingUploadHost(
  peer: string,
  acknowledgeFinish: (message: Record<string, unknown>) => boolean = () => true,
) {
  const messages: Record<string, unknown>[] = [];
  const inboundDeliveries: Promise<void>[] = [];
  const { conn, send } = makeConnection(peer, (message) => {
    messages.push(message);
    if (
      message.type !== MSG.OPERATOR_FILE_UPLOAD_START &&
      message.type !== MSG.OPERATOR_FILE_UPLOAD_FINISH
    ) {
      return;
    }
    const start = messages.find(
      (candidate) =>
        candidate.type === MSG.OPERATOR_FILE_UPLOAD_START &&
        candidate.sessionId === message.sessionId,
    );
    const complete = message.type === MSG.OPERATOR_FILE_UPLOAD_FINISH;
    if (complete && !acknowledgeFinish(message)) return;
    queueInboundData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
        requestId: message.requestId,
        sessionId: message.sessionId,
        status: complete ? 'complete' : 'ready',
        loaded: complete ? start?.size : 0,
        total: start?.size,
        code: null,
      },
      conn,
      inboundDeliveries,
    );
  });
  return { conn, send, messages, inboundDeliveries };
}

beforeAll(() => {
  initStandardOperatorFileUplink();
});

beforeEach(() => {
  resetState();
  windows.shown = [];
});

afterEach(() => {
  // Drives the module's lifecycle cleanup without clearing its registered bus
  // listeners (the singleton is intentionally initialized only once).
  setState('network.appRole', 'idle');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('standard operator file uplink host receiver', () => {
  it('discards trailing upload frames after a room reset and admits a fresh session', async () => {
    const { conn, send } = makeConnection('admin-room-reset');
    enterHost([{ conn }]);
    const received = vi.fn((_file: File, acknowledge: (accepted: boolean) => void) => {
      acknowledge(true);
    });
    const off = bus.on('standard-room:operator-file-received', received);
    try {
      await handleData(startMessage(3), conn);
      setState('network.sessionCode', '654321');
      send.mockClear();
      await handleData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
          requestId: REQUEST_ID,
          sessionId: SESSION_ID,
          chunkIndex: 0,
          chunk: new Uint8Array([1, 2, 3]),
        },
        conn,
      );
      await handleData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_FINISH,
          requestId: REQUEST_ID,
          sessionId: SESSION_ID,
        },
        conn,
      );
      expect(received).not.toHaveBeenCalled();
      expect(sentStatuses(send)).toEqual([]);

      const freshSessionId = '20000000-0000-4000-8000-000000000099';
      await handleData(startMessage(1, { sessionId: freshSessionId, name: 'fresh.mp3' }), conn);
      await handleData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
          requestId: REQUEST_ID,
          sessionId: freshSessionId,
          chunkIndex: 0,
          chunk: new Uint8Array([4]),
        },
        conn,
      );
      await handleData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_FINISH,
          requestId: REQUEST_ID,
          sessionId: freshSessionId,
        },
        conn,
      );
      expect(received).toHaveBeenCalledTimes(1);
      expect(received.mock.calls[0]?.[0].name).toBe('fresh.mp3');
      expect(sentStatuses(send).at(-1)).toMatchObject({
        status: 'complete',
        sessionId: freshSessionId,
      });
    } finally {
      off();
    }
  });

  it('keeps strict metadata and own-key admission before reserving an upload', async () => {
    const { conn, send } = makeConnection('admin-metadata-boundaries');
    enterHost([{ conn }]);
    const invalid = [
      { name: 42 },
      { name: '' },
      { name: ' leading.mp3' },
      { name: 'path/file.mp3' },
      { name: 'path\\file.mp3' },
      { name: 'control\u001f.mp3' },
      { name: 'control\u007f.mp3' },
      { name: `${'a'.repeat(252)}.mp3` },
      { mime: null },
      { mime: '' },
      { mime: 'audio/mpeg ' },
      { mime: `audio/${'a'.repeat(123)}` },
    ];
    for (const fields of invalid) await handleData(startMessage(1, fields), conn);
    const inheritedName = startMessage(1) as Record<string, unknown>;
    delete inheritedName.name;
    Object.setPrototypeOf(inheritedName, { name: 'inherited.mp3' });
    await handleData(inheritedName, conn);
    expect(sentStatuses(send)).toEqual([]);

    // UTF-16 length and MIME limits retain their inclusive boundaries; the
    // parser must not normalize metadata into a different admission policy.
    await handleData(
      startMessage(1, {
        name: `🎵${'a'.repeat(249)}.mp3`,
        mime: `audio/${'a'.repeat(122)}`,
      }),
      conn,
    );
    expect(sentStatuses(send).at(-1)).toMatchObject({ status: 'ready', loaded: 0, total: 1 });
  });

  it('accepts real cross-realm buffers after rejecting unsupported and out-of-bounds chunks', async () => {
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);
    const foreign = iframe.contentWindow as unknown as {
      ArrayBuffer: new (length: number) => ArrayBuffer;
      Uint8Array: new (buffer: ArrayBuffer) => Uint8Array;
    };
    const chunk = new foreign.ArrayBuffer(3);
    new foreign.Uint8Array(chunk).set([4, 5, 6]);
    expect(chunk instanceof ArrayBuffer).toBe(false);
    const { conn, send } = makeConnection('admin-cross-realm');
    enterHost([{ conn }]);
    const received = vi.fn((_file: File, acknowledge: (accepted: boolean) => void) => {
      acknowledge(true);
    });
    const off = bus.on('standard-room:operator-file-received', received);
    try {
      await handleData(startMessage(3), conn);
      for (const candidate of [
        new DataView(new ArrayBuffer(3)),
        new Uint8Array(0),
        new Uint8Array(CHUNK_SIZE + 1),
        chunk,
      ]) {
        await handleData(
          {
            type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
            requestId: REQUEST_ID,
            sessionId: SESSION_ID,
            chunkIndex: 0,
            chunk: candidate,
          },
          conn,
        );
      }
      await handleData(
        { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId: SESSION_ID },
        conn,
      );
      expect(received).toHaveBeenCalledTimes(1);
      const file = received.mock.calls[0]![0];
      expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([4, 5, 6]);
      expect(sentStatuses(send).at(-1)).toMatchObject({ status: 'complete', loaded: 3, total: 3 });
    } finally {
      off();
      iframe.remove();
    }
  });

  it('appends only after strict full assembly and ACKs after synchronous commit', async () => {
    const order: string[] = [];
    const { conn, send } = makeConnection('admin-1', (message) => {
      if (message.type === MSG.OPERATOR_FILE_UPLOAD_STATUS && message.status === 'complete') {
        order.push('complete-ack');
      }
    });
    enterHost([{ conn }]);

    const receipt: { file: File | null } = { file: null };
    const off = bus.on('standard-room:operator-file-received', (file, acknowledge) => {
      order.push('playlist-commit');
      receipt.file = file;
      acknowledge(true);
    });

    await handleData(startMessage(3), conn);
    expect(receipt.file).toBeNull();
    expect(sentStatuses(send).at(-1)).toMatchObject({ status: 'ready', loaded: 0, total: 3 });

    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
        requestId: REQUEST_ID,
        sessionId: SESSION_ID,
        chunkIndex: 0,
        chunk: new Uint8Array([1, 2, 3]),
      },
      conn,
    );
    expect(receipt.file).toBeNull();

    await handleData(
      { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId: SESSION_ID },
      conn,
    );

    expect(receipt.file).not.toBeNull();
    if (!receipt.file) throw new Error('Expected the assembled operator upload');
    expect(receipt.file.name).toBe('admin.mp3');
    expect(receipt.file.type).toBe('audio/mpeg');
    expect([...new Uint8Array(await receipt.file.arrayBuffer())]).toEqual([1, 2, 3]);
    expect(order).toEqual(['playlist-commit', 'complete-ack']);
    expect(sentStatuses(send).at(-1)).toMatchObject({ status: 'complete', loaded: 3, total: 3 });
    off();
  });

  it('joins several hundred chunks in order from pieces the browser holds', async () => {
    const { conn, send } = makeConnection('admin-long');
    enterHost([{ conn }]);
    const receipt: { file: File | null } = { file: null };
    const off = bus.on('standard-room:operator-file-received', (file, acknowledge) => {
      receipt.file = file;
      acknowledge(true);
    });
    const NativeFile = File;
    let parts: readonly BlobPart[] = [];
    vi.stubGlobal(
      'File',
      class extends NativeFile {
        constructor(bits: BlobPart[], name: string, options?: FilePropertyBag) {
          super(bits, name, options);
          if (bits.length > 0) parts = [...bits];
        }
      },
    );
    onTestFinished(() => {
      vi.stubGlobal('File', NativeFile);
      off();
    });

    const total = 400;
    const size = (total - 1) * CHUNK_SIZE + 123;
    const byteAt = (index: number, offset: number): number => (index * 7 + offset * 31) % 251;
    await handleData(startMessage(size), conn);
    // The transport may use its buffer again as soon as a chunk is handed over.
    const inbound = new Uint8Array(CHUNK_SIZE);
    for (let chunkIndex = 0; chunkIndex < total; chunkIndex++) {
      const length = chunkIndex === total - 1 ? 123 : CHUNK_SIZE;
      for (let offset = 0; offset < length; offset++) inbound[offset] = byteAt(chunkIndex, offset);
      await handleData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
          requestId: REQUEST_ID,
          sessionId: SESSION_ID,
          chunkIndex,
          chunk: inbound.subarray(0, length),
        },
        conn,
      );
    }
    await handleData(
      { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId: SESSION_ID },
      conn,
    );

    expect(sentStatuses(send).at(-1)).toMatchObject({ status: 'complete', loaded: size });
    expect(parts).toHaveLength(total);
    expect(parts.every((part) => part instanceof Blob)).toBe(true);
    const bytes = new Uint8Array(await receipt.file!.arrayBuffer());
    expect(bytes.byteLength).toBe(size);
    expect(
      bytes.findIndex((byte, at) => byte !== byteAt(Math.floor(at / CHUNK_SIZE), at % CHUNK_SIZE)),
    ).toBe(-1);
  });

  it('rejects a FINISH that arrives before the last chunk as a protocol error', async () => {
    // Senders put FINISH on the ordered bulk channel behind every chunk, so a
    // FINISH ahead of the bytes is a broken stream, like an out-of-order chunk.
    const { conn, send } = makeConnection('admin-early-finish');
    enterHost([{ conn }]);
    const received = vi.fn((_file: File, acknowledge: (accepted: boolean) => void) => {
      acknowledge(true);
    });
    const off = bus.on('standard-room:operator-file-received', received);

    await handleData(startMessage(3), conn);
    send.mockClear();
    await handleData(
      { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId: SESSION_ID },
      conn,
    );

    expect(received).not.toHaveBeenCalled();
    expect(sentStatuses(send)).toEqual([
      expect.objectContaining({ status: 'rejected', code: 'protocol-error' }),
    ]);

    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
        requestId: REQUEST_ID,
        sessionId: SESSION_ID,
        chunkIndex: 0,
        chunk: new Uint8Array([1, 2, 3]),
      },
      conn,
    );

    expect(received).not.toHaveBeenCalled();
    expect(sentStatuses(send)).toHaveLength(1);
    off();
  });

  it('summarizes a negotiated multi-file batch once at its terminal frame', async () => {
    const { conn } = makeConnection('admin-batch');
    enterHost([{ conn }]);
    const additions: Array<{ conn: DataConnection; count: number; firstTitle?: string }> = [];
    const targetSlots: Array<number | undefined> = [];
    const offReceived = bus.on(
      'standard-room:operator-file-received',
      (_file, acknowledge, _source, _uploadId, targetSlot) => {
        targetSlots.push(targetSlot);
        acknowledge(true);
        // The room switches playlists while the batch is still arriving.
        swapActivePlaylist(2, []);
      },
    );
    const offAdded = bus.on('standard-room:operator-files-added', (source, count, firstTitle) => {
      additions.push({ conn: source, count, firstTitle });
    });

    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_BATCH_START,
        requestId: REQUEST_ID,
        fileCount: 2,
      },
      conn,
    );
    for (const [index, sessionId] of [
      SESSION_ID,
      '20000000-0000-4000-8000-000000000002',
    ].entries()) {
      await handleData(
        startMessage(1, {
          sessionId,
          name: `track-${index + 1}.mp3`,
        }),
        conn,
      );
      await handleData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
          requestId: REQUEST_ID,
          sessionId,
          chunkIndex: 0,
          chunk: new Uint8Array([index + 1]),
        },
        conn,
      );
      await handleData(
        { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId },
        conn,
      );
    }

    expect(additions).toEqual([]);
    const terminal = {
      type: MSG.OPERATOR_FILE_UPLOAD_BATCH_COMPLETE,
      requestId: REQUEST_ID,
      committedCount: 2,
    } as const;
    await handleData(terminal, conn);
    await handleData(terminal, conn);
    expect(additions).toEqual([{ conn, count: 2, firstTitle: 'track-1' }]);
    // Both files were added to the playlist that was active at the start.
    expect(getActivePlaylistSlot()).toBe(2);
    expect(targetSlots).toEqual([0, 0]);
    resetPlaylistSlots();
    offAdded();
    offReceived();
  });

  it('keeps the playlist of a selection made while a long file before it was still arriving', async () => {
    vi.useFakeTimers();
    onTestFinished(resetPlaylistSlots);
    const { conn } = makeConnection('admin-next-selection');
    const { conn: other } = makeConnection('admin-other');
    enterHost([{ conn }, { conn: other }]);
    const received: Array<[string, number | undefined]> = [];
    onTestFinished(
      bus.on('standard-room:operator-file-received', (file, acknowledge, _conn, _id, slot) => {
        received.push([file.name, slot]);
        acknowledge(true);
      }),
    );
    const announce = (requestId: string, source: DataConnection) =>
      handleData({ type: MSG.OPERATOR_FILE_UPLOAD_BATCH_START, requestId, fileCount: 1 }, source);
    const upload = async (requestId: string, sessionId: string, name: string, total: number) => {
      const ids = { requestId, sessionId };
      await handleData(startMessage(CHUNK_SIZE * total, { ...ids, name }), conn);
      for (let chunkIndex = 0; chunkIndex < total; chunkIndex += 1) {
        await vi.advanceTimersByTimeAsync(25_000);
        const chunk = new Uint8Array(CHUNK_SIZE);
        await handleData({ type: MSG.OPERATOR_FILE_UPLOAD_CHUNK, ...ids, chunkIndex, chunk }, conn);
      }
      await handleData({ type: MSG.OPERATOR_FILE_UPLOAD_FINISH, ...ids }, conn);
    };
    const next = { requestId: REQUEST_ID.replace(/1$/u, '2'), sessionId: SESSION_ID };

    await announce(REQUEST_ID, conn);
    await announce(next.requestId, conn);
    swapActivePlaylist(2, []);
    // More than ten minutes, after which the host forgets batches that ended without a word.
    await upload(REQUEST_ID, SESSION_ID.replace(/1$/u, '3'), 'long.mp3', 30);
    await announce(REQUEST_ID.replace(/1$/u, '4'), other);
    await upload(next.requestId, next.sessionId, 'next.mp3', 1);
    expect(received).toEqual([
      ['long.mp3', 0],
      ['next.mp3', 0],
    ]);
  });

  it('keeps pre-batch clients compatible with one notice per committed file', async () => {
    const { conn } = makeConnection('admin-legacy');
    enterHost([{ conn }]);
    const additions: number[] = [];
    const offReceived = bus.on('standard-room:operator-file-received', (_file, acknowledge) => {
      acknowledge(true);
    });
    const offAdded = bus.on('standard-room:operator-files-added', (_source, count) => {
      additions.push(count);
    });

    await handleData(startMessage(1), conn);
    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
        requestId: REQUEST_ID,
        sessionId: SESSION_ID,
        chunkIndex: 0,
        chunk: new Uint8Array([1]),
      },
      conn,
    );
    await handleData(
      { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId: SESSION_ID },
      conn,
    );

    expect(additions).toEqual([1]);
    offAdded();
    offReceived();
  });

  it('rejects instead of reporting success when the playlist does not acknowledge commit', async () => {
    const { conn, send } = makeConnection('admin-2');
    enterHost([{ conn }]);
    const off = bus.on('standard-room:operator-file-received', (_file, acknowledge) => {
      acknowledge(false);
    });

    await handleData(startMessage(1), conn);
    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
        requestId: REQUEST_ID,
        sessionId: SESSION_ID,
        chunkIndex: 0,
        chunk: new Uint8Array([7]),
      },
      conn,
    );
    await handleData(
      { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId: SESSION_ID },
      conn,
    );

    expect(sentStatuses(send).at(-1)).toMatchObject({
      status: 'rejected',
      code: 'upload-failed',
    });
    expect(sentStatuses(send).some((message) => message.status === 'complete')).toBe(false);
    off();
  });

  it('aborts an out-of-order stream before publishing any File', async () => {
    const { conn, send } = makeConnection('admin-3');
    enterHost([{ conn }]);
    const received = vi.fn();
    const off = bus.on('standard-room:operator-file-received', received);

    await handleData(startMessage(CHUNK_SIZE + 1), conn);
    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
        requestId: REQUEST_ID,
        sessionId: SESSION_ID,
        chunkIndex: 1,
        chunk: new Uint8Array([1]),
      },
      conn,
    );

    expect(received).not.toHaveBeenCalled();
    expect(sentStatuses(send).at(-1)).toMatchObject({
      status: 'rejected',
      code: 'protocol-error',
    });
    off();
  });

  it('revalidates the exact live operator connection and aborts immediately on revoke', async () => {
    const { conn, send } = makeConnection('admin-4');
    enterHost([{ conn }]);
    await handleData(startMessage(8), conn);

    setState('network.connectedPeers', [makeConnectedPeer(conn, false)]);

    expect(sentStatuses(send).at(-1)).toMatchObject({
      status: 'rejected',
      code: 'operator-revoked',
    });
  });

  it('reserves at most 200 MiB across all administrators and releases on abort', async () => {
    const first = makeConnection('admin-5');
    const second = makeConnection('admin-6');
    enterHost([{ conn: first.conn }, { conn: second.conn }]);
    const mib = 1024 * 1024;

    await handleData(startMessage(150 * mib), first.conn);
    await handleData(
      startMessage(60 * mib, {
        requestId: '30000000-0000-4000-8000-000000000001',
        sessionId: '40000000-0000-4000-8000-000000000001',
      }),
      second.conn,
    );
    expect(sentStatuses(second.send).at(-1)).toMatchObject({
      status: 'rejected',
      code: 'host-busy',
    });

    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_ABORT,
        requestId: REQUEST_ID,
        sessionId: SESSION_ID,
        reason: 'cancelled',
      },
      first.conn,
    );
    await handleData(
      startMessage(60 * mib, {
        requestId: '30000000-0000-4000-8000-000000000002',
        sessionId: '40000000-0000-4000-8000-000000000002',
      }),
      second.conn,
    );
    expect(sentStatuses(second.send).at(-1)).toMatchObject({ status: 'ready' });
  });

  it('replays a settled COMPLETE for duplicate FINISH and START without republishing', async () => {
    const { conn, send } = makeConnection('admin-replay');
    enterHost([{ conn }]);
    const received = vi.fn((_file: File, acknowledge: (accepted: boolean) => void) => {
      acknowledge(true);
    });
    const off = bus.on('standard-room:operator-file-received', received);

    await handleData(startMessage(1), conn);
    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
        requestId: REQUEST_ID,
        sessionId: SESSION_ID,
        chunkIndex: 0,
        chunk: new Uint8Array([1]),
      },
      conn,
    );
    await handleData(
      { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId: SESSION_ID },
      conn,
    );
    expect(received).toHaveBeenCalledTimes(1);

    send.mockClear();
    await handleData(
      { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId: SESSION_ID },
      conn,
    );
    await handleData(startMessage(1), conn);

    expect(received).toHaveBeenCalledTimes(1);
    expect(sentStatuses(send)).toEqual([
      expect.objectContaining({ status: 'complete', loaded: 1, total: 1 }),
      expect.objectContaining({ status: 'complete', loaded: 1, total: 1 }),
    ]);
    off();
  });

  it('releases bytes and the active slot when File assembly throws', async () => {
    const { conn, send } = makeConnection('admin-assembly-failure');
    enterHost([{ conn }]);

    await handleData(startMessage(1), conn);
    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
        requestId: REQUEST_ID,
        sessionId: SESSION_ID,
        chunkIndex: 0,
        chunk: new Uint8Array([1]),
      },
      conn,
    );

    const NativeFile = File;
    class ThrowingFile extends NativeFile {
      constructor(parts: BlobPart[], name: string, options?: FilePropertyBag) {
        if (parts.length > 0) throw new DOMException('out of memory', 'QuotaExceededError');
        super(parts, name, options);
      }
    }
    vi.stubGlobal('File', ThrowingFile);
    await handleData(
      { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId: SESSION_ID },
      conn,
    );
    vi.stubGlobal('File', NativeFile);

    expect(sentStatuses(send).at(-1)).toMatchObject({
      status: 'rejected',
      code: 'upload-failed',
    });

    await handleData(
      startMessage(1, {
        requestId: '30000000-0000-4000-8000-000000000003',
        sessionId: '40000000-0000-4000-8000-000000000003',
      }),
      conn,
    );
    expect(sentStatuses(send).at(-1)).toMatchObject({ status: 'ready' });
  });

  it('rejects a full queue before accepting any file bytes', async () => {
    const { conn, send } = makeConnection('admin-queue-full');
    enterHost([{ conn }]);
    setState(
      'playlist.items',
      Array.from({ length: 1000 }, () => ({}) as never),
    );

    await handleData(startMessage(1), conn);

    expect(sentStatuses(send).at(-1)).toMatchObject({
      status: 'rejected',
      loaded: 0,
      code: 'queue-full',
    });
  });

  it('does not exempt ordinary guests from the inbound chunk token bucket', async () => {
    const { conn, send } = makeConnection('ordinary-chunk-flood');
    enterHost([{ conn, isOp: false }]);
    resetInboundRateLimit(conn.peer);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);

    for (let index = 0; index < 60; index++) {
      await handleData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
          requestId: REQUEST_ID,
          sessionId: SESSION_ID,
          chunkIndex: index,
          chunk: new Uint8Array([1]),
        },
        conn,
      );
    }
    await handleData(startMessage(1), conn);

    expect(send).not.toHaveBeenCalled();
    now.mockRestore();
    resetInboundRateLimit(conn.peer);
  });

  it('reports received bytes in small steps, and every second on a slow connection', async () => {
    vi.useFakeTimers();
    const { conn, send } = makeConnection('admin-progress');
    enterHost([{ conn }]);
    const sendChunks = async (sessionId: string, count: number, gapMs: number) => {
      await handleData(startMessage(CHUNK_SIZE * 1600, { sessionId }), conn);
      send.mockClear();
      for (let chunkIndex = 0; chunkIndex < count; chunkIndex++) {
        await vi.advanceTimersByTimeAsync(gapMs);
        await handleData(
          {
            type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
            requestId: REQUEST_ID,
            sessionId,
            chunkIndex,
            chunk: new Uint8Array(CHUNK_SIZE),
          },
          conn,
        );
      }
      const reported = sentStatuses(send).map((status) => Number(status.loaded) / CHUNK_SIZE);
      await handleData(
        { type: MSG.OPERATOR_FILE_UPLOAD_ABORT, requestId: REQUEST_ID, sessionId, reason: 'x' },
        conn,
      );
      return reported;
    };

    // A 100 MiB file: every 16 chunks (1 MiB), and every chunk when each takes a second.
    expect(await sendChunks(SESSION_ID, 40, 1)).toEqual([16, 32]);
    expect(await sendChunks('20000000-0000-4000-8000-000000000002', 3, 1_000)).toEqual([1, 2, 3]);

    await handleData(
      startMessage(CHUNK_SIZE * 5, { sessionId: '20000000-0000-4000-8000-000000000003' }),
      conn,
    );
    send.mockClear();
    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
        requestId: REQUEST_ID,
        sessionId: '20000000-0000-4000-8000-000000000003',
        chunkIndex: 0,
        chunk: new Uint8Array(CHUNK_SIZE),
      },
      conn,
    );
    expect(sentStatuses(send)).toEqual([expect.objectContaining({ loaded: CHUNK_SIZE })]);
  });

  it('exempts only chunks for the exact active authorized upload session', async () => {
    const { conn, send } = makeConnection('authorized-chunk-stream');
    enterHost([{ conn }]);
    resetInboundRateLimit(conn.peer);
    const received = vi.fn((_file: File, acknowledge: (accepted: boolean) => void) => {
      acknowledge(true);
    });
    const off = bus.on('standard-room:operator-file-received', received);
    const chunk = new Uint8Array(CHUNK_SIZE);
    const chunkCount = 61;

    await handleData(startMessage(CHUNK_SIZE * chunkCount), conn);
    for (let index = 0; index < chunkCount; index++) {
      await handleData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_CHUNK,
          requestId: REQUEST_ID,
          sessionId: SESSION_ID,
          chunkIndex: index,
          chunk,
        },
        conn,
      );
    }
    await handleData(
      { type: MSG.OPERATOR_FILE_UPLOAD_FINISH, requestId: REQUEST_ID, sessionId: SESSION_ID },
      conn,
    );

    expect(received).toHaveBeenCalledTimes(1);
    expect(sentStatuses(send).at(-1)).toMatchObject({ status: 'complete' });
    off();
    resetInboundRateLimit(conn.peer);
  });
});

describe('standard operator file uplink sender', () => {
  it('ignores a late final ACK after revoke and permits a fresh upload after regrant', async () => {
    let finishReached!: (message: Record<string, unknown>) => void;
    const firstFinish = new Promise<Record<string, unknown>>((resolve) => {
      finishReached = resolve;
    });
    let holdComplete = true;
    const host = makeAcknowledgingUploadHost('host-late-final-ack', (message) => {
      if (!holdComplete) return true;
      finishReached(message);
      return false;
    });
    enterOperatorGuest(host.conn);
    const progress: StandardOperatorFileUplinkProgress[] = [];
    const off = bus.on('standard-room:operator-file-uplink-progress', (value) => {
      if (value.direction === 'send') progress.push(value);
    });
    const oldBatch = uploadStandardOperatorFiles([
      new File([new Uint8Array([1])], 'awaiting-ack.mp3', { type: 'audio/mpeg' }),
      new File([new Uint8Array([2])], 'cancelled-queued.mp3', { type: 'audio/mpeg' }),
    ]);
    try {
      const finish = await firstFinish;
      setState('network.isOperator', false);
      await oldBatch;
      setState('network.isOperator', true);
      await handleData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
          requestId: finish.requestId,
          sessionId: finish.sessionId,
          status: 'complete',
          loaded: 1,
          total: 1,
          code: null,
        },
        host.conn,
      );
      holdComplete = false;
      await uploadStandardOperatorFiles([
        new File([new Uint8Array([3])], 'after-regrant.mp3', { type: 'audio/mpeg' }),
      ]);
      await Promise.all(host.inboundDeliveries);
      expect(
        host.messages
          .filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START)
          .map((message) => message.name),
      ).toEqual(['awaiting-ack.mp3', 'after-regrant.mp3']);
      expect(
        progress.filter((value) => value.phase === 'complete').map((value) => value.fileName),
      ).toEqual(['after-regrant.mp3']);
      expect(
        progress.filter(
          (value) => value.fileName === 'awaiting-ack.mp3' && value.phase === 'aborted',
        ),
      ).toHaveLength(1);
      expect(
        host.messages.filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_BATCH_COMPLETE),
      ).toEqual([expect.objectContaining({ committedCount: 1 })]);
    } finally {
      off();
    }
  });

  it.each([
    { boundary: 'host replacement', readOutcome: 'resolve' },
    { boundary: 'host replacement', readOutcome: 'reject' },
    { boundary: 'authority regrant', readOutcome: 'resolve' },
    { boundary: 'authority regrant', readOutcome: 'reject' },
  ])(
    'preserves the new batch after $boundary and a late Blob read $readOutcome',
    async ({ boundary, readOutcome }) => {
      let finishReached!: (message: Record<string, unknown>) => void;
      const firstFinish = new Promise<Record<string, unknown>>((resolve) => {
        finishReached = resolve;
      });
      let finishCount = 0;
      const acknowledgeFinish = (message: Record<string, unknown>): boolean => {
        finishCount += 1;
        if (finishCount !== 1) return true;
        finishReached(message);
        return false;
      };
      const oldHost = makeAcknowledgingUploadHost('host-pending-read', acknowledgeFinish);
      const newHost =
        boundary === 'authority regrant'
          ? oldHost
          : makeAcknowledgingUploadHost('host-pending-read', acknowledgeFinish);
      enterOperatorGuest(oldHost.conn);
      const oldFile = new File([new Uint8Array([1, 2, 3])], 'old.mp3', { type: 'audio/mpeg' });
      const slice = oldFile.slice.bind(oldFile);
      let beginRead!: () => void;
      let releaseRead!: () => void;
      let rejectRead!: (error: Error) => void;
      const readStarted = new Promise<void>((resolve) => {
        beginRead = resolve;
      });
      const readReleased = new Promise<void>((resolve, reject) => {
        releaseRead = resolve;
        rejectRead = reject;
      });
      vi.spyOn(oldFile, 'slice').mockImplementation((...args) => {
        const blob = slice(...args);
        const read = blob.arrayBuffer.bind(blob);
        vi.spyOn(blob, 'arrayBuffer').mockImplementation(async () => {
          beginRead();
          // A browser file read is uncancellable; hold that actual I/O boundary
          // while the real uplink and chunk pump observe authority changes.
          await readReleased;
          return read();
        });
        return blob;
      });
      const progress: StandardOperatorFileUplinkProgress[] = [];
      const off = bus.on('standard-room:operator-file-uplink-progress', (value) => {
        if (value.direction === 'send') progress.push(value);
      });
      const oldBatch = uploadStandardOperatorFiles([
        oldFile,
        new File([new Uint8Array([4])], 'old-queued.mp3', { type: 'audio/mpeg' }),
      ]);
      let newBatch: Promise<void> | undefined;
      try {
        await readStarted;
        if (boundary === 'authority regrant') {
          setState('network.isOperator', false);
          setState('network.isOperator', true);
        } else {
          setState('network.hostConn', newHost.conn);
        }
        newBatch = uploadStandardOperatorFiles([
          new File([new Uint8Array([5])], 'fresh.mp3', { type: 'audio/mpeg' }),
          new File([new Uint8Array([6])], 'fresh-next.mp3', { type: 'audio/mpeg' }),
        ]);
        // START is synchronous. Fail before awaiting the held FINISH if stale
        // ownership wrongly rejects this new selection as host-busy.
        expect(
          newHost.messages.some(
            (message) =>
              message.type === MSG.OPERATOR_FILE_UPLOAD_START && message.name === 'fresh.mp3',
          ),
        ).toBe(true);
        const finish = await firstFinish;
        if (readOutcome === 'reject') rejectRead(new Error('Old source became unreadable'));
        else releaseRead();
        await oldBatch;

        // The new file is still awaiting its actual terminal wire ACK when the
        // old cleanup runs. Its ACK and next file prove both slots survived.
        await handleData(
          {
            type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
            requestId: finish.requestId,
            sessionId: finish.sessionId,
            status: 'complete',
            loaded: 1,
            total: 1,
            code: null,
          },
          newHost.conn,
        );
        await newBatch;
      } finally {
        releaseRead();
        setState('network.appRole', 'idle');
        await oldBatch;
        await newBatch;
        await Promise.all([...oldHost.inboundDeliveries, ...newHost.inboundDeliveries]);
        off();
      }

      expect(
        newHost.messages.filter(
          (message) =>
            message.type === MSG.OPERATOR_FILE_UPLOAD_START &&
            ['fresh.mp3', 'fresh-next.mp3'].includes(String(message.name)),
        ),
      ).toHaveLength(2);
      expect(
        progress.filter((value) => value.phase === 'complete').map((value) => value.fileName),
      ).toEqual(['fresh.mp3', 'fresh-next.mp3']);
      const oldRequestId = oldHost.messages.find(
        (message) => message.name === 'old.mp3',
      )?.requestId;
      const oldMessages = oldHost.messages.filter((message) => message.requestId === oldRequestId);
      expect(
        oldMessages.filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START),
      ).toHaveLength(1);
      expect(
        oldMessages.some(
          (message) =>
            message.type === MSG.OPERATOR_FILE_UPLOAD_CHUNK ||
            message.type === MSG.OPERATOR_FILE_UPLOAD_FINISH ||
            message.type === MSG.OPERATOR_FILE_UPLOAD_BATCH_COMPLETE,
        ),
      ).toBe(false);
      expect(
        progress.filter((value) => value.fileName === 'old.mp3' && value.phase === 'aborted'),
      ).toHaveLength(1);
      expect(
        newHost.messages.filter(
          (message) => message.type === MSG.OPERATOR_FILE_UPLOAD_BATCH_COMPLETE,
        ),
      ).toEqual([expect.objectContaining({ committedCount: 2 })]);
    },
  );

  it('names what it leaves out of a selection, and says only how many came in', async () => {
    const { conn, messages, inboundDeliveries } = makeAcknowledgingUploadHost('host-left-out');
    enterOperatorGuest(conn);
    const oversized = new File([new Uint8Array([1])], 'too-large.flac', { type: 'audio/flac' });
    Object.defineProperty(oversized, 'size', { value: 200 * 1024 * 1024 + 1 });
    const audio = (name: string) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' });
    const cover = new File([new Uint8Array([1])], 'cover.jpg', { type: 'image/jpeg' });
    const toasts: unknown[] = [];
    const offToast = bus.on('ui:show-toast', (...toast) => toasts.push(toast));

    await uploadStandardOperatorFiles([oversized, audio('one.mp3'), audio('two.mp3')], [cover]);
    await uploadStandardOperatorFiles([audio('three.mp3')]);
    await uploadStandardOperatorFiles([new File([], 'empty.flac', { type: 'audio/flac' })]);
    await Promise.all(inboundDeliveries);
    offToast();

    expect(
      messages
        .filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START)
        .map((message) => message.name),
    ).toEqual(['one.mp3', 'two.mp3', 'three.mp3']);
    expect(windows.shown).toEqual([
      [
        { name: 'cover.jpg', reason: 'unsupported' },
        { name: 'too-large.flac', reason: 'tooLarge' },
      ],
      [{ name: 'empty.flac', reason: 'empty' }],
    ]);
    expect(toasts).toEqual([
      [t('toast.added_tracks', { count: 2 })],
      [t('toast.added_tracks', { count: 1 })],
    ]);
  });

  it('names the files over the length of a playlist and sends the others', async () => {
    const { conn, messages } = makeAcknowledgingUploadHost('host-over-1000', () => false);
    enterOperatorGuest(conn);
    const upload = uploadStandardOperatorFiles(
      Array.from(
        { length: 1002 },
        (_, index) => new File([new Uint8Array([1])], `${index}.mp3`, { type: 'audio/mpeg' }),
      ),
    );

    expect(windows.shown).toEqual([
      [
        { name: '1000.mp3', reason: 'playlistFull' },
        { name: '1001.mp3', reason: 'playlistFull' },
      ],
    ]);
    expect(messages[0]).toMatchObject({ fileCount: 1000 });
    setState('network.appRole', 'idle');
    await upload;
  });

  it('sends a file whose name starts or ends with a space under the name without it', async () => {
    const { conn, messages, inboundDeliveries } = makeAcknowledgingUploadHost('host-spaces');
    enterOperatorGuest(conn);

    await uploadStandardOperatorFiles([
      new File([new Uint8Array([1])], ' 01 Intro.mp3 ', { type: 'audio/mpeg' }),
    ]);
    await Promise.all(inboundDeliveries);

    expect(
      messages.find((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START),
    ).toMatchObject({ name: '01 Intro.mp3', size: 1, mime: 'audio/mpeg' });
    expect(
      messages.find((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_BATCH_COMPLETE),
    ).toMatchObject({ committedCount: 1 });
  });

  it('reports sender-side validation failures instead of silently dropping the file', async () => {
    const { conn, send } = makeConnection('host-invalid');
    enterOperatorGuest(conn);
    const unnamed = new File([new Uint8Array([1])], ' ', { type: 'audio/flac' });
    const progress: StandardOperatorFileUplinkProgress[] = [];
    const off = bus.on('standard-room:operator-file-uplink-progress', (value) => {
      if (value.direction === 'send') progress.push(value);
    });

    await uploadStandardOperatorFiles([unnamed]);

    expect(send).not.toHaveBeenCalled();
    expect(progress.at(-1)).toMatchObject({ phase: 'error', loaded: 0, code: 'invalid-file' });
    expect(windows.shown).toEqual([[{ name: unnamed.name, reason: 'unsupported' }]]);
    off();
  });

  it('queues a multi-file selection strictly one at a time and reports progress', async () => {
    const messages: Record<string, unknown>[] = [];
    const inboundDeliveries: Promise<void>[] = [];
    const { conn } = makeConnection('host-1', (message) => {
      messages.push(message);
      if (message.type === MSG.OPERATOR_FILE_UPLOAD_START) {
        queueInboundData(
          {
            type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
            requestId: message.requestId,
            sessionId: message.sessionId,
            status: 'ready',
            loaded: 0,
            total: message.size,
            code: null,
          },
          conn,
          inboundDeliveries,
        );
      }
      if (message.type === MSG.OPERATOR_FILE_UPLOAD_FINISH) {
        const start = messages.find(
          (candidate) =>
            candidate.type === MSG.OPERATOR_FILE_UPLOAD_START &&
            candidate.sessionId === message.sessionId,
        );
        queueInboundData(
          {
            type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
            requestId: message.requestId,
            sessionId: message.sessionId,
            status: 'complete',
            loaded: start?.size,
            total: start?.size,
            code: null,
          },
          conn,
          inboundDeliveries,
        );
      }
    });
    enterOperatorGuest(conn);
    const progress: StandardOperatorFileUplinkProgress[] = [];
    const off = bus.on('standard-room:operator-file-uplink-progress', (value) => {
      if (value.direction === 'send') progress.push(value);
    });

    await uploadStandardOperatorFiles([
      new File([new Uint8Array([1, 2])], 'one.mp3', { type: 'audio/mpeg' }),
      new File([new Uint8Array([3, 4, 5])], 'two.flac', { type: 'audio/flac' }),
    ]);
    await Promise.all(inboundDeliveries);

    expect(messages[0]).toMatchObject({
      type: MSG.OPERATOR_FILE_UPLOAD_BATCH_START,
      fileCount: 2,
    });
    expect(messages.at(-1)).toMatchObject({
      type: MSG.OPERATOR_FILE_UPLOAD_BATCH_COMPLETE,
      committedCount: 2,
    });

    const wirePhases = messages
      .filter((message) =>
        [
          MSG.OPERATOR_FILE_UPLOAD_START,
          MSG.OPERATOR_FILE_UPLOAD_CHUNK,
          MSG.OPERATOR_FILE_UPLOAD_FINISH,
        ].includes(message.type as never),
      )
      .map((message) => message.type);
    expect(wirePhases).toEqual([
      MSG.OPERATOR_FILE_UPLOAD_START,
      MSG.OPERATOR_FILE_UPLOAD_CHUNK,
      MSG.OPERATOR_FILE_UPLOAD_FINISH,
      MSG.OPERATOR_FILE_UPLOAD_START,
      MSG.OPERATOR_FILE_UPLOAD_CHUNK,
      MSG.OPERATOR_FILE_UPLOAD_FINISH,
    ]);
    expect(
      new Set(
        messages.filter((m) => m.type === MSG.OPERATOR_FILE_UPLOAD_START).map((m) => m.requestId),
      ),
    ).toHaveLength(1);
    expect(
      new Set(
        messages.filter((m) => m.type === MSG.OPERATOR_FILE_UPLOAD_START).map((m) => m.sessionId),
      ).size,
    ).toBe(2);
    expect(progress.filter((value) => value.phase === 'complete')).toHaveLength(2);
    off();
  });

  it('shows only the bytes the host received, never fewer than before', async () => {
    const { conn, inboundDeliveries } = makeAcknowledgingUploadHost('host-progress', (finish) => {
      for (const loaded of [CHUNK_SIZE, CHUNK_SIZE * 3, CHUNK_SIZE * 2]) {
        queueInboundData(
          {
            type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
            requestId: finish.requestId,
            sessionId: finish.sessionId,
            status: 'progress',
            loaded,
            total: CHUNK_SIZE * 4,
            code: null,
          },
          conn,
          inboundDeliveries,
        );
      }
      return true;
    });
    enterOperatorGuest(conn);
    const loaded: number[] = [];
    const off = bus.on('standard-room:operator-file-uplink-progress', (value) => {
      if (value.direction === 'send') loaded.push(value.loaded / CHUNK_SIZE);
    });

    await uploadStandardOperatorFiles([
      new File([new Uint8Array(CHUNK_SIZE * 4)], 'four.mp3', { type: 'audio/mpeg' }),
    ]);
    await Promise.all(inboundDeliveries);
    off();

    // waiting, ready, all handed over, three reports, complete
    expect(loaded).toEqual([0, 0, 0, 1, 3, 3, 4]);
  });

  it('sends a selection made during an upload after it, as a batch of its own', async () => {
    const { conn, messages, inboundDeliveries } = makeAcknowledgingUploadHost('host-later');
    enterOperatorGuest(conn);
    const errors: StandardOperatorFileUplinkProgress[] = [];
    const toasts: string[] = [];
    const offToast = bus.on('ui:show-toast', (text) => toasts.push(text));
    const off = bus.on('standard-room:operator-file-uplink-progress', (value) => {
      if (value.phase === 'error') errors.push(value);
    });
    const audio = (name: string) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' });

    const first = uploadStandardOperatorFiles([audio('one.mp3')]);
    await uploadStandardOperatorFiles([audio('two.mp3'), audio('three.mp3')]);
    await uploadStandardOperatorFiles([audio('four.mp3')]);
    await first;
    await Promise.all(inboundDeliveries);
    off();
    offToast();

    expect(errors).toEqual([]);
    expect(toasts).toEqual([1, 2, 1].map((count) => t('toast.added_tracks', { count })));
    const sent = (type: string) => messages.filter((message) => message.type === type);
    expect(sent(MSG.OPERATOR_FILE_UPLOAD_START).map((message) => message.name)).toEqual([
      'one.mp3',
      'two.mp3',
      'three.mp3',
      'four.mp3',
    ]);
    expect(sent(MSG.OPERATOR_FILE_UPLOAD_BATCH_START).map((message) => message.fileCount)).toEqual([
      1, 2, 1,
    ]);
    expect(
      sent(MSG.OPERATOR_FILE_UPLOAD_BATCH_COMPLETE).map((message) => message.committedCount),
    ).toEqual([1, 2, 1]);
  });

  it('tells the host of a later selection at once, while its playlist is open', async () => {
    const { conn, messages, inboundDeliveries } = makeAcknowledgingUploadHost('host-later-slot');
    enterOperatorGuest(conn);
    const audio = (name: string) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' });
    const sent = (type: string) => messages.filter((message) => message.type === type);

    const first = uploadStandardOperatorFiles([audio('one.mp3')]);
    await uploadStandardOperatorFiles([audio('two.mp3'), audio('three.mp3')]);
    const [, later] = sent(MSG.OPERATOR_FILE_UPLOAD_BATCH_START);
    expect(later).toMatchObject({ fileCount: 2 });
    expect(sent(MSG.OPERATOR_FILE_UPLOAD_FINISH)).toEqual([]);

    await first;
    await Promise.all(inboundDeliveries);
    expect(sent(MSG.OPERATOR_FILE_UPLOAD_BATCH_START)).toHaveLength(2);
    expect(
      sent(MSG.OPERATOR_FILE_UPLOAD_START)
        .filter((message) => message.requestId === later!.requestId)
        .map((message) => message.name),
    ).toEqual(['two.mp3', 'three.mp3']);
  });

  it('keeps the playlist that was open when each selection was made on its upload rows', async () => {
    const { conn, inboundDeliveries } = makeAcknowledgingUploadHost('host-row-slots');
    enterOperatorGuest(conn);
    const slots = Array.from({ length: 3 }, () => ({ count: 0, bytes: 0 }));
    const open = (activeSlot: number) => setState('playlist.slots', { activeSlot, slots });
    const audio = (name: string) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' });
    const rows = () => getProRoomUploadRows().map(({ name, targetSlot }) => [name, targetSlot]);

    open(0);
    const first = uploadStandardOperatorFiles([audio('one.mp3')]);
    open(2);
    await uploadStandardOperatorFiles([audio('two.mp3')]);
    open(1);
    expect(rows()).toEqual([
      ['one.mp3', 0],
      ['two.mp3', 2],
    ]);

    await first;
    await Promise.all(inboundDeliveries);
    expect(rows()).toEqual([]);
  });

  it('keeps a later selection made while the host is silent and tells it at its turn', async () => {
    vi.useFakeTimers();
    initHostPresence();
    onTestFinished(resetHostPresenceForTests);
    const { conn, messages, inboundDeliveries } = makeAcknowledgingUploadHost(
      'host-silent',
      (finish) => finish.sessionId !== messages.find(({ name }) => name === 'one.mp3')?.sessionId,
    );
    enterOperatorGuest(conn);
    bus.emit('network:peer-connected', conn);
    const toasts: string[] = [];
    onTestFinished(bus.on('ui:show-toast', (text) => toasts.push(text)));
    const audio = (name: string) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' });
    const sent = (type: string) => messages.filter((message) => message.type === type);

    const first = uploadStandardOperatorFiles([audio('one.mp3')]);
    await vi.advanceTimersByTimeAsync(hostPresenceTimingForTests.silenceMs + 2_000);
    expect(getHostPresence()).toBe('unresponsive');
    await uploadStandardOperatorFiles([audio('two.mp3')]);
    expect(sent(MSG.OPERATOR_FILE_UPLOAD_BATCH_START)).toHaveLength(1);
    expect(toasts).toEqual([]);

    const finish = sent(MSG.OPERATOR_FILE_UPLOAD_FINISH)[0]!;
    await handleData(
      {
        type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
        requestId: finish.requestId,
        sessionId: finish.sessionId,
        status: 'complete',
        loaded: 1,
        total: 1,
        code: null,
      },
      conn,
    );
    await vi.advanceTimersByTimeAsync(1_000);
    await first;
    await Promise.all(inboundDeliveries);
    expect(sent(MSG.OPERATOR_FILE_UPLOAD_BATCH_START)).toHaveLength(2);
    expect(toasts).toEqual([1, 1].map((count) => t('toast.added_tracks', { count })));
  });

  it('sends a later selection although the playlist of the one before it is full', async () => {
    const messages: Record<string, unknown>[] = [];
    const inboundDeliveries: Promise<void>[] = [];
    const { conn } = makeConnection('host-one-full', (message) => {
      messages.push(message);
      if (message.type !== MSG.OPERATOR_FILE_UPLOAD_START) return;
      const { requestId, sessionId, size: total } = message;
      queueInboundData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
          requestId,
          sessionId,
          status: 'rejected',
          loaded: 0,
          total,
          code: 'queue-full',
        },
        conn,
        inboundDeliveries,
      );
    });
    enterOperatorGuest(conn);
    const audio = (name: string) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' });

    const first = uploadStandardOperatorFiles([audio('one.mp3'), audio('two.mp3')]);
    await uploadStandardOperatorFiles([audio('three.mp3')]);
    await first;
    await Promise.all(inboundDeliveries);
    expect(
      messages
        .filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START)
        .map((message) => message.name),
    ).toEqual(['one.mp3', 'three.mp3']);
  });

  it('lists the files not sent yet as upload rows and cancels each on its own', async () => {
    let holdFirst = true;
    const { conn, messages, inboundDeliveries } = makeAcknowledgingUploadHost('host-cancel');
    // The first file never finds room for its chunks, so it stays in flight.
    const channel = { readyState: 'open', bufferedAmount: 1024 * 1024 };
    Object.assign(conn, { dataChannel: channel });
    enterOperatorGuest(conn);
    const terminal: string[] = [];
    const off = bus.on('standard-room:operator-file-uplink-progress', (value) => {
      if (value.phase === 'aborted' && holdFirst) {
        holdFirst = false;
        channel.bufferedAmount = 0;
      }
      if (['complete', 'aborted', 'error'].includes(value.phase)) {
        terminal.push(`${value.fileName} ${value.phase} ${value.code ?? ''}`.trim());
      }
    });
    const audio = (name: string) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' });
    const rows = () => getProRoomUploadRows().map((row) => `${row.name} ${row.phase}`);
    const idOf = (name: string) => getProRoomUploadRows().find((row) => row.name === name)!.id;

    const upload = uploadStandardOperatorFiles([
      audio('one.mp3'),
      audio('two.mp3'),
      audio('three.mp3'),
    ]);
    await uploadStandardOperatorFiles([audio('four.mp3')]);
    await uploadStandardOperatorFiles([audio('five.mp3')]);
    expect(rows()).toEqual([
      'one.mp3 uploading',
      'two.mp3 waiting',
      'three.mp3 waiting',
      'four.mp3 waiting',
      'five.mp3 waiting',
    ]);

    expect(cancelProRoomUpload(idOf('two.mp3'))).toBe(true);
    expect(cancelProRoomUpload(idOf('four.mp3'))).toBe(true);
    const first = idOf('one.mp3');
    expect(cancelProRoomUpload(first)).toBe(true);
    expect(cancelProRoomUpload(first)).toBe(false);
    expect(rows()).toEqual(['three.mp3 waiting', 'five.mp3 waiting']);
    await upload;
    await Promise.all(inboundDeliveries);
    off();

    expect(terminal).toEqual([
      'one.mp3 aborted cancelled',
      'three.mp3 complete',
      'five.mp3 complete',
    ]);
    expect(rows()).toEqual([]);
    expect(messages.filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_ABORT)).toEqual([
      expect.objectContaining({ sessionId: first, reason: 'cancelled' }),
    ]);
  });

  it('keeps a file that the host is already adding', async () => {
    let cancelled: boolean | null = null;
    const { conn, inboundDeliveries } = makeAcknowledgingUploadHost('host-confirming');
    enterOperatorGuest(conn);
    const off = bus.on('standard-room:operator-file-uplink-progress', (value) => {
      if (value.phase === 'assembling') cancelled = cancelProRoomUpload(value.sessionId);
    });
    await uploadStandardOperatorFiles([
      new File([new Uint8Array([1])], 'late.mp3', { type: 'audio/mpeg' }),
    ]);
    await Promise.all(inboundDeliveries);
    off();
    expect(cancelled).toBe(false);
  });

  it('takes a waiting file off the list when the host has stopped answering', async () => {
    const { conn, inboundDeliveries } = makeAcknowledgingUploadHost('host-silent', () => {
      hostStoppedAnswering.value = true;
      return true;
    });
    enterOperatorGuest(conn);
    const audio = (name: string) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' });
    try {
      const first = uploadStandardOperatorFiles([audio('one.mp3')]);
      await uploadStandardOperatorFiles([audio('two.mp3')]);
      expect(getProRoomUploadRows().map(({ name }) => name)).toEqual(['one.mp3', 'two.mp3']);
      await first;
      await Promise.all(inboundDeliveries);
      expect(getProRoomUploadRows()).toEqual([]);
      expect(windows.shown).toEqual([[{ name: 'two.mp3', reason: 'hostSilent' }]]);
    } finally {
      hostStoppedAnswering.value = false;
    }
  });

  it.each([
    { online: true, reason: 'hostSilent' },
    { online: false, reason: 'offline' },
  ])(
    'names every waiting file when the host cannot answer ($reason)',
    async ({ online, reason }) => {
      const { conn, messages } = makeAcknowledgingUploadHost('host-away');
      enterOperatorGuest(conn);
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
      onTestFinished(() => {
        hostStoppedAnswering.value = false;
        vi.restoreAllMocks();
      });
      hostStoppedAnswering.value = true;
      await uploadStandardOperatorFiles(
        ['one.mp3', 'two.mp3'].map(
          (name) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' }),
        ),
      );
      expect(messages).toEqual([]);
      expect(getProRoomUploadRows()).toEqual([]);
      expect(windows.shown).toEqual([
        [
          { name: 'one.mp3', reason },
          { name: 'two.mp3', reason },
        ],
      ]);
    },
  );

  it.each([
    { code: 'upload-failed', sent: 3, added: 2, reason: 'interrupted', left: ['two.mp3'] },
    { code: 'host-busy', sent: 2, added: 1, reason: 'hostBusy', left: ['two.mp3', 'three.mp3'] },
    {
      code: 'queue-full',
      sent: 2,
      added: 1,
      reason: 'playlistFull',
      left: ['two.mp3', 'three.mp3'],
    },
  ])(
    'ends a selection whose second file fails with $code',
    async ({ code, sent, added, reason, left }) => {
      let finished = 0;
      const { conn, messages, inboundDeliveries } = makeAcknowledgingUploadHost(
        'host-second-refused',
        (finish) => {
          if (++finished !== 2) return true;
          queueInboundData(
            {
              type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
              requestId: finish.requestId,
              sessionId: finish.sessionId,
              status: 'rejected',
              loaded: 0,
              total: 1,
              code,
            },
            conn,
            inboundDeliveries,
          );
          return false;
        },
      );
      enterOperatorGuest(conn);
      const toasts: string[] = [];
      const offToast = bus.on('ui:show-toast', (text) => toasts.push(text));
      await uploadStandardOperatorFiles(
        ['one.mp3', 'two.mp3', 'three.mp3'].map(
          (name) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' }),
        ),
      );
      await Promise.all(inboundDeliveries);
      offToast();
      expect(
        messages.filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START),
      ).toHaveLength(sent);
      expect(toasts).toEqual([t('toast.added_tracks', { count: added })]);
      expect(windows.shown).toEqual([left.map((name) => ({ name, reason }))]);
    },
  );

  it('says how many came in also when the last file failed', async () => {
    let finished = 0;
    const { conn, messages, inboundDeliveries } = makeAcknowledgingUploadHost(
      'host-last-refused',
      (finish) => {
        if (++finished === 1) return true;
        queueInboundData(
          {
            type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
            requestId: finish.requestId,
            sessionId: finish.sessionId,
            status: 'rejected',
            loaded: 0,
            total: 1,
            code: 'upload-failed',
          },
          conn,
          inboundDeliveries,
        );
        return false;
      },
    );
    enterOperatorGuest(conn);
    const toasts: string[] = [];
    const offToast = bus.on('ui:show-toast', (text) => toasts.push(text));
    await uploadStandardOperatorFiles(
      ['one.mp3', 'two.mp3'].map(
        (name) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' }),
      ),
    );
    await Promise.all(inboundDeliveries);
    offToast();
    expect(messages.at(-1)).toMatchObject({ committedCount: 1 });
    expect(toasts).toEqual([t('toast.added_tracks', { count: 1 })]);
    expect(windows.shown).toEqual([[{ name: 'two.mp3', reason: 'interrupted' }]]);
  });

  it('drops the waiting selections with the upload when the permission is lost', async () => {
    const messages: Record<string, unknown>[] = [];
    const { conn } = makeConnection('host-revoke-waiting', (message) => messages.push(message));
    enterOperatorGuest(conn);
    const audio = (name: string) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' });

    const first = uploadStandardOperatorFiles([audio('one.mp3')]);
    await uploadStandardOperatorFiles([audio('two.mp3')]);
    setState('network.isOperator', false);
    setState('network.standardRoomCapabilities', null);
    setState('network.isOperator', true);
    await first;

    expect(
      messages.filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START),
    ).toHaveLength(1);
    // The end of all rights is told by its own notice.
    expect(windows.shown).toEqual([]);
  });

  it('names every file, also a waiting one, when only the upload permission is taken', async () => {
    const { conn } = makeConnection('host-permission-edit');
    enterOperatorGuest(conn);
    const audio = (name: string) => new File([new Uint8Array([1])], name, { type: 'audio/mpeg' });

    const first = uploadStandardOperatorFiles([audio('one.mp3'), audio('two.mp3')]);
    await uploadStandardOperatorFiles([audio('three.mp3')]);
    setState('network.standardRoomCapabilities', ['effects.control']);
    await first;

    expect(windows.shown).toEqual([
      ['one.mp3', 'two.mp3', 'three.mp3'].map((name) => ({ name, reason: 'permission' })),
    ]);
    expect(getProRoomUploadRows()).toEqual([]);
  });

  it.each([
    { left: true, named: [] },
    { left: false, named: [[{ name: 'one.mp3', reason: 'interrupted' }]] },
  ])('opens no window for whoever left the room (left: $left)', async ({ left, named }) => {
    const { conn } = makeConnection('host-gone');
    enterOperatorGuest(conn);
    const upload = uploadStandardOperatorFiles([
      new File([new Uint8Array([1])], 'one.mp3', { type: 'audio/mpeg' }),
    ]);
    setState('network.isIntentionalDisconnect', left);
    setState('network.hostConn', null);
    await upload;

    expect(windows.shown).toEqual(named);
  });

  it('completes a large selection although the host answers with more frames than one burst', async () => {
    const { conn, messages, inboundDeliveries } = makeAcknowledgingUploadHost('host-many-files');
    enterOperatorGuest(conn);

    await uploadStandardOperatorFiles(
      Array.from(
        { length: 40 },
        (_, index) => new File([new Uint8Array([1])], `${index}.mp3`, { type: 'audio/mpeg' }),
      ),
    );
    await Promise.all(inboundDeliveries);

    expect(
      messages.find((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_BATCH_COMPLETE),
    ).toMatchObject({ committedCount: 40 });
  });

  it('discards not-yet-started files when operator authority is revoked', async () => {
    const messages: Record<string, unknown>[] = [];
    const { conn } = makeConnection('host-2', (message) => messages.push(message));
    enterOperatorGuest(conn);

    const promise = uploadStandardOperatorFiles([
      new File([new Uint8Array([1])], 'one.mp3', { type: 'audio/mpeg' }),
      new File([new Uint8Array([2])], 'two.mp3', { type: 'audio/mpeg' }),
    ]);
    await Promise.resolve();
    setState('network.isOperator', false);
    await promise;

    expect(
      messages.filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START),
    ).toHaveLength(1);
    expect(messages.some((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_ABORT)).toBe(true);
  });

  it.each(['READY', 'chunks'])(
    'goes on with every file when the link comes back after 20 s without %s',
    async (stalled) => {
      vi.useFakeTimers();
      const { conn, messages, inboundDeliveries } = makeAcknowledgingUploadHost('host-short-cut');
      const channel = { readyState: 'open', bufferedAmount: 0 };
      Object.assign(conn, { dataChannel: channel });
      if (stalled === 'READY') {
        const send = conn.send.bind(conn);
        conn.send = (message: unknown) => {
          if ((message as { type: string }).type === MSG.OPERATOR_FILE_UPLOAD_START) {
            setTimeout(() => send(message), 20_000);
          } else send(message);
        };
      } else {
        channel.bufferedAmount = 1024 * 1024;
        setTimeout(() => {
          channel.bufferedAmount = 0;
        }, 20_000);
      }
      enterOperatorGuest(conn);

      const upload = uploadStandardOperatorFiles([
        new File([new Uint8Array([1])], 'one.mp3', { type: 'audio/mpeg' }),
        new File([new Uint8Array([2])], 'two.mp3', { type: 'audio/mpeg' }),
      ]);
      await vi.advanceTimersByTimeAsync(60_000);
      await upload;
      await Promise.all(inboundDeliveries);

      expect(messages.at(-1)).toMatchObject({
        type: MSG.OPERATOR_FILE_UPLOAD_BATCH_COMPLETE,
        committedCount: 2,
      });
    },
  );

  it('settles safely when revoke arrives after acceptance during backpressure', async () => {
    const messages: Record<string, unknown>[] = [];
    const inboundDeliveries: Promise<void>[] = [];
    const { conn } = makeConnection('host-3', (message) => {
      messages.push(message);
      if (message.type !== MSG.OPERATOR_FILE_UPLOAD_START) return;
      queueInboundData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
          requestId: message.requestId,
          sessionId: message.sessionId,
          status: 'ready',
          loaded: 0,
          total: message.size,
          code: null,
        },
        conn,
        inboundDeliveries,
      );
    });
    Object.assign(conn, {
      dataChannel: {
        readyState: 'open',
        bufferedAmount: 5 * 1024 * 1024,
      } as RTCDataChannel,
    });
    enterOperatorGuest(conn);

    const promise = uploadStandardOperatorFiles([
      new File([new Uint8Array([1, 2, 3])], 'accepted.mp3', { type: 'audio/mpeg' }),
      new File([new Uint8Array([4])], 'queued.mp3', { type: 'audio/mpeg' }),
    ]);
    await Promise.resolve();
    await Promise.resolve();
    setState('network.isOperator', false);
    await expect(promise).resolves.toBeUndefined();
    await Promise.all(inboundDeliveries);

    expect(
      messages.filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START),
    ).toHaveLength(1);
    expect(messages.some((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_ABORT)).toBe(true);
  });

  it('retries FINISH once and accepts replayed COMPLETE after the first ACK is lost', async () => {
    vi.useFakeTimers();
    const messages: Record<string, unknown>[] = [];
    const inboundDeliveries: Promise<void>[] = [];
    let finishCount = 0;
    const { conn } = makeConnection('host-complete-replay', (message) => {
      messages.push(message);
      if (message.type === MSG.OPERATOR_FILE_UPLOAD_START) {
        queueInboundData(
          {
            type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
            requestId: message.requestId,
            sessionId: message.sessionId,
            status: 'ready',
            loaded: 0,
            total: message.size,
            code: null,
          },
          conn,
          inboundDeliveries,
        );
      }
      if (message.type === MSG.OPERATOR_FILE_UPLOAD_FINISH) {
        finishCount += 1;
        if (finishCount === 2) {
          queueInboundData(
            {
              type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
              requestId: message.requestId,
              sessionId: message.sessionId,
              status: 'complete',
              loaded: 1,
              total: 1,
              code: null,
            },
            conn,
            inboundDeliveries,
          );
        }
      }
    });
    enterOperatorGuest(conn);

    const promise = uploadStandardOperatorFiles([
      new File([new Uint8Array([1])], 'retry.mp3', { type: 'audio/mpeg' }),
    ]);
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(10);
    expect(finishCount).toBe(1);

    await vi.advanceTimersByTimeAsync(30_000);
    await promise;
    await Promise.all(inboundDeliveries);

    expect(finishCount).toBe(2);
    expect(
      messages.filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START),
    ).toHaveLength(1);
  });

  it.each([
    { hostKeepsReceiving: true, last: 'complete' },
    { hostKeepsReceiving: false, last: 'error' },
  ])(
    'waits for the end of a slow upload only while the host receives more: $hostKeepsReceiving',
    async ({ hostKeepsReceiving, last }) => {
      vi.useFakeTimers();
      const size = CHUNK_SIZE * 8;
      const host = makeAcknowledgingUploadHost('host-slow-end', () => false);
      enterOperatorGuest(host.conn);
      const progress: StandardOperatorFileUplinkProgress[] = [];
      const off = bus.on('standard-room:operator-file-uplink-progress', (value) => {
        if (value.direction === 'send') progress.push(value);
      });
      const upload = uploadStandardOperatorFiles([
        new File([new Uint8Array(size)], 'slow.mp3', { type: 'audio/mpeg' }),
      ]);
      // Every byte is handed over at once; the line carries it for two minutes.
      await vi.advanceTimersByTimeAsync(1_000);
      const finish = host.messages.find(
        (message) => message.type === MSG.OPERATOR_FILE_UPLOAD_FINISH,
      )!;
      const answer = (status: string, loaded: number) =>
        handleData(
          {
            type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
            requestId: finish.requestId,
            sessionId: finish.sessionId,
            status,
            loaded,
            total: size,
            code: null,
          },
          host.conn,
        );
      for (let step = 1; step <= 6; step++) {
        await vi.advanceTimersByTimeAsync(20_000);
        await answer('progress', hostKeepsReceiving ? CHUNK_SIZE * step : CHUNK_SIZE);
      }
      expect(host.messages.some((m) => m.type === MSG.OPERATOR_FILE_UPLOAD_ABORT)).toBe(
        !hostKeepsReceiving,
      );
      await answer('complete', size);
      await upload;
      off();
      expect(progress.at(-1)?.phase).toBe(last);
    },
  );

  it('stops the remaining batch immediately when the host is busy', async () => {
    const messages: Record<string, unknown>[] = [];
    const inboundDeliveries: Promise<void>[] = [];
    const { conn } = makeConnection('host-busy-batch', (message) => {
      messages.push(message);
      if (message.type !== MSG.OPERATOR_FILE_UPLOAD_START) return;
      queueInboundData(
        {
          type: MSG.OPERATOR_FILE_UPLOAD_STATUS,
          requestId: message.requestId,
          sessionId: message.sessionId,
          status: 'rejected',
          loaded: 0,
          total: message.size,
          code: 'host-busy',
        },
        conn,
        inboundDeliveries,
      );
    });
    enterOperatorGuest(conn);

    await uploadStandardOperatorFiles([
      new File([new Uint8Array([1])], 'one.mp3', { type: 'audio/mpeg' }),
      new File([new Uint8Array([2])], 'two.mp3', { type: 'audio/mpeg' }),
    ]);
    await Promise.all(inboundDeliveries);

    expect(
      messages.filter((message) => message.type === MSG.OPERATOR_FILE_UPLOAD_START),
    ).toHaveLength(1);
  });
});

describe("the uploader's own file", () => {
  async function upload(peer: string, file: File): Promise<string> {
    const host = makeAcknowledgingUploadHost(peer);
    enterOperatorGuest(host.conn);
    await uploadStandardOperatorFiles([file]);
    await Promise.all(host.inboundDeliveries);
    const start = host.messages.find(({ type }) => type === MSG.OPERATOR_FILE_UPLOAD_START);
    return start!.sessionId as string;
  }

  it('belongs to exactly the queue item of its upload, for as long as the room lasts', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'mine.mp3', { type: 'audio/mpeg' });
    const queueItemId = await upload('host-own-file', file);

    expect(await readUploadedOriginal(queueItemId, 'mine.mp3', 3)).toBe(file);
    expect(await readUploadedOriginal(SESSION_ID, 'mine.mp3', 3)).toBeNull();
    expect(await readUploadedOriginal(queueItemId, 'other.mp3', 3)).toBeNull();
    expect(await readUploadedOriginal(queueItemId, 'mine.mp3', 4)).toBeNull();

    setState('network.sessionCode', '654321');
    expect(await readUploadedOriginal(queueItemId, 'mine.mp3', 3)).toBeNull();
  });

  it('is given up when it cannot be read any more', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'moved.mp3', { type: 'audio/mpeg' });
    const queueItemId = await upload('host-moved-file', file);
    vi.spyOn(file, 'slice').mockImplementation(() => {
      const blob = new Blob();
      vi.spyOn(blob, 'arrayBuffer').mockRejectedValue(new DOMException('', 'NotReadableError'));
      return blob;
    });

    expect(await readUploadedOriginal(queueItemId, 'moved.mp3', 3)).toBeNull();
  });

  it('is let go once its queue item is gone and another file was uploaded', async () => {
    const first = new File([new Uint8Array([1])], 'first.mp3', { type: 'audio/mpeg' });
    const second = new File([new Uint8Array([2])], 'second.mp3', { type: 'audio/mpeg' });
    const firstId = await upload('host-two-files', first);
    const secondId = await upload('host-two-files', second);

    expect(await readUploadedOriginal(firstId, 'first.mp3', 1)).toBeNull();
    expect(await readUploadedOriginal(secondId, 'second.mp3', 1)).toBe(second);
  });
});
