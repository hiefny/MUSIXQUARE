import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYSTEM_AUDIO_SHARE_LIMIT_MS } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getManagedTimer } from '../../core/timers.ts';
import type {
  ProSystemAudioDirectTarget,
  ProSystemAudioDirectTrackReadyEvent,
  activateProSystemAudioDirectPublication,
  attemptProSystemAudioDirectPublication,
  configureProSystemAudioDirectTransport,
} from '../../network/pro-system-audio-direct.ts';
import type { ProRoomApiClient } from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  type ProRoomSnapshot,
  type ProRoomSystemAudioPublication,
  type ProRoomSystemAudioState,
} from '../contracts.ts';
import { ProRoomApiError } from '../api-error.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';

type ProSystemAudioDirectActivation = Parameters<typeof activateProSystemAudioDirectPublication>[0];
type ProSystemAudioDirectAttemptOptions = Parameters<
  typeof attemptProSystemAudioDirectPublication
>[0];
type ProSystemAudioDirectPublicationDescriptor = NonNullable<
  Awaited<ReturnType<typeof attemptProSystemAudioDirectPublication>>
>;
type ProSystemAudioDirectTransportCallbacks = Parameters<
  typeof configureProSystemAudioDirectTransport
>[0];

// The stubbed reception start commits the slot's receive placeholder and the
// stubbed end retires it, so the real attach fence (5B-G1) reads what a real
// reception would (core/state is hand-mocked below).
const receivePlaceholder = vi.hoisted(() => ({ current: false }));

const mocks = vi.hoisted(() => ({
  broadcast: vi.fn(),
  broadcastExcept: vi.fn(),
  broadcastSystemMessage: vi.fn(),
  safeSend: vi.fn(),
  sendToHost: vi.fn(),
  awaitTrustedReceptionBoundary: vi.fn(async () => true),
  beginReception: vi.fn(() => {
    receivePlaceholder.current = true;
  }),
  cleanupReception: vi.fn(() => {
    receivePlaceholder.current = false;
  }),
  // The slot's read-only query the coordinator cleanup asks on this device's
  // own publication (5B-G4); false unless a test says otherwise.
  hasReception: vi.fn(() => false),
  stopPublisher: vi.fn(),
  stopSubscriber: vi.fn(),
  updatePublisherExpiry: vi.fn(),
  beginPublisherPreflight: vi.fn(() => ({
    kind: 'pro-system-audio-sfu-publisher-preflight' as const,
  })),
  cancelPublisherPreflight: vi.fn(),
  cleanupLegacySubscriber: vi.fn(),
  directCallbacks: null as ProSystemAudioDirectTransportCallbacks | null,
  configureDirect: vi.fn<(callbacks: ProSystemAudioDirectTransportCallbacks) => void>(),
  attemptDirect: vi.fn<
    (
      options: ProSystemAudioDirectAttemptOptions,
    ) => Promise<ProSystemAudioDirectPublicationDescriptor | null>
  >(() => {
    throw new Error('DIRECT_UNAVAILABLE');
  }),
  activateDirect: vi.fn<(publication: ProSystemAudioDirectActivation) => Promise<boolean>>(
    async () => true,
  ),
  reconcileDirect: vi
    .fn<(targets: readonly ProSystemAudioDirectTarget[], timeoutMs?: number) => Promise<boolean>>()
    .mockResolvedValue(true),
  resetDirect:
    vi.fn<
      (options?: { notifyPeers?: boolean; reason?: 'stopped' | 'fallback' | 'superseded' }) => void
    >(),
  publish: vi.fn(),
  releaseHold: vi.fn<(descriptor: unknown) => Promise<void>>(async () => undefined),
  holdReady: vi.fn<(descriptor: unknown) => boolean>(() => true),
  reportCommitted: vi.fn<(descriptor: unknown) => void>(),
  subscribe: vi.fn().mockResolvedValue(undefined),
  initAudio: vi.fn().mockResolvedValue(undefined),
  getAudioContext: vi.fn(),
  getWidener: vi.fn(),
  roomContextKind: 'pro' as 'pro' | 'standard',
  playbackMode: 'none' as 'none' | 'system-audio',
  sfuListener: null as ((event: Record<string, unknown>) => void) | null,
  restorePlayback:
    vi.fn<(liveness: { identity: object; isCurrent: () => boolean }) => Promise<boolean>>(),
}));

vi.mock('../../audio/context.ts', () => ({ getAudioContext: mocks.getAudioContext }));
vi.mock('../../audio/engine.ts', () => ({
  initAudio: mocks.initAudio,
  getWidener: mocks.getWidener,
}));
vi.mock('../../chat/protocol.ts', () => ({
  broadcastSystemMessage: mocks.broadcastSystemMessage,
}));
vi.mock('../../network/peer-state.ts', () => ({
  broadcast: mocks.broadcast,
  broadcastExcept: mocks.broadcastExcept,
  safeSend: mocks.safeSend,
  sendToHost: mocks.sendToHost,
}));
vi.mock('../../network/pro-system-audio-sfu.ts', () => ({
  beginProSystemAudioSfuPublisherPreflight: mocks.beginPublisherPreflight,
  cancelProSystemAudioSfuPublisherPreflight: mocks.cancelPublisherPreflight,
  onProSystemAudioSfuEvent: vi.fn((listener: (event: Record<string, unknown>) => void) => {
    mocks.sfuListener = listener;
  }),
  publishProSystemAudioSfu: mocks.publish,
  isProSystemAudioSfuPublisherHoldReady: mocks.holdReady,
  releaseProSystemAudioSfuPublisherHold: mocks.releaseHold,
  reportProSystemAudioSfuPublisherCommitted: mocks.reportCommitted,
  stopProSystemAudioSfuPublisher: mocks.stopPublisher,
  stopProSystemAudioSfuSubscriber: mocks.stopSubscriber,
  updateProSystemAudioSfuPublisherExpiry: mocks.updatePublisherExpiry,
  subscribeProSystemAudioSfu: mocks.subscribe,
}));
vi.mock('../../network/pro-system-audio-direct.ts', () => ({
  configureProSystemAudioDirectTransport: vi.fn(
    (callbacks: ProSystemAudioDirectTransportCallbacks) => {
      mocks.directCallbacks = callbacks;
      mocks.configureDirect(callbacks);
    },
  ),
  attemptProSystemAudioDirectPublication: mocks.attemptDirect,
  activateProSystemAudioDirectPublication: mocks.activateDirect,
  reconcileProSystemAudioDirectTargets: mocks.reconcileDirect,
  resetProSystemAudioDirectTransport: mocks.resetDirect,
}));
// The service reaches the Standard routes only through the receive slot
// (Phase 5 C4-7). The slot's start, trust boundary and end are spies here;
// the Standard SFU route's retire is a spy registered with the real slot,
// which the coordinator's adopt calls.
vi.mock('../../network/system-audio-receive-slot.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../network/system-audio-receive-slot.ts')>()),
  awaitTrustedSystemAudioReceptionBoundary: mocks.awaitTrustedReceptionBoundary,
  beginTrustedSystemAudioReception: mocks.beginReception,
  endTrustedSystemAudioReception: mocks.cleanupReception,
  hasTrustedSystemAudioReception: mocks.hasReception,
}));
vi.mock('../../network/webrtc-audio-decoder-primer.ts', () => ({
  cleanupWebRtcAudioDecoderPrimer: vi.fn(),
  getAudioTrackStreamKey: vi.fn(),
  primeWebRtcAudioDecoder: vi.fn(),
}));
// The coordinator attaches, resumes, interrupts and detaches through the real
// receive slot (network/system-audio-receive-slot.ts), which writes the
// receiving flag and the 'system-audio' owner claim. This suite hand-mocks
// core/state, so it cannot see those writes: the real-state receive-slot
// contract suites pin them (Phase 5 C4-5 moved this suite's assertions on
// them there), and they are stubs here. The graph assertions below read the
// mocked Web Audio seam.
vi.mock('../../player/ownership.ts', () => ({
  claimPlaybackOwner: vi.fn(),
  isSystemAudioPlaceholderMeta: (meta: { systemAudioPlaceholder?: boolean } | null) =>
    meta?.systemAudioPlaceholder === true,
  setSystemAudioReceiving: vi.fn(),
}));
vi.mock('../../core/state.ts', () => ({
  getState: (path: string) => {
    if (path === 'room.context') {
      return mocks.roomContextKind === 'pro'
        ? {
            kind: 'pro',
            roomCode: '000001',
            participantId: 'participant_local1',
            capabilities: ['queue.mutate'],
          }
        : { kind: 'standard' };
    }
    if (path === 'playback.mode') return mocks.playbackMode;
    if (path === 'player.currentTrackMeta') {
      return receivePlaceholder.current ? { systemAudioPlaceholder: true } : null;
    }
    if (path === 'network.hostConn') return null;
    return null;
  },
}));

import {
  acceptProSystemAudioHeartbeatState,
  announceProSystemAudioShareEnd,
  acquireLocalProSystemAudioLease,
  bindProSystemAudioSession,
  configureProSystemAudioService,
  getProSystemAudioViewState,
  publishLocalProSystemAudio,
  refreshProSystemAudioState,
  releaseLocalProSystemAudioLease,
  registerProSystemAudioServiceListeners,
  resetProSystemAudioService,
  resetProSystemAudioRetries,
  resumeHiddenProSystemAudioPlaybackRestore,
} from '../system-audio-service.ts';
import {
  beginLocalProSystemAudioLeaseAttempt,
  canPublishProSystemAudioWithCurrentCoordinator,
  restoreProPlaybackAfterSystemAudioRelease,
} from '../system-audio-bridge.ts';
import { registerSystemAudioReceiveRoute } from '../../network/system-audio-receive-slot.ts';

const LOCAL_ID = 'participant_local1';
const REMOTE_ID = 'participant_remote1';
const LEASE_ID = 'L'.repeat(43);

const api = {
  getSystemAudioState: vi.fn(),
  acquireSystemAudioLease: vi.fn(),
  commitSystemAudioPublication: vi.fn(),
  heartbeatSystemAudioLease: vi.fn(),
  releaseSystemAudioLease: vi.fn(),
};

function snapshot(incarnation = 'presence_local_01', roomCode = '000001'): ProRoomSnapshot {
  return proSnapshot({
    roomCode,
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
      updatedAtMs: 0,
    },
    presence: {
      coordinatorEpoch: 1,
      revision: 1,
      participants: [
        {
          participantId: LOCAL_ID,
          memberId: 'member_local_0001',
          memberDisplayNumber: 1,
          isAuthenticated: true,
          displayName: 'Local member',
          devicePlatform: 'other',
          role: 'member',
          capabilities: [
            'queue.mutate',
            'playback.control',
            'effects.control',
            'asset.upload',
            'members.manage',
          ],
          joinedAtMs: 1,
        },
        {
          participantId: REMOTE_ID,
          memberId: 'member_remote_0001',
          memberDisplayNumber: 2,
          isAuthenticated: false,
          displayName: 'Remote member',
          devicePlatform: 'other',
          role: 'member',
          capabilities: [],
          joinedAtMs: 2,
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
      memberId: 'member_local_0001',
      memberDisplayNumber: 1,
      isAuthenticated: true,
      participantId: LOCAL_ID,
      presenceIncarnationId: incarnation,
      displayName: 'Local member',
      role: 'member',
      capabilities: [
        'queue.mutate',
        'playback.control',
        'effects.control',
        'asset.upload',
        'members.manage',
      ],
    },
    administrators: [
      {
        memberId: 'member_owner_0001',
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
        onlineDeviceCount: 0,
      },
    ],
  });
}

function idle(generation = 0): ProRoomSystemAudioState {
  return {
    generation,
    status: 'idle',
    ownerParticipantId: null,
    claimExpiresAt: null,
    liveExpiresAt: null,
    publication: null,
  };
}

function preparing(generation = 1): Extract<ProRoomSystemAudioState, { status: 'preparing' }> {
  return {
    generation,
    status: 'preparing',
    ownerParticipantId: LOCAL_ID,
    claimExpiresAt: 1_900_000_045_000,
    liveExpiresAt: null,
    publication: null,
  };
}

function live(generation = 1): Extract<ProRoomSystemAudioState, { status: 'live' }> {
  return {
    generation,
    status: 'live',
    ownerParticipantId: REMOTE_ID,
    claimExpiresAt: null,
    liveExpiresAt: 1_900_007_200_000,
    publication: {
      publicationId: 'publication_00001',
      sessionId: 'realtime_session_01',
      track: { trackName: 'audio-stereo', mid: '0' },
    },
  };
}

function localLive(generation = 1): ProRoomSystemAudioState {
  return {
    ...live(generation),
    ownerParticipantId: LOCAL_ID,
  };
}

function directLive(
  ownerParticipantId = REMOTE_ID,
  generation = 1,
  publicationId = 'publication_00001',
): Extract<ProRoomSystemAudioState, { status: 'live' }> {
  return {
    generation,
    status: 'live',
    ownerParticipantId,
    claimExpiresAt: null,
    liveExpiresAt: null,
    publication: {
      publicationId,
      transport: 'lan-direct',
      protocolVersion: 2,
    },
  };
}

/** The PRO Worker answers an SFU live with its media deadline and a LAN-direct one with null. */
function localLiveWithPublication(
  publication: ProRoomSystemAudioPublication,
  generation = 1,
): Extract<ProRoomSystemAudioState, { status: 'live' }> {
  return {
    generation,
    status: 'live',
    ownerParticipantId: LOCAL_ID,
    claimExpiresAt: null,
    liveExpiresAt: 'sessionId' in publication ? 1_900_007_200_000 : null,
    publication,
  };
}

function directDescriptor(
  options: ProSystemAudioDirectAttemptOptions,
): ProSystemAudioDirectPublicationDescriptor {
  return {
    publicationId: options.publicationId,
    transport: 'lan-direct',
    protocolVersion: 2,
  };
}

function sfuEventDescriptor(sessionId = 'realtime_session_01', generation = 1) {
  return {
    version: 2,
    sessionId,
    track: { trackName: 'audio-stereo', mid: '0' },
    generation,
    expiresAt: 1_900_007_200_000,
  };
}

function snapshotWithLateParticipant(): ProRoomSnapshot {
  const next = snapshot();
  next.presence.participants.push({
    participantId: 'participant_late_0001',
    memberId: 'member_late_0001',
    memberDisplayNumber: 3,
    isAuthenticated: false,
    displayName: 'Late member',
    devicePlatform: 'other',
    role: 'member',
    capabilities: [],
    joinedAtMs: 3,
  });
  return next;
}

function snapshotWithoutRemoteParticipant(): ProRoomSnapshot {
  const next = snapshot();
  next.presence.participants = next.presence.participants.filter(
    (participant) => participant.participantId === LOCAL_ID,
  );
  return next;
}

function snapshotWithRemoteTakeover(joinedAtMs: number): ProRoomSnapshot {
  const next = snapshot();
  const remote = next.presence.participants.find(
    (participant) => participant.participantId === REMOTE_ID,
  );
  if (remote) remote.joinedAtMs = joinedAtMs;
  return next;
}

function snapshotWithOversizedPresence(): ProRoomSnapshot {
  const next = snapshot();
  for (let index = 3; index <= 5; index += 1) {
    next.presence.participants.push({
      participantId: `participant_extra_000${index}`,
      memberId: `member_extra_000${index}`,
      memberDisplayNumber: index,
      isAuthenticated: false,
      displayName: `Extra member ${index}`,
      devicePlatform: 'other',
      role: 'member',
      capabilities: [],
      joinedAtMs: index,
    });
  }
  return next;
}

function installAudioGraphHarness() {
  const sources: Array<{
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  const merger = {
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const widenerInput = {};
  mocks.getAudioContext.mockReturnValue({
    createChannelMerger: vi.fn(() => merger),
    createMediaStreamSource: vi.fn(() => {
      const source = { connect: vi.fn(), disconnect: vi.fn() };
      sources.push(source);
      return source;
    }),
  });
  mocks.getWidener.mockReturnValue({ input: widenerInput });
  vi.stubGlobal(
    'MediaStream',
    class MockMediaStream {
      constructor(readonly tracks: MediaStreamTrack[]) {}
    },
  );
  return { sources, merger, widenerInput };
}

/** SFU publishes started as the share's held fallback (9.0.28), and every other one. */
const heldPublishes = () =>
  mocks.publish.mock.calls.filter(([options]) => options?.holdMedia === true);
const unheldPublishes = () =>
  mocks.publish.mock.calls.filter(([options]) => options?.holdMedia !== true);

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeAll(() => {
  // The Standard SFU route as the slot sees it: only its retire.
  registerSystemAudioReceiveRoute('standard-sfu', { retire: mocks.cleanupLegacySubscriber });
  configureProSystemAudioService(api as unknown as ProRoomApiClient, mocks.restorePlayback);
  registerProSystemAudioServiceListeners();
});

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks keeps queued once-values and implementations; reset every
  // mock a test queues on, so leftovers never reach the next test in any order.
  for (const fn of Object.values(api)) fn.mockReset();
  mocks.restorePlayback.mockReset().mockResolvedValue(true);
  mocks.roomContextKind = 'pro';
  mocks.playbackMode = 'none';
  receivePlaceholder.current = false;
  mocks.hasReception.mockReset().mockReturnValue(false);
  mocks.awaitTrustedReceptionBoundary.mockReset().mockResolvedValue(true);
  mocks.initAudio.mockReset().mockResolvedValue(undefined);
  mocks.subscribe.mockReset().mockResolvedValue(undefined);
  mocks.broadcastSystemMessage.mockReset();
  mocks.getAudioContext.mockReset();
  mocks.getWidener.mockReset();
  mocks.publish.mockReset().mockResolvedValue({
    sessionId: 'realtime_session_01',
    track: { trackName: 'audio-stereo', mid: '0' },
  });
  mocks.releaseHold.mockReset().mockResolvedValue(undefined);
  mocks.holdReady.mockReset().mockReturnValue(true);
  mocks.attemptDirect.mockReset().mockImplementation(() => {
    throw new Error('DIRECT_UNAVAILABLE');
  });
  mocks.activateDirect.mockReset().mockResolvedValue(true);
  mocks.reconcileDirect.mockReset().mockResolvedValue(true);
  mocks.resetDirect.mockClear();
  resetProSystemAudioService();
  bindProSystemAudioSession(snapshot());
});

afterEach(() => {
  vi.useRealTimers();
  resetProSystemAudioService();
  bus.clear();
  vi.unstubAllGlobals();
});

describe('PRO system-audio service orchestration', () => {
  async function startLocalShare(): Promise<void> {
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockResolvedValueOnce(localLive());
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
  }

  async function observeState(state: ProRoomSystemAudioState): Promise<void> {
    api.getSystemAudioState.mockResolvedValueOnce(state);
    await refreshProSystemAudioState();
  }

  it('restores an explicitly stopped owner only after authoritative idle and local teardown', async () => {
    vi.useFakeTimers();
    await startLocalShare();
    const released = deferred<ProRoomSystemAudioState>();
    api.releaseSystemAudioLease.mockReturnValueOnce(released.promise);
    restoreProPlaybackAfterSystemAudioRelease(() => true);
    const release = releaseLocalProSystemAudioLease();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).not.toHaveBeenCalled();
    released.resolve(idle(2));
    await release;
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).toHaveBeenCalledOnce();
    await observeState(idle(2));
    expect(mocks.restorePlayback).toHaveBeenCalledOnce();
  });

  it('resumes a receiver after live ends but not on initial idle or initial live', async () => {
    vi.useFakeTimers();
    await observeState(idle());
    expect(mocks.restorePlayback).not.toHaveBeenCalled();
    await observeState(live());
    expect(mocks.restorePlayback).not.toHaveBeenCalled();
    mocks.playbackMode = 'system-audio';
    await observeState(idle(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).toHaveBeenCalledOnce();
    expect(mocks.cleanupReception.mock.invocationCallOrder.at(-1)).toBeLessThan(
      mocks.restorePlayback.mock.invocationCallOrder[0],
    );
  });

  it('does not restore an unarmed owner stop or failed preparing publication', async () => {
    vi.useFakeTimers();
    await startLocalShare();
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(2));
    await releaseLocalProSystemAudioLease();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).not.toHaveBeenCalled();
    await observeState(preparing(3));
    restoreProPlaybackAfterSystemAudioRelease(() => true);
    await observeState(idle(4));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).not.toHaveBeenCalled();
  });

  it('restores receivers from current canonical playback after missed share generations', async () => {
    vi.useFakeTimers();
    await observeState(live());
    await observeState(idle(5));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).toHaveBeenCalledOnce();
  });

  it('retains observed receiver interruption through a successor preparing share', async () => {
    vi.useFakeTimers();
    await observeState(live());
    await observeState({ ...preparing(3), ownerParticipantId: REMOTE_ID });
    expect(mocks.restorePlayback).not.toHaveBeenCalled();
    await observeState(idle(4));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).toHaveBeenCalledOnce();
  });

  it('retains unfinished receiver restoration when another share starts preparing', async () => {
    vi.useFakeTimers();
    mocks.restorePlayback.mockResolvedValueOnce(false);
    await observeState(live());
    await observeState(idle(2));
    await vi.advanceTimersByTimeAsync(0);
    const first = mocks.restorePlayback.mock.calls[0][0];
    await observeState({ ...preparing(3), ownerParticipantId: REMOTE_ID });
    expect(first.isCurrent()).toBe(false);
    await observeState(idle(4));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(2);
  });

  it('retains the explicit restoration intent across lease release failure and retry', async () => {
    vi.useFakeTimers();
    await startLocalShare();
    restoreProPlaybackAfterSystemAudioRelease(() => true);
    api.releaseSystemAudioLease.mockRejectedValueOnce(new Error('temporary release failure'));
    api.getSystemAudioState.mockResolvedValueOnce(localLive());
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(2));
    await expect(releaseLocalProSystemAudioLease()).rejects.toThrow('temporary release failure');
    expect(mocks.restorePlayback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_500);
    expect(mocks.restorePlayback).toHaveBeenCalledOnce();
  });

  it('keeps clock/API restoration retries owned and backs off until recovery', async () => {
    vi.useFakeTimers();
    mocks.restorePlayback.mockResolvedValue(false);
    await observeState(live());
    await observeState(idle(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(250 + 1_000 + 2_500 + 5_000);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(5);
    const liveness = mocks.restorePlayback.mock.calls[0][0];
    expect(liveness.isCurrent()).toBe(true);
    mocks.restorePlayback.mockRejectedValueOnce(new Error('temporary heartbeat failure'));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(6);
    mocks.restorePlayback.mockResolvedValue(true);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(7);
    expect(liveness.isCurrent()).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(7);
  });

  it('holds restoration retries while hidden and resumes them when shown, without a cap', async () => {
    vi.useFakeTimers();
    const page = { visibilityState: 'visible' as DocumentVisibilityState };
    vi.stubGlobal('document', page);
    mocks.restorePlayback.mockResolvedValue(false);
    await observeState(live());
    page.visibilityState = 'hidden';
    await observeState(idle(2));
    await vi.advanceTimersByTimeAsync(0);
    // A share that ends in the background still gets its first attempt.
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(1);
    expect(getManagedTimer('pro-system-audio-playback-restore')).toBeNull();

    page.visibilityState = 'visible';
    resumeHiddenProSystemAudioPlaybackRestore();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(2);
    // A retry timer that fires while hidden waits for the page as well.
    page.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(2);
    page.visibilityState = 'visible';
    mocks.restorePlayback.mockResolvedValue(true);
    resumeHiddenProSystemAudioPlaybackRestore();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(3);
    resumeHiddenProSystemAudioPlaybackRestore();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.restorePlayback).toHaveBeenCalledTimes(3);
  });

  it('applies heartbeat system audio like the GET, only for the bound presence', async () => {
    await observeState(directLive());
    expect(getProSystemAudioViewState()).toMatchObject({ phase: 'live', generation: 1 });

    // Another incarnation's heartbeat cannot end this tab's view of the share.
    acceptProSystemAudioHeartbeatState(idle(2), snapshot('presence_local_02'));
    expect(getProSystemAudioViewState()).toMatchObject({ phase: 'live', generation: 1 });

    // An authenticated reply may carry the one-way LAN-direct -> SFU promotion,
    // which a peer fanout could not apply.
    acceptProSystemAudioHeartbeatState(live(), snapshot());
    expect(getProSystemAudioViewState().publication).toEqual(live().publication);
    await vi.waitFor(() => expect(mocks.subscribe).toHaveBeenCalled());

    // An older or conflicting reply is contained instead of thrown.
    acceptProSystemAudioHeartbeatState(idle(0), snapshot());
    acceptProSystemAudioHeartbeatState(
      { ...live(), publication: { ...live().publication, sessionId: 'realtime_session_02' } },
      snapshot(),
    );
    expect(getProSystemAudioViewState()).toMatchObject({ phase: 'live', generation: 1 });

    acceptProSystemAudioHeartbeatState(idle(2), snapshot());
    expect(getProSystemAudioViewState()).toMatchObject({ phase: 'idle', generation: 2 });
    expect(api.getSystemAudioState).toHaveBeenCalledOnce();
  });

  it.each(['new-share', 'room-reset', 'new-incarnation', 'capture-cancelled'] as const)(
    'invalidates restoration and retries on %s',
    async (boundary) => {
      vi.useFakeTimers();
      await startLocalShare();
      let captureCurrent = true;
      restoreProPlaybackAfterSystemAudioRelease(() => captureCurrent);
      mocks.restorePlayback.mockResolvedValue(false);
      api.releaseSystemAudioLease.mockResolvedValueOnce(idle(2));
      await releaseLocalProSystemAudioLease();
      await vi.advanceTimersByTimeAsync(0);
      const liveness = mocks.restorePlayback.mock.calls[0][0];
      expect(liveness.isCurrent()).toBe(true);
      if (boundary === 'new-share') await observeState(live(3));
      if (boundary === 'room-reset') resetProSystemAudioService();
      if (boundary === 'new-incarnation') bindProSystemAudioSession(snapshot('presence_local_02'));
      if (boundary === 'capture-cancelled') captureCurrent = false;
      expect(liveness.isCurrent()).toBe(false);
      await vi.advanceTimersByTimeAsync(500);
      expect(mocks.restorePlayback).toHaveBeenCalledOnce();
    },
  );

  it('does not revive an old explicit stop after a newer share generation is observed', async () => {
    vi.useFakeTimers();
    await startLocalShare();
    restoreProPlaybackAfterSystemAudioRelease(() => true);
    await observeState(live(3));
    // New receiver lifecycle owns the later stop; the old owner callback cannot resume early.
    expect(mocks.restorePlayback).not.toHaveBeenCalled();
    await observeState(idle(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).not.toHaveBeenCalled();
  });

  it('allows every playback-capable member without browser-coordinator proof', async () => {
    expect(canPublishProSystemAudioWithCurrentCoordinator()).toBe(true);
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });

    await refreshProSystemAudioState();
    await expect(acquireLocalProSystemAudioLease()).resolves.toEqual(preparing());
  });

  it('derives publish eligibility from the current member capability snapshot', () => {
    const restricted = snapshot();
    restricted.viewer!.capabilities = restricted.viewer!.capabilities.filter(
      (capability) => capability !== 'playback.control',
    );
    bindProSystemAudioSession(restricted);
    expect(canPublishProSystemAudioWithCurrentCoordinator()).toBe(false);

    bindProSystemAudioSession(snapshot('presence_local_02'));
    expect(canPublishProSystemAudioWithCurrentCoordinator()).toBe(true);
  });

  it('announces a local authoritative publish and release exactly once', async () => {
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockResolvedValueOnce(localLive());
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    await releaseLocalProSystemAudioLease();

    expect(mocks.broadcastSystemMessage.mock.calls).toEqual([
      ['chat.system_audio_started_system_message'],
      ['chat.system_audio_stopped_system_message'],
    ]);
  });

  describe('the lines about this share in the room chat', () => {
    const START = ['chat.system_audio_started_system_message'];
    const END = ['chat.system_audio_stopped_system_message'];
    const chatLines = () => mocks.broadcastSystemMessage.mock.calls;

    beforeEach(() => {
      // Capture answers a lost lease with its own stop, which releases.
      bus.on('pro-system-audio:lease-lost', () => {
        void releaseLocalProSystemAudioLease().catch(() => undefined);
      });
    });

    async function failThePublisher(): Promise<void> {
      vi.useFakeTimers();
      mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
      await vi.advanceTimersByTimeAsync(2_500);
    }

    it('writes the end once when the room ends the share', async () => {
      await startLocalShare();
      await observeState(idle(1));
      await observeState(idle(1));
      await releaseLocalProSystemAudioLease();

      expect(chatLines()).toEqual([START, END]);
    });

    it('writes no second start when the publisher recovers, and one end after it', async () => {
      await startLocalShare();
      api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1)).mockResolvedValueOnce(idle(2));
      api.acquireSystemAudioLease.mockResolvedValueOnce({
        systemAudio: preparing(2),
        leaseId: 'N'.repeat(43),
      });
      api.commitSystemAudioPublication.mockResolvedValueOnce(localLive(2));
      await failThePublisher();
      expect(getProSystemAudioViewState()).toMatchObject({ phase: 'live', generation: 2 });
      expect(chatLines()).toEqual([START]);

      await releaseLocalProSystemAudioLease();
      expect(chatLines()).toEqual([START, END]);
    });

    it.each(['the new lease', 'the new publication'] as const)(
      'writes the end once when a recovery fails at %s',
      async (step) => {
        await startLocalShare();
        api.releaseSystemAudioLease.mockResolvedValue(idle(2)).mockResolvedValueOnce(idle(1));
        if (step === 'the new lease') {
          api.acquireSystemAudioLease.mockRejectedValueOnce(new Error('offline'));
        } else {
          api.acquireSystemAudioLease.mockResolvedValueOnce({
            systemAudio: preparing(2),
            leaseId: 'N'.repeat(43),
          });
          mocks.publish.mockRejectedValue(new Error('SFU unavailable'));
        }
        await failThePublisher();
        await vi.advanceTimersByTimeAsync(10_000);

        expect(chatLines()).toEqual([START, END]);
      },
    );

    it('writes the end when a stop whose release failed is confirmed by the room later', async () => {
      await startLocalShare();
      bus.clear('pro-system-audio:lease-lost');
      api.releaseSystemAudioLease.mockRejectedValueOnce(new Error('offline'));
      api.getSystemAudioState.mockRejectedValueOnce(new Error('offline'));
      await expect(releaseLocalProSystemAudioLease()).rejects.toThrow('offline');
      expect(chatLines()).toEqual([START]);

      await observeState(idle(1));
      expect(chatLines()).toEqual([START, END]);
    });

    it("leaves the end out when another device's share is already on", async () => {
      await startLocalShare();
      await observeState(live(2));

      expect(chatLines()).toEqual([START]);
    });

    it('starts over with the next share', async () => {
      await startLocalShare();
      await observeState(idle(1));
      api.acquireSystemAudioLease.mockResolvedValueOnce({
        systemAudio: preparing(2),
        leaseId: LEASE_ID,
      });
      api.commitSystemAudioPublication.mockResolvedValueOnce(localLive(2));
      await acquireLocalProSystemAudioLease();
      await publishLocalProSystemAudio({} as MediaStreamTrack);

      expect(chatLines()).toEqual([START, END, START]);
    });

    it('stays silent when the room is left, unless the same room is entered again', async () => {
      await startLocalShare();
      resetProSystemAudioService();
      bindProSystemAudioSession(snapshot('presence_local_02'));
      announceProSystemAudioShareEnd();
      expect(chatLines()).toEqual([START]);

      await startLocalShare();
      const announcedRoom = resetProSystemAudioService();
      expect(announcedRoom).toBe('000001');
      bindProSystemAudioSession(snapshot('presence_local_03'));
      // Capture's own stop ends here, before the room's channel is back.
      await releaseLocalProSystemAudioLease();
      expect(chatLines()).toEqual([START, START]);
      announceProSystemAudioShareEnd(announcedRoom);
      expect(chatLines()).toEqual([START, START, END]);
    });
  });

  it('keeps a successor publish flight and heartbeat intact when a shared-grant predecessor releases', async () => {
    const acquireGrant = deferred<{
      systemAudio: ProRoomSystemAudioState;
      leaseId: string;
    }>();
    const sfuPublish = deferred<{
      sessionId: string;
      track: { trackName: string; mid: string };
    }>();
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockReturnValueOnce(acquireGrant.promise);
    api.commitSystemAudioPublication.mockResolvedValueOnce(localLive());
    mocks.publish.mockReturnValueOnce(sfuPublish.promise);
    await refreshProSystemAudioState();

    const predecessor = beginLocalProSystemAudioLeaseAttempt();
    const successor = beginLocalProSystemAudioLeaseAttempt();
    acquireGrant.resolve({ systemAudio: preparing(), leaseId: LEASE_ID });
    await Promise.all([predecessor.result, successor.result]);

    const publish = publishLocalProSystemAudio({} as MediaStreamTrack);
    await vi.waitFor(() => expect(mocks.publish).toHaveBeenCalledTimes(1));
    mocks.stopPublisher.mockClear();

    await expect(predecessor.releaseIfCurrent()).resolves.toEqual(preparing());
    expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
    expect(mocks.stopPublisher).not.toHaveBeenCalled();

    sfuPublish.resolve({
      sessionId: 'realtime_session_01',
      track: { trackName: 'audio-stereo', mid: '0' },
    });
    await publish;

    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).not.toBeNull();
    await predecessor.releaseIfCurrent();
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).not.toBeNull();
    expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
    expect(mocks.stopPublisher).not.toHaveBeenCalled();

    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
    await releaseLocalProSystemAudioLease();
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).toBeNull();
  });

  describe('a claim after the share window returned', () => {
    const claim = (generation: number, letter: string) => ({
      systemAudio: preparing(generation),
      leaseId: letter.repeat(43),
    });

    async function press() {
      vi.useFakeTimers();
      await observeState(idle());
      api.acquireSystemAudioLease.mockResolvedValueOnce(claim(1, 'L'));
      const attempt = beginLocalProSystemAudioLeaseAttempt();
      await attempt.result;
      return attempt;
    }

    it('goes on unchanged while it is fresh', async () => {
      const attempt = await press();
      await vi.advanceTimersByTimeAsync(20_000);
      await attempt.confirmClaim();
      expect(api.acquireSystemAudioLease).toHaveBeenCalledOnce();
      expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
    });

    it.each(['ran out', 'is about to run out'])('is taken again when it %s', async (end) => {
      const attempt = await press();
      await vi.advanceTimersByTimeAsync(40_000);
      if (end === 'ran out') await observeState(idle(1));
      else api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
      api.acquireSystemAudioLease.mockResolvedValueOnce(claim(2, 'N'));
      await attempt.confirmClaim();
      expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(end === 'ran out' ? 0 : 1);

      // The share publishes on the new claim, and the attempt's own rollback
      // releases that one.
      api.commitSystemAudioPublication.mockResolvedValueOnce(localLive(2));
      await publishLocalProSystemAudio({} as MediaStreamTrack);
      expect(api.commitSystemAudioPublication.mock.calls[0]?.[0]).toMatchObject({
        generation: 2,
        leaseId: 'N'.repeat(43),
      });
      api.releaseSystemAudioLease.mockResolvedValueOnce(idle(2));
      await attempt.releaseIfCurrent();
      expect(api.releaseSystemAudioLease.mock.calls.at(-1)?.[0]).toMatchObject({
        generation: 2,
        leaseId: 'N'.repeat(43),
      });
    });

    it('is refused while another device holds the share', async () => {
      const attempt = await press();
      await observeState({ ...preparing(2), ownerParticipantId: REMOTE_ID });
      await expect(attempt.confirmClaim()).rejects.toThrow('OWNED_BY_ANOTHER_PARTICIPANT');
      expect(api.acquireSystemAudioLease).toHaveBeenCalledOnce();
      await attempt.releaseIfCurrent();
      expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
    });
  });

  it('makes an old-session attempt release side-effect-free after a new session is live', async () => {
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(idle(1));
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({ systemAudio: preparing(), leaseId: LEASE_ID })
      .mockResolvedValueOnce({ systemAudio: preparing(2), leaseId: 'N'.repeat(43) });
    api.commitSystemAudioPublication.mockResolvedValueOnce(localLive(2));
    await refreshProSystemAudioState();
    const predecessor = beginLocalProSystemAudioLeaseAttempt();
    await predecessor.result;

    bindProSystemAudioSession(snapshot('presence_local_02', '000002'));
    await refreshProSystemAudioState();
    const successor = beginLocalProSystemAudioLeaseAttempt();
    await successor.result;
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).not.toBeNull();
    api.releaseSystemAudioLease.mockClear();
    mocks.stopPublisher.mockClear();

    await expect(predecessor.releaseIfCurrent()).resolves.toEqual(localLive(2));

    expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
    expect(mocks.stopPublisher).not.toHaveBeenCalled();
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).not.toBeNull();

    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(2));
    await releaseLocalProSystemAudioLease();
  });

  it('retries a transient current scoped release without duplicating handle teardown', async () => {
    vi.useFakeTimers();
    const releaseFailure = new Error('transient release failure');
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(preparing());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.releaseSystemAudioLease
      .mockRejectedValueOnce(releaseFailure)
      .mockResolvedValueOnce(idle(1));

    await refreshProSystemAudioState();
    const attempt = beginLocalProSystemAudioLeaseAttempt();
    await attempt.result;

    const firstRelease = attempt.releaseIfCurrent();
    const duplicateRelease = attempt.releaseIfCurrent();
    expect(duplicateRelease).toBe(firstRelease);
    await expect(firstRelease).rejects.toBe(releaseFailure);

    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(getManagedTimer('pro-system-audio-lease-release-retry')).not.toBeNull();

    await vi.advanceTimersByTimeAsync(2_500);

    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(2);
    expect(api.releaseSystemAudioLease.mock.calls[1]?.[0]).toEqual({
      code: '000001',
      generation: 1,
      leaseId: LEASE_ID,
    });
    expect(getManagedTimer('pro-system-audio-lease-release-retry')).toBeNull();
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'idle',
      generation: 1,
    });
  });

  it('does not announce a remote live share discovered during refresh', async () => {
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(live());

    await refreshProSystemAudioState();
    await refreshProSystemAudioState();
    await Promise.resolve();

    expect(mocks.broadcastSystemMessage).not.toHaveBeenCalled();
    expect(mocks.subscribe).toHaveBeenCalledWith(
      {
        version: 2,
        sessionId: 'realtime_session_01',
        generation: 1,
        expiresAt: 1_900_007_200_000,
        track: { trackName: 'audio-stereo', mid: '0' },
      },
      { noticeAt: expect.any(Number) },
    );
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it('does not subscribe the active publisher back to its own SFU feed', async () => {
    api.getSystemAudioState.mockResolvedValueOnce(localLive());

    await refreshProSystemAudioState();
    await Promise.resolve();

    expect(mocks.subscribe).not.toHaveBeenCalled();
  });

  it('a proven LAN-direct stops the held publisher before committing the 9.0.26 lan-direct shape and never releases it', async () => {
    const track = { id: 'capture-stereo' } as MediaStreamTrack;
    const lan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
    mocks.attemptDirect.mockReturnValue(lan.promise);
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementationOnce(async (request) =>
      localLiveWithPublication(request.publication),
    );

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    const publishing = publishLocalProSystemAudio(track);
    await vi.waitFor(() => expect(heldPublishes()).toHaveLength(1));
    expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();
    mocks.stopPublisher.mockClear();
    lan.resolve(directDescriptor(mocks.attemptDirect.mock.calls[0]![0]));
    const state = await publishing;

    expect(mocks.attemptDirect).toHaveBeenCalledWith({
      track,
      generation: 1,
      publicationId: expect.any(String),
      targets: [{ participantId: REMOTE_ID, routeToken: 'joined-at:2' }],
    });
    expect(unheldPublishes()).toEqual([]);
    expect(mocks.releaseHold).not.toHaveBeenCalled();
    expect(mocks.reportCommitted).not.toHaveBeenCalled();
    expect(mocks.stopPublisher).toHaveBeenCalledTimes(1);
    expect(mocks.stopPublisher.mock.invocationCallOrder[0]).toBeLessThan(
      api.commitSystemAudioPublication.mock.invocationCallOrder[0]!,
    );
    expect(mocks.beginPublisherPreflight).toHaveBeenCalledTimes(1);
    // The held publish consumed the preflight, so no handle is left to cancel.
    expect(mocks.cancelPublisherPreflight.mock.calls.filter(([handle]) => handle != null)).toEqual(
      [],
    );
    expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1);
    expect(api.commitSystemAudioPublication.mock.calls[0]?.[0].publication).toEqual({
      publicationId: state.publication?.publicationId,
      transport: 'lan-direct',
      protocolVersion: 2,
    });
    expect(api.commitSystemAudioPublication).toHaveBeenCalledWith(
      expect.objectContaining({
        generation: 1,
        publication: {
          publicationId: state.publication?.publicationId,
          transport: 'lan-direct',
          protocolVersion: 2,
        },
      }),
      undefined,
    );
    expect(getManagedTimer('pro-system-audio-publisher-retry')).toBeNull();
    expect(mocks.activateDirect).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerParticipantId: LOCAL_ID,
        generation: 1,
        publicationId: state.publication?.publicationId,
        targets: [{ participantId: REMOTE_ID, routeToken: 'joined-at:2' }],
      }),
    );
  });

  it.each(['activation', 'reconciliation'] as const)(
    'does not complete a stopped direct publication after delayed %s',
    async (boundary) => {
      const pending = deferred<boolean>();
      mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
      const delayed = boundary === 'activation' ? mocks.activateDirect : mocks.reconcileDirect;
      delayed.mockReturnValue(pending.promise);
      api.getSystemAudioState.mockResolvedValueOnce(idle());
      api.acquireSystemAudioLease.mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      });
      api.commitSystemAudioPublication.mockImplementationOnce(async (request) =>
        localLiveWithPublication(request.publication),
      );
      api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
      await refreshProSystemAudioState();
      await acquireLocalProSystemAudioLease();
      const publishing = publishLocalProSystemAudio({ id: 'capture-a' } as MediaStreamTrack);
      const outcome = publishing.then(
        () => 'published',
        () => 'superseded',
      );
      await vi.waitFor(() => expect(delayed.mock.calls.length).toBeGreaterThanOrEqual(2));
      await releaseLocalProSystemAudioLease();
      mocks.broadcastSystemMessage.mockClear();
      pending.resolve(false);

      expect(await outcome).toBe('superseded');
      expect(mocks.broadcastSystemMessage).not.toHaveBeenCalled();
      expect(getProSystemAudioViewState().phase).toBe('idle');
      expect(getManagedTimer('pro-system-audio-lease-heartbeat')).toBeNull();
    },
  );

  it('does not promote a replacement direct publication when a stale activation fails', async () => {
    const staleActivation = deferred<boolean>();
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    mocks.activateDirect.mockImplementation((activation) =>
      activation.generation === 1 ? staleActivation.promise : Promise.resolve(true),
    );
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(idle(1));
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({ systemAudio: preparing(), leaseId: LEASE_ID })
      .mockResolvedValueOnce({ systemAudio: preparing(2), leaseId: LEASE_ID });
    api.commitSystemAudioPublication.mockImplementation(async (request) =>
      localLiveWithPublication(request.publication, request.generation),
    );
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    const publishing = publishLocalProSystemAudio({ id: 'capture-a' } as MediaStreamTrack);
    const outcome = publishing.then(
      () => 'published',
      () => 'superseded',
    );
    await vi.waitFor(() =>
      expect(mocks.activateDirect.mock.calls.length).toBeGreaterThanOrEqual(2),
    );

    bindProSystemAudioSession(snapshot('presence_local_02'));
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    const replacement = await publishLocalProSystemAudio({ id: 'capture-b' } as MediaStreamTrack);
    mocks.broadcastSystemMessage.mockClear();
    mocks.resetDirect.mockClear();
    mocks.stopPublisher.mockClear();
    const heartbeat = getManagedTimer('pro-system-audio-lease-heartbeat');
    expect(heartbeat).not.toBeNull();
    staleActivation.resolve(false);

    expect(await outcome).toBe('superseded');
    // Only the two shares' held fallbacks: no promotion of either publication.
    expect(heldPublishes()).toHaveLength(2);
    expect(unheldPublishes()).toEqual([]);
    expect(mocks.broadcastSystemMessage).not.toHaveBeenCalled();
    expect(mocks.resetDirect).not.toHaveBeenCalled();
    expect(mocks.stopPublisher).not.toHaveBeenCalled();
    expect(getProSystemAudioViewState().generation).toBe(replacement.generation);
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).toBe(heartbeat);
  });

  it('fences an authoritative local-direct activation to the latest known presence snapshot', async () => {
    const authority = deferred<ProRoomSystemAudioState>();
    api.getSystemAudioState.mockReturnValueOnce(authority.promise);

    const refresh = refreshProSystemAudioState();
    bindProSystemAudioSession(snapshotWithLateParticipant());
    authority.resolve(directLive(LOCAL_ID));
    await refresh;

    await vi.waitFor(() => expect(mocks.activateDirect).toHaveBeenCalled());
    expect(mocks.activateDirect).toHaveBeenCalledWith({
      ownerParticipantId: LOCAL_ID,
      generation: 1,
      publicationId: 'publication_00001',
      targets: [
        { participantId: REMOTE_ID, routeToken: 'joined-at:2' },
        { participantId: 'participant_late_0001', routeToken: 'joined-at:3' },
      ],
    });
  });

  it('falls back when presence changes between direct probing and post-commit activation', async () => {
    const commit = deferred<ProRoomSystemAudioState>();
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    mocks.activateDirect.mockImplementation(async (activation) => activation.targets?.length === 1);
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication
      .mockReturnValueOnce(commit.promise)
      .mockImplementationOnce(async (request) => localLiveWithPublication(request.publication));
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();

    const publish = publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    await vi.waitFor(() => expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1));
    const probedPublication = api.commitSystemAudioPublication.mock.calls[0]?.[0].publication;
    bindProSystemAudioSession(snapshotWithLateParticipant());
    commit.resolve(localLiveWithPublication(probedPublication!));
    await publish;

    const latestTargets = [
      { participantId: REMOTE_ID, routeToken: 'joined-at:2' },
      { participantId: 'participant_late_0001', routeToken: 'joined-at:3' },
    ];
    // The share's held fallback, then the promotion's own publish.
    await vi.waitFor(() => expect(unheldPublishes()).toHaveLength(1));
    expect(heldPublishes()).toHaveLength(1);
    expect(mocks.publish).toHaveBeenCalledTimes(2);
    expect(mocks.activateDirect.mock.calls.length).toBeGreaterThan(0);
    expect(
      mocks.activateDirect.mock.calls.every(
        ([activation]) => JSON.stringify(activation.targets) === JSON.stringify(latestTargets),
      ),
    ).toBe(true);
    expect(mocks.reconcileDirect).not.toHaveBeenCalled();
  });

  it.each(['sharer', 'listener'] as const)(
    'names the share being prepared and the devices present when a room change reaches the %s',
    async (side) => {
      const ownerParticipantId = side === 'sharer' ? LOCAL_ID : REMOTE_ID;
      api.getSystemAudioState.mockResolvedValueOnce({ ...preparing(3), ownerParticipantId });
      await refreshProSystemAudioState();
      mocks.resetDirect.mockClear();

      bindProSystemAudioSession(snapshotWithLateParticipant());

      expect(mocks.resetDirect.mock.calls).toEqual([
        [
          {
            notifyPeers: false,
            roomState: {
              generation: 3,
              preparingOwnerParticipantId: ownerParticipantId,
              targets: [
                { participantId: REMOTE_ID, routeToken: 'joined-at:2' },
                { participantId: 'participant_late_0001', routeToken: 'joined-at:3' },
              ],
            },
          },
        ],
      ]);
    },
  );

  it.each(['returns null', 'rejects'] as const)(
    'a failed LAN-direct (the probe %s) releases the held publication and commits its descriptor with no second publish',
    async (failure) => {
      if (failure === 'returns null') mocks.attemptDirect.mockResolvedValueOnce(null);
      else mocks.attemptDirect.mockRejectedValueOnce(new Error('direct negotiation failed'));
      api.getSystemAudioState.mockResolvedValueOnce(idle());
      api.acquireSystemAudioLease.mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      });
      api.commitSystemAudioPublication.mockImplementationOnce(async (request) =>
        localLiveWithPublication(request.publication),
      );

      await refreshProSystemAudioState();
      await acquireLocalProSystemAudioLease();
      const state = await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);

      expect(mocks.attemptDirect).toHaveBeenCalledTimes(1);
      expect(mocks.publish).toHaveBeenCalledTimes(1);
      expect(mocks.publish).toHaveBeenCalledWith(
        expect.objectContaining({ holdMedia: true }),
        expect.objectContaining({ kind: 'pro-system-audio-sfu-publisher-preflight' }),
      );
      expect(mocks.cancelPublisherPreflight).not.toHaveBeenCalled();
      const held = await mocks.publish.mock.results[0]?.value;
      expect(mocks.releaseHold).toHaveBeenCalledTimes(1);
      expect(mocks.releaseHold).toHaveBeenCalledWith(held);
      expect(mocks.releaseHold.mock.invocationCallOrder[0]).toBeLessThan(
        api.commitSystemAudioPublication.mock.invocationCallOrder[0]!,
      );
      // Published only once the room committed it, before the deadline settles.
      expect(mocks.reportCommitted.mock.calls).toEqual([[held]]);
      expect(api.commitSystemAudioPublication.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.reportCommitted.mock.invocationCallOrder[0]!,
      );
      expect(mocks.reportCommitted.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.updatePublisherExpiry.mock.invocationCallOrder[0]!,
      );
      expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1);
      expect(api.commitSystemAudioPublication.mock.calls[0]?.[0].publication).toEqual({
        publicationId: state.publication?.publicationId,
        sessionId: 'realtime_session_01',
        track: { trackName: 'audio-stereo', mid: '0' },
      });
      expect(mocks.updatePublisherExpiry).toHaveBeenCalledWith(1_900_007_200_000);
      expect(mocks.activateDirect).not.toHaveBeenCalled();
    },
  );

  it('preserves publisher recovery when the initial SFU fails while commit is pending', async () => {
    const commit = deferred<ProRoomSystemAudioState>();
    const release = deferred<ProRoomSystemAudioState>();
    mocks.attemptDirect.mockResolvedValueOnce(null);
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockReturnValueOnce(commit.promise);
    api.releaseSystemAudioLease.mockReturnValueOnce(release.promise);
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();

    const publish = publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    await vi.waitFor(() => expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1));
    vi.useFakeTimers();
    mocks.sfuListener?.({
      type: 'publisher-state',
      state: 'failed',
      descriptor: sfuEventDescriptor(),
    });
    expect(getManagedTimer('pro-system-audio-publisher-retry')).not.toBeNull();
    const committedPublication = api.commitSystemAudioPublication.mock.calls[0]?.[0].publication;
    commit.resolve(localLiveWithPublication(committedPublication!));
    await expect(publish).resolves.toMatchObject({
      status: 'live',
      publication: { sessionId: 'realtime_session_01' },
    });

    expect(getManagedTimer('pro-system-audio-publisher-retry')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(2_500);
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
  });

  it('retains the health fence when the initial publisher fails after canonical settle', async () => {
    mocks.attemptDirect.mockResolvedValueOnce(null);
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementationOnce(async (request) =>
      localLiveWithPublication(request.publication),
    );
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    vi.useFakeTimers();
    mocks.broadcastSystemMessage.mockImplementationOnce(() => {
      mocks.sfuListener?.({
        type: 'publisher-state',
        state: 'failed',
        descriptor: sfuEventDescriptor(),
      });
    });

    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);

    expect(getManagedTimer('pro-system-audio-publisher-retry')).not.toBeNull();
  });

  it('keeps a zero-target direct publication entirely off the SFU APIs', async () => {
    bindProSystemAudioSession(snapshotWithoutRemoteParticipant());
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementationOnce(async (request) =>
      localLiveWithPublication(request.publication),
    );

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);

    expect(mocks.attemptDirect.mock.calls[0]?.[0].targets).toEqual([]);
    expect(mocks.publish).not.toHaveBeenCalled();
    expect(mocks.beginPublisherPreflight).not.toHaveBeenCalled();
    expect(mocks.subscribe).not.toHaveBeenCalled();
    expect(api.commitSystemAudioPublication.mock.calls[0]?.[0].publication).toMatchObject({
      transport: 'lan-direct',
      protocolVersion: 2,
    });
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).not.toBeNull();
  });

  it('promotes one live direct publication to the SFU when a late join cannot reconcile', async () => {
    let publicationId = '';
    mocks.attemptDirect.mockImplementation(async (options) => {
      publicationId = options.publicationId;
      return directDescriptor(options);
    });
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementation(async (request) =>
      localLiveWithPublication(request.publication),
    );

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    await vi.waitFor(() => expect(mocks.reconcileDirect).toHaveBeenCalled());
    await Promise.resolve();
    await Promise.resolve();

    mocks.publish.mockClear();
    mocks.resetDirect.mockClear();
    api.commitSystemAudioPublication.mockClear();
    mocks.reconcileDirect.mockReset().mockResolvedValueOnce(false).mockResolvedValue(true);
    const promotionStartedAt = Date.now();
    bindProSystemAudioSession(snapshotWithLateParticipant());

    await vi.waitFor(() => expect(mocks.publish).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1));
    expect(mocks.reconcileDirect).toHaveBeenCalledWith([
      { participantId: REMOTE_ID, routeToken: 'joined-at:2' },
      { participantId: 'participant_late_0001', routeToken: 'joined-at:3' },
    ]);
    expect(mocks.publish.mock.calls[0]?.[0].expiresAt).toBeGreaterThanOrEqual(
      promotionStartedAt + SYSTEM_AUDIO_SHARE_LIMIT_MS,
    );
    expect(mocks.publish.mock.calls[0]?.[0].expiresAt).toBeLessThanOrEqual(
      Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
    );
    expect(api.commitSystemAudioPublication.mock.calls[0]?.[0]).toMatchObject({
      generation: 1,
      publication: {
        publicationId,
        sessionId: 'realtime_session_01',
        track: { trackName: 'audio-stereo' },
      },
    });
    expect(mocks.resetDirect).toHaveBeenCalledWith({ notifyPeers: false });
    expect(mocks.updatePublisherExpiry).toHaveBeenCalledTimes(1);
  });

  it('retains direct routes through failed SFU provisioning and until a retry is committed', async () => {
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementation(async (request) =>
      localLiveWithPublication(request.publication),
    );
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    await vi.waitFor(() => expect(mocks.reconcileDirect).toHaveBeenCalled());
    await Promise.resolve();
    await Promise.resolve();

    vi.useFakeTimers();
    const publication = deferred<{
      sessionId: string;
      track: { trackName: string; mid: string };
    }>();
    const commit = deferred<ProRoomSystemAudioState>();
    mocks.publish
      .mockRejectedValueOnce(new Error('SFU unavailable'))
      .mockReturnValueOnce(publication.promise);
    api.commitSystemAudioPublication.mockReturnValueOnce(commit.promise);
    api.commitSystemAudioPublication.mockClear();
    mocks.resetDirect.mockClear();
    mocks.reconcileDirect.mockResolvedValue(false);
    bindProSystemAudioSession(snapshotWithLateParticipant());

    await vi.waitFor(() =>
      expect(getManagedTimer('pro-system-audio-direct-promotion-retry')).not.toBeNull(),
    );
    expect(mocks.resetDirect).not.toHaveBeenCalled();
    expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_500);
    expect(unheldPublishes()).toHaveLength(2);
    expect(mocks.resetDirect).not.toHaveBeenCalled();

    publication.resolve({
      sessionId: 'realtime_session_retry',
      track: { trackName: 'audio-stereo', mid: '0' },
    });
    await vi.waitFor(() => expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1));
    expect(mocks.resetDirect).not.toHaveBeenCalled();
    const committedPublication = api.commitSystemAudioPublication.mock.calls[0]![0].publication;
    commit.resolve(localLiveWithPublication(committedPublication));
    await vi.waitFor(() =>
      expect(getProSystemAudioViewState().publication).toEqual(committedPublication),
    );
    expect(mocks.resetDirect).toHaveBeenCalledWith({ notifyPeers: false });
  });

  it('backs failed SFU promotions off to 30 seconds, whatever asks in between, and restarts them on reconnect', async () => {
    let direct: ProRoomSystemAudioState | null = null;
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementation(
      async (request) => (direct = localLiveWithPublication(request.publication)),
    );
    api.heartbeatSystemAudioLease.mockImplementation(async () => direct);
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    vi.useFakeTimers();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    await vi.advanceTimersByTimeAsync(0);

    mocks.publish.mockRejectedValue(new Error('SFU unavailable'));
    // The lost route stays lost, so every heartbeat asks for the promotion too.
    mocks.reconcileDirect.mockResolvedValue(false);
    const attemptsAt: number[] = [];
    const startedAt = Date.now();
    bindProSystemAudioSession(snapshotWithLateParticipant());
    for (let elapsed = 0; elapsed <= 100_000; elapsed += 500) {
      while (attemptsAt.length < unheldPublishes().length) attemptsAt.push(elapsed);
      if (elapsed % 5_000 === 0) bindProSystemAudioSession(snapshotWithLateParticipant());
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(api.heartbeatSystemAudioLease.mock.calls.length).toBeGreaterThan(5);
    expect(attemptsAt.slice(1)).toEqual([2_500, 7_500, 17_500, 37_500, 67_500, 97_500]);
    expect(Date.now() - startedAt).toBe(100_500);

    // The control channel is back at 100.5 s: the next attempt comes 2.5 s later.
    const before = unheldPublishes().length;
    resetProSystemAudioRetries();
    await vi.advanceTimersByTimeAsync(2_499);
    expect(unheldPublishes()).toHaveLength(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(unheldPublishes()).toHaveLength(before + 1);
  });

  it('does not revive retained direct routes or retry an SFU promotion after session reset', async () => {
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementation(async (request) =>
      localLiveWithPublication(request.publication),
    );
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    await vi.waitFor(() => expect(mocks.reconcileDirect).toHaveBeenCalled());
    await Promise.resolve();
    await Promise.resolve();

    const publication = deferred<never>();
    mocks.publish.mockReturnValueOnce(publication.promise);
    mocks.reconcileDirect.mockResolvedValue(false);
    mocks.resetDirect.mockClear();
    api.commitSystemAudioPublication.mockClear();
    bindProSystemAudioSession(snapshotWithLateParticipant());
    await vi.waitFor(() => expect(unheldPublishes()).toHaveLength(1));
    expect(mocks.resetDirect).not.toHaveBeenCalled();

    resetProSystemAudioService();
    expect(mocks.resetDirect).toHaveBeenCalled();
    mocks.resetDirect.mockClear();
    mocks.activateDirect.mockClear();
    publication.reject(new Error('old promotion failed after reset'));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.resetDirect).not.toHaveBeenCalled();
    expect(mocks.activateDirect).not.toHaveBeenCalled();
    expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();
    expect(getManagedTimer('pro-system-audio-direct-promotion-retry')).toBeNull();
  });

  it('keeps the canonical SFU publisher when the direct promotion response is lost', async () => {
    let publicationId = '';
    mocks.attemptDirect.mockImplementation(async (options) => {
      publicationId = options.publicationId;
      return directDescriptor(options);
    });
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication
      .mockImplementationOnce(async (request) => localLiveWithPublication(request.publication))
      .mockRejectedValueOnce(new Error('promotion response lost'));

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    const canonicalPublication: ProRoomSystemAudioPublication = {
      publicationId,
      sessionId: 'realtime_session_01',
      track: { trackName: 'audio-stereo', mid: '0' },
    };
    api.getSystemAudioState.mockResolvedValueOnce(localLiveWithPublication(canonicalPublication));
    api.getSystemAudioState.mockClear();
    api.commitSystemAudioPublication.mockClear();
    mocks.stopPublisher.mockClear();
    mocks.resetDirect.mockClear();
    mocks.updatePublisherExpiry.mockClear();

    mocks.directCallbacks?.onLiveRouteFallback({
      role: 'publisher',
      reason: 'route-disconnected',
      participantId: REMOTE_ID,
      generation: 1,
      publicationId,
    });

    await vi.waitFor(() => expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(api.getSystemAudioState).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(getProSystemAudioViewState().publication).toEqual(canonicalPublication),
    );

    expect(unheldPublishes()).toHaveLength(1);
    expect(mocks.stopPublisher).not.toHaveBeenCalled();
    expect(mocks.updatePublisherExpiry).toHaveBeenCalledWith(1_900_007_200_000);
    expect(mocks.resetDirect).toHaveBeenCalledWith({ notifyPeers: false });
    expect(getManagedTimer('pro-system-audio-direct-promotion-retry')).toBeNull();
  });

  it('hands a failed in-flight direct promotion to canonical SFU publisher recovery', async () => {
    let publicationId = '';
    const promotionCommit = deferred<ProRoomSystemAudioState>();
    mocks.attemptDirect.mockImplementation(async (options) => {
      publicationId = options.publicationId;
      return directDescriptor(options);
    });
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementationOnce(async (request) =>
      localLiveWithPublication(request.publication),
    );
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    api.commitSystemAudioPublication.mockReturnValueOnce(promotionCommit.promise);
    api.commitSystemAudioPublication.mockClear();
    mocks.publish.mockClear();

    mocks.directCallbacks?.onLiveRouteFallback({
      role: 'publisher',
      reason: 'route-disconnected',
      participantId: REMOTE_ID,
      generation: 1,
      publicationId,
    });
    await vi.waitFor(() => expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1));
    vi.useFakeTimers();
    mocks.sfuListener?.({
      type: 'publisher-state',
      state: 'failed',
      descriptor: sfuEventDescriptor(),
    });
    expect(getManagedTimer('pro-system-audio-publisher-retry')).not.toBeNull();
    const promotedPublication = api.commitSystemAudioPublication.mock.calls[0]?.[0].publication;
    promotionCommit.resolve(localLiveWithPublication(promotedPublication!));
    await vi.advanceTimersByTimeAsync(0);

    expect(getProSystemAudioViewState().publication).toEqual(promotedPublication);
    expect(getManagedTimer('pro-system-audio-publisher-retry')).not.toBeNull();
    expect(getManagedTimer('pro-system-audio-direct-promotion-retry')).toBeNull();
  });

  it('retains the health fence when a promoted publisher fails just after settle', async () => {
    let publicationId = '';
    mocks.attemptDirect.mockImplementation(async (options) => {
      publicationId = options.publicationId;
      return directDescriptor(options);
    });
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementation(async (request) =>
      localLiveWithPublication(request.publication),
    );
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    mocks.resetDirect
      .mockReset()
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => {
        mocks.sfuListener?.({
          type: 'publisher-state',
          state: 'failed',
          descriptor: sfuEventDescriptor(),
        });
      });
    vi.useFakeTimers();

    mocks.directCallbacks?.onLiveRouteFallback({
      role: 'publisher',
      reason: 'route-disconnected',
      participantId: REMOTE_ID,
      generation: 1,
      publicationId,
    });
    await vi.waitFor(() =>
      expect(getProSystemAudioViewState().publication).toMatchObject({
        publicationId,
        sessionId: 'realtime_session_01',
      }),
    );

    expect(mocks.resetDirect.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(getManagedTimer('pro-system-audio-publisher-retry')).not.toBeNull();
  });

  it('keeps direct media through successful late join, leave, and same-ID tab takeover', async () => {
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementation(async (request) =>
      localLiveWithPublication(request.publication),
    );
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);

    mocks.publish.mockClear();
    mocks.activateDirect.mockClear();
    mocks.reconcileDirect.mockClear();
    bindProSystemAudioSession(snapshotWithLateParticipant());
    await vi.waitFor(() =>
      expect(mocks.reconcileDirect).toHaveBeenCalledWith([
        { participantId: REMOTE_ID, routeToken: 'joined-at:2' },
        { participantId: 'participant_late_0001', routeToken: 'joined-at:3' },
      ]),
    );
    expect(mocks.activateDirect).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();

    mocks.reconcileDirect.mockClear();
    bindProSystemAudioSession(snapshotWithoutRemoteParticipant());
    await vi.waitFor(() => expect(mocks.reconcileDirect).toHaveBeenCalledWith([]));
    expect(mocks.publish).not.toHaveBeenCalled();

    mocks.reconcileDirect.mockClear();
    bindProSystemAudioSession(snapshotWithRemoteTakeover(99));
    await vi.waitFor(() =>
      expect(mocks.reconcileDirect).toHaveBeenCalledWith([
        { participantId: REMOTE_ID, routeToken: 'joined-at:99' },
      ]),
    );
    expect(mocks.activateDirect).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it('resets direct and forces authority refresh before a fifth presence can open more routes', async () => {
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementationOnce(async (request) =>
      localLiveWithPublication(request.publication),
    );
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    api.getSystemAudioState.mockResolvedValueOnce(idle(1));
    mocks.resetDirect.mockClear();
    mocks.reconcileDirect.mockClear();
    mocks.publish.mockClear();
    api.getSystemAudioState.mockClear();

    bindProSystemAudioSession(snapshotWithOversizedPresence());
    await vi.waitFor(() => expect(api.getSystemAudioState).toHaveBeenCalledTimes(1));

    expect(mocks.resetDirect).toHaveBeenCalledWith({ notifyPeers: true, reason: 'fallback' });
    expect(mocks.reconcileDirect).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it('activates a remote direct route as pending and attaches the stereo track after the trusted boundary', async () => {
    const graph = installAudioGraphHarness();
    const trackBoundary = deferred<boolean>();
    mocks.awaitTrustedReceptionBoundary.mockReturnValueOnce(trackBoundary.promise);
    api.getSystemAudioState.mockResolvedValueOnce(directLive());
    mocks.beginReception.mockClear();
    mocks.subscribe.mockClear();

    await refreshProSystemAudioState();
    await vi.waitFor(() => expect(mocks.beginReception).toHaveBeenCalledTimes(1));

    expect(mocks.subscribe).not.toHaveBeenCalled();
    expect(mocks.activateDirect).toHaveBeenCalledWith({
      ownerParticipantId: REMOTE_ID,
      generation: 1,
      publicationId: 'publication_00001',
    });
    expect(graph.sources).toHaveLength(0);

    const event: ProSystemAudioDirectTrackReadyEvent = {
      ownerParticipantId: REMOTE_ID,
      generation: 1,
      publicationId: 'publication_00001',
      negotiationId: 'negotiation_000000000001',
      track: { id: 'direct-stereo' } as MediaStreamTrack,
      isCurrent: () => true,
    };
    const trackHandoff = Promise.resolve(mocks.directCallbacks?.onReceiverTrackReady(event));
    await vi.waitFor(() => expect(mocks.awaitTrustedReceptionBoundary).toHaveBeenCalledTimes(1));
    expect(graph.sources).toHaveLength(0);
    trackBoundary.resolve(true);
    await trackHandoff;

    expect(mocks.awaitTrustedReceptionBoundary).toHaveBeenCalledWith('pro-stereo');
    expect(graph.sources).toHaveLength(1);
    expect(graph.sources[0]?.connect).toHaveBeenCalledWith(graph.widenerInput);
  });

  it("clears the direct receive deadline on the live publisher's 'stopped' close and ends the reception only while the slot holds one (5B-G6)", async () => {
    const DIRECT_DEADLINE = 'pro-system-audio-direct-receive-deadline';
    api.getSystemAudioState.mockResolvedValueOnce(directLive());
    await refreshProSystemAudioState();
    await vi.waitFor(() => expect(mocks.beginReception).toHaveBeenCalledTimes(1));
    expect(getManagedTimer(DIRECT_DEADLINE)).not.toBeNull();
    mocks.cleanupReception.mockClear();

    // Another publication's or another owner's stop changes nothing.
    mocks.directCallbacks?.onLiveRouteStopped({
      participantId: REMOTE_ID,
      generation: 1,
      publicationId: 'publication_00002',
    });
    mocks.directCallbacks?.onLiveRouteStopped({
      participantId: 'participant_remote2',
      generation: 1,
      publicationId: 'publication_00001',
    });
    expect(getManagedTimer(DIRECT_DEADLINE)).not.toBeNull();
    expect(mocks.cleanupReception).not.toHaveBeenCalled();

    // The live publication's stop clears the deadline (the stop is no failure
    // to report) and asks the slot before it ends: no reception, no end.
    mocks.hasReception.mockReturnValue(false);
    mocks.directCallbacks?.onLiveRouteStopped({
      participantId: REMOTE_ID,
      generation: 1,
      publicationId: 'publication_00001',
    });
    expect(getManagedTimer(DIRECT_DEADLINE)).toBeNull();
    expect(mocks.cleanupReception).not.toHaveBeenCalled();

    mocks.hasReception.mockReturnValue(true);
    mocks.directCallbacks?.onLiveRouteStopped({
      participantId: REMOTE_ID,
      generation: 1,
      publicationId: 'publication_00001',
    });
    expect(mocks.cleanupReception).toHaveBeenCalledTimes(1);
  });

  it('does not attach a stale direct track after the trusted boundary resolves', async () => {
    const graph = installAudioGraphHarness();
    const trustedBoundary = deferred<boolean>();
    mocks.awaitTrustedReceptionBoundary.mockReturnValueOnce(trustedBoundary.promise);
    api.getSystemAudioState.mockResolvedValueOnce(directLive());
    await refreshProSystemAudioState();
    await vi.waitFor(() => expect(mocks.beginReception).toHaveBeenCalled());
    let current = true;
    const event: ProSystemAudioDirectTrackReadyEvent = {
      ownerParticipantId: REMOTE_ID,
      generation: 1,
      publicationId: 'publication_00001',
      negotiationId: 'negotiation_000000000099',
      track: { id: 'stale-stereo' } as MediaStreamTrack,
      isCurrent: () => current,
    };
    const handoff = Promise.resolve(mocks.directCallbacks?.onReceiverTrackReady(event));
    await vi.waitFor(() => expect(mocks.awaitTrustedReceptionBoundary).toHaveBeenCalledTimes(1));
    current = false;
    trustedBoundary.resolve(true);
    await handoff;

    expect(graph.sources).toHaveLength(0);
    expect(mocks.initAudio).not.toHaveBeenCalled();
  });

  it('cleans a remote direct graph when an authenticated refresh returns idle', async () => {
    const graph = installAudioGraphHarness();
    api.getSystemAudioState.mockResolvedValueOnce(directLive()).mockResolvedValueOnce(idle(1));
    await refreshProSystemAudioState();
    const event: ProSystemAudioDirectTrackReadyEvent = {
      ownerParticipantId: REMOTE_ID,
      generation: 1,
      publicationId: 'publication_00001',
      negotiationId: 'negotiation_000000000077',
      track: { id: 'direct-stereo' } as MediaStreamTrack,
      isCurrent: () => true,
    };
    await mocks.directCallbacks?.onReceiverTrackReady(event);
    expect(graph.sources).toHaveLength(1);
    mocks.playbackMode = 'system-audio';
    mocks.resetDirect.mockClear();
    mocks.cleanupReception.mockClear();

    await refreshProSystemAudioState();
    await vi.waitFor(() =>
      expect(mocks.resetDirect).toHaveBeenCalledWith(
        expect.objectContaining({
          notifyPeers: false,
          roomState: expect.objectContaining({ preparingOwnerParticipantId: null }),
        }),
      ),
    );

    expect(graph.sources[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(mocks.cleanupReception).toHaveBeenCalledTimes(1);
  });

  it('notifies direct peers when an authenticated idle response revokes the local owner', async () => {
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(idle(1));
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementationOnce(async (request) =>
      localLiveWithPublication(request.publication),
    );
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    mocks.resetDirect.mockClear();

    await refreshProSystemAudioState();
    await vi.waitFor(() =>
      expect(mocks.resetDirect).toHaveBeenCalledWith({
        notifyPeers: true,
        reason: 'superseded',
      }),
    );
  });

  it('tears down direct audio before subscribing when authority promotes it to the SFU', async () => {
    const graph = installAudioGraphHarness();
    api.getSystemAudioState.mockResolvedValueOnce(directLive()).mockResolvedValueOnce(live());

    await refreshProSystemAudioState();
    await vi.waitFor(() => expect(mocks.beginReception).toHaveBeenCalled());
    const event: ProSystemAudioDirectTrackReadyEvent = {
      ownerParticipantId: REMOTE_ID,
      generation: 1,
      publicationId: 'publication_00001',
      negotiationId: 'negotiation_000000000001',
      track: { id: 'direct-stereo' } as MediaStreamTrack,
      isCurrent: () => true,
    };
    await mocks.directCallbacks?.onReceiverTrackReady(event);
    expect(graph.sources).toHaveLength(1);

    mocks.playbackMode = 'system-audio';
    mocks.resetDirect.mockClear();
    mocks.subscribe.mockClear();
    mocks.cleanupReception.mockClear();
    await refreshProSystemAudioState();
    await vi.waitFor(() => expect(mocks.subscribe).toHaveBeenCalledTimes(1));

    expect(mocks.resetDirect).toHaveBeenCalledWith({
      notifyPeers: false,
      roomState: { generation: 1, preparingOwnerParticipantId: null },
    });
    expect(graph.sources[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(mocks.cleanupReception).toHaveBeenCalledTimes(1);
    expect(graph.sources).toHaveLength(1);
    expect(mocks.subscribe).toHaveBeenCalledWith(
      {
        version: 2,
        sessionId: 'realtime_session_01',
        generation: 1,
        expiresAt: 1_900_007_200_000,
        track: { trackName: 'audio-stereo', mid: '0' },
      },
      { noticeAt: expect.any(Number) },
    );
  });

  // A live LAN-direct has no media deadline (its liveExpiresAt is null). The
  // SFU descriptor and the publisher deadline exist only for a numeric SFU
  // live, here the promotion of the same publication. Each answer is queued
  // only when it is due, so a failed step leaves none to the next row.
  it('subscribes to an SFU descriptor only from a numeric SFU live, never from a LAN-direct one', async () => {
    const direct = directLive();
    api.getSystemAudioState.mockResolvedValueOnce(direct);
    mocks.subscribe.mockClear();

    await expect(refreshProSystemAudioState()).resolves.toEqual(direct);
    await vi.waitFor(() =>
      expect(mocks.activateDirect).toHaveBeenCalledWith({
        ownerParticipantId: REMOTE_ID,
        generation: 1,
        publicationId: 'publication_00001',
      }),
    );
    expect(mocks.subscribe).not.toHaveBeenCalled();
    expect(getProSystemAudioViewState()).toMatchObject({ phase: 'live', liveExpiresAt: null });

    api.getSystemAudioState.mockResolvedValueOnce(live());
    await expect(refreshProSystemAudioState()).resolves.toEqual(live());
    await vi.waitFor(() => expect(mocks.subscribe).toHaveBeenCalledTimes(1));
    expect(mocks.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'realtime_session_01', expiresAt: 1_900_007_200_000 }),
      { noticeAt: expect.any(Number) },
    );
  });

  it('sets the publisher deadline only from a numeric SFU live, never from a LAN-direct one', async () => {
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    const committedWithDeadline = async (request: { publication: ProRoomSystemAudioPublication }) =>
      localLiveWithPublication(request.publication);
    api.commitSystemAudioPublication.mockImplementationOnce(committedWithDeadline);

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await expect(
      publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack),
    ).resolves.toMatchObject({ liveExpiresAt: null, publication: { transport: 'lan-direct' } });
    await vi.waitFor(() => expect(mocks.reconcileDirect).toHaveBeenCalled());
    expect(unheldPublishes()).toEqual([]);
    expect(mocks.updatePublisherExpiry).not.toHaveBeenCalled();
    expect(getProSystemAudioViewState()).toMatchObject({ phase: 'live', liveExpiresAt: null });

    // A late join the direct routes cannot reach promotes the publication.
    api.commitSystemAudioPublication.mockImplementationOnce(committedWithDeadline);
    mocks.reconcileDirect.mockReset().mockResolvedValueOnce(false).mockResolvedValue(true);
    bindProSystemAudioSession(snapshotWithLateParticipant());
    await vi.waitFor(() =>
      expect(mocks.updatePublisherExpiry).toHaveBeenCalledWith(1_900_007_200_000),
    );
    expect(mocks.updatePublisherExpiry).toHaveBeenCalledTimes(1);
    expect(getProSystemAudioViewState()).toMatchObject({ liveExpiresAt: 1_900_007_200_000 });
  });

  it.each(['trusted-boundary', 'audio-resume'] as const)(
    'does not resurrect a failed SFU subscriber after its %s wait settles',
    async (boundary) => {
      const graph = installAudioGraphHarness();
      const pending = deferred<void>();
      if (boundary === 'trusted-boundary') {
        mocks.awaitTrustedReceptionBoundary.mockReturnValueOnce(pending.promise.then(() => true));
      } else {
        mocks.initAudio.mockReturnValueOnce(pending.promise);
      }
      api.getSystemAudioState.mockResolvedValueOnce(live());
      await refreshProSystemAudioState();
      await vi.waitFor(() => expect(mocks.subscribe).toHaveBeenCalledTimes(1));
      const descriptor = mocks.subscribe.mock.calls[0][0];
      let current = true;
      mocks.sfuListener?.({
        type: 'subscriber-track',
        descriptor,
        track: { id: 'failed-stereo' } as MediaStreamTrack,
        isCurrent: () => current,
      });
      await vi.waitFor(() =>
        expect(
          boundary === 'trusted-boundary' ? mocks.awaitTrustedReceptionBoundary : mocks.initAudio,
        ).toHaveBeenCalledOnce(),
      );
      current = false;
      mocks.sfuListener?.({ type: 'subscriber-state', state: 'failed', descriptor });
      expect(mocks.stopSubscriber).toHaveBeenCalled();
      pending.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(graph.sources).toHaveLength(0);
      if (boundary === 'trusted-boundary') expect(mocks.initAudio).not.toHaveBeenCalled();
    },
  );

  // The listener's SFU stage line counts from when it learned of the share:
  // its reception start for the publication. Retries keep that moment, so
  // their first stage shows the backoff; a new publication starts again.
  it('passes the share notice to every SFU attempt of one publication and a new one for the next', async () => {
    vi.useFakeTimers({ now: 1_900_000_000_000 });
    const descriptor = sfuEventDescriptor();
    mocks.subscribe.mockImplementation(async () => {
      mocks.sfuListener?.({ type: 'subscriber-state', state: 'failed', descriptor });
      throw new Error('REALTIME_SESSION_FAILED');
    });
    api.getSystemAudioState.mockResolvedValueOnce(live());
    await refreshProSystemAudioState();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2_500);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.subscribe).toHaveBeenCalledTimes(3);
    expect(mocks.subscribe.mock.calls.map((call) => call[1])).toEqual([
      { noticeAt: 1_900_000_000_000 },
      { noticeAt: 1_900_000_000_000 },
      { noticeAt: 1_900_000_000_000 },
    ]);

    mocks.subscribe.mockReset().mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    api.getSystemAudioState.mockResolvedValueOnce(live(2));
    await refreshProSystemAudioState();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.subscribe).toHaveBeenCalledTimes(1);
    expect(mocks.subscribe).toHaveBeenCalledWith(expect.objectContaining({ generation: 2 }), {
      noticeAt: 1_900_000_008_500,
    });
  });

  // Once a subscription of the publication succeeded, a later re-subscription
  // (its connection failed minutes later) counts from its own call: the share
  // notice would report the whole share so far as its time.
  it('passes no share notice to a re-subscription after the publication was subscribed', async () => {
    vi.useFakeTimers({ now: 1_900_000_000_000 });
    const descriptor = sfuEventDescriptor();
    api.getSystemAudioState.mockResolvedValueOnce(live());
    await refreshProSystemAudioState();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.subscribe).toHaveBeenCalledTimes(1);
    expect(mocks.subscribe.mock.calls[0]?.[1]).toEqual({ noticeAt: 1_900_000_000_000 });

    await vi.advanceTimersByTimeAsync(60_000);
    mocks.sfuListener?.({ type: 'subscriber-state', state: 'failed', descriptor });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(mocks.subscribe).toHaveBeenCalledTimes(2);
    expect(mocks.subscribe.mock.calls[1]?.[1]).toEqual({});
  });

  it('backs SFU re-subscribe attempts off to 30 seconds and restarts them on reconnect', async () => {
    const descriptor = sfuEventDescriptor();
    // Like the real SFU module: report `failed`, then reject the attempt.
    mocks.subscribe.mockImplementation(async () => {
      mocks.sfuListener?.({ type: 'subscriber-state', state: 'failed', descriptor });
      throw new Error('REALTIME_SESSION_FAILED');
    });
    vi.useFakeTimers();
    api.getSystemAudioState.mockResolvedValueOnce(live());
    await refreshProSystemAudioState();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.subscribe).toHaveBeenCalledTimes(1);

    for (const delay of [2_500, 5_000, 10_000, 20_000, 30_000, 30_000]) {
      const attempts = mocks.subscribe.mock.calls.length;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(mocks.subscribe).toHaveBeenCalledTimes(attempts);
      await vi.advanceTimersByTimeAsync(1);
      expect(mocks.subscribe).toHaveBeenCalledTimes(attempts + 1);
    }

    // The room's control channel reconnected: start over at 2.5 seconds.
    const attempts = mocks.subscribe.mock.calls.length;
    resetProSystemAudioRetries();
    await vi.advanceTimersByTimeAsync(2_500);
    expect(mocks.subscribe).toHaveBeenCalledTimes(attempts + 1);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(mocks.subscribe).toHaveBeenCalledTimes(attempts + 1);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.subscribe).toHaveBeenCalledTimes(attempts + 2);

    // A working subscription resets the backoff for the next failure.
    mocks.subscribe.mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.subscribe).toHaveBeenCalledTimes(attempts + 3);
    mocks.sfuListener?.({ type: 'subscriber-state', state: 'failed', descriptor });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(mocks.subscribe).toHaveBeenCalledTimes(attempts + 4);
  });

  it('retires a failed playing SFU subscription inside the placeholder until the retry track attaches', async () => {
    const graph = installAudioGraphHarness();
    const descriptor = {
      version: 2,
      sessionId: 'realtime_session_01',
      generation: 1,
      expiresAt: 1_900_007_200_000,
      track: { trackName: 'audio-stereo', mid: '0' },
    } as const;
    api.getSystemAudioState.mockResolvedValueOnce(live());
    await refreshProSystemAudioState();
    await vi.waitFor(() => expect(mocks.subscribe).toHaveBeenCalledTimes(1));
    mocks.sfuListener?.({
      type: 'subscriber-track',
      isCurrent: () => true,
      descriptor,
      track: { id: 'first-stereo' } as MediaStreamTrack,
    });
    await vi.waitFor(() => expect(graph.sources).toHaveLength(1));

    mocks.playbackMode = 'system-audio';
    vi.useFakeTimers();
    mocks.stopSubscriber.mockClear();
    mocks.cleanupLegacySubscriber.mockClear();
    mocks.cleanupReception.mockClear();
    mocks.sfuListener?.({ type: 'subscriber-state', state: 'failed', descriptor });

    expect(graph.sources[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(mocks.stopSubscriber).toHaveBeenCalledTimes(1);
    expect(mocks.cleanupLegacySubscriber).toHaveBeenCalledTimes(1);
    expect(mocks.cleanupReception).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2_500);
    vi.useRealTimers();
    await vi.waitFor(() => expect(mocks.subscribe).toHaveBeenCalledTimes(2));
    mocks.sfuListener?.({
      type: 'subscriber-track',
      isCurrent: () => true,
      descriptor,
      track: { id: 'retry-stereo' } as MediaStreamTrack,
    });
    await vi.waitFor(() => expect(graph.sources).toHaveLength(2));
    expect(graph.sources[1]?.connect).toHaveBeenCalledWith(graph.widenerInput);
  });

  // The coordinator retires the Standard SFU guest route (its subscription and
  // frozen share route) where it takes the slot over: the room turning PRO
  // (pinned by the PRO contract suite's S7 rows on the real bus; this suite
  // clears the bus after each test) and a retry's cleanup (the row above).
  // Since C4-7 it does so through the receive slot's adopt, which calls the
  // retire the route registered (the spy, see beforeAll). A PRO room starts
  // no Standard subscription (network.hostConn stays null), so since 5B-OV1 a
  // live reconcile no longer adopts; before it, the top of every live
  // reconcile did.
  it('retires the Standard SFU guest route on no live reconcile, whoever publishes, and never on idle', async () => {
    mocks.cleanupLegacySubscriber.mockClear();
    await observeState(live());
    expect(mocks.beginReception).toHaveBeenCalledTimes(1);
    // An identical reconcile (the same presence bound again), other
    // publishers and idle retire nothing either.
    bindProSystemAudioSession(snapshot());
    await observeState(directLive(REMOTE_ID, 2));
    await observeState(localLive(3));
    await observeState(idle(4));
    expect(mocks.cleanupLegacySubscriber).not.toHaveBeenCalled();
  });

  // The playback owner 'system-audio' is shared by a local share and a
  // reception. On this device's own publication the coordinator cleanup ends
  // the reception only while the slot still holds one (5B-G4, gap 6: the
  // sharing claim made while still receiving; the slot's end then leaves the
  // claim itself alone). Every reconcile of the own publication reaches this
  // cleanup (a heartbeat bind), so an unasked end would run on each heartbeat
  // of a sharer. The reset cleans the graph before it forgets the local
  // owner. Before 5B-G4 the local-owner check alone skipped the end.
  it.each([
    { reception: false, ends: 0 },
    { reception: true, ends: 1 },
  ])(
    'ends the reception in the coordinator cleanup while this device publishes only when the slot still holds one (holds one: $reception), on a heartbeat bind and on the reset',
    async ({ reception, ends }) => {
      await startLocalShare();
      expect(getProSystemAudioViewState()).toMatchObject({ phase: 'live', isLocalOwner: true });
      mocks.playbackMode = 'system-audio';
      mocks.hasReception.mockReturnValue(reception);
      mocks.stopSubscriber.mockClear();
      mocks.cleanupReception.mockClear();

      // A heartbeat bind reconciles the local publication, which runs the
      // coordinator cleanup.
      bindProSystemAudioSession(snapshot());
      expect(mocks.stopSubscriber).toHaveBeenCalled();
      expect(mocks.cleanupReception).toHaveBeenCalledTimes(ends);
      mocks.stopSubscriber.mockClear();
      mocks.cleanupReception.mockClear();
      resetProSystemAudioService();
      expect(mocks.stopSubscriber).toHaveBeenCalled();
      expect(mocks.cleanupReception).toHaveBeenCalledTimes(ends);

      // A listener's view ends the reception in the same cleanup, before its
      // start for the remote publication, whatever the slot holds.
      mocks.hasReception.mockReturnValue(false);
      bindProSystemAudioSession(snapshot());
      mocks.beginReception.mockClear();
      mocks.cleanupReception.mockClear();
      await observeState(live(2));
      expect(mocks.cleanupReception).toHaveBeenCalledTimes(1);
      expect(mocks.beginReception).toHaveBeenCalledTimes(1);
      expect(mocks.cleanupReception.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.beginReception.mock.invocationCallOrder[0],
      );
    },
  );

  // A sharer's SFU publisher recovery releases its lease and acquires it again
  // while local capture keeps sharing. The release's idle view is not the
  // local owner's, so the coordinator cleanup runs the slot's end over the
  // capture's 'system-audio' claim whatever the slot holds, and capture is not
  // told (an expected lease transition). The service's part passes before and
  // after 5B-G4; since 5B-G4 the slot's end leaves that claim alone, which the
  // PRO contract row "5B-G4: a sharer whose view passes through idle while its
  // capture still runs ..." pins with the real slot (added after the 5B-G4
  // review).
  it("publisher recovery reaches the slot end through the release's idle view while this device's capture keeps sharing", async () => {
    vi.useFakeTimers();
    const reasons: string[] = [];
    bus.on('pro-system-audio:lease-lost', (reason) => reasons.push(reason));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({ systemAudio: preparing(), leaseId: LEASE_ID })
      .mockResolvedValueOnce({ systemAudio: preparing(2), leaseId: 'N'.repeat(43) });
    api.commitSystemAudioPublication
      .mockResolvedValueOnce(localLive())
      .mockResolvedValueOnce(localLive(2));
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    expect(getProSystemAudioViewState()).toMatchObject({ phase: 'live', isLocalOwner: true });
    // The capture's claim; the slot holds no reception.
    mocks.playbackMode = 'system-audio';
    mocks.cleanupReception.mockClear();

    mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
    await vi.advanceTimersByTimeAsync(2_500);
    await vi.waitFor(() => expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(2));

    expect(mocks.cleanupReception).toHaveBeenCalled();
    expect(mocks.cleanupReception.mock.invocationCallOrder[0]).toBeGreaterThan(
      api.releaseSystemAudioLease.mock.invocationCallOrder[0],
    );
    expect(mocks.cleanupReception.mock.invocationCallOrder[0]).toBeLessThan(
      api.acquireSystemAudioLease.mock.invocationCallOrder[1],
    );
    expect(reasons).toEqual([]);
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'live',
      generation: 2,
      isLocalOwner: true,
    });
  });

  it('retires an SFU receive attempt when native audio resume times out and retries its track', async () => {
    const graph = installAudioGraphHarness();
    // A PRO member may enter before its first audio graph has been created.
    // Mobile WebKit can keep the native resume promise pending without a
    // gesture. Exercise the real bounded native-resume helper, not a delayed
    // application helper or a fabricated transport failure.
    const nativeContext = {
      state: 'suspended',
      resume: vi.fn(() => new Promise<void>(() => undefined)),
    };
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          return nativeContext;
        }
      },
    );
    const { ensureRunning } =
      await vi.importActual<typeof import('../../audio/context.ts')>('../../audio/context.ts');
    mocks.initAudio.mockImplementationOnce(ensureRunning);
    api.getSystemAudioState.mockResolvedValueOnce(live());
    await refreshProSystemAudioState();
    await vi.waitFor(() => expect(mocks.subscribe).toHaveBeenCalledTimes(1));
    const descriptor = mocks.subscribe.mock.calls[0][0];
    mocks.stopSubscriber.mockClear();
    vi.useFakeTimers();
    mocks.sfuListener?.({
      type: 'subscriber-track',
      descriptor,
      track: { id: 'blocked-stereo' } as MediaStreamTrack,
      isCurrent: () => true,
    });
    await vi.advanceTimersByTimeAsync(501);

    expect(nativeContext.resume).toHaveBeenCalledOnce();
    expect(graph.sources).toHaveLength(0);
    expect(mocks.stopSubscriber).toHaveBeenCalledTimes(1);
    expect(getManagedTimer('pro-system-audio-subscriber-retry')).not.toBeNull();

    // The next attempt must allocate a fresh subscription: simply subscribing
    // again to the same live PC cannot repeat its once-only track event.
    nativeContext.state = 'running';
    await vi.advanceTimersByTimeAsync(2_500);
    expect(mocks.subscribe).toHaveBeenCalledTimes(2);
    mocks.sfuListener?.({
      type: 'subscriber-track',
      descriptor,
      track: { id: 'recovered-stereo' } as MediaStreamTrack,
      isCurrent: () => true,
    });
    await vi.advanceTimersByTimeAsync(1);
    expect(graph.sources).toHaveLength(1);
    expect(graph.sources[0]?.connect).toHaveBeenCalledWith(graph.widenerInput);
  });

  it.each(['transport-replaced', 'publication-replaced', 'room-left'] as const)(
    'does not retire a successor SFU subscription when audio setup rejects after %s',
    async (replacement) => {
      installAudioGraphHarness();
      const pendingAudio = deferred<void>();
      mocks.initAudio.mockReturnValueOnce(pendingAudio.promise);
      api.getSystemAudioState.mockResolvedValueOnce(live());
      await refreshProSystemAudioState();
      await vi.waitFor(() => expect(mocks.subscribe).toHaveBeenCalledTimes(1));
      const descriptor = mocks.subscribe.mock.calls[0][0];
      let current = true;
      mocks.sfuListener?.({
        type: 'subscriber-track',
        descriptor,
        track: { id: 'stale-stereo' } as MediaStreamTrack,
        isCurrent: () => current,
      });
      await vi.waitFor(() => expect(mocks.initAudio).toHaveBeenCalledOnce());

      if (replacement === 'transport-replaced') {
        current = false;
      } else if (replacement === 'publication-replaced') {
        api.getSystemAudioState.mockResolvedValueOnce(live(2));
        await refreshProSystemAudioState();
      } else {
        mocks.roomContextKind = 'standard';
        bus.emit('state:room.context', { kind: 'standard' } as never, { kind: 'pro' } as never);
      }
      mocks.stopSubscriber.mockClear();
      pendingAudio.reject(new Error('native audio initialization failed late'));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mocks.stopSubscriber).not.toHaveBeenCalled();
      expect(getManagedTimer('pro-system-audio-subscriber-retry')).toBeNull();
    },
  );

  it('debounces SFU disconnects without removing the source or the pending placeholder', async () => {
    const graph = installAudioGraphHarness();
    const descriptor = {
      version: 2,
      sessionId: 'realtime_session_01',
      generation: 1,
      expiresAt: 1_900_007_200_000,
      track: { trackName: 'audio-stereo', mid: '0' },
    } as const;
    api.getSystemAudioState.mockResolvedValueOnce(live());
    await refreshProSystemAudioState();
    mocks.sfuListener?.({
      type: 'subscriber-track',
      isCurrent: () => true,
      descriptor,
      track: { id: 'stereo' } as MediaStreamTrack,
    });
    await vi.waitFor(() => expect(graph.sources).toHaveLength(1));

    mocks.playbackMode = 'system-audio';
    vi.useFakeTimers();
    mocks.cleanupReception.mockClear();
    mocks.sfuListener?.({ type: 'subscriber-state', state: 'disconnected', descriptor });
    await vi.advanceTimersByTimeAsync(2_499);
    expect(getManagedTimer('pro-system-audio-subscriber-disconnect')).not.toBeNull();
    mocks.sfuListener?.({ type: 'subscriber-state', state: 'subscribed', descriptor });
    expect(getManagedTimer('pro-system-audio-subscriber-disconnect')).toBeNull();

    mocks.sfuListener?.({ type: 'subscriber-state', state: 'disconnected', descriptor });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(getManagedTimer('pro-system-audio-subscriber-disconnect')).toBeNull();
    expect(graph.sources[0]?.disconnect).not.toHaveBeenCalled();
    expect(mocks.cleanupReception).not.toHaveBeenCalled();
    mocks.sfuListener?.({ type: 'subscriber-state', state: 'subscribed', descriptor });
    expect(graph.sources).toHaveLength(1);
    expect(graph.sources[0]?.disconnect).not.toHaveBeenCalled();
  });

  it('acquires through the room server without peer fanout', async () => {
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    await refreshProSystemAudioState();
    mocks.broadcast.mockClear();

    await acquireLocalProSystemAudioLease();

    expect(api.acquireSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it('does not announce a live share discovered during initial recovery', async () => {
    api.getSystemAudioState.mockResolvedValueOnce(live(4));

    await refreshProSystemAudioState();

    expect(mocks.broadcastSystemMessage).not.toHaveBeenCalled();
  });

  it('returns a defensive copy of nested public track metadata', async () => {
    api.getSystemAudioState.mockResolvedValueOnce(live());
    await refreshProSystemAudioState();

    const first = getProSystemAudioViewState();
    if (!first.publication || !('track' in first.publication)) {
      throw new Error('Expected an SFU publication');
    }
    first.publication.track.trackName = 'tampered-track';

    const second = getProSystemAudioViewState();
    expect(
      second.publication && 'track' in second.publication
        ? second.publication.track.trackName
        : null,
    ).toBe('audio-stereo');
  });

  it('does not let an old incarnation refresh suppress the new session refresh', async () => {
    const oldRequest = deferred<ProRoomSystemAudioState>();
    api.getSystemAudioState.mockReturnValueOnce(oldRequest.promise).mockResolvedValueOnce(idle(2));
    const oldRefresh = refreshProSystemAudioState();

    bindProSystemAudioSession(snapshot('presence_local_02'));
    await expect(refreshProSystemAudioState()).resolves.toEqual(idle(2));
    expect(api.getSystemAudioState).toHaveBeenCalledTimes(2);

    oldRequest.resolve(idle());
    await expect(oldRefresh).rejects.toMatchObject({ code: 'OPERATION_SUPERSEDED' });
  });

  it('queues one authenticated refresh after an in-flight GET for duplicate invalidations', async () => {
    const staleRequest = deferred<ProRoomSystemAudioState>();
    api.getSystemAudioState
      .mockReturnValueOnce(staleRequest.promise)
      .mockResolvedValueOnce(idle(1));
    const staleRefresh = refreshProSystemAudioState();
    const forcedRefresh = refreshProSystemAudioState(undefined, true);
    const duplicateForcedRefresh = refreshProSystemAudioState(undefined, true);
    expect(duplicateForcedRefresh).toBe(forcedRefresh);
    expect(api.getSystemAudioState).toHaveBeenCalledTimes(1);
    mocks.resetDirect.mockClear();

    staleRequest.resolve(directLive());
    await expect(staleRefresh).resolves.toEqual(directLive());
    await expect(forcedRefresh).resolves.toEqual(idle(1));

    expect(api.getSystemAudioState).toHaveBeenCalledTimes(2);
    await vi.waitFor(() =>
      expect(mocks.resetDirect).toHaveBeenCalledWith({
        notifyPeers: false,
        roomState: expect.objectContaining({ generation: 1, preparingOwnerParticipantId: null }),
      }),
    );
    expect(getProSystemAudioViewState().phase).toBe('idle');
  });

  it('retries a failed authoritative release instead of stranding the lease', async () => {
    vi.useFakeTimers();
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.releaseSystemAudioLease
      .mockRejectedValueOnce(new Error('transient network failure'))
      .mockResolvedValueOnce(idle(1));

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await expect(releaseLocalProSystemAudioLease()).rejects.toThrow('transient network failure');

    await vi.advanceTimersByTimeAsync(2_500);
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(2);
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'idle',
      localRequestPending: false,
    });
  });

  it('does not retry an old-incarnation release against a newly acquired lease', async () => {
    vi.useFakeTimers();
    const oldRelease = deferred<ProRoomSystemAudioState>();
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(idle(1));
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      })
      .mockResolvedValueOnce({
        systemAudio: preparing(2),
        leaseId: 'N'.repeat(43),
      });
    api.releaseSystemAudioLease.mockReturnValueOnce(oldRelease.promise);

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    const staleCompletion = releaseLocalProSystemAudioLease();

    bindProSystemAudioSession(snapshot('presence_local_02'));
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'preparing',
      generation: 2,
      isLocalOwner: true,
    });

    oldRelease.resolve(idle(1));
    await expect(staleCompletion).resolves.toMatchObject({
      status: 'preparing',
      generation: 2,
    });
    await vi.advanceTimersByTimeAsync(2_500);

    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'preparing',
      generation: 2,
      isLocalOwner: true,
    });
  });

  it('does not let a stale publisher recovery close the new incarnation publisher', async () => {
    vi.useFakeTimers();
    const oldRelease = deferred<ProRoomSystemAudioState>();
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(idle(1));
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      })
      .mockResolvedValueOnce({
        systemAudio: preparing(2),
        leaseId: 'N'.repeat(43),
      });
    api.commitSystemAudioPublication
      .mockResolvedValueOnce(localLive())
      .mockResolvedValueOnce(localLive(2));
    api.releaseSystemAudioLease.mockReturnValueOnce(oldRelease.promise);

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);

    bindProSystemAudioSession(snapshot('presence_local_02'));
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    mocks.stopPublisher.mockClear();

    oldRelease.resolve(idle(1));
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();
    await Promise.resolve();

    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(mocks.stopPublisher).not.toHaveBeenCalled();
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'live',
      generation: 2,
      isLocalOwner: true,
    });
  });

  it('does not commit or clean up a stale publish flight against a new incarnation', async () => {
    const oldDescriptor = deferred<{
      sessionId: string;
      track: { trackName: string; mid: string };
    }>();
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(idle(1));
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      })
      .mockResolvedValueOnce({
        systemAudio: preparing(2),
        leaseId: 'N'.repeat(43),
      });
    mocks.publish.mockReturnValueOnce(oldDescriptor.promise).mockResolvedValueOnce({
      sessionId: 'realtime_session_02',
      track: { trackName: 'new-audio-stereo', mid: '0' },
    });
    api.commitSystemAudioPublication.mockResolvedValueOnce({
      ...localLive(2),
      publication: {
        publicationId: 'publication_00002',
        sessionId: 'realtime_session_02',
        track: { trackName: 'new-audio-stereo', mid: '0' },
      },
    });

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    const stalePublish = publishLocalProSystemAudio({} as MediaStreamTrack);

    bindProSystemAudioSession(snapshot('presence_local_02'));
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    mocks.stopPublisher.mockClear();

    oldDescriptor.resolve({
      sessionId: 'realtime_session_01',
      track: { trackName: 'old-audio-stereo', mid: '0' },
    });
    await expect(stalePublish).rejects.toMatchObject({ code: 'OPERATION_SUPERSEDED' });

    expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1);
    expect(api.commitSystemAudioPublication.mock.calls[0]?.[0]).toMatchObject({
      generation: 2,
      publication: {
        sessionId: 'realtime_session_02',
        track: { trackName: 'new-audio-stereo' },
      },
    });
    expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
    expect(mocks.stopPublisher).not.toHaveBeenCalled();
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'live',
      generation: 2,
      isLocalOwner: true,
    });
  });

  it('releases exactly once when explicit stop aborts a pending publish', async () => {
    const pendingDescriptor = deferred<{
      sessionId: string;
      track: { trackName: string; mid: string };
    }>();
    const pendingRelease = deferred<ProRoomSystemAudioState>();
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    mocks.publish.mockReturnValueOnce(pendingDescriptor.promise);
    api.releaseSystemAudioLease.mockReturnValueOnce(pendingRelease.promise);

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    const publish = publishLocalProSystemAudio({} as MediaStreamTrack);
    // The LAN-direct probe is unavailable (it throws), so the flight is parked
    // on the still pending held SFU publish, as the sequential publish was.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(heldPublishes()).toHaveLength(1);
    expect(mocks.releaseHold).not.toHaveBeenCalled();
    const release = releaseLocalProSystemAudioLease();
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    mocks.stopPublisher.mockClear();

    pendingDescriptor.reject(new Error('publisher aborted'));
    // The flight's ownership check after the held publish settles turns the
    // transport's abort into the supersession, with no second release.
    await expect(publish).rejects.toMatchObject({ code: 'OPERATION_SUPERSEDED' });
    expect(mocks.releaseHold).not.toHaveBeenCalled();
    expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();

    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(mocks.stopPublisher).not.toHaveBeenCalled();

    pendingRelease.resolve(idle(1));
    await expect(release).resolves.toEqual(idle(1));
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'idle',
      localRequestPending: false,
    });
  });

  it('does not attach an old subscriber track after a new room binds at the same generation', async () => {
    const pendingAudio = deferred<void>();
    mocks.initAudio.mockReturnValueOnce(pendingAudio.promise);
    api.getSystemAudioState.mockResolvedValueOnce(live()).mockResolvedValueOnce(live());

    await refreshProSystemAudioState();
    const oldTrack = {} as MediaStreamTrack;
    mocks.sfuListener?.({
      type: 'subscriber-track',
      isCurrent: () => true,
      descriptor: {
        version: 2,
        sessionId: 'realtime_session_01',
        generation: 1,
        expiresAt: 1_900_007_200_000,
        track: { trackName: 'audio-stereo', mid: '0' },
      },
      track: oldTrack,
    });

    bindProSystemAudioSession(snapshot('presence_local_02', '000002'));
    await refreshProSystemAudioState();
    mocks.getAudioContext.mockClear();

    pendingAudio.resolve(undefined);
    await Promise.resolve();
    await Promise.resolve();

    expect(mocks.getAudioContext).not.toHaveBeenCalled();
  });

  it('does not attach a PRO SFU track before the trusted owner-switch boundary settles', async () => {
    installAudioGraphHarness();
    const trustedBoundary = deferred<boolean>();
    mocks.awaitTrustedReceptionBoundary.mockReturnValueOnce(trustedBoundary.promise);
    api.getSystemAudioState.mockResolvedValueOnce(live());

    await refreshProSystemAudioState();
    mocks.initAudio.mockClear();
    mocks.sfuListener?.({
      type: 'subscriber-track',
      isCurrent: () => true,
      descriptor: {
        version: 2,
        sessionId: 'realtime_session_01',
        generation: 1,
        expiresAt: 1_900_007_200_000,
        track: { trackName: 'audio-stereo', mid: '0' },
      },
      track: {} as MediaStreamTrack,
    });

    await Promise.resolve();
    expect(mocks.awaitTrustedReceptionBoundary).toHaveBeenCalledWith('pro-stereo');
    expect(mocks.initAudio).not.toHaveBeenCalled();

    trustedBoundary.resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.initAudio).toHaveBeenCalledTimes(1);
  });

  it('does not attach a pending PRO track after the room context becomes standard', async () => {
    const pendingAudio = deferred<void>();
    mocks.initAudio.mockReturnValueOnce(pendingAudio.promise);
    api.getSystemAudioState.mockResolvedValueOnce(live());

    await refreshProSystemAudioState();
    mocks.sfuListener?.({
      type: 'subscriber-track',
      isCurrent: () => true,
      descriptor: {
        version: 2,
        sessionId: 'realtime_session_01',
        generation: 1,
        expiresAt: 1_900_007_200_000,
        track: { trackName: 'audio-stereo', mid: '0' },
      },
      track: {} as MediaStreamTrack,
    });
    mocks.roomContextKind = 'standard';
    mocks.getAudioContext.mockClear();

    pendingAudio.resolve(undefined);
    await Promise.resolve();
    await Promise.resolve();

    expect(mocks.getAudioContext).not.toHaveBeenCalled();
  });

  it('keeps one subscription flight across consecutive identical live reconciles', async () => {
    const subscription = deferred<void>();
    const toasts: unknown[] = [];
    bus.on('ui:show-toast', (...args) => toasts.push(args));
    mocks.subscribe.mockReturnValueOnce(subscription.promise);
    api.getSystemAudioState.mockResolvedValueOnce(live());

    await refreshProSystemAudioState();
    expect(mocks.subscribe).toHaveBeenCalledTimes(1);
    mocks.stopSubscriber.mockClear();
    mocks.beginReception.mockClear();

    bindProSystemAudioSession(snapshot());

    expect(mocks.subscribe).toHaveBeenCalledTimes(1);
    expect(mocks.stopSubscriber).not.toHaveBeenCalled();
    expect(mocks.beginReception).not.toHaveBeenCalled();

    subscription.resolve(undefined);
    await Promise.resolve();
    await Promise.resolve();
    expect(toasts).toEqual([]);
  });

  it('tears down a remote graph when an active snapshot becomes suspended', async () => {
    api.getSystemAudioState.mockResolvedValueOnce(live());
    await refreshProSystemAudioState();
    mocks.stopSubscriber.mockClear();

    const suspended = snapshot();
    suspended.status = 'suspended';
    bindProSystemAudioSession(suspended);

    expect(mocks.stopSubscriber).toHaveBeenCalledTimes(1);
    expect(getProSystemAudioViewState()).toMatchObject({
      initialized: false,
      phase: 'idle',
    });
  });

  it('ignores an old subscription failure after a new room binds at the same generation', async () => {
    vi.useFakeTimers();
    const oldSubscription = deferred<void>();
    const toasts: unknown[] = [];
    bus.on('ui:show-toast', (...args) => toasts.push(args));
    mocks.subscribe.mockReturnValueOnce(oldSubscription.promise).mockResolvedValueOnce(undefined);
    api.getSystemAudioState.mockResolvedValueOnce(live()).mockResolvedValueOnce(live());

    await refreshProSystemAudioState();
    bindProSystemAudioSession(snapshot('presence_local_02', '000002'));
    await refreshProSystemAudioState();
    expect(mocks.subscribe).toHaveBeenCalledTimes(2);
    toasts.length = 0;

    oldSubscription.reject(new Error('old subscriber failed'));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2_500);

    expect(toasts).toEqual([]);
    expect(mocks.subscribe).toHaveBeenCalledTimes(2);
  });

  it('explicitly stops the recovered generation after the original attempt handle becomes stale', async () => {
    vi.useFakeTimers();
    const recoveredLeaseId = 'N'.repeat(43);
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      })
      .mockResolvedValueOnce({
        systemAudio: preparing(2),
        leaseId: recoveredLeaseId,
      });
    api.commitSystemAudioPublication
      .mockResolvedValueOnce(localLive())
      .mockResolvedValueOnce(localLive(2));
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1)).mockResolvedValueOnce(idle(2));

    await refreshProSystemAudioState();
    const originalAttempt = beginLocalProSystemAudioLeaseAttempt();
    await originalAttempt.result;
    await publishLocalProSystemAudio({} as MediaStreamTrack);

    mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
    await vi.advanceTimersByTimeAsync(2_500);
    await vi.waitFor(() => expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(2));

    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'live',
      generation: 2,
      isLocalOwner: true,
    });
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).not.toBeNull();
    mocks.stopPublisher.mockClear();

    await expect(originalAttempt.releaseIfCurrent()).resolves.toEqual(localLive(2));
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(mocks.stopPublisher).not.toHaveBeenCalled();
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).not.toBeNull();

    await releaseLocalProSystemAudioLease();

    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(2);
    expect(api.releaseSystemAudioLease.mock.calls[1]?.[0]).toEqual({
      code: '000001',
      generation: 2,
      leaseId: recoveredLeaseId,
    });
    expect(mocks.stopPublisher).toHaveBeenCalled();
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).toBeNull();
    await releaseLocalProSystemAudioLease();
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(2);
  });

  it('fences a recovery acquire exactly once when the user stops while it is pending', async () => {
    vi.useFakeTimers();
    const reacquire = deferred<{
      systemAudio: ProRoomSystemAudioState;
      leaseId: string;
    }>();
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(preparing(2));
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      })
      .mockReturnValueOnce(reacquire.promise);
    api.commitSystemAudioPublication.mockResolvedValueOnce(localLive());
    api.releaseSystemAudioLease
      .mockResolvedValueOnce(idle(1))
      .mockRejectedValueOnce(new Error('transient fence failure'))
      .mockResolvedValueOnce(idle(2));

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(api.acquireSystemAudioLease).toHaveBeenCalledTimes(2);
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);

    await releaseLocalProSystemAudioLease();
    reacquire.resolve({
      systemAudio: preparing(2),
      leaseId: 'N'.repeat(43),
    });
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();
    await Promise.resolve();

    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(2);
    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'preparing',
      generation: 2,
      isLocalOwner: true,
    });

    await vi.advanceTimersByTimeAsync(2_500);
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(3);
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'idle',
      generation: 2,
      localRequestPending: false,
    });
  });

  it('preserves a recovery grant adopted by a successor capture after stop', async () => {
    vi.useFakeTimers();
    const reacquire = deferred<{
      systemAudio: ProRoomSystemAudioState;
      leaseId: string;
    }>();
    const recoveredLeaseId = 'N'.repeat(43);
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      })
      .mockReturnValueOnce(reacquire.promise);
    api.commitSystemAudioPublication
      .mockResolvedValueOnce(localLive())
      .mockResolvedValueOnce(localLive(2));
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(api.acquireSystemAudioLease).toHaveBeenCalledTimes(2);
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);

    await releaseLocalProSystemAudioLease();
    const successor = beginLocalProSystemAudioLeaseAttempt();
    reacquire.resolve({
      systemAudio: preparing(2),
      leaseId: recoveredLeaseId,
    });
    await expect(successor.result).resolves.toEqual(preparing(2));
    await Promise.resolve();

    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'preparing',
      generation: 2,
      isLocalOwner: true,
    });

    await publishLocalProSystemAudio({} as MediaStreamTrack);

    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'live',
      generation: 2,
      isLocalOwner: true,
    });
    expect(mocks.publish).toHaveBeenCalledTimes(2);
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).not.toBeNull();

    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(2));
    await releaseLocalProSystemAudioLease();
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(2);
    expect(api.releaseSystemAudioLease.mock.calls[1]?.[0]).toEqual({
      code: '000001',
      generation: 2,
      leaseId: recoveredLeaseId,
    });
  });

  it('emits one reset loss while recovery is between release and reacquire', async () => {
    vi.useFakeTimers();
    const reacquire = deferred<{
      systemAudio: ProRoomSystemAudioState;
      leaseId: string;
    }>();
    const reasons: string[] = [];
    bus.on('pro-system-audio:lease-lost', (reason) => reasons.push(reason));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      })
      .mockReturnValueOnce(reacquire.promise);
    api.commitSystemAudioPublication.mockResolvedValueOnce(localLive());
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
    await vi.advanceTimersByTimeAsync(2_500);
    reasons.length = 0;

    resetProSystemAudioService();
    reacquire.resolve({
      systemAudio: preparing(2),
      leaseId: 'N'.repeat(43),
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(reasons).toEqual(['reset']);
    expect(mocks.publish).toHaveBeenCalledTimes(1);
  });

  it.each(['the recovery fails', 'a Stop during the re-acquire', 'a Stop during the publish'])(
    'restores the owner of a share that was live once when it ends by %s',
    async (ending) => {
      vi.useFakeTimers();
      const reacquire = deferred<{ systemAudio: ProRoomSystemAudioState; leaseId: string }>();
      const republish = deferred<never>();
      const stop = () => {
        restoreProPlaybackAfterSystemAudioRelease(() => true);
        return releaseLocalProSystemAudioLease();
      };
      // What capture does when its share is lost.
      bus.on('pro-system-audio:lease-lost', () => {
        stop().catch(() => {});
      });
      await startLocalShare();
      api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1)).mockResolvedValueOnce(idle(2));
      api.acquireSystemAudioLease.mockReturnValueOnce(reacquire.promise);
      mocks.publish.mockReturnValueOnce(republish.promise);
      mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
      await vi.advanceTimersByTimeAsync(2_500);
      // The recovery's own idle view is no end of the share.
      expect(api.acquireSystemAudioLease).toHaveBeenCalledTimes(2);
      expect(mocks.restorePlayback).not.toHaveBeenCalled();

      if (ending === 'a Stop during the re-acquire') await stop();
      reacquire.resolve({ systemAudio: preparing(2), leaseId: 'N'.repeat(43) });
      await vi.advanceTimersByTimeAsync(0);
      if (ending === 'a Stop during the publish') await stop();
      if (ending === 'the recovery fails') republish.reject(new Error('publisher unavailable'));
      await vi.advanceTimersByTimeAsync(0);

      expect(getProSystemAudioViewState()).toMatchObject({ phase: 'idle', generation: 2 });
      expect(mocks.restorePlayback).toHaveBeenCalledOnce();
      await observeState(idle(2));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mocks.restorePlayback).toHaveBeenCalledOnce();
    },
  );

  it('leaves a recovery lost to another live share to the listener restore', async () => {
    vi.useFakeTimers();
    bus.on('pro-system-audio:lease-lost', () => {
      restoreProPlaybackAfterSystemAudioRelease(() => true);
      releaseLocalProSystemAudioLease().catch(() => {});
    });
    await startLocalShare();
    api.releaseSystemAudioLease.mockResolvedValueOnce(live(2));
    mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(mocks.restorePlayback).not.toHaveBeenCalled();
    await observeState(idle(3));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).toHaveBeenCalledOnce();
    await observeState({ ...preparing(4), ownerParticipantId: REMOTE_ID });
    await observeState(idle(5));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.restorePlayback).toHaveBeenCalledOnce();
  });

  it('cleans local recovery state when release observes a remote owner', async () => {
    vi.useFakeTimers();
    const reasons: string[] = [];
    bus.on('pro-system-audio:lease-lost', (reason) => reasons.push(reason));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockResolvedValueOnce(localLive());
    api.releaseSystemAudioLease.mockResolvedValueOnce(live(2));

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    reasons.length = 0;
    mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
    await vi.advanceTimersByTimeAsync(2_500);

    expect(reasons).toEqual(['authoritative-revocation']);
    expect(api.acquireSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'live',
      generation: 2,
      isLocalOwner: false,
    });
  });

  it('cleans the recovered track when authority changes during the replacement publish', async () => {
    vi.useFakeTimers();
    const replacementPublish = deferred<{
      sessionId: string;
      track: { trackName: string; mid: string };
    }>();
    const reasons: string[] = [];
    bus.on('pro-system-audio:lease-lost', (reason) => reasons.push(reason));
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(live(3));
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      })
      .mockResolvedValueOnce({
        systemAudio: preparing(2),
        leaseId: 'N'.repeat(43),
      });
    api.commitSystemAudioPublication.mockResolvedValueOnce(localLive());
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
    mocks.publish
      .mockResolvedValueOnce({
        sessionId: 'realtime_session_01',
        track: { trackName: 'audio-stereo', mid: '0' },
      })
      .mockReturnValueOnce(replacementPublish.promise);

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    reasons.length = 0;
    mocks.sfuListener?.({ type: 'publisher-state', state: 'failed' });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(mocks.publish).toHaveBeenCalledTimes(2);

    await refreshProSystemAudioState();
    replacementPublish.reject(new Error('replacement superseded'));
    await vi.advanceTimersByTimeAsync(0);

    expect(reasons).toEqual(['authoritative-revocation']);
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'live',
      generation: 3,
      isLocalOwner: false,
    });
  });

  it('does not let an old heartbeat failure overwrite the new incarnation timer', async () => {
    vi.useFakeTimers();
    const oldHeartbeat = deferred<ProRoomSystemAudioState>();
    const toasts: unknown[] = [];
    bus.on('ui:show-toast', (...args) => toasts.push(args));
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(idle());
    api.acquireSystemAudioLease
      .mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      })
      .mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: 'N'.repeat(43),
      });
    api.commitSystemAudioPublication
      .mockResolvedValueOnce(localLive())
      .mockResolvedValueOnce(localLive());
    api.heartbeatSystemAudioLease
      .mockReturnValueOnce(oldHeartbeat.promise)
      .mockResolvedValueOnce(localLive());

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(1);

    bindProSystemAudioSession(snapshot('presence_local_02', '000002'));
    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    toasts.length = 0;

    oldHeartbeat.reject(new Error('old heartbeat failed'));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(toasts).toEqual([]);

    await vi.advanceTimersByTimeAsync(12_500);
    expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(2);
    expect(toasts).toEqual([]);
  });

  it('forwards the authoritative lease-loss reason to capture orchestration', async () => {
    const reasons: string[] = [];
    bus.on('pro-system-audio:lease-lost', (reason) => reasons.push(reason));
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(idle(1));
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await refreshProSystemAudioState();

    expect(reasons).toEqual(['authoritative-revocation']);
  });

  it('stops an equal participant publisher after server revocation', async () => {
    vi.useFakeTimers();
    const reasons: string[] = [];
    bus.on('pro-system-audio:lease-lost', (reason) => reasons.push(reason));
    api.getSystemAudioState.mockResolvedValueOnce(idle()).mockResolvedValueOnce(idle(2));
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockResolvedValueOnce(localLive());
    api.heartbeatSystemAudioLease.mockRejectedValueOnce(new Error('generation mismatch'));

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    const track = {} as MediaStreamTrack;
    await publishLocalProSystemAudio(track);
    mocks.stopPublisher.mockClear();

    await vi.advanceTimersByTimeAsync(15_000);

    expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(api.getSystemAudioState).toHaveBeenCalledTimes(2);
    expect(mocks.stopPublisher).toHaveBeenCalledTimes(1);
    expect(reasons).toEqual(['authoritative-revocation']);
    expect(getProSystemAudioViewState()).toMatchObject({
      phase: 'idle',
      isLocalOwner: false,
      localRequestPending: false,
    });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(1);
  });

  describe('when this account may no longer share', () => {
    const REFUSED = () => new ProRoomApiError('CAPABILITY_REQUIRED', 403);

    function signedOut(): ProRoomSnapshot {
      const next = snapshot();
      if (next.viewer) next.viewer.capabilities = ['queue.mutate'];
      return next;
    }

    async function shareLive(route: 'direct' | 'sfu'): Promise<{
      reasons: string[];
      toasts: unknown[];
    }> {
      vi.useFakeTimers();
      const reasons: string[] = [];
      const toasts: unknown[] = [];
      bus.on('pro-system-audio:lease-lost', (reason) => reasons.push(reason));
      bus.on('ui:show-toast', (message) => toasts.push(message));
      if (route === 'direct') {
        mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
      }
      api.getSystemAudioState.mockResolvedValueOnce(idle());
      api.acquireSystemAudioLease.mockResolvedValueOnce({
        systemAudio: preparing(),
        leaseId: LEASE_ID,
      });
      let committed: ProRoomSystemAudioState = idle();
      api.commitSystemAudioPublication.mockImplementationOnce(async (request) => {
        committed = localLiveWithPublication(request.publication);
        return committed;
      });
      await refreshProSystemAudioState();
      await acquireLocalProSystemAudioLease();
      await publishLocalProSystemAudio({} as MediaStreamTrack);
      // The room still holds the share for this device.
      api.getSystemAudioState.mockImplementation(async () => committed);
      toasts.length = 0;
      return { reasons, toasts };
    }

    it.each(['direct', 'sfu'] as const)(
      'ends the %s share after two refusals in a row, without calling the connection unstable',
      async (route) => {
        const { reasons, toasts } = await shareLive(route);
        api.heartbeatSystemAudioLease.mockRejectedValue(REFUSED());

        bindProSystemAudioSession(signedOut());
        await vi.advanceTimersByTimeAsync(1_000);
        // A further snapshot does not push the question back.
        bindProSystemAudioSession(signedOut());
        await vi.advanceTimersByTimeAsync(1_500);
        expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(1);
        expect(reasons).toEqual([]);

        await vi.advanceTimersByTimeAsync(2_500);
        expect(reasons).toEqual(['owner-lost']);
        expect(toasts).toEqual([]);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(2);
      },
    );

    it('keeps the share through the moment an account check holds the right back', async () => {
      const { reasons, toasts } = await shareLive('sfu');
      api.heartbeatSystemAudioLease
        .mockRejectedValueOnce(REFUSED())
        .mockImplementation(() => api.getSystemAudioState());

      await vi.advanceTimersByTimeAsync(15_000);
      expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2_500);
      expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(12_500);
      expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(2_500);
      expect(api.heartbeatSystemAudioLease).toHaveBeenCalledTimes(3);
      expect(reasons).toEqual([]);
      expect(toasts).toEqual([]);
    });
  });

  it('bounds an unmetered direct publisher when Cloudflare authority heartbeats stay unreachable', async () => {
    vi.useFakeTimers();
    const reasons: string[] = [];
    bus.on('pro-system-audio:lease-lost', (reason) => reasons.push(reason));
    mocks.attemptDirect.mockImplementation(async (options) => directDescriptor(options));
    api.getSystemAudioState.mockResolvedValueOnce(idle());
    const heartbeatFailure = new Error('authority plane unreachable');
    for (let attempt = 0; attempt < 30; attempt += 1) {
      api.heartbeatSystemAudioLease.mockRejectedValueOnce(heartbeatFailure);
      api.getSystemAudioState.mockRejectedValueOnce(heartbeatFailure);
    }
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementationOnce(async (request) =>
      localLiveWithPublication(request.publication),
    );

    await refreshProSystemAudioState();
    await acquireLocalProSystemAudioLease();
    await publishLocalProSystemAudio({} as MediaStreamTrack);
    mocks.resetDirect.mockClear();

    // The first normal heartbeat fails at 15 s. Brief recovery remains
    // allowed, but four additional normal heartbeat intervals without an
    // authoritative response must close the otherwise-unbounded direct route.
    await vi.advanceTimersByTimeAsync(15_000);
    expect(reasons).toEqual([]);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(reasons).toEqual(['connection-lost']);
    expect(mocks.resetDirect).toHaveBeenCalledWith({
      notifyPeers: true,
      reason: 'superseded',
    });
    expect(getManagedTimer('pro-system-audio-lease-heartbeat')).toBeNull();
  });
});

// 9.0.28 (owner decision 2026-10-31): a share with LAN-direct targets starts
// its one SFU attempt beside the LAN-direct attempt, with the sender holding
// no track (publishProSystemAudioSfu with holdMedia). A proven LAN-direct
// stops it before the lan-direct commit; a failed one releases the hold and
// commits the prepared descriptor at once. A held fallback already lost when
// LAN-direct fails (its request failed, or its connection failed while held)
// leaves the share where 9.0.27 was at that moment: one ordinary publish, then
// the commit (release owner decision 2026-10-31, under the owner's delegation).
describe('PRO system-audio held SFU fallback beside the LAN-direct attempt', () => {
  const SFU_DESCRIPTOR = {
    sessionId: 'realtime_session_01',
    track: { trackName: 'audio-stereo', mid: '0' },
  };
  /** The ordinary publish's own publication, after a lost held fallback. */
  const ORDINARY_DESCRIPTOR = {
    sessionId: 'realtime_session_02',
    track: { trackName: 'audio-stereo-2', mid: '0' },
  };

  beforeEach(() => {
    // vi.clearAllMocks keeps queued one-time answers; this block starts from none.
    for (const request of Object.values(api)) request.mockReset();
    mocks.publish.mockReset().mockResolvedValue(SFU_DESCRIPTOR);
  });

  /** The ordinary (unheld) publish 9.0.27 made at the LAN-direct failure, with no preflight left. */
  function expectOneOrdinaryPublish(track: MediaStreamTrack, startedAt: number): void {
    expect(unheldPublishes()).toHaveLength(1);
    const [options, preflight] = unheldPublishes()[0]!;
    expect(options).toEqual({
      track,
      generation: 1,
      roomId: '000001',
      expiresAt: expect.any(Number),
    });
    expect(options.expiresAt).toBeGreaterThanOrEqual(startedAt + SYSTEM_AUDIO_SHARE_LIMIT_MS);
    // The held publish consumed the lease attempt's preflight.
    expect(preflight).toBeUndefined();
  }

  /** Authority idle one generation below; the next acquire grants `generation`. */
  async function readyToShare(generation = 1): Promise<void> {
    api.getSystemAudioState.mockResolvedValueOnce(idle(generation - 1));
    api.acquireSystemAudioLease.mockResolvedValueOnce({
      systemAudio: preparing(generation),
      leaseId: LEASE_ID,
    });
    api.commitSystemAudioPublication.mockImplementation(async (request) =>
      localLiveWithPublication(request.publication, request.generation),
    );
    await refreshProSystemAudioState();
  }

  it('starts the held SFU publish beside a pending LAN-direct attempt with the lease preflight', async () => {
    const lan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
    mocks.attemptDirect.mockReturnValue(lan.promise);
    const track = { id: 'capture-stereo' } as MediaStreamTrack;
    await readyToShare();
    const attempt = beginLocalProSystemAudioLeaseAttempt();
    await attempt.result;
    const preflight = mocks.beginPublisherPreflight.mock.results[0]?.value;
    expect(preflight).toBeDefined();

    const startedAt = Date.now();
    const publishing = publishLocalProSystemAudio(track);
    await Promise.resolve();

    expect(mocks.attemptDirect).toHaveBeenCalledTimes(1);
    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect(mocks.publish.mock.calls[0]?.[0]).toEqual({
      track,
      generation: 1,
      roomId: '000001',
      expiresAt: expect.any(Number),
      holdMedia: true,
    });
    expect(mocks.publish.mock.calls[0]?.[0].expiresAt).toBeGreaterThanOrEqual(
      startedAt + SYSTEM_AUDIO_SHARE_LIMIT_MS,
    );
    expect(mocks.publish.mock.calls[0]?.[1]).toBe(preflight);
    expect(mocks.cancelPublisherPreflight).not.toHaveBeenCalled();
    expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();

    lan.resolve(null);
    await publishing;
  });

  it('commits as soon as LAN-direct fails when the held publish is already prepared', async () => {
    vi.useFakeTimers();
    await readyToShare();
    await acquireLocalProSystemAudioLease();
    mocks.attemptDirect.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(null), 2_000)),
    );
    mocks.publish.mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve(SFU_DESCRIPTOR), 1_600)),
    );
    const startedAt = Date.now();
    let committedAfterMs: number | null = null;
    api.commitSystemAudioPublication.mockImplementation(async (request) => {
      committedAfterMs = Date.now() - startedAt;
      return localLiveWithPublication(request.publication);
    });

    const publishing = publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(committedAfterMs).toBeNull();
    await vi.advanceTimersByTimeAsync(1);

    // Before 9.0.28 the SFU publish started only now and the commit landed at 3,600 ms.
    expect(committedAfterMs).toBe(2_000);
    await expect(publishing).resolves.toMatchObject({
      status: 'live',
      publication: { sessionId: 'realtime_session_01' },
    });
    expect(mocks.publish).toHaveBeenCalledTimes(1);
  });

  it.each([
    { failure: 'a transient Worker 502', error: () => new Error('HTTP 502') },
    {
      failure: "the Worker's new-session limit (429)",
      error: () => new Error('Too many requests'),
    },
  ])(
    'a held publish whose request failed in the LAN-direct window ($failure): one ordinary publish at the LAN-direct failure, then its commit, as 9.0.27',
    async ({ error }) => {
      const lan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
      mocks.attemptDirect.mockReturnValue(lan.promise);
      mocks.publish.mockRejectedValueOnce(error()).mockResolvedValueOnce(ORDINARY_DESCRIPTOR);
      await readyToShare();
      await acquireLocalProSystemAudioLease();
      const track = { id: 'capture-stereo' } as MediaStreamTrack;
      const startedAt = Date.now();

      const publishing = publishLocalProSystemAudio(track);
      await vi.waitFor(() => expect(heldPublishes()).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 0));
      // The held publish already failed; nothing more starts before the LAN-direct decision.
      expect(unheldPublishes()).toEqual([]);
      lan.resolve(null);

      await expect(publishing).resolves.toMatchObject({
        status: 'live',
        publication: { sessionId: 'realtime_session_02' },
      });
      expect(heldPublishes()).toHaveLength(1);
      expectOneOrdinaryPublish(track, startedAt);
      expect(mocks.releaseHold).not.toHaveBeenCalled();
      expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1);
      expect(api.commitSystemAudioPublication.mock.calls[0]?.[0]).toMatchObject({
        generation: 1,
        publication: {
          sessionId: 'realtime_session_02',
          track: { trackName: 'audio-stereo-2', mid: '0' },
        },
      });
      // The ordinary publish reported itself, as in 9.0.27: no released fallback to report.
      expect(mocks.reportCommitted).not.toHaveBeenCalled();
      expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
    },
  );

  it("a held publish still in flight at the LAN-direct failure is the share's one post-LAN attempt: its failure fails the share with no ordinary publish", async () => {
    // 9.0.27 started its one publish at this moment; the held one is already
    // that attempt, so its failure fails the share as 9.0.27's failed publish did.
    const lan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
    const held = deferred<typeof SFU_DESCRIPTOR>();
    mocks.attemptDirect.mockReturnValue(lan.promise);
    mocks.publish.mockReturnValueOnce(held.promise);
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
    await readyToShare();
    await acquireLocalProSystemAudioLease();
    const settled = publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack).then(
      () => 'published',
      (error: unknown) => error,
    );
    await vi.waitFor(() => expect(heldPublishes()).toHaveLength(1));
    lan.resolve(null);
    // The flight is parked on the held publish.
    await new Promise((resolve) => setTimeout(resolve, 0));
    mocks.stopPublisher.mockClear();
    const failure = new Error('HTTP 502');
    held.reject(failure);

    expect(await settled).toBe(failure);
    expect(unheldPublishes()).toEqual([]);
    expect(mocks.releaseHold).not.toHaveBeenCalled();
    expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    // The failed publish's own teardown, the release it makes and the
    // controller's lease loss during that release, as for a failed publish today.
    expect(mocks.stopPublisher).toHaveBeenCalledTimes(3);
  });

  it("9.0.27's one ordinary publish failing too fails the share as 9.0.27's failed publish did, with no third attempt", async () => {
    vi.useFakeTimers();
    const lan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
    mocks.attemptDirect.mockReturnValue(lan.promise);
    const heldFailure = new Error('HTTP 502');
    const ordinaryFailure = new Error('Too many requests');
    mocks.publish.mockRejectedValueOnce(heldFailure).mockRejectedValueOnce(ordinaryFailure);
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
    await readyToShare();
    await acquireLocalProSystemAudioLease();
    const settled = publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack).then(
      () => 'published',
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(heldPublishes()).toHaveLength(1);
    mocks.stopPublisher.mockClear();
    lan.resolve(null);

    // The ordinary publish's own error: capture answers it with
    // system_audio.pro_publish_failed, as it did 9.0.27's failed publish.
    expect(await settled).toBe(ordinaryFailure);
    expect(heldPublishes()).toHaveLength(1);
    expect(unheldPublishes()).toHaveLength(1);
    expect(mocks.releaseHold).not.toHaveBeenCalled();
    expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
    // The failed publish's own teardown, the release it makes and the
    // controller's lease loss during that release, as for a failed publish today.
    expect(mocks.stopPublisher).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.publish).toHaveBeenCalledTimes(2);
    expect(api.acquireSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(getManagedTimer('pro-system-audio-publisher-retry')).toBeNull();
  });

  it.each(['an explicit stop', 'a new presence incarnation'] as const)(
    "%s while 9.0.27's ordinary publish is pending ends the stale flight as superseded, with no commit and no second release",
    async (teardown) => {
      const lan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
      const ordinary = deferred<typeof ORDINARY_DESCRIPTOR>();
      mocks.attemptDirect.mockReturnValue(lan.promise);
      mocks.publish
        .mockRejectedValueOnce(new Error('HTTP 502'))
        .mockReturnValueOnce(ordinary.promise);
      api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
      await readyToShare();
      await acquireLocalProSystemAudioLease();
      const settled = publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack).then(
        () => 'published',
        (error: unknown) => error,
      );
      await vi.waitFor(() => expect(heldPublishes()).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 0));
      lan.resolve(null);
      await vi.waitFor(() => expect(unheldPublishes()).toHaveLength(1));

      if (teardown === 'an explicit stop') await releaseLocalProSystemAudioLease();
      else bindProSystemAudioSession(snapshot('presence_local_02'));
      expect(mocks.stopPublisher).toHaveBeenCalled();
      mocks.stopPublisher.mockClear();
      // The teardown's stop aborted the pending ordinary publish.
      ordinary.reject(new DOMException('The operation was aborted.', 'AbortError'));

      expect(await settled).toMatchObject({ code: 'OPERATION_SUPERSEDED' });
      expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();
      expect(mocks.releaseHold).not.toHaveBeenCalled();
      expect(mocks.reportCommitted).not.toHaveBeenCalled();
      expect(mocks.stopPublisher).not.toHaveBeenCalled();
      // The explicit stop's own release only; a new incarnation fences the
      // lease without one. The stale flight releases nothing.
      expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(
        teardown === 'an explicit stop' ? 1 : 0,
      );
      expect(mocks.publish).toHaveBeenCalledTimes(2);
    },
  );

  it.each(['its request failed', 'its connection failed while held'] as const)(
    'a held publish that was lost (%s) is ignored when LAN-direct proves: no ordinary publish',
    async (loss) => {
      vi.useFakeTimers();
      const toasts: unknown[] = [];
      bus.on('ui:show-toast', (...args) => toasts.push(args));
      const lan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
      mocks.attemptDirect.mockReturnValue(lan.promise);
      // The transport reports a lost held publication without a descriptor.
      const reportLoss = (message: string) =>
        mocks.sfuListener?.({
          type: 'publisher-state',
          state: 'failed',
          descriptor: null,
          message,
        });
      if (loss === 'its request failed') {
        mocks.publish.mockImplementationOnce(async () => {
          reportLoss('HTTP 429');
          throw new Error('HTTP 429');
        });
      }
      await readyToShare();
      await acquireLocalProSystemAudioLease();

      const publishing = publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
      await vi.advanceTimersByTimeAsync(0);
      expect(heldPublishes()).toHaveLength(1);
      if (loss === 'its connection failed while held') {
        reportLoss('PRO system-audio SFU publisher connection failed');
        mocks.holdReady.mockReturnValue(false);
      }
      lan.resolve(directDescriptor(mocks.attemptDirect.mock.calls[0]![0]));
      const state = await publishing;

      expect(state.publication).toMatchObject({ transport: 'lan-direct', protocolVersion: 2 });
      expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1);
      expect(unheldPublishes()).toEqual([]);
      expect(mocks.releaseHold).not.toHaveBeenCalled();
      expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
      expect(toasts).toEqual([]);
      expect(getManagedTimer('pro-system-audio-publisher-retry')).toBeNull();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.publish).toHaveBeenCalledTimes(1);
      expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
      expect(api.acquireSystemAudioLease).toHaveBeenCalledTimes(1);
      expect(toasts).toEqual([]);
    },
  );

  it.each(['fails', 'proves'] as const)(
    'explicit stop during the LAN-direct window stops the held publisher and commits nothing when LAN-direct then %s',
    async (outcome) => {
      const lan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
      mocks.attemptDirect.mockReturnValue(lan.promise);
      api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
      await readyToShare();
      await acquireLocalProSystemAudioLease();
      const publishing = publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
      const settled = publishing.then(
        () => 'published',
        (error: unknown) => error,
      );
      await vi.waitFor(() => expect(heldPublishes()).toHaveLength(1));
      mocks.stopPublisher.mockClear();

      await releaseLocalProSystemAudioLease();
      expect(mocks.stopPublisher).toHaveBeenCalled();
      lan.resolve(
        outcome === 'fails' ? null : directDescriptor(mocks.attemptDirect.mock.calls[0]![0]),
      );

      expect(await settled).toMatchObject({ code: 'OPERATION_SUPERSEDED' });
      expect(mocks.releaseHold).not.toHaveBeenCalled();
      expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();
      expect(unheldPublishes()).toEqual([]);
    },
  );

  it('a teardown during the hold release commits nothing', async () => {
    const release = deferred<void>();
    mocks.attemptDirect.mockResolvedValue(null);
    mocks.releaseHold.mockReturnValueOnce(release.promise);
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
    await readyToShare();
    await acquireLocalProSystemAudioLease();
    const publishing = publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack);
    const settled = publishing.then(
      () => 'published',
      (error: unknown) => error,
    );
    await vi.waitFor(() => expect(mocks.releaseHold).toHaveBeenCalledTimes(1));

    await releaseLocalProSystemAudioLease();
    mocks.stopPublisher.mockClear();
    release.resolve(undefined);

    expect(await settled).toMatchObject({ code: 'OPERATION_SUPERSEDED' });
    expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();
    expect(mocks.stopPublisher).not.toHaveBeenCalled();
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
  });

  it("a stale flight neither releases nor stops a successor's held publisher", async () => {
    const staleLan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
    const successorLan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
    mocks.attemptDirect
      .mockReturnValueOnce(staleLan.promise)
      .mockReturnValueOnce(successorLan.promise);
    const successorDescriptor = {
      sessionId: 'realtime_session_02',
      track: { trackName: 'new-audio-stereo', mid: '0' },
    };
    mocks.publish.mockResolvedValueOnce(SFU_DESCRIPTOR).mockResolvedValueOnce(successorDescriptor);
    await readyToShare();
    await acquireLocalProSystemAudioLease();
    const stalePublish = publishLocalProSystemAudio({ id: 'capture-a' } as MediaStreamTrack);
    const staleSettled = stalePublish.then(
      () => 'published',
      (error: unknown) => error,
    );
    await vi.waitFor(() => expect(heldPublishes()).toHaveLength(1));

    bindProSystemAudioSession(snapshot('presence_local_02'));
    await readyToShare(2);
    await acquireLocalProSystemAudioLease();
    const successorPublish = publishLocalProSystemAudio({ id: 'capture-b' } as MediaStreamTrack);
    await vi.waitFor(() => expect(heldPublishes()).toHaveLength(2));
    expect(heldPublishes()[1]?.[0]).toMatchObject({ generation: 2, holdMedia: true });
    mocks.stopPublisher.mockClear();

    staleLan.resolve(null);
    expect(await staleSettled).toMatchObject({ code: 'OPERATION_SUPERSEDED' });
    expect(mocks.releaseHold).not.toHaveBeenCalled();
    expect(mocks.stopPublisher).not.toHaveBeenCalled();
    expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();

    successorLan.resolve(null);
    await expect(successorPublish).resolves.toMatchObject({ status: 'live', generation: 2 });
    expect(mocks.releaseHold).toHaveBeenCalledTimes(1);
    expect(mocks.releaseHold).toHaveBeenCalledWith(successorDescriptor);
    expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1);
    expect(api.commitSystemAudioPublication.mock.calls[0]?.[0]).toMatchObject({
      generation: 2,
      publication: { sessionId: 'realtime_session_02' },
    });
    expect(mocks.stopPublisher).not.toHaveBeenCalled();
  });

  it('a released fallback whose commit is refused is never reported published', async () => {
    mocks.attemptDirect.mockResolvedValue(null);
    await readyToShare();
    const refused = new Error('SYSTEM_AUDIO_INVALID_TRANSITION');
    api.commitSystemAudioPublication.mockRejectedValueOnce(refused);
    api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
    await acquireLocalProSystemAudioLease();

    await expect(
      publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack),
    ).rejects.toBe(refused);

    expect(mocks.releaseHold).toHaveBeenCalledTimes(1);
    expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1);
    expect(mocks.reportCommitted).not.toHaveBeenCalled();
    expect(mocks.stopPublisher).toHaveBeenCalled();
    expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
  });

  it.each(['proves', 'fails'] as const)(
    'a held publish refused synchronously becomes data, its preflight cancelled, and the share follows LAN-direct when it %s',
    async (outcome) => {
      const lan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
      mocks.attemptDirect.mockReturnValue(lan.promise);
      const refused = new TypeError('track has already ended');
      // The same ended track refuses every publish, the held one and 9.0.27's ordinary one alike.
      mocks.publish.mockImplementation(() => {
        throw refused;
      });
      api.releaseSystemAudioLease.mockResolvedValueOnce(idle(1));
      await readyToShare();
      const attempt = beginLocalProSystemAudioLeaseAttempt();
      await attempt.result;
      const preflight = mocks.beginPublisherPreflight.mock.results[0]?.value;
      expect(preflight).toBeDefined();

      const settled = publishLocalProSystemAudio({ id: 'capture-stereo' } as MediaStreamTrack).then(
        (state) => state,
        (error: unknown) => error,
      );
      await Promise.resolve();
      expect(heldPublishes()).toHaveLength(1);
      expect(mocks.cancelPublisherPreflight).toHaveBeenCalledWith(preflight);
      lan.resolve(
        outcome === 'proves' ? directDescriptor(mocks.attemptDirect.mock.calls[0]![0]) : null,
      );
      const result = await settled;

      if (outcome === 'proves') {
        expect(result).toMatchObject({
          status: 'live',
          publication: { transport: 'lan-direct', protocolVersion: 2 },
        });
        expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
        expect(unheldPublishes()).toEqual([]);
      } else {
        // At the LAN-direct failure the share makes 9.0.27's one ordinary
        // publish, which the same refusal fails, as a refused SFU publish did.
        expect(result).toBe(refused);
        expect(unheldPublishes()).toHaveLength(1);
        expect(api.commitSystemAudioPublication).not.toHaveBeenCalled();
        expect(api.releaseSystemAudioLease).toHaveBeenCalledTimes(1);
      }
      expect(mocks.releaseHold).not.toHaveBeenCalled();
      expect(mocks.reportCommitted).not.toHaveBeenCalled();
    },
  );

  it('a held publisher whose connection fails in the LAN-direct window: one ordinary publish at the LAN-direct failure, then its commit, as 9.0.27, and no recovery', async () => {
    vi.useFakeTimers();
    const lan = deferred<ProSystemAudioDirectPublicationDescriptor | null>();
    mocks.attemptDirect.mockReturnValue(lan.promise);
    mocks.publish.mockResolvedValueOnce(SFU_DESCRIPTOR).mockResolvedValueOnce(ORDINARY_DESCRIPTOR);
    await readyToShare();
    await acquireLocalProSystemAudioLease();
    const track = { id: 'capture-stereo' } as MediaStreamTrack;
    const startedAt = Date.now();
    const publishing = publishLocalProSystemAudio(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(heldPublishes()).toHaveLength(1);

    // The prepared fallback's connection fails: the transport names no
    // session, no longer holds it and would refuse to release it.
    mocks.sfuListener?.({
      type: 'publisher-state',
      state: 'failed',
      descriptor: null,
      message: 'PRO system-audio SFU publisher connection failed',
    });
    mocks.holdReady.mockReturnValue(false);
    mocks.releaseHold.mockRejectedValue(new Error('PRO_SFU_FALLBACK_UNAVAILABLE'));
    expect(getManagedTimer('pro-system-audio-publisher-retry')).toBeNull();
    expect(unheldPublishes()).toEqual([]);
    lan.resolve(null);

    await expect(publishing).resolves.toMatchObject({
      status: 'live',
      publication: { sessionId: 'realtime_session_02' },
    });
    expect(mocks.holdReady).toHaveBeenCalledWith(SFU_DESCRIPTOR);
    expectOneOrdinaryPublish(track, startedAt);
    expect(mocks.releaseHold).not.toHaveBeenCalled();
    expect(api.commitSystemAudioPublication).toHaveBeenCalledTimes(1);
    expect(api.commitSystemAudioPublication.mock.calls[0]?.[0]).toMatchObject({
      generation: 1,
      publication: {
        sessionId: 'realtime_session_02',
        track: { trackName: 'audio-stereo-2', mid: '0' },
      },
    });
    expect(mocks.reportCommitted).not.toHaveBeenCalled();
    expect(api.releaseSystemAudioLease).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.publish).toHaveBeenCalledTimes(2);
    expect(api.acquireSystemAudioLease).toHaveBeenCalledTimes(1);
    expect(getManagedTimer('pro-system-audio-publisher-retry')).toBeNull();
  });
});
