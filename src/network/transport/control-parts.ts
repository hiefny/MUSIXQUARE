/**
 * Control messages longer than one data-channel message may be.
 *
 * Browsers take at most 262,144 bytes in one message and close or refuse the
 * channel above that. A playlist of many tracks with long names is longer, so
 * its text travels in parts. The parts follow each other on one ordered route
 * with nothing between them, which is why they carry no identity.
 */
const TYPE = 'mxqr-control-part';
const MESSAGE_MAX_BYTES = 256 * 1024;
/** Every UTF-16 unit takes three bytes at most, so a part with its frame stays below the limit. */
const PART_CODE_UNITS = 64 * 1024;
/** The same 16 Mi code units that one received message may have. */
const MAX_PARTS = 256;
const encoder = new TextEncoder();

/** The messages that carry this text, which is itself the only one when it is short enough. */
export function splitControlText(text: string): string[] {
  if (text.length * 3 <= MESSAGE_MAX_BYTES) return [text];
  if (encoder.encode(text).byteLength <= MESSAGE_MAX_BYTES) return [text];
  const count = Math.ceil(text.length / PART_CODE_UNITS);
  if (count > MAX_PARTS) throw new Error('DATA_CHANNEL_TEXT_FRAME_TOO_LARGE');
  return Array.from({ length: count }, (_, index) =>
    JSON.stringify({
      type: TYPE,
      index,
      count,
      text: text.slice(index * PART_CODE_UNITS, (index + 1) * PART_CODE_UNITS),
    }),
  );
}

export class ControlPartReader {
  private texts: string[] = [];
  private count = 0;

  /** The payload to dispatch: any other payload as it is, or null until the last part is here. */
  read(payload: unknown): unknown {
    if (!payload || typeof payload !== 'object') return payload;
    const part = payload as Record<string, unknown>;
    if (part.type !== TYPE) return payload;
    const { index, count, text } = part;
    // A first part starts over, because the sender can fail in the middle of a message.
    if (index === 0) {
      this.reset();
      this.count =
        Number.isSafeInteger(count) && (count as number) <= MAX_PARTS ? (count as number) : 0;
    }
    if (
      this.count < 2 ||
      count !== this.count ||
      index !== this.texts.length ||
      typeof text !== 'string' ||
      text.length > PART_CODE_UNITS
    ) {
      this.reset();
      return null;
    }
    this.texts.push(text);
    if (this.texts.length < this.count) return null;
    const joined = this.texts.join('');
    this.reset();
    return JSON.parse(joined);
  }

  private reset(): void {
    this.texts = [];
    this.count = 0;
  }
}
