/** Private service bindings only. The public control API has its own URL and payloads. */
function routes(prefix: string) {
  return {
    read: prefix + '/read',
    commands: { create: prefix + '/commands/create', status: prefix + '/commands/status' },
    queue: { mutate: prefix + '/queue/mutate', updateMode: prefix + '/queue-mode/update' },
    media: {
      reserve: prefix + '/media/uploads/create',
      complete: prefix + '/media/uploads/complete',
    },
  } as const;
}

export const facadeRoutes = routes('/internal/v1');
export const roomRoutes = routes('/internal/developer/v1');

// Validate each private projection before selecting fields for an external caller.
export const projectionSchema = {
  room: 1,
  playback: 1,
  queue: 1,
  effects: 2,
  'queue-mode': 1,
  playlists: 1,
  'playlist-queue': 1,
} as const;

export type Projection = keyof typeof projectionSchema;

/** A newly reserved file starts at this object revision, regardless of its receipt schema. */
export const INITIAL_MEDIA_ASSET_VERSION = 1;

export const receiptSchema = {
  command: 1,
  uploadReservation: 1,
  uploadCompletion: 1,
} as const;
