/**
 * What a request to the Developer API may hold. The public API Worker, the
 * private one and the PRO room each check a request again, with these rules.
 *
 * Only the room trims the names and titles that it stores, so it hands in its
 * own reader of those.
 */

import { isUnplayableAudioType } from '../src/media/unplayable-audio.ts';
import { parseRoomEffectsPatch, type RoomEffectsPatch } from './pro-room-effects.ts';
import { PRO_ROOM_PLAYLIST_SLOT_COUNT } from './pro-room-playlists.ts';
import { QUEUE_ITEM_ID_RE } from './pro-room-queue-mode.ts';
import { PRO_ROOM_PLAYBACK_MAX_POSITION_SECONDS } from './pro-room-session-contract.ts';
import { hasExactKeys, isRecord, isSafeNonNegativeInteger } from './pro-room-validation.ts';

type JsonRecord = Record<string, unknown>;

export const ROOM_CODE_RE = /^0\d{5}$/;
export const API_KEY_ID_RE = /^[A-Za-z0-9_-]{16}$/;
export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._~-]{14,126})[A-Za-z0-9]$/;
export const COMMAND_ID_RE = /^cmd_[A-Za-z0-9_-]{22}$/;
export const ASSET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{15,127}$/;
export const MIME_RE =
  /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}$/;
export const SHA256_RE = /^(?:[a-f0-9]{64}|[A-Za-z0-9_-]{43})$/;
export const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
export const YOUTUBE_PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
export const YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS = 5_000;
const YOUTUBE_BATCH_MAX_ITEMS = 100;
export const ASSET_MAX_BYTES = 200 * 1024 * 1024;

export const COMMAND_STATUSES: ReadonlySet<unknown> = new Set([
  'pending',
  'dispatched',
  'applied',
  'rejected',
  'expired',
]);
export const COMMAND_RESULT_CODES: ReadonlySet<unknown> = new Set([
  'applied',
  'already_applied',
  'busy',
  'no_media',
  'stale_queue',
  'unsupported_mode',
  'expired',
  'execution_failed',
  'coordinator_changed',
  'coordinator_incompatible',
  'coordinator_unavailable',
]);

export const QUEUE_ITEM_ADDED_BY_VALUES: ReadonlySet<unknown> = new Set([
  'participant',
  'current_api_key',
  'another_api_key',
]);

/** Room playlists are numbered from 1 ("Playlist", "Playlist 2", "Playlist 3"). */
export function isPlaylistNumber(value: unknown): value is number {
  return isSafeNonNegativeInteger(value) && value >= 1 && value <= PRO_ROOM_PLAYLIST_SLOT_COUNT;
}

export type DeveloperCommand =
  | { type: 'play' | 'pause' | 'next' }
  | { type: 'seek'; positionSeconds: number }
  // Without `playlist` the command plays an item of the active playlist.
  | { type: 'play_item'; queueItemId: string; youtubeSubIndex?: number; playlist?: number }
  | { type: 'switch_playlist'; playlist: number }
  | { type: 'set_effects'; effects: RoomEffectsPatch };

export function parseDeveloperCommand(value: unknown): DeveloperCommand | null {
  if (!isRecord(value)) return null;
  if (value.type === 'play' || value.type === 'pause' || value.type === 'next') {
    return hasExactKeys(value, ['type']) ? { type: value.type } : null;
  }
  if (value.type === 'seek') {
    return hasExactKeys(value, ['type', 'positionSeconds']) &&
      typeof value.positionSeconds === 'number' &&
      Number.isFinite(value.positionSeconds) &&
      value.positionSeconds >= 0 &&
      value.positionSeconds <= PRO_ROOM_PLAYBACK_MAX_POSITION_SECONDS
      ? { type: 'seek', positionSeconds: value.positionSeconds }
      : null;
  }
  if (value.type === 'play_item') {
    return hasExactKeys(value, ['type', 'queueItemId'], ['youtubeSubIndex', 'playlist']) &&
      typeof value.queueItemId === 'string' &&
      QUEUE_ITEM_ID_RE.test(value.queueItemId) &&
      (value.youtubeSubIndex === undefined ||
        (isSafeNonNegativeInteger(value.youtubeSubIndex) &&
          value.youtubeSubIndex < YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS)) &&
      (value.playlist === undefined || isPlaylistNumber(value.playlist))
      ? {
          type: 'play_item',
          queueItemId: value.queueItemId,
          ...(value.youtubeSubIndex === undefined
            ? {}
            : { youtubeSubIndex: value.youtubeSubIndex }),
          ...(value.playlist === undefined ? {} : { playlist: value.playlist }),
        }
      : null;
  }
  if (value.type === 'switch_playlist') {
    return hasExactKeys(value, ['type', 'playlist']) && isPlaylistNumber(value.playlist)
      ? { type: 'switch_playlist', playlist: value.playlist }
      : null;
  }
  if (value.type === 'set_effects') {
    const effects = hasExactKeys(value, ['type', 'effects'])
      ? parseRoomEffectsPatch(value.effects)
      : null;
    return effects ? { type: 'set_effects', effects } : null;
  }
  return null;
}

interface QueueModeUpdate extends JsonRecord {
  baseRevision: number;
  repeatMode: 'off' | 'all' | 'one';
  shuffleEnabled: boolean;
}

export function parseQueueModeUpdate(value: unknown): QueueModeUpdate | null {
  return hasExactKeys(value, ['baseRevision', 'repeatMode', 'shuffleEnabled']) &&
    isSafeNonNegativeInteger(value.baseRevision) &&
    (value.repeatMode === 'off' || value.repeatMode === 'all' || value.repeatMode === 'one') &&
    typeof value.shuffleEnabled === 'boolean'
    ? {
        baseRevision: value.baseRevision,
        repeatMode: value.repeatMode,
        shuffleEnabled: value.shuffleEnabled,
      }
    : null;
}

interface MediaMetadata extends JsonRecord {
  name: string;
  title?: string;
  artist?: string;
  thumbnail?: string;
}

function metadataText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512;
}

function parseMetadata(value: JsonRecord): MediaMetadata | null {
  if (!metadataText(value.name)) return null;
  const metadata: MediaMetadata = { name: value.name };
  for (const key of ['title', 'artist', 'thumbnail']) {
    if (value[key] === undefined) continue;
    if (!metadataText(value[key])) return null;
    metadata[key] = value[key];
  }
  return metadata;
}

export interface YouTubeItem extends MediaMetadata {
  videoId: string;
  playlistId?: string;
  videoIds?: string[];
}

export function parseYouTubeVideoIds(
  value: unknown,
  playlistId: string | undefined,
  videoId: string,
): string[] | null | undefined {
  if (value === undefined) return undefined;
  if (
    playlistId === undefined ||
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS ||
    value.some((item) => typeof item !== 'string' || !YOUTUBE_VIDEO_ID_RE.test(item)) ||
    !value.includes(videoId)
  ) {
    return null;
  }
  return [...value];
}

export function parseYouTubeItem(
  value: unknown,
  readMetadata: typeof parseMetadata = parseMetadata,
): YouTubeItem | null {
  if (
    !hasExactKeys(
      value,
      ['videoId', 'name'],
      ['playlistId', 'videoIds', 'title', 'artist', 'thumbnail'],
    ) ||
    typeof value.videoId !== 'string' ||
    !YOUTUBE_VIDEO_ID_RE.test(value.videoId) ||
    (value.playlistId !== undefined &&
      (typeof value.playlistId !== 'string' || !YOUTUBE_PLAYLIST_ID_RE.test(value.playlistId)))
  ) {
    return null;
  }
  const videoIds = parseYouTubeVideoIds(value.videoIds, value.playlistId, value.videoId);
  const metadata = readMetadata(value);
  if (videoIds === null || !metadata) return null;
  return {
    videoId: value.videoId,
    ...(value.playlistId === undefined ? {} : { playlistId: value.playlistId }),
    ...(videoIds === undefined ? {} : { videoIds }),
    ...metadata,
  };
}

/** One batch of tracks, in which the videos of one YouTube playlist become one track. */
export function parseYouTubeItems(
  value: unknown,
  readItem: (item: unknown) => YouTubeItem | null,
): YouTubeItem[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > YOUTUBE_BATCH_MAX_ITEMS) {
    return null;
  }
  const result: YouTubeItem[] = [];
  const playlists = new Map<string, { index: number; hasManifest: boolean }>();
  for (const candidate of value) {
    const item = readItem(candidate);
    if (!item) return null;
    const state = item.playlistId === undefined ? undefined : playlists.get(item.playlistId);
    if (!state) {
      if (item.playlistId !== undefined) {
        playlists.set(item.playlistId, {
          index: result.length,
          hasManifest: item.videoIds !== undefined,
        });
      }
      result.push(item);
      continue;
    }
    const existing = result[state.index];
    if (!existing || state.hasManifest !== (item.videoIds !== undefined)) return null;
    if (state.hasManifest) {
      const { videoIds } = item;
      if (
        existing.videoIds?.length !== videoIds?.length ||
        existing.videoIds?.some((videoId, index) => videoId !== videoIds?.[index])
      ) {
        return null;
      }
      continue;
    }
    const videoIds = [...(existing.videoIds ?? [existing.videoId]), item.videoId];
    if (videoIds.length > YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS) return null;
    result[state.index] = { ...existing, videoIds };
  }
  return result;
}

const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'wav',
  'flac',
  'm4a',
  'aac',
  'ogg',
  'oga',
  'opus',
  'webm',
  'aif',
  'aiff',
  'caf',
]);

function isAudioCandidate(name: string, mime: string): boolean {
  if (isUnplayableAudioType(mime.toLowerCase())) return false;
  if (/^audio\//i.test(mime) || mime.toLowerCase() === 'application/ogg') return true;
  if (mime.toLowerCase() !== 'application/octet-stream') return false;
  const extension = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  return AUDIO_EXTENSIONS.has(extension);
}

export interface MediaUpload extends MediaMetadata {
  byteLength: number;
  mime: string;
  sha256?: string;
}

export function parseMediaUpload(
  value: unknown,
  readMetadata: typeof parseMetadata = parseMetadata,
): MediaUpload | null {
  if (
    !hasExactKeys(
      value,
      ['name', 'byteLength', 'mime'],
      ['sha256', 'title', 'artist', 'thumbnail'],
    ) ||
    !isSafeNonNegativeInteger(value.byteLength) ||
    value.byteLength <= 0 ||
    value.byteLength > ASSET_MAX_BYTES ||
    typeof value.mime !== 'string' ||
    !MIME_RE.test(value.mime) ||
    (value.sha256 !== undefined &&
      (typeof value.sha256 !== 'string' || !SHA256_RE.test(value.sha256)))
  ) {
    return null;
  }
  const metadata = readMetadata(value);
  return metadata && isAudioCandidate(metadata.name, value.mime)
    ? {
        ...metadata,
        byteLength: value.byteLength,
        mime: value.mime,
        ...(value.sha256 === undefined ? {} : { sha256: value.sha256 }),
      }
    : null;
}
