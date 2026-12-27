import type {
  ProRoomAdministrator,
  ProRoomPresenceParticipant,
  ProRoomViewerSnapshot,
} from './contracts.ts';

type ProRoomOwnIdentity = Pick<ProRoomViewerSnapshot, 'memberId' | 'isAuthenticated' | 'role'>;

/**
 * What to tell this device about its administrator rights when one confirmed
 * identity follows another in the same room. Rights that belong to an account
 * come and go with a sign-in, a sign-out or an expired check, which is no
 * decision about the person. Rights of a device without an account end for good
 * when it signs in or its presence runs out.
 */
export function ownAdministratorChange(
  previous: ProRoomOwnIdentity,
  next: ProRoomOwnIdentity,
): 'granted' | 'revoked' | null {
  if (previous.role === next.role || previous.role === 'owner' || next.role === 'owner') {
    return null;
  }
  const samePerson = previous.memberId === next.memberId;
  if (next.role === 'controller') return samePerson ? 'granted' : null;
  return samePerson || !previous.isAuthenticated ? 'revoked' : null;
}

/** The new name of a device whose sign-in ended its rights as an administrator. */
export function administratorEndedByLogin(
  previous: readonly ProRoomPresenceParticipant[],
  next: readonly ProRoomPresenceParticipant[],
): string | null {
  const ended = next.find(
    (device) =>
      device.isAuthenticated &&
      device.role === 'member' &&
      previous.some(
        (before) =>
          before.participantId === device.participantId &&
          before.role === 'controller' &&
          !before.isAuthenticated,
      ),
  );
  return ended?.displayName ?? null;
}

export function cloneProRoomAdministrators(
  administrators: readonly ProRoomAdministrator[],
): ProRoomAdministrator[] {
  return administrators.map((administrator) => ({
    ...administrator,
    permissions: { ...administrator.permissions },
    inheritedPermissions: [...administrator.inheritedPermissions],
  }));
}

function proRoomAdministratorEqual(
  left: Readonly<ProRoomAdministrator>,
  right: Readonly<ProRoomAdministrator>,
): boolean {
  return (
    left.memberId === right.memberId &&
    left.memberDisplayNumber === right.memberDisplayNumber &&
    left.isAuthenticated === right.isAuthenticated &&
    left.displayName === right.displayName &&
    left.role === right.role &&
    left.onlineDeviceCount === right.onlineDeviceCount &&
    left.permissions['media.add'] === right.permissions['media.add'] &&
    left.permissions['playback.control'] === right.permissions['playback.control'] &&
    left.permissions['members.kick'] === right.permissions['members.kick'] &&
    left.permissions['chat.notice'] === right.permissions['chat.notice'] &&
    left.inheritedPermissions.length === right.inheritedPermissions.length &&
    left.inheritedPermissions.every((permission) => right.inheritedPermissions.includes(permission))
  );
}

function proRoomAdministratorDirectoriesEqual(
  left: readonly ProRoomAdministrator[],
  right: readonly ProRoomAdministrator[],
): boolean {
  return (
    left.length === right.length &&
    left.every((administrator, index) => proRoomAdministratorEqual(administrator, right[index]!))
  );
}

type ProRoomAdministratorDirectoryReconciliation =
  | {
      changed: false;
      /** Detached snapshot safe to publish to UI listeners and API callers. */
      projection: ProRoomAdministrator[];
    }
  | {
      changed: true;
      /** Private snapshot that may be retained by the runtime. */
      accepted: ProRoomAdministrator[];
      /** Detached snapshot safe to publish to UI listeners and API callers. */
      projection: ProRoomAdministrator[];
    };

/**
 * Reconcile a server-owned directory without allowing mutable event/API
 * consumers to alias the runtime's accepted snapshot.
 */
export function reconcileProRoomAdministratorDirectory(
  current: readonly ProRoomAdministrator[],
  incoming: readonly ProRoomAdministrator[],
): ProRoomAdministratorDirectoryReconciliation {
  const next = cloneProRoomAdministrators(incoming);
  if (proRoomAdministratorDirectoriesEqual(current, next)) {
    return {
      projection: cloneProRoomAdministrators(current),
      changed: false,
    };
  }
  return {
    accepted: next,
    projection: cloneProRoomAdministrators(next),
    changed: true,
  };
}
