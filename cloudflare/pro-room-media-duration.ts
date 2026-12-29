import { cancelReadableBody } from './pro-room-body.ts';
import { readProRoomMp4Duration } from './pro-room-mp4-duration.ts';
import { PRO_ROOM_MEDIA_MAX_DURATION_SECONDS } from './pro-room-session-contract.ts';

interface DurationBucket {
  get(
    key: string,
    options: { range: { offset: number; length: number } },
  ): Promise<{ size?: number; body?: ReadableStream<Uint8Array> } | null>;
}

// Demux only: no PCM allocation, codec initialization, or arbitrary external URLs.
// Indexed formats usually need a few headers. Unindexed MP3/ADTS may need a
// bounded scan; do not invent a CBR duration for an unindexed VBR file.
const MAX_READ_BYTES = 16 * 1024 * 1024;
const MAX_READS = 256;
const MAX_RANGE_BYTES = 512 * 1024;
const MAX_AUDIO_FRAMES = 100_000;
const MAX_PROBE_MS = 10_000;

/**
 * Version of this reader (with its MP4 helper) stored beside server-measured
 * lengths. Bump it whenever a change can lengthen a duration an earlier version
 * returned: the PRO room treats older measurements as absent and reads again.
 * Version 1 (8.9.5-8.10.0, unmarked) trusted stale MP3 frame counts and
 * fragmented MP4 headers.
 */
export const PRO_ROOM_FILE_DURATION_READER = 2;

function finiteDuration(value: number | null): number | null {
  return value !== null &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= PRO_ROOM_MEDIA_MAX_DURATION_SECONDS
    ? value
    : null;
}

function ascii(bytes: Uint8Array, offset: number, text: string): boolean {
  return (
    offset >= 0 &&
    offset + text.length <= bytes.length &&
    [...text].every((character, index) => bytes[offset + index] === character.charCodeAt(0))
  );
}

type RangeReader = (start: number, end: number) => Promise<Uint8Array>;

function audioStartOffset(prefix: Uint8Array, size: number): number | null {
  if (!ascii(prefix, 0, 'ID3')) return 0;
  if (
    prefix.length < 10 ||
    (prefix[3] !== 3 && prefix[3] !== 4) ||
    prefix.slice(6, 10).some((byte) => byte > 127)
  )
    return null;
  const offset =
    10 +
    ((prefix[6]! << 21) | (prefix[7]! << 14) | (prefix[8]! << 7) | prefix[9]!) +
    (prefix[3] === 4 && prefix[5]! & 0x10 ? 10 : 0);
  return offset < size ? offset : null;
}

async function flacDuration(read: RangeReader, size: number): Promise<number | null> {
  if (size < 42) return null;
  const bytes = await read(4, 42);
  if ((bytes[0]! & 0x7f) !== 0 || bytes[1] !== 0 || bytes[2] !== 0 || bytes[3] !== 34) return null;
  // STREAMINFO's eight packed bytes contain sample-rate and the exact 36-bit
  // decoded sample count. Never follow metadata lengths or allocate PCM.
  const packed = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(14);
  const rate = Number(packed >> 44n);
  const samples = Number(packed & 0xfffffffffn);
  return rate > 0 ? finiteDuration(samples / rate) : null;
}

function safeUint64(view: DataView, offset: number): number | null {
  const value = view.getBigUint64(offset, true);
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
}

async function waveDuration(read: RangeReader, size: number): Promise<number | null> {
  if (size < 12) return null;
  const header = await read(0, 12);
  if (!ascii(header, 8, 'WAVE')) return null;
  const rf64 = ascii(header, 0, 'RF64');
  const declared = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(
    4,
    true,
  );
  if ((!rf64 && (declared < 4 || declared + 8 > size)) || (rf64 && declared !== 0xffffffff))
    return null;
  let boundary = rf64 ? size : declared + 8;
  let data64: number | null = null;
  let sampleCount64: number | null = null;
  let sampleRate = 0;
  let blockAlign = 0;
  let dataBytes: number | null = null;
  let offset = 12;
  for (let chunks = 0; chunks < 128 && offset + 8 <= boundary; chunks += 1) {
    const bytes = await read(offset, offset + 8);
    const chunkLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
      4,
      true,
    );
    const start = offset + 8;
    if (rf64 && offset === 12 && !ascii(bytes, 0, 'ds64')) return null;
    let length = chunkLength;
    if (ascii(bytes, 0, 'ds64')) {
      if (!rf64 || offset !== 12 || chunkLength < 28 || start + chunkLength > boundary) return null;
      const ds = await read(start, start + 28);
      const view = new DataView(ds.buffer, ds.byteOffset, ds.byteLength);
      const riff64 = safeUint64(view, 0);
      data64 = safeUint64(view, 8);
      sampleCount64 = safeUint64(view, 16);
      if (
        riff64 === null ||
        riff64 < 4 ||
        riff64 + 8 > size ||
        data64 === null ||
        sampleCount64 === null ||
        view.getUint32(24, true) !== 0
      )
        return null;
      boundary = riff64 + 8;
    } else if (ascii(bytes, 0, 'fmt ')) {
      if (sampleRate || chunkLength < 16 || start + chunkLength > boundary) return null;
      const fmt = await read(start, start + Math.min(chunkLength, 40));
      const view = new DataView(fmt.buffer, fmt.byteOffset, fmt.byteLength);
      let encoding = view.getUint16(0, true);
      const channels = view.getUint16(2, true);
      sampleRate = view.getUint32(4, true);
      const byteRate = view.getUint32(8, true);
      blockAlign = view.getUint16(12, true);
      const bits = view.getUint16(14, true);
      if (encoding === 0xfffe) {
        if (chunkLength < 40 || view.getUint16(16, true) < 22 || view.getUint16(18, true) > bits)
          return null;
        // KSDATAFORMAT_SUBTYPE_PCM / IEEE_FLOAT; other codecs need decoding
        // rules this bounded header reader deliberately does not guess.
        const suffix = [0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113];
        if (suffix.some((byte, index) => fmt[26 + index] !== byte)) return null;
        encoding = view.getUint16(24, true);
      }
      if (
        (encoding !== 1 && encoding !== 3) ||
        channels < 1 ||
        channels > 32 ||
        sampleRate < 1 ||
        sampleRate > 768000 ||
        ![8, 16, 24, 32, 64].includes(bits) ||
        (encoding === 3 && bits !== 32 && bits !== 64) ||
        blockAlign !== (channels * bits) / 8 ||
        byteRate !== sampleRate * blockAlign
      )
        return null;
    } else if (ascii(bytes, 0, 'data')) {
      if (dataBytes !== null) return null;
      if (rf64 && chunkLength === 0xffffffff) {
        if (data64 === null) return null;
        length = data64;
      }
      dataBytes = length;
    }
    if (!Number.isSafeInteger(start + length) || start + length > boundary) return null;
    offset = start + length + (length % 2);
  }
  if (
    offset !== boundary ||
    dataBytes === null ||
    !sampleRate ||
    !blockAlign ||
    dataBytes % blockAlign !== 0
  )
    return null;
  const samples = dataBytes / blockAlign;
  if (rf64 && sampleCount64 !== null && sampleCount64 !== 0 && sampleCount64 !== samples)
    return null;
  return finiteDuration(samples / sampleRate);
}

/** Layer III bitrate in kbit/s for an MPEG version and a valid index (1-14). */
function layer3Kbps(version: number, index: number): number {
  return (
    version === 3
      ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
      : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
  )[index]!;
}

function mp3Frame(header: Uint8Array): { bytes: number; samples: number; rate: number } | null {
  if (header.length < 4 || header[0] !== 0xff || (header[1]! & 0xe0) !== 0xe0) return null;
  const version = (header[1]! >> 3) & 3;
  const layer = (header[1]! >> 1) & 3;
  const index = header[2]! >> 4;
  const rateIndex = (header[2]! >> 2) & 3;
  if (version === 1 || layer !== 1 || index === 0 || index === 15 || rateIndex === 3) return null;
  const rate = [44100, 48000, 32000][rateIndex]! / (version === 3 ? 1 : version === 2 ? 2 : 4);
  const bitrate = layer3Kbps(version, index);
  return {
    bytes:
      Math.floor(((version === 3 ? 144000 : 72000) * bitrate) / rate) + ((header[2]! >> 1) & 1),
    samples: version === 3 ? 1152 : 576,
    rate,
  };
}

// Bytes inspected at the end of an MP3/ADTS object for appended tag footers.
const TRAILER_WINDOW_BYTES = 8 * 1024;
const MAX_TRAILING_TAGS = 3;

/**
 * Tags appended after the audio: ID3v1 in the last 128 bytes, then up to three
 * APEv2, Lyrics3v2 or appended ID3v2.4 tags, each found from its footer. Only a
 * footer whose size leads back to a matching tag start is removed. Anything
 * malformed stays inside the audio span, where it can only make the duration
 * unknown. Reads one tail window plus a few small checks beyond it.
 */
async function audioEndOffset(read: RangeReader, size: number, start: number): Promise<number> {
  const windowStart = Math.max(start, size - TRAILER_WINDOW_BYTES);
  const tail = await read(windowStart, size);
  const at = async (position: number, length: number) =>
    position >= windowStart
      ? tail.subarray(position - windowStart, position - windowStart + length)
      : read(position, position + length);
  let end = size;
  if (end - 128 > start && ascii(await at(end - 128, 3), 0, 'TAG')) end -= 128;
  for (let tags = 0; tags < MAX_TRAILING_TAGS; tags += 1) {
    const tagStart = await trailingTagStart(at, start, end);
    if (tagStart === null) break;
    end = tagStart;
  }
  return end;
}

async function trailingTagStart(
  at: (position: number, length: number) => Promise<Uint8Array>,
  start: number,
  end: number,
): Promise<number | null> {
  if (end - 32 > start) {
    const footer = await at(end - 32, 32);
    if (ascii(footer, 0, 'APETAGEX')) {
      const view = new DataView(footer.buffer, footer.byteOffset, footer.byteLength);
      const version = view.getUint32(8, true);
      // Declared size covers items and footer; a flagged header precedes it.
      const length = view.getUint32(12, true);
      const count = view.getUint32(16, true);
      const flags = view.getUint32(20, true);
      const header = flags & 0x80000000 ? 32 : 0;
      const tagStart = end - length - header;
      // Bit 30: tag has no footer; bit 29: this block is the header.
      if (
        (version !== 1000 && version !== 2000) ||
        (version === 1000 && header) ||
        flags & 0x60000000 ||
        length < 32 ||
        tagStart <= start ||
        (header && !ascii(await at(tagStart, 8), 0, 'APETAGEX'))
      )
        return null;
      const items = length - 32;
      if (count === 0 || items === 0) return count === 0 && items === 0 ? tagStart : null;
      // The first item's length, flags and NUL-terminated printable key must
      // fit the declared region; audio bytes misread as a tag fail here.
      if (items < 11) return null;
      const item = await at(tagStart + header, Math.min(items, 8 + 256));
      const key = item.subarray(8);
      const keyLength = key.indexOf(0);
      return keyLength >= 2 &&
        key.subarray(0, keyLength).every((byte) => byte >= 0x20 && byte <= 0x7e) &&
        8 + keyLength + 1 + new DataView(item.buffer, item.byteOffset, 4).getUint32(0, true) <=
          items
        ? tagStart
        : null;
    }
  }
  if (end - 15 > start) {
    const footer = await at(end - 15, 15);
    if (ascii(footer, 6, 'LYRICS200')) {
      // Six decimal digits count the bytes from LYRICSBEGIN up to themselves.
      const digits = footer.subarray(0, 6);
      if (digits.some((byte) => byte < 0x30 || byte > 0x39)) return null;
      const tagStart = end - 15 - Number(String.fromCharCode(...digits));
      return tagStart > start && ascii(await at(tagStart, 11), 0, 'LYRICSBEGIN') ? tagStart : null;
    }
  }
  if (end - 10 > start) {
    const footer = await at(end - 10, 10);
    if (ascii(footer, 0, '3DI')) {
      if (footer[3] !== 4 || !(footer[5]! & 0x10) || footer.slice(6, 10).some((byte) => byte > 127))
        return null;
      const tagStart =
        end - 20 - ((footer[6]! << 21) | (footer[7]! << 14) | (footer[8]! << 7) | footer[9]!);
      if (tagStart <= start) return null;
      // An appended ID3v2.4 header repeats the footer's version, flags and size.
      const header = await at(tagStart, 10);
      return ascii(header, 0, 'ID3') &&
        header.every((byte, index) => index < 3 || byte === footer[index])
        ? tagStart
        : null;
    }
  }
  return null;
}

async function framedAudioDuration(
  read: RangeReader,
  start: number,
  end: number,
  kind: 'mp3' | 'adts',
): Promise<number | null> {
  let cache: Uint8Array = new Uint8Array(0);
  let cacheOffset = -1;
  const headerAt = async (offset: number, length: number) => {
    if (offset < cacheOffset || offset + length > cacheOffset + cache.length) {
      cacheOffset = offset;
      cache = await read(offset, Math.min(end, offset + MAX_RANGE_BYTES));
    }
    return cache.subarray(offset - cacheOffset, offset - cacheOffset + length);
  };
  let offset = start;
  let seconds = 0;
  let frames = 0;
  // Recognized trailing tags are already outside [start, end).
  while (offset < end && frames < MAX_AUDIO_FRAMES) {
    const header = await headerAt(offset, Math.min(kind === 'mp3' ? 4 : 7, end - offset));
    if (kind === 'mp3') {
      const frame = mp3Frame(header);
      if (!frame || offset + frame.bytes > end) return null;
      offset += frame.bytes;
      seconds += frame.samples / frame.rate;
    } else {
      if (header.length < 7 || header[0] !== 0xff || (header[1]! & 0xf6) !== 0xf0) return null;
      const rate = [
        96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
      ][(header[2]! >> 2) & 15];
      const length = ((header[3]! & 3) << 11) | (header[4]! << 3) | (header[5]! >> 5);
      if (!rate || length < (header[1]! & 1 ? 7 : 9) || offset + length > end) return null;
      offset += length;
      seconds += (1024 * ((header[6]! & 3) + 1)) / rate;
    }
    frames += 1;
  }
  return offset === end && frames > 0 ? finiteDuration(seconds) : null;
}

/** Only the explicit frame-count header is authoritative; bitrate estimates aren't. */
async function indexedMp3Duration(
  read: RangeReader,
  offset: number,
  end: number,
): Promise<number | null> {
  if (offset + 48 > end) return null;
  const bytes = await read(offset, Math.min(end, offset + 4096));
  // The first MPEG frame must begin at the validated ID3 boundary. A heuristic
  // scan could mistake an embedded cover image for a duration-bearing header.
  if (bytes[0] !== 0xff || (bytes[1]! & 0xe0) !== 0xe0) return null;
  const version = (bytes[1]! >> 3) & 3;
  const layer = (bytes[1]! >> 1) & 3;
  const sampleIndex = (bytes[2]! >> 2) & 3;
  const bitrateIndex = bytes[2]! >> 4;
  if (
    version === 1 ||
    layer !== 1 ||
    sampleIndex === 3 ||
    bitrateIndex === 0 ||
    bitrateIndex === 15
  )
    return null;
  const sampleRate =
    [44100, 48000, 32000][sampleIndex]! / (version === 3 ? 1 : version === 2 ? 2 : 4);
  const samplesPerFrame = version === 3 ? 1152 : 576;
  const mono = bytes[3]! >> 6 === 3;
  const xingOffset = 4 + (version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Joined or truncated files keep the first part's header, which would end
  // playback early. Trust its frame count only when that many frames could span
  // the audio between the leading ID3 tag and any recognized trailing tags
  // (largest Layer III frame at this rate, plus the header frame and 128 bytes
  // of unrecognized trailer), and only when the count is tied to that span:
  //
  // A CBR 'Info' count must itself span the audio: the header frame, then that
  // many frames at the exact average length (padding included) of the first
  // audio frame, within one such frame and 128 bytes of unrecognized trailer.
  // That slack also admits a count that includes the header frame (LAME and
  // FFmpeg exclude it). The header frame's own bitrate cannot set the length:
  // FFmpeg raises a low-bitrate stream's header to the smallest bitrate whose
  // frame holds the tag. A declared stream size must also match, as below.
  //
  // A VBR 'Xing' or VBRI count needs a declared stream size that matches the
  // audio span (or, as some encoders count it, that span plus the leading ID3
  // tag) within FFmpeg's 1/16 concatenation tolerance, and a leading tag within
  // that tolerance: a larger tag makes the two conventions predict different
  // spans, and an appended part about the tag's size satisfies the
  // tag-counting one. A tolerance taken from the whole file would let a large
  // tag hide an appended part. Known limit: a VBR count still trusts an
  // appended part smaller than 1/16 of the audio, which at a lower bitrate
  // hides more than 1/16 of the time.
  //
  // Otherwise the bounded scan measures the whole file or leaves it unknown.
  const audioBytes = end - offset;
  const largestFrame = Math.floor((version === 3 ? 144000 * 320 : 72000 * 160) / sampleRate) + 1;
  const near = (declared: number, actual: number) =>
    Math.abs(declared - actual) <= Math.min(declared, actual) / 16;
  const headerBytes = mp3Frame(bytes)!.bytes;
  const audioHeader = bytes.subarray(headerBytes, headerBytes + 4);
  // Same version, layer and sample rate (each version has its own rates).
  const audioFrame =
    mp3Frame(audioHeader)?.rate === sampleRate
      ? (samplesPerFrame * 125 * layer3Kbps(version, audioHeader[2]! >> 4)) / sampleRate
      : null;
  const indexed = (frames: number, declaredBytes: number | null, constant: boolean) =>
    (frames + 1) * largestFrame + 128 >= audioBytes &&
    (constant
      ? audioFrame !== null &&
        Math.abs(headerBytes + frames * audioFrame - audioBytes) <= audioFrame + 128
      : declaredBytes !== null && offset <= Math.min(declaredBytes, audioBytes) / 16) &&
    (declaredBytes === null ||
      near(declaredBytes, audioBytes) ||
      near(declaredBytes - offset, audioBytes))
      ? finiteDuration((frames * samplesPerFrame) / sampleRate)
      : null;
  if (
    (ascii(bytes, xingOffset, 'Xing') || ascii(bytes, xingOffset, 'Info')) &&
    bytes.length >= xingOffset + 12 &&
    view.getUint32(xingOffset + 4) & 1
  ) {
    const declared =
      view.getUint32(xingOffset + 4) & 2 && bytes.length >= xingOffset + 16
        ? view.getUint32(xingOffset + 12)
        : null;
    return indexed(view.getUint32(xingOffset + 8), declared, ascii(bytes, xingOffset, 'Info'));
  }
  // Fraunhofer VBRI's frame count uses the same MPEG sample clock.
  if (ascii(bytes, 36, 'VBRI') && bytes.length >= 54) {
    return indexed(view.getUint32(50), view.getUint32(46), false);
  }
  return null;
}

/**
 * Duration from bounded R2 ranges of an immutable object. Null means the bytes
 * give no trustworthy duration (unsupported, inconsistent, or beyond the read
 * budget): reading them again would find the same. The promise rejects when
 * the object could not be read (an R2 error, a missing or resized object, a
 * short or overlong range), on the lookup deadline, or on cancellation; such a
 * failure says nothing about the file.
 */
export async function readProRoomFileDuration(
  bucket: DurationBucket,
  key: string,
  expectedBytes: number,
  signal?: AbortSignal,
): Promise<number | null> {
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes <= 0 || !key) return null;
  if (signal?.aborted) throw new Error('PRO_MEDIA_DURATION_PROBE_ABORTED');
  let stopped = false;
  let totalBytes = 0;
  let reads = 0;
  // Set by any failed object read, even one a parser caught and turned into
  // an unknown result (the MP4 reader does).
  let readFailed = false;
  const readers = new Set<ReadableStreamDefaultReader<Uint8Array>>();
  let finishTimeout!: (reason: Error) => void;
  const expired = new Promise<never>((_resolve, reject) => {
    finishTimeout = reject;
  });
  const stop = (): void => {
    stopped = true;
    for (const reader of readers) cancelReadableBody(reader, 'PRO_MEDIA_DURATION_PROBE_STOPPED');
  };
  const abort = (reason: string): void => {
    stop();
    finishTimeout(new Error(reason));
  };
  const timer = setTimeout(() => abort('PRO_MEDIA_DURATION_PROBE_TIMEOUT'), MAX_PROBE_MS);
  const cancel = (): void => abort('PRO_MEDIA_DURATION_PROBE_ABORTED');
  signal?.addEventListener('abort', cancel, { once: true });
  const read = async (start: number, end: number): Promise<Uint8Array> => {
    const length = end - start;
    if (
      stopped ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end > expectedBytes ||
      length <= 0 ||
      length > MAX_RANGE_BYTES ||
      ++reads > MAX_READS ||
      (totalBytes += length) > MAX_READ_BYTES
    )
      throw new Error('PRO_MEDIA_DURATION_PROBE_BUDGET');
    try {
      return await readRange(start, length);
    } catch (error) {
      readFailed = true;
      throw error;
    }
  };
  const readRange = async (start: number, length: number): Promise<Uint8Array> => {
    const object = await bucket.get(key, { range: { offset: start, length } });
    if (stopped || !object?.body || object.size !== expectedBytes) {
      cancelReadableBody(object?.body, 'PRO_MEDIA_DURATION_SOURCE_CHANGED');
      throw new Error('PRO_MEDIA_DURATION_SOURCE_CHANGED');
    }
    const reader = object.body.getReader();
    readers.add(reader);
    const bytes = new Uint8Array(length);
    let offset = 0;
    try {
      while (!stopped) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (chunk.value.byteLength > length - offset)
          throw new Error('PRO_MEDIA_DURATION_RANGE_OVERRUN');
        bytes.set(chunk.value, offset);
        offset += chunk.value.byteLength;
      }
      if (stopped || offset !== length) throw new Error('PRO_MEDIA_DURATION_RANGE_TRUNCATED');
      return bytes;
    } finally {
      readers.delete(reader);
      cancelReadableBody(reader, 'PRO_MEDIA_DURATION_RANGE_COMPLETE');
      try {
        reader.releaseLock();
      } catch {
        /* pending non-cooperative read */
      }
    }
  };
  const probe = async (): Promise<number | null> => {
    const prefix = await read(0, Math.min(expectedBytes, 10));
    if (ascii(prefix, 0, 'fLaC')) return flacDuration(read, expectedBytes);
    if (ascii(prefix, 0, 'RIFF') || ascii(prefix, 0, 'RF64'))
      return waveDuration(read, expectedBytes);
    if (ascii(prefix, 4, 'ftyp'))
      return (await readProRoomMp4Duration(read, expectedBytes)) ?? null;
    const offset = audioStartOffset(prefix, expectedBytes);
    if (offset === null || offset + 4 > expectedBytes) return null;
    const frameHeader = await read(offset, Math.min(expectedBytes, offset + 7));
    if (mp3Frame(frameHeader)) {
      const end = await audioEndOffset(read, expectedBytes, offset);
      const indexedDuration = await indexedMp3Duration(read, offset, end);
      return indexedDuration ?? framedAudioDuration(read, offset, end, 'mp3');
    }
    if (frameHeader[0] === 0xff && (frameHeader[1]! & 0xf6) === 0xf0) {
      const end = await audioEndOffset(read, expectedBytes, offset);
      return framedAudioDuration(read, offset, end, 'adts');
    }
    // Unknown formats are intentionally not handed to a general demuxer:
    // attacker-controlled sample/tag counts can allocate or loop before a
    // custom range callback sees the request. Authorized READY still supplies
    // a decoded duration for these formats without changing playback support.
    return null;
  };
  const outcome = probe().then(
    (seconds) => {
      if (seconds === null && readFailed) throw new Error('PRO_MEDIA_DURATION_READ_FAILED');
      return seconds;
    },
    (error: unknown) => {
      if (readFailed) throw error;
      // Parser errors and the read budget are answers about these bytes.
      return null;
    },
  );
  try {
    return await Promise.race([outcome, expired]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    stop();
  }
}
