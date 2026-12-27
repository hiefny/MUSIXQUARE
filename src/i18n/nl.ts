/**
 * MUSIXQUARE - Dutch Translations
 *
 * English fallback stays in place for future keys, while current UI strings
 * are localized with short app-friendly Dutch wording.
 */

import en from './en.ts';
import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const nl: Record<I18nKey, string> = {
  ...en,

  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Maak van telefoons, tablets en computers één gesynchroniseerd draadloos audiosysteem. Speel muziek, YouTube en systeemaudio samen af in je browser, zonder iets te installeren.',
  'app.start_failed': 'De app kon niet worden gestart',
  'app.start_failed_hint': 'Controleer je internetverbinding en probeer het opnieuw.',
  'app.javascript_title': 'Schakel JavaScript in',
  'app.javascript_required':
    'MUSIXQUARE heeft JavaScript nodig. Schakel JavaScript in via de instellingen van je browser en probeer het opnieuw.',
  // Common
  'common.ok': 'OK',
  'common.cancel': 'Annuleren',
  'common.delete': 'Verwijderen',
  'common.close': 'Sluiten',
  'common.skip_to_content': 'Ga naar de inhoud',
  'common.skip_to_chat': 'Ga naar de chat',
  'common.skip_to_settings': 'Ga naar Opties',
  'common.reset': 'Resetten',
  'common.clear_input': 'Invoer wissen',
  'common.refresh': 'Vernieuwen',
  'common.retry': 'Opnieuw',
  'common.later': 'Later',
  'common.next': 'Volgende',
  'common.start': 'Starten',
  'common.info': 'Info',
  'common.stay': 'Blijven',
  'common.leave': 'Verlaten',
  'common.stop': 'Stoppen',
  'common.pause': 'Pauzeren',
  'setup.carousel_pause': 'Automatische diawisseling pauzeren',
  'setup.carousel_dot_aria': 'Dia {{current}} van {{total}}',
  'common.message': 'Bericht',
  'common.mix': 'Mix',
  'common.wait': 'Even geduld...',
  'common.guest': 'Deelnemer',
  'common.help': 'Help',
  'common.increase': 'Verhogen',
  'common.decrease': 'Verlagen',
  'common.done': 'Klaar',
  'common.sync': 'Synchroniseren',
  'common.on': 'Aan',
  'common.off': 'Uit',

  'screensaver.back': 'Terug naar MUSIXQUARE',
  'screensaver.turn_on': 'Schermbeveiliging aanzetten',
  'screensaver.name': 'Schermbeveiliging',
  'account.login_title': 'Inloggen',
  'account.login_cancelled': 'Het inloggen is geannuleerd',
  'account.login_failed': 'Inloggen mislukt\nProbeer het opnieuw',
  'account.login_popup_blocked':
    'Je browser heeft het inlogvenster geblokkeerd\nSta pop-ups toe en probeer het opnieuw',
  'account.session_ended': 'Je bent niet meer ingelogd\nLog opnieuw in',
  'account.welcome_back': 'Welkom terug\n{{name}}',
  'account.login_message':
    'Log in met Google om je bijnaam in alle kamers te behouden. Je kunt MUSIXQUARE ook zonder inloggen blijven gebruiken.',
  'account.login_message_nickname': 'Log in met Google om je bijnaam te wijzigen.',
  'account.google_continue': 'Doorgaan met Google',
  'account.terms': 'Voorwaarden',
  'account.privacy': 'Privacy',
  'account.unavailable': 'Inloggen is tijdelijk niet beschikbaar. Je kunt zonder account doorgaan.',
  'account.still_unavailable': 'Inloggen is nog niet beschikbaar\nProbeer het later opnieuw',
  'account.account_title': 'Account',
  'account.stats_sessions_label': 'Bezochte kamers',
  'account.stats_listening_label': 'Luistertijd',
  'account.stats_tracks_label': 'Afgespeelde media',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} sec.',
  'account.stats_minutes_value': '{{minutes}} min.',
  'account.stats_hours_minutes_value': '{{hours}} u {{minutes}} min.',
  'account.change_nickname': 'Bijnaam wijzigen',
  'account.logout': 'Uitloggen',
  'account.delete_account': 'Account verwijderen',
  'account.nickname_title': 'Bijnaam instellen',
  'account.nickname_message': 'Kies de bijnaam die je op MUSIXQUARE gebruikt.',
  'account.nickname_placeholder': 'Bijnaam',
  'account.nickname_hint': 'Gebruik maximaal 12 tekens',
  'account.nickname_required': 'Voer een bijnaam in',
  'account.nickname_whitespace': 'Een bijnaam mag geen spaties of onzichtbare tekens bevatten',
  'account.nickname_taken': 'Deze bijnaam is al in gebruik',
  'account.nickname_saved': 'Bijnaam gewijzigd in {{name}}',
  'account.action_failed': 'Het account kon niet worden bijgewerkt\nProbeer het later opnieuw',
  'account.logout_failed': 'Uitloggen mislukt\nProbeer het later opnieuw',
  'account.delete_confirm_title': 'Je account verwijderen?',
  'account.delete_confirm_message':
    'Je bijnaam, inlogsessies, luisterstatistieken en aan je account gekoppelde kamerrechten worden verwijderd. Als je eigenaar bent van een PRO-kamer, sluit die meteen voor iedereen en kun je die niet zelf heropenen. In een kamer gedeelde inhoud volgt het bewaarbeleid van die kamer.',
  'account.deleting': 'Je account wordt verwijderd',
  'account.delete_pending':
    'Je account wordt verwijderd\nPRO-rechten worden veilig opgeruimd en de verwijdering wordt automatisch afgerond',
  'account.deleted': 'Je account is verwijderd',
  'account.delete_failed':
    'Kon niet bevestigen of je account is verwijderd\nOpen het accountvenster straks opnieuw om dit te controleren',
  'common.previous': 'Vorige dia',
  'common.next_desc': 'Volgende dia',
  'common.volume_percent': 'Volume: {{val}}%',
  'common.youtube_device_volume':
    'Gebruik de volumeknoppen van het apparaat om het YouTube-volume aan te passen',
  'common.muted': 'Gedempt',
  'common.original': 'Origineel',
  'common.left': 'Links',
  'common.right': 'Rechts',
  'common.woofer': 'Woofer',
  'common.revoke': 'Intrekken',
  'common.system': 'Systeem',
  'common.unknown': 'Onbekend',
  'common.youtube_video': 'YouTube-video',
  'common.peer': 'Deelnemer',

  // Navigation
  'nav.home': 'Home',
  'nav.home_new_chat': 'Home, nieuwe chatberichten',
  'nav.playlist': 'Afspeellijst',
  'nav.settings': 'Opties',
  'nav.help': 'Help',
  'nav.connect': 'Verbinden',
  'nav.main_menu': 'Hoofdmenu',
  'nav.playlist_compact': 'Lijst',
  'nav.connect_compact': 'Verbinden',
  'nav.settings_compact': 'Opties',
  'nav.go_home': 'Naar het startscherm',

  // Player
  'player.no_media': 'Er wordt niets afgespeeld',
  'player.select_file_hint': 'Kies een bestand of bekijk de afspeellijst',
  'player.wait_for_media_hint': 'Gestarte media speelt hier synchroon af',
  'player.visualizer': 'Audiovisualisatie',
  'player.seek': 'Afspeelpositie',
  'player.seek_unavailable_system_audio': 'Je kunt niet spoelen terwijl systeemaudio wordt gedeeld',
  'player.live': 'Live',
  'player.go_live': 'Naar de livestream',
  'player.volume': 'Volume',
  'player.toggle_mute': 'Dempen',
  'player.fullscreen': 'Volledig scherm',
  'player.prev_track': 'Vorige track',
  'player.next_track': 'Volgende track',
  'player.play_aria': 'Afspelen',
  'player.repeat_off_aria': 'Herhalen uit',
  'player.repeat_all_aria': 'Alle tracks herhalen',
  'player.repeat_one_aria': 'Huidige track herhalen',
  'player.syncing_aria': 'Synchroniseren',
  'player.playback_control_required_tip': 'Toestemming voor afspeelbediening vereist',
  'player.media_management_required_tip': 'Toestemming voor mediabeheer vereist',
  'player.not_ready_tip': 'Nog niet klaar',
  'player.track_unplayable_tip': 'Deze track kan niet worden afgespeeld',
  'player.volume_locked_tip':
    'Zet instellingensynchronisatie uit om alleen dit apparaat te wijzigen',
  'player.playback_control_checking_tip': 'Toestemming voor afspeelbediening wordt gecontroleerd',
  'player.media_management_checking_tip': 'Toestemming voor mediabeheer wordt gecontroleerd',
  'player.admin_permission_checking_tip': 'Beheerdersrechten worden gecontroleerd',
  'player.shuffle_mode': 'Willekeurige volgorde',
  'player.sync_compact': 'Sync',
  'player.sync_aria': 'Synchroniseren',
  'player.syncing_compact': 'Sync…',
  'player.play_media': 'Media afspelen',
  'player.play_media_compact': 'Media',
  'player.play_media_action': 'Media afspelen',
  'player.add_media': 'Media toevoegen',
  'player.play_start': 'Toevoegen aan lijst',
  'player.select_media': 'Kies media om af te spelen',
  'player.play_together': 'Synchroon afspelen',
  'player.play_speakers': 'Als luidspreker gebruiken',
  'player.auto_sync_label': 'Automatisch (ms)',
  'player.manual_sync_label': 'Handmatige synchronisatie (ms)',
  'player.manual_sync_hint': 'Druk op + als dit apparaat achterloopt, of op - als het voorloopt',

  // Playlist
  'playlist.jump_to_current': 'Naar de track die nu speelt',
  'playlist.item_tracks_aria': 'Tracks in {{title}}',
  'playlist.reorder_handle': '{{title}} verplaatsen, positie {{position}}',
  'playlist.move_up': 'Omhoog verplaatsen',
  'playlist.move_down': 'Omlaag verplaatsen',
  'playlist.reorder_position': '{{title}}, positie {{position}} van {{total}}',
  'playlist.reorder_lifted':
    'Opgepakt. {{title}}, positie {{position}} van {{total}}. Verplaats met de pijltoetsen of de knoppen Omhoog verplaatsen en Omlaag verplaatsen en druk nogmaals op de greep om neer te zetten.',
  'playlist.reorder_dropped': 'Neergezet. {{title}}, positie {{position}} van {{total}}',
  'playlist.reorder_cancelled':
    'Het verplaatsen is geannuleerd. {{title}}, positie {{position}} van {{total}}',
  'playlist.reorder_failed': 'Track verplaatsen mislukt',
  'playlist.repeat_all': 'Alle tracks herhalen aan',
  'playlist.repeat_one': 'Huidige track herhalen aan',
  'playlist.repeat_off': 'Herhalen uit',
  'playlist.shuffle_on': 'Willekeurige volgorde aan',
  'playlist.shuffle_off': 'Willekeurige volgorde uit',
  'playlist.empty_hint': 'Nog geen media',
  'playlist.loading_info': 'Trackinfo laden...',
  'playlist.sub_load_failed': 'Video-info kon niet worden geladen. Druk om het opnieuw te proberen',
  'playlist.select_track': '{{title}} selecteren',
  'playlist.select_mode_hint': 'Deze track selecteren en de selectiemodus starten',
  'playlist.deselect_all': 'Alles deselecteren',
  'playlist.select_all': 'Alles selecteren',
  'playlist.selected_count': '{{count}} geselecteerd',
  'playlist.slots_title': 'Meerdere afspeellijsten',
  'playlist.slots_subtitle':
    'Je kunt meerdere afspeellijsten gebruiken om snel tussen sets tracks te wisselen.',
  'playlist.slot_tracks': '{{count}} tracks',
  'playlist.move_title': '{{count}} tracks verplaatsen',
  'playlist.copy_action': 'Kopiëren',
  'playlist.move_action': 'Verplaatsen',
  'playlist.video_fallback': 'Laden...',
  'playlist.track_fallback': 'Track {{idx}}',
  'playlist.video_number': 'Video {{idx}}',
  'playlist.deferred_load_hint': 'Start het afspelen om de volledige tracklijst te laden',
  'playlist.host_answer_pending':
    'Wachten op antwoord van het hostapparaat\nJe verzoek wordt mogelijk later uitgevoerd',
  'playlist.queue_full': 'De afspeellijst is vol',
  'playlist.mutation_retry': 'De afspeellijst is gewijzigd\nProbeer het opnieuw',
  'transfer.host_busy': 'De host verwerkt een ander bestand\nProbeer het zo opnieuw',

  // Role
  'role.center_placement': 'Plaats dit apparaat in het midden',
  'role.left_placement': 'Plaats dit apparaat links',
  'role.right_placement': 'Plaats dit apparaat rechts',
  'role.subwoofer_placement': 'Plaats dit apparaat waar de lage tonen zich goed verspreiden',

  // Settings
  'settings.theme': 'Thema',
  'settings.ui_sounds': 'UI-geluiden',
  'settings.sync_settings': 'Instellingen synchroniseren',
  'settings.sync_settings_desc':
    'Apparaten waarop deze instelling aanstaat, synchroniseren volume en audio-effecten.',
  'settings.audio_locked_desc':
    'Zet instellingensynchronisatie uit om alleen dit apparaat te wijzigen.',
  'settings.audio_lock_checking_desc': 'Beheerdersrechten worden gecontroleerd.',
  'settings.virtual_effects_title': 'Virtuele effecten',
  'settings.virtual_effects_desc':
    'Past gesynthetiseerde effecten toe op het geluid. Dit kan sterke vervorming veroorzaken.',
  'settings.virtual_effect_bass': 'Bas',
  'settings.virtual_effect_treble': 'Hoge tonen',
  'settings.virtual_effect_surround': 'Surround',
  'settings.language_desc': 'Kies een taal of volg de systeemtaal.',
  'settings.theme_desc': 'Kies een licht of donker thema.',
  'player.visualizer_mode_hint': 'Kies hoe het geluid wordt gevisualiseerd.',
  'player.visualizer_help':
    'Druk op de audiovisualisatie op het startscherm om te wisselen tussen cirkel en spectrum.',
  'settings.ui_sounds_desc':
    'Schakel meldings-, binnenkomst-, vertrek- en aanraakgeluiden in of uit.',
  'settings.reverb_desc': 'Pas de galm en resonantie van het geluid aan.',
  'settings.eq_desc': 'Pas de klankkleur aan. Gebruik dit samen met de volumeregeling.',
  'settings.surround_desc': 'Vergroot de scheiding voor een ruimtelijker geluid.',
  'settings.bass_desc': 'Synthetiseert lage frequenties voor meer impact.',
  'settings.exciter_desc': 'Genereert ultrahoge frequenties voor meer helderheid.',
  'settings.role_center_desc':
    'Dit apparaat dient als middenluidspreker.\nPlaats het in het midden.',
  'settings.role_left_desc':
    'Dit apparaat dient als linkerluidspreker.\nPlaats het aan de linkerkant.',
  'settings.role_right_desc':
    'Dit apparaat dient als rechterluidspreker.\nPlaats het aan de rechterkant.',
  'settings.role_subwoofer_desc':
    'Dit apparaat dient als subwoofer.\nPlaats het waar de lage tonen zich goed verspreiden.',
  'settings.dark': 'Donker',
  'settings.light': 'Licht',
  'player.visualizer_circular': 'Cirkel',
  'player.visualizer_spectrum': 'Spectrum',
  'settings.language': 'Taal · Language',
  'settings.language_select': 'Kiezen',
  'settings.language_system': 'Systeem',
  'settings.language_dialog_title': 'Taal kiezen',
  'settings.help_translate': 'Help mee vertalen',
  'settings.language_select_aria': 'Taallijst openen',
  'settings.language_manual_aria': 'Taal handmatig kiezen',
  'settings.language_system_aria': 'Systeemtaal gebruiken',
  'settings.advanced_audio': 'Geavanceerde audio',
  'settings.spatial_audio': 'Ruimtelijke audio',
  'settings.reverb_title': 'Galm',
  'settings.rvb_studio': 'Studio',
  'settings.rvb_arena': 'Arena',
  'settings.rvb_advanced': 'Handmatig',
  'settings.rvb_off': 'Uit',
  'settings.reverb_mix': 'Galmmix',
  'settings.reverb_decay': 'Nagalmtijd',
  'settings.reverb_predelay': 'Voorvertraging van galm',
  'settings.reverb_lowcut': 'Hoogdoorlaat van galm',
  'settings.reverb_highcut': 'Laagdoorlaat van galm',
  'settings.decay_time': 'Nagalmtijd',
  'settings.predelay': 'Voorvertraging',
  'settings.eq_title': 'Equalizer',
  'settings.eq_band_aria': 'Equalizer {{freq}}',
  'settings.eq_bright': 'Helder',
  'settings.eq_warm': 'Warm',
  'settings.eq_advanced': 'Handmatig',
  'settings.eq_off': 'Uit',
  'settings.lowpass': 'Laagdoorlaat',
  'settings.highpass': 'Hoogdoorlaat',
  'settings.surround_title': 'Virtueel surroundgeluid',
  'settings.bass_title': 'Virtuele bas',
  'settings.exciter_title': 'Virtuele hoge tonen',
  'settings.subwoofer_adjust': 'Afsnijfrequentie van subwoofer',
  'settings.subwoofer_cutoff': 'Afsnijfrequentie van subwoofer',
  'settings.default_0pct': 'Standaard 0%',
  'settings.default_01s': 'Standaard 0,1 s',
  'settings.default_20khz': 'Standaard 20,0 kHz',
  'settings.default_20hz': 'Standaard 20 Hz',
  'settings.default_120hz': 'Standaard 120 Hz',
  'settings.default_5s': 'Standaard 5,0 s',
  'settings.invite_code': 'Uitnodigingscode',
  'settings.leave_session': 'Kamer verlaten',
  'connect.rename_reserved': 'Deze bijnaam is gereserveerd',
  'connect.rename_profanity': 'Ongepaste woorden gedetecteerd',
  'settings.invite_share': 'Uitnodigen en delen',
  'settings.subtab.general': 'Algemeen',
  'settings.subtab.audio': 'Audio',
  'settings.subtab.connect': 'Verbinden',
  'settings.subtab.help': 'Help',

  // Connect
  'connect.qr_title': 'Uitnodigen via QR of link',
  'connect.invite_qr_aria': 'QR-code voor uitnodiging',
  'connect.device_list': '{{count}} verbonden apparaten',
  'connect.administrator_list': '{{count}} beheerders',
  'connect.room_owner_role': 'Kamereigenaar',
  'connect.administrator_role': 'Beheerder',
  'connect.administrator_offline': 'Offline',
  'connect.administrator_settings_aria': 'Beheerdersrechten van {{name}} bewerken',
  'connect.administrator_revoke_aria': 'Beheerdersrechten van {{name}} intrekken',
  'connect.administrator_grant_aria': 'Beheerdersrechten toekennen aan {{name}}',
  'connect.kick_member_aria': '{{name}} verwijderen',
  'connect.kick_device_aria': '{{name}} verwijderen',
  'connect.administrator_revoke_title': 'Beheerdersrechten van {{name}} intrekken?',
  'connect.administrator_revoke_message': 'Deze persoon wordt niet uit de kamer verwijderd.',
  'connect.permissions_title': 'Rechten van {{name}}',
  'connect.permission_media_add': 'Media beheren',
  'connect.permission_playback_control': 'Afspelen bedienen',
  'connect.permission_members_kick': 'Leden verwijderen',
  'connect.permission_chat_notice': 'Chataankondigingen plaatsen',
  'connect.permission_inherited': 'Inbegrepen',
  'connect.kick_member_message': 'Alle apparaten verwijderen die als {{name}} zijn verbonden?',
  'connect.device_toggle': 'Verbonden apparaten van {{name}}',
  'connect.device_label': '{{platform}}-apparaat ({{code}})',
  'connect.device_label_other': 'Ander apparaat ({{code}})',
  'connect.current_device': 'Dit apparaat',
  'connect.no_session': 'Maak eerst een kamer',
  'connect.generating_qr': 'QR-code maken...',
  'connect.qr_load_failed': 'De QR-code kon niet worden geladen',
  'connect.kick_title': 'Apparaat verwijderen',
  'connect.kick_member_title': 'Deelnemer verwijderen',
  'connect.kick_message': '{{name}} uit de kamer verwijderen?',
  'connect.kick_yes': 'Verwijderen',
  'connect.kick_no': 'Nee',
  'connect.kicked_title': 'Verwijderd',
  'connect.kicked_message': 'De host of een beheerder heeft je uit deze kamer verwijderd.',
  'connect.copy_invite_link': 'Uitnodiging kopiëren',
  'connect.link_copied': 'Uitnodigingslink gekopieerd',
  'connect.code_copied': 'Uitnodigingscode gekopieerd',
  'connect.room_password_title': 'Kamerwachtwoord',
  'connect.room_password_on': 'Wachtwoord toegepast',
  'connect.room_password_show': 'Wachtwoord tonen',
  'connect.room_password_hide': 'Wachtwoord verbergen',
  'connect.room_password_copied': 'Kamerwachtwoord gekopieerd',
  'connect.room_password_invalid': 'Voer 8 cijfers in',
  'connect.room_password_disabled': 'Deelnemers hebben geen wachtwoord meer nodig',
  'connect.room_password_apply_pending':
    'Het nieuwe wachtwoord gaat in zodra de verbinding hersteld is',
  'connect.change_not_saved': 'De kamerinstellingen zijn gewijzigd, dus er is niets opgeslagen',
  'connect.pin_enabled_removed_message':
    'De host heeft een kamerwachtwoord ingesteld. Voer het in om weer deel te nemen.',
  'connect.pin_changed_removed_message':
    'De host heeft het kamerwachtwoord gewijzigd. Voer het nieuwe wachtwoord in om weer deel te nemen.',
  'connect.signaling_healthy': 'Kamerserver online',
  'connect.signaling_expired': 'Kamerverbinding beëindigd',
  'connect.signaling_expired_detail':
    'De tijd om opnieuw verbinding met deze kamer te maken is verstreken.\nHet afspelen gaat door. Als je opnieuw deelneemt, wordt de verbinding met de huidige kamer verbroken en stopt het afspelen.',
  'connect.signaling_rejoin': 'Opnieuw deelnemen',
  'connect.signaling_recovering': 'Opnieuw verbinden…',
  'connect.signaling_failed': 'Serververbinding mislukt',
  'connect.signaling_recover_action': 'Herverbinden',
  'connect.signaling_recovery_wait': 'De kamerserver wordt opnieuw gecontroleerd.',
  'connect.signaling_reconnecting': 'Opnieuw verbinden met de kamerserver · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Verbinding met de kamerserver hersteld.',
  'connect.signaling_exhausted':
    'De kamerserver reageert niet.\nNieuwe deelnemers kunnen geen verbinding maken.',
  'connect.signaling_exhausted_device':
    'Dit apparaat kan de kamerserver niet bereiken.\nControleer je internetverbinding.',
  'connect.signaling_retry': 'Opnieuw',
  'connect.signaling_restart': 'Kamer opnieuw starten',
  'connect.signaling_new_room': 'Nieuwe kamer starten',

  // Setup and demo
  'setup.host_button': 'Kamer maken',
  'setup.guest_button': 'Deelnemen aan een kamer',
  'setup.demo_button': 'Ontdek de app',
  'demo.prompt_title': 'Ervaar MUSIXQUARE',
  'demo.prompt_message': 'Welkom! Klaar voor een korte rondleiding?',
  'demo.prompt_cta': 'Rondleiding starten',
  'demo.prompt_later': 'Later',
  'demo.try_later_toast': 'Je kunt dit altijd proberen via de Help-tab',
  'demo.track_info': 'Trackinfo',
  'demo.exit': 'Rondleiding afsluiten',
  'demo.credit': 'Demotrack',
  'demo.role_title': 'Rol van dit apparaat instellen',
  'demo.effects_title': 'Effecten proberen',
  'demo.reverb': 'Galm',
  'demo.bass_boost': 'Bas versterken',
  'demo.treble_boost': 'Hoge tonen',
  'demo.surround': 'Surroundgeluid',
  'demo.role_bass_short': 'Bas',
  'demo.role_center_short': 'Midden',
  'demo.step_nav_label': 'Stappen van de rondleiding',
  'demo.step_connect': '1. Verbinden',
  'demo.step_role': '2. Rol kiezen',
  'demo.step_effects': '3. Effecten',
  'demo.step_finish': '4. Afsluiten',
  'demo.session_title': 'Je kamer: {{code}}',
  'demo.session_subtitle': 'Je kunt altijd nog een apparaat uitnodigen.',
  'demo.session_body_connected':
    'Er zijn nu {{count}} apparaten verbonden.\nStel voor elk apparaat een rol in.',
  'demo.session_body_alone':
    'Alleen dit apparaat is nu verbonden.\nNodig nu een ander apparaat uit.',
  'demo.effects_step_title': 'Stel je ideale geluid samen.',
  'demo.effects_step_subtitle':
    'Je kunt deze geavanceerde audio-effecten later altijd verfijnen in Opties.',
  'demo.finish_step_title': 'Je bent klaar!',
  'demo.finish_step_subtitle': 'Ga terug naar de app en speel samen muziek af.',
  'demo.track_list_label': 'Demotracklijst',
  'demo.host_only_exit': 'Alleen de host kan hierop drukken',
  'demo.host_only_tip': 'Alleen voor de host',
  'demo.host_ended': 'De host heeft de rondleiding beëindigd',
  'demo.external_playback_stopped':
    'De rondleiding heeft de huidige YouTube- of systeemaudioweergave gestopt',
  'setup.how_to_connect': 'Zo maak je verbinding',
  'setup.set_role': 'Rol van dit apparaat instellen',
  'setup.what_sound': 'Wat moet dit apparaat afspelen?',
  'setup.change_later': 'Je kunt dit later altijd aanpassen in Opties.',
  'setup.welcome_title': 'Welkom',
  'setup.join_session_subtitle': 'Je gaat deelnemen aan kamer {{code}}.',
  'setup.select_role': 'Kies een rol',
  'setup.select_role_alt': 'Kies een rol',
  'setup.greeting': 'Hallo!',
  'setup.hello_select_role': 'Maak een kamer of neem deel aan een bestaande kamer.',
  'setup.enter_code': 'Voer de 6-cijferige uitnodigingscode in',
  'setup.enter_host_code': 'Voer de uitnodigingscode in',
  'setup.enter_host_code_alt': 'Scan de QR-code of voer de code in.',
  'setup.scan_qr': 'QR-code scannen',
  'setup.camera_permission_denied':
    'Geen toestemming voor de camera\nSta dit toe in de browserinstellingen of voer de code in',
  'setup.camera_not_found': 'Geen bruikbare camera gevonden\nVoer de code in',
  'setup.camera_unavailable': 'Kan de camera niet starten\nVoer de code in',
  'setup.camera_stream_stalled':
    'Het camerabeeld is niet gestart\nOpen de pagina in de browser of voer de code in',
  'setup.connect_devices': 'Verbind je andere apparaten om te beginnen.',
  'setup.enter_code_connect': 'Uitnodigingscode',
  'setup.last_step': 'Laten we beginnen!',
  'setup.joining': 'Verbinden...',
  'setup.six_digit_enter': 'Voer het 6-cijferige nummer in',

  // Help
  'help.need_help': 'Hulp nodig?',
  'help.install_app': 'Webapp installeren',
  'help.local_recommended': 'Lokaal netwerk aanbevolen',
  'help.connect_all_wifi': 'Verbindingen op hetzelfde netwerk zijn het betrouwbaarst',
  'help.local_file': 'Lokaal bestand kiezen',
  'help.load_local': 'Lokaal bestand laden',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'In YouTube-modus zijn rolinstellingen en audio-effecten niet beschikbaar.',
  'help.media_synced_detail':
    'De gekozen media worden tegelijk afgespeeld op alle verbonden apparaten.',
  'help.wifi_hotspot': 'Een hotspot kan iedereen ook op hetzelfde netwerk zetten',

  // Chat
  'chat.title': 'Chat',
  'chat.open': 'Chat openen',
  'chat.open_unread': 'Chat openen, ongelezen berichten: {{count}}',
  'chat.placeholder': "Bericht of '/' voor opdrachten...",
  'chat.input_label': 'Chatbericht',
  'chat.send': 'Bericht sturen',
  'chat.start': 'Stuur het eerste bericht!',
  'chat.muted_placeholder': 'Je kunt geen berichten in deze chat sturen',
  'chat.cmd_frozen': 'De chat is vergrendeld',
  'chat.cmd_unfrozen': 'De chat is ontgrendeld',
  'chat.cmd_frozen_blocked': 'De chat is momenteel vergrendeld',
  'chat.cmd_muted': '{{name}} kan geen chatberichten meer sturen',
  'chat.cmd_unmuted': '{{name}} kan weer chatberichten sturen',
  'chat.cmd_clear': 'Chat is gewist',
  'chat.cmd_filter_on': 'Scheldwoordenfilter aan',
  'chat.cmd_filter_off': 'Scheldwoordenfilter uit',
  'chat.cmd_slowmode_on': 'Langzame modus: {{sec}} seconden tussen berichten',
  'chat.cmd_slowmode_off': 'Langzame modus uit',
  'chat.cmd_slowmode_wait': 'Wacht {{sec}} seconden voordat je een bericht verstuurt',
  'chat.cmd_notice_prefix': 'Aankondiging',
  'chat.cmd_notice_off': 'De aankondiging is voor iedereen verwijderd',
  'chat.notice_close_title': 'Aankondiging sluiten',
  'chat.notice_close_message':
    'Als je de aankondiging voor iedereen verwijdert, verdwijnt die ook van de schermen van anderen.',
  'chat.notice_close_here': 'Alleen op mijn scherm',
  'chat.notice_close_everyone': 'Voor iedereen verwijderen',
  'chat.system_sender': 'SYSTEEM',
  'chat.bot_unavailable': 'De BOT is alleen beschikbaar in PRO-kamers',
  'chat.bot_processing': 'BOT verwerkt het verzoek...',
  'chat.bot_busy': 'Stuur het opnieuw als het huidige verzoek klaar is',
  'chat.bot_completed': 'BOT-verzoek voltooid',
  'chat.bot_failed': 'BOT kon het verzoek niet uitvoeren',
  'chat.bot_no_results': 'Geen passende track gevonden. Noem zowel de titel als de artiest',
  'chat.bot_not_run':
    'Ik heb dat niet uitgevoerd. Probeer bijvoorbeeld "voeg twee jazznummers toe" of "speel het volgende nummer"',
  'chat.bot_remove_by_number':
    'Noem de nummers als je maar een paar tracks wilt verwijderen, bijvoorbeeld "remove track 3"',
  'chat.bot_clear_hint': 'Typ "clear the playlist" om ze allemaal te verwijderen',
  'chat.bot_track_missing': 'Er staat geen track met dat nummer in de afspeellijst',
  'chat.bot_playlist_missing': 'Die afspeellijst is niet beschikbaar',
  'chat.bot_cleared': 'Afspeellijst geleegd. Verwijderde tracks: {{count}}',
  'chat.bot_list_empty': 'De afspeellijst is al leeg',
  'chat.bot_playing': 'Afspelen wordt gestart',
  'chat.bot_playing_track': 'Track {{number}} wordt afgespeeld',
  'chat.bot_paused': 'Afspelen gepauzeerd',
  'chat.bot_next': 'Door naar de volgende track',
  'chat.bot_added_tracks': 'Door BOT toegevoegde tracks: {{count}}',
  'chat.bot_added_and_playing': 'Door BOT toegevoegde tracks: {{count}}. Afspelen gestart',
  'chat.bot_rate_limited':
    'Limiet voor BOT-verzoeken bereikt. Probeer het over {{duration}} opnieuw',
  'chat.decode_skip_system_message':
    'Deze track kan niet worden afgespeeld. We gaan naar de volgende track.',
  'chat.large_track_playback_system_message':
    'Deze track is erg groot, waardoor er tijdens het gebruik vertragingen kunnen optreden.',
  'chat.large_local_track_system_message':
    'Deze track neemt erg veel ruimte in en kan mogelijk niet op alle apparaten worden afgespeeld.',
  'chat.device_track_unavailable_system_message':
    'Dit apparaat kan de huidige track niet afspelen.',
  'chat.system_audio_started_system_message':
    'Het delen van systeemaudio is gestart. Andere apparaten spelen het met een kleine vertraging af. Zet het volume van de computer die deelt zo laag mogelijk om echo te voorkomen.',
  'chat.system_audio_stopped_system_message':
    'Het delen van systeemaudio is gestopt. Zet het volume van de computer die deelde weer hoger zodat die opnieuw als luidspreker kan dienen.',
  'chat.remote_upload_limited_system_message':
    'Uploadlimiet voor bestanden bereikt\nDeelnemers op afstand kunnen luisteren zodra de host maximaal een uur heeft gewacht en het opnieuw probeert',
  'chat.remote_storage_quota_system_message':
    'Limiet voor delen op afstand bereikt.\nDeelnemers op afstand kunnen luisteren zodra de host maximaal een uur heeft gewacht en het opnieuw probeert.',
  'chat.remote_upload_failed_system_message':
    'Upload van een bestand op afstand mislukt\nDeelnemers op afstand kunnen luisteren zodra de host het opnieuw afspeelt',
  'chat.remote_file_too_large_system_message':
    'Dit bestand is groter dan 200 MB en kan niet worden ontvangen',
  'chat.host_background_system_message':
    'De host staat op de achtergrond. De kamer kan instabiel zijn',
  'chat.host_unresponsive_system_message':
    'Het hostapparaat reageert niet. De kamer kan instabiel zijn',
  'chat.host_back_system_message': 'De host is terug',
  'chat.network_lost_system_message': 'Dit apparaat is offline. Controleer je internetverbinding',
  'chat.network_back_system_message': 'Weer verbonden met de host',
  'chat.missed_while_disconnected':
    'Berichten die zijn verstuurd terwijl je verbinding was verbroken, kunnen niet worden getoond',
  'chat.pinned_close': 'Aankondiging sluiten',
  'chat.cmd_whisper_from': 'Privébericht van {{name}}',
  'chat.cmd_whisper_to': 'Privébericht aan {{name}}',
  'chat.preview_whisper_from': 'Privé van {{name}}',
  'chat.preview_whisper_to': 'Privé aan {{name}}',
  'chat.cmd_target_not_found': 'Deelnemer niet gevonden: {{target}}',
  'chat.cmd_no_permission': 'Je hebt geen toestemming',
  'chat.not_applied':
    'Wat je net hebt verstuurd, is niet in de kamer aangekomen\nProbeer het zo opnieuw',
  'chat.whisper_not_delivered':
    'De verbinding van de ander is verbroken, dus het privébericht is niet bezorgd',
  'chat.cmd_self_refused': 'Je kunt deze opdracht niet op jezelf gebruiken',
  'chat.cmd_kick_protected': 'De host en beheerders kunnen niet worden verwijderd',
  'chat.cmd_kick_protected_pro': 'De kamereigenaar en beheerders kunnen niet worden verwijderd',
  'chat.cmd_nick_changed': 'Bijnaam gewijzigd in {{name}}',
  'chat.cmd_already_op': '{{name}} is al beheerder',
  'chat.cmd_not_op': '{{name}} is geen beheerder',
  'chat.cmd_op_granted': '{{name}} is nu beheerder',
  'chat.cmd_op_revoked': '{{name}} is geen beheerder meer',
  'chat.cmd_op_pro': 'In PRO-kamers kiest de kamereigenaar de beheerders op de tab Verbinden',
  'chat.cmd_help_title': 'Beschikbare opdrachten',
  'chat.cmd_help_target_hint':
    '* Vul voor [deelnemer] het nummer of de bijnaam uit /users in (bijv. #1)',
  'chat.cmd_unknown': 'Onbekende opdracht: /{{cmd}}',
  'chat.cmd_usage': 'Gebruik: {{usage}}',
  'chat.cmd_users_title': 'Verbonden deelnemers',
  'chat.cmd_users_me': 'ik',
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [verzoek]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 seconden]',
  'chat.cmd_u_w': '/w [deelnemer] [bericht]',
  'chat.cmd_u_whisper': '/whisper [deelnemer] [bericht]',
  'chat.cmd_u_notice': '/notice [bericht | off]',
  'chat.cmd_u_nick': '/nick [nieuwe naam]',
  'chat.cmd_u_kick': '/kick [deelnemer]',
  'chat.cmd_u_op': '/op [deelnemer]',
  'chat.cmd_u_deop': '/deop [deelnemer]',
  'chat.cmd_u_mute': '/mute [deelnemer]',
  'chat.cmd_u_unmute': '/unmute [deelnemer]',
  'chat.cmd_d_help': 'Opdrachtenlijst',
  'chat.cmd_list_aria': 'Opdrachtenlijst',
  'chat.cmd_d_users': 'Verbonden deelnemers bekijken',
  'chat.cmd_d_bot': 'AI vragen de afspeellijst te beheren',
  'chat.cmd_d_clear': 'Chatgeschiedenis voor iedereen wissen',
  'chat.cmd_d_screensaver': 'Schermbeveiliging openen',
  'chat.cmd_d_filter': 'Scheldwoordenfilter',
  'chat.cmd_d_freeze': 'Chat vergrendelen',
  'chat.cmd_d_slowmode': 'Langzame modus (0\u00a0=\u00a0uit)',
  'chat.cmd_d_w': 'Privébericht',
  'chat.cmd_d_notice': 'Aankondiging',
  'chat.cmd_d_nick': 'Bijnaam wijzigen (inloggen vereist)',
  'chat.cmd_d_kick': 'Deelnemer verwijderen',
  'chat.cmd_d_op': 'Beheerder maken',
  'chat.cmd_d_deop': 'Beheerdersrechten intrekken',
  'chat.cmd_d_mute': 'Chat van deelnemer beperken',
  'chat.cmd_d_unmute': 'Chat van deelnemer vrijgeven',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Systeemdebug-info',
  'chat.debug_copied':
    'Debug-info gekopieerd\nStuur dit naar de ontwikkelaar als je een fout hebt gevonden',
  'chat.seek_to': 'Spoel naar {{time}}',
  'chat.seek_past_end': 'Deze track is korter dan {{time}}',
  'chat.copied': 'Chatbericht gekopieerd',
  'chat.copy_hint': 'Druk op Enter om dit chatbericht te kopiëren',
  'chat.peer_connected': '{{name}} neemt nu deel',
  'chat.peers_connected': '{{count}} personen nemen nu deel',
  'chat.tracks_added': '{{name}} heeft {{count}} tracks toegevoegd',
  'chat.track_added_named': '{{name}} heeft 1 track toegevoegd: {{title}}',
  'chat.tracks_added_named': '{{name}} heeft {{count}} tracks toegevoegd, waaronder {{title}}',
  'chat.peer_disconnected': '{{name}} is vertrokken',
  'chat.peer_renamed': '{{old}} heeft de bijnaam gewijzigd in {{name}}',
  'chat.peers_disconnected': '{{count}} personen zijn vertrokken',
  'chat.participant_connection_unstable_recovering':
    'De verbinding van {{name}} is instabiel. We proberen deze te herstellen.',
  'chat.empty_html': 'Nog geen berichten.<br>Stuur het eerste bericht!',
  'chat.msg_truncated': 'Bericht ingekort tot {{max}} tekens',
  'chat.limit_remaining': 'Resterende tekens: {{count}}',
  'chat.limit_reached': 'Maximale berichtlengte bereikt',
  'chat.scroll_to_bottom': 'Naar onderen scrollen',

  // YouTube
  'youtube.enter_link': 'YouTube-link invoeren',
  'youtube.enter_source': 'YouTube-link of zoekterm',
  'youtube.enter_link_prompt': 'Voer een YouTube-link of zoekterm in',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Samen YouTube kijken',
  'youtube.ready': 'YouTube is klaar!\nDruk op Afspelen',
  'youtube.thumbnail': 'YouTube-voorbeeldminiatuur',
  'youtube.load_fail': 'YouTube laden mislukt\nControleer je internetverbinding',
  'youtube.video_unavailable': 'Video niet beschikbaar, naar de volgende track',
  'youtube.device_unavailable': 'Dit apparaat kan deze video niet afspelen',
  'youtube.device_unavailable_next':
    'Dit apparaat kan deze video niet afspelen\nProbeer de volgende track',
  'youtube.video_unplayable': 'Deze video kan niet worden afgespeeld',
  'youtube.load_timeout': 'YouTube laden duurde te lang\nProbeer opnieuw',
  'youtube.invalid_link': 'Ongeldige YouTube-link',
  'youtube.effects_disabled': 'Samen YouTube kijken\nGeavanceerde audio-effecten zijn uit',
  'youtube.enter_link_placeholder': 'Voer een video- of afspeellijstlink in',
  'youtube.enter_source_toast': 'Voer een YouTube-link of zoekterm in',
  'youtube.fetching_info': 'Video-info laden...',
  'youtube.fetch_failed': 'Video-info kon niet worden geladen',
  'youtube.link_refused':
    'Deze link kan niet worden toegevoegd\nMisschien is hij privé, verwijderd of niet toegestaan buiten YouTube',
  'youtube.playlist_too_long':
    "De afspeellijst is te lang\nJe kunt maximaal 5.000 video's toevoegen",
  'youtube.playlist_name_unknown': 'Naam van de afspeellijst onbekend, maar je kunt hem toevoegen',
  'youtube.playlist_refused_video_added':
    'Afspeellijst kon niet worden geladen, alleen deze video wordt toegevoegd',
  'youtube.enter_link_toast': 'Voer een YouTube-link in',
  'youtube.tap_to_play': 'TIK OM AF TE SPELEN',
  'youtube.added_to_playlist': 'Toegevoegd aan afspeellijst',
  'youtube.search_button': 'Zoeken',
  'youtube.search_prompt': "Druk op Enter of Zoeken om video's te vinden",
  'youtube.search_prompt_long': 'Druk op Enter of Zoeken om met de eerste 120 tekens te zoeken',
  'youtube.searching': 'Zoeken op YouTube...',
  'youtube.search_no_results': "Geen video's gevonden",
  'youtube.search_failed': 'Zoeken op YouTube is mislukt\nProbeer het zo opnieuw',
  'youtube.search_limited':
    'Zoeken is nu niet beschikbaar\nPlak een YouTube-link om die toe te voegen',
  'youtube.search_selected': 'Gekozen video klaar om toe te voegen',
  'youtube.search_results': 'YouTube-zoekresultaten',
  'youtube.live_sync_warning': 'Livestreams zijn moeilijk precies te synchroniseren',

  // Network
  'network.disconnected': 'Verbinding verbroken',
  'network.cant_join': 'Kamer niet gevonden.\nControleer je netwerk.',
  'network.session_full': 'De kamer is vol',
  'network.session_full_detail':
    'Deze kamer heeft al het maximum van 100 verbonden apparaten, inclusief de host.',
  'network.op_granted': 'Beheerdersrechten toegekend',
  'network.op_revoked': 'Beheerdersrechten ingetrokken',
  'network.op_ended_by_login': '{{name}} heeft ingelogd en heeft geen beheerdersrechten meer',

  // Toast
  'toast.screensaver_youtube':
    'De schermbeveiliging is niet beschikbaar tijdens het afspelen van YouTube',
  'toast.device_disconnected': 'Verbinding met {{name}} verbroken',
  'toast.devices_disconnected': 'Verbinding met {{count}} apparaten verbroken',
  'toast.device_conn_error': 'Verbindingsfout met {{name}}',
  'toast.device_kicked': '{{name}} is verwijderd',
  'toast.physical_device_kicked': '{{name}} is verwijderd',
  'toast.already_left_room': '{{name}} heeft de kamer al verlaten',
  'toast.administrator_already_revoked': 'Beheerdersrechten zijn al ingetrokken',
  'toast.remote_decode_device_wait':
    'Een apparaat kon deze track niet afspelen\nAfspelen gaat door voor de anderen',
  'toast.added_tracks': '{{count}} tracks toegevoegd',
  'toast.tracks_left_out_full': 'Niet toegevoegd omdat de afspeellijst vol is: {{count}}',
  'toast.deleted_tracks': '{{count}} tracks verwijderd',
  'toast.copied_tracks': '{{count}} tracks gekopieerd',
  'toast.moved_tracks': '{{count}} tracks verplaatst',
  'toast.preparing': 'Voorbereiden: {{name}}',
  'toast.file_save_error': 'Bestand opslaan mislukt: {{name}}',
  'toast.preparing_next': 'Volgende track voorbereiden... ({{name}})',
  'toast.file_read_error': 'Bestand lezen mislukt: {{name}}',
  'toast.host_ended_connection': 'De host heeft de verbinding beëindigd',
  'toast.host_background_blocked':
    'Het hostapparaat staat op de achtergrond\nDe bediening werkt weer zodra de host de app opent',
  'toast.host_demo_blocked':
    'De host geeft nu de rondleiding\nProbeer het opnieuw als die is afgelopen',
  'toast.host_unresponsive_chat':
    'Bericht kon niet worden verzonden\nHet hostapparaat reageert niet',
  'toast.host_unresponsive_blocked':
    'Verzoek kon niet worden verzonden\nHet hostapparaat reageert niet',
  'toast.host_audio_stopped':
    'De audio op het hostapparaat is gestopt\nHet afspelen begint zodra de host de audio herstelt',
  'toast.offline_chat': 'Bericht kon niet worden verzonden\nControleer je internetverbinding',
  'toast.offline_blocked': 'Verzoek kon niet worden verzonden\nControleer je internetverbinding',
  'toast.announcement_available': 'Nieuwe aankondiging\nBekijk het chatvenster',
  'toast.copy_failed': 'Kopiëren mislukt',
  'toast.email_copied': 'E-mailadres gekopieerd!',
  'toast.settings_sync_enabled': 'Instellingensynchronisatie staat aan',
  'toast.settings_sync_admin_required':
    'Instellingensynchronisatie staat aan\nZet uit in Opties voor alleen dit apparaat',
  'toast.language_load_failed': 'De taal kon niet worden geladen\nControleer je internetverbinding',
  'toast.virtual_bass_on': 'Virtuele bas staat aan',
  'toast.virtual_bass_off': 'Virtuele bas staat uit',
  'toast.virtual_treble_on': 'Virtuele hoge tonen staan aan',
  'toast.virtual_treble_off': 'Virtuele hoge tonen staan uit',
  'toast.virtual_surround_on': 'Virtueel surroundgeluid staat aan',
  'toast.virtual_surround_off': 'Virtueel surroundgeluid staat uit',
  'toast.virtual_effects_off': 'Alle virtuele effecten staan uit',
  'toast.media_management_required': 'Toestemming voor mediabeheer vereist',
  'toast.playback_control_required': 'Toestemming voor afspeelbediening vereist',
  'toast.member_management_required': 'Toestemming voor het verwijderen van leden vereist',
  'toast.chat_notice_required': 'Toestemming voor chataankondigingen vereist',
  'toast.room_owner_required': 'Alleen de kamereigenaar kan dit wijzigen',
  'toast.media_management_checking':
    'Toestemming voor mediabeheer wordt gecontroleerd\nProbeer het zo opnieuw',
  'toast.playback_control_checking':
    'Toestemming voor afspeelbediening wordt gecontroleerd\nProbeer het zo opnieuw',
  'toast.member_management_checking':
    'Toestemming voor het verwijderen van leden wordt gecontroleerd\nProbeer het zo opnieuw',
  'toast.chat_notice_checking':
    'Toestemming voor chataankondigingen wordt gecontroleerd\nProbeer het zo opnieuw',
  'toast.admin_permission_checking':
    'Beheerdersrechten worden gecontroleerd\nProbeer het zo opnieuw',
  'toast.room_owner_checking':
    'Rechten van de kamereigenaar worden gecontroleerd\nProbeer het zo opnieuw',
  'toast.host_checking': 'Rechten van de host worden gecontroleerd\nProbeer het zo opnieuw',
  'toast.system_audio_owner_required':
    'Alleen de host kan systeemaudio delen\nGebruik het tabblad dat de kamer heeft geopend',
  'toast.host_setting_required': 'Alleen de host kan deze instelling wijzigen',
  'toast.no_tracks': 'Geen tracks om af te spelen',
  'toast.add_media_to_play': 'Voeg media toe om af te spelen',
  'toast.no_invite_code': 'Nog geen uitnodigingscode',
  'toast.cant_select_file': 'Kan geen bestand kiezen',
  'toast.unsupported_files_excluded': 'Niet-ondersteunde bestanden overgeslagen: {{count}}',
  'toast.oversized_files_excluded': 'Bestanden groter dan 200 MB overgeslagen: {{count}}',
  'toast.no_supported_audio_files':
    'Geen ondersteunde audiobestanden gevonden\nKies een bestand zoals mp3, m4a of wav',
  'toast.folders_not_added': 'Mappen kunnen niet worden toegevoegd\nKies de bestanden in de map',
  'toast.sync_reset': 'Handmatige synchronisatie teruggezet op 0',
  'toast.stop_sent': 'Stopverzoek verzonden',
  'toast.hprecision_sync': 'Audio voorbereiden…',
  'toast.file_ready': 'Je bestand is klaar!\nDruk op Afspelen',
  'toast.file_ready_too_large_for_some':
    'Je bestand is klaar!\nSommige deelnemers kunnen het niet ontvangen: het is groter dan 200 MB',
  'toast.many_local_participants':
    'Er zijn meer dan 8 apparaten van deelnemers op hetzelfde netwerk\nVanaf het volgende bestand kan het langer duren voordat ze het ontvangen',
  'toast.sync_not_in_system_audio':
    'Synchronisatie is niet beschikbaar tijdens het delen van systeemaudio',
  'toast.sync_not_ready': 'Nog niet klaar\nProbeer het zo opnieuw',
  'toast.sync_no_media': 'Er is niets om te synchroniseren\nKies eerst iets om af te spelen',
  'toast.track_unplayable_here':
    'Dit apparaat kan de huidige track niet afspelen\nNeem opnieuw deel aan de kamer om het nog eens te proberen',
  'toast.host_ad': 'De host lijkt een advertentie te bekijken',
  'toast.yt_sync_start': 'Synchroniseren...',
  'toast.yt_rendezvous_start': 'Afstemmen op de host...',
  'toast.yt_rendezvous_done': 'Synchronisatie voltooid',
  'toast.yt_rendezvous_host_paused': 'De host heeft gepauzeerd; alleen de positie is afgestemd',
  'toast.yt_rendezvous_no_data':
    'Er zijn nog geen afspeelgegevens van de host\nProbeer het zo opnieuw',
  'toast.yt_rendezvous_timeout': 'Synchronisatie mislukt\nProbeer het zo opnieuw',
  'toast.yt_manual_sync_prompt':
    'Automatische synchronisatie is zojuist geprobeerd\nPas de waarde nu aan als je nog vertraging merkt',
  'toast.playlist_ended': 'Het laatste item is afgelopen',
  'toast.connection_closing': 'Verbinding verloren, instelling niet gesynchroniseerd',
  'toast.host_changed_setting': 'Het volume of de audio-effecten van de kamer zijn gewijzigd',
  'toast.session_mismatch': 'De bestandsoverdracht wordt opnieuw geprobeerd',

  // Transfer and remote sharing
  'transfer.demo_loading': 'Demotrack laden vanaf server...',
  'transfer.demo_loaded': 'Demotrack klaar',
  'transfer.demo_load_fail': 'Rondleiding laden mislukt\nProbeer het zo opnieuw',
  'transfer.demo_loading_short': 'Demotrack laden...',
  'transfer.file_requesting': 'Bestand aanvragen...',
  'transfer.file_sending': 'Bestand versturen…',
  'transfer.file_wait': 'Wachten op bestand...\nEven geduld',
  'share.remote.uploading': 'Bestand uploaden...',
  'share.remote.upload_ready': 'Delen op afstand is klaar',
  'share.remote.waiting': 'Wachten op gedeeld bestand...',
  'share.remote.downloading': 'Gedeeld bestand downloaden...',
  'share.remote.upload_failed': 'Delen op afstand mislukt: {{msg}}',
  'share.remote.retry_message':
    'Deelnemers op afstand kunnen deze track niet horen. Opnieuw proberen?',
  'share.remote.timeout': 'Delen op afstand duurde te lang',
  'share.remote.too_large': 'Bestand te groot (max. 200 MB)',
  'share.remote.network_error': 'Netwerkfout tijdens delen op afstand',
  'share.remote.download_network_error':
    'Netwerkfout tijdens het downloaden van het bestand\nNeem opnieuw deel aan de kamer om het nog eens te proberen',
  'share.remote.rate_limited': 'Te veel uploads voor delen op afstand\nProbeer het zo opnieuw',
  'share.remote.upload_limited':
    'Uploadlimiet voor bestanden bereikt\nWacht maximaal een uur en probeer het dan opnieuw',
  'share.remote.quota_reached':
    'Opslaglimiet voor delen op afstand bereikt\nWacht maximaal een uur en probeer het dan opnieuw',
  'share.remote.expired':
    'De link naar het gedeelde bestand is verlopen\nNeem opnieuw deel aan de kamer om het nog eens te proberen',
  'share.remote.unavailable': 'Delen op afstand mislukt\nProbeer het zo opnieuw',
  'transfer.preload_fail':
    'De track kon niet worden geladen\nDe bestandsoverdracht wordt opnieuw geprobeerd',
  'transfer.download_finishing': 'Download afronden...',
  'transfer.preparing_next': 'Volgende track voorbereiden...',
  'transfer.preparation_delayed':
    'De voorbereiding duurt langer...\nHet bestand wordt opnieuw bij de host opgevraagd',
  'transfer.receiving': 'Ontvangen...',
  'transfer.check_conn_type': 'Verbinding controleren...',
  'transfer.preload_pending': 'Wachten op vooraf laden: {{name}}',
  'transfer.preparing_name': 'Voorbereiden: {{name}}',
  'transfer.recovery_failed':
    'Bestand downloaden mislukt\nNeem opnieuw deel aan de kamer om het nog eens te proberen',
  'transfer.source_unreadable':
    'Het bestand voor de deelnemers kan niet worden gelezen\nVoeg de track opnieuw toe',

  // Error
  'error.https_required': 'HTTPS vereist: werkt alleen via een beveiligde verbinding',
  'error.browser_update': 'Werk je browser bij naar een recente versie.',
  'error.load_failed': 'Laden mislukt: {{msg}}',
  'error.track_unplayable': 'Deze track kan niet worden afgespeeld',
  'error.long_file_format':
    'Dit apparaat kan lange bestanden in deze indeling niet afspelen\nMP3-, FLAC-, WAV- en AAC-bestanden kunnen wel worden afgespeeld',
  'error.audio_decode_fail': 'De track kon niet worden afgespeeld',
  'error.all_tracks_failed': 'Geen afspeelbare tracks in de afspeellijst',
  'error.audio_engine_prepare': 'Audio-engine kon niet worden voorbereid',
  'error.session_create_fail': 'De kamer kon niet worden gemaakt',
  'error.network_generic': 'Er is een netwerkfout opgetreden',
  'error.session_handshake_failed':
    'De verbinding met de kamer kon niet worden voltooid. Vernieuw de pagina op beide apparaten en probeer het opnieuw.',
  'error.host_unreachable':
    'Kan geen verbinding maken met het hostapparaat\nProbeer een ander netwerk of vraag de host de app te openen',
  'error.host_disconnected': 'Verbinding met de host verbroken',
  'error.host_conn_error': 'Er is een fout opgetreden bij verbinden met de host',
  'error.connect_failed': 'Verbinding mislukt',
  'error.peer_not_ready': 'De verbinding tussen de apparaten is nog niet klaar',
  'error.network_init_failed': 'Netwerk initialiseren mislukt',
  'error.no_host_id': 'Geen host-ID gevonden',
  'error.peer_unavailable': 'Kamer niet gevonden\nControleer de code opnieuw',
  'error.host_left':
    'De host lijkt de kamer te hebben verlaten\nAls de host een nieuwe kamer opent, doe dan mee met de nieuwe code',
  'error.host_away': 'De host is nu niet verbonden\nProbeer het zo opnieuw',
  'error.network_issue': 'Er is een netwerkprobleem\nControleer je internetverbinding',
  'error.signal_server_fail': 'De kamerserver is niet bereikbaar\nProbeer het zo opnieuw',
  'error.service_maintenance': 'De service is in onderhoud\nProbeer het zo opnieuw',
  'error.server_disconnected': 'Verbinding met server verbroken',
  'error.session_id_unavailable': 'Kamer-ID is niet beschikbaar\nProbeer het opnieuw',
  'error.webrtc_failed':
    'De apparaten konden niet worden verbonden\nProbeer een ander netwerk of een andere browser',
  'error.browser_unsupported':
    'Deze browser ondersteunt geen realtime verbindingen\nProbeer de nieuwste versie van Chrome of Safari',
  'error.ssl_required': 'Een beveiligde verbinding (HTTPS) is vereist',
  'error.room_password_required': 'Deze kamer vereist een wachtwoord.',
  'error.room_password_invalid': 'Het kamerwachtwoord klopt niet.',

  // Dialog
  'dialog.large_room_file.title': 'Bestanden delen in een grote kamer',
  'dialog.large_room_file.message':
    'Er zijn meer dan 8 deelnemersapparaten op hetzelfde netwerk, dus bestanden worden via een internetserver verzonden. Dit kan langer duren.\n\nDoorgaan?',
  'dialog.continue': 'Doorgaan',
  'dialog.file_drop.title': 'Lokale bestanden toevoegen',
  'dialog.file_drop.message': '{{count}} bestanden toevoegen?',
  'dialog.file_drop.unsupported_notice':
    '{{count}} niet-ondersteunde bestanden worden niet toegevoegd.',
  'dialog.file_drop.folder_notice': 'Mappen worden niet toegevoegd.',
  'dialog.return_home_title': 'Kamer verlaten',
  'dialog.return_home_msg': 'Terug naar het startscherm?',
  'dialog.return_home_detail': 'De verbinding met de huidige kamer wordt verbroken.',
  'dialog.return_home_host_detail':
    'Als je weggaat, wordt de kamer gesloten en wordt de verbinding van iedereen verbroken.',
  'dialog.return_home_uploads': 'De upload van {{count}} tracks wordt geannuleerd.',
  'dialog.leaving_session': 'Kamer verlaten...',
  'dialog.refreshing_session': 'Kamer wordt vernieuwd...',
  'dialog.background_resume_title': 'De app ging kort naar de achtergrond',
  'dialog.audio_recovery_title': 'De audio is onverwacht gepauzeerd',
  'dialog.audio_recovery_message':
    'Er komt geen geluid uit dit apparaat. Druk op de knop hieronder om de audio te herstellen. De kamer blijft verbonden.',
  'dialog.audio_recovery_action': 'Herstel audio',
  'dialog.background_resume_message':
    'Als de synchronisatie niet klopt of er geen audio wordt afgespeeld, sluit je de app volledig en open je hem opnieuw.',
  'dialog.background_resume_host_message':
    'Als de synchronisatie niet klopt of er geen audio wordt afgespeeld, pauzeer je het afspelen en start je het opnieuw.\nAls je de app sluit, wordt de kamer gesloten en wordt de verbinding van iedereen verbroken.',
  'dialog.background_resume_sync_fallback_message':
    'Als de synchronisatie niet klopt of er geen audio wordt afgespeeld, sluit je de app volledig en open je hem opnieuw.',
  'dialog.got_it': 'Begrepen',
  'dialog.continue_using': 'Doorgaan',
  'dialog.leave_session': 'Verlaten',
  'dialog.host_unresponsive_title': 'Geen reactie van het hostapparaat',
  'dialog.host_unresponsive_message':
    'Controleer of MUSIXQUARE op het hostapparaat geopend is.\nJe kunt blijven wachten of de kamer verlaten.',
  'dialog.offline_message':
    'Controleer je internetverbinding.\nJe kunt blijven wachten of de kamer verlaten.',
  'dialog.keep_waiting': 'Blijven wachten',
  'dialog.keep_open_title': 'Houd de app open',
  'dialog.keep_open_message':
    'Als je naar een andere app overschakelt of het scherm uitgaat, kunnen YouTube-tracks stoppen of niet meer synchroon lopen.\nAls het hostapparaat naar de achtergrond gaat, kan de hele kamer stilvallen.',
  'dialog.keep_open_message_pro':
    'Als je naar een andere app overschakelt of het scherm uitgaat, kunnen YouTube-tracks stoppen of niet meer synchroon lopen.',
  'dialog.sw_update_title': 'Update',
  'dialog.sw_update_msg': 'Er staat een nieuwe versie klaar\nVernieuw om bij te werken',
  'dialog.sw_update_apply': 'Toepassen',
  'dialog.sw_update_apply_msg':
    'Er staat een nieuwe versie klaar.\nToepassen laadt de pagina opnieuw.',
  'dialog.sw_update_room_host_msg':
    'Er staat een nieuwe versie klaar.\nOm deze toe te passen, moet je de kamer opnieuw openen.',
  'dialog.sw_update_room_guest_msg':
    'Er staat een nieuwe versie klaar.\nOm deze toe te passen, moet je opnieuw aan de kamer deelnemen.',
  'dialog.feature_refresh_title': 'Vernieuwen nodig',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE is bijgewerkt.\nVernieuw de pagina om het normaal te blijven gebruiken.',
  'dialog.feature_refresh_offline_msg':
    'Er is een netwerkprobleem.\nControleer je internetverbinding.',
  'dialog.feature_refresh_room_host_note':
    'Als je de pagina vernieuwt, moet je de kamer opnieuw openen.',
  'dialog.feature_refresh_room_guest_note':
    'Als je de pagina vernieuwt, moet je opnieuw aan de kamer deelnemen.',
  'dialog.reconnect_ask': 'Opnieuw verbinden?',
  'dialog.host_lost_msg': 'De host heeft de kamer verlaten of de internetverbinding is verbroken.',
  'dialog.last_message_unconfirmed': 'Je laatste bericht is mogelijk niet bezorgd',
  'dialog.reconnect': 'Herverbinden',
  'dialog.go_back': 'Terug',
  'dialog.step_next': 'Volgende',
  'dialog.step_back': 'Terug',
  'dialog.room_password_title': 'Kamerwachtwoord invoeren',
  'dialog.room_password_msg': 'Je hebt een wachtwoord nodig om aan deze kamer deel te nemen.',
  'dialog.room_password_retry_msg': 'Dat wachtwoord klopt niet',
  'dialog.room_password_timeout_msg': 'Verbinding duurde te lang. Voer het wachtwoord opnieuw in.',
  'dialog.room_password_placeholder': '8-cijferig wachtwoord',
  'dialog.room_password_rate_limited':
    'Je hebt te vaak een verkeerd wachtwoord ingevoerd\nProbeer het over {{count}} minuten opnieuw',
  'dialog.room_password_rate_limited_later':
    'Je hebt te vaak een verkeerd wachtwoord ingevoerd\nProbeer het straks opnieuw',
  'dialog.session_lost_msg':
    'De app ging in de slaapstand of verloor de verbinding, waardoor dit apparaat is losgekoppeld van de andere. Start opnieuw om een nieuwe kamer te maken.',
  'dialog.session_lost_guest_msg':
    'De app ging in de slaapstand of verloor de verbinding, waardoor dit apparaat is losgekoppeld van de andere. Start opnieuw om weer aan deze kamer deel te nemen.',
  'dialog.session_lost_btn': 'Herstarten',

  // ─── PRO Rooms ──────────────────────────────────────────────
  'pro.activation_account_title': 'Kies een account voor deze PRO-kamer',
  'pro.activation_account_message': 'Deze kamer registreren op het account “{{name}}”?',
  'pro.activation_account_login_message':
    'Log in met het account waarop je deze kamer wilt registreren.',
  'pro.activation_account_continue': 'Registreren',
  'pro.activation_account_switch': 'Ander account',
  'pro.activation_account_unavailable':
    'We konden je account niet verifiëren. Probeer het zo opnieuw.',
  'pro.claim_retry_title': 'PRO-link opnieuw proberen?',
  'pro.claim_retry_message':
    'De verbinding werd onderbroken. De link wordt veilig op dit scherm bewaard, zodat je het opnieuw kunt proberen.',
  'pro.claim_unavailable_title': 'Deze link kan niet meer worden gebruikt',
  'pro.claim_login_title': 'Log eerst in',
  'pro.claim_login_button': 'Inloggen',
  'pro.claim_login_message':
    'Log in met het account dat eigenaar van deze PRO-kamer wordt en stel de bijnaam in. De link blijft alleen in het geheugen van dit tabblad bewaard.',
  'pro.claim_popup_blocked_message':
    'Je browser heeft het inlogvenster geblokkeerd. Sta pop-ups voor MUSIXQUARE toe en probeer het opnieuw.',
  'pro.claim_existing_account_title': 'Log in met het gekoppelde account',
  'pro.claim_existing_account_message':
    'Deze link is gekoppeld aan een MUSIXQUARE-account dat al een bijnaam heeft. Kies het Google-account dat voor deze link is opgegeven.',
  'pro.claim_choose_account_button': 'Ander account',
  'pro.claim_account_capacity_title': 'Dit account kan geen extra kamer koppelen',
  'pro.claim_account_capacity_message':
    'Aan elk account kan maar één PRO-kamer worden gekoppeld. Open deze link opnieuw met een ander account dat geen PRO-kamer heeft.',
  'pro.claim_account_capacity_contact_message':
    'Aan elk account kan maar één PRO-kamer worden gekoppeld. Mail naar contact@musixquare.com als je hulp nodig hebt.',
  'pro.claim_failed_title': 'De aanvraag kon niet worden voltooid',
  'pro.claim_failed_message':
    'Voor de veiligheid is deze link niet opnieuw geprobeerd. Mail naar contact@musixquare.com als je een nieuwe link nodig hebt.',
  'pro.new_link_message':
    'De link is verlopen of al gebruikt. Mail naar contact@musixquare.com als je een nieuwe link nodig hebt.',
  'pro.not_ready_title': 'Deze PRO-kamer is nog niet klaar',
  'pro.not_ready_message': 'De kamereigenaar moet deze eerst activeren.',
  'pro.suspended_title': 'Deze PRO-kamer is niet beschikbaar',
  'pro.suspended_message':
    'Neem contact op met de kamereigenaar. Mail naar contact@musixquare.com als de kamer van jou is.',
  'pro.suspended_link_message':
    'Deze link kan niet meer worden gebruikt. Mail naar contact@musixquare.com als je een nieuwe link nodig hebt.',
  'pro.loading': 'PRO-kamer laden...',
  'pro.reconnecting': 'Opnieuw verbinden...',
  'pro.connecting_server': 'Verbinden met de server...',
  'pro.pin_title': 'Kamerwachtwoord invoeren',
  'pro.pin_message': 'Voer het 8-cijferige wachtwoord van deze PRO-kamer in.',
  'pro.pin_retry_message': 'Het wachtwoord klopt niet',
  'pro.pin_owner_login': 'Inloggen als kamereigenaar',
  'pro.pin_owner_login_other_account': 'Dit account kan niet deelnemen zonder het wachtwoord',
  'pro.pin_change_title': 'Kamerwachtwoord wijzigen',
  'pro.pin_change_message': 'Stel een nieuw wachtwoord van 8 cijfers in.',
  'pro.pin_changed': 'Kamerwachtwoord gewijzigd',
  'pro.pin_enable_title': 'Kamerwachtwoord instellen',
  'pro.pin_enabled': 'Kamerwachtwoord ingesteld',
  'pro.pin_members_title': 'Wat moet er met de huidige deelnemers gebeuren?',
  'pro.pin_members_keep': 'Iedereen blijft',
  'pro.pin_members_keep_detail':
    'Alleen apparaten die opnieuw of voor het eerst deelnemen, moeten het wachtwoord invoeren.',
  'pro.pin_members_reenter': 'Iedereen neemt opnieuw deel',
  'pro.pin_members_reenter_detail':
    'Iedereen moet opnieuw deelnemen, ook je andere apparaten. Aanbevolen om onbekenden in één keer te verwijderen.',
  'pro.pin_enabled_removed_title': 'De kamer heeft nu een wachtwoord',
  'pro.pin_enabled_removed_message':
    'De kamereigenaar heeft een wachtwoord voor deze kamer ingesteld. Voer het in om opnieuw deel te nemen.',
  'pro.pin_changed_removed_title': 'Het kamerwachtwoord is gewijzigd',
  'pro.pin_changed_removed_message':
    'De kamereigenaar heeft het kamerwachtwoord gewijzigd. Voer het nieuwe wachtwoord in om opnieuw deel te nemen.',
  'pro.pin_owner_removed_message':
    'Er is op een ander apparaat van je een nieuw kamerwachtwoord ingesteld, dus dit apparaat heeft de kamer ook verlaten. Als kamereigenaar kun je zonder wachtwoord opnieuw deelnemen.',
  'pro.removed_title': 'Verwijderd uit deze kamer',
  'pro.removed_message': 'De kamereigenaar of een beheerder heeft je uit deze kamer verwijderd.',
  'pro.device_removed_message':
    'Een ander apparaat dat met je account is ingelogd, heeft dit apparaat losgekoppeld van de kamer.',
  'pro.owner_only': 'Alleen de kamereigenaar kan dit doen',
  'pro.transfer_done_title': 'Je bent nu de eigenaar van deze kamer',
  'pro.transfer_done_message':
    'Het kamerwachtwoord staat uit, dus iedereen met de uitnodigingscode kan deelnemen. Stel indien nodig een kamerwachtwoord in op de tab Verbinden.',
  'pro.connect_failed': 'Kan geen verbinding maken met de PRO-kamer',
  'pro.maintenance_notice': 'De service is in onderhoud',
  'pro.track_load_failed': 'De track kon niet worden geladen',
  'pro.room_full': 'Deze PRO-kamer is vol',
  'pro.room_full_detail':
    'Er is plaats voor maximaal 100 apparaten, inclusief dat van de kamereigenaar\nEr is altijd één plek gereserveerd voor de kamereigenaar',
  'pro.join_rate_limited':
    'Te veel pogingen om deel te nemen\nProbeer het over {{count}} minuten opnieuw',
  'pro.join_rate_limited_later': 'Te veel pogingen om deel te nemen\nProbeer het straks opnieuw',
  'pro.active_tab_title': 'Er is nog een eerdere verbinding',
  'pro.active_tab_message':
    'Als je hier doorgaat, wordt de eerdere verbinding verbroken. Uploads en het delen van systeemaudio daar stoppen ook.',
  'pro.active_tab_replaced': 'Deze PRO-kamer is al geopend in een ander tabblad',
  'pro.use_this_tab': 'Hier doorgaan',
  'pro.upload.retry_unavailable':
    'De upload kan niet meer worden voltooid. Start een nieuwe upload.',
  'pro.upload.failed_retryable': 'De upload kon niet worden voltooid. Probeer het opnieuw.',
  'pro.upload.maintenance': 'De service is in onderhoud. Probeer het straks opnieuw.',
  'pro.upload.empty_file': 'Een leeg bestand kan niet worden geüpload.',
  'pro.upload.file_too_large': 'De limiet van 200 MB per bestand is overschreden.',
  'pro.upload.quota_exceeded':
    'Deze PRO-kamer heeft niet genoeg ruimte. Verwijder een paar tracks en probeer het opnieuw.',
  'pro.upload.playlist_full':
    'De afspeellijst is vol. Verwijder een paar tracks en probeer het opnieuw.',
  'pro.upload.room_capacity':
    'Deze PRO-kamer kan geen tracks meer bevatten. Verwijder een paar tracks en probeer het opnieuw.',
  'pro.upload.room_state_limit':
    'Deze PRO-kamer kan op dit moment geen wijzigingen meer verwerken. Probeer het straks opnieuw.',
  'pro.upload.pending_limit':
    'Deze PRO-kamer heeft te veel onvoltooide uploads. Probeer het straks opnieuw.',
  'pro.upload.playlist_switched':
    'Er werd een andere afspeellijst actief voordat de upload klaar was. Start een nieuwe upload.',
  'pro.upload.permission_required': 'Toestemming voor mediabeheer is vereist.',
  'pro.upload.confirming': 'Upload afronden {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Tracks uploaden {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Sommige tracks konden niet worden geüpload',
  'pro.upload.all_failed_title': 'Uploaden mislukt',
  'pro.upload.batch_failed_message':
    '{{failed}} van de {{total}} aangevraagde tracks konden niet worden geüpload.',
  'pro.upload.cancel_file': 'Upload van {{name}} annuleren',
  'pro.upload.confirming_file': 'Upload van {{name}} afronden',
  'pro.downloading': 'Bestand laden...',
  'pro.playlist_changing': 'Afspeellijst bijwerken...',
  'pro.quota_exceeded': 'Deze PRO-kamer heeft de opslaglimiet van 1 GB bereikt',
  'pro.file_too_large': 'Dit bestand overschrijdt de limiet van 200 MB per bestand',
  'pro.room_state_limit':
    'Deze PRO-kamer kan op dit moment geen wijzigingen meer verwerken\nProbeer het straks opnieuw',

  // HTML help blocks
  'help.install_app_html':
    'Vind je MUSIXQUARE handig? Je kunt het als app installeren.<ul class="help-list"><li><strong>iOS:</strong> Delen → Zet op beginscherm</li><li><strong>Android:</strong> Menu → App installeren</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Installatie-icoon in de adresbalk</li><li><strong>macOS (Safari):</strong> Delen → Voeg toe aan Dock</li></ul>',
  'help.local_recommended_html':
    'Audio delen is het stabielst op hetzelfde netwerk.<ul class="help-list"><li>Deelnemers op afstand kunnen dezelfde functies gebruiken, maar elk bestand mag maximaal 200 MB zijn en het delen van systeemaudio stopt automatisch na 2 uur.</li><li>Deelnemers op afstand maken verbinding via internet, waardoor het geluid te laat of helemaal niet kan aankomen, afhankelijk van het netwerk.</li><li>Een VPN of beperkt netwerk kan de verbinding instabiel maken.</li></ul>',
  'setup.how_to_connect_html':
    'Voer de <strong>6-cijferige code</strong> van de host in om verbinding te maken.<ul class="help-list"><li><strong>Host:</strong> “Kamer maken” → code bekijken</li><li><strong>Deelnemer:</strong> “Deelnemen aan een kamer” → code invoeren</li><li>Er kunnen maximaal <strong>100 apparaten, inclusief de host</strong>, verbinding maken.</li></ul>',
  'player.play_speakers_html':
    'Elke deelnemer kiest een <strong>rol</strong>.<ul class="help-list"><li><strong>Midden:</strong> linker- en rechtergeluid samen (standaard)</li><li><strong>Links:</strong> alleen het linkergeluid</li><li><strong>Rechts:</strong> alleen het rechtergeluid</li><li><strong>Bas:</strong> alleen de lage tonen</li></ul>Je kunt rollen altijd wijzigen in <strong>Opties</strong>.',
  'player.play_media_action_html':
    'De host of kamereigenaar en beheerders met het recht “Media beheren” kunnen media kiezen.<ul class="help-list"><li><strong>Lokaal bestand laden:</strong> kies muziekbestanden op je apparaat. Ze worden nauwkeurig gesynchroniseerd.</li><li><strong>YouTube:</strong> kies een video of afspeellijst. Links en rechts splitsen en audio-effecten zijn niet beschikbaar.</li><li><strong>Systeemaudio:</strong> alleen voor de host of kamereigenaar, op een computer met een Chromium-browser (Chrome, Edge enz.). Er kunnen maximaal 4 apparaten verbonden zijn, inclusief het apparaat dat deelt.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Code ingevoerd maar geen verbinding:</strong> controleer de code en probeer het zo opnieuw. Bedrijfs-, school- of VPN-netwerken kunnen de verbinding beperken.</li><li><strong>Instabiele verbinding:</strong> lokale deelnemers kunnen het best dicht bij de router blijven; deelnemers op afstand kunnen het best een stabiele internetverbinding gebruiken.</li><li><strong>Geen geluid:</strong> zet het volume van het apparaat en van de app hoger. Zet op een iPhone ook de stille modus uit.</li><li><strong>Apparaten lopen niet gelijk:</strong> druk op “Sync”. Loopt een apparaat nog achter of voor, pas dan de waarde aan in het venster dat opent.</li><li><strong>Andere problemen:</strong> controleer de netwerkstatus en start de app op alle apparaten opnieuw. Op de <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">statuspagina</a> zie je of de dienst werkt. Lees de <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> of neem contact op via het e-mailadres onderaan.</li></ul>',
  'setup.invite_share_desc_html':
    'Verbind meerdere apparaten draadloos<br>en bouw een groot audiosysteem.<br>Gebruik een 6-cijferige uitnodigingscode om verbinding te maken.',
  'setup.play_together_desc_html':
    'Wanneer de host media afspeelt,<br>spelen alle verbonden apparaten synchroon.<br>Druk op de synchronisatieknop om ze gelijk te laten lopen.',
  'setup.spatial_audio_desc_html':
    'Stel de rol van elk apparaat in.<br>Speel linker- en rechteraudio apart af<br>en voel diepe bas via de woofer.',
  'setup.advanced_audio_desc_html':
    'Neem de instellingen van de host over<br>met galm, EQ, virtuele effecten<br>en meer in het hele systeem.',
  'youtube.enter_link_desc_html':
    "Privévideo's en privéafspeellijsten kunnen niet worden afgespeeld.",

  // System audio sharing
  'system_audio.button': 'Systeemaudio',
  'system_audio.button_preparing': 'Delen wordt voorbereid...',
  'system_audio.host_tab_only_tip': 'Alleen vanuit het tabblad dat de kamer heeft geopend',
  'system_audio.sharing': 'Systeemaudio wordt gedeeld',
  'system_audio.receiving': 'Systeemaudio wordt ontvangen',
  'system_audio.owner_active': '{{name}} deelt systeemaudio',
  'system_audio.host_active': 'De host deelt systeemaudio',
  'system_audio.owner_preparing': '{{name}} bereidt het delen van systeemaudio voor',
  'system_audio.pro_preparing': 'Het delen van systeemaudio wordt voorbereid',
  'system_audio.pro_releasing': 'Je vorige deelsessie wordt nog beëindigd\nProbeer het zo opnieuw',
  'system_audio.pro_publish_failed': 'Het delen van systeemaudio kon niet worden gestart',
  'system_audio.connection_unstable':
    'De systeemaudioverbinding van {{name}} is instabiel\nWe proberen deze te herstellen',
  'system_audio.capture_denied': 'Het delen van systeemaudio is geannuleerd',
  'system_audio.no_audio_track':
    'Audio stond niet aan in het deelvenster\nZet het aan en probeer opnieuw',
  'system_audio.no_audio_window':
    'Er komt geen audio uit dat venster\nKies een browsertabblad of het hele scherm',
  'system_audio.stop': 'Delen stoppen',
  'system_audio.stop_compact': 'Stoppen',
  'system_audio.started':
    'Systeemaudio kan een kleine vertraging hebben\nZet het volume van deze computer zo laag mogelijk',
  'system_audio.stopped': 'Het delen van systeemaudio is gestopt\nDe afspeellijst wordt hervat',
  'system_audio.ended': 'Het delen van systeemaudio is gestopt',
  'system_audio.host_channel_locked': 'Rollen wijzigen kan niet tijdens het delen van systeemaudio',
  'system_audio.effects_guest_only':
    'Systeemaudio is actief\nAudio-effecten gelden alleen voor deelnemersapparaten',
  'system_audio.volume_guest_only':
    'Systeemaudio is actief\nHet volume van de app geldt alleen voor deelnemersapparaten',
  'system_audio.desktop_only':
    'Alleen beschikbaar op computers met een Chromium-browser (Chrome, Edge enz.)',
  'system_audio.desktop_only_tip': 'Alleen beschikbaar op computers met een Chromium-browser',
  'system_audio.receive_failed':
    'Systeemaudio kon niet worden ontvangen\nVraag de host om opnieuw te delen',
  'system_audio.listener_unreached':
    'Sommige apparaten ontvangen geen systeemaudio\nStop met delen en begin opnieuw',
  'system_audio.remote_receive_limit':
    'De ontvangst van systeemaudio is na 2 uur beëindigd\nNeem opnieuw deel aan de kamer om verder te luisteren',
  'system_audio.device_limit':
    'Systeemaudio ondersteunt maximaal {{count}} apparaten\nDit apparaat telt mee',
  'system_audio.device_limit_stopped':
    'Het delen van systeemaudio is gestopt\nEr zijn meer dan {{count}} apparaten verbonden',
  'system_audio.duration_limit_stopped':
    'Het delen van systeemaudio is na 2 uur\nautomatisch gestopt',
  'system_audio.duration_limit_soon':
    'Het delen van systeemaudio stopt over 5 minuten\nautomatisch',
  'system_audio.connection_lost_stopped':
    'De verbinding is verbroken, dus het delen van systeemaudio is gestopt\nBegin opnieuw met delen om door te gaan',
  'system_audio.owner_only_stopped':
    'Het delen van systeemaudio is gestopt\nAlleen de kamereigenaar kan dit delen',

  // Legal
  'legal.title': 'Service-informatie',
  'legal.content_html':
    '<strong>Privacybeleid</strong><br><span data-legal-standard-storage>Binnen hetzelfde netwerk gaat de inhoud van een kamer meestal direct tussen apparaten. De signaleringsserver verwerkt gegevens voor kamerbeheer, authenticatie en herverbinding slechts kort; bij deelnemers op afstand of in grote kamers gaan sommige gegevens via Cloudflare. Bestanden die op afstand worden gedeeld, staan maximaal 24 uur in privéopslag van Cloudflare; alleen kamerdeelnemers mogen ze tijdelijk downloaden. MUSIXQUARE raadpleegt, analyseert of bewaart gegevens alleen om de dienst te leveren, beheren en beveiligen.</span><span data-legal-pro-storage>PRO-kamers bewaren op Cloudflare de voor beheer nodige kamer-, leden-, afspeellijst-, afspeel- en uploadstatus. Originele afspeellijstbestanden staan in privéopslag van Cloudflare; alleen kamerdeelnemers kunnen ze via kort geldige URL’s downloaden. Ze worden verwijderd als een kamerbeheerder ze uit de afspeellijst haalt of de exploitant de kamergegevens wist. MUSIXQUARE raadpleegt, analyseert of bewaart gegevens alleen om de dienst te leveren, beheren en beveiligen.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Meer informatie</a><br><br><strong>Auteursrecht</strong><br>Inhoud die via MUSIXQUARE wordt gedeeld, blijft eigendom van de betreffende rechthebbenden. Systeemaudio delen en bestanden delen zijn bedoeld voor persoonlijk gebruik. Gebruikers zijn verantwoordelijk voor ongeautoriseerde verspreiding of openbare doorgifte van auteursrechtelijk beschermde inhoud. YouTube-delen gebruikt de officiële afspeelmethode; weergaven en rechtenafhandeling volgen het beleid van die dienst en de instellingen van rechthebbenden. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Meer informatie</a><br><br><strong>Disclaimer</strong><br>MUSIXQUARE wordt gratis aangeboden. Sommige functies zijn afhankelijk van externe diensten zoals YouTube of Cloudflare, dus tijdelijke beperkingen kunnen optreden als die diensten wijzigen of offline gaan. Realtime-audiosynchronisatie en de kwaliteit van delen op afstand kunnen sterk verschillen per netwerk, browserbeleid en apparaatprestaties. Zonder wifi kunnen kosten voor mobiele data gelden. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Meer informatie</a><br><br><strong>&copy; 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Over ons</a>&nbsp;&middot; <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Status</a>&nbsp;&middot; <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Geschiedenis</a>&nbsp;&middot; <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Design</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Vertalen</a>&nbsp;&middot; <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;&middot; <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default nl;

export const pluralMessages = {
  'playlist.selected_count': { one: '{{count}} geselecteerd' },
  'playlist.slot_tracks': { one: '{{count}} track' },
  'playlist.move_title': { one: '{{count}} track verplaatsen' },
  'connect.administrator_list': { one: '{{count}} beheerder' },
  'connect.device_list': { one: '{{count}} verbonden apparaat' },
  'demo.session_body_connected': {
    one: 'Er is nu {{count}} apparaat verbonden.\nStel voor dit apparaat een rol in.',
  },
  'chat.cmd_slowmode_on': { one: 'Langzame modus: {{sec}} seconde tussen berichten' },
  'chat.cmd_slowmode_wait': {
    one: 'Wacht {{sec}} seconde voordat je een bericht verstuurt',
  },
  'chat.tracks_added': { one: '{{name}} heeft {{count}} track toegevoegd' },
  'chat.tracks_added_named': {
    one: '{{name}} heeft {{count}} track toegevoegd, waaronder {{title}}',
  },
  'chat.peers_connected': { one: '{{count}} persoon neemt nu deel' },
  'chat.peers_disconnected': { one: '{{count}} persoon is vertrokken' },
  'toast.devices_disconnected': { one: 'Verbinding met {{count}} apparaat verbroken' },
  'toast.added_tracks': { one: '{{count}} track toegevoegd' },
  'toast.deleted_tracks': { one: '{{count}} track verwijderd' },
  'toast.copied_tracks': { one: '{{count}} track gekopieerd' },
  'toast.moved_tracks': { one: '{{count}} track verplaatst' },
  'toast.unsupported_files_excluded': {
    one: 'Niet-ondersteund bestand overgeslagen: {{count}}',
  },
  'dialog.file_drop.message': { one: '{{count}} bestand toevoegen?' },
  'dialog.file_drop.unsupported_notice': {
    one: '{{count}} niet-ondersteund bestand wordt niet toegevoegd.',
  },
  'dialog.return_home_uploads': { one: 'De upload van {{count}} track wordt geannuleerd.' },
  'pro.join_rate_limited': {
    one: 'Te veel pogingen om deel te nemen\nProbeer het over {{count}} minuut opnieuw',
  },
  'dialog.room_password_rate_limited': {
    one: 'Je hebt te vaak een verkeerd wachtwoord ingevoerd\nProbeer het over {{count}} minuut opnieuw',
  },
} satisfies LocalePluralMessages;
