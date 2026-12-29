/** @vitest-environment jsdom */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
  type MockInstance,
} from 'vitest';
import { applyAccountSession, setAccountAnonymous } from '../../account/state.ts';
import { bus } from '../../core/events.ts';
import { createDefaultRoomEffectsState } from '../../core/room-effects.ts';
import { getState, resetState } from '../../core/state.ts';
import { clearManagedTimer } from '../../core/timers.ts';
import { t } from '../../i18n/index.ts';
import type { QueueItemId } from '../../types/index.ts';
import {
  ProRoomApiClient,
  ProRoomApiError,
  type UpdateProRoomCompactSnapshotInput,
  type ProRoomSignalingAccess,
} from '../api.ts';
import {
  capabilitiesForProRoomRole,
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  type ProRoomPermissionSet,
  type ProRoomSnapshot,
} from '../contracts.ts';
import { requestProRoomLeave } from '../lifecycle-hook.ts';
import { ServerProRoomNetworkBridge } from '../network-bridge.ts';
import {
  captureProRoomMediaHookSession,
  handleProRoomFiles,
  handleProRoomTrackMetadata,
  handleProRoomTrackRemoval,
  handleProRoomTrackReorder,
  handleProRoomYouTubeForSession,
} from '../media-hooks.ts';
import { ProRoomMediaTransfer } from '../media-transfer.ts';
import { cancelProRoomUpload, getProRoomUploadRows } from '../active-upload-queue.ts';
import { ProRoomPlaylistStateManager } from '../playlist-state-manager.ts';
import { joinProRoom } from '../runtime.ts';
import * as dialog from '../../ui/dialog.ts';
import * as toastUi from '../../ui/toast.ts';
// Frames reach the runtime with the RO-29 invalidation spread drawn at 0.
import { acceptProRoomFrameWithoutSpread as acceptProRoomRealtimeFrameForTests } from './__helpers__/pro-invalidation-spread.ts';
import { proHeartbeat } from './__helpers__/pro-heartbeat.ts';
import { proSnapshot, recountProPlaylist } from './__helpers__/pro-snapshot.ts';

const ROOM = '000001';
const ITEM = '58000000-0000-4000-8000-000000000001' as QueueItemId;
const NEXT_ITEM = '58000000-0000-4000-8000-000000000002' as QueueItemId;
const ADDED_ITEM = '59000000-0000-4000-8000-000000000003' as QueueItemId;
const nativeCreateSession = ProRoomApiClient.prototype.createSession;
const nativeMutation = ProRoomApiClient.prototype.updateCompactSnapshot;
const nativeUpload = ProRoomMediaTransfer.prototype.upload;

function snapshot(revision = 1, canMutate = true): ProRoomSnapshot {
  const permissions: ProRoomPermissionSet = {
    'media.add': canMutate,
    'playback.control': true,
    'members.kick': false,
    'chat.notice': false,
  };
  const capabilities = [...capabilitiesForProRoomRole('controller', permissions)];
  const member = {
    memberId: 'member_0000000002',
    memberDisplayNumber: 1,
    isAuthenticated: true,
    displayName: 'Controller',
    role: 'controller' as const,
  };
  return proSnapshot({
    roomCode: ROOM,
    status: 'active',
    runtime: 'awake',
    revision,
    playlistRevision: 1,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [
      {
        queueItemId: ITEM,
        name: 'Track',
        source: {
          kind: 'youtube',
          videoId: 'dQw4w9WgXcQ',
          playlistId: 'PL_CONTROL_AUTHORITY',
          videoIds: ['dQw4w9WgXcQ', 'M7lc1UVf-VE'],
        },
      },
      {
        queueItemId: NEXT_ITEM,
        name: 'Next track',
        source: { kind: 'youtube', videoId: 'M7lc1UVf-VE' },
      },
    ],
    currentQueueItemId: ITEM,
    playback: {
      coordinatorEpoch: 1,
      revision: 1,
      state: 'paused',
      queueItemId: ITEM,
      positionSeconds: 0,
      youtubeVideoId: 'dQw4w9WgXcQ',
      youtubeSubIndex: 0,
      updatedAtMs: 1,
    },
    presence: {
      coordinatorEpoch: 1,
      revision,
      participants: [
        {
          ...member,
          participantId: 'participant_00002',
          capabilities,
          devicePlatform: 'other',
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
      ...member,
      participantId: 'participant_00002',
      presenceIncarnationId: 'presence_0000000002',
      capabilities,
    },
    administrators: [
      {
        memberId: 'member_0000000001',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        onlineDeviceCount: 0,
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': true,
          'chat.notice': true,
        },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
      },
      { ...member, permissions, inheritedPermissions: [], onlineDeviceCount: 1 },
    ],
  });
}

describe('PRO queued media mutations across authority changes', () => {
  let canonical: ProRoomSnapshot;
  let mutations: UpdateProRoomCompactSnapshotInput[];
  let body: ReadableStreamDefaultController<Uint8Array>;
  let responseCancelled: boolean;
  let holdFirstMutation: boolean;
  let upload: MockInstance<ProRoomMediaTransfer['upload']>;

  beforeEach(async () => {
    resetState();
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Controller', profileComplete: true },
      statsScope: 'a'.repeat(43),
    });
    canonical = snapshot();
    mutations = [];
    responseCancelled = false;
    holdFirstMutation = true;
    const client = new ProRoomApiClient({
      fetch: async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith('/sessions')) {
          return Response.json({
            snapshot: canonical,
            session: { expiresAtMs: Date.now() + 60_000 },
          });
        }
        expect(url.pathname.endsWith('/snapshot/compact')).toBe(true);
        const mutation = JSON.parse(String(init?.body)) as UpdateProRoomCompactSnapshotInput;
        mutations.push(mutation);
        if (!canonical.viewer?.capabilities.includes('queue.mutate')) {
          return Response.json({ error: 'FORBIDDEN' }, { status: 403 });
        }
        if (mutation.baseRevision !== canonical.revision) {
          return Response.json({ error: 'REVISION_CONFLICT' }, { status: 409 });
        }
        const byId = new Map(canonical.playlist.map((item) => [item.queueItemId, item]));
        for (const item of mutation.upserts) byId.set(item.queueItemId, item);
        canonical = recountProPlaylist({
          ...canonical,
          revision: canonical.revision + 1,
          playlistRevision: canonical.playlistRevision + 1,
          playlist: (
            mutation.playlistOrder ?? canonical.playlist.map((item) => item.queueItemId)
          ).map((id) => byId.get(id)!),
        });
        if (mutations.length === 1 && holdFirstMutation) {
          // Server has committed the metadata update; the genuine async HTTP
          // body, not an application helper, keeps the serial mutation lane busy.
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                body = controller;
                controller.enqueue(
                  new TextEncoder().encode(JSON.stringify({ snapshot: canonical }).slice(0, -1)),
                );
              },
              cancel() {
                responseCancelled = true;
              },
            }),
            { headers: { 'content-type': 'application/json' } },
          );
        }
        return Response.json({ snapshot: canonical });
      },
    });
    vi.spyOn(ProRoomApiClient.prototype, 'createSession').mockImplementation((input, signal) =>
      nativeCreateSession.call(client, input, signal),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'updateCompactSnapshot').mockImplementation(
      (input, signal) => nativeMutation.call(client, input, signal),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'heartbeat').mockImplementation(async () =>
      proHeartbeat(canonical),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'getSnapshot').mockImplementation(async () => canonical);
    vi.spyOn(ProRoomApiClient.prototype, 'attachCurrentAccount').mockImplementation(
      async () => canonical,
    );
    vi.spyOn(ProRoomApiClient.prototype, 'renewCurrentAccountLease').mockImplementation(
      async () => ({
        leaseExpiresAtMs: Date.now() + 120_000,
      }),
    );
    upload = vi
      .spyOn(ProRoomMediaTransfer.prototype, 'upload')
      .mockImplementation(async (input) => {
        if (input.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        return {
          asset: {
            kind: 'pro-r2',
            assetId: 'asset_queued_upload_19',
            version: 1,
            byteLength: input.file.size,
            mime: 'audio/mp3',
          },
          quota: canonical.quota,
        };
      });
    vi.spyOn(ProRoomApiClient.prototype, 'createSignalingTicket').mockResolvedValue({
      ticket: `v1.${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
      expiresAtMs: Date.now() + 60_000,
      role: 'member',
      coordinatorEpoch: 1,
      presenceIncarnationId: 'presence_0000000002',
      ticketSequence: 1,
      pendingPlaybackTransition: null,
    });
    vi.spyOn(ProRoomApiClient.prototype, 'getSettingsSync').mockResolvedValue({
      schemaVersion: 1,
      view: 'settings-sync',
      roomCode: ROOM,
      revision: 0,
      updatedAtMs: 1,
      masterVolume: 1,
      effects: createDefaultRoomEffectsState(),
    });
    vi.spyOn(ProRoomApiClient.prototype, 'getQueueMode').mockImplementation(async () => ({
      schemaVersion: 1,
      view: 'queue-mode',
      roomCode: ROOM,
      revision: 0,
      playlistRevision: canonical.playlistRevision,
      updatedAtMs: 1,
      repeatMode: 0,
      shuffleEnabled: false,
      shuffleOrder: [],
    }));
    vi.spyOn(ProRoomApiClient.prototype, 'getSystemAudioState').mockResolvedValue({
      generation: 0,
      status: 'idle',
      ownerParticipantId: null,
      claimExpiresAt: null,
      liveExpiresAt: null,
      publication: null,
    });
    vi.spyOn(ProRoomApiClient.prototype, 'closePresenceOnUnload').mockResolvedValue(undefined);
    vi.spyOn(ProRoomApiClient.prototype, 'closeSessionFenced').mockResolvedValue(undefined);
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'connect').mockResolvedValue(undefined);
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'reconfigure').mockResolvedValue(undefined);
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'disconnect').mockImplementation(() => {});
    await joinProRoom({ code: ROOM, pin: '12345678' });
    await vi.waitFor(() => expect(ProRoomApiClient.prototype.getQueueMode).toHaveBeenCalled());
    await vi.waitFor(() =>
      expect(ProRoomApiClient.prototype.attachCurrentAccount).toHaveBeenCalled(),
    );
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 0));
    clearManagedTimer('preloadScheduleTimer');
    vi.useFakeTimers();
  });

  afterEach(async () => {
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await vi.waitFor(() =>
      expect(ProRoomApiClient.prototype.closeSessionFenced).toHaveBeenCalled(),
    );
    vi.useRealTimers();
    setAccountAnonymous();
    vi.restoreAllMocks();
    resetState();
  });

  async function authority(canMutate: boolean) {
    const next = snapshot(canonical.revision + 1, canMutate);
    canonical = {
      ...canonical,
      revision: next.revision,
      presence: next.presence,
      viewer: next.viewer,
      administrators: next.administrators,
    };
    acceptProRoomRealtimeFrameForTests({
      type: 'pro-server-event',
      version: 1,
      roomCode: ROOM,
      coordinatorEpoch: 1,
      event: { type: 'pro-presence-snapshot', presenceRevision: canonical.presence.revision },
    });
    await vi.waitFor(() =>
      expect(getState('room.context').capabilities.includes('queue.mutate')).toBe(canMutate),
    );
    await vi.advanceTimersByTimeAsync(0);
  }

  async function queueRemoval() {
    expect(handleProRoomTrackMetadata(ITEM, { name: 'Renamed track' })).toBe(true);
    await vi.waitFor(() => expect(mutations).toHaveLength(1));
    expect(handleProRoomTrackRemoval([NEXT_ITEM])).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(mutations).toHaveLength(1);
  }

  async function releaseBody() {
    if (!responseCancelled) {
      body.enqueue(new TextEncoder().encode('}'));
      body.close();
    }
    await vi.advanceTimersByTimeAsync(0);
  }

  it('does not revive a queued removal when the queue permission is revoked and regranted', async () => {
    await queueRemoval();
    await authority(false);
    await authority(true);
    await releaseBody();
    expect(mutations).toHaveLength(1);
    expect(canonical.playlist.map((item) => item.queueItemId)).toContain(NEXT_ITEM);
    expect(getState('playlist.items').map((item) => item.queueItemId)).toContain(NEXT_ITEM);

    // Fresh intent after the new grant remains actionable.
    expect(handleProRoomTrackRemoval([NEXT_ITEM])).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(mutations).toHaveLength(2);
    expect(canonical.playlist.map((item) => item.queueItemId)).not.toContain(NEXT_ITEM);
  });

  it('preserves queued removals while the grant remains uninterrupted', async () => {
    await queueRemoval();
    // Ordinary presence snapshots produce fresh context objects and a newer
    // CAS revision without ending the media-management grant.
    await authority(true);
    await releaseBody();
    expect(mutations).toHaveLength(2);
    expect(canonical.playlist.map((item) => item.queueItemId)).not.toContain(NEXT_ITEM);
  });

  const delayedIntents = ['reorder', 'metadata', 'youtube', 'upload'] as const;
  function invokeDelayedIntent(kind: (typeof delayedIntents)[number]) {
    if (kind === 'reorder') {
      return handleProRoomTrackReorder(NEXT_ITEM, ITEM, getState('playlist.revision'));
    }
    if (kind === 'metadata') return handleProRoomTrackMetadata(NEXT_ITEM, { name: 'Stale rename' });
    if (kind === 'upload')
      return handleProRoomFiles([new File(['1234'], 'queued.mp3', { type: 'audio/mp3' })]);
    return handleProRoomYouTubeForSession(
      captureProRoomMediaHookSession()!,
      {
        queueItemId: ADDED_ITEM,
        type: 'youtube',
        name: 'New video',
        videoId: 'M7lc1UVf-VE',
        playlistId: null,
      },
      'https://www.youtube.com/watch?v=M7lc1UVf-VE',
    );
  }

  it.each(delayedIntents)(
    'retires a queued %s intent on a queue permission lapse',
    async (kind) => {
      expect(handleProRoomTrackMetadata(ITEM, { name: 'Renamed track' })).toBe(true);
      await vi.waitFor(() => expect(mutations).toHaveLength(1));
      expect(invokeDelayedIntent(kind)).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(mutations).toHaveLength(1);
      expect(upload).not.toHaveBeenCalled();
      await authority(false);
      await authority(true);
      await releaseBody();
      expect(mutations).toHaveLength(1);
      expect(upload).not.toHaveBeenCalled();
      expect(canonical.playlist.map((item) => item.queueItemId)).toEqual([ITEM, NEXT_ITEM]);
      expect(canonical.playlist[1]?.name).toBe('Next track');

      expect(invokeDelayedIntent(kind)).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(mutations).toHaveLength(2);
      if (kind === 'upload') expect(upload).toHaveBeenCalledTimes(1);
    },
  );

  it('says that a file and a video were added once the server has them', async () => {
    holdFirstMutation = false;
    const toasts: unknown[] = [];
    onTestFinished(bus.on('ui:show-toast', (message) => toasts.push(message)));
    expect(invokeDelayedIntent('upload')).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(mutations).toHaveLength(1);
    expect(toasts).toEqual([t('toast.added_tracks', { count: 1 })]);

    const onAdded = vi.fn();
    expect(
      handleProRoomYouTubeForSession(
        captureProRoomMediaHookSession()!,
        {
          queueItemId: ADDED_ITEM,
          type: 'youtube',
          name: 'New video',
          videoId: 'M7lc1UVf-VE',
          playlistId: null,
        },
        'https://www.youtube.com/watch?v=M7lc1UVf-VE',
        undefined,
        onAdded,
      ),
    ).toBe(true);
    expect(onAdded).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(mutations).toHaveLength(2);
    expect(onAdded).toHaveBeenCalledOnce();
  });

  it('confirms no video that the server refuses', async () => {
    vi.spyOn(ProRoomPlaylistStateManager.prototype, 'addYouTube').mockRejectedValueOnce(
      new Error('refused'),
    );
    const onAdded = vi.fn();
    expect(
      handleProRoomYouTubeForSession(
        captureProRoomMediaHookSession()!,
        {
          queueItemId: ADDED_ITEM,
          type: 'youtube',
          name: 'New video',
          videoId: 'M7lc1UVf-VE',
          playlistId: null,
        },
        'https://www.youtube.com/watch?v=M7lc1UVf-VE',
        undefined,
        onAdded,
      ),
    ).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('does not submit a queued removal while the queue permission remains revoked', async () => {
    await queueRemoval();
    await authority(false);
    await releaseBody();
    expect(mutations).toHaveLength(1);
    expect(canonical.playlist.map((item) => item.queueItemId)).toContain(NEXT_ITEM);
  });

  it('does not carry an old account removal into a successor account with the same permission', async () => {
    await queueRemoval();
    const previousHookSession = captureProRoomMediaHookSession()!;
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    attach.mockClear();
    const successorGrant = snapshot(canonical.revision + 1);
    vi.spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount').mockImplementation(async () => {
      canonical = {
        ...canonical,
        revision: canonical.revision + 1,
        presence: {
          ...canonical.presence,
          revision: canonical.presence.revision + 1,
          participants: canonical.presence.participants.map((participant) => ({
            ...participant,
            memberId: 'member_anonymous_19',
            memberDisplayNumber: 3,
            isAuthenticated: false,
            displayName: 'Guest',
            role: 'member',
            capabilities: [],
          })),
        },
        viewer: {
          ...canonical.viewer!,
          memberId: 'member_anonymous_19',
          memberDisplayNumber: 3,
          isAuthenticated: false,
          displayName: 'Guest',
          role: 'member',
          capabilities: [],
        },
        administrators: canonical.administrators.map((administrator) => ({
          ...administrator,
          onlineDeviceCount: 0,
        })),
      };
      return { ok: true, detached: true, snapshot: canonical };
    });
    attach
      .mockRejectedValueOnce(new ProRoomApiError('SESSION_ACCOUNT_CONFLICT', 409))
      .mockImplementation(async () => {
        const memberId = 'member_0000000003';
        canonical = {
          ...canonical,
          revision: canonical.revision + 1,
          presence: {
            ...canonical.presence,
            revision: canonical.presence.revision + 1,
            participants: canonical.presence.participants.map((participant) => ({
              ...participant,
              role: 'controller',
              isAuthenticated: true,
              capabilities: successorGrant.viewer!.capabilities,
              memberDisplayNumber: 2,
              memberId,
              displayName: 'Successor',
            })),
          },
          viewer: {
            ...successorGrant.viewer!,
            memberId,
            memberDisplayNumber: 2,
            displayName: 'Successor',
          },
          administrators: successorGrant.administrators.map((administrator) =>
            administrator.role === 'owner'
              ? administrator
              : { ...administrator, memberId, memberDisplayNumber: 2, displayName: 'Successor' },
          ),
        };
        return canonical;
      });
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Successor', profileComplete: true },
      statsScope: 'b'.repeat(43),
    });
    await vi.waitFor(() => expect(attach).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(getState('network.myMemberId')).toBe('member_0000000003'));
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    await vi.waitFor(() => expect(getState('room.context').capabilities).toContain('queue.mutate'));
    expect(previousHookSession.signal.aborted).toBe(true);
    await releaseBody();
    expect(mutations).toHaveLength(1);
    expect(canonical.playlist.map((item) => item.queueItemId)).toContain(NEXT_ITEM);

    expect(handleProRoomTrackRemoval([NEXT_ITEM])).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(mutations).toHaveLength(2);
    expect(canonical.playlist.map((item) => item.queueItemId)).not.toContain(NEXT_ITEM);
  });

  it('aborts an active PUT and releases its reservation before a fresh grant uploads another file', async () => {
    holdFirstMutation = false;
    const requests: XMLHttpRequest[] = [];
    const metadataProbes: Array<{
      signal: AbortSignal | undefined;
      finish: (duration: number | null) => void;
    }> = [];
    const aborts = vi.fn();
    const deleted = vi.fn(async (input: { assetId: string }) => ({
      assetId: input.assetId,
      quota: canonical.quota,
    }));
    const completed = vi.fn(async (input: { assetId: string }) => ({
      asset: {
        kind: 'pro-r2' as const,
        assetId: input.assetId,
        version: 1,
        byteLength: 4,
        mime: 'audio/flac',
      },
      quota: canonical.quota,
    }));
    let reservationSequence = 0;
    const transfer = new ProRoomMediaTransfer({
      probeDuration: (_file, signal) =>
        new Promise<number | null>((finish) => {
          metadataProbes.push({ signal, finish });
        }),
      api: {
        endpoint: 'http://127.0.0.1:8789/api/pro-room',
        createMediaReservation: async () => ({
          assetId: `asset_upload_round19_${++reservationSequence}`,
          version: 1,
          byteLength: 4,
          expiresAtMs: Date.now() + 60_000,
          upload: {
            method: 'PUT',
            url: 'http://127.0.0.1:8789/local-upload',
            headers: { 'content-type': 'audio/flac' },
          },
          quota: canonical.quota,
        }),
        completeMedia: completed,
        getMediaDownload: vi.fn(),
        deleteMedia: deleted,
      },
      xhrFactory: () => {
        const request = {
          upload: { onprogress: null },
          open: vi.fn(),
          setRequestHeader: vi.fn(),
          send: vi.fn(),
          onabort: null,
          onload: null,
          status: 200,
          responseURL: 'http://127.0.0.1:8789/local-upload',
          abort() {
            aborts();
            request.onabort?.call(request, new ProgressEvent('abort'));
          },
        } as unknown as XMLHttpRequest;
        requests.push(request);
        return request;
      },
    });
    upload.mockImplementation((input) => nativeUpload.call(transfer, input));
    expect(
      handleProRoomFiles([new File(['1234'], 'old.flac'), new File(['5678'], 'queued.flac')]),
    ).toBe(true);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    await vi.waitFor(() => expect(requests[0]!.send).toHaveBeenCalledOnce());
    expect(getProRoomUploadRows()).toHaveLength(2);
    const progress = requests[0]!.upload.onprogress;
    expect(progress).toBeTypeOf('function');
    Reflect.apply(progress!, requests[0]!.upload, [
      new ProgressEvent('progress', { loaded: 2, total: 4, lengthComputable: true }),
    ]);
    await authority(false);
    expect(aborts).toHaveBeenCalledOnce();
    expect(deleted).toHaveBeenCalledWith(
      expect.objectContaining({ assetId: 'asset_upload_round19_1' }),
    );
    expect(getProRoomUploadRows()).toHaveLength(0);
    expect(completed).not.toHaveBeenCalled();
    expect(mutations).toHaveLength(0);

    await authority(true);
    expect(metadataProbes).toHaveLength(1);
    expect(metadataProbes[0]!.signal?.aborted).toBe(true);
    metadataProbes[0]!.finish(null);
    expect(handleProRoomFiles([new File(['abcd'], 'fresh.flac')])).toBe(true);
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    await vi.waitFor(() => expect(requests[1]!.send).toHaveBeenCalledOnce());
    expect(metadataProbes).toHaveLength(2);
    expect(metadataProbes[1]!.signal?.aborted).toBe(false);
    requests[1]!.onload?.call(requests[1]!, new ProgressEvent('load'));
    await vi.advanceTimersByTimeAsync(0);
    // PUT completion may precede the optional metadata result. Control that
    // result explicitly instead of racing its real dynamic import against a
    // zero-duration timer flush (the 250ms metadata tail is tested separately).
    expect(completed).not.toHaveBeenCalled();
    expect(mutations).toHaveLength(0);
    metadataProbes[1]!.finish(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(completed).toHaveBeenCalledOnce();
    expect(mutations).toHaveLength(1);
    expect(canonical.playlist.map((item) => item.name)).toContain('fresh.flac');
    expect(canonical.playlist.map((item) => item.name)).not.toContain('old.flac');
    expect(canonical.playlist.map((item) => item.name)).not.toContain('queued.flac');
    expect(getProRoomUploadRows()).toHaveLength(0);
  });

  /** What the window for files that were not added says: each reason with the names under it. */
  function windowTexts(options: Parameters<typeof dialog.showDialog>[0]) {
    if (typeof options !== 'object') throw new Error(`An unexpected window: ${options}`);
    const text = (value: typeof options.title) => (typeof value === 'function' ? value() : value);
    return {
      title: text(options.title),
      leftOut: options.sections?.().map(({ heading, lines }) => [heading, ...lines]),
      buttons: [options.secondaryText, options.buttonText].flatMap((label) => text(label) ?? []),
    };
  }
  const notAdded = (count: number) => t('dialog.files_not_added.title', { count });
  const line = (name: string) => `\u2068${name}\u2069`;

  describe('uploads of a person who stays the same', () => {
    type UploadInput = Parameters<ProRoomMediaTransfer['upload']>[0];
    let started: Array<{
      name: string;
      signal: AbortSignal;
      finish: () => void;
      fail: (error: unknown) => void;
    }>;
    let toasts: string[];

    beforeEach(() => {
      holdFirstMutation = false;
      started = [];
      toasts = [];
      onTestFinished(bus.on('ui:show-toast', (message) => toasts.push(message)));
      upload.mockImplementation(
        (input: UploadInput) =>
          new Promise((resolve, reject) => {
            const sequence = started.length + 1;
            input.signal!.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
            started.push({
              name: input.file.name,
              signal: input.signal!,
              fail: reject,
              finish: () =>
                resolve({
                  asset: {
                    kind: 'pro-r2',
                    assetId: `asset_same_person_up_${sequence}`,
                    version: 1,
                    byteLength: input.file.size,
                    mime: 'audio/mp3',
                  },
                  quota: canonical.quota,
                }),
            });
          }),
      );
    });

    function addTwoFiles() {
      expect(
        handleProRoomFiles([
          new File(['1234'], 'first.mp3', { type: 'audio/mp3' }),
          new File(['1234'], 'second.mp3', { type: 'audio/mp3' }),
        ]),
      ).toBe(true);
    }

    function names() {
      return canonical.playlist.map((item) => item.name);
    }

    function projectMember(memberId: string, displayName: string) {
      canonical = {
        ...canonical,
        revision: canonical.revision + 1,
        presence: {
          ...canonical.presence,
          revision: canonical.presence.revision + 1,
          participants: canonical.presence.participants.map((participant) => ({
            ...participant,
            memberId,
            displayName,
          })),
        },
        viewer: { ...canonical.viewer!, memberId, displayName },
        administrators: canonical.administrators.map((administrator) =>
          administrator.role === 'owner'
            ? administrator
            : { ...administrator, memberId, displayName },
        ),
      };
      return canonical;
    }

    it('keeps the running upload and the captured hooks through a nickname change', async () => {
      addTwoFiles();
      await vi.waitFor(() => expect(started).toHaveLength(1));
      const hooks = captureProRoomMediaHookSession()!;
      vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockImplementation(async () =>
        projectMember('member_0000000002', 'Renamed'),
      );
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Renamed', profileComplete: true },
        statsScope: 'a'.repeat(43),
      });
      expect(getState('room.context').capabilities).toContain('queue.mutate');
      await vi.waitFor(() => expect(getState('network.myDeviceLabel')).toBe('Renamed'));
      expect(hooks.signal.aborted).toBe(false);
      expect(started[0]!.signal.aborted).toBe(false);
      started[0]!.finish();
      await vi.waitFor(() => expect(started).toHaveLength(2));
      started[1]!.finish();
      await vi.waitFor(() => expect(names()).toEqual(expect.arrayContaining(['second.mp3'])));
      expect(names()).toContain('first.mp3');
      expect(started).toHaveLength(2);
    });

    it('asks again when the answer to a nickname change is lost', async () => {
      const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
      attach.mockClear();
      attach.mockRejectedValueOnce(new ProRoomApiError('NETWORK_ERROR'));
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Renamed', profileComplete: true },
        statsScope: 'a'.repeat(43),
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(attach).toHaveBeenCalledTimes(1);
      expect(getState('room.context').capabilities).toContain('queue.mutate');
      attach.mockImplementation(async () => projectMember('member_0000000002', 'Renamed'));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(attach).toHaveBeenCalledTimes(2);
      expect(getState('network.myDeviceLabel')).toBe('Renamed');
    });

    it('waits while a new sign-in is confirmed and goes on as the same member', async () => {
      addTwoFiles();
      await vi.waitFor(() => expect(started).toHaveLength(1));
      let confirm!: () => void;
      vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockImplementation(
        () => new Promise((resolve) => (confirm = () => resolve(canonical))),
      );
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Controller', profileComplete: true },
        statsScope: 'c'.repeat(43),
      });
      expect(getState('room.context').capabilities).toEqual([]);
      expect(started[0]!.signal.aborted).toBe(true);
      expect(getProRoomUploadRows().map((row) => row.phase)).toEqual(['waiting', 'waiting']);
      await vi.advanceTimersByTimeAsync(0);
      expect(started).toHaveLength(1);
      confirm();
      await vi.waitFor(() => expect(started).toHaveLength(2));
      expect(started[1]!.name).toBe('first.mp3');
      started[1]!.finish();
      await vi.waitFor(() => expect(started).toHaveLength(3));
      started[2]!.finish();
      await vi.waitFor(() => expect(names()).toContain('second.mp3'));
      expect(names().filter((name) => name === 'first.mp3')).toHaveLength(1);
    });

    it('drops the files when the room confirms another member', async () => {
      addTwoFiles();
      await vi.waitFor(() => expect(started).toHaveLength(1));
      vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockImplementation(async () =>
        projectMember('member_0000000003', 'Successor'),
      );
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Successor', profileComplete: true },
        statsScope: 'b'.repeat(43),
      });
      await vi.waitFor(() => expect(getState('network.myMemberId')).toBe('member_0000000003'));
      await vi.waitFor(() =>
        expect(getState('room.context').capabilities).toContain('queue.mutate'),
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(getProRoomUploadRows()).toHaveLength(0);
      expect(started).toHaveLength(1);
      expect(names()).not.toContain('first.mp3');
      expect(toasts).not.toContain(t('toast.added_tracks', { count: 2 }));
    });

    /** What the header shows now for the last call that showed a text. */
    function loaderText(calls: MockInstance<typeof toastUi.showLoader>): string | undefined {
      const text = calls.mock.calls.filter(([show]) => show).at(-1)![1];
      return typeof text === 'function' ? text() : text;
    }

    it('counts only the files that are left after some were cancelled', async () => {
      const text = vi.spyOn(toastUi, 'showLoader');
      const bar = vi.spyOn(toastUi, 'updateLoader');
      const shown = () => [loaderText(text), bar.mock.calls.at(-1)![0]];
      const progress = (current: number, total: number) =>
        t('pro.upload.batch_progress', { current, total });
      handleProRoomFiles(
        ['1', '2', '3', '4', '5'].map((name) => new File(['1234'], name, { type: 'audio/mp3' })),
      );
      await vi.waitFor(() => expect(started).toHaveLength(1));
      expect(shown()).toEqual([progress(1, 5), 0]);
      upload.mock.calls[0]![0].onProgress!(0.5);
      expect(shown()).toEqual([progress(1, 5), 10]);

      for (const row of getProRoomUploadRows().slice(1, 4)) cancelProRoomUpload(row.id);
      expect(shown()).toEqual([progress(1, 2), 25]);
      upload.mock.calls[0]![0].onProgress!(1);
      expect(shown()).toEqual([t('pro.upload.confirming', { current: 1, total: 2 }), 50]);
      cancelProRoomUpload(getProRoomUploadRows()[1]!.id);
      expect(shown()).toEqual([t('pro.upload.confirming', { current: 1, total: 1 }), 99]);

      const loaderId = text.mock.calls.filter(([show]) => show).at(-1)![2];
      started[0]!.finish();
      await vi.waitFor(() => expect(getProRoomUploadRows()).toHaveLength(0));
      expect(text.mock.calls.filter(([, , id]) => id === loaderId).at(-1)![0]).toBe(false);
    });

    it('starts the bar anew for the last file after the ones before it were cancelled', async () => {
      const text = vi.spyOn(toastUi, 'showLoader');
      const bar = vi.spyOn(toastUi, 'updateLoader');
      addTwoFiles();
      await vi.waitFor(() => expect(started).toHaveLength(1));
      upload.mock.calls[0]![0].onProgress!(0.8);
      cancelProRoomUpload(getProRoomUploadRows()[0]!.id);
      await vi.waitFor(() => expect(started).toHaveLength(2));
      expect(loaderText(text)).toBe(t('pro.upload.batch_progress', { current: 1, total: 1 }));
      expect(bar.mock.calls.at(-1)![0]).toBe(0);
    });

    // The playlist view, which also reports arrived files, draws nothing on a
    // hidden page and is not part of this test.
    it('does not report a file as failed when only the answer to its add was lost', async () => {
      const show = vi.spyOn(dialog, 'showDialog');
      const commit = vi
        .mocked(ProRoomApiClient.prototype.updateCompactSnapshot)
        .getMockImplementation()!;
      vi.mocked(ProRoomApiClient.prototype.updateCompactSnapshot).mockImplementationOnce(
        async (input, signal) => {
          await commit(input, signal);
          throw new ProRoomApiError('NETWORK_ERROR');
        },
      );
      vi.mocked(ProRoomApiClient.prototype.getSnapshot).mockRejectedValueOnce(
        new ProRoomApiError('NETWORK_ERROR'),
      );
      addTwoFiles();
      await vi.waitFor(() => expect(started).toHaveLength(1));
      started[0]!.finish();
      await vi.waitFor(() => expect(started).toHaveLength(2));
      expect(getProRoomUploadRows().map((row) => row.phase)).toEqual(['failed', 'uploading']);
      started[1]!.finish();
      await vi.waitFor(() => expect(names()).toContain('second.mp3'));
      await vi.waitFor(() => expect(getProRoomUploadRows()).toHaveLength(0));
      expect(names()).toContain('first.mp3');
      expect(show).not.toHaveBeenCalled();
    });

    it('names files no upload could take at once, and uploads the rest', async () => {
      const show = vi
        .spyOn(dialog, 'showDialog')
        .mockResolvedValue({ action: 'ok' } as Awaited<ReturnType<typeof dialog.showDialog>>);
      const huge = new File(['1'], 'huge.wav', { type: 'audio/wav' });
      Object.defineProperty(huge, 'size', { value: 200 * 1024 * 1024 + 1 });
      expect(
        handleProRoomFiles(
          [
            huge,
            new File(['1234'], 'first.mp3', { type: 'audio/mp3' }),
            new File([], 'empty.mp3', { type: 'audio/mp3' }),
          ],
          [new File(['1'], 'cover.png', { type: 'image/png' })],
        ),
      ).toBe(true);
      expect(show).toHaveBeenCalledOnce();
      expect(windowTexts(show.mock.calls[0]![0])).toEqual({
        title: notAdded(3),
        leftOut: [
          [t('dialog.files_not_added.unsupported'), line('cover.png')],
          [t('dialog.files_not_added.too_large'), line('huge.wav')],
          [t('dialog.files_not_added.empty'), line('empty.mp3')],
        ],
        buttons: [t('common.close')],
      });
      expect(getProRoomUploadRows().map((row) => row.name)).toEqual(['first.mp3']);
      await vi.waitFor(() => expect(started).toHaveLength(1));
      started[0]!.finish();
      await vi.waitFor(() => expect(names()).toContain('first.mp3'));
      expect(show).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(toasts).toEqual([t('toast.added_tracks', { count: 1 })]));
    });

    describe('the failure window', () => {
      let shown: ReturnType<typeof windowTexts>[];

      beforeEach(() => {
        shown = [];
        vi.spyOn(dialog, 'showDialog').mockImplementation(async (options) => {
          shown.push(windowTexts(options));
          return { action: 'secondary' };
        });
      });

      const interrupted = t('dialog.files_not_added.interrupted');
      const offline = () => new ProRoomApiError('NETWORK_ERROR');

      it('names only the files that failed, and a toast says how many came in', async () => {
        upload.mockRejectedValueOnce(offline());
        addTwoFiles();
        await vi.waitFor(() => expect(started).toHaveLength(1));
        started[0]!.finish();
        await vi.waitFor(() => expect(shown).toHaveLength(1));
        expect(shown[0]).toEqual({
          title: notAdded(1),
          leftOut: [[interrupted, line('first.mp3')]],
          buttons: [t('common.close'), t('common.retry')],
        });
        expect(toasts).toEqual([t('toast.added_tracks', { count: 1 })]);
      });

      it('says of no file that it was added when all of them failed', async () => {
        upload.mockRejectedValueOnce(offline()).mockRejectedValueOnce(offline());
        addTwoFiles();
        await vi.waitFor(() => expect(shown).toHaveLength(1));
        expect(shown[0]).toMatchObject({
          title: notAdded(2),
          leftOut: [[interrupted, line('first.mp3'), line('second.mp3')]],
        });
        expect(toasts).toEqual([]);
      });

      it('leaves a cancelled file out of the window and of the toast', async () => {
        addTwoFiles();
        await vi.waitFor(() => expect(started).toHaveLength(1));
        upload.mockRejectedValueOnce(offline());
        cancelProRoomUpload(getProRoomUploadRows()[0]!.id);
        await vi.waitFor(() => expect(shown).toHaveLength(1));
        expect(shown[0]).toMatchObject({
          title: notAdded(1),
          leftOut: [[interrupted, line('second.mp3')]],
        });
        expect(toasts).toEqual([]);
      });
    });

    describe('the failure window of a full room', () => {
      let shown: Array<ReturnType<typeof windowTexts> & { signal: AbortSignal }>;
      let answer: (action: string) => void;

      beforeEach(() => {
        shown = [];
        vi.spyOn(dialog, 'showDialog').mockImplementation((options) => {
          const { signal } = options as { signal: AbortSignal };
          shown.push({ ...windowTexts(options), signal });
          return new Promise((resolve) => (answer = (action) => resolve({ action })));
        });
      });

      const full = () => new ProRoomApiError('ROOM_QUOTA_EXCEEDED', 409);
      const phases = () => getProRoomUploadRows().map((row) => row.phase);

      async function openWindow() {
        upload.mockRejectedValueOnce(full());
        handleProRoomFiles([new File(['1234'], 'first.mp3', { type: 'audio/mp3' })]);
        await vi.waitFor(() => expect(shown).toHaveLength(1));
        expect(shown[0]).toMatchObject({
          title: notAdded(1),
          leftOut: [[t('dialog.files_not_added.storage_full'), line('first.mp3')]],
          buttons: [t('common.close'), t('common.retry')],
        });
      }

      it('waits for a deletion and shows the same window while the room is still full', async () => {
        await openWindow();
        expect(phases()).toEqual(['failed']);
        upload.mockRejectedValueOnce(full());
        answer('ok');
        await vi.waitFor(() => expect(shown).toHaveLength(2));
        const { signal: _first, ...first } = shown[0]!;
        const { signal: _second, ...second } = shown[1]!;
        expect(second).toEqual(first);

        answer('ok');
        await vi.waitFor(() => expect(started).toHaveLength(1));
        expect(phases()).toEqual(['uploading']);
        started[0]!.finish();
        await vi.waitFor(() => expect(names()).toContain('first.mp3'));
        await vi.waitFor(() => expect(getProRoomUploadRows()).toHaveLength(0));
        expect(shown).toHaveLength(2);
        expect(toasts).toEqual([t('toast.added_tracks', { count: 1 })]);
      });

      it('releases the files when it is closed', async () => {
        await openWindow();
        answer('secondary');
        await vi.waitFor(() => expect(getProRoomUploadRows()).toHaveLength(0));
      });

      it('retries as the same person after the presence re-entered behind it', async () => {
        await openWindow();
        await expirePresence();
        expect(shown[0]!.signal.aborted).toBe(false);
        answer('ok');
        await vi.waitFor(() => expect(started).toHaveLength(1));
        started[0]!.finish();
        await vi.waitFor(() => expect(names()).toContain('first.mp3'));
      });

      it('names the permission when Retry comes after the right was taken away', async () => {
        await openWindow();
        await authority(false);
        expect(toasts).toEqual([t('toast.media_management_required')]);
        answer('ok');
        await vi.waitFor(() => expect(shown).toHaveLength(2));
        expect(shown[1]).toMatchObject({
          leftOut: [[t('dialog.files_not_added.permission'), line('first.mp3')]],
          buttons: [t('common.close')],
        });
        expect(started).toHaveLength(0);
      });

      it('offers no retry when the right was taken away and given back', async () => {
        await openWindow();
        await authority(false);
        await authority(true);
        answer('ok');
        await vi.waitFor(() => expect(shown).toHaveLength(2));
        expect(shown[1]).toMatchObject({
          leftOut: [[t('dialog.files_not_added.interrupted'), line('first.mp3')]],
          buttons: [t('common.close')],
        });
      });

      it('closes with the room', async () => {
        await openWindow();
        requestProRoomLeave();
        await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
        expect(getProRoomUploadRows()).toHaveLength(0);
        expect(shown[0]!.signal.aborted).toBe(true);
        expect(toasts).toEqual([]);
      });
    });

    describe('when files could not go up because a right is gone', () => {
      let toasts: string[];
      let stopListening: () => void;

      beforeEach(() => {
        toasts = [];
        stopListening = bus.on('ui:show-toast', (message) => {
          toasts.push(String(message));
        });
      });
      afterEach(() => stopListening());

      const required = () => t('toast.media_management_required');

      function projectAnonymous() {
        const anonymous = {
          memberId: 'member_anonymous_20',
          memberDisplayNumber: 3,
          isAuthenticated: false,
          displayName: 'Peer 3',
          role: 'member' as const,
          capabilities: [],
        };
        canonical = {
          ...canonical,
          revision: canonical.revision + 1,
          presence: {
            ...canonical.presence,
            revision: canonical.presence.revision + 1,
            participants: canonical.presence.participants.map((participant) => ({
              ...participant,
              ...anonymous,
            })),
          },
          viewer: { ...canonical.viewer!, ...anonymous },
          administrators: canonical.administrators.map((administrator) => ({
            ...administrator,
            onlineDeviceCount: 0,
          })),
        };
        return canonical;
      }

      it('says once why the files are gone after the permission was taken away', async () => {
        addTwoFiles();
        await vi.waitFor(() => expect(started).toHaveLength(1));
        await authority(false);
        expect(getProRoomUploadRows()).toHaveLength(0);
        expect(toasts).toEqual([required()]);
        await authority(true);
        await authority(false);
        expect(toasts).toEqual([required()]);
      });

      it('says so after a sign-out, once the room has confirmed it', async () => {
        addTwoFiles();
        await vi.waitFor(() => expect(started).toHaveLength(1));
        let confirm!: () => void;
        vi.spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount').mockImplementation(
          () =>
            new Promise((resolve) => {
              confirm = () =>
                resolve({ ok: true, detached: true, snapshot: projectAnonymous() } as never);
            }),
        );
        setAccountAnonymous(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(getProRoomUploadRows()).toHaveLength(2);
        expect(toasts).toEqual([]);
        confirm();
        await vi.waitFor(() => expect(getProRoomUploadRows()).toHaveLength(0));
        expect(toasts).toEqual([required()]);
      });

      it('names the reason for a file that waits for an answer in the failure window', async () => {
        vi.spyOn(dialog, 'showDialog').mockImplementation(() => new Promise(() => {}));
        upload.mockRejectedValueOnce(new ProRoomApiError('NETWORK_ERROR'));
        handleProRoomFiles([new File(['1234'], 'first.mp3', { type: 'audio/mp3' })]);
        await vi.waitFor(() => expect(dialog.showDialog).toHaveBeenCalledOnce());
        await authority(false);
        expect(toasts).toEqual([required()]);
      });

      it('adds nothing to a failure window that already names the permission', async () => {
        vi.spyOn(dialog, 'showDialog').mockImplementation(() => new Promise(() => {}));
        upload.mockRejectedValueOnce(new ProRoomApiError('PERMISSION_REQUIRED', 403));
        handleProRoomFiles([new File(['1234'], 'first.mp3', { type: 'audio/mp3' })]);
        await vi.waitFor(() => expect(dialog.showDialog).toHaveBeenCalledOnce());
        await authority(false);
        expect(toasts).toEqual([]);
      });

      it('stays silent when nothing was going up', async () => {
        await authority(false);
        expect(toasts).toEqual([]);
      });

      it('stays silent when the person leaves the room', async () => {
        addTwoFiles();
        await vi.waitFor(() => expect(started).toHaveLength(1));
        requestProRoomLeave();
        await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
        expect(getProRoomUploadRows()).toHaveLength(0);
        expect(toasts).toEqual([]);
      });
    });

    /** The presence lapsed: every heartbeat says so until a new incarnation entered. */
    async function expirePresence() {
      const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
      const answer = heartbeat.getMockImplementation()!;
      const reentered = {
        ...canonical,
        revision: canonical.revision + 1,
        viewer: { ...canonical.viewer!, presenceIncarnationId: 'presence_0000000003' },
      };
      const enter = vi
        .spyOn(ProRoomApiClient.prototype, 'enterPresence')
        .mockImplementation(async () => {
          heartbeat.mockImplementation(answer);
          canonical = { ...canonical, revision: reentered.revision, viewer: reentered.viewer };
          return canonical;
        });
      vi.mocked(ProRoomApiClient.prototype.createSignalingTicket).mockResolvedValue({
        ticket: `v1.${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
        expiresAtMs: Date.now() + 60_000,
        role: 'member',
        coordinatorEpoch: 1,
        presenceIncarnationId: 'presence_0000000003',
        ticketSequence: 1,
        pendingPlaybackTransition: null,
      });
      heartbeat.mockRejectedValue(new ProRoomApiError('PRESENCE_EXPIRED', 409));
      acceptProRoomRealtimeFrameForTests({
        type: 'pro-server-event',
        version: 1,
        roomCode: ROOM,
        coordinatorEpoch: 1,
        event: { type: 'pro-presence-snapshot', presenceRevision: canonical.presence.revision + 1 },
      });
      await vi.waitFor(() => expect(enter).toHaveBeenCalledOnce());
      await vi.waitFor(() =>
        expect(getState('room.context').capabilities).toContain('queue.mutate'),
      );
    }

    it('goes on with every unfinished file after an expired presence re-enters', async () => {
      addTwoFiles();
      await vi.waitFor(() => expect(started).toHaveLength(1));
      await expirePresence();
      await vi.waitFor(() => expect(started).toHaveLength(2));
      expect(started[0]!.signal.aborted).toBe(true);
      expect(started[1]!.name).toBe('first.mp3');
      started[1]!.finish();
      await vi.waitFor(() => expect(started).toHaveLength(3));
      started[2]!.finish();
      await vi.waitFor(() => expect(names()).toContain('second.mp3'));
      expect(names().filter((name) => name === 'first.mp3')).toHaveLength(1);
      expect(getProRoomUploadRows()).toHaveLength(0);
      // The selection goes on across the re-entry, so it is confirmed once and whole.
      expect(toasts).toEqual([t('toast.added_tracks', { count: 2 })]);
    });

    it.each([
      ['its presence ended', new ProRoomApiError('PRESENCE_EXPIRED', 409)],
      ['its sign-in lapsed', new ProRoomApiError('CAPABILITY_REQUIRED', 403)],
      [
        'the transfer broke off',
        Object.assign(new Error('offline'), { code: 'PRO_ROOM_MEDIA_UPLOAD_NETWORK' }),
      ],
    ])(
      'goes on with every file when the upload of a locked phone hears first that %s',
      async (_heard, failure) => {
        const show = vi.spyOn(dialog, 'showDialog');
        addTwoFiles();
        await vi.waitFor(() => expect(started).toHaveLength(1));
        // The page stood still for longer than a presence lasts.
        vi.setSystemTime(Date.now() + 50_000);
        started[0]!.fail(failure);
        await expirePresence();
        await vi.waitFor(() => expect(started).toHaveLength(2));
        expect(started[1]!.name).toBe('first.mp3');
        started[1]!.finish();
        await vi.waitFor(() => expect(started).toHaveLength(3));
        started[2]!.finish();
        await vi.waitFor(() => expect(names()).toContain('second.mp3'));
        expect(names().slice(-2)).toEqual(['first.mp3', 'second.mp3']);
        expect(show).not.toHaveBeenCalled();
        expect(toasts).toEqual([t('toast.added_tracks', { count: 2 })]);
      },
    );

    it('names a right that was taken away at once, without asking the room again', async () => {
      const show = vi
        .spyOn(dialog, 'showDialog')
        .mockResolvedValue({ action: 'ok' } as Awaited<ReturnType<typeof dialog.showDialog>>);
      handleProRoomFiles([new File(['1234'], 'first.mp3', { type: 'audio/mp3' })]);
      await vi.waitFor(() => expect(started).toHaveLength(1));
      const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
      heartbeat.mockClear();
      started[0]!.fail(new ProRoomApiError('CAPABILITY_REQUIRED', 403));
      await vi.waitFor(() => expect(show).toHaveBeenCalledOnce());
      expect(windowTexts(show.mock.calls[0]![0]).leftOut).toEqual([
        [t('dialog.files_not_added.permission'), line('first.mp3')],
      ]);
      expect(heartbeat).not.toHaveBeenCalled();
    });

    it('retries from a failure dialog that was open while the presence re-entered', async () => {
      let answer!: (result: { action: 'ok' }) => void;
      const show = vi
        .spyOn(dialog, 'showDialog')
        .mockImplementation(() => new Promise((resolve) => (answer = resolve as typeof answer)));
      upload.mockRejectedValueOnce(
        Object.assign(new Error('offline'), { code: 'PRO_ROOM_MEDIA_UPLOAD_NETWORK' }),
      );
      handleProRoomFiles([new File(['1234'], 'first.mp3', { type: 'audio/mp3' })]);
      await vi.waitFor(() => expect(show).toHaveBeenCalledOnce());
      await expirePresence();
      expect(started).toHaveLength(0);
      answer({ action: 'ok' });
      await vi.waitFor(() => expect(started).toHaveLength(1));
      started[0]!.finish();
      await vi.waitFor(() => expect(names()).toContain('first.mp3'));
    });

    it('does not add a file twice when it was committed as the presence expired', async () => {
      handleProRoomFiles([new File(['1234'], 'first.mp3', { type: 'audio/mp3' })]);
      await vi.waitFor(() => expect(started).toHaveLength(1));
      const update = vi.mocked(ProRoomApiClient.prototype.updateCompactSnapshot);
      const commit = update.getMockImplementation()!;
      update.mockImplementationOnce(async (input, signal) => {
        await commit(input);
        // The commit's answer is lost; the request ends with the session.
        return new Promise<never>((_resolve, reject) => {
          signal!.addEventListener('abort', () => reject(new ProRoomApiError('ABORTED')));
        });
      });
      upload.mock.calls[0]![0].retryState!.completion = {
        file: upload.mock.calls[0]![0].file,
        sha256: undefined,
        input: { code: ROOM, assetId: 'asset_same_person_up_1', idempotencyKey: 'k'.repeat(24) },
        expectedSource: {
          kind: 'pro-r2',
          assetId: 'asset_same_person_up_1',
          version: 1,
          byteLength: 4,
          mime: 'audio/mp3',
        },
      };
      started[0]!.finish();
      await vi.waitFor(() => expect(names()).toContain('first.mp3'));
      await expirePresence();
      await vi.waitFor(() => expect(getProRoomUploadRows()).toHaveLength(0));
      expect(started).toHaveLength(1);
      expect(names().filter((name) => name === 'first.mp3')).toHaveLength(1);
    });
  });
});
