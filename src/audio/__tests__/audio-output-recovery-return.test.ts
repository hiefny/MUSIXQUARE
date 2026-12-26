/**
 * @vitest-environment jsdom
 *
 * RO-01: what a visible return owes a playing file whose recovery dialog
 * never opened, or whose tap the browser refused. The return inspection and
 * the owner run for real over the native double; app.ts's dialog is the one
 * part a row stands in for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FakeNativeAudioContext,
  type FakeNativeCallPlan,
} from './__helpers__/fake-audio-context.ts';
import {
  bind,
  loadOwners,
  ownerView,
  playbackScope,
  playRequest,
  recordBus,
  setVisibility,
  setupOwnerTest,
  stageFile,
  stageReceivedShare,
  teardownOwnerTest,
} from './__helpers__/audio-output-owners.ts';

beforeEach(setupOwnerTest);
afterEach(teardownOwnerTest);

const SUSPEND_ORDERS: Array<[string, FakeNativeCallPlan]> = [
  ['its event before its promise', { latencyMs: 300 }],
  ['its event after its promise', { latencyMs: 300, statechange: 'deferred-event' }],
  ['its state after its promise', { latencyMs: 300, statechange: 'after-settle', stateDelayMs: 5 }],
];

async function playingFile() {
  const fake = new FakeNativeAudioContext();
  const o = await loadOwners(fake);
  const { inspectBackgroundFileOutput } = await import('../output-health.ts');
  stageFile(o);
  o.playerState.setPlayerNode({
    buffer: o.playerState.getCurrentAudioBuffer(),
  } as unknown as AudioBufferSourceNode);
  bind(o, fake);
  return { fake, o, bus: recordBus(o), inspect: inspectBackgroundFileOutput };
}

describe('RO-01 the prepared notice of a stalled file attempt', () => {
  it.each(SUSPEND_ORDERS)(
    'waits for the return when the page hides before the suspend lands (%s), once for one parking',
    async (_order, plan) => {
      const { fake, bus } = await playingFile();
      // The interruption's automatic resume lands on a frozen clock, so the
      // owner's own check starts parking the output.
      fake.freezeClock();
      fake.planSuspend(plan);
      fake.transition('interrupted');
      await vi.advanceTimersByTimeAsync(400);
      expect(fake.calls('suspend')).toBe(1);
      setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(fake.state).toBe('suspended');
      expect(bus.needed).toEqual([]);

      setVisibility('visible');
      expect(bus.needed).toEqual(['background-resume:clock-stalled']);
      expect(bus.neededEvents[0]!.isCurrent!()).toBe(true);
      await vi.advanceTimersByTimeAsync(5_000);
      setVisibility('hidden');
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(5_000);
      expect(bus.needed).toEqual(['background-resume:clock-stalled']);
    },
  );
});

describe('RO-01 an interruption whose automatic resume stays refused', () => {
  it('asks once while visible, and once again after each return', async () => {
    const { fake, o, bus } = await playingFile();
    fake.defaultPlans.resume = { outcome: 'reject' };
    fake.transition('interrupted');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(bus.needed).toEqual(['background-resume:context-not-running']);
    const attempt = playbackScope.current(o);

    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(bus.needed).toHaveLength(1);
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(playbackScope.current(o)).toBe(attempt);
    expect(bus.needed).toHaveLength(2);
    expect(bus.neededEvents[1]!.isCurrent!()).toBe(true);
  });
});

describe('RO-01 a play-request restart parked while a file plays, whose notice never became a dialog', () => {
  it.each(SUSPEND_ORDERS)(
    'is given up on the return, and a healthy clock realigns the output (suspend %s)',
    async (_order, plan) => {
      const { fake, o, inspect } = await playingFile();
      fake.planSuspend(plan);
      const request = playRequest.arm(o, fake, { dialog: false });
      setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(2_000);
      await expect(request.prepared).resolves.toBe(true);
      expect(fake.state).toBe('suspended');

      setVisibility('visible');
      const inspected = inspect();
      await vi.advanceTimersByTimeAsync(2_000);
      await expect(inspected).resolves.toMatchObject({ status: 'healthy', rejoinRequired: true });
      expect(fake.state).toBe('running');
      expect(ownerView(o).request).toBe('none');
    },
  );

  it.each([
    ['the browser refuses the resume', 'not-running'],
    ['the clock stays frozen', 'clock-stalled'],
  ] as const)(
    'is given up on the return and the dialog is asked for when %s',
    async (_case, reason) => {
      const { fake, o, inspect } = await playingFile();
      const request = playRequest.arm(o, fake, { dialog: false });
      setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(2_000);
      await expect(request.prepared).resolves.toBe(true);
      if (reason === 'not-running') fake.defaultPlans.resume = { outcome: 'reject' };
      else fake.freezeClock();

      setVisibility('visible');
      const inspected = inspect();
      await vi.advanceTimersByTimeAsync(3_000);
      await expect(inspected).resolves.toMatchObject({ status: 'needs-gesture', reason });
      expect(playbackScope.view(o)).toEqual({ attempt: 'file', gesture: true });
      expect(ownerView(o).request).toBe('none');
    },
  );

  it('stays while a dialog holds it, and while it still prepares its suspend', async () => {
    const { fake, o, inspect } = await playingFile();
    const held = playRequest.arm(o, fake);
    await expect(held.first).resolves.toBe('prepared');
    setVisibility('hidden');
    setVisibility('visible');
    await expect(inspect()).resolves.toMatchObject({ status: 'stale' });
    expect(held.isCurrent()).toBe(true);
    expect(fake.calls('resume')).toBe(0);
    expect(held.retire()).toBe(true);
    await vi.advanceTimersByTimeAsync(2_000);

    fake.planSuspend({ latencyMs: 1_000 });
    const preparing = playRequest.arm(o, fake, { dialog: false });
    await vi.advanceTimersByTimeAsync(600);
    await expect(preparing.first).resolves.toBe('preparing');
    const resumes = fake.calls('resume');
    await expect(inspect()).resolves.toMatchObject({ status: 'stale' });
    expect(ownerView(o).request).toBe('owned');
    await vi.advanceTimersByTimeAsync(600);
    await expect(preparing.prepared).resolves.toBe(true);
    expect(fake.calls('resume')).toBe(resumes);
  });
});

describe('RO-01 a received system-audio share', () => {
  async function receivingShare() {
    const fake = new FakeNativeAudioContext();
    const o = await loadOwners(fake);
    const { initLocalOutputRejoin } = await import('../../player/local-output-rejoin.ts');
    stageReceivedShare(o);
    bind(o, fake);
    const bus = recordBus(o);
    initLocalOutputRejoin();
    const resync = vi.fn();
    o.bus.on('sync:force-resync', resync);
    o.bus.on('playback:refresh-current-position', resync);
    const modes: Array<string | undefined> = [];
    o.bus.on('audio:output-recovery-needed', (event) => {
      modes.push(event.mode);
    });
    return { fake, o, bus, resync, modes };
  }
  const restore = { intent: 'restore-playing-output' } as const;

  it('is resumed while the page is hidden, and its return only checks the clock', async () => {
    const { fake, o, bus, resync } = await receivingShare();
    setVisibility('hidden');
    fake.transition('interrupted');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fake.state).toBe('running');
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(bus.needed).toEqual([]);
    expect(bus.rejoins).toEqual(['audio-context-recovered']);
    expect(playbackScope.view(o).attempt).toBe('none');
    // Live audio has no room position to rejoin.
    expect(resync).not.toHaveBeenCalled();
  });

  it('tries again on the return, asks for the dialog when that is refused, and its tap restores it', async () => {
    const { fake, o, bus, modes } = await receivingShare();
    setVisibility('hidden');
    fake.defaultPlans.resume = { outcome: 'reject' };
    fake.transition('interrupted');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(bus.needed).toEqual([]);
    const resumes = fake.calls('resume');
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fake.calls('resume')).toBe(resumes + 1);
    expect(bus.needed).toEqual(['background-resume:context-not-running']);
    expect(modes).toEqual(['system-audio']);
    expect(bus.neededEvents[0]!.isCurrent!()).toBe(true);

    fake.defaultPlans.resume = {};
    const gesture = o.recovery.beginAudioOutputGestureRecovery(restore, {
      isCurrent: () => true,
      signal: new AbortController().signal,
      unhealthy: () => undefined,
    });
    const finished = gesture!.finish();
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(finished).resolves.toEqual({ kind: 'recovered', rejoinEmitted: true });
    expect(fake.state).toBe('running');
  });

  it('asks for the dialog when the clock came back frozen, with no interruption the page heard of', async () => {
    const { fake, bus, modes } = await receivingShare();
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(5_000);
    fake.freezeClock();
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fake.state).toBe('suspended');
    expect(bus.needed).toEqual(['background-resume:clock-stalled']);
    expect(modes).toEqual(['system-audio']);
  });

  it('is recovered when its reception starts on a context that is already parked', async () => {
    const { fake, o, bus } = await receivingShare();
    o.ownership.setSystemAudioReceiving(false);
    fake.defaultPlans.resume = { outcome: 'reject' };
    fake.transition('suspended', { statechange: false });
    stageReceivedShare(o);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bus.needed).toEqual(['background-resume:context-not-running']);
  });

  it('leaves nothing to restore once the share ended, and a healthy return changes nothing', async () => {
    const { fake, o, bus } = await receivingShare();
    setVisibility('hidden');
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fake.ops).toEqual([]);
    expect(bus.needed).toEqual([]);

    fake.defaultPlans.resume = { outcome: 'reject' };
    fake.transition('interrupted');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bus.neededEvents[0]!.isCurrent!()).toBe(true);
    o.ownership.setSystemAudioReceiving(false);
    expect(bus.neededEvents[0]!.isCurrent!()).toBe(false);
    expect(playbackScope.view(o).attempt).toBe('none');
  });

  it("leaves this device's own share alone: it plays outside this context", async () => {
    const { fake, o, bus } = await receivingShare();
    o.ownership.setSystemAudioReceiving(false);
    o.ownership.claimPlaybackOwner('system-audio');
    setVisibility('hidden');
    fake.transition('interrupted');
    await vi.advanceTimersByTimeAsync(2_000);
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fake.calls('resume')).toBe(0);
    expect(bus.needed).toEqual([]);
  });
});
