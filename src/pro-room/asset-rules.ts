/** What every PRO module asks of a stored audio file before it uses one. */

import { resolveAudioMime } from '../media/audio-file.ts';
import { PRO_ROOM_MAX_ASSET_BYTES, type ProRoomR2Source } from './contracts.ts';

/** The ID of an asset, and of a participant, a member and a presence. */
export const OPAQUE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{15,127}$/;
export const MIME_RE =
  /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}$/;
export const SHA256_RE = /^(?:[a-f0-9]{64}|[A-Za-z0-9_-]{43})$/;

export function isProRoomUploadSizeAllowed(size: number): boolean {
  return Number.isSafeInteger(size) && size > 0 && size <= PRO_ROOM_MAX_ASSET_BYTES;
}

export function effectiveMime(name: string, mime?: string): string {
  return resolveAudioMime(name, mime) || 'application/octet-stream';
}

export function sameR2Source(left: ProRoomR2Source, right: ProRoomR2Source): boolean {
  return (
    left.kind === right.kind &&
    left.assetId === right.assetId &&
    left.version === right.version &&
    left.byteLength === right.byteLength &&
    left.mime === right.mime &&
    left.sha256 === right.sha256
  );
}
