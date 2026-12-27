/**
 * MUSIXQUARE — Swedish Translations
 *
 * Must cover every key defined in ko.ts.
 * TypeScript enforces completeness via Record<I18nKey, string>.
 */

import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const sv: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Förvandla telefoner, surfplattor och datorer till ett synkroniserat trådlöst ljudsystem. Spela upp musik, YouTube-innehåll och systemljud tillsammans direkt i webbläsaren – utan installation.',
  'app.start_failed': 'Det gick inte att starta appen',
  'app.start_failed_hint': 'Kontrollera internetanslutningen och försök igen.',
  'app.javascript_title': 'Aktivera JavaScript',
  'app.javascript_required':
    'MUSIXQUARE kräver JavaScript. Aktivera JavaScript i webbläsarens inställningar och försök igen.',

  // ─── Common ──────────────────────────────────────────────────────
  'common.ok': 'OK',
  'common.cancel': 'Avbryt',
  'common.delete': 'Ta bort',
  'common.close': 'Stäng',
  'common.skip_to_content': 'Hoppa till innehåll',
  'common.skip_to_chat': 'Hoppa till chatten',
  'common.skip_to_settings': 'Hoppa till ”Val”',
  'common.reset': 'Återställ',
  'common.clear_input': 'Rensa inmatning',
  'common.refresh': 'Uppdatera',
  'common.retry': 'Försök igen',
  'common.later': 'Senare',
  'common.next': 'Nästa',
  'common.start': 'Starta',
  'common.info': 'Info',
  'common.stay': 'Stanna kvar',
  'common.leave': 'Lämna',
  'common.stop': 'Stoppa',
  'common.pause': 'Pausa',
  'setup.carousel_pause': 'Pausa den automatiska bildväxlingen',
  'setup.carousel_dot_aria': 'Bild {{current}} av {{total}}',
  'common.message': 'Meddelande',
  'common.mix': 'Mix',
  'common.wait': 'Vänta…',
  'common.guest': 'Gäst',
  'common.help': 'Hjälp',
  'common.increase': 'Öka',
  'common.decrease': 'Minska',
  'common.done': 'Klart',
  'common.sync': 'Synka',
  'common.on': 'På',
  'common.off': 'Av',

  'screensaver.back': 'Tillbaka till MUSIXQUARE',
  'screensaver.turn_on': 'Slå på skärmsläckaren',
  'screensaver.name': 'Skärmsläckare',

  // ─── Account ─────────────────────────────────────────────────────
  'account.login_title': 'Logga in',
  'account.login_cancelled': 'Inloggningen avbröts',
  'account.login_failed': 'Det gick inte att logga in\nFörsök igen',
  'account.login_popup_blocked':
    'Webbläsaren blockerade inloggningsfönstret\nTillåt popup-fönster och försök igen',
  'account.session_ended': 'Din inloggning har gått ut\nLogga in igen',
  'account.welcome_back': 'Välkommen tillbaka\n{{name}}',
  'account.login_message':
    'Logga in med Google för att behålla ditt smeknamn mellan olika rum. Du kan fortsätta utan att logga in.',
  'account.login_message_nickname': 'Logga in med Google för att ändra ditt smeknamn.',
  'account.google_continue': 'Fortsätt med Google',
  'account.terms': 'Villkor',
  'account.privacy': 'Integritet',
  'account.unavailable':
    'Inloggning är tillfälligt otillgänglig. Du kan fortsätta utan att logga in.',
  'account.still_unavailable': 'Det går fortfarande inte att logga in\nFörsök igen senare',
  'account.account_title': 'Konto',
  'account.stats_sessions_label': 'Sessioner du har anslutit till',
  'account.stats_listening_label': 'Lyssningstid',
  'account.stats_tracks_label': 'Uppspelade medier',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} sek',
  'account.stats_minutes_value': '{{minutes}} min',
  'account.stats_hours_minutes_value': '{{hours}} tim {{minutes}} min',
  'account.change_nickname': 'Ändra smeknamn',
  'account.logout': 'Logga ut',
  'account.delete_account': 'Radera konto',
  'account.nickname_title': 'Ange smeknamn',
  'account.nickname_message': 'Välj det smeknamn du vill använda på MUSIXQUARE.',
  'account.nickname_placeholder': 'Smeknamn',
  'account.nickname_hint': 'Använd högst 12 tecken',
  'account.nickname_required': 'Ange ett smeknamn',
  'account.nickname_whitespace': 'Smeknamn får inte innehålla blanksteg eller osynliga tecken',
  'account.nickname_taken': 'Det smeknamnet används redan',
  'account.nickname_saved': 'Smeknamnet har ändrats till {{name}}',
  'account.action_failed': 'Det gick inte att uppdatera kontot\nFörsök igen',
  'account.logout_failed': 'Det gick inte att logga ut\nFörsök igen',
  'account.delete_confirm_title': 'Vill du radera ditt konto?',
  'account.delete_confirm_message':
    'Ditt smeknamn, dina inloggningssessioner, din lyssningsstatistik och rumsbehörigheter som är kopplade till kontot raderas. Om du äger ett PRO-rum stängs det direkt för alla och du kan inte öppna det igen själv. Innehåll som delas i ett rum följer rummets lagringspolicy.',
  'account.deleting': 'Ditt konto håller på att raderas',
  'account.delete_pending':
    'Ditt konto håller på att raderas\nPRO-behörigheter rensas på ett säkert sätt och raderingen slutförs automatiskt',
  'account.deleted': 'Ditt konto har raderats',
  'account.delete_failed':
    'Det gick inte att bekräfta om ditt konto raderades\nÖppna kontofönstret igen om en stund och kontrollera',
  'common.previous': 'Föregående bild',
  'common.next_desc': 'Nästa bild',
  'common.volume_percent': 'Volym: {{val}} %',
  'common.youtube_device_volume': 'Använd enhetens volymknappar för att justera volymen på YouTube',
  'common.muted': 'Ljud av',
  'common.original': 'Original',
  'common.left': 'Vänster',
  'common.right': 'Höger',
  'common.woofer': 'Woofer',
  'common.revoke': 'Återkalla',
  'common.system': 'System',
  'common.unknown': 'Okänd',
  'common.youtube_video': 'YouTube-video',
  'common.peer': 'Deltagare',

  // ─── Navigation ──────────────────────────────────────────────────
  'nav.home': 'Hem',
  'nav.home_new_chat': 'Hem, nya chattmeddelanden',
  'nav.playlist': 'Spellista',
  'nav.settings': 'Val',
  'nav.help': 'Hjälp',
  'nav.connect': 'Anslut',
  'nav.main_menu': 'Huvudmeny',
  'nav.playlist_compact': 'Spellista',
  'nav.connect_compact': 'Anslut',
  'nav.settings_compact': 'Val',
  'nav.go_home': 'Gå till startsidan',

  // ─── Player ──────────────────────────────────────────────────────
  'player.no_media': 'Inget spelas upp',
  'player.select_file_hint': 'Välj en fil eller kontrollera spellistan',
  'player.wait_for_media_hint': 'Media som startas spelas upp synkroniserat',
  'player.visualizer': 'Ljudvisualisering',
  'player.seek': 'Uppspelningsposition',
  'player.seek_unavailable_system_audio': 'Du kan inte spola medan systemljud delas',
  'player.live': 'Live',
  'player.go_live': 'Gå till livesändningen',
  'player.volume': 'Volym',
  'player.toggle_mute': 'Ljud av',
  'player.fullscreen': 'Helskärm',
  'player.prev_track': 'Föregående spår',
  'player.next_track': 'Nästa spår',
  'player.play_aria': 'Spela upp',
  'player.repeat_off_aria': 'Upprepning avstängd',
  'player.repeat_all_aria': 'Upprepning av alla spår',
  'player.repeat_one_aria': 'Upprepning av aktuellt spår',
  'player.syncing_aria': 'Synkar',
  'player.playback_control_required_tip': 'Behörighet att styra uppspelningen krävs',
  'player.media_management_required_tip': 'Behörighet att hantera media krävs',
  'player.not_ready_tip': 'Inte klart ännu',
  'player.track_unplayable_tip': 'Det här spåret kan inte spelas',
  'player.volume_locked_tip':
    'Stäng av synkronisering av inställningar för att bara ändra den här enheten',
  'player.playback_control_checking_tip': 'Kontrollerar behörighet att styra uppspelningen',
  'player.media_management_checking_tip': 'Kontrollerar behörighet att hantera media',
  'player.admin_permission_checking_tip': 'Kontrollerar administratörsbehörighet',
  'player.shuffle_mode': 'Slumpvis uppspelning',
  'player.sync_compact': 'Synka',
  'player.sync_aria': 'Synka',
  'player.syncing_compact': 'Synkar…',
  'player.play_media': 'Spela upp media',
  'player.play_media_compact': 'Media',
  'player.play_media_action': 'Spela upp media',
  'player.add_media': 'Lägg till media',
  'player.play_start': 'Lägg till i spellistan',
  'player.select_media': 'Välj media att spela upp',
  'player.play_together': 'Spela synkroniserat',
  'player.play_speakers': 'Använd som högtalare',
  'player.auto_sync_label': 'Automatisk (ms)',
  'player.manual_sync_label': 'Manuell synkning (ms)',
  'player.manual_sync_hint':
    'Tryck på + om den här enheten låter sent, eller på - om den låter tidigt',

  // ─── Playlist ────────────────────────────────────────────────────
  'playlist.jump_to_current': 'Gå till spåret som spelas',
  'playlist.item_tracks_aria': 'Spår i {{title}}',
  'playlist.reorder_handle': 'Flytta {{title}}, position {{position}}',
  'playlist.move_up': 'Flytta upp',
  'playlist.move_down': 'Flytta ner',
  'playlist.reorder_position': '{{title}}, position {{position}} av {{total}}',
  'playlist.reorder_lifted':
    'Lyft. {{title}}, position {{position}} av {{total}}. Flytta med piltangenterna eller knapparna Flytta upp och Flytta ner och tryck på handtaget igen för att släppa.',
  'playlist.reorder_dropped': 'Släppt. {{title}}, position {{position}} av {{total}}',
  'playlist.reorder_cancelled': 'Flytten avbröts. {{title}}, position {{position}} av {{total}}',
  'playlist.reorder_failed': 'Det gick inte att flytta spåret',
  'playlist.repeat_all': 'Upprepning av alla spår är aktiverad',
  'playlist.repeat_one': 'Upprepning av aktuellt spår är aktiverad',
  'playlist.repeat_off': 'Upprepning är avstängd',
  'playlist.shuffle_on': 'Slumpvis uppspelning är aktiverad',
  'playlist.shuffle_off': 'Slumpvis uppspelning är avstängd',
  'playlist.empty_hint': 'Inga medier ännu',
  'playlist.loading_info': 'Läser in spårinformation…',
  'playlist.sub_load_failed':
    'Det gick inte att läsa in videoinformation. Tryck för att försöka igen',
  'playlist.select_track': 'Markera {{title}}',
  'playlist.select_mode_hint': 'Markera det här spåret och gå till markeringsläge',
  'playlist.deselect_all': 'Avmarkera alla',
  'playlist.select_all': 'Markera alla',
  'playlist.selected_count': '{{count}} valda',
  'playlist.slots_title': 'Flera spellistor',
  'playlist.slots_subtitle':
    'Du kan använda flera spellistor för att snabbt växla mellan olika spårsamlingar.',
  'playlist.slot_tracks': '{{count}} spår',
  'playlist.move_title': 'Flytta {{count}} spår',
  'playlist.copy_action': 'Kopiera',
  'playlist.move_action': 'Flytta',
  'playlist.video_fallback': 'Läser in…',
  'playlist.track_fallback': 'Spår {{idx}}',
  'playlist.video_number': 'Video {{idx}}',
  'playlist.deferred_load_hint': 'Spela upp för att läsa in hela spårlistan',
  'playlist.host_answer_pending':
    'Väntar på svar från värdenheten\nDin begäran kan börja gälla senare',
  'playlist.queue_full': 'Spellistan är full',
  'playlist.mutation_retry': 'Spellistan har ändrats\nFörsök igen',
  'transfer.host_busy': 'Värden bearbetar en annan fil\nFörsök igen snart',

  // ─── Role ────────────────────────────────────────────────────────
  'role.center_placement': 'Placera enheten i mitten',
  'role.left_placement': 'Placera enheten till vänster',
  'role.right_placement': 'Placera enheten till höger',
  'role.subwoofer_placement': 'Placera enheten där basen hörs bra',

  // ─── Settings ────────────────────────────────────────────────────
  'settings.theme': 'Tema',
  'settings.ui_sounds': 'Gränssnittsljud',
  'settings.sync_settings': 'Synkronisera inställningar',
  'settings.sync_settings_desc':
    'Enheter med den här inställningen aktiverad synkroniserar volym och ljudeffekter.',
  'settings.audio_locked_desc':
    'Stäng av synkronisering av inställningar för att bara ändra den här enheten.',
  'settings.audio_lock_checking_desc': 'Kontrollerar administratörsbehörighet.',
  'settings.virtual_effects_title': 'Virtuella effekter',
  'settings.virtual_effects_desc':
    'Lägg syntetiserade effekter på ljudet. Det kan orsaka kraftig distorsion.',
  'settings.virtual_effect_bass': 'Bas',
  'settings.virtual_effect_treble': 'Diskant',
  'settings.virtual_effect_surround': 'Surround',
  'settings.language_desc': 'Välj ett språk eller följ systemets språk.',
  'settings.theme_desc': 'Välj ett ljust eller mörkt tema.',
  'player.visualizer_mode_hint': 'Välj hur ljudet ska visualiseras.',
  'player.visualizer_help':
    'Tryck på ljudvisualiseringen på startsidan för att växla mellan cirkel och spektrum.',
  'settings.ui_sounds_desc':
    'Slå på eller av ljud för aviseringar, anslutning, frånkoppling och tryck.',
  'settings.reverb_desc': 'Justera ljudets efterklang och resonans.',
  'settings.eq_desc': 'Justera ljudets klang. Använd tillsammans med volymkontrollen.',
  'settings.surround_desc': 'Öka separationen för ett mer omslutande ljud.',
  'settings.bass_desc': 'Syntetisera låga frekvenser för större kraft.',
  'settings.exciter_desc': 'Skapa ultrahöga frekvenser för större tydlighet.',
  'settings.role_center_desc':
    'Den här enheten används som centerhögtalare.\nPlacera den i mitten.',
  'settings.role_left_desc':
    'Den här enheten används som vänster högtalare.\nPlacera den till vänster.',
  'settings.role_right_desc':
    'Den här enheten används som höger högtalare.\nPlacera den till höger.',
  'settings.role_subwoofer_desc':
    'Den här enheten används som subwoofer.\nPlacera den där basen hörs bra.',
  'settings.dark': 'Mörkt',
  'settings.light': 'Ljust',
  'player.visualizer_circular': 'Cirkulär',
  'player.visualizer_spectrum': 'Spektrum',
  'settings.language': 'Språk · Language',
  'settings.language_select': 'Välj',
  'settings.language_system': 'System',
  'settings.language_dialog_title': 'Välj språk',
  'settings.help_translate': 'Hjälp till att översätta',
  'settings.language_select_aria': 'Öppna språklistan',
  'settings.language_manual_aria': 'Välj språk manuellt',
  'settings.language_system_aria': 'Använd systemets språk',
  'settings.advanced_audio': 'Avancerat ljud',
  'settings.spatial_audio': 'Rumsligt ljud',
  'settings.reverb_title': 'Efterklang',
  'settings.rvb_studio': 'Studio',
  'settings.rvb_arena': 'Arena',
  'settings.rvb_advanced': 'Avancerat',
  'settings.rvb_off': 'Av',
  'settings.reverb_mix': 'Efterklangsmix',
  'settings.reverb_decay': 'Efterklangstid',
  'settings.reverb_predelay': 'Förfördröjning för efterklang',
  'settings.reverb_lowcut': 'Högpass för efterklang',
  'settings.reverb_highcut': 'Lågpass för efterklang',
  'settings.decay_time': 'Avklingningstid',
  'settings.predelay': 'Förfördröjning',
  'settings.eq_title': 'Equalizer',
  'settings.eq_band_aria': 'Equalizer {{freq}}',
  'settings.eq_bright': 'Klart',
  'settings.eq_warm': 'Varmt',
  'settings.eq_advanced': 'Avancerat',
  'settings.eq_off': 'Av',
  'settings.lowpass': 'Lågpass',
  'settings.highpass': 'Högpass',
  'settings.surround_title': 'Virtuellt surroundljud',
  'settings.bass_title': 'Virtuell bas',
  'settings.exciter_title': 'Virtuell diskant',
  'settings.subwoofer_adjust': 'Subwooferns gränsfrekvens',
  'settings.subwoofer_cutoff': 'Subwooferns gränsfrekvens',
  'settings.default_0pct': 'Standard 0 %',
  'settings.default_01s': 'Standard 0,1 s',
  'settings.default_20khz': 'Standard 20,0 kHz',
  'settings.default_20hz': 'Standard 20 Hz',
  'settings.default_120hz': 'Standard 120 Hz',
  'settings.default_5s': 'Standard 5,0 s',
  'settings.invite_code': 'Inbjudningskod',
  'settings.leave_session': 'Lämna sessionen',
  'connect.rename_reserved': 'Det här smeknamnet är reserverat',
  'connect.rename_profanity': 'Smeknamnet innehåller olämpliga ord',
  'settings.invite_share': 'Bjud in och dela',
  'settings.subtab.general': 'Allmänt',
  'settings.subtab.audio': 'Ljud',
  'settings.subtab.connect': 'Anslut',
  'settings.subtab.help': 'Hjälp',

  // ─── Connect ───────────────────────────────────────────────────
  'connect.qr_title': 'Bjud in via QR-kod eller länk',
  'connect.invite_qr_aria': 'QR-kod för inbjudan',
  'connect.device_list': 'Anslutna enheter: {{count}}',
  'connect.administrator_list': 'Administratörer: {{count}}',
  'connect.room_owner_role': 'Rumsägare',
  'connect.administrator_role': 'Administratör',
  'connect.administrator_offline': 'Offline',
  'connect.administrator_settings_aria': 'Redigera administratörsbehörigheter för {{name}}',
  'connect.administrator_revoke_aria': 'Återkalla administratörsbehörigheter för {{name}}',
  'connect.administrator_grant_aria': 'Bevilja {{name}} administratörsbehörigheter',
  'connect.kick_member_aria': 'Ta bort {{name}}',
  'connect.kick_device_aria': 'Ta bort {{name}}',
  'connect.administrator_revoke_title':
    'Vill du återkalla administratörsbehörigheterna för {{name}}?',
  'connect.administrator_revoke_message': 'Personen tas inte bort från rummet.',
  'connect.permissions_title': 'Behörigheter för {{name}}',
  'connect.permission_media_add': 'Hantera media',
  'connect.permission_playback_control': 'Styra uppspelning',
  'connect.permission_members_kick': 'Ta bort medlemmar',
  'connect.permission_chat_notice': 'Publicera chattanslag',
  'connect.permission_inherited': 'Ingår',
  'connect.kick_member_message': 'Ta bort alla enheter som är anslutna som {{name}}?',
  'connect.device_toggle': 'Anslutna enheter för {{name}}',
  'connect.device_label': '{{platform}}-enhet ({{code}})',
  'connect.device_label_other': 'Annan enhet ({{code}})',
  'connect.current_device': 'Den här enheten',
  'connect.no_session': 'Starta en session först',
  'connect.generating_qr': 'Skapar QR-kod…',
  'connect.qr_load_failed': 'Det gick inte att läsa in QR-koden',
  'connect.kick_title': 'Ta bort enhet',
  'connect.kick_member_title': 'Ta bort deltagare',
  'connect.kick_message': 'Ta bort {{name}} från sessionen?',
  'connect.kick_yes': 'Ta bort',
  'connect.kick_no': 'Nej',
  'connect.kicked_title': 'Borttagen',
  'connect.kicked_message': 'Värden eller en administratör har tagit bort dig från rummet.',
  'connect.copy_invite_link': 'Kopiera inbjudan',
  'connect.link_copied': 'Inbjudningslänken har kopierats',
  'connect.code_copied': 'Inbjudningskoden har kopierats',
  'connect.room_password_title': 'Rumslösenord',
  'connect.room_password_on': 'Lösenordet har aktiverats',
  'connect.room_password_show': 'Visa lösenord',
  'connect.room_password_hide': 'Dölj lösenord',
  'connect.room_password_copied': 'Rumslösenordet har kopierats',
  'connect.room_password_invalid': 'Ange 8 siffror',
  'connect.room_password_disabled': 'Deltagare behöver inte längre rumslösenordet',
  'connect.room_password_apply_pending': 'Det nya lösenordet gäller när anslutningen är återställd',
  'connect.change_not_saved': 'Rummets inställningar ändrades, så inget sparades',
  'connect.pin_enabled_removed_message':
    'Värden har ställt in ett lösenord för rummet. Ange det för att gå med igen.',
  'connect.pin_changed_removed_message':
    'Värden har ändrat rumslösenordet. Ange det nya lösenordet för att gå med igen.',
  'connect.signaling_healthy': 'Rumsservern är online',
  'connect.signaling_expired': 'Rumsanslutningen avslutades',
  'connect.signaling_expired_detail':
    'Tiden för att återansluta till det här rummet har gått ut.\nUppspelningen fortsätter. Om du går med igen kopplas du från den aktuella sessionen och uppspelningen stoppas.',
  'connect.signaling_rejoin': 'Gå med igen',
  'connect.signaling_recovering': 'Ansluter igen…',
  'connect.signaling_failed': 'Serveranslutningen misslyckades',
  'connect.signaling_recover_action': 'Anslut igen',
  'connect.signaling_recovery_wait': 'Kontrollerar rumsservern igen.',
  'connect.signaling_reconnecting': 'Ansluter till rumsservern igen · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Anslutningen till rumsservern har återställts.',
  'connect.signaling_exhausted': 'Rumsservern svarar inte.\nNya deltagare kan inte ansluta.',
  'connect.signaling_exhausted_device':
    'Den här enheten kan inte nå rumsservern.\nKontrollera internetanslutningen.',
  'connect.signaling_retry': 'Försök igen',
  'connect.signaling_restart': 'Starta om sessionen',
  'connect.signaling_new_room': 'Starta ett nytt rum',

  // ─── Setup ───────────────────────────────────────────────────────
  'setup.host_button': 'Skapa ett rum',
  'setup.guest_button': 'Anslut till ett rum',
  'setup.demo_button': 'Ta en rundtur',
  'demo.prompt_title': 'Upptäck MUSIXQUARE',
  'demo.prompt_message': 'Välkommen! Vill du få en snabb rundtur bland funktionerna?',
  'demo.prompt_cta': 'Starta rundturen',
  'demo.prompt_later': 'Senare',
  'demo.try_later_toast': 'Du kan prova när som helst på fliken Hjälp',
  'demo.track_info': 'Spårinfo',
  'demo.exit': 'Avsluta rundturen',
  'demo.credit': 'Demospår',
  'demo.role_title': 'Ange enhetens roll',
  'demo.effects_title': 'Prova effekter',
  'demo.reverb': 'Efterklang',
  'demo.bass_boost': 'Mer bas',
  'demo.treble_boost': 'Mer diskant',
  'demo.surround': 'Surround',
  'demo.role_bass_short': 'Bas',
  'demo.role_center_short': 'Center',
  'demo.step_nav_label': 'Steg i rundturen',
  'demo.step_connect': '1. Anslut',
  'demo.step_role': '2. Ange roll',
  'demo.step_effects': '3. Effekter',
  'demo.step_finish': '4. Avsluta',
  'demo.session_title': 'Ditt rum: {{code}}',
  'demo.session_subtitle': 'Du kan bjuda in en annan enhet när som helst.',
  'demo.session_body_connected':
    '{{count}} enheter är anslutna just nu.\nAnge en roll för varje enhet.',
  'demo.session_body_alone': 'Just nu är bara den här enheten ansluten.\nBjud in en annan enhet.',
  'demo.effects_step_title': 'Forma ditt optimala ljud.',
  'demo.effects_step_subtitle':
    'Du kan finjustera de avancerade ljudinställningarna när som helst under ”Val”.',
  'demo.finish_step_title': 'Allt är klart!',
  'demo.finish_step_subtitle': 'Sätt igång och börja spela tillsammans.',
  'demo.track_list_label': 'Lista över demospår',
  'demo.host_only_exit': 'Bara värden kan trycka här',
  'demo.host_only_tip': 'Bara för värden',
  'demo.host_ended': 'Värden avslutade rundturen',
  'demo.external_playback_stopped':
    'Rundturen stoppade den pågående uppspelningen från YouTube eller systemljud',
  'setup.how_to_connect': 'Så ansluter du',
  'setup.set_role': 'Ange enhetens roll',
  'setup.what_sound': 'Vad ska den här enheten spela?',
  'setup.change_later': 'Du kan ändra detta när som helst under ”Val”.',
  'setup.welcome_title': 'Välkommen',
  'setup.join_session_subtitle': 'Du håller på att ansluta till rum {{code}}.',
  'setup.select_role': 'Välj en roll',
  'setup.select_role_alt': 'Välj en roll',
  'setup.greeting': 'Hej!',
  'setup.hello_select_role': 'Skapa ett rum eller anslut till ett.',
  'setup.enter_code': 'Ange den 6-siffriga inbjudningskoden',
  'setup.enter_host_code': 'Ange inbjudningskoden',
  'setup.enter_host_code_alt': 'Skanna QR-koden eller ange koden.',
  'setup.scan_qr': 'Skanna QR-kod',
  'setup.camera_permission_denied':
    'Kameraåtkomst har nekats\nTillåt den i webbläsarens inställningar eller ange koden',
  'setup.camera_not_found': 'Ingen användbar kamera hittades\nAnge koden',
  'setup.camera_unavailable': 'Det gick inte att starta kameran\nAnge koden',
  'setup.camera_stream_stalled':
    'Kameraförhandsvisningen startade inte\nÖppna i webbläsaren eller ange koden',
  'setup.connect_devices': 'Anslut dina andra enheter för att börja.',
  'setup.enter_code_connect': 'Inbjudningskod',
  'setup.last_step': 'Nu kör vi!',
  'setup.joining': 'Ansluter…',
  'setup.six_digit_enter': 'Ange det 6-siffriga numret',

  // ─── Help ────────────────────────────────────────────────────────
  'help.need_help': 'Behöver du hjälp?',
  'help.install_app': 'Installera webbappen',
  'help.local_recommended': 'Lokalt nätverk rekommenderas',
  'help.connect_all_wifi': 'Anslutningar inom samma nätverk är mest tillförlitliga',
  'help.local_file': 'Välj lokal fil',
  'help.load_local': 'Läs in lokal fil',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'I YouTube-läget är rollinställningar och ljudeffekter inte tillgängliga.',
  'help.media_synced_detail': 'Valda medier spelas samtidigt på alla anslutna enheter.',
  'help.wifi_hotspot': 'En hotspot kan också ansluta alla till samma nätverk',

  // ─── Chat ────────────────────────────────────────────────────────
  'chat.title': 'Chatt',
  'chat.open': 'Öppna chatten',
  'chat.open_unread': 'Öppna chatten, olästa meddelanden: {{count}}',
  'chat.placeholder': "Meddelande eller '/' för kommandon…",
  'chat.input_label': 'Chattmeddelande',
  'chat.send': 'Skicka meddelande',
  'chat.start': 'Skicka ett meddelande!',

  // ─── Chat Commands ──────────────────────────────────────────────
  'chat.muted_placeholder': 'Din chatt är begränsad',
  'chat.cmd_frozen': 'Chatten har frysts',
  'chat.cmd_unfrozen': 'Chatten är inte längre fryst',
  'chat.cmd_frozen_blocked': 'Chatten är fryst just nu',
  'chat.cmd_muted': '{{name}} kan inte längre skicka chattmeddelanden',
  'chat.cmd_unmuted': '{{name}} kan skicka chattmeddelanden igen',
  'chat.cmd_clear': 'Chatten har rensats',
  'chat.cmd_filter_on': 'Svordomsfiltret är aktiverat',
  'chat.cmd_filter_off': 'Svordomsfiltret är avstängt',
  'chat.cmd_slowmode_on': 'Långsamt läge: {{sec}} sekunder mellan meddelanden',
  'chat.cmd_slowmode_off': 'Långsamt läge är avstängt',
  'chat.cmd_slowmode_wait': 'Vänta {{sec}} sekunder innan du skickar',
  'chat.cmd_notice_prefix': 'Anslag',
  'chat.cmd_notice_off': 'Anslaget har tagits bort för alla',
  'chat.notice_close_title': 'Stäng anslaget',
  'chat.notice_close_message':
    'Om du tar bort anslaget för alla försvinner det även från de andras skärmar.',
  'chat.notice_close_here': 'Bara på min skärm',
  'chat.notice_close_everyone': 'Ta bort för alla',
  'chat.system_sender': 'SYSTEM',
  'chat.bot_unavailable': 'BOT är bara tillgänglig i PRO-rum',
  'chat.bot_processing': 'BOT arbetar med begäran…',
  'chat.bot_busy': 'Skicka den igen när den aktuella begäran är klar',
  'chat.bot_completed': 'BOT-begäran har slutförts',
  'chat.bot_failed': 'BOT kunde inte slutföra begäran',
  'chat.bot_no_results': 'Inget matchande spår hittades. Skriv både titel och artist',
  'chat.bot_not_run':
    'Jag utförde inte begäran. Prova till exempel "lägg till två jazzlåtar" eller "spela nästa låt"',
  'chat.bot_remove_by_number':
    'Om du bara vill radera vissa spår skriver du deras nummer, till exempel "remove track 3"',
  'chat.bot_clear_hint': 'Om du vill radera alla skriver du "clear the playlist"',
  'chat.bot_track_missing': 'Det finns inget spår med det numret i spellistan',
  'chat.bot_playlist_missing': 'Den spellistan är inte tillgänglig',
  'chat.bot_cleared': 'Spellistan har tömts. Raderade spår: {{count}}',
  'chat.bot_list_empty': 'Spellistan är redan tom',
  'chat.bot_playing': 'Startar uppspelningen',
  'chat.bot_playing_track': 'Spelar spår {{number}}',
  'chat.bot_paused': 'Uppspelningen är pausad',
  'chat.bot_next': 'Går till nästa spår',
  'chat.bot_added_tracks': 'Spår tillagda av BOT: {{count}}',
  'chat.bot_added_and_playing': 'Spår tillagda av BOT: {{count}}. Uppspelningen har startat',
  'chat.bot_rate_limited':
    'Gränsen för BOT-begäranden har nåtts. Vänta {{duration}} och försök igen',
  'chat.decode_skip_system_message': 'Det här spåret kan inte spelas, hoppar till nästa spår.',
  'chat.large_track_playback_system_message':
    'Det här spåret är mycket stort, så fördröjningar kan uppstå vid användning.',
  'chat.large_local_track_system_message':
    'Den här spårfilen är mycket stor och kanske inte kan spelas på vissa enheter.',
  'chat.device_track_unavailable_system_message':
    'Den här enheten kan inte spela det aktuella spåret.',
  'chat.system_audio_started_system_message':
    'Delning av systemljud har startat. Andra enheter spelar upp ljudet med en liten fördröjning. Sänk volymen på datorn som delar så mycket som möjligt för att undvika eko.',
  'chat.system_audio_stopped_system_message':
    'Delningen av systemljud har avslutats. Höj volymen igen på datorn som delade så att den kan användas som högtalare.',
  'chat.remote_upload_limited_system_message':
    'Gränsen för filuppladdningar har nåtts\nFjärrdeltagare kan lyssna när värden har väntat i högst en timme och försöker igen',
  'chat.remote_storage_quota_system_message':
    'Gränsen för fjärrdelning har nåtts.\nFjärrdeltagare kan lyssna när värden har väntat i högst en timme och försöker igen.',
  'chat.remote_upload_failed_system_message':
    'Uppladdningen av fjärrfilen misslyckades\nFjärrdeltagare kan lyssna när värden spelar upp den igen',
  'chat.remote_file_too_large_system_message': 'Filen är större än 200 MB och kan inte tas emot',
  'chat.host_background_system_message': 'Värden är i bakgrunden. Rummet kan vara instabilt',
  'chat.host_unresponsive_system_message': 'Värdenheten svarar inte. Rummet kan vara instabilt',
  'chat.host_back_system_message': 'Värden är tillbaka',
  'chat.network_lost_system_message':
    'Den här enheten är offline. Kontrollera internetanslutningen',
  'chat.network_back_system_message': 'Anslutningen till värden är återställd',
  'chat.missed_while_disconnected':
    'Meddelanden som skickades medan du var frånkopplad kan inte visas',
  'chat.pinned_close': 'Stäng anslaget',
  'chat.cmd_whisper_from': 'Viskning från {{name}}',
  'chat.cmd_whisper_to': 'Viskning till {{name}}',
  'chat.preview_whisper_from': 'Viskning · {{name}}',
  'chat.preview_whisper_to': 'Viskning till {{name}}',
  'chat.cmd_target_not_found': 'Deltagaren hittades inte: {{target}}',
  'chat.cmd_no_permission': 'Du saknar behörighet',
  'chat.not_applied': 'Det du nyss skickade nådde inte rummet\nFörsök igen om en stund',
  'chat.whisper_not_delivered':
    'Den andra deltagaren är frånkopplad, så viskningen levererades inte',
  'chat.cmd_self_refused': 'Du kan inte använda det här kommandot på dig själv',
  'chat.cmd_kick_protected': 'Värden och administratörer kan inte tas bort',
  'chat.cmd_kick_protected_pro': 'Rumsägaren och administratörer kan inte tas bort',
  'chat.cmd_nick_changed': 'Smeknamnet har ändrats till {{name}}',
  'chat.cmd_already_op': '{{name}} är redan administratör',
  'chat.cmd_not_op': '{{name}} är inte administratör',
  'chat.cmd_op_granted': '{{name}} är nu administratör',
  'chat.cmd_op_revoked': '{{name}} är inte längre administratör',
  'chat.cmd_op_pro': 'I PRO-rum väljer rumsägaren administratörer på fliken Anslut',
  'chat.cmd_help_title': 'Tillgängliga kommandon',
  'chat.cmd_help_target_hint':
    '* För [deltagare] anger du numret eller smeknamnet från /users (t.ex. #1)',
  'chat.cmd_unknown': 'Okänt kommando: /{{cmd}}',
  'chat.cmd_usage': 'Användning: {{usage}}',
  'chat.cmd_users_title': 'Anslutna deltagare',
  'chat.cmd_users_me': 'jag',

  // ─── Command usage & description (i18n) ────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [begäran]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 sekunder]',
  'chat.cmd_u_w': '/w [deltagare] [meddelande]',
  'chat.cmd_u_whisper': '/whisper [deltagare] [meddelande]',
  'chat.cmd_u_notice': '/notice [meddelande | off]',
  'chat.cmd_u_nick': '/nick [nytt namn]',
  'chat.cmd_u_kick': '/kick [deltagare]',
  'chat.cmd_u_op': '/op [deltagare]',
  'chat.cmd_u_deop': '/deop [deltagare]',
  'chat.cmd_u_mute': '/mute [deltagare]',
  'chat.cmd_u_unmute': '/unmute [deltagare]',
  'chat.cmd_d_help': 'Kommandolista',
  'chat.cmd_list_aria': 'Kommandolista',
  'chat.cmd_d_users': 'Visa anslutna deltagare',
  'chat.cmd_d_bot': 'Be AI att hantera spellistan',
  'chat.cmd_d_clear': 'Rensa chatthistoriken för alla',
  'chat.cmd_d_screensaver': 'Öppna skärmsläckaren',
  'chat.cmd_d_filter': 'Svordomsfilter',
  'chat.cmd_d_freeze': 'Frys chatten',
  'chat.cmd_d_slowmode': 'Långsamt läge (0\u00a0=\u00a0av)',
  'chat.cmd_d_w': 'Viska',
  'chat.cmd_d_notice': 'Anslag',
  'chat.cmd_d_nick': 'Ändra smeknamn (kräver inloggning)',
  'chat.cmd_d_kick': 'Ta bort deltagare',
  'chat.cmd_d_op': 'Bevilja administratörsbehörighet',
  'chat.cmd_d_deop': 'Återkalla administratörsbehörighet',
  'chat.cmd_d_mute': 'Begränsa deltagarens chatt',
  'chat.cmd_d_unmute': 'Häv deltagarens chattbegränsning',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Systemets felsökningsinformation',
  'chat.debug_copied':
    'Felsökningsinformationen har kopierats\nSkicka den till utvecklaren om du har hittat ett fel',
  'chat.seek_to': 'Spola till {{time}}',
  'chat.seek_past_end': 'Spåret är kortare än {{time}}',
  'chat.copied': 'Chattmeddelande kopierat',
  'chat.copy_hint': 'Tryck på Enter för att kopiera chattmeddelandet',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Ange YouTube-länk',
  'youtube.enter_source': 'YouTube-länk eller sökord',
  'youtube.enter_link_prompt': 'Ange en YouTube-länk eller ett sökord',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Titta på YouTube tillsammans',
  'youtube.ready': 'YouTube är klart!\nTryck på Spela upp',
  'youtube.thumbnail': 'Förhandsbild för YouTube',
  'youtube.load_fail': 'Det gick inte att läsa in YouTube\nKontrollera internetanslutningen',
  'youtube.video_unavailable': 'Videon är inte tillgänglig, hoppar till nästa spår',
  'youtube.device_unavailable': 'Den här enheten kan inte spela den här videon',
  'youtube.device_unavailable_next':
    'Den här enheten kan inte spela den här videon\nProva nästa spår',
  'youtube.video_unplayable': 'Den här videon kan inte spelas',
  'youtube.load_timeout': 'Det tog för lång tid att läsa in YouTube\nFörsök igen',
  'youtube.invalid_link': 'Ogiltig YouTube-länk',
  'youtube.effects_disabled': 'Titta på YouTube tillsammans\nAvancerade ljudeffekter är avstängda',
  'youtube.enter_link_placeholder': 'Ange en länk till en video eller spellista',
  'youtube.enter_source_toast': 'Ange en YouTube-länk eller ett sökord',
  'youtube.fetching_info': 'Läser in videoinformation…',
  'youtube.fetch_failed': 'Det gick inte att läsa in videoinformation',
  'youtube.link_refused':
    'Länken kan inte läggas till\nDen kan vara privat, borttagen eller inte tillåten utanför YouTube',
  'youtube.playlist_too_long': 'Spellistan är för lång\nHögst 5 000 videor kan läggas till',
  'youtube.playlist_name_unknown': 'Spellistans namn är okänt, men den kan läggas till',
  'youtube.playlist_refused_video_added':
    'Spellistan kunde inte läsas in, bara den här videon läggs till',
  'youtube.enter_link_toast': 'Ange en YouTube-länk',
  'youtube.tap_to_play': 'TRYCK FÖR ATT SPELA',
  'youtube.added_to_playlist': 'Tillagd i spellistan',
  'youtube.search_button': 'Sök',
  'youtube.search_prompt': 'Tryck på Enter eller Sök för att hitta videor',
  'youtube.search_prompt_long': 'Tryck på Enter eller Sök för att söka med de första 120 tecknen',
  'youtube.searching': 'Söker på YouTube…',
  'youtube.search_no_results': 'Inga videor hittades',
  'youtube.search_failed': 'Det gick inte att söka på YouTube\nFörsök igen om en stund',
  'youtube.search_limited':
    'Sökningen är inte tillgänglig just nu\nKlistra in en YouTube-länk för att lägga till den',
  'youtube.search_selected': 'Den valda videon kan nu läggas till',
  'youtube.search_results': 'Sökresultat från YouTube',
  'youtube.live_sync_warning': 'Liveströmmar är svåra att synkronisera exakt',

  // ─── Network ─────────────────────────────────────────────────────
  'network.disconnected': 'Frånkopplad',
  'network.cant_join': 'Det gick inte att hitta sessionen.\nKontrollera nätverket.',
  'network.session_full': 'Rummet är fullt',
  'network.session_full_detail':
    'Rummet har redan det högsta tillåtna antalet, 100 anslutna enheter inklusive värden.',
  'network.op_granted': 'Administratörsbehörighet har beviljats',
  'network.op_revoked': 'Administratörsbehörighet har återkallats',
  'network.op_ended_by_login': '{{name}} loggade in och har inte längre administratörsbehörighet',

  // ─── Toast (dynamic) ────────────────────────────────────────────
  'toast.screensaver_youtube': 'Skärmsläckaren är inte tillgänglig när YouTube spelas upp',
  'toast.device_disconnected': '{{name}} kopplades från',
  'toast.devices_disconnected': '{{count}} enheter kopplades från',
  'toast.device_conn_error': 'Anslutningsfel för {{name}}',
  'toast.device_kicked': '{{name}} har tagits bort',
  'toast.physical_device_kicked': '{{name}} har tagits bort',
  'toast.already_left_room': '{{name}} har redan lämnat rummet',
  'toast.administrator_already_revoked': 'Administratörsbehörighet har redan återkallats',
  'toast.remote_decode_device_wait':
    'En enhet kunde inte spela upp spåret\nUppspelningen fortsätter för alla andra',
  'toast.added_tracks': '{{count}} spår har lagts till',
  'toast.tracks_left_out_full': 'Lades inte till eftersom spellistan är full: {{count}}',
  'toast.deleted_tracks': '{{count}} spår har raderats',
  'toast.copied_tracks': '{{count}} spår har kopierats',
  'toast.moved_tracks': '{{count}} spår har flyttats',
  'toast.preparing': 'Förbereder: {{name}}',
  'toast.file_save_error': 'Det gick inte att spara filen: {{name}}',
  'toast.preparing_next': 'Förbereder nästa spår… ({{name}})',
  'toast.file_read_error': 'Det gick inte att läsa filen: {{name}}',
  'toast.host_ended_connection': 'Värden har avslutat anslutningen',
  'toast.host_background_blocked':
    'Värdenheten är i bakgrunden\nNär värden öppnar appen igen kan du styra uppspelningen',
  'toast.host_demo_blocked': 'Värden visar rundturen just nu\nFörsök igen när den är slut',
  'toast.host_unresponsive_chat': 'Det gick inte att skicka meddelandet\nVärdenheten svarar inte',
  'toast.host_unresponsive_blocked': 'Det gick inte att skicka begäran\nVärdenheten svarar inte',
  'toast.host_audio_stopped':
    'Ljudet har stoppats på värdenheten\nUppspelningen startar när värden återställer ljudet',
  'toast.offline_chat': 'Det gick inte att skicka meddelandet\nKontrollera internetanslutningen',
  'toast.offline_blocked': 'Det gick inte att skicka begäran\nKontrollera internetanslutningen',
  'toast.announcement_available': 'Nytt anslag\nKontrollera chattpanelen',

  // ─── Toast (static) ─────────────────────────────────────────────
  'toast.copy_failed': 'Det gick inte att kopiera',
  'toast.email_copied': 'E-postadressen har kopierats!',
  'toast.settings_sync_enabled': 'Synkronisering av inställningar är på',
  'toast.settings_sync_admin_required':
    'Synkronisering av inställningar är på\nBara på den här enheten: stäng av under ”Val”',
  'toast.language_load_failed':
    'Det gick inte att läsa in språket\nKontrollera internetanslutningen',
  'toast.virtual_bass_on': 'Virtuell bas är på',
  'toast.virtual_bass_off': 'Virtuell bas är av',
  'toast.virtual_treble_on': 'Virtuell diskant är på',
  'toast.virtual_treble_off': 'Virtuell diskant är av',
  'toast.virtual_surround_on': 'Virtuellt surroundljud är på',
  'toast.virtual_surround_off': 'Virtuellt surroundljud är av',
  'toast.virtual_effects_off': 'Alla virtuella effekter är av',
  'toast.media_management_required': 'Behörighet att hantera media krävs',
  'toast.playback_control_required': 'Behörighet att styra uppspelningen krävs',
  'toast.member_management_required': 'Behörighet att ta bort medlemmar krävs',
  'toast.chat_notice_required': 'Behörighet att publicera chattanslag krävs',
  'toast.room_owner_required': 'Bara rumsägaren kan ändra detta',
  'toast.media_management_checking':
    'Kontrollerar behörighet att hantera media\nFörsök igen om en stund',
  'toast.playback_control_checking':
    'Kontrollerar behörighet att styra uppspelningen\nFörsök igen om en stund',
  'toast.member_management_checking':
    'Kontrollerar behörighet att ta bort medlemmar\nFörsök igen om en stund',
  'toast.chat_notice_checking':
    'Kontrollerar behörighet att publicera chattanslag\nFörsök igen om en stund',
  'toast.admin_permission_checking':
    'Kontrollerar administratörsbehörighet\nFörsök igen om en stund',
  'toast.room_owner_checking': 'Kontrollerar rumsägarens behörighet\nFörsök igen om en stund',
  'toast.host_checking': 'Kontrollerar värdens behörighet\nFörsök igen om en stund',
  'toast.system_audio_owner_required':
    'Bara värden kan dela systemljud\nAnvänd fliken som öppnade rummet',
  'toast.host_setting_required': 'Bara värden kan ändra den här inställningen',
  'toast.no_tracks': 'Det finns inga spår att spela',
  'toast.add_media_to_play': 'Lägg till media',
  'toast.no_invite_code': 'Det finns ingen inbjudningskod ännu',
  'toast.cant_select_file': 'Det går inte att välja en fil',
  'toast.unsupported_files_excluded': 'Filer som inte stöds hoppades över: {{count}}',
  'toast.oversized_files_excluded': 'Filer över 200 MB hoppades över: {{count}}',
  'toast.no_supported_audio_files':
    'Det finns inga ljudfiler som stöds att lägga till\nVälj en fil som mp3, m4a eller wav',
  'toast.folders_not_added': 'Mappar kan inte läggas till\nVälj filerna i mappen',
  'dialog.large_room_file.title': 'Fildelning i ett stort rum',
  'dialog.large_room_file.message':
    'Det finns fler än 8 deltagarenheter i samma nätverk, så filer skickas via en internetserver. Det kan ta längre tid.\n\nVill du fortsätta?',
  'dialog.continue': 'Fortsätt',
  'toast.sync_reset': 'Den manuella synkningen har återställts till 0',
  'toast.stop_sent': 'Begäran om att stoppa har skickats',
  'toast.hprecision_sync': 'Förbereder ljud…',
  'toast.file_ready': 'Filen är klar!\nTryck på Spela upp',
  'toast.file_ready_too_large_for_some':
    'Filen är klar!\nVissa deltagare kan inte ta emot den eftersom den är större än 200 MB',
  'toast.many_local_participants':
    'Det finns fler än 8 deltagarenheter i samma nätverk\nFrån och med nästa fil kan det ta längre tid innan filerna når dem',
  'toast.sync_not_in_system_audio': 'Synkronisering är inte tillgänglig när systemljud delas',
  'toast.sync_not_ready': 'Inte klart ännu\nFörsök igen om en stund',
  'toast.sync_no_media': 'Det finns inga medier att synkronisera\nVälj först något att spela upp',
  'toast.track_unplayable_here':
    'Den här enheten kan inte spela det aktuella spåret\nAnslut till rummet igen för att försöka på nytt',
  'toast.host_ad': 'Värden verkar titta på en annons',
  'toast.yt_sync_start': 'Synkar…',
  'toast.yt_rendezvous_start': 'Synkar med värden…',
  'toast.yt_rendezvous_done': 'Synkroniseringen är klar',
  'toast.yt_rendezvous_host_paused': 'Värden har pausat, bara positionen anpassades',
  'toast.yt_rendezvous_no_data':
    'Det finns ännu inga uppspelningsdata från värden\nFörsök igen om en stund',
  'toast.yt_rendezvous_timeout': 'Synkroniseringen misslyckades\nFörsök igen om en stund',
  'toast.yt_manual_sync_prompt':
    'Ett försök till automatisk synkronisering har precis gjorts\nOm det fortfarande känns fördröjt kan du justera värdet nu',
  'toast.playlist_ended': 'Det sista medieobjektet har spelats klart',
  'toast.connection_closing': 'Anslutningen bröts, inställningen synkroniserades inte',
  'toast.host_changed_setting': 'Rummets volym eller ljudeffekter har ändrats',
  'toast.session_mismatch': 'Filöverföringen försöker igen',

  // ─── Transfer ────────────────────────────────────────────────────
  'transfer.demo_loading': 'Läser in demospåret från servern…',
  'transfer.demo_loaded': 'Demospåret är klart',
  'transfer.demo_load_fail': 'Det gick inte att läsa in rundturen\nFörsök igen om en stund',
  'transfer.demo_loading_short': 'Läser in demospår…',
  'transfer.file_requesting': 'Begär filen…',
  'transfer.file_sending': 'Skickar filen…',
  'transfer.file_wait': 'Väntar på filen…\nEtt ögonblick',
  // Remote file sharing (R2-backed transfer)
  'share.remote.uploading': 'Laddar upp filen…',
  'share.remote.upload_ready': 'Fjärrdelningen är klar',
  'share.remote.waiting': 'Väntar på fjärrfilen…',
  'share.remote.downloading': 'Laddar ner fjärrfilen…',
  'share.remote.upload_failed': 'Fjärrdelningen av filen misslyckades: {{msg}}',
  'share.remote.retry_message':
    'Fjärrdeltagare kan inte höra det här spåret. Vill du försöka igen?',
  'share.remote.timeout': 'Tidsgränsen för fjärrdelning löpte ut',
  'share.remote.too_large': 'Filen är för stor (högst 200 MB)',
  'share.remote.network_error': 'Nätverksfel under fjärrdelningen',
  'share.remote.download_network_error':
    'Nätverksfel under nedladdningen av filen\nAnslut till rummet igen för att försöka på nytt',
  'share.remote.rate_limited': 'För många uppladdningar för fjärrdelning\nFörsök igen om en stund',
  'share.remote.upload_limited':
    'Gränsen för filuppladdningar har nåtts\nVänta i högst en timme och försök sedan igen',
  'share.remote.quota_reached':
    'Lagringsgränsen för fjärrdelning har nåtts\nVänta i högst en timme och försök sedan igen',
  'share.remote.expired':
    'Länken till fjärrfilen har gått ut\nAnslut till rummet igen för att försöka på nytt',
  'share.remote.unavailable': 'Fjärrdelningen misslyckades\nFörsök igen om en stund',
  'transfer.preload_fail': 'Det gick inte att läsa in spåret\nFilöverföringen försöker igen',
  'transfer.download_finishing': 'Slutför nedladdningen…',
  'transfer.preparing_next': 'Förbereder nästa spår…',
  'transfer.preparation_delayed': 'Förberedelsen är fördröjd…\nBer värden om filen igen',
  'transfer.receiving': 'Tar emot…',
  'transfer.check_conn_type': 'Kontrollerar anslutningen…',
  'transfer.preload_pending': 'Väntar på förinläsning: {{name}}',
  'transfer.preparing_name': 'Förbereder: {{name}}',
  'transfer.recovery_failed':
    'Nedladdningen av filen misslyckades\nAnslut till rummet igen för att försöka på nytt',
  'transfer.source_unreadable': 'Filen till deltagarna kan inte läsas\nLägg till spåret igen',

  // ─── Error ───────────────────────────────────────────────────────
  'error.https_required': 'HTTPS krävs: fungerar bara via en säker anslutning',
  'error.browser_update': 'Uppdatera webbläsaren till en ny version.',
  'error.load_failed': 'Inläsningen misslyckades: {{msg}}',
  'error.track_unplayable': 'Det här spåret kan inte spelas',
  'error.long_file_format':
    'Den här enheten kan inte spela långa filer i det här formatet\nMP3-, FLAC-, WAV- och AAC-filer går att spela',
  'error.audio_decode_fail': 'Det gick inte att spela upp spåret',
  'error.all_tracks_failed': 'Det finns inga spelbara spår i spellistan',
  'error.audio_engine_prepare': 'Det gick inte att förbereda ljudmotorn',
  'error.session_create_fail': 'Det gick inte att skapa sessionen',
  'error.network_generic': 'Ett nätverksfel inträffade',
  'error.session_handshake_failed':
    'Det gick inte att slutföra sessionsanslutningen. Uppdatera appen på båda enheterna och försök igen.',
  'error.host_unreachable':
    'Det gick inte att ansluta till värdenheten\nProva ett annat nätverk eller be värden öppna appen',
  'error.host_disconnected': 'Anslutningen till värden bröts',
  'error.host_conn_error': 'Ett fel uppstod när anslutningen till värden upprättades',
  'error.connect_failed': 'Anslutningen misslyckades',
  'error.peer_not_ready': 'Enhetsanslutningen är inte klar ännu',
  'error.network_init_failed': 'Det gick inte att initiera nätverket',
  'error.no_host_id': 'Inget värd-ID hittades',
  'error.peer_unavailable': 'Det gick inte att hitta sessionen\nKontrollera koden igen',
  'error.host_left':
    'Värden verkar ha lämnat sessionen\nOm värden öppnar ett nytt rum ansluter du med den nya koden',
  'error.host_away': 'Värden är inte ansluten just nu\nFörsök igen om en liten stund',
  'error.network_issue': 'Ett nätverksproblem har uppstått\nKontrollera internetanslutningen',
  'error.signal_server_fail': 'Det går inte att nå rumsservern\nFörsök igen om en liten stund',
  'error.service_maintenance': 'Tjänsten genomgår underhåll just nu\nFörsök igen om en liten stund',
  'error.server_disconnected': 'Anslutningen till servern bröts',
  'error.session_id_unavailable': 'Sessions-ID:t är inte tillgängligt\nFörsök igen',
  'error.webrtc_failed':
    'Det gick inte att ansluta enheterna till varandra\nProva ett annat nätverk eller en annan webbläsare',
  'error.browser_unsupported':
    'Den här webbläsaren kan inte upprätta realtidsanslutningar\nProva den senaste versionen av Chrome eller Safari',
  'error.ssl_required': 'En säker anslutning (HTTPS) krävs',
  'error.room_password_required': 'Det här rummet kräver ett lösenord.',
  'error.room_password_invalid': 'Rumslösenordet stämmer inte.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Lägg till lokala filer',
  'dialog.file_drop.message': 'Lägg till {{count}} filer?',
  'dialog.file_drop.unsupported_notice':
    '{{count}} filer som inte stöds kommer inte att läggas till.',
  'dialog.file_drop.folder_notice': 'Mappar läggs inte till.',
  'dialog.return_home_title': 'Lämna sessionen',
  'dialog.return_home_msg': 'Vill du återgå till startskärmen?',
  'dialog.return_home_detail': 'Du kopplas från den aktuella sessionen.',
  'dialog.return_home_host_detail': 'Om du lämnar stängs rummet och alla kopplas från.',
  'dialog.return_home_uploads': 'Uppladdningen av {{count}} spår avbryts.',
  'dialog.leaving_session': 'Lämnar sessionen…',
  'dialog.refreshing_session': 'Uppdaterar sessionen…',
  'dialog.background_resume_title': 'Appen låg en kort stund i bakgrunden',
  'dialog.audio_recovery_title': 'Ljudet pausades oväntat',
  'dialog.audio_recovery_message':
    'Det kommer inget ljud från den här enheten. Tryck på knappen nedan för att återställa ljudet. Rummet förblir anslutet.',
  'dialog.audio_recovery_action': 'Återställ ljud',
  'dialog.background_resume_message':
    'Stäng appen helt och öppna den igen om synkroniseringen inte fungerar eller ljudet inte spelas.',
  'dialog.background_resume_host_message':
    'Pausa och spela upp igen om synkroniseringen inte fungerar eller ljudet inte spelas.\nOm du stänger appen stängs rummet och alla kopplas från.',
  'dialog.background_resume_sync_fallback_message':
    'Stäng appen helt och öppna den igen om synkroniseringen inte fungerar eller ljudet inte spelas.',
  'dialog.got_it': 'Jag förstår',
  'dialog.continue_using': 'Fortsätt',
  'dialog.leave_session': 'Lämna',
  'dialog.host_unresponsive_title': 'Inget svar från värdenheten',
  'dialog.host_unresponsive_message':
    'Kontrollera att MUSIXQUARE är öppet på värdenheten.\nDu kan fortsätta vänta eller lämna sessionen.',
  'dialog.offline_message':
    'Kontrollera internetanslutningen.\nDu kan fortsätta vänta eller lämna sessionen.',
  'dialog.keep_waiting': 'Fortsätt vänta',
  'dialog.keep_open_title': 'Håll appen öppen',
  'dialog.keep_open_message':
    'YouTube-spår kan stanna eller tappa synkroniseringen om du byter app eller skärmen släcks.\nOm värdenheten hamnar i bakgrunden kan hela rummet stanna.',
  'dialog.keep_open_message_pro':
    'YouTube-spår kan stanna eller tappa synkroniseringen om du byter app eller skärmen släcks.',
  'dialog.sw_update_title': 'Uppdatering',
  'dialog.sw_update_msg': 'En ny version är klar\nUppdatera sidan för att installera den',
  'dialog.sw_update_apply': 'Tillämpa',
  'dialog.sw_update_apply_msg': 'En ny version är klar.\nNär du tillämpar den laddas sidan om.',
  'dialog.sw_update_room_host_msg':
    'En ny version är klar.\nFör att tillämpa den måste du öppna rummet igen.',
  'dialog.sw_update_room_guest_msg':
    'En ny version är klar.\nFör att tillämpa den måste du ansluta till rummet igen.',
  'dialog.feature_refresh_title': 'Sidan behöver uppdateras',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE har uppdaterats.\nUppdatera sidan för att fortsätta använda det som vanligt.',
  'dialog.feature_refresh_offline_msg':
    'Ett nätverksproblem har uppstått.\nKontrollera internetanslutningen.',
  'dialog.feature_refresh_room_host_note': 'Om du uppdaterar sidan måste du öppna rummet igen.',
  'dialog.feature_refresh_room_guest_note':
    'Om du uppdaterar sidan måste du ansluta till rummet igen.',
  'dialog.reconnect_ask': 'Vill du ansluta igen?',
  'dialog.host_lost_msg': 'Värden har lämnat rummet eller så bröts internetanslutningen.',
  'dialog.last_message_unconfirmed': 'Ditt senaste meddelande kanske inte har levererats',
  'dialog.reconnect': 'Anslut igen',
  'dialog.go_back': 'Gå tillbaka',
  'dialog.step_next': 'Nästa',
  'dialog.step_back': 'Tillbaka',
  'dialog.room_password_title': 'Ange rumslösenord',
  'dialog.room_password_msg': 'Ett lösenord krävs för att ansluta till rummet.',
  'dialog.room_password_retry_msg': 'Lösenordet stämde inte',
  'dialog.room_password_timeout_msg':
    'Anslutningens tidsgräns löpte ut. Ange lösenordet igen för att försöka på nytt.',
  'dialog.room_password_placeholder': '8-siffrigt lösenord',
  'dialog.room_password_rate_limited':
    'Du har angett fel lösenord för många gånger\nFörsök igen om {{count}} minuter',
  'dialog.room_password_rate_limited_later':
    'Du har angett fel lösenord för många gånger\nFörsök igen om en liten stund',
  'dialog.session_lost_msg':
    'Appen försattes i viloläge eller tappade anslutningen, så den här enheten kopplades bort från de andra. Starta om för att påbörja en ny session.',
  'dialog.session_lost_guest_msg':
    'Appen försattes i viloläge eller tappade anslutningen, så den här enheten kopplades bort från de andra. Starta om för att ansluta till det här rummet igen.',
  'dialog.session_lost_btn': 'Starta om',

  // ─── PRO Rooms ──────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Välj ett konto för PRO-rummet',
  'pro.activation_account_message': 'Vill du registrera rummet på kontot ”{{name}}”?',
  'pro.activation_account_login_message':
    'Logga in med det konto som du vill registrera rummet på.',
  'pro.activation_account_continue': 'Registrera',
  'pro.activation_account_switch': 'Annat konto',
  'pro.activation_account_unavailable':
    'Det gick inte att verifiera ditt konto. Försök igen om en liten stund.',
  'pro.claim_retry_title': 'Försöka med PRO-länken igen?',
  'pro.claim_retry_message':
    'Anslutningen avbröts. Länken finns säkert kvar på den här skärmen, så du kan försöka igen.',
  'pro.claim_unavailable_title': 'Länken kan inte längre användas',
  'pro.claim_login_title': 'Logga in först',
  'pro.claim_login_button': 'Logga in',
  'pro.claim_login_message':
    'Logga in med kontot som ska äga PRO-rummet och slutför inställningen av smeknamnet. Medan du fortsätter sparas länken bara i minnet för den här fliken.',
  'pro.claim_popup_blocked_message':
    'Webbläsaren blockerade inloggningsfönstret. Tillåt popup-fönster för MUSIXQUARE och försök igen.',
  'pro.claim_existing_account_title': 'Logga in med det länkade kontot',
  'pro.claim_existing_account_message':
    'Länken är knuten till ett MUSIXQUARE-konto som redan har ett smeknamn. Välj det Google-konto som anges för länken.',
  'pro.claim_choose_account_button': 'Annat konto',
  'pro.claim_account_capacity_title': 'Kontot kan inte länka fler rum',
  'pro.claim_account_capacity_message':
    'Varje konto kan bara ha ett länkat PRO-rum. Öppna länken igen med ett annat konto som inte har något PRO-rum.',
  'pro.claim_account_capacity_contact_message':
    'Varje konto kan bara ha ett länkat PRO-rum. Skriv till contact@musixquare.com om du behöver hjälp.',
  'pro.claim_failed_title': 'Det gick inte att slutföra begäran',
  'pro.claim_failed_message':
    'Av säkerhetsskäl gjordes inget nytt försök med länken. Skriv till contact@musixquare.com om du behöver en ny länk.',
  'pro.new_link_message':
    'Länken har gått ut eller har redan använts. Skriv till contact@musixquare.com om du behöver en ny länk.',
  'pro.not_ready_title': 'PRO-rummet är inte klart ännu',
  'pro.not_ready_message': 'Rumsägaren måste aktivera det först.',
  'pro.suspended_title': 'PRO-rummet är inte tillgängligt',
  'pro.suspended_message':
    'Be rumsägaren om hjälp. Skriv till contact@musixquare.com om du själv äger rummet.',
  'pro.suspended_link_message':
    'Länken kan inte längre användas. Skriv till contact@musixquare.com om du behöver en ny länk.',
  'pro.loading': 'Läser in PRO-rummet…',
  'pro.reconnecting': 'Ansluter igen…',
  'pro.connecting_server': 'Ansluter till servern…',
  'pro.pin_title': 'Ange rumslösenord',
  'pro.pin_message': 'Ange det 8-siffriga lösenordet för PRO-rummet.',
  'pro.pin_retry_message': 'Lösenordet är inte korrekt',
  'pro.pin_owner_login': 'Logga in som rumsägare',
  'pro.pin_owner_login_other_account': 'Det här kontot kan inte gå med utan lösenordet',
  'pro.pin_change_title': 'Ändra rumslösenord',
  'pro.pin_change_message': 'Ange ett nytt 8-siffrigt lösenord.',
  'pro.pin_changed': 'Rumslösenordet har ändrats',
  'pro.pin_enable_title': 'Ställ in rumslösenord',
  'pro.pin_enabled': 'Rumslösenordet har ställts in',
  'pro.pin_members_title': 'Vad ska hända med de nuvarande deltagarna?',
  'pro.pin_members_keep': 'Behåll alla',
  'pro.pin_members_keep_detail':
    'Bara enheter som går med igen eller för första gången behöver ange lösenordet.',
  'pro.pin_members_reenter': 'Alla går med igen',
  'pro.pin_members_reenter_detail':
    'Alla måste gå med igen, även dina andra enheter. Rekommenderas om du vill ta bort alla okända personer på en gång.',
  'pro.pin_enabled_removed_title': 'Rummet har fått ett lösenord',
  'pro.pin_enabled_removed_message':
    'Rumsägaren har ställt in ett lösenord för rummet. Ange det för att gå med igen.',
  'pro.pin_changed_removed_title': 'Rumslösenordet ändrades',
  'pro.pin_changed_removed_message':
    'Rumsägaren har ändrat rumslösenordet. Ange det nya lösenordet för att gå med igen.',
  'pro.pin_owner_removed_message':
    'Ett nytt rumslösenord ställdes in på en annan av dina enheter, så den här enheten har också lämnat rummet. Som rumsägare kan du gå med igen utan lösenord.',
  'pro.removed_title': 'Borttagen från rummet',
  'pro.removed_message': 'Rumsägaren eller en administratör har tagit bort dig från rummet.',
  'pro.device_removed_message':
    'En annan enhet som är inloggad på ditt konto har kopplat bort den här enheten från rummet.',
  'pro.owner_only': 'Bara rumsägaren kan göra detta',
  'pro.transfer_done_title': 'Du är nu ägare till det här rummet',
  'pro.transfer_done_message':
    'Rumslösenordet är avstängt, så alla som har inbjudningskoden kan gå med. Ange ett rumslösenord på fliken Anslut om du behöver det.',
  'pro.connect_failed': 'Det gick inte att ansluta till PRO-rummet',
  'pro.maintenance_notice': 'Tjänsten genomgår underhåll just nu',
  'pro.track_load_failed': 'Det gick inte att läsa in spåret',
  'pro.room_full': 'PRO-rummet är fullt',
  'pro.room_full_detail':
    'Det rymmer upp till 100 enheter, inklusive ägarens\nEn plats är alltid reserverad för rumsägaren',
  'pro.join_rate_limited': 'För många försök att ansluta\nFörsök igen om {{count}} minuter',
  'pro.join_rate_limited_later': 'För många försök att ansluta\nFörsök igen om en liten stund',
  'pro.active_tab_title': 'En tidigare anslutning finns kvar',
  'pro.active_tab_message':
    'Om du fortsätter här avslutas den tidigare anslutningen. Uppladdningar och delning av systemljud där avslutas också.',
  'pro.active_tab_replaced': 'PRO-rummet är redan öppet i en annan flik',
  'pro.use_this_tab': 'Fortsätt här',
  'pro.upload.retry_unavailable':
    'Uppladdningen kan inte längre slutföras. Starta en ny uppladdning.',
  'pro.upload.failed_retryable': 'Uppladdningen kunde inte slutföras. Försök igen.',
  'pro.upload.maintenance': 'Tjänsten genomgår underhåll just nu. Försök igen om en liten stund.',
  'pro.upload.empty_file': 'En tom fil kan inte laddas upp.',
  'pro.upload.file_too_large': 'Gränsen på 200 MB per fil har överskridits.',
  'pro.upload.quota_exceeded':
    'PRO-rummet har inte tillräckligt med plats. Ta bort några spår och försök sedan igen.',
  'pro.upload.playlist_full': 'Spellistan är full. Ta bort några spår och försök sedan igen.',
  'pro.upload.room_capacity':
    'PRO-rummet har inte plats för fler spår. Ta bort några spår och försök sedan igen.',
  'pro.upload.room_state_limit':
    'PRO-rummet kan inte ta emot fler ändringar just nu. Försök igen om en liten stund.',
  'pro.upload.pending_limit':
    'PRO-rummet har för många ofärdiga uppladdningar. Försök igen om en liten stund.',
  'pro.upload.playlist_switched':
    'En annan spellista blev aktiv innan uppladdningen var klar. Starta en ny uppladdning.',
  'pro.upload.permission_required': 'Behörighet att hantera media krävs.',
  'pro.upload.confirming': 'Slutför uppladdning {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Laddar upp spår {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Vissa spår kunde inte laddas upp',
  'pro.upload.all_failed_title': 'Uppladdningen misslyckades',
  'pro.upload.batch_failed_message':
    '{{failed}} av de {{total}} begärda spåren kunde inte laddas upp.',
  'pro.upload.cancel_file': 'Avbryt uppladdningen av {{name}}',
  'pro.upload.confirming_file': 'Slutför uppladdningen av {{name}}',
  'pro.downloading': 'Läser in filen…',
  'pro.playlist_changing': 'Uppdaterar spellistan…',
  'pro.quota_exceeded': 'PRO-rummet har nått lagringsgränsen på 1 GB',
  'pro.file_too_large': 'Filen är större än gränsen på 200 MB per fil',
  'pro.room_state_limit':
    'PRO-rummet kan inte ta emot fler ändringar just nu\nFörsök igen om en liten stund',

  // ─── HTML Blocks (used with data-i18n-html) ────────────────────
  'help.install_app_html':
    'Gillar du MUSIXQUARE? Du kan installera tjänsten som en app.<ul class="help-list"><li><strong>iOS:</strong> Dela → Lägg till på hemskärmen</li><li><strong>Android:</strong> Meny → Installera app</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Installationsikonen i adressfältet</li><li><strong>macOS (Safari):</strong> Dela → Lägg till i Dock</li></ul>',
  'help.local_recommended_html':
    'Ljuddelning är mest stabil inom samma nätverk.<ul class="help-list"><li>Fjärrdeltagare kan använda samma funktioner, men varje fil får vara högst 200 MB och delning av systemljud avslutas automatiskt efter 2 timmar.</li><li>Fjärrdeltagare ansluter via internet, så ljudet kan komma sent eller inte alls beroende på nätverksförhållandena.</li><li>En VPN-anslutning eller ett begränsat nätverk kan göra anslutningen instabil.</li></ul>',
  'setup.how_to_connect_html':
    'Ange värdens <strong>6-siffriga kod</strong> för att ansluta.<ul class="help-list"><li><strong>Värd:</strong> ”Skapa ett rum” → kontrollera koden</li><li><strong>Deltagare:</strong> ”Anslut till ett rum” → ange koden</li><li>Upp till <strong>100 enheter inklusive värden</strong> kan ansluta.</li></ul>',
  'player.play_speakers_html':
    'Varje deltagare väljer en <strong>roll</strong>.<ul class="help-list"><li><strong>Center:</strong> Vänster och höger ljud tillsammans (standard)</li><li><strong>Vänster:</strong> Bara vänster ljud</li><li><strong>Höger:</strong> Bara höger ljud</li><li><strong>Bas:</strong> Bara de låga tonerna</li></ul>Du kan när som helst ändra roller under <strong>Val</strong>.',
  'player.play_media_action_html':
    'Värden eller rumsägaren och administratörer med behörigheten ”Hantera media” kan välja media.<ul class="help-list"><li><strong>Läs in lokal fil:</strong> Välj musikfiler på enheten. De synkroniseras noggrant.</li><li><strong>YouTube:</strong> Välj en video eller spellista. Det går inte att dela upp vänster och höger ljud eller använda ljudeffekter.</li><li><strong>Systemljud:</strong> Bara för värden eller rumsägaren, i en Chromium-baserad webbläsare på en dator. Upp till 4 enheter kan vara anslutna, inklusive den som delar.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Du angav koden men kan inte ansluta:</strong> Kontrollera koden och försök igen om en stund. Företags-, skol- eller VPN-nätverk kan begränsa anslutningen.</li><li><strong>Instabil anslutning:</strong> Lokala deltagare bör försöka stanna närmare routern och fjärrdeltagare bör använda en stabil internetanslutning.</li><li><strong>Inget ljud:</strong> Höj volymen på enheten och i appen. Stäng även av ljudlöst läge på en iPhone.</li><li><strong>Enheterna spelar inte i takt:</strong> Tryck på ”Synka”. Om en enhet fortfarande är sen eller tidig kan du justera dess värde i fönstret som öppnas.</li><li><strong>Andra problem:</strong> Kontrollera nätverksstatusen och starta om appen på alla enheter. På <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">statussidan</a> kan du se om tjänsten fungerar. Om du har frågor kan du läsa vår <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> eller kontakta oss via e-postadressen längst ner.</li></ul>',
  'chat.peer_connected': '{{name}} anslöt',
  'chat.peers_connected': '{{count}} personer anslöt',
  'chat.tracks_added': '{{name}} lade till {{count}} spår',
  'chat.track_added_named': '{{name}} lade till 1 spår: {{title}}',
  'chat.tracks_added_named': '{{name}} lade till {{count}} spår, däribland {{title}}',
  'chat.peer_disconnected': '{{name}} lämnade',
  'chat.peer_renamed': '{{old}} bytte smeknamn till {{name}}',
  'chat.peers_disconnected': '{{count}} personer lämnade',
  'chat.participant_connection_unstable_recovering':
    'Anslutningen för {{name}} är instabil. Försöker återställa den.',
  'chat.empty_html': 'Inga meddelanden ännu.<br>Skicka det första meddelandet!',
  'chat.msg_truncated': 'Meddelandet kortades till {{max}} tecken',
  'chat.limit_remaining': 'Tecken kvar: {{count}}',
  'chat.limit_reached': 'Meddelandet har nått maxlängden',
  'chat.scroll_to_bottom': 'Rulla längst ner',
  'setup.invite_share_desc_html':
    'Anslut flera enheter trådlöst<br>och skapa ett kraftfullt ljudsystem.<br>Anslut med en 6-siffrig inbjudningskod.',
  'setup.play_together_desc_html':
    'När värden spelar upp media<br>spelar alla anslutna enheter synkroniserat.<br>Tryck på synkroniseringsknappen för att samordna uppspelningen.',
  'setup.spatial_audio_desc_html':
    'Ange en roll för varje enhet.<br>Spela vänster och höger ljud separat<br>och upplev djup bas från subwoofern.',
  'setup.advanced_audio_desc_html':
    'Matcha värdens inställningar<br>för efterklang, EQ, virtuella effekter<br>och annat i hela systemet.',
  'youtube.enter_link_desc_html': 'Privata videor och spellistor kan inte spelas.',

  // ─── System Audio Sharing ─────────────────────────────────────
  'system_audio.button': 'Systemljud',
  'system_audio.button_preparing': 'Förbereder delning…',
  'system_audio.host_tab_only_tip': 'Bara från fliken som öppnade rummet',
  'system_audio.sharing': 'Delar systemljud',
  'system_audio.receiving': 'Tar emot systemljud',
  'system_audio.owner_active': '{{name}} delar systemljud',
  'system_audio.host_active': 'Värden delar systemljud',
  'system_audio.owner_preparing': '{{name}} förbereder delning av systemljud',
  'system_audio.pro_preparing': 'Förbereder delning av systemljud',
  'system_audio.pro_releasing':
    'Din förra delning håller fortfarande på att avslutas\nFörsök igen om en stund',
  'system_audio.pro_publish_failed': 'Det gick inte att börja dela systemljud',
  'system_audio.connection_unstable':
    'Systemljudsanslutningen för {{name}} är instabil\nFörsöker ansluta igen',
  'system_audio.capture_denied': 'Ljuddelningen avbröts',
  'system_audio.no_audio_track':
    'Ljudet var inte på i delningsfönstret\nSlå på det och försök igen',
  'system_audio.no_audio_window':
    'Det gick inte att hämta ljud från det fönstret\nVälj en webbläsarflik eller hela skärmen',
  'system_audio.stop': 'Sluta dela',
  'system_audio.stop_compact': 'Stoppa',
  'system_audio.started':
    'Systemljudet kan ha en liten fördröjning\nSänk den här datorns volym så mycket som möjligt',
  'system_audio.stopped': 'Delningen av systemljud avslutades\nÅterupptar spellistan',
  'system_audio.ended': 'Delningen av systemljud avslutades',
  'system_audio.host_channel_locked': 'Roller kan inte ändras medan systemljud delas',
  'system_audio.effects_guest_only':
    'Systemljud är aktivt\nLjudeffekter används bara på deltagarnas enheter',
  'system_audio.volume_guest_only':
    'Systemljud är aktivt\nAppens volym används bara på deltagarnas enheter',
  'system_audio.desktop_only':
    'Endast tillgängligt på datorer med en Chromium-baserad webbläsare (Chrome, Edge osv.)',
  'system_audio.desktop_only_tip':
    'Endast tillgängligt på datorer med en Chromium-baserad webbläsare',
  'system_audio.receive_failed':
    'Det gick inte att ta emot systemljud\nBe värden att börja dela igen',
  'system_audio.listener_unreached':
    'Vissa enheter tar inte emot systemljud\nSluta dela och börja sedan igen',
  'system_audio.remote_receive_limit':
    'Mottagningen av systemljud avslutades efter 2 timmar\nAnslut till rummet igen för att fortsätta lyssna',
  'system_audio.device_limit':
    'Systemljud stöder upp till {{count}} enheter\nDen här enheten räknas in',
  'system_audio.device_limit_stopped':
    'Delningen av systemljud stoppades\nFler än {{count}} enheter är anslutna',
  'system_audio.duration_limit_stopped':
    'Delningen av systemljud avslutades automatiskt\nefter 2 timmar',
  'system_audio.duration_limit_soon': 'Delningen av systemljud avslutas automatiskt\nom 5 minuter',
  'system_audio.connection_lost_stopped':
    'Anslutningen bröts, så delningen av systemljud avslutades\nBörja dela igen för att fortsätta',
  'system_audio.owner_only_stopped':
    'Delningen av systemljud avslutades\nBara rumsägaren kan dela det',

  // ─── Legal ────────────────────────────────────────────────────────
  'legal.title': 'Information om tjänsten',
  'legal.content_html':
    '<strong>Integritetspolicy</strong><br><span data-legal-standard-storage>Inom samma nätverk överförs merparten av sessionsinnehållet direkt mellan enheterna. Signaleringsservern behandlar bara kortvarigt uppgifter om rummets drift, autentisering och återanslutning. Vissa uppgifter från fjärrdeltagare eller stora sessioner överförs via Cloudflare. Fjärrfiler lagras i upp till 24 timmar i privat lagring hos Cloudflare. Bara deltagare i rummet får tillfällig åtkomst för nedladdning. MUSIXQUARE får endast åtkomst till, analyserar eller lagrar uppgifter i den utsträckning som krävs för att tillhandahålla, driva och skydda tjänsten.</span><span data-legal-pro-storage>PRO-rum lagrar den information om session, medlemmar, spellista, uppspelning och uppladdning som behövs för driften hos Cloudflare. Spellistans originalfiler ligger kvar i privat lagring hos Cloudflare. Bara deltagare i rummet kan ladda ner dem via kortlivade webbadresser. Filer raderas när en rumsadministratör tar bort dem från spellistan eller när tjänsteoperatören raderar rummets uppgifter. MUSIXQUARE får endast åtkomst till, analyserar eller lagrar uppgifter i den utsträckning som krävs för att tillhandahålla, driva och skydda tjänsten.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Läs mer</a><br><br><strong>Upphovsrättsmeddelande</strong><br>Innehåll som delas via MUSIXQUARE tillhör respektive rättighetsinnehavare. Delning av systemljud och filer är avsedd för personligt bruk. Användarna ansvarar för obehörig distribution eller offentlig överföring av upphovsrättsskyddat innehåll. Delning från YouTube använder den officiella uppspelningsmetoden. Hur visningar räknas och rättigheter hanteras följer tjänstens policyer och rättighetsinnehavarnas inställningar. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Läs mer</a><br><br><strong>Ansvarsfriskrivning</strong><br>MUSIXQUARE tillhandahålls utan kostnad. Vissa funktioner är beroende av externa tjänster som YouTube eller Cloudflare, så tillfälliga begränsningar kan uppstå om dessa tjänster ändras eller blir otillgängliga. Kvaliteten på ljudsynkronisering i realtid och fjärrdelning kan variera kraftigt beroende på nätverket, webbläsarens policy och enhetens prestanda. Avgifter för mobildata kan tillkomma när Wi-Fi inte används. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Läs mer</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Om</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Status</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Historik</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Design</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Översätt</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default sv;

export const pluralMessages = {
  'chat.peers_connected': { one: '{{count}} person anslöt' },
  'chat.peers_disconnected': { one: '{{count}} person lämnade' },
  'toast.devices_disconnected': { one: '{{count}} enhet kopplades från' },
  'playlist.selected_count': { one: '{{count}} vald' },
  'demo.session_body_connected': {
    one: '{{count}} enhet är ansluten just nu.\nAnge en roll för den här enheten.',
  },
  'chat.cmd_slowmode_on': {
    one: 'Långsamt läge: {{sec}} sekund mellan meddelanden',
  },
  'chat.cmd_slowmode_wait': {
    one: 'Vänta {{sec}} sekund innan du skickar',
  },
  'dialog.file_drop.message': {
    one: 'Lägg till {{count}} fil?',
  },
  'dialog.file_drop.unsupported_notice': {
    one: '{{count}} fil som inte stöds kommer inte att läggas till.',
  },
  'pro.join_rate_limited': {
    one: 'För många försök att ansluta\nFörsök igen om {{count}} minut',
  },
  'dialog.room_password_rate_limited': {
    one: 'Du har angett fel lösenord för många gånger\nFörsök igen om {{count}} minut',
  },
} satisfies LocalePluralMessages;
