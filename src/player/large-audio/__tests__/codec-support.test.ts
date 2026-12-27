import { ALL_FORMATS, HLS, type InputFormat } from 'mediabunny';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isLargeAudioFormatError } from '../format-error.ts';
import { openLargeAudioTrack } from '../index.ts';

const mocks = vi.hoisted(() => ({
  codec: 'opus' as string | null,
  internalCodecId: null as string | null,
  format: 'mp4',
  inputFormats: null as readonly InputFormat[] | null,
  dispose: vi.fn(),
  canDecode: vi.fn(async () => true),
  firstTimestamp: vi.fn(async () => 0),
  decoderConfig: vi.fn(async () => ({
    codec: 'mp4a.40.42',
    sampleRate: 48000,
    numberOfChannels: 2,
  })),
}));

vi.mock('mediabunny', async (importOriginal) => {
  const original = await importOriginal<typeof import('mediabunny')>();
  return {
    ...original,
    Input: class {
      constructor(options: { formats: readonly InputFormat[] }) {
        mocks.inputFormats = options.formats;
      }
      async getFormat() {
        if (mocks.format === 'mp4') return new original.Mp4InputFormat();
        if (mocks.format === 'quicktime') return new original.QuickTimeInputFormat();
        if (mocks.format === 'mpegts') return new original.MpegTsInputFormat();
        return new original.MatroskaInputFormat();
      }
      async getPrimaryAudioTrack() {
        return {
          getCodec: async () => mocks.codec,
          getInternalCodecId: async () => mocks.internalCodecId,
          canDecode: mocks.canDecode,
          getFirstTimestamp: mocks.firstTimestamp,
          getDecoderConfig: mocks.decoderConfig,
        };
      }
      dispose = mocks.dispose;
    },
  };
});

afterEach(() => vi.clearAllMocks());
beforeEach(() => {
  mocks.format = 'mp4';
  mocks.inputFormats = null;
  mocks.internalCodecId = null;
  mocks.decoderConfig.mockResolvedValue({
    codec: 'mp4a.40.42',
    sampleRate: 48000,
    numberOfChannels: 2,
  });
});

describe('bounded engine codec eligibility', () => {
  it.each(['opus', 'vorbis'])(
    'refuses unverified %s timing before decoding or scanning the track',
    async (codec) => {
      mocks.codec = codec;
      await expect(openLargeAudioTrack(new Blob([new Uint8Array(32)]))).rejects.toThrow(
        `Unsupported large audio codec: ${codec}`,
      );
      expect(mocks.canDecode).not.toHaveBeenCalled();
      expect(mocks.firstTimestamp).not.toHaveBeenCalled();
      expect(mocks.dispose).toHaveBeenCalledOnce();
    },
  );
  it('refuses an unverified AAC profile before decoding or scanning the track', async () => {
    mocks.codec = 'aac';
    await expect(openLargeAudioTrack(new Blob([new Uint8Array(32)]))).rejects.toThrow(
      'Unsupported large AAC profile',
    );
    expect(mocks.canDecode).not.toHaveBeenCalled();
    expect(mocks.firstTimestamp).not.toHaveBeenCalled();
    expect(mocks.dispose).toHaveBeenCalledOnce();
  });

  it.each(['quicktime', 'mpegts', 'matroska'])(
    'refuses unverified AAC container %s',
    async (format) => {
      mocks.codec = 'aac';
      mocks.format = format;
      mocks.decoderConfig.mockResolvedValue({
        codec: 'mp4a.40.2',
        sampleRate: 48000,
        numberOfChannels: 2,
      });
      await expect(openLargeAudioTrack(new Blob([new Uint8Array(32)]))).rejects.toThrow(
        'Unsupported large AAC container',
      );
      expect(mocks.canDecode).not.toHaveBeenCalled();
      expect(mocks.firstTimestamp).not.toHaveBeenCalled();
      expect(mocks.dispose).toHaveBeenCalledOnce();
    },
  );
});

describe('a refusal that no new copy of the file changes', () => {
  const open = (blob = new Blob([new Uint8Array(32)])): Promise<unknown> =>
    openLargeAudioTrack(blob).then(
      () => null,
      (error: unknown) => error,
    );

  it.each([
    ['Opus', 'opus', null, true],
    ['Vorbis', 'vorbis', null, true],
    ['ALAC', null, 'alac', true],
    ['an AAC profile', 'aac', null, true],
    // The header of a damaged file names no codec, or one that nobody knows.
    ['no codec', null, null, false],
    ['an unknown codec', null, '\u0001\u0002ab', false],
  ])('tells %s from a damaged file', async (_label, codec, internalCodecId, refused) => {
    mocks.codec = codec;
    mocks.internalCodecId = internalCodecId;
    const error = await open();
    expect(error).toBeInstanceOf(Error);
    expect(isLargeAudioFormatError(error)).toBe(refused);
  });

  it.each([
    ['AIFF', 'FORM\u0000\u0000\u0000\u0020AIFFCOMM', true],
    ['AIFF-C', 'FORM\u0000\u0000\u0000\nAIFCFVER', true],
    ['CAF', 'caff\u0000\u0001\u0000\u0000desc', true],
    ['another IFF file', 'FORM\u0000\u0000\u0000\u00208SVXVHDR', false],
  ])('names the container of %s', async (_label, header, refused) => {
    mocks.codec = null;
    expect(isLargeAudioFormatError(await open(new Blob([header])))).toBe(refused);
    expect(mocks.dispose).toHaveBeenCalledOnce();
  });

  it('keeps an audio track without a readable AAC configuration retryable', async () => {
    mocks.codec = 'aac';
    mocks.decoderConfig.mockResolvedValue(null as never);
    expect(isLargeAudioFormatError(await open())).toBe(false);
  });
});

describe('bounded engine container detection', () => {
  it('detects every Mediabunny container except the HLS playlist demuxer, in Mediabunny order', async () => {
    mocks.codec = 'opus';
    await expect(openLargeAudioTrack(new Blob([new Uint8Array(32)]))).rejects.toThrow(
      'Unsupported large audio codec: opus',
    );
    const expected = ALL_FORMATS.filter((format) => format !== HLS);
    expect(mocks.inputFormats).not.toContain(HLS);
    expect(mocks.inputFormats).toHaveLength(expected.length);
    expected.forEach((format, index) => expect(mocks.inputFormats?.[index]).toBe(format));
  });
});
