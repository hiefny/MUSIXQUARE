/**
 * @vitest-environment jsdom
 */
/**
 * RO-01 rows for the room output keepalive (context-recovery.ts; PRO rooms
 * since App 9.0.850, owner decision 2026-12-01; Standard room sessions since
 * App 9.0.851, owner request 2026-12-02), over the real owners and
 * FakeNativeAudioContexts given the few nodes the keepalive and UI sounds
 * build, with no module mocks.
 *
 * From the engine's binding of a context (made by the start tap's audio
 * activation, the first user-gesture audio start) while a room session is
 * active, until the session ends, the binding ends, the context closes or a
 * pagehide comes, one sub-audible sine plays straight into the destination,
 * so the output of a room is never exact digital silence; a hidden
 * (screen-off) page keeps it. A room session is a PRO room context or a
 * Standard room session: the host's started session with a room code, or a
 * guest from its join until it leaves. A Standard room never writes the room
 * context, which keeps its idle projection. The keepalive follows its context
 * through a recovery's suspend and resume, moves to a new context with the
 * next binding, never runs outside a room session, and never resumes or
 * suspends the context itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIO_OUTPUT_KEEPALIVE_FREQUENCY_HZ,
  AUDIO_OUTPUT_KEEPALIVE_LEVEL_DBFS,
} from '../context-protocol.ts';
import type { RoomContext } from '../../types/index.ts';
import { FakeNativeAudioContext } from './__helpers__/fake-audio-context.ts';
import {
  bind,
  loadOwners,
  loadUiTouchSound,
  playRequest,
  setVisibility,
  setupOwnerTest,
  stageFile,
  teardownOwnerTest,
  type Owners,
} from './__helpers__/audio-output-owners.ts';

beforeEach(setupOwnerTest);
afterEach(teardownOwnerTest);

/** The gain that gives the keepalive's sine (a peak of 1) its level. */
const KEEPALIVE_GAIN = 10 ** (AUDIO_OUTPUT_KEEPALIVE_LEVEL_DBFS / 20);

/** A PRO room session, as the PRO runtime's authority projection sets it (synthetic code). */
const PRO_ROOM: RoomContext = {
  kind: 'pro',
  roomId: '123456',
  role: 'member',
  coordinatorId: null,
  epoch: 1,
  snapshotRevision: 1,
  capabilities: [],
};

/** No room: the reset a leave writes, and the projection a Standard room keeps. */
const NO_ROOM: RoomContext = {
  kind: 'standard',
  roomId: null,
  role: 'idle',
  coordinatorId: null,
  epoch: 0,
  snapshotRevision: 0,
  capabilities: [],
};

/** The synthetic code of the Standard rooms these rows play in. */
const STANDARD_ROOM_CODE = '654321';

/**
 * This device hosts a Standard room: the setup side and the room code, then
 * the Start tap's started session. The room context stays the idle
 * projection, as production leaves it.
 */
function enterStandardHost(o: Owners): void {
  o.setState('network.appRole', 'host');
  o.setState('network.sessionCode', STANDARD_ROOM_CODE);
  o.setState('setup.sessionStarted', true);
}

/**
 * This device joins a Standard room as a guest: the setup side and the open
 * host link, then the join's success, which starts the session before the
 * room code is written.
 */
function enterStandardGuest(o: Owners): void {
  o.setState('network.appRole', 'guest');
  o.setState('network.hostConn', { open: true } as never);
  o.setState('setup.sessionStarted', true);
}

/**
 * The leave's reset of the room session, in one batch from the owners' own
 * fresh state module, as peer.ts leaveSession writes it.
 */
async function leaveStandardSession(o: Owners): Promise<void> {
  const { batchSetState } = await import('../../core/state.ts');
  batchSetState({
    'setup.sessionStarted': false,
    'room.context': NO_ROOM,
    'network.appRole': 'idle',
    'network.hostConn': null,
    'network.sessionCode': '',
  });
  expect(o.getState('network.appRole')).toBe('idle');
}

interface RecordedParam {
  value: number;
  setValueAtTime(): void;
  exponentialRampToValueAtTime(): void;
  linearRampToValueAtTime(): void;
  setTargetAtTime(): void;
  cancelScheduledValues(): void;
}

/** One node a fake built, with what was done to it. */
interface RecordedNode {
  readonly kind: string;
  readonly outputs: Set<RecordedNode>;
  type: string;
  buffer: unknown;
  readonly gain: RecordedParam;
  readonly frequency: RecordedParam;
  starts: number;
  stops: number;
  connect(target: RecordedNode): RecordedNode;
  disconnect(target?: RecordedNode): void;
  start(): void;
  stop(): void;
}

interface NodeRecord {
  readonly nodes: RecordedNode[];
  readonly destination: RecordedNode;
}

function param(value: number): RecordedParam {
  return {
    value,
    setValueAtTime: () => undefined,
    exponentialRampToValueAtTime: () => undefined,
    linearRampToValueAtTime: () => undefined,
    setTargetAtTime: () => undefined,
    cancelScheduledValues: () => undefined,
  };
}

/**
 * Give `fake` the nodes the keepalive and the UI touch sound build, and
 * record each one: its kind, its connections, its starts and stops and its
 * parameters. `fake.ops` stays the native log.
 */
function recordNodes(fake: FakeNativeAudioContext): NodeRecord {
  const nodes: RecordedNode[] = [];
  const make = (kind: string): RecordedNode => {
    const node: RecordedNode = {
      kind,
      outputs: new Set(),
      type: 'sine',
      buffer: null,
      gain: param(1),
      frequency: param(440),
      starts: 0,
      stops: 0,
      connect(target) {
        node.outputs.add(target);
        return target;
      },
      disconnect(target) {
        if (target) node.outputs.delete(target);
        else node.outputs.clear();
      },
      start() {
        node.starts += 1;
      },
      stop() {
        node.stops += 1;
      },
    };
    // The UI sound compressor's parameters.
    Object.assign(node, {
      threshold: param(-24),
      knee: param(30),
      ratio: param(12),
      attack: param(0.003),
      release: param(0.25),
      pan: param(0),
    });
    nodes.push(node);
    return node;
  };
  const destination = make('destination');
  Object.assign(fake, {
    destination,
    createOscillator: () => make('oscillator'),
    createGain: () => make('gain'),
    createDynamicsCompressor: () => make('compressor'),
    createStereoPanner: () => make('panner'),
    createBufferSource: () => make('buffer-source'),
    createBuffer: (_channels: number, length: number) => {
      const samples = new Float32Array(length);
      return { getChannelData: () => samples };
    },
  });
  return { nodes, destination };
}

function oscillators(record: NodeRecord): RecordedNode[] {
  return record.nodes.filter((node) => node.kind === 'oscillator');
}

/** The oscillators still playing: started, never stopped, still connected. */
function playing(record: NodeRecord): RecordedNode[] {
  return oscillators(record).filter(
    (node) => node.starts === 1 && node.stops === 0 && node.outputs.size > 0,
  );
}

/**
 * The one keepalive playing on this fake: a sine at the keepalive frequency
 * into one gain at the keepalive level, and that gain into the destination
 * alone.
 */
function expectKeepalive(record: NodeRecord): { oscillator: RecordedNode; gain: RecordedNode } {
  const live = playing(record);
  expect(live).toHaveLength(1);
  const oscillator = live[0]!;
  expect(oscillator.type).toBe('sine');
  expect(oscillator.frequency.value).toBe(AUDIO_OUTPUT_KEEPALIVE_FREQUENCY_HZ);
  const outputs = [...oscillator.outputs];
  expect(outputs.map((node) => node.kind)).toEqual(['gain']);
  const gain = outputs[0]!;
  expect(gain.gain.value).toBeCloseTo(KEEPALIVE_GAIN, 12);
  expect(gain.gain.value).toBeGreaterThan(0);
  expect([...gain.outputs]).toEqual([record.destination]);
  return { oscillator, gain };
}

/** Stopped and out of the graph. */
function expectStopped(node: RecordedNode): void {
  expect(node.stops).toBe(1);
  expect(node.outputs.size).toBe(0);
}

function nativeCalls(fake: FakeNativeAudioContext, from = 0): string[] {
  return fake.ops.slice(from).filter((op) => op.endsWith('()'));
}

describe('the room output keepalive (RO-01 owner rows, real owners; PRO App 9.0.850, Standard App 9.0.851)', () => {
  it("starts in a PRO room only once the start tap's binding exists, and calls nothing native", async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    o.setState('room.context', PRO_ROOM);
    // No binding yet: the start tap's audio activation has not bound the context.
    expect(oscillators(record)).toEqual([]);

    bind(o, fake);
    expectKeepalive(record);
    expect(fake.ops).toEqual([]);
  });

  it('starts when a PRO room begins after the binding, and only once for that room', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    expect(oscillators(record)).toEqual([]);

    o.setState('room.context', PRO_ROOM);
    const { oscillator } = expectKeepalive(record);
    // Later projections of the same room (a new revision, authority pending
    // during a re-entry) keep the same keepalive.
    o.setState('room.context', { ...PRO_ROOM, snapshotRevision: 2 });
    o.setState('room.context', { ...PRO_ROOM, snapshotRevision: 3, capabilities: [] });
    expect(oscillators(record)).toEqual([oscillator]);
    expect(oscillator.starts).toBe(1);
    expect(oscillator.stops).toBe(0);
  });

  it("never runs outside a room session: playback with no room, a host before its Start, a guest before its join finishes, and a PRO room's leftover projection", async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);

    // A local file playing with no room.
    stageFile(o);
    expect(oscillators(record)).toEqual([]);
    o.setState('setup.sessionStarted', false);

    // A host with its room code before the Start tap.
    o.setState('network.appRole', 'host');
    o.setState('network.sessionCode', STANDARD_ROOM_CODE);
    expect(oscillators(record)).toEqual([]);
    o.setState('network.appRole', 'idle');
    o.setState('network.sessionCode', '');

    // A guest with an open host link before its join finishes.
    o.setState('network.appRole', 'guest');
    o.setState('network.hostConn', { open: true } as never);
    expect(oscillators(record)).toEqual([]);
    o.setState('network.appRole', 'idle');
    o.setState('network.hostConn', null);

    // A PRO room's leftover projection after its room context was reset: the
    // host side, a started session and a PRO-shaped code until disconnect.
    o.setState('room.context', NO_ROOM);
    o.setState('network.appRole', 'host');
    o.setState('network.sessionCode', '012345');
    o.setState('setup.sessionStarted', true);
    expect(oscillators(record)).toEqual([]);
    expect(nativeCalls(fake)).toEqual([]);
  });

  it('plays in a Standard room this device hosts, from its started session with a room code until it leaves, and calls nothing native (App 9.0.851)', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);

    o.setState('network.appRole', 'host');
    o.setState('network.sessionCode', STANDARD_ROOM_CODE);
    expect(oscillators(record)).toEqual([]);

    // The Start tap starts the session.
    o.setState('setup.sessionStarted', true);
    const { oscillator, gain } = expectKeepalive(record);
    expect(o.getState('room.context')).toEqual(NO_ROOM);
    expect(fake.ops).toEqual([]);

    await leaveStandardSession(o);
    expectStopped(oscillator);
    expect(gain.outputs.size).toBe(0);
    expect(playing(record)).toEqual([]);
    expect(nativeCalls(fake)).toEqual([]);
  });

  it('plays for a Standard guest from its join until it leaves, and keeps one keepalive through a host reconnect (App 9.0.851)', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);

    o.setState('network.appRole', 'guest');
    o.setState('network.hostConn', { open: true } as never);
    expect(oscillators(record)).toEqual([]);

    // The join's success starts the session, before the room code arrives.
    o.setState('setup.sessionStarted', true);
    const { oscillator } = expectKeepalive(record);

    // The host link drops and a new one opens.
    o.setState('network.hostConn', null);
    o.setState('network.hostConn', { open: true } as never);
    expect(oscillators(record)).toEqual([oscillator]);
    expect(oscillator.starts).toBe(1);
    expect(oscillator.stops).toBe(0);
    expect(oscillator.outputs.size).toBe(1);
    o.setState('network.sessionCode', STANDARD_ROOM_CODE);
    expect(oscillators(record)).toEqual([oscillator]);
    expectKeepalive(record);

    await leaveStandardSession(o);
    expectStopped(oscillator);
    expect(playing(record)).toEqual([]);
    expect(nativeCalls(fake)).toEqual([]);
  });

  it('keeps one keepalive in a Standard room while the page is hidden for a minute, between tracks and while paused (App 9.0.851)', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    enterStandardHost(o);
    const { oscillator } = expectKeepalive(record);

    // The screen goes off with a file playing; the track ends, and the room
    // waits between tracks, then stays paused.
    setVisibility('hidden');
    stageFile(o);
    o.ownership.setPlaybackIdle();
    await vi.advanceTimersByTimeAsync(30_000);
    o.ownership.setPlaybackFilePaused();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(oscillators(record)).toEqual([oscillator]);
    expectKeepalive(record);
    expect(nativeCalls(fake)).toEqual([]);
  });

  it('stops at pagehide and plays again at pageshow while the Standard session lasts, and stays silent after a leave (App 9.0.851)', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    enterStandardGuest(o);
    const first = expectKeepalive(record);

    window.dispatchEvent(new Event('pagehide'));
    expectStopped(first.oscillator);
    expect(playing(record)).toEqual([]);

    // A page the back-forward cache returns, still in the room.
    window.dispatchEvent(new Event('pageshow'));
    const second = expectKeepalive(record);
    expect(second.oscillator).not.toBe(first.oscillator);

    // A page that hid and left the room stays silent when it shows again.
    window.dispatchEvent(new Event('pagehide'));
    expectStopped(second.oscillator);
    await leaveStandardSession(o);
    window.dispatchEvent(new Event('pageshow'));
    expect(playing(record)).toEqual([]);
    expect(nativeCalls(fake)).toEqual([]);
  });

  it('goes straight into the destination, past the effects, the visualizer and every tap', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    o.setState('room.context', PRO_ROOM);

    const { oscillator, gain } = expectKeepalive(record);
    // Its two nodes are its own: no other node feeds or receives either of
    // them, so no effect, analyser or capture tap sees it.
    expect(record.nodes.map((node) => node.kind).sort()).toEqual([
      'destination',
      'gain',
      'oscillator',
    ]);
    const feeders = record.nodes.filter((node) => node.outputs.has(gain));
    expect(feeders).toEqual([oscillator]);
  });

  it('plays a sine at about -80 dBFS: never exact zero, no DC, inaudible at full volume', () => {
    // The level is the gain's peak against full scale: 1e-4.
    expect(KEEPALIVE_GAIN).toBeCloseTo(1e-4, 12);
    // Never exact zero after a 16-bit output stage: its peak spans at least
    // two of that stage's steps.
    expect(KEEPALIVE_GAIN).toBeGreaterThanOrEqual(2 / 32_768);
    // No DC offset and no step: a sine of 10 Hz or more (a period of 100 ms
    // or less), which starts at zero.
    expect(AUDIO_OUTPUT_KEEPALIVE_FREQUENCY_HZ).toBeGreaterThanOrEqual(10);
    // Inaudible at maximum volume: at 20 Hz or below the threshold of hearing
    // is about 78.5 dB SPL or more (ISO 226). Even if a full-scale sine there
    // reached a pessimistic 130 dB SPL in the ear (in-ear earphones at
    // maximum volume with a bass boost; phone and Bluetooth speakers
    // reproduce far less that low), the keepalive stays 20 dB or more under
    // that threshold.
    expect(AUDIO_OUTPUT_KEEPALIVE_FREQUENCY_HZ).toBeLessThanOrEqual(20);
    expect(130 + AUDIO_OUTPUT_KEEPALIVE_LEVEL_DBFS).toBeLessThanOrEqual(78.5 - 20);
  });

  it('stops cleanly when the room is left, and starts again in the next PRO room', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    o.setState('room.context', PRO_ROOM);
    const first = expectKeepalive(record);

    o.setState('room.context', NO_ROOM);
    expectStopped(first.oscillator);
    expect(first.gain.outputs.size).toBe(0);
    expect(playing(record)).toEqual([]);

    o.setState('room.context', { ...PRO_ROOM, roomId: '234567' });
    const second = expectKeepalive(record);
    expect(second.oscillator).not.toBe(first.oscillator);
    expect(nativeCalls(fake)).toEqual([]);
  });

  it('stops at pagehide and plays again at pageshow while the room lasts', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    o.setState('room.context', PRO_ROOM);
    const first = expectKeepalive(record);

    window.dispatchEvent(new Event('pagehide'));
    expectStopped(first.oscillator);
    expect(playing(record)).toEqual([]);

    // A page the back-forward cache returns, still in the room.
    window.dispatchEvent(new Event('pageshow'));
    const second = expectKeepalive(record);
    expect(second.oscillator).not.toBe(first.oscillator);

    // A page that hid and left the room stays silent when it shows again.
    window.dispatchEvent(new Event('pagehide'));
    expectStopped(second.oscillator);
    o.setState('room.context', NO_ROOM);
    window.dispatchEvent(new Event('pageshow'));
    expect(playing(record)).toEqual([]);
    expect(nativeCalls(fake)).toEqual([]);
  });

  it('plays again in the next PRO room after a pagehide that only a visible return followed (a stalled navigation, no pageshow)', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    o.setState('room.context', PRO_ROOM);
    const first = expectKeepalive(record);

    // An iOS session-reset navigation: the page hides, reaches pagehide and
    // leaves the room.
    setVisibility('hidden');
    window.dispatchEvent(new Event('pagehide'));
    o.setState('room.context', NO_ROOM);
    expectStopped(first.oscillator);

    // The replacement never commits, and Safari only foregrounds the old
    // document: a visible visibilitychange and no pageshow. Out of a room,
    // nothing plays.
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(playing(record)).toEqual([]);

    // The user joins a PRO room again from that screen.
    o.setState('room.context', { ...PRO_ROOM, roomId: '234567' });
    const second = expectKeepalive(record);
    expect(second.oscillator).not.toBe(first.oscillator);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(oscillators(record)).toEqual([first.oscillator, second.oscillator]);
    expectKeepalive(record);
    expect(nativeCalls(fake)).toEqual([]);
  });

  it('plays again at a visible return with no pageshow while the room lasts', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    o.setState('room.context', PRO_ROOM);
    const first = expectKeepalive(record);

    setVisibility('hidden');
    window.dispatchEvent(new Event('pagehide'));
    expectStopped(first.oscillator);
    // Still hidden: nothing plays yet.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(playing(record)).toEqual([]);

    // The same document comes back to the front with no pageshow.
    setVisibility('visible');
    const second = expectKeepalive(record);
    expect(second.oscillator).not.toBe(first.oscillator);
    // A pageshow after it adds no second one.
    window.dispatchEvent(new Event('pageshow'));
    expect(oscillators(record)).toEqual([first.oscillator, second.oscillator]);
    expectKeepalive(record);
    expect(nativeCalls(fake)).toEqual([]);
  });

  it('keeps playing while the page is hidden (the screen off) and when it shows again', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    o.setState('room.context', PRO_ROOM);
    const { oscillator } = expectKeepalive(record);

    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(oscillators(record)).toEqual([oscillator]);
    expectKeepalive(record);

    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(oscillators(record)).toEqual([oscillator]);
    expectKeepalive(record);
    expect(nativeCalls(fake)).toEqual([]);
  });

  it('keeps playing through a suspend and resume of its context, with no call of its own', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    o.setState('room.context', PRO_ROOM);
    const { oscillator } = expectKeepalive(record);

    // An OS interruption with nothing playing: the binding's own automatic
    // resume brings the context back; the keepalive's nodes simply wait.
    fake.transition('suspended');
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.state).toBe('running');
    expect(nativeCalls(fake)).toEqual(['resume()']);
    expect(oscillators(record)).toEqual([oscillator]);
    expectKeepalive(record);
  });

  it('moves to the new context the next binding seats, and leaves the old one at once', async () => {
    const first = new FakeNativeAudioContext();
    const firstRecord = recordNodes(first);
    const o = await loadOwners(first);
    o.setState('room.context', PRO_ROOM);
    const disposeFirst = bind(o, first);
    const old = expectKeepalive(firstRecord);

    // The engine re-initialises on a new context: it disposes the old
    // binding, then binds the new one.
    disposeFirst();
    expectStopped(old.oscillator);
    expect(playing(firstRecord)).toEqual([]);

    const second = new FakeNativeAudioContext();
    const secondRecord = recordNodes(second);
    bind(o, second);
    expectKeepalive(secondRecord);
    expect(oscillators(firstRecord)).toEqual([old.oscillator]);
    expect(nativeCalls(first)).toEqual([]);
    expect(nativeCalls(second)).toEqual([]);
  });

  it('leaves a context that closes, and starts on the next binding of a new one', async () => {
    const first = new FakeNativeAudioContext();
    const firstRecord = recordNodes(first);
    const o = await loadOwners(first);
    o.setState('room.context', PRO_ROOM);
    bind(o, first);
    const old = expectKeepalive(firstRecord);

    await first.close();
    expectStopped(old.oscillator);

    const second = new FakeNativeAudioContext();
    const secondRecord = recordNodes(second);
    bind(o, second);
    expectKeepalive(secondRecord);
    expect(oscillators(firstRecord)).toEqual([old.oscillator]);
  });

  it('never wakes a context parked for a recovery tap', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    // A frozen clock's restart parked the context, and its dialog holds it
    // for the tap.
    const request = playRequest.arm(o, fake);
    await vi.advanceTimersByTimeAsync(0);
    await expect(request.first).resolves.toBe('prepared');
    expect(fake.state).toBe('suspended');
    expect(o.recovery.isAudioOutputRecoveryHolding()).toBe(true);
    const before = fake.ops.length;

    o.setState('room.context', PRO_ROOM);
    expectKeepalive(record);
    expect(fake.ops.slice(before)).toEqual([]);
    expect(fake.state).toBe('suspended');
    expect(o.recovery.isAudioOutputRecoveryHolding()).toBe(true);
  });

  it('leaves UI sounds alone: a touch sound plays beside it and the keepalive goes on', async () => {
    const fake = new FakeNativeAudioContext();
    const record = recordNodes(fake);
    const o = await loadOwners(fake);
    bind(o, fake);
    o.setState('room.context', PRO_ROOM);
    const { oscillator, gain } = expectKeepalive(record);

    const touch = await loadUiTouchSound();
    touch();
    await vi.advanceTimersByTimeAsync(0);

    // The touch sound played its own source through its own graph.
    const touches = record.nodes.filter((node) => node.kind === 'buffer-source');
    expect(touches.map((node) => node.starts)).toEqual([1]);
    expect(touches[0]!.outputs.has(gain)).toBe(false);
    // The keepalive is the same, untouched, and still alone on its path.
    expect(oscillators(record)).toEqual([oscillator]);
    expectKeepalive(record);
    expect(nativeCalls(fake)).toEqual([]);
  });
});
