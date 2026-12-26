import type { LocalePluralMessages } from './plural-contract.ts';

/** English is eager because it is the immediate, no-network fallback locale. */
export const EN_PLURAL_MESSAGES = {
  'connect.administrator_list': { one: '{{count}} administrator' },
  'playlist.selected_count': { one: '{{count}} selected' },
  'playlist.slot_tracks': { one: '{{count}} track' },
  'playlist.move_title': { one: 'Move {{count}} track' },
  'connect.device_list': { one: '{{count}} connected device' },
  'demo.session_body_connected': {
    one: '{{count}} device is connected right now.\nSet a role for this device.',
  },
  'chat.cmd_slowmode_on': { one: 'Slow mode: {{sec}} second between messages' },
  'chat.cmd_slowmode_wait': { one: 'Wait {{sec}} second before sending' },
  'chat.tracks_added': { one: '{{name}} added {{count}} track' },
  'chat.tracks_added_named': {
    one: '{{name}} added {{count}} track, including {{title}}',
  },
  'chat.peers_connected': { one: '{{count}} person joined' },
  'chat.peers_disconnected': { one: '{{count}} person left' },
  'toast.devices_disconnected': { one: '{{count}} device disconnected' },
  'toast.added_tracks': { one: '{{count}} track added' },
  'toast.deleted_tracks': { one: 'Deleted {{count}} track' },
  'toast.copied_tracks': { one: 'Copied {{count}} track' },
  'toast.moved_tracks': { one: 'Moved {{count}} track' },
  'toast.unsupported_files_excluded': { one: 'Unsupported file skipped: {{count}}' },
  'dialog.file_drop.message': { one: 'Add {{count}} file?' },
  'dialog.file_drop.unsupported_notice': {
    one: "{{count}} unsupported file won't be added.",
  },
  'dialog.return_home_uploads': { one: '{{count}} track still uploading will be cancelled.' },
  'pro.join_rate_limited': {
    one: 'Too many join attempts\nTry again in {{count}} minute',
  },
  'dialog.room_password_rate_limited': {
    one: 'You entered the wrong password too many times\nTry again in {{count}} minute',
  },
} satisfies LocalePluralMessages;
