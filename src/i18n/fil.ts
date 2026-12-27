/**
 * MUSIXQUARE — Mga Salin sa Filipino
 *
 * Dapat nitong saklawin ang bawat key na tinukoy sa ko.ts.
 * Tinitiyak ng TypeScript ang pagkakumpleto sa pamamagitan ng Record<I18nKey, string>.
 */

import type { I18nKey } from './ko.ts';

const fil: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Gawing iisang naka-sync na wireless audio system ang mga phone, tablet, at computer. Mag-play ng musika, YouTube, at system audio nang magkakasama sa browser nang walang kailangang i-install.',
  'app.start_failed': 'Hindi masimulan ang app',
  'app.start_failed_hint': 'Suriin ang koneksyon mo sa internet at subukan muli.',
  'app.javascript_title': 'I-on ang JavaScript',
  'app.javascript_required':
    'Kailangan ng MUSIXQUARE ang JavaScript. I-on ang JavaScript sa mga setting ng browser mo at subukan muli.',

  // ─── Pangkalahatan ───────────────────────────────────────────────
  'common.ok': 'OK',
  'common.cancel': 'Kanselahin',
  'common.delete': 'Burahin',
  'common.close': 'Isara',
  'common.skip_to_content': 'Lumaktaw patungo sa content',
  'common.skip_to_chat': 'Lumaktaw patungo sa chat',
  'common.skip_to_settings': 'Lumaktaw patungo sa mga setting',
  'common.reset': 'I-reset',
  'common.clear_input': 'Burahin ang inilagay',
  'common.refresh': 'I-refresh',
  'common.retry': 'Subukan muli',
  'common.later': 'Mamaya',
  'common.next': 'Susunod',
  'common.start': 'Magsimula',
  'common.info': 'Impormasyon',
  'common.stay': 'Manatili',
  'common.leave': 'Umalis',
  'common.stop': 'Ihinto',
  'common.pause': 'I-pause',
  'setup.carousel_pause': 'I-pause ang awtomatikong paglipat ng slide',
  'setup.carousel_dot_aria': 'Slide {{current}} ng {{total}}',
  'common.message': 'Mensahe',
  'common.mix': 'Mix',
  'common.wait': 'Pakihintay...',
  'common.guest': 'Bisita',
  'common.help': 'Tulong',
  'common.increase': 'Dagdagan',
  'common.decrease': 'Bawasan',
  'common.done': 'Tapos na',
  'common.sync': 'I-sync',
  'common.on': 'Naka-on',
  'common.off': 'Naka-off',

  'screensaver.back': 'Bumalik sa MUSIXQUARE',
  'screensaver.turn_on': 'I-on ang screensaver',
  'screensaver.name': 'Screensaver',

  // ─── Account ─────────────────────────────────────────────────────
  'account.login_title': 'Mag-sign in',
  'account.login_cancelled': 'Kinansela ang pag-sign in',
  'account.login_failed': 'Hindi makapag-sign in\nPakisubukan muli',
  'account.login_popup_blocked':
    'Hinarangan ng browser mo ang window sa pag-sign in\nPayagan ang mga pop-up, saka subukan muli',
  'account.session_ended': 'Natapos na ang pag-sign in mo\nMag-sign in ulit',
  'account.welcome_back': 'Maligayang pagbabalik\n{{name}}',
  'account.login_message':
    'Mag-sign in gamit ang Google para magamit ang parehong palayaw sa iba’t ibang kuwarto. Maaari kang magpatuloy nang hindi nagsa-sign in.',
  'account.login_message_nickname': 'Mag-sign in gamit ang Google para palitan ang iyong palayaw.',
  'account.google_continue': 'Magpatuloy sa Google',
  'account.terms': 'Mga Tuntunin',
  'account.privacy': 'Patakaran sa Privacy',
  'account.unavailable':
    'Pansamantalang hindi available ang pag-sign in. Maaari kang magpatuloy nang wala ito.',
  'account.still_unavailable': 'Hindi pa rin available ang pag-sign in\nPakisubukan muli mamaya',
  'account.account_title': 'Account',
  'account.stats_sessions_label': 'Mga sinalihang session',
  'account.stats_listening_label': 'Oras ng pakikinig',
  'account.stats_tracks_label': 'Na-play na media',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} seg',
  'account.stats_minutes_value': '{{minutes}} min',
  'account.stats_hours_minutes_value': '{{hours}} oras {{minutes}} min',
  'account.change_nickname': 'Palitan ang palayaw',
  'account.logout': 'Mag-sign out',
  'account.delete_account': 'I-delete ang account',
  'account.nickname_title': 'Magtakda ng palayaw',
  'account.nickname_message': 'Piliin ang palayaw na gagamitin mo sa MUSIXQUARE.',
  'account.nickname_placeholder': 'Palayaw',
  'account.nickname_hint': 'Gumamit ng hanggang 12 character',
  'account.nickname_required': 'Maglagay ng palayaw',
  'account.nickname_whitespace':
    'Hindi maaaring magkaroon ng espasyo o hindi nakikitang character ang palayaw',
  'account.nickname_taken': 'Ginagamit na ang palayaw na iyon',
  'account.nickname_saved': 'Ang bago mong palayaw ay {{name}}',
  'account.action_failed': 'Hindi ma-update ang account mo\nPakisubukan muli',
  'account.logout_failed': 'Hindi makapag-sign out\nPakisubukan muli',
  'account.delete_confirm_title': 'I-delete ang account mo?',
  'account.delete_confirm_message':
    'Made-delete ang palayaw mo, mga session sa pag-sign in, istatistika ng pakikinig, at mga pahintulot sa kuwarto na naka-link sa account. Kung may-ari ka ng PRO room, agad itong magsasara para sa lahat at hindi mo ito mabubuksan muli nang mag-isa. Ang content na ibinahagi sa isang kuwarto ay sumusunod sa patakaran sa pagpapanatili ng kuwartong iyon.',
  'account.deleting': 'Dine-delete na ang account mo',
  'account.delete_pending':
    'Dine-delete na ang account mo\nLigtas na nililinis ang mga pahintulot sa PRO at awtomatikong matatapos ang pag-delete',
  'account.deleted': 'Na-delete na ang account mo',
  'account.delete_failed':
    'Hindi makumpirma kung na-delete ang account mo\nBuksan muli ang window ng account maya-maya para tingnan',
  'common.previous': 'Nakaraang slide',
  'common.next_desc': 'Susunod na slide',
  'common.volume_percent': 'Volume: {{val}}%',
  'common.youtube_device_volume':
    'Gamitin ang mga volume button ng device para ayusin ang volume ng YouTube',
  'common.muted': 'Naka-mute',
  'common.original': 'Orihinal',
  'common.left': 'Kaliwa',
  'common.right': 'Kanan',
  'common.woofer': 'Woofer',
  'common.revoke': 'Bawiin',
  'common.system': 'System',
  'common.unknown': 'Hindi kilala',
  'common.youtube_video': 'Video sa YouTube',
  'common.peer': 'Kalahok',

  // ─── Navigation ──────────────────────────────────────────────────
  'nav.home': 'Home',
  'nav.home_new_chat': 'Home, may bagong mensahe sa chat',
  'nav.playlist': 'Playlist',
  'nav.settings': 'Mga Setting',
  'nav.help': 'Tulong',
  'nav.connect': 'Kumonekta',
  'nav.main_menu': 'Pangunahing menu',
  'nav.playlist_compact': 'Playlist',
  'nav.connect_compact': 'Kumonekta',
  'nav.settings_compact': 'Setting',
  'nav.go_home': 'Pumunta sa Home',

  // ─── Player ──────────────────────────────────────────────────────
  'player.no_media': 'Walang media na nagpe-play',
  'player.select_file_hint': 'Pumili ng file o tingnan ang playlist',
  'player.wait_for_media_hint': 'Sabay-sabay ang play ng sisimulang media',
  'player.visualizer': 'Visualizer ng audio',
  'player.seek': 'Posisyon ng playback',
  'player.seek_unavailable_system_audio':
    'Hindi mababago ang posisyon ng playback habang ibinabahagi ang system audio',
  'player.live': 'Live',
  'player.go_live': 'Pumunta sa live',
  'player.volume': 'Volume',
  'player.toggle_mute': 'I-mute',
  'player.fullscreen': 'Full screen',
  'player.prev_track': 'Nakaraang track',
  'player.next_track': 'Susunod na track',
  'player.play_aria': 'I-play',
  'player.repeat_off_aria': 'Naka-off ang repeat',
  'player.repeat_all_aria': 'Pag-repeat sa lahat ng track',
  'player.repeat_one_aria': 'Pag-repeat sa kasalukuyang track',
  'player.syncing_aria': 'Sini-sync',
  'player.playback_control_required_tip': 'Kailangan ang pahintulot na kontrolin ang pag-play',
  'player.media_management_required_tip': 'Kailangan ang pahintulot na mamahala ng media',
  'player.not_ready_tip': 'Hindi pa handa',
  'player.track_unplayable_tip': 'Hindi ma-play ang track na ito',
  'player.volume_locked_tip':
    'I-off ang pag-sync ng mga setting para ang device na ito lang ang mabago',
  'player.playback_control_checking_tip': 'Sinusuri ang pahintulot na kontrolin ang pag-play',
  'player.media_management_checking_tip': 'Sinusuri ang pahintulot na mamahala ng media',
  'player.admin_permission_checking_tip': 'Sinusuri ang pahintulot ng administrator',
  'player.shuffle_mode': 'Shuffle',
  'player.sync_compact': 'I-sync',
  'player.sync_aria': 'I-sync',
  'player.syncing_compact': 'Sync…',
  'player.play_media': 'Mag-play ng media',
  'player.play_media_compact': 'Media',
  'player.play_media_action': 'Mag-play ng media',
  'player.add_media': 'Magdagdag ng media',
  'player.play_start': 'Idagdag sa playlist',
  'player.select_media': 'Pumili ng media na ipe-play',
  'player.play_together': 'Sabay-sabay na I-play',
  'player.play_speakers': 'Gamitin bilang Speaker',
  'player.auto_sync_label': 'Auto (ms)',
  'player.manual_sync_label': 'Manu-manong pag-sync (ms)',
  'player.manual_sync_hint': 'Pindutin ang + kung huli ang tunog ng device na ito, o - kung nauuna',

  // ─── Playlist ────────────────────────────────────────────────────
  'playlist.jump_to_current': 'Pumunta sa track na kasalukuyang nagpe-play',
  'playlist.item_tracks_aria': 'Mga track sa {{title}}',
  'playlist.reorder_handle': 'Ilipat ang {{title}}, posisyon {{position}}',
  'playlist.move_up': 'Ilipat pataas',
  'playlist.move_down': 'Ilipat pababa',
  'playlist.reorder_position': '{{title}}, posisyon {{position}} sa {{total}}',
  'playlist.reorder_lifted':
    'Nakuha. {{title}}, posisyon {{position}} sa {{total}}. Ilipat gamit ang mga arrow key o ang mga button na Ilipat pataas at Ilipat pababa, saka pindutin ulit ang hawakan para ibaba.',
  'playlist.reorder_dropped': 'Naibaba. {{title}}, posisyon {{position}} sa {{total}}',
  'playlist.reorder_cancelled':
    'Kinansela ang pag-aayos muli. {{title}}, posisyon {{position}} sa {{total}}',
  'playlist.reorder_failed': 'Hindi mailipat ang track',
  'playlist.repeat_all': 'Naka-on ang pag-repeat sa lahat ng track',
  'playlist.repeat_one': 'Naka-on ang pag-repeat sa kasalukuyang track',
  'playlist.repeat_off': 'Naka-off ang repeat',
  'playlist.shuffle_on': 'Naka-on ang shuffle',
  'playlist.shuffle_off': 'Naka-off ang shuffle',
  'playlist.empty_hint': 'Wala pang media',
  'playlist.loading_info': 'Nilo-load ang impormasyon ng track...',
  'playlist.sub_load_failed': 'Hindi ma-load ang impormasyon ng video. Pindutin para subukan muli',
  'playlist.select_track': 'Piliin ang {{title}}',
  'playlist.select_mode_hint': 'Piliin ang track na ito at pumasok sa mode ng pagpili',
  'playlist.deselect_all': 'Alisin sa pagpili ang lahat',
  'playlist.select_all': 'Piliin lahat',
  'playlist.selected_count': '{{count}} pinili',
  'playlist.slots_title': 'Maraming playlist',
  'playlist.slots_subtitle':
    'Puwede kang gumamit ng ilang playlist para mabilis na makalipat sa ibang set ng track.',
  'playlist.slot_tracks': '{{count}} track',
  'playlist.move_title': 'Ilipat ang {{count}} track',
  'playlist.copy_action': 'Kopyahin',
  'playlist.move_action': 'Ilipat',
  'playlist.video_fallback': 'Nilo-load...',
  'playlist.track_fallback': 'Track {{idx}}',
  'playlist.video_number': 'Video {{idx}}',
  'playlist.deferred_load_hint': 'I-play para i-load ang buong listahan ng track',
  'playlist.host_answer_pending':
    'Hinihintay ang tugon ng host device\nMaaaring mahuli ang epekto ng hiling mo',
  'playlist.queue_full': 'Puno na ang playlist',
  'playlist.mutation_retry': 'Nagbago ang playlist\nPakisubukan muli',
  'transfer.host_busy': 'May ibang file na pinoproseso ang host\nSubukan muli maya-maya',

  // ─── Gampanin ────────────────────────────────────────────────────
  'role.center_placement': 'Ilagay ang device sa gitna',
  'role.left_placement': 'Ilagay ang device sa kaliwa',
  'role.right_placement': 'Ilagay ang device sa kanan',
  'role.subwoofer_placement': 'Ilagay ang device kung saan magandang kumakalat ang bass',

  // ─── Mga Setting ─────────────────────────────────────────────────
  'settings.theme': 'Tema',
  'settings.ui_sounds': 'Mga Tunog ng UI',
  'settings.sync_settings': 'Pag-sync ng mga setting',
  'settings.sync_settings_desc':
    'Sini-sync ng mga device na naka-on ito ang kanilang volume at mga audio effect.',
  'settings.audio_locked_desc':
    'I-off ang pag-sync ng mga setting para ang device na ito lang ang mabago.',
  'settings.audio_lock_checking_desc': 'Sinusuri ang pahintulot ng administrator.',
  'settings.virtual_effects_title': 'Mga virtual na effect',
  'settings.virtual_effects_desc':
    'Maglagay ng mga synthesized effect sa audio. Maaari itong magdulot ng matinding distortion.',
  'settings.virtual_effect_bass': 'Bass',
  'settings.virtual_effect_treble': 'Treble',
  'settings.virtual_effect_surround': 'Surround',
  'settings.language_desc': 'Pumili ng wika o sundin ang wika ng system mo.',
  'settings.theme_desc': 'Pumili ng maliwanag o madilim na tema.',
  'player.visualizer_mode_hint': 'Piliin kung paano ipapakita ang tunog.',
  'player.visualizer_help':
    'Pindutin ang visualizer ng audio sa Home para magpalit sa pagitan ng pabilog at spectrum.',
  'settings.ui_sounds_desc':
    'I-on o i-off ang mga tunog ng notification, pagsali, pag-alis, at pagpindot.',
  'settings.reverb_desc': 'Ayusin ang reverb at resonance ng tunog.',
  'settings.eq_desc': 'Ayusin ang tono ng tunog. Gamitin ito kasama ng volume control.',
  'settings.surround_desc': 'Dagdagan ang separation para sa mas nakapalibot na tunog.',
  'settings.bass_desc': 'Lumikha ng mababang frequency para sa mas malakas na impact.',
  'settings.exciter_desc': 'Lumikha ng napakataas na frequency para sa mas malinaw na tunog.',
  'settings.role_center_desc':
    'Gumaganap ang device na ito bilang gitnang speaker.\nIlagay ito sa gitna.',
  'settings.role_left_desc':
    'Gumaganap ang device na ito bilang kaliwang speaker.\nIlagay ito sa kaliwa.',
  'settings.role_right_desc':
    'Gumaganap ang device na ito bilang kanang speaker.\nIlagay ito sa kanan.',
  'settings.role_subwoofer_desc':
    'Gumaganap ang device na ito bilang subwoofer.\nIlagay ito kung saan magandang kumakalat ang bass.',
  'settings.dark': 'Madilim',
  'settings.light': 'Maliwanag',
  'player.visualizer_circular': 'Pabilog',
  'player.visualizer_spectrum': 'Spectrum',
  'settings.language': 'Wika · Language',
  'settings.language_select': 'Piliin',
  'settings.language_system': 'System',
  'settings.language_dialog_title': 'Pumili ng Wika',
  'settings.help_translate': 'Tumulong sa pagsasalin',
  'settings.language_select_aria': 'Buksan ang listahan ng wika',
  'settings.language_manual_aria': 'Piliin ang wika nang manu-mano',
  'settings.language_system_aria': 'Gamitin ang wika ng system',
  'settings.advanced_audio': 'Advanced na audio',
  'settings.spatial_audio': 'Spatial na audio',
  'settings.reverb_title': 'Reverb',
  'settings.rvb_studio': 'Studio',
  'settings.rvb_arena': 'Arena',
  'settings.rvb_advanced': 'Advanced',
  'settings.rvb_off': 'Naka-off',
  'settings.reverb_mix': 'Mix ng reverb',
  'settings.reverb_decay': 'Decay ng reverb',
  'settings.reverb_predelay': 'Pre-delay ng reverb',
  'settings.reverb_lowcut': 'High-pass ng reverb',
  'settings.reverb_highcut': 'Low-pass ng reverb',
  'settings.decay_time': 'Tagal ng decay',
  'settings.predelay': 'Pre-delay',

  'settings.eq_title': 'Equalizer',
  'settings.eq_band_aria': 'Equalizer {{freq}}',
  'settings.eq_bright': 'Malinaw',
  'settings.eq_warm': 'Mainit',
  'settings.eq_advanced': 'Advanced',
  'settings.eq_off': 'Naka-off',
  'settings.lowpass': 'Low-pass',
  'settings.highpass': 'High-pass',
  'settings.surround_title': 'Virtual Surround',
  'settings.bass_title': 'Virtual Bass',
  'settings.exciter_title': 'Virtual Treble',
  'settings.subwoofer_adjust': 'Subwoofer Cutoff',
  'settings.subwoofer_cutoff': 'Subwoofer Cutoff Frequency',
  'settings.default_0pct': 'Default na 0%',
  'settings.default_01s': 'Default na 0.1s',
  'settings.default_20khz': 'Default na 20.0kHz',
  'settings.default_20hz': 'Default na 20Hz',
  'settings.default_120hz': 'Default na 120Hz',
  'settings.default_5s': 'Default na 5.0s',
  'settings.invite_code': 'Code ng imbitasyon',
  'settings.leave_session': 'Umalis sa Session',
  'connect.rename_reserved': 'Nakalaan ang palayaw na ito',
  'connect.rename_profanity': 'May natukoy na hindi angkop na salita',
  'settings.invite_share': 'Mag-imbita at Magbahagi',
  'settings.subtab.general': 'General',
  'settings.subtab.audio': 'Audio',
  'settings.subtab.connect': 'Kumonekta',
  'settings.subtab.help': 'Tulong',

  // ─── Koneksyon ───────────────────────────────────────────────────
  'connect.qr_title': 'Mag-imbita gamit ang QR o Link',
  'connect.invite_qr_aria': 'QR code ng imbitasyon',
  'connect.device_list': '{{count}} Nakakonektang Device',
  'connect.administrator_list': '{{count}} Administrator',
  'connect.room_owner_role': 'May-ari ng kuwarto',
  'connect.administrator_role': 'Administrator',
  'connect.administrator_offline': 'Offline',
  'connect.administrator_settings_aria':
    'I-edit ang mga pahintulot ng administrator para kay {{name}}',
  'connect.administrator_revoke_aria': 'Bawiin ang mga pahintulot ng administrator kay {{name}}',
  'connect.administrator_grant_aria': 'Bigyan si {{name}} ng mga pahintulot ng administrator',
  'connect.kick_member_aria': 'Alisin si {{name}}',
  'connect.kick_device_aria': 'Alisin ang {{name}}',
  'connect.administrator_revoke_title': 'Bawiin ang mga pahintulot ng administrator kay {{name}}?',
  'connect.administrator_revoke_message': 'Hindi siya maaalis sa kuwarto.',
  'connect.permissions_title': 'Mga pahintulot ni {{name}}',
  'connect.permission_media_add': 'Pamahalaan ang media',
  'connect.permission_playback_control': 'Kontrol sa pag-play',
  'connect.permission_members_kick': 'Mag-alis ng mga miyembro',
  'connect.permission_chat_notice': 'Mag-post ng mga abiso sa chat',
  'connect.permission_inherited': 'Kasama',
  'connect.kick_member_message': 'Alisin ang lahat ng device na nakakonekta bilang {{name}}?',
  'connect.device_toggle': 'Mga nakakonektang device ni {{name}}',
  'connect.device_label': 'Device na {{platform}} ({{code}})',
  'connect.device_label_other': 'Ibang device ({{code}})',
  'connect.current_device': 'Kasalukuyang device',
  'connect.no_session': 'Magsimula muna ng session',
  'connect.generating_qr': 'Ginagawa ang QR code...',
  'connect.qr_load_failed': 'Hindi ma-load ang QR code',
  'connect.kick_title': 'Alisin ang device',
  'connect.kick_member_title': 'Alisin ang kalahok',
  'connect.kick_message': 'Alisin ang {{name}} sa session?',
  'connect.kick_yes': 'Alisin',
  'connect.kick_no': 'Hindi',
  'connect.kicked_title': 'Inalis',
  'connect.kicked_message': 'Inalis ka sa kuwartong ito ng host o ng isang administrator.',
  'connect.copy_invite_link': 'Kopyahin ang link',
  'connect.link_copied': 'Nakopya ang link ng imbitasyon',
  'connect.code_copied': 'Nakopya ang code ng imbitasyon',
  'connect.room_password_title': 'Password ng kuwarto',
  'connect.room_password_on': 'Nailapat ang password',
  'connect.room_password_show': 'Ipakita ang password',
  'connect.room_password_hide': 'Itago ang password',
  'connect.room_password_copied': 'Nakopya ang password ng kuwarto',
  'connect.room_password_invalid': 'Maglagay ng 8 digit',
  'connect.room_password_disabled': 'Hindi na kailangan ng mga kalahok ang password ng kuwarto',
  'connect.room_password_apply_pending':
    'Malalapat ang bagong password kapag bumalik na ang koneksyon',
  'connect.change_not_saved': 'Nagbago ang mga setting ng kuwarto, kaya walang na-save',
  'connect.pin_enabled_removed_message':
    'Nagtakda ang host ng password para sa kuwarto. Ilagay ito para makasali ulit.',
  'connect.pin_changed_removed_message':
    'Pinalitan ng host ang password ng kuwarto. Ilagay ang bagong password para makasali ulit.',
  'connect.signaling_healthy': 'Online ang server ng kuwarto',
  'connect.signaling_expired': 'Natapos ang koneksyon sa kuwarto',
  'connect.signaling_expired_detail':
    'Lumipas na ang oras para muling kumonekta sa kuwartong ito.\nMagpapatuloy ang kasalukuyang playback. Kapag sumali ka muli, madidiskonekta ka sa kasalukuyang session at hihinto ang playback.',
  'connect.signaling_rejoin': 'Sumali muli',
  'connect.signaling_recovering': 'Muling kumokonekta…',
  'connect.signaling_failed': 'Hindi makakonekta sa server',
  'connect.signaling_recover_action': 'Kumonekta muli',
  'connect.signaling_recovery_wait': 'Sinusuri muli ang server ng kuwarto.',
  'connect.signaling_reconnecting': 'Muling kumokonekta sa server ng kuwarto · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Naibalik ang koneksyon sa server ng kuwarto.',
  'connect.signaling_exhausted':
    'Hindi tumutugon ang server ng kuwarto.\nHindi makakonekta ang mga bagong kalahok.',
  'connect.signaling_exhausted_device':
    'Hindi maabot ng device na ito ang server ng kuwarto.\nSuriin ang koneksyon mo sa internet.',
  'connect.signaling_retry': 'Subukan muli',
  'connect.signaling_restart': 'I-restart ang session',
  'connect.signaling_new_room': 'Magsimula ng bagong kuwarto',

  // ─── Pag-set up ──────────────────────────────────────────────────
  'setup.host_button': 'Gumawa ng Kuwarto',
  'setup.guest_button': 'Sumali sa Kuwarto',
  'setup.demo_button': 'Tingnan ang Gabay',
  'demo.prompt_title': 'Subukan ang MUSIXQUARE',
  'demo.prompt_message': 'Maligayang pagdating! Handa ka na ba sa mabilis na gabay sa mga feature?',
  'demo.prompt_cta': 'Simulan ang Gabay',
  'demo.prompt_later': 'Mamaya',
  'demo.try_later_toast': 'Maaari mo itong subukan anumang oras mula sa tab na Tulong',
  'demo.track_info': 'Impormasyon ng track',
  'demo.exit': 'Lumabas sa Gabay',
  'demo.credit': 'Track ng demo',
  'demo.role_title': 'Itakda ang gampanin ng device na ito',
  'demo.effects_title': 'Subukan ang mga effect',
  'demo.reverb': 'Reverb',
  'demo.bass_boost': 'Bass boost',
  'demo.treble_boost': 'Treble boost',
  'demo.surround': 'Surround',
  'demo.role_bass_short': 'Bass',
  'demo.role_center_short': 'Gitna',
  'demo.step_nav_label': 'Mga hakbang sa gabay',
  'demo.step_connect': '1. Kumonekta',
  'demo.step_role': '2. Gampanin',
  'demo.step_effects': '3. Mga effect',
  'demo.step_finish': '4. Tapusin',
  'demo.session_title': 'Kuwarto mo: {{code}}',
  'demo.session_subtitle': 'Maaari kang mag-imbita ng isa pang device anumang oras.',
  'demo.session_body_connected':
    '{{count}} device ang nakakonekta ngayon.\nMagtakda ng gampanin para sa bawat device.',
  'demo.session_body_alone':
    'Ang device na ito lang ang nakakonekta ngayon.\nMag-imbita ng isa pang device.',
  'demo.effects_step_title': 'Buuin ang premium mong tunog.',
  'demo.effects_step_subtitle':
    'Maaari mong ayusin nang detalyado ang mga effect na ito anumang oras sa Mga Setting.',
  'demo.finish_step_title': 'Handa na ang lahat!',
  'demo.finish_step_subtitle': 'Magsimula na at sabay-sabay na mag-play.',
  'demo.track_list_label': 'Listahan ng demo track',
  'demo.host_only_exit': 'Host lang ang maaaring pumindot nito',
  'demo.host_only_tip': 'Para sa host lang',
  'demo.host_ended': 'Tinapos ng host ang gabay',
  'demo.external_playback_stopped':
    'Itinigil ng gabay ang kasalukuyang pag-play ng YouTube o system audio',
  'setup.how_to_connect': 'Paano kumonekta',
  'setup.set_role': 'Itakda ang gampanin ng device na ito',
  'setup.what_sound': 'Ano ang dapat i-play ng device na ito?',
  'setup.change_later': 'Maaari mo itong ayusin anumang oras sa Mga Setting.',
  'setup.welcome_title': 'Maligayang Pagdating',
  'setup.join_session_subtitle': 'Sasali ka sa kuwarto {{code}}.',
  'setup.select_role': 'Pumili ng gampanin',
  'setup.select_role_alt': 'Pumili ng gampanin',
  'setup.greeting': 'Kumusta!',
  'setup.hello_select_role': 'Gumawa ng kuwarto o sumali sa isa.',
  'setup.enter_code': 'Ilagay ang 6-digit na code ng imbitasyon',
  'setup.enter_host_code': 'Ilagay ang code ng imbitasyon',
  'setup.enter_host_code_alt': 'I-scan ang QR code o ilagay ang code.',
  'setup.scan_qr': 'I-scan ang QR code',
  'setup.camera_permission_denied':
    'Tinanggihan ang pahintulot sa camera\nPayagan ito sa settings ng browser o ilagay ang code',
  'setup.camera_not_found': 'Walang makitang camera na magagamit\nIlagay ang code',
  'setup.camera_unavailable': 'Hindi ma-on ang camera\nIlagay ang code',
  'setup.camera_stream_stalled':
    'Hindi nagsimula ang preview ng camera\nBuksan sa browser o ilagay ang code',
  'setup.connect_devices': 'Ikonekta ang iba mo pang device para magsimula.',
  'setup.enter_code_connect': 'Code ng imbitasyon',
  'setup.last_step': 'Magsimula na tayo!',
  'setup.joining': 'Sumasali...',
  'setup.six_digit_enter': 'Ilagay ang 6-digit na numero',

  // ─── Tulong ──────────────────────────────────────────────────────
  'help.need_help': 'Kailangan ng tulong?',
  'help.install_app': 'I-install ang Web App',
  'help.local_recommended': 'Inirerekomenda ang lokal na network',
  'help.connect_all_wifi': 'Pinakamaaasahan ang mga koneksyon sa iisang network',
  'help.local_file': 'Pumili ng lokal na file',
  'help.load_local': 'Mag-load ng local file',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'Sa YouTube mode, hindi available ang mga setting ng gampanin at audio effect.',
  'help.media_synced_detail':
    'Sabay-sabay na nagpe-play ang napiling media sa lahat ng nakakonektang device.',
  'help.wifi_hotspot': 'Maaari ring ilagay ng hotspot ang lahat sa iisang network',

  // ─── Chat ────────────────────────────────────────────────────────
  'chat.title': 'Chat',
  'chat.open': 'Buksan ang chat',
  'chat.open_unread': 'Buksan ang chat, hindi pa nababasang mensahe: {{count}}',
  'chat.placeholder': "Mensahe o '/' para sa mga command...",
  'chat.input_label': 'Mensahe sa chat',
  'chat.send': 'Ipadala ang mensahe',
  'chat.start': 'Magpadala ng mensahe!',

  // ─── Mga Command sa Chat ─────────────────────────────────────────
  'chat.muted_placeholder': 'Pinaghihigpitan ang chat mo',
  'chat.cmd_frozen': 'Naka-freeze na ang chat',
  'chat.cmd_unfrozen': 'Hindi na naka-freeze ang chat',
  'chat.cmd_frozen_blocked': 'Kasalukuyang naka-freeze ang chat',
  'chat.cmd_muted': 'Hindi na makakapagpadala si {{name}} ng mensahe sa chat',
  'chat.cmd_unmuted': 'Makakapagpadala na ulit si {{name}} ng mensahe sa chat',
  'chat.cmd_clear': 'Binura na ang chat',
  'chat.cmd_filter_on': 'Naka-on ang filter ng masasamang salita',
  'chat.cmd_filter_off': 'Naka-off ang filter ng masasamang salita',
  'chat.cmd_slowmode_on': 'Slow mode: {{sec}} segundo sa pagitan ng mga mensahe',
  'chat.cmd_slowmode_off': 'Naka-off ang slow mode',
  'chat.cmd_slowmode_wait': 'Maghintay ng {{sec}} segundo bago magpadala',
  'chat.cmd_notice_prefix': 'Abiso',
  'chat.cmd_notice_off': 'Inalis na ang abiso para sa lahat',
  'chat.notice_close_title': 'Isara ang abiso',
  'chat.notice_close_message':
    'Kapag inalis mo ito para sa lahat, mawawala rin ang abiso sa screen ng iba.',
  'chat.notice_close_here': 'Sa screen ko lang',
  'chat.notice_close_everyone': 'Alisin para sa lahat',
  'chat.system_sender': 'SYSTEM',
  'chat.bot_unavailable': 'Sa mga PRO room lang available ang BOT',
  'chat.bot_processing': 'Pinoproseso ito ng BOT...',
  'chat.bot_busy': 'Ipadala ulit kapag tapos na ang kasalukuyang hiling',
  'chat.bot_completed': 'Tapos na ang hiling sa BOT',
  'chat.bot_failed': 'Hindi makumpleto ng BOT ang hiling',
  'chat.bot_no_results': 'Walang nahanap na tugmang track. Isulat ang pamagat kasama ang artist',
  'chat.bot_not_run':
    'Hindi ko isinagawa ang hiling. Subukan ang gaya ng "magdagdag ng dalawang jazz track" o "i-play ang susunod na track"',
  'chat.bot_remove_by_number':
    'Para ilang track lang ang i-delete, sabihin ang mga numero nito, halimbawa "remove track 3"',
  'chat.bot_clear_hint': 'Para i-delete ang lahat, isulat ang "clear the playlist"',
  'chat.bot_track_missing': 'Walang track na may ganoong numero sa playlist',
  'chat.bot_playlist_missing': 'Hindi available ang playlist na iyon',
  'chat.bot_cleared': 'Na-clear ang playlist. Mga na-delete na track: {{count}}',
  'chat.bot_list_empty': 'Wala nang laman ang playlist',
  'chat.bot_playing': 'Sisimulan ang pag-play',
  'chat.bot_playing_track': 'Ipe-play ang track {{number}}',
  'chat.bot_paused': 'Naka-pause na',
  'chat.bot_next': 'Lilipat sa susunod na track',
  'chat.bot_added_tracks': 'Mga track na idinagdag ng BOT: {{count}}',
  'chat.bot_added_and_playing':
    'Mga track na idinagdag ng BOT: {{count}}. Nagsimula na ang pag-play',
  'chat.bot_rate_limited':
    'Naabot ang limitasyon sa BOT. Maghintay ng {{duration}} at subukan muli',
  'chat.decode_skip_system_message': 'Hindi ma-play ang track na ito, lilipat sa susunod na track.',
  'chat.large_track_playback_system_message':
    'Napakalaki ng track na ito, kaya maaari kang makaranas ng pagkaantala habang ginagamit ito.',
  'chat.large_local_track_system_message':
    'Napakalaki ng file ng track na ito at maaaring hindi ito ma-play sa ilang device.',
  'chat.device_track_unavailable_system_message':
    'Hindi ma-play ng device na ito ang kasalukuyang track.',
  'chat.system_audio_started_system_message':
    'Nagsimula na ang pagbabahagi ng system audio. May kaunting latency ang tunog sa ibang device. Para maiwasan ang echo, hinaan hangga’t maaari ang volume ng computer na nagbabahagi.',
  'chat.system_audio_stopped_system_message':
    'Natapos na ang pagbabahagi ng system audio. Lakasan ulit ang volume ng computer na nagbahagi para magamit itong muli bilang speaker.',
  'chat.remote_upload_limited_system_message':
    'Naabot ang limitasyon sa pag-upload ng file\nMakakapakinig ang mga kalahok sa malayo kapag naghintay ang host nang hanggang isang oras at sumubok muli',
  'chat.remote_storage_quota_system_message':
    'Naabot ang limitasyon sa malayuang pagbabahagi.\nMakakapakinig ang mga kalahok sa malayo kapag naghintay ang host nang hanggang isang oras at sumubok muli.',
  'chat.remote_upload_failed_system_message':
    'Nabigo ang malayuang pag-upload ng file\nMakakapakinig ang mga kalahok sa malayo kapag na-play ulit ng host',
  'chat.remote_file_too_large_system_message':
    'Lampas sa 200 MB ang file na ito, kaya hindi ito matatanggap',
  'chat.host_background_system_message':
    'Nasa background ang host. Maaaring hindi maging stable ang kuwarto',
  'chat.host_unresponsive_system_message':
    'Hindi tumutugon ang host device. Maaaring hindi maging stable ang kuwarto',
  'chat.host_back_system_message': 'Bumalik na ang host',
  'chat.network_lost_system_message':
    'Offline ang device na ito. Suriin ang koneksyon mo sa internet',
  'chat.network_back_system_message': 'Nakakonekta na ulit sa host',
  'chat.missed_while_disconnected':
    'Hindi maipapakita ang mga mensaheng ipinadala habang nakadiskonekta ka',
  'chat.pinned_close': 'Isara ang abiso',
  'chat.cmd_whisper_from': 'Pribadong mensahe mula kay {{name}}',
  'chat.cmd_whisper_to': 'Pribadong mensahe para kay {{name}}',
  'chat.preview_whisper_from': 'Pribado · {{name}}',
  'chat.preview_whisper_to': 'Pribado kay {{name}}',
  'chat.cmd_target_not_found': 'Hindi nakita ang kalahok: {{target}}',
  'chat.cmd_no_permission': 'Wala kang pahintulot',
  'chat.not_applied': 'Hindi nakarating sa kuwarto ang kakapadala mo\nPakisubukan muli maya-maya',
  'chat.whisper_not_delivered':
    'Nadiskonekta ang kausap mo, kaya hindi naihatid ang pribadong mensahe',
  'chat.cmd_self_refused': 'Hindi mo magagamit ang command na ito sa sarili mo',
  'chat.cmd_kick_protected': 'Hindi maaaring alisin ang host at mga administrator',
  'chat.cmd_kick_protected_pro':
    'Hindi maaaring alisin ang may-ari ng kuwarto at mga administrator',
  'chat.cmd_nick_changed': 'Ang bago mong palayaw ay {{name}}',
  'chat.cmd_already_op': 'Administrator na si {{name}}',
  'chat.cmd_not_op': 'Hindi administrator si {{name}}',
  'chat.cmd_op_granted': 'Ginawang administrator si {{name}}',
  'chat.cmd_op_revoked': 'Hindi na administrator si {{name}}',
  'chat.cmd_op_pro':
    'Sa mga PRO room, ang may-ari ng kuwarto ang pumipili ng mga administrator sa tab na Kumonekta',
  'chat.cmd_help_title': 'Mga Available na Command',
  'chat.cmd_help_target_hint':
    '* Sa [kalahok], ilagay ang numero o palayaw na makikita sa /users (hal. #1)',
  'chat.cmd_unknown': 'Hindi kilalang command: /{{cmd}}',
  'chat.cmd_usage': 'Paggamit: {{usage}}',
  'chat.cmd_users_title': 'Mga Nakakonektang Kalahok',

  'chat.cmd_users_me': 'ako',

  // ─── Paggamit at paglalarawan ng command ─────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [hiling]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 segundo]',
  'chat.cmd_u_w': '/w [kalahok] [mensahe]',
  'chat.cmd_u_whisper': '/whisper [kalahok] [mensahe]',
  'chat.cmd_u_notice': '/notice [mensahe | off]',
  'chat.cmd_u_nick': '/nick [bagong pangalan]',
  'chat.cmd_u_kick': '/kick [kalahok]',
  'chat.cmd_u_op': '/op [kalahok]',
  'chat.cmd_u_deop': '/deop [kalahok]',
  'chat.cmd_u_mute': '/mute [kalahok]',
  'chat.cmd_u_unmute': '/unmute [kalahok]',
  'chat.cmd_d_help': 'Listahan ng command',
  'chat.cmd_list_aria': 'Listahan ng command',
  'chat.cmd_d_users': 'Tingnan ang mga nakakonektang kalahok',
  'chat.cmd_d_bot': 'Hilingin sa AI na pamahalaan ang playlist',
  'chat.cmd_d_clear': 'Burahin ang history ng chat para sa lahat',
  'chat.cmd_d_screensaver': 'Buksan ang screensaver',
  'chat.cmd_d_filter': 'Filter ng masasamang salita',
  'chat.cmd_d_freeze': 'I-freeze ang chat',
  'chat.cmd_d_slowmode': 'Slow mode (0\u00a0=\u00a0naka-off)',
  'chat.cmd_d_w': 'Pribadong mensahe',
  'chat.cmd_d_notice': 'Abiso',
  'chat.cmd_d_nick': 'Palitan ang palayaw (kailangang mag-sign in)',
  'chat.cmd_d_kick': 'Alisin ang kalahok',
  'chat.cmd_d_op': 'Gawing administrator',
  'chat.cmd_d_deop': 'Bawiin ang pagiging administrator',
  'chat.cmd_d_mute': 'Paghigpitan ang chat ng kalahok',
  'chat.cmd_d_unmute': 'Ibalik ang chat ng kalahok',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Impormasyon sa pag-debug ng system',
  'chat.debug_copied':
    'Nakopya ang impormasyon sa pag-debug\nIpadala ito sa developer kung may nakita kang bug',
  'chat.seek_to': 'Pumunta sa {{time}}',
  'chat.seek_past_end': 'Mas maikli sa {{time}} ang track na ito',
  'chat.copied': 'Nakopya ang chat',
  'chat.copy_hint': 'Pindutin ang Enter para kopyahin ang mensaheng ito',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Ilagay ang link sa YouTube',
  'youtube.enter_source': 'Link sa YouTube o hahanapin',
  'youtube.enter_link_prompt': 'Maglagay ng link sa YouTube o ng hahanapin',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Sabay-sabay na manood sa YouTube',
  'youtube.ready': 'Handa na ang YouTube!\nPindutin ang I-play',
  'youtube.thumbnail': 'Thumbnail ng preview sa YouTube',
  'youtube.load_fail': 'Hindi ma-load ang YouTube\nSuriin ang koneksyon mo sa internet',
  'youtube.video_unavailable': 'Hindi available ang video, lilipat sa susunod na track',
  'youtube.device_unavailable': 'Hindi ma-play ng device na ito ang video na ito',
  'youtube.device_unavailable_next':
    'Hindi ma-play ng device na ito ang video na ito\nSubukan ang susunod na track',
  'youtube.video_unplayable': 'Hindi ma-play ang video na ito',
  'youtube.load_timeout': 'Nag-timeout ang pag-load ng YouTube\nPakisubukan muli',
  'youtube.invalid_link': 'Hindi valid ang link sa YouTube',
  'youtube.effects_disabled':
    'Sabay-sabay na manood sa YouTube\nNaka-off ang mga advanced na audio effect',
  'youtube.enter_link_placeholder': 'Maglagay ng link ng video o playlist',
  'youtube.enter_source_toast': 'Maglagay ng link sa YouTube o ng hahanapin',
  'youtube.fetching_info': 'Nilo-load ang impormasyon ng video...',
  'youtube.fetch_failed': 'Hindi ma-load ang impormasyon ng video',
  'youtube.link_refused':
    'Hindi maidaragdag ang link na ito\nMaaaring pribado, binura, o hindi pinapayagan sa labas ng YouTube',
  'youtube.playlist_too_long':
    'Masyadong mahaba ang playlist\nHanggang 5,000 video ang puwedeng idagdag',
  'youtube.playlist_name_unknown':
    'Hindi makuha ang pangalan ng playlist, pero puwede itong idagdag',
  'youtube.playlist_refused_video_added':
    'Hindi ma-load ang playlist, ang video na ito lang ang idadagdag',
  'youtube.enter_link_toast': 'Maglagay ng link sa YouTube',
  'youtube.tap_to_play': 'I-TAP PARA I-PLAY',
  'youtube.added_to_playlist': 'Idinagdag sa playlist',
  'youtube.search_button': 'Maghanap',
  'youtube.search_prompt': 'Pindutin ang Enter o Maghanap para makakita ng mga video',
  'youtube.search_prompt_long':
    'Pindutin ang Enter o Maghanap para maghanap gamit ang unang 120 character',
  'youtube.searching': 'Naghahanap sa YouTube...',
  'youtube.search_no_results': 'Walang nakitang video',
  'youtube.search_failed': 'Hindi makapaghanap sa YouTube\nSubukan muli maya-maya',
  'youtube.search_limited':
    'Hindi available ang paghahanap ngayon\nMag-paste ng link sa YouTube para idagdag ito',
  'youtube.search_selected': 'Handa nang idagdag ang napiling video',
  'youtube.search_results': 'Mga resulta ng paghahanap sa YouTube',
  'youtube.live_sync_warning': 'Mahirap i-sync nang eksakto ang mga live stream',

  // ─── Network ─────────────────────────────────────────────────────
  'network.disconnected': 'Nadiskonekta',
  'network.cant_join': 'Hindi makita ang session.\nSuriin ang network mo.',
  'network.session_full': 'Puno na ang kuwarto',
  'network.session_full_detail':
    'Nasa maximum na 100 nakakonektang device na ang kuwartong ito, kasama ang host.',
  'network.op_granted': 'Ibinigay ang pahintulot ng administrator',
  'network.op_revoked': 'Binawi ang pahintulot ng administrator',
  'network.op_ended_by_login': 'Nag-sign in si {{name}} at hindi na siya administrator',

  // ─── Dynamic na notification ─────────────────────────────────────
  'toast.screensaver_youtube': 'Hindi magagamit ang screensaver habang nagpe-play ang YouTube',
  'toast.device_disconnected': 'Nadiskonekta: {{name}}',
  'toast.devices_disconnected': '{{count}} device ang nadiskonekta',
  'toast.device_conn_error': 'May error sa koneksyon: {{name}}',
  'toast.device_kicked': 'Inalis si {{name}}',
  'toast.physical_device_kicked': 'Inalis ang {{name}}',
  'toast.already_left_room': 'Nakaalis na si {{name}} sa kuwarto',
  'toast.administrator_already_revoked': 'Nabawi na ang pahintulot ng administrator',
  'toast.remote_decode_device_wait':
    'Hindi na-play ng isang device ang track na ito\nNagpapatuloy ang pag-play sa lahat ng iba pang device',
  'toast.added_tracks': '{{count}} track ang idinagdag',
  'toast.tracks_left_out_full': 'Hindi naidagdag dahil puno na ang playlist: {{count}}',
  'toast.deleted_tracks': '{{count}} track ang na-delete',
  'toast.copied_tracks': '{{count}} track ang nakopya',
  'toast.moved_tracks': '{{count}} track ang nailipat',
  'toast.preparing': 'Inihahanda: {{name}}',
  'toast.file_save_error': 'Hindi ma-save ang file: {{name}}',
  'toast.preparing_next': 'Inihahanda ang susunod na track... ({{name}})',
  'toast.file_read_error': 'Hindi mabasa ang file: {{name}}',
  'toast.host_ended_connection': 'Tinapos ng host ang koneksyon',
  'toast.host_background_blocked':
    'Nasa background ang host device\nGagana ulit ang kontrol kapag binuksan ng host ang app',
  'toast.host_demo_blocked': 'Pinapatakbo ng host ang gabay\nPakisubukan muli kapag tapos na ito',
  'toast.host_unresponsive_chat': 'Hindi maipadala ang mensahe\nHindi tumutugon ang host device',
  'toast.host_unresponsive_blocked': 'Hindi maipadala ang hiling\nHindi tumutugon ang host device',
  'toast.host_audio_stopped':
    'Nakahinto ang audio sa host device\nMagsisimula ang pag-play kapag ibinalik ng host ang audio',
  'toast.offline_chat': 'Hindi maipadala ang mensahe\nSuriin ang koneksyon mo sa internet',
  'toast.offline_blocked': 'Hindi maipadala ang hiling\nSuriin ang koneksyon mo sa internet',
  'toast.announcement_available': 'May bagong abiso\nTingnan ang chat panel',

  // ─── Static na notification ──────────────────────────────────────
  'toast.copy_failed': 'Hindi makopya',
  'toast.email_copied': 'Nakopya ang email address!',
  'toast.settings_sync_enabled': 'Naka-on ang pag-sync ng mga setting',
  'toast.settings_sync_admin_required':
    'Naka-on ang pag-sync ng mga setting\nSa device na ito lang: i-off sa Mga Setting',
  'toast.language_load_failed': 'Hindi ma-load ang wika\nSuriin ang koneksyon mo sa internet',
  'toast.virtual_bass_on': 'Naka-on ang virtual bass',
  'toast.virtual_bass_off': 'Naka-off ang virtual bass',
  'toast.virtual_treble_on': 'Naka-on ang virtual treble',
  'toast.virtual_treble_off': 'Naka-off ang virtual treble',
  'toast.virtual_surround_on': 'Naka-on ang virtual surround',
  'toast.virtual_surround_off': 'Naka-off ang virtual surround',
  'toast.virtual_effects_off': 'Naka-off ang lahat ng virtual effect',
  'toast.media_management_required': 'Kailangan ang pahintulot na mamahala ng media',
  'toast.playback_control_required': 'Kailangan ang pahintulot na kontrolin ang pag-play',
  'toast.member_management_required': 'Kailangan ang pahintulot na mag-alis ng mga miyembro',
  'toast.chat_notice_required': 'Kailangan ang pahintulot na mag-post ng mga abiso sa chat',
  'toast.room_owner_required': 'May-ari lang ng kuwarto ang makakapagbago nito',
  'toast.media_management_checking':
    'Sinusuri ang pahintulot na mamahala ng media\nPakisubukan muli maya-maya',
  'toast.playback_control_checking':
    'Sinusuri ang pahintulot na kontrolin ang pag-play\nPakisubukan muli maya-maya',
  'toast.member_management_checking':
    'Sinusuri ang pahintulot na mag-alis ng mga miyembro\nPakisubukan muli maya-maya',
  'toast.chat_notice_checking':
    'Sinusuri ang pahintulot na mag-post ng mga abiso sa chat\nPakisubukan muli maya-maya',
  'toast.admin_permission_checking':
    'Sinusuri ang pahintulot ng administrator\nPakisubukan muli maya-maya',
  'toast.room_owner_checking':
    'Sinusuri ang pahintulot ng may-ari ng kuwarto\nPakisubukan muli maya-maya',
  'toast.host_checking': 'Sinusuri ang pahintulot ng host\nPakisubukan muli maya-maya',
  'toast.system_audio_owner_required':
    'Ang host lang ang puwedeng magbahagi ng system audio\nGamitin ang tab na nagbukas ng kuwarto',
  'toast.host_setting_required': 'Host lang ang makakapagbago ng setting na ito',
  'toast.no_tracks': 'Walang track na ipe-play',
  'toast.add_media_to_play': 'Magdagdag ng media',
  'toast.no_invite_code': 'Wala pang code ng imbitasyon',
  'toast.cant_select_file': 'Hindi makapili ng file',
  'toast.unsupported_files_excluded': 'Nilaktawan ang mga file na hindi sinusuportahan: {{count}}',
  'toast.oversized_files_excluded': 'Nilaktawan ang mga file na lampas sa 200 MB: {{count}}',
  'toast.no_supported_audio_files':
    'Walang sinusuportahang audio file na maidaragdag\nPumili ng file na gaya ng mp3, m4a o wav',
  'toast.folders_not_added':
    'Hindi maidaragdag ang mga folder\nPiliin ang mga file sa loob ng folder',
  'dialog.large_room_file.title': 'Pagbabahagi ng file sa malaking kuwarto',
  'dialog.large_room_file.message':
    'Mahigit 8 device ng mga kalahok ang nasa iisang network, kaya dumadaan sa isang internet server ang mga file. Maaari itong magtagal.\n\nMagpatuloy?',
  'dialog.continue': 'Magpatuloy',
  'toast.sync_reset': 'Na-reset sa 0 ang manu-manong pag-sync',
  'toast.stop_sent': 'Ipinadala ang hiling na huminto',
  'toast.hprecision_sync': 'Inihahanda ang audio…',
  'toast.file_ready': 'Handa na ang file mo!\nPindutin ang I-play',
  'toast.file_ready_too_large_for_some':
    'Handa na ang file mo!\nHindi ito matatanggap ng ilang kalahok dahil lampas ito sa 200 MB',
  'toast.many_local_participants':
    'Mahigit 8 device ng mga kalahok ang nasa iisang network\nMula sa susunod na file, maaaring mas matagal bago ito makarating sa kanila',
  'toast.sync_not_in_system_audio':
    'Hindi available ang sync sa mode ng pagbabahagi ng system audio',
  'toast.sync_not_ready': 'Hindi pa handa\nSubukan muli maya-maya',
  'toast.sync_no_media': 'Walang media na isi-sync\nPumili muna ng ipe-play',
  'toast.track_unplayable_here':
    'Hindi ma-play ng device na ito ang kasalukuyang track\nSumali muli sa kuwarto para subukan ulit',
  'toast.host_ad': 'Mukhang nanonood ng ad ang host',
  'toast.yt_sync_start': 'Sini-sync...',
  'toast.yt_rendezvous_start': 'Itinutugma sa host...',
  'toast.yt_rendezvous_done': 'Tapos na ang pag-sync',
  'toast.yt_rendezvous_host_paused': 'Naka-pause ang host, kaya posisyon lang ang itinugma',
  'toast.yt_rendezvous_no_data': 'Wala pang data ng pag-play mula sa host\nSubukan muli maya-maya',
  'toast.yt_rendezvous_timeout': 'Hindi na-sync\nPakisubukan muli maya-maya',
  'toast.yt_manual_sync_prompt':
    'Kakasubok lang ng awtomatikong pag-sync\nKung may delay pa rin, ayusin ang value ngayon',
  'toast.playlist_ended': 'Natapos na ang huling media item',
  'toast.connection_closing': 'Nawala ang koneksyon, hindi na-sync ang setting',
  'toast.host_changed_setting': 'Binago ang volume o mga audio effect ng kuwarto',
  'toast.session_mismatch': 'Susubukan muli ang paglilipat ng file',

  // ─── Paglilipat ──────────────────────────────────────────────────
  'transfer.demo_loading': 'Nilo-load ang demo track mula sa server...',
  'transfer.demo_loaded': 'Handa na ang demo track',
  'transfer.demo_load_fail': 'Hindi ma-load ang gabay\nSubukan muli maya-maya',
  'transfer.demo_loading_short': 'Nilo-load ang demo track...',
  'transfer.file_requesting': 'Hinihingi ang file...',
  'transfer.file_sending': 'Ipinapadala ang file…',
  'transfer.file_wait': 'Hinihintay ang file...\nPakihintay',
  // Malayuang pagbabahagi ng file (paglilipat sa pamamagitan ng R2)
  'share.remote.uploading': 'Ina-upload ang file...',
  'share.remote.upload_ready': 'Handa na ang malayuang pagbabahagi',
  'share.remote.waiting': 'Hinihintay ang malayuang file...',
  'share.remote.downloading': 'Dina-download ang malayuang file...',
  'share.remote.upload_failed': 'Hindi maibahagi ang malayuang file: {{msg}}',
  'share.remote.retry_message':
    'Hindi naririnig ng mga kalahok sa malayo ang track na ito. Subukan muli?',
  'share.remote.timeout': 'Nag-timeout ang malayuang pagbabahagi ng file',
  'share.remote.too_large': 'Masyadong malaki ang file (maximum na 200 MB)',
  'share.remote.network_error': 'Network error sa malayuang pagbabahagi',
  'share.remote.download_network_error':
    'Network error sa pag-download ng file\nSumali muli sa kuwarto para subukan ulit',
  'share.remote.rate_limited': 'Masyadong maraming malayuang upload\nPakisubukan muli maya-maya',
  'share.remote.upload_limited':
    'Naabot ang limitasyon sa pag-upload ng file\nMaghintay nang hanggang isang oras, saka subukan muli',
  'share.remote.quota_reached':
    'Naabot ang limitasyon sa storage ng malayuang pagbabahagi\nMaghintay nang hanggang isang oras, saka subukan muli',
  'share.remote.expired':
    'Nag-expire na ang link ng malayuang file\nSumali muli sa kuwarto para subukan ulit',
  'share.remote.unavailable': 'Hindi gumana ang malayuang pagbabahagi\nPakisubukan muli maya-maya',
  'transfer.preload_fail': 'Hindi ma-load ang track\nSusubukan muli ang paglilipat ng file',
  'transfer.download_finishing': 'Tinatapos ang pag-download...',
  'transfer.preparing_next': 'Inihahanda ang susunod na track...',
  'transfer.preparation_delayed': 'Naantala ang paghahanda...\nMuling hinihiling ang file sa host',
  'transfer.receiving': 'Tumatanggap...',
  'transfer.check_conn_type': 'Sinusuri ang koneksyon...',
  'transfer.preload_pending': 'Hinihintay ang preload: {{name}}',
  'transfer.preparing_name': 'Inihahanda: {{name}}',
  'transfer.recovery_failed':
    'Hindi ma-download ang file\nSumali muli sa kuwarto para subukan ulit',
  'transfer.source_unreadable':
    'Hindi mabasa ang file na ipapadala sa mga kalahok\nPakidagdag muli ang track',

  // ─── Error ───────────────────────────────────────────────────────
  'error.https_required': 'Kailangan ang HTTPS: gumagana lang sa ligtas na koneksyon',
  'error.browser_update': 'Paki-update ang browser mo sa pinakabagong bersyon.',
  'error.load_failed': 'Hindi Ma-load: {{msg}}',
  'error.track_unplayable': 'Hindi ma-play ang track na ito',
  'error.long_file_format':
    'Hindi ma-play ng device na ito ang mahahabang file sa format na ito\nPuwedeng i-play ang mga file na MP3, FLAC, WAV, at AAC',
  'error.audio_decode_fail': 'Hindi na-play ang track',
  'error.all_tracks_failed': 'Walang mape-play na track sa playlist',
  'error.audio_engine_prepare': 'Hindi maihanda ang audio engine',
  'error.session_create_fail': 'Hindi makagawa ng session',
  'error.network_generic': 'Nagkaroon ng network error',
  'error.session_handshake_failed':
    'Hindi makumpleto ang koneksyon sa session. I-refresh ang dalawang device at subukan muli.',

  'error.host_unreachable':
    'Hindi makakonekta sa host device\nSumubok ng ibang network o hilingin sa host na buksan ang app',
  'error.host_disconnected': 'Nadiskonekta sa host',
  'error.host_conn_error': 'Nagkaroon ng error habang kumokonekta sa host',
  'error.connect_failed': 'Hindi makakonekta',
  'error.peer_not_ready': 'Hindi pa handang kumonekta ang mga device',
  'error.network_init_failed': 'Hindi masimulan ang network',
  'error.no_host_id': 'Walang nakitang host ID',
  'error.peer_unavailable': 'Hindi makita ang session\nPakisuri muli ang code',
  'error.host_left':
    'Mukhang umalis na ang host sa session\nKung magbubukas ang host ng bagong kuwarto, sumali gamit ang bagong code',
  'error.host_away': 'Hindi nakakonekta ang host ngayon\nPakisubukan muli maya-maya',
  'error.network_issue': 'May problema sa network\nSuriin ang koneksyon mo sa internet',
  'error.signal_server_fail': 'Hindi maabot ang server ng kuwarto\nPakisubukan muli maya-maya',
  'error.service_maintenance': 'Nasa maintenance ngayon ang serbisyo\nPakisubukan muli maya-maya',
  'error.server_disconnected': 'Nadiskonekta sa server',
  'error.session_id_unavailable': 'Hindi available ang session ID\nPakisubukan muli',
  'error.webrtc_failed': 'Hindi maikonekta ang mga device\nSubukan ang ibang network o browser',
  'error.browser_unsupported':
    'Hindi makagawa ng real-time na koneksyon ang browser na ito\nSubukan ang pinakabagong Chrome o Safari',
  'error.ssl_required': 'Kailangan ang ligtas na koneksyon (HTTPS)',
  'error.room_password_required': 'Kailangan ng password sa kuwartong ito.',
  'error.room_password_invalid': 'Hindi tugma ang password ng kuwarto.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Magdagdag ng mga lokal na file',
  'dialog.file_drop.message': 'Idagdag ang {{count}} file?',
  'dialog.file_drop.unsupported_notice':
    'Hindi maidaragdag ang {{count}} file na hindi sinusuportahan.',
  'dialog.file_drop.folder_notice': 'Hindi idaragdag ang mga folder.',
  'dialog.return_home_title': 'Umalis sa Session',
  'dialog.return_home_msg': 'Bumalik sa panimulang screen?',
  'dialog.return_home_detail': 'Madidiskonekta ka sa kasalukuyang session.',
  'dialog.return_home_host_detail':
    'Kapag umalis ka, magsasara ang kuwarto at madidiskonekta ang lahat.',
  'dialog.return_home_uploads': 'Makakansela ang pag-upload ng {{count}} track.',
  'dialog.leaving_session': 'Umaalis sa session...',
  'dialog.refreshing_session': 'Nire-refresh ang session...',
  'dialog.background_resume_title': 'Sandaling napunta sa background ang app',
  'dialog.audio_recovery_title': 'Hindi inaasahang na-pause ang audio',
  'dialog.audio_recovery_message':
    'Walang tunog mula sa device na ito. Pindutin ang button sa ibaba para ibalik ang audio. Mananatiling nakakonekta ang kuwarto mo.',
  'dialog.audio_recovery_action': 'Ibalik ang audio',
  'dialog.background_resume_message':
    'Kung hindi naka-sync o walang audio, ganap na isara ang app at buksan itong muli.',
  'dialog.background_resume_host_message':
    'Kung hindi naka-sync o walang audio, i-pause at i-play muli.\nKapag isinara mo ang app, magsasara ang kuwarto at madidiskonekta ang lahat.',
  'dialog.background_resume_sync_fallback_message':
    'Kung hindi naka-sync o walang audio, ganap na isara ang app at buksan itong muli.',
  'dialog.got_it': 'Naintindihan ko',
  'dialog.continue_using': 'Magpatuloy',
  'dialog.leave_session': 'Umalis',
  'dialog.host_unresponsive_title': 'Walang tugon mula sa host device',
  'dialog.host_unresponsive_message':
    'Tiyaking bukas ang MUSIXQUARE sa host device.\nMaaari kang maghintay pa o umalis sa session.',
  'dialog.offline_message':
    'Suriin ang koneksyon mo sa internet.\nMaaari kang maghintay pa o umalis sa session.',
  'dialog.keep_waiting': 'Maghintay pa',
  'dialog.keep_open_title': 'Panatilihing bukas ang app',
  'dialog.keep_open_message':
    'Maaaring huminto o mawala sa sync ang mga YouTube track kapag lumipat ka sa ibang app o nag-off ang screen.\nKapag napunta sa background ang host device, maaaring huminto ang buong kuwarto.',
  'dialog.keep_open_message_pro':
    'Maaaring huminto o mawala sa sync ang mga YouTube track kapag lumipat ka sa ibang app o nag-off ang screen.',
  'dialog.sw_update_title': 'I-update',
  'dialog.sw_update_msg': 'Handa na ang bagong bersyon\nI-refresh para mag-update',
  'dialog.sw_update_apply': 'Ilapat',
  'dialog.sw_update_apply_msg':
    'Handa na ang bagong bersyon.\nMagre-refresh ang page kapag inilapat ito.',
  'dialog.sw_update_room_host_msg':
    'Handa na ang bagong bersyon.\nPara mailapat ito, kailangan mong buksan muli ang kuwarto.',
  'dialog.sw_update_room_guest_msg':
    'Handa na ang bagong bersyon.\nPara mailapat ito, kailangan mong sumali muli sa kuwarto.',
  'dialog.feature_refresh_title': 'Kailangang mag-refresh',
  'dialog.feature_refresh_msg':
    'Na-update ang MUSIXQUARE.\nI-refresh para patuloy itong magamit nang maayos.',
  'dialog.feature_refresh_offline_msg':
    'May problema sa network.\nSuriin ang koneksyon mo sa internet.',
  'dialog.feature_refresh_room_host_note':
    'Kapag nag-refresh ka, kailangan mong buksan muli ang kuwarto.',
  'dialog.feature_refresh_room_guest_note':
    'Kapag nag-refresh ka, kailangan mong sumali muli sa kuwarto.',
  'dialog.reconnect_ask': 'Gusto mo bang kumonekta muli?',
  'dialog.host_lost_msg': 'Umalis ang host sa kuwarto o naputol ang koneksyon sa internet.',
  'dialog.last_message_unconfirmed': 'Maaaring hindi naihatid ang huli mong mensahe',
  'dialog.reconnect': 'Kumonekta muli',
  'dialog.go_back': 'Bumalik',
  'dialog.step_next': 'Susunod',
  'dialog.step_back': 'Bumalik',
  'dialog.room_password_title': 'Ilagay ang Password ng Kuwarto',
  'dialog.room_password_msg': 'Kailangan ng password para sumali sa kuwartong ito.',
  'dialog.room_password_retry_msg': 'Hindi tugma ang password',
  'dialog.room_password_timeout_msg':
    'Nag-timeout ang koneksyon. Ilagay muli ang password para subukan ulit.',
  'dialog.room_password_placeholder': '8-digit na password',
  'dialog.room_password_rate_limited':
    'Masyadong maraming beses kang naglagay ng maling password\nSubukan ulit pagkalipas ng {{count}} minuto',
  'dialog.room_password_rate_limited_later':
    'Masyadong maraming beses kang naglagay ng maling password\nSubukan ulit maya-maya',
  'dialog.session_lost_msg':
    'Naka-sleep ang app o nawalan ito ng koneksyon, kaya nadiskonekta ang device na ito sa ibang mga device. I-restart para magsimula ng bagong session.',
  'dialog.session_lost_guest_msg':
    'Naka-sleep ang app o nawalan ito ng koneksyon, kaya nadiskonekta ang device na ito sa ibang mga device. I-restart para muling sumali sa kuwartong ito.',
  'dialog.session_lost_btn': 'I-restart',

  // ─── Mga PRO Room ────────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Pumili ng account para sa PRO room na ito',
  'pro.activation_account_message': 'Irehistro ang kuwartong ito sa account na “{{name}}”?',
  'pro.activation_account_login_message':
    'Mag-sign in gamit ang account kung saan mo gustong irehistro ang kuwartong ito.',
  'pro.activation_account_continue': 'Irehistro',
  'pro.activation_account_switch': 'Ibang account',
  'pro.activation_account_unavailable':
    'Hindi namin ma-verify ang account mo. Pakisubukan muli maya-maya.',
  'pro.claim_retry_title': 'Subukan muli ang PRO link?',
  'pro.claim_retry_message':
    'Naputol ang koneksyon. Ligtas na nananatili sa screen na ito ang link para makasubok kang muli.',
  'pro.claim_unavailable_title': 'Hindi na magagamit ang link na ito',
  'pro.claim_login_title': 'Mag-sign in muna',
  'pro.claim_login_button': 'Mag-sign in',
  'pro.claim_login_message':
    'Mag-sign in gamit ang account na magmamay-ari ng PRO room na ito at tapusin ang pagtatakda ng palayaw ng account. Sa memory lang ng tab na ito mananatili ang link habang nagpapatuloy ka.',
  'pro.claim_popup_blocked_message':
    'Hinarangan ng browser mo ang window sa pag-sign in. Payagan ang mga pop-up para sa MUSIXQUARE, saka subukan muli.',
  'pro.claim_existing_account_title': 'Mag-sign in gamit ang naka-link na account',
  'pro.claim_existing_account_message':
    'Nakatali ang link na ito sa isang MUSIXQUARE account na mayroon nang palayaw. Piliin ang Google account na nakatalaga sa link na ito.',
  'pro.claim_choose_account_button': 'Ibang account',
  'pro.claim_account_capacity_title': 'Hindi na makakapag-link ng kuwarto ang account na ito',
  'pro.claim_account_capacity_message':
    'Isang PRO room lang ang puwedeng ikonekta sa bawat account. Buksan ulit ang link na ito gamit ang ibang account na walang PRO room.',
  'pro.claim_account_capacity_contact_message':
    'Isang PRO room lang ang puwedeng ikonekta sa bawat account. Kung kailangan mo ng tulong, sumulat sa contact@musixquare.com.',
  'pro.claim_failed_title': 'Hindi makumpleto ang hiling na ito',
  'pro.claim_failed_message':
    'Para sa kaligtasan, hindi sinubukan muli ang link na ito. Kung kailangan mo ng bagong link, sumulat sa contact@musixquare.com.',
  'pro.new_link_message':
    'Nag-expire na o nagamit na ang link. Kung kailangan mo ng bagong link, sumulat sa contact@musixquare.com.',
  'pro.not_ready_title': 'Hindi pa handa ang PRO room na ito',
  'pro.not_ready_message': 'Kailangan muna itong i-activate ng may-ari ng kuwarto.',
  'pro.suspended_title': 'Hindi available ang PRO room na ito',
  'pro.suspended_message':
    'Humingi ng tulong sa may-ari ng kuwarto. Kung ikaw ang may-ari ng kuwarto, sumulat sa contact@musixquare.com.',
  'pro.suspended_link_message':
    'Hindi na magagamit ang link na ito. Kung kailangan mo ng bagong link, sumulat sa contact@musixquare.com.',
  'pro.loading': 'Nilo-load ang PRO room...',
  'pro.reconnecting': 'Muling kumokonekta...',
  'pro.connecting_server': 'Kumokonekta sa server...',
  'pro.pin_title': 'Ilagay ang password ng kuwarto',
  'pro.pin_message': 'Ilagay ang 8-digit na password para sa PRO room na ito.',
  'pro.pin_retry_message': 'Hindi tama ang password',
  'pro.pin_owner_login': 'Mag-sign in bilang may-ari ng kuwarto',
  'pro.pin_owner_login_other_account': 'Hindi makakasali ang account na ito nang walang password',
  'pro.pin_change_title': 'Palitan ang password ng kuwarto',
  'pro.pin_change_message': 'Magtakda ng bagong 8-digit na password.',
  'pro.pin_changed': 'Pinalitan ang password ng kuwarto',
  'pro.pin_enable_title': 'Magtakda ng password ng kuwarto',
  'pro.pin_enabled': 'Naitakda na ang password ng kuwarto',
  'pro.pin_members_title': 'Ano ang gagawin sa mga kasalukuyang kalahok?',
  'pro.pin_members_keep': 'Panatilihin ang lahat',
  'pro.pin_members_keep_detail':
    'Ang mga device lang na sasali muli o sasali sa unang pagkakataon ang kailangang maglagay ng password.',
  'pro.pin_members_reenter': 'Sasali muli ang lahat',
  'pro.pin_members_reenter_detail':
    'Kailangang sumali muli ng lahat, pati ang iba mo pang device. Inirerekomenda ito para maalis nang sabay-sabay ang mga taong hindi mo kilala.',
  'pro.pin_enabled_removed_title': 'May password na ang kuwarto',
  'pro.pin_enabled_removed_message':
    'Nagtakda ng password ang may-ari ng kuwarto para sa kuwartong ito. Ilagay ito para makasali muli.',
  'pro.pin_changed_removed_title': 'Napalitan ang password ng kuwarto',
  'pro.pin_changed_removed_message':
    'Pinalitan ng may-ari ng kuwarto ang password nito. Ilagay ang bagong password para makasali muli.',
  'pro.pin_owner_removed_message':
    'Nagtakda ng bagong password ng kuwarto mula sa isa mo pang device, kaya umalis din sa kuwarto ang device na ito. Bilang may-ari ng kuwarto, makakasali ka muli nang walang password.',
  'pro.removed_title': 'Inalis ka sa kuwartong ito',
  'pro.removed_message':
    'Inalis ka sa kuwartong ito ng may-ari ng kuwarto o ng isang administrator.',
  'pro.device_removed_message':
    'Diniskonekta ng isa pang device na naka-sign in sa account mo ang device na ito mula sa kuwarto.',
  'pro.owner_only': 'May-ari lang ng kuwarto ang makakagawa nito',
  'pro.transfer_done_title': 'Ikaw na ang may-ari ng kuwartong ito',
  'pro.transfer_done_message':
    'Naka-off ang password ng kuwarto, kaya makakasali ang sinumang may code ng imbitasyon. Kung kailangan, magtakda ng password ng kuwarto sa tab na Kumonekta.',
  'pro.connect_failed': 'Hindi makakonekta sa PRO room',
  'pro.maintenance_notice': 'Nasa maintenance ngayon ang serbisyo',
  'pro.track_load_failed': 'Hindi ma-load ang track',
  'pro.room_full': 'Puno na ang PRO room na ito',
  'pro.room_full_detail':
    'Hanggang 100 device ang kasya, kasama ang sa may-ari\nLaging may isang puwestong nakalaan para sa may-ari',
  'pro.join_rate_limited':
    'Masyadong maraming pagtatangkang sumali\nSubukan ulit pagkalipas ng {{count}} minuto',
  'pro.join_rate_limited_later': 'Masyadong maraming pagtatangkang sumali\nSubukan ulit maya-maya',
  'pro.active_tab_title': 'May natitirang naunang koneksyon',
  'pro.active_tab_message':
    'Kapag nagpatuloy ka rito, mapuputol ang naunang koneksyon. Matatapos din ang mga pag-upload at pagbabahagi ng system audio doon.',
  'pro.active_tab_replaced': 'Bukas na sa ibang tab ang PRO room na ito',
  'pro.use_this_tab': 'Ituloy rito',
  'pro.upload.retry_unavailable':
    'Hindi na makukumpleto ang upload. Magsimula ng bagong pag-upload.',
  'pro.upload.failed_retryable': 'Hindi makumpleto ang upload. Subukan muli.',
  'pro.upload.maintenance': 'Nasa maintenance ngayon ang serbisyo. Subukan ulit maya-maya.',
  'pro.upload.empty_file': 'Hindi maaaring mag-upload ng walang laman na file.',
  'pro.upload.file_too_large': 'Lumampas sa 200 MB na limitasyon bawat file.',
  'pro.upload.quota_exceeded':
    'Kulang ang espasyo ng PRO room na ito. Magbura ng ilang track, pagkatapos ay subukan muli.',
  'pro.upload.playlist_full':
    'Puno na ang playlist. Magbura ng ilang track, pagkatapos ay subukan muli.',
  'pro.upload.room_capacity':
    'Hindi na makakapagdagdag ng iba pang track sa PRO room na ito. Magbura ng ilang track, pagkatapos ay subukan muli.',
  'pro.upload.room_state_limit':
    'Hindi muna makakatanggap ng iba pang pagbabago ang PRO room na ito. Subukan ulit maya-maya.',
  'pro.upload.pending_limit':
    'Masyadong maraming hindi pa natatapos na upload sa PRO room na ito. Subukan ulit maya-maya.',
  'pro.upload.playlist_switched':
    'Naging aktibo ang ibang playlist bago natapos ang upload. Magsimula ng bagong pag-upload.',
  'pro.upload.permission_required': 'Kailangan ang pahintulot na mamahala ng media.',
  'pro.upload.confirming': 'Tinatapos ang pag-upload {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Ina-upload ang mga track {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Hindi na-upload ang ilang track',
  'pro.upload.all_failed_title': 'Hindi nakumpleto ang upload',
  'pro.upload.batch_failed_message':
    'Hindi namin na-upload ang {{failed}} sa {{total}} track na hiniling mo.',
  'pro.upload.cancel_file': 'Kanselahin ang pag-upload ng {{name}}',
  'pro.upload.confirming_file': 'Tinatapos ang pag-upload ng {{name}}',
  'pro.downloading': 'Nilo-load ang file...',
  'pro.playlist_changing': 'Ina-update ang playlist...',
  'pro.quota_exceeded': 'Naabot na ng PRO room na ito ang 1 GB na limitasyon sa storage',
  'pro.file_too_large': 'Lumampas ang file na ito sa 200 MB na limitasyon bawat file',
  'pro.room_state_limit':
    'Hindi muna makakatanggap ng iba pang pagbabago ang PRO room na ito\nSubukan ulit maya-maya',

  // ─── Mga HTML Block (ginagamit sa data-i18n-html) ────────────────
  'help.install_app_html':
    'Gusto mo ang MUSIXQUARE? Maaari mo itong i-install bilang app.<ul class="help-list"><li><strong>iOS:</strong> Ibahagi → Idagdag sa Home Screen</li><li><strong>Android:</strong> Menu → I-install ang app</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Icon ng pag-install sa address bar</li><li><strong>macOS (Safari):</strong> Ibahagi → Idagdag sa Dock</li></ul>',
  'help.local_recommended_html':
    'Pinaka-stable ang pagbabahagi ng audio sa iisang network.<ul class="help-list"><li>Magagamit ng mga kalahok na nakakonekta sa malayo ang parehong mga feature, pero hanggang 200 MB lang ang bawat file at awtomatikong natatapos ang pagbabahagi ng system audio pagkalipas ng 2 oras.</li><li>Sa internet kumokonekta ang mga kalahok na nakakonekta sa malayo, kaya maaaring mahuli o hindi dumating ang tunog depende sa network.</li><li>Maaaring maging hindi stable ang koneksyon sa VPN o pinaghihigpitang network.</li></ul>',
  'setup.how_to_connect_html':
    'Ilagay ang <strong>6-digit na code</strong> mula sa host para kumonekta.<ul class="help-list"><li><strong>Host:</strong> “Gumawa ng Kuwarto” → tingnan ang code</li><li><strong>Kalahok:</strong> “Sumali sa Kuwarto” → ilagay ang code</li><li>Hanggang <strong>100 device, kasama ang host</strong>, ang maaaring kumonekta.</li></ul>',
  'player.play_speakers_html':
    'Pumipili ang bawat kalahok ng <strong>gampanin</strong>.<ul class="help-list"><li><strong>Gitna:</strong> Magkasamang tunog ng kaliwa at kanan (default)</li><li><strong>Kaliwa:</strong> Tunog ng kaliwa lang</li><li><strong>Kanan:</strong> Tunog ng kanan lang</li><li><strong>Bass:</strong> Mababang tunog lang</li></ul>Maaari mong palitan ang mga gampanin anumang oras sa <strong>Mga Setting</strong>.',
  'player.play_media_action_html':
    'Makakapili ng media ang host o may-ari ng kuwarto, at ang mga administrator na may pahintulot na “Pamahalaan ang media”.<ul class="help-list"><li><strong>Mag-load ng local file:</strong> Pumili ng mga music file mula sa device mo. Tumpak ang pag-sync ng mga ito.</li><li><strong>YouTube:</strong> Pumili ng video o playlist. Hindi magagamit ang paghihiwalay ng tunog ng kaliwa at kanan at ang mga audio effect.</li><li><strong>System Audio:</strong> Para lang sa host o may-ari ng kuwarto, sa Chromium-based na browser sa computer. Hanggang 4 na device ang maaaring nakakonekta, kasama ang nagbabahagi.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Inilagay ang code pero hindi makakonekta:</strong> Suriin ang code at subukan muli maya-maya. Maaaring paghigpitan ng network sa kumpanya, paaralan, o VPN ang koneksyon.</li><li><strong>Hindi stable ang koneksyon:</strong> Dapat lumapit sa router ang mga lokal na kalahok, at gumamit ng stable na internet ang mga kalahok na nakakonekta sa malayo.</li><li><strong>Walang tunog:</strong> Lakasan ang volume sa device at sa app. Sa iPhone, i-off din ang silent mode.</li><li><strong>Hindi sabay ang mga device:</strong> Pindutin ang “I-sync”. Kung huli o nauuna pa rin ang isang device, ayusin ang value nito sa window na bubukas.</li><li><strong>Iba pang problema:</strong> Suriin ang status ng network at i-restart ang app sa lahat ng device. Tingnan sa <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">status page</a> kung gumagana ang serbisyo. Kung mayroon kang tanong, tingnan ang <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> o makipag-ugnayan sa amin gamit ang email sa pinakailalim.</li></ul>',
  'chat.peer_connected': 'Sumali si {{name}}',
  'chat.peers_connected': '{{count}} tao ang sumali',
  'chat.tracks_added': 'Nagdagdag si {{name}} ng {{count}} track',
  'chat.track_added_named': 'Nagdagdag si {{name}} ng 1 track: {{title}}',
  'chat.tracks_added_named': 'Nagdagdag si {{name}} ng {{count}} track, kabilang ang {{title}}',
  'chat.peer_disconnected': 'Umalis si {{name}}',
  'chat.peer_renamed': 'Pinalitan ni {{old}} ang palayaw niya ng {{name}}',
  'chat.peers_disconnected': '{{count}} tao ang umalis',
  'chat.participant_connection_unstable_recovering':
    'Hindi stable ang koneksyon ni {{name}}. Sinusubukang ibalik ito.',
  'chat.empty_html': 'Wala pang mensahe.<br>Ipadala ang unang mensahe!',
  'chat.msg_truncated': 'Pinaikli ang mensahe sa {{max}} character',
  'chat.limit_remaining': 'Natitirang character: {{count}}',
  'chat.limit_reached': 'Naabot na ang maximum na haba ng mensahe',
  'chat.scroll_to_bottom': 'Mag-scroll sa ibaba',
  'setup.invite_share_desc_html':
    'Ikonekta nang wireless ang maraming device<br>para gumawa ng napakalaking audio system.<br>Gumamit ng 6-digit na code ng imbitasyon para kumonekta.',
  'setup.play_together_desc_html':
    'Kapag nag-play ng media ang host,<br>sabay-sabay itong ipe-play ng lahat ng nakakonektang device.<br>Pindutin ang sync button para magtugma.',
  'setup.spatial_audio_desc_html':
    'Magtakda ng gampanin para sa bawat device.<br>I-play nang magkahiwalay ang kaliwa at kanang audio<br>at damhin ang malalim na bass mula sa subwoofer.',
  'setup.advanced_audio_desc_html':
    'Ilapat sa buong system ang reverb, EQ,<br>mga virtual effect, at iba pa<br>ayon sa mga setting ng host.',
  'youtube.enter_link_desc_html': 'Hindi mape-play ang mga pribadong video at playlist.',

  // ─── Pagbabahagi ng System Audio ─────────────────────────────────
  'system_audio.button': 'System Audio',
  'system_audio.button_preparing': 'Naghahandang ibahagi...',
  'system_audio.host_tab_only_tip': 'Mula lang sa tab na nagbukas ng kuwarto',
  'system_audio.sharing': 'Nagbabahagi ng System Audio',
  'system_audio.receiving': 'Tumatanggap ng System Audio',
  'system_audio.owner_active': 'Ibinabahagi ni {{name}} ang system audio',
  'system_audio.host_active': 'Ibinabahagi ng host ang system audio',
  'system_audio.owner_preparing': 'Naghahanda si {{name}} na ibahagi ang system audio',
  'system_audio.pro_preparing': 'Naghahandang ibahagi ang system audio',
  'system_audio.pro_releasing':
    'Tinatapos pa ang huli mong pagbabahagi\nPakisubukan muli maya-maya',
  'system_audio.pro_publish_failed': 'Hindi masimulan ang pagbabahagi ng system audio',
  'system_audio.connection_unstable':
    'Hindi stable ang koneksyon sa system audio ni {{name}}\nSinusubukang kumonekta muli',
  'system_audio.capture_denied': 'Kinansela ang pagbabahagi ng audio',
  'system_audio.no_audio_track':
    'Hindi naka-on ang audio sa window ng pagbabahagi\nI-on ito at subukan muli',
  'system_audio.no_audio_window':
    'Hindi makuha ang audio mula sa window na iyon\nPumili ng tab ng browser o ang buong screen',
  'system_audio.stop': 'Ihinto ang Pagbabahagi',
  'system_audio.stop_compact': 'Ihinto',
  'system_audio.started':
    'Maaaring magkaroon ng kaunting latency ang system audio\nHinaan hangga’t maaari ang volume ng computer na ito',
  'system_audio.stopped': 'Natapos ang pagbabahagi ng system audio\nIpinagpapatuloy ang playlist',
  'system_audio.ended': 'Natapos ang pagbabahagi ng system audio',
  'system_audio.host_channel_locked':
    'Hindi mapapalitan ang mga gampanin habang ibinabahagi ang system audio',
  'system_audio.effects_guest_only':
    'Aktibo ang system audio\nSa mga device ng kalahok lang nalalapat ang mga audio effect',
  'system_audio.volume_guest_only':
    'Aktibo ang system audio\nSa mga device ng kalahok lang nalalapat ang volume ng app',
  'system_audio.desktop_only':
    'Available lang sa mga computer na gumagamit ng Chromium-based na browser (Chrome, Edge, atbp.)',
  'system_audio.desktop_only_tip':
    'Available lang sa mga computer na gumagamit ng Chromium-based na browser',
  'system_audio.receive_failed':
    'Hindi matanggap ang system audio\nHilingin sa host na magsimulang magbahagi muli',
  'system_audio.listener_unreached':
    'May mga device na hindi nakakatanggap ng system audio\nIhinto ang pagbabahagi at simulan muli',
  'system_audio.remote_receive_limit':
    'Natapos ang pagtanggap ng system audio pagkalipas ng 2 oras\nSumali muli sa kuwarto para magpatuloy sa pakikinig',
  'system_audio.device_limit':
    'Hanggang {{count}} device ang sinusuportahan ng system audio\nKasama rito ang device na ito',
  'system_audio.device_limit_stopped':
    'Itinigil ang pagbabahagi ng system audio\nHigit sa {{count}} device ang nakakonekta',
  'system_audio.duration_limit_stopped':
    'Awtomatikong natapos ang pagbabahagi ng system audio\npagkalipas ng 2 oras',
  'system_audio.duration_limit_soon':
    'Awtomatikong matatapos ang pagbabahagi ng system audio\nsa loob ng 5 minuto',
  'system_audio.connection_lost_stopped':
    'Naputol ang koneksyon kaya natapos ang pagbabahagi ng system audio\nMagsimulang magbahagi muli para magpatuloy',
  'system_audio.owner_only_stopped':
    'Natapos ang pagbabahagi ng system audio\nMay-ari lang ng kuwarto ang makakapagbahagi nito',

  // ─── Legal ───────────────────────────────────────────────────────
  'legal.title': 'Mga tala tungkol sa serbisyo',
  'legal.content_html':
    '<strong>Patakaran sa Privacy</strong><br><span data-legal-standard-storage>Sa iisang network, direktang ipinapadala sa pagitan ng mga device ang karamihan ng content sa session. Saglit lang na pinoproseso ng signaling server ang data para sa pagpapatakbo ng kuwarto, authentication, at muling pagkonekta; dumadaan sa Cloudflare ang ilang data mula sa malayuan o malalaking session. Itinatago nang hanggang 24 oras ang mga malayuang file sa pribadong Cloudflare storage; mga kalahok lang ng kuwarto ang nakakakuha ng pansamantalang access sa pag-download. Ina-access, sinusuri, o pinapanatili lang ng MUSIXQUARE ang data upang ibigay, patakbuhin, at panatilihing ligtas ang serbisyo.</span><span data-legal-pro-storage>Nag-iimbak ang mga PRO room sa Cloudflare ng status ng session, miyembro, playlist, pag-play, at upload na kailangan sa pagpapatakbo. Nananatili ang mga orihinal na playlist file sa pribadong Cloudflare storage; mga kalahok lang ng kuwarto ang makakapag-download ng mga ito sa pamamagitan ng mga URL na panandalian lang gumagana. Binubura ang mga file kapag inalis ng administrator ng kuwarto ang mga ito sa playlist o binura ng operator ang data ng kuwarto. Ina-access, sinusuri, o pinapanatili lang ng MUSIXQUARE ang data upang ibigay, patakbuhin, at panatilihing ligtas ang serbisyo.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Matuto pa</a><br><br><strong>Abiso sa Copyright</strong><br>Pagmamay-ari ng kani-kanilang may-hawak ng karapatan ang content na ibinabahagi sa MUSIXQUARE. Para sa personal na paggamit ang pagbabahagi ng system audio at mga file. Pananagutan ng mga user ang hindi awtorisadong pamamahagi o pampublikong pagpapadala ng content na may copyright. Ginagamit ng pagbabahagi sa YouTube ang opisyal na paraan ng pag-play, at sumusunod ang pagbilang ng view at pamamahala sa mga karapatan sa mga patakaran ng serbisyong iyon at setting ng may-hawak ng karapatan. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Matuto pa</a><br><br><strong>Disclaimer</strong><br>Libre ang MUSIXQUARE. Umaasa ang ilang feature sa mga external na serbisyo gaya ng YouTube o Cloudflare, kaya maaaring magkaroon ng pansamantalang limitasyon kung magbago o mag-offline ang mga serbisyong iyon. Maaaring lubhang mag-iba ang kalidad ng real-time na audio sync at malayuang pagbabahagi depende sa network, patakaran ng browser, at performance ng device. Maaaring may singil sa mobile data kapag hindi gumagamit ng Wi-Fi. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Matuto pa</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Tungkol Dito</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Status</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Kasaysayan</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Design</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Translate</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default fil;
