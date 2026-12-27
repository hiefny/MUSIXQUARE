/** Bounded WebM header reader: which kinds of track a file declares. */

const SEGMENT_ID = 0x18538067;
const CLUSTER_ID = 0x1f43b675;
const TRACKS_ID = 0x1654ae6b;
const TRACK_ENTRY_ID = 0xae;
const TRACK_TYPE_ID = 0x83;
const VIDEO_TRACK = 1;
const AUDIO_TRACK = 2;
const MAX_ELEMENTS = 1024;

interface Element {
  id: number;
  payload: number;
  end: number;
}

/** Read an EBML number. An all-ones size means that the length is unknown. */
function readNumber(
  view: DataView,
  offset: number,
  kind: 'id' | 'size',
): { value: number; next: number } | null {
  if (offset >= view.byteLength) return null;
  const first = view.getUint8(offset);
  const length = Math.clz32(first) - 23;
  if (length > (kind === 'id' ? 4 : 8) || offset + length > view.byteLength) return null;
  const mask = 0xff >> length;
  let value = kind === 'id' ? first : first & mask;
  let isUnknown = (first & mask) === mask;
  for (let i = 1; i < length; i++) {
    const byte = view.getUint8(offset + i);
    value = value * 256 + byte;
    isUnknown = isUnknown && byte === 0xff;
  }
  return { value: kind === 'size' && isUnknown ? Infinity : value, next: offset + length };
}

/**
 * True only when the tracks before the first media data are readable, one of
 * them is audio and none is video. Reads element headers, never media.
 */
export async function isAudioOnlyWebm(blob: Blob): Promise<boolean> {
  let scanned = 0;
  const read = async (start: number, end: number): Promise<DataView> =>
    new DataView(await blob.slice(start, end).arrayBuffer());
  const children = async function* (start: number, end: number): AsyncGenerator<Element> {
    for (let offset = start; offset < end;) {
      if (++scanned > MAX_ELEMENTS) return;
      const header = await read(offset, Math.min(end, offset + 12));
      const id = readNumber(header, 0, 'id');
      const size = id && readNumber(header, id.next, 'size');
      if (!id || !size) return;
      const payload = offset + size.next;
      const elementEnd = Math.min(end, payload + size.value);
      yield { id: id.value, payload, end: elementEnd };
      offset = elementEnd;
    }
  };
  const trackType = async (entry: Element): Promise<number | null> => {
    for await (const field of children(entry.payload, entry.end)) {
      if (field.id !== TRACK_TYPE_ID) continue;
      const value = await read(field.payload, Math.min(field.end, field.payload + 8));
      return value.byteLength > 0 ? value.getUint8(value.byteLength - 1) : null;
    }
    return null;
  };

  for await (const root of children(0, blob.size)) {
    if (root.id !== SEGMENT_ID) continue;
    for await (const part of children(root.payload, root.end)) {
      if (part.id === CLUSTER_ID) return false;
      if (part.id !== TRACKS_ID) continue;
      let hasAudio = false;
      for await (const entry of children(part.payload, part.end)) {
        if (entry.id !== TRACK_ENTRY_ID) continue;
        const type = await trackType(entry);
        if (type === null || type === VIDEO_TRACK) return false;
        hasAudio ||= type === AUDIO_TRACK;
      }
      return hasAudio;
    }
    return false;
  }
  return false;
}
