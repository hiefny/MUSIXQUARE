/**
 * @vitest-environment jsdom
 */
/**
 * The local-file PLAY's foreground clock check and the background output
 * inspection, over the real AudioContext owners (RO-01, structural plan
 * C1-I7; Phase 7 T2).
 *
 * transport.ts, context.ts, context-recovery.ts and output-health.ts are real
 * and share one FakeNativeAudioContext as the singleton. Only transport's
 * external seams are mocked, as in concurrency-invariants.test.ts, without its
 * context.ts factory. A foreground incident is armed the way the page arms
 * one: the engine's context binding and a hidden -> visible return.
 * Observations are public: PLAY, retry and inspection results, the sources
 * PLAY starts, the fake's op log and the bus. Harness (its harness part only):
 * src/audio/__tests__/__helpers__/audio-output-owners.ts.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIO_CLOCK_SAMPLE_MS,
  AUDIO_HIDDEN_START_MIN_WINDOW_MS,
} from '../../audio/context-protocol.ts';
import { MSG } from '../../core/constants.ts';
import { FakeNativeAudioContext } from '../../audio/__tests__/__helpers__/fake-audio-context.ts';
import {
  QUEUE_A,
  QUEUE_B,
  bind,
  loadOwners,
  recordBus,
  setVisibility,
  setupOwnerTest,
  stageFile,
  teardownOwnerTest,
  type BusRecord,
  type Owners,
} from '../../audio/__tests__/__helpers__/audio-output-owners.ts';
import type { EventMap } from '../../types/index.ts';

const mocks = vi.hoisted(() => ({
  broadcast: vi.fn(),
  sendToHost: vi.fn(),
  safeSend: vi.fn(() => true),
  isRemoteGuest: vi.fn(() => false),
  initAudio: vi.fn(),
  sendRecoveryRequest: vi.fn(),
  broadcastSystemMessage: vi.fn(),
  showLoader: vi.fn(),
  showToast: vi.fn(),
  updateLoader: vi.fn(),
  readStoredFile: vi.fn(),
  cleanupStoredFile: vi.fn(),
  unicastFile: vi.fn(),
}));

vi.mock('../../audio/engine.ts', () => ({
  initAudio: mocks.initAudio,
  getFilePlaybackDestination: vi.fn(() => null),
  getWidener: vi.fn(() => null),
  getSurroundSplitter: vi.fn(() => null),
}));

vi.mock('../../audio/system-capture.ts', () => ({
  isSystemAudioActive: vi.fn(() => false),
  stopSystemAudioCapture: vi.fn(),
}));

vi.mock('../../network/peer.ts', () => ({
  broadcast: mocks.broadcast,
  sendToHost: mocks.sendToHost,
  safeSend: mocks.safeSend,
  isRemoteGuest: mocks.isRemoteGuest,
  waitForGuestConnectionType: vi.fn(async () => 'local' as const),
}));

vi.mock('../../storage/storage.ts', () => ({
  admitIncomingStoredFile: vi.fn(),
  postCommand: vi.fn(),
  cleanupStoredFile: mocks.cleanupStoredFile,
  discardResidentStoredFileAdmission: vi.fn(() => false),
  promoteStoredFileAdmission: vi.fn(() => false),
  readStoredFile: mocks.readStoredFile,
  retainStoredFileAdmission: vi.fn(() => false),
}));

vi.mock('../../storage/transfer.ts', () => ({
  broadcastFileDebounced: vi.fn(),
  unicastFile: mocks.unicastFile,
}));

vi.mock('../../storage/preload.ts', () => ({
  schedulePreload: vi.fn(),
  unicastPreload: vi.fn(),
}));

vi.mock('../../storage/recovery.ts', () => ({
  sendRecoveryRequest: mocks.sendRecoveryRequest,
}));

vi.mock('../../share/remote-share.ts', () => ({
  shareRemoteFileIfNeeded: vi.fn(async () => undefined),
  prepareRemoteShareWait: vi.fn(),
  shouldWaitForRemoteShare: vi.fn(() => false),
}));

vi.mock('../../chat/protocol.ts', () => ({
  announceSystemMessageLocally: vi.fn(),
  broadcastSystemMessage: mocks.broadcastSystemMessage,
}));

vi.mock('../../ui/toast.ts', () => ({
  showToast: mocks.showToast,
  showLoader: mocks.showLoader,
  updateLoader: mocks.updateLoader,
}));

vi.mock('../video.ts', () => ({
  setEngineMode: vi.fn(),
}));

type RecoveryRequest = EventMap['audio:output-recovery-needed'][0];

/** The native calls a frozen clock's restart or recovery makes to park the context. */
const ONE_SUSPEND = ['suspend()', 'statechange:suspended', 'suspend:resolved'];

const STALE = {
  status: 'stale',
  reason: 'superseded',
  rejoinRequired: false,
  rejoinEmitted: false,
  isCurrent: null,
  isPlaybackCurrent: null,
};

/**
 * Transform transport's and output health's module graphs once per file, from
 * a beforeAll with its own time budget; the listeners that evaluation adds
 * are removed, and every row still evaluates a fresh graph.
 */
async function warmGraphs(): Promise<void> {
  const targets = [document, window] as EventTarget[];
  const spies = targets.map((target) => vi.spyOn(target, 'addEventListener'));
  try {
    await import('../transport.ts');
    await import('../../audio/output-health.ts');
  } finally {
    targets.forEach((target, index) => {
      const spy = spies[index]!;
      for (const [type, listener, options] of spy.mock.calls) {
        target.removeEventListener(type, listener, options);
      }
      spy.mockRestore();
    });
    vi.resetModules();
  }
}

beforeAll(warmGraphs, 30_000);
beforeEach(() => {
  vi.clearAllMocks();
  setupOwnerTest();
  mocks.initAudio.mockResolvedValue(undefined);
  mocks.safeSend.mockReturnValue(true);
  mocks.isRemoteGuest.mockReturnValue(false);
});
afterEach(teardownOwnerTest);

/**
 * Count the file sources PLAY starts on `fake`. The native double models no
 * node graph; this gives it the one node transport builds for a resident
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

interface FileRoom {
  readonly fake: FakeNativeAudioContext;
  readonly o: Owners;
  readonly transport: typeof import('../transport.ts');
  readonly health: typeof import('../../audio/output-health.ts');
  readonly bus: BusRecord;
  /** Every audio:output-recovery-needed request, as published. */
  readonly requests: RecoveryRequest[];
  readonly sources: () => number;
}

/**
 * A started session with a decoded local file, paused (ready for PLAY) or
 * playing, over the engine's binding of the shared context.
 */
async function openFile(activity: 'paused' | 'playing'): Promise<FileRoom> {
  const fake = new FakeNativeAudioContext();
  const sources = countSources(fake);
  const o = await loadOwners(fake);
  const transport = await import('../transport.ts');
  const health = await import('../../audio/output-health.ts');
  stageFile(o);
  if (activity === 'paused') {
    o.ownership.setPlaybackFilePaused();
    o.setState('playback.lifecycle', o.PLAYBACK_STATE.READY);
  }
  const bus = recordBus(o);
  const requests: RecoveryRequest[] = [];
  o.bus.on('audio:output-recovery-needed', (request) => {
    requests.push(request);
  });
  bind(o, fake);
  return { fake, o, transport, health, bus, requests, sources };
}

/** The page goes to the background and comes back; the binding arms one foreground incident. */
async function returnToForeground(hiddenMs = 1_000): Promise<void> {
  setVisibility('hidden');
  await vi.advanceTimersByTimeAsync(hiddenMs);
  setVisibility('visible');
  await vi.advanceTimersByTimeAsync(0);
}

function track<T>(promise: Promise<T>): { readonly promise: Promise<T>; settled(): boolean } {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  return { promise, settled: () => settled };
}

describe('the local-file PLAY clock check after a foreground return (real owners)', () => {
  it('checks and consumes the one foreground clock incident before starting a file source', async () => {
    const { fake, transport, bus, sources } = await openFile('paused');
    await returnToForeground();
    const before = fake.ops.length;

    // The PLAY samples the clock of the incident the return armed before it
    // starts the source, with no native call (the context is running).
    const first = track(transport.play(4));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS - 1);
    expect(first.settled()).toBe(false);
    expect(sources()).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await expect(first.promise).resolves.toBe(true);
    expect(sources()).toBe(1);

    // The healthy sample consumed that one incident: the next PLAY starts at
    // once, even on a frozen clock, because nothing is left to check.
    transport.pause(4, { showToast: false });
    fake.freezeClock();
    const second = transport.play(4);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(second).resolves.toBe(true);
    expect(sources()).toBe(2);

    expect(fake.ops.slice(before)).toEqual([]);
    expect(bus.needed).toEqual([]);
    expect(bus.rejoins).toEqual([]);
  });

  it('prepares a frozen foreground clock and retries only after its exact gesture token', async () => {
    const { fake, o, transport, bus, requests, sources } = await openFile('paused');
    const buffer = o.playerState.getCurrentAudioBuffer();
    await returnToForeground();
    fake.freezeClock();
    const before = fake.ops.length;

    const started = transport.play(5);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(started).resolves.toBe(false);

    // Two frozen samples: the owner parks the context with one native
    // suspend, and PLAY announces exactly one request carrying its restart.
    expect(fake.ops.slice(before)).toEqual(ONE_SUSPEND);
    expect(fake.state).toBe('suspended');
    expect(bus.needed).toEqual(['play:clock-stalled']);
    const request = requests[0]!;
    const attemptToken = request.playRequestAttemptToken!;
    expect(request.queueItemId).toBe(QUEUE_A);
    expect(attemptToken).toEqual(expect.any(Object));
    expect(request.isCurrent?.()).toBe(true);
    expect(sources()).toBe(0);
    expect(o.playerState.getPlayerNode()).toBeNull();
    // Nothing to confirm before the tap resumes the parked context.
    expect(request.confirmPlayRequestAttempt?.(attemptToken)).toBe(false);

    // The dialog's tap. Its production caller is app.ts, which unit tests
    // cannot load, so the row makes app.ts's call of the owner's tap entry
    // (Phase 7 7C-2) with the request the dialog shows and the request's
    // closure as its confirm, whose answers are recorded here. The entry
    // resumes the parked context inside the call; its rest, once the dialog
    // has closed, waits for that resume, probes the clock and confirms once.
    const confirm = vi.fn((token: object) => request.confirmPlayRequestAttempt!(token));
    const gesture = o.recovery.beginAudioOutputGestureRecovery(
      { intent: 'retry-failed-play', playRequestAttemptToken: attemptToken },
      {
        isCurrent: () => true,
        signal: new AbortController().signal,
        confirm,
        unhealthy: () => undefined,
      },
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.ops.slice(before)).toEqual([
      ...ONE_SUSPEND,
      'resume()',
      'statechange:running',
      'resume:resolved',
    ]);
    // The owner's clock probe after the tap passes on a clock that runs
    // again, and a wrong token confirms nothing.
    fake.runClock();

    expect(request.confirmPlayRequestAttempt?.({})).toBe(false);
    const finished = gesture!.finish();
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(finished).resolves.toEqual({ kind: 'recovered', rejoinEmitted: false });
    expect(confirm.mock.results.map((result) => result.value)).toEqual([true]);
    expect(request.confirmPlayRequestAttempt?.(attemptToken)).toBe(false);
    expect(request.isCurrent?.()).toBe(true);

    const retry = request.retry!();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(retry).resolves.toBe(true);
    expect(sources()).toBe(1);
    expect(o.playerState.getPlayerNode()?.buffer).toBe(buffer);
    await expect(request.retry!()).resolves.toBe(false);
    expect(sources()).toBe(1);

    // One suspend, one resume, one request, no rejoin.
    expect(fake.ops.slice(before)).toEqual([
      ...ONE_SUSPEND,
      'resume()',
      'statechange:running',
      'resume:resolved',
    ]);
    expect(bus.needed).toEqual(['play:clock-stalled']);
    expect(bus.rejoins).toEqual([]);
  });

  it('announces again when the next PLAY meets a clock still frozen after a notice no dialog took (F-2501)', async () => {
    const { fake, o, transport, bus, requests, sources } = await openFile('paused');
    await returnToForeground();
    fake.freezeClock();
    const before = fake.ops.length;

    // The first PLAY parks the context and announces its one request. Nothing
    // takes its restart in this row: the notice never becomes a dialog (in
    // the app: the page hidden when it came, the PLAY replaced, a forced
    // update pending).
    const first = transport.play(5);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(first).resolves.toBe(false);
    expect(fake.ops.slice(before)).toEqual(ONE_SUSPEND);
    expect(bus.needed).toEqual(['play:clock-stalled']);

    // The next PLAY: its ensureRunning wakes the parked context, its clock
    // check finds the clock still frozen, and the owner parks the context
    // again for a new restart, which this PLAY announces. Before F-2501
    // this PLAY stopped with no notice, and so did every PLAY after it.
    const second = transport.play(5);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(second).resolves.toBe(false);
    const parkedAgain = [
      ...ONE_SUSPEND,
      'resume()',
      'statechange:running',
      'resume:resolved',
      ...ONE_SUSPEND,
    ];
    expect(fake.ops.slice(before)).toEqual(parkedAgain);
    expect(fake.state).toBe('suspended');
    expect(sources()).toBe(0);
    expect(bus.needed).toEqual(['play:clock-stalled', 'play:clock-stalled']);
    const request = requests[1]!;
    const attemptToken = request.playRequestAttemptToken!;
    expect(attemptToken).not.toBe(requests[0]!.playRequestAttemptToken);
    expect(requests[0]!.isCurrent?.()).toBe(false);
    expect(request.isCurrent?.()).toBe(true);

    // That request's dialog takes its restart, and its tap recovers on a
    // clock that runs again (app.ts's calls, made here as in the row above).
    o.context.claimPlayRequestAttemptForDialog(attemptToken);
    const gesture = o.recovery.beginAudioOutputGestureRecovery(
      { intent: 'retry-failed-play', playRequestAttemptToken: attemptToken },
      {
        isCurrent: () => true,
        signal: new AbortController().signal,
        confirm: (token: object) => request.confirmPlayRequestAttempt!(token),
        unhealthy: () => undefined,
      },
    );
    await vi.advanceTimersByTimeAsync(0);
    fake.runClock();
    const finished = gesture!.finish();
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(finished).resolves.toEqual({ kind: 'recovered', rejoinEmitted: false });

    const retry = request.retry!();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(retry).resolves.toBe(true);
    expect(sources()).toBe(1);
    expect(fake.ops.slice(before)).toEqual([
      ...parkedAgain,
      'resume()',
      'statechange:running',
      'resume:resolved',
    ]);
    expect(bus.needed).toEqual(['play:clock-stalled', 'play:clock-stalled']);
    expect(bus.rejoins).toEqual([]);
  });

  it('does not block PLAY on an inconclusive foreground clock sample', async () => {
    const { fake, transport, bus, sources } = await openFile('paused');
    await returnToForeground();
    const before = fake.ops.length;

    // An early timer: the sample's timeout fires while the wall clock has not
    // moved, which proves nothing about the native clock (context.ts).
    const wall = vi.spyOn(performance, 'now').mockReturnValue(performance.now());
    const first = track(transport.play(6));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS - 1);
    expect(first.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(first.promise).resolves.toBe(true);
    wall.mockRestore();
    expect(sources()).toBe(1);
    expect(fake.ops.slice(before)).toEqual([]);
    expect(bus.needed).toEqual([]);

    // The incident was kept for a later PLAY: with conclusive samples, the
    // next PLAY checks it and finds the frozen clock.
    transport.pause(6, { showToast: false });
    fake.freezeClock();
    const second = transport.play(6);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(second).resolves.toBe(false);
    expect(sources()).toBe(1);
    expect(fake.ops.slice(before)).toEqual(ONE_SUSPEND);
    expect(bus.needed).toEqual(['play:clock-stalled']);
    expect(bus.rejoins).toEqual([]);
  });
});

/** The synthetic PRO room the hidden rows play in. */
const PRO_ROOM_CODE = '123456';

/** The open file's room becomes a PRO room, as the PRO runtime's authority projection sets it. */
function enterProRoom(o: Owners): void {
  o.setState('room.context', {
    kind: 'pro',
    roomId: PRO_ROOM_CODE,
    role: 'member',
    coordinatorId: null,
    epoch: 1,
    snapshotRevision: 4,
    capabilities: [],
  });
}

/**
 * A server COMMIT that plays the open file from `positionSeconds`, through
 * transport's PRO entry, the one every server-committed PRO start reaches
 * (a PLAY, a seek, the restart after a re-entry, a reconcile or a Sync).
 */
async function commitProPlay(
  transport: FileRoom['transport'],
  positionSeconds: number,
): Promise<boolean> {
  const { createProPlaybackAuthorityToken } =
    await import('../../pro-room/playback-authority-hooks.ts');
  return transport.applyProPlaybackFileCommit({
    authority: createProPlaybackAuthorityToken({
      roomId: PRO_ROOM_CODE,
      roomEpoch: 1,
      basePlaybackRevision: 4,
      transitionId: null,
    }),
    committedPlaybackRevision: 5,
    queueItemId: QUEUE_A,
    state: 'playing',
    positionSeconds,
    scheduleDelayMs: 0,
    timingMode: 'scheduled-control',
    isCurrent: () => true,
  });
}

/** The synthetic Standard room the hidden host rows play in. */
const STANDARD_ROOM_CODE = '654321';

/**
 * The open file's session becomes a Standard room this device hosts. stageFile
 * already started the session; the room context stays the idle projection,
 * as production leaves it in a Standard room.
 */
function enterStandardHost(o: Owners): void {
  o.setState('network.appRole', 'host');
  o.setState('network.sessionCode', STANDARD_ROOM_CODE);
}

/** The room PLAY frames transport has broadcast, in order. */
function playFrames(): Array<Record<string, unknown>> {
  return mocks.broadcast.mock.calls
    .map((call) => call[0] as Record<string, unknown>)
    .filter((frame) => frame.type === MSG.PLAY);
}

/**
 * The Standard host's start-and-publish primitive: the one its natural
 * advance, repeat-one, a seek, a toggle, a skip and the lock-screen controls
 * reach (RO-06).
 */
function startHostFile(
  transport: FileRoom['transport'],
  time: number,
  context = 'hidden next track',
): Promise<boolean> {
  return transport.startHostFileAndBroadcastPlay({ time, queueItemId: QUEUE_A, context });
}

/** How long a call or an alarm keeps the context out of running. */
const CALL_MS = 3_000;

/** The op log of callWhileHidden: the OS's two state changes, with no native call. */
const CALL_OPS = ['os:interrupted', 'statechange:interrupted', 'os:running', 'statechange:running'];

/**
 * A call or an alarm while the page is hidden: the OS interrupts the context
 * for CALL_MS, so its clock loses that time, then resumes it.
 */
async function callWhileHidden(fake: FakeNativeAudioContext): Promise<void> {
  fake.transition('interrupted');
  await vi.advanceTimersByTimeAsync(CALL_MS);
  fake.transition('running');
}

// Owner decision 2026-12-01 (App 9.0.850): a phone with its screen off keeps
// following a PRO room when its audio kept running, and since App 9.0.851
// (owner request 2026-12-02) a Standard room too. Transport marks the room
// starts for the owner's hidden-start rule: the server-committed PRO start,
// and the Standard host's start while it owns the canonical timeline. A PLAY
// with no policy still stops while the page is hidden. Since App 9.0.851
// (owner answer 2026-12-02) a room start a full window after the context
// resumed from a call or an alarm while hidden goes on too.
describe('a local-file start while the page is hidden, over the real transport (App 9.0.850; Standard rooms 9.0.851)', () => {
  it('a PRO server COMMIT starts its file source on a clock that kept running, with no notice and no native call', async () => {
    const { fake, o, transport, bus, requests, sources } = await openFile('paused');
    enterProRoom(o);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(60_000);
    const incident = o.context.getPendingForegroundAudioContextClockHealthCheck()?.token;
    expect(incident).toEqual(expect.any(Object));
    const before = fake.ops.length;

    const applied = commitProPlay(transport, 30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(applied).resolves.toBe(true);
    expect(sources()).toBe(1);
    expect(o.getState('playback.activity')).toBe('playing');
    // The visible return still samples the incident the hidden edge armed.
    expect(o.context.getPendingForegroundAudioContextClockHealthCheck()?.token).toBe(incident);
    expect(fake.ops.slice(before)).toEqual([]);
    expect(requests).toEqual([]);
    expect(bus.rejoins).toEqual([]);
  });

  it('a PLAY with no hidden policy (playback outside a room, a manual offset replay) still stops while hidden, with no notice', async () => {
    const { fake, transport, bus, requests, sources } = await openFile('paused');
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(60_000);
    const before = fake.ops.length;

    const started = transport.play(30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(started).resolves.toBe(false);
    expect(sources()).toBe(0);
    expect(fake.ops.slice(before)).toEqual([]);
    expect(requests).toEqual([]);
    expect(bus.rejoins).toEqual([]);
  });

  it('a PRO server COMMIT queued behind a PLAY that holds the play lock keeps its hidden start', async () => {
    const { fake, o, transport, requests, sources } = await openFile('paused');
    enterProRoom(o);
    await returnToForeground();
    const before = fake.ops.length;

    // A PLAY samples the foreground clock and holds the play lock meanwhile.
    const first = track(transport.play(4));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    // The screen goes off: the hidden edge replaces the incident that PLAY
    // samples, and the room's COMMIT arrives while the lock is still held.
    setVisibility('hidden');
    const committed = commitProPlay(transport, 30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(committed).resolves.toBe(false);
    expect(sources()).toBe(0);

    // The first PLAY stops on its replaced incident; the queued COMMIT then
    // plays while hidden on the clock that kept running.
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(first.promise).resolves.toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(sources()).toBe(1);
    expect(o.getState('playback.activity')).toBe('playing');
    expect(fake.ops.slice(before)).toEqual([]);
    expect(requests).toEqual([]);
  });

  it('a PRO server COMMIT on a clock that froze while hidden stops with no notice', async () => {
    const { fake, o, transport, bus, requests, sources } = await openFile('paused');
    enterProRoom(o);
    setVisibility('hidden');
    fake.freezeClock();
    await vi.advanceTimersByTimeAsync(1_000);
    const before = fake.ops.length;

    const applied = commitProPlay(transport, 30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(applied).resolves.toBe(false);
    expect(sources()).toBe(0);
    expect(fake.ops.slice(before)).toEqual([]);
    expect(requests).toEqual([]);
    expect(bus.rejoins).toEqual([]);
  });

  it('two PRO server COMMITs while hidden, each after a loss under the tolerance, both start their source, and the visible return asks no rejoin', async () => {
    const { fake, o, transport, health, bus, requests, sources } = await openFile('paused');
    enterProRoom(o);
    setVisibility('hidden');
    /** Twenty seconds in a pocket, 200 ms of them lost (a route change). */
    const pocket = async (): Promise<void> => {
      await vi.advanceTimersByTimeAsync(10_000);
      fake.freezeClock();
      await vi.advanceTimersByTimeAsync(200);
      fake.runClock();
      await vi.advanceTimersByTimeAsync(10_000);
    };
    await pocket();
    const before = fake.ops.length;

    const first = commitProPlay(transport, 30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(first).resolves.toBe(true);
    expect(sources()).toBe(1);

    // 400 ms lost since the hidden edge, past the tolerance; 200 ms since the
    // first start, which the second one's check measures from.
    await pocket();
    const second = commitProPlay(transport, 51);
    await vi.advanceTimersByTimeAsync(0);
    await expect(second).resolves.toBe(true);
    expect(sources()).toBe(2);
    expect(o.getState('playback.activity')).toBe('playing');

    // The screen comes on. The inspection measures the output the second
    // start began, which kept its continuity: no rejoin.
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    const inspection = track(health.inspectBackgroundFileOutput());
    await vi.advanceTimersByTimeAsync(2 * AUDIO_CLOCK_SAMPLE_MS);
    await expect(inspection.promise).resolves.toEqual({
      status: 'healthy',
      reason: 'healthy',
      rejoinRequired: false,
      rejoinEmitted: false,
      isCurrent: expect.any(Function),
      isPlaybackCurrent: expect.any(Function),
    });
    expect(fake.ops.slice(before)).toEqual([]);
    expect(requests).toEqual([]);
    expect(bus.rejoins).toEqual([]);
  });

  it('a PRO server COMMIT a full window after a call the context resumed from while hidden starts its file source at once, with no notice and no native call (App 9.0.851)', async () => {
    const { fake, o, transport, bus, requests, sources } = await openFile('paused');
    enterProRoom(o);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(60_000);
    const before = fake.ops.length;
    // The call loses three seconds of audio time, far past what a start's
    // check allows since the hidden edge; the clock then runs again.
    await callWhileHidden(fake);
    await vi.advanceTimersByTimeAsync(AUDIO_HIDDEN_START_MIN_WINDOW_MS);

    const applied = commitProPlay(transport, 30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(applied).resolves.toBe(true);
    expect(sources()).toBe(1);
    expect(o.getState('playback.activity')).toBe('playing');
    expect(fake.ops.slice(before)).toEqual(CALL_OPS);
    expect(requests).toEqual([]);
    expect(bus.rejoins).toEqual([]);
  });

  it("a Standard host's start (the one its natural advance and lock-screen controls use) starts its file source while hidden on a clock that kept running, then publishes the room PLAY once, with no notice and no native call (App 9.0.851)", async () => {
    const { fake, o, transport, bus, requests, sources } = await openFile('paused');
    enterStandardHost(o);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(60_000);
    const incident = o.context.getPendingForegroundAudioContextClockHealthCheck()?.token;
    expect(incident).toEqual(expect.any(Object));
    const before = fake.ops.length;

    const started = startHostFile(transport, 30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(started).resolves.toBe(true);
    expect(sources()).toBe(1);
    expect(o.getState('playback.activity')).toBe('playing');
    // PLAY goes out only after the host's own source started, and once.
    expect(playFrames()).toEqual([
      expect.objectContaining({
        type: MSG.PLAY,
        time: 30,
        queueItemId: QUEUE_A,
        hostStartAt: expect.any(Number),
      }),
    ]);
    // The visible return still samples the incident the hidden edge armed.
    expect(o.context.getPendingForegroundAudioContextClockHealthCheck()?.token).toBe(incident);
    expect(fake.ops.slice(before)).toEqual([]);
    expect(requests).toEqual([]);
    expect(bus.rejoins).toEqual([]);
  });

  it("a Standard host's start on a clock that froze while hidden stops and publishes nothing; once the clock runs a full window again, the next start goes and publishes (App 9.0.851)", async () => {
    const { fake, o, transport, requests, sources } = await openFile('paused');
    enterStandardHost(o);
    setVisibility('hidden');
    const before = fake.ops.length;
    fake.freezeClock();
    await vi.advanceTimersByTimeAsync(AUDIO_HIDDEN_START_MIN_WINDOW_MS);

    const first = startHostFile(transport, 30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(first).resolves.toBe(false);
    expect(sources()).toBe(0);
    expect(playFrames()).toEqual([]);
    expect(requests).toEqual([]);

    // The clock runs again. The refusal measured a full window, so the next
    // start measures from it, and a full window later finds the clock kept up.
    fake.runClock();
    await vi.advanceTimersByTimeAsync(AUDIO_HIDDEN_START_MIN_WINDOW_MS);
    const second = startHostFile(transport, 30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(second).resolves.toBe(true);
    expect(sources()).toBe(1);
    expect(playFrames()).toHaveLength(1);
    expect(fake.ops.slice(before)).toEqual([]);
    expect(requests).toEqual([]);
  });

  it('two Standard host starts while hidden, each after a loss under the tolerance, both start and publish, and the visible return asks no rejoin (App 9.0.851)', async () => {
    const { fake, o, transport, health, bus, requests, sources } = await openFile('paused');
    enterStandardHost(o);
    setVisibility('hidden');
    /** Twenty seconds in a pocket, 200 ms of them lost (a route change). */
    const pocket = async (): Promise<void> => {
      await vi.advanceTimersByTimeAsync(10_000);
      fake.freezeClock();
      await vi.advanceTimersByTimeAsync(200);
      fake.runClock();
      await vi.advanceTimersByTimeAsync(10_000);
    };
    await pocket();
    const before = fake.ops.length;

    const first = startHostFile(transport, 30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(first).resolves.toBe(true);
    expect(sources()).toBe(1);
    expect(playFrames()).toHaveLength(1);

    // 400 ms lost since the hidden edge, past the tolerance; 200 ms since the
    // first start, which the second one's check measures from.
    await pocket();
    const second = startHostFile(transport, 51, 'hidden seek');
    await vi.advanceTimersByTimeAsync(0);
    await expect(second).resolves.toBe(true);
    expect(sources()).toBe(2);
    expect(playFrames()).toHaveLength(2);
    expect(o.getState('playback.activity')).toBe('playing');

    // The screen comes on. The inspection measures the output the second
    // start began, which kept its continuity: no rejoin.
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    const inspection = track(health.inspectBackgroundFileOutput());
    await vi.advanceTimersByTimeAsync(2 * AUDIO_CLOCK_SAMPLE_MS);
    await expect(inspection.promise).resolves.toEqual({
      status: 'healthy',
      reason: 'healthy',
      rejoinRequired: false,
      rejoinEmitted: false,
      isCurrent: expect.any(Function),
      isPlaybackCurrent: expect.any(Function),
    });
    expect(fake.ops.slice(before)).toEqual([]);
    expect(requests).toEqual([]);
    expect(bus.rejoins).toEqual([]);
  });

  it("a Standard host's start a full window after a call the context resumed from while hidden starts its file source and publishes the room PLAY once, with no notice and no native call (App 9.0.851)", async () => {
    const { fake, o, transport, bus, requests, sources } = await openFile('paused');
    enterStandardHost(o);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(60_000);
    const before = fake.ops.length;
    // The call loses three seconds of audio time, far past what a start's
    // check allows since the hidden edge; the clock then runs again. The
    // host's start (its next track, a lock-screen Next) is one attempt, and
    // nothing retries it before the screen comes on.
    await callWhileHidden(fake);
    await vi.advanceTimersByTimeAsync(AUDIO_HIDDEN_START_MIN_WINDOW_MS);

    const started = startHostFile(transport, 30);
    await vi.advanceTimersByTimeAsync(0);
    await expect(started).resolves.toBe(true);
    expect(sources()).toBe(1);
    expect(o.getState('playback.activity')).toBe('playing');
    expect(playFrames()).toEqual([
      expect.objectContaining({
        type: MSG.PLAY,
        time: 30,
        queueItemId: QUEUE_A,
        hostStartAt: expect.any(Number),
      }),
    ]);
    expect(fake.ops.slice(before)).toEqual(CALL_OPS);
    expect(requests).toEqual([]);
    expect(bus.rejoins).toEqual([]);
  });

  // The primitive's hidden policy follows owning the canonical timeline
  // (isActiveStandardRoomCoordinator), not the host role: the setup flow
  // before the Start tap and a PRO room's leftover projection both have the
  // host role and no Standard room session, as the keepalive's guard row
  // stages them too. stageFile started the session.
  it.each<{ readonly session: string; readonly stage: (o: Owners) => void }>([
    { session: 'with no room role', stage: () => undefined },
    {
      session: 'as a host before its Start tap',
      stage: (o) => {
        // The setup flow has the role and a Standard code before the session starts.
        o.setState('network.appRole', 'host');
        o.setState('network.sessionCode', STANDARD_ROOM_CODE);
        o.setState('setup.sessionStarted', false);
      },
    },
    {
      session: "in a PRO room's leftover projection",
      stage: (o) => {
        // After the PRO runtime reset its room context: the host side, a
        // started session and a PRO-shaped code until disconnect.
        o.setState('room.context', {
          kind: 'standard',
          roomId: null,
          role: 'idle',
          coordinatorId: null,
          epoch: 0,
          snapshotRevision: 0,
          capabilities: [],
        });
        o.setState('network.appRole', 'host');
        o.setState('network.sessionCode', '012345');
        o.setState('setup.sessionStarted', true);
      },
    },
  ])(
    'the same host-start primitive outside a room session ($session) still stops while hidden and publishes nothing',
    async ({ stage }) => {
      const { fake, o, transport, bus, requests, sources } = await openFile('paused');
      stage(o);
      setVisibility('hidden');
      const before = fake.ops.length;
      await vi.advanceTimersByTimeAsync(60_000);

      // A local start outside a room session reaches the same primitive.
      const started = startHostFile(transport, 30, 'local play toggle');
      await vi.advanceTimersByTimeAsync(0);
      await expect(started).resolves.toBe(false);
      expect(sources()).toBe(0);
      expect(playFrames()).toEqual([]);
      expect(requests).toEqual([]);
      expect(fake.ops.slice(before)).toEqual([]);
      expect(bus.rejoins).toEqual([]);
    },
  );
});

describe('the background output inspection beside these owners (real owners)', () => {
  it('requests gesture recovery for a frozen demo clock with one native suspend', async () => {
    const { fake, o, health, bus } = await openFile('playing');
    o.setState('demo.active', true);
    o.setState('demo.currentTrackIndex', 0);
    o.setState('playlist.currentQueueItemId', null);
    o.setState('files.current', null);
    fake.freezeClock();

    // One clock check (its two frozen samples), then the playback scope parks
    // the context once for the gesture; the caller (app.ts) publishes the
    // request.
    const inspection = track(health.inspectBackgroundFileOutput());
    await vi.advanceTimersByTimeAsync(2 * AUDIO_CLOCK_SAMPLE_MS - 1);
    expect(inspection.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(inspection.settled()).toBe(true);
    await expect(inspection.promise).resolves.toEqual({
      status: 'needs-gesture',
      reason: 'clock-stalled',
      rejoinRequired: false,
      rejoinEmitted: false,
      isCurrent: null,
      isPlaybackCurrent: null,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fake.ops).toEqual(ONE_SUSPEND);
    expect(bus.needed).toEqual([]);
    expect(bus.rejoins).toEqual([]);

    // That one attempt waits for the gesture: an outside resume of the parked
    // context, its clock running again, is parked again and announced rather
    // than taken as a recovery.
    fake.runClock();
    fake.transition('running');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fake.ops).toEqual([...ONE_SUSPEND, 'os:running', 'statechange:running', ...ONE_SUSPEND]);
    expect(fake.state).toBe('suspended');
    expect(bus.needed).toEqual(['background-resume:clock-stalled']);
    expect(bus.rejoins).toEqual([]);
  });

  it('defers without a native call while a dialog holds a play-request restart of the context', async () => {
    const { o, fake, transport, health, bus, requests } = await openFile('playing');
    await returnToForeground();
    fake.freezeClock();
    const play = transport.play(3);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(play).resolves.toBe(false);
    expect(fake.state).toBe('suspended');
    expect(o.context.claimPlayRequestAttemptForDialog(requests[0]!.playRequestAttemptToken!)).toBe(
      true,
    );
    const before = fake.ops.length;

    // It answers at once, without a clock sample.
    const inspection = track(health.inspectBackgroundFileOutput());
    await vi.advanceTimersByTimeAsync(0);
    expect(inspection.settled()).toBe(true);
    await expect(inspection.promise).resolves.toEqual(STALE);
    await vi.advanceTimersByTimeAsync(1_000);

    // No resume of the parked context, no clock check, no second suspend,
    // and the restart and its request stay current for their tap.
    expect(fake.ops.slice(before)).toEqual([]);
    expect(fake.state).toBe('suspended');
    expect(requests[0]?.isCurrent?.()).toBe(true);
    expect(bus.needed).toEqual(['play:clock-stalled']);
    expect(bus.rejoins).toEqual([]);

    // Nor did it arm a playback-scope attempt of its own on that context:
    // when the OS resumes it, the restart alone parks it again, and no
    // second owner asks for a gesture.
    fake.transition('running');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fake.ops.slice(before)).toEqual(['os:running', 'statechange:running', ...ONE_SUSPEND]);
    expect(bus.needed).toEqual(['play:clock-stalled']);
    expect(bus.rejoins).toEqual([]);
  });

  it('defers entirely to a semantic recovery that already owns the incident', async () => {
    const { fake, health, bus } = await openFile('playing');
    fake.planResume({ outcome: 'reject' });
    fake.transition('suspended');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fake.state).toBe('suspended');
    expect(bus.needed).toEqual(['background-resume:context-not-running']);
    expect(bus.neededEvents[0]?.isCurrent?.()).toBe(true);

    // It answers at once, without a clock sample.
    const inspection = track(health.inspectBackgroundFileOutput());
    await vi.advanceTimersByTimeAsync(0);
    expect(inspection.settled()).toBe(true);
    await expect(inspection.promise).resolves.toEqual(STALE);
    await vi.advanceTimersByTimeAsync(1_000);

    // The inspection left the attempt to its owner: when the OS resumes the
    // context, the owner verifies the clock and publishes the one rejoin.
    fake.transition('running');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fake.ops).toEqual([
      'os:suspended',
      'statechange:suspended',
      'resume()',
      'resume:rejected',
      'os:running',
      'statechange:running',
    ]);
    expect(bus.rejoins).toEqual(['audio-context-recovered']);
    expect(bus.needed).toEqual(['background-resume:context-not-running']);
    expect(bus.neededEvents[0]?.isCurrent?.()).toBe(false);
  });

  it('does not adopt a semantic recovery that appears during its foreground probe', async () => {
    const { fake, health, bus } = await openFile('playing');

    const inspection = track(health.inspectBackgroundFileOutput());
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    // An OS interruption inside the inspection's clock sample; the playback
    // scope resumes it at once and verifies the clock itself.
    fake.transition('suspended');
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2 - 1);
    expect(inspection.settled()).toBe(false);
    // One sample: the inspection ends while the owner's own check still runs.
    await vi.advanceTimersByTimeAsync(1);
    expect(inspection.settled()).toBe(true);
    await expect(inspection.promise).resolves.toEqual(STALE);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(fake.ops).toEqual([
      'os:suspended',
      'statechange:suspended',
      'resume()',
      'statechange:running',
      'resume:resolved',
    ]);
    expect(bus.rejoins).toEqual(['audio-context-recovered']);
    expect(bus.needed).toEqual([]);
  });

  it('consumes one pre-armed foreground incident without requesting a healthy rejoin', async () => {
    const { fake, transport, health, bus, sources } = await openFile('paused');
    const started = transport.play(3);
    await vi.advanceTimersByTimeAsync(0);
    await expect(started).resolves.toBe(true);
    // Ten seconds away with the clock running all the while.
    await returnToForeground(10_000);

    // One clock sample.
    const inspection = track(health.inspectBackgroundFileOutput());
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS - 1);
    expect(inspection.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(inspection.settled()).toBe(true);
    await expect(inspection.promise).resolves.toEqual({
      status: 'healthy',
      reason: 'healthy',
      rejoinRequired: false,
      rejoinEmitted: false,
      isCurrent: expect.any(Function),
      isPlaybackCurrent: expect.any(Function),
    });

    // The inspection consumed the incident: the next PLAY starts at once,
    // even on a frozen clock, because nothing is left to check.
    transport.pause(3, { showToast: false });
    fake.freezeClock();
    const again = transport.play(3);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(again).resolves.toBe(true);
    expect(sources()).toBe(2);
    expect(fake.ops).toEqual([]);
    expect(bus.needed).toEqual([]);
    expect(bus.rejoins).toEqual([]);
  });

  /** A file that plays, back after ten seconds away, with its return's inspection half a sample in. */
  async function returnInspectionUnderWay() {
    const room = await openFile('paused');
    enterStandardHost(room.o);
    const started = room.transport.play(3);
    await vi.advanceTimersByTimeAsync(0);
    await expect(started).resolves.toBe(true);
    await returnToForeground(10_000);
    const inspection = track(room.health.inspectBackgroundFileOutput());
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    return { ...room, inspection };
  }

  it('leaves its incident to the next track that starts inside its sample, which then plays', async () => {
    const { fake, o, transport, inspection, requests, sources } = await returnInspectionUnderWay();
    stageFile(o, QUEUE_B);
    const next = transport.startHostFileAndBroadcastPlay({
      time: 0,
      queueItemId: QUEUE_B,
      context: 'next track after a return',
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(inspection.promise).resolves.toEqual(STALE);
    await expect(next).resolves.toBe(true);
    expect(sources()).toBe(2);
    expect(playFrames()).toEqual([expect.objectContaining({ queueItemId: QUEUE_B })]);
    expect(requests).toEqual([]);
    expect(fake.ops).toEqual([]);

    // That start's own healthy sample settled the incident.
    expect(o.context.getPendingForegroundAudioContextClockHealthCheck()).toBeNull();
  });

  it('answers for a start of the same file inside its sample (a seek, the track again)', async () => {
    const { fake, transport, inspection, requests, sources } = await returnInspectionUnderWay();
    const seek = startHostFile(transport, 40, 'seek after a return');
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(inspection.promise).resolves.toMatchObject({ status: 'healthy' });
    await expect(seek).resolves.toBe(true);
    expect(sources()).toBe(2);
    expect(playFrames()).toEqual([expect.objectContaining({ time: 40 })]);
    expect(requests).toEqual([]);
    expect(fake.ops).toEqual([]);
  });

  it('leaves a frozen clock to the check of the next track that starts inside its sample', async () => {
    const { fake, o, transport, inspection, bus, sources } = await returnInspectionUnderWay();
    fake.freezeClock();
    stageFile(o, QUEUE_B);
    const next = transport.play(0);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(inspection.promise).resolves.toEqual(STALE);
    await expect(next).resolves.toBe(false);
    expect(sources()).toBe(1);
    expect(fake.ops).toEqual(ONE_SUSPEND);
    expect(bus.needed).toEqual(['play:clock-stalled']);
  });

  it('starts nothing on a page that was hidden after it proved the clock', async () => {
    const { transport, inspection, sources } = await returnInspectionUnderWay();
    const seek = transport.play(40);
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    await expect(inspection.promise).resolves.toMatchObject({ status: 'healthy' });
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(seek).resolves.toBe(false);
    expect(sources()).toBe(1);
  });

  it('drops its clock sample when a newer foreground incident replaces the one it checks', async () => {
    const { fake, transport, health, bus, sources } = await openFile('paused');
    const started = transport.play(3);
    await vi.advanceTimersByTimeAsync(0);
    await expect(started).resolves.toBe(true);
    await returnToForeground(10_000);

    // The page is hidden and visible again inside the inspection's clock
    // sample: the binding arms a newer incident, so the sample no longer
    // speaks for the incident the inspection read, even on a running clock.
    const inspection = health.inspectBackgroundFileOutput();
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(10);
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(inspection).resolves.toEqual(STALE);
    expect(fake.ops).toEqual([]);

    // The newer incident is left to the next PLAY, which finds the frozen
    // clock: one native suspend and one request.
    transport.pause(3, { showToast: false });
    fake.freezeClock();
    const again = transport.play(3);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(again).resolves.toBe(false);
    expect(sources()).toBe(1);
    expect(fake.ops).toEqual(ONE_SUSPEND);
    expect(bus.needed).toEqual(['play:clock-stalled']);
    expect(bus.rejoins).toEqual([]);
  });
});

describe("a playback-scope attempt dropped before its return's clock check ends (real owners)", () => {
  /** A file that plays, interrupted while hidden, back with the owner's own check under way. */
  async function returnCheckUnderWay() {
    const room = await openFile('paused');
    enterStandardHost(room.o);
    const started = room.transport.play(3);
    await vi.advanceTimersByTimeAsync(0);
    await expect(started).resolves.toBe(true);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(1_000);
    room.fake.transition('interrupted');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(room.fake.state).toBe('running');
    setVisibility('visible');
    // The attempt took the return's incident over.
    expect(room.o.context.getPendingForegroundAudioContextClockHealthCheck()).toBeNull();
    return room;
  }

  it('a pause inside the check leaves a frozen clock to the next PLAY', async () => {
    const { fake, transport, requests, bus, sources } = await returnCheckUnderWay();
    fake.freezeClock();
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    transport.pause(4, { showToast: false });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(requests).toEqual([]);

    const again = transport.play(4);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(again).resolves.toBe(false);
    expect(bus.needed).toEqual(['play:clock-stalled']);
    expect(sources()).toBe(1);
  });

  it('a pause of the demo inside the check leaves a frozen clock to the next PLAY', async () => {
    const { fake, o, transport, bus } = await openFile('playing');
    o.setState('demo.active', true);
    o.setState('demo.currentTrackIndex', 0);
    o.setState('playlist.currentQueueItemId', null);
    o.setState('files.current', null);
    setVisibility('hidden');
    fake.transition('interrupted');
    await vi.advanceTimersByTimeAsync(1_000);
    setVisibility('visible');
    fake.freezeClock();
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    transport.pause(4, { showToast: false });
    await vi.advanceTimersByTimeAsync(1_000);

    const again = transport.play(4);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(again).resolves.toBe(false);
    expect(bus.needed).toEqual(['play:clock-stalled']);
  });

  it('a pause while the frozen clock is parked leaves it to the next PLAY', async () => {
    const { fake, transport, bus, sources } = await returnCheckUnderWay();
    fake.freezeClock();
    fake.planSuspend({ latencyMs: 300 });
    await vi.advanceTimersByTimeAsync(2 * AUDIO_CLOCK_SAMPLE_MS + 50);
    expect(fake.ops.at(-1)).toBe('suspend()');
    transport.pause(4, { showToast: false });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bus.needed).toEqual([]);

    const again = transport.play(4);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(again).resolves.toBe(false);
    expect(bus.needed).toEqual(['play:clock-stalled']);
    expect(sources()).toBe(1);
  });

  it('another track inside the check has its own start check the frozen clock', async () => {
    const { fake, o, transport, bus, sources } = await returnCheckUnderWay();
    fake.freezeClock();
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    stageFile(o, QUEUE_B);
    const next = transport.play(0);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(next).resolves.toBe(false);
    expect(bus.needed).toEqual(['play:clock-stalled']);
    expect(sources()).toBe(1);
  });

  it('costs the next PLAY one sample on a clock that runs', async () => {
    const { transport, requests, sources } = await returnCheckUnderWay();
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    transport.pause(4, { showToast: false });
    await vi.advanceTimersByTimeAsync(1_000);
    const again = transport.play(4);
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(again).resolves.toBe(true);
    expect(sources()).toBe(2);
    expect(requests).toEqual([]);
  });

  it('a pause after the check passed costs the next PLAY nothing', async () => {
    const { o, transport, bus } = await returnCheckUnderWay();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bus.rejoins).toEqual(['audio-context-recovered']);
    transport.pause(4, { showToast: false });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(o.context.getPendingForegroundAudioContextClockHealthCheck()).toBeNull();
  });
});
