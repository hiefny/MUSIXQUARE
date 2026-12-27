/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../i18n/index.ts', () => ({ t: (key: string) => key }));

import { createLazyFeatureLoadError } from '../../core/lazy-feature-failure.ts';
import { resetState, setState } from '../../core/state.ts';
import { getFeatureRefreshMessage } from '../feature-refresh-message.ts';

const UPDATE = 'dialog.feature_refresh_msg';
const OFFLINE = 'dialog.feature_refresh_offline_msg';
const HOST = 'dialog.feature_refresh_room_host_note';
const GUEST = 'dialog.feature_refresh_room_guest_note';

function setOnline(online: boolean): void {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
}

function failure(): Error {
  return createLazyFeatureLoadError('connect', new TypeError('chunk unavailable'));
}

function openStandardRoom(): void {
  setState('network.appRole', 'host');
  setState('network.sessionCode', '123456');
}

function enterProRoom(role: 'coordinator' | 'member'): void {
  setState('network.appRole', 'host');
  setState('room.context', {
    kind: 'pro',
    roomId: '000001',
    role,
    coordinatorId: null,
    epoch: 1,
    snapshotRevision: 1,
    capabilities: [],
  });
}

describe('the text of the refresh dialog', () => {
  beforeEach(() => {
    resetState();
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'onLine');
  });

  it.each([
    ['on the start screen', () => undefined, []],
    ['for a host whose room is not open yet', () => setState('network.appRole', 'host'), []],
    ['for a Standard host, also before Start', openStandardRoom, [HOST]],
    [
      'for a Standard participant',
      () => {
        setState('network.appRole', 'guest');
        setState('setup.sessionStarted', true);
      },
      [GUEST],
    ],
    ['for a PRO administrator', () => enterProRoom('coordinator'), [GUEST]],
    ['for a PRO participant', () => enterProRoom('member'), [GUEST]],
  ])('says what the refresh costs %s', (_where, enter, note) => {
    enter();
    expect(getFeatureRefreshMessage(failure())).toBe([UPDATE, ...note].join('\n'));
    setOnline(false);
    expect(getFeatureRefreshMessage(failure())).toBe([OFFLINE, ...note].join('\n'));
  });

  it('keeps the network of the failure and follows the room while the dialog is open', () => {
    setOnline(false);
    const error = failure();
    setOnline(true);
    expect(getFeatureRefreshMessage(error)).toBe(OFFLINE);
    openStandardRoom();
    expect(getFeatureRefreshMessage(error)).toBe(`${OFFLINE}\n${HOST}`);
  });
});
