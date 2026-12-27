import { isSystemAudioHoldingPlayer } from '../audio/system-audio-policy.ts';
import { MSG } from '../core/constants.ts';
import { safeSend } from '../network/peer.ts';
import type { DataConnection } from '../types/index.ts';

/**
 * Standard host: an administrator's playback choice never ends the host's
 * share. The requester may not know that the share is still live, because a
 * device that could not receive it returns to its own player, so say it there.
 */
export function refuseOperatorRequestDuringShare(conn: DataConnection): boolean {
  if (!isSystemAudioHoldingPlayer()) return false;
  safeSend(conn, { type: MSG.OPERATOR_TOAST, i18nKey: 'system_audio.sharing' });
  return true;
}
