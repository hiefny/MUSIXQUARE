import { MSG, type MsgType } from '../core/constants.ts';
import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { navigateHome } from '../core/navigation.ts';
import { t } from '../i18n/index.ts';
import { isAudioReady } from '../audio/engine.ts';
import {
  captureRoomEffectsState,
  commitRoomEffectsPatch,
  isSettingsSyncEnabled,
  isSynchronizedVolumeLocked,
} from '../audio/effects.ts';
import { EQ_PRESETS } from '../audio/constants.ts';
import { isSystemAudioCaptureActive } from '../audio/system-audio-policy.ts';
import { partitionAudioFileCandidates, resolveContainerLabels } from '../media/audio-file.ts';
import { refuseHostCommand } from '../network/host-presence.ts';
import {
  getRoomContext,
  hasRoomCapability,
  isActiveStandardRoomCoordinator,
  isStandardRoomOpenHere,
  isStandardRoomRole,
  roomCapabilityStatus,
} from '../rooms/authority.ts';
import { getPlaybackModeActivitySnapshot, isPlaybackModeSystemAudio } from '../player/ownership.ts';
import { peekTrackPosition, seekTo } from '../player/transport.ts';
import { toggleRepeat, toggleShuffle } from '../player/playlist.ts';
import { canAppendPlaylistItems, getQueueItemById } from '../player/queue-model.ts';
import { playQueueItem, seekSubItem } from '../player/queue-selection.ts';
import { MAX_PLAYLIST_SUB_ITEMS } from '../youtube/constants.ts';
import { getPlaylistSubItems } from '../youtube/queue-manifest.ts';
import {
  CONTROL_API_VERSION,
  failure,
  singleVideoId,
  type ControlResult,
} from '../control/protocol.ts';
import type { BrowserData, SetupFailureReason } from '../control/browser.ts';
import type { BrowserCommand, Parameters } from '../control/client.ts';
import type { PlaylistItem } from '../types/index.ts';
import {
  commitControlVolume,
  getConnectedDeviceCount,
  getInviteCode,
  isPlaybackControlReady,
  requestControlledPlayback,
} from './player-controls.ts';
import { getSeekUnavailableReason } from './seekbar.ts';
import { setChannel, setTheme } from './settings.ts';
import { countCancelableUploads } from './leave-session-confirmation.ts';
import {
  canRetryHostCreation,
  hostCreationFailure,
  leaveFailedHostCreation,
  startHostFlow,
} from './setup-host.ts';
import {
  guestAdmissionStatus,
  isGuestReloadRequired,
  joinControlledRoom,
  leaveGuestSetup,
} from './setup-guest.ts';
import { guestJoinFailureReason } from './setup-failure-reason.ts';
import { isProRoomCode } from '../pro-room/room-code.ts';
import { getPendingAutoJoinCode } from './setup-shared.ts';

const channels = { left: -1, original: 0, right: 1, woofer: 2 } as const;
const roomServer = {
  healthy: 'connected',
  recovered: 'connected',
  reconnecting: 'reconnecting',
  exhausted: 'unavailable',
  expired: 'expired',
} as const;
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

const createFailures: Partial<Record<SetupFailureReason, string>> = {
  'network-unavailable': 'This device has no working network connection. Check it and try again.',
  'server-unavailable': 'The room server did not answer. Try again shortly.',
  'rate-limited': 'There were too many attempts. Wait before the next one.',
  'reload-required': 'The app has to load again first. Use room.leave to do that.',
  'update-required': 'This version of the app is too old and has to be updated first.',
};
/** The creation stopped, with the reason that the setup screen shows. */
function notCreated() {
  const reason = hostCreationFailure();
  return failure(
    'NOT_READY',
    'The room was not created. ' +
      ((reason && createFailures[reason]) ?? 'Check room.get and getCapabilities, then try again.'),
  );
}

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
  const joinScreen = setup && isStandardRoomRole('guest');
  const createFailed = setup && hostCreationFailure() !== null;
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
    // The screen of an invite link belongs to its room: only leaving it opens the first screen.
    'room.create':
      (welcome ||
        (createFailed && canRetryHostCreation()) ||
        (joinScreen && !getPendingAutoJoinCode())) &&
      supportsStandardRooms(),
    'room.join': (welcome || joinScreen || createFailed) && !isGuestReloadRequired(),
    'room.leave': connected || admission !== null || createFailed,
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

/** The role in a PRO room. The room context calls every device of one a member. */
function proRole() {
  const owner = roomCapabilityStatus('room.configure');
  if (owner === 'granted') return 'owner';
  // The account is being checked, so no answer would be sure.
  if (owner === 'pending') return null;
  // Every administrator can change the effects, whatever else the owner permits.
  return hasRoomCapability('effects.control') ? 'administrator' : 'member';
}

function room(): BrowserData['room.get'] {
  const session = inSession();
  const context = getRoomContext();
  const code = getInviteCode();
  const admission = guestAdmissionStatus();
  return {
    status: session
      ? isStandardRoomRole('guest') && !getState('network.hostConn')?.open
        ? 'disconnected'
        : 'connected'
      : getState('demo.active')
        ? 'demo'
        : (admission ?? 'setup'),
    kind: session ? context.kind : null,
    roomCode: session && /^\d{6}$/.test(code) ? code : null,
    role: session
      ? context.kind === 'pro'
        ? proRole()
        : isStandardRoomRole('host')
          ? 'host'
          : 'guest'
      : 'idle',
    participantCount: session ? getConnectedDeviceCount() : 0,
    roomServer: session ? roomServer[getState('network.signalingHealth').status] : null,
    failureReason:
      admission !== 'join-failed'
        ? hostCreationFailure()
        : isGuestReloadRequired()
          ? 'reload-required'
          : guestJoinFailureReason(),
  };
}

/** Named like the PRO snapshot, where a single video also has the index 0. */
function currentVideo(item: PlaylistItem) {
  const youtubeSubIndex = item.playlistId ? (getState('youtube.currentSubIndex') ?? -1) : 0;
  if (youtubeSubIndex < 0) return {};
  const youtubeVideoId = item.playlistId
    ? getPlaylistSubItems(item)?.ids[youtubeSubIndex]
    : item.videoId;
  return { ...(youtubeVideoId ? { youtubeVideoId } : {}), youtubeSubIndex };
}

function playback(): BrowserData['playback.get'] {
  const { mode, activity } = getPlaybackModeActivitySnapshot();
  const itemId = getState('playlist.currentQueueItemId');
  const item = getState('playlist.items').find((entry) => entry.queueItemId === itemId);
  // A share is heard instead of the selected row, and its audio has no title.
  const shared = mode === 'system-audio';
  // While the track changes, the player can hold another one than the row.
  const track = getState('player.currentTrackMeta');
  const video =
    !shared && item?.type === 'youtube' && track?.queueItemId === item.queueItemId ? item : null;
  return {
    mode,
    state: activity,
    queueItemId: itemId ?? null,
    title: shared ? null : (video && track?.title) || item?.title || item?.name || null,
    ...(video ? currentVideo(video) : {}),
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
function isQueueFull(): boolean {
  return isActiveStandardRoomCoordinator() && !canAppendPlaylistItems();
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

/** The return home of the app itself. It loads the page again, which also ends a join that waits. */
function leaveRoom(params: Parameters): ControlResult {
  if (Object.keys(params).length && !(fields(params, 'confirm') && params.confirm === true))
    return invalid();
  const needsConfirm = (consequence: string) =>
    failure('CONFIRMATION_REQUIRED', consequence + ' Pass confirm: true to leave anyway.');
  if (!params.confirm) {
    if (isStandardRoomOpenHere()) return needsConfirm('Leaving ends this room for everyone.');
    if (countCancelableUploads() > 0)
      return needsConfirm('Leaving cancels uploads that are not finished.');
  }
  // Like the buttons: leaving a room drops its address, and Back on the setup screen keeps it.
  navigateHome(t('dialog.leaving_session'), { history: inSession() ? 'replace' : 'push' });
  return accepted('room.leave');
}

async function dispatch(command: BrowserCommand, params: Parameters): Promise<ControlResult> {
  const result = read(command);
  if (result !== undefined) return fields(params) ? success(command, result) : invalid();
  switch (command) {
    case 'room.create': {
      if (!fields(params)) return invalid();
      if (isStandardRoomRole('guest')) leaveGuestSetup();
      const code = await startHostFlow({ startWhenReady: true });
      return code && inSession() && code === getInviteCode()
        ? success(command, room())
        : notCreated();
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
      leaveFailedHostCreation();
      if (!joinControlledRoom(code))
        return failure(
          'JOIN_FAILED',
          'The join did not complete. Check room.get and the setup screen.',
        );
      return inSession() ? success(command, room()) : accepted(command);
    }
    case 'room.leave':
      return leaveRoom(params);
    case 'queue.add': {
      if (!fields(params, 'url') && !fields(params, 'videoId')) return invalid();
      const id = singleVideoId(params.url ?? params.videoId);
      if (has(params, 'videoId') && id !== params.videoId) return invalid();
      if (!id) return invalid();
      if (isHeldForHost(MSG.REQUEST_PLAYLIST_ADD_YOUTUBE)) return busy();
      const full = isQueueFull();
      // Only the ID: the list of an address is left out on purpose.
      bus.emit('youtube:queue-video', id);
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
      // The playlist corrects the same labels, so both count the same files.
      const resolved = resolveContainerLabels(files);
      const labelled = resolved instanceof Promise ? await resolved : resolved;
      const playable = partitionAudioFileCandidates(labelled).accepted.length;
      const full = isQueueFull();
      bus.emit('app:files-selected', labelled);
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
  // An option without a value is left out, as in the JSON that a PRO room gets.
  const given = Object.entries(params).filter(([, value]) => value !== undefined);
  return dispatch(command, Object.fromEntries(given));
}
