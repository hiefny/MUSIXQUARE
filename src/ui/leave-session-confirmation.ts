/**
 * MUSIXQUARE — the one "Leave room" confirmation.
 *
 * The connect tab's Leave room buttons, the logo's return home, the Back
 * guard and the host's code screen ask through it, so its labels, focus and
 * tone cannot drift apart again (owner decision 2026-10-29): [Stay | Leave],
 * Stay focused first on the left as the exit, Leave on the right in the danger
 * tone. The body asks about the start screen, and its second line says what
 * the person can do there (owner decision 2026-12-30). Back asks about the
 * room alone, because it can lead elsewhere. What leaving ends for others or
 * undoes comes under the question too: a standard room closes for everyone
 * when its host leaves, which takes the place of that second line, and PRO
 * uploads that have not finished are canceled.
 */

import { t } from '../i18n/index.ts';
import {
  getProRoomUploadRows,
  subscribeProRoomUploadRows,
} from '../pro-room/active-upload-queue.ts';
import { isStandardRoomOpenHere } from '../rooms/authority.ts';
import { showDialog } from './dialog.ts';

/**
 * `start-screen` asks about the start screen, which comes next (connect tab,
 * logo). `history` leaves through browser history, which may lead to the
 * landing page, another site or a blank tab, so it names no destination
 * (Back): it asks about the room and says that the connection ends.
 */
type LeaveSessionBody = 'start-screen' | 'history';

/**
 * Uploads that leaving cancels. A failed row is already lost, and a row being
 * confirmed may still be saved, so neither is counted.
 */
export function countCancelableUploads(): number {
  return getProRoomUploadRows().filter(({ phase }) => phase === 'waiting' || phase === 'uploading')
    .length;
}

/** Resolves true only when the person chose Leave. */
export async function confirmLeaveSession(body: LeaveSessionBody): Promise<boolean> {
  const closesRoom = isStandardRoomOpenHere();
  const result = await showDialog({
    title: t('dialog.return_home_title'),
    message: () => {
      const lines = [t(body === 'history' ? 'dialog.leave_room_msg' : 'dialog.return_home_msg')];
      if (closesRoom) lines.push(t('dialog.return_home_host_detail'));
      else if (body === 'history') lines.push(t('dialog.return_home_detail'));
      else lines.push(t('dialog.return_home_next'));
      const uploads = countCancelableUploads();
      if (uploads > 0) lines.push(t('dialog.return_home_uploads', { count: uploads }));
      return lines.join('\n');
    },
    // Uploads go on while the dialog is open.
    refreshOn: subscribeProRoomUploadRows,
    buttonText: t('common.leave'),
    secondaryText: t('common.stay'),
    defaultFocus: 'secondary',
    tone: 'danger',
  });
  return result.action === 'ok';
}
