import { describe, expect, it, vi } from 'vitest';
import {
  ProRoomApiError,
  type SwitchProRoomPlaylistInput,
  type TransferProRoomPlaylistTracksInput,
  type UpdateProRoomCompactSnapshotInput,
} from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_MAX_PLAYLIST_BYTES,
  PRO_ROOM_MAX_PLAYLIST_ITEMS,
  PRO_ROOM_QUOTA_BYTES,
  type ProRoomPlaylistWireItem,
  type ProRoomR2Source,
  type ProRoomSnapshot,
} from '../contracts.ts';
import type { UploadProRoomMediaInput } from '../media-transfer.ts';
import {
  ProRoomPlaylistStateManager,
  type ProRoomPlaylistMediaTransferForTests as ProRoomPlaylistMediaTransfer,
  type ProRoomPlaylistStateApiForTests as ProRoomPlaylistStateApi,
  type ProRoomLocalFileRetryState,
} from '../playlist-state-manager.ts';
import { proSnapshot, recountProPlaylist } from './__helpers__/pro-snapshot.ts';

const ROOM_CODE = '000000';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const D = '44444444-4444-4444-8444-444444444444';
const E = '55555555-5555-4555-8555-555555555555';
const MEMBER_ID = 'member_0000000001';
const OWNER_CAPABILITIES = [
  'queue.mutate',
  'playback.control',
  'effects.control',
  'asset.upload',
  'members.manage',
  'room.configure',
] as const;

function youtube(
  queueItemId: string,
  videoId = 'dQw4w9WgXcQ',
  name = `video-${queueItemId}`,
): ProRoomPlaylistWireItem {
  return { queueItemId, name, source: { kind: 'youtube', videoId } };
}

function r2(
  queueItemId: string,
  assetId: string,
  name = `${assetId}.flac`,
): ProRoomPlaylistWireItem {
  return {
    queueItemId,
    name,
    source: {
      kind: 'pro-r2',
      assetId,
      version: 1,
      byteLength: 4,
      mime: 'audio/flac',
    },
  };
}

/**
 * A Worker reply: whichever playlist `overrides` brings, the active entry of
 * the playlist summaries counts it.
 */
function activeSnapshot(overrides: Partial<ProRoomSnapshot> = {}): ProRoomSnapshot {
  const snapshot = proSnapshot({
    roomCode: ROOM_CODE,
    status: 'active',
    runtime: 'awake',
    revision: 1,
    playlistRevision: 0,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [],
    currentQueueItemId: null,
    playback: {
      coordinatorEpoch: 1,
      revision: 0,
      state: 'idle',
      queueItemId: null,
      positionSeconds: 0,
      youtubeVideoId: null,
      youtubeSubIndex: null,
      updatedAtMs: 1,
    },
    presence: {
      coordinatorEpoch: 1,
      revision: 1,
      participants: [
        {
          participantId: 'participant_00001',
          memberId: MEMBER_ID,
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Developer',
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
      participantId: 'participant_00001',
      presenceIncarnationId: 'presence_0000000001',
      displayName: 'Developer',
      role: 'owner',
      capabilities: [...OWNER_CAPABILITIES],
    },
    administrators: [
      {
        memberId: MEMBER_ID,
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Developer',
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
    ...overrides,
  });
  return recountProPlaylist(snapshot);
}

function asset(assetId: string): ProRoomR2Source {
  return {
    kind: 'pro-r2',
    assetId,
    version: 1,
    byteLength: 4,
    mime: 'audio/flac',
  };
}

function mediaTransfer(
  overrides: Partial<ProRoomPlaylistMediaTransfer> = {},
): ProRoomPlaylistMediaTransfer {
  return {
    upload: vi.fn(async () => ({
      asset: asset('asset_00000000001'),
      quota: {
        limitBytes: PRO_ROOM_QUOTA_BYTES,
        perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
        usedBytes: 4,
        reservedBytes: 0,
      },
    })),
    deleteAsset: vi.fn(async () => undefined),
    ...overrides,
  };
}

function applyCompactPlaylist(
  snapshot: ProRoomSnapshot,
  input: UpdateProRoomCompactSnapshotInput,
): ProRoomPlaylistWireItem[] {
  const itemById = new Map(snapshot.playlist.map((item) => [item.queueItemId, item]));
  for (const item of input.upserts) itemById.set(item.queueItemId, item);
  const order = input.playlistOrder ?? snapshot.playlist.map((item) => item.queueItemId);
  return order.map((queueItemId) => itemById.get(queueItemId)!);
}

function updatingApi(initial: ProRoomSnapshot, events?: string[]) {
  let server = initial;
  const api = {
    getSnapshot: vi.fn(async () => server),
    updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) => {
      const playlist = applyCompactPlaylist(server, input);
      events?.push(`update:${playlist.at(-1)?.name ?? 'empty'}`);
      const playlistChanged = JSON.stringify(server.playlist) !== JSON.stringify(playlist);
      server = activeSnapshot({
        ...server,
        revision: server.revision + 1,
        playlistRevision: server.playlistRevision + (playlistChanged ? 1 : 0),
        playlist,
        currentQueueItemId: input.currentQueueItemId,
        playback: input.playback,
      });
      return server;
    }),
  } satisfies ProRoomPlaylistStateApi;
  return { api, current: () => server };
}

/** A room where somebody joins just before each of the next `races` edits arrives. */
function racingApi(initial: ProRoomSnapshot, races: number) {
  let server = initial;
  let remaining = races;
  const api = {
    getSnapshot: vi.fn(async () => server),
    updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) => {
      if (remaining > 0) {
        remaining -= 1;
        server = activeSnapshot({ ...server, revision: server.revision + 1 });
      }
      if (input.baseRevision !== server.revision) {
        throw new ProRoomApiError('REVISION_CONFLICT', 409);
      }
      server = activeSnapshot({
        ...server,
        revision: server.revision + 1,
        playlistRevision: server.playlistRevision + 1,
        playlist: applyCompactPlaylist(server, input),
      });
      return server;
    }),
  } satisfies ProRoomPlaylistStateApi;
  return {
    api,
    current: () => server,
    race: (count: number) => {
      remaining = count;
    },
  };
}

function factories(queueItemIds: string[] = [A, B, C, D]) {
  let key = 0;
  let queue = 0;
  return {
    createIdempotencyKey: vi.fn(() => `idempotency-${++key}`),
    createQueueItemId: vi.fn(() => queueItemIds[queue++]!),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  for (let step = 0; step < 60; step += 1) await Promise.resolve();
}

describe('PRO room playlist state manager', () => {
  it('accepts the same heartbeat object again without re-reading or copying it', async () => {
    const sink = vi.fn();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api: updatingApi(activeSnapshot()).api,
      mediaTransfer: mediaTransfer(),
      sink,
      ...factories(),
    });
    let reads = 0;
    const installed = new Proxy(activeSnapshot(), {
      get(target, key, receiver) {
        // Resolving a promise with the object probes its `then`.
        if (key !== 'then') reads += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    await manager.acceptSnapshot(installed);
    expect(sink).toHaveBeenCalledOnce();

    reads = 0;
    await expect(manager.acceptSnapshot(installed)).resolves.toBe(installed);
    expect(reads).toBe(0);
    expect(sink).toHaveBeenCalledOnce();

    // An equal but distinct object still takes the full comparison, and a
    // newer revision still projects; the old object is then merely stale.
    await expect(manager.acceptSnapshot(activeSnapshot())).resolves.toEqual(activeSnapshot());
    await manager.acceptSnapshot(activeSnapshot({ revision: 2 }));
    expect(sink).toHaveBeenCalledTimes(2);
    await expect(manager.acceptSnapshot(installed)).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_SNAPSHOT_STALE',
    });
  });

  it('edits the playlist and accepts fresh authority while a file goes up', async () => {
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [youtube(A), youtube(B), youtube(C)],
    });
    const { api, current, race } = racingApi(initial, 0);
    const upload = deferred<Awaited<ReturnType<ProRoomPlaylistMediaTransfer['upload']>>>();
    const media = mediaTransfer({ upload: vi.fn(() => upload.promise) });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories([D]),
    });
    await manager.acceptSnapshot(initial);
    const adding = manager.addLocalFile({
      queueItemId: E,
      file: new File(['aaaa'], 'first.flac', { type: 'audio/flac' }),
    });
    await vi.waitFor(() => expect(media.upload).toHaveBeenCalledOnce());

    await manager.reorder(C, [C, B, A], { baseRevision: 1 });
    await manager.remove(B);
    await manager.addYouTube({ name: 'link', videoId: 'bbbbbbbbbbb' });
    expect(current().playlist.map((item) => item.queueItemId)).toEqual([C, A, D]);
    race(1);
    await manager.updateMetadata(A, { title: 'while uploading' });

    upload.resolve({ asset: asset('asset_00000000001'), quota: initial.quota });
    await adding;
    expect(current().playlist.map((item) => item.queueItemId)).toEqual([C, A, D, E]);
  });

  it("keeps a dragged order when this device's own upload lands before its turn", async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [youtube(A), youtube(B)] });
    const { api, current } = updatingApi(initial);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories([C]),
    });
    await manager.acceptSnapshot(initial);
    const append = deferred<void>();
    const commit = api.updateCompactSnapshot.getMockImplementation()!;
    api.updateCompactSnapshot.mockImplementationOnce(async (input) => {
      await append.promise;
      return commit(input);
    });
    const adding = manager.addLocalFile({ file: new File(['aaaa'], 'first.flac') });
    await vi.waitFor(() => expect(api.updateCompactSnapshot).toHaveBeenCalledOnce());
    const reordering = manager.reorder(B, [B, A], { baseRevision: 1 });
    append.resolve();
    await Promise.all([adding, reordering]);
    expect(current().playlist.map((item) => item.queueItemId)).toEqual([B, A, C]);
  });

  it('lets later edits in between the deletions of removed files, and uploads after them', async () => {
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [r2(A, 'asset_00000000001'), r2(B, 'asset_00000000002'), youtube(C)],
    });
    const events: string[] = [];
    const { api } = updatingApi(initial, events);
    const first = deferred<void>();
    const media = mediaTransfer({
      deleteAsset: vi.fn(async ({ assetId }) => {
        events.push(`delete:${assetId}`);
        if (assetId.endsWith('1')) await first.promise;
      }),
      upload: vi.fn(async () => {
        events.push('upload');
        return { asset: asset('asset_00000000003'), quota: initial.quota };
      }),
    });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories([D, E]),
    });
    await manager.acceptSnapshot(initial);
    const removing = manager.removeMany([A, B]);
    await vi.waitFor(() => expect(events).toContain('delete:asset_00000000001'));
    const uploading = manager.addLocalFile({
      queueItemId: E,
      file: new File(['aaaa'], 'file.flac'),
    });
    const linking = manager.addYouTube({ name: 'link', videoId: 'bbbbbbbbbbb' });
    first.resolve();
    await Promise.all([removing, uploading, linking]);
    expect(events).toEqual([
      expect.stringContaining('update:'),
      'delete:asset_00000000001',
      'update:link',
      'delete:asset_00000000002',
      'upload',
      'update:file.flac',
    ]);
  });

  it('does not deadlock a first-append follow-up that awaits heartbeat acceptance', async () => {
    const initial = activeSnapshot();
    const { api, current } = updatingApi(initial);
    const selectionFailure = new ProRoomApiError('PLAYBACK_REVISION_CONFLICT', 409);
    let manager!: ProRoomPlaylistStateManager;
    const report = vi.fn();
    manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories([A]),
      reportFirstAppendSelectionError: report,
      requestFirstAppendSelection: async () => {
        await manager.acceptSnapshot(current());
        throw selectionFailure;
      },
    });
    await manager.acceptSnapshot(initial);
    let settled = false;
    const adding = manager.addYouTube({ name: 'first', videoId: 'bbbbbbbbbbb' }).then(() => {
      settled = true;
    });
    await flushMicrotasks();
    expect(settled).toBe(true);
    await adding;
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ error: selectionFailure }));
    expect(manager.snapshot?.playlist[0]?.queueItemId).toBe(A);
  });

  it('accepts heartbeats while post-removal object deletion remains pending', async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [r2(A, 'asset_00000000001')] });
    const { api, current } = updatingApi(initial);
    const deletion = deferred<void>();
    const media = mediaTransfer({ deleteAsset: vi.fn(() => deletion.promise) });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    const removing = manager.remove(A);
    await flushMicrotasks();
    expect(media.deleteAsset).toHaveBeenCalledOnce();
    let projected = false;
    const accepting = manager.acceptSnapshot(current()).then(() => {
      projected = true;
    });
    await flushMicrotasks();
    expect(projected).toBe(true);
    deletion.resolve();
    await Promise.all([removing, accepting]);
  });

  it('retains a newer canonical snapshot when its committed mutation response arrives late', async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [youtube(A)] });
    const committed = activeSnapshot({
      revision: 2,
      playlistRevision: 2,
      playlist: [{ ...youtube(A), title: 'committed title' }],
    });
    const successor = activeSnapshot({
      ...committed,
      revision: 3,
      playlistRevision: 3,
      playlist: [...committed.playlist, youtube(B)],
    });
    const response = deferred<ProRoomSnapshot>();
    const api = {
      getSnapshot: vi.fn(async () => successor),
      updateCompactSnapshot: vi.fn(() => response.promise),
    };
    const sink = vi.fn();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink,
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    const mutation = manager.updateMetadata(A, { title: 'committed title' });
    await flushMicrotasks();
    await manager.acceptSnapshot(successor);
    response.resolve(committed);
    await expect(mutation).resolves.toEqual(successor);
    expect(sink.mock.calls.map(([event]) => event.snapshot.revision)).toEqual([1, 3]);
    await expect(manager.acceptSnapshot(committed)).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_SNAPSHOT_STALE',
    });
  });

  it('accepts an older validated external commit without reprojecting or weakening snapshot reads', async () => {
    const committed = activeSnapshot({
      revision: 2,
      playlistRevision: 1,
      playlist: [youtube(A)],
    });
    const current = activeSnapshot({
      ...committed,
      revision: 3,
      playlistRevision: 2,
      playlist: [youtube(A), youtube(B)],
    });
    const sink = vi.fn();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api: updatingApi(current).api,
      mediaTransfer: mediaTransfer(),
      sink,
    });
    await manager.acceptSnapshot(current);

    await expect(manager.acceptCommittedSnapshot(committed)).resolves.toEqual(manager.snapshot);
    expect(manager.snapshot?.revision).toBe(3);
    expect(manager.snapshot?.playlist.map((item) => item.queueItemId)).toEqual([A, B]);
    expect(sink).toHaveBeenCalledOnce();
    await expect(manager.acceptSnapshot(committed)).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_SNAPSHOT_STALE',
    });
    expect(sink).toHaveBeenCalledOnce();
  });

  it.each<[string, Partial<ProRoomSnapshot>, string]>([
    ['malformed older snapshot', { revision: -1 }, 'INVALID'],
    ['older snapshot from another room', { revision: 1, roomCode: '000001' }, 'CONFLICT'],
    [
      'equal-revision divergence',
      { playlist: [{ ...youtube(A), title: 'divergent title' }] },
      'CONFLICT',
    ],
  ])(
    'rejects an external committed %s without changing installed state',
    async (_name, overrides, error) => {
      const current = activeSnapshot({
        revision: 3,
        playlistRevision: 1,
        playlist: [youtube(A)],
      });
      const sink = vi.fn();
      const manager = new ProRoomPlaylistStateManager({
        code: ROOM_CODE,
        api: updatingApi(current).api,
        mediaTransfer: mediaTransfer(),
        sink,
      });
      await manager.acceptSnapshot(current);
      const installed = manager.snapshot;

      await expect(
        manager.acceptCommittedSnapshot(activeSnapshot({ ...current, ...overrides })),
      ).rejects.toMatchObject({ code: `PRO_ROOM_PLAYLIST_SNAPSHOT_${error}` });
      expect(manager.snapshot).toEqual(installed);
      expect(sink).toHaveBeenCalledOnce();

      await manager.acceptCommittedSnapshot(activeSnapshot({ ...current, revision: 4 }));
      expect(manager.snapshot?.revision).toBe(4);
      expect(sink).toHaveBeenCalledTimes(2);
    },
  );

  it('still rejects an equal-revision conflicting mutation response', async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [youtube(A)] });
    const response = deferred<ProRoomSnapshot>();
    const api = {
      getSnapshot: vi.fn(async () => initial),
      updateCompactSnapshot: vi.fn(() => response.promise),
    };
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    const mutation = manager.updateMetadata(A, { title: 'mine' });
    const rejected = expect(mutation).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_SNAPSHOT_CONFLICT',
    });
    await flushMicrotasks();
    await manager.acceptSnapshot(
      activeSnapshot({
        revision: 2,
        playlistRevision: 2,
        playlist: [{ ...youtube(A), title: 'canonical' }],
      }),
    );
    response.resolve(
      activeSnapshot({
        revision: 2,
        playlistRevision: 2,
        playlist: [{ ...youtube(A), title: 'mine' }],
      }),
    );
    await rejected;
    expect(manager.snapshot?.playlist[0]?.title).toBe('canonical');
  });

  it('serializes asynchronous projection sinks independently of user-action IO', async () => {
    const initial = activeSnapshot();
    const gate = deferred<void>();
    const entered: number[] = [];
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api: updatingApi(initial).api,
      mediaTransfer: mediaTransfer(),
      sink: async ({ snapshot }) => {
        entered.push(snapshot.revision);
        if (snapshot.revision === 1) await gate.promise;
      },
      ...factories(),
    });
    const first = manager.acceptSnapshot(initial);
    const second = manager.acceptSnapshot(activeSnapshot({ revision: 2 }));
    await flushMicrotasks();
    expect(entered).toEqual([1]);
    expect(manager.snapshot).toBeNull();
    gate.resolve();
    await Promise.all([first, second]);
    expect(entered).toEqual([1, 2]);
    expect(manager.snapshot?.revision).toBe(2);
  });

  it('uses compact mutations and upserts only changed playlist rows', async () => {
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [youtube(A), youtube(B, 'bbbbbbbbbbb')],
    });
    const updateCompactSnapshot = vi.fn(
      async (input: UpdateProRoomCompactSnapshotInput): Promise<ProRoomSnapshot> => {
        const existing = new Map(initial.playlist.map((item) => [item.queueItemId, item]));
        for (const item of input.upserts) existing.set(item.queueItemId, item);
        return activeSnapshot({
          ...initial,
          revision: initial.revision + 1,
          playlistRevision: initial.playlistRevision + 1,
          playlist: (input.playlistOrder ?? initial.playlist.map((item) => item.queueItemId)).map(
            (queueItemId) => existing.get(queueItemId)!,
          ),
          currentQueueItemId: input.currentQueueItemId,
          playback: input.playback,
        });
      },
    );
    const api = {
      getSnapshot: vi.fn(async () => initial),
      updateCompactSnapshot,
    } satisfies ProRoomPlaylistStateApi;
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    await manager.updateMetadata(B, { title: 'Changed title' });

    expect(updateCompactSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        playlistOrder: null,
        upserts: [expect.objectContaining({ queueItemId: B, title: 'Changed title' })],
      }),
      undefined,
    );
  });

  it('has nothing to save for the title of a track that is not in the playlist', async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [youtube(A)] });
    const { api } = updatingApi(initial);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    await manager.updateMetadata(B, { title: 'Late title' });

    expect(api.updateCompactSnapshot).not.toHaveBeenCalled();
  });

  it('propagates a compact endpoint failure without retrying a retired full mutation', async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [youtube(A)] });
    const updateCompactSnapshot = vi.fn(async () => {
      throw new ProRoomApiError('NOT_FOUND', 404);
    });
    const api = {
      getSnapshot: vi.fn(async () => initial),
      updateCompactSnapshot,
    } satisfies ProRoomPlaylistStateApi;
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    await expect(manager.updateMetadata(A, { title: 'Changed title' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      status: 404,
    });

    expect(updateCompactSnapshot).toHaveBeenCalledOnce();
  });

  it('projects every accepted authoritative snapshot through the injected sink', async () => {
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [youtube(A), r2(B, 'asset_00000000001')],
    });
    const { api } = updatingApi(initial);
    const sink = vi.fn();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink,
      ...factories(),
    });

    await manager.acceptSnapshot(initial);

    expect(sink).toHaveBeenCalledOnce();
    expect(sink.mock.calls[0]![0].playlist).toEqual([
      expect.objectContaining({ queueItemId: A, type: 'youtube', videoId: 'dQw4w9WgXcQ' }),
      expect.objectContaining({ queueItemId: B, type: 'file', videoId: null }),
    ]);
    expect(sink.mock.calls[0]![0].playlist[1]).not.toHaveProperty('file');
  });

  it('retries the same authoritative snapshot when its projection sink fails once', async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [youtube(A)] });
    const { api } = updatingApi(initial);
    const sinkFailure = new Error('projection-temporarily-unavailable');
    const sink = vi.fn().mockRejectedValueOnce(sinkFailure).mockResolvedValueOnce(undefined);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink,
      ...factories(),
    });

    await expect(manager.acceptSnapshot(initial)).rejects.toBe(sinkFailure);
    expect(manager.snapshot).toBeNull();

    await expect(manager.acceptSnapshot(initial)).resolves.toEqual(initial);
    expect(sink).toHaveBeenCalledTimes(2);
    expect(manager.snapshot).toEqual(initial);
  });

  it('appends the first YouTube row as observation-only, then requests one server selection', async () => {
    const initial = activeSnapshot();
    const { api } = updatingApi(initial);
    const requestFirstAppendSelection = vi.fn(async () => undefined);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      requestFirstAppendSelection,
      now: () => 1_000,
      ...factories([A]),
    });
    await manager.acceptSnapshot(initial);

    const accepted = await manager.addYouTube({ name: 'First video', videoId: 'dQw4w9WgXcQ' });

    expect(accepted.currentQueueItemId).toBeNull();
    expect(accepted.playback).toEqual(initial.playback);
    expect(api.updateCompactSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ currentQueueItemId: null, playback: initial.playback }),
      undefined,
    );
    expect(requestFirstAppendSelection).toHaveBeenCalledWith(
      {
        roomCode: ROOM_CODE,
        queueItemId: A,
        coordinatorEpoch: 1,
        basePlaybackRevision: 0,
        youtubeVideoId: 'dQw4w9WgXcQ',
        youtubeSubIndex: 0,
      },
      undefined,
    );
  });

  it.each(['youtube', 'file'] as const)(
    'starts an added %s row when nothing is selected in a list with tracks',
    async (kind) => {
      const initial = activeSnapshot({
        playlistRevision: 1,
        playlist: [youtube(A)],
        playback: { ...activeSnapshot().playback, revision: 4 },
      });
      const { api } = updatingApi(initial);
      const requestFirstAppendSelection = vi.fn(async () => undefined);
      const manager = new ProRoomPlaylistStateManager({
        code: ROOM_CODE,
        api,
        mediaTransfer: mediaTransfer(),
        sink: vi.fn(),
        requestFirstAppendSelection,
        ...factories([B]),
      });
      await manager.acceptSnapshot(initial);

      if (kind === 'youtube') await manager.addYouTube({ name: 'Added', videoId: 'bbbbbbbbbbb' });
      else {
        await manager.addLocalFiles([
          { file: new File(['one'], 'one.flac', { type: 'audio/flac' }) },
        ]);
      }

      expect(requestFirstAppendSelection).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          queueItemId: B,
          basePlaybackRevision: 4,
          youtubeVideoId: kind === 'youtube' ? 'bbbbbbbbbbb' : null,
        }),
        undefined,
      );
    },
  );

  it('only adds a row while a track is selected', async () => {
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [youtube(A)],
      currentQueueItemId: A,
      playback: {
        ...activeSnapshot().playback,
        revision: 1,
        state: 'paused',
        queueItemId: A,
        youtubeVideoId: 'dQw4w9WgXcQ',
        youtubeSubIndex: 0,
      },
    });
    const { api } = updatingApi(initial);
    const requestFirstAppendSelection = vi.fn(async () => undefined);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      requestFirstAppendSelection,
      ...factories([B]),
    });
    await manager.acceptSnapshot(initial);

    await manager.addYouTube({ name: 'Added', videoId: 'bbbbbbbbbbb' });

    expect(requestFirstAppendSelection).not.toHaveBeenCalled();
  });

  it('keeps the accepted first R2 row when its follow-up selection fails', async () => {
    const initial = activeSnapshot();
    const { api } = updatingApi(initial);
    const selectionFailure = new ProRoomApiError('PLAYBACK_REVISION_CONFLICT', 409);
    const requestFirstAppendSelection = vi.fn(async () => {
      throw selectionFailure;
    });
    const reportFirstAppendSelectionError = vi.fn();
    const media = mediaTransfer();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      requestFirstAppendSelection,
      reportFirstAppendSelectionError,
      ...factories([A]),
    });
    await manager.acceptSnapshot(initial);

    const accepted = await manager.addLocalFiles([
      { file: new File(['one'], 'one.flac', { type: 'audio/flac' }) },
    ]);

    expect(accepted.playlist[0]?.source).toEqual(asset('asset_00000000001'));
    expect(media.deleteAsset).not.toHaveBeenCalled();
    expect(reportFirstAppendSelectionError).toHaveBeenCalledWith({
      request: {
        roomCode: ROOM_CODE,
        queueItemId: A,
        coordinatorEpoch: 1,
        basePlaybackRevision: 0,
        youtubeVideoId: null,
        youtubeSubIndex: null,
      },
      error: selectionFailure,
    });
  });

  it('persists a complete YouTube manifest on a new playlist row', async () => {
    const initial = activeSnapshot();
    const { api } = updatingApi(initial);
    const requestFirstAppendSelection = vi.fn(async () => undefined);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      requestFirstAppendSelection,
      ...factories([A]),
    });
    await manager.acceptSnapshot(initial);

    const accepted = await manager.addYouTube({
      name: 'Playlist',
      videoId: 'aaaaaaaaaaa',
      playlistId: 'PL1234567890',
      videoIds: ['dQw4w9WgXcQ', 'aaaaaaaaaaa', 'dQw4w9WgXcQ'],
    });

    expect(accepted.playlist[0]?.source).toEqual({
      kind: 'youtube',
      videoId: 'aaaaaaaaaaa',
      playlistId: 'PL1234567890',
      videoIds: ['dQw4w9WgXcQ', 'aaaaaaaaaaa', 'dQw4w9WgXcQ'],
    });
    expect(accepted.playback).toEqual(initial.playback);
    expect(requestFirstAppendSelection).toHaveBeenCalledWith(
      expect.objectContaining({
        queueItemId: A,
        youtubeVideoId: 'aaaaaaaaaaa',
        youtubeSubIndex: 1,
      }),
      undefined,
    );
  });

  it('upgrades one matching legacy YouTube source and never overwrites a manifest', async () => {
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [
        {
          ...youtube(A),
          source: {
            kind: 'youtube',
            videoId: 'dQw4w9WgXcQ',
            playlistId: 'PL1234567890',
          },
        },
      ],
    });
    const { api } = updatingApi(initial);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    const upgraded = await manager.updateYouTubeManifest(A, {
      playlistId: 'PL1234567890',
      videoId: 'dQw4w9WgXcQ',
      videoIds: ['dQw4w9WgXcQ', 'aaaaaaaaaaa'],
    });
    expect(upgraded.playlist[0]?.source).toMatchObject({
      videoIds: ['dQw4w9WgXcQ', 'aaaaaaaaaaa'],
    });
    expect(api.updateCompactSnapshot).toHaveBeenCalledOnce();

    const unchanged = await manager.updateYouTubeManifest(A, {
      playlistId: 'PL1234567890',
      videoId: 'dQw4w9WgXcQ',
      videoIds: ['dQw4w9WgXcQ', 'bbbbbbbbbbb'],
    });
    expect(unchanged.playlist[0]?.source).toEqual(upgraded.playlist[0]?.source);
    expect(api.updateCompactSnapshot).toHaveBeenCalledOnce();
  });

  it('drops a stale manifest upgrade after a CAS refresh replaces the source identity', async () => {
    const legacy = activeSnapshot({
      playlistRevision: 1,
      playlist: [
        {
          ...youtube(A),
          source: {
            kind: 'youtube',
            videoId: 'dQw4w9WgXcQ',
            playlistId: 'PL1234567890',
          },
        },
      ],
    });
    const replaced = activeSnapshot({
      ...legacy,
      revision: 2,
      playlistRevision: 2,
      playlist: [
        {
          ...youtube(A, 'bbbbbbbbbbb'),
          source: {
            kind: 'youtube',
            videoId: 'bbbbbbbbbbb',
            playlistId: 'PL_OTHER',
          },
        },
      ],
    });
    const updateCompactSnapshot = vi.fn(async () => {
      throw new ProRoomApiError('REVISION_CONFLICT', 409);
    });
    const api = {
      getSnapshot: vi.fn(async () => replaced),
      updateCompactSnapshot,
    } satisfies ProRoomPlaylistStateApi;
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(legacy);

    const accepted = await manager.updateYouTubeManifest(A, {
      playlistId: 'PL1234567890',
      videoId: 'dQw4w9WgXcQ',
      videoIds: ['dQw4w9WgXcQ', 'aaaaaaaaaaa'],
    });

    expect(accepted.playlist[0]?.source).toEqual(replaced.playlist[0]?.source);
    expect(updateCompactSnapshot).toHaveBeenCalledOnce();
    expect(api.getSnapshot).toHaveBeenCalledOnce();
  });

  it('appends uploaded files without forging selection and asks to start the first R2 row', async () => {
    const initial = activeSnapshot();
    const { api } = updatingApi(initial);
    const requestFirstAppendSelection = vi.fn(async () => undefined);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      requestFirstAppendSelection,
      now: () => 2_000,
      ...factories([A, B]),
    });
    await manager.acceptSnapshot(initial);

    const accepted = await manager.addLocalFiles([
      { file: new File(['one'], 'one.flac', { type: 'audio/flac' }) },
      { file: new File(['two'], 'two.flac', { type: 'audio/flac' }) },
    ]);

    expect(accepted.playlist.map((item) => item.queueItemId)).toEqual([A, B]);
    expect(accepted.currentQueueItemId).toBeNull();
    expect(accepted.playback).toEqual(initial.playback);
    // The first request starts nothing here, so the room is silent for the second
    // file too. In a room, the start under way drops the second request.
    expect(requestFirstAppendSelection).toHaveBeenCalledTimes(2);
    expect(requestFirstAppendSelection).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        queueItemId: A,
        basePlaybackRevision: 0,
        youtubeVideoId: null,
        youtubeSubIndex: null,
      }),
      undefined,
    );
  });

  it('does not steal the first selection when a concurrent append wins the CAS race', async () => {
    const initial = activeSnapshot();
    const remote = activeSnapshot({
      revision: 2,
      playlistRevision: 1,
      playlist: [youtube(A)],
      currentQueueItemId: A,
      playback: {
        coordinatorEpoch: 1,
        revision: 1,
        state: 'paused',
        queueItemId: A,
        positionSeconds: 0,
        youtubeVideoId: 'dQw4w9WgXcQ',
        youtubeSubIndex: 0,
        updatedAtMs: 10,
      },
    });
    let calls = 0;
    const requestFirstAppendSelection = vi.fn(async () => undefined);
    const api = {
      getSnapshot: vi.fn(async () => remote),
      updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) => {
        calls += 1;
        if (calls === 1) throw new ProRoomApiError('REVISION_CONFLICT', 409);
        return activeSnapshot({
          ...remote,
          revision: 3,
          playlistRevision: 2,
          playlist: applyCompactPlaylist(remote, input),
          currentQueueItemId: input.currentQueueItemId,
          playback: input.playback,
        });
      }),
    } satisfies ProRoomPlaylistStateApi;
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      requestFirstAppendSelection,
      ...factories([B]),
    });
    await manager.acceptSnapshot(initial);

    const accepted = await manager.addYouTube({
      name: 'Concurrent second',
      videoId: 'bbbbbbbbbbb',
    });

    expect(accepted.playlist.map((item) => item.queueItemId)).toEqual([A, B]);
    expect(accepted.currentQueueItemId).toBe(A);
    expect(accepted.playback).toEqual(remote.playback);
    expect(requestFirstAppendSelection).not.toHaveBeenCalled();
  });

  it('still asks to start its row when another unselected append wins the CAS race', async () => {
    const initial = activeSnapshot();
    const remote = activeSnapshot({
      revision: 2,
      playlistRevision: 1,
      playlist: [youtube(A)],
    });
    let calls = 0;
    const api = {
      getSnapshot: vi.fn(async () => remote),
      updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) => {
        calls += 1;
        if (calls === 1) throw new ProRoomApiError('REVISION_CONFLICT', 409);
        return activeSnapshot({
          ...remote,
          revision: 3,
          playlistRevision: 2,
          playlist: applyCompactPlaylist(remote, input),
          currentQueueItemId: input.currentQueueItemId,
          playback: input.playback,
        });
      }),
    } satisfies ProRoomPlaylistStateApi;
    const requestFirstAppendSelection = vi.fn(async () => undefined);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      requestFirstAppendSelection,
      ...factories([B]),
    });
    await manager.acceptSnapshot(initial);

    const accepted = await manager.addYouTube({
      name: 'Concurrent second',
      videoId: 'bbbbbbbbbbb',
    });

    expect(accepted.playlist.map((item) => item.queueItemId)).toEqual([A, B]);
    expect(accepted.currentQueueItemId).toBeNull();
    expect(accepted.playback).toEqual(remote.playback);
    // The other member may not be allowed to start a track. When both ask, the
    // playback revision leaves the room with one start.
    expect(requestFirstAppendSelection).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ queueItemId: B, basePlaybackRevision: 0 }),
      undefined,
    );
  });

  it('refreshes and rebases once on a CAS conflict with a fresh key for the changed body', async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [youtube(A)] });
    const remote = activeSnapshot({
      revision: 2,
      playlistRevision: 2,
      playlist: [youtube(A), youtube(C, 'aaaaaaaaaaa', 'remote')],
    });
    const requests: UpdateProRoomCompactSnapshotInput[] = [];
    const api = {
      getSnapshot: vi.fn(async () => remote),
      updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) => {
        requests.push(input);
        if (requests.length === 1) throw new ProRoomApiError('REVISION_CONFLICT', 409);
        return activeSnapshot({
          ...remote,
          revision: 3,
          playlistRevision: 3,
          playlist: applyCompactPlaylist(remote, input),
          currentQueueItemId: input.currentQueueItemId,
          playback: input.playback,
        });
      }),
    } satisfies ProRoomPlaylistStateApi;
    const sink = vi.fn();
    const generated = factories([D]);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink,
      ...generated,
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.addYouTube({
      queueItemId: B,
      name: 'local',
      videoId: 'bbbbbbbbbbb',
    });

    expect(api.getSnapshot).toHaveBeenCalledOnce();
    expect(requests).toHaveLength(2);
    expect(requests[0]!.baseRevision).toBe(1);
    expect(requests[0]!.playlistOrder).toEqual([A, B]);
    expect(requests[1]!.baseRevision).toBe(2);
    expect(requests[1]!.playlistOrder).toEqual([A, C, B]);
    expect(requests[1]!.idempotencyKey).not.toBe(requests[0]!.idempotencyKey);
    expect(result.playlist.map((item) => item.queueItemId)).toEqual([A, C, B]);
    // Appending alone intentionally does not invent a playback transition;
    // the server authority selects/starts media separately.
    expect(result.currentQueueItemId).toBeNull();
    expect(result.playback.state).toBe('idle');
    expect(generated.createQueueItemId).not.toHaveBeenCalled();
    expect(sink).toHaveBeenCalledTimes(3);
  });

  it('commits an edit that loses several races against people who join', async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [youtube(A), youtube(B)] });
    const { api, current, race } = racingApi(initial, 4);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories([C]),
    });
    await manager.acceptSnapshot(initial);

    await manager.remove(A);
    expect(api.updateCompactSnapshot).toHaveBeenCalledTimes(5);
    expect(current().playlist.map((item) => item.queueItemId)).toEqual([B]);

    race(4);
    await manager.addYouTube({ name: 'local', videoId: 'bbbbbbbbbbb' });
    expect(current().playlist.map((item) => item.queueItemId)).toEqual([B, C]);
  });

  it('stops an edit that waits for its next attempt when its authority ends', async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [youtube(A)] });
    const { api } = racingApi(initial, 0);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    const lifetime = new AbortController();
    api.updateCompactSnapshot.mockImplementation(async () => {
      if (api.updateCompactSnapshot.mock.calls.length === 2) setTimeout(() => lifetime.abort(), 1);
      throw new ProRoomApiError('REVISION_CONFLICT', 409);
    });
    api.getSnapshot.mockImplementation(async () =>
      activeSnapshot({ ...initial, revision: api.getSnapshot.mock.calls.length + 1 }),
    );
    await expect(manager.remove(A, { signal: lifetime.signal })).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_ABORTED',
    });
    expect(api.updateCompactSnapshot).toHaveBeenCalledTimes(2);
  });

  it('gives up after a bounded number of conflicting attempts', async () => {
    const initial = activeSnapshot();
    let revision = 1;
    const api = {
      getSnapshot: vi.fn(async () => activeSnapshot({ revision: ++revision })),
      updateCompactSnapshot: vi.fn(async () => {
        throw new ProRoomApiError('REVISION_CONFLICT', 409);
      }),
    } satisfies ProRoomPlaylistStateApi;
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories([A]),
    });
    await manager.acceptSnapshot(initial);

    await expect(
      manager.addYouTube({ name: 'local', videoId: 'bbbbbbbbbbb' }),
    ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    expect(api.updateCompactSnapshot).toHaveBeenCalledTimes(6);
    expect(api.getSnapshot).toHaveBeenCalledTimes(5);
  });

  it('uploads local files sequentially and only persists canonical R2 rows', async () => {
    const events: string[] = [];
    const initial = activeSnapshot();
    const { api } = updatingApi(initial, events);
    const sources = [asset('asset_00000000001'), asset('asset_00000000002')];
    const media = mediaTransfer({
      upload: vi.fn(async (input) => {
        events.push(`upload:${input.file.name}`);
        return {
          asset: sources.shift()!,
          quota: {
            limitBytes: PRO_ROOM_QUOTA_BYTES,
            perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
            usedBytes: 4,
            reservedBytes: 0,
          },
        };
      }),
    });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories([A, B]),
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.addLocalFiles([
      { file: new File(['aaaa'], 'one.flac', { type: 'audio/flac' }) },
      { file: new File(['bbbb'], 'two.flac', { type: 'audio/flac' }) },
    ]);

    expect(events).toEqual([
      'upload:one.flac',
      'update:one.flac',
      'upload:two.flac',
      'update:two.flac',
    ]);
    expect(result.playlist.map((item) => item.source)).toEqual([
      asset('asset_00000000001'),
      asset('asset_00000000002'),
    ]);
    expect(api.updateCompactSnapshot).toHaveBeenCalledTimes(2);
    expect(media.deleteAsset).not.toHaveBeenCalled();
  });

  it('best-effort deletes an uploaded asset if its playlist append fails', async () => {
    const initial = activeSnapshot();
    const originalFailure = new Error('connection-lost-after-request');
    const cleanupFailure = new ProRoomApiError('ASSET_IN_USE', 409);
    const api = {
      getSnapshot: vi.fn(async () => initial),
      updateCompactSnapshot: vi.fn(async () => {
        throw originalFailure;
      }),
    } satisfies ProRoomPlaylistStateApi;
    const media = mediaTransfer({
      deleteAsset: vi.fn(async () => {
        throw cleanupFailure;
      }),
    });
    const reportMediaCleanupError = vi.fn();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      reportMediaCleanupError,
      ...factories([A]),
    });
    await manager.acceptSnapshot(initial);

    await expect(manager.addLocalFiles([{ file: new File(['aaaa'], 'one.flac') }])).rejects.toBe(
      originalFailure,
    );
    expect(media.deleteAsset).toHaveBeenCalledWith({
      code: ROOM_CODE,
      assetId: 'asset_00000000001',
    });
    expect(reportMediaCleanupError).toHaveBeenCalledWith({
      reason: 'uploaded-orphan',
      assetId: 'asset_00000000001',
      error: cleanupFailure,
    });
  });

  it('reconciles an ambiguously committed append without deleting its canonical asset', async () => {
    const initial = activeSnapshot();
    let server = initial;
    const responseLost = new Error('connection-lost-after-commit');
    const api = {
      getSnapshot: vi.fn(async () => server),
      updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) => {
        server = activeSnapshot({
          ...server,
          revision: server.revision + 1,
          playlistRevision: server.playlistRevision + 1,
          playlist: applyCompactPlaylist(server, input),
          currentQueueItemId: input.currentQueueItemId,
          playback: input.playback,
        });
        throw responseLost;
      }),
    } satisfies ProRoomPlaylistStateApi;
    const media = mediaTransfer();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.addLocalFile({
      queueItemId: A,
      file: new File(['aaaa'], 'one.flac', { type: 'audio/flac' }),
    });

    expect(result.queueItemId).toBe(A);
    expect(result.snapshot.playlist).toEqual([
      expect.objectContaining({
        queueItemId: A,
        name: 'one.flac',
        source: asset('asset_00000000001'),
      }),
    ]);
    expect(api.getSnapshot).toHaveBeenCalledOnce();
    expect(media.deleteAsset).not.toHaveBeenCalled();
  });

  it('refreshes a failed upload retry and reuses an already committed queue identity', async () => {
    const initial = activeSnapshot();
    const committed = activeSnapshot({
      revision: 2,
      playlistRevision: 1,
      playlist: [r2(A, 'asset_00000000001', 'one.flac')],
    });
    const api = {
      getSnapshot: vi.fn(async () => committed),
      updateCompactSnapshot: vi.fn(),
    } satisfies ProRoomPlaylistStateApi;
    const media = mediaTransfer();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.addLocalFile(
      {
        queueItemId: A,
        file: new File(['aaaa'], 'one.flac', { type: 'audio/flac' }),
      },
      { refreshBeforeUpload: true },
    );

    expect(result.queueItemId).toBe(A);
    expect(result.snapshot.playlist[0]?.queueItemId).toBe(A);
    expect(media.upload).not.toHaveBeenCalled();
    expect(api.updateCompactSnapshot).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'retains an uploaded asset across an ambiguous append and reconciles its exact identity (committed=%s)',
    async (committed) => {
      const initial = activeSnapshot();
      let server = initial;
      const responseLost = new Error('append response lost');
      let appendAttempts = 0;
      const api = {
        getSnapshot: vi
          .fn()
          .mockRejectedValueOnce(new Error('snapshot unavailable'))
          .mockImplementation(async () => server),
        updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) => {
          appendAttempts += 1;
          if (committed || appendAttempts > 1) {
            server = activeSnapshot({
              ...server,
              revision: server.revision + 1,
              playlistRevision: server.playlistRevision + 1,
              playlist: applyCompactPlaylist(server, input),
              currentQueueItemId: input.currentQueueItemId,
              playback: input.playback,
            });
          }
          if (appendAttempts === 1) throw responseLost;
          return server;
        }),
      } satisfies ProRoomPlaylistStateApi;
      const file = new File(['aaaa'], 'one.flac', { type: 'audio/flac' });
      const ready = { asset: asset('asset_00000000001'), quota: initial.quota };
      const retryState: ProRoomLocalFileRetryState = { media: {} };
      const media = mediaTransfer({
        upload: vi.fn(async (input) => {
          expect(input.retryState).toBe(retryState.media);
          retryState.media.completion ??= {
            file,
            sha256: undefined,
            input: {
              code: ROOM_CODE,
              assetId: ready.asset.assetId,
              idempotencyKey: 'complete-key-0001',
            },
            expectedSource: ready.asset,
            result: ready,
          };
          return ready;
        }),
      });
      const manager = new ProRoomPlaylistStateManager({
        code: ROOM_CODE,
        api,
        mediaTransfer: media,
        sink: vi.fn(),
        ...factories(),
      });
      await manager.acceptSnapshot(initial);
      const input = { queueItemId: A, file, retryState };
      await expect(manager.addLocalFile(input)).rejects.toBe(responseLost);
      expect(media.deleteAsset).not.toHaveBeenCalled();

      // Another administrator may rename an already committed row while the
      // uploader is waiting to retry its lost append response.
      if (committed) {
        server = activeSnapshot({
          ...server,
          playlist: server.playlist.map((item) => ({ ...item, name: 'Renamed track' })),
        });
      }

      const result = await manager.addLocalFile(input, { refreshBeforeUpload: true });
      expect(result.snapshot.playlist).toHaveLength(1);
      expect(result.snapshot.playlist[0]).toMatchObject({ queueItemId: A, source: ready.asset });
      expect(media.upload).toHaveBeenCalledTimes(committed ? 1 : 2);
      expect(api.updateCompactSnapshot).toHaveBeenCalledTimes(committed ? 1 : 2);
      expect(media.deleteAsset).not.toHaveBeenCalled();
    },
  );

  it('rejects a different canonical asset with the same queue id/name during a retained upload retry', async () => {
    const file = new File(['aaaa'], 'one.flac', { type: 'audio/flac' });
    const initial = activeSnapshot();
    const retryState: ProRoomLocalFileRetryState = {
      media: {
        completion: {
          file,
          sha256: undefined,
          input: {
            code: ROOM_CODE,
            assetId: 'asset_00000000001',
            idempotencyKey: 'complete-key-0001',
          },
          expectedSource: asset('asset_00000000001'),
        },
      },
    };
    const api = {
      getSnapshot: vi.fn(async () =>
        activeSnapshot({
          revision: 2,
          playlistRevision: 1,
          playlist: [r2(A, 'asset_00000000002', 'one.flac')],
        }),
      ),
      updateCompactSnapshot: vi.fn(),
    } satisfies ProRoomPlaylistStateApi;
    const media = mediaTransfer();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    await expect(
      manager.addLocalFile({ queueItemId: A, file, retryState }, { refreshBeforeUpload: true }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_QUEUE_ITEM_COLLISION' });
    expect(media.upload).not.toHaveBeenCalled();
    expect(api.updateCompactSnapshot).not.toHaveBeenCalled();
  });

  it('removes multiple rows in one CAS, clears the current checkpoint, and frees unreferenced assets', async () => {
    const assetOne = 'asset_00000000001';
    const assetTwo = 'asset_00000000002';
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [r2(A, assetOne), youtube(B), r2(C, assetTwo)],
      currentQueueItemId: A,
      playback: {
        coordinatorEpoch: 1,
        revision: 9,
        state: 'playing',
        queueItemId: A,
        positionSeconds: 42,
        youtubeVideoId: null,
        youtubeSubIndex: null,
        updatedAtMs: 99,
      },
    });
    const { api } = updatingApi(initial);
    const cleanupFailure = new Error('cleanup-temporarily-unavailable');
    const media = mediaTransfer({
      deleteAsset: vi.fn(async ({ assetId }) => {
        if (assetId === assetTwo) throw cleanupFailure;
      }),
    });
    const reportMediaCleanupError = vi.fn();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      reportMediaCleanupError,
      now: () => 1_234,
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.removeMany([A, C]);

    expect(api.updateCompactSnapshot).toHaveBeenCalledOnce();
    const request = api.updateCompactSnapshot.mock.calls[0]![0];
    expect(request.playlistOrder).toEqual([B]);
    expect(request.upserts).toEqual([]);
    expect(request.currentQueueItemId).toBeNull();
    expect(request.playback).toEqual({
      coordinatorEpoch: 1,
      revision: 10,
      state: 'idle',
      queueItemId: null,
      positionSeconds: 0,
      youtubeVideoId: null,
      youtubeSubIndex: null,
      updatedAtMs: 1_234,
    });
    expect(media.deleteAsset).toHaveBeenCalledTimes(2);
    expect(reportMediaCleanupError).toHaveBeenCalledWith({
      reason: 'removed-unreferenced',
      assetId: assetTwo,
      error: cleanupFailure,
    });
    expect(result.playlist.map((item) => item.queueItemId)).toEqual([B]);
  });

  it('does not delete a shared R2 asset while a surviving row still references it', async () => {
    const sharedAsset = 'asset_00000000001';
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [r2(A, sharedAsset, 'first.flac'), r2(B, sharedAsset, 'second.flac')],
    });
    const { api } = updatingApi(initial);
    const media = mediaTransfer();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    await manager.remove(A);

    expect(media.deleteAsset).not.toHaveBeenCalled();
  });

  it('reorders without altering the authoritative playback checkpoint', async () => {
    const playback = {
      coordinatorEpoch: 1,
      revision: 5,
      state: 'paused' as const,
      queueItemId: A,
      positionSeconds: 12.5,
      youtubeVideoId: 'dQw4w9WgXcQ',
      youtubeSubIndex: 0,
      updatedAtMs: 90,
    };
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [youtube(A), youtube(B)],
      currentQueueItemId: A,
      playback,
    });
    const { api } = updatingApi(initial);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    await manager.reorder(B, [B, A]);

    const request = api.updateCompactSnapshot.mock.calls[0]![0];
    expect(request.playlistOrder).toEqual([B, A]);
    expect(request.currentQueueItemId).toBe(A);
    expect(request.playback).toEqual(playback);
  });

  it('refreshes a member manager that trails the relayed playlist before reordering', async () => {
    const initial = activeSnapshot({
      revision: 1,
      playlistRevision: 1,
      playlist: [youtube(A), youtube(B)],
    });
    const relayed = activeSnapshot({
      revision: 2,
      playlistRevision: 2,
      playlist: [youtube(A), youtube(B), youtube(C)],
    });
    const api = {
      getSnapshot: vi.fn(async () => relayed),
      updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) =>
        activeSnapshot({
          ...relayed,
          revision: 3,
          playlistRevision: 3,
          playlist: applyCompactPlaylist(relayed, input),
          currentQueueItemId: input.currentQueueItemId,
          playback: input.playback,
        }),
      ),
    } satisfies ProRoomPlaylistStateApi;
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    const accepted = await manager.reorder(B, [B, A, C], { baseRevision: relayed.revision });

    expect(api.getSnapshot).toHaveBeenCalledOnce();
    expect(api.updateCompactSnapshot).toHaveBeenCalledOnce();
    expect(api.updateCompactSnapshot.mock.calls[0]![0]).toMatchObject({
      baseRevision: relayed.revision,
      playlistOrder: [B, A, C],
      upserts: [],
    });
    expect(accepted.playlist.map((item) => item.queueItemId)).toEqual([B, A, C]);
  });

  it('does not refresh when only the manager room clock is ahead of the queue view', async () => {
    const initial = activeSnapshot({
      revision: 3,
      playlistRevision: 1,
      playlist: [youtube(A), youtube(B)],
    });
    const { api } = updatingApi(initial);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    await manager.reorder(B, [B, A], { baseRevision: 2 });

    expect(api.getSnapshot).not.toHaveBeenCalled();
    expect(api.updateCompactSnapshot).toHaveBeenCalledOnce();
    expect(api.updateCompactSnapshot.mock.calls[0]![0].baseRevision).toBe(initial.revision);
  });

  it('rebases a trailing manager reorder over a concurrent appended row', async () => {
    const initial = activeSnapshot({
      revision: 1,
      playlistRevision: 1,
      playlist: [youtube(A), youtube(B)],
    });
    const concurrent = activeSnapshot({
      revision: 3,
      playlistRevision: 3,
      playlist: [youtube(A), youtube(B), youtube(C), youtube(D)],
    });
    const api = {
      getSnapshot: vi.fn(async () => concurrent),
      updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) =>
        activeSnapshot({
          ...concurrent,
          revision: 4,
          playlistRevision: 4,
          playlist: applyCompactPlaylist(concurrent, input),
          currentQueueItemId: input.currentQueueItemId,
          playback: input.playback,
        }),
      ),
    } satisfies ProRoomPlaylistStateApi;
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    const accepted = await manager.reorder(B, [B, A, C], { baseRevision: 2 });

    expect(api.getSnapshot).toHaveBeenCalledOnce();
    expect(api.updateCompactSnapshot.mock.calls[0]![0].playlistOrder).toEqual([B, A, C, D]);
    expect(accepted.playlist.map((item) => item.queueItemId)).toEqual([B, A, C, D]);
  });

  describe('moves of two people at the same time', () => {
    const order = (snapshot: ProRoomSnapshot) => snapshot.playlist.map((item) => item.queueItemId);

    /** The server has `remote`; this device still has A B C D. */
    async function behind(remote: readonly string[]) {
      const initial = activeSnapshot({
        revision: 1,
        playlistRevision: 1,
        playlist: [youtube(A), youtube(B), youtube(C), youtube(D)],
      });
      let server = activeSnapshot({
        revision: 2,
        playlistRevision: 2,
        playlist: remote.map((queueItemId) => youtube(queueItemId)),
      });
      const api = {
        getSnapshot: vi.fn(async () => server),
        updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) => {
          if (input.baseRevision !== server.revision) {
            throw Object.assign(new Error('conflict'), { status: 409, code: 'REVISION_CONFLICT' });
          }
          server = activeSnapshot({
            ...server,
            revision: server.revision + 1,
            playlistRevision: server.playlistRevision + 1,
            playlist: applyCompactPlaylist(server, input),
          });
          return server;
        }),
      } satisfies ProRoomPlaylistStateApi;
      const manager = new ProRoomPlaylistStateManager({
        code: ROOM_CODE,
        api,
        mediaTransfer: mediaTransfer(),
        sink: vi.fn(),
        ...factories(),
      });
      await manager.acceptSnapshot(initial);
      return { manager, api };
    }

    it.each([
      ['C above B', C, [A, C, B, D], [D, A, B, C], [D, A, C, B]],
      ['B below C, whose next row went to the top', B, [A, C, B, D], [D, A, B, C], [D, A, C, B]],
      ['A to the end', A, [B, C, D, A], [B, A, C, D], [B, C, D, A]],
      ['C above B, which is gone', C, [A, C, B, D], [A, C, D], [A, C, D]],
      ['a row that is gone', C, [C, A, B, D], [B, A, D], [B, A, D]],
    ])('keeps the other move under %s', async (_name, moved, dropped, remote, expected) => {
      const { manager } = await behind(remote);
      expect(order(await manager.reorder(moved, dropped))).toEqual(expected);
      expect(manager.hasPendingMoves).toBe(false);
    });

    it('carries an earlier drop whose request failed with the next one', async () => {
      const { manager, api } = await behind([A, B, C, D]);
      api.updateCompactSnapshot.mockRejectedValueOnce(new Error('network down'));
      const first = manager.reorder(D, [D, A, B, C]);
      const second = manager.reorder(C, [D, A, C, B]);
      await expect(first).rejects.toThrow('network down');
      expect(manager.applyPendingMoves([A, B, C, D])).toEqual([D, A, C, B]);
      expect(order(await second)).toEqual([D, A, C, B]);
      expect(manager.applyPendingMoves([A, B, C, D])).toEqual([A, B, C, D]);
    });

    it('drops every move once the newest one failed', async () => {
      const { manager, api } = await behind([A, B, C, D]);
      api.updateCompactSnapshot.mockRejectedValue(new Error('network down'));
      const drops = [manager.reorder(D, [D, A, B, C]), manager.reorder(C, [D, A, C, B])];
      await Promise.allSettled(drops);
      expect(manager.hasPendingMoves).toBe(false);
    });
  });

  it('updates metadata by queue identity without changing source or playback state', async () => {
    const playback = {
      coordinatorEpoch: 1,
      revision: 5,
      state: 'paused' as const,
      queueItemId: A,
      positionSeconds: 12.5,
      youtubeVideoId: 'dQw4w9WgXcQ',
      youtubeSubIndex: 0,
      updatedAtMs: 90,
    };
    const original = {
      ...youtube(A),
      title: 'Old title',
      artist: 'Old artist',
      thumbnail: 'https://example.test/old.jpg',
    };
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [original],
      currentQueueItemId: A,
      playback,
    });
    const { api } = updatingApi(initial);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.updateMetadata(A, {
      name: 'Renamed',
      title: 'New title',
      artist: null,
    });

    expect(result.playlist[0]).toEqual({
      queueItemId: A,
      name: 'Renamed',
      title: 'New title',
      thumbnail: 'https://example.test/old.jpg',
      source: original.source,
    });
    expect(result.currentQueueItemId).toBe(A);
    expect(result.playback).toEqual(playback);
  });

  it('updates the current queue anchor and advances playback once in the current room incarnation', async () => {
    const basePresence = activeSnapshot().presence;
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [youtube(A), youtube(B)],
      playback: {
        coordinatorEpoch: 3,
        revision: 4,
        state: 'idle',
        queueItemId: null,
        positionSeconds: 0,
        youtubeVideoId: null,
        youtubeSubIndex: null,
        updatedAtMs: 100,
      },
      presence: { ...basePresence, coordinatorEpoch: 3 },
    });
    const { api } = updatingApi(initial);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      now: () => 500,
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.updatePlayback({
      state: 'playing',
      queueItemId: B,
      positionSeconds: 12.5,
      youtubeVideoId: 'aaaaaaaaaaa',
      youtubeSubIndex: 3,
    });

    expect(api.updateCompactSnapshot).toHaveBeenCalledOnce();
    const request = api.updateCompactSnapshot.mock.calls[0]![0];
    expect(request.playlistOrder).toBeNull();
    expect(request.upserts).toEqual([]);
    expect(request.currentQueueItemId).toBe(B);
    expect(request.playback).toEqual({
      coordinatorEpoch: 3,
      revision: 5,
      state: 'playing',
      queueItemId: B,
      positionSeconds: 12.5,
      youtubeVideoId: 'aaaaaaaaaaa',
      youtubeSubIndex: 3,
      updatedAtMs: 500,
    });
    expect(result.currentQueueItemId).toBe(B);
    expect(result.playback).toEqual(request.playback);
  });

  it('treats a timestamp-only playback update as a no-op', async () => {
    const playback = {
      coordinatorEpoch: 1,
      revision: Number.MAX_SAFE_INTEGER,
      state: 'playing' as const,
      queueItemId: A,
      positionSeconds: 12.5,
      youtubeVideoId: 'dQw4w9WgXcQ',
      youtubeSubIndex: 0,
      updatedAtMs: 90,
    };
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [youtube(A)],
      currentQueueItemId: A,
      playback,
    });
    const { api } = updatingApi(initial);
    const now = vi.fn(() => 1_000);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      now,
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.updatePlayback({
      state: 'playing',
      queueItemId: A,
      positionSeconds: 12.5,
      updatedAtMs: 999,
    });

    expect(result.playback).toEqual(playback);
    expect(api.updateCompactSnapshot).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
  });

  it('clears playback atomically and never moves updatedAt backwards', async () => {
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [youtube(A)],
      currentQueueItemId: A,
      playback: {
        coordinatorEpoch: 1,
        revision: 5,
        state: 'paused',
        queueItemId: A,
        positionSeconds: 8,
        youtubeVideoId: 'dQw4w9WgXcQ',
        youtubeSubIndex: 0,
        updatedAtMs: 900,
      },
    });
    const { api } = updatingApi(initial);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      now: () => 5_000,
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.updatePlayback({
      state: 'idle',
      queueItemId: null,
      positionSeconds: 0,
      updatedAtMs: 100,
    });

    expect(result.currentQueueItemId).toBeNull();
    expect(result.playback).toEqual({
      coordinatorEpoch: 1,
      revision: 6,
      state: 'idle',
      queueItemId: null,
      positionSeconds: 0,
      youtubeVideoId: null,
      youtubeSubIndex: null,
      updatedAtMs: 900,
    });
  });

  it('rebases playback revision, timestamp, and default epoch from the refreshed snapshot', async () => {
    const initial = activeSnapshot({
      playlistRevision: 1,
      playlist: [youtube(A), youtube(B)],
      currentQueueItemId: A,
      playback: {
        coordinatorEpoch: 1,
        revision: 9,
        state: 'playing',
        queueItemId: A,
        positionSeconds: 1,
        youtubeVideoId: 'dQw4w9WgXcQ',
        youtubeSubIndex: 0,
        updatedAtMs: 100,
      },
    });
    const remote = activeSnapshot({
      revision: 2,
      playlistRevision: 1,
      playlist: [youtube(A), youtube(B)],
      currentQueueItemId: A,
      playback: {
        coordinatorEpoch: 2,
        revision: 0,
        state: 'paused',
        queueItemId: A,
        positionSeconds: 3,
        youtubeVideoId: 'dQw4w9WgXcQ',
        youtubeSubIndex: 0,
        updatedAtMs: 110,
      },
      presence: {
        ...initial.presence,
        coordinatorEpoch: 2,
        revision: 2,
      },
    });
    const requests: UpdateProRoomCompactSnapshotInput[] = [];
    const api = {
      getSnapshot: vi.fn(async () => remote),
      updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) => {
        requests.push(input);
        if (requests.length === 1) throw new ProRoomApiError('REVISION_CONFLICT', 409);
        return activeSnapshot({
          ...remote,
          revision: 3,
          currentQueueItemId: input.currentQueueItemId,
          playback: input.playback,
        });
      }),
    } satisfies ProRoomPlaylistStateApi;
    const now = vi.fn().mockReturnValueOnce(120).mockReturnValueOnce(130);
    const generated = factories();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      now,
      ...generated,
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.updatePlayback({
      state: 'playing',
      queueItemId: B,
      positionSeconds: 7,
    });

    expect(requests).toHaveLength(2);
    expect(requests[0]!.playback).toMatchObject({
      coordinatorEpoch: 1,
      revision: 10,
      updatedAtMs: 120,
    });
    expect(requests[1]!.playback).toEqual({
      coordinatorEpoch: 2,
      revision: 1,
      state: 'playing',
      queueItemId: B,
      positionSeconds: 7,
      youtubeVideoId: 'dQw4w9WgXcQ',
      youtubeSubIndex: 0,
      updatedAtMs: 130,
    });
    expect(requests[1]!.idempotencyKey).not.toBe(requests[0]!.idempotencyKey);
    expect(result.playback).toEqual(requests[1]!.playback);
  });

  it('rejects inconsistent or unsafe playback checkpoints before mutation', async () => {
    const initial = activeSnapshot({ playlistRevision: 1, playlist: [youtube(A)] });
    const { api } = updatingApi(initial);
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);

    await expect(
      manager.updatePlayback({ state: 'idle', queueItemId: A, positionSeconds: 0 }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_PLAYBACK_IDLE_INVALID' });
    await expect(
      manager.updatePlayback({ state: 'idle', queueItemId: null, positionSeconds: 1 }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_PLAYBACK_IDLE_INVALID' });
    await expect(
      manager.updatePlayback({ state: 'playing', queueItemId: null, positionSeconds: 0 }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_QUEUE_ITEM_ID_INVALID' });
    await expect(
      manager.updatePlayback({ state: 'paused', queueItemId: B, positionSeconds: 0 }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_QUEUE_ITEM_NOT_FOUND' });
    for (const positionSeconds of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        manager.updatePlayback({ state: 'playing', queueItemId: A, positionSeconds }),
      ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_PLAYBACK_INVALID' });
    }
    await expect(
      manager.updatePlayback({
        state: 'playing',
        queueItemId: A,
        positionSeconds: 0,
        updatedAtMs: 1.5,
      }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_PLAYBACK_INVALID' });
    await expect(
      manager.updatePlayback({
        state: 'playing',
        queueItemId: A,
        positionSeconds: 0,
        coordinatorEpoch: Number.MAX_SAFE_INTEGER + 1,
      }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_PLAYBACK_INVALID' });
    await expect(
      manager.updatePlayback({
        state: 'playing',
        queueItemId: A,
        positionSeconds: 0,
        coordinatorEpoch: 2,
      }),
    ).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_PLAYBACK_COORDINATOR_EPOCH_MISMATCH',
    });
    expect(api.updateCompactSnapshot).not.toHaveBeenCalled();
  });

  it('enforces the 1000-row limit before upload or snapshot mutation', async () => {
    const fullPlaylist = Array.from({ length: PRO_ROOM_MAX_PLAYLIST_ITEMS }, (_, index) =>
      youtube(`00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`),
    );
    const initial = activeSnapshot({ playlistRevision: 1, playlist: fullPlaylist });
    const { api } = updatingApi(initial);
    const media = mediaTransfer();
    const createIdempotencyKey = vi.fn(() => 'idempotency-unused');
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      createIdempotencyKey,
      createQueueItemId: () => A,
    });
    await manager.acceptSnapshot(initial);

    await expect(
      manager.addLocalFiles([{ file: new File(['aaaa'], 'overflow.flac') }]),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_LIMIT_REACHED' });
    await expect(
      manager.addYouTube({ name: 'overflow', videoId: 'bbbbbbbbbbb' }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_LIMIT_REACHED' });
    expect(media.upload).not.toHaveBeenCalled();
    expect(api.updateCompactSnapshot).not.toHaveBeenCalled();
    expect(createIdempotencyKey).not.toHaveBeenCalled();
  });
});

describe('PRO room playlist slots', () => {
  function slotted(
    activeSlot: number,
    playlist: ProRoomPlaylistWireItem[],
    counts: [number, number, number],
    overrides: Partial<ProRoomSnapshot> = {},
  ): ProRoomSnapshot {
    return activeSnapshot({
      playlist,
      playlistSlots: {
        activeSlot,
        slots: counts.map((count, slot) => ({
          count: slot === activeSlot ? playlist.length : count,
          bytes: null,
        })),
      },
      ...overrides,
    });
  }

  function slotApi(initial: ProRoomSnapshot) {
    let server = initial;
    const api = {
      getSnapshot: vi.fn(async () => server),
      updateCompactSnapshot: vi.fn(async () => server),
      switchPlaylist: vi.fn(async (input: SwitchProRoomPlaylistInput) => {
        if (input.baseRevision !== server.revision) {
          throw new ProRoomApiError('REVISION_CONFLICT', 409);
        }
        server = slotted(input.slot, [], [0, 0, 0], { revision: server.revision + 1 });
        return server;
      }),
      transferPlaylistTracks: vi.fn(async (input: TransferProRoomPlaylistTracksInput) => {
        if (input.baseRevision !== server.revision) {
          throw new ProRoomApiError('REVISION_CONFLICT', 409);
        }
        const moved = new Set(input.queueItemIds);
        const playlist =
          input.mode === 'move'
            ? server.playlist.filter((item) => !moved.has(item.queueItemId))
            : server.playlist;
        server = slotted(server.playlistSlots!.activeSlot, playlist, [0, 1, 1], {
          revision: server.revision + 1,
        });
        return server;
      }),
      setServer(next: ProRoomSnapshot) {
        server = next;
      },
    };
    return api;
  }

  async function managerFor(initial: ProRoomSnapshot, api: ReturnType<typeof slotApi>) {
    const sink = vi.fn();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: mediaTransfer(),
      sink,
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    return { manager, sink };
  }

  it('switches only after the file going up landed in the playlist it was chosen for', async () => {
    const initial = slotted(0, [youtube(A)], [1, 3, 0]);
    const api = slotApi(initial);
    const upload = deferred<Awaited<ReturnType<ProRoomPlaylistMediaTransfer['upload']>>>();
    const media = mediaTransfer({ upload: vi.fn(() => upload.promise) });
    const landed: number[] = [];
    api.updateCompactSnapshot.mockImplementation(async () => {
      const server = await api.getSnapshot();
      landed.push(server.playlistSlots.activeSlot);
      const next = slotted(
        0,
        [youtube(A), { ...r2(B, 'asset_00000000001'), name: 'first.flac' }],
        [2, 3, 0],
        { revision: server.revision + 1 },
      );
      api.setServer(next);
      return next;
    });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    const adding = manager.addLocalFile({
      queueItemId: B,
      file: new File(['aaaa'], 'first.flac', { type: 'audio/flac' }),
    });
    const switching = manager.switchPlaylist(1);
    await vi.waitFor(() => expect(media.upload).toHaveBeenCalledOnce());
    await flushMicrotasks();
    expect(api.switchPlaylist).not.toHaveBeenCalled();
    upload.resolve({ asset: asset('asset_00000000001'), quota: initial.quota });
    await Promise.all([adding, switching]);
    expect(landed).toEqual([0]);
    expect(manager.snapshot?.playlistSlots.activeSlot).toBe(1);
  });

  it('switches against the local room revision and projects the reply', async () => {
    const initial = slotted(0, [youtube(A)], [1, 3, 0]);
    const api = slotApi(initial);
    const { manager, sink } = await managerFor(initial, api);

    const accepted = await manager.switchPlaylist(1);

    expect(api.switchPlaylist).toHaveBeenCalledWith(
      { code: ROOM_CODE, baseRevision: 1, slot: 1, idempotencyKey: 'idempotency-1' },
      undefined,
    );
    expect(accepted.playlistSlots?.activeSlot).toBe(1);
    expect(manager.snapshot?.revision).toBe(2);
    expect(sink).toHaveBeenCalledTimes(2);
  });

  it('treats switching to the active playlist as a no-op', async () => {
    const initial = slotted(2, [youtube(A)], [0, 0, 1]);
    const api = slotApi(initial);
    const { manager } = await managerFor(initial, api);

    await expect(manager.switchPlaylist(2)).resolves.toMatchObject({ revision: 1 });
    expect(api.switchPlaylist).not.toHaveBeenCalled();
  });

  it('refreshes once after a revision conflict and retries the switch', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const api = slotApi(initial);
    const { manager } = await managerFor(initial, api);
    api.setServer(slotted(0, [youtube(A), youtube(B)], [2, 0, 0], { revision: 5 }));

    const accepted = await manager.switchPlaylist(2);

    expect(api.getSnapshot).toHaveBeenCalledOnce();
    expect(api.switchPlaylist).toHaveBeenCalledTimes(2);
    expect(api.switchPlaylist.mock.calls[1]?.[0]).toMatchObject({ baseRevision: 5, slot: 2 });
    expect(accepted).toMatchObject({ revision: 6, playlistSlots: { activeSlot: 2 } });
  });

  it('skips the retry when the refreshed room already switched', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const api = slotApi(initial);
    const { manager } = await managerFor(initial, api);
    api.setServer(slotted(1, [], [1, 0, 0], { revision: 4 }));

    await expect(manager.switchPlaylist(1)).resolves.toMatchObject({ revision: 4 });
    expect(api.switchPlaylist).toHaveBeenCalledOnce();
  });

  it('transfers rows in active order and rebases away rows and targets that left', async () => {
    const initial = slotted(0, [youtube(A), youtube(B), youtube(C)], [3, 0, 0]);
    const api = slotApi(initial);
    const { manager } = await managerFor(initial, api);

    await manager.transferTracks([C, A], [1], 'copy');
    expect(api.transferPlaylistTracks.mock.calls[0]?.[0]).toEqual({
      code: ROOM_CODE,
      baseRevision: 1,
      queueItemIds: [A, C],
      targetSlots: [1],
      mode: 'copy',
      idempotencyKey: 'idempotency-1',
    });

    // Another participant removed A and made slot 1 active meanwhile.
    api.setServer(slotted(1, [youtube(B), youtube(C)], [3, 0, 0], { revision: 9 }));
    const accepted = await manager.transferTracks([A, B], [1, 2], 'move');

    expect(api.getSnapshot).toHaveBeenCalledOnce();
    expect(api.transferPlaylistTracks.mock.calls.at(-1)?.[0]).toMatchObject({
      baseRevision: 9,
      queueItemIds: [B],
      targetSlots: [2],
      mode: 'move',
    });
    expect(accepted.snapshot.playlist.map((item) => item.queueItemId)).toEqual([C]);
    // Only B went, so only B is counted.
    expect(accepted.count).toBe(1);
  });

  it('does not report a transfer whose tracks are all gone', async () => {
    const initial = slotted(0, [youtube(A), youtube(B)], [2, 0, 0]);
    const api = slotApi(initial);
    const { manager } = await managerFor(initial, api);
    // Another participant removed A while the move dialog was open.
    api.setServer(slotted(0, [youtube(B)], [1, 0, 0], { revision: 5 }));

    await expect(manager.transferTracks([A], [1], 'move')).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_TRANSFER_STALE',
    });
    expect(api.transferPlaylistTracks).toHaveBeenCalledOnce();
  });

  it('refuses a YouTube add whose playlist is no longer the active one', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const api = slotApi(initial);
    const { manager } = await managerFor(initial, api);
    api.setServer(slotted(1, [], [1, 0, 0], { revision: 4 }));
    await manager.acceptSnapshot(slotted(1, [], [1, 0, 0], { revision: 4 }));

    await expect(
      manager.addYouTube({ name: 'Video', videoId: 'dQw4w9WgXcQ', targetSlot: 0 }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_SWITCHED' });
  });

  it('fails closed without the playlist API or with invalid arguments', async () => {
    // Every snapshot carries the playlist summaries, so the manager can only
    // lack the API that switches and transfers.
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const {
      switchPlaylist: _switch,
      transferPlaylistTracks: _transfer,
      ...withoutSlotApi
    } = slotApi(initial);
    const unsupported = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api: withoutSlotApi,
      mediaTransfer: mediaTransfer(),
      sink: vi.fn(),
      ...factories(),
    });
    await unsupported.acceptSnapshot(initial);
    await expect(unsupported.switchPlaylist(1)).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_SLOTS_UNAVAILABLE',
    });
    await expect(unsupported.transferTracks([A], [1], 'copy')).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_SLOTS_UNAVAILABLE',
    });

    const api = slotApi(initial);
    const { manager } = await managerFor(initial, api);
    await expect(manager.switchPlaylist(3)).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_SLOT_INVALID',
    });
    await expect(manager.transferTracks([A], [], 'copy')).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_TRANSFER_INVALID',
    });
    expect(api.switchPlaylist).not.toHaveBeenCalled();
    expect(api.transferPlaylistTracks).not.toHaveBeenCalled();
  });

  /** The Worker's compact append: a CAS on the room revision that edits the active playlist. */
  function uploadServer(initial: ProRoomSnapshot) {
    let server = initial;
    const lists: ProRoomPlaylistWireItem[][] = [[], [], []];
    lists[initial.playlistSlots!.activeSlot] = [...initial.playlist];
    const counts = () => lists.map((list) => list.length) as [number, number, number];
    const api = {
      getSnapshot: vi.fn(async () => server),
      updateCompactSnapshot: vi.fn(async (input: UpdateProRoomCompactSnapshotInput) => {
        if (input.baseRevision !== server.revision) {
          throw new ProRoomApiError('REVISION_CONFLICT', 409);
        }
        const active = server.playlistSlots!.activeSlot;
        lists[active] = applyCompactPlaylist(server, input);
        server = slotted(active, lists[active]!, counts(), {
          revision: server.revision + 1,
          playlistRevision: server.playlistRevision + 1,
        });
        return server;
      }),
    } satisfies ProRoomPlaylistStateApi;
    /** Another administrator makes `slot` the active playlist. */
    const switchTo = (slot: number) => {
      server = slotted(slot, lists[slot]!, counts(), {
        revision: server.revision + 1,
        playlistRevision: server.playlistRevision + 1,
      });
      return server;
    };
    /** Another administrator changes the active playlist. */
    const replaceActive = (playlist: ProRoomPlaylistWireItem[]) => {
      lists[server.playlistSlots!.activeSlot] = playlist;
      return switchTo(server.playlistSlots!.activeSlot);
    };
    return { api, lists, switchTo, replaceActive };
  }

  function uploadedFile() {
    return { asset: asset('asset_00000000001'), quota: activeSnapshot().quota };
  }

  /** The media transfer's own completion checkpoint, retained by the queue task. */
  function completedUpload(input: UploadProRoomMediaInput) {
    const result = uploadedFile();
    input.retryState!.completion = {
      file: input.file,
      sha256: undefined,
      input: { code: ROOM_CODE, assetId: result.asset.assetId, idempotencyKey: 'complete-1' },
      expectedSource: result.asset,
      result,
    };
    return result;
  }

  it('releases a pinned upload when another playlist became active before its append', async () => {
    // The queue offers no retry for a playlist switch and asks for the file
    // again, so the asset is released at once instead of holding room quota
    // until the server's orphan cleanup.
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const { api, lists, switchTo } = uploadServer(initial);
    const media = mediaTransfer({
      upload: vi.fn(async (input: UploadProRoomMediaInput) => {
        switchTo(1);
        return completedUpload(input);
      }),
    });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    const retryState: ProRoomLocalFileRetryState = { media: {} };

    await expect(
      manager.addLocalFile({ queueItemId: B, file: new File(['aaaa'], 'one.flac'), retryState }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_SWITCHED' });

    expect(lists).toEqual([[youtube(A)], [], []]);
    expect(media.deleteAsset).toHaveBeenCalledExactlyOnceWith({
      code: ROOM_CODE,
      assetId: 'asset_00000000001',
    });
    expect(retryState.media.completion).toBeUndefined();
  });

  /** Uploads that get a new asset each time, and reuse the one a continuation still names. */
  function freshAssets() {
    let sequence = 0;
    return mediaTransfer({
      upload: vi.fn(async (input: UploadProRoomMediaInput) => {
        const kept = input.retryState!.completion?.result;
        if (kept) return kept;
        sequence += 1;
        const result = {
          asset: asset(`asset_0000000000${sequence}`),
          quota: activeSnapshot().quota,
        };
        input.retryState!.completion = {
          file: input.file,
          sha256: undefined,
          input: {
            code: ROOM_CODE,
            assetId: result.asset.assetId,
            idempotencyKey: `complete-${sequence}`,
          },
          expectedSource: result.asset,
          result,
        };
        return result;
      }),
    });
  }

  async function managerWithMedia(initial: ProRoomSnapshot, api: ProRoomPlaylistStateApi) {
    const media = freshAssets();
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    const input = {
      queueItemId: B,
      file: new File(['aaaa'], 'one.flac'),
      retryState: { media: {} } as ProRoomLocalFileRetryState,
    };
    const retry = () => manager.addLocalFile(input, { refreshBeforeUpload: true });
    return { manager, media, input, retry };
  }

  const numbered = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      youtube(`66666666-6666-4666-8666-${String(index).padStart(12, '0')}`),
    );

  it('retries a file after a full playlist, sending it again only once there is room', async () => {
    const almost = numbered(PRO_ROOM_MAX_PLAYLIST_ITEMS - 1);
    const initial = slotted(0, almost, [0, 0, 0]);
    const { api, lists, replaceActive } = uploadServer(initial);
    const { manager, media, input, retry } = await managerWithMedia(initial, api);
    // Somebody else takes the last place while the file goes up.
    vi.mocked(media.upload).mockImplementationOnce(async (upload) => {
      replaceActive(numbered(PRO_ROOM_MAX_PLAYLIST_ITEMS));
      return completedUpload(upload);
    });
    await expect(manager.addLocalFile(input)).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_LIMIT_REACHED',
    });
    expect(media.deleteAsset).toHaveBeenCalledOnce();
    expect(input.retryState.media).toEqual({});

    await expect(retry()).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_LIMIT_REACHED' });
    expect(media.upload).toHaveBeenCalledOnce();

    replaceActive(almost);
    const result = await retry();
    expect(media.upload).toHaveBeenCalledTimes(2);
    expect(result.queueItemId).toBe(B);
    expect(lists[0]!.at(-1)).toMatchObject({ queueItemId: B, name: 'one.flac' });
    expect(media.deleteAsset).toHaveBeenCalledOnce();
  });

  it('releases the asset of an earlier try when the retry finds the playlist full', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const { api, lists, replaceActive } = uploadServer(initial);
    const { manager, media, input, retry } = await managerWithMedia(initial, api);
    const lost = new Error('append request lost');
    api.updateCompactSnapshot.mockRejectedValueOnce(lost);
    await expect(manager.addLocalFile(input)).rejects.toBe(lost);
    expect(media.deleteAsset).not.toHaveBeenCalled();

    replaceActive(numbered(PRO_ROOM_MAX_PLAYLIST_ITEMS));
    await expect(retry()).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_LIMIT_REACHED' });
    expect(media.deleteAsset).toHaveBeenCalledExactlyOnceWith({
      code: ROOM_CODE,
      assetId: 'asset_00000000001',
    });

    replaceActive([youtube(A)]);
    await retry();
    expect(lists[0]!.at(-1)!.source).toMatchObject({ assetId: 'asset_00000000002' });
  });

  it.each(['PLAYLIST_CAPACITY_EXCEEDED', 'REQUEST_TOO_LARGE'])(
    'does not send a file again while a playlist refused with %s is as large as it was',
    async (code) => {
      const initial = slotted(0, numbered(3), [3, 0, 0]);
      const { api, lists, replaceActive } = uploadServer(initial);
      const { manager, media, input, retry } = await managerWithMedia(initial, api);
      api.updateCompactSnapshot.mockImplementationOnce(async () => {
        // The deletion that makes room comes just after the refusal.
        replaceActive(numbered(2));
        throw new ProRoomApiError(code, 409);
      });
      await expect(manager.addLocalFile(input)).rejects.toMatchObject({ code });

      replaceActive(numbered(3).toReversed());
      await expect(retry()).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_LIMIT_REACHED' });
      expect(media.upload).toHaveBeenCalledOnce();

      replaceActive(numbered(2));
      await retry();
      expect(media.upload).toHaveBeenCalledTimes(2);
      expect(lists[0]!.at(-1)!.source).toMatchObject({ assetId: 'asset_00000000002' });
    },
  );

  it('does not send a file again after a deletion that freed too little of a full playlist', async () => {
    const wide = (count: number) =>
      numbered(count).map((item) => ({
        ...item,
        title: 'x'.repeat(2048),
        artist: 'y'.repeat(2048),
      }));
    const bytes = (items: unknown) => new TextEncoder().encode(JSON.stringify(items)).byteLength;
    const full = wide(Math.floor(PRO_ROOM_MAX_PLAYLIST_BYTES / (bytes(wide(1)) - 1)));
    const spare = PRO_ROOM_MAX_PLAYLIST_BYTES - bytes(full);
    expect(spare).toBeGreaterThanOrEqual(0);
    expect(spare).toBeLessThan(bytes(wide(1)));
    // One long name fills the playlist to a few bytes below its limit.
    const crowded = full.map((item, index) =>
      index < 2
        ? { ...item, name: 'z'.repeat(item.name.length + Math.floor(spare / 2) - 20) }
        : item,
    );
    const initial = slotted(0, crowded, [crowded.length, 0, 0]);
    const { api, replaceActive } = uploadServer(initial);
    const { manager, media, input, retry } = await managerWithMedia(initial, api);
    api.updateCompactSnapshot.mockRejectedValueOnce(
      new ProRoomApiError('PLAYLIST_CAPACITY_EXCEEDED', 409),
    );
    await expect(manager.addLocalFile(input)).rejects.toMatchObject({
      code: 'PLAYLIST_CAPACITY_EXCEEDED',
    });

    replaceActive(
      crowded.map((item, index) => (index ? item : { ...item, title: 'x'.repeat(2000) })),
    );
    await expect(retry()).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_LIMIT_REACHED' });
    expect(media.upload).toHaveBeenCalledOnce();

    replaceActive(crowded.slice(1));
    await retry();
    expect(media.upload).toHaveBeenCalledTimes(2);
  });

  it('leaves an unconfirmed deletion after a full playlist to the retry', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const { api } = uploadServer(initial);
    api.updateCompactSnapshot.mockRejectedValueOnce(
      new ProRoomApiError('PLAYLIST_CAPACITY_EXCEEDED', 409),
    );
    const { manager, media, input } = await managerWithMedia(initial, api);
    vi.mocked(media.deleteAsset).mockRejectedValueOnce(new Error('offline'));
    await expect(manager.addLocalFile(input)).rejects.toMatchObject({
      code: 'PLAYLIST_CAPACITY_EXCEEDED',
    });
    // The media transfer deletes this one before it reserves the file again.
    expect(input.retryState.media).toEqual({ unreleasedAssetId: 'asset_00000000001' });
  });

  it('releases an uploaded file that a full playlist cannot take', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const { api } = uploadServer(initial);
    api.updateCompactSnapshot.mockRejectedValue(
      new ProRoomApiError('PLAYLIST_CAPACITY_EXCEEDED', 409),
    );
    const media = mediaTransfer({ upload: vi.fn(async (input) => completedUpload(input)) });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    const retryState: ProRoomLocalFileRetryState = { media: {} };

    await expect(
      manager.addLocalFile({ queueItemId: B, file: new File(['aaaa'], 'one.flac'), retryState }),
    ).rejects.toMatchObject({ code: 'PLAYLIST_CAPACITY_EXCEEDED' });
    expect(media.deleteAsset).toHaveBeenCalledExactlyOnceWith({
      code: ROOM_CODE,
      assetId: 'asset_00000000001',
    });
    expect(retryState.media.completion).toBeUndefined();
  });

  it('releases the asset a retained retry already uploaded once its playlist is no longer active', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const { api, lists, switchTo } = uploadServer(initial);
    const lost = new Error('append response lost');
    api.updateCompactSnapshot.mockRejectedValueOnce(lost);
    const media = mediaTransfer({
      upload: vi.fn(async (input: UploadProRoomMediaInput) => completedUpload(input)),
    });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories(),
    });
    await manager.acceptSnapshot(initial);
    const input = {
      queueItemId: B,
      file: new File(['aaaa'], 'one.flac'),
      retryState: { media: {} } as ProRoomLocalFileRetryState,
    };

    // A retryable failure keeps the uploaded asset for the queue's retry.
    await expect(manager.addLocalFile(input)).rejects.toBe(lost);
    expect(media.deleteAsset).not.toHaveBeenCalled();
    expect(input.retryState.media.completion?.result).toEqual(uploadedFile());

    switchTo(1);
    await expect(manager.addLocalFile(input, { refreshBeforeUpload: true })).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_SWITCHED',
    });
    expect(media.upload).toHaveBeenCalledOnce();
    expect(lists).toEqual([[youtube(A)], [], []]);
    expect(media.deleteAsset).toHaveBeenCalledExactlyOnceWith({
      code: ROOM_CODE,
      assetId: 'asset_00000000001',
    });
    expect(input.retryState.media.completion).toBeUndefined();
  });

  it('keeps a retained upload retry bound to its original playlist and manager lifetime', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const { api, lists, switchTo } = uploadServer(initial);
    const failure = new Error('completion response lost');
    const media = mediaTransfer({
      upload: vi
        .fn()
        .mockImplementationOnce(async () => {
          switchTo(1);
          throw failure;
        })
        .mockResolvedValue(uploadedFile()),
    });
    const options = { code: ROOM_CODE, api, mediaTransfer: media, sink: vi.fn(), ...factories() };
    const manager = new ProRoomPlaylistStateManager(options);
    await manager.acceptSnapshot(initial);
    const input = {
      queueItemId: B,
      file: new File(['aaaa'], 'one.flac'),
      retryState: { media: {} },
    };
    await expect(manager.addLocalFile(input)).rejects.toBe(failure);
    await expect(manager.addLocalFile(input, { refreshBeforeUpload: true })).rejects.toMatchObject({
      code: 'PRO_ROOM_PLAYLIST_SWITCHED',
    });
    expect(media.upload).toHaveBeenCalledOnce();
    expect(lists).toEqual([[youtube(A)], [], []]);

    const original = switchTo(0);
    const freshManager = new ProRoomPlaylistStateManager(options);
    await freshManager.acceptSnapshot(original);
    await expect(freshManager.addLocalFile(input)).rejects.toMatchObject({
      code: 'PRO_ROOM_MEDIA_UPLOAD_RETRY_MISMATCH',
    });
    await manager.addLocalFile(input, { refreshBeforeUpload: true });
    expect(media.upload).toHaveBeenCalledTimes(2);
    expect(lists.map((list) => list.map((item) => item.queueItemId))).toEqual([[A, B], [], []]);
  });

  it('does not add a finished upload to a playlist another administrator switched to', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const { api, lists, switchTo } = uploadServer(initial);
    const media = mediaTransfer({
      upload: vi.fn(async () => {
        switchTo(1);
        return uploadedFile();
      }),
    });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories([B]),
    });
    await manager.acceptSnapshot(initial);

    await expect(
      manager.addLocalFile({ file: new File(['aaaa'], 'one.flac', { type: 'audio/flac' }) }),
    ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_SWITCHED' });

    // The append was based on the room before the switch, and its refresh
    // found another playlist active, so neither playlist gained the file.
    expect(api.updateCompactSnapshot).toHaveBeenCalledOnce();
    expect(lists).toEqual([[youtube(A)], [], []]);
    expect(manager.snapshot?.playlistSlots?.activeSlot).toBe(1);
    expect(media.deleteAsset).toHaveBeenCalledWith({
      code: ROOM_CODE,
      assetId: 'asset_00000000001',
    });
  });

  it('stops the append when a heartbeat already showed the switch', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const { api, lists, switchTo } = uploadServer(initial);
    const upload = deferred<ReturnType<typeof uploadedFile>>();
    const media = mediaTransfer({ upload: vi.fn(() => upload.promise) });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories([B]),
    });
    await manager.acceptSnapshot(initial);
    const adding = manager.addLocalFile({
      file: new File(['aaaa'], 'one.flac', { type: 'audio/flac' }),
    });
    await flushMicrotasks();
    await manager.acceptSnapshot(switchTo(1));
    upload.resolve(uploadedFile());

    await expect(adding).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_SWITCHED' });
    expect(api.updateCompactSnapshot).not.toHaveBeenCalled();
    expect(lists).toEqual([[youtube(A)], [], []]);
    expect(media.deleteAsset).toHaveBeenCalledOnce();
  });

  it('adds a finished upload to its playlist when that playlist is active again', async () => {
    const initial = slotted(0, [youtube(A)], [1, 0, 0]);
    const { api, lists, switchTo } = uploadServer(initial);
    const media = mediaTransfer({
      upload: vi.fn(async () => {
        switchTo(1);
        switchTo(0);
        return uploadedFile();
      }),
    });
    const manager = new ProRoomPlaylistStateManager({
      code: ROOM_CODE,
      api,
      mediaTransfer: media,
      sink: vi.fn(),
      ...factories([B]),
    });
    await manager.acceptSnapshot(initial);

    const result = await manager.addLocalFile({
      file: new File(['aaaa'], 'one.flac', { type: 'audio/flac' }),
    });

    expect(result.queueItemId).toBe(B);
    expect(api.updateCompactSnapshot).toHaveBeenCalledTimes(2);
    expect(lists.map((list) => list.map((item) => item.queueItemId))).toEqual([[A, B], [], []]);
    expect(media.deleteAsset).not.toHaveBeenCalled();
  });
});
