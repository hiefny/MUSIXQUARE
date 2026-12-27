import { proSessionSchema } from './pro-room-session-contract.ts';
import { projectionSchema } from './developer-api-internal.ts';
import { hasExactKeys, isSafeNonNegativeInteger } from './pro-room-validation.ts';

export interface QueueModePlaylistItem {
  queueItemId: string;
}

export interface QueueModeValues {
  repeatMode: 0 | 1 | 2;
  shuffleEnabled: boolean;
  shuffleOrder: string[];
}

export interface StoredQueueMode extends QueueModeValues {
  revision: number;
  updatedAtMs: number;
}

export interface RoomWithQueueMode {
  roomCode: string;
  playlistRevision: number;
  queueMode: StoredQueueMode;
}

/**
 * Shuffle inside YouTube playlist rows. It is stored beside queueMode, whose
 * parsers accept exact keys only. One seed gives every row its order until
 * shuffle is turned off, so a row can hold 5,000 videos and a later round
 * repeats the order.
 */
export interface PlaylistVideoShuffle {
  seed: number;
  /** The selected row, and the video its current pass started with. */
  queueItemId: string | null;
  startIndex: number;
  /** The playlist row that playback left last, and where its pass started: Previous goes back to its end. */
  left?: { queueItemId: string; startIndex: number };
  /** The pass that a prepared transition belongs to; it becomes the current one on COMMIT. */
  prepared: { transitionId: string; startIndex: number } | null;
}

export interface PublicQueueMode extends StoredQueueMode {
  schemaVersion: typeof proSessionSchema.queueMode;
  view: 'queue-mode';
  roomCode: string;
  playlistRevision: number;
}

export interface DeveloperQueueMode {
  schemaVersion: (typeof projectionSchema)['queue-mode'];
  view: 'queue-mode';
  roomCode: string;
  revision: number;
  playlistRevision: number;
  updatedAtMs: number;
  repeatMode: 'off' | 'all' | 'one';
  shuffleEnabled: boolean;
}

export const QUEUE_ITEM_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const PLAYLIST_MAX_ITEMS = 1000;

/**
 * The row that follows `current` once `removed`, which holds it, has left the
 * playlist, as in a Standard room. Null where a shuffled pass has no row left.
 */
export function successorAfterRemoval(
  playlist: readonly QueueModePlaylistItem[],
  queueMode: QueueModeValues,
  current: string,
  removed: ReadonlySet<string>,
): string | null {
  const survives = (queueItemId: string) => !removed.has(queueItemId);
  const shuffled = queueMode.shuffleEnabled && queueMode.shuffleOrder.includes(current);
  const order = shuffled ? queueMode.shuffleOrder : playlist.map((item) => item.queueItemId);
  const index = order.indexOf(current);
  if (index < 0) return null;
  const next = order.slice(index + 1).find(survives);
  if (next !== undefined) return next;
  const earlier = order.slice(0, index);
  if (!shuffled) return earlier.reverse().find(survives) ?? null;
  return queueMode.repeatMode === 1 ? (earlier.find(survives) ?? null) : null;
}

export function initialQueueModeState(): StoredQueueMode {
  return {
    revision: 0,
    updatedAtMs: 0,
    repeatMode: 0,
    shuffleEnabled: false,
    shuffleOrder: [],
  };
}

export function parseQueueModeValues(
  value: unknown,
  playlist: readonly QueueModePlaylistItem[],
  stored: true,
): StoredQueueMode | null;
export function parseQueueModeValues(
  value: unknown,
  playlist: readonly QueueModePlaylistItem[],
  stored?: false,
): QueueModeValues | null;
export function parseQueueModeValues(
  value: unknown,
  playlist: readonly QueueModePlaylistItem[],
  stored = false,
): QueueModeValues | StoredQueueMode | null {
  const keys = stored
    ? ['revision', 'updatedAtMs', 'repeatMode', 'shuffleEnabled', 'shuffleOrder']
    : ['repeatMode', 'shuffleEnabled', 'shuffleOrder'];
  if (!hasExactKeys(value, keys)) return null;
  if (
    (stored &&
      (!isSafeNonNegativeInteger(value.revision) ||
        !isSafeNonNegativeInteger(value.updatedAtMs))) ||
    (value.repeatMode !== 0 && value.repeatMode !== 1 && value.repeatMode !== 2) ||
    typeof value.shuffleEnabled !== 'boolean' ||
    !Array.isArray(value.shuffleOrder) ||
    value.shuffleOrder.length > PLAYLIST_MAX_ITEMS
  ) {
    return null;
  }
  const liveIds = new Set(playlist.map((item) => item.queueItemId));
  const seen = new Set<string>();
  const shuffleOrder: string[] = [];
  for (const queueItemId of value.shuffleOrder) {
    if (
      typeof queueItemId !== 'string' ||
      !QUEUE_ITEM_ID_RE.test(queueItemId || '') ||
      !liveIds.has(queueItemId) ||
      seen.has(queueItemId)
    ) {
      return null;
    }
    seen.add(queueItemId);
    shuffleOrder.push(queueItemId);
  }
  if (
    (!value.shuffleEnabled && shuffleOrder.length !== 0) ||
    (value.shuffleEnabled && shuffleOrder.length !== playlist.length)
  ) {
    return null;
  }
  return {
    ...(stored ? { revision: value.revision, updatedAtMs: value.updatedAtMs } : {}),
    repeatMode: value.repeatMode,
    shuffleEnabled: value.shuffleEnabled,
    shuffleOrder,
  };
}

export function normalizeStoredQueueMode(
  value: unknown,
  playlist: readonly QueueModePlaylistItem[],
): StoredQueueMode | null {
  return parseQueueModeValues(value, playlist, true);
}

export function publicQueueMode(room: RoomWithQueueMode): PublicQueueMode {
  return {
    schemaVersion: proSessionSchema.queueMode,
    view: 'queue-mode',
    roomCode: room.roomCode,
    revision: room.queueMode.revision,
    playlistRevision: room.playlistRevision,
    updatedAtMs: room.queueMode.updatedAtMs,
    repeatMode: room.queueMode.repeatMode,
    shuffleEnabled: room.queueMode.shuffleEnabled,
    shuffleOrder: [...room.queueMode.shuffleOrder],
  };
}

export function developerQueueMode(room: RoomWithQueueMode): DeveloperQueueMode {
  return {
    schemaVersion: projectionSchema['queue-mode'],
    view: 'queue-mode',
    roomCode: room.roomCode,
    revision: room.queueMode.revision,
    playlistRevision: room.playlistRevision,
    updatedAtMs: room.queueMode.updatedAtMs,
    repeatMode:
      room.queueMode.repeatMode === 2 ? 'one' : room.queueMode.repeatMode === 1 ? 'all' : 'off',
    shuffleEnabled: room.queueMode.shuffleEnabled,
  };
}

function randomIndex(length: number): number {
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);
  return random[0]! % length;
}

export function shuffledQueueItemIds(playlist: readonly QueueModePlaylistItem[]): string[] {
  const queueItemIds = playlist.map((item) => item.queueItemId);
  for (let index = queueItemIds.length - 1; index > 0; index -= 1) {
    const swapIndex = randomIndex(index + 1);
    [queueItemIds[index], queueItemIds[swapIndex]] = [
      queueItemIds[swapIndex]!,
      queueItemIds[index]!,
    ];
  }
  return queueItemIds;
}

/**
 * Put the selected rows first, so a pass that starts at them plays every other
 * row of the order once.
 */
export function shuffleOrderStartingAt(
  order: readonly string[],
  selected: readonly (string | null | undefined)[],
): string[] {
  const first = [...new Set(selected)].filter(
    (queueItemId): queueItemId is string => queueItemId != null && order.includes(queueItemId),
  );
  return [...first, ...order.filter((queueItemId) => !first.includes(queueItemId))];
}

/** Place each added row at random behind the last of the selected rows. */
export function shuffleOrderWithAdded(
  order: readonly string[],
  added: readonly string[],
  selected: readonly (string | null | undefined)[],
): string[] {
  const next = [...order];
  const firstPosition =
    Math.max(-1, ...selected.map((queueItemId) => next.indexOf(queueItemId ?? ''))) + 1;
  for (const queueItemId of added) {
    const position = firstPosition + randomIndex(next.length - firstPosition + 1);
    next.splice(position, 0, queueItemId);
  }
  return next;
}

export function newPlaylistVideoShuffle(
  playback: { queueItemId: string | null; youtubeSubIndex: number | null },
  prepared: PlaylistVideoShuffle['prepared'],
): PlaylistVideoShuffle {
  return {
    seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
    queueItemId: playback.queueItemId,
    startIndex: playback.youtubeSubIndex ?? 0,
    prepared,
  };
}

export function isPlaylistVideoShuffle(value: unknown): value is PlaylistVideoShuffle {
  return (
    hasExactKeys(value, ['seed', 'queueItemId', 'startIndex', 'prepared'], ['left']) &&
    isSafeNonNegativeInteger(value.seed) &&
    (value.queueItemId === null || typeof value.queueItemId === 'string') &&
    isSafeNonNegativeInteger(value.startIndex) &&
    (value.left === undefined ||
      (hasExactKeys(value.left, ['queueItemId', 'startIndex']) &&
        typeof value.left.queueItemId === 'string' &&
        isSafeNonNegativeInteger(value.left.startIndex))) &&
    (value.prepared === null ||
      (hasExactKeys(value.prepared, ['transitionId', 'startIndex']) &&
        typeof value.prepared.transitionId === 'string' &&
        isSafeNonNegativeInteger(value.prepared.startIndex)))
  );
}

/** The seed's order of a row's videos, with the video the pass started with first. */
export function playlistVideoOrder(
  seed: number,
  queueItemId: string,
  videoCount: number,
  startIndex: number,
): number[] {
  let state = seed >>> 0;
  for (let index = 0; index < queueItemId.length; index += 1) {
    state = Math.imul(state ^ queueItemId.charCodeAt(index), 0x01000193) >>> 0;
  }
  // mulberry32: a room must compute the same order after it wakes up again.
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 0x1_0000_0000;
  };
  const order = Array.from({ length: videoCount }, (_, index) => index);
  for (let index = videoCount - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [order[index], order[swapIndex]] = [order[swapIndex]!, order[index]!];
  }
  return startIndex < videoCount
    ? [startIndex, ...order.filter((index) => index !== startIndex)]
    : order;
}
