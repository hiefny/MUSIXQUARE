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
import { chatMuteFrame, setPersonChatMuted } from '../network/chat-mutes.ts';
import { broadcast, safeSend } from '../network/peer-state.ts';
import { playAnnouncementSound } from '../audio/ui-sounds.ts';
import { isolateBidi } from '../i18n/bidi.ts';
import { t } from '../i18n/index.ts';
import type { DataConnection, ProtocolMsg } from '../types/index.ts';
import { rememberPinnedNotice } from './protocol.ts';

/**
 * WELCOME brings the rules of the chat, and broadcasts leave a device out until
 * it has entered. Tell it what changed in between, as everybody else heard it.
 */
export function catchUpRoomChatRules(conn: DataConnection, welcomed: ProtocolMsg<'welcome'>): void {
  const frozen = getState('network.chatFrozen');
  const seconds = getState('network.slowmodeSeconds');
  const on = getState('network.filterEnabled');
  if (frozen !== welcomed.chatFrozen) {
    safeSend(conn, { type: frozen ? MSG.CHAT_FREEZE : MSG.CHAT_UNFREEZE });
  }
  if (seconds !== welcomed.slowmodeSeconds) safeSend(conn, { type: MSG.CHAT_SLOWMODE, seconds });
  if (on !== welcomed.filterEnabled) safeSend(conn, { type: MSG.CHAT_FILTER, on });
}

export function freezeRoomChat(on: boolean): void {
  setState('network.chatFrozen', on);
  broadcast({ type: on ? MSG.CHAT_FREEZE : MSG.CHAT_UNFREEZE });
  bus.emit('chat:system-message', on ? t('chat.cmd_frozen') : t('chat.cmd_unfrozen'));
}

/** `target` is any device of the person. All of them are muted or unmuted. */
export function muteRoomPeer(target: { peerId: string; label: string }, on: boolean): void {
  setPersonChatMuted(target.peerId, on);
  broadcast(chatMuteFrame(target.peerId, target.label, on));
  bus.emit(
    'chat:system-message',
    t(on ? 'chat.cmd_muted' : 'chat.cmd_unmuted', { name: isolateBidi(target.label) }),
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
