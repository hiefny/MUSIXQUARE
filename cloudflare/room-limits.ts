/**
 * Limits that the App and the Workers must agree on. A file that one side
 * accepts and the other refuses would upload and then fail to arrive.
 */

/** The largest audio file a room stores: a Standard room's shared file or a PRO room's upload. */
export const ROOM_FILE_MAX_BYTES = 200 * 1024 * 1024;

/** A room has this many playlists. */
export const ROOM_PLAYLIST_COUNT = 3;
