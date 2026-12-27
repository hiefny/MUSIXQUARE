/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import * as audioContext from '../../audio/context.ts';
import * as audioEngine from '../../audio/engine.ts';
import { bus } from '../../core/events.ts';
import { createDefaultRoomEffectsState } from '../../core/room-effects.ts';
import { getState, setState } from '../../core/state.ts';
import { clearManagedTimer } from '../../core/timers.ts';
import { t } from '../../i18n/index.ts';
import { configureSystemAudioCaptureActivityProbe } from '../../audio/system-audio-policy.ts';
import { getCurrentAudioBuffer } from '../../player/_state.ts';
import { claimPlaybackOwner, createSystemAudioTrackMeta } from '../../player/ownership.ts';
import * as systemAudioSfu from '../../network/pro-system-audio-sfu.ts';
import { initPlaylist } from '../../player/playlist.ts';
import { stopAllMediaAsync } from '../../player/transport.ts';
import { schedulePreload } from '../../storage/preload.ts';
import type { QueueItemId } from '../../types/index.ts';
import { ProRoomApiClient, type ProRoomSignalingAccess } from '../api.ts';
import {
  capabilitiesForProRoomRole,
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  type ProRoomR2Source,
  type ProRoomSnapshot,
} from '../contracts.ts';
import { requestProRoomLeave } from '../lifecycle-hook.ts';
import { ProRoomAssetCache } from '../media-cache.ts';
import { handleProRoomTrackRemoval, handleProRoomTrackReorder } from '../media-hooks.ts';
import { ProRoomMediaTransfer } from '../media-transfer.ts';
import * as serverClock from '../network-bridge.ts';
import { installProClockSnapshotMocks } from './__helpers__/pro-clock-fixture.ts';
import { ServerProRoomNetworkBridge } from '../network-bridge.ts';
import { joinProRoom } from '../runtime.ts';
import { refreshProSystemAudioState } from '../system-audio-service.ts';
// Frames reach the runtime with the RO-29 invalidation spread drawn at 0.
import { acceptProRoomFrameWithoutSpread as acceptProRoomRealtimeFrameForTests } from './__helpers__/pro-invalidation-spread.ts';
import { proHeartbeat } from './__helpers__/pro-heartbeat.ts';
import { proSnapshot, recountProPlaylist } from './__helpers__/pro-snapshot.ts';
// The Worker's barrier, from the copy pro-room-playback-timing.test.ts pins.
import { PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS as BARRIER_MS } from './__helpers__/pro-room-playback-timing-copy.ts';

const ROOM = '000001';
const PARTICIPANT = 'participant_00001';
const A = '53000000-0000-4000-8000-000000000001' as QueueItemId;
const B = '53000000-0000-4000-8000-000000000002' as QueueItemId;
const C = '53000000-0000-4000-8000-000000000003' as QueueItemId;
const TRANSITION = `transition_${'b'.repeat(22)}`;
const sources: ProRoomR2Source[] = [1, 2, 3].map((value) => ({
  kind: 'pro-r2',
  assetId: `asset_0000000000${value}`,
  version: 1,
  byteLength: 4,
  mime: 'audio/flac',
}));
const nativeDownload = ProRoomMediaTransfer.prototype.download;

function roomSnapshot(): ProRoomSnapshot {
  return proSnapshot({
    roomCode: ROOM,
    status: 'active',
    runtime: 'awake',
    revision: 1,
    playlistRevision: 1,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [A, B, C].map((queueItemId, index) => ({
      queueItemId,
      name: `${index}.flac`,
      source: sources[index]!,
    })),
    currentQueueItemId: A,
    playback: {
      coordinatorEpoch: 1,
      revision: 1,
      state: 'playing',
      queueItemId: A,
      positionSeconds: 0,
      youtubeVideoId: null,
      youtubeSubIndex: null,
      updatedAtMs: 10_000,
    },
    presence: {
      coordinatorEpoch: 1,
      revision: 1,
      participants: [
        {
          participantId: PARTICIPANT,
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
      usedBytes: 12,
      reservedBytes: 0,
    },
    viewer: {
      memberId: 'member_0000000001',
      memberDisplayNumber: 0,
      isAuthenticated: true,
      participantId: PARTICIPANT,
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

function deliver(event: Record<string, unknown> & { type: string }): void {
  acceptProRoomRealtimeFrameForTests({
    type: 'pro-server-event',
    version: 1,
    roomCode: ROOM,
    coordinatorEpoch: 1,
    event,
  });
}

describe('PRO queue projection during persistent media preparation', { concurrent: false }, () => {
  let canonical: ProRoomSnapshot;
  let signal: AbortSignal;
  let body: ReadableStreamDefaultController<Uint8Array>;
  let cancelBody: ReturnType<typeof vi.fn<(reason?: unknown) => void>>;
  let fetchMedia: ReturnType<typeof vi.fn<typeof fetch>>;
  let reportReady: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    installProClockSnapshotMocks(serverClock);
    canonical = roomSnapshot();
    cancelBody = vi.fn<(reason?: unknown) => void>();
    const cache = new ProRoomAssetCache(32);
    cache.put(
      sources[0]!,
      new File([new Uint8Array([1, 2, 3, 4])], '0.flac', { type: 'audio/flac' }),
    );
    fetchMedia = vi.fn<typeof fetch>(async (_url, init) => {
      const originalBRequest = fetchMedia.mock.calls.length === 1;
      if (originalBRequest) signal = init!.signal as AbortSignal;
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            if (originalBRequest) body = controller;
            controller.enqueue(new Uint8Array([1, 2]));
          },
          cancel: cancelBody,
        }),
        { status: 200, headers: { 'content-length': '4' } },
      );
    });
    const transfer = new ProRoomMediaTransfer({
      cache,
      fetch: fetchMedia,
      api: {
        endpoint: 'http://worker.localhost:8789/api/pro-room',
        getMediaDownload: vi.fn(async (_code, assetId) => ({
          asset: sources.find((source) => source.assetId === assetId)!,
          url: 'http://worker.localhost:8789/local-download',
          expiresAtMs: Date.now() + 60_000,
        })),
        createMediaReservation: vi.fn(),
        completeMedia: vi.fn(),
        deleteMedia: vi.fn(),
      },
    });
    vi.spyOn(ProRoomMediaTransfer.prototype, 'cache', 'get').mockReturnValue(cache);
    vi.spyOn(ProRoomMediaTransfer.prototype, 'download').mockImplementation((input) =>
      nativeDownload.call(transfer, input),
    );
    vi.spyOn(ProRoomMediaTransfer.prototype, 'deleteAsset').mockResolvedValue({
      assetId: sources[2]!.assetId,
      quota: canonical.quota,
    });
    vi.spyOn(ProRoomApiClient.prototype, 'createSession').mockImplementation(async () => canonical);
    vi.spyOn(ProRoomApiClient.prototype, 'heartbeat').mockImplementation(async () =>
      proHeartbeat(canonical),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'updateCompactSnapshot').mockImplementation(
      async (input) => {
        expect(input.currentQueueItemId).toBe(canonical.currentQueueItemId);
        canonical = recountProPlaylist({
          ...canonical,
          revision: canonical.revision + 1,
          playlistRevision: canonical.playlistRevision + 1,
          playlist: input.playlistOrder!.map((queueItemId) =>
            canonical.playlist.find((item) => item.queueItemId === queueItemId)!,
          ),
        });
        return canonical;
      },
    );
    vi.spyOn(ProRoomApiClient.prototype, 'createSignalingTicket').mockResolvedValue({
      ticket: `v1.${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
      expiresAtMs: Date.now() + 60_000,
      role: 'member',
      coordinatorEpoch: 1,
      presenceIncarnationId: 'presence_0000000001',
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
    vi.spyOn(ProRoomApiClient.prototype, 'getQueueMode').mockResolvedValue({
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
    reportReady = vi
      .spyOn(ProRoomApiClient.prototype, 'reportPlaybackTransitionReady')
      .mockResolvedValue('waiting');
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'connect').mockResolvedValue(undefined);
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'disconnect').mockImplementation(() => {});
    vi.spyOn(serverClock, 'isProRoomServerClockCalibrated').mockReturnValue(true);
    vi.spyOn(serverClock, 'getProRoomServerNow').mockReturnValue(10_000);
    vi.spyOn(serverClock.proRoomServerBridge, 'waitForFreshClockCalibration').mockResolvedValue(
      true,
    );
    vi.spyOn(audioEngine, 'initAudio').mockResolvedValue(undefined);
    vi.spyOn(audioContext, 'ensureRunning').mockResolvedValue(undefined);
    vi.spyOn(audioContext, 'getCurrentTime').mockReturnValue(10);
    vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
      state: 'running',
      sampleRate: 48_000,
      currentTime: 10,
      decodeAudioData: vi.fn().mockResolvedValue({ duration: 120 } as AudioBuffer),
      createBufferSource: () => ({
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
        buffer: null,
      }),
    } as unknown as AudioContext);
    initPlaylist();
  });

  it('joins a start that began while the room was still being entered', async () => {
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'connect').mockImplementation(async () => {
      deliver({
        type: 'pro-playback-prepare',
        transitionId: TRANSITION,
        serverTimeMs: 10_000,
        deadlineAtMs: 10_000 + BARRIER_MS,
        basePlaybackRevision: 1,
        target: { ...canonical.playback, revision: 2, queueItemId: B },
      });
    });
    const playing = vi.fn();
    const off = bus.on('state:playback.activity', playing);
    try {
      await joinProRoom({ code: ROOM, pin: '12345678' });
      await vi.waitFor(() => expect(getState('playlist.currentQueueItemId')).toBe(B));
      await vi.waitFor(() => expect(fetchMedia).toHaveBeenCalledOnce());
      body.enqueue(new Uint8Array([3, 4]));
      body.close();
      await vi.waitFor(() =>
        expect(reportReady).toHaveBeenCalledWith(
          expect.objectContaining({ transitionId: TRANSITION, status: 'ready' }),
        ),
      );
      // The outgoing track was not started in between.
      expect(playing).not.toHaveBeenCalledWith('playing', expect.anything());
      expect(getState('files.current')?.queueItemId).not.toBe(A);
    } finally {
      off();
    }
  });

  async function startPreparingB(idle = false): Promise<void> {
    if (idle) {
      canonical = {
        ...canonical,
        currentQueueItemId: null,
        playback: { ...canonical.playback, state: 'idle', queueItemId: null },
      };
    }
    await joinProRoom({ code: ROOM, pin: '12345678' });
    if (!idle) {
      await vi.waitFor(() => expect(getState('playback.activity')).toBe('playing'));
      expect(getState('files.current')?.queueItemId).toBe(A);
    }
    clearManagedTimer('preloadScheduleTimer');
    if (!idle) {
      schedulePreload(0);
      await vi.waitFor(() => expect(fetchMedia).toHaveBeenCalledOnce());
      expect(getState('preload.activeTarget')?.queueItemId).toBe(B);
    }
    deliver({
      type: 'pro-playback-prepare',
      transitionId: TRANSITION,
      serverTimeMs: 10_000,
      deadlineAtMs: 10_000 + BARRIER_MS,
      basePlaybackRevision: 1,
      target: { ...canonical.playback, state: 'playing', revision: 2, queueItemId: B },
    });
    await vi.waitFor(() => expect(getState('playlist.currentQueueItemId')).toBe(B));
    await vi.waitFor(() => expect(fetchMedia).toHaveBeenCalledOnce());
    expect(signal.aborted).toBe(false);
    expect(canonical.currentQueueItemId).toBe(idle ? null : A);
  }

  async function finishPreparingB(): Promise<void> {
    expect(reportReady).not.toHaveBeenCalled();
    body.enqueue(new Uint8Array([3, 4]));
    body.close();
    await vi.waitFor(() =>
      expect(reportReady).toHaveBeenCalledWith(
        expect.objectContaining({ transitionId: TRANSITION, status: 'ready' }),
      ),
    );
    expect(fetchMedia).toHaveBeenCalledOnce();
    expect(getState('files.current')?.queueItemId).toBe(B);
    expect(getState('playback.activity')).toBe('paused');
  }

  afterEach(async () => {
    clearManagedTimer('preloadScheduleTimer');
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await vi.waitFor(() =>
      expect(ProRoomApiClient.prototype.closeSessionFenced).toHaveBeenCalled(),
    );
    vi.restoreAllMocks();
  });

  it('keeps B preparation alive when an unrelated C deletion still projects canonical A', async () => {
    await startPreparingB();
    expect(handleProRoomTrackRemoval([C])).toBe(true);
    await vi.waitFor(() =>
      expect(getState('playlist.items').some((item) => item.queueItemId === C)).toBe(false),
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(canonical.currentQueueItemId).toBe(A);
    expect(canonical.playlist.some((item) => item.queueItemId === B)).toBe(true);
    expect.soft(signal.aborted).toBe(false);
    expect.soft(cancelBody).not.toHaveBeenCalled();
    expect.soft(getState('playlist.currentQueueItemId')).toBe(B);
    await finishPreparingB();

    const decode = vi.mocked(audioContext.getAudioContext()!.decodeAudioData);
    const preparedDecodeCount = decode.mock.calls.length;
    // A real transition commit updates its timestamp to the scheduled instant.
    // Heartbeat recovery must still reuse this exact prepared B occurrence.
    canonical = {
      ...canonical,
      revision: canonical.revision + 1,
      currentQueueItemId: B,
      playback: {
        ...canonical.playback,
        revision: 2,
        queueItemId: B,
        updatedAtMs: 10_100,
      },
    };
    deliver({ type: 'pro-room-invalidated' });
    await vi.waitFor(() => expect(getState('playback.activity')).toBe('playing'));
    expect(getState('files.current')?.queueItemId).toBe(B);
    expect(fetchMedia).toHaveBeenCalledOnce();
    expect(decode).toHaveBeenCalledTimes(preparedDecodeCount);
  });

  it('keeps B preparation alive when a reorder projects an idle canonical selection', async () => {
    await startPreparingB(true);
    expect(handleProRoomTrackReorder(C, A, getState('playlist.revision'))).toBe(true);
    await vi.waitFor(() =>
      expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([C, A, B]),
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(canonical.currentQueueItemId).toBeNull();
    expect.soft(signal.aborted).toBe(false);
    expect.soft(cancelBody).not.toHaveBeenCalled();
    expect.soft(getState('playlist.currentQueueItemId')).toBe(B);
    await finishPreparingB();
  });

  describe.each([
    { label: 'this device shares', sharing: true },
    { label: 'this device receives a share', sharing: false },
  ])('while $label', ({ sharing }) => {
    let endShare: ReturnType<typeof vi.fn<() => void>>;

    async function joinAndShare(): Promise<void> {
      await joinProRoom({ code: ROOM, pin: '12345678' });
      await vi.waitFor(() => expect(getState('playback.activity')).toBe('playing'));
      clearManagedTimer('preloadScheduleTimer');
      if (sharing) {
        await stopAllMediaAsync({ silent: true });
        claimPlaybackOwner('system-audio', {
          currentTrackMeta: createSystemAudioTrackMeta('sharing'),
        });
      } else {
        vi.spyOn(systemAudioSfu, 'subscribeProSystemAudioSfu').mockResolvedValue(undefined);
        vi.spyOn(systemAudioSfu, 'stopProSystemAudioSfuSubscriber').mockImplementation(() => {});
        vi.mocked(ProRoomApiClient.prototype.getSystemAudioState).mockResolvedValue({
          generation: 1,
          status: 'live',
          ownerParticipantId: 'participant_00002',
          claimExpiresAt: null,
          liveExpiresAt: Date.now() + 60_000,
          publication: {
            publicationId: 'publication_00001',
            sessionId: 'session_000000001',
            track: { trackName: 'audio-stereo', mid: '0' },
          },
        });
        await refreshProSystemAudioState();
        await vi.waitFor(() => expect(getState('playback.mode')).toBe('system-audio'));
      }
      endShare = vi.fn<() => void>();
      onTestFinished(bus.on('system-audio:force-stop', endShare));
      onTestFinished(configureSystemAudioCaptureActivityProbe(() => sharing));
      // The server pauses the replaced file when the share goes live.
      canonical = {
        ...canonical,
        revision: 2,
        playback: { ...canonical.playback, state: 'paused', positionSeconds: 4 },
      };
    }

    function commit(playback: Partial<ProRoomSnapshot['playback']>): void {
      canonical = {
        ...canonical,
        revision: canonical.revision + 1,
        currentQueueItemId: playback.queueItemId === null ? null : A,
        playback: { ...canonical.playback, revision: 2, ...playback },
      };
      deliver({
        type: 'pro-playback-commit',
        transitionId: null,
        serverTimeMs: 10_000,
        executeAtMs: 10_000,
        playback: canonical.playback,
      });
    }

    function expectShareKept(): void {
      expect(endShare).not.toHaveBeenCalled();
      expect(getState('playback.mode')).toBe('system-audio');
      expect(getState('playback.activity')).toBe(sharing ? 'playing' : 'pending');
      expect(getState('player.currentTrackMeta')?.systemAudioMode).toBe(
        sharing ? 'sharing' : 'receiving',
      );
    }

    it.each(['commit', 'snapshot'] as const)(
      'keeps the share and forgets the old track when the %s of a playlist switch comes first',
      async (first) => {
        await joinAndShare();
        const switched = { state: 'idle' as const, queueItemId: null, positionSeconds: 0 };
        canonical = recountProPlaylist({
          ...canonical,
          playlistRevision: 2,
          playlist: [canonical.playlist[2]!],
        });
        if (first === 'commit') {
          commit(switched);
          await vi.waitFor(() => expect(getState('playlist.currentQueueItemId')).toBeNull());
          expectShareKept();
          deliver({ type: 'pro-room-invalidated' });
        } else {
          canonical = {
            ...canonical,
            revision: 3,
            currentQueueItemId: null,
            playback: { ...canonical.playback, ...switched, revision: 2 },
          };
          deliver({ type: 'pro-room-invalidated' });
          await vi.waitFor(() => expect(getState('playlist.items')).toHaveLength(1));
          expectShareKept();
          commit(switched);
        }
        await vi.waitFor(() =>
          expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([C]),
        );
        await new Promise<void>((resolve) => setTimeout(resolve, 0));

        expectShareKept();
        expect(getState('playlist.currentQueueItemId')).toBeNull();
        expect(getState('files.current')).toBeNull();
        expect(getCurrentAudioBuffer()).toBeNull();
      },
    );

    it('leaves the share alone when a paused checkpoint is committed', async () => {
      await joinAndShare();
      commit({ state: 'paused', positionSeconds: 30 });
      await new Promise<void>((resolve) => setTimeout(resolve, 20));

      expectShareKept();
      expect(getState('playlist.currentQueueItemId')).toBe(A);
    });
  });

  describe('a dropped reorder before the server answers', () => {
    async function joinIdleRoom(): Promise<void> {
      canonical = {
        ...canonical,
        currentQueueItemId: null,
        playback: { ...canonical.playback, state: 'idle', queueItemId: null },
      };
      await joinProRoom({ code: ROOM, pin: '12345678' });
      await vi.waitFor(() =>
        expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([A, B, C]),
      );
    }

    it('shows the dropped order at once and keeps it through the accepted snapshot', async () => {
      await joinIdleRoom();
      const update = vi.mocked(ProRoomApiClient.prototype.updateCompactSnapshot);
      const serverAnswer = update.getMockImplementation()!;
      let answer!: () => void;
      update.mockImplementationOnce(
        (input, ...rest) =>
          new Promise((resolve, reject) => {
            answer = () => {
              void serverAnswer(input, ...rest).then(resolve, reject);
            };
          }),
      );

      expect(handleProRoomTrackReorder(C, A, getState('playlist.revision'))).toBe(true);
      // No redraw of the old order while the request is in flight.
      expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([C, A, B]);
      await vi.waitFor(() => expect(update).toHaveBeenCalled());
      expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([C, A, B]);

      answer();
      await vi.waitFor(() => expect(canonical.playlist[0]?.queueItemId).toBe(C));
      await vi.waitFor(() => expect(getState('playlist.revision')).toBe(canonical.revision));
      expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([C, A, B]);
    });

    it("restores the server's order and says so when the reorder is rejected", async () => {
      await joinIdleRoom();
      const toasts: string[] = [];
      const stopListening = bus.on('ui:show-toast', (message) => {
        toasts.push(String(message));
      });
      vi.mocked(ProRoomApiClient.prototype.updateCompactSnapshot).mockRejectedValueOnce(
        new Error('network down'),
      );
      try {
        expect(handleProRoomTrackReorder(C, A, getState('playlist.revision'))).toBe(true);
        expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([C, A, B]);

        await vi.waitFor(() => expect(toasts).toContain(t('playlist.reorder_failed')));
        expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([A, B, C]);
        expect(canonical.playlist.map((item) => item.queueItemId)).toEqual([A, B, C]);
      } finally {
        stopListening();
      }
    });

    it('keeps the newest of two quick drops over the first accepted snapshot', async () => {
      await joinIdleRoom();
      const order = () => getState('playlist.items').map((item) => item.queueItemId);
      const update = vi.mocked(ProRoomApiClient.prototype.updateCompactSnapshot);
      const serverAnswer = update.getMockImplementation()!;
      const answers: Array<() => void> = [];
      update.mockImplementation(
        (input, ...rest) =>
          new Promise((resolve, reject) => {
            answers.push(() => {
              void serverAnswer(input, ...rest).then(resolve, reject);
            });
          }),
      );

      expect(handleProRoomTrackReorder(C, A, getState('playlist.revision'))).toBe(true);
      expect(handleProRoomTrackReorder(B, A, getState('playlist.revision'))).toBe(true);
      expect(order()).toEqual([C, B, A]);

      // The first request is accepted while the second still waits its turn.
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      answers[0]!();
      await vi.waitFor(() => expect(getState('playlist.revision')).toBe(canonical.revision));
      expect(canonical.playlist.map((item) => item.queueItemId)).toEqual([C, A, B]);
      expect(order()).toEqual([C, B, A]);

      await vi.waitFor(() => expect(answers).toHaveLength(2));
      answers[1]!();
      await vi.waitFor(() =>
        expect(canonical.playlist.map((item) => item.queueItemId)).toEqual([C, B, A]),
      );
      await vi.waitFor(() => expect(getState('playlist.revision')).toBe(canonical.revision));
      expect(order()).toEqual([C, B, A]);
    });

    it('keeps the move of somebody else that the server took first', async () => {
      await joinIdleRoom();
      const order = () => getState('playlist.items').map((item) => item.queueItemId);
      const [a, b, c] = canonical.playlist;
      const update = vi.mocked(ProRoomApiClient.prototype.updateCompactSnapshot);
      update.mockImplementationOnce(async () => {
        // C went to the top meanwhile.
        canonical = {
          ...canonical,
          revision: canonical.revision + 1,
          playlistRevision: canonical.playlistRevision + 1,
          playlist: [c!, a!, b!],
        };
        throw Object.assign(new Error('conflict'), { status: 409, code: 'REVISION_CONFLICT' });
      });
      vi.spyOn(ProRoomApiClient.prototype, 'getSnapshot').mockImplementation(async () => canonical);

      expect(handleProRoomTrackReorder(B, A, getState('playlist.revision'))).toBe(true);
      expect(order()).toEqual([B, A, C]);
      await vi.waitFor(() =>
        expect(canonical.playlist.map((item) => item.queueItemId)).toEqual([B, C, A]),
      );
      await vi.waitFor(() => expect(order()).toEqual([B, C, A]));
    });

    it('shows a later move of somebody else when the own answer comes after it', async () => {
      await joinIdleRoom();
      const order = () => getState('playlist.items').map((item) => item.queueItemId);
      const [a, b, c] = canonical.playlist;
      const moved = (playlist: typeof canonical.playlist) => ({
        ...canonical,
        revision: canonical.revision + 1,
        playlistRevision: canonical.playlistRevision + 1,
        playlist,
      });
      let answer!: () => void;
      vi.mocked(ProRoomApiClient.prototype.updateCompactSnapshot).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            const accepted = moved([c!, a!, b!]);
            canonical = accepted;
            answer = () => resolve(accepted);
          }),
      );

      expect(handleProRoomTrackReorder(C, A, getState('playlist.revision'))).toBe(true);
      await vi.waitFor(() => expect(answer).toBeDefined());
      canonical = moved([b!, c!, a!]);
      deliver({ type: 'pro-room-invalidated' });
      await vi.waitFor(() => expect(getState('playlist.revision')).toBe(canonical.revision));

      answer();
      await vi.waitFor(() => expect(order()).toEqual([B, C, A]));
    });

    it('restores the server order without a toast when queue authority is revoked mid-flight', async () => {
      await joinIdleRoom();
      const toasts: string[] = [];
      const stopListening = bus.on('ui:show-toast', (message) => {
        toasts.push(String(message));
      });
      const update = vi.mocked(ProRoomApiClient.prototype.updateCompactSnapshot);
      update.mockImplementationOnce(
        (_input, signal) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener(
              'abort',
              () => reject(new DOMException('Aborted', 'AbortError')),
              { once: true },
            );
          }),
      );
      try {
        expect(handleProRoomTrackReorder(C, A, getState('playlist.revision'))).toBe(true);
        await vi.waitFor(() => expect(update).toHaveBeenCalled());

        const context = getState('room.context');
        if (context.kind !== 'pro') throw new Error('expected a PRO room');
        setState('room.context', {
          ...context,
          capabilities: context.capabilities.filter((capability) => capability !== 'queue.mutate'),
        });

        await vi.waitFor(() =>
          expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([A, B, C]),
        );
        expect(toasts).not.toContain(t('playlist.reorder_failed'));
      } finally {
        stopListening();
      }
    });
  });

  describe('removing the row that plays', () => {
    /** The server removes A and answers with what playback goes on with. */
    async function removeA(
      playback: Partial<ProRoomSnapshot['playback']>,
      events: Array<Record<string, unknown> & { type: string }>,
      order: 'events first' | 'answer first',
    ): Promise<void> {
      vi.mocked(ProRoomApiClient.prototype.updateCompactSnapshot).mockImplementationOnce(
        async (input) => {
          expect(input).toMatchObject({ playlistOrder: [B, C], currentQueueItemId: null });
          canonical = recountProPlaylist({
            ...canonical,
            revision: canonical.revision + 1,
            playlistRevision: canonical.playlistRevision + 1,
            playlist: canonical.playlist.filter((item) => item.queueItemId !== A),
            currentQueueItemId: playback.queueItemId ?? null,
            playback: { ...canonical.playback, revision: 2, positionSeconds: 0, ...playback },
          });
          if (order === 'events first') {
            deliver({
              type: 'pro-playback-commit',
              transitionId: null,
              serverTimeMs: 10_000,
              executeAtMs: 10_000,
              playback: canonical.playback,
            });
            for (const event of events) deliver(event);
          }
          return canonical;
        },
      );
      expect(handleProRoomTrackRemoval([A])).toBe(true);
      await vi.waitFor(() =>
        expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([B, C]),
      );
      if (order === 'answer first') {
        deliver({
          type: 'pro-playback-commit',
          transitionId: null,
          serverTimeMs: 10_000,
          executeAtMs: 10_000,
          playback: canonical.playback,
        });
        for (const event of events) deliver(event);
      }
    }

    it.each(['events first', 'answer first'] as const)(
      'goes on with B when it was playing (%s)',
      async (order) => {
        await joinProRoom({ code: ROOM, pin: '12345678' });
        await vi.waitFor(() => expect(getState('playback.activity')).toBe('playing'));
        clearManagedTimer('preloadScheduleTimer');
        await removeA(
          { state: 'idle', queueItemId: null },
          [
            {
              type: 'pro-playback-prepare',
              transitionId: TRANSITION,
              serverTimeMs: 10_000,
              deadlineAtMs: 10_000 + BARRIER_MS,
              basePlaybackRevision: 2,
              timingMode: 'zero-start',
              target: {
                ...canonical.playback,
                state: 'playing',
                revision: 3,
                queueItemId: B,
                positionSeconds: 0,
              },
            },
          ],
          order,
        );
        await vi.waitFor(() => expect(fetchMedia).toHaveBeenCalledOnce());
        expect(getState('playlist.currentQueueItemId')).toBe(B);
        await finishPreparingB();

        canonical = {
          ...canonical,
          revision: canonical.revision + 1,
          currentQueueItemId: B,
          playback: { ...canonical.playback, state: 'playing', revision: 3, queueItemId: B },
        };
        deliver({
          type: 'pro-playback-commit',
          transitionId: TRANSITION,
          serverTimeMs: 10_000,
          executeAtMs: 10_000,
          timingMode: 'zero-start',
          playback: canonical.playback,
        });
        await vi.waitFor(() => expect(getState('playback.activity')).toBe('playing'));
        expect(getState('files.current')?.queueItemId).toBe(B);
      },
    );

    it.each(['events first', 'answer first'] as const)(
      'loads B without starting it when it was paused (%s)',
      async (order) => {
        canonical = { ...canonical, playback: { ...canonical.playback, state: 'paused' } };
        await joinProRoom({ code: ROOM, pin: '12345678' });
        await vi.waitFor(() => expect(getState('files.current')?.queueItemId).toBe(A));
        await vi.waitFor(() => expect(getState('playback.activity')).toBe('paused'));
        clearManagedTimer('preloadScheduleTimer');
        await removeA({ state: 'paused', queueItemId: B }, [], order);
        await vi.waitFor(() => expect(fetchMedia).toHaveBeenCalledOnce());
        body.enqueue(new Uint8Array([3, 4]));
        body.close();

        await vi.waitFor(() => expect(getState('files.current')?.queueItemId).toBe(B));
        await vi.waitFor(() => expect(getState('playback.activity')).toBe('paused'));
        expect(getState('playlist.currentQueueItemId')).toBe(B);
      },
    );
  });

  describe('the room stops with nothing left to play', () => {
    /** The room goes idle after A, and its next snapshot holds `playlist`. */
    async function stopAfterA(
      playlist: ProRoomSnapshot['playlist'],
      startsIdle = false,
      repeatMode: 0 | 1 = 0,
    ): Promise<string[]> {
      if (startsIdle) {
        canonical = {
          ...canonical,
          currentQueueItemId: null,
          playback: { ...canonical.playback, state: 'idle', queueItemId: null },
        };
      }
      await joinProRoom({ code: ROOM, pin: '12345678' });
      if (!startsIdle) {
        await vi.waitFor(() => expect(getState('playback.activity')).toBe('playing'));
      }
      setState('playlist.repeatMode', repeatMode);
      const toasts: string[] = [];
      onTestFinished(
        bus.on('ui:show-toast', (message) => {
          toasts.push(String(message));
        }),
      );
      const playback = {
        ...canonical.playback,
        revision: 2,
        state: 'idle' as const,
        queueItemId: null,
      };
      canonical = recountProPlaylist({
        ...canonical,
        revision: canonical.revision + 1,
        playlistRevision: canonical.playlistRevision + 1,
        playlist,
        currentQueueItemId: null,
        playback,
      });
      const heartbeats = vi.mocked(ProRoomApiClient.prototype.heartbeat).mock.calls.length;
      deliver({
        type: 'pro-playback-commit',
        transitionId: TRANSITION,
        serverTimeMs: 10_000,
        executeAtMs: 10_000,
        playback,
      });
      await vi.waitFor(() =>
        expect(vi.mocked(ProRoomApiClient.prototype.heartbeat).mock.calls.length).toBeGreaterThan(
          heartbeats,
        ),
      );
      await vi.waitFor(() => expect(getState('playlist.items')).toHaveLength(playlist.length));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(getState('playlist.currentQueueItemId')).toBeNull();
      return toasts;
    }

    it('says that the playlist ended', async () => {
      expect(await stopAfterA(canonical.playlist)).toEqual([t('toast.playlist_ended')]);
    });

    it('says that nothing can be played when a repeating playlist stops', async () => {
      expect(await stopAfterA(canonical.playlist, false, 1)).toEqual([
        t('error.all_tracks_failed'),
      ]);
    });

    it('says nothing when the track that was on is no longer in the playlist', async () => {
      expect(await stopAfterA(canonical.playlist.slice(1))).toEqual([]);
    });

    it('says nothing on a device that heard no track here', async () => {
      expect(await stopAfterA(canonical.playlist, true)).toEqual([]);
    });
  });

  it('cancels B preparation when the accepted deletion actually removes B', async () => {
    await startPreparingB();
    expect(handleProRoomTrackRemoval([B])).toBe(true);
    await vi.waitFor(() =>
      expect(getState('playlist.items').some((item) => item.queueItemId === B)).toBe(false),
    );
    deliver({
      type: 'pro-playback-cancel',
      transitionId: TRANSITION,
      serverTimeMs: 10_000,
      reason: 'queue-item-removed',
    });
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    expect(cancelBody).toHaveBeenCalledOnce();
    expect(fetchMedia).toHaveBeenCalledOnce();
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(getState('files.current')?.queueItemId).not.toBe(B);
  });

  it('ignores an older projection but lets a newer canonical playback checkpoint cancel B', async () => {
    await startPreparingB();
    const olderSnapshot = canonical;
    expect(handleProRoomTrackRemoval([C])).toBe(true);
    await vi.waitFor(() => expect(getState('playlist.items')).toHaveLength(2));
    const acceptedSnapshot = canonical;
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    const count = heartbeat.mock.calls.length;
    heartbeat.mockResolvedValueOnce(proHeartbeat(olderSnapshot));
    deliver({ type: 'pro-room-invalidated' });
    await vi.waitFor(() => expect(heartbeat.mock.calls.length).toBeGreaterThan(count));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([A, B]);
    expect(getState('playlist.currentQueueItemId')).toBe(B);
    expect(signal.aborted).toBe(false);
    expect(reportReady).not.toHaveBeenCalled();

    // A missed direct pause COMMIT is repaired by the next real heartbeat.
    // Its playback revision supersedes B's base even though B still exists.
    canonical = {
      ...acceptedSnapshot,
      revision: acceptedSnapshot.revision + 1,
      playback: { ...acceptedSnapshot.playback, revision: 2, state: 'paused' },
    };
    deliver({ type: 'pro-room-invalidated' });
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    await vi.waitFor(() => expect(getState('playlist.currentQueueItemId')).toBe(A));
    await vi.waitFor(() => expect(getState('files.current')?.queueItemId).toBe(A));
    expect(cancelBody).toHaveBeenCalledOnce();
    expect(getState('playback.activity')).toBe('paused');
    expect(reportReady).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'ready' }));
  });

  it('cancels the old B stream if its canonical asset source changes under the same queue ID', async () => {
    await startPreparingB();
    canonical = {
      ...canonical,
      revision: canonical.revision + 1,
      playlistRevision: canonical.playlistRevision + 1,
      playlist: canonical.playlist.map((item) =>
        item.queueItemId === B ? { ...item, source: { ...sources[1]!, version: 2 } } : item,
      ),
    };
    deliver({ type: 'pro-room-invalidated' });
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    expect(cancelBody).toHaveBeenCalledOnce();
    expect(getState('playlist.currentQueueItemId')).toBe(A);
    expect(getState('files.current')?.queueItemId).not.toBe(B);
    expect(reportReady).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'ready' }));
  });
});
