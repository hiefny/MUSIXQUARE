/**
 * @vitest-environment jsdom
 *
 * An in-room re-entry after a lapsed presence: the same room comes back, so the
 * files downloaded here stay and the media that still runs is only aligned.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { createDefaultRoomEffectsState } from '../../core/room-effects.ts';
import * as sessionReset from '../../core/session-reset.ts';
import { getState, resetState } from '../../core/state.ts';
import type { QueueItemId } from '../../types/index.ts';
import { ProRoomApiClient, ProRoomApiError, type ProRoomSignalingAccess } from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  capabilitiesForProRoomRole,
  type ProRoomPlaybackCheckpoint,
  type ProRoomR2Source,
  type ProRoomSnapshot,
} from '../contracts.ts';
import { requestProRoomLeave } from '../lifecycle-hook.ts';
import { preloadProRoomPlaylistFile, resolveProRoomPlaylistFile } from '../media-hooks.ts';
import { ProRoomMediaTransfer } from '../media-transfer.ts';
import { ServerProRoomNetworkBridge } from '../network-bridge.ts';
import * as serverClock from '../network-bridge.ts';
import {
  registerProPlaybackMediaEndpoint,
  type ProPlaybackMediaEndpoint,
} from '../playback-authority-hooks.ts';
import { joinProRoom } from '../runtime.ts';
import { installProClockSnapshotMocks } from './__helpers__/pro-clock-fixture.ts';
import { proHeartbeat } from './__helpers__/pro-heartbeat.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';

const ROOM = '000001';
const OTHER_ROOM = '000002';
const FIRST = '57000000-0000-4000-8000-000000000001' as QueueItemId;
const NEXT = '57000000-0000-4000-8000-000000000002' as QueueItemId;
const ENTERED = 'presence_0000000001';
const REENTERED = 'presence_0000000002';

function source(suffix: string): ProRoomR2Source {
  return {
    kind: 'pro-r2',
    assetId: `asset_0000000000${suffix}`,
    version: 1,
    byteLength: 4,
    mime: 'audio/flac',
  };
}

function checkpoint(overrides: Partial<ProRoomPlaybackCheckpoint> = {}): ProRoomPlaybackCheckpoint {
  return {
    coordinatorEpoch: 1,
    revision: 3,
    state: 'paused',
    queueItemId: FIRST,
    positionSeconds: 42,
    youtubeVideoId: null,
    youtubeSubIndex: null,
    updatedAtMs: 10_000,
    ...overrides,
  };
}

function room(overrides: Partial<ProRoomSnapshot> = {}, presence = ENTERED): ProRoomSnapshot {
  const capabilities = [...capabilitiesForProRoomRole('owner')];
  const member = {
    memberId: 'member_0000000001',
    memberDisplayNumber: 0,
    isAuthenticated: true,
    displayName: 'Owner',
    role: 'owner' as const,
  };
  return proSnapshot({
    roomCode: ROOM,
    status: 'active',
    runtime: 'awake',
    revision: presence === ENTERED ? 5 : 9,
    playlistRevision: 1,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [
      { queueItemId: FIRST, name: 'first.flac', source: source('1') },
      { queueItemId: NEXT, name: 'next.flac', source: source('2') },
    ],
    currentQueueItemId: FIRST,
    playback: checkpoint(),
    presence: {
      coordinatorEpoch: 1,
      revision: presence === ENTERED ? 1 : 2,
      participants: [
        {
          ...member,
          participantId: 'participant_00001',
          devicePlatform: 'other',
          capabilities,
          joinedAtMs: 1,
        },
      ],
    },
    quota: {
      limitBytes: PRO_ROOM_QUOTA_BYTES,
      perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
      usedBytes: 8,
      reservedBytes: 0,
    },
    viewer: {
      ...member,
      participantId: 'participant_00001',
      presenceIncarnationId: presence,
      capabilities,
    },
    administrators: [
      {
        ...member,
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
}

function access(presenceIncarnationId: string): ProRoomSignalingAccess {
  return {
    ticket: `v1.${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
    expiresAtMs: Date.now() + 60_000,
    role: 'member',
    coordinatorEpoch: 1,
    presenceIncarnationId,
    ticketSequence: 1,
    pendingPlaybackTransition: null,
  };
}

const api = ProRoomApiClient.prototype;

describe('media across an in-room re-entry', { concurrent: false }, () => {
  let prepareMedia: Mock<ProPlaybackMediaEndpoint['prepare']>;
  let commitMedia: Mock<ProPlaybackMediaEndpoint['commit']>;
  let download: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetState();
    installProClockSnapshotMocks(serverClock, { retainSuccessfulAcquisition: true });
    vi.spyOn(api, 'createSession').mockResolvedValue(room());
    vi.spyOn(api, 'createSignalingTicket').mockResolvedValue(access(ENTERED));
    vi.spyOn(api, 'heartbeat').mockResolvedValue(proHeartbeat(room()));
    vi.spyOn(api, 'enterPresence').mockResolvedValue(room({}, REENTERED));
    vi.spyOn(api, 'reportMediaDuration').mockResolvedValue(undefined);
    vi.spyOn(api, 'getSettingsSync').mockResolvedValue({
      schemaVersion: 1,
      view: 'settings-sync',
      roomCode: ROOM,
      revision: 0,
      updatedAtMs: 1,
      masterVolume: 1,
      effects: createDefaultRoomEffectsState(),
    });
    vi.spyOn(api, 'getQueueMode').mockResolvedValue({
      schemaVersion: 1,
      view: 'queue-mode',
      roomCode: ROOM,
      revision: 0,
      playlistRevision: 1,
      updatedAtMs: 1,
      repeatMode: 0,
      shuffleEnabled: false,
      shuffleOrder: [],
    });
    vi.spyOn(api, 'getSystemAudioState').mockResolvedValue({
      generation: 0,
      status: 'idle',
      ownerParticipantId: null,
      claimExpiresAt: null,
      liveExpiresAt: null,
      publication: null,
    });
    vi.spyOn(api, 'closePresenceOnUnload').mockResolvedValue(undefined);
    vi.spyOn(api, 'closeSessionFenced').mockResolvedValue(undefined);
    const bridge = ServerProRoomNetworkBridge.prototype;
    vi.spyOn(bridge, 'connect').mockResolvedValue(undefined);
    vi.spyOn(bridge, 'disconnect').mockImplementation(() => {});
    vi.spyOn(bridge, 'waitForFreshClockCalibration').mockResolvedValue(true);
    vi.spyOn(sessionReset, 'scheduleDocumentReload').mockImplementation(() => {});
    download = vi
      .spyOn(ProRoomMediaTransfer.prototype, 'download')
      .mockImplementation(async function (this: ProRoomMediaTransfer, input) {
        const file = new File(['song'], 'song.flac', { type: 'audio/flac' });
        this.cache.put(input.source, file);
        return file;
      });

    prepareMedia = vi.fn<ProPlaybackMediaEndpoint['prepare']>(async (request) => ({
      status: 'ready',
      authority: request.authority,
      queueItemId: request.queueItemId,
      mediaKind: request.youtubeVideoId ? 'youtube' : 'file',
      durationSeconds: 180,
      youtubeSubIndex: request.youtubeSubIndex ?? null,
      youtubeVideoId: request.youtubeVideoId ?? null,
    }));
    commitMedia = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => ({
      status: 'applied',
      authority: request.authority,
    }));
    registerProPlaybackMediaEndpoint({ prepare: prepareMedia, commit: commitMedia });
  });

  afterEach(async () => {
    await leave();
    registerProPlaybackMediaEndpoint(null);
    vi.restoreAllMocks();
    resetState();
  });

  /** Leaves the room and waits for its last request. */
  async function leave(): Promise<void> {
    const closes = vi.mocked(api.closeSessionFenced).mock.calls.length;
    const entered = getState('room.context').kind === 'pro';
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    if (!entered) return;
    await vi.waitFor(() =>
      expect(vi.mocked(api.closeSessionFenced).mock.calls.length).toBeGreaterThan(closes),
    );
  }

  async function join(): Promise<void> {
    await joinProRoom({ code: ROOM, pin: '12345678' });
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalled());
    await preloadProRoomPlaylistFile(NEXT)?.catch(() => undefined);
    await resolveProRoomPlaylistFile(NEXT);
    prepareMedia.mockClear();
    commitMedia.mockClear();
    download.mockClear();
  }

  /** The next heartbeat hears that the presence lapsed; the room then answers the entry. */
  async function reenter(back: ProRoomSnapshot): Promise<void> {
    vi.mocked(api.heartbeat).mockRejectedValueOnce(new ProRoomApiError('PRESENCE_EXPIRED', 409));
    vi.mocked(api.heartbeat).mockResolvedValue(proHeartbeat(back));
    vi.mocked(api.enterPresence).mockResolvedValue(back);
    vi.mocked(api.createSignalingTicket).mockResolvedValue(access(REENTERED));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() =>
      expect(getState('room.context').capabilities).toContain('playback.control'),
    );
    await vi.waitFor(() => expect(api.enterPresence).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it('keeps the files downloaded here for the same room', async () => {
    await join();
    await reenter(room({}, REENTERED));
    await expect(resolveProRoomPlaylistFile(NEXT)).resolves.toMatchObject({ size: 4 });
    const again = download.mock.calls.filter(
      ([input]: Parameters<ProRoomMediaTransfer['download']>) =>
        input.source.assetId === source('2').assetId,
    );
    expect(again).toHaveLength(0);
  });

  it('lets go of a next track that was on its way when the presence lapsed', async () => {
    await joinProRoom({ code: ROOM, pin: '12345678' });
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalled());
    download.mockImplementationOnce(
      (input: Parameters<ProRoomMediaTransfer['download']>[0]) =>
        new Promise<File>((_resolve, reject) => {
          input.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('The presence lapsed', 'AbortError')),
            { once: true },
          );
        }),
    );
    const next = preloadProRoomPlaylistFile(NEXT);
    expect(getState('preload.downloadingQueueItemId')).toBe(NEXT);

    let answer!: (snapshot: ProRoomSnapshot) => void;
    vi.mocked(api.heartbeat).mockRejectedValueOnce(new ProRoomApiError('PRESENCE_EXPIRED', 409));
    vi.mocked(api.heartbeat).mockResolvedValue(proHeartbeat(room({}, REENTERED)));
    vi.mocked(api.createSignalingTicket).mockResolvedValue(access(REENTERED));
    vi.mocked(api.enterPresence).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(api.enterPresence).toHaveBeenCalledOnce());
    await expect(next).resolves.toBeNull();
    expect(getState('preload.downloadingQueueItemId')).toBeNull();
    commitMedia.mockClear();
    answer(room({}, REENTERED));
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalled());
  });

  it('keeps the playlist switcher on screen while the entry is on its way', async () => {
    await join();
    expect(getState('playlist.slots')).not.toBeNull();
    let answer!: (snapshot: ProRoomSnapshot) => void;
    vi.mocked(api.heartbeat).mockRejectedValueOnce(new ProRoomApiError('PRESENCE_EXPIRED', 409));
    vi.mocked(api.heartbeat).mockResolvedValue(proHeartbeat(room({}, REENTERED)));
    vi.mocked(api.createSignalingTicket).mockResolvedValue(access(REENTERED));
    vi.mocked(api.enterPresence).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(api.enterPresence).toHaveBeenCalledOnce());
    expect(getState('playlist.slots')).not.toBeNull();
    expect(getState('room.context').capabilities).toEqual([]);
    answer(room({}, REENTERED));
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalled());
    expect(getState('playlist.slots')).not.toBeNull();
  });

  it.each([
    ['leaving the room', async () => leave()],
    [
      'a re-entry that the room refuses',
      async () => {
        vi.mocked(api.heartbeat).mockRejectedValueOnce(
          new ProRoomApiError('PRESENCE_EXPIRED', 409),
        );
        vi.mocked(api.enterPresence).mockRejectedValue(
          new ProRoomApiError('SESSION_REQUIRED', 401),
        );
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
  ])('drops the files after %s', async (_label, end) => {
    await join();
    await end();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    // The same room, joined afresh, and another one start without files.
    for (const code of [ROOM, OTHER_ROOM]) {
      vi.mocked(api.createSession).mockResolvedValue(room({ roomCode: code }));
      vi.mocked(api.heartbeat).mockResolvedValue(proHeartbeat(room({ roomCode: code })));
      vi.mocked(api.createSignalingTicket).mockResolvedValue(access(ENTERED));
      download.mockClear();
      await joinProRoom({ code, pin: '12345678' });
      await resolveProRoomPlaylistFile(NEXT);
      expect(download).toHaveBeenCalled();
      await leave();
    }
  });

  it.each(['paused', 'playing'] as const)(
    'aligns the media that still runs instead of preparing it again (%s)',
    async (state) => {
      await join();
      const updatedAtMs = Date.now() - 5_000;
      await reenter(room({ playback: checkpoint({ revision: 4, state, updatedAtMs }) }, REENTERED));
      expect(prepareMedia).not.toHaveBeenCalled();
      expect(commitMedia).toHaveBeenCalledOnce();
      const request = commitMedia.mock.calls[0]![0];
      expect(request).toMatchObject({
        committedPlaybackRevision: 4,
        queueItemId: FIRST,
        state,
        keepsResidentMedia: true,
      });
      expect(request.authority.transitionId).toBeNull();
      if (state === 'paused') expect(request.positionSeconds).toBe(42);
      else expect(request.positionSeconds).toBeGreaterThanOrEqual(46.5);
    },
  );

  it('tells the room at every try where the media it plays is by then', async () => {
    const playing = room({
      playback: checkpoint({ state: 'playing', updatedAtMs: Date.now() - 5_000 }),
    });
    let positionSeconds: number | null = 79;
    const readRunningPosition = vi.fn<NonNullable<ProPlaybackMediaEndpoint['readRunningPosition']>>(
      () => (positionSeconds === null ? null : { positionSeconds, durationSeconds: 180 }),
    );
    registerProPlaybackMediaEndpoint({
      prepare: prepareMedia,
      commit: commitMedia,
      readRunningPosition,
    });
    vi.mocked(api.createSession).mockResolvedValue(playing);
    vi.mocked(api.heartbeat).mockResolvedValue(proHeartbeat(playing));
    await join();

    vi.mocked(api.heartbeat).mockRejectedValueOnce(new ProRoomApiError('PRESENCE_EXPIRED', 409));
    vi.mocked(api.enterPresence).mockRejectedValue(new ProRoomApiError('NETWORK_ERROR'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(api.enterPresence).toHaveBeenCalledOnce());
    positionSeconds = 85;
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(api.enterPresence).toHaveBeenCalledTimes(2));
    // The track ended before the network came back.
    positionSeconds = null;
    commitMedia.mockClear();
    vi.mocked(api.enterPresence).mockResolvedValue(room({}, REENTERED));
    vi.mocked(api.heartbeat).mockResolvedValue(proHeartbeat(room({}, REENTERED)));
    vi.mocked(api.createSignalingTicket).mockResolvedValue(access(REENTERED));
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalled());

    const played = { queueItemId: FIRST, playbackRevision: 3, roomEpoch: 1 };
    expect(
      vi.mocked(api.enterPresence).mock.calls.map((call) => call[1]?.playingCheckpoint),
    ).toEqual([{ ...played, positionSeconds: 79 }, { ...played, positionSeconds: 85 }, null]);
  });

  it('prepares the track the room moved to meanwhile', async () => {
    await join();
    commitMedia.mockImplementation(async (request) => ({
      status: request.keepsResidentMedia ? 'failed' : 'applied',
      authority: request.authority,
      ...(request.keepsResidentMedia ? { reason: 'media-unavailable' as const } : {}),
    }));
    await reenter(
      room(
        { currentQueueItemId: NEXT, playback: checkpoint({ revision: 6, queueItemId: NEXT }) },
        REENTERED,
      ),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledTimes(2));
    expect(prepareMedia).toHaveBeenCalledOnce();
    expect(prepareMedia.mock.calls[0]![0]).toMatchObject({ queueItemId: NEXT });
    expect(commitMedia.mock.calls[1]![0].keepsResidentMedia).toBeUndefined();
  });

  it('prepares the first checkpoint of a room it enters anew', async () => {
    await join();
    await leave();
    await joinProRoom({ code: ROOM, pin: '12345678' });
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalled());
    expect(prepareMedia).toHaveBeenCalledOnce();
    expect(commitMedia.mock.calls[0]![0].keepsResidentMedia).toBeUndefined();
  });
});
