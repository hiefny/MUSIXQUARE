/** Installed clients and the PRO service share this session protocol across app releases. */
export const proSessionSchema = {
  snapshot: 2,
  playbackResult: 1,
  settingsSync: 1,
  queueMode: 1,
} as const;

export const PRO_ROOM_FACADE_PREFIX = '/api/pro-room';
export const PRO_ROOMS_PATH = '/v1/rooms';
/** Coarse platform of the entering device; an iPad's user agent reads as a Mac. */
export const DEVICE_PLATFORM_HEADER = 'X-MXQR-Device-Platform';

/** The longest file, or video that ends, whose length the App and the room take. */
export const PRO_ROOM_MEDIA_MAX_DURATION_SECONDS = 7 * 24 * 60 * 60;
/**
 * Ten years: a live's position counts from the start of its broadcast, and some
 * have run for years. The developer API and its schema use the same value.
 */
export const PRO_ROOM_PLAYBACK_MAX_POSITION_SECONDS = 10 * 365 * 24 * 60 * 60;
/** The last place in a YouTube playlist that a playback state or command can name. */
export const PRO_ROOM_YOUTUBE_SUB_INDEX_MAX = 100_000;

/**
 * Why the room itself ended a share, beside the idle system-audio state it
 * answers with. A header, because the App refuses an unknown key in that state.
 */
export const SYSTEM_AUDIO_END_REASON_HEADER = 'X-MXQR-System-Audio-End';
export type SystemAudioEndReason = 'device-limit' | 'duration-limit';

/**
 * Request header of a presence entry whose device still plays what the room
 * played before it fell asleep. A header, so a room that does not know it
 * ignores it. The room reads it as in `continuedPositionSeconds` of the Worker.
 */
export const PRO_ROOM_PLAYING_CHECKPOINT_HEADER = 'X-MXQR-Pro-Playing-Checkpoint';

/**
 * Request header, with the value 1, of a heartbeat whose device keeps the
 * playlist of the `playlistRevision` it names. When the room still has that
 * revision, a changed room answers `snapshotWithoutPlaylist` in place of
 * `snapshot`. A header, so a room that does not know it answers in full.
 */
export const PRO_ROOM_KNOWN_PLAYLIST_HEADER = 'X-MXQR-Pro-Known-Playlist';

/**
 * Request header, with the value 1, of a heartbeat whose device takes changed
 * settings from the answer. When the sound settings or the repeat and shuffle
 * modes changed after the room revision it names, the answer carries them as
 * `settingsSync` and `queueMode` beside the snapshot, so the device need not
 * ask again. A header, so a room that does not know it leaves them out.
 */
export const PRO_ROOM_CHANGED_SETTINGS_HEADER = 'X-MXQR-Pro-Changed-Settings';

/** What the entering device plays, and the room state it last had for that. */
export interface ProRoomPlayingCheckpoint {
  readonly queueItemId: string;
  readonly playbackRevision: number;
  readonly roomEpoch: number;
  readonly positionSeconds: number;
}

export function encodeProRoomPlayingCheckpoint(value: ProRoomPlayingCheckpoint): string {
  return JSON.stringify([
    value.queueItemId,
    value.playbackRevision,
    value.roomEpoch,
    value.positionSeconds,
  ]);
}

/** Null for anything else: the entry then goes on as one without the header. */
export function parseProRoomPlayingCheckpoint(
  header: string | null,
): ProRoomPlayingCheckpoint | null {
  if (!header || header.length > 256) return null;
  let value: unknown;
  try {
    value = JSON.parse(header);
  } catch {
    return null;
  }
  if (!Array.isArray(value) || value.length !== 4) return null;
  const [queueItemId, playbackRevision, roomEpoch, positionSeconds] = value as unknown[];
  if (
    typeof queueItemId !== 'string' ||
    !Number.isSafeInteger(playbackRevision) ||
    !Number.isSafeInteger(roomEpoch) ||
    typeof positionSeconds !== 'number' ||
    !Number.isFinite(positionSeconds)
  )
    return null;
  return {
    queueItemId,
    playbackRevision: playbackRevision as number,
    roomEpoch: roomEpoch as number,
    positionSeconds,
  };
}

/**
 * Request header of an entry (a new session or a presence entry) that wants its
 * signaling ticket in the same answer, as `signaling` beside the snapshot. A
 * header, so a room that does not know it answers as before, and an App that
 * does not send it never gets a field it would refuse.
 */
export const PRO_ROOM_ENTRY_TICKET_HEADER = 'X-MXQR-Pro-Entry-Ticket';

export function proRoomPath(code: string): string {
  return `${PRO_ROOMS_PATH}/${code}`;
}

export function proRoomCodeFromPath(pathname: string): string | undefined {
  if (!pathname.startsWith(PRO_ROOMS_PATH + '/')) return undefined;
  return /^(0\d{5})(?:\/|$)/.exec(pathname.slice(PRO_ROOMS_PATH.length + 1))?.[1];
}

export function matchProRoomFacade(pathname: string) {
  if (!pathname.startsWith(PRO_ROOM_FACADE_PREFIX + '/')) return null;
  const upstreamPath = pathname.slice(PRO_ROOM_FACADE_PREFIX.length);
  const roomCode = proRoomCodeFromPath(upstreamPath);
  return roomCode ? { upstreamPath, roomCode } : null;
}
