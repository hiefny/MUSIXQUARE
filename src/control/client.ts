import type { RoomEffectsState } from '../core/room-effects.ts';
import type { ProCommand } from '../../cloudflare/developer-api-catalog.ts';
import { CONTROL_API_VERSION, type ControlResult } from './protocol.ts';

export type Parameters = Record<string, unknown>;
export type Invoke = (command: string, params?: Parameters) => Promise<ControlResult>;

export type Capabilities = { apiVersion: typeof CONTROL_API_VERSION; commands: string[] };
export type QueueMode = { repeatMode: 'off' | 'one' | 'all'; shuffleEnabled: boolean };

type EffectsPatch = Partial<Omit<RoomEffectsState, 'reverb'>> & {
  reverb?: Partial<RoomEffectsState['reverb']>;
};
type SingleVideo = { url: string } | { videoId: string };
export type VideoInput =
  | SingleVideo
  | { url: string; name: string }
  | {
      videoId: string;
      name: string;
      playlistId?: string;
      videoIds?: string[];
      title?: string;
      artist?: string;
      thumbnail?: string;
    };
type ForServer<Data, Server, Device> = 'queue.addBatch' extends keyof Data ? Server : Device;

type TypedInvoke<Data, Options = never> = <Name extends string>(
  command: Name,
  params?: Parameters,
  options?: Options,
) => Promise<
  ControlResult<Name extends keyof Data ? Data[Name] : unknown> &
    ForServer<Data, { idempotencyKey?: string }, unknown>
>;

// Only the validated browser dispatcher and PRO decoder provide this boundary.
export function typedInvoke<Data, Options = never>(send: Invoke): TypedInvoke<Data, Options> {
  return send as TypedInvoke<Data, Options>;
}

// Named methods pass through the same validation and permissions as invoke().
export function commonControls<Data>(invoke: TypedInvoke<Data>) {
  return {
    version: CONTROL_API_VERSION,
    invoke,
    getCapabilities: () => invoke('getCapabilities'),
    room: { get: () => invoke('room.get') },
    playback: {
      get: () => invoke('playback.get'),
      play: () => invoke('playback.play'),
      pause: () => invoke('playback.pause'),
      next: () => invoke('playback.next'),
      seek: (positionSeconds: number) => invoke('playback.seek', { positionSeconds }),
      playItem: (
        queueItemId: string,
        options: { youtubeSubIndex?: number; playlist?: ForServer<Data, number, never> } = {},
      ) => invoke('playback.playItem', { ...options, queueItemId }),
    },
    queue: {
      get: () => invoke('queue.get'),
      add: (source: string | ForServer<Data, VideoInput, SingleVideo>) =>
        invoke('queue.add', typeof source === 'string' ? { url: source } : source),
      getMode: () => invoke('queue.getMode'),
      setMode: (
        mode: QueueMode & ForServer<Data, { baseRevision: number }, { baseRevision?: never }>,
      ) => invoke('queue.setMode', mode),
      remove: (queueItemId: string, playlist?: ForServer<Data, number, never>) =>
        invoke(
          'queue.remove',
          playlist === undefined ? { queueItemId } : { queueItemId, playlist },
        ),
    },
    audio: {
      getEffects: () => invoke('audio.getEffects'),
      setEffects: (effects: EffectsPatch) => invoke('audio.setEffects', { effects }),
    },
  } as const;
}

export type BrowserCommand =
  | Extract<
      ProCommand,
      | 'getCapabilities'
      | 'room.get'
      | 'playback.get'
      | 'playback.play'
      | 'playback.pause'
      | 'playback.next'
      | 'playback.seek'
      | 'playback.playItem'
      | 'queue.get'
      | 'queue.add'
      | 'queue.getMode'
      | 'queue.setMode'
      | 'queue.remove'
      | 'audio.getEffects'
      | 'audio.setEffects'
    >
  | 'getState'
  | 'room.create'
  | 'room.join'
  | 'room.leave'
  | 'playback.previous'
  | 'audio.volume'
  | 'audio.channel'
  | 'audio.eq'
  | 'settings.theme'
  | 'settings.get'
  | 'queue.addFiles';
