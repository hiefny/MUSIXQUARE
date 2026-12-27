import { PLAYLIST_SLOT_COUNT } from '../core/constants.ts';
import { delay } from '../core/timers.ts';
import type { PlaylistTransferMode } from '../types/index.ts';
import type {
  SwitchProRoomPlaylistInput,
  TransferProRoomPlaylistTracksInput,
  UpdateProRoomCompactSnapshotInput,
} from './api.ts';
import {
  PRO_ROOM_MAX_PLAYLIST_BYTES,
  PRO_ROOM_MAX_PLAYLIST_ITEMS,
  type ProRoomPlaybackCheckpoint,
  type ProRoomPlaylistWireItem,
  type ProRoomSnapshot,
} from './contracts.ts';
import { createProRoomIdempotencyKey } from './idempotency.ts';
import type {
  ProRoomMediaProgress,
  ProRoomMediaUploadResult,
  ProRoomMediaUploadRetryState,
  UploadProRoomMediaInput,
} from './media-transfer.ts';
import { ProRoomPlaylistProjection } from './playlist-projection.ts';
import { applyProRoomSnapshotMonotonically } from './revision.ts';
import { isProRoomCode } from './room-code.ts';
import {
  isProRoomQueueItemId,
  parseProRoomPlaylistItem,
  parseProRoomSnapshot,
} from './snapshot.ts';

type QueueItemId = ProRoomPlaylistWireItem['queueItemId'];
type ProjectedPlaylist = ReturnType<ProRoomPlaylistProjection['project']>;
const CLIENT_IDEMPOTENCY_HISTORY_MAX_ITEMS = 512;
/**
 * Any change of the room moves its revision, a join or a leave too, so an edit
 * in a busy room can lose several races in a row. The first rebase is sent at
 * once, the later ones after a short, growing and random pause.
 */
const EDIT_MAX_ATTEMPTS = 6;
const EDIT_CONFLICT_PAUSE_MS = 60;

interface ProRoomPlaylistStateApi {
  getSnapshot(code: string, signal?: AbortSignal): Promise<ProRoomSnapshot>;
  updateCompactSnapshot(
    input: UpdateProRoomCompactSnapshotInput,
    signal?: AbortSignal,
  ): Promise<ProRoomSnapshot>;
  switchPlaylist?(
    input: SwitchProRoomPlaylistInput,
    signal?: AbortSignal,
  ): Promise<ProRoomSnapshot>;
  transferPlaylistTracks?(
    input: TransferProRoomPlaylistTracksInput,
    signal?: AbortSignal,
  ): Promise<ProRoomSnapshot>;
}

interface ProRoomPlaylistMediaTransfer {
  upload(input: UploadProRoomMediaInput): Promise<ProRoomMediaUploadResult>;
  deleteAsset(input: { code: string; assetId: string }): Promise<unknown>;
}

export type {
  ProRoomPlaylistMediaTransfer as ProRoomPlaylistMediaTransferForTests,
  ProRoomPlaylistStateApi as ProRoomPlaylistStateApiForTests,
};

interface ProRoomMediaCleanupErrorEvent {
  reason: 'uploaded-orphan' | 'removed-unreferenced';
  assetId: string;
  error: unknown;
}

type ProRoomMediaCleanupErrorReporter = (
  event: ProRoomMediaCleanupErrorEvent,
) => void | Promise<void>;

interface ProRoomPlaylistProjectionEvent {
  snapshot: ProRoomSnapshot;
  playlist: ProjectedPlaylist;
}

type ProRoomPlaylistProjectionSink = (
  event: ProRoomPlaylistProjectionEvent,
) => void | Promise<void>;

export interface ProRoomFirstAppendSelectionRequest {
  roomCode: string;
  queueItemId: QueueItemId;
  coordinatorEpoch: number;
  basePlaybackRevision: number;
  youtubeVideoId: string | null;
  youtubeSubIndex: number | null;
}

interface ProRoomFirstAppendSelectionErrorEvent {
  request: ProRoomFirstAppendSelectionRequest;
  error: unknown;
}

interface ProRoomPlaylistStateManagerOptions {
  code: string;
  api: ProRoomPlaylistStateApi;
  mediaTransfer: ProRoomPlaylistMediaTransfer;
  sink: ProRoomPlaylistProjectionSink;
  projection?: ProRoomPlaylistProjection;
  reportMediaCleanupError?: ProRoomMediaCleanupErrorReporter;
  requestFirstAppendSelection?: (
    request: ProRoomFirstAppendSelectionRequest,
    signal?: AbortSignal,
  ) => void | Promise<void>;
  reportFirstAppendSelectionError?: (
    event: ProRoomFirstAppendSelectionErrorEvent,
  ) => void | Promise<void>;
  createIdempotencyKey?: () => string;
  createQueueItemId?: () => QueueItemId;
  now?: () => number;
}

interface AddProRoomYouTubeInput {
  queueItemId?: QueueItemId;
  name: string;
  videoId: string;
  playlistId?: string;
  videoIds?: readonly string[];
  title?: string;
  artist?: string;
  thumbnail?: string;
  /** The playlist the link was added to. The add is refused once another one is active. */
  targetSlot?: number;
  signal?: AbortSignal;
}

/** One dropped row, with the order that the person saw after the drop. */
interface QueueMove {
  readonly queueItemId: QueueItemId;
  readonly order: readonly QueueItemId[];
}

/**
 * Put the moved row where it keeps the most rows on the side they had after the
 * drop, next to its neighbours when several places are as good. Every other
 * change of the queue meanwhile stays.
 */
function replayQueueMove(order: readonly QueueItemId[], move: QueueMove): QueueItemId[] {
  const rows = order.filter((queueItemId) => queueItemId !== move.queueItemId);
  if (rows.length === order.length) return rows;
  const rank = new Map(move.order.map((queueItemId, index) => [queueItemId, index]));
  const moved = rank.get(move.queueItemId)!;
  const rankAt = (index: number): number | undefined => rank.get(rows[index]!);

  let wrongSide = rows.filter((_, index) => rankAt(index)! < moved).length;
  let best = { index: 0, wrongSide: Infinity, neighbours: 0 };
  for (let index = 0; index <= rows.length; index += 1) {
    const neighbours =
      Number(rankAt(index - 1) === moved - 1) + Number(rankAt(index) === moved + 1);
    if (
      wrongSide < best.wrongSide ||
      (wrongSide === best.wrongSide && neighbours > best.neighbours)
    ) {
      best = { index, wrongSide, neighbours };
    }
    const passed = rankAt(index);
    if (passed !== undefined) wrongSide += passed < moved ? -1 : 1;
  }
  rows.splice(best.index, 0, move.queueItemId);
  return rows;
}

interface UpdateProRoomPlaylistMetadataInput {
  name?: string;
  title?: string | null;
  artist?: string | null;
  thumbnail?: string | null;
}

interface UpdateProRoomYouTubeManifestInput {
  /** Identity fence captured before asynchronous playlist resolution. */
  playlistId: string;
  videoId: string;
  videoIds: readonly string[];
}

interface AddProRoomLocalFileInput {
  queueItemId?: QueueItemId;
  file: File;
  sha256?: string;
  title?: string;
  artist?: string;
  thumbnail?: string;
  onProgress?: ProRoomMediaProgress;
  retryState?: ProRoomLocalFileRetryState;
}

/** A continuation of one queue task, never shared across room/authority lifetimes. */
export interface ProRoomLocalFileRetryState {
  readonly media: ProRoomMediaUploadRetryState;
  target?: {
    readonly owner: object;
    readonly slot: number;
    readonly queueItemId: QueueItemId;
    readonly file: File;
  };
  /** The sizes, as JSON, of the playlist that the server found full and of this file's row. */
  refusedPlaylist?: { readonly playlistBytes: number; readonly itemBytes: number };
}

interface ProRoomPlaylistMutationOptions {
  baseRevision?: number;
  signal?: AbortSignal;
  refreshBeforeUpload?: boolean;
}

interface AddProRoomLocalFileResult {
  snapshot: ProRoomSnapshot;
  queueItemId: QueueItemId;
}

interface TransferProRoomTracksResult {
  snapshot: ProRoomSnapshot;
  count: number;
}

interface UpdateProRoomPlaybackInput {
  state: ProRoomPlaybackCheckpoint['state'];
  queueItemId: QueueItemId | null;
  positionSeconds: number;
  youtubeVideoId?: string | null;
  youtubeSubIndex?: number | null;
  updatedAtMs?: number;
  coordinatorEpoch?: number;
}

class ProRoomPlaylistStateError extends Error {
  readonly code: string;

  constructor(code: string, options?: ErrorOptions) {
    super(code, options);
    this.name = 'ProRoomPlaylistStateError';
    this.code = code;
  }
}

interface PlaylistMutation {
  playlist: ProRoomPlaylistWireItem[];
  currentQueueItemId: QueueItemId | null;
  playback: ProRoomPlaybackCheckpoint;
}

type PlaylistMutationAttempt =
  { outcome: 'accepted'; snapshot: ProRoomSnapshot } | { outcome: 'conflict'; error: unknown };

type PlaylistIntent = (snapshot: ProRoomSnapshot, isRebase: boolean) => PlaylistMutation | null;

/** One attempt against `snapshot`; null when it needs no edit (any more). */
type PlaylistEditBuilder = (
  snapshot: ProRoomSnapshot,
  isRebase: boolean,
) => (() => Promise<PlaylistMutationAttempt>) | null;

type SlotRequest = (
  baseRevision: number,
  idempotencyKey: string,
  signal?: AbortSignal,
) => Promise<ProRoomSnapshot>;

/** Null means the intent is already satisfied by (or no longer applies to) `snapshot`. */
type SlotRequestBuilder = (snapshot: ProRoomSnapshot) => SlotRequest | null;

function isPlaylistSlot(value: unknown): value is number {
  return isSafeNonNegativeInteger(value) && value < PLAYLIST_SLOT_COUNT;
}

function cloneSnapshot(snapshot: ProRoomSnapshot): ProRoomSnapshot {
  const cloned = parseProRoomSnapshot(snapshot);
  if (!cloned) throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_SNAPSHOT_INVALID');
  return cloned;
}

function clonePlaylist(items: readonly ProRoomPlaylistWireItem[]): ProRoomPlaylistWireItem[] {
  return items.map((item) => {
    const cloned = parseProRoomPlaylistItem(item);
    if (!cloned) throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_ITEM_INVALID');
    return cloned;
  });
}

function clonePlayback(playback: ProRoomPlaybackCheckpoint): ProRoomPlaybackCheckpoint {
  return {
    coordinatorEpoch: playback.coordinatorEpoch,
    revision: playback.revision,
    state: playback.state,
    queueItemId: playback.queueItemId,
    positionSeconds: playback.positionSeconds,
    youtubeVideoId: playback.youtubeVideoId,
    youtubeSubIndex: playback.youtubeSubIndex,
    updatedAtMs: playback.updatedAtMs,
  };
}

function jsonEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function sameMutation(snapshot: ProRoomSnapshot, mutation: PlaylistMutation): boolean {
  return (
    jsonEqual(snapshot.playlist, mutation.playlist) &&
    snapshot.currentQueueItemId === mutation.currentQueueItemId &&
    jsonEqual(snapshot.playback, mutation.playback)
  );
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_ABORTED');
  }
}

function isSafeNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Resolves early on abort; the caller checks its signal afterwards. */
async function pauseAfterConflict(attempt: number, signal?: AbortSignal): Promise<void> {
  const pause = delay(EDIT_CONFLICT_PAUSE_MS * 2 ** (attempt - 2) * (0.5 + Math.random() / 2));
  if (!signal) return pause;
  let stop!: () => void;
  const stopped = new Promise<void>((resolve) => (stop = resolve));
  signal.addEventListener('abort', stop, { once: true });
  await Promise.race([pause, stopped]);
  signal.removeEventListener('abort', stop);
}

function isRevisionConflict(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; status?: unknown };
  return candidate.status === 409 && candidate.code === 'REVISION_CONFLICT';
}

function errorCode(error: unknown): unknown {
  return error && typeof error === 'object' ? (error as { code?: unknown }).code : null;
}

/** The server found the playlist full by its size, which its number of tracks does not show. */
function isPlaylistSizeRefusal(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'PLAYLIST_CAPACITY_EXCEEDED' || code === 'REQUEST_TOO_LARGE';
}

/**
 * The playlist did not take the uploaded asset, so nothing keeps it. The queue
 * offers no retry after a switch; after a full playlist its retry sends the
 * file again.
 */
function endsUpload(error: unknown): boolean {
  const code = errorCode(error);
  return (
    code === 'PRO_ROOM_PLAYLIST_SWITCHED' ||
    code === 'PRO_ROOM_PLAYLIST_LIMIT_REACHED' ||
    isPlaylistSizeRefusal(error)
  );
}

function jsonByteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function defaultQueueItemId(): QueueItemId {
  if (!globalThis.crypto || typeof globalThis.crypto.randomUUID !== 'function') {
    throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_SECURE_RANDOM_UNAVAILABLE');
  }
  return globalThis.crypto.randomUUID();
}

function assertMetadata(
  metadata: Pick<ProRoomPlaylistWireItem, 'name' | 'title' | 'artist' | 'thumbnail'>,
): void {
  const values = [metadata.name, metadata.title, metadata.artist, metadata.thumbnail];
  for (const value of values) {
    if (
      value !== undefined &&
      (typeof value !== 'string' || value.length === 0 || value.length > 2048)
    ) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_METADATA_INVALID');
    }
  }
}

function canonicalItem(item: ProRoomPlaylistWireItem): ProRoomPlaylistWireItem {
  const parsed = parseProRoomPlaylistItem(item);
  if (!parsed) throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_ITEM_INVALID');
  return parsed;
}

function idlePlayback(
  playback: ProRoomPlaybackCheckpoint,
  updatedAtMs: number,
): ProRoomPlaybackCheckpoint {
  if (playback.revision >= Number.MAX_SAFE_INTEGER) {
    throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_PLAYBACK_REVISION_EXHAUSTED');
  }
  return {
    coordinatorEpoch: playback.coordinatorEpoch,
    revision: playback.revision + 1,
    state: 'idle',
    queueItemId: null,
    positionSeconds: 0,
    youtubeVideoId: null,
    youtubeSubIndex: null,
    updatedAtMs: Math.max(playback.updatedAtMs, updatedAtMs),
  };
}

/**
 * Isolated authoritative PRO-room playlist state manager.
 *
 * This class deliberately has no app bus or transport dependency. Integrators
 * inject the API and projected-playlist sink. Mutations are locally serialized
 * and use a bounded CAS refresh/rebase against the server authority. A file's
 * bytes go up beside that lane: only adding the finished file to the playlist
 * takes a turn in it.
 */
export class ProRoomPlaylistStateManager {
  readonly #code: string;
  readonly #api: ProRoomPlaylistStateApi;
  readonly #mediaTransfer: ProRoomPlaylistMediaTransfer;
  readonly #sink: ProRoomPlaylistProjectionSink;
  readonly #projection: ProRoomPlaylistProjection;
  readonly #reportMediaCleanupError?: ProRoomMediaCleanupErrorReporter;
  readonly #requestFirstAppendSelection?: ProRoomPlaylistStateManagerOptions['requestFirstAppendSelection'];
  readonly #reportFirstAppendSelectionError?: ProRoomPlaylistStateManagerOptions['reportFirstAppendSelectionError'];
  readonly #createIdempotencyKey: () => string;
  readonly #createQueueItemId: () => QueueItemId;
  readonly #now: () => number;
  readonly #issuedIdempotencyKeys = new Set<string>();
  readonly #issuedIdempotencyKeyOrder: string[] = [];
  #snapshot: ProRoomSnapshot | null = null;
  /** The caller's object that #snapshot was accepted from (or confirmed equal to). */
  #snapshotSource: ProRoomSnapshot | null = null;
  /** Dropped rows that the server has not answered, oldest first. */
  #pendingMoves: readonly QueueMove[] = [];
  /** Playlist edits, one at a time and in the order they were asked for. */
  #operationTail: Promise<void> = Promise.resolve();
  /** File uploads, and the switches that wait for the file going up. */
  #uploadTail: Promise<void> = Promise.resolve();
  /** Deletions of removed files. Each takes its own turn between the edits. */
  #cleanupTail: Promise<void> = Promise.resolve();
  #acceptanceTail: Promise<void> = Promise.resolve();

  constructor(options: ProRoomPlaylistStateManagerOptions) {
    if (!isProRoomCode(options.code)) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_ROOM_CODE_INVALID');
    }
    this.#code = options.code;
    this.#api = options.api;
    this.#mediaTransfer = options.mediaTransfer;
    this.#sink = options.sink;
    this.#projection = options.projection ?? new ProRoomPlaylistProjection();
    this.#reportMediaCleanupError = options.reportMediaCleanupError;
    this.#requestFirstAppendSelection = options.requestFirstAppendSelection;
    this.#reportFirstAppendSelectionError = options.reportFirstAppendSelectionError;
    this.#createIdempotencyKey = options.createIdempotencyKey ?? createProRoomIdempotencyKey;
    this.#createQueueItemId = options.createQueueItemId ?? defaultQueueItemId;
    this.#now = options.now ?? Date.now;
  }

  get snapshot(): ProRoomSnapshot | null {
    return this.#snapshot ? cloneSnapshot(this.#snapshot) : null;
  }

  acceptSnapshot(snapshot: ProRoomSnapshot): Promise<ProRoomSnapshot> {
    return this.#accept(snapshot);
  }

  /** A successful mutation may arrive after a newer snapshot of its commit. */
  acceptCommittedSnapshot(snapshot: ProRoomSnapshot): Promise<ProRoomSnapshot> {
    return this.#accept(snapshot, true);
  }

  addYouTube(input: AddProRoomYouTubeInput): Promise<ProRoomSnapshot> {
    return this.#enqueue(async () => {
      assertNotAborted(input.signal);
      const queueItemId =
        input.queueItemId === undefined
          ? this.#nextQueueItemId()
          : this.#validateQueueItemId(input.queueItemId);
      assertMetadata(input);
      const item = canonicalItem({
        queueItemId,
        name: input.name,
        ...(input.title === undefined ? {} : { title: input.title }),
        ...(input.artist === undefined ? {} : { artist: input.artist }),
        ...(input.thumbnail === undefined ? {} : { thumbnail: input.thumbnail }),
        source: {
          kind: 'youtube',
          videoId: input.videoId,
          ...(input.playlistId === undefined ? {} : { playlistId: input.playlistId }),
          ...(input.videoIds === undefined ? {} : { videoIds: [...input.videoIds] }),
        },
      });
      return this.#appendCanonicalItem(item, input.signal, input.targetSlot);
    });
  }

  /**
   * Upgrade one legacy YouTube playlist source with its immutable manifest.
   * The source identity is rechecked after a CAS refresh so a late resolver
   * can never annotate a replaced/reordered queue occurrence.
   */
  updateYouTubeManifest(
    queueItemId: QueueItemId,
    input: UpdateProRoomYouTubeManifestInput,
    options: ProRoomPlaylistMutationOptions = {},
  ): Promise<ProRoomSnapshot> {
    return this.#enqueue(() => {
      this.#validateQueueItemId(queueItemId);
      const canonicalSource = canonicalItem({
        queueItemId,
        name: 'manifest-validation',
        source: {
          kind: 'youtube',
          playlistId: input.playlistId,
          videoId: input.videoId,
          videoIds: [...input.videoIds],
        },
      }).source;
      if (canonicalSource.kind !== 'youtube' || !canonicalSource.videoIds) {
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_YOUTUBE_MANIFEST_INVALID');
      }
      const canonicalVideoIds = [...canonicalSource.videoIds];

      return this.#mutate((snapshot) => {
        const index = snapshot.playlist.findIndex((item) => item.queueItemId === queueItemId);
        if (index === -1) return null;
        const current = snapshot.playlist[index]!;
        if (
          current.source.kind !== 'youtube' ||
          current.source.playlistId !== input.playlistId ||
          current.source.videoId !== input.videoId
        ) {
          return null;
        }
        // A manifest is immutable after the one legacy absent -> present
        // upgrade. Duplicate or conflicting late resolvers are both no-ops.
        if (current.source.videoIds) return null;

        const playlist = clonePlaylist(snapshot.playlist);
        playlist[index] = canonicalItem({
          ...current,
          source: {
            ...current.source,
            videoIds: canonicalVideoIds,
          },
        });
        return {
          playlist,
          currentQueueItemId: snapshot.currentQueueItemId,
          playback: clonePlayback(snapshot.playback),
        };
      }, options.signal);
    });
  }

  addLocalFiles(
    inputs: readonly AddProRoomLocalFileInput[],
    options: ProRoomPlaylistMutationOptions = {},
  ): Promise<ProRoomSnapshot> {
    return this.#enqueueUpload(async () => {
      let accepted = this.#requireSnapshot();
      for (const input of inputs) {
        accepted = (await this.#addLocalFile(input, options)).snapshot;
      }
      return cloneSnapshot(accepted);
    });
  }

  addLocalFile(
    input: AddProRoomLocalFileInput,
    options: ProRoomPlaylistMutationOptions = {},
  ): Promise<AddProRoomLocalFileResult> {
    return this.#enqueueUpload(() => this.#addLocalFile(input, options));
  }

  remove(
    queueItemId: QueueItemId,
    options: ProRoomPlaylistMutationOptions = {},
  ): Promise<ProRoomSnapshot> {
    return this.removeMany([queueItemId], options);
  }

  async removeMany(
    queueItemIds: readonly QueueItemId[],
    options: ProRoomPlaylistMutationOptions = {},
  ): Promise<ProRoomSnapshot> {
    const requested = new Set(queueItemIds);
    let cleanup = Promise.resolve();
    const accepted = await this.#enqueue(async () => {
      if ([...requested].some((queueItemId) => !isProRoomQueueItemId(queueItemId))) {
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_QUEUE_ITEM_ID_INVALID');
      }

      let removedAssetIds = new Set<string>();
      const accepted = await this.#mutate((snapshot) => {
        const removed = snapshot.playlist.filter((item) => requested.has(item.queueItemId));
        removedAssetIds = new Set(
          removed.flatMap((item) => (item.source.kind === 'pro-r2' ? [item.source.assetId] : [])),
        );
        if (removed.length === 0) return null;

        const nextPlaylist = snapshot.playlist.filter((item) => !requested.has(item.queueItemId));
        const removedCurrent =
          snapshot.currentQueueItemId !== null && requested.has(snapshot.currentQueueItemId);
        return {
          playlist: clonePlaylist(nextPlaylist),
          currentQueueItemId: removedCurrent ? null : snapshot.currentQueueItemId,
          playback: removedCurrent
            ? idlePlayback(snapshot.playback, this.#currentTimeMs())
            : clonePlayback(snapshot.playback),
        };
      }, options.signal);

      const survivingAssetIds = new Set(
        accepted.playlist.flatMap((item) =>
          item.source.kind === 'pro-r2' ? [item.source.assetId] : [],
        ),
      );
      cleanup = this.#cleanUpRemovedAssets(
        [...removedAssetIds].filter((assetId) => !survivingAssetIds.has(assetId)),
      );
      return accepted;
    });
    await cleanup;
    return accepted;
  }

  /** `order` with the moves of this device that the server has not answered. */
  applyPendingMoves(order: readonly QueueItemId[]): readonly QueueItemId[] {
    return this.#pendingMoves.reduce(replayQueueMove, order);
  }

  get hasPendingMoves(): boolean {
    return this.#pendingMoves.length > 0;
  }

  /** Move one row. `orderedQueueItemIds` is the queue that its drop left on the screen. */
  async reorder(
    queueItemId: QueueItemId,
    orderedQueueItemIds: readonly QueueItemId[],
    options: ProRoomPlaylistMutationOptions = {},
  ): Promise<ProRoomSnapshot> {
    const move: QueueMove = { queueItemId, order: [...orderedQueueItemIds] };
    this.#pendingMoves = [...this.#pendingMoves, move];
    // This request also carries the moves before it that did not get through.
    const carried = () => this.#pendingMoves.slice(0, this.#pendingMoves.indexOf(move) + 1);
    const settle = () => {
      this.#pendingMoves = this.#pendingMoves.slice(carried().length);
    };
    try {
      const accepted = await this.#sendMoves(move.order, queueItemId, carried, options);
      settle();
      return accepted;
    } catch (error) {
      // A newer drop was made on top of this one, so it takes the move along.
      if (this.#pendingMoves[this.#pendingMoves.length - 1] === move) settle();
      throw error;
    }
  }

  #sendMoves(
    requested: readonly QueueItemId[],
    movedQueueItemId: QueueItemId,
    carried: () => readonly QueueMove[],
    options: ProRoomPlaylistMutationOptions,
  ): Promise<ProRoomSnapshot> {
    return this.#enqueue(async () => {
      if (
        requested.some((queueItemId) => !isProRoomQueueItemId(queueItemId)) ||
        !requested.includes(movedQueueItemId) ||
        new Set(requested).size !== requested.length ||
        (options.baseRevision !== undefined && !isSafeNonNegativeInteger(options.baseRevision))
      ) {
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_REORDER_INVALID');
      }

      assertNotAborted(options.signal);
      const local = this.#requireSnapshot();
      // The legacy queue revision is the room revision from the most recent
      // queue projection. Presence/checkpoint writes can legitimately move
      // the manager ahead without changing that projection, so only a manager
      // trailing the dragged view needs an eager refresh.
      if (options.baseRevision !== undefined && local.revision < options.baseRevision) {
        const refreshed = await this.#api.getSnapshot(this.#code, options.signal);
        const accepted = await this.#accept(refreshed, true);
        if (accepted.revision < options.baseRevision) {
          throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_CONFLICT_REFRESH_STALE');
        }
      }

      // Only the moves go onto the latest queue, never the order that this
      // device saw: another participant may have moved other rows meanwhile.
      return this.#mutate((snapshot) => {
        const itemById = new Map(snapshot.playlist.map((item) => [item.queueItemId, item]));
        const order = carried().reduce(replayQueueMove, [...itemById.keys()]);
        return {
          playlist: clonePlaylist(order.map((queueItemId) => itemById.get(queueItemId)!)),
          currentQueueItemId: snapshot.currentQueueItemId,
          playback: clonePlayback(snapshot.playback),
        };
      }, options.signal);
    });
  }

  /** Make another playlist the room's active one; the server stops playback. */
  switchPlaylist(
    slot: number,
    options: ProRoomPlaylistMutationOptions = {},
  ): Promise<ProRoomSnapshot> {
    const operation = () => {
      if (!isPlaylistSlot(slot)) {
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_SLOT_INVALID');
      }
      return this.#slotMutation((snapshot) => {
        if (snapshot.playlistSlots.activeSlot === slot) return null;
        return (baseRevision, idempotencyKey, signal) =>
          this.#slotApi().switchPlaylist(
            { code: this.#code, baseRevision, slot, idempotencyKey },
            signal,
          );
      }, options.signal);
    };
    // The server adds a file only to the active playlist, so the one going up
    // lands in the playlist it was chosen for before this device leaves it.
    return this.#enqueueUpload(() => this.#enqueue(operation));
  }

  /**
   * Copy or move active-playlist rows to the end of other playlists, in
   * active-playlist order. A rebase drops rows and targets that no longer
   * qualify instead of failing the whole request; `count` is what went. With
   * nothing left to transfer the request fails as stale.
   */
  transferTracks(
    queueItemIds: readonly QueueItemId[],
    targetSlots: readonly number[],
    mode: PlaylistTransferMode,
    options: ProRoomPlaylistMutationOptions = {},
  ): Promise<TransferProRoomTracksResult> {
    const requested = new Set(queueItemIds);
    const targets = [...new Set(targetSlots)];
    return this.#enqueue(async () => {
      if (
        requested.size === 0 ||
        [...requested].some((queueItemId) => !isProRoomQueueItemId(queueItemId)) ||
        targets.length === 0 ||
        !targets.every(isPlaylistSlot) ||
        (mode !== 'copy' && mode !== 'move')
      ) {
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_TRANSFER_INVALID');
      }
      let count = 0;
      const snapshot = await this.#slotMutation((snapshot) => {
        const { activeSlot } = snapshot.playlistSlots;
        const ids = snapshot.playlist
          .filter((item) => requested.has(item.queueItemId))
          .map((item) => item.queueItemId);
        const slots = targets.filter((target) => target !== activeSlot);
        if (ids.length === 0 || slots.length === 0) {
          throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_TRANSFER_STALE');
        }
        count = ids.length;
        return (baseRevision, idempotencyKey, signal) =>
          this.#slotApi().transferPlaylistTracks(
            {
              code: this.#code,
              baseRevision,
              queueItemIds: ids,
              targetSlots: slots,
              mode,
              idempotencyKey,
            },
            signal,
          );
      }, options.signal);
      return { snapshot, count };
    });
  }

  updateMetadata(
    queueItemId: QueueItemId,
    patch: UpdateProRoomPlaylistMetadataInput,
    options: ProRoomPlaylistMutationOptions = {},
  ): Promise<ProRoomSnapshot> {
    return this.#enqueue(() => {
      this.#validateQueueItemId(queueItemId);
      return this.#mutate((snapshot) => {
        const index = snapshot.playlist.findIndex((item) => item.queueItemId === queueItemId);
        // Titles arrive late: a track that was never accepted, was removed or
        // belongs to another playlist by now has nothing left to describe.
        if (index === -1) return null;
        const current = snapshot.playlist[index]!;
        const next: ProRoomPlaylistWireItem = {
          ...current,
          source: current.source,
          ...(patch.name === undefined ? {} : { name: patch.name }),
        };
        for (const field of ['title', 'artist', 'thumbnail'] as const) {
          const value = patch[field];
          if (value === undefined) continue;
          if (value === null) delete next[field];
          else next[field] = value;
        }
        const canonical = canonicalItem(next);
        if (jsonEqual(canonical, current)) return null;
        const playlist = clonePlaylist(snapshot.playlist);
        playlist[index] = canonical;
        return {
          playlist,
          currentQueueItemId: snapshot.currentQueueItemId,
          playback: clonePlayback(snapshot.playback),
        };
      }, options.signal);
    });
  }

  updatePlayback(
    input: UpdateProRoomPlaybackInput,
    options: ProRoomPlaylistMutationOptions = {},
  ): Promise<ProRoomSnapshot> {
    return this.#enqueue(() => {
      if (
        (input.state !== 'idle' && input.state !== 'playing' && input.state !== 'paused') ||
        !isFiniteNonNegative(input.positionSeconds) ||
        (input.updatedAtMs !== undefined && !isSafeNonNegativeInteger(input.updatedAtMs)) ||
        (input.coordinatorEpoch !== undefined &&
          !isSafeNonNegativeInteger(input.coordinatorEpoch)) ||
        (input.youtubeVideoId !== undefined &&
          input.youtubeVideoId !== null &&
          !/^[A-Za-z0-9_-]{11}$/.test(input.youtubeVideoId)) ||
        (input.youtubeSubIndex !== undefined &&
          input.youtubeSubIndex !== null &&
          !isSafeNonNegativeInteger(input.youtubeSubIndex))
      ) {
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_PLAYBACK_INVALID');
      }

      const positionSeconds = input.positionSeconds === 0 ? 0 : input.positionSeconds;
      if (input.state === 'idle') {
        if (input.queueItemId !== null || positionSeconds !== 0) {
          throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_PLAYBACK_IDLE_INVALID');
        }
      } else if (input.queueItemId === null || !isProRoomQueueItemId(input.queueItemId)) {
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_QUEUE_ITEM_ID_INVALID');
      }

      return this.#mutate((snapshot) => {
        const coordinatorEpoch = input.coordinatorEpoch ?? snapshot.presence.coordinatorEpoch;
        if (coordinatorEpoch !== snapshot.presence.coordinatorEpoch) {
          throw new ProRoomPlaylistStateError(
            'PRO_ROOM_PLAYLIST_PLAYBACK_COORDINATOR_EPOCH_MISMATCH',
          );
        }

        const currentQueueItemId = input.state === 'idle' ? null : input.queueItemId;
        const selectedItem =
          currentQueueItemId === null
            ? null
            : snapshot.playlist.find((item) => item.queueItemId === currentQueueItemId);
        if (currentQueueItemId !== null && !selectedItem) {
          throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_QUEUE_ITEM_NOT_FOUND');
        }

        let youtubeVideoId: string | null = null;
        let youtubeSubIndex: number | null = null;
        if (selectedItem?.source.kind === 'youtube') {
          youtubeVideoId =
            input.youtubeVideoId === undefined ? selectedItem.source.videoId : input.youtubeVideoId;
          youtubeSubIndex =
            input.youtubeSubIndex === undefined
              ? (selectedItem.source.videoIds?.indexOf(youtubeVideoId ?? '') ?? 0)
              : input.youtubeSubIndex;
          if (
            youtubeVideoId === null ||
            youtubeSubIndex === null ||
            !/^[A-Za-z0-9_-]{11}$/.test(youtubeVideoId) ||
            !isSafeNonNegativeInteger(youtubeSubIndex) ||
            (selectedItem.source.videoIds !== undefined &&
              selectedItem.source.videoIds[youtubeSubIndex] !== youtubeVideoId)
          ) {
            throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_PLAYBACK_YOUTUBE_INVALID');
          }
        } else if (input.youtubeVideoId != null || input.youtubeSubIndex != null) {
          throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_PLAYBACK_YOUTUBE_INVALID');
        }

        const semanticallyIdentical =
          snapshot.currentQueueItemId === currentQueueItemId &&
          snapshot.playback.coordinatorEpoch === coordinatorEpoch &&
          snapshot.playback.state === input.state &&
          snapshot.playback.queueItemId === currentQueueItemId &&
          snapshot.playback.positionSeconds === positionSeconds &&
          snapshot.playback.youtubeVideoId === youtubeVideoId &&
          snapshot.playback.youtubeSubIndex === youtubeSubIndex;
        if (semanticallyIdentical) return null;

        if (snapshot.playback.revision >= Number.MAX_SAFE_INTEGER) {
          throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_PLAYBACK_REVISION_EXHAUSTED');
        }
        const requestedUpdatedAtMs = input.updatedAtMs ?? this.#currentTimeMs();
        return {
          playlist: clonePlaylist(snapshot.playlist),
          currentQueueItemId,
          playback: {
            coordinatorEpoch,
            revision: snapshot.playback.revision + 1,
            state: input.state,
            queueItemId: currentQueueItemId,
            positionSeconds,
            youtubeVideoId,
            youtubeSubIndex,
            updatedAtMs: Math.max(snapshot.playback.updatedAtMs, requestedUpdatedAtMs),
          },
        };
      }, options.signal);
    });
  }

  async #appendCanonicalItem(
    item: ProRoomPlaylistWireItem,
    signal?: AbortSignal,
    targetSlot?: number,
    onAttempt?: (playlist: readonly ProRoomPlaylistWireItem[]) => void,
  ): Promise<ProRoomSnapshot> {
    let firstSelectionRequest: ProRoomFirstAppendSelectionRequest | null = null;
    const accepted = await this.#mutate((snapshot) => {
      // An added track starts when nothing plays and no track is selected, as
      // in a Standard room. The intent may run again after a CAS refresh, where
      // a track that was selected meanwhile makes this null.
      firstSelectionRequest = null;
      const existing = snapshot.playlist.find(
        (candidate) => candidate.queueItemId === item.queueItemId,
      );
      if (existing) {
        if (jsonEqual(existing, item)) return null;
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_QUEUE_ITEM_COLLISION');
      }
      // The compact append always edits the active playlist. When another
      // playlist became active since `targetSlot` was chosen, adding the row
      // would put it in that one, so the append stops instead.
      if (targetSlot !== undefined && snapshot.playlistSlots.activeSlot !== targetSlot) {
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_SWITCHED');
      }
      this.#assertCapacity(snapshot, 1);
      onAttempt?.(snapshot.playlist);
      const canSelectAddedItem =
        snapshot.currentQueueItemId === null && snapshot.playback.state === 'idle';
      if (canSelectAddedItem) {
        firstSelectionRequest = {
          roomCode: snapshot.roomCode,
          queueItemId: item.queueItemId,
          coordinatorEpoch: snapshot.presence.coordinatorEpoch,
          basePlaybackRevision: snapshot.playback.revision,
          youtubeVideoId: item.source.kind === 'youtube' ? item.source.videoId : null,
          youtubeSubIndex:
            item.source.kind === 'youtube'
              ? (item.source.videoIds?.indexOf(item.source.videoId) ?? 0)
              : null,
        };
      }
      return {
        playlist: [...clonePlaylist(snapshot.playlist), canonicalItem(item)],
        // Queue mutations carry observations only. Selection/playback is
        // exclusively changed through the server playback command endpoint.
        currentQueueItemId: snapshot.currentQueueItemId,
        playback: clonePlayback(snapshot.playback),
      };
    }, signal);

    const request = firstSelectionRequest as ProRoomFirstAppendSelectionRequest | null;
    if (
      request &&
      this.#requestFirstAppendSelection &&
      accepted.playlist.some((candidate) => candidate.queueItemId === item.queueItemId) &&
      accepted.currentQueueItemId === null &&
      accepted.playback.state === 'idle' &&
      accepted.playback.queueItemId === null &&
      accepted.playback.revision === request.basePlaybackRevision &&
      accepted.presence.coordinatorEpoch === request.coordinatorEpoch
    ) {
      try {
        await this.#requestFirstAppendSelection(request, signal);
      } catch (error) {
        // The row (and, for files, its R2 asset reference) is already
        // canonical. A follow-up playback failure must never turn that
        // committed asset into an "uploaded orphan" cleanup candidate.
        try {
          await this.#reportFirstAppendSelectionError?.({ request, error });
        } catch {
          /* reporting is best effort */
        }
      }
    }
    return accepted;
  }

  async #addLocalFile(
    input: AddProRoomLocalFileInput,
    options: ProRoomPlaylistMutationOptions,
  ): Promise<AddProRoomLocalFileResult> {
    // Removals asked for before this file free its place and its storage.
    await this.#enqueue(() => undefined);
    await this.#cleanupTail;
    assertNotAborted(options.signal);
    assertMetadata({
      name: input.file.name,
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.artist === undefined ? {} : { artist: input.artist }),
      ...(input.thumbnail === undefined ? {} : { thumbnail: input.thumbnail }),
    });
    let accepted = this.#requireSnapshot();
    if (options.refreshBeforeUpload) {
      const refreshed = await this.#api.getSnapshot(this.#code, options.signal);
      accepted = await this.#accept(refreshed, true);
    }
    // The file belongs to the playlist that is active when its upload starts,
    // not to whichever one another administrator made active by its end.
    const queueItemId =
      input.queueItemId === undefined
        ? this.#nextQueueItemId()
        : this.#validateQueueItemId(input.queueItemId);
    const retryState = input.retryState;
    if (
      retryState?.target &&
      (retryState.target.owner !== this ||
        retryState.target.file !== input.file ||
        retryState.target.queueItemId !== queueItemId)
    ) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_MEDIA_UPLOAD_RETRY_MISMATCH');
    }
    const targetSlot = retryState?.target?.slot ?? accepted.playlistSlots.activeSlot;
    if (retryState && !retryState.target) {
      retryState.target = { owner: this, slot: targetSlot, queueItemId, file: input.file };
    }
    const existing = accepted.playlist.find((item) => item.queueItemId === queueItemId);
    if (existing) {
      const expected = retryState?.media.completion?.expectedSource;
      if (
        existing.source.kind === 'pro-r2' &&
        (retryState
          ? expected &&
            existing.source.assetId === expected.assetId &&
            existing.source.version === expected.version
          : existing.name === input.file.name)
      ) {
        return { snapshot: cloneSnapshot(accepted), queueItemId };
      }
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_QUEUE_ITEM_COLLISION');
    }
    try {
      if (accepted.playlistSlots.activeSlot !== targetSlot) {
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_SWITCHED');
      }
      this.#assertCapacity(accepted, 1);
      if (retryState) this.#assertRefusedPlaylistHasRoom(accepted, retryState);
    } catch (error) {
      const retained = retryState?.media.completion?.expectedSource.assetId;
      if (retryState && retained !== undefined) {
        await this.#releaseEndedUpload(retryState, retained);
      }
      throw error;
    }
    const upload = await this.#mediaTransfer.upload({
      code: this.#code,
      file: input.file,
      ...(input.sha256 === undefined ? {} : { sha256: input.sha256 }),
      ...(input.onProgress === undefined ? {} : { onProgress: input.onProgress }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      ...(retryState === undefined ? {} : { retryState: retryState.media }),
    });
    let attemptedPlaylist: readonly ProRoomPlaylistWireItem[] = [];
    let itemBytes = 0;
    try {
      assertNotAborted(options.signal);
      const item = canonicalItem({
        queueItemId,
        name: input.file.name,
        ...(input.title === undefined ? {} : { title: input.title }),
        ...(input.artist === undefined ? {} : { artist: input.artist }),
        ...(input.thumbnail === undefined ? {} : { thumbnail: input.thumbnail }),
        source: upload.asset,
      });
      itemBytes = jsonByteLength(item);
      accepted = await this.#enqueue(() =>
        this.#appendCanonicalItem(item, options.signal, targetSlot, (playlist) => {
          attemptedPlaylist = playlist;
        }),
      );
      return { snapshot: cloneSnapshot(accepted), queueItemId };
    } catch (error) {
      if (retryState && isPlaylistSizeRefusal(error)) {
        const playlistBytes = jsonByteLength(attemptedPlaylist);
        retryState.refusedPlaylist = { playlistBytes, itemBytes };
      }
      // The snapshot request may have committed on the server even when its
      // response was lost. Reconcile that exact queue/asset identity before
      // cleanup so an ambiguous success can never leave a canonical row
      // pointing at an asset we just deleted.
      if (!options.signal?.aborted) {
        try {
          const refreshed = await this.#api.getSnapshot(this.#code, options.signal);
          const reconciled = await this.#accept(refreshed, true);
          const committed = reconciled.playlist.find(
            (candidate) => candidate.queueItemId === queueItemId,
          );
          if (
            committed?.source.kind === 'pro-r2' &&
            committed.source.assetId === upload.asset.assetId
          ) {
            return { snapshot: cloneSnapshot(reconciled), queueItemId };
          }
          // A retained queue task may retry this same asset after refreshing
          // canonical state. Dismissal/retirement releases the continuation;
          // unreferenced remote assets remain under server-side GC ownership.
          // A playlist that did not take the asset releases it here.
          if (!retryState) await this.#bestEffortDelete(upload.asset.assetId, 'uploaded-orphan');
          else if (endsUpload(error)) {
            await this.#releaseEndedUpload(retryState, upload.asset.assetId);
          }
        } catch {
          // An unreadable authority is still ambiguous. Retaining an
          // unreferenced object for server-side cleanup is safer than deleting
          // an asset that may already be referenced by the canonical playlist.
        }
      }
      throw error;
    }
  }

  #mutate(intent: PlaylistIntent, signal?: AbortSignal): Promise<ProRoomSnapshot> {
    return this.#editWithRebase((snapshot, isRebase) => {
      const mutation = intent(snapshot, isRebase);
      if (!mutation || sameMutation(snapshot, mutation)) return null;
      return () => this.#attemptMutation(snapshot, mutation, signal);
    }, signal);
  }

  async #editWithRebase(
    build: PlaylistEditBuilder,
    signal?: AbortSignal,
  ): Promise<ProRoomSnapshot> {
    assertNotAborted(signal);
    let base = this.#requireSnapshot();
    for (let attempt = 1; ; attempt += 1) {
      const send = build(base, attempt > 1);
      if (!send) return cloneSnapshot(base);
      const result = await send();
      if (result.outcome === 'accepted') return result.snapshot;
      if (attempt >= EDIT_MAX_ATTEMPTS) throw result.error;

      if (attempt > 1) await pauseAfterConflict(attempt, signal);
      assertNotAborted(signal);
      const refreshed = await this.#api.getSnapshot(this.#code, signal);
      const accepted = await this.#accept(refreshed, true);
      if (accepted.revision <= base.revision) {
        throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_CONFLICT_REFRESH_STALE');
      }
      base = accepted;
    }
  }

  async #attemptMutation(
    base: ProRoomSnapshot,
    mutation: PlaylistMutation,
    signal?: AbortSignal,
  ): Promise<PlaylistMutationAttempt> {
    assertNotAborted(signal);
    if (mutation.playlist.length > PRO_ROOM_MAX_PLAYLIST_ITEMS) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_LIMIT_REACHED');
    }
    const idempotencyKey = this.#nextIdempotencyKey();
    let incoming: ProRoomSnapshot;
    try {
      const baseById = new Map(base.playlist.map((item) => [item.queueItemId, item]));
      const baseOrder = base.playlist.map((item) => item.queueItemId);
      const nextOrder = mutation.playlist.map((item) => item.queueItemId);
      const compactInput: UpdateProRoomCompactSnapshotInput = {
        code: this.#code,
        baseRevision: base.revision,
        playlistOrder: jsonEqual(baseOrder, nextOrder) ? null : nextOrder,
        upserts: clonePlaylist(
          mutation.playlist.filter((item) => !jsonEqual(baseById.get(item.queueItemId), item)),
        ),
        currentQueueItemId: mutation.currentQueueItemId,
        playback: clonePlayback(mutation.playback),
        idempotencyKey,
      };
      incoming = await this.#api.updateCompactSnapshot(compactInput, signal);
    } catch (error) {
      if (isRevisionConflict(error)) return { outcome: 'conflict', error };
      throw error;
    }
    return {
      outcome: 'accepted',
      snapshot: await this.#accept(incoming, incoming.revision > base.revision),
    };
  }

  /**
   * Server-side playlist edits (switch, transfer) send intent rather than a
   * compact playlist. They share #mutate's bounded CAS refresh/rebase.
   */
  #slotMutation(build: SlotRequestBuilder, signal?: AbortSignal): Promise<ProRoomSnapshot> {
    return this.#editWithRebase((snapshot) => {
      const send = build(snapshot);
      return send && (() => this.#attemptSlotMutation(snapshot, send, signal));
    }, signal);
  }

  async #attemptSlotMutation(
    base: ProRoomSnapshot,
    send: SlotRequest,
    signal?: AbortSignal,
  ): Promise<PlaylistMutationAttempt> {
    assertNotAborted(signal);
    let incoming: ProRoomSnapshot;
    try {
      incoming = await send(base.revision, this.#nextIdempotencyKey(), signal);
    } catch (error) {
      if (isRevisionConflict(error)) return { outcome: 'conflict', error };
      throw error;
    }
    return {
      outcome: 'accepted',
      snapshot: await this.#accept(incoming, incoming.revision > base.revision),
    };
  }

  #slotApi(): Required<Pick<ProRoomPlaylistStateApi, 'switchPlaylist' | 'transferPlaylistTracks'>> {
    const api = this.#api;
    const { switchPlaylist, transferPlaylistTracks } = api;
    if (!switchPlaylist || !transferPlaylistTracks) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_SLOTS_UNAVAILABLE');
    }
    return {
      switchPlaylist: switchPlaylist.bind(api),
      transferPlaylistTracks: transferPlaylistTracks.bind(api),
    };
  }

  #accept(incoming: ProRoomSnapshot, acceptSuperseded = false): Promise<ProRoomSnapshot> {
    // Preserve user-action FIFO, but never make presence/authority acceptance
    // wait for an upload, cleanup request, CAS network round or a first-append
    // playback follow-up that can itself need a heartbeat. Only projection and
    // its transactional sink share this short independent lane.
    const operation = () => this.#acceptSerial(incoming, acceptSuperseded);
    const result = this.#acceptanceTail.then(operation, operation);
    this.#acceptanceTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async #acceptSerial(
    incoming: ProRoomSnapshot,
    acceptSuperseded: boolean,
  ): Promise<ProRoomSnapshot> {
    // An unchanged heartbeat hands back the very object accepted last time,
    // whose content #snapshot already holds. Skip the re-parse, the deep
    // comparison and the defensive copy: the caller already owns that object.
    if (this.#snapshot && incoming === this.#snapshotSource) return incoming;
    const result = applyProRoomSnapshotMonotonically(this.#snapshot, incoming);
    if (result.outcome === 'stale' && acceptSuperseded && result.snapshot) {
      // A validated response from this room can arrive after a newer heartbeat
      // already projected its commit (or a later mutation). Retain that state;
      // malformed/equal-revision conflicts still fail, and upload recovery
      // still checks the exact queue/asset reference in the returned snapshot.
      return cloneSnapshot(result.snapshot);
    }
    if (
      result.outcome === 'invalid' ||
      result.outcome === 'stale' ||
      result.outcome === 'conflict'
    ) {
      throw new ProRoomPlaylistStateError(
        `PRO_ROOM_PLAYLIST_SNAPSHOT_${result.outcome.toUpperCase()}`,
      );
    }
    const accepted = result.snapshot;
    if (!accepted || accepted.roomCode !== this.#code) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_SNAPSHOT_MISMATCH');
    }
    if (result.outcome === 'duplicate') {
      this.#snapshotSource = incoming;
      return cloneSnapshot(accepted);
    }

    const projected = this.#projection.project(accepted.playlist);

    // Projection is part of accepting a snapshot, not a best-effort side
    // effect. Do not advance the manager clock until the sink has committed
    // the corresponding legacy view; otherwise a transient sink failure makes
    // the same authoritative snapshot look like a duplicate and it can never
    // be projected on retry.
    await this.#sink({ snapshot: cloneSnapshot(accepted), playlist: projected });
    this.#snapshot = accepted;
    this.#snapshotSource = incoming;
    return cloneSnapshot(accepted);
  }

  #requireSnapshot(): ProRoomSnapshot {
    if (!this.#snapshot) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_SESSION_INACTIVE');
    }
    return this.#snapshot;
  }

  #assertCapacity(snapshot: ProRoomSnapshot, additionalItems: number): void {
    if (snapshot.playlist.length + additionalItems > PRO_ROOM_MAX_PLAYLIST_ITEMS) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_LIMIT_REACHED');
    }
  }

  /**
   * The server measures a playlist only when a finished file is added. After
   * such a refusal the retry is refused before the file goes up again, until
   * the playlist became smaller and has room for the row.
   */
  #assertRefusedPlaylistHasRoom(
    snapshot: ProRoomSnapshot,
    { refusedPlaylist: refused }: ProRoomLocalFileRetryState,
  ): void {
    if (!refused) return;
    const bytes = jsonByteLength(snapshot.playlist);
    if (bytes >= refused.playlistBytes || bytes + refused.itemBytes > PRO_ROOM_MAX_PLAYLIST_BYTES) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_LIMIT_REACHED');
    }
  }

  #nextQueueItemId(): QueueItemId {
    return this.#validateQueueItemId(this.#createQueueItemId());
  }

  #validateQueueItemId(queueItemId: QueueItemId): QueueItemId {
    if (!isProRoomQueueItemId(queueItemId)) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_QUEUE_ITEM_ID_INVALID');
    }
    return queueItemId;
  }

  #currentTimeMs(): number {
    const now = this.#now();
    if (!Number.isSafeInteger(now) || now < 0) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_CLOCK_INVALID');
    }
    return now;
  }

  #nextIdempotencyKey(): string {
    const key = this.#createIdempotencyKey();
    if (typeof key !== 'string' || key.length === 0 || this.#issuedIdempotencyKeys.has(key)) {
      throw new ProRoomPlaylistStateError('PRO_ROOM_PLAYLIST_IDEMPOTENCY_KEY_REUSED');
    }
    this.#issuedIdempotencyKeys.add(key);
    this.#issuedIdempotencyKeyOrder.push(key);
    while (this.#issuedIdempotencyKeyOrder.length > CLIENT_IDEMPOTENCY_HISTORY_MAX_ITEMS) {
      const expired = this.#issuedIdempotencyKeyOrder.shift();
      if (expired !== undefined) this.#issuedIdempotencyKeys.delete(expired);
    }
    return key;
  }

  /**
   * A switched or full playlist did not take the uploaded asset. Release it now
   * instead of letting it hold room quota until the server's orphan cleanup,
   * and drop the continuation so it never names the deleted asset. A switch
   * leaves no retry. The retry after a full playlist reserves and uploads
   * anew; while this deletion is unconfirmed it repeats it first, so the file
   * does not count twice. The server refuses to delete an asset that any
   * playlist names.
   */
  async #releaseEndedUpload(
    retryState: ProRoomLocalFileRetryState,
    assetId: string,
  ): Promise<void> {
    delete retryState.media.completion;
    retryState.media.unreleasedAssetId = assetId;
    if (await this.#bestEffortDelete(assetId, 'uploaded-orphan')) {
      delete retryState.media.unreleasedAssetId;
    }
  }

  /** Whether the server confirmed the deletion. */
  async #bestEffortDelete(
    assetId: string,
    reason: ProRoomMediaCleanupErrorEvent['reason'],
  ): Promise<boolean> {
    try {
      await this.#mediaTransfer.deleteAsset({ code: this.#code, assetId });
      return true;
    } catch (error) {
      try {
        await this.#reportMediaCleanupError?.({ reason, assetId, error });
      } catch {
        // Cleanup reporting is observational and must not replace the original
        // mutation result or failure.
      }
      return false;
    }
  }

  /**
   * Delete removed files one after another. Each deletion moves the room
   * revision, so it takes a turn like an edit instead of racing one, and joins
   * the line only when the one before it is done: a later edit waits for one
   * deletion, not for all of them.
   */
  #cleanUpRemovedAssets(assetIds: readonly string[]): Promise<void> {
    if (assetIds.length === 0) return Promise.resolve();
    this.#cleanupTail = this.#cleanupTail.then(async () => {
      for (const assetId of assetIds) {
        await this.#enqueue(() => this.#bestEffortDelete(assetId, 'removed-unreferenced'));
      }
    });
    return this.#cleanupTail;
  }

  #enqueueUpload<T>(operation: () => Promise<T> | T): Promise<T> {
    const result = this.#uploadTail.then(operation, operation);
    this.#uploadTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  #enqueue<T>(operation: () => Promise<T> | T): Promise<T> {
    const result = this.#operationTail.then(operation, operation);
    this.#operationTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}
