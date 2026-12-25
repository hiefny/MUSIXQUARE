/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { DEVICE_SETTINGS_RETURN_KEY } from '../../core/navigation-contract.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { captureRoomEffectsState, commitRoomEffectsPatch } from '../../audio/effects.ts';
import {
  initReturningDeviceSettings,
  restoreReturningDeviceSettings,
} from '../returning-device-settings.ts';

const STANDARD_CODE = '123456';
const PRO_CODE = '000001';

/** A joined Standard guest that chose the left role, a nudge and its own sound. */
function adjustJoinedDevice(code = STANDARD_CODE): void {
  setState('setup.sessionStarted', true);
  setState('network.appRole', 'guest');
  setState('network.lastJoinCode', code);
  setState('audio.channelMode', -1);
  setState('audio.subFreq', 90);
  setState('sync.localOffset', 0.05);
  setState('sync.youtubeLocalOffset', -0.12);
  bus.emit('audio:set-volume', 0.25);
  commitRoomEffectsPatch({ virtualTreble: { enabled: true } });
}

/** This page leaves; the next document in the tab opens `code`, or the home screen. */
function openNextPage(code: string, settingsSync = getState('audio.settingsSyncEnabled')): void {
  window.dispatchEvent(new Event('pagehide'));
  resetState();
  setState('audio.settingsSyncEnabled', settingsSync);
  window.history.replaceState(null, '', `/${code}`);
  initReturningDeviceSettings(code);
}

beforeEach(() => {
  sessionStorage.clear();
  resetState();
  window.history.replaceState(null, '', '/');
  initReturningDeviceSettings('');
});

describe('device settings across a return to the same room', () => {
  it('brings back role, manual sync, cutoff and the unsynchronized sound', () => {
    setState('audio.settingsSyncEnabled', false);
    adjustJoinedDevice();
    const effects = captureRoomEffectsState();
    const displayUpdate = vi.fn();
    bus.on('sync:display-update', displayUpdate);

    openNextPage(STANDARD_CODE);
    expect(getState('sync.localOffset')).toBe(0);

    expect(restoreReturningDeviceSettings(STANDARD_CODE)).toBe(-1);
    expect(getState('sync.localOffset')).toBe(0.05);
    expect(getState('sync.youtubeLocalOffset')).toBe(-0.12);
    expect(getState('audio.subFreq')).toBe(90);
    expect(getState('audio.masterVolume')).toBe(0.25);
    expect(captureRoomEffectsState()).toEqual(effects);
    expect(displayUpdate).toHaveBeenCalled();
    bus.off('sync:display-update', displayUpdate);
  });

  it('leaves volume and effects to the room while settings sync is on', () => {
    adjustJoinedDevice();
    const untouched = { exciter: false, volume: 1 };

    openNextPage(STANDARD_CODE);

    expect(restoreReturningDeviceSettings(STANDARD_CODE)).toBe(-1);
    expect(getState('sync.localOffset')).toBe(0.05);
    expect({
      exciter: getState('audio.exciter'),
      volume: getState('audio.masterVolume'),
    }).toEqual(untouched);
  });

  it('leaves the sound to the room when settings sync was turned on meanwhile', () => {
    setState('audio.settingsSyncEnabled', false);
    adjustJoinedDevice();

    openNextPage(STANDARD_CODE, true);

    expect(restoreReturningDeviceSettings(STANDARD_CODE)).toBe(-1);
    expect(getState('audio.masterVolume')).toBe(1);
    expect(getState('audio.exciter')).toBe(false);
  });

  it('keeps them for a PRO room whose ended session already cleared its code', () => {
    adjustJoinedDevice(PRO_CODE);
    window.history.replaceState(null, '', `/${PRO_CODE}`);
    setState('network.appRole', 'idle');
    setState('network.lastJoinCode', '');

    openNextPage(PRO_CODE);

    expect(restoreReturningDeviceSettings(PRO_CODE)).toBe(-1);
  });

  it('still has them after the Start screen itself is reloaded before joining', () => {
    adjustJoinedDevice();
    openNextPage(STANDARD_CODE);
    openNextPage(STANDARD_CODE);

    expect(restoreReturningDeviceSettings(STANDARD_CODE)).toBe(-1);
  });

  it('forgets them once the tab passes the home screen, as leaving and removal do', () => {
    adjustJoinedDevice();
    openNextPage('');
    expect(sessionStorage.getItem(DEVICE_SETTINGS_RETURN_KEY)).toBeNull();
    openNextPage(STANDARD_CODE);

    expect(restoreReturningDeviceSettings(STANDARD_CODE)).toBeNull();
    expect(getState('sync.localOffset')).toBe(0);
  });

  it('never carries them into another room', () => {
    adjustJoinedDevice();
    openNextPage('654321');

    expect(restoreReturningDeviceSettings('654321')).toBeNull();
    expect(sessionStorage.getItem(DEVICE_SETTINGS_RETURN_KEY)).toBeNull();
  });

  it('keeps nothing for a Standard host or a page outside a room', () => {
    adjustJoinedDevice();
    setState('network.appRole', 'host');
    window.dispatchEvent(new Event('pagehide'));
    setState('network.appRole', 'guest');
    setState('setup.sessionStarted', false);
    window.dispatchEvent(new Event('pagehide'));

    expect(sessionStorage.getItem(DEVICE_SETTINGS_RETURN_KEY)).toBeNull();
  });

  it.each([
    'not json',
    'null',
    `{"code":"${STANDARD_CODE}","role":9,"localOffset":1e9,"sound":{}}`,
  ])('ignores the unusable value %s', (value) => {
    sessionStorage.setItem(DEVICE_SETTINGS_RETURN_KEY, value);
    setState('audio.settingsSyncEnabled', false);
    initReturningDeviceSettings(STANDARD_CODE);

    expect(restoreReturningDeviceSettings(STANDARD_CODE)).toBeNull();
    expect(getState('sync.localOffset')).toBe(0);
    expect(getState('audio.masterVolume')).toBe(1);
  });
});
