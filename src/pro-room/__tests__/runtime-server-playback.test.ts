/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { createDefaultRoomEffectsState } from '../../core/room-effects.ts';
import { setSettingsSyncEnabled } from '../../audio/effects.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { getManagedTimer } from '../../core/timers.ts';
import { capturePlaylistQueueModeState } from '../../player/playlist.ts';
import { createPlaylistSnapshot } from '../../player/queue-model.ts';
import { updateSubItemIds } from '../../youtube/_state.ts';
import { getPlaylistSubItems } from '../../youtube/queue-manifest.ts';
import type { QueueItemId } from '../../types/index.ts';
import { t } from '../../i18n/index.ts';
import * as toastUi from '../../ui/toast.ts';
import {
  ProRoomApiClient,
  ProRoomApiError,
  type ProRoomPlaybackCommitEvent,
  type ProRoomPlaybackPrepareEvent,
  type ProRoomSignalingAccess,
} from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  capabilitiesForProRoomRole,
  type ProRoomPlaybackCheckpoint,
  type ProRoomSnapshot,
} from '../contracts.ts';
import { requestProRoomLeave } from '../lifecycle-hook.ts';
import { handleProRoomTrackReorder } from '../media-hooks.ts';
import { ServerProRoomNetworkBridge } from '../network-bridge.ts';
import * as serverClock from '../network-bridge.ts';
import * as systemAudioBridge from '../system-audio-bridge.ts';
import { installProClockSnapshotMocks } from './__helpers__/pro-clock-fixture.ts';
import {
  isProPlaybackTrackSelectionPending,
  getProPlaybackTargetPosition,
  registerProPlaybackMediaEndpoint,
  registerProPlaybackCommandHandler,
  routeProPlaybackCommand,
  type ProPlaybackAuthorityToken,
  type ProPlaybackCommitResult,
  type ProPlaybackMediaEndpoint,
  type ProPlaybackPrepareResult,
} from '../playback-authority-hooks.ts';
import { ProRoomPlaybackController } from '../playback-controller.ts';
import { ProRoomSessionController } from '../session-controller.ts';
import { requestProRoomTransportRecovery } from '../transport-recovery.ts';
import { captureProRoomLocalPlaybackTimeline } from '../local-playback-timeline.ts';
import { refreshProSystemAudioState } from '../system-audio-service.ts';
import { restoreProPlaybackAfterSystemAudioRelease } from '../system-audio-bridge.ts';
import {
  joinProRoom,
  getActiveProRoomAdministrators,
  updateActiveProRoomAdministrator,
  revokeActiveProRoomAdministrator,
  kickActiveProRoomMember,
  kickActiveProRoomPresence,
  requestActiveProRoomPlaybackReconciliation,
  requestFirstAppendSelectionForTests,
  requestProRoomBackgroundReturnSync,
} from '../runtime.ts';
// Frames reach the runtime with the RO-29 invalidation spread drawn at 0.
import { acceptProRoomFrameWithoutSpread as acceptProRoomRealtimeFrameForTests } from './__helpers__/pro-invalidation-spread.ts';
import { idleProSystemAudio, proHeartbeat } from './__helpers__/pro-heartbeat.ts';
import {
  proAdministratorDirectory,
  proSnapshot,
  recountProPlaylist,
} from './__helpers__/pro-snapshot.ts';
// The Worker's barrier and COMMIT lead, from the copy pro-room-playback-timing.test.ts pins.
import {
  PRO_ROOM_PLAYBACK_COMMIT_LEAD_MS as COMMIT_LEAD_MS,
  PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS as BARRIER_MS,
} from './__helpers__/pro-room-playback-timing-copy.ts';

const nativeCreateSessionForQa20 = ProRoomApiClient.prototype.createSession;
const nativeHeartbeatForQa20 = ProRoomApiClient.prototype.heartbeat;

const ROOM_CODE = '000001';
const ROOM_EPOCH = 7;
const PARTICIPANT_ID = 'participant_00001';
const QUEUE_ITEM_ID = '40000000-0000-4000-8000-000000000001' as QueueItemId;
const VIDEO_ID = 'dQw4w9WgXcQ';
const ADDED_QUEUE_ITEM_ID = '40000000-0000-4000-8000-000000000002' as QueueItemId;
const ADDED_VIDEO_ID = 'M7lc1UVf-VE';
const TRANSITION_READY = `transition_${'a'.repeat(22)}`;
const TRANSITION_FAILED = `transition_${'b'.repeat(22)}`;
const TRANSITION_COMMIT = `transition_${'c'.repeat(22)}`;

function playback(
  revision: number,
  overrides: Partial<ProRoomPlaybackCheckpoint> = {},
): ProRoomPlaybackCheckpoint {
  return {
    coordinatorEpoch: ROOM_EPOCH,
    revision,
    state: revision === 0 ? 'idle' : 'playing',
    queueItemId: revision === 0 ? null : QUEUE_ITEM_ID,
    positionSeconds: 0,
    youtubeVideoId: revision === 0 ? null : VIDEO_ID,
    youtubeSubIndex: revision === 0 ? null : 0,
    updatedAtMs: 10_000 + revision,
    ...overrides,
  };
}

function snapshot(currentPlayback = playback(0)): ProRoomSnapshot {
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
        queueItemId: QUEUE_ITEM_ID,
        name: 'Server-authoritative track',
        source: { kind: 'youtube', videoId: VIDEO_ID },
      },
    ],
    currentQueueItemId: currentPlayback.queueItemId,
    playback: currentPlayback,
    presence: {
      coordinatorEpoch: ROOM_EPOCH,
      revision: 1,
      participants: [
        {
          participantId: PARTICIPANT_ID,
          memberId: 'member_0000000001',
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Equal member',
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
      usedBytes: 0,
      reservedBytes: 0,
    },
    viewer: {
      memberId: 'member_0000000001',
      memberDisplayNumber: 0,
      isAuthenticated: true,
      participantId: PARTICIPANT_ID,
      presenceIncarnationId: 'presence_0000000001',
      displayName: 'Equal member',
      role: 'owner',
      capabilities: [...capabilitiesForProRoomRole('owner')],
    },
    administrators: [
      {
        memberId: 'member_0000000001',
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

function signalingAccess(): ProRoomSignalingAccess {
  return {
    ticket: `v1.${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
    expiresAtMs: Date.now() + 60_000,
    role: 'member',
    coordinatorEpoch: ROOM_EPOCH,
    presenceIncarnationId: 'presence_0000000001',
    ticketSequence: 1,
    pendingPlaybackTransition: null,
  };
}

function prepareEvent(transitionId: string, basePlaybackRevision = 0): ProRoomPlaybackPrepareEvent {
  const serverTimeMs = Date.now();
  return {
    type: 'pro-playback-prepare',
    transitionId,
    serverTimeMs,
    deadlineAtMs: serverTimeMs + BARRIER_MS,
    basePlaybackRevision,
    target: playback(basePlaybackRevision + 1),
  };
}

function commitEvent(
  transitionId: string | null,
  revision = 1,
  wireLeadMs = 0,
): ProRoomPlaybackCommitEvent {
  const serverTimeMs = Date.now();
  return {
    type: 'pro-playback-commit',
    transitionId,
    serverTimeMs,
    executeAtMs: serverTimeMs + wireLeadMs,
    playback: playback(revision),
  };
}

function serverFrame(event: Record<string, unknown>, coordinatorEpoch = ROOM_EPOCH) {
  return {
    type: 'pro-server-event' as const,
    version: 1 as const,
    roomCode: ROOM_CODE,
    coordinatorEpoch,
    event: event as Record<string, unknown> & { type: string },
  };
}

function setDocumentVisibility(value: 'hidden' | 'visible', dispatch = true): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value,
  });
  if (dispatch) document.dispatchEvent(new Event('visibilitychange'));
}

function createReconciliationLiveness(): {
  liveness: { identity: object; isCurrent: () => boolean };
  invalidate: () => void;
} {
  let current = true;
  return {
    liveness: { identity: {}, isCurrent: () => current },
    invalidate: () => {
      current = false;
    },
  };
}

describe('coordinator-free PRO playback runtime', { concurrent: false }, () => {
  const restoreSpies: Array<{ mockRestore(): void }> = [];
  let prepareResult: 'ready' | 'failed';
  let prepareMedia: Mock<ProPlaybackMediaEndpoint['prepare']>;
  let commitMedia: Mock<ProPlaybackMediaEndpoint['commit']>;
  let cancelMedia: Mock<NonNullable<ProPlaybackMediaEndpoint['cancel']>>;
  let reportReady: ReturnType<typeof vi.spyOn>;
  let executeCommand: ReturnType<typeof vi.spyOn>;
  let waitForClock: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    // Successful native calibration remains usable for subsequent non-fresh
    // operations. Explicit fresh waits below still control failure/cancellation.
    restoreSpies.push(
      ...installProClockSnapshotMocks(serverClock, { retainSuccessfulAcquisition: true }),
    );
    setDocumentVisibility('visible', false);
    resetState();
    prepareResult = 'ready';
    const initial = snapshot();

    waitForClock = vi
      .spyOn(ServerProRoomNetworkBridge.prototype, 'waitForFreshClockCalibration')
      .mockResolvedValue(true);
    restoreSpies.push(
      vi.spyOn(ProRoomApiClient.prototype, 'createSession').mockResolvedValue(initial),
      vi
        .spyOn(ProRoomApiClient.prototype, 'createSignalingTicket')
        .mockResolvedValue(signalingAccess()),
      vi.spyOn(ProRoomApiClient.prototype, 'heartbeat').mockResolvedValue(proHeartbeat(initial)),
      vi.spyOn(ProRoomApiClient.prototype, 'reportMediaDuration').mockResolvedValue(undefined),
      vi.spyOn(ProRoomApiClient.prototype, 'getSettingsSync').mockResolvedValue({
        schemaVersion: 1,
        view: 'settings-sync',
        roomCode: ROOM_CODE,
        revision: 0,
        updatedAtMs: 1,
        masterVolume: 1,
        effects: createDefaultRoomEffectsState(),
      }),
      vi.spyOn(ProRoomApiClient.prototype, 'getQueueMode').mockResolvedValue({
        schemaVersion: 1,
        view: 'queue-mode',
        roomCode: ROOM_CODE,
        revision: 0,
        playlistRevision: 1,
        updatedAtMs: 1,
        repeatMode: 0,
        shuffleEnabled: false,
        shuffleOrder: [],
      }),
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
      waitForClock,
    );

    reportReady = vi
      .spyOn(ProRoomApiClient.prototype, 'reportPlaybackTransitionReady')
      .mockResolvedValue('waiting');
    executeCommand = vi
      .spyOn(ProRoomApiClient.prototype, 'executePlaybackCommand')
      .mockResolvedValue({
        schemaVersion: 1,
        roomCode: ROOM_CODE,
        status: 'unchanged',
        transition: null,
        playback: playback(0),
        serverTimeMs: 10_000,
      });
    restoreSpies.push(reportReady, executeCommand);

    prepareMedia = vi.fn<ProPlaybackMediaEndpoint['prepare']>(
      async (request): Promise<ProPlaybackPrepareResult> =>
        prepareResult === 'ready'
          ? {
              status: 'ready',
              authority: request.authority,
              queueItemId: request.queueItemId,
              mediaKind: 'youtube',
              durationSeconds: 180,
              youtubeSubIndex: request.youtubeSubIndex ?? null,
              youtubeVideoId: request.youtubeVideoId ?? null,
            }
          : {
              status: 'failed',
              authority: request.authority,
              queueItemId: request.queueItemId,
              reason: 'player-unavailable',
            },
    );
    commitMedia = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => ({
      status: 'applied' as const,
      authority: request.authority,
    }));
    cancelMedia = vi.fn<NonNullable<ProPlaybackMediaEndpoint['cancel']>>(
      (_authority: ProPlaybackAuthorityToken) => undefined,
    );
    registerProPlaybackMediaEndpoint({
      prepare: prepareMedia,
      commit: commitMedia,
      cancel: cancelMedia,
    });

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
  });

  afterEach(async () => {
    const closeSession = vi.mocked(ProRoomApiClient.prototype.closeSessionFenced);
    const closeCallsBeforeLeave = closeSession.mock.calls.length;
    const hadActiveSession = getState('room.context').kind === 'pro';
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    if (hadActiveSession) {
      await vi.waitFor(() =>
        expect(closeSession.mock.calls.length).toBeGreaterThan(closeCallsBeforeLeave),
      );
    }
    registerProPlaybackMediaEndpoint(null);
    for (const spy of restoreSpies.splice(0).reverse()) spy.mockRestore();
    resetState();
  });

  function savedYouTubePlaylists(): ProRoomSnapshot {
    return recountProPlaylist({
      ...snapshot(),
      revision: 2,
      playlistRevision: 2,
      playlist: [
        {
          queueItemId: QUEUE_ITEM_ID,
          name: 'Earlier saved occurrence',
          source: {
            kind: 'youtube',
            videoId: VIDEO_ID,
            playlistId: 'PL_SHARED_SAVED',
            videoIds: [VIDEO_ID, ADDED_VIDEO_ID],
          },
        },
        {
          queueItemId: ADDED_QUEUE_ITEM_ID,
          name: 'Later saved occurrence',
          source: {
            kind: 'youtube',
            videoId: VIDEO_ID,
            playlistId: 'PL_SHARED_SAVED',
            videoIds: [VIDEO_ID, 'jNQXAC9IVRw'],
          },
        },
      ],
    });
  }

  it('restores saved YouTube manifests atomically on a cache-empty PRO reentry', async () => {
    const saved = savedYouTubePlaylists();
    vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValue(saved);
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(saved));
    // A just-added playlist has this preview cache, hiding a lost local manifest.
    updateSubItemIds('PL_SHARED_SAVED', [VIDEO_ID, ADDED_VIDEO_ID], { manifestComplete: true });
    for (let reentry = 0; reentry < 2; reentry++) {
      requestProRoomLeave();
      await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
      setState('youtube.subItemsMap', {}); // A new document has no preview cache.
      const observed: unknown[] = [];
      const unsubscribe = bus.on('state:playlist.items', () => {
        const items = getState('playlist.items');
        if (!items.length) return;
        observed.push({
          manifests: items.map((item) => item.youtubeVideoIds),
          revision: getState('playlist.revision'),
          current: getState('playlist.currentQueueItemId'),
        });
      });
      try {
        await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      } finally {
        unsubscribe();
      }
      expect(observed).toEqual([
        {
          manifests: [
            [VIDEO_ID, ADDED_VIDEO_ID],
            [VIDEO_ID, 'jNQXAC9IVRw'],
          ],
          revision: 2,
          current: null,
        },
      ]);
      expect(getState('youtube.subItemsMap')['PL_SHARED_SAVED']).toBeUndefined();
      expect(getState('playlist.items').map((item) => getPlaylistSubItems(item)?.ids)).toEqual([
        [VIDEO_ID, ADDED_VIDEO_ID],
        [VIDEO_ID, 'jNQXAC9IVRw'],
      ]);
      // The local projection must not expand the ordinary room's wire format.
      expect(createPlaylistSnapshot().list.every((item) => !('youtubeVideoIds' in item))).toBe(
        true,
      );
    }
  });

  it('preserves occurrence manifests through snapshot reorder, stale replies and cache eviction', async () => {
    const saved = savedYouTubePlaylists();
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockResolvedValue(proHeartbeat(saved));
    acceptProRoomRealtimeFrameForTests(serverFrame({ type: 'pro-room-invalidated' }));
    await vi.waitFor(() => expect(getState('playlist.revision')).toBe(2));
    const reordered = {
      ...saved,
      revision: 3,
      playlistRevision: 3,
      playlist: [...saved.playlist].reverse(),
    };
    heartbeat.mockResolvedValue(proHeartbeat(reordered));
    acceptProRoomRealtimeFrameForTests(serverFrame({ type: 'pro-room-invalidated' }));
    await vi.waitFor(() => expect(getState('playlist.revision')).toBe(3));
    const acceptedItems = getState('playlist.items');
    expect(acceptedItems.map((item) => getPlaylistSubItems(item)?.ids)).toEqual([
      [VIDEO_ID, 'jNQXAC9IVRw'],
      [VIDEO_ID, ADDED_VIDEO_ID],
    ]);

    const acceptance = vi.spyOn(ProRoomSessionController.prototype, 'heartbeat');
    restoreSpies.push(acceptance);
    heartbeat.mockResolvedValue(proHeartbeat(saved));
    acceptProRoomRealtimeFrameForTests(serverFrame({ type: 'pro-room-invalidated' }));
    await vi.waitFor(() => expect(acceptance).toHaveBeenCalled());
    await expect(acceptance.mock.results.at(-1)?.value).rejects.toThrow('PRO_ROOM_SNAPSHOT_STALE');
    expect(getState('playlist.revision')).toBe(3);
    expect(getState('playlist.items')).toBe(acceptedItems);
    for (let index = 0; index < 50; index++) updateSubItemIds(`PL_OTHER_${index}`, [VIDEO_ID]);
    expect(getState('youtube.subItemsMap')[`pro-queue:${QUEUE_ITEM_ID}`]).toBeUndefined();
    expect(getState('playlist.items').map((item) => getPlaylistSubItems(item)?.ids)).toEqual([
      [VIDEO_ID, 'jNQXAC9IVRw'],
      [VIDEO_ID, ADDED_VIDEO_ID],
    ]);
  });

  it('projects optional entry protection from canonical snapshots and ignores older policy', async () => {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    expect(getState('network.roomPasswordRequired')).toBe(true);
    const open = {
      ...snapshot(),
      passwordRequired: false,
      revision: 2,
      presence: { ...snapshot().presence, revision: 2 },
    };
    heartbeat.mockResolvedValue(proHeartbeat(open));
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
    );
    await vi.waitFor(() => expect(getState('network.roomPasswordRequired')).toBe(false));
    heartbeat.mockResolvedValue(proHeartbeat(snapshot()));
    const callCount = heartbeat.mock.calls.length;
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 3 }),
    );
    await vi.waitFor(() => expect(heartbeat.mock.calls.length).toBeGreaterThan(callCount));
    expect(getState('network.roomPasswordRequired')).toBe(false);
    heartbeat.mockResolvedValue(
      proHeartbeat({
        ...open,
        passwordRequired: true,
        revision: 3,
        presence: { ...open.presence, revision: 3 },
      }),
    );
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 3 }),
    );
    await vi.waitFor(() => expect(getState('network.roomPasswordRequired')).toBe(true));
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    expect(getState('network.roomPasswordRequired')).toBe(false);
  });

  async function establishCurrentPlayingCheckpoint(): Promise<ProRoomSnapshot> {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockClear();
    const current = {
      ...snapshot(playback(1, { positionSeconds: 18, updatedAtMs: Date.now(), state: 'playing' })),
      revision: 2,
    };
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ ...commitEvent(null, 1), playback: current.playback } as unknown as Record<
        string,
        unknown
      >),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    heartbeat.mockClear();
    waitForClock.mockClear();
    prepareMedia.mockClear();
    commitMedia.mockClear();
    cancelMedia.mockClear();
    return current;
  }

  it.each(['playing', 'paused'] as const)(
    'restores the canonical %s YouTube checkpoint after a PRO system-audio lease ends',
    async (state) => {
      restoreSpies.push(
        vi
          .spyOn(ServerProRoomNetworkBridge.prototype, 'clockCalibrated', 'get')
          .mockReturnValue(true),
      );
      const current = {
        ...snapshot(playback(1, { state, positionSeconds: 37.5, updatedAtMs: Date.now() })),
        revision: 2,
      };
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ ...commitEvent(null, 1), playback: current.playback }),
      );
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(captureProRoomLocalPlaybackTimeline()).not.toBeNull());
      prepareMedia.mockClear();
      commitMedia.mockClear();
      waitForClock.mockClear();
      const systemAudio = vi.mocked(ProRoomApiClient.prototype.getSystemAudioState);
      systemAudio.mockResolvedValue({
        generation: 1,
        status: 'live',
        ownerParticipantId: PARTICIPANT_ID,
        claimExpiresAt: null,
        liveExpiresAt: Date.now() + 60_000,
        publication: {
          publicationId: 'publication_00001',
          sessionId: 'session_000000001',
          track: { trackName: 'audio-stereo', mid: '0' },
        },
      });
      await refreshProSystemAudioState();
      setState('playback.mode', 'system-audio');
      setState('playback.activity', 'playing');
      restoreProPlaybackAfterSystemAudioRelease(() => true);
      systemAudio.mockResolvedValue({
        generation: 2,
        status: 'idle',
        ownerParticipantId: null,
        claimExpiresAt: null,
        liveExpiresAt: null,
        publication: null,
      });
      await refreshProSystemAudioState();
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      expect(prepareMedia).toHaveBeenCalledOnce();
      expect(commitMedia.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          committedPlaybackRevision: 1,
          queueItemId: QUEUE_ITEM_ID,
          state,
        }),
      );
      if (state === 'paused') {
        expect(commitMedia.mock.calls[0][0].positionSeconds).toBe(37.5);
        expect(commitMedia.mock.calls[0][0].scheduleDelayMs).toBe(0);
        expect(waitForClock).not.toHaveBeenCalled();
      }
      expect(executeCommand).not.toHaveBeenCalled();
    },
  );

  it('exposes only a settled applied server checkpoint to local offset correction', async () => {
    restoreSpies.push(
      vi
        .spyOn(ServerProRoomNetworkBridge.prototype, 'clockCalibrated', 'get')
        .mockReturnValue(true),
      vi.spyOn(ServerProRoomNetworkBridge.prototype, 'serverNowMs', 'get').mockReturnValue(12_500),
    );
    expect(captureProRoomLocalPlaybackTimeline()).toBeNull();
    const current = {
      ...snapshot(playback(1, { positionSeconds: 40, updatedAtMs: 10_000 })),
      revision: 2,
    };
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        ...commitEvent(null, 1),
        playback: current.playback,
      } as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() =>
      expect(captureProRoomLocalPlaybackTimeline()?.positionSeconds).toBe(42.5),
    );
    const timeline = captureProRoomLocalPlaybackTimeline();
    expect(timeline?.isCurrent()).toBe(true);
    const newer = {
      ...prepareEvent(TRANSITION_READY),
      basePlaybackRevision: 1,
      target: playback(2),
    };
    acceptProRoomRealtimeFrameForTests(serverFrame(newer as unknown as Record<string, unknown>));
    expect(timeline?.isCurrent()).toBe(false);
    expect(captureProRoomLocalPlaybackTimeline()).toBeNull();
  });

  async function beginStaleNewerCheckpointPreparation(): Promise<{
    requestA: Promise<boolean>;
    requestB: Promise<boolean>;
    resolveA: (result: ProPlaybackPrepareResult) => void;
    rejectA: (reason: unknown) => void;
    authorityA: ProPlaybackAuthorityToken;
  }> {
    const newer = {
      ...snapshot(playback(1, { positionSeconds: 18, updatedAtMs: Date.now(), state: 'playing' })),
      revision: 2,
    };
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockClear();
    heartbeat.mockResolvedValue(proHeartbeat(newer));
    waitForClock.mockClear();
    prepareMedia.mockClear();
    commitMedia.mockClear();
    cancelMedia.mockClear();

    let resolveA!: (result: ProPlaybackPrepareResult) => void;
    let rejectA!: (reason: unknown) => void;
    prepareMedia.mockImplementationOnce(
      () =>
        new Promise<ProPlaybackPrepareResult>((resolve, reject) => {
          resolveA = resolve;
          rejectA = reject;
        }),
    );
    const ownerA = createReconciliationLiveness();
    const ownerB = createReconciliationLiveness();
    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());
    const prepareRequestA = prepareMedia.mock.calls[0]?.[0];
    expect(prepareRequestA?.isCurrent?.()).toBe(true);
    const authorityA = prepareRequestA!.authority;

    ownerA.invalidate();
    expect(prepareRequestA?.isCurrent?.()).toBe(false);
    const requestB = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerB.liveness,
    });
    return { requestA, requestB, resolveA, rejectA, authorityA };
  }

  it('maps user intents to server commands with the canonical playback revision', async () => {
    expect(
      routeProPlaybackCommand({
        kind: 'select',
        queueItemId: QUEUE_ITEM_ID,
        positionSeconds: 4.5,
        youtubeSubIndex: 0,
        youtubeVideoId: VIDEO_ID,
      }),
    ).toBe(true);

    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());
    expect(executeCommand).toHaveBeenCalledWith(
      {
        code: ROOM_CODE,
        command: {
          type: 'select',
          baseRevision: 0,
          queueItemId: QUEUE_ITEM_ID,
          state: 'playing',
          positionSeconds: 4.5,
          youtubeVideoId: VIDEO_ID,
          youtubeSubIndex: 0,
        },
        idempotencyKey: expect.any(String),
      },
      expect.any(AbortSignal),
    );
  });

  it('submits first-append auto-play as one exact server-authority select command', async () => {
    await requestFirstAppendSelectionForTests({
      roomCode: ROOM_CODE,
      queueItemId: QUEUE_ITEM_ID,
      coordinatorEpoch: ROOM_EPOCH,
      basePlaybackRevision: 0,
      youtubeVideoId: VIDEO_ID,
      youtubeSubIndex: 0,
    });

    expect(executeCommand).toHaveBeenCalledWith(
      {
        code: ROOM_CODE,
        command: {
          type: 'select',
          baseRevision: 0,
          queueItemId: QUEUE_ITEM_ID,
          state: 'playing',
          positionSeconds: 0,
          youtubeVideoId: VIDEO_ID,
          youtubeSubIndex: 0,
        },
        idempotencyKey: expect.any(String),
      },
      expect.any(AbortSignal),
    );
  });

  async function addSecondTrackToSilentRoom(): Promise<void> {
    const current = {
      ...snapshot(),
      revision: 2,
      playlistRevision: 2,
      playlist: [
        ...snapshot().playlist,
        {
          queueItemId: ADDED_QUEUE_ITEM_ID,
          name: 'Added track',
          source: { kind: 'youtube' as const, videoId: ADDED_VIDEO_ID },
        },
      ],
    };
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
      proHeartbeat(recountProPlaylist(current)),
    );
    acceptProRoomRealtimeFrameForTests(serverFrame({ type: 'pro-room-invalidated' }));
    await vi.waitFor(() => expect(getState('playlist.items')).toHaveLength(2));
    executeCommand.mockClear();
  }
  const startAddedTrack = () =>
    requestFirstAppendSelectionForTests({
      roomCode: ROOM_CODE,
      queueItemId: ADDED_QUEUE_ITEM_ID,
      coordinatorEpoch: ROOM_EPOCH,
      basePlaybackRevision: 0,
      youtubeVideoId: ADDED_VIDEO_ID,
      youtubeSubIndex: 0,
    });

  it('starts an added track that is not the first of the list', async () => {
    await addSecondTrackToSilentRoom();
    await startAddedTrack();
    expect(executeCommand).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        command: expect.objectContaining({ type: 'select', queueItemId: ADDED_QUEUE_ITEM_ID }),
      }),
      expect.any(AbortSignal),
    );
  });

  it('does not start an added track over a start that the room prepares', async () => {
    await addSecondTrackToSilentRoom();
    acceptProRoomRealtimeFrameForTests(
      serverFrame(prepareEvent(TRANSITION_READY) as unknown as Record<string, unknown>),
    );
    await startAddedTrack();
    expect(executeCommand).not.toHaveBeenCalled();
  });

  it('sends the start again when its own PREPARE arrives before a lost answer', async () => {
    await addSecondTrackToSilentRoom();
    executeCommand.mockImplementationOnce(async () => {
      const event = prepareEvent(TRANSITION_READY);
      acceptProRoomRealtimeFrameForTests(
        serverFrame({
          ...event,
          target: {
            ...event.target,
            queueItemId: ADDED_QUEUE_ITEM_ID,
            youtubeVideoId: ADDED_VIDEO_ID,
          },
        }),
      );
      throw new ProRoomApiError('NETWORK_ERROR');
    });
    await expect(startAddedTrack()).resolves.toBeUndefined();
    expect(executeCommand).toHaveBeenCalledTimes(2);
    expect(executeCommand.mock.calls[1]?.[0].idempotencyKey).toBe(
      executeCommand.mock.calls[0]?.[0].idempotencyKey,
    );
  });

  it.each(['preparing', 'live'] as const)(
    'does not start an added track while system audio is %s',
    async (status) => {
      await addSecondTrackToSilentRoom();
      vi.mocked(ProRoomApiClient.prototype.getSystemAudioState).mockResolvedValue({
        generation: 1,
        ownerParticipantId: PARTICIPANT_ID,
        ...(status === 'live'
          ? {
              status,
              claimExpiresAt: null,
              liveExpiresAt: Date.now() + 60_000,
              publication: {
                publicationId: 'publication_00001',
                sessionId: 'session_000000001',
                track: { trackName: 'audio-stereo', mid: '0' },
              },
            }
          : {
              status,
              claimExpiresAt: Date.now() + 60_000,
              liveExpiresAt: null,
              publication: null,
            }),
      });
      await refreshProSystemAudioState();
      await startAddedTrack();
      expect(executeCommand).not.toHaveBeenCalled();
    },
  );

  it.each(['preparing', 'live'] as const)(
    'only adds the first track while a system audio share is %s',
    async (phase) => {
      restoreSpies.push(
        vi.spyOn(systemAudioBridge, 'getProSystemAudioViewState').mockReturnValue({
          ...systemAudioBridge.getProSystemAudioViewState(),
          phase,
        }),
      );

      await requestFirstAppendSelectionForTests({
        roomCode: ROOM_CODE,
        queueItemId: QUEUE_ITEM_ID,
        coordinatorEpoch: ROOM_EPOCH,
        basePlaybackRevision: 0,
        youtubeVideoId: VIDEO_ID,
        youtubeSubIndex: 0,
      });

      expect(executeCommand).not.toHaveBeenCalled();
    },
  );

  it('replays one lost playback response with the same idempotency key', async () => {
    executeCommand
      .mockRejectedValueOnce(new ProRoomApiError('NETWORK_ERROR'))
      .mockResolvedValueOnce({
        schemaVersion: 1,
        roomCode: ROOM_CODE,
        status: 'unchanged',
        transition: null,
        playback: playback(0),
        serverTimeMs: 10_000,
      });
    const settled: Array<{ status: string }> = [];
    const off = bus.on('pro-playback:ui-control-settled', (event) => settled.push(event));
    try {
      routeProPlaybackCommand(
        { kind: 'play', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 },
        { wasPlaying: false },
      );

      await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2));
      expect(executeCommand.mock.calls[0]?.[0].idempotencyKey).toBe(
        executeCommand.mock.calls[1]?.[0].idempotencyKey,
      );
      await vi.waitFor(() =>
        expect(settled).toEqual([expect.objectContaining({ status: 'applied' })]),
      );
    } finally {
      off();
    }
  });

  it('delegates public playback intents and recovers terminal session failures', async () => {
    const terminalError = new ProRoomApiError('SESSION_REQUIRED', 401);
    const recoverTerminalSession = vi.fn().mockResolvedValue(undefined);
    const controller = new ProRoomPlaybackController({
      isActive: () => true,
      getCanonicalSnapshot: () => snapshot(),
      getPlaylistSnapshot: () => snapshot(),
      capturePlaylistLease: () => ({ generation: 1, roomCode: ROOM_CODE }),
      isPlaylistLeaseCurrent: () => true,
      getRoomAbortSignal: () => undefined,
      subscribePlaylistProjection: () => () => undefined,
      runHeartbeat: vi.fn().mockResolvedValue(undefined),
      reportPlaybackTransitionReady: vi.fn().mockResolvedValue('waiting'),
      executePlaybackCommand: vi.fn().mockRejectedValue(terminalError),
      recoverTerminalSession,
    });

    await controller.enqueueIntent({
      kind: 'play',
      roomId: ROOM_CODE,
      roomEpoch: ROOM_EPOCH,
      queueItemId: QUEUE_ITEM_ID,
      positionSeconds: 0,
    });

    expect(recoverTerminalSession).toHaveBeenCalledOnce();
    expect(recoverTerminalSession).toHaveBeenCalledWith(terminalError);
  });

  it('leaves a presence that lapsed under a command to the next heartbeat', async () => {
    const recoverTerminalSession = vi.fn().mockResolvedValue(undefined);
    const runHeartbeat = vi.fn().mockResolvedValue(undefined);
    const controller = new ProRoomPlaybackController({
      isActive: () => true,
      getCanonicalSnapshot: () => snapshot(),
      getPlaylistSnapshot: () => snapshot(),
      capturePlaylistLease: () => ({ generation: 1, roomCode: ROOM_CODE }),
      isPlaylistLeaseCurrent: () => true,
      getRoomAbortSignal: () => undefined,
      subscribePlaylistProjection: () => () => undefined,
      runHeartbeat,
      reportPlaybackTransitionReady: vi.fn().mockResolvedValue('waiting'),
      executePlaybackCommand: vi
        .fn()
        .mockRejectedValue(new ProRoomApiError('PRESENCE_EXPIRED', 409)),
      recoverTerminalSession,
    });

    await controller.enqueueIntent({
      kind: 'play',
      roomId: ROOM_CODE,
      roomEpoch: ROOM_EPOCH,
      queueItemId: QUEUE_ITEM_ID,
      positionSeconds: 0,
    });

    expect(runHeartbeat).toHaveBeenCalledExactlyOnceWith(true);
    expect(recoverTerminalSession).not.toHaveBeenCalled();
  });

  it.each(['ended', 'unavailable'] as const)(
    'does not rebase a late %s observation from the previous applied revision',
    async (kind) => {
      await establishCurrentPlayingCheckpoint();
      const canonical = { ...snapshot(playback(2)), revision: 3 };
      const execute = vi.fn();
      const heartbeat = vi.fn().mockResolvedValue(undefined);
      const controller = new ProRoomPlaybackController({
        isActive: () => true,
        getCanonicalSnapshot: () => canonical,
        getPlaylistSnapshot: () => canonical,
        capturePlaylistLease: () => ({ generation: 1, roomCode: ROOM_CODE }),
        isPlaylistLeaseCurrent: () => true,
        getRoomAbortSignal: () => undefined,
        subscribePlaylistProjection: () => () => undefined,
        runHeartbeat: heartbeat,
        reportPlaybackTransitionReady: vi.fn().mockResolvedValue('waiting'),
        executePlaybackCommand: execute,
        recoverTerminalSession: vi.fn(),
      });
      const unregister = registerProPlaybackCommandHandler((intent) =>
        controller.enqueueIntent(intent),
      );
      try {
        routeProPlaybackCommand({
          kind,
          queueItemId: QUEUE_ITEM_ID,
          positionSeconds: 180,
          observedPositionSeconds: 180,
          durationSeconds: 180,
          mediaKind: 'youtube',
          youtubeVideoId: VIDEO_ID,
          youtubeSubIndex: 0,
        });
        await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());
        expect(execute).not.toHaveBeenCalled();
      } finally {
        unregister();
      }
    },
  );

  it('drops a superseded UI command before it reaches the serialized API tail', async () => {
    let resolveFirst!: (
      value: Awaited<ReturnType<ProRoomApiClient['executePlaybackCommand']>>,
    ) => void;
    executeCommand
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce({
        schemaVersion: 1,
        roomCode: ROOM_CODE,
        status: 'unchanged',
        transition: null,
        playback: playback(0),
        serverTimeMs: 10_001,
      });

    routeProPlaybackCommand(
      { kind: 'pause', queueItemId: QUEUE_ITEM_ID, positionSeconds: 10 },
      { wasPlaying: true },
    );
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());
    routeProPlaybackCommand(
      { kind: 'seek', queueItemId: QUEUE_ITEM_ID, positionSeconds: 30 },
      { wasPlaying: true },
    );
    routeProPlaybackCommand(
      { kind: 'play', queueItemId: QUEUE_ITEM_ID, positionSeconds: 30 },
      { wasPlaying: false },
    );

    resolveFirst({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'unchanged',
      transition: null,
      playback: playback(0),
      serverTimeMs: 10_000,
    });

    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2));
    expect(
      executeCommand.mock.calls.map(
        ([input]: Parameters<ProRoomApiClient['executePlaybackCommand']>) => input.command.type,
      ),
    ).toEqual(['pause', 'play']);
  });

  it('does not restart a PREPARE cancelled before its HTTP response arrives', async () => {
    // A seek targets an established occurrence, not the empty room checkpoint.
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    prepareMedia.mockClear();
    commitMedia.mockClear();
    reportReady.mockClear();
    let resolveCommand!: (
      value: Awaited<ReturnType<ProRoomApiClient['executePlaybackCommand']>>,
    ) => void;
    executeCommand.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCommand = resolve;
        }),
    );
    const settled: Array<{ status: string }> = [];
    const off = bus.on('pro-playback:ui-control-settled', (event) => settled.push(event));
    try {
      routeProPlaybackCommand(
        { kind: 'seek', queueItemId: QUEUE_ITEM_ID, positionSeconds: 42 },
        { wasPlaying: true },
      );
      await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());

      acceptProRoomRealtimeFrameForTests(
        serverFrame({
          type: 'pro-playback-cancel',
          transitionId: TRANSITION_READY,
          serverTimeMs: 10_050,
          reason: 'superseded',
        }),
      );
      resolveCommand({
        schemaVersion: 1,
        roomCode: ROOM_CODE,
        status: 'preparing',
        transition: prepareEvent(TRANSITION_READY, 1),
        playback: playback(1),
        serverTimeMs: 10_000,
      });

      await vi.waitFor(() =>
        expect(settled).toEqual([expect.objectContaining({ status: 'superseded' })]),
      );
      expect(prepareMedia).not.toHaveBeenCalled();
      expect(reportReady).not.toHaveBeenCalled();
    } finally {
      off();
    }
  });

  it('drops stale first-append auto-play after another actor advances playback', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    executeCommand.mockClear();

    await requestFirstAppendSelectionForTests({
      roomCode: ROOM_CODE,
      queueItemId: QUEUE_ITEM_ID,
      coordinatorEpoch: ROOM_EPOCH,
      basePlaybackRevision: 0,
      youtubeVideoId: VIDEO_ID,
      youtubeSubIndex: 0,
    });

    expect(executeCommand).not.toHaveBeenCalled();
  });

  it('sends a playlist sub-index even when no optional video assertion is available', async () => {
    expect(
      routeProPlaybackCommand({
        kind: 'select',
        queueItemId: QUEUE_ITEM_ID,
        positionSeconds: 0,
        youtubeSubIndex: 0,
        youtubeVideoId: null,
      }),
    ).toBe(true);

    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());
    expect(executeCommand.mock.calls[0]?.[0].command).toEqual({
      type: 'select',
      baseRevision: 0,
      queueItemId: QUEUE_ITEM_ID,
      state: 'playing',
      positionSeconds: 0,
      youtubeSubIndex: 0,
    });
  });

  it('reports both READY and FAILED from participant-local PREPARE work and cancels exactly', async () => {
    const ready = prepareEvent(TRANSITION_READY);
    acceptProRoomRealtimeFrameForTests(serverFrame(ready as unknown as Record<string, unknown>));

    await vi.waitFor(() =>
      expect(reportReady).toHaveBeenCalledWith({
        code: ROOM_CODE,
        transitionId: TRANSITION_READY,
        basePlaybackRevision: 0,
        status: 'ready',
      }),
    );
    expect(prepareMedia).toHaveBeenCalledOnce();

    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        type: 'pro-playback-cancel',
        transitionId: TRANSITION_READY,
        serverTimeMs: 10_050,
        reason: 'superseded',
      }),
    );
    expect(cancelMedia).toHaveBeenCalledOnce();

    prepareResult = 'failed';
    const failed = prepareEvent(TRANSITION_FAILED);
    acceptProRoomRealtimeFrameForTests(serverFrame(failed as unknown as Record<string, unknown>));
    await vi.waitFor(() =>
      expect(reportReady).toHaveBeenCalledWith({
        code: ROOM_CODE,
        transitionId: TRANSITION_FAILED,
        basePlaybackRevision: 0,
        status: 'failed',
      }),
    );
  });

  it.each([
    ['file', true, 180],
    ['file', false, undefined],
    ['youtube', true, undefined],
  ] as const)(
    'attests a prepared %s duration only with controller authority (%s)',
    async (mediaKind, authorized, expectedDuration) => {
      const context = getState('room.context');
      setState('room.context', {
        ...context,
        capabilities: authorized
          ? context.capabilities
          : context.capabilities.filter((capability) => capability !== 'playback.control'),
      });
      prepareMedia.mockImplementation(async (request) => ({
        status: 'ready',
        authority: request.authority,
        queueItemId: request.queueItemId,
        mediaKind,
        durationSeconds: 180,
        youtubeSubIndex: request.youtubeSubIndex ?? null,
        youtubeVideoId: request.youtubeVideoId ?? null,
      }));
      const event = prepareEvent(TRANSITION_READY);
      acceptProRoomRealtimeFrameForTests(serverFrame(event as unknown as Record<string, unknown>));
      await vi.waitFor(() => expect(reportReady).toHaveBeenCalledOnce());
      expect(reportReady.mock.calls[0]![0]).toEqual({
        code: ROOM_CODE,
        transitionId: TRANSITION_READY,
        basePlaybackRevision: 0,
        status: 'ready',
        ...(expectedDuration === undefined ? {} : { durationSeconds: expectedDuration }),
      });
    },
  );

  it('keeps all participants visibly busy from PREPARE through media COMMIT', async () => {
    let resolveCommit!: (value: {
      status: 'applied';
      authority: ProPlaybackAuthorityToken;
    }) => void;
    commitMedia.mockImplementationOnce((request) =>
      new Promise((resolve) => {
        resolveCommit = resolve;
      }).then(() => ({ status: 'applied' as const, authority: request.authority })),
    );
    const loadingStates: boolean[] = [];
    const off = bus.on('pro-playback:transition-loading', (loading) => loadingStates.push(loading));
    try {
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ ...prepareEvent(TRANSITION_COMMIT), timingMode: 'zero-start' }),
      );
      await vi.waitFor(() => expect(reportReady).toHaveBeenCalledOnce());
      expect(loadingStates).toEqual([true]);

      acceptProRoomRealtimeFrameForTests(
        serverFrame({
          ...commitEvent(TRANSITION_COMMIT, 1, COMMIT_LEAD_MS),
          timingMode: 'zero-start',
        }),
      );
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      expect(loadingStates).toEqual([true]);

      const authority = commitMedia.mock.calls[0]?.[0].authority as ProPlaybackAuthorityToken;
      resolveCommit({ status: 'applied', authority });
      await vi.waitFor(() => expect(loadingStates).toEqual([true, false]));
    } finally {
      off();
    }
  });

  it('shows loading from the press on a track until its start settles or is refused', async () => {
    const loadingStates: boolean[] = [];
    const off = bus.on('pro-playback:transition-loading', (loading) => loadingStates.push(loading));
    const select = () =>
      routeProPlaybackCommand({
        kind: 'select',
        queueItemId: QUEUE_ITEM_ID,
        positionSeconds: 0,
        youtubeSubIndex: 0,
        youtubeVideoId: VIDEO_ID,
      });
    try {
      executeCommand.mockRejectedValueOnce(new ProRoomApiError('INVALID_PLAYBACK_TARGET', 400));
      select();
      expect(loadingStates).toEqual([true]);
      await vi.waitFor(() => expect(loadingStates).toEqual([true, false]));

      loadingStates.length = 0;
      executeCommand.mockResolvedValueOnce({
        schemaVersion: 1,
        roomCode: ROOM_CODE,
        status: 'preparing',
        transition: prepareEvent(TRANSITION_READY),
        playback: playback(0),
        serverTimeMs: 10_000,
      });
      select();
      await vi.waitFor(() => expect(reportReady).toHaveBeenCalled());
      expect(isProPlaybackTrackSelectionPending()).toBe(false);
      expect(loadingStates).toEqual([true]);
      acceptProRoomRealtimeFrameForTests(
        serverFrame(commitEvent(TRANSITION_READY) as unknown as Record<string, unknown>),
      );
      await vi.waitFor(() => expect(loadingStates).toEqual([true, false]));

      loadingStates.length = 0;
      executeCommand.mockImplementationOnce(() => new Promise(() => undefined));
      select();
      requestProRoomLeave();
      await vi.waitFor(() => expect(loadingStates).toEqual([true, false]));
    } finally {
      off();
    }
  });

  it('does not let a stale transition cancel clear the newer rendezvous spinner', async () => {
    const loadingStates: boolean[] = [];
    const off = bus.on('pro-playback:transition-loading', (loading) => loadingStates.push(loading));
    try {
      acceptProRoomRealtimeFrameForTests(
        serverFrame(prepareEvent(TRANSITION_READY) as unknown as Record<string, unknown>),
      );
      acceptProRoomRealtimeFrameForTests(
        serverFrame(prepareEvent(TRANSITION_FAILED) as unknown as Record<string, unknown>),
      );
      expect(loadingStates).toEqual([true]);

      acceptProRoomRealtimeFrameForTests(
        serverFrame({
          type: 'pro-playback-cancel',
          transitionId: TRANSITION_READY,
          serverTimeMs: 10_050,
          reason: 'superseded',
        }),
      );
      expect(loadingStates).toEqual([true]);

      acceptProRoomRealtimeFrameForTests(
        serverFrame({
          type: 'pro-playback-cancel',
          transitionId: TRANSITION_FAILED,
          serverTimeMs: 10_060,
          reason: 'superseded',
        }),
      );
      expect(loadingStates).toEqual([true, false]);
    } finally {
      off();
    }
  });

  it('atomically transfers the spinner when a superseded PREPARE cancel is lost', async () => {
    const loadingStates: boolean[] = [];
    const off = bus.on('pro-playback:transition-loading', (loading) => loadingStates.push(loading));
    try {
      acceptProRoomRealtimeFrameForTests(
        serverFrame(prepareEvent(TRANSITION_READY) as unknown as Record<string, unknown>),
      );
      acceptProRoomRealtimeFrameForTests(
        serverFrame(prepareEvent(TRANSITION_FAILED) as unknown as Record<string, unknown>),
      );
      expect(loadingStates).toEqual([true]);

      // No CANCEL for TRANSITION_READY arrives. Settling the replacement must
      // still release the one shared loading indicator.
      acceptProRoomRealtimeFrameForTests(
        serverFrame({
          type: 'pro-playback-cancel',
          transitionId: TRANSITION_FAILED,
          serverTimeMs: 10_060,
          reason: 'superseded',
        }),
      );
      expect(loadingStates).toEqual([true, false]);
    } finally {
      off();
    }
  });

  it('clears the shared rendezvous spinner when the PRO lifecycle is torn down', async () => {
    const loadingStates: boolean[] = [];
    const off = bus.on('pro-playback:transition-loading', (loading) => loadingStates.push(loading));
    try {
      acceptProRoomRealtimeFrameForTests(
        serverFrame(prepareEvent(TRANSITION_READY) as unknown as Record<string, unknown>),
      );
      expect(loadingStates).toEqual([true]);

      requestProRoomLeave();
      await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
      expect(loadingStates).toEqual([true, false]);
    } finally {
      off();
    }
  });

  it('hydrates a newly-added BOT target without re-fetching unrelated system audio', async () => {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    const systemAudio = vi.mocked(ProRoomApiClient.prototype.getSystemAudioState);
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await vi.waitFor(() => expect(systemAudio).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    heartbeat.mockClear();
    systemAudio.mockClear();
    const hydrated: ProRoomSnapshot = recountProPlaylist({
      ...snapshot(),
      revision: 2,
      playlistRevision: 2,
      playlist: [
        ...snapshot().playlist,
        {
          queueItemId: ADDED_QUEUE_ITEM_ID,
          name: 'BOT-added track',
          source: { kind: 'youtube', videoId: ADDED_VIDEO_ID },
        },
      ],
    });
    heartbeat.mockResolvedValue(proHeartbeat(hydrated));
    prepareMedia.mockImplementationOnce(async (request): Promise<ProPlaybackPrepareResult> => {
      expect(
        getState('playlist.items').some((item) => item.queueItemId === ADDED_QUEUE_ITEM_ID),
      ).toBe(true);
      return {
        status: 'ready',
        authority: request.authority,
        queueItemId: request.queueItemId,
        mediaKind: 'youtube',
        durationSeconds: 180,
        youtubeSubIndex: request.youtubeSubIndex ?? null,
        youtubeVideoId: request.youtubeVideoId ?? null,
      };
    });
    const event = {
      ...prepareEvent(TRANSITION_READY),
      target: playback(1, {
        queueItemId: ADDED_QUEUE_ITEM_ID,
        youtubeVideoId: ADDED_VIDEO_ID,
      }),
    };

    acceptProRoomRealtimeFrameForTests(serverFrame(event as unknown as Record<string, unknown>));

    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());
    expect(heartbeat).toHaveBeenCalled();
    expect(systemAudio).not.toHaveBeenCalled();
    expect(prepareMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        queueItemId: ADDED_QUEUE_ITEM_ID,
        youtubeVideoId: ADDED_VIDEO_ID,
      }),
    );
    await vi.waitFor(() =>
      expect(reportReady).toHaveBeenCalledWith(
        expect.objectContaining({ transitionId: TRANSITION_READY, status: 'ready' }),
      ),
    );
  });

  it('hydrates a BOT target even when an independent system-audio refresh never settles', async () => {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    const systemAudio = vi.mocked(ProRoomApiClient.prototype.getSystemAudioState);
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await vi.waitFor(() => expect(systemAudio).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    heartbeat.mockClear();
    systemAudio.mockClear();

    const hydrated: ProRoomSnapshot = recountProPlaylist({
      ...snapshot(),
      revision: 2,
      playlistRevision: 2,
      playlist: [
        ...snapshot().playlist,
        {
          queueItemId: ADDED_QUEUE_ITEM_ID,
          name: 'BOT-added track',
          source: { kind: 'youtube', videoId: ADDED_VIDEO_ID },
        },
      ],
    });
    heartbeat
      .mockResolvedValueOnce(proHeartbeat(snapshot()))
      .mockResolvedValue(proHeartbeat(hydrated));
    systemAudio.mockImplementationOnce(() => new Promise(() => {}));

    // A realtime invalidation owns the independent system-audio refresh. Even
    // if that read never settles, it must not occupy the heartbeat flight used
    // to hydrate a just-added playlist row.
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'system-audio-invalidated', generation: 1 }),
    );
    await vi.waitFor(() => expect(systemAudio).toHaveBeenCalledOnce());

    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
    );
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());

    const event = {
      ...prepareEvent(TRANSITION_READY),
      target: playback(1, {
        queueItemId: ADDED_QUEUE_ITEM_ID,
        youtubeVideoId: ADDED_VIDEO_ID,
      }),
    };
    acceptProRoomRealtimeFrameForTests(serverFrame(event as unknown as Record<string, unknown>));

    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());
    expect(prepareMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        queueItemId: ADDED_QUEUE_ITEM_ID,
        youtubeVideoId: ADDED_VIDEO_ID,
      }),
    );
    await vi.waitFor(() =>
      expect(reportReady).toHaveBeenCalledWith(
        expect.objectContaining({ transitionId: TRANSITION_READY, status: 'ready' }),
      ),
    );
  });

  it('hydrates a BOT target after the older joined heartbeat rejects', async () => {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    heartbeat.mockClear();

    let rejectOlderHeartbeat!: (error: unknown) => void;
    const hydrated: ProRoomSnapshot = recountProPlaylist({
      ...snapshot(),
      revision: 2,
      playlistRevision: 2,
      playlist: [
        ...snapshot().playlist,
        {
          queueItemId: ADDED_QUEUE_ITEM_ID,
          name: 'BOT-added track',
          source: { kind: 'youtube', videoId: ADDED_VIDEO_ID },
        },
      ],
    });
    heartbeat
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectOlderHeartbeat = reject;
          }),
      )
      .mockResolvedValue(proHeartbeat(hydrated));
    prepareMedia.mockImplementationOnce(async (request): Promise<ProPlaybackPrepareResult> => {
      expect(
        getState('playlist.items').some((item) => item.queueItemId === ADDED_QUEUE_ITEM_ID),
      ).toBe(true);
      return {
        status: 'ready',
        authority: request.authority,
        queueItemId: request.queueItemId,
        mediaKind: 'youtube',
        durationSeconds: 180,
        youtubeSubIndex: request.youtubeSubIndex ?? null,
        youtubeVideoId: request.youtubeVideoId ?? null,
      };
    });

    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
    );
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());
    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        ...prepareEvent(TRANSITION_READY),
        target: playback(1, {
          queueItemId: ADDED_QUEUE_ITEM_ID,
          youtubeVideoId: ADDED_VIDEO_ID,
        }),
      } as unknown as Record<string, unknown>),
    );

    rejectOlderHeartbeat(new ProRoomApiError('NETWORK_ERROR'));
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());
    await vi.waitFor(() =>
      expect(reportReady).toHaveBeenCalledWith(
        expect.objectContaining({ transitionId: TRANSITION_READY, status: 'ready' }),
      ),
    );
  });

  it.each(['before', 'during'] as const)(
    'preserves a repeat edit made %s an invalidation queue-mode read',
    async (timing) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const mode = {
        schemaVersion: 1 as const,
        view: 'queue-mode' as const,
        roomCode: ROOM_CODE,
        revision: 1,
        playlistRevision: 1,
        updatedAtMs: 2,
        repeatMode: 0 as const,
        shuffleEnabled: false,
        shuffleOrder: [],
      };
      let resolveRead!: (value: typeof mode) => void;
      vi.mocked(ProRoomApiClient.prototype.getQueueMode).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRead = resolve;
          }),
      );
      const update = vi
        .spyOn(ProRoomApiClient.prototype, 'updateQueueMode')
        .mockImplementation(async (input) => ({
          ...mode,
          revision: 2,
          repeatMode: input.repeatMode,
          shuffleEnabled: input.shuffleEnabled,
          shuffleOrder: input.shuffleOrder,
        }));
      restoreSpies.push(update);
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
        proHeartbeat({
          ...snapshot(),
          revision: 2,
          queueModeRevision: 1,
          presence: { ...snapshot().presence, revision: 2 },
        }),
      );
      if (timing === 'before') setState('playlist.repeatMode', 1);
      acceptProRoomRealtimeFrameForTests(serverFrame({ type: 'pro-room-invalidated' }));
      await vi.waitFor(() => expect(resolveRead).toBeTypeOf('function'));
      if (timing === 'during') setState('playlist.repeatMode', 1);
      resolveRead(mode);
      await vi.waitFor(() => expect(update).toHaveBeenCalled());
      expect(update.mock.calls.at(-1)?.[0].repeatMode).toBe(1);
      expect(getState('playlist.repeatMode')).toBe(1);
    },
  );

  it('preserves a repeat edit when its queue-mode refresh overlaps another local reorder', async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    let canonical = recountProPlaylist({
      ...snapshot(),
      revision: 2,
      playlistRevision: 2,
      playlist: [
        ...snapshot().playlist,
        {
          queueItemId: ADDED_QUEUE_ITEM_ID,
          name: 'Second track',
          source: { kind: 'youtube' as const, videoId: ADDED_VIDEO_ID },
        },
      ],
    });
    let mode = {
      schemaVersion: 1 as const,
      view: 'queue-mode' as const,
      roomCode: ROOM_CODE,
      revision: 0,
      playlistRevision: canonical.playlistRevision,
      updatedAtMs: 2,
      repeatMode: 0 as 0 | 1 | 2,
      shuffleEnabled: false,
      shuffleOrder: [] as QueueItemId[],
    };
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockImplementation(async () =>
      proHeartbeat(canonical),
    );
    const read = vi
      .mocked(ProRoomApiClient.prototype.getQueueMode)
      .mockImplementation(async () => mode);
    acceptProRoomRealtimeFrameForTests(serverFrame({ type: 'pro-room-invalidated' }));
    await vi.waitFor(() => expect(getState('playlist.items')).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 0));

    const reorder = vi
      .spyOn(ProRoomApiClient.prototype, 'updateCompactSnapshot')
      .mockImplementation(async (input) => {
        const rows = new Map(canonical.playlist.map((item) => [item.queueItemId, item]));
        canonical = recountProPlaylist({
          ...canonical,
          revision: canonical.revision + 1,
          playlistRevision: canonical.playlistRevision + 1,
          playlist: input.playlistOrder!.map((queueItemId) => rows.get(queueItemId)!),
        });
        mode = { ...mode, playlistRevision: canonical.playlistRevision };
        return canonical;
      });
    const update = vi
      .spyOn(ProRoomApiClient.prototype, 'updateQueueMode')
      .mockImplementation(async (input) => {
        if (input.playlistRevision !== canonical.playlistRevision) {
          throw new ProRoomApiError('PLAYLIST_REVISION_CONFLICT', 409);
        }
        mode = { ...mode, revision: mode.revision + 1, repeatMode: input.repeatMode };
        return mode;
      });
    restoreSpies.push(reorder, update);

    handleProRoomTrackReorder(ADDED_QUEUE_ITEM_ID, QUEUE_ITEM_ID, getState('playlist.revision'));
    // The dropped order shows at once; wait for the server to accept it and
    // for that snapshot to project before the next gesture.
    expect(getState('playlist.items')[0]?.queueItemId).toBe(ADDED_QUEUE_ITEM_ID);
    await vi.waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(getState('playlist.revision')).toBe(canonical.revision));
    let resolveRead!: (value: typeof mode) => void;
    read.mockImplementationOnce(() => new Promise((resolve) => (resolveRead = resolve)));
    setState('playlist.repeatMode', 1);
    await vi.waitFor(() => expect(resolveRead).toBeTypeOf('function'));

    // The same participant reorders again while the checkpoint refresh is
    // awaiting HTTP. Its response already describes this newest playlist.
    handleProRoomTrackReorder(QUEUE_ITEM_ID, ADDED_QUEUE_ITEM_ID, getState('playlist.revision'));
    expect(getState('playlist.items')[0]?.queueItemId).toBe(QUEUE_ITEM_ID);
    await vi.waitFor(() => expect(reorder).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(getState('playlist.revision')).toBe(canonical.revision));
    resolveRead(mode);
    await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect.soft(getState('playlist.repeatMode')).toBe(1);
    expect.soft(mode.repeatMode).toBe(1);
    expect.soft(update.mock.calls[0]?.[0].playlistRevision).toBe(canonical.playlistRevision);
  });

  it.each([false, true])(
    'preserves a newer repeat edit after the preceding checkpoint (conflict=%s)',
    async (conflict) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const mode = {
        schemaVersion: 1 as const,
        view: 'queue-mode' as const,
        roomCode: ROOM_CODE,
        revision: 1,
        playlistRevision: 1,
        updatedAtMs: 2,
        repeatMode: 1 as const,
        shuffleEnabled: false,
        shuffleOrder: [],
      };
      let resolveUpdate!: (value: typeof mode) => void;
      let rejectUpdate!: (error: unknown) => void;
      const update = vi
        .spyOn(ProRoomApiClient.prototype, 'updateQueueMode')
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              resolveUpdate = resolve;
              rejectUpdate = reject;
            }),
        )
        .mockImplementation(async (input) => ({
          ...mode,
          revision: 2,
          repeatMode: input.repeatMode,
        }));
      restoreSpies.push(update);
      setState('playlist.repeatMode', 1);
      await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
      setState('playlist.repeatMode', 2);
      vi.mocked(ProRoomApiClient.prototype.getQueueMode).mockResolvedValue(mode);
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
        proHeartbeat({
          ...snapshot(),
          revision: 2,
          queueModeRevision: 1,
          presence: { ...snapshot().presence, revision: 2 },
        }),
      );
      acceptProRoomRealtimeFrameForTests(serverFrame({ type: 'pro-room-invalidated' }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (conflict) rejectUpdate(new ProRoomApiError('QUEUE_MODE_REVISION_CONFLICT', 409));
      else resolveUpdate(mode);
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
      expect(update.mock.calls[1]?.[0].repeatMode).toBe(2);
      expect(getState('playlist.repeatMode')).toBe(2);
    },
  );

  it.each([false, true])(
    'applies canonical queue mode without newer local intent (conflict=%s)',
    async (conflict) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const mode = {
        schemaVersion: 1 as const,
        view: 'queue-mode' as const,
        roomCode: ROOM_CODE,
        revision: 1,
        playlistRevision: 1,
        updatedAtMs: 2,
        repeatMode: 2 as const,
        shuffleEnabled: true,
        shuffleOrder: [QUEUE_ITEM_ID],
      };
      vi.mocked(ProRoomApiClient.prototype.getQueueMode).mockResolvedValue(mode);
      const update = vi
        .spyOn(ProRoomApiClient.prototype, 'updateQueueMode')
        .mockRejectedValue(new ProRoomApiError('QUEUE_MODE_REVISION_CONFLICT', 409));
      restoreSpies.push(update);
      if (conflict) {
        setState('playlist.repeatMode', 1);
        await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
      } else {
        vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
          proHeartbeat({
            ...snapshot(),
            revision: 2,
            queueModeRevision: 1,
            presence: { ...snapshot().presence, revision: 2 },
          }),
        );
        acceptProRoomRealtimeFrameForTests(serverFrame({ type: 'pro-room-invalidated' }));
      }
      await vi.waitFor(() => expect(getState('playlist.repeatMode')).toBe(2));
      expect(getState('playlist.isShuffle')).toBe(true);
      expect(capturePlaylistQueueModeState().shuffleOrder).toEqual([QUEUE_ITEM_ID]);
      if (!conflict) expect(update).not.toHaveBeenCalled();
    },
  );

  it('preserves a newer shuffle-off edit while keeping the incoming repeat setting', async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const mode = {
      schemaVersion: 1 as const,
      view: 'queue-mode' as const,
      roomCode: ROOM_CODE,
      revision: 1,
      playlistRevision: 1,
      updatedAtMs: 2,
      repeatMode: 0 as 0 | 1 | 2,
      shuffleEnabled: true,
      shuffleOrder: [QUEUE_ITEM_ID],
    };
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    const read = vi.mocked(ProRoomApiClient.prototype.getQueueMode).mockResolvedValue(mode);
    heartbeat.mockResolvedValue(
      proHeartbeat({
        ...snapshot(),
        revision: 2,
        queueModeRevision: 1,
        presence: { ...snapshot().presence, revision: 2 },
      }),
    );
    acceptProRoomRealtimeFrameForTests(serverFrame({ type: 'pro-room-invalidated' }));
    await vi.waitFor(() => expect(getState('playlist.isShuffle')).toBe(true));
    let resolveRead!: (value: typeof mode) => void;
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
    );
    const update = vi
      .spyOn(ProRoomApiClient.prototype, 'updateQueueMode')
      .mockImplementation(async (input) => ({
        ...mode,
        revision: 3,
        repeatMode: input.repeatMode,
        shuffleEnabled: input.shuffleEnabled,
        shuffleOrder: input.shuffleOrder,
      }));
    restoreSpies.push(update);
    heartbeat.mockResolvedValue(
      proHeartbeat({
        ...snapshot(),
        revision: 3,
        queueModeRevision: 2,
        presence: { ...snapshot().presence, revision: 3 },
      }),
    );
    acceptProRoomRealtimeFrameForTests(serverFrame({ type: 'pro-room-invalidated' }));
    await vi.waitFor(() => expect(resolveRead).toBeTypeOf('function'));
    setState('playlist.isShuffle', false);
    resolveRead({ ...mode, revision: 2, repeatMode: 2 });
    await vi.waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls.at(-1)?.[0]).toMatchObject({
      repeatMode: 2,
      shuffleEnabled: false,
      shuffleOrder: [],
    });
  });

  it('coalesces pending effects and queue-mode GETs then follows the newest revision once', async () => {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
    const getQueueMode = vi.mocked(ProRoomApiClient.prototype.getQueueMode);
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    heartbeat.mockClear();
    getSettingsSync.mockClear();
    getQueueMode.mockClear();

    let resolveEffects!: (value: Awaited<ReturnType<ProRoomApiClient['getSettingsSync']>>) => void;
    let resolveQueueMode!: (value: Awaited<ReturnType<ProRoomApiClient['getQueueMode']>>) => void;
    getSettingsSync.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveEffects = resolve;
        }),
    );
    getQueueMode.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveQueueMode = resolve;
        }),
    );
    getSettingsSync.mockResolvedValue({
      schemaVersion: 1,
      view: 'settings-sync',
      roomCode: ROOM_CODE,
      revision: 2,
      updatedAtMs: 3,
      masterVolume: 1,
      effects: createDefaultRoomEffectsState(),
    });
    getQueueMode.mockResolvedValue({
      schemaVersion: 1,
      view: 'queue-mode',
      roomCode: ROOM_CODE,
      revision: 2,
      playlistRevision: 1,
      updatedAtMs: 3,
      repeatMode: 0,
      shuffleEnabled: false,
      shuffleOrder: [],
    });

    const invalidatedSnapshot = (revision: number, dedicatedRevision: number): ProRoomSnapshot => ({
      ...snapshot(),
      revision,
      effectsRevision: dedicatedRevision,
      queueModeRevision: dedicatedRevision,
      presence: {
        ...snapshot().presence,
        revision,
      },
    });
    heartbeat
      .mockResolvedValueOnce(proHeartbeat(invalidatedSnapshot(2, 1)))
      .mockResolvedValueOnce(proHeartbeat(invalidatedSnapshot(3, 2)))
      .mockResolvedValue(proHeartbeat(invalidatedSnapshot(4, 2)));

    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
    );
    await vi.waitFor(() => expect(getSettingsSync).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(getQueueMode).toHaveBeenCalledOnce());

    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 3 }),
    );
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(getSettingsSync).toHaveBeenCalledOnce();
    expect(getQueueMode).toHaveBeenCalledOnce();

    resolveEffects({
      schemaVersion: 1,
      view: 'settings-sync',
      roomCode: ROOM_CODE,
      revision: 1,
      updatedAtMs: 2,
      masterVolume: 1,
      effects: createDefaultRoomEffectsState(),
    });
    resolveQueueMode({
      schemaVersion: 1,
      view: 'queue-mode',
      roomCode: ROOM_CODE,
      revision: 1,
      playlistRevision: 1,
      updatedAtMs: 2,
      repeatMode: 0,
      shuffleEnabled: false,
      shuffleOrder: [],
    });
    await vi.waitFor(() => expect(getSettingsSync).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(getQueueMode).toHaveBeenCalledTimes(2));

    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 4 }),
    );
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledTimes(3));
    expect(getSettingsSync).toHaveBeenCalledTimes(2);
    expect(getQueueMode).toHaveBeenCalledTimes(2);
  });

  it('applies virtual treble when a server invalidation advances the effects revision', async () => {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await vi.waitFor(() => expect(getSettingsSync).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    heartbeat.mockClear();
    getSettingsSync.mockClear();

    const effects = createDefaultRoomEffectsState();
    effects.virtualTreble.enabled = true;
    getSettingsSync.mockResolvedValueOnce({
      schemaVersion: 1,
      view: 'settings-sync',
      roomCode: ROOM_CODE,
      revision: 1,
      updatedAtMs: 2,
      masterVolume: 1,
      effects,
    });
    heartbeat.mockResolvedValueOnce(
      proHeartbeat({
        ...snapshot(),
        revision: 2,
        effectsRevision: 1,
        presence: { ...snapshot().presence, revision: 2 },
      }),
    );

    expect(getState('audio.exciter')).toBe(false);
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-room-invalidated', roomRevision: 2, effectsRevision: 1 }),
    );

    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await vi.waitFor(() => expect(getSettingsSync).toHaveBeenCalled());
    await vi.waitFor(() => expect(getState('audio.exciter')).toBe(true));
  });

  function canonicalSettings(revision: number, masterVolume = 1, reverbMix = 0) {
    const effects = createDefaultRoomEffectsState();
    effects.reverb.mixPercent = reverbMix;
    return {
      schemaVersion: 1 as const,
      view: 'settings-sync' as const,
      roomCode: ROOM_CODE,
      revision,
      updatedAtMs: revision + 1,
      masterVolume,
      effects,
    };
  }

  function settingsHead(revision: number): ProRoomSnapshot {
    return {
      ...snapshot(),
      revision: revision + 1,
      effectsRevision: revision,
      presence: { ...snapshot().presence, revision: revision + 1 },
    };
  }

  async function observeSettingsNotifications() {
    await vi.waitFor(() => expect(ProRoomApiClient.prototype.getSettingsSync).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    setState('setup.sessionStarted', true);
    const shown = vi.spyOn(toastUi, 'showToast').mockReturnValue(0);
    restoreSpies.push(shown);
    return () =>
      shown.mock.calls.filter(([message]) => message === t('toast.host_changed_setting'));
  }

  async function receiveSettings(revision: number, masterVolume = 1, reverbMix = 0) {
    const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
    const before = getSettingsSync.mock.calls.length;
    getSettingsSync.mockResolvedValue(canonicalSettings(revision, masterVolume, reverbMix));
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
      proHeartbeat(settingsHead(revision)),
    );
    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        type: 'pro-room-invalidated',
        roomRevision: revision + 1,
        effectsRevision: revision,
      }),
    );
    await vi.waitFor(() => expect(getSettingsSync.mock.calls.length).toBeGreaterThan(before));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  async function refreshUnchangedSettingsHead() {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    const before = heartbeat.mock.calls.length;
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 1 }),
    );
    await vi.waitFor(() => expect(heartbeat.mock.calls.length).toBeGreaterThan(before));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it('notifies a receiving effects controller once when remote volume and DSP actually change', async () => {
    const notifications = await observeSettingsNotifications();
    await receiveSettings(1, 0.62, 41);
    expect(getState('audio.masterVolume')).toBe(0.62);
    expect(getState('audio.reverbMix')).toBe(0.41);
    await vi.waitFor(() => expect(notifications()).toHaveLength(1));
    await receiveSettings(2, 0.62, 41);
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(notifications()).toHaveLength(1);
  });

  it.each(['acknowledged', 'response-lost'] as const)(
    'keeps consecutive local changes silent when the first PUT is %s',
    async (outcome) => {
      const notifications = await observeSettingsNotifications();
      let resolveFirst!: (value: ReturnType<typeof canonicalSettings>) => void;
      let rejectFirst!: (error: unknown) => void;
      const update = vi
        .spyOn(ProRoomApiClient.prototype, 'updateSettingsSync')
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              resolveFirst = resolve;
              rejectFirst = reject;
            }),
        )
        .mockImplementation(async (input) => ({
          ...canonicalSettings(2, input.masterVolume),
          effects: input.effects,
        }));
      restoreSpies.push(update);
      setState('audio.masterVolume', 0.4);
      await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
      setState('audio.masterVolume', 0.5);
      if (outcome === 'acknowledged') resolveFirst(canonicalSettings(1, 0.4));
      else {
        vi.mocked(ProRoomApiClient.prototype.getSettingsSync).mockResolvedValue(
          canonicalSettings(1, 0.4),
        );
        rejectFirst(new ProRoomApiError('NETWORK_ERROR', 0));
      }
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
      expect(update.mock.calls[1]?.[0]).toMatchObject({ masterVolume: 0.5 });
      expect(getState('audio.masterVolume')).toBe(0.5);
      await new Promise((resolve) => setTimeout(resolve, 350));
      expect(notifications()).toHaveLength(0);
    },
  );

  it('notifies only the remote part of a CAS rebase while retaining the local volume edit', async () => {
    const notifications = await observeSettingsNotifications();
    const update = vi
      .spyOn(ProRoomApiClient.prototype, 'updateSettingsSync')
      .mockRejectedValueOnce(new ProRoomApiError('SETTINGS_SYNC_REVISION_CONFLICT', 409))
      .mockImplementation(async (input) => ({
        ...canonicalSettings(2, input.masterVolume),
        effects: input.effects,
      }));
    restoreSpies.push(update);
    vi.mocked(ProRoomApiClient.prototype.getSettingsSync).mockResolvedValue(
      canonicalSettings(1, 1, 43),
    );
    setState('audio.masterVolume', 0.4);
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(getState('audio.masterVolume')).toBe(0.4);
    expect(getState('audio.reverbMix')).toBe(0.43);
    expect(update.mock.calls[1]?.[0]).toMatchObject({
      masterVolume: 0.4,
      effects: { reverb: { mixPercent: 43 } },
    });
    await vi.waitFor(() => expect(notifications()).toHaveLength(1));
  });

  it('does not turn an already-enabled settings-sync click into a full-state takeover', async () => {
    await observeSettingsNotifications();
    const update = vi
      .spyOn(ProRoomApiClient.prototype, 'updateSettingsSync')
      .mockRejectedValueOnce(new ProRoomApiError('SETTINGS_SYNC_REVISION_CONFLICT', 409))
      .mockImplementation(async (input) => ({
        ...canonicalSettings(2, input.masterVolume),
        effects: input.effects,
      }));
    restoreSpies.push(update);
    vi.mocked(ProRoomApiClient.prototype.getSettingsSync).mockResolvedValue(
      canonicalSettings(1, 1, 43),
    );
    expect(getState('audio.settingsSyncEnabled')).toBe(true);

    // Clicking the already-selected ON chip is not an opt-in transition.
    setSettingsSyncEnabled(true);
    setState('audio.masterVolume', 0.4);

    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1]?.[0]).toMatchObject({
      masterVolume: 0.4,
      effects: { reverb: { mixPercent: 43 } },
    });
    expect(getState('audio.reverbMix')).toBe(0.43);
  });

  it.each(['put', 'reconcile-read'] as const)(
    'does not revive a revoked settings edit when permission returns before its %s settles',
    async (phase) => {
      await observeSettingsNotifications();
      let rejectPut!: (error: unknown) => void;
      const update = vi
        .spyOn(ProRoomApiClient.prototype, 'updateSettingsSync')
        .mockImplementationOnce(
          () =>
            new Promise((_resolve, reject) => {
              rejectPut = reject;
            }),
        )
        .mockImplementation(async (input) => ({
          ...canonicalSettings(2, input.masterVolume),
          effects: input.effects,
        }));
      restoreSpies.push(update);
      const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
      getSettingsSync.mockResolvedValue(canonicalSettings(1, 0.8, 43));
      let resolveRead!: (value: ReturnType<typeof canonicalSettings>) => void;
      if (phase === 'reconcile-read') {
        getSettingsSync.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveRead = resolve;
            }),
        );
      }
      setState('audio.masterVolume', 0.4);
      await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
      if (phase === 'reconcile-read') {
        const reads = getSettingsSync.mock.calls.length;
        rejectPut(new ProRoomApiError('SETTINGS_SYNC_REVISION_CONFLICT', 409));
        await vi.waitFor(() => expect(getSettingsSync.mock.calls.length).toBeGreaterThan(reads));
      }
      const context = getState('room.context');
      setState('room.context', { ...context, capabilities: [] });
      setState('room.context', context);
      const readsBefore = getSettingsSync.mock.calls.length;

      if (phase === 'put') rejectPut(new ProRoomApiError('SETTINGS_SYNC_REVISION_CONFLICT', 409));
      else resolveRead(canonicalSettings(1, 0.8, 43));
      await new Promise((resolve) => setTimeout(resolve, 350));

      expect(update).toHaveBeenCalledOnce();
      expect(getSettingsSync).toHaveBeenCalledTimes(readsBefore);
      // The device follows the room again instead of keeping the revoked edit.
      expect(getState('audio.masterVolume')).toBe(1);
      expect(getState('audio.reverbMix')).toBe(0);

      // Regrant itself does not resurrect the retired edit, but a fresh edit
      // still owns a normal checkpoint and can publish without retry starvation.
      setState('audio.masterVolume', 0.6);
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
      expect(update.mock.calls[1]?.[0]).toMatchObject({ masterVolume: 0.6 });
    },
  );

  it('silently hydrates changed settings after leaving and rejoining the same PRO room', async () => {
    const notifications = await observeSettingsNotifications();
    await receiveSettings(1, 0.6);
    expect(getManagedTimer('settings-change-toast')).not.toBeNull();
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValue(settingsHead(1));
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
      proHeartbeat(settingsHead(1)),
    );
    vi.mocked(ProRoomApiClient.prototype.getSettingsSync).mockResolvedValue(
      canonicalSettings(2, 0.35, 29),
    );
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() => expect(getState('audio.masterVolume')).toBe(0.35));
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(notifications()).toHaveLength(0);
  });

  it('silences the reconnect baseline and resumes notifications at the following revision', async () => {
    const notifications = await observeSettingsNotifications();
    const reconfigure = vi
      .spyOn(ServerProRoomNetworkBridge.prototype, 'reconfigure')
      .mockResolvedValue(undefined);
    restoreSpies.push(reconfigure);
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
      proHeartbeat(settingsHead(1)),
    );
    vi.mocked(ProRoomApiClient.prototype.getSettingsSync).mockResolvedValue(
      canonicalSettings(2, 0.35, 29),
    );
    expect(requestProRoomTransportRecovery()).toBe(true);
    await vi.waitFor(() => expect(reconfigure).toHaveBeenCalled());
    await vi.waitFor(() => expect(getState('audio.masterVolume')).toBe(0.35));
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(notifications()).toHaveLength(0);
    await receiveSettings(3, 0.6, 29);
    await vi.waitFor(() => expect(notifications()).toHaveLength(1));
  });

  it('cancels pending feedback on OFF and silently rebaselines a listener on ON', async () => {
    const notifications = await observeSettingsNotifications();
    await receiveSettings(1, 0.6);
    expect(getManagedTimer('settings-change-toast')).not.toBeNull();
    setSettingsSyncEnabled(false);
    await receiveSettings(2, 0.3, 32);
    expect(getState('audio.masterVolume')).toBe(0.6);
    expect(getState('audio.reverbMix')).toBe(0);
    setState('room.context', { ...getState('room.context'), capabilities: [] });
    setSettingsSyncEnabled(true);
    expect(getState('audio.masterVolume')).toBe(0.3);
    expect(getState('audio.reverbMix')).toBe(0.32);
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(notifications()).toHaveLength(0);
    await refreshUnchangedSettingsHead();
    await receiveSettings(3, 0.45, 32);
    await vi.waitFor(() => expect(notifications()).toHaveLength(1));
  });

  it('silently catches up changes not fetched while OFF before notifying later revisions', async () => {
    const notifications = await observeSettingsNotifications();
    setSettingsSyncEnabled(false);
    setState('room.context', { ...getState('room.context'), capabilities: [] });
    setSettingsSyncEnabled(true);
    expect(getState('audio.masterVolume')).toBe(1);
    await receiveSettings(1, 0.35, 29);
    expect(getState('audio.masterVolume')).toBe(0.35);
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(notifications()).toHaveLength(0);
    await receiveSettings(2, 0.6, 29);
    await vi.waitFor(() => expect(notifications()).toHaveLength(1));
  });

  it('keeps a GET crossing OFF and ON silent without suppressing later remote changes', async () => {
    const notifications = await observeSettingsNotifications();
    const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
    const before = getSettingsSync.mock.calls.length;
    let resolveRead!: (value: ReturnType<typeof canonicalSettings>) => void;
    getSettingsSync.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
    );
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
      proHeartbeat(settingsHead(1)),
    );
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-room-invalidated', roomRevision: 2, effectsRevision: 1 }),
    );
    await vi.waitFor(() => expect(getSettingsSync.mock.calls.length).toBeGreaterThan(before));
    setSettingsSyncEnabled(false);
    setState('room.context', { ...getState('room.context'), capabilities: [] });
    setSettingsSyncEnabled(true);
    await refreshUnchangedSettingsHead();
    resolveRead(canonicalSettings(1, 0.35, 29));
    await vi.waitFor(() => expect(getState('audio.masterVolume')).toBe(0.35));
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(notifications()).toHaveLength(0);
    await receiveSettings(2, 0.6, 29);
    await vi.waitFor(() => expect(notifications()).toHaveLength(1));
  });

  it('keeps a coalesced pass of a refresh started before OFF and ON on its creator notification generation', async () => {
    // The OFF/ON toggle bumps only the notification generation, so the held
    // refresh flight stays live and a newer head joins it. Its second pass
    // starts after the toggle; it must still use the generation captured
    // when the flight was created, not one read when the pass takes the lock.
    const notifications = await observeSettingsNotifications();
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
    const before = getSettingsSync.mock.calls.length;
    let resolveRead!: (value: ReturnType<typeof canonicalSettings>) => void;
    getSettingsSync.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
    );
    heartbeat.mockResolvedValue(proHeartbeat(settingsHead(1)));
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-room-invalidated', roomRevision: 2, effectsRevision: 1 }),
    );
    await vi.waitFor(() => expect(getSettingsSync.mock.calls.length).toBe(before + 1));
    setSettingsSyncEnabled(false);
    setState('room.context', { ...getState('room.context'), capabilities: [] });
    setSettingsSyncEnabled(true);
    await refreshUnchangedSettingsHead();

    getSettingsSync.mockResolvedValue(canonicalSettings(2, 0.6, 29));
    heartbeat.mockResolvedValue(proHeartbeat(settingsHead(2)));
    const heartbeatsBefore = heartbeat.mock.calls.length;
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-room-invalidated', roomRevision: 3, effectsRevision: 2 }),
    );
    await vi.waitFor(() => expect(heartbeat.mock.calls.length).toBeGreaterThan(heartbeatsBefore));
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The newer head joined the held flight instead of starting its own read.
    expect(getSettingsSync.mock.calls.length).toBe(before + 1);

    resolveRead(canonicalSettings(1, 0.35, 29));
    await vi.waitFor(() => expect(getSettingsSync.mock.calls.length).toBe(before + 2));
    await vi.waitFor(() => expect(getState('audio.masterVolume')).toBe(0.6));
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(notifications()).toHaveLength(0);
    await receiveSettings(3, 0.45, 29);
    await vi.waitFor(() => expect(notifications()).toHaveLength(1));
  });

  it('preserves a newer settings edit when an older PUT repairs an epoch mismatch', async () => {
    const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
    await vi.waitFor(() => expect(getSettingsSync).toHaveBeenCalled());
    setState('setup.sessionStarted', true);
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockClear();

    let rejectFirst!: (error: unknown) => void;
    const updateSettingsSync = vi
      .spyOn(ProRoomApiClient.prototype, 'updateSettingsSync')
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockImplementation(async (input) => ({
        schemaVersion: 1,
        view: 'settings-sync',
        roomCode: ROOM_CODE,
        revision: 1,
        updatedAtMs: 2,
        masterVolume: input.masterVolume,
        effects: input.effects,
      }));
    restoreSpies.push(updateSettingsSync);

    setState('audio.masterVolume', 0.51);
    await vi.waitFor(() => expect(updateSettingsSync).toHaveBeenCalledOnce());
    setState('audio.masterVolume', 0.62);
    rejectFirst(new ProRoomApiError('ROOM_EPOCH_MISMATCH', 409));

    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await vi.waitFor(() => expect(updateSettingsSync).toHaveBeenCalledTimes(2));
    expect(updateSettingsSync.mock.calls[1]?.[0]).toMatchObject({ masterVolume: 0.62 });
  });

  it('preserves a newer settings edit when an older PUT fails terminally', async () => {
    const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
    await vi.waitFor(() => expect(getSettingsSync).toHaveBeenCalled());
    setState('setup.sessionStarted', true);

    let rejectFirst!: (error: unknown) => void;
    const updateSettingsSync = vi
      .spyOn(ProRoomApiClient.prototype, 'updateSettingsSync')
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockImplementation(async (input) => ({
        schemaVersion: 1,
        view: 'settings-sync',
        roomCode: ROOM_CODE,
        revision: 1,
        updatedAtMs: 2,
        masterVolume: input.masterVolume,
        effects: input.effects,
      }));
    restoreSpies.push(updateSettingsSync);

    setState('audio.masterVolume', 0.41);
    await vi.waitFor(() => expect(updateSettingsSync).toHaveBeenCalledOnce());
    setState('audio.masterVolume', 0.73);
    rejectFirst(new ProRoomApiError('INVALID_EFFECTS', 400));

    await vi.waitFor(() => expect(updateSettingsSync).toHaveBeenCalledTimes(2));
    expect(updateSettingsSync.mock.calls[1]?.[0]).toMatchObject({ masterVolume: 0.73 });
  });

  async function rejoinForSettingsCheckpoint(): Promise<void> {
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() => expect(getState('audio.masterVolume')).toBe(1));
  }

  it.each([
    ['before-rejoin', 'resolved'],
    ['before-rejoin', 'rejected'],
    ['after-new-edit', 'resolved'],
    ['after-new-edit', 'rejected'],
  ] as const)(
    'retains successor settings when an old epoch heartbeat settles %s and is %s',
    async (settlesAt, outcome) => {
      await vi.waitFor(() => expect(ProRoomApiClient.prototype.getSettingsSync).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      setState('setup.sessionStarted', true);
      let resolveHeartbeat!: (value: ProRoomSnapshot) => void;
      let rejectHeartbeat!: (error: unknown) => void;
      const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
      heartbeat.mockClear();
      heartbeat.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            resolveHeartbeat = (snapshot) => resolve(proHeartbeat(snapshot));
            rejectHeartbeat = reject;
          }),
      );
      const update = vi
        .spyOn(ProRoomApiClient.prototype, 'updateSettingsSync')
        .mockRejectedValueOnce(new ProRoomApiError('ROOM_EPOCH_MISMATCH', 409))
        .mockImplementation(async (input) => ({
          ...canonicalSettings(1, input.masterVolume),
          effects: input.effects,
        }));
      restoreSpies.push(update);
      const settle = () =>
        outcome === 'resolved'
          ? resolveHeartbeat(snapshot())
          : rejectHeartbeat(new ProRoomApiError('NETWORK_ERROR', 0));
      setState('audio.masterVolume', 0.41);
      await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());
      if (settlesAt === 'before-rejoin') {
        settle();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      await rejoinForSettingsCheckpoint();
      setState('audio.masterVolume', 0.73);
      const successorTimer = getManagedTimer('pro-room-effects-checkpoint-debounce');
      expect(successorTimer).not.toBeNull();
      if (settlesAt === 'after-new-edit') {
        settle();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      expect(getManagedTimer('pro-room-effects-checkpoint-debounce')).toBe(successorTimer);
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
      expect(update.mock.calls[1]?.[0]).toMatchObject({ masterVolume: 0.73 });
    },
  );

  it.each(['accepted', 'transient-failure', 'terminal-failure', 'epoch-mismatch'] as const)(
    'ignores an old settings PUT and queued refresh after rejoin when the PUT ends with %s',
    async (outcome) => {
      await vi.waitFor(() => expect(ProRoomApiClient.prototype.getSettingsSync).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      setState('setup.sessionStarted', true);
      let resolvePut!: (value: ReturnType<typeof canonicalSettings>) => void;
      let rejectPut!: (error: unknown) => void;
      const update = vi
        .spyOn(ProRoomApiClient.prototype, 'updateSettingsSync')
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              resolvePut = resolve;
              rejectPut = reject;
            }),
        )
        .mockImplementation(async (input) => ({
          ...canonicalSettings(1, input.masterVolume),
          effects: input.effects,
        }));
      restoreSpies.push(update);
      setState('audio.masterVolume', 0.41);
      await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
      const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
      const heartbeatCalls = heartbeat.mock.calls.length;
      heartbeat.mockResolvedValueOnce(proHeartbeat(settingsHead(1)));
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ type: 'pro-room-invalidated', roomRevision: 2, effectsRevision: 1 }),
      );
      await vi.waitFor(() => expect(heartbeat.mock.calls.length).toBeGreaterThan(heartbeatCalls));
      await new Promise((resolve) => setTimeout(resolve, 0));
      await rejoinForSettingsCheckpoint();
      setState('audio.masterVolume', 0.73);
      const successorTimer = getManagedTimer('pro-room-effects-checkpoint-debounce');
      const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
      const readsBeforeCompletion = getSettingsSync.mock.calls.length;
      const heartbeatsBeforeCompletion = heartbeat.mock.calls.length;
      if (outcome === 'accepted') resolvePut(canonicalSettings(1, 0.41));
      else
        rejectPut(
          new ProRoomApiError(
            outcome === 'transient-failure'
              ? 'NETWORK_ERROR'
              : outcome === 'epoch-mismatch'
                ? 'ROOM_EPOCH_MISMATCH'
                : 'INVALID_EFFECTS',
            outcome === 'transient-failure' ? 0 : outcome === 'epoch-mismatch' ? 409 : 400,
          ),
        );
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(getManagedTimer('pro-room-effects-checkpoint-debounce')).toBe(successorTimer);
      expect(getSettingsSync).toHaveBeenCalledTimes(readsBeforeCompletion);
      expect(heartbeat).toHaveBeenCalledTimes(heartbeatsBeforeCompletion);
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
      expect(update.mock.calls[1]?.[0]).toMatchObject({ masterVolume: 0.73 });
    },
  );

  it.each(['resolved', 'rejected'] as const)(
    'ignores an old settings GET and queued checkpoint after rejoin when the GET is %s',
    async (outcome) => {
      const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
      await vi.waitFor(() => expect(getSettingsSync).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      setState('setup.sessionStarted', true);
      let resolveGet!: (value: ReturnType<typeof canonicalSettings>) => void;
      let rejectGet!: (error: unknown) => void;
      const readsBefore = getSettingsSync.mock.calls.length;
      getSettingsSync.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            resolveGet = resolve;
            rejectGet = reject;
          }),
      );
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValueOnce(
        proHeartbeat(settingsHead(1)),
      );
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ type: 'pro-room-invalidated', roomRevision: 2, effectsRevision: 1 }),
      );
      await vi.waitFor(() =>
        expect(getSettingsSync.mock.calls.length).toBeGreaterThan(readsBefore),
      );
      const update = vi
        .spyOn(ProRoomApiClient.prototype, 'updateSettingsSync')
        .mockImplementation(async (input) => ({
          ...canonicalSettings(1, input.masterVolume),
          effects: input.effects,
        }));
      restoreSpies.push(update);
      setState('audio.masterVolume', 0.41);
      await vi.waitFor(() =>
        expect(getManagedTimer('pro-room-effects-checkpoint-debounce')).toBeNull(),
      );
      expect(update).not.toHaveBeenCalled();
      await rejoinForSettingsCheckpoint();
      setState('audio.masterVolume', 0.73);
      const successorTimer = getManagedTimer('pro-room-effects-checkpoint-debounce');
      if (outcome === 'resolved') resolveGet(canonicalSettings(1, 0.8));
      else rejectGet(new ProRoomApiError('NETWORK_ERROR', 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(getManagedTimer('pro-room-effects-checkpoint-debounce')).toBe(successorTimer);
      expect(getState('audio.masterVolume')).toBe(0.73);
      await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
      expect(update.mock.calls[0]?.[0]).toMatchObject({ masterVolume: 0.73 });
    },
  );

  it('ignores an old queue-mode conflict instead of discarding the same edit in a successor room', async () => {
    await vi.waitFor(() => expect(ProRoomApiClient.prototype.getQueueMode).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    let rejectPut!: (error: unknown) => void;
    const update = vi
      .spyOn(ProRoomApiClient.prototype, 'updateQueueMode')
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectPut = reject;
          }),
      )
      .mockImplementation(async (input) => ({
        schemaVersion: 1,
        view: 'queue-mode',
        roomCode: ROOM_CODE,
        revision: 1,
        playlistRevision: 1,
        updatedAtMs: 2,
        repeatMode: input.repeatMode,
        shuffleEnabled: input.shuffleEnabled,
        shuffleOrder: input.shuffleOrder,
      }));
    restoreSpies.push(update);
    setState('playlist.repeatMode', 1);
    await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
    await rejoinForSettingsCheckpoint();
    await vi.waitFor(() => expect(getState('playlist.repeatMode')).toBe(0));
    setState('playlist.repeatMode', 1);
    const getQueueMode = vi.mocked(ProRoomApiClient.prototype.getQueueMode);
    const readsBeforeCompletion = getQueueMode.mock.calls.length;
    rejectPut(new ProRoomApiError('QUEUE_MODE_REVISION_CONFLICT', 409));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getState('playlist.repeatMode')).toBe(1);
    expect(getQueueMode).toHaveBeenCalledTimes(readsBeforeCompletion);
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1]?.[0]).toMatchObject({ repeatMode: 1 });
  });

  it('retries one pending effects and queue-mode refresh after the first GET rejects', async () => {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    const getSettingsSync = vi.mocked(ProRoomApiClient.prototype.getSettingsSync);
    const getQueueMode = vi.mocked(ProRoomApiClient.prototype.getQueueMode);
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    heartbeat.mockClear();
    getSettingsSync.mockClear();
    getQueueMode.mockClear();

    let rejectEffects!: (error: unknown) => void;
    let rejectQueueMode!: (error: unknown) => void;
    getSettingsSync
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectEffects = reject;
          }),
      )
      .mockResolvedValue({
        schemaVersion: 1,
        view: 'settings-sync',
        roomCode: ROOM_CODE,
        revision: 1,
        updatedAtMs: 2,
        masterVolume: 1,
        effects: createDefaultRoomEffectsState(),
      });
    getQueueMode
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectQueueMode = reject;
          }),
      )
      .mockResolvedValue({
        schemaVersion: 1,
        view: 'queue-mode',
        roomCode: ROOM_CODE,
        revision: 1,
        playlistRevision: 1,
        updatedAtMs: 2,
        repeatMode: 0,
        shuffleEnabled: false,
        shuffleOrder: [],
      });

    const invalidatedSnapshot = (revision: number): ProRoomSnapshot => ({
      ...snapshot(),
      revision,
      effectsRevision: 1,
      queueModeRevision: 1,
      presence: { ...snapshot().presence, revision },
    });
    heartbeat
      .mockResolvedValueOnce(proHeartbeat(invalidatedSnapshot(2)))
      .mockResolvedValueOnce(proHeartbeat(invalidatedSnapshot(3)))
      .mockResolvedValue(proHeartbeat(invalidatedSnapshot(4)));

    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
    );
    await vi.waitFor(() => expect(getSettingsSync).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(getQueueMode).toHaveBeenCalledOnce());
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 3 }),
    );
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledTimes(2));

    rejectEffects(new Error('effects unavailable'));
    rejectQueueMode(new Error('queue mode unavailable'));
    await vi.waitFor(() => expect(getSettingsSync).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(getQueueMode).toHaveBeenCalledTimes(2));

    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 4 }),
    );
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledTimes(3));
    expect(getSettingsSync).toHaveBeenCalledTimes(2);
    expect(getQueueMode).toHaveBeenCalledTimes(2);
  });

  it('does not start a late BOT target preparation after the transition is cancelled', async () => {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    heartbeat.mockClear();
    let resolveHeartbeat!: (value: ProRoomSnapshot) => void;
    heartbeat.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveHeartbeat = (snapshot) => resolve(proHeartbeat(snapshot));
        }),
    );
    const event = {
      ...prepareEvent(TRANSITION_READY),
      target: playback(1, {
        queueItemId: ADDED_QUEUE_ITEM_ID,
        youtubeVideoId: ADDED_VIDEO_ID,
      }),
    };

    acceptProRoomRealtimeFrameForTests(serverFrame(event as unknown as Record<string, unknown>));
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());
    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        type: 'pro-playback-cancel',
        transitionId: TRANSITION_READY,
        serverTimeMs: 10_050,
        reason: 'superseded',
      }),
    );
    resolveHeartbeat(
      recountProPlaylist({
        ...snapshot(),
        revision: 2,
        playlistRevision: 2,
        playlist: [
          ...snapshot().playlist,
          {
            queueItemId: ADDED_QUEUE_ITEM_ID,
            name: 'BOT-added track',
            source: { kind: 'youtube', videoId: ADDED_VIDEO_ID },
          },
        ],
      }),
    );
    await vi.waitFor(() =>
      expect(
        getState('playlist.items').some((item) => item.queueItemId === ADDED_QUEUE_ITEM_ID),
      ).toBe(true),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(prepareMedia).not.toHaveBeenCalled();
    expect(reportReady).not.toHaveBeenCalled();
  });

  it('announces PRO joins, renames and leaves once each, and a rename as no join or leave', async () => {
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    heartbeat.mockClear();
    const messages: string[] = [];
    const off = bus.on('chat:system-message', (text) => messages.push(text));
    const peerTwo = {
      participantId: 'participant_00002',
      memberId: 'member_0000000002',
      memberDisplayNumber: 1,
      isAuthenticated: true,
      displayName: 'Peer 2',
      devicePlatform: 'other' as const,
      role: 'controller' as const,
      capabilities: ['effects.control' as const, 'playback.control' as const],
      joinedAtMs: 2,
    };
    try {
      const joined: ProRoomSnapshot = {
        ...snapshot(),
        revision: 2,
        administrators: [
          ...snapshot().administrators,
          {
            memberId: peerTwo.memberId,
            memberDisplayNumber: peerTwo.memberDisplayNumber,
            isAuthenticated: peerTwo.isAuthenticated,
            displayName: peerTwo.displayName,
            role: 'controller',
            permissions: {
              'media.add': false,
              'playback.control': true,
              'members.kick': false,
              'chat.notice': false,
            },
            inheritedPermissions: [],
            onlineDeviceCount: 1,
          },
        ],
        presence: {
          ...snapshot().presence,
          revision: 2,
          participants: [...snapshot().presence.participants, peerTwo],
        },
      };
      heartbeat.mockResolvedValue(proHeartbeat(joined));
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
      );
      await vi.waitFor(() => expect(messages).toHaveLength(1));
      expect(messages[0]).toContain('Peer 2');

      // A replayed invalidation adds no row.
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(messages).toHaveLength(1);

      const renamed: ProRoomSnapshot = {
        ...joined,
        revision: 3,
        administrators: joined.administrators.map((administrator) =>
          administrator.memberId === peerTwo.memberId
            ? { ...administrator, displayName: 'Listening room' }
            : administrator,
        ),
        presence: {
          ...joined.presence,
          revision: 3,
          participants: [
            joined.presence.participants[0],
            { ...peerTwo, displayName: 'Listening room' },
          ],
        },
      };
      heartbeat.mockResolvedValue(proHeartbeat(renamed));
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 3 }),
      );
      await vi.waitFor(() =>
        expect(getState('network.peerLabels').participant_00002).toBe('Listening room'),
      );
      expect(messages.slice(1)).toEqual([
        t('chat.peer_renamed', { old: 'Peer 2', name: 'Listening room' }),
      ]);

      const departed: ProRoomSnapshot = {
        ...renamed,
        revision: 4,
        administrators: renamed.administrators.map((administrator) =>
          administrator.memberId === peerTwo.memberId
            ? { ...administrator, onlineDeviceCount: 0 }
            : administrator,
        ),
        presence: {
          ...renamed.presence,
          revision: 4,
          participants: [renamed.presence.participants[0]],
        },
      };
      heartbeat.mockResolvedValue(proHeartbeat(departed));
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 4 }),
      );
      await vi.waitFor(() => expect(messages).toHaveLength(3));
      expect(messages[2]).toContain('Listening room');
    } finally {
      off();
    }
  });

  it('does not report media READY until a fresh server clock sample is available', async () => {
    let resolveClock!: (value: boolean) => void;
    waitForClock.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolveClock = resolve;
      }),
    );

    acceptProRoomRealtimeFrameForTests(
      serverFrame(prepareEvent(TRANSITION_READY) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());
    expect(reportReady).not.toHaveBeenCalled();

    resolveClock(true);
    await vi.waitFor(() =>
      expect(reportReady).toHaveBeenCalledWith(
        expect.objectContaining({ transitionId: TRANSITION_READY, status: 'ready' }),
      ),
    );
  });

  it('cancels an uncommitted PREPARE and restores it from the replacement control ticket', async () => {
    const pending = prepareEvent(TRANSITION_READY);
    acceptProRoomRealtimeFrameForTests(serverFrame(pending as unknown as Record<string, unknown>));
    await vi.waitFor(() => expect(reportReady).toHaveBeenCalledOnce());

    const reconfigure = vi
      .spyOn(ServerProRoomNetworkBridge.prototype, 'reconfigure')
      .mockResolvedValue(undefined);
    const consumePending = vi
      .spyOn(ServerProRoomNetworkBridge.prototype, 'consumePendingPlaybackTransition')
      .mockReturnValueOnce(pending);
    restoreSpies.push(reconfigure, consumePending);

    expect(requestProRoomTransportRecovery()).toBe(true);
    expect(cancelMedia).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(reconfigure).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(reportReady).toHaveBeenCalledTimes(2));
  });

  it('re-prepares the exact committed checkpoint when the original PREPARE failed', async () => {
    prepareMedia
      .mockImplementationOnce(async (request) => ({
        status: 'failed' as const,
        authority: request.authority,
        queueItemId: request.queueItemId,
        reason: 'player-unavailable' as const,
      }))
      .mockImplementationOnce(async (request) => ({
        status: 'ready' as const,
        authority: request.authority,
        queueItemId: request.queueItemId,
        mediaKind: 'youtube' as const,
        durationSeconds: 180,
        youtubeSubIndex: request.youtubeSubIndex ?? null,
        youtubeVideoId: request.youtubeVideoId ?? null,
      }));

    const prepared = prepareEvent(TRANSITION_FAILED);
    acceptProRoomRealtimeFrameForTests(serverFrame(prepared as unknown as Record<string, unknown>));
    await vi.waitFor(() =>
      expect(reportReady).toHaveBeenCalledWith(
        expect.objectContaining({ transitionId: TRANSITION_FAILED, status: 'failed' }),
      ),
    );

    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(TRANSITION_FAILED) as unknown as Record<string, unknown>),
    );

    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    expect(prepareMedia).toHaveBeenCalledTimes(2);
    expect(commitMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        committedPlaybackRevision: 1,
        queueItemId: QUEUE_ITEM_ID,
        state: 'playing',
        timingMode: 'scheduled-control',
      }),
    );
  });

  it('serializes canonical COMMITs and prevents a slow older revision from finishing last', async () => {
    let resolveFirst!: (value: { status: 'applied'; authority: ProPlaybackAuthorityToken }) => void;
    commitMedia.mockImplementationOnce(
      (_request) =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );

    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 2) as unknown as Record<string, unknown>),
    );
    await Promise.resolve();
    expect(commitMedia).toHaveBeenCalledTimes(1);

    const firstAuthority = commitMedia.mock.calls[0]?.[0].authority as ProPlaybackAuthorityToken;
    resolveFirst({ status: 'applied', authority: firstAuthority });
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledTimes(2));

    executeCommand.mockResolvedValueOnce({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'unchanged',
      transition: null,
      playback: playback(2),
      serverTimeMs: 10_300,
    });
    routeProPlaybackCommand({
      kind: 'pause',
      queueItemId: QUEUE_ITEM_ID,
      positionSeconds: 5,
    });
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());
    expect(executeCommand.mock.calls[0]?.[0].command).toEqual({ type: 'pause', baseRevision: 2 });
  });

  it('ignores an out-of-order stale COMMIT without cancelling the newer in-flight revision', async () => {
    let resolveNewer!: (value: { status: 'applied'; authority: ProPlaybackAuthorityToken }) => void;
    commitMedia.mockImplementationOnce(
      (_request) =>
        new Promise((resolve) => {
          resolveNewer = resolve;
        }),
    );

    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 2) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());

    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await Promise.resolve();
    expect(commitMedia).toHaveBeenCalledOnce();

    const newerAuthority = commitMedia.mock.calls[0]?.[0].authority as ProPlaybackAuthorityToken;
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockClear();
    resolveNewer({ status: 'applied', authority: newerAuthority });
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());

    // A duplicate rev2 must now be stale. In the buggy ordering, late rev1
    // cancelled rev2 before it could publish lastAppliedPlaybackRevision, so
    // this duplicate started a second media commit.
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 2) as unknown as Record<string, unknown>),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(commitMedia).toHaveBeenCalledOnce();
  });

  it('does not serialize a new room incarnation behind an abandoned media COMMIT', async () => {
    let resolveAbandoned!: (value: {
      status: 'applied';
      authority: ProPlaybackAuthorityToken;
    }) => void;
    commitMedia.mockImplementationOnce(
      (_request) =>
        new Promise((resolve) => {
          resolveAbandoned = resolve;
        }),
    );

    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());

    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });

    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledTimes(2));

    const abandonedAuthority = commitMedia.mock.calls[0]?.[0]
      .authority as ProPlaybackAuthorityToken;
    resolveAbandoned({ status: 'applied', authority: abandonedAuthority });
  });

  it('does not let a late command response poison a new room incarnation revision', async () => {
    let resolveAbandoned!: (
      value: Awaited<ReturnType<ProRoomApiClient['executePlaybackCommand']>>,
    ) => void;
    executeCommand.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAbandoned = resolve;
        }),
    );

    routeProPlaybackCommand(
      { kind: 'pause', queueItemId: QUEUE_ITEM_ID, positionSeconds: 5 },
      { wasPlaying: true },
    );
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());

    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });

    resolveAbandoned({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'unchanged',
      transition: null,
      playback: playback(99),
      serverTimeMs: 10_099,
    });
    await Promise.resolve();

    routeProPlaybackCommand(
      { kind: 'play', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 },
      { wasPlaying: false },
    );
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2));
    expect(executeCommand.mock.calls[1]?.[0].command).toEqual({
      type: 'play',
      baseRevision: 0,
    });
  });

  it('does not run an old queued command after rejoining the same room incarnation', async () => {
    let resolveAbandoned!: (
      value: Awaited<ReturnType<ProRoomApiClient['executePlaybackCommand']>>,
    ) => void;
    executeCommand.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAbandoned = resolve;
        }),
    );

    routeProPlaybackCommand(
      { kind: 'pause', queueItemId: QUEUE_ITEM_ID, positionSeconds: 5 },
      { wasPlaying: true },
    );
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());
    routeProPlaybackCommand(
      { kind: 'play', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 },
      { wasPlaying: false },
    );

    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });

    resolveAbandoned({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'unchanged',
      transition: null,
      playback: playback(0),
      serverTimeMs: 10_000,
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(executeCommand).toHaveBeenCalledOnce();

    routeProPlaybackCommand(
      { kind: 'play', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 },
      { wasPlaying: false },
    );
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2));
    expect(executeCommand.mock.calls[1]?.[0].command).toEqual({
      type: 'play',
      baseRevision: 0,
    });
  });

  it.each([
    ['kickMember', 'SESSION_REQUIRED', 401],
    ['kickMember', 'PERMISSION_REQUIRED', 403],
    ['kickPresence', 'SESSION_REQUIRED', 401],
    ['kickPresence', 'PERMISSION_REQUIRED', 403],
  ] as const)('fences a stale %s failure %s after rejoining', async (method, code, status) => {
    let rejectKick!: (reason: unknown) => void;
    const kick = vi.spyOn(ProRoomApiClient.prototype, method).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectKick = reject;
        }),
    );
    restoreSpies.push(kick);
    const operation =
      method === 'kickMember'
        ? kickActiveProRoomMember('member_target_0001')
        : kickActiveProRoomPresence('participant_target_0001');
    const rejected = expect(operation).rejects.toMatchObject({
      code: 'PRO_ROOM_SESSION_SUPERSEDED',
    });
    await vi.waitFor(() => expect(kick).toHaveBeenCalledOnce());
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    rejectKick(new ProRoomApiError(code, status));
    await rejected;
    expect(getState('room.context')).toMatchObject({ kind: 'pro', roomId: ROOM_CODE });
  });

  it.each([
    ['kickMember', 'SESSION_REQUIRED', 401],
    ['kickMember', 'PERMISSION_REQUIRED', 403],
    ['kickPresence', 'SESSION_REQUIRED', 401],
    ['kickPresence', 'PERMISSION_REQUIRED', 403],
  ] as const)('preserves the current session %s failure %s', async (method, code, status) => {
    const failure = new ProRoomApiError(code, status);
    const kick = vi.spyOn(ProRoomApiClient.prototype, method).mockRejectedValueOnce(failure);
    restoreSpies.push(kick);
    const operation =
      method === 'kickMember'
        ? kickActiveProRoomMember('member_target_0001')
        : kickActiveProRoomPresence('participant_target_0001');
    await expect(operation).rejects.toBe(failure);
  });

  it.each([
    [false, 'REQUEST_FAILED', 'error.network_generic'],
    [false, 'SERVICE_MAINTENANCE', 'error.service_maintenance'],
    [true, 'REQUEST_FAILED', null],
  ] as const)(
    'answers a failed chat kick only in the room it was typed in (left=%s, %s)',
    async (left, code, answer) => {
      requestProRoomLeave();
      await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
      const withTarget = snapshot();
      withTarget.presence.participants.push({
        participantId: 'participant_target_0001',
        memberId: 'member_target_0001',
        memberDisplayNumber: 1,
        isAuthenticated: false,
        displayName: 'Target',
        devicePlatform: 'other',
        role: 'member',
        capabilities: [],
        joinedAtMs: 2,
      });
      vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValue(withTarget);
      await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      let rejectKick!: (reason: unknown) => void;
      const kick = vi.spyOn(ProRoomApiClient.prototype, 'kickMember').mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectKick = reject;
          }),
      );
      restoreSpies.push(kick);
      const lines: string[] = [];
      const off = bus.on('chat:system-message', (text) => lines.push(text));
      bus.emit('pro-room:kick-member', 'member_target_0001');
      await vi.waitFor(() => expect(kick).toHaveBeenCalledOnce());
      if (left) {
        requestProRoomLeave();
        await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
      }

      rejectKick(new ProRoomApiError(code, 503));
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(lines).toEqual(answer ? [t(answer)] : []);
      off();
    },
  );

  it.each([false, true])(
    'recovers a terminal chat kick only while its session remains current (rejoined=%s)',
    async (rejoined) => {
      requestProRoomLeave();
      await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
      const withTarget = snapshot();
      withTarget.presence.participants.push({
        participantId: 'participant_target_0001',
        memberId: 'member_target_0001',
        memberDisplayNumber: 1,
        isAuthenticated: false,
        displayName: 'Target',
        devicePlatform: 'other',
        role: 'member',
        capabilities: [],
        joinedAtMs: 2,
      });
      vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValue(withTarget);
      await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      let rejectKick!: (reason: unknown) => void;
      const kick = vi.spyOn(ProRoomApiClient.prototype, 'kickMember').mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectKick = reject;
          }),
      );
      restoreSpies.push(kick);
      bus.emit('pro-room:kick-member', 'member_target_0001');
      await vi.waitFor(() => expect(kick).toHaveBeenCalledOnce());
      if (rejoined) {
        requestProRoomLeave();
        await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
        await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      }
      const closeSession = vi.mocked(ProRoomApiClient.prototype.closeSessionFenced);
      const closeCallsBeforeFailure = closeSession.mock.calls.length;
      rejectKick(new ProRoomApiError('SESSION_REQUIRED', 401));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(getState('room.context').kind).toBe(rejoined ? 'pro' : 'standard');
      if (rejoined) expect(closeSession).toHaveBeenCalledTimes(closeCallsBeforeFailure);
    },
  );

  it('does not let a late terminal command error close a new room incarnation', async () => {
    let rejectAbandoned!: (reason: unknown) => void;
    executeCommand.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectAbandoned = reject;
        }),
    );

    routeProPlaybackCommand(
      { kind: 'pause', queueItemId: QUEUE_ITEM_ID, positionSeconds: 5 },
      { wasPlaying: true },
    );
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());

    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    const closeSession = vi.mocked(ProRoomApiClient.prototype.closeSessionFenced);
    const closeCallsAfterRejoin = closeSession.mock.calls.length;

    rejectAbandoned(new ProRoomApiError('SESSION_REQUIRED'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(getState('room.context')).toMatchObject({ kind: 'pro', roomId: ROOM_CODE });
    expect(closeSession).toHaveBeenCalledTimes(closeCallsAfterRejoin);
  });

  it('applies one matching COMMIT, ignores duplicate/stale epochs, and fences CANCEL by transition', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ ...prepareEvent(TRANSITION_COMMIT), timingMode: 'zero-start' }),
    );
    await vi.waitFor(() => expect(reportReady).toHaveBeenCalledOnce());

    const committed = {
      ...commitEvent(TRANSITION_COMMIT, 1, COMMIT_LEAD_MS),
      timingMode: 'zero-start',
    };
    acceptProRoomRealtimeFrameForTests(serverFrame(committed));
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    expect(commitMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        committedPlaybackRevision: 1,
        queueItemId: QUEUE_ITEM_ID,
        state: 'playing',
        timingMode: 'zero-start',
        youtubeVideoId: VIDEO_ID,
        youtubeSubIndex: 0,
      }),
    );

    acceptProRoomRealtimeFrameForTests(serverFrame(committed));
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 2) as unknown as Record<string, unknown>, ROOM_EPOCH + 1),
    );
    acceptProRoomRealtimeFrameForTests(
      serverFrame(
        {
          type: 'pro-playback-cancel',
          transitionId: TRANSITION_FAILED,
          serverTimeMs: 10_200,
          reason: 'wrong-transition',
        },
        ROOM_EPOCH + 1,
      ),
    );
    await Promise.resolve();

    expect(commitMedia).toHaveBeenCalledOnce();
    expect(cancelMedia).not.toHaveBeenCalled();
  });

  // The lead of a COMMIT says when it starts, never which kind of start. A
  // transition COMMIT that names no kind follows the running timeline at any
  // lead, the 699 ms (one below the lead) that marked a zero-start before PRO
  // snapshot schemaVersion 2 included (ZS-05).
  it.each([COMMIT_LEAD_MS - 1, COMMIT_LEAD_MS, COMMIT_LEAD_MS + 2])(
    'starts a transition COMMIT that names no start kind at a %i ms lead as a scheduled control',
    async (wireLeadMs) => {
      acceptProRoomRealtimeFrameForTests(
        serverFrame(prepareEvent(TRANSITION_COMMIT) as unknown as Record<string, unknown>),
      );
      await vi.waitFor(() => expect(reportReady).toHaveBeenCalledOnce());

      acceptProRoomRealtimeFrameForTests(
        serverFrame(
          commitEvent(TRANSITION_COMMIT, 1, wireLeadMs) as unknown as Record<string, unknown>,
        ),
      );
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      expect(commitMedia).toHaveBeenCalledWith(
        expect.objectContaining({ committedPlaybackRevision: 1, timingMode: 'scheduled-control' }),
      );
    },
  );

  // PRO snapshot schemaVersion 2 names the start kind on every PREPARE and
  // transition COMMIT (Q4). The named kind decides, whatever the lead.
  it.each([
    { timingMode: 'zero-start', wireLeadMs: COMMIT_LEAD_MS, prepareNamesKind: true },
    { timingMode: 'scheduled-control', wireLeadMs: COMMIT_LEAD_MS - 1, prepareNamesKind: true },
    // A transition prepared before the Worker named kinds, committed after.
    { timingMode: 'zero-start', wireLeadMs: COMMIT_LEAD_MS, prepareNamesKind: false },
  ] as const)(
    'starts a COMMIT that names $timingMode at a $wireLeadMs ms lead as $timingMode (PREPARE names it: $prepareNamesKind)',
    async ({ timingMode, wireLeadMs, prepareNamesKind }) => {
      const prepared = prepareEvent(TRANSITION_COMMIT);
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ ...prepared, ...(prepareNamesKind ? { timingMode } : {}) }),
      );
      await vi.waitFor(() => expect(reportReady).toHaveBeenCalledOnce());

      acceptProRoomRealtimeFrameForTests(
        serverFrame({ ...commitEvent(TRANSITION_COMMIT, 1, wireLeadMs), timingMode }),
      );
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      expect(commitMedia).toHaveBeenCalledWith(
        expect.objectContaining({ committedPlaybackRevision: 1, timingMode }),
      );
    },
  );

  it('reads a start kind it does not know as a scheduled control, even at the 699 ms lead', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ ...prepareEvent(TRANSITION_COMMIT), timingMode: 'learned-start' }),
    );
    await vi.waitFor(() => expect(reportReady).toHaveBeenCalledOnce());

    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        ...commitEvent(TRANSITION_COMMIT, 1, COMMIT_LEAD_MS - 1),
        timingMode: 'learned-start',
      }),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    expect(commitMedia).toHaveBeenCalledWith(
      expect.objectContaining({ committedPlaybackRevision: 1, timingMode: 'scheduled-control' }),
    );
  });

  // The kind belongs to the transition the Worker made, not to the route the
  // COMMIT took: without its PREPARE here, no learned lead (ZS-09).
  it('keeps a COMMIT that names zero-start without its PREPARE a scheduled control', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        ...commitEvent(TRANSITION_COMMIT, 1, COMMIT_LEAD_MS),
        timingMode: 'zero-start',
      }),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    expect(commitMedia).toHaveBeenCalledWith(
      expect.objectContaining({ committedPlaybackRevision: 1, timingMode: 'scheduled-control' }),
    );
  });

  it('advances command baseRevision after a canonical COMMIT', async () => {
    const prepared = prepareEvent(TRANSITION_COMMIT);
    acceptProRoomRealtimeFrameForTests(serverFrame(prepared as unknown as Record<string, unknown>));
    await vi.waitFor(() => expect(reportReady).toHaveBeenCalledOnce());
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(TRANSITION_COMMIT) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());

    executeCommand.mockResolvedValueOnce({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'unchanged',
      transition: null,
      playback: playback(1),
      serverTimeMs: 10_200,
    });
    expect(
      routeProPlaybackCommand({
        kind: 'seek',
        queueItemId: QUEUE_ITEM_ID,
        positionSeconds: 42,
      }),
    ).toBe(true);

    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());
    expect(executeCommand.mock.calls[0]?.[0].command).toEqual({
      type: 'seek',
      baseRevision: 1,
      positionSeconds: 42,
    });
  });

  it('rendezvous-releases the current running checkpoint locally after a fresh heartbeat', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());

    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockClear();
    heartbeat.mockResolvedValueOnce(
      proHeartbeat({
        ...snapshot(playback(1, { positionSeconds: 23, updatedAtMs: Date.now() })),
        revision: 2,
      }),
    );
    const loading: unknown[] = [];
    const off = bus.on('pro-playback:transition-loading', (...value) => loading.push(value));
    try {
      await expect(requestActiveProRoomPlaybackReconciliation()).resolves.toBe(true);
    } finally {
      off();
    }

    expect(heartbeat).toHaveBeenCalledOnce();
    expect(prepareMedia).toHaveBeenCalledOnce();
    expect(commitMedia).toHaveBeenCalledTimes(2);
    const localCommit = commitMedia.mock.calls[1]![0];
    expect(localCommit).toEqual(
      expect.objectContaining({
        committedPlaybackRevision: 1,
        queueItemId: QUEUE_ITEM_ID,
        state: 'playing',
        timingMode: 'scheduled-control',
      }),
    );
    // YouTube picks its release instant before preparing and settles exactly
    // there, so the release only plays: prepared and committed positions match.
    expect(localCommit.positionSeconds).toBe(prepareMedia.mock.calls[0]![0].positionSeconds);
    expect(localCommit.scheduleDelayMs).toBeGreaterThanOrEqual(1_400);
    expect(localCommit.positionSeconds).toBeCloseTo(23 + localCommit.scheduleDelayMs / 1_000, 1);
    expect(localCommit.authority.transitionId).toMatch(/^local_sync_1_/);
    // Only this device realigned, so the transport keeps taking presses.
    expect(loading).toEqual([
      [true, true],
      [false, false],
    ]);
  });

  it('uses a freshly calibrated server clock instead of a skewed local wall clock', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());

    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockClear();
    heartbeat.mockResolvedValueOnce(
      proHeartbeat({
        ...snapshot(playback(1, { positionSeconds: 23, updatedAtMs: 10_000 })),
        revision: 2,
      }),
    );
    waitForClock.mockClear();
    const serverNow = vi
      .spyOn(ServerProRoomNetworkBridge.prototype, 'serverNowMs', 'get')
      .mockReturnValue(12_000);
    const localNow = vi.spyOn(Date, 'now').mockReturnValue(9_000_000);
    restoreSpies.push(serverNow, localNow);

    await expect(requestActiveProRoomPlaybackReconciliation()).resolves.toBe(true);

    expect(waitForClock).toHaveBeenCalledWith({
      serverDeadlineAtMs: Number.MAX_SAFE_INTEGER,
      fallbackTimeoutMs: 1_000,
      signal: expect.any(AbortSignal),
    });
    // The server clock reads 25s now; the planned release lands that far ahead.
    const localCommit = commitMedia.mock.calls[1]![0];
    expect(localCommit).toEqual(expect.objectContaining({ committedPlaybackRevision: 1 }));
    expect(localCommit.scheduleDelayMs).toBeGreaterThanOrEqual(1_400);
    expect(localCommit.positionSeconds).toBeCloseTo(25 + localCommit.scheduleDelayMs / 1_000, 3);
  });

  describe('when a manual YouTube rendezvous overruns its planned instant', () => {
    let localNowMs = 0;

    async function overrunningRendezvous(overruns: number) {
      acceptProRoomRealtimeFrameForTests(
        serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
      );
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      localNowMs = 9_000_000;
      const localNow = vi.spyOn(Date, 'now').mockImplementation(() => localNowMs);
      // Server time stays 8,988s behind local time: 12s at the request.
      const serverNow = vi
        .spyOn(ServerProRoomNetworkBridge.prototype, 'serverNowMs', 'get')
        .mockImplementation(() => localNowMs - 8_988_000);
      restoreSpies.push(serverNow, localNow);
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValueOnce(
        proHeartbeat({
          ...snapshot(playback(1, { positionSeconds: 23, updatedAtMs: 10_000 })),
          revision: 2,
        }),
      );
      prepareMedia.mockClear();
      commitMedia.mockClear();
      cancelMedia.mockClear();
      const prepareInstantly = prepareMedia.getMockImplementation()!;
      for (let index = 0; index < overruns; index += 1) {
        prepareMedia.mockImplementationOnce(async (request) => {
          localNowMs += 5_000;
          return prepareInstantly(request);
        });
      }
      await expect(requestActiveProRoomPlaybackReconciliation()).resolves.toBe(true);
      return prepareMedia.mock.calls.map(([request]) => request);
    }

    it('re-arms once at a fresh instant so release still only plays', async () => {
      const [first, second] = await overrunningRendezvous(1);

      expect(prepareMedia).toHaveBeenCalledTimes(2);
      expect(second!.authority.transitionId).not.toBe(first!.authority.transitionId);
      expect(cancelMedia).toHaveBeenCalledWith(first!.authority);
      expect(commitMedia).toHaveBeenCalledOnce();
      const committed = commitMedia.mock.calls[0]![0];
      expect(committed.authority.transitionId).toBe(second!.authority.transitionId);
      expect(committed.positionSeconds).toBe(second!.positionSeconds);
      // Server time advanced five seconds (25s -> 30s) during the overrun.
      expect(committed.positionSeconds).toBeCloseTo(30 + committed.scheduleDelayMs / 1_000, 3);
      expect(committed.scheduleDelayMs).toBeGreaterThanOrEqual(1_400);
    });

    it('rejoins directly instead of staying silent when preparation fails', async () => {
      acceptProRoomRealtimeFrameForTests(
        serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
      );
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValueOnce(
        proHeartbeat({
          ...snapshot(playback(1, { positionSeconds: 23, updatedAtMs: Date.now() })),
          revision: 2,
        }),
      );
      prepareMedia.mockClear();
      commitMedia.mockClear();
      prepareMedia.mockImplementationOnce(async (request) => ({
        status: 'failed',
        authority: request.authority,
        queueItemId: request.queueItemId,
        reason: 'timeout',
      }));

      await expect(requestActiveProRoomPlaybackReconciliation()).resolves.toBe(true);

      // The arm paused the endpoint while preparing; a direct rejoin keeps the
      // running room audible here instead of waiting for a server transition.
      expect(prepareMedia).toHaveBeenCalledOnce();
      expect(commitMedia).toHaveBeenCalledOnce();
      const direct = commitMedia.mock.calls[0]![0];
      expect(direct.authority.transitionId).toBeNull();
      expect(direct.scheduleDelayMs).toBe(0);
      expect(direct.positionSeconds).toBeCloseTo(23, 0);
    });

    it('keeps the established rebased release after a second overrun', async () => {
      await overrunningRendezvous(2);

      expect(prepareMedia).toHaveBeenCalledTimes(2);
      expect(commitMedia).toHaveBeenCalledOnce();
      // 35s at release preparation plus the App's own 700ms rebased
      // (reconciliation) lead, not the Worker's COMMIT lead.
      expect(commitMedia.mock.calls[0]![0]).toEqual(
        expect.objectContaining({
          scheduleDelayMs: 700,
          positionSeconds: expect.closeTo(35.7, 3),
        }),
      );
    });
  });

  it('lets a newer server PREPARE supersede an in-flight local manual rendezvous', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());

    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValueOnce(
      proHeartbeat({
        ...snapshot(playback(1, { positionSeconds: 23, updatedAtMs: Date.now() })),
        revision: 2,
      }),
    );
    let resolveLocal!: (result: ProPlaybackPrepareResult) => void;
    prepareMedia.mockImplementationOnce(
      (_request) =>
        new Promise<ProPlaybackPrepareResult>((resolve) => {
          resolveLocal = resolve;
        }),
    );

    const loading: unknown[] = [];
    const off = bus.on('pro-playback:transition-loading', (...value) => loading.push(value));
    const syncing = requestActiveProRoomPlaybackReconciliation();
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());
    const localAuthority = prepareMedia.mock.calls[0]?.[0].authority;

    acceptProRoomRealtimeFrameForTests(
      serverFrame(prepareEvent(TRANSITION_READY, 1) as unknown as Record<string, unknown>),
    );
    off();
    // The whole room waits now, and not only this device.
    expect(loading).toEqual([
      [true, true],
      [true, false],
    ]);
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(cancelMedia).toHaveBeenCalledWith(localAuthority));

    resolveLocal({
      status: 'ready',
      authority: localAuthority,
      queueItemId: QUEUE_ITEM_ID,
      mediaKind: 'youtube',
      durationSeconds: 180,
      youtubeSubIndex: 0,
      youtubeVideoId: VIDEO_ID,
    });

    await expect(syncing).resolves.toBe(false);
    await vi.waitFor(() => expect(reportReady).toHaveBeenCalledOnce());
    expect(commitMedia).toHaveBeenCalledOnce();
  });

  it('pauses the room at once when a Pause arrives while this device realigns', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValueOnce(
      proHeartbeat({
        ...snapshot(playback(1, { positionSeconds: 23, updatedAtMs: Date.now() })),
        revision: 2,
      }),
    );
    prepareMedia.mockImplementationOnce(() => new Promise<ProPlaybackPrepareResult>(() => {}));
    const paused = playback(2, { state: 'paused', positionSeconds: 24 });
    executeCommand.mockResolvedValueOnce({
      status: 'committed',
      playback: paused,
      serverTimeMs: Date.now(),
    });

    const syncing = requestActiveProRoomPlaybackReconciliation();
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());
    routeProPlaybackCommand(
      { kind: 'pause', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 },
      { wasPlaying: true },
    );

    await expect(syncing).resolves.toBe(false);
    expect(executeCommand.mock.calls[0]?.[0].command).toEqual({ type: 'pause', baseRevision: 1 });
    await vi.waitFor(() =>
      expect(commitMedia.mock.calls.at(-1)?.[0]).toMatchObject({
        committedPlaybackRevision: 2,
        state: 'paused',
        positionSeconds: 24,
      }),
    );
  });

  it('does not wait for clock calibration when reconciling an exact paused checkpoint', async () => {
    const paused = playback(1, { state: 'paused', positionSeconds: 37 });
    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        ...commitEvent(null, 1),
        playback: paused,
      } as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());

    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValueOnce(
      proHeartbeat({
        ...snapshot(paused),
        revision: 2,
      }),
    );
    waitForClock.mockClear();

    await expect(requestActiveProRoomPlaybackReconciliation()).resolves.toBe(true);

    expect(waitForClock).not.toHaveBeenCalled();
    expect(commitMedia.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({ state: 'paused', positionSeconds: 37 }),
    );
  });

  it('remembers a lifecycle that starts hidden and reconciles when first shown', async () => {
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));

    const resumed = snapshot(
      playback(1, { positionSeconds: 18, updatedAtMs: Date.now(), state: 'playing' }),
    );
    vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValueOnce(resumed);
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(resumed));
    setDocumentVisibility('hidden', false);
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(ProRoomApiClient.prototype.heartbeat).toHaveBeenCalled());
    commitMedia.mockClear();
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockClear();

    setDocumentVisibility('visible');

    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    expect(ProRoomApiClient.prototype.heartbeat).toHaveBeenCalled();
  });

  it('shows the loading state while a foreground YouTube rejoin prepares', async () => {
    const current = {
      ...snapshot(playback(1, { positionSeconds: 18, updatedAtMs: Date.now(), state: 'playing' })),
      revision: 2,
    };
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ ...commitEvent(null, 1), playback: current.playback } as unknown as Record<
        string,
        unknown
      >),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
    commitMedia.mockClear();
    const loading: boolean[] = [];
    const duringPrepare: boolean[][] = [];
    const prepareImplementation = prepareMedia.getMockImplementation()!;
    prepareMedia.mockImplementation(async (request) => {
      duringPrepare.push([...loading]);
      return prepareImplementation(request);
    });
    const off = bus.on('pro-playback:transition-loading', (value) => loading.push(value));
    try {
      setDocumentVisibility('hidden');
      setDocumentVisibility('visible');

      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(loading).toEqual([true, false]));
      // The arm pauses the iframe while it prepares; the transport shows a
      // spinner meanwhile instead of a Play button over a silent endpoint.
      expect(duringPrepare).toEqual([[true]]);
    } finally {
      off();
    }
  });

  it('runs a stronger manual rendezvous after an overlapping visibility repair', async () => {
    const current = {
      ...snapshot(playback(1, { positionSeconds: 18, updatedAtMs: Date.now(), state: 'playing' })),
      revision: 2,
    };
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ ...commitEvent(null, 1), playback: current.playback } as unknown as Record<
        string,
        unknown
      >),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());

    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockClear();
    prepareMedia.mockClear();
    commitMedia.mockClear();
    let resolveVisibilityHeartbeat!: (value: ProRoomSnapshot) => void;
    heartbeat
      .mockImplementationOnce(() =>
        new Promise<ProRoomSnapshot>((resolve) => {
          resolveVisibilityHeartbeat = resolve;
        }).then(proHeartbeat),
      )
      .mockResolvedValue(proHeartbeat(current));

    setDocumentVisibility('hidden');
    setDocumentVisibility('visible');
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());

    // The foreground repair is YouTube-only. A manual Sync arriving during that
    // request covers all media, so it is stronger and must not silently
    // inherit the narrower in-flight promise.
    const manualSync = requestActiveProRoomPlaybackReconciliation();
    resolveVisibilityHeartbeat(current);

    await expect(manualSync).resolves.toBe(true);
    expect(heartbeat).toHaveBeenCalledTimes(2);
    // Both now rejoin through a planned local rendezvous of their own.
    expect(prepareMedia).toHaveBeenCalledTimes(2);
    expect(commitMedia).toHaveBeenCalledTimes(2);
    const manualCommit = commitMedia.mock.calls[1]![0];
    expect(manualCommit).toEqual(
      expect.objectContaining({ state: 'playing', timingMode: 'scheduled-control' }),
    );
    expect(manualCommit.positionSeconds).toBe(prepareMedia.mock.calls[1]![0].positionSeconds);
    expect(manualCommit.scheduleDelayMs).toBeGreaterThanOrEqual(1_400);
  });

  describe('background-return Sync', () => {
    function fileSnapshot(state: 'playing' | 'paused'): ProRoomSnapshot {
      const base = snapshot(
        playback(1, {
          state,
          positionSeconds: 18,
          updatedAtMs: Date.now(),
          youtubeVideoId: null,
          youtubeSubIndex: null,
        }),
      );
      return {
        ...base,
        revision: 2,
        playlist: [
          {
            queueItemId: QUEUE_ITEM_ID,
            name: 'Server-authoritative file',
            source: {
              kind: 'pro-r2',
              assetId: 'asset_00000000001',
              version: 1,
              byteLength: 1024,
              mime: 'audio/flac',
            },
          },
        ],
      };
    }

    it('does not re-apply a YouTube checkpoint the visibility pass already re-applied', async () => {
      const current = await establishCurrentPlayingCheckpoint();
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));

      setDocumentVisibility('hidden');
      setDocumentVisibility('visible');
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      await vi.waitFor(() =>
        expect(getManagedTimer('pro-room-visibility-playback-recovery')).toBeNull(),
      );

      requestProRoomBackgroundReturnSync();
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(prepareMedia).toHaveBeenCalledOnce();
      expect(commitMedia).toHaveBeenCalledOnce();

      // The next return is a new one and syncs again.
      setDocumentVisibility('hidden');
      setDocumentVisibility('visible');
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledTimes(2));
      requestProRoomBackgroundReturnSync();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(commitMedia).toHaveBeenCalledTimes(2);
    });

    it('joins an in-flight YouTube visibility pass instead of starting a second rendezvous', async () => {
      const current = await establishCurrentPlayingCheckpoint();
      const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
      let resolveVisibilityHeartbeat!: (value: ProRoomSnapshot) => void;
      heartbeat
        .mockImplementationOnce(() =>
          new Promise<ProRoomSnapshot>((resolve) => {
            resolveVisibilityHeartbeat = resolve;
          }).then(proHeartbeat),
        )
        .mockResolvedValue(proHeartbeat(current));

      setDocumentVisibility('hidden');
      setDocumentVisibility('visible');
      await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());

      // Unlike a manual Sync, the background-return Sync widens this same
      // return's repair, which already covers the current YouTube item.
      requestProRoomBackgroundReturnSync();
      resolveVisibilityHeartbeat(current);

      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(heartbeat).toHaveBeenCalledOnce();
      expect(prepareMedia).toHaveBeenCalledOnce();
      expect(commitMedia).toHaveBeenCalledOnce();
    });

    it.each(['playing', 'paused'] as const)(
      're-applies a %s file checkpoint once the YouTube-only visibility pass leaves it',
      async (state) => {
        await establishCurrentPlayingCheckpoint();
        const current = fileSnapshot(state);
        vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
        prepareMedia.mockImplementation(async (request) => ({
          status: 'ready',
          authority: request.authority,
          queueItemId: request.queueItemId,
          mediaKind: 'file',
          durationSeconds: 180,
          youtubeSubIndex: null,
          youtubeVideoId: null,
        }));

        setDocumentVisibility('hidden');
        setDocumentVisibility('visible');
        await vi.waitFor(() => expect(ProRoomApiClient.prototype.heartbeat).toHaveBeenCalledOnce());
        await new Promise((resolve) => setTimeout(resolve, 20));
        // Local-file output waits for the app's AudioContext inspection.
        expect(commitMedia).not.toHaveBeenCalled();

        const loading: unknown[] = [];
        const off = bus.on('pro-playback:transition-loading', (...value) => loading.push(value));
        requestProRoomBackgroundReturnSync();
        await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
        expect(commitMedia.mock.calls[0]![0]).toEqual(
          expect.objectContaining({ queueItemId: QUEUE_ITEM_ID, state }),
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
        off();
        // The file stops while it is prepared again, so the transport keeps taking presses.
        expect(loading).toEqual(
          state === 'playing'
            ? [
                [true, true],
                [false, false],
              ]
            : [],
        );
        expect(commitMedia).toHaveBeenCalledOnce();
        expect(getManagedTimer('pro-room-visibility-playback-recovery')).toBeNull();
      },
    );
  });

  it('does not share A heartbeat with B and runs the live B follow-up', async () => {
    const current = await establishCurrentPlayingCheckpoint();
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    let resolveAHeartbeat!: (value: ProRoomSnapshot) => void;
    heartbeat
      .mockImplementationOnce(() =>
        new Promise<ProRoomSnapshot>((resolve) => {
          resolveAHeartbeat = resolve;
        }).then(proHeartbeat),
      )
      .mockResolvedValue(proHeartbeat(current));
    const ownerA = createReconciliationLiveness();
    const ownerB = createReconciliationLiveness();

    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());
    ownerA.invalidate();
    const requestB = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerB.liveness,
    });
    resolveAHeartbeat(current);

    await expect(requestA).resolves.toBe(false);
    await expect(requestB).resolves.toBe(true);
    expect(heartbeat).toHaveBeenCalledTimes(2);
    expect(waitForClock).toHaveBeenCalledOnce();
    expect(prepareMedia).toHaveBeenCalledOnce();
    expect(commitMedia).toHaveBeenCalledOnce();
  });

  it('runs B after a rejected A heartbeat instead of stranding the follow-up', async () => {
    const current = await establishCurrentPlayingCheckpoint();
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    let rejectAHeartbeat!: (reason: unknown) => void;
    heartbeat
      .mockImplementationOnce(() =>
        new Promise<ProRoomSnapshot>((_resolve, reject) => {
          rejectAHeartbeat = reject;
        }).then(proHeartbeat),
      )
      .mockResolvedValue(proHeartbeat(current));
    const ownerA = createReconciliationLiveness();
    const ownerB = createReconciliationLiveness();

    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());
    ownerA.invalidate();
    const requestB = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerB.liveness,
    });
    rejectAHeartbeat(new ProRoomApiError('NETWORK_ERROR'));

    await expect(requestA).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await expect(requestB).resolves.toBe(true);
    expect(heartbeat).toHaveBeenCalledTimes(2);
    expect(prepareMedia).toHaveBeenCalledOnce();
    expect(commitMedia).toHaveBeenCalledOnce();
  });

  it('drops A after a late clock calibration and runs B from a fresh heartbeat', async () => {
    const current = await establishCurrentPlayingCheckpoint();
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
    let resolveAClock!: (value: boolean) => void;
    waitForClock
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveAClock = resolve;
          }),
      )
      .mockResolvedValue(true);
    const ownerA = createReconciliationLiveness();
    const ownerB = createReconciliationLiveness();

    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(waitForClock).toHaveBeenCalledOnce());
    ownerA.invalidate();
    const requestB = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerB.liveness,
    });
    resolveAClock(true);

    await expect(requestA).resolves.toBe(false);
    await expect(requestB).resolves.toBe(true);
    expect(ProRoomApiClient.prototype.heartbeat).toHaveBeenCalledTimes(2);
    expect(waitForClock).toHaveBeenCalledTimes(2);
    expect(prepareMedia).toHaveBeenCalledOnce();
    expect(commitMedia).toHaveBeenCalledOnce();
  });

  it('returns false without preparing when the current clock wait reports unavailable', async () => {
    const current = await establishCurrentPlayingCheckpoint();
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
    waitForClock.mockResolvedValueOnce(false);
    const owner = createReconciliationLiveness();

    await expect(
      requestActiveProRoomPlaybackReconciliation({
        showLoading: false,
        liveness: owner.liveness,
      }),
    ).resolves.toBe(false);

    expect(prepareMedia).not.toHaveBeenCalled();
    expect(commitMedia).not.toHaveBeenCalled();
  });

  it('runs B after a rejected A clock wait', async () => {
    const current = await establishCurrentPlayingCheckpoint();
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
    let rejectAClock!: (reason: unknown) => void;
    waitForClock
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((_resolve, reject) => {
            rejectAClock = reject;
          }),
      )
      .mockResolvedValue(true);
    const ownerA = createReconciliationLiveness();
    const ownerB = createReconciliationLiveness();

    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(waitForClock).toHaveBeenCalledOnce());
    ownerA.invalidate();
    const requestB = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerB.liveness,
    });
    rejectAClock(new Error('clock unavailable'));

    await expect(requestA).rejects.toThrow('clock unavailable');
    await expect(requestB).resolves.toBe(true);
    expect(waitForClock).toHaveBeenCalledTimes(2);
    expect(prepareMedia).toHaveBeenCalledOnce();
    expect(commitMedia).toHaveBeenCalledOnce();
  });

  it.each(['ready', 'failed'] as const)(
    'cancels stale A after a newer-checkpoint %s PREPARE and gives B a fresh restore',
    async (outcome) => {
      const scenario = await beginStaleNewerCheckpointPreparation();
      scenario.resolveA(
        outcome === 'ready'
          ? {
              status: 'ready',
              authority: scenario.authorityA,
              queueItemId: QUEUE_ITEM_ID,
              mediaKind: 'youtube',
              durationSeconds: 180,
              youtubeSubIndex: 0,
              youtubeVideoId: VIDEO_ID,
            }
          : {
              status: 'failed',
              authority: scenario.authorityA,
              queueItemId: QUEUE_ITEM_ID,
              reason: 'player-unavailable',
            },
      );

      await expect(scenario.requestA).resolves.toBe(false);
      await expect(scenario.requestB).resolves.toBe(true);
      expect(prepareMedia).toHaveBeenCalledTimes(2);
      expect(commitMedia).toHaveBeenCalledOnce();
      expect(cancelMedia).toHaveBeenCalledWith(scenario.authorityA);
    },
  );

  it('cancels a rejected newer-checkpoint PREPARE and lets B retry from a clean endpoint', async () => {
    const scenario = await beginStaleNewerCheckpointPreparation();
    scenario.rejectA(new Error('prepare failed'));

    await expect(scenario.requestA).rejects.toThrow('prepare failed');
    await expect(scenario.requestB).resolves.toBe(true);
    expect(prepareMedia).toHaveBeenCalledTimes(2);
    expect(commitMedia).toHaveBeenCalledOnce();
    expect(cancelMedia).toHaveBeenCalledWith(scenario.authorityA);
  });

  it('keeps an overlapping ordinary heartbeat authoritative when local A becomes stale', async () => {
    const newer = {
      ...snapshot(playback(1, { positionSeconds: 18, updatedAtMs: Date.now(), state: 'playing' })),
      revision: 2,
    };
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    let resolveHeartbeat!: (value: ProRoomSnapshot) => void;
    heartbeat.mockClear();
    heartbeat.mockImplementationOnce(() =>
      new Promise<ProRoomSnapshot>((resolve) => {
        resolveHeartbeat = resolve;
      }).then(proHeartbeat),
    );
    heartbeat.mockResolvedValue(proHeartbeat(newer));
    prepareMedia.mockClear();
    commitMedia.mockClear();
    cancelMedia.mockClear();
    let endpointCurrentAtPrepare: boolean | undefined;
    prepareMedia.mockImplementationOnce(async (request) => {
      endpointCurrentAtPrepare = request.isCurrent?.();
      return {
        status: 'ready',
        authority: request.authority,
        queueItemId: request.queueItemId,
        mediaKind: 'youtube',
        durationSeconds: 180,
        youtubeSubIndex: request.youtubeSubIndex ?? null,
        youtubeVideoId: request.youtubeVideoId ?? null,
      };
    });
    const ownerA = createReconciliationLiveness();
    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());

    // A visible lifecycle pulse is an ordinary room-authoritative heartbeat.
    // It shares the network flight but must keep its own default playback owner.
    document.dispatchEvent(new Event('visibilitychange'));
    expect(heartbeat).toHaveBeenCalledOnce();
    ownerA.invalidate();
    resolveHeartbeat(newer);

    await expect(requestA).resolves.toBe(false);
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    expect(prepareMedia).toHaveBeenCalledOnce();
    expect(endpointCurrentAtPrepare).toBe(true);
    expect(cancelMedia).not.toHaveBeenCalled();
  });

  it('runs one ordinary same-revision follower after A PREPARE goes stale, then gives B fresh work', async () => {
    const newer = {
      ...snapshot(playback(1, { positionSeconds: 18, updatedAtMs: Date.now(), state: 'playing' })),
      revision: 2,
    };
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    let resolveHeartbeat!: (value: ProRoomSnapshot) => void;
    let resolveAPrepare!: (value: ProPlaybackPrepareResult) => void;
    heartbeat.mockClear();
    heartbeat.mockImplementationOnce(() =>
      new Promise<ProRoomSnapshot>((resolve) => {
        resolveHeartbeat = resolve;
      }).then(proHeartbeat),
    );
    heartbeat.mockResolvedValue(proHeartbeat(newer));
    prepareMedia.mockClear();
    commitMedia.mockClear();
    cancelMedia.mockClear();
    prepareMedia.mockImplementationOnce(
      () =>
        new Promise<ProPlaybackPrepareResult>((resolve) => {
          resolveAPrepare = resolve;
        }),
    );
    const ownerA = createReconciliationLiveness();
    const ownerB = createReconciliationLiveness();
    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());

    document.dispatchEvent(new Event('visibilitychange'));
    resolveHeartbeat(newer);
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());
    const authorityA = prepareMedia.mock.calls[0]![0].authority;
    ownerA.invalidate();
    const requestB = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerB.liveness,
    });
    resolveAPrepare({
      status: 'ready',
      authority: authorityA,
      queueItemId: QUEUE_ITEM_ID,
      mediaKind: 'youtube',
      durationSeconds: 180,
      youtubeSubIndex: 0,
      youtubeVideoId: VIDEO_ID,
    });

    await expect(requestA).resolves.toBe(false);
    await expect(requestB).resolves.toBe(true);
    expect(prepareMedia).toHaveBeenCalledTimes(3);
    expect(commitMedia).toHaveBeenCalledTimes(2);
    expect(cancelMedia).toHaveBeenCalledWith(authorityA);
  });

  it('drops A after late preparation resolves and gives B its own rendezvous', async () => {
    const current = await establishCurrentPlayingCheckpoint();
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
    let resolveAPrepare!: (value: ProPlaybackPrepareResult) => void;
    prepareMedia.mockImplementationOnce(
      () =>
        new Promise<ProPlaybackPrepareResult>((resolve) => {
          resolveAPrepare = resolve;
        }),
    );
    const ownerA = createReconciliationLiveness();
    const ownerB = createReconciliationLiveness();

    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());
    const authorityA = prepareMedia.mock.calls[0]?.[0].authority;
    ownerA.invalidate();
    const requestB = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerB.liveness,
    });
    resolveAPrepare({
      status: 'ready',
      authority: authorityA,
      queueItemId: QUEUE_ITEM_ID,
      mediaKind: 'youtube',
      durationSeconds: 180,
      youtubeSubIndex: 0,
      youtubeVideoId: VIDEO_ID,
    });

    await expect(requestA).resolves.toBe(false);
    await expect(requestB).resolves.toBe(true);
    expect(prepareMedia).toHaveBeenCalledTimes(2);
    expect(commitMedia).toHaveBeenCalledOnce();
    expect(cancelMedia).toHaveBeenCalledWith(authorityA);
  });

  it('returns false and releases preparation when the current endpoint is not ready', async () => {
    const current = await establishCurrentPlayingCheckpoint();
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
    prepareResult = 'failed';
    const owner = createReconciliationLiveness();

    await expect(
      requestActiveProRoomPlaybackReconciliation({
        showLoading: false,
        liveness: owner.liveness,
      }),
    ).resolves.toBe(false);

    expect(prepareMedia).toHaveBeenCalledOnce();
    expect(commitMedia).not.toHaveBeenCalled();
    expect(cancelMedia).toHaveBeenCalledOnce();
  });

  it('releases rejected A preparation and runs B instead of inheriting the failed owner', async () => {
    const current = await establishCurrentPlayingCheckpoint();
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
    let rejectAPrepare!: (reason: unknown) => void;
    prepareMedia.mockImplementationOnce(
      () =>
        new Promise<ProPlaybackPrepareResult>((_resolve, reject) => {
          rejectAPrepare = reject;
        }),
    );
    const ownerA = createReconciliationLiveness();
    const ownerB = createReconciliationLiveness();

    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());
    const authorityA = prepareMedia.mock.calls[0]?.[0].authority;
    ownerA.invalidate();
    const requestB = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerB.liveness,
    });
    rejectAPrepare(new Error('prepare failed'));

    await expect(requestA).rejects.toThrow('prepare failed');
    await expect(requestB).resolves.toBe(true);
    expect(prepareMedia).toHaveBeenCalledTimes(2);
    expect(commitMedia).toHaveBeenCalledOnce();
    expect(cancelMedia).toHaveBeenCalledWith(authorityA);
  });

  it('checks exact ownership after commit resolves before starting B', async () => {
    const current = await establishCurrentPlayingCheckpoint();
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
    let resolveACommit!: (value: ProPlaybackCommitResult) => void;
    commitMedia.mockImplementationOnce(
      () =>
        new Promise<ProPlaybackCommitResult>((resolve) => {
          resolveACommit = resolve;
        }),
    );
    const ownerA = createReconciliationLiveness();
    const ownerB = createReconciliationLiveness();

    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    const commitRequestA = commitMedia.mock.calls[0]?.[0];
    ownerA.invalidate();
    expect(commitRequestA?.isCurrent?.()).toBe(false);
    const requestB = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerB.liveness,
    });
    resolveACommit({ status: 'applied', authority: commitRequestA!.authority });

    await expect(requestA).resolves.toBe(false);
    await expect(requestB).resolves.toBe(true);
    expect(prepareMedia).toHaveBeenCalledTimes(2);
    expect(commitMedia).toHaveBeenCalledTimes(2);
  });

  it('releases rejected A commit ownership before B prepares', async () => {
    const current = await establishCurrentPlayingCheckpoint();
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(current));
    let rejectACommit!: (reason: unknown) => void;
    commitMedia.mockImplementationOnce(
      () =>
        new Promise<ProPlaybackCommitResult>((_resolve, reject) => {
          rejectACommit = reject;
        }),
    );
    const ownerA = createReconciliationLiveness();
    const ownerB = createReconciliationLiveness();

    const requestA = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerA.liveness,
    });
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    const authorityA = commitMedia.mock.calls[0]![0].authority;
    ownerA.invalidate();
    const requestB = requestActiveProRoomPlaybackReconciliation({
      showLoading: false,
      liveness: ownerB.liveness,
    });
    rejectACommit(new Error('commit failed'));

    await expect(requestA).rejects.toThrow('commit failed');
    await expect(requestB).resolves.toBe(true);
    expect(prepareMedia).toHaveBeenCalledTimes(2);
    expect(commitMedia).toHaveBeenCalledTimes(2);
    expect(cancelMedia).toHaveBeenCalledWith(authorityA);
  });

  it('retains foreground recovery after an async failure and schedules a retry', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());

    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockClear();
    heartbeat.mockRejectedValueOnce(new ProRoomApiError('NETWORK_ERROR')).mockResolvedValue(
      proHeartbeat({
        ...snapshot(playback(1, { updatedAtMs: Date.now() })),
        revision: 2,
      }),
    );
    setDocumentVisibility('hidden');
    setDocumentVisibility('visible');

    await vi.waitFor(() =>
      expect(getManagedTimer('pro-room-visibility-playback-recovery')).not.toBeNull(),
    );
    expect(commitMedia).toHaveBeenCalledOnce();

    // A duplicate visible notification is harmless and demonstrates that the
    // failed attempt did not consume the pending recovery intent.
    setDocumentVisibility('visible');
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledTimes(2));
  });

  it('re-applies unchanged playing state before settling a local play control', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    executeCommand.mockClear();
    executeCommand.mockResolvedValueOnce({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'unchanged',
      transition: null,
      playback: playback(1, { positionSeconds: 31, updatedAtMs: Date.now() }),
      serverTimeMs: Date.now(),
    });
    const settled: Array<{ kind: string; status: string }> = [];
    const off = bus.on('pro-playback:ui-control-settled', (event) => settled.push(event));
    try {
      expect(
        routeProPlaybackCommand(
          { kind: 'play', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 },
          { wasPlaying: false },
        ),
      ).toBe(true);
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledTimes(2));
      await vi.waitFor(() =>
        expect(settled).toEqual([expect.objectContaining({ kind: 'play', status: 'applied' })]),
      );
    } finally {
      off();
    }

    // A frozen YouTube endpoint rejoins through a planned local rendezvous,
    // landing at the room position of its release instant without a seek.
    const rejoinCommit = commitMedia.mock.calls[1]![0];
    expect(rejoinCommit).toEqual(expect.objectContaining({ committedPlaybackRevision: 1 }));
    expect(rejoinCommit.positionSeconds).toBe(prepareMedia.mock.calls.at(-1)![0].positionSeconds);
    expect(rejoinCommit.positionSeconds).toBeCloseTo(31 + rejoinCommit.scheduleDelayMs / 1_000, 1);
  });

  it('maps a native YouTube sub-video boundary to one exact-revision server next', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    executeCommand.mockClear();
    executeCommand.mockResolvedValueOnce({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'unchanged',
      transition: null,
      playback: playback(1),
      serverTimeMs: 10_200,
    });

    expect(
      routeProPlaybackCommand({
        kind: 'advance-sub-video',
        queueItemId: QUEUE_ITEM_ID,
        positionSeconds: 179.5,
      }),
    ).toBe(true);

    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());
    expect(executeCommand.mock.calls[0]?.[0].command).toEqual({
      type: 'next',
      baseRevision: 1,
      automatic: true,
    });
  });

  it('settles a local seek token only after the canonical media endpoint applies', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    prepareMedia.mockClear();
    commitMedia.mockClear();
    const targetPlayback = playback(2, { positionSeconds: 42 });
    const transition = {
      ...prepareEvent(TRANSITION_READY, 1),
      target: targetPlayback,
    };
    executeCommand.mockResolvedValueOnce({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'preparing',
      transition,
      playback: playback(1),
      serverTimeMs: 10_000,
    });
    let resolveCommit!: (value: {
      status: 'applied';
      authority: ProPlaybackAuthorityToken;
    }) => void;
    commitMedia.mockImplementationOnce(
      (_request) =>
        new Promise((resolve) => {
          resolveCommit = resolve;
        }),
    );
    const settled: Array<{ token: number; status: string }> = [];
    const off = bus.on('pro-playback:ui-control-settled', (event) => settled.push(event));
    try {
      routeProPlaybackCommand(
        { kind: 'seek', queueItemId: QUEUE_ITEM_ID, positionSeconds: 42 },
        { wasPlaying: true },
      );
      await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalledOnce());

      acceptProRoomRealtimeFrameForTests(
        serverFrame({
          ...commitEvent(TRANSITION_READY, 2),
          playback: targetPlayback,
        } as unknown as Record<string, unknown>),
      );
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      expect(settled).toEqual([]);

      const request = commitMedia.mock.calls[0]?.[0];
      resolveCommit({ status: 'applied', authority: request.authority });
      await vi.waitFor(() =>
        expect(settled).toEqual([expect.objectContaining({ status: 'applied' })]),
      );
    } finally {
      off();
    }
  });

  it('names the pending transition when a seek belongs to the track it prepares', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    const answer = (transition: ProRoomPlaybackPrepareEvent) =>
      executeCommand.mockResolvedValueOnce({
        schemaVersion: 1,
        roomCode: ROOM_CODE,
        status: 'preparing',
        transition,
        playback: playback(1),
        serverTimeMs: 10_000,
      });
    const chosen: ProRoomPlaybackPrepareEvent = {
      ...prepareEvent(TRANSITION_READY, 1),
      target: playback(2, { queueItemId: ADDED_QUEUE_ITEM_ID, youtubeVideoId: ADDED_VIDEO_ID }),
    };
    answer(chosen);
    routeProPlaybackCommand({
      kind: 'select',
      queueItemId: ADDED_QUEUE_ITEM_ID,
      positionSeconds: 0,
      youtubeSubIndex: 0,
      youtubeVideoId: ADDED_VIDEO_ID,
    });
    await vi.waitFor(() => expect(isProPlaybackTrackSelectionPending()).toBe(false));
    executeCommand.mockClear();

    const moved = { ...chosen, transitionId: TRANSITION_FAILED };
    answer({ ...moved, target: { ...chosen.target, positionSeconds: 30 } });
    answer({ ...moved, transitionId: TRANSITION_COMMIT });
    for (const positionSeconds of [30, 40]) {
      routeProPlaybackCommand({ kind: 'seek', queueItemId: ADDED_QUEUE_ITEM_ID, positionSeconds });
    }
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2));
    expect(
      executeCommand.mock.calls.map((call: [{ command: unknown }]) => call[0].command),
    ).toEqual([
      {
        type: 'seek',
        baseRevision: 1,
        positionSeconds: 30,
        pendingTransitionId: TRANSITION_READY,
      },
      // The first seek replaced the transition; the second one follows it.
      {
        type: 'seek',
        baseRevision: 1,
        positionSeconds: 40,
        pendingTransitionId: TRANSITION_FAILED,
      },
    ]);
  });

  it('knows where the room is moving until this device has applied it', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(getProPlaybackTargetPosition(QUEUE_ITEM_ID)).toBeNull());
    const moved = prepareEvent(TRANSITION_READY, 1);
    moved.target = playback(2, { positionSeconds: 104 });
    acceptProRoomRealtimeFrameForTests(serverFrame(moved as unknown as Record<string, unknown>));
    expect(getProPlaybackTargetPosition(QUEUE_ITEM_ID)).toBe(104);
    expect(getProPlaybackTargetPosition(ADDED_QUEUE_ITEM_ID)).toBeNull();

    let apply!: () => void;
    commitMedia.mockImplementationOnce(
      (request) =>
        new Promise((resolve) => {
          apply = () => resolve({ status: 'applied', authority: request.authority });
        }),
    );
    const commit = commitEvent(TRANSITION_READY, 2);
    commit.playback = { ...moved.target, updatedAtMs: commit.executeAtMs };
    acceptProRoomRealtimeFrameForTests(serverFrame(commit as unknown as Record<string, unknown>));
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledTimes(2));
    expect(getProPlaybackTargetPosition(QUEUE_ITEM_ID)).toBeGreaterThanOrEqual(104);
    apply();
    await vi.waitFor(() => expect(getProPlaybackTargetPosition(QUEUE_ITEM_ID)).toBeNull());
  });

  it('steps Next on from the start being prepared, also when that start commits on the way', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    executeCommand.mockClear();
    const press = () =>
      routeProPlaybackCommand({ kind: 'next', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 });
    const prepared = prepareEvent(TRANSITION_READY, 1);
    executeCommand.mockResolvedValueOnce({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'preparing',
      transition: prepared,
      playback: playback(1),
      serverTimeMs: 10_000,
    });
    let refuse!: (error: unknown) => void;
    executeCommand.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    );
    press();
    press();
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2));
    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        ...commitEvent(TRANSITION_READY, 2),
        playback: prepared.target,
      } as unknown as Record<string, unknown>),
    );
    refuse(new ProRoomApiError('PLAYBACK_REVISION_CONFLICT', 409));
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(3));
    expect(
      executeCommand.mock.calls.map((call: [{ command: unknown }]) => call[0].command),
    ).toEqual([
      { type: 'next', baseRevision: 1 },
      { type: 'next', baseRevision: 1, pendingTransitionId: TRANSITION_READY },
      { type: 'next', baseRevision: 2 },
    ]);
  });

  it.each([
    ['the same video at another position', { positionSeconds: 5_000 }, false, true],
    ['the same video at another position after its commit', { positionSeconds: 5_000 }, true, true],
    ['another track', { queueItemId: ADDED_QUEUE_ITEM_ID, youtubeVideoId: ADDED_VIDEO_ID }, false],
    [
      'another track after its commit',
      { queueItemId: ADDED_QUEUE_ITEM_ID, youtubeVideoId: ADDED_VIDEO_ID },
      true,
    ],
    ['the same video again after another track played', {}, 'another track'],
  ])(
    'follows the named start of a Next on the way when it is replaced by %s',
    async (_name, target, committed, sentAgain = false) => {
      acceptProRoomRealtimeFrameForTests(
        serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
      );
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      const prepare = (
        transitionId: string,
        baseRevision: number,
        overrides: Partial<ProRoomPlaybackCheckpoint> = {},
      ) =>
        acceptProRoomRealtimeFrameForTests(
          serverFrame({
            ...prepareEvent(transitionId, baseRevision),
            target: playback(baseRevision + 1, overrides),
          } as unknown as Record<string, unknown>),
        );
      prepare(TRANSITION_READY, 1);
      executeCommand.mockClear();
      let refuse!: (error: unknown) => void;
      executeCommand.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            refuse = reject;
          }),
      );
      routeProPlaybackCommand({ kind: 'next', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 });
      await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());

      if (committed) {
        const played =
          committed === 'another track'
            ? { queueItemId: ADDED_QUEUE_ITEM_ID, youtubeVideoId: ADDED_VIDEO_ID }
            : {};
        acceptProRoomRealtimeFrameForTests(
          serverFrame({
            ...commitEvent(committed === true ? TRANSITION_READY : null, 2),
            playback: playback(2, played),
          } as unknown as Record<string, unknown>),
        );
        await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledTimes(2));
      }
      const baseRevision = committed ? 2 : 1;
      prepare(TRANSITION_FAILED, baseRevision, target);
      const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
      heartbeat.mockClear();
      refuse(new ProRoomApiError('PLAYBACK_REVISION_CONFLICT', 409));
      await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
      if (sentAgain) await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      const next = { type: 'next' };
      expect(
        executeCommand.mock.calls.map((call: [{ command: unknown }]) => call[0].command),
      ).toEqual([
        { ...next, baseRevision: 1, pendingTransitionId: TRANSITION_READY },
        ...(sentAgain ? [{ ...next, baseRevision, pendingTransitionId: TRANSITION_FAILED }] : []),
      ]);
    },
  );

  it('follows the named start of a Next on the way when the outgoing track is removed', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    const prepare = (transitionId: string, basePlaybackRevision: number) =>
      acceptProRoomRealtimeFrameForTests(
        serverFrame(
          prepareEvent(transitionId, basePlaybackRevision) as unknown as Record<string, unknown>,
        ),
      );
    prepare(TRANSITION_READY, 1);
    executeCommand.mockClear();
    let refuse!: (error: unknown) => void;
    executeCommand.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    );
    routeProPlaybackCommand({ kind: 'next', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 });
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());

    // The room commits an idle revision and prepares the same track on it.
    acceptProRoomRealtimeFrameForTests(
      serverFrame({
        ...commitEvent(null, 2),
        playback: playback(2, {
          state: 'idle',
          queueItemId: null,
          youtubeVideoId: null,
          youtubeSubIndex: null,
        }),
      } as unknown as Record<string, unknown>),
    );
    prepare(TRANSITION_FAILED, 2);
    refuse(new ProRoomApiError('PLAYBACK_REVISION_CONFLICT', 409));
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2));
    expect(executeCommand.mock.calls[1]?.[0].command).toEqual({
      type: 'next',
      baseRevision: 2,
      pendingTransitionId: TRANSITION_FAILED,
    });
  });

  it('runs a Next pressed right after a selection only when the server took the selection', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    const selectThenNext = () => {
      executeCommand.mockClear();
      routeProPlaybackCommand({
        kind: 'select',
        queueItemId: QUEUE_ITEM_ID,
        positionSeconds: 0,
        youtubeSubIndex: 0,
        youtubeVideoId: VIDEO_ID,
      });
      routeProPlaybackCommand({ kind: 'next', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 });
    };
    executeCommand.mockRejectedValueOnce(new ProRoomApiError('INVALID_PLAYBACK_TARGET', 400));
    selectThenNext();
    await vi.waitFor(() => expect(isProPlaybackTrackSelectionPending()).toBe(false));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(executeCommand).toHaveBeenCalledOnce();

    executeCommand.mockResolvedValueOnce({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'preparing',
      transition: prepareEvent(TRANSITION_READY, 1),
      playback: playback(1),
      serverTimeMs: 10_000,
    });
    selectThenNext();
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2));
    expect(executeCommand.mock.calls[1]?.[0].command).toEqual({
      type: 'next',
      baseRevision: 1,
      pendingTransitionId: TRANSITION_READY,
    });
  });

  it.each([
    ['takes', ['select', 'next']],
    ['refuses', ['select', 'select']],
  ])(
    'lets a live answer in between leave a Next alone when the server %s the chosen track',
    async (outcome, sent) => {
      acceptProRoomRealtimeFrameForTests(
        serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
      );
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      const live = prepareEvent(TRANSITION_READY, 1);
      acceptProRoomRealtimeFrameForTests(serverFrame(live as unknown as Record<string, unknown>));
      executeCommand.mockClear();
      let settle!: () => void;
      executeCommand.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            settle = () =>
              outcome === 'refuses'
                ? reject(new ProRoomApiError('INVALID_PLAYBACK_TARGET', 400))
                : resolve({
                    schemaVersion: 1,
                    roomCode: ROOM_CODE,
                    status: 'preparing',
                    transition: {
                      ...prepareEvent(TRANSITION_FAILED, 1),
                      target: playback(2, {
                        queueItemId: ADDED_QUEUE_ITEM_ID,
                        youtubeVideoId: ADDED_VIDEO_ID,
                      }),
                    },
                    playback: playback(1),
                    serverTimeMs: 10_000,
                  });
          }),
      );
      const select = {
        kind: 'select' as const,
        queueItemId: ADDED_QUEUE_ITEM_ID,
        positionSeconds: 0,
        youtubeSubIndex: 0,
        youtubeVideoId: ADDED_VIDEO_ID,
      };
      routeProPlaybackCommand(select);
      // This device answers the start of the live that the choice replaces.
      routeProPlaybackCommand({
        ...select,
        queueItemId: QUEUE_ITEM_ID,
        youtubeVideoId: VIDEO_ID,
        positionSeconds: 5_000,
        basePlaybackRevision: 1,
      });
      routeProPlaybackCommand({ kind: 'next', queueItemId: QUEUE_ITEM_ID, positionSeconds: 0 });
      await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());
      settle();
      await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(
        executeCommand.mock.calls.map(
          (call: [{ command: { type: string } }]) => call[0].command.type,
        ),
      ).toEqual(sent);
    },
  );

  it('does not mistake another participant revision for a provisional local command', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    prepareMedia.mockClear();
    commitMedia.mockClear();
    let rejectCommand!: (error: unknown) => void;
    executeCommand.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectCommand = reject;
        }),
    );
    const settled: Array<{ token: number; status: string }> = [];
    const off = bus.on('pro-playback:ui-control-settled', (event) => settled.push(event));
    try {
      routeProPlaybackCommand(
        { kind: 'seek', queueItemId: QUEUE_ITEM_ID, positionSeconds: 42 },
        { wasPlaying: true },
      );
      await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());

      acceptProRoomRealtimeFrameForTests(
        serverFrame(commitEvent(null, 2) as unknown as Record<string, unknown>),
      );
      await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
      expect(settled.some((event) => event.status === 'applied')).toBe(false);

      rejectCommand(new ProRoomApiError('PLAYBACK_REVISION_CONFLICT', 409));
      await vi.waitFor(() =>
        expect(settled).toEqual([expect.objectContaining({ status: 'superseded' })]),
      );
    } finally {
      off();
    }
  });

  it('never rebases a delayed native sub-video boundary onto a newer revision', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    executeCommand.mockClear();

    let resolveBlockingCommand!: (
      value: Awaited<ReturnType<ProRoomApiClient['executePlaybackCommand']>>,
    ) => void;
    executeCommand.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveBlockingCommand = resolve;
        }),
    );
    routeProPlaybackCommand({
      kind: 'pause',
      queueItemId: QUEUE_ITEM_ID,
      positionSeconds: 10,
    });
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());

    routeProPlaybackCommand({
      kind: 'advance-sub-video',
      queueItemId: QUEUE_ITEM_ID,
      positionSeconds: 179.5,
    });
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 2) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledTimes(2));

    resolveBlockingCommand({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'unchanged',
      transition: null,
      playback: playback(1),
      serverTimeMs: 10_200,
    });
    // Drain the command tail through a full task turn before asserting no HTTP submission.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(executeCommand.mock.calls[0]?.[0].command).toEqual({
      type: 'pause',
      baseRevision: 1,
    });
  });

  it('never rebases a delayed ENDED observation onto a newer accepted revision', async () => {
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 1) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledOnce());
    executeCommand.mockClear();

    let resolveBlockingCommand!: (
      value: Awaited<ReturnType<ProRoomApiClient['executePlaybackCommand']>>,
    ) => void;
    executeCommand.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveBlockingCommand = resolve;
        }),
    );
    routeProPlaybackCommand({
      kind: 'pause',
      queueItemId: QUEUE_ITEM_ID,
      positionSeconds: 10,
    });
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledOnce());

    // The media event is stamped as revision 1 now, even though its queued
    // HTTP submission cannot run until the preceding command settles.
    routeProPlaybackCommand({
      kind: 'ended',
      queueItemId: QUEUE_ITEM_ID,
      positionSeconds: 120,
      observedPositionSeconds: 120,
      durationSeconds: 120,
      mediaKind: 'youtube',
      youtubeVideoId: VIDEO_ID,
      youtubeSubIndex: 0,
    });
    acceptProRoomRealtimeFrameForTests(
      serverFrame(commitEvent(null, 2) as unknown as Record<string, unknown>),
    );
    await vi.waitFor(() => expect(commitMedia).toHaveBeenCalledTimes(2));

    resolveBlockingCommand({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'unchanged',
      transition: null,
      playback: playback(1),
      serverTimeMs: 10_200,
    });
    // Drain the command tail through a full task turn before asserting no HTTP submission.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    // A buggy queue would submit ENDED with baseRevision 2 here. The exact
    // observation fence drops it before HTTP instead.
    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(executeCommand.mock.calls[0]?.[0].command).toEqual({
      type: 'pause',
      baseRevision: 1,
    });
  });

  it.each([false, true])(
    'does not roll the administrator directory back behind a newer heartbeat (superseded=%s)',
    async (superseded) => {
      const granted = snapshot();
      granted.revision = 2;
      granted.presence.revision = 2;
      const targetAdministrator = {
        memberId: 'member_target_0001',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Offline administrator',
        role: 'controller' as const,
        onlineDeviceCount: 0,
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': false,
          'chat.notice': false,
        },
        inheritedPermissions: [],
      };
      granted.administrators.push(targetAdministrator);
      const latest = {
        ...granted,
        revision: 3,
        presence: { ...granted.presence, revision: 3 },
        administrators: granted.administrators.map((row) =>
          row.memberId === targetAdministrator.memberId
            ? { ...row, permissions: { ...row.permissions, 'media.add': false } }
            : row,
        ),
      };
      let finishBody!: () => void;
      const client = new ProRoomApiClient({
        fetch: async (input, init) => {
          const path = new URL(String(input)).pathname;
          if (path.endsWith('/sessions')) {
            return Response.json({
              snapshot: snapshot(),
              session: { expiresAtMs: Date.now() + 60_000 },
            });
          }
          expect(path).toContain('/administrators/member_target_0001');
          expect(init?.method).toBe('PUT');
          const encoded = JSON.stringify(proAdministratorDirectory(granted.administrators));
          return new Response(
            new ReadableStream<Uint8Array>({
              start(body) {
                body.enqueue(new TextEncoder().encode(encoded.slice(0, -1)));
                finishBody = () => {
                  body.enqueue(new TextEncoder().encode(encoded.slice(-1)));
                  body.close();
                };
              },
            }),
            { headers: { 'content-type': 'application/json' } },
          );
        },
      });
      // Real API parsing and its native body stream remain in this operation;
      // the runtime singleton is routed to this independently authenticated client.
      await nativeCreateSessionForQa20.call(client, { code: ROOM_CODE, pin: '12345678' });
      const nativeUpdate = ProRoomApiClient.prototype.updateAdministrator;
      restoreSpies.push(
        vi
          .spyOn(ProRoomApiClient.prototype, 'updateAdministrator')
          .mockImplementation((code, memberId, permissions, signal) =>
            nativeUpdate.call(client, code, memberId, permissions, signal),
          ),
      );
      const update = updateActiveProRoomAdministrator(
        targetAdministrator.memberId,
        targetAdministrator.permissions,
      );
      await vi.waitFor(() => expect(finishBody).toBeDefined());
      const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
      heartbeat.mockResolvedValue(proHeartbeat(superseded ? latest : granted));
      if (superseded) {
        acceptProRoomRealtimeFrameForTests(
          serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 3 }),
        );
        await vi.waitFor(() =>
          expect(
            getActiveProRoomAdministrators().find(
              (row) => row.memberId === targetAdministrator.memberId,
            )?.permissions['media.add'],
          ).toBe(false),
        );
      }
      const published: boolean[] = [];
      const off = bus.on('pro-room:administrators-updated', (rows) => {
        const row = rows.find((candidate) => candidate.memberId === targetAdministrator.memberId);
        if (row) published.push(row.permissions['media.add']);
      });
      try {
        finishBody();
        await update;
        await vi.waitFor(() =>
          expect(
            getActiveProRoomAdministrators().find(
              (row) => row.memberId === targetAdministrator.memberId,
            )?.permissions['media.add'],
          ).toBe(!superseded),
        );
        if (superseded) expect(published).not.toContain(true);
        else expect(published).toContain(true);
      } finally {
        off();
      }
    },
  );
  it.each([
    ['kickMember', false],
    ['kickMember', true],
    ['kickPresence', false],
    ['kickPresence', true],
  ] as const)(
    'accepts a successful %s response without losing newer membership (superseded=%s)',
    async (method, superseded) => {
      const withTarget = snapshot();
      withTarget.revision = 2;
      withTarget.presence.revision = 2;
      withTarget.presence.participants.push({
        participantId: 'participant_target_0001',
        memberId: 'member_target_0001',
        memberDisplayNumber: 1,
        isAuthenticated: false,
        displayName: 'Target',
        devicePlatform: 'other',
        role: 'member',
        capabilities: [],
        joinedAtMs: 2,
      });
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(withTarget));
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
      );
      await vi.waitFor(() =>
        expect(getState('network.peerLabels').participant_target_0001).toBe('Target'),
      );
      const kicked = snapshot();
      kicked.revision = 3;
      kicked.presence.revision = 3;
      const latest = structuredClone(kicked);
      latest.revision = 4;
      latest.presence.revision = 4;
      latest.presence.participants.push({
        participantId: 'participant_new_0001',
        memberId: 'member_new_00001',
        memberDisplayNumber: 2,
        isAuthenticated: false,
        displayName: 'New participant',
        devicePlatform: 'other',
        role: 'member',
        capabilities: [...capabilitiesForProRoomRole('member')],
        joinedAtMs: 3,
      });
      let finishBody!: () => void;
      const client = new ProRoomApiClient({
        fetch: async (input, init) => {
          const path = new URL(String(input)).pathname;
          if (path.endsWith('/sessions')) {
            return Response.json({
              snapshot: snapshot(),
              session: { expiresAtMs: Date.now() + 60_000 },
            });
          }
          expect(path).toContain(
            method === 'kickMember' ? '/presence/kick' : '/presence/kick-device',
          );
          expect(init?.method).toBe('POST');
          const encoded = JSON.stringify({ snapshot: kicked });
          return new Response(
            new ReadableStream<Uint8Array>({
              start(body) {
                body.enqueue(new TextEncoder().encode(encoded.slice(0, -1)));
                finishBody = () => {
                  body.enqueue(new TextEncoder().encode(encoded.slice(-1)));
                  body.close();
                };
              },
            }),
            { headers: { 'content-type': 'application/json' } },
          );
        },
      });
      await nativeCreateSessionForQa20.call(client, { code: ROOM_CODE, pin: '12345678' });
      const nativeKick = ProRoomApiClient.prototype[method];
      restoreSpies.push(
        vi
          .spyOn(ProRoomApiClient.prototype, method)
          .mockImplementation((code, target, signal) =>
            nativeKick.call(client, code, target, signal),
          ),
      );
      const operation = (
        method === 'kickMember'
          ? kickActiveProRoomMember('member_target_0001')
          : kickActiveProRoomPresence('participant_target_0001')
      ).then(
        () => ({ outcome: 'success' }),
        (error: unknown) => ({ outcome: 'failed', error }),
      );
      await vi.waitFor(() => expect(finishBody).toBeDefined());
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
        proHeartbeat(superseded ? latest : kicked),
      );
      if (superseded) {
        acceptProRoomRealtimeFrameForTests(
          serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 4 }),
        );
        await vi.waitFor(() =>
          expect(getState('network.peerLabels').participant_new_0001).toBe('New participant'),
        );
      }
      finishBody();
      expect(await operation).toEqual({ outcome: 'success' });
      expect(getState('network.peerLabels').participant_target_0001).toBeUndefined();
      expect(getState('network.peerLabels').participant_new_0001).toBe(
        superseded ? 'New participant' : undefined,
      );
    },
  );
  it('does not publish an unversioned revoke reply after a newer regrant heartbeat', async () => {
    const beforeRevoke = snapshot();
    beforeRevoke.revision = 2;
    beforeRevoke.presence.revision = 2;
    const target = {
      memberId: 'member_target_0001',
      memberDisplayNumber: 1,
      isAuthenticated: true,
      displayName: 'Offline administrator',
      role: 'controller' as const,
      onlineDeviceCount: 0,
      permissions: {
        'media.add': true,
        'playback.control': true,
        'members.kick': false,
        'chat.notice': false,
      },
      inheritedPermissions: [],
    };
    beforeRevoke.administrators.push(target);
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(beforeRevoke));
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
    );
    await vi.waitFor(() => expect(getActiveProRoomAdministrators()).toHaveLength(2));
    let finishBody!: () => void;
    const client = new ProRoomApiClient({
      fetch: async (input, init) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith('/sessions'))
          return Response.json({
            snapshot: beforeRevoke,
            session: { expiresAtMs: Date.now() + 60_000 },
          });
        expect(path).toContain('/administrators/member_target_0001');
        expect(init?.method).toBe('DELETE');
        const encoded = JSON.stringify(proAdministratorDirectory(snapshot().administrators));
        return new Response(
          new ReadableStream<Uint8Array>({
            start(body) {
              body.enqueue(new TextEncoder().encode(encoded.slice(0, -1)));
              finishBody = () => {
                body.enqueue(new TextEncoder().encode(encoded.slice(-1)));
                body.close();
              };
            },
          }),
          { headers: { 'content-type': 'application/json' } },
        );
      },
    });
    await nativeCreateSessionForQa20.call(client, { code: ROOM_CODE, pin: '12345678' });
    const nativeRevoke = ProRoomApiClient.prototype.revokeAdministrator;
    restoreSpies.push(
      vi
        .spyOn(ProRoomApiClient.prototype, 'revokeAdministrator')
        .mockImplementation((code, memberId, signal) =>
          nativeRevoke.call(client, code, memberId, signal),
        ),
    );
    const revoke = revokeActiveProRoomAdministrator(target.memberId);
    await vi.waitFor(() => expect(finishBody).toBeDefined());
    const regranted = structuredClone(beforeRevoke);
    regranted.revision = 4;
    regranted.presence.revision = 4;
    regranted.administrators[1]!.permissions['media.add'] = false;
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(regranted));
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 4 }),
    );
    await vi.waitFor(() =>
      expect(getActiveProRoomAdministrators()[1]?.permissions['media.add']).toBe(false),
    );
    const publishedCounts: number[] = [];
    const off = bus.on('pro-room:administrators-updated', (rows) =>
      publishedCounts.push(rows.length),
    );
    try {
      finishBody();
      await revoke;
      await vi.waitFor(() => expect(getActiveProRoomAdministrators()).toHaveLength(2));
      expect(publishedCounts).not.toContain(1);
    } finally {
      off();
    }
  });

  it('does not bounce a fast grant through an older pending heartbeat before its canonical follow-up', async () => {
    const oldSnapshot = snapshot();
    oldSnapshot.revision = 2;
    oldSnapshot.presence.revision = 2;
    const granted = structuredClone(oldSnapshot);
    granted.revision = 3;
    granted.presence.revision = 3;
    const target = {
      memberId: 'member_target_0001',
      memberDisplayNumber: 1,
      isAuthenticated: true,
      displayName: 'Offline administrator',
      role: 'controller' as const,
      onlineDeviceCount: 0,
      permissions: {
        'media.add': true,
        'playback.control': true,
        'members.kick': false,
        'chat.notice': false,
      },
      inheritedPermissions: [],
    };
    granted.administrators.push(target);
    let finishOldHeartbeat!: () => void;
    let heartbeatRequests = 0;
    const client = new ProRoomApiClient({
      fetch: async (input, init) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith('/sessions'))
          return Response.json({
            snapshot: snapshot(),
            session: { expiresAtMs: Date.now() + 60_000 },
          });
        if (path.endsWith('/presence/heartbeat')) {
          heartbeatRequests++;
          if (heartbeatRequests > 1) {
            return Response.json({ snapshot: granted, systemAudio: idleProSystemAudio() });
          }
          const encoded = JSON.stringify({
            snapshot: oldSnapshot,
            systemAudio: idleProSystemAudio(),
          });
          return new Response(
            new ReadableStream<Uint8Array>({
              start(body) {
                body.enqueue(new TextEncoder().encode(encoded.slice(0, -1)));
                finishOldHeartbeat = () => {
                  body.enqueue(new TextEncoder().encode(encoded.slice(-1)));
                  body.close();
                };
              },
            }),
            { headers: { 'content-type': 'application/json' } },
          );
        }
        expect(path).toContain('/administrators/member_target_0001');
        expect(init?.method).toBe('PUT');
        return Response.json(proAdministratorDirectory(granted.administrators));
      },
    });
    await nativeCreateSessionForQa20.call(client, { code: ROOM_CODE, pin: '12345678' });
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockImplementation((code, signal, known) =>
      nativeHeartbeatForQa20.call(client, code, signal, known),
    );
    const nativeUpdate = ProRoomApiClient.prototype.updateAdministrator;
    restoreSpies.push(
      vi
        .spyOn(ProRoomApiClient.prototype, 'updateAdministrator')
        .mockImplementation((code, memberId, permissions, signal) =>
          nativeUpdate.call(client, code, memberId, permissions, signal),
        ),
    );
    acceptProRoomRealtimeFrameForTests(
      serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
    );
    await vi.waitFor(() => expect(finishOldHeartbeat).toBeDefined());
    const publishedCounts: number[] = [];
    const off = bus.on('pro-room:administrators-updated', (rows) =>
      publishedCounts.push(rows.length),
    );
    try {
      // An accepted write resolves even while the canonical-read response is
      // still pending. It does not need to lend that unversioned reply to UI.
      await updateActiveProRoomAdministrator(target.memberId, target.permissions);
      expect(heartbeatRequests).toBe(1);
      finishOldHeartbeat();
      await vi.waitFor(() => expect(heartbeatRequests).toBe(2));
      await vi.waitFor(() => expect(getActiveProRoomAdministrators()).toHaveLength(2));
      expect(publishedCounts).toEqual([2]);
    } finally {
      off();
    }
  });
  it('keeps a committed administrator grant successful when its follow-up heartbeat fails', async () => {
    const permissions = {
      'media.add': true,
      'playback.control': true,
      'members.kick': false,
      'chat.notice': false,
    };
    const granted = snapshot().administrators.concat({
      memberId: 'member_target_0001',
      memberDisplayNumber: 1,
      isAuthenticated: true,
      displayName: 'Offline administrator',
      role: 'controller',
      onlineDeviceCount: 0,
      permissions,
      inheritedPermissions: [],
    });
    const client = new ProRoomApiClient({
      fetch: async (input) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith('/sessions'))
          return Response.json({
            snapshot: snapshot(),
            session: { expiresAtMs: Date.now() + 60_000 },
          });
        expect(path).toContain('/administrators/member_target_0001');
        return Response.json(proAdministratorDirectory(granted));
      },
    });
    await nativeCreateSessionForQa20.call(client, { code: ROOM_CODE, pin: '12345678' });
    const nativeUpdate = ProRoomApiClient.prototype.updateAdministrator;
    restoreSpies.push(
      vi
        .spyOn(ProRoomApiClient.prototype, 'updateAdministrator')
        .mockImplementation((code, memberId, value, signal) =>
          nativeUpdate.call(client, code, memberId, value, signal),
        ),
    );
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockClear();
    heartbeat.mockRejectedValue(new TypeError('Network unavailable after committed grant'));
    await expect(
      updateActiveProRoomAdministrator('member_target_0001', permissions),
    ).resolves.toEqual(expect.any(Array));
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    expect(getState('room.context')).toMatchObject({ kind: 'pro', roomId: ROOM_CODE });
  });

  it.each(['kickMember', 'kickPresence'] as const)(
    'still rejects an equal-revision conflicting %s response',
    async (method) => {
      const contradictory = snapshot();
      contradictory.playlist[0]!.name = 'Conflicting same revision';
      const client = new ProRoomApiClient({
        fetch: async (input) => {
          const path = new URL(String(input)).pathname;
          if (path.endsWith('/sessions'))
            return Response.json({
              snapshot: snapshot(),
              session: { expiresAtMs: Date.now() + 60_000 },
            });
          expect(path).toContain(
            method === 'kickMember' ? '/presence/kick' : '/presence/kick-device',
          );
          return Response.json({ snapshot: contradictory });
        },
      });
      await nativeCreateSessionForQa20.call(client, { code: ROOM_CODE, pin: '12345678' });
      const nativeKick = ProRoomApiClient.prototype[method];
      restoreSpies.push(
        vi
          .spyOn(ProRoomApiClient.prototype, method)
          .mockImplementation((code, target, signal) =>
            nativeKick.call(client, code, target, signal),
          ),
      );
      await expect(
        method === 'kickMember'
          ? kickActiveProRoomMember('member_target_0001')
          : kickActiveProRoomPresence('participant_target_0001'),
      ).rejects.toMatchObject({ code: 'PRO_ROOM_PLAYLIST_SNAPSHOT_CONFLICT' });
      expect(getState('playlist.items')[0]?.name).toBe('Server-authoritative track');
    },
  );

  it.each(['kickMember', 'kickPresence'] as const)(
    'does not resurrect a kicked member when an older heartbeat finishes after %s',
    async (method) => {
      const withTarget = snapshot();
      withTarget.revision = 2;
      withTarget.presence.revision = 2;
      withTarget.presence.participants.push({
        participantId: 'participant_target_0001',
        memberId: 'member_target_0001',
        memberDisplayNumber: 1,
        isAuthenticated: false,
        displayName: 'Target',
        devicePlatform: 'other',
        role: 'member',
        capabilities: [],
        joinedAtMs: 2,
      });
      const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
      heartbeat.mockResolvedValue(proHeartbeat(withTarget));
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 2 }),
      );
      await vi.waitFor(() =>
        expect(getState('network.peerLabels').participant_target_0001).toBe('Target'),
      );
      const oldHeartbeat = structuredClone(withTarget);
      oldHeartbeat.revision = 3;
      oldHeartbeat.presence.revision = 3;
      const kicked = snapshot();
      kicked.revision = 4;
      kicked.presence.revision = 4;
      let finishOldHeartbeat!: () => void;
      const client = new ProRoomApiClient({
        fetch: async (input) => {
          const path = new URL(String(input)).pathname;
          if (path.endsWith('/sessions'))
            return Response.json({
              snapshot: withTarget,
              session: { expiresAtMs: Date.now() + 60_000 },
            });
          if (path.endsWith('/presence/heartbeat')) {
            const encoded = JSON.stringify({
              snapshot: oldHeartbeat,
              systemAudio: idleProSystemAudio(),
            });
            return new Response(
              new ReadableStream<Uint8Array>({
                start(body) {
                  body.enqueue(new TextEncoder().encode(encoded.slice(0, -1)));
                  finishOldHeartbeat = () => {
                    body.enqueue(new TextEncoder().encode(encoded.slice(-1)));
                    body.close();
                  };
                },
              }),
              { headers: { 'content-type': 'application/json' } },
            );
          }
          expect(path).toContain(
            method === 'kickMember' ? '/presence/kick' : '/presence/kick-device',
          );
          return Response.json({ snapshot: kicked });
        },
      });
      await nativeCreateSessionForQa20.call(client, { code: ROOM_CODE, pin: '12345678' });
      heartbeat.mockClear();
      heartbeat.mockImplementation((code, signal, known) =>
        nativeHeartbeatForQa20.call(client, code, signal, known),
      );
      const nativeKick = ProRoomApiClient.prototype[method];
      restoreSpies.push(
        vi
          .spyOn(ProRoomApiClient.prototype, method)
          .mockImplementation((code, target, signal) =>
            nativeKick.call(client, code, target, signal),
          ),
      );
      acceptProRoomRealtimeFrameForTests(
        serverFrame({ type: 'pro-presence-snapshot', presenceRevision: 3 }),
      );
      await vi.waitFor(() => expect(finishOldHeartbeat).toBeDefined());
      await (method === 'kickMember'
        ? kickActiveProRoomMember('member_target_0001')
        : kickActiveProRoomPresence('participant_target_0001'));
      expect(getState('network.peerLabels').participant_target_0001).toBeUndefined();
      const reintroduced: boolean[] = [];
      const off = bus.on('network:device-list-update', (devices) => {
        const projected = getState('network.lastKnownDeviceList');
        expect(projected).not.toBeNull();
        expect(devices).toEqual(projected);
        reintroduced.push(
          projected?.some((device) => device.id === 'participant_target_0001') ?? false,
        );
      });
      try {
        finishOldHeartbeat();
        await heartbeat.mock.results[0]?.value;
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(getState('network.peerLabels').participant_target_0001).toBeUndefined();
        expect(reintroduced).not.toContain(true);
      } finally {
        off();
      }
    },
  );
});
