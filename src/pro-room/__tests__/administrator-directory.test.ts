import { describe, expect, it } from 'vitest';
import {
  administratorEndedByLogin,
  cloneProRoomAdministrators,
  ownAdministratorChange,
  reconcileProRoomAdministratorDirectory,
} from '../administrator-directory.ts';
import type { ProRoomAdministrator, ProRoomPresenceParticipant } from '../contracts.ts';

function administrator(overrides: Partial<ProRoomAdministrator> = {}): ProRoomAdministrator {
  return {
    memberId: 'member_0000000001',
    memberDisplayNumber: 1,
    isAuthenticated: true,
    displayName: 'Owner',
    role: 'owner',
    permissions: {
      'media.add': true,
      'playback.control': true,
      'members.kick': true,
      'chat.notice': true,
    },
    inheritedPermissions: ['media.add', 'playback.control'],
    onlineDeviceCount: 1,
    ...overrides,
  };
}

describe('the own administrator rights of a PRO device', () => {
  const anonymous = { memberId: 'anonymous_1', isAuthenticated: false } as const;
  const account = { memberId: 'member_1', isAuthenticated: true } as const;

  it.each([
    ['the owner makes this person an administrator', account, account, 'granted'],
    ['the owner makes this device an administrator', anonymous, anonymous, 'granted'],
    ['an account brings its rights at a sign-in', anonymous, account, null],
  ] as const)('%s', (_label, before, after, expected) => {
    expect(
      ownAdministratorChange({ ...before, role: 'member' }, { ...after, role: 'controller' }),
    ).toBe(expected);
  });

  it.each([
    ['the owner ends the rights of this person', account, account, 'revoked'],
    ['a device without an account signs in', anonymous, account, 'revoked'],
    [
      'the presence of a device without an account ran out',
      anonymous,
      { ...anonymous, memberId: 'anonymous_2' },
      'revoked',
    ],
    ['an account signs out or its check runs out', account, anonymous, null],
  ] as const)('%s', (_label, before, after, expected) => {
    expect(
      ownAdministratorChange({ ...before, role: 'controller' }, { ...after, role: 'member' }),
    ).toBe(expected);
  });

  it('says nothing about the owner', () => {
    const owner = { ...account, role: 'owner' } as const;
    expect(ownAdministratorChange({ ...anonymous, role: 'controller' }, owner)).toBeNull();
    expect(ownAdministratorChange(owner, { ...anonymous, role: 'member' })).toBeNull();
  });
});

describe('an administrator without an account that signs in', () => {
  const device = (
    participantId: string,
    role: 'controller' | 'member',
    isAuthenticated: boolean,
    displayName = 'Peer 1',
  ): ProRoomPresenceParticipant => ({
    participantId,
    memberId: isAuthenticated ? 'member_1' : `anonymous_${participantId}`,
    memberDisplayNumber: 1,
    isAuthenticated,
    displayName,
    devicePlatform: 'other',
    role,
    capabilities: [],
    joinedAtMs: 1,
  });

  it('is named to the owner when the sign-in ended its rights', () => {
    expect(
      administratorEndedByLogin(
        [device('a', 'member', false), device('b', 'controller', false)],
        [device('a', 'member', false), device('b', 'member', true, 'Minsu')],
      ),
    ).toBe('Minsu');
  });

  it.each([
    ['the account is an administrator', device('b', 'controller', true, 'Minsu')],
    ['the owner ended the rights', device('b', 'member', false)],
    ['another device takes its place', device('c', 'member', true, 'Minsu')],
  ])('is not named when %s', (_label, next) => {
    expect(administratorEndedByLogin([device('b', 'controller', false)], [next])).toBeNull();
  });

  it('is not named when an account check only ran out', () => {
    expect(
      administratorEndedByLogin([device('b', 'controller', true)], [device('b', 'member', false)]),
    ).toBeNull();
  });
});

describe('PRO administrator directory policy', () => {
  it('deep-clones mutable permission projections', () => {
    const source = administrator();
    const [clone] = cloneProRoomAdministrators([source]);

    expect(clone).toEqual(source);
    expect(clone).not.toBe(source);
    expect(clone!.permissions).not.toBe(source.permissions);
    expect(clone!.inheritedPermissions).not.toBe(source.inheritedPermissions);
  });

  it('treats inherited permission order as irrelevant but directory order as authoritative', () => {
    const owner = administrator();
    const reorderedPermissions = administrator({
      inheritedPermissions: ['playback.control', 'media.add'],
    });
    const controller = administrator({
      memberId: 'member_0000000002',
      memberDisplayNumber: 2,
      displayName: 'Controller',
      role: 'controller',
    });

    expect(reconcileProRoomAdministratorDirectory([owner], [reorderedPermissions]).changed).toBe(
      false,
    );
    expect(
      reconcileProRoomAdministratorDirectory([owner, controller], [controller, owner]).changed,
    ).toBe(true);
  });

  it('suppresses unchanged publication while returning a detached projection', () => {
    const current = [administrator()];
    const result = reconcileProRoomAdministratorDirectory(
      current,
      cloneProRoomAdministrators(current),
    );

    expect(result.changed).toBe(false);
    result.projection[0]!.permissions['media.add'] = false;
    expect(current[0]!.permissions['media.add']).toBe(true);
  });

  it('separates retained state from both incoming data and published projections', () => {
    const incoming = [administrator({ displayName: 'Renamed' })];
    const result = reconcileProRoomAdministratorDirectory([], incoming);
    expect(result.changed).toBe(true);
    if (!result.changed) throw new Error('Expected a changed directory');

    incoming[0]!.permissions['media.add'] = false;
    result.projection[0]!.permissions['playback.control'] = false;

    expect(result.accepted[0]).toMatchObject({
      displayName: 'Renamed',
      permissions: { 'media.add': true, 'playback.control': true },
    });
  });
});
