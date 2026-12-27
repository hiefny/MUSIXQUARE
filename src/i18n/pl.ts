/**
 * MUSIXQUARE - Polish Translations
 *
 * Polished premium translations. Aligned with ko.ts keys.
 */

import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const pl: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Połącz telefony, tablety i komputery w jeden zsynchronizowany bezprzewodowy system audio. Odtwarzaj wspólnie muzykę, treści z YouTube i dźwięk systemowy w przeglądarce, bez instalacji.',
  'app.start_failed': 'Nie udało się uruchomić aplikacji',
  'app.start_failed_hint': 'Sprawdź połączenie internetowe i spróbuj ponownie.',
  'app.javascript_title': 'Włącz JavaScript',
  'app.javascript_required':
    'MUSIXQUARE wymaga JavaScriptu. Włącz JavaScript w ustawieniach przeglądarki i spróbuj ponownie.',

  // ─── Common ──────────────────────────────────────────────────────
  'common.ok': 'OK',
  'common.cancel': 'Anuluj',
  'common.delete': 'Usuń',
  'common.close': 'Zamknij',
  'common.skip_to_content': 'Przejdź do treści',
  'common.skip_to_chat': 'Przejdź do czatu',
  'common.skip_to_settings': 'Przejdź do ustawień',
  'common.reset': 'Resetuj',
  'common.clear_input': 'Wyczyść pole',
  'common.refresh': 'Odśwież',
  'common.retry': 'Ponów próbę',
  'common.later': 'Później',
  'common.next': 'Dalej',
  'common.start': 'Rozpocznij',
  'common.info': 'Informacja',
  'common.stay': 'Zostań',
  'common.leave': 'Wyjdź',
  'common.stop': 'Zatrzymaj',
  'common.pause': 'Pauza',
  'setup.carousel_pause': 'Wstrzymaj automatyczne przewijanie slajdów',
  'setup.carousel_dot_aria': 'Slajd {{current}} z {{total}}',
  'common.message': 'Wiadomość',
  'common.mix': 'Miks',
  'common.wait': 'Chwileczkę…',
  'common.guest': 'Uczestnik',
  'common.help': 'Pomoc',
  'common.increase': 'Zwiększ',
  'common.decrease': 'Zmniejsz',
  'common.done': 'Gotowe',
  'common.sync': 'Synchronizuj',
  'common.on': 'Wł.',
  'common.off': 'Wył.',

  'screensaver.back': 'Wróć do MUSIXQUARE',
  'screensaver.turn_on': 'Włącz wygaszacz ekranu',
  'screensaver.name': 'Wygaszacz ekranu',
  'account.login_title': 'Zaloguj się',
  'account.login_cancelled': 'Logowanie anulowano',
  'account.login_failed': 'Nie udało się zalogować\nSpróbuj ponownie',
  'account.login_popup_blocked':
    'Przeglądarka zablokowała okno logowania\nZezwól na wyskakujące okna i spróbuj ponownie',
  'account.session_ended': 'Logowanie wygasło\nZaloguj się ponownie',
  'account.welcome_back': 'Miło Cię znowu widzieć\n{{name}}',
  'account.login_message':
    'Zaloguj się przez Google, aby zachować pseudonim we wszystkich pokojach. Możesz nadal korzystać z MUSIXQUARE bez logowania.',
  'account.login_message_nickname': 'Zaloguj się przez Google, aby zmienić pseudonim.',
  'account.google_continue': 'Kontynuuj przez Google',
  'account.terms': 'Warunki',
  'account.privacy': 'Prywatność',
  'account.unavailable': 'Logowanie jest chwilowo niedostępne. Możesz kontynuować bez konta.',
  'account.still_unavailable': 'Logowanie nadal jest niedostępne\nSpróbuj ponownie później',
  'account.account_title': 'Konto',
  'account.stats_sessions_label': 'Odwiedzone pokoje',
  'account.stats_listening_label': 'Czas słuchania',
  'account.stats_tracks_label': 'Odtworzone media',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} s',
  'account.stats_minutes_value': '{{minutes}} min',
  'account.stats_hours_minutes_value': '{{hours}} godz. {{minutes}} min',
  'account.change_nickname': 'Zmień pseudonim',
  'account.logout': 'Wyloguj się',
  'account.delete_account': 'Usuń konto',
  'account.nickname_title': 'Ustaw pseudonim',
  'account.nickname_message': 'Wybierz pseudonim, którego będziesz używać w MUSIXQUARE.',
  'account.nickname_placeholder': 'Pseudonim',
  'account.nickname_hint': 'Maksymalnie 12 znaków',
  'account.nickname_required': 'Wpisz pseudonim',
  'account.nickname_whitespace': 'Pseudonim nie może zawierać spacji ani niewidocznych znaków',
  'account.nickname_taken': 'Ten pseudonim jest już zajęty',
  'account.nickname_saved': 'Pseudonim zmieniono na {{name}}',
  'account.action_failed': 'Nie udało się zaktualizować konta\nSpróbuj ponownie',
  'account.logout_failed': 'Nie udało się wylogować\nSpróbuj ponownie',
  'account.delete_confirm_title': 'Usunąć konto?',
  'account.delete_confirm_message':
    'Twój pseudonim, sesje logowania, statystyki słuchania i powiązane z kontem uprawnienia w pokojach zostaną usunięte. Jeśli masz własny pokój PRO, zostanie on od razu zamknięty dla wszystkich i nie otworzysz go ponownie samodzielnie. Treści udostępnione w pokoju podlegają zasadom przechowywania tego pokoju.',
  'account.deleting': 'Twoje konto jest usuwane',
  'account.delete_pending':
    'Twoje konto jest usuwane\nUprawnienia PRO są bezpiecznie porządkowane, a cały proces zakończy się automatycznie',
  'account.deleted': 'Twoje konto zostało usunięte',
  'account.delete_failed':
    'Nie udało się potwierdzić, czy konto zostało usunięte\nZa chwilę otwórz ponownie okno konta, aby to sprawdzić',
  'common.previous': 'Poprzedni slajd',
  'common.next_desc': 'Następny slajd',
  'common.volume_percent': 'Głośność: {{val}}%',
  'common.youtube_device_volume': 'Głośność YouTube zmienisz przyciskami głośności na urządzeniu',
  'common.muted': 'Wyciszono',
  'common.original': 'Oryginał',
  'common.left': 'Lewy',
  'common.right': 'Prawy',
  'common.woofer': 'Subwoofer',
  'common.revoke': 'Odbierz',
  'common.system': 'System',
  'common.unknown': 'Nieznany',
  'common.youtube_video': 'Wideo z YouTube',
  'common.peer': 'Uczestnik',

  // ─── Navigation ──────────────────────────────────────────────────
  'nav.home': 'Główna',
  'nav.home_new_chat': 'Główna, nowe wiadomości na czacie',
  'nav.playlist': 'Playlista',
  'nav.settings': 'Ustawienia',
  'nav.help': 'Pomoc',
  'nav.connect': 'Połączenie',
  'nav.main_menu': 'Menu główne',
  'nav.playlist_compact': 'Playlista',
  'nav.connect_compact': 'Połączenie',
  'nav.settings_compact': 'Ustawienia',
  'nav.go_home': 'Przejdź do strony głównej',

  // ─── Player ──────────────────────────────────────────────────────
  'player.no_media': 'Brak odtwarzanych multimediów',
  'player.select_file_hint': 'Wybierz plik lub sprawdź playlistę',
  'player.wait_for_media_hint': 'Multimedia zagrają tu synchronicznie',
  'player.visualizer': 'Wizualizator dźwięku',
  'player.seek': 'Pozycja odtwarzania',
  'player.seek_unavailable_system_audio':
    'Podczas udostępniania dźwięku systemowego nie można przewijać',
  'player.live': 'Na żywo',
  'player.go_live': 'Przejdź do transmisji na żywo',
  'player.volume': 'Głośność',
  'player.toggle_mute': 'Wycisz',
  'player.fullscreen': 'Pełny ekran',
  'player.prev_track': 'Poprzedni materiał',
  'player.next_track': 'Następny materiał',
  'player.play_aria': 'Odtwórz',
  'player.repeat_off_aria': 'Powtarzanie wyłączone',
  'player.repeat_all_aria': 'Powtarzanie wszystkich materiałów',
  'player.repeat_one_aria': 'Powtarzanie bieżącego materiału',
  'player.syncing_aria': 'Synchronizowanie',
  'player.playback_control_required_tip': 'Wymagane uprawnienie do sterowania odtwarzaniem',
  'player.media_management_required_tip': 'Wymagane uprawnienie do zarządzania multimediami',
  'player.not_ready_tip': 'Jeszcze nie jest gotowe',
  'player.track_unplayable_tip': 'Nie można odtworzyć tego materiału',
  'player.volume_locked_tip': 'Wyłącz synchronizację ustawień, aby zmienić tylko to urządzenie',
  'player.playback_control_checking_tip': 'Sprawdzanie uprawnienia do sterowania odtwarzaniem',
  'player.media_management_checking_tip': 'Sprawdzanie uprawnienia do zarządzania multimediami',
  'player.admin_permission_checking_tip': 'Sprawdzanie uprawnień administratora',
  'player.shuffle_mode': 'Odtwarzanie losowe',
  'player.sync_compact': 'Sync',
  'player.sync_aria': 'Synchronizuj',
  'player.syncing_compact': 'Sync…',
  'player.play_media': 'Odtwórz materiał',
  'player.play_media_compact': 'Media',
  'player.play_media_action': 'Odtwórz materiał',
  'player.add_media': 'Dodaj materiał',
  'player.play_start': 'Dodaj do playlisty',
  'player.select_media': 'Wybierz materiał do odtworzenia',
  'player.play_together': 'Synchronizuj odtwarzanie',
  'player.play_speakers': 'Użyj jako głośnika',
  'player.auto_sync_label': 'Auto (ms)',
  'player.manual_sync_label': 'Ręczna synchronizacja (ms)',
  'player.manual_sync_hint':
    'Naciśnij +, jeśli to urządzenie się spóźnia, lub -, jeśli wyprzedza inne',

  // ─── Playlist ────────────────────────────────────────────────────
  'playlist.jump_to_current': 'Przejdź do aktualnie odtwarzanego materiału',
  'playlist.item_tracks_aria': 'Materiały w {{title}}',
  'playlist.reorder_handle': 'Zmień kolejność {{title}}, pozycja {{position}}',
  'playlist.move_up': 'Przenieś w górę',
  'playlist.move_down': 'Przenieś w dół',
  'playlist.reorder_position': '{{title}}, pozycja {{position}} z {{total}}',
  'playlist.reorder_lifted':
    'Podniesiono. {{title}}, pozycja {{position}} z {{total}}. Przesuwaj strzałkami lub przyciskami Przenieś w górę i Przenieś w dół, a potem ponownie naciśnij uchwyt, aby upuścić.',
  'playlist.reorder_dropped': 'Upuszczono. {{title}}, pozycja {{position}} z {{total}}',
  'playlist.reorder_cancelled':
    'Zmianę kolejności anulowano. {{title}}, pozycja {{position}} z {{total}}',
  'playlist.reorder_failed': 'Przeniesienie materiału nie powiodło się',
  'playlist.repeat_all': 'Powtarzanie wszystkich materiałów włączone',
  'playlist.repeat_one': 'Powtarzanie bieżącego materiału włączone',
  'playlist.repeat_off': 'Powtarzanie wyłączone',
  'playlist.shuffle_on': 'Odtwarzanie losowe włączone',
  'playlist.shuffle_off': 'Odtwarzanie losowe wyłączone',
  'playlist.empty_hint': 'Nie ma jeszcze multimediów',
  'playlist.loading_info': 'Ładowanie informacji o materiale…',
  'playlist.sub_load_failed':
    'Nie udało się załadować informacji o wideo. Naciśnij, aby spróbować ponownie',
  'playlist.select_track': 'Zaznacz {{title}}',
  'playlist.select_mode_hint': 'Zaznacz ten materiał i włącz tryb zaznaczania',
  'playlist.deselect_all': 'Odznacz wszystko',
  'playlist.select_all': 'Zaznacz wszystko',
  'playlist.selected_count': 'Wybrano {{count}}',
  'playlist.slots_title': 'Kilka playlist',
  'playlist.slots_subtitle':
    'Możesz korzystać z kilku playlist, aby szybko przełączać się między zestawami materiałów.',
  'playlist.slot_tracks': 'Materiały: {{count}}',
  'playlist.move_title': 'Przenieś materiały: {{count}}',
  'playlist.copy_action': 'Kopiuj',
  'playlist.move_action': 'Przenieś',
  'playlist.video_fallback': 'Ładowanie…',
  'playlist.track_fallback': 'Materiał {{idx}}',
  'playlist.video_number': 'Wideo {{idx}}',
  'playlist.deferred_load_hint':
    'Uruchom odtwarzanie, aby załadować informacje o wszystkich materiałach',
  'playlist.host_answer_pending':
    'Oczekiwanie na odpowiedź urządzenia hosta\nPolecenie może zadziałać z opóźnieniem',
  'playlist.queue_full': 'Playlista jest pełna',
  'playlist.mutation_retry': 'Playlista uległa zmianie\nSpróbuj ponownie',
  'transfer.host_busy': 'Host przetwarza inny plik\nSpróbuj ponownie za chwilę',

  // ─── Role ────────────────────────────────────────────────────────
  'role.center_placement': 'Umieść urządzenie na środku',
  'role.left_placement': 'Umieść urządzenie po lewej stronie',
  'role.right_placement': 'Umieść urządzenie po prawej stronie',
  'role.subwoofer_placement': 'Umieść urządzenie tam, skąd bas dobrze się rozchodzi',

  // ─── Settings ────────────────────────────────────────────────────
  'settings.theme': 'Motyw',
  'settings.ui_sounds': 'Dźwięki interfejsu',
  'settings.sync_settings': 'Synchronizacja ustawień',
  'settings.sync_settings_desc':
    'Urządzenia, na których to ustawienie jest włączone, synchronizują głośność i efekty dźwiękowe.',
  'settings.audio_locked_desc': 'Wyłącz synchronizację ustawień, aby zmienić tylko to urządzenie.',
  'settings.audio_lock_checking_desc': 'Sprawdzamy uprawnienia administratora.',
  'settings.virtual_effects_title': 'Efekty wirtualne',
  'settings.virtual_effects_desc':
    'Zastosuj syntetyczne efekty dźwiękowe. Może to powodować silne zniekształcenia.',
  'settings.virtual_effect_bass': 'Bas',
  'settings.virtual_effect_treble': 'Soprany',
  'settings.virtual_effect_surround': 'Surround',
  'settings.language_desc': 'Wybierz język lub używaj języka systemu.',
  'settings.theme_desc': 'Wybierz jasny lub ciemny motyw.',
  'player.visualizer_mode_hint': 'Wybierz sposób wizualizacji dźwięku.',
  'player.visualizer_help':
    'Naciśnij wizualizator dźwięku na stronie głównej, aby przełączać między okręgiem a spektrum.',
  'settings.ui_sounds_desc':
    'Włącz lub wyłącz dźwięki powiadomień, dołączania, wychodzenia i dotyku.',
  'settings.reverb_desc': 'Dostosuj pogłos i rezonans dźwięku.',
  'settings.eq_desc': 'Dostosuj barwę dźwięku. Używaj razem z regulacją głośności.',
  'settings.surround_desc': 'Zwiększ separację, aby nadać dźwiękowi więcej przestrzeni.',
  'settings.bass_desc': 'Dodaj syntetyczne niskie częstotliwości, aby wzmocnić dźwięk.',
  'settings.exciter_desc': 'Dodaj bardzo wysokie częstotliwości, aby zwiększyć klarowność dźwięku.',
  'settings.role_center_desc':
    'To urządzenie pełni rolę głośnika centralnego.\nUmieść je pośrodku.',
  'settings.role_left_desc':
    'To urządzenie pełni rolę lewego głośnika.\nUmieść je po lewej stronie.',
  'settings.role_right_desc':
    'To urządzenie pełni rolę prawego głośnika.\nUmieść je po prawej stronie.',
  'settings.role_subwoofer_desc':
    'To urządzenie pełni rolę subwoofera.\nUmieść je tam, skąd bas dobrze się rozchodzi.',
  'settings.dark': 'Ciemny',
  'settings.light': 'Jasny',
  'player.visualizer_circular': 'Okrągły',
  'player.visualizer_spectrum': 'Spektrum',
  'settings.language': 'Język · Language',
  'settings.language_select': 'Wybierz',
  'settings.language_system': 'System',
  'settings.language_dialog_title': 'Wybierz język',
  'settings.help_translate': 'Pomóż w tłumaczeniu',
  'settings.language_select_aria': 'Otwórz menu wyboru języka',
  'settings.language_manual_aria': 'Wybierz język ręcznie',
  'settings.language_system_aria': 'Użyj języka systemu',
  'settings.advanced_audio': 'Zaawansowane ustawienia dźwięku',
  'settings.spatial_audio': 'Dźwięk przestrzenny',
  'settings.reverb_title': 'Pogłos',
  'settings.rvb_studio': 'Studio',
  'settings.rvb_arena': 'Arena',
  'settings.rvb_advanced': 'Ręcznie',
  'settings.rvb_off': 'Wył.',
  'settings.reverb_mix': 'Poziom pogłosu',
  'settings.reverb_decay': 'Czas pogłosu',
  'settings.reverb_predelay': 'Opóźnienie wstępne pogłosu',
  'settings.reverb_lowcut': 'Filtr górnoprzepustowy pogłosu',
  'settings.reverb_highcut': 'Filtr dolnoprzepustowy pogłosu',
  'settings.decay_time': 'Czas zaniku',
  'settings.predelay': 'Opóźnienie wstępne',
  'settings.eq_title': 'Korektor',
  'settings.eq_band_aria': 'Korektor {{freq}}',
  'settings.eq_bright': 'Klarowność',
  'settings.eq_warm': 'Ciepło',
  'settings.eq_advanced': 'Ręcznie',
  'settings.eq_off': 'Wył.',
  'settings.lowpass': 'Filtr dolnoprzepustowy',
  'settings.highpass': 'Filtr górnoprzepustowy',
  'settings.surround_title': 'Wirtualny surround',
  'settings.bass_title': 'Wirtualny bas',
  'settings.exciter_title': 'Wirtualne soprany',
  'settings.subwoofer_adjust': 'Odcięcie subwoofera',
  'settings.subwoofer_cutoff': 'Częstotliwość odcięcia subwoofera',
  'settings.default_0pct': 'Domyślnie: 0%',
  'settings.default_01s': 'Domyślnie: 0,1 s',
  'settings.default_20khz': 'Domyślnie: 20,0 kHz',
  'settings.default_20hz': 'Domyślnie: 20 Hz',
  'settings.default_120hz': 'Domyślnie: 120 Hz',
  'settings.default_5s': 'Domyślnie: 5,0 s',
  'settings.invite_code': 'Kod zaproszenia',
  'settings.leave_session': 'Wyjdź z pokoju',
  'connect.rename_reserved': 'Ten pseudonim jest zarezerwowany',
  'connect.rename_profanity': 'Wykryto niedozwolone słowa',
  'settings.invite_share': 'Zaproszenia i udostępnianie',
  'settings.subtab.general': 'Ogólne',
  'settings.subtab.audio': 'Dźwięk',
  'settings.subtab.connect': 'Połączenie',
  'settings.subtab.help': 'Pomoc',

  // ─── Connect ───────────────────────────────────────────────────
  'connect.qr_title': 'Zaproś przez kod QR lub link',
  'connect.invite_qr_aria': 'Kod QR zaproszenia',
  'connect.device_list': 'Połączone urządzenia: {{count}}',
  'connect.administrator_list': 'Administratorzy: {{count}}',
  'connect.room_owner_role': 'Właściciel pokoju',
  'connect.administrator_role': 'Administrator',
  'connect.administrator_offline': 'Offline',
  'connect.administrator_settings_aria': 'Edytuj uprawnienia administratora {{name}}',
  'connect.administrator_revoke_aria': 'Odbierz uprawnienia administratora {{name}}',
  'connect.administrator_grant_aria': 'Nadaj uprawnienia administratora użytkownikowi {{name}}',
  'connect.kick_member_aria': 'Wyrzuć użytkownika {{name}}',
  'connect.kick_device_aria': 'Wyrzuć {{name}}',
  'connect.administrator_revoke_title':
    'Odebrać uprawnienia administratora użytkownikowi {{name}}?',
  'connect.administrator_revoke_message': 'Ta osoba nie zostanie usunięta z pokoju.',
  'connect.permissions_title': 'Uprawnienia użytkownika {{name}}',
  'connect.permission_media_add': 'Zarządzanie multimediami',
  'connect.permission_playback_control': 'Sterowanie odtwarzaniem',
  'connect.permission_members_kick': 'Wyrzucanie uczestników',
  'connect.permission_chat_notice': 'Ogłoszenia na czacie',
  'connect.permission_inherited': 'Domyślne',
  'connect.kick_member_message': 'Wyrzucić wszystkie urządzenia użytkownika {{name}}?',
  'connect.device_toggle': 'Połączone urządzenia użytkownika {{name}}',
  'connect.device_label': 'Urządzenie {{platform}} ({{code}})',
  'connect.device_label_other': 'Inne urządzenie ({{code}})',
  'connect.current_device': 'To urządzenie',
  'connect.no_session': 'Najpierw utwórz pokój',
  'connect.generating_qr': 'Generowanie kodu QR…',
  'connect.qr_load_failed': 'Nie udało się wczytać kodu QR',
  'connect.kick_title': 'Wyrzuć urządzenie',
  'connect.kick_member_title': 'Wyrzuć uczestnika',
  'connect.kick_message': 'Wyrzucić {{name}} z pokoju?',
  'connect.kick_yes': 'Wyrzuć',
  'connect.kick_no': 'Nie',
  'connect.kicked_title': 'Wyrzucono z pokoju',
  'connect.kicked_message': 'Host lub administrator usunął Cię z tego pokoju.',
  'connect.copy_invite_link': 'Kopiuj zaproszenie',
  'connect.link_copied': 'Link zaproszenia skopiowany',
  'connect.code_copied': 'Kod zaproszenia skopiowany',
  'connect.room_password_title': 'Hasło pokoju',
  'connect.room_password_on': 'Hasło aktywne',
  'connect.room_password_show': 'Pokaż hasło',
  'connect.room_password_hide': 'Ukryj hasło',
  'connect.room_password_copied': 'Hasło pokoju skopiowane',
  'connect.room_password_invalid': 'Wpisz 8-cyfrowe hasło',
  'connect.room_password_disabled': 'Wejście do tego pokoju nie wymaga już hasła',
  'connect.room_password_apply_pending':
    'Nowe hasło zacznie obowiązywać, gdy połączenie zostanie przywrócone',
  'connect.change_not_saved': 'Ustawienia pokoju się zmieniły, więc nic nie zapisano',
  'connect.pin_enabled_removed_message':
    'Host ustawił hasło do pokoju. Wpisz je, aby znowu dołączyć.',
  'connect.pin_changed_removed_message':
    'Host zmienił hasło do pokoju. Wpisz nowe hasło, aby znowu dołączyć.',
  'connect.signaling_healthy': 'Serwer pokoju jest dostępny',
  'connect.signaling_expired': 'Połączenie z pokojem zakończone',
  'connect.signaling_expired_detail':
    'Czas na ponowne połączenie z tym pokojem minął.\nBieżące odtwarzanie trwa. Po ponownym dołączeniu połączenie z obecnym pokojem zostanie przerwane, a odtwarzanie się zatrzyma.',
  'connect.signaling_rejoin': 'Dołącz ponownie',
  'connect.signaling_recovering': 'Ponowne łączenie…',
  'connect.signaling_failed': 'Połączenie z serwerem nie powiodło się',
  'connect.signaling_recover_action': 'Połącz znów',
  'connect.signaling_recovery_wait': 'Ponowne sprawdzanie serwera pokoju.',
  'connect.signaling_reconnecting': 'Ponowne łączenie z serwerem pokoju · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Połączenie z serwerem pokoju zostało przywrócone.',
  'connect.signaling_exhausted':
    'Serwer pokoju nie odpowiada.\nNowi uczestnicy nie mogą się połączyć.',
  'connect.signaling_exhausted_device':
    'To urządzenie nie może połączyć się z serwerem pokoju.\nSprawdź połączenie internetowe.',
  'connect.signaling_retry': 'Ponów próbę',
  'connect.signaling_restart': 'Uruchom pokój ponownie',
  'connect.signaling_new_room': 'Utwórz nowy pokój',

  // ─── Setup ───────────────────────────────────────────────────────
  'setup.host_button': 'Utwórz pokój',
  'setup.guest_button': 'Dołącz do pokoju',
  'setup.demo_button': 'Poznaj aplikację',
  'demo.prompt_title': 'Odkryj MUSIXQUARE',
  'demo.prompt_message': 'Witaj! Chcesz szybko poznać najważniejsze funkcje?',
  'demo.prompt_cta': 'Rozpocznij przewodnik',
  'demo.prompt_later': 'Później',
  'demo.try_later_toast': 'Możesz rozpocząć przewodnik w dowolnej chwili w zakładce Pomoc',
  'demo.track_info': 'Informacje o materiale',
  'demo.exit': 'Zakończ przewodnik',
  'demo.credit': 'Materiał demo',
  'demo.role_title': 'Ustaw rolę tego urządzenia',
  'demo.effects_title': 'Wypróbuj efekty dźwiękowe',
  'demo.reverb': 'Pogłos',
  'demo.bass_boost': 'Mocny bas',
  'demo.treble_boost': 'Mocne soprany',
  'demo.surround': 'Surround',
  'demo.role_bass_short': 'Basy',
  'demo.role_center_short': 'Środek',
  'demo.step_nav_label': 'Etapy przewodnika',
  'demo.step_connect': '1. Połącz',
  'demo.step_role': '2. Ustaw rolę',
  'demo.step_effects': '3. Efekty',
  'demo.step_finish': '4. Zakończ',
  'demo.session_title': 'Twój pokój: {{code}}',
  'demo.session_subtitle': 'Możesz w każdej chwili zaprosić inne urządzenie.',
  'demo.session_body_connected':
    'Liczba połączonych urządzeń: {{count}}.\nPrzypisz rolę do każdego urządzenia.',
  'demo.session_body_alone':
    'Obecnie połączone jest tylko to urządzenie.\nZaproś teraz kolejne urządzenie.',
  'demo.effects_step_title': 'Kształtuj bogatszy dźwięk.',
  'demo.effects_step_subtitle':
    'Szczegółowe ustawienia możesz dostosować w dowolnej chwili w Ustawieniach.',
  'demo.finish_step_title': 'Wszystko gotowe!',
  'demo.finish_step_subtitle': 'Zacznij od razu i słuchaj razem z innymi!',
  'demo.track_list_label': 'Lista materiałów demo',
  'demo.host_only_exit': 'Tylko host może wykonać tę operację',
  'demo.host_only_tip': 'Tylko dla hosta',
  'demo.host_ended': 'Host zakończył przewodnik',
  'demo.external_playback_stopped':
    'Przewodnik zatrzymał bieżące odtwarzanie YouTube lub dźwięku systemowego',
  'setup.how_to_connect': 'Jak się połączyć',
  'setup.set_role': 'Ustaw rolę tego urządzenia',
  'setup.what_sound': 'Co ma odtwarzać to urządzenie?',
  'setup.change_later': 'Możesz to zmienić w dowolnym momencie w Ustawieniach.',
  'setup.welcome_title': 'Witaj',
  'setup.join_session_subtitle': 'Za chwilę dołączysz do pokoju {{code}}.',
  'setup.select_role': 'Wybierz rolę',
  'setup.select_role_alt': 'Wybierz rolę',
  'setup.greeting': 'Cześć!',
  'setup.hello_select_role': 'Utwórz pokój lub dołącz do istniejącego.',
  'setup.enter_code': 'Wpisz 6-cyfrowy kod zaproszenia',
  'setup.enter_host_code': 'Wpisz kod zaproszenia',
  'setup.enter_host_code_alt': 'Zeskanuj kod QR lub wpisz kod.',
  'setup.scan_qr': 'Zeskanuj kod QR',
  'setup.camera_permission_denied':
    'Brak dostępu do kamery\nZezwól na dostęp w ustawieniach przeglądarki lub wpisz kod',
  'setup.camera_not_found': 'Nie znaleziono dostępnej kamery\nWpisz kod',
  'setup.camera_unavailable': 'Nie można uruchomić kamery\nWpisz kod',
  'setup.camera_stream_stalled':
    'Podgląd kamery nie uruchomił się\nOtwórz w przeglądarce lub wpisz kod',
  'setup.connect_devices': 'Teraz połącz pozostałe urządzenia.',
  'setup.enter_code_connect': 'Kod zaproszenia',
  'setup.last_step': 'Zaczynamy!',
  'setup.joining': 'Dołączanie…',
  'setup.six_digit_enter': 'Wpisz 6-cyfrowy numer',

  // ─── Help ────────────────────────────────────────────────────────
  'help.need_help': 'Potrzebujesz pomocy?',
  'help.install_app': 'Zainstaluj aplikację internetową',
  'help.local_recommended': 'Zalecana sieć lokalna',
  'help.connect_all_wifi':
    'Połączenie jest najbardziej stabilne, gdy wszystkie urządzenia korzystają z tej samej sieci lokalnej',
  'help.local_file': 'Wybierz plik lokalny',
  'help.load_local': 'Załaduj plik lokalny',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects': 'W trybie YouTube ustawienia ról i efekty dźwiękowe są niedostępne.',
  'help.media_synced_detail':
    'Wybrane multimedia są odtwarzane jednocześnie na wszystkich połączonych urządzeniach.',
  'help.wifi_hotspot':
    'Możesz też użyć mobilnego hotspotu, aby połączyć wszystkie urządzenia z jedną siecią',

  // ─── Chat ────────────────────────────────────────────────────────
  'chat.title': 'Czat',
  'chat.open': 'Otwórz czat',
  'chat.open_unread': 'Otwórz czat, nieprzeczytane wiadomości: {{count}}',
  'chat.placeholder': 'Wiadomość lub / i polecenie…',
  'chat.input_label': 'Wiadomość na czacie',
  'chat.send': 'Wyślij',
  'chat.start': 'Napisz coś na czacie!',

  // ─── Chat Commands ──────────────────────────────────────────────
  'chat.muted_placeholder': 'Nie możesz wysyłać wiadomości na tym czacie',
  'chat.cmd_frozen': 'Czat został zablokowany',
  'chat.cmd_unfrozen': 'Czat został odblokowany',
  'chat.cmd_frozen_blocked': 'Czat jest obecnie zablokowany',
  'chat.cmd_muted': 'Użytkownik {{name}} nie może pisać na czacie',
  'chat.cmd_unmuted': 'Użytkownik {{name}} może znów pisać na czacie',
  'chat.cmd_clear': 'Historia czatu została wyczyszczona',
  'chat.cmd_filter_on': 'Filtr słów niecenzuralnych włączony',
  'chat.cmd_filter_off': 'Filtr słów niecenzuralnych wyłączony',
  'chat.cmd_slowmode_on': 'Tryb spowolniony włączony: możesz wysyłać wiadomość co {{sec}} s',
  'chat.cmd_slowmode_off': 'Tryb spowolniony wyłączony',
  'chat.cmd_slowmode_wait': 'Poczekaj {{sec}} s przed wysłaniem kolejnej wiadomości',
  'chat.cmd_notice_prefix': 'Ogłoszenie',
  'chat.cmd_notice_off': 'Ogłoszenie zostało usunięte dla wszystkich',
  'chat.notice_close_title': 'Zamknij ogłoszenie',
  'chat.notice_close_message':
    'Jeśli usuniesz ogłoszenie dla wszystkich, zniknie ono też z ekranów innych osób.',
  'chat.notice_close_here': 'Tylko na moim ekranie',
  'chat.notice_close_everyone': 'Usuń dla wszystkich',
  'chat.system_sender': 'SYSTEM',
  'chat.bot_unavailable': 'BOT jest dostępny tylko w pokojach PRO',
  'chat.bot_processing': 'BOT wykonuje polecenie…',
  'chat.bot_busy': 'Wyślij ponownie, gdy bieżące polecenie się zakończy',
  'chat.bot_completed': 'BOT wykonał polecenie',
  'chat.bot_failed': 'BOT nie mógł wykonać polecenia',
  'chat.bot_no_results': 'Nie znaleziono pasującego materiału. Podaj tytuł razem z wykonawcą',
  'chat.bot_not_run':
    'Nie wykonano tego polecenia. Spróbuj na przykład "dodaj dwa utwory jazzowe" albo "włącz następny utwór"',
  'chat.bot_remove_by_number':
    'Aby usunąć tylko niektóre materiały, podaj ich numery, na przykład "remove track 3"',
  'chat.bot_clear_hint': 'Aby usunąć wszystkie, napisz "clear the playlist"',
  'chat.bot_track_missing': 'Na playliście nie ma materiału o tym numerze',
  'chat.bot_playlist_missing': 'Ta playlista jest niedostępna',
  'chat.bot_cleared': 'Playlista wyczyszczona. Usunięte materiały: {{count}}',
  'chat.bot_list_empty': 'Playlista jest już pusta',
  'chat.bot_playing': 'Rozpoczynam odtwarzanie',
  'chat.bot_playing_track': 'Odtwarzam materiał {{number}}',
  'chat.bot_paused': 'Odtwarzanie wstrzymane',
  'chat.bot_next': 'Przechodzę do następnego materiału',
  'chat.bot_added_tracks': 'Liczba materiałów dodanych przez BOT-a: {{count}}',
  'chat.bot_added_and_playing':
    'Liczba materiałów dodanych przez BOT-a: {{count}}. Rozpoczęto odtwarzanie',
  'chat.bot_rate_limited': 'Osiągnięto limit poleceń dla BOT-a. Spróbuj ponownie za {{duration}}',
  'chat.decode_skip_system_message': 'Nie można odtworzyć tego materiału, przejście do kolejnego.',
  'chat.large_track_playback_system_message':
    'Ten materiał jest bardzo duży, więc podczas korzystania z niego mogą występować opóźnienia.',
  'chat.large_local_track_system_message':
    'Plik tego materiału jest bardzo duży i może nie zostać odtworzony na niektórych urządzeniach.',
  'chat.device_track_unavailable_system_message':
    'To urządzenie nie może odtworzyć bieżącego materiału.',
  'chat.system_audio_started_system_message':
    'Rozpoczęto udostępnianie dźwięku systemowego. Inne urządzenia odtwarzają go z niewielkim opóźnieniem. Aby uniknąć echa, jak najbardziej ścisz komputer, który udostępnia dźwięk.',
  'chat.system_audio_stopped_system_message':
    'Udostępnianie dźwięku systemowego zostało zakończone. Zwiększ ponownie głośność komputera, który udostępniał dźwięk, aby znów pełnił rolę głośnika.',
  'chat.remote_upload_limited_system_message':
    'Osiągnięto limit przesyłania plików\nZdalni uczestnicy będą mogli słuchać, gdy host odczeka najwyżej godzinę i spróbuje ponownie',
  'chat.remote_storage_quota_system_message':
    'Osiągnięto limit udostępniania zdalnego.\nZdalni uczestnicy będą mogli słuchać, gdy host odczeka najwyżej godzinę i spróbuje ponownie.',
  'chat.remote_upload_failed_system_message':
    'Nie udało się przesłać pliku zdalnego\nZdalni uczestnicy będą mogli słuchać, gdy host odtworzy go ponownie',
  'chat.remote_file_too_large_system_message':
    'Ten plik ma ponad 200 MB, więc nie można go odebrać',
  'chat.host_background_system_message': 'Host działa w tle. Pokój może działać niestabilnie',
  'chat.host_unresponsive_system_message':
    'Urządzenie hosta nie odpowiada. Pokój może działać niestabilnie',
  'chat.host_back_system_message': 'Host jest z powrotem',
  'chat.network_lost_system_message': 'To urządzenie jest offline. Sprawdź połączenie internetowe',
  'chat.network_back_system_message': 'Przywrócono połączenie z hostem',
  'chat.missed_while_disconnected':
    'Nie można pokazać wiadomości wysłanych, gdy połączenie było przerwane',
  'chat.pinned_close': 'Ukryj ogłoszenie',
  'chat.cmd_whisper_from': 'Wiadomość prywatna od {{name}}',
  'chat.cmd_whisper_to': 'Wiadomość prywatna do {{name}}',
  'chat.preview_whisper_from': 'Prywatne · {{name}}',
  'chat.preview_whisper_to': 'Prywatne do {{name}}',
  'chat.cmd_target_not_found': 'Nie znaleziono uczestnika: {{target}}',
  'chat.cmd_no_permission': 'Nie masz uprawnień do korzystania z tego polecenia',
  'chat.not_applied': 'To, co właśnie wysłano, nie dotarło do pokoju\nSpróbuj ponownie za chwilę',
  'chat.whisper_not_delivered':
    'Połączenie odbiorcy zostało przerwane, więc wiadomość prywatna nie dotarła',
  'chat.cmd_self_refused': 'Nie możesz użyć tego polecenia wobec siebie',
  'chat.cmd_kick_protected': 'Nie można wyrzucić hosta ani administratorów',
  'chat.cmd_kick_protected_pro': 'Nie można wyrzucić właściciela pokoju ani administratorów',
  'chat.cmd_nick_changed': 'Pseudonim został zmieniony na {{name}}',
  'chat.cmd_already_op': '{{name}} ma już uprawnienia administratora',
  'chat.cmd_not_op': '{{name}} nie ma uprawnień administratora',
  'chat.cmd_op_granted': '{{name}} ma teraz uprawnienia administratora',
  'chat.cmd_op_revoked': '{{name}} nie ma już uprawnień administratora',
  'chat.cmd_op_pro':
    'W pokojach PRO administratorów wybiera właściciel pokoju w zakładce Połączenie',
  'chat.cmd_help_title': 'Dostępne polecenia',
  'chat.cmd_help_target_hint':
    '* W miejsce [uczestnik] wpisz numer lub pseudonim z /users (np. #1)',
  'chat.cmd_unknown': 'Nieznane polecenie: /{{cmd}}',
  'chat.cmd_usage': 'Użycie: {{usage}}',
  'chat.cmd_users_title': 'Połączeni uczestnicy',
  'chat.cmd_users_me': 'ja',

  // ─── Command usage & description (i18n) ────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [polecenie]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 sekund]',
  'chat.cmd_u_w': '/w [uczestnik] [wiadomość]',
  'chat.cmd_u_whisper': '/whisper [uczestnik] [wiadomość]',
  'chat.cmd_u_notice': '/notice [wiadomość | off]',
  'chat.cmd_u_nick': '/nick [nowy pseudonim]',
  'chat.cmd_u_kick': '/kick [uczestnik]',
  'chat.cmd_u_op': '/op [uczestnik]',
  'chat.cmd_u_deop': '/deop [uczestnik]',
  'chat.cmd_u_mute': '/mute [uczestnik]',
  'chat.cmd_u_unmute': '/unmute [uczestnik]',
  'chat.cmd_d_help': 'Wyświetl listę dostępnych poleceń',
  'chat.cmd_list_aria': 'Lista poleceń',
  'chat.cmd_d_users': 'Wyświetl połączonych uczestników',
  'chat.cmd_d_bot': 'Poproś sztuczną inteligencję o zarządzanie playlistą',
  'chat.cmd_d_clear': 'Wyczyść historię czatu u wszystkich',
  'chat.cmd_d_screensaver': 'Otwórz wygaszacz ekranu',
  'chat.cmd_d_filter': 'Włącz lub wyłącz filtr słów niecenzuralnych',
  'chat.cmd_d_freeze': 'Zablokuj lub odblokuj czat',
  'chat.cmd_d_slowmode': 'Ustaw odstęp między wiadomościami (0\u00a0=\u00a0wył.)',
  'chat.cmd_d_w': 'Wyślij prywatną wiadomość do urządzenia',
  'chat.cmd_d_notice': 'Wyślij ogłoszenie do wszystkich',
  'chat.cmd_d_nick': 'Zmień pseudonim (wymaga zalogowania)',
  'chat.cmd_d_kick': 'Wyrzuć wskazanego uczestnika z pokoju',
  'chat.cmd_d_op': 'Nadaj wskazanemu urządzeniu uprawnienia administratora',
  'chat.cmd_d_deop': 'Odbierz wskazanemu urządzeniu uprawnienia administratora',
  'chat.cmd_d_mute': 'Wycisz wskazanego uczestnika na czacie',
  'chat.cmd_d_unmute': 'Wyłącz wyciszenie wskazanego uczestnika na czacie',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Wyświetl systemowe informacje diagnostyczne',
  'chat.debug_copied':
    'Skopiowano informacje diagnostyczne\nJeśli wystąpił błąd, wyślij je deweloperowi',
  'chat.seek_to': 'Przejdź do {{time}}',
  'chat.seek_past_end': 'Ten materiał jest krótszy niż {{time}}',
  'chat.copied': 'Wiadomość skopiowana',
  'chat.copy_hint': 'Naciśnij Enter, aby skopiować tę wiadomość',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Wpisz link z YouTube',
  'youtube.enter_source': 'Link z YouTube lub hasło wyszukiwania',
  'youtube.enter_link_prompt': 'Wpisz link z YouTube lub hasło wyszukiwania',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Wspólne oglądanie YouTube',
  'youtube.ready': 'YouTube jest gotowy!\nNaciśnij Odtwórz, aby rozpocząć',
  'youtube.thumbnail': 'Miniatura podglądu wideo z YouTube',
  'youtube.load_fail': 'Nie udało się załadować YouTube\nSprawdź połączenie internetowe',
  'youtube.video_unavailable': 'Wideo niedostępne, przejście do kolejnego materiału…',
  'youtube.device_unavailable': 'To urządzenie nie może odtworzyć tego wideo',
  'youtube.device_unavailable_next':
    'To urządzenie nie może odtworzyć tego wideo\nSpróbuj odtworzyć kolejny materiał',
  'youtube.video_unplayable': 'Nie można odtworzyć tego wideo',
  'youtube.load_timeout': 'Przekroczono limit czasu ładowania YouTube\nSpróbuj ponownie',
  'youtube.invalid_link': 'Niepoprawny link z YouTube',
  'youtube.effects_disabled':
    'Wspólne oglądanie YouTube\nZaawansowane efekty dźwiękowe są wyłączone',
  'youtube.enter_link_placeholder': 'Wklej link do wideo lub playlisty',
  'youtube.enter_source_toast': 'Wpisz hasło wyszukiwania lub link z YouTube',
  'youtube.fetching_info': 'Pobieranie informacji o wideo…',
  'youtube.fetch_failed': 'Nie udało się pobrać informacji o wideo',
  'youtube.link_refused':
    'Nie można dodać tego linku\nMoże być prywatny, usunięty lub niedozwolony poza YouTube',
  'youtube.playlist_too_long': 'Playlista jest za długa\nMożna dodać maksymalnie 5 000 wideo',
  'youtube.playlist_name_unknown': 'Nazwa playlisty jest niedostępna, ale można ją dodać',
  'youtube.playlist_refused_video_added': 'Nie udało się pobrać playlisty, dodajemy tylko to wideo',
  'youtube.enter_link_toast': 'Wklej link z YouTube',
  'youtube.tap_to_play': 'DOTKNIJ, ABY ODTWORZYĆ',
  'youtube.added_to_playlist': 'Dodano do playlisty',
  'youtube.search_button': 'Szukaj',
  'youtube.search_prompt': 'Naciśnij Enter lub Szukaj, aby znaleźć wideo',
  'youtube.search_prompt_long':
    'Naciśnij Enter lub Szukaj, aby wyszukać według pierwszych 120 znaków',
  'youtube.searching': 'Wyszukiwanie w YouTube…',
  'youtube.search_no_results': 'Brak wyników wyszukiwania',
  'youtube.search_failed': 'Nie udało się wyszukać w YouTube\nSpróbuj ponownie za chwilę',
  'youtube.search_limited':
    'Wyszukiwanie jest teraz niedostępne\nWklej link z YouTube, aby go dodać',
  'youtube.search_selected': 'Wybrane wideo gotowe do dodania do playlisty',
  'youtube.search_results': 'Wyniki wyszukiwania w YouTube',
  'youtube.live_sync_warning': 'Precyzyjna synchronizacja transmisji na żywo jest trudna',

  // ─── Network ─────────────────────────────────────────────────────
  'network.disconnected': 'Połączenie przerwane',
  'network.cant_join': 'Nie znaleziono pokoju.\nSprawdź połączenie sieciowe.',
  'network.session_full': 'Pokój jest pełny',
  'network.session_full_detail':
    'Ten pokój osiągnął limit 100 połączonych urządzeń, wliczając hosta.',
  'network.op_granted': 'Nadano Ci uprawnienia administratora',
  'network.op_revoked': 'Odebrano Ci uprawnienia administratora',
  'network.op_ended_by_login': 'Po zalogowaniu {{name}} nie ma już uprawnień administratora',

  // ─── Toast (dynamic) ────────────────────────────────────────────
  'toast.screensaver_youtube': 'Wygaszacz ekranu jest niedostępny podczas odtwarzania YouTube',
  'toast.device_disconnected': 'Rozłączono: {{name}}',
  'toast.devices_disconnected': 'Rozłączone urządzenia: {{count}}',
  'toast.device_conn_error': 'Błąd połączenia: {{name}}',
  'toast.device_kicked': 'Wyrzucono z pokoju: {{name}}',
  'toast.physical_device_kicked': 'Wyrzucono z pokoju: {{name}}',
  'toast.already_left_room': 'Użytkownika {{name}} już nie ma w pokoju',
  'toast.administrator_already_revoked': 'Uprawnienia administratora zostały już odebrane',
  'toast.remote_decode_device_wait':
    'Odtworzenie materiału nie powiodło się na jednym z urządzeń\nOdtwarzanie jest kontynuowane na pozostałych',
  'toast.added_tracks': 'Dodane materiały: {{count}}',
  'toast.tracks_left_out_full': 'Nie dodano, bo playlista jest pełna: {{count}}',
  'toast.deleted_tracks': 'Usunięte materiały: {{count}}',
  'toast.copied_tracks': 'Skopiowane materiały: {{count}}',
  'toast.moved_tracks': 'Przeniesione materiały: {{count}}',
  'toast.preparing': 'Przygotowanie: {{name}}',
  'toast.file_save_error': 'Błąd zapisu pliku: {{name}}',
  'toast.preparing_next': 'Przygotowanie kolejnego materiału… ({{name}})',
  'toast.file_read_error': 'Błąd odczytu pliku: {{name}}',
  'toast.host_ended_connection': 'Host zamknął połączenie',
  'toast.host_background_blocked':
    'Urządzenie hosta działa w tle\nSterowanie znów zadziała, gdy host wróci do aplikacji',
  'toast.host_demo_blocked': 'Host prowadzi teraz przewodnik\nSpróbuj ponownie po jego zakończeniu',
  'toast.host_unresponsive_chat': 'Nie udało się wysłać wiadomości\nUrządzenie hosta nie odpowiada',
  'toast.host_unresponsive_blocked':
    'Nie udało się wysłać polecenia\nUrządzenie hosta nie odpowiada',
  'toast.host_audio_stopped':
    'Dźwięk na urządzeniu hosta jest zatrzymany\nOdtwarzanie ruszy, gdy host włączy dźwięk',
  'toast.offline_chat': 'Nie udało się wysłać wiadomości\nSprawdź połączenie internetowe',
  'toast.offline_blocked': 'Nie udało się wysłać polecenia\nSprawdź połączenie internetowe',
  'toast.announcement_available': 'Nowe ogłoszenie\nSprawdź panel czatu',

  // ─── Toast (static) ─────────────────────────────────────────────
  'toast.copy_failed': 'Kopiowanie nie powiodło się',
  'toast.email_copied': 'Adres e-mail skopiowany do schowka!',
  'toast.settings_sync_enabled': 'Synchronizacja ustawień jest włączona',
  'toast.settings_sync_admin_required':
    'Synchronizacja ustawień jest włączona\nTylko na tym urządzeniu: wyłącz ją w Ustawieniach',
  'toast.language_load_failed': 'Nie udało się załadować języka\nSprawdź połączenie internetowe',
  'toast.virtual_bass_on': 'Wirtualny bas jest włączony',
  'toast.virtual_bass_off': 'Wirtualny bas jest wyłączony',
  'toast.virtual_treble_on': 'Wirtualne soprany są włączone',
  'toast.virtual_treble_off': 'Wirtualne soprany są wyłączone',
  'toast.virtual_surround_on': 'Wirtualny surround jest włączony',
  'toast.virtual_surround_off': 'Wirtualny surround jest wyłączony',
  'toast.virtual_effects_off': 'Wszystkie efekty wirtualne są wyłączone',
  'toast.media_management_required': 'Wymagane jest uprawnienie do zarządzania multimediami',
  'toast.playback_control_required': 'Wymagane jest uprawnienie do sterowania odtwarzaniem',
  'toast.member_management_required': 'Wymagane jest uprawnienie do wyrzucania uczestników',
  'toast.chat_notice_required': 'Wymagane jest uprawnienie do publikowania ogłoszeń na czacie',
  'toast.room_owner_required': 'Tylko właściciel pokoju może to zmienić',
  'toast.media_management_checking':
    'Sprawdzamy uprawnienie do zarządzania multimediami\nSpróbuj ponownie za chwilę',
  'toast.playback_control_checking':
    'Sprawdzamy uprawnienie do sterowania odtwarzaniem\nSpróbuj ponownie za chwilę',
  'toast.member_management_checking':
    'Sprawdzamy uprawnienie do wyrzucania uczestników\nSpróbuj ponownie za chwilę',
  'toast.chat_notice_checking':
    'Sprawdzamy uprawnienie do publikowania ogłoszeń na czacie\nSpróbuj ponownie za chwilę',
  'toast.admin_permission_checking':
    'Sprawdzamy uprawnienia administratora\nSpróbuj ponownie za chwilę',
  'toast.room_owner_checking':
    'Sprawdzamy uprawnienia właściciela pokoju\nSpróbuj ponownie za chwilę',
  'toast.host_checking': 'Sprawdzamy uprawnienia hosta\nSpróbuj ponownie za chwilę',
  'toast.system_audio_owner_required':
    'Tylko host może udostępniać dźwięk systemowy\nUżyj karty, w której utworzono pokój',
  'toast.host_setting_required': 'Tylko host może zmienić to ustawienie',
  'toast.no_tracks': 'Brak materiałów do odtworzenia',
  'toast.add_media_to_play': 'Dodaj multimedia do odtworzenia',
  'toast.no_invite_code': 'Kod zaproszenia nie został jeszcze wygenerowany',
  'toast.cant_select_file': 'Nie można wybrać pliku',
  'toast.unsupported_files_excluded': 'Pominięte nieobsługiwane pliki: {{count}}',
  'toast.oversized_files_excluded': 'Pominięte pliki większe niż 200 MB: {{count}}',
  'toast.no_supported_audio_files':
    'Brak obsługiwanych plików dźwiękowych do dodania\nWybierz plik, na przykład mp3, m4a lub wav',
  'toast.folders_not_added': 'Nie można dodawać folderów\nWybierz pliki znajdujące się w folderze',
  'dialog.large_room_file.title': 'Udostępnianie plików w dużym pokoju',
  'dialog.large_room_file.message':
    'W tej samej sieci jest więcej niż 8 urządzeń uczestników, dlatego pliki są wysyłane przez serwer internetowy. Może to potrwać dłużej.\n\nCzy chcesz kontynuować?',
  'dialog.continue': 'Kontynuuj',
  'toast.sync_reset': 'Ręczna synchronizacja została zresetowana do 0',
  'toast.stop_sent': 'Wysłano polecenie zatrzymania odtwarzania',
  'toast.hprecision_sync': 'Przygotowywanie dźwięku…',
  'toast.file_ready': 'Plik jest gotowy!\nNaciśnij przycisk Odtwórz',
  'toast.file_ready_too_large_for_some':
    'Plik jest gotowy!\nNiektórzy uczestnicy nie mogą go odebrać, bo ma ponad 200 MB',
  'toast.many_local_participants':
    'W tej samej sieci jest ponad 8 urządzeń uczestników\nOd następnego pliku mogą one docierać do nich później',
  'toast.sync_not_in_system_audio':
    'Synchronizacja niedostępna podczas udostępniania dźwięku systemowego',
  'toast.sync_not_ready': 'Jeszcze nie jest gotowe\nSpróbuj ponownie za chwilę',
  'toast.sync_no_media':
    'Brak materiału do synchronizacji\nNajpierw wybierz materiał do odtworzenia',
  'toast.track_unplayable_here':
    'To urządzenie nie może odtworzyć bieżącego materiału\nDołącz ponownie do pokoju, aby spróbować jeszcze raz',
  'toast.host_ad': 'Host prawdopodobnie ogląda teraz reklamę',
  'toast.yt_sync_start': 'Synchronizowanie…',
  'toast.yt_rendezvous_start': 'Synchronizacja z hostem…',
  'toast.yt_rendezvous_done': 'Synchronizacja zakończona',
  'toast.yt_rendezvous_host_paused':
    'Host wstrzymał odtwarzanie: zsynchronizowano tylko aktualną pozycję',
  'toast.yt_rendezvous_no_data': 'Brak danych odtwarzania od hosta\nSpróbuj ponownie za chwilę',
  'toast.yt_rendezvous_timeout': 'Synchronizacja nie powiodła się\nSpróbuj ponownie za chwilę',
  'toast.yt_manual_sync_prompt':
    'Właśnie wykonano automatyczną synchronizację\nJeśli wciąż słyszysz opóźnienie, dostosuj wartość ręcznie',
  'toast.playlist_ended': 'Playlista dobiegła końca',
  'toast.connection_closing': 'Połączenie przerwane, ustawienie niezsynchronizowane',
  'toast.host_changed_setting': 'Zmieniono głośność lub efekty dźwiękowe pokoju',
  'toast.session_mismatch': 'Przesyłanie zostanie ponowione',

  // ─── Transfer ────────────────────────────────────────────────────
  'transfer.demo_loading': 'Wczytywanie materiału demo z serwera…',
  'transfer.demo_loaded': 'Materiał demo gotowy',
  'transfer.demo_load_fail': 'Nie udało się wczytać przewodnika\nSpróbuj ponownie za chwilę',
  'transfer.demo_loading_short': 'Wczytywanie materiału demo…',
  'transfer.file_requesting': 'Wysyłanie prośby o plik…',
  'transfer.file_sending': 'Wysyłanie pliku…',
  'transfer.file_wait': 'Oczekiwanie na plik…\nPoczekaj chwilę',
  // Remote file sharing (R2-backed transfer)
  'share.remote.uploading': 'Przesyłanie pliku…',
  'share.remote.upload_ready': 'Zdalne udostępnianie gotowe',
  'share.remote.waiting': 'Oczekiwanie na plik zdalny…',
  'share.remote.downloading': 'Pobieranie pliku zdalnego…',
  'share.remote.upload_failed': 'Udostępnianie zdalne nie powiodło się: {{msg}}',
  'share.remote.retry_message': 'Zdalni uczestnicy nie słyszą tego utworu. Spróbować ponownie?',
  'share.remote.timeout': 'Przekroczono limit czasu udostępniania zdalnego',
  'share.remote.too_large': 'Plik jest zbyt duży (maks. 200 MB)',
  'share.remote.network_error': 'Błąd sieci podczas udostępniania zdalnego',
  'share.remote.download_network_error':
    'Błąd sieci podczas pobierania pliku\nDołącz ponownie do pokoju, aby spróbować jeszcze raz',
  'share.remote.rate_limited':
    'Zbyt wiele żądań udostępniania zdalnego\nSpróbuj ponownie za chwilę',
  'share.remote.upload_limited':
    'Osiągnięto limit przesyłania plików\nOdczekaj najwyżej godzinę i spróbuj ponownie',
  'share.remote.quota_reached':
    'Osiągnięto limit miejsca na udostępnianie zdalne\nOdczekaj najwyżej godzinę i spróbuj ponownie',
  'share.remote.expired':
    'Link do pliku zdalnego wygasł\nDołącz ponownie do pokoju, aby spróbować jeszcze raz',
  'share.remote.unavailable': 'Udostępnianie zdalne niedostępne\nSpróbuj ponownie za chwilę',
  'transfer.preload_fail': 'Nie udało się załadować materiału\nPrzesyłanie zostanie ponowione',
  'transfer.download_finishing': 'Kończenie pobierania…',
  'transfer.preparing_next': 'Przygotowanie kolejnego materiału…',
  'transfer.preparation_delayed':
    'Przygotowanie się opóźnia…\nWysłano do hosta ponowną prośbę o plik',
  'transfer.receiving': 'Odbieranie…',
  'transfer.check_conn_type': 'Sprawdzanie połączenia…',
  'transfer.preload_pending': 'Oczekiwanie na wstępne wczytanie: {{name}}',
  'transfer.preparing_name': 'Przygotowanie: {{name}}',
  'transfer.recovery_failed':
    'Pobieranie pliku nie powiodło się\nDołącz ponownie do pokoju, aby spróbować jeszcze raz',
  'transfer.source_unreadable':
    'Nie można odczytać pliku do wysłania uczestnikom\nDodaj materiał ponownie',

  // ─── Error ───────────────────────────────────────────────────────
  'error.https_required': 'Wymagany protokół HTTPS: ta funkcja wymaga bezpiecznego połączenia',
  'error.browser_update': 'Zaktualizuj przeglądarkę do nowszej wersji.',
  'error.load_failed': 'Wczytywanie nie powiodło się: {{msg}}',
  'error.track_unplayable': 'Nie można odtworzyć tego materiału',
  'error.long_file_format':
    'To urządzenie nie może odtwarzać długich plików w tym formacie\nPliki MP3, FLAC, WAV i AAC można odtworzyć',
  'error.audio_decode_fail': 'Nie udało się odtworzyć materiału',
  'error.all_tracks_failed': 'Brak odtwarzalnych materiałów na playliście',
  'error.audio_engine_prepare': 'Nie można uruchomić silnika audio',
  'error.session_create_fail': 'Nie udało się utworzyć pokoju',
  'error.network_generic': 'Wystąpił błąd sieci',
  'error.session_handshake_failed':
    'Nie udało się nawiązać połączenia z pokojem. Odśwież stronę na obu urządzeniach i spróbuj ponownie.',
  'error.host_unreachable':
    'Nie udało się połączyć z urządzeniem hosta\nSpróbuj innej sieci lub poproś hosta o otwarcie aplikacji',
  'error.host_disconnected': 'Połączenie z hostem zostało przerwane',
  'error.host_conn_error': 'Błąd połączenia z hostem',
  'error.connect_failed': 'Połączenie nie powiodło się',
  'error.peer_not_ready': 'Połączenie z urządzeniem nie jest jeszcze gotowe',
  'error.network_init_failed': 'Inicjalizacja sieci nie powiodła się',
  'error.no_host_id': 'Nie znaleziono identyfikatora hosta',
  'error.peer_unavailable': 'Pokój nie został znaleziony\nSprawdź wprowadzony kod',
  'error.host_left':
    'Wygląda na to, że host opuścił pokój\nJeśli host otworzy nowy pokój, dołącz, używając nowego kodu',
  'error.host_away': 'Host nie jest teraz połączony\nSpróbuj ponownie za chwilę',
  'error.network_issue': 'Wykryto problem z siecią\nSprawdź połączenie internetowe',
  'error.signal_server_fail':
    'Nie można połączyć się z serwerem pokoju\nSpróbuj ponownie za chwilę',
  'error.service_maintenance': 'Trwa konserwacja usługi\nSpróbuj ponownie za chwilę',
  'error.server_disconnected': 'Odłączono od serwera',
  'error.session_id_unavailable': 'Identyfikator pokoju jest niedostępny\nSpróbuj ponownie',
  'error.webrtc_failed': 'Nie udało się połączyć urządzeń\nSpróbuj w innej sieci lub przeglądarce',
  'error.browser_unsupported':
    'Ta przeglądarka nie obsługuje połączeń w czasie rzeczywistym\nUżyj najnowszej wersji Chrome lub Safari',
  'error.ssl_required': 'Wymagane jest bezpieczne połączenie (HTTPS)',
  'error.room_password_required': 'Ten pokój wymaga hasła przy wejściu.',
  'error.room_password_invalid': 'Hasło do pokoju jest nieprawidłowe.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Dodaj pliki lokalne',
  'dialog.file_drop.message': 'Dodać wybrane pliki ({{count}})?',
  'dialog.file_drop.unsupported_notice': 'Nieobsługiwane pliki nie zostaną dodane: {{count}}.',
  'dialog.file_drop.folder_notice': 'Foldery nie zostaną dodane.',
  'dialog.return_home_title': 'Wyjdź z pokoju',
  'dialog.return_home_msg': 'Czy chcesz powrócić do ekranu startowego?',
  'dialog.return_home_detail': 'Połączenie z obecnym pokojem zostanie przerwane.',
  'dialog.return_home_host_detail':
    'Jeśli wyjdziesz, pokój zostanie zamknięty, a wszyscy zostaną rozłączeni.',
  'dialog.return_home_uploads': 'Przesyłanie materiałów zostanie anulowane: {{count}}.',
  'dialog.leaving_session': 'Opuszczanie pokoju…',
  'dialog.refreshing_session': 'Odświeżanie pokoju…',
  'dialog.background_resume_title': 'Aplikacja na chwilę przeszła w tło',
  'dialog.audio_recovery_title': 'Dźwięk na chwilę się zatrzymał',
  'dialog.audio_recovery_message':
    'Z tego urządzenia nie słychać dźwięku. Naciśnij przycisk poniżej, aby włączyć go ponownie. Połączenie z pokojem pozostanie aktywne.',
  'dialog.audio_recovery_action': 'Włącz dźwięk',
  'dialog.background_resume_message':
    'Jeśli synchronizacja jest nieprawidłowa lub nie słychać dźwięku, całkowicie zamknij aplikację i otwórz ją ponownie.',
  'dialog.background_resume_host_message':
    'Jeśli synchronizacja jest nieprawidłowa lub nie słychać dźwięku, wstrzymaj odtwarzanie i uruchom je ponownie.\nJeśli zamkniesz aplikację, pokój zostanie zamknięty, a wszyscy zostaną rozłączeni.',
  'dialog.background_resume_sync_fallback_message':
    'Jeśli synchronizacja jest nieprawidłowa lub nie słychać dźwięku, całkowicie zamknij aplikację i otwórz ją ponownie.',
  'dialog.got_it': 'Rozumiem',
  'dialog.continue_using': 'Kontynuuj',
  'dialog.leave_session': 'Wyjdź',
  'dialog.host_unresponsive_title': 'Brak odpowiedzi od urządzenia hosta',
  'dialog.host_unresponsive_message':
    'Sprawdź, czy aplikacja MUSIXQUARE jest otwarta na urządzeniu hosta.\nMożesz dalej czekać lub wyjść z pokoju.',
  'dialog.offline_message':
    'Sprawdź połączenie internetowe.\nMożesz dalej czekać lub wyjść z pokoju.',
  'dialog.keep_waiting': 'Czekaj dalej',
  'dialog.keep_open_title': 'Pozostaw aplikację otwartą',
  'dialog.keep_open_message':
    'Materiały z YouTube mogą się zatrzymać lub stracić synchronizację, gdy przełączysz się na inną aplikację lub ekran zgaśnie.\nJeśli urządzenie hosta przejdzie w tło, cały pokój może się zatrzymać.',
  'dialog.keep_open_message_pro':
    'Materiały z YouTube mogą się zatrzymać lub stracić synchronizację, gdy przełączysz się na inną aplikację lub ekran zgaśnie.',
  'dialog.sw_update_title': 'Aktualizacja',
  'dialog.sw_update_msg': 'Dostępna jest nowa wersja\nOdśwież stronę, aby ją zastosować',
  'dialog.sw_update_apply': 'Zastosuj',
  'dialog.sw_update_apply_msg': 'Dostępna jest nowa wersja.\nZastosowanie jej odświeży stronę.',
  'dialog.sw_update_room_host_msg':
    'Dostępna jest nowa wersja.\nAby ją zastosować, musisz ponownie otworzyć pokój.',
  'dialog.sw_update_room_guest_msg':
    'Dostępna jest nowa wersja.\nAby ją zastosować, musisz ponownie dołączyć do pokoju.',
  'dialog.feature_refresh_title': 'Wymagane odświeżenie',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE został zaktualizowany.\nOdśwież stronę, aby dalej normalnie z niego korzystać.',
  'dialog.feature_refresh_offline_msg':
    'Wykryto problem z siecią.\nSprawdź połączenie internetowe.',
  'dialog.feature_refresh_room_host_note': 'Po odświeżeniu musisz ponownie otworzyć pokój.',
  'dialog.feature_refresh_room_guest_note': 'Po odświeżeniu musisz ponownie dołączyć do pokoju.',
  'dialog.reconnect_ask': 'Czy chcesz spróbować połączyć się ponownie?',
  'dialog.host_lost_msg': 'Host opuścił pokój lub połączenie internetowe zostało przerwane.',
  'dialog.last_message_unconfirmed': 'Twoja ostatnia wiadomość mogła nie zostać dostarczona',
  'dialog.reconnect': 'Połącz znów',
  'dialog.go_back': 'Wróć',
  'dialog.step_next': 'Dalej',
  'dialog.step_back': 'Wstecz',
  'dialog.room_password_title': 'Wpisz hasło do pokoju',
  'dialog.room_password_msg': 'Aby dołączyć do tego pokoju, wymagane jest hasło.',
  'dialog.room_password_retry_msg': 'Wprowadzone hasło jest niepoprawne',
  'dialog.room_password_timeout_msg': 'Przekroczono limit czasu połączenia. Wpisz hasło ponownie.',
  'dialog.room_password_placeholder': '8-cyfrowe hasło',
  'dialog.room_password_rate_limited':
    'Zbyt wiele razy wpisano nieprawidłowe hasło\nSpróbuj ponownie za {{count}} min',
  'dialog.room_password_rate_limited_later':
    'Zbyt wiele razy wpisano nieprawidłowe hasło\nSpróbuj ponownie za chwilę',
  'dialog.session_lost_msg':
    'Aplikacja przeszła w stan uśpienia lub straciła połączenie, dlatego to urządzenie zostało odłączone od pozostałych. Uruchom aplikację ponownie, aby utworzyć nowy pokój.',
  'dialog.session_lost_guest_msg':
    'Aplikacja przeszła w stan uśpienia lub straciła połączenie, dlatego to urządzenie zostało odłączone od pozostałych. Uruchom aplikację ponownie, aby znowu dołączyć do tego pokoju.',
  'dialog.session_lost_btn': 'Restartuj',

  // ─── PRO Rooms ──────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Wybierz konto dla tego pokoju PRO',
  'pro.activation_account_message': 'Zarejestrować ten pokój na koncie „{{name}}”?',
  'pro.activation_account_login_message':
    'Zaloguj się na konto, na którym chcesz zarejestrować ten pokój.',
  'pro.activation_account_continue': 'Zarejestruj',
  'pro.activation_account_switch': 'Inne konto',
  'pro.activation_account_unavailable':
    'Nie udało się zweryfikować konta. Spróbuj ponownie za chwilę.',
  'pro.claim_retry_title': 'Spróbować ponownie użyć linku PRO?',
  'pro.claim_retry_message':
    'Połączenie zostało przerwane. Link jest bezpiecznie przechowywany tylko na tym ekranie, więc możesz spróbować ponownie.',
  'pro.claim_unavailable_title': 'Tego linku nie można już użyć',
  'pro.claim_login_title': 'Najpierw się zaloguj',
  'pro.claim_login_button': 'Zaloguj się',
  'pro.claim_login_message':
    'Zaloguj się na konto, które ma zostać właścicielem tego pokoju PRO, i dokończ ustawianie pseudonimu. Link pozostaje tylko w pamięci tej karty.',
  'pro.claim_popup_blocked_message':
    'Przeglądarka zablokowała okno logowania. Zezwól na wyskakujące okna dla MUSIXQUARE i spróbuj ponownie.',
  'pro.claim_existing_account_title': 'Zaloguj się na powiązane konto',
  'pro.claim_existing_account_message':
    'Ten link jest przypisany do konta MUSIXQUARE, które ma już pseudonim. Wybierz konto Google wskazane dla tego linku.',
  'pro.claim_choose_account_button': 'Inne konto',
  'pro.claim_account_capacity_title': 'Nie można powiązać kolejnego pokoju z tym kontem',
  'pro.claim_account_capacity_message':
    'Z jednym kontem można powiązać tylko jeden pokój PRO. Otwórz ten link ponownie na innym koncie, które nie ma pokoju PRO.',
  'pro.claim_account_capacity_contact_message':
    'Z jednym kontem można powiązać tylko jeden pokój PRO. Jeśli potrzebujesz pomocy, napisz na contact@musixquare.com.',
  'pro.claim_failed_title': 'Nie udało się ukończyć tej operacji',
  'pro.claim_failed_message':
    'Ze względów bezpieczeństwa link nie został użyty ponownie. Jeśli potrzebujesz nowego linku, napisz na contact@musixquare.com.',
  'pro.new_link_message':
    'Link wygasł lub został już użyty. Jeśli potrzebujesz nowego linku, napisz na contact@musixquare.com.',
  'pro.not_ready_title': 'Ten pokój PRO nie jest jeszcze gotowy',
  'pro.not_ready_message': 'Właściciel pokoju musi go najpierw aktywować.',
  'pro.suspended_title': 'Ten pokój PRO jest obecnie niedostępny',
  'pro.suspended_message':
    'Skontaktuj się z właścicielem pokoju. Jeśli to Twój pokój, napisz na contact@musixquare.com.',
  'pro.suspended_link_message':
    'Tego linku nie można już użyć. Jeśli potrzebujesz nowego linku, napisz na contact@musixquare.com.',
  'pro.loading': 'Ładowanie pokoju PRO…',
  'pro.reconnecting': 'Ponowne łączenie…',
  'pro.connecting_server': 'Łączenie z serwerem…',
  'pro.pin_title': 'Hasło pokoju',
  'pro.pin_message': 'Wpisz 8-cyfrowe hasło do tego pokoju PRO.',
  'pro.pin_retry_message': 'Hasło jest nieprawidłowe',
  'pro.pin_owner_login': 'Zaloguj się jako właściciel pokoju',
  'pro.pin_owner_login_other_account': 'Na tym koncie nie można dołączyć bez hasła',
  'pro.pin_change_title': 'Zmień hasło pokoju',
  'pro.pin_change_message': 'Ustaw nowe 8-cyfrowe hasło.',
  'pro.pin_changed': 'Hasło pokoju zostało zmienione',
  'pro.pin_enable_title': 'Ustaw hasło pokoju',
  'pro.pin_enabled': 'Hasło pokoju zostało ustawione',
  'pro.pin_members_title': 'Co zrobić z obecnymi uczestnikami?',
  'pro.pin_members_keep': 'Zostaw wszystkich',
  'pro.pin_members_keep_detail':
    'Hasło muszą wpisać tylko urządzenia, które dołączają ponownie lub po raz pierwszy.',
  'pro.pin_members_reenter': 'Wszyscy dołączają ponownie',
  'pro.pin_members_reenter_detail':
    'Wszyscy muszą dołączyć ponownie, także Twoje inne urządzenia. Zalecane, jeśli chcesz od razu usunąć nieznane osoby.',
  'pro.pin_enabled_removed_title': 'Pokój ma teraz hasło',
  'pro.pin_enabled_removed_message':
    'Właściciel pokoju ustawił hasło do tego pokoju. Wpisz je, aby dołączyć ponownie.',
  'pro.pin_changed_removed_title': 'Hasło pokoju się zmieniło',
  'pro.pin_changed_removed_message':
    'Właściciel pokoju zmienił hasło. Wpisz nowe hasło, aby dołączyć ponownie.',
  'pro.pin_owner_removed_message':
    'Na innym Twoim urządzeniu ustawiono nowe hasło pokoju, dlatego to urządzenie też opuściło pokój. Jako właściciel pokoju możesz dołączyć ponownie bez hasła.',
  'pro.removed_title': 'Usunięto Cię z pokoju',
  'pro.removed_message': 'Właściciel pokoju lub administrator usunął Cię z tego pokoju.',
  'pro.device_removed_message':
    'Inne urządzenie zalogowane na Twoje konto odłączyło to urządzenie od pokoju.',
  'pro.owner_only': 'Tylko właściciel pokoju może to zrobić',
  'pro.transfer_done_title': 'Jesteś teraz właścicielem tego pokoju',
  'pro.transfer_done_message':
    'Hasło pokoju jest wyłączone, więc dołączyć może każdy, kto ma kod zaproszenia. W razie potrzeby ustaw hasło pokoju w zakładce Połączenie.',
  'pro.connect_failed': 'Nie udało się połączyć z pokojem PRO',
  'pro.maintenance_notice': 'Trwa konserwacja usługi',
  'pro.track_load_failed': 'Nie udało się załadować materiału',
  'pro.room_full': 'Ten pokój PRO jest pełny',
  'pro.room_full_detail':
    'Mieści do 100 urządzeń, wliczając urządzenie właściciela\nJedno miejsce jest zawsze zarezerwowane dla właściciela',
  'pro.join_rate_limited': 'Zbyt wiele prób dołączenia\nSpróbuj ponownie za {{count}} min',
  'pro.join_rate_limited_later': 'Zbyt wiele prób dołączenia\nSpróbuj ponownie za chwilę',
  'pro.active_tab_title': 'Poprzednie połączenie nadal istnieje',
  'pro.active_tab_message':
    'Kontynuowanie tutaj zakończy poprzednie połączenie. Zakończy też trwające tam przesyłanie i udostępnianie dźwięku systemowego.',
  'pro.active_tab_replaced': 'Ten pokój PRO jest już otwarty w innej karcie',
  'pro.use_this_tab': 'Kontynuuj tu',
  'pro.upload.retry_unavailable':
    'Nie można już dokończyć przesyłania. Rozpocznij nowe przesyłanie.',
  'pro.upload.failed_retryable': 'Nie udało się dokończyć przesyłania. Spróbuj ponownie.',
  'pro.upload.maintenance': 'Trwa konserwacja usługi. Spróbuj ponownie za chwilę.',
  'pro.upload.empty_file': 'Nie można przesłać pustego pliku.',
  'pro.upload.file_too_large': 'Przekroczono limit 200 MB na plik.',
  'pro.upload.quota_exceeded':
    'W tym pokoju PRO nie ma dość miejsca. Usuń kilka materiałów i spróbuj ponownie.',
  'pro.upload.playlist_full': 'Playlista jest pełna. Usuń kilka materiałów i spróbuj ponownie.',
  'pro.upload.room_capacity':
    'Ten pokój PRO nie pomieści więcej materiałów. Usuń kilka materiałów i spróbuj ponownie.',
  'pro.upload.room_state_limit':
    'Ten pokój PRO nie może teraz przyjąć więcej zmian. Spróbuj ponownie za chwilę.',
  'pro.upload.pending_limit':
    'W tym pokoju PRO jest zbyt wiele niedokończonych przesyłań. Spróbuj ponownie za chwilę.',
  'pro.upload.playlist_switched':
    'Zanim przesyłanie się zakończyło, aktywna stała się inna playlista. Rozpocznij nowe przesyłanie.',
  'pro.upload.permission_required': 'Wymagane jest uprawnienie do zarządzania multimediami.',
  'pro.upload.confirming': 'Kończenie przesyłania {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Przesyłanie materiałów {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Nie udało się przesłać części materiałów',
  'pro.upload.all_failed_title': 'Przesyłanie nie powiodło się',
  'pro.upload.batch_failed_message':
    'Nie udało się przesłać {{failed}} z {{total}} wybranych materiałów.',
  'pro.upload.cancel_file': 'Anuluj przesyłanie {{name}}',
  'pro.upload.confirming_file': 'Kończenie przesyłania {{name}}',
  'pro.downloading': 'Ładowanie pliku…',
  'pro.playlist_changing': 'Aktualizowanie playlisty…',
  'pro.quota_exceeded': 'Ten pokój PRO osiągnął limit 1 GB miejsca',
  'pro.file_too_large': 'Ten plik przekracza limit 200 MB na plik',
  'pro.room_state_limit':
    'Ten pokój PRO nie może teraz przyjąć więcej zmian\nSpróbuj ponownie za chwilę',

  // ─── HTML Blocks (used with data-i18n-html) ────────────────────
  'help.install_app_html':
    'Lubisz MUSIXQUARE? Możesz zainstalować go jako aplikację.<ul class="help-list"><li><strong>iOS:</strong> Udostępnij → Dodaj do ekranu głównego</li><li><strong>Android:</strong> Menu → Zainstaluj aplikację</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Ikona instalacji w pasku adresu</li><li><strong>macOS (Safari):</strong> Udostępnij → Dodaj do Docka</li></ul>',
  'help.local_recommended_html':
    'Udostępnianie dźwięku jest najbardziej stabilne w tej samej sieci.<ul class="help-list"><li>Zdalni uczestnicy mogą korzystać z tych samych funkcji, ale każdy plik może mieć do 200 MB, a udostępnianie dźwięku systemowego kończy się automatycznie po 2 godzinach.</li><li>Zdalni uczestnicy łączą się przez internet, dlatego zależnie od warunków sieciowych dźwięk może docierać z opóźnieniem lub wcale.</li><li>VPN lub sieć z ograniczeniami może powodować niestabilne połączenie.</li></ul>',
  'setup.how_to_connect_html':
    'Wprowadź <strong>6-cyfrowy kod</strong> od hosta, aby się połączyć.<ul class="help-list"><li><strong>Host:</strong> „Utwórz pokój” → sprawdź kod</li><li><strong>Uczestnik:</strong> „Dołącz do pokoju” → wpisz kod</li><li>Może się połączyć maksymalnie <strong>100 urządzeń, wliczając hosta</strong>.</li></ul>',
  'player.play_speakers_html':
    'Każdy uczestnik wybiera <strong>rolę</strong>.<ul class="help-list"><li><strong>Środek:</strong> lewy i prawy dźwięk razem (domyślnie)</li><li><strong>Lewy:</strong> tylko lewy dźwięk</li><li><strong>Prawy:</strong> tylko prawy dźwięk</li><li><strong>Basy:</strong> tylko niskie dźwięki</li></ul>Role możesz zmienić w dowolnym momencie w <strong>Ustawieniach</strong>.',
  'player.play_media_action_html':
    'Multimedia mogą wybierać host lub właściciel pokoju oraz administratorzy z uprawnieniem „Zarządzanie multimediami”.<ul class="help-list"><li><strong>Załaduj plik lokalny:</strong> wybierz pliki muzyczne ze swojego urządzenia. Synchronizują się precyzyjnie.</li><li><strong>YouTube:</strong> wybierz film lub playlistę. Rozdzielanie lewego i prawego dźwięku oraz efekty dźwiękowe są niedostępne.</li><li><strong>Dźwięk systemowy:</strong> tylko dla hosta lub właściciela pokoju, na komputerze w przeglądarce opartej na Chromium. Można połączyć maksymalnie 4 urządzenia, wliczając to, które udostępnia.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Nie można połączyć się po wpisaniu kodu:</strong> sprawdź kod i spróbuj ponownie za chwilę. Sieci firmowe, szkolne lub VPN mogą ograniczać połączenie.</li><li><strong>Niestabilne połączenie:</strong> uczestnicy lokalni powinni znajdować się bliżej routera, a zdalni uczestnicy korzystać ze stabilnego połączenia internetowego.</li><li><strong>Brak dźwięku:</strong> zwiększ głośność w urządzeniu i w aplikacji. Na iPhonie wyłącz też tryb wyciszenia.</li><li><strong>Urządzenia grają nierówno:</strong> naciśnij „Sync”. Jeśli któreś urządzenie nadal się spóźnia lub wyprzedza inne, dostosuj jego wartość w oknie, które się otworzy.</li><li><strong>Inne problemy:</strong> sprawdź stan sieci i uruchom ponownie aplikację na wszystkich urządzeniach. Na <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">stronie stanu usługi</a> sprawdzisz, czy usługa działa. W razie pytań zajrzyj do <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> lub napisz na adres e-mail podany na samym dole.</li></ul>',
  'chat.peer_connected': 'Do pokoju dołącza {{name}}',
  'chat.peers_connected': 'Dołączyło osób: {{count}}',
  'chat.tracks_added': '{{name}}: dodano {{count}} materiałów',
  'chat.track_added_named': '{{name}}: dodano 1 materiał: {{title}}',
  'chat.tracks_added_named': '{{name}}: dodano {{count}} materiałów, w tym {{title}}',
  'chat.peer_disconnected': 'Pokój opuszcza {{name}}',
  'chat.peer_renamed': '{{old}} używa teraz pseudonimu {{name}}',
  'chat.peers_disconnected': 'Wyszło osób: {{count}}',
  'chat.participant_connection_unstable_recovering':
    'Połączenie użytkownika {{name}} jest niestabilne. Trwa próba przywrócenia.',
  'chat.empty_html': 'Brak wiadomości.<br>Napisz pierwszą wiadomość!',
  'chat.msg_truncated': 'Wiadomość została skrócona do {{max}} znaków',
  'chat.limit_remaining': 'Pozostałe znaki: {{count}}',
  'chat.limit_reached': 'Osiągnięto maksymalną długość wiadomości',
  'chat.scroll_to_bottom': 'Przewiń na dół',
  'setup.invite_share_desc_html':
    'Połącz bezprzewodowo wiele urządzeń,<br>aby stworzyć potężny system audio.<br>Użyj 6-cyfrowego kodu zaproszenia, aby się połączyć.',
  'setup.play_together_desc_html':
    'Kiedy host odtwarza materiał,<br>wszystkie połączone urządzenia grają synchronicznie.<br>Naciśnij „Sync”, aby zsynchronizować dźwięk.',
  'setup.spatial_audio_desc_html':
    'Ustaw rolę dla każdego urządzenia.<br>Odtwarzaj lewy i prawy dźwięk osobno<br>i poczuj głęboki bas dzięki subwooferowi.',
  'setup.advanced_audio_desc_html':
    'Synchronizuj ustawienia z hostem<br>i zastosuj w całym systemie pogłos, korektor,<br>efekty wirtualne i wiele więcej.',
  'youtube.enter_link_desc_html': 'Prywatnych wideo i playlist nie można odtwarzać.',

  // ─── System Audio Sharing ─────────────────────────────────────
  'system_audio.button': 'Dźwięk systemowy',
  'system_audio.button_preparing': 'Przygotowywanie udostępniania…',
  'system_audio.host_tab_only_tip': 'Tylko z karty, w której utworzono pokój',
  'system_audio.sharing': 'Udostępnianie dźwięku systemowego',
  'system_audio.receiving': 'Odbieranie dźwięku systemowego',
  'system_audio.owner_active': '{{name}} udostępnia dźwięk systemowy',
  'system_audio.host_active': 'Host udostępnia dźwięk systemowy',
  'system_audio.owner_preparing': '{{name}} przygotowuje udostępnianie dźwięku systemowego',
  'system_audio.pro_preparing': 'Przygotowywanie udostępniania dźwięku systemowego',
  'system_audio.pro_releasing':
    'Poprzednie udostępnianie jeszcze się kończy\nSpróbuj ponownie za chwilę',
  'system_audio.pro_publish_failed': 'Nie udało się rozpocząć udostępniania dźwięku systemowego',
  'system_audio.connection_unstable':
    'Połączenie z dźwiękiem systemowym użytkownika {{name}} jest niestabilne\nTrwa próba przywrócenia',
  'system_audio.capture_denied': 'Udostępnianie dźwięku zostało anulowane',
  'system_audio.no_audio_track':
    'Dźwięk nie był włączony w oknie udostępniania\nWłącz go i spróbuj ponownie',
  'system_audio.no_audio_window':
    'Nie udało się pobrać dźwięku z tego okna\nWybierz kartę przeglądarki lub cały ekran',
  'system_audio.stop': 'Zatrzymaj udostępnianie',
  'system_audio.stop_compact': 'Stop',
  'system_audio.started':
    'Dźwięk systemowy może mieć niewielkie opóźnienie\nJak najbardziej ścisz ten komputer',
  'system_audio.stopped': 'Udostępnianie dźwięku systemowego zakończone\nWznawianie playlisty',
  'system_audio.ended': 'Udostępnianie dźwięku systemowego zakończone',
  'system_audio.host_channel_locked':
    'Nie można zmienić ról głośników podczas udostępniania dźwięku systemowego',
  'system_audio.effects_guest_only':
    'Dźwięk systemowy aktywny\nEfekty działają tylko na urządzeniach uczestników',
  'system_audio.volume_guest_only':
    'Dźwięk systemowy aktywny\nGłośność w aplikacji działa tylko na urządzeniach uczestników',
  'system_audio.desktop_only':
    'Dostępne tylko na komputerze w przeglądarce opartej na Chromium (Chrome, Edge itp.)',
  'system_audio.desktop_only_tip':
    'Dostępne tylko na komputerze w przeglądarce opartej na Chromium',
  'system_audio.receive_failed':
    'Nie udało się odebrać dźwięku systemowego\nPoproś hosta o ponowne uruchomienie udostępniania',
  'system_audio.listener_unreached':
    'Niektóre urządzenia nie odbierają dźwięku systemowego\nZatrzymaj udostępnianie i uruchom je ponownie',
  'system_audio.remote_receive_limit':
    'Odbiór dźwięku systemowego został automatycznie zakończony po 2 godzinach\nDołącz ponownie do pokoju, aby kontynuować słuchanie',
  'system_audio.device_limit':
    'Limit urządzeń podczas udostępniania dźwięku systemowego: {{count}}\nTo urządzenie jest wliczone',
  'system_audio.device_limit_stopped':
    'Udostępnianie dźwięku systemowego zatrzymano\nLiczba połączonych urządzeń przekracza limit {{count}}',
  'system_audio.duration_limit_stopped': 'Udostępnianie zakończono automatycznie\npo 2 godzinach',
  'system_audio.duration_limit_soon': 'Udostępnianie zakończy się automatycznie\nza 5 minut',
  'system_audio.connection_lost_stopped':
    'Utracono połączenie, udostępnianie dźwięku systemowego zakończone\nAby kontynuować, uruchom udostępnianie ponownie',
  'system_audio.owner_only_stopped':
    'Udostępnianie dźwięku systemowego zakończone\nTylko właściciel pokoju może go udostępniać',

  // ─── Legal ────────────────────────────────────────────────────────
  'legal.title': 'Informacje o usłudze',
  'legal.content_html':
    '<strong>Polityka prywatności</strong><br><span data-legal-standard-storage>W tej samej sieci większość treści pokoju jest przesyłana bezpośrednio między urządzeniami. Serwer sygnalizacyjny tylko przez krótki czas przetwarza dane potrzebne do obsługi pokoju, uwierzytelniania i ponownego łączenia; część danych związanych z połączeniami zdalnymi lub dużymi pokojami przechodzi przez Cloudflare. Pliki udostępniane zdalnie są przechowywane maksymalnie przez 24 godziny w prywatnej przestrzeni Cloudflare; tylko uczestnicy pokoju otrzymują tymczasowy dostęp do pobierania. MUSIXQUARE uzyskuje dostęp do danych, analizuje je lub przechowuje wyłącznie w celu świadczenia, obsługi i zabezpieczania usługi.</span><span data-legal-pro-storage>Pokoje PRO przechowują w Cloudflare stan pokoju, uczestników, playlisty, odtwarzania i przesyłanych plików potrzebny do działania. Oryginalne pliki z playlisty pozostają w prywatnej przestrzeni Cloudflare; tylko uczestnicy pokoju mogą je pobierać za pomocą adresów URL o krótkim okresie ważności. Pliki są usuwane, gdy administrator pokoju usuwa je z playlisty albo operator usuwa dane pokoju. MUSIXQUARE uzyskuje dostęp do danych, analizuje je lub przechowuje wyłącznie w celu świadczenia, obsługi i zabezpieczania usługi.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Dowiedz się więcej</a><br><br><strong>Informacja o prawach autorskich</strong><br>Treści udostępniane za pośrednictwem MUSIXQUARE należą do odpowiednich podmiotów praw. Udostępnianie dźwięku systemowego i plików jest przeznaczone do użytku osobistego. Użytkownicy odpowiadają za nieuprawnione rozpowszechnianie lub publiczne przesyłanie treści chronionych prawem autorskim. Udostępnianie treści z YouTube korzysta z oficjalnego sposobu odtwarzania, a liczba wyświetleń i obsługa praw podlegają zasadom tej usługi oraz ustawieniom podmiotów praw. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Dowiedz się więcej</a><br><br><strong>Wyłączenie odpowiedzialności</strong><br>MUSIXQUARE jest udostępniany bezpłatnie. Niektóre funkcje korzystają z usług zewnętrznych, takich jak YouTube lub Cloudflare, dlatego ich zmiana lub niedostępność może spowodować tymczasowe ograniczenia. Jakość synchronizacji dźwięku w czasie rzeczywistym i zdalnego udostępniania może znacznie się różnić zależnie od sieci, zasad przeglądarki i wydajności urządzenia. Poza siecią Wi-Fi mogą obowiązywać opłaty za transmisję danych komórkowych. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Dowiedz się więcej</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">O nas</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Stan usługi</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Historia</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Design</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Tłumaczenie</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default pl;

export const pluralMessages = {
  'playlist.selected_count': {
    one: 'Wybrano {{count}}',
    few: 'Wybrano {{count}}',
    many: 'Wybrano {{count}}',
  },
  'playlist.slot_tracks': {
    one: '{{count}} materiał',
    few: '{{count}} materiały',
    many: '{{count}} materiałów',
  },
  'playlist.move_title': {
    one: 'Przenieś {{count}} materiał',
    few: 'Przenieś {{count}} materiały',
    many: 'Przenieś {{count}} materiałów',
  },
  'connect.administrator_list': {
    one: 'Administrator: {{count}}',
    few: 'Administratorzy: {{count}}',
    many: 'Administratorzy: {{count}}',
  },
  'connect.device_list': {
    one: '{{count}} połączone urządzenie',
    few: '{{count}} połączone urządzenia',
    many: '{{count}} połączonych urządzeń',
  },
  'demo.session_body_connected': {
    one: 'Obecnie połączone jest {{count}} urządzenie.\nPrzypisz rolę do tego urządzenia.',
    few: 'Obecnie połączone są {{count}} urządzenia.\nPrzypisz rolę do każdego urządzenia.',
    many: 'Obecnie połączonych jest {{count}} urządzeń.\nPrzypisz rolę do każdego urządzenia.',
  },
  'chat.cmd_slowmode_on': {
    one: 'Tryb spowolniony: wiadomości można wysyłać co {{sec}} sekundę',
    few: 'Tryb spowolniony: wiadomości można wysyłać co {{sec}} sekundy',
    many: 'Tryb spowolniony: wiadomości można wysyłać co {{sec}} sekund',
  },
  'chat.cmd_slowmode_wait': {
    one: 'Poczekaj {{sec}} sekundę przed wysłaniem kolejnej wiadomości',
    few: 'Poczekaj {{sec}} sekundy przed wysłaniem kolejnej wiadomości',
    many: 'Poczekaj {{sec}} sekund przed wysłaniem kolejnej wiadomości',
  },
  'chat.tracks_added': {
    one: '{{name}}: dodano {{count}} materiał',
    few: '{{name}}: dodano {{count}} materiały',
    many: '{{name}}: dodano {{count}} materiałów',
  },
  'chat.tracks_added_named': {
    one: '{{name}}: dodano {{count}} materiał, w tym {{title}}',
    few: '{{name}}: dodano {{count}} materiały, w tym {{title}}',
    many: '{{name}}: dodano {{count}} materiałów, w tym {{title}}',
  },
  'chat.peers_connected': {
    one: 'Dołączyła {{count}} osoba',
    few: 'Dołączyły {{count}} osoby',
    many: 'Dołączyło {{count}} osób',
  },
  'chat.peers_disconnected': {
    one: 'Wyszła {{count}} osoba',
    few: 'Wyszły {{count}} osoby',
    many: 'Wyszło {{count}} osób',
  },
  'toast.devices_disconnected': {
    one: 'Rozłączono {{count}} urządzenie',
    few: 'Rozłączono {{count}} urządzenia',
    many: 'Rozłączono {{count}} urządzeń',
  },
  'toast.added_tracks': {
    one: 'Dodano {{count}} materiał',
    few: 'Dodano {{count}} materiały',
    many: 'Dodano {{count}} materiałów',
  },
  'toast.deleted_tracks': {
    one: 'Usunięto {{count}} materiał',
    few: 'Usunięto {{count}} materiały',
    many: 'Usunięto {{count}} materiałów',
  },
  'toast.copied_tracks': {
    one: 'Skopiowano {{count}} materiał',
    few: 'Skopiowano {{count}} materiały',
    many: 'Skopiowano {{count}} materiałów',
  },
  'toast.moved_tracks': {
    one: 'Przeniesiono {{count}} materiał',
    few: 'Przeniesiono {{count}} materiały',
    many: 'Przeniesiono {{count}} materiałów',
  },
  'toast.unsupported_files_excluded': {
    one: 'Pominięto {{count}} nieobsługiwany plik',
    few: 'Pominięto {{count}} nieobsługiwane pliki',
    many: 'Pominięto {{count}} nieobsługiwanych plików',
  },
  'dialog.file_drop.message': {
    one: 'Dodać {{count}} plik?',
    few: 'Dodać {{count}} pliki?',
    many: 'Dodać {{count}} plików?',
  },
  'dialog.file_drop.unsupported_notice': {
    one: '{{count}} nieobsługiwany plik nie zostanie dodany.',
    few: '{{count}} nieobsługiwane pliki nie zostaną dodane.',
    many: '{{count}} nieobsługiwanych plików nie zostanie dodanych.',
  },
  'dialog.return_home_uploads': {
    one: 'Przesyłanie {{count}} materiału zostanie anulowane.',
    few: 'Przesyłanie {{count}} materiałów zostanie anulowane.',
    many: 'Przesyłanie {{count}} materiałów zostanie anulowane.',
  },
  'pro.join_rate_limited': {
    one: 'Zbyt wiele prób dołączenia\nSpróbuj ponownie za {{count}} minutę',
    few: 'Zbyt wiele prób dołączenia\nSpróbuj ponownie za {{count}} minuty',
    many: 'Zbyt wiele prób dołączenia\nSpróbuj ponownie za {{count}} minut',
  },
  'dialog.room_password_rate_limited': {
    one: 'Zbyt wiele razy wpisano nieprawidłowe hasło\nSpróbuj ponownie za {{count}} minutę',
    few: 'Zbyt wiele razy wpisano nieprawidłowe hasło\nSpróbuj ponownie za {{count}} minuty',
    many: 'Zbyt wiele razy wpisano nieprawidłowe hasło\nSpróbuj ponownie za {{count}} minut',
  },
} satisfies LocalePluralMessages;
