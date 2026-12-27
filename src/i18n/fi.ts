/**
 * MUSIXQUARE — Finnish Translations
 *
 * Must cover every key defined in ko.ts.
 * TypeScript enforces completeness via Record<I18nKey, string>.
 */

import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const fi: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Muuta puhelimet, tabletit ja tietokoneet yhdeksi synkronoiduksi langattomaksi äänentoistojärjestelmäksi. Toista musiikkia, YouTube-sisältöä ja järjestelmän ääntä yhdessä suoraan selaimessa – ilman asennusta.',
  'app.start_failed': 'Sovellusta ei voitu käynnistää',
  'app.start_failed_hint': 'Tarkista internetyhteys ja yritä uudelleen.',
  'app.javascript_title': 'Ota JavaScript käyttöön',
  'app.javascript_required':
    'MUSIXQUARE vaatii JavaScriptin. Ota JavaScript käyttöön selaimen asetuksissa ja yritä uudelleen.',

  // ─── Common ──────────────────────────────────────────────────────
  'common.ok': 'OK',
  'common.cancel': 'Peruuta',
  'common.delete': 'Poista',
  'common.close': 'Sulje',
  'common.skip_to_content': 'Siirry sisältöön',
  'common.skip_to_chat': 'Siirry chattiin',
  'common.skip_to_settings': 'Siirry asetuksiin',
  'common.reset': 'Palauta',
  'common.clear_input': 'Tyhjennä kenttä',
  'common.refresh': 'Päivitä',
  'common.retry': 'Yritä taas',
  'common.later': 'Myöhemmin',
  'common.next': 'Seuraava',
  'common.start': 'Aloita',
  'common.info': 'Tietoja',
  'common.stay': 'Jää',
  'common.leave': 'Poistu',
  'common.stop': 'Pysäytä',
  'common.pause': 'Keskeytä',
  'setup.carousel_pause': 'Keskeytä diojen automaattinen vaihtuminen',
  'setup.carousel_dot_aria': 'Dia {{current}} (yhteensä {{total}})',
  'common.message': 'Viesti',
  'common.mix': 'Miksaus',
  'common.wait': 'Odota…',
  'common.guest': 'Vieras',
  'common.help': 'Ohje',
  'common.increase': 'Lisää',
  'common.decrease': 'Vähennä',
  'common.done': 'Valmis',
  'common.sync': 'Synkronoi',
  'common.on': 'Käytössä',
  'common.off': 'Ei käytössä',

  'screensaver.back': 'Takaisin MUSIXQUAREen',
  'screensaver.turn_on': 'Käynnistä näytönsäästäjä',
  'screensaver.name': 'Näytönsäästäjä',

  // ─── Account ─────────────────────────────────────────────────────
  'account.login_title': 'Kirjaudu sisään',
  'account.login_cancelled': 'Kirjautuminen peruutettiin',
  'account.login_failed': 'Kirjautuminen epäonnistui\nYritä uudelleen',
  'account.login_popup_blocked':
    'Selain esti kirjautumisikkunan\nSalli ponnahdusikkunat ja yritä uudelleen',
  'account.session_ended': 'Kirjautumisesi on vanhentunut\nKirjaudu sisään uudelleen',
  'account.welcome_back': 'Tervetuloa takaisin\n{{name}}',
  'account.login_message':
    'Kirjaudu Google-tilillä, jotta nimimerkkisi säilyy huoneesta toiseen. Voit jatkaa myös kirjautumatta.',
  'account.login_message_nickname': 'Kirjaudu Google-tilillä, jotta voit vaihtaa nimimerkkisi.',
  'account.google_continue': 'Jatka Google-tilillä',
  'account.terms': 'Käyttöehdot',
  'account.privacy': 'Tietosuoja',
  'account.unavailable': 'Kirjautuminen ei ole tilapäisesti käytettävissä. Voit jatkaa ilman sitä.',
  'account.still_unavailable':
    'Kirjautuminen ei ole vieläkään käytettävissä\nYritä myöhemmin uudelleen',
  'account.account_title': 'Tili',
  'account.stats_sessions_label': 'Istuntoihin liittymiset',
  'account.stats_listening_label': 'Kuunteluaika',
  'account.stats_tracks_label': 'Toistettu media',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} s',
  'account.stats_minutes_value': '{{minutes}} min',
  'account.stats_hours_minutes_value': '{{hours}} h {{minutes}} min',
  'account.change_nickname': 'Vaihda nimimerkki',
  'account.logout': 'Kirjaudu ulos',
  'account.delete_account': 'Poista tili',
  'account.nickname_title': 'Aseta nimimerkki',
  'account.nickname_message': 'Valitse MUSIXQUAREssa käyttämäsi nimimerkki.',
  'account.nickname_placeholder': 'Nimimerkki',
  'account.nickname_hint': 'Enintään 12 merkkiä',
  'account.nickname_required': 'Anna nimimerkki',
  'account.nickname_whitespace': 'Nimimerkissä ei voi olla välilyöntejä tai näkymättömiä merkkejä',
  'account.nickname_taken': 'Nimimerkki on jo käytössä',
  'account.nickname_saved': 'Nimimerkiksi vaihdettiin {{name}}',
  'account.action_failed': 'Tilin päivittäminen epäonnistui\nYritä uudelleen',
  'account.logout_failed': 'Uloskirjautuminen epäonnistui\nYritä uudelleen',
  'account.delete_confirm_title': 'Poistetaanko tilisi?',
  'account.delete_confirm_message':
    'Nimimerkkisi, kirjautumisistuntosi, kuuntelutilastosi ja tiliisi liitetyt huoneoikeudet poistetaan. Jos omistat PRO-huoneen, se sulkeutuu heti kaikilta, etkä voi avata sitä itse uudelleen. Huoneessa jaettuun sisältöön sovelletaan huoneen säilytyskäytäntöä.',
  'account.deleting': 'Tiliäsi poistetaan',
  'account.delete_pending':
    'Tiliäsi poistetaan\nPRO-oikeuksia siivotaan turvallisesti, ja poisto valmistuu automaattisesti',
  'account.deleted': 'Tilisi on poistettu',
  'account.delete_failed':
    'Ei voitu varmistaa, poistettiinko tilisi\nAvaa tili-ikkuna hetken kuluttua uudelleen ja tarkista',
  'common.previous': 'Edellinen dia',
  'common.next_desc': 'Seuraava dia',
  'common.volume_percent': 'Äänenvoimakkuus: {{val}} %',
  'common.youtube_device_volume':
    'Säädä YouTuben äänenvoimakkuutta laitteen äänenvoimakkuuspainikkeilla',
  'common.muted': 'Mykistetty',
  'common.original': 'Alkuperäinen',
  'common.left': 'Vasen',
  'common.right': 'Oikea',
  'common.woofer': 'Bassokaiutin',
  'common.revoke': 'Peru oikeudet',
  'common.system': 'Järjestelmä',
  'common.unknown': 'Tuntematon',
  'common.youtube_video': 'YouTube-video',
  'common.peer': 'Vertaislaite',

  // ─── Navigation ──────────────────────────────────────────────────
  'nav.home': 'Aloitus',
  'nav.home_new_chat': 'Aloitus, uusia chat-viestejä',
  'nav.playlist': 'Soittolista',
  'nav.settings': 'Asetukset',
  'nav.help': 'Ohje',
  'nav.connect': 'Yhteys',
  'nav.main_menu': 'Päävalikko',
  'nav.playlist_compact': 'Soittolista',
  'nav.connect_compact': 'Yhteys',
  'nav.settings_compact': 'Asetukset',
  'nav.go_home': 'Siirry aloitukseen',

  // ─── Player ──────────────────────────────────────────────────────
  'player.no_media': 'Mitään mediaa ei toisteta',
  'player.select_file_hint': 'Valitse tiedosto tai tarkista soittolista',
  'player.wait_for_media_hint': 'Käynnistetty media toistetaan synkronoidusti',
  'player.visualizer': 'Äänen visualisointi',
  'player.seek': 'Toistokohta',
  'player.seek_unavailable_system_audio':
    'Toistokohtaa ei voi siirtää, kun järjestelmän ääntä jaetaan',
  'player.live': 'Suora',
  'player.go_live': 'Siirry suoraan lähetykseen',
  'player.volume': 'Äänenvoimakkuus',
  'player.toggle_mute': 'Mykistä',
  'player.fullscreen': 'Koko näyttö',
  'player.prev_track': 'Edellinen kappale',
  'player.next_track': 'Seuraava kappale',
  'player.play_aria': 'Toista',
  'player.repeat_off_aria': 'Uudelleentoisto pois käytöstä',
  'player.repeat_all_aria': 'Kaikkien kappaleiden uudelleentoisto',
  'player.repeat_one_aria': 'Nykyisen kappaleen uudelleentoisto',
  'player.syncing_aria': 'Synkronoidaan',
  'player.playback_control_required_tip': 'Toiston hallintaoikeus vaaditaan',
  'player.media_management_required_tip': 'Median hallintaoikeus vaaditaan',
  'player.not_ready_tip': 'Ei vielä valmis',
  'player.track_unplayable_tip': 'Tätä kappaletta ei voi toistaa',
  'player.volume_locked_tip':
    'Poista asetusten synkronointi käytöstä, jos haluat muuttaa vain tätä laitetta',
  'player.playback_control_checking_tip': 'Tarkistetaan toiston hallintaoikeutta',
  'player.media_management_checking_tip': 'Tarkistetaan median hallintaoikeutta',
  'player.admin_permission_checking_tip': 'Tarkistetaan ylläpitäjäoikeuksia',
  'player.shuffle_mode': 'Satunnaistoisto',
  'player.sync_compact': 'Synkronoi',
  'player.sync_aria': 'Synkronoi',
  'player.syncing_compact': 'Synk…',
  'player.play_media': 'Toista mediaa',
  'player.play_media_compact': 'Media',
  'player.play_media_action': 'Toista mediaa',
  'player.add_media': 'Lisää mediaa',
  'player.play_start': 'Lisää soittolistalle',
  'player.select_media': 'Valitse toistettava media',
  'player.play_together': 'Toista synkronoidusti',
  'player.play_speakers': 'Käytä kaiuttimena',
  'player.auto_sync_label': 'Automaattinen (ms)',
  'player.manual_sync_label': 'Manuaalinen synkronointi (ms)',
  'player.manual_sync_hint':
    'Paina +, jos tämän laitteen ääni on jäljessä, tai -, jos se on edellä',

  // ─── Playlist ────────────────────────────────────────────────────
  'playlist.jump_to_current': 'Siirry parhaillaan toistettavaan kappaleeseen',
  'playlist.item_tracks_aria': 'Kappaleet soittolistassa {{title}}',
  'playlist.reorder_handle': 'Siirrä kohdetta {{title}}, sijainti {{position}}',
  'playlist.move_up': 'Siirrä ylös',
  'playlist.move_down': 'Siirrä alas',
  'playlist.reorder_position': '{{title}}, sijainti {{position}}/{{total}}',
  'playlist.reorder_lifted':
    'Nostettu. {{title}}, sijainti {{position}}/{{total}}. Siirrä nuolinäppäimillä tai painikkeilla Siirrä ylös ja Siirrä alas, ja pudota painamalla kahvaa uudelleen.',
  'playlist.reorder_dropped': 'Pudotettu. {{title}}, sijainti {{position}}/{{total}}',
  'playlist.reorder_cancelled':
    'Järjestyksen muutos peruutettiin. {{title}}, sijainti {{position}}/{{total}}',
  'playlist.reorder_failed': 'Kappaleen siirto epäonnistui',
  'playlist.repeat_all': 'Kaikkien kappaleiden uudelleentoisto käytössä',
  'playlist.repeat_one': 'Nykyisen kappaleen uudelleentoisto käytössä',
  'playlist.repeat_off': 'Uudelleentoisto pois käytöstä',
  'playlist.shuffle_on': 'Satunnaistoisto käytössä',
  'playlist.shuffle_off': 'Satunnaistoisto pois käytöstä',
  'playlist.empty_hint': 'Ei vielä mediaa',
  'playlist.loading_info': 'Ladataan kappaleen tietoja…',
  'playlist.sub_load_failed': 'Videon tietoja ei voitu ladata. Yritä uudelleen painamalla',
  'playlist.select_track': 'Valitse {{title}}',
  'playlist.select_mode_hint': 'Valitse tämä kappale ja siirry valintatilaan',
  'playlist.deselect_all': 'Poista kaikki valinnat',
  'playlist.select_all': 'Valitse kaikki',
  'playlist.selected_count': '{{count}} valittu',
  'playlist.slots_title': 'Useita soittolistoja',
  'playlist.slots_subtitle':
    'Voit käyttää useita soittolistoja ja vaihtaa nopeasti kappalekokoelmasta toiseen.',
  'playlist.slot_tracks': '{{count}} kappaletta',
  'playlist.move_title': 'Siirrä {{count}} kappaletta',
  'playlist.copy_action': 'Kopioi',
  'playlist.move_action': 'Siirrä',
  'playlist.video_fallback': 'Ladataan…',
  'playlist.track_fallback': 'Kappale {{idx}}',
  'playlist.video_number': 'Video {{idx}}',
  'playlist.deferred_load_hint': 'Lataa koko kappalelista aloittamalla toisto',
  'playlist.host_answer_pending':
    'Odotetaan isäntälaitteen vastausta\nPyyntösi voi toteutua myöhemmin',
  'playlist.queue_full': 'Soittolista on täynnä',
  'playlist.mutation_retry': 'Soittolista muuttui\nYritä uudelleen',
  'transfer.host_busy': 'Isäntä käsittelee toista tiedostoa\nYritä pian uudelleen',

  // ─── Role ────────────────────────────────────────────────────────
  'role.center_placement': 'Sijoita laite keskelle',
  'role.left_placement': 'Sijoita laite vasemmalle',
  'role.right_placement': 'Sijoita laite oikealle',
  'role.subwoofer_placement': 'Sijoita laite paikkaan, jossa basso kuuluu hyvin',

  // ─── Settings ────────────────────────────────────────────────────
  'settings.theme': 'Teema',
  'settings.ui_sounds': 'Käyttöliittymän äänet',
  'settings.sync_settings': 'Asetusten synkronointi',
  'settings.sync_settings_desc':
    'Laitteet, joissa tämä asetus on käytössä, synkronoivat äänenvoimakkuuden ja äänitehosteet.',
  'settings.audio_locked_desc':
    'Poista asetusten synkronointi käytöstä, jos haluat muuttaa vain tätä laitetta.',
  'settings.audio_lock_checking_desc': 'Tarkistetaan ylläpitäjäoikeuksia.',
  'settings.virtual_effects_title': 'Virtuaalitehosteet',
  'settings.virtual_effects_desc':
    'Käytä äänessä keinotekoisesti luotuja tehosteita. Tämä voi aiheuttaa voimakasta säröä.',
  'settings.virtual_effect_bass': 'Basso',
  'settings.virtual_effect_treble': 'Diskantti',
  'settings.virtual_effect_surround': 'Tilaääni',
  'settings.language_desc': 'Valitse kieli tai käytä järjestelmän kieltä.',
  'settings.theme_desc': 'Valitse vaalea tai tumma teema.',
  'player.visualizer_mode_hint': 'Valitse, miten ääni visualisoidaan.',
  'player.visualizer_help':
    'Vaihda ympyrän ja spektrin välillä painamalla äänen visualisointia aloituksessa.',
  'settings.ui_sounds_desc':
    'Ota ilmoitus-, liittymis-, poistumis- ja kosketusäänet käyttöön tai poista ne käytöstä.',
  'settings.reverb_desc': 'Säädä äänen kaikua ja resonanssia.',
  'settings.eq_desc': 'Säädä äänen sävyä. Käytä yhdessä äänenvoimakkuuden säädön kanssa.',
  'settings.surround_desc': 'Lisää kanavien erottelua ja tee äänestä ympäröivämpi.',
  'settings.bass_desc': 'Luo matalia taajuuksia voimakkaampaa vaikutelmaa varten.',
  'settings.exciter_desc': 'Luo erittäin korkeita taajuuksia selkeyden lisäämiseksi.',
  'settings.role_center_desc': 'Tämä laite toimii keskikaiuttimena.\nSijoita se keskelle.',
  'settings.role_left_desc': 'Tämä laite toimii vasempana kaiuttimena.\nSijoita se vasemmalle.',
  'settings.role_right_desc': 'Tämä laite toimii oikeana kaiuttimena.\nSijoita se oikealle.',
  'settings.role_subwoofer_desc':
    'Tämä laite toimii bassokaiuttimena.\nSijoita se paikkaan, jossa basso kuuluu hyvin.',
  'settings.dark': 'Tumma',
  'settings.light': 'Vaalea',
  'player.visualizer_circular': 'Ympyrä',
  'player.visualizer_spectrum': 'Spektri',
  'settings.language': 'Kieli · Language',
  'settings.language_select': 'Valitse',
  'settings.language_system': 'Järjestelmä',
  'settings.language_dialog_title': 'Valitse kieli',
  'settings.help_translate': 'Auta kääntämään',
  'settings.language_select_aria': 'Avaa kieliluettelo',
  'settings.language_manual_aria': 'Valitse kieli manuaalisesti',
  'settings.language_system_aria': 'Käytä järjestelmän kieltä',
  'settings.advanced_audio': 'Äänen lisäasetukset',
  'settings.spatial_audio': 'Tilaääni',
  'settings.reverb_title': 'Kaiku',
  'settings.rvb_studio': 'Studio',
  'settings.rvb_arena': 'Areena',
  'settings.rvb_advanced': 'Käsisäätö',
  'settings.rvb_off': 'Ei käytössä',
  'settings.reverb_mix': 'Kaiun määrä',
  'settings.reverb_decay': 'Kaiun vaimeneminen',
  'settings.reverb_predelay': 'Kaiun esiviive',
  'settings.reverb_lowcut': 'Kaiun ylipäästö',
  'settings.reverb_highcut': 'Kaiun alipäästö',
  'settings.decay_time': 'Vaimenemisaika',
  'settings.predelay': 'Esiviive',
  'settings.eq_title': 'Taajuuskorjain',
  'settings.eq_band_aria': 'Taajuuskorjain {{freq}}',
  'settings.eq_bright': 'Kirkas',
  'settings.eq_warm': 'Lämmin',
  'settings.eq_advanced': 'Käsisäätö',
  'settings.eq_off': 'Ei käytössä',
  'settings.lowpass': 'Alipäästö',
  'settings.highpass': 'Ylipäästö',
  'settings.surround_title': 'Virtuaalinen tilaääni',
  'settings.bass_title': 'Virtuaalinen basso',
  'settings.exciter_title': 'Virtuaalinen diskantti',
  'settings.subwoofer_adjust': 'Bassokaiuttimen rajataajuus',
  'settings.subwoofer_cutoff': 'Bassokaiuttimen rajataajuus',
  'settings.default_0pct': 'Oletus 0 %',
  'settings.default_01s': 'Oletus 0,1 s',
  'settings.default_20khz': 'Oletus 20,0 kHz',
  'settings.default_20hz': 'Oletus 20 Hz',
  'settings.default_120hz': 'Oletus 120 Hz',
  'settings.default_5s': 'Oletus 5,0 s',
  'settings.invite_code': 'Kutsukoodi',
  'settings.leave_session': 'Poistu istunnosta',
  'connect.rename_reserved': 'Tämä nimimerkki on varattu',
  'connect.rename_profanity': 'Nimimerkissä on sopimattomia sanoja',
  'settings.invite_share': 'Kutsu ja jaa',
  'settings.subtab.general': 'Yleiset',
  'settings.subtab.audio': 'Ääni',
  'settings.subtab.connect': 'Yhteys',
  'settings.subtab.help': 'Ohje',

  // ─── Connect ───────────────────────────────────────────────────
  'connect.qr_title': 'Kutsu QR-koodilla tai linkillä',
  'connect.invite_qr_aria': 'Kutsun QR-koodi',
  'connect.device_list': 'Yhdistettyjä laitteita: {{count}}',
  'connect.administrator_list': 'Ylläpitäjiä: {{count}}',
  'connect.room_owner_role': 'Huoneen omistaja',
  'connect.administrator_role': 'Ylläpitäjä',
  'connect.administrator_offline': 'Offline-tilassa',
  'connect.administrator_settings_aria': 'Muokkaa käyttäjän {{name}} ylläpitäjäoikeuksia',
  'connect.administrator_revoke_aria': 'Peru käyttäjän {{name}} ylläpitäjäoikeudet',
  'connect.administrator_grant_aria': 'Myönnä ylläpitäjäoikeudet käyttäjälle {{name}}',
  'connect.kick_member_aria': 'Poista {{name}}',
  'connect.kick_device_aria': 'Poista {{name}}',
  'connect.administrator_revoke_title': 'Perutaanko käyttäjän {{name}} ylläpitäjäoikeudet?',
  'connect.administrator_revoke_message': 'Käyttäjää ei poisteta huoneesta.',
  'connect.permissions_title': 'Käyttäjän {{name}} oikeudet',
  'connect.permission_media_add': 'Hallitse mediaa',
  'connect.permission_playback_control': 'Hallitse toistoa',
  'connect.permission_members_kick': 'Poista jäseniä',
  'connect.permission_chat_notice': 'Julkaise chat-ilmoituksia',
  'connect.permission_inherited': 'Sisältyy',
  'connect.kick_member_message': 'Poistetaanko kaikki nimellä {{name}} yhdistetyt laitteet?',
  'connect.device_toggle': 'Käyttäjän {{name}} yhdistetyt laitteet',
  'connect.device_label': 'Laite ({{platform}}, {{code}})',
  'connect.device_label_other': 'Muu laite ({{code}})',
  'connect.current_device': 'Tämä laite',
  'connect.no_session': 'Aloita ensin istunto',
  'connect.generating_qr': 'Luodaan QR-koodia…',
  'connect.qr_load_failed': 'QR-koodia ei voitu ladata',
  'connect.kick_title': 'Poista laite',
  'connect.kick_member_title': 'Poista osallistuja',
  'connect.kick_message': 'Poistetaanko {{name}} istunnosta?',
  'connect.kick_yes': 'Poista',
  'connect.kick_no': 'Ei',
  'connect.kicked_title': 'Poistettu',
  'connect.kicked_message': 'Isäntä tai ylläpitäjä poisti sinut tästä huoneesta.',
  'connect.copy_invite_link': 'Kopioi kutsulinkki',
  'connect.link_copied': 'Kutsulinkki kopioitu',
  'connect.code_copied': 'Kutsukoodi kopioitu',
  'connect.room_password_title': 'Huoneen salasana',
  'connect.room_password_on': 'Salasana käytössä',
  'connect.room_password_show': 'Näytä salasana',
  'connect.room_password_hide': 'Piilota salasana',
  'connect.room_password_copied': 'Huoneen salasana kopioitu',
  'connect.room_password_invalid': 'Anna 8 numeroa',
  'connect.room_password_disabled': 'Osallistujat eivät enää tarvitse huoneen salasanaa',
  'connect.room_password_apply_pending': 'Uusi salasana tulee voimaan, kun yhteys palautuu',
  'connect.change_not_saved': 'Huoneen asetukset muuttuivat, joten mitään ei tallennettu',
  'connect.pin_enabled_removed_message':
    'Isäntä asetti huoneelle salasanan. Anna se, niin voit liittyä uudelleen.',
  'connect.pin_changed_removed_message':
    'Isäntä vaihtoi huoneen salasanan. Anna uusi salasana, niin voit liittyä uudelleen.',
  'connect.signaling_healthy': 'Huonepalvelin on käytettävissä',
  'connect.signaling_expired': 'Huoneyhteys päättyi',
  'connect.signaling_expired_detail':
    'Aika yhdistää tähän huoneeseen uudelleen on päättynyt.\nNykyinen toisto jatkuu. Jos liityt uudelleen, yhteytesi nykyiseen istuntoon katkaistaan ja toisto pysähtyy.',
  'connect.signaling_rejoin': 'Liity uudelleen',
  'connect.signaling_recovering': 'Yhdistetään uudelleen…',
  'connect.signaling_failed': 'Palvelinyhteys epäonnistui',
  'connect.signaling_recover_action': 'Yhdistä taas',
  'connect.signaling_recovery_wait': 'Tarkistetaan huonepalvelin uudelleen.',
  'connect.signaling_reconnecting': 'Yhdistetään uudelleen huonepalvelimeen · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Yhteys huonepalvelimeen palautui.',
  'connect.signaling_exhausted':
    'Huonepalvelin ei vastaa.\nUudet osallistujat eivät voi muodostaa yhteyttä.',
  'connect.signaling_exhausted_device':
    'Tämä laite ei saa yhteyttä huonepalvelimeen.\nTarkista internetyhteys.',
  'connect.signaling_retry': 'Yritä taas',
  'connect.signaling_restart': 'Käynnistä istunto uudelleen',
  'connect.signaling_new_room': 'Luo uusi huone',

  // ─── Setup ───────────────────────────────────────────────────────
  'setup.host_button': 'Luo huone',
  'setup.guest_button': 'Liity huoneeseen',
  'setup.demo_button': 'Tutustu palveluun',
  'demo.prompt_title': 'Tutustu MUSIXQUAREen',
  'demo.prompt_message': 'Tervetuloa! Haluatko lyhyen esittelyn ominaisuuksista?',
  'demo.prompt_cta': 'Aloita esittely',
  'demo.prompt_later': 'Myöhemmin',
  'demo.try_later_toast': 'Voit avata esittelyn milloin tahansa Ohje-välilehdeltä',
  'demo.track_info': 'Kappaleen tiedot',
  'demo.exit': 'Poistu esittelystä',
  'demo.credit': 'Esittelykappale',
  'demo.role_title': 'Aseta tämän laitteen rooli',
  'demo.effects_title': 'Kokeile tehosteita',
  'demo.reverb': 'Kaiku',
  'demo.bass_boost': 'Lisäbasso',
  'demo.treble_boost': 'Lisädiskantti',
  'demo.surround': 'Tilaääni',
  'demo.role_bass_short': 'Basso',
  'demo.role_center_short': 'Keski',
  'demo.step_nav_label': 'Esittelyn vaiheet',
  'demo.step_connect': '1. Yhdistä',
  'demo.step_role': '2. Aseta rooli',
  'demo.step_effects': '3. Tehosteet',
  'demo.step_finish': '4. Lopeta',
  'demo.session_title': 'Huoneesi: {{code}}',
  'demo.session_subtitle': 'Voit kutsua toisen laitteen milloin tahansa.',
  'demo.session_body_connected':
    'Yhdistettyjä laitteita on nyt {{count}}.\nAseta jokaiselle laitteelle rooli.',
  'demo.session_body_alone': 'Vain tämä laite on nyt yhdistetty.\nKutsu toinen laite mukaan.',
  'demo.effects_step_title': 'Muokkaa ääni mieleiseksesi.',
  'demo.effects_step_subtitle': 'Voit hienosäätää näitä tehosteita milloin tahansa Asetuksissa.',
  'demo.finish_step_title': 'Kaikki on valmista!',
  'demo.finish_step_subtitle': 'Aloita heti ja toista yhdessä.',
  'demo.track_list_label': 'Esittelyn kappalelista',
  'demo.host_only_exit': 'Vain isäntä voi painaa tätä',
  'demo.host_only_tip': 'Vain isännälle',
  'demo.host_ended': 'Isäntä lopetti esittelyn',
  'demo.external_playback_stopped': 'Esittely pysäytti YouTuben tai järjestelmän äänen toiston',
  'setup.how_to_connect': 'Yhdistäminen',
  'setup.set_role': 'Aseta tämän laitteen rooli',
  'setup.what_sound': 'Mitä tämän laitteen pitäisi toistaa?',
  'setup.change_later': 'Voit muuttaa tätä milloin tahansa Asetuksissa.',
  'setup.welcome_title': 'Tervetuloa',
  'setup.join_session_subtitle': 'Olet liittymässä huoneeseen {{code}}.',
  'setup.select_role': 'Valitse rooli',
  'setup.select_role_alt': 'Valitse rooli',
  'setup.greeting': 'Hei!',
  'setup.hello_select_role': 'Luo huone tai liity huoneeseen.',
  'setup.enter_code': 'Anna 6-numeroinen kutsukoodi',
  'setup.enter_host_code': 'Anna kutsukoodi',
  'setup.enter_host_code_alt': 'Skannaa QR-koodi tai anna koodi.',
  'setup.scan_qr': 'Skannaa QR-koodi',
  'setup.camera_permission_denied':
    'Kameran käyttöoikeus on evätty\nSalli se selaimen asetuksissa tai anna koodi',
  'setup.camera_not_found': 'Käytettävissä olevaa kameraa ei löytynyt\nAnna koodi',
  'setup.camera_unavailable': 'Kameraa ei voitu käynnistää\nAnna koodi',
  'setup.camera_stream_stalled':
    'Kameran esikatselu ei käynnistynyt\nAvaa palvelu selaimessa tai anna koodi',
  'setup.connect_devices': 'Aloita yhdistämällä muut laitteesi.',
  'setup.enter_code_connect': 'Kutsukoodi',
  'setup.last_step': 'Aloitetaan!',
  'setup.joining': 'Liitytään…',
  'setup.six_digit_enter': 'Anna 6-numeroinen luku',

  // ─── Help ────────────────────────────────────────────────────────
  'help.need_help': 'Tarvitsetko apua?',
  'help.install_app': 'Asenna verkkosovellus',
  'help.local_recommended': 'Lähiverkkoa suositellaan',
  'help.connect_all_wifi': 'Saman verkon yhteydet ovat luotettavimpia',
  'help.local_file': 'Valitse paikallinen tiedosto',
  'help.load_local': 'Paikallinen tiedosto',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'YouTube-tilassa rooliasetukset ja äänitehosteet eivät ole käytettävissä.',
  'help.media_synced_detail':
    'Valittu media toistetaan samanaikaisesti kaikilla yhdistetyillä laitteilla.',
  'help.wifi_hotspot': 'Myös yhteyspiste voi liittää kaikki samaan verkkoon',

  // ─── Chat ────────────────────────────────────────────────────────
  'chat.title': 'Chat',
  'chat.open': 'Avaa chat',
  'chat.open_unread': 'Avaa chat, lukemattomia viestejä: {{count}}',
  'chat.placeholder': 'Viesti tai ”/” komentoja varten…',
  'chat.input_label': 'Chat-viesti',
  'chat.send': 'Lähetä viesti',
  'chat.start': 'Aloita lähettämällä viesti!',

  // ─── Chat Commands ──────────────────────────────────────────────
  'chat.muted_placeholder': 'Chat-oikeuttasi on rajoitettu',
  'chat.cmd_frozen': 'Chat on jäädytetty',
  'chat.cmd_unfrozen': 'Chatin jäädytys on poistettu',
  'chat.cmd_frozen_blocked': 'Chat on tällä hetkellä jäädytetty',
  'chat.cmd_muted': '{{name}} ei voi enää lähettää chat-viestejä',
  'chat.cmd_unmuted': '{{name}} voi taas lähettää chat-viestejä',
  'chat.cmd_clear': 'Chat on tyhjennetty',
  'chat.cmd_filter_on': 'Kirosanasuodatin käytössä',
  'chat.cmd_filter_off': 'Kirosanasuodatin pois käytöstä',
  'chat.cmd_slowmode_on': 'Hidas tila: viestien välillä {{sec}} sekuntia',
  'chat.cmd_slowmode_off': 'Hidas tila pois käytöstä',
  'chat.cmd_slowmode_wait': 'Odota {{sec}} sekuntia ennen lähettämistä',
  'chat.cmd_notice_prefix': 'Ilmoitus',
  'chat.cmd_notice_off': 'Ilmoitus on poistettu kaikilta',
  'chat.notice_close_title': 'Sulje ilmoitus',
  'chat.notice_close_message': 'Jos poistat ilmoituksen kaikilta, se katoaa myös muiden näytöiltä.',
  'chat.notice_close_here': 'Vain omalta näytöltäni',
  'chat.notice_close_everyone': 'Poista kaikilta',
  'chat.system_sender': 'JÄRJESTELMÄ',
  'chat.bot_unavailable': 'BOT on käytettävissä vain PRO-huoneissa',
  'chat.bot_processing': 'BOT käsittelee pyyntöä…',
  'chat.bot_busy': 'Lähetä se uudelleen, kun nykyinen pyyntö on valmis',
  'chat.bot_completed': 'BOT-pyyntö valmistui',
  'chat.bot_failed': 'BOT ei pystynyt suorittamaan pyyntöä',
  'chat.bot_no_results':
    'Sopivaa kappaletta ei löytynyt. Kirjoita sekä kappaleen että esittäjän nimi',
  'chat.bot_not_run':
    'En suorittanut pyyntöä. Kokeile esimerkiksi "lisää kaksi jazzkappaletta" tai "soita seuraava kappale"',
  'chat.bot_remove_by_number':
    'Jos haluat poistaa vain osan kappaleista, kirjoita niiden numerot, esimerkiksi "remove track 3"',
  'chat.bot_clear_hint': 'Jos haluat poistaa kaikki, kirjoita "clear the playlist"',
  'chat.bot_track_missing': 'Soittolistalla ei ole kappaletta tällä numerolla',
  'chat.bot_playlist_missing': 'Tämä soittolista ei ole käytettävissä',
  'chat.bot_cleared': 'Soittolista tyhjennetty. Poistettuja kappaleita: {{count}}',
  'chat.bot_list_empty': 'Soittolista on jo tyhjä',
  'chat.bot_playing': 'Aloitetaan toisto',
  'chat.bot_playing_track': 'Toistetaan kappale {{number}}',
  'chat.bot_paused': 'Toisto keskeytetty',
  'chat.bot_next': 'Siirrytään seuraavaan kappaleeseen',
  'chat.bot_added_tracks': 'BOT lisäsi kappaleita: {{count}}',
  'chat.bot_added_and_playing': 'BOT lisäsi kappaleita: {{count}}. Toisto aloitettiin',
  'chat.bot_rate_limited': 'BOT-pyyntöjen raja täyttyi. Odota {{duration}} ja yritä uudelleen',
  'chat.decode_skip_system_message':
    'Tätä kappaletta ei voi toistaa, siirrytään seuraavaan kappaleeseen.',
  'chat.large_track_playback_system_message':
    'Tämä kappale on erittäin suuri, joten sen käytössä voi esiintyä viiveitä.',
  'chat.large_local_track_system_message':
    'Tiedosto on erittäin suuri, eikä kappale välttämättä toistu kaikilla laitteilla.',
  'chat.device_track_unavailable_system_message': 'Tämä laite ei voi toistaa nykyistä kappaletta.',
  'chat.system_audio_started_system_message':
    'Järjestelmän äänen jakaminen aloitettiin. Muut laitteet toistavat äänen pienellä viiveellä. Kaikumisen välttämiseksi säädä jakavan tietokoneen äänenvoimakkuus mahdollisimman pieneksi.',
  'chat.system_audio_stopped_system_message':
    'Järjestelmän äänen jakaminen päättyi. Lisää jakaneen tietokoneen äänenvoimakkuutta, jotta se voi taas toimia kaiuttimena.',
  'chat.remote_upload_limited_system_message':
    'Tiedostojen lähetysraja täyttyi\nEtäosallistujat voivat kuunnella, kun isäntä odottaa enintään tunnin ja yrittää uudelleen',
  'chat.remote_storage_quota_system_message':
    'Etäjaon tallennusraja täyttyi.\nEtäosallistujat voivat kuunnella, kun isäntä odottaa enintään tunnin ja yrittää uudelleen.',
  'chat.remote_upload_failed_system_message':
    'Tiedoston etälähetys epäonnistui\nEtäosallistujat voivat kuunnella, kun isäntä toistaa sen uudelleen',
  'chat.remote_file_too_large_system_message':
    'Tiedosto on yli 200 MB, joten sitä ei voi vastaanottaa',
  'chat.host_background_system_message': 'Isäntä on taustalla. Huone voi toimia epävakaasti',
  'chat.host_unresponsive_system_message': 'Isäntälaite ei vastaa. Huone voi toimia epävakaasti',
  'chat.host_back_system_message': 'Isäntä palasi',
  'chat.network_lost_system_message': 'Tämä laite on offline-tilassa. Tarkista internetyhteys',
  'chat.network_back_system_message': 'Yhteys isäntään on palautunut',
  'chat.missed_while_disconnected': 'Yhteyskatkon aikana lähetettyjä viestejä ei voi näyttää',
  'chat.pinned_close': 'Sulje ilmoitus',
  'chat.cmd_whisper_from': 'Yksityisviesti käyttäjältä {{name}}',
  'chat.cmd_whisper_to': 'Yksityisviesti käyttäjälle {{name}}',
  'chat.preview_whisper_from': 'Yksityinen · {{name}}',
  'chat.preview_whisper_to': 'Yksit. saaja {{name}}',
  'chat.cmd_target_not_found': 'Osallistujaa ei löytynyt: {{target}}',
  'chat.cmd_no_permission': 'Sinulla ei ole oikeutta tähän',
  'chat.not_applied':
    'Äsken lähettämäsi ei mennyt perille huoneeseen\nYritä hetken kuluttua uudelleen',
  'chat.whisper_not_delivered':
    'Toisen osallistujan yhteys on katkennut, joten yksityisviestiä ei toimitettu',
  'chat.cmd_self_refused': 'Et voi käyttää tätä komentoa itseesi',
  'chat.cmd_kick_protected': 'Isäntää ja ylläpitäjiä ei voi poistaa',
  'chat.cmd_kick_protected_pro': 'Huoneen omistajaa ja ylläpitäjiä ei voi poistaa',
  'chat.cmd_nick_changed': 'Nimimerkiksi vaihdettiin {{name}}',
  'chat.cmd_already_op': '{{name}} on jo ylläpitäjä',
  'chat.cmd_not_op': '{{name}} ei ole ylläpitäjä',
  'chat.cmd_op_granted': '{{name}} on nyt ylläpitäjä',
  'chat.cmd_op_revoked': '{{name}} ei ole enää ylläpitäjä',
  'chat.cmd_op_pro': 'PRO-huoneissa huoneen omistaja valitsee ylläpitäjät Yhteys-välilehdellä',
  'chat.cmd_help_title': 'Käytettävissä olevat komennot',
  'chat.cmd_help_target_hint':
    '* Kirjoita kohtaan [osallistuja] numero tai nimimerkki, jonka näet komennolla /users (esim. #1)',
  'chat.cmd_unknown': 'Tuntematon komento: /{{cmd}}',
  'chat.cmd_usage': 'Käyttö: {{usage}}',
  'chat.cmd_users_title': 'Yhdistetyt osallistujat',
  'chat.cmd_users_me': 'minä',

  // ─── Command usage & description (i18n) ────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [pyyntö]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 sekuntia]',
  'chat.cmd_u_w': '/w [osallistuja] [viesti]',
  'chat.cmd_u_whisper': '/whisper [osallistuja] [viesti]',
  'chat.cmd_u_notice': '/notice [viesti | off]',
  'chat.cmd_u_nick': '/nick [uusi nimi]',
  'chat.cmd_u_kick': '/kick [osallistuja]',
  'chat.cmd_u_op': '/op [osallistuja]',
  'chat.cmd_u_deop': '/deop [osallistuja]',
  'chat.cmd_u_mute': '/mute [osallistuja]',
  'chat.cmd_u_unmute': '/unmute [osallistuja]',
  'chat.cmd_d_help': 'Komentoluettelo',
  'chat.cmd_list_aria': 'Komentoluettelo',
  'chat.cmd_d_users': 'Näytä yhdistetyt osallistujat',
  'chat.cmd_d_bot': 'Pyydä tekoälyä hallitsemaan soittolistaa',
  'chat.cmd_d_clear': 'Tyhjennä chat-historia kaikilta',
  'chat.cmd_d_screensaver': 'Avaa näytönsäästäjä',
  'chat.cmd_d_filter': 'Kirosanasuodatin',
  'chat.cmd_d_freeze': 'Jäädytä chat',
  'chat.cmd_d_slowmode': 'Hidas tila (0\u00a0=\u00a0pois)',
  'chat.cmd_d_w': 'Yksityisviesti',
  'chat.cmd_d_notice': 'Ilmoitus',
  'chat.cmd_d_nick': 'Vaihda nimimerkki (vaatii kirjautumisen)',
  'chat.cmd_d_kick': 'Poista osallistuja',
  'chat.cmd_d_op': 'Myönnä ylläpitäjäoikeudet',
  'chat.cmd_d_deop': 'Peru ylläpitäjäoikeudet',
  'chat.cmd_d_mute': 'Rajoita osallistujan chatia',
  'chat.cmd_d_unmute': 'Palauta osallistujan chat-oikeus',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Järjestelmän vianmääritystiedot',
  'chat.debug_copied': 'Vianmääritystiedot kopioitu\nLähetä ne kehittäjälle, jos löysit virheen',
  'chat.seek_to': 'Siirry kohtaan {{time}}',
  'chat.seek_past_end': 'Kappale on lyhyempi kuin {{time}}',
  'chat.copied': 'Chat-viesti kopioitu',
  'chat.copy_hint': 'Kopioi tämä chat-viesti painamalla Enter',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Anna YouTube-linkki',
  'youtube.enter_source': 'YouTube-linkki tai hakusana',
  'youtube.enter_link_prompt': 'Anna YouTube-linkki tai hakusana',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Katso YouTubea yhdessä',
  'youtube.ready': 'YouTube on valmis!\nPaina Toista',
  'youtube.thumbnail': 'YouTube-videon esikatselukuva',
  'youtube.load_fail': 'YouTuben lataaminen epäonnistui\nTarkista internetyhteys',
  'youtube.video_unavailable': 'Video ei ole käytettävissä, siirrytään seuraavaan kappaleeseen',
  'youtube.device_unavailable': 'Tämä laite ei voi toistaa tätä videota',
  'youtube.device_unavailable_next':
    'Tämä laite ei voi toistaa tätä videota\nKokeile seuraavaa kappaletta',
  'youtube.video_unplayable': 'Tätä videota ei voi toistaa',
  'youtube.load_timeout': 'YouTuben lataaminen aikakatkaistiin\nYritä uudelleen',
  'youtube.invalid_link': 'Virheellinen YouTube-linkki',
  'youtube.effects_disabled': 'Katso YouTubea yhdessä\nÄänen lisätehosteet ovat pois käytöstä',
  'youtube.enter_link_placeholder': 'Anna videon tai soittolistan linkki',
  'youtube.enter_source_toast': 'Anna YouTube-linkki tai hakusana',
  'youtube.fetching_info': 'Ladataan videon tietoja…',
  'youtube.fetch_failed': 'Videon tietoja ei voitu ladata',
  'youtube.link_refused':
    'Tätä linkkiä ei voi lisätä\nSe voi olla yksityinen, poistettu tai estetty YouTuben ulkopuolella',
  'youtube.playlist_too_long': 'Soittolista on liian pitkä\nEnintään 5 000 videota voi lisätä',
  'youtube.playlist_name_unknown': 'Soittolistan nimeä ei saatu, mutta sen voi lisätä',
  'youtube.playlist_refused_video_added': 'Soittolistaa ei voitu ladata, vain tämä video lisätään',
  'youtube.enter_link_toast': 'Anna YouTube-linkki',
  'youtube.tap_to_play': 'TOISTA NAPAUTTAMALLA',
  'youtube.added_to_playlist': 'Lisätty soittolistalle',
  'youtube.search_button': 'Hae',
  'youtube.search_prompt': 'Etsi videoita painamalla Enter tai Hae',
  'youtube.search_prompt_long': 'Hae 120 ensimmäisellä merkillä painamalla Enter tai Hae',
  'youtube.searching': 'Haetaan YouTubesta…',
  'youtube.search_no_results': 'Videoita ei löytynyt',
  'youtube.search_failed': 'YouTube-haku epäonnistui\nYritä hetken kuluttua uudelleen',
  'youtube.search_limited':
    'Haku ei ole juuri nyt käytettävissä\nLisää video liittämällä YouTube-linkki',
  'youtube.search_selected': 'Valittu video voidaan lisätä',
  'youtube.search_results': 'YouTube-haun tulokset',
  'youtube.live_sync_warning': 'Suoria lähetyksiä on vaikea synkronoida tarkasti',

  // ─── Network ─────────────────────────────────────────────────────
  'network.disconnected': 'Yhteys katkaistu',
  'network.cant_join': 'Istuntoa ei löytynyt.\nTarkista verkkoyhteys.',
  'network.session_full': 'Huone on täynnä',
  'network.session_full_detail':
    'Huoneeseen on jo yhdistetty enimmäismäärä eli 100 laitetta isäntä mukaan lukien.',
  'network.op_granted': 'Ylläpitäjäoikeudet myönnettiin',
  'network.op_revoked': 'Ylläpitäjäoikeudet peruttiin',
  'network.op_ended_by_login': '{{name}} kirjautui sisään eikä ole enää ylläpitäjä',

  // ─── Toast (dynamic) ────────────────────────────────────────────
  'toast.screensaver_youtube': 'Näytönsäästäjä ei ole käytettävissä YouTuben toiston aikana',
  'toast.device_disconnected': '{{name}}: yhteys katkesi',
  'toast.devices_disconnected': '{{count}} laitteen yhteys katkesi',
  'toast.device_conn_error': '{{name}}: yhteysvirhe',
  'toast.device_kicked': '{{name}} poistettiin',
  'toast.physical_device_kicked': '{{name}} poistettiin',
  'toast.already_left_room': '{{name}} on jo poistunut huoneesta',
  'toast.administrator_already_revoked': 'Ylläpitäjäoikeudet on jo peruttu',
  'toast.remote_decode_device_wait':
    'Yksi laite ei pystynyt toistamaan kappaletta\nToisto jatkuu muilla laitteilla',
  'toast.added_tracks': 'Lisättiin {{count}} kappaletta',
  'toast.tracks_left_out_full': 'Jätettiin pois, koska soittolista on täynnä: {{count}}',
  'toast.deleted_tracks': 'Poistettiin {{count}} kappaletta',
  'toast.copied_tracks': 'Kopioitiin {{count}} kappaletta',
  'toast.moved_tracks': 'Siirrettiin {{count}} kappaletta',
  'toast.preparing': 'Valmistellaan: {{name}}',
  'toast.file_save_error': 'Tiedoston tallennusvirhe: {{name}}',
  'toast.preparing_next': 'Valmistellaan seuraavaa kappaletta… ({{name}})',
  'toast.file_read_error': 'Tiedoston lukuvirhe: {{name}}',
  'toast.host_ended_connection': 'Isäntä päätti yhteyden',
  'toast.host_background_blocked':
    'Isäntälaite on taustalla\nVoit hallita toistoa, kun isäntä palaa sovellukseen',
  'toast.host_demo_blocked':
    'Isäntä näyttää parhaillaan esittelyä\nYritä uudelleen, kun se päättyy',
  'toast.host_unresponsive_chat': 'Viestiä ei voitu lähettää\nIsäntälaite ei vastaa',
  'toast.host_unresponsive_blocked': 'Pyyntöä ei voitu lähettää\nIsäntälaite ei vastaa',
  'toast.host_audio_stopped':
    'Ääni on pysähtynyt isäntälaitteessa\nToisto alkaa, kun isäntä palauttaa äänen',
  'toast.offline_chat': 'Viestiä ei voitu lähettää\nTarkista internetyhteys',
  'toast.offline_blocked': 'Pyyntöä ei voitu lähettää\nTarkista internetyhteys',
  'toast.announcement_available': 'Uusi ilmoitus\nTarkista chat-paneeli',

  // ─── Toast (static) ─────────────────────────────────────────────
  'toast.copy_failed': 'Kopiointi epäonnistui',
  'toast.email_copied': 'Sähköpostiosoite kopioitu!',
  'toast.settings_sync_enabled': 'Asetusten synkronointi on käytössä',
  'toast.settings_sync_admin_required':
    'Asetusten synkronointi on käytössä\nVain tässä laitteessa: poista käytöstä asetuksissa',
  'toast.language_load_failed': 'Kielen lataaminen epäonnistui\nTarkista internetyhteys',
  'toast.virtual_bass_on': 'Virtuaalinen basso on käytössä',
  'toast.virtual_bass_off': 'Virtuaalinen basso on pois käytöstä',
  'toast.virtual_treble_on': 'Virtuaalinen diskantti on käytössä',
  'toast.virtual_treble_off': 'Virtuaalinen diskantti on pois käytöstä',
  'toast.virtual_surround_on': 'Virtuaalinen tilaääni on käytössä',
  'toast.virtual_surround_off': 'Virtuaalinen tilaääni on pois käytöstä',
  'toast.virtual_effects_off': 'Kaikki virtuaalitehosteet ovat pois käytöstä',
  'toast.media_management_required': 'Median hallintaoikeus vaaditaan',
  'toast.playback_control_required': 'Toiston hallintaoikeus vaaditaan',
  'toast.member_management_required': 'Jäsenten poistamisoikeus vaaditaan',
  'toast.chat_notice_required': 'Chat-ilmoitusten julkaisuoikeus vaaditaan',
  'toast.room_owner_required': 'Vain huoneen omistaja voi muuttaa tätä',
  'toast.media_management_checking':
    'Tarkistetaan median hallintaoikeutta\nYritä hetken kuluttua uudelleen',
  'toast.playback_control_checking':
    'Tarkistetaan toiston hallintaoikeutta\nYritä hetken kuluttua uudelleen',
  'toast.member_management_checking':
    'Tarkistetaan jäsenten poistamisoikeutta\nYritä hetken kuluttua uudelleen',
  'toast.chat_notice_checking':
    'Tarkistetaan chat-ilmoitusten julkaisuoikeutta\nYritä hetken kuluttua uudelleen',
  'toast.admin_permission_checking':
    'Tarkistetaan ylläpitäjäoikeuksia\nYritä hetken kuluttua uudelleen',
  'toast.room_owner_checking':
    'Tarkistetaan huoneen omistajan oikeuksia\nYritä hetken kuluttua uudelleen',
  'toast.host_checking': 'Tarkistetaan isännän oikeuksia\nYritä hetken kuluttua uudelleen',
  'toast.system_audio_owner_required':
    'Vain isäntä voi jakaa järjestelmän ääntä\nKäytä välilehteä, joka avasi huoneen',
  'toast.host_setting_required': 'Vain isäntä voi muuttaa tätä asetusta',
  'toast.no_tracks': 'Ei toistettavia kappaleita',
  'toast.add_media_to_play': 'Lisää mediaa',
  'toast.no_invite_code': 'Kutsukoodia ei ole vielä',
  'toast.cant_select_file': 'Tiedostoa ei voi valita',
  'toast.unsupported_files_excluded': 'Ohitettiin tiedostoja, joita ei tueta: {{count}}',
  'toast.oversized_files_excluded': 'Ohitettiin yli 200 MB:n tiedostoja: {{count}}',
  'toast.no_supported_audio_files':
    'Lisättäviä tuettuja äänitiedostoja ei ole\nValitse esimerkiksi mp3-, m4a- tai wav-tiedosto',
  'toast.folders_not_added': 'Kansioita ei voi lisätä\nValitse kansion sisällä olevat tiedostot',
  'dialog.large_room_file.title': 'Tiedostojen jakaminen suuressa huoneessa',
  'dialog.large_room_file.message':
    'Samassa verkossa on yli 8 osallistujan laitetta, joten tiedostot lähetetään internetpalvelimen kautta. Se voi kestää kauemmin.\n\nJatketaanko?',
  'dialog.continue': 'Jatka',
  'toast.sync_reset': 'Manuaalinen synkronointi palautettiin arvoon 0',
  'toast.stop_sent': 'Pysäytyspyyntö lähetettiin',
  'toast.hprecision_sync': 'Valmistellaan ääntä…',
  'toast.file_ready': 'Tiedosto on valmis!\nPaina Toista',
  'toast.file_ready_too_large_for_some':
    'Tiedosto on valmis!\nOsa osallistujista ei saa sitä, koska se on yli 200 MB',
  'toast.many_local_participants':
    'Samassa verkossa on yli 8 osallistujien laitetta\nSeuraavasta tiedostosta alkaen tiedostot voivat saapua heille hitaammin',
  'toast.sync_not_in_system_audio':
    'Synkronointi ei ole käytettävissä järjestelmän äänen jakotilassa',
  'toast.sync_not_ready': 'Ei vielä valmis\nYritä hetken kuluttua uudelleen',
  'toast.sync_no_media': 'Synkronoitavaa mediaa ei ole\nValitse ensin toistettava kohde',
  'toast.track_unplayable_here':
    'Tämä laite ei voi toistaa nykyistä kappaletta\nLiity huoneeseen uudelleen ja yritä taas',
  'toast.host_ad': 'Isäntä näyttää katsovan mainosta',
  'toast.yt_sync_start': 'Synkronoidaan…',
  'toast.yt_rendezvous_start': 'Synkronoidaan isännän kanssa…',
  'toast.yt_rendezvous_done': 'Synkronointi valmis',
  'toast.yt_rendezvous_host_paused':
    'Isännän toisto on keskeytetty, joten vain toistokohta synkronoitiin',
  'toast.yt_rendezvous_no_data':
    'Isännän toistotietoja ei ole vielä\nYritä hetken kuluttua uudelleen',
  'toast.yt_rendezvous_timeout': 'Synkronointi epäonnistui\nYritä hetken kuluttua uudelleen',
  'toast.yt_manual_sync_prompt':
    'Automaattista synkronointia yritettiin juuri\nJos havaitset edelleen viivettä, säädä arvoa nyt',
  'toast.playlist_ended': 'Viimeinen mediakohde on toistettu loppuun',
  'toast.connection_closing': 'Yhteys katkesi, asetusta ei synkronoitu',
  'toast.host_changed_setting': 'Huoneen äänenvoimakkuutta tai äänitehosteita muutettiin',
  'toast.session_mismatch': 'Tiedostonsiirtoa yritetään uudelleen',

  // ─── Transfer ────────────────────────────────────────────────────
  'transfer.demo_loading': 'Ladataan esittelykappaletta palvelimelta…',
  'transfer.demo_loaded': 'Esittelykappale on valmis',
  'transfer.demo_load_fail': 'Esittelyn lataaminen epäonnistui\nYritä hetken kuluttua uudelleen',
  'transfer.demo_loading_short': 'Ladataan esittelykappaletta…',
  'transfer.file_requesting': 'Pyydetään tiedostoa…',
  'transfer.file_sending': 'Lähetetään tiedostoa…',
  'transfer.file_wait': 'Odotetaan tiedostoa…\nOdota hetki',
  // Remote file sharing (R2-backed transfer)
  'share.remote.uploading': 'Lähetetään tiedostoa…',
  'share.remote.upload_ready': 'Etäjako on valmis',
  'share.remote.waiting': 'Odotetaan etätiedostoa…',
  'share.remote.downloading': 'Ladataan etätiedostoa…',
  'share.remote.upload_failed': 'Tiedoston etäjako epäonnistui: {{msg}}',
  'share.remote.retry_message':
    'Etäosallistujat eivät kuule tätä kappaletta. Yritetäänkö uudelleen?',
  'share.remote.timeout': 'Tiedoston etäjako aikakatkaistiin',
  'share.remote.too_large': 'Tiedosto on liian suuri (enintään 200 MB)',
  'share.remote.network_error': 'Etäjaon aikana tapahtui verkkovirhe',
  'share.remote.download_network_error':
    'Tiedoston lataamisen aikana tapahtui verkkovirhe\nLiity huoneeseen uudelleen ja yritä taas',
  'share.remote.rate_limited': 'Liian monta etäjakolähetystä\nYritä hetken kuluttua uudelleen',
  'share.remote.upload_limited':
    'Tiedostojen lähetysraja täyttyi\nOdota enintään tunti ja yritä sitten uudelleen',
  'share.remote.quota_reached':
    'Etäjaon tallennustilaraja täyttyi\nOdota enintään tunti ja yritä sitten uudelleen',
  'share.remote.expired':
    'Etätiedoston linkki on vanhentunut\nLiity huoneeseen uudelleen ja yritä taas',
  'share.remote.unavailable': 'Etäjako epäonnistui\nYritä hetken kuluttua uudelleen',
  'transfer.preload_fail': 'Kappaletta ei voitu ladata\nTiedostonsiirtoa yritetään uudelleen',
  'transfer.download_finishing': 'Viimeistellään latausta…',
  'transfer.preparing_next': 'Valmistellaan seuraavaa kappaletta…',
  'transfer.preparation_delayed': 'Valmistelu viivästyy…\nPyydetään tiedostoa isännältä uudelleen',
  'transfer.receiving': 'Vastaanotetaan…',
  'transfer.check_conn_type': 'Tarkistetaan yhteyttä…',
  'transfer.preload_pending': 'Odotetaan esilatausta: {{name}}',
  'transfer.preparing_name': 'Valmistellaan: {{name}}',
  'transfer.recovery_failed':
    'Tiedoston lataaminen epäonnistui\nLiity huoneeseen uudelleen ja yritä taas',
  'transfer.source_unreadable':
    'Osallistujille lähetettävää tiedostoa ei voi lukea\nLisää kappale uudelleen',

  // ─── Error ───────────────────────────────────────────────────────
  'error.https_required': 'HTTPS vaaditaan: palvelu toimii vain suojatulla yhteydellä',
  'error.browser_update': 'Päivitä selaimesi uudempaan versioon.',
  'error.load_failed': 'Lataaminen epäonnistui: {{msg}}',
  'error.track_unplayable': 'Tätä kappaletta ei voi toistaa',
  'error.long_file_format':
    'Tämä laite ei voi toistaa pitkiä tiedostoja tässä muodossa\nMP3-, FLAC-, WAV- ja AAC-tiedostot voi toistaa',
  'error.audio_decode_fail': 'Kappaletta ei voitu toistaa',
  'error.all_tracks_failed': 'Soittolistalla ei ole toistettavia kappaleita',
  'error.audio_engine_prepare': 'Äänimoottoria ei voitu valmistella',
  'error.session_create_fail': 'Istuntoa ei voitu luoda',
  'error.network_generic': 'Tapahtui verkkovirhe',
  'error.session_handshake_failed':
    'Istuntoyhteyttä ei voitu muodostaa loppuun. Päivitä sivu molemmilla laitteilla ja yritä uudelleen.',
  'error.host_unreachable':
    'Isäntälaitteeseen ei saatu yhteyttä\nKokeile toista verkkoa tai pyydä isäntää avaamaan sovellus',
  'error.host_disconnected': 'Yhteys isäntään katkaistiin',
  'error.host_conn_error': 'Isäntään yhdistettäessä tapahtui virhe',
  'error.connect_failed': 'Yhteyden muodostaminen epäonnistui',
  'error.peer_not_ready': 'Laitteiden välinen yhteys ei ole vielä valmis',
  'error.network_init_failed': 'Verkon alustaminen epäonnistui',
  'error.no_host_id': 'Isännän tunnusta ei löytynyt',
  'error.peer_unavailable': 'Istuntoa ei löytynyt\nTarkista koodi uudelleen',
  'error.host_left':
    'Isäntä näyttää poistuneen istunnosta\nJos isäntä avaa uuden huoneen, liity uudella koodilla',
  'error.host_away': 'Isäntä ei ole juuri nyt yhteydessä\nYritä pian uudelleen',
  'error.network_issue': 'Verkkoyhteydessä on ongelma\nTarkista internetyhteys',
  'error.signal_server_fail': 'Huonepalvelimeen ei saada yhteyttä\nYritä pian uudelleen',
  'error.service_maintenance': 'Palvelua huolletaan parhaillaan\nYritä pian uudelleen',
  'error.server_disconnected': 'Yhteys palvelimeen katkaistiin',
  'error.session_id_unavailable': 'Istuntotunnus ei ole käytettävissä\nYritä uudelleen',
  'error.webrtc_failed': 'Laitteita ei voitu yhdistää\nKokeile toista verkkoa tai selainta',
  'error.browser_unsupported':
    'Tämä selain ei voi muodostaa reaaliaikaisia yhteyksiä\nKokeile Chromen tai Safarin uusinta versiota',
  'error.ssl_required': 'Suojattu yhteys (HTTPS) vaaditaan',
  'error.room_password_required': 'Tämä huone vaatii salasanan.',
  'error.room_password_invalid': 'Huoneen salasana ei täsmää.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Lisää paikallisia tiedostoja',
  'dialog.file_drop.message': 'Lisätäänkö {{count}} tiedostoa?',
  'dialog.file_drop.unsupported_notice':
    '{{count}} tiedostoa, joita ei tueta, jätetään lisäämättä.',
  'dialog.file_drop.folder_notice': 'Kansioita ei lisätä.',
  'dialog.return_home_title': 'Poistu istunnosta',
  'dialog.return_home_msg': 'Palataanko aloitusnäyttöön?',
  'dialog.return_home_detail': 'Yhteytesi nykyiseen istuntoon katkaistaan.',
  'dialog.return_home_host_detail': 'Jos poistut, huone sulkeutuu ja kaikkien yhteys katkaistaan.',
  'dialog.return_home_uploads': '{{count}} kappaleen lähetys perutaan.',
  'dialog.leaving_session': 'Poistutaan istunnosta…',
  'dialog.refreshing_session': 'Päivitetään istuntoa…',
  'dialog.background_resume_title': 'Sovellus siirtyi hetkeksi taustalle',
  'dialog.audio_recovery_title': 'Ääni keskeytyi odottamatta',
  'dialog.audio_recovery_message':
    'Tästä laitteesta ei kuulu ääntä. Palauta ääni painamalla alla olevaa painiketta. Huoneyhteys säilyy.',
  'dialog.audio_recovery_action': 'Palauta ääni',
  'dialog.background_resume_message':
    'Jos synkronointi ei toimi tai ääntä ei kuulu, sulje sovellus kokonaan ja avaa se uudelleen.',
  'dialog.background_resume_host_message':
    'Jos synkronointi ei toimi tai ääntä ei kuulu, keskeytä toisto ja aloita se uudelleen.\nJos suljet sovelluksen, huone sulkeutuu ja kaikkien yhteys katkaistaan.',
  'dialog.background_resume_sync_fallback_message':
    'Jos synkronointi ei toimi tai ääntä ei kuulu, sulje sovellus kokonaan ja avaa se uudelleen.',
  'dialog.got_it': 'Selvä',
  'dialog.continue_using': 'Jatka',
  'dialog.leave_session': 'Poistu',
  'dialog.host_unresponsive_title': 'Isäntälaite ei vastaa',
  'dialog.host_unresponsive_message':
    'Tarkista, että MUSIXQUARE on auki isäntälaitteella.\nVoit odottaa vielä tai poistua istunnosta.',
  'dialog.offline_message': 'Tarkista internetyhteys.\nVoit odottaa vielä tai poistua istunnosta.',
  'dialog.keep_waiting': 'Odota vielä',
  'dialog.keep_open_title': 'Pidä sovellus auki',
  'dialog.keep_open_message':
    'YouTube-kappaleiden toisto voi katketa tai synkronointi mennä sekaisin, jos vaihdat toiseen sovellukseen tai näyttö sammuu.\nJos isäntälaite siirtyy taustalle, koko huone voi pysähtyä.',
  'dialog.keep_open_message_pro':
    'YouTube-kappaleiden toisto voi katketa tai synkronointi mennä sekaisin, jos vaihdat toiseen sovellukseen tai näyttö sammuu.',
  'dialog.sw_update_title': 'Päivitys',
  'dialog.sw_update_msg': 'Uusi versio on valmis\nPäivitä sivu ottaaksesi sen käyttöön',
  'dialog.sw_update_apply': 'Ota käyttöön',
  'dialog.sw_update_apply_msg': 'Uusi versio on valmis.\nKäyttöönotto lataa sivun uudelleen.',
  'dialog.sw_update_room_host_msg':
    'Uusi versio on valmis.\nKäyttöönottoa varten huone on avattava uudelleen.',
  'dialog.sw_update_room_guest_msg':
    'Uusi versio on valmis.\nKäyttöönottoa varten huoneeseen on liityttävä uudelleen.',
  'dialog.feature_refresh_title': 'Sivu on päivitettävä',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE on päivittynyt.\nPäivitä sivu, jotta voit jatkaa sen käyttöä normaalisti.',
  'dialog.feature_refresh_offline_msg': 'Verkkoyhteydessä on ongelma.\nTarkista internetyhteys.',
  'dialog.feature_refresh_room_host_note': 'Päivityksen jälkeen huone on avattava uudelleen.',
  'dialog.feature_refresh_room_guest_note':
    'Päivityksen jälkeen huoneeseen on liityttävä uudelleen.',
  'dialog.reconnect_ask': 'Haluatko muodostaa yhteyden uudelleen?',
  'dialog.host_lost_msg': 'Isäntä poistui huoneesta tai internetyhteys katkesi.',
  'dialog.last_message_unconfirmed': 'Viimeisin viestisi ei ehkä mennyt perille',
  'dialog.reconnect': 'Yhdistä taas',
  'dialog.go_back': 'Palaa takaisin',
  'dialog.step_next': 'Seuraava',
  'dialog.step_back': 'Takaisin',
  'dialog.room_password_title': 'Anna huoneen salasana',
  'dialog.room_password_msg': 'Tähän huoneeseen liittyminen vaatii salasanan.',
  'dialog.room_password_retry_msg': 'Salasana ei täsmännyt',
  'dialog.room_password_timeout_msg': 'Yhteys aikakatkaistiin. Yritä uudelleen antamalla salasana.',
  'dialog.room_password_placeholder': '8-numeroinen salasana',
  'dialog.room_password_rate_limited':
    'Annoit väärän salasanan liian monta kertaa\nYritä uudelleen {{count}} minuutin kuluttua',
  'dialog.room_password_rate_limited_later':
    'Annoit väärän salasanan liian monta kertaa\nYritä hetken kuluttua uudelleen',
  'dialog.session_lost_msg':
    'Sovellus siirtyi lepotilaan tai menetti yhteyden, joten tämän laitteen yhteys muihin laitteisiin katkesi. Aloita uusi istunto käynnistämällä uudelleen.',
  'dialog.session_lost_guest_msg':
    'Sovellus siirtyi lepotilaan tai menetti yhteyden, joten tämän laitteen yhteys muihin laitteisiin katkesi. Liity takaisin tähän huoneeseen käynnistämällä uudelleen.',
  'dialog.session_lost_btn': 'Aloita alusta',

  // ─── PRO Rooms ──────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Valitse tili tälle PRO-huoneelle',
  'pro.activation_account_message': 'Rekisteröidäänkö tämä huone tilille ”{{name}}”?',
  'pro.activation_account_login_message':
    'Kirjaudu tilille, johon haluat rekisteröidä tämän huoneen.',
  'pro.activation_account_continue': 'Rekisteröi',
  'pro.activation_account_switch': 'Toinen tili',
  'pro.activation_account_unavailable':
    'Tilisi tietoja ei voitu tarkistaa. Yritä hetken kuluttua uudelleen.',
  'pro.claim_retry_title': 'Yritetäänkö PRO-linkkiä uudelleen?',
  'pro.claim_retry_message':
    'Yhteys katkesi. Linkki säilytetään turvallisesti tässä näkymässä, joten voit yrittää uudelleen.',
  'pro.claim_unavailable_title': 'Tätä linkkiä ei voi enää käyttää',
  'pro.claim_login_title': 'Kirjaudu ensin sisään',
  'pro.claim_login_button': 'Kirjaudu sisään',
  'pro.claim_login_message':
    'Kirjaudu tilillä, josta tulee tämän PRO-huoneen omistaja, ja viimeistele nimimerkin asetus. Jatkaessasi linkki säilyy vain tämän välilehden muistissa.',
  'pro.claim_popup_blocked_message':
    'Selain esti kirjautumisikkunan. Salli MUSIXQUAREn ponnahdusikkunat ja yritä uudelleen.',
  'pro.claim_existing_account_title': 'Kirjaudu linkitetyllä tilillä',
  'pro.claim_existing_account_message':
    'Tämä linkki on sidottu MUSIXQUARE-tiliin, jolla on jo nimimerkki. Valitse tälle linkille määritetty Google-tili.',
  'pro.claim_choose_account_button': 'Toinen tili',
  'pro.claim_account_capacity_title': 'Tähän tiliin ei voi linkittää uutta huonetta',
  'pro.claim_account_capacity_message':
    'Yhteen tiliin voi linkittää vain yhden PRO-huoneen. Avaa tämä linkki uudelleen toisella tilillä, jolla ei ole PRO-huonetta.',
  'pro.claim_account_capacity_contact_message':
    'Yhteen tiliin voi linkittää vain yhden PRO-huoneen. Jos tarvitset apua, kirjoita osoitteeseen contact@musixquare.com.',
  'pro.claim_failed_title': 'Pyyntöä ei voitu suorittaa',
  'pro.claim_failed_message':
    'Turvallisuussyistä linkkiä ei yritetty uudelleen. Jos tarvitset uuden linkin, kirjoita osoitteeseen contact@musixquare.com.',
  'pro.new_link_message':
    'Linkki on vanhentunut tai se on jo käytetty. Jos tarvitset uuden linkin, kirjoita osoitteeseen contact@musixquare.com.',
  'pro.not_ready_title': 'Tämä PRO-huone ei ole vielä valmis',
  'pro.not_ready_message': 'Huoneen omistajan on ensin aktivoitava se.',
  'pro.suspended_title': 'Tämä PRO-huone ei ole käytettävissä',
  'pro.suspended_message':
    'Pyydä apua huoneen omistajalta. Jos omistat huoneen, kirjoita osoitteeseen contact@musixquare.com.',
  'pro.suspended_link_message':
    'Tätä linkkiä ei voi enää käyttää. Jos tarvitset uuden linkin, kirjoita osoitteeseen contact@musixquare.com.',
  'pro.loading': 'Ladataan PRO-huonetta…',
  'pro.reconnecting': 'Yhdistetään uudelleen…',
  'pro.connecting_server': 'Yhdistetään palvelimeen…',
  'pro.pin_title': 'Anna huoneen salasana',
  'pro.pin_message': 'Anna tämän PRO-huoneen 8-numeroinen salasana.',
  'pro.pin_retry_message': 'Salasana on väärä',
  'pro.pin_owner_login': 'Kirjaudu huoneen omistajana',
  'pro.pin_owner_login_other_account': 'Tällä tilillä ei pääse huoneeseen ilman salasanaa',
  'pro.pin_change_title': 'Vaihda huoneen salasana',
  'pro.pin_change_message': 'Aseta uusi 8-numeroinen salasana.',
  'pro.pin_changed': 'Huoneen salasana vaihdettiin',
  'pro.pin_enable_title': 'Aseta huoneen salasana',
  'pro.pin_enabled': 'Huoneen salasana asetettiin',
  'pro.pin_members_title': 'Mitä nykyisille osallistujille tehdään?',
  'pro.pin_members_keep': 'Pidä kaikki',
  'pro.pin_members_keep_detail':
    'Salasana kysytään vain laitteilta, jotka liittyvät uudelleen tai ensimmäistä kertaa.',
  'pro.pin_members_reenter': 'Kaikki liittyvät uudelleen',
  'pro.pin_members_reenter_detail':
    'Kaikkien on liityttävä uudelleen, myös muiden laitteidesi. Suositeltavaa, jos haluat poistaa tuntemattomat kerralla.',
  'pro.pin_enabled_removed_title': 'Huoneelle asetettiin salasana',
  'pro.pin_enabled_removed_message':
    'Huoneen omistaja asetti huoneelle salasanan. Anna se, niin voit liittyä uudelleen.',
  'pro.pin_changed_removed_title': 'Huoneen salasana vaihtui',
  'pro.pin_changed_removed_message':
    'Huoneen omistaja vaihtoi huoneen salasanan. Anna uusi salasana, niin voit liittyä uudelleen.',
  'pro.pin_owner_removed_message':
    'Huoneelle asetettiin uusi salasana toisella laitteellasi, joten myös tämä laite poistui huoneesta. Huoneen omistajana voit liittyä uudelleen ilman salasanaa.',
  'pro.removed_title': 'Sinut poistettiin huoneesta',
  'pro.removed_message': 'Huoneen omistaja tai ylläpitäjä poisti sinut tästä huoneesta.',
  'pro.device_removed_message':
    'Toinen tilillesi kirjautunut laite katkaisi tämän laitteen yhteyden huoneeseen.',
  'pro.owner_only': 'Vain huoneen omistaja voi tehdä tämän',
  'pro.transfer_done_title': 'Olet nyt tämän huoneen omistaja',
  'pro.transfer_done_message':
    'Huoneen salasana on pois käytöstä, joten kuka tahansa kutsukoodin tietävä voi liittyä. Aseta tarvittaessa huoneen salasana Yhteys-välilehdellä.',
  'pro.connect_failed': 'PRO-huoneeseen ei voitu muodostaa yhteyttä',
  'pro.maintenance_notice': 'Palvelua huolletaan parhaillaan',
  'pro.track_load_failed': 'Kappaletta ei voitu ladata',
  'pro.room_full': 'Tämä PRO-huone on täynnä',
  'pro.room_full_detail':
    'Siihen mahtuu enintään 100 laitetta omistaja mukaan lukien\nYksi paikka on aina varattu omistajalle',
  'pro.join_rate_limited':
    'Liian monta liittymisyritystä\nYritä uudelleen {{count}} minuutin kuluttua',
  'pro.join_rate_limited_later': 'Liian monta liittymisyritystä\nYritä hetken kuluttua uudelleen',
  'pro.active_tab_title': 'Aiempi yhteys on yhä jäljellä',
  'pro.active_tab_message':
    'Jos jatkat tässä, aiempi yhteys katkaistaan. Myös siellä käynnissä olevat lähetykset ja järjestelmän äänen jakaminen päättyvät.',
  'pro.active_tab_replaced': 'Tämä PRO-huone on jo avoinna toisessa välilehdessä',
  'pro.use_this_tab': 'Jatka tässä',
  'pro.upload.retry_unavailable': 'Lähetystä ei voi enää viimeistellä. Aloita uusi lähetys.',
  'pro.upload.failed_retryable': 'Lähetystä ei voitu viimeistellä. Yritä uudelleen.',
  'pro.upload.maintenance': 'Palvelua huolletaan parhaillaan. Yritä hetken kuluttua uudelleen.',
  'pro.upload.empty_file': 'Tyhjää tiedostoa ei voi lähettää.',
  'pro.upload.file_too_large': 'Tiedostokohtainen 200 MB:n raja ylittyy.',
  'pro.upload.quota_exceeded':
    'Tässä PRO-huoneessa ei ole tarpeeksi tilaa. Poista joitakin kappaleita ja yritä uudelleen.',
  'pro.upload.playlist_full':
    'Soittolista on täynnä. Poista joitakin kappaleita ja yritä uudelleen.',
  'pro.upload.room_capacity':
    'Tähän PRO-huoneeseen ei mahdu enempää kappaleita. Poista joitakin kappaleita ja yritä uudelleen.',
  'pro.upload.room_state_limit':
    'Tähän PRO-huoneeseen ei voi juuri nyt tehdä enempää muutoksia. Yritä hetken kuluttua uudelleen.',
  'pro.upload.pending_limit':
    'Tässä PRO-huoneessa on liian monta keskeneräistä lähetystä. Yritä hetken kuluttua uudelleen.',
  'pro.upload.playlist_switched':
    'Toinen soittolista otettiin käyttöön ennen kuin lähetys valmistui. Aloita uusi lähetys.',
  'pro.upload.permission_required': 'Median hallintaoikeus vaaditaan.',
  'pro.upload.confirming': 'Viimeistellään lähetystä {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Lähetetään kappaleita {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Joitakin kappaleita ei voitu lähettää',
  'pro.upload.all_failed_title': 'Lähetys epäonnistui',
  'pro.upload.batch_failed_message':
    'Pyytämistäsi {{total}} kappaleesta {{failed}} kappaleen lähetys epäonnistui.',
  'pro.upload.cancel_file': 'Peru tiedoston {{name}} lähetys',
  'pro.upload.confirming_file': 'Viimeistellään tiedoston {{name}} lähetystä',
  'pro.downloading': 'Ladataan tiedostoa…',
  'pro.playlist_changing': 'Päivitetään soittolistaa…',
  'pro.quota_exceeded': 'Tämän PRO-huoneen 1 GB:n tallennustila on täynnä',
  'pro.file_too_large': 'Tiedosto ylittää tiedostokohtaisen 200 MB:n rajan',
  'pro.room_state_limit':
    'Tähän PRO-huoneeseen ei voi juuri nyt tehdä enempää muutoksia\nYritä hetken kuluttua uudelleen',

  // ─── HTML Blocks (used with data-i18n-html) ────────────────────
  'help.install_app_html':
    'Pidätkö MUSIXQUAREsta? Voit asentaa sen sovellukseksi.<ul class="help-list"><li><strong>iOS:</strong> Jaa → Lisää Koti-valikkoon</li><li><strong>Android:</strong> Valikko → Asenna sovellus</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Osoiterivin asennuskuvake</li><li><strong>macOS (Safari):</strong> Jaa → Lisää Dockiin</li></ul>',
  'help.local_recommended_html':
    'Äänen jakaminen on vakainta samassa verkossa.<ul class="help-list"><li>Etäosallistujat voivat käyttää samoja ominaisuuksia, mutta yksi tiedosto voi olla enintään 200 MB ja järjestelmän äänen jakaminen päättyy automaattisesti 2 tunnin kuluttua.</li><li>Etäosallistujat ovat yhteydessä internetin kautta, joten ääni voi tulla myöhässä tai jäädä kuulumatta verkkoyhteydestä riippuen.</li><li>VPN tai rajoitettu verkko voi tehdä yhteydestä epävakaan.</li></ul>',
  'setup.how_to_connect_html':
    'Muodosta yhteys antamalla isännältä saamasi <strong>6-numeroinen koodi</strong>.<ul class="help-list"><li><strong>Isäntä:</strong> ”Luo huone” → tarkista koodi</li><li><strong>Osallistuja:</strong> ”Liity huoneeseen” → anna koodi</li><li>Yhteyden voi muodostaa enintään <strong>100 laitetta isäntä mukaan lukien</strong>.</li></ul>',
  'player.play_speakers_html':
    'Jokainen osallistuja valitsee <strong>roolin</strong>.<ul class="help-list"><li><strong>Keski:</strong> Vasen ja oikea ääni yhdessä (oletus)</li><li><strong>Vasen:</strong> Vain vasen ääni</li><li><strong>Oikea:</strong> Vain oikea ääni</li><li><strong>Basso:</strong> Vain matalat äänet</li></ul>Rooleja voi vaihtaa milloin tahansa <strong>Asetuksissa</strong>.',
  'player.play_media_action_html':
    'Isäntä tai huoneen omistaja sekä ylläpitäjät, joilla on oikeus ”Hallitse mediaa”, voivat valita mediaa.<ul class="help-list"><li><strong>Paikallinen tiedosto:</strong> Valitse musiikkitiedostoja laitteeltasi. Ne synkronoituvat tarkasti.</li><li><strong>YouTube:</strong> Valitse video tai soittolista. Vasemman ja oikean äänen erottelu ja äänitehosteet eivät ole käytettävissä.</li><li><strong>Järjestelmän ääni:</strong> Vain isännälle tai huoneen omistajalle tietokoneen Chromium-pohjaisessa selaimessa. Yhteydessä voi olla enintään 4 laitetta jakava laite mukaan lukien.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Annoit koodin, mutta yhteyttä ei muodostu:</strong> Tarkista koodi ja yritä pian uudelleen. Yritys-, koulu- tai VPN-verkko voi rajoittaa yhteyttä.</li><li><strong>Yhteys on epävakaa:</strong> Paikallisten osallistujien kannattaa pysyä lähempänä reititintä, ja etäosallistujien kannattaa käyttää vakaata internetyhteyttä.</li><li><strong>Ääntä ei kuulu:</strong> Lisää äänenvoimakkuutta laitteessa ja sovelluksessa. Poista iPhonessa myös äänetön tila käytöstä.</li><li><strong>Laitteet eivät soi samaan aikaan:</strong> Paina ”Synkronoi”. Jos jokin laite on yhä jäljessä tai edellä, säädä sen arvoa avautuvassa ikkunassa.</li><li><strong>Muut ongelmat:</strong> Tarkista verkon tila ja käynnistä sovellus uudelleen kaikilla laitteilla. Näet <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">tilasivulta</a>, toimiiko palvelu. Jos sinulla on kysyttävää, tutustu <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ-sivuun</a> tai ota yhteyttä aivan alhaalla näkyvään sähköpostiosoitteeseen.</li></ul>',
  'chat.peer_connected': '{{name}} liittyi',
  'chat.peers_connected': '{{count}} henkilöä liittyi',
  'chat.tracks_added': '{{name}} lisäsi {{count}} kappaletta',
  'chat.track_added_named': '{{name}} lisäsi yhden kappaleen: {{title}}',
  'chat.tracks_added_named': '{{name}} lisäsi {{count}} kappaletta, mukaan lukien {{title}}',
  'chat.peer_disconnected': '{{name}} poistui',
  'chat.peer_renamed': '{{old}} vaihtoi nimimerkikseen {{name}}',
  'chat.peers_disconnected': '{{count}} henkilöä poistui',
  'chat.participant_connection_unstable_recovering':
    'Käyttäjän {{name}} yhteys on epävakaa. Yhteyttä yritetään palauttaa.',
  'chat.empty_html': 'Ei vielä viestejä.<br>Lähetä ensimmäinen viesti!',
  'chat.msg_truncated': 'Viesti lyhennettiin {{max}} merkkiin',
  'chat.limit_remaining': 'Merkkejä jäljellä: {{count}}',
  'chat.limit_reached': 'Viestin enimmäispituus täyttyi',
  'chat.scroll_to_bottom': 'Vieritä alas',
  'setup.invite_share_desc_html':
    'Yhdistä useita laitteita langattomasti<br>ja luo valtava äänentoistojärjestelmä.<br>Muodosta yhteys 6-numeroisella kutsukoodilla.',
  'setup.play_together_desc_html':
    'Kun isäntä toistaa mediaa,<br>kaikki yhdistetyt laitteet toistavat synkronoidusti.<br>Kohdista toisto painamalla synkronointipainiketta.',
  'setup.spatial_audio_desc_html':
    'Aseta jokaiselle laitteelle rooli.<br>Toista vasen ja oikea kanava erikseen<br>ja tunne bassokaiuttimen syvä basso.',
  'setup.advanced_audio_desc_html':
    'Käytä isännän asetusten mukaisesti<br>kaikua, taajuuskorjainta, virtuaalitehosteita<br>ja muita tehosteita koko järjestelmässä.',
  'youtube.enter_link_desc_html': 'Yksityisiä videoita ja soittolistoja ei voi toistaa.',

  // ─── System Audio Sharing ─────────────────────────────────────
  'system_audio.button': 'Järjestelmän ääni',
  'system_audio.button_preparing': 'Valmistellaan jakamista…',
  'system_audio.host_tab_only_tip': 'Vain välilehdeltä, joka avasi huoneen',
  'system_audio.sharing': 'Järjestelmän ääntä jaetaan',
  'system_audio.receiving': 'Järjestelmän ääntä vastaanotetaan',
  'system_audio.owner_active': '{{name}} jakaa järjestelmän ääntä',
  'system_audio.host_active': 'Isäntä jakaa järjestelmän ääntä',
  'system_audio.owner_preparing': '{{name}} valmistelee järjestelmän äänen jakamista',
  'system_audio.pro_preparing': 'Valmistellaan järjestelmän äänen jakamista',
  'system_audio.pro_releasing':
    'Edellinen jakosi on vielä päättymässä\nYritä hetken kuluttua uudelleen',
  'system_audio.pro_publish_failed': 'Järjestelmän äänen jakamista ei voitu aloittaa',
  'system_audio.connection_unstable':
    'Käyttäjän {{name}} yhteys järjestelmän äänen jakamiseen on epävakaa\nYhdistetään uudelleen',
  'system_audio.capture_denied': 'Äänen jakaminen peruutettiin',
  'system_audio.no_audio_track':
    'Ääni ei ollut käytössä jakoikkunassa\nOta se käyttöön ja yritä uudelleen',
  'system_audio.no_audio_window':
    'Tästä ikkunasta ei saatu ääntä\nValitse selaimen välilehti tai koko näyttö',
  'system_audio.stop': 'Lopeta jakaminen',
  'system_audio.stop_compact': 'Lopeta',
  'system_audio.started':
    'Järjestelmän äänessä voi olla pieni viive\nSäädä tämä tietokone mahdollisimman hiljaiselle',
  'system_audio.stopped': 'Järjestelmän äänen jakaminen päättyi\nJatketaan soittolistaa',
  'system_audio.ended': 'Järjestelmän äänen jakaminen päättyi',
  'system_audio.host_channel_locked': 'Rooleja ei voi vaihtaa järjestelmän äänen jakamisen aikana',
  'system_audio.effects_guest_only':
    'Järjestelmän ääni on käytössä\nÄänitehosteet vaikuttavat vain osallistujien laitteisiin',
  'system_audio.volume_guest_only':
    'Järjestelmän ääni on käytössä\nSovelluksen äänenvoimakkuus vaikuttaa vain osallistujien laitteisiin',
  'system_audio.desktop_only':
    'Käytettävissä vain tietokoneilla, joissa on Chromium-pohjainen selain (Chrome, Edge jne.)',
  'system_audio.desktop_only_tip':
    'Käytettävissä vain tietokoneilla, joissa on Chromium-pohjainen selain',
  'system_audio.receive_failed':
    'Järjestelmän ääntä ei voitu vastaanottaa\nPyydä isäntää aloittamaan jakaminen uudelleen',
  'system_audio.listener_unreached':
    'Osa laitteista ei vastaanota järjestelmän ääntä\nLopeta jakaminen ja aloita se uudelleen',
  'system_audio.remote_receive_limit':
    'Järjestelmän äänen vastaanotto päättyi 2 tunnin kuluttua\nJatka kuuntelua liittymällä huoneeseen uudelleen',
  'system_audio.device_limit':
    'Järjestelmän ääni tukee enintään {{count}} laitetta\nMäärä sisältää tämän laitteen',
  'system_audio.device_limit_stopped':
    'Järjestelmän äänen jakaminen lopetettiin\nYhdistettyjä laitteita on yli {{count}}',
  'system_audio.duration_limit_stopped':
    'Järjestelmän äänen jakaminen päättyi automaattisesti\n2 tunnin kuluttua',
  'system_audio.duration_limit_soon':
    'Järjestelmän äänen jakaminen päättyy automaattisesti\n5 minuutin kuluttua',
  'system_audio.connection_lost_stopped':
    'Yhteys katkesi, joten järjestelmän äänen jakaminen päättyi\nJatka aloittamalla jakaminen uudelleen',
  'system_audio.owner_only_stopped':
    'Järjestelmän äänen jakaminen päättyi\nVain huoneen omistaja voi jakaa sen',

  // ─── Legal ────────────────────────────────────────────────────────
  'legal.title': 'Palvelua koskevat tiedot',
  'legal.content_html':
    '<strong>Tietosuojakäytäntö</strong><br><span data-legal-standard-storage>Samassa verkossa suurin osa istunnon sisällöstä siirtyy suoraan laitteiden välillä. Signalointipalvelin käsittelee lyhyesti vain huoneen toimintaan, todentamiseen ja uudelleenyhdistämiseen tarvittavia tietoja. Osa etäyhteyksien ja suurten istuntojen tiedoista kulkee Cloudflaren kautta. Etätiedostoja säilytetään enintään 24 tuntia Cloudflaren yksityisessä tallennustilassa, ja vain huoneen osallistujat saavat väliaikaisen latausoikeuden. MUSIXQUARE käyttää, analysoi tai säilyttää tietoja vain palvelun tarjoamiseen, ylläpitämiseen ja suojaamiseen.</span><span data-legal-pro-storage>PRO-huoneiden toimintaan tarvittavat istunnon, jäsenten, soittolistan, toiston ja tiedostolatausten tilat tallennetaan Cloudflareen. Soittolistan alkuperäiset tiedostot säilyvät Cloudflaren yksityisessä tallennustilassa, ja vain huoneen osallistujat voivat ladata niitä lyhytkestoisilla URL-osoitteilla. Tiedostot poistetaan, kun huoneen ylläpitäjä poistaa ne soittolistalta tai palvelun ylläpitäjä poistaa huoneen tiedot. MUSIXQUARE käyttää, analysoi tai säilyttää tietoja vain palvelun tarjoamiseen, ylläpitämiseen ja suojaamiseen.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Lue lisää</a><br><br><strong>Tekijänoikeusilmoitus</strong><br>MUSIXQUAREn kautta jaettu sisältö kuuluu asianomaisille oikeudenhaltijoille. Järjestelmän äänen ja tiedostojen jakaminen on tarkoitettu henkilökohtaiseen käyttöön. Käyttäjä vastaa tekijänoikeudella suojatun sisällön luvattomasta jakelusta tai julkisesta välittämisestä. YouTube-sisällön jakaminen käyttää virallista toistotapaa, ja katselukertojen laskenta sekä oikeuksien käsittely noudattavat palvelun käytäntöjä ja oikeudenhaltijoiden asetuksia. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Lue lisää</a><br><br><strong>Vastuuvapauslauseke</strong><br>MUSIXQUARE tarjotaan maksutta. Jotkin ominaisuudet käyttävät ulkoisia palveluita, kuten YouTubea tai Cloudflarea, joten niiden muutokset tai käyttökatkot voivat aiheuttaa tilapäisiä rajoituksia. Reaaliaikaisen äänen synkronoinnin ja etäjaon laatu voi vaihdella huomattavasti verkon, selaimen käytäntöjen ja laitteen suorituskyvyn mukaan. Mobiilidatan käytöstä voi aiheutua maksuja, kun Wi-Fi ei ole käytössä. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Lue lisää</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Tietoja</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Tila</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Historia</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Suunnittelu</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Käännä</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default fi;

export const pluralMessages = {
  'demo.session_body_connected': {
    one: 'Yhdistettynä on nyt {{count}} laite.\nAseta tälle laitteelle rooli.',
  },
  'chat.cmd_slowmode_on': {
    one: 'Hidas tila: viestien välillä {{sec}} sekunti',
  },
  'chat.cmd_slowmode_wait': {
    one: 'Odota {{sec}} sekunti ennen lähettämistä',
  },
  'chat.tracks_added': {
    one: '{{name}} lisäsi {{count}} kappaleen',
  },
  'chat.tracks_added_named': {
    one: '{{name}} lisäsi {{count}} kappaleen ({{title}})',
  },
  'toast.added_tracks': {
    one: 'Lisättiin {{count}} kappale',
  },
  'toast.deleted_tracks': {
    one: 'Poistettiin {{count}} kappale',
  },
  'playlist.slot_tracks': { one: '{{count}} kappale' },
  'playlist.move_title': { one: 'Siirrä {{count}} kappale' },
  'toast.copied_tracks': { one: 'Kopioitiin {{count}} kappale' },
  'toast.moved_tracks': { one: 'Siirrettiin {{count}} kappale' },
  'dialog.file_drop.message': {
    one: 'Lisätäänkö {{count}} tiedosto?',
  },
  'dialog.file_drop.unsupported_notice': {
    one: '{{count}} tiedosto, jota ei tueta, jätetään lisäämättä.',
  },
} satisfies LocalePluralMessages;
