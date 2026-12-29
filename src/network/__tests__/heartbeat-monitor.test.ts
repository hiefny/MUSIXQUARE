import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers, getManagedTimer } from '../../core/timers.ts';
import type { ConnectedPeer, DataConnection } from '../../types/index.ts';

const mocks = vi.hoisted(() => ({
  broadcastDeviceList: vi.fn(),
  detachHostPeerConnection: vi.fn(),
}));

vi.mock('../peer-state.ts', () => ({
  broadcastDeviceList: mocks.broadcastDeviceList,
}));
vi.mock('../host-peer-departure.ts', () => ({
  detachHostPeerConnection: mocks.detachHostPeerConnection,
}));
vi.mock('../../core/log.ts', () => ({
  log: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

/** The two channels of a Standard-room connection, open from the start. */
class FakeChannel extends EventTarget {
  binaryType: BinaryType = 'arraybuffer';
  readyState: RTCDataChannelState = 'open';
  constructor(readonly label: string) {
    super();
  }
  send(): void {}
  close(): void {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.dispatchEvent(new Event('close'));
  }
}

class FakePeerConnection extends EventTarget {
  connectionState: RTCPeerConnectionState = 'connected';
  close(): void {
    this.connectionState = 'closed';
  }
  state(value: RTCPeerConnectionState): void {
    this.connectionState = value;
    this.dispatchEvent(new Event('connectionstatechange'));
  }
}

type CloseMock = ReturnType<typeof vi.fn<() => void>>;
type TestConnection = DataConnection & { close: CloseMock };

function makeConnection(
  peer: string,
  options: {
    open?: boolean;
    connectionState?: RTCPeerConnectionState;
    dataState?: RTCDataChannelState;
    controlState?: RTCDataChannelState;
    close?: CloseMock;
  } = {},
): TestConnection {
  return {
    peer,
    open: options.open ?? true,
    close: options.close ?? vi.fn<() => void>(),
    peerConnection:
      options.connectionState === undefined
        ? undefined
        : { connectionState: options.connectionState },
    dataChannel: options.dataState === undefined ? undefined : { readyState: options.dataState },
    controlChannel:
      options.controlState === undefined ? undefined : { readyState: options.controlState },
  } as unknown as TestConnection;
}

function makePeer(
  id: string,
  conn: DataConnection,
  lastHeartbeat: number,
  overrides: Partial<ConnectedPeer> = {},
): ConnectedPeer {
  return {
    id,
    slot: 1,
    conn,
    isOp: false,
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    connectionType: 'local',
    isDataTarget: true,
    joinOrder: 1,
    lastHeartbeat,
    label: id,
    ...overrides,
  };
}

function installPeers(peers: ConnectedPeer[]): void {
  setState('network.connectedPeers', peers);
  setState(
    'network.activeHostConnByPeerId',
    new Map(peers.map((peer) => [peer.id, peer.conn as DataConnection])),
  );
}

describe('host heartbeat monitor', () => {
  it('honors only an exact bounded ICE recovery lease before cleaning a failed PC', async () => {
    const conn = makeConnection('recovering', {
      connectionState: 'failed',
      dataState: 'open',
      controlState: 'open',
    });
    Object.assign(conn, {
      linkLiveness: { phase: 'recovering', recoveryDeadline: Date.now() + 15_000 },
    });
    installPeers([makePeer(conn.peer, conn, performance.now() - 90_000)]);
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
    initHeartbeatMonitor();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.detachHostPeerConnection).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.detachHostPeerConnection).toHaveBeenCalledWith(conn.peer, conn);
  });

  it('honors the real lease of a Standard-room connection through a restart until its grace closes it', async () => {
    // The lease as the link-liveness owner publishes it (RO-15), not a copied
    // deadline: a bound CloudflareDataConnection whose original route failed.
    const { CloudflareDataConnection } = await import('../transport/cloudflare-signaling.ts');
    const conn = new CloudflareDataConnection('standard-lease');
    conn.iceRestartBinding = 'negotiation_heartbeat_01';
    const pc = new FakePeerConnection();
    const bulk = new FakeChannel('musixquare-data');
    const control = new FakeChannel('musixquare-control');
    conn.attach(pc as unknown as RTCPeerConnection, bulk as unknown as RTCDataChannel);
    conn.attach(pc as unknown as RTCPeerConnection, control as unknown as RTCDataChannel);
    await vi.advanceTimersByTimeAsync(0);
    expect(conn.open).toBe(true);
    pc.state('failed');
    expect(conn.iceRecoveryDeadline).toBe(Date.now() + 15_000);
    installPeers([makePeer(conn.peer, conn, performance.now() - 90_000)]);
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
    initHeartbeatMonitor();

    await vi.advanceTimersByTimeAsync(5_000);
    // A restart inside the interruption keeps the same, non-renewing lease.
    expect(conn.beginIceRestart()).toBe(true);
    expect(conn.iceRecoveryDeadline).toBe(1_000_000 + 15_000);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.detachHostPeerConnection).not.toHaveBeenCalled();
    expect(conn.open).toBe(true);

    // The owner's grace ends the link at 15 s; the monitor's next tick then
    // detaches the stale peer at its ordinary threshold.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(conn.open).toBe(false);
    expect(mocks.detachHostPeerConnection).toHaveBeenCalledExactlyOnceWith(conn.peer, conn);
  });

  it.each([
    ['ahead', 120_000],
    ['back', -120_000],
  ])(
    'keeps an answering guest and still finds real silence while the device clock is set %s',
    async (_direction, stepMs) => {
      const conn = makeConnection('guest', {
        connectionState: 'connected',
        dataState: 'open',
        controlState: 'open',
      });
      installPeers([makePeer(conn.peer, conn, performance.now())]);
      setState('setup.sessionStarted', true);
      const { initHeartbeatMonitor, recordPeerHeartbeat } = await import('../heartbeat-monitor.ts');
      initHeartbeatMonitor();

      // The step falls between the guest's last answer and the next check.
      await vi.advanceTimersByTimeAsync(4_500);
      recordPeerHeartbeat(conn);
      vi.setSystemTime(Date.now() + stepMs);
      await vi.advanceTimersByTimeAsync(500);
      expect(mocks.detachHostPeerConnection).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(85_000);
      expect(mocks.detachHostPeerConnection).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.detachHostPeerConnection).toHaveBeenCalledExactlyOnceWith(conn.peer, conn);
    },
  );

  it('ignores a recovery lease longer than one transport grace and detaches at the ordinary threshold', async () => {
    const failedWithChannels = (peer: string) =>
      makeConnection(peer, { connectionState: 'failed', dataState: 'open', controlState: 'open' });
    const bounded = failedWithChannels('bounded');
    const overlong = failedWithChannels('overlong');
    // At the 10 s check one lease has exactly 15_000 ms left, the other 15_001.
    Object.assign(bounded, {
      linkLiveness: { phase: 'recovering', recoveryDeadline: Date.now() + 10_000 + 15_000 },
    });
    Object.assign(overlong, {
      linkLiveness: { phase: 'recovering', recoveryDeadline: Date.now() + 10_000 + 15_001 },
    });
    installPeers([
      makePeer(bounded.peer, bounded, performance.now()),
      makePeer(overlong.peer, overlong, performance.now(), { joinOrder: 2, slot: 2 }),
    ]);
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
    initHeartbeatMonitor();

    // Within the ordinary 8 s failed-transport threshold neither is stale.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.detachHostPeerConnection).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.detachHostPeerConnection).toHaveBeenCalledOnce();
    expect(mocks.detachHostPeerConnection).toHaveBeenCalledWith(overlong.peer, overlong);
  });

  beforeEach(() => {
    clearAllManagedTimers();
    resetState();
    bus.clear();
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);

    mocks.detachHostPeerConnection.mockImplementation(
      (peerId: string, expectedConnection: DataConnection | null | undefined) => {
        const peers = getState('network.connectedPeers');
        const peer = peers.find(
          (candidate) =>
            candidate.id === peerId &&
            (candidate.conn as DataConnection | null | undefined) === expectedConnection,
        );
        if (!peer) return null;

        const remainingPeers = peers.filter((candidate) => candidate !== peer);
        setState('network.connectedPeers', remainingPeers);
        const activeConnections = new Map(getState('network.activeHostConnByPeerId'));
        if (activeConnections.get(peerId) === expectedConnection) activeConnections.delete(peerId);
        setState('network.activeHostConnByPeerId', activeConnections);
        return {
          peer,
          remainingPeers,
          connection: expectedConnection ?? null,
          label: peer.label,
        };
      },
    );
  });

  afterEach(() => {
    clearAllManagedTimers();
    bus.clear();
    vi.useRealTimers();
  });

  it('starts from an already-started setup snapshot and stops when the session ends', async () => {
    const conn = makeConnection('guest');
    installPeers([makePeer(conn.peer, conn, performance.now())]);
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');

    initHeartbeatMonitor();

    expect(getManagedTimer('heartbeat-monitor')).not.toBeNull();

    // Leaving clears every managed timer; the next tick also stops by itself.
    setState('setup.sessionStarted', false);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(getManagedTimer('heartbeat-monitor')).toBeNull();
    expect(mocks.detachHostPeerConnection).not.toHaveBeenCalled();
  });

  it('runs only while a guest is connected and re-arms for the first guest', async () => {
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
    initHeartbeatMonitor();
    expect(getManagedTimer('heartbeat-monitor')).toBeNull();

    const conn = makeConnection('guest');
    const guest = makePeer(conn.peer, conn, performance.now(), { status: 'connecting' });
    installPeers([guest]);
    expect(getManagedTimer('heartbeat-monitor')).toBeNull();

    installPeers([{ ...guest, status: 'connected' }]);
    expect(getManagedTimer('heartbeat-monitor')).not.toBeNull();

    installPeers([]);
    expect(getManagedTimer('heartbeat-monitor')).toBeNull();
  });

  it('keeps its cadence while ping replies republish the peer list', async () => {
    const conn = makeConnection('guest', { open: false });
    const guest = makePeer(conn.peer, conn, performance.now() - 4_000);
    installPeers([guest]);
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
    initHeartbeatMonitor();

    for (let second = 0; second < 5; second += 1) {
      await vi.advanceTimersByTimeAsync(1_000);
      setState('network.connectedPeers', [{ ...guest }]);
    }

    expect(mocks.detachHostPeerConnection).toHaveBeenCalledWith(conn.peer, conn);
  });

  it('does not run in a PRO room, whose runtime keeps the peer list empty', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
    initHeartbeatMonitor();
    // The server-owned PRO directory is projected without transport peers.
    setState('network.connectedPeers', []);

    expect(getManagedTimer('heartbeat-monitor')).toBeNull();
  });

  it.each([
    {
      name: 'closed transport',
      threshold: 8_000,
      connection: () => makeConnection('guest', { open: false }),
    },
    {
      name: 'recovering transport',
      threshold: 30_000,
      connection: () => makeConnection('guest', { connectionState: 'disconnected' }),
    },
    {
      name: 'live transport',
      threshold: 90_000,
      connection: () =>
        makeConnection('guest', {
          connectionState: 'connected',
          dataState: 'open',
          controlState: 'open',
        }),
    },
    {
      name: 'failed peer connection',
      threshold: 8_000,
      connection: () =>
        makeConnection('guest', {
          connectionState: 'failed',
          dataState: 'open',
          controlState: 'open',
        }),
    },
    {
      name: 'closed peer connection',
      threshold: 8_000,
      connection: () =>
        makeConnection('guest', {
          connectionState: 'closed',
          dataState: 'open',
          controlState: 'open',
        }),
    },
    {
      name: 'new peer connection',
      threshold: 30_000,
      connection: () => makeConnection('guest', { connectionState: 'new' }),
    },
    {
      name: 'connecting peer connection',
      threshold: 30_000,
      connection: () => makeConnection('guest', { connectionState: 'connecting' }),
    },
    {
      name: 'disconnected peer connection with a closed control channel',
      threshold: 8_000,
      connection: () =>
        makeConnection('guest', {
          connectionState: 'disconnected',
          dataState: 'open',
          controlState: 'closed',
        }),
    },
    {
      name: 'connected peer connection whose data channel is still connecting',
      threshold: 8_000,
      connection: () =>
        makeConnection('guest', {
          connectionState: 'connected',
          dataState: 'connecting',
          controlState: 'open',
        }),
    },
  ])('uses the exact $threshold ms grace for a $name', async ({ threshold, connection }) => {
    const conn = connection();
    installPeers([makePeer(conn.peer, conn, performance.now() - (threshold - 5_000))]);
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
    initHeartbeatMonitor();

    await vi.advanceTimersByTimeAsync(5_000);

    expect(mocks.detachHostPeerConnection).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5_000);

    expect(mocks.detachHostPeerConnection).toHaveBeenCalledOnce();
    expect(mocks.detachHostPeerConnection).toHaveBeenCalledWith(conn.peer, conn);
  });

  it.each([
    {
      name: 'its data channel is not open',
      open: true,
      dataState: 'connecting',
      controlState: 'open',
    },
    {
      name: 'its control channel is not open',
      open: true,
      dataState: 'open',
      controlState: 'closing',
    },
    { name: 'the connection is not open', open: false, dataState: 'open', controlState: 'open' },
  ] as const)(
    'ignores a bounded ICE recovery lease when $name',
    async ({ open, dataState, controlState }) => {
      const conn = makeConnection('lease', {
        open,
        connectionState: 'failed',
        dataState,
        controlState,
      });
      Object.assign(conn, {
        linkLiveness: { phase: 'recovering', recoveryDeadline: Date.now() + 15_000 },
      });
      installPeers([makePeer(conn.peer, conn, performance.now() - 3_000)]);
      setState('setup.sessionStarted', true);
      const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
      initHeartbeatMonitor();

      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.detachHostPeerConnection).not.toHaveBeenCalled();

      // The lease still has 5 s left, but the 8 s threshold applies.
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.detachHostPeerConnection).toHaveBeenCalledExactlyOnceWith(conn.peer, conn);
    },
  );

  it('records heartbeat only for the exact connected connection', async () => {
    const staleAlias = makeConnection('reused-peer');
    const exactConn = makeConnection('exact-peer');
    const replacedConn = makeConnection('reused-peer');
    installPeers([
      makePeer(replacedConn.peer, replacedConn, performance.now() - 9_000),
      makePeer(exactConn.peer, exactConn, performance.now() - 9_000, { joinOrder: 2, slot: 2 }),
    ]);
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor, recordPeerHeartbeat } = await import('../heartbeat-monitor.ts');

    recordPeerHeartbeat(staleAlias);
    recordPeerHeartbeat(exactConn);
    initHeartbeatMonitor();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(mocks.detachHostPeerConnection).toHaveBeenCalledOnce();
    expect(mocks.detachHostPeerConnection).toHaveBeenCalledWith(replacedConn.peer, replacedConn);
    expect(exactConn.close).not.toHaveBeenCalled();
  });

  it('rejects a heartbeat observed while the peer is disconnected', async () => {
    const conn = makeConnection('disconnected-peer');
    const disconnectedPeer = makePeer(conn.peer, conn, performance.now() - 9_000, {
      status: 'disconnected',
    });
    installPeers([disconnectedPeer]);
    const { initHeartbeatMonitor, recordPeerHeartbeat } = await import('../heartbeat-monitor.ts');

    recordPeerHeartbeat(conn);
    installPeers([{ ...disconnectedPeer, status: 'connected' }]);
    setState('setup.sessionStarted', true);
    initHeartbeatMonitor();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(mocks.detachHostPeerConnection).toHaveBeenCalledWith(conn.peer, conn);
  });

  it('stops monitoring when a host connection appears', async () => {
    const peerConn = makeConnection('guest');
    installPeers([makePeer(peerConn.peer, peerConn, performance.now() - 100_000)]);
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
    initHeartbeatMonitor();
    expect(getManagedTimer('heartbeat-monitor')).not.toBeNull();

    setState('network.hostConn', makeConnection('host'));
    await vi.advanceTimersByTimeAsync(5_000);

    expect(getManagedTimer('heartbeat-monitor')).toBeNull();
    expect(mocks.detachHostPeerConnection).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.detachHostPeerConnection).not.toHaveBeenCalled();
  });

  it('detaches every stale peer before close, tolerates close errors, then emits and broadcasts', async () => {
    const order: string[] = [];
    const firstConn = makeConnection('first', {
      open: false,
      close: vi.fn(() => {
        order.push('close:first');
        throw new Error('synchronous close failure');
      }),
    });
    const secondConn = makeConnection('second', {
      open: false,
      close: vi.fn(() => {
        order.push('close:second');
      }),
    });
    installPeers([
      makePeer(firstConn.peer, firstConn, performance.now() - 9_000),
      makePeer(secondConn.peer, secondConn, performance.now() - 9_000, {
        joinOrder: 2,
        slot: 2,
      }),
    ]);
    mocks.detachHostPeerConnection.mockImplementation((peerId: string, expectedConnection) => {
      order.push(`detach:${peerId}`);
      const peer = getState('network.connectedPeers').find(
        (candidate) => candidate.id === peerId && candidate.conn === expectedConnection,
      );
      return peer
        ? { peer, remainingPeers: [], connection: expectedConnection, label: peer.label }
        : null;
    });
    mocks.broadcastDeviceList.mockImplementation(() => order.push('broadcast'));
    bus.on('network:peer-disconnected', (peerId) => order.push(`disconnect:${peerId}`));
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
    initHeartbeatMonitor();

    await vi.advanceTimersByTimeAsync(5_000);

    expect(order).toEqual([
      'detach:first',
      'detach:second',
      'close:first',
      'close:second',
      'disconnect:first',
      'disconnect:second',
      'broadcast',
    ]);
    expect(mocks.broadcastDeviceList).toHaveBeenCalledOnce();
  });

  it('names heartbeat-stale as the cause when it closes a stale connection', async () => {
    const conn = makeConnection('stale', { open: false });
    installPeers([makePeer(conn.peer, conn, performance.now() - 9_000)]);
    setState('setup.sessionStarted', true);
    const { initHeartbeatMonitor } = await import('../heartbeat-monitor.ts');
    initHeartbeatMonitor();

    await vi.advanceTimersByTimeAsync(5_000);

    expect(mocks.detachHostPeerConnection).toHaveBeenCalledWith(conn.peer, conn);
    expect(conn.close).toHaveBeenCalledExactlyOnceWith('heartbeat-stale');
  });
});
