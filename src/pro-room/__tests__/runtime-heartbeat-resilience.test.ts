/**
 * @vitest-environment jsdom
 *
 * RO-29, the PRO presence heartbeat slot, against brief server refusals and
 * lost control channels (owner decision 2026-12-01). The presence lapses 45 s
 * after the last accepted heartbeat, so the loop gives a failed heartbeat two
 * quick retries (2 to 4 s, then 5 to 8 s) before it returns to 15 s (only a
 * presence request that got no answer counts as failed), bounds each
 * heartbeat request by its own 8 s deadline, renews a presence whose last
 * heartbeat failed as soon as the network is back ('online', or a channel the
 * slow rebuild opened), keeps heartbeating after the control channel's
 * recovery budget is spent (the first such heartbeat after the first failure
 * window when the recovery's last presence request had no answer, else after
 * 15 s; those heartbeats never rebuild the channel; a rebuild runs as its own
 * step every 60 s, on 'online' and on a visible return, and never closes or
 * revokes the session), keeps the new presence of an in-room re-entry whose
 * ticket or socket then failed (no fenced close, no reload, hidden or not),
 * adds 0 to 15 percent to each recovery wait, and spreads the heartbeats that
 * answer a realtime invalidation over 0 to 3 s.
 *
 * The real runtime, session controller and playback controller run here
 * against API and socket fakes. Math.random is pinned per row, so each jittered
 * wait is exact.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAccountSession, setAccountAnonymous } from '../../account/state.ts';
import { createDefaultRoomEffectsState } from '../../core/room-effects.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers, getManagedTimer } from '../../core/timers.ts';
import * as sessionReset from '../../core/session-reset.ts';
import type { QueueItemId } from '../../types/index.ts';
import { ProRoomApiClient, ProRoomApiError, type ProRoomSignalingAccess } from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  capabilitiesForProRoomRole,
  type ProRoomHeartbeat,
  type ProRoomSnapshot,
} from '../contracts.ts';
import { requestProRoomLeave } from '../lifecycle-hook.ts';
import * as serverClock from '../network-bridge.ts';
import { ServerProRoomNetworkBridge } from '../network-bridge.ts';
import {
  registerProPlaybackMediaEndpoint,
  type ProPlaybackMediaEndpoint,
} from '../playback-authority-hooks.ts';
import {
  acceptProRoomRealtimeFrameForTests,
  joinProRoom,
  requestActiveProRoomPlaybackReconciliation,
} from '../runtime.ts';
import {
  requestProRoomTransportRecovery,
  restartProRoomTransportRecovery,
} from '../transport-recovery.ts';
import { installProClockSnapshotMocks } from './__helpers__/pro-clock-fixture.ts';
import { proHeartbeat } from './__helpers__/pro-heartbeat.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';

// The listening counters start with the room and send their first sum half a minute later.
vi.mock('../../account/activity-stats.ts', () => ({ initAccountActivityStats: vi.fn() }));

const ROOM_CODE = '000001';
const PARTICIPANT_ID = 'participant_beat_1';
const MEMBER_ID = 'member_beat_000001';
const PRESENCE_ID = 'presence_beat_0001';
/** The same participant's presence after this tab re-entered the room. */
const PRESENCE_REENTERED = 'presence_beat_0002';
const QUEUE_ITEM_ID = '51000000-0000-4000-8000-000000000001' as QueueItemId;
const HEARTBEAT_TIMER = 'pro-room-heartbeat';
const REBUILD_TIMER = 'pro-room-control-channel-rebuild';
/** The PRO room Worker drops a presence this long after its last accepted heartbeat. */
const PRESENCE_TTL_MS = 45_000;
/** The PRO front's refusal when it could not read the maintenance state in time. */
const MAINTENANCE_UNREADABLE = () =>
  new ProRoomApiError('SERVICE_MAINTENANCE_STATUS_UNAVAILABLE', 503);
const MAINTENANCE = () => new ProRoomApiError('SERVICE_MAINTENANCE', 503);
const NO_ANSWER = () => new ProRoomApiError('NETWORK_ERROR');
/** The App giving up on the PRO room Worker. */
const APP_GAVE_UP = () => new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502);
const EXPIRED = () => new ProRoomApiError('PRESENCE_EXPIRED', 409);

function snapshot(overrides: Partial<ProRoomSnapshot> = {}): ProRoomSnapshot {
  const capabilities = [...capabilitiesForProRoomRole('owner')];
  return proSnapshot({
    roomCode: ROOM_CODE,
    status: 'active',
    runtime: 'awake',
    revision: 7,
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
          participantId: PARTICIPANT_ID,
          memberId: MEMBER_ID,
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Owner',
          devicePlatform: 'other',
          role: 'owner',
          capabilities,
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
      presenceIncarnationId: PRESENCE_ID,
      displayName: 'Owner',
      role: 'owner',
      capabilities,
    },
    administrators: [
      {
        memberId: MEMBER_ID,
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
    ...overrides,
  });
}

/** The room after someone added one video: a newer revision with one playlist row. */
function snapshotWithOneVideo(): ProRoomSnapshot {
  return snapshot({
    revision: 8,
    playlistRevision: 1,
    playlist: [
      {
        queueItemId: QUEUE_ITEM_ID,
        name: 'Added video',
        source: { kind: 'youtube', videoId: 'dQw4w9WgXcQ' },
      },
    ],
  });
}

/** The room after this tab re-entered with a new presence incarnation. */
function reenteredSnapshot(): ProRoomSnapshot {
  return snapshot({
    revision: 9,
    viewer: { ...snapshot().viewer!, presenceIncarnationId: PRESENCE_REENTERED },
  });
}

function signalingAccess(presenceIncarnationId = PRESENCE_ID): ProRoomSignalingAccess {
  return {
    ticket: `v1.${'e'.repeat(32)}.${'F'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
    expiresAtMs: Date.now() + 60_000,
    role: 'member',
    coordinatorEpoch: 1,
    presenceIncarnationId,
    ticketSequence: 1,
    pendingPlaybackTransition: null,
  };
}

function serverFrame(type: 'pro-room-invalidated' | 'pro-presence-snapshot') {
  return {
    type: 'pro-server-event' as const,
    version: 1 as const,
    roomCode: ROOM_CODE,
    coordinatorEpoch: 1,
    event: { type, roomRevision: 8, presenceRevision: 2 },
  };
}

function setVisibility(value: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Whether the bridge reports an open control socket. */
let socketOpen = false;

const heartbeat = () => vi.mocked(ProRoomApiClient.prototype.heartbeat);
const ticket = () => vi.mocked(ProRoomApiClient.prototype.createSignalingTicket);
const enter = () => vi.mocked(ProRoomApiClient.prototype.enterPresence);
const fencedClose = () => vi.mocked(ProRoomApiClient.prototype.closeSessionFenced);
const connect = () => vi.mocked(ServerProRoomNetworkBridge.prototype.connect);
const reconfigure = () => vi.mocked(ServerProRoomNetworkBridge.prototype.reconfigure);

/** The presence incarnation the latest heartbeat request named. */
function lastHeartbeatPresence(): string | undefined {
  return heartbeat().mock.lastCall?.[2]?.viewer?.presenceIncarnationId;
}

async function join(): Promise<void> {
  await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
  socketOpen = true;
  await vi.advanceTimersByTimeAsync(0);
  expect(getState('room.context').kind).toBe('pro');
  // The page has entered the room, so a lost channel is recovered in place.
  setState('setup.sessionStarted', true);
  heartbeat().mockClear();
  ticket().mockClear();
  connect().mockClear();
  reconfigure().mockClear();
}

/** The recovery's waits with Math.random pinned to 0.5: 7.5 percent added to each. */
const RECOVERY_WAITS_AT_HALF_MS = [1_075, 2_150, 4_300, 8_600] as const;

/**
 * The server control socket drops and every rebuild fails at its ticket
 * (the same refusal as the heartbeats get, or no answer). Recovery tries five
 * times (at once, then after 1, 2, 4 and 8 s with Math.random pinned to 0, or
 * the waits a row's draw gives) and then spends its budget. The recovery's
 * last `failedPresenceRequests` heartbeats get no answer, so they ask for no
 * ticket; the ones before them have their answer.
 */
async function loseControlChannelUntilExhausted(
  waitsMs: readonly number[] = [1_000, 2_000, 4_000, 8_000],
  failedPresenceRequests = 0,
): Promise<void> {
  if (failedPresenceRequests > 0) {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      if (attempt <= 5 - failedPresenceRequests) {
        heartbeat().mockResolvedValueOnce(proHeartbeat(snapshot()));
      } else {
        heartbeat().mockRejectedValueOnce(NO_ANSWER());
      }
    }
  }
  ticket().mockRejectedValue(NO_ANSWER());
  socketOpen = false;
  expect(requestProRoomTransportRecovery()).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  for (const wait of waitsMs) {
    await vi.advanceTimersByTimeAsync(wait);
  }
  expect(ticket()).toHaveBeenCalledTimes(5 - failedPresenceRequests);
  expect(getState('network.signalingHealth').status).toBe('exhausted');
}

describe('PRO presence heartbeat resilience (RO-29)', { concurrent: false }, () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetState();
    socketOpen = false;
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Owner', profileComplete: true },
      statsScope: 'c'.repeat(43),
    });
    const initial = snapshot();
    vi.spyOn(ProRoomApiClient.prototype, 'createSession').mockResolvedValue(initial);
    vi.spyOn(ProRoomApiClient.prototype, 'enterPresence').mockResolvedValue(initial);
    vi.spyOn(ProRoomApiClient.prototype, 'attachCurrentAccount').mockResolvedValue(initial);
    vi.spyOn(ProRoomApiClient.prototype, 'heartbeat').mockResolvedValue(proHeartbeat(initial));
    vi.spyOn(ProRoomApiClient.prototype, 'createSignalingTicket').mockResolvedValue(
      signalingAccess(),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'renewCurrentAccountLease').mockImplementation(
      async () => ({ leaseExpiresAtMs: Date.now() + 120_000 }),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'getSettingsSync').mockResolvedValue({
      schemaVersion: 1,
      view: 'settings-sync',
      roomCode: ROOM_CODE,
      revision: 0,
      updatedAtMs: 1,
      masterVolume: 1,
      effects: createDefaultRoomEffectsState(),
    });
    vi.spyOn(ProRoomApiClient.prototype, 'getQueueMode').mockResolvedValue({
      schemaVersion: 1,
      view: 'queue-mode',
      roomCode: ROOM_CODE,
      revision: 0,
      playlistRevision: 0,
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
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'connect').mockResolvedValue(undefined);
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'reconfigure').mockImplementation(async () => {
      socketOpen = true;
    });
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'refreshCredentials').mockReturnValue(false);
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'disconnect').mockImplementation(() => {
      socketOpen = false;
    });
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'connected', 'get').mockImplementation(
      () => socketOpen,
    );
    vi.spyOn(sessionReset, 'scheduleSessionReset').mockReturnValue(null);
    vi.spyOn(sessionReset, 'scheduleDocumentReload').mockImplementation(() => {});
  });

  afterEach(async () => {
    requestProRoomLeave();
    await vi.advanceTimersByTimeAsync(0);
    clearAllManagedTimers();
    setAccountAnonymous();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('service maintenance', () => {
    it('is published while presence requests are refused for it and ends with the first answer', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      heartbeat().mockRejectedValueOnce(MAINTENANCE_UNREADABLE());
      await vi.advanceTimersByTimeAsync(15_000);
      expect(getState('network.proRoomMaintenance')).toBe(false);

      heartbeat().mockRejectedValue(MAINTENANCE());
      await vi.advanceTimersByTimeAsync(3_000);
      expect(getState('network.proRoomMaintenance')).toBe(true);
      expect(getState('room.context').kind).toBe('pro');

      heartbeat().mockResolvedValue(proHeartbeat(snapshot()));
      await vi.advanceTimersByTimeAsync(6_500);
      expect(getState('network.proRoomMaintenance')).toBe(false);
    });

    it('is not published any more once a request gets no answer at all, or the room is left', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      heartbeat().mockRejectedValueOnce(MAINTENANCE());
      heartbeat().mockRejectedValueOnce(NO_ANSWER());
      heartbeat().mockRejectedValueOnce(MAINTENANCE());
      await vi.advanceTimersByTimeAsync(15_000);
      expect(getState('network.proRoomMaintenance')).toBe(true);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(getState('network.proRoomMaintenance')).toBe(false);
      await vi.advanceTimersByTimeAsync(6_500);
      expect(getState('network.proRoomMaintenance')).toBe(true);

      requestProRoomLeave();
      await vi.advanceTimersByTimeAsync(0);
      expect(getState('room.context').kind).toBe('standard');
      expect(getState('network.proRoomMaintenance')).toBe(false);
    });
  });

  describe('failure margin', () => {
    it('retries a failed heartbeat after 2 to 4 s, then 5 to 8 s, then returns to 15 s', async () => {
      // 0.5 draws the middle of each window: 3 s, then 6.5 s.
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      heartbeat().mockRejectedValue(MAINTENANCE_UNREADABLE());

      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(2_999);
      expect(heartbeat()).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(heartbeat()).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(6_499);
      expect(heartbeat()).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(heartbeat()).toHaveBeenCalledTimes(3);

      // After the third failure in a row the loop is back on its cadence.
      await vi.advanceTimersByTimeAsync(14_999);
      expect(heartbeat()).toHaveBeenCalledTimes(3);
      heartbeat().mockResolvedValue(proHeartbeat(snapshot()));
      await vi.advanceTimersByTimeAsync(1);
      expect(heartbeat()).toHaveBeenCalledTimes(4);

      // A success resets the margin: the next failure gets its quick retry again.
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledTimes(5);
      heartbeat().mockRejectedValueOnce(NO_ANSWER());
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledTimes(6);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(heartbeat()).toHaveBeenCalledTimes(7);
      expect(getState('room.context').kind).toBe('pro');
    });

    it('draws each retry inside its window', async () => {
      const random = vi.spyOn(Math, 'random').mockReturnValue(0);
      await join();
      heartbeat().mockRejectedValue(MAINTENANCE_UNREADABLE());
      await vi.advanceTimersByTimeAsync(15_000);
      // The earliest first retry: 2 s.
      await vi.advanceTimersByTimeAsync(1_999);
      expect(heartbeat()).toHaveBeenCalledTimes(1);
      random.mockReturnValue(0.999_999);
      await vi.advanceTimersByTimeAsync(1);
      expect(heartbeat()).toHaveBeenCalledTimes(2);
      // The latest second retry: 8 s.
      await vi.advanceTimersByTimeAsync(7_999);
      expect(heartbeat()).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(heartbeat()).toHaveBeenCalledTimes(3);
    });

    it('bounds every heartbeat request by its own 8 s deadline', async () => {
      await join();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledOnce();
      expect(heartbeat().mock.calls[0]?.[3]).toEqual({ timeoutMs: 8_000 });
    });

    it('keeps the terminal handling for an ended session and schedules no retry', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      await join();
      heartbeat().mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledOnce();
      expect(sessionReset.scheduleDocumentReload).toHaveBeenCalledOnce();
      expect(getState('room.context').kind).toBe('standard');
      await vi.advanceTimersByTimeAsync(30_000);
      expect(heartbeat()).toHaveBeenCalledOnce();
    });

    it('schedules no retry of a failure that belongs to a room this tab already left', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      await join();
      let fail!: (error: unknown) => void;
      heartbeat().mockImplementationOnce(
        () => new Promise<ProRoomHeartbeat>((_resolve, reject) => (fail = reject)),
      );
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledOnce();

      requestProRoomLeave();
      await vi.advanceTimersByTimeAsync(0);
      expect(getState('room.context').kind).toBe('standard');
      fail(MAINTENANCE_UNREADABLE());
      await vi.advanceTimersByTimeAsync(30_000);
      expect(heartbeat()).toHaveBeenCalledOnce();
      expect(getManagedTimer(HEARTBEAT_TIMER)).toBeNull();
    });

    it('renews at once on online after a failed heartbeat instead of waiting for its retry', async () => {
      // 0.5 draws a 3 s first retry.
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      heartbeat().mockRejectedValueOnce(NO_ANSWER());
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(1_000);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(heartbeat()).toHaveBeenCalledTimes(2);
      // The loop starts over from that heartbeat; the retry it replaced never runs.
      await vi.advanceTimersByTimeAsync(14_999);
      expect(heartbeat()).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(heartbeat()).toHaveBeenCalledTimes(3);
    });

    it('sends no heartbeat on online while the last presence request had its answer', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      await join();
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(heartbeat()).not.toHaveBeenCalled();

      // Every recovery heartbeat had its answer; only the channel's ticket failed.
      await loseControlChannelUntilExhausted();
      const heartbeats = heartbeat().mock.calls.length;
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(ticket()).toHaveBeenCalledTimes(6);
      expect(heartbeat()).toHaveBeenCalledTimes(heartbeats);
    });
  });

  describe('after the control channel recovery budget is spent', () => {
    beforeEach(() => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
    });

    it('keeps the presence heartbeat on its 15 s loop and never rebuilds inside it', async () => {
      await join();
      await loseControlChannelUntilExhausted();
      const heartbeatsAtExhaustion = heartbeat().mock.calls.length;

      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledTimes(heartbeatsAtExhaustion + 1);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledTimes(heartbeatsAtExhaustion + 2);
      // Neither heartbeat asked for a ticket: the channel is not rebuilt there.
      expect(ticket()).toHaveBeenCalledTimes(5);
      expect(getState('room.context').kind).toBe('pro');
      expect(getState('network.signalingHealth').status).toBe('exhausted');
    });

    it('applies the room state such a heartbeat accepts, which a failed rebuild would discard', async () => {
      await join();
      await loseControlChannelUntilExhausted();
      heartbeat().mockResolvedValue(proHeartbeat(snapshotWithOneVideo()));

      await vi.advanceTimersByTimeAsync(15_000);
      await vi.advanceTimersByTimeAsync(0);
      expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([QUEUE_ITEM_ID]);
    });

    it('rebuilds the channel every 60 s, on online and on a visible return, until it is back', async () => {
      await join();
      await loseControlChannelUntilExhausted();

      await vi.advanceTimersByTimeAsync(59_999);
      expect(ticket()).toHaveBeenCalledTimes(5);
      await vi.advanceTimersByTimeAsync(1);
      expect(ticket()).toHaveBeenCalledTimes(6);

      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(ticket()).toHaveBeenCalledTimes(7);

      setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(0);
      expect(ticket()).toHaveBeenCalledTimes(7);
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(0);
      expect(ticket()).toHaveBeenCalledTimes(8);

      // The next attempt gets a ticket and a socket: recovered, no more attempts.
      ticket().mockResolvedValue(signalingAccess());
      await vi.advanceTimersByTimeAsync(60_000);
      expect(ticket()).toHaveBeenCalledTimes(9);
      expect(reconfigure()).toHaveBeenCalledOnce();
      expect(getState('network.signalingHealth').status).toBe('recovered');
      expect(getManagedTimer(REBUILD_TIMER)).toBeNull();

      await vi.advanceTimersByTimeAsync(120_000);
      expect(ticket()).toHaveBeenCalledTimes(9);
      expect(heartbeat().mock.calls.length).toBeGreaterThan(0);
    });

    it('never closes or revokes the session when a background rebuild fails', async () => {
      await join();
      await loseControlChannelUntilExhausted();

      // A refused ticket, then a socket that does not open.
      await vi.advanceTimersByTimeAsync(60_000);
      expect(ticket()).toHaveBeenCalledTimes(6);
      ticket().mockResolvedValue(signalingAccess());
      reconfigure().mockRejectedValue(new Error('PRO_SIGNALING_START_FAILED'));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(ticket()).toHaveBeenCalledTimes(7);
      expect(reconfigure()).toHaveBeenCalledOnce();

      expect(ProRoomApiClient.prototype.closeSessionFenced).not.toHaveBeenCalled();
      expect(ProRoomApiClient.prototype.closePresenceOnUnload).not.toHaveBeenCalled();
      expect(sessionReset.scheduleDocumentReload).not.toHaveBeenCalled();
      expect(sessionReset.scheduleSessionReset).not.toHaveBeenCalled();
      expect(getState('room.context').kind).toBe('pro');
      const heartbeats = heartbeat().mock.calls.length;
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledTimes(heartbeats + 1);
      expect(getManagedTimer(REBUILD_TIMER)).not.toBeNull();
    });

    it('gives the first failure after the budget is spent its quick retries', async () => {
      await join();
      // Each recovery heartbeat had its answer and only its ticket failed, so
      // none of them counts as a failed heartbeat.
      await loseControlChannelUntilExhausted();
      const exhaustedAt = Date.now();
      const sentAfterExhaustion: number[] = [];
      heartbeat().mockImplementation(async () => {
        sentAfterExhaustion.push(Date.now() - exhaustedAt);
        throw APP_GAVE_UP();
      });

      await vi.advanceTimersByTimeAsync(40_000);
      // As on the ordinary loop: 15 s, then 2 s, then 5 s, then back on 15 s.
      expect(sentAfterExhaustion).toEqual([15_000, 17_000, 22_000, 37_000]);
    });

    it.each([
      { failed: 5, firstAfterMs: 3_000, row: 'none of the five answered: 3 s' },
      { failed: 2, firstAfterMs: 3_000, row: 'the last two not answered: 3 s' },
      { failed: 0, firstAfterMs: 15_000, row: 'all five answered: 15 s' },
    ])(
      'brings the first heartbeat after a spent budget forward only after a failed presence request ($row)',
      async ({ failed, firstAfterMs }) => {
        // 0.5 adds 7.5 percent to each recovery wait and draws the middle of
        // the first failure window: 3 s.
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        await join();
        await loseControlChannelUntilExhausted(RECOVERY_WAITS_AT_HALF_MS, failed);
        const exhaustedAt = Date.now();
        const sentAfterExhaustion: number[] = [];
        heartbeat().mockImplementation(async () => {
          sentAfterExhaustion.push(Date.now() - exhaustedAt);
          return proHeartbeat(snapshot());
        });

        await vi.advanceTimersByTimeAsync(30_000);
        // The loop goes on from that heartbeat at its interval.
        expect(sentAfterExhaustion).toEqual([firstAfterMs, firstAfterMs + 15_000]);
        expect(ticket()).toHaveBeenCalledTimes(5 - failed);
      },
    );

    it('adds one early heartbeat after a spent budget, then keeps 15 s while the network stays down', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      await loseControlChannelUntilExhausted(RECOVERY_WAITS_AT_HALF_MS, 5);
      const exhaustedAt = Date.now();
      const sentAfterExhaustion: number[] = [];
      heartbeat().mockImplementation(async () => {
        sentAfterExhaustion.push(Date.now() - exhaustedAt);
        throw NO_ANSWER();
      });

      await vi.advanceTimersByTimeAsync(50_000);
      // It fails too, and the failure count is past the margin's two windows,
      // so the loop is back on its interval.
      expect(sentAfterExhaustion).toEqual([3_000, 18_000, 33_000, 48_000]);
      expect(ticket()).not.toHaveBeenCalled();
    });

    it('renews a presence whose heartbeats failed as soon as the network returns, before it lapses', async () => {
      // 0.5 adds 7.5 percent to each recovery wait: 1.075, 2.15, 4.3 and 8.6 s.
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      // The room keeps a presence 45 s after the last heartbeat it accepted.
      let online = true;
      let lastAcceptedAt = Date.now();
      heartbeat().mockImplementation(async () => {
        if (!online) throw NO_ANSWER();
        if (Date.now() - lastAcceptedAt > PRESENCE_TTL_MS) throw EXPIRED();
        lastAcceptedAt = Date.now();
        return proHeartbeat(snapshot());
      });
      ticket().mockImplementation(async () => {
        if (!online) throw NO_ANSWER();
        return signalingAccess();
      });

      // T: the loop heartbeat 15 s after joining is the last one accepted.
      await vi.advanceTimersByTimeAsync(15_000);
      const acceptedAt = Date.now();
      expect(lastAcceptedAt).toBe(acceptedAt);
      // The radio drops at T+14.9 s, just before the next loop heartbeat, and
      // the socket with it.
      await vi.advanceTimersByTimeAsync(14_900);
      online = false;
      socketOpen = false;
      expect(requestProRoomTransportRecovery()).toBe(true);
      // Five recovery attempts fail at once while offline, the last at T+31.025 s.
      await vi.advanceTimersByTimeAsync(16_125);
      expect(getState('network.signalingHealth').status).toBe('exhausted');
      const failedBeats = heartbeat().mock.calls.length;

      // The radio is back at T+31.1 s.
      await vi.advanceTimersByTimeAsync(75);
      online = true;
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(heartbeat()).toHaveBeenCalledTimes(failedBeats + 1);
      expect(lastAcceptedAt).toBe(acceptedAt + 31_100);
      expect(getState('network.signalingHealth').status).toBe('recovered');

      // The loop goes on from that heartbeat, and the presence never lapsed.
      await vi.advanceTimersByTimeAsync(30_000);
      expect(lastAcceptedAt).toBe(acceptedAt + 61_100);
      expect(enter()).not.toHaveBeenCalled();
      expect(getState('room.context').kind).toBe('pro');
    });

    it('renews a presence whose recovery heartbeats failed when the network is back with no online event, before it lapses', async () => {
      // 0.5 adds 7.5 percent to each recovery wait (1.075, 2.15, 4.3 and 8.6 s)
      // and draws the middle of the first failure window: 3 s.
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      // The room keeps a presence 45 s after the last heartbeat it accepted.
      let online = true;
      let lastAcceptedAt = Date.now();
      heartbeat().mockImplementation(async () => {
        if (!online) throw NO_ANSWER();
        if (Date.now() - lastAcceptedAt > PRESENCE_TTL_MS) throw EXPIRED();
        lastAcceptedAt = Date.now();
        return proHeartbeat(snapshot());
      });
      ticket().mockImplementation(async () => {
        if (!online) throw NO_ANSWER();
        return signalingAccess();
      });

      // T: the loop heartbeat 15 s after joining is the last one accepted, and
      // the radio drops right after it.
      await vi.advanceTimersByTimeAsync(15_000);
      const acceptedAt = Date.now();
      expect(lastAcceptedAt).toBe(acceptedAt);
      online = false;
      // The phone finds its socket lost at T+14.9 s, just before the next loop
      // heartbeat, and the recovery takes the slot.
      await vi.advanceTimersByTimeAsync(14_900);
      socketOpen = false;
      expect(requestProRoomTransportRecovery()).toBe(true);
      // None of its five presence requests has an answer; the budget is spent
      // at T+31.025 s.
      await vi.advanceTimersByTimeAsync(16_125);
      expect(getState('network.signalingHealth').status).toBe('exhausted');
      // The heartbeat accepted at T and the recovery's five.
      expect(heartbeat()).toHaveBeenCalledTimes(6);

      // The radio is back at T+31.1 s, and no 'online' event fires.
      await vi.advanceTimersByTimeAsync(75);
      online = true;
      // The exhausted phase's first heartbeat waits the first failure window,
      // not 15 s (T+46.025 s, after the lapse), and renews the presence at
      // T+34.025 s.
      await vi.advanceTimersByTimeAsync(2_924);
      expect(heartbeat()).toHaveBeenCalledTimes(6);
      await vi.advanceTimersByTimeAsync(1);
      expect(heartbeat()).toHaveBeenCalledTimes(7);
      expect(lastAcceptedAt).toBe(acceptedAt + 34_025);

      // The loop goes on from it at its interval, with no ticket, and the
      // presence never lapsed.
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledTimes(8);
      expect(lastAcceptedAt).toBe(acceptedAt + 49_025);
      expect(ticket()).not.toHaveBeenCalled();
      expect(enter()).not.toHaveBeenCalled();
      expect(getState('room.context').kind).toBe('pro');
      expect(getState('network.signalingHealth').status).toBe('exhausted');
    });

    it('renews once a rebuilt channel shows the network is back while the last heartbeat failed', async () => {
      // 0.5 adds 7.5 percent to every recovery and rebuild wait (the rebuild
      // comes 64.5 s after exhaustion) and draws 3 s, then 6.5 s retries.
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      await loseControlChannelUntilExhausted([1_075, 2_150, 4_300, 8_600]);
      // The loop heartbeats 15, 30 and 45 s after exhaustion are accepted. The
      // network then goes without an 'online' event: 60 and 63 s fail.
      await vi.advanceTimersByTimeAsync(50_000);
      heartbeat().mockRejectedValue(NO_ANSWER());
      await vi.advanceTimersByTimeAsync(14_000);
      const heartbeats = heartbeat().mock.calls.length;

      // It is back for the slow rebuild, which gets its ticket and its socket.
      heartbeat().mockResolvedValue(proHeartbeat(snapshot()));
      ticket().mockResolvedValue(signalingAccess());
      await vi.advanceTimersByTimeAsync(500);
      expect(getState('network.signalingHealth').status).toBe('recovered');
      // The heartbeat that would have waited until 69.5 s goes out now.
      expect(heartbeat()).toHaveBeenCalledTimes(heartbeats + 1);
    });

    it('starts the track the room moved to as soon as the rebuilt channel is open', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      installProClockSnapshotMocks(serverClock);
      vi.spyOn(serverClock, 'isProRoomServerClockCalibrated').mockImplementation(() => socketOpen);
      vi.spyOn(
        ServerProRoomNetworkBridge.prototype,
        'waitForFreshClockCalibration',
      ).mockImplementation(async () => socketOpen);
      const commit = vi.fn<ProPlaybackMediaEndpoint['commit']>(async (request) => ({
        status: 'applied',
        authority: request.authority,
      }));
      registerProPlaybackMediaEndpoint({
        prepare: async (request) => ({
          status: 'ready',
          authority: request.authority,
          queueItemId: request.queueItemId,
          mediaKind: 'youtube',
          durationSeconds: 240,
          youtubeSubIndex: request.youtubeSubIndex ?? null,
          youtubeVideoId: request.youtubeVideoId ?? null,
        }),
        commit,
      });
      try {
        await join();
        await loseControlChannelUntilExhausted(undefined, 2);
        heartbeat().mockClear();
        // The room started the video while this device was away.
        const moved = snapshotWithOneVideo();
        heartbeat().mockResolvedValue(
          proHeartbeat({
            ...moved,
            currentQueueItemId: QUEUE_ITEM_ID,
            playback: {
              ...moved.playback,
              revision: 1,
              state: 'playing',
              queueItemId: QUEUE_ITEM_ID,
              youtubeVideoId: 'dQw4w9WgXcQ',
              youtubeSubIndex: 0,
              updatedAtMs: Date.now() - 5_000,
            },
          }),
        );
        // The presence request is one round trip, the channel is several.
        ticket().mockResolvedValue(signalingAccess());
        reconfigure().mockImplementation(async () => {
          await new Promise((resolve) => setTimeout(resolve, 500));
          socketOpen = true;
        });

        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(400);
        expect(heartbeat()).toHaveBeenCalledOnce();
        expect(commit).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(200);
        expect(commit).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ committedPlaybackRevision: 1, state: 'playing' }),
        );
        // No presence request asked for it; the applied COMMIT sends its usual one.
        expect(commit.mock.invocationCallOrder[0]).toBeLessThan(
          heartbeat().mock.invocationCallOrder[1] ?? Number.POSITIVE_INFINITY,
        );
      } finally {
        registerProPlaybackMediaEndpoint(null);
      }
    });

    it('restarts the full recovery budget on Reconnect and stops the slow rebuild', async () => {
      await join();
      await loseControlChannelUntilExhausted();
      expect(getManagedTimer(REBUILD_TIMER)).not.toBeNull();

      expect(restartProRoomTransportRecovery()).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(ticket()).toHaveBeenCalledTimes(6);
      expect(getManagedTimer(REBUILD_TIMER)).toBeNull();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(ticket()).toHaveBeenCalledTimes(7);
      for (const wait of [2_000, 4_000, 8_000]) await vi.advanceTimersByTimeAsync(wait);
      expect(ticket()).toHaveBeenCalledTimes(10);
      expect(getState('network.signalingHealth').status).toBe('exhausted');
      expect(getManagedTimer(REBUILD_TIMER)).not.toBeNull();
    });

    it('stops the slow rebuild and the loop when the room is left', async () => {
      await join();
      await loseControlChannelUntilExhausted();
      requestProRoomLeave();
      await vi.advanceTimersByTimeAsync(0);
      const heartbeats = heartbeat().mock.calls.length;

      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(120_000);
      expect(ticket()).toHaveBeenCalledTimes(5);
      expect(heartbeat()).toHaveBeenCalledTimes(heartbeats);
      expect(getManagedTimer(REBUILD_TIMER)).toBeNull();
      expect(getManagedTimer(HEARTBEAT_TIMER)).toBeNull();
    });

    it('drops the early first heartbeat of a spent budget when the room is left', async () => {
      await join();
      await loseControlChannelUntilExhausted(undefined, 5);
      // Its first heartbeat would go out 2 s from now (Math.random pinned to 0).
      expect(getManagedTimer(HEARTBEAT_TIMER)).not.toBeNull();
      requestProRoomLeave();
      await vi.advanceTimersByTimeAsync(0);
      const heartbeats = heartbeat().mock.calls.length;

      await vi.advanceTimersByTimeAsync(20_000);
      expect(heartbeat()).toHaveBeenCalledTimes(heartbeats);
      expect(getManagedTimer(HEARTBEAT_TIMER)).toBeNull();
    });
  });

  /**
   * With the budget spent, a loop heartbeat or the slow rebuild's ticket can be
   * the first request to hear that the presence lapsed, also while the page is
   * hidden. The in-room re-entry then enters a new presence. When its ticket or
   * socket fails after that entry committed, the phone keeps the new presence
   * and stays in the room in the exhausted phase (owner decision 2026-12-01):
   * no fenced close, no reload, heartbeats without a ticket, the slow rebuild.
   */
  describe('re-entering a lapsed presence after the budget is spent', () => {
    beforeEach(() => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
    });

    /** The room admits the re-entry, and the restarted room's account attach. */
    function admitReentry(): void {
      enter().mockResolvedValue(reenteredSnapshot());
      vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockResolvedValue(
        reenteredSnapshot(),
      );
    }

    async function exhaustWithPage(visibility: DocumentVisibilityState): Promise<void> {
      await join();
      await loseControlChannelUntilExhausted();
      if (visibility === 'hidden') setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(0);
    }

    /** The room, its new presence and the exhausted phase stay; nothing closes it. */
    async function expectKeptInExhaustedPhase(visibility: DocumentVisibilityState): Promise<void> {
      expect(enter()).toHaveBeenCalledOnce();
      expect(enter().mock.calls[0]?.[1]).not.toHaveProperty('takeover');
      expect(fencedClose()).not.toHaveBeenCalled();
      expect(sessionReset.scheduleDocumentReload).not.toHaveBeenCalled();
      expect(sessionReset.scheduleSessionReset).not.toHaveBeenCalled();
      expect(document.visibilityState).toBe(visibility);
      expect(getState('room.context').kind).toBe('pro');
      expect(getState('network.appRole')).toBe('host');
      expect(getState('network.signalingHealth').status).toBe('exhausted');
      expect(getManagedTimer(HEARTBEAT_TIMER)).not.toBeNull();
      expect(getManagedTimer(REBUILD_TIMER)).not.toBeNull();

      // The loop keeps the new presence alive without asking for a ticket.
      heartbeat().mockResolvedValue(proHeartbeat(reenteredSnapshot()));
      const heartbeats = heartbeat().mock.calls.length;
      const tickets = ticket().mock.calls.length;
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat().mock.calls.length).toBeGreaterThan(heartbeats);
      expect(lastHeartbeatPresence()).toBe(PRESENCE_REENTERED);
      expect(ticket()).toHaveBeenCalledTimes(tickets);
      expect(getState('room.context').kind).toBe('pro');
      expect(getState('network.signalingHealth').status).toBe('exhausted');
    }

    it.each(['hidden', 'visible'] as const)(
      'keeps the new presence when a loop heartbeat hears the lapse and the socket then fails (%s page)',
      async (visibility) => {
        await exhaustWithPage(visibility);
        admitReentry();
        heartbeat().mockRejectedValueOnce(EXPIRED());
        heartbeat().mockResolvedValue(proHeartbeat(reenteredSnapshot()));
        // The ticket is issued, but the signaling edge refuses every upgrade.
        ticket().mockResolvedValue(signalingAccess(PRESENCE_REENTERED));
        connect().mockRejectedValue(new Error('PRO_SIGNALING_START_FAILED'));
        reconfigure().mockRejectedValue(new Error('PRO_SIGNALING_START_FAILED'));

        await vi.advanceTimersByTimeAsync(15_000);
        expect(connect()).toHaveBeenCalledOnce();
        await expectKeptInExhaustedPhase(visibility);
      },
    );

    it.each(['hidden', 'visible'] as const)(
      'keeps the new presence when the 60 s rebuild hears the lapse and the ticket then fails (%s page)',
      async (visibility) => {
        await exhaustWithPage(visibility);
        admitReentry();
        // The HTTP outage goes on: every loop heartbeat meets no answer.
        heartbeat().mockRejectedValue(NO_ANSWER());
        // The rebuild's ticket is the first request to hear the lapse; the
        // App then gives up on every ticket.
        ticket().mockRejectedValue(APP_GAVE_UP());
        ticket().mockRejectedValueOnce(EXPIRED());

        await vi.advanceTimersByTimeAsync(60_000);
        expect(connect()).not.toHaveBeenCalled();
        await expectKeptInExhaustedPhase(visibility);
      },
    );

    it('rebuilds the channel of the kept presence on the slow timer', async () => {
      await exhaustWithPage('hidden');
      admitReentry();
      heartbeat().mockRejectedValueOnce(EXPIRED());
      heartbeat().mockResolvedValue(proHeartbeat(reenteredSnapshot()));
      ticket().mockRejectedValue(APP_GAVE_UP());
      await vi.advanceTimersByTimeAsync(15_000);
      expect(getState('network.signalingHealth').status).toBe('exhausted');

      // The App answers again by the next rebuild, 60 s after the re-entry.
      const access = signalingAccess(PRESENCE_REENTERED);
      ticket().mockResolvedValue(access);
      reconfigure().mockImplementation(async () => {
        socketOpen = true;
      });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reconfigure()).toHaveBeenLastCalledWith(reenteredSnapshot(), access, undefined);
      expect(getState('network.signalingHealth').status).toBe('recovered');
      expect(getManagedTimer(REBUILD_TIMER)).toBeNull();
      expect(fencedClose()).not.toHaveBeenCalled();
    });

    it('re-enters in place while hidden when the ticket and the socket work', async () => {
      await exhaustWithPage('hidden');
      admitReentry();
      heartbeat().mockRejectedValueOnce(EXPIRED());
      heartbeat().mockResolvedValue(proHeartbeat(reenteredSnapshot()));
      ticket().mockResolvedValue(signalingAccess(PRESENCE_REENTERED));
      connect().mockImplementation(async () => {
        socketOpen = true;
      });

      await vi.advanceTimersByTimeAsync(15_000);
      expect(enter()).toHaveBeenCalledOnce();
      expect(fencedClose()).not.toHaveBeenCalled();
      expect(sessionReset.scheduleDocumentReload).not.toHaveBeenCalled();
      expect(sessionReset.scheduleSessionReset).not.toHaveBeenCalled();
      expect(document.visibilityState).toBe('hidden');
      expect(getState('room.context').kind).toBe('pro');
      expect(socketOpen).toBe(true);
      expect(getState('network.signalingHealth').status).toBe('recovered');
      expect(getManagedTimer(REBUILD_TIMER)).toBeNull();

      const heartbeats = heartbeat().mock.calls.length;
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat().mock.calls.length).toBeGreaterThan(heartbeats);
      expect(lastHeartbeatPresence()).toBe(PRESENCE_REENTERED);
    });

    it('reports the lost channel when a heartbeat hears the lapse before the socket closes', async () => {
      await join();
      admitReentry();
      heartbeat().mockRejectedValueOnce(EXPIRED());
      heartbeat().mockResolvedValue(proHeartbeat(reenteredSnapshot()));
      ticket().mockResolvedValue(signalingAccess(PRESENCE_REENTERED));
      connect().mockImplementation(async () => {
        socketOpen = true;
      });
      expect(getState('network.signalingHealth').status).toBe('healthy');
      const statuses: string[] = [];
      const stopWatching = bus.on('state:network.signalingHealth', () =>
        statuses.push(getState('network.signalingHealth').status),
      );
      try {
        await vi.advanceTimersByTimeAsync(15_000);
      } finally {
        stopWatching();
      }
      expect(enter()).toHaveBeenCalledOnce();
      expect(connect()).toHaveBeenCalledOnce();
      // The chat tells of the messages it missed from exactly these changes.
      expect(statuses.slice(0, 2)).toEqual(['reconnecting', 'recovered']);
    });

    it('keeps the entry handling when the ticket answers that the session ended', async () => {
      await exhaustWithPage('hidden');
      admitReentry();
      heartbeat().mockRejectedValueOnce(EXPIRED());
      ticket().mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));

      await vi.advanceTimersByTimeAsync(15_000);
      // The entry committed, so its fenced close names the new presence.
      expect(fencedClose()).toHaveBeenCalledOnce();
      expect(fencedClose().mock.calls[0]?.[0]).toEqual({
        code: ROOM_CODE,
        expectedParticipantId: PARTICIPANT_ID,
        expectedPresenceIncarnationId: PRESENCE_REENTERED,
      });
      expect(sessionReset.scheduleDocumentReload).toHaveBeenCalledOnce();
      expect(getState('room.context').kind).toBe('standard');
    });
  });

  describe('an in-room re-entry whose entry gets no answer', () => {
    beforeEach(() => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
    });

    /** The next loop heartbeat hears the lapse, and the entry then fails each time. */
    async function lapseWithFailingEntry(failure: ProRoomApiError): Promise<void> {
      await join();
      vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockResolvedValue(
        reenteredSnapshot(),
      );
      heartbeat().mockRejectedValueOnce(EXPIRED());
      heartbeat().mockResolvedValue(proHeartbeat(reenteredSnapshot()));
      ticket().mockResolvedValue(signalingAccess(PRESENCE_REENTERED));
      connect().mockImplementation(async () => {
        socketOpen = true;
      });
      enter().mockRejectedValue(failure);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(enter()).toHaveBeenCalledTimes(1);
    }

    function expectRoomKept(): void {
      expect(getState('room.context')).toMatchObject({ kind: 'pro', roomId: ROOM_CODE });
      expect(sessionReset.scheduleDocumentReload).not.toHaveBeenCalled();
      expect(sessionReset.scheduleSessionReset).not.toHaveBeenCalled();
      expect(fencedClose()).not.toHaveBeenCalled();
    }

    it.each([
      ['no answer', NO_ANSWER()],
      ['the App gave up', APP_GAVE_UP()],
      ['maintenance unreadable', MAINTENANCE_UNREADABLE()],
    ])('keeps the room and tries again (%s)', async (_label, failure) => {
      await lapseWithFailingEntry(failure);
      expectRoomKept();
      expect(getState('network.signalingHealth').status).toBe('reconnecting');

      enter().mockResolvedValue(reenteredSnapshot());
      await vi.advanceTimersByTimeAsync(1_000);
      expect(enter()).toHaveBeenCalledTimes(2);
      expectRoomKept();
      expect(getState('network.signalingHealth').status).toBe('recovered');
      expect(getState('room.context').capabilities).toContain('playback.control');
      // Every try names the same entry, and none asks for a takeover.
      const [first, second] = enter().mock.calls.map((call) => call[1]);
      expect(first?.idempotencyKey).toEqual(expect.any(String));
      expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
      expect(second).not.toHaveProperty('takeover');

      await vi.advanceTimersByTimeAsync(15_000);
      expect(lastHeartbeatPresence()).toBe(PRESENCE_REENTERED);
    });

    it('publishes maintenance that refuses the re-entry until the room is entered again', async () => {
      await lapseWithFailingEntry(MAINTENANCE());
      expectRoomKept();
      expect(getState('network.proRoomMaintenance')).toBe(true);
      enter().mockResolvedValue(reenteredSnapshot());
      await vi.advanceTimersByTimeAsync(1_000);
      expect(enter()).toHaveBeenCalledTimes(2);
      expect(getState('network.proRoomMaintenance')).toBe(false);
    });

    it('backs off to 15 s and goes on trying, with Reconnect at hand', async () => {
      await lapseWithFailingEntry(NO_ANSWER());
      for (const wait of [1_000, 2_000, 4_000, 8_000]) await vi.advanceTimersByTimeAsync(wait);
      expect(enter()).toHaveBeenCalledTimes(5);
      expect(getState('network.signalingHealth').status).toBe('exhausted');
      await vi.advanceTimersByTimeAsync(14_999);
      expect(enter()).toHaveBeenCalledTimes(5);
      await vi.advanceTimersByTimeAsync(1 + 5 * 15_000);
      expect(enter()).toHaveBeenCalledTimes(11);
      expectRoomKept();

      enter().mockResolvedValue(reenteredSnapshot());
      expect(restartProRoomTransportRecovery()).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(enter()).toHaveBeenCalledTimes(12);
      expect(getState('network.signalingHealth').status).toBe('recovered');
      expectRoomKept();
    });

    it.each([
      ['online', () => window.dispatchEvent(new Event('online'))],
      ['a visible return', () => setVisibility('visible')],
    ])('tries at once on %s', async (_label, happen) => {
      await lapseWithFailingEntry(NO_ANSWER());
      for (const wait of [1_000, 2_000, 4_000, 8_000]) await vi.advanceTimersByTimeAsync(wait);
      enter().mockResolvedValue(reenteredSnapshot());
      happen();
      await vi.advanceTimersByTimeAsync(0);
      expect(enter()).toHaveBeenCalledTimes(6);
      expect(getState('network.signalingHealth').status).toBe('recovered');
      expectRoomKept();
    });

    it.each([
      ['the session ended', new ProRoomApiError('SESSION_REQUIRED', 401)],
      ['the room is full', new ProRoomApiError('ROOM_FULL', 409)],
      ['the App is too old', new ProRoomApiError('APP_UPDATE_REQUIRED', 426)],
    ])('ends the room when an answer says so: %s', async (_label, answer) => {
      await lapseWithFailingEntry(NO_ANSWER());
      enter().mockRejectedValue(answer);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(enter()).toHaveBeenCalledTimes(2);
      expect(sessionReset.scheduleDocumentReload).toHaveBeenCalledOnce();
      expect(getState('room.context').kind).toBe('standard');
      expect(getManagedTimer(HEARTBEAT_TIMER)).toBeNull();
    });

    it('yields to another tab that has the room', async () => {
      await lapseWithFailingEntry(NO_ANSWER());
      enter().mockRejectedValue(new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(enter()).toHaveBeenCalledTimes(2);
      expect(sessionReset.scheduleSessionReset).toHaveBeenCalledOnce();
      expect(sessionReset.scheduleDocumentReload).not.toHaveBeenCalled();
    });

    it('stops trying when the room is left', async () => {
      await lapseWithFailingEntry(NO_ANSWER());
      requestProRoomLeave();
      await vi.advanceTimersByTimeAsync(0);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(120_000);
      expect(enter()).toHaveBeenCalledTimes(1);
      expect(getState('room.context').kind).toBe('standard');
      expect(getState('network.signalingHealth').status).toBe('healthy');
      expect(sessionReset.scheduleDocumentReload).not.toHaveBeenCalled();
    });
  });

  describe('control channel recovery schedule', () => {
    it('adds up to 15 percent to each recovery wait', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.999_999);
      await join();
      ticket().mockRejectedValue(NO_ANSWER());
      socketOpen = false;
      expect(requestProRoomTransportRecovery()).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(ticket()).toHaveBeenCalledTimes(1);

      // 1 s plus 15 percent.
      await vi.advanceTimersByTimeAsync(1_100);
      expect(ticket()).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(50);
      expect(ticket()).toHaveBeenCalledTimes(2);
      // 2 s plus 15 percent.
      await vi.advanceTimersByTimeAsync(2_250);
      expect(ticket()).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(50);
      expect(ticket()).toHaveBeenCalledTimes(3);
    });

    it('keeps the slot a running recovery holds across a visible return', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      await join();
      ticket().mockRejectedValue(NO_ANSWER());
      socketOpen = false;
      expect(requestProRoomTransportRecovery()).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(ticket()).toHaveBeenCalledTimes(1);
      const pendingAttempt = getManagedTimer(HEARTBEAT_TIMER);
      expect(pendingAttempt).not.toBeNull();

      setVisibility('hidden');
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(0);
      // The return's own heartbeat ran beside it and left the recovery's next
      // attempt in the slot, so the budget still ends on its schedule.
      expect(getManagedTimer(HEARTBEAT_TIMER)).toBe(pendingAttempt);
      for (const wait of [1_000, 2_000, 4_000, 8_000]) await vi.advanceTimersByTimeAsync(wait);
      expect(getState('network.signalingHealth').status).toBe('exhausted');
      expect(getManagedTimer(HEARTBEAT_TIMER)).not.toBeNull();
    });

    it('clears and re-arms the ordinary loop on a visible return', async () => {
      await join();
      await vi.advanceTimersByTimeAsync(10_000);
      setVisibility('hidden');
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(0);
      // The return runs one heartbeat at once and the loop starts over from it.
      expect(heartbeat()).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(14_999);
      expect(heartbeat()).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);
      expect(heartbeat()).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps the presence on a visible return while a Sync still prepares its file', async () => {
    installProClockSnapshotMocks(serverClock);
    vi.spyOn(serverClock, 'isProRoomServerClockCalibrated').mockReturnValue(true);
    vi.spyOn(
      ServerProRoomNetworkBridge.prototype,
      'waitForFreshClockCalibration',
    ).mockResolvedValue(true);
    let preparations = 0;
    registerProPlaybackMediaEndpoint({
      // The Sync's own preparation never settles: its download is still running.
      prepare: (request) =>
        ++preparations > 1
          ? new Promise(() => {})
          : Promise.resolve({
              status: 'ready',
              authority: request.authority,
              queueItemId: request.queueItemId,
              mediaKind: 'youtube',
              durationSeconds: 240,
              youtubeSubIndex: request.youtubeSubIndex ?? null,
              youtubeVideoId: request.youtubeVideoId ?? null,
            }),
      commit: async (request) => ({ status: 'applied', authority: request.authority }),
    });
    try {
      await join();
      const room = snapshotWithOneVideo();
      heartbeat().mockResolvedValue(
        proHeartbeat({
          ...room,
          currentQueueItemId: QUEUE_ITEM_ID,
          playback: {
            ...room.playback,
            revision: 1,
            state: 'playing',
            queueItemId: QUEUE_ITEM_ID,
            youtubeVideoId: 'dQw4w9WgXcQ',
            youtubeSubIndex: 0,
            updatedAtMs: Date.now() - 5_000,
          },
        }),
      );
      await vi.advanceTimersByTimeAsync(20_000);
      expect(preparations).toBe(1);
      requestActiveProRoomPlaybackReconciliation().catch(() => undefined);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(preparations).toBe(2);
      heartbeat().mockClear();

      setVisibility('hidden');
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(0);
      // The return's repair waits behind the Sync; one heartbeat does not.
      expect(heartbeat()).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(PRESENCE_TTL_MS);
      expect(heartbeat()).toHaveBeenCalledTimes(4);
      expect(preparations).toBe(2);
    } finally {
      registerProPlaybackMediaEndpoint(null);
    }
  });

  describe('heartbeats that answer a realtime invalidation', () => {
    it.each(['pro-presence-snapshot', 'pro-room-invalidated'] as const)(
      'waits a random 0 to 3 s before the heartbeat that answers %s',
      async (type) => {
        // 0.5 draws 1.5 s.
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        await join();
        acceptProRoomRealtimeFrameForTests(serverFrame(type));
        await vi.advanceTimersByTimeAsync(0);
        expect(heartbeat()).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1_499);
        expect(heartbeat()).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(heartbeat()).toHaveBeenCalledOnce();

        // The loop then runs 15 s after that heartbeat, not on its old phase.
        await vi.advanceTimersByTimeAsync(14_999);
        expect(heartbeat()).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(1);
        expect(heartbeat()).toHaveBeenCalledTimes(2);
      },
    );

    it('never waits longer than 3 s', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.999_999);
      await join();
      acceptProRoomRealtimeFrameForTests(serverFrame('pro-presence-snapshot'));
      await vi.advanceTimersByTimeAsync(2_990);
      expect(heartbeat()).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10);
      expect(heartbeat()).toHaveBeenCalledOnce();
    });

    it('answers several invalidations in one wait with one heartbeat', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      acceptProRoomRealtimeFrameForTests(serverFrame('pro-presence-snapshot'));
      await vi.advanceTimersByTimeAsync(1_000);
      acceptProRoomRealtimeFrameForTests(serverFrame('pro-room-invalidated'));
      await vi.advanceTimersByTimeAsync(500);
      expect(heartbeat()).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(heartbeat()).toHaveBeenCalledOnce();
    });

    it('lets a heartbeat that starts during the wait answer the invalidation', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      await vi.advanceTimersByTimeAsync(14_000);
      acceptProRoomRealtimeFrameForTests(serverFrame('pro-presence-snapshot'));
      // The ordinary heartbeat at 15 s starts after the invalidation arrived.
      await vi.advanceTimersByTimeAsync(1_000);
      expect(heartbeat()).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(heartbeat()).toHaveBeenCalledOnce();
    });

    it('still forces a fresh heartbeat after one that was already running', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      let answer!: (value: ProRoomHeartbeat) => void;
      heartbeat().mockImplementationOnce(
        () => new Promise<ProRoomHeartbeat>((resolve) => (answer = resolve)),
      );
      await vi.advanceTimersByTimeAsync(15_000);
      expect(heartbeat()).toHaveBeenCalledOnce();

      // The invalidation arrives while that older request is still open.
      acceptProRoomRealtimeFrameForTests(serverFrame('pro-presence-snapshot'));
      await vi.advanceTimersByTimeAsync(1_500);
      expect(heartbeat()).toHaveBeenCalledOnce();
      answer(proHeartbeat(snapshot()));
      await vi.advanceTimersByTimeAsync(0);
      expect(heartbeat()).toHaveBeenCalledTimes(2);
    });

    it('drops a waiting invalidation heartbeat when the room is left', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await join();
      acceptProRoomRealtimeFrameForTests(serverFrame('pro-presence-snapshot'));
      requestProRoomLeave();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(heartbeat()).not.toHaveBeenCalled();
    });
  });
});
