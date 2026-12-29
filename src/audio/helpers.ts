/**
 * MUSIXQUARE — Web Audio Helpers
 *
 * Native Web Audio utilities for parameter ramps, graph cleanup, impulse
 * responses, crossfades, stereo width, and cascaded filters.
 */

import { getAudioContext } from './context.ts';
import {
  FREQ_FULL_RANGE,
  FULL_RANGE_NYQUIST_RATIO,
  REVERB_IR_DAMPING_BLOCK_SIZE,
  REVERB_IR_DAMPING_END_FREQ,
  REVERB_IR_DAMPING_START_FREQ,
  REVERB_IR_MIN_BUFFER_SECONDS,
} from './constants.ts';

/**
 * Return a "no audible low-pass" cutoff for the current output sample rate.
 *
 * The UI still presents 20 kHz as the top of the audible band, but the engine
 * should preserve ultrasonic source content when the browser/device runs above
 * 40 kHz. The 0.49 ratio sits just below Nyquist for stable BiquadFilterNode
 * behavior: 44.1 kHz -> 21.6 kHz, 48 kHz -> 23.5 kHz.
 */
export function getFullRangeFrequency(sampleRate?: number): number {
  if (!Number.isFinite(sampleRate) || !sampleRate || sampleRate <= 0) return FREQ_FULL_RANGE;
  return sampleRate * FULL_RANGE_NYQUIST_RATIO;
}

export function clampFilterFrequency(frequency: number, sampleRate?: number): number {
  const safeFrequency = Number.isFinite(frequency) ? Math.max(1, frequency) : FREQ_FULL_RANGE;
  return Math.min(safeFrequency, getFullRangeFrequency(sampleRate));
}

// ─── Parameter Ramping ──────────────────────────────────────────

/**
 * Smoothly ramp an AudioParam to a target value over time. A positive ramp
 * may first hold the current value for `delay` seconds.
 */
export function rampParam(
  param: AudioParam,
  targetValue: number,
  rampTime: number,
  delay = 0,
): void {
  const ctx = getAudioContext();
  const now = ctx.currentTime;
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now + delay);
  if (rampTime <= 0) {
    param.value = targetValue;
  } else {
    param.linearRampToValueAtTime(targetValue, now + delay + rampTime);
  }
}

// ─── Node Cleanup ───────────────────────────────────────────────

/**
 * Safely disconnect an AudioNode.
 * Native nodes are garbage-collected after disconnect + deref.
 */
export function safeDisconnect(node: AudioNode | null): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    /* already disconnected */
  }
}

// ─── Exciter Curve ──────────────────────────────────────────────

/**
 * Build a tanh saturation curve for the harmonic exciter's
 * WaveShaperNode. tanh keeps the transition smooth (no hard clip
 * spikes), and the final normalization keeps the downstream mix gain
 * predictable.
 *
 * The default zero bias keeps the transfer curve symmetric, which keeps
 * the virtual treble return cleaner on noisy cymbal/hat material. A
 * non-zero bias is still supported for experiments with even harmonics.
 */
export function makeExciterCurve(
  drive: number,
  length = 4096,
  bias = 0.0,
): Float32Array<ArrayBuffer> {
  // Float32Array<ArrayBuffer> (not the wider <ArrayBufferLike> default) so the
  // result is assignable directly to WaveShaperNode.curve under strict TS lib types.
  const curve = new Float32Array(length);
  const safeDrive = Number.isFinite(drive) ? Math.max(0.1, Math.min(12, drive)) : 1;
  const safeBias = Number.isFinite(bias) ? Math.max(-0.95, Math.min(0.95, bias)) : 0;
  const zero = Math.tanh(safeDrive * safeBias);
  let maxAbs = 0;

  for (let i = 0; i < length; i++) {
    const x = (i / (length - 1)) * 2 - 1;
    const y = Math.tanh(safeDrive * (x + safeBias)) - zero;
    curve[i] = y;
    maxAbs = Math.max(maxAbs, Math.abs(y));
  }

  if (maxAbs > 0) {
    for (let i = 0; i < length; i++) curve[i] /= maxAbs;
  }

  return curve as Float32Array<ArrayBuffer>;
}

// ─── Reverb IR Generation ───────────────────────────────────────

/**
 * Generate a stereo impulse response buffer for ConvolverNode.
 * Generation is synchronous.
 *
 * ConvolverNode normalization averages the impulse over the whole buffer, so
 * the wet level follows the buffer length. A decay below one second is padded
 * with trailing silence to keep the level of one second: at full mix the wet
 * path is all that is heard, and it would fade almost to nothing. Pre-delay is
 * a DelayNode in front of the convolver, because leading zeros would raise the
 * level in the same way as the pre-delay grows.
 *
 * @param decay - Reverb tail length in seconds (e.g. 5.0)
 * @returns AudioBuffer with exponentially decaying noise
 */
export function generateReverbIR(decay: number): AudioBuffer {
  const ctx = getAudioContext();
  const sampleRate = ctx.sampleRate;

  // Every way to set the decay stops at 10 s. The wider bound here only keeps
  // a wrong value from allocating an endless buffer.
  const clampedDecay = Math.max(0.01, Math.min(30, decay));
  const decaySamples = Math.max(1, Math.floor(clampedDecay * sampleRate));

  const bufferSamples = Math.max(
    decaySamples,
    Math.floor(REVERB_IR_MIN_BUFFER_SECONDS * sampleRate),
  );

  const buffer = ctx.createBuffer(2, bufferSamples, sampleRate);

  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  const startCutoff = clampFilterFrequency(REVERB_IR_DAMPING_START_FREQ, sampleRate);
  const endCutoff = Math.min(
    startCutoff,
    clampFilterFrequency(REVERB_IR_DAMPING_END_FREQ, sampleRate),
  );
  const cutoffRatio = endCutoff / startCutoff;
  const rt60 = Math.log(1000);
  const decayCoeff = Math.exp(-rt60 / decaySamples);
  let envelope = 1;
  let filteredL = 0;
  let filteredR = 0;
  let filterAlpha = 1 - Math.exp((-2 * Math.PI * startCutoff) / sampleRate);

  // White noise through a time-varying one-pole low-pass gives the tail
  // frequency-dependent air absorption instead of only turning down volume.
  for (let n = 0; n < decaySamples; n++) {
    if (n % REVERB_IR_DAMPING_BLOCK_SIZE === 0) {
      const progress = n / Math.max(1, decaySamples - 1);
      const cutoffProgress = Math.pow(progress, 0.72);
      const cutoff = startCutoff * Math.pow(cutoffRatio, cutoffProgress);
      filterAlpha = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
    }

    filteredL += (Math.random() * 2 - 1 - filteredL) * filterAlpha;
    filteredR += (Math.random() * 2 - 1 - filteredR) * filterAlpha;

    left[n] = filteredL * envelope;
    right[n] = filteredR * envelope;
    envelope *= decayCoeff;
  }

  return buffer;
}

// ─── CrossFade ──────────────────────────────────────────────────

/**
 * Equal-power crossfade between two signal paths.
 *
 * fade=0 → fully A (dry), fade=1 → fully B (wet)
 */
export interface CrossFadeGraph {
  a: GainNode; // Dry input
  b: GainNode; // Wet input
  output: GainNode; // Mixed output
}

export function createCrossFade(initialFade = 0): CrossFadeGraph {
  const ctx = getAudioContext();
  const a = ctx.createGain();
  const b = ctx.createGain();
  const output = ctx.createGain();

  a.connect(output);
  b.connect(output);

  a.gain.value = Math.cos((initialFade * Math.PI) / 2);
  b.gain.value = Math.sin((initialFade * Math.PI) / 2);

  return { a, b, output };
}

export function setCrossFade(cf: CrossFadeGraph, fade: number, rampTime: number): void {
  rampParam(cf.a.gain, Math.cos((fade * Math.PI) / 2), rampTime);
  rampParam(cf.b.gain, Math.sin((fade * Math.PI) / 2), rampTime);
}

// ─── Stereo Widener ─────────────────────────────────────────────

/**
 * Mid/Side stereo widener.
 *
 * width=0 → mono, width=0.5 → normal stereo, width=1 → max width
 * minMid keeps the middle at that gain or more, however large the width is.
 */
export interface StereoWidenerGraph {
  input: GainNode; // Connect source here
  output: ChannelMergerNode; // Connect from here
  setWidth(value: number, rampTime: number, minMid?: number): void;
  dispose(): void; // Disconnect all internal nodes
}

/** A gain that always renders two speaker channels: mono up-mixes, 5.1 down-mixes. */
export function createStereoGain(): GainNode {
  const node = getAudioContext().createGain();
  node.channelCount = 2;
  node.channelCountMode = 'explicit';
  node.channelInterpretation = 'speakers';
  return node;
}

export function createStereoWidener(initialWidth = 0.5): StereoWidenerGraph {
  const ctx = getAudioContext();

  // Input (stereo). The splitter below is fixed at explicit/discrete, and the
  // file route stays discrete for surround mode, so this input owns the
  // speaker mix: mono reaches both channels and 5.1 keeps its centre and
  // surrounds instead of keeping only the first two channels.
  const input = createStereoGain();
  const splitter = ctx.createChannelSplitter(2);
  input.connect(splitter);

  // Mid = (L + R) / 2
  const lToMid = ctx.createGain();
  const rToMid = ctx.createGain();
  lToMid.gain.value = 0.5;
  rToMid.gain.value = 0.5;
  splitter.connect(lToMid, 0);
  splitter.connect(rToMid, 1);

  const midSum = ctx.createGain();
  lToMid.connect(midSum);
  rToMid.connect(midSum);

  // Side = (L - R) / 2
  const lToSide = ctx.createGain();
  const rToSide = ctx.createGain();
  lToSide.gain.value = 0.5;
  rToSide.gain.value = -0.5;
  splitter.connect(lToSide, 0);
  splitter.connect(rToSide, 1);

  const sideSum = ctx.createGain();
  lToSide.connect(sideSum);
  rToSide.connect(sideSum);

  // Width control: scale mid vs side
  const midGain = ctx.createGain();
  const sideGain = ctx.createGain();
  midSum.connect(midGain);
  sideSum.connect(sideGain);

  midGain.gain.value = 1 - initialWidth;
  sideGain.gain.value = initialWidth;

  // Reconstruct: L = Mid + Side, R = Mid - Side
  const outL = ctx.createGain();
  const outR = ctx.createGain();
  const sideToR = ctx.createGain();
  sideToR.gain.value = -1; // Invert side for R channel

  midGain.connect(outL);
  sideGain.connect(outL);
  midGain.connect(outR);
  sideGain.connect(sideToR);
  sideToR.connect(outR);

  // Merge to stereo output
  const output = ctx.createChannelMerger(2);
  outL.connect(output, 0, 0);
  outR.connect(output, 0, 1);

  const allNodes: AudioNode[] = [
    input,
    splitter,
    lToMid,
    rToMid,
    midSum,
    lToSide,
    rToSide,
    sideSum,
    midGain,
    sideGain,
    outL,
    outR,
    sideToR,
    output,
  ];

  return {
    input,
    output,
    setWidth(value: number, rt: number, minMid = 0): void {
      rampParam(midGain.gain, Math.max(1 - value, minMid), rt);
      rampParam(sideGain.gain, value, rt);
    },
    dispose(): void {
      for (const n of allNodes) safeDisconnect(n);
    },
  };
}

// ─── Cascaded Filter ────────────────────────────────────────────

/**
 * Create cascaded BiquadFilterNodes for steeper rolloff.
 *
 * -12dB/oct = 1 stage (native default)
 * -24dB/oct = 2 stages cascaded
 */
export interface CascadedFilter {
  input: BiquadFilterNode; // Connect source here
  output: BiquadFilterNode; // Connect from here
  setFrequency(value: number, rampTime?: number): void;
  setQ(value: number): void;
  disconnect(): void;
}

export function createCascadedFilter(
  type: BiquadFilterType,
  frequency: number,
  stages: number,
  q?: number,
): CascadedFilter {
  const ctx = getAudioContext();
  const filters: BiquadFilterNode[] = [];

  for (let i = 0; i < stages; i++) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    if (q !== undefined) f.Q.value = q;
    filters.push(f);
    if (i > 0) filters[i - 1].connect(f);
  }

  return {
    input: filters[0],
    output: filters[filters.length - 1],
    setFrequency(value: number, rampTime?: number): void {
      for (const f of filters) {
        if (rampTime && rampTime > 0) {
          rampParam(f.frequency, value, rampTime);
        } else {
          f.frequency.value = value;
        }
      }
    },
    setQ(value: number): void {
      for (const f of filters) f.Q.value = value;
    },
    disconnect(): void {
      for (const f of filters) safeDisconnect(f);
    },
  };
}
