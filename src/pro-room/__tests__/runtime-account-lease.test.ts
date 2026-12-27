/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as accountApi from '../../account/api.ts';
import {
  applyAccountSession,
  getAccountSnapshot,
  setAccountAnonymous,
} from '../../account/state.ts';
import { bus } from '../../core/events.ts';
import { createDefaultRoomEffectsState } from '../../core/room-effects.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { hasRoomCapability, roomCapabilityStatus } from '../../rooms/authority.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { t } from '../../i18n/index.ts';
import * as navigation from '../../core/navigation.ts';
import * as sessionReset from '../../core/session-reset.ts';
import { ProRoomApiClient, ProRoomApiError, type ProRoomSignalingAccess } from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  capabilitiesForProRoomRole,
  type ProRoomSnapshot,
  type ProRoomSystemAudioState,
} from '../contracts.ts';
import { requestProRoomLeave, requestProRoomSignalingEpochAdvance } from '../lifecycle-hook.ts';
import {
  captureProRoomMediaHookSession,
  handleProRoomFiles,
  isProRoomMediaHookSessionCurrent,
} from '../media-hooks.ts';
import { ProRoomMediaTransfer, type ProRoomMediaUploadResult } from '../media-transfer.ts';
import * as serverClock from '../network-bridge.ts';
import { ServerProRoomNetworkBridge } from '../network-bridge.ts';
import { ProRoomPlaylistStateManager } from '../playlist-state-manager.ts';
import { joinProRoom } from '../runtime.ts';
// Frames reach the runtime with the RO-29 invalidation spread drawn at 0.
import { acceptProRoomFrameWithoutSpread as acceptProRoomRealtimeFrameForTests } from './__helpers__/pro-invalidation-spread.ts';
import { idleProSystemAudio, proHeartbeat } from './__helpers__/pro-heartbeat.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';

const ROOM_CODE = '000001';
const PARTICIPANT_ID = 'participant_lease_1';
const PRESENCE_ID = 'presence_lease_1';

function snapshot(presenceIncarnationId = PRESENCE_ID): ProRoomSnapshot {
  return proSnapshot({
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
          participantId: PARTICIPANT_ID,
          memberId: 'member_lease_0001',
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Minsu',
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
      memberId: 'member_lease_0001',
      memberDisplayNumber: 0,
      isAuthenticated: true,
      participantId: PARTICIPANT_ID,
      presenceIncarnationId,
      displayName: 'Minsu',
      role: 'owner',
      capabilities: [...capabilitiesForProRoomRole('owner')],
    },
    administrators: [
      {
        memberId: 'member_lease_0001',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Minsu',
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

function signalingAccess(presenceIncarnationId = PRESENCE_ID): ProRoomSignalingAccess {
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

function detachedSnapshot(): ProRoomSnapshot {
  const initial = snapshot();
  const participant = initial.presence.participants[0]!;
  return {
    ...initial,
    revision: 2,
    presence: {
      ...initial.presence,
      revision: 2,
      participants: [
        {
          ...participant,
          memberId: 'member_anonymous_lease_1',
          memberDisplayNumber: 1,
          isAuthenticated: false,
          displayName: 'Peer 1',
          role: 'member',
          capabilities: [],
        },
      ],
    },
    viewer: {
      ...initial.viewer!,
      memberId: 'member_anonymous_lease_1',
      memberDisplayNumber: 1,
      isAuthenticated: false,
      displayName: 'Peer 1',
      role: 'member',
      capabilities: [],
    },
    administrators: initial.administrators.map((administrator) => ({
      ...administrator,
      onlineDeviceCount: 0,
    })),
  };
}

function switchedAccountSnapshot(
  displayName = 'Jisu',
  memberId = 'member_lease_0002',
  revision = 3,
): ProRoomSnapshot {
  const initial = snapshot();
  return {
    ...initial,
    revision,
    presence: {
      ...initial.presence,
      revision,
      participants: initial.presence.participants.map((participant) => ({
        ...participant,
        memberId,
        displayName,
      })),
    },
    viewer: {
      ...initial.viewer!,
      memberId,
      displayName,
    },
    administrators: initial.administrators.map((administrator) => ({
      ...administrator,
      memberId,
      displayName,
    })),
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('PRO runtime account identity lease', { concurrent: false }, () => {
  let visibilityDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    resetState();
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Minsu', profileComplete: true },
      statsScope: 's'.repeat(43),
    });
    visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');

    const initial = snapshot();
    vi.spyOn(ProRoomApiClient.prototype, 'createSession').mockResolvedValue(initial);
    vi.spyOn(ProRoomApiClient.prototype, 'createSignalingTicket').mockResolvedValue(
      signalingAccess(),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'heartbeat').mockResolvedValue(proHeartbeat(initial));
    vi.spyOn(ProRoomApiClient.prototype, 'attachCurrentAccount').mockResolvedValue(initial);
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
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'reconfigure').mockResolvedValue(undefined);
    vi.spyOn(ServerProRoomNetworkBridge.prototype, 'disconnect').mockImplementation(() => {});
  });

  afterEach(async () => {
    const closeSession = vi.mocked(ProRoomApiClient.prototype.closeSessionFenced);
    const closeCallsBeforeLeave = closeSession.mock.calls.length;
    const hadActiveSession = getState('room.context').kind === 'pro';
    requestProRoomLeave();
    if (hadActiveSession) {
      await vi.waitFor(() =>
        expect(closeSession.mock.calls.length).toBeGreaterThan(closeCallsBeforeLeave),
      );
    }
    clearAllManagedTimers();
    setAccountAnonymous();
    if (visibilityDescriptor) {
      Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
    }
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('re-enters expired presence without takeover and restores only the new signed context', async () => {
    const reset = vi.spyOn(sessionReset, 'scheduleSessionReset').mockReturnValue(null);
    const recovered = snapshot('presence_recovered_1');
    const entered = deferred<ProRoomSnapshot>();
    const enter = vi
      .spyOn(ProRoomApiClient.prototype, 'enterPresence')
      .mockReturnValue(entered.promise);
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(0);
    vi.mocked(ProRoomApiClient.prototype.heartbeat)
      .mockRejectedValueOnce(new ProRoomApiError('PRESENCE_EXPIRED', 409))
      .mockResolvedValue(proHeartbeat(recovered));
    vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockResolvedValue(recovered);
    vi.mocked(ProRoomApiClient.prototype.createSignalingTicket).mockResolvedValue(
      signalingAccess('presence_recovered_1'),
    );
    await vi.advanceTimersByTimeAsync(15_000);
    expect(enter).toHaveBeenCalledOnce();
    expect(enter.mock.calls[0]?.[1]).not.toHaveProperty('takeover');
    expect(getState('room.context').capabilities).toEqual([]);
    expect(roomCapabilityStatus('asset.upload')).toBe('pending');
    entered.resolve(recovered);
    await vi.advanceTimersByTimeAsync(0);
    expect(getState('room.context').kind).toBe('pro');
    expect(reset).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(ProRoomApiClient.prototype.heartbeat).toHaveBeenCalledTimes(4);
  });

  it('keeps a real replacement tab protected when expired-presence re-entry loses the race', async () => {
    const reset = vi.spyOn(sessionReset, 'scheduleSessionReset').mockReturnValue(null);
    const enter = vi
      .spyOn(ProRoomApiClient.prototype, 'enterPresence')
      .mockRejectedValue(new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(0);
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockRejectedValue(
      new ProRoomApiError('PRESENCE_EXPIRED', 409),
    );
    await vi.advanceTimersByTimeAsync(15_000);
    expect(enter).toHaveBeenCalledOnce();
    expect(enter.mock.calls[0]?.[1]).not.toHaveProperty('takeover');
    expect(getState('room.context').kind).not.toBe('pro');
    expect(reset).toHaveBeenCalledOnce();
    // The request navigates home through the replace sink (navigation.ts).
    const request = reset.mock.calls[0]?.[1];
    if (!request || typeof request === 'function') throw new Error('expected a navigation request');
    const home = vi.spyOn(navigation, 'navigateToAppHome').mockImplementation(() => {});
    request.navigate();
    expect(home).toHaveBeenCalledOnce();
  });

  it('does not recover or navigate an expired presence after explicit leave cancels re-entry', async () => {
    const reset = vi.spyOn(sessionReset, 'scheduleSessionReset').mockReturnValue(null);
    const entered = deferred<ProRoomSnapshot>();
    const enter = vi
      .spyOn(ProRoomApiClient.prototype, 'enterPresence')
      .mockReturnValue(entered.promise);
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(0);
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockRejectedValue(
      new ProRoomApiError('PRESENCE_EXPIRED', 409),
    );
    await vi.advanceTimersByTimeAsync(15_000);
    expect(enter).toHaveBeenCalledOnce();
    requestProRoomLeave();
    entered.resolve(snapshot('late_recovered_presence'));
    await vi.advanceTimersByTimeAsync(0);
    expect(getState('room.context').kind).not.toBe('pro');
    expect(reset).not.toHaveBeenCalled();
  });

  it.each(['leave', 'replacement', 'replacement-after-error'] as const)(
    'discards an expired-presence playlist completion after %s',
    async (action) => {
      const reset = vi.spyOn(sessionReset, 'scheduleSessionReset').mockReturnValue(null);
      const recovered = snapshot('presence_recovered_pending_playlist');
      const next = snapshot('presence_successor_after_recovery');
      let complete!: () => void;
      let fail!: (error: Error) => void;
      const pending = new Promise<ProRoomSnapshot>((resolve, reject) => {
        complete = () => resolve(recovered);
        fail = reject;
      });
      const acceptSnapshot = ProRoomPlaylistStateManager.prototype.acceptSnapshot;
      const accept = vi
        .spyOn(ProRoomPlaylistStateManager.prototype, 'acceptSnapshot')
        .mockImplementation(function (this: ProRoomPlaylistStateManager, incoming) {
          return incoming.viewer?.presenceIncarnationId === recovered.viewer?.presenceIncarnationId
            ? pending
            : acceptSnapshot.call(this, incoming);
        });
      vi.spyOn(ProRoomApiClient.prototype, 'enterPresence').mockResolvedValue(recovered);
      await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      await vi.advanceTimersByTimeAsync(0);
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockRejectedValue(
        new ProRoomApiError('PRESENCE_EXPIRED', 409),
      );
      vi.mocked(ProRoomApiClient.prototype.createSignalingTicket).mockResolvedValue(
        signalingAccess(recovered.viewer!.presenceIncarnationId),
      );
      await vi.advanceTimersByTimeAsync(15_000);
      expect(
        accept.mock.calls.some(
          ([incoming]) =>
            incoming.viewer?.presenceIncarnationId === recovered.viewer?.presenceIncarnationId,
        ),
      ).toBe(true);
      requestProRoomLeave();
      if (action !== 'leave') {
        vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValue(next);
        vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(next));
        vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockResolvedValue(next);
        vi.mocked(ProRoomApiClient.prototype.createSignalingTicket).mockResolvedValue(
          signalingAccess(next.viewer!.presenceIncarnationId),
        );
        await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      }
      await vi.advanceTimersByTimeAsync(0);
      const closeCalls = vi.mocked(ProRoomApiClient.prototype.closeSessionFenced).mock.calls.length;
      const heartbeatCalls = vi.mocked(ProRoomApiClient.prototype.heartbeat).mock.calls.length;
      if (action === 'replacement-after-error') fail(new Error('old playlist projection failed'));
      else complete();
      await vi.advanceTimersByTimeAsync(0);
      expect(reset).not.toHaveBeenCalled();
      expect(ProRoomApiClient.prototype.closeSessionFenced).toHaveBeenCalledTimes(closeCalls);
      expect(ProRoomApiClient.prototype.heartbeat).toHaveBeenCalledTimes(heartbeatCalls);
      if (action === 'leave') {
        expect(getState('room.context').kind).not.toBe('pro');
        await vi.advanceTimersByTimeAsync(15_000);
        expect(ProRoomApiClient.prototype.heartbeat).toHaveBeenCalledTimes(heartbeatCalls);
      } else {
        expect(getState('room.context').kind).toBe('pro');
        await vi.advanceTimersByTimeAsync(15_000);
        expect(ProRoomApiClient.prototype.heartbeat).toHaveBeenCalledTimes(heartbeatCalls + 1);
      }
    },
  );

  it('renews at 60 seconds, refreshes on visibility, and fails account authority closed', async () => {
    const sessionRead = deferred<accountApi.AccountSessionResponse>();
    const readSession = vi
      .spyOn(accountApi, 'getAccountSession')
      .mockReturnValue(sessionRead.promise);
    const detach = vi
      .spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount')
      .mockResolvedValue({ ok: true, detached: true, snapshot: detachedSnapshot() });
    const renew = vi
      .spyOn(ProRoomApiClient.prototype, 'renewCurrentAccountLease')
      .mockResolvedValueOnce({ leaseExpiresAtMs: Date.now() + 120_000 })
      .mockRejectedValueOnce(new ProRoomApiError('ACCOUNT_SESSION_REQUIRED', 401));
    const lifecycleStartedAtMs = Date.now();
    const advanceTo = async (elapsedMs: number) => {
      const remainingMs = elapsedMs - (Date.now() - lifecycleStartedAtMs);
      expect(remainingMs).toBeGreaterThanOrEqual(0);
      await vi.advanceTimersByTimeAsync(remainingMs);
    };

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await Promise.resolve();
    expect(ProRoomApiClient.prototype.attachCurrentAccount).toHaveBeenCalledOnce();
    // The App cookie can already identify a successor while this room still
    // projects its predecessor. Keep account-derived authority closed until
    // the exact signed attach has completed its channel/playlist acceptance.
    expect(getState('room.context').capabilities).toEqual([]);
    expect(roomCapabilityStatus('asset.upload')).toBe('pending');
    await vi.waitFor(() => expect(getState('room.context').capabilities).toContain('queue.mutate'));
    expect(roomCapabilityStatus('asset.upload')).toBe('granted');

    await advanceTo(59_999);
    expect(renew).not.toHaveBeenCalled();
    await advanceTo(60_000);
    expect(renew).toHaveBeenCalledTimes(1);
    expect(renew).toHaveBeenLastCalledWith(ROOM_CODE);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));

    await vi.waitFor(() => expect(renew).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(getState('room.context').capabilities).toEqual([]));
    expect(roomCapabilityStatus('asset.upload')).toBe('denied');
    expect(detach).not.toHaveBeenCalled();
    // The header stops showing the nickname of a login that is over, and the
    // room is left as by any other sign-out.
    sessionRead.resolve({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    await vi.waitFor(() => expect(detach).toHaveBeenCalledOnce());
    expect(readSession).toHaveBeenCalledOnce();
  });

  it('gives account authority back on the next renewal when the refused login still lives', async () => {
    vi.spyOn(accountApi, 'getAccountSession').mockResolvedValue({
      configured: true,
      authenticated: true,
      account: { nickname: 'Minsu', profileComplete: true },
      statsScope: 's'.repeat(43),
    });
    const renew = vi
      .spyOn(ProRoomApiClient.prototype, 'renewCurrentAccountLease')
      .mockRejectedValueOnce(new ProRoomApiError('ACCOUNT_SESSION_REQUIRED', 401));

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() => expect(getState('room.context').capabilities).toContain('queue.mutate'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(renew).toHaveBeenCalledOnce();
    expect(getState('room.context').capabilities).toEqual([]);
    expect(getAccountSnapshot().status).toBe('authenticated');

    // The screen stayed on the whole time: no visibility change asks again.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(renew).toHaveBeenCalledTimes(2);
    expect(getState('room.context').capabilities).toContain('queue.mutate');
    expect(roomCapabilityStatus('asset.upload')).toBe('granted');
  });

  it.each([
    ['fast', -300_000],
    ['slow', 300_000],
  ])(
    'renews once a minute and retries a failure soon on a device whose clock is 5 minutes %s',
    async (_clock, serverOffsetMs) => {
      vi.spyOn(serverClock, 'getProRoomServerNow').mockImplementation(
        () => Date.now() + serverOffsetMs,
      );
      const renew = vi
        .spyOn(ProRoomApiClient.prototype, 'renewCurrentAccountLease')
        .mockImplementation(async () => ({
          leaseExpiresAtMs: Date.now() + serverOffsetMs + 120_000,
        }));
      const joinedAtMs = Date.now();
      await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      const advanceTo = (elapsedMs: number) =>
        vi.advanceTimersByTimeAsync(elapsedMs - (Date.now() - joinedAtMs));

      await advanceTo(300_000);
      expect(renew).toHaveBeenCalledTimes(5);

      renew.mockRejectedValueOnce(new Error('temporary network failure'));
      await advanceTo(360_000);
      expect(renew).toHaveBeenCalledTimes(6);
      await advanceTo(365_000);
      expect(renew).toHaveBeenCalledTimes(7);

      // The server keeps a lease that has more than a minute left as it is.
      renew.mockImplementationOnce(async () => ({
        leaseExpiresAtMs: Date.now() + serverOffsetMs + 70_000,
      }));
      await advanceTo(425_000);
      expect(renew).toHaveBeenCalledTimes(8);
      await advanceTo(435_000);
      expect(renew).toHaveBeenCalledTimes(9);
    },
  );

  it('does not let unchanged account-session focus publications starve renewal', async () => {
    const renew = vi.mocked(ProRoomApiClient.prototype.renewCurrentAccountLease);
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    const lifecycleStartedAtMs = Date.now();
    const advanceTo = async (elapsedMs: number) => {
      const remainingMs = elapsedMs - (Date.now() - lifecycleStartedAtMs);
      expect(remainingMs).toBeGreaterThanOrEqual(0);
      await vi.advanceTimersByTimeAsync(remainingMs);
    };
    const republishUnchangedSession = () =>
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: 's'.repeat(43),
      });

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() => expect(attach).toHaveBeenCalledOnce());
    renew.mockClear();

    await advanceTo(30_000);
    republishUnchangedSession();
    await advanceTo(50_000);
    republishUnchangedSession();
    await advanceTo(59_999);

    expect(renew).not.toHaveBeenCalled();
    expect(attach).toHaveBeenCalledOnce();

    await advanceTo(60_000);
    await vi.waitFor(() => expect(renew).toHaveBeenCalledOnce());
    expect(attach).toHaveBeenCalledOnce();
  });

  it('keeps an in-flight renewal across identical publications but reacts to a new session fence', async () => {
    const pendingRenewal = deferred<{ leaseExpiresAtMs: number }>();
    const renew = vi.mocked(ProRoomApiClient.prototype.renewCurrentAccountLease);
    renew.mockReturnValueOnce(pendingRenewal.promise);
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    const lifecycleStartedAtMs = Date.now();
    const advanceTo = async (elapsedMs: number) => {
      const remainingMs = elapsedMs - (Date.now() - lifecycleStartedAtMs);
      expect(remainingMs).toBeGreaterThanOrEqual(0);
      await vi.advanceTimersByTimeAsync(remainingMs);
    };
    const publishSession = (statsScope: string) =>
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope,
      });

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() => expect(attach).toHaveBeenCalledOnce());
    await advanceTo(60_000);
    expect(renew).toHaveBeenCalledOnce();

    publishSession('s'.repeat(43));
    pendingRenewal.resolve({ leaseExpiresAtMs: Date.now() + 90_000 });
    await Promise.resolve();
    await Promise.resolve();

    // The accepted server expiry schedules the next pass 30 seconds later. If
    // the unchanged publish had invalidated the flight, it would slip to 60s.
    await advanceTo(89_999);
    expect(renew).toHaveBeenCalledOnce();
    await advanceTo(90_000);
    await vi.waitFor(() => expect(renew).toHaveBeenCalledTimes(2));

    publishSession('t'.repeat(43));
    await vi.waitFor(() => expect(attach).toHaveBeenCalledTimes(2));
  });

  it('does not gate room entry on optional initial adjunct reads', async () => {
    vi.mocked(ProRoomApiClient.prototype.getSettingsSync).mockReturnValue(
      new Promise<never>(() => undefined),
    );
    vi.mocked(ProRoomApiClient.prototype.getQueueMode).mockReturnValue(
      new Promise<never>(() => undefined),
    );

    await expect(joinProRoom({ code: ROOM_CODE, pin: '12345678' })).resolves.toMatchObject({
      roomCode: ROOM_CODE,
    });

    expect(ProRoomApiClient.prototype.getSettingsSync).toHaveBeenCalledWith(
      ROOM_CODE,
      expect.any(AbortSignal),
    );
    expect(ProRoomApiClient.prototype.getQueueMode).toHaveBeenCalledWith(
      ROOM_CODE,
      expect.any(AbortSignal),
    );
    expect(getState('network.isConnecting')).toBe(false);
  });

  it('reads system audio from every heartbeat instead of a periodic safety read', async () => {
    const refresh = vi.mocked(ProRoomApiClient.prototype.getSystemAudioState);
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    const heartbeatsAfterJoin = heartbeat.mock.calls.length;

    // Each 15-second heartbeat carries the state, so an idle room issues no
    // separate system-audio read however long it stays open.
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(refresh).toHaveBeenCalledOnce();
    expect(heartbeat.mock.calls.length).toBeGreaterThanOrEqual(heartbeatsAfterJoin + 20);

    acceptProRoomRealtimeFrameForTests({
      type: 'pro-server-event',
      version: 1,
      roomCode: ROOM_CODE,
      coordinatorEpoch: 1,
      event: { type: 'system-audio-invalidated', generation: 1 },
    });
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));

    // No PRO Worker since 2fa55871 (2026-08-19) carries the generation on the
    // generic room invalidation, so the App ignores it there: that frame reads
    // the room through one heartbeat and does not read system audio again.
    const heartbeatsBeforeRoomInvalidation = heartbeat.mock.calls.length;
    acceptProRoomRealtimeFrameForTests({
      type: 'pro-server-event',
      version: 1,
      roomCode: ROOM_CODE,
      coordinatorEpoch: 1,
      event: { type: 'pro-room-invalidated', systemAudioGeneration: 1 },
    });
    await vi.waitFor(() =>
      expect(heartbeat.mock.calls.length).toBeGreaterThan(heartbeatsBeforeRoomInvalidation),
    );
    expect(refresh).toHaveBeenCalledTimes(2);

    // An invalidation read schedules nothing after it.
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('queues a fresh authenticated read when invalidation races the initial system-audio read', async () => {
    const staleRead = deferred<ProRoomSystemAudioState>();
    const refresh = vi.mocked(ProRoomApiClient.prototype.getSystemAudioState);
    refresh.mockReturnValueOnce(staleRead.promise).mockResolvedValueOnce({
      generation: 1,
      status: 'idle',
      ownerParticipantId: null,
      claimExpiresAt: null,
      liveExpiresAt: null,
      publication: null,
    });

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());

    acceptProRoomRealtimeFrameForTests({
      type: 'pro-server-event',
      version: 1,
      roomCode: ROOM_CODE,
      coordinatorEpoch: 1,
      event: { type: 'system-audio-invalidated', generation: 1 },
    });
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledOnce();

    staleRead.resolve({
      generation: 0,
      status: 'idle',
      ownerParticipantId: null,
      claimExpiresAt: null,
      liveExpiresAt: null,
      publication: null,
    });
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  });

  it('applies a share end from the next heartbeat when its invalidation is lost', async () => {
    const refresh = vi.mocked(ProRoomApiClient.prototype.getSystemAudioState);
    refresh.mockResolvedValue({
      generation: 1,
      status: 'preparing',
      ownerParticipantId: 'participant_remote_audio',
      claimExpiresAt: Date.now() + 20_000,
      liveExpiresAt: null,
      publication: null,
    });
    const phases: string[] = [];
    const unsubscribe = bus.on('pro-system-audio:state-changed', (view) => {
      phases.push(view.phase);
    });
    try {
      await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      await vi.waitFor(() => expect(phases.at(-1)).toBe('preparing'));

      // The claim expired on the server; the realtime invalidation never
      // arrived. The next ordinary heartbeat carries the fenced idle state.
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
        proHeartbeat(snapshot(), idleProSystemAudio(2)),
      );
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.waitFor(() => expect(phases.at(-1)).toBe('idle'));
      expect(refresh).toHaveBeenCalledOnce();
    } finally {
      unsubscribe();
    }
  });

  it('keeps applying heartbeat system audio while its control channel is rebuilt', async () => {
    const refresh = vi.mocked(ProRoomApiClient.prototype.getSystemAudioState);
    const phases: string[] = [];
    const unsubscribe = bus.on('pro-system-audio:state-changed', (view) => {
      phases.push(view.phase);
    });
    try {
      await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
      // A new ticket for the same room incarnation keeps failing to install.
      vi.mocked(ServerProRoomNetworkBridge.prototype.reconfigure).mockRejectedValue(
        new Error('SOCKET_OPEN_FAILED'),
      );
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(
        proHeartbeat(snapshot(), {
          generation: 1,
          status: 'preparing',
          ownerParticipantId: 'participant_remote_audio',
          claimExpiresAt: Date.now() + 60_000,
          liveExpiresAt: null,
          publication: null,
        }),
      );
      requestProRoomSignalingEpochAdvance();
      await vi.waitFor(() => expect(phases.at(-1)).toBe('preparing'));
      expect(refresh).toHaveBeenCalledOnce();
    } finally {
      unsubscribe();
    }
  });

  it('publishes unchanged heartbeat directories zero times and real changes once', async () => {
    const permissions = {
      'media.add': true,
      'playback.control': true,
      'members.kick': true,
      'chat.notice': true,
    } as const;
    const initial: ProRoomSnapshot = {
      ...snapshot(),
      administrators: [
        {
          memberId: 'member_lease_0001',
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Minsu',
          role: 'owner',
          permissions,
          inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
          onlineDeviceCount: 1,
        },
      ],
    };
    const changed: ProRoomSnapshot = {
      ...initial,
      revision: 2,
      administrators: [
        ...initial.administrators!,
        {
          memberId: 'member_lease_0002',
          memberDisplayNumber: 1,
          isAuthenticated: true,
          displayName: 'Jisu',
          role: 'controller',
          permissions: { ...permissions, 'chat.notice': false },
          inheritedPermissions: [],
          onlineDeviceCount: 0,
        },
      ],
    };
    vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValueOnce(initial);
    vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockResolvedValue(initial);
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(initial));
    const administratorEvents: ProRoomSnapshot['administrators'][] = [];
    let deviceEventCount = 0;
    const unsubscribeAdministrators = bus.on('pro-room:administrators-updated', (administrators) =>
      administratorEvents.push(administrators),
    );
    const unsubscribeDevices = bus.on('network:device-list-update', () => {
      deviceEventCount += 1;
    });

    try {
      await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      await vi.waitFor(() => expect(administratorEvents).toHaveLength(1));
      expect(deviceEventCount).toBe(1);

      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockClear();
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.waitFor(() => expect(ProRoomApiClient.prototype.heartbeat).toHaveBeenCalledOnce());
      expect(administratorEvents).toHaveLength(1);
      expect(deviceEventCount).toBe(1);

      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(changed));
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.waitFor(() => expect(ProRoomApiClient.prototype.heartbeat).toHaveBeenCalledTimes(2));
      expect(administratorEvents).toHaveLength(2);
      expect(administratorEvents[1]).toEqual(changed.administrators);
      expect(deviceEventCount).toBe(2);
    } finally {
      unsubscribeAdministrators();
      unsubscribeDevices();
    }
  });

  it('keeps a one-shot anonymous administrator grant after redundant account reconciliation', async () => {
    setAccountAnonymous(true);
    const initial = snapshot();
    const permissions = {
      'media.add': true,
      'playback.control': true,
      'members.kick': true,
      'chat.notice': true,
    } as const;
    const memberId = 'member_anonymous_0002';
    const capabilities = [
      'effects.control',
      'queue.mutate',
      'playback.control',
      'asset.upload',
      'members.manage',
    ] as const;
    const delegated: ProRoomSnapshot = {
      ...initial,
      administrators: [
        {
          memberId: initial.viewer!.memberId,
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Owner',
          role: 'owner',
          permissions,
          inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
          onlineDeviceCount: 0,
        },
        {
          memberId,
          memberDisplayNumber: 2,
          isAuthenticated: false,
          displayName: 'Peer 2',
          role: 'controller',
          permissions,
          inheritedPermissions: [],
          onlineDeviceCount: 1,
        },
      ],
      presence: {
        ...initial.presence,
        participants: [
          {
            ...initial.presence.participants[0]!,
            memberId,
            memberDisplayNumber: 2,
            isAuthenticated: false,
            displayName: 'Peer 2',
            role: 'controller',
            capabilities: [...capabilities],
          },
        ],
      },
      viewer: {
        ...initial.viewer!,
        memberId,
        memberDisplayNumber: 2,
        isAuthenticated: false,
        displayName: 'Peer 2',
        role: 'controller',
        capabilities: [...capabilities],
      },
    };
    vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValueOnce(delegated);
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(delegated));
    const detach = vi
      .spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount')
      .mockResolvedValue({ ok: true, detached: true, snapshot: delegated });

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await Promise.resolve();

    expect(detach).not.toHaveBeenCalled();
    expect(getState('room.context').capabilities).toEqual(
      expect.arrayContaining(['media.add', 'playback.control', 'asset.upload', 'members.manage']),
    );
  });

  it('projects a detached Peer identity before signaling reconfiguration can echo the old nickname', async () => {
    const detached = detachedSnapshot();
    vi.spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount').mockResolvedValue({
      ok: true,
      detached: true,
      snapshot: detached,
    });

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() =>
      expect(ProRoomApiClient.prototype.attachCurrentAccount).toHaveBeenCalledOnce(),
    );
    setState('network.myDeviceLabel', 'Minsu');
    vi.mocked(ServerProRoomNetworkBridge.prototype.reconfigure).mockImplementationOnce(async () => {
      // SessionController commits the authoritative snapshot before it awaits
      // the replacement signaling channel. The local heartbeat label must
      // already match that snapshot inside this former race window.
      expect(getState('network.myDeviceLabel')).toBe('Peer 1');
    });

    setAccountAnonymous(true);

    await vi.waitFor(() =>
      expect(ProRoomApiClient.prototype.detachCurrentAccount).toHaveBeenCalledOnce(),
    );
    await vi.waitFor(() => expect(getState('network.myDeviceLabel')).toBe('Peer 1'));
    expect(getState('network.myMemberAuthenticated')).toBe(false);
    expect(getState('network.myMemberId')).toBe('member_anonymous_lease_1');
    expect(getState('network.lastKnownDeviceList')).toEqual([
      expect.objectContaining({
        id: PARTICIPANT_ID,
        label: 'Peer 1',
        memberId: 'member_anonymous_lease_1',
      }),
    ]);
  });

  it('fails closed and re-enters anonymously without takeover after an expired-presence detach', async () => {
    const detached = detachedSnapshot();
    const recovered: ProRoomSnapshot = {
      ...detached,
      revision: 3,
      presence: {
        ...detached.presence,
        revision: 3,
        participants: [
          {
            ...detached.presence.participants[0]!,
            participantId: 'participant_lease_2',
          },
        ],
      },
      viewer: {
        ...detached.viewer!,
        participantId: 'participant_lease_2',
        presenceIncarnationId: 'presence_lease_2',
      },
    };
    vi.spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount').mockResolvedValue({
      ok: true,
      detached: true,
      snapshot: null,
    });
    let finishEnter!: (snapshot: ProRoomSnapshot) => void;
    const enter = vi.spyOn(ProRoomApiClient.prototype, 'enterPresence').mockImplementationOnce(
      () =>
        new Promise<ProRoomSnapshot>((resolve) => {
          finishEnter = resolve;
        }),
    );

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() =>
      expect(ProRoomApiClient.prototype.attachCurrentAccount).toHaveBeenCalledOnce(),
    );
    vi.mocked(ProRoomApiClient.prototype.createSignalingTicket).mockResolvedValueOnce({
      ...signalingAccess(),
      presenceIncarnationId: 'presence_lease_2',
      ticketSequence: 2,
    });

    setState('setup.sessionStarted', true);
    setAccountAnonymous(true);
    await vi.waitFor(() => expect(enter).toHaveBeenCalledOnce());
    // The lapsed presence had no channel; the chat learns of the gap from this.
    expect(getState('network.signalingHealth').status).toBe('reconnecting');
    expect(getState('room.context').capabilities).toEqual([]);
    expect(enter.mock.calls[0]?.[1]).not.toHaveProperty('takeover');

    finishEnter(recovered);
    await vi.waitFor(() => expect(getState('network.myDeviceLabel')).toBe('Peer 1'));
    await vi.waitFor(() => expect(getState('room.context').capabilities).toEqual([]));
    expect(getState('network.myMemberAuthenticated')).toBe(false);
  });

  describe('a committed detach whose presence is gone', () => {
    const NO_ANSWER = new ProRoomApiError('NETWORK_ERROR', 0);
    const REENTERED = 'presence_lease_2';

    function reentered(base: ProRoomSnapshot, revision = 3): ProRoomSnapshot {
      return {
        ...base,
        revision,
        presence: { ...base.presence, revision },
        viewer: { ...base.viewer!, presenceIncarnationId: REENTERED },
      };
    }

    /** The next detach says the presence is gone, and its re-entry answers `answer`. */
    async function joinWithFailingReentry(answer: ProRoomApiError) {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      const reload = vi.spyOn(sessionReset, 'scheduleDocumentReload').mockImplementation(() => {});
      const reset = vi.spyOn(sessionReset, 'scheduleSessionReset').mockReturnValue(null);
      const detach = vi
        .spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount')
        .mockResolvedValue({ ok: true, detached: true, snapshot: null });
      const enter = vi.spyOn(ProRoomApiClient.prototype, 'enterPresence').mockRejectedValue(answer);
      await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      await vi.advanceTimersByTimeAsync(0);
      vi.mocked(ProRoomApiClient.prototype.createSignalingTicket).mockResolvedValue(
        signalingAccess(REENTERED),
      );
      return { reload, reset, detach, enter };
    }

    it('keeps the room after a logout and tries the re-entry again', async () => {
      const { reload, reset, detach, enter } = await joinWithFailingReentry(NO_ANSWER);
      const anonymous = reentered(detachedSnapshot());
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(anonymous));

      setAccountAnonymous(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(enter).toHaveBeenCalledOnce();
      expect(getState('room.context')).toMatchObject({ kind: 'pro', capabilities: [] });

      enter.mockResolvedValue(anonymous);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(enter).toHaveBeenCalledTimes(2);
      expect(enter.mock.calls[1]?.[1]).not.toHaveProperty('takeover');
      expect(getState('room.context').kind).toBe('pro');
      expect(getState('network.myMemberAuthenticated')).toBe(false);
      expect(detach).toHaveBeenCalledOnce();
      expect(reload).not.toHaveBeenCalled();
      expect(reset).not.toHaveBeenCalled();
    });

    it('reloads when the re-entry answers that the session ended', async () => {
      const { reload, reset } = await joinWithFailingReentry(
        new ProRoomApiError('SESSION_REQUIRED', 401),
      );
      setAccountAnonymous(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(reload).toHaveBeenCalledOnce();
      expect(reset).not.toHaveBeenCalled();
      expect(getState('room.context').kind).toBe('standard');
    });

    it('says that another tab has the room', async () => {
      const { reload, reset } = await joinWithFailingReentry(
        new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409),
      );
      setAccountAnonymous(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(reset).toHaveBeenCalledOnce();
      expect(reload).not.toHaveBeenCalled();
    });

    it('stays silent when the room is left meanwhile', async () => {
      const { reload, reset, enter } = await joinWithFailingReentry(NO_ANSWER);
      setAccountAnonymous(true);
      await vi.advanceTimersByTimeAsync(0);
      requestProRoomLeave();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(enter).toHaveBeenCalledOnce();
      expect(getState('room.context').kind).toBe('standard');
      expect(reload).not.toHaveBeenCalled();
      expect(reset).not.toHaveBeenCalled();
    });

    it('attaches the new account after an account switch', async () => {
      const { reload, enter } = await joinWithFailingReentry(NO_ANSWER);
      const switched = reentered(switchedAccountSnapshot(), 4);
      const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
      attach.mockClear();
      attach
        .mockRejectedValueOnce(new ProRoomApiError('SESSION_ACCOUNT_CONFLICT', 409))
        .mockResolvedValue(switched);
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(switched));

      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Jisu', profileComplete: true },
        statsScope: 't'.repeat(43),
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(enter).toHaveBeenCalledOnce();
      expect(getState('room.context').capabilities).toEqual([]);

      enter.mockResolvedValue(reentered(detachedSnapshot()));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(attach).toHaveBeenCalledTimes(2);
      expect(getState('network.myDeviceLabel')).toBe('Jisu');
      expect(roomCapabilityStatus('asset.upload')).toBe('granted');
      expect(reload).not.toHaveBeenCalled();
    });
  });

  it('continues an account switch after the committed detach channel rebuild fails', async () => {
    const detached = detachedSnapshot();
    const switched: ProRoomSnapshot = {
      ...snapshot(),
      revision: 3,
      presence: {
        ...snapshot().presence,
        revision: 3,
        participants: [
          {
            ...snapshot().presence.participants[0]!,
            memberId: 'member_lease_0002',
          },
        ],
      },
      viewer: {
        ...snapshot().viewer!,
        memberId: 'member_lease_0002',
      },
      administrators: snapshot().administrators.map((administrator) => ({
        ...administrator,
        memberId: 'member_lease_0002',
      })),
    };
    vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount)
      .mockRejectedValueOnce(new ProRoomApiError('SESSION_ACCOUNT_CONFLICT', 409))
      .mockResolvedValueOnce(switched);
    vi.spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount').mockResolvedValue({
      ok: true,
      detached: true,
      snapshot: detached,
    });
    vi.mocked(ServerProRoomNetworkBridge.prototype.reconfigure)
      .mockRejectedValueOnce(new Error('old account channel unavailable'))
      .mockResolvedValueOnce(undefined);

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });

    await vi.waitFor(() =>
      expect(ProRoomApiClient.prototype.attachCurrentAccount).toHaveBeenCalledTimes(2),
    );
    await vi.waitFor(() => expect(getState('network.myMemberAuthenticated')).toBe(true));
    expect(ProRoomApiClient.prototype.detachCurrentAccount).toHaveBeenCalledOnce();
    expect(ServerProRoomNetworkBridge.prototype.reconfigure).toHaveBeenCalledTimes(2);
    expect(getState('network.myMemberId')).toBe(switched.viewer!.memberId);
  });

  it('keeps media hooks revoked across a same-room account switch until the final channel settles', async () => {
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    await vi.waitFor(() => expect(attach).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    const sessionA = captureProRoomMediaHookSession()!;

    const detached = detachedSnapshot();
    const switched = switchedAccountSnapshot();
    const finishAttach = deferred<ProRoomSnapshot>();
    const finishFinalReconfigure = deferred<void>();
    attach.mockClear();
    attach
      .mockImplementationOnce(async () => {
        // The old hook generation must be revoked before the account mutation
        // can synchronously dispatch its fetch under the successor App cookie.
        expect(sessionA.signal.aborted).toBe(true);
        expect(captureProRoomMediaHookSession()).toBeNull();
        throw new ProRoomApiError('SESSION_ACCOUNT_CONFLICT', 409);
      })
      .mockImplementationOnce(() => {
        expect(sessionA.signal.aborted).toBe(true);
        expect(captureProRoomMediaHookSession()).toBeNull();
        return finishAttach.promise;
      });
    const detach = vi
      .spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount')
      .mockImplementation(async () => {
        expect(sessionA.signal.aborted).toBe(true);
        expect(captureProRoomMediaHookSession()).toBeNull();
        return {
          ok: true,
          detached: true,
          snapshot: detached,
        };
      });
    const reconfigure = vi.mocked(ServerProRoomNetworkBridge.prototype.reconfigure);
    reconfigure.mockClear();
    reconfigure
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => finishFinalReconfigure.promise);

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Jisu', profileComplete: true },
      statsScope: 't'.repeat(43),
    });

    await vi.waitFor(() => expect(attach).toHaveBeenCalledTimes(2));
    expect(detach).toHaveBeenCalledOnce();
    expect(sessionA.signal.aborted).toBe(true);
    expect(isProRoomMediaHookSessionCurrent(sessionA)).toBe(false);
    // The conflict's anonymous detach is only an intermediate fence. It must
    // not reopen account-bound media while the final B attachment is pending.
    expect(captureProRoomMediaHookSession()).toBeNull();
    expect(roomCapabilityStatus('asset.upload')).toBe('pending');
    expect(hasRoomCapability('asset.upload')).toBe(false);

    finishAttach.resolve(switched);
    await vi.waitFor(() => expect(reconfigure).toHaveBeenCalledTimes(2));
    // SessionController has published B's signed snapshot, but its awaited
    // signaling replacement can still be superseded by another account event.
    expect(captureProRoomMediaHookSession()).toBeNull();
    expect(roomCapabilityStatus('asset.upload')).toBe('pending');
    expect(hasRoomCapability('asset.upload')).toBe(false);

    finishFinalReconfigure.resolve();
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    const sessionB = captureProRoomMediaHookSession()!;
    expect(sessionB).not.toBe(sessionA);
    expect(isProRoomMediaHookSessionCurrent(sessionB)).toBe(true);
    expect(getState('network.myDeviceLabel')).toBe('Jisu');
    expect(roomCapabilityStatus('asset.upload')).toBe('granted');
  });

  it('keeps logout fail-closed when a newer authenticated heartbeat supersedes its detach commit', async () => {
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    await vi.waitFor(() => expect(attach).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    const sessionA = captureProRoomMediaHookSession()!;

    const anonymousCommit = detachedSnapshot();
    const newerAuthenticated = snapshot();
    newerAuthenticated.revision = 3;
    newerAuthenticated.presence = { ...newerAuthenticated.presence, revision: 3 };
    const finishDetachReconfigure = deferred<void>();
    const holdRecoveryHeartbeat = deferred<ProRoomSnapshot>();
    const detach = vi
      .spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount')
      .mockImplementationOnce(async () => {
        // Lock the normal detach path as well as the conflict path above: no
        // account API may begin while session A is still callable.
        expect(sessionA.signal.aborted).toBe(true);
        expect(captureProRoomMediaHookSession()).toBeNull();
        return { ok: true, detached: true, snapshot: anonymousCommit };
      });
    const reconfigure = vi.mocked(ServerProRoomNetworkBridge.prototype.reconfigure);
    reconfigure.mockClear();
    reconfigure.mockImplementationOnce(() => finishDetachReconfigure.promise);
    heartbeat.mockClear();
    heartbeat
      .mockResolvedValueOnce(proHeartbeat(newerAuthenticated))
      .mockImplementationOnce(() => holdRecoveryHeartbeat.promise.then(proHeartbeat));

    setAccountAnonymous(true);
    await vi.waitFor(() => expect(detach).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(reconfigure).toHaveBeenCalledOnce());
    expect(sessionA.signal.aborted).toBe(true);
    expect(captureProRoomMediaHookSession()).toBeNull();

    // The detach snapshot is committed locally, but its signaling replacement
    // is still pending. An ordinary lifecycle heartbeat can therefore publish
    // a newer authenticated server snapshot before the adapter settles.
    await vi.advanceTimersByTimeAsync(15_000);
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(getState('network.myMemberAuthenticated')).toBe(true));
    expect(getState('room.context').capabilities).toEqual([]);
    expect(captureProRoomMediaHookSession()).toBeNull();

    finishDetachReconfigure.resolve();

    // A superseded final detach is uncertainty, not success. Its failure path
    // must keep authority closed and immediately retain a canonical recovery
    // flight; resolving the adapter as success would call acceptAnonymous(),
    // reopen the authenticated snapshot above, and never issue this heartbeat.
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledTimes(2));
    expect(getState('room.context').capabilities).toEqual([]);
    expect(captureProRoomMediaHookSession()).toBeNull();
  });

  it('does not renew an attached hook commit superseded by a newer ordinary heartbeat', async () => {
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    await vi.waitFor(() => expect(attach).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    const sessionA = captureProRoomMediaHookSession()!;

    const committedB = switchedAccountSnapshot();
    const canonicalAnonymous = detachedSnapshot();
    canonicalAnonymous.revision = 4;
    canonicalAnonymous.presence = { ...canonicalAnonymous.presence, revision: 4 };
    const finishBReconfigure = deferred<void>();
    const finishCAttach = deferred<ProRoomSnapshot>();
    attach.mockClear();
    attach.mockResolvedValueOnce(committedB).mockImplementationOnce(() => finishCAttach.promise);
    heartbeat.mockClear();
    heartbeat.mockResolvedValue(proHeartbeat(canonicalAnonymous));
    const reconfigure = vi.mocked(ServerProRoomNetworkBridge.prototype.reconfigure);
    reconfigure.mockClear();
    reconfigure
      .mockImplementationOnce(() => finishBReconfigure.promise)
      .mockResolvedValue(undefined);

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Jisu', profileComplete: true },
      statsScope: 't'.repeat(43),
    });

    await vi.waitFor(() => expect(reconfigure).toHaveBeenCalledOnce());
    expect(sessionA.signal.aborted).toBe(true);
    expect(captureProRoomMediaHookSession()).toBeNull();

    // The ordinary lifecycle heartbeat owns no account transition handle, but
    // it can install a newer signed viewer while B is still awaiting channel
    // reconfiguration. That newer viewer must supersede B's final hook proof.
    await vi.advanceTimersByTimeAsync(15_000);
    await vi.waitFor(() => expect(getState('network.myMemberAuthenticated')).toBe(false));

    finishBReconfigure.resolve();
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Hana', profileComplete: true },
      statsScope: 'u'.repeat(43),
    });
    await vi.waitFor(() => expect(attach).toHaveBeenCalledTimes(2));
    expect(captureProRoomMediaHookSession()).toBeNull();
    expect(getState('network.myMemberId')).toBe(canonicalAnonymous.viewer!.memberId);

    finishCAttach.resolve(switchedAccountSnapshot('Hana', 'member_lease_0003', 5));
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    expect(getState('network.myDeviceLabel')).toBe('Hana');
  });

  it('does not treat a same-nickname heartbeat as proof of an uncertain account switch', async () => {
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    await vi.waitFor(() => expect(attach).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    const sessionA = captureProRoomMediaHookSession()!;

    const finishRecoveryHeartbeat = deferred<ProRoomSnapshot>();
    const retryB = switchedAccountSnapshot('Minsu');
    attach.mockClear();
    attach
      .mockRejectedValueOnce(new Error('attachment response lost after commit'))
      .mockResolvedValueOnce(retryB);
    heartbeat.mockClear();
    heartbeat.mockImplementationOnce(() => finishRecoveryHeartbeat.promise.then(proHeartbeat));

    applyAccountSession({
      configured: true,
      authenticated: true,
      // Public room snapshots omit accountId, so this can be a different App
      // account even though its nickname is byte-for-byte identical to A.
      account: { nickname: 'Minsu', profileComplete: true },
      statsScope: 't'.repeat(43),
    });

    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());
    expect(sessionA.signal.aborted).toBe(true);
    expect(captureProRoomMediaHookSession()).toBeNull();

    // The canonical heartbeat can still be the old A attachment. Give the
    // accepted projection an observable, account-agnostic marker so the final
    // assertion runs after the whole heartbeat continuation has completed.
    const canonicalOldA = snapshot();
    canonicalOldA.revision = 2;
    canonicalOldA.presence = {
      ...canonicalOldA.presence,
      revision: 2,
      participants: canonicalOldA.presence.participants.map((participant) => ({
        ...participant,
        devicePlatform: 'windows',
      })),
    };
    finishRecoveryHeartbeat.resolve(canonicalOldA);
    await vi.waitFor(() =>
      expect(getState('network.lastKnownDeviceList')?.[0]?.devicePlatform).toBe('windows'),
    );
    // Accepting old A room state must not renew B's invalidated media hooks.
    expect(isProRoomMediaHookSessionCurrent(sessionA)).toBe(false);
    expect(captureProRoomMediaHookSession()).toBeNull();

    heartbeat.mockResolvedValue(proHeartbeat(retryB));
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(attach).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    const sessionB = captureProRoomMediaHookSession()!;
    expect(sessionB).not.toBe(sessionA);
    expect(isProRoomMediaHookSessionCurrent(sessionB)).toBe(true);
    expect(getState('network.myMemberId')).toBe('member_lease_0002');
  });

  it('attaches the account again after 5, 15 and 30 s when the entry attach gets no answer', async () => {
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    attach.mockRejectedValue(new ProRoomApiError('NETWORK_ERROR'));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(0);
    expect(attach).toHaveBeenCalledTimes(1);

    let calls = 1;
    // The short retries first, then the lease's ordinary minute.
    for (const wait of [5_000, 15_000, 30_000, 60_000, 60_000]) {
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(attach).toHaveBeenCalledTimes(calls);
      // Heartbeats answer meanwhile, but they prove no account.
      expect(getState('room.context').capabilities).toEqual([]);
      expect(roomCapabilityStatus('playback.control')).toBe('pending');
      await vi.advanceTimersByTimeAsync(1);
      calls += 1;
      expect(attach).toHaveBeenCalledTimes(calls);
    }
  });

  it('opens the account authority 5 s after one failed entry attach', async () => {
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    attach.mockRejectedValueOnce(new ProRoomApiError('NETWORK_ERROR'));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(0);
    expect(roomCapabilityStatus('playback.control')).toBe('pending');

    await vi.advanceTimersByTimeAsync(5_000);

    expect(attach).toHaveBeenCalledTimes(2);
    expect(hasRoomCapability('playback.control')).toBe(true);
    expect(captureProRoomMediaHookSession()).not.toBeNull();
    // Attached: the ordinary lease renewal goes on, with no further attach.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(attach).toHaveBeenCalledTimes(2);
    expect(ProRoomApiClient.prototype.renewCurrentAccountLease).toHaveBeenCalledOnce();
  });

  it('does not hurry an entry attach that the room refused', async () => {
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    attach.mockRejectedValue(new ProRoomApiError('ACCOUNT_SESSION_REQUIRED', 401));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(0);
    expect(attach).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(attach).toHaveBeenCalledTimes(1);
    expect(getState('room.context').capabilities).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(attach).toHaveBeenCalledTimes(2);
  });

  it('sends a changed nickname again after 5 s when its attach gets no answer', async () => {
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(0);
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    attach.mockClear();
    attach
      .mockRejectedValueOnce(new ProRoomApiError('NETWORK_ERROR'))
      .mockResolvedValue(switchedAccountSnapshot('Minseo', 'member_lease_0001'));

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Minseo', profileComplete: true },
      statsScope: 's'.repeat(43),
    });
    await vi.advanceTimersByTimeAsync(4_999);
    expect(attach).toHaveBeenCalledTimes(1);
    expect(hasRoomCapability('playback.control')).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(attach).toHaveBeenCalledTimes(2);
    expect(hasRoomCapability('playback.control')).toBe(true);
  });

  it('renews an exact invalidated hook after a signed anonymous detach recovery', async () => {
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    await vi.waitFor(() => expect(attach).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    const sessionA = captureProRoomMediaHookSession()!;

    const finishRecoveryHeartbeat = deferred<ProRoomSnapshot>();
    vi.spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount').mockRejectedValueOnce(
      new Error('detach response lost after commit'),
    );
    heartbeat.mockClear();
    heartbeat.mockImplementationOnce(() => finishRecoveryHeartbeat.promise.then(proHeartbeat));

    setAccountAnonymous(true);
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());
    expect(sessionA.signal.aborted).toBe(true);
    expect(captureProRoomMediaHookSession()).toBeNull();

    const anonymous = detachedSnapshot();
    const delegatedCapabilities = [
      'effects.control',
      'queue.mutate',
      'playback.control',
      'asset.upload',
      'members.manage',
    ] as const;
    const delegated: ProRoomSnapshot = {
      ...anonymous,
      presence: {
        ...anonymous.presence,
        participants: anonymous.presence.participants.map((participant) => ({
          ...participant,
          role: 'controller' as const,
          capabilities: [...delegatedCapabilities],
        })),
      },
      viewer: {
        ...anonymous.viewer!,
        role: 'controller',
        capabilities: [...delegatedCapabilities],
      },
      administrators: [
        ...anonymous.administrators,
        {
          memberId: anonymous.viewer!.memberId,
          memberDisplayNumber: anonymous.viewer!.memberDisplayNumber,
          isAuthenticated: false,
          displayName: anonymous.viewer!.displayName,
          role: 'controller',
          permissions: {
            'media.add': true,
            'playback.control': true,
            'members.kick': true,
            'chat.notice': true,
          },
          inheritedPermissions: [],
          onlineDeviceCount: 1,
        },
      ],
    };
    finishRecoveryHeartbeat.resolve(delegated);
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    const sessionB = captureProRoomMediaHookSession()!;
    expect(sessionB).not.toBe(sessionA);
    expect(isProRoomMediaHookSessionCurrent(sessionA)).toBe(false);
    expect(isProRoomMediaHookSessionCurrent(sessionB)).toBe(true);
    expect(getState('network.myMemberAuthenticated')).toBe(false);
    expect(getState('room.context').capabilities).toEqual(
      expect.arrayContaining([...delegatedCapabilities]),
    );
  });

  it('recovers anonymous hooks after an incomplete successor account sheds old account A', async () => {
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    const attach = vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount);
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    await vi.waitFor(() => expect(attach).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalled());
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    const sessionA = captureProRoomMediaHookSession()!;

    const finishRecoveryHeartbeat = deferred<ProRoomSnapshot>();
    const detach = vi
      .spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount')
      .mockRejectedValueOnce(new Error('incomplete-account detach response lost'));
    heartbeat.mockClear();
    heartbeat.mockImplementationOnce(() => finishRecoveryHeartbeat.promise.then(proHeartbeat));

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: 't'.repeat(43),
    });

    await vi.waitFor(() => expect(detach).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(heartbeat).toHaveBeenCalledOnce());
    expect(sessionA.signal.aborted).toBe(true);
    expect(captureProRoomMediaHookSession()).toBeNull();

    finishRecoveryHeartbeat.resolve(detachedSnapshot());
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    const anonymousSession = captureProRoomMediaHookSession()!;
    expect(anonymousSession).not.toBe(sessionA);
    expect(isProRoomMediaHookSessionCurrent(anonymousSession)).toBe(true);
    expect(getState('network.myMemberAuthenticated')).toBe(false);
  });

  it('ignores a previous account lease failure after logout has committed', async () => {
    let rejectRenewal: ((error: unknown) => void) | undefined;
    const renewal = new Promise<never>((_resolve, reject) => {
      rejectRenewal = reject;
    });
    const renew = vi
      .spyOn(ProRoomApiClient.prototype, 'renewCurrentAccountLease')
      .mockReturnValue(renewal);
    const detached = detachedSnapshot();
    vi.spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount').mockResolvedValue({
      ok: true,
      detached: true,
      snapshot: detached,
    });

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.waitFor(() =>
      expect(ProRoomApiClient.prototype.attachCurrentAccount).toHaveBeenCalledOnce(),
    );
    await vi.advanceTimersByTimeAsync(60_000);
    expect(renew).toHaveBeenCalledOnce();

    setAccountAnonymous(true);
    await vi.waitFor(() =>
      expect(ProRoomApiClient.prototype.detachCurrentAccount).toHaveBeenCalledOnce(),
    );
    await vi.waitFor(() => expect(getState('room.context').capabilities).toEqual([]));

    rejectRenewal?.(new ProRoomApiError('ACCOUNT_SESSION_REQUIRED', 401));
    await Promise.resolve();
    await Promise.resolve();

    expect(getState('room.context').capabilities).toEqual([]);
  });

  it('does not let an old renewal finally release a new incarnation flight', async () => {
    const oldRenewal = deferred<{ leaseExpiresAtMs: number }>();
    const newRenewal = deferred<{ leaseExpiresAtMs: number }>();
    const renew = vi
      .spyOn(ProRoomApiClient.prototype, 'renewCurrentAccountLease')
      .mockReturnValueOnce(oldRenewal.promise)
      .mockReturnValueOnce(newRenewal.promise)
      .mockResolvedValue({ leaseExpiresAtMs: Date.now() + 120_000 });

    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(renew).toHaveBeenCalledTimes(1);

    requestProRoomLeave();
    const nextPresence = 'presence_lease_2';
    const nextSnapshot = snapshot(nextPresence);
    vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValueOnce(nextSnapshot);
    vi.mocked(ProRoomApiClient.prototype.createSignalingTicket).mockResolvedValue(
      signalingAccess(nextPresence),
    );
    vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockResolvedValueOnce(nextSnapshot);
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(nextSnapshot));
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(renew).toHaveBeenCalledTimes(2);

    oldRenewal.resolve({ leaseExpiresAtMs: Date.now() + 120_000 });
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(60_000);

    // The second incarnation still owns the unresolved single flight. The old
    // finally must neither clear it nor schedule a third competing renewal.
    expect(renew).toHaveBeenCalledTimes(2);

    newRenewal.resolve({ leaseExpiresAtMs: Date.now() + 120_000 });
    await Promise.resolve();
  });

  it('keeps presence heartbeats running while a progressing upload owns the playlist mutation queue', async () => {
    let reportProgress: ((fraction: number) => void) | undefined;
    const transfer = vi
      .spyOn(ProRoomMediaTransfer.prototype, 'upload')
      .mockImplementation((input) => {
        reportProgress = input.onProgress;
        return new Promise<ProRoomMediaUploadResult>((_resolve, reject) => {
          input.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      });
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(0);
    const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
    heartbeat.mockClear();

    expect(handleProRoomFiles([new File(['audio'], 'slow.flac', { type: 'audio/flac' })])).toBe(
      true,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(transfer).toHaveBeenCalledTimes(1);
    for (let interval = 1; interval <= 5; interval += 1) {
      await vi.advanceTimersByTimeAsync(15_000);
      reportProgress?.(interval / 10);
    }

    // A healthy direct R2 PUT can take minutes while continuing to make byte
    // progress. The room's 45-second presence lease still needs its normal
    // 15-second heartbeat cadence throughout that independent transfer.
    expect(heartbeat.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it('does not append a late upload completion into a rejoined room incarnation', async () => {
    const upload = deferred<ProRoomMediaUploadResult>();
    const transfer = vi
      .spyOn(ProRoomMediaTransfer.prototype, 'upload')
      .mockReturnValue(upload.promise);
    const update = vi.spyOn(ProRoomApiClient.prototype, 'updateCompactSnapshot');
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    await vi.advanceTimersByTimeAsync(0);
    handleProRoomFiles([new File(['audio'], 'departing.flac', { type: 'audio/flac' })]);
    await vi.advanceTimersByTimeAsync(0);
    const oldSignal = transfer.mock.calls[0]?.[0].signal;
    expect(oldSignal?.aborted).toBe(false);
    requestProRoomLeave();
    await vi.advanceTimersByTimeAsync(0);
    expect(oldSignal?.aborted).toBe(true);
    const successor = snapshot('presence_successor_1');
    vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValue(successor);
    vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(successor));
    vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockResolvedValue(successor);
    vi.mocked(ProRoomApiClient.prototype.createSignalingTicket).mockResolvedValue(
      signalingAccess('presence_successor_1'),
    );
    await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
    upload.resolve({
      asset: {
        kind: 'pro-r2',
        assetId: 'asset_late_upload_1',
        version: 1,
        byteLength: 5,
        mime: 'audio/flac',
      },
      quota: successor.quota,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(update).not.toHaveBeenCalled();
    expect(getState('playlist.items')).toEqual([]);
    expect(getState('room.context').kind).toBe('pro');
  });

  describe('notice about the own administrator rights', () => {
    const toastText = () => document.getElementById('toast-msg')?.innerText ?? '';

    function roomFor(
      revision: number,
      role: 'controller' | 'member',
      identity: { memberId: string; isAuthenticated: boolean },
    ): ProRoomSnapshot {
      const initial = snapshot();
      const permissions = {
        'media.add': true,
        'playback.control': true,
        'members.kick': true,
        'chat.notice': true,
      };
      const own = {
        ...identity,
        memberDisplayNumber: 1,
        displayName: identity.isAuthenticated ? 'Minsu' : 'Peer 1',
        role,
        capabilities: [
          ...capabilitiesForProRoomRole(role, role === 'controller' ? permissions : null),
        ],
      };
      return {
        ...initial,
        revision,
        presence: {
          ...initial.presence,
          revision,
          participants: [{ ...initial.presence.participants[0]!, ...own }],
        },
        viewer: { ...initial.viewer!, ...own },
        administrators: [
          {
            ...initial.administrators[0]!,
            memberId: 'member_owner_0001',
            displayName: 'Owner',
            onlineDeviceCount: 0,
          },
          ...(role === 'controller'
            ? [
                {
                  ...initial.administrators[0]!,
                  ...identity,
                  memberDisplayNumber: 1,
                  displayName: own.displayName,
                  role: 'controller' as const,
                  permissions,
                  inheritedPermissions: [],
                },
              ]
            : []),
        ],
      };
    }

    async function join(room: ProRoomSnapshot): Promise<void> {
      vi.mocked(ProRoomApiClient.prototype.createSession).mockResolvedValue(room);
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(room));
      vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockResolvedValue(room);
      await joinProRoom({ code: ROOM_CODE, pin: '12345678' });
      await vi.advanceTimersByTimeAsync(0);
    }

    beforeEach(() => {
      document.body.innerHTML = '<div id="toast"><span id="toast-msg"></span></div>';
    });

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('tells an administrator once when the owner gives and takes the rights', async () => {
      const identity = { memberId: 'member_lease_0001', isAuthenticated: true };
      const rightsEnded = vi.fn();
      bus.on('network:administrator-rights-ended', rightsEnded);
      await join(roomFor(1, 'member', identity));
      expect(toastText()).toBe('');

      const heartbeat = vi.mocked(ProRoomApiClient.prototype.heartbeat);
      heartbeat.mockResolvedValue(proHeartbeat(roomFor(2, 'controller', identity)));
      await vi.advanceTimersByTimeAsync(15_000);
      expect(hasRoomCapability('playback.control')).toBe(true);
      expect(toastText()).toBe(t('network.op_granted'));

      heartbeat.mockResolvedValue(proHeartbeat(roomFor(3, 'member', identity)));
      await vi.advanceTimersByTimeAsync(15_000);
      expect(hasRoomCapability('playback.control')).toBe(false);
      expect(toastText()).toBe(t('network.op_revoked'));

      document.getElementById('toast-msg')!.innerText = '';
      heartbeat.mockResolvedValue(proHeartbeat(roomFor(4, 'member', identity)));
      await vi.advanceTimersByTimeAsync(15_000);
      expect(toastText()).toBe('');
      expect(rightsEnded).toHaveBeenCalledOnce();
    });

    it('tells the owner when a sign-in ended the rights of an administrator', async () => {
      const guest = (revision: number, isAuthenticated: boolean): ProRoomSnapshot => {
        const initial = snapshot();
        const own = initial.presence.participants[0]!;
        const permissions = {
          'media.add': true,
          'playback.control': true,
          'members.kick': true,
          'chat.notice': true,
        };
        const identity = {
          memberId: isAuthenticated ? 'member_guest_0001' : 'member_anonymous_1',
          memberDisplayNumber: 1,
          isAuthenticated,
          displayName: isAuthenticated ? 'Jisu' : 'Peer 1',
          role: isAuthenticated ? ('member' as const) : ('controller' as const),
        };
        return {
          ...initial,
          revision,
          presence: {
            ...initial.presence,
            revision,
            participants: [
              own,
              {
                ...own,
                ...identity,
                participantId: 'participant_guest_0001',
                capabilities: isAuthenticated
                  ? []
                  : [...capabilitiesForProRoomRole('controller', permissions)],
              },
            ],
          },
          administrators: [
            initial.administrators[0]!,
            ...(isAuthenticated
              ? []
              : [
                  {
                    ...initial.administrators[0]!,
                    ...identity,
                    role: 'controller' as const,
                    permissions,
                    inheritedPermissions: [],
                  },
                ]),
          ],
        };
      };
      await join(guest(1, false));
      expect(toastText()).toBe('');

      const signedIn = guest(2, true);
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(signedIn));
      await vi.advanceTimersByTimeAsync(15_000);
      expect(toastText()).toBe(t('network.op_ended_by_login', { name: 'Jisu' }));
    });

    it('tells a device without an account that signing in ended its rights', async () => {
      setAccountAnonymous();
      await join(
        roomFor(1, 'controller', { memberId: 'member_anonymous_1', isAuthenticated: false }),
      );
      expect(hasRoomCapability('playback.control')).toBe(true);
      expect(toastText()).toBe('');

      const signedIn = roomFor(2, 'member', {
        memberId: 'member_lease_0001',
        isAuthenticated: true,
      });
      vi.mocked(ProRoomApiClient.prototype.attachCurrentAccount).mockResolvedValue(signedIn);
      vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(signedIn));
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: 's'.repeat(43),
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(hasRoomCapability('playback.control')).toBe(false);
      expect(toastText()).toBe(t('network.op_revoked'));
    });

    describe('when the presence is gone and the device enters again', () => {
      const REENTERED = 'presence_lease_2';

      /** The room answers the next entry with a device that has no account and no rights. */
      function reentryAsMember() {
        const anonymous = roomFor(2, 'member', {
          memberId: 'member_anonymous_2',
          isAuthenticated: false,
        });
        const room = {
          ...anonymous,
          viewer: { ...anonymous.viewer!, presenceIncarnationId: REENTERED },
        };
        vi.mocked(ProRoomApiClient.prototype.createSignalingTicket).mockResolvedValue(
          signalingAccess(REENTERED),
        );
        const enter = vi.spyOn(ProRoomApiClient.prototype, 'enterPresence').mockResolvedValue(room);
        return { room, enter };
      }

      it('says nothing after a sign-out, because signing in again restores the rights', async () => {
        const rightsEnded = vi.fn();
        bus.on('network:administrator-rights-ended', rightsEnded);
        await join(
          roomFor(1, 'controller', { memberId: 'member_lease_0001', isAuthenticated: true }),
        );
        expect(hasRoomCapability('playback.control')).toBe(true);

        const { room, enter } = reentryAsMember();
        vi.spyOn(ProRoomApiClient.prototype, 'detachCurrentAccount').mockResolvedValue({
          ok: true,
          detached: true,
          snapshot: null,
        });
        vi.mocked(ProRoomApiClient.prototype.heartbeat).mockResolvedValue(proHeartbeat(room));
        setAccountAnonymous(true);
        await vi.advanceTimersByTimeAsync(0);

        expect(enter).toHaveBeenCalledOnce();
        expect(getState('network.myMemberAuthenticated')).toBe(false);
        expect(roomCapabilityStatus('playback.control')).toBe('denied');
        expect(toastText()).toBe('');
        expect(rightsEnded).not.toHaveBeenCalled();
      });

      it('tells a device without an account that its rights ended', async () => {
        setAccountAnonymous();
        await join(
          roomFor(1, 'controller', { memberId: 'member_anonymous_1', isAuthenticated: false }),
        );
        expect(hasRoomCapability('playback.control')).toBe(true);

        const { room, enter } = reentryAsMember();
        vi.mocked(ProRoomApiClient.prototype.heartbeat)
          .mockRejectedValueOnce(new ProRoomApiError('PRESENCE_EXPIRED', 409))
          .mockResolvedValue(proHeartbeat(room));
        await vi.advanceTimersByTimeAsync(15_000);

        expect(enter).toHaveBeenCalledOnce();
        expect(roomCapabilityStatus('playback.control')).toBe('denied');
        expect(toastText()).toBe(t('network.op_revoked'));
      });
    });
  });
});
