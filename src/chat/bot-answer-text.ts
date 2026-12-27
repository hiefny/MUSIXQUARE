import { readBotAnswer, type BotAnswerCode } from '../../cloudflare/pro-bot-answers.ts';
import { getDisplayedLanguage, t } from '../i18n/index.ts';
import type { I18nKey } from '../i18n/index.ts';

/** The app's own text for each answer BOT gives itself. */
const ANSWER_KEYS: Readonly<Record<BotAnswerCode, I18nKey>> = {
  not_run: 'chat.bot_not_run',
  no_results: 'chat.bot_no_results',
  media_permission: 'toast.media_management_required',
  playback_permission: 'toast.playback_control_required',
  playlist_full: 'playlist.queue_full',
  no_tracks: 'toast.no_tracks',
  nothing_playing: 'player.no_media',
  list_ended: 'toast.playlist_ended',
  remove_by_number: 'chat.bot_remove_by_number',
  clear_hint: 'chat.bot_clear_hint',
  track_missing: 'chat.bot_track_missing',
  track_missing_in_playlist: 'chat.bot_track_missing',
  playlist_missing: 'chat.bot_playlist_missing',
  removed: 'toast.deleted_tracks',
  cleared: 'chat.bot_cleared',
  list_empty: 'chat.bot_list_empty',
  playing: 'chat.bot_playing',
  playing_track: 'chat.bot_playing_track',
  playing_track_in_playlist: 'chat.bot_playing_track',
  playing_item: 'chat.bot_playing',
  paused: 'chat.bot_paused',
  next: 'chat.bot_next',
  shuffle_on: 'playlist.shuffle_on',
  shuffle_off: 'playlist.shuffle_off',
  repeat_all: 'playlist.repeat_all',
  repeat_one: 'playlist.repeat_one',
  repeat_off: 'playlist.repeat_off',
  treble_on: 'toast.virtual_treble_on',
  treble_off: 'toast.virtual_treble_off',
};

/**
 * A BOT answer for this device. The Workers write their own answers in Korean or
 * English; here they get the app language. What the model wrote stays as it is.
 */
export function localizeBotAnswer(text: string): string {
  const answer = readBotAnswer(text);
  if (!answer || answer.language === getDisplayedLanguage()) return text;
  return answer.parts
    .map(({ code, number }) => t(ANSWER_KEYS[code], { count: number, number }))
    .join('\n');
}
