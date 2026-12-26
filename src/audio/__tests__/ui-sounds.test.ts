/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';

const contextMock = vi.hoisted(() => ({ getAudioContext: vi.fn() }));
const recoveryMock = vi.hoisted(() => ({
  // Read when UI sounds ask the recovery owners first (Phase 7 7B-3).
  isAudioOutputRecoveryHolding: vi.fn(() => false),
}));
vi.mock('../context.ts', () => contextMock);
vi.mock('../context-recovery.ts', () => recoveryMock);

import {
  initUiSounds,
  isUiSoundsEnabled,
  keepUiTouchSoundForPress,
  playAnnouncementSound,
  playChatSystemEventSound,
  playUiTouchSound,
  playUiTouchSoundForPress,
  resetUiSoundsForTests,
  setUiSoundsEnabled,
} from '../ui-sounds.ts';

type FakeAudioContext = AudioContext & {
  createBufferSource: ReturnType<typeof vi.fn>;
  createDynamicsCompressor: ReturnType<typeof vi.fn>;
  createGain: ReturnType<typeof vi.fn>;
  createOscillator: ReturnType<typeof vi.fn>;
  createStereoPanner: ReturnType<typeof vi.fn>;
};

function audioParam(value = 0): AudioParam {
  return {
    value,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  } as unknown as AudioParam;
}

function audioNode(): AudioNode {
  return { connect: vi.fn() } as unknown as AudioNode;
}

function createFakeContext(): FakeAudioContext {
  const createBufferSource = vi.fn(() => ({
    ...audioNode(),
    buffer: null,
    start: vi.fn(),
  }));
  const createOscillator = vi.fn(() => ({
    ...audioNode(),
    type: 'sine',
    frequency: audioParam(),
    start: vi.fn(),
    stop: vi.fn(),
  }));
  return {
    state: 'running',
    currentTime: 10,
    sampleRate: 48_000,
    destination: audioNode(),
    resume: vi.fn().mockResolvedValue(undefined),
    createGain: vi.fn(() => ({ ...audioNode(), gain: audioParam(1) })),
    createDynamicsCompressor: vi.fn(() => ({
      ...audioNode(),
      threshold: audioParam(),
      knee: audioParam(),
      ratio: audioParam(),
      attack: audioParam(),
      release: audioParam(),
    })),
    createStereoPanner: vi.fn(() => ({ ...audioNode(), pan: audioParam() })),
    createBuffer: vi.fn((_channels: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: vi.fn(() => data) };
    }),
    createBufferSource,
    createOscillator,
  } as unknown as FakeAudioContext;
}

async function flushSounds(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function scheduledFrequencies(context: FakeAudioContext): number[] {
  return context.createOscillator.mock.results.map((result) => {
    const oscillator = result.value as OscillatorNode;
    return vi.mocked(oscillator.frequency.setValueAtTime).mock.calls[0]?.[0] ?? Number.NaN;
  });
}

describe('UI sounds', () => {
  let context: FakeAudioContext;

  beforeEach(() => {
    resetUiSoundsForTests();
    resetState();
    bus.clear();
    localStorage.clear();
    context = createFakeContext();
    contextMock.getAudioContext.mockReset().mockReturnValue(context);
    recoveryMock.isAudioOutputRecoveryHolding.mockReset().mockReturnValue(false);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  });

  it('defaults off and persists an explicit local opt-in', () => {
    const changed = vi.fn();
    bus.on('ui:ui-sounds-changed', changed);

    expect(isUiSoundsEnabled()).toBe(false);
    setUiSoundsEnabled(true);

    expect(isUiSoundsEnabled()).toBe(true);
    expect(localStorage.getItem('musixquare-ui-sounds-enabled')).toBe('1');
    expect(changed).toHaveBeenCalledWith(true);
  });

  it('keeps the selected sound opt-in for this page when a full localStorage rejects its new key', async () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    });
    try {
      // The settings button calls this setter; unlike the immediate forced
      // preview, subsequent ordinary sound must honor the same local choice.
      setUiSoundsEnabled(true);
      expect(localStorage.getItem('musixquare-ui-sounds-enabled')).toBeNull();
      expect(isUiSoundsEnabled()).toBe(true);
      playUiTouchSound();
      await flushSounds();
      expect(context.createBufferSource).toHaveBeenCalledOnce();
      // A later successful choice resumes the normal persistent/cross-tab
      // reader instead of keeping an obsolete page override forever.
      setUiSoundsEnabled(false);
      expect(isUiSoundsEnabled()).toBe(false);
      expect(localStorage.getItem('musixquare-ui-sounds-enabled')).toBe('0');
      localStorage.setItem('musixquare-ui-sounds-enabled', '1');
      expect(isUiSoundsEnabled()).toBe(true);
    } finally {
      write.mockRestore();
    }
  });

  it('continues reading ordinary persisted changes when no local write failed', () => {
    setUiSoundsEnabled(true);
    localStorage.setItem('musixquare-ui-sounds-enabled', '0');
    expect(isUiSoundsEnabled()).toBe(false);
  });

  it('does not synthesize while disabled but can preview the opt-in sound', async () => {
    playUiTouchSound();
    await flushSounds();
    expect(context.createBufferSource).not.toHaveBeenCalled();

    playUiTouchSound({ force: true });
    await flushSounds();
    expect(context.createBufferSource).toHaveBeenCalledTimes(1);
  });

  it.each(['off', 'off-on', 'unchanged'] as const)(
    'retires an opt-in preview after a later preference choice: %s',
    async (choice) => {
      setUiSoundsEnabled(true);
      Object.defineProperty(context, 'state', { configurable: true, value: 'suspended' });
      let finishResume!: () => void;
      vi.mocked(context.resume).mockReturnValueOnce(
        new Promise<void>((resolve) => {
          finishResume = resolve;
        }),
      );
      playUiTouchSound({ force: true });
      if (choice !== 'unchanged') setUiSoundsEnabled(false);
      if (choice === 'off-on') setUiSoundsEnabled(true);
      Object.defineProperty(context, 'state', { configurable: true, value: 'running' });
      finishResume();
      await flushSounds();
      expect(context.createBufferSource).toHaveBeenCalledTimes(choice === 'unchanged' ? 1 : 0);
      if (choice === 'off-on') {
        playUiTouchSound({ force: true });
        await flushSounds();
        expect(context.createBufferSource).toHaveBeenCalledOnce();
      }
    },
  );

  it.each(['touch', 'announcement', 'session'] as const)(
    'rechecks sound opt-in and visibility after native resume: %s',
    async (kind) => {
      for (const change of ['disabled', 'hidden', 'current'] as const) {
        resetUiSoundsForTests();
        setUiSoundsEnabled(true);
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          value: 'visible',
        });
        Object.defineProperty(context, 'state', { configurable: true, value: 'suspended' });
        let finishResume!: () => void;
        const resume = new Promise<void>((resolve) => {
          finishResume = resolve;
        });
        vi.mocked(context.resume).mockReturnValueOnce(resume);
        context.createBufferSource.mockClear();
        context.createOscillator.mockClear();
        if (kind === 'touch') playUiTouchSound();
        else if (kind === 'announcement') playAnnouncementSound();
        else playChatSystemEventSound('chat.peer_connected', { name: 'Peer 2' });
        if (change === 'disabled') setUiSoundsEnabled(false);
        if (change === 'hidden') {
          Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            value: 'hidden',
          });
        }
        Object.defineProperty(context, 'state', { configurable: true, value: 'running' });
        finishResume();
        await flushSounds();
        expect(context.createBufferSource).toHaveBeenCalledTimes(
          change === 'current' && kind === 'touch' ? 1 : 0,
        );
        expect(context.createOscillator).toHaveBeenCalledTimes(
          change === 'current' && kind !== 'touch' ? 2 : 0,
        );
      }
    },
  );

  it('keeps touch feedback at unity and gives attention sounds one shared makeup gain', async () => {
    playUiTouchSound({ force: true });
    await flushSounds();

    const touchInput = context.createGain.mock.results[0]?.value as GainNode | undefined;
    const attentionInput = context.createGain.mock.results[1]?.value as GainNode | undefined;
    const attentionOutput = context.createGain.mock.results[2]?.value as GainNode | undefined;
    const touchCompressor = context.createDynamicsCompressor.mock.results[0]?.value as
      DynamicsCompressorNode | undefined;
    const attentionCompressor = context.createDynamicsCompressor.mock.results[1]?.value as
      DynamicsCompressorNode | undefined;
    const touchSource = context.createBufferSource.mock.results[0]?.value as
      AudioBufferSourceNode | undefined;

    expect(touchInput?.gain.value).toBe(1);
    expect(attentionInput?.gain.value).toBe(1);
    expect(attentionOutput?.gain.value).toBe(2.5);
    expect(touchInput?.connect).toHaveBeenCalledWith(touchCompressor);
    expect(touchCompressor?.connect).toHaveBeenCalledWith(context.destination);
    expect(attentionInput?.connect).toHaveBeenCalledWith(attentionCompressor);
    expect(attentionCompressor?.connect).toHaveBeenCalledWith(attentionOutput);
    expect(attentionOutput?.connect).toHaveBeenCalledWith(context.destination);
    expect(touchSource?.connect).toHaveBeenCalledWith(touchInput);
  });

  it('routes announcements through the amplified attention bus', async () => {
    setUiSoundsEnabled(true);
    playAnnouncementSound();
    await flushSounds();

    const attentionInput = context.createGain.mock.results[1]?.value as GainNode | undefined;
    const panners = context.createStereoPanner.mock.results.map(
      (result) => result.value as StereoPannerNode,
    );

    expect(panners).toHaveLength(2);
    for (const panner of panners) expect(panner.connect).toHaveBeenCalledWith(attentionInput);
  });

  it('plays the self-entry micro echo only when a session actually starts', async () => {
    setUiSoundsEnabled(true);
    initUiSounds();

    setState('network.appRole', 'host');
    await flushSounds();
    expect(context.createOscillator).not.toHaveBeenCalled();

    setState('setup.sessionStarted', true);
    await flushSounds();
    expect(context.createOscillator).toHaveBeenCalledTimes(2);

    setState('network.appRole', 'guest');
    await flushSounds();
    expect(context.createOscillator).toHaveBeenCalledTimes(2);
  });

  it('schedules the two-tone announcement chime only when enabled', async () => {
    playAnnouncementSound();
    await flushSounds();
    expect(context.createOscillator).not.toHaveBeenCalled();

    setUiSoundsEnabled(true);
    playAnnouncementSound();
    await flushSounds();
    expect(context.createOscillator).toHaveBeenCalledTimes(2);
    expect(scheduledFrequencies(context)).toEqual([523.25, 659.25]);
  });

  it('echoes the announcement high note when a participant enters', async () => {
    setUiSoundsEnabled(true);

    playChatSystemEventSound('chat.peer_connected', { name: 'Peer 2' });
    await flushSounds();

    expect(scheduledFrequencies(context)).toEqual([659.25, 659.25]);
  });

  it('echoes the announcement low note when a participant leaves', async () => {
    setUiSoundsEnabled(true);

    playChatSystemEventSound('chat.peer_disconnected', { name: 'Peer 2' });
    await flushSounds();

    expect(scheduledFrequencies(context)).toEqual([523.25, 523.25]);
  });

  /**
   * Phase 7 7B-3 (owner answer Q9): every sound asks the recovery owners
   * (context-recovery.ts isAudioOutputRecoveryHolding) whether one holds the
   * context for a recovery dialog's tap before it wakes the context or
   * plays. This file's factory defines that query and these rows set its
   * answer; which owner holds the context when is pinned over the real
   * owners (audio-output-recovery-holding.test.ts). Both directions are
   * asserted, because the sounds' try/catch would hide a query that threw on
   * a factory lacking that name: a sound that cannot ask stays silent in both.
   */
  describe('while a recovery owner holds the context for its tap', () => {
    const hold = (held: boolean): void => {
      recoveryMock.isAudioOutputRecoveryHolding.mockReturnValue(held);
    };

    const play = (kind: 'touch' | 'announcement' | 'session'): void => {
      resetUiSoundsForTests();
      setUiSoundsEnabled(true);
      if (kind === 'touch') playUiTouchSound();
      else if (kind === 'announcement') playAnnouncementSound();
      else playChatSystemEventSound('chat.peer_connected', { name: 'Peer 2' });
    };

    it.each(['touch', 'announcement', 'session'] as const)(
      'the %s sound wakes a suspended context only when no owner holds it',
      async (kind) => {
        Object.defineProperty(context, 'state', { configurable: true, value: 'suspended' });
        for (const held of [true, false, true]) {
          hold(held);
          vi.mocked(context.resume).mockClear();
          play(kind);
          await flushSounds();
          expect(context.resume).toHaveBeenCalledTimes(held ? 0 : 1);
        }
      },
    );

    it.each([
      ['touch', 'createBufferSource', 1],
      ['announcement', 'createOscillator', 2],
      ['session', 'createOscillator', 2],
    ] as const)(
      'the %s sound on a running context plays only when no owner holds it',
      async (kind, factory, sources) => {
        for (const held of [true, false]) {
          hold(held);
          context[factory].mockClear();
          play(kind);
          await flushSounds();
          expect(context[factory]).toHaveBeenCalledTimes(held ? 0 : sources);
          expect(context.resume).not.toHaveBeenCalled();
        }
      },
    );

    it('the settings preview stays silent too while an owner holds the context', async () => {
      hold(true);
      playUiTouchSound({ force: true });
      await flushSounds();
      expect(context.createBufferSource).not.toHaveBeenCalled();
      hold(false);
      playUiTouchSound({ force: true });
      await flushSounds();
      expect(context.createBufferSource).toHaveBeenCalledOnce();
    });
  });

  /**
   * The touch sound listens for clicks on the document, after the control's
   * own click handler. The media picker's System Audio option marks itself
   * preparing (aria-disabled) in that handler when it starts a share, so the
   * press it took reaches the listener on a control that reads as disabled.
   * jsdom clicks are untrusted, so these rows call the document listener
   * directly with the trusted press it would receive.
   */
  describe('a press its control took before marking itself busy', () => {
    const press = (target: Element): MouseEvent =>
      ({ isTrusted: true, target }) as unknown as MouseEvent;

    function documentClickListener(): (event: MouseEvent) => void {
      const add = vi.spyOn(document, 'addEventListener');
      try {
        initUiSounds();
        const registered = add.mock.calls.find(
          ([type, , options]) => type === 'click' && options === undefined,
        );
        return registered![1] as (event: MouseEvent) => void;
      } finally {
        add.mockRestore();
      }
    }

    it('plays for that press only, and still honours an opt-out', async () => {
      setUiSoundsEnabled(true);
      const onClick = documentClickListener();
      document.body.innerHTML = '<button type="button" aria-disabled="true">Option</button>';
      const option = document.querySelector('button')!;

      // A press on a control that was already busy stays silent.
      onClick(press(option));
      await flushSounds();
      expect(context.createBufferSource).not.toHaveBeenCalled();

      // A control that opts out of touch sounds stays silent either way.
      option.dataset.uiSound = 'off';
      const optedOut = press(option);
      keepUiTouchSoundForPress(optedOut);
      onClick(optedOut);
      await flushSounds();
      expect(context.createBufferSource).not.toHaveBeenCalled();

      delete option.dataset.uiSound;
      const taken = press(option);
      keepUiTouchSoundForPress(taken);
      onClick(taken);
      await flushSounds();
      expect(context.createBufferSource).toHaveBeenCalledOnce();
    });

    it('plays for a control that stops its click and reports the press itself', async () => {
      document.body.innerHTML = '<button type="button">Stops its click</button>';
      const button = document.querySelector('button')!;

      // Off by default, as for every other button.
      playUiTouchSoundForPress(press(button));
      setUiSoundsEnabled(true);
      button.disabled = true;
      playUiTouchSoundForPress(press(button));
      await flushSounds();
      expect(context.createBufferSource).not.toHaveBeenCalled();

      button.disabled = false;
      playUiTouchSoundForPress(press(button));
      await flushSounds();
      expect(context.createBufferSource).toHaveBeenCalledOnce();
    });
  });
});
