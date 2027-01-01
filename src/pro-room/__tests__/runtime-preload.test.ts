/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, setState } from '../../core/state.ts';
import { t } from '../../i18n/index.ts';
import { setPlaybackTrackMeta } from '../../player/ownership.ts';
import type { QueueItemId } from '../../types/index.ts';
import { arrivingNextTrackId } from '../../storage/arriving-next-track.ts';
import { schedulePreload } from '../../storage/preload.ts';
import { ProRoomApiClient, ProRoomApiError, type ProRoomSignalingAccess } from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  capabilitiesForProRoomRole,
  type ProRoomR2Source,
  type ProRoomSnapshot,
} from '../contracts.ts';
import {
  handleProRoomTrackRemoval,
  preloadProRoomPlaylistFile,
  releaseUnreadableProRoomPlaylistFile,
  resolveProRoomPlaylistFile,
} from '../media-hooks.ts';
import { ProRoomMediaTransfer } from '../media-transfer.ts';
import {
  registerProPlaybackCommandHandler,
  routeProPlaybackCommand,
} from '../playback-authority-hooks.ts';
import { ServerProRoomNetworkBridge } from '../network-bridge.ts';
import { requestProRoomLeave } from '../lifecycle-hook.ts';
import { joinProRoom } from '../runtime.ts';
// Frames reach the runtime with the RO-29 invalidation spread drawn at 0.
import { acceptProRoomFrameWithoutSpread as acceptProRoomRealtimeFrameForTests } from './__helpers__/pro-invalidation-spread.ts';
import { proHeartbeat } from './__helpers__/pro-heartbeat.ts';
import { proSnapshot, recountProPlaylist } from './__helpers__/pro-snapshot.ts';
import * as toast from '../../ui/toast.ts';

const ROOM_CODE = '000001';
const PARTICIPANT_ID = 'participant_00001';
const CACHE_QUEUE_ITEM_ID = '30000000-0000-4000-8000-000000000001' as QueueItemId;
const PROMOTE_QUEUE_ITEM_ID = '30000000-0000-4000-8000-000000000002' as QueueItemId;

const CACHE_SOURCE: ProRoomR2Source = {
  kind: 'pro-r2',
  assetId: 'asset_00000000001',
  version: 1,
  byteLength: 4,
  mime: 'audio/flac',
};
const PROMOTE_SOURCE: ProRoomR2Source = {
  kind: 'pro-r2',
  assetId: 'asset_00000000002',
  version: 1,
  byteLength: 4,
  mime: 'audio/flac',
};

const CACHE_FILE = new File(['warm'], 'cached-before-selection.flac', {
  type: 'audio/flac',
});
const PROMOTED_FILE = new File(['play'], 'promoted-in-flight.flac', {
  type: 'audio/flac',
});

function roomSnapshot(): ProRoomSnapshot {
  return proSnapshot({
    roomCode: ROOM_CODE,
    status: 'active',
    runtime: 'awake',
    revision: 1,
    playlistRevision: 1,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [
      {
        queueItemId: CACHE_QUEUE_ITEM_ID,
        name: CACHE_FILE.name,
        source: CACHE_SOURCE,
      },
      {
        queueItemId: PROMOTE_QUEUE_ITEM_ID,
        name: PROMOTED_FILE.name,
        source: PROMOTE_SOURCE,
      },
    ],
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
          participantId: PARTICIPANT_ID,
          memberId: 'member_0000000001',
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Owner',
          devicePlatform: 'other',
          role: 'owner',
          capabilities: [...capabilitiesForProRoomRole('owner')],
          joinedAtMs: 1,
        },
      ],
    },
    quota: {
      limitBytes: PRO_ROOM_QUOTA_BYTES,
      perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
      usedBytes: CACHE_SOURCE.byteLength + PROMOTE_SOURCE.byteLength,
      reservedBytes: 0,
    },
    viewer: {
      memberId: 'member_0000000001',
      memberDisplayNumber: 0,
      isAuthenticated: true,
      participantId: PARTICIPANT_ID,
      presenceIncarnationId: 'presence_0000000001',
      displayName: 'Owner',
      role: 'owner',
      capabilities: [...capabilitiesForProRoomRole('owner')],
    },
    administrators: [
      {
        memberId: 'member_0000000001',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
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

function signalingAccess(): ProRoomSignalingAccess {
  return {
    ticket: `v1.${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
    expiresAtMs: Date.now() + 60_000,
    role: 'member',
    coordinatorEpoch: 1,
    presenceIncarnationId: 'presence_0000000001',
    ticketSequence: 1,
    pendingPlaybackTransition: null,
  };
}

describe('PRO room runtime preload adoption', { concurrent: false }, () => {
  const restoreSpies: Array<{ mockRestore(): void }> = [];
  let download: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    const snapshot = roomSnapshot();
    restoreSpies.push(
      vi.spyOn(ProRoomApiClient.prototype, 'createSession').mockResolvedValue(snapshot),
      vi
        .spyOn(ProRoomApiClient.prototype, 'createSignalingTicket')
        .mockResolvedValue(signalingAccess()),
      vi.spyOn(ProRoomApiClient.prototype, 'getSystemAudioState').mockResolvedValue({
        generation: 0,
        status: 'idle',
        ownerParticipantId: null,
        claimExpiresAt: null,
        liveExpiresAt: null,
        publication: null,
      }),
      vi.spyOn(ProRoomApiClient.prototype, 'closePresenceOnUnload').mockResolvedValue(undefined),
      vi.spyOn(ProRoomApiClient.prototype, 'closeSessionFenced').mockResolvedValue(undefined),
      vi.spyOn(ServerProRoomNetworkBridge.prototype, 'connect').mockResolvedValue(undefined),
      vi.spyOn(ServerProRoomNetworkBridge.prototype, 'disconnect').mockImplementation(() => {}),
    );

    download = vi
      .spyOn(ProRoomMediaTransfer.prototype, 'download')
      .mockImplementation(async function (this: ProRoomMediaTransfer, input) {
        const file = input.source.assetId === CACHE_SOURCE.assetId ? CACHE_FILE : PROMOTED_FILE;
        this.cache.put(input.source, file);
        input.onProgress?.(1);
        return file;
      });
    restoreSpies.push(download);

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
  });

  afterEach(async () => {
    setState('files.current', null);
    const closeSession = vi.mocked(ProRoomApiClient.prototype.closeSessionFenced);
    const closeCallsBeforeLeave = closeSession.mock.calls.length;
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await vi.waitFor(() =>
      expect(closeSession.mock.calls.length).toBeGreaterThan(closeCallsBeforeLeave),
    );
    for (const spy of restoreSpies.splice(0).reverse()) spy.mockRestore();
  });

  it('reuses a completed cache hit even when resolveFile runs before queue selection', async () => {
    const header = vi.spyOn(toast, 'showLoader');
    restoreSpies.push(header);
    const preload = preloadProRoomPlaylistFile(CACHE_QUEUE_ITEM_ID);
    expect(preload).not.toBeNull();
    expect(getState('preload.downloadingQueueItemId')).toBe(CACHE_QUEUE_ITEM_ID);
    await expect(preload).resolves.toBe(CACHE_FILE);
    await vi.waitFor(() => expect(getState('preload.downloadingQueueItemId')).toBeNull());
    // Nobody waits for the next track, so the header says nothing about it.
    expect(header).not.toHaveBeenCalled();
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(
      getState('playlist.items').find((item) => item.queueItemId === CACHE_QUEUE_ITEM_ID)?.file,
    ).toBeUndefined();

    const callsBeforeResolve = download.mock.calls.length;
    const resolved = resolveProRoomPlaylistFile(CACHE_QUEUE_ITEM_ID);

    await expect(resolved).resolves.toBe(CACHE_FILE);
    expect(download).toHaveBeenCalledTimes(callsBeforeResolve);
  });

  describe('a next-track download that the network ended', () => {
    const nextTrackDownloads = () =>
      download.mock.calls.filter(
        ([input]: Parameters<ProRoomMediaTransfer['download']>) =>
          input.source.assetId === PROMOTE_SOURCE.assetId,
      );
    const offline = () => new Error('PRO_ROOM_MEDIA_DOWNLOAD_NETWORK');

    /** The control channel opens again: the runtime listens to every bridge. */
    async function openChannel(): Promise<void> {
      class OpeningWebSocket extends EventTarget {
        static readonly CONNECTING = 0;
        static readonly OPEN = 1;
        readyState = OpeningWebSocket.CONNECTING;
        constructor() {
          super();
          queueMicrotask(() => {
            this.readyState = OpeningWebSocket.OPEN;
            this.dispatchEvent(new Event('open'));
          });
        }
        send(): void {}
        close(): void {}
      }
      vi.stubGlobal('WebSocket', OpeningWebSocket);
      vi.stubGlobal('__MUSIXQUARE_TRANSPORT__', {
        provider: 'cloudflare',
        signalingUrl: 'wss://signal.example.test/api/rooms',
      });
      await new ServerProRoomNetworkBridge().reconfigure(roomSnapshot(), {
        ...signalingAccess(),
        ticket: `${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
      });
    }

    beforeEach(() => {
      vi.useFakeTimers();
      setState('playlist.currentQueueItemId', CACHE_QUEUE_ITEM_ID);
      download.mockClear();
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    it.each(['online', 'channel', 'heartbeat'] as const)(
      'starts again once when the network is back (%s)',
      async (signal) => {
        const heartbeat = vi
          .spyOn(ProRoomApiClient.prototype, 'heartbeat')
          .mockResolvedValue(proHeartbeat(roomSnapshot()));
        restoreSpies.push(heartbeat);
        await vi.advanceTimersByTimeAsync(0);
        download.mockRejectedValueOnce(offline());
        schedulePreload(0);
        await vi.advanceTimersByTimeAsync(5_000);
        expect(nextTrackDownloads()).toHaveLength(1);
        expect(getState('preload.nextQueueItemId')).toBeNull();

        if (signal === 'online') window.dispatchEvent(new Event('online'));
        else if (signal === 'channel') await openChannel();
        else {
          heartbeat.mockRejectedValueOnce(new ProRoomApiError('NETWORK_ERROR'));
          for (let request = 0; request < 2; request += 1) {
            acceptProRoomRealtimeFrameForTests({
              type: 'pro-server-event',
              version: 1,
              roomCode: ROOM_CODE,
              coordinatorEpoch: 1,
              event: { type: 'pro-room-invalidated', roomRevision: 1 },
            });
            await vi.advanceTimersByTimeAsync(100);
          }
        }
        await vi.advanceTimersByTimeAsync(1_000);
        expect(nextTrackDownloads()).toHaveLength(2);
        expect(getState('preload.nextQueueItemId')).toBe(PROMOTE_QUEUE_ITEM_ID);

        // The file is here: another return downloads nothing.
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(5_000);
        expect(nextTrackDownloads()).toHaveLength(2);
      },
    );

    it('waits for a return and tries once for each', async () => {
      download.mockRejectedValue(offline());
      schedulePreload(0);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(nextTrackDownloads()).toHaveLength(1);
      // Nothing comes while the network is away, so the row shows its note.
      expect(arrivingNextTrackId()).toBeNull();
      for (const downloads of [2, 3]) {
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(10_000);
        expect(nextTrackDownloads()).toHaveLength(downloads);
      }
    });

    it('starts again at once when the network came back before the download gave up', async () => {
      restoreSpies.push(
        vi.spyOn(ServerProRoomNetworkBridge.prototype, 'connected', 'get').mockReturnValue(true),
      );
      let giveUp!: (error: Error) => void;
      download.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            giveUp = reject;
          }),
      );
      schedulePreload(0);
      await vi.advanceTimersByTimeAsync(100);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(nextTrackDownloads()).toHaveLength(1);
      expect(arrivingNextTrackId()).toBe(PROMOTE_QUEUE_ITEM_ID);

      giveUp(offline());
      await vi.advanceTimersByTimeAsync(1_000);
      expect(nextTrackDownloads()).toHaveLength(2);
      expect(getState('preload.nextQueueItemId')).toBe(PROMOTE_QUEUE_ITEM_ID);
      expect(arrivingNextTrackId()).toBeNull();
    });
  });

  it('downloads the room copy again once the uploaded file is gone from this device', async () => {
    await preloadProRoomPlaylistFile(PROMOTE_QUEUE_ITEM_ID);
    const cache = (download.mock.contexts[0] as ProRoomMediaTransfer).cache;
    cache.putUploadedOriginal(
      CACHE_SOURCE,
      new File(['mine'], CACHE_FILE.name, { type: 'audio/flac' }),
    );
    setState('playlist.currentQueueItemId', CACHE_QUEUE_ITEM_ID);
    const row = () =>
      getState('playlist.items').find((item) => item.queueItemId === CACHE_QUEUE_ITEM_ID);
    const uploaded = (await resolveProRoomPlaylistFile(CACHE_QUEUE_ITEM_ID))!;
    expect(row()?.file).toBe(uploaded);
    const downloads = download.mock.calls.length;

    // A file that is still there stays, so a decoder failure stays final.
    await expect(releaseUnreadableProRoomPlaylistFile(CACHE_QUEUE_ITEM_ID, uploaded)).resolves.toBe(
      false,
    );
    expect(row()?.file).toBe(uploaded);

    const gone = () =>
      ({
        arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotFoundError')),
      }) as unknown as Blob;
    vi.spyOn(uploaded, 'slice').mockImplementation(gone);
    await expect(releaseUnreadableProRoomPlaylistFile(CACHE_QUEUE_ITEM_ID, uploaded)).resolves.toBe(
      true,
    );
    expect(row()?.file).toBeUndefined();
    await expect(resolveProRoomPlaylistFile(CACHE_QUEUE_ITEM_ID)).resolves.toBe(CACHE_FILE);
    expect(download).toHaveBeenCalledTimes(downloads + 1);

    // The downloaded copy is never dropped this way, so nothing downloads in a loop.
    const slice = vi.spyOn(CACHE_FILE, 'slice').mockImplementation(gone);
    await expect(
      releaseUnreadableProRoomPlaylistFile(CACHE_QUEUE_ITEM_ID, CACHE_FILE),
    ).resolves.toBe(false);
    slice.mockRestore();
    expect(row()?.file).toBe(CACHE_FILE);
  });

  it('lets foreground promotion bypass the encoded background-overlap skip', async () => {
    setState('files.current', {
      queueItemId: CACHE_QUEUE_ITEM_ID,
      indexHint: 0,
      name: 'large-current.flac',
      sessionId: 7,
      blob: { size: PRO_ROOM_MAX_ASSET_BYTES } as Blob,
      mime: 'audio/flac',
      size: PRO_ROOM_MAX_ASSET_BYTES,
    });

    const preload = preloadProRoomPlaylistFile(PROMOTE_QUEUE_ITEM_ID);
    expect(getState('preload.downloadingQueueItemId')).toBe(PROMOTE_QUEUE_ITEM_ID);
    const foreground = resolveProRoomPlaylistFile(PROMOTE_QUEUE_ITEM_ID);
    expect(getState('preload.downloadingQueueItemId')).toBeNull();

    expect(preload).not.toBeNull();
    expect(foreground).toBe(preload);
    await expect(foreground).resolves.toBe(PROMOTED_FILE);
    expect(
      download.mock.calls.filter(
        ([input]: Parameters<ProRoomMediaTransfer['download']>) =>
          input.source.assetId === PROMOTE_SOURCE.assetId,
      ),
    ).toHaveLength(1);
  });

  it('says once per track that it could not be loaded while the room retries it', async () => {
    const toasts: string[] = [];
    const stopListening = bus.on('ui:show-toast', (message) => {
      toasts.push(String(message));
    });
    const attempt = async (queueItemId: QueueItemId): Promise<void> => {
      setState('playlist.currentQueueItemId', queueItemId);
      await resolveProRoomPlaylistFile(queueItemId)?.catch(() => undefined);
    };
    download.mockRejectedValue(new Error('PRO_ROOM_MEDIA_DOWNLOAD_NETWORK'));
    try {
      await attempt(CACHE_QUEUE_ITEM_ID);
      await attempt(CACHE_QUEUE_ITEM_ID);
      expect(download).toHaveBeenCalledTimes(2);
      expect(toasts).toEqual([t('pro.track_load_failed')]);

      // Another track, and coming back to this one, are told again.
      await attempt(PROMOTE_QUEUE_ITEM_ID);
      await attempt(CACHE_QUEUE_ITEM_ID);
      expect(toasts).toHaveLength(3);

      // A person pressing a playback control asked again.
      const release = registerProPlaybackCommandHandler(() => undefined);
      routeProPlaybackCommand({
        kind: 'play',
        queueItemId: CACHE_QUEUE_ITEM_ID,
        positionSeconds: 0,
      });
      release();
      await attempt(CACHE_QUEUE_ITEM_ID);
      expect(toasts).toHaveLength(4);
    } finally {
      stopListening();
    }
  });

  it('refreshes the authoritative snapshot from an exact server invalidation hint', async () => {
    const next = { ...roomSnapshot(), revision: 2, playlistRevision: 2 };
    const refresh = vi
      .spyOn(ProRoomApiClient.prototype, 'heartbeat')
      .mockResolvedValue(proHeartbeat(next));

    acceptProRoomRealtimeFrameForTests({
      type: 'pro-server-event',
      version: 1,
      roomCode: ROOM_CODE,
      coordinatorEpoch: 2,
      event: { type: 'pro-room-invalidated', roomRevision: 2, playlistRevision: 2 },
    });
    await Promise.resolve();
    expect(refresh).not.toHaveBeenCalled();

    acceptProRoomRealtimeFrameForTests({
      type: 'pro-server-event',
      version: 1,
      roomCode: ROOM_CODE,
      coordinatorEpoch: 1,
      event: { type: 'pro-room-invalidated', roomRevision: 2, playlistRevision: 2 },
    });
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    refresh.mockRestore();
  });

  it('renders server-fanned-out queue additions once in authoritative revision order', async () => {
    const messages: string[] = [];
    const off = bus.on('chat:system-message', (text) => messages.push(text));
    const later = {
      type: 'pro-queue-addition' as const,
      version: 1 as const,
      roomCode: ROOM_CODE,
      coordinatorEpoch: 1,
      playlistRevision: 4,
      eventId: 'qa_000001_4_6',
      actorName: 'Later bot',
      count: 2,
    };
    const earlier = {
      ...later,
      playlistRevision: 3,
      eventId: 'qa_000001_3_5',
      actorName: 'Earlier bot',
      count: 1,
    };

    const serverFrame = (addition: typeof later | typeof earlier, coordinatorEpoch = 1) => ({
      type: 'pro-server-event' as const,
      version: 1 as const,
      roomCode: ROOM_CODE,
      coordinatorEpoch,
      event: {
        type: 'pro-room-invalidated',
        roomRevision: 6,
        playlistRevision: addition.playlistRevision,
        addition,
      },
    });

    const accepted = { ...roomSnapshot(), revision: 6, playlistRevision: 4 };
    const refresh = vi
      .spyOn(ProRoomApiClient.prototype, 'heartbeat')
      .mockResolvedValue(proHeartbeat(accepted));
    acceptProRoomRealtimeFrameForTests(serverFrame(later));
    acceptProRoomRealtimeFrameForTests(serverFrame(earlier));
    acceptProRoomRealtimeFrameForTests(serverFrame(later));
    acceptProRoomRealtimeFrameForTests(
      serverFrame(
        {
          ...later,
          coordinatorEpoch: 2,
          eventId: 'qa_000001_5_7',
        },
        2,
      ),
    );

    // The server event itself is only a hint. Its paired heartbeat accepts the
    // canonical playlist revision before the queued system rows are rendered.
    await vi.waitFor(() => expect(messages).toHaveLength(2));
    expect(refresh).toHaveBeenCalled();
    expect(messages[0]).toContain('Earlier bot');
    expect(messages[1]).toContain('Later bot');

    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        ...earlier,
        playlistRevision: 2,
        eventId: 'qa_000001_2_4',
        actorName: 'Late old bot',
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(messages).toHaveLength(2);
    refresh.mockRestore();
    off();
  });

  it('clears stale playback metadata when an accepted projection empties the room', async () => {
    setState('playlist.currentQueueItemId', CACHE_QUEUE_ITEM_ID);
    setPlaybackTrackMeta({
      type: 'youtube',
      name: 'Deleted title',
      title: 'Deleted title',
      videoId: 'deletedVideo',
      playlistId: null,
    });
    setState('files.current', {
      queueItemId: CACHE_QUEUE_ITEM_ID,
      indexHint: 0,
      name: CACHE_FILE.name,
      sessionId: 9,
      blob: CACHE_FILE,
      mime: CACHE_FILE.type,
      size: CACHE_FILE.size,
    });
    const update = vi
      .spyOn(ProRoomApiClient.prototype, 'updateCompactSnapshot')
      .mockImplementation(async (input) =>
        recountProPlaylist({
          ...roomSnapshot(),
          revision: input.baseRevision + 1,
          playlistRevision: input.baseRevision + 1,
          playlist: [],
          currentQueueItemId: null,
          playback: {
            ...roomSnapshot().playback,
            revision: 1,
            queueItemId: null,
            state: 'idle' as const,
          },
        }),
      );
    const deleteAsset = vi
      .spyOn(ProRoomMediaTransfer.prototype, 'deleteAsset')
      .mockResolvedValue({ assetId: CACHE_SOURCE.assetId, quota: roomSnapshot().quota });

    expect(handleProRoomTrackRemoval([CACHE_QUEUE_ITEM_ID, PROMOTE_QUEUE_ITEM_ID])).toBe(true);

    await vi.waitFor(() => expect(getState('playlist.items')).toEqual([]));
    expect(update).toHaveBeenCalledOnce();
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(getState('player.currentTrackMeta')).toBeNull();
    expect(getState('files.current')).toBeNull();
    deleteAsset.mockRestore();
    update.mockRestore();
  });
});
