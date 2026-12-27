/** The text of the dialog that asks for a refresh after a feature failed to load. */

import { wasOfflineLazyFeatureFailure } from '../core/lazy-feature-failure.ts';
import { t } from '../i18n/index.ts';
import { isStandardRoomOpenHere } from '../rooms/authority.ts';
import { getReloadRoomCost } from '../rooms/reload-room-cost.ts';

/**
 * What happened, then in a room what the refresh costs, as the update dialog
 * says it. A feature that failed while the browser reported no network was not
 * removed by an update, so the first part names the network instead. The
 * record is the one of the moment it failed (core/lazy-feature-failure.ts);
 * the room is the one of now. A host without a room code yet, whose room could
 * not be opened, has no room to lose.
 */
export function getFeatureRefreshMessage(error: unknown): string {
  const lines = [
    t(
      wasOfflineLazyFeatureFailure(error)
        ? 'dialog.feature_refresh_offline_msg'
        : 'dialog.feature_refresh_msg',
    ),
  ];
  const cost = getReloadRoomCost();
  if (cost === 'reopen' && isStandardRoomOpenHere())
    lines.push(t('dialog.feature_refresh_room_host_note'));
  if (cost === 'rejoin') lines.push(t('dialog.feature_refresh_room_guest_note'));
  return lines.join('\n');
}
