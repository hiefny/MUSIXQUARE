/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetState, setState } from '../../core/state.ts';
import {
  getProStartObservations,
  resetProStartObservations,
} from '../../diagnostics/pro-start-observations.ts';
import type { QueueItemId } from '../../types/index.ts';
import type { ProRoomSignalingAccess } from '../../pro-room/api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  type ProRoomSnapshot,
} from '../../pro-room/contracts.ts';
import {
  PRO_ROOM_CLOCK_WAIT_MAX_MS,
  ServerProRoomNetworkBridge,
  proRoomServerBridge,
} from '../../pro-room/network-bridge.ts';
import { ProRoomPlaybackController } from '../../pro-room/playback-controller.ts';
import {
  registerProPlaybackMediaEndpoint,
  resetProPlaybackAuthorityHooks,
  type ProPlaybackMediaEndpoint,
  type ProPlaybackPrepareFailureReason,
  type ProPlaybackPrepareResult,
} from '../../pro-room/playback-authority-hooks.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';
// The Worker's barrier and COMMIT lead, from the copy pro-room-playback-timing.test.ts pins.
import {
  PRO_ROOM_PLAYBACK_COMMIT_LEAD_MS as COMMIT_LEAD_MS,
  PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS as BARRIER_MS,
} from './__helpers__/pro-room-playback-timing-copy.ts';

type SocketListener = (event: { data?: unknown; reason?: string }) => void;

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

async function openBridge(bridge: ServerProRoomNetworkBridge): Promise<FakeWebSocket> {
  const connecting = bridge.connect(snapshot(), access());
  const socket = FakeWebSocket.instances.at(-1);
  if (!socket) throw new Error('fake socket was not created');
  socket.dispatch('open');
  await connecting;
  return socket;
}

function clockRequests(socket: FakeWebSocket): Array<Record<string, unknown>> {
  return socket.sent
    .map((raw) => JSON.parse(raw) as Record<string, unknown>)
    .filter((frame) => frame.channel === 'clock');
}

/** A four-timestamp reply from a server that held the request for no time. */
function answerClockRequest(
  socket: FakeWebSocket,
  request: Record<string, unknown>,
  serverTimeMs: number,
): void {
  const payload = request.payload as Record<string, unknown>;
  socket.dispatch(
    'message',
    JSON.stringify({
      type: 'pro-clock',
      version: 2,
      requestId: payload.requestId,
      clientSentAtMs: payload.clientSentAtMs,
      serverReceivedAtMs: serverTimeMs,
      serverSentAtMs: serverTimeMs,
    }),
  );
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
  const invalidate = vi.fn<NonNullable<ProPlaybackMediaEndpoint['invalidateCommitted']>>();
  const unregister = registerProPlaybackMediaEndpoint({
    prepare,
    commit,
    invalidateCommitted: invalidate,
  });
  const heartbeat = vi.fn().mockResolvedValue(undefined);
  const execute = vi.fn();
  const reportReady = vi.fn();
  const controller = new ProRoomPlaybackController({
    isActive: () => true,
    getCanonicalSnapshot: () => current,
    getPlaylistSnapshot: () => current,
    capturePlaylistLease: () => ({ generation: 1, roomCode: ROOM_CODE }),
    isPlaylistLeaseCurrent: () => true,
    getRoomAbortSignal: () => undefined,
    subscribePlaylistProjection: () => () => undefined,
    runHeartbeat: heartbeat,
    reportPlaybackTransitionReady: reportReady,
    executePlaybackCommand: execute,
    recoverTerminalSession: vi.fn().mockResolvedValue(undefined),
  });
  return {
    controller,
    current,
    prepare,
    commit,
    execute,
    reportReady,
    unregister,
    invalidate,
    heartbeat,
  };
}

beforeEach(() => {
  resetState();
  resetProStartObservations();
  resetProPlaybackAuthorityHooks();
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
  proRoomServerBridge.disconnect();
  resetProPlaybackAuthorityHooks();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetState();
});

function prepareControllerTransition(fixture: ReturnType<typeof createSnapshotPlaybackController>) {
  const { current, controller } = fixture;
  setState('playlist.items', current.playlist as never);
  const target = { ...current.playback, revision: 2, positionSeconds: 0, updatedAtMs: Date.now() };
  const event = {
    type: 'pro-playback-prepare' as const,
    transitionId: `transition_${'q'.repeat(22)}`,
    serverTimeMs: Date.now(),
    deadlineAtMs: Date.now() + BARRIER_MS,
    basePlaybackRevision: 1,
    target,
  };
  controller.acceptPrepare(event);
  return event;
}

async function answerSymmetricReady(socket: FakeWebSocket) {
  const first = clockRequests(socket).at(-1)!;
  await vi.advanceTimersByTimeAsync(20);
  answerClockRequest(socket, first, Date.now() - 10);
  await vi.advanceTimersByTimeAsync(60);
  const second = clockRequests(socket).at(-1)!;
  await vi.advanceTimersByTimeAsync(20);
  answerClockRequest(socket, second, Date.now() - 10);
  await vi.advanceTimersByTimeAsync(0);
}

describe('PRO work-scoped clock selection', () => {
  it.each([true, false])(
    'bounds an early non-cohort COMMIT independently of pending READY (clock reply %s)',
    async (respond) => {
      const socket = await openBridge(proRoomServerBridge);
      const fixture = createSnapshotPlaybackController();
      try {
        const prepared = prepareControllerTransition(fixture);
        await vi.advanceTimersByTimeAsync(0);
        fixture.controller.acceptCommit({
          type: 'pro-playback-commit',
          transitionId: prepared.transitionId,
          serverTimeMs: 1000,
          executeAtMs: 1000 + COMMIT_LEAD_MS,
          playback: { ...prepared.target, updatedAtMs: 1000 + COMMIT_LEAD_MS },
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(fixture.commit).not.toHaveBeenCalled();
        if (respond) {
          const request = clockRequests(socket).at(-1)!;
          await vi.advanceTimersByTimeAsync(20);
          answerClockRequest(socket, request, 1010);
          await vi.advanceTimersByTimeAsync(0);
          expect(fixture.commit).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ scheduleDelayMs: COMMIT_LEAD_MS - 20, positionSeconds: 0 }),
          );
        } else {
          // The App's own 700 ms COMMIT clock wait, not the Worker's lead.
          await vi.advanceTimersByTimeAsync(700);
          expect(fixture.commit).not.toHaveBeenCalled();
          expect(fixture.invalidate).toHaveBeenCalledTimes(1);
          await vi.advanceTimersByTimeAsync(250);
          expect(fixture.heartbeat).toHaveBeenCalledTimes(1);
        }
        expect(fixture.reportReady).not.toHaveBeenCalled();
      } finally {
        fixture.controller.resetPlaylistRuntime();
        fixture.unregister();
      }
    },
  );

  it.each(['file', 'youtube'] as const)(
    'keeps READY clock through a background refresh for %s',
    async (mediaKind) => {
      const socket = await openBridge(proRoomServerBridge);
      const fixture = createSnapshotPlaybackController();
      const { controller, current, commit, reportReady } = fixture;
      if (mediaKind === 'file') {
        current.playlist[0]!.source = {
          kind: 'pro-r2',
          assetId: 'asset_00000001',
          version: 1,
          byteLength: 1000,
          mime: 'audio/mpeg',
        };
        current.playback.youtubeSubIndex = null;
        current.playback.youtubeVideoId = null;
        fixture.prepare.mockImplementation(async (request) => ({
          status: 'ready',
          authority: request.authority,
          queueItemId: request.queueItemId,
          mediaKind: 'file',
          durationSeconds: 180,
          youtubeSubIndex: null,
          youtubeVideoId: null,
        }));
      }
      try {
        await vi.advanceTimersByTimeAsync(29_000);
        const prepared = prepareControllerTransition(fixture);
        await vi.advanceTimersByTimeAsync(0);
        await answerSymmetricReady(socket);
        expect(reportReady).toHaveBeenCalledWith(expect.objectContaining({ status: 'ready' }));
        await vi.advanceTimersByTimeAsync(900);
        const refresh = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(200);
        // Uplink 10ms / downlink 190ms would replace the estimate by -90ms.
        answerClockRequest(socket, refresh, 31_010);
        controller.acceptCommit({
          type: 'pro-playback-commit',
          transitionId: prepared.transitionId,
          serverTimeMs: 31_200,
          executeAtMs: 31_200 + COMMIT_LEAD_MS,
          playback: { ...prepared.target, updatedAtMs: 31_200 + COMMIT_LEAD_MS },
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(commit).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ scheduleDelayMs: COMMIT_LEAD_MS, positionSeconds: 0 }),
        );
      } finally {
        controller.resetPlaylistRuntime();
        fixture.unregister();
      }
    },
  );

  it.each([null, `transition_${'q'.repeat(22)}`])(
    'waits for the first clock in a snapshotless COMMIT (%s)',
    async (transitionId) => {
      vi.setSystemTime(10_180);
      const socket = await openBridge(proRoomServerBridge);
      const fixture = createSnapshotPlaybackController();
      try {
        fixture.controller.acceptCommit({
          type: 'pro-playback-commit',
          transitionId,
          serverTimeMs: 10_000,
          executeAtMs: 10_000 + COMMIT_LEAD_MS,
          playback: { ...fixture.current.playback, positionSeconds: 0 },
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(fixture.commit).not.toHaveBeenCalled();
        const request = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(20);
        answerClockRequest(socket, request, 10_190);
        await vi.advanceTimersByTimeAsync(0);
        expect(fixture.commit).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            // Received 180 ms after it was sent, clock answered 20 ms later.
            scheduleDelayMs: COMMIT_LEAD_MS - 200,
            positionSeconds: 0,
            timingMode: 'scheduled-control',
          }),
        );
      } finally {
        fixture.controller.resetPlaylistRuntime();
        fixture.unregister();
      }
    },
  );

  it('uses the signed deadline to catch up after clock acquisition passes execution', async () => {
    // Received 20 ms before execution; the clock answers 60 ms later, 40 ms past it.
    const executeAtMs = 10_000 + COMMIT_LEAD_MS;
    vi.setSystemTime(executeAtMs - 20);
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    try {
      fixture.controller.acceptCommit({
        type: 'pro-playback-commit',
        transitionId: null,
        serverTimeMs: 10_000,
        executeAtMs,
        playback: { ...fixture.current.playback, positionSeconds: 12 },
      });
      await vi.advanceTimersByTimeAsync(0);
      const request = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(60);
      answerClockRequest(socket, request, executeAtMs + 10);
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ scheduleDelayMs: 0, positionSeconds: 12.04 }),
      );
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  it('never plays without a clock and requests one bounded recovery heartbeat', async () => {
    await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    try {
      const event = {
        type: 'pro-playback-commit' as const,
        transitionId: null,
        serverTimeMs: 1000,
        executeAtMs: 1000 + COMMIT_LEAD_MS,
        playback: fixture.current.playback,
      };
      fixture.controller.acceptCommit(event);
      // The App's own 700 ms COMMIT clock wait, not the Worker's lead.
      await vi.advanceTimersByTimeAsync(700);
      expect(fixture.commit).not.toHaveBeenCalled();
      expect(fixture.invalidate).toHaveBeenCalledTimes(1);
      expect(fixture.prepare).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(250);
      expect(fixture.heartbeat).toHaveBeenCalledTimes(1);
      fixture.controller.acceptCommit(event);
      await vi.advanceTimersByTimeAsync(1500);
      expect(fixture.commit).not.toHaveBeenCalled();
      expect(fixture.heartbeat).toHaveBeenCalledTimes(1);
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  it.each(['paused', 'idle'] as const)(
    'does not make a newer %s wait for an obsolete clock',
    async (state) => {
      const socket = await openBridge(proRoomServerBridge);
      const fixture = createSnapshotPlaybackController();
      try {
        fixture.controller.acceptCommit({
          type: 'pro-playback-commit',
          transitionId: null,
          serverTimeMs: 1000,
          executeAtMs: 1000 + COMMIT_LEAD_MS,
          playback: fixture.current.playback,
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(fixture.commit).not.toHaveBeenCalled();
        fixture.controller.acceptCommit({
          type: 'pro-playback-commit',
          transitionId: null,
          serverTimeMs: 1000,
          executeAtMs: 1000,
          playback: {
            ...fixture.current.playback,
            revision: 2,
            state,
            queueItemId: state === 'idle' ? null : fixture.current.playback.queueItemId,
          },
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(fixture.commit).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ state, committedPlaybackRevision: 2 }),
        );
        const request = clockRequests(socket).at(-1)!;
        await vi.advanceTimersByTimeAsync(20);
        answerClockRequest(socket, request, 1010);
        await vi.advanceTimersByTimeAsync(1000);
        expect(fixture.commit).toHaveBeenCalledTimes(1);
      } finally {
        fixture.controller.resetPlaylistRuntime();
        fixture.unregister();
      }
    },
  );

  it('aborts a pending clock on room teardown and ignores its late response', async () => {
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    try {
      fixture.controller.acceptCommit({
        type: 'pro-playback-commit',
        transitionId: null,
        serverTimeMs: 1000,
        executeAtMs: 1000 + COMMIT_LEAD_MS,
        playback: fixture.current.playback,
      });
      await vi.advanceTimersByTimeAsync(0);
      const request = clockRequests(socket).at(-1)!;
      fixture.controller.resetPlaylistRuntime();
      await vi.advanceTimersByTimeAsync(20);
      answerClockRequest(socket, request, 1010);
      await vi.advanceTimersByTimeAsync(1000);
      expect(fixture.commit).not.toHaveBeenCalled();
      expect(fixture.heartbeat).not.toHaveBeenCalled();
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  it('reacquires a clock after reconnect rather than using the old READY lease', async () => {
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    try {
      const prepared = prepareControllerTransition(fixture);
      await vi.advanceTimersByTimeAsync(0);
      await answerSymmetricReady(socket);
      const opening = proRoomServerBridge.reconfigure(snapshot(), {
        ...access(),
        ticketSequence: 2,
      });
      const replacement = FakeWebSocket.instances.at(-1)!;
      replacement.dispatch('open');
      await opening;
      const execution = Date.now() + COMMIT_LEAD_MS;
      fixture.controller.acceptCommit({
        type: 'pro-playback-commit',
        transitionId: prepared.transitionId,
        serverTimeMs: Date.now(),
        executeAtMs: execution,
        playback: { ...prepared.target, updatedAtMs: execution },
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.commit).not.toHaveBeenCalled();
      const request = clockRequests(replacement).at(-1)!;
      await vi.advanceTimersByTimeAsync(20);
      answerClockRequest(replacement, request, Date.now() - 10);
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ scheduleDelayMs: COMMIT_LEAD_MS - 20, positionSeconds: 0 }),
      );
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });
});

describe('READY clock opened with the PREPARE (9.0.851)', () => {
  // proRoomServerBridge is shared by every test in this file, so its socket
  // generation and its request and round numbers carry over from earlier
  // tests. These rows read them from the ring instead of pinning them.
  function rows(kind: string) {
    return getProStartObservations()
      .filter((record) => record.kind === kind)
      .map((record) => record.detail);
  }

  /** This test's READY clock requests, in send order. */
  function readyRequestRows() {
    return rows('clock-request').filter((detail) => detail.source === 'ready');
  }

  function clockRows(purpose: 'prepare' | 'commit' | 'reconcile') {
    return rows('playback-clock').filter((detail) => detail.purpose === purpose);
  }

  it('names why a playback clock was not used: no connection, a newer clock, or a wait that ran out', async () => {
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    const commit = (transition: number) =>
      fixture.controller.acceptCommit({
        type: 'pro-playback-commit',
        transitionId: null,
        serverTimeMs: Date.now(),
        executeAtMs: Date.now() + COMMIT_LEAD_MS,
        playback: { ...fixture.current.playback, revision: transition, positionSeconds: 12 },
      });
    try {
      // No reply comes within the wait.
      commit(2);
      await vi.advanceTimersByTimeAsync(PRO_ROOM_CLOCK_WAIT_MAX_MS);
      expect(clockRows('commit')).toMatchObject([{ outcome: 'timeout', sampleId: null }]);

      // The clock that answered is replaced before this device reads it.
      const acquire = vi.spyOn(proRoomServerBridge, 'acquireClock').mockResolvedValueOnce({
        sampleId: 9,
        generation: 1,
        offsetMs: 0,
        rttMs: 20,
        sampledAtMs: Date.now(),
        roundId: null,
        source: 'connection',
      });
      commit(3);
      await vi.advanceTimersByTimeAsync(0);
      acquire.mockRestore();
      expect(clockRows('commit')[1]).toMatchObject({ outcome: 'stale', sampleId: 9 });

      // Nobody can be asked, so nothing waits.
      socket.readyState = FakeWebSocket.CLOSED;
      commit(4);
      await vi.advanceTimersByTimeAsync(0);
      expect(clockRows('commit')[2]).toMatchObject({ outcome: 'disconnected', sampleId: null });
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  function requestFor(socket: FakeWebSocket, requestId: unknown): Record<string, unknown> {
    const request = clockRequests(socket).find(
      (frame) => (frame.payload as Record<string, unknown>).requestId === requestId,
    );
    if (!request) throw new Error(`clock request ${String(requestId)} was not sent`);
    return request;
  }

  /** Answers this test's READY request at index, in send order, once one was sent. */
  function answerReady(socket: FakeWebSocket, index: number, serverTimeMs: number): void {
    const row = readyRequestRows()[index];
    if (row) answerClockRequest(socket, requestFor(socket, row.requestId), serverTimeMs);
  }

  /**
   * Holds the fixture's next media preparation until the test settles it:
   * ready with the fixture's YouTube result or a file result, failed for a
   * reason, or rejected.
   */
  function deferredMedia(fixture: ReturnType<typeof createSnapshotPlaybackController>) {
    let request!: Parameters<ProPlaybackMediaEndpoint['prepare']>[0];
    let settle!: (result: ProPlaybackPrepareResult) => void;
    let throwError!: (error: unknown) => void;
    fixture.prepare.mockImplementationOnce((received) => {
      request = received;
      return new Promise<ProPlaybackPrepareResult>((resolve, reject) => {
        settle = resolve;
        throwError = reject;
      });
    });
    return {
      finish: (mediaKind: 'youtube' | 'file' = 'youtube') =>
        settle({
          status: 'ready',
          authority: request.authority,
          queueItemId: request.queueItemId,
          mediaKind,
          durationSeconds: 180,
          youtubeSubIndex: mediaKind === 'youtube' ? 0 : null,
          youtubeVideoId: mediaKind === 'youtube' ? 'dQw4w9WgXcQ' : null,
        }),
      fail: (reason: ProPlaybackPrepareFailureReason) =>
        settle({
          status: 'failed',
          authority: request.authority,
          queueItemId: request.queueItemId,
          reason,
        }),
      reject: (error: Error) => throwError(error),
    };
  }

  /**
   * A PREPARE built like prepareControllerTransition's, for this transition
   * and target. Like that helper, it projects the fixture's playlist first.
   */
  function prepareEvent(
    fixture: ReturnType<typeof createSnapshotPlaybackController>,
    input: {
      transitionId: string;
      basePlaybackRevision: number;
      revision: number;
      positionSeconds: number;
    },
  ) {
    setState('playlist.items', fixture.current.playlist as never);
    return {
      type: 'pro-playback-prepare' as const,
      transitionId: input.transitionId,
      serverTimeMs: Date.now(),
      deadlineAtMs: Date.now() + BARRIER_MS,
      basePlaybackRevision: input.basePlaybackRevision,
      target: {
        ...fixture.current.playback,
        revision: input.revision,
        positionSeconds: input.positionSeconds,
        updatedAtMs: Date.now(),
      },
    };
  }

  /**
   * The connection's first reply (delay 10, offset +5) is the passive pool's
   * best. A PREPARE accepted at 1,010 then decides its READY round at 1,100
   * on r2 (delay 10, offset 0: no slower than that reply, so with no wait)
   * while its media is still preparing.
   */
  async function decideBesideMedia(
    socket: FakeWebSocket,
    fixture: ReturnType<typeof createSnapshotPlaybackController>,
  ) {
    await vi.advanceTimersByTimeAsync(0);
    const connection = clockRequests(socket).at(-1)!;
    await vi.advanceTimersByTimeAsync(10);
    answerClockRequest(socket, connection, 1_010);
    const media = deferredMedia(fixture);
    const prepared = prepareControllerTransition(fixture);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(20);
    // r1: delay 20 and offset 0.
    answerReady(socket, 0, 1_020);
    await vi.advanceTimersByTimeAsync(70);
    // r2, sent at 1,090: delay 10 and offset 0.
    answerReady(socket, 1, 1_095);
    await vi.advanceTimersByTimeAsync(0);
    return { media, prepared };
  }

  it('opens the READY round when the PREPARE is accepted, decides it while media prepares, and reports READY as soon as media is ready', async () => {
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    try {
      // c1, the connection's first request, is never answered.
      await vi.advanceTimersByTimeAsync(0);
      const connectionId = rows('clock-request')[0]?.requestId as number;
      const media = deferredMedia(fixture);
      const prepared = prepareControllerTransition(fixture);
      await vi.advanceTimersByTimeAsync(0);
      // r1 left inside acceptPrepare, beside the media preparation.
      expect(readyRequestRows()).toEqual([
        expect.objectContaining({ requestId: connectionId + 1 }),
      ]);
      expect(fixture.prepare).toHaveBeenCalledOnce();
      expect(fixture.reportReady).not.toHaveBeenCalled();
      // r1 comes back at 1,020 and r2 (sent at 1,080) at 1,100, both clean.
      await answerSymmetricReady(socket);
      expect(rows('clock-round')).toEqual([
        {
          generation: expect.any(Number),
          roundId: expect.any(Number),
          sampleId: connectionId + 2,
          reason: 'complete',
          responseCount: 2,
        },
      ]);
      expect(clockRows('prepare')).toMatchObject([
        {
          purpose: 'prepare',
          revision: 2,
          outcome: 'selected',
          sampleId: connectionId + 2,
          offsetMs: 0,
          rttMs: 20,
          elapsedMs: 100,
          mediaSettled: false,
        },
      ]);
      expect(fixture.reportReady).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_500 - Date.now());
      media.finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.reportReady).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          transitionId: prepared.transitionId,
          basePlaybackRevision: 1,
          status: 'ready',
        }),
      );
      expect(readyRequestRows()).toHaveLength(2);
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  it.each([
    { label: 'a failed result', status: 'failed' },
    { label: 'a rejection', status: null },
  ])(
    'ends its READY wait and sends no more READY requests when media settles with $label',
    async ({ status }) => {
      const socket = await openBridge(proRoomServerBridge);
      const fixture = createSnapshotPlaybackController();
      try {
        await vi.advanceTimersByTimeAsync(0);
        const media = deferredMedia(fixture);
        prepareControllerTransition(fixture);
        await vi.advanceTimersByTimeAsync(0);
        expect(readyRequestRows()).toHaveLength(1);
        const first = readyRequestRows()[0]?.requestId;
        await vi.advanceTimersByTimeAsync(30);
        if (status === 'failed') media.fail('media-unavailable');
        else media.reject(new Error('decode crashed'));
        await vi.advanceTimersByTimeAsync(0);
        if (status === 'failed') {
          expect(fixture.reportReady).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ status: 'failed' }),
          );
        } else {
          expect(fixture.reportReady).not.toHaveBeenCalled();
        }
        expect(clockRows('prepare')).toMatchObject([
          { outcome: 'aborted', sampleId: null, elapsedMs: 30, mediaSettled: true },
        ]);
        await vi.advanceTimersByTimeAsync(300);
        // No READY request at 1,080 or 1,180.
        expect(readyRequestRows()).toHaveLength(1);
        answerClockRequest(socket, requestFor(socket, first), 1_320);
        expect(rows('clock-sample').filter((detail) => detail.requestId === first)).toEqual([]);
        expect(rows('clock-round')).toEqual([]);
        expect(proRoomServerBridge.clockDiagnostics.readyCalibrationAgeMs).toBeNull();
      } finally {
        fixture.controller.resetPlaylistRuntime();
        fixture.unregister();
      }
    },
  );

  it.each([
    { label: 'a failed result', status: 'failed' },
    { label: 'a rejection', status: null },
  ])(
    'keeps the PREPARE target in queue projection when its media settles with $label',
    async ({ status }) => {
      await openBridge(proRoomServerBridge);
      const fixture = createSnapshotPlaybackController();
      // The first track stays committed while the PREPARE targets a second one.
      const target = '40000000-0000-4000-8000-000000000002' as QueueItemId;
      fixture.current.playlist.push({
        queueItemId: target,
        name: 'Next track',
        source: { kind: 'youtube', videoId: 'M7lc1UVf-VE' },
      });
      try {
        await vi.advanceTimersByTimeAsync(0);
        const media = deferredMedia(fixture);
        const event = prepareEvent(fixture, {
          transitionId: `transition_${'n'.repeat(22)}`,
          basePlaybackRevision: 1,
          revision: 2,
          positionSeconds: 0,
        });
        fixture.controller.acceptPrepare({
          ...event,
          target: { ...event.target, queueItemId: target, youtubeVideoId: 'M7lc1UVf-VE' },
        });
        // The media endpoint selects the target while it prepares it. The
        // fixture's endpoint does not, so the row does.
        setState('playlist.currentQueueItemId', target);
        await vi.advanceTimersByTimeAsync(0);
        // A queue-only snapshot, as another member's queue edit brings it: the
        // first track is still the committed one.
        const queueEdit = {
          ...fixture.current,
          revision: fixture.current.revision + 1,
          playlistRevision: fixture.current.playlistRevision + 1,
        };
        expect(fixture.controller.resolveProjectedQueueItemId(queueEdit)).toBe(target);
        await vi.advanceTimersByTimeAsync(30);
        if (status === 'failed') media.fail('decode-failed');
        else media.reject(new Error('decode crashed'));
        await vi.advanceTimersByTimeAsync(0);
        if (status === 'failed') {
          expect(fixture.reportReady).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ transitionId: event.transitionId, status: 'failed' }),
          );
        } else {
          // A rejection reports nothing.
          expect(fixture.reportReady).not.toHaveBeenCalled();
        }
        expect(clockRows('prepare')).toMatchObject([{ outcome: 'aborted', mediaSettled: true }]);
        // Either ends the READY wait, not the transition: until its COMMIT or
        // CANCEL, projection keeps the target this device is on.
        expect(fixture.controller.resolveProjectedQueueItemId(queueEdit)).toBe(target);
      } finally {
        fixture.controller.resetPlaylistRuntime();
        fixture.unregister();
      }
    },
  );

  it('lets a newer PREPARE delivered with no CANCEL first join the READY round still open, sending no new burst', async () => {
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    try {
      await vi.advanceTimersByTimeAsync(0);
      // A's media never settles; B's does.
      deferredMedia(fixture);
      const mediaB = deferredMedia(fixture);
      const a = prepareEvent(fixture, {
        transitionId: `transition_${'a'.repeat(22)}`,
        basePlaybackRevision: 1,
        revision: 2,
        positionSeconds: 0,
      });
      fixture.controller.acceptPrepare(a);
      await vi.advanceTimersByTimeAsync(0);
      expect(readyRequestRows()).toHaveLength(1);
      const roundId = readyRequestRows()[0]?.roundId;
      await vi.advanceTimersByTimeAsync(20);
      // r1: delay 20 and offset 0.
      answerReady(socket, 0, 1_010);
      await vi.advanceTimersByTimeAsync(30);
      // The server keeps the committed base for a superseding transition, so
      // B has A's base and target revision.
      const b = prepareEvent(fixture, {
        transitionId: `transition_${'b'.repeat(22)}`,
        basePlaybackRevision: 1,
        revision: 2,
        positionSeconds: 5,
      });
      fixture.controller.acceptPrepare(b);
      await vi.advanceTimersByTimeAsync(0);
      expect(readyRequestRows()).toHaveLength(1);
      // A's wait ended once B had joined its round.
      expect(clockRows('prepare')).toMatchObject([{ revision: 2, outcome: 'aborted' }]);
      await vi.advanceTimersByTimeAsync(30);
      // The round's r2 still leaves at 1,080, now for B.
      expect(readyRequestRows()).toEqual([
        expect.objectContaining({ roundId }),
        expect.objectContaining({ roundId }),
      ]);
      await vi.advanceTimersByTimeAsync(10);
      // r2: delay 10 and offset 0.
      answerReady(socket, 1, 1_085);
      await vi.advanceTimersByTimeAsync(0);
      expect(clockRows('prepare')[1]).toMatchObject({
        outcome: 'selected',
        sampleId: readyRequestRows()[1]?.requestId,
        elapsedMs: 40,
        mediaSettled: false,
      });
      expect(rows('clock-round')).toMatchObject([
        { roundId, reason: 'complete', responseCount: 2 },
      ]);
      mediaB.finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.reportReady).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ transitionId: b.transitionId, status: 'ready' }),
      );
      expect(readyRequestRows()).toHaveLength(2);
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  it("keeps a reconciliation's open READY round for a PREPARE accepted during it", async () => {
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    try {
      await vi.advanceTimersByTimeAsync(0);
      const media = deferredMedia(fixture);
      const reconcile = fixture.controller.requestReconciliation();
      await vi.advanceTimersByTimeAsync(0);
      // Its heartbeat resolves, and its fresh reconcile acquisition sends r1.
      expect(readyRequestRows()).toHaveLength(1);
      const roundId = readyRequestRows()[0]?.roundId;
      await vi.advanceTimersByTimeAsync(20);
      // r1: delay 20 and offset 0.
      answerReady(socket, 0, 1_010);
      await vi.advanceTimersByTimeAsync(10);
      prepareControllerTransition(fixture);
      await vi.advanceTimersByTimeAsync(0);
      expect(readyRequestRows()).toHaveLength(1);
      expect(clockRows('reconcile')).toMatchObject([{ outcome: 'aborted' }]);
      await expect(reconcile).resolves.toBe(false);
      await vi.advanceTimersByTimeAsync(50);
      // The round's r2 still leaves at 1,080, now for the PREPARE.
      expect(readyRequestRows()).toEqual([
        expect.objectContaining({ roundId }),
        expect.objectContaining({ roundId }),
      ]);
      await vi.advanceTimersByTimeAsync(10);
      // r2: delay 10 and offset 0.
      answerReady(socket, 1, 1_085);
      await vi.advanceTimersByTimeAsync(0);
      expect(clockRows('prepare')).toMatchObject([
        {
          outcome: 'selected',
          sampleId: readyRequestRows()[1]?.requestId,
          elapsedMs: 60,
          mediaSettled: false,
        },
      ]);
      expect(rows('clock-round')).toMatchObject([
        { roundId, reason: 'complete', responseCount: 2 },
      ]);
      media.finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.reportReady).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ status: 'ready' }),
      );
      expect(readyRequestRows()).toHaveLength(2);
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  it('commits a COMMIT that arrives before its media is ready with the READY decision made beside the media', async () => {
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    try {
      const { media, prepared } = await decideBesideMedia(socket, fixture);
      await vi.advanceTimersByTimeAsync(50);
      fixture.controller.acceptCommit({
        type: 'pro-playback-commit',
        transitionId: prepared.transitionId,
        serverTimeMs: 1_150,
        executeAtMs: 1_150 + COMMIT_LEAD_MS,
        playback: { ...prepared.target, updatedAtMs: 1_150 + COMMIT_LEAD_MS },
      });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(50);
      media.finish();
      await vi.advanceTimersByTimeAsync(0);
      // The COMMIT starts on the READY decision (offset 0), not on the
      // passive pool's best (offset +5).
      expect(fixture.commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ scheduleDelayMs: COMMIT_LEAD_MS - 50, positionSeconds: 0 }),
      );
      expect(clockRows('commit')[0]?.sampleId).toBe(clockRows('prepare')[0]?.sampleId);
      expect(clockRows('prepare')[0]?.sampleId).toBe(readyRequestRows()[1]?.requestId);
      expect(fixture.reportReady).not.toHaveBeenCalled();
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  it('keeps the READY decision taken at acceptance for a COMMIT whose media settles after the PREPARE deadline', async () => {
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    try {
      const { media, prepared } = await decideBesideMedia(socket, fixture);
      // To 4,010, the PREPARE's deadline.
      await vi.advanceTimersByTimeAsync(prepared.deadlineAtMs - Date.now());
      fixture.controller.acceptCommit({
        type: 'pro-playback-commit',
        transitionId: prepared.transitionId,
        serverTimeMs: prepared.deadlineAtMs,
        executeAtMs: prepared.deadlineAtMs + COMMIT_LEAD_MS,
        playback: { ...prepared.target, updatedAtMs: prepared.deadlineAtMs + COMMIT_LEAD_MS },
      });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(200);
      media.finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ scheduleDelayMs: COMMIT_LEAD_MS - 200 }),
      );
      expect(fixture.reportReady).not.toHaveBeenCalled();
      expect(clockRows('commit')[0]?.sampleId).toBe(clockRows('prepare')[0]?.sampleId);
      expect(clockRows('prepare')[0]?.sampleId).toBe(readyRequestRows()[1]?.requestId);
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  it('commits on the READY decision kept in the transition when media settles more than five seconds after it', async () => {
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    // A file track, whose download and decode can outlast the barrier.
    fixture.current.playlist[0]!.source = {
      kind: 'pro-r2',
      assetId: 'asset_00000001',
      version: 1,
      byteLength: 1000,
      mime: 'audio/mpeg',
    };
    fixture.current.playback.youtubeSubIndex = null;
    fixture.current.playback.youtubeVideoId = null;
    try {
      await vi.advanceTimersByTimeAsync(0);
      const connection = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(8);
      // c1: delay 8 and offset +5, the lowest delay in the passive pool.
      answerClockRequest(socket, connection, 1_009);
      const media = deferredMedia(fixture);
      const prepared = prepareControllerTransition(fixture);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(20);
      // r1: delay 20 and offset 0.
      answerReady(socket, 0, 1_018);
      await vi.advanceTimersByTimeAsync(70);
      // r2, sent at 1,088: delay 10 and offset 0, 2 ms over c1, so the round
      // decides on it at once.
      answerReady(socket, 1, 1_093);
      await vi.advanceTimersByTimeAsync(0);
      const decidedAtMs = Date.now();
      expect(clockRows('prepare')).toMatchObject([
        {
          outcome: 'selected',
          sampleId: readyRequestRows()[1]?.requestId,
          offsetMs: 0,
          rttMs: 10,
          mediaSettled: false,
        },
      ]);
      // The matching COMMIT at the PREPARE's deadline.
      await vi.advanceTimersByTimeAsync(prepared.deadlineAtMs - Date.now());
      const executeAtMs = prepared.deadlineAtMs + COMMIT_LEAD_MS;
      fixture.controller.acceptCommit({
        type: 'pro-playback-commit',
        transitionId: prepared.transitionId,
        serverTimeMs: prepared.deadlineAtMs,
        executeAtMs,
        playback: { ...prepared.target, updatedAtMs: executeAtMs },
      });
      await vi.advanceTimersByTimeAsync(0);
      // The media settles 5,100 ms after the decision. By then the bridge
      // hands a passive acquisition c1, not the decision.
      const mediaAtMs = decidedAtMs + 5_100;
      await vi.advanceTimersByTimeAsync(mediaAtMs - Date.now());
      expect(proRoomServerBridge.clockDiagnostics).toMatchObject({
        bestRttMs: 8,
        bestOffsetMs: 5,
        readyCalibrationAgeMs: 5_100,
      });
      media.finish('file');
      await vi.advanceTimersByTimeAsync(0);
      // It starts late, at the position the decision's offset 0 gives, and
      // takes no clock of its own.
      const lateMs = mediaAtMs - executeAtMs;
      expect(fixture.commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ scheduleDelayMs: 0, positionSeconds: lateMs / 1_000 }),
      );
      expect(clockRows('commit')).toEqual([
        expect.objectContaining({
          outcome: 'selected',
          sampleId: clockRows('prepare')[0]?.sampleId,
          offsetMs: 0,
          signedDelayMs: -lateMs,
          scheduleDelayMs: 0,
        }),
      ]);
      expect(fixture.reportReady).not.toHaveBeenCalled();
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  it("starts on the round's clean reply when the PREPARE's first two READY replies were held", async () => {
    const socket = await openBridge(proRoomServerBridge);
    const fixture = createSnapshotPlaybackController();
    try {
      await vi.advanceTimersByTimeAsync(0);
      const connection = clockRequests(socket).at(-1)!;
      await vi.advanceTimersByTimeAsync(140);
      // The reference: delay 140 and offset 0.
      answerClockRequest(socket, connection, 1_070);
      await vi.advanceTimersByTimeAsync(2_000 - Date.now());
      // Every READY request is answered on the same 140 ms route at offset 0,
      // its reply held 120 ms for its round's first request, 60 ms for the
      // second and not at all for the third.
      const send = socket.send.bind(socket);
      socket.send = (data: string) => {
        send(data);
        const frame = JSON.parse(data) as Record<string, unknown>;
        if (frame.channel !== 'clock') return;
        const payload = frame.payload as Record<string, unknown>;
        const row = rows('clock-request').find((detail) => detail.requestId === payload.requestId);
        if (row?.source !== 'ready') return;
        const index =
          readyRequestRows().filter((detail) => detail.roundId === row.roundId).length - 1;
        const clientSentAtMs = payload.clientSentAtMs as number;
        setTimeout(
          () => answerClockRequest(socket, frame, clientSentAtMs + 70),
          140 + ([120, 60, 0][index] ?? 0),
        );
      };
      const media = deferredMedia(fixture);
      const prepared = prepareControllerTransition(fixture);
      // r1 (sent at 2,000) comes back at 2,260 (delay 260, offset -60), r2
      // (2,080) at 2,280 (delay 200, offset -30) and r3 (2,180) at 2,320
      // (delay 140, offset 0). The window is at 2,220.
      await vi.advanceTimersByTimeAsync(500);
      media.finish();
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(1_000);
      fixture.controller.acceptCommit({
        type: 'pro-playback-commit',
        transitionId: prepared.transitionId,
        serverTimeMs: 3_500,
        executeAtMs: 3_500 + COMMIT_LEAD_MS,
        playback: { ...prepared.target, updatedAtMs: 3_500 + COMMIT_LEAD_MS },
      });
      await vi.advanceTimersByTimeAsync(0);
      const ready = readyRequestRows().map((detail) => detail.requestId);
      expect(rows('clock-round')).toMatchObject([
        {
          reason: 'waiting',
          sampleId: ready[0],
          rttMs: 260,
          offsetMs: -60,
          bestCandidateRttMs: 140,
          bestCandidateOffsetMs: 0,
          outstandingRequestCount: 2,
          horizonMs: 180,
        },
        {
          reason: 'complete',
          sampleId: ready[2],
          responseCount: 3,
          rttMs: 140,
          offsetMs: 0,
          waitEnd: 'within-tolerance',
          waitedMs: 60,
        },
      ]);
      expect(fixture.reportReady).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ status: 'ready' }),
      );
      expect(fixture.commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ scheduleDelayMs: COMMIT_LEAD_MS }),
      );
      expect(clockRows('prepare')[0]?.sampleId).toBe(ready[2]);
    } finally {
      fixture.controller.resetPlaylistRuntime();
      fixture.unregister();
    }
  });

  it.each([
    {
      label: 'a CANCEL 50 ms after acceptance',
      cancelAtMs: 50,
      answered: false,
      first: 1,
      second: 3,
    },
    {
      label: 'a CANCEL 90 ms after acceptance',
      cancelAtMs: 90,
      answered: false,
      first: 2,
      second: 3,
    },
    {
      label: 'a CANCEL after the round decided',
      cancelAtMs: 300,
      answered: true,
      first: 2,
      second: 0,
    },
  ])(
    'spends on a cancelled PREPARE only the READY requests its round had sent ($label)',
    async ({ cancelAtMs, answered, first, second }) => {
      const socket = await openBridge(proRoomServerBridge);
      const fixture = createSnapshotPlaybackController();
      try {
        await vi.advanceTimersByTimeAsync(0);
        // Neither media settles.
        deferredMedia(fixture);
        deferredMedia(fixture);
        const a = prepareEvent(fixture, {
          transitionId: `transition_${'a'.repeat(22)}`,
          basePlaybackRevision: 1,
          revision: 2,
          positionSeconds: 0,
        });
        fixture.controller.acceptPrepare(a);
        await vi.advanceTimersByTimeAsync(0);
        if (answered) {
          await vi.advanceTimersByTimeAsync(20);
          // r1: delay 20 and offset 0.
          answerReady(socket, 0, 1_010);
          await vi.advanceTimersByTimeAsync(80);
          // r2 (sent at 1,080): delay 20 and offset 0. The round decides at
          // 1,100 and closes before its 1,180 send.
          answerReady(socket, 1, 1_090);
        }
        await vi.advanceTimersByTimeAsync(1_000 + cancelAtMs - Date.now());
        fixture.controller.acceptCancel(a.transitionId);
        const sentBeforeB = readyRequestRows().length;
        fixture.controller.acceptPrepare(
          prepareEvent(fixture, {
            transitionId: `transition_${'b'.repeat(22)}`,
            basePlaybackRevision: 1,
            revision: 2,
            positionSeconds: 0,
          }),
        );
        const sentAtB = readyRequestRows().length - sentBeforeB;
        await vi.advanceTimersByTimeAsync(400);
        const ready = readyRequestRows();
        const firstRoundId = ready[0]?.roundId;
        expect(ready.filter((detail) => detail.roundId === firstRoundId)).toHaveLength(first);
        const later = ready.filter((detail) => detail.roundId !== firstRoundId);
        expect(later).toHaveLength(second);
        expect(new Set(later.map((detail) => detail.roundId)).size).toBe(second > 0 ? 1 : 0);
        if (answered) {
          // B takes A's decision, under five seconds old, without a request.
          expect(sentAtB).toBe(0);
          expect(clockRows('prepare')).toMatchObject([
            { outcome: 'selected', sampleId: ready[1]?.requestId },
            {
              outcome: 'selected',
              sampleId: ready[1]?.requestId,
              elapsedMs: 0,
              mediaSettled: false,
            },
          ]);
        } else {
          expect(rows('clock-wait')).toMatchObject([
            { roundId: firstRoundId, sampleId: null, reason: 'aborted' },
          ]);
          expect(clockRows('prepare')).toMatchObject([{ outcome: 'aborted' }]);
        }
      } finally {
        fixture.controller.resetPlaylistRuntime();
        fixture.unregister();
      }
    },
  );
});
