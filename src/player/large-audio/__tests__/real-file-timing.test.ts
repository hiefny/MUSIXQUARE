import { readFile } from 'node:fs/promises';
import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input } from 'mediabunny';
import { describe, expect, it, vi } from 'vitest';
import type { LargeAudioTrack } from '../../file-playback-resource.ts';
import { openLargeAudioTrack } from '../index.ts';
import { useRealDecoderRuntime } from './__helpers__/real-decoder-runtime.ts';

useRealDecoderRuntime();

// Every chirp fixture encodes five seconds of a synthetic 44.1 kHz chirp
// (e2e/large-audio-codec-parity.test.ts, e2e/fixtures/large-audio-aac.md).
const SOURCE_RATE = 44_100;
const SOURCE_FRAMES = SOURCE_RATE * 5;
const MPEG_SYNTHESIS_DELAY = 529;

/**
 * The MP3 fixture's source in both channels: sin(2*PI*(220*t+40*t*t)) mixed
 * from mono to stereo at -3 dB, as the lossless FLAC fixture decodes.
 */
function chirp(frame: number): number {
  const time = frame / SOURCE_RATE;
  return Math.SQRT1_2 * Math.sin(2 * Math.PI * (220 * time + 40 * time * time));
}

/**
 * Schedule the track from a position to its end on a stopped sample clock and
 * place every source's PCM by frame, the way the bounded engine hands it to
 * Web Audio. A stopped clock gets no more than the engine's buffered seconds.
 */
async function render(track: LargeAudioTrack, from = 0): Promise<Float32Array[]> {
  const rate = track.sampleRate;
  const length = track.length - Math.round(from * rate);
  const channels = Array.from({ length: track.numberOfChannels }, () =>
    new Float32Array(length).fill(Number.NaN),
  );
  const errors: unknown[] = [];
  let scheduledEnd = 0;
  const context = {
    currentTime: 0,
    createBufferSource() {
      let startsAt = 0;
      let offset = 0;
      const source = {
        buffer: null as AudioBuffer | null,
        onended: null,
        connect() {},
        disconnect() {},
        start(when: number, at: number) {
          startsAt = when;
          offset = at;
        },
        stop(when?: number) {
          const buffer = source.buffer;
          if (when === undefined || !buffer) return;
          const end = Math.min(length, Math.round(when * rate));
          for (let frame = Math.round(startsAt * rate); frame < end; frame++) {
            const index = Math.round((frame / rate - startsAt + offset) * rate);
            channels.forEach((output, channel) => {
              output[frame] = buffer.getChannelData(channel)[index];
            });
          }
          scheduledEnd = Math.max(scheduledEnd, when);
        },
      };
      return source;
    },
  };
  await track.prepare(from);
  const playback = track.createPlayback({
    context: context as unknown as AudioContext,
    destination: {} as AudioNode,
    when: 0,
    offset: from,
    onended() {},
    onerror(error) {
      errors.push(error);
    },
  });
  try {
    await vi.waitFor(
      () => {
        expect(errors).toEqual([]);
        expect(scheduledEnd).toBeCloseTo(track.duration - from, 9);
      },
      { timeout: 10_000 },
    );
  } finally {
    playback.stop();
  }
  return channels;
}

async function openAndRender(
  bytes: Uint8Array,
  from = 0,
): Promise<{ duration: number; sampleRate: number; pcm: Float32Array[] }> {
  const track = await openLargeAudioTrack(new Blob([new Uint8Array(bytes)]));
  try {
    return {
      duration: track.duration,
      sampleRate: track.sampleRate,
      pcm: await render(track, from),
    };
  } finally {
    track.dispose();
  }
}

/** RMS distance from the source chirp, which starts at PCM frame `start`. */
function chirpDistance(pcm: Float32Array, start: number): number {
  let sum = 0;
  for (let frame = 0; frame < SOURCE_FRAMES; frame++) {
    sum += (pcm[start + frame] - chirp(frame)) ** 2;
  }
  return Math.sqrt(sum / SOURCE_FRAMES);
}

function maxDifference(left: Float32Array[], right: Float32Array[]): number {
  let max = 0;
  left.forEach((channel, index) => {
    for (let frame = 0; frame < channel.length; frame++) {
      max = Math.max(max, Math.abs(channel[frame] - right[index][frame]));
    }
  });
  return max;
}

/** Overwrite the coded samples of one packet and leave its header and the container intact. */
async function withDamagedPacket(
  original: Uint8Array,
  index: number,
): Promise<{ bytes: Uint8Array; timestamp: number; duration: number }> {
  const bytes = Buffer.from(original);
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(new Blob([new Uint8Array(original)])),
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error('Fixture has no audio track');
    let position = 0;
    for await (const packet of new EncodedPacketSink(track).packets()) {
      if (position++ !== index) continue;
      const offset = bytes.indexOf(packet.data);
      expect(offset).toBeGreaterThan(0);
      bytes.fill(0xff, offset + 20, offset + packet.data.length);
      return { bytes, timestamp: packet.timestamp, duration: packet.duration };
    }
  } finally {
    input.dispose();
  }
  throw new Error('Fixture has fewer packets');
}

/** The offset of the first `type` box from `start` to `end`. */
function findBox(bytes: Uint8Array, type: string, start: number, end: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = start; offset + 8 <= end;) {
    const size = view.getUint32(offset);
    if (String.fromCharCode(...bytes.subarray(offset + 4, offset + 8)) === type) return offset;
    if (size < 8) break;
    offset += size;
  }
  throw new Error(`Fixture has no ${type} box`);
}

/** Rewrite the first trak's tkhd track_ID and leave every other byte intact. */
function withTrackId(original: Uint8Array, id: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(original);
  const view = new DataView(bytes.buffer);
  const moov = findBox(bytes, 'moov', 0, bytes.length);
  const trak = findBox(bytes, 'trak', moov + 8, moov + view.getUint32(moov));
  const tkhd = findBox(bytes, 'tkhd', trak + 8, trak + view.getUint32(trak));
  const idOffset = tkhd + 8 + (bytes[tkhd + 8] === 1 ? 20 : 12);
  expect(view.getUint32(idOffset)).toBe(1);
  view.setUint32(idOffset, id);
  return bytes;
}

function box(type: string, ...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(parts.reduce((size, part) => size + part.length, 8));
  new DataView(bytes.buffer).setUint32(0, bytes.length);
  bytes.set(new TextEncoder().encode(type), 4);
  let offset = 8;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

function fields(length: number, write?: (view: DataView) => void): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  write?.(new DataView(bytes.buffer));
  return bytes;
}

/** A full-box payload: version 0, no flags, then 32-bit words. */
function words(...values: number[]): Uint8Array<ArrayBuffer> {
  return fields(4 + values.length * 4, (view) => {
    values.forEach((value, index) => view.setUint32(4 + index * 4, value));
  });
}

/**
 * A 'vide' trak with tkhd ID 1 and one 5 s, 16-byte sample in an unknown
 * format at `sampleOffset`. It needs a sample: FFmpeg, and so Chromium's
 * decodeAudioData, reads a trak without samples as a fragmented MP4 and then
 * ignores the edit lists of the traks after it.
 */
function videoTrak(sampleOffset: number): Uint8Array<ArrayBuffer> {
  const header = fields(84, (view) => {
    view.setUint32(0, 3); // Version 0, track enabled and in the movie.
    view.setUint32(12, 1);
    view.setUint32(20, 5000);
    view.setUint32(40, 0x10000); // Identity matrix.
    view.setUint32(56, 0x10000);
    view.setUint32(72, 0x40000000);
    view.setUint32(76, 16 << 16); // Width and height, 16.16 fixed point.
    view.setUint32(80, 16 << 16);
  });
  const handler = fields(25);
  handler.set(new TextEncoder().encode('vide'), 8);
  const entry = fields(78, (view) => {
    view.setUint16(6, 1); // data_reference_index
    view.setUint32(24, (16 << 16) | 16);
    view.setUint32(28, 0x480000);
    view.setUint32(32, 0x480000);
    view.setUint16(40, 1);
    view.setUint16(74, 24);
    view.setInt16(76, -1);
  });
  const samples = box(
    'stbl',
    box('stsd', words(1), box('xxxx', entry)),
    box('stts', words(1, 1, 5000)),
    box('stsc', words(1, 1, 1, 1)),
    box('stsz', words(0, 1, 16)),
    box('stco', words(1, sampleOffset)),
  );
  return box(
    'trak',
    box('tkhd', header),
    box(
      'mdia',
      box('mdhd', words(0, 0, 1000, 5000, 0)),
      box('hdlr', handler),
      box('minf', samples),
    ),
  );
}

/**
 * Put a 'vide' trak before the audio trak, whose tkhd ID becomes 2. moov is
 * the fixture's last box, so the sample offsets into mdat stay valid.
 */
function withVideoTrakFirst(original: Uint8Array): Uint8Array<ArrayBuffer> {
  const audio = withTrackId(original, 2);
  const view = new DataView(audio.buffer);
  const moov = findBox(audio, 'moov', 0, audio.length);
  const moovSize = view.getUint32(moov);
  expect(moov + moovSize).toBe(audio.length);
  const trak = findBox(audio, 'trak', moov + 8, moov + moovSize);
  const video = videoTrak(findBox(audio, 'mdat', 0, moov) + 8);
  const bytes = new Uint8Array(audio.length + video.length);
  bytes.set(audio.subarray(0, trak));
  bytes.set(video, trak);
  bytes.set(audio.subarray(trak), trak + video.length);
  new DataView(bytes.buffer).setUint32(moov, moovSize + video.length);
  return bytes;
}

describe('real Mediabunny and decoder timing of large files', () => {
  it('starts a LAME-tagged MP3 at its first source sample and ends at its last', async () => {
    const bytes = await readFile('e2e/fixtures/large-audio-chirp.mp3');
    const { duration, sampleRate, pcm } = await openAndRender(bytes);
    expect(sampleRate).toBe(SOURCE_RATE);
    expect(Math.abs(duration - SOURCE_FRAMES / SOURCE_RATE)).toBeLessThan(1 / SOURCE_RATE);
    // One frame of misalignment is about 0.031 RMS against this chirp.
    for (const channel of pcm) expect(chirpDistance(channel, 0)).toBeLessThan(0.003);
  });

  it('keeps the native MP3 timeline when only Mediabunny accepts the gapless tag', async () => {
    // A padding below the 529-sample decoder delay makes readMp3GaplessTrim
    // refuse the tag. Mediabunny 1.64+ still starts the packets at
    // -(delay + 529), and Chromium 159's decodeAudioData skips the same start
    // and trims no end: 221,231 frames with the chirp at frame 0.
    const bytes = await readFile('e2e/fixtures/large-audio-chirp.mp3');
    const tag = bytes.indexOf('Lavc', bytes.indexOf('Xing'));
    expect(tag).toBeGreaterThan(0);
    const delay = (bytes[tag + 21] << 4) | (bytes[tag + 22] >> 4);
    const padding = ((bytes[tag + 22] & 15) << 8) | bytes[tag + 23];
    expect({ delay, padding }).toEqual({ delay: 576, padding: 1260 });
    bytes[tag + 22] = (bytes[tag + 22] & 0xf0) | ((MPEG_SYNTHESIS_DELAY - 1) >> 8);
    bytes[tag + 23] = (MPEG_SYNTHESIS_DELAY - 1) & 0xff;
    const { duration, pcm } = await openAndRender(bytes);
    const decodedFrames = delay + SOURCE_FRAMES + padding;
    const nativeFrames = decodedFrames - (delay + MPEG_SYNTHESIS_DELAY);
    expect(Math.abs(duration - nativeFrames / SOURCE_RATE)).toBeLessThan(1 / SOURCE_RATE);
    for (const channel of pcm) expect(chirpDistance(channel, 0)).toBeLessThan(0.003);
  });

  describe('MP3 files that were joined byte by byte', () => {
    const id3v1 = new Uint8Array(128);
    id3v1.set(new TextEncoder().encode('TAG'));
    /** An ID3v2.3 tag whose picture bytes look like frames and like another tag. */
    const cover = (size: number, padding = 0): Uint8Array => {
      const tag = new Uint8Array(10 + size + padding).fill(0xff, 10, 10 + size);
      tag.set([0x49, 0x44, 0x33, 3, 0, 0]);
      for (let index = 0; index < 4; index++) tag[6 + index] = (size >> (21 - 7 * index)) & 127;
      tag.set([0x49, 0x44, 0x33, 3, 0, 0, 0, 3, 0, 0], 100);
      return tag;
    };
    const join = (parts: Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(parts));
    const durationOf = async (bytes: Uint8Array): Promise<number> => {
      const track = await openLargeAudioTrack(new Blob([new Uint8Array(bytes)]));
      track.dispose();
      return track.duration;
    };

    it.each([
      ['a long picture', 100_000, 0],
      ['a long picture and padding behind its tag', 100_000, 500],
    ])('play on behind %s', async (_label, size, padding) => {
      const mp3 = await readFile('e2e/fixtures/large-audio-chirp.mp3');
      const plain = await openAndRender(join([mp3, id3v1, mp3]), 4);
      expect(plain.duration).toBeGreaterThan(9.9);
      const joined = await openAndRender(join([mp3, id3v1, cover(size, padding), mp3]), 4);
      expect(joined.duration).toBe(plain.duration);
      expect(maxDifference(joined.pcm, plain.pcm)).toBe(0);
    });

    it('play every part when several of them carry a long picture', async () => {
      const mp3 = await readFile('e2e/fixtures/large-audio-chirp.mp3');
      const many = Array.from({ length: 80 }, () => mp3);
      const parts = [mp3, id3v1, cover(90_000), ...many, id3v1, cover(1_200_000), mp3];
      const plain = await durationOf(join([mp3, id3v1, ...many, id3v1, mp3]));
      expect(plain).toBeGreaterThan(400);
      expect(await durationOf(join(parts))).toBe(plain);
    });

    it('end with the last part when only other bytes follow a long picture', async () => {
      const mp3 = await readFile('e2e/fixtures/large-audio-chirp.mp3');
      const trailing = new Uint8Array(200_000).fill(0x55);
      expect(await durationOf(join([mp3, id3v1, cover(100_000), trailing]))).toBe(
        await durationOf(mp3),
      );
    });
  });

  it.each([
    // A codec with overlapping frames also loses the one after the damage.
    { file: 'large-audio-chirp.flac', index: 24, lostPackets: 1 },
    { file: 'large-audio-chirp-lc-stereo.m4a', index: 108, lostPackets: 2 },
    { file: 'large-audio-chirp-he-stereo.m4a', index: 55, lostPackets: 3 },
  ])('plays $file past one damaged packet on the same timeline', async (fixture) => {
    const original = await readFile(`e2e/fixtures/${fixture.file}`);
    const damaged = await withDamagedPacket(original, fixture.index);
    const intact = await openAndRender(original);
    const played = await openAndRender(damaged.bytes);
    expect(played.duration).toBe(intact.duration);
    // The edit list of an M4A moves its packets earlier by up to two of them.
    const from = Math.floor((damaged.timestamp - damaged.duration * 2) * intact.sampleRate);
    const to = Math.ceil(
      (damaged.timestamp + damaged.duration * (fixture.lostPackets + 1)) * intact.sampleRate,
    );
    const middle = played.pcm[0].subarray(from, to);
    expect(middle.reduce((count, value) => count + (value === 0 ? 1 : 0), 0)).toBeGreaterThan(900);
    const outside = (pcm: Float32Array[]): Float32Array[] =>
      pcm.flatMap((channel) => [channel.subarray(0, from), channel.subarray(to)]);
    expect(maxDifference(outside(played.pcm), outside(intact.pcm))).toBeLessThan(0.01);
  });

  describe('a FLAC whose frame headers are damaged', () => {
    const FLAC_FILE = 'e2e/fixtures/large-audio-chirp.flac';
    const BLOCK = 4608;
    /** Where frame `number`, below 128, starts: its header carries the number as it is. */
    const frameOffset = (bytes: Buffer, number: number): number => {
      const offset = bytes.indexOf(Buffer.from([0xff, 0xf8, 0x59, 0x88, number]));
      expect(offset).toBeGreaterThan(0);
      return offset;
    };
    const withDamagedHeaders = (original: Buffer, numbers: number[]): Buffer => {
      const bytes = Buffer.from(original);
      for (const number of numbers) bytes[frameOffset(original, number) + 3] ^= 0x10;
      return bytes;
    };

    it.each([
      { damaged: [20], silent: [[19, 20]] },
      { damaged: [1], silent: [[0, 1]] },
      {
        damaged: [12, 13, 30],
        silent: [
          [11, 13],
          [29, 30],
        ],
      },
    ])('plays on behind frames $damaged at the same time', async ({ damaged, silent }) => {
      const original = await readFile(FLAC_FILE);
      const intact = await openAndRender(original);
      const played = await openAndRender(withDamagedHeaders(original, damaged));
      expect(played.duration).toBe(intact.duration);
      const expected = intact.pcm.map((channel) => {
        const copy = channel.slice();
        for (const [first, last] of silent) copy.fill(0, first * BLOCK, (last + 1) * BLOCK);
        return copy;
      });
      expect(maxDifference(played.pcm, expected)).toBe(0);
    });

    it('starts behind the damage at the same place', async () => {
      const original = await readFile(FLAC_FILE);
      const intact = await openAndRender(original, 3);
      const played = await openAndRender(withDamagedHeaders(original, [20]), 3);
      expect(maxDifference(played.pcm, intact.pcm)).toBe(0);
    });

    it('still ends where it ended when nothing says that more follows', async () => {
      const original = await readFile(FLAC_FILE);
      const durationOf = async (bytes: Uint8Array): Promise<number> => {
        const track = await openLargeAudioTrack(new Blob([new Uint8Array(bytes)]));
        track.dispose();
        return track.duration;
      };
      const seconds = (frames: number): number => (frames * BLOCK) / SOURCE_RATE;
      const damaged = withDamagedHeaders(original, [20]);
      // A total of 0 means unknown.
      const unknownTotal = Buffer.from(damaged);
      unknownTotal[8 + 13] &= 0xf0;
      unknownTotal.fill(0, 8 + 14, 8 + 18);
      await expect(durationOf(unknownTotal)).resolves.toBeCloseTo(seconds(20), 6);

      const cutShort = original.subarray(0, frameOffset(original, 20));
      await expect(durationOf(cutShort)).resolves.toBeCloseTo(seconds(20), 6);
      await expect(durationOf(Buffer.concat([cutShort, original]))).resolves.toBeCloseTo(
        seconds(20),
        6,
      );
      await expect(durationOf(Buffer.concat([original, original]))).resolves.toBeCloseTo(5, 6);
    });
  });

  it.each(['lc-itunes', 'he-itunes'])(
    'keeps %s iTunes gapless timing when the audio tkhd track ID is not its position',
    async (name) => {
      const bytes = await readFile(`e2e/fixtures/large-audio-chirp-${name}.m4a`);
      const original = await openAndRender(bytes);
      const renumbered = await openAndRender(withTrackId(bytes, 7));
      expect(Math.abs(original.duration - SOURCE_FRAMES / SOURCE_RATE)).toBeLessThan(
        1 / original.sampleRate,
      );
      expect(renumbered.duration).toBe(original.duration);
      expect(maxDifference(renumbered.pcm, original.pcm)).toBe(0);
    },
  );

  it('keeps the he-stereo edit-list end when a video trak comes before the audio trak', async () => {
    const bytes = await readFile('e2e/fixtures/large-audio-chirp-he-stereo.m4a');
    const reordered = withVideoTrakFirst(bytes);
    // The audio track is Mediabunny's second track (id 2) and its first audio
    // track (number 1), so passing the id or counting every track would differ.
    // Chromium 159's decodeAudioData decodes this file to the original's 5 s.
    const input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(new Blob([reordered])),
    });
    try {
      const audio = await input.getPrimaryAudioTrack();
      expect((await input.getTracks()).map((track) => track.type)).toEqual(['video', 'audio']);
      expect({ id: audio?.id, number: audio?.number }).toEqual({ id: 2, number: 1 });
    } finally {
      input.dispose();
    }
    const original = await openAndRender(bytes);
    const withVideo = await openAndRender(reordered);
    expect(Math.abs(original.duration - SOURCE_FRAMES / SOURCE_RATE)).toBeLessThan(
      1 / original.sampleRate,
    );
    expect(withVideo.duration).toBe(original.duration);
    expect(maxDifference(withVideo.pcm, original.pcm)).toBe(0);
  });
});
