import { CONTROL_API_VERSION } from '../src/control/protocol.ts';

export const DEVELOPER_ROOMS_PREFIX = '/rooms/';

export const apiVersionHeader = {
  name: 'Musixquare-Version',
  value: String(CONTROL_API_VERSION),
  // Keep unpinned clients on 2. A new major needs an explicit compatibility decision.
  defaultValue: '2' satisfies `${typeof CONTROL_API_VERSION}`,
} as const;

/** Public control vocabulary. No credentials, UI imports or transport state. */
export const reads = {
  getCapabilities: { path: '/capabilities', scopes: [] },
  'room.get': { path: '', scopes: ['room:read'] },
  'playback.get': { path: '/playback', scopes: ['playback:read'] },
  'audio.getEffects': { path: '/effects', scopes: ['effects:read'] },
  'queue.getMode': { path: '/queue-mode', scopes: ['playback:read'] },
  'queue.get': { path: '/queue', scopes: ['queue:read'] },
  'playlists.get': { path: '/playlists', scopes: ['queue:read'] },
  'playlists.getQueue': { path: '/playlists/{playlist}/queue', scopes: ['queue:read'] },
  'commands.get': { path: '/commands/{commandId}', scopes: [] },
} as const;

export const actions = {
  'playback.play': ['playback:control'],
  'playback.pause': ['playback:control'],
  'playback.next': ['playback:control'],
  'playback.seek': ['playback:control'],
  'playback.playItem': ['playback:control'],
  'playlists.select': ['playback:control'],
  'audio.setEffects': ['effects:control'],
  'queue.setMode': ['playback:control'],
  'queue.add': ['queue:write'],
  'queue.addBatch': ['queue:write'],
  'queue.remove': ['queue:write'],
  'queue.reorder': ['queue:write'],
  'queue.clearOwned': ['queue:write'],
  'queue.clear': ['queue:write'],
  'media.beginUpload': ['media:upload', 'queue:write'],
  'media.completeUpload': ['media:upload', 'queue:write'],
} as const;

export type ReadCommand = keyof typeof reads;
export type Action = keyof typeof actions;
export type ProCommand = ReadCommand | Action;
export type Scope =
  (typeof reads)[ReadCommand]['scopes'][number] | (typeof actions)[Action][number];

export function isAction(name: string): name is Action {
  return Object.prototype.hasOwnProperty.call(actions, name);
}

export function isRead(name: string): name is ReadCommand {
  return Object.prototype.hasOwnProperty.call(reads, name);
}
