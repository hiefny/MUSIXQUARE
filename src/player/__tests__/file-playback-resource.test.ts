/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCurrentAudioBuffer, liveAudioBufferCount, setCurrentAudioBuffer } from '../_state.ts';
import {
  isLargeAudioTrack,
  releaseFilePlaybackResource,
  retainFilePlaybackResource,
  type LargeAudioTrack,
} from '../file-playback-resource.ts';
import { createLargeFileSource } from '../large-file-source.ts';

function createTrack() {
  const dispose = vi.fn();
  const track: LargeAudioTrack = {
    kind: 'large-audio',
    duration: 3_600,
    sampleRate: 48_000,
    numberOfChannels: 2,
    length: 172_800_000,
    bufferedPcmBytes: 512 * 1024,
    prepare: vi.fn(async () => {}),
    createPlayback: vi.fn(() => ({ ended: false, stop: vi.fn(), disconnect: vi.fn() })),
    dispose,
  };
  return { track, dispose };
}

function nativeBuffer(): AudioBuffer {
  return {
    duration: 2,
    sampleRate: 48_000,
    numberOfChannels: 2,
    length: 96_000,
  } as AudioBuffer;
}

afterEach(() => setCurrentAudioBuffer(null));

describe('file playback resource ownership', () => {
  it('keeps decoder ownership until decode, state, output and demo snapshot leases all finish', () => {
    const { track, dispose } = createTrack();
    retainFilePlaybackResource(track); // Decode result waiting for publication.
    setCurrentAudioBuffer(track);
    const source = createLargeFileSource(track, {} as AudioContext, {} as AudioNode, vi.fn());
    retainFilePlaybackResource(track); // Demo snapshot survives state replacement.

    releaseFilePlaybackResource(track); // Decode commits its result.
    setCurrentAudioBuffer(null);
    expect(dispose).not.toHaveBeenCalled();
    source.stop();
    expect(dispose).not.toHaveBeenCalled();
    releaseFilePlaybackResource(track); // Abandoned snapshot.
    expect(dispose).toHaveBeenCalledExactlyOnceWith();
    source.stop();
    releaseFilePlaybackResource(track);
    expect(dispose).toHaveBeenCalledExactlyOnceWith();
  });

  it('retains a restored decoder before the demo snapshot releases its lease', () => {
    const { track, dispose } = createTrack();
    setCurrentAudioBuffer(track);
    retainFilePlaybackResource(track);
    setCurrentAudioBuffer(nativeBuffer());
    expect(dispose).not.toHaveBeenCalled();

    setCurrentAudioBuffer(track);
    releaseFilePlaybackResource(track);
    expect(getCurrentAudioBuffer()).toBe(track);
    expect(dispose).not.toHaveBeenCalled();
    setCurrentAudioBuffer(nativeBuffer());
    expect(dispose).toHaveBeenCalledExactlyOnceWith();
  });

  it('does not accumulate ownership when the current resource is published twice', () => {
    const { track, dispose } = createTrack();
    setCurrentAudioBuffer(track);
    setCurrentAudioBuffer(track);
    setCurrentAudioBuffer(null);
    expect(dispose).toHaveBeenCalledExactlyOnceWith();
  });

  it('counts a small track, but not a bounded one, as a native buffer', () => {
    const { track, dispose } = createTrack();
    const nativeBefore = liveAudioBufferCount().everSeen;
    setCurrentAudioBuffer(track);
    expect(isLargeAudioTrack(getCurrentAudioBuffer())).toBe(true);
    expect(liveAudioBufferCount().everSeen).toBe(nativeBefore);

    const small = nativeBuffer();
    setCurrentAudioBuffer(small);
    expect(isLargeAudioTrack(getCurrentAudioBuffer())).toBe(false);
    expect(liveAudioBufferCount().everSeen).toBe(nativeBefore + 1);
    expect(dispose).toHaveBeenCalledExactlyOnceWith();
    setCurrentAudioBuffer(small);
    expect(liveAudioBufferCount().everSeen).toBe(nativeBefore + 1);
  });

  it('keeps native buffers and null outside explicit decoder disposal', () => {
    const small = nativeBuffer();
    expect(() => {
      retainFilePlaybackResource(null);
      releaseFilePlaybackResource(null);
      retainFilePlaybackResource(small);
      releaseFilePlaybackResource(small);
      releaseFilePlaybackResource(small);
    }).not.toThrow();
    expect(isLargeAudioTrack(small)).toBe(false);
    expect(isLargeAudioTrack(null)).toBe(false);
  });
});
