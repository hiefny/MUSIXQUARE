/**
 * MUSIXQUARE — Traducere în limba română
 *
 * Trebuie să acopere fiecare cheie definită în ko.ts.
 * TypeScript verifică integralitatea prin Record<I18nKey, string>.
 */

import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const ro: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Transformă telefoanele, tabletele și computerele într-un singur sistem audio wireless sincronizat. Redă împreună muzică, conținut YouTube și sunetul sistemului direct în browser, fără instalare.',
  'app.start_failed': 'Aplicația nu a putut fi pornită',
  'app.start_failed_hint': 'Verifică conexiunea la internet și încearcă din nou.',
  'app.javascript_title': 'Activează JavaScript',
  'app.javascript_required':
    'MUSIXQUARE necesită JavaScript. Activează JavaScript din setările browserului și încearcă din nou.',

  // ─── General ─────────────────────────────────────────────────────
  'common.ok': 'OK',
  'common.cancel': 'Anulează',
  'common.delete': 'Șterge',
  'common.close': 'Închide',
  'common.skip_to_content': 'Sari la conținut',
  'common.skip_to_chat': 'Sari la chat',
  'common.skip_to_settings': 'Sari la setări',
  'common.reset': 'Resetează',
  'common.clear_input': 'Șterge textul introdus',
  'common.refresh': 'Reîncarcă',
  'common.retry': 'Reîncearcă',
  'common.later': 'Mai târziu',
  'common.next': 'Înainte',
  'common.start': 'Pornește',
  'common.info': 'Informații',
  'common.stay': 'Rămâi',
  'common.leave': 'Ieși',
  'common.stop': 'Oprește',
  'common.pause': 'Pauză',
  'setup.carousel_pause': 'Oprește temporar schimbarea automată a diapozitivelor',
  'setup.carousel_dot_aria': 'Diapozitivul {{current}} din {{total}}',
  'common.message': 'Mesaj',
  'common.mix': 'Mixaj',
  'common.wait': 'Un moment...',
  'common.guest': 'Invitat',
  'common.help': 'Ajutor',
  'common.increase': 'Mărește',
  'common.decrease': 'Micșorează',
  'common.done': 'Gata',
  'common.sync': 'Sincronizează',
  'common.on': 'Pornit',
  'common.off': 'Oprit',

  'screensaver.back': 'Înapoi la MUSIXQUARE',
  'screensaver.turn_on': 'Pornește economizorul de ecran',
  'screensaver.name': 'Economizor de ecran',

  // ─── Cont ────────────────────────────────────────────────────────
  'account.login_title': 'Autentifică-te',
  'account.login_cancelled': 'Autentificarea a fost anulată',
  'account.login_failed': 'Autentificarea nu a reușit\nÎncearcă din nou',
  'account.login_popup_blocked':
    'Browserul a blocat fereastra de autentificare\nPermite ferestrele pop-up, apoi încearcă din nou',
  'account.session_ended': 'Autentificarea ta a expirat\nAutentifică-te din nou',
  'account.welcome_back': 'Bine ai revenit,\n{{name}}',
  'account.login_message':
    'Autentifică-te cu Google pentru a-ți păstra pseudonimul în toate camerele. Poți continua fără să te autentifici.',
  'account.login_message_nickname': 'Autentifică-te cu Google pentru a-ți schimba pseudonimul.',
  'account.google_continue': 'Continuă cu Google',
  'account.terms': 'Termeni',
  'account.privacy': 'Confidențialitate',
  'account.unavailable': 'Autentificarea este indisponibilă temporar. Poți continua fără ea.',
  'account.still_unavailable':
    'Autentificarea este în continuare indisponibilă\nÎncearcă din nou mai târziu',
  'account.account_title': 'Cont',
  'account.stats_sessions_label': 'Camere accesate',
  'account.stats_listening_label': 'Timp de ascultare',
  'account.stats_tracks_label': 'Conținut media redat',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} sec',
  'account.stats_minutes_value': '{{minutes}} min',
  'account.stats_hours_minutes_value': '{{hours}} h {{minutes}} min',
  'account.change_nickname': 'Schimbă pseudonimul',
  'account.logout': 'Deconectare',
  'account.delete_account': 'Șterge contul',
  'account.nickname_title': 'Alege un pseudonim',
  'account.nickname_message': 'Alege pseudonimul pe care îl vei folosi în MUSIXQUARE.',
  'account.nickname_placeholder': 'Pseudonim',
  'account.nickname_hint': 'Folosește cel mult 12 caractere',
  'account.nickname_required': 'Introdu un pseudonim',
  'account.nickname_whitespace': 'Pseudonimele nu pot conține spații sau caractere invizibile',
  'account.nickname_taken': 'Acest pseudonim este deja folosit',
  'account.nickname_saved': 'Pseudonimul a fost schimbat în {{name}}',
  'account.action_failed': 'Contul nu a putut fi actualizat\nÎncearcă din nou',
  'account.logout_failed': 'Deconectarea nu a reușit\nÎncearcă din nou',
  'account.delete_confirm_title': 'Ștergi contul?',
  'account.delete_confirm_message':
    'Pseudonimul, sesiunile de conectare, statisticile de ascultare și permisiunile camerelor asociate contului vor fi șterse. Dacă deții o cameră PRO, aceasta se închide imediat pentru toată lumea și nu o poți redeschide pe cont propriu. Conținutul distribuit într-o cameră respectă politica de păstrare a camerei respective.',
  'account.deleting': 'Contul este în curs de ștergere',
  'account.delete_pending':
    'Contul este în curs de ștergere\nPermisiunile PRO sunt eliminate în siguranță, iar ștergerea se va încheia automat',
  'account.deleted': 'Contul tău a fost șters',
  'account.delete_failed':
    'Nu s-a putut confirma dacă contul a fost șters\nRedeschide fereastra contului peste puțin timp pentru a verifica',
  'common.previous': 'Diapozitivul anterior',
  'common.next_desc': 'Diapozitivul următor',
  'common.volume_percent': 'Volum: {{val}}%',
  'common.youtube_device_volume':
    'Reglează volumul YouTube cu butoanele de volum ale dispozitivului',
  'common.muted': 'Sunet dezactivat',
  'common.original': 'Original',
  'common.left': 'Stânga',
  'common.right': 'Dreapta',
  'common.woofer': 'Woofer',
  'common.revoke': 'Revocă',
  'common.system': 'Sistem',
  'common.unknown': 'Necunoscut',
  'common.youtube_video': 'Videoclip YouTube',
  'common.peer': 'Participant',

  // ─── Navigare ────────────────────────────────────────────────────
  'nav.home': 'Acasă',
  'nav.home_new_chat': 'Acasă, mesaje noi în chat',
  'nav.playlist': 'Listă de redare',
  'nav.settings': 'Setări',
  'nav.help': 'Ajutor',
  'nav.connect': 'Conectare',
  'nav.main_menu': 'Meniu principal',
  'nav.playlist_compact': 'Listă',
  'nav.connect_compact': 'Conectare',
  'nav.settings_compact': 'Setări',
  'nav.go_home': 'Mergi la pagina principală',

  // ─── Player ──────────────────────────────────────────────────────
  'player.no_media': 'Nu se redă niciun conținut media',
  'player.select_file_hint': 'Selectează un fișier sau vezi lista de redare',
  'player.wait_for_media_hint': 'Conținutul pornit se va reda sincronizat',
  'player.visualizer': 'Vizualizator audio',
  'player.seek': 'Poziția redării',
  'player.seek_unavailable_system_audio':
    'Nu poți derula cât timp este partajat sunetul sistemului',
  'player.live': 'Live',
  'player.go_live': 'Mergi la momentul live',
  'player.volume': 'Volum',
  'player.toggle_mute': 'Fără sunet',
  'player.fullscreen': 'Ecran complet',
  'player.prev_track': 'Pista anterioară',
  'player.next_track': 'Pista următoare',
  'player.play_aria': 'Redare',
  'player.repeat_off_aria': 'Repetare dezactivată',
  'player.repeat_all_aria': 'Repetarea tuturor pistelor',
  'player.repeat_one_aria': 'Repetarea pistei curente',
  'player.syncing_aria': 'Se sincronizează',
  'player.playback_control_required_tip': 'Necesită permisiunea de control al redării',
  'player.media_management_required_tip': 'Necesită permisiunea de gestionare media',
  'player.not_ready_tip': 'Încă nu este gata',
  'player.track_unplayable_tip': 'Această pistă nu poate fi redată',
  'player.volume_locked_tip':
    'Dezactivează sincronizarea setărilor pentru a schimba doar acest dispozitiv',
  'player.playback_control_checking_tip': 'Se verifică permisiunea de control al redării',
  'player.media_management_checking_tip': 'Se verifică permisiunea de gestionare media',
  'player.admin_permission_checking_tip': 'Se verifică drepturile de administrator',
  'player.shuffle_mode': 'Redare aleatorie',
  'player.sync_compact': 'Sincron',
  'player.sync_aria': 'Sincronizează',
  'player.syncing_compact': 'Sincron…',
  'player.play_media': 'Redă conținut media',
  'player.play_media_compact': 'Media',
  'player.play_media_action': 'Redă conținut media',
  'player.add_media': 'Adaugă conținut media',
  'player.play_start': 'Adaugă în listă',
  'player.select_media': 'Selectează conținutul de redat',
  'player.play_together': 'Redă sincronizat',
  'player.play_speakers': 'Folosește drept difuzor',
  'player.auto_sync_label': 'Automat (ms)',
  'player.manual_sync_label': 'Sincronizare manuală (ms)',
  'player.manual_sync_hint':
    'Apasă + dacă sunetul acestui dispozitiv întârzie sau - dacă este în avans',

  // ─── Listă de redare ─────────────────────────────────────────────
  'playlist.jump_to_current': 'Mergi la pista redată acum',
  'playlist.item_tracks_aria': 'Piste din {{title}}',
  'playlist.reorder_handle': 'Reordonează {{title}}, poziția {{position}}',
  'playlist.move_up': 'Mută în sus',
  'playlist.move_down': 'Mută în jos',
  'playlist.reorder_position': '{{title}}, poziția {{position}} din {{total}}',
  'playlist.reorder_lifted':
    'Ridicată. {{title}}, poziția {{position}} din {{total}}. Mut-o cu tastele săgeți sau cu butoanele Mută în sus și Mută în jos, apoi apasă din nou pe mâner ca să o lași.',
  'playlist.reorder_dropped': 'Lăsată. {{title}}, poziția {{position}} din {{total}}',
  'playlist.reorder_cancelled':
    'Reordonarea a fost anulată. {{title}}, poziția {{position}} din {{total}}',
  'playlist.reorder_failed': 'Nu s-a putut muta pista',
  'playlist.repeat_all': 'Repetarea tuturor pistelor este activată',
  'playlist.repeat_one': 'Repetarea pistei curente este activată',
  'playlist.repeat_off': 'Repetarea este dezactivată',
  'playlist.shuffle_on': 'Redarea aleatorie este activată',
  'playlist.shuffle_off': 'Redarea aleatorie este dezactivată',
  'playlist.empty_hint': 'Nu există încă niciun conținut media',
  'playlist.loading_info': 'Se încarcă informațiile pistei...',
  'playlist.sub_load_failed':
    'Informațiile videoclipului nu au putut fi încărcate. Apasă pentru a încerca din nou',
  'playlist.select_track': 'Selectează {{title}}',
  'playlist.select_mode_hint': 'Selectează această pistă și intră în modul de selecție',
  'playlist.deselect_all': 'Deselectează tot',
  'playlist.select_all': 'Selectează tot',
  'playlist.selected_count': 'Selectate: {{count}}',
  'playlist.slots_title': 'Mai multe liste de redare',
  'playlist.slots_subtitle':
    'Poți folosi mai multe liste de redare ca să comuți rapid între seturi de piste.',
  'playlist.slot_tracks': '{{count}} piste',
  'playlist.move_title': 'Mută {{count}} piste',
  'playlist.copy_action': 'Copiază',
  'playlist.move_action': 'Mută',
  'playlist.video_fallback': 'Se încarcă...',
  'playlist.track_fallback': 'Pista {{idx}}',
  'playlist.video_number': 'Videoclipul {{idx}}',
  'playlist.deferred_load_hint': 'Pornește redarea pentru a încărca lista completă de piste',
  'playlist.host_answer_pending':
    'Se așteaptă răspunsul dispozitivului gazdă\nCererea ta poate fi aplicată mai târziu',
  'playlist.queue_full': 'Lista de redare este plină',
  'playlist.mutation_retry': 'Lista de redare s-a schimbat\nÎncearcă din nou',
  'transfer.host_busy': 'Gazda procesează alt fișier\nÎncearcă din nou în curând',

  // ─── Rol ─────────────────────────────────────────────────────────
  'role.center_placement': 'Așază dispozitivul în centru',
  'role.left_placement': 'Așază dispozitivul în stânga',
  'role.right_placement': 'Așază dispozitivul în dreapta',
  'role.subwoofer_placement': 'Așază dispozitivul unde frecvențele joase se propagă bine',

  // ─── Setări ──────────────────────────────────────────────────────
  'settings.theme': 'Temă',
  'settings.ui_sounds': 'Sunete de interfață',
  'settings.sync_settings': 'Sincronizarea setărilor',
  'settings.sync_settings_desc':
    'Dispozitivele care au această opțiune activă își sincronizează volumul și efectele audio.',
  'settings.audio_locked_desc':
    'Dezactivează sincronizarea setărilor pentru a schimba doar acest dispozitiv.',
  'settings.audio_lock_checking_desc': 'Se verifică drepturile de administrator.',
  'settings.virtual_effects_title': 'Efecte virtuale',
  'settings.virtual_effects_desc':
    'Aplică efecte sintetizate sunetului. Acestea pot cauza distorsiuni puternice.',
  'settings.virtual_effect_bass': 'Bas',
  'settings.virtual_effect_treble': 'Înalte',
  'settings.virtual_effect_surround': 'Surround',
  'settings.language_desc': 'Alege o limbă sau folosește limba sistemului.',
  'settings.theme_desc': 'Alege o temă luminoasă sau întunecată.',
  'player.visualizer_mode_hint': 'Alege modul de vizualizare a sunetului.',
  'player.visualizer_help':
    'Apasă pe vizualizatorul audio din pagina principală pentru a comuta între cerc și spectru.',
  'settings.ui_sounds_desc':
    'Activează sau dezactivează sunetele pentru notificări, intrări, ieșiri și atingeri.',
  'settings.reverb_desc': 'Reglează reverberația și rezonanța sunetului.',
  'settings.eq_desc': 'Reglează timbrul sunetului. Folosește-l împreună cu volumul.',
  'settings.surround_desc': 'Mărește separarea pentru un sunet mai învăluitor.',
  'settings.bass_desc': 'Sintetizează frecvențe joase pentru mai mult impact.',
  'settings.exciter_desc': 'Generează frecvențe foarte înalte pentru mai multă claritate.',
  'settings.role_center_desc':
    'Acest dispozitiv funcționează ca difuzor central.\nAșază-l în centru.',
  'settings.role_left_desc': 'Acest dispozitiv funcționează ca difuzor stânga.\nAșază-l în stânga.',
  'settings.role_right_desc':
    'Acest dispozitiv funcționează ca difuzor dreapta.\nAșază-l în dreapta.',
  'settings.role_subwoofer_desc':
    'Acest dispozitiv funcționează ca subwoofer.\nAșază-l unde frecvențele joase se propagă bine.',
  'settings.dark': 'Întunecată',
  'settings.light': 'Luminoasă',
  'player.visualizer_circular': 'Circular',
  'player.visualizer_spectrum': 'Spectru',
  'settings.language': 'Limbă · Language',
  'settings.language_select': 'Selectează',
  'settings.language_system': 'Sistem',
  'settings.language_dialog_title': 'Selectează limba',
  'settings.help_translate': 'Ajută la traducere',
  'settings.language_select_aria': 'Deschide lista limbilor',
  'settings.language_manual_aria': 'Selectează manual limba',
  'settings.language_system_aria': 'Folosește limba sistemului',
  'settings.advanced_audio': 'Audio avansat',
  'settings.spatial_audio': 'Audio spațial',
  'settings.reverb_title': 'Reverberație',
  'settings.rvb_studio': 'Studio',
  'settings.rvb_arena': 'Arenă',
  'settings.rvb_advanced': 'Avansat',
  'settings.rvb_off': 'Oprit',
  'settings.reverb_mix': 'Mixaj reverberație',
  'settings.reverb_decay': 'Atenuare reverberație',
  'settings.reverb_predelay': 'Preîntârziere reverberație',
  'settings.reverb_lowcut': 'Filtru trece-sus reverberație',
  'settings.reverb_highcut': 'Filtru trece-jos reverberație',
  'settings.decay_time': 'Durata atenuării',
  'settings.predelay': 'Preîntârziere',

  'settings.eq_title': 'Egalizator',
  'settings.eq_band_aria': 'Egalizator {{freq}}',
  'settings.eq_bright': 'Luminos',
  'settings.eq_warm': 'Cald',
  'settings.eq_advanced': 'Avansat',
  'settings.eq_off': 'Oprit',
  'settings.lowpass': 'Filtru trece-jos',
  'settings.highpass': 'Filtru trece-sus',
  'settings.surround_title': 'Surround virtual',
  'settings.bass_title': 'Bas virtual',
  'settings.exciter_title': 'Înalte virtuale',
  'settings.subwoofer_adjust': 'Tăiere subwoofer',
  'settings.subwoofer_cutoff': 'Frecvență de tăiere subwoofer',
  'settings.default_0pct': 'Implicit 0%',
  'settings.default_01s': 'Implicit 0,1 s',
  'settings.default_20khz': 'Implicit 20,0 kHz',
  'settings.default_20hz': 'Implicit 20 Hz',
  'settings.default_120hz': 'Implicit 120 Hz',
  'settings.default_5s': 'Implicit 5,0 s',
  'settings.invite_code': 'Cod de invitație',
  'settings.leave_session': 'Părăsește camera',
  'connect.rename_reserved': 'Acest pseudonim este rezervat',
  'connect.rename_profanity': 'Au fost detectate cuvinte nepotrivite',
  'settings.invite_share': 'Invită și distribuie',
  'settings.subtab.general': 'General',
  'settings.subtab.audio': 'Audio',
  'settings.subtab.connect': 'Conectare',
  'settings.subtab.help': 'Ajutor',

  // ─── Connect ───────────────────────────────────────────────────
  'connect.qr_title': 'Invită prin QR sau link',
  'connect.invite_qr_aria': 'Cod QR de invitație',
  'connect.device_list': '{{count}} dispozitive conectate',
  'connect.administrator_list': '{{count}} administratori',
  'connect.room_owner_role': 'Proprietarul camerei',
  'connect.administrator_role': 'Administrator',
  'connect.administrator_offline': 'Offline',
  'connect.administrator_settings_aria': 'Editează permisiunile de administrator pentru {{name}}',
  'connect.administrator_revoke_aria': 'Retrage drepturile de administrator de la {{name}}',
  'connect.administrator_grant_aria': 'Acordă drepturi de administrator pentru {{name}}',
  'connect.kick_member_aria': 'Elimină {{name}}',
  'connect.kick_device_aria': 'Elimină {{name}}',
  'connect.administrator_revoke_title': 'Retragi drepturile de administrator de la {{name}}?',
  'connect.administrator_revoke_message': 'Această persoană nu va fi eliminată din cameră.',
  'connect.permissions_title': 'Permisiuni pentru {{name}}',
  'connect.permission_media_add': 'Gestionează conținutul media',
  'connect.permission_playback_control': 'Controlează redarea',
  'connect.permission_members_kick': 'Elimină membri',
  'connect.permission_chat_notice': 'Publică anunțuri în chat',
  'connect.permission_inherited': 'Inclus',
  'connect.kick_member_message': 'Elimini toate dispozitivele conectate cu numele {{name}}?',
  'connect.device_toggle': 'Dispozitive conectate pentru {{name}}',
  'connect.device_label': 'Dispozitiv {{platform}} ({{code}})',
  'connect.device_label_other': 'Alt dispozitiv ({{code}})',
  'connect.current_device': 'Dispozitivul actual',
  'connect.no_session': 'Creează mai întâi o cameră',
  'connect.generating_qr': 'Se generează codul QR...',
  'connect.qr_load_failed': 'Codul QR nu a putut fi încărcat',
  'connect.kick_title': 'Elimină dispozitivul',
  'connect.kick_member_title': 'Elimină participantul',
  'connect.kick_message': 'Elimini din cameră: {{name}}?',
  'connect.kick_yes': 'Elimină',
  'connect.kick_no': 'Nu',
  'connect.kicked_title': 'Ai fost eliminat',
  'connect.kicked_message': 'Gazda sau un administrator te-a eliminat din această cameră.',
  'connect.copy_invite_link': 'Copiază invitația',
  'connect.link_copied': 'Linkul de invitație a fost copiat',
  'connect.code_copied': 'Codul de invitație a fost copiat',
  'connect.room_password_title': 'Parola camerei',
  'connect.room_password_on': 'Parolă aplicată',
  'connect.room_password_show': 'Afișează parola',
  'connect.room_password_hide': 'Ascunde parola',
  'connect.room_password_copied': 'Parola camerei a fost copiată',
  'connect.room_password_invalid': 'Introdu 8 cifre',
  'connect.room_password_disabled': 'Participanții nu mai au nevoie de parola camerei',
  'connect.room_password_apply_pending': 'Parola nouă se va aplica după ce conexiunea revine',
  'connect.change_not_saved': 'Setările camerei s-au schimbat, așa că nu s-a salvat nimic',
  'connect.pin_enabled_removed_message':
    'Gazda a setat o parolă pentru cameră. Introdu-o ca să intri din nou.',
  'connect.pin_changed_removed_message':
    'Gazda a schimbat parola camerei. Introdu parola nouă ca să intri din nou.',
  'connect.signaling_healthy': 'Serverul camerei este online',
  'connect.signaling_expired': 'Conexiunea la cameră s-a încheiat',
  'connect.signaling_expired_detail':
    'Timpul pentru reconectarea la această cameră a expirat.\nRedarea curentă continuă. Dacă intri din nou, vei fi deconectat de la camera curentă, iar redarea se va opri.',
  'connect.signaling_rejoin': 'Intră din nou',
  'connect.signaling_recovering': 'Se reconectează…',
  'connect.signaling_failed': 'Conectarea la server a eșuat',
  'connect.signaling_recover_action': 'Reconectează',
  'connect.signaling_recovery_wait': 'Se verifică din nou serverul camerei.',
  'connect.signaling_reconnecting': 'Se reconectează la serverul camerei · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Conexiunea la serverul camerei a fost restabilită.',
  'connect.signaling_exhausted':
    'Serverul camerei nu răspunde.\nParticipanții noi nu se pot conecta.',
  'connect.signaling_exhausted_device':
    'Acest dispozitiv nu poate contacta serverul camerei.\nVerifică conexiunea la internet.',
  'connect.signaling_retry': 'Reîncearcă',
  'connect.signaling_restart': 'Redeschide camera',
  'connect.signaling_new_room': 'Deschide o cameră nouă',

  // ─── Setup ───────────────────────────────────────────────────────
  'setup.host_button': 'Creează o cameră',
  'setup.guest_button': 'Intră într-o cameră',
  'setup.demo_button': 'Fă un tur rapid',
  'demo.prompt_title': 'Explorează MUSIXQUARE',
  'demo.prompt_message': 'Bun venit! Ești gata pentru un tur rapid al funcțiilor?',
  'demo.prompt_cta': 'Începe turul',
  'demo.prompt_later': 'Mai târziu',
  'demo.try_later_toast': 'Poți încerca oricând din fila Ajutor',
  'demo.track_info': 'Info pistă',
  'demo.exit': 'Încheie turul',
  'demo.credit': 'Pistă demonstrativă',
  'demo.role_title': 'Setează rolul acestui dispozitiv',
  'demo.effects_title': 'Încearcă efectele',
  'demo.reverb': 'Reverberație',
  'demo.bass_boost': 'Bas intens',
  'demo.treble_boost': 'Înalte intense',
  'demo.surround': 'Surround',
  'demo.role_bass_short': 'Bas',
  'demo.role_center_short': 'Centru',
  'demo.step_nav_label': 'Pașii turului',
  'demo.step_connect': '1. Conectare',
  'demo.step_role': '2. Alege rolul',
  'demo.step_effects': '3. Efecte',
  'demo.step_finish': '4. Încheie turul',
  'demo.session_title': 'Camera ta: {{code}}',
  'demo.session_subtitle': 'Poți invita oricând un alt dispozitiv.',
  'demo.session_body_connected':
    'În acest moment sunt conectate {{count}} dispozitive.\nSetează un rol pentru fiecare.',
  'demo.session_body_alone':
    'Momentan este conectat doar acest dispozitiv.\nInvită acum un alt dispozitiv.',
  'demo.effects_step_title': 'Creează-ți sunetul premium.',
  'demo.effects_step_subtitle':
    'Poți regla oricând în detaliu aceste efecte acustice avansate din Setări.',
  'demo.finish_step_title': 'Totul este pregătit!',
  'demo.finish_step_subtitle': 'Intră direct și începe să redai împreună cu ceilalți.',
  'demo.track_list_label': 'Lista pistelor demonstrative',
  'demo.host_only_exit': 'Doar gazda poate apăsa aici',
  'demo.host_only_tip': 'Doar pentru gazdă',
  'demo.host_ended': 'Gazda a încheiat turul',
  'demo.external_playback_stopped':
    'Turul a oprit redarea curentă de pe YouTube sau a sunetului sistemului',
  'setup.how_to_connect': 'Cum te conectezi',
  'setup.set_role': 'Setează rolul acestui dispozitiv',
  'setup.what_sound': 'Ce ar trebui să redea acest dispozitiv?',
  'setup.change_later': 'Poți modifica oricând din Setări.',
  'setup.welcome_title': 'Bun venit',
  'setup.join_session_subtitle': 'Urmează să intri în camera {{code}}.',
  'setup.select_role': 'Selectează un rol',
  'setup.select_role_alt': 'Selectează un rol',
  'setup.greeting': 'Salut!',
  'setup.hello_select_role': 'Creează o cameră sau intră într-una.',
  'setup.enter_code': 'Introdu codul de invitație din 6 cifre',
  'setup.enter_host_code': 'Introdu codul de invitație',
  'setup.enter_host_code_alt': 'Scanează codul QR sau introdu codul.',
  'setup.scan_qr': 'Scanează codul QR',
  'setup.camera_permission_denied':
    'Accesul la camera foto este refuzat\nPermite accesul în setările browserului sau introdu codul',
  'setup.camera_not_found': 'Nu s-a găsit nicio cameră foto utilizabilă\nIntrodu codul',
  'setup.camera_unavailable': 'Camera foto nu a putut fi pornită\nIntrodu codul',
  'setup.camera_stream_stalled':
    'Previzualizarea camerei foto nu a pornit\nDeschide în browser sau introdu codul',
  'setup.connect_devices': 'Conectează celelalte dispozitive pentru a începe.',
  'setup.enter_code_connect': 'Cod de invitație',
  'setup.last_step': 'Să începem!',
  'setup.joining': 'Conectare...',
  'setup.six_digit_enter': 'Introdu numărul din 6 cifre',

  // ─── Help ────────────────────────────────────────────────────────
  'help.need_help': 'Ai nevoie de ajutor?',
  'help.install_app': 'Instalează aplicația web',
  'help.local_recommended': 'Se recomandă rețeaua locală',
  'help.connect_all_wifi': 'Conexiunile în aceeași rețea sunt cele mai stabile',
  'help.local_file': 'Alege un fișier local',
  'help.load_local': 'Încarcă fișier local',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'În modul YouTube, setările rolurilor și efectele audio nu sunt disponibile.',
  'help.media_synced_detail':
    'Conținutul media selectat este redat simultan pe toate dispozitivele conectate.',
  'help.wifi_hotspot': 'Un hotspot poate conecta toate dispozitivele la aceeași rețea',

  // ─── Chat ────────────────────────────────────────────────────────
  'chat.title': 'Chat',
  'chat.open': 'Deschide chatul',
  'chat.open_unread': 'Deschide chatul, mesaje necitite: {{count}}',
  'chat.placeholder': "Mesaj sau '/' pentru comenzi...",
  'chat.input_label': 'Mesaj de chat',
  'chat.send': 'Trimite mesajul',
  'chat.start': 'Trimite primul mesaj!',

  // ─── Chat Commands ──────────────────────────────────────────────
  'chat.muted_placeholder': 'Accesul tău la chat este restricționat',
  'chat.cmd_frozen': 'Chatul a fost blocat',
  'chat.cmd_unfrozen': 'Chatul a fost deblocat',
  'chat.cmd_frozen_blocked': 'Chatul este blocat momentan',
  'chat.cmd_muted': '{{name}} nu mai poate trimite mesaje pe chat',
  'chat.cmd_unmuted': '{{name}} poate trimite din nou mesaje pe chat',
  'chat.cmd_clear': 'Chatul a fost golit',
  'chat.cmd_filter_on': 'Filtrul de limbaj nepotrivit este activat',
  'chat.cmd_filter_off': 'Filtrul de limbaj nepotrivit este dezactivat',
  'chat.cmd_slowmode_on': 'Mod lent: {{sec}} secunde între mesaje',
  'chat.cmd_slowmode_off': 'Modul lent este dezactivat',
  'chat.cmd_slowmode_wait': 'Așteaptă {{sec}} secunde înainte de a trimite',
  'chat.cmd_notice_prefix': 'Anunț',
  'chat.cmd_notice_off': 'Anunțul a fost eliminat pentru toți',
  'chat.notice_close_title': 'Închide anunțul',
  'chat.notice_close_message':
    'Dacă îl elimini pentru toți, anunțul dispare și de pe ecranele celorlalți.',
  'chat.notice_close_here': 'Doar pe ecranul meu',
  'chat.notice_close_everyone': 'Elimină pentru toți',
  'chat.system_sender': 'SISTEM',
  'chat.bot_unavailable': 'BOT este disponibil numai în camerele PRO',
  'chat.bot_processing': 'BOT procesează cererea...',
  'chat.bot_busy': 'Trimite din nou după ce se termină cererea curentă',
  'chat.bot_completed': 'Cererea BOT a fost finalizată',
  'chat.bot_failed': 'BOT nu a putut finaliza cererea',
  'chat.bot_no_results': 'Nu s-a găsit nicio pistă potrivită. Scrie titlul împreună cu artistul',
  'chat.bot_not_run':
    'Nu am executat cererea. Încearcă de exemplu "adaugă două piste de jazz" sau "pune pista următoare"',
  'chat.bot_remove_by_number':
    'Ca să ștergi doar unele piste, scrie numerele lor, de exemplu "remove track 3"',
  'chat.bot_clear_hint': 'Ca să le ștergi pe toate, scrie "clear the playlist"',
  'chat.bot_track_missing': 'Nu există o pistă cu acest număr în lista de redare',
  'chat.bot_playlist_missing': 'Această listă de redare nu este disponibilă',
  'chat.bot_cleared': 'Lista de redare a fost golită. Piste șterse: {{count}}',
  'chat.bot_list_empty': 'Lista de redare este deja goală',
  'chat.bot_playing': 'Pornesc redarea',
  'chat.bot_playing_track': 'Redau pista {{number}}',
  'chat.bot_paused': 'Redarea este în pauză',
  'chat.bot_next': 'Trec la pista următoare',
  'chat.bot_added_tracks': 'Piste adăugate de BOT: {{count}}',
  'chat.bot_added_and_playing': 'Piste adăugate de BOT: {{count}}. Redarea a început',
  'chat.bot_rate_limited':
    'Ai atins limita de cereri BOT. Așteaptă {{duration}} și încearcă din nou',
  'chat.decode_skip_system_message':
    'Această pistă nu poate fi redată, se trece la pista următoare.',
  'chat.large_track_playback_system_message':
    'Această pistă este foarte mare, așa că pot apărea întârzieri în timpul utilizării.',
  'chat.large_local_track_system_message':
    'Fișierul acestei piste este foarte mare și este posibil să nu fie redat pe unele dispozitive.',
  'chat.device_track_unavailable_system_message': 'Acest dispozitiv nu poate reda pista curentă.',
  'chat.system_audio_started_system_message':
    'Partajarea sunetului sistemului a început. Celelalte dispozitive îl redau cu o mică latență. Pentru a evita ecoul, redu cât mai mult volumul computerului care partajează.',
  'chat.system_audio_stopped_system_message':
    'Partajarea sunetului sistemului s-a încheiat. Mărește din nou volumul computerului care partaja, pentru ca acesta să poată funcționa din nou ca difuzor.',
  'chat.remote_upload_limited_system_message':
    'S-a atins limita de încărcare a fișierelor\nParticipanții de la distanță vor putea asculta după ce gazda așteaptă cel mult o oră și încearcă din nou',
  'chat.remote_storage_quota_system_message':
    'S-a atins limita de partajare la distanță.\nParticipanții de la distanță vor putea asculta după ce gazda așteaptă cel mult o oră și încearcă din nou.',
  'chat.remote_upload_failed_system_message':
    'Încărcarea fișierului la distanță a eșuat\nParticipanții de la distanță vor putea asculta după ce gazda îl redă din nou',
  'chat.remote_file_too_large_system_message':
    'Acest fișier depășește 200 MB, așa că nu poate fi primit',
  'chat.host_background_system_message': 'Gazda este în fundal. Camera poate fi instabilă',
  'chat.host_unresponsive_system_message':
    'Dispozitivul gazdă nu răspunde. Camera poate fi instabilă',
  'chat.host_back_system_message': 'Gazda a revenit',
  'chat.network_lost_system_message':
    'Acest dispozitiv este offline. Verifică conexiunea la internet',
  'chat.network_back_system_message': 'Conexiunea la gazdă a fost restabilită',
  'chat.missed_while_disconnected': 'Mesajele trimise cât timp erai deconectat nu pot fi afișate',
  'chat.pinned_close': 'Închide anunțul',
  'chat.cmd_whisper_from': 'Șoaptă de la {{name}}',
  'chat.cmd_whisper_to': 'Șoaptă către {{name}}',
  'chat.preview_whisper_from': 'Șoaptă de la {{name}}',
  'chat.preview_whisper_to': 'Șoaptă către {{name}}',
  'chat.cmd_target_not_found': 'Participantul nu a fost găsit: {{target}}',
  'chat.cmd_no_permission': 'Nu ai permisiunea necesară',
  'chat.not_applied':
    'Ce ai trimis adineauri nu a ajuns în cameră\nÎncearcă din nou peste câteva momente',
  'chat.whisper_not_delivered':
    'Cealaltă persoană este deconectată, așa că șoapta nu a fost livrată',
  'chat.cmd_self_refused': 'Nu poți folosi această comandă asupra ta',
  'chat.cmd_kick_protected': 'Gazda și administratorii nu pot fi eliminați',
  'chat.cmd_kick_protected_pro': 'Proprietarul camerei și administratorii nu pot fi eliminați',
  'chat.cmd_nick_changed': 'Pseudonimul a fost schimbat în {{name}}',
  'chat.cmd_already_op': '{{name}} este deja administrator',
  'chat.cmd_not_op': '{{name}} nu este administrator',
  'chat.cmd_op_granted': '{{name}} este acum administrator',
  'chat.cmd_op_revoked': '{{name}} nu mai este administrator',
  'chat.cmd_op_pro':
    'În camerele PRO, proprietarul camerei alege administratorii din fila Conectare',
  'chat.cmd_help_title': 'Comenzi disponibile',
  'chat.cmd_help_target_hint':
    '* Pentru [participant], introdu numărul sau pseudonimul din /users (de ex. #1)',
  'chat.cmd_unknown': 'Comandă necunoscută: /{{cmd}}',
  'chat.cmd_usage': 'Utilizare: {{usage}}',
  'chat.cmd_users_title': 'Participanți conectați',

  'chat.cmd_users_me': 'eu',

  // ─── Command usage & description (i18n) ────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [cerere]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 secunde]',
  'chat.cmd_u_w': '/w [participant] [mesaj]',
  'chat.cmd_u_whisper': '/whisper [participant] [mesaj]',
  'chat.cmd_u_notice': '/notice [mesaj | off]',
  'chat.cmd_u_nick': '/nick [nume nou]',
  'chat.cmd_u_kick': '/kick [participant]',
  'chat.cmd_u_op': '/op [participant]',
  'chat.cmd_u_deop': '/deop [participant]',
  'chat.cmd_u_mute': '/mute [participant]',
  'chat.cmd_u_unmute': '/unmute [participant]',
  'chat.cmd_d_help': 'Lista comenzilor',
  'chat.cmd_list_aria': 'Lista comenzilor',
  'chat.cmd_d_users': 'Vezi participanții conectați',
  'chat.cmd_d_bot': 'Cere AI-ului să gestioneze lista de redare',
  'chat.cmd_d_clear': 'Șterge istoricul chatului pentru toți',
  'chat.cmd_d_screensaver': 'Deschide economizorul de ecran',
  'chat.cmd_d_filter': 'Filtru de limbaj nepotrivit',
  'chat.cmd_d_freeze': 'Blochează chatul',
  'chat.cmd_d_slowmode': 'Mod lent (0\u00a0=\u00a0oprit)',
  'chat.cmd_d_w': 'Trimite o șoaptă',
  'chat.cmd_d_notice': 'Anunț',
  'chat.cmd_d_nick': 'Schimbă pseudonimul (necesită autentificare)',
  'chat.cmd_d_kick': 'Elimină participantul',
  'chat.cmd_d_op': 'Acordă drepturi de administrator',
  'chat.cmd_d_deop': 'Retrage drepturile de administrator',
  'chat.cmd_d_mute': 'Restricționează chatul participantului',
  'chat.cmd_d_unmute': 'Restabilește chatul participantului',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Informații de depanare a sistemului',
  'chat.debug_copied':
    'Informațiile de depanare au fost copiate\nTrimite-le dezvoltatorului dacă ai găsit o eroare',
  'chat.seek_to': 'Mergi la {{time}}',
  'chat.seek_past_end': 'Pista durează mai puțin de {{time}}',
  'chat.copied': 'Mesaj copiat',
  'chat.copy_hint': 'Apasă Enter pentru a copia acest mesaj din chat',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Introdu linkul YouTube',
  'youtube.enter_source': 'Link YouTube sau termen de căutare',
  'youtube.enter_link_prompt': 'Introdu un link YouTube sau un termen de căutare',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Urmărește YouTube împreună cu ceilalți',
  'youtube.ready': 'YouTube este gata!\nApasă Redare',
  'youtube.thumbnail': 'Miniatură de previzualizare YouTube',
  'youtube.load_fail': 'YouTube nu a putut fi încărcat\nVerifică conexiunea la internet',
  'youtube.video_unavailable': 'Videoclip indisponibil, se trece la pista următoare',
  'youtube.device_unavailable': 'Acest dispozitiv nu poate reda acest videoclip',
  'youtube.device_unavailable_next':
    'Acest dispozitiv nu poate reda acest videoclip\nÎncearcă pista următoare',
  'youtube.video_unplayable': 'Acest videoclip nu poate fi redat',
  'youtube.load_timeout': 'Încărcarea YouTube a expirat\nÎncearcă din nou',
  'youtube.invalid_link': 'Link YouTube nevalid',
  'youtube.effects_disabled':
    'Urmărește YouTube împreună cu ceilalți\nEfectele audio avansate sunt dezactivate',
  'youtube.enter_link_placeholder': 'Introdu linkul unui videoclip sau al unei liste de redare',
  'youtube.enter_source_toast': 'Introdu un link YouTube sau un termen de căutare',
  'youtube.fetching_info': 'Se încarcă informațiile videoclipului...',
  'youtube.fetch_failed': 'Nu s-au putut încărca informațiile video',
  'youtube.link_refused':
    'Acest link nu poate fi adăugat\nPoate fi privat, șters sau nepermis în afara YouTube',
  'youtube.playlist_too_long':
    'Lista de redare este prea lungă\nSe pot adăuga cel mult 5.000 de videoclipuri',
  'youtube.playlist_name_unknown': 'Numele listei de redare nu este disponibil, dar o poți adăuga',
  'youtube.playlist_refused_video_added':
    'Lista de redare nu a putut fi încărcată, se adaugă doar acest videoclip',
  'youtube.enter_link_toast': 'Introdu un link YouTube',
  'youtube.tap_to_play': 'APASĂ PENTRU REDARE',
  'youtube.added_to_playlist': 'Adăugat în lista de redare',
  'youtube.search_button': 'Caută',
  'youtube.search_prompt': 'Apasă Enter sau Caută pentru a găsi videoclipuri',
  'youtube.search_prompt_long':
    'Apasă Enter sau Caută pentru a căuta după primele 120 de caractere',
  'youtube.searching': 'Se caută pe YouTube...',
  'youtube.search_no_results': 'Nu s-au găsit videoclipuri',
  'youtube.search_failed': 'Nu s-a putut căuta pe YouTube\nÎncearcă din nou peste câteva momente',
  'youtube.search_limited':
    'Căutarea nu este disponibilă acum\nLipește un link YouTube pentru a-l adăuga',
  'youtube.search_selected': 'Videoclipul selectat este gata de adăugat',
  'youtube.search_results': 'Rezultate ale căutării pe YouTube',
  'youtube.live_sync_warning': 'Fluxurile live sunt dificil de sincronizat cu precizie',

  // ─── Network ─────────────────────────────────────────────────────
  'network.disconnected': 'Deconectat',
  'network.cant_join': 'Camera nu a fost găsită.\nVerifică rețeaua.',
  'network.session_full': 'Camera este plină',
  'network.session_full_detail':
    'Această cameră a atins deja limita de 100 de dispozitive conectate, inclusiv gazda.',
  'network.op_granted': 'Drepturile de administrator au fost acordate',
  'network.op_revoked': 'Drepturile de administrator au fost retrase',
  'network.op_ended_by_login': 'După autentificare, {{name}} nu mai are drepturi de administrator',

  // ─── Toast (dynamic) ────────────────────────────────────────────
  'toast.screensaver_youtube': 'Economizorul de ecran nu este disponibil în timpul redării YouTube',
  'toast.device_disconnected': '{{name}} s-a deconectat',
  'toast.devices_disconnected': 'Dispozitive deconectate: {{count}}',
  'toast.device_conn_error': 'Eroare de conexiune pentru {{name}}',
  'toast.device_kicked': '{{name}} a fost eliminat',
  'toast.physical_device_kicked': '{{name}} a fost eliminat',
  'toast.already_left_room': '{{name}} a ieșit deja din cameră',
  'toast.administrator_already_revoked': 'Drepturile de administrator au fost deja retrase',
  'toast.remote_decode_device_wait':
    'Un dispozitiv nu a putut reda această pistă\nRedarea continuă pe celelalte dispozitive',
  'toast.added_tracks': '{{count}} piste adăugate',
  'toast.tracks_left_out_full': 'Nu s-au adăugat deoarece lista de redare este plină: {{count}}',
  'toast.deleted_tracks': '{{count}} piste șterse',
  'toast.copied_tracks': '{{count}} piste copiate',
  'toast.moved_tracks': '{{count}} piste mutate',
  'toast.preparing': 'Se pregătește: {{name}}',
  'toast.file_save_error': 'Eroare la salvarea fișierului: {{name}}',
  'toast.preparing_next': 'Se pregătește pista următoare... ({{name}})',
  'toast.file_read_error': 'Eroare la citirea fișierului: {{name}}',
  'toast.host_ended_connection': 'Gazda a încheiat conexiunea',
  'toast.host_background_blocked':
    'Dispozitivul gazdă este în fundal\nÎncearcă din nou după ce gazda redeschide aplicația',
  'toast.host_demo_blocked': 'Gazda rulează turul\nÎncearcă din nou după ce se termină',
  'toast.host_unresponsive_chat': 'Mesajul nu a putut fi trimis\nDispozitivul gazdă nu răspunde',
  'toast.host_unresponsive_blocked':
    'Cererea nu a putut fi trimisă\nDispozitivul gazdă nu răspunde',
  'toast.host_audio_stopped':
    'Sunetul este oprit pe dispozitivul gazdă\nRedarea începe când gazda reia sunetul',
  'toast.offline_chat': 'Mesajul nu a putut fi trimis\nVerifică conexiunea la internet',
  'toast.offline_blocked': 'Cererea nu a putut fi trimisă\nVerifică conexiunea la internet',
  'toast.announcement_available': 'Anunț nou\nVerifică panoul de chat',

  // ─── Toast (static) ─────────────────────────────────────────────
  'toast.copy_failed': 'Nu s-a putut copia',
  'toast.email_copied': 'Adresa de e-mail a fost copiată!',
  'toast.settings_sync_enabled': 'Sincronizarea setărilor este activată',
  'toast.settings_sync_admin_required':
    'Sincronizarea setărilor este activată\nDoar pe acest dispozitiv: dezactiveaz-o în Setări',
  'toast.language_load_failed': 'Limba nu a putut fi încărcată\nVerifică conexiunea la internet',
  'toast.virtual_bass_on': 'Basul virtual este activat',
  'toast.virtual_bass_off': 'Basul virtual este dezactivat',
  'toast.virtual_treble_on': 'Înaltele virtuale sunt activate',
  'toast.virtual_treble_off': 'Înaltele virtuale sunt dezactivate',
  'toast.virtual_surround_on': 'Surroundul virtual este activat',
  'toast.virtual_surround_off': 'Surroundul virtual este dezactivat',
  'toast.virtual_effects_off': 'Toate efectele virtuale sunt dezactivate',
  'toast.media_management_required': 'Este necesară permisiunea de gestionare media',
  'toast.playback_control_required': 'Este necesară permisiunea de control al redării',
  'toast.member_management_required': 'Este necesară permisiunea de eliminare a membrilor',
  'toast.chat_notice_required': 'Este necesară permisiunea de publicare a anunțurilor în chat',
  'toast.room_owner_required': 'Doar proprietarul camerei poate modifica asta',
  'toast.media_management_checking':
    'Se verifică permisiunea de gestionare media\nÎncearcă din nou peste câteva momente',
  'toast.playback_control_checking':
    'Se verifică permisiunea de control al redării\nÎncearcă din nou peste câteva momente',
  'toast.member_management_checking':
    'Se verifică permisiunea de eliminare a membrilor\nÎncearcă din nou peste câteva momente',
  'toast.chat_notice_checking':
    'Se verifică permisiunea de publicare a anunțurilor în chat\nÎncearcă din nou peste câteva momente',
  'toast.admin_permission_checking':
    'Se verifică drepturile de administrator\nÎncearcă din nou peste câteva momente',
  'toast.room_owner_checking':
    'Se verifică drepturile proprietarului camerei\nÎncearcă din nou peste câteva momente',
  'toast.host_checking': 'Se verifică drepturile gazdei\nÎncearcă din nou peste câteva momente',
  'toast.system_audio_owner_required':
    'Doar gazda poate partaja sunetul sistemului\nFolosește fila care a deschis camera',
  'toast.host_setting_required': 'Numai gazda poate schimba această setare',
  'toast.no_tracks': 'Nu există piste de redat',
  'toast.add_media_to_play': 'Adaugă conținut media',
  'toast.no_invite_code': 'Nu există încă un cod de invitație',
  'toast.cant_select_file': 'Fișierul nu poate fi selectat',
  'toast.unsupported_files_excluded': 'Fișiere neacceptate omise: {{count}}',
  'toast.oversized_files_excluded': 'Fișiere de peste 200 MB omise: {{count}}',
  'toast.no_supported_audio_files':
    'Nu există fișiere audio compatibile de adăugat\nSelectează un fișier precum mp3, m4a sau wav',
  'toast.folders_not_added': 'Folderele nu pot fi adăugate\nSelectează fișierele din folder',
  'dialog.large_room_file.title': 'Partajarea fișierelor într-o cameră mare',
  'dialog.large_room_file.message':
    'În aceeași rețea sunt mai mult de 8 dispozitive ale participanților, așa că fișierele se trimit printr-un server de pe internet. Poate dura mai mult.\n\nContinui?',
  'dialog.continue': 'Continuă',
  'toast.sync_reset': 'Sincronizarea manuală a fost resetată la 0',
  'toast.stop_sent': 'Cererea de oprire a fost trimisă',
  'toast.hprecision_sync': 'Se pregătește sunetul…',
  'toast.file_ready': 'Fișierul este gata!\nApasă Redare',
  'toast.file_ready_too_large_for_some':
    'Fișierul este gata!\nUnii participanți nu îl pot primi, deoarece depășește 200 MB',
  'toast.many_local_participants':
    'În aceeași rețea sunt peste 8 dispozitive ale participanților\nDe la următorul fișier, fișierele pot ajunge mai târziu la ei',
  'toast.sync_not_in_system_audio':
    'Sincronizarea nu e disponibilă la partajarea sunetului sistemului',
  'toast.sync_not_ready': 'Încă nu este gata\nÎncearcă din nou peste câteva momente',
  'toast.sync_no_media':
    'Nu există conținut media de sincronizat\nSelectează mai întâi ceva de redat',
  'toast.track_unplayable_here':
    'Acest dispozitiv nu poate reda pista curentă\nIntră din nou în cameră pentru a încerca iar',
  'toast.host_ad': 'Se pare că gazda urmărește o reclamă',
  'toast.yt_sync_start': 'Se sincronizează...',
  'toast.yt_rendezvous_start': 'Se sincronizează cu gazda...',
  'toast.yt_rendezvous_done': 'Sincronizare finalizată',
  'toast.yt_rendezvous_host_paused':
    'Redarea gazdei este întreruptă; a fost potrivită doar poziția',
  'toast.yt_rendezvous_no_data':
    'Nu există încă date de redare de la gazdă\nÎncearcă din nou peste câteva momente',
  'toast.yt_rendezvous_timeout': 'Sincronizarea a eșuat\nÎncearcă din nou peste câteva momente',
  'toast.yt_manual_sync_prompt':
    'Tocmai s-a încercat sincronizarea automată\nDacă întârzierea persistă, reglează acum valoarea',
  'toast.playlist_ended': 'Ultimul element media s-a încheiat',
  'toast.connection_closing': 'Conexiune pierdută; setarea nu a fost sincronizată',
  'toast.host_changed_setting': 'Volumul sau efectele audio ale camerei au fost modificate',
  'toast.session_mismatch': 'Transferul fișierului va fi reluat',

  // ─── Transfer ────────────────────────────────────────────────────
  'transfer.demo_loading': 'Se încarcă pista demonstrativă de pe server...',
  'transfer.demo_loaded': 'Pista demonstrativă este gata',
  'transfer.demo_load_fail': 'Încărcarea turului a eșuat\nÎncearcă din nou peste câteva momente',
  'transfer.demo_loading_short': 'Se încarcă pista demonstrativă...',
  'transfer.file_requesting': 'Se solicită fișierul...',
  'transfer.file_sending': 'Se trimite fișierul…',
  'transfer.file_wait': 'Se așteaptă fișierul...\nTe rugăm să aștepți',
  // Remote file sharing (R2-backed transfer)
  'share.remote.uploading': 'Se încarcă fișierul...',
  'share.remote.upload_ready': 'Partajarea la distanță este gata',
  'share.remote.waiting': 'Se așteaptă fișierul de la distanță...',
  'share.remote.downloading': 'Se descarcă fișierul de la distanță...',
  'share.remote.upload_failed': 'Partajarea fișierului la distanță a eșuat: {{msg}}',
  'share.remote.retry_message':
    'Participanții de la distanță nu pot auzi această pistă. Încerci din nou?',
  'share.remote.timeout': 'Timpul pentru partajarea la distanță a expirat',
  'share.remote.too_large': 'Fișier prea mare (maximum 200 MB)',
  'share.remote.network_error': 'Eroare de rețea în timpul partajării la distanță',
  'share.remote.download_network_error':
    'Eroare de rețea în timpul descărcării fișierului\nIntră din nou în cameră pentru a încerca iar',
  'share.remote.rate_limited':
    'Prea multe încărcări pentru partajare la distanță\nÎncearcă din nou peste câteva momente',
  'share.remote.upload_limited':
    'S-a atins limita de încărcare a fișierelor\nAșteaptă cel mult o oră, apoi încearcă din nou',
  'share.remote.quota_reached':
    'Spațiul pentru partajare la distanță este plin\nAșteaptă cel mult o oră, apoi încearcă din nou',
  'share.remote.expired':
    'Linkul fișierului la distanță a expirat\nIntră din nou în cameră pentru a încerca iar',
  'share.remote.unavailable':
    'Partajarea la distanță a eșuat\nÎncearcă din nou peste câteva momente',
  'transfer.preload_fail': 'Pista nu a putut fi încărcată\nTransferul fișierului va fi reluat',
  'transfer.download_finishing': 'Se finalizează descărcarea...',
  'transfer.preparing_next': 'Se pregătește pista următoare...',
  'transfer.preparation_delayed': 'Pregătirea întârzie...\nFișierul este cerut din nou gazdei',
  'transfer.receiving': 'Se primește...',
  'transfer.check_conn_type': 'Se verifică conexiunea...',
  'transfer.preload_pending': 'Se așteaptă preîncărcarea: {{name}}',
  'transfer.preparing_name': 'Se pregătește: {{name}}',
  'transfer.recovery_failed':
    'Descărcarea fișierului a eșuat\nIntră din nou în cameră pentru a încerca iar',
  'transfer.source_unreadable':
    'Fișierul pentru participanți nu poate fi citit\nAdaugă pista din nou',

  // ─── Error ───────────────────────────────────────────────────────
  'error.https_required': 'Este necesar HTTPS: funcționează numai printr-o conexiune securizată',
  'error.browser_update': 'Actualizează browserul la o versiune recentă.',
  'error.load_failed': 'Încărcarea a eșuat: {{msg}}',
  'error.track_unplayable': 'Această pistă nu poate fi redată',
  'error.long_file_format':
    'Acest dispozitiv nu poate reda fișiere lungi în acest format\nFișierele MP3, FLAC, WAV și AAC pot fi redate',
  'error.audio_decode_fail': 'Pista nu a putut fi redată',
  'error.all_tracks_failed': 'Lista de redare nu conține piste care pot fi redate',
  'error.audio_engine_prepare': 'Motorul audio nu a putut fi pregătit',
  'error.session_create_fail': 'Camera nu a putut fi creată',
  'error.network_generic': 'A apărut o eroare de rețea',

  'error.session_handshake_failed':
    'Conectarea la cameră nu a putut fi finalizată. Reîncarcă pagina pe ambele dispozitive și încearcă din nou.',
  'error.host_unreachable':
    'Nu s-a putut face conectarea la dispozitivul gazdă\nÎncearcă altă rețea sau roagă gazda să deschidă aplicația',
  'error.host_disconnected': 'Conexiunea la gazdă s-a întrerupt',
  'error.host_conn_error': 'A apărut o eroare la conectarea cu gazda',
  'error.connect_failed': 'Conectarea a eșuat',
  'error.peer_not_ready': 'Conexiunea dintre dispozitive nu este încă pregătită',
  'error.network_init_failed': 'Inițializarea rețelei a eșuat',
  'error.no_host_id': 'ID-ul gazdei nu a fost găsit',
  'error.peer_unavailable': 'Camera nu a fost găsită\nVerifică din nou codul',
  'error.host_left':
    'Se pare că gazda a părăsit camera\nDacă gazda deschide o cameră nouă, intră cu noul cod',
  'error.host_away': 'Gazda nu este conectată acum\nÎncearcă din nou în curând',
  'error.network_issue': 'Există o problemă de rețea\nVerifică conexiunea la internet',
  'error.signal_server_fail': 'Serverul camerei nu poate fi contactat\nÎncearcă din nou în curând',
  'error.service_maintenance': 'Serviciul este în mentenanță\nÎncearcă din nou în curând',
  'error.server_disconnected': 'Conexiunea la server s-a întrerupt',
  'error.session_id_unavailable': 'ID-ul camerei nu este disponibil\nÎncearcă din nou',
  'error.webrtc_failed': 'Dispozitivele nu s-au putut conecta\nÎncearcă altă rețea sau alt browser',
  'error.browser_unsupported':
    'Acest browser nu poate realiza conexiuni în timp real\nÎncearcă ultima versiune de Chrome sau Safari',
  'error.ssl_required': 'Este necesară o conexiune securizată (HTTPS)',
  'error.room_password_required': 'Această cameră necesită o parolă.',
  'error.room_password_invalid': 'Parola camerei nu corespunde.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Adaugă fișiere locale',
  'dialog.file_drop.message': 'Adaugi {{count}} fișiere?',
  'dialog.file_drop.unsupported_notice': '{{count}} fișiere neacceptate nu vor fi adăugate.',
  'dialog.file_drop.folder_notice': 'Folderele nu vor fi adăugate.',
  'dialog.return_home_title': 'Părăsește camera',
  'dialog.return_home_msg': 'Revii la ecranul de pornire?',
  'dialog.return_home_detail': 'Vei fi deconectat de la camera curentă.',
  'dialog.return_home_host_detail': 'Dacă ieși, camera se va închide și toți vor fi deconectați.',
  'dialog.return_home_uploads': 'Încărcarea pentru {{count}} piste va fi anulată.',
  'dialog.leaving_session': 'Se părăsește camera...',
  'dialog.refreshing_session': 'Se actualizează camera...',
  'dialog.background_resume_title': 'Aplicația a trecut pentru scurt timp în fundal',
  'dialog.audio_recovery_title': 'Sunetul s-a întrerupt neașteptat',
  'dialog.audio_recovery_message':
    'Acest dispozitiv nu redă sunet. Apasă butonul de mai jos pentru a relua sunetul. Camera va rămâne conectată.',
  'dialog.audio_recovery_action': 'Reia sunetul',
  'dialog.background_resume_message':
    'Dacă sincronizarea nu mai este corectă sau sunetul nu pornește, închide complet aplicația și deschide-o din nou.',
  'dialog.background_resume_host_message':
    'Dacă sincronizarea nu mai este corectă sau sunetul nu pornește, pune pe pauză și redă din nou.\nDacă închizi aplicația, camera se va închide și toți vor fi deconectați.',
  'dialog.background_resume_sync_fallback_message':
    'Dacă sincronizarea nu mai este corectă sau sunetul nu pornește, închide complet aplicația și deschide-o din nou.',
  'dialog.got_it': 'Am înțeles',
  'dialog.continue_using': 'Continuă',
  'dialog.leave_session': 'Părăsește',
  'dialog.host_unresponsive_title': 'Niciun răspuns de la dispozitivul gazdă',
  'dialog.host_unresponsive_message':
    'Verifică dacă MUSIXQUARE este deschis pe dispozitivul gazdă.\nPoți să aștepți în continuare sau să părăsești camera.',
  'dialog.offline_message':
    'Verifică conexiunea la internet.\nPoți să aștepți în continuare sau să părăsești camera.',
  'dialog.keep_waiting': 'Așteaptă în continuare',
  'dialog.keep_open_title': 'Ține aplicația deschisă',
  'dialog.keep_open_message':
    'Dacă treci la altă aplicație sau ecranul se stinge, pistele YouTube se pot opri sau pot pierde sincronizarea.\nDacă dispozitivul gazdă trece în fundal, întreaga cameră se poate opri.',
  'dialog.keep_open_message_pro':
    'Dacă treci la altă aplicație sau ecranul se stinge, pistele YouTube se pot opri sau pot pierde sincronizarea.',
  'dialog.sw_update_title': 'Actualizare',
  'dialog.sw_update_msg': 'Este disponibilă o versiune nouă\nReîncarcă pentru actualizare',
  'dialog.sw_update_apply': 'Aplică',
  'dialog.sw_update_apply_msg': 'Este disponibilă o versiune nouă.\nAplicarea reîncarcă pagina.',
  'dialog.sw_update_room_host_msg':
    'Este disponibilă o versiune nouă.\nPentru a o aplica, trebuie să redeschizi camera.',
  'dialog.sw_update_room_guest_msg':
    'Este disponibilă o versiune nouă.\nPentru a o aplica, trebuie să intri din nou în cameră.',
  'dialog.feature_refresh_title': 'Este necesară reîncărcarea',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE a fost actualizat.\nReîncarcă pagina pentru a-l folosi în continuare normal.',
  'dialog.feature_refresh_offline_msg':
    'Există o problemă de rețea.\nVerifică conexiunea la internet.',
  'dialog.feature_refresh_room_host_note': 'După reîncărcare, trebuie să redeschizi camera.',
  'dialog.feature_refresh_room_guest_note': 'După reîncărcare, trebuie să intri din nou în cameră.',
  'dialog.reconnect_ask': 'Vrei să te reconectezi?',
  'dialog.host_lost_msg': 'Gazda a părăsit camera sau conexiunea la internet s-a întrerupt.',
  'dialog.last_message_unconfirmed': 'Este posibil ca ultimul tău mesaj să nu fi fost livrat',
  'dialog.reconnect': 'Reconectează',
  'dialog.go_back': 'Înapoi',
  'dialog.step_next': 'Înainte',
  'dialog.step_back': 'Înapoi',
  'dialog.room_password_title': 'Introdu parola camerei',
  'dialog.room_password_msg': 'Este necesară o parolă pentru a intra în această cameră.',
  'dialog.room_password_retry_msg': 'Parola nu corespunde',
  'dialog.room_password_timeout_msg':
    'Conexiunea a expirat. Introdu din nou parola pentru a reîncerca.',
  'dialog.room_password_placeholder': 'Parolă din 8 cifre',
  'dialog.room_password_rate_limited':
    'Ai introdus parola greșită de prea multe ori\nReîncearcă peste {{count}} minute',
  'dialog.room_password_rate_limited_later':
    'Ai introdus parola greșită de prea multe ori\nReîncearcă puțin mai târziu',
  'dialog.session_lost_msg':
    'Aplicația a intrat în repaus sau a pierdut conexiunea, așa că acest dispozitiv a fost deconectat de la celelalte. Repornește pentru a deschide o cameră nouă.',
  'dialog.session_lost_guest_msg':
    'Aplicația a intrat în repaus sau a pierdut conexiunea, așa că acest dispozitiv a fost deconectat de la celelalte. Repornește pentru a intra din nou în această cameră.',
  'dialog.session_lost_btn': 'Repornește',

  // ─── PRO Rooms ──────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Alege un cont pentru această cameră PRO',
  'pro.activation_account_message': 'Înregistrezi această cameră în contul „{{name}}”?',
  'pro.activation_account_login_message':
    'Autentifică-te în contul în care vrei să înregistrezi această cameră.',
  'pro.activation_account_continue': 'Înregistrează',
  'pro.activation_account_switch': 'Alt cont',
  'pro.activation_account_unavailable':
    'Contul nu a putut fi verificat. Încearcă din nou în curând.',
  'pro.claim_retry_title': 'Încerci din nou linkul PRO?',
  'pro.claim_retry_message':
    'Conexiunea a fost întreruptă. Linkul este păstrat în siguranță pe acest ecran, așa că poți reîncerca.',
  'pro.claim_unavailable_title': 'Acest link nu mai poate fi folosit',
  'pro.claim_login_title': 'Autentifică-te mai întâi',
  'pro.claim_login_button': 'Autentifică-te',
  'pro.claim_login_message':
    'Autentifică-te în contul care va deține această cameră PRO și finalizează setarea pseudonimului. Pe parcurs, linkul este păstrat numai în memoria acestei file.',
  'pro.claim_popup_blocked_message':
    'Browserul a blocat fereastra de autentificare. Permite ferestrele pop-up pentru MUSIXQUARE, apoi încearcă din nou.',
  'pro.claim_existing_account_title': 'Autentifică-te în contul asociat',
  'pro.claim_existing_account_message':
    'Acest link este asociat unui cont MUSIXQUARE care are deja un pseudonim. Alege contul Google specificat pentru acest link.',
  'pro.claim_choose_account_button': 'Alege alt cont',
  'pro.claim_account_capacity_title': 'Acest cont nu mai poate asocia o cameră',
  'pro.claim_account_capacity_message':
    'Fiecare cont poate avea asociată o singură cameră PRO. Deschide din nou acest link cu alt cont, care nu are o cameră PRO.',
  'pro.claim_account_capacity_contact_message':
    'Fiecare cont poate avea asociată o singură cameră PRO. Dacă ai nevoie de ajutor, scrie la contact@musixquare.com.',
  'pro.claim_failed_title': 'Solicitarea nu a putut fi finalizată',
  'pro.claim_failed_message':
    'Din motive de siguranță, acest link nu a fost reîncercat. Dacă ai nevoie de un link nou, scrie la contact@musixquare.com.',
  'pro.new_link_message':
    'Linkul a expirat sau a fost deja folosit. Dacă ai nevoie de un link nou, scrie la contact@musixquare.com.',
  'pro.not_ready_title': 'Această cameră PRO nu este încă pregătită',
  'pro.not_ready_message': 'Proprietarul camerei trebuie mai întâi să o activeze.',
  'pro.suspended_title': 'Această cameră PRO nu este disponibilă',
  'pro.suspended_message':
    'Cere ajutorul proprietarului camerei. Dacă ești proprietarul camerei, scrie la contact@musixquare.com.',
  'pro.suspended_link_message':
    'Acest link nu mai poate fi folosit. Dacă ai nevoie de un link nou, scrie la contact@musixquare.com.',
  'pro.loading': 'Se încarcă camera PRO...',
  'pro.reconnecting': 'Se reconectează...',
  'pro.connecting_server': 'Se conectează la server...',
  'pro.pin_title': 'Introdu parola camerei',
  'pro.pin_message': 'Introdu parola din 8 cifre a acestei camere PRO.',
  'pro.pin_retry_message': 'Parola nu este corectă',
  'pro.pin_owner_login': 'Autentifică-te ca proprietar al camerei',
  'pro.pin_owner_login_other_account': 'Acest cont nu poate intra fără parolă',
  'pro.pin_change_title': 'Schimbă parola camerei',
  'pro.pin_change_message': 'Setează o parolă nouă din 8 cifre.',
  'pro.pin_changed': 'Parola camerei a fost schimbată',
  'pro.pin_enable_title': 'Setează parola camerei',
  'pro.pin_enabled': 'Parola camerei a fost setată',
  'pro.pin_members_title': 'Ce faci cu participanții actuali?',
  'pro.pin_members_keep': 'Păstrează-i pe toți',
  'pro.pin_members_keep_detail':
    'Doar dispozitivele care intră din nou sau pentru prima dată trebuie să introducă parola.',
  'pro.pin_members_reenter': 'Toți intră din nou',
  'pro.pin_members_reenter_detail':
    'Toți vor trebui să intre din nou, inclusiv celelalte dispozitive ale tale. Recomandat ca să elimini dintr-odată persoanele pe care nu le cunoști.',
  'pro.pin_enabled_removed_title': 'Camera are acum parolă',
  'pro.pin_enabled_removed_message':
    'Proprietarul camerei a setat o parolă pentru această cameră. Introdu-o ca să intri din nou.',
  'pro.pin_changed_removed_title': 'Parola camerei s-a schimbat',
  'pro.pin_changed_removed_message':
    'Proprietarul camerei a schimbat parola camerei. Introdu parola nouă ca să intri din nou.',
  'pro.pin_owner_removed_message':
    'A fost setată o parolă nouă pentru cameră de pe alt dispozitiv al tău, așa că și acest dispozitiv a ieșit din cameră. Ca proprietar al camerei, poți intra din nou fără parolă.',
  'pro.removed_title': 'Ai fost eliminat din cameră',
  'pro.removed_message':
    'Proprietarul camerei sau un administrator te-a eliminat din această cameră.',
  'pro.device_removed_message':
    'Un alt dispozitiv conectat la contul tău a deconectat acest dispozitiv de la cameră.',
  'pro.owner_only': 'Numai proprietarul camerei poate face acest lucru',
  'pro.transfer_done_title': 'Acum ești proprietarul acestei camere',
  'pro.transfer_done_message':
    'Parola camerei este dezactivată, așa că oricine are codul de invitație poate intra. Dacă ai nevoie, setează o parolă a camerei în fila Conectare.',
  'pro.connect_failed': 'Conectarea la camera PRO a eșuat',
  'pro.maintenance_notice': 'Serviciul este în mentenanță',
  'pro.track_load_failed': 'Pista nu a putut fi încărcată',
  'pro.room_full': 'Această cameră PRO este plină',
  'pro.room_full_detail':
    'Poate avea cel mult 100 de dispozitive, inclusiv pe cel al proprietarului\nUn loc este mereu rezervat pentru proprietar',
  'pro.join_rate_limited': 'Prea multe încercări de intrare\nReîncearcă peste {{count}} minute',
  'pro.join_rate_limited_later': 'Prea multe încercări de intrare\nReîncearcă puțin mai târziu',
  'pro.active_tab_title': 'Mai există o conexiune anterioară',
  'pro.active_tab_message':
    'Dacă vei continua aici, conexiunea anterioară va fi închisă. Se vor încheia și încărcările și partajarea sunetului sistemului de acolo.',
  'pro.active_tab_replaced': 'Această cameră PRO este deja deschisă în altă filă',
  'pro.use_this_tab': 'Continuă aici',
  'pro.upload.retry_unavailable': 'Încărcarea nu mai poate fi finalizată. Începe o încărcare nouă.',
  'pro.upload.failed_retryable': 'Încărcarea nu a putut fi finalizată. Încearcă din nou.',
  'pro.upload.maintenance': 'Serviciul este în mentenanță. Reîncearcă puțin mai târziu.',
  'pro.upload.empty_file': 'Nu se poate încărca un fișier gol.',
  'pro.upload.file_too_large': 'Limita de 200 MB per fișier este depășită.',
  'pro.upload.quota_exceeded':
    'Această cameră PRO nu are suficient spațiu. Șterge câteva piste, apoi încearcă din nou.',
  'pro.upload.playlist_full':
    'Lista de redare este plină. Șterge câteva piste, apoi încearcă din nou.',
  'pro.upload.room_capacity':
    'Această cameră PRO nu mai poate primi alte piste. Șterge câteva piste, apoi încearcă din nou.',
  'pro.upload.room_state_limit':
    'Această cameră PRO nu poate primi alte modificări deocamdată. Reîncearcă puțin mai târziu.',
  'pro.upload.pending_limit':
    'În această cameră PRO sunt prea multe încărcări nefinalizate. Reîncearcă puțin mai târziu.',
  'pro.upload.playlist_switched':
    'O altă listă de redare a devenit activă înainte ca încărcarea să se termine. Începe o încărcare nouă.',
  'pro.upload.permission_required': 'Este necesară permisiunea de gestionare media.',
  'pro.upload.confirming': 'Se finalizează încărcarea {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Se încarcă pistele {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Unele piste nu au putut fi încărcate',
  'pro.upload.all_failed_title': 'Încărcarea a eșuat',
  'pro.upload.batch_failed_message': 'Piste neîncărcate: {{failed}} din {{total}} solicitate.',
  'pro.upload.cancel_file': 'Anulează încărcarea fișierului {{name}}',
  'pro.upload.confirming_file': 'Se finalizează încărcarea fișierului {{name}}',
  'pro.downloading': 'Se încarcă fișierul...',
  'pro.playlist_changing': 'Se actualizează lista de redare...',
  'pro.quota_exceeded': 'Această cameră PRO a atins limita de stocare de 1 GB',
  'pro.file_too_large': 'Acest fișier depășește limita de 200 MB per fișier',
  'pro.room_state_limit':
    'Această cameră PRO nu poate primi alte modificări deocamdată\nReîncearcă puțin mai târziu',

  // ─── HTML Blocks (used with data-i18n-html) ────────────────────
  'help.install_app_html':
    'Îți place MUSIXQUARE? Îl poți instala ca aplicație.<ul class="help-list"><li><strong>iOS:</strong> Partajare → Adaugă pe ecranul principal</li><li><strong>Android:</strong> Meniu → Instalează aplicația</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Pictograma de instalare din bara de adrese</li><li><strong>macOS (Safari):</strong> Partajare → Adaugă în Dock</li></ul>',
  'help.local_recommended_html':
    'Partajarea sunetului este cea mai stabilă în aceeași rețea.<ul class="help-list"><li>Participanții de la distanță pot folosi aceleași funcții, dar fiecare fișier poate avea cel mult 200 MB, iar partajarea sunetului sistemului se încheie automat după 2 ore.</li><li>Participanții de la distanță se conectează prin internet, astfel încât sunetul poate întârzia sau poate să nu ajungă, în funcție de starea rețelei.</li><li>Un VPN sau o rețea restricționată poate destabiliza conexiunea.</li></ul>',
  'setup.how_to_connect_html':
    'Introdu <strong>codul din 6 cifre</strong> primit de la gazdă pentru a te conecta.<ul class="help-list"><li><strong>Gazdă:</strong> „Creează o cameră” → verifică codul</li><li><strong>Participant:</strong> „Intră într-o cameră” → introdu codul</li><li>Se pot conecta până la <strong>100 de dispozitive, inclusiv gazda</strong>.</li></ul>',
  'player.play_speakers_html':
    'Fiecare participant selectează un <strong>rol</strong>.<ul class="help-list"><li><strong>Centru:</strong> sunetul din stânga și din dreapta împreună (implicit)</li><li><strong>Stânga:</strong> doar sunetul din stânga</li><li><strong>Dreapta:</strong> doar sunetul din dreapta</li><li><strong>Bas:</strong> doar sunetele joase</li></ul>Poți schimba oricând rolurile din <strong>Setări</strong>.',
  'player.play_media_action_html':
    'Gazda sau proprietarul camerei și administratorii cu permisiunea „Gestionează conținutul media” pot alege conținutul media.<ul class="help-list"><li><strong>Încarcă fișier local:</strong> alege fișiere muzicale de pe dispozitiv. Se sincronizează precis.</li><li><strong>YouTube:</strong> alege un videoclip sau o listă de redare. Separarea sunetului din stânga și din dreapta și efectele audio nu sunt disponibile.</li><li><strong>Sunetul sistemului:</strong> doar pentru gazdă sau proprietarul camerei, pe un computer, într-un browser bazat pe Chromium. Se pot conecta până la 4 dispozitive, inclusiv cel care partajează.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Ai introdus codul, dar nu te poți conecta:</strong> verifică-l și încearcă din nou în curând. Rețelele companiilor, școlilor sau rețelele VPN pot restricționa conexiunea.</li><li><strong>Conexiune instabilă:</strong> participanții locali ar trebui să stea mai aproape de router, iar cei de la distanță să folosească o conexiune stabilă la internet.</li><li><strong>Nu se aude nimic:</strong> mărește volumul pe dispozitiv și în aplicație. Pe iPhone, dezactivează și modul silențios.</li><li><strong>Dispozitivele nu sunt sincronizate:</strong> apasă „Sincron”. Dacă un dispozitiv este încă în urmă sau în avans, reglează-i valoarea în fereastra care se deschide.</li><li><strong>Alte probleme:</strong> verifică starea rețelei și repornește aplicația pe toate dispozitivele. Vezi pe <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">pagina de stare</a> dacă serviciul funcționează. Dacă ai întrebări, consultă <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> sau contactează-ne la adresa de e-mail din partea de jos.</li></ul>',
  'chat.peer_connected': '{{name}} a intrat',
  'chat.peers_connected': 'Persoane care au intrat: {{count}}',
  'chat.tracks_added': '{{name}} a adăugat {{count}} piste',
  'chat.track_added_named': '{{name}} a adăugat o pistă: {{title}}',
  'chat.tracks_added_named': '{{name}} a adăugat {{count}} piste, inclusiv {{title}}',
  'chat.peer_disconnected': '{{name}} a ieșit',
  'chat.peer_renamed': '{{old}} și-a schimbat pseudonimul în {{name}}',
  'chat.peers_disconnected': 'Persoane care au ieșit: {{count}}',
  'chat.participant_connection_unstable_recovering':
    'Conexiunea lui {{name}} este instabilă. Se încearcă restabilirea.',
  'chat.empty_html': 'Nu există încă mesaje.<br>Trimite primul mesaj!',
  'chat.msg_truncated': 'Mesaj limitat la {{max}} de caractere',
  'chat.limit_remaining': 'Caractere rămase: {{count}}',
  'chat.limit_reached': 'Mesajul a atins lungimea maximă',
  'chat.scroll_to_bottom': 'Derulează până jos',
  'setup.invite_share_desc_html':
    'Conectează wireless mai multe dispozitive<br>pentru a crea un sistem audio impresionant.<br>Folosește un cod de invitație din 6 cifre.',
  'setup.play_together_desc_html':
    'Când gazda redă conținut media,<br>toate dispozitivele conectate îl redau sincronizat.<br>Apasă butonul de sincronizare pentru aliniere.',
  'setup.spatial_audio_desc_html':
    'Setează rolul fiecărui dispozitiv.<br>Redă separat sunetul din stânga și din dreapta<br>și simte basul profund al wooferului.',
  'setup.advanced_audio_desc_html':
    'Aplică setările gazdei în întregul sistem<br>cu reverberație, EQ, efecte virtuale<br>și multe altele.',
  'youtube.enter_link_desc_html': 'Videoclipurile și listele de redare private nu pot fi redate.',

  // ─── System Audio Sharing ─────────────────────────────────────
  'system_audio.button': 'Sunetul sistemului',
  'system_audio.button_preparing': 'Se pregătește partajarea...',
  'system_audio.host_tab_only_tip': 'Doar din fila care a deschis camera',
  'system_audio.sharing': 'Se partajează sunetul sistemului',
  'system_audio.receiving': 'Se primește sunetul sistemului',
  'system_audio.owner_active': '{{name}} partajează sunetul sistemului',
  'system_audio.host_active': 'Gazda partajează sunetul sistemului',
  'system_audio.owner_preparing': '{{name}} pregătește partajarea sunetului sistemului',
  'system_audio.pro_preparing': 'Se pregătește partajarea sunetului sistemului',
  'system_audio.pro_releasing':
    'Ultima ta partajare încă se încheie\nÎncearcă din nou peste câteva momente',
  'system_audio.pro_publish_failed': 'Partajarea sunetului sistemului nu a putut fi pornită',
  'system_audio.connection_unstable':
    'Conexiunea lui {{name}} pentru sunetul sistemului este instabilă\nSe încearcă reconectarea',
  'system_audio.capture_denied': 'Partajarea sunetului a fost anulată',
  'system_audio.no_audio_track':
    'Sunetul nu era activat în fereastra de partajare\nActivează-l și încearcă din nou',
  'system_audio.no_audio_window':
    'Nu s-a putut prelua sunetul din acea fereastră\nAlege o filă de browser sau tot ecranul',
  'system_audio.stop': 'Oprește partajarea',
  'system_audio.stop_compact': 'Oprește',
  'system_audio.started':
    'Sunetul sistemului poate avea o mică latență\nRedu cât mai mult volumul acestui computer',
  'system_audio.stopped': 'Partajarea sunetului sistemului s-a încheiat\nSe reia lista de redare',
  'system_audio.ended': 'Partajarea sunetului sistemului s-a încheiat',
  'system_audio.host_channel_locked':
    'Rolurile nu pot fi schimbate în timpul partajării sunetului sistemului',
  'system_audio.effects_guest_only':
    'Sunetul sistemului este activ\nEfectele sonore se aplică numai dispozitivelor participanților',
  'system_audio.volume_guest_only':
    'Sunetul sistemului este activ\nVolumul aplicației se aplică numai dispozitivelor participanților',
  'system_audio.desktop_only':
    'Disponibil numai pe computere care folosesc un browser bazat pe Chromium (Chrome, Edge etc.)',
  'system_audio.desktop_only_tip':
    'Disponibil numai pe computere care folosesc un browser bazat pe Chromium',
  'system_audio.receive_failed':
    'Sunetul sistemului nu a putut fi primit\nCere gazdei să pornească din nou partajarea',
  'system_audio.listener_unreached':
    'Unele dispozitive nu primesc sunetul sistemului\nOprește partajarea și pornește-o din nou',
  'system_audio.remote_receive_limit':
    'Recepția sunetului sistemului s-a încheiat după 2 ore\nIntră din nou în cameră pentru a continua ascultarea',
  'system_audio.device_limit':
    'Sunetul sistemului acceptă până la {{count}} dispozitive\nAceastă limită include dispozitivul de față',
  'system_audio.device_limit_stopped':
    'Partajarea sunetului sistemului s-a oprit\nSunt conectate mai mult de {{count}} dispozitive',
  'system_audio.duration_limit_stopped':
    'Partajarea sunetului sistemului s-a încheiat automat\ndupă 2 ore',
  'system_audio.duration_limit_soon':
    'Partajarea sunetului sistemului se va încheia automat\nîn 5 minute',
  'system_audio.connection_lost_stopped':
    'Conexiunea s-a pierdut, iar partajarea sunetului sistemului s-a încheiat\nPornește din nou partajarea pentru a continua',
  'system_audio.owner_only_stopped':
    'Partajarea sunetului sistemului s-a încheiat\nDoar proprietarul camerei îl poate partaja',

  // ─── Legal ────────────────────────────────────────────────────────
  'legal.title': 'Informații despre serviciu',
  'legal.content_html':
    '<strong>Politica de confidențialitate</strong><br><span data-legal-standard-storage>În aceeași rețea, cea mai mare parte a conținutului sesiunii este transmisă direct între dispozitive. Serverul de semnalizare procesează temporar numai datele necesare funcționării camerei, autentificării și reconectării; unele date din sesiuni la distanță sau de mari dimensiuni sunt transmise prin Cloudflare. Fișierele la distanță sunt păstrate cel mult 24 de ore în spațiul privat Cloudflare; numai participanții camerei primesc acces temporar pentru descărcare. MUSIXQUARE accesează, analizează sau păstrează date numai pentru a furniza, opera și securiza serviciul.</span><span data-legal-pro-storage>Camerele PRO stochează în Cloudflare datele despre sesiune, membri, lista de redare, redare și încărcări necesare funcționării. Fișierele originale din lista de redare rămân în spațiul privat Cloudflare; numai participanții camerei le pot descărca prin adrese URL cu durată scurtă de valabilitate. Fișierele sunt șterse când un administrator al camerei le elimină din lista de redare sau când operatorul șterge datele camerei. MUSIXQUARE accesează, analizează sau păstrează date numai pentru a furniza, opera și securiza serviciul.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Află mai multe</a><br><br><strong>Notificare privind drepturile de autor</strong><br>Conținutul partajat prin MUSIXQUARE aparține titularilor drepturilor respective. Partajarea sunetului sistemului și partajarea fișierelor sunt destinate uzului personal. Utilizatorii răspund pentru distribuirea neautorizată sau transmiterea publică a conținutului protejat prin drepturi de autor. Partajarea YouTube folosește metoda oficială de redare, iar vizualizările și gestionarea drepturilor respectă politicile serviciului și setările titularilor de drepturi. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Află mai multe</a><br><br><strong>Declinarea răspunderii</strong><br>MUSIXQUARE este oferit gratuit. Unele funcții depind de servicii externe precum YouTube sau Cloudflare, astfel încât pot apărea limitări temporare dacă acestea se schimbă sau devin indisponibile. Calitatea sincronizării audio în timp real și a partajării la distanță poate varia semnificativ în funcție de rețea, politica browserului și performanța dispozitivului. Se pot aplica tarife pentru date mobile când nu folosești Wi-Fi. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Află mai multe</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Despre</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Stare</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Istoric</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Design</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Traducere</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default ro;

export const pluralMessages = {
  'toast.unsupported_files_excluded': { one: 'Fișier neacceptat omis: {{count}}' },
  'connect.device_list': {
    one: '{{count}} dispozitiv conectat',
    other: '{{count}} de dispozitive conectate',
  },
  'connect.administrator_list': {
    one: '{{count}} administrator',
    other: '{{count}} de administratori',
  },
  'demo.session_body_connected': {
    one: 'În acest moment este conectat {{count}} dispozitiv.\nSetează un rol pentru acest dispozitiv.',
    other:
      'În acest moment sunt conectate {{count}} de dispozitive.\nSetează un rol pentru fiecare.',
  },
  'chat.cmd_slowmode_on': {
    one: 'Mod lent: {{sec}} secundă între mesaje',
    other: 'Mod lent: {{sec}} de secunde între mesaje',
  },
  'chat.cmd_slowmode_wait': {
    one: 'Așteaptă {{sec}} secundă înainte de a trimite',
    other: 'Așteaptă {{sec}} de secunde înainte de a trimite',
  },
  'chat.tracks_added': {
    one: '{{name}} a adăugat {{count}} pistă',
    other: '{{name}} a adăugat {{count}} de piste',
  },
  'chat.tracks_added_named': {
    one: '{{name}} a adăugat {{count}} pistă, inclusiv {{title}}',
    other: '{{name}} a adăugat {{count}} de piste, inclusiv {{title}}',
  },
  'toast.added_tracks': {
    one: '{{count}} pistă adăugată',
    other: '{{count}} de piste adăugate',
  },
  'toast.deleted_tracks': {
    one: '{{count}} pistă ștearsă',
    other: '{{count}} de piste șterse',
  },
  'playlist.slot_tracks': { one: '{{count}} pistă', other: '{{count}} de piste' },
  'playlist.move_title': { one: 'Mută {{count}} pistă', other: 'Mută {{count}} de piste' },
  'toast.copied_tracks': { one: '{{count}} pistă copiată', other: '{{count}} de piste copiate' },
  'toast.moved_tracks': { one: '{{count}} pistă mutată', other: '{{count}} de piste mutate' },
  'dialog.file_drop.message': {
    one: 'Adaugi {{count}} fișier?',
    other: 'Adaugi {{count}} de fișiere?',
  },
  'dialog.file_drop.unsupported_notice': {
    one: '{{count}} fișier neacceptat nu va fi adăugat.',
    other: '{{count}} de fișiere neacceptate nu vor fi adăugate.',
  },
  'dialog.return_home_uploads': {
    one: 'Încărcarea pentru {{count}} pistă va fi anulată.',
    other: 'Încărcarea pentru {{count}} de piste va fi anulată.',
  },
  'pro.join_rate_limited': {
    one: 'Prea multe încercări de intrare\nReîncearcă peste {{count}} minut',
    other: 'Prea multe încercări de intrare\nReîncearcă peste {{count}} de minute',
  },
  'dialog.room_password_rate_limited': {
    one: 'Ai introdus parola greșită de prea multe ori\nReîncearcă peste {{count}} minut',
    other: 'Ai introdus parola greșită de prea multe ori\nReîncearcă peste {{count}} de minute',
  },
} satisfies LocalePluralMessages;
