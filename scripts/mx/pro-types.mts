import type { Capabilities, QueueMode } from '../../src/control/client.ts';
import type { RoomEffectsState } from '../../src/core/room-effects.ts';
import type { ProCommand } from '../../cloudflare/developer-api-catalog.ts';

type Quota = {
  limitBytes: number;
  perAssetLimitBytes: number;
  usedBytes: number;
  reservedBytes: number;
};
type Resource = { roomCode: string };
type Item = {
  queueItemId: string;
  name: string;
  title?: string;
  artist?: string;
  thumbnail?: string;
  addedBy: 'participant' | 'current_api_key' | 'another_api_key';
} & (
  | { kind: 'audio'; byteLength: number }
  | { kind: 'youtube'; youtubeSubItemCount?: number; youtubeEntrySubIndex?: number }
);
type Queue = Resource & {
  playlistRevision: number;
  currentQueueItemId: string | null;
  items: Item[];
};
type ActiveQueue = Queue & { view: 'queue' };
type PlaylistQueue = Queue & { view: 'playlist-queue'; playlist: number; active: boolean };
type Mode = Resource &
  QueueMode & {
    view: 'queue-mode';
    revision: number;
    playlistRevision: number;
    updatedAtMs: number;
  };
type Receipt = Resource & {
  commandId: string;
  status: 'pending' | 'dispatched' | 'applied' | 'rejected' | 'expired';
  createdAtMs: number;
  expiresAtMs: number;
  completedAtMs?: number;
  resultCode?: string;
};

type Data = {
  getCapabilities: Capabilities;
  'room.get': Resource & {
    view: 'room';
    status: 'unactivated' | 'active' | 'suspended';
    runtime: 'awake' | 'sleeping';
    revision: number;
    participantCount: number;
    controlAvailable: boolean;
    quota: Quota;
  };
  'playback.get': Resource & {
    view: 'playback';
    revision: number;
    playlistRevision: number;
    state: 'idle' | 'playing' | 'paused';
    queueItemId: string | null;
    positionSeconds: number;
    observedAtMs: number;
    /** Present while participants hear shared system audio instead of the item. */
    systemAudioShared?: true;
    item: Item | null;
    youtubeVideoId?: string;
    youtubeSubIndex?: number;
  };
  'audio.getEffects': {
    view: 'effects';
    roomCode: string;
    revision: number;
    updatedAtMs: number;
    effects: RoomEffectsState;
  };
  'queue.getMode': Mode;
  'queue.setMode': Mode;
  'queue.get': ActiveQueue;
  'queue.remove': ActiveQueue | PlaylistQueue;
  'playlists.get': Resource & {
    view: 'playlists';
    playlistRevision: number;
    activePlaylist: number;
    playlists: {
      playlist: number;
      active: boolean;
      itemCount: number;
      byteLength: number | null;
    }[];
  };
  'playlists.getQueue': PlaylistQueue;
  'media.beginUpload': Resource & {
    assetId: string;
    queueItemId: string;
    byteLength: number;
    uploadExpiresAtMs: number;
    completionExpiresAtMs: number;
    upload: { method: 'PUT'; url: string; headers: Record<string, string> };
    quota: Quota;
  };
  'media.completeUpload': Resource & {
    asset: {
      kind: 'pro-r2';
      assetId: string;
      byteLength: number;
      mime: string;
      sha256?: string;
    };
    queueItem: Item;
    playlistRevision: number;
    quota: Quota;
  };
} & Record<
  | 'commands.get'
  | 'playback.play'
  | 'playback.pause'
  | 'playback.seek'
  | 'playback.playItem'
  | 'playback.next'
  | 'playlists.select'
  | 'audio.setEffects',
  Receipt
> &
  Record<
    'queue.add' | 'queue.addBatch' | 'queue.reorder' | 'queue.clear' | 'queue.clearOwned',
    ActiveQueue
  >;

export type ProData = Pick<Data, ProCommand>;
