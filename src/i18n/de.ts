/**
 * MUSIXQUARE - German Translations
 *
 * Untranslated keys fall back to English.
 */

import en from './en.ts';
import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const de: Record<I18nKey, string> = {
  ...en,

  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Verwandle Smartphones, Tablets und Computer in ein synchronisiertes kabelloses Audiosystem. Spiele Musik, YouTube und Systemaudio gemeinsam im Browser ab – ganz ohne Installation.',
  'app.start_failed': 'Die App konnte nicht gestartet werden',
  'app.start_failed_hint': 'Bitte prüfe deine Internetverbindung und versuche es erneut.',
  'app.javascript_title': 'JavaScript aktivieren',
  'app.javascript_required':
    'MUSIXQUARE benötigt JavaScript. Aktiviere JavaScript in den Einstellungen deines Browsers und versuche es erneut.',
  // Common
  'common.ok': 'OK',
  'common.cancel': 'Abbrechen',
  'common.delete': 'Löschen',
  'common.close': 'Schließen',
  'common.skip_to_content': 'Zum Inhalt springen',
  'common.skip_to_chat': 'Zum Chat springen',
  'common.skip_to_settings': 'Zu den Optionen springen',
  'common.reset': 'Zurücksetzen',
  'common.clear_input': 'Eingabe löschen',
  'common.refresh': 'Aktualisieren',
  'common.retry': 'Wiederholen',
  'common.later': 'Später',
  'common.next': 'Weiter',
  'common.start': 'Starten',
  'common.info': 'Info',
  'common.stay': 'Bleiben',
  'common.leave': 'Verlassen',
  'common.stop': 'Stopp',
  'common.pause': 'Pause',
  'setup.carousel_pause': 'Automatischen Folienwechsel pausieren',
  'setup.carousel_dot_aria': 'Folie {{current}} von {{total}}',
  'common.message': 'Nachricht',
  'common.mix': 'Mix',
  'common.wait': 'Moment...',
  'common.guest': 'Gast',
  'common.help': 'Hilfe',
  'common.increase': 'Erhöhen',
  'common.decrease': 'Verringern',
  'common.done': 'Fertig',
  'common.sync': 'Sync',
  'common.on': 'Ein',
  'common.off': 'Aus',

  'screensaver.back': 'Zurück zu MUSIXQUARE',
  'screensaver.turn_on': 'Bildschirmschoner einschalten',
  'screensaver.name': 'Bildschirmschoner',
  'account.login_title': 'Anmelden',
  'account.login_cancelled': 'Die Anmeldung wurde abgebrochen',
  'account.login_failed': 'Anmeldung fehlgeschlagen\nVersuche es erneut',
  'account.login_popup_blocked':
    'Dein Browser hat das Anmeldefenster blockiert\nErlaube Pop-ups und versuche es erneut',
  'account.session_ended': 'Deine Anmeldung ist abgelaufen\nMelde dich erneut an',
  'account.welcome_back': 'Willkommen zurück\n{{name}}',
  'account.login_message':
    'Melde dich mit Google an, um deinen Nickname in allen Räumen zu behalten. Du kannst auch ohne Anmeldung weitermachen.',
  'account.login_message_nickname': 'Melde dich mit Google an, um deinen Nickname zu ändern.',
  'account.google_continue': 'Mit Google fortfahren',
  'account.terms': 'Nutzungsbedingungen',
  'account.privacy': 'Datenschutz',
  'account.unavailable':
    'Die Anmeldung ist vorübergehend nicht verfügbar. Du kannst ohne sie fortfahren.',
  'account.still_unavailable': 'Die Anmeldung ist noch nicht verfügbar\nVersuche es später erneut',
  'account.account_title': 'Konto',
  'account.stats_sessions_label': 'Besuchte Räume',
  'account.stats_listening_label': 'Hörzeit',
  'account.stats_tracks_label': 'Abgespielte Medien',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} Sek.',
  'account.stats_minutes_value': '{{minutes}} Min.',
  'account.stats_hours_minutes_value': '{{hours}} Std. {{minutes}} Min.',
  'account.change_nickname': 'Nickname ändern',
  'account.logout': 'Abmelden',
  'account.delete_account': 'Konto löschen',
  'account.nickname_title': 'Nickname festlegen',
  'account.nickname_message': 'Wähle deinen Nickname für MUSIXQUARE.',
  'account.nickname_placeholder': 'Nickname',
  'account.nickname_hint': 'Maximal 12 Zeichen',
  'account.nickname_required': 'Gib einen Nickname ein',
  'account.nickname_whitespace':
    'Nicknames dürfen keine Leerzeichen oder unsichtbaren Zeichen enthalten',
  'account.nickname_taken': 'Dieser Nickname ist bereits vergeben',
  'account.nickname_saved': 'Nickname in {{name}} geändert',
  'account.action_failed': 'Das Konto konnte nicht aktualisiert werden\nVersuche es später erneut',
  'account.logout_failed': 'Abmeldung fehlgeschlagen\nVersuche es später erneut',
  'account.delete_confirm_title': 'Konto löschen?',
  'account.delete_confirm_message':
    'Dein Nickname, deine Anmeldesitzungen, deine Hörstatistik und deine kontoverknüpften Raumrechte werden gelöscht. Wenn dir ein PRO-Raum gehört, wird er sofort für alle geschlossen und du kannst ihn nicht selbst wieder öffnen. Bereits in einem Raum geteilte Inhalte folgen dessen Aufbewahrungsregeln.',
  'account.deleting': 'Dein Konto wird gelöscht',
  'account.delete_pending':
    'Dein Konto wird gelöscht\nDie PRO-Berechtigungen werden sicher bereinigt und die Löschung wird automatisch abgeschlossen',
  'account.deleted': 'Dein Konto wurde gelöscht',
  'account.delete_failed':
    'Es ist unklar, ob dein Konto gelöscht wurde\nÖffne das Kontofenster gleich noch einmal und prüfe es',
  'common.previous': 'Vorherige Folie',
  'common.next_desc': 'Nächste Folie',
  'common.volume_percent': 'Lautstärke: {{val}}%',
  'common.youtube_device_volume': 'Die YouTube-Lautstärke regelst du mit den Tasten am Gerät',
  'common.muted': 'Stumm',
  'common.original': 'Original',
  'common.left': 'Links',
  'common.right': 'Rechts',
  'common.woofer': 'Woofer',
  'common.revoke': 'Entziehen',
  'common.system': 'System',
  'common.unknown': 'Unbekannt',
  'common.youtube_video': 'YouTube-Video',
  'common.peer': 'Gerät',

  // Navigation
  'nav.home': 'Start',
  'nav.home_new_chat': 'Start, neue Chatnachrichten',
  'nav.playlist': 'Playlist',
  'nav.settings': 'Optionen',
  'nav.help': 'Hilfe',
  'nav.connect': 'Verbinden',
  'nav.main_menu': 'Hauptmenü',
  'nav.playlist_compact': 'Playlist',
  'nav.connect_compact': 'Verbinden',
  'nav.settings_compact': 'Optionen',
  'nav.go_home': 'Zur Startseite',

  // Role
  'role.center_placement': 'Platziere das Gerät in der Mitte',
  'role.left_placement': 'Platziere das Gerät links',
  'role.right_placement': 'Platziere das Gerät rechts',
  'role.subwoofer_placement': 'Platziere das Gerät dort, wo sich tiefe Töne gut verteilen',

  // Settings
  'settings.theme': 'Design',
  'settings.ui_sounds': 'UI-Töne',
  'settings.sync_settings': 'Einstellungen synchronisieren',
  'settings.sync_settings_desc':
    'Geräte mit aktivierter Einstellung synchronisieren Lautstärke und Audioeffekte.',
  'settings.audio_locked_desc':
    'Einstellungssynchronisierung ausschalten, um nur dieses Gerät zu ändern.',
  'settings.audio_lock_checking_desc': 'Administratorrechte werden geprüft.',
  'settings.virtual_effects_title': 'Virtuelle Effekte',
  'settings.virtual_effects_desc':
    'Wendet synthetisierte Effekte auf den Klang an. Dies kann zu starken Verzerrungen führen.',
  'settings.virtual_effect_bass': 'Bass',
  'settings.virtual_effect_treble': 'Höhen',
  'settings.virtual_effect_surround': 'Surround',
  'settings.language_desc': 'Eine Sprache auswählen oder die Systemsprache übernehmen.',
  'settings.theme_desc': 'Zwischen hellem und dunklem Design wählen.',
  'player.visualizer_mode_hint': 'Die Art der Audio-Visualisierung auswählen.',
  'player.visualizer_help':
    'Ein Druck auf die Audio-Visualisierung auf der Startseite wechselt zwischen Kreis und Spektrum.',
  'settings.ui_sounds_desc':
    'Hinweis-, Beitritts-, Austritts- und Berührungstöne ein- oder ausschalten.',
  'settings.reverb_desc': 'Nachhall und Räumlichkeit des Klangs anpassen.',
  'settings.eq_desc': 'Die Klangfarbe anpassen. Zusammen mit der Lautstärkeregelung verwenden.',
  'settings.surround_desc': 'Erhöht die Trennung für einen räumlicheren Klang.',
  'settings.bass_desc': 'Erzeugt tiefe Frequenzen für mehr Druck.',
  'settings.exciter_desc': 'Erzeugt sehr hohe Frequenzen für mehr Klarheit.',
  'settings.role_center_desc':
    'Dieses Gerät dient als Center-Lautsprecher.\nStelle es in die Mitte.',
  'settings.role_left_desc': 'Dieses Gerät dient als linker Lautsprecher.\nStelle es links auf.',
  'settings.role_right_desc': 'Dieses Gerät dient als rechter Lautsprecher.\nStelle es rechts auf.',
  'settings.role_subwoofer_desc':
    'Dieses Gerät dient als Subwoofer.\nStelle es dort auf, wo sich tiefe Töne gut verteilen.',
  'settings.dark': 'Dunkel',
  'settings.light': 'Hell',
  'player.visualizer_circular': 'Kreis',
  'player.visualizer_spectrum': 'Spektrum',
  'settings.language': 'Sprache · Language',
  'settings.language_select': 'Auswählen',
  'settings.language_system': 'System',
  'settings.language_dialog_title': 'Sprache auswählen',
  'settings.help_translate': 'Beim Übersetzen helfen',
  'settings.language_select_aria': 'Sprachliste öffnen',
  'settings.language_manual_aria': 'Sprache manuell auswählen',
  'settings.language_system_aria': 'Systemsprache verwenden',
  'settings.advanced_audio': 'Erweiterter Klang',
  'settings.spatial_audio': 'Räumlicher Klang',
  'settings.reverb_title': 'Hall',
  'settings.rvb_studio': 'Studio',
  'settings.rvb_arena': 'Arena',
  'settings.rvb_advanced': 'Erweitert',
  'settings.rvb_off': 'Aus',
  'settings.reverb_mix': 'Hall-Mix',
  'settings.reverb_decay': 'Hall-Abklingzeit',
  'settings.reverb_predelay': 'Hall-Pre-Delay',
  'settings.reverb_lowcut': 'Hall-Hochpass',
  'settings.reverb_highcut': 'Hall-Tiefpass',
  'settings.decay_time': 'Abklingzeit',
  'settings.predelay': 'Pre-Delay',
  'settings.eq_title': 'Equalizer',
  'settings.eq_band_aria': 'Equalizer {{freq}}',
  'settings.eq_bright': 'Brillant',
  'settings.eq_warm': 'Warm',
  'settings.eq_advanced': 'Erweitert',
  'settings.eq_off': 'Aus',
  'settings.lowpass': 'Tiefpass',
  'settings.highpass': 'Hochpass',
  'settings.surround_title': 'Virtueller Surround',
  'settings.bass_title': 'Virtueller Bass',
  'settings.exciter_title': 'Virtuelle Höhen',
  'settings.subwoofer_adjust': 'Subwoofer-Grenzfrequenz',
  'settings.subwoofer_cutoff': 'Subwoofer-Grenzfrequenz',
  'settings.default_0pct': 'Standard 0%',
  'settings.default_01s': 'Standard 0,1 s',
  'settings.default_20khz': 'Standard 20,0 kHz',
  'settings.default_20hz': 'Standard 20 Hz',
  'settings.default_120hz': 'Standard 120 Hz',
  'settings.default_5s': 'Standard 5,0 s',
  'settings.invite_code': 'Einladungscode',
  'settings.leave_session': 'Raum verlassen',
  'connect.rename_reserved': 'Dieser Nickname ist reserviert',
  'connect.rename_profanity': 'Der Nickname enthält unzulässige Begriffe',
  'settings.invite_share': 'Einladen & Teilen',
  'settings.subtab.general': 'Allgemein',
  'settings.subtab.audio': 'Audio',
  'settings.subtab.connect': 'Verbinden',
  'settings.subtab.help': 'Hilfe',

  // Player
  'player.no_media': 'Keine Medienwiedergabe',
  'player.select_file_hint': 'Wähle eine Datei oder öffne die Playlist',
  'player.wait_for_media_hint': 'Gestartete Medien laufen hier synchron',
  'player.visualizer': 'Audio-Visualisierung',
  'player.seek': 'Wiedergabeposition',
  'player.seek_unavailable_system_audio':
    'Während der Systemaudio-Freigabe ist Spulen nicht möglich',
  'player.live': 'Live',
  'player.go_live': 'Zur Liveübertragung',
  'player.volume': 'Lautstärke',
  'player.toggle_mute': 'Stummschalten',
  'player.fullscreen': 'Vollbild',
  'player.prev_track': 'Vorheriger Titel',
  'player.next_track': 'Nächster Titel',
  'player.play_aria': 'Wiedergabe',
  'player.repeat_off_aria': 'Wiederholung aus',
  'player.repeat_all_aria': 'Wiederholung aller Titel',
  'player.repeat_one_aria': 'Wiederholung des aktuellen Titels',
  'player.syncing_aria': 'Synchronisierung',
  'player.playback_control_required_tip': 'Berechtigung zur Wiedergabesteuerung erforderlich',
  'player.media_management_required_tip': 'Berechtigung zur Medienverwaltung erforderlich',
  'player.not_ready_tip': 'Noch nicht bereit',
  'player.track_unplayable_tip': 'Dieser Titel kann nicht abgespielt werden',
  'player.volume_locked_tip':
    'Einstellungssynchronisierung ausschalten, um nur dieses Gerät zu ändern',
  'player.playback_control_checking_tip': 'Berechtigung zur Wiedergabesteuerung wird geprüft',
  'player.media_management_checking_tip': 'Berechtigung zur Medienverwaltung wird geprüft',
  'player.admin_permission_checking_tip': 'Administratorrechte werden geprüft',
  'player.shuffle_mode': 'Zufallswiedergabe',
  'player.sync_compact': 'Sync',
  'player.sync_aria': 'Sync',
  'player.syncing_compact': 'Sync…',
  'player.play_media': 'Medien abspielen',
  'player.play_media_compact': 'Medien',
  'player.play_media_action': 'Medien abspielen',
  'player.add_media': 'Medien hinzufügen',
  'player.play_start': 'Zur Playlist hinzufügen',
  'player.select_media': 'Medium zum Abspielen auswählen',
  'player.play_together': 'Synchrone Wiedergabe',
  'player.play_speakers': 'Als Lautsprecher nutzen',
  'player.auto_sync_label': 'Auto (ms)',
  'player.manual_sync_label': 'Manueller Sync (ms)',
  'player.manual_sync_hint':
    'Drücke +, wenn dieses Gerät zu spät klingt, oder -, wenn es zu früh klingt',

  // Playlist
  'playlist.jump_to_current': 'Zum aktuell gespielten Titel springen',
  'playlist.item_tracks_aria': 'Titel in {{title}}',
  'playlist.reorder_handle': '{{title}} neu anordnen, Position {{position}}',
  'playlist.move_up': 'Nach oben verschieben',
  'playlist.move_down': 'Nach unten verschieben',
  'playlist.reorder_position': '{{title}}, Position {{position}} von {{total}}',
  'playlist.reorder_lifted':
    'Angehoben. {{title}}, Position {{position}} von {{total}}. Mit den Pfeiltasten oder den Schaltflächen „Nach oben verschieben“ und „Nach unten verschieben“ bewegen, zum Ablegen den Griff erneut drücken.',
  'playlist.reorder_dropped': 'Abgelegt. {{title}}, Position {{position}} von {{total}}',
  'playlist.reorder_cancelled':
    'Neuanordnung abgebrochen. {{title}}, Position {{position}} von {{total}}',
  'playlist.reorder_failed': 'Verschieben des Titels fehlgeschlagen',
  'playlist.repeat_all': 'Wiederholung aller Titel aktiviert',
  'playlist.repeat_one': 'Wiederholung des aktuellen Titels aktiviert',
  'playlist.repeat_off': 'Wiederholung deaktiviert',
  'playlist.shuffle_on': 'Zufallswiedergabe aktiviert',
  'playlist.shuffle_off': 'Zufallswiedergabe deaktiviert',
  'playlist.empty_hint': 'Noch keine Medien',
  'playlist.loading_info': 'Titelinformationen werden geladen...',
  'playlist.sub_load_failed':
    'Videoinformationen konnten nicht geladen werden. Drücke, um es erneut zu versuchen',
  'playlist.select_track': '{{title}} auswählen',
  'playlist.select_mode_hint': 'Diesen Titel auswählen und den Auswahlmodus starten',
  'playlist.deselect_all': 'Alle abwählen',
  'playlist.select_all': 'Alle auswählen',
  'playlist.selected_count': '{{count}} ausgewählt',
  'playlist.slots_title': 'Mehrere Playlists',
  'playlist.slots_subtitle':
    'Du kannst mehrere Playlists nutzen, um schnell zwischen Titelsammlungen zu wechseln.',
  'playlist.slot_tracks': '{{count}} Titel',
  'playlist.move_title': '{{count}} Titel verschieben',
  'playlist.copy_action': 'Kopieren',
  'playlist.move_action': 'Verschieben',
  'playlist.video_fallback': 'Wird geladen...',
  'playlist.track_fallback': 'Titel {{idx}}',
  'playlist.video_number': 'Video {{idx}}',
  'playlist.deferred_load_hint': 'Abspielen, um die vollständige Titelliste zu laden',
  'playlist.host_answer_pending':
    'Warten auf Antwort vom Host-Gerät\nDeine Anfrage wird eventuell erst später ausgeführt',
  'playlist.queue_full': 'Die Playlist ist voll',
  'playlist.mutation_retry': 'Die Playlist wurde geändert\nBitte versuche es erneut',
  'transfer.host_busy':
    'Der Host verarbeitet gerade eine andere Datei\nBitte versuche es gleich noch einmal',

  // Connect
  'connect.qr_title': 'Per QR oder Link einladen',
  'connect.invite_qr_aria': 'Einladungs-QR-Code',
  'connect.device_list': '{{count}} verbundene Geräte',
  'connect.administrator_list': '{{count}} Administratoren',
  'connect.room_owner_role': 'Raumbesitzer',
  'connect.administrator_role': 'Administrator',
  'connect.administrator_offline': 'Offline',
  'connect.administrator_settings_aria': 'Administratorrechte für {{name}} bearbeiten',
  'connect.administrator_revoke_aria': '{{name}} Administratorrechte entziehen',
  'connect.administrator_grant_aria': '{{name}} Administratorrechte erteilen',
  'connect.kick_member_aria': '{{name}} entfernen',
  'connect.kick_device_aria': '{{name}} entfernen',
  'connect.administrator_revoke_title': '{{name}} Administratorrechte entziehen?',
  'connect.administrator_revoke_message': 'Die Person wird dadurch nicht aus dem Raum entfernt.',
  'connect.permissions_title': 'Berechtigungen von {{name}}',
  'connect.permission_media_add': 'Medien verwalten',
  'connect.permission_playback_control': 'Wiedergabe steuern',
  'connect.permission_members_kick': 'Mitglieder entfernen',
  'connect.permission_chat_notice': 'Chat-Ankündigungen senden',
  'connect.permission_inherited': 'Enthalten',
  'connect.kick_member_message': 'Alle als {{name}} verbundenen Geräte entfernen?',
  'connect.device_toggle': 'Verbundene Geräte von {{name}}',
  'connect.device_label': 'Gerät ({{platform}}, {{code}})',
  'connect.device_label_other': 'Anderes Gerät ({{code}})',
  'connect.current_device': 'Dieses Gerät',
  'connect.no_session': 'Erstelle zuerst einen Raum',
  'connect.generating_qr': 'QR-Code wird erstellt...',
  'connect.qr_load_failed': 'QR-Code konnte nicht geladen werden',
  'connect.kick_title': 'Gerät entfernen',
  'connect.kick_member_title': 'Teilnehmer entfernen',
  'connect.kick_message': '{{name}} aus dem Raum entfernen?',
  'connect.kick_yes': 'Entfernen',
  'connect.kick_no': 'Nein',
  'connect.kicked_title': 'Entfernt',
  'connect.kicked_message': 'Der Host oder ein Administrator hat dich aus diesem Raum entfernt.',
  'connect.copy_invite_link': 'Einladung kopieren',
  'connect.link_copied': 'Einladungslink kopiert',
  'connect.code_copied': 'Einladungscode kopiert',
  'connect.room_password_title': 'Raumpasswort',
  'connect.room_password_on': 'Passwort angewendet',
  'connect.room_password_show': 'Passwort anzeigen',
  'connect.room_password_hide': 'Passwort verbergen',
  'connect.room_password_copied': 'Raumpasswort kopiert',
  'connect.room_password_invalid': 'Gib 8 Ziffern ein',
  'connect.room_password_disabled': 'Teilnehmer benötigen kein Raumpasswort mehr',
  'connect.room_password_apply_pending':
    'Das neue Passwort gilt, sobald die Verbindung wiederhergestellt ist',
  'connect.change_not_saved':
    'Die Raumeinstellungen haben sich geändert, daher wurde nichts gespeichert',
  'connect.pin_enabled_removed_message':
    'Der Host hat ein Raumpasswort festgelegt. Gib es ein, um wieder beizutreten.',
  'connect.pin_changed_removed_message':
    'Der Host hat das Raumpasswort geändert. Gib das neue Passwort ein, um wieder beizutreten.',
  'connect.signaling_healthy': 'Raumserver online',
  'connect.signaling_expired': 'Raumverbindung beendet',
  'connect.signaling_expired_detail':
    'Die Frist zum Wiederverbinden mit diesem Raum ist abgelaufen.\nDie aktuelle Wiedergabe läuft weiter. Wenn du erneut beitrittst, wirst du vom aktuellen Raum getrennt und die Wiedergabe wird gestoppt.',
  'connect.signaling_rejoin': 'Erneut beitreten',
  'connect.signaling_recovering': 'Wird neu verbunden…',
  'connect.signaling_failed': 'Serververbindung fehlgeschlagen',
  'connect.signaling_recover_action': 'Neu verbinden',
  'connect.signaling_recovery_wait': 'Der Raumserver wird erneut geprüft.',
  'connect.signaling_reconnecting':
    'Verbindung zum Raumserver wird wiederhergestellt · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Verbindung zum Raumserver wiederhergestellt.',
  'connect.signaling_exhausted':
    'Der Raumserver antwortet nicht.\nNeue Teilnehmer können sich nicht verbinden.',
  'connect.signaling_exhausted_device':
    'Dieses Gerät kann den Raumserver nicht erreichen.\nBitte prüfe deine Internetverbindung.',
  'connect.signaling_retry': 'Wiederholen',
  'connect.signaling_restart': 'Raum neu starten',
  'connect.signaling_new_room': 'Neuen Raum starten',

  // Setup and demo
  'setup.host_button': 'Raum erstellen',
  'setup.guest_button': 'Einem Raum beitreten',
  'setup.demo_button': 'App entdecken',
  'demo.prompt_title': 'MUSIXQUARE erleben',
  'demo.prompt_message': 'Willkommen! Bereit für eine kurze Tour durch unsere Funktionen?',
  'demo.prompt_cta': 'Tour starten',
  'demo.prompt_later': 'Später',
  'demo.try_later_toast': 'Du kannst die Tour jederzeit über die Hilfe starten',
  'demo.track_info': 'Titelinfo',
  'demo.exit': 'Tour beenden',
  'demo.credit': 'Demo-Titel',
  'demo.role_title': 'Rolle dieses Geräts festlegen',
  'demo.effects_title': 'Effekte ausprobieren',
  'demo.reverb': 'Hall',
  'demo.bass_boost': 'Bassboost',
  'demo.treble_boost': 'Höhenboost',
  'demo.surround': 'Surround',
  'demo.role_bass_short': 'Bass',
  'demo.role_center_short': 'Mitte',
  'demo.step_nav_label': 'Tour-Schritte',
  'demo.step_connect': '1. Verbinden',
  'demo.step_role': '2. Rolle',
  'demo.step_effects': '3. Effekte',
  'demo.step_finish': '4. Beenden',
  'demo.session_title': 'Dein Raum: {{code}}',
  'demo.session_subtitle': 'Du kannst jederzeit ein weiteres Gerät einladen.',
  'demo.session_body_connected':
    '{{count}} Geräte sind gerade verbunden.\nLege für jedes Gerät eine Rolle fest.',
  'demo.session_body_alone':
    'Gerade ist nur dieses Gerät verbunden.\nLade jetzt ein weiteres Gerät ein.',
  'demo.effects_step_title': 'Gestalte dein eigenes Premium-Klangerlebnis.',
  'demo.effects_step_subtitle':
    'Du kannst diese erweiterten Klangeinstellungen jederzeit in den Optionen feinabstimmen.',
  'demo.finish_step_title': 'Alles bereit!',
  'demo.finish_step_subtitle': 'Leg direkt los und starte die gemeinsame Wiedergabe!',
  'demo.track_list_label': 'Demo-Titelliste',
  'demo.host_only_exit': 'Nur der Host kann dies drücken',
  'demo.host_only_tip': 'Nur für den Host',
  'demo.host_ended': 'Der Host hat die Tour beendet',
  'demo.external_playback_stopped':
    'Die Tour hat die aktuelle YouTube- oder Systemaudio-Wiedergabe gestoppt',
  'setup.how_to_connect': 'So verbindest du dich',
  'setup.set_role': 'Geräterolle festlegen',
  'setup.what_sound': 'Was soll dieses Gerät wiedergeben?',
  'setup.change_later': 'Du kannst es später in den Optionen ändern.',
  'setup.welcome_title': 'Willkommen',
  'setup.join_session_subtitle': 'Du trittst gleich Raum {{code}} bei.',
  'setup.select_role': 'Bitte wähle eine Rolle',
  'setup.select_role_alt': 'Bitte wähle eine Rolle',
  'setup.greeting': 'Hallo!',
  'setup.hello_select_role': 'Erstelle einen Raum oder tritt einem bei.',
  'setup.enter_code': '6-stelligen Einladungscode eingeben',
  'setup.enter_host_code': 'Einladungscode eingeben',
  'setup.enter_host_code_alt': 'Scanne den QR-Code oder gib den Code ein.',
  'setup.scan_qr': 'QR-Code scannen',
  'setup.camera_permission_denied':
    'Keine Kameraberechtigung\nErlaube sie in den Browsereinstellungen oder gib den Code ein',
  'setup.camera_not_found': 'Keine verwendbare Kamera gefunden\nGib den Code ein',
  'setup.camera_unavailable': 'Kamera konnte nicht gestartet werden\nGib den Code ein',
  'setup.camera_stream_stalled':
    'Die Kameravorschau wurde nicht gestartet\nÖffne die App im Browser oder gib den Code ein',
  'setup.connect_devices': 'Verbinde jetzt weitere Geräte.',
  'setup.enter_code_connect': 'Einladungscode',
  'setup.last_step': 'Los geht’s!',
  'setup.joining': 'Beitreten...',
  'setup.six_digit_enter': 'Gib die 6-stellige Zahl ein',

  // Help
  'help.need_help': 'Brauchst du Hilfe?',
  'help.install_app': 'Web-App installieren',
  'help.local_recommended': 'Lokales Netzwerk empfohlen',
  'help.connect_all_wifi': 'Verbindungen im selben Netzwerk sind am zuverlässigsten',
  'help.local_file': 'Lokale Datei wählen',
  'help.load_local': 'Lokale Datei laden',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects': 'Im YouTube-Modus sind Rollen und Audioeffekte nicht verfügbar.',
  'help.media_synced_detail':
    'Das ausgewählte Medium wird gleichzeitig auf allen verbundenen Geräten abgespielt.',
  'help.wifi_hotspot': 'Auch ein Hotspot kann alle ins gleiche Netzwerk bringen',

  // YouTube
  'youtube.enter_link': 'YouTube-Link eingeben',
  'youtube.enter_source': 'YouTube-Link oder Suchbegriff',
  'youtube.enter_link_prompt': 'YouTube-Link oder Suchbegriff eingeben',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'YouTube gemeinsam ansehen',
  'youtube.ready': 'YouTube ist bereit!\nDrücke auf Wiedergabe',
  'youtube.thumbnail': 'YouTube-Vorschaubild',
  'youtube.load_fail': 'YouTube konnte nicht geladen werden\nBitte prüfe deine Internetverbindung',
  'youtube.video_unavailable': 'Video nicht verfügbar, springe zum nächsten Titel',
  'youtube.device_unavailable': 'Dieses Gerät kann dieses Video nicht abspielen',
  'youtube.device_unavailable_next':
    'Dieses Gerät kann dieses Video nicht abspielen\nVersuche es mit dem nächsten Titel',
  'youtube.video_unplayable': 'Dieses Video kann nicht abgespielt werden',
  'youtube.load_timeout': 'Das Laden von YouTube hat zu lange gedauert\nBitte erneut versuchen',
  'youtube.invalid_link': 'Ungültiger YouTube-Link',
  'youtube.effects_disabled': 'YouTube gemeinsam ansehen\nErweiterte Audioeffekte sind deaktiviert',
  'youtube.enter_link_placeholder': 'Video- oder Playlist-Link eingeben',
  'youtube.enter_source_toast': 'YouTube-Link oder Suchbegriff eingeben',
  'youtube.fetching_info': 'Videoinformationen werden geladen...',
  'youtube.fetch_failed': 'Videoinformationen konnten nicht geladen werden',
  'youtube.link_refused':
    'Dieser Link kann nicht hinzugefügt werden\nEr ist vielleicht privat, gelöscht oder außerhalb von YouTube nicht erlaubt',
  'youtube.playlist_too_long':
    'Die Playlist ist zu lang\nBis zu 5.000 Videos können hinzugefügt werden',
  'youtube.playlist_name_unknown': 'Name der Playlist unbekannt, sie kann aber hinzugefügt werden',
  'youtube.playlist_refused_video_added':
    'Playlist konnte nicht geladen werden, nur dieses Video wird hinzugefügt',
  'youtube.enter_link_toast': 'Bitte YouTube-Link eingeben',
  'youtube.tap_to_play': 'ZUM ABSPIELEN TIPPEN',
  'youtube.added_to_playlist': 'Zur Playlist hinzugefügt',
  'youtube.search_button': 'Suchen',
  'youtube.search_prompt': 'Drücke die Eingabetaste oder „Suchen“, um Videos zu finden',
  'youtube.search_prompt_long':
    'Drücke die Eingabetaste oder „Suchen“, um mit den ersten 120 Zeichen zu suchen',
  'youtube.searching': 'YouTube wird durchsucht...',
  'youtube.search_no_results': 'Keine Videos gefunden',
  'youtube.search_failed': 'YouTube konnte nicht durchsucht werden\nVersuche es gleich erneut',
  'youtube.search_limited':
    'Die Suche ist gerade nicht verfügbar\nFüge einen YouTube-Link ein, um ihn hinzuzufügen',
  'youtube.search_selected': 'Ausgewähltes Video kann hinzugefügt werden',
  'youtube.search_results': 'YouTube-Suchergebnisse',
  'youtube.live_sync_warning': 'Livestreams lassen sich schwer präzise synchronisieren',

  // Network
  'network.disconnected': 'Getrennt',
  'network.cant_join': 'Raum nicht gefunden.\nBitte prüfe dein Netzwerk.',
  'network.session_full': 'Der Raum ist voll',
  'network.session_full_detail':
    'In diesem Raum sind bereits 100 Geräte verbunden, einschließlich des Hosts.',
  'network.op_granted': 'Administratorrechte erteilt',
  'network.op_revoked': 'Administratorrechte entzogen',
  'network.op_ended_by_login':
    '{{name}} hat sich angemeldet und hat keine Administratorrechte mehr',

  // Transfer
  'transfer.demo_loading': 'Demo-Titel wird vom Server geladen...',
  'transfer.demo_loaded': 'Demo-Titel bereit',
  'transfer.demo_load_fail': 'Die Tour konnte nicht geladen werden\nVersuche es gleich erneut',
  'transfer.demo_loading_short': 'Demo-Titel wird geladen...',
  'transfer.file_requesting': 'Datei wird angefordert...',
  'transfer.file_sending': 'Datei wird gesendet…',
  'transfer.file_wait': 'Warten auf Datei...\nBitte kurz warten',
  'share.remote.uploading': 'Datei wird hochgeladen...',
  'share.remote.upload_ready': 'Netzwerkübergreifende Freigabe bereit',
  'share.remote.waiting': 'Warten auf die freigegebene Datei...',
  'share.remote.downloading': 'Freigegebene Datei wird heruntergeladen...',
  'share.remote.upload_failed': 'Netzwerkübergreifende Dateifreigabe fehlgeschlagen: {{msg}}',
  'share.remote.retry_message':
    'Teilnehmer aus anderen Netzwerken können diesen Titel nicht hören. Erneut versuchen?',
  'share.remote.timeout': 'Zeitüberschreitung bei der netzwerkübergreifenden Dateifreigabe',
  'share.remote.too_large': 'Datei zu groß (max. 200 MB)',
  'share.remote.network_error': 'Netzwerkfehler während der netzwerkübergreifenden Freigabe',
  'share.remote.download_network_error':
    'Netzwerkfehler beim Download der Datei\nTritt dem Raum erneut bei, um es noch einmal zu versuchen',
  'share.remote.rate_limited':
    'Zu viele Uploads für die netzwerkübergreifende Freigabe\nBitte gleich erneut versuchen',
  'share.remote.upload_limited':
    'Upload-Limit für Dateien erreicht\nWarte höchstens eine Stunde und versuche es dann erneut',
  'share.remote.quota_reached':
    'Speicherlimit für die netzwerkübergreifende Freigabe erreicht\nWarte höchstens eine Stunde und versuche es dann erneut',
  'share.remote.expired':
    'Der Link zur freigegebenen Datei ist abgelaufen\nTritt dem Raum erneut bei, um es noch einmal zu versuchen',
  'share.remote.unavailable':
    'Netzwerkübergreifende Freigabe fehlgeschlagen\nBitte gleich erneut versuchen',
  'transfer.preload_fail':
    'Der Titel konnte nicht geladen werden\nDie Dateiübertragung wird erneut versucht',
  'transfer.download_finishing': 'Download wird abgeschlossen...',
  'transfer.preparing_next': 'Nächster Titel wird vorbereitet...',
  'transfer.preparation_delayed':
    'Die Vorbereitung dauert länger...\nDie Datei wird beim Host erneut angefordert',
  'transfer.receiving': 'Empfangen...',
  'transfer.check_conn_type': 'Verbindung wird geprüft...',
  'transfer.preload_pending': 'Warten auf das Vorladen: {{name}}',
  'transfer.preparing_name': 'Vorbereitung: {{name}}',
  'transfer.recovery_failed':
    'Download der Datei fehlgeschlagen\nTritt dem Raum erneut bei, um es noch einmal zu versuchen',
  'transfer.source_unreadable':
    'Die Datei für die Teilnehmer kann nicht gelesen werden\nBitte füge den Titel erneut hinzu',

  // System Audio Sharing
  'system_audio.button': 'Systemaudio',
  'system_audio.button_preparing': 'Freigabe wird vorbereitet...',
  'system_audio.host_tab_only_tip': 'Nur über den Tab, der den Raum geöffnet hat',
  'system_audio.sharing': 'Systemaudio wird geteilt',
  'system_audio.receiving': 'Systemaudio wird empfangen',
  'system_audio.owner_active': '{{name}} teilt Systemaudio',
  'system_audio.host_active': 'Der Host teilt Systemaudio',
  'system_audio.owner_preparing': '{{name}} bereitet die Systemaudio-Freigabe vor',
  'system_audio.pro_preparing': 'Systemaudio-Freigabe wird vorbereitet',
  'system_audio.pro_releasing':
    'Deine letzte Freigabe wird noch beendet\nBitte versuche es gleich noch einmal',
  'system_audio.pro_publish_failed': 'Systemaudio-Freigabe konnte nicht gestartet werden',
  'system_audio.connection_unstable':
    'Die Systemaudio-Verbindung zu {{name}} ist instabil\nVerbindung wird wiederhergestellt',
  'system_audio.capture_denied': 'Audiofreigabe wurde abgebrochen',
  'system_audio.no_audio_track':
    'Audio war im Freigabefenster nicht aktiviert\nBitte aktivieren und erneut versuchen',
  'system_audio.no_audio_window':
    'Aus diesem Fenster kommt kein Ton\nWähle einen Browser-Tab oder den ganzen Bildschirm',
  'system_audio.stop': 'Freigabe stoppen',
  'system_audio.stop_compact': 'Stoppen',
  'system_audio.started':
    'Systemaudio kann eine leichte Verzögerung haben\nStelle diesen Computer so leise wie möglich',
  'system_audio.stopped': 'Systemaudio-Freigabe beendet\nPlaylist wird fortgesetzt',
  'system_audio.ended': 'Systemaudio-Freigabe beendet',
  'system_audio.host_channel_locked':
    'Rollen können während der Systemaudio-Freigabe nicht geändert werden',
  'system_audio.effects_guest_only':
    'Systemaudio wird geteilt\nEffekte werden nur auf den Geräten der Teilnehmer angewendet',
  'system_audio.volume_guest_only':
    'Systemaudio wird geteilt\nDie App-Lautstärke gilt nur für die Geräte der Teilnehmer',
  'system_audio.desktop_only':
    'Nur auf Computern mit Chromium-basiertem Browser verfügbar (Chrome, Edge usw.)',
  'system_audio.desktop_only_tip': 'Nur auf Computern mit Chromium-basiertem Browser verfügbar',
  'system_audio.receive_failed':
    'Systemaudio konnte nicht empfangen werden\nBitte den Host, die Freigabe neu zu starten',
  'system_audio.listener_unreached':
    'Einige Geräte empfangen kein Systemaudio\nBeende die Freigabe und starte sie neu',
  'system_audio.remote_receive_limit':
    'Der Empfang von Systemaudio wurde nach 2 Stunden beendet\nTritt dem Raum erneut bei, um weiterzuhören',
  'system_audio.device_limit':
    'Systemaudio unterstützt bis zu {{count}} Geräte\nDieses Gerät zählt mit',
  'system_audio.device_limit_stopped':
    'Systemaudio-Freigabe beendet\nMehr als {{count}} Geräte sind verbunden',
  'system_audio.duration_limit_stopped':
    'Systemaudio-Freigabe wurde nach 2 Stunden\nautomatisch beendet',
  'system_audio.duration_limit_soon': 'Systemaudio-Freigabe wird in 5 Minuten\nautomatisch beendet',
  'system_audio.connection_lost_stopped':
    'Verbindung unterbrochen, Systemaudio-Freigabe beendet\nStarte die Freigabe neu, um fortzufahren',
  'system_audio.owner_only_stopped':
    'Systemaudio-Freigabe beendet\nNur der Raumbesitzer kann es freigeben',

  // Toast
  'toast.screensaver_youtube':
    'Während der YouTube-Wiedergabe ist der Bildschirmschoner nicht verfügbar',
  'toast.device_disconnected': '{{name}} getrennt',
  'toast.devices_disconnected': '{{count}} Geräte getrennt',
  'toast.device_conn_error': 'Verbindungsfehler bei {{name}}',
  'toast.device_kicked': '{{name}} wurde entfernt',
  'toast.physical_device_kicked': '{{name}} wurde entfernt',
  'toast.already_left_room': '{{name}} hat den Raum bereits verlassen',
  'toast.administrator_already_revoked': 'Administratorrechte wurden bereits entzogen',
  'toast.remote_decode_device_wait':
    'Ein Gerät konnte diesen Titel nicht abspielen\nDie Wiedergabe läuft für die anderen weiter',
  'toast.added_tracks': '{{count}} Titel hinzugefügt',
  'toast.tracks_left_out_full': 'Nicht hinzugefügt, weil die Playlist voll ist: {{count}}',
  'toast.deleted_tracks': '{{count}} Titel gelöscht',
  'toast.copied_tracks': '{{count}} Titel kopiert',
  'toast.moved_tracks': '{{count}} Titel verschoben',
  'toast.preparing': 'Wird vorbereitet: {{name}}',
  'toast.file_save_error': 'Fehler beim Speichern der Datei: {{name}}',
  'toast.preparing_next': 'Nächster Titel wird vorbereitet... ({{name}})',
  'toast.file_read_error': 'Dateilesefehler: {{name}}',
  'toast.host_ended_connection': 'Der Host hat die Verbindung beendet',
  'toast.host_background_blocked':
    'Das Host-Gerät ist im Hintergrund\nDu kannst wieder steuern, sobald der Host die App öffnet',
  'toast.host_demo_blocked':
    'Der Host führt gerade die Tour durch\nBitte versuche es nach dem Ende erneut',
  'toast.host_unresponsive_chat':
    'Nachricht konnte nicht gesendet werden\nDas Host-Gerät antwortet nicht',
  'toast.host_unresponsive_blocked':
    'Anfrage konnte nicht gesendet werden\nDas Host-Gerät antwortet nicht',
  'toast.host_audio_stopped':
    'Der Ton auf dem Host-Gerät ist angehalten\nDie Wiedergabe startet, sobald der Host den Ton aktiviert',
  'toast.offline_chat':
    'Nachricht konnte nicht gesendet werden\nBitte prüfe deine Internetverbindung',
  'toast.offline_blocked':
    'Anfrage konnte nicht gesendet werden\nBitte prüfe deine Internetverbindung',
  'toast.announcement_available': 'Neue Ankündigung\nSieh im Chat nach',
  'toast.copy_failed': 'Kopieren fehlgeschlagen',
  'toast.email_copied': 'E-Mail-Adresse kopiert!',
  'toast.settings_sync_enabled': 'Die Einstellungssynchronisierung ist aktiviert',
  'toast.settings_sync_admin_required':
    'Die Einstellungssynchronisierung ist aktiviert\nNur für dieses Gerät: in den Optionen ausschalten',
  'toast.language_load_failed':
    'Sprache konnte nicht geladen werden\nBitte prüfe deine Internetverbindung',
  'toast.virtual_bass_on': 'Virtueller Bass ist aktiviert',
  'toast.virtual_bass_off': 'Virtueller Bass ist deaktiviert',
  'toast.virtual_treble_on': 'Virtuelle Höhen sind aktiviert',
  'toast.virtual_treble_off': 'Virtuelle Höhen sind deaktiviert',
  'toast.virtual_surround_on': 'Virtueller Surround ist aktiviert',
  'toast.virtual_surround_off': 'Virtueller Surround ist deaktiviert',
  'toast.virtual_effects_off': 'Alle virtuellen Effekte sind deaktiviert',
  'toast.media_management_required': 'Berechtigung zur Medienverwaltung erforderlich',
  'toast.playback_control_required': 'Berechtigung zur Wiedergabesteuerung erforderlich',
  'toast.member_management_required': 'Berechtigung zum Entfernen von Mitgliedern erforderlich',
  'toast.chat_notice_required': 'Berechtigung zum Senden von Chat-Ankündigungen erforderlich',
  'toast.room_owner_required': 'Nur der Raumbesitzer kann dies ändern',
  'toast.media_management_checking':
    'Berechtigung zur Medienverwaltung wird geprüft\nBitte versuche es gleich noch einmal',
  'toast.playback_control_checking':
    'Berechtigung zur Wiedergabesteuerung wird geprüft\nBitte versuche es gleich noch einmal',
  'toast.member_management_checking':
    'Berechtigung zum Entfernen von Mitgliedern wird geprüft\nBitte versuche es gleich noch einmal',
  'toast.chat_notice_checking':
    'Berechtigung zum Senden von Chat-Ankündigungen wird geprüft\nBitte versuche es gleich noch einmal',
  'toast.admin_permission_checking':
    'Administratorrechte werden geprüft\nBitte versuche es gleich noch einmal',
  'toast.room_owner_checking':
    'Rechte des Raumbesitzers werden geprüft\nBitte versuche es gleich noch einmal',
  'toast.host_checking': 'Rechte des Hosts werden geprüft\nBitte versuche es gleich noch einmal',
  'toast.system_audio_owner_required':
    'Nur der Host kann Systemaudio teilen\nNutze den Tab, der den Raum geöffnet hat',
  'toast.host_setting_required': 'Nur der Host kann diese Einstellung ändern',
  'toast.no_tracks': 'Keine Titel zum Abspielen',
  'toast.add_media_to_play': 'Bitte Medien hinzufügen',
  'toast.no_invite_code': 'Noch kein Einladungscode',
  'toast.cant_select_file': 'Datei kann nicht ausgewählt werden',
  'toast.unsupported_files_excluded': 'Nicht unterstützte Dateien übersprungen: {{count}}',
  'toast.oversized_files_excluded': 'Übersprungene Dateien über 200 MB: {{count}}',
  'toast.no_supported_audio_files':
    'Keine unterstützten Audiodateien gefunden\nWähle zum Beispiel eine mp3-, m4a- oder wav-Datei aus',
  'toast.folders_not_added':
    'Ordner können nicht hinzugefügt werden\nWähle die Dateien im Ordner aus',
  'toast.sync_reset': 'Manueller Sync auf 0 zurückgesetzt',
  'toast.stop_sent': 'Stoppanfrage gesendet',
  'toast.hprecision_sync': 'Audio wird vorbereitet…',
  'toast.file_ready': 'Deine Datei ist bereit!\nDrücke auf Wiedergabe',
  'toast.file_ready_too_large_for_some':
    'Deine Datei ist bereit!\nEinige Teilnehmer können sie nicht empfangen, weil sie über 200 MB hat',
  'toast.many_local_participants':
    'Im selben Netzwerk sind mehr als 8 Teilnehmergeräte\nAb der nächsten Datei kann es länger dauern, bis Dateien bei ihnen ankommen',
  'toast.sync_not_in_system_audio': 'Sync ist im Systemaudio-Freigabemodus nicht verfügbar',
  'toast.sync_not_ready': 'Noch nicht bereit\nVersuche es gleich erneut',
  'toast.sync_no_media':
    'Keine Medien zum Synchronisieren\nWähle zuerst ein Medium zur Wiedergabe aus',
  'toast.track_unplayable_here':
    'Dieses Gerät kann den aktuellen Titel nicht abspielen\nTritt dem Raum erneut bei, um es noch einmal zu versuchen',
  'toast.host_ad': 'Der Host scheint eine Werbung anzusehen',
  'toast.yt_sync_start': 'Synchronisierung...',
  'toast.yt_rendezvous_start': 'Abgleich mit dem Host...',
  'toast.yt_rendezvous_done': 'Synchronisierung abgeschlossen',
  'toast.yt_rendezvous_host_paused':
    'Die Wiedergabe des Hosts ist pausiert; nur die Position wurde angeglichen',
  'toast.yt_rendezvous_no_data': 'Noch keine Wiedergabedaten vom Host\nVersuche es gleich erneut',
  'toast.yt_rendezvous_timeout': 'Synchronisierung fehlgeschlagen\nGleich erneut versuchen',
  'toast.yt_manual_sync_prompt':
    'Automatische Synchronisierung wurde gerade versucht\nWenn es noch verzögert wirkt, passe den Wert jetzt an',
  'toast.playlist_ended': 'Das letzte Medium ist zu Ende',
  'toast.connection_closing': 'Verbindung verloren, Einstellung nicht synchronisiert',
  'toast.host_changed_setting': 'Lautstärke oder Audioeffekte des Raums wurden geändert',
  'toast.session_mismatch': 'Die Dateiübertragung wird erneut versucht',

  // Error
  'error.https_required': 'HTTPS erforderlich: funktioniert nur über eine sichere Verbindung',
  'error.browser_update': 'Bitte aktualisiere deinen Browser auf eine aktuelle Version.',
  'error.load_failed': 'Laden fehlgeschlagen: {{msg}}',
  'error.track_unplayable': 'Dieser Titel kann nicht abgespielt werden',
  'error.long_file_format':
    'Dieses Gerät kann lange Dateien in diesem Format nicht abspielen\nDateien in MP3, FLAC, WAV oder AAC lassen sich abspielen',
  'error.audio_decode_fail': 'Der Titel konnte nicht abgespielt werden',
  'error.all_tracks_failed': 'Keine abspielbaren Titel in der Playlist',
  'error.audio_engine_prepare': 'Audio-Engine konnte nicht vorbereitet werden',
  'error.session_create_fail': 'Raum konnte nicht erstellt werden',
  'error.network_generic': 'Ein Netzwerkfehler ist aufgetreten',
  'error.session_handshake_failed':
    'Die Verbindung zum Raum konnte nicht hergestellt werden. Lade die Seite auf beiden Geräten neu und versuche es erneut.',
  'error.host_unreachable':
    'Keine Verbindung zum Host-Gerät möglich\nVersuche ein anderes Netzwerk oder bitte den Host, die App zu öffnen',
  'error.host_disconnected': 'Vom Host getrennt',
  'error.host_conn_error': 'Beim Verbinden mit dem Host ist ein Fehler aufgetreten',
  'error.connect_failed': 'Verbindung fehlgeschlagen',
  'error.peer_not_ready': 'Die Verbindung zwischen den Geräten ist noch nicht bereit',
  'error.network_init_failed': 'Netzwerkinitialisierung fehlgeschlagen',
  'error.no_host_id': 'Keine Host-ID gefunden',
  'error.peer_unavailable': 'Raum nicht gefunden\nBitte Code erneut prüfen',
  'error.host_left':
    'Der Host scheint den Raum verlassen zu haben\nÖffnet der Host einen neuen Raum, tritt mit dem neuen Code bei',
  'error.host_away': 'Der Host ist gerade nicht verbunden\nBitte versuche es gleich noch einmal',
  'error.network_issue': 'Es liegt ein Netzwerkproblem vor\nBitte prüfe deine Internetverbindung',
  'error.signal_server_fail':
    'Der Raumserver ist nicht erreichbar\nBitte versuche es gleich noch einmal',
  'error.service_maintenance':
    'Der Dienst wird gerade gewartet\nBitte versuche es gleich noch einmal',
  'error.server_disconnected': 'Vom Server getrennt',
  'error.session_id_unavailable': 'Raum-ID ist nicht verfügbar\nBitte erneut versuchen',
  'error.webrtc_failed':
    'Die Geräte konnten nicht verbunden werden\nVersuche es mit einem anderen Netzwerk oder Browser',
  'error.browser_unsupported':
    'Dieser Browser unterstützt keine Echtzeitverbindungen\nVersuche es mit dem neuesten Chrome oder Safari',
  'error.ssl_required': 'Eine sichere Verbindung (HTTPS) ist erforderlich',
  'error.room_password_required': 'Für diesen Raum ist ein Passwort erforderlich.',
  'error.room_password_invalid': 'Raumpasswort stimmt nicht überein.',

  // Dialog
  'dialog.large_room_file.title': 'Dateifreigabe in einem großen Raum',
  'dialog.large_room_file.message':
    'Im selben Netzwerk sind mehr als 8 Teilnehmergeräte, deshalb werden Dateien über einen Internetserver gesendet. Das kann länger dauern.\n\nFortfahren?',
  'dialog.continue': 'Fortfahren',
  'dialog.file_drop.title': 'Lokale Dateien hinzufügen',
  'dialog.file_drop.message': '{{count}} Dateien hinzufügen?',
  'dialog.file_drop.unsupported_notice':
    '{{count}} nicht unterstützte Dateien werden nicht hinzugefügt.',
  'dialog.file_drop.folder_notice': 'Ordner werden nicht hinzugefügt.',
  'dialog.return_home_title': 'Raum verlassen',
  'dialog.return_home_msg': 'Zum Startbildschirm zurückkehren?',
  'dialog.return_home_detail': 'Du wirst vom aktuellen Raum getrennt.',
  'dialog.return_home_host_detail':
    'Wenn du gehst, wird der Raum geschlossen und alle werden getrennt.',
  'dialog.return_home_uploads': 'Der Upload von {{count}} Titeln wird abgebrochen.',
  'dialog.leaving_session': 'Raum wird verlassen...',
  'dialog.refreshing_session': 'Raum wird aktualisiert...',
  'dialog.background_resume_title': 'Die App war kurz im Hintergrund',
  'dialog.audio_recovery_title': 'Die Audiowiedergabe wurde unerwartet angehalten',
  'dialog.audio_recovery_message':
    'Dieses Gerät gibt keinen Ton aus. Drücke unten auf die Taste, um den Ton wieder zu aktivieren. Die Raumverbindung bleibt bestehen.',
  'dialog.audio_recovery_action': 'Ton aktivieren',
  'dialog.background_resume_message':
    'Wenn die Wiedergabe nicht synchron läuft oder kein Ton zu hören ist, schließe die App vollständig und öffne sie erneut.',
  'dialog.background_resume_host_message':
    'Wenn Sync nicht stimmt oder kein Audio spielt, pausiere die Wiedergabe und starte sie erneut.\nWenn du die App schließt, wird der Raum geschlossen und alle werden getrennt.',
  'dialog.background_resume_sync_fallback_message':
    'Wenn die Wiedergabe nicht synchron läuft oder kein Ton zu hören ist, schließe die App vollständig und öffne sie erneut.',
  'dialog.got_it': 'Verstanden',
  'dialog.continue_using': 'Weiter',
  'dialog.leave_session': 'Verlassen',
  'dialog.host_unresponsive_title': 'Keine Antwort vom Host-Gerät',
  'dialog.host_unresponsive_message':
    'Prüfe, ob MUSIXQUARE auf dem Host-Gerät geöffnet ist.\nDu kannst weiter warten oder den Raum verlassen.',
  'dialog.offline_message':
    'Bitte prüfe deine Internetverbindung.\nDu kannst weiter warten oder den Raum verlassen.',
  'dialog.keep_waiting': 'Weiter warten',
  'dialog.keep_open_title': 'Lass die App geöffnet',
  'dialog.keep_open_message':
    'YouTube-Titel können aussetzen oder aus dem Sync geraten, wenn du zu einer anderen App wechselst oder der Bildschirm ausgeht.\nGeht das Host-Gerät in den Hintergrund, kann der ganze Raum stoppen.',
  'dialog.keep_open_message_pro':
    'YouTube-Titel können aussetzen oder aus dem Sync geraten, wenn du zu einer anderen App wechselst oder der Bildschirm ausgeht.',
  'dialog.sw_update_title': 'Update',
  'dialog.sw_update_msg': 'Eine neue Version ist bereit\nAktualisiere die Seite, um sie anzuwenden',
  'dialog.sw_update_apply': 'Anwenden',
  'dialog.sw_update_apply_msg':
    'Eine neue Version ist bereit.\nBeim Anwenden wird die Seite neu geladen.',
  'dialog.sw_update_room_host_msg':
    'Eine neue Version ist bereit.\nZum Anwenden musst du den Raum neu öffnen.',
  'dialog.sw_update_room_guest_msg':
    'Eine neue Version ist bereit.\nZum Anwenden musst du dem Raum erneut beitreten.',
  'dialog.feature_refresh_title': 'Aktualisierung erforderlich',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE wurde aktualisiert.\nAktualisiere die Seite, um es wie gewohnt weiter zu nutzen.',
  'dialog.feature_refresh_offline_msg':
    'Es liegt ein Netzwerkproblem vor.\nBitte prüfe deine Internetverbindung.',
  'dialog.feature_refresh_room_host_note': 'Nach dem Aktualisieren musst du den Raum neu öffnen.',
  'dialog.feature_refresh_room_guest_note':
    'Nach dem Aktualisieren musst du dem Raum erneut beitreten.',
  'dialog.reconnect_ask': 'Möchtest du dich erneut verbinden?',
  'dialog.host_lost_msg':
    'Der Host hat den Raum verlassen, oder die Internetverbindung ist abgebrochen.',
  'dialog.last_message_unconfirmed': 'Deine letzte Nachricht wurde möglicherweise nicht zugestellt',
  'dialog.reconnect': 'Neu verbinden',
  'dialog.go_back': 'Zurück',
  'dialog.step_next': 'Weiter',
  'dialog.step_back': 'Zurück',
  'dialog.room_password_title': 'Raumpasswort eingeben',
  'dialog.room_password_msg': 'Für den Beitritt zu diesem Raum ist ein Passwort erforderlich.',
  'dialog.room_password_retry_msg': 'Das Passwort stimmt nicht',
  'dialog.room_password_timeout_msg':
    'Die Verbindung hat zu lange gedauert. Gib das Passwort erneut ein.',
  'dialog.room_password_placeholder': '8-stelliges Passwort',
  'dialog.room_password_rate_limited':
    'Du hast das Passwort zu oft falsch eingegeben\nVersuche es in {{count}} Minuten erneut',
  'dialog.room_password_rate_limited_later':
    'Du hast das Passwort zu oft falsch eingegeben\nVersuche es etwas später erneut',
  'dialog.session_lost_msg':
    'Die App wurde in den Ruhezustand versetzt oder hat die Verbindung verloren. Dieses Gerät wurde daher von den anderen getrennt. Starte neu, um einen neuen Raum zu öffnen.',
  'dialog.session_lost_guest_msg':
    'Die App wurde in den Ruhezustand versetzt oder hat die Verbindung verloren. Dieses Gerät wurde daher von den anderen getrennt. Starte neu, um diesem Raum wieder beizutreten.',
  'dialog.session_lost_btn': 'Neu starten',

  // ─── PRO Rooms ──────────────────────────────────────────────
  'pro.activation_account_title': 'Konto für diesen PRO-Raum wählen',
  'pro.activation_account_message': 'Diesen Raum für das Konto „{{name}}“ registrieren?',
  'pro.activation_account_login_message':
    'Melde dich mit dem Konto an, für das du diesen Raum registrieren möchtest.',
  'pro.activation_account_continue': 'Registrieren',
  'pro.activation_account_switch': 'Anderes Konto',
  'pro.activation_account_unavailable':
    'Dein Konto konnte nicht überprüft werden. Bitte versuche es gleich noch einmal.',
  'pro.claim_retry_title': 'PRO-Link erneut versuchen?',
  'pro.claim_retry_message':
    'Die Verbindung wurde unterbrochen. Der Link bleibt auf diesem Bildschirm sicher gespeichert, sodass du es erneut versuchen kannst.',
  'pro.claim_unavailable_title': 'Dieser Link kann nicht mehr verwendet werden',
  'pro.claim_login_title': 'Bitte zuerst anmelden',
  'pro.claim_login_button': 'Anmelden',
  'pro.claim_login_message':
    'Melde dich mit dem Konto an, das diesen PRO-Raum besitzen soll, und schließe die Nickname-Einrichtung ab. Der Link bleibt nur im Speicher dieses Tabs.',
  'pro.claim_popup_blocked_message':
    'Dein Browser hat das Anmeldefenster blockiert. Erlaube Pop-ups für MUSIXQUARE und versuche es erneut.',
  'pro.claim_existing_account_title': 'Mit dem verknüpften Konto anmelden',
  'pro.claim_existing_account_message':
    'Dieser Link ist an ein MUSIXQUARE-Konto gebunden, das bereits einen Nickname hat. Wähle das für diesen Link angegebene Google-Konto aus.',
  'pro.claim_choose_account_button': 'Anderes Konto',
  'pro.claim_account_capacity_title': 'Dieses Konto kann keinen weiteren Raum verknüpfen',
  'pro.claim_account_capacity_message':
    'Mit jedem Konto kann nur ein PRO-Raum verknüpft werden. Öffne diesen Link noch einmal mit einem anderen Konto, das keinen PRO-Raum hat.',
  'pro.claim_account_capacity_contact_message':
    'Mit jedem Konto kann nur ein PRO-Raum verknüpft werden. Wenn du Hilfe brauchst, schreib an contact@musixquare.com.',
  'pro.claim_failed_title': 'Die Anfrage konnte nicht abgeschlossen werden',
  'pro.claim_failed_message':
    'Aus Sicherheitsgründen wurde die Anfrage nicht automatisch wiederholt. Wenn du einen neuen Link brauchst, schreib an contact@musixquare.com.',
  'pro.new_link_message':
    'Der Link ist abgelaufen oder wurde bereits verwendet. Wenn du einen neuen Link brauchst, schreib an contact@musixquare.com.',
  'pro.not_ready_title': 'Dieser PRO-Raum ist noch nicht bereit',
  'pro.not_ready_message': 'Der Raumbesitzer muss ihn zuerst aktivieren.',
  'pro.suspended_title': 'Dieser PRO-Raum ist derzeit nicht verfügbar',
  'pro.suspended_message':
    'Bitte wende dich an den Raumbesitzer. Wenn dir der Raum gehört, schreib an contact@musixquare.com.',
  'pro.suspended_link_message':
    'Dieser Link kann nicht mehr verwendet werden. Wenn du einen neuen Link brauchst, schreib an contact@musixquare.com.',
  'pro.loading': 'PRO-Raum wird geladen...',
  'pro.reconnecting': 'Verbindung wird wiederhergestellt...',
  'pro.connecting_server': 'Verbindung zum Server wird hergestellt...',
  'pro.pin_title': 'Raumpasswort eingeben',
  'pro.pin_message': 'Gib das 8-stellige Passwort für diesen PRO-Raum ein.',
  'pro.pin_retry_message': 'Das Passwort ist falsch',
  'pro.pin_owner_login': 'Als Raumbesitzer anmelden',
  'pro.pin_owner_login_other_account': 'Mit diesem Konto geht es nicht ohne Passwort',
  'pro.pin_change_title': 'Raumpasswort ändern',
  'pro.pin_change_message': 'Lege ein neues 8-stelliges Passwort fest.',
  'pro.pin_changed': 'Raumpasswort wurde geändert',
  'pro.pin_enable_title': 'Raumpasswort festlegen',
  'pro.pin_enabled': 'Raumpasswort wurde festgelegt',
  'pro.pin_members_title': 'Was soll mit den aktuellen Teilnehmern passieren?',
  'pro.pin_members_keep': 'Alle bleiben',
  'pro.pin_members_keep_detail':
    'Nur Geräte, die erneut oder zum ersten Mal beitreten, müssen das Passwort eingeben.',
  'pro.pin_members_reenter': 'Alle treten neu bei',
  'pro.pin_members_reenter_detail':
    'Alle müssen erneut beitreten, auch deine anderen Geräte. Empfohlen, um Unbekannte auf einmal zu entfernen.',
  'pro.pin_enabled_removed_title': 'Raumpasswort festgelegt',
  'pro.pin_enabled_removed_message':
    'Der Raumbesitzer hat ein Passwort für diesen Raum festgelegt. Gib es ein, um erneut beizutreten.',
  'pro.pin_changed_removed_title': 'Raumpasswort geändert',
  'pro.pin_changed_removed_message':
    'Der Raumbesitzer hat das Raumpasswort geändert. Gib das neue Passwort ein, um erneut beizutreten.',
  'pro.pin_owner_removed_message':
    'Auf einem anderen deiner Geräte wurde ein neues Raumpasswort festgelegt, deshalb hat auch dieses Gerät den Raum verlassen. Als Raumbesitzer kannst du ohne Passwort erneut beitreten.',
  'pro.removed_title': 'Aus diesem Raum entfernt',
  'pro.removed_message':
    'Der Raumbesitzer oder ein Administrator hat dich aus diesem Raum entfernt.',
  'pro.device_removed_message':
    'Ein anderes Gerät, das mit deinem Konto angemeldet ist, hat dieses Gerät vom Raum getrennt.',
  'pro.owner_only': 'Nur der Raumbesitzer kann das tun',
  'pro.transfer_done_title': 'Du bist jetzt der Besitzer dieses Raums',
  'pro.transfer_done_message':
    'Das Raumpasswort ist ausgeschaltet, daher kann jeder mit dem Einladungscode beitreten. Lege bei Bedarf im Tab „Verbinden“ ein Raumpasswort fest.',
  'pro.connect_failed': 'Verbindung zum PRO-Raum fehlgeschlagen',
  'pro.maintenance_notice': 'Der Dienst wird gerade gewartet',
  'pro.track_load_failed': 'Der Titel konnte nicht geladen werden',
  'pro.room_full': 'Dieser PRO-Raum ist voll',
  'pro.room_full_detail':
    'Er bietet Platz für bis zu 100 Geräte, einschließlich des Raumbesitzers\nEin Platz bleibt immer für den Raumbesitzer frei',
  'pro.join_rate_limited': 'Zu viele Beitrittsversuche\nVersuche es in {{count}} Minuten erneut',
  'pro.join_rate_limited_later': 'Zu viele Beitrittsversuche\nVersuche es etwas später erneut',
  'pro.active_tab_title': 'Eine vorherige Verbindung besteht noch',
  'pro.active_tab_message':
    'Wenn du hier fortfährst, wird die vorherige Verbindung getrennt. Uploads und die Systemaudio-Freigabe dort enden ebenfalls.',
  'pro.active_tab_replaced': 'Dieser PRO-Raum ist bereits in einem anderen Tab geöffnet',
  'pro.use_this_tab': 'Hier weiter',
  'pro.upload.retry_unavailable':
    'Der Upload kann nicht mehr abgeschlossen werden. Starte einen neuen Upload.',
  'pro.upload.failed_retryable':
    'Der Upload konnte nicht abgeschlossen werden. Bitte versuche es erneut.',
  'pro.upload.maintenance': 'Der Dienst wird gerade gewartet. Versuche es etwas später erneut.',
  'pro.upload.empty_file': 'Eine leere Datei kann nicht hochgeladen werden.',
  'pro.upload.file_too_large': 'Das Limit von 200 MB pro Datei ist überschritten.',
  'pro.upload.quota_exceeded':
    'Im PRO-Raum ist nicht genug Speicherplatz. Lösche einige Titel und versuche es dann erneut.',
  'pro.upload.playlist_full':
    'Die Playlist ist voll. Lösche einige Titel und versuche es dann erneut.',
  'pro.upload.room_capacity':
    'Dieser PRO-Raum kann keine weiteren Titel aufnehmen. Lösche einige Titel und versuche es dann erneut.',
  'pro.upload.room_state_limit':
    'Dieser PRO-Raum kann gerade keine weiteren Änderungen annehmen. Bitte versuche es etwas später erneut.',
  'pro.upload.pending_limit':
    'In diesem PRO-Raum sind zu viele Uploads nicht abgeschlossen. Bitte versuche es etwas später erneut.',
  'pro.upload.playlist_switched':
    'Eine andere Playlist wurde aktiv, bevor der Upload fertig war. Starte einen neuen Upload.',
  'pro.upload.permission_required': 'Die Berechtigung zur Medienverwaltung ist erforderlich.',
  'pro.upload.confirming': 'Upload wird abgeschlossen: {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Titel werden hochgeladen: {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Einige Titel konnten nicht hochgeladen werden',
  'pro.upload.all_failed_title': 'Upload fehlgeschlagen',
  'pro.upload.batch_failed_message':
    '{{failed}} von {{total}} angeforderten Titeln konnten nicht hochgeladen werden.',
  'pro.upload.cancel_file': 'Upload von {{name}} abbrechen',
  'pro.upload.confirming_file': 'Upload von {{name}} wird abgeschlossen',
  'pro.downloading': 'Datei wird geladen...',
  'pro.playlist_changing': 'Playlist wird aktualisiert...',
  'pro.quota_exceeded': 'Der PRO-Raum hat sein Speicherlimit von 1 GB erreicht',
  'pro.file_too_large': 'Diese Datei überschreitet das Limit von 200 MB pro Datei',
  'pro.room_state_limit':
    'Dieser PRO-Raum kann gerade keine weiteren Änderungen annehmen\nBitte versuche es etwas später erneut',

  // Chat
  'chat.title': 'Chat',
  'chat.open': 'Chat öffnen',
  'chat.open_unread': 'Chat öffnen, ungelesene Nachrichten: {{count}}',
  'chat.placeholder': 'Nachricht oder / für Befehle...',
  'chat.input_label': 'Chatnachricht',
  'chat.send': 'Nachricht senden',
  'chat.start': 'Schreibe eine Nachricht!',
  'chat.muted_placeholder': 'Du kannst in diesem Chat keine Nachrichten senden',
  'chat.cmd_frozen': 'Chat wurde gesperrt',
  'chat.cmd_unfrozen': 'Chat wurde entsperrt',
  'chat.cmd_frozen_blocked': 'Chat ist derzeit gesperrt',
  'chat.cmd_muted': '{{name}} kann keine Chatnachrichten mehr senden',
  'chat.cmd_unmuted': '{{name}} kann wieder Chatnachrichten senden',
  'chat.cmd_clear': 'Chat wurde gelöscht',
  'chat.cmd_filter_on': 'Schimpfwortfilter aktiviert',
  'chat.cmd_filter_off': 'Schimpfwortfilter deaktiviert',
  'chat.cmd_slowmode_on': 'Langsammodus: {{sec}} Sekunden zwischen Nachrichten',
  'chat.cmd_slowmode_off': 'Langsammodus deaktiviert',
  'chat.cmd_slowmode_wait': 'Warte {{sec}} Sekunden vor dem Senden',
  'chat.cmd_notice_prefix': 'Ankündigung',
  'chat.cmd_notice_off': 'Die Ankündigung wurde für alle entfernt',
  'chat.notice_close_title': 'Ankündigung schließen',
  'chat.notice_close_message':
    'Wenn du die Ankündigung für alle entfernst, verschwindet sie auch von den Bildschirmen der anderen.',
  'chat.notice_close_here': 'Nur auf meinem Bildschirm',
  'chat.notice_close_everyone': 'Für alle entfernen',
  'chat.system_sender': 'SYSTEM',
  'chat.bot_unavailable': 'Der BOT ist nur in PRO-Räumen verfügbar',
  'chat.bot_processing': 'BOT bearbeitet die Anfrage...',
  'chat.bot_busy': 'Sende es erneut, wenn die aktuelle Anfrage fertig ist',
  'chat.bot_completed': 'BOT-Anfrage abgeschlossen',
  'chat.bot_failed': 'BOT konnte die Anfrage nicht ausführen',
  'chat.bot_no_results': 'Kein passender Titel gefunden. Gib Titel und Interpret zusammen an',
  'chat.bot_not_run':
    'Ich habe das nicht ausgeführt. Versuche es mit "füge zwei Jazz-Titel hinzu" oder "spiel den nächsten Titel"',
  'chat.bot_remove_by_number':
    'Um nur einige Titel zu löschen, nenne ihre Nummern, zum Beispiel "remove track 3"',
  'chat.bot_clear_hint': 'Um alle zu löschen, schreibe "clear the playlist"',
  'chat.bot_track_missing': 'Diese Titelnummer gibt es in der Playlist nicht',
  'chat.bot_playlist_missing': 'Diese Playlist ist nicht verfügbar',
  'chat.bot_cleared': 'Playlist geleert. Gelöschte Titel: {{count}}',
  'chat.bot_list_empty': 'Die Playlist ist bereits leer',
  'chat.bot_playing': 'Wiedergabe wird gestartet',
  'chat.bot_playing_track': 'Titel {{number}} wird abgespielt',
  'chat.bot_paused': 'Wiedergabe pausiert',
  'chat.bot_next': 'Weiter zum nächsten Titel',
  'chat.bot_added_tracks': 'Vom BOT hinzugefügte Titel: {{count}}',
  'chat.bot_added_and_playing': 'Vom BOT hinzugefügte Titel: {{count}}. Wiedergabe gestartet',
  'chat.bot_rate_limited': 'BOT-Anfragelimit erreicht. Bitte in {{duration}} erneut versuchen',
  'chat.decode_skip_system_message':
    'Dieser Titel kann nicht abgespielt werden. Der nächste Titel folgt.',
  'chat.large_track_playback_system_message':
    'Dieser Titel ist sehr groß. Daher kann es bei der Nutzung zu Verzögerungen kommen.',
  'chat.large_local_track_system_message':
    'Die Datei dieses Titels ist sehr groß und lässt sich möglicherweise nicht auf allen Geräten abspielen.',
  'chat.device_track_unavailable_system_message':
    'Dieses Gerät kann den aktuellen Titel nicht abspielen.',
  'chat.system_audio_started_system_message':
    'Systemaudio-Freigabe gestartet. Andere Geräte geben den Ton leicht verzögert wieder. Um Echos zu vermeiden, stelle den Computer, der freigibt, möglichst leise.',
  'chat.system_audio_stopped_system_message':
    'Systemaudio-Freigabe beendet. Stelle den Computer, der freigegeben hat, wieder lauter, damit er erneut als Lautsprecher dient.',
  'chat.remote_upload_limited_system_message':
    'Upload-Limit für Dateien erreicht\nTeilnehmer aus anderen Netzwerken hören mit, wenn der Host höchstens eine Stunde wartet und es erneut versucht',
  'chat.remote_storage_quota_system_message':
    'Limit für die netzwerkübergreifende Freigabe erreicht.\nTeilnehmer aus anderen Netzwerken hören mit, wenn der Host höchstens eine Stunde wartet und es erneut versucht.',
  'chat.remote_upload_failed_system_message':
    'Upload für die netzwerkübergreifende Freigabe fehlgeschlagen\nTeilnehmer aus anderen Netzwerken können mithören, sobald der Host den Titel erneut abspielt',
  'chat.remote_file_too_large_system_message':
    'Diese Datei ist größer als 200 MB und kann nicht empfangen werden',
  'chat.host_background_system_message': 'Der Host ist im Hintergrund. Der Raum kann instabil sein',
  'chat.host_unresponsive_system_message':
    'Das Host-Gerät antwortet nicht. Der Raum kann instabil sein',
  'chat.host_back_system_message': 'Der Host ist wieder da',
  'chat.network_lost_system_message':
    'Dieses Gerät ist offline. Bitte prüfe deine Internetverbindung',
  'chat.network_back_system_message': 'Die Verbindung zum Host steht wieder',
  'chat.missed_while_disconnected':
    'Nachrichten, die während der Verbindungsunterbrechung gesendet wurden, können nicht angezeigt werden',
  'chat.pinned_close': 'Ankündigung schließen',
  'chat.cmd_whisper_from': 'Private Nachricht von {{name}}',
  'chat.cmd_whisper_to': 'Private Nachricht an {{name}}',
  'chat.preview_whisper_from': 'Privat von {{name}}',
  'chat.preview_whisper_to': 'Privat an {{name}}',
  'chat.cmd_target_not_found': 'Teilnehmer nicht gefunden: {{target}}',
  'chat.cmd_no_permission': 'Du hast keine Berechtigung',
  'chat.not_applied':
    'Was du gerade gesendet hast, ist nicht im Raum angekommen\nBitte versuche es gleich noch einmal',
  'chat.whisper_not_delivered':
    'Die andere Person ist getrennt, deshalb wurde die private Nachricht nicht zugestellt',
  'chat.cmd_self_refused': 'Du kannst diesen Befehl nicht auf dich selbst anwenden',
  'chat.cmd_kick_protected': 'Der Host und Administratoren können nicht entfernt werden',
  'chat.cmd_kick_protected_pro':
    'Der Raumbesitzer und Administratoren können nicht entfernt werden',
  'chat.cmd_nick_changed': 'Nickname in {{name}} geändert',
  'chat.cmd_already_op': '{{name}} ist bereits Administrator',
  'chat.cmd_not_op': '{{name}} ist kein Administrator',
  'chat.cmd_op_granted': '{{name}} ist jetzt Administrator',
  'chat.cmd_op_revoked': '{{name}} ist kein Administrator mehr',
  'chat.cmd_op_pro':
    'In PRO-Räumen legt der Raumbesitzer die Administratoren im Tab „Verbinden“ fest',
  'chat.cmd_help_title': 'Verfügbare Befehle',
  'chat.cmd_help_target_hint':
    '* Gib für [Teilnehmer] die Nummer oder den Nickname aus /users ein (z. B. #1)',
  'chat.cmd_unknown': 'Unbekannter Befehl: /{{cmd}}',
  'chat.cmd_usage': 'Verwendung: {{usage}}',
  'chat.cmd_users_title': 'Verbundene Teilnehmer',
  'chat.cmd_users_me': 'ich',
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [Anfrage]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 Sekunden]',
  'chat.cmd_u_w': '/w [Teilnehmer] [Nachricht]',
  'chat.cmd_u_whisper': '/whisper [Teilnehmer] [Nachricht]',
  'chat.cmd_u_notice': '/notice [Nachricht | off]',
  'chat.cmd_u_nick': '/nick [neuer Name]',
  'chat.cmd_u_kick': '/kick [Teilnehmer]',
  'chat.cmd_u_op': '/op [Teilnehmer]',
  'chat.cmd_u_deop': '/deop [Teilnehmer]',
  'chat.cmd_u_mute': '/mute [Teilnehmer]',
  'chat.cmd_u_unmute': '/unmute [Teilnehmer]',
  'chat.cmd_d_help': 'Befehlsliste',
  'chat.cmd_list_aria': 'Befehlsliste',
  'chat.cmd_d_users': 'Verbundene Teilnehmer anzeigen',
  'chat.cmd_d_bot': 'KI um Playlist-Verwaltung bitten',
  'chat.cmd_d_clear': 'Chatverlauf für alle löschen',
  'chat.cmd_d_screensaver': 'Bildschirmschoner öffnen',
  'chat.cmd_d_filter': 'Schimpfwortfilter',
  'chat.cmd_d_freeze': 'Chat sperren',
  'chat.cmd_d_slowmode': 'Langsammodus (0\u00a0=\u00a0aus)',
  'chat.cmd_d_w': 'Private Nachricht',
  'chat.cmd_d_notice': 'Ankündigung',
  'chat.cmd_d_nick': 'Nickname ändern (Anmeldung erforderlich)',
  'chat.cmd_d_kick': 'Teilnehmer entfernen',
  'chat.cmd_d_op': 'Administratorrechte erteilen',
  'chat.cmd_d_deop': 'Administratorrechte entziehen',
  'chat.cmd_d_mute': 'Chat des Teilnehmers sperren',
  'chat.cmd_d_unmute': 'Chat des Teilnehmers freigeben',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Systemdiagnose',
  'chat.debug_copied':
    'Diagnoseinformationen kopiert\nSende sie an den Entwickler, wenn du einen Fehler gefunden hast',
  'chat.seek_to': 'Zu {{time}} springen',
  'chat.seek_past_end': 'Dieser Titel ist kürzer als {{time}}',
  'chat.copied': 'Chatnachricht kopiert',
  'chat.copy_hint': 'Drücke die Eingabetaste, um diese Chatnachricht zu kopieren',
  'chat.peer_connected': '{{name}} ist beigetreten',
  'chat.peers_connected': '{{count}} Personen sind beigetreten',
  'chat.tracks_added': '{{name}} hat {{count}} Titel hinzugefügt',
  'chat.track_added_named': '{{name}} hat 1 Titel hinzugefügt: {{title}}',
  'chat.tracks_added_named': '{{name}} hat {{count}} Titel hinzugefügt, darunter {{title}}',
  'chat.peer_disconnected': '{{name}} hat den Raum verlassen',
  'chat.peer_renamed': '{{old}} heißt jetzt {{name}}',
  'chat.peers_disconnected': '{{count}} Personen haben den Raum verlassen',
  'chat.participant_connection_unstable_recovering':
    'Die Verbindung von {{name}} ist instabil. Die Wiederherstellung läuft.',
  'chat.empty_html': 'Noch keine Nachrichten.<br>Sende die erste Nachricht!',
  'chat.msg_truncated': 'Nachricht auf {{max}} Zeichen gekürzt',
  'chat.limit_remaining': 'Verbleibende Zeichen: {{count}}',
  'chat.limit_reached': 'Maximale Nachrichtenlänge erreicht',
  'chat.scroll_to_bottom': 'Nach unten scrollen',
  'help.install_app_html':
    'Gefällt dir MUSIXQUARE? Du kannst es als App installieren.<ul class="help-list"><li><strong>iOS:</strong> Teilen → Zum Home-Bildschirm hinzufügen</li><li><strong>Android:</strong> Menü → App installieren</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Installationssymbol in der Adressleiste</li><li><strong>macOS (Safari):</strong> Teilen → Zum Dock hinzufügen</li></ul>',
  'help.local_recommended_html':
    'Audiofreigabe ist im selben Netzwerk am stabilsten.<ul class="help-list"><li>Teilnehmer aus anderen Netzwerken können dieselben Funktionen nutzen, aber jede Datei darf höchstens 200 MB groß sein und die Systemaudio-Freigabe endet nach 2 Stunden automatisch.</li><li>Diese Teilnehmer sind über das Internet verbunden, daher kann der Ton je nach Netzwerk verspätet oder gar nicht ankommen.</li><li>Ein VPN oder ein eingeschränktes Netzwerk kann die Verbindung instabil machen.</li></ul>',
  'setup.how_to_connect_html':
    'Gib den <strong>6-stelligen Code</strong> des Hosts ein, um dich zu verbinden.<ul class="help-list"><li><strong>Host:</strong> „Raum erstellen“ → Code ablesen</li><li><strong>Teilnehmer:</strong> „Einem Raum beitreten“ → Code eingeben</li><li>Es können sich bis zu <strong>100 Geräte einschließlich des Hosts</strong> verbinden.</li></ul>',
  'player.play_speakers_html':
    'Jeder Teilnehmer wählt eine <strong>Rolle</strong>.<ul class="help-list"><li><strong>Mitte:</strong> Linker und rechter Ton zusammen (Standard)</li><li><strong>Links:</strong> Nur der linke Ton</li><li><strong>Rechts:</strong> Nur der rechte Ton</li><li><strong>Bass:</strong> Nur die tiefen Töne</li></ul>Rollen können jederzeit in den <strong>Optionen</strong> geändert werden.',
  'player.play_media_action_html':
    'Der Host oder Raumbesitzer und Administratoren mit der Berechtigung „Medien verwalten“ können Medien auswählen.<ul class="help-list"><li><strong>Lokale Datei laden:</strong> Wähle Musikdateien von deinem Gerät. Sie werden präzise synchronisiert.</li><li><strong>YouTube:</strong> Wähle ein Video oder eine Playlist. Linker und rechter Ton lassen sich nicht trennen, und Audioeffekte sind nicht verfügbar.</li><li><strong>Systemaudio:</strong> Nur für den Host oder Raumbesitzer, in einem Chromium-basierten Browser auf einem Computer (Chrome, Edge usw.). Es können bis zu 4 Geräte verbunden sein, einschließlich des freigebenden Geräts.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Code eingegeben, aber keine Verbindung:</strong> Prüfe den Code und versuche es gleich erneut. Firmen-, Schul- oder VPN-Netzwerke können die Verbindung einschränken.</li><li><strong>Instabile Verbindung:</strong> Lokale Teilnehmer sollten näher am Router bleiben. Teilnehmer aus anderen Netzwerken sollten eine stabile Internetverbindung nutzen.</li><li><strong>Kein Ton:</strong> Erhöhe die Lautstärke am Gerät und in der App. Schalte auf einem iPhone auch den Stummmodus aus.</li><li><strong>Geräte laufen nicht synchron:</strong> Drücke „Sync“. Wenn ein Gerät noch zu spät oder zu früh ist, passe seinen Wert im Fenster an, das sich öffnet.</li><li><strong>Andere Probleme:</strong> Prüfe den Netzwerkstatus und starte die App auf allen Geräten neu. Ob der Dienst funktioniert, siehst du auf der <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Statusseite</a>. Bei Fragen lies die <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> oder kontaktiere uns über die E-Mail ganz unten.</li></ul>',
  'setup.invite_share_desc_html':
    'Verbinde mehrere Geräte kabellos<br>und erschaffe ein leistungsstarkes Audiosystem.<br>Nutze zum Verbinden einen 6-stelligen Einladungscode.',
  'setup.play_together_desc_html':
    'Wenn der Host Medien abspielt,<br>spielen alle verbundenen Geräte synchron.<br>Drücke zum Abgleichen die Sync-Taste.',
  'setup.spatial_audio_desc_html':
    'Lege die Rolle jedes Geräts fest.<br>Spiele linken und rechten Ton getrennt ab<br>und spüre tiefe Bässe über den Woofer.',
  'setup.advanced_audio_desc_html':
    'Gleiche im gesamten System Hall, EQ,<br>virtuelle Effekte und weitere Einstellungen<br>mit dem Host ab.',
  'youtube.enter_link_desc_html': 'Private Videos und Playlists können nicht abgespielt werden.',
  'legal.title': 'Servicehinweise',
  'legal.content_html':
    '<strong>Datenschutzrichtlinie</strong><br><span data-legal-standard-storage>Im selben Netz fließen die Inhalte eines Raums meist direkt zwischen Geräten. Der Signalisierungsserver verarbeitet Daten für Raumbetrieb, Authentifizierung und Wiederverbindung nur kurz; bei Teilnehmern aus anderen Netzwerken oder in großen Räumen laufen manche Daten über Cloudflare. Remote-Dateien liegen bis zu 24 Stunden in privatem Cloudflare-Speicher; nur Raumteilnehmer dürfen sie befristet herunterladen. MUSIXQUARE greift nur für Dienstbereitstellung, -betrieb und -sicherheit auf Daten zu und analysiert oder speichert sie nur dafür.</span><span data-legal-pro-storage>In PRO-Räumen speichert Cloudflare die für den Betrieb nötigen Raum-, Mitglieder-, Playlist-, Wiedergabe- und Uploadzustände. Playlist-Originale liegen im privaten Cloudflare-Speicher und sind nur für Raumteilnehmer über kurzlebige URLs abrufbar. Sie werden gelöscht, wenn der Raumadministrator sie aus der Playlist entfernt oder der Betreiber die Raumdaten löscht. MUSIXQUARE greift nur für Dienstbereitstellung, -betrieb und -sicherheit auf Daten zu und analysiert oder speichert sie nur dafür.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Mehr erfahren</a><br><br><strong>Urheberrechtshinweis</strong><br>Über MUSIXQUARE geteilte Inhalte gehören den jeweiligen Rechteinhabern. Systemaudio-Freigabe und Dateifreigabe sind für die persönliche Nutzung vorgesehen. Nutzer sind für unautorisierte Verbreitung oder öffentliche Übertragung urheberrechtlich geschützter Inhalte verantwortlich. YouTube-Sharing nutzt die offizielle Wiedergabemethode; Aufrufe und die Rechteverwaltung richten sich nach den Richtlinien dieses Dienstes und den Einstellungen der Rechteinhaber. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Mehr erfahren</a><br><br><strong>Haftungsausschluss</strong><br>MUSIXQUARE wird kostenlos bereitgestellt. Einige Funktionen hängen von externen Diensten wie YouTube oder Cloudflare ab; daher können vorübergehende Einschränkungen auftreten, wenn sich diese Dienste ändern oder offline gehen. Echtzeit-Audiosynchronisierung und Qualität der Remote-Freigabe können je nach Netzwerk, Browser-Richtlinien und Geräteleistung stark variieren. Ohne WLAN können Gebühren für mobile Daten anfallen. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Mehr erfahren</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Über uns</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Status</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Geschichte</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Design</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Übersetzen</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default de;

export const pluralMessages = {
  'playlist.selected_count': { one: '{{count}} ausgewählt' },
  'playlist.slot_tracks': { one: '{{count}} Titel' },
  'playlist.move_title': { one: '{{count}} Titel verschieben' },
  'connect.administrator_list': { one: '{{count}} Administrator' },
  'connect.device_list': { one: '{{count}} verbundenes Gerät' },
  'demo.session_body_connected': {
    one: '{{count}} Gerät ist gerade verbunden.\nLege für dieses Gerät eine Rolle fest.',
  },
  'chat.cmd_slowmode_on': { one: 'Langsammodus: {{sec}} Sekunde zwischen Nachrichten' },
  'chat.cmd_slowmode_wait': { one: 'Warte {{sec}} Sekunde vor dem Senden' },
  'chat.tracks_added': { one: '{{name}} hat {{count}} Titel hinzugefügt' },
  'chat.tracks_added_named': {
    one: '{{name}} hat {{count}} Titel hinzugefügt, darunter {{title}}',
  },
  'chat.peers_connected': { one: '{{count}} Person ist beigetreten' },
  'chat.peers_disconnected': { one: '{{count}} Person hat den Raum verlassen' },
  'toast.devices_disconnected': { one: '{{count}} Gerät getrennt' },
  'toast.added_tracks': { one: '{{count}} Titel hinzugefügt' },
  'toast.deleted_tracks': { one: '{{count}} Titel gelöscht' },
  'toast.copied_tracks': { one: '{{count}} Titel kopiert' },
  'toast.moved_tracks': { one: '{{count}} Titel verschoben' },
  'toast.unsupported_files_excluded': {
    one: '{{count}} nicht unterstützte Datei übersprungen',
  },
  'dialog.file_drop.message': { one: '{{count}} Datei hinzufügen?' },
  'dialog.file_drop.unsupported_notice': {
    one: '{{count}} nicht unterstützte Datei wird nicht hinzugefügt.',
  },
  'dialog.return_home_uploads': { one: 'Der Upload von {{count}} Titel wird abgebrochen.' },
  'pro.join_rate_limited': {
    one: 'Zu viele Beitrittsversuche\nVersuche es in {{count}} Minute erneut',
  },
  'dialog.room_password_rate_limited': {
    one: 'Du hast das Passwort zu oft falsch eingegeben\nVersuche es in {{count}} Minute erneut',
  },
} satisfies LocalePluralMessages;
