/**
 * The bounded, RAM-only store behind every list of the `/debug sync` report,
 * and the one filter of the start observations. Each room kind keeps its own
 * allow list (pro-start-observations.ts, standard-start-observations.ts), so
 * neither can let the other's names through. No storage, transport or console
 * side effects.
 */

const RETENTION_MS = 20 * 60 * 1_000;
const MAX_DETAIL_FIELDS = 64;
const MAX_STRING_LENGTH = 64;

export type ObservationValue = string | number | boolean | null;

export interface StartObservation {
  at: string;
  kind: string;
  detail: Record<string, ObservationValue>;
}

interface ObservationRing<T> {
  push(record: T): void;
  /** The kept records, oldest first, in a new array. */
  read(): T[];
  clear(): void;
}

export function createObservationRing<T>(limit: number): ObservationRing<T> {
  const records: Array<{ readonly recordedAtMs: number; readonly record: T }> = [];
  // Monotonic retention: a corrected wall clock, which these records are read
  // to find, must neither expire them all at once nor keep them longer.
  const prune = (nowMs: number): void => {
    while (records.length > 0 && nowMs - records[0]!.recordedAtMs > RETENTION_MS) {
      records.shift();
    }
  };
  return {
    push(record) {
      const recordedAtMs = performance.now();
      prune(recordedAtMs);
      records.push({ recordedAtMs, record });
      if (records.length > limit) records.splice(0, records.length - limit);
    },
    read() {
      prune(performance.now());
      return records.map(({ record }) => record);
    },
    clear() {
      records.length = 0;
    },
  };
}

/**
 * The observation to keep: known fields only, a category only with one of its
 * listed words and a metric only as a number or a boolean, so a raw identity,
 * message or URL never enters a ring even when a caller passes one.
 */
export function createStartObservation(
  kind: string,
  detail: Record<string, ObservationValue>,
  categories: Readonly<Record<string, ReadonlySet<string>>>,
  detailFields: readonly string[],
): StartObservation {
  const sanitized: Record<string, ObservationValue> = {};
  let fields = 0;
  for (const key of detailFields) {
    if (fields >= MAX_DETAIL_FIELDS) break;
    // Read only own data properties. Getters and inherited values are not
    // diagnostic samples, and must not execute while recording playback.
    const descriptor = Object.getOwnPropertyDescriptor(detail, key);
    if (!descriptor || !('value' in descriptor)) continue;
    const value: unknown = descriptor.value;
    const words = categories[key];
    if (value === null) {
      sanitized[key] = null;
    } else if (words) {
      if (typeof value !== 'string' || value.length > MAX_STRING_LENGTH || !words.has(value)) {
        continue;
      }
      sanitized[key] = value;
    } else if (typeof value === 'number') {
      sanitized[key] = Number.isFinite(value) ? value : null;
    } else if (typeof value === 'boolean') {
      sanitized[key] = value;
    } else {
      continue;
    }
    fields += 1;
  }
  return { at: new Date().toISOString(), kind, detail: sanitized };
}

/** Detached copies, so that a caller cannot change what a ring keeps. */
export function copyStartObservations(ring: ObservationRing<StartObservation>): StartObservation[] {
  return ring.read().map((record) => ({ ...record, detail: { ...record.detail } }));
}
