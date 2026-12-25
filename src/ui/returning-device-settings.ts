/**
 * How this device was set in its room, brought back when the same tab returns
 * to the same room: an update, Reconnect, a PIN change or a reload of a PRO
 * room starts a new document, which would join with a centre role, no manual
 * sync and, while settings sync is off, full volume and no effects.
 *
 * Kept at pagehide, because every one of those returns leaves through it. The
 * next document's setup drops it unless its address opens that same room's
 * Start screen, so a person who left or was removed, whose next page is the
 * home screen, starts fresh in the next room. A join that succeeds removes it
 * (setup.ts); until then a reload of the Start screen still finds it.
 */

import { captureRoomSettingsSyncState, commitRoomEffectsPatch } from '../audio/effects.ts';
import { MANUAL_SYNC_OFFSET_LIMIT_SEC } from '../core/constants.ts';
import { bus } from '../core/events.ts';
import { DEVICE_SETTINGS_RETURN_KEY } from '../core/navigation-contract.ts';
import { isRoomStartCode } from '../core/navigation.ts';
import { getState, setState } from '../core/state.ts';
import { isStandardRoomRole } from '../rooms/authority.ts';
import type { RoomSettingsSyncState } from '../types/index.ts';

interface DeviceSettings {
  code: string;
  role: number;
  localOffset: number;
  youtubeLocalOffset: number;
  cutoffHz: number;
  /** Only while settings sync is off: otherwise the room's own values apply. */
  sound?: RoomSettingsSyncState;
}

let returning: Partial<DeviceSettings> | null = null;

function keepForNextPage(): void {
  // A Standard host opens a new room from the start screen, never this one.
  if (!getState('setup.sessionStarted') || isStandardRoomRole('host')) return;
  // A PRO session the server ended has already cleared the code; its reload
  // returns to the room the address still names.
  const code = getState('network.lastJoinCode') || window.location.pathname.slice(1, 7);
  if (!isRoomStartCode(code)) return;
  const kept: DeviceSettings = {
    code,
    role: getState('audio.channelMode'),
    localOffset: getState('sync.localOffset'),
    youtubeLocalOffset: getState('sync.youtubeLocalOffset'),
    cutoffHz: getState('audio.subFreq'),
    ...(getState('audio.settingsSyncEnabled') ? {} : { sound: captureRoomSettingsSyncState() }),
  };
  try {
    sessionStorage.setItem(DEVICE_SETTINGS_RETURN_KEY, JSON.stringify(kept));
  } catch {
    // Refused storage: the device returns with the default settings.
  }
}

/** Once per document, as setup starts: `code` is the room its address opens, or ''. */
export function initReturningDeviceSettings(code: string): void {
  returning = null;
  // Capture runs before the app-wide pagehide listener that leaves the
  // session and resets the values read here.
  window.addEventListener('pagehide', keepForNextPage, true);
  try {
    const kept = sessionStorage.getItem(DEVICE_SETTINGS_RETURN_KEY);
    if (kept === null) return;
    const settings = JSON.parse(kept) as Partial<DeviceSettings> | null;
    if (code && settings?.code === code) returning = settings;
    else sessionStorage.removeItem(DEVICE_SETTINGS_RETURN_KEY);
  } catch {
    // Refused storage or an unreadable value: nothing to bring back.
  }
}

function isManualOffset(value: unknown): value is number {
  return typeof value === 'number' && Math.abs(value) <= MANUAL_SYNC_OFFSET_LIMIT_SEC;
}

/**
 * Bring this device's settings back as it joins `code` again, before the room's
 * first playback, and return the role to join with. Null: a first join.
 */
export function restoreReturningDeviceSettings(code: string): number | null {
  if (returning?.code !== code) return null;
  const { role, localOffset, youtubeLocalOffset, cutoffHz, sound } = returning;
  if (isManualOffset(localOffset)) setState('sync.localOffset', localOffset);
  if (isManualOffset(youtubeLocalOffset)) setState('sync.youtubeLocalOffset', youtubeLocalOffset);
  bus.emit('sync:display-update');
  if (typeof cutoffHz === 'number') {
    bus.emit('audio:update-effect', 'cutoff', 'value', cutoffHz, true);
  }
  // Settings sync may have been turned on in another tab meanwhile.
  if (sound && !getState('audio.settingsSyncEnabled')) {
    bus.emit('audio:set-volume', sound.masterVolume);
    commitRoomEffectsPatch({ ...sound.effects });
  }
  return typeof role === 'number' && [-1, 0, 1, 2].includes(role) ? role : null;
}
