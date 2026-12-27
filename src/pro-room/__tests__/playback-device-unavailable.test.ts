/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import type { QueueItemId, RoomContext } from '../../types/index.ts';
import type { ProRoomPlaybackCheckpoint, ProRoomSnapshot } from '../contracts.ts';
import {
  registerProPlaybackMediaEndpoint,
  resetProPlaybackAuthorityHooks,
  type ProPlaybackMediaEndpoint,
  type ProPlaybackPrepareRequest,
  type ProPlaybackPrepareResult,
} from '../playback-authority-hooks.ts';
import { ProRoomPlaybackController } from '../playback-controller.ts';
import { ProRoomApiError } from '../api-error.ts';
import { t } from '../../i18n/index.ts';
import * as serverClock from '../network-bridge.ts';
import { installProClockSnapshotMocks } from './__helpers__/pro-clock-fixture.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';
// The Worker's barrier, from the copy pro-room-playback-timing.test.ts pins.
import { PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS as BARRIER_MS } from './__helpers__/pro-room-playback-timing-copy.ts';

vi.mock('../network-bridge.ts', () => ({
  getProRoomServerNow: () => Date.now(),
  isProRoomServerClockCalibrated: () => true,
  proRoomServerBridge: { waitForFreshClockCalibration: vi.fn().mockResolvedValue(true) },
  captureProRoomServerClockSnapshot: vi.fn(),
  acquireProRoomServerClock: vi.fn(),
  getProRoomServerClockDiagnostics: () => ({ connected: true }),
  isProRoomClockSnapshotCurrent: vi.fn(),
}));

const ROOM = '000001';
const EPOCH = 7;
const FAILED_ITEM = '40000000-0000-4000-8000-000000000001' as QueueItemId;
const HEALTHY_ITEM = '40000000-0000-4000-8000-000000000002' as QueueItemId;
const EARLIER_ITEM = '40000000-0000-4000-8000-000000000003' as QueueItemId;
const TRANSITION = `transition_${'a'.repeat(22)}`;
const FILE_REPORT = {
  type: 'unavailable',
  baseRevision: 12,
  queueItemId: FAILED_ITEM,
  mediaKind: 'file',
  observedPositionSeconds: 0,
  durationSeconds: null,
};

function playback(queueItemId = FAILED_ITEM, revision = 12): ProRoomPlaybackCheckpoint {
  return {
    coordinatorEpoch: EPOCH,
    revision,
    state: 'playing',
    queueItemId,
    positionSeconds: 24,
    updatedAtMs: Date.now(),
    youtubeVideoId: null,
    youtubeSubIndex: null,
  };
}

function snapshot(checkpoint = playback()): ProRoomSnapshot {
  return proSnapshot({
    roomCode: ROOM,
    status: 'active',
    runtime: 'awake',
    revision: checkpoint.revision,
    playlistRevision: 1,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [FAILED_ITEM, HEALTHY_ITEM].map((queueItemId, index) => ({
      queueItemId,
      name: `track-${index}.flac`,
      source: {
        kind: 'pro-r2',
        assetId: `asset_${String(index).repeat(22)}`,
        version: 1,
        byteLength: 4096,
        mime: 'audio/flac',
      },
    })),
    currentQueueItemId: checkpoint.queueItemId,
    playback: checkpoint,
    presence: {
      coordinatorEpoch: EPOCH,
      revision: 1,
      participants: [],
    },
    quota: { limitBytes: 10_000, perAssetLimitBytes: 5_000, usedBytes: 8192, reservedBytes: 0 },
    viewer: null,
    administrators: [],
  });
}

function ready(request: Readonly<ProPlaybackPrepareRequest>): ProPlaybackPrepareResult {
  return {
    status: 'ready',
    authority: request.authority,
    queueItemId: request.queueItemId,
    mediaKind: 'file',
    durationSeconds: 180,
    youtubeVideoId: null,
    youtubeSubIndex: null,
  };
}

const controllers: ProRoomPlaybackController[] = [];

function setupController(endpoint: ProPlaybackMediaEndpoint) {
  let canonical = snapshot();
  const checkpointApplied = vi.fn();
  bus.on('sync:diagnostic-pro-checkpoint', checkpointApplied);
  const ports = {
    isActive: () => true,
    getCanonicalSnapshot: () => canonical,
    getPlaylistSnapshot: () => canonical,
    capturePlaylistLease: () => ({ generation: 1, roomCode: ROOM }),
    isPlaylistLeaseCurrent: () => true,
    getRoomAbortSignal: () => undefined,
    subscribePlaylistProjection: () => () => undefined,
    runHeartbeat: vi.fn().mockResolvedValue(undefined),
    reportPlaybackTransitionReady: vi.fn().mockResolvedValue('waiting'),
    // Another device still plays the track, so the room goes on.
    executePlaybackCommand: vi.fn(async () => ({
      schemaVersion: 1 as const,
      roomCode: ROOM,
      status: 'unchanged' as const,
      transition: null,
      playback: canonical.playback,
      serverTimeMs: Date.now(),
    })),
    recoverTerminalSession: vi.fn().mockResolvedValue(undefined),
    getQueueOrder: () => [EARLIER_ITEM, FAILED_ITEM, HEALTHY_ITEM],
  };
  registerProPlaybackMediaEndpoint(endpoint);
  const controller = new ProRoomPlaybackController(ports);
  controllers.push(controller);
  return {
    controller,
    ports,
    sentCommands: () =>
      (ports.executePlaybackCommand.mock.calls as unknown as Array<[{ command: unknown }]>).map(
        ([request]) => request.command,
      ),
    checkpointApplied,
    setCanonical(checkpoint: ProRoomPlaybackCheckpoint) {
      canonical = snapshot(checkpoint);
      return canonical;
    },
    prepare(checkpoint = canonical.playback) {
      controller.acceptPrepare({
        type: 'pro-playback-prepare',
        transitionId: TRANSITION,
        serverTimeMs: Date.now(),
        deadlineAtMs: Date.now() + BARRIER_MS,
        basePlaybackRevision: checkpoint.revision - 1,
        target: checkpoint,
      });
    },
    commit(transitionId: string | null = TRANSITION, checkpoint = canonical.playback) {
      controller.acceptCommit({
        type: 'pro-playback-commit',
        transitionId,
        serverTimeMs: Date.now(),
        executeAtMs: Date.now(),
        playback: checkpoint,
      });
    },
  };
}

describe('PRO device-unavailable playback checkpoints', () => {
  beforeEach(() => {
    installProClockSnapshotMocks(serverClock);
    resetState();
    bus.clear();
    clearAllManagedTimers();
    resetProPlaybackAuthorityHooks();
    setState('room.context', {
      kind: 'pro',
      roomId: ROOM,
      role: 'member',
      coordinatorId: null,
      epoch: EPOCH,
      snapshotRevision: 12,
      capabilities: [],
    });
    setState(
      'playlist.items',
      [FAILED_ITEM, HEALTHY_ITEM].map((queueItemId) => ({
        queueItemId,
        type: 'file',
        name: 'track.flac',
        videoId: null,
        playlistId: null,
      })),
    );
  });

  afterEach(() => {
    for (const controller of controllers.splice(0)) controller.stopLifecycle();
    registerProPlaybackMediaEndpoint(null);
    resetProPlaybackAuthorityHooks();
    clearAllManagedTimers();
    vi.restoreAllMocks();
  });

  it.each([
    { label: 'ordinary member', capabilities: [] as RoomContext['capabilities'] },
    {
      label: 'playback controller',
      capabilities: ['playback.control'] as RoomContext['capabilities'],
    },
  ])(
    'reports terminal preparation without catch-up, and tells the room once it plays, for $label',
    async ({ capabilities }) => {
      setState('room.context', { ...getState('room.context'), capabilities });
      const prepare = vi.fn<ProPlaybackMediaEndpoint['prepare']>(async (request) => ({
        status: 'failed',
        authority: request.authority,
        queueItemId: request.queueItemId,
        reason: 'device-unavailable',
      }));
      const commit = vi.fn<ProPlaybackMediaEndpoint['commit']>();
      const invalidateCommitted = vi.fn();
      const harness = setupController({ prepare, commit, invalidateCommitted });

      harness.prepare();
      await vi.waitFor(() =>
        expect(harness.ports.reportPlaybackTransitionReady).toHaveBeenCalled(),
      );
      expect(harness.ports.reportPlaybackTransitionReady).toHaveBeenCalledWith({
        code: ROOM,
        transitionId: TRANSITION,
        basePlaybackRevision: 11,
        status: 'failed',
      });
      expect(invalidateCommitted).not.toHaveBeenCalled();
      expect(harness.ports.executePlaybackCommand).not.toHaveBeenCalled();

      harness.commit();
      await vi.waitFor(() => expect(invalidateCommitted).toHaveBeenCalledTimes(1));
      expect(prepare).toHaveBeenCalledTimes(1);
      expect(commit).not.toHaveBeenCalled();
      expect(harness.checkpointApplied).not.toHaveBeenCalled();
      expect(harness.sentCommands()).toEqual([FILE_REPORT]);
    },
  );

  it('keeps repeated failed snapshots unapplied and recovers on a healthy next occurrence', async () => {
    const prepare = vi.fn<ProPlaybackMediaEndpoint['prepare']>(async (request) =>
      request.queueItemId === FAILED_ITEM
        ? {
            status: 'failed',
            authority: request.authority,
            queueItemId: request.queueItemId,
            reason: 'device-unavailable',
          }
        : ready(request),
    );
    const commit = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => ({
      status: 'applied',
      authority: request.authority,
    }));
    const harness = setupController({ prepare, commit, invalidateCommitted: vi.fn() });

    for (let heartbeat = 0; heartbeat < 4; heartbeat += 1) {
      await expect(harness.controller.requestReconciliation()).resolves.toBe(false);
    }
    expect(commit).not.toHaveBeenCalled();
    expect(harness.checkpointApplied).not.toHaveBeenCalled();

    harness.setCanonical(playback(HEALTHY_ITEM, 13));
    await expect(harness.controller.requestReconciliation()).resolves.toBe(true);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({ queueItemId: HEALTHY_ITEM }));
    expect(harness.checkpointApplied).toHaveBeenCalledTimes(1);
    expect(harness.checkpointApplied).toHaveBeenCalledWith(
      expect.objectContaining({ trackKey: HEALTHY_ITEM, revision: 13 }),
    );
    // One report for each start that failed, and none for the healthy track.
    expect(harness.sentCommands()).toEqual(Array.from({ length: 4 }, () => FILE_REPORT));
  });

  it('does not try preparation after a direct commit reports device unavailability', async () => {
    const prepare = vi.fn<ProPlaybackMediaEndpoint['prepare']>();
    const commit = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => ({
      status: 'failed',
      authority: request.authority,
      reason: 'device-unavailable',
    }));
    const invalidateCommitted = vi.fn();
    const harness = setupController({ prepare, commit, invalidateCommitted });

    harness.commit(null);
    await vi.waitFor(() => expect(invalidateCommitted).toHaveBeenCalledTimes(1));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(prepare).not.toHaveBeenCalled();
    expect(harness.checkpointApplied).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(harness.sentCommands()).toEqual([FILE_REPORT]));
  });

  describe('a video that the player refuses here', () => {
    const VIDEO = 'dQw4w9WgXcQ';
    const video = (state: 'playing' | 'paused' = 'playing', revision = 12) => ({
      ...playback(FAILED_ITEM, revision),
      state,
      youtubeVideoId: VIDEO,
      youtubeSubIndex: 0,
    });
    const VIDEO_REPORT = {
      ...FILE_REPORT,
      mediaKind: 'youtube',
      youtubeVideoId: VIDEO,
      youtubeSubIndex: 0,
    };

    /** The endpoint loads the video, and its player reports error 150. */
    function refusingEndpoint(
      controller: () => ProRoomPlaybackController,
      youtubeSubIndex: number,
    ) {
      const prepare = vi.fn<ProPlaybackMediaEndpoint['prepare']>(async (request) => {
        const reported = controller().enqueueIntent({
          kind: 'unavailable',
          roomId: ROOM,
          roomEpoch: EPOCH,
          queueItemId: FAILED_ITEM,
          positionSeconds: 0,
          observedPlaybackRevision: 11,
          observedPositionSeconds: 0,
          durationSeconds: null,
          mediaKind: 'youtube',
          youtubeVideoId: VIDEO,
          youtubeSubIndex,
        });
        reported.catch(() => undefined);
        return {
          status: 'failed',
          authority: request.authority,
          queueItemId: request.queueItemId,
          reason: 'timeout',
        };
      });
      return { prepare, commit: vi.fn(), invalidateCommitted: vi.fn() };
    }

    function setup(youtubeSubIndex = 0) {
      setState('room.context', {
        ...getState('room.context'),
        capabilities: ['playback.control'],
      });
      const harness: ReturnType<typeof setupController> = setupController(
        refusingEndpoint(() => harness.controller, youtubeSubIndex),
      );
      return harness;
    }

    /** The room passes over the video and prepares this target. */
    function goOnTo(
      harness: ReturnType<typeof setupController>,
      target: ProRoomPlaybackCheckpoint,
    ): void {
      harness.ports.executePlaybackCommand.mockImplementation((async () => ({
        schemaVersion: 1,
        roomCode: ROOM,
        status: 'preparing',
        transition: {
          type: 'pro-playback-prepare',
          transitionId: TRANSITION,
          serverTimeMs: Date.now(),
          deadlineAtMs: Date.now() + BARRIER_MS,
          basePlaybackRevision: 12,
          target,
        },
        playback: video(),
        serverTimeMs: Date.now(),
      })) as never);
    }

    it('is reported for the COMMIT that plays it, not for the track before it', async () => {
      const harness = setup();
      harness.setCanonical(playback(HEALTHY_ITEM, 11));
      harness.prepare(video());
      await vi.waitFor(() =>
        expect(harness.ports.reportPlaybackTransitionReady).toHaveBeenCalled(),
      );
      expect(harness.sentCommands()).toEqual([]);

      harness.commit(TRANSITION, video());
      await vi.waitFor(() => expect(harness.sentCommands()).toContainEqual(VIDEO_REPORT));
    });

    it('says that the room goes on only when it does', async () => {
      const toasts: string[] = [];
      bus.on('ui:show-toast', (message) => toasts.push(message));
      const harness = setup();
      harness.setCanonical(video());
      await harness.controller.requestReconciliation();
      await vi.waitFor(() => expect(harness.sentCommands()).toContainEqual(VIDEO_REPORT));
      expect(toasts).toEqual([]);

      goOnTo(harness, playback(HEALTHY_ITEM, 13));
      await harness.controller.requestReconciliation();
      await vi.waitFor(() => expect(toasts).toEqual([t('youtube.video_unavailable')]));
    });

    it.each([
      ['the next row', playback(HEALTHY_ITEM, 13), true],
      ['the row before it', playback(EARLIER_ITEM, 13), false],
      ['the next video of its row', { ...video('playing', 13), youtubeSubIndex: 2 }, true],
      ['the video before it', { ...video('playing', 13), youtubeSubIndex: 0 }, false],
    ])(
      'names the next track only when the room goes on to it, here %s',
      async (_place, target, next) => {
        const toasts: string[] = [];
        bus.on('ui:show-toast', (message) => toasts.push(message));
        const harness = setup(1);
        harness.setCanonical({ ...video(), youtubeSubIndex: 1 });
        goOnTo(harness, target);
        await harness.controller.requestReconciliation();
        await vi.waitFor(() =>
          expect(toasts).toEqual([
            t(next ? 'youtube.video_unavailable' : 'youtube.video_unplayable'),
          ]),
        );
      },
    );

    it('is not reported while the room is paused, and is once it plays', async () => {
      const harness = setup();
      harness.setCanonical(video('paused'));
      await harness.controller.requestReconciliation();
      expect(harness.sentCommands()).toEqual([]);

      harness.setCanonical(video('playing', 13));
      await harness.controller.requestReconciliation();
      await vi.waitFor(() =>
        expect(harness.sentCommands()).toContainEqual({ ...VIDEO_REPORT, baseRevision: 13 }),
      );
    });

    it('does not try again at once when the room refuses the report', async () => {
      const harness = setup();
      harness.setCanonical(video());
      harness.ports.executePlaybackCommand.mockRejectedValue(
        new ProRoomApiError('PLAYBACK_OBSERVATION_STALE', 409),
      );
      await harness.controller.requestReconciliation();
      await vi.waitFor(() => expect(harness.sentCommands()).toContainEqual(VIDEO_REPORT));
      await new Promise((resolve) => setTimeout(resolve, 0));
      // Only the reconciliation's own heartbeat.
      expect(harness.ports.runHeartbeat).toHaveBeenCalledOnce();
    });
  });

  it.each(['decode-failed', 'unknown'] as const)(
    'retains exact-checkpoint recovery for a retryable %s preparation failure',
    async (reason) => {
      const prepare = vi.fn<ProPlaybackMediaEndpoint['prepare']>(async (request) => ready(request));
      prepare.mockImplementationOnce(async (request) => ({
        status: 'failed',
        authority: request.authority,
        queueItemId: request.queueItemId,
        reason,
      }));
      const commit = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => ({
        status: 'applied',
        authority: request.authority,
      }));
      const harness = setupController({ prepare, commit, invalidateCommitted: vi.fn() });

      harness.prepare();
      await vi.waitFor(() =>
        expect(harness.ports.reportPlaybackTransitionReady).toHaveBeenCalled(),
      );
      harness.commit();
      await vi.waitFor(() => expect(harness.checkpointApplied).toHaveBeenCalledTimes(1));
      expect(prepare).toHaveBeenCalledTimes(2);
      expect(prepare.mock.calls[1]?.[0].authority.transitionId).toBe('snapshot_12');
      expect(commit).toHaveBeenCalledTimes(1);
      expect(harness.ports.executePlaybackCommand).not.toHaveBeenCalled();
    },
  );
});
