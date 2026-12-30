/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { CHUNK_SIZE, MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { handleData, registerHandlers, resetInboundRateLimit } from '../../network/protocol.ts';
import * as peerTransport from '../../network/peer.ts';
import { LinkLiveness } from '../../network/transport/link-liveness.ts';
import { markQueueAuthorityReady } from '../../network/queue-authority.ts';
import { initPlayback } from '../../player/playback.ts';
import { resetFileDeliveryPolicies } from '../../share/file-delivery-policy.ts';
import type { ConnectedPeer, DataConnection, PlaylistItem } from '../../types/index.ts';
import {
  cancelPreloadTransfer,
  initPreload,
  isActiveHostPreloadChunkForRateLimitForTests,
  resetPreloadReceiveAuthority,
  schedulePreload,
  unicastPreload,
} from '../preload.ts';
import { initRecovery } from '../recovery.ts';
import { readStoredFile, resetAllStoredFiles } from '../storage.ts';
import { cancelOutgoingFileTransfers } from '../transfer-send.ts';
import { setPlaybackIdle, claimPlaybackOwner } from '../../player/ownership.ts';
import * as transferSend from '../transfer-send.ts';

const CURRENT = '20000000-0000-4000-8000-000000000001';
const NEXT = '20000000-0000-4000-8000-000000000002';
const FUTURE = '20000000-0000-4000-8000-000000000003';

function item(queueItemId: string, file: File): PlaylistItem {
  return { queueItemId, file, name: file.name, type: 'file', videoId: null, playlistId: null };
}

function connection(id: string, bufferedAmount = 0) {
  const wire: Array<Record<string, unknown>> = [];
  const channel = { readyState: 'open', bufferedAmount };
  const conn = {
    open: true,
    peer: id,
    dataChannel: channel,
    send: vi.fn((message: unknown) => wire.push(message as Record<string, unknown>)),
  } as unknown as DataConnection;
  const peer: ConnectedPeer = {
    id,
    conn,
    slot: 1,
    label: id,
    isOp: false,
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: true,
    joinOrder: 1,
    connectionType: 'local',
    lastHeartbeat: 0,
  };
  return { conn, peer, channel, wire };
}

/**
 * Starts blocked behind buffered bytes on a live ICE route. On the `raw` path
 * (a connection without a link-liveness owner, as PeerJS gives) transport
 * health reads the PC state itself. On the `view` path a real LinkLiveness
 * owner, as a Standard-room Cloudflare connection exposes it, hears every
 * route change as its connectionstatechange (Phase 4 C5-8).
 */
function interruptibleConnection(
  id: string,
  reportsIceRecovery = true,
  path: 'raw' | 'view' = 'raw',
) {
  const target = connection(id, 1024 * 1024);
  const pc: { connectionState: RTCPeerConnectionState; iceConnectionState: RTCIceConnectionState } =
    { connectionState: 'connected', iceConnectionState: 'connected' };
  Object.assign(target.conn, { peerConnection: pc, reportsIceRecovery });
  const route = pc as unknown as RTCPeerConnection;
  const liveness: LinkLiveness | null =
    path === 'view'
      ? new LinkLiveness(`preload-lane-grace-${id}`, {
          route: () => route,
          open: () => target.conn.open,
          snapshot: () => ({
            original: route,
            side: undefined,
            channelsOpen: true,
            sideChannelDown: false,
            controlOpen: true,
          }),
          ping: () => undefined,
          close: () => {
            liveness?.stop();
            target.conn.open = false;
          },
          changed: () => undefined,
          sideMayRestart: () => undefined,
          recovered: () => undefined,
        })
      : null;
  if (liveness) {
    liveness.binding = 'negotiation_preload_lane_01';
    Object.assign(target.conn, { linkLiveness: liveness });
  }
  const change = (state: RTCPeerConnectionState, ice: RTCIceConnectionState): void => {
    pc.connectionState = state;
    pc.iceConnectionState = ice;
    liveness?.routeChanged(route);
  };
  const interrupt = (): void => change('disconnected', 'disconnected');
  /** An ICE restart in flight: the route reads connecting until it connects. */
  const restarting = (): void => change('connecting', 'checking');
  const recover = (): void => {
    target.channel.bufferedAmount = 0;
    change('connected', 'connected');
  };
  return { ...target, pc, interrupt, restarting, recover };
}

function installPeers(...peers: ConnectedPeer[]): void {
  setState('network.connectedPeers', peers);
  setState('network.activeHostConnByPeerId', new Map(peers.map((peer) => [peer.id, peer.conn!])));
}

function publishPreload(file: File, sessionId = 7): void {
  setState('playlist.items', [item(CURRENT, new File(['old'], 'current.mp3')), item(NEXT, file)]);
  setState('playlist.currentQueueItemId', CURRENT);
  const meta = {
    queueItemId: NEXT,
    sessionId,
    indexHint: 1,
    name: file.name,
    mime: file.type,
    size: file.size,
    total: Math.ceil(file.size / CHUNK_SIZE),
  };
  setState('preload.nextQueueItemId', NEXT);
  setState('preload.activeTarget', meta);
  setState('preload.ready', { ...meta, blob: file });
}

beforeEach(() => {
  vi.useFakeTimers();
  resetState();
  bus.clear();
  resetAllStoredFiles();
  resetPreloadReceiveAuthority();
  resetFileDeliveryPolicies();
  initPreload();
  initPlayback();
});

afterEach(async () => {
  cancelPreloadTransfer();
  cancelOutgoingFileTransfers();
  await vi.advanceTimersByTimeAsync(100);
  resetAllStoredFiles();
  resetPreloadReceiveAuthority();
  clearAllManagedTimers();
  bus.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('preload peer ownership', () => {
  it.each(['started', 'guard-pending'] as const)(
    'keeps promoted current and future unicasts owned separately, sending current first when %s',
    async (currentLane) => {
      const target = connection('current-and-future', 1024 * 1024);
      const file = new File(['current'], 'current.mp3', { type: 'audio/mpeg' });
      const futureFile = new File(['future'], 'future.mp3', { type: 'audio/mpeg' });
      installPeers(target.peer);
      publishPreload(file);
      let releaseGuard: ((allowed: boolean) => void) | undefined;
      if (currentLane === 'guard-pending') {
        vi.spyOn(peerTransport, 'canSendFileTo').mockReturnValueOnce(
          new Promise<boolean>((resolve) => {
            releaseGuard = resolve;
          }),
        );
      }
      const currentSend = unicastPreload(target.conn, file, NEXT, 7);
      await vi.advanceTimersByTimeAsync(0);
      setState('files.current', getState('preload.ready'));
      setState('playlist.currentQueueItemId', NEXT);
      setState('playlist.items', [...getState('playlist.items'), item(FUTURE, futureFile)]);
      const futureMeta = {
        queueItemId: FUTURE,
        sessionId: 8,
        indexHint: 2,
        name: futureFile.name,
        mime: futureFile.type,
        size: futureFile.size,
        total: 1,
      };
      setState('preload.nextQueueItemId', FUTURE);
      setState('preload.activeTarget', futureMeta);
      setState('preload.ready', { ...futureMeta, blob: futureFile });
      const futureSend = unicastPreload(target.conn, futureFile, FUTURE, 8);
      await vi.advanceTimersByTimeAsync(0);
      releaseGuard?.(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(
        target.wire
          .filter((frame) => frame.type === MSG.PRELOAD_START)
          .map((frame) => frame.queueItemId),
      ).toEqual([NEXT]);
      target.channel.bufferedAmount = 0;
      await vi.advanceTimersByTimeAsync(100);
      await Promise.all([currentSend, futureSend]);
      expect(
        target.wire.findIndex(
          (frame) => frame.type === MSG.PRELOAD_END && frame.queueItemId === NEXT,
        ),
      ).toBeLessThan(
        target.wire.findIndex(
          (frame) => frame.type === MSG.PRELOAD_START && frame.queueItemId === FUTURE,
        ),
      );
      for (const queueItemId of [NEXT, FUTURE]) {
        expect(
          target.wire.filter(
            (frame) => frame.type === MSG.PRELOAD_END && frame.queueItemId === queueItemId,
          ),
        ).toHaveLength(1);
      }
      const completed = [...target.wire];
      await unicastPreload(target.conn, file, NEXT, 7);
      await unicastPreload(target.conn, futureFile, FUTURE, 8);
      expect(target.wire).toEqual(completed);
    },
  );

  it.each([MSG.PRELOAD_START, MSG.PRELOAD_CHUNK, MSG.PRELOAD_END])(
    'retries an incomplete unicast after sending %s fails',
    async (failedType) => {
      const target = connection('failed-unicast');
      const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
      let failed = false;
      vi.mocked(target.conn.send).mockImplementation((message) => {
        const frame = message as Record<string, unknown>;
        if (!failed && frame.type === failedType) {
          failed = true;
          throw new Error('send failed');
        }
        target.wire.push(frame);
      });
      installPeers(target.peer);
      publishPreload(file);
      await unicastPreload(target.conn, file, NEXT, 7);
      expect(failed).toBe(true);
      expect(target.wire.some((frame) => frame.type === MSG.PRELOAD_END)).toBe(false);
      const failedLength = target.wire.length;
      await unicastPreload(target.conn, file, NEXT, 7);
      expect(target.wire.slice(failedLength).map((frame) => frame.type)).toEqual([
        MSG.PRELOAD_START,
        MSG.PRELOAD_CHUNK,
        MSG.PRELOAD_END,
      ]);
    },
  );

  it.each([MSG.PRELOAD_START, MSG.PRELOAD_CHUNK, MSG.PRELOAD_END])(
    'retries a failed broadcast %s without replaying a completed sibling',
    async (failedType) => {
      const target = connection('failed-broadcast');
      const healthy = connection('healthy-broadcast');
      const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
      let failed = false;
      vi.mocked(target.conn.send).mockImplementation((message) => {
        const frame = message as Record<string, unknown>;
        if (!failed && frame.type === failedType) {
          failed = true;
          throw new Error('send failed');
        }
        target.wire.push(frame);
      });
      installPeers(target.peer, healthy.peer);
      publishPreload(file);
      setState('preload.ready', null);
      schedulePreload(0);
      await vi.advanceTimersByTimeAsync(100);
      const ready = getState('preload.ready')!;
      expect(failed).toBe(true);
      expect(target.wire.some((frame) => frame.type === MSG.PRELOAD_END)).toBe(false);
      expect(healthy.wire.at(-1)?.type).toBe(MSG.PRELOAD_END);
      const failedLength = target.wire.length;
      const healthyFrames = [...healthy.wire];
      await unicastPreload(target.conn, file, NEXT, ready.sessionId);
      await unicastPreload(healthy.conn, file, NEXT, ready.sessionId);
      expect(target.wire.slice(failedLength).map((frame) => frame.type)).toEqual([
        MSG.PRELOAD_START,
        MSG.PRELOAD_CHUNK,
        MSG.PRELOAD_END,
      ]);
      expect(healthy.wire).toEqual(healthyFrames);
    },
  );

  it('allows explicit recovery when a completed preload was never acknowledged or retained', async () => {
    const target = connection('missing-preload');
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(target.peer);
    publishPreload(file);
    await unicastPreload(target.conn, file, NEXT, 7);
    expect(target.peer.preloadedQueueItemIds?.has(NEXT)).toBe(false);
    const sentPreload = [...target.wire];
    expect(sentPreload.at(-1)?.type).toBe(MSG.PRELOAD_END);

    // No ACK promises residency. When this occurrence becomes current, a
    // guest which skipped, evicted, or failed to assemble it asks for recovery.
    setState('network.appRole', 'host');
    setState('playlist.currentQueueItemId', NEXT);
    setState('files.current', getState('preload.ready'));
    setState('preload.ready', null);
    initRecovery();
    const recovery = handleData(
      {
        type: MSG.REQUEST_DATA_RECOVERY,
        requestId: 1,
        queueItemId: NEXT,
        sessionId: 7,
        nextChunk: 0,
        fileName: file.name,
      },
      target.conn,
    );
    await vi.advanceTimersByTimeAsync(150);
    await recovery;
    expect(target.wire.slice(sentPreload.length).map((frame) => frame.type)).toEqual([
      MSG.FILE_START,
      MSG.FILE_CHUNK,
      MSG.FILE_END,
    ]);
  });

  it.each(['broadcast', 'unicast'] as const)(
    'lets a file request for the selected track take over its running preload %s',
    async (kind) => {
      const target = connection('requesting', 1024 * 1024);
      const file = new File([new Uint8Array(CHUNK_SIZE * 3)], 'next.mp3', { type: 'audio/mpeg' });
      installPeers(target.peer);
      publishPreload(file);
      let sessionId = 7;
      let running = Promise.resolve();
      if (kind === 'broadcast') {
        setState('preload.ready', null);
        schedulePreload(0);
        await vi.advanceTimersByTimeAsync(50);
        sessionId = getState('preload.ready')!.sessionId;
      } else {
        running = unicastPreload(target.conn, file, NEXT, sessionId);
        await vi.advanceTimersByTimeAsync(0);
      }
      expect(target.wire.map((frame) => frame.type)).toEqual([MSG.PRELOAD_START]);

      setState('network.appRole', 'host');
      setState('playlist.currentQueueItemId', NEXT);
      setState('files.current', getState('preload.ready'));
      setState('preload.ready', null);
      initRecovery();
      // The guest asked before that START reached it, so it names no session.
      const recovery = handleData(
        {
          type: MSG.REQUEST_DATA_RECOVERY,
          requestId: 1,
          queueItemId: NEXT,
          nextChunk: 0,
          fileName: file.name,
        },
        target.conn,
      );
      await vi.advanceTimersByTimeAsync(50);
      target.channel.bufferedAmount = 0;
      await vi.advanceTimersByTimeAsync(1_000);
      await Promise.all([recovery, running]);

      const types = target.wire.map((frame) => frame.type);
      expect(types.filter((type) => type === MSG.PRELOAD_CHUNK)).toEqual([]);
      expect(types.filter((type) => type === MSG.PRELOAD_ABORT)).toHaveLength(1);
      expect(types.filter((type) => type === MSG.FILE_CHUNK)).toHaveLength(3);
      expect(types.at(-1)).toBe(MSG.FILE_END);
      for (const frame of target.wire)
        expect(frame).toMatchObject({ queueItemId: NEXT, sessionId });
    },
  );

  it('deduplicates concurrent and completed bootstrap calls without clearing the peer ACK', async () => {
    const target = connection('concurrent-bootstrap', 1024 * 1024);
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(target.peer);
    publishPreload(file);
    const first = unicastPreload(target.conn, file, NEXT, 7);
    await vi.advanceTimersByTimeAsync(0);
    await Promise.all([
      unicastPreload(target.conn, file, NEXT, 7),
      unicastPreload(target.conn, file, NEXT, 7),
    ]);
    expect(target.wire.map((frame) => frame.type)).toEqual([MSG.PRELOAD_START]);
    target.channel.bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(50);
    await first;
    const acknowledged = {
      ...getState('network.connectedPeers')[0]!,
      preloadedQueueItemIds: new Set([NEXT]),
    };
    installPeers(acknowledged);
    await unicastPreload(target.conn, file, NEXT, 7);
    expect(target.wire.map((frame) => frame.type)).toEqual([
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
    ]);
    expect(getState('network.connectedPeers')[0]?.preloadedQueueItemIds).toBe(
      acknowledged.preloadedQueueItemIds,
    );
  });

  it('keeps a completed broadcast peer fenced while a sibling is still blocked', async () => {
    const healthy = connection('healthy');
    const slow = connection('slow', 1024 * 1024);
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(healthy.peer, slow.peer);
    publishPreload(file);
    setState('preload.ready', null);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    const ready = getState('preload.ready')!;
    expect(healthy.wire.at(-1)?.type).toBe(MSG.PRELOAD_END);
    expect(slow.wire.map((frame) => frame.type)).toEqual([MSG.PRELOAD_START]);
    await Promise.all([
      unicastPreload(healthy.conn, file, NEXT, ready.sessionId),
      unicastPreload(slow.conn, file, NEXT, ready.sessionId),
    ]);
    expect(healthy.wire.filter((frame) => frame.type === MSG.PRELOAD_START)).toHaveLength(1);
    expect(slow.wire.filter((frame) => frame.type === MSG.PRELOAD_START)).toHaveLength(1);
    slow.channel.bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(100);
    expect(slow.wire.at(-1)?.type).toBe(MSG.PRELOAD_END);
  });

  it('retains exact completion through reclassification but serves a replacement connection', async () => {
    const first = connection('same-peer');
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(first.peer);
    publishPreload(file);
    await unicastPreload(first.conn, file, NEXT, 7);
    installPeers({ ...first.peer, connectionType: 'remote' });
    await unicastPreload(first.conn, file, NEXT, 7);
    expect(first.wire.filter((frame) => frame.type === MSG.PRELOAD_START)).toHaveLength(1);

    const replacement = connection('same-peer');
    installPeers(replacement.peer);
    bus.emit('network:peer-connection-replaced', replacement.peer.id);
    await unicastPreload(replacement.conn, file, NEXT, 7);
    expect(replacement.wire.map((frame) => frame.type)).toEqual([
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
    ]);
  });

  it('releases a canceled owner without letting its cleanup detach a retry', async () => {
    const target = connection('retry', 1024 * 1024);
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(target.peer);
    publishPreload(file);
    const canceled = unicastPreload(target.conn, file, NEXT, 7);
    await vi.advanceTimersByTimeAsync(0);
    cancelPreloadTransfer();
    target.channel.bufferedAmount = 0;
    await unicastPreload(target.conn, file, NEXT, 7);
    await vi.advanceTimersByTimeAsync(50);
    await canceled;
    await unicastPreload(target.conn, file, NEXT, 7);
    expect(target.wire.filter((frame) => frame.type === MSG.PRELOAD_START)).toHaveLength(2);
    expect(target.wire.filter((frame) => frame.type === MSG.PRELOAD_ABORT)).toHaveLength(1);
    expect(target.wire.filter((frame) => frame.type === MSG.PRELOAD_END)).toHaveLength(1);
  });
});

describe('preload lanes interrupted by ICE', () => {
  const types = (wire: Array<Record<string, unknown>>) => wire.map((frame) => frame.type);

  it('preserves a suspended broadcast when ICE interrupts its foreground-priority wait', async () => {
    const target = interruptibleConnection('priority-interruption');
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(target.peer);
    publishPreload(file);
    setState('preload.ready', null);
    const foreground = vi
      .spyOn(transferSend, 'hasPendingCurrentFileTransfer')
      .mockReturnValue(false);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(target.wire)).toEqual([MSG.PRELOAD_START]);
    foreground.mockReturnValue(true);
    await vi.advanceTimersByTimeAsync(100);
    target.interrupt();
    await vi.advanceTimersByTimeAsync(100);
    expect(types(target.wire), 'priority-wait cleanup must retain the suspended lane').toEqual([
      MSG.PRELOAD_START,
    ]);

    foreground.mockReturnValue(false);
    target.recover();
    bus.emit('network:peer-ice-recovered', target.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(target.wire)).toEqual([
      MSG.PRELOAD_START,
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
    ]);
    expect(target.wire[1]).toMatchObject({ restart: true });
  });

  it('restarts again after a second outage expires the receiving guest progress watchdog', async () => {
    const target = interruptibleConnection('twice-interrupted');
    const payload = Uint8Array.from({ length: CHUNK_SIZE * 3 }, (_, i) => i % 251);
    const file = new File([payload], 'next.mp3', { type: 'audio/mpeg' });
    const trace: Array<{ at: number; frame: Record<string, unknown> }> = [];
    let starts = 0;
    vi.mocked(target.conn.send).mockImplementation((message) => {
      const frame = message as Record<string, unknown>;
      target.wire.push(frame);
      trace.push({ at: Date.now(), frame });
      if (frame.type === MSG.PRELOAD_START) starts += 1;
      if (frame.type === MSG.PRELOAD_CHUNK && frame.chunkIndex === 0 && starts === 2) {
        target.channel.bufferedAmount = 1024 * 1024;
        target.interrupt();
      }
    });
    installPeers(target.peer);
    publishPreload(file);
    setState('preload.ready', null);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    target.interrupt();
    await vi.advanceTimersByTimeAsync(100);
    target.recover();
    bus.emit('network:peer-ice-recovered', target.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(starts).toBe(2);
    expect(target.wire.at(-1)).toMatchObject({ type: MSG.PRELOAD_CHUNK, chunkIndex: 0 });
    // Payload silence and the ICE disconnect grace have different origins.
    // Model a still-live connection recovering after the receiver's 15 s
    // no-progress limit (native ICE detection may start its grace later).
    await vi.advanceTimersByTimeAsync(16_000);
    expect(target.conn.open).toBe(true);
    target.recover();
    bus.emit('network:peer-ice-recovered', target.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(target.wire.at(-1)?.type).toBe(MSG.PRELOAD_END);
    const sid = target.wire[0]!.sessionId as number;

    // Replay the sender's actual frames and timing through real guest protocol,
    // watchdog and RAM storage handlers, rather than merely counting STARTs.
    cancelPreloadTransfer();
    resetPreloadReceiveAuthority();
    clearAllManagedTimers();
    resetAllStoredFiles();
    resetState();
    bus.clear();
    resetFileDeliveryPolicies();
    initPreload();
    initPlayback();
    const host = connection('restarting-host');
    setState('playlist.items', [item(CURRENT, new File(['old'], 'current.mp3')), item(NEXT, file)]);
    setState('playlist.currentQueueItemId', CURRENT);
    setState('network.appRole', 'guest');
    setState('network.hostConn', host.conn);
    setState('network.connectionType', 'local');
    markQueueAuthorityReady(host.conn);
    resetInboundRateLimit(host.conn.peer);
    let previousAt = trace[0]!.at;
    let sawExpiredPartial = false;
    for (const { at, frame } of trace) {
      await vi.advanceTimersByTimeAsync(at - previousAt);
      if (at - previousAt > 15_000) {
        expect(getState('preload.sessionState').get(sid)).toMatchObject({ skipped: true });
        sawExpiredPartial = true;
      }
      await handleData(frame, host.conn);
      previousAt = at;
    }
    await vi.advanceTimersByTimeAsync(100);
    expect(sawExpiredPartial).toBe(true);
    const received = await readStoredFile(NEXT, file.name, true, sid);
    expect(received, 'the second recovery must rebuild the discarded partial file').not.toBeNull();
    expect(
      createHash('sha256')
        .update(new Uint8Array(await received!.arrayBuffer()))
        .digest('hex'),
    ).toBe(createHash('sha256').update(payload).digest('hex'));
    expect(target.wire.filter((frame) => frame.type === MSG.PRELOAD_START)).toHaveLength(3);
    expect(target.wire.filter((frame) => frame.type === MSG.PRELOAD_ABORT)).toHaveLength(0);
  });

  /** One healthy receiver completes while the other loses its route mid-stream. */
  async function interruptBroadcast() {
    const healthy = connection('healthy-listener');
    const flaky = interruptibleConnection('interrupted-listener');
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(healthy.peer, flaky.peer);
    publishPreload(file);
    setState('preload.ready', null);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    const ready = getState('preload.ready')!;
    expect(healthy.wire.at(-1)?.type).toBe(MSG.PRELOAD_END);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START]);
    flaky.interrupt();
    await vi.advanceTimersByTimeAsync(500);
    return { healthy, flaky, file, ready };
  }

  async function interruptResumedUnicast() {
    const result = await interruptBroadcast();
    const { flaky } = result;
    flaky.recover();
    flaky.channel.bufferedAmount = 1024 * 1024;
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_START]);
    flaky.interrupt();
    await vi.advanceTimersByTimeAsync(100);
    return result;
  }

  it.each(['cancel', 'source-released', 'connection-replaced', 'connection-closed'] as const)(
    'never revives a twice-interrupted unicast after %s',
    async (retirement) => {
      const { flaky } = await interruptResumedUnicast();
      if (retirement === 'cancel') cancelPreloadTransfer();
      if (retirement === 'source-released') setState('preload.ready', null);
      if (retirement === 'connection-replaced') {
        const replacement = connection(flaky.peer.id);
        installPeers(replacement.peer);
        bus.emit('network:peer-connection-replaced', flaky.peer.id);
      }
      if (retirement === 'connection-closed') {
        flaky.conn.open = false;
        bus.emit('network:peer-disconnected', flaky.peer.id);
      }
      flaky.recover();
      bus.emit('network:peer-ice-recovered', flaky.conn);
      await vi.advanceTimersByTimeAsync(100);
      expect(flaky.wire.filter((frame) => frame.type === MSG.PRELOAD_START)).toHaveLength(2);
      expect(flaky.wire.filter((frame) => frame.type === MSG.PRELOAD_END)).toHaveLength(0);
      expect(flaky.wire.filter((frame) => frame.type === MSG.PRELOAD_ABORT)).toHaveLength(
        retirement === 'cancel' || retirement === 'source-released' ? 1 : 0,
      );
    },
  );

  it('keeps a twice-interrupted unicast resumable after exact current-file promotion', async () => {
    const { flaky, ready } = await interruptResumedUnicast();
    setState('files.current', ready);
    setState('playlist.currentQueueItemId', NEXT);
    setState('preload.ready', null);
    setState('preload.nextQueueItemId', null);
    setState('preload.activeTarget', null);
    cancelPreloadTransfer(NEXT, true);
    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(flaky.wire.filter((frame) => frame.type === MSG.PRELOAD_START)).toHaveLength(3);
    expect(flaky.wire.at(-1)).toMatchObject({ type: MSG.PRELOAD_END, sessionId: ready.sessionId });
    expect(types(flaky.wire)).not.toContain(MSG.PRELOAD_ABORT);
  });

  it('does not duplicate a resumed lane while its delivery guard or capacity is pending', async () => {
    const { flaky } = await interruptBroadcast();
    let releaseGuard: ((allowed: boolean) => void) | undefined;
    const guard = vi.spyOn(peerTransport, 'canSendFileTo').mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        releaseGuard = resolve;
      }),
    );
    flaky.recover();
    flaky.channel.bufferedAmount = 1024 * 1024;
    bus.emit('network:peer-ice-recovered', flaky.conn);
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(0);
    expect(guard).toHaveBeenCalledTimes(1);
    releaseGuard!(true);
    await vi.advanceTimersByTimeAsync(100);
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_START]);
    flaky.channel.bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(100);
    expect(flaky.wire.filter((frame) => frame.type === MSG.PRELOAD_END)).toHaveLength(1);
  });

  it('retains the existing bounded capacity wait for unicast providers without recovery reports', async () => {
    const target = interruptibleConnection('unreported-unicast', false);
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(target.peer);
    publishPreload(file);
    const sending = unicastPreload(target.conn, file, NEXT, 7);
    await vi.advanceTimersByTimeAsync(100);
    target.interrupt();
    await vi.advanceTimersByTimeAsync(100);
    target.recover();
    bus.emit('network:peer-ice-recovered', target.conn);
    await vi.advanceTimersByTimeAsync(100);
    await sending;
    expect(types(target.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_CHUNK, MSG.PRELOAD_END]);
  });

  it.each(['current-first', 'future-first'] as const)(
    'preserves both resident lanes across ICE recovery when suspended %s',
    async (order) => {
      const target = interruptibleConnection(`two-residents-${order}`);
      const currentFile = new File(['current'], 'current.mp3', { type: 'audio/mpeg' });
      const futureFile = new File(['future'], 'future.mp3', { type: 'audio/mpeg' });
      installPeers(target.peer);
      publishPreload(currentFile);
      setState('files.current', getState('preload.ready'));
      setState('playlist.currentQueueItemId', NEXT);
      setState('playlist.items', [...getState('playlist.items'), item(FUTURE, futureFile)]);
      const futureMeta = {
        queueItemId: FUTURE,
        sessionId: 8,
        indexHint: 2,
        name: futureFile.name,
        mime: futureFile.type,
        size: futureFile.size,
        total: 1,
      };
      setState('preload.nextQueueItemId', FUTURE);
      setState('preload.activeTarget', futureMeta);
      setState('preload.ready', { ...futureMeta, blob: futureFile });
      const sends: Promise<void>[] = [];
      const startCurrent = () => sends.push(unicastPreload(target.conn, currentFile, NEXT, 7));
      const startFuture = () => sends.push(unicastPreload(target.conn, futureFile, FUTURE, 8));
      (order === 'current-first' ? startCurrent : startFuture)();
      await vi.advanceTimersByTimeAsync(10);
      (order === 'current-first' ? startFuture : startCurrent)();
      await vi.advanceTimersByTimeAsync(10);
      target.interrupt();
      await vi.advanceTimersByTimeAsync(100);
      await Promise.all(sends);
      expect(
        types(target.wire),
        'one resident must not abort the other during suspension',
      ).not.toContain(MSG.PRELOAD_ABORT);

      target.recover();
      const resumedAt = target.wire.length;
      bus.emit('network:peer-ice-recovered', target.conn);
      await vi.advanceTimersByTimeAsync(200);
      const resumed = target.wire.slice(resumedAt);
      expect(resumed.map((frame) => [frame.type, frame.queueItemId])).toEqual([
        [MSG.PRELOAD_START, NEXT],
        [MSG.PRELOAD_CHUNK, NEXT],
        [MSG.PRELOAD_END, NEXT],
        [MSG.PRELOAD_START, FUTURE],
        [MSG.PRELOAD_CHUNK, FUTURE],
        [MSG.PRELOAD_END, FUTURE],
      ]);
      expect(
        resumed
          .filter((frame) => frame.type === MSG.PRELOAD_START)
          .every((frame) => frame.restart === true),
      ).toBe(true);
    },
  );

  it('deduplicates suspended retries and prunes a replaced resident before admitting its successor', async () => {
    const { flaky, ready } = await interruptResumedUnicast();
    for (let i = 0; i < 3; i++) {
      await unicastPreload(flaky.conn, ready.blob, NEXT, ready.sessionId);
    }
    expect(types(flaky.wire)).not.toContain(MSG.PRELOAD_ABORT);
    const replacement = new File(['replacement'], 'replacement.mp3', { type: 'audio/mpeg' });
    publishPreload(replacement, ready.sessionId + 1);
    await unicastPreload(flaky.conn, replacement, NEXT, ready.sessionId + 1);
    expect(flaky.wire.filter((frame) => frame.type === MSG.PRELOAD_ABORT)).toEqual([
      { type: MSG.PRELOAD_ABORT, queueItemId: NEXT, sessionId: ready.sessionId },
    ]);
    cancelPreloadTransfer();
    expect(flaky.wire.filter((frame) => frame.type === MSG.PRELOAD_ABORT)).toEqual([
      { type: MSG.PRELOAD_ABORT, queueItemId: NEXT, sessionId: ready.sessionId },
      { type: MSG.PRELOAD_ABORT, queueItemId: NEXT, sessionId: ready.sessionId + 1 },
    ]);
    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(flaky.wire.filter((frame) => frame.type === MSG.PRELOAD_START)).toHaveLength(2);
  });

  it('resumes the receiver after recovery instead of aborting its partial session', async () => {
    const { flaky, ready } = await interruptBroadcast();
    // An abort sent now would arrive after recovery and could discard the resend.
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START]);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([
      MSG.PRELOAD_START,
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
    ]);
    for (const frame of flaky.wire) {
      expect(frame).toMatchObject({ queueItemId: NEXT, sessionId: ready.sessionId });
    }
    expect(flaky.wire[0]).not.toHaveProperty('restart');
    expect(flaky.wire[1]).toMatchObject({ skipped: false, restart: true });

    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(flaky.wire).toHaveLength(4);
  });

  it('waits for the transition that makes an interrupted route writable', async () => {
    const { flaky } = await interruptBroadcast();
    // A selected-pair change can report recovery while the route is still down.
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START]);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire).at(-1)).toBe(MSG.PRELOAD_END);
  });

  it('restarts a raw-state lane at a recovery report once its PC reads connecting (the PeerJS path)', async () => {
    const { flaky } = await interruptBroadcast();
    flaky.restarting();
    flaky.channel.bufferedAmount = 0;
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([
      MSG.PRELOAD_START,
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
    ]);
  });

  it.each([
    { name: 'only its owner heard the route interrupted', state: 'disconnected', ice: 'connected' },
    { name: 'its owner holds a restartable failed', state: 'failed', ice: 'connected' },
    { name: 'only its ICE transport failed', state: 'connected', ice: 'failed' },
  ] as const)('pauses an owner-view broadcast lane when $name (C5-8)', async ({ state, ice }) => {
    const healthy = connection('healthy-listener');
    const flaky = interruptibleConnection('owner-view-listener', true, 'view');
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(healthy.peer, flaky.peer);
    publishPreload(file);
    setState('preload.ready', null);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START]);

    flaky.pc.connectionState = state;
    flaky.pc.iceConnectionState = ice;
    (flaky.conn as unknown as { linkLiveness: LinkLiveness }).linkLiveness.routeChanged(
      flaky.pc as unknown as RTCPeerConnection,
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START]);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([
      MSG.PRELOAD_START,
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
    ]);
  });

  it('keeps an owner-view lane paused while its restart reads connecting, then restarts it on connected (C5-8)', async () => {
    const healthy = connection('healthy-listener');
    const flaky = interruptibleConnection('owner-view-restart', true, 'view');
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(healthy.peer, flaky.peer);
    publishPreload(file);
    setState('preload.ready', null);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    flaky.interrupt();
    await vi.advanceTimersByTimeAsync(500);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START]);

    // A selected-pair change reports recovery while the owner still holds the
    // interruption and the restarted route reads connecting.
    flaky.restarting();
    flaky.channel.bufferedAmount = 0;
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START]);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([
      MSG.PRELOAD_START,
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
    ]);
  });

  it('pauses an owner-view unicast whose interrupted route already reads connecting (C5-8)', async () => {
    const target = interruptibleConnection('owner-view-unicast', true, 'view');
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(target.peer);
    publishPreload(file);
    const sending = unicastPreload(target.conn, file, NEXT, 7);
    await vi.advanceTimersByTimeAsync(100);
    target.interrupt();
    target.restarting();
    await vi.advanceTimersByTimeAsync(100);
    await sending;
    expect(types(target.wire)).toEqual([MSG.PRELOAD_START]);

    target.recover();
    bus.emit('network:peer-ice-recovered', target.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(target.wire)).toEqual([
      MSG.PRELOAD_START,
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
    ]);
  });

  it.each([
    {
      verdict: 'pauses',
      outage: 'only its peer connection is disconnected',
      pc: 'disconnected',
      ice: 'connected',
    },
    {
      verdict: 'pauses',
      outage: 'only its ICE transport is disconnected',
      pc: 'connected',
      ice: 'disconnected',
    },
    {
      verdict: 'pauses',
      outage: 'only its peer connection failed',
      pc: 'failed',
      ice: 'connected',
    },
    { verdict: 'pauses', outage: 'only its ICE transport failed', pc: 'connected', ice: 'failed' },
    {
      verdict: 'aborts',
      outage: 'only its peer connection is closed',
      pc: 'closed',
      ice: 'connected',
    },
    {
      verdict: 'aborts',
      outage: 'only its ICE transport is closed',
      pc: 'connected',
      ice: 'closed',
    },
  ] as const)('$verdict a broadcast lane when $outage', async ({ verdict, pc, ice }) => {
    const healthy = connection('healthy-listener');
    const flaky = interruptibleConnection('split-state-listener');
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(healthy.peer, flaky.peer);
    publishPreload(file);
    setState('preload.ready', null);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START]);

    flaky.pc.connectionState = pc;
    flaky.pc.iceConnectionState = ice;
    await vi.advanceTimersByTimeAsync(500);
    const afterOutage =
      verdict === 'pauses' ? [MSG.PRELOAD_START] : [MSG.PRELOAD_START, MSG.PRELOAD_ABORT];
    expect(types(flaky.wire)).toEqual(afterOutage);

    // A recovery report while either field still reports the outage keeps waiting.
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual(afterOutage);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual(
      verdict === 'pauses'
        ? [MSG.PRELOAD_START, MSG.PRELOAD_START, MSG.PRELOAD_CHUNK, MSG.PRELOAD_END]
        : afterOutage,
    );
  });

  it('resumes the same tuple after the host promoted it to the current file', async () => {
    const { flaky, ready } = await interruptBroadcast();
    setState('files.current', ready);
    setState('playlist.currentQueueItemId', NEXT);
    setState('preload.nextQueueItemId', null);
    setState('preload.activeTarget', null);
    setState('preload.ready', null);
    cancelPreloadTransfer(NEXT, true);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START]);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([
      MSG.PRELOAD_START,
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
    ]);
  });

  it('sends the deferred abort when the paused preload is cancelled', async () => {
    const { flaky } = await interruptBroadcast();
    cancelPreloadTransfer();
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_ABORT]);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_ABORT]);
  });

  it('aborts instead of resuming when the paused tuple is no longer resident', async () => {
    const { flaky } = await interruptBroadcast();
    setState('preload.ready', null);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_ABORT]);
  });

  it('forgets a paused lane whose connection was replaced', async () => {
    const { flaky } = await interruptBroadcast();
    bus.emit('network:peer-connection-replaced', flaky.peer.id);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START]);
  });

  describe('as the receiving guest', () => {
    const SID = 41;
    const start = {
      type: MSG.PRELOAD_START,
      name: 'next.mp3',
      mime: 'audio/mpeg',
      total: 3,
      size: CHUNK_SIZE * 3,
      queueItemId: NEXT,
      sessionId: SID,
      skipped: false,
    };
    const chunk = (chunkIndex: number) => ({
      type: MSG.PRELOAD_CHUNK,
      chunk: new Uint8Array(CHUNK_SIZE).fill(chunkIndex + 1),
      chunkIndex,
      queueItemId: NEXT,
      sessionId: SID,
    });
    const end = { type: MSG.PRELOAD_END, name: 'next.mp3', queueItemId: NEXT, sessionId: SID };

    function becomeGuest() {
      const host = connection('restarting-host');
      setState('playlist.items', [
        item(CURRENT, new File(['old'], 'current.mp3')),
        item(NEXT, new File(['next'], 'next.mp3')),
      ]);
      setState('playlist.currentQueueItemId', CURRENT);
      setState('network.appRole', 'guest');
      setState('network.hostConn', host.conn);
      setState('network.connectionType', 'local');
      markQueueAuthorityReady(host.conn);
      resetInboundRateLimit(host.conn.peer);
      return host;
    }

    it('restarts a live partial session so a slow resend cannot outlast its watchdog', async () => {
      const host = becomeGuest();
      for (const frame of [start, chunk(0), chunk(1)]) await handleData(frame, host.conn);
      expect(getState('preload.sessionState').get(SID)).toMatchObject({ progress: 2 });
      // An overlapping lane's START still keeps the prefix.
      await handleData(start, host.conn);
      expect(getState('preload.sessionState').get(SID)).toMatchObject({ progress: 2 });

      // Recovery resends from chunk 0, more slowly than the 15 s progress watchdog.
      await handleData({ ...start, restart: true }, host.conn);
      expect(getState('preload.sessionState').get(SID)).toMatchObject({
        progress: 0,
        skipped: false,
      });
      await handleData(chunk(0), host.conn);
      await vi.advanceTimersByTimeAsync(10_000);
      await handleData(chunk(1), host.conn);
      await vi.advanceTimersByTimeAsync(10_000);
      await handleData(chunk(2), host.conn);
      await handleData(end, host.conn);
      await vi.advanceTimersByTimeAsync(100);
      expect(getState('preload.sessionState').get(SID)).toMatchObject({
        progress: 3,
        finalized: true,
        skipped: false,
      });
    });

    it('keeps a finalized preload when a restart arrives', async () => {
      const host = becomeGuest();
      for (const frame of [start, chunk(0), chunk(1), chunk(2), end]) {
        await handleData(frame, host.conn);
      }
      await vi.advanceTimersByTimeAsync(100);
      const finalized = getState('preload.sessionState').get(SID);
      expect(finalized?.finalized).toBe(true);

      await handleData({ ...start, restart: true }, host.conn);
      expect(getState('preload.sessionState').get(SID)).toBe(finalized);
    });
  });

  it('aborts at once on a provider that never reports ICE recovery', async () => {
    const healthy = connection('healthy-listener');
    const flaky = interruptibleConnection('peerjs-listener', false);
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(healthy.peer, flaky.peer);
    publishPreload(file);
    setState('preload.ready', null);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    flaky.interrupt();
    await vi.advanceTimersByTimeAsync(500);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_ABORT]);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_ABORT]);
  });

  it('still aborts a lane that stalls on a connected route', async () => {
    const healthy = connection('healthy-listener');
    const stalled = interruptibleConnection('stalled-listener');
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    installPeers(healthy.peer, stalled.peer);
    publishPreload(file);
    setState('preload.ready', null);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(types(stalled.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_ABORT]);

    stalled.recover();
    bus.emit('network:peer-ice-recovered', stalled.conn);
    await vi.advanceTimersByTimeAsync(100);
    expect(types(stalled.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_ABORT]);
  });
});

describe('the current file across a link interruption', () => {
  const types = (wire: Array<Record<string, unknown>>) => wire.map((frame) => frame.type);

  function publishCurrent(file: File, sessionId = 7): void {
    setState('playlist.items', [item(CURRENT, file)]);
    setState('playlist.currentQueueItemId', CURRENT);
    setState('files.current', {
      queueItemId: CURRENT,
      sessionId,
      indexHint: 0,
      name: file.name,
      mime: file.type,
      size: file.size,
      blob: file,
    });
  }

  /** The host re-detects the recovered route and evaluates the peer again. */
  function reclassify(peer: ConnectedPeer, connectionType: ConnectedPeer['connectionType']): void {
    setState(
      'network.connectedPeers',
      getState('network.connectedPeers').map((candidate) =>
        candidate.id === peer.id ? { ...candidate, connectionType } : candidate,
      ),
    );
    if (connectionType !== 'unknown') bus.emit('orchestrator:peer-evaluated', peer.id);
  }

  beforeEach(() => setState('network.appRole', 'host'));

  it('continues a broadcast from the first chunk the interrupted receiver did not get', async () => {
    const flaky = interruptibleConnection('mid-file');
    const healthy = connection('healthy');
    const file = new File([new Uint8Array(CHUNK_SIZE * 4)], 'a.mp3', { type: 'audio/mpeg' });
    installPeers(flaky.peer, healthy.peer);
    publishCurrent(file);
    flaky.channel.bufferedAmount = 0;
    vi.mocked(flaky.conn.send).mockImplementation((message) => {
      flaky.wire.push(message as Record<string, unknown>);
      if (flaky.wire.length === 3) flaky.interrupt();
    });

    const broadcast = transferSend.broadcastFile(file, CURRENT, 7);
    await vi.advanceTimersByTimeAsync(1_000);
    await broadcast;
    expect(types(flaky.wire)).toEqual([MSG.FILE_START, MSG.FILE_CHUNK, MSG.FILE_CHUNK]);
    expect(types(healthy.wire).at(-1)).toBe(MSG.FILE_END);

    // The route can report a recovery while it is still interrupted.
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(200);
    expect(flaky.wire).toHaveLength(3);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    reclassify(flaky.peer, 'unknown');
    await vi.advanceTimersByTimeAsync(500);
    reclassify(flaky.peer, 'local');
    await vi.advanceTimersByTimeAsync(500);
    expect(types(flaky.wire).slice(3)).toEqual([
      MSG.FILE_RESUME,
      MSG.FILE_CHUNK,
      MSG.FILE_CHUNK,
      MSG.FILE_END,
    ]);
    expect(flaky.wire[3]).toMatchObject({ queueItemId: CURRENT, sessionId: 7, startChunk: 2 });
    expect(flaky.wire[4]).toMatchObject({ chunkIndex: 2 });
  });

  it.each(['interrupted', 'unclassified'] as const)(
    'sends a track selected while the receiver was %s once its route is known again',
    async (missed) => {
      const flaky = interruptibleConnection('missed-start');
      const file = new File(['abc'], 'a.mp3', { type: 'audio/mpeg' });
      installPeers(flaky.peer);
      publishCurrent(file);
      flaky.channel.bufferedAmount = 0;
      if (missed === 'interrupted') flaky.interrupt();
      else reclassify(flaky.peer, 'unknown');

      await transferSend.broadcastFile(file, CURRENT, 7);
      expect(flaky.wire).toEqual([]);

      flaky.recover();
      bus.emit('network:peer-ice-recovered', flaky.conn);
      reclassify(flaky.peer, 'unknown');
      await vi.advanceTimersByTimeAsync(500);
      expect(flaky.wire, 'the receiver cannot take the header before its route is known').toEqual(
        [],
      );
      reclassify(flaky.peer, 'local');
      reclassify(flaky.peer, 'local');
      await vi.advanceTimersByTimeAsync(500);
      expect(types(flaky.wire)).toEqual([MSG.FILE_START, MSG.FILE_CHUNK, MSG.FILE_END]);

      // A later evaluation, as when another participant leaves, repeats nothing.
      bus.emit('orchestrator:peer-evaluated', flaky.peer.id);
      await vi.advanceTimersByTimeAsync(500);
      expect(flaky.wire).toHaveLength(3);
    },
  );

  it('leaves an interrupted receiver to its own file request when that one came first', async () => {
    const flaky = interruptibleConnection('asked-first');
    const file = new File(['abc'], 'a.mp3', { type: 'audio/mpeg' });
    installPeers(flaky.peer);
    publishCurrent(file);
    flaky.channel.bufferedAmount = 0;
    flaky.interrupt();
    await transferSend.broadcastFile(file, CURRENT, 7);
    flaky.recover();
    const request = transferSend.unicastFile(flaky.conn, file, 0, 7, {
      queueItemId: CURRENT,
      purpose: 'recovery',
    });
    bus.emit('network:peer-ice-recovered', flaky.conn);
    reclassify(flaky.peer, 'local');
    await vi.advanceTimersByTimeAsync(500);
    await request;
    expect(types(flaky.wire)).toEqual([MSG.FILE_START, MSG.FILE_CHUNK, MSG.FILE_END]);
  });

  it('does not send a missed track after the host selected another one', async () => {
    const flaky = interruptibleConnection('superseded');
    const file = new File(['abc'], 'a.mp3', { type: 'audio/mpeg' });
    installPeers(flaky.peer);
    publishCurrent(file);
    flaky.channel.bufferedAmount = 0;
    flaky.interrupt();
    await transferSend.broadcastFile(file, CURRENT, 7);
    publishCurrent(new File(['new'], 'b.mp3', { type: 'audio/mpeg' }), 8);
    flaky.recover();
    reclassify(flaky.peer, 'local');
    await vi.advanceTimersByTimeAsync(500);
    expect(flaky.wire).toEqual([]);
  });

  it('keeps a receiver whose link stands still for ten seconds in the broadcast', async () => {
    const slow = connection('standing-still');
    const file = new File([new Uint8Array(CHUNK_SIZE * 2)], 'a.mp3', { type: 'audio/mpeg' });
    installPeers(slow.peer);
    publishCurrent(file);
    slow.channel.bufferedAmount = 1024 * 1024;
    const broadcast = transferSend.broadcastFile(file, CURRENT, 7);
    await vi.advanceTimersByTimeAsync(10_000);
    slow.channel.bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(500);
    await broadcast;
    expect(types(slow.wire)).toEqual([
      MSG.FILE_START,
      MSG.FILE_CHUNK,
      MSG.FILE_CHUNK,
      MSG.FILE_END,
    ]);
  });

  it.each([false, true])(
    'preloads the next track that started while the receiver was away (selected since: %s)',
    async (promoted) => {
      const flaky = interruptibleConnection('missed-preload');
      const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
      installPeers(flaky.peer);
      publishPreload(file);
      setState('preload.ready', null);
      flaky.channel.bufferedAmount = 0;
      flaky.interrupt();
      schedulePreload(0);
      await vi.advanceTimersByTimeAsync(100);
      expect(flaky.wire).toEqual([]);

      if (promoted) {
        setState('files.current', getState('preload.ready'));
        setState('playlist.currentQueueItemId', NEXT);
        setState('preload.ready', null);
      }
      flaky.recover();
      bus.emit('network:peer-ice-recovered', flaky.conn);
      reclassify(flaky.peer, 'unknown');
      await vi.advanceTimersByTimeAsync(100);
      expect(flaky.wire).toEqual([]);
      reclassify(flaky.peer, 'local');
      reclassify(flaky.peer, 'local');
      await vi.advanceTimersByTimeAsync(500);
      expect(types(flaky.wire)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_CHUNK, MSG.PRELOAD_END]);
    },
  );

  it('sends both preloads that a receiver missed, the selected track first', async () => {
    const flaky = interruptibleConnection('missed-two-preloads');
    const file = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    const third = new File(['third'], 'third.mp3', { type: 'audio/mpeg' });
    installPeers(flaky.peer);
    publishPreload(file);
    setState('preload.ready', null);
    setState('playlist.items', [...getState('playlist.items'), item(FUTURE, third)]);
    flaky.channel.bufferedAmount = 0;
    flaky.interrupt();
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    setState('files.current', getState('preload.ready'));
    setState('playlist.currentQueueItemId', NEXT);
    setState('preload.ready', null);
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(getState('preload.ready')?.queueItemId).toBe(FUTURE);

    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    reclassify(flaky.peer, 'local');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(flaky.wire.map(({ type, queueItemId }) => [type, queueItemId])).toEqual(
      [NEXT, FUTURE].flatMap((id) => [
        [MSG.PRELOAD_START, id],
        [MSG.PRELOAD_CHUNK, id],
        [MSG.PRELOAD_END, id],
      ]),
    );
  });
});

describe('the current file while system audio is shared', () => {
  const types = (wire: Array<Record<string, unknown>>) => wire.map((frame) => frame.type);

  function publishCurrent(file: File): void {
    setState('playlist.items', [item(CURRENT, file)]);
    setState('playlist.currentQueueItemId', CURRENT);
    setState('files.current', {
      queueItemId: CURRENT,
      sessionId: 7,
      indexHint: 0,
      name: file.name,
      mime: file.type,
      size: file.size,
      blob: file,
    });
  }

  beforeEach(() => setState('network.appRole', 'host'));

  it.each(['broadcast', 'late join'] as const)(
    'ends an unfinished %s and sends the whole file after the share',
    async (kind) => {
      const slow = connection('slow', 10 * 1024 * 1024);
      const healthy = connection('healthy');
      const file = new File([new Uint8Array(CHUNK_SIZE * 2)], 'a.mp3', { type: 'audio/mpeg' });
      installPeers(slow.peer, healthy.peer);
      publishCurrent(file);
      const send = async ({ conn }: { conn: DataConnection }): Promise<void> =>
        transferSend.unicastFile(conn, file, 0, 7, { queueItemId: CURRENT, purpose: 'bootstrap' });
      const sending =
        kind === 'broadcast'
          ? transferSend.broadcastFile(file, CURRENT, 7)
          : Promise.all([send(slow), send(healthy)]);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(types(slow.wire)).toEqual([MSG.FILE_START]);
      expect(types(healthy.wire).at(-1)).toBe(MSG.FILE_END);
      const finished = [...healthy.wire];

      claimPlaybackOwner('system-audio');
      transferSend.holdCurrentFileTransfers();
      await vi.advanceTimersByTimeAsync(1_000);
      await sending;
      slow.channel.bufferedAmount = 0;
      bus.emit('orchestrator:peer-evaluated', slow.peer.id);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(types(slow.wire)).toEqual([MSG.FILE_START]);

      setPlaybackIdle();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(types(slow.wire).slice(1)).toEqual([
        MSG.FILE_START,
        MSG.FILE_CHUNK,
        MSG.FILE_CHUNK,
        MSG.FILE_END,
      ]);
      expect(healthy.wire).toEqual(finished);
    },
  );

  it('sends a file that was still parked when the share started', async () => {
    const guest = connection('parked');
    const file = new File(['abc'], 'a.mp3', { type: 'audio/mpeg' });
    installPeers(guest.peer);
    publishCurrent(file);
    const suspension = transferSend.beginPendingBroadcastSuspension();
    transferSend.broadcastFileDebounced(file, CURRENT, 7);
    claimPlaybackOwner('system-audio');
    transferSend.holdCurrentFileTransfers();
    transferSend.discardPendingBroadcastSuspension(suspension);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(guest.wire).toEqual([]);

    setPlaybackIdle();
    await vi.advanceTimersByTimeAsync(500);
    expect(types(guest.wire)).toEqual([MSG.FILE_START, MSG.FILE_CHUNK, MSG.FILE_END]);
  });

  it('starts at the first chunk again when the link was away before the share', async () => {
    const flaky = interruptibleConnection('away-then-share');
    const file = new File([new Uint8Array(CHUNK_SIZE * 4)], 'a.mp3', { type: 'audio/mpeg' });
    installPeers(flaky.peer);
    publishCurrent(file);
    flaky.channel.bufferedAmount = 0;
    vi.mocked(flaky.conn.send).mockImplementation((message) => {
      flaky.wire.push(message as Record<string, unknown>);
      if (flaky.wire.length === 3) flaky.interrupt();
    });
    const broadcast = transferSend.broadcastFile(file, CURRENT, 7);
    await vi.advanceTimersByTimeAsync(1_000);
    await broadcast;

    claimPlaybackOwner('system-audio');
    transferSend.holdCurrentFileTransfers();
    flaky.recover();
    bus.emit('network:peer-ice-recovered', flaky.conn);
    await vi.advanceTimersByTimeAsync(500);
    expect(flaky.wire).toHaveLength(3);

    setPlaybackIdle();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(flaky.wire[3]).toMatchObject({ type: MSG.FILE_START, startChunk: 0 });
    expect(types(flaky.wire).at(-1)).toBe(MSG.FILE_END);
  });

  it('sends a newcomer of the share the file afterwards, unless another track came', async () => {
    const early = connection('early');
    const file = new File(['abc'], 'a.mp3', { type: 'audio/mpeg' });
    installPeers(early.peer);
    publishCurrent(file);
    claimPlaybackOwner('system-audio');
    transferSend.rememberMissedCurrentFile(early.conn);
    setPlaybackIdle();
    await vi.advanceTimersByTimeAsync(500);
    expect(types(early.wire)).toEqual([MSG.FILE_START, MSG.FILE_CHUNK, MSG.FILE_END]);

    const late = connection('late');
    installPeers(early.peer, late.peer);
    claimPlaybackOwner('system-audio');
    transferSend.rememberMissedCurrentFile(late.conn);
    setState('playlist.currentQueueItemId', NEXT);
    setState('files.current', null);
    setPlaybackIdle();
    await vi.advanceTimersByTimeAsync(500);
    expect(late.wire).toEqual([]);
  });

  it('sends the file once to a device that also asks for it when the share ends', async () => {
    const guest = connection('asks-too');
    const file = new File([new Uint8Array(CHUNK_SIZE * 3)], 'a.mp3', { type: 'audio/mpeg' });
    installPeers(guest.peer);
    publishCurrent(file);
    initRecovery();
    claimPlaybackOwner('system-audio');
    transferSend.rememberMissedCurrentFile(guest.conn);

    // The host's PAUSE after the share makes a device without the file ask for it.
    setPlaybackIdle();
    await vi.advanceTimersByTimeAsync(40);
    expect(types(guest.wire)).toEqual([MSG.FILE_START]);
    const answering = handleData(
      {
        type: MSG.REQUEST_CURRENT_FILE,
        requestId: 1,
        queueItemId: CURRENT,
        name: file.name,
        reason: 'no_buffer',
      },
      guest.conn,
    );
    await vi.advanceTimersByTimeAsync(1_000);
    await answering;

    const chunks = guest.wire.filter((frame) => frame.type === MSG.FILE_CHUNK);
    expect(chunks.map((frame) => frame.chunkIndex)).toEqual([0, 1, 2]);
    expect(types(guest.wire).at(-1)).toBe(MSG.FILE_END);
  });

  it('sends no held file when the demo takes over from the share', async () => {
    const guest = connection('demo');
    const file = new File(['abc'], 'a.mp3', { type: 'audio/mpeg' });
    installPeers(guest.peer);
    publishCurrent(file);
    claimPlaybackOwner('system-audio');
    transferSend.rememberMissedCurrentFile(guest.conn);

    // The demo ends the share first and every outgoing file right after it.
    setPlaybackIdle();
    cancelOutgoingFileTransfers();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(guest.wire).toEqual([]);
  });
});

describe('completed preload duplicate control isolation', () => {
  it.each([
    { chunks: 65, pace: 'five-ms' },
    { chunks: 256, pace: 'batch-fifty-ms' },
  ])(
    'keeps PAUSE deliverable during legacy duplicate chunks ($chunks / $pace)',
    async ({ chunks, pace }) => {
      const target = connection(`legacy-replay-${pace}`);
      const file = new File([new Uint8Array(CHUNK_SIZE * chunks)], 'next.mp3', {
        type: 'audio/mpeg',
      });
      installPeers(target.peer);
      publishPreload(file);
      setState('preload.ready', null);
      schedulePreload(0);
      await vi.advanceTimersByTimeAsync(500);
      const ready = getState('preload.ready')!;
      const frames = [...target.wire];
      expect(frames.filter((frame) => frame.type === MSG.PRELOAD_CHUNK)).toHaveLength(chunks);
      await unicastPreload(target.conn, file, NEXT, ready.sessionId);
      expect(target.wire).toEqual(frames);

      // Older hosts can still produce the duplicate stream. Replay the real
      // sender frames through protocol validation and the real RAM receiver.
      resetPreloadReceiveAuthority();
      setState('network.connectedPeers', []);
      setState('network.appRole', 'guest');
      setState('network.hostConn', target.conn);
      setState('network.connectionType', 'local');
      markQueueAuthorityReady(target.conn);
      resetInboundRateLimit(target.conn.peer);
      for (const frame of frames) await handleData(frame, target.conn);
      const resident = getState('preload.ready');
      expect(getState('preload.sessionState').get(ready.sessionId)?.finalized).toBe(true);
      const onPause = vi.fn();
      registerHandlers({ [MSG.PAUSE]: onPause });
      let replayedChunks = 0;
      for (const frame of frames) {
        await handleData(frame, target.conn);
        if (frame.type === MSG.PRELOAD_CHUNK) {
          replayedChunks++;
          if (pace === 'five-ms') await vi.advanceTimersByTimeAsync(5);
          if (pace === 'batch-fifty-ms' && replayedChunks % 5 === 0)
            await vi.advanceTimersByTimeAsync(50);
        }
      }
      await handleData(
        { type: MSG.PAUSE, time: 0, queueItemId: CURRENT, reason: 'pause' },
        target.conn,
      );
      expect(onPause).toHaveBeenCalledOnce();
      expect(getState('preload.ready')).toBe(resident);

      const validChunk = frames.find((frame) => frame.type === MSG.PRELOAD_CHUNK)!;
      const guard = isActiveHostPreloadChunkForRateLimitForTests;
      expect(guard(validChunk, target.conn)).toBe(true);
      for (const invalid of [
        { ...validChunk, sessionId: ready.sessionId + 1 },
        { ...validChunk, queueItemId: CURRENT },
        { ...validChunk, chunkIndex: chunks },
        { ...validChunk, chunk: new Uint8Array(1) },
        { ...validChunk, unexpected: true },
      ]) {
        expect(guard(invalid, target.conn)).toBe(false);
      }
      expect(guard(validChunk, connection(target.conn.peer).conn)).toBe(false);
    },
  );
});
