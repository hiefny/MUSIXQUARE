import type { I18nKey } from './ko.ts';

export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

export const PLURAL_PARAM_BY_KEY = {
  'playlist.selected_count': 'count',
  'playlist.slot_tracks': 'count',
  'playlist.move_title': 'count',
  'connect.device_list': 'count',
  'connect.administrator_list': 'count',
  'demo.session_body_connected': 'count',
  'chat.cmd_slowmode_on': 'sec',
  'chat.cmd_slowmode_wait': 'sec',
  'chat.tracks_added': 'count',
  'chat.tracks_added_named': 'count',
  'chat.peers_connected': 'count',
  'chat.peers_disconnected': 'count',
  'toast.devices_disconnected': 'count',
  'toast.added_tracks': 'count',
  'toast.deleted_tracks': 'count',
  'toast.copied_tracks': 'count',
  'toast.moved_tracks': 'count',
  'dialog.file_drop.message': 'count',
  'dialog.file_drop.supported_message': 'count',
  'dialog.files_not_added.title': 'count',
  'dialog.return_home_uploads': 'count',
  'pro.join_rate_limited': 'count',
  'dialog.room_password_rate_limited': 'count',
  'account.stats_hours_minutes_value': 'hours',
} as const satisfies Partial<Record<I18nKey, string>>;

export type PluralI18nKey = keyof typeof PLURAL_PARAM_BY_KEY;
type PluralForms = Partial<Record<PluralCategory, string>>;
export type LocalePluralMessages = Partial<Record<PluralI18nKey, PluralForms>>;
