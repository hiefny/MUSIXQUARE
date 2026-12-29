/**
 * @vitest-environment jsdom
 *
 * Chromium renders every node a connected destination pulls, even behind a
 * zero gain, so the reverb, virtual bass and exciter inputs are connected
 * only while their target gain is audible.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createFakeAudioContext,
  type FakeAudioContext,
  type FakeNode,
  type FakeParam,
} from './__helpers__/fake-audio-context.ts';

const h = vi.hoisted(() => ({
  ctx: null as unknown as FakeAudioContext,
  generateReverbIR: vi.fn((decay: number) => ({ decay })),
}));

vi.mock('../context.ts', () => ({ getAudioContext: () => h.ctx, ensureRunning: async () => {} }));
vi.mock('../context-recovery.ts', () => ({ bindAudioContextInterruptionRecovery: () => () => {} }));
vi.mock('../helpers.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../helpers.ts')>()),
  generateReverbIR: h.generateReverbIR,
}));
vi.mock('../../network/peer.ts', () => ({ broadcast: vi.fn() }));
vi.mock('../../network/protocol.ts', () => ({
  registerHandlers: vi.fn(),
  verifyOperator: () => true,
}));

let engine: typeof import('../engine.ts');
let effects: typeof import('../effects.ts');
let setState: (typeof import('../../core/state.ts'))['setState'];

function eqOut(): FakeNode {
  const nodes = engine.getEqNodes();
  return nodes[nodes.length - 1] as unknown as FakeNode;
}

const dryInput = () => engine.getRvbCrossFade()!.a as unknown as FakeNode;
const wetGain = () => (engine.getRvbCrossFade()!.b as unknown as FakeNode).gain;
const vbGain = () => (engine.getVbGain() as unknown as FakeNode).gain;
const exciterGain = () => (engine.getExciterGain() as unknown as FakeNode).gain;

/** Effect inputs fed by the post-EQ bus, besides the always-connected dry path. */
function openInputs(): string[] {
  expect(eqOut().outputs.has(dryInput())).toBe(true);
  return [...eqOut().outputs]
    .filter((node) => node !== dryInput())
    .map((node) =>
      node.kind === 'Delay' ? 'reverb' : node.type === 'lowpass' ? 'virtual-bass' : 'exciter',
    )
    .sort();
}

function automation(param: FakeParam, op: 'set' | 'ramp') {
  return h.ctx.trace.filter((entry) => entry.op === op && entry.param === param) as {
    value: number;
    time: number;
  }[];
}

describe('effect input gating', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    h.ctx = createFakeAudioContext();
    h.generateReverbIR.mockClear();
    engine = await import('../engine.ts');
    effects = await import('../effects.ts');
    ({ setState } = await import('../../core/state.ts'));
    await engine.initAudio();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('turns the equalizer off when its Off arrives together with the preset before it', () => {
    const flat = effects.captureRoomEffectsState();
    const bright = {
      ...flat,
      equalizer: { bandsDb: [0, -2, 0, 4, 6] as [number, number, number, number, number] },
    };
    const gains = () => engine.getEqNodes().map((node) => (node as unknown as FakeNode).gain.value);

    h.ctx.currentTime = 1;
    effects.applyRoomEffectsStateForTests(bright);
    effects.applyRoomEffectsStateForTests(flat);
    h.ctx.currentTime = 2;
    expect(gains()).toEqual([0, 0, 0, 0, 0]);

    effects.applyRoomEffectsStateForTests(bright);
    h.ctx.currentTime = 3;
    expect(gains()).toEqual([0, -2, 0, 4, 6]);
    effects.applyRoomEffectsStateForTests(flat);
    effects.applyRoomEffectsStateForTests(bright);
    h.ctx.currentTime = 4;
    expect(gains()).toEqual([0, -2, 0, 4, 6]);
  });

  it('keeps the middle at its Surround level at every larger width', () => {
    const [splitter] = (engine.getWidener()!.input as unknown as FakeNode).outputs;
    const [leftToMid, , leftToSide] = splitter!.outputs;
    const gainAfterSum = (node: FakeNode) => [...[...node.outputs][0]!.outputs][0]!.gain;
    const preamp = (engine.getPreamp() as unknown as FakeNode).gain;
    const levels = (width: number) => {
      setState('audio.stereoWidth', width);
      effects.applySettingsAsync();
      h.ctx.currentTime += 1;
      return {
        middle: gainAfterSum(leftToMid!).value * preamp.value,
        side: gainAfterSum(leftToSide!).value * preamp.value,
      };
    };

    // The neutral width and the Surround button keep their sound.
    expect(levels(1)).toEqual({ middle: 0.5, side: 0.5 });
    const surround = levels(1.2);
    expect(surround.middle).toBeCloseTo(0.4 / 1.08, 10);
    expect(surround.side).toBeCloseTo(0.6 / 1.08, 10);

    // A mono track and the Bass role are middle only, so they stay audible.
    for (const width of [1.3, 1.5, 1.8, 2]) {
      expect(levels(width).middle).toBeCloseTo(surround.middle, 10);
    }
    expect(levels(2).side).toBeCloseTo(1 / 1.4, 10);
    // A narrow width keeps its own middle.
    expect(levels(0)).toEqual({ middle: 0.6, side: 0 });
  });

  it('lets only the bass role cut the high frequencies', () => {
    const lowPass = (engine.getGlobalLowPass() as unknown as FakeNode).frequency;
    const cutoff = (channelMode: number, isSurroundMode: boolean, surroundChannelIndex: number) => {
      setState('audio.channelMode', channelMode);
      setState('audio.isSurroundMode', isSurroundMode);
      setState('audio.surroundChannelIndex', surroundChannelIndex);
      effects.applySettingsAsync();
      h.ctx.currentTime += 1;
      return lowPass.value;
    };
    setState('audio.subFreq', 90);

    for (const channelMode of [-1, 0, 1]) {
      expect(cutoff(channelMode, false, -1)).toBeGreaterThan(20_000);
    }
    expect(cutoff(2, false, -1)).toBe(90);
    for (const channel of [0, 1, 2, 4, 5, 6, 7]) {
      expect(cutoff(0, true, channel)).toBeGreaterThan(20_000);
    }
    expect(cutoff(0, true, 3)).toBe(90);
    // The number of the bass channel means nothing once surround is off.
    expect(cutoff(0, false, 3)).toBeGreaterThan(20_000);
  });

  it('moves the low-pass once per role change, from where it is to the cutoff of the role', async () => {
    const { setChannelMode } = await import('../channel.ts');
    const lowPass = (engine.getGlobalLowPass() as unknown as FakeNode).frequency;
    const open = 48_000 * 0.49;
    const cutoffAt = (time: number) => {
      h.ctx.currentTime = time;
      return lowPass.value;
    };
    setState('audio.subFreq', 120);

    expect(cutoffAt(1)).toBe(open);
    setChannelMode(2);
    expect(cutoffAt(1.02)).toBeCloseTo(open + (120 - open) * 0.2, 6);
    expect(cutoffAt(1.05)).toBeCloseTo((open + 120) / 2, 6);
    // A second choice on the way starts from the cutoff reached so far.
    setChannelMode(-1);
    expect(cutoffAt(1.05)).toBeCloseTo((open + 120) / 2, 6);
    expect(cutoffAt(1.1)).toBeCloseTo((open + 120) / 4 + open / 2, 6);
    expect(cutoffAt(2)).toBe(open);
    setChannelMode(2);
    setChannelMode(0);
    expect(cutoffAt(2.02)).toBe(open);
    expect(cutoffAt(3)).toBe(open);
    setChannelMode(2);
    expect(cutoffAt(4)).toBe(120);
  });

  it('starts with every effect input disconnected and keeps the defaults that way', () => {
    expect(openInputs()).toEqual([]);
    vi.runAllTimers();
    expect(openInputs()).toEqual([]);
    expect(h.generateReverbIR).not.toHaveBeenCalled();
  });

  it('disconnects only the reverb input once the real wet gain is silent', () => {
    effects.setReverbParamForTests('mix', 40);
    expect(openInputs()).toEqual(['reverb']);

    h.ctx.currentTime = 1;
    effects.setReverbParamForTests('mix', 0);
    // A frozen context leaves the ramp mid-way, so the gate keeps checking.
    vi.advanceTimersByTime(1_000);
    expect(wetGain().value).toBeGreaterThan(0.5);
    expect(openInputs()).toEqual(['reverb']);

    h.ctx.currentTime = 1.2;
    vi.advanceTimersByTime(150);
    expect(openInputs()).toEqual([]);
    const preDelay = engine.getRvbPreDelay() as unknown as FakeNode;
    expect(
      h.ctx.trace.some(
        (entry) => entry.op === 'disconnect' && entry.from === eqOut() && entry.to === preDelay,
      ),
    ).toBe(true);
    // The convolver output stays connected so its tail flushes with silence.
    const convolver = [...preDelay.outputs][0]!;
    expect(convolver.kind).toBe('Convolver');
    expect(convolver.outputs.has(engine.getRvbLowCut() as unknown as FakeNode)).toBe(true);
    vi.runAllTimers();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps an input that becomes audible again before its ramp finished', () => {
    effects.setReverbParamForTests('mix', 40);
    h.ctx.currentTime = 1;
    effects.setReverbParamForTests('mix', 0);
    h.ctx.currentTime = 1.05;
    h.ctx.trace.length = 0;
    effects.setReverbParamForTests('mix', 30);
    vi.runAllTimers();
    expect(openInputs()).toEqual(['reverb']);
    expect(h.ctx.trace.some((entry) => entry.op === 'connect' || entry.op === 'disconnect')).toBe(
      false,
    );
  });

  it('reconnects virtual bass while silent and starts its ramp after an onset delay', () => {
    h.ctx.currentTime = 2;
    h.ctx.trace.length = 0;
    effects.setVirtualBassForTests(50);

    expect(openInputs()).toEqual(['virtual-bass', 'virtual-bass']);
    const connected = h.ctx.trace.findIndex(
      (entry) => entry.op === 'connect' && entry.from === eqOut(),
    );
    const firstAutomation = h.ctx.trace.findIndex(
      (entry) => (entry.op === 'set' || entry.op === 'ramp') && entry.param === vbGain(),
    );
    expect(connected).toBeLessThan(firstAutomation);
    const [hold] = automation(vbGain(), 'set');
    const [ramp] = automation(vbGain(), 'ramp');
    expect(hold).toMatchObject({ value: 0 });
    expect(hold!.time).toBeGreaterThan(2);
    expect(ramp!.time).toBeCloseTo(hold!.time + 0.1);
    expect(ramp!.value).toBe(0.5);

    // The woofer role silences virtual bass, then both band inputs leave.
    h.ctx.currentTime = 3;
    setState('audio.channelMode', 2);
    effects.applySettingsAsync();
    expect(openInputs()).toEqual(['virtual-bass', 'virtual-bass']);
    h.ctx.currentTime = 3.2;
    vi.advanceTimersByTime(150);
    expect(openInputs()).toEqual([]);
    expect(vbGain().value).toBe(0);
  });

  it('gates the exciter on its toggle and on the woofer role', () => {
    effects.setExciterForTests(true);
    expect(openInputs()).toEqual(['exciter']);
    h.ctx.currentTime = 1;
    expect(exciterGain().value).toBeGreaterThan(0);

    effects.setExciterForTests(false);
    h.ctx.currentTime = 1.2;
    vi.advanceTimersByTime(150);
    expect(openInputs()).toEqual([]);

    setState('audio.channelMode', 2);
    effects.setExciterForTests(true);
    vi.runAllTimers();
    expect(openInputs()).toEqual([]);

    setState('audio.channelMode', 0);
    effects.applySettingsAsync();
    expect(openInputs()).toEqual(['exciter']);
  });
});
