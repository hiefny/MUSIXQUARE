import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import { FILE_SOFT_RESYNC_COOLDOWN_MS } from '../../player/file-play-timing.ts';
import type { QueueItemId, RoomContext } from '../../types/index.ts';
import { PRO_ROOM_MAX_ASSET_BYTES, PRO_ROOM_QUOTA_BYTES } from '../contracts.ts';
import * as serverClock from '../network-bridge.ts';
import {
  registerProPlaybackMediaEndpoint,
  resetProPlaybackAuthorityHooks,
  type ProPlaybackMediaEndpoint,
} from '../playback-authority-hooks.ts';
import { ProRoomPlaybackController } from '../playback-controller.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';

const ROOM = '000001';
const FILE = '57000000-0000-4000-8000-000000000001' as QueueItemId;
const VIDEO = '57000000-0000-4000-8000-000000000002' as QueueItemId;
const START = 1_000_000;

/** Where the file runs on this device, relative to the room's clock. */
let driftSeconds: number;
let running: boolean;
let holds: boolean;
let sampleId: number;
let clock: { offsetMs: number; rttMs: number } | null;
let nextRound: { offsetMs: number; rttMs: number } | null;
let freshRounds: number;
let roomPositionNow: () => number;
let commit: ReturnType<typeof vi.fn<ProPlaybackMediaEndpoint['commit']>>;
let prepare: ReturnType<typeof vi.fn<ProPlaybackMediaEndpoint['prepare']>>;
let unregister: () => void;

function snapshotOf(state: 'playing' | 'paused', queueItemId: QueueItemId, positionSeconds = 20) {
  const videoId = queueItemId === VIDEO ? 'dQw4w9WgXcQ' : null;
  return proSnapshot({
    roomCode: ROOM,
    status: 'active',
    runtime: 'awake',
    revision: 2,
    playlistRevision: 1,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [
      {
        queueItemId: FILE,
        name: 'first.flac',
        source: {
          kind: 'pro-r2',
          assetId: 'asset_00000000001',
          version: 1,
          byteLength: 4,
          mime: 'audio/flac',
        },
      },
      { queueItemId: VIDEO, name: 'video', source: { kind: 'youtube', videoId: 'dQw4w9WgXcQ' } },
    ],
    currentQueueItemId: queueItemId,
    playback: {
      coordinatorEpoch: 1,
      revision: 1,
      state,
      queueItemId,
      positionSeconds,
      updatedAtMs: START,
      youtubeVideoId: videoId,
      youtubeSubIndex: videoId ? 0 : null,
    },
    presence: { coordinatorEpoch: 1, revision: 1, participants: [] },
    quota: {
      limitBytes: PRO_ROOM_QUOTA_BYTES,
      perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
      usedBytes: 4,
      reservedBytes: 0,
    },
    viewer: null,
    administrators: [],
  });
}

async function openRoom(current = snapshotOf('playing', FILE)) {
  setState('room.context', {
    kind: 'pro',
    roomId: ROOM,
    role: 'member',
    coordinatorId: null,
    epoch: current.presence.coordinatorEpoch,
    snapshotRevision: current.revision,
    capabilities: [],
  });
  roomPositionNow = () =>
    current.playback.positionSeconds + (Date.now() - current.playback.updatedAtMs) / 1_000;
  const controller = new ProRoomPlaybackController({
    isActive: () => true,
    getCanonicalSnapshot: () => current,
    getPlaylistSnapshot: () => current,
    capturePlaylistLease: () => ({ generation: 1, roomCode: ROOM }),
    isPlaylistLeaseCurrent: () => true,
    getRoomAbortSignal: () => undefined,
    subscribePlaylistProjection: () => () => undefined,
    runHeartbeat: async () => undefined,
    reportPlaybackTransitionReady: vi.fn(),
    executePlaybackCommand: vi.fn(),
    recoverTerminalSession: vi.fn().mockResolvedValue(undefined),
    holdsCheckpointReapply: () => holds,
  });
  await controller.restorePersistedPlayback(current);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(commit).toHaveBeenCalledTimes(1);
  commit.mockClear();
  freshRounds = 0;
  return {
    heartbeat: () => controller.restorePersistedPlayback(current),
    follow: async (next: typeof current) => {
      current = next;
      setState('room.context', {
        ...getState('room.context'),
        epoch: next.presence.coordinatorEpoch,
        snapshotRevision: next.revision,
      } as RoomContext);
      await controller.restorePersistedPlayback(next);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  resetState();
  resetProPlaybackAuthorityHooks();
  driftSeconds = 0;
  running = true;
  holds = false;
  sampleId = 0;
  freshRounds = 0;
  clock = { offsetMs: 0, rttMs: 20 };
  nextRound = { offsetMs: 0, rttMs: 20 };
  const sample = (value: typeof clock) =>
    value && {
      generation: 1,
      sampleId,
      ...value,
      sampledAtMs: performance.now(),
      roundId: null,
      source: 'ready' as const,
    };
  vi.spyOn(serverClock, 'isProRoomServerClockCalibrated').mockImplementation(() => clock !== null);
  vi.spyOn(serverClock, 'getProRoomServerNow').mockImplementation(
    () => Date.now() + (clock?.offsetMs ?? 0),
  );
  vi.spyOn(serverClock, 'captureProRoomServerClockSnapshot').mockImplementation(() =>
    sample(clock),
  );
  vi.spyOn(serverClock, 'isProRoomClockSnapshotCurrent').mockReturnValue(true);
  vi.spyOn(serverClock, 'acquireProRoomServerClock').mockImplementation(async (options) => {
    if (!options.fresh) return sample(clock);
    freshRounds += 1;
    if (!nextRound) return null;
    sampleId += 1;
    clock = nextRound;
    return sample(clock);
  });
  commit = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => {
    driftSeconds = 0;
    return { status: 'applied', authority: request.authority };
  });
  prepare = vi.fn<ProPlaybackMediaEndpoint['prepare']>(async (request) => ({
    status: 'ready',
    authority: request.authority,
    queueItemId: request.queueItemId,
    mediaKind: request.queueItemId === VIDEO ? 'youtube' : 'file',
    durationSeconds: 180,
    youtubeSubIndex: request.queueItemId === VIDEO ? 0 : null,
    youtubeVideoId: request.queueItemId === VIDEO ? 'dQw4w9WgXcQ' : null,
  }));
  unregister = registerProPlaybackMediaEndpoint({
    prepare,
    commit,
    readRunningPosition: () =>
      running ? { positionSeconds: roomPositionNow() + driftSeconds, durationSeconds: 180 } : null,
  });
});

afterEach(() => {
  unregister();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetState();
});

describe('a file that runs away from the room on one device', { concurrent: false }, () => {
  it.each([
    ['behind', -0.3],
    ['ahead', 0.3],
  ])('starts again at the room position when it runs %s', async (_label, drift) => {
    const { heartbeat } = await openRoom();
    driftSeconds = drift;
    await heartbeat();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit.mock.calls[0]![0]).toMatchObject({
      queueItemId: FILE,
      state: 'playing',
      committedPlaybackRevision: 1,
      scheduleDelayMs: 0,
    });
    expect(commit.mock.calls[0]![0].positionSeconds).toBeCloseTo(80, 3);

    await heartbeat();
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('asks for no clock round and starts nothing while the file runs with the room', async () => {
    const { heartbeat } = await openRoom();
    driftSeconds = -0.04;
    await heartbeat();
    expect(freshRounds).toBe(0);
    expect(commit).not.toHaveBeenCalled();
  });

  it('leaves a drift alone that the clock cannot tell from its own error', async () => {
    const { heartbeat } = await openRoom();
    clock = { offsetMs: 0, rttMs: 400 };
    driftSeconds = -0.3;
    await heartbeat();
    expect(commit).not.toHaveBeenCalled();
  });

  it('starts nothing when a new clock round does not confirm the drift', async () => {
    const { heartbeat } = await openRoom();
    clock = { offsetMs: 300, rttMs: 20 };
    await heartbeat();
    expect(freshRounds).toBe(1);
    expect(commit).not.toHaveBeenCalled();

    driftSeconds = -0.3;
    nextRound = null;
    await heartbeat();
    expect(freshRounds).toBe(2);
    expect(commit).not.toHaveBeenCalled();
  });

  it('waits for the cooldown before it starts the file again', async () => {
    const { heartbeat } = await openRoom();
    driftSeconds = -0.3;
    await heartbeat();
    driftSeconds = -0.3;
    vi.advanceTimersByTime(FILE_SOFT_RESYNC_COOLDOWN_MS - 1);
    await heartbeat();
    expect(commit).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await heartbeat();
    expect(commit).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the file does not run freely here', () => void (running = false)],
    ['this device starts its own share', () => void (holds = true)],
  ])('leaves the device alone while %s', async (_label, arrange) => {
    const { heartbeat } = await openRoom();
    driftSeconds = -5;
    arrange();
    await heartbeat();
    expect(commit).not.toHaveBeenCalled();
  });

  it.each([
    ['a paused file', () => snapshotOf('paused', FILE)],
    ['a video', () => snapshotOf('playing', VIDEO)],
    ['a file at its end', () => snapshotOf('playing', FILE, 119.95)],
  ])('never starts %s again', async (_label, current) => {
    const { heartbeat } = await openRoom(current());
    driftSeconds = -5;
    await heartbeat();
    expect(freshRounds).toBe(0);
    expect(commit).not.toHaveBeenCalled();
  });
});

describe('a checkpoint that a new room epoch only numbered again', { concurrent: false }, () => {
  const rotated = (
    current: ReturnType<typeof snapshotOf>,
    playback: Partial<ReturnType<typeof snapshotOf>['playback']> = {},
  ) => ({
    ...current,
    revision: 3,
    playback: { ...current.playback, coordinatorEpoch: 2, revision: 2, ...playback },
    presence: { ...current.presence, coordinatorEpoch: 2, revision: 2 },
  });

  it.each([
    ['a running file', 'playing', FILE],
    ['a paused file', 'paused', FILE],
    ['a running video', 'playing', VIDEO],
  ] as const)('offers %s its own media and prepares nothing', async (_label, state, item) => {
    const current = snapshotOf(state, item);
    const { follow } = await openRoom(current);
    prepare.mockClear();
    await follow(rotated(current));
    expect(prepare).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledOnce();
    expect(commit.mock.calls[0]![0]).toMatchObject({
      queueItemId: item,
      state,
      committedPlaybackRevision: 2,
      scheduleDelayMs: 0,
      keepsResidentMedia: true,
    });
  });

  it.each([
    ['another position', { positionSeconds: 60 }],
    ['another item', { queueItemId: VIDEO, youtubeVideoId: 'dQw4w9WgXcQ', youtubeSubIndex: 0 }],
    ['another start time', { updatedAtMs: START + 5_000 }],
    ['another state', { state: 'paused' as const }],
  ])('prepares a new epoch with %s as before', async (_label, change) => {
    const current = snapshotOf('playing', FILE);
    const { follow } = await openRoom(current);
    prepare.mockClear();
    await follow(rotated(current, change));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(prepare).toHaveBeenCalled();
    expect(commit.mock.calls.every(([request]) => !request.keepsResidentMedia)).toBe(true);
  });
});
