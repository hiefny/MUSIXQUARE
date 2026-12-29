/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState, getState } from '../../core/state.ts';
import { createFakeAudioContext } from './__helpers__/fake-audio-context.ts';

const engineMocks = vi.hoisted(() => ({
  getMasterGain: vi.fn(() => null as GainNode | null),
  getRoleGains: vi.fn(() => null as ReturnType<typeof import('../engine.ts').getRoleGains> | null),
}));

const helperMocks = vi.hoisted(() => ({
  rampParam: vi.fn(),
}));

// Keep jsdom away from native Web Audio while exposing graph-policy seams.
vi.mock('../engine.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../engine.ts')>();
  return {
    ...actual,
    ...engineMocks,
  };
});

vi.mock('../helpers.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../helpers.ts')>();
  return { ...actual, rampParam: helperMocks.rampParam };
});

import { setChannelMode } from '../channel.ts';

beforeEach(() => {
  vi.clearAllMocks();
  engineMocks.getMasterGain.mockReturnValue(null);
  engineMocks.getRoleGains.mockReturnValue(null);
  resetState();
});

/** Role path gains in the order L→L, L→R, R→L, R→R, as a new graph leaves them. */
function installRoleGains() {
  const context = createFakeAudioContext();
  const nodes = [1, 0, 0, 1].map((value) => {
    const node = (context.createGain as () => GainNode)();
    node.gain.value = value;
    return node;
  });
  const [leftToLeft, leftToRight, rightToLeft, rightToRight] = nodes as [
    GainNode,
    GainNode,
    GainNode,
    GainNode,
  ];
  engineMocks.getMasterGain.mockReturnValue({} as GainNode);
  engineMocks.getRoleGains.mockReturnValue({ leftToLeft, leftToRight, rightToLeft, rightToRight });
  return { context, gains: () => nodes.map((node) => Number(node.gain.value.toFixed(4))) };
}

describe('setChannelMode', () => {
  it('crossfades between roles and takes a quick second change from where the first one is', async () => {
    const { context, gains } = installRoleGains();
    const contextModule = await import('../context.ts');
    const native = vi
      .spyOn(contextModule, 'getAudioContext')
      .mockReturnValue(context as unknown as AudioContext);
    const effects = await import('../effects.ts');
    const apply = vi.spyOn(effects, 'applySettingsAsync').mockImplementation(() => undefined);
    const helpers = await vi.importActual<typeof import('../helpers.ts')>('../helpers.ts');
    helperMocks.rampParam.mockImplementation(helpers.rampParam);
    try {
      context.currentTime = 1;
      setChannelMode(-1);
      expect(gains()).toEqual([1, 0, 0, 1]);
      context.currentTime = 1.01;
      expect(gains()).toEqual([1, 0.5, 0, 0.5]);

      setChannelMode(2);
      expect(gains()).toEqual([1, 0.5, 0, 0.5]);
      context.currentTime = 1.02;
      expect(gains()).toEqual([0.75, 0.5, 0.25, 0.5]);
      context.currentTime = 2;
      expect(gains()).toEqual([0.5, 0.5, 0.5, 0.5]);

      setChannelMode(0);
      setChannelMode(1);
      expect(gains()).toEqual([0.5, 0.5, 0.5, 0.5]);
      context.currentTime = 3;
      expect(gains()).toEqual([0, 0, 1, 1]);

      setChannelMode(0);
      context.currentTime = 4;
      expect(gains()).toEqual([1, 0, 0, 1]);
      expect(context.trace.some(({ op }) => op === 'connect' || op === 'disconnect')).toBe(false);
    } finally {
      native.mockRestore();
      apply.mockRestore();
      helperMocks.rampParam.mockReset();
    }
  });

  it('mode 0 (Stereo) updates audio.channelMode in state', () => {
    setChannelMode(0);
    expect(getState('audio.channelMode')).toBe(0);
  });

  it('mode -1 (Left) updates audio.channelMode in state', () => {
    setChannelMode(-1);
    expect(getState('audio.channelMode')).toBe(-1);
  });

  it('mode 1 (Right) updates audio.channelMode in state', () => {
    setChannelMode(1);
    expect(getState('audio.channelMode')).toBe(1);
  });

  it('mode 2 (Sub) updates audio.channelMode in state', () => {
    setChannelMode(2);
    expect(getState('audio.channelMode')).toBe(2);
  });

  it('switching modes updates state correctly', () => {
    setChannelMode(1);
    expect(getState('audio.channelMode')).toBe(1);

    setChannelMode(-1);
    expect(getState('audio.channelMode')).toBe(-1);

    setChannelMode(0);
    expect(getState('audio.channelMode')).toBe(0);
  });

  it('default state is 0 (Stereo)', () => {
    expect(getState('audio.channelMode')).toBe(0);
  });
});

describe('a graph that becomes ready after the role was chosen', () => {
  const targets = () => helperMocks.rampParam.mock.calls.map(([, target]) => target);

  it.each([
    ['Left', -1, [1, 1, 0, 0]],
    ['Right', 1, [0, 0, 1, 1]],
    ['Subwoofer', 2, [0.5, 0.5, 0.5, 0.5]],
    ['Center', 0, [1, 0, 0, 1]],
  ])('routes %s although the first start failed', async (_name, mode, route) => {
    const contextModule = await import('../context.ts');
    const native = vi.spyOn(contextModule, 'getAudioContext').mockImplementation(() => {
      throw new Error('audio is not available yet');
    });
    try {
      bus.emit('audio:set-channel-mode', mode);
      await new Promise((resolve) => setTimeout(resolve));
      expect(targets()).toEqual([]);

      installRoleGains();
      bus.emit('audio:ready');
      expect(targets().slice(0, 4)).toEqual(route);
      expect(getState('audio.channelMode')).toBe(mode);
    } finally {
      native.mockRestore();
    }
  });
});
