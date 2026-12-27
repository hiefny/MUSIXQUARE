/**
 * @vitest-environment jsdom
 */
/**
 * Standard room background playback over the real RO-01 owners and the real
 * player graph (App 9.0.851, owner request 2026-12-02).
 *
 * The real AudioContext owners (context.ts, context-recovery.ts) and the real
 * Media Session, playlist, playback, decode, transport, sync and protocol
 * modules share one FakeNativeAudioContext as the singleton. Only the audio
 * engine is mocked, as in output-recovery-transport-boundary.test.ts, and the
 * room broadcast is spied on the otherwise real peer module. A foreground
 * incident is armed the way the page arms one: the engine's context binding
 * and the hidden edge.
 *
 * The rooms are in the production shape of a Standard room: the setup side,
 * the started session and, on the host, the room code, with the room context
 * left as the idle projection. Observations are public: the sources transport
 * starts, the room frames it broadcasts, the playback state, the fake's op log
 * and the bus. Harness (its harness part only):
 * src/audio/__tests__/__helpers__/audio-output-owners.ts.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { FakeNativeAudioContext } from '../../audio/__tests__/__helpers__/fake-audio-context.ts';
import {
  QUEUE_A,
  QUEUE_B,
  bind,
  foregroundIncident,
  loadMediaSession,
  loadOwners,
  recordBus,
  setVisibility,
  setupOwnerTest,
  teardownOwnerTest,
  type BusRecord,
  type Owners,
} from '../../audio/__tests__/__helpers__/audio-output-owners.ts';
import type { DataConnection, PlaylistItem } from '../../types/index.ts';

const spies = vi.hoisted(() => ({ broadcast: vi.fn() }));

vi.mock('../../audio/engine.ts', () => ({
  initAudio: async () => undefined,
  getFilePlaybackDestination: () => null,
  getWidener: () => null,
  getSurroundSplitter: () => null,
}));

vi.mock('../../network/peer.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../network/peer.ts')>()),
  broadcast: spies.broadcast,
}));

/** The synthetic code of the Standard room the rows play in. */
const STANDARD_ROOM_CODE = '654321';

/** How long a call or an alarm keeps the context out of running. */
const CALL_MS = 3_000;

/** What the fake's decodeAudioData returns: 60 s of stereo PCM. */
const DECODED_TRACK = {
  duration: 60,
  sampleRate: 48_000,
  length: 2_880_000,
  numberOfChannels: 2,
};

/**
 * Transform the player graph once per file, from a beforeAll with its own
 * time budget; the listeners that evaluation adds are removed, and every row
 * still evaluates a fresh graph.
 */
async function warmGraphs(): Promise<void> {
  const targets = [document, window] as EventTarget[];
  const listeners = targets.map((target) => vi.spyOn(target, 'addEventListener'));
  try {
    await import('../playlist.ts');
    await import('../playback.ts');
    await import('../transport.ts');
    await import('../../network/sync.ts');
    await import('../media-session.ts');
  } finally {
    targets.forEach((target, index) => {
      const spy = listeners[index]!;
      for (const [type, listener, options] of spy.mock.calls) {
        target.removeEventListener(type, listener, options);
      }
      spy.mockRestore();
    });
    vi.resetModules();
  }
}

beforeAll(warmGraphs, 60_000);
beforeEach(() => {
  setupOwnerTest();
  vi.stubGlobal(
    'MediaMetadata',
    class {
      constructor(init: MediaMetadataInit) {
        Object.assign(this, init);
      }
    },
  );
  spies.broadcast.mockClear();
});
afterEach(teardownOwnerTest);

/**
 * Count the file sources transport starts on `fake`. The native double models
 * no node graph; this gives it the one node transport builds for a resident
 * buffer. `fake.ops` stays the native log.
 */
function countSources(fake: FakeNativeAudioContext): () => number {
  let started = 0;
  Object.assign(fake, {
    createBufferSource: () => ({
      buffer: null,
      onended: null,
      connect: () => undefined,
      disconnect: () => undefined,
      start: () => {
        started += 1;
      },
      stop: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
  return () => started;
}

/** A queue occurrence of a synthetic local file. */
function fileItem(queueItemId: string): PlaylistItem {
  const file = new File(['synthetic encoded audio'], `${queueItemId}.mp3`, { type: 'audio/mpeg' });
  return { queueItemId, name: file.name, type: 'file', file, videoId: null, playlistId: null };
}

/** Every room frame the broadcast spy saw, in order. */
function broadcastFrames(): Array<Record<string, unknown>> {
  return spies.broadcast.mock.calls.map((call) => call[0] as Record<string, unknown>);
}

interface Room {
  readonly fake: FakeNativeAudioContext;
  readonly o: Owners;
  readonly bus: BusRecord;
  readonly sources: () => number;
  readonly playlist: typeof import('../playlist.ts');
  readonly playback: typeof import('../playback.ts');
  readonly sync: typeof import('../../network/sync.ts');
  readonly protocol: typeof import('../../network/protocol.ts');
  readonly queueAuthority: typeof import('../../network/queue-authority.ts');
}

/** Fresh owners, Media Session and player graph over one fake context that decodes to 60 s. */
async function loadRoom(): Promise<Room> {
  const fake = new FakeNativeAudioContext();
  const sources = countSources(fake);
  Object.assign(fake, { decodeAudioData: vi.fn(async () => ({ ...DECODED_TRACK })) });
  const o = await loadOwners(fake);
  await loadMediaSession();
  const [playlist, playback, sync, protocol, queueAuthority] = await Promise.all([
    import('../playlist.ts'),
    import('../playback.ts'),
    import('../../network/sync.ts'),
    import('../../network/protocol.ts'),
    import('../../network/queue-authority.ts'),
  ]);
  const bus = recordBus(o);
  return { fake, o, bus, sources, playlist, playback, sync, protocol, queueAuthority };
}

/**
 * A Standard room this device hosts, with tracks A and B, as the host's Start
 * tap leaves it, over the engine's binding of the shared context.
 */
async function openHost(): Promise<Room> {
  const room = await loadRoom();
  const { o, fake } = room;
  o.setState('network.appRole', 'host');
  o.setState('network.sessionCode', STANDARD_ROOM_CODE);
  o.setState('setup.sessionStarted', true);
  o.setState('player.isFirstTrackLoad', false);
  o.setState('playlist.items', [fileItem(QUEUE_A), fileItem(QUEUE_B)]);
  o.setState('playlist.revision', 3);
  room.playback.initPlayback();
  room.playlist.initPlaylist();
  bind(o, fake);
  return room;
}

type HostLink = DataConnection & {
  send: Mock<(data: unknown) => void>;
  close: Mock<() => void>;
};

/**
 * A guest of a Standard room whose phone has been locked for a minute, with
 * track A decoded and ready but not playing: the lock-screen Pause stopped it
 * and the lock-screen Play cleared that local pause. Its host link has
 * applied the queue baseline, as every joined guest's link has.
 */
async function openLockedGuest(): Promise<Room & { readonly hostConn: HostLink }> {
  const room = await loadRoom();
  const { o, fake } = room;
  const hostConn: HostLink = {
    peer: 'host-1',
    open: true,
    send: vi.fn<(data: unknown) => void>(),
    close: vi.fn<() => void>(),
    on: vi.fn(),
  };
  o.setState('network.appRole', 'guest');
  o.setState('network.hostConn', hostConn);
  o.setState('setup.sessionStarted', true);
  o.setState('playlist.items', [fileItem(QUEUE_A)]);
  o.setState('playlist.currentQueueItemId', QUEUE_A);
  const blob = new File(['synthetic encoded audio'], 'a.mp3', { type: 'audio/mpeg' });
  o.setState('files.current', {
    name: blob.name,
    indexHint: 0,
    size: blob.size,
    mime: blob.type,
    queueItemId: QUEUE_A,
    sessionId: 1,
    blob,
  });
  o.playerState.setCurrentAudioBuffer({ ...DECODED_TRACK, duration: 120 } as AudioBuffer);
  o.ownership.setPlaybackFilePaused();
  o.setState('playback.lifecycle', o.PLAYBACK_STATE.READY);
  room.queueAuthority.markQueueAuthorityReady(hostConn);
  room.sync.initSync();
  room.protocol.resetInboundRateLimit('host-1');
  bind(o, fake);
  setVisibility('hidden');
  await vi.advanceTimersByTimeAsync(60_000);
  return { ...room, hostConn };
}

describe('Standard room playback with the screen off, over the real owners and player graph (App 9.0.851)', () => {
  it('a Standard host with its screen off advances to the next track at the natural end on a clock that kept running, starts it and publishes its PLAY (App 9.0.851)', async () => {
    const { fake, o, bus, sources, playlist } = await openHost();
    await playlist.playTrack(QUEUE_A);
    await vi.advanceTimersByTimeAsync(1);
    expect(sources()).toBe(1);

    setVisibility('hidden');
    const incident = foregroundIncident(o);
    expect(incident).not.toBeNull();
    const before = fake.ops.length;
    // Track A's 60 s, the 500 ms advance and track B's decode.
    await vi.advanceTimersByTimeAsync(61_000);

    expect(o.getState('playlist.currentQueueItemId')).toBe(QUEUE_B);
    expect(sources()).toBe(2);
    expect(o.getState('playback.activity')).toBe('playing');
    // The room heard A stop at its end, then B's PLAY, once, after B started.
    const frames = broadcastFrames();
    const stop = frames.findIndex(
      (frame) =>
        frame.type === MSG.PAUSE && frame.queueItemId === QUEUE_A && frame.reason === 'stop',
    );
    expect(stop).toBeGreaterThanOrEqual(0);
    const playsOfB = frames.filter(
      (frame) => frame.type === MSG.PLAY && frame.queueItemId === QUEUE_B,
    );
    expect(playsOfB).toEqual([
      expect.objectContaining({
        type: MSG.PLAY,
        queueItemId: QUEUE_B,
        time: 0,
        hostStartAt: expect.any(Number),
      }),
    ]);
    expect(frames.indexOf(playsOfB[0]!)).toBeGreaterThan(stop);
    // The visible return still samples the incident the hidden edge armed.
    expect(foregroundIncident(o)).toBe(incident);
    expect(bus.needed).toEqual([]);
    expect(fake.ops.slice(before)).toEqual([]);
  }, 30_000);

  it('a Standard host with its screen off whose track a call interrupts for three seconds still advances to the next track at the natural end, starts it and publishes its PLAY (App 9.0.851)', async () => {
    const { fake, o, bus, sources, playlist } = await openHost();
    await playlist.playTrack(QUEUE_A);
    await vi.advanceTimersByTimeAsync(1);
    expect(sources()).toBe(1);

    setVisibility('hidden');
    const incident = foregroundIncident(o);
    expect(incident).not.toBeNull();
    const before = fake.ops.length;
    await vi.advanceTimersByTimeAsync(20_000);
    // A call: the OS interrupts the context of the playing track, and the
    // owner resumes it while hidden. That resume takes effect only when the
    // call ends three seconds later (WebKit resumes an interrupted context
    // only after the interruption). The clock lost those seconds, far past
    // what a start's check allows since the hidden edge.
    fake.planResume({ latencyMs: CALL_MS });
    fake.transition('interrupted');
    await vi.advanceTimersByTimeAsync(CALL_MS);
    expect(fake.state).toBe('running');
    // The rest of track A on the room's wall clock, the 500 ms advance and
    // track B's decode: B starts long after a full window from the resume.
    await vi.advanceTimersByTimeAsync(61_000 - 20_000 - CALL_MS);

    expect(o.getState('playlist.currentQueueItemId')).toBe(QUEUE_B);
    expect(sources()).toBe(2);
    expect(o.getState('playback.activity')).toBe('playing');
    const frames = broadcastFrames();
    const stop = frames.findIndex(
      (frame) =>
        frame.type === MSG.PAUSE && frame.queueItemId === QUEUE_A && frame.reason === 'stop',
    );
    expect(stop).toBeGreaterThanOrEqual(0);
    const playsOfB = frames.filter(
      (frame) => frame.type === MSG.PLAY && frame.queueItemId === QUEUE_B,
    );
    expect(playsOfB).toEqual([
      expect.objectContaining({
        type: MSG.PLAY,
        queueItemId: QUEUE_B,
        time: 0,
        hostStartAt: expect.any(Number),
      }),
    ]);
    expect(frames.indexOf(playsOfB[0]!)).toBeGreaterThan(stop);
    // The visible return still samples the incident the hidden edge armed.
    expect(foregroundIncident(o)).toBe(incident);
    expect(bus.needed).toEqual([]);
    expect(bus.rejoins).toEqual([]);
    expect(fake.ops.slice(before)).toEqual([
      'os:interrupted',
      'statechange:interrupted',
      'resume()',
      'statechange:running',
      'resume:resolved',
    ]);
  }, 30_000);

  it("a locked Standard guest's realignment after a lock-screen PLAY starts its file while the screen stays off (it was Known gap C1-I5, locked start; App 9.0.851)", async () => {
    const { fake, o, bus, sources, protocol, hostConn } = await openLockedGuest();
    const incident = foregroundIncident(o);
    expect(incident).not.toBeNull();
    const decisions: Array<{ decision: string; reason?: string }> = [];
    o.bus.on('sync:diagnostic-standard-decision', (decision) => decisions.push(decision));
    const before = fake.ops.length;
    const sentBefore = hostConn.send.mock.calls.length;

    // The realignment local-output-rejoin.ts asks for a lock-screen PLAY: one
    // immediate ping to the host.
    o.bus.emit('sync:force-resync');
    const pings = hostConn.send.mock.calls
      .slice(sentBefore)
      .map((call) => call[0] as { type?: unknown; pingId?: unknown })
      .filter((frame) => frame.type === MSG.SYNC_PING);
    expect(pings).toHaveLength(1);
    const pingId = pings[0]!.pingId;
    expect(pingId).toEqual(expect.any(Number));

    // The host's reply: the room plays A at 30 s.
    await vi.advanceTimersByTimeAsync(50);
    await protocol.handleData(
      {
        type: MSG.SYNC_PONG,
        pingId,
        hostTime: Date.now(),
        position: 30,
        mode: 'file',
        activity: 'playing',
        queueItemId: QUEUE_A,
      },
      hostConn,
    );
    await vi.advanceTimersByTimeAsync(0);

    // Still locked: the file plays.
    expect(document.visibilityState).toBe('hidden');
    expect(sources()).toBe(1);
    expect(o.getState('playback.activity')).toBe('playing');
    expect(decisions).toContainEqual(expect.objectContaining({ decision: 'bootstrap' }));
    expect(bus.needed).toEqual([]);
    expect(foregroundIncident(o)).toBe(incident);
    expect(fake.ops.slice(before)).toEqual([]);
  }, 30_000);

  it('a clock that froze while the host was hidden leaves the next track prepared: no source and no PLAY for it, no notice and no native call', async () => {
    const { fake, o, bus, sources, playlist } = await openHost();
    await playlist.playTrack(QUEUE_A);
    await vi.advanceTimersByTimeAsync(1);
    expect(sources()).toBe(1);

    setVisibility('hidden');
    fake.freezeClock();
    const before = fake.ops.length;
    await vi.advanceTimersByTimeAsync(61_000);

    // The room timeline follows the wall clock to A's end and selects B, but
    // B's start finds a clock that did not keep up and stops.
    expect(o.getState('playlist.currentQueueItemId')).toBe(QUEUE_B);
    expect(sources()).toBe(1);
    expect(
      broadcastFrames().filter((frame) => frame.type === MSG.PLAY && frame.queueItemId === QUEUE_B),
    ).toEqual([]);
    expect(bus.needed).toEqual([]);
    expect(fake.ops.slice(before)).toEqual([]);
  }, 30_000);

  it('a host that repeats one track reports it as playing and resumes an interrupted replay while hidden, also after Pause and Play', async () => {
    const { fake, o, sources, playlist, sync } = await openHost();
    const { pause, startHostFileAndBroadcastPlay } = await import('../transport.ts');
    const playing = { mode: 'file', activity: 'playing' };
    o.setState('playlist.repeatMode', 2);
    await playlist.playTrack(QUEUE_A);
    await vi.advanceTimersByTimeAsync(1);
    expect(sync.getSyncPongPlaybackState()).toEqual(playing);

    // Track A's 60 s and the 300 ms before its replay.
    await vi.advanceTimersByTimeAsync(60_500);
    expect(sources()).toBe(2);
    expect(o.getState('playlist.currentQueueItemId')).toBe(QUEUE_A);
    expect(sync.getSyncPongPlaybackState()).toEqual(playing);

    pause();
    expect(sync.getSyncPongPlaybackState()).toEqual({ mode: 'file', activity: 'paused' });
    await startHostFileAndBroadcastPlay({
      time: 5,
      queueItemId: QUEUE_A,
      context: 'resume after a repeat',
    });
    expect(sync.getSyncPongPlaybackState()).toEqual(playing);

    setVisibility('hidden');
    const before = fake.ops.length;
    fake.planResume({ latencyMs: CALL_MS });
    fake.transition('interrupted');
    await vi.advanceTimersByTimeAsync(CALL_MS);
    expect(fake.ops.slice(before)).toContain('resume()');
    expect(fake.state).toBe('running');
  }, 30_000);

  it('a guest that joined a playing track resumes its interrupted output at once while hidden', async () => {
    const { fake, o, sources, protocol, hostConn } = await openLockedGuest();
    o.bus.emit('sync:force-resync');
    const ping = hostConn.send.mock.calls
      .map((call) => call[0] as { type?: unknown; pingId?: unknown })
      .findLast((frame) => frame.type === MSG.SYNC_PING);
    await vi.advanceTimersByTimeAsync(50);
    await protocol.handleData(
      {
        type: MSG.SYNC_PONG,
        pingId: ping?.pingId,
        hostTime: Date.now(),
        position: 30,
        mode: 'file',
        activity: 'playing',
        queueItemId: QUEUE_A,
      },
      hostConn,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(sources()).toBe(1);

    const before = fake.ops.length;
    fake.planResume({ latencyMs: CALL_MS });
    fake.transition('interrupted');
    expect(fake.ops.slice(before)).toContain('resume()');
  }, 30_000);
});
