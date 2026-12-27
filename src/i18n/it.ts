/**
 * MUSIXQUARE - Italian Translations
 *
 * Polished premium translations. Aligned with ko.ts keys.
 */

import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const it: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Trasforma smartphone, tablet e computer in un unico sistema audio wireless sincronizzato. Riproduci insieme musica, YouTube e l’audio di sistema nel browser, senza installare nulla.',
  'app.start_failed': 'Impossibile avviare l’app',
  'app.start_failed_hint': 'Verifica la connessione internet e riprova.',
  'app.javascript_title': 'Attiva JavaScript',
  'app.javascript_required':
    'MUSIXQUARE richiede JavaScript. Attiva JavaScript nelle impostazioni del browser e riprova.',

  // ─── Common ──────────────────────────────────────────────────────
  'common.ok': 'OK',
  'common.cancel': 'Annulla',
  'common.delete': 'Elimina',
  'common.close': 'Chiudi',
  'common.skip_to_content': 'Salta al contenuto',
  'common.skip_to_chat': 'Salta alla chat',
  'common.skip_to_settings': 'Salta alle Opzioni',
  'common.reset': 'Ripristina',
  'common.clear_input': 'Cancella il testo inserito',
  'common.refresh': 'Aggiorna',
  'common.retry': 'Riprova',
  'common.later': 'Più tardi',
  'common.next': 'Avanti',
  'common.start': 'Inizia',
  'common.info': 'Info',
  'common.stay': 'Rimani',
  'common.leave': 'Esci',
  'common.stop': 'Interrompi',
  'common.pause': 'Pausa',
  'setup.carousel_pause': 'Metti in pausa la rotazione automatica delle slide',
  'setup.carousel_dot_aria': 'Slide {{current}} di {{total}}',
  'common.message': 'Messaggio',
  'common.mix': 'Mix',
  'common.wait': 'Un momento...',
  'common.guest': 'Partecipante',
  'common.help': 'Aiuto',
  'common.increase': 'Aumenta',
  'common.decrease': 'Diminuisci',
  'common.done': 'Fatto',
  'common.sync': 'Sincronizza',
  'common.on': 'Attivo',
  'common.off': 'Disattivo',

  'screensaver.back': 'Torna a MUSIXQUARE',
  'screensaver.turn_on': 'Attiva salvaschermo',
  'screensaver.name': 'Salvaschermo',
  'account.login_title': 'Accedi',
  'account.login_cancelled': 'Accesso annullato',
  'account.login_failed': 'Accesso non riuscito\nRiprova',
  'account.login_popup_blocked':
    'Il browser ha bloccato la finestra di accesso\nConsenti i popup e riprova',
  'account.session_ended': 'Il tuo accesso è scaduto\nAccedi di nuovo',
  'account.welcome_back': 'Che bello rivederti\n{{name}}',
  'account.login_message':
    'Accedi con Google per mantenere il tuo nickname in tutte le stanze. Puoi continuare a usare MUSIXQUARE senza accedere.',
  'account.login_message_nickname': 'Accedi con Google per cambiare il tuo nickname.',
  'account.google_continue': 'Continua con Google',
  'account.terms': 'Termini',
  'account.privacy': 'Privacy',
  'account.unavailable':
    'L’accesso è temporaneamente non disponibile. Puoi continuare senza accedere.',
  'account.still_unavailable': 'L’accesso non è ancora disponibile\nRiprova più tardi',
  'account.account_title': 'Account',
  'account.stats_sessions_label': 'Stanze a cui hai partecipato',
  'account.stats_listening_label': 'Tempo di ascolto',
  'account.stats_tracks_label': 'Contenuti riprodotti',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} sec',
  'account.stats_minutes_value': '{{minutes}} min',
  'account.stats_hours_minutes_value': '{{hours}} h {{minutes}} min',
  'account.change_nickname': 'Cambia nickname',
  'account.logout': 'Esci',
  'account.delete_account': 'Elimina account',
  'account.nickname_title': 'Imposta nickname',
  'account.nickname_message': 'Scegli il nickname da usare su MUSIXQUARE.',
  'account.nickname_placeholder': 'Nickname',
  'account.nickname_hint': 'Usa fino a 12 caratteri',
  'account.nickname_required': 'Inserisci un nickname',
  'account.nickname_whitespace': 'Il nickname non può contenere spazi o caratteri invisibili',
  'account.nickname_taken': 'Questo nickname è già in uso',
  'account.nickname_saved': 'Nickname cambiato in {{name}}',
  'account.action_failed': 'Impossibile aggiornare l’account\nRiprova più tardi',
  'account.logout_failed': 'Uscita non riuscita\nRiprova più tardi',
  'account.delete_confirm_title': 'Vuoi eliminare il tuo account?',
  'account.delete_confirm_message':
    'Il nickname, le sessioni di accesso, le statistiche di ascolto e i permessi delle stanze collegati all’account verranno eliminati. Se possiedi una stanza PRO, verrà chiusa subito per tutti e non potrai riaprirla in autonomia. I contenuti condivisi in una stanza seguono la politica di conservazione di quella stanza.',
  'account.deleting': 'Il tuo account è in fase di eliminazione',
  'account.delete_pending':
    'Il tuo account è in fase di eliminazione\nI permessi PRO vengono rimossi in sicurezza e l’eliminazione terminerà automaticamente',
  'account.deleted': 'Il tuo account è stato eliminato',
  'account.delete_failed':
    'Impossibile confermare se l’account è stato eliminato\nRiapri la finestra dell’account tra poco per controllare',
  'common.previous': 'Slide precedente',
  'common.next_desc': 'Slide successiva',
  'common.volume_percent': 'Volume: {{val}}%',
  'common.youtube_device_volume':
    'Usa i pulsanti del volume del dispositivo per regolare il volume di YouTube',
  'common.muted': 'Silenziato',
  'common.original': 'Originale',
  'common.left': 'Sinistra',
  'common.right': 'Destra',
  'common.woofer': 'Woofer',
  'common.revoke': 'Revoca',
  'common.system': 'Sistema',
  'common.unknown': 'Sconosciuto',
  'common.youtube_video': 'Video di YouTube',
  'common.peer': 'Dispositivo',

  // ─── Navigation ──────────────────────────────────────────────────
  'nav.home': 'Home',
  'nav.home_new_chat': 'Home, nuovi messaggi in chat',
  'nav.playlist': 'Playlist',
  'nav.settings': 'Opzioni',
  'nav.help': 'Aiuto',
  'nav.connect': 'Connetti',
  'nav.main_menu': 'Menu principale',
  'nav.playlist_compact': 'Playlist',
  'nav.connect_compact': 'Connetti',
  'nav.settings_compact': 'Opzioni',
  'nav.go_home': 'Vai alla schermata principale',

  // ─── Player ──────────────────────────────────────────────────────
  'player.no_media': 'Nessuna riproduzione in corso',
  'player.select_file_hint': 'Seleziona un file o controlla la playlist',
  'player.wait_for_media_hint': 'I contenuti avviati suoneranno in sincronia',
  'player.visualizer': 'Visualizzatore audio',
  'player.seek': 'Posizione di riproduzione',
  'player.seek_unavailable_system_audio':
    'Non puoi cambiare posizione durante la condivisione dell’audio di sistema',
  'player.live': 'In diretta',
  'player.go_live': 'Vai alla diretta',
  'player.volume': 'Volume',
  'player.toggle_mute': 'Disattiva audio',
  'player.fullscreen': 'Schermo intero',
  'player.prev_track': 'Traccia precedente',
  'player.next_track': 'Traccia successiva',
  'player.play_aria': 'Riproduci',
  'player.repeat_off_aria': 'Ripetizione disattivata',
  'player.repeat_all_aria': 'Ripetizione di tutte le tracce',
  'player.repeat_one_aria': 'Ripetizione della traccia corrente',
  'player.syncing_aria': 'Sync in corso',
  'player.playback_control_required_tip': 'Permesso richiesto per controllare la riproduzione',
  'player.media_management_required_tip': 'Permesso richiesto per gestire i contenuti',
  'player.not_ready_tip': 'Non ancora pronto',
  'player.track_unplayable_tip': 'Impossibile riprodurre questa traccia',
  'player.volume_locked_tip':
    'Disattiva la sincronizzazione impostazioni per modificare solo questo dispositivo',
  'player.playback_control_checking_tip': 'Verifica del permesso per controllare la riproduzione',
  'player.media_management_checking_tip': 'Verifica del permesso per gestire i contenuti',
  'player.admin_permission_checking_tip': 'Verifica dei permessi di amministratore',
  'player.shuffle_mode': 'Riproduzione casuale',
  'player.sync_compact': 'Sync',
  'player.sync_aria': 'Sync',
  'player.syncing_compact': 'Sync…',
  'player.play_media': 'Riproduci contenuto',
  'player.play_media_compact': 'Media',
  'player.play_media_action': 'Riproduci contenuto',
  'player.add_media': 'Aggiungi contenuto',
  'player.play_start': 'Aggiungi alla playlist',
  'player.select_media': 'Scegli cosa riprodurre',
  'player.play_together': 'Riproduci in sincronia',
  'player.play_speakers': 'Usa come altoparlante',
  'player.auto_sync_label': 'Auto (ms)',
  'player.manual_sync_label': 'Sincronizzazione manuale (ms)',
  'player.manual_sync_hint':
    'Premi + se questo dispositivo suona in ritardo, - se suona in anticipo',

  // ─── Playlist ────────────────────────────────────────────────────
  'playlist.jump_to_current': 'Vai alla traccia in riproduzione',
  'playlist.item_tracks_aria': 'Tracce di {{title}}',
  'playlist.reorder_handle': 'Riordina {{title}}, posizione {{position}}',
  'playlist.move_up': 'Sposta su',
  'playlist.move_down': 'Sposta giù',
  'playlist.reorder_position': '{{title}}, posizione {{position}} di {{total}}',
  'playlist.reorder_lifted':
    'Traccia sollevata. {{title}}, posizione {{position}} di {{total}}. Spostala con i tasti freccia o con i pulsanti Sposta su e Sposta giù, poi premi di nuovo la maniglia per rilasciarla.',
  'playlist.reorder_dropped': 'Traccia rilasciata. {{title}}, posizione {{position}} di {{total}}',
  'playlist.reorder_cancelled':
    'Riordino annullato. {{title}}, posizione {{position}} di {{total}}',
  'playlist.reorder_failed': 'Spostamento della traccia non riuscito',
  'playlist.repeat_all': 'Ripetizione di tutte le tracce attivata',
  'playlist.repeat_one': 'Ripetizione della traccia corrente attivata',
  'playlist.repeat_off': 'Ripetizione disattivata',
  'playlist.shuffle_on': 'Riproduzione casuale attivata',
  'playlist.shuffle_off': 'Riproduzione casuale disattivata',
  'playlist.empty_hint': 'Non ci sono ancora contenuti',
  'playlist.loading_info': 'Caricamento delle informazioni sulla traccia...',
  'playlist.sub_load_failed':
    'Impossibile recuperare le informazioni del video. Premi per riprovare',
  'playlist.select_track': 'Seleziona {{title}}',
  'playlist.select_mode_hint': 'Seleziona questa traccia e attiva la modalità di selezione',
  'playlist.deselect_all': 'Deseleziona tutto',
  'playlist.select_all': 'Seleziona tutto',
  'playlist.selected_count': '{{count}} selezionati',
  'playlist.slots_title': 'Più playlist',
  'playlist.slots_subtitle':
    'Puoi usare più playlist per passare rapidamente da una selezione di tracce all’altra.',
  'playlist.slot_tracks': '{{count}} tracce',
  'playlist.move_title': 'Sposta {{count}} tracce',
  'playlist.copy_action': 'Copia',
  'playlist.move_action': 'Sposta',
  'playlist.video_fallback': 'Caricamento...',
  'playlist.track_fallback': 'Traccia {{idx}}',
  'playlist.video_number': 'Video {{idx}}',
  'playlist.deferred_load_hint':
    'Avvia la riproduzione per caricare le informazioni di tutte le tracce',
  'playlist.host_answer_pending':
    'In attesa di risposta dal dispositivo dell’host\nLa richiesta potrebbe essere applicata più tardi',
  'playlist.queue_full': 'La playlist è piena',
  'playlist.mutation_retry': 'La playlist è cambiata\nRiprova',
  'transfer.host_busy': 'L’host sta elaborando un altro file\nRiprova tra poco',

  // ─── Role ────────────────────────────────────────────────────────
  'role.center_placement': 'Posiziona il dispositivo al centro',
  'role.left_placement': 'Posiziona il dispositivo a sinistra',
  'role.right_placement': 'Posiziona il dispositivo a destra',
  'role.subwoofer_placement': 'Posiziona il dispositivo dove i bassi si diffondono bene',

  // ─── Settings ────────────────────────────────────────────────────
  'settings.theme': 'Tema',
  'settings.ui_sounds': 'Suoni dell’interfaccia',
  'settings.sync_settings': 'Sincronizzazione impostazioni',
  'settings.sync_settings_desc':
    'I dispositivi con questa impostazione attiva sincronizzano volume ed effetti audio.',
  'settings.audio_locked_desc':
    'Disattiva la sincronizzazione impostazioni per modificare solo questo dispositivo.',
  'settings.audio_lock_checking_desc': 'Stiamo verificando i permessi di amministratore.',
  'settings.virtual_effects_title': 'Effetti virtuali',
  'settings.virtual_effects_desc':
    'Applica effetti sintetizzati all’audio. Può causare una forte distorsione.',
  'settings.virtual_effect_bass': 'Bassi',
  'settings.virtual_effect_treble': 'Alti',
  'settings.virtual_effect_surround': 'Surround',
  'settings.language_desc': 'Scegli una lingua o usa quella del sistema.',
  'settings.theme_desc': 'Scegli un tema chiaro o scuro.',
  'player.visualizer_mode_hint': 'Scegli come visualizzare l’audio.',
  'player.visualizer_help':
    'Premi il visualizzatore audio nella schermata principale per passare dal cerchio allo spettro e viceversa.',
  'settings.ui_sounds_desc': 'Attiva o disattiva i suoni di avviso, ingresso, uscita e tocco.',
  'settings.reverb_desc': 'Regola riverbero e risonanza del suono.',
  'settings.eq_desc': 'Regola il timbro del suono. Usalo insieme al controllo del volume.',
  'settings.surround_desc': 'Aumenta la separazione per un suono più avvolgente.',
  'settings.bass_desc': 'Sintetizza le basse frequenze per dare più impatto.',
  'settings.exciter_desc': 'Genera frequenze ultra-alte per dare più brillantezza.',
  'settings.role_center_desc':
    'Questo dispositivo funge da altoparlante centrale.\nPosizionalo al centro.',
  'settings.role_left_desc':
    'Questo dispositivo funge da altoparlante sinistro.\nPosizionalo a sinistra.',
  'settings.role_right_desc':
    'Questo dispositivo funge da altoparlante destro.\nPosizionalo a destra.',
  'settings.role_subwoofer_desc':
    'Questo dispositivo funge da subwoofer.\nPosizionalo dove i bassi si diffondono bene.',
  'settings.dark': 'Scuro',
  'settings.light': 'Chiaro',
  'player.visualizer_circular': 'Circolare',
  'player.visualizer_spectrum': 'Spettro',
  'settings.language': 'Lingua · Language',
  'settings.language_select': 'Scegli',
  'settings.language_system': 'Sistema',
  'settings.language_dialog_title': 'Scegli la lingua',
  'settings.help_translate': 'Aiutaci a tradurre',
  'settings.language_select_aria': 'Apri il menu delle lingue',
  'settings.language_manual_aria': 'Scegli la lingua manualmente',
  'settings.language_system_aria': 'Usa la lingua di sistema',
  'settings.advanced_audio': 'Audio avanzato',
  'settings.spatial_audio': 'Audio spaziale',
  'settings.reverb_title': 'Riverbero',
  'settings.rvb_studio': 'Studio',
  'settings.rvb_arena': 'Arena',
  'settings.rvb_advanced': 'Avanzato',
  'settings.rvb_off': 'Disattivo',
  'settings.reverb_mix': 'Mix riverbero',
  'settings.reverb_decay': 'Tempo di riverbero',
  'settings.reverb_predelay': 'Pre-delay riverbero',
  'settings.reverb_lowcut': 'Filtro passa-alto riverbero',
  'settings.reverb_highcut': 'Filtro passa-basso riverbero',
  'settings.decay_time': 'Tempo di decadimento',
  'settings.predelay': 'Pre-delay',
  'settings.eq_title': 'Equalizzatore',
  'settings.eq_band_aria': 'Equalizzatore {{freq}}',
  'settings.eq_bright': 'Brillante',
  'settings.eq_warm': 'Caldo',
  'settings.eq_advanced': 'Avanzato',
  'settings.eq_off': 'Disattivo',
  'settings.lowpass': 'Filtro passa-basso',
  'settings.highpass': 'Filtro passa-alto',
  'settings.surround_title': 'Surround virtuale',
  'settings.bass_title': 'Bassi virtuali',
  'settings.exciter_title': 'Alti virtuali',
  'settings.subwoofer_adjust': 'Taglio del subwoofer',
  'settings.subwoofer_cutoff': 'Frequenza di taglio del subwoofer',
  'settings.default_0pct': 'Predefinito 0%',
  'settings.default_01s': 'Predefinito 0,1 s',
  'settings.default_20khz': 'Predefinito 20,0 kHz',
  'settings.default_20hz': 'Predefinito 20 Hz',
  'settings.default_120hz': 'Predefinito 120 Hz',
  'settings.default_5s': 'Predefinito 5,0 s',
  'settings.invite_code': 'Codice d’invito',
  'settings.leave_session': 'Esci dalla stanza',
  'connect.rename_reserved': 'Questo nickname è riservato',
  'connect.rename_profanity': 'Il nickname contiene termini inappropriati',
  'settings.invite_share': 'Invito e condivisione',
  'settings.subtab.general': 'Generale',
  'settings.subtab.audio': 'Audio',
  'settings.subtab.connect': 'Connetti',
  'settings.subtab.help': 'Aiuto',

  // ─── Connect ───────────────────────────────────────────────────
  'connect.qr_title': 'Invita tramite QR o link',
  'connect.invite_qr_aria': 'Codice QR d’invito',
  'connect.device_list': '{{count}} dispositivi connessi',
  'connect.administrator_list': '{{count}} amministratori',
  'connect.room_owner_role': 'Proprietario della stanza',
  'connect.administrator_role': 'Amministratore',
  'connect.administrator_offline': 'Offline',
  'connect.administrator_settings_aria': 'Modifica i permessi di amministratore di {{name}}',
  'connect.administrator_revoke_aria': 'Revoca a {{name}} i permessi di amministratore',
  'connect.administrator_grant_aria': 'Concedi a {{name}} i permessi di amministratore',
  'connect.kick_member_aria': 'Rimuovi {{name}}',
  'connect.kick_device_aria': 'Rimuovi {{name}}',
  'connect.administrator_revoke_title': 'Vuoi revocare a {{name}} i permessi di amministratore?',
  'connect.administrator_revoke_message': 'Questa persona non verrà rimossa dalla stanza.',
  'connect.permissions_title': 'Permessi di {{name}}',
  'connect.permission_media_add': 'Gestione contenuti',
  'connect.permission_playback_control': 'Controllo riproduzione',
  'connect.permission_members_kick': 'Rimozione partecipanti',
  'connect.permission_chat_notice': 'Pubblicazione avvisi in chat',
  'connect.permission_inherited': 'Incluso',
  'connect.kick_member_message': 'Vuoi rimuovere tutti i dispositivi connessi come {{name}}?',
  'connect.device_toggle': 'Dispositivi connessi di {{name}}',
  'connect.device_label': 'Dispositivo {{platform}} ({{code}})',
  'connect.device_label_other': 'Altro dispositivo ({{code}})',
  'connect.current_device': 'Questo dispositivo',
  'connect.no_session': 'Apri prima una stanza',
  'connect.generating_qr': 'Generazione codice QR...',
  'connect.qr_load_failed': 'Impossibile caricare il codice QR',
  'connect.kick_title': 'Rimuovi dispositivo',
  'connect.kick_member_title': 'Rimuovi partecipante',
  'connect.kick_message': 'Vuoi rimuovere {{name}} dalla stanza?',
  'connect.kick_yes': 'Rimuovi',
  'connect.kick_no': 'No',
  'connect.kicked_title': 'Rimosso',
  'connect.kicked_message': 'L’host o un amministratore ti ha rimosso da questa stanza.',
  'connect.copy_invite_link': 'Copia il link d’invito',
  'connect.link_copied': 'Link d’invito copiato',
  'connect.code_copied': 'Codice d’invito copiato',
  'connect.room_password_title': 'Password della stanza',
  'connect.room_password_on': 'Password attiva',
  'connect.room_password_show': 'Mostra password',
  'connect.room_password_hide': 'Nascondi password',
  'connect.room_password_copied': 'Password della stanza copiata',
  'connect.room_password_invalid': 'Inserisci una password di 8 cifre',
  'connect.room_password_disabled':
    'Ora non è più richiesta la password per accedere a questa stanza',
  'connect.room_password_apply_pending':
    'La nuova password verrà applicata quando la connessione sarà ripristinata',
  'connect.change_not_saved':
    'Le impostazioni della stanza sono cambiate, quindi non è stato salvato nulla',
  'connect.pin_enabled_removed_message':
    'L’host ha impostato una password per la stanza. Inseriscila per entrare di nuovo.',
  'connect.pin_changed_removed_message':
    'L’host ha cambiato la password della stanza. Inserisci la nuova password per entrare di nuovo.',
  'connect.signaling_healthy': 'Server della stanza online',
  'connect.signaling_expired': 'Connessione alla stanza terminata',
  'connect.signaling_expired_detail':
    'Il tempo per riconnettersi a questa stanza è scaduto.\nLa riproduzione attuale continua. Se rientri, la connessione con la stanza corrente verrà interrotta e la riproduzione si fermerà.',
  'connect.signaling_rejoin': 'Rientra',
  'connect.signaling_recovering': 'Riconnessione…',
  'connect.signaling_failed': 'Connessione al server non riuscita',
  'connect.signaling_recover_action': 'Riconnetti',
  'connect.signaling_recovery_wait': 'Verifica del server della stanza in corso.',
  'connect.signaling_reconnecting': 'Riconnessione al server della stanza · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Connessione al server della stanza ripristinata.',
  'connect.signaling_exhausted':
    'Il server della stanza non risponde.\nI nuovi partecipanti non possono connettersi.',
  'connect.signaling_exhausted_device':
    'Questo dispositivo non riesce a raggiungere il server della stanza.\nVerifica la connessione internet.',
  'connect.signaling_retry': 'Riprova',
  'connect.signaling_restart': 'Riavvia la stanza',
  'connect.signaling_new_room': 'Avvia una nuova stanza',

  // ─── Setup ───────────────────────────────────────────────────────
  'setup.host_button': 'Crea una stanza',
  'setup.guest_button': 'Entra in una stanza',
  'setup.demo_button': 'Scopri l’app',
  'demo.prompt_title': 'Esplora MUSIXQUARE',
  'demo.prompt_message': 'Ciao! Vuoi fare un breve tour delle funzionalità?',
  'demo.prompt_cta': 'Inizia il tour',
  'demo.prompt_later': 'Più tardi',
  'demo.try_later_toast': 'Puoi avviare il tour in qualsiasi momento dalla scheda Aiuto',
  'demo.track_info': 'Info traccia',
  'demo.exit': 'Termina il tour',
  'demo.credit': 'Traccia demo',
  'demo.role_title': 'Imposta il ruolo di questo dispositivo',
  'demo.effects_title': 'Prova gli effetti audio',
  'demo.reverb': 'Riverbero',
  'demo.bass_boost': 'Enfasi bassi',
  'demo.treble_boost': 'Enfasi alti',
  'demo.surround': 'Surround',
  'demo.role_bass_short': 'Bassi',
  'demo.role_center_short': 'Centro',
  'demo.step_nav_label': 'Fasi del tour',
  'demo.step_connect': '1. Connetti',
  'demo.step_role': '2. Ruolo',
  'demo.step_effects': '3. Effetti',
  'demo.step_finish': '4. Termina',
  'demo.session_title': 'La tua stanza: {{code}}',
  'demo.session_subtitle': 'Puoi invitare altri dispositivi in qualsiasi momento.',
  'demo.session_body_connected':
    'Attualmente ci sono {{count}} dispositivi connessi.\nAssegna un ruolo a ciascun dispositivo.',
  'demo.session_body_alone':
    'Al momento è connesso solo questo dispositivo.\nInvita subito un altro dispositivo.',
  'demo.effects_step_title': 'Crea la tua esperienza audio premium.',
  'demo.effects_step_subtitle':
    'Puoi perfezionare queste impostazioni audio avanzate in qualsiasi momento dalle Opzioni.',
  'demo.finish_step_title': 'È tutto pronto!',
  'demo.finish_step_subtitle': 'Entra subito e inizia a riprodurre in sincronia!',
  'demo.track_list_label': 'Elenco tracce demo',
  'demo.host_only_exit': 'Solo l’host può farlo',
  'demo.host_only_tip': 'Solo per l’host',
  'demo.host_ended': 'L’host ha terminato il tour',
  'demo.external_playback_stopped':
    'Il tour ha interrotto la riproduzione di YouTube o dell’audio di sistema',
  'setup.how_to_connect': 'Come connettersi',
  'setup.set_role': 'Imposta il ruolo di questo dispositivo',
  'setup.what_sound': 'Cosa deve riprodurre questo dispositivo?',
  'setup.change_later': 'Potrai modificarlo in qualsiasi momento dalle Opzioni.',
  'setup.welcome_title': 'Ti diamo il benvenuto',
  'setup.join_session_subtitle': 'Stai per accedere alla stanza {{code}}.',
  'setup.select_role': 'Seleziona un ruolo',
  'setup.select_role_alt': 'Seleziona un ruolo',
  'setup.greeting': 'Ciao!',
  'setup.hello_select_role': 'Crea una stanza o entra in una già esistente.',
  'setup.enter_code': 'Inserisci il codice d’invito a 6 cifre',
  'setup.enter_host_code': 'Inserisci il codice d’invito',
  'setup.enter_host_code_alt': 'Scansiona il codice QR o inserisci il codice.',
  'setup.scan_qr': 'Scansiona il codice QR',
  'setup.camera_permission_denied':
    'L’accesso alla fotocamera non è consentito\nConsentilo nelle impostazioni del browser o inserisci il codice',
  'setup.camera_not_found': 'Non è stata trovata una fotocamera utilizzabile\nInserisci il codice',
  'setup.camera_unavailable': 'Impossibile avviare la fotocamera\nInserisci il codice',
  'setup.camera_stream_stalled':
    'La fotocamera non si è avviata\nApri nel browser o inserisci il codice',
  'setup.connect_devices': 'Ora connetti altri dispositivi.',
  'setup.enter_code_connect': 'Codice d’invito',
  'setup.last_step': 'Iniziamo!',
  'setup.joining': 'Accesso...',
  'setup.six_digit_enter': 'Inserisci il numero di 6 cifre',

  // ─── Help ────────────────────────────────────────────────────────
  'help.need_help': 'Serve aiuto?',
  'help.install_app': 'Installa l’app web',
  'help.local_recommended': 'Rete locale consigliata',
  'help.connect_all_wifi':
    'La connessione è più stabile quando tutti i dispositivi sono sulla stessa rete',
  'help.local_file': 'Seleziona file locale',
  'help.load_local': 'Carica file locale',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'In modalità YouTube, le impostazioni dei ruoli e gli effetti audio non sono disponibili.',
  'help.media_synced_detail':
    'Il contenuto selezionato viene riprodotto contemporaneamente su tutti i dispositivi connessi.',
  'help.wifi_hotspot':
    'Puoi anche usare l’hotspot per connettere tutti i dispositivi alla stessa rete',

  // ─── Chat ────────────────────────────────────────────────────────
  'chat.title': 'Chat',
  'chat.open': 'Apri la chat',
  'chat.open_unread': 'Apri la chat, messaggi non letti: {{count}}',
  'chat.placeholder': 'Messaggio o / per comandi...',
  'chat.input_label': 'Messaggio di chat',
  'chat.send': 'Invia',
  'chat.start': 'Scrivi qualcosa per iniziare!',

  // ─── Chat Commands ──────────────────────────────────────────────
  'chat.muted_placeholder': 'Non puoi scrivere in questa chat',
  'chat.cmd_frozen': 'La chat è stata bloccata',
  'chat.cmd_unfrozen': 'La chat è stata sbloccata',
  'chat.cmd_frozen_blocked': 'La chat è attualmente bloccata',
  'chat.cmd_muted': '{{name}} non può più scrivere in chat',
  'chat.cmd_unmuted': '{{name}} può di nuovo scrivere in chat',
  'chat.cmd_clear': 'La cronologia della chat è stata svuotata',
  'chat.cmd_filter_on': 'Filtro per parole inappropriate attivato',
  'chat.cmd_filter_off': 'Filtro per parole inappropriate disattivato',
  'chat.cmd_slowmode_on': 'Modalità lenta attiva: puoi inviare un messaggio ogni {{sec}} secondi',
  'chat.cmd_slowmode_off': 'Modalità lenta disattivata',
  'chat.cmd_slowmode_wait': 'Attendi {{sec}} secondi prima di inviare un nuovo messaggio',
  'chat.cmd_notice_prefix': 'Avviso',
  'chat.cmd_notice_off': 'L’avviso è stato rimosso per tutti',
  'chat.notice_close_title': 'Chiudi avviso',
  'chat.notice_close_message':
    'Se lo rimuovi per tutti, l’avviso scompare anche dagli schermi degli altri.',
  'chat.notice_close_here': 'Solo sul mio schermo',
  'chat.notice_close_everyone': 'Rimuovi per tutti',
  'chat.system_sender': 'SISTEMA',
  'chat.bot_unavailable': 'Il BOT è disponibile solo nelle stanze PRO',
  'chat.bot_processing': 'Il BOT sta elaborando la richiesta...',
  'chat.bot_busy': 'Invialo di nuovo quando la richiesta in corso è terminata',
  'chat.bot_completed': 'Richiesta BOT completata',
  'chat.bot_failed': 'Il BOT non ha potuto completare la richiesta',
  'chat.bot_no_results': 'Nessuna traccia corrispondente. Scrivi il titolo insieme all’artista',
  'chat.bot_not_run':
    'Non ho eseguito l’azione. Prova per esempio con "aggiungi due brani jazz" o "metti la prossima traccia"',
  'chat.bot_remove_by_number':
    'Per eliminare solo alcune tracce, indica i loro numeri, per esempio "remove track 3"',
  'chat.bot_clear_hint': 'Per eliminarle tutte, scrivi "clear the playlist"',
  'chat.bot_track_missing': 'Nella playlist non c’è una traccia con quel numero',
  'chat.bot_playlist_missing': 'Quella playlist non è disponibile',
  'chat.bot_cleared': 'Playlist svuotata. Tracce eliminate: {{count}}',
  'chat.bot_list_empty': 'La playlist è già vuota',
  'chat.bot_playing': 'Avvio la riproduzione',
  'chat.bot_playing_track': 'Riproduco la traccia {{number}}',
  'chat.bot_paused': 'Riproduzione in pausa',
  'chat.bot_next': 'Passo alla traccia successiva',
  'chat.bot_added_tracks': 'Tracce aggiunte dal BOT: {{count}}',
  'chat.bot_added_and_playing': 'Tracce aggiunte dal BOT: {{count}}. Riproduzione avviata',
  'chat.bot_rate_limited': 'Limite di richieste BOT raggiunto. Riprova tra {{duration}}',
  'chat.decode_skip_system_message':
    'Impossibile riprodurre questa traccia. Passaggio alla traccia successiva.',
  'chat.large_track_playback_system_message':
    'Questa traccia è molto grande, quindi potresti riscontrare dei ritardi durante la riproduzione.',
  'chat.large_local_track_system_message':
    'Il file di questa traccia è molto grande e potrebbe non essere riprodotto su alcuni dispositivi.',
  'chat.device_track_unavailable_system_message':
    'Questo dispositivo non riesce a riprodurre la traccia corrente.',
  'chat.system_audio_started_system_message':
    'La condivisione dell’audio di sistema è iniziata. Gli altri dispositivi lo riproducono con un leggero ritardo. Per evitare l’eco, abbassa il più possibile il volume del computer che condivide.',
  'chat.system_audio_stopped_system_message':
    'La condivisione dell’audio di sistema è terminata. Rialza il volume del computer che condivideva, così torna a funzionare come altoparlante.',
  'chat.remote_upload_limited_system_message':
    'Limite di caricamento raggiunto\nI partecipanti remoti potranno ascoltare dopo che l’host avrà atteso al massimo un’ora e riprovato',
  'chat.remote_storage_quota_system_message':
    'Limite di condivisione remota raggiunto.\nI partecipanti remoti potranno ascoltare dopo che l’host avrà atteso al massimo un’ora e riprovato.',
  'chat.remote_upload_failed_system_message':
    'Impossibile caricare il file remoto\nI partecipanti remoti lo sentiranno quando l’host lo riprodurrà di nuovo',
  'chat.remote_file_too_large_system_message':
    'Questo file supera i 200 MB e non può essere ricevuto',
  'chat.host_background_system_message':
    'L’host è in background. La stanza potrebbe essere instabile',
  'chat.host_unresponsive_system_message':
    'Il dispositivo dell’host non risponde. La stanza potrebbe essere instabile',
  'chat.host_back_system_message': 'L’host è tornato',
  'chat.network_lost_system_message':
    'Questo dispositivo è offline. Verifica la connessione internet',
  'chat.network_back_system_message': 'Connessione con l’host ripristinata',
  'chat.missed_while_disconnected':
    'I messaggi inviati mentre eri disconnesso non possono essere mostrati',
  'chat.pinned_close': 'Chiudi avviso',
  'chat.cmd_whisper_from': 'Messaggio privato da {{name}}',
  'chat.cmd_whisper_to': 'Messaggio privato per {{name}}',
  'chat.preview_whisper_from': 'Privato da {{name}}',
  'chat.preview_whisper_to': 'Privato per {{name}}',
  'chat.cmd_target_not_found': 'Partecipante non trovato: {{target}}',
  'chat.cmd_no_permission': 'Non hai i permessi necessari per usare questo comando',
  'chat.not_applied':
    'Ciò che hai appena inviato non è arrivato nella stanza\nRiprova tra qualche istante',
  'chat.whisper_not_delivered':
    'L’altra persona è disconnessa, quindi il messaggio privato non è stato consegnato',
  'chat.cmd_self_refused': 'Non puoi usare questo comando su di te',
  'chat.cmd_kick_protected': 'L’host e gli amministratori non possono essere rimossi',
  'chat.cmd_kick_protected_pro':
    'Il proprietario della stanza e gli amministratori non possono essere rimossi',
  'chat.cmd_nick_changed': 'Nickname cambiato in {{name}}',
  'chat.cmd_already_op': '{{name}} è già un amministratore',
  'chat.cmd_not_op': '{{name}} non è un amministratore',
  'chat.cmd_op_granted': '{{name}} ora è un amministratore',
  'chat.cmd_op_revoked': '{{name}} non è più un amministratore',
  'chat.cmd_op_pro':
    'Nelle stanze PRO, il proprietario della stanza sceglie gli amministratori dalla scheda Connetti',
  'chat.cmd_help_title': 'Comandi disponibili',
  'chat.cmd_help_target_hint':
    '* Per [partecipante], inserisci il numero o il nickname mostrato da /users (es. #1)',
  'chat.cmd_unknown': 'Comando sconosciuto: /{{cmd}}',
  'chat.cmd_usage': 'Uso: {{usage}}',
  'chat.cmd_users_title': 'Partecipanti connessi',
  'chat.cmd_users_me': 'io',

  // ─── Command usage & description (i18n) ────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [richiesta]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 secondi]',
  'chat.cmd_u_w': '/w [partecipante] [messaggio]',
  'chat.cmd_u_whisper': '/whisper [partecipante] [messaggio]',
  'chat.cmd_u_notice': '/notice [messaggio | off]',
  'chat.cmd_u_nick': '/nick [nuovo nickname]',
  'chat.cmd_u_kick': '/kick [partecipante]',
  'chat.cmd_u_op': '/op [partecipante]',
  'chat.cmd_u_deop': '/deop [partecipante]',
  'chat.cmd_u_mute': '/mute [partecipante]',
  'chat.cmd_u_unmute': '/unmute [partecipante]',
  'chat.cmd_d_help': 'Elenco dei comandi',
  'chat.cmd_list_aria': 'Elenco dei comandi',
  'chat.cmd_d_users': 'Visualizza i partecipanti connessi',
  'chat.cmd_d_bot': 'Chiedi all’IA di gestire la playlist',
  'chat.cmd_d_clear': 'Svuota la cronologia della chat per tutti',
  'chat.cmd_d_screensaver': 'Apri salvaschermo',
  'chat.cmd_d_filter': 'Filtra parole inappropriate',
  'chat.cmd_d_freeze': 'Blocca la chat',
  'chat.cmd_d_slowmode': 'Modalità lenta (0\u00a0=\u00a0disattivata)',
  'chat.cmd_d_w': 'Invia messaggio privato',
  'chat.cmd_d_notice': 'Invia un avviso',
  'chat.cmd_d_nick': 'Cambia nickname (accesso richiesto)',
  'chat.cmd_d_kick': 'Rimuovi partecipante',
  'chat.cmd_d_op': 'Nomina amministratore',
  'chat.cmd_d_deop': 'Revoca i permessi di amministratore',
  'chat.cmd_d_mute': 'Silenzia il partecipante in chat',
  'chat.cmd_d_unmute': 'Riattiva il partecipante in chat',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Mostra la diagnostica di sistema',
  'chat.debug_copied':
    'Informazioni di diagnostica copiate negli appunti\nSe riscontri un errore, inviale allo sviluppatore',
  'chat.seek_to': 'Passa a {{time}}',
  'chat.seek_past_end': 'Questa traccia dura meno di {{time}}',
  'chat.copied': 'Messaggio copiato',
  'chat.copy_hint': 'Premi Invio per copiare questo messaggio',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Inserisci link di YouTube',
  'youtube.enter_source': 'Link di YouTube o termine di ricerca',
  'youtube.enter_link_prompt': 'Inserisci un link di YouTube o un termine di ricerca',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Guarda YouTube insieme',
  'youtube.ready': 'YouTube è pronto!\nPremi Riproduci per iniziare',
  'youtube.thumbnail': 'Anteprima del video di YouTube',
  'youtube.load_fail': 'Impossibile caricare YouTube\nVerifica la connessione internet',
  'youtube.video_unavailable': 'Video non disponibile, passaggio alla traccia successiva...',
  'youtube.device_unavailable': 'Questo dispositivo non riesce a riprodurre questo video',
  'youtube.device_unavailable_next':
    'Questo dispositivo non riesce a riprodurre questo video\nProva con la traccia successiva',
  'youtube.video_unplayable': 'Impossibile riprodurre questo video',
  'youtube.load_timeout': 'Il caricamento di YouTube ha impiegato troppo tempo\nRiprova',
  'youtube.invalid_link': 'Link di YouTube non valido',
  'youtube.effects_disabled':
    'Guarda YouTube insieme agli altri\nGli effetti audio avanzati sono disattivati',
  'youtube.enter_link_placeholder': 'Inserisci il link di un video o di una playlist',
  'youtube.enter_source_toast': 'Inserisci un termine di ricerca o un link di YouTube',
  'youtube.fetching_info': 'Recupero informazioni video...',
  'youtube.fetch_failed': 'Impossibile recuperare le informazioni del video',
  'youtube.link_refused':
    'Impossibile aggiungere questo link\nPotrebbe essere privato, eliminato o non consentito fuori da YouTube',
  'youtube.playlist_too_long':
    'La playlist è troppo lunga\nSi possono aggiungere fino a 5.000 video',
  'youtube.playlist_name_unknown': 'Nome della playlist non disponibile, ma puoi aggiungerla',
  'youtube.playlist_refused_video_added':
    'Impossibile caricare la playlist, viene aggiunto solo questo video',
  'youtube.enter_link_toast': 'Inserisci un link di YouTube',
  'youtube.tap_to_play': 'TOCCA PER RIPRODURRE',
  'youtube.added_to_playlist': 'Aggiunto alla playlist',
  'youtube.search_button': 'Cerca',
  'youtube.search_prompt': 'Premi Invio o “Cerca” per trovare un video',
  'youtube.search_prompt_long': 'Premi Invio o “Cerca” per cercare con i primi 120 caratteri',
  'youtube.searching': 'Ricerca su YouTube...',
  'youtube.search_no_results': 'Nessun risultato trovato',
  'youtube.search_failed': 'Impossibile cercare su YouTube\nRiprova tra qualche istante',
  'youtube.search_limited':
    'La ricerca non è disponibile al momento\nIncolla un link di YouTube per aggiungerlo',
  'youtube.search_selected': 'Puoi aggiungere il video selezionato alla playlist',
  'youtube.search_results': 'Risultati di ricerca su YouTube',
  'youtube.live_sync_warning': 'Le dirette sono difficili da sincronizzare con precisione',

  // ─── Network ─────────────────────────────────────────────────────
  'network.disconnected': 'Connessione interrotta',
  'network.cant_join': 'Stanza non trovata.\nVerifica la connessione di rete.',
  'network.session_full': 'La stanza è piena',
  'network.session_full_detail':
    'Questa stanza ha già raggiunto il massimo di 100 dispositivi connessi, incluso quello dell’host.',
  'network.op_granted': 'Ti sono stati concessi i permessi di amministratore',
  'network.op_revoked': 'I permessi di amministratore sono stati revocati',
  'network.op_ended_by_login': 'Dopo l’accesso, {{name}} non ha più i permessi di amministratore',

  // ─── Toast (dynamic) ────────────────────────────────────────────
  'toast.screensaver_youtube':
    'Il salvaschermo non è disponibile durante la riproduzione di YouTube',
  'toast.device_disconnected': '{{name}} si è disconnesso',
  'toast.devices_disconnected': '{{count}} dispositivi si sono disconnessi',
  'toast.device_conn_error': 'Errore di connessione con {{name}}',
  'toast.device_kicked': '{{name}} è stato rimosso',
  'toast.physical_device_kicked': '{{name}} è stato rimosso',
  'toast.already_left_room': '{{name}} ha già lasciato la stanza',
  'toast.administrator_already_revoked': 'I permessi di amministratore erano già stati revocati',
  'toast.remote_decode_device_wait':
    'Un dispositivo non è riuscito a riprodurre questa traccia\nLa riproduzione continua sugli altri',
  'toast.added_tracks': '{{count}} tracce aggiunte',
  'toast.tracks_left_out_full': 'Non aggiunte perché la playlist è piena: {{count}}',
  'toast.deleted_tracks': '{{count}} tracce eliminate',
  'toast.copied_tracks': '{{count}} tracce copiate',
  'toast.moved_tracks': '{{count}} tracce spostate',
  'toast.preparing': 'Preparazione: {{name}}',
  'toast.file_save_error': 'Errore di salvataggio del file: {{name}}',
  'toast.preparing_next': 'Preparazione traccia successiva... ({{name}})',
  'toast.file_read_error': 'Errore di lettura del file: {{name}}',
  'toast.host_ended_connection': 'L’host ha chiuso la connessione',
  'toast.host_background_blocked':
    'Il dispositivo dell’host è in background\nRiprova quando l’host avrà riaperto l’app',
  'toast.host_demo_blocked': 'L’host sta mostrando il tour\nRiprova quando è finito',
  'toast.host_unresponsive_chat':
    'Impossibile inviare il messaggio\nIl dispositivo dell’host non risponde',
  'toast.host_unresponsive_blocked':
    'Impossibile inviare la richiesta\nIl dispositivo dell’host non risponde',
  'toast.host_audio_stopped':
    'L’audio è fermo sul dispositivo dell’host\nLa riproduzione partirà quando l’host riattiverà l’audio',
  'toast.offline_chat': 'Impossibile inviare il messaggio\nVerifica la connessione internet',
  'toast.offline_blocked': 'Impossibile inviare la richiesta\nVerifica la connessione internet',
  'toast.announcement_available': 'Nuovo avviso\nControlla la chat',

  // ─── Toast (static) ─────────────────────────────────────────────
  'toast.copy_failed': 'Copia non riuscita',
  'toast.email_copied': 'Indirizzo email copiato negli appunti!',
  'toast.settings_sync_enabled': 'La sincronizzazione delle impostazioni è attiva',
  'toast.settings_sync_admin_required':
    'La sincronizzazione delle impostazioni è attiva\nPer questo dispositivo disattivala dalle Opzioni',
  'toast.language_load_failed': 'Impossibile caricare la lingua\nVerifica la connessione internet',
  'toast.virtual_bass_on': 'I bassi virtuali sono attivi',
  'toast.virtual_bass_off': 'I bassi virtuali sono disattivati',
  'toast.virtual_treble_on': 'Gli alti virtuali sono attivi',
  'toast.virtual_treble_off': 'Gli alti virtuali sono disattivati',
  'toast.virtual_surround_on': 'Il surround virtuale è attivo',
  'toast.virtual_surround_off': 'Il surround virtuale è disattivato',
  'toast.virtual_effects_off': 'Tutti gli effetti virtuali sono disattivati',
  'toast.media_management_required': 'È richiesto il permesso per gestire i contenuti',
  'toast.playback_control_required': 'È richiesto il permesso per controllare la riproduzione',
  'toast.member_management_required': 'È richiesto il permesso per rimuovere i partecipanti',
  'toast.chat_notice_required': 'È richiesto il permesso per pubblicare avvisi in chat',
  'toast.room_owner_required': 'Solo il proprietario della stanza può modificarlo',
  'toast.media_management_checking':
    'Stiamo verificando il permesso per gestire i contenuti\nRiprova tra qualche istante',
  'toast.playback_control_checking':
    'Stiamo verificando il permesso per controllare la riproduzione\nRiprova tra qualche istante',
  'toast.member_management_checking':
    'Stiamo verificando il permesso per rimuovere i partecipanti\nRiprova tra qualche istante',
  'toast.chat_notice_checking':
    'Stiamo verificando il permesso per pubblicare avvisi in chat\nRiprova tra qualche istante',
  'toast.admin_permission_checking':
    'Stiamo verificando i permessi di amministratore\nRiprova tra qualche istante',
  'toast.room_owner_checking':
    'Stiamo verificando i permessi del proprietario della stanza\nRiprova tra qualche istante',
  'toast.host_checking': 'Stiamo verificando i permessi dell’host\nRiprova tra qualche istante',
  'toast.system_audio_owner_required':
    'Solo l’host può condividere l’audio di sistema\nUsa la scheda che ha aperto la stanza',
  'toast.host_setting_required': 'Solo l’host può modificare questa impostazione',
  'toast.no_tracks': 'Nessuna traccia da riprodurre',
  'toast.add_media_to_play': 'Aggiungi contenuti da riprodurre',
  'toast.no_invite_code': 'Codice d’invito non ancora generato',
  'toast.cant_select_file': 'Impossibile selezionare il file',
  'toast.unsupported_files_excluded': 'File non supportati esclusi: {{count}}',
  'toast.oversized_files_excluded': 'File oltre 200 MB esclusi: {{count}}',
  'toast.no_supported_audio_files':
    'Nessun file audio supportato da aggiungere\nSeleziona un file come mp3, m4a o wav',
  'toast.folders_not_added':
    'Non è possibile aggiungere cartelle\nSeleziona i file all’interno della cartella',
  'dialog.large_room_file.title': 'Condivisione di file in una stanza grande',
  'dialog.large_room_file.message':
    'Sulla stessa rete ci sono più di 8 dispositivi dei partecipanti, quindi i file vengono inviati tramite un server Internet. Può richiedere più tempo.\n\nVuoi continuare?',
  'dialog.continue': 'Continua',
  'toast.sync_reset': 'Sincronizzazione manuale riportata a 0',
  'toast.stop_sent': 'Richiesta di arresto inviata',
  'toast.hprecision_sync': 'Preparazione dell’audio…',
  'toast.file_ready': 'Il file è pronto!\nPremi il pulsante Riproduci',
  'toast.file_ready_too_large_for_some':
    'Il file è pronto!\nAlcuni partecipanti non possono riceverlo perché supera i 200 MB',
  'toast.many_local_participants':
    'Sulla stessa rete ci sono più di 8 dispositivi dei partecipanti\nDal prossimo file, la ricezione potrebbe richiedere più tempo',
  'toast.sync_not_in_system_audio': 'Sincronizzazione non disponibile con l’audio di sistema',
  'toast.sync_not_ready': 'Non ancora pronto\nRiprova tra qualche istante',
  'toast.sync_no_media':
    'Non ci sono contenuti da sincronizzare\nPrima seleziona un contenuto da riprodurre',
  'toast.track_unplayable_here':
    'Questo dispositivo non riesce a riprodurre la traccia corrente\nRientra nella stanza per riprovare',
  'toast.host_ad': 'L’host sembra guardare una pubblicità',
  'toast.yt_sync_start': 'Sincronizzazione...',
  'toast.yt_rendezvous_start': 'Sincronizzazione con l’host...',
  'toast.yt_rendezvous_done': 'Sincronizzazione completata',
  'toast.yt_rendezvous_host_paused': 'L’host è in pausa, allineata solo la posizione',
  'toast.yt_rendezvous_no_data': 'Nessun dato di riproduzione dall’host\nRiprova tra poco',
  'toast.yt_rendezvous_timeout': 'Sincronizzazione non riuscita\nRiprova tra qualche istante',
  'toast.yt_manual_sync_prompt':
    'È appena stata tentata la sincronizzazione automatica\nSe noti ancora latenza, regola il valore manualmente',
  'toast.playlist_ended': 'La riproduzione dell’ultimo contenuto è terminata',
  'toast.connection_closing': 'Connessione interrotta, impostazioni non sincronizzate',
  'toast.host_changed_setting': 'Il volume o gli effetti audio della stanza sono cambiati',
  'toast.session_mismatch': 'Il trasferimento del file verrà ritentato',

  // ─── Transfer ────────────────────────────────────────────────────
  'transfer.demo_loading': 'Caricamento traccia demo dal server...',
  'transfer.demo_loaded': 'Traccia demo pronta',
  'transfer.demo_load_fail': 'Impossibile caricare il tour\nRiprova tra qualche istante',
  'transfer.demo_loading_short': 'Caricamento traccia demo...',
  'transfer.file_requesting': 'Richiesta file in corso...',
  'transfer.file_sending': 'Invio file in corso…',
  'transfer.file_wait': 'In attesa del file...\nAttendi qualche istante',
  // Remote file sharing (R2-backed transfer)
  'share.remote.uploading': 'Caricamento file in corso...',
  'share.remote.upload_ready': 'Condivisione remota pronta',
  'share.remote.waiting': 'In attesa del file remoto...',
  'share.remote.downloading': 'Download del file remoto in corso...',
  'share.remote.upload_failed': 'Condivisione remota non riuscita: {{msg}}',
  'share.remote.retry_message': 'I partecipanti remoti non sentono questa traccia. Vuoi riprovare?',
  'share.remote.timeout': 'Tempo scaduto per la condivisione remota',
  'share.remote.too_large': 'Il file supera il limite consentito (max 200 MB)',
  'share.remote.network_error': 'Errore di rete durante la condivisione remota',
  'share.remote.download_network_error':
    'Errore di rete durante il download del file\nRientra nella stanza per riprovare',
  'share.remote.rate_limited':
    'Troppe richieste di condivisione remota\nRiprova tra qualche istante',
  'share.remote.upload_limited':
    'Limite di caricamento raggiunto\nAttendi al massimo un’ora, poi riprova',
  'share.remote.quota_reached':
    'Spazio per la condivisione remota esaurito\nAttendi al massimo un’ora, poi riprova',
  'share.remote.expired': 'Il link del file remoto è scaduto\nRientra nella stanza per riprovare',
  'share.remote.unavailable': 'Condivisione remota non riuscita\nRiprova tra qualche istante',
  'transfer.preload_fail':
    'Impossibile caricare la traccia\nIl trasferimento del file verrà ritentato',
  'transfer.download_finishing': 'Completamento del download...',
  'transfer.preparing_next': 'Preparazione traccia successiva...',
  'transfer.preparation_delayed':
    'La preparazione sta richiedendo più tempo...\nIl file viene richiesto di nuovo all’host',
  'transfer.receiving': 'Ricezione in corso...',
  'transfer.check_conn_type': 'Verifica della connessione...',
  'transfer.preload_pending': 'In attesa del precaricamento: {{name}}',
  'transfer.preparing_name': 'Preparazione: {{name}}',
  'transfer.recovery_failed': 'Download del file non riuscito\nRientra nella stanza per riprovare',
  'transfer.source_unreadable':
    'Impossibile leggere il file da inviare ai partecipanti\nAggiungi di nuovo la traccia',

  // ─── Error ───────────────────────────────────────────────────────
  'error.https_required': 'È richiesto HTTPS: funziona solo con una connessione sicura',
  'error.browser_update': 'Aggiorna il browser a una versione recente.',
  'error.load_failed': 'Caricamento non riuscito: {{msg}}',
  'error.track_unplayable': 'Impossibile riprodurre questa traccia',
  'error.long_file_format':
    'Questo dispositivo non può riprodurre file lunghi in questo formato\nI file MP3, FLAC, WAV e AAC si possono riprodurre',
  'error.audio_decode_fail': 'Non è stato possibile riprodurre la traccia',
  'error.all_tracks_failed': 'Nessuna traccia riproducibile nella playlist',
  'error.audio_engine_prepare': 'Impossibile preparare il motore audio',
  'error.session_create_fail': 'Impossibile creare la stanza',
  'error.network_generic': 'Errore di rete rilevato',
  'error.session_handshake_failed':
    'Impossibile completare la connessione alla stanza. Ricarica la pagina su entrambi i dispositivi e riprova.',
  'error.host_unreachable':
    'Impossibile connettersi al dispositivo dell’host\nProva un’altra rete o chiedi all’host di aprire l’app',
  'error.host_disconnected': 'Connessione con l’host interrotta',
  'error.host_conn_error': 'Errore di connessione con l’host',
  'error.connect_failed': 'Connessione non riuscita',
  'error.peer_not_ready': 'La connessione tra i dispositivi non è ancora pronta',
  'error.network_init_failed': 'Inizializzazione della rete non riuscita',
  'error.no_host_id': 'Identificativo dell’host non trovato',
  'error.peer_unavailable': 'Stanza non trovata\nVerifica il codice inserito',
  'error.host_left':
    'L’host sembra aver lasciato la stanza\nSe l’host apre una nuova stanza, entra con il nuovo codice',
  'error.host_away': 'L’host non è connesso in questo momento\nRiprova tra qualche istante',
  'error.network_issue': 'Problema di rete rilevato\nVerifica la connessione internet',
  'error.signal_server_fail':
    'Impossibile raggiungere il server della stanza\nRiprova tra qualche istante',
  'error.service_maintenance': 'Il servizio è in manutenzione\nRiprova tra qualche istante',
  'error.server_disconnected': 'Connessione al server interrotta',
  'error.session_id_unavailable': 'Identificativo della stanza non disponibile\nRiprova',
  'error.webrtc_failed':
    'Impossibile connettere i dispositivi\nProva con un’altra rete o un altro browser',
  'error.browser_unsupported':
    'Questo browser non supporta le connessioni in tempo reale\nUsa la versione più recente di Chrome o Safari',
  'error.ssl_required': 'È richiesta una connessione sicura (HTTPS)',
  'error.room_password_required': 'Questa stanza richiede una password per accedere.',
  'error.room_password_invalid': 'Password errata.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Aggiungi file locali',
  'dialog.file_drop.message': 'Vuoi aggiungere {{count}} file?',
  'dialog.file_drop.unsupported_notice': '{{count}} file non supportati non verranno aggiunti.',
  'dialog.file_drop.folder_notice': 'Le cartelle non verranno aggiunte.',
  'dialog.return_home_title': 'Esci dalla stanza',
  'dialog.return_home_msg': 'Vuoi tornare alla schermata iniziale?',
  'dialog.return_home_detail': 'La connessione con la stanza corrente verrà interrotta.',
  'dialog.return_home_host_detail': 'Se esci, la stanza verrà chiusa e tutti verranno disconnessi.',
  'dialog.return_home_uploads': 'Il caricamento di {{count}} tracce verrà annullato.',
  'dialog.leaving_session': 'Uscita in corso...',
  'dialog.refreshing_session': 'Aggiornamento della stanza...',
  'dialog.background_resume_title': 'L’app è passata brevemente in background',
  'dialog.audio_recovery_title': 'L’audio si è interrotto inaspettatamente',
  'dialog.audio_recovery_message':
    'Questo dispositivo non emette alcun suono. Premi il pulsante qui sotto per riattivare l’audio. La stanza resterà connessa.',
  'dialog.audio_recovery_action': 'Riattiva audio',
  'dialog.background_resume_message':
    'Se la sincronizzazione non è corretta o non senti l’audio, chiudi completamente l’app e riaprila.',
  'dialog.background_resume_host_message':
    'Se la sincronizzazione non è corretta o non senti l’audio, metti in pausa e riavvia la riproduzione.\nSe chiudi l’app, la stanza verrà chiusa e tutti verranno disconnessi.',
  'dialog.background_resume_sync_fallback_message':
    'Se la sincronizzazione non è corretta o non senti l’audio, chiudi completamente l’app e riaprila.',
  'dialog.got_it': 'Ho capito',
  'dialog.continue_using': 'Continua',
  'dialog.leave_session': 'Esci',
  'dialog.host_unresponsive_title': 'Nessuna risposta dal dispositivo dell’host',
  'dialog.host_unresponsive_message':
    'Verifica che MUSIXQUARE sia aperto sul dispositivo dell’host.\nPuoi continuare ad aspettare o uscire dalla stanza.',
  'dialog.offline_message':
    'Verifica la connessione internet.\nPuoi continuare ad aspettare o uscire dalla stanza.',
  'dialog.keep_waiting': 'Continua ad aspettare',
  'dialog.keep_open_title': 'Tieni l’app aperta',
  'dialog.keep_open_message':
    'Le tracce di YouTube possono interrompersi o perdere la sincronizzazione se passi a un’altra app o lo schermo si spegne.\nSe il dispositivo dell’host passa in background, l’intera stanza può fermarsi.',
  'dialog.keep_open_message_pro':
    'Le tracce di YouTube possono interrompersi o perdere la sincronizzazione se passi a un’altra app o lo schermo si spegne.',
  'dialog.sw_update_title': 'Nuovo aggiornamento',
  'dialog.sw_update_msg': 'È disponibile una nuova versione\nAggiorna la pagina per applicarla',
  'dialog.sw_update_apply': 'Applica',
  'dialog.sw_update_apply_msg':
    'È disponibile una nuova versione.\nApplicandola, la pagina verrà ricaricata.',
  'dialog.sw_update_room_host_msg':
    'È disponibile una nuova versione.\nPer applicarla devi riaprire la stanza.',
  'dialog.sw_update_room_guest_msg':
    'È disponibile una nuova versione.\nPer applicarla devi rientrare nella stanza.',
  'dialog.feature_refresh_title': 'È necessario aggiornare la pagina',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE è stato aggiornato.\nAggiorna la pagina per continuare a usarlo normalmente.',
  'dialog.feature_refresh_offline_msg':
    'Problema di rete rilevato.\nVerifica la connessione internet.',
  'dialog.feature_refresh_room_host_note': 'Se aggiorni la pagina, devi riaprire la stanza.',
  'dialog.feature_refresh_room_guest_note': 'Se aggiorni la pagina, devi rientrare nella stanza.',
  'dialog.reconnect_ask': 'Vuoi provare a riconnetterti?',
  'dialog.host_lost_msg': 'L’host ha lasciato la stanza o la connessione internet si è interrotta.',
  'dialog.last_message_unconfirmed': 'Il tuo ultimo messaggio potrebbe non essere stato recapitato',
  'dialog.reconnect': 'Riconnetti',
  'dialog.go_back': 'Indietro',
  'dialog.step_next': 'Avanti',
  'dialog.step_back': 'Indietro',
  'dialog.room_password_title': 'Inserisci la password della stanza',
  'dialog.room_password_msg': 'Per accedere a questa stanza è necessaria una password.',
  'dialog.room_password_retry_msg': 'La password inserita è errata',
  'dialog.room_password_timeout_msg':
    'Tempo di connessione scaduto. Inserisci di nuovo la password.',
  'dialog.room_password_placeholder': 'Password di 8 cifre',
  'dialog.room_password_rate_limited':
    'Hai inserito una password errata troppe volte\nRiprova tra {{count}} minuti',
  'dialog.room_password_rate_limited_later':
    'Hai inserito una password errata troppe volte\nRiprova tra poco',
  'dialog.session_lost_msg':
    'L’app è passata in modalità di risparmio energetico o ha perso la connessione, interrompendo il collegamento con gli altri dispositivi. Riavvia per aprire una nuova stanza.',
  'dialog.session_lost_guest_msg':
    'L’app è passata in modalità di risparmio energetico o ha perso la connessione, interrompendo il collegamento con gli altri dispositivi. Riavvia per rientrare in questa stanza.',
  'dialog.session_lost_btn': 'Riavvia',

  // ─── PRO Rooms ──────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Scegli un account per questa stanza PRO',
  'pro.activation_account_message': 'Vuoi registrare questa stanza all’account “{{name}}”?',
  'pro.activation_account_login_message':
    'Accedi con l’account a cui vuoi registrare questa stanza.',
  'pro.activation_account_continue': 'Registra',
  'pro.activation_account_switch': 'Altro account',
  'pro.activation_account_unavailable':
    'Non siamo riusciti a verificare il tuo account. Riprova tra poco.',
  'pro.claim_retry_title': 'Vuoi riprovare con il link PRO?',
  'pro.claim_retry_message':
    'La connessione si è interrotta. Il link rimane al sicuro in questa schermata, quindi puoi riprovare.',
  'pro.claim_unavailable_title': 'Questo link non può più essere utilizzato',
  'pro.claim_login_title': 'Accedi prima di continuare',
  'pro.claim_login_button': 'Accedi',
  'pro.claim_login_message':
    'Accedi con l’account che sarà proprietario di questa stanza PRO e completa l’impostazione del nickname. Il link resta solo nella memoria di questa scheda.',
  'pro.claim_popup_blocked_message':
    'Il browser ha bloccato la finestra di accesso. Consenti i popup per MUSIXQUARE e riprova.',
  'pro.claim_existing_account_title': 'Accedi con l’account collegato',
  'pro.claim_existing_account_message':
    'Questo link è associato a un account MUSIXQUARE che ha già un nickname. Scegli l’account Google indicato per questo link.',
  'pro.claim_choose_account_button': 'Altro account',
  'pro.claim_account_capacity_title': 'Questo account non può collegare un’altra stanza',
  'pro.claim_account_capacity_message':
    'A ogni account può essere collegata una sola stanza PRO. Apri di nuovo questo link con un altro account che non ha una stanza PRO.',
  'pro.claim_account_capacity_contact_message':
    'A ogni account può essere collegata una sola stanza PRO. Se hai bisogno di aiuto, scrivi a contact@musixquare.com.',
  'pro.claim_failed_title': 'Impossibile completare la richiesta',
  'pro.claim_failed_message':
    'Per sicurezza, la richiesta non è stata ripetuta automaticamente. Se ti serve un nuovo link, scrivi a contact@musixquare.com.',
  'pro.new_link_message':
    'Il link è scaduto o è già stato usato. Se ti serve un nuovo link, scrivi a contact@musixquare.com.',
  'pro.not_ready_title': 'Questa stanza PRO non è ancora pronta',
  'pro.not_ready_message': 'Il proprietario della stanza deve prima attivarla.',
  'pro.suspended_title': 'Questa stanza PRO non è disponibile',
  'pro.suspended_message':
    'Chiedi aiuto al proprietario della stanza. Se la stanza è tua, scrivi a contact@musixquare.com.',
  'pro.suspended_link_message':
    'Questo link non può più essere utilizzato. Se ti serve un nuovo link, scrivi a contact@musixquare.com.',
  'pro.loading': 'Caricamento stanza PRO...',
  'pro.reconnecting': 'Riconnessione...',
  'pro.connecting_server': 'Connessione al server...',
  'pro.pin_title': 'Password della stanza',
  'pro.pin_message': 'Inserisci la password di 8 cifre di questa stanza PRO.',
  'pro.pin_retry_message': 'La password non è corretta',
  'pro.pin_owner_login': 'Accedi come proprietario della stanza',
  'pro.pin_owner_login_other_account': 'Questo account non può entrare senza la password',
  'pro.pin_change_title': 'Cambia password',
  'pro.pin_change_message': 'Imposta una nuova password di 8 cifre.',
  'pro.pin_changed': 'Password della stanza modificata',
  'pro.pin_enable_title': 'Imposta password',
  'pro.pin_enabled': 'Password della stanza impostata',
  'pro.pin_members_title': 'Cosa vuoi fare con i partecipanti attuali?',
  'pro.pin_members_keep': 'Mantieni tutti',
  'pro.pin_members_keep_detail':
    'Solo i dispositivi che rientrano o entrano per la prima volta dovranno inserire la password.',
  'pro.pin_members_reenter': 'Tutti rientrano',
  'pro.pin_members_reenter_detail':
    'Tutti dovranno rientrare, compresi i tuoi altri dispositivi. Consigliato per rimuovere in una volta sola chi non conosci.',
  'pro.pin_enabled_removed_title': 'La stanza ora ha una password',
  'pro.pin_enabled_removed_message':
    'Il proprietario della stanza ha impostato una password. Inseriscila per rientrare.',
  'pro.pin_changed_removed_title': 'La password della stanza è cambiata',
  'pro.pin_changed_removed_message':
    'Il proprietario della stanza ha cambiato la password. Inserisci la nuova password per rientrare.',
  'pro.pin_owner_removed_message':
    'È stata impostata una nuova password della stanza da un altro tuo dispositivo, quindi anche questo dispositivo è uscito dalla stanza. Come proprietario della stanza puoi rientrare senza password.',
  'pro.removed_title': 'Non sei più in questa stanza',
  'pro.removed_message':
    'Il proprietario della stanza o un amministratore ti ha rimosso da questa stanza.',
  'pro.device_removed_message':
    'Un altro dispositivo che ha effettuato l’accesso con il tuo account ha disconnesso questo dispositivo dalla stanza.',
  'pro.owner_only': 'Solo il proprietario della stanza può farlo',
  'pro.transfer_done_title': 'Ora sei il proprietario di questa stanza',
  'pro.transfer_done_message':
    'La password della stanza è disattivata, quindi chiunque abbia il codice d’invito può entrare. Se ti serve, imposta una password della stanza nella scheda Connetti.',
  'pro.connect_failed': 'Impossibile connettersi alla stanza PRO',
  'pro.maintenance_notice': 'Il servizio è in manutenzione',
  'pro.track_load_failed': 'Impossibile caricare la traccia',
  'pro.room_full': 'Questa stanza PRO è piena',
  'pro.room_full_detail':
    'Accoglie fino a 100 dispositivi, incluso quello del proprietario\nUn posto resta sempre riservato al proprietario',
  'pro.join_rate_limited': 'Troppi tentativi di accesso\nRiprova tra {{count}} minuti',
  'pro.join_rate_limited_later': 'Troppi tentativi di accesso\nRiprova tra poco',
  'pro.active_tab_title': 'È ancora attiva una connessione precedente',
  'pro.active_tab_message':
    'Continuando qui, la connessione precedente verrà interrotta. Termineranno anche i caricamenti e la condivisione dell’audio di sistema in corso lì.',
  'pro.active_tab_replaced': 'Questa stanza PRO è già aperta in un’altra scheda',
  'pro.use_this_tab': 'Continua qui',
  'pro.upload.retry_unavailable':
    'Il caricamento non può più essere completato. Avvia un nuovo caricamento.',
  'pro.upload.failed_retryable': 'Impossibile completare il caricamento. Riprova.',
  'pro.upload.maintenance': 'Il servizio è in manutenzione. Riprova tra poco.',
  'pro.upload.empty_file': 'Non è possibile caricare un file vuoto.',
  'pro.upload.file_too_large': 'È stato superato il limite di 200 MB per file.',
  'pro.upload.quota_exceeded':
    'Questa stanza PRO non ha spazio sufficiente. Elimina alcune tracce, poi riprova.',
  'pro.upload.playlist_full': 'La playlist è piena. Elimina alcune tracce, poi riprova.',
  'pro.upload.room_capacity':
    'Questa stanza PRO non può contenere altre tracce. Elimina alcune tracce, poi riprova.',
  'pro.upload.room_state_limit':
    'Questa stanza PRO al momento non può accettare altre modifiche. Riprova tra poco.',
  'pro.upload.pending_limit':
    'In questa stanza PRO ci sono troppi caricamenti non completati. Riprova tra poco.',
  'pro.upload.playlist_switched':
    'Un’altra playlist è diventata attiva prima che il caricamento terminasse. Avvia un nuovo caricamento.',
  'pro.upload.permission_required': 'È richiesto il permesso per gestire i contenuti.',
  'pro.upload.confirming': 'Completamento del caricamento {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Caricamento tracce {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Impossibile caricare alcune tracce',
  'pro.upload.all_failed_title': 'Caricamento non riuscito',
  'pro.upload.batch_failed_message':
    'Impossibile caricare {{failed}} delle {{total}} tracce richieste.',
  'pro.upload.cancel_file': 'Annulla il caricamento di {{name}}',
  'pro.upload.confirming_file': 'Completamento del caricamento di {{name}}',
  'pro.downloading': 'Caricamento del file...',
  'pro.playlist_changing': 'Aggiornamento della playlist...',
  'pro.quota_exceeded': 'Questa stanza PRO ha raggiunto il limite di archiviazione di 1 GB',
  'pro.file_too_large': 'Questo file supera il limite di 200 MB per file',
  'pro.room_state_limit':
    'Questa stanza PRO al momento non può accettare altre modifiche\nRiprova tra poco',

  // ─── HTML Blocks (used with data-i18n-html) ────────────────────
  'help.install_app_html':
    'Ti piace MUSIXQUARE? Puoi installarlo come app.<ul class="help-list"><li><strong>iOS:</strong> Condividi → Aggiungi alla schermata Home</li><li><strong>Android:</strong> Menu → Installa app</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Icona Installa nella barra degli indirizzi</li><li><strong>macOS (Safari):</strong> Condividi → Aggiungi al Dock</li></ul>',
  'help.local_recommended_html':
    'La condivisione audio è più stabile sulla stessa rete.<ul class="help-list"><li>Anche i partecipanti remoti possono utilizzare le stesse funzionalità, ma ogni file può essere al massimo di 200 MB e la condivisione dell’audio di sistema termina automaticamente dopo 2 ore.</li><li>I partecipanti remoti si connettono tramite internet, quindi l’audio potrebbe arrivare in ritardo o non arrivare a seconda della rete.</li><li>L’uso di una VPN o di una rete con restrizioni potrebbe rendere instabile la connessione.</li></ul>',
  'setup.how_to_connect_html':
    'Inserisci il <strong>codice a 6 cifre</strong> fornito dall’host per connetterti.<ul class="help-list"><li><strong>Host:</strong> “Crea una stanza” → controlla il codice</li><li><strong>Partecipante:</strong> “Entra in una stanza” → inserisci il codice</li><li>Possono connettersi fino a <strong>100 dispositivi, incluso quello dell’host</strong>.</li></ul>',
  'player.play_speakers_html':
    'Ogni partecipante sceglie un <strong>ruolo</strong>.<ul class="help-list"><li><strong>Centro:</strong> audio sinistro e destro insieme (predefinito)</li><li><strong>Sinistra:</strong> solo l’audio sinistro</li><li><strong>Destra:</strong> solo l’audio destro</li><li><strong>Bassi:</strong> solo i suoni bassi</li></ul>Puoi cambiare ruolo in qualsiasi momento dalle <strong>Opzioni</strong>.',
  'player.play_media_action_html':
    'L’host o il proprietario della stanza e gli amministratori con l’autorizzazione “Gestione contenuti” possono scegliere i contenuti.<ul class="help-list"><li><strong>Carica file locale:</strong> scegli file musicali dal tuo dispositivo. Vengono sincronizzati con precisione.</li><li><strong>YouTube:</strong> scegli un video o una playlist. Non è possibile separare l’audio sinistro e destro né usare gli effetti audio.</li><li><strong>Audio di sistema:</strong> solo per l’host o il proprietario della stanza, su un computer con un browser basato su Chromium (Chrome, Edge, ecc.). Possono essere connessi fino a 4 dispositivi, incluso quello che condivide.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Ho inserito il codice ma non si connette:</strong> verifica il codice e riprova tra qualche istante. Le reti aziendali, scolastiche o VPN potrebbero bloccare la connessione.</li><li><strong>Connessione instabile:</strong> i partecipanti locali dovrebbero avvicinarsi al router Wi-Fi, quelli remoti usare una connessione internet stabile.</li><li><strong>Non si sente nulla:</strong> alza il volume del dispositivo e dell’app. Su iPhone disattiva anche la modalità silenziosa.</li><li><strong>I dispositivi non sono sincronizzati:</strong> premi “Sync”. Se un dispositivo è ancora in ritardo o in anticipo, regola il suo valore nella finestra che si apre.</li><li><strong>Altri problemi:</strong> verifica lo stato della rete e riavvia l’app su tutti i dispositivi. Consulta la <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">pagina di stato</a> per sapere se il servizio funziona. Per altre domande, consulta le <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> o contattaci all’indirizzo email in fondo alla pagina.</li></ul>',
  'chat.peer_connected': '{{name}} è entrato nella stanza',
  'chat.peers_connected': '{{count}} persone sono entrate nella stanza',
  'chat.tracks_added': '{{name}} ha aggiunto {{count}} tracce',
  'chat.track_added_named': '{{name}} ha aggiunto 1 traccia: {{title}}',
  'chat.tracks_added_named': '{{name}} ha aggiunto {{count}} tracce, tra cui {{title}}',
  'chat.peer_disconnected': '{{name}} è uscito dalla stanza',
  'chat.peer_renamed': '{{old}} ha cambiato nickname in {{name}}',
  'chat.peers_disconnected': '{{count}} persone sono uscite dalla stanza',
  'chat.participant_connection_unstable_recovering':
    'La connessione di {{name}} è instabile. Tentativo di ripristino in corso.',
  'chat.empty_html': 'Nessun messaggio presente.<br>Scrivi il primo messaggio!',
  'chat.msg_truncated': 'Il messaggio è stato troncato a {{max}} caratteri',
  'chat.limit_remaining': 'Caratteri rimanenti: {{count}}',
  'chat.limit_reached': 'Lunghezza massima del messaggio raggiunta',
  'chat.scroll_to_bottom': 'Scorri in fondo',
  'setup.invite_share_desc_html':
    'Connetti più dispositivi in modalità wireless<br>per creare un enorme sistema audio.<br>Usa un codice d’invito a 6 cifre per connetterti.',
  'setup.play_together_desc_html':
    'Quando l’host riproduce un contenuto,<br>tutti i dispositivi connessi lo riproducono in sincronia.<br>Premi “Sync” per allineare l’audio.',
  'setup.spatial_audio_desc_html':
    'Imposta il ruolo per ciascun dispositivo.<br>Riproduci l’audio sinistro e destro separatamente<br>e senti i bassi profondi grazie al subwoofer.',
  'setup.advanced_audio_desc_html':
    'Allinea le impostazioni di tutto il sistema<br>a quelle dell’host: riverbero, EQ,<br>effetti virtuali e molto altro.',
  'youtube.enter_link_desc_html': 'I video e le playlist privati non possono essere riprodotti.',

  // ─── System Audio Sharing ─────────────────────────────────────
  'system_audio.button': 'Audio di sistema',
  'system_audio.button_preparing': 'Condivisione in preparazione...',
  'system_audio.host_tab_only_tip': 'Solo dalla scheda che ha aperto la stanza',
  'system_audio.sharing': 'Condivisione dell’audio di sistema',
  'system_audio.receiving': 'Ricezione dell’audio di sistema',
  'system_audio.owner_active': '{{name}} sta condividendo l’audio di sistema',
  'system_audio.host_active': 'L’host sta condividendo l’audio di sistema',
  'system_audio.owner_preparing': '{{name}} si sta preparando a condividere l’audio di sistema',
  'system_audio.pro_preparing': 'Preparazione della condivisione dell’audio di sistema',
  'system_audio.pro_releasing':
    'La tua ultima condivisione è ancora in chiusura\nRiprova tra qualche istante',
  'system_audio.pro_publish_failed': 'Impossibile avviare la condivisione dell’audio di sistema',
  'system_audio.connection_unstable':
    'La connessione all’audio di sistema di {{name}} è instabile\nTentativo di riconnessione',
  'system_audio.capture_denied': 'La condivisione dell’audio è stata annullata',
  'system_audio.no_audio_track':
    'L’audio non era attivo nella finestra di condivisione\nAttivalo e riprova',
  'system_audio.no_audio_window':
    'Impossibile acquisire l’audio da questa finestra\nScegli una scheda del browser o lo schermo intero',
  'system_audio.stop': 'Interrompi condivisione',
  'system_audio.stop_compact': 'Ferma',
  'system_audio.started':
    'L’audio di sistema potrebbe presentare una leggera latenza\nRiduci al minimo il volume di questo computer',
  'system_audio.stopped':
    'La condivisione dell’audio di sistema è terminata\nRipresa della playlist',
  'system_audio.ended': 'La condivisione dell’audio di sistema è terminata',
  'system_audio.host_channel_locked':
    'Ruoli bloccati durante la condivisione dell’audio di sistema',
  'system_audio.effects_guest_only':
    'Audio di sistema attivo\nGli effetti valgono solo per i partecipanti',
  'system_audio.volume_guest_only':
    'Audio di sistema attivo\nIl volume dell’app vale solo per i dispositivi dei partecipanti',
  'system_audio.desktop_only':
    'Disponibile solo su computer con browser basati su Chromium (Chrome, Edge, ecc.)',
  'system_audio.desktop_only_tip': 'Disponibile solo su computer con browser basati su Chromium',
  'system_audio.receive_failed':
    'Impossibile ricevere l’audio di sistema\nChiedi all’host di riavviare la condivisione',
  'system_audio.listener_unreached':
    'Alcuni dispositivi non ricevono l’audio di sistema\nInterrompi la condivisione e riavviala',
  'system_audio.remote_receive_limit':
    'La ricezione dell’audio di sistema si è interrotta dopo 2 ore\nRientra nella stanza per continuare l’ascolto',
  'system_audio.device_limit':
    'L’audio di sistema supporta fino a {{count}} dispositivi\nQuesto dispositivo è incluso',
  'system_audio.device_limit_stopped':
    'Condivisione dell’audio di sistema interrotta\nSono connessi più di {{count}} dispositivi',
  'system_audio.duration_limit_stopped':
    'La condivisione dell’audio di sistema è terminata automaticamente\ndopo 2 ore',
  'system_audio.duration_limit_soon':
    'La condivisione dell’audio di sistema terminerà automaticamente\ntra 5 minuti',
  'system_audio.connection_lost_stopped':
    'Connessione persa, la condivisione dell’audio di sistema è terminata\nRiavvia la condivisione per continuare',
  'system_audio.owner_only_stopped':
    'La condivisione dell’audio di sistema è terminata\nSolo il proprietario della stanza può condividerlo',

  // ─── Legal ────────────────────────────────────────────────────────
  'legal.title': 'Note sul servizio',
  'legal.content_html':
    '<strong>Informativa sulla privacy</strong><br><span data-legal-standard-storage>Nella stessa rete, la maggior parte dei contenuti di sessione passa direttamente tra dispositivi. Il server di segnalazione tratta brevemente solo dati di gestione della stanza, autenticazione e riconnessione; alcuni dati di sessioni remote o su larga scala passano da Cloudflare. I file remoti restano temporaneamente fino a 24 ore nell’archivio privato di Cloudflare; solo i partecipanti alla stanza hanno un permesso di download temporaneo. MUSIXQUARE accede ai dati, li analizza o conserva solo per fornire, gestire e proteggere il servizio.</span><span data-legal-pro-storage>Le stanze PRO conservano su Cloudflare lo stato necessario al funzionamento: sessione, membri, playlist, riproduzione e caricamenti. I file originali della playlist restano nell’archivio privato di Cloudflare; solo i partecipanti alla stanza possono scaricarli tramite URL di breve durata. Vengono cancellati quando un amministratore li rimuove dalla playlist o l’operatore elimina i dati della stanza. MUSIXQUARE accede ai dati, li analizza o conserva solo per fornire, gestire e proteggere il servizio.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Scopri di più</a><br><br><strong>Avviso sul diritto d’autore</strong><br>I contenuti condivisi tramite MUSIXQUARE appartengono ai rispettivi titolari dei diritti. La condivisione dell’audio di sistema e dei file è destinata all’uso personale. Gli utenti sono responsabili della distribuzione non autorizzata o della trasmissione pubblica di contenuti protetti dal diritto d’autore. La condivisione di YouTube utilizza il metodo di riproduzione ufficiale; le visualizzazioni e la gestione dei diritti seguono le politiche del servizio e le impostazioni dei titolari dei diritti. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Scopri di più</a><br><br><strong>Limitazione di responsabilità</strong><br>MUSIXQUARE è fornito gratuitamente. Alcune funzionalità dipendono da servizi esterni come YouTube o Cloudflare; potrebbero quindi verificarsi limitazioni temporanee se tali servizi cambiano o non sono disponibili. La qualità della sincronizzazione audio in tempo reale e della condivisione remota può variare notevolmente in base alla rete, alle politiche del browser e alle prestazioni del dispositivo. Fuori da una rete Wi-Fi potrebbero essere applicati costi per il traffico dati mobile. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Scopri di più</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Chi siamo</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Stato</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Storia</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Design</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Traduci</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default it;

export const pluralMessages = {
  'playlist.selected_count': { one: '{{count}} selezionato' },
  'playlist.slot_tracks': { one: '{{count}} traccia' },
  'playlist.move_title': { one: 'Sposta {{count}} traccia' },
  'connect.administrator_list': { one: '{{count}} amministratore' },
  'connect.device_list': { one: '{{count}} dispositivo connesso' },
  'demo.session_body_connected': {
    one: 'Attualmente c’è {{count}} dispositivo connesso.\nAssegna un ruolo a questo dispositivo.',
  },
  'chat.cmd_slowmode_on': {
    one: 'Modalità lenta attiva: puoi inviare un messaggio ogni {{sec}} secondo',
  },
  'chat.cmd_slowmode_wait': {
    one: 'Attendi {{sec}} secondo prima di inviare un nuovo messaggio',
  },
  'chat.tracks_added': { one: '{{name}} ha aggiunto {{count}} traccia' },
  'chat.tracks_added_named': {
    one: '{{name}} ha aggiunto {{count}} traccia: {{title}}',
  },
  'chat.peers_connected': { one: '{{count}} persona è entrata nella stanza' },
  'chat.peers_disconnected': { one: '{{count}} persona è uscita dalla stanza' },
  'toast.devices_disconnected': { one: '{{count}} dispositivo si è disconnesso' },
  'toast.added_tracks': { one: '{{count}} traccia aggiunta' },
  'toast.deleted_tracks': { one: '{{count}} traccia eliminata' },
  'toast.copied_tracks': { one: '{{count}} traccia copiata' },
  'toast.moved_tracks': { one: '{{count}} traccia spostata' },
  'toast.unsupported_files_excluded': { one: '{{count}} file non supportato escluso' },
  'dialog.file_drop.message': { one: 'Vuoi aggiungere {{count}} file?' },
  'dialog.file_drop.unsupported_notice': {
    one: '{{count}} file non supportato non verrà aggiunto.',
  },
  'dialog.return_home_uploads': { one: 'Il caricamento di {{count}} traccia verrà annullato.' },
  'pro.join_rate_limited': {
    one: 'Troppi tentativi di accesso\nRiprova tra {{count}} minuto',
  },
  'dialog.room_password_rate_limited': {
    one: 'Hai inserito una password errata troppe volte\nRiprova tra {{count}} minuto',
  },
} satisfies LocalePluralMessages;
