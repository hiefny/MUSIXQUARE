import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import type { QueueItemId } from '../../types/index.ts';
import {
  cancelParticipantLocalProPlaybackPreparation,
  cancelProPlaybackPreparation,
  commitProPlaybackAuthority,
  createProPlaybackAuthorityToken,
  hasCancelledProPlaybackCheckpointRecovery,
  isProPlaybackTrackSelectionPending,
  prepareCurrentProPlaybackRendezvousAuthority,
  prepareProPlaybackAuthority,
  reconcileCurrentProPlaybackAuthority,
  recordProPlaybackCheckpointReplacedByShare,
  recoverCancelledProPlaybackCheckpoint,
  rendezvousCurrentProPlaybackAuthority,
  refreshProPlaybackUiControlTimeout,
  registerProPlaybackCommandHandler,
  registerProPlaybackMediaEndpoint,
  resetProPlaybackAuthorityHooks,
  routeProPlaybackCommand,
  type ProPlaybackPrepareRequest,
  type ProPlaybackCommitResult,
  type ProPlaybackPrepareResult,
  type ProPlaybackCommitRequest,
  type ProPlaybackMediaEndpoint,
} from '../playback-authority-hooks.ts';
// The Worker's COMMIT lead, from the copy pro-room-playback-timing.test.ts pins.
import { PRO_ROOM_PLAYBACK_COMMIT_LEAD_MS as COMMIT_LEAD_MS } from './__helpers__/pro-room-playback-timing-copy.ts';

const Q1 = '10000000-0000-4000-8000-000000000001' as QueueItemId;

function authority(revision: number, transitionId: string | null = `transition-${revision}`) {
  return createProPlaybackAuthorityToken({
    roomId: '000001',
    roomEpoch: 7,
    basePlaybackRevision: revision,
    transitionId,
  });
}

function ready(token = authority(1)): ProPlaybackPrepareResult {
  return {
    status: 'ready',
    authority: token,
    queueItemId: Q1,
    mediaKind: 'file',
    durationSeconds: 10,
    youtubeSubIndex: null,
    youtubeVideoId: null,
  };
}

beforeEach(() => {
  setState('room.context', {
    kind: 'pro',
    roomId: '000001',
    role: 'member',
    coordinatorId: null,
    epoch: 7,
    snapshotRevision: 1,
    capabilities: ['playback.control'],
  });
});

describe('exact checkpoint recovery after a newer preparation is cancelled', () => {
  const timing = () => ({ positionSeconds: 42, scheduleDelayMs: 0 });

  async function cancelledPreparation() {
    const prepare = vi.fn<ProPlaybackMediaEndpoint['prepare']>(async (request) =>
      ready(request.authority),
    );
    const commit = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => ({
      status: 'applied',
      authority: request.authority,
    }));
    const cancel = vi.fn();
    registerProPlaybackMediaEndpoint({ prepare, commit, cancel });
    const pending = authority(10, 'pending-11');
    await prepareProPlaybackAuthority({ authority: pending, queueItemId: Q1, positionSeconds: 0 });
    expect(cancelProPlaybackPreparation(pending)).toBe(true);
    const request: ProPlaybackCommitRequest = {
      authority: authority(9, 'snapshot-10'),
      committedPlaybackRevision: 10,
      queueItemId: Q1,
      state: 'playing',
      positionSeconds: 30,
      scheduleDelayMs: 0,
      timingMode: 'scheduled-control',
      isCurrent: () => true,
    };
    return { prepare, commit, cancel, request };
  }

  it('recovers only through the explicit seam and deduplicates its applied authority', async () => {
    const h = await cancelledPreparation();
    await expect(
      prepareProPlaybackAuthority({
        authority: h.request.authority,
        queueItemId: Q1,
        positionSeconds: 30,
      }),
    ).resolves.toMatchObject({ status: 'superseded', reason: 'stale-authority' });
    await expect(commitProPlaybackAuthority(h.request)).resolves.toMatchObject({
      status: 'superseded',
      reason: 'stale-authority',
    });
    await expect(recoverCancelledProPlaybackCheckpoint(h.request, timing)).resolves.toMatchObject({
      status: 'applied',
    });
    await expect(recoverCancelledProPlaybackCheckpoint(h.request, timing)).resolves.toMatchObject({
      status: 'applied',
    });
    expect(h.prepare).toHaveBeenCalledTimes(2);
    expect(h.commit).toHaveBeenCalledTimes(1);
    expect(h.commit).toHaveBeenCalledWith(expect.objectContaining({ positionSeconds: 42 }));
    await expect(
      prepareProPlaybackAuthority({
        authority: authority(9, 'generic-old-replay'),
        queueItemId: Q1,
        positionSeconds: 0,
      }),
    ).resolves.toMatchObject({ status: 'superseded', reason: 'stale-authority' });
  });

  it('rejects wrong revision, room, epoch, transition and non-current owner without endpoint work', async () => {
    const h = await cancelledPreparation();
    const invalid: ProPlaybackCommitRequest[] = [
      { ...h.request, committedPlaybackRevision: 11 },
      { ...h.request, authority: authority(8), committedPlaybackRevision: 9 },
      { ...h.request, authority: authority(9, null) },
      {
        ...h.request,
        authority: createProPlaybackAuthorityToken({
          roomId: '000002',
          roomEpoch: 7,
          basePlaybackRevision: 9,
          transitionId: 'snapshot',
        }),
      },
      {
        ...h.request,
        authority: createProPlaybackAuthorityToken({
          roomId: '000001',
          roomEpoch: 8,
          basePlaybackRevision: 9,
          transitionId: 'snapshot',
        }),
      },
      { ...h.request, isCurrent: () => false },
      { ...h.request, isCurrent: undefined },
    ];
    for (const request of invalid) {
      await expect(recoverCancelledProPlaybackCheckpoint(request, timing)).resolves.toMatchObject({
        status: 'superseded',
      });
    }
    expect(h.prepare).toHaveBeenCalledTimes(1);
    expect(h.commit).not.toHaveBeenCalled();
  });

  it('reprepares an applied checkpoint after another cancelled preparation displaced its media', async () => {
    const h = await cancelledPreparation();
    await expect(recoverCancelledProPlaybackCheckpoint(h.request, timing)).resolves.toMatchObject({
      status: 'applied',
    });
    const next = authority(10, 'second-pending-11');
    await prepareProPlaybackAuthority({ authority: next, queueItemId: Q1, positionSeconds: 0 });
    expect(cancelProPlaybackPreparation(next)).toBe(true);
    await expect(recoverCancelledProPlaybackCheckpoint(h.request, timing)).resolves.toMatchObject({
      status: 'applied',
    });
    expect(h.prepare).toHaveBeenCalledTimes(4);
    expect(h.commit).toHaveBeenCalledTimes(2);
    await expect(recoverCancelledProPlaybackCheckpoint(h.request, timing)).resolves.toMatchObject({
      status: 'applied',
    });
    expect(h.prepare).toHaveBeenCalledTimes(4);
    expect(h.commit).toHaveBeenCalledTimes(2);
  });

  it.each(['prepare', 'commit'] as const)(
    'a newer PREPARE supersedes recovery awaiting %s without cancelling its successor',
    async (phase) => {
      const h = await cancelledPreparation();
      let finish!: () => void;
      const wait = new Promise<void>((resolve) => {
        finish = resolve;
      });
      let recoveryIsCurrent: (() => boolean) | undefined;
      if (phase === 'prepare') {
        h.prepare.mockImplementationOnce(async (request) => {
          recoveryIsCurrent = request.isCurrent;
          await wait;
          return ready(request.authority);
        });
      } else {
        h.commit.mockImplementationOnce(async (request) => {
          recoveryIsCurrent = request.isCurrent;
          await wait;
          return { status: 'applied', authority: request.authority };
        });
      }
      const recovery = recoverCancelledProPlaybackCheckpoint(h.request, timing);
      await vi.waitFor(() => expect(recoveryIsCurrent).toBeDefined());
      const next = authority(11, 'newer-12');
      await expect(
        prepareProPlaybackAuthority({ authority: next, queueItemId: Q1, positionSeconds: 0 }),
      ).resolves.toMatchObject({ status: 'ready' });
      expect(recoveryIsCurrent?.()).toBe(false);
      finish();
      await expect(recovery).resolves.toMatchObject({ status: 'superseded' });
      await expect(
        commitProPlaybackAuthority({
          ...h.request,
          authority: next,
          committedPlaybackRevision: 12,
        }),
      ).resolves.toMatchObject({ status: 'applied' });
      expect(h.cancel).not.toHaveBeenCalledWith(next);
    },
  );

  it.each(['owner', 'reset'] as const)(
    'revoking the %s during recovery blocks commit and stale allowance reuse',
    async (fence) => {
      const h = await cancelledPreparation();
      let current = true;
      let finish!: () => void;
      const wait = new Promise<void>((resolve) => {
        finish = resolve;
      });
      h.prepare.mockImplementationOnce(async (request) => {
        await wait;
        return ready(request.authority);
      });
      const request = { ...h.request, isCurrent: () => current };
      const recovery = recoverCancelledProPlaybackCheckpoint(request, timing);
      expect(h.prepare).toHaveBeenCalledTimes(2);
      if (fence === 'owner') current = false;
      else resetProPlaybackAuthorityHooks();
      finish();
      await expect(recovery).resolves.toMatchObject({ status: 'superseded' });
      expect(h.commit).not.toHaveBeenCalled();
      await expect(recoverCancelledProPlaybackCheckpoint(request, timing)).resolves.toMatchObject({
        status: 'superseded',
      });
      expect(h.prepare).toHaveBeenCalledTimes(2);
    },
  );
});

afterEach(() => {
  registerProPlaybackCommandHandler(null);
  registerProPlaybackMediaEndpoint(null);
  resetProPlaybackAuthorityHooks();
  clearAllManagedTimers();
  setState('room.context', {
    kind: 'standard',
    roomId: null,
    role: 'idle',
    coordinatorId: null,
    epoch: 0,
    snapshotRevision: 0,
    capabilities: [],
  });
});

describe('coordinator-free PRO playback authority seam', () => {
  it('drops position and play controls that race a track selection request, and queues the others', async () => {
    let resolveSelection!: () => void;
    const selection = new Promise<void>((resolve) => {
      resolveSelection = resolve;
    });
    const handler = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(() => selection)
      .mockResolvedValue(undefined);
    registerProPlaybackCommandHandler(handler);

    expect(
      routeProPlaybackCommand({
        kind: 'select',
        queueItemId: Q1,
        positionSeconds: 0,
        youtubeSubIndex: 0,
        youtubeVideoId: 'dQw4w9WgXcQ',
      }),
    ).toBe(true);
    expect(isProPlaybackTrackSelectionPending()).toBe(true);

    expect(
      routeProPlaybackCommand(
        { kind: 'seek', queueItemId: Q1, positionSeconds: 42 },
        { wasPlaying: true },
      ),
    ).toBe(true);
    routeProPlaybackCommand({ kind: 'play', queueItemId: Q1, positionSeconds: 0 });
    expect(handler).toHaveBeenCalledTimes(1);
    for (const kind of ['pause', 'stop', 'next', 'previous'] as const) {
      routeProPlaybackCommand({ kind, queueItemId: Q1, positionSeconds: 0 });
      expect(handler).toHaveBeenLastCalledWith(expect.objectContaining({ kind }));
    }
    expect(handler).toHaveBeenCalledTimes(5);

    resolveSelection();
    await vi.waitFor(() => expect(isProPlaybackTrackSelectionPending()).toBe(false));

    routeProPlaybackCommand(
      { kind: 'seek', queueItemId: Q1, positionSeconds: 42 },
      { wasPlaying: true },
    );
    expect(handler).toHaveBeenCalledTimes(6);
  });

  it('consumes every member control and queue-mutating media observation locally', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 7,
      snapshotRevision: 1,
      capabilities: [],
    });
    const handler = vi.fn();
    registerProPlaybackCommandHandler(handler);
    const pending = vi.fn();
    const offPending = bus.on('pro-playback:ui-control-pending', pending);

    try {
      expect(
        routeProPlaybackCommand(
          { kind: 'play', queueItemId: Q1, positionSeconds: 0 },
          { wasPlaying: false },
        ),
      ).toBe(true);
      expect(
        routeProPlaybackCommand({
          kind: 'ended',
          queueItemId: Q1,
          positionSeconds: 9.9,
          observedPositionSeconds: 9.9,
          durationSeconds: 10,
          mediaKind: 'file',
        }),
      ).toBe(true);
      expect(
        routeProPlaybackCommand({
          kind: 'unavailable',
          queueItemId: Q1,
          positionSeconds: 9.9,
          observedPositionSeconds: 9.9,
          durationSeconds: 10,
          mediaKind: 'youtube',
          youtubeSubIndex: 0,
          youtubeVideoId: 'dQw4w9WgXcQ',
        }),
      ).toBe(true);

      await Promise.resolve();
      expect(pending).not.toHaveBeenCalled();
      expect(handler).not.toHaveBeenCalled();

      // A file is passed over once nobody can open it, so a member says so too.
      expect(
        routeProPlaybackCommand({
          kind: 'unavailable',
          queueItemId: Q1,
          positionSeconds: 0,
          observedPositionSeconds: 0,
          durationSeconds: null,
          mediaKind: 'file',
        }),
      ).toBe(true);
      expect(handler).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ kind: 'unavailable', mediaKind: 'file' }),
      );
    } finally {
      offPending();
    }
  });

  it('refuses to re-arm a UI control after its fail-open deadline', () => {
    vi.useFakeTimers();
    const handler = vi.fn(() => new Promise<void>(() => {}));
    registerProPlaybackCommandHandler(handler);
    let token = 0;
    const offPending = bus.on('pro-playback:ui-control-pending', (event) => {
      token = event.token;
    });
    const settled: unknown[] = [];
    const offSettled = bus.on('pro-playback:ui-control-settled', (event) => settled.push(event));
    try {
      routeProPlaybackCommand(
        { kind: 'play', queueItemId: Q1, positionSeconds: 0 },
        { wasPlaying: false },
      );
      vi.advanceTimersByTime(15_000);

      expect(settled).toEqual([expect.objectContaining({ token, kind: 'play', status: 'failed' })]);
      expect(refreshProPlaybackUiControlTimeout(token)).toBe(false);
    } finally {
      offPending();
      offSettled();
      vi.useRealTimers();
    }
  });

  it('projects tokenized UI controls and supersedes only the previous token', async () => {
    const handler = vi.fn(() => new Promise<void>(() => {}));
    registerProPlaybackCommandHandler(handler);
    const pending: unknown[] = [];
    const settled: unknown[] = [];
    const offPending = bus.on('pro-playback:ui-control-pending', (event) => pending.push(event));
    const offSettled = bus.on('pro-playback:ui-control-settled', (event) => settled.push(event));
    try {
      expect(
        routeProPlaybackCommand(
          { kind: 'seek', queueItemId: Q1, positionSeconds: 18 },
          { wasPlaying: true },
        ),
      ).toBe(true);
      expect(
        routeProPlaybackCommand(
          { kind: 'play', queueItemId: Q1, positionSeconds: 18 },
          { wasPlaying: false },
        ),
      ).toBe(true);

      expect(pending).toEqual([
        expect.objectContaining({ kind: 'seek', targetSeconds: 18 }),
        expect.objectContaining({ kind: 'play', targetSeconds: 18 }),
      ]);
      const firstToken = (pending[0] as { token: number }).token;
      const secondToken = (pending[1] as { token: number }).token;
      expect(settled).toEqual([
        expect.objectContaining({ token: firstToken, kind: 'seek', status: 'superseded' }),
      ]);
      expect(handler).toHaveBeenLastCalledWith(
        expect.objectContaining({ clientUiControlToken: secondToken, kind: 'play' }),
      );

      resetProPlaybackAuthorityHooks();
      expect(settled).toEqual([
        expect.objectContaining({ token: firstToken, status: 'superseded' }),
        expect.objectContaining({ token: secondToken, kind: 'play', status: 'failed' }),
      ]);
    } finally {
      offPending();
      offSettled();
    }
  });

  it('routes a PRO action through the registered server handler', async () => {
    const handler = vi.fn();
    registerProPlaybackCommandHandler(handler);

    expect(
      routeProPlaybackCommand({
        kind: 'select',
        queueItemId: Q1,
        positionSeconds: 0,
        youtubeSubIndex: 2,
        youtubeVideoId: 'dQw4w9WgXcQ',
      }),
    ).toBe(true);

    await Promise.resolve();
    expect(handler).toHaveBeenCalledWith({
      kind: 'select',
      roomId: '000001',
      roomEpoch: 7,
      queueItemId: Q1,
      positionSeconds: 0,
      youtubeSubIndex: 2,
      youtubeVideoId: 'dQw4w9WgXcQ',
    });
  });

  it('stamps an automatic media observation with the exact locally accepted revision', async () => {
    registerProPlaybackMediaEndpoint({
      prepare: vi.fn(),
      commit: vi.fn(async (request) => ({
        status: 'applied' as const,
        authority: request.authority,
      })),
    });
    await expect(
      commitProPlaybackAuthority({
        authority: authority(6, null),
        committedPlaybackRevision: 7,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 9,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });

    const handler = vi.fn();
    registerProPlaybackCommandHandler(handler);
    expect(
      routeProPlaybackCommand({
        kind: 'ended',
        queueItemId: Q1,
        positionSeconds: 9.9,
        observedPositionSeconds: 9.9,
        durationSeconds: 10,
        mediaKind: 'file',
      }),
    ).toBe(true);

    await Promise.resolve();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'ended',
        queueItemId: Q1,
        observedPlaybackRevision: 7,
        observedPositionSeconds: 9.9,
        durationSeconds: 10,
        mediaKind: 'file',
      }),
    );

    handler.mockClear();
    expect(
      routeProPlaybackCommand({
        kind: 'advance-sub-video',
        queueItemId: Q1,
        positionSeconds: 9.9,
      }),
    ).toBe(true);
    await Promise.resolve();
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'advance-sub-video',
        queueItemId: Q1,
        observedPlaybackRevision: 7,
      }),
    );
  });

  it('fails closed during PRO wiring while leaving standard rooms untouched', () => {
    expect(
      routeProPlaybackCommand({
        kind: 'play',
        queueItemId: Q1,
        positionSeconds: 0,
      }),
    ).toBe(true);

    registerProPlaybackCommandHandler(vi.fn());
    setState('room.context', {
      kind: 'standard',
      roomId: '123456',
      role: 'coordinator',
      coordinatorId: null,
      epoch: 0,
      snapshotRevision: 0,
      capabilities: [],
    });
    expect(
      routeProPlaybackCommand({
        kind: 'play',
        queueItemId: Q1,
        positionSeconds: 0,
      }),
    ).toBe(false);
  });

  it('supersedes a slow preparation without granting its async call stack globally', async () => {
    let resolveFirst!: (result: ProPlaybackPrepareResult) => void;
    const first = new Promise<ProPlaybackPrepareResult>((resolve) => {
      resolveFirst = resolve;
    });
    const token1 = authority(1);
    const token2 = authority(2);
    const prepare = vi.fn().mockReturnValueOnce(first).mockResolvedValueOnce(ready(token2));
    registerProPlaybackMediaEndpoint({
      prepare,
      commit: vi.fn(),
    });

    const pendingFirst = prepareProPlaybackAuthority({
      authority: token1,
      queueItemId: Q1,
      positionSeconds: 0,
    });
    const second = await prepareProPlaybackAuthority({
      authority: token2,
      queueItemId: Q1,
      positionSeconds: 0,
    });
    resolveFirst(ready(token1));

    expect(second.status).toBe('ready');
    await expect(pendingFirst).resolves.toMatchObject({
      status: 'superseded',
      reason: 'superseded',
    });
  });

  it('composes an upstream owner into every canonical PREPARE wait', async () => {
    let ownerCurrent = true;
    let resolvePreparation!: (result: ProPlaybackPrepareResult) => void;
    const token = authority(3);
    const prepare = vi.fn(
      (_request: Readonly<ProPlaybackPrepareRequest>) =>
        new Promise<ProPlaybackPrepareResult>((resolve) => {
          resolvePreparation = resolve;
        }),
    );
    registerProPlaybackMediaEndpoint({ prepare, commit: vi.fn() });

    const pending = prepareProPlaybackAuthority({
      authority: token,
      queueItemId: Q1,
      positionSeconds: 0,
      isCurrent: () => ownerCurrent,
    });
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());
    const endpointRequest = prepare.mock.calls[0]?.[0];
    expect(endpointRequest?.isCurrent?.()).toBe(true);

    ownerCurrent = false;
    expect(endpointRequest?.isCurrent?.()).toBe(false);
    resolvePreparation(ready(token));

    await expect(pending).resolves.toMatchObject({
      status: 'superseded',
      reason: 'superseded',
    });
  });

  it.each(['stale', 'rejected'] as const)(
    'releases exact preparation when its COMMIT becomes %s',
    async (outcome) => {
      let ownerCurrent = true;
      let resolveCommit!: (result: ProPlaybackCommitResult) => void;
      let rejectCommit!: (reason: unknown) => void;
      const token = authority(3);
      const successor = authority(3, 'successor');
      const prepare = vi.fn(async (request) => ready(request.authority));
      const commit = vi.fn(
        () =>
          new Promise<ProPlaybackCommitResult>((resolve, reject) => {
            resolveCommit = resolve;
            rejectCommit = reject;
          }),
      );
      const cancel = vi.fn();
      registerProPlaybackMediaEndpoint({ prepare, commit, cancel });
      await expect(
        prepareProPlaybackAuthority({
          authority: token,
          queueItemId: Q1,
          positionSeconds: 0,
          isCurrent: () => ownerCurrent,
        }),
      ).resolves.toMatchObject({ status: 'ready' });
      const pendingCommit = commitProPlaybackAuthority({
        authority: token,
        committedPlaybackRevision: 4,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 0,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
        isCurrent: () => ownerCurrent,
      });
      await vi.waitFor(() => expect(commit).toHaveBeenCalledOnce());
      ownerCurrent = false;
      if (outcome === 'stale') {
        resolveCommit({ status: 'applied', authority: token });
        await expect(pendingCommit).resolves.toMatchObject({
          status: 'superseded',
          reason: 'superseded',
        });
      } else {
        rejectCommit(new Error('commit failed'));
        await expect(pendingCommit).rejects.toThrow('commit failed');
      }

      expect(cancel).toHaveBeenCalledWith(token);
      await expect(
        prepareProPlaybackAuthority({
          authority: successor,
          queueItemId: Q1,
          positionSeconds: 0,
        }),
      ).resolves.toMatchObject({ status: 'ready' });
      expect(prepare).toHaveBeenCalledTimes(2);
    },
  );

  it('rejects a stale commit after a newer revision has applied', async () => {
    const commit = vi.fn(async (request) => ({
      status: 'applied' as const,
      authority: request.authority,
    }));
    registerProPlaybackMediaEndpoint({
      prepare: vi.fn(),
      commit,
    });

    const newer = await commitProPlaybackAuthority({
      authority: authority(9, null),
      committedPlaybackRevision: 10,
      queueItemId: Q1,
      state: 'paused',
      positionSeconds: 3,
      scheduleDelayMs: 0,
      timingMode: 'scheduled-control',
    });
    const stale = await commitProPlaybackAuthority({
      authority: authority(8, null),
      committedPlaybackRevision: 9,
      queueItemId: Q1,
      state: 'playing',
      positionSeconds: 3,
      scheduleDelayMs: 0,
      timingMode: 'scheduled-control',
    });

    expect(newer.status).toBe('applied');
    expect(stale).toMatchObject({ status: 'superseded', reason: 'stale-authority' });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('re-applies only the exact current revision without advancing authority state', async () => {
    const commit = vi.fn(async (request) => ({
      status: 'applied' as const,
      authority: request.authority,
    }));
    registerProPlaybackMediaEndpoint({ prepare: vi.fn(), commit });

    await expect(
      commitProPlaybackAuthority({
        authority: authority(8, null),
        committedPlaybackRevision: 9,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 12,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });

    const current = authority(8, null);
    await expect(
      reconcileCurrentProPlaybackAuthority({
        authority: current,
        committedPlaybackRevision: 9,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 18,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });

    await expect(
      reconcileCurrentProPlaybackAuthority({
        authority: authority(7, null),
        committedPlaybackRevision: 8,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 18,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'superseded', reason: 'stale-authority' });

    expect(commit).toHaveBeenCalledTimes(2);
    expect(commit.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({ committedPlaybackRevision: 9, positionSeconds: 18 }),
    );
  });

  it('arms and rendezvous-releases only the exact current revision without advancing it', async () => {
    const prepare = vi.fn(async (request) => ready(request.authority));
    const commit = vi.fn(async (request) => ({
      status: 'applied' as const,
      authority: request.authority,
    }));
    registerProPlaybackMediaEndpoint({ prepare, commit });

    await expect(
      commitProPlaybackAuthority({
        authority: authority(8, null),
        committedPlaybackRevision: 9,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 12,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });

    const localRendezvous = authority(8, 'local-sync');
    await expect(
      prepareCurrentProPlaybackRendezvousAuthority({
        authority: localRendezvous,
        queueItemId: Q1,
        positionSeconds: 18,
      }),
    ).resolves.toMatchObject({ status: 'ready' });
    // A participant-local rendezvous models the App's own 700 ms
    // reconciliation lead, not the Worker's COMMIT lead (as in the rows below).
    await expect(
      rendezvousCurrentProPlaybackAuthority({
        authority: localRendezvous,
        committedPlaybackRevision: 9,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 18.7,
        scheduleDelayMs: 700,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });

    // A participant-local rendezvous must not consume the next canonical
    // server revision.
    await expect(
      commitProPlaybackAuthority({
        authority: authority(9, null),
        committedPlaybackRevision: 10,
        queueItemId: Q1,
        state: 'paused',
        positionSeconds: 19,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });

    expect(prepare).toHaveBeenCalledOnce();
    expect(commit).toHaveBeenCalledTimes(3);
    expect(commit.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({ committedPlaybackRevision: 9, scheduleDelayMs: 700 }),
    );
  });

  it('lets a newer canonical PREPARE cancel and supersede a local rendezvous arm', async () => {
    let resolveLocal!: (result: ProPlaybackPrepareResult) => void;
    const localToken = authority(8, 'local-sync-pending');
    const serverToken = authority(9, 'server-transition-next');
    const prepare = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<ProPlaybackPrepareResult>((resolve) => {
            resolveLocal = resolve;
          }),
      )
      .mockImplementationOnce(async () => ready(serverToken));
    const commit = vi.fn(async (request) => ({
      status: 'applied' as const,
      authority: request.authority,
    }));
    const cancel = vi.fn();
    registerProPlaybackMediaEndpoint({ prepare, commit, cancel });

    await commitProPlaybackAuthority({
      authority: authority(8, null),
      committedPlaybackRevision: 9,
      queueItemId: Q1,
      state: 'playing',
      positionSeconds: 12,
      scheduleDelayMs: 0,
      timingMode: 'scheduled-control',
    });
    const localPreparation = prepareCurrentProPlaybackRendezvousAuthority({
      authority: localToken,
      queueItemId: Q1,
      positionSeconds: 18,
    });
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());

    const serverPreparation = prepareProPlaybackAuthority({
      authority: serverToken,
      queueItemId: Q1,
      positionSeconds: 20,
    });
    await expect(serverPreparation).resolves.toMatchObject({ status: 'ready' });
    expect(cancel).toHaveBeenCalledWith(localToken);

    resolveLocal(ready(localToken));
    await expect(localPreparation).resolves.toMatchObject({
      status: 'superseded',
      reason: 'superseded',
    });
    await expect(
      rendezvousCurrentProPlaybackAuthority({
        authority: localToken,
        committedPlaybackRevision: 9,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 18.7,
        scheduleDelayMs: 700,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'superseded' });

    await expect(
      commitProPlaybackAuthority({
        authority: serverToken,
        committedPlaybackRevision: 10,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 20,
        scheduleDelayMs: COMMIT_LEAD_MS,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });
  });

  it('allows current-revision rendezvous after a newer canonical PREPARE is cancelled', async () => {
    const prepare = vi.fn(async (request) => ready(request.authority));
    const commit = vi.fn(async (request) => ({
      status: 'applied' as const,
      authority: request.authority,
    }));
    const cancel = vi.fn();
    registerProPlaybackMediaEndpoint({ prepare, commit, cancel });

    await commitProPlaybackAuthority({
      authority: authority(8, null),
      committedPlaybackRevision: 9,
      queueItemId: Q1,
      state: 'playing',
      positionSeconds: 12,
      scheduleDelayMs: 0,
      timingMode: 'scheduled-control',
    });

    const serverToken = authority(9, 'server-transition-cancelled');
    await expect(
      prepareProPlaybackAuthority({
        authority: serverToken,
        queueItemId: Q1,
        positionSeconds: 20,
      }),
    ).resolves.toMatchObject({ status: 'ready' });

    const localToken = authority(8, 'local-sync-after-cancel');
    // Historical high-water state must not let local work preempt a server
    // PREPARE that is still active.
    await expect(
      prepareCurrentProPlaybackRendezvousAuthority({
        authority: localToken,
        queueItemId: Q1,
        positionSeconds: 18,
      }),
    ).resolves.toMatchObject({ status: 'superseded', reason: 'stale-authority' });
    expect(prepare).toHaveBeenCalledOnce();

    expect(cancelProPlaybackPreparation(serverToken)).toBe(true);
    expect(cancel).toHaveBeenCalledWith(serverToken);
    await expect(
      prepareCurrentProPlaybackRendezvousAuthority({
        authority: localToken,
        queueItemId: Q1,
        positionSeconds: 18,
      }),
    ).resolves.toMatchObject({ status: 'ready' });
    await expect(
      rendezvousCurrentProPlaybackAuthority({
        authority: localToken,
        committedPlaybackRevision: 9,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 18.7,
        scheduleDelayMs: 700,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });

    expect(prepare).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenCalledTimes(2);
  });

  it('does not publish a commit result that lost its participant-local fence while awaiting media', async () => {
    let current = true;
    let resolveCommit!: (value: {
      status: 'applied';
      authority: ReturnType<typeof authority>;
    }) => void;
    const commit = vi.fn(
      (_request) =>
        new Promise<{ status: 'applied'; authority: ReturnType<typeof authority> }>((resolve) => {
          resolveCommit = resolve;
        }),
    );
    registerProPlaybackMediaEndpoint({ prepare: vi.fn(), commit });
    const token = authority(30, null);
    const applying = commitProPlaybackAuthority({
      authority: token,
      committedPlaybackRevision: 31,
      queueItemId: Q1,
      state: 'playing',
      positionSeconds: 0,
      scheduleDelayMs: 0,
      timingMode: 'scheduled-control',
      isCurrent: () => current,
    });
    await vi.waitFor(() => expect(commit).toHaveBeenCalledOnce());

    current = false;
    resolveCommit({ status: 'applied', authority: token });

    await expect(applying).resolves.toMatchObject({
      status: 'superseded',
      reason: 'superseded',
    });
  });

  it('rejects a late PREPARE whose base revision was already committed', async () => {
    registerProPlaybackMediaEndpoint({
      prepare: vi.fn(async (request) => ready(request.authority)),
      commit: vi.fn(async (request) => ({
        status: 'applied' as const,
        authority: request.authority,
      })),
    });

    await expect(
      commitProPlaybackAuthority({
        authority: authority(5, null),
        committedPlaybackRevision: 6,
        queueItemId: Q1,
        state: 'paused',
        positionSeconds: 0,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });

    await expect(
      prepareProPlaybackAuthority({
        authority: authority(5, 'late-transition'),
        queueItemId: Q1,
        positionSeconds: 0,
      }),
    ).resolves.toMatchObject({ status: 'superseded', reason: 'stale-authority' });
  });

  it('rejects authority from a different room epoch before touching media', async () => {
    const commit = vi.fn();
    registerProPlaybackMediaEndpoint({ prepare: vi.fn(), commit });
    const oldEpoch = createProPlaybackAuthorityToken({
      roomId: '000001',
      roomEpoch: 6,
      basePlaybackRevision: 100,
      transitionId: 'old-room-incarnation',
    });

    await expect(
      commitProPlaybackAuthority({
        authority: oldEpoch,
        committedPlaybackRevision: 101,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 0,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'failed', reason: 'inactive-room' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('cancels only the exact active transition and rejects its late commit', async () => {
    const token = authority(12);
    const cancel = vi.fn();
    registerProPlaybackMediaEndpoint({
      prepare: vi.fn().mockResolvedValue(ready(token)),
      commit: vi.fn(),
      cancel,
    });

    await expect(
      prepareProPlaybackAuthority({
        authority: token,
        queueItemId: Q1,
        positionSeconds: 0,
      }),
    ).resolves.toMatchObject({ status: 'ready' });

    expect(cancelProPlaybackPreparation(token)).toBe(true);
    expect(cancel).toHaveBeenCalledWith(token);
    await expect(
      commitProPlaybackAuthority({
        authority: token,
        committedPlaybackRevision: 13,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 0,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'superseded', reason: 'stale-authority' });
  });

  it('cancels participant media preparation when room authority is reset', async () => {
    const token = authority(18);
    const cancel = vi.fn();
    registerProPlaybackMediaEndpoint({
      prepare: vi.fn().mockResolvedValue(ready(token)),
      commit: vi.fn(),
      cancel,
    });

    await expect(
      prepareProPlaybackAuthority({
        authority: token,
        queueItemId: Q1,
        positionSeconds: 0,
      }),
    ).resolves.toMatchObject({ status: 'ready' });

    resetProPlaybackAuthorityHooks();

    expect(cancel).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledWith(token);
  });

  it('allows a replacement transition at the same base revision after cancellation', async () => {
    const first = authority(20, 'transition-first');
    const replacement = authority(20, 'transition-replacement');
    registerProPlaybackMediaEndpoint({
      prepare: vi.fn(async (request) => ready(request.authority)),
      commit: vi.fn(async (request) => ({
        status: 'applied' as const,
        authority: request.authority,
      })),
    });

    await prepareProPlaybackAuthority({ authority: first, queueItemId: Q1, positionSeconds: 0 });
    expect(cancelProPlaybackPreparation(first)).toBe(true);
    await expect(
      prepareProPlaybackAuthority({
        authority: replacement,
        queueItemId: Q1,
        positionSeconds: 0,
      }),
    ).resolves.toMatchObject({ status: 'ready' });
    await expect(
      commitProPlaybackAuthority({
        authority: replacement,
        committedPlaybackRevision: 21,
        queueItemId: Q1,
        state: 'paused',
        positionSeconds: 4,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });
  });
});

// RO-21 (2026-11-18): the press of this device's own system-audio share cancels
// the participant-local re-apply that is preparing, and nothing else.
describe('the participant-local preparation cancel', () => {
  async function commitRevisionNine(endpoint: ProPlaybackMediaEndpoint): Promise<void> {
    registerProPlaybackMediaEndpoint(endpoint);
    await commitProPlaybackAuthority({
      authority: authority(8, null),
      committedPlaybackRevision: 9,
      queueItemId: Q1,
      state: 'playing',
      positionSeconds: 12,
      scheduleDelayMs: 0,
      timingMode: 'scheduled-control',
    });
  }

  it('cancels nothing when no preparation is in flight', async () => {
    const cancel = vi.fn();
    await commitRevisionNine({
      prepare: vi.fn(async (request) => ready(request.authority)),
      commit: vi.fn(async (request) => ({
        status: 'applied' as const,
        authority: request.authority,
      })),
      cancel,
    });

    expect(cancelParticipantLocalProPlaybackPreparation()).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('leaves a server PREPARE in flight alone', async () => {
    let resolveServer!: (result: ProPlaybackPrepareResult) => void;
    const serverToken = authority(9, 'server-transition-next');
    const cancel = vi.fn();
    await commitRevisionNine({
      prepare: vi.fn(
        () =>
          new Promise<ProPlaybackPrepareResult>((resolve) => {
            resolveServer = resolve;
          }),
      ),
      commit: vi.fn(async (request) => ({
        status: 'applied' as const,
        authority: request.authority,
      })),
      cancel,
    });
    const serverPreparation = prepareProPlaybackAuthority({
      authority: serverToken,
      queueItemId: Q1,
      positionSeconds: 20,
    });
    await vi.waitFor(() => expect(resolveServer).toBeTypeOf('function'));

    expect(cancelParticipantLocalProPlaybackPreparation()).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
    resolveServer(ready(serverToken));
    await expect(serverPreparation).resolves.toMatchObject({ status: 'ready' });
  });

  it('cancels a participant-local rendezvous while it prepares and while it waits for its release', async () => {
    let resolvePrepare!: (result: ProPlaybackPrepareResult) => void;
    let resolveRelease!: (result: ProPlaybackCommitResult) => void;
    const preparing = authority(8, 'local-sync-preparing');
    const releasing = authority(8, 'local-sync-releasing');
    const prepare = vi
      .fn<ProPlaybackMediaEndpoint['prepare']>()
      .mockImplementationOnce(
        () =>
          new Promise<ProPlaybackPrepareResult>((resolve) => {
            resolvePrepare = resolve;
          }),
      )
      .mockImplementationOnce(async (request) => ready(request.authority));
    const commit = vi
      .fn<ProPlaybackMediaEndpoint['commit']>()
      .mockImplementationOnce(async (request) => ({
        status: 'applied' as const,
        authority: request.authority,
      }))
      .mockImplementationOnce(
        () =>
          new Promise<ProPlaybackCommitResult>((resolve) => {
            resolveRelease = resolve;
          }),
      );
    const cancel = vi.fn();
    await commitRevisionNine({ prepare, commit, cancel });

    const preparation = prepareCurrentProPlaybackRendezvousAuthority({
      authority: preparing,
      queueItemId: Q1,
      positionSeconds: 18,
    });
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());
    expect(cancelParticipantLocalProPlaybackPreparation()).toBe(true);
    expect(cancel).toHaveBeenCalledExactlyOnceWith(preparing);
    await expect(preparation).resolves.toMatchObject({ status: 'superseded' });
    resolvePrepare(ready(preparing));

    await expect(
      prepareCurrentProPlaybackRendezvousAuthority({
        authority: releasing,
        queueItemId: Q1,
        positionSeconds: 18,
      }),
    ).resolves.toMatchObject({ status: 'ready' });
    const release = rendezvousCurrentProPlaybackAuthority({
      authority: releasing,
      committedPlaybackRevision: 9,
      queueItemId: Q1,
      state: 'playing',
      positionSeconds: 18.7,
      scheduleDelayMs: 700,
      timingMode: 'scheduled-control',
    });
    await vi.waitFor(() => expect(commit).toHaveBeenCalledTimes(2));
    expect(cancelParticipantLocalProPlaybackPreparation()).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenLastCalledWith(releasing);
    resolveRelease({ status: 'superseded', authority: releasing, reason: 'superseded' });
    await expect(release).resolves.toMatchObject({ status: 'superseded' });
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  /**
   * Revision 9 is applied, a server PREPARE of revision 10 is cancelled, and
   * the recovery of revision 9 starts: its preparation waits for the test.
   */
  async function startCancelledPrepareRecovery(participantLocal: boolean) {
    let resolvePrepare!: (result: ProPlaybackPrepareResult) => void;
    const prepare = vi.fn<ProPlaybackMediaEndpoint['prepare']>(async (request) =>
      ready(request.authority),
    );
    const commit = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => ({
      status: 'applied' as const,
      authority: request.authority,
    }));
    const cancel = vi.fn();
    await commitRevisionNine({ prepare, commit, cancel });
    const cancelled = authority(9, 'server-transition-cancelled');
    await prepareProPlaybackAuthority({
      authority: cancelled,
      queueItemId: Q1,
      positionSeconds: 0,
    });
    expect(cancelProPlaybackPreparation(cancelled)).toBe(true);
    cancel.mockClear();
    prepare.mockImplementationOnce(
      () =>
        new Promise<ProPlaybackPrepareResult>((resolve) => {
          resolvePrepare = resolve;
        }),
    );
    const token = authority(8, 'snapshot_9');
    const request: ProPlaybackCommitRequest = {
      authority: token,
      committedPlaybackRevision: 9,
      queueItemId: Q1,
      state: 'paused',
      positionSeconds: 12,
      scheduleDelayMs: 0,
      timingMode: 'scheduled-control',
      isCurrent: () => true,
    };
    const timing = () => ({ positionSeconds: 12, scheduleDelayMs: 0 });
    const recovery = recoverCancelledProPlaybackCheckpoint(
      request,
      timing,
      undefined,
      participantLocal,
    );
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(2));
    return { prepare, commit, cancel, token, request, timing, recovery, resolvePrepare };
  }

  it('cancels the recovery of the applied checkpoint after a cancelled PREPARE, which stays owed', async () => {
    const h = await startCancelledPrepareRecovery(true);

    expect(cancelParticipantLocalProPlaybackPreparation()).toBe(true);
    expect(h.cancel).toHaveBeenCalledExactlyOnceWith(h.token);
    h.resolvePrepare(ready(h.token));
    await expect(h.recovery).resolves.toMatchObject({ status: 'superseded' });
    expect(h.cancel).toHaveBeenCalledOnce();
    expect(h.commit).toHaveBeenCalledOnce();
    expect(hasCancelledProPlaybackCheckpointRecovery('000001', 7, 9)).toBe(true);
    await expect(
      recoverCancelledProPlaybackCheckpoint(h.request, h.timing, undefined, true),
    ).resolves.toMatchObject({ status: 'applied' });
    expect(h.commit).toHaveBeenCalledTimes(2);
  });

  it("leaves a COMMIT catch-up's recovery alone", async () => {
    const h = await startCancelledPrepareRecovery(false);

    expect(cancelParticipantLocalProPlaybackPreparation()).toBe(false);
    expect(h.cancel).not.toHaveBeenCalled();
    h.resolvePrepare(ready(h.token));
    await expect(h.recovery).resolves.toMatchObject({ status: 'applied' });
  });
});

describe('the checkpoint a share replaced', () => {
  function endpointMocks() {
    const prepare = vi.fn<ProPlaybackMediaEndpoint['prepare']>(async (request) =>
      ready(request.authority),
    );
    const commit = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => ({
      status: 'applied' as const,
      authority: request.authority,
    }));
    const cancel = vi.fn();
    registerProPlaybackMediaEndpoint({ prepare, commit, cancel });
    return { prepare, commit, cancel };
  }

  async function commitRevisionNine(): Promise<void> {
    await commitProPlaybackAuthority({
      authority: authority(8, null),
      committedPlaybackRevision: 9,
      queueItemId: Q1,
      state: 'playing',
      positionSeconds: 12,
      scheduleDelayMs: 0,
      timingMode: 'scheduled-control',
    });
  }

  it('records the catch-up the press cancelled as committed without the endpoint, so the share end re-arms that revision', async () => {
    const endpoint = endpointMocks();
    await commitRevisionNine();
    // The catch-up of revision 10 this device missed prepares, and the press
    // of its own share cancels it.
    const catchUp = authority(9, 'snapshot_10');
    await prepareProPlaybackAuthority({ authority: catchUp, queueItemId: Q1, positionSeconds: 0 });
    expect(cancelProPlaybackPreparation(catchUp)).toBe(true);
    endpoint.prepare.mockClear();
    endpoint.commit.mockClear();
    endpoint.cancel.mockClear();

    expect(recordProPlaybackCheckpointReplacedByShare(catchUp)).toBe(true);
    expect(endpoint.prepare).not.toHaveBeenCalled();
    expect(endpoint.commit).not.toHaveBeenCalled();
    expect(endpoint.cancel).not.toHaveBeenCalled();
    // No recovery of revision 9 is owed for the cancelled catch-up any more.
    expect(hasCancelledProPlaybackCheckpointRecovery('000001', 7, 9)).toBe(false);
    // The share's end re-arms revision 10 as the committed revision.
    await expect(
      prepareCurrentProPlaybackRendezvousAuthority({
        authority: authority(9, 'local-sync-10'),
        queueItemId: Q1,
        positionSeconds: 30,
      }),
    ).resolves.toMatchObject({ status: 'ready' });
    cancelProPlaybackPreparation(authority(9, 'local-sync-10'));
    // The same catch-up committing late finds it applied.
    await expect(
      commitProPlaybackAuthority({
        authority: catchUp,
        committedPlaybackRevision: 10,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 30,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'applied' });
    expect(endpoint.commit).not.toHaveBeenCalled();
  });

  it('spends the recovery owed for the committed revision after a cancelled PREPARE', async () => {
    endpointMocks();
    await commitRevisionNine();
    const cancelled = authority(9, 'server-transition-cancelled');
    await prepareProPlaybackAuthority({
      authority: cancelled,
      queueItemId: Q1,
      positionSeconds: 0,
    });
    expect(cancelProPlaybackPreparation(cancelled)).toBe(true);
    expect(hasCancelledProPlaybackCheckpointRecovery('000001', 7, 9)).toBe(true);

    expect(recordProPlaybackCheckpointReplacedByShare(authority(8, 'snapshot_9'))).toBe(true);
    expect(hasCancelledProPlaybackCheckpointRecovery('000001', 7, 9)).toBe(false);
    // Nothing more to spend for that revision.
    expect(recordProPlaybackCheckpointReplacedByShare(authority(8, 'snapshot_9'))).toBe(false);
  });

  it('records the catch-up the press cancelled of a missed revision whose recovery a cancelled newer PREPARE at its base owes, as that recovery would', async () => {
    let resolveRecovery!: (result: ProPlaybackPrepareResult) => void;
    const endpoint = endpointMocks();
    await commitRevisionNine();
    // This device missed the COMMIT of revision 10, then prepared the server
    // PREPARE of revision 11 (base 10), which the room cancelled: the recovery
    // of revision 10 is owed.
    const server = authority(10, 'server-transition-11');
    await prepareProPlaybackAuthority({ authority: server, queueItemId: Q1, positionSeconds: 0 });
    expect(cancelProPlaybackPreparation(server)).toBe(true);
    expect(hasCancelledProPlaybackCheckpointRecovery('000001', 7, 10)).toBe(true);
    // The catch-up of revision 10 goes through that recovery, and the press of
    // this device's own share cancels its preparation.
    endpoint.prepare.mockImplementationOnce(
      () =>
        new Promise<ProPlaybackPrepareResult>((resolve) => {
          resolveRecovery = resolve;
        }),
    );
    const catchUp = authority(9, 'snapshot_10');
    const recovery = recoverCancelledProPlaybackCheckpoint(
      {
        authority: catchUp,
        committedPlaybackRevision: 10,
        queueItemId: Q1,
        state: 'playing',
        positionSeconds: 0,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
        isCurrent: () => true,
      },
      () => ({ positionSeconds: 0, scheduleDelayMs: 0 }),
    );
    await vi.waitFor(() => expect(resolveRecovery).toBeTypeOf('function'));
    expect(cancelProPlaybackPreparation(catchUp)).toBe(true);
    resolveRecovery(ready(catchUp));
    await expect(recovery).resolves.toMatchObject({ status: 'superseded' });
    expect(hasCancelledProPlaybackCheckpointRecovery('000001', 7, 10)).toBe(true);
    endpoint.prepare.mockClear();
    endpoint.commit.mockClear();
    endpoint.cancel.mockClear();

    expect(recordProPlaybackCheckpointReplacedByShare(catchUp)).toBe(true);
    expect(endpoint.prepare).not.toHaveBeenCalled();
    expect(endpoint.commit).not.toHaveBeenCalled();
    expect(endpoint.cancel).not.toHaveBeenCalled();
    // The recovery is spent, and the share's end re-arms revision 10 as the
    // committed revision.
    expect(hasCancelledProPlaybackCheckpointRecovery('000001', 7, 10)).toBe(false);
    await expect(
      prepareCurrentProPlaybackRendezvousAuthority({
        authority: authority(9, 'local-sync-10'),
        queueItemId: Q1,
        positionSeconds: 30,
      }),
    ).resolves.toMatchObject({ status: 'ready' });
    cancelProPlaybackPreparation(authority(9, 'local-sync-10'));
    // Nothing more to spend for that revision.
    expect(recordProPlaybackCheckpointReplacedByShare(catchUp)).toBe(false);
  });

  it('refuses while a preparation owns the endpoint, for an older revision, and once a newer authority was seen', async () => {
    let resolveServer!: (result: ProPlaybackPrepareResult) => void;
    const endpoint = endpointMocks();
    await commitRevisionNine();
    // An older revision than the committed one.
    expect(recordProPlaybackCheckpointReplacedByShare(authority(7, 'snapshot_8'))).toBe(false);
    // A server PREPARE of revision 12 in flight owns the endpoint: the room
    // also committed revision 11, which this device missed too.
    endpoint.prepare.mockImplementationOnce(
      () =>
        new Promise<ProPlaybackPrepareResult>((resolve) => {
          resolveServer = resolve;
        }),
    );
    const server = authority(11, 'server-transition-12');
    const preparation = prepareProPlaybackAuthority({
      authority: server,
      queueItemId: Q1,
      positionSeconds: 0,
    });
    await vi.waitFor(() => expect(resolveServer).toBeTypeOf('function'));
    expect(recordProPlaybackCheckpointReplacedByShare(authority(9, 'snapshot_10'))).toBe(false);
    resolveServer(ready(server));
    await expect(preparation).resolves.toMatchObject({ status: 'ready' });
    expect(cancelProPlaybackPreparation(server)).toBe(true);
    // That newer authority was seen, and its cancel owes the recovery of
    // revision 11: revision 10 is no longer this device's to settle.
    expect(recordProPlaybackCheckpointReplacedByShare(authority(9, 'snapshot_10'))).toBe(false);
    await expect(
      prepareCurrentProPlaybackRendezvousAuthority({
        authority: authority(9, 'local-sync-10'),
        queueItemId: Q1,
        positionSeconds: 30,
      }),
    ).resolves.toMatchObject({ status: 'superseded' });
  });
});
