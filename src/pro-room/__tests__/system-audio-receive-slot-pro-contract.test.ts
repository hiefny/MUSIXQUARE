/**
 * @vitest-environment jsdom
 *
 * C4-0 owner-boundary contract for the device-wide system-audio receive slot,
 * PRO coordinator paths (SFU subscription and LAN-direct track delivery), the
 * Standard-to-PRO switch, share end, leave and force-stop. Standard paths are in
 * src/network/__tests__/system-audio-receive-slot-contract.test.ts. The setup
 * follows the G1 harness (system-audio-subscriber-watchdog.test.ts), with the
 * Standard SFU adapter and the decoder primer real instead of mocked.
 *
 * Registry records (docs/design/resource-ownership-registry.md):
 * - RO-04 System-audio receive slot (placeholder, receiving flag, restore meta,
 *   source on widener.input, decoder primer, receive deadline per route).
 * - RO-20 PRO system-audio lease and publication: the publication a listener
 *   receives (live SFU or LAN-direct, the direct-to-SFU promotion and the share
 *   end), and a local publisher only as far as the receive slot sees it: its
 *   'system-audio' playback claim with sharing meta (the claim system-capture.ts
 *   makes), a live state naming the local participant, and running capture
 *   (stopAllMedia then emits force-stop). The capture, lease claim and publish
 *   flows themselves are not exercised.
 * - RO-21 PRO checkpoint re-apply: only whether the post-share restore is asked
 *   for (the restore callback the runtime passes in), not what it re-applies.
 *
 * Real: pro-room/system-audio-service.ts with its controller, the guest
 * placeholder and watchdog (network/system-audio-guest.ts), the Standard SFU
 * guest adapter and route freeze (network/system-audio-sfu.ts,
 * system-audio-delivery.ts), protocol dispatch, player/ownership, core/state,
 * bus and managed timers, and the decoder primer. Listeners register once in
 * the production order (guest, Standard SFU, PRO service).
 *
 * Replaced, all native seams (see the harness for what each fake models and
 * leaves out): the PRO SFU and LAN-direct transports, Web Audio, the Cloudflare
 * Realtime API, RTCPeerConnection, MediaStream, media teardown (stopAllMedia
 * spy), the Standard TURN loader, the local capture module (inactive), the
 * room API's GET /system-audio and the chat notice (publisher side only). The
 * PRO live budget is carried only as data: the server installs liveExpiresAt
 * at an SFU commit and at a direct-to-SFU promotion (a LAN-direct live has
 * none), but the subscriber's own expiry timer at that instant is not
 * modelled, so no test reaches it.
 *
 * Each test pins main d84f53f5 (9.0.3), which carries two fix lanes that
 * changed rows pinned earlier on c08b6c39. G5 (9.0.2): a PRO LAN-direct
 * listener begins without the guest's 30 s watchdog; the coordinator's direct
 * receive deadline shows connection_unstable once per generation and keeps
 * the placeholder for a late track. G6 (9.0.3): a same-publication SFU retry
 * keeps the coordinator's publication key and the placeholder, so the
 * reception start (stopAllMedia, host-started) runs once per publication.
 * Those rows say "fixed in 9.0.2 (G5)" or "fixed in 9.0.3 (G6)"; every other
 * comment names a known gap and the increment planned for it.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG, SYSTEM_AUDIO_SHARE_LIMIT_MS } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { log } from '../../core/log.ts';
import { batchSetState, getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { handleData } from '../../network/protocol.ts';
import { markQueueAuthorityReady } from '../../network/queue-authority.ts';
import { getGuestSystemAudioShareRoute } from '../../network/system-audio-delivery.ts';
import {
  getSystemAudioGuestDebugSnapshot,
  registerSystemAudioGuestListeners,
} from '../../network/system-audio-guest.ts';
import {
  getSystemAudioSfuDebugSnapshot,
  registerSystemAudioSfuListeners,
} from '../../network/system-audio-sfu.ts';
import {
  claimPlaybackOwner,
  createFileTrackMeta,
  createSystemAudioTrackMeta,
  setPlaybackIdle,
} from '../../player/ownership.ts';
import type { DataConnection } from '../../types/index.ts';
import type { ProRoomApiClient } from '../api.ts';
import type {
  ProRoomSnapshot,
  ProRoomSystemAudioPublication,
  ProRoomSystemAudioState,
} from '../contracts.ts';
import {
  acceptProSystemAudioHeartbeatState,
  bindProSystemAudioSession,
  configureProSystemAudioService,
  refreshProSystemAudioState,
  registerProSystemAudioServiceListeners,
  resetProSystemAudioService,
} from '../system-audio-service.ts';
import {
  FakeRTCPeerConnection,
  installNativeGlobals,
  makeAudioTrack,
  media,
  observeReceiveBoundary,
  primerElements,
  proDirect,
  proSfu,
  realtime,
  resetNativeFakes,
  webAudio,
  type ReceiveObservations,
} from '../../network/__tests__/__helpers__/system-audio-receive-harness.ts';

vi.mock('../../i18n/index.ts', () => ({ t: (key: string) => key }));
vi.mock('../../audio/context.ts', async () => {
  const { webAudio: fake } =
    await import('../../network/__tests__/__helpers__/system-audio-receive-harness.ts');
  return { getAudioContext: () => fake.context };
});
vi.mock('../../audio/engine.ts', async () => {
  const { webAudio: fake } =
    await import('../../network/__tests__/__helpers__/system-audio-receive-harness.ts');
  return { initAudio: fake.initAudio, getWidener: fake.getWidener };
});
vi.mock('../../player/transport.ts', async () => {
  const { media: fake } =
    await import('../../network/__tests__/__helpers__/system-audio-receive-harness.ts');
  return { stopAllMedia: fake.stopAllMedia };
});
vi.mock('../../core/capability.ts', async () => {
  const { realtime: fake } =
    await import('../../network/__tests__/__helpers__/system-audio-receive-harness.ts');
  return {
    fetchWithCapability: fake.fetchWithCapability,
    isCapabilityChallengeCancelled: () => false,
  };
});
vi.mock('../../network/standard-room-prerequisites.ts', () => ({
  getStandardRoomTurnCredentials: async () => null,
}));
vi.mock('../../audio/system-capture.ts', () => ({
  getCapturedAudioStream: () => null,
  isSystemAudioActive: () => false,
}));
vi.mock('../../chat/protocol.ts', () => ({ broadcastSystemMessage: vi.fn() }));
vi.mock(
  '../../network/pro-system-audio-sfu.ts',
  async () =>
    (await import('../../network/__tests__/__helpers__/system-audio-receive-harness.ts')).proSfu
      .module,
);
vi.mock(
  '../../network/pro-system-audio-direct.ts',
  async () =>
    (await import('../../network/__tests__/__helpers__/system-audio-receive-harness.ts')).proDirect
      .module,
);

const ROOM_CODE = '000001';
const LOCAL_ID = 'participant_00001';
const REMOTE_ID = 'participant_00002';
const PUBLICATION_ID = 'publication_00001';
// One PRO SFU attempt (TURN plus three Realtime calls) in the transport fake.
const PRO_TRACK_AT_MS = 1_000;
// A fixed live budget well past the fake clock. The server never slides it on
// a heartbeat, so repeating the same state keeps the same publication key.
const LIVE_EXPIRES_AT = 1_900_007_200_000;
// The server's live budget (SYSTEM_AUDIO_LIVE_TTL_MS in
// cloudflare/pro-room-worker.ts, not exported) equals the client share limit.
const LIVE_TTL_MS = SYSTEM_AUDIO_SHARE_LIMIT_MS;

const api = { getSystemAudioState: vi.fn<() => Promise<ProRoomSystemAudioState>>() };
const restorePlayback = vi.fn(async () => true);

let previousTitle: string | undefined;
let seen: ReceiveObservations;

function snapshot(presenceIncarnationId = 'presence_0000000001'): ProRoomSnapshot {
  return {
    roomCode: ROOM_CODE,
    status: 'active',
    viewer: { participantId: LOCAL_ID, presenceIncarnationId, capabilities: [] },
    presence: {
      coordinatorEpoch: 1,
      participants: [
        { participantId: LOCAL_ID, displayName: 'Listener' },
        { participantId: REMOTE_ID, displayName: 'Sharer' },
      ],
    },
  } as unknown as ProRoomSnapshot;
}

const sfuPublication = (): ProRoomSystemAudioPublication => ({
  publicationId: PUBLICATION_ID,
  sessionId: 'realtime_session_01',
  track: { trackName: 'audio-stereo', mid: '0' },
});
const directPublication = (): ProRoomSystemAudioPublication => ({
  publicationId: PUBLICATION_ID,
  transport: 'lan-direct',
  protocolVersion: 2,
});

/** The PRO Worker answers an SFU live with its media deadline and a LAN-direct one with null. */
function live(
  publication: ProRoomSystemAudioPublication,
  generation = 1,
  ownerParticipantId = REMOTE_ID,
  liveExpiresAt: number | null = 'sessionId' in publication ? LIVE_EXPIRES_AT : null,
): ProRoomSystemAudioState {
  return {
    generation,
    status: 'live',
    ownerParticipantId,
    claimExpiresAt: null,
    liveExpiresAt,
    publication,
  };
}

function idle(generation: number): ProRoomSystemAudioState {
  return {
    generation,
    status: 'idle',
    ownerParticipantId: null,
    claimExpiresAt: null,
    liveExpiresAt: null,
    publication: null,
  };
}

/** The local participant publishes (its own SFU publication). */
function localLive(generation: number): ProRoomSystemAudioState {
  return live(
    {
      publicationId: 'publication_00002',
      sessionId: 'realtime_session_02',
      track: { trackName: 'audio-stereo', mid: '0' },
    },
    generation,
    LOCAL_ID,
  );
}

/** The local participant holds the lease before it commits a publication. */
function localPreparing(generation: number): ProRoomSystemAudioState {
  return {
    generation,
    status: 'preparing',
    ownerParticipantId: LOCAL_ID,
    claimExpiresAt: LIVE_EXPIRES_AT,
    liveExpiresAt: null,
    publication: null,
  };
}

/** The playback claim local capture makes when its share starts. */
function claimSharing(): void {
  claimPlaybackOwner('system-audio', { currentTrackMeta: createSystemAudioTrackMeta('sharing') });
}

function proContext() {
  return {
    kind: 'pro' as const,
    roomId: ROOM_CODE,
    epoch: 1,
    role: 'member' as const,
    coordinatorId: null,
    snapshotRevision: 1,
    capabilities: [],
  };
}

/** The coordinator's authenticated GET returns `state`. */
async function applyState(state: ProRoomSystemAudioState): Promise<void> {
  api.getSystemAudioState.mockResolvedValue(state);
  await refreshProSystemAudioState();
  await vi.advanceTimersByTimeAsync(0);
}

function slot() {
  const meta = getState('player.currentTrackMeta');
  return {
    receiving: getState('systemAudio.isReceiving'),
    mode: getState('playback.mode'),
    activity: getState('playback.activity'),
    title: meta?.title,
    placeholder: meta?.systemAudioMode === 'receiving',
    sources: webAudio.connectedTrackIds(),
    primers: primerElements().length,
  };
}

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeAll(() => {
  registerSystemAudioGuestListeners();
  registerSystemAudioSfuListeners();
  configureProSystemAudioService(api as unknown as ProRoomApiClient, restorePlayback);
  registerProSystemAudioServiceListeners();
});

beforeEach(() => {
  vi.useFakeTimers();
  installNativeGlobals();
  resetNativeFakes();
  resetState();
  restorePlayback.mockClear();
  // The listener was playing a local file before the share started.
  claimPlaybackOwner('file', { currentTrackMeta: createFileTrackMeta('previous-track.mp3') });
  previousTitle = getState('player.currentTrackMeta')?.title;
  // The PRO bridge runs the media engine as a local 'host' with no host socket.
  setState('network.appRole', 'host');
  setState('room.context', proContext());
  resetProSystemAudioService();
  bindProSystemAudioSession(snapshot());
  seen = observeReceiveBoundary();
});

afterEach(() => {
  resetProSystemAudioService();
  bus.emit('system-audio:force-stop');
  seen.dispose();
  clearAllManagedTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('PRO SFU reception', () => {
  it('S5: the placeholder has no slot deadline; a 2.5 s disconnect drops receiving but keeps the source', async () => {
    // A first attempt slower than the guest's 30 s watchdog still attaches (G1).
    proSfu.latencyMs = 40_000;
    await applyState(live(sfuPublication()));
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: [],
    });
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);

    await advance(40_000);
    expect(seen.toasts).toEqual([]);
    expect(seen.counts.receiveTimeouts).toBe(0);
    expect(slot()).toMatchObject({
      receiving: true,
      activity: 'playing',
      sources: ['pro-sfu-audio-1'],
      primers: 1,
    });

    proSfu.emitState('disconnected');
    await advance(2_499);
    expect(slot().receiving).toBe(true);
    await advance(1);
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: ['pro-sfu-audio-1'],
    });

    proSfu.emitState('subscribed');
    expect(slot()).toMatchObject({ receiving: true, activity: 'playing' });
    expect(webAudio.maxConnected).toBe(1);
    expect(seen.toasts).toEqual([]);
  });

  it('S5: a runtime failure while receiving drops receiving and the source at once, keeps the placeholder and re-attaches after backoff', async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({ receiving: true, activity: 'playing', primers: 1 });
    const activitiesBefore = seen.activities.length;

    // The retry interrupts the slot (C4-5 makes this slot.interrupt('pro-sfu',
    // 'retry')): no playing state is left on a dead source during the backoff.
    proSfu.failLive();
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: [],
      primers: 0,
    });
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    await advance(2_499);
    expect(proSfu.descriptors).toHaveLength(1);
    expect(slot()).toMatchObject({ receiving: false, activity: 'pending', placeholder: true });

    await advance(1);
    expect(proSfu.descriptors).toHaveLength(2);
    // Fixed in 9.0.3 (G6): the retry re-subscribes the same publication inside
    // the placeholder it holds. No second media stop or host-started, and no
    // idle write between the failure and the re-attach (before G6 the retry
    // began reception again: 'pending', 'idle', 'pending').
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(seen.counts.hostStarted).toBe(1);
    expect(seen.activities.slice(activitiesBefore)).toEqual(['pending']);

    await advance(PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({
      receiving: true,
      activity: 'playing',
      placeholder: true,
      sources: ['pro-sfu-audio-2'],
      primers: 1,
    });
    expect(webAudio.maxConnected).toBe(1);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(seen.counts.receiveTimeouts).toBe(0);

    await applyState(idle(2));
    expect(slot()).toMatchObject({ receiving: false, activity: 'idle', title: previousTitle });
  });

  it('S5: after a disconnect the source stays until the subscription fails, then detaches', async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    proSfu.emitState('disconnected');
    await advance(2_500);
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      sources: ['pro-sfu-audio-1'],
      primers: 1,
    });
    expect(seen.toasts).toEqual([]);

    proSfu.failLive();
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: [],
      primers: 0,
    });
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);

    await advance(2_500 + PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-2'] });
    expect(webAudio.maxConnected).toBe(1);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
  });

  it('G6, fixed in 9.0.3: failed attempts keep the placeholder with one notice and one reception start', async () => {
    proSfu.defaultOutcome = 'fail';
    await applyState(live(sfuPublication()));
    await advance(180_000);

    const attempts = proSfu.descriptors.length;
    expect(attempts).toBeGreaterThanOrEqual(8);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(seen.counts.receiveTimeouts).toBe(0);
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: [],
    });
    // Fixed in 9.0.3 (G6): every retry keeps the coordinator's publication
    // key, so the reception start ran once for the whole failure run: one
    // media stop, one host-started and no idle write (before G6 each attempt
    // tore the placeholder down and began it again).
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(seen.counts.hostStarted).toBe(1);
    expect(seen.activities).toEqual(['pending']);

    // The one restore point taken at the start survives every attempt.
    await applyState(idle(2));
    expect(slot()).toMatchObject({ mode: null, activity: 'idle', title: previousTitle });
  });

  it('G6 and 5B-G2: a force-stop during a retry backoff stays ended, and the pending retry never subscribes', async () => {
    proSfu.outcomes.push('fail');
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(slot()).toMatchObject({ receiving: false, activity: 'pending', placeholder: true });

    bus.emit('system-audio:force-stop');
    expect(slot()).toMatchObject({
      receiving: false,
      mode: null,
      activity: 'idle',
      title: previousTitle,
      placeholder: false,
    });

    await advance(2_500 + PRO_TRACK_AT_MS);
    // Fixed in 5B-G2 (gap 4, P5-D5 A): the force-stop ends the coordinator's
    // route as well, its pending retry included, and marks the publication
    // ended. Before, the retry still subscribed (since 9.0.3, G6, inside its
    // kept publication key, so it began no reception) and its track waited at
    // the trusted boundary with the subscription held open until the
    // publication changed or the room reset.
    expect(proSfu.descriptors).toHaveLength(1);
    expect(proSfu.isSubscribed).toBe(false);
    await advance(60_000);
    expect(proSfu.descriptors).toHaveLength(1);
    expect(webAudio.sources).toHaveLength(0);
    expect(slot()).toMatchObject({
      receiving: false,
      mode: null,
      activity: 'idle',
      title: previousTitle,
      sources: [],
      primers: 0,
    });
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(seen.counts.hostStarted).toBe(1);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    resetProSystemAudioService();
    expect(proSfu.isSubscribed).toBe(false);
  });

  it("5B-G2: a force-stop while a retry's subscribe is in flight ends that attempt quietly, with no warn, no second notice and no further attempt", async () => {
    proSfu.outcomes.push('fail');
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    // The retry subscribes 2.5 s after the failure and is still in flight.
    await advance(2_500 + PRO_TRACK_AT_MS / 2);
    expect(proSfu.descriptors).toHaveLength(2);
    expect(proSfu.isSubscribed).toBe(false);
    // The receive observer spies the log already; this returns that spy.
    const warn = vi.spyOn(log, 'warn');
    const warnsBefore = warn.mock.calls.length;

    bus.emit('system-audio:force-stop');
    await advance(60_000);
    // The force-stop stopped the retry's attempt, which rejects into the
    // retry's catch. The publication is ended, so that rejection is no
    // failure: no warn line. Before 5B-G2 the attempt completed and held its
    // subscription open with the track waiting at the trusted boundary.
    expect(warn.mock.calls.slice(warnsBefore)).toEqual([]);
    expect(proSfu.isSubscribed).toBe(false);
    expect(proSfu.descriptors).toHaveLength(2);
    expect(webAudio.sources).toHaveLength(0);
    expect(slot()).toMatchObject({
      receiving: false,
      mode: null,
      activity: 'idle',
      title: previousTitle,
      sources: [],
      primers: 0,
    });
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
  });

  it('a suspended context fails a PRO SFU attach into a backed-off retry that keeps the placeholder', async () => {
    webAudio.suspend();
    await applyState(live(sfuPublication()));
    // The track and 'subscribed' arrived at 1 s; the attach waits in
    // initAudio, so nothing claims receiving before it fails.
    await advance(PRO_TRACK_AT_MS + 499);
    expect(seen.toasts).toEqual([]);
    expect(slot()).toMatchObject({ receiving: false, activity: 'pending', sources: [] });
    await advance(1);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: [],
    });

    webAudio.finishResume();
    await advance(2_500 + PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-2'] });
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(seen.counts.receiveTimeouts).toBe(0);
    // Fixed in 9.0.3 (G6): the attach-failure retry re-subscribes inside the
    // placeholder too.
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(seen.counts.hostStarted).toBe(1);
  });

  it("a 'subscribed' state that arrives while the attach waits in initAudio claims nothing before a source exists", async () => {
    webAudio.suspend();
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    // The subscriber emits its track and then 'subscribed' in the same turn,
    // while the attach is still waiting for the context. The resume re-claims
    // only when a source exists (C4-5 turns it into slot.resume('pro-sfu')).
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: [],
    });
    await advance(400);
    expect(slot()).toMatchObject({ receiving: false, activity: 'pending', sources: [] });

    webAudio.finishResume();
    await advance(0);
    expect(slot()).toMatchObject({
      receiving: true,
      activity: 'playing',
      placeholder: true,
      sources: ['pro-sfu-audio-1'],
      primers: 1,
    });
    expect(seen.toasts).toEqual([]);
  });

  it('visibility: a hidden page keeps the retry running and attaches in the background', async () => {
    // The receive slot has no visibility hold: a background listener must
    // keep playing (unlike the post-share restore, which waits to be shown).
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    proSfu.outcomes.push('fail');
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS + 2_500 + PRO_TRACK_AT_MS);
    expect(proSfu.descriptors).toHaveLength(2);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-2'] });
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
  });

  it('trusted boundary, 5B-G2: a track whose placeholder a successor replaced waits at the boundary, never attaches, and its refusal closes the subscription for that publication', async () => {
    await applyState(live(sfuPublication()));
    await advance(500);
    claimPlaybackOwner('file', { currentTrackMeta: createFileTrackMeta('successor.mp3') });

    // The track arrived at PRO_TRACK_AT_MS and waits at the trusted boundary.
    await advance(PRO_TRACK_AT_MS);
    const successor = {
      receiving: false,
      mode: 'file',
      activity: 'playing',
      title: 'successor',
      placeholder: false,
      sources: [],
      primers: 0,
    };
    expect(slot()).toEqual(successor);
    expect(proSfu.isSubscribed).toBe(true);

    // The boundary refuses 30 s after the track (no start commits for it).
    await advance(30_000 - 500 - 1);
    expect(proSfu.isSubscribed).toBe(true);
    await advance(1);
    // Fixed in 5B-G2 (gap 5, P5-D5 A): the refused track of the live
    // publication closes its subscription and marks the publication ended,
    // with no retry and no notice. Before, the refusal was silent and the
    // subscription stayed open with nothing attached until the publication
    // changed.
    expect(proSfu.isSubscribed).toBe(false);
    expect(slot()).toEqual(successor);

    // A heartbeat of the unchanged publication subscribes nothing again.
    bindProSystemAudioSession(snapshot());
    acceptProSystemAudioHeartbeatState(live(sfuPublication()), snapshot());
    await advance(60_000);
    expect(proSfu.descriptors).toHaveLength(1);
    expect(proSfu.isSubscribed).toBe(false);
    expect(webAudio.sources).toHaveLength(0);
    expect(slot()).toEqual(successor);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(seen.toasts).toEqual([]);
    expect(seen.counts.receiveTimeouts).toBe(0);

    // The share end leaves the successor alone.
    await applyState(idle(2));
    expect(proSfu.isSubscribed).toBe(false);
    expect(slot()).toMatchObject({ mode: 'file', activity: 'playing', title: 'successor' });
  });

  it('a heartbeat reconcile while receiving leaves the source, primer and subscription untouched', async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    const [source] = webAudio.connected();
    const [primer] = primerElements();

    bindProSystemAudioSession(snapshot());
    acceptProSystemAudioHeartbeatState(live(sfuPublication()), snapshot());
    await advance(15_000);
    expect(webAudio.connected()).toEqual([source]);
    expect(primerElements()).toEqual([primer]);
    expect(proSfu.descriptors).toHaveLength(1);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(slot()).toMatchObject({ receiving: true, activity: 'playing' });
  });

  it('S8: a track whose attach outlives a new room binding never connects', async () => {
    webAudio.suspend();
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS + 100);

    bindProSystemAudioSession(snapshot('presence_0000000002'));
    webAudio.finishResume();
    await advance(1_000);
    expect(webAudio.sources).toHaveLength(0);
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'idle',
      placeholder: false,
      title: previousTitle,
    });
    expect(seen.toasts).toEqual([]);
  });
});

describe('PRO LAN-direct reception', () => {
  it('S6: reception is pending until the track; a receiver fallback drops receiving and the source with one notice', async () => {
    await applyState(live(directPublication()));
    expect(proDirect.activations).toBe(1);
    expect(slot()).toMatchObject({ receiving: false, activity: 'pending', placeholder: true });

    proDirect.deliverTrack(makeAudioTrack('direct-audio-1'));
    await advance(0);
    expect(slot()).toMatchObject({
      receiving: true,
      activity: 'playing',
      sources: ['direct-audio-1'],
      primers: 1,
    });

    proDirect.receiverFallback();
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: [],
      primers: 0,
    });
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    // The attach cleared the direct deadline and the fallback arms none: the
    // placeholder waits for the publisher's SFU promotion (a new publication).
    await advance(60_000);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(slot()).toMatchObject({ receiving: false, activity: 'pending', placeholder: true });
    expect(seen.counts.receiveTimeouts).toBe(0);
  });

  it("5B-G6: a publisher's 'stopped' close ends the reception with the previous title and no notice; after a successor replaced the pending placeholder it leaves the successor alone", async () => {
    await applyState(live(directPublication()));
    proDirect.deliverTrack(makeAudioTrack('direct-audio-1'));
    await advance(0);
    expect(slot()).toMatchObject({ receiving: true, sources: ['direct-audio-1'] });

    proDirect.publisherStopped();
    expect(slot()).toEqual({
      receiving: false,
      mode: null,
      activity: 'idle',
      title: previousTitle,
      placeholder: false,
      sources: [],
      primers: 0,
    });
    await advance(60_000);
    expect(seen.toasts).toEqual([]);
    await applyState(idle(2));
    expect(slot().title).toBe(previousTitle);
    expect(restorePlayback).toHaveBeenCalledTimes(1);

    // A new share whose pending placeholder a successor replaced: the slot
    // refuses the track the publisher then delivers (5B-G1) and the route
    // stays open, and the 'stopped' close's slot end leaves the successor's
    // title and lifecycle alone.
    await applyState(live(directPublication(), 3));
    claimPlaybackOwner('file', { currentTrackMeta: createFileTrackMeta('successor.mp3') });
    proDirect.deliverTrack(makeAudioTrack('direct-audio-2'));
    await advance(0);
    proDirect.publisherStopped();
    expect(slot()).toEqual({
      receiving: false,
      mode: 'file',
      activity: 'playing',
      title: 'successor',
      placeholder: false,
      sources: [],
      primers: 0,
    });
    expect(seen.toasts).toEqual([]);
  });

  it('G5, fixed in 9.0.2: with no track for 30 s the direct deadline says connection_unstable once, keeps the placeholder, and a late track attaches', async () => {
    await applyState(live(directPublication()));
    await advance(29_999);
    expect(seen.toasts).toEqual([]);
    await advance(1);
    // Fixed in 9.0.2 (G5): reception began without the guest watchdog, so no
    // receive_failed and no idle. The coordinator's direct receive deadline
    // reports once per generation and keeps the placeholder (before G5 the
    // watchdog ended reception and a late track attached nowhere).
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(seen.counts.receiveTimeouts).toBe(0);
    expect(slot()).toMatchObject({
      receiving: false,
      mode: 'system-audio',
      activity: 'pending',
      placeholder: true,
      sources: [],
    });

    // A presence heartbeat re-reconciles the unchanged publication: no second
    // reception start and no second notice.
    bindProSystemAudioSession(snapshot());
    await advance(60_000);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(slot()).toMatchObject({ activity: 'pending', placeholder: true });

    proDirect.deliverTrack(makeAudioTrack('direct-late'));
    await advance(0);
    expect(slot()).toMatchObject({
      receiving: true,
      mode: 'system-audio',
      activity: 'playing',
      placeholder: true,
      sources: ['direct-late'],
      primers: 1,
    });
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(seen.counts.hostStarted).toBe(1);
    await applyState(idle(2));
    expect(slot()).toMatchObject({ mode: null, activity: 'idle', title: previousTitle });
  });

  it('S8b, fixed in 9.0.2 (G5): the direct deadline that fires while a track waits in initAudio keeps the placeholder the track then attaches to', async () => {
    await applyState(live(directPublication()));
    await advance(29_800);
    webAudio.suspend();
    proDirect.deliverTrack(makeAudioTrack('direct-audio-1'));
    await advance(200);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(slot()).toMatchObject({ receiving: false, activity: 'pending', placeholder: true });

    await advance(100);
    webAudio.finishResume();
    await advance(0);
    // Before G5 the guest watchdog ended reception here and this attach then
    // played after receive_failed under the restored title (the S8b gap). The
    // direct deadline only reports, so the attach lands inside its placeholder.
    expect(slot()).toMatchObject({
      receiving: true,
      mode: 'system-audio',
      activity: 'playing',
      placeholder: true,
      title: 'Receiving System Audio',
      sources: ['direct-audio-1'],
    });
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(seen.counts.receiveTimeouts).toBe(0);
  });

  it('S8b, fixed in 5B-G1: a force-stop while a direct track waits in initAudio leaves it unconnected under the restored title', async () => {
    await applyState(live(directPublication()));
    webAudio.suspend();
    proDirect.deliverTrack(makeAudioTrack('direct-audio-1'));
    await advance(100);
    bus.emit('system-audio:force-stop');
    const ended = {
      receiving: false,
      mode: null,
      activity: 'idle',
      placeholder: false,
      title: previousTitle,
      sources: [],
      primers: 0,
    };
    expect(slot()).toEqual(ended);

    webAudio.finishResume();
    await advance(0);
    // Fixed in 5B-G1 (gap 3, P5-D5 A): the force-stop restored the previous
    // title, so the slot's placeholder is gone and its attach fence refuses
    // the track. Before, the coordinator attach re-checked only the route,
    // the publication and the owner, which a force-stop changes none of, and
    // the audio played under the restored title. The LAN route stays open
    // (the coordinator returns quietly on a refused attach).
    expect(slot()).toEqual(ended);
    expect(seen.counts.visualizerStarts).toBe(0);
    await advance(60_000);
    expect(slot()).toEqual(ended);
    expect(seen.toasts).toEqual([]);
  });

  it('trusted boundary: a direct track that arrives after a force-stop waits at the boundary and never attaches; the direct deadline stays silent', async () => {
    await applyState(live(directPublication()));
    await advance(1_000);
    bus.emit('system-audio:force-stop');
    expect(slot()).toMatchObject({ mode: null, activity: 'idle', placeholder: false });

    proDirect.deliverTrack(makeAudioTrack('direct-late'));
    await advance(60_000);
    // The force-stop ends reception for good (G5's comment in the service):
    // the track waits for a reception start that never comes and is dropped,
    // and the direct deadline stays silent after the force-stop. Two guards
    // hold it off (the force-stop's clear and the deadline's placeholder
    // check); this row pins the outcome, not which one of them does it.
    expect(webAudio.sources).toHaveLength(0);
    expect(slot()).toMatchObject({
      receiving: false,
      mode: null,
      activity: 'idle',
      title: previousTitle,
      sources: [],
      primers: 0,
    });
    expect(seen.toasts).toEqual([]);
    expect(seen.counts.receiveTimeouts).toBe(0);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
  });

  it('a suspended context fails a direct attach into a receiver fallback; since 9.0.2 (G5) the placeholder then waits for the promotion', async () => {
    webAudio.suspend();
    await applyState(live(directPublication()));
    proDirect.deliverTrack(makeAudioTrack('direct-audio-1'));
    await advance(500);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: [],
    });

    // Fixed in 9.0.2 (G5): no guest watchdog ends the placeholder at 30 s, and
    // the fallback cleared the direct deadline (its notice was already shown).
    await advance(60_000);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(seen.counts.receiveTimeouts).toBe(0);
    expect(slot()).toMatchObject({ receiving: false, activity: 'pending', placeholder: true });

    // The publisher's promotion to the SFU is a new publication.
    webAudio.finishResume();
    await applyState(live(sfuPublication(), 1, REMOTE_ID, Date.now() + LIVE_TTL_MS));
    await advance(PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-1'] });
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
  });

  it('S7: a direct-to-SFU promotion moves the source without overlap and keeps the restore point', async () => {
    await applyState(live(directPublication()));
    proDirect.deliverTrack(makeAudioTrack('direct-audio-1'));
    await advance(0);
    await advance(20_000);
    const activitiesBefore = seen.activities.length;

    // The server installs the SFU live budget at the promotion
    // (pro-room-worker.ts); the direct publication had none.
    const promotedAt = Date.now();
    await applyState(live(sfuPublication(), 1, REMOTE_ID, promotedAt + LIVE_TTL_MS));
    // A promotion is a new publication key: the direct source leaves, the
    // placeholder is re-entered through idle in the same turn, and the
    // reception start runs again before the SFU subscription attaches.
    expect(slot()).toMatchObject({ receiving: false, placeholder: true, sources: [] });
    expect(seen.activities.slice(activitiesBefore)).toEqual(['pending', 'idle', 'pending']);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(2);
    // The descriptor carries the budget installed at the promotion, 20 s
    // after the direct commit.
    expect(proSfu.descriptors.map((descriptor) => descriptor.expiresAt)).toEqual([
      promotedAt + LIVE_TTL_MS,
    ]);

    await advance(PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-1'] });
    expect(webAudio.maxConnected).toBe(1);
    await applyState(idle(2));
    expect(slot().title).toBe(previousTitle);
  });
});

describe('successor during initAudio (attach fence, PRO routes; fixed in 5B-G1)', () => {
  it.each([
    {
      route: 'SFU',
      deliver: async () => {
        await applyState(live(sfuPublication()));
        webAudio.suspend();
        await advance(PRO_TRACK_AT_MS + 100);
      },
      // Since 5B-G2 the refused SFU track closes its subscription and marks
      // the publication ended (in 5B-G1 it stayed open with nothing
      // attached), so the one subscription is never made again.
      subscriptions: 1,
    },
    {
      route: 'LAN-direct',
      deliver: async () => {
        await applyState(live(directPublication()));
        webAudio.suspend();
        proDirect.deliverTrack(makeAudioTrack('direct-audio-1'));
        await advance(100);
      },
      // The LAN-direct route stays open (RO-04); no SFU subscription exists.
      subscriptions: 0,
    },
  ])(
    'S9 ($route), fixed in 5B-G1: a successor that claims playback while the attach waits in initAudio keeps playing',
    async ({ deliver, subscriptions }) => {
      await deliver();
      expect(slot()).toMatchObject({ receiving: false, activity: 'pending', sources: [] });
      claimPlaybackOwner('file', { currentTrackMeta: createFileTrackMeta('successor.mp3') });

      webAudio.finishResume();
      await advance(0);
      // Fixed in 5B-G1 (gap 2, P5-D5 A, same as the Standard P2P and SFU
      // rows): the slot attaches only while its placeholder is current, so
      // the successor keeps playing and nothing of the share stays on the
      // graph. Before, the attach took playback back under the successor's
      // title.
      const successor = {
        receiving: false,
        mode: 'file',
        activity: 'playing',
        title: 'successor',
        placeholder: false,
        sources: [],
        primers: 0,
      };
      expect(slot()).toEqual(successor);
      expect(seen.counts.visualizerStarts).toBe(0);
      expect(proSfu.isSubscribed).toBe(false);
      bindProSystemAudioSession(snapshot());
      await advance(60_000);
      expect(slot()).toEqual(successor);
      expect(proSfu.isSubscribed).toBe(false);
      expect(proSfu.descriptors).toHaveLength(subscriptions);
      // No notice: a refused attach is no transport failure (a throw would
      // fail the LAN route into a receiver fallback with connection_unstable).
      expect(seen.toasts).toEqual([]);
    },
  );
});

describe('room switch, share end, leave and force-stop', () => {
  it('S7: a Standard-to-PRO switch retires the Standard SFU subscription before the PRO track connects', async () => {
    resetProSystemAudioService();
    setState('room.context', { ...proContext(), kind: 'standard', roomId: null, role: 'idle' });
    const hostConn = { open: true, peer: 'host-peer-0001', send: vi.fn() } as unknown;
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn as DataConnection);
    setState('network.connectionType', 'remote');
    markQueueAuthorityReady(hostConn as DataConnection);
    await handleData(
      { type: MSG.SYSTEM_AUDIO_START, surface: 'display' },
      hostConn as DataConnection,
    );
    await handleData(
      {
        type: MSG.SYSTEM_AUDIO_SFU_READY,
        version: 2,
        audience: 'remote',
        sessionId: 'rt_host_session_1',
        track: { trackName: 'stereo-standard', mid: '0' },
      },
      hostConn as DataConnection,
    );
    await advance(1_000);
    expect(slot().sources).toEqual(['sfu-remote-audio-1']);
    expect(getGuestSystemAudioShareRoute()).toBe('sfu-remote');
    const activitiesBeforeSwitch = [...seen.activities];

    // The PRO bridge takes over the media engine, then the room context flips.
    batchSetState({ 'network.appRole': 'host', 'network.hostConn': null });
    setState('room.context', proContext());
    // The Standard route is retired without ending reception: receiving stays
    // true with no source until the PRO reconcile re-enters the placeholder.
    expect(FakeRTCPeerConnection.instances[0].closed).toBe(true);
    expect(realtime.count('tracks-close')).toBe(1);
    expect(slot()).toMatchObject({ receiving: true, placeholder: true, sources: [] });
    // The retire also thaws the frozen Standard share route, and it is no end:
    // no playback activity change (no idle flash), no notice, no force-stop.
    // Since C4-7 the retire runs behind the receive slot's adopt, unchanged.
    expect(getGuestSystemAudioShareRoute()).toBe('unselected');
    expect(getSystemAudioSfuDebugSnapshot().guest).toMatchObject({
      pcState: null,
      sessionId: null,
      subscriptionKey: null,
    });
    expect(seen.activities).toEqual(activitiesBeforeSwitch);
    expect(seen.toasts).toEqual([]);
    expect(seen.counts.forceStops).toBe(0);

    bindProSystemAudioSession(snapshot());
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-1'] });
    expect(webAudio.maxConnected).toBe(1);
    // The idle step is the PRO reconcile's own (its coordinator cleanup ends
    // the Standard reception before its start), not the retire's.
    expect(seen.activities).toEqual([
      ...activitiesBeforeSwitch,
      'pending',
      'idle',
      'pending',
      'playing',
    ]);
    await applyState(idle(2));
    expect(slot().title).toBe(previousTitle);
  });

  it("S7: a Standard-to-PRO switch while the Standard SFU subscription still connects retires it and leaves the Standard start's slot deadline to the PRO start", async () => {
    resetProSystemAudioService();
    setState('room.context', { ...proContext(), kind: 'standard', roomId: null, role: 'idle' });
    const hostConn = { open: true, peer: 'host-peer-0001', send: vi.fn() } as unknown;
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn as DataConnection);
    setState('network.connectionType', 'remote');
    markQueueAuthorityReady(hostConn as DataConnection);
    await handleData(
      { type: MSG.SYSTEM_AUDIO_START, surface: 'display' },
      hostConn as DataConnection,
    );
    // The Standard subscription's track request never answers.
    realtime.injectFault('tracks-new', 'hang');
    await handleData(
      {
        type: MSG.SYSTEM_AUDIO_SFU_READY,
        version: 2,
        audience: 'remote',
        sessionId: 'rt_host_session_1',
        track: { trackName: 'stereo-standard', mid: '0' },
      },
      hostConn as DataConnection,
    );
    await advance(1_000);
    expect(realtime.count('tracks-new')).toBe(1);
    expect(slot()).toMatchObject({ receiving: false, placeholder: true, sources: [] });
    const { watchdogArmedAt } = getSystemAudioGuestDebugSnapshot();
    expect(getSystemAudioGuestDebugSnapshot().watchdogActive).toBe(true);

    batchSetState({ 'network.appRole': 'host', 'network.hostConn': null });
    setState('room.context', proContext());
    // The retire aborts the connecting subscription and thaws the share route,
    // but leaves the reception, its placeholder and the Standard start's slot
    // deadline as they were: the slot's adopt (C4-7) neither ends nor re-arms
    // anything.
    expect(getGuestSystemAudioShareRoute()).toBe('unselected');
    expect(getSystemAudioSfuDebugSnapshot().guest).toMatchObject({
      pcState: null,
      sessionId: null,
      subscriptionKey: null,
    });
    expect(slot()).toMatchObject({ receiving: false, placeholder: true, sources: [] });
    expect(getSystemAudioGuestDebugSnapshot()).toMatchObject({
      watchdogActive: true,
      watchdogArmedAt,
    });

    // The PRO reconcile's coordinator cleanup ends the Standard reception and
    // its start (deadline 'route') clears that deadline; the aborted Standard
    // subscription never retries or attaches.
    bindProSystemAudioSession(snapshot());
    await applyState(live(sfuPublication()));
    expect(getSystemAudioGuestDebugSnapshot().watchdogActive).toBe(false);
    expect(seen.counts.hostStarted).toBe(2);
    await advance(PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-1'] });
    await advance(60_000);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-1'] });
    expect(realtime.count('tracks-new')).toBe(1);
    expect(webAudio.maxConnected).toBe(1);
    expect(seen.counts.receiveTimeouts).toBe(0);
    expect(seen.toasts).toEqual([]);
    await applyState(idle(2));
    expect(slot().title).toBe(previousTitle);
  });

  // 5B-OV1 guard (old-version survey, OV-A03 note). Since 7.0.0 a PRO room
  // has no browser data connection and network.hostConn stays null, so the
  // Standard SFU guest adapter refuses a READY there before it freezes a share
  // route or subscribes: the coordinator has no Standard subscription to
  // retire on its live reconciles. The connection below is listed as a live
  // peer of the 'host' media engine, so the frame passes the dispatcher and
  // reaches the adapter's handler.
  it('5B-OV1 guard: a Standard READY delivered in a PRO room starts no Standard subscription', async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-1'] });
    const activitiesBefore = [...seen.activities];

    const conn = { open: true, peer: 'peer-00003', send: vi.fn() } as unknown as DataConnection;
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
    const debug = vi.spyOn(log, 'debug');
    for (const audience of ['remote', 'all'] as const) {
      await handleData(
        {
          type: MSG.SYSTEM_AUDIO_SFU_READY,
          version: 2,
          audience,
          sessionId: 'rt_host_session_1',
          track: { trackName: 'stereo-standard', mid: '0' },
        },
        conn,
      );
    }
    expect(debug.mock.calls.some(([line]) => String(line).startsWith('[Protocol] Ignored'))).toBe(
      false,
    );

    // The heartbeat reconciles that follow leave the PRO reception as it was.
    bindProSystemAudioSession(snapshot());
    acceptProSystemAudioHeartbeatState(live(sfuPublication()), snapshot());
    await advance(60_000);

    expect(getGuestSystemAudioShareRoute()).toBe('unselected');
    expect(getSystemAudioSfuDebugSnapshot().guest).toMatchObject({
      pcState: null,
      sessionId: null,
      subscriptionKey: null,
    });
    expect(FakeRTCPeerConnection.instances).toHaveLength(0);
    expect(realtime.count('new-session')).toBe(0);
    expect(realtime.count('tracks-new')).toBe(0);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-1'] });
    expect(webAudio.maxConnected).toBe(1);
    expect(seen.activities).toEqual(activitiesBefore);
    expect(seen.toasts).toEqual([]);
    expect(seen.counts.receiveTimeouts).toBe(0);
    expect(seen.counts.forceStops).toBe(0);
  });

  it('the share ending restores the previous title and asks for the post-share restore once', async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);

    await applyState(idle(2));
    expect(slot()).toEqual({
      receiving: false,
      mode: null,
      activity: 'idle',
      title: previousTitle,
      placeholder: false,
      sources: [],
      primers: 0,
    });
    expect(restorePlayback).toHaveBeenCalledTimes(1);
    expect(seen.toasts).toEqual([]);
  });

  it('room leave ends PRO reception idle with no notice and no post-share restore', async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);

    resetProSystemAudioService();
    await advance(60_000);
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'idle',
      title: previousTitle,
      sources: [],
      primers: 0,
    });
    expect(restorePlayback).not.toHaveBeenCalled();
    expect(seen.toasts).toEqual([]);
  });

  it.each([
    {
      route: 'SFU',
      publication: sfuPublication,
      source: 'pro-sfu-audio-1',
      /** Delivers the track; returns whether the route's transport is still open. */
      deliver: async () => {
        await advance(PRO_TRACK_AT_MS);
        return () => proSfu.isSubscribed;
      },
      // The force-stop stops the SFU subscriber.
      openAfterStop: false,
      descriptors: 1,
    },
    {
      route: 'LAN-direct',
      publication: directPublication,
      source: 'direct-audio-1',
      deliver: async () => {
        const route = proDirect.deliverTrack(makeAudioTrack('direct-audio-1'));
        await advance(0);
        return route.isCurrent;
      },
      // The receiver route stays open by choice (RO-04): a silent close would
      // fail the share over to the SFU, a 'stopped' close would invite a
      // re-offer, and the open route carries no Cloudflare traffic.
      openAfterStop: true,
      descriptors: 0,
    },
  ])(
    '5B-G2 ($route): force-stop ends the PRO reception without a restore, and the coordinator source and primer with it (an SFU subscription closes, a LAN-direct route stays open)',
    async ({ publication, source, deliver, openAfterStop, descriptors }) => {
      await applyState(live(publication()));
      const transportOpen = await deliver();
      expect(slot()).toMatchObject({ receiving: true, sources: [source], primers: 1 });

      bus.emit('system-audio:force-stop');
      const ended = {
        receiving: false,
        mode: null,
        activity: 'idle',
        title: previousTitle,
        placeholder: false,
        sources: [],
        primers: 0,
      };
      // Fixed in 5B-G2 (gap 4, P5-D5 A): the force-stop ends the coordinator's
      // route too (its source and primer, and on the SFU its subscription) and
      // marks the publication ended. Before, it reached only the receive
      // placeholder: on both transports the source and primer stayed
      // connected, audible under an idle UI, and the SFU subscription stayed
      // open, until the room reset, and a heartbeat did not notice.
      expect(slot()).toEqual(ended);
      expect(transportOpen()).toBe(openAfterStop);
      expect(restorePlayback).not.toHaveBeenCalled();
      expect(seen.toasts).toEqual([]);
      const activitiesAfterStop = seen.activities.length;

      // A heartbeat reconcile of the unchanged publication subscribes,
      // attaches and begins nothing.
      bindProSystemAudioSession(snapshot());
      acceptProSystemAudioHeartbeatState(live(publication()), snapshot());
      await advance(15_000);
      expect(slot()).toEqual(ended);
      expect(proSfu.descriptors).toHaveLength(descriptors);
      expect(transportOpen()).toBe(openAfterStop);
      expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
      expect(seen.counts.hostStarted).toBe(1);
      expect(seen.activities.slice(activitiesAfterStop)).toEqual([]);
      expect(seen.toasts).toEqual([]);

      // The room reset changes nothing more on the slot, and closes what the
      // coordinator kept open.
      resetProSystemAudioService();
      expect(slot()).toEqual(ended);
      expect(transportOpen()).toBe(false);
      expect(restorePlayback).not.toHaveBeenCalled();
      expect(seen.toasts).toEqual([]);
    },
  );

  it('accepted with the open LAN-direct route (RO-04): a receiver fallback of that route after a force-stop shows connection_unstable once and changes nothing else', async () => {
    await applyState(live(directPublication()));
    proDirect.deliverTrack(makeAudioTrack('direct-audio-1'));
    await advance(0);
    bus.emit('system-audio:force-stop');
    await advance(60_000);
    const ended = {
      receiving: false,
      mode: null,
      activity: 'idle',
      title: previousTitle,
      placeholder: false,
      sources: [],
      primers: 0,
    };
    expect(slot()).toEqual(ended);
    const activitiesAfterStop = seen.activities.length;

    // The fallback handler does not read the ended mark, so the notice of a
    // live route failure still shows once, as before 5B-G2. The ended slot,
    // the post-share restore and the reception start are untouched.
    proDirect.receiverFallback();
    await advance(60_000);
    expect(slot()).toEqual(ended);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
    expect(seen.activities.slice(activitiesAfterStop)).toEqual([]);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(seen.counts.hostStarted).toBe(1);
    expect(proSfu.descriptors).toHaveLength(0);
    expect(restorePlayback).not.toHaveBeenCalled();
  });

  it('5B-G2 guard: after a force-stop ended a publication, the next publication begins and attaches again', async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    bus.emit('system-audio:force-stop');

    // The publisher shares again: a new generation is a new publication key,
    // which the ended publication never blocks.
    await applyState(
      live(
        {
          publicationId: 'publication_00003',
          sessionId: 'realtime_session_03',
          track: { trackName: 'audio-stereo', mid: '0' },
        },
        2,
      ),
    );
    expect(slot()).toMatchObject({ receiving: false, activity: 'pending', placeholder: true });
    await advance(PRO_TRACK_AT_MS);
    expect(proSfu.descriptors).toHaveLength(2);
    expect(proSfu.isSubscribed).toBe(true);
    expect(slot()).toMatchObject({
      receiving: true,
      mode: 'system-audio',
      activity: 'playing',
      placeholder: true,
      sources: ['pro-sfu-audio-2'],
      primers: 1,
    });
    expect(media.stopAllMedia).toHaveBeenCalledTimes(2);
    expect(seen.toasts).toEqual([]);

    await applyState(idle(3));
    expect(slot()).toMatchObject({ mode: null, activity: 'idle', title: previousTitle });
  });
});

describe('the same device as publisher (S11) and begin re-entrancy', () => {
  it('S11: a listener that becomes the publisher keeps its sharing claim through every coordinator slot end', async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    await applyState(idle(2));
    expect(slot()).toMatchObject({ mode: null, activity: 'idle', title: previousTitle });

    // The listener starts its own share once the room's share is idle.
    claimSharing();
    await applyState(localLive(3));
    // The coordinator cleans its graph for the local publication, and on this
    // device's own publication it ends the slot only while the slot still
    // holds a reception (since 5B-G4: service.ts cleanupCoordinatorGraph asks
    // hasTrustedSystemAudioReception; before, `!latestView.isLocalOwner`
    // alone skipped it). The share ended at idle(2), so the slot holds
    // nothing and no end runs. Since C4-7 the call is the slot's end
    // (endTrustedSystemAudioReception), and this row and the service suite's
    // local-owner row pin the gate.
    const sharing = {
      receiving: false,
      mode: 'system-audio',
      activity: 'playing',
      title: 'System Audio Sharing',
      placeholder: false,
      sources: [],
      primers: 0,
    };
    expect(slot()).toEqual(sharing);
    expect(getState('player.currentTrackMeta')?.systemAudioMode).toBe('sharing');
    await advance(60_000);
    expect(slot()).toEqual(sharing);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(seen.counts.hostStarted).toBe(1);

    // Reset while publishing: the service cleans the coordinator graph before
    // it forgets the local-owner view, so the claim survives here too (the
    // capture module's own lease-lost reaction is not modelled).
    resetProSystemAudioService();
    expect(slot()).toEqual(sharing);
    expect(restorePlayback).toHaveBeenCalledTimes(1);
    expect(seen.toasts).toEqual([]);
  });

  // Passes before and after 5B-G4: on its own publication the coordinator
  // cleanup asks the slot before it ends it, so a sharer's heartbeats end
  // nothing (no generation bump, no route ports, and the /debug sa
  // 'cleanup:' age keeps counting from the last real end).
  it("5B-G4 guard: a sharer's heartbeat reconciles end nothing in the slot (the /debug cleanup time stays)", async () => {
    claimSharing();
    await applyState(localLive(1));
    const cleanupAt = getSystemAudioGuestDebugSnapshot().lastCleanupAt;

    for (let beat = 0; beat < 3; beat += 1) {
      await advance(15_000);
      bindProSystemAudioSession(snapshot());
      acceptProSystemAudioHeartbeatState(localLive(1), snapshot());
    }
    await advance(0);

    expect(getSystemAudioGuestDebugSnapshot().lastCleanupAt).toBe(cleanupAt);
    expect(slot()).toEqual({
      receiving: false,
      mode: 'system-audio',
      activity: 'playing',
      title: 'System Audio Sharing',
      placeholder: false,
      sources: [],
      primers: 0,
    });
    expect(media.stopAllMedia).not.toHaveBeenCalled();
    expect(seen.toasts).toEqual([]);
  });

  // Fixed in 5B-G4 with gap 6, pinned after its review. A sharer's SFU
  // publisher recovery (service.ts recoverLocalPublisher, after the sharer's
  // connection_unstable notice) releases the lease and acquires it again while
  // local capture keeps sharing: the release's idle view is not the local
  // owner's, so the coordinator cleanup runs the slot's end over the capture's
  // claim. The capture module is not told (an expected lease transition) and
  // claims nothing again after the re-commit. Before 5B-G4 that end released
  // the claim and set playback idle with no title for the rest of the share;
  // since then the end leaves the sharer's claim alone. This harness models
  // only the authoritative states the recovery passes through (idle, the
  // re-acquired preparing lease, the re-committed publication); the service
  // suite's "publisher recovery reaches the slot end through the release's
  // idle view ..." pins that the real recovery runs that end.
  it("5B-G4: a sharer whose view passes through idle while its capture still runs (publisher recovery's release and re-acquire) keeps its sharing claim", async () => {
    claimSharing();
    await applyState(localLive(1));
    const sharing = {
      receiving: false,
      mode: 'system-audio',
      activity: 'playing',
      title: 'System Audio Sharing',
      placeholder: false,
      sources: [],
      primers: 0,
    };
    expect(slot()).toEqual(sharing);

    // The release (idle), the re-acquire (preparing) and the re-commit (live).
    await applyState(idle(2));
    expect(slot()).toEqual(sharing);
    expect(getState('player.currentTrackMeta')?.systemAudioMode).toBe('sharing');
    await applyState(localPreparing(3));
    expect(slot()).toEqual(sharing);
    await applyState(localLive(3));
    expect(slot()).toEqual(sharing);
    await advance(60_000);
    expect(slot()).toEqual(sharing);

    expect(seen.activities).toEqual([]);
    expect(media.stopAllMedia).not.toHaveBeenCalled();
    expect(seen.counts.hostStarted).toBe(0);
    expect(restorePlayback).not.toHaveBeenCalled();
    expect(seen.toasts).toEqual([]);
  });

  it('S11, fixed in 5B-G4: a sharing claim made while still receiving ends the reception under the claim; receiving drops and no restore point is left to replay', async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);

    // A race the UI does not offer directly (it asks for an idle share first):
    // the local sharing claim lands while the remote share is still received.
    claimSharing();
    await applyState(localLive(2));
    // Fixed in 5B-G4 (gap 6, P5-D5 A): on this device's own publication the
    // coordinator cleanup ends the slot while the slot still holds a
    // reception, and the slot's end leaves the sharer's claim (a
    // 'system-audio' owner with sharing meta) alone. Before, the local-owner
    // guard skipped the whole receive end: the source and primer left, but
    // systemAudio.isReceiving stayed true with no source and the receive
    // restore point stayed held.
    const sharing = {
      receiving: false,
      mode: 'system-audio',
      activity: 'playing',
      title: 'System Audio Sharing',
      placeholder: false,
      sources: [],
      primers: 0,
    };
    expect(slot()).toEqual(sharing);
    expect(getState('player.currentTrackMeta')?.systemAudioMode).toBe('sharing');

    resetProSystemAudioService();
    expect(slot()).toEqual(sharing);
    expect(getState('player.currentTrackMeta')?.systemAudioMode).toBe('sharing');
    expect(seen.toasts).toEqual([]);

    // The end consumed the restore point: a later receive end (a force-stop,
    // the capture's own teardown event, whose reaction is not modelled here)
    // has none to replay and leaves the sharing claim to the capture module.
    // Before, it restored the title from before the received share over the
    // sharing meta.
    bus.emit('system-audio:force-stop');
    expect(slot()).toEqual(sharing);
    expect(getState('player.currentTrackMeta')?.systemAudioMode).toBe('sharing');
    expect(seen.toasts).toEqual([]);
  });

  it('begin re-entrancy: a remote share that arrives while local capture runs begins through a nested force-stop', async () => {
    claimSharing();
    media.captureActive = true;
    await applyState(localLive(1));
    expect(slot()).toMatchObject({ mode: 'system-audio', title: 'System Audio Sharing' });

    // The lease moved to a remote publication before the local capture
    // stopped. The coordinator end runs (the view is no longer the local
    // owner) and, since 5B-G4, leaves the sharing claim alone; then the
    // reception start's stopAllMedia emits force-stop, whose receive cleanup
    // runs inside the begin, before the placeholder claim. Before 5B-G4 the
    // coordinator end released the sharing claim first, an idle flash
    // (activities 'idle', 'pending').
    await applyState(live(sfuPublication(), 2));
    expect(seen.counts.forceStops).toBe(1);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(seen.activities).toEqual(['pending']);
    expect(slot()).toMatchObject({
      receiving: false,
      mode: 'system-audio',
      activity: 'pending',
      placeholder: true,
    });
    expect(seen.counts.hostStarted).toBe(1);

    // The nested cleanup does not break the begin: the track still attaches.
    // Since 5B-G2 the coordinator's force-stop reaction skips a force-stop
    // nested in its own start, so the new subscription stays open.
    await advance(PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({ receiving: true, sources: ['pro-sfu-audio-1'] });
    expect(proSfu.isSubscribed).toBe(true);
    expect(proSfu.descriptors).toHaveLength(1);

    // The restore point is empty. Since 5B-G4 the start takes no restore
    // point over the sharer's title (before, the coordinator end restored the
    // slot's empty restore meta over the sharing meta, and the begin captured
    // that). Since 5B-G5 the nested force-stop's end keeps the start's claim,
    // generation and restore point (before, it emptied the restore point);
    // here that restore point is the empty one 5B-G4 takes, so the result is
    // the same. The share end therefore leaves no title; the post-share
    // restore is asked once, and in the app the capture module's force-stop
    // reaction (restore: false, not modelled) runs as well.
    await applyState(idle(3));
    expect(slot()).toMatchObject({ receiving: false, mode: null, activity: 'idle', sources: [] });
    expect(getState('player.currentTrackMeta')).toBeNull();
    expect(restorePlayback).toHaveBeenCalledTimes(1);
    expect(seen.toasts).toEqual([]);
  });

  const noTitleIdle = {
    receiving: false,
    mode: null,
    activity: 'idle',
    title: undefined,
    placeholder: false,
    sources: [],
    primers: 0,
  };

  // Passes before and after 5B-G4. Before, the coordinator end released the
  // sharing claim and wrote the slot's empty restore meta over it, so the
  // start took none; since 5B-G4 that end leaves the claim alone and the start
  // itself never takes the sharer's meta as its restore point.
  it("5B-G4 guard: a remote share that begins while this device's sharing claim is active (mode 'system-audio', sharing meta) leaves no sharing title when it ends", async () => {
    claimSharing();
    expect(slot()).toMatchObject({
      mode: 'system-audio',
      activity: 'playing',
      title: 'System Audio Sharing',
    });

    await applyState(live(sfuPublication()));
    expect(slot()).toMatchObject({
      receiving: false,
      mode: 'system-audio',
      activity: 'pending',
      placeholder: true,
    });
    await advance(PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({
      receiving: true,
      activity: 'playing',
      sources: ['pro-sfu-audio-1'],
    });

    await applyState(idle(2));
    expect(slot()).toEqual(noTitleIdle);
    expect(getState('player.currentTrackMeta')).toBeNull();
    expect(restorePlayback).toHaveBeenCalledTimes(1);
    expect(seen.toasts).toEqual([]);
  });

  it('5B-G4: a remote share that begins over an idle stale sharing title (playback idle, sharing meta kept, as the capture transition teardown leaves it) leaves no title when it ends', async () => {
    // system-capture.ts's transition teardown (a force-stop, restore: false)
    // sets playback idle and keeps the sharing meta for the next flow.
    claimSharing();
    setPlaybackIdle();
    expect(slot()).toMatchObject({
      mode: null,
      activity: 'idle',
      title: 'System Audio Sharing',
    });

    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({
      receiving: true,
      mode: 'system-audio',
      activity: 'playing',
      placeholder: true,
      sources: ['pro-sfu-audio-1'],
    });

    // Fixed in 5B-G4 (gap 6): the start takes no restore point over the
    // sharer's title. Before, it took the stale sharing meta, and the share
    // end showed 'System Audio Sharing' while idle.
    await applyState(idle(2));
    expect(slot()).toEqual(noTitleIdle);
    expect(getState('player.currentTrackMeta')).toBeNull();
    expect(restorePlayback).toHaveBeenCalledTimes(1);
    expect(seen.toasts).toEqual([]);
  });
});

// The coordinator's receive inputs as the service writes them on 830bfb2d
// (9.0.11 with C4-2 to C4-4): its attach, the SFU 'subscribed' resume, the
// disconnect debounce, the retry and the receiver fallback. C4-5 turns them
// into receive-slot inputs and must keep each row as it is.
describe('coordinator receive inputs (attach, resume, interrupt)', () => {
  it("S5: a 'subscribed' inside the 2.5 s disconnect grace cancels the drop, and the attached source's reception start runs again", async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    const [source] = webAudio.connected();
    const activitiesBefore = seen.activities.length;
    // The attach's own start (its 'subscribed' arrived while it waited).
    expect(seen.counts.visualizerStarts).toBe(1);

    proSfu.emitState('disconnected');
    await advance(2_499);
    proSfu.emitState('subscribed');
    await advance(60_000);
    // The receiving flag never dropped: no pending flash and the same source.
    // The resume re-runs the start on a route that holds a source (receiving,
    // the owner claim and the visualizer), so the visualizer starts again.
    expect(slot()).toMatchObject({
      receiving: true,
      mode: 'system-audio',
      activity: 'playing',
      placeholder: true,
      sources: ['pro-sfu-audio-1'],
      primers: 1,
    });
    expect(webAudio.connected()).toEqual([source]);
    expect(seen.activities.slice(activitiesBefore)).toEqual([]);
    expect(seen.counts.visualizerStarts).toBe(2);
    expect(seen.toasts).toEqual([]);
  });

  it('S5: a disconnect held past the grace drops receiving once and arms no deadline; the placeholder and source wait silently for the resume', async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    const activitiesBefore = seen.activities.length;

    proSfu.emitState('disconnected');
    await advance(2_500);
    // The interrupt arms no receive deadline (the PRO route owns its own):
    // a minute later no receive_failed, no timeout and no idle.
    await advance(60_000);
    expect(slot()).toMatchObject({
      receiving: false,
      mode: 'system-audio',
      activity: 'pending',
      placeholder: true,
      sources: ['pro-sfu-audio-1'],
      primers: 1,
    });
    expect(seen.activities.slice(activitiesBefore)).toEqual(['pending']);
    expect(seen.toasts).toEqual([]);
    expect(seen.counts.receiveTimeouts).toBe(0);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);

    proSfu.emitState('subscribed');
    expect(slot()).toMatchObject({ receiving: true, activity: 'playing', placeholder: true });
    expect(seen.activities.slice(activitiesBefore)).toEqual(['pending', 'playing']);
    expect(seen.counts.visualizerStarts).toBe(2);
  });

  it("S5: a 'subscribed' for the publication after a live failure detached the source claims nothing; the retry's track attaches", async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    const [descriptor] = proSfu.descriptors;
    proSfu.failLive();
    expect(slot()).toMatchObject({ receiving: false, activity: 'pending', sources: [] });
    const activitiesBefore = seen.activities.length;

    // A late state for the same publication: the retry detached the route's
    // source, so the resume finds none and changes nothing.
    proSfu.emit({ type: 'subscriber-state', state: 'subscribed', descriptor });
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: [],
      primers: 0,
    });
    expect(seen.activities.slice(activitiesBefore)).toEqual([]);
    expect(seen.counts.visualizerStarts).toBe(1);

    await advance(2_500 + PRO_TRACK_AT_MS);
    expect(slot()).toMatchObject({
      receiving: true,
      activity: 'playing',
      sources: ['pro-sfu-audio-2'],
      primers: 1,
    });
    expect(seen.counts.visualizerStarts).toBe(2);
    expect(seen.toasts).toEqual(['system_audio.connection_unstable']);
  });

  it("5B-G1: a 'subscribed' for the live publication after a successor replaced the placeholder claims nothing and drops the coordinator source", async () => {
    await applyState(live(sfuPublication()));
    await advance(PRO_TRACK_AT_MS);
    proSfu.emitState('disconnected');
    await advance(2_500);
    expect(slot()).toMatchObject({
      receiving: false,
      activity: 'pending',
      placeholder: true,
      sources: ['pro-sfu-audio-1'],
      primers: 1,
    });
    claimPlaybackOwner('file', { currentTrackMeta: createFileTrackMeta('successor.mp3') });
    const activitiesBefore = seen.activities.length;

    // The same session reconnects. The resume is fenced like the attach: the
    // slot's placeholder is gone, so it claims nothing over the successor and
    // drops the source and primer the route still held (before 5B-G1 it set
    // receiving and claimed 'system-audio' back under the successor's title).
    proSfu.emitState('subscribed');
    const successor = {
      receiving: false,
      mode: 'file',
      activity: 'playing',
      title: 'successor',
      placeholder: false,
      sources: [],
      primers: 0,
    };
    expect(slot()).toEqual(successor);
    expect(seen.activities.slice(activitiesBefore)).toEqual([]);
    expect(seen.counts.visualizerStarts).toBe(1);
    await advance(60_000);
    expect(slot()).toEqual(successor);
    expect(seen.toasts).toEqual([]);

    // Accepted with 5B-G2 (RO-04): a refused resume ends no route, unlike a
    // refused attach or the boundary's refusal, so the SFU subscription stays
    // open with nothing attached, and a heartbeat neither subscribes nor
    // begins again, until the publication changes; the share end closes it
    // and leaves the successor alone.
    expect(proSfu.isSubscribed).toBe(true);
    acceptProSystemAudioHeartbeatState(live(sfuPublication()), snapshot());
    await advance(15_000);
    expect(proSfu.isSubscribed).toBe(true);
    expect(proSfu.descriptors).toHaveLength(1);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(slot()).toEqual(successor);
    await applyState(idle(2));
    expect(proSfu.isSubscribed).toBe(false);
    expect(slot()).toEqual(successor);
    expect(seen.toasts).toEqual([]);
  });

  it("S6: every coordinator attach starts the reception again: a new direct route's track while receiving swaps the source and primer without overlap", async () => {
    await applyState(live(directPublication()));
    proDirect.deliverTrack(makeAudioTrack('direct-audio-1'));
    await advance(0);
    const [firstPrimer] = primerElements();
    expect(slot()).toMatchObject({
      receiving: true,
      activity: 'playing',
      sources: ['direct-audio-1'],
      primers: 1,
    });
    expect(seen.counts.visualizerStarts).toBe(1);
    const activitiesBefore = seen.activities.length;

    // The publisher re-offers: the transport closes the old route without a
    // fallback and hands the new route's track over.
    proDirect.deliverTrack(makeAudioTrack('direct-audio-2'));
    await advance(0);
    // Unlike the Standard direct call (only a reception's first attach starts
    // it), every coordinator attach runs the start again while receiving.
    expect(slot()).toMatchObject({
      receiving: true,
      mode: 'system-audio',
      activity: 'playing',
      placeholder: true,
      sources: ['direct-audio-2'],
      primers: 1,
    });
    expect(primerElements()).not.toContain(firstPrimer);
    expect(webAudio.maxConnected).toBe(1);
    expect(seen.activities.slice(activitiesBefore)).toEqual([]);
    expect(seen.counts.visualizerStarts).toBe(2);
    expect(seen.toasts).toEqual([]);
    expect(media.stopAllMedia).toHaveBeenCalledTimes(1);
  });
});
