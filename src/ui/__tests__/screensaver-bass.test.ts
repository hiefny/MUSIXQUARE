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
/** The filter shows three decimals, so a difference of two readings may be off by 0.001. */
const BRIGHTNESS_ROUNDING = 0.001;
/**
 * WCAG 2.3.1 allows no more than three general flashes in any one second. On
 * the shipped clock backgrounds a rise of up to 0.15 in brightness stays under
 * the general flash threshold (a 0.1 change in relative luminance over a large
 * enough area), so only larger rises count as flashes.
 */
const FLASH_RISE = 0.15;
/** Smaller steps back do not end a rise or a fall. */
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

/** Settles the bass bed for 3 s, then kicks on every beat and reads each frame. */
function playKicks(target: HTMLElement, bpm: number, durationMs: number): BrightnessSample[] {
  mocks.bassDb = BED_DB;
  vi.advanceTimersByTime(3_000);
  const beatMs = 60_000 / bpm;
  const trace: BrightnessSample[] = [];
  for (let t = 0; t < durationMs; t += FRAME_MS) {
    mocks.bassDb = t % beatMs < KICK_MS ? KICK_DB : BED_DB;
    vi.advanceTimersByTime(FRAME_MS);
    trace.push({ t: t + FRAME_MS, value: brightness(target) });
  }
  return trace;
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
      expect(attacked).toBeGreaterThan(1.18);
      vi.advanceTimersByTime(100);
      const peak = brightness(target);
      expect(peak).toBeGreaterThanOrEqual(attacked);
      expect(peak).toBeGreaterThan(1.24);
      expect(peak).toBeLessThanOrEqual(1.38);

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
    expect(bed).toBeGreaterThan(1.01);
    expect(bed).toBeLessThan(1.09);

    // A +13 dB kick above that bed produces a clear brightness surge.
    mocks.bassDb = -42;
    vi.advanceTimersByTime(120);
    const kick = brightness(target);
    expect(kick - bed).toBeGreaterThan(0.14);
    expect(kick).toBeLessThanOrEqual(1.38);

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
    for (const value of measured) expect(value).toBeCloseTo(1.194, 2);
    expect(measured[1]).toBeCloseTo(measured[0]!, 3);
    expect(measured[2]).toBeCloseTo(measured[0]!, 3);
  });

  it('lets fast kicks flash no more than three times in any second', () => {
    const target = document.createElement('iframe');
    const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);

    const flashes = rises(playKicks(target, 210, 4_000))
      .filter((rise) => rise.size > FLASH_RISE + BRIGHTNESS_ROUNDING)
      .map((rise) => rise.start);
    // The kicks still flash, but never four times within one second. Each
    // pair listed is the start of the first and the fourth flash in ms.
    expect(flashes.length).toBeGreaterThan(0);
    expect(
      flashes
        .slice(3)
        .flatMap((start, i) => (start - flashes[i]! < 1_000 ? [[flashes[i], start]] : [])),
    ).toEqual([]);
    stop();
  });

  it('keeps a full pulse on every kick at 120 BPM', () => {
    const target = document.createElement('iframe');
    const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);

    // Two kicks a second stay under the flash limit, so none is held back.
    const pulses = rises(playKicks(target, 120, 4_000)).map((rise) => rise.size);
    expect(pulses).toHaveLength(8);
    expect(Math.min(...pulses)).toBeGreaterThan(FLASH_RISE + BRIGHTNESS_ROUNDING);
    stop();
  });

  it('rejects the noise floor and caps even over-range input at 38 percent', () => {
    const target = document.createElement('div');
    mocks.bassDb = -95;
    const stop = startScreensaverBassGlow(target, motionQuery() as unknown as MediaQueryList);
    vi.advanceTimersByTime(500);
    expect(target.style.filter).toBe('');

    mocks.bassDb = 40;
    vi.advanceTimersByTime(1_000);
    expect(brightness(target)).toBe(1.38);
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
    expect(brightness(target)).toBeGreaterThan(1.2);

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
