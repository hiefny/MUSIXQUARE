/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetState, setState } from '../../core/state.ts';
import { t } from '../../i18n/index.ts';
import { markStandardRoomAuthorityConfirmed, setRoomContext } from '../../rooms/authority.ts';
import type { DataConnection, RoomCapability } from '../../types/index.ts';
import { showToast } from '../../ui/toast.ts';
import { isGuestBlocked } from '../guards.ts';

vi.mock('../../ui/toast.ts', () => ({
  showToast: vi.fn(),
}));

beforeEach(() => {
  resetState();
  vi.mocked(showToast).mockClear();
});

function enterStandardAdministrator(capabilities: RoomCapability[]): void {
  const hostConn = { open: true, peer: 'host-1' } as DataConnection;
  setState('network.appRole', 'guest');
  setState('network.hostConn', hostConn);
  // The host's grant projection has arrived, so a missing capability is final.
  markStandardRoomAuthorityConfirmed(hostConn);
  setState('network.isOperator', true);
  setState('network.standardRoomCapabilities', capabilities);
}

describe('isGuestBlocked', () => {
  it('allows a standard administrator with playback.control', () => {
    enterStandardAdministrator(['playback.control']);

    expect(isGuestBlocked()).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('does not treat the legacy operator role as playback authority', () => {
    enterStandardAdministrator(['media.add']);

    expect(isGuestBlocked()).toBe(true);
    expect(showToast).toHaveBeenCalledOnce();
    expect(showToast).toHaveBeenCalledWith(t('toast.playback_control_required'));
  });

  it('uses the same playback capability boundary in a PRO room', () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['media.add'],
    });
    expect(isGuestBlocked()).toBe(true);
    expect(showToast).toHaveBeenLastCalledWith(t('toast.playback_control_required'));

    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 2,
      capabilities: ['playback.control'],
    });
    expect(isGuestBlocked()).toBe(false);
  });

  const flags = [false, true];
  const links = {
    'no host link': null,
    'closed host link': { open: false, peer: 'host-1' } as DataConnection,
    'open host link': { open: true, peer: 'host-1' } as DataConnection,
  };
  const grants: Array<RoomCapability[] | null> = [
    null,
    [],
    ['media.add'],
    ['media.add', 'playback.control'],
  ];

  function expectAnswer(state: string, allowed: boolean): void {
    vi.mocked(showToast).mockClear();
    expect(isGuestBlocked(), state).toBe(!allowed);
    expect(showToast, state).toHaveBeenCalledTimes(allowed ? 0 : 1);
  }

  it('answers from the playback grant for every role and link of a Standard room', () => {
    for (const appRole of ['idle', 'host', 'guest'] as const) {
      for (const [link, hostConn] of Object.entries(links)) {
        for (const isOperator of flags) {
          for (const granted of grants) {
            for (const sessionStarted of flags) {
              for (const isConnecting of flags) {
                resetState();
                setState('network.appRole', appRole);
                setState('network.hostConn', hostConn);
                setState('network.isOperator', isOperator);
                setState('network.standardRoomCapabilities', granted);
                setState('setup.sessionStarted', sessionStarted);
                setState('network.isConnecting', isConnecting);
                expectAnswer(
                  JSON.stringify({ appRole, link, isOperator, granted, sessionStarted }),
                  (appRole === 'host' && hostConn === null) ||
                    (appRole === 'guest' &&
                      hostConn?.open === true &&
                      isOperator &&
                      granted?.includes('playback.control') === true),
                );
              }
            }
          }
        }
      }
    }
  });

  it('answers from the playback grant alone for every role and link of a PRO room', () => {
    for (const role of ['idle', 'member', 'coordinator'] as const) {
      for (const appRole of ['idle', 'host', 'guest'] as const) {
        for (const [link, hostConn] of Object.entries(links)) {
          for (const granted of grants) {
            for (const status of ['confirmed', 'pending'] as const) {
              resetState();
              setState('network.appRole', appRole);
              setState('network.hostConn', hostConn);
              setRoomContext(
                {
                  kind: 'pro',
                  roomId: '000001',
                  role,
                  coordinatorId: null,
                  epoch: 1,
                  snapshotRevision: 1,
                  capabilities: granted ?? [],
                },
                status,
              );
              expectAnswer(
                JSON.stringify({ role, appRole, link, granted, status }),
                status === 'confirmed' && granted?.includes('playback.control') === true,
              );
            }
          }
        }
      }
    }
  });
});
