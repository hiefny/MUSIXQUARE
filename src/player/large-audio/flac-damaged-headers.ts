import { MAX_DAMAGED_SECONDS } from './damaged-packets.ts';

/** Offsets in the decoder configuration: "fLaC", a block header, then STREAMINFO. */
const STREAMINFO = 8;
const STREAMINFO_BYTES = 34;
const HEADER_BYTES = 16;
/** More than the demuxer reads ahead behind the last frame that it found. */
const READ_AHEAD_BYTES = 1024 * 1024;
const SCAN_BYTES = 1024 * 1024;
/**
 * Most frames replaced in one file. A file with more is left as it is: it is
 * hardly damage any more, and each frame costs time and memory on every device.
 */
const MAX_SILENT_FRAMES = 4096;

interface FrameHeader {
  readonly number: number;
  /** Everything from the sync code up to the checksum. */
  readonly bytes: Uint8Array;
  readonly numberLength: number;
}

interface FlacStream {
  readonly blockSize: number;
  readonly minFrameBytes: number;
  readonly maxFrameBytes: number;
  readonly totalSamples: number;
}

function crc8(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x80 ? 0x07 : 0)) & 0xff;
  }
  return crc;
}

/** Null for a stream whose blocks differ in size: its frames state no number. */
function readStreamInfo(description: Uint8Array): FlacStream | null {
  if (description.length < STREAMINFO + STREAMINFO_BYTES) return null;
  const view = new DataView(description.buffer, description.byteOffset + STREAMINFO);
  const blockSize = view.getUint16(0);
  if (blockSize === 0 || blockSize !== view.getUint16(2)) return null;
  const channels = ((view.getUint8(12) >> 1) & 0x07) + 1;
  return {
    blockSize,
    minFrameBytes: view.getUint32(4) >>> 8,
    // Unknown is 0: then as long as frames of plain samples can get.
    maxFrameBytes: view.getUint32(7) >>> 8 || blockSize * channels * 4 + HEADER_BYTES + 2,
    totalSamples: (view.getUint8(13) & 0x0f) * 2 ** 32 + view.getUint32(14),
  };
}

/** Read a frame header of a stream with blocks of one size, or null for other bytes. */
function readFrameHeader(bytes: Uint8Array, offset: number): FrameHeader | null {
  if (bytes[offset + 1] !== 0xf8 || (bytes[offset + 3] & 0x01) !== 0) return null;
  const first = bytes[offset + 4];
  const ones = Math.clz32(~(first << 24));
  if (ones === 1 || ones > 6) return null;
  const numberLength = Math.max(1, ones);
  let number = ones === 0 ? first : first & (0x7f >> ones);
  for (let index = 1; index < numberLength; index++) {
    const next = bytes[offset + 4 + index];
    if (next >> 6 !== 0b10) return null;
    number = number * 64 + (next & 0x3f);
  }
  const block = bytes[offset + 2] >> 4;
  const rate = bytes[offset + 2] & 0x0f;
  const blockLength = block === 6 ? 1 : block === 7 ? 2 : 0;
  const rateLength = rate === 12 ? 1 : rate === 13 || rate === 14 ? 2 : 0;
  const end = offset + 4 + numberLength + blockLength + rateLength;
  if (end >= bytes.length) return null;
  const header = bytes.slice(offset, end);
  return crc8(header) === bytes[end] ? { number, bytes: header, numberLength } : null;
}

function encodeFrameNumber(number: number): number[] {
  if (number < 0x80) return [number];
  const bytes: number[] = [];
  let rest = number;
  // The first byte holds one bit less for every byte that follows it.
  for (let room = 0x40; rest >= room; room >>= 1) {
    bytes.unshift(0x80 | (rest & 0x3f));
    rest = Math.floor(rest / 64);
  }
  return [((0xff << (7 - bytes.length)) & 0xff) | rest, ...bytes];
}

/**
 * A frame with a readable header and nothing to decode. The decoder reports it
 * as damaged, and damaged frames play as silence of their own length.
 */
function silentFrame(like: FrameHeader, number: number, minFrameBytes: number): BlobPart {
  const header = [
    ...like.bytes.subarray(0, 4),
    ...encodeFrameNumber(number),
    ...like.bytes.subarray(4 + like.numberLength),
  ];
  const frame = new Uint8Array(Math.max(minFrameBytes, header.length + HEADER_BYTES));
  frame.set(header);
  frame[header.length] = crc8(frame.subarray(0, header.length));
  return frame;
}

/**
 * The demuxer ends a FLAC track at a frame whose header is damaged, because it
 * finds no next frame there. Where the file states more samples than that and
 * goes on with a later frame soon enough, this returns the same audio with
 * silent frames in place of the damaged ones, or null when there is nothing to
 * replace. The last frame in front of the damage is replaced too: where it ends
 * is unknown. The result refers to the bytes of `blob` and does not copy them.
 */
export async function withDamagedFlacHeadersReplaced(
  blob: Blob,
  description: Uint8Array,
  found: { readonly samples: number; readonly sampleRate: number; readonly lastReadStart: number },
  assertCurrent: () => void,
): Promise<Blob | null> {
  const stream = readStreamInfo(description);
  if (!stream || stream.totalSamples - found.samples <= stream.blockSize) return null;
  const { blockSize, minFrameBytes, maxFrameBytes } = stream;
  const frameCount = Math.ceil(stream.totalSamples / blockSize);
  const lastNumber = Math.ceil(found.samples / blockSize) - 1;
  const parts: BlobPart[] = [];
  let keptFrom = 0;
  let silentFrames = 0;
  let last: { header: FrameHeader; start: number } | null = null;
  let position = Math.max(0, found.lastReadStart - READ_AHEAD_BYTES);
  scan: while (position < blob.size) {
    const bytes = new Uint8Array(
      await blob.slice(position, position + SCAN_BYTES + HEADER_BYTES).arrayBuffer(),
    );
    assertCurrent();
    for (
      let at = bytes.indexOf(0xff);
      at >= 0 && at < SCAN_BYTES;
      at = bytes.indexOf(0xff, at + 1)
    ) {
      const header = readFrameHeader(bytes, at);
      if (!header || header.number >= frameCount) continue;
      const start = position + at;
      if (!last) {
        if (header.number === lastNumber) last = { header, start };
        continue;
      }
      const missing = header.number - last.header.number;
      if (missing < 1) continue;
      // Too far behind the last frame: another file that was joined to this one.
      if (start - last.start > missing * maxFrameBytes) break scan;
      if (missing > 1) {
        if (missing * blockSize > MAX_DAMAGED_SECONDS * found.sampleRate) break scan;
        silentFrames += missing;
        // The file states the size of a frame itself, so that is limited too.
        if (silentFrames > MAX_SILENT_FRAMES || silentFrames * minFrameBytes > blob.size) {
          return null;
        }
        parts.push(blob.slice(keptFrom, last.start));
        for (let number = last.header.number; number < header.number; number++) {
          parts.push(silentFrame(last.header, number, minFrameBytes));
        }
        keptFrom = start;
      }
      last = { header, start };
    }
    position += SCAN_BYTES;
  }
  if (parts.length === 0) return null;
  return new Blob([...parts, blob.slice(keptFrom)], { type: blob.type });
}
