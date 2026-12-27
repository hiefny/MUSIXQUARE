/**
 * MUSIXQUARE — Bulgarian Translations
 *
 * Must cover every key defined in ko.ts.
 * TypeScript enforces completeness via Record<I18nKey, string>.
 */

import type { I18nKey } from './ko.ts';

const bg: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Превърни телефоните, таблетите и компютрите в една синхронизирана безжична аудиосистема. Възпроизвеждай заедно музика, съдържание от YouTube и системен звук направо в браузъра. Не е необходима инсталация.',
  'app.start_failed': 'Приложението не може да се стартира',
  'app.start_failed_hint': 'Провери интернет връзката си и опитай отново.',
  'app.javascript_title': 'Включи JavaScript',
  'app.javascript_required':
    'MUSIXQUARE изисква JavaScript. Включи JavaScript от настройките на браузъра и опитай отново.',

  // ─── Common ──────────────────────────────────────────────────────
  'common.ok': 'OK',
  'common.cancel': 'Отказ',
  'common.delete': 'Изтриване',
  'common.close': 'Затваряне',
  'common.skip_to_content': 'Напред към съдържанието',
  'common.skip_to_chat': 'Напред към чата',
  'common.skip_to_settings': 'Напред към настройките',
  'common.reset': 'Нулиране',
  'common.clear_input': 'Изчистване на полето',
  'common.refresh': 'Опресняване',
  'common.retry': 'Нов опит',
  'common.later': 'По-късно',
  'common.next': 'Напред',
  'common.start': 'Старт',
  'common.info': 'Информация',
  'common.stay': 'Оставане',
  'common.leave': 'Напускане',
  'common.stop': 'Спиране',
  'common.pause': 'Пауза',
  'setup.carousel_pause': 'Пауза на автоматичната смяна на слайдовете',
  'setup.carousel_dot_aria': 'Слайд {{current}} от {{total}}',
  'common.message': 'Съобщение',
  'common.mix': 'Микс',
  'common.wait': 'Изчакай...',
  'common.guest': 'Гост',
  'common.help': 'Помощ',
  'common.increase': 'Увеличаване',
  'common.decrease': 'Намаляване',
  'common.done': 'Готово',
  'common.sync': 'Синхронизиране',
  'common.on': 'Вкл.',
  'common.off': 'Изкл.',

  'screensaver.back': 'Обратно към MUSIXQUARE',
  'screensaver.turn_on': 'Пусни скрийнсейвъра',
  'screensaver.name': 'Скрийнсейвър',

  // ─── Account ─────────────────────────────────────────────────────
  'account.login_title': 'Вход',
  'account.login_cancelled': 'Входът бе отменен',
  'account.login_failed': 'Входът не бе успешен\nОпитай отново',
  'account.login_popup_blocked':
    'Браузърът блокира прозореца за вход\nРазреши изскачащите прозорци и опитай отново',
  'account.session_ended': 'Входът ти изтече\nВлез отново',
  'account.welcome_back': 'Радваме се да те видим отново\n{{name}}',
  'account.login_message':
    'Влез с Google, за да използваш един и същ псевдоним във всички стаи. Можеш да продължиш и без вход.',
  'account.login_message_nickname': 'Влез с Google, за да промениш псевдонима си.',
  'account.google_continue': 'Продължаване с Google',
  'account.terms': 'Условия',
  'account.privacy': 'Поверителност',
  'account.unavailable': 'Входът временно не е достъпен. Можеш да продължиш без него.',
  'account.still_unavailable': 'Входът все още не е достъпен\nОпитай отново по-късно',
  'account.account_title': 'Профил',
  'account.stats_sessions_label': 'Посетени стаи',
  'account.stats_listening_label': 'Време на слушане',
  'account.stats_tracks_label': 'Възпроизведена медия',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} сек',
  'account.stats_minutes_value': '{{minutes}} мин',
  'account.stats_hours_minutes_value': '{{hours}} ч {{minutes}} мин',
  'account.change_nickname': 'Промяна на псевдонима',
  'account.logout': 'Изход',
  'account.delete_account': 'Изтриване на профила',
  'account.nickname_title': 'Задаване на псевдоним',
  'account.nickname_message': 'Избери псевдонима, който ще използваш в MUSIXQUARE.',
  'account.nickname_placeholder': 'Псевдоним',
  'account.nickname_hint': 'Използвай до 12 знака',
  'account.nickname_required': 'Въведи псевдоним',
  'account.nickname_whitespace': 'Псевдонимът не може да съдържа интервали или невидими знаци',
  'account.nickname_taken': 'Този псевдоним вече се използва',
  'account.nickname_saved': 'Псевдонимът е променен на {{name}}',
  'account.action_failed': 'Профилът не бе актуализиран\nОпитай отново',
  'account.logout_failed': 'Излизането не бе успешно\nОпитай отново',
  'account.delete_confirm_title': 'Да изтрием ли профила ти?',
  'account.delete_confirm_message':
    'Псевдонимът, сесиите за вход, статистиката за слушане и свързаните с профила разрешения за стаи ще бъдат изтрити. Ако притежаваш PRO стая, тя веднага ще се затвори за всички и няма да можеш да я отвориш отново самостоятелно. Споделеното в дадена стая съдържание се пази според правилата на тази стая.',
  'account.deleting': 'Профилът ти се изтрива',
  'account.delete_pending':
    'Профилът ти се изтрива\nРазрешенията за PRO се премахват по сигурен начин и изтриването ще завърши автоматично',
  'account.deleted': 'Профилът ти е изтрит',
  'account.delete_failed':
    'Не бе потвърдено дали профилът ти е изтрит\nОтвори отново прозореца на профила след малко, за да провериш',
  'common.previous': 'Предишен слайд',
  'common.next_desc': 'Следващ слайд',
  'common.volume_percent': 'Сила на звука: {{val}}%',
  'common.youtube_device_volume':
    'Регулирай звука на YouTube с бутоните за сила на звука на устройството',
  'common.muted': 'Без звук',
  'common.original': 'Оригинал',
  'common.left': 'Ляво',
  'common.right': 'Дясно',
  'common.woofer': 'Уфер',
  'common.revoke': 'Отнемане',
  'common.system': 'Система',
  'common.unknown': 'Неизвестно',
  'common.youtube_video': 'Видеоклип в YouTube',
  'common.peer': 'Участник',

  // ─── Navigation ──────────────────────────────────────────────────
  'nav.home': 'Начало',
  'nav.home_new_chat': 'Начало, нови съобщения в чата',
  'nav.playlist': 'Плейлист',
  'nav.settings': 'Настройки',
  'nav.help': 'Помощ',
  'nav.connect': 'Свързване',
  'nav.main_menu': 'Основно меню',
  'nav.playlist_compact': 'Плейлист',
  'nav.connect_compact': 'Свързване',
  'nav.settings_compact': 'Настройки',
  'nav.go_home': 'Към началото',

  // ─── Player ──────────────────────────────────────────────────────
  'player.no_media': 'Няма възпроизвеждана медия',
  'player.select_file_hint': 'Избери файл или провери плейлиста',
  'player.wait_for_media_hint': 'Пуснатата медия ще звучи синхронно',
  'player.visualizer': 'Визуализация на звука',
  'player.seek': 'Позиция на възпроизвеждане',
  'player.seek_unavailable_system_audio': 'Не можеш да превърташ, докато се споделя системен звук',
  'player.live': 'На живо',
  'player.go_live': 'Към предаването на живо',
  'player.volume': 'Сила на звука',
  'player.toggle_mute': 'Без звук',
  'player.fullscreen': 'Цял екран',
  'player.prev_track': 'Предишна песен',
  'player.next_track': 'Следваща песен',
  'player.play_aria': 'Пускане',
  'player.repeat_off_aria': 'Без повторение',
  'player.repeat_all_aria': 'Повторение на всички песни',
  'player.repeat_one_aria': 'Повторение на текущата песен',
  'player.syncing_aria': 'Синхронизиране',
  'player.playback_control_required_tip':
    'Необходимо разрешение за управление на възпроизвеждането',
  'player.media_management_required_tip': 'Необходимо разрешение за управление на медията',
  'player.not_ready_tip': 'Все още не е готово',
  'player.track_unplayable_tip': 'Тази песен не може да се възпроизведе',
  'player.volume_locked_tip':
    'Изключи синхронизирането на настройките, за да промениш само това устройство',
  'player.playback_control_checking_tip':
    'Проверка на разрешението за управление на възпроизвеждането',
  'player.media_management_checking_tip': 'Проверка на разрешението за управление на медията',
  'player.admin_permission_checking_tip': 'Проверка на администраторските права',
  'player.shuffle_mode': 'Разбъркване',
  'player.sync_compact': 'Синхрон.',
  'player.sync_aria': 'Синхронизиране',
  'player.syncing_compact': 'Синхр…',
  'player.play_media': 'Пускане на медия',
  'player.play_media_compact': 'Медия',
  'player.play_media_action': 'Пускане на медия',
  'player.add_media': 'Добавяне на медия',
  'player.play_start': 'Добавяне към плейлиста',
  'player.select_media': 'Избери медия за възпроизвеждане',
  'player.play_together': 'Синхронно възпроизвеждане',
  'player.play_speakers': 'Използване като тонколона',
  'player.auto_sync_label': 'Автоматично (ms)',
  'player.manual_sync_label': 'Ръчна синхронизация (ms)',
  'player.manual_sync_hint':
    'Натисни +, ако звукът на това устройство закъснява, или -, ако избързва',

  // ─── Playlist ────────────────────────────────────────────────────
  'playlist.jump_to_current': 'Към текущата песен',
  'playlist.item_tracks_aria': 'Песни в {{title}}',
  'playlist.reorder_handle': 'Преместване на {{title}}, позиция {{position}}',
  'playlist.move_up': 'Преместване нагоре',
  'playlist.move_down': 'Преместване надолу',
  'playlist.reorder_position': '{{title}}, позиция {{position}} от {{total}}',
  'playlist.reorder_lifted':
    'Взето. {{title}}, позиция {{position}} от {{total}}. Премести със стрелките или с бутоните „Преместване нагоре“ и „Преместване надолу“, после натисни дръжката отново, за да оставиш.',
  'playlist.reorder_dropped': 'Оставено. {{title}}, позиция {{position}} от {{total}}',
  'playlist.reorder_cancelled':
    'Преместването е отменено. {{title}}, позиция {{position}} от {{total}}',
  'playlist.reorder_failed': 'Преместването на песента е неуспешно',
  'playlist.repeat_all': 'Повторението на всички песни е включено',
  'playlist.repeat_one': 'Повторението на текущата песен е включено',
  'playlist.repeat_off': 'Повторението е изключено',
  'playlist.shuffle_on': 'Разбъркването е включено',
  'playlist.shuffle_off': 'Разбъркването е изключено',
  'playlist.empty_hint': 'Все още няма медия',
  'playlist.loading_info': 'Зареждане на информацията за песента...',
  'playlist.sub_load_failed':
    'Информацията за видеоклипа не бе заредена. Натисни, за да опиташ отново',
  'playlist.select_track': 'Избиране на {{title}}',
  'playlist.select_mode_hint': 'Избиране на тази песен и влизане в режим на избор',
  'playlist.deselect_all': 'Отмяна на целия избор',
  'playlist.select_all': 'Избиране на всички',
  'playlist.selected_count': 'Избрани: {{count}}',
  'playlist.slots_title': 'Няколко плейлиста',
  'playlist.slots_subtitle':
    'Можеш да използваш няколко плейлиста, за да превключваш бързо между подборки от песни.',
  'playlist.slot_tracks': 'Песни: {{count}}',
  'playlist.move_title': 'Преместване на песни ({{count}})',
  'playlist.copy_action': 'Копиране',
  'playlist.move_action': 'Преместване',
  'playlist.video_fallback': 'Зареждане...',
  'playlist.track_fallback': 'Песен {{idx}}',
  'playlist.video_number': 'Видеоклип {{idx}}',
  'playlist.deferred_load_hint': 'Пусни, за да заредиш целия списък с песни',
  'playlist.host_answer_pending':
    'Изчаква се отговор от устройството на хоста\nЗаявката ти може да се изпълни по-късно',
  'playlist.queue_full': 'Плейлистът е пълен',
  'playlist.mutation_retry': 'Плейлистът се промени\nОпитай отново',
  'transfer.host_busy': 'Хостът обработва друг файл\nОпитай отново след малко',

  // ─── Role ────────────────────────────────────────────────────────
  'role.center_placement': 'Постави устройството в центъра',
  'role.left_placement': 'Постави устройството отляво',
  'role.right_placement': 'Постави устройството отдясно',
  'role.subwoofer_placement': 'Постави устройството там, където басът се разпространява добре',

  // ─── Settings ────────────────────────────────────────────────────
  'settings.theme': 'Тема',
  'settings.ui_sounds': 'Звуци на интерфейса',
  'settings.sync_settings': 'Синхронизиране на настройките',
  'settings.sync_settings_desc':
    'Устройствата, на които тази опция е включена, синхронизират силата на звука и звуковите ефекти.',
  'settings.audio_locked_desc':
    'Изключи синхронизирането на настройките, за да промениш само това устройство.',
  'settings.audio_lock_checking_desc': 'Проверяваме администраторските права.',
  'settings.virtual_effects_title': 'Виртуални ефекти',
  'settings.virtual_effects_desc':
    'Прилага синтезирани ефекти към звука. Възможно е силно изкривяване.',
  'settings.virtual_effect_bass': 'Бас',
  'settings.virtual_effect_treble': 'Високи',
  'settings.virtual_effect_surround': 'Съраунд',
  'settings.language_desc': 'Избери език или използвай системния език.',
  'settings.theme_desc': 'Избери светла или тъмна тема.',
  'player.visualizer_mode_hint': 'Избери как да се визуализира звукът.',
  'player.visualizer_help':
    'Натисни визуализацията на звука в началото, за да превключиш между кръгова форма и спектър.',
  'settings.ui_sounds_desc':
    'Включи или изключи звуците за известия, присъединяване, напускане и докосване.',
  'settings.reverb_desc': 'Регулирай реверберацията и резонанса на звука.',
  'settings.eq_desc': 'Регулирай тембъра на звука. Използвай заедно с контрола на силата на звука.',
  'settings.surround_desc': 'Увеличи разделението за по-обгръщащ звук.',
  'settings.bass_desc': 'Синтезирай ниски честоти за по-силен ефект.',
  'settings.exciter_desc': 'Генерирай ултрависоки честоти за по-голяма яснота.',
  'settings.role_center_desc': 'Това устройство е централна тонколона.\nПостави го в центъра.',
  'settings.role_left_desc': 'Това устройство е лява тонколона.\nПостави го отляво.',
  'settings.role_right_desc': 'Това устройство е дясна тонколона.\nПостави го отдясно.',
  'settings.role_subwoofer_desc':
    'Това устройство е субуфер.\nПостави го там, където басът се разпространява добре.',
  'settings.dark': 'Тъмна',
  'settings.light': 'Светла',
  'player.visualizer_circular': 'Кръгова',
  'player.visualizer_spectrum': 'Спектър',
  'settings.language': 'Език · Language',
  'settings.language_select': 'Избиране',
  'settings.language_system': 'Системен',
  'settings.language_dialog_title': 'Избор на език',
  'settings.help_translate': 'Помогни с превода',
  'settings.language_select_aria': 'Отваряне на списъка с езици',
  'settings.language_manual_aria': 'Ръчно избиране на език',
  'settings.language_system_aria': 'Използване на системния език',
  'settings.advanced_audio': 'Разширени звукови настройки',
  'settings.spatial_audio': 'Пространствен звук',
  'settings.reverb_title': 'Реверберация',
  'settings.rvb_studio': 'Студио',
  'settings.rvb_arena': 'Арена',
  'settings.rvb_advanced': 'Разширено',
  'settings.rvb_off': 'Изкл.',
  'settings.reverb_mix': 'Смесване на реверберацията',
  'settings.reverb_decay': 'Затихване на реверберацията',
  'settings.reverb_predelay': 'Предварително закъснение на реверберацията',
  'settings.reverb_lowcut': 'Високочестотен филтър на реверберацията',
  'settings.reverb_highcut': 'Нискочестотен филтър на реверберацията',
  'settings.decay_time': 'Време на затихване',
  'settings.predelay': 'Предварително закъснение',
  'settings.eq_title': 'Еквалайзер',
  'settings.eq_band_aria': 'Еквалайзер {{freq}}',
  'settings.eq_bright': 'Ясен',
  'settings.eq_warm': 'Топъл',
  'settings.eq_advanced': 'Разширено',
  'settings.eq_off': 'Изкл.',
  'settings.lowpass': 'Нискочестотен филтър',
  'settings.highpass': 'Високочестотен филтър',
  'settings.surround_title': 'Виртуален съраунд',
  'settings.bass_title': 'Виртуален бас',
  'settings.exciter_title': 'Виртуални високи честоти',
  'settings.subwoofer_adjust': 'Гранична честота на субуфера',
  'settings.subwoofer_cutoff': 'Гранична честота на субуфера',
  'settings.default_0pct': 'По подразбиране 0%',
  'settings.default_01s': 'По подразбиране 0,1 s',
  'settings.default_20khz': 'По подразбиране 20,0 kHz',
  'settings.default_20hz': 'По подразбиране 20 Hz',
  'settings.default_120hz': 'По подразбиране 120 Hz',
  'settings.default_5s': 'По подразбиране 5,0 s',
  'settings.invite_code': 'Код за покана',
  'settings.leave_session': 'Напускане на стаята',
  'connect.rename_reserved': 'Този псевдоним е запазен',
  'connect.rename_profanity': 'Открити са неподходящи думи',
  'settings.invite_share': 'Покана и споделяне',
  'settings.subtab.general': 'Общи',
  'settings.subtab.audio': 'Звук',
  'settings.subtab.connect': 'Свързване',
  'settings.subtab.help': 'Помощ',

  // ─── Connect ───────────────────────────────────────────────────
  'connect.qr_title': 'Покана чрез QR код или връзка',
  'connect.invite_qr_aria': 'QR код за покана',
  'connect.device_list': 'Свързани устройства: {{count}}',
  'connect.administrator_list': 'Администратори: {{count}}',
  'connect.room_owner_role': 'Собственик на стаята',
  'connect.administrator_role': 'Администратор',
  'connect.administrator_offline': 'Офлайн',
  'connect.administrator_settings_aria': 'Редактиране на администраторските права на {{name}}',
  'connect.administrator_revoke_aria': 'Отнемане на администраторските права на {{name}}',
  'connect.administrator_grant_aria': 'Предоставяне на администраторски права на {{name}}',
  'connect.kick_member_aria': 'Премахване на {{name}}',
  'connect.kick_device_aria': 'Премахване на {{name}}',
  'connect.administrator_revoke_title': 'Да бъдат ли отнети администраторските права на {{name}}?',
  'connect.administrator_revoke_message': 'Това няма да го премахне от стаята.',
  'connect.permissions_title': 'Разрешения на {{name}}',
  'connect.permission_media_add': 'Управление на медията',
  'connect.permission_playback_control': 'Управление на възпроизвеждането',
  'connect.permission_members_kick': 'Премахване на участници',
  'connect.permission_chat_notice': 'Публикуване на известия в чата',
  'connect.permission_inherited': 'По подразбиране',
  'connect.kick_member_message': 'Да се премахнат ли всички устройства, свързани като {{name}}?',
  'connect.device_toggle': 'Свързани устройства на {{name}}',
  'connect.device_label': 'Устройство с платформа {{platform}} ({{code}})',
  'connect.device_label_other': 'Друго устройство ({{code}})',
  'connect.current_device': 'Текущо устройство',
  'connect.no_session': 'Първо създай стая',
  'connect.generating_qr': 'Генериране на QR код...',
  'connect.qr_load_failed': 'QR кодът не можа да се зареди',
  'connect.kick_title': 'Премахване на устройство',
  'connect.kick_member_title': 'Премахване на участник',
  'connect.kick_message': 'Да премахнем ли {{name}} от стаята?',
  'connect.kick_yes': 'Премахване',
  'connect.kick_no': 'Не',
  'connect.kicked_title': 'Премахване от стаята',
  'connect.kicked_message': 'Хостът или администратор те премахна от тази стая.',
  'connect.copy_invite_link': 'Копирай поканата',
  'connect.link_copied': 'Връзката за покана е копирана',
  'connect.code_copied': 'Кодът за покана е копиран',
  'connect.room_password_title': 'Парола за стаята',
  'connect.room_password_on': 'Паролата е приложена',
  'connect.room_password_show': 'Показване на паролата',
  'connect.room_password_hide': 'Скриване на паролата',
  'connect.room_password_copied': 'Паролата за стаята е копирана',
  'connect.room_password_invalid': 'Въведи 8 цифри',
  'connect.room_password_disabled': 'Участниците вече не се нуждаят от паролата за стаята',
  'connect.room_password_apply_pending': 'Новата парола ще се приложи, щом връзката се възстанови',
  'connect.change_not_saved': 'Настройките на стаята се промениха, затова нищо не беше запазено',
  'connect.pin_enabled_removed_message':
    'Хостът зададе парола за стаята. Въведи я, за да влезеш пак.',
  'connect.pin_changed_removed_message':
    'Хостът смени паролата за стаята. Въведи новата парола, за да влезеш пак.',
  'connect.signaling_healthy': 'Сървърът на стаята е онлайн',
  'connect.signaling_expired': 'Връзката със стаята приключи',
  'connect.signaling_expired_detail':
    'Времето за повторно свързване с тази стая изтече.\nТекущото възпроизвеждане продължава. При повторно присъединяване връзката с текущата стая ще бъде прекъсната и възпроизвеждането ще спре.',
  'connect.signaling_rejoin': 'Присъедини се отново',
  'connect.signaling_recovering': 'Повторно свързване…',
  'connect.signaling_failed': 'Връзката със сървъра е неуспешна',
  'connect.signaling_recover_action': 'Свържи отново',
  'connect.signaling_recovery_wait': 'Сървърът на стаята се проверява отново.',
  'connect.signaling_reconnecting':
    'Повторно свързване със сървъра на стаята · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Връзката със сървъра на стаята е възстановена.',
  'connect.signaling_exhausted':
    'Сървърът на стаята не отговаря.\nНови участници не могат да се свържат.',
  'connect.signaling_exhausted_device':
    'Това устройство няма връзка със сървъра на стаята.\nПровери интернет връзката си.',
  'connect.signaling_retry': 'Нов опит',
  'connect.signaling_restart': 'Рестартиране на стаята',
  'connect.signaling_new_room': 'Създаване на нова стая',

  // ─── Setup ───────────────────────────────────────────────────────
  'setup.host_button': 'Създаване на стая',
  'setup.guest_button': 'Присъединяване към стая',
  'setup.demo_button': 'Кратка обиколка',
  'demo.prompt_title': 'Изпробвай MUSIXQUARE',
  'demo.prompt_message': 'Здравей! Искаш ли кратка обиколка на функциите?',
  'demo.prompt_cta': 'Начало на обиколката',
  'demo.prompt_later': 'По-късно',
  'demo.try_later_toast': 'Можеш да я стартираш по всяко време от раздела „Помощ“',
  'demo.track_info': 'Информация за песента',
  'demo.exit': 'Край на обиколката',
  'demo.credit': 'Демонстрационна песен',
  'demo.role_title': 'Задай роля на това устройство',
  'demo.effects_title': 'Изпробвай ефектите',
  'demo.reverb': 'Реверберация',
  'demo.bass_boost': 'Повече бас',
  'demo.treble_boost': 'Повече високи',
  'demo.surround': 'Съраунд',
  'demo.role_bass_short': 'Бас',
  'demo.role_center_short': 'Център',
  'demo.step_nav_label': 'Стъпки на обиколката',
  'demo.step_connect': '1. Свързване',
  'demo.step_role': '2. Роля',
  'demo.step_effects': '3. Ефекти',
  'demo.step_finish': '4. Край',
  'demo.session_title': 'Твоята стая: {{code}}',
  'demo.session_subtitle': 'Можеш да поканиш друго устройство по всяко време.',
  'demo.session_body_connected':
    'Свързани устройства в момента: {{count}}.\nЗадай роля на всяко устройство.',
  'demo.session_body_alone':
    'В момента е свързано само това устройство.\nПокани друго устройство сега.',
  'demo.effects_step_title': 'Създай своя първокласен звук.',
  'demo.effects_step_subtitle':
    'Можеш да настройваш прецизно тези разширени акустични параметри по всяко време от „Настройки“.',
  'demo.finish_step_title': 'Всичко е готово!',
  'demo.finish_step_subtitle': 'Започни веднага със съвместното възпроизвеждане.',
  'demo.track_list_label': 'Списък с демонстрационни песни',
  'demo.host_only_exit': 'Само хостът може да натисне това',
  'demo.host_only_tip': 'Само за хоста',
  'demo.host_ended': 'Хостът приключи обиколката',
  'demo.external_playback_stopped':
    'Обиколката спря текущото възпроизвеждане от YouTube или на системен звук',
  'setup.how_to_connect': 'Как се свързва',
  'setup.set_role': 'Задай роля на това устройство',
  'setup.what_sound': 'Какво да възпроизвежда това устройство?',
  'setup.change_later': 'Можеш да промениш това по всяко време в „Настройки“.',
  'setup.welcome_title': 'Здравей',
  'setup.join_session_subtitle': 'На път си да се присъединиш към стая {{code}}.',
  'setup.select_role': 'Избери роля',
  'setup.select_role_alt': 'Избери роля',
  'setup.greeting': 'Здравей!',
  'setup.hello_select_role': 'Създай стая или се присъедини към съществуваща.',
  'setup.enter_code': 'Въведи 6-цифрения код за покана',
  'setup.enter_host_code': 'Въведи кода за покана',
  'setup.enter_host_code_alt': 'Сканирай QR кода или въведи кода.',
  'setup.scan_qr': 'Сканиране на QR код',
  'setup.camera_permission_denied':
    'Достъпът до камерата е отказан\nРазреши го в настройките на браузъра или въведи кода',
  'setup.camera_not_found': 'Не е открита подходяща камера\nВъведи кода',
  'setup.camera_unavailable': 'Камерата не може да се стартира\nВъведи кода',
  'setup.camera_stream_stalled':
    'Визуализацията от камерата не се стартира\nОтвори в браузър или въведи кода',
  'setup.connect_devices': 'Свържи останалите си устройства, за да започнеш.',
  'setup.enter_code_connect': 'Код за покана',
  'setup.last_step': 'Да започваме!',
  'setup.joining': 'Влизане...',
  'setup.six_digit_enter': 'Въведи 6-цифреното число',

  // ─── Help ────────────────────────────────────────────────────────
  'help.need_help': 'Нужна ти е помощ?',
  'help.install_app': 'Инсталиране на уеб приложението',
  'help.local_recommended': 'Препоръчва се локална мрежа',
  'help.connect_all_wifi': 'Връзките в една и съща мрежа са най-надеждни',
  'help.local_file': 'Избор на локален файл',
  'help.load_local': 'Локален файл',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'В режим YouTube настройките за роля и звуковите ефекти не са достъпни.',
  'help.media_synced_detail':
    'Избраната медия се възпроизвежда едновременно на всички свързани устройства.',
  'help.wifi_hotspot': 'Мобилна точка за достъп също може да свърже всички в една мрежа',

  // ─── Chat ────────────────────────────────────────────────────────
  'chat.title': 'Чат',
  'chat.open': 'Отваряне на чата',
  'chat.open_unread': 'Отваряне на чата, непрочетени съобщения: {{count}}',
  'chat.placeholder': 'Съобщение или „/“ за команди...',
  'chat.input_label': 'Съобщение в чата',
  'chat.send': 'Изпращане на съобщение',
  'chat.start': 'Изпрати съобщение!',

  // ─── Chat Commands ──────────────────────────────────────────────
  'chat.muted_placeholder': 'Достъпът ти до чата е ограничен',
  'chat.cmd_frozen': 'Чатът е замразен',
  'chat.cmd_unfrozen': 'Чатът е размразен',
  'chat.cmd_frozen_blocked': 'В момента чатът е замразен',
  'chat.cmd_muted': '{{name}} вече не може да изпраща съобщения в чата',
  'chat.cmd_unmuted': '{{name}} отново може да изпраща съобщения в чата',
  'chat.cmd_clear': 'Чатът е изчистен',
  'chat.cmd_filter_on': 'Филтърът за нецензурни думи е включен',
  'chat.cmd_filter_off': 'Филтърът за нецензурни думи е изключен',
  'chat.cmd_slowmode_on': 'Бавен режим: интервал от {{sec}} сек между съобщенията',
  'chat.cmd_slowmode_off': 'Бавният режим е изключен',
  'chat.cmd_slowmode_wait': 'Изчакай {{sec}} сек преди изпращане',
  'chat.cmd_notice_prefix': 'Известие',
  'chat.cmd_notice_off': 'Известието е премахнато за всички',
  'chat.notice_close_title': 'Скриване на известието',
  'chat.notice_close_message':
    'Ако го премахнеш за всички, известието ще изчезне и от екраните на другите.',
  'chat.notice_close_here': 'Само на моя екран',
  'chat.notice_close_everyone': 'Премахване за всички',
  'chat.system_sender': 'СИСТЕМА',
  'chat.bot_unavailable': 'BOT е достъпен само в PRO стаи',
  'chat.bot_processing': 'BOT обработва заявката...',
  'chat.bot_busy': 'Изпрати го отново, след като текущата заявка приключи',
  'chat.bot_completed': 'Заявката към BOT е изпълнена',
  'chat.bot_failed': 'BOT не успя да изпълни заявката',
  'chat.bot_no_results': 'Не е намерена подходяща песен. Напиши и заглавието, и изпълнителя',
  'chat.bot_not_run':
    'Не изпълних заявката. Опитай например с "добави две джаз песни" или "пусни следващата песен"',
  'chat.bot_remove_by_number':
    'За да изтриеш само някои песни, посочи номерата им, например "remove track 3"',
  'chat.bot_clear_hint': 'За да изтриеш всички, напиши "clear the playlist"',
  'chat.bot_track_missing': 'В плейлиста няма песен с този номер',
  'chat.bot_playlist_missing': 'Този плейлист не е наличен',
  'chat.bot_cleared': 'Плейлистът е изчистен. Изтрити песни: {{count}}',
  'chat.bot_list_empty': 'Плейлистът вече е празен',
  'chat.bot_playing': 'Пускам възпроизвеждането',
  'chat.bot_playing_track': 'Пускам песен {{number}}',
  'chat.bot_paused': 'Възпроизвеждането е на пауза',
  'chat.bot_next': 'Преминавам към следващата песен',
  'chat.bot_added_tracks': 'Песни, добавени от BOT: {{count}}',
  'chat.bot_added_and_playing': 'Песни, добавени от BOT: {{count}}. Възпроизвеждането започна',
  'chat.bot_rate_limited':
    'Лимитът за заявки към BOT е достигнат. Изчакай {{duration}} и опитай отново',
  'chat.decode_skip_system_message':
    'Тази песен не може да се възпроизведе. Преминава се към следващата песен.',
  'chat.large_track_playback_system_message':
    'Тази песен е много голяма, затова може да има забавяния при използването ѝ.',
  'chat.large_local_track_system_message':
    'Файлът на тази песен е много голям и може да не се възпроизведе на някои устройства.',
  'chat.device_track_unavailable_system_message':
    'Това устройство не може да възпроизведе текущата песен.',
  'chat.system_audio_started_system_message':
    'Споделянето на системен звук започна. Другите устройства го възпроизвеждат с леко закъснение. За да избегнеш ехо, намали максимално звука на компютъра, който споделя.',
  'chat.system_audio_stopped_system_message':
    'Споделянето на системен звук приключи. Увеличи отново звука на компютъра, който споделяше, за да работи пак като тонколона.',
  'chat.remote_upload_limited_system_message':
    'Лимитът за качване на файлове е достигнат\nОтдалечените участници ще могат да слушат, след като хостът изчака най-много един час и опита отново',
  'chat.remote_storage_quota_system_message':
    'Лимитът за отдалечено споделяне е достигнат.\nОтдалечените участници ще могат да слушат, след като хостът изчака най-много един час и опита отново.',
  'chat.remote_upload_failed_system_message':
    'Качването на отдалечения файл е неуспешно\nОтдалечените участници ще могат да слушат, след като хостът го пусне отново',
  'chat.remote_file_too_large_system_message': 'Файлът е над 200 MB и не може да бъде получен',
  'chat.host_background_system_message': 'Хостът е във фонов режим. Стаята може да е нестабилна',
  'chat.host_unresponsive_system_message':
    'Устройството на хоста не отговаря. Стаята може да е нестабилна',
  'chat.host_back_system_message': 'Хостът се върна',
  'chat.network_lost_system_message':
    'Това устройство е без интернет. Провери интернет връзката си',
  'chat.network_back_system_message': 'Връзката с хоста е възстановена',
  'chat.missed_while_disconnected':
    'Съобщенията, изпратени докато връзката ти беше прекъсната, не могат да се покажат',
  'chat.pinned_close': 'Скриване на известието',
  'chat.cmd_whisper_from': 'Лично съобщение от {{name}}',
  'chat.cmd_whisper_to': 'Лично съобщение до {{name}}',
  'chat.preview_whisper_from': 'Лично от {{name}}',
  'chat.preview_whisper_to': 'Лично до {{name}}',
  'chat.cmd_target_not_found': 'Участникът не е намерен: {{target}}',
  'chat.cmd_no_permission': 'Нямаш необходимото разрешение',
  'chat.not_applied': 'Това, което току-що изпрати, не стигна до стаята\nОпитай отново след малко',
  'chat.whisper_not_delivered':
    'Връзката на другия участник е прекъсната, затова личното съобщение не беше доставено',
  'chat.cmd_self_refused': 'Не можеш да използваш тази команда върху себе си',
  'chat.cmd_kick_protected': 'Хостът и администраторите не могат да бъдат премахнати',
  'chat.cmd_kick_protected_pro':
    'Собственикът на стаята и администраторите не могат да бъдат премахнати',
  'chat.cmd_nick_changed': 'Псевдонимът е променен на {{name}}',
  'chat.cmd_already_op': '{{name}} вече е администратор',
  'chat.cmd_not_op': '{{name}} не е администратор',
  'chat.cmd_op_granted': '{{name}} стана администратор',
  'chat.cmd_op_revoked': '{{name}} вече не е администратор',
  'chat.cmd_op_pro':
    'В PRO стаите собственикът на стаята определя администраторите от раздела „Свързване“',
  'chat.cmd_help_title': 'Налични команди',
  'chat.cmd_help_target_hint':
    '* За [участник] въведи номера или псевдонима от /users (например #1)',
  'chat.cmd_unknown': 'Неизвестна команда: /{{cmd}}',
  'chat.cmd_usage': 'Употреба: {{usage}}',
  'chat.cmd_users_title': 'Свързани участници',
  'chat.cmd_users_me': 'аз',

  // ─── Command usage & description (i18n) ────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [заявка]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 секунди]',
  'chat.cmd_u_w': '/w [участник] [съобщение]',
  'chat.cmd_u_whisper': '/whisper [участник] [съобщение]',
  'chat.cmd_u_notice': '/notice [съобщение | off]',
  'chat.cmd_u_nick': '/nick [ново име]',
  'chat.cmd_u_kick': '/kick [участник]',
  'chat.cmd_u_op': '/op [участник]',
  'chat.cmd_u_deop': '/deop [участник]',
  'chat.cmd_u_mute': '/mute [участник]',
  'chat.cmd_u_unmute': '/unmute [участник]',
  'chat.cmd_d_help': 'Списък с команди',
  'chat.cmd_list_aria': 'Списък с команди',
  'chat.cmd_d_users': 'Преглед на свързаните участници',
  'chat.cmd_d_bot': 'Заявка към AI за управление на плейлиста',
  'chat.cmd_d_clear': 'Изчистване на историята на чата за всички',
  'chat.cmd_d_screensaver': 'Отваряне на скрийнсейвъра',
  'chat.cmd_d_filter': 'Филтър за нецензурни думи',
  'chat.cmd_d_freeze': 'Замразяване на чата',
  'chat.cmd_d_slowmode': 'Бавен режим (0\u00a0=\u00a0изкл.)',
  'chat.cmd_d_w': 'Лично съобщение',
  'chat.cmd_d_notice': 'Известие',
  'chat.cmd_d_nick': 'Промяна на псевдонима (изисква вход)',
  'chat.cmd_d_kick': 'Премахване на участник',
  'chat.cmd_d_op': 'Предоставяне на администраторски права',
  'chat.cmd_d_deop': 'Отнемане на администраторски права',
  'chat.cmd_d_mute': 'Ограничаване на чата за участник',
  'chat.cmd_d_unmute': 'Възстановяване на чата за участник',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Системна диагностична информация',
  'chat.debug_copied':
    'Диагностичната информация е копирана\nАко откриеш грешка, изпрати я на разработчика',
  'chat.seek_to': 'Превъртане до {{time}}',
  'chat.seek_past_end': 'Песента е по-кратка от {{time}}',
  'chat.copied': 'Съобщението е копирано',
  'chat.copy_hint': 'Натисни Enter, за да копираш това съобщение',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Въведи връзка към YouTube',
  'youtube.enter_source': 'Връзка към YouTube или дума за търсене',
  'youtube.enter_link_prompt': 'Въведи връзка към YouTube или дума за търсене',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Съвместно гледане на YouTube',
  'youtube.ready': 'YouTube е готов!\nНатисни „Пускане“',
  'youtube.thumbnail': 'Миниатюра за преглед в YouTube',
  'youtube.load_fail': 'YouTube не бе зареден\nПровери интернет връзката си',
  'youtube.video_unavailable': 'Видеоклипът не е достъпен; преминава се към следващата песен',
  'youtube.device_unavailable': 'Това устройство не може да възпроизведе това видео',
  'youtube.device_unavailable_next':
    'Това устройство не може да възпроизведе това видео\nОпитай със следващата песен',
  'youtube.video_unplayable': 'Това видео не може да се възпроизведе',
  'youtube.load_timeout': 'Времето за зареждане от YouTube изтече\nОпитай отново',
  'youtube.invalid_link': 'Невалидна връзка към YouTube',
  'youtube.effects_disabled':
    'Съвместно гледане на YouTube\nРазширените звукови ефекти са изключени',
  'youtube.enter_link_placeholder': 'Въведи връзка към видеоклип или плейлист',
  'youtube.enter_source_toast': 'Въведи връзка към YouTube или дума за търсене',
  'youtube.fetching_info': 'Зареждане на информацията за видеоклипа...',
  'youtube.fetch_failed': 'Информацията за видеоклипа не бе заредена',
  'youtube.link_refused':
    'Тази връзка не може да се добави\nМоже да е частна, изтрита или недостъпна извън YouTube',
  'youtube.playlist_too_long': 'Плейлистът е твърде дълъг\nМоже да съдържа до 5 000 видеоклипа',
  'youtube.playlist_name_unknown': 'Името на плейлиста е неизвестно, но може да се добави',
  'youtube.playlist_refused_video_added': 'Плейлистът не бе зареден, добавя се само този видеоклип',
  'youtube.enter_link_toast': 'Въведи връзка към YouTube',
  'youtube.tap_to_play': 'ДОКОСНИ ЗА ПУСКАНЕ',
  'youtube.added_to_playlist': 'Добавено към плейлиста',
  'youtube.search_button': 'Търсене',
  'youtube.search_prompt': 'Натисни Enter или „Търсене“, за да намериш видеоклипове',
  'youtube.search_prompt_long': 'Натисни Enter или „Търсене“, за да търсиш с първите 120 знака',
  'youtube.searching': 'Търсене в YouTube...',
  'youtube.search_no_results': 'Няма намерени видеоклипове',
  'youtube.search_failed': 'Търсенето в YouTube не бе успешно\nОпитай след малко',
  'youtube.search_limited':
    'Търсенето не е достъпно в момента\nПостави връзка към YouTube, за да я добавиш',
  'youtube.search_selected': 'Избраният видеоклип е готов за добавяне',
  'youtube.search_results': 'Резултати от търсенето в YouTube',
  'youtube.live_sync_warning': 'Предаванията на живо се синхронизират трудно с висока точност',

  // ─── Network ─────────────────────────────────────────────────────
  'network.disconnected': 'Връзката е прекъсната',
  'network.cant_join': 'Стаята не бе намерена.\nПровери мрежата си.',
  'network.session_full': 'Стаята е пълна',
  'network.session_full_detail':
    'Към тази стая вече са свързани 100 устройства: максималният разрешен брой заедно с хоста.',
  'network.op_granted': 'Предоставени са администраторски права',
  'network.op_revoked': 'Администраторските права са отнети',
  'network.op_ended_by_login': 'След вход {{name}} вече няма администраторски права',

  // ─── Toast (dynamic) ────────────────────────────────────────────
  'toast.screensaver_youtube':
    'Скрийнсейвърът не е достъпен по време на възпроизвеждане от YouTube',
  'toast.device_disconnected': '{{name}} прекъсна връзката',
  'toast.devices_disconnected': 'Устройства с прекъсната връзка: {{count}}',
  'toast.device_conn_error': 'Грешка във връзката с {{name}}',
  'toast.device_kicked': '{{name}} е премахнат',
  'toast.physical_device_kicked': '{{name}} е премахнато',
  'toast.already_left_room': '{{name}} вече не е в стаята',
  'toast.administrator_already_revoked': 'Администраторските права вече са отнети',
  'toast.remote_decode_device_wait':
    'Едно устройство не успя да възпроизведе песента\nВъзпроизвеждането продължава за останалите',
  'toast.added_tracks': 'Добавени песни: {{count}}',
  'toast.tracks_left_out_full': 'Недобавени, защото плейлистът е пълен: {{count}}',
  'toast.deleted_tracks': 'Изтрити песни: {{count}}',
  'toast.copied_tracks': 'Копирани песни: {{count}}',
  'toast.moved_tracks': 'Преместени песни: {{count}}',
  'toast.preparing': 'Подготовка: {{name}}',
  'toast.file_save_error': 'Грешка при записването на файла: {{name}}',
  'toast.preparing_next': 'Подготовка на следващата песен... ({{name}})',
  'toast.file_read_error': 'Грешка при четенето на файла: {{name}}',
  'toast.host_ended_connection': 'Хостът прекрати връзката',
  'toast.host_background_blocked':
    'Устройството на хоста е във фонов режим\nЩе можеш да управляваш, щом хостът отвори приложението',
  'toast.host_demo_blocked': 'Хостът показва обиколката\nОпитай отново, след като приключи',
  'toast.host_unresponsive_chat': 'Съобщението не бе изпратено\nУстройството на хоста не отговаря',
  'toast.host_unresponsive_blocked': 'Заявката не бе изпратена\nУстройството на хоста не отговаря',
  'toast.host_audio_stopped':
    'Звукът на устройството на хоста е спрян\nВъзпроизвеждането ще започне, щом хостът включи звука',
  'toast.offline_chat': 'Съобщението не бе изпратено\nПровери интернет връзката си',
  'toast.offline_blocked': 'Заявката не бе изпратена\nПровери интернет връзката си',
  'toast.announcement_available': 'Ново известие\nПровери панела за чат',

  // ─── Toast (static) ─────────────────────────────────────────────
  'toast.copy_failed': 'Копирането е неуспешно',
  'toast.email_copied': 'Имейл адресът е копиран!',
  'toast.settings_sync_enabled': 'Синхронизирането на настройките е включено',
  'toast.settings_sync_admin_required':
    'Синхронизирането на настройките е включено\nСамо за това устройство: изключи го в Настройки',
  'toast.language_load_failed': 'Езикът не бе зареден\nПровери интернет връзката си',
  'toast.virtual_bass_on': 'Виртуалният бас е включен',
  'toast.virtual_bass_off': 'Виртуалният бас е изключен',
  'toast.virtual_treble_on': 'Виртуалните високи честоти са включени',
  'toast.virtual_treble_off': 'Виртуалните високи честоти са изключени',
  'toast.virtual_surround_on': 'Виртуалният съраунд е включен',
  'toast.virtual_surround_off': 'Виртуалният съраунд е изключен',
  'toast.virtual_effects_off': 'Всички виртуални ефекти са изключени',
  'toast.media_management_required': 'Необходимо е разрешение за управление на медията',
  'toast.playback_control_required': 'Необходимо е разрешение за управление на възпроизвеждането',
  'toast.member_management_required': 'Необходимо е разрешение за премахване на участници',
  'toast.chat_notice_required': 'Необходимо е разрешение за публикуване на известия в чата',
  'toast.room_owner_required': 'Само собственикът на стаята може да промени това',
  'toast.media_management_checking':
    'Проверяваме разрешението за управление на медията\nОпитай отново след малко',
  'toast.playback_control_checking':
    'Проверяваме разрешението за управление на възпроизвеждането\nОпитай отново след малко',
  'toast.member_management_checking':
    'Проверяваме разрешението за премахване на участници\nОпитай отново след малко',
  'toast.chat_notice_checking':
    'Проверяваме разрешението за публикуване на известия в чата\nОпитай отново след малко',
  'toast.admin_permission_checking':
    'Проверяваме администраторските права\nОпитай отново след малко',
  'toast.room_owner_checking':
    'Проверяваме правата на собственика на стаята\nОпитай отново след малко',
  'toast.host_checking': 'Проверяваме правата на хоста\nОпитай отново след малко',
  'toast.system_audio_owner_required':
    'Само хостът може да споделя системен звук\nИзползвай раздела, в който е отворена стаята',
  'toast.host_setting_required': 'Само хостът може да промени тази настройка',
  'toast.no_tracks': 'Няма песни за възпроизвеждане',
  'toast.add_media_to_play': 'Добави медия',
  'toast.no_invite_code': 'Все още няма код за покана',
  'toast.cant_select_file': 'Файлът не може да бъде избран',
  'toast.unsupported_files_excluded': 'Пропуснати неподдържани файлове: {{count}}',
  'toast.oversized_files_excluded': 'Пропуснати файлове над 200 MB: {{count}}',
  'toast.no_supported_audio_files':
    'Няма поддържани аудиофайлове за добавяне\nИзбери файл като mp3, m4a или wav',
  'toast.folders_not_added': 'Папките не могат да се добавят\nИзбери файловете в папката',
  'dialog.large_room_file.title': 'Споделяне на файлове в голяма стая',
  'dialog.large_room_file.message':
    'В една и съща мрежа има повече от 8 устройства на участници, затова файловете се изпращат през интернет сървър. Това може да отнеме повече време.\n\nДа продължим ли?',
  'dialog.continue': 'Продължаване',
  'toast.sync_reset': 'Ръчната синхронизация е върната на 0',
  'toast.stop_sent': 'Заявката за спиране е изпратена',
  'toast.hprecision_sync': 'Подготовка на звука…',
  'toast.file_ready': 'Файлът е готов!\nНатисни „Пускане“',
  'toast.file_ready_too_large_for_some':
    'Файлът е готов!\nНякои участници не могат да го получат, защото е над 200 MB',
  'toast.many_local_participants':
    'В същата мрежа има повече от 8 устройства на участници\nОт следващия файл нататък файловете може да стигат до тях по-бавно',
  'toast.sync_not_in_system_audio': 'Синхронизирането не е достъпно при споделяне на системен звук',
  'toast.sync_not_ready': 'Все още не е готово\nОпитай след малко',
  'toast.sync_no_media': 'Няма медия за синхронизиране\nПърво избери какво да се възпроизведе',
  'toast.track_unplayable_here':
    'Това устройство не може да възпроизведе текущата песен\nПрисъедини се отново към стаята, за да опиташ пак',
  'toast.host_ad': 'Изглежда, че хостът гледа реклама',
  'toast.yt_sync_start': 'Синхронизиране...',
  'toast.yt_rendezvous_start': 'Синхронизиране с хоста...',
  'toast.yt_rendezvous_done': 'Синхронизирането завърши',
  'toast.yt_rendezvous_host_paused': 'Хостът е на пауза; синхронизирана е само позицията',
  'toast.yt_rendezvous_no_data':
    'Все още няма данни за възпроизвеждането от хоста\nОпитай след малко',
  'toast.yt_rendezvous_timeout': 'Синхронизирането е неуспешно\nОпитай отново след малко',
  'toast.yt_manual_sync_prompt':
    'Току-що бе направен опит за автоматичен синхрон\nАко все още усещаш закъснение, настрой стойността сега',
  'toast.playlist_ended': 'Последният медиен елемент приключи',
  'toast.connection_closing': 'Връзката е прекъсната; настройката не е синхронизирана',
  'toast.host_changed_setting': 'Силата на звука или звуковите ефекти в стаята са променени',
  'toast.session_mismatch': 'Прехвърлянето на файла ще се повтори',

  // ─── Transfer ────────────────────────────────────────────────────
  'transfer.demo_loading': 'Зареждане на демонстрационната песен от сървъра...',
  'transfer.demo_loaded': 'Демонстрационната песен е готова',
  'transfer.demo_load_fail': 'Обиколката не бе заредена\nОпитай след малко',
  'transfer.demo_loading_short': 'Зареждане на демонстрационната песен...',
  'transfer.file_requesting': 'Заявяване на файла...',
  'transfer.file_sending': 'Изпращане на файла…',
  'transfer.file_wait': 'Изчакване на файла...\nМоля, изчакай',
  // Remote file sharing (R2-backed transfer)
  'share.remote.uploading': 'Качване на файла...',
  'share.remote.upload_ready': 'Отдалеченото споделяне е готово',
  'share.remote.waiting': 'Изчакване на отдалечения файл...',
  'share.remote.downloading': 'Изтегляне на отдалечения файл...',
  'share.remote.upload_failed': 'Отдалеченото споделяне на файла е неуспешно: {{msg}}',
  'share.remote.retry_message':
    'Отдалечените участници не чуват тази песен. Да се опита ли отново?',
  'share.remote.timeout': 'Времето за отдалечено споделяне на файла изтече',
  'share.remote.too_large': 'Файлът е твърде голям (максимум 200 MB)',
  'share.remote.network_error': 'Мрежова грешка при отдалеченото споделяне',
  'share.remote.download_network_error':
    'Мрежова грешка при изтеглянето на файла\nПрисъедини се отново към стаята, за да опиташ пак',
  'share.remote.rate_limited':
    'Твърде много качвания за отдалечено споделяне\nОпитай отново след малко',
  'share.remote.upload_limited':
    'Лимитът за качване на файлове е достигнат\nИзчакай най-много един час и опитай отново',
  'share.remote.quota_reached':
    'Хранилището за отдалечено споделяне е пълно\nИзчакай най-много един час и опитай отново',
  'share.remote.expired':
    'Връзката към отдалечения файл е изтекла\nПрисъедини се отново към стаята, за да опиташ пак',
  'share.remote.unavailable': 'Отдалеченото споделяне е неуспешно\nОпитай отново след малко',
  'transfer.preload_fail': 'Песента не бе заредена\nПрехвърлянето на файла ще се повтори',
  'transfer.download_finishing': 'Завършване на изтеглянето...',
  'transfer.preparing_next': 'Подготовка на следващата песен...',
  'transfer.preparation_delayed': 'Подготовката се забавя...\nФайлът се заявява отново от хоста',
  'transfer.receiving': 'Получаване...',
  'transfer.check_conn_type': 'Проверка на връзката...',
  'transfer.preload_pending': 'Изчакване на предварителното зареждане: {{name}}',
  'transfer.preparing_name': 'Подготовка: {{name}}',
  'transfer.recovery_failed':
    'Изтеглянето на файла е неуспешно\nПрисъедини се отново към стаята, за да опиташ пак',
  'transfer.source_unreadable':
    'Файлът за участниците не може да се прочете\nДобави песента отново',

  // ─── Error ───────────────────────────────────────────────────────
  'error.https_required': 'Необходим е HTTPS: работи само през защитена връзка',
  'error.browser_update': 'Актуализирай браузъра си до скорошна версия.',
  'error.load_failed': 'Зареждането е неуспешно: {{msg}}',
  'error.track_unplayable': 'Тази песен не може да се възпроизведе',
  'error.long_file_format':
    'Това устройство не може да възпроизвежда дълги файлове в този формат\nФайловете MP3, FLAC, WAV и AAC могат да се възпроизвеждат',
  'error.audio_decode_fail': 'Песента не бе възпроизведена',
  'error.all_tracks_failed': 'В плейлиста няма песни, които могат да се възпроизведат',
  'error.audio_engine_prepare': 'Звуковият модул не може да бъде подготвен',
  'error.session_create_fail': 'Стаята не може да бъде създадена',
  'error.network_generic': 'Възникна мрежова грешка',
  'error.session_handshake_failed':
    'Свързването към стаята не бе завършено. Опресни и двете устройства и опитай отново.',
  'error.host_unreachable':
    'Няма връзка с устройството на хоста\nОпитай с друга мрежа или помоли хоста да отвори приложението',
  'error.host_disconnected': 'Връзката с хоста е прекъсната',
  'error.host_conn_error': 'Възникна грешка при свързването с хоста',
  'error.connect_failed': 'Свързването е неуспешно',
  'error.peer_not_ready': 'Връзката между устройствата още не е готова',
  'error.network_init_failed': 'Инициализирането на мрежата е неуспешно',
  'error.no_host_id': 'Не е намерен идентификатор на хоста',
  'error.peer_unavailable': 'Стаята не бе намерена\nПровери кода отново',
  'error.host_left':
    'Изглежда, че хостът е напуснал стаята\nАко хостът отвори нова стая, влез с новия ѝ код',
  'error.host_away': 'Хостът не е свързан в момента\nОпитай отново след малко',
  'error.network_issue': 'Има проблем с мрежата\nПровери интернет връзката си',
  'error.signal_server_fail': 'Сървърът на стаята е недостъпен\nОпитай отново след малко',
  'error.service_maintenance':
    'В момента се извършва поддръжка на услугата\nОпитай отново след малко',
  'error.server_disconnected': 'Връзката със сървъра е прекъсната',
  'error.session_id_unavailable': 'Идентификаторът на стаята не е достъпен\nОпитай отново',
  'error.webrtc_failed': 'Устройствата не можаха да се свържат\nОпитай с друга мрежа или браузър',
  'error.browser_unsupported':
    'Този браузър не може да установява връзки в реално време\nОпитай с най-новата версия на Chrome или Safari',
  'error.ssl_required': 'Необходима е защитена връзка (HTTPS)',
  'error.room_password_required': 'Тази стая изисква парола.',
  'error.room_password_invalid': 'Паролата за стаята не съвпада.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Добавяне на локални файлове',
  'dialog.file_drop.message': 'Да се добавят ли тези файлове? Брой: {{count}}',
  'dialog.file_drop.unsupported_notice':
    'Неподдържаните файлове няма да бъдат добавени. Брой: {{count}}',
  'dialog.file_drop.folder_notice': 'Папките няма да бъдат добавени.',
  'dialog.return_home_title': 'Напускане на стаята',
  'dialog.return_home_msg': 'Да се върнем ли към началния екран?',
  'dialog.return_home_detail': 'Връзката с текущата стая ще бъде прекъсната.',
  'dialog.return_home_host_detail':
    'Ако излезеш, стаята ще се затвори и връзката на всички ще бъде прекъсната.',
  'dialog.return_home_uploads': 'Качването на песни ще бъде отменено. Брой: {{count}}',
  'dialog.leaving_session': 'Напускане на стаята...',
  'dialog.refreshing_session': 'Опресняване на стаята...',
  'dialog.background_resume_title': 'Приложението за кратко премина във фонов режим',
  'dialog.audio_recovery_title': 'Звукът спря неочаквано',
  'dialog.audio_recovery_message':
    'От това устройство не се чува звук. Натисни бутона по-долу, за да включиш звука отново. Стаята остава свързана.',
  'dialog.audio_recovery_action': 'Включи звука',
  'dialog.background_resume_message':
    'Ако синхронът е нарушен или няма звук, затвори напълно приложението и го отвори отново.',
  'dialog.background_resume_host_message':
    'Ако синхронът е нарушен или няма звук, сложи на пауза и пусни отново.\nАко затвориш приложението, стаята ще се затвори и връзката на всички ще бъде прекъсната.',
  'dialog.background_resume_sync_fallback_message':
    'Ако синхронът е нарушен или няма звук, затвори напълно приложението и го отвори отново.',
  'dialog.got_it': 'Разбрах',
  'dialog.continue_using': 'Продължаване',
  'dialog.leave_session': 'Напускане',
  'dialog.host_unresponsive_title': 'Няма отговор от устройството на хоста',
  'dialog.host_unresponsive_message':
    'Провери дали приложението MUSIXQUARE е отворено на устройството на хоста.\nМожеш да продължиш да чакаш или да напуснеш стаята.',
  'dialog.offline_message':
    'Провери интернет връзката си.\nМожеш да продължиш да чакаш или да напуснеш стаята.',
  'dialog.keep_waiting': 'Изчакване',
  'dialog.keep_open_title': 'Дръж приложението отворено',
  'dialog.keep_open_message':
    'Песните от YouTube може да спрат или синхронът им да се наруши, ако превключиш към друго приложение или екранът изгасне.\nАко устройството на хоста премине във фонов режим, цялата стая може да спре.',
  'dialog.keep_open_message_pro':
    'Песните от YouTube може да спрат или синхронът им да се наруши, ако превключиш към друго приложение или екранът изгасне.',
  'dialog.sw_update_title': 'Актуализация',
  'dialog.sw_update_msg': 'Нова версия е готова\nОпресни, за да актуализираш',
  'dialog.sw_update_apply': 'Приложи',
  'dialog.sw_update_apply_msg': 'Нова версия е готова.\nПрилагането ще презареди страницата.',
  'dialog.sw_update_room_host_msg':
    'Нова версия е готова.\nЗа да я приложиш, трябва да отвориш стаята отново.',
  'dialog.sw_update_room_guest_msg':
    'Нова версия е готова.\nЗа да я приложиш, трябва да влезеш отново в стаята.',
  'dialog.feature_refresh_title': 'Нужно е опресняване',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE се обнови.\nОпресни страницата, за да продължиш да го използваш нормално.',
  'dialog.feature_refresh_offline_msg': 'Има проблем с мрежата.\nПровери интернет връзката си.',
  'dialog.feature_refresh_room_host_note': 'След опресняване трябва да отвориш стаята отново.',
  'dialog.feature_refresh_room_guest_note': 'След опресняване трябва да влезеш отново в стаята.',
  'dialog.reconnect_ask': 'Искаш ли да се свържеш отново?',
  'dialog.host_lost_msg': 'Хостът е напуснал стаята или интернет връзката е прекъснала.',
  'dialog.last_message_unconfirmed': 'Последното ти съобщение може да не е доставено',
  'dialog.reconnect': 'Свържи отново',
  'dialog.go_back': 'Назад',
  'dialog.step_next': 'Напред',
  'dialog.step_back': 'Назад',
  'dialog.room_password_title': 'Въведи паролата за стаята',
  'dialog.room_password_msg': 'За присъединяване към тази стая е необходима парола.',
  'dialog.room_password_retry_msg': 'Паролата не съвпада',
  'dialog.room_password_timeout_msg':
    'Времето за свързване изтече. Въведи паролата отново, за да опиташ пак.',
  'dialog.room_password_placeholder': '8-цифрена парола',
  'dialog.room_password_rate_limited':
    'Въведе грешна парола твърде много пъти\nОпитай отново след {{count}} мин',
  'dialog.room_password_rate_limited_later':
    'Въведе грешна парола твърде много пъти\nОпитай отново след малко',
  'dialog.session_lost_msg':
    'Приложението е заспало или е загубило връзка, затова устройството ти вече не е свързано с останалите. Рестартирай, за да създадеш нова стая.',
  'dialog.session_lost_guest_msg':
    'Приложението е заспало или е загубило връзка, затова устройството ти вече не е свързано с останалите. Рестартирай, за да влезеш отново в тази стая.',
  'dialog.session_lost_btn': 'Рестартиране',

  // ─── PRO Rooms ──────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Избери профил за тази PRO стая',
  'pro.activation_account_message': 'Да регистрираме ли тази стая към профила „{{name}}“?',
  'pro.activation_account_login_message':
    'Влез в профила, към който искаш да регистрираш тази стая.',
  'pro.activation_account_continue': 'Регистриране',
  'pro.activation_account_switch': 'Друг профил',
  'pro.activation_account_unavailable':
    'Не успяхме да потвърдим профила ти. Опитай отново след малко.',
  'pro.claim_retry_title': 'Да опитаме ли отново с PRO връзката?',
  'pro.claim_retry_message':
    'Свързването с интернет бе прекъснато. Връзката, която отвори, се пази сигурно на този екран, така че можеш да опиташ отново.',
  'pro.claim_unavailable_title': 'Тази връзка вече не може да се използва',
  'pro.claim_login_title': 'Първо влез в профила си',
  'pro.claim_login_button': 'Вход',
  'pro.claim_login_message':
    'Влез с профила, който ще притежава тази PRO стая, и довърши задаването на псевдонима му. Докато продължаваш, връзката се пази само в паметта на този раздел.',
  'pro.claim_popup_blocked_message':
    'Браузърът блокира прозореца за вход. Разреши изскачащите прозорци за MUSIXQUARE и опитай отново.',
  'pro.claim_existing_account_title': 'Влез със свързания профил',
  'pro.claim_existing_account_message':
    'Тази връзка е обвързана с профил в MUSIXQUARE, който вече има псевдоним. Избери профила в Google, посочен за тази връзка.',
  'pro.claim_choose_account_button': 'Друг профил',
  'pro.claim_account_capacity_title': 'Към този профил не може да се свърже друга стая',
  'pro.claim_account_capacity_message':
    'Всеки профил може да бъде свързан само с една PRO стая. Отвори връзката отново с друг профил, който няма PRO стая.',
  'pro.claim_account_capacity_contact_message':
    'Всеки профил може да бъде свързан само с една PRO стая. Ако ти трябва помощ, пиши на contact@musixquare.com.',
  'pro.claim_failed_title': 'Заявката не може да бъде изпълнена',
  'pro.claim_failed_message':
    'От съображения за сигурност връзката не бе използвана повторно. Ако ти трябва нова връзка, пиши на contact@musixquare.com.',
  'pro.new_link_message':
    'Връзката е изтекла или вече е използвана. Ако ти трябва нова връзка, пиши на contact@musixquare.com.',
  'pro.not_ready_title': 'Тази PRO стая още не е готова',
  'pro.not_ready_message': 'Собственикът на стаята първо трябва да я активира.',
  'pro.suspended_title': 'Тази PRO стая не е достъпна',
  'pro.suspended_message':
    'Потърси помощ от собственика на стаята. Ако стаята е твоя, пиши на contact@musixquare.com.',
  'pro.suspended_link_message':
    'Тази връзка вече не може да се използва. Ако ти трябва нова връзка, пиши на contact@musixquare.com.',
  'pro.loading': 'Зареждане на PRO стаята...',
  'pro.reconnecting': 'Повторно свързване...',
  'pro.connecting_server': 'Свързване със сървъра...',
  'pro.pin_title': 'Въведи паролата за стаята',
  'pro.pin_message': 'Въведи 8-цифрената парола за тази PRO стая.',
  'pro.pin_retry_message': 'Паролата е неправилна',
  'pro.pin_owner_login': 'Вход като собственик на стаята',
  'pro.pin_owner_login_other_account': 'Този профил не може да влезе без паролата',
  'pro.pin_change_title': 'Промяна на паролата за стаята',
  'pro.pin_change_message': 'Задай нова 8-цифрена парола.',
  'pro.pin_changed': 'Паролата за стаята е променена',
  'pro.pin_enable_title': 'Задаване на парола за стаята',
  'pro.pin_enabled': 'Паролата за стаята е зададена',
  'pro.pin_members_title': 'Какво да стане с текущите участници?',
  'pro.pin_members_keep': 'Всички остават',
  'pro.pin_members_keep_detail':
    'Паролата трябва да въведат само устройствата, които влизат отново или за първи път.',
  'pro.pin_members_reenter': 'Всички влизат отново',
  'pro.pin_members_reenter_detail':
    'Всички трябва да влязат отново, включително другите ти устройства. Препоръчително е, ако искаш да премахнеш непознатите наведнъж.',
  'pro.pin_enabled_removed_title': 'Стаята вече има парола',
  'pro.pin_enabled_removed_message':
    'Собственикът на стаята зададе парола за тази стая. Въведи я, за да влезеш отново.',
  'pro.pin_changed_removed_title': 'Паролата за стаята е сменена',
  'pro.pin_changed_removed_message':
    'Собственикът на стаята смени паролата. Въведи новата парола, за да влезеш отново.',
  'pro.pin_owner_removed_message':
    'От друго твое устройство беше зададена нова парола за стаята, затова и това устройство излезе от стаята. Като собственик на стаята можеш да влезеш отново без парола.',
  'pro.removed_title': 'Премахване от стаята',
  'pro.removed_message': 'Собственикът на стаята или администратор те премахна от тази стая.',
  'pro.device_removed_message':
    'Друго устройство, влязло в профила ти, прекъсна връзката на това устройство със стаята.',
  'pro.owner_only': 'Само собственикът на стаята може да направи това',
  'pro.transfer_done_title': 'Вече си собственик на тази стая',
  'pro.transfer_done_message':
    'Паролата за стаята е изключена, затова всеки с кода за покана може да влезе. Ако е нужно, задай парола за стаята от раздела „Свързване“.',
  'pro.connect_failed': 'Свързването с PRO стаята е неуспешно',
  'pro.maintenance_notice': 'В момента се извършва поддръжка на услугата',
  'pro.track_load_failed': 'Песента не бе заредена',
  'pro.room_full': 'Тази PRO стая е пълна',
  'pro.room_full_detail':
    'Може да има до 100 устройства, включително това на собственика\nЕдно място винаги е запазено за собственика',
  'pro.join_rate_limited': 'Твърде много опити за присъединяване\nОпитай отново след {{count}} мин',
  'pro.join_rate_limited_later': 'Твърде много опити за присъединяване\nОпитай отново след малко',
  'pro.active_tab_title': 'Останала е предишна връзка',
  'pro.active_tab_message':
    'Ако продължиш тук, предишната връзка ще бъде прекъсната. Ще приключат и качванията и споделянето на системен звук там.',
  'pro.active_tab_replaced': 'Тази PRO стая вече е отворена в друг раздел',
  'pro.use_this_tab': 'Продължи тук',
  'pro.upload.retry_unavailable': 'Качването вече не може да бъде завършено. Започни ново качване.',
  'pro.upload.failed_retryable': 'Качването не можа да бъде завършено. Опитай отново.',
  'pro.upload.maintenance':
    'В момента се извършва поддръжка на услугата. Опитай отново след малко.',
  'pro.upload.empty_file': 'Празен файл не може да бъде качен.',
  'pro.upload.file_too_large': 'Лимитът от 200 MB за един файл е надвишен.',
  'pro.upload.quota_exceeded':
    'В тази PRO стая няма достатъчно място. Изтрий няколко песни и опитай отново.',
  'pro.upload.playlist_full': 'Плейлистът е пълен. Изтрий няколко песни и опитай отново.',
  'pro.upload.room_capacity':
    'Тази PRO стая не може да побере повече песни. Изтрий няколко песни и опитай отново.',
  'pro.upload.room_state_limit':
    'Тази PRO стая не може да приеме повече промени в момента. Опитай отново след малко.',
  'pro.upload.pending_limit':
    'В тази PRO стая има твърде много незавършени качвания. Опитай отново след малко.',
  'pro.upload.playlist_switched':
    'Друг плейлист стана активен, преди качването да завърши. Започни ново качване.',
  'pro.upload.permission_required': 'Необходимо е разрешение за управление на медията.',
  'pro.upload.confirming': 'Завършване на качването: {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Качване на песни: {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Някои песни не бяха качени',
  'pro.upload.all_failed_title': 'Качването е неуспешно',
  'pro.upload.batch_failed_message': 'Неуспешно качени песни от заявените {{total}}: {{failed}}.',
  'pro.upload.cancel_file': 'Отмяна на качването на {{name}}',
  'pro.upload.confirming_file': 'Завършване на качването на {{name}}',
  'pro.downloading': 'Зареждане на файла...',
  'pro.playlist_changing': 'Обновяване на плейлиста...',
  'pro.quota_exceeded': 'Тази PRO стая е достигнала лимита си за съхранение от 1 GB',
  'pro.file_too_large': 'Файлът надвишава лимита от 200 MB за един файл',
  'pro.room_state_limit':
    'Тази PRO стая не може да приеме повече промени в момента\nОпитай отново след малко',

  // ─── HTML Blocks (used with data-i18n-html) ────────────────────
  'help.install_app_html':
    'Харесва ти MUSIXQUARE? Можеш да инсталираш услугата като приложение.<ul class="help-list"><li><strong>iOS:</strong> Споделяне → Добавяне към начален екран</li><li><strong>Android:</strong> Меню → Инсталиране на приложението</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Икона за инсталиране в адресната лента</li><li><strong>macOS (Safari):</strong> Споделяне → Добавяне към Dock</li></ul>',
  'help.local_recommended_html':
    'Споделянето на звук е най-стабилно в една и съща мрежа.<ul class="help-list"><li>Отдалечените участници могат да използват същите функции, но всеки файл може да е до 200 MB, а споделянето на системен звук приключва автоматично след 2 часа.</li><li>Отдалечените участници се свързват през интернет, затова според състоянието на мрежата звукът може да закъснява или да не се чува.</li><li>VPN или ограничена мрежа може да направи връзката нестабилна.</li></ul>',
  'setup.how_to_connect_html':
    'За да се свържеш, въведи <strong>6-цифрения код</strong> от хоста.<ul class="help-list"><li><strong>Хост:</strong> „Създаване на стая“ → преглед на кода</li><li><strong>Участник:</strong> „Присъединяване към стая“ → въвеждане на кода</li><li>Могат да се свържат до <strong>100 устройства, включително хостът</strong>.</li></ul>',
  'player.play_speakers_html':
    'Всеки участник избира <strong>роля</strong>.<ul class="help-list"><li><strong>Център:</strong> левият и десният звук заедно (по подразбиране)</li><li><strong>Ляво:</strong> само левият звук</li><li><strong>Дясно:</strong> само десният звук</li><li><strong>Бас:</strong> само ниските звуци</li></ul>Можеш да променяш ролите по всяко време в <strong>Настройки</strong>.',
  'player.play_media_action_html':
    'Хостът или собственикът на стаята и администраторите с право „Управление на медията“ могат да избират медия.<ul class="help-list"><li><strong>Локален файл:</strong> избери музикални файлове от устройството. Синхронизират се прецизно.</li><li><strong>YouTube:</strong> избери видеоклип или плейлист. Разделянето на левия и десния звук и звуковите ефекти не са достъпни.</li><li><strong>Системен звук:</strong> само за хоста или собственика на стаята, в браузър, базиран на Chromium, на компютър. Могат да се свържат до 4 устройства, включително споделящото.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Кодът е въведен, но няма връзка:</strong> провери кода и опитай отново след малко. Фирмени, училищни или VPN мрежи може да ограничават връзката.</li><li><strong>Нестабилна връзка:</strong> локалните участници трябва да се приближат до маршрутизатора, а отдалечените да използват стабилна интернет връзка.</li><li><strong>Няма звук:</strong> увеличи звука на устройството и в приложението. На iPhone изключи и безшумния режим.</li><li><strong>Устройствата не са в синхрон:</strong> натисни „Синхрон.“. Ако някое устройство все още закъснява или избързва, промени стойността му в прозореца, който се отваря.</li><li><strong>Други проблеми:</strong> провери състоянието на мрежата и рестартирай приложението на всички устройства. На <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">страницата за състоянието</a> можеш да видиш дали услугата работи. Ако имаш въпроси, виж <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">ЧЗВ</a> или пиши на имейла в най-долната част на страницата.</li></ul>',
  'chat.peer_connected': '{{name}} се присъедини',
  'chat.peers_connected': 'Присъединили се участници: {{count}}',
  'chat.tracks_added': '{{name}} добави песни: {{count}}',
  'chat.track_added_named': '{{name}} добави 1 песен: {{title}}',
  'chat.tracks_added_named': '{{name}} добави {{title}} и други песни. Общо: {{count}}',
  'chat.peer_disconnected': '{{name}} напусна',
  'chat.peer_renamed': '{{old}} смени псевдонима си на {{name}}',
  'chat.peers_disconnected': 'Напуснали участници: {{count}}',
  'chat.participant_connection_unstable_recovering':
    'Връзката на {{name}} е нестабилна. Извършва се възстановяване.',
  'chat.empty_html': 'Все още няма съобщения.<br>Изпрати първото!',
  'chat.msg_truncated': 'Съобщението е съкратено до {{max}} знака',
  'chat.limit_remaining': 'Оставащи знаци: {{count}}',
  'chat.limit_reached': 'Съобщението достигна максималната дължина',
  'chat.scroll_to_bottom': 'Превъртане до края',
  'setup.invite_share_desc_html':
    'Свържи безжично няколко устройства,<br>за да създадеш мощна аудиосистема.<br>Използвай 6-цифрен код за покана.',
  'setup.play_together_desc_html':
    'Когато хостът пусне медия,<br>всички свързани устройства я възпроизвеждат синхронно.<br>Натисни бутона за синхрон, за да зазвучат едновременно.',
  'setup.spatial_audio_desc_html':
    'Задай роля на всяко устройство.<br>Възпроизведи поотделно левия и десния канал<br>и усети плътния бас от уфера.',
  'setup.advanced_audio_desc_html':
    'Синхронизирай настройките на хоста<br>за реверберация, еквалайзер, виртуални ефекти<br>и още параметри в цялата система.',
  'youtube.enter_link_desc_html':
    'Частните видеоклипове и плейлисти не могат да се възпроизвеждат.',

  // ─── System Audio Sharing ─────────────────────────────────────
  'system_audio.button': 'Системен звук',
  'system_audio.button_preparing': 'Подготовка за споделяне...',
  'system_audio.host_tab_only_tip': 'Само от раздела, в който е отворена стаята',
  'system_audio.sharing': 'Споделяне на системен звук',
  'system_audio.receiving': 'Получаване на системен звук',
  'system_audio.owner_active': '{{name}} споделя системен звук',
  'system_audio.host_active': 'Хостът споделя системен звук',
  'system_audio.owner_preparing': '{{name}} подготвя споделянето на системен звук',
  'system_audio.pro_preparing': 'Подготовка за споделяне на системен звук',
  'system_audio.pro_releasing': 'Предишното ти споделяне още приключва\nОпитай отново след малко',
  'system_audio.pro_publish_failed': 'Споделянето на системен звук не може да се стартира',
  'system_audio.connection_unstable':
    'Връзката за системен звук на {{name}} е нестабилна\nИзвършва се повторно свързване',
  'system_audio.capture_denied': 'Споделянето на звук бе отменено',
  'system_audio.no_audio_track':
    'Звукът не беше включен в прозореца за споделяне\nВключи го и опитай отново',
  'system_audio.no_audio_window':
    'От този прозорец не може да се вземе звук\nИзбери раздел на браузъра или целия екран',
  'system_audio.stop': 'Спиране на споделянето',
  'system_audio.stop_compact': 'Спиране',
  'system_audio.started':
    'Системният звук може да има леко закъснение\nНамали максимално звука на този компютър',
  'system_audio.stopped': 'Споделянето на системен звук приключи\nПлейлистът продължава',
  'system_audio.ended': 'Споделянето на системен звук приключи',
  'system_audio.host_channel_locked':
    'Ролите не могат да се променят при споделяне на системен звук',
  'system_audio.effects_guest_only':
    'Системният звук е активен\nЗвуковите ефекти се прилагат само към устройствата на участниците',
  'system_audio.volume_guest_only':
    'Системният звук е активен\nСилата на звука в приложението важи само за устройствата на участниците',
  'system_audio.desktop_only':
    'Достъпно е само на компютри с браузър, базиран на Chromium (Chrome, Edge и др.)',
  'system_audio.desktop_only_tip': 'Достъпно само на компютри с браузър, базиран на Chromium',
  'system_audio.receive_failed':
    'Системният звук не може да бъде получен\nПомоли хоста да стартира споделянето отново',
  'system_audio.listener_unreached':
    'Някои устройства не получават системния звук\nСпри споделянето и го стартирай отново',
  'system_audio.remote_receive_limit':
    'Получаването на системен звук приключи след 2 часа\nПрисъедини се отново към стаята, за да продължиш да слушаш',
  'system_audio.device_limit':
    'Максимален брой устройства за системен звук: {{count}}\nТова устройство е включено в този брой',
  'system_audio.device_limit_stopped':
    'Споделянето на системен звук спря\nБроят на свързаните устройства надвишава {{count}}',
  'system_audio.duration_limit_stopped':
    'Споделянето на системен звук приключи автоматично\nслед 2 часа',
  'system_audio.duration_limit_soon':
    'Споделянето на системен звук ще приключи автоматично\nслед 5 минути',
  'system_audio.connection_lost_stopped':
    'Връзката прекъсна и споделянето на системен звук приключи\nСтартирай споделянето отново, за да продължиш',
  'system_audio.owner_only_stopped':
    'Споделянето на системен звук приключи\nСамо собственикът на стаята може да го споделя',

  // ─── Legal ────────────────────────────────────────────────────────
  'legal.title': 'Бележки за услугата',
  'legal.content_html':
    '<strong>Политика за поверителност</strong><br><span data-legal-standard-storage>В една и съща мрежа по-голямата част от съдържанието на сесията се предава директно между устройствата. Сървърът за сигнализация обработва само за кратко данните, необходими за работата на стаята, удостоверяването и повторното свързване; част от данните при отдалечени или големи сесии преминават през Cloudflare. Отдалечените файлове се съхраняват до 24 часа в частно хранилище на Cloudflare; само участниците в стаята получават временен достъп за изтегляне. MUSIXQUARE осъществява достъп до данни, анализира ги или ги съхранява единствено с цел предоставяне, експлоатация и защита на услугата.</span><span data-legal-pro-storage>PRO стаите съхраняват в Cloudflare необходимото за работата състояние на сесията, участниците, плейлиста, възпроизвеждането и качванията. Оригиналните файлове от плейлиста остават в частно хранилище на Cloudflare; само участниците в стаята могат да ги изтеглят чрез кратковременни URL адреси. Файловете се изтриват, когато администратор на стаята ги премахне от плейлиста или операторът изтрие данните на стаята. MUSIXQUARE осъществява достъп до данни, анализира ги или ги съхранява единствено с цел предоставяне, експлоатация и защита на услугата.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Научи повече</a><br><br><strong>Известие за авторски права</strong><br>Съдържанието, споделено чрез MUSIXQUARE, принадлежи на съответните носители на права. Споделянето на системен звук и файлове е предназначено за лична употреба. Потребителите носят отговорност за неразрешено разпространение или публично предаване на защитено с авторски права съдържание. Споделянето от YouTube използва официалния начин за възпроизвеждане, а отчитането на гледанията и управлението на правата следват правилата на услугата и настройките на носителите на права. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Научи повече</a><br><br><strong>Отказ от отговорност</strong><br>MUSIXQUARE се предоставя безплатно. Някои функции разчитат на външни услуги като YouTube или Cloudflare, затова при промени или прекъсвания в тези услуги може да възникнат временни ограничения. Качеството на синхронизирането на звук в реално време и отдалеченото споделяне може да се различава значително според мрежата, правилата на браузъра и производителността на устройството. При връзка извън Wi-Fi може да се начислят такси за мобилни данни. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Научи повече</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">За нас</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Състояние</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">История</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Дизайн</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Превод</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default bg;
