import { describe, expect, it } from 'vitest';
import { withDamagedFlacHeadersReplaced } from '../flac-damaged-headers.ts';

const BLOCK_SIZE = 16;
const SAMPLE_RATE = 96_000;
const FRAME_BYTES = 40;

function crc8(bytes: readonly number[]): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x80 ? 0x07 : 0)) & 0xff;
  }
  return crc;
}

/** A FLAC header and only every `step`-th frame of what its header announces. */
function flacWithGaps(gaps: number, step: number, minFrameBytes = 0): Uint8Array<ArrayBuffer> {
  const totalSamples = (gaps * step + 1) * BLOCK_SIZE;
  const header = new Uint8Array(42);
  header.set([0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34]);
  const info = new DataView(header.buffer, 8);
  info.setUint16(0, BLOCK_SIZE);
  info.setUint16(2, BLOCK_SIZE);
  info.setUint32(4, minFrameBytes * 256);
  // 96 kHz, two channels, 16 bits, then the number of samples.
  info.setBigUint64(
    10,
    (BigInt(SAMPLE_RATE) << 44n) | (1n << 41n) | (15n << 36n) | BigInt(totalSamples),
  );
  const file = new Uint8Array(header.length + (gaps + 1) * FRAME_BYTES);
  file.set(header);
  for (let index = 0; index <= gaps; index++) {
    const number = index * step;
    const coded =
      number < 0x80
        ? [number]
        : number < 0x800
          ? [0xc0 | (number >> 6), 0x80 | (number & 0x3f)]
          : [0xe0 | (number >> 12), 0x80 | ((number >> 6) & 0x3f), 0x80 | (number & 0x3f)];
    const frame = [0xff, 0xf8, 0x60, 0x18, ...coded, BLOCK_SIZE - 1];
    file.set([...frame, crc8(frame)], header.length + index * FRAME_BYTES);
  }
  return file;
}

function repair(file: Uint8Array<ArrayBuffer>): Promise<Blob | null> {
  return withDamagedFlacHeadersReplaced(
    new Blob([file]),
    file.slice(0, 42),
    { samples: BLOCK_SIZE, sampleRate: SAMPLE_RATE, lastReadStart: 0 },
    () => {},
  );
}

describe('replacing the damaged frames of a FLAC', () => {
  it('fills every gap of a file with a few of them', async () => {
    const file = flacWithGaps(2, 2000);
    const repaired = await repair(file);
    expect(repaired).not.toBeNull();
    expect(repaired!.size).toBeGreaterThan(file.length + 2 * 1998 * 20);
  });

  // Every device that opens the track does this work, and anyone who may add
  // files decides what the file says.
  it('leaves a file alone that asks for too many silent frames', async () => {
    await expect(repair(flacWithGaps(3, 2000))).resolves.toBeNull();
  });

  it('leaves a file alone whose silent frames would be larger than the file', async () => {
    await expect(repair(flacWithGaps(1, 2, 10_000))).resolves.toBeNull();
    await expect(repair(flacWithGaps(1, 2, 60))).resolves.not.toBeNull();
  });
});
