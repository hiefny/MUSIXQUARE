/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { startScreensaverBassGlow } from '../screensaver-bass.ts';

const mocks = vi.hoisted(() => ({
  analyser: null as AnalyserNode | null,
  bassDb: -100,
  reads: 0,
}));

vi.mock('../../audio/engine.ts', () => ({ getAnalyser: () => mocks.analyser }));

/** The fake display draws one animation frame every FRAME_MS of fake time. */
const FRAME_MS = 16;
/** The filter shows three decimals, so a reading may be off by 0.0005. */
const READING_ROUNDING = 0.0005;
/**
 * The brightest the glow may draw, 9.0.850's peak. WCAG 2.3.1 counts a
 * general flash only where relative luminance changes by 0.1 or more, and a
 * brightness lift of 0.17 or less changes no pixel of a shipped clock
 * background by that much, so under this cap no swing of the glow is a flash
 * at any rate.
 */
const CAP = 1.16;
/**
 * A clear pulse: half the cap's lift, as much as 9.0.850 lifted ordinary
 * bass in all (its test asked for more than 1.08 at -60 dB).
 */
const PULSE = 0.08;
/** Smaller steps back do not end a rise. */
const TURN = 0.005;
/** Sparse kick-led music: 100 ms kicks well above a quiet bass bed. */
const KICK_MS = 100;
const KICK_DB = -42;
const BED_DB = -65;

interface BrightnessSample {
  t: number;
  value: number;
}

function fakeAnalyser(sampleRate = 48000): AnalyserNode {
  return {
    frequencyBinCount: 2048,
    fftSize: 4096,
    context: { sampleRate },
    smoothingTimeConstant: 0.8,
    getFloatFrequencyData(data: Float32Array) {
      mocks.reads++;
      data.fill(-100);
      for (let i = 0; (i * sampleRate) / 4096 < 140; i++) data[i] = mocks.bassDb;
    },
  } as unknown as AnalyserNode;
}

function motionQuery(matches = false) {
  const listeners = new Set<() => void>();
  return {
    matches,
    addEventListener: vi.fn((_: string, listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_: string, listener: () => void) => listeners.delete(listener)),
    change(next: boolean) {
      this.matches = next;
      for (const listener of listeners) listener();
    },
  };
}

function brightness(target: HTMLElement): number {
  const match = /^brightness\(([\d.]+)\)$/u.exec(target.style.filter);
  return match ? Number(match[1]) : 1;
}

/** Reads each frame for `durationMs`, setting the bass level of each frame first. */
function readFrames(
  target: HTMLElement,
  durationMs: number,
  levelAt: (t: number) => number,
): BrightnessSample[] {
  const trace: BrightnessSample[] = [];
  for (let t = 0; t < durationMs; t += FRAME_MS) {
    mocks.bassDb = levelAt(t);
    vi.advanceTimersByTime(FRAME_MS);
    trace.push({ t: t + FRAME_MS, value: brightness(target) });
  }
  return trace;
}

/** Settles the bass bed for 3 s, then kicks on every beat and reads each frame. */
function playKicks(
  target: HTMLElement,
  bpm: number,
  durationMs: number,
  kickDb = KICK_DB,
  bedDb = BED_DB,
): BrightnessSample[] {
  mocks.bassDb = bedDb;
  vi.advanceTimersByTime(3_000);
  const beatMs = 60_000 / bpm;
  return readFrames(target, durationMs, (t) => (t % beatMs < KICK_MS ? kickDb : bedDb));
}

function peakOf(trace: readonly BrightnessSample[]): number {
  return Math.max(...trace.map((sample) => sample.value));
}

/** Each rise from a trough to the next peak, with the time it starts. */
function rises(trace: readonly BrightnessSample[]): { start: number; size: number }[] {
  const found: { start: number; size: number }[] = [];
  let trough = trace[0]!;
  let peak = trace[0]!;
  let rising = false;
  for (const sample of trace) {
    if (rising) {
      if (sample.value >= peak.value) peak = sample;
      else if (peak.value - sample.value > TURN) {
        found.push({ start: trough.t, size: peak.value - trough.value });
        rising = false;
        trough = sample;
      }
    } else if (sample.value <= trough.value) trough = sample;
    else if (sample.value - trough.value > TURN) {
      rising = true;
      peak = sample;
    }
  }
  if (rising) found.push({ start: trough.t, size: peak.value - trough.value });
  return found;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    setTimeout(() => callback(Date.now()), FRAME_MS),
  );
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => clearTimeout(handle));
  resetState();
  setState('playback.mode', 'file');
  setState('playback.activity', 'playing');
  mocks.analyser = fakeAnalyser();
  mocks.bassDb = -100;
  mocks.reads = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('screensaver bass glow', () => {
  it.each(['file', 'system-audio'] as const)(
    'makes ordinary %s bass perceptible with a fast attack and a slower release',
    (mode) => {
      setState('playback.mode', mode);
      const target = document.createElement('iframe');
      const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);
      vi.advanceTimersByTime(200);
      expect(target.style.filter).toBe('');

      mocks.bassDb = -60;
      vi.advanceTimersByTime(100);
      const attacked = brightness(target);
      expect(attacked).toBeGreaterThan(1.075);
      vi.advanceTimersByTime(100);
      const peak = brightness(target);
      expect(peak).toBeGreaterThanOrEqual(attacked);
      expect(peak).toBeGreaterThan(1.1);
      expect(peak).toBeLessThanOrEqual(CAP);

      mocks.bassDb = -100;
      vi.advanceTimersByTime(100);
      // 100 ms after the kick ends, most of the lift remains (release is slower than attack).
      expect(brightness(target) - 1).toBeGreaterThan((peak - 1) * 0.55);
      vi.advanceTimersByTime(4_000);
      expect(target.style.filter).toBe('');

      stop();
    },
  );

  it('keeps beats visibly distinct above a continuous bass bed', () => {
    const target = document.createElement('iframe');
    const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);

    // Dense track bed around -55 dB settles to a low ambient glow instead of pinning high.
    mocks.bassDb = -55;
    vi.advanceTimersByTime(2_000);
    const bed = brightness(target);
    expect(bed).toBeGreaterThan(1.004);
    expect(bed).toBeLessThan(1.038);

    // A +13 dB kick above that bed produces a clear brightness surge.
    mocks.bassDb = -42;
    vi.advanceTimersByTime(120);
    const kick = brightness(target);
    expect(kick - bed).toBeGreaterThan(0.059);
    expect(kick).toBeLessThanOrEqual(CAP);

    stop();
  });

  it('keeps the bass response consistent below 140 Hz across sample rates', () => {
    const measured = [44100, 48000, 96000].map((sampleRate) => {
      mocks.analyser = fakeAnalyser(sampleRate);
      mocks.bassDb = -60;
      const target = document.createElement('div');
      const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);
      // Read after the opening swell leaves its capped attack, so the level of
      // the band rather than the cap sets the brightness: averaging one bin
      // above 140 Hz would read lower here.
      vi.advanceTimersByTime(1_000);
      const value = brightness(target);
      stop();
      return value;
    });
    for (const value of measured) expect(value).toBeCloseTo(1.082, 2);
    expect(measured[1]).toBeCloseTo(measured[0]!, 3);
    expect(measured[2]).toBeCloseTo(measured[0]!, 3);
  });

  it('never brightens past the cap, from full-scale bass to kicks at 60 to 240 BPM', () => {
    // The highest reading of each input, listed when it passes the cap.
    const peaks: Record<string, number> = {};
    const play = (label: string, run: (target: HTMLElement) => BrightnessSample[]) => {
      const target = document.createElement('iframe');
      const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);
      peaks[label] = peakOf(run(target));
      stop();
    };

    // The adaptive floor starts at zero, so bass arriving from silence opens
    // with the largest swell, up to full scale and past it.
    for (const db of [-60, -30, 0, 40]) {
      play(`opening swell at ${db} dB`, (target) => readFrames(target, 2_000, () => db));
    }
    // Sparse kicks over a quiet bed, and full-scale kicks over silence.
    for (let bpm = 60; bpm <= 240; bpm += 30) {
      play(`${bpm} BPM kicks on a quiet bed`, (target) => playKicks(target, bpm, 4_000));
      play(`${bpm} BPM full-scale kicks`, (target) => playKicks(target, bpm, 4_000, 0, -100));
    }
    // Any level from silence to past full scale, changing every frame.
    let seed = 1;
    play('random levels', (target) =>
      readFrames(target, 6_000, () => {
        seed = (seed * 48_271) % 2_147_483_647;
        return -100 + (seed / 2_147_483_647) * 140;
      }),
    );

    expect(Object.entries(peaks).filter(([, peak]) => peak > CAP + READING_ROUNDING)).toEqual([]);
  });

  it('keeps a clear pulse on every kick at 120 BPM', () => {
    const target = document.createElement('iframe');
    const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);

    // Each kick lifts the glow by more than PULSE above the bed it starts from.
    const pulses = rises(playKicks(target, 120, 4_000)).map((rise) => rise.size);
    expect(pulses).toHaveLength(8);
    expect(Math.min(...pulses)).toBeGreaterThan(PULSE);
    stop();
  });

  it('rejects the noise floor and caps even over-range input at 16 percent', () => {
    const target = document.createElement('div');
    mocks.bassDb = -95;
    const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);
    vi.advanceTimersByTime(500);
    expect(target.style.filter).toBe('');

    mocks.bassDb = 40;
    vi.advanceTimersByTime(1_000);
    expect(brightness(target)).toBe(CAP);
    stop();
  });

  it('samples the analyser at no more than 30 Hz', () => {
    const target = document.createElement('div');
    const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);
    vi.advanceTimersByTime(1_000);
    expect(mocks.reads).toBeGreaterThan(15);
    expect(mocks.reads).toBeLessThanOrEqual(31);
    stop();
  });

  it.each([59.94, 60, 120])('keeps its 30Hz sampling phase on a %sHz display', (refreshRate) => {
    let queued: FrameRequestCallback | null = null;
    let frameId = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      queued = callback;
      return ++frameId;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      queued = null;
    });
    const times: number[] = [];
    let now = 0;
    const analyser = mocks.analyser!;
    const read = analyser.getFloatFrequencyData.bind(analyser);
    analyser.getFloatFrequencyData = (data) => {
      times.push(now);
      read(data);
    };
    const stop = startScreensaverBassGlow(
      document.createElement('div'),
      motionQuery() as unknown as MediaQueryList,
    );
    const frameMs = 1000 / refreshRate;
    for (let frame = 0; frame * frameMs < 10_000; frame++) {
      now = frame * frameMs;
      const callback = queued as FrameRequestCallback | null;
      queued = null;
      callback?.(now);
    }
    expect(times.length).toBeGreaterThanOrEqual(299);
    expect(times.length).toBeLessThanOrEqual(301);
    const gaps = times.slice(1).map((time, i) => time - times[i]!);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(1000 / 30 + frameMs + 0.001);
    stop();
    expect(queued).toBeNull();
  });

  it('stays unfiltered for reduced motion and turns off at once when it is enabled', () => {
    const target = document.createElement('div');
    const motion = motionQuery(true);
    mocks.bassDb = -2;
    const stop = startScreensaverBassGlow(target, motion as unknown as MediaQueryList);
    vi.advanceTimersByTime(500);
    expect(target.style.filter).toBe('');
    expect(mocks.reads).toBe(0);

    motion.change(false);
    vi.advanceTimersByTime(300);
    expect(brightness(target)).toBeGreaterThan(1);
    motion.change(true);
    vi.advanceTimersByTime(20);
    expect(target.style.filter).toBe('');
    stop();
  });

  it('never reacts to YouTube and idles while nothing plays', () => {
    const target = document.createElement('div');
    mocks.bassDb = -2;
    setState('playback.mode', 'youtube');
    const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);
    vi.advanceTimersByTime(500);
    expect(target.style.filter).toBe('');
    expect(mocks.reads).toBe(0);

    setState('playback.mode', 'file');
    vi.advanceTimersByTime(300);
    expect(brightness(target)).toBeGreaterThan(1);

    setState('playback.activity', 'paused');
    vi.advanceTimersByTime(4_000);
    expect(target.style.filter).toBe('');
    const reads = mocks.reads;
    vi.advanceTimersByTime(1_000);
    expect(mocks.reads).toBe(reads);
    expect(vi.getTimerCount()).toBe(0);
    stop();
  });

  it('clears the reaction while hidden and samples fresh audio on return', () => {
    const target = document.createElement('div');
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    mocks.bassDb = -60;
    const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);
    vi.advanceTimersByTime(150);
    expect(brightness(target)).toBeGreaterThan(1.08);

    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(target.style.filter).toBe('');
    const reads = mocks.reads;
    vi.advanceTimersByTime(1_000);
    expect(mocks.reads).toBe(reads);
    expect(vi.getTimerCount()).toBe(0);

    mocks.bassDb = -100;
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(100);
    expect(target.style.filter).toBe('');
    expect(mocks.reads).toBeGreaterThan(reads);
    stop();
  });

  it('removes the filter and every listener when stopped', () => {
    const target = document.createElement('div');
    const motion = motionQuery();
    mocks.bassDb = -2;
    const listenersBefore = bus.debug();
    const stop = startScreensaverBassGlow(target, motion as unknown as MediaQueryList);
    vi.advanceTimersByTime(300);
    expect(brightness(target)).toBeGreaterThan(1);

    stop();
    expect(target.style.filter).toBe('');
    expect(motion.removeEventListener).toHaveBeenCalled();
    expect(bus.debug()).toEqual(listenersBefore);
    expect(vi.getTimerCount()).toBe(0);
  });
});
