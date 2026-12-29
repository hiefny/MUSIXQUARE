import type { RoomCapability } from '../../../types/index.ts';
import {
  STANDARD_ROOM_FULL_PERMISSIONS,
  standardRoomCapabilities,
} from '../../standard-room-authority.ts';

/** What the host records for an administrator with all four permissions on. */
export function administratorCapabilities(): RoomCapability[] {
  return standardRoomCapabilities(STANDARD_ROOM_FULL_PERMISSIONS);
}
