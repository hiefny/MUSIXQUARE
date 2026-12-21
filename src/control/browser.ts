import type { RoomEffectsState } from '../core/room-effects.ts';
import type { PlaybackActivityValue, PlaybackModeValue } from '../core/constants.ts';
import {
  commonControls,
  typedInvoke,
  type Invoke,
  type Capabilities,
  type QueueMode,
} from './client.ts';

type RoomSnapshot = {
  status:
    | 'connected'
    | 'disconnected'
    | 'joining'
    | 'password-required'
    | 'interaction-required'
    | 'join-failed'
    | 'demo'
    | 'setup';
  kind: string | null;
  roomCode: string | null;
  role: string;
  participantCount: number;
};
type PlaybackSnapshot = {
  mode: PlaybackModeValue;
  state: PlaybackActivityValue;
  queueItemId: string | null;
  title: string | null;
  positionSeconds: number;
  audioReady: boolean;
  controlReady: boolean;
};
type DeviceSettings = {
  theme: string;
  volumePercent: number;
  channel: string;
  syncEnabled: boolean;
};
type BrowserQueue = {
  playlistRevision: number;
  currentQueueItemId: string | null;
  items: {
    queueItemId: string;
    type: 'file' | 'youtube';
    name: string;
    title?: string;
    artist?: string;
    videoId: string | null;
    playlistId: string | null;
  }[];
};
type Effects = { effects: RoomEffectsState };
type Acknowledgement = { status: 'accepted' | 'unchanged' };
export type BrowserData = {
  getCapabilities: Capabilities;
  getState: {
    room: RoomSnapshot;
    settings: DeviceSettings;
    playback?: PlaybackSnapshot;
    queue?: BrowserQueue;
    queueMode?: QueueMode;
    effects?: RoomEffectsState;
  };
  'room.get': RoomSnapshot;
  'room.create': RoomSnapshot;
  'room.join': RoomSnapshot | Acknowledgement;
  'playback.get': PlaybackSnapshot;
  'queue.get': BrowserQueue;
  'queue.getMode': QueueMode;
  'audio.getEffects': Effects;
  'audio.setEffects': Effects;
  'audio.eq': Effects;
  'audio.channel': DeviceSettings;
  'audio.volume': DeviceSettings;
  'settings.theme': DeviceSettings;
  'settings.get': DeviceSettings;
} & Record<
  | 'playback.play'
  | 'playback.pause'
  | 'playback.next'
  | 'playback.previous'
  | 'playback.seek'
  | 'playback.playItem'
  | 'queue.add'
  | 'queue.addFiles'
  | 'queue.remove'
  | 'queue.setMode',
  Acknowledgement
>;

export function browserControls(send: Invoke) {
  const invoke = typedInvoke<BrowserData>(send);
  const shared = commonControls<BrowserData>(invoke);
  return Object.freeze({
    ...shared,
    getState: () => invoke('getState'),
    room: Object.freeze({
      ...shared.room,
      create: () => invoke('room.create'),
      join: (code: string) => invoke('room.join', { code }),
    }),
    playback: Object.freeze({ ...shared.playback, previous: () => invoke('playback.previous') }),
    queue: Object.freeze({
      ...shared.queue,
      addFiles: (files: readonly File[]) => invoke('queue.addFiles', { files }),
    }),
    audio: Object.freeze({
      ...shared.audio,
      volume: (percent: number) => invoke('audio.volume', { percent }),
      channel: (channel: 'left' | 'right' | 'original' | 'woofer') =>
        invoke('audio.channel', { channel }),
      eq: (preset: 'bright' | 'warm' | 'off') => invoke('audio.eq', { preset }),
    }),
    settings: Object.freeze({
      get: () => invoke('settings.get'),
      theme: (mode: 'dark' | 'light' | 'system') => invoke('settings.theme', { mode }),
    }),
  });
}

declare global {
  interface Window {
    readonly mx?: ReturnType<typeof browserControls>;
  }
}
