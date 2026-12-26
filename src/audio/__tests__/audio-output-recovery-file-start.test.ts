/**
 * @vitest-environment jsdom
 */
/**
 * RO-01 owner rows for a local-file PLAY's foreground clock check
 * (checkForegroundClockBeforeFileStart in context-recovery.ts, Phase 7 7C-3),
 * over the real owners and one FakeNativeAudioContext with no module mocks:
 * its answer for each probe reason, the currency it reads and when, and the
 * incident it consumes or keeps. A foreground incident is armed the way the
 * page arms one: the engine's binding and a hidden -> visible return. Since
 * App 9.0.850 (owner decision 2026-12-01) a server-committed PRO start may
 * start while the page is hidden on a clock that kept running; its rows are
 * the hidden-page describe below, and the rows of the recent window it
 * measures (a phone in a pocket for hours, and since App 9.0.851 a call the
 * context resumed from) the describe after it.
 * Transport's side (the notice, the retry, the `/debug sync` counts) is
 * pinned over the real transport in src/player/__tests__/
 * (output-recovery-transport-boundary, output-recovery-play-counts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIO_CLOCK_SAMPLE_MS,
  AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE,
  AUDIO_HIDDEN_START_MIN_WINDOW_MS,
  AUDIO_SUSPEND_PREPARE_DEADLINE_MS,
  BACKGROUND_FILE_OUTPUT_CONTINUITY_TOLERANCE_SECONDS,
} from '../context-protocol.ts';
import { FakeNativeAudioContext } from './__helpers__/fake-audio-context.ts';
import {
  bind,
  dialogTakesPlayRequest,
  foregroundIncident,
  loadOwners,
  setVisibility,
  setupOwnerTest,
  stageFile,
  teardownOwnerTest,
  type Owners,
} from './__helpers__/audio-output-owners.ts';

beforeEach(setupOwnerTest);
afterEach(teardownOwnerTest);

/** The native calls a frozen clock's restart makes to park the context. */
const ONE_SUSPEND = ['suspend()', 'statechange:suspended', 'suspend:resolved'];
const TWO_SAMPLES_MS = 2 * AUDIO_CLOCK_SAMPLE_MS;

interface Returned {
  readonly o: Owners;
  readonly fake: FakeNativeAudioContext;
}

/** Fresh owners bound to `fake`, back from the background with one foreground incident pending. */
async function returned(fake = new FakeNativeAudioContext()): Promise<Returned> {
  const o = await loadOwners(fake);
  bind(o, fake);
  setVisibility('hidden');
  await vi.advanceTimersByTimeAsync(1_000);
  setVisibility('visible');
  await vi.advanceTimersByTimeAsync(0);
  return { o, fake };
}

/** A PLAY whose currency reads are counted; `current` answers each read by its number. */
function playCaller(current: (read: number) => boolean = () => true): {
  readonly isCurrent: () => boolean;
  reads(): number;
} {
  let reads = 0;
  return {
    isCurrent: () => {
      reads += 1;
      return current(reads);
    },
    reads: () => reads,
  };
}

/**
 * A server-committed PRO start (its PLAY, a seek, the restart after a
 * re-entry) as transport asks for it since App 9.0.850: a PLAY caller that
 * may start while the page is hidden on a clock that kept running.
 */
function proCommitCaller(current: (read: number) => boolean = () => true): {
  readonly isCurrent: () => boolean;
  readonly hiddenStart: 'continuous-clock';
  reads(): number;
} {
  return { ...playCaller(current), hiddenStart: 'continuous-clock' };
}

/** Fresh owners bound to `fake`, hidden for `hiddenMs` with the incident the hidden edge armed. */
async function hiddenFor(
  hiddenMs: number,
  fake = new FakeNativeAudioContext(),
  whileHidden: (fake: FakeNativeAudioContext) => void = () => undefined,
): Promise<Returned> {
  const o = await loadOwners(fake);
  bind(o, fake);
  setVisibility('hidden');
  whileHidden(fake);
  await vi.advanceTimersByTimeAsync(hiddenMs);
  return { o, fake };
}

function track<T>(promise: Promise<T> | null): {
  readonly promise: Promise<T>;
  settled(): boolean;
} {
  if (!promise) throw new Error('no clock check started');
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

const MINUTE_MS = 60_000;
const TOLERANCE_MS = BACKGROUND_FILE_OUTPUT_CONTINUITY_TOLERANCE_SECONDS * 1_000;

/**
 * One server-committed PRO start's clock check while the page is hidden: the
 * kind of its answer, which comes at once (a hidden page takes no sample).
 */
async function hiddenStart(o: Owners): Promise<string> {
  const answer = track(o.recovery.checkForegroundClockBeforeFileStart(proCommitCaller()));
  await vi.advanceTimersByTimeAsync(0);
  expect(answer.settled()).toBe(true);
  return (await answer.promise).kind;
}

/**
 * The audio clock stops for `ms` while the wall clock runs on (a route
 * change, a render stall), then runs again.
 */
async function stall(fake: FakeNativeAudioContext, ms: number): Promise<void> {
  fake.freezeClock();
  await vi.advanceTimersByTimeAsync(ms);
  fake.runClock();
}

/** What the visible return's continuity test (output-health) would read now. */
function continuityGapSeconds(o: Owners): number | null {
  const check = o.context.getPendingForegroundAudioContextClockHealthCheck();
  return check ? check.getHiddenContinuityGapSeconds() : null;
}

/** How long a call or an alarm keeps the context out of running. */
const CALL_MS = 3_000;

/**
 * The OS takes the context out of running for `ms` (a call or an alarm
 * interrupts it, or a route change suspends it), so its clock stops, then
 * resumes it: a running statechange while the page stays hidden.
 */
async function outOfRunning(
  fake: FakeNativeAudioContext,
  ms: number,
  state: 'interrupted' | 'suspended' = 'interrupted',
): Promise<void> {
  fake.transition(state);
  await vi.advanceTimersByTimeAsync(ms);
  fake.transition('running');
}

/** The op log of outOfRunning: the OS's two state changes, with no native call. */
function outOfRunningOps(state: 'interrupted' | 'suspended' = 'interrupted'): string[] {
  return [`os:${state}`, `statechange:${state}`, 'os:running', 'statechange:running'];
}

describe("a local-file PLAY's foreground clock check (owner rows, real owners)", () => {
  it('answers null at once, reading nothing, when no foreground incident is pending', async () => {
    const fake = new FakeNativeAudioContext();
    const o = await loadOwners(fake);
    bind(o, fake);
    const play = playCaller();

    expect(o.recovery.checkForegroundClockBeforeFileStart(play)).toBeNull();
    expect(play.reads()).toBe(0);
    expect(fake.ops).toEqual([]);
  });

  it('proceeds on a healthy clock after one sample and consumes the incident', async () => {
    const { o, fake } = await returned();
    const before = fake.ops.length;
    const play = playCaller();

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(play));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS - 1);
    expect(answer.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(answer.promise).resolves.toEqual({ kind: 'proceed' });
    // The probe's three reads (its start, the sample's start and end), then one after it.
    expect(play.reads()).toBe(4);
    // Consumed: the next check answers null at once.
    expect(o.recovery.checkForegroundClockBeforeFileStart(playCaller())).toBeNull();
    expect(fake.ops.slice(before)).toEqual([]);
  });

  it('answers clock-stalled with the restart parked inside its window for a frozen clock', async () => {
    const { o, fake } = await returned();
    fake.freezeClock();
    const before = fake.ops.length;
    const play = playCaller();

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(play));
    await vi.advanceTimersByTimeAsync(TWO_SAMPLES_MS - 1);
    expect(answer.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const verdict = await answer.promise;
    expect(verdict).toEqual({
      kind: 'clock-stalled',
      preparation: {
        status: 'prepared',
        attemptToken: expect.any(Object),
        whenPrepared: expect.any(Promise),
        isCurrent: expect.any(Function),
      },
    });
    if (verdict.kind !== 'clock-stalled') throw new Error('no preparation');
    expect(verdict.preparation.isCurrent()).toBe(true);
    await expect(verdict.preparation.whenPrepared).resolves.toBe(true);
    expect(fake.ops.slice(before)).toEqual(ONE_SUSPEND);
  });

  it('answers clock-stalled with the restart still preparing when its window ends first', async () => {
    const { o, fake } = await returned();
    fake.freezeClock();
    fake.planSuspend({ latencyMs: AUDIO_SUSPEND_PREPARE_DEADLINE_MS + 100 });
    const before = fake.ops.length;

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(TWO_SAMPLES_MS + AUDIO_SUSPEND_PREPARE_DEADLINE_MS - 1);
    expect(answer.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const verdict = await answer.promise;
    expect(verdict).toMatchObject({ kind: 'clock-stalled', preparation: { status: 'preparing' } });
    if (verdict.kind !== 'clock-stalled') throw new Error('no preparation');
    const parked = track(verdict.preparation.whenPrepared);
    await vi.advanceTimersByTimeAsync(99);
    expect(parked.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(parked.promise).resolves.toBe(true);
    expect(fake.ops.slice(before)).toEqual(ONE_SUSPEND);
  });

  it('stops with no restart when the restart answers with no preparation', async () => {
    const { o, fake } = await returned();
    fake.freezeClock();
    fake.planSuspend({ latencyMs: 300 });

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(TWO_SAMPLES_MS + 100);
    expect(answer.settled()).toBe(false);
    // The context closes inside the restart's window: no attempt is left.
    await fake.close();
    await vi.advanceTimersByTimeAsync(AUDIO_SUSPEND_PREPARE_DEADLINE_MS);
    await expect(answer.promise).resolves.toEqual({ kind: 'abort' });
  });

  it("a restart no dialog took, woken by the next PLAY on a clock still frozen: that PLAY's check parks the context again and answers clock-stalled with a new restart (F-2501)", async () => {
    const { o, fake } = await returned();
    fake.freezeClock();

    // The first PLAY finds the clock frozen and parks the context. Its notice
    // never becomes a dialog (the page hidden when it came, the PLAY
    // replaced, a forced update pending), so nothing takes the restart.
    const first = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(TWO_SAMPLES_MS);
    const firstVerdict = await first.promise;
    if (firstVerdict.kind !== 'clock-stalled') throw new Error('no preparation');
    expect(fake.state).toBe('suspended');

    // The next PLAY: transport's ensureRunning wakes the parked context, and
    // the owner does not park a restart no dialog took again (Phase 7 7B-2).
    await o.context.ensureRunning();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.state).toBe('running');
    expect(firstVerdict.preparation.isCurrent()).toBe(true);
    const before = fake.ops.length;

    // Its clock check, on the clock still frozen. Before F-2501 the owner
    // answered with no preparation for its own woken restart, so this check
    // stopped with no notice, and so did the check of every PLAY after it.
    const second = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(TWO_SAMPLES_MS);
    const secondVerdict = await second.promise;
    expect(secondVerdict).toMatchObject({
      kind: 'clock-stalled',
      preparation: { status: 'prepared' },
    });
    if (secondVerdict.kind !== 'clock-stalled') throw new Error('no preparation');
    // A new restart for the same incident; the one no dialog took is over.
    expect(secondVerdict.preparation.attemptToken).not.toBe(firstVerdict.preparation.attemptToken);
    expect(firstVerdict.preparation.isCurrent()).toBe(false);
    expect(secondVerdict.preparation.isCurrent()).toBe(true);
    expect(fake.ops.slice(before)).toEqual(ONE_SUSPEND);
    expect(fake.state).toBe('suspended');
  });

  it("a restart a dialog has taken, woken with no statechange, stays its dialog's: the next PLAY's check stops and starts no new restart (F-2501 replaces only one no dialog took)", async () => {
    const { o, fake } = await returned();
    fake.freezeClock();

    const first = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(TWO_SAMPLES_MS);
    const firstVerdict = await first.promise;
    if (firstVerdict.kind !== 'clock-stalled') throw new Error('no preparation');
    // The recovery dialog shows this restart's request and takes it.
    dialogTakesPlayRequest(o, firstVerdict.preparation.attemptToken);

    // A second PLAY while that dialog is open: its ensureRunning wakes the
    // context and the platform reports no statechange (a WebKit order), so
    // the owner's re-park, which that event starts, has not run.
    fake.planResume({ statechange: 'silent' });
    const before = fake.ops.length;
    await o.context.ensureRunning();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.state).toBe('running');

    const second = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(TWO_SAMPLES_MS);
    // The open dialog keeps its restart: no new attempt and no second
    // suspend, and this PLAY stops with no notice, as it did before F-2501.
    await expect(second.promise).resolves.toEqual({ kind: 'abort' });
    expect(firstVerdict.preparation.isCurrent()).toBe(true);
    expect(fake.ops.slice(before)).toEqual(['resume()', 'state:running', 'resume:resolved']);
  });

  it('answers context-not-running when the context stops during the sample', async () => {
    const { o, fake } = await returned();
    const before = fake.ops.length;

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    fake.transition('suspended', { statechange: false });
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    await expect(answer.promise).resolves.toEqual({ kind: 'context-not-running' });
    expect(fake.ops.slice(before)).toEqual(['os:suspended', 'state:suspended']);
  });

  it('proceeds on an inconclusive sample and keeps the incident for a later check', async () => {
    const { o, fake } = await returned();
    const before = fake.ops.length;

    // An early timer: the sample's timeout fires while the wall clock has not
    // moved, which proves nothing about the native clock.
    const wall = vi.spyOn(performance, 'now').mockReturnValue(performance.now());
    const first = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(first.promise).resolves.toEqual({ kind: 'proceed' });
    wall.mockRestore();

    // Kept: the next check samples the same incident, then consumes it.
    const second = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(second.promise).resolves.toEqual({ kind: 'proceed' });
    expect(o.recovery.checkForegroundClockBeforeFileStart(playCaller())).toBeNull();
    expect(fake.ops.slice(before)).toEqual([]);
  });

  it('stops when a newer incident replaces the one it samples', async () => {
    const { o, fake } = await returned();
    const before = fake.ops.length;

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(10);
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(answer.promise).resolves.toEqual({ kind: 'abort' });
    expect(fake.ops.slice(before)).toEqual([]);
  });
});

// A hidden page cannot sample the clock. Until App 9.0.850 every local-file
// start stopped while hidden, so a phone with its screen off went silent at
// the next track the room committed and after a re-entry. Since then (owner
// decision 2026-12-01) a server-committed PRO start goes on when the context
// runs and its clock kept up with the wall clock since the hidden edge (or,
// in the describe after this one, the last check over a full window), within
// the background continuity tolerance, and keeps the incident for the visible
// return; every other answer stays as it was. Since App 9.0.851 (owner
// request 2026-12-02) a Standard room's starts pass the same policy, so only
// a caller without it stops.
describe('a local-file start while the page is hidden (owner rows, real owners; App 9.0.850)', () => {
  it('a PLAY with no hidden policy stops at once on a clock that kept running, and keeps the incident', async () => {
    // The hidden edge arms the incident; the check runs while the page stays hidden.
    const { o, fake } = await hiddenFor(1_000);
    const incident = foregroundIncident(o);
    expect(incident).not.toBeNull();

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(0);
    expect(answer.settled()).toBe(true);
    await expect(answer.promise).resolves.toEqual({ kind: 'abort' });
    expect(foregroundIncident(o)).toBe(incident);
    expect(fake.ops).toEqual([]);
  });

  it('a server-committed PRO start proceeds at once on a running clock that kept up since the hidden edge, and keeps the incident for the visible return', async () => {
    // A minute in a pocket with the output running.
    const { o, fake } = await hiddenFor(60_000);
    const incident = foregroundIncident(o);
    expect(incident).not.toBeNull();
    const play = proCommitCaller();

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(play));
    await vi.advanceTimersByTimeAsync(0);
    expect(answer.settled()).toBe(true);
    await expect(answer.promise).resolves.toEqual({ kind: 'proceed' });
    // The probe's one read (no sample while hidden), then one after it.
    expect(play.reads()).toBe(2);
    expect(foregroundIncident(o)).toBe(incident);
    expect(fake.ops).toEqual([]);

    // The visible return keeps that incident, and the next check samples and
    // consumes it.
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(foregroundIncident(o)).toBe(incident);
    const visible = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(visible.promise).resolves.toEqual({ kind: 'proceed' });
    expect(foregroundIncident(o)).toBeNull();
    expect(fake.ops).toEqual([]);
  });

  it('a server-committed PRO start stops on a clock that froze while hidden (a locked phone with no playback)', async () => {
    const { o, fake } = await hiddenFor(1_000, undefined, (context) => context.freezeClock());
    const incident = foregroundIncident(o);

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(proCommitCaller()));
    await vi.advanceTimersByTimeAsync(0);
    await expect(answer.promise).resolves.toEqual({ kind: 'abort' });
    expect(fake.state).toBe('running');
    expect(foregroundIncident(o)).toBe(incident);
    expect(fake.ops).toEqual([]);
  });

  it.each([
    { where: 'inside', marginMs: -10, kind: 'proceed' },
    { where: 'past', marginMs: 10, kind: 'abort' },
  ] as const)(
    'a server-committed PRO start right after the clock stopped at the hidden edge for just $where the continuity tolerance: $kind',
    async ({ marginMs, kind }) => {
      // The clock stops for a moment at the hidden edge (a route change).
      const { o, fake } = await hiddenFor(TOLERANCE_MS + marginMs, undefined, (context) =>
        context.freezeClock(),
      );
      fake.runClock();
      const incident = foregroundIncident(o);

      await expect(hiddenStart(o)).resolves.toBe(kind);
      expect(foregroundIncident(o)).toBe(incident);
      expect(fake.ops).toEqual([]);
    },
  );

  it('a later server-committed PRO start measures from the start the check let through: twenty more milliseconds lost still proceed', async () => {
    // The clock stops at the hidden edge for just inside the tolerance (a
    // route change), then runs on.
    const { o, fake } = await hiddenFor(TOLERANCE_MS - 10, undefined, (context) =>
      context.freezeClock(),
    );
    fake.runClock();
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(hiddenStart(o)).resolves.toBe('proceed');

    // Twenty more milliseconds behind the wall clock: past the tolerance
    // since the hidden edge, but not since the start the check let through.
    await stall(fake, 20);
    await expect(hiddenStart(o)).resolves.toBe('proceed');
    expect(foregroundIncident(o)).not.toBeNull();
    expect(fake.ops).toEqual([]);
  });

  it.each(['suspended', 'interrupted'] as const)(
    'a server-committed PRO start on a %s context does not start: context-not-running, with no resume',
    async (state) => {
      const { o, fake } = await hiddenFor(1_000);
      // The context stopped with no event the binding saw.
      fake.transition(state, { statechange: false });
      const before = fake.ops.length;

      const answer = track(o.recovery.checkForegroundClockBeforeFileStart(proCommitCaller()));
      await vi.advanceTimersByTimeAsync(0);
      await expect(answer.promise).resolves.toEqual({ kind: 'context-not-running' });
      expect(fake.ops.slice(before)).toEqual([]);
      expect(fake.state).toBe(state);
    },
  );

  it('a server-committed PRO start stops when its incident holds no hidden sample (armed while visible)', async () => {
    const fake = new FakeNativeAudioContext();
    const o = await loadOwners(fake);
    // An incident armed with no hidden boundary (the binding's visible
    // fallback, or a dialog's re-arm), then a hidden page the binding never saw.
    o.context.armForegroundAudioContextClockHealthCheck(fake.native);
    setVisibility('hidden', false);
    await vi.advanceTimersByTimeAsync(1_000);

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(proCommitCaller()));
    await vi.advanceTimersByTimeAsync(0);
    await expect(answer.promise).resolves.toEqual({ kind: 'abort' });
    expect(fake.ops).toEqual([]);
  });

  it('a server-committed PRO start that went stale during its check stops and keeps the incident', async () => {
    const { o, fake } = await hiddenFor(1_000);
    const incident = foregroundIncident(o);
    // Current through the probe's one read, stale from the next one.
    const play = proCommitCaller((read) => read <= 1);

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(play));
    await vi.advanceTimersByTimeAsync(0);
    await expect(answer.promise).resolves.toEqual({ kind: 'abort' });
    expect(play.reads()).toBe(2);
    expect(foregroundIncident(o)).toBe(incident);
    expect(fake.ops).toEqual([]);
  });
});

// The hidden start's check measures a recent window, not the whole time the
// screen was off: from the hidden edge, or from the last check over a window
// of at least AUDIO_HIDDEN_START_MIN_WINDOW_MS, whatever that check answered,
// with AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE of the window on top of the
// tolerance. Before, every loss of audio time since the hidden edge added up,
// and once the total passed the tolerance every later start stopped until
// the screen came on. A phone in a pocket for hours keeps starting tracks on
// a clock that runs; a frozen clock still never starts one. Since App 9.0.851
// (owner answer 2026-12-02) the window also starts again where the context
// resumes while hidden after an interruption that lost more than that budget
// (a call, an alarm), so the first start a full window after the resume goes
// on; before, it measured across the loss and stopped. A smaller loss leaves
// the window where it was, and the visible return still measures the loss.
// A room start is one rule for every caller that passes the policy: a
// server-committed PRO start (the caller these rows use) and a Standard
// room's starts.
describe("a hidden start's clock check over a recent window (owner rows, real owners; App 9.0.850)", () => {
  it('starts every track of an hour in a pocket when each track loses a little under the tolerance', async () => {
    const { o, fake } = await hiddenFor(0);
    const lostMs = TOLERANCE_MS - 50;

    const answers: string[] = [];
    for (let track = 0; track < 20; track += 1) {
      // Three minutes a track, some of it lost (a route change, render stalls).
      await vi.advanceTimersByTimeAsync(MINUTE_MS);
      await stall(fake, lostMs);
      await vi.advanceTimersByTimeAsync(2 * MINUTE_MS - lostMs);
      answers.push(await hiddenStart(o));
    }
    expect(answers).toEqual(Array<string>(20).fill('proceed'));
    expect(fake.ops).toEqual([]);
  });

  it('a step of the wall clock stops only the start that saw it, and the next start a reconcile later goes on', async () => {
    const { o, fake } = await hiddenFor(MINUTE_MS);
    await expect(hiddenStart(o)).resolves.toBe('proceed');
    await vi.advanceTimersByTimeAsync(MINUTE_MS);
    expect(continuityGapSeconds(o)).toBeCloseTo(0, 6);

    // Network time steps the wall clock two seconds forward; the audio clock
    // runs on.
    vi.setSystemTime(Date.now() + 2_000);
    await expect(hiddenStart(o)).resolves.toBe('abort');
    // The controller's catch-up right after it: too soon after a refusal to
    // prove anything about the clock.
    await expect(hiddenStart(o)).resolves.toBe('abort');
    // The visible return would still measure from the last start the check
    // let through, not from a refusal.
    expect(continuityGapSeconds(o)).toBeCloseTo(2, 3);

    // The reconcile on the next heartbeat.
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(hiddenStart(o)).resolves.toBe('proceed');
    expect(continuityGapSeconds(o)).toBeCloseTo(0, 6);
    expect(fake.ops).toEqual([]);
  });

  it('after a refusal the next start needs a full window: one sooner stops even on a clock that runs again, and one at it goes on', async () => {
    const { o, fake } = await hiddenFor(MINUTE_MS);
    // The audio clock loses three seconds (a long route change, or a call the
    // binding resumed from), then runs again.
    await stall(fake, 3_000);
    await expect(hiddenStart(o)).resolves.toBe('abort');

    await vi.advanceTimersByTimeAsync(AUDIO_HIDDEN_START_MIN_WINDOW_MS - 1);
    await expect(hiddenStart(o)).resolves.toBe('abort');
    await vi.advanceTimersByTimeAsync(1);
    await expect(hiddenStart(o)).resolves.toBe('proceed');
    expect(fake.ops).toEqual([]);
  });

  it('a clock that freezes after a start the check let through stops every later start: each reconcile, the next track and quick retries', async () => {
    const { o, fake } = await hiddenFor(3 * MINUTE_MS);
    await expect(hiddenStart(o)).resolves.toBe('proceed');
    fake.freezeClock();

    const answers: string[] = [];
    // Reconciles on heartbeats, a catch-up right after each refusal, the next
    // track's COMMIT and a retry a full window later.
    for (const waitMs of [
      15_000,
      50,
      15_000,
      300,
      15_000,
      3 * MINUTE_MS,
      100,
      AUDIO_HIDDEN_START_MIN_WINDOW_MS,
    ]) {
      await vi.advanceTimersByTimeAsync(waitMs);
      answers.push(await hiddenStart(o));
    }
    expect(answers).toEqual(Array<string>(8).fill('abort'));
    expect(fake.state).toBe('running');
    expect(fake.ops).toEqual([]);
  });

  it('a chain of quick starts on a frozen clock cannot slide the window forward', async () => {
    const { o, fake } = await hiddenFor(MINUTE_MS);
    await expect(hiddenStart(o)).resolves.toBe('proceed');
    fake.freezeClock();

    const answers: string[] = [];
    // A start every 100 ms for two and a half seconds.
    for (let start = 0; start < 25; start += 1) {
      await vi.advanceTimersByTimeAsync(100);
      answers.push(await hiddenStart(o));
    }
    // Within the tolerance of the last start the check let through (the
    // first two), then never again: the quick ones leave the window where it
    // was, and each full window on the frozen clock falls a whole window
    // behind.
    const withinTolerance = Math.floor(TOLERANCE_MS / 100);
    expect(withinTolerance).toBeGreaterThan(0);
    expect(answers).toEqual([
      ...Array<string>(withinTolerance).fill('proceed'),
      ...Array<string>(25 - withinTolerance).fill('abort'),
    ]);
    expect(fake.ops).toEqual([]);
  });

  it('a phone whose screen stays off for three hours on a clock 100 ppm slow starts every track, after a long pause too, and its visible return measures from the last start', async () => {
    const fake = new FakeNativeAudioContext();
    fake.setClockRate(1 - 100e-6);
    const { o } = await hiddenFor(0, fake);

    const answers: string[] = [];
    let elapsedMs = 0;
    for (let track = 0; elapsedMs < 180 * MINUTE_MS; track += 1) {
      // Tracks of three to five and a half minutes, a 30 ms render stall in
      // every third one.
      const lengthMs = (180 + ((track * 47) % 150)) * 1_000;
      const stalledMs = track % 3 === 1 ? 30 : 0;
      if (stalledMs > 0) await stall(fake, stalledMs);
      await vi.advanceTimersByTimeAsync(lengthMs - stalledMs);
      elapsedMs += lengthMs;
      // Once, the room pauses for fifty minutes and then plays on.
      if (track === 12) {
        await vi.advanceTimersByTimeAsync(50 * MINUTE_MS);
        elapsedMs += 50 * MINUTE_MS;
      }
      answers.push(`${Math.round(elapsedMs / MINUTE_MS)} min: ${await hiddenStart(o)}`);
    }
    expect(answers.length).toBeGreaterThan(25);
    expect(answers.filter((answer) => !answer.endsWith(': proceed'))).toEqual([]);

    // Two minutes into the last track the screen comes on: the continuity
    // test measures the output that last start began, not three hours of
    // drift.
    await vi.advanceTimersByTimeAsync(2 * MINUTE_MS);
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(continuityGapSeconds(o)).toBeLessThan(
      BACKGROUND_FILE_OUTPUT_CONTINUITY_TOLERANCE_SECONDS,
    );
    expect(fake.ops).toEqual([]);
  });

  it.each([
    { where: 'inside', marginMs: -50, kind: 'proceed' },
    { where: 'past', marginMs: 50, kind: 'abort' },
  ] as const)(
    'over an hour-long window the clock may fall behind by the tolerance plus the rate allowance of that window, and no more: a loss just $where it: $kind',
    async ({ marginMs, kind }) => {
      const windowMs = 60 * MINUTE_MS;
      const budgetMs = TOLERANCE_MS + windowMs * AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE;
      // An hour in step, then the clock stops just before the start.
      const { o, fake } = await hiddenFor(windowMs - (budgetMs + marginMs));
      await stall(fake, budgetMs + marginMs);

      await expect(hiddenStart(o)).resolves.toBe(kind);
      expect(fake.ops).toEqual([]);
    },
  );

  it.each([
    {
      when: 'a millisecond short of a full window',
      afterResumeMs: AUDIO_HIDDEN_START_MIN_WINDOW_MS - 1,
      kind: 'abort',
    },
    { when: 'a full window', afterResumeMs: AUDIO_HIDDEN_START_MIN_WINDOW_MS, kind: 'proceed' },
  ] as const)(
    'after a call while hidden (the context interrupted for three seconds, then running again) the window starts again at the resume: a room start $when after it: $kind (App 9.0.851)',
    async ({ afterResumeMs, kind }) => {
      const { o, fake } = await hiddenFor(MINUTE_MS);
      const incident = foregroundIncident(o);
      await outOfRunning(fake, CALL_MS);
      await vi.advanceTimersByTimeAsync(afterResumeMs);
      // The visible return would still measure the call's loss: the resume
      // moves the window a start measures, not the continuity test's sample.
      expect(continuityGapSeconds(o)).toBeCloseTo(CALL_MS / 1_000, 3);

      await expect(hiddenStart(o)).resolves.toBe(kind);
      expect(foregroundIncident(o)).toBe(incident);
      expect(fake.ops).toEqual(outOfRunningOps());
    },
  );

  it("the window starts again at the resume when the owner's own hidden resume of a playing file lands as the call ends: a room start a full window later goes on (App 9.0.851)", async () => {
    const { o, fake } = await hiddenFor(MINUTE_MS);
    stageFile(o);
    const incident = foregroundIncident(o);
    // The call interrupts the context of the playing file, and the owner
    // resumes it while hidden. That resume takes effect only when the call
    // ends: WebKit resumes an interrupted context only after the interruption.
    fake.planResume({ latencyMs: CALL_MS });
    fake.transition('interrupted');
    await vi.advanceTimersByTimeAsync(CALL_MS);
    expect(fake.state).toBe('running');
    await vi.advanceTimersByTimeAsync(AUDIO_HIDDEN_START_MIN_WINDOW_MS);

    await expect(hiddenStart(o)).resolves.toBe('proceed');
    expect(foregroundIncident(o)).toBe(incident);
    expect(fake.ops).toEqual([
      'os:interrupted',
      'statechange:interrupted',
      'resume()',
      'statechange:running',
      'resume:resolved',
    ]);
  });

  it('a context the OS resumes after a call on a clock that stays frozen never admits a room start: right after the resume, a full window after it, or later (App 9.0.851)', async () => {
    const { o, fake } = await hiddenFor(MINUTE_MS);
    // The call ends and the state says running again, but the clock does not move.
    fake.freezeClock();
    await outOfRunning(fake, CALL_MS);

    const answers: string[] = [];
    for (const waitMs of [
      0,
      AUDIO_HIDDEN_START_MIN_WINDOW_MS,
      AUDIO_HIDDEN_START_MIN_WINDOW_MS,
      15_000,
    ]) {
      await vi.advanceTimersByTimeAsync(waitMs);
      answers.push(await hiddenStart(o));
    }
    expect(answers).toEqual(Array<string>(4).fill('abort'));
    expect(fake.state).toBe('running');
    expect(fake.ops).toEqual(outOfRunningOps());
  });

  it('a suspension within the budget a start allows over its window leaves the window where it was, so it never delays a room start: one right after the resume goes on (App 9.0.851)', async () => {
    const windowMs = MINUTE_MS;
    const budgetMs = TOLERANCE_MS + windowMs * AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE;
    // A minute in step, then a route change suspends the context for just
    // under that budget, and the OS resumes it.
    const { o, fake } = await hiddenFor(windowMs - (budgetMs - 10));
    await outOfRunning(fake, budgetMs - 10, 'suspended');

    await expect(hiddenStart(o)).resolves.toBe('proceed');
    expect(fake.ops).toEqual(outOfRunningOps('suspended'));
  });

  it('a suspension just past the budget a start allows over its window starts the window again at the resume: a room start a full window after it goes on (App 9.0.851)', async () => {
    const windowMs = MINUTE_MS;
    const budgetMs = TOLERANCE_MS + windowMs * AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE;
    const { o, fake } = await hiddenFor(windowMs - (budgetMs + 10));
    await outOfRunning(fake, budgetMs + 10, 'suspended');
    await vi.advanceTimersByTimeAsync(AUDIO_HIDDEN_START_MIN_WINDOW_MS);

    await expect(hiddenStart(o)).resolves.toBe('proceed');
    expect(fake.ops).toEqual(outOfRunningOps('suspended'));
  });
});

describe("the currency a local-file PLAY's clock check reads (owner rows, real owners)", () => {
  it("reads the incident's currency before the caller's: none of the caller's once the incident is replaced", async () => {
    const { o } = await returned();
    const play = playCaller();

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(play));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS / 2);
    // The probe's first two reads, while the incident is current.
    expect(play.reads()).toBe(2);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(10);
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(answer.promise).resolves.toEqual({ kind: 'abort' });
    expect(play.reads()).toBe(2);
  });

  it("reads the caller's currency once more after the probe, and stops with the incident kept when it went stale", async () => {
    const { o } = await returned();
    // Current through the probe's three reads, stale from the next one.
    const play = playCaller((read) => read <= 3);

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(play));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(answer.promise).resolves.toEqual({ kind: 'abort' });
    expect(play.reads()).toBe(4);
    // Not consumed: the next check samples the incident again.
    const next = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(AUDIO_CLOCK_SAMPLE_MS);
    await expect(next.promise).resolves.toEqual({ kind: 'proceed' });
  });

  it('reads nothing once the restart is prepared: its preparation is the answer', async () => {
    const { o, fake } = await returned();
    fake.freezeClock();
    fake.planSuspend({ latencyMs: 100 });
    const play = playCaller();

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(play));
    await vi.advanceTimersByTimeAsync(TWO_SAMPLES_MS);
    // The probe's five reads (its start, each sample's start and end), then one after it.
    expect(play.reads()).toBe(6);
    expect(answer.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    await expect(answer.promise).resolves.toMatchObject({
      kind: 'clock-stalled',
      preparation: { status: 'prepared' },
    });
    expect(play.reads()).toBe(6);
  });
});

type Counters = typeof import('../output-recovery-counters.ts');

/** The two millisecond slots move with the fake clock; these rows read the others. */
const MILLISECOND_SLOTS = new Set(['CLOCK_WAIT_TOTAL_MS', 'CLOCK_WAIT_MAX_MS']);

/** Every `/debug sync` count slot that moved since `before`, by its name. */
function countChanges(c: Counters, before: readonly number[]): Record<string, number> {
  const now = c.readAudioRecoveryCounts()[0];
  const changes: Record<string, number> = {};
  for (const [name, slot] of Object.entries(c)) {
    if (typeof slot !== 'number' || !/^[A-Z_]+$/u.test(name)) continue;
    if (name.startsWith('AUDIO_RECOVERY_') || MILLISECOND_SLOTS.has(name)) continue;
    const delta = now[slot]! - before[slot]!;
    if (delta !== 0) changes[name] = delta;
  }
  return changes;
}

// RO-01 allowed requesters: only output-health's background check asks the
// probe to resume a context first. This check samples the clock through the
// owner's probe that resumes nothing, the one the recovery dialog's check
// after its tap uses, so neither wakes a context outside a gesture.
describe("the owner's clock probe that resumes nothing, for this check and the dialog's after its tap (owner rows, real owners)", () => {
  it('answers context-not-running at once, with no resume and no count, when the context is not running as the check starts', async () => {
    const { o, fake } = await returned();
    const c = await import('../output-recovery-counters.ts');
    // The context stopped with no event the binding saw.
    fake.transition('suspended', { statechange: false });
    const before = c.readAudioRecoveryCounts()[0];
    const ops = fake.ops.length;

    const answer = track(o.recovery.checkForegroundClockBeforeFileStart(playCaller()));
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.ops.slice(ops)).toEqual([]);
    expect(countChanges(c, before)).toEqual({});
    expect(answer.settled()).toBe(true);
    await expect(answer.promise).resolves.toEqual({ kind: 'context-not-running' });
  });

  it("the dialog's check after a refused tap on its ordinary branch: not-running, with no resume but the tap's", async () => {
    const fake = new FakeNativeAudioContext();
    const o = await loadOwners(fake);
    bind(o, fake);
    const c = await import('../output-recovery-counters.ts');
    // A failed PLAY's notice with no restart: the context stopped with no
    // event the binding saw, and the tap's own resume is refused.
    fake.transition('suspended', { statechange: false });
    fake.planResume({ outcome: 'reject' });
    const unhealthy: string[] = [];
    const before = c.readAudioRecoveryCounts()[0];
    const ops = fake.ops.length;

    const gesture = o.recovery.beginAudioOutputGestureRecovery(
      { intent: 'retry-failed-play' },
      {
        isCurrent: () => true,
        signal: new AbortController().signal,
        unhealthy: (health) => {
          unhealthy.push(health.reason);
        },
      },
    );
    expect(fake.ops.slice(ops)).toEqual(['resume()']);
    const finished = gesture!.finish();
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(finished).resolves.toEqual({ kind: 'not-running' });
    expect(fake.ops.slice(ops)).toEqual(['resume()', 'resume:rejected']);
    expect(unhealthy).toEqual(['not-running']);
    expect(countChanges(c, before)).toEqual({ RESUME_DIALOG: 1, DEADLINES_WATCHED: 1 });
  });
});
