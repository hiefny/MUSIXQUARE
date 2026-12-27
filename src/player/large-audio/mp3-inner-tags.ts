import { readMp3FrameGeometry } from './mp3-gapless.ts';

const TAG_HEADER_BYTES = 10;
/** The demuxer finds the next frame by itself behind anything shorter than 64 KiB. */
const LONG_TAG_BYTES = 32 * 1024;
/** More than the demuxer searches and reads ahead behind the last frame that it found. */
const READ_AHEAD_BYTES = 1024 * 1024;
const SCAN_BYTES = 1024 * 1024;
const FRAME_SEARCH_BYTES = 4 * 1024;

async function read(blob: Blob, start: number, length: number): Promise<Uint8Array> {
  return new Uint8Array(await blob.slice(start, start + length).arrayBuffer());
}

/** Length of an ID3v2 tag from its header, 0 for other bytes. */
function readTagLength(bytes: Uint8Array, offset: number): number {
  if (
    offset + TAG_HEADER_BYTES > bytes.length ||
    bytes[offset] !== 0x49 ||
    bytes[offset + 1] !== 0x44 ||
    bytes[offset + 2] !== 0x33 ||
    bytes[offset + 3] < 2 ||
    bytes[offset + 3] > 4 ||
    (bytes[offset + 5] & 0x0f) !== 0
  )
    return 0;
  let size = 0;
  for (let index = offset + 6; index < offset + TAG_HEADER_BYTES; index++) {
    if (bytes[index] > 127) return 0;
    size = size * 128 + bytes[index];
  }
  const footer = bytes[offset + 3] === 4 && (bytes[offset + 5] & 0x10) !== 0;
  return TAG_HEADER_BYTES + size + (footer ? TAG_HEADER_BYTES : 0);
}

async function isFollowedByMp3(blob: Blob, position: number): Promise<boolean> {
  const bytes = await read(blob, position, FRAME_SEARCH_BYTES);
  // A tag writer may leave zero bytes behind the length that it states.
  const start = bytes.findIndex((value) => value !== 0);
  if (start < 0 || start + 4 > bytes.length) return false;
  // Some files carry a second tag behind the first.
  return readMp3FrameGeometry(bytes, start) !== null || readTagLength(bytes, start) > 0;
}

/**
 * MP3 files that were joined byte by byte keep the tags of each file. After an
 * ID3v1 tag the demuxer looks only 64 KiB further, so a longer ID3v2 tag (a
 * cover picture) ends the track there. Returns the same audio without the long
 * tags from the last read of the demuxer on, or null when there are none.
 * The result refers to the bytes of `blob` and does not copy them.
 */
export async function withoutLongInnerMp3Tags(
  blob: Blob,
  lastReadStart: number,
  assertCurrent: () => void,
): Promise<Blob | null> {
  const parts: Blob[] = [];
  let keptFrom = 0;
  let position = Math.max(1, lastReadStart - READ_AHEAD_BYTES);
  while (position + TAG_HEADER_BYTES <= blob.size) {
    const bytes = await read(blob, position, SCAN_BYTES);
    assertCurrent();
    // The last bytes are read again, because a tag can start in them.
    let next = position + Math.max(1, bytes.length - TAG_HEADER_BYTES + 1);
    for (let offset = bytes.indexOf(0x49); offset >= 0; offset = bytes.indexOf(0x49, offset + 1)) {
      const length = readTagLength(bytes, offset);
      if (length < LONG_TAG_BYTES) continue;
      const start = position + offset;
      const followed = await isFollowedByMp3(blob, start + length);
      assertCurrent();
      if (!followed) continue;
      parts.push(blob.slice(keptFrom, start));
      keptFrom = start + length;
      next = keptFrom;
      break;
    }
    position = next;
  }
  if (parts.length === 0) return null;
  return new Blob([...parts, blob.slice(keptFrom)], { type: blob.type });
}
