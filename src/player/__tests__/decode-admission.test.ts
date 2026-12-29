import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodedAudioBufferFootprintBytes,
  estimateBlobDecodeMemory,
  estimateDecodedPcmBytes,
  memoryReservationStatsForTests,
  reserveDecodeMemory,
  reserveEncodedReceiveMemory,
  reserveRemoteTransportMemory,
} from '../decode-admission.ts';

const MIB = 1024 * 1024;

afterEach(() => vi.unstubAllGlobals());

describe('AudioBuffer decode accounting', () => {
  it.each([
    ['ios', { userAgent: 'Mozilla/5.0 (iPhone)' }],
    [
      'ios',
      {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      },
    ],
    ['constrained', { userAgent: 'Mozilla/5.0 (Linux; Android 15) Mobile', deviceMemory: 8 }],
    ['constrained', { userAgent: 'desktop', deviceMemory: 4 }],
    ['standard', { userAgent: 'desktop' }],
    ['high-memory', { userAgent: 'desktop', deviceMemory: 8 }],
  ] as const)('puts a device in the %s tier (%o)', async (tier, device) => {
    vi.stubGlobal('navigator', device);
    const estimate = await estimateBlobDecodeMemory({ size: 1 } as Blob, {
      durationProbe: vi.fn().mockResolvedValue(1),
      channelCountProbe: vi.fn().mockResolvedValue(2),
    });
    expect(estimate.tier).toBe(tier);
  });

  it('estimates stereo Float32 PCM with decode headroom', () => {
    expect(estimateDecodedPcmBytes(60)).toBe(60 * 48_000 * 2 * 4 * 1.25);
    expect(estimateDecodedPcmBytes(Number.NaN)).toBe(0);
  });

  it('accounts for long decoded PCM and its encoded copies', async () => {
    const estimate = await estimateBlobDecodeMemory({ size: 1 * MIB } as Blob, {
      durationProbe: vi.fn().mockResolvedValue(600),
      channelCountProbe: vi.fn().mockResolvedValue(2),
      outputSampleRate: 48_000,
    });

    expect(estimate).toMatchObject({
      hasReliableMetadata: true,
      durationSeconds: 600,
      probedChannelCount: 2,
      estimatedPcmBytes: 600 * 48_000 * 2 * 4 * 1.25,
    });
    expect(estimate.ownDecodeFootprintBytes).toBe(estimate.estimatedPcmBytes + 2 * MIB);
  });

  it('uses a stereo accounting estimate when a supported container has no channel parser', async () => {
    const estimate = await estimateBlobDecodeMemory({ size: 4 * MIB } as Blob, {
      durationProbe: vi.fn().mockResolvedValue(60 * 60),
      channelCountProbe: vi.fn().mockResolvedValue(null),
    });

    expect(estimate).toMatchObject({
      durationSeconds: 60 * 60,
      probedChannelCount: null,
      channelCount: 2,
      hasReliableMetadata: true,
      estimatedPcmBytes: 60 * 60 * 48_000 * 2 * 4 * 1.25,
    });
  });

  it('does not fail closed when duration metadata is unavailable', async () => {
    const blob = { size: 4 * MIB } as Blob;

    await expect(
      estimateBlobDecodeMemory(blob, {
        durationProbe: vi.fn().mockResolvedValue(null),
      }),
    ).resolves.toMatchObject({
      durationSeconds: null,
      hasReliableMetadata: false,
      estimatedPcmBytes: 4 * MIB * 64,
    });
  });

  it('fails metadata probes open so the file still reaches the native decoder', async () => {
    await expect(
      estimateBlobDecodeMemory({ size: 2 * MIB } as Blob, {
        durationProbe: vi.fn().mockRejectedValue(new Error('duration parser crashed')),
        channelCountProbe: vi.fn().mockRejectedValue(new Error('header parser crashed')),
      }),
    ).resolves.toMatchObject({
      durationSeconds: null,
      probedChannelCount: null,
      hasReliableMetadata: false,
      estimatedPcmBytes: 2 * MIB * 64,
    });
  });

  it('bounds a stalled header probe so memory accounting cannot hold a decode forever', async () => {
    vi.useFakeTimers();
    try {
      const estimate = estimateBlobDecodeMemory({ size: 2 * MIB } as Blob, {
        durationProbe: vi.fn().mockResolvedValue(60),
        channelCountProbe: vi.fn(() => new Promise<number | null>(() => undefined)),
      });

      await vi.advanceTimersByTimeAsync(2_000);
      await expect(estimate).resolves.toMatchObject({
        durationSeconds: 60,
        probedChannelCount: null,
        hasReliableMetadata: true,
        channelCount: 2,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to the file size for an absurd metadata duration', async () => {
    await expect(
      estimateBlobDecodeMemory({ size: 2 * MIB } as Blob, {
        durationProbe: vi.fn().mockResolvedValue(Number.MAX_VALUE),
        channelCountProbe: vi.fn().mockResolvedValue(2),
      }),
    ).resolves.toMatchObject({
      hasReliableMetadata: false,
      estimatedPcmBytes: 2 * MIB * 64,
    });
  });

  it('measures a finished decode by its real frames, whatever its size', () => {
    const frames = (600 * MIB) / 4;
    expect(decodedAudioBufferFootprintBytes({ length: frames, numberOfChannels: 1 }, 1)).toBe(
      600 * MIB + 2,
    );
    expect(() => decodedAudioBufferFootprintBytes({ length: 0, numberOfChannels: 2 }, 1)).toThrow();
  });

  it('uses the AudioContext output rate and probed multichannel layout', async () => {
    const estimate = await estimateBlobDecodeMemory({ size: 1 * MIB } as Blob, {
      durationProbe: vi.fn().mockResolvedValue(60),
      channelCountProbe: vi.fn().mockResolvedValue(6),
      outputSampleRate: 96_000,
    });

    expect(estimate).toMatchObject({ channelCount: 6, outputSampleRate: 96_000 });
    expect(estimate.estimatedPcmBytes).toBe(60 * 96_000 * 6 * 4 * 1.25);
  });

  it('holds each decode in the ledger, with its real size once known, until it is released', () => {
    const first = reserveDecodeMemory(300 * MIB);
    const second = reserveDecodeMemory(200 * MIB);
    expect(memoryReservationStatsForTests().decodeBytes).toBe(500 * MIB);
    first.update(250 * MIB);
    expect(memoryReservationStatsForTests().decodeBytes).toBe(450 * MIB);
    first.release();
    first.update(1 * MIB);
    second.release();
    expect(memoryReservationStatsForTests().decodeBytes).toBe(0);
  });

  it('shrinks a finalized receive lease while retaining its encoded Blob bytes', () => {
    const receive = reserveEncodedReceiveMemory(80 * MIB);
    expect(memoryReservationStatsForTests().encodedReceiveBytes).toBe(160 * MIB);
    receive.markFinalized();
    expect(memoryReservationStatsForTests().encodedReceiveBytes).toBe(80 * MIB);
    receive.release();
    expect(memoryReservationStatsForTests()).toMatchObject({
      encodedReceiveBytes: 0,
      encodedReceiveCount: 0,
    });
  });

  it('atomically hands a remote transport peak to a retained encoded lease', () => {
    const file = { size: 80 * MIB } as Blob;
    const transport = reserveRemoteTransportMemory(file.size);
    expect(memoryReservationStatsForTests().remoteTransportBytes).toBe(160 * MIB);
    const retained = transport.handoffToRetainedEncoded(file, file.size);
    try {
      expect(memoryReservationStatsForTests()).toMatchObject({
        remoteTransportBytes: 0,
        encodedReceiveBytes: 80 * MIB,
        encodedReceiveCount: 1,
      });
    } finally {
      retained.release();
    }
    expect(memoryReservationStatsForTests().encodedReceiveCount).toBe(0);
  });
});
