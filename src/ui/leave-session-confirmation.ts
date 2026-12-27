/**
 * MUSIXQUARE — the one "Leave Session" confirmation.
 *
 * The connect tab's Leave Session buttons, the logo's return home, the Back
 * guard and the host's code screen ask through it, so its labels, focus and
 * tone cannot drift apart again (owner decision 2026-10-29): [Stay | Leave],
 * Stay focused first on the left as the exit, Leave on the right in the danger
 * tone. Each caller keeps its body, and the body says what leaving costs: a
 * standard room ends for everyone when its host leaves, and PRO uploads that
 * have not finished are canceled with the session.
 */

import { t } from '../i18n/index.ts';
import {
  getProRoomUploadRows,
  subscribeProRoomUploadRows,
} from '../pro-room/active-upload-queue.ts';
import { isStandardRoomOpenHere } from '../rooms/authority.ts';
import { showDialog } from './dialog.ts';

/**
 * `start-screen` says the start screen comes next (connect tab, logo).
 * `history` leaves through browser history, which may lead to the landing
 * page, another site or a blank tab, so it names no destination (Back).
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
  const detail = isStandardRoomOpenHere()
    ? 'dialog.return_home_host_detail'
    : 'dialog.return_home_detail';
  const result = await showDialog({
    title: t('dialog.return_home_title'),
    message: () => {
      const lines =
        body === 'start-screen' ? [t('dialog.return_home_msg'), t(detail)] : [t(detail)];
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
