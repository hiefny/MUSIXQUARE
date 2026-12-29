/** Storage addresses and diagnostics shared across PRO Worker rollouts. */
const namespace = 'pro-room:v2:';
// The bounded core and the playlist rows have separate keys, so a large queue
// cannot crowd media completion metadata out of the Durable Object record.
const playlistPrefix = namespace + 'playlist:';
const slotItemPrefix = namespace + 'slot-item:';

export const roomStorage = Object.freeze({
  invalid: Object.freeze({
    batch: 'PRO_ROOM_PERSISTENCE_V2_BATCH_INVALID',
    core: 'PRO_ROOM_PERSISTENCE_V2_CORE_INVALID',
    playlist: 'PRO_ROOM_PERSISTENCE_V2_PLAYLIST_INVALID',
    slots: 'PRO_ROOM_PERSISTENCE_V2_SLOTS_INVALID',
  }),
  botRoomHour: (roomCode: string) => `bot-room-hour-v1:${roomCode}`,
  core: namespace + 'core',
  slots: namespace + 'slots',
  stateSchema: 1,
  coreSchema: 2,
  slotsSchema: 1,
  playlistPrefix,
  playlistItem: (queueItemId: string) => playlistPrefix + queueItemId,
  slotItem: (queueItemId: string) => slotItemPrefix + queueItemId,
});
