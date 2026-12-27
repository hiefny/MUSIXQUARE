/**
 * MUSIXQUARE — Magyar fordítás
 *
 * A ko.ts fájlban meghatározott összes kulcsot tartalmaznia kell.
 * A teljességet a TypeScript a Record<I18nKey, string> típussal ellenőrzi.
 */

import type { I18nKey } from './ko.ts';

const hu: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Alakítsd a telefonokat, táblagépeket és számítógépeket egyetlen szinkronizált vezeték nélküli hangrendszerré. Játssz le együtt zenét, YouTube-videókat és rendszerhangot közvetlenül a böngészőben, telepítés nélkül.',
  'app.start_failed': 'Az alkalmazást nem sikerült elindítani',
  'app.start_failed_hint': 'Ellenőrizd az internetkapcsolatot, majd próbáld újra.',
  'app.javascript_title': 'Engedélyezd a JavaScriptet',
  'app.javascript_required':
    'A MUSIXQUARE használatához JavaScript szükséges. Engedélyezd a JavaScriptet a böngésző beállításaiban, majd próbáld újra.',

  // ─── General ─────────────────────────────────────────────────────
  'common.ok': 'OK',
  'common.cancel': 'Mégse',
  'common.delete': 'Törlés',
  'common.close': 'Bezárás',
  'common.skip_to_content': 'Ugrás a tartalomhoz',
  'common.skip_to_chat': 'Ugrás a csevegéshez',
  'common.skip_to_settings': 'Ugrás az Opciókhoz',
  'common.reset': 'Visszaállítás',
  'common.clear_input': 'Beírt szöveg törlése',
  'common.refresh': 'Frissítés',
  'common.retry': 'Újra',
  'common.later': 'Később',
  'common.next': 'Tovább',
  'common.start': 'Indítás',
  'common.info': 'Információ',
  'common.stay': 'Maradok',
  'common.leave': 'Kilépés',
  'common.stop': 'Leállítás',
  'common.pause': 'Szünet',
  'setup.carousel_pause': 'Automatikus diaváltás szüneteltetése',
  'setup.carousel_dot_aria': '{{current}}. dia ({{total}} közül)',
  'common.message': 'Üzenet',
  'common.mix': 'Keverés',
  'common.wait': 'Pillanat...',
  'common.guest': 'Résztvevő',
  'common.help': 'Súgó',
  'common.increase': 'Növelés',
  'common.decrease': 'Csökkentés',
  'common.done': 'Kész',
  'common.sync': 'Szinkronizálás',
  'common.on': 'Be',
  'common.off': 'Ki',

  'screensaver.back': 'Vissza a MUSIXQUARE-hez',
  'screensaver.turn_on': 'Képernyőkímélő bekapcsolása',
  'screensaver.name': 'Képernyőkímélő',

  // ─── Account ─────────────────────────────────────────────────────
  'account.login_title': 'Bejelentkezés',
  'account.login_cancelled': 'Bejelentkezés megszakítva',
  'account.login_failed': 'Nem sikerült bejelentkezni\nPróbáld újra',
  'account.login_popup_blocked':
    'A böngésző letiltotta a bejelentkezési ablakot\nEngedélyezd az előugró ablakokat, majd próbáld újra',
  'account.session_ended': 'A bejelentkezésed lejárt\nJelentkezz be újra',
  'account.welcome_back': 'Üdv újra,\n{{name}}',
  'account.login_message':
    'Jelentkezz be Google-fiókkal, hogy minden szobában megtartsd a becenevedet. Bejelentkezés nélkül is folytathatod.',
  'account.login_message_nickname': 'A beceneved módosításához jelentkezz be Google-fiókkal.',
  'account.google_continue': 'Folytatás Google-lal',
  'account.terms': 'Feltételek',
  'account.privacy': 'Adatvédelem',
  'account.unavailable': 'A bejelentkezés átmenetileg nem érhető el. Nélküle is folytathatod.',
  'account.still_unavailable': 'A bejelentkezés még mindig nem érhető el\nPróbáld újra később',
  'account.account_title': 'Fiók',
  'account.stats_sessions_label': 'Meglátogatott szobák',
  'account.stats_listening_label': 'Hallgatási idő',
  'account.stats_tracks_label': 'Lejátszott média',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} mp',
  'account.stats_minutes_value': '{{minutes}} perc',
  'account.stats_hours_minutes_value': '{{hours}} óra {{minutes}} perc',
  'account.change_nickname': 'Becenév módosítása',
  'account.logout': 'Kijelentkezés',
  'account.delete_account': 'Fiók törlése',
  'account.nickname_title': 'Válassz becenevet',
  'account.nickname_message': 'Válaszd ki a MUSIXQUARE-ben használt becenevedet.',
  'account.nickname_placeholder': 'Becenév',
  'account.nickname_hint': 'Legfeljebb 12 karaktert használj',
  'account.nickname_required': 'Adj meg egy becenevet',
  'account.nickname_whitespace': 'A becenév nem tartalmazhat szóközt vagy láthatatlan karaktert',
  'account.nickname_taken': 'Ez a becenév már használatban van',
  'account.nickname_saved': 'A becenév erre változott: {{name}}',
  'account.action_failed': 'Nem sikerült frissíteni a fiókot\nPróbáld újra',
  'account.logout_failed': 'Nem sikerült kijelentkezni\nPróbáld újra',
  'account.delete_confirm_title': 'Törlöd a fiókot?',
  'account.delete_confirm_message':
    'A becenév, a bejelentkezési munkamenetek, a hallgatási statisztikák és a fiókhoz kapcsolódó szobajogosultságok törlődnek. Ha van saját PRO-szobád, az azonnal bezárul mindenki számára, és te magad nem tudod újra megnyitni. A szobában megosztott tartalomra az adott szoba megőrzési szabályzata vonatkozik.',
  'account.deleting': 'A fiók törlése folyamatban van',
  'account.delete_pending':
    'A fiók törlése folyamatban van\nA PRO-jogosultságokat biztonságosan eltávolítjuk, a törlés pedig automatikusan befejeződik',
  'account.deleted': 'A fiókod törölve lett',
  'account.delete_failed':
    'Nem sikerült megerősíteni, hogy a fiók törlődött-e\nHamarosan nyisd meg újra a fiókablakot, és ellenőrizd',
  'common.previous': 'Előző dia',
  'common.next_desc': 'Következő dia',
  'common.volume_percent': 'Hangerő: {{val}}%',
  'common.youtube_device_volume': 'A YouTube hangerejét az eszköz hangerőgombjaival állítsd be',
  'common.muted': 'Némítva',
  'common.original': 'Eredeti',
  'common.left': 'Bal',
  'common.right': 'Jobb',
  'common.woofer': 'Mélynyomó',
  'common.revoke': 'Visszavonás',
  'common.system': 'Rendszer',
  'common.unknown': 'Ismeretlen',
  'common.youtube_video': 'YouTube-videó',
  'common.peer': 'Résztvevő',

  // ─── Navigation ──────────────────────────────────────────────────
  'nav.home': 'Kezdőlap',
  'nav.home_new_chat': 'Kezdőlap, új üzenetek a csevegésben',
  'nav.playlist': 'Lejátszási lista',
  'nav.settings': 'Opciók',
  'nav.help': 'Súgó',
  'nav.connect': 'Kapcsolat',
  'nav.main_menu': 'Főmenü',
  'nav.playlist_compact': 'Lista',
  'nav.connect_compact': 'Kapcsolat',
  'nav.settings_compact': 'Opciók',
  'nav.go_home': 'Ugrás a kezdőlapra',

  // ─── Player ──────────────────────────────────────────────────────
  'player.no_media': 'Nem szól semmi',
  'player.select_file_hint': 'Válassz fájlt, vagy ellenőrizd a lejátszási listát',
  'player.wait_for_media_hint': 'Az elindított média szinkronban szól majd',
  'player.visualizer': 'Hangmegjelenítő',
  'player.seek': 'Lejátszási pozíció',
  'player.seek_unavailable_system_audio':
    'Rendszerhang megosztása közben nem módosítható a lejátszási pozíció',
  'player.live': 'Élő',
  'player.go_live': 'Ugrás az élő közvetítéshez',
  'player.volume': 'Hangerő',
  'player.toggle_mute': 'Némítás',
  'player.fullscreen': 'Teljes képernyő',
  'player.prev_track': 'Előző szám',
  'player.next_track': 'Következő szám',
  'player.play_aria': 'Lejátszás',
  'player.repeat_off_aria': 'Ismétlés kikapcsolva',
  'player.repeat_all_aria': 'Az összes szám ismétlése',
  'player.repeat_one_aria': 'Az aktuális szám ismétlése',
  'player.syncing_aria': 'Szinkronizálás',
  'player.playback_control_required_tip': 'Lejátszásvezérlési jogosultság szükséges',
  'player.media_management_required_tip': 'Médiakezelési jogosultság szükséges',
  'player.not_ready_tip': 'Még nincs kész',
  'player.track_unplayable_tip': 'Ez a szám nem játszható le',
  'player.volume_locked_tip':
    'Kapcsold ki a beállítások szinkronizálását, ha csak ezt az eszközt módosítanád',
  'player.playback_control_checking_tip': 'Lejátszásvezérlési jogosultság ellenőrzése folyamatban',
  'player.media_management_checking_tip': 'Médiakezelési jogosultság ellenőrzése folyamatban',
  'player.admin_permission_checking_tip': 'Adminisztrátori jogosultság ellenőrzése folyamatban',
  'player.shuffle_mode': 'Véletlenszerű lejátszás',
  'player.sync_compact': 'Szinkron',
  'player.sync_aria': 'Szinkronizálás',
  'player.syncing_compact': 'Szink…',
  'player.play_media': 'Média lejátszása',
  'player.play_media_compact': 'Média',
  'player.play_media_action': 'Média lejátszása',
  'player.add_media': 'Média hozzáadása',
  'player.play_start': 'Hozzáadás a listához',
  'player.select_media': 'Válaszd ki a lejátszandó médiát',
  'player.play_together': 'Szinkronizált lejátszás',
  'player.play_speakers': 'Használat hangszóróként',
  'player.auto_sync_label': 'Automatikus (ms)',
  'player.manual_sync_label': 'Kézi szinkronizálás (ms)',
  'player.manual_sync_hint':
    'Ha ennek az eszköznek a hangja késik, nyomd meg a + gombot, ha siet, a - gombot',

  // ─── Playlist ────────────────────────────────────────────────────
  'playlist.jump_to_current': 'Ugrás az aktuális számhoz',
  'playlist.item_tracks_aria': '{{title}} számai',
  'playlist.reorder_handle': '{{title}} átrendezése, {{position}}. hely',
  'playlist.move_up': 'Mozgatás felfelé',
  'playlist.move_down': 'Mozgatás lefelé',
  'playlist.reorder_position': '{{title}}, {{position}}. hely, összesen {{total}}',
  'playlist.reorder_lifted':
    'Felemelve. {{title}}, {{position}}. hely, összesen {{total}}. Mozgasd a nyílbillentyűkkel vagy a Mozgatás felfelé és a Mozgatás lefelé gombbal, majd a fogantyú újbóli megnyomásával tedd le.',
  'playlist.reorder_dropped': 'Letéve. {{title}}, {{position}}. hely, összesen {{total}}',
  'playlist.reorder_cancelled':
    'Az átrendezés megszakítva. {{title}}, {{position}}. hely, összesen {{total}}',
  'playlist.reorder_failed': 'Nem sikerült áthelyezni a számot',
  'playlist.repeat_all': 'Az összes szám ismétlése bekapcsolva',
  'playlist.repeat_one': 'Az aktuális szám ismétlése bekapcsolva',
  'playlist.repeat_off': 'Ismétlés kikapcsolva',
  'playlist.shuffle_on': 'Véletlenszerű lejátszás bekapcsolva',
  'playlist.shuffle_off': 'Véletlenszerű lejátszás kikapcsolva',
  'playlist.empty_hint': 'Még nincs média',
  'playlist.loading_info': 'A szám adatainak betöltése...',
  'playlist.sub_load_failed':
    'Nem sikerült betölteni a videó adatait. Nyomd meg az újrapróbáláshoz',
  'playlist.select_track': '{{title}} kijelölése',
  'playlist.select_mode_hint': 'Ennek a számnak a kijelölése és váltás kijelölési módba',
  'playlist.deselect_all': 'Összes kijelölés megszüntetése',
  'playlist.select_all': 'Összes kijelölése',
  'playlist.selected_count': '{{count}} kijelölve',
  'playlist.slots_title': 'Több lejátszási lista',
  'playlist.slots_subtitle':
    'Több lejátszási listát is használhatsz, így gyorsan válthatsz a számcsoportok között.',
  'playlist.slot_tracks': '{{count}} szám',
  'playlist.move_title': '{{count}} szám áthelyezése',
  'playlist.copy_action': 'Másolás',
  'playlist.move_action': 'Áthelyezés',
  'playlist.video_fallback': 'Betöltés...',
  'playlist.track_fallback': '{{idx}}. szám',
  'playlist.video_number': '{{idx}}. videó',
  'playlist.deferred_load_hint': 'A teljes számlista betöltéséhez indítsd el a lejátszást',
  'playlist.host_answer_pending':
    'Várakozás a házigazda eszközének válaszára\nA kérésed később is érvénybe léphet',
  'playlist.queue_full': 'A lejátszási lista megtelt',
  'playlist.mutation_retry': 'A lejátszási lista megváltozott\nPróbáld újra',
  'transfer.host_busy': 'A házigazda másik fájlt dolgoz fel\nPróbáld újra hamarosan',

  // ─── Role ────────────────────────────────────────────────────────
  'role.center_placement': 'Helyezd az eszközt középre',
  'role.left_placement': 'Helyezd az eszközt balra',
  'role.right_placement': 'Helyezd az eszközt jobbra',
  'role.subwoofer_placement': 'Helyezd oda az eszközt, ahol jól terjednek a mély hangok',

  // ─── Settings ────────────────────────────────────────────────────
  'settings.theme': 'Téma',
  'settings.ui_sounds': 'Felületi hangok',
  'settings.sync_settings': 'Beállítások szinkronizálása',
  'settings.sync_settings_desc':
    'Azokon az eszközökön, amelyeken ez be van kapcsolva, a hangerő és a hangeffektusok szinkronban maradnak.',
  'settings.audio_locked_desc':
    'Kapcsold ki a beállítások szinkronizálását, ha csak ezt az eszközt módosítanád.',
  'settings.audio_lock_checking_desc': 'Adminisztrátori jogosultság ellenőrzése folyamatban.',
  'settings.virtual_effects_title': 'Virtuális effektusok',
  'settings.virtual_effects_desc':
    'Szintetizált effektusokat alkalmaz a hangra. Erős torzítást okozhatnak.',
  'settings.virtual_effect_bass': 'Mélyhang',
  'settings.virtual_effect_treble': 'Magashang',
  'settings.virtual_effect_surround': 'Térhangzás',
  'settings.language_desc': 'Válassz nyelvet, vagy használd a rendszer nyelvét.',
  'settings.theme_desc': 'Válassz világos vagy sötét témát.',
  'player.visualizer_mode_hint': 'Válaszd ki a hang megjelenítési módját.',
  'player.visualizer_help':
    'A kezdőlapon a hangmegjelenítőt megnyomva válthatsz a kör és a spektrum között.',
  'settings.ui_sounds_desc':
    'Kapcsold be vagy ki az értesítések, belépések, kilépések és érintések hangját.',
  'settings.reverb_desc': 'Állítsd be a hang zengetését és rezonanciáját.',
  'settings.eq_desc': 'Állítsd be a hangszínt a hangerővel együtt.',
  'settings.surround_desc': 'Növeli a csatornák elkülönítését a térhatásúbb hangzásért.',
  'settings.bass_desc': 'Mély frekvenciákat szintetizál az erőteljesebb hatásért.',
  'settings.exciter_desc': 'Nagyon magas frekvenciákat hoz létre a tisztább hangzásért.',
  'settings.role_center_desc': 'Ez az eszköz középső hangszóróként működik.\nHelyezd középre.',
  'settings.role_left_desc': 'Ez az eszköz bal hangszóróként működik.\nHelyezd balra.',
  'settings.role_right_desc': 'Ez az eszköz jobb hangszóróként működik.\nHelyezd jobbra.',
  'settings.role_subwoofer_desc':
    'Ez az eszköz mélynyomóként működik.\nHelyezd oda, ahol jól terjednek a mély hangok.',
  'settings.dark': 'Sötét',
  'settings.light': 'Világos',
  'player.visualizer_circular': 'Kör',
  'player.visualizer_spectrum': 'Spektrum',
  'settings.language': 'Nyelv · Language',
  'settings.language_select': 'Kiválasztás',
  'settings.language_system': 'Rendszer',
  'settings.language_dialog_title': 'Nyelv kiválasztása',
  'settings.help_translate': 'Segíts a fordításban',
  'settings.language_select_aria': 'Nyelvlista megnyitása',
  'settings.language_manual_aria': 'Nyelv kiválasztása kézzel',
  'settings.language_system_aria': 'Rendszernyelv használata',
  'settings.advanced_audio': 'Speciális hang',
  'settings.spatial_audio': 'Térbeli hang',
  'settings.reverb_title': 'Zengetés',
  'settings.rvb_studio': 'Stúdió',
  'settings.rvb_arena': 'Aréna',
  'settings.rvb_advanced': 'Speciális',
  'settings.rvb_off': 'Ki',
  'settings.reverb_mix': 'Zengetés keverése',
  'settings.reverb_decay': 'Zengetés lecsengése',
  'settings.reverb_predelay': 'Zengetés előkésleltetése',
  'settings.reverb_lowcut': 'Zengetés felüláteresztő szűrője',
  'settings.reverb_highcut': 'Zengetés aluláteresztő szűrője',
  'settings.decay_time': 'Lecsengési idő',
  'settings.predelay': 'Előkésleltetés',

  'settings.eq_title': 'Hangszínszabályzó',
  'settings.eq_band_aria': 'Hangszínszabályzó {{freq}}',
  'settings.eq_bright': 'Tiszta',
  'settings.eq_warm': 'Meleg',
  'settings.eq_advanced': 'Speciális',
  'settings.eq_off': 'Ki',
  'settings.lowpass': 'Aluláteresztő',
  'settings.highpass': 'Felüláteresztő',
  'settings.surround_title': 'Virtuális térhangzás',
  'settings.bass_title': 'Virtuális mélyhang',
  'settings.exciter_title': 'Virtuális magashang',
  'settings.subwoofer_adjust': 'Mélynyomó vágása',
  'settings.subwoofer_cutoff': 'Mélynyomó vágási frekvenciája',
  'settings.default_0pct': 'Alapérték: 0%',
  'settings.default_01s': 'Alapérték: 0,1 mp',
  'settings.default_20khz': 'Alapérték: 20,0 kHz',
  'settings.default_20hz': 'Alapérték: 20 Hz',
  'settings.default_120hz': 'Alapérték: 120 Hz',
  'settings.default_5s': 'Alapérték: 5,0 mp',
  'settings.invite_code': 'Meghívókód',
  'settings.leave_session': 'Kilépés a szobából',
  'connect.rename_reserved': 'Ez a becenév foglalt',
  'connect.rename_profanity': 'Nem megfelelő szavakat észleltünk',
  'settings.invite_share': 'Meghívás és megosztás',
  'settings.subtab.general': 'Általános',
  'settings.subtab.audio': 'Hang',
  'settings.subtab.connect': 'Kapcsolat',
  'settings.subtab.help': 'Súgó',

  // ─── Connect ───────────────────────────────────────────────────
  'connect.qr_title': 'Meghívás QR-kóddal vagy hivatkozással',
  'connect.invite_qr_aria': 'Meghívó QR-kód',
  'connect.device_list': '{{count}} csatlakoztatott eszköz',
  'connect.administrator_list': '{{count}} adminisztrátor',
  'connect.room_owner_role': 'Szobatulajdonos',
  'connect.administrator_role': 'Adminisztrátor',
  'connect.administrator_offline': 'Offline',
  'connect.administrator_settings_aria': '{{name}} adminisztrátori jogainak szerkesztése',
  'connect.administrator_revoke_aria': '{{name}} adminisztrátori jogainak visszavonása',
  'connect.administrator_grant_aria': 'Adminisztrátori jogok megadása {{name}} számára',
  'connect.kick_member_aria': '{{name}} eltávolítása',
  'connect.kick_device_aria': '{{name}} eltávolítása',
  'connect.administrator_revoke_title': 'Visszavonod {{name}} adminisztrátori jogait?',
  'connect.administrator_revoke_message': 'Ez nem távolítja el a szobából.',
  'connect.permissions_title': '{{name}} jogosultságai',
  'connect.permission_media_add': 'Média kezelése',
  'connect.permission_playback_control': 'Lejátszás vezérlése',
  'connect.permission_members_kick': 'Résztvevők eltávolítása',
  'connect.permission_chat_notice': 'Közlemények közzététele a csevegésben',
  'connect.permission_inherited': 'Alapból jár',
  'connect.kick_member_message': 'Eltávolítod az összes {{name}} néven csatlakoztatott eszközt?',
  'connect.device_toggle': '{{name}} csatlakoztatott eszközei',
  'connect.device_label': '{{platform}} eszköz ({{code}})',
  'connect.device_label_other': 'Egyéb eszköz ({{code}})',
  'connect.current_device': 'Ez az eszköz',
  'connect.no_session': 'Előbb hozz létre egy szobát',
  'connect.generating_qr': 'QR-kód létrehozása...',
  'connect.qr_load_failed': 'Nem sikerült betölteni a QR-kódot',
  'connect.kick_title': 'Eszköz eltávolítása',
  'connect.kick_member_title': 'Résztvevő eltávolítása',
  'connect.kick_message': 'Eltávolítod a szobából: {{name}}?',
  'connect.kick_yes': 'Eltávolítás',
  'connect.kick_no': 'Nem',
  'connect.kicked_title': 'Eltávolítva',
  'connect.kicked_message': 'A házigazda vagy egy adminisztrátor eltávolított ebből a szobából.',
  'connect.copy_invite_link': 'Meghívó másolása',
  'connect.link_copied': 'Meghívóhivatkozás kimásolva',
  'connect.code_copied': 'Meghívókód kimásolva',
  'connect.room_password_title': 'Szobajelszó',
  'connect.room_password_on': 'Jelszó alkalmazva',
  'connect.room_password_show': 'Jelszó megjelenítése',
  'connect.room_password_hide': 'Jelszó elrejtése',
  'connect.room_password_copied': 'Szobajelszó kimásolva',
  'connect.room_password_invalid': 'Adj meg 8 számjegyet',
  'connect.room_password_disabled': 'A résztvevőknek már nincs szükségük a szobajelszóra',
  'connect.room_password_apply_pending': 'Az új jelszó a kapcsolat helyreállása után lép életbe',
  'connect.change_not_saved': 'A szoba beállításai megváltoztak, ezért semmi sem lett mentve',
  'connect.pin_enabled_removed_message':
    'A házigazda jelszót állított be a szobához. Add meg, és újra csatlakozhatsz.',
  'connect.pin_changed_removed_message':
    'A házigazda megváltoztatta a szobajelszót. Add meg az új jelszót, és újra csatlakozhatsz.',
  'connect.signaling_healthy': 'A szobakiszolgáló elérhető',
  'connect.signaling_expired': 'A szobakapcsolat véget ért',
  'connect.signaling_expired_detail':
    'Lejárt a szobához való újracsatlakozás ideje.\nA jelenlegi lejátszás folytatódik. Ha újra csatlakozol, megszakad a kapcsolat a jelenlegi szobával, és a lejátszás leáll.',
  'connect.signaling_rejoin': 'Csatlakozás újra',
  'connect.signaling_recovering': 'Újracsatlakozás…',
  'connect.signaling_failed': 'Nem sikerült csatlakozni a kiszolgálóhoz',
  'connect.signaling_recover_action': 'Újrakapcsolás',
  'connect.signaling_recovery_wait': 'A szobakiszolgáló ismételt ellenőrzése folyamatban.',
  'connect.signaling_reconnecting': 'Újracsatlakozás a szobakiszolgálóhoz · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'A szobakiszolgáló kapcsolata helyreállt.',
  'connect.signaling_exhausted':
    'A szobakiszolgáló nem válaszol.\nÚj résztvevők nem tudnak csatlakozni.',
  'connect.signaling_exhausted_device':
    'Ez az eszköz nem éri el a szobakiszolgálót.\nEllenőrizd az internetkapcsolatot.',
  'connect.signaling_retry': 'Újra',
  'connect.signaling_restart': 'Szoba újraindítása',
  'connect.signaling_new_room': 'Új szoba indítása',

  // ─── Setup ───────────────────────────────────────────────────────
  'setup.host_button': 'Szoba létrehozása',
  'setup.guest_button': 'Csatlakozás szobához',
  'setup.demo_button': 'Bemutató megtekintése',
  'demo.prompt_title': 'Ismerd meg a MUSIXQUARE-t',
  'demo.prompt_message': 'Üdv! Megnézed röviden a funkciókat?',
  'demo.prompt_cta': 'Bemutató indítása',
  'demo.prompt_later': 'Később',
  'demo.try_later_toast': 'Bármikor kipróbálhatod a Súgó lapon',
  'demo.track_info': 'Szám adatai',
  'demo.exit': 'Kilépés a bemutatóból',
  'demo.credit': 'Bemutatószám',
  'demo.role_title': 'Állítsd be az eszköz szerepét',
  'demo.effects_title': 'Próbáld ki az effektusokat',
  'demo.reverb': 'Zengetés',
  'demo.bass_boost': 'Több mély',
  'demo.treble_boost': 'Több magas',
  'demo.surround': 'Térhangzás',
  'demo.role_bass_short': 'Mély',
  'demo.role_center_short': 'Közép',
  'demo.step_nav_label': 'A bemutató lépései',
  'demo.step_connect': '1. Kapcsolat',
  'demo.step_role': '2. Szerep',
  'demo.step_effects': '3. Effektusok',
  'demo.step_finish': '4. Befejezés',
  'demo.session_title': 'Szobád: {{code}}',
  'demo.session_subtitle': 'Bármikor meghívhatsz egy másik eszközt.',
  'demo.session_body_connected':
    'Jelenleg {{count}} eszköz csatlakozik.\nÁllíts be mindegyikhez egy szerepet.',
  'demo.session_body_alone':
    'Jelenleg csak ez az eszköz csatlakozik.\nHívj meg most egy másik eszközt.',
  'demo.effects_step_title': 'Alakítsd ki a prémium hangzást.',
  'demo.effects_step_subtitle':
    'Ezeket a speciális akusztikai beállításokat bármikor finomhangolhatod az Opciókban.',
  'demo.finish_step_title': 'Minden készen áll!',
  'demo.finish_step_subtitle': 'Vágj bele a közös lejátszásba.',
  'demo.track_list_label': 'Bemutatószámok listája',
  'demo.host_only_exit': 'Ezt csak a házigazda nyomhatja meg',
  'demo.host_only_tip': 'Csak a házigazdának',
  'demo.host_ended': 'A házigazda befejezte a bemutatót',
  'demo.external_playback_stopped':
    'A bemutató leállította a YouTube vagy a rendszerhang aktuális lejátszását',
  'setup.how_to_connect': 'Csatlakozás menete',
  'setup.set_role': 'Állítsd be az eszköz szerepét',
  'setup.what_sound': 'Mit játsszon le ez az eszköz?',
  'setup.change_later': 'Ezt bármikor módosíthatod az Opciókban.',
  'setup.welcome_title': 'Üdvözlünk',
  'setup.join_session_subtitle': 'Csatlakozni készülsz ehhez a szobához: {{code}}.',
  'setup.select_role': 'Válassz szerepet',
  'setup.select_role_alt': 'Válassz szerepet',
  'setup.greeting': 'Szia!',
  'setup.hello_select_role': 'Hozz létre egy szobát, vagy csatlakozz egyhez.',
  'setup.enter_code': 'Add meg a hatjegyű meghívókódot',
  'setup.enter_host_code': 'Add meg a meghívókódot',
  'setup.enter_host_code_alt': 'Olvasd be a QR-kódot, vagy add meg a kódot.',
  'setup.scan_qr': 'QR-kód beolvasása',
  'setup.camera_permission_denied':
    'A kameraengedély le van tiltva\nEngedélyezd a böngésző beállításaiban, vagy add meg a kódot',
  'setup.camera_not_found': 'Nem található használható kamera\nAdd meg a kódot',
  'setup.camera_unavailable': 'Nem sikerült elindítani a kamerát\nAdd meg a kódot',
  'setup.camera_stream_stalled':
    'A kamera előnézete nem indult el\nNyisd meg böngészőben, vagy add meg a kódot',
  'setup.connect_devices': 'A kezdéshez csatlakoztasd a többi eszközödet.',
  'setup.enter_code_connect': 'Meghívókód',
  'setup.last_step': 'Kezdjünk bele!',
  'setup.joining': 'Csatlakozás...',
  'setup.six_digit_enter': 'Add meg a hatjegyű számot',

  // ─── Help ────────────────────────────────────────────────────────
  'help.need_help': 'Segítségre van szükséged?',
  'help.install_app': 'Webalkalmazás telepítése',
  'help.local_recommended': 'Helyi hálózat ajánlott',
  'help.connect_all_wifi': 'Az azonos hálózaton belüli kapcsolat a legmegbízhatóbb',
  'help.local_file': 'Helyi fájl kiválasztása',
  'help.load_local': 'Helyi fájl betöltése',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'YouTube-módban a szerepbeállítások és a hangeffektusok nem érhetők el.',
  'help.media_synced_detail':
    'A kiválasztott média egyszerre indul el minden csatlakoztatott eszközön.',
  'help.wifi_hotspot': 'Egy hotspot is ugyanarra a hálózatra kapcsolhat mindenkit',

  // ─── Chat ────────────────────────────────────────────────────────
  'chat.title': 'Csevegés',
  'chat.open': 'Csevegés megnyitása',
  'chat.open_unread': 'Csevegés megnyitása, olvasatlan üzenetek: {{count}}',
  'chat.placeholder': "Üzenet vagy '/' a parancsokhoz...",
  'chat.input_label': 'Csevegőüzenet',
  'chat.send': 'Üzenet küldése',
  'chat.start': 'Küldd el az első üzenetet!',

  // ─── Chat Commands ──────────────────────────────────────────────
  'chat.muted_placeholder': 'A csevegési jogosultságod korlátozott',
  'chat.cmd_frozen': 'A csevegés zárolva',
  'chat.cmd_unfrozen': 'A csevegés feloldva',
  'chat.cmd_frozen_blocked': 'A csevegés jelenleg zárolva van',
  'chat.cmd_muted': '{{name}} már nem küldhet üzenetet',
  'chat.cmd_unmuted': '{{name}} ismét küldhet üzenetet',
  'chat.cmd_clear': 'A csevegés törölve',
  'chat.cmd_filter_on': 'Trágárságszűrő bekapcsolva',
  'chat.cmd_filter_off': 'Trágárságszűrő kikapcsolva',
  'chat.cmd_slowmode_on': 'Lassú mód: {{sec}} másodperc két üzenet között',
  'chat.cmd_slowmode_off': 'Lassú mód kikapcsolva',
  'chat.cmd_slowmode_wait': 'Várj {{sec}} másodpercet a küldés előtt',
  'chat.cmd_notice_prefix': 'Közlemény',
  'chat.cmd_notice_off': 'A közlemény mindenkinél eltávolítva',
  'chat.notice_close_title': 'Közlemény bezárása',
  'chat.notice_close_message':
    'Ha mindenkinél eltávolítod, a közlemény a többiek képernyőjéről is eltűnik.',
  'chat.notice_close_here': 'Csak az én képernyőmön',
  'chat.notice_close_everyone': 'Eltávolítás mindenkinél',
  'chat.system_sender': 'RENDSZER',
  'chat.bot_unavailable': 'A BOT csak PRO-szobákban érhető el',
  'chat.bot_processing': 'A BOT dolgozik a kérésen...',
  'chat.bot_busy': 'Küldd el újra, ha a jelenlegi kérés befejeződött',
  'chat.bot_completed': 'A BOT-kérés teljesült',
  'chat.bot_failed': 'A BOT nem tudta teljesíteni a kérést',
  'chat.bot_no_results': 'Nincs megfelelő szám. Írd be a címet és az előadót is',
  'chat.bot_not_run':
    'Ezt a kérést nem hajtottam végre. Próbáld például így: "adj hozzá két jazz számot" vagy "játszd le a következő számot"',
  'chat.bot_remove_by_number':
    'Ha csak néhány számot törölnél, írd be a sorszámukat, például "remove track 3"',
  'chat.bot_clear_hint': 'Ha mindet törölnéd, írd ezt: "clear the playlist"',
  'chat.bot_track_missing': 'Nincs ilyen sorszámú szám a lejátszási listán',
  'chat.bot_playlist_missing': 'Ez a lejátszási lista nem érhető el',
  'chat.bot_cleared': 'A lejátszási lista kiürült. Törölt számok: {{count}}',
  'chat.bot_list_empty': 'A lejátszási lista már üres',
  'chat.bot_playing': 'Indítom a lejátszást',
  'chat.bot_playing_track': 'A(z) {{number}}. szám lejátszása',
  'chat.bot_paused': 'A lejátszás szünetel',
  'chat.bot_next': 'Ugrás a következő számra',
  'chat.bot_added_tracks': 'A BOT által hozzáadott számok: {{count}}',
  'chat.bot_added_and_playing': 'A BOT által hozzáadott számok: {{count}}. A lejátszás elindult',
  'chat.bot_rate_limited':
    'Elérted a BOT-kérések korlátját. Várj {{duration}} ideig, majd próbáld újra',
  'chat.decode_skip_system_message': 'Ez a szám nem játszható le, ugrás a következő számra.',
  'chat.large_track_playback_system_message':
    'Ez a szám nagyon nagy, ezért használat közben késések fordulhatnak elő.',
  'chat.large_local_track_system_message':
    'A szám fájlja nagyon nagy, ezért egyes eszközökön nem biztos, hogy lejátszható.',
  'chat.device_track_unavailable_system_message':
    'Ez az eszköz nem tudja lejátszani az aktuális számot.',
  'chat.system_audio_started_system_message':
    'Elindult a rendszerhang megosztása. A többi eszköz kis késéssel játssza le. A visszhang elkerüléséhez vedd a lehető leghalkabbra a megosztó számítógépet.',
  'chat.system_audio_stopped_system_message':
    'A rendszerhang megosztása véget ért. Hangosítsd fel újra a megosztó számítógépet, hogy ismét hangszóróként működjön.',
  'chat.remote_upload_limited_system_message':
    'Elérted a fájlfeltöltési korlátot\nA távoli résztvevők hallhatják a számot, ha a házigazda legfeljebb egy órát vár, majd újra próbálkozik',
  'chat.remote_storage_quota_system_message':
    'Elérted a távoli megosztás korlátját.\nA távoli résztvevők hallhatják a számot, ha a házigazda legfeljebb egy órát vár, majd újra próbálkozik.',
  'chat.remote_upload_failed_system_message':
    'A távoli fájl feltöltése sikertelen\nA távoli résztvevők hallhatják, ha a házigazda újra lejátssza',
  'chat.remote_file_too_large_system_message': 'Ez a fájl nagyobb 200 MB-nál, ezért nem fogadható',
  'chat.host_background_system_message': 'A házigazda háttérbe váltott. A szoba instabil lehet',
  'chat.host_unresponsive_system_message':
    'A házigazda eszköze nem válaszol. A szoba instabil lehet',
  'chat.host_back_system_message': 'A házigazda visszatért',
  'chat.network_lost_system_message': 'Ez az eszköz offline. Ellenőrizd az internetkapcsolatot',
  'chat.network_back_system_message': 'Helyreállt a kapcsolat a házigazdával',
  'chat.missed_while_disconnected':
    'A kapcsolat megszakadása alatt küldött üzenetek nem jeleníthetők meg',
  'chat.pinned_close': 'Közlemény bezárása',
  'chat.cmd_whisper_from': 'Privát üzenet tőle: {{name}}',
  'chat.cmd_whisper_to': 'Privát üzenet neki: {{name}}',
  'chat.preview_whisper_from': 'Privát · {{name}}',
  'chat.preview_whisper_to': 'Privát neki: {{name}}',
  'chat.cmd_target_not_found': 'A résztvevő nem található: {{target}}',
  'chat.cmd_no_permission': 'Nincs jogosultságod',
  'chat.not_applied': 'Amit most küldtél, nem jutott el a szobába\nPróbáld újra egy pillanat múlva',
  'chat.whisper_not_delivered':
    'A másik résztvevő kapcsolata megszakadt, ezért a privát üzenet nem érkezett meg',
  'chat.cmd_self_refused': 'Ezt a parancsot saját magadon nem használhatod',
  'chat.cmd_kick_protected': 'A házigazda és az adminisztrátorok nem távolíthatók el',
  'chat.cmd_kick_protected_pro': 'A szobatulajdonos és az adminisztrátorok nem távolíthatók el',
  'chat.cmd_nick_changed': 'A becenév erre változott: {{name}}',
  'chat.cmd_already_op': '{{name}} már adminisztrátor',
  'chat.cmd_not_op': '{{name}} nem adminisztrátor',
  'chat.cmd_op_granted': '{{name}} mostantól adminisztrátor',
  'chat.cmd_op_revoked': '{{name}} már nem adminisztrátor',
  'chat.cmd_op_pro':
    'PRO-szobákban a szobatulajdonos a Kapcsolat lapon jelöli ki az adminisztrátorokat',
  'chat.cmd_help_title': 'Elérhető parancsok',
  'chat.cmd_help_target_hint':
    '* A [résztvevő] helyére a /users listájában látható számot vagy becenevet írd (például #1)',
  'chat.cmd_unknown': 'Ismeretlen parancs: /{{cmd}}',
  'chat.cmd_usage': 'Használat: {{usage}}',
  'chat.cmd_users_title': 'Csatlakozott résztvevők',

  'chat.cmd_users_me': 'én',

  // ─── Command usage & description (i18n) ────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [kérés]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 másodperc]',
  'chat.cmd_u_w': '/w [résztvevő] [üzenet]',
  'chat.cmd_u_whisper': '/whisper [résztvevő] [üzenet]',
  'chat.cmd_u_notice': '/notice [üzenet | off]',
  'chat.cmd_u_nick': '/nick [új név]',
  'chat.cmd_u_kick': '/kick [résztvevő]',
  'chat.cmd_u_op': '/op [résztvevő]',
  'chat.cmd_u_deop': '/deop [résztvevő]',
  'chat.cmd_u_mute': '/mute [résztvevő]',
  'chat.cmd_u_unmute': '/unmute [résztvevő]',
  'chat.cmd_d_help': 'Parancslista',
  'chat.cmd_list_aria': 'Parancslista',
  'chat.cmd_d_users': 'Csatlakozott résztvevők megtekintése',
  'chat.cmd_d_bot': 'A lejátszási lista kezelése AI segítségével',
  'chat.cmd_d_clear': 'Csevegési előzmények törlése mindenkinél',
  'chat.cmd_d_screensaver': 'Képernyőkímélő megnyitása',
  'chat.cmd_d_filter': 'Trágárságszűrő',
  'chat.cmd_d_freeze': 'Csevegés zárolása',
  'chat.cmd_d_slowmode': 'Lassú mód (0\u00a0=\u00a0ki)',
  'chat.cmd_d_w': 'Privát üzenet',
  'chat.cmd_d_notice': 'Közlemény',
  'chat.cmd_d_nick': 'Becenév módosítása (bejelentkezés szükséges)',
  'chat.cmd_d_kick': 'Résztvevő eltávolítása',
  'chat.cmd_d_op': 'Adminisztrátori jog megadása',
  'chat.cmd_d_deop': 'Adminisztrátori jog visszavonása',
  'chat.cmd_d_mute': 'Résztvevő csevegésének korlátozása',
  'chat.cmd_d_unmute': 'Résztvevő csevegésének visszaállítása',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Rendszer-hibakeresési adatok',
  'chat.debug_copied':
    'A hibakeresési adatok kimásolva\nHa hibát találtál, küldd el őket a fejlesztőnek',
  'chat.seek_to': 'Ugrás ide: {{time}}',
  'chat.seek_past_end': 'Ez a szám rövidebb, mint {{time}}',
  'chat.copied': 'Üzenet kimásolva',
  'chat.copy_hint': 'Az üzenet másolásához nyomd meg az Entert',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Add meg a YouTube-hivatkozást',
  'youtube.enter_source': 'YouTube-hivatkozás vagy keresőkifejezés',
  'youtube.enter_link_prompt': 'Adj meg YouTube-hivatkozást vagy keresőkifejezést',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Közös YouTube-nézés',
  'youtube.ready': 'A YouTube készen áll!\nNyomd meg a Lejátszás gombot',
  'youtube.thumbnail': 'YouTube előnézeti kép',
  'youtube.load_fail': 'Nem sikerült betölteni a YouTube-ot\nEllenőrizd az internetkapcsolatot',
  'youtube.video_unavailable': 'A videó nem érhető el, ugrás a következő számra',
  'youtube.device_unavailable': 'Ez az eszköz nem tudja lejátszani ezt a videót',
  'youtube.device_unavailable_next':
    'Ez az eszköz nem tudja lejátszani ezt a videót\nPróbáld a következő számot',
  'youtube.video_unplayable': 'Ezt a videót nem lehet lejátszani',
  'youtube.load_timeout': 'A YouTube betöltése túllépte az időkorlátot\nPróbáld újra',
  'youtube.invalid_link': 'Érvénytelen YouTube-hivatkozás',
  'youtube.effects_disabled': 'Közös YouTube-nézés\nA speciális hangeffektusok ki vannak kapcsolva',
  'youtube.enter_link_placeholder': 'Adj meg videó- vagy lejátszásilista-hivatkozást',
  'youtube.enter_source_toast': 'Adj meg YouTube-hivatkozást vagy keresőkifejezést',
  'youtube.fetching_info': 'Videóadatok betöltése...',
  'youtube.fetch_failed': 'Nem sikerült betölteni a videó adatait',
  'youtube.link_refused':
    'Ez a hivatkozás nem adható hozzá\nLehet, hogy privát, törölték, vagy a YouTube-on kívül nem engedélyezett',
  'youtube.playlist_too_long': 'A lejátszási lista túl hosszú\nLegfeljebb 5 000 videó adható hozzá',
  'youtube.playlist_name_unknown': 'A lejátszási lista neve nem elérhető, de hozzáadható',
  'youtube.playlist_refused_video_added':
    'Nem sikerült betölteni a lejátszási listát, csak ez a videó kerül be',
  'youtube.enter_link_toast': 'Adj meg egy YouTube-hivatkozást',
  'youtube.tap_to_play': 'KOPPINTS A LEJÁTSZÁSHOZ',
  'youtube.added_to_playlist': 'Hozzáadva a lejátszási listához',
  'youtube.search_button': 'Keresés',
  'youtube.search_prompt': 'Videók kereséséhez nyomd meg az Entert vagy a Keresés gombot',
  'youtube.search_prompt_long':
    'Az első 120 karakterrel való kereséshez nyomd meg az Entert vagy a Keresés gombot',
  'youtube.searching': 'Keresés a YouTube-on...',
  'youtube.search_no_results': 'Nem található videó',
  'youtube.search_failed': 'Nem sikerült keresni a YouTube-on\nPróbáld újra egy pillanat múlva',
  'youtube.search_limited':
    'A keresés most nem érhető el\nIllessz be egy YouTube-hivatkozást a hozzáadáshoz',
  'youtube.search_selected': 'A kiválasztott videó hozzáadható',
  'youtube.search_results': 'YouTube-keresési eredmények',
  'youtube.live_sync_warning': 'Az élő közvetítések nehezen szinkronizálhatók pontosan',

  // ─── Network ─────────────────────────────────────────────────────
  'network.disconnected': 'Leválasztva',
  'network.cant_join': 'A szoba nem található.\nEllenőrizd a hálózatot.',
  'network.session_full': 'A szoba megtelt',
  'network.session_full_detail':
    'A szobához már a maximális 100 eszköz csatlakozik, a házigazdával együtt.',
  'network.op_granted': 'Adminisztrátori jogosultság megadva',
  'network.op_revoked': 'Adminisztrátori jogosultság visszavonva',
  'network.op_ended_by_login': '{{name}} bejelentkezett, és már nincs adminisztrátori jogosultsága',

  // ─── Toast (dynamic) ────────────────────────────────────────────
  'toast.screensaver_youtube': 'A képernyőkímélő YouTube-lejátszás közben nem használható',
  'toast.device_disconnected': '{{name}} leválasztva',
  'toast.devices_disconnected': '{{count}} eszköz leválasztva',
  'toast.device_conn_error': '{{name}} kapcsolati hibája',
  'toast.device_kicked': '{{name}} eltávolítva',
  'toast.physical_device_kicked': '{{name}} eltávolítva',
  'toast.already_left_room': '{{name}} már kilépett a szobából',
  'toast.administrator_already_revoked': 'Az adminisztrátori jogosultság már vissza lett vonva',
  'toast.remote_decode_device_wait':
    'Egy eszköz nem tudta lejátszani ezt a számot\nA többi eszközön folytatódik a lejátszás',
  'toast.added_tracks': '{{count}} szám hozzáadva',
  'toast.tracks_left_out_full': 'Nem lett hozzáadva, mert a lejátszási lista megtelt: {{count}}',
  'toast.deleted_tracks': '{{count}} szám törölve',
  'toast.copied_tracks': '{{count}} szám másolva',
  'toast.moved_tracks': '{{count}} szám áthelyezve',
  'toast.preparing': 'Előkészítés: {{name}}',
  'toast.file_save_error': 'Fájlmentési hiba: {{name}}',
  'toast.preparing_next': 'Következő szám előkészítése... ({{name}})',
  'toast.file_read_error': 'Fájlolvasási hiba: {{name}}',
  'toast.host_ended_connection': 'A házigazda megszakította a kapcsolatot',
  'toast.host_background_blocked':
    'A házigazda eszköze háttérbe került\nÚjra vezérelhetsz, ha a házigazda megnyitja az alkalmazást',
  'toast.host_demo_blocked': 'A házigazda éppen a bemutatót futtatja\nPróbáld újra, ha véget ért',
  'toast.host_unresponsive_chat':
    'Nem sikerült elküldeni az üzenetet\nA házigazda eszköze nem válaszol',
  'toast.host_unresponsive_blocked':
    'Nem sikerült elküldeni a kérést\nA házigazda eszköze nem válaszol',
  'toast.host_audio_stopped':
    'A hang leállt a házigazda eszközén\nA lejátszás akkor indul, ha a házigazda visszakapcsolja a hangot',
  'toast.offline_chat': 'Nem sikerült elküldeni az üzenetet\nEllenőrizd az internetkapcsolatot',
  'toast.offline_blocked': 'Nem sikerült elküldeni a kérést\nEllenőrizd az internetkapcsolatot',
  'toast.announcement_available': 'Új közlemény\nNézd meg a csevegőpanelt',

  // ─── Toast (static) ─────────────────────────────────────────────
  'toast.copy_failed': 'Nem sikerült másolni',
  'toast.email_copied': 'E-mail-cím kimásolva!',
  'toast.settings_sync_enabled': 'Beállításszinkronizálás bekapcsolva',
  'toast.settings_sync_admin_required':
    'Beállításszinkronizálás bekapcsolva\nEhhez az eszközhöz kapcsold ki az Opciókban',
  'toast.language_load_failed':
    'Nem sikerült betölteni a nyelvet\nEllenőrizd az internetkapcsolatot',
  'toast.virtual_bass_on': 'Virtuális mélyhang bekapcsolva',
  'toast.virtual_bass_off': 'Virtuális mélyhang kikapcsolva',
  'toast.virtual_treble_on': 'Virtuális magashang bekapcsolva',
  'toast.virtual_treble_off': 'Virtuális magashang kikapcsolva',
  'toast.virtual_surround_on': 'Virtuális térhangzás bekapcsolva',
  'toast.virtual_surround_off': 'Virtuális térhangzás kikapcsolva',
  'toast.virtual_effects_off': 'Minden virtuális effektus kikapcsolva',
  'toast.media_management_required': 'Médiakezelési jogosultság szükséges',
  'toast.playback_control_required': 'Lejátszásvezérlési jogosultság szükséges',
  'toast.member_management_required': 'Résztvevő-eltávolítási jogosultság szükséges',
  'toast.chat_notice_required': 'Közlemény közzétételéhez jogosultság szükséges',
  'toast.room_owner_required': 'Ezt csak a szobatulajdonos módosíthatja',
  'toast.media_management_checking':
    'Médiakezelési jogosultság ellenőrzése folyamatban\nPróbáld újra egy pillanat múlva',
  'toast.playback_control_checking':
    'Lejátszásvezérlési jogosultság ellenőrzése folyamatban\nPróbáld újra egy pillanat múlva',
  'toast.member_management_checking':
    'Résztvevő-eltávolítási jogosultság ellenőrzése folyamatban\nPróbáld újra egy pillanat múlva',
  'toast.chat_notice_checking':
    'Közlemény-közzétételi jogosultság ellenőrzése folyamatban\nPróbáld újra egy pillanat múlva',
  'toast.admin_permission_checking':
    'Adminisztrátori jogosultság ellenőrzése folyamatban\nPróbáld újra egy pillanat múlva',
  'toast.room_owner_checking':
    'Szobatulajdonosi jogosultság ellenőrzése folyamatban\nPróbáld újra egy pillanat múlva',
  'toast.host_checking':
    'Házigazdai jogosultság ellenőrzése folyamatban\nPróbáld újra egy pillanat múlva',
  'toast.system_audio_owner_required':
    'Csak a házigazda oszthat meg rendszerhangot\nHasználd azt a lapot, amelyik megnyitotta a szobát',
  'toast.host_setting_required': 'Ezt a beállítást csak a házigazda módosíthatja',
  'toast.no_tracks': 'Nincs lejátszható szám',
  'toast.add_media_to_play': 'Adj hozzá médiát',
  'toast.no_invite_code': 'Még nincs meghívókód',
  'toast.cant_select_file': 'Nem választható ki fájl',
  'toast.unsupported_files_excluded': '{{count}} nem támogatott fájl kihagyva',
  'toast.oversized_files_excluded': '{{count}} db 200 MB-nál nagyobb fájl kihagyva',
  'toast.no_supported_audio_files':
    'Nincs hozzáadható támogatott hangfájl\nVálassz például mp3-, m4a- vagy wav-fájlt',
  'toast.folders_not_added': 'Mappák nem adhatók hozzá\nVálaszd ki a mappában lévő fájlokat',
  'dialog.large_room_file.title': 'Fájlmegosztás nagy szobában',
  'dialog.large_room_file.message':
    'Több mint 8 résztvevői eszköz van ugyanazon a hálózaton, ezért a fájlok internetes szerveren keresztül mennek. Ez tovább tarthat.\n\nFolytatod?',
  'dialog.continue': 'Folytatás',
  'toast.sync_reset': 'A kézi szinkronizálás visszaállítva 0-ra',
  'toast.stop_sent': 'Leállítási kérés elküldve',
  'toast.hprecision_sync': 'Hang előkészítése…',
  'toast.file_ready': 'A fájl készen áll!\nNyomd meg a Lejátszás gombot',
  'toast.file_ready_too_large_for_some':
    'A fájl készen áll!\nNéhány résztvevő nem tudja fogadni, mert nagyobb 200 MB-nál',
  'toast.many_local_participants':
    'Több mint 8 résztvevői eszköz van azonos hálózaton\nA következő fájltól kezdve a fájlok később érkezhetnek meg hozzájuk',
  'toast.sync_not_in_system_audio': 'Rendszerhang megosztásakor a szinkronizálás nem érhető el',
  'toast.sync_not_ready': 'Még nincs kész\nPróbáld újra egy pillanat múlva',
  'toast.sync_no_media': 'Nincs szinkronizálható média\nElőbb válassz lejátszandó tartalmat',
  'toast.track_unplayable_here':
    'Ez az eszköz nem tudja lejátszani az aktuális számot\nAz újrapróbáláshoz csatlakozz újra a szobához',
  'toast.host_ad': 'Úgy tűnik, a házigazda reklámot néz',
  'toast.yt_sync_start': 'Szinkronizálás...',
  'toast.yt_rendezvous_start': 'Igazodás a házigazdához...',
  'toast.yt_rendezvous_done': 'Szinkronizálás kész',
  'toast.yt_rendezvous_host_paused':
    'A házigazda szünetelteti a lejátszást, csak a pozíció lett egyeztetve',
  'toast.yt_rendezvous_no_data':
    'Még nincs lejátszási adat a házigazdától\nPróbáld újra egy pillanat múlva',
  'toast.yt_rendezvous_timeout': 'Nem sikerült szinkronizálni\nPróbáld újra egy pillanat múlva',
  'toast.yt_manual_sync_prompt':
    'Az automatikus szinkronizálás most futott le\nHa továbbra is késést észlelsz, állítsd be most az értéket',
  'toast.playlist_ended': 'A lejátszási lista utolsó médiaeleme véget ért',
  'toast.connection_closing': 'A kapcsolat megszakadt, a beállítás nem szinkronizálódott',
  'toast.host_changed_setting': 'A szoba hangereje vagy hangeffektusai megváltoztak',
  'toast.session_mismatch': 'A fájlátvitel újraindul',

  // ─── Transfer ────────────────────────────────────────────────────
  'transfer.demo_loading': 'Bemutatószám betöltése a kiszolgálóról...',
  'transfer.demo_loaded': 'A bemutatószám készen áll',
  'transfer.demo_load_fail': 'A bemutató betöltése sikertelen\nPróbáld újra egy pillanat múlva',
  'transfer.demo_loading_short': 'Bemutatószám betöltése...',
  'transfer.file_requesting': 'Fájl kérése...',
  'transfer.file_sending': 'Fájl küldése…',
  'transfer.file_wait': 'Várakozás a fájlra...\nKis türelmet',
  // Remote file sharing (R2-backed transfer)
  'share.remote.uploading': 'Fájl feltöltése...',
  'share.remote.upload_ready': 'A távoli megosztás készen áll',
  'share.remote.waiting': 'Várakozás a távoli fájlra...',
  'share.remote.downloading': 'Távoli fájl letöltése...',
  'share.remote.upload_failed': 'A távoli fájlmegosztás sikertelen: {{msg}}',
  'share.remote.retry_message': 'A távoli résztvevők nem hallják ezt a számot. Megpróbálod újra?',
  'share.remote.timeout': 'A távoli fájlmegosztás túllépte az időkorlátot',
  'share.remote.too_large': 'A fájl túl nagy (legfeljebb 200 MB)',
  'share.remote.network_error': 'Hálózati hiba a távoli megosztás során',
  'share.remote.download_network_error':
    'Hálózati hiba a fájl letöltése során\nAz újrapróbáláshoz csatlakozz újra a szobához',
  'share.remote.rate_limited': 'Túl sok távoli feltöltés\nPróbáld újra egy pillanat múlva',
  'share.remote.upload_limited':
    'Elérted a fájlfeltöltési korlátot\nVárj legfeljebb egy órát, majd próbáld újra',
  'share.remote.quota_reached':
    'A távoli megosztási tárhelykorlát betelt\nVárj legfeljebb egy órát, majd próbáld újra',
  'share.remote.expired':
    'A távoli fájl hivatkozása lejárt\nAz újrapróbáláshoz csatlakozz újra a szobához',
  'share.remote.unavailable': 'A távoli megosztás sikertelen\nPróbáld újra egy pillanat múlva',
  'transfer.preload_fail': 'Nem sikerült betölteni a számot\nA fájlátvitel újraindul',
  'transfer.download_finishing': 'Letöltés befejezése...',
  'transfer.preparing_next': 'Következő szám előkészítése...',
  'transfer.preparation_delayed': 'Az előkészítés késik...\nA fájl újbóli kérése a házigazdától',
  'transfer.receiving': 'Fogadás...',
  'transfer.check_conn_type': 'Kapcsolat ellenőrzése...',
  'transfer.preload_pending': 'Várakozás az előtöltésre: {{name}}',
  'transfer.preparing_name': 'Előkészítés: {{name}}',
  'transfer.recovery_failed':
    'A fájl letöltése sikertelen\nAz újrapróbáláshoz csatlakozz újra a szobához',
  'transfer.source_unreadable':
    'A résztvevőknek küldendő fájl nem olvasható\nAdd hozzá újra a számot',

  // ─── Error ───────────────────────────────────────────────────────
  'error.https_required': 'HTTPS szükséges: csak biztonságos kapcsolaton működik',
  'error.browser_update': 'Frissítsd a böngészőt egy újabb verzióra.',
  'error.load_failed': 'A betöltés sikertelen: {{msg}}',
  'error.track_unplayable': 'Ez a szám nem játszható le',
  'error.long_file_format':
    'Ez az eszköz nem tud hosszú fájlokat lejátszani ebben a formátumban\nAz MP3, FLAC, WAV és AAC fájlok lejátszhatók',
  'error.audio_decode_fail': 'Nem sikerült lejátszani a számot',
  'error.all_tracks_failed': 'Nincs lejátszható szám a lejátszási listán',
  'error.audio_engine_prepare': 'Nem sikerült előkészíteni a hangmotort',
  'error.session_create_fail': 'Nem sikerült létrehozni a szobát',
  'error.network_generic': 'Hálózati hiba történt',

  'error.session_handshake_failed':
    'Nem sikerült befejezni a kapcsolódást a szobához. Frissítsd mindkét eszközt, majd próbáld újra.',
  'error.host_unreachable':
    'Nem sikerült csatlakozni a házigazda eszközéhez\nPróbálj másik hálózatot, vagy kérd meg a házigazdát, hogy nyissa meg az alkalmazást',
  'error.host_disconnected': 'Megszakadt a kapcsolat a házigazdával',
  'error.host_conn_error': 'Hiba történt a házigazdához való csatlakozáskor',
  'error.connect_failed': 'A csatlakozás sikertelen',
  'error.peer_not_ready': 'Az eszközök közötti kapcsolat még nem áll készen',
  'error.network_init_failed': 'A hálózat inicializálása sikertelen',
  'error.no_host_id': 'Nem található házigazda-azonosító',
  'error.peer_unavailable': 'A szoba nem található\nEllenőrizd újra a kódot',
  'error.host_left':
    'Úgy tűnik, a házigazda kilépett a szobából\nHa a házigazda új szobát nyit, csatlakozz az új kóddal',
  'error.host_away': 'A házigazda jelenleg nincs csatlakozva\nPróbáld újra hamarosan',
  'error.network_issue': 'Hálózati probléma van\nEllenőrizd az internetkapcsolatot',
  'error.signal_server_fail': 'A szobakiszolgáló nem érhető el\nPróbáld újra hamarosan',
  'error.service_maintenance': 'Éppen karbantartást végzünk\nPróbáld újra hamarosan',
  'error.server_disconnected': 'Megszakadt a kapcsolat a kiszolgálóval',
  'error.session_id_unavailable': 'A szobaazonosító nem érhető el\nPróbáld újra',
  'error.webrtc_failed':
    'Nem sikerült összekapcsolni az eszközöket\nPróbáld meg másik hálózattal vagy böngészővel',
  'error.browser_unsupported':
    'Ez a böngésző nem támogat valós idejű kapcsolatokat\nPróbáld a Chrome vagy a Safari legújabb verzióját',
  'error.ssl_required': 'Biztonságos kapcsolat (HTTPS) szükséges',
  'error.room_password_required': 'Ehhez a szobához jelszó szükséges.',
  'error.room_password_invalid': 'A szobajelszó nem egyezik.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Helyi fájlok hozzáadása',
  'dialog.file_drop.message': 'Hozzáadsz {{count}} fájlt?',
  'dialog.file_drop.unsupported_notice': '{{count}} nem támogatott fájl nem lesz hozzáadva.',
  'dialog.file_drop.folder_notice': 'A mappák nem lesznek hozzáadva.',
  'dialog.return_home_title': 'Kilépés a szobából',
  'dialog.return_home_msg': 'Visszatérsz a kezdőképernyőre?',
  'dialog.return_home_detail': 'Megszakad a kapcsolat a jelenlegi szobával.',
  'dialog.return_home_host_detail':
    'Ha kilépsz, a szoba bezárul, és mindenki kapcsolata megszakad.',
  'dialog.return_home_uploads': '{{count}} szám feltöltése megszakad.',
  'dialog.leaving_session': 'Kilépés a szobából...',
  'dialog.refreshing_session': 'Munkamenet frissítése...',
  'dialog.background_resume_title': 'Az alkalmazás rövid időre háttérbe került',
  'dialog.audio_recovery_title': 'A hang váratlanul leállt',
  'dialog.audio_recovery_message':
    'Erről az eszközről nem jön hang. A hang visszakapcsolásához nyomd meg az alábbi gombot. A szoba kapcsolata megmarad.',
  'dialog.audio_recovery_action': 'Hang vissza',
  'dialog.background_resume_message':
    'Ha a szinkronizálás pontatlan, vagy nincs hang, zárd be teljesen az alkalmazást, majd nyisd meg újra.',
  'dialog.background_resume_host_message':
    'Ha a szinkronizálás pontatlan, vagy nincs hang, szüneteltesd a lejátszást, majd indítsd el újra.\nHa bezárod az alkalmazást, a szoba bezárul, és mindenki kapcsolata megszakad.',
  'dialog.background_resume_sync_fallback_message':
    'Ha a szinkronizálás pontatlan, vagy nincs hang, zárd be teljesen az alkalmazást, majd nyisd meg újra.',
  'dialog.got_it': 'Értem',
  'dialog.continue_using': 'Folytatás',
  'dialog.leave_session': 'Kilépés',
  'dialog.host_unresponsive_title': 'Nincs válasz a házigazda eszközétől',
  'dialog.host_unresponsive_message':
    'Ellenőrizd, hogy a házigazda eszközén nyitva van-e a MUSIXQUARE.\nVárhatsz tovább, vagy kiléphetsz a szobából.',
  'dialog.offline_message':
    'Ellenőrizd az internetkapcsolatot.\nVárhatsz tovább, vagy kiléphetsz a szobából.',
  'dialog.keep_waiting': 'Tovább várok',
  'dialog.keep_open_title': 'Tartsd nyitva az alkalmazást',
  'dialog.keep_open_message':
    'Ha másik alkalmazásra váltasz, vagy kikapcsol a képernyő, a YouTube-számok leállhatnak, vagy elcsúszhat a szinkronizálásuk.\nHa a házigazda eszköze háttérbe kerül, az egész szoba leállhat.',
  'dialog.keep_open_message_pro':
    'Ha másik alkalmazásra váltasz, vagy kikapcsol a képernyő, a YouTube-számok leállhatnak, vagy elcsúszhat a szinkronizálásuk.',
  'dialog.sw_update_title': 'Frissítés',
  'dialog.sw_update_msg': 'Új verzió érhető el\nA használatához frissítsd az oldalt',
  'dialog.sw_update_apply': 'Alkalmaz',
  'dialog.sw_update_apply_msg': 'Új verzió érhető el.\nHa alkalmazod, az oldal újratöltődik.',
  'dialog.sw_update_room_host_msg':
    'Új verzió érhető el.\nAz alkalmazásához újra meg kell nyitnod a szobát.',
  'dialog.sw_update_room_guest_msg':
    'Új verzió érhető el.\nAz alkalmazásához újra csatlakoznod kell a szobához.',
  'dialog.feature_refresh_title': 'Frissítés szükséges',
  'dialog.feature_refresh_msg':
    'A MUSIXQUARE frissült.\nA zavartalan használathoz frissítsd az oldalt.',
  'dialog.feature_refresh_offline_msg':
    'Hálózati probléma van.\nEllenőrizd az internetkapcsolatot.',
  'dialog.feature_refresh_room_host_note': 'A frissítés után újra meg kell nyitnod a szobát.',
  'dialog.feature_refresh_room_guest_note': 'A frissítés után újra csatlakoznod kell a szobához.',
  'dialog.reconnect_ask': 'Újracsatlakozol?',
  'dialog.host_lost_msg': 'A házigazda kilépett a szobából, vagy megszakadt az internetkapcsolat.',
  'dialog.last_message_unconfirmed': 'Lehet, hogy az utolsó üzeneted nem érkezett meg',
  'dialog.reconnect': 'Újrakapcsolás',
  'dialog.go_back': 'Vissza',
  'dialog.step_next': 'Tovább',
  'dialog.step_back': 'Vissza',
  'dialog.room_password_title': 'Add meg a szobajelszót',
  'dialog.room_password_msg': 'A szobához való csatlakozáshoz jelszó szükséges.',
  'dialog.room_password_retry_msg': 'A jelszó nem egyezik',
  'dialog.room_password_timeout_msg':
    'A kapcsolat időtúllépés miatt megszakadt. Add meg újra a jelszót.',
  'dialog.room_password_placeholder': 'Nyolcjegyű jelszó',
  'dialog.room_password_rate_limited':
    'Túl sokszor adtál meg hibás jelszót\nPróbáld újra {{count}} perc múlva',
  'dialog.room_password_rate_limited_later':
    'Túl sokszor adtál meg hibás jelszót\nPróbáld újra egy kicsit később',
  'dialog.session_lost_msg':
    'Az alkalmazás alvó állapotba került vagy elvesztette a kapcsolatot, ezért ez az eszköz levált a többiről. Új szoba létrehozásához indítsd újra az alkalmazást.',
  'dialog.session_lost_guest_msg':
    'Az alkalmazás alvó állapotba került vagy elvesztette a kapcsolatot, ezért ez az eszköz levált a többiről. Indítsd újra az alkalmazást, hogy ismét csatlakozz ehhez a szobához.',
  'dialog.session_lost_btn': 'Újraindítás',

  // ─── PRO Rooms ──────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Válassz fiókot ehhez a PRO-szobához',
  'pro.activation_account_message': 'Regisztrálod ezt a szobát a következő fiókhoz: „{{name}}”?',
  'pro.activation_account_login_message':
    'Jelentkezz be azzal a fiókkal, amelyhez ezt a szobát regisztrálni szeretnéd.',
  'pro.activation_account_continue': 'Regisztrálás',
  'pro.activation_account_switch': 'Másik fiók',
  'pro.activation_account_unavailable':
    'Nem sikerült ellenőrizni a fiókodat. Próbáld újra hamarosan.',
  'pro.claim_retry_title': 'Újrapróbálod a PRO-hivatkozást?',
  'pro.claim_retry_message':
    'A kapcsolat megszakadt. A hivatkozást biztonságosan megőrzi ez a képernyő, így újra próbálkozhatsz.',
  'pro.claim_unavailable_title': 'Ez a hivatkozás már nem használható',
  'pro.claim_login_title': 'Előbb jelentkezz be',
  'pro.claim_login_button': 'Bejelentkezés',
  'pro.claim_login_message':
    'Jelentkezz be azzal a fiókkal, amelyik ezt a PRO-szobát birtokolni fogja, és fejezd be a becenév beállítását. A folytatás során a hivatkozás csak ennek a lapnak a memóriájában marad meg.',
  'pro.claim_popup_blocked_message':
    'A böngésző letiltotta a bejelentkezési ablakot. Engedélyezd a MUSIXQUARE előugró ablakait, majd próbáld újra.',
  'pro.claim_existing_account_title': 'Jelentkezz be a társított fiókkal',
  'pro.claim_existing_account_message':
    'Ez a hivatkozás egy már becenévvel rendelkező MUSIXQUARE-fiókhoz tartozik. Válaszd a hivatkozáshoz megadott Google-fiókot.',
  'pro.claim_choose_account_button': 'Másik fiók',
  'pro.claim_account_capacity_title': 'Ehhez a fiókhoz nem társítható több szoba',
  'pro.claim_account_capacity_message':
    'Egy fiókhoz csak egy PRO-szoba társítható. Nyisd meg újra ezt a hivatkozást egy másik fiókkal, amelyhez nem tartozik PRO-szoba.',
  'pro.claim_account_capacity_contact_message':
    'Egy fiókhoz csak egy PRO-szoba társítható. Ha segítségre van szükséged, írj a contact@musixquare.com címre.',
  'pro.claim_failed_title': 'A kérés nem teljesíthető',
  'pro.claim_failed_message':
    'Biztonsági okokból a hivatkozást nem próbáltuk újra. Ha új hivatkozásra van szükséged, írj a contact@musixquare.com címre.',
  'pro.new_link_message':
    'A hivatkozás lejárt vagy már felhasználták. Ha új hivatkozásra van szükséged, írj a contact@musixquare.com címre.',
  'pro.not_ready_title': 'Ez a PRO-szoba még nem áll készen',
  'pro.not_ready_message': 'Előbb a szobatulajdonosnak kell aktiválnia.',
  'pro.suspended_title': 'Ez a PRO-szoba nem érhető el',
  'pro.suspended_message':
    'Kérj segítséget a szobatulajdonostól. Ha te vagy a szoba tulajdonosa, írj a contact@musixquare.com címre.',
  'pro.suspended_link_message':
    'Ez a hivatkozás már nem használható. Ha új hivatkozásra van szükséged, írj a contact@musixquare.com címre.',
  'pro.loading': 'PRO-szoba betöltése...',
  'pro.reconnecting': 'Újracsatlakozás...',
  'pro.connecting_server': 'Csatlakozás a kiszolgálóhoz...',
  'pro.pin_title': 'Add meg a szobajelszót',
  'pro.pin_message': 'Add meg a PRO-szoba nyolcjegyű jelszavát.',
  'pro.pin_retry_message': 'A jelszó helytelen',
  'pro.pin_owner_login': 'Bejelentkezés szobatulajdonosként',
  'pro.pin_owner_login_other_account': 'Ezzel a fiókkal nem lehet jelszó nélkül belépni',
  'pro.pin_change_title': 'Szobajelszó módosítása',
  'pro.pin_change_message': 'Állíts be új, nyolcjegyű jelszót.',
  'pro.pin_changed': 'A szobajelszó megváltozott',
  'pro.pin_enable_title': 'Szobajelszó beállítása',
  'pro.pin_enabled': 'A szobajelszó be van állítva',
  'pro.pin_members_title': 'Mi legyen a jelenlegi résztvevőkkel?',
  'pro.pin_members_keep': 'Mindenki marad',
  'pro.pin_members_keep_detail':
    'Csak az újra vagy először csatlakozó eszközöknek kell megadniuk a jelszót.',
  'pro.pin_members_reenter': 'Mindenki újra csatlakozik',
  'pro.pin_members_reenter_detail':
    'Mindenkinek újra kell csatlakoznia, a többi eszközödnek is. Ezt ajánljuk, ha egyszerre szeretnéd eltávolítani az ismeretleneket.',
  'pro.pin_enabled_removed_title': 'A szobának jelszava lett',
  'pro.pin_enabled_removed_message':
    'A szobatulajdonos jelszót állított be ehhez a szobához. Add meg, és újra csatlakozhatsz.',
  'pro.pin_changed_removed_title': 'Megváltozott a szobajelszó',
  'pro.pin_changed_removed_message':
    'A szobatulajdonos megváltoztatta a szobajelszót. Add meg az új jelszót, és újra csatlakozhatsz.',
  'pro.pin_owner_removed_message':
    'Egy másik eszközödön új szobajelszó lett beállítva, ezért ez az eszköz is kilépett a szobából. Szobatulajdonosként jelszó nélkül újra csatlakozhatsz.',
  'pro.removed_title': 'Eltávolítottak a szobából',
  'pro.removed_message': 'A szobatulajdonos vagy egy adminisztrátor eltávolított ebből a szobából.',
  'pro.device_removed_message':
    'Egy másik, a fiókodba bejelentkezett eszköz leválasztotta ezt az eszközt a szobáról.',
  'pro.owner_only': 'Ezt csak a szobatulajdonos teheti meg',
  'pro.transfer_done_title': 'Mostantól te vagy a szoba tulajdonosa',
  'pro.transfer_done_message':
    'A szobajelszó ki van kapcsolva, ezért bárki csatlakozhat, akinél megvan a meghívókód. Ha szükséges, állíts be szobajelszót a Kapcsolat lapon.',
  'pro.connect_failed': 'Nem sikerült csatlakozni a PRO-szobához',
  'pro.maintenance_notice': 'Éppen karbantartást végzünk',
  'pro.track_load_failed': 'Nem sikerült betölteni a számot',
  'pro.room_full': 'Ez a PRO-szoba megtelt',
  'pro.room_full_detail':
    'Legfeljebb 100 eszköz csatlakozhat, a szobatulajdonosé is beleértve\nEgy hely mindig a szobatulajdonosnak van fenntartva',
  'pro.join_rate_limited': 'Túl sok csatlakozási kísérlet\nPróbáld újra {{count}} perc múlva',
  'pro.join_rate_limited_later': 'Túl sok csatlakozási kísérlet\nPróbáld újra egy kicsit később',
  'pro.active_tab_title': 'Még van egy korábbi kapcsolat',
  'pro.active_tab_message':
    'Ha itt folytatod, a korábbi kapcsolat megszakad. Az ott futó feltöltések és a rendszerhang megosztása is véget ér.',
  'pro.active_tab_replaced': 'Ez a PRO-szoba már meg van nyitva egy másik lapon',
  'pro.use_this_tab': 'Folytatás itt',
  'pro.upload.retry_unavailable': 'A feltöltés már nem fejezhető be. Indíts új feltöltést.',
  'pro.upload.failed_retryable': 'A feltöltést nem sikerült befejezni. Próbáld újra.',
  'pro.upload.maintenance': 'Éppen karbantartást végzünk. Próbáld újra egy kicsit később.',
  'pro.upload.empty_file': 'Üres fájl nem tölthető fel.',
  'pro.upload.file_too_large': 'A méret meghaladja a fájlonkénti 200 MB-os korlátot.',
  'pro.upload.quota_exceeded':
    'Ebben a PRO-szobában nincs elég hely. Törölj néhány számot, majd próbáld újra.',
  'pro.upload.playlist_full':
    'A lejátszási lista megtelt. Törölj néhány számot, majd próbáld újra.',
  'pro.upload.room_capacity':
    'Ebbe a PRO-szobába nem fér több szám. Törölj néhány számot, majd próbáld újra.',
  'pro.upload.room_state_limit':
    'Ebben a PRO-szobában most nem lehet több módosítást végezni. Próbáld újra egy kicsit később.',
  'pro.upload.pending_limit':
    'Ebben a PRO-szobában túl sok a befejezetlen feltöltés. Próbáld újra egy kicsit később.',
  'pro.upload.playlist_switched':
    'Egy másik lejátszási lista lett aktív, mielőtt a feltöltés befejeződött volna. Indíts új feltöltést.',
  'pro.upload.permission_required': 'Médiakezelési jogosultság szükséges.',
  'pro.upload.confirming': 'Feltöltés befejezése: {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Számok feltöltése: {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Néhány szám feltöltése sikertelen',
  'pro.upload.all_failed_title': 'A feltöltés sikertelen',
  'pro.upload.batch_failed_message':
    'A kért {{total}} számból {{failed}} számot nem sikerült feltölteni.',
  'pro.upload.cancel_file': '{{name}} feltöltésének megszakítása',
  'pro.upload.confirming_file': '{{name}} feltöltésének befejezése',
  'pro.downloading': 'Fájl betöltése...',
  'pro.playlist_changing': 'Lejátszási lista frissítése...',
  'pro.quota_exceeded': 'A PRO-szoba elérte az 1 GB-os tárhelykorlátot',
  'pro.file_too_large': 'Ez a fájl meghaladja a fájlonkénti 200 MB-os korlátot',
  'pro.room_state_limit':
    'Ebben a PRO-szobában most nem lehet több módosítást végezni\nPróbáld újra egy kicsit később',

  // ─── HTML Blocks (used with data-i18n-html) ────────────────────
  'help.install_app_html':
    'Tetszik a MUSIXQUARE? Alkalmazásként is telepítheted.<ul class="help-list"><li><strong>iOS:</strong> Megosztás → Hozzáadás a Főképernyőhöz</li><li><strong>Android:</strong> Menü → Alkalmazás telepítése</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Telepítés ikon a címsorban</li><li><strong>macOS (Safari):</strong> Megosztás → Hozzáadás a Dockhoz</li></ul>',
  'help.local_recommended_html':
    'A hangmegosztás azonos hálózaton a legstabilabb.<ul class="help-list"><li>A távoli résztvevők ugyanazokat a funkciókat használhatják, de egy fájl legfeljebb 200 MB lehet, és a rendszerhang megosztása 2 óra után automatikusan véget ér.</li><li>A távoli résztvevők az interneten keresztül csatlakoznak, ezért a hálózati viszonyoktól függően a hang késhet vagy elmaradhat.</li><li>A VPN vagy a korlátozott hálózat instabillá teheti a kapcsolatot.</li></ul>',
  'setup.how_to_connect_html':
    'A kapcsolódáshoz add meg a házigazdától kapott <strong>hatjegyű kódot</strong>.<ul class="help-list"><li><strong>Házigazda:</strong> „Szoba létrehozása” → kód megtekintése</li><li><strong>Résztvevő:</strong> „Csatlakozás szobához” → kód megadása</li><li>Legfeljebb <strong>100 eszköz csatlakozhat a házigazdával együtt</strong>.</li></ul>',
  'player.play_speakers_html':
    'Minden résztvevő kiválaszt egy <strong>szerepet</strong>.<ul class="help-list"><li><strong>Közép:</strong> bal és jobb hang együtt (alapértelmezett)</li><li><strong>Bal:</strong> csak a bal oldali hang</li><li><strong>Jobb:</strong> csak a jobb oldali hang</li><li><strong>Mély:</strong> csak a mély hangok</li></ul>A szerepek bármikor módosíthatók az <strong>Opciókban</strong>.',
  'player.play_media_action_html':
    'Médiát a házigazda vagy a szobatulajdonos, valamint a „Média kezelése” jogosultsággal rendelkező adminisztrátorok választhatnak.<ul class="help-list"><li><strong>Helyi fájl betöltése:</strong> válassz zenefájlokat az eszközödről. Pontosan szinkronizálódnak.</li><li><strong>YouTube:</strong> válassz videót vagy lejátszási listát. A bal és jobb hang szétválasztása és a hangeffektusok nem érhetők el.</li><li><strong>Rendszerhang:</strong> csak a házigazdának vagy a szobatulajdonosnak, számítógépen, Chromium-alapú böngészőben. Legfeljebb 4 eszköz csatlakozhat, a megosztó eszközzel együtt.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Megadtad a kódot, de nem tudsz csatlakozni:</strong> ellenőrizd a kódot, majd próbáld újra hamarosan. A vállalati, iskolai vagy VPN-hálózatok korlátozhatják a kapcsolatot.</li><li><strong>Instabil kapcsolat:</strong> a helyi résztvevők menjenek közelebb az útválasztóhoz, a távoli résztvevők pedig használjanak stabil internetkapcsolatot.</li><li><strong>Nincs hang:</strong> növeld a hangerőt az eszközön és az alkalmazásban. iPhone-on a néma módot is kapcsold ki.</li><li><strong>Az eszközök nem egyszerre szólnak:</strong> nyomd meg a „Szinkron” gombot. Ha egy eszköz még mindig késik vagy siet, állítsd be az értékét a megnyíló ablakban.</li><li><strong>Egyéb problémák:</strong> ellenőrizd a hálózat állapotát, és indítsd újra az alkalmazást minden eszközön. Az <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">állapotoldalon</a> láthatod, hogy működik-e a szolgáltatás. Ha kérdésed van, nézd meg a <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GYIK-et</a>, vagy írj az oldal alján látható e-mail-címre.</li></ul>',
  'chat.peer_connected': '{{name}} csatlakozott',
  'chat.peers_connected': '{{count}} résztvevő csatlakozott',
  'chat.tracks_added': '{{name}} hozzáadott {{count}} számot',
  'chat.track_added_named': '{{name}} hozzáadott 1 számot: {{title}}',
  'chat.tracks_added_named': '{{name}} hozzáadott {{count}} számot, köztük ezt: {{title}}',
  'chat.peer_disconnected': '{{name}} kilépett',
  'chat.peer_renamed': '{{old}} új beceneve: {{name}}',
  'chat.peers_disconnected': '{{count}} résztvevő kilépett',
  'chat.participant_connection_unstable_recovering':
    '{{name}} kapcsolata instabil. Helyreállítás folyamatban.',
  'chat.empty_html': 'Még nincs üzenet.<br>Küldd el az elsőt!',
  'chat.msg_truncated': 'Az üzenet {{max}} karakterre lett rövidítve',
  'chat.limit_remaining': 'Hátralévő karakterek: {{count}}',
  'chat.limit_reached': 'Az üzenet elérte a maximális hosszt',
  'chat.scroll_to_bottom': 'Görgetés alulra',
  'setup.invite_share_desc_html':
    'Kapcsolj össze vezeték nélkül több eszközt,<br>és hozz létre egy nagyszabású hangrendszert.<br>A kapcsolódáshoz használj hatjegyű meghívókódot.',
  'setup.play_together_desc_html':
    'Amikor a házigazda médiát játszik le,<br>minden csatlakoztatott eszköz szinkronban játszik.<br>Az összehangoláshoz nyomd meg a szinkronizálás gombot.',
  'setup.spatial_audio_desc_html':
    'Állítsd be minden eszköz szerepét.<br>Játszd le külön a bal és jobb csatornát,<br>és érezd a mélynyomó erőteljes basszusát.',
  'setup.advanced_audio_desc_html':
    'A házigazda beállításai szerint<br>zengetés, hangszínszabályzó, virtuális effektusok<br>és még sok más érvényesül az egész rendszerben.',
  'youtube.enter_link_desc_html': 'Privát videók és lejátszási listák nem játszhatók le.',

  // ─── System Audio Sharing ─────────────────────────────────────
  'system_audio.button': 'Rendszerhang',
  'system_audio.button_preparing': 'Megosztás előkészítése...',
  'system_audio.host_tab_only_tip': 'Csak arról a lapról, amelyik megnyitotta a szobát',
  'system_audio.sharing': 'Rendszerhang megosztása',
  'system_audio.receiving': 'Rendszerhang fogadása',
  'system_audio.owner_active': '{{name}} rendszerhangot oszt meg',
  'system_audio.host_active': 'A házigazda rendszerhangot oszt meg',
  'system_audio.owner_preparing': '{{name}} előkészíti a rendszerhang megosztását',
  'system_audio.pro_preparing': 'Rendszerhang megosztásának előkészítése',
  'system_audio.pro_releasing':
    'Az előző megosztásod még lezárás alatt áll\nPróbáld újra egy pillanat múlva',
  'system_audio.pro_publish_failed': 'Nem sikerült elindítani a rendszerhang megosztását',
  'system_audio.connection_unstable':
    '{{name}} rendszerhang-kapcsolata instabil\nÚjracsatlakozás folyamatban',
  'system_audio.capture_denied': 'Hangmegosztás megszakítva',
  'system_audio.no_audio_track':
    'A megosztási ablakban nem volt bekapcsolva a hang\nKapcsold be, és próbáld újra',
  'system_audio.no_audio_window':
    'Ebből az ablakból nem érhető el hang\nVálassz egy böngészőlapot vagy a teljes képernyőt',
  'system_audio.stop': 'Megosztás leállítása',
  'system_audio.stop_compact': 'Leállítás',
  'system_audio.started':
    'A rendszerhang kis késéssel érkezhet\nVedd a lehető leghalkabbra ezt a számítógépet',
  'system_audio.stopped': 'A rendszerhang megosztása véget ért\nA lejátszási lista folytatódik',
  'system_audio.ended': 'A rendszerhang megosztása véget ért',
  'system_audio.host_channel_locked': 'Rendszerhang megosztása közben nem módosíthatók a szerepek',
  'system_audio.effects_guest_only':
    'A rendszerhang aktív\nA hangeffektusok csak a résztvevők eszközeire érvényesek',
  'system_audio.volume_guest_only':
    'A rendszerhang aktív\nAz alkalmazás hangereje csak a résztvevők eszközeire érvényes',
  'system_audio.desktop_only':
    'Csak Chromium-alapú böngészőt (Chrome, Edge stb.) futtató számítógépeken érhető el',
  'system_audio.desktop_only_tip': 'Csak Chromium-alapú böngészőt futtató számítógépeken érhető el',
  'system_audio.receive_failed':
    'Nem sikerült fogadni a rendszerhangot\nKérd meg a házigazdát, hogy indítsa újra a megosztást',
  'system_audio.listener_unreached':
    'Néhány eszköz nem kapja meg a rendszerhangot\nÁllítsd le a megosztást, majd indítsd újra',
  'system_audio.remote_receive_limit':
    'A rendszerhang fogadása 2 óra után véget ért\nA folytatáshoz csatlakozz újra a szobához',
  'system_audio.device_limit':
    'A rendszerhang legfeljebb {{count}} eszközt támogat\nEz az eszköz is beleszámít',
  'system_audio.device_limit_stopped':
    'A rendszerhang megosztása leállt\n{{count}} eszköznél több csatlakozik',
  'system_audio.duration_limit_stopped':
    'A rendszerhang megosztása automatikusan véget ért\n2 óra után',
  'system_audio.duration_limit_soon':
    'A rendszerhang megosztása automatikusan véget ér\n5 perc múlva',
  'system_audio.connection_lost_stopped':
    'Megszakadt a kapcsolat, ezért a rendszerhang megosztása véget ért\nA folytatáshoz indítsd újra a megosztást',
  'system_audio.owner_only_stopped':
    'A rendszerhang megosztása véget ért\nCsak a szobatulajdonos oszthatja meg',

  // ─── Legal ────────────────────────────────────────────────────────
  'legal.title': 'Szolgáltatási tudnivalók',
  'legal.content_html':
    '<strong>Adatvédelmi szabályzat</strong><br><span data-legal-standard-storage>Azonos hálózaton a munkamenet tartalmának nagy része közvetlenül az eszközök között halad. A jelzéskiszolgáló csak rövid ideig dolgozza fel a szoba működéséhez, a hitelesítéshez és az újracsatlakozáshoz szükséges adatokat; egyes távoli vagy nagy munkamenetek adatai a Cloudflare-en keresztül haladnak. A távoli fájlok legfeljebb 24 óráig maradnak a Cloudflare privát tárhelyén; ideiglenes letöltési hozzáférést csak a szoba résztvevői kapnak. A MUSIXQUARE kizárólag a szolgáltatás nyújtása, működtetése és védelme érdekében fér hozzá az adatokhoz, elemzi vagy őrzi meg őket.</span><span data-legal-pro-storage>A PRO-szobák a működéshez szükséges munkamenet-, résztvevő-, lejátszásilista-, lejátszási és feltöltési állapotot a Cloudflare-en tárolják. A lejátszási lista eredeti fájljai a Cloudflare privát tárhelyén maradnak; csak a szoba résztvevői tölthetik le őket rövid élettartamú URL-címeken keresztül. A fájlok törlődnek, amikor egy szobaadminisztrátor eltávolítja őket a lejátszási listáról, vagy az üzemeltető törli a szoba adatait. A MUSIXQUARE kizárólag a szolgáltatás nyújtása, működtetése és védelme érdekében fér hozzá az adatokhoz, elemzi vagy őrzi meg őket.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">További információ</a><br><br><strong>Szerzői jogi közlemény</strong><br>A MUSIXQUARE-en keresztül megosztott tartalom az adott jogtulajdonosok tulajdona. A rendszerhang és a fájlok megosztása személyes használatra szolgál. A szerzői joggal védett tartalom jogosulatlan terjesztéséért vagy nyilvános közvetítéséért a felhasználó felel. A YouTube-megosztás a hivatalos lejátszási módot használja, a megtekintések és a jogkezelés pedig a szolgáltatás szabályzatait és a jogtulajdonosok beállításait követi. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">További információ</a><br><br><strong>Felelősségkizárás</strong><br>A MUSIXQUARE ingyenesen használható. Egyes funkciók külső szolgáltatásokra, például a YouTube-ra vagy a Cloudflare-re támaszkodnak, ezért azok módosulása vagy kiesése átmeneti korlátozásokat okozhat. A valós idejű hangszinkronizálás és a távoli megosztás minősége jelentősen változhat a hálózattól, a böngésző szabályaitól és az eszköz teljesítményétől függően. Wi-Fi nélkül mobiladat-forgalmi díjak merülhetnek fel. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">További információ</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Névjegy</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Állapot</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Történet</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Dizájn</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Fordítás</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default hu;
