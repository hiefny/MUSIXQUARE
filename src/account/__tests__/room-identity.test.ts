import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { setPeer } from '../../network/peer-state.ts';
import type { DataConnection, PeerInstance } from '../../types/index.ts';
import {
  acceptStandardRoomAccountAuthorityIdentity,
  acceptStandardRoomHostIdentityProjection,
  hasRoomCapability,
  markStandardRoomAuthorityConfirmed,
  roomCapabilityStatus,
} from '../../rooms/authority.ts';
import * as accountApi from '../api.ts';
import { AccountApiError } from '../api.ts';
import {
  __resetAccountRoomIdentityForTests,
  initAccountRoomIdentity,
  requestStandardRoomAccountAssertion,
} from '../room-identity.ts';
import {
  __resetAccountStateForTests,
  applyAccountSession,
  getAccountSnapshot,
  setAccountUnavailable,
} from '../state.ts';

function authenticate(nickname = 'Minsu'): void {
  applyAccountSession({
    configured: true,
    authenticated: true,
    account: { nickname, profileComplete: true },
    statsScope: 's'.repeat(43),
  });
}

function sessionResponse(nickname: string | null): accountApi.AccountSessionResponse {
  return {
    configured: true,
    authenticated: nickname !== null,
    account: nickname === null ? null : { nickname, profileComplete: true },
    statsScope: nickname === null ? null : 's'.repeat(43),
  };
}

beforeEach(() => {
  __resetAccountRoomIdentityForTests();
  __resetAccountStateForTests();
  resetState();
  setPeer(null);
});

afterEach(() => {
  __resetAccountRoomIdentityForTests();
  __resetAccountStateForTests();
  setPeer(null);
  vi.restoreAllMocks();
});

describe('account identity room projection', () => {
  it.each(['loading', 'unavailable'])(
    'honors a manual anonymous host grant while the account service is %s',
    async (status) => {
      if (status === 'unavailable') setAccountUnavailable();
      const input = { roomCode: '123456', peerId: 'guest-manual', role: 'guest' as const };
      const conn = { open: true, peer: 'host' } as DataConnection;
      setState('network.appRole', 'guest');
      setState('network.myId', input.peerId);
      setState('network.lastJoinCode', input.roomCode);
      setState('network.hostConn', conn);
      await expect(requestStandardRoomAccountAssertion(input)).resolves.toBeUndefined();
      expect(roomCapabilityStatus('asset.upload')).toBe('pending');
      expect(hasRoomCapability('asset.upload')).toBe(false);

      // The live host can grant an anonymous participant independently of App auth.
      markStandardRoomAuthorityConfirmed(conn);
      setState('network.isOperator', true);
      setState('network.standardRoomCapabilities', ['asset.upload']);
      expect(hasRoomCapability('asset.upload')).toBe(true);
      expect(roomCapabilityStatus('asset.upload')).toBe('granted');
      expect(hasRoomCapability('room.configure')).toBe(false);
    },
  );

  it('keeps an early anonymous host answer pending while account loading and proof settle', async () => {
    const input = { roomCode: '123456', peerId: 'guest-loading', role: 'guest' as const };
    const conn = { open: true, peer: 'host' } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.myId', input.peerId);
    setState('network.lastJoinCode', input.roomCode);
    setState('network.hostConn', conn);
    markStandardRoomAuthorityConfirmed(conn);
    await expect(requestStandardRoomAccountAssertion(input)).resolves.toBeUndefined();
    expect(roomCapabilityStatus('asset.upload')).toBe('pending');

    authenticate();
    vi.spyOn(accountApi, 'getStandardRoomIdentityAssertions').mockResolvedValue({
      accountAssertion: 'signed-proof',
      deletionAssertion: null,
    });
    await requestStandardRoomAccountAssertion(input);
    expect(roomCapabilityStatus('asset.upload')).toBe('pending');
    acceptStandardRoomAccountAuthorityIdentity('member-current');
    acceptStandardRoomHostIdentityProjection(conn, {
      id: input.peerId,
      label: 'Peer',
      isOp: false,
      isHost: false,
      status: 'connected',
      memberId: 'member-current',
      isAuthenticated: true,
    });
    expect(roomCapabilityStatus('asset.upload')).toBe('denied');
  });

  it('retires pending account feedback when the active connection closes', async () => {
    const conn = { open: true, peer: 'host' } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.myId', 'guest-closing');
    setState('network.lastJoinCode', '123456');
    setState('network.hostConn', conn);
    initAccountRoomIdentity();
    await requestStandardRoomAccountAssertion({
      roomCode: '123456',
      peerId: 'guest-closing',
      role: 'guest',
    });
    expect(roomCapabilityStatus('asset.upload')).toBe('pending');
    setState('network.hostConn', null);
    setState('network.hostConn', conn);
    markStandardRoomAuthorityConfirmed(conn);
    expect(roomCapabilityStatus('asset.upload')).toBe('denied');
  });

  it('refreshes the signed signaling identity once a standard room starts', async () => {
    authenticate();
    const refreshStandardRoomIdentity = vi.fn(async () => {});
    setPeer({ refreshStandardRoomIdentity } as unknown as PeerInstance);
    initAccountRoomIdentity();

    setState('setup.sessionStarted', true);
    bus.emit('setup:guest-join-success');
    await Promise.resolve();

    expect(refreshStandardRoomIdentity).toHaveBeenCalledOnce();
  });

  it('does not project anonymous identity or bypass the PRO account attach path', () => {
    setState('setup.sessionStarted', true);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    const refreshStandardRoomIdentity = vi.fn(async () => {});
    setPeer({ refreshStandardRoomIdentity } as unknown as PeerInstance);
    initAccountRoomIdentity();
    authenticate();

    expect(refreshStandardRoomIdentity).not.toHaveBeenCalled();
  });

  it('refreshes even when the visible nickname is unchanged so the lease stays live', async () => {
    authenticate();
    setState('network.myDeviceLabel', 'Minsu');
    setState('setup.sessionStarted', true);
    const refreshStandardRoomIdentity = vi.fn(async () => {});
    setPeer({ refreshStandardRoomIdentity } as unknown as PeerInstance);

    initAccountRoomIdentity();
    await Promise.resolve();

    expect(refreshStandardRoomIdentity).toHaveBeenCalledOnce();
  });

  it('ignores an unchanged account-session publish but refreshes a changed projection', async () => {
    authenticate();
    setState('setup.sessionStarted', true);
    const refreshStandardRoomIdentity = vi.fn(async () => {});
    setPeer({ refreshStandardRoomIdentity } as unknown as PeerInstance);
    initAccountRoomIdentity();
    await Promise.resolve();
    refreshStandardRoomIdentity.mockClear();

    authenticate();
    await Promise.resolve();
    expect(refreshStandardRoomIdentity).not.toHaveBeenCalled();

    authenticate('Jisu');
    await Promise.resolve();
    expect(refreshStandardRoomIdentity).toHaveBeenCalledOnce();
  });

  it('coalesces concurrent assertion requests for the same room identity', async () => {
    authenticate();
    const input = { roomCode: '123456', peerId: 'guest-a', role: 'guest' as const };
    let resolveAssertion!: (value: { accountAssertion: string; deletionAssertion: null }) => void;
    const request = vi
      .spyOn(accountApi, 'getStandardRoomIdentityAssertions')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveAssertion = resolve;
          }),
      );

    const first = requestStandardRoomAccountAssertion(input);
    const second = requestStandardRoomAccountAssertion(input);
    expect(request).toHaveBeenCalledOnce();

    resolveAssertion({ accountAssertion: 'signed-assertion', deletionAssertion: null });
    await expect(first).resolves.toEqual({
      accountAssertion: 'signed-assertion',
      deletionAssertion: null,
    });
    await expect(second).resolves.toEqual({
      accountAssertion: 'signed-assertion',
      deletionAssertion: null,
    });
  });

  it('does not return an assertion minted for a superseded account projection', async () => {
    authenticate();
    const input = { roomCode: '123456', peerId: 'guest-a', role: 'guest' as const };
    let resolveOldAssertion!: (value: {
      accountAssertion: string;
      deletionAssertion: null;
    }) => void;
    const request = vi
      .spyOn(accountApi, 'getStandardRoomIdentityAssertions')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOldAssertion = resolve;
          }),
      )
      .mockResolvedValueOnce({
        accountAssertion: null,
        deletionAssertion: 'current-deletion-proof',
      });

    const oldProjection = requestStandardRoomAccountAssertion(input);
    applyAccountSession({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    const currentProjection = requestStandardRoomAccountAssertion(input);

    expect(request).toHaveBeenCalledTimes(2);
    await expect(currentProjection).resolves.toEqual({
      accountAssertion: null,
      deletionAssertion: 'current-deletion-proof',
    });

    resolveOldAssertion({
      accountAssertion: 'stale-authenticated-assertion',
      deletionAssertion: null,
    });
    await expect(oldProjection).resolves.toBeUndefined();
  });

  it('clears on authoritative 401 but retains only through transient auth outages', async () => {
    authenticate();
    const readSession = vi
      .spyOn(accountApi, 'getAccountSession')
      .mockResolvedValue(sessionResponse(null));
    const ended = vi.fn();
    bus.on('account:session-ended', ended);
    const input = { roomCode: '123456', peerId: 'guest-a', role: 'guest' as const };
    vi.spyOn(accountApi, 'getStandardRoomIdentityAssertions').mockRejectedValueOnce(
      new AccountApiError('AUTH_REQUIRED', 401),
    );
    await expect(requestStandardRoomAccountAssertion(input)).resolves.toEqual({
      accountAssertion: null,
      deletionAssertion: null,
    });
    // The screen follows: the account's own read confirms that the login ended.
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    expect(readSession).toHaveBeenCalledOnce();
    expect(ended).toHaveBeenCalledOnce();
    bus.off('account:session-ended', ended);

    authenticate();
    vi.spyOn(accountApi, 'getStandardRoomIdentityAssertions').mockRejectedValueOnce(
      new AccountApiError('AUTH_TEMPORARILY_UNAVAILABLE', 503),
    );
    await expect(requestStandardRoomAccountAssertion(input)).resolves.toBeUndefined();
    expect(readSession).toHaveBeenCalledOnce();
  });

  it('reads the account once when the room names this member differently', async () => {
    authenticate('OldName');
    const readSession = vi
      .spyOn(accountApi, 'getAccountSession')
      .mockResolvedValue(sessionResponse('NewName'));
    initAccountRoomIdentity();

    // A guest without an account has any name, and the account's own name is no news.
    setState('network.myDeviceLabel', 'Peer');
    setState('network.myDeviceLabel', 'OldName');
    setState('network.myMemberAuthenticated', true);
    expect(readSession).not.toHaveBeenCalled();

    setState('network.myDeviceLabel', 'NewName');
    await vi.waitFor(() => expect(getAccountSnapshot().account?.nickname).toBe('NewName'));
    expect(readSession).toHaveBeenCalledOnce();

    // A room list that lags behind an own change repeats one difference.
    setState('network.myDeviceLabel', 'OldName');
    setState('network.myDeviceLabel', 'NewName');
    setState('network.myDeviceLabel', 'OldName');
    await Promise.resolve();
    expect(readSession).toHaveBeenCalledTimes(2);
  });

  it('reads the account again when another device sets the same nickname a second time', async () => {
    authenticate('OldName');
    const readSession = vi
      .spyOn(accountApi, 'getAccountSession')
      .mockResolvedValue(sessionResponse('NewName'));
    initAccountRoomIdentity();
    setState('network.myDeviceLabel', 'OldName');
    setState('network.myMemberAuthenticated', true);
    setState('network.myDeviceLabel', 'NewName');
    await vi.waitFor(() => expect(getAccountSnapshot().account?.nickname).toBe('NewName'));

    // Changed back on this device, then set again on the other one.
    authenticate('OldName');
    setState('network.myDeviceLabel', 'OldName');
    setState('network.myDeviceLabel', 'NewName');
    await vi.waitFor(() => expect(getAccountSnapshot().account?.nickname).toBe('NewName'));
    expect(readSession).toHaveBeenCalledTimes(2);
  });

  it('sends the self-bound deletion signal only for an active standard room', () => {
    authenticate();
    setState('setup.sessionStarted', true);
    const refreshStandardRoomIdentity = vi.fn(async () => {});
    const deleteStandardRoomIdentity = vi.fn();
    setPeer({
      refreshStandardRoomIdentity,
      deleteStandardRoomIdentity,
    } as unknown as PeerInstance);
    initAccountRoomIdentity();
    deleteStandardRoomIdentity.mockClear();

    bus.emit('account:deleted');

    expect(deleteStandardRoomIdentity).toHaveBeenCalledOnce();

    deleteStandardRoomIdentity.mockClear();
    bus.emit('account:deletion-pending');

    expect(deleteStandardRoomIdentity).toHaveBeenCalledOnce();
  });

  it('asks the server even after another tab became anonymous so tombstoned cookies can revoke', async () => {
    applyAccountSession({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    const input = { roomCode: '123456', peerId: 'guest-a', role: 'guest' as const };
    const deletion = {
      accountAssertion: null,
      deletionAssertion: 'deleted-session-proof',
    };
    vi.spyOn(accountApi, 'getStandardRoomIdentityAssertions').mockResolvedValue(deletion);

    await expect(requestStandardRoomAccountAssertion(input)).resolves.toEqual(deletion);
  });

  it('keeps the Stage-1 flags-off path anonymous without calling an unavailable auth route', async () => {
    applyAccountSession({
      configured: false,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    const request = vi.spyOn(accountApi, 'getStandardRoomIdentityAssertions');

    await expect(
      requestStandardRoomAccountAssertion({
        roomCode: '123456',
        peerId: 'guest-a',
        role: 'guest',
      }),
    ).resolves.toEqual({ accountAssertion: null, deletionAssertion: null });
    expect(request).not.toHaveBeenCalled();
  });
});
