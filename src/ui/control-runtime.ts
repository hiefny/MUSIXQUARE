import { MSG, type MsgType } from '../core/constants.ts';
import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { isAudioReady } from '../audio/engine.ts';
import {
  captureRoomEffectsState,
  commitRoomEffectsPatch,
  isSettingsSyncEnabled,
  isSynchronizedVolumeLocked,
} from '../audio/effects.ts';
import { isSystemAudioCaptureActive } from '../audio/system-audio-policy.ts';
import { partitionAudioFileCandidates } from '../media/audio-file.ts';
import { refuseHostCommand } from '../network/host-presence.ts';
import {
  getRoomContext,
  hasRoomCapability,
  isActiveStandardRoomCoordinator,
  isStandardRoomRole,
} from '../rooms/authority.ts';
import { getPlaybackModeActivitySnapshot, isPlaybackModeSystemAudio } from '../player/ownership.ts';
import { peekTrackPosition, seekTo } from '../player/transport.ts';
import { toggleRepeat, toggleShuffle } from '../player/playlist.ts';
import { canAppendPlaylistItems, getQueueItemById } from '../player/queue-model.ts';
import { playQueueItem, seekSubItem } from '../player/queue-selection.ts';
import { MAX_PLAYLIST_SUB_ITEMS } from '../youtube/constants.ts';
import { isYouTubeLiveUrl } from '../youtube/playlist-source.ts';
import { getPlaylistSubItems } from '../youtube/queue-manifest.ts';
import {
  CONTROL_API_VERSION,
  failure,
  singleVideoId,
  type ControlResult,
} from '../control/protocol.ts';
import type { BrowserData } from '../control/browser.ts';
import type { BrowserCommand, Parameters } from '../control/client.ts';
import {
  commitControlVolume,
  getConnectedDeviceCount,
  getInviteCode,
  isPlaybackControlReady,
  requestControlledPlayback,
} from './player-controls.ts';
import { getSeekUnavailableReason } from './seekbar.ts';
import { EQ_PRESETS, setChannel, setTheme } from './settings.ts';
import { canRetryHostCreation, startHostFlow } from './setup-host.ts';
import { guestAdmissionStatus, joinControlledRoom } from './setup-guest.ts';
import { isProRoomCode } from '../pro-room/room-code.ts';
import { getPendingAutoJoinCode } from './setup-shared.ts';

const channels = { left: -1, original: 0, right: 1, woofer: 2 } as const;
const repeatModes = ['off', 'all', 'one'] as const;
const has = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);
function isObject(value: unknown): value is Parameters {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function fields(params: Parameters, ...keys: string[]): boolean {
  return Object.keys(params).length === keys.length && keys.every((key) => has(params, key));
}
const invalid = () => failure('INVALID_REQUEST', 'Check the command arguments.');
const busy = () =>
  failure('NOT_READY', 'Check the room, media and playback state before trying again.');

// Only Standard setup requires peer connections. Keep PRO admission and
// local settings available in embedded browsers without WebRTC.
const supportsStandardRooms = () => typeof RTCPeerConnection === 'function';
const noWebRtc = () =>
  failure('WEBRTC_UNAVAILABLE', 'Standard rooms require WebRTC in this browser.');

function inSession(): boolean {
  return getState('setup.sessionStarted') && !getState('demo.active');
}

/** Project effective user permissions. Every owner checks its own live readiness again on dispatch. */
function permissions(): Record<BrowserCommand, boolean> {
  const connected = inSession();
  const admission = guestAdmissionStatus();
  const setup =
    !connected &&
    !getState('demo.active') &&
    (admission === null || admission === 'join-failed') &&
    !!document.getElementById('setup-overlay')?.classList.contains('active');
  const welcome =
    setup && !!document.getElementById('btn-setup-host') && !isStandardRoomRole('host');
  const playback =
    connected && hasRoomCapability('playback.control') && !isPlaybackModeSystemAudio();
  const queue = connected && hasRoomCapability('queue.mutate');
  const effects = connected && (!isSettingsSyncEnabled() || hasRoomCapability('effects.control'));
  return {
    getCapabilities: true,
    getState: true,
    'settings.get': true,
    'settings.theme': true,
    'room.get': true,
    'room.create': (welcome || (setup && canRetryHostCreation())) && supportsStandardRooms(),
    'room.join': welcome || (setup && isStandardRoomRole('guest')),
    'playback.get': connected,
    'queue.get': connected,
    'queue.getMode': connected,
    'playback.play': playback,
    'playback.pause': playback,
    'playback.next': playback,
    'playback.previous': playback,
    'playback.seek': playback,
    'playback.playItem': playback,
    'queue.add': connected && hasRoomCapability('media.add'),
    'queue.addFiles': connected && hasRoomCapability('asset.upload'),
    'queue.remove': queue && !isPlaybackModeSystemAudio(),
    'queue.setMode': queue,
    'audio.volume': connected && !isSynchronizedVolumeLocked(),
    'audio.channel': connected && !isSystemAudioCaptureActive(),
    'audio.eq': effects,
    'audio.setEffects': effects,
    'audio.getEffects': connected,
  };
}

function room(): BrowserData['room.get'] {
  const session = inSession();
  const context = getRoomContext();
  const code = getInviteCode();
  return {
    status: session
      ? isStandardRoomRole('guest') && !getState('network.hostConn')?.open
        ? 'disconnected'
        : 'connected'
      : getState('demo.active')
        ? 'demo'
        : (guestAdmissionStatus() ?? 'setup'),
    kind: session ? context.kind : null,
    roomCode: session && /^\d{6}$/.test(code) ? code : null,
    role: session
      ? context.kind === 'pro'
        ? context.role
        : isStandardRoomRole('host')
          ? 'host'
          : 'guest'
      : 'idle',
    participantCount: session ? getConnectedDeviceCount() : 0,
  };
}

function playback(): BrowserData['playback.get'] {
  const { mode, activity } = getPlaybackModeActivitySnapshot();
  const itemId = getState('playlist.currentQueueItemId');
  const item = getState('playlist.items').find((entry) => entry.queueItemId === itemId);
  return {
    mode,
    state: activity,
    queueItemId: itemId ?? null,
    title: item?.title || item?.name || null,
    positionSeconds: activity === 'idle' ? 0 : peekTrackPosition(),
    audioReady: isAudioReady(),
    controlReady: isPlaybackControlReady(),
  };
}

function queueMode(): BrowserData['queue.getMode'] {
  return {
    repeatMode: repeatModes[getState('playlist.repeatMode')] ?? 'off',
    shuffleEnabled: !!getState('playlist.isShuffle'),
  };
}
function queue(): BrowserData['queue.get'] {
  // A new value for every leaf. Never publish File objects, member records, URLs or the store.
  return {
    playlistRevision: getState('playlist.revision'),
    currentQueueItemId: getState('playlist.currentQueueItemId') ?? null,
    items: getState('playlist.items').map(
      ({ queueItemId, type, name, title, artist, videoId, playlistId }) => ({
        queueItemId,
        type,
        name,
        title,
        artist,
        videoId,
        playlistId,
      }),
    ),
  };
}
function settings(): BrowserData['settings.get'] {
  const channel = getState('audio.channelMode');
  return {
    theme: document.documentElement.dataset.theme ?? 'system',
    volumePercent: Math.round(getState('audio.masterVolume') * 100),
    channel: Object.entries(channels).find(([, value]) => value === channel)?.[0] ?? 'original',
    syncEnabled: isSettingsSyncEnabled(),
  };
}

function read(command: BrowserCommand) {
  switch (command) {
    case 'getCapabilities':
      return {
        apiVersion: CONTROL_API_VERSION,
        commands: Object.entries(permissions())
          .filter(([, enabled]) => enabled)
          .map(([key]) => key),
      };
    case 'getState':
      return {
        room: room(),
        settings: settings(),
        ...(inSession()
          ? {
              playback: playback(),
              queue: queue(),
              queueMode: queueMode(),
              effects: captureRoomEffectsState(),
            }
          : {}),
      };
    case 'room.get':
      return room();
    case 'playback.get':
      return playback();
    case 'queue.get':
      return queue();
    case 'queue.getMode':
      return queueMode();
    case 'audio.getEffects':
      return { effects: captureRoomEffectsState() };
    case 'settings.get':
      return settings();
    default:
      return undefined;
  }
}

function success(command: BrowserCommand, data: unknown): ControlResult {
  return { ok: true, command, data };
}

// Acceptance is distinct from the eventual synchronized state. Existing network,
// playback and upload owners remain responsible for completion and recovery.
function accepted(command: BrowserCommand): ControlResult {
  return success(command, { status: 'accepted' });
}

/** A request for a Standard host that answers nothing stays here, and a toast says why. */
function isHeldForHost(type: MsgType): boolean {
  return refuseHostCommand(getState('network.hostConn'), { type });
}

/** Only a Standard host knows at once that nothing more fits. Every other room answers later. */
function isQueueFull(count: number): boolean {
  return isActiveStandardRoomCoordinator() && !canAppendPlaylistItems(count);
}

function transport(command: BrowserCommand, params: Parameters): ControlResult {
  const { positionSeconds, queueItemId, youtubeSubIndex } = params;
  if (command === 'playback.playItem' || command === 'queue.remove') {
    const sub = command === 'playback.playItem' && has(params, 'youtubeSubIndex');
    if (
      !fields(params, 'queueItemId', ...(sub ? ['youtubeSubIndex'] : [])) ||
      typeof queueItemId !== 'string'
    )
      return invalid();
    const item = getQueueItemById(queueItemId);
    if (!item) return failure('NOT_FOUND', 'No item with that queue ID.');
    if (command === 'queue.remove') {
      let refused = false;
      const unsubscribe = bus.on('playlist:removal-refused', () => {
        refused = true;
      });
      bus.emit('playlist:remove-tracks', [queueItemId]);
      unsubscribe();
      if (refused) return busy();
    } else if (sub) {
      if (
        typeof youtubeSubIndex !== 'number' ||
        !Number.isSafeInteger(youtubeSubIndex) ||
        youtubeSubIndex < 0 ||
        !item.playlistId ||
        youtubeSubIndex >= MAX_PLAYLIST_SUB_ITEMS
      )
        return invalid();
      const list = getPlaylistSubItems(item);
      if (list && youtubeSubIndex >= list.ids.length) return invalid();
      if (!seekSubItem(queueItemId, youtubeSubIndex)) return busy();
    } else if (!playQueueItem(queueItemId)) {
      return busy();
    }
    return accepted(command);
  }
  if (command === 'playback.seek') {
    if (
      !fields(params, 'positionSeconds') ||
      typeof positionSeconds !== 'number' ||
      !Number.isFinite(positionSeconds) ||
      positionSeconds < 0 ||
      positionSeconds > 315_360_000
    )
      return invalid();
    if (getSeekUnavailableReason() || isHeldForHost(MSG.REQUEST_SEEK)) return busy();
    seekTo(positionSeconds);
    return accepted(command);
  }
  if (!fields(params)) return invalid();
  if (!getState('playlist.items').length) return failure('NO_MEDIA', 'Add a track first.');
  if (command === 'playback.play' || command === 'playback.pause') {
    const result = requestControlledPlayback(command === 'playback.play');
    if (result === 'unavailable') return busy();
    return result === 'unchanged' ? success(command, { status: 'unchanged' }) : accepted(command);
  }
  if (command === 'playback.next') {
    if (isHeldForHost(MSG.REQUEST_NEXT_TRACK)) return busy();
    bus.emit('playlist:next-track');
  } else if (command === 'playback.previous') {
    if (isHeldForHost(MSG.REQUEST_PREV_TRACK)) return busy();
    bus.emit('playlist:prev-track');
  } else return invalid();
  return accepted(command);
}

function changeSettings(command: BrowserCommand, params: Parameters): ControlResult {
  const { mode, percent, channel, preset, effects } = params;
  switch (command) {
    case 'settings.theme':
      if (!fields(params, 'mode') || (mode !== 'light' && mode !== 'dark' && mode !== 'system'))
        return invalid();
      setTheme(mode);
      break;
    case 'audio.volume':
      if (
        !fields(params, 'percent') ||
        typeof percent !== 'number' ||
        !Number.isFinite(percent) ||
        percent < 0 ||
        percent > 100
      )
        return invalid();
      commitControlVolume(percent);
      break;
    case 'audio.channel':
      if (!fields(params, 'channel') || typeof channel !== 'string' || !has(channels, channel))
        return invalid();
      setChannel(channels[channel as keyof typeof channels]);
      break;
    case 'audio.eq': {
      if (
        !fields(params, 'preset') ||
        (preset !== 'bright' && preset !== 'warm' && preset !== 'off')
      )
        return invalid();
      const bandsDb = preset === 'off' ? [0, 0, 0, 0, 0] : [...EQ_PRESETS[preset]];
      if (!commitRoomEffectsPatch({ equalizer: { bandsDb } })) return busy();
      return success(command, { effects: captureRoomEffectsState() });
    }
    case 'audio.setEffects':
      if (!fields(params, 'effects') || !isObject(effects) || !commitRoomEffectsPatch(effects))
        return invalid();
      return success(command, { effects: captureRoomEffectsState() });
    default:
      return invalid();
  }
  return success(command, settings());
}

async function dispatch(command: BrowserCommand, params: Parameters): Promise<ControlResult> {
  const result = read(command);
  if (result !== undefined) return fields(params) ? success(command, result) : invalid();
  switch (command) {
    case 'room.create': {
      if (!fields(params)) return invalid();
      const code = await startHostFlow({ startWhenReady: true });
      return code && inSession() && code === getInviteCode() ? success(command, room()) : busy();
    }
    case 'room.join': {
      const code = params.code;
      if (!fields(params, 'code') || typeof code !== 'string' || !/^\d{6}$/.test(code))
        return invalid();
      const pending = getPendingAutoJoinCode();
      if (pending && pending !== code) return invalid();
      if (!isProRoomCode(code) && !supportsStandardRooms()) return noWebRtc();
      if (guestAdmissionStatus(code) === 'interaction-required')
        return failure('FORBIDDEN', 'Complete the PRO claim in the app or join from a fresh tab.');
      if (!joinControlledRoom(code))
        return failure(
          'JOIN_FAILED',
          'The join did not complete. Check room.get and the setup screen.',
        );
      return inSession() ? success(command, room()) : accepted(command);
    }
    case 'queue.add': {
      if (!fields(params, 'url') && !fields(params, 'videoId')) return invalid();
      const id = singleVideoId(params.url ?? params.videoId);
      if (has(params, 'videoId') && id !== params.videoId) return invalid();
      if (!id) return invalid();
      if (isHeldForHost(MSG.REQUEST_PLAYLIST_ADD_YOUTUBE)) return busy();
      const full = isQueueFull(1);
      // Only the ID and whether it is a live: the list of an address is left out on purpose.
      bus.emit('youtube:queue-video', id, isYouTubeLiveUrl(String(params.url ?? '')));
      return full ? busy() : accepted(command);
    }
    case 'queue.addFiles': {
      const files = params.files;
      if (
        !fields(params, 'files') ||
        !Array.isArray(files) ||
        !files.length ||
        !Array.from(files).every((file) => file instanceof File)
      )
        return invalid();
      if (isHeldForHost(MSG.OPERATOR_FILE_UPLOAD_BATCH_START)) return busy();
      const playable = partitionAudioFileCandidates(files).accepted.length;
      const full = isQueueFull(playable);
      bus.emit('app:files-selected', [...files]);
      if (!playable) return invalid();
      return full ? busy() : accepted(command);
    }
    case 'queue.setMode': {
      const { repeatMode, shuffleEnabled } = params;
      if (
        !fields(params, 'repeatMode', 'shuffleEnabled') ||
        typeof shuffleEnabled !== 'boolean' ||
        (repeatMode !== 'all' && repeatMode !== 'one' && repeatMode !== 'off')
      )
        return invalid();
      const current = queueMode();
      if (
        (current.repeatMode !== repeatMode || current.shuffleEnabled !== shuffleEnabled) &&
        isHeldForHost(MSG.REQUEST_SETTING)
      )
        return busy();
      if (current.repeatMode !== repeatMode)
        toggleRepeat(repeatMode === 'all' ? 1 : repeatMode === 'one' ? 2 : 0);
      if (current.shuffleEnabled !== shuffleEnabled) toggleShuffle(shuffleEnabled);
      return accepted(command);
    }
    default:
      if (command.startsWith('playback.') || command === 'queue.remove')
        return transport(command, params);
      return changeSettings(command, params);
  }
}

export async function runBrowserCommand(name: string, params: Parameters): Promise<ControlResult> {
  const available = permissions();
  if (typeof name !== 'string' || !has(available, name))
    return failure('UNKNOWN_COMMAND', 'Use getCapabilities to list commands.');
  const command = name as BrowserCommand;
  if (command === 'room.create' && !supportsStandardRooms()) return noWebRtc();
  if (!available[command])
    return failure('FORBIDDEN', 'The current session cannot perform this action.');
  if (!isObject(params)) return invalid();
  return dispatch(command, params);
}
