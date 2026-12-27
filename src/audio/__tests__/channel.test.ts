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
  getGlobalLowPass: vi.fn(() => null as BiquadFilterNode | null),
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

import { setChannelMode, toggleSurroundMode, setSurroundChannel } from '../channel.ts';

beforeEach(() => {
  vi.clearAllMocks();
  engineMocks.getMasterGain.mockReturnValue(null);
  engineMocks.getRoleGains.mockReturnValue(null);
  engineMocks.getGlobalLowPass.mockReturnValue(null);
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

  it('leaves the output route alone in surround mode', () => {
    setChannelMode(-1);
    toggleSurroundMode(true);
    installRoleGains();
    bus.emit('audio:ready');
    expect(targets()).toEqual([]);
  });
});

describe('toggleSurroundMode', () => {
  it('enabling surround sets audio.isSurroundMode to true', () => {
    toggleSurroundMode(true);
    expect(getState('audio.isSurroundMode')).toBe(true);
  });

  it('disabling surround sets audio.isSurroundMode to false', () => {
    toggleSurroundMode(true);
    toggleSurroundMode(false);
    expect(getState('audio.isSurroundMode')).toBe(false);
  });

  it('default surround mode is false', () => {
    expect(getState('audio.isSurroundMode')).toBe(false);
  });

  it('toggling on then off restores false', () => {
    expect(getState('audio.isSurroundMode')).toBe(false);
    toggleSurroundMode(true);
    expect(getState('audio.isSurroundMode')).toBe(true);
    toggleSurroundMode(false);
    expect(getState('audio.isSurroundMode')).toBe(false);
  });

  it('preserves the selected channel across an off/on cycle without graph primitives', () => {
    toggleSurroundMode(true);
    setSurroundChannel(6);
    toggleSurroundMode(false);
    toggleSurroundMode(true);

    expect(getState('audio.isSurroundMode')).toBe(true);
    expect(getState('audio.surroundChannelIndex')).toBe(6);
  });

  it('retains the LFE low-pass and output-role policy outside route ownership', () => {
    installRoleGains();
    const frequency = {} as AudioParam;
    const lowPass = {
      context: { sampleRate: 48_000 },
      frequency,
    } as unknown as BiquadFilterNode;
    engineMocks.getGlobalLowPass.mockReturnValue(lowPass);

    toggleSurroundMode(true);
    helperMocks.rampParam.mockClear();
    setSurroundChannel(3);

    expect(helperMocks.rampParam).toHaveBeenCalledWith(
      frequency,
      getState('audio.subFreq'),
      expect.any(Number),
    );
    expect(helperMocks.rampParam.mock.calls.slice(1, 5).map(([, target]) => target)).toEqual([
      1, 0, 0, 1,
    ]);
  });
});

describe('surround channel index state', () => {
  it('default surroundChannelIndex is -1', () => {
    expect(getState('audio.surroundChannelIndex')).toBe(-1);
  });

  it('setSurroundChannel updates audio.surroundChannelIndex for index 0', () => {
    setSurroundChannel(0);
    expect(getState('audio.surroundChannelIndex')).toBe(0);
  });

  it('setSurroundChannel updates for index 2 (Center)', () => {
    setSurroundChannel(2);
    expect(getState('audio.surroundChannelIndex')).toBe(2);
  });

  it('setSurroundChannel updates for index 3 (LFE)', () => {
    setSurroundChannel(3);
    expect(getState('audio.surroundChannelIndex')).toBe(3);
  });

  it('setSurroundChannel updates for index 7 (max)', () => {
    setSurroundChannel(7);
    expect(getState('audio.surroundChannelIndex')).toBe(7);
  });

  it('setSurroundChannel updates state for all indices 0-7', () => {
    for (let idx = 0; idx <= 7; idx++) {
      setSurroundChannel(idx);
      expect(getState('audio.surroundChannelIndex')).toBe(idx);
    }
  });

  it('toggleSurroundMode(true) sets isSurroundMode and defaults to Center channel', () => {
    toggleSurroundMode(true);
    expect(getState('audio.isSurroundMode')).toBe(true);
    expect(getState('audio.surroundChannelIndex')).toBe(2);
  });
});
