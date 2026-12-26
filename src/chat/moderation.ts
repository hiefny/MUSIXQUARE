/**
 * MUSIXQUARE — Standard-room Chat Moderation
 *
 * What the host's device does for a chat command, typed there (commands.ts) or
 * asked for by another device of the room (network/room-control.ts). The
 * caller has checked the permission and the arguments.
 */

import { bus } from '../core/events.ts';
import { getState, setState } from '../core/state.ts';
import { MSG } from '../core/constants.ts';
import { broadcast } from '../network/peer-state.ts';
import { playAnnouncementSound } from '../audio/ui-sounds.ts';
import { t } from '../i18n/index.ts';
import { rememberPinnedNotice } from './protocol.ts';

const MAX_SLOWMODE_SECONDS = 60;

/** `on` is true, `off` is false, anything else is a mistake (null). */
export function parseOnOff(value: string | undefined): boolean | null {
  const flag = value?.toLowerCase();
  return flag === 'on' ? true : flag === 'off' ? false : null;
}

export function parseSlowmodeSeconds(value: string | undefined): number | null {
  const seconds = parseInt(value || '0', 10);
  return seconds >= 0 && seconds <= MAX_SLOWMODE_SECONDS ? seconds : null;
}

export function freezeRoomChat(on: boolean): void {
  setState('network.chatFrozen', on);
  broadcast({ type: on ? MSG.CHAT_FREEZE : MSG.CHAT_UNFREEZE });
  bus.emit('chat:system-message', on ? t('chat.cmd_frozen') : t('chat.cmd_unfrozen'));
}

export function muteRoomPeer(target: { peerId: string; label: string }, on: boolean): void {
  const muted = new Set(getState('network.mutedPeers'));
  if (on) muted.add(target.peerId);
  else muted.delete(target.peerId);
  setState('network.mutedPeers', muted);
  broadcast({
    type: on ? MSG.CHAT_MUTE : MSG.CHAT_UNMUTE,
    targetId: target.peerId,
    targetLabel: target.label,
  });
  bus.emit(
    'chat:system-message',
    t(on ? 'chat.cmd_muted' : 'chat.cmd_unmuted', { name: target.label }),
  );
}

export function clearRoomChat(): void {
  broadcast({ type: MSG.CHAT_CLEAR });
  bus.emit('chat:clear-all');
}

export function filterRoomChat(on: boolean): void {
  setState('network.filterEnabled', on);
  broadcast({ type: MSG.CHAT_FILTER, on });
  bus.emit('chat:system-message', on ? t('chat.cmd_filter_on') : t('chat.cmd_filter_off'));
}

export function slowRoomChat(seconds: number): void {
  setState('network.slowmodeSeconds', seconds);
  broadcast({ type: MSG.CHAT_SLOWMODE, seconds });
  bus.emit(
    'chat:system-message',
    seconds > 0 ? t('chat.cmd_slowmode_on', { sec: seconds }) : t('chat.cmd_slowmode_off'),
  );
}

/** Takes the room notice down for everyone. Its close button hides it here only. */
export function takeRoomNoticeDown(): void {
  broadcast({ type: MSG.CHAT_NOTICE_CLEAR });
  bus.emit('chat:room-notice-withdrawn');
}

export function publishRoomNotice(senderLabel: string, text: string): void {
  const notice = { type: MSG.CHAT_NOTICE, senderLabel, text, ts: Date.now(), attention: true };
  rememberPinnedNotice(notice);
  broadcast(notice);
  bus.emit('chat:notice-message', senderLabel, text, notice.ts);
  playAnnouncementSound();
}
