/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import {
  getProStartObservations,
  resetProStartObservations,
} from '../../diagnostics/pro-start-observations.ts';
import type { QueueItemId } from '../../types/index.ts';
import type { ProRoomSignalingAccess } from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  type ProRoomSnapshot,
} from '../contracts.ts';
import {
  PRO_ROOM_CLOCK_WAIT_MAX_MS,
  ServerProRoomNetworkBridge,
  onProRoomRealtimeConnection,
  onProRoomRealtimeEvent,
  proRoomServerBridge,
} from '../network-bridge.ts';
import { ProRoomSessionController, type ProRoomSessionApiForTests } from '../session-controller.ts';
import { sendProRoomRealtime } from '../realtime-sender.ts';
import { msUntilProRoomDeadline } from '../server-deadline.ts';
import { ProRoomPlaybackController } from '../playback-controller.ts';
import {
  registerProPlaybackMediaEndpoint,
  resetProPlaybackAuthorityHooks,
  type ProPlaybackMediaEndpoint,
} from '../playback-authority-hooks.ts';
import { proHeartbeat } from './__helpers__/pro-heartbeat.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';

type SocketListener = (event: { data?: unknown; reason?: string }) => void;

const PRO_SIGNALING_WEBSOCKET_PROTOCOL = 'mxqr.pro-signaling.v1';
const PRO_SIGNALING_TICKET_PROTOCOL_PREFIX = 'mxqr.ticket.';

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readyState = FakeWebSocket.CONNECTING;
  readonly sent: string[] = [];
  closeCode: number | null = null;
  closeReason: string | null = null;
  closeCount = 0;
  private readonly listeners = new Map<string, Set<SocketListener>>();

  readonly protocols: string[];

  constructor(
    readonly url: string,
    protocols: string | string[] = [],
  ) {
    this.protocols = typeof protocols === 'string' ? [protocols] : [...protocols];
    FakeWebSocket.instances.push(this);
  }

  addEventListener(event: string, listener: SocketListener): void {
    const listeners = this.listeners.get(event) ?? new Set<SocketListener>();
    listeners.add(listener);
    this.listeners.set(event, listeners);
  }

  removeEventListener(event: string, listener: SocketListener): void {
    this.listeners.get(event)?.delete(listener);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.closeCount += 1;
    this.closeCode = code ?? null;
    this.closeReason = reason ?? null;
    this.dispatch('close');
  }

  dispatch(event: string, data?: unknown): void {
    if (event === 'open') this.readyState = FakeWebSocket.OPEN;
    if (event === 'close') this.readyState = FakeWebSocket.CLOSED;
    for (const listener of this.listeners.get(event) ?? []) {
      listener({ data, reason: event === 'close' ? (this.closeReason ?? '') : undefined });
    }
  }
}

const ROOM_CODE = '000001';
const PARTICIPANT_ID = 'participant_00001';
const INCARNATION_ID = 'presence_0000000001';
const MEMBER_ID = 'member_0000000001';
const OWNER_CAPABILITIES = [
  'queue.mutate',
  'playback.control',
  'effects.control',
  'asset.upload',
  'members.manage',
  'room.configure',
] as const;

function snapshot(): ProRoomSnapshot {
  return proSnapshot({
    roomCode: ROOM_CODE,
    status: 'active',
    runtime: 'awake',
    revision: 4,
    playlistRevision: 0,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [],
    currentQueueItemId: null,
    playback: {
      coordinatorEpoch: 2,
      revision: 0,
      state: 'idle',
      queueItemId: null,
      positionSeconds: 0,
      youtubeVideoId: null,
      youtubeSubIndex: null,
      updatedAtMs: 1,
    },
    presence: {
      coordinatorEpoch: 2,
      revision: 3,
      participants: [
        {
          participantId: PARTICIPANT_ID,
          memberId: MEMBER_ID,
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Equal member',
          devicePlatform: 'other',
          role: 'owner',
          capabilities: [...OWNER_CAPABILITIES],
          joinedAtMs: 1,
        },
      ],
    },
    quota: {
      limitBytes: PRO_ROOM_QUOTA_BYTES,
      perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
      usedBytes: 0,
      reservedBytes: 0,
    },
    viewer: {
      memberId: MEMBER_ID,
      memberDisplayNumber: 0,
      isAuthenticated: true,
      participantId: PARTICIPANT_ID,
      presenceIncarnationId: INCARNATION_ID,
      displayName: 'Equal member',
      role: 'owner',
      capabilities: [...OWNER_CAPABILITIES],
    },
    administrators: [
      {
        memberId: MEMBER_ID,
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Equal member',
        role: 'owner',
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': true,
          'chat.notice': true,
        },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
    ],
  });
}

function access(): ProRoomSignalingAccess {
  return {
    ticket: `${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
    expiresAtMs: 10_000,
    role: 'member',
    coordinatorEpoch: 2,
    presenceIncarnationId: INCARNATION_ID,
    ticketSequence: 1,
    pendingPlaybackTransition: null,
  };
}

function chatControlSnapshot(
  revision: number,
  eventId: string,
  frozen = false,
): Record<string, unknown> {
  return {
    type: 'pro-realtime',
    version: 1,
    roomCode: ROOM_CODE,
    coordinatorEpoch: 2,
    eventId,
    channel: 'chat-control-snapshot',
    payload: {
      revision,
      frozen,
      filterEnabled: false,
      slowmodeSeconds: 0,
      muted: false,
    },
    sender: {
      participantId: 'server',
      presenceIncarnationId: 'server-chat-state',
      displayName: 'MUSIXQUARE',
    },
  };
}

async function openBridge(bridge: ServerProRoomNetworkBridge): Promise<FakeWebSocket> {
  const connecting = bridge.connect(snapshot(), access());
  const socket = FakeWebSocket.instances.at(-1);
  if (!socket) throw new Error('fake socket was not created');
  socket.dispatch('open');
  await connecting;
  return socket;
}

it.each(['same epoch', 'advanced epoch'] as const)(
  'keeps the latest socket when an older concurrent ticket response arrives late in the %s',
  async (epochCase) => {
    const bridge = new ServerProRoomNetworkBridge();
    const renamedSnapshot = snapshot();
    renamedSnapshot.revision += 1;
    renamedSnapshot.presence.revision += 1;
    renamedSnapshot.viewer!.displayName = 'Updated owner';
    renamedSnapshot.presence.participants[0]!.displayName = 'Updated owner';
    renamedSnapshot.administrators[0]!.displayName = 'Updated owner';
    const latestSnapshot = snapshot();
    const latestAccess = { ...access(), ticketSequence: 3 };
    if (epochCase === 'advanced epoch') {
      // A completed nickname edit triggers account attachment and a new ticket.
      // Owner PIN rotation can then advance the room while that response waits.
      Object.assign(latestSnapshot, structuredClone(renamedSnapshot));
      latestSnapshot.revision += 1;
      latestSnapshot.presence.revision += 1;
      latestSnapshot.presence.coordinatorEpoch += 1;
      latestSnapshot.playback.coordinatorEpoch += 1;
      latestAccess.coordinatorEpoch += 1;
      latestAccess.ticketSequence = 1;
    }
    let releaseOlderTicket!: (value: ProRoomSignalingAccess) => void;
    const api = {
      createSession: vi.fn(async () => snapshot()),
      attachCurrentAccount: vi.fn(async () => renamedSnapshot),
      heartbeat: vi.fn(async () => proHeartbeat(latestSnapshot)),
      createSignalingTicket: vi
        .fn()
        .mockResolvedValueOnce(access())
        .mockImplementationOnce(
          () =>
            new Promise<ProRoomSignalingAccess>((resolve) => {
              releaseOlderTicket = resolve;
            }),
        )
        .mockResolvedValueOnce(latestAccess),
      clearPresenceIdentity: vi.fn(),
      closeSessionFenced: vi.fn(async () => {}),
    } as unknown as ProRoomSessionApiForTests;
    const controller = new ProRoomSessionController(api, bridge, {
      snapshot: () => {},
      authority: () => {},
      cleared: () => {},
    });
    const joined = controller.join({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    FakeWebSocket.instances[0]!.dispatch('open');
    await joined;
    if (epochCase === 'same epoch') {
      FakeWebSocket.instances[0]!.dispatch('close');
      controller.invalidateControlChannel();
    }
    const olderRefresh = (
      epochCase === 'advanced epoch'
        ? controller.attachCurrentAccount()
        : controller.refreshSignaling()
    ).catch((error) => error);
    await vi.waitFor(() => expect(releaseOlderTicket).toBeTypeOf('function'));
    const heartbeat = controller.heartbeat();
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2));
    const latest = FakeWebSocket.instances[1]!;
    latest.dispatch('open');
    await heartbeat;
    releaseOlderTicket({ ...access(), ticketSequence: 2 });
    await vi.advanceTimersByTimeAsync(0);
    // A real server rejects sequence 2 after accepting sequence 3. Deliver that
    // native handshake failure if the old response incorrectly opened a socket.
    if (FakeWebSocket.instances.length > 2) FakeWebSocket.instances[2]!.dispatch('error');
    await olderRefresh;
    expect(latest.closeCount).toBe(0);
    expect(bridge.connected).toBe(true);
    bridge.disconnect();
  },
);

it.each(['connecting', 'open'] as const)(
  'rejects a duplicate ticket before replacing its %s socket',
  async (phase) => {
    const bridge = new ServerProRoomNetworkBridge();
    const opening = bridge.connect(snapshot(), access());
    const socket = FakeWebSocket.instances[0]!;
    if (phase === 'open') {
      socket.dispatch('open');
      await opening;
    }
    await expect(bridge.reconfigure(snapshot(), access())).rejects.toThrow(
      'PRO_ROOM_SIGNALING_TICKET_SUPERSEDED',
    );
    expect(socket.closeCount).toBe(0);
    expect(FakeWebSocket.instances).toHaveLength(1);
    if (phase === 'connecting') {
      socket.dispatch('open');
      await opening;
    }
    expect(bridge.connected).toBe(true);
    bridge.disconnect();
  },
);

it('reconnects with a new ticket and permits a sequence reset in a new room epoch', async () => {
  const bridge = new ServerProRoomNetworkBridge();
  const oldSocket = await openBridge(bridge);
  oldSocket.dispatch('close');
  const nextAccess = { ...access(), ticketSequence: 2 };
  expect(bridge.refreshCredentials(snapshot(), nextAccess)).toBe(false);
  const reconnecting = bridge.reconfigure(snapshot(), nextAccess);
  const reconnectedSocket = FakeWebSocket.instances[1]!;
  reconnectedSocket.dispatch('open');
  await reconnecting;
  expect(bridge.connected).toBe(true);
  const nextSnapshot = snapshot();
  nextSnapshot.presence.coordinatorEpoch = 3;
  nextSnapshot.playback.coordinatorEpoch = 3;
  const nextEpochAccess = { ...access(), coordinatorEpoch: 3 };
  expect(bridge.refreshCredentials(nextSnapshot, nextEpochAccess)).toBe(false);
  const replacing = bridge.reconfigure(nextSnapshot, nextEpochAccess);
  FakeWebSocket.instances[2]!.dispatch('open');
  await replacing;
  expect(reconnectedSocket.closeCount).toBe(1);
  expect(bridge.connected).toBe(true);
  bridge.disconnect();
});

it('allows the same ticket to retry after a failed opening without an active socket', async () => {
  const bridge = new ServerProRoomNetworkBridge();
  const opening = bridge.connect(snapshot(), access());
  FakeWebSocket.instances[0]!.dispatch('error');
  await expect(opening).rejects.toThrow('PRO_SIGNALING_START_FAILED');
  const retrying = bridge.reconfigure(snapshot(), access());
  FakeWebSocket.instances[1]!.dispatch('open');
  await retrying;
  expect(bridge.connected).toBe(true);
  bridge.disconnect();
});

it.each(['new room', 'new presence'] as const)(
  'allows a fresh ticket identity for a %s',
  async (replacement) => {
    const bridge = new ServerProRoomNetworkBridge();
    const oldSocket = await openBridge(bridge);
    const nextSnapshot = snapshot();
    const nextAccess = access();
    if (replacement === 'new room') {
      nextSnapshot.roomCode = '000002';
      nextSnapshot.presence.coordinatorEpoch = 1;
      nextSnapshot.playback.coordinatorEpoch = 1;
      nextAccess.coordinatorEpoch = 1;
    } else {
      nextSnapshot.viewer!.presenceIncarnationId = 'presence_0000000002';
      nextAccess.presenceIncarnationId = nextSnapshot.viewer!.presenceIncarnationId;
    }
    const connecting = bridge.reconfigure(nextSnapshot, nextAccess);
    const nextSocket = FakeWebSocket.instances[1]!;
    nextSocket.dispatch('open');
    await connecting;
    expect(oldSocket.closeCount).toBe(1);
    expect(bridge.connected).toBe(true);
    bridge.disconnect();
  },
);

function clockRequests(socket: FakeWebSocket): Array<Record<string, unknown>> {
  return socket.sent
    .map((raw) => JSON.parse(raw) as Record<string, unknown>)
    .filter((frame) => frame.channel === 'clock');
}

function requestIdOf(request: Record<string, unknown>): unknown {
  return (request.payload as Record<string, unknown>).requestId;
}

/**
 * A four-timestamp reply (RFC 5905): the server's integer wall time at the
 * request's arrival (t1) and at the reply's send (t2).
 */
function answerClockStamps(
  socket: FakeWebSocket,
  request: Record<string, unknown>,
  serverReceivedAtMs: number,
  serverSentAtMs: number,
): void {
  const payload = request.payload as Record<string, unknown>;
  socket.dispatch(
    'message',
    JSON.stringify({
      type: 'pro-clock',
      version: 2,
      requestId: payload.requestId,
      clientSentAtMs: payload.clientSentAtMs,
      serverReceivedAtMs,
      serverSentAtMs,
    }),
  );
}

/** A reply from a server that held the request for no time: t1 = t2. */
function answerClockRequest(
  socket: FakeWebSocket,
  request: Record<string, unknown>,
  serverTimeMs: number,
): void {
  answerClockStamps(socket, request, serverTimeMs, serverTimeMs);
}

function clockRecords(
  kind: 'clock-request' | 'clock-sample' | 'clock-discontinuity' | 'clock-round' | 'clock-wait',
) {
  return getProStartObservations()
    .filter((record) => record.kind === kind)
    .map((record) => record.detail);
}

function createSnapshotPlaybackController(state: 'playing' | 'paused' = 'playing') {
  const current = snapshot();
  const queueItemId = '40000000-0000-4000-8000-000000000001' as QueueItemId;
  current.playlist = [
    { queueItemId, name: 'Late join', source: { kind: 'youtube', videoId: 'dQw4w9WgXcQ' } },
  ];
  current.currentQueueItemId = queueItemId;
  current.playback = {
    ...current.playback,
    revision: 1,
    state,
    queueItemId,
    positionSeconds: 23,
    updatedAtMs: 10_000,
    youtubeSubIndex: 0,
    youtubeVideoId: 'dQw4w9WgXcQ',
  };
  setState('room.context', {
    kind: 'pro',
    roomId: ROOM_CODE,
    role: 'member',
    coordinatorId: null,
    epoch: current.presence.coordinatorEpoch,
    snapshotRevision: current.revision,
    capabilities: [],
  });
  const prepare = vi.fn<ProPlaybackMediaEndpoint['prepare']>(async (request) => ({
    status: 'ready',
    authority: request.authority,
    queueItemId: request.queueItemId,
    mediaKind: 'youtube',
    durationSeconds: 180,
    youtubeSubIndex: 0,
    youtubeVideoId: 'dQw4w9WgXcQ',
  }));
  const commit = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => ({
    status: 'applied',
    authority: request.authority,
  }));
  const unregister = registerProPlaybackMediaEndpoint({ prepare, commit });
  const execute = vi.fn();
  const reportReady = vi.fn();
  const runHeartbeat = vi.fn(async (_force?: boolean): Promise<void> => undefined);
  const controller = new ProRoomPlaybackController({
    isActive: () => true,
    getCanonicalSnapshot: () => current,
    getPlaylistSnapshot: () => current,
    capturePlaylistLease: () => ({ generation: 1, roomCode: ROOM_CODE }),
    isPlaylistLeaseCurrent: () => true,
    getRoomAbortSignal: () => undefined,
    subscribePlaylistProjection: () => () => undefined,
    runHeartbeat,
    reportPlaybackTransitionReady: reportReady,
    executePlaybackCommand: execute,
    recoverTerminalSession: vi.fn().mockResolvedValue(undefined),
  });
  return { controller, current, prepare, commit, execute, reportReady, runHeartbeat, unregister };
}

beforeEach(() => {
  resetState();
  resetProStartObservations();
  FakeWebSocket.instances = [];
  vi.useFakeTimers();
  vi.setSystemTime(1_000);
  vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
  (
    window as Window & { __MUSIXQUARE_TRANSPORT__?: Record<string, unknown> }
  ).__MUSIXQUARE_TRANSPORT__ = {
    provider: 'cloudflare',
    signalingUrl: 'wss://signal.example.test/api/rooms',
  };
});

afterEach(() => {
  delete (window as Window & { __MUSIXQUARE_TRANSPORT__?: Record<string, unknown> })
    .__MUSIXQUARE_TRANSPORT__;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetState();
});

describe('coordinator-free PRO server channel', () => {
  it('binds the chat port before connection callbacks and keeps the current socket after a stale close', async () => {
    const bridge = proRoomServerBridge;
    bridge.disconnect();
    expect(sendProRoomRealtime('chat', { text: 'not connected' })).toBe(false);
    const onConnected = vi.fn((connected: boolean) => {
      if (connected)
        expect(sendProRoomRealtime('chat', { text: 'first connected frame' })).toBe(true);
    });
    const unsubscribe = onProRoomRealtimeConnection(onConnected);
    try {
      const first = await openBridge(bridge);
      expect(onConnected).toHaveBeenCalledWith(true);
      expect(first.sent.map((frame) => JSON.parse(frame))).toContainEqual(
        expect.objectContaining({
          type: 'pro-realtime',
          version: 1,
          channel: 'chat',
          payload: { text: 'first connected frame' },
        }),
      );
      const opening = bridge.reconfigure(snapshot(), { ...access(), ticketSequence: 2 });
      expect(sendProRoomRealtime('chat', { text: 'connecting' })).toBe(false);
      const replacement = FakeWebSocket.instances.at(-1)!;
      replacement.dispatch('open');
      await opening;
      const firstCount = first.sent.length;
      first.dispatch('close');
      expect(sendProRoomRealtime('chat', { text: 'current socket' })).toBe(true);
      expect(first.sent).toHaveLength(firstCount);
      expect(JSON.parse(replacement.sent.at(-1)!)).toMatchObject({
        channel: 'chat',
        payload: { text: 'current socket' },
      });
      replacement.dispatch('close');
      expect(sendProRoomRealtime('chat', { text: 'closed' })).toBe(false);
    } finally {
      unsubscribe();
      bridge.disconnect();
    }
    expect(sendProRoomRealtime('chat', { text: 'left' })).toBe(false);
  });

  it('opens the direct room WebSocket without constructing a peer topology', async () => {
    const rtcConstructor = vi.fn(() => {
      throw new Error('RTCPeerConnection must not be constructed');
    });
    vi.stubGlobal('RTCPeerConnection', rtcConstructor);
    const bridge = new ServerProRoomNetworkBridge();

    const socket = await openBridge(bridge);
    const url = new URL(socket.url);

    expect(url.origin).toBe('wss://signal.example.test');
    expect(url.pathname).toBe('/api/pro-rooms/000001/ws');
    expect(url.search).toBe('');
    expect(socket.protocols).toEqual([
      PRO_SIGNALING_WEBSOCKET_PROTOCOL,
      `${PRO_SIGNALING_TICKET_PROTOCOL_PREFIX}${access().ticket}`,
    ]);
    expect(rtcConstructor).not.toHaveBeenCalled();
    expect(getState('network.hostConn')).toBeNull();
    expect(getState('network.connectedPeers')).toEqual([]);
    expect(getState('network.myId')).toBe(PARTICIPANT_ID);
    expect(getState('network.isOperator')).toBe(true);

    bridge.disconnect();
  });

  it('requires a new socket when the authenticated sender display name changes', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const originalSocket = await openBridge(bridge);
    const renamed: ProRoomSnapshot = {
      ...snapshot(),
      revision: 5,
      presence: {
        ...snapshot().presence,
        revision: 4,
        participants: snapshot().presence.participants.map((participant) => ({
          ...participant,
          displayName: 'Renamed member',
        })),
      },
      viewer: {
        ...snapshot().viewer!,
        displayName: 'Renamed member',
      },
    };
    const replacementAccess: ProRoomSignalingAccess = {
      ...access(),
      ticket: `${'c'.repeat(32)}.${'D'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
      ticketSequence: 2,
    };

    expect(bridge.refreshCredentials(renamed, replacementAccess)).toBe(false);
    expect(originalSocket.readyState).toBe(FakeWebSocket.OPEN);
    expect(getState('network.myDeviceLabel')).toBe('Equal member');

    const replacing = bridge.reconfigure(renamed, replacementAccess);
    const replacementSocket = FakeWebSocket.instances.at(-1);
    if (!replacementSocket || replacementSocket === originalSocket) {
      throw new Error('replacement fake socket was not created');
    }
    replacementSocket.dispatch('open');
    await replacing;

    expect(originalSocket.readyState).toBe(FakeWebSocket.CLOSED);
    expect(originalSocket.closeReason).toBe('PRO_SOCKET_REPLACED');
    expect(getState('network.myDeviceLabel')).toBe('Renamed member');
    bridge.disconnect();
  });

  it('rejects late frames from a superseded socket generation', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const received: unknown[] = [];
    const unsubscribe = onProRoomRealtimeEvent((frame) => received.push(frame));

    try {
      const originalSocket = await openBridge(bridge);
      const replacementAccess: ProRoomSignalingAccess = {
        ...access(),
        ticket: `${'c'.repeat(32)}.${'D'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
        ticketSequence: 2,
      };
      const replacing = bridge.reconfigure(snapshot(), replacementAccess);
      const replacementSocket = FakeWebSocket.instances.at(-1);
      if (!replacementSocket || replacementSocket === originalSocket) {
        throw new Error('replacement fake socket was not created');
      }
      replacementSocket.dispatch('open');
      await replacing;

      const currentSnapshot = chatControlSnapshot(8, 'control-current');
      const lateServerEvent = {
        type: 'pro-server-event',
        version: 1,
        roomCode: ROOM_CODE,
        coordinatorEpoch: 2,
        event: { type: 'pro-room-invalidated', source: 'superseded-socket' },
      };
      const lateHigherRevision = chatControlSnapshot(9, 'control-late', true);

      replacementSocket.dispatch('message', JSON.stringify(currentSnapshot));
      originalSocket.dispatch('message', JSON.stringify(lateServerEvent));
      originalSocket.dispatch('message', JSON.stringify(lateHigherRevision));

      expect(received).toEqual([currentSnapshot]);
    } finally {
      unsubscribe();
      bridge.disconnect();
    }
  });

  it('accepts only increasing chat-control revisions within each socket generation', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const received: unknown[] = [];
    const unsubscribe = onProRoomRealtimeEvent((frame) => received.push(frame));

    try {
      const originalSocket = await openBridge(bridge);
      const revision8 = chatControlSnapshot(8, 'control-revision-8');
      const staleRevision7 = chatControlSnapshot(7, 'control-revision-7', true);
      const conflictingRevision8 = chatControlSnapshot(8, 'control-revision-8-conflict', true);
      const revision9 = chatControlSnapshot(9, 'control-revision-9', true);

      for (const frame of [revision8, staleRevision7, conflictingRevision8, revision9]) {
        originalSocket.dispatch('message', JSON.stringify(frame));
      }
      expect(received).toEqual([revision8, revision9]);

      const replacementAccess: ProRoomSignalingAccess = {
        ...access(),
        ticket: `${'e'.repeat(32)}.${'F'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
        ticketSequence: 2,
      };
      const replacing = bridge.reconfigure(snapshot(), replacementAccess);
      const replacementSocket = FakeWebSocket.instances.at(-1);
      if (!replacementSocket || replacementSocket === originalSocket) {
        throw new Error('replacement fake socket was not created');
      }
      replacementSocket.dispatch('open');
      await replacing;

      const replacementHydration = chatControlSnapshot(9, 'control-replacement-hydration', true);
      replacementSocket.dispatch('message', JSON.stringify(replacementHydration));

      expect(received).toEqual([revision8, revision9, replacementHydration]);
    } finally {
      unsubscribe();
      bridge.disconnect();
    }
  });

  it('closes and releases a socket whose initial connection reports an error', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const connected: boolean[] = [];
    const unsubscribe = onProRoomRealtimeConnection((value) => connected.push(value));
    const opening = bridge.connect(snapshot(), access());
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error('fake socket was not created');

    socket.dispatch('error');

    await expect(opening).rejects.toThrow('PRO_SIGNALING_START_FAILED');
    expect(socket.readyState).toBe(FakeWebSocket.CLOSED);
    expect(socket.closeReason).toBe('PRO_CONNECT_FAILED');
    expect(bridge.connected).toBe(false);
    expect(getState('network.isConnecting')).toBe(false);
    expect(connected).toEqual([false]);
    unsubscribe();
  });

  it('keeps a timed-out attempt closed when a delayed open event arrives', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const opening = bridge.connect(snapshot(), access());
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error('fake socket was not created');

    const rejected = expect(opening).rejects.toThrow('PRO_ROOM_CONNECT_TIMEOUT');
    await vi.advanceTimersByTimeAsync(15_000);
    await rejected;

    expect(socket.readyState).toBe(FakeWebSocket.CLOSED);
    expect(socket.closeCount).toBe(1);
    expect(getState('network.isConnecting')).toBe(false);

    socket.dispatch('open');

    expect(socket.readyState).toBe(FakeWebSocket.CLOSED);
    expect(socket.closeCount).toBe(2);
    expect(socket.closeReason).toBe('PRO_CONNECT_FAILED');
    expect(bridge.connected).toBe(false);
  });

  it('does not let a superseded timeout tear down the replacement generation', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const firstOpening = bridge.connect(snapshot(), access());
    const firstSocket = FakeWebSocket.instances.at(-1);
    if (!firstSocket) throw new Error('first fake socket was not created');
    const firstRejected = expect(firstOpening).rejects.toThrow('PRO_ROOM_CONNECT_TIMEOUT');

    const replacementAccess: ProRoomSignalingAccess = {
      ...access(),
      ticket: `${'c'.repeat(32)}.${'D'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
      ticketSequence: 2,
    };
    const replacing = bridge.reconfigure(snapshot(), replacementAccess);
    const replacementSocket = FakeWebSocket.instances.at(-1);
    if (!replacementSocket || replacementSocket === firstSocket) {
      throw new Error('replacement fake socket was not created');
    }
    replacementSocket.dispatch('open');
    await replacing;

    await vi.advanceTimersByTimeAsync(15_000);
    await firstRejected;

    expect(firstSocket.readyState).toBe(FakeWebSocket.CLOSED);
    expect(replacementSocket.readyState).toBe(FakeWebSocket.OPEN);
    expect(bridge.connected).toBe(true);
    expect(getState('network.isConnecting')).toBe(false);
    bridge.disconnect();
  });

  it.each([1_000, 9_000_000])(
    'waits for a real clock response before restoring a running snapshot at local time %i',
    async (localTimeMs) => {
      vi.setSystemTime(localTimeMs);
      resetProPlaybackAuthorityHooks();
      const bridge = proRoomServerBridge;
      const socket = await openBridge(bridge);
      const { controller, current, commit, execute, reportReady, unregister } =
        createSnapshotPlaybackController();
      try {
        // OPEN only schedules clock probes. A ready local endpoint can beat the
        // first response, so the snapshot has no trustworthy current server time.
        const restoring = controller.restorePersistedPlayback(current);
        await vi.advanceTimersByTimeAsync(100);
        expect(bridge.clockCalibrated).toBe(false);
        expect.soft(commit).not.toHaveBeenCalled();

        for (const request of clockRequests(socket)) answerClockRequest(socket, request, 12_000);
        await vi.advanceTimersByTimeAsync(220);
        await restoring;
        expect(commit).toHaveBeenCalledOnce();
        // The running YouTube checkpoint is already past its instant, so the
        // restore settles at a planned participant-local instant three seconds
        // ahead (25s now -> 28s then) instead of seeking during release.
        expect(commit.mock.calls[0]?.[0]).toEqual(
          expect.objectContaining({
            committedPlaybackRevision: 1,
            positionSeconds: expect.closeTo(28, 0),
            scheduleDelayMs: expect.closeTo(3_000, -2),
          }),
        );
        // Late joining is participant-local; it must not rendezvous the room.
        expect(execute).not.toHaveBeenCalled();
        expect(reportReady).not.toHaveBeenCalled();
      } finally {
        controller.resetPlaylistRuntime();
        unregister();
        bridge.disconnect();
      }
    },
  );

  it('measures a deadline of the server by the server clock once it is calibrated', async () => {
    vi.setSystemTime(1_000);
    const bridge = proRoomServerBridge;
    const socket = await openBridge(bridge);
    try {
      expect(msUntilProRoomDeadline(72_000)).toBeNull();
      await vi.advanceTimersByTimeAsync(100);
      for (const request of clockRequests(socket)) answerClockRequest(socket, request, 12_000);
      expect(msUntilProRoomDeadline(72_000)).toBeCloseTo(60_000, -3);
    } finally {
      bridge.disconnect();
    }
    expect(msUntilProRoomDeadline(72_000)).toBeNull();
  });

  async function calibratedSnapshotRestore() {
    vi.setSystemTime(1_000);
    resetProPlaybackAuthorityHooks();
    const bridge = proRoomServerBridge;
    const socket = await openBridge(bridge);
    const harness = createSnapshotPlaybackController();
    await vi.advanceTimersByTimeAsync(100);
    for (const request of clockRequests(socket)) answerClockRequest(socket, request, 12_000);
    expect(bridge.clockCalibrated).toBe(true);
    return { bridge, ...harness };
  }

  function readyFor(request: Parameters<ProPlaybackMediaEndpoint['prepare']>[0]) {
    return {
      status: 'ready' as const,
      authority: request.authority,
      queueItemId: request.queueItemId,
      mediaKind: 'youtube' as const,
      durationSeconds: 180,
      youtubeSubIndex: 0,
      youtubeVideoId: 'dQw4w9WgXcQ',
    };
  }

  it('re-arms an overrun YouTube restore at a fresh planned instant instead of seeking', async () => {
    const { bridge, controller, current, prepare, commit, unregister } =
      await calibratedSnapshotRestore();
    try {
      // A cold first player load outlasts the whole planned lead.
      prepare.mockImplementationOnce(async (request) => {
        vi.setSystemTime(Date.now() + 5_000);
        return readyFor(request);
      });
      await controller.restorePersistedPlayback(current);
      await vi.advanceTimersByTimeAsync(0);

      expect(prepare).toHaveBeenCalledTimes(2);
      expect(commit).toHaveBeenCalledOnce();
      const [first, second] = prepare.mock.calls.map(([request]) => request);
      const committed = commit.mock.calls[0]![0];
      // The re-arm settles at its own plan, so release only presses play.
      expect(committed.positionSeconds).toBe(second!.positionSeconds);
      expect(committed.positionSeconds).toBeGreaterThan(first!.positionSeconds + 4.9);
      expect(committed.scheduleDelayMs).toBeCloseTo(3_000, -2);
    } finally {
      controller.resetPlaylistRuntime();
      unregister();
      bridge.disconnect();
    }
  });

  it('genuinely retries a failed YouTube restore preparation before the next heartbeat', async () => {
    const { bridge, controller, current, prepare, commit, unregister } =
      await calibratedSnapshotRestore();
    try {
      prepare.mockImplementationOnce(async (request) => ({
        status: 'failed',
        authority: request.authority,
        queueItemId: request.queueItemId,
        reason: 'timeout',
      }));
      await controller.restorePersistedPlayback(current);
      await vi.advanceTimersByTimeAsync(0);

      // The catch-up shares the snapshot authority; it must not merely observe
      // the settled failure and leave the participant silent for 15 seconds.
      expect(prepare).toHaveBeenCalledTimes(2);
      expect(commit).toHaveBeenCalledOnce();
      expect(commit.mock.calls[0]![0].positionSeconds).toBe(
        prepare.mock.calls[1]![0].positionSeconds,
      );
    } finally {
      controller.resetPlaylistRuntime();
      unregister();
      bridge.disconnect();
    }
  });

  it.each([
    ['released', 'ready'],
    ['failed twice', 'failed'],
  ] as const)(
    'shows the loading state while a YouTube restore prepares until it is %s',
    async (_label, outcome) => {
      const { bridge, controller, current, prepare, unregister } =
        await calibratedSnapshotRestore();
      const loading: boolean[] = [];
      const stopListening = bus.on('pro-playback:transition-loading', (value) => {
        loading.push(value);
      });
      const duringPrepare: boolean[][] = [];
      prepare.mockImplementation(async (request) => {
        duringPrepare.push([...loading]);
        return outcome === 'ready'
          ? readyFor(request)
          : {
              status: 'failed' as const,
              authority: request.authority,
              queueItemId: request.queueItemId,
              reason: 'timeout' as const,
            };
      });
      try {
        await controller.restorePersistedPlayback(current);
        await vi.advanceTimersByTimeAsync(0);

        // The silent iframe shows a spinner, never a pressable room control,
        // and the spinner ends so a failed endpoint can be rejoined by Play.
        expect(duringPrepare.length).toBeGreaterThan(0);
        for (const seen of duringPrepare) expect(seen).toEqual([true]);
        expect(loading).toEqual([true, false]);
      } finally {
        stopListening();
        controller.resetPlaylistRuntime();
        unregister();
        bridge.disconnect();
      }
    },
  );

  it('restores an exact paused snapshot immediately while the device clock is behind', async () => {
    vi.setSystemTime(1_000);
    resetProPlaybackAuthorityHooks();
    const bridge = proRoomServerBridge;
    await openBridge(bridge);
    const { controller, current, commit, unregister } = createSnapshotPlaybackController('paused');
    try {
      await controller.restorePersistedPlayback(current);
      await vi.advanceTimersByTimeAsync(0);
      expect(bridge.clockCalibrated).toBe(false);
      expect(commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ state: 'paused', positionSeconds: 23, scheduleDelayMs: 0 }),
      );
    } finally {
      controller.resetPlaylistRuntime();
      unregister();
      bridge.disconnect();
    }
  });

  it('waits for a clock when an unchanged command overtakes the first snapshot clock read', async () => {
    vi.setSystemTime(9_000_000);
    resetProPlaybackAuthorityHooks();
    const bridge = proRoomServerBridge;
    const socket = await openBridge(bridge);
    const { controller, current, commit, execute, unregister } = createSnapshotPlaybackController();
    // The surrounding recovery cases model a listener. This case also sends a
    // human play command, so its participant needs delegated playback control.
    setState('room.context', {
      ...getState('room.context'),
      capabilities: ['playback.control'],
    });
    try {
      const restoring = controller.restorePersistedPlayback(current);
      await vi.advanceTimersByTimeAsync(100);
      execute.mockResolvedValue({
        schemaVersion: 1,
        roomCode: ROOM_CODE,
        status: 'unchanged',
        transition: null,
        playback: current.playback,
        serverTimeMs: 12_000,
      });
      await controller.enqueueIntent({
        kind: 'play',
        roomId: ROOM_CODE,
        roomEpoch: current.presence.coordinatorEpoch,
        queueItemId: current.playback.queueItemId,
        positionSeconds: 23,
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(execute).toHaveBeenCalledOnce();
      expect(bridge.clockCalibrated).toBe(false);
      expect(commit).not.toHaveBeenCalled();
      for (const request of clockRequests(socket)) {
        const sentAt = (request.payload as { clientSentAtMs: number }).clientSentAtMs;
        answerClockRequest(socket, request, 12_000 - (Date.now() - sentAt) / 2);
      }
      await vi.advanceTimersByTimeAsync(0);
      // The overdue running YouTube checkpoint joins at a planned instant
      // three seconds ahead rather than seeking during an immediate release.
      expect(commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ positionSeconds: 28, scheduleDelayMs: 3_000 }),
      );
      await vi.advanceTimersByTimeAsync(220);
      await restoring;
      expect(commit).toHaveBeenCalledOnce();
    } finally {
      controller.resetPlaylistRuntime();
      unregister();
      bridge.disconnect();
    }
  });

  it('keeps a paused snapshot immediate when clock calibration finishes during media preparation', async () => {
    vi.setSystemTime(9_000_000);
    resetProPlaybackAuthorityHooks();
    const bridge = proRoomServerBridge;
    const socket = await openBridge(bridge);
    const { controller, current, prepare, commit, unregister } =
      createSnapshotPlaybackController('paused');
    let finishPreparation!: () => void;
    prepare.mockImplementationOnce(
      (request) =>
        new Promise((resolve) => {
          finishPreparation = () =>
            resolve({
              status: 'ready',
              authority: request.authority,
              queueItemId: request.queueItemId,
              mediaKind: 'youtube',
              durationSeconds: 180,
              youtubeSubIndex: 0,
              youtubeVideoId: 'dQw4w9WgXcQ',
            });
        }),
    );
    try {
      await controller.restorePersistedPlayback(current);
      await vi.advanceTimersByTimeAsync(100);
      expect(prepare).toHaveBeenCalledOnce();
      expect(commit).not.toHaveBeenCalled();
      expect(bridge.clockCalibrated).toBe(false);
      for (const request of clockRequests(socket)) answerClockRequest(socket, request, 12_000);
      expect(bridge.clockCalibrated).toBe(true);
      finishPreparation();
      await vi.advanceTimersByTimeAsync(0);
      expect(commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ state: 'paused', positionSeconds: 23, scheduleDelayMs: 0 }),
      );
    } finally {
      controller.resetPlaylistRuntime();
      unregister();
      bridge.disconnect();
    }
  });

  it('lets a newer live COMMIT overtake a snapshot waiting for its first clock response', async () => {
    vi.setSystemTime(9_000_000);
    resetProPlaybackAuthorityHooks();
    const bridge = proRoomServerBridge;
    const socket = await openBridge(bridge);
    const { controller, current, commit, unregister } = createSnapshotPlaybackController();
    try {
      const restoring = controller.restorePersistedPlayback(current);
      await vi.advanceTimersByTimeAsync(100);
      controller.acceptCommit({
        type: 'pro-playback-commit',
        transitionId: null,
        serverTimeMs: 12_000,
        executeAtMs: 12_000,
        playback: { ...current.playback, revision: 2, positionSeconds: 60, updatedAtMs: 12_000 },
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(bridge.clockCalibrated).toBe(false);
      expect(commit).not.toHaveBeenCalled();
      for (const request of clockRequests(socket)) {
        const sentAt = (request.payload as { clientSentAtMs: number }).clientSentAtMs;
        answerClockRequest(socket, request, 12_000 - (Date.now() - sentAt) / 2);
      }
      await vi.advanceTimersByTimeAsync(0);
      expect(commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ committedPlaybackRevision: 2, positionSeconds: 60 }),
      );
      await vi.advanceTimersByTimeAsync(220);
      await restoring;
      expect(commit).toHaveBeenCalledOnce();
    } finally {
      controller.resetPlaylistRuntime();
      unregister();
      bridge.disconnect();
    }
  });

  it('settles an uncalibrated snapshot wait and restores on a later calibrated heartbeat', async () => {
    vi.setSystemTime(9_000_000);
    resetProPlaybackAuthorityHooks();
    const bridge = proRoomServerBridge;
    const socket = await openBridge(bridge);
    const { controller, current, commit, unregister } = createSnapshotPlaybackController();
    try {
      const restoring = controller.restorePersistedPlayback(current);
      await vi.advanceTimersByTimeAsync(1_000);
      await restoring;
      expect(commit).not.toHaveBeenCalled();
      const request = clockRequests(socket).at(-1);
      expect(request).toBeDefined();
      answerClockRequest(socket, request!, 12_000);
      expect(bridge.clockCalibrated).toBe(true);
      await controller.restorePersistedPlayback(current);
      await vi.advanceTimersByTimeAsync(0);
      expect(commit).toHaveBeenCalledOnce();
      // Restored at the planned participant-local instant three seconds ahead.
      expect(commit.mock.calls[0]?.[0].positionSeconds).toBeCloseTo(28, 0);
      expect(commit.mock.calls[0]?.[0].scheduleDelayMs).toBeCloseTo(3_000, -2);
    } finally {
      controller.resetPlaylistRuntime();
      unregister();
      bridge.disconnect();
    }
  });

  /*
   * Found after App 9.0.852 (2026-12-03): a running restore whose one-second
   * clock wait missed returned and scheduled nothing, so a device that entered
   * a playing room stayed silent until a later presence heartbeat restored
   * again, up to about 15 s on. The restore is now owed to the first clock
   * sample the connection already scheduled: a passive wait that sends no
   * request of its own, one at a time, and no longer than the clock's longest
   * passive wait.
   */
  describe('a running restore that missed its clock wait', () => {
    async function missedRestore() {
      vi.setSystemTime(9_000_000);
      resetProPlaybackAuthorityHooks();
      const bridge = proRoomServerBridge;
      const socket = await openBridge(bridge);
      const harness = createSnapshotPlaybackController();
      const restoring = harness.controller.restorePersistedPlayback(harness.current);
      await vi.advanceTimersByTimeAsync(1_000);
      // The restore itself still settles at its own one-second budget.
      await restoring;
      expect(harness.commit).not.toHaveBeenCalled();
      return { bridge, socket, ...harness };
    }

    function finish(harness: Awaited<ReturnType<typeof missedRestore>>): void {
      harness.controller.resetPlaylistRuntime();
      harness.unregister();
      harness.bridge.disconnect();
    }

    it('restores at the first clock sample, long before the next heartbeat, with no request of its own', async () => {
      const harness = await missedRestore();
      const { socket, commit, runHeartbeat } = harness;
      try {
        // Nothing goes out for it while it waits: no heartbeat, and no clock
        // request beyond the connection's own 0, 120, 300, 700 and 1,500 ms.
        await vi.advanceTimersByTimeAsync(1_000);
        expect(runHeartbeat).not.toHaveBeenCalled();
        expect(clockRequests(socket)).toHaveLength(5);
        // A slow route: the first reply comes back two seconds after the open.
        answerClockRequest(socket, clockRequests(socket)[0]!, 12_000);
        await vi.advanceTimersByTimeAsync(0);
        expect(commit).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ committedPlaybackRevision: 1 }),
        );
        expect(clockRequests(socket)).toHaveLength(5);
      } finally {
        finish(harness);
      }
    });

    it("restores the room's checkpoint as it stands at that sample", async () => {
      const harness = await missedRestore();
      const { socket, current, commit } = harness;
      try {
        // A heartbeat brought the room's newer checkpoint while the clock was out.
        current.playback = {
          ...current.playback,
          revision: 2,
          positionSeconds: 60,
          updatedAtMs: 11_000,
        };
        answerClockRequest(socket, clockRequests(socket).at(-1)!, 12_000);
        await vi.advanceTimersByTimeAsync(0);
        expect(commit).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ committedPlaybackRevision: 2 }),
        );
      } finally {
        finish(harness);
      }
    });

    it('lets a newer live COMMIT that arrives meanwhile play instead', async () => {
      const harness = await missedRestore();
      const { socket, controller, current, commit } = harness;
      try {
        controller.acceptCommit({
          type: 'pro-playback-commit',
          transitionId: null,
          serverTimeMs: 12_000,
          executeAtMs: 12_000,
          playback: { ...current.playback, revision: 2, positionSeconds: 60, updatedAtMs: 12_000 },
        });
        await vi.advanceTimersByTimeAsync(0);
        answerClockRequest(socket, clockRequests(socket).at(-1)!, 12_000);
        await vi.advanceTimersByTimeAsync(0);
        expect(commit).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ committedPlaybackRevision: 2 }),
        );
      } finally {
        finish(harness);
      }
    });

    it.each(['stopLifecycle', 'resetPlaylistRuntime'] as const)(
      'restores nothing at a later sample after %s (the room was left or replaced)',
      async (teardown) => {
        const harness = await missedRestore();
        const { socket, controller, commit, prepare } = harness;
        try {
          controller[teardown]();
          answerClockRequest(socket, clockRequests(socket).at(-1)!, 12_000);
          await vi.advanceTimersByTimeAsync(0);
          expect(prepare).not.toHaveBeenCalled();
          expect(commit).not.toHaveBeenCalled();
        } finally {
          finish(harness);
        }
      },
    );

    it("waits no longer than the clock's longest passive wait, after which only a later restore plays it", async () => {
      const harness = await missedRestore();
      const { socket, controller, current, commit, runHeartbeat } = harness;
      try {
        await vi.advanceTimersByTimeAsync(PRO_ROOM_CLOCK_WAIT_MAX_MS);
        answerClockRequest(socket, clockRequests(socket).at(-1)!, 12_000);
        await vi.advanceTimersByTimeAsync(0);
        expect(commit).not.toHaveBeenCalled();
        expect(runHeartbeat).not.toHaveBeenCalled();
        expect(clockRequests(socket)).toHaveLength(5);
        // The next heartbeat's restore finds the clock at once.
        await controller.restorePersistedPlayback(current);
        await vi.advanceTimersByTimeAsync(0);
        expect(commit).toHaveBeenCalledOnce();
      } finally {
        finish(harness);
      }
    });

    it('plays a COMMIT that missed its clock at the first sample after its one recovery heartbeat also missed it', async () => {
      vi.setSystemTime(9_000_000);
      resetProPlaybackAuthorityHooks();
      const bridge = proRoomServerBridge;
      const socket = await openBridge(bridge);
      const harness = createSnapshotPlaybackController();
      const { controller, current, commit, runHeartbeat, unregister } = harness;
      // The runtime restores each heartbeat's snapshot without awaiting it.
      runHeartbeat.mockImplementation(async () => {
        controller.restorePersistedPlayback(current).catch(() => undefined);
      });
      try {
        controller.acceptCommit({
          type: 'pro-playback-commit',
          transitionId: null,
          serverTimeMs: 12_000,
          executeAtMs: 12_000,
          playback: current.playback,
        });
        // The COMMIT's 700 ms clock wait misses, its one recovery heartbeat
        // follows 250 ms later, and that heartbeat's restore misses its second.
        await vi.advanceTimersByTimeAsync(2_000);
        expect(runHeartbeat).toHaveBeenCalledOnce();
        expect(commit).not.toHaveBeenCalled();
        answerClockRequest(socket, clockRequests(socket)[0]!, 12_000);
        await vi.advanceTimersByTimeAsync(0);
        expect(commit).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ committedPlaybackRevision: 1 }),
        );
      } finally {
        controller.resetPlaylistRuntime();
        unregister();
        bridge.disconnect();
      }
    });
  });

  it.each(['youtube', 'pro-r2'] as const)(
    'reconciles a playing %s checkpoint over a 334ms clock route',
    async (sourceKind) => {
      resetProPlaybackAuthorityHooks();
      const bridge = proRoomServerBridge;
      const socket = await openBridge(bridge);
      const { controller, current, prepare, commit, unregister } =
        createSnapshotPlaybackController();
      if (sourceKind === 'pro-r2') {
        current.playlist[0]!.source = {
          kind: 'pro-r2',
          assetId: 'asset_00000001',
          version: 1,
          byteLength: 11_000_000,
          mime: 'audio/mpeg',
        };
        current.playback.youtubeSubIndex = null;
        current.playback.youtubeVideoId = null;
        prepare.mockImplementation(async (request) => ({
          status: 'ready',
          authority: request.authority,
          queueItemId: request.queueItemId,
          mediaKind: 'file',
          durationSeconds: 240,
          youtubeSubIndex: null,
          youtubeVideoId: null,
        }));
      }
      try {
        await vi.advanceTimersByTimeAsync(0);
        const reconcile = controller.requestReconciliation();
        await vi.advanceTimersByTimeAsync(0);
        const request = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(334);
        answerClockRequest(socket, request, 11_167);
        await expect(reconcile).resolves.toBe(true);
        expect(prepare).toHaveBeenCalledOnce();
        expect(commit).toHaveBeenCalledOnce();
        expect(commit.mock.calls[0]?.[0].queueItemId).toBe(current.currentQueueItemId);
      } finally {
        controller.resetPlaylistRuntime();
        unregister();
        bridge.disconnect();
      }
    },
  );

  it('calibrates server time from the best round-trip clock sample', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);

    await vi.advanceTimersByTimeAsync(0);
    const request = socket.sent
      .map((raw) => JSON.parse(raw) as Record<string, unknown>)
      .find((frame) => frame.channel === 'clock');
    expect(request).toMatchObject({
      type: 'pro-realtime',
      version: 1,
      channel: 'clock',
      payload: { requestId: 1, clientSentAtMs: 1_000 },
    });

    socket.dispatch(
      'message',
      JSON.stringify({
        type: 'pro-clock',
        version: 2,
        requestId: 1,
        clientSentAtMs: 1_000,
        serverReceivedAtMs: 1_500,
        serverSentAtMs: 1_500,
      }),
    );

    expect(bridge.clockCalibrated).toBe(true);
    expect(bridge.serverNowMs).toBe(1_500);
    expect(bridge.clockDiagnostics).toEqual({
      connected: true,
      calibrated: true,
      bestOffsetMs: 500,
      bestRttMs: 0,
      readyCalibrationAgeMs: null,
    });
    bridge.disconnect();
  });

  it('waits for two fresh samples and commits the minimum-RTT candidate before READY', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);

    const calibrated = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 2_000,
      fallbackTimeoutMs: 750,
    });
    let settled = false;
    const observedCalibration = calibrated.then((result) => {
      settled = true;
      return result;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    const first = clockRequests(socket).at(-1);
    if (!first) throw new Error('first ready clock request was not sent');
    await vi.advanceTimersByTimeAsync(60);
    // RTT 60ms, offset +400ms.
    answerClockRequest(socket, first, 1_430);
    await Promise.resolve();
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(20);
    const second = clockRequests(socket).at(-1);
    const firstPayload = first.payload as Record<string, unknown>;
    const secondPayload = second?.payload as Record<string, unknown> | undefined;
    if (!second || secondPayload?.requestId === firstPayload.requestId) {
      throw new Error('second ready clock request was not sent');
    }
    await vi.advanceTimersByTimeAsync(10);
    // RTT 10ms, offset +505ms. This lower-RTT sample must win the round.
    answerClockRequest(socket, second, 1_590);

    await expect(observedCalibration).resolves.toBe(true);
    expect(bridge.serverNowMs).toBe(1_595);
    bridge.disconnect();
  });

  it.each([
    // A 30 ms hold inside a 60 ms wait.
    { startMs: 1_000, t1: 1_520, t2: 1_550, offsetMs: 505, delayMs: 30 },
    // An odd sum of the two differences ends the offset in half a millisecond.
    { startMs: 1_000, t1: 1_530, t2: 1_571, offsetMs: 520.5, delayMs: 19 },
    // Wall-clock magnitudes keep every difference exact.
    {
      startMs: 1_800_000_000_000,
      t1: 1_800_000_000_520,
      t2: 1_800_000_000_550,
      offsetMs: 505,
      delayMs: 30,
    },
  ])(
    'calibrates the RFC 5905 offset $offsetMs ms and delay $delayMs ms from t0 = $startMs to t3',
    async ({ startMs, t1, t2, offsetMs, delayMs }) => {
      vi.setSystemTime(startMs);
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      await vi.advanceTimersByTimeAsync(0);
      const request = clockRequests(socket).at(-1)!;
      expect(request.payload).toMatchObject({ clientSentAtMs: startMs });
      await vi.advanceTimersByTimeAsync(60);
      // t3 = t0 + 60: offset ((t1 - t0) + (t2 - t3)) / 2, delay (t3 - t0) - (t2 - t1).
      answerClockStamps(socket, request, t1, t2);
      expect(bridge.clockDiagnostics).toMatchObject({
        calibrated: true,
        bestOffsetMs: offsetMs,
        bestRttMs: delayMs,
      });
      expect(bridge.serverNowMs).toBe(startMs + 60 + offsetMs);
      const sample = clockRecords('clock-sample').at(-1);
      expect(sample).toMatchObject({
        accepted: true,
        sentAtMs: startMs,
        receivedAtMs: startMs + 60,
        serverReceivedAtMs: t1,
        serverSentAtMs: t2,
        wallElapsedMs: 60,
        monotonicElapsedMs: 60,
        rttMs: delayMs,
        uncertaintyMs: delayMs / 2,
        offsetMs,
      });
      expect(sample).not.toHaveProperty('serverTimeMs');
      expect(sample).not.toHaveProperty('serverProcessingMs');
      expect(sample).not.toHaveProperty('reason');
      bridge.disconnect();
    },
  );

  it('selects the clock sample with the lowest network delay, not the shortest wait', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const calibrated = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 2_000,
      fallbackTimeoutMs: 750,
    });
    await Promise.resolve();
    const first = clockRequests(socket).at(-1)!;
    await vi.advanceTimersByTimeAsync(60);
    // 60 ms elapsed, 54 of them inside the server: a 6 ms delay, offset +400 ms.
    answerClockStamps(socket, first, 1_403, 1_457);
    await vi.advanceTimersByTimeAsync(20);
    const second = clockRequests(socket).at(-1)!;
    expect((second.payload as Record<string, unknown>).requestId).not.toBe(
      (first.payload as Record<string, unknown>).requestId,
    );
    await vi.advanceTimersByTimeAsync(10);
    // 10 ms elapsed and no server hold: a 10 ms delay, offset +505 ms.
    answerClockStamps(socket, second, 1_590, 1_590);

    expect(bridge.clockDiagnostics).toMatchObject({ bestRttMs: 6, bestOffsetMs: 400 });
    await expect(calibrated).resolves.toBe(true);
    expect(bridge.serverNowMs).toBe(Date.now() + 400);
    bridge.disconnect();
  });

  it.each([
    { holdMs: 0, delayMs: 60 },
    { holdMs: 60, delayMs: 0 },
  ])(
    'accepts a server hold of $holdMs ms within a 60 ms round trip',
    async ({ holdMs, delayMs }) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      await vi.advanceTimersByTimeAsync(0);
      const request = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(60);
      answerClockStamps(socket, request, 1_530 - holdMs / 2, 1_530 + holdMs / 2);
      expect(bridge.clockDiagnostics).toMatchObject({
        calibrated: true,
        bestOffsetMs: 500,
        bestRttMs: delayMs,
      });
      bridge.disconnect();
    },
  );

  it.each([
    { label: 'run backwards', t1: 1_530, t2: 1_529, reason: 'server-stamps-reversed' },
    {
      label: 'hold the request longer than the whole round trip',
      t1: 1_500,
      t2: 1_561,
      reason: 'server-hold-exceeds-round-trip',
    },
  ])(
    'refuses a sample whose server stamps $label, and asks for no other',
    async ({ t1, t2, reason }) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      await vi.advanceTimersByTimeAsync(0);
      const request = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(60);
      answerClockStamps(socket, request, t1, t2);
      const sample = clockRecords('clock-sample').at(-1);
      expect(sample).toMatchObject({
        requestId: (request.payload as Record<string, unknown>).requestId,
        accepted: false,
        reason,
        serverReceivedAtMs: t1,
        serverSentAtMs: t2,
        wallElapsedMs: 60,
        monotonicElapsedMs: 60,
      });
      // A refused sample is never used.
      expect(sample).not.toHaveProperty('offsetMs');
      expect(sample).not.toHaveProperty('rttMs');
      expect(bridge.clockCalibrated).toBe(false);
      // Only the schedule sends the next request.
      expect(clockRequests(socket)).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(60);
      expect(clockRequests(socket)).toHaveLength(2);
      const next = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, next, 1_630, 1_630);
      expect(bridge.clockDiagnostics).toMatchObject({
        calibrated: true,
        bestOffsetMs: 500,
        bestRttMs: 20,
      });
      bridge.disconnect();
    },
  );

  it.each([
    { direction: 'back', stepMs: -51 },
    { direction: 'forward', stepMs: 51 },
  ])(
    'refuses a sample whose ping spans a wall-clock step $direction by 51 ms',
    async ({ stepMs }) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      await vi.advanceTimersByTimeAsync(0);
      const request = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(60);
      // Only the wall clock moves; the monotonic clock still measures 60 ms.
      vi.setSystemTime(Date.now() + stepMs);
      answerClockStamps(socket, request, 1_530, 1_530);
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        accepted: false,
        reason: 'wall-monotonic-mismatch',
        wallElapsedMs: 60 + stepMs,
        monotonicElapsedMs: 60,
        continuityToleranceMs: 50,
      });
      expect(bridge.clockCalibrated).toBe(false);
      expect(clockRequests(socket)).toHaveLength(1);
      bridge.disconnect();
    },
  );

  it.each([
    { direction: 'back', stepMs: -50, offsetMs: 525, delayMs: 10 },
    { direction: 'forward', stepMs: 50, offsetMs: 475, delayMs: 110 },
  ])(
    'keeps a sample whose ping spans a wall-clock step $direction by 50 ms, the tolerance',
    async ({ stepMs, offsetMs, delayMs }) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      await vi.advanceTimersByTimeAsync(0);
      const request = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(60);
      vi.setSystemTime(Date.now() + stepMs);
      answerClockStamps(socket, request, 1_530, 1_530);
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        accepted: true,
        wallElapsedMs: 60 + stepMs,
        monotonicElapsedMs: 60,
      });
      expect(bridge.clockDiagnostics).toMatchObject({
        calibrated: true,
        bestOffsetMs: offsetMs,
        bestRttMs: delayMs,
      });
      bridge.disconnect();
    },
  );

  it('checks a ping for a wall/monotonic mismatch before its hold: a 61 ms step back during a 60 ms ping', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const request = clockRequests(socket).at(-1)!;
    await vi.advanceTimersByTimeAsync(60);
    vi.setSystemTime(Date.now() - 61);
    // t3 lands 1 ms before t0, so a hold of 0 ms also exceeds the round trip;
    // the mismatch is checked first and names the refusal.
    answerClockStamps(socket, request, 1_530, 1_530);
    expect(clockRecords('clock-sample').at(-1)).toMatchObject({
      requestId: requestIdOf(request),
      accepted: false,
      reason: 'wall-monotonic-mismatch',
      serverReceivedAtMs: 1_530,
      serverSentAtMs: 1_530,
      wallElapsedMs: -1,
      monotonicElapsedMs: 60,
    });
    expect(bridge.clockCalibrated).toBe(false);
    bridge.disconnect();
  });

  it.each<{ label: string; reply: Record<string, unknown> }>([
    {
      label: 'the 9.0.850 midpoint reply',
      reply: { version: 1, serverTimeMs: 1_530, serverProcessingMs: 0 },
    },
    {
      label: 'a version 1 reply with both stamps',
      reply: { version: 1, serverReceivedAtMs: 1_530, serverSentAtMs: 1_530 },
    },
    { label: 'a midpoint without stamps', reply: { version: 2, serverTimeMs: 1_530 } },
    { label: 'a missing send stamp', reply: { version: 2, serverReceivedAtMs: 1_530 } },
    {
      label: 'a fractional stamp',
      reply: { version: 2, serverReceivedAtMs: 1_529.5, serverSentAtMs: 1_530 },
    },
    {
      label: 'a negative stamp',
      reply: { version: 2, serverReceivedAtMs: -1, serverSentAtMs: 1_530 },
    },
    {
      label: 'a stamp past the safe integers',
      reply: { version: 2, serverReceivedAtMs: 1_530, serverSentAtMs: 2 ** 53 },
    },
    {
      label: 'a string stamp',
      reply: { version: 2, serverReceivedAtMs: '1530', serverSentAtMs: 1_530 },
    },
    {
      label: 'a null stamp',
      reply: { version: 2, serverReceivedAtMs: 1_530, serverSentAtMs: null },
    },
  ])('ignores $label without spending its request', async ({ reply }) => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const request = clockRequests(socket).at(-1)!;
    const payload = request.payload as Record<string, unknown>;
    await vi.advanceTimersByTimeAsync(60);
    socket.dispatch(
      'message',
      JSON.stringify({
        type: 'pro-clock',
        requestId: payload.requestId,
        clientSentAtMs: payload.clientSentAtMs,
        ...reply,
      }),
    );
    expect(bridge.clockCalibrated).toBe(false);
    expect(clockRecords('clock-sample')).toEqual([]);
    // The request still takes a well-formed reply.
    answerClockStamps(socket, request, 1_530, 1_530);
    expect(bridge.clockDiagnostics).toMatchObject({
      calibrated: true,
      bestOffsetMs: 500,
      bestRttMs: 60,
    });
    bridge.disconnect();
  });

  it.each([
    { label: 'forward by 1 s', stepMs: 1_000 },
    { label: 'back by 500 ms', stepMs: -500 },
    { label: 'forward by 20 s while the monotonic clock stood still (a pause)', stepMs: 20_000 },
    // Just past the tolerance, next to the 50 ms rows below that keep them.
    { label: 'forward by 51 ms', stepMs: 51 },
    { label: 'back by 51 ms', stepMs: -51 },
  ])(
    'clears the older candidates when the wall clock moves $label between two samples',
    async ({ stepMs }) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      await vi.advanceTimersByTimeAsync(0);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      // Offset 0 with a 20 ms delay, before the move.
      answerClockStamps(socket, first, 1_010, 1_010);
      expect(bridge.clockDiagnostics).toMatchObject({ bestOffsetMs: 0, bestRttMs: 20 });
      // Only the wall clock moves.
      vi.setSystemTime(Date.now() + stepMs);
      // The 700 ms connection request leaves after the move and returns in
      // 40 ms. The server's clock did not move, so its offset is -stepMs.
      await vi.advanceTimersByTimeAsync(680);
      const after = clockRequests(socket).at(-1)!;
      expect(after.payload).toMatchObject({ clientSentAtMs: 1_700 + stepMs });
      const requests = clockRequests(socket).length;
      await vi.advanceTimersByTimeAsync(40);
      answerClockStamps(socket, after, 1_720, 1_720);
      // The sample from before the move has the lower delay, but its offset
      // belongs to the wall clock before the move.
      expect(bridge.clockDiagnostics).toMatchObject({ bestOffsetMs: -stepMs, bestRttMs: 40 });
      expect(bridge.serverNowMs).toBe(Date.now() - stepMs);
      // One record: the reply that showed the move, and the move measured
      // against the newest sample it dropped.
      expect(clockRecords('clock-discontinuity')).toEqual([
        {
          generation: 1,
          requestId: requestIdOf(after),
          sampleId: requestIdOf(first),
          roundId: null,
          measuredFrom: 'receipt',
          wallDeltaMs: 720 + stepMs,
          monotonicDeltaMs: 720,
          clockJumpMs: stepMs,
          continuityToleranceMs: 50,
          clearedCandidateCount: 1,
        },
      ]);
      // Clearing asks for no sample: only the schedule sends requests, the
      // five connection requests and the first 30 s refresh.
      expect(clockRequests(socket)).toHaveLength(requests);
      await vi.advanceTimersByTimeAsync(30_000 - 740);
      expect(clockRequests(socket)).toHaveLength(6);
      bridge.disconnect();
    },
  );

  it.each([50, -50])(
    'keeps the older candidates when the wall clock moves %i ms between two samples',
    async (stepMs) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      await vi.advanceTimersByTimeAsync(0);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, first, 1_010, 1_010);
      vi.setSystemTime(Date.now() + stepMs);
      await vi.advanceTimersByTimeAsync(680);
      const after = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(40);
      answerClockStamps(socket, after, 1_720, 1_720);
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        requestId: (after.payload as Record<string, unknown>).requestId,
        accepted: true,
      });
      // Within the tolerance the lower-delay sample from before still wins.
      expect(bridge.clockDiagnostics).toMatchObject({ bestOffsetMs: 0, bestRttMs: 20 });
      expect(clockRecords('clock-discontinuity')).toEqual([]);
      bridge.disconnect();
    },
  );

  it('drops a candidate once moves within the tolerance add up past it since its own receipt', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const a = clockRequests(socket).at(-1)!;
    await vi.advanceTimersByTimeAsync(20);
    // A: offset 0, delay 20.
    answerClockStamps(socket, a, 1_010, 1_010);
    await vi.advanceTimersByTimeAsync(30);
    vi.setSystemTime(Date.now() + 40);
    await vi.advanceTimersByTimeAsync(70);
    const b = clockRequests(socket).at(-1)!;
    expect(b.payload).toMatchObject({ clientSentAtMs: 1_160 });
    await vi.advanceTimersByTimeAsync(50);
    // B: offset -40, delay 50. The wall clock moved 40 ms since A: kept.
    answerClockStamps(socket, b, 1_145, 1_145);
    expect(bridge.clockDiagnostics).toMatchObject({ bestOffsetMs: 0, bestRttMs: 20 });
    await vi.advanceTimersByTimeAsync(30);
    vi.setSystemTime(Date.now() + 40);
    await vi.advanceTimersByTimeAsync(100);
    const c = clockRequests(socket).at(-1)!;
    expect(c.payload).toMatchObject({ clientSentAtMs: 1_380 });
    const requests = clockRequests(socket).length;
    await vi.advanceTimersByTimeAsync(40);
    // C: offset -80, delay 40. Only 40 ms since B, but 80 ms since A, so A
    // goes and C is selected instead of a server time 80 ms off.
    answerClockStamps(socket, c, 1_320, 1_320);
    expect(bridge.clockDiagnostics).toMatchObject({ bestOffsetMs: -80, bestRttMs: 40 });
    expect(bridge.serverNowMs).toBe(Date.now() - 80);
    expect(clockRecords('clock-discontinuity')).toEqual([
      {
        generation: 1,
        requestId: requestIdOf(c),
        sampleId: requestIdOf(a),
        roundId: null,
        measuredFrom: 'receipt',
        wallDeltaMs: 400,
        monotonicDeltaMs: 320,
        clockJumpMs: 80,
        continuityToleranceMs: 50,
        clearedCandidateCount: 1,
      },
    ]);
    expect(clockRequests(socket)).toHaveLength(requests);
    bridge.disconnect();
  });

  it.each([
    // 45 ms back inside the ping, which the per-ping check lets through with
    // half of it (22.5 ms) in the offset, then 45 ms back after the receipt:
    // within the tolerance since the receipt, 90 ms since the send.
    { pingStepMs: -45, laterStepMs: -45, dropped: true },
    // Exactly the tolerance since the send: kept.
    { pingStepMs: -25, laterStepMs: -25, dropped: false },
    // Just past it, back and forward.
    { pingStepMs: -25, laterStepMs: -26, dropped: true },
    { pingStepMs: 25, laterStepMs: 26, dropped: true },
  ])(
    'measures a candidate from its own send as well: $pingStepMs ms inside its ping, then $laterStepMs ms after its receipt',
    async ({ pingStepMs, laterStepMs, dropped }) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      await vi.advanceTimersByTimeAsync(0);
      const first = clockRequests(socket).at(-1)!;
      expect(first.payload).toMatchObject({ clientSentAtMs: 1_000 });
      await vi.advanceTimersByTimeAsync(30);
      // Only the device's wall clock moves; the server's stays on the first one.
      vi.setSystemTime(Date.now() + pingStepMs);
      await vi.advanceTimersByTimeAsync(30);
      answerClockStamps(socket, first, 1_030, 1_030);
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        requestId: requestIdOf(first),
        accepted: true,
        wallElapsedMs: 60 + pingStepMs,
        monotonicElapsedMs: 60,
        rttMs: 60 + pingStepMs,
        offsetMs: -pingStepMs / 2,
      });
      await vi.advanceTimersByTimeAsync(10);
      vi.setSystemTime(Date.now() + laterStepMs);
      // The 120 ms connection request leaves after both moves and returns in
      // 60 ms with the right offset.
      await vi.advanceTimersByTimeAsync(50);
      const second = clockRequests(socket).at(-1)!;
      expect(second.payload).toMatchObject({ clientSentAtMs: 1_120 + pingStepMs + laterStepMs });
      await vi.advanceTimersByTimeAsync(60);
      answerClockStamps(socket, second, 1_150, 1_150);
      const moveSinceSendMs = pingStepMs + laterStepMs;
      if (dropped) {
        expect(clockRecords('clock-discontinuity')).toEqual([
          {
            generation: 1,
            requestId: requestIdOf(second),
            sampleId: requestIdOf(first),
            roundId: null,
            measuredFrom: 'send',
            wallDeltaMs: 180 + moveSinceSendMs,
            monotonicDeltaMs: 180,
            clockJumpMs: moveSinceSendMs,
            continuityToleranceMs: 50,
            clearedCandidateCount: 1,
          },
        ]);
        expect(bridge.clockDiagnostics).toMatchObject({
          bestOffsetMs: -moveSinceSendMs,
          bestRttMs: 60,
        });
        expect(bridge.serverNowMs).toBe(Date.now() - moveSinceSendMs);
      } else {
        expect(clockRecords('clock-discontinuity')).toEqual([]);
        // The first sample keeps its lower delay; its offset is 37.5 ms off,
        // within the tolerance.
        expect(bridge.clockDiagnostics).toMatchObject({
          bestOffsetMs: -pingStepMs / 2,
          bestRttMs: 60 + pingStepMs,
        });
      }
      bridge.disconnect();
    },
  );

  it('empties the pool when only a refused reply shows a wall-clock step, so passive acquisition fails closed until the next accepted sample', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const first = clockRequests(socket).at(-1)!;
    await vi.advanceTimersByTimeAsync(20);
    answerClockStamps(socket, first, 1_010, 1_010);
    expect(bridge.clockDiagnostics).toMatchObject({
      calibrated: true,
      bestOffsetMs: 0,
      bestRttMs: 20,
    });
    await vi.advanceTimersByTimeAsync(100);
    const second = clockRequests(socket).at(-1)!;
    expect(second.payload).toMatchObject({ clientSentAtMs: 1_120 });
    await vi.advanceTimersByTimeAsync(10);
    // The wall clock steps forward by 1 s while the second ping is out.
    vi.setSystemTime(Date.now() + 1_000);
    await vi.advanceTimersByTimeAsync(10);
    answerClockStamps(socket, second, 1_130, 1_130);
    expect(clockRecords('clock-sample').at(-1)).toMatchObject({
      requestId: requestIdOf(second),
      accepted: false,
      reason: 'wall-monotonic-mismatch',
    });
    // The refused reply still shows the step, so the sample from before it goes.
    expect(clockRecords('clock-discontinuity')).toEqual([
      {
        generation: 1,
        requestId: requestIdOf(second),
        sampleId: requestIdOf(first),
        roundId: null,
        measuredFrom: 'receipt',
        wallDeltaMs: 1_120,
        monotonicDeltaMs: 120,
        clockJumpMs: 1_000,
        continuityToleranceMs: 50,
        clearedCandidateCount: 1,
      },
    ]);
    expect(bridge.clockCalibrated).toBe(false);
    expect(bridge.captureClockSnapshot()).toBeNull();
    // A passive acquisition only observes the scheduled requests. None answers
    // within its budget, so it fails closed instead of playing 1 s off, and it
    // asks for nothing.
    const requests = clockRequests(socket).length;
    const passive = bridge.acquireClock({ timeoutMs: 100 });
    await vi.advanceTimersByTimeAsync(100);
    await expect(passive).resolves.toBeNull();
    expect(clockRequests(socket)).toHaveLength(requests);
    // The next scheduled request leaves after the step; its sample is used.
    await vi.advanceTimersByTimeAsync(60);
    const next = clockRequests(socket).at(-1)!;
    expect(next.payload).toMatchObject({ clientSentAtMs: 2_300 });
    await vi.advanceTimersByTimeAsync(20);
    answerClockStamps(socket, next, 1_310, 1_310);
    expect(bridge.clockDiagnostics).toMatchObject({
      calibrated: true,
      bestOffsetMs: -1_000,
      bestRttMs: 20,
    });
    bridge.disconnect();
  });

  it('uses the best available sample after the bounded 220ms decision window', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);

    const calibrated = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 2_000,
      fallbackTimeoutMs: 750,
    });
    let settled = false;
    const observedCalibration = calibrated.then((result) => {
      settled = true;
      return result;
    });
    const first = clockRequests(socket).at(-1);
    if (!first) throw new Error('ready clock request was not sent');

    await vi.advanceTimersByTimeAsync(40);
    answerClockRequest(socket, first, 1_500);
    await vi.advanceTimersByTimeAsync(179);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(observedCalibration).resolves.toBe(true);
    expect(bridge.serverNowMs).toBe(1_700);
    bridge.disconnect();
  });

  // 221 is under the connection's 334 ms sample and 334 equals it. A 900 ms
  // reply is more than 20 ms over it and waits for the round's requests still
  // out: see 'decides a 900 ms reply against a 334 ms connection sample at the
  // caller budget, still within it (#295)'.
  it.each([221, 334])(
    'accepts a fresh response with %ims RTT within the caller budget after the selection window',
    async (rtt) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      await vi.advanceTimersByTimeAsync(0);
      const initial = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(334);
      answerClockRequest(socket, initial, 1_984);
      expect(bridge.clockDiagnostics).toMatchObject({
        connected: true,
        calibrated: true,
        bestRttMs: 334,
        bestOffsetMs: 817,
        readyCalibrationAgeMs: null,
      });
      await vi.advanceTimersByTimeAsync(2_000);

      const startedAt = Date.now();
      const settled = vi.fn();
      const calibrated = bridge
        .waitForFreshClockCalibration({
          serverDeadlineAtMs: Number.MAX_SAFE_INTEGER,
          fallbackTimeoutMs: 1_000,
        })
        .then(settled);
      const request = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(220);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(rtt - 220);
      answerClockRequest(socket, request, Math.round(startedAt + rtt / 2 + 817));
      await calibrated;
      expect(settled).toHaveBeenCalledExactlyOnceWith(true);
      expect(bridge.clockDiagnostics).toMatchObject({
        connected: true,
        calibrated: true,
        bestRttMs: rtt,
        readyCalibrationAgeMs: 0,
      });

      const requests = clockRequests(socket).length;
      await expect(
        bridge.waitForFreshClockCalibration({
          serverDeadlineAtMs: Number.MAX_SAFE_INTEGER,
          fallbackTimeoutMs: 1_000,
        }),
      ).resolves.toBe(true);
      expect(clockRequests(socket)).toHaveLength(requests);
      bridge.disconnect();
    },
  );

  it('fails at the caller budget without a response, ignores expired replies, and allows a retry', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const settled = vi.fn();
    const calibrated = bridge
      .waitForFreshClockCalibration({
        serverDeadlineAtMs: 10_000,
        fallbackTimeoutMs: 1_000,
      })
      .then(settled);
    const expired = clockRequests(socket).at(-1)!;
    await vi.advanceTimersByTimeAsync(999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await calibrated;
    expect(settled).toHaveBeenCalledExactlyOnceWith(false);
    answerClockRequest(socket, expired, 2_500);
    expect(bridge.clockCalibrated).toBe(false);

    const retry = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 10_000,
      fallbackTimeoutMs: 1_000,
    });
    const request = clockRequests(socket).at(-1)!;
    await vi.advanceTimersByTimeAsync(334);
    answerClockRequest(socket, request, 2_167);
    await expect(retry).resolves.toBe(true);
    bridge.disconnect();
  });

  it('does not cancel a longer clock wait when a short PREPARE budget expires', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const short = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 1_200,
      fallbackTimeoutMs: 200,
    });
    const request = clockRequests(socket).at(-1)!;
    const settled = vi.fn();
    const longer = bridge
      .waitForFreshClockCalibration({
        serverDeadlineAtMs: 5_000,
        fallbackTimeoutMs: 1_000,
      })
      .then(settled);
    await vi.advanceTimersByTimeAsync(220);
    await expect(short).resolves.toBe(false);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(114);
    answerClockRequest(socket, request, 1_167);
    await longer;
    expect(settled).toHaveBeenCalledExactlyOnceWith(true);
    bridge.disconnect();
  });

  it('retains a delayed round for another waiter when one caller aborts', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const abort = new AbortController();
    const cancelled = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 5_000,
      fallbackTimeoutMs: 1_000,
      signal: abort.signal,
    });
    const request = clockRequests(socket).at(-1)!;
    const surviving = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 5_000,
      fallbackTimeoutMs: 1_000,
    });
    await vi.advanceTimersByTimeAsync(250);
    abort.abort();
    await expect(cancelled).resolves.toBe(false);
    await vi.advanceTimersByTimeAsync(84);
    answerClockRequest(socket, request, 1_167);
    await expect(surviving).resolves.toBe(true);
    bridge.disconnect();
  });

  it('checks each server deadline even when the delayed sample fits both local budgets', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const tooLate = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 2_000,
      fallbackTimeoutMs: 1_000,
    });
    const request = clockRequests(socket).at(-1)!;
    const inTime = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 3_000,
      fallbackTimeoutMs: 1_000,
    });
    await vi.advanceTimersByTimeAsync(334);
    answerClockRequest(socket, request, 1_984);
    expect(bridge.serverNowMs).toBe(2_151);
    await expect(tooLate).resolves.toBe(false);
    await expect(inTime).resolves.toBe(true);
    bridge.disconnect();
  });

  it.each(['abort', 'disconnect'] as const)(
    'ignores a delayed response after %s closes the last waiter',
    async (ending) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      await vi.advanceTimersByTimeAsync(0);
      const abort = new AbortController();
      const calibrated = bridge.waitForFreshClockCalibration({
        serverDeadlineAtMs: 5_000,
        fallbackTimeoutMs: 1_000,
        signal: abort.signal,
      });
      const request = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(250);
      if (ending === 'abort') abort.abort();
      else bridge.disconnect();
      await expect(calibrated).resolves.toBe(false);
      await vi.advanceTimersByTimeAsync(84);
      answerClockRequest(socket, request, 1_167);
      expect(bridge.clockCalibrated).toBe(false);
      expect(bridge.clockDiagnostics.readyCalibrationAgeMs).toBeNull();
      bridge.disconnect();
    },
  );

  it('finishes a short PREPARE budget with the best sample already available', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);

    const calibrated = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 1_600,
      fallbackTimeoutMs: 50,
    });
    const first = clockRequests(socket).at(-1);
    if (!first) throw new Error('ready clock request was not sent');

    await vi.advanceTimersByTimeAsync(30);
    answerClockRequest(socket, first, 1_530);
    await vi.advanceTimersByTimeAsync(20);

    await expect(calibrated).resolves.toBe(true);
    expect(bridge.serverNowMs).toBe(1_565);
    bridge.disconnect();
  });

  it('aborts a ready calibration round and ignores its late clock response', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const abort = new AbortController();

    const calibrated = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 2_000,
      fallbackTimeoutMs: 750,
      signal: abort.signal,
    });
    const first = clockRequests(socket).at(-1);
    if (!first) throw new Error('ready clock request was not sent');

    abort.abort();
    await expect(calibrated).resolves.toBe(false);
    answerClockRequest(socket, first, 1_500);
    expect(bridge.clockCalibrated).toBe(false);
    bridge.disconnect();
  });

  it('settles a pending clock wait as false when its socket generation closes', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    await openBridge(bridge);
    const calibrated = bridge.waitForFreshClockCalibration({
      serverDeadlineAtMs: 2_000,
      fallbackTimeoutMs: 750,
    });

    bridge.disconnect();

    await expect(calibrated).resolves.toBe(false);
  });

  it('accepts only room-fenced server and realtime envelopes', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const received: unknown[] = [];
    const unsubscribe = onProRoomRealtimeEvent((frame) => received.push(frame));
    const socket = await openBridge(bridge);

    socket.dispatch('message', '{not json');
    socket.dispatch(
      'message',
      JSON.stringify({
        type: 'pro-server-event',
        version: 1,
        roomCode: ROOM_CODE,
        coordinatorEpoch: 99,
        event: { type: 'presence-snapshot' },
      }),
    );
    socket.dispatch(
      'message',
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        roomCode: ROOM_CODE,
        coordinatorEpoch: 2,
        eventId: 'event-invalid-sender',
        channel: 'chat',
        payload: { kind: 'message', text: 'ignored' },
        sender: null,
      }),
    );

    const serverEvent = {
      type: 'pro-server-event',
      version: 1,
      roomCode: ROOM_CODE,
      coordinatorEpoch: 2,
      event: { type: 'presence-snapshot' },
    };
    const realtimeEvent = {
      type: 'pro-realtime',
      version: 1,
      roomCode: ROOM_CODE,
      coordinatorEpoch: 2,
      eventId: 'event_1234567890123456',
      channel: 'chat',
      payload: { kind: 'message', text: 'hello' },
      sender: {
        participantId: 'participant_00002',
        presenceIncarnationId: 'presence_0000000002',
        displayName: 'Friend',
      },
    };
    const controlSnapshot = {
      type: 'pro-realtime',
      version: 1,
      roomCode: ROOM_CODE,
      coordinatorEpoch: 2,
      eventId: 'control_snapshot_123456',
      channel: 'chat-control-snapshot',
      payload: {
        revision: 4,
        frozen: false,
        filterEnabled: true,
        slowmodeSeconds: 5,
        muted: false,
      },
      sender: {
        participantId: 'server',
        presenceIncarnationId: 'server-chat-state',
        displayName: 'MUSIXQUARE',
      },
    };
    const forgedControlSnapshot = {
      ...controlSnapshot,
      eventId: 'control_snapshot_forged1',
      sender: realtimeEvent.sender,
    };
    socket.dispatch('message', JSON.stringify(serverEvent));
    socket.dispatch('message', JSON.stringify(realtimeEvent));
    socket.dispatch('message', JSON.stringify(controlSnapshot));
    socket.dispatch('message', JSON.stringify(forgedControlSnapshot));

    // The server-only channel is structurally accepted by rolling clients but
    // ignored by their chat receiver. Current clients additionally authenticate
    // its reserved sender and exact full-state payload before applying it.
    expect(received).toEqual([serverEvent, realtimeEvent, controlSnapshot]);
    unsubscribe();
    bridge.disconnect();
  });

  it('holds an accepted room with no socket until a ticket opens one (RO-29 kept re-entry)', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const connected: boolean[] = [];
    const unsubscribe = onProRoomRealtimeConnection((value) => connected.push(value));
    // The in-room re-entry dropped the old channel before its new entry.
    bridge.disconnect();
    expect(getState('network.appRole')).toBe('idle');

    bridge.holdRoomWithoutChannel(snapshot());

    // The state an attempt that failed at its socket leaves, with no socket.
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(bridge.connected).toBe(false);
    expect(connected).toEqual([]);
    expect(getState('network.appRole')).toBe('host');
    expect(getState('network.myId')).toBe(PARTICIPANT_ID);
    expect(getState('network.sessionCode')).toBe(ROOM_CODE);
    expect(getState('network.isConnecting')).toBe(false);
    expect(getState('network.connectionType')).toBe('remote');

    // The next ticket's socket opens as any attempt does, and an attempt in
    // flight keeps its own state.
    const opening = bridge.connect(snapshot(), access());
    expect(getState('network.isConnecting')).toBe(true);
    bridge.holdRoomWithoutChannel(snapshot());
    expect(getState('network.isConnecting')).toBe(true);
    FakeWebSocket.instances.at(-1)!.dispatch('open');
    await opening;
    expect(bridge.connected).toBe(true);
    expect(connected).toEqual([true]);
    unsubscribe();
    bridge.disconnect();
  });

  it('gives up an open socket whose last two scheduled clock requests got no answer', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const connected: boolean[] = [];
    const unsubscribe = onProRoomRealtimeConnection((value) => connected.push(value));
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(1_500);
    for (const request of clockRequests(socket)) answerClockRequest(socket, request, Date.now());

    // The network is gone from here on, and the socket never says so.
    await vi.advanceTimersByTimeAsync(88_499);
    expect(bridge.connected).toBe(true);
    expect(connected).toEqual([true]);

    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.connected).toBe(false);
    // Reported once, although this socket's own close event follows.
    expect(connected).toEqual([true, false]);
    expect(socket.readyState).toBe(FakeWebSocket.CLOSED);
    const sent = socket.sent.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(socket.sent).toHaveLength(sent);
    expect(connected).toEqual([true, false]);
    unsubscribe();
  });

  it.each(['clock reply', 'room frame'] as const)(
    'keeps an open socket while a %s still arrives',
    async (kind) => {
      const bridge = new ServerProRoomNetworkBridge();
      const connected: boolean[] = [];
      const unsubscribe = onProRoomRealtimeConnection((value) => connected.push(value));
      const socket = await openBridge(bridge);

      for (let round = 0; round < 10; round += 1) {
        await vi.advanceTimersByTimeAsync(59_000);
        if (kind === 'room frame') {
          socket.dispatch('message', JSON.stringify(chatControlSnapshot(round, `alive-${round}`)));
        } else {
          answerClockRequest(socket, clockRequests(socket).at(-1)!, Date.now());
        }
      }

      expect(bridge.connected).toBe(true);
      expect(connected).toEqual([true]);
      unsubscribe();
      bridge.disconnect();
    },
  );

  it('does not judge a socket on a clock timer that ran late after the page was frozen', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(59_999);

    // The page sleeps for ten minutes; the timer due meanwhile runs first.
    vi.setSystemTime(Date.now() + 600_000);
    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.connected).toBe(true);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(bridge.connected).toBe(true);

    // Two requests on time without an answer do count.
    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.connected).toBe(false);
    expect(socket.readyState).toBe(FakeWebSocket.CLOSED);
  });

  it('clears compatibility state without reporting an intentional leave as a failure', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const connected: boolean[] = [];
    const unsubscribe = onProRoomRealtimeConnection((value) => connected.push(value));
    const socket = await openBridge(bridge);

    bridge.disconnect();

    expect(connected).toEqual([true]);
    expect(socket.readyState).toBe(FakeWebSocket.CLOSED);
    expect(socket.closeCode).toBe(1000);
    expect(socket.closeReason).toBe('PRO_SESSION_LEFT');
    expect(getState('network.appRole')).toBe('idle');
    expect(getState('network.myId')).toBeNull();
    expect(getState('network.hostConn')).toBeNull();
    expect(getState('network.connectedPeers')).toEqual([]);
    expect(getState('network.isOperator')).toBe(false);
    unsubscribe();
  });
});

describe('leased PRO clock estimates', () => {
  async function readyRound(bridge: ServerProRoomNetworkBridge, socket: FakeWebSocket) {
    const pending = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 });
    const first = clockRequests(socket).at(-1)!;
    await vi.advanceTimersByTimeAsync(20);
    answerClockRequest(socket, first, Date.now() - 10);
    await vi.advanceTimersByTimeAsync(60);
    const second = clockRequests(socket).at(-1)!;
    await vi.advanceTimersByTimeAsync(20);
    answerClockRequest(socket, second, Date.now() - 10);
    const selected = await pending;
    expect(selected).not.toBeNull();
    return selected!;
  }

  it.each([
    { candidateOffsetMs: 100, disjointIntervals: false },
    { candidateOffsetMs: 101, disjointIntervals: true },
  ])(
    'records both RTT bounds and the margin for candidate offset $candidateOffsetMs',
    async (trace) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      try {
        await vi.advanceTimersByTimeAsync(2_000);
        const pending = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 });
        const first = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(80);
        const second = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(80);
        answerClockRequest(socket, first, 3_020);
        await vi.advanceTimersByTimeAsync(60);
        const leased = await pending;
        await vi.advanceTimersByTimeAsync(10);
        answerClockRequest(socket, second, 3_155 + trace.candidateOffsetMs);
        expect(bridge.captureClockSnapshot()).toBe(leased);
        expect(
          getProStartObservations()
            .filter((record) => record.kind === 'clock-selection')
            .at(-1)?.detail,
        ).toMatchObject({
          confirmed: true,
          selectedOffsetMs: -60,
          selectedRttMs: 160,
          bestCandidateOffsetMs: trace.candidateOffsetMs,
          bestCandidateRttMs: 150,
          comparisonToleranceMs: 5,
          excessDistanceMs: trace.candidateOffsetMs + 60 - 75,
          disjointIntervals: trace.disjointIntervals,
        });
        expect(bridge.isClockSnapshotCurrent(leased!)).toBe(true);
      } finally {
        bridge.disconnect();
      }
    },
  );

  it.each([
    { differenceMs: 50, accepted: true },
    { differenceMs: 51, accepted: false },
  ])(
    'keeps or refuses a sample with a $differenceMs ms wall/monotonic difference without invalidating a lease',
    async ({ differenceMs, accepted }) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      try {
        await vi.advanceTimersByTimeAsync(0);
        const first = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(20);
        answerClockRequest(socket, first, 1_010);
        const leased = bridge.captureClockSnapshot();
        expect(leased).toMatchObject({ offsetMs: 0, rttMs: 20 });
        await vi.advanceTimersByTimeAsync(100);
        const second = clockRequests(socket).at(-1)!;
        expect(second.payload).toMatchObject({ clientSentAtMs: 1_120 });
        await vi.advanceTimersByTimeAsync(20);
        // The wall clock moves while the second ping is in flight.
        vi.setSystemTime(Date.now() + differenceMs);
        answerClockStamps(socket, second, 1_130, 1_130);
        expect(clockRecords('clock-sample').at(-1)).toMatchObject({
          requestId: (second.payload as Record<string, unknown>).requestId,
          accepted,
          wallElapsedMs: 20 + differenceMs,
          monotonicElapsedMs: 20,
          continuityToleranceMs: 50,
          ...(accepted ? {} : { reason: 'wall-monotonic-mismatch' }),
        });
        // Either way the issued lease stays current.
        expect(bridge.isClockSnapshotCurrent(leased!)).toBe(true);
        // Within the tolerance its sample is still the pool's best. Past it,
        // the refused reply still shows the step, so the sample from before
        // it leaves the pool, though not the lease.
        expect(bridge.captureClockSnapshot()).toBe(accepted ? leased : null);
        expect(clockRecords('clock-discontinuity')).toEqual(
          accepted
            ? []
            : [
                {
                  generation: 1,
                  requestId: requestIdOf(second),
                  sampleId: leased!.sampleId,
                  roundId: null,
                  measuredFrom: 'receipt',
                  wallDeltaMs: 171,
                  monotonicDeltaMs: 120,
                  clockJumpMs: 51,
                  continuityToleranceMs: 50,
                  clearedCandidateCount: 1,
                },
              ],
        );
      } finally {
        bridge.disconnect();
      }
    },
  );

  it('clears the candidates from before a wall-clock step under a READY lease and leaves the lease as it is', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(29_000);
      const leased = await readyRound(bridge, socket);
      expect(leased).toMatchObject({ offsetMs: 0, rttMs: 20 });
      expect(Date.now()).toBe(30_100);
      await vi.advanceTimersByTimeAsync(400);
      // The wall clock steps forward by 1 s; the server's does not.
      vi.setSystemTime(Date.now() + 1_000);
      await vi.advanceTimersByTimeAsync(500);
      const refresh = clockRequests(socket).at(-1)!;
      expect(refresh.payload).toMatchObject({ clientSentAtMs: 32_000 });
      await vi.advanceTimersByTimeAsync(30);
      answerClockStamps(socket, refresh, 31_015, 31_015);
      // Both READY samples go; the move is measured against the newer, which
      // is the lease's own sample.
      expect(clockRecords('clock-discontinuity')).toEqual([
        expect.objectContaining({
          requestId: requestIdOf(refresh),
          sampleId: leased.sampleId,
          wallDeltaMs: 1_930,
          monotonicDeltaMs: 930,
          clockJumpMs: 1_000,
          clearedCandidateCount: 2,
        }),
      ]);
      // The READY decision stays immutable for its five seconds.
      expect(bridge.captureClockSnapshot()).toBe(leased);
      expect(leased.offsetMs).toBe(0);
      expect(bridge.isClockSnapshotCurrent(leased)).toBe(true);
      const requests = clockRequests(socket).length;
      await expect(bridge.acquireClock({ fresh: true, timeoutMs: 1_000 })).resolves.toBe(leased);
      expect(clockRequests(socket)).toHaveLength(requests);
      // After them, only the sample from after the step is left to select.
      await vi.advanceTimersByTimeAsync(3_100);
      expect(bridge.captureClockSnapshot()).toMatchObject({
        sampleId: (refresh.payload as Record<string, unknown>).requestId,
        offsetMs: -1_000,
        rttMs: 30,
      });
      expect(bridge.serverNowMs).toBe(Date.now() - 1_000);
      expect(bridge.isClockSnapshotCurrent(leased)).toBe(true);
    } finally {
      bridge.disconnect();
    }
  });

  it('keeps returning an issued READY decision to passive acquisitions for its five seconds after a step only a refused reply shows, and fails them closed after', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(29_000);
      const leased = await readyRound(bridge, socket);
      expect(leased).toMatchObject({ offsetMs: 0, rttMs: 20 });
      expect(Date.now()).toBe(30_100);
      await vi.advanceTimersByTimeAsync(900);
      const refresh = clockRequests(socket).at(-1)!;
      expect(refresh.payload).toMatchObject({ clientSentAtMs: 31_000 });
      await vi.advanceTimersByTimeAsync(10);
      // The wall clock steps forward by 1 s while the refresh is out.
      vi.setSystemTime(Date.now() + 1_000);
      await vi.advanceTimersByTimeAsync(10);
      answerClockStamps(socket, refresh, 31_010, 31_010);
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        requestId: requestIdOf(refresh),
        accepted: false,
        reason: 'wall-monotonic-mismatch',
      });
      // Both READY samples leave the pool, and nothing is left in it.
      expect(clockRecords('clock-discontinuity')).toEqual([
        expect.objectContaining({
          requestId: requestIdOf(refresh),
          measuredFrom: 'receipt',
          clockJumpMs: 1_000,
          clearedCandidateCount: 2,
        }),
      ]);
      // Within its five seconds the READY decision is what every reader gets,
      // a passive acquisition included, with no new request.
      const requests = clockRequests(socket).length;
      expect(bridge.captureClockSnapshot()).toBe(leased);
      await expect(bridge.acquireClock({ timeoutMs: 100 })).resolves.toBe(leased);
      expect(clockRequests(socket)).toHaveLength(requests);
      // After them the empty pool fails a passive acquisition closed, and it
      // asks for nothing.
      await vi.advanceTimersByTimeAsync(3_081);
      expect(bridge.captureClockSnapshot()).toBeNull();
      const passive = bridge.acquireClock({ timeoutMs: 100 });
      await vi.advanceTimersByTimeAsync(100);
      await expect(passive).resolves.toBeNull();
      expect(clockRequests(socket)).toHaveLength(requests);
      expect(bridge.isClockSnapshotCurrent(leased)).toBe(true);
    } finally {
      bridge.disconnect();
    }
  });

  it('counts only the samples after a wall-clock step toward an open READY round', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(10);
      // Offset 0 with a 10 ms delay: the round's best before the step.
      answerClockStamps(socket, first, 3_005, 3_005);
      await vi.advanceTimersByTimeAsync(20);
      vi.setSystemTime(Date.now() + 1_000);
      await vi.advanceTimersByTimeAsync(50);
      const second = clockRequests(socket).at(-1)!;
      expect(second.payload).toMatchObject({ clientSentAtMs: 4_080 });
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, second, 3_090, 3_090);
      await vi.advanceTimersByTimeAsync(0);
      // Two replies, but only one since the step.
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(80);
      const third = clockRequests(socket).at(-1)!;
      expect(third.payload).toMatchObject({ clientSentAtMs: 4_180 });
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, third, 3_190, 3_190);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledOnce();
      await acquired;
      expect(settled.mock.calls[0]?.[0]).toMatchObject({
        sampleId: (third.payload as Record<string, unknown>).requestId,
        offsetMs: -1_000,
        rttMs: 20,
        source: 'ready',
      });
      expect(clockRecords('clock-round').at(-1)).toMatchObject({
        reason: 'complete',
        responseCount: 2,
      });
    } finally {
      bridge.disconnect();
    }
  });

  it('does not count a refused sample as a READY response', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      // The server held it 21 ms of a 20 ms round trip.
      answerClockStamps(socket, first, 3_000, 3_021);
      await vi.advanceTimersByTimeAsync(60);
      const second = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, second, 3_090, 3_090);
      await vi.advanceTimersByTimeAsync(0);
      // Two replies, one usable: the round waits for its decision window.
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(120);
      expect(settled).toHaveBeenCalledOnce();
      await acquired;
      expect(settled.mock.calls[0]?.[0]).toMatchObject({
        sampleId: (second.payload as Record<string, unknown>).requestId,
        offsetMs: 0,
        rttMs: 20,
      });
      expect(clockRecords('clock-sample').filter((detail) => detail.accepted === false)).toEqual([
        expect.objectContaining({
          requestId: (first.payload as Record<string, unknown>).requestId,
          roundId: expect.any(Number),
          reason: 'server-hold-exceeds-round-trip',
        }),
      ]);
      expect(clockRecords('clock-round').at(-1)).toMatchObject({
        reason: 'complete',
        responseCount: 1,
      });
    } finally {
      bridge.disconnect();
    }
  });

  it('keeps a READY round with only refused samples open past its decision window', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, first, 3_000, 3_021);
      await vi.advanceTimersByTimeAsync(60);
      const second = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, second, 3_090, 3_089);
      await vi.advanceTimersByTimeAsync(120);
      // No usable reply by the window, but the third request is still out:
      // the round neither decides nor fails.
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toEqual([]);
      const third = clockRequests(socket).at(-1)!;
      expect(third.payload).toMatchObject({ clientSentAtMs: 3_180 });
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, third, 3_210, 3_210);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledOnce();
      await acquired;
      expect(settled.mock.calls[0]?.[0]).toMatchObject({
        sampleId: (third.payload as Record<string, unknown>).requestId,
        offsetMs: 0,
        rttMs: 60,
      });
      expect(
        clockRecords('clock-sample')
          .filter((detail) => detail.accepted === false)
          .map((detail) => detail.reason),
      ).toEqual(['server-hold-exceeds-round-trip', 'server-stamps-reversed']);
    } finally {
      bridge.disconnect();
    }
  });

  it('drops a READY round best that a refused reply shows is from before a wall-clock step, and decides only on a later sample', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      expect(first.payload).toMatchObject({ clientSentAtMs: 3_000 });
      await vi.advanceTimersByTimeAsync(60);
      // Offset 0 with a 60 ms delay: the round's best before the step.
      answerClockStamps(socket, first, 3_030, 3_030);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(20);
      const second = clockRequests(socket).at(-1)!;
      expect(second.payload).toMatchObject({ clientSentAtMs: 3_080 });
      await vi.advanceTimersByTimeAsync(20);
      // At 3,100 the wall clock steps forward by 2 s; the server's does not.
      vi.setSystemTime(Date.now() + 2_000);
      await vi.advanceTimersByTimeAsync(40);
      // The second ping spans the step: refused, yet it shows the step.
      answerClockStamps(socket, second, 3_110, 3_110);
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        requestId: requestIdOf(second),
        accepted: false,
        reason: 'wall-monotonic-mismatch',
      });
      expect(clockRecords('clock-discontinuity')).toEqual([
        {
          generation: 1,
          requestId: requestIdOf(second),
          sampleId: requestIdOf(first),
          roundId,
          measuredFrom: 'receipt',
          wallDeltaMs: 2_080,
          monotonicDeltaMs: 80,
          clockJumpMs: 2_000,
          continuityToleranceMs: 50,
          clearedCandidateCount: 1,
        },
      ]);
      await vi.advanceTimersByTimeAsync(40);
      const third = clockRequests(socket).at(-1)!;
      expect(third.payload).toMatchObject({ clientSentAtMs: 5_180 });
      await vi.advanceTimersByTimeAsync(40);
      // The window has no usable sample and the third request is still out.
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toEqual([]);
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, third, 3_210, 3_210);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledOnce();
      await acquired;
      expect(settled.mock.calls[0]?.[0]).toMatchObject({
        sampleId: requestIdOf(third),
        offsetMs: -2_000,
        rttMs: 60,
        source: 'ready',
      });
      expect(bridge.serverNowMs).toBe(Date.now() - 2_000);
      expect(clockRecords('clock-round')).toEqual([
        expect.objectContaining({ roundId, reason: 'complete', responseCount: 1 }),
      ]);
    } finally {
      bridge.disconnect();
    }
  });

  it('drops a READY round best whose own ping and a later move add up past the tolerance since its send, and decides on the later sample', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      expect(first.payload).toMatchObject({ clientSentAtMs: 3_000 });
      await vi.advanceTimersByTimeAsync(30);
      // 45 ms back inside the first ping, within the per-ping tolerance.
      vi.setSystemTime(Date.now() - 45);
      await vi.advanceTimersByTimeAsync(30);
      answerClockStamps(socket, first, 3_030, 3_030);
      // Offset 22.5 ms with a 15 ms delay, while the server is 45 ms ahead.
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        requestId: requestIdOf(first),
        accepted: true,
        wallElapsedMs: 15,
        monotonicElapsedMs: 60,
        rttMs: 15,
        offsetMs: 22.5,
      });
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(10);
      // Another 45 ms back, 10 ms after the first sample's receipt.
      vi.setSystemTime(Date.now() - 45);
      await vi.advanceTimersByTimeAsync(10);
      const second = clockRequests(socket).at(-1)!;
      expect(second.payload).toMatchObject({ clientSentAtMs: 2_990 });
      await vi.advanceTimersByTimeAsync(60);
      // Offset 90 ms with a 60 ms delay: right on the current wall clock.
      answerClockStamps(socket, second, 3_110, 3_110);
      await vi.advanceTimersByTimeAsync(0);
      // Since its receipt the first sample moved 45 ms, within the tolerance;
      // since its send, 90 ms. It goes, and the round's tally starts again.
      expect(clockRecords('clock-discontinuity')).toEqual([
        {
          generation: 1,
          requestId: requestIdOf(second),
          sampleId: requestIdOf(first),
          roundId,
          measuredFrom: 'send',
          wallDeltaMs: 50,
          monotonicDeltaMs: 140,
          clockJumpMs: -90,
          continuityToleranceMs: 50,
          clearedCandidateCount: 1,
        },
      ]);
      // Two usable replies, but only one since the drop.
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(80);
      // The 220 ms window decides on the second sample.
      expect(settled).toHaveBeenCalledOnce();
      await acquired;
      expect(settled.mock.calls[0]?.[0]).toMatchObject({
        sampleId: requestIdOf(second),
        offsetMs: 90,
        rttMs: 60,
        source: 'ready',
      });
      expect(bridge.serverNowMs).toBe(Date.now() + 90);
      expect(clockRecords('clock-round')).toEqual([
        {
          generation: 1,
          roundId,
          sampleId: requestIdOf(second),
          reason: 'complete',
          responseCount: 1,
        },
      ]);
    } finally {
      bridge.disconnect();
    }
  });

  it.each([
    { label: 'a refused reply shows the step first', refusedFirst: true },
    { label: 'no reply arrives between the step and the budget', refusedFirst: false },
  ])(
    'does not end a 150 ms budget on a READY round best from before a wall-clock step when $label',
    async ({ refusedFirst }) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      try {
        await vi.advanceTimersByTimeAsync(2_000);
        const settled = vi.fn();
        const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 150 }).then(settled);
        const first = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(60);
        answerClockStamps(socket, first, 3_030, 3_030);
        await vi.advanceTimersByTimeAsync(20);
        const second = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(20);
        vi.setSystemTime(Date.now() + 2_000);
        await vi.advanceTimersByTimeAsync(40);
        if (refusedFirst) answerClockStamps(socket, second, 3_110, 3_110);
        const requests = clockRequests(socket).length;
        await vi.advanceTimersByTimeAsync(10);
        // The budget is the decision, and the only usable sample is from
        // before the step.
        expect(settled).toHaveBeenCalledExactlyOnceWith(null);
        await acquired;
        expect(clockRecords('clock-discontinuity')).toEqual([
          expect.objectContaining({
            requestId: refusedFirst ? requestIdOf(second) : null,
            sampleId: requestIdOf(first),
            clockJumpMs: 2_000,
            clearedCandidateCount: 1,
          }),
        ]);
        expect(clockRecords('clock-round')).toEqual([]);
        expect(bridge.clockDiagnostics.readyCalibrationAgeMs).toBeNull();
        expect(bridge.captureClockSnapshot()).toBeNull();
        // The closed round sends nothing more.
        await vi.advanceTimersByTimeAsync(100);
        expect(clockRequests(socket)).toHaveLength(requests);
      } finally {
        bridge.disconnect();
      }
    },
  );

  it('decides a single caller budget on one reading of both clocks, so a move between two readings cannot leave the caller waiting', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 150 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(60);
      answerClockStamps(socket, first, 3_030, 3_030);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(80);
      // The second request (sent at 80 ms) is still out when the budget ends
      // at 150 ms. From here, every monotonic reading after the first lands
      // 100 ms behind: a move that only a second reading would see.
      const monotonicNow = performance.now.bind(performance);
      let readings = 0;
      const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => {
        readings += 1;
        return readings === 1 ? monotonicNow() : monotonicNow() - 100;
      });
      try {
        await vi.advanceTimersByTimeAsync(10);
      } finally {
        nowSpy.mockRestore();
      }
      // The budget's decision takes the best on its one reading.
      expect(settled).toHaveBeenCalledOnce();
      await acquired;
      expect(settled.mock.calls[0]?.[0]).toMatchObject({
        sampleId: requestIdOf(first),
        offsetMs: 0,
        rttMs: 60,
        source: 'ready',
      });
      expect(clockRecords('clock-discontinuity')).toEqual([]);
      expect(clockRecords('clock-round')).toEqual([
        {
          generation: 1,
          roundId,
          sampleId: requestIdOf(first),
          reason: 'complete',
          responseCount: 1,
        },
      ]);
    } finally {
      bridge.disconnect();
    }
  });

  it.each([
    {
      label: 'a 50 ms step back, with each later monotonic reading 1 us later',
      stepMs: -50,
      tickWallAfterReceipt: false,
      secondOffsetMs: 50,
    },
    {
      label: 'a 50 ms step forward, with the wall clock ticking 1 ms right after the receipt',
      stepMs: 50,
      tickWallAfterReceipt: true,
      secondOffsetMs: -50,
    },
  ])(
    "decides a READY round on the reply that completes it at that reply's own reading of both clocks after $label",
    async ({ stepMs, tickWallAfterReceipt, secondOffsetMs }) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      try {
        await vi.advanceTimersByTimeAsync(2_000);
        const settled = vi.fn();
        const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 150 }).then(settled);
        const first = clockRequests(socket).at(-1)!;
        expect(first.payload).toMatchObject({ clientSentAtMs: 3_000 });
        await vi.advanceTimersByTimeAsync(10);
        // A clean 10 ms ping at offset 0.
        answerClockStamps(socket, first, 3_005, 3_005);
        const roundId = clockRecords('clock-sample').at(-1)?.roundId;
        expect(roundId).toEqual(expect.any(Number));
        await vi.advanceTimersByTimeAsync(20);
        // Between pings the wall clock steps by exactly the tolerance.
        vi.setSystemTime(Date.now() + stepMs);
        await vi.advanceTimersByTimeAsync(50);
        const second = clockRequests(socket).at(-1)!;
        expect(second.payload).toMatchObject({ clientSentAtMs: 3_080 + stepMs });
        await vi.advanceTimersByTimeAsync(20);
        // While the second reply is handled, both device clocks keep running:
        // every monotonic reading after the receipt's lands 1 us later, and in
        // the forward case the wall clock ticks 1 ms right after the receipt.
        const monotonicNow = performance.now.bind(performance);
        let readings = 0;
        const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => {
          const value = monotonicNow() + readings * 0.001;
          if (readings === 0 && tickWallAfterReceipt) vi.setSystemTime(Date.now() + 1);
          readings += 1;
          return value;
        });
        try {
          // A clean 20 ms ping on the stepped wall clock.
          answerClockStamps(socket, second, 3_090, 3_090);
        } finally {
          nowSpy.mockRestore();
        }
        await vi.advanceTimersByTimeAsync(0);
        expect(clockRecords('clock-sample').at(-1)).toMatchObject({
          requestId: requestIdOf(second),
          accepted: true,
          rttMs: 20,
          offsetMs: secondOffsetMs,
        });
        // At that receipt the first sample has moved exactly 50 ms since its
        // send and since its receipt, within the tolerance. The second usable
        // response decides on that same reading, not on a later one.
        expect(settled).toHaveBeenCalledOnce();
        await acquired;
        expect(settled.mock.calls[0]?.[0]).toMatchObject({
          sampleId: requestIdOf(first),
          offsetMs: 0,
          rttMs: 10,
          source: 'ready',
        });
        expect(clockRecords('clock-discontinuity')).toEqual([]);
        expect(clockRecords('clock-round')).toEqual([
          {
            generation: 1,
            roundId,
            sampleId: requestIdOf(first),
            reason: 'complete',
            responseCount: 2,
          },
        ]);
      } finally {
        bridge.disconnect();
      }
    },
  );

  it('checks a shared READY round best before a short budget takes it across a wall-clock step', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const short = vi.fn();
      const long = vi.fn();
      const shortAcquired = bridge.acquireClock({ fresh: true, timeoutMs: 150 }).then(short);
      const first = clockRequests(socket).at(-1)!;
      const requests = clockRequests(socket).length;
      const longAcquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(long);
      // The second caller joins the same round.
      expect(clockRequests(socket)).toHaveLength(requests);
      await vi.advanceTimersByTimeAsync(60);
      answerClockStamps(socket, first, 3_030, 3_030);
      await vi.advanceTimersByTimeAsync(20);
      const second = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      vi.setSystemTime(Date.now() + 2_000);
      await vi.advanceTimersByTimeAsync(50);
      // Nothing came back since the step. The short budget's hand-off checks
      // the best and drops it; the other caller keeps waiting.
      expect(short).toHaveBeenCalledExactlyOnceWith(null);
      expect(long).not.toHaveBeenCalled();
      expect(clockRecords('clock-discontinuity')).toEqual([
        expect.objectContaining({
          requestId: null,
          sampleId: requestIdOf(first),
          clockJumpMs: 2_000,
          clearedCandidateCount: 1,
        }),
      ]);
      await vi.advanceTimersByTimeAsync(10);
      // The second ping spans the step and is refused.
      answerClockStamps(socket, second, 3_120, 3_120);
      await vi.advanceTimersByTimeAsync(20);
      const third = clockRequests(socket).at(-1)!;
      expect(third.payload).toMatchObject({ clientSentAtMs: 5_180 });
      await vi.advanceTimersByTimeAsync(60);
      answerClockStamps(socket, third, 3_210, 3_210);
      await vi.advanceTimersByTimeAsync(0);
      expect(long).toHaveBeenCalledOnce();
      expect(long.mock.calls[0]?.[0]).toMatchObject({
        sampleId: requestIdOf(third),
        offsetMs: -2_000,
        rttMs: 60,
      });
      await Promise.all([shortAcquired, longAcquired]);
    } finally {
      bridge.disconnect();
    }
  });

  it('re-checks a READY round best at its window when a slow route has not yet shown a wall-clock step, and closes the round once every request is refused', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(80);
      const second = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(100);
      const third = clockRequests(socket).at(-1)!;
      expect(third.payload).toMatchObject({ clientSentAtMs: 3_180 });
      await vi.advanceTimersByTimeAsync(20);
      // A 200 ms route: offset 0 with a 200 ms delay, at 3,200.
      answerClockStamps(socket, first, 3_100, 3_100);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(10);
      // At 3,210 the wall clock steps forward by 2 s, before any reply can show it.
      vi.setSystemTime(Date.now() + 2_000);
      await vi.advanceTimersByTimeAsync(10);
      // The window at 3,220 checks its best against both clocks, drops it,
      // and keeps waiting for the two requests still out.
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-discontinuity')).toEqual([
        {
          generation: 1,
          requestId: null,
          sampleId: requestIdOf(first),
          roundId,
          measuredFrom: 'receipt',
          wallDeltaMs: 2_020,
          monotonicDeltaMs: 20,
          clockJumpMs: 2_000,
          continuityToleranceMs: 50,
          clearedCandidateCount: 1,
        },
      ]);
      expect(clockRecords('clock-round')).toEqual([]);
      // Both later pings left before the step, so both are refused.
      await vi.advanceTimersByTimeAsync(60);
      answerClockStamps(socket, second, 3_180, 3_180);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(100);
      answerClockStamps(socket, third, 3_280, 3_280);
      await vi.advanceTimersByTimeAsync(0);
      // Nothing is left to answer: the round closes as cancelled at once,
      // long before the 1 s budget.
      expect(settled).toHaveBeenCalledExactlyOnceWith(null);
      await acquired;
      expect(
        clockRecords('clock-sample')
          .filter((detail) => detail.accepted === false)
          .map((detail) => detail.reason),
      ).toEqual(['wall-monotonic-mismatch', 'wall-monotonic-mismatch']);
      expect(clockRecords('clock-round')).toEqual([
        { generation: 1, roundId, sampleId: null, reason: 'cancelled', responseCount: 0 },
      ]);
      expect(bridge.clockDiagnostics.readyCalibrationAgeMs).toBeNull();
    } finally {
      bridge.disconnect();
    }
  });

  it('closes a READY round as cancelled when its window drops the only usable sample and no request is left', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(80);
      const second = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, second, 3_090, 3_089);
      await vi.advanceTimersByTimeAsync(80);
      const third = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(10);
      answerClockStamps(socket, third, 3_180, 3_191);
      await vi.advanceTimersByTimeAsync(10);
      // A 200 ms route: the round's only usable sample, at 3,200.
      answerClockStamps(socket, first, 3_100, 3_100);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      await vi.advanceTimersByTimeAsync(10);
      vi.setSystemTime(Date.now() + 2_000);
      await vi.advanceTimersByTimeAsync(9);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      // The window drops it, and with nothing left to answer the round ends.
      expect(settled).toHaveBeenCalledExactlyOnceWith(null);
      await acquired;
      expect(clockRecords('clock-discontinuity')).toEqual([
        expect.objectContaining({ requestId: null, sampleId: requestIdOf(first), roundId }),
      ]);
      expect(clockRecords('clock-round')).toEqual([
        { generation: 1, roundId, sampleId: null, reason: 'cancelled', responseCount: 0 },
      ]);
      expect(
        clockRecords('clock-sample')
          .filter((detail) => detail.accepted === false)
          .map((detail) => detail.reason),
      ).toEqual(['server-stamps-reversed', 'server-hold-exceeds-round-trip']);
    } finally {
      bridge.disconnect();
    }
  });

  it('closes a READY round as cancelled at its window when every request was refused, and lets the next fresh caller start its own burst', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      // Held 21 ms of a 20 ms round trip.
      answerClockStamps(socket, first, 3_000, 3_021);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(60);
      const second = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, second, 3_090, 3_089);
      await vi.advanceTimersByTimeAsync(80);
      const third = clockRequests(socket).at(-1)!;
      expect(third.payload).toMatchObject({ clientSentAtMs: 3_180 });
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, third, 3_180, 3_201);
      // Every request is answered, but the window is still open.
      await vi.advanceTimersByTimeAsync(19);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      // At its window the round has no usable sample and nothing left to
      // answer: it closes as cancelled instead of waiting out the 1 s budget.
      expect(settled).toHaveBeenCalledExactlyOnceWith(null);
      await acquired;
      expect(clockRecords('clock-round')).toEqual([
        { generation: 1, roundId, sampleId: null, reason: 'cancelled', responseCount: 0 },
      ]);
      expect(clockRecords('clock-wait').at(-1)).toMatchObject({
        roundId,
        sampleId: null,
        reason: 'cancelled',
      });
      // The next fresh caller starts its own burst instead of joining a round
      // that sends nothing.
      const requests = clockRequests(socket).length;
      const retry = vi.fn();
      const retried = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(retry);
      expect(clockRequests(socket)).toHaveLength(requests + 1);
      const next = clockRequests(socket).at(-1)!;
      expect(next.payload).toMatchObject({ clientSentAtMs: 3_220 });
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, next, 3_230, 3_230);
      await vi.advanceTimersByTimeAsync(60);
      expect(clockRequests(socket)).toHaveLength(requests + 2);
      const nextSecond = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      answerClockStamps(socket, nextSecond, 3_310, 3_310);
      await vi.advanceTimersByTimeAsync(0);
      expect(retry).toHaveBeenCalledOnce();
      expect(retry.mock.calls[0]?.[0]).toMatchObject({ offsetMs: 0, rttMs: 20, source: 'ready' });
      await retried;
    } finally {
      bridge.disconnect();
    }
  });

  it('keeps a READY decision immutable across a worse 30-second refresh and the five-second reuse boundary', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(29_000);
      const leased = await readyRound(bridge, socket);
      expect(Object.isFrozen(leased)).toBe(true);
      expect(leased.offsetMs).toBe(0);
      await vi.advanceTimersByTimeAsync(900);
      const refresh = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(200);
      answerClockRequest(socket, refresh, 31_010);
      expect(bridge.captureClockSnapshot()).toBe(leased);
      expect(bridge.clockDiagnostics).toMatchObject({ bestOffsetMs: 0, bestRttMs: 20 });
      const requests = clockRequests(socket).length;
      await vi.advanceTimersByTimeAsync(3_900);
      expect(Date.now()).toBe(35_100);
      await expect(bridge.acquireClock({ fresh: true, timeoutMs: 1_000 })).resolves.toBe(leased);
      expect(clockRequests(socket)).toHaveLength(requests);
      await vi.advanceTimersByTimeAsync(1);
      const abort = new AbortController();
      const renewed = bridge.acquireClock({ fresh: true, timeoutMs: 1_000, signal: abort.signal });
      expect(clockRequests(socket)).toHaveLength(requests + 1);
      expect(bridge.isClockSnapshotCurrent(leased)).toBe(true);
      expect(leased.offsetMs).toBe(0);
      abort.abort();
      await expect(renewed).resolves.toBeNull();
    } finally {
      bridge.disconnect();
    }
  });

  it('retains a successful round late reply as a future candidate without replacing the READY lease', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const pending = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 });
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(80);
      const second = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(80);
      answerClockRequest(socket, first, 3_020);
      await vi.advanceTimersByTimeAsync(60);
      const leased = await pending;
      expect(leased).toMatchObject({ offsetMs: -60, rttMs: 160, source: 'ready' });
      await vi.advanceTimersByTimeAsync(10);
      answerClockRequest(socket, second, 3_155);
      expect(bridge.captureClockSnapshot()).toBe(leased);
      await vi.advanceTimersByTimeAsync(4_991);
      expect(bridge.captureClockSnapshot()).toMatchObject({
        offsetMs: 0,
        rttMs: 150,
        source: 'ready-late',
      });
      expect(leased!.offsetMs).toBe(-60);
      expect(bridge.isClockSnapshotCurrent(leased!)).toBe(true);
    } finally {
      bridge.disconnect();
    }
  });

  it('ignores successful-round replies arriving after the bounded late-response lifetime', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const pending = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 });
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(180);
      const late = clockRequests(socket).at(-1)!;
      answerClockRequest(socket, first, 3_090);
      await vi.advanceTimersByTimeAsync(40);
      const leased = await pending;
      await vi.advanceTimersByTimeAsync(5_001);
      answerClockRequest(socket, late, 90_000);
      expect(bridge.captureClockSnapshot()).toBe(leased);
    } finally {
      bridge.disconnect();
    }
  });

  it('acquires the first existing connection reply without a duplicate request or READY selection delay', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      const pending = bridge.acquireClock({ timeoutMs: 700 });
      expect(clockRequests(socket)).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(0);
      const first = clockRequests(socket).at(-1)!;
      expect(clockRequests(socket)).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(20);
      answerClockRequest(socket, first, 1_010);
      const leased = await pending;
      expect(leased).toMatchObject({ offsetMs: 0, rttMs: 20, source: 'connection' });
      expect(clockRequests(socket)).toHaveLength(1);
      expect(bridge.clockDiagnostics.readyCalibrationAgeMs).toBeNull();
      await expect(bridge.acquireClock({ timeoutMs: 0 })).resolves.toBe(leased);
    } finally {
      bridge.disconnect();
    }
  });

  it.each(['abort', 'timeout', 'disconnect', 'socket-close'] as const)(
    'settles passive acquisition on %s without leaving a calibration round',
    async (ending) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      try {
        const abort = new AbortController();
        const pending = bridge.acquireClock({ timeoutMs: 50, signal: abort.signal });
        await vi.advanceTimersByTimeAsync(0);
        expect(clockRequests(socket)).toHaveLength(1);
        if (ending === 'abort') abort.abort();
        else if (ending === 'timeout') await vi.advanceTimersByTimeAsync(50);
        else if (ending === 'socket-close') socket.dispatch('close');
        else bridge.disconnect();
        await expect(pending).resolves.toBeNull();
        expect(bridge.clockDiagnostics.readyCalibrationAgeMs).toBeNull();
      } finally {
        bridge.disconnect();
      }
    },
  );

  it('keeps another passive waiter alive when one caller aborts', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      const abort = new AbortController();
      const cancelled = bridge.acquireClock({ timeoutMs: 700, signal: abort.signal });
      const surviving = bridge.acquireClock({ timeoutMs: 700 });
      await vi.advanceTimersByTimeAsync(0);
      const first = clockRequests(socket).at(-1)!;
      abort.abort();
      await expect(cancelled).resolves.toBeNull();
      await vi.advanceTimersByTimeAsync(20);
      answerClockRequest(socket, first, 1_010);
      await expect(surviving).resolves.toMatchObject({ offsetMs: 0 });
    } finally {
      bridge.disconnect();
    }
  });

  it.each(['leave', 'replacement'] as const)(
    'preserves an issued lease across unexpected socket close until %s, while blocking new acquisition',
    async (ending) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      try {
        await vi.advanceTimersByTimeAsync(0);
        answerClockRequest(socket, clockRequests(socket).at(-1)!, 1_000);
        const leased = bridge.captureClockSnapshot()!;
        expect(leased).toMatchObject({ offsetMs: 0 });
        await vi.advanceTimersByTimeAsync(100);
        socket.dispatch('close');
        expect(bridge.connected).toBe(false);
        expect(bridge.isClockSnapshotCurrent(leased)).toBe(true);
        expect(bridge.captureClockSnapshot()).toBeNull();
        await expect(bridge.acquireClock({ timeoutMs: 700 })).resolves.toBeNull();
        await expect(bridge.acquireClock({ timeoutMs: 700, fresh: true })).resolves.toBeNull();
        await vi.advanceTimersByTimeAsync(700);
        expect(bridge.isClockSnapshotCurrent(leased)).toBe(true);
        if (ending === 'leave') {
          bridge.disconnect();
        } else {
          const opening = bridge.reconfigure(snapshot(), { ...access(), ticketSequence: 2 });
          expect(bridge.isClockSnapshotCurrent(leased)).toBe(false);
          FakeWebSocket.instances.at(-1)!.dispatch('open');
          await opening;
        }
        expect(bridge.isClockSnapshotCurrent(leased)).toBe(false);
      } finally {
        bridge.disconnect();
      }
    },
  );

  it('invalidates leases and passive waits on socket replacement and rejects foreign-bridge leases', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(0);
      answerClockRequest(socket, clockRequests(socket).at(-1)!, 1_000);
      const leased = bridge.captureClockSnapshot()!;
      const foreign = new ServerProRoomNetworkBridge();
      await openBridge(foreign);
      expect(foreign.isClockSnapshotCurrent(leased)).toBe(false);
      foreign.disconnect();
      const opening = bridge.reconfigure(snapshot(), { ...access(), ticketSequence: 2 });
      const nextSocket = FakeWebSocket.instances.at(-1)!;
      nextSocket.dispatch('open');
      await opening;
      expect(bridge.isClockSnapshotCurrent(leased)).toBe(false);
      const pending = bridge.acquireClock({ timeoutMs: 700 });
      const replacing = bridge.reconfigure(snapshot(), { ...access(), ticketSequence: 3 });
      await expect(pending).resolves.toBeNull();
      FakeWebSocket.instances.at(-1)!.dispatch('open');
      await replacing;
      expect(bridge.captureClockSnapshot()).toBeNull();
    } finally {
      bridge.disconnect();
    }
  });

  it('bounds candidate retention while a previously issued lease remains current', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      let firstLease;
      for (let round = 0; round < 9; round += 1) {
        const pending = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 });
        const first = clockRequests(socket).at(-1)!;
        const firstRtt = round === 0 ? 2 : 20;
        await vi.advanceTimersByTimeAsync(firstRtt);
        answerClockRequest(socket, first, Date.now() - firstRtt / 2);
        await vi.advanceTimersByTimeAsync(80 - firstRtt);
        const second = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(20);
        answerClockRequest(socket, second, Date.now() - 10);
        const lease = await pending;
        if (round === 0) firstLease = lease;
        await vi.advanceTimersByTimeAsync(5_001);
      }
      // The original 2ms sample is less than 60s old, but has left the 16-item cache.
      expect(Date.now() - firstLease!.sampledAtMs).toBeLessThan(60_000);
      expect(bridge.captureClockSnapshot()?.rttMs).toBe(20);
      expect(bridge.isClockSnapshotCurrent(firstLease!)).toBe(true);
      await vi.advanceTimersByTimeAsync(60_001);
      expect(bridge.captureClockSnapshot()).toBeNull();
      expect(bridge.isClockSnapshotCurrent(firstLease!)).toBe(true);
    } finally {
      bridge.disconnect();
    }
  });
});

describe('READY decision past a slow best (9.0.851)', () => {
  /**
   * Opens a bridge at 1,000 (monotonic 0) whose first connection request
   * (id 1) comes back after delayMs at offset serverAheadMs (0 unless given:
   * a server clock that far ahead of this device's). That sample is the
   * connection's lowest delay, which a READY round's best is compared with.
   * The connection's other four requests (ids 2 to 5) are never answered.
   */
  async function openWithReference(delayMs: number, serverAheadMs = 0) {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    await vi.advanceTimersByTimeAsync(0);
    const reference = clockRequests(socket).at(-1)!;
    await vi.advanceTimersByTimeAsync(delayMs);
    answerClockRequest(socket, reference, 1_000 + delayMs / 2 + serverAheadMs);
    return { bridge, socket };
  }

  /**
   * The reference above, then a fresh READY acquisition at 3,000: r1 (id 6)
   * at 3,000, r2 (id 7) at 3,080 and r3 (id 8) at 3,180, with the decision
   * window at 3,220. Every reply in these rows has t1 = t2.
   */
  async function slowBestRound(
    delayMs: number,
    options: {
      timeoutMs?: number;
      signal?: AbortSignal;
      serverDeadlineAtMs?: number;
      serverAheadMs?: number;
    } = {},
  ) {
    const { bridge, socket } = await openWithReference(delayMs, options.serverAheadMs);
    await vi.advanceTimersByTimeAsync(3_000 - Date.now());
    const settled = vi.fn();
    const acquired = bridge
      .acquireClock({
        fresh: true,
        timeoutMs: options.timeoutMs ?? 1_000,
        signal: options.signal,
        serverDeadlineAtMs: options.serverDeadlineAtMs,
      })
      .then(settled);
    return { bridge, socket, settled, acquired };
  }

  function sentRequest(socket: FakeWebSocket, requestId: number): Record<string, unknown> {
    const request = clockRequests(socket).find((frame) => requestIdOf(frame) === requestId);
    if (!request) throw new Error(`clock request ${requestId} was not sent`);
    return request;
  }

  function readyRequestRows() {
    return clockRecords('clock-request').filter((detail) => detail.source === 'ready');
  }

  /**
   * Moves every performance.now() reading from here on by shiftMs, so the
   * monotonic clock reads far from Date.now() for the whole row. Install it
   * before the bridge opens, or the shift reads as a clock step; the row
   * restores it.
   */
  function shiftMonotonicClock(shiftMs: number) {
    const monotonicNow = performance.now.bind(performance);
    return vi.spyOn(performance, 'now').mockImplementation(() => monotonicNow() + shiftMs);
  }

  it("waits at its window past a slow first reply for the requests it already sent, and decides on the first reply within 20 ms of the connection's lowest delay", async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(140);
    try {
      await vi.advanceTimersByTimeAsync(200);
      // r1: delay 200 and offset -30, 60 ms over the reference.
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(20);
      // The window waits for r2 and r3, which could still come back faster.
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toEqual([
        {
          generation: 1,
          roundId,
          sampleId: 6,
          reason: 'waiting',
          responseCount: 1,
          rttMs: 200,
          offsetMs: -30,
          bestCandidateSampleId: 1,
          bestCandidateRttMs: 140,
          bestCandidateOffsetMs: 0,
          bestCandidateAgeMs: 2_080,
          excessDelayToleranceMs: 20,
          outstandingRequestCount: 2,
          horizonMs: 160,
        },
      ]);
      await vi.advanceTimersByTimeAsync(10);
      // r2: delay 150 and offset 0, within 20 ms of the reference.
      answerClockRequest(socket, sentRequest(socket, 7), 3_155);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 7, offsetMs: 0, rttMs: 150, source: 'ready' }),
      );
      expect(clockRecords('clock-round').at(-1)).toEqual({
        generation: 1,
        roundId,
        sampleId: 7,
        reason: 'complete',
        responseCount: 2,
        waitedMs: 10,
        rttMs: 150,
        offsetMs: 0,
        waitEnd: 'within-tolerance',
      });
      expect(readyRequestRows()).toHaveLength(3);
      expect(bridge.serverNowMs).toBe(Date.now());
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('decides on its slow best at the horizon once no request still out can come back faster, before the caller budget and with no new request', async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(140);
    try {
      await vi.advanceTimersByTimeAsync(180);
      // r3 has just left: the burst is complete.
      const requests = clockRequests(socket).length;
      await vi.advanceTimersByTimeAsync(20);
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      // The window waits until 3,380: r3's send at 3,180 plus the best's 200 ms delay.
      await vi.advanceTimersByTimeAsync(179);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledOnce();
      const decided = settled.mock.calls[0]?.[0];
      expect(decided).toMatchObject({ sampleId: 6, offsetMs: -30, rttMs: 200 });
      expect(clockRecords('clock-round').at(-1)).toMatchObject({
        sampleId: 6,
        reason: 'complete',
        responseCount: 1,
        waitedMs: 160,
        rttMs: 200,
        offsetMs: -30,
        waitEnd: 'no-faster-reply',
      });
      expect(clockRecords('clock-wait').at(-1)).toMatchObject({ sampleId: 6, reason: 'complete' });
      await vi.advanceTimersByTimeAsync(20);
      // r2 comes back after the decision: delay 320 and offset 0, a later candidate only.
      answerClockRequest(socket, sentRequest(socket, 7), 3_240);
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        requestId: 7,
        accepted: true,
        source: 'ready-late',
      });
      expect(clockRequests(socket)).toHaveLength(requests);
      expect(bridge.captureClockSnapshot()).toBe(decided);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('decides on a uniformly slow route at its first usable reply past the window, without waiting (#295)', async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(400);
    try {
      await vi.advanceTimersByTimeAsync(399);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      // Delay 400 and offset 0: as slow as the connection's own sample.
      answerClockRequest(socket, sentRequest(socket, 6), 3_200);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 6, rttMs: 400, offsetMs: 0 }),
      );
      expect(clockRecords('clock-round')).toEqual([
        { generation: 1, roundId, sampleId: 6, reason: 'complete', responseCount: 1 },
      ]);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it("ends a wait at a refused last reply and decides on its best at that reply's own reading of both clocks", async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(140);
    try {
      await vi.advanceTimersByTimeAsync(200);
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      // The window at 3,220 waits.
      await vi.advanceTimersByTimeAsync(70);
      // r2: delay 190 and offset 0, still 50 ms over the reference, so the
      // horizon moves to 3,370.
      answerClockRequest(socket, sentRequest(socket, 7), 3_175);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(30);
      // From here every monotonic reading after the first lands 100 ms
      // behind: a move that only a second reading would see.
      const monotonicNow = performance.now.bind(performance);
      let readings = 0;
      const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => {
        readings += 1;
        return readings === 1 ? monotonicNow() : monotonicNow() - 100;
      });
      try {
        // r3, the last request out, comes back with its server stamps reversed.
        answerClockStamps(socket, sentRequest(socket, 8), 3_250, 3_240);
      } finally {
        nowSpy.mockRestore();
      }
      await vi.advanceTimersByTimeAsync(0);
      // Nothing is left that could come back faster: r2 decides, on the
      // reading the refused reply's receipt took.
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 7, offsetMs: 0, rttMs: 190 }),
      );
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        requestId: 8,
        accepted: false,
        reason: 'server-stamps-reversed',
      });
      expect(clockRecords('clock-discontinuity')).toEqual([]);
      expect(clockRecords('clock-round')).toMatchObject([
        { reason: 'waiting', sampleId: 6 },
        {
          reason: 'complete',
          sampleId: 7,
          responseCount: 2,
          waitedMs: 80,
          rttMs: 190,
          offsetMs: 0,
          waitEnd: 'no-faster-reply',
        },
      ]);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('ends a wait at an expired last reply that shows a step, closing the round as cancelled at that receipt', async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(140);
    try {
      await vi.advanceTimersByTimeAsync(200);
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(70);
      // r2: delay 190, so the horizon moves to 3,370.
      answerClockRequest(socket, sentRequest(socket, 7), 3_175);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(20);
      // At wall 3,290 (monotonic 2,290) the wall clock steps forward by 61 s.
      vi.setSystemTime(Date.now() + 61_000);
      await vi.advanceTimersByTimeAsync(10);
      // r3's reply comes back past its request's 60 s life on the wall clock.
      answerClockRequest(socket, sentRequest(socket, 8), 3_250);
      expect(clockRecords('clock-discontinuity')).toEqual([
        {
          generation: 1,
          requestId: 8,
          sampleId: 7,
          roundId,
          measuredFrom: 'receipt',
          wallDeltaMs: 61_030,
          monotonicDeltaMs: 30,
          clockJumpMs: 61_000,
          continuityToleranceMs: 50,
          clearedCandidateCount: 3,
        },
      ]);
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        requestId: 8,
        accepted: false,
        reason: 'expired',
      });
      await vi.advanceTimersByTimeAsync(0);
      // At this receipt (monotonic 2,300), not at the budget (monotonic 3,000).
      expect(settled).toHaveBeenCalledExactlyOnceWith(null);
      expect(clockRecords('clock-round')).toEqual([
        expect.objectContaining({ reason: 'waiting', sampleId: 6 }),
        {
          generation: 1,
          roundId,
          sampleId: null,
          reason: 'cancelled',
          responseCount: 0,
          waitedMs: 80,
        },
      ]);
      expect(bridge.clockDiagnostics.readyCalibrationAgeMs).toBeNull();
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('drops a waited-past best across a wall-clock step and closes the round as cancelled once its last request is refused', async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(140);
    try {
      await vi.advanceTimersByTimeAsync(200);
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(20);
      // The window waits, with its horizon at 3,380.
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10);
      // At wall 3,230 (monotonic 2,230) the wall clock steps forward by 1 s.
      vi.setSystemTime(Date.now() + 1_000);
      await vi.advanceTimersByTimeAsync(10);
      // r2's ping spans the step: refused, yet its receipt shows the step.
      answerClockRequest(socket, sentRequest(socket, 7), 3_160);
      await vi.advanceTimersByTimeAsync(0);
      expect(clockRecords('clock-discontinuity')).toEqual([
        {
          generation: 1,
          requestId: 7,
          sampleId: 6,
          roundId,
          measuredFrom: 'receipt',
          wallDeltaMs: 1_040,
          monotonicDeltaMs: 40,
          clockJumpMs: 1_000,
          continuityToleranceMs: 50,
          clearedCandidateCount: 2,
        },
      ]);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10);
      // r3's ping spans it as well.
      answerClockRequest(socket, sentRequest(socket, 8), 3_215);
      await vi.advanceTimersByTimeAsync(0);
      expect(
        clockRecords('clock-sample')
          .filter((detail) => detail.accepted === false)
          .map((detail) => detail.reason),
      ).toEqual(['wall-monotonic-mismatch', 'wall-monotonic-mismatch']);
      // Neither a usable best nor a request is left: cancelled at once.
      expect(settled).toHaveBeenCalledExactlyOnceWith(null);
      expect(clockRecords('clock-round')).toEqual([
        expect.objectContaining({ reason: 'waiting', sampleId: 6 }),
        {
          generation: 1,
          roundId,
          sampleId: null,
          reason: 'cancelled',
          responseCount: 0,
          waitedMs: 30,
        },
      ]);
      expect(bridge.clockDiagnostics.readyCalibrationAgeMs).toBeNull();
      // The next fresh caller starts its own burst.
      const requests = clockRequests(socket).length;
      const abort = new AbortController();
      const retry = bridge.acquireClock({ fresh: true, timeoutMs: 1_000, signal: abort.signal });
      expect(clockRequests(socket)).toHaveLength(requests + 1);
      expect(readyRequestRows().at(-1)?.roundId).not.toBe(roundId);
      abort.abort();
      await expect(retry).resolves.toBeNull();
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('ends a sole caller budget during a wait with a decision on its slow best, never waiting past the budget', async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(140, { timeoutMs: 240 });
    try {
      await vi.advanceTimersByTimeAsync(200);
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      await vi.advanceTimersByTimeAsync(20);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(20);
      // The budget at 3,240 decides on the slow best instead of waiting on.
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 6, offsetMs: -30 }),
      );
      expect(clockRecords('clock-round').at(-1)).toMatchObject({
        sampleId: 6,
        reason: 'complete',
        responseCount: 1,
        waitedMs: 20,
        rttMs: 200,
        offsetMs: -30,
        waitEnd: 'budget',
      });
      expect(clockRecords('clock-wait').at(-1)).toMatchObject({ sampleId: 6, reason: 'complete' });
      const records = getProStartObservations().length;
      await vi.advanceTimersByTimeAsync(160);
      expect(getProStartObservations()).toHaveLength(records);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it.each([
    { label: 'both callers outlast the wait', shortBudgetMs: 1_000 },
    { label: 'the shorter budget ends inside the wait', shortBudgetMs: 240 },
  ])(
    'shares a wait between a PREPARE-length and a reconcile-length caller when $label',
    async ({ shortBudgetMs }) => {
      const { bridge, socket } = await openWithReference(140);
      try {
        await vi.advanceTimersByTimeAsync(3_000 - Date.now());
        const long = vi.fn();
        const short = vi.fn();
        const longAcquired = bridge.acquireClock({ fresh: true, timeoutMs: 3_000 }).then(long);
        const requests = clockRequests(socket).length;
        const shortAcquired = bridge
          .acquireClock({ fresh: true, timeoutMs: shortBudgetMs })
          .then(short);
        // The second caller joins the same round.
        expect(clockRequests(socket)).toHaveLength(requests);
        await vi.advanceTimersByTimeAsync(200);
        answerClockRequest(socket, sentRequest(socket, 6), 3_070);
        const roundId = clockRecords('clock-sample').at(-1)?.roundId;
        expect(roundId).toEqual(expect.any(Number));
        await vi.advanceTimersByTimeAsync(20);
        // The window waits for both callers.
        expect(long).not.toHaveBeenCalled();
        expect(short).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(20);
        expect(long).not.toHaveBeenCalled();
        if (shortBudgetMs === 240) {
          // The shorter budget is handed the round's current best, r1.
          expect(short).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ sampleId: 6, offsetMs: -30 }),
          );
          expect(clockRecords('clock-wait')).toEqual([
            { generation: 1, roundId, sampleId: 6, reason: 'complete' },
          ]);
        } else {
          expect(short).not.toHaveBeenCalled();
        }
        await vi.advanceTimersByTimeAsync(90);
        // r2 is never answered. r3: delay 150 and offset 0.
        answerClockRequest(socket, sentRequest(socket, 8), 3_255);
        await vi.advanceTimersByTimeAsync(0);
        expect(long).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ sampleId: 8, offsetMs: 0, rttMs: 150 }),
        );
        if (shortBudgetMs === 1_000) {
          expect(short).toHaveBeenCalledExactlyOnceWith(long.mock.calls[0]?.[0]);
        } else {
          expect(short).toHaveBeenCalledOnce();
        }
        expect(
          clockRecords('clock-round').filter((detail) => detail.reason === 'complete'),
        ).toMatchObject([
          {
            sampleId: 8,
            responseCount: 2,
            waitedMs: 110,
            rttMs: 150,
            offsetMs: 0,
            waitEnd: 'within-tolerance',
          },
        ]);
        expect(readyRequestRows()).toHaveLength(3);
        await Promise.all([longAcquired, shortAcquired]);
      } finally {
        bridge.disconnect();
      }
    },
  );

  it.each([
    {
      label: 'a deadline the horizon would miss',
      serverAheadMs: 0,
      monotonicShiftMs: 0,
      serverDeadlineAtMs: 3_330,
      decidedAtMs: 3_310,
    },
    {
      label: 'a deadline less than 20 ms after the horizon',
      serverAheadMs: 0,
      monotonicShiftMs: 0,
      serverDeadlineAtMs: 3_390,
      decidedAtMs: 3_370,
    },
    {
      label: 'a server clock 1,000 ms ahead',
      serverAheadMs: 1_000,
      monotonicShiftMs: 0,
      serverDeadlineAtMs: 4_330,
      decidedAtMs: 3_310,
    },
    {
      label: 'performance.now() an hour away from Date.now()',
      serverAheadMs: 0,
      monotonicShiftMs: 3_600_000,
      serverDeadlineAtMs: 3_330,
      decidedAtMs: 3_310,
    },
  ])(
    "ends a wait past a slow best 20 ms before its caller's server deadline on the latest offset that best allows, and decides on it there with waitEnd deadline ($label)",
    async ({ serverAheadMs, monotonicShiftMs, serverDeadlineAtMs, decidedAtMs }) => {
      const nowSpy = monotonicShiftMs === 0 ? null : shiftMonotonicClock(monotonicShiftMs);
      const { bridge, socket, settled, acquired } = await slowBestRound(140, {
        serverDeadlineAtMs,
        serverAheadMs,
      });
      try {
        await vi.advanceTimersByTimeAsync(200);
        // r1: delay 200 and offset serverAheadMs - 30, 60 ms over the
        // reference. r2 and r3 are never answered.
        answerClockRequest(socket, sentRequest(socket, 6), 3_070 + serverAheadMs);
        const roundId = clockRecords('clock-sample').at(-1)?.roundId;
        expect(roundId).toEqual(expect.any(Number));
        await vi.advanceTimersByTimeAsync(20);
        // Deciding on r1 at the 3,220 window would meet the caller's deadline,
        // but r2 and r3 could still come back faster, so the window waits. The
        // 'waiting' row keeps the horizon: r3's send at 3,180 plus 200.
        expect(settled).not.toHaveBeenCalled();
        expect(clockRecords('clock-round')).toEqual([
          {
            generation: 1,
            roundId,
            sampleId: 6,
            reason: 'waiting',
            responseCount: 1,
            rttMs: 200,
            offsetMs: serverAheadMs - 30,
            bestCandidateSampleId: 1,
            bestCandidateRttMs: 140,
            bestCandidateOffsetMs: serverAheadMs,
            bestCandidateAgeMs: 2_080,
            excessDelayToleranceMs: 20,
            outstandingRequestCount: 2,
            horizonMs: 160,
          },
        ]);
        // The wait ends before that 3,380 horizon, 20 ms before the server
        // reaches the deadline on the latest offset r1 allows: its offset plus
        // half its 60 ms excess over the reference, the most a hold on its
        // receipt can have taken off it (serverAheadMs - 30 + 60 / 2 =
        // serverAheadMs). That is 3,310 for 3,330 (3,330 - 0 - 20) and for
        // 4,330 on the server clock 1,000 ms ahead (4,330 - 1,000 - 20), and
        // 3,370 for 3,390 (3,390 - 0 - 20): there the server reaches the
        // deadline 10 ms after the horizon, and only the 20 ms put the end of
        // the wait before it. On r1's own offset these moments would be 30 ms
        // later: 3,340 and 3,400.
        await vi.advanceTimersByTimeAsync(decidedAtMs - 1 - Date.now());
        expect(settled).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(settled).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ sampleId: 6, rttMs: 200, offsetMs: serverAheadMs - 30 }),
        );
        // The caller meets its deadline with 20 ms left for a late timer on the
        // latest offset r1 allows. On r1's own offset the server reads 50 ms
        // before it: those 20 ms and the 30 ms a hold may have taken off r1.
        expect(bridge.serverNowMs).toBe(serverDeadlineAtMs - 50);
        expect(clockRecords('clock-round').at(-1)).toEqual({
          generation: 1,
          roundId,
          sampleId: 6,
          reason: 'complete',
          responseCount: 1,
          waitedMs: decidedAtMs - 3_220,
          rttMs: 200,
          offsetMs: serverAheadMs - 30,
          waitEnd: 'deadline',
        });
        expect(clockRecords('clock-wait')).toEqual([
          { generation: 1, roundId, sampleId: 6, reason: 'complete' },
        ]);
        expect(readyRequestRows()).toHaveLength(3);
        await acquired;
      } finally {
        bridge.disconnect();
        nowSpy?.mockRestore();
      }
    },
  );

  it("decides on a faster reply that comes back before the last moment its caller's server deadline allows, instead of at once on the slow best", async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(140, {
      serverDeadlineAtMs: 3_330,
    });
    try {
      await vi.advanceTimersByTimeAsync(200);
      // r1: delay 200 and offset -30, 60 ms over the reference. r2 is never
      // answered.
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(20);
      // Deciding on r1 at the 3,220 window would put the server at 3,190,
      // inside the caller's 3,330 deadline, and so would deciding at 3,310,
      // 20 ms before the server reaches it on the latest offset r1 allows
      // (3,330 - 0 - 20, that offset being -30 + 60 / 2). The window waits for
      // r2 and r3 until then at most.
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toEqual([
        expect.objectContaining({ reason: 'waiting', sampleId: 6, horizonMs: 160 }),
      ]);
      await vi.advanceTimersByTimeAsync(79);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      // r3 at 3,300: delay 120 and offset 0, faster than the reference.
      answerClockRequest(socket, sentRequest(socket, 8), 3_240);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 8, rttMs: 120, offsetMs: 0 }),
      );
      // The server reads 3,300, inside the deadline.
      expect(bridge.serverNowMs).toBe(3_300);
      expect(clockRecords('clock-round').at(-1)).toEqual({
        generation: 1,
        roundId,
        sampleId: 8,
        reason: 'complete',
        responseCount: 2,
        waitedMs: 80,
        rttMs: 120,
        offsetMs: 0,
        waitEnd: 'within-tolerance',
      });
      expect(clockRecords('clock-wait')).toEqual([
        { generation: 1, roundId, sampleId: 8, reason: 'complete' },
      ]);
      expect(readyRequestRows()).toHaveLength(3);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it("keeps its caller's clock when a clean reply comes back past the caller's server deadline, having ended the wait on the latest offset a held best allows", async () => {
    // A late PREPARE's sole caller, with a 3,330 server deadline.
    const { bridge, socket, settled, acquired } = await slowBestRound(140, {
      serverDeadlineAtMs: 3_330,
    });
    try {
      await vi.advanceTimersByTimeAsync(200);
      // r1: delay 200 and offset -30, what a reply held 60 ms on its receipt
      // gives on the reference's clock (delay 140 and offset 0). r2 is never
      // answered.
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(20);
      // Deciding on r1 at the 3,220 window would meet the deadline, and the
      // window waits for r2 and r3 until 3,310 at most: 20 ms before the
      // server reaches 3,330 on the latest offset r1 allows, -30 + 60 / 2 = 0
      // (3,330 - 0 - 20). On r1's own offset that moment would be 3,340
      // (3,330 + 30 - 20), 10 ms past the deadline on the reference's clock.
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toEqual([
        expect.objectContaining({ reason: 'waiting', sampleId: 6, horizonMs: 160 }),
      ]);
      await vi.advanceTimersByTimeAsync(115);
      // r3 comes back clean at 3,335: delay 155 and offset -0.5, within 20 ms
      // of the reference. Deciding the round on it would put the server at
      // 3,334.5, past the deadline, and leave the caller with no clock.
      answerClockRequest(socket, sentRequest(socket, 8), 3_257);
      await vi.advanceTimersByTimeAsync(0);
      // The round had already decided on r1 at 3,310, where the server read
      // 3,280 on r1's offset, within the deadline: the caller keeps r1.
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 6, rttMs: 200, offsetMs: -30 }),
      );
      expect(clockRecords('clock-round').at(-1)).toEqual({
        generation: 1,
        roundId,
        sampleId: 6,
        reason: 'complete',
        responseCount: 1,
        waitedMs: 90,
        rttMs: 200,
        offsetMs: -30,
        waitEnd: 'deadline',
      });
      expect(clockRecords('clock-wait')).toEqual([
        { generation: 1, roundId, sampleId: 6, reason: 'complete' },
      ]);
      // r3 is a later candidate only, never a change to the decision.
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        requestId: 8,
        roundId,
        source: 'ready-late',
        accepted: true,
        rttMs: 155,
        offsetMs: -0.5,
      });
      expect(bridge.captureClockSnapshot()).toBe(settled.mock.calls[0]?.[0]);
      expect(readyRequestRows()).toHaveLength(3);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it("records waitEnd deadline with its best's delay and offset, and no waitedMs, when a server deadline decides a round at its first due decision", async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(140, {
      serverDeadlineAtMs: 3_200,
    });
    try {
      await vi.advanceTimersByTimeAsync(200);
      // r1: delay 200 and offset -30, 60 ms over the reference. r2 and r3 are
      // never answered.
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(19);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      // At the 3,220 window the server reads 3,190 on r1's offset, inside the
      // caller's 3,200 deadline, so deciding now meets it. On the latest offset
      // r1 allows, -30 + 60 / 2 = 0, the server would read 3,220, but whether
      // deciding now meets a deadline is judged on r1's own offset, which the
      // decision uses. The last moment that keeps 20 ms of the deadline on
      // that latest offset, 3,180 (3,200 - 0 - 20), has passed, so the window
      // decides on r1 at once, though r2 and r3 could still come back faster.
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 6, rttMs: 200, offsetMs: -30 }),
      );
      // It never waited: no 'waiting' row and no waitedMs. The decision still
      // says that a deadline decided it, and on what.
      expect(clockRecords('clock-round')).toEqual([
        {
          generation: 1,
          roundId,
          sampleId: 6,
          reason: 'complete',
          responseCount: 1,
          rttMs: 200,
          offsetMs: -30,
          waitEnd: 'deadline',
        },
      ]);
      expect(clockRecords('clock-wait')).toEqual([
        { generation: 1, roundId, sampleId: 6, reason: 'complete' },
      ]);
      expect(readyRequestRows()).toHaveLength(3);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('ends a wait with waitEnd deadline at the last moment a caller that joined it allows, on the offset of the best by then', async () => {
    // The first caller, like a reconciliation, has no server deadline.
    const { bridge, socket, settled, acquired } = await slowBestRound(140);
    try {
      await vi.advanceTimersByTimeAsync(200);
      // r1: delay 200 and offset -30, 60 ms over the reference.
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(20);
      // The window waits for r2 and r3, with its horizon at 3,380.
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toEqual([
        expect.objectContaining({ reason: 'waiting', sampleId: 6, horizonMs: 160 }),
      ]);
      await vi.advanceTimersByTimeAsync(30);
      // At 3,250 a second fresh caller joins the waiting round with a 3,330
      // server deadline, sending nothing. On the latest offset r1 allows,
      // -30 + 60 / 2 = 0, its last meetable moment is 3,310 (3,330 - 0 - 20),
      // before the horizon.
      const requests = clockRequests(socket).length;
      const joined = vi.fn();
      const joinedAcquired = bridge
        .acquireClock({ fresh: true, timeoutMs: 1_000, serverDeadlineAtMs: 3_330 })
        .then(joined);
      expect(clockRequests(socket)).toHaveLength(requests);
      await vi.advanceTimersByTimeAsync(20);
      expect(settled).not.toHaveBeenCalled();
      expect(joined).not.toHaveBeenCalled();
      // r2 at 3,270: delay 190 and offset -15 (held 10 ms on its way out and
      // 40 ms on its way back), still 50 ms over the reference, while r3 could
      // still come back faster. Deciding on r2 now would put the server at
      // 3,255, inside the joined caller's deadline, and so does waiting: on the
      // latest offset r2 allows, -15 + 50 / 2 = 10, that caller's last
      // meetable moment moves to 3,300 (3,330 - 10 - 20), still before the
      // horizon, now 3,370.
      answerClockRequest(socket, sentRequest(socket, 7), 3_160);
      await vi.advanceTimersByTimeAsync(29);
      expect(settled).not.toHaveBeenCalled();
      expect(joined).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 7, offsetMs: -15, rttMs: 190 }),
      );
      expect(joined).toHaveBeenCalledExactlyOnceWith(settled.mock.calls[0]?.[0]);
      // The server reads 3,285 on r2's offset: the joined caller meets its
      // deadline.
      expect(bridge.serverNowMs).toBe(3_285);
      expect(clockRecords('clock-round').at(-1)).toEqual({
        generation: 1,
        roundId,
        sampleId: 7,
        reason: 'complete',
        responseCount: 2,
        waitedMs: 80,
        rttMs: 190,
        offsetMs: -15,
        waitEnd: 'deadline',
      });
      expect(clockRecords('clock-wait')).toEqual([
        { generation: 1, roundId, sampleId: 7, reason: 'complete' },
        { generation: 1, roundId, sampleId: 7, reason: 'complete' },
      ]);
      expect(readyRequestRows()).toHaveLength(3);
      await Promise.all([acquired, joinedAcquired]);
    } finally {
      bridge.disconnect();
    }
  });

  it.each([
    {
      label: 'its last meetable moment still ahead',
      serverDeadlineAtMs: 3_330,
      firstLeaves: false,
      decidedAtMs: 3_310,
    },
    {
      label: 'its last meetable moment already past',
      serverDeadlineAtMs: 3_235,
      firstLeaves: false,
      decidedAtMs: 3_250,
    },
    {
      label: 'the first caller leaving right after the join',
      serverDeadlineAtMs: 3_330,
      firstLeaves: true,
      decidedAtMs: 3_310,
    },
  ])(
    'checks a caller that joins a waiting round as it joins, so its server deadline caps the wait with no further reply ($label)',
    async ({ serverDeadlineAtMs, firstLeaves, decidedAtMs }) => {
      const firstCaller = new AbortController();
      // The first caller, like a reconciliation, has no server deadline.
      const { bridge, socket, settled, acquired } = await slowBestRound(140, {
        signal: firstCaller.signal,
      });
      try {
        await vi.advanceTimersByTimeAsync(200);
        // r1: delay 200 and offset -30, 60 ms over the reference. r2 and r3
        // are never answered.
        answerClockRequest(socket, sentRequest(socket, 6), 3_070);
        const roundId = clockRecords('clock-sample').at(-1)?.roundId;
        expect(roundId).toEqual(expect.any(Number));
        await vi.advanceTimersByTimeAsync(20);
        // The window waits, with its horizon at 3,380.
        expect(settled).not.toHaveBeenCalled();
        expect(clockRecords('clock-round')).toEqual([
          expect.objectContaining({ reason: 'waiting', sampleId: 6, horizonMs: 160 }),
        ]);
        await vi.advanceTimersByTimeAsync(30);
        // At 3,250 a PREPARE joins with a server deadline that deciding now
        // meets (the server reads 3,220 on r1's offset) and the horizon would
        // miss (3,350 on it). Its last meetable moment is 20 ms before the
        // server reaches that deadline on the latest offset r1 allows,
        // -30 + 60 / 2 = 0: 3,310 for 3,330 (3,330 - 0 - 20), still ahead, or
        // 3,215 for 3,235 (3,235 - 0 - 20), already past. On that latest
        // offset the server would already read 3,250, past 3,235, but whether
        // deciding now meets a deadline is judged on r1's own offset.
        const joined = vi.fn();
        const joinedAcquired = bridge
          .acquireClock({ fresh: true, timeoutMs: 1_000, serverDeadlineAtMs })
          .then(joined);
        // As the App's PREPARE ends the reconciliation it replaces.
        if (firstLeaves) firstCaller.abort();
        if (decidedAtMs > Date.now()) {
          await vi.advanceTimersByTimeAsync(decidedAtMs - 1 - Date.now());
          expect(joined).not.toHaveBeenCalled();
          await vi.advanceTimersByTimeAsync(1);
        } else {
          await vi.advanceTimersByTimeAsync(0);
        }
        expect(joined).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ sampleId: 6, rttMs: 200, offsetMs: -30 }),
        );
        expect(settled).toHaveBeenCalledExactlyOnceWith(
          firstLeaves ? null : joined.mock.calls[0]?.[0],
        );
        // The joined caller meets its deadline: the server reads 3,280 or 3,220.
        expect(bridge.serverNowMs).toBe(decidedAtMs - 30);
        expect(clockRecords('clock-round').at(-1)).toEqual({
          generation: 1,
          roundId,
          sampleId: 6,
          reason: 'complete',
          responseCount: 1,
          waitedMs: decidedAtMs - 3_220,
          rttMs: 200,
          offsetMs: -30,
          waitEnd: 'deadline',
        });
        expect(clockRecords('clock-wait')).toEqual([
          firstLeaves
            ? { generation: 1, roundId, sampleId: null, reason: 'aborted' }
            : { generation: 1, roundId, sampleId: 6, reason: 'complete' },
          { generation: 1, roundId, sampleId: 6, reason: 'complete' },
        ]);
        expect(readyRequestRows()).toHaveLength(3);
        await Promise.all([acquired, joinedAcquired]);
      } finally {
        bridge.disconnect();
      }
    },
  );

  it.each([
    {
      label: 'in the round from its start',
      joinsWaiting: false,
      serverAheadMs: 0,
      serverDeadlineAtMs: 3_150,
    },
    {
      label: 'joining the waiting round',
      joinsWaiting: true,
      serverAheadMs: 0,
      serverDeadlineAtMs: 3_150,
    },
    {
      label: 'past it on a server clock 1,000 ms ahead, though not on the device clock',
      joinsWaiting: false,
      serverAheadMs: 1_000,
      serverDeadlineAtMs: 4_150,
    },
  ])(
    'does not let a caller already past its server deadline cut a wait that another caller benefits from ($label)',
    async ({ joinsWaiting, serverAheadMs, serverDeadlineAtMs }) => {
      // The first caller, like a reconciliation, has no server deadline.
      const { bridge, socket, settled, acquired } = await slowBestRound(140, { serverAheadMs });
      const late = vi.fn();
      const joinLate = () =>
        bridge.acquireClock({ fresh: true, timeoutMs: 1_000, serverDeadlineAtMs }).then(late);
      let lateAcquired = joinsWaiting ? null : joinLate();
      try {
        await vi.advanceTimersByTimeAsync(200);
        // r1: delay 200 and offset serverAheadMs - 30, 60 ms over the
        // reference. r2 is never answered.
        answerClockRequest(socket, sentRequest(socket, 6), 3_070 + serverAheadMs);
        const roundId = clockRecords('clock-sample').at(-1)?.roundId;
        expect(roundId).toEqual(expect.any(Number));
        await vi.advanceTimersByTimeAsync(20);
        // At the 3,220 window the server already reads 40 ms past the late
        // caller's deadline (3,190 against 3,150, or 4,190 against 4,150), and
        // the round waits for the first caller.
        expect(settled).not.toHaveBeenCalled();
        expect(late).not.toHaveBeenCalled();
        expect(clockRecords('clock-round')).toEqual([
          expect.objectContaining({ reason: 'waiting', sampleId: 6, horizonMs: 160 }),
        ]);
        await vi.advanceTimersByTimeAsync(30);
        if (joinsWaiting) {
          // The late caller joins the waiting round at 3,250, with the server
          // 70 ms past its deadline.
          lateAcquired = joinLate();
        }
        await vi.advanceTimersByTimeAsync(69);
        expect(settled).not.toHaveBeenCalled();
        expect(late).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        // r3 at 3,320: delay 140 and offset serverAheadMs, as fast as the
        // reference.
        answerClockRequest(socket, sentRequest(socket, 8), 3_250 + serverAheadMs);
        await vi.advanceTimersByTimeAsync(0);
        expect(settled).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ sampleId: 8, rttMs: 140, offsetMs: serverAheadMs }),
        );
        expect(late).toHaveBeenCalledExactlyOnceWith(null);
        expect(clockRecords('clock-round').at(-1)).toEqual({
          generation: 1,
          roundId,
          sampleId: 8,
          reason: 'complete',
          responseCount: 2,
          waitedMs: 100,
          rttMs: 140,
          offsetMs: serverAheadMs,
          waitEnd: 'within-tolerance',
        });
        expect(clockRecords('clock-wait')).toEqual([
          { generation: 1, roundId, sampleId: 8, reason: 'complete' },
          { generation: 1, roundId, sampleId: null, reason: 'deadline' },
        ]);
        expect(readyRequestRows()).toHaveLength(3);
        await Promise.all([acquired, lateAcquired]);
      } finally {
        bridge.disconnect();
      }
    },
  );

  it('decides at once when a decision falls due before the 180 ms request leaves, and never sends that request', async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(30);
    try {
      await vi.advanceTimersByTimeAsync(70);
      // r1: delay 70 and offset -15.
      answerClockRequest(socket, sentRequest(socket, 6), 3_020);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(80);
      // r2 (sent at 3,080): delay 70 and offset -15, 40 ms over the reference,
      // with nothing the round sent still out.
      answerClockRequest(socket, sentRequest(socket, 7), 3_100);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sampleId: 7 }));
      expect(clockRecords('clock-round')).toEqual([
        { generation: 1, roundId, sampleId: 7, reason: 'complete', responseCount: 2 },
      ]);
      await vi.advanceTimersByTimeAsync(250);
      expect(readyRequestRows()).toHaveLength(2);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('waits from its second usable reply before the window while its 180 ms request is still out', async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(100);
    try {
      await vi.advanceTimersByTimeAsync(150);
      // r1: delay 150 and offset 0.
      answerClockRequest(socket, sentRequest(socket, 6), 3_075);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(55);
      // r2 (sent at 3,080) at 3,205, before the window: delay 125 and offset
      // -0.5, 25 ms over the reference, while r3 (sent at 3,180) is still out.
      answerClockRequest(socket, sentRequest(socket, 7), 3_142);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toEqual([
        {
          generation: 1,
          roundId,
          sampleId: 7,
          reason: 'waiting',
          responseCount: 2,
          rttMs: 125,
          offsetMs: -0.5,
          bestCandidateSampleId: 1,
          bestCandidateRttMs: 100,
          bestCandidateOffsetMs: 0,
          bestCandidateAgeMs: 2_105,
          excessDelayToleranceMs: 20,
          outstandingRequestCount: 1,
          horizonMs: 100,
        },
      ]);
      await vi.advanceTimersByTimeAsync(15);
      // The window at 3,220 keeps waiting, with no second 'waiting' row.
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(70);
      // r3 at 3,290: delay 110 and offset 0, within 20 ms of the reference.
      answerClockRequest(socket, sentRequest(socket, 8), 3_235);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 8, offsetMs: 0, rttMs: 110 }),
      );
      expect(clockRecords('clock-round').at(-1)).toEqual({
        generation: 1,
        roundId,
        sampleId: 8,
        reason: 'complete',
        responseCount: 3,
        waitedMs: 85,
        rttMs: 110,
        offsetMs: 0,
        waitEnd: 'within-tolerance',
      });
      expect(readyRequestRows()).toHaveLength(3);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('ends a wait that began before the window at its refused last reply, deciding on its best at that receipt', async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(100);
    try {
      await vi.advanceTimersByTimeAsync(150);
      // r1: delay 150 and offset 0.
      answerClockRequest(socket, sentRequest(socket, 6), 3_075);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(55);
      // r2 at 3,205: delay 125 and offset -0.5, 25 ms over the reference,
      // while r3 is still out.
      answerClockRequest(socket, sentRequest(socket, 7), 3_142);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toEqual([
        expect.objectContaining({ reason: 'waiting', sampleId: 7, outstandingRequestCount: 1 }),
      ]);
      await vi.advanceTimersByTimeAsync(5);
      // r3 at 3,210, before the window, with its server stamps reversed.
      answerClockStamps(socket, sentRequest(socket, 8), 3_200, 3_190);
      await vi.advanceTimersByTimeAsync(0);
      // Nothing is left that could come back faster: r2 decides at this
      // receipt, not at the 3,220 window.
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 7, offsetMs: -0.5, rttMs: 125 }),
      );
      expect(clockRecords('clock-sample').at(-1)).toMatchObject({
        requestId: 8,
        accepted: false,
        reason: 'server-stamps-reversed',
      });
      expect(clockRecords('clock-round').at(-1)).toEqual({
        generation: 1,
        roundId,
        sampleId: 7,
        reason: 'complete',
        responseCount: 2,
        waitedMs: 5,
        rttMs: 125,
        offsetMs: -0.5,
        waitEnd: 'no-faster-reply',
      });
      expect(readyRequestRows()).toHaveLength(3);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it.each(['a fresh socket', 'a reference older than a minute'] as const)(
    'decides on a held first reply as before with no delay reference (%s)',
    async (reference) => {
      const bridge = new ServerProRoomNetworkBridge();
      const socket = await openBridge(bridge);
      try {
        await vi.advanceTimersByTimeAsync(0);
        // A fresh socket's connection requests are never answered.
        if (reference === 'a reference older than a minute') {
          // The only accepted sample, received at 1,140 (delay 140, offset 0).
          // The refreshes at 31,000 and 61,000 stay unanswered.
          const connection = clockRequests(socket).at(-1)!;
          await vi.advanceTimersByTimeAsync(140);
          answerClockRequest(socket, connection, 1_070);
        }
        const startMs = reference === 'a fresh socket' ? 3_000 : 62_000;
        await vi.advanceTimersByTimeAsync(startMs - Date.now());
        const settled = vi.fn();
        const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
        const first = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(259);
        expect(settled).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        // Delay 260 and offset -60, past the empty window.
        answerClockRequest(socket, first, startMs + 70);
        const roundId = clockRecords('clock-sample').at(-1)?.roundId;
        expect(roundId).toEqual(expect.any(Number));
        await vi.advanceTimersByTimeAsync(0);
        expect(settled).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ offsetMs: -60, rttMs: 260 }),
        );
        expect(clockRecords('clock-round')).toEqual([
          {
            generation: 1,
            roundId,
            sampleId: requestIdOf(first),
            reason: 'complete',
            responseCount: 1,
          },
        ]);
        await acquired;
      } finally {
        bridge.disconnect();
      }
    },
  );

  it('records an aborted wait and discards the round and its late replies when its last caller leaves', async () => {
    const abort = new AbortController();
    const { bridge, socket, settled, acquired } = await slowBestRound(140, {
      signal: abort.signal,
    });
    try {
      await vi.advanceTimersByTimeAsync(200);
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(20);
      // The window waits.
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(50);
      // While it waits: the connection's 30 s refresh, the caller's budget and
      // the round's horizon.
      expect(vi.getTimerCount()).toBe(3);
      abort.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledExactlyOnceWith(null);
      expect(clockRecords('clock-wait')).toEqual([
        { generation: 1, roundId, sampleId: null, reason: 'aborted' },
      ]);
      // Only the refresh is left: the budget went with the caller, and the
      // horizon with the round it was kept in.
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(10);
      answerClockRequest(socket, sentRequest(socket, 7), 3_160);
      const requests = clockRequests(socket).length;
      const records = getProStartObservations().length;
      await vi.advanceTimersByTimeAsync(200);
      expect(clockRecords('clock-round')).toEqual([
        expect.objectContaining({ roundId, reason: 'waiting' }),
      ]);
      expect(clockRecords('clock-sample').filter((detail) => detail.requestId === 7)).toEqual([]);
      // The horizon timer went with the round: nothing is sent or recorded after 3,280.
      expect(clockRequests(socket)).toHaveLength(requests);
      expect(getProStartObservations()).toHaveLength(records);
      expect(bridge.clockDiagnostics.readyCalibrationAgeMs).toBeNull();
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it.each([{ excessMs: 20 }, { excessMs: 21 }])(
    "waits only past a best more than 20 ms slower than the connection's lowest delay ($excessMs ms)",
    async ({ excessMs }) => {
      const { bridge, socket, settled, acquired } = await slowBestRound(140);
      try {
        await vi.advanceTimersByTimeAsync(140 + excessMs);
        // r1: delay 140 + excessMs and offset -excessMs / 2.
        answerClockRequest(socket, sentRequest(socket, 6), 3_070);
        const roundId = clockRecords('clock-sample').at(-1)?.roundId;
        expect(roundId).toEqual(expect.any(Number));
        await vi.advanceTimersByTimeAsync(80 - excessMs);
        if (excessMs === 20) {
          // Exactly the margin: the window decides on r1.
          expect(settled).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ sampleId: 6, rttMs: 160, offsetMs: -10 }),
          );
          expect(clockRecords('clock-round')).toEqual([
            { generation: 1, roundId, sampleId: 6, reason: 'complete', responseCount: 1 },
          ]);
        } else {
          // Just past it: the window waits.
          expect(settled).not.toHaveBeenCalled();
          expect(clockRecords('clock-round')).toEqual([
            expect.objectContaining({
              reason: 'waiting',
              sampleId: 6,
              rttMs: 161,
              offsetMs: -10.5,
              bestCandidateRttMs: 140,
              outstandingRequestCount: 2,
              horizonMs: 121,
            }),
          ]);
          await vi.advanceTimersByTimeAsync(5);
          // r2: delay 145 and offset -2.5.
          answerClockRequest(socket, sentRequest(socket, 7), 3_150);
          await vi.advanceTimersByTimeAsync(0);
          expect(settled).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ sampleId: 7, rttMs: 145, offsetMs: -2.5 }),
          );
          expect(clockRecords('clock-round').at(-1)).toMatchObject({
            reason: 'complete',
            sampleId: 7,
            waitEnd: 'within-tolerance',
            waitedMs: 5,
          });
        }
        await acquired;
      } finally {
        bridge.disconnect();
      }
    },
  );

  it('moves its horizon earlier when a reply improves the best but stays outside the margin', async () => {
    const { bridge, socket, settled, acquired } = await slowBestRound(140);
    try {
      await vi.advanceTimersByTimeAsync(200);
      // r1: delay 200, so the window's horizon is 3,380.
      answerClockRequest(socket, sentRequest(socket, 6), 3_070);
      await vi.advanceTimersByTimeAsync(70);
      // r2: delay 190, so the horizon moves to 3,370. r3 is never answered.
      answerClockRequest(socket, sentRequest(socket, 7), 3_175);
      await vi.advanceTimersByTimeAsync(99);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: 7, rttMs: 190, offsetMs: 0 }),
      );
      expect(clockRecords('clock-round').at(-1)).toMatchObject({
        reason: 'complete',
        sampleId: 7,
        responseCount: 2,
        waitedMs: 150,
        waitEnd: 'no-faster-reply',
      });
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('decides without waiting further once its delay reference ages past a minute during the wait', async () => {
    const { bridge, socket } = await openWithReference(140);
    try {
      await vi.advanceTimersByTimeAsync(60_900 - Date.now());
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(80);
      const second = clockRequests(socket).at(-1)!;
      expect(second.payload).toMatchObject({ clientSentAtMs: 60_980 });
      await vi.advanceTimersByTimeAsync(120);
      // r1: delay 200 and offset -30.
      answerClockRequest(socket, first, 60_970);
      await vi.advanceTimersByTimeAsync(20);
      // At the window the reference (received at 1,140) is 59,980 ms old: it waits.
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toEqual([
        expect.objectContaining({
          reason: 'waiting',
          sampleId: requestIdOf(first),
          bestCandidateSampleId: 1,
          bestCandidateAgeMs: 59_980,
          horizonMs: 160,
        }),
      ]);
      await vi.advanceTimersByTimeAsync(40);
      // r2: delay 180 and offset -15. The reference is now 60,020 ms old.
      answerClockRequest(socket, second, 61_055);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: requestIdOf(second), rttMs: 180, offsetMs: -15 }),
      );
      expect(clockRecords('clock-round').at(-1)).toMatchObject({
        reason: 'complete',
        sampleId: requestIdOf(second),
        waitedMs: 40,
        waitEnd: 'no-reference',
      });
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('decides at its window with no reference once the only reference aged past a minute after the slow reply', async () => {
    // c1, received at 1,140, is the connection's only sample.
    const { bridge, socket } = await openWithReference(140);
    try {
      await vi.advanceTimersByTimeAsync(60_940 - Date.now());
      const settled = vi.fn();
      const acquired = bridge.acquireClock({ fresh: true, timeoutMs: 1_000 }).then(settled);
      const first = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(190);
      // r1 at 61,130: delay 190 and offset -25, while c1 is 59,990 ms old and
      // stays in the pool.
      answerClockRequest(socket, first, 61_010);
      const roundId = clockRecords('clock-sample').at(-1)?.roundId;
      expect(roundId).toEqual(expect.any(Number));
      await vi.advanceTimersByTimeAsync(29);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      // At the 61,160 window c1 is 60,020 ms old, so it is no reference, and
      // the window decides on r1 though r2 and r3 are still out.
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sampleId: requestIdOf(first), rttMs: 190, offsetMs: -25 }),
      );
      expect(clockRecords('clock-round')).toEqual([
        {
          generation: 1,
          roundId,
          sampleId: requestIdOf(first),
          reason: 'complete',
          responseCount: 1,
        },
      ]);
      await acquired;
    } finally {
      bridge.disconnect();
    }
  });

  it('decides a 900 ms reply against a 334 ms connection sample at the caller budget, still within it (#295)', async () => {
    const bridge = new ServerProRoomNetworkBridge();
    const socket = await openBridge(bridge);
    try {
      await vi.advanceTimersByTimeAsync(0);
      const initial = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(334);
      // Delay 334 and offset 817.
      answerClockRequest(socket, initial, 1_984);
      await vi.advanceTimersByTimeAsync(2_000);

      const startedAt = Date.now();
      const settled = vi.fn();
      const calibrated = bridge
        .waitForFreshClockCalibration({
          serverDeadlineAtMs: Number.MAX_SAFE_INTEGER,
          fallbackTimeoutMs: 1_000,
        })
        .then(settled);
      const request = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(220);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(680);
      // Delay 900 and offset 817: 566 ms over the connection's sample, with
      // the round's 80 and 180 ms requests still out.
      answerClockRequest(socket, request, Math.round(startedAt + 900 / 2 + 817));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).not.toHaveBeenCalled();
      expect(clockRecords('clock-round')).toEqual([
        expect.objectContaining({
          reason: 'waiting',
          sampleId: 6,
          rttMs: 900,
          offsetMs: 817,
          bestCandidateSampleId: 1,
          bestCandidateRttMs: 334,
          bestCandidateOffsetMs: 817,
          bestCandidateAgeMs: 2_900,
          outstandingRequestCount: 2,
          horizonMs: 180,
        }),
      ]);
      // The 1 s budget at 4,334 comes before the horizon at 4,414.
      await vi.advanceTimersByTimeAsync(100);
      await calibrated;
      expect(settled).toHaveBeenCalledExactlyOnceWith(true);
      expect(bridge.clockDiagnostics).toMatchObject({ bestRttMs: 900, readyCalibrationAgeMs: 0 });
      expect(clockRecords('clock-round').at(-1)).toMatchObject({
        reason: 'complete',
        sampleId: 6,
        waitedMs: 100,
        rttMs: 900,
        offsetMs: 817,
        waitEnd: 'budget',
      });

      const requests = clockRequests(socket).length;
      await expect(
        bridge.waitForFreshClockCalibration({
          serverDeadlineAtMs: Number.MAX_SAFE_INTEGER,
          fallbackTimeoutMs: 1_000,
        }),
      ).resolves.toBe(true);
      expect(clockRequests(socket)).toHaveLength(requests);
    } finally {
      bridge.disconnect();
    }
  });
});
