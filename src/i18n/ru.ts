/**
 * MUSIXQUARE - Russian Translations
 *
 * Polished premium translations. Aligned with ko.ts keys.
 */

import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const ru: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Превратите телефоны, планшеты и компьютеры в единую синхронизированную беспроводную аудиосистему. Вместе воспроизводите музыку, видео с YouTube и системный звук прямо в браузере, без установки.',
  'app.start_failed': 'Не удалось запустить приложение',
  'app.start_failed_hint': 'Проверьте подключение к интернету и попробуйте ещё раз.',
  'app.javascript_title': 'Включите JavaScript',
  'app.javascript_required':
    'Для работы MUSIXQUARE нужен JavaScript. Включите JavaScript в настройках браузера и повторите попытку.',

  // ─── Common ──────────────────────────────────────────────────────
  'common.ok': 'ОК',
  'common.cancel': 'Отмена',
  'common.delete': 'Удалить',
  'common.close': 'Закрыть',
  'common.skip_to_content': 'Перейти к содержимому',
  'common.skip_to_chat': 'Перейти к чату',
  'common.skip_to_settings': 'Перейти к настройкам',
  'common.reset': 'Сброс',
  'common.clear_input': 'Очистить поле',
  'common.refresh': 'Обновить',
  'common.retry': 'Повторить',
  'common.later': 'Позже',
  'common.next': 'Далее',
  'common.start': 'Начать',
  'common.info': 'Информация',
  'common.stay': 'Остаться',
  'common.leave': 'Выйти',
  'common.stop': 'Стоп',
  'common.pause': 'Пауза',
  'setup.carousel_pause': 'Приостановить автоматическую смену слайдов',
  'setup.carousel_dot_aria': 'Слайд {{current}} из {{total}}',
  'common.message': 'Сообщение',
  'common.mix': 'Микс',
  'common.wait': 'Минутку...',
  'common.guest': 'Участник',
  'common.help': 'Помощь',
  'common.increase': 'Увеличить',
  'common.decrease': 'Уменьшить',
  'common.done': 'Готово',
  'common.sync': 'Синхронизация',
  'common.on': 'Вкл.',
  'common.off': 'Выкл.',

  'screensaver.back': 'Вернуться в MUSIXQUARE',
  'screensaver.turn_on': 'Включить заставку',
  'screensaver.name': 'Заставка',
  'account.login_title': 'Войти',
  'account.login_cancelled': 'Вход отменён',
  'account.login_failed': 'Не удалось войти\nПопробуйте ещё раз',
  'account.login_popup_blocked':
    'Браузер заблокировал окно входа\nРазрешите всплывающие окна и повторите попытку',
  'account.session_ended': 'Срок входа истёк\nВойдите ещё раз',
  'account.welcome_back': 'С возвращением\n{{name}}',
  'account.login_message':
    'Войдите через Google, чтобы сохранить псевдоним во всех комнатах. MUSIXQUARE можно продолжать использовать без входа.',
  'account.login_message_nickname': 'Чтобы изменить псевдоним, войдите через Google.',
  'account.google_continue': 'Войти через Google',
  'account.terms': 'Условия',
  'account.privacy': 'Конфиденциальность',
  'account.unavailable': 'Вход временно недоступен. Вы можете продолжить без аккаунта.',
  'account.still_unavailable': 'Вход пока недоступен\nПовторите попытку позже',
  'account.account_title': 'Аккаунт',
  'account.stats_sessions_label': 'Посещённые сеансы',
  'account.stats_listening_label': 'Время прослушивания',
  'account.stats_tracks_label': 'Воспроизведённые медиа',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} сек',
  'account.stats_minutes_value': '{{minutes}} мин',
  'account.stats_hours_minutes_value': '{{hours}} ч {{minutes}} мин',
  'account.change_nickname': 'Изменить псевдоним',
  'account.logout': 'Выйти',
  'account.delete_account': 'Удалить аккаунт',
  'account.nickname_title': 'Задать псевдоним',
  'account.nickname_message': 'Выберите псевдоним для MUSIXQUARE.',
  'account.nickname_placeholder': 'Псевдоним',
  'account.nickname_hint': 'Не более 12 символов',
  'account.nickname_required': 'Введите псевдоним',
  'account.nickname_whitespace': 'Псевдоним не может содержать пробелы или невидимые символы',
  'account.nickname_taken': 'Этот псевдоним уже занят',
  'account.nickname_saved': 'Псевдоним изменён на {{name}}',
  'account.action_failed': 'Не удалось обновить аккаунт\nПовторите попытку позже',
  'account.logout_failed': 'Не удалось выйти\nПовторите попытку позже',
  'account.delete_confirm_title': 'Удалить аккаунт?',
  'account.delete_confirm_message':
    'Псевдоним, сеансы входа, статистика прослушивания и связанные с аккаунтом права в комнатах будут удалены. Если у вас есть своя PRO-комната, она сразу закроется для всех, и самостоятельно открыть её снова не получится. Для контента, опубликованного в комнате, действует политика хранения этой комнаты.',
  'account.deleting': 'Аккаунт удаляется',
  'account.delete_pending':
    'Аккаунт удаляется\nПрава PRO безопасно отзываются, а удаление завершится автоматически',
  'account.deleted': 'Ваш аккаунт удалён',
  'account.delete_failed':
    'Не удалось проверить, удалён ли аккаунт\nЧуть позже снова откройте окно аккаунта и проверьте',
  'common.previous': 'Предыдущий слайд',
  'common.next_desc': 'Следующий слайд',
  'common.volume_percent': 'Громкость: {{val}}%',
  'common.youtube_device_volume': 'Регулируйте громкость YouTube кнопками громкости на устройстве',
  'common.muted': 'Без звука',
  'common.original': 'Оригинал',
  'common.left': 'Левый',
  'common.right': 'Правый',
  'common.woofer': 'Вуфер',
  'common.revoke': 'Отозвать',
  'common.system': 'Система',
  'common.unknown': 'Неизвестно',
  'common.youtube_video': 'Видео YouTube',
  'common.peer': 'Участник',

  // ─── Navigation ──────────────────────────────────────────────────
  'nav.home': 'Главная',
  'nav.home_new_chat': 'Главная, новые сообщения в чате',
  'nav.playlist': 'Плейлист',
  'nav.settings': 'Настройки',
  'nav.help': 'Помощь',
  'nav.connect': 'Связь',
  'nav.main_menu': 'Главное меню',
  'nav.playlist_compact': 'Плейлист',
  'nav.connect_compact': 'Связь',
  'nav.settings_compact': 'Настройки',
  'nav.go_home': 'Перейти на главную страницу',

  // ─── Player ──────────────────────────────────────────────────────
  'player.no_media': 'Ничего не воспроизводится',
  'player.select_file_hint': 'Выберите файл или откройте плейлист',
  'player.wait_for_media_hint': 'Запущенные медиа играют синхронно',
  'player.visualizer': 'Аудиовизуализатор',
  'player.seek': 'Позиция воспроизведения',
  'player.seek_unavailable_system_audio':
    'Нельзя перематывать во время трансляции системного звука',
  'player.live': 'В эфире',
  'player.go_live': 'Перейти к прямому эфиру',
  'player.volume': 'Громкость',
  'player.toggle_mute': 'Без звука',
  'player.fullscreen': 'Полноэкранный режим',
  'player.prev_track': 'Предыдущий материал',
  'player.next_track': 'Следующий материал',
  'player.play_aria': 'Воспроизвести',
  'player.repeat_off_aria': 'Повтор выключен',
  'player.repeat_all_aria': 'Повтор всех материалов',
  'player.repeat_one_aria': 'Повтор текущего материала',
  'player.syncing_aria': 'Синхронизация',
  'player.playback_control_required_tip': 'Требуется право на управление воспроизведением',
  'player.media_management_required_tip': 'Требуется право на управление медиа',
  'player.not_ready_tip': 'Ещё не готово',
  'player.track_unplayable_tip': 'Этот материал нельзя воспроизвести',
  'player.volume_locked_tip':
    'Отключите синхронизацию настроек, чтобы менять только это устройство',
  'player.playback_control_checking_tip': 'Проверка права на управление воспроизведением',
  'player.media_management_checking_tip': 'Проверка права на управление медиа',
  'player.admin_permission_checking_tip': 'Проверка прав администратора',
  'player.shuffle_mode': 'Перемешивание',
  'player.sync_compact': 'Синхр.',
  'player.sync_aria': 'Синхронизация',
  'player.syncing_compact': 'Синхр.…',
  'player.play_media': 'Воспроизвести материал',
  'player.play_media_compact': 'Медиа',
  'player.play_media_action': 'Воспроизвести материал',
  'player.add_media': 'Добавить материал',
  'player.play_start': 'Добавить в плейлист',
  'player.select_media': 'Выберите материал для воспроизведения',
  'player.play_together': 'Синхронное воспроизведение',
  'player.play_speakers': 'Использовать как динамик',
  'player.auto_sync_label': 'Автосинхронизация (мс)',
  'player.manual_sync_label': 'Ручная синхронизация (мс)',
  'player.manual_sync_hint': 'Нажмите +, если звук этого устройства отстаёт, или -, если опережает',

  // ─── Playlist ────────────────────────────────────────────────────
  'playlist.jump_to_current': 'Перейти к воспроизводимому материалу',
  'playlist.item_tracks_aria': 'Материалы плейлиста {{title}}',
  'playlist.reorder_handle': 'Изменить порядок {{title}}, позиция {{position}}',
  'playlist.move_up': 'Переместить вверх',
  'playlist.move_down': 'Переместить вниз',
  'playlist.reorder_position': '{{title}}, позиция {{position}} из {{total}}',
  'playlist.reorder_lifted':
    'Поднято. {{title}}, позиция {{position}} из {{total}}. Перемещайте стрелками или кнопками «Переместить вверх» и «Переместить вниз», затем нажмите маркер ещё раз, чтобы отпустить.',
  'playlist.reorder_dropped': 'Отпущено. {{title}}, позиция {{position}} из {{total}}',
  'playlist.reorder_cancelled':
    'Изменение порядка отменено. {{title}}, позиция {{position}} из {{total}}',
  'playlist.reorder_failed': 'Не удалось переместить материал',
  'playlist.repeat_all': 'Повтор всех материалов включён',
  'playlist.repeat_one': 'Повтор текущего материала включён',
  'playlist.repeat_off': 'Повтор отключён',
  'playlist.shuffle_on': 'Перемешивание включено',
  'playlist.shuffle_off': 'Перемешивание отключено',
  'playlist.empty_hint': 'Медиа пока нет',
  'playlist.loading_info': 'Загрузка информации о материале...',
  'playlist.sub_load_failed':
    'Не удалось загрузить информацию о видео. Нажмите, чтобы попробовать ещё раз',
  'playlist.select_track': 'Выбрать {{title}}',
  'playlist.select_mode_hint': 'Выбрать этот материал и перейти в режим выбора',
  'playlist.deselect_all': 'Снять выделение',
  'playlist.select_all': 'Выбрать все',
  'playlist.selected_count': 'Выбрано: {{count}}',
  'playlist.slots_title': 'Несколько плейлистов',
  'playlist.slots_subtitle':
    'Вы можете использовать несколько плейлистов, чтобы быстро переключаться между подборками материалов.',
  'playlist.slot_tracks': 'Материалы: {{count}}',
  'playlist.move_title': 'Переместить материалы: {{count}}',
  'playlist.copy_action': 'Копировать',
  'playlist.move_action': 'Переместить',
  'playlist.video_fallback': 'Загрузка...',
  'playlist.track_fallback': 'Материал {{idx}}',
  'playlist.video_number': 'Видео {{idx}}',
  'playlist.deferred_load_hint':
    'Запустите воспроизведение для загрузки информации обо всех материалах',
  'playlist.host_answer_pending': 'Ожидаем ответа устройства хоста\nЗапрос может выполниться позже',
  'playlist.queue_full': 'Плейлист заполнен',
  'playlist.mutation_retry': 'Плейлист изменился\nПовторите попытку',
  'transfer.host_busy': 'Хост обрабатывает другой файл\nПовторите попытку чуть позже',

  // ─── Role ────────────────────────────────────────────────────────
  'role.center_placement': 'Разместите устройство в центре',
  'role.left_placement': 'Разместите устройство слева',
  'role.right_placement': 'Разместите устройство справа',
  'role.subwoofer_placement':
    'Разместите устройство там, где низкие частоты хорошо распространяются',

  // ─── Settings ────────────────────────────────────────────────────
  'settings.theme': 'Тема',
  'settings.ui_sounds': 'Звуки интерфейса',
  'settings.sync_settings': 'Синхронизация настроек',
  'settings.sync_settings_desc':
    'На устройствах, где включена эта настройка, синхронизируются громкость и звуковые эффекты.',
  'settings.audio_locked_desc':
    'Отключите синхронизацию настроек, чтобы менять только это устройство.',
  'settings.audio_lock_checking_desc': 'Проверяем права администратора.',
  'settings.virtual_effects_title': 'Виртуальные эффекты',
  'settings.virtual_effects_desc':
    'Применяет синтезированные эффекты к звуку. Это может вызвать сильные искажения.',
  'settings.virtual_effect_bass': 'Бас',
  'settings.virtual_effect_treble': 'Высокие',
  'settings.virtual_effect_surround': 'Объёмный',
  'settings.language_desc': 'Выберите язык или используйте язык системы.',
  'settings.theme_desc': 'Выберите светлую или тёмную тему.',
  'player.visualizer_mode_hint': 'Выберите способ визуализации звука.',
  'player.visualizer_help':
    'Нажмите на аудиовизуализатор на главной странице, чтобы переключиться между кругом и спектром.',
  'settings.ui_sounds_desc': 'Включите или выключите звуки уведомлений, входа, выхода и касаний.',
  'settings.reverb_desc': 'Настройте реверберацию и резонанс звука.',
  'settings.eq_desc': 'Настройте тембр звука. Используйте вместе с регулировкой громкости.',
  'settings.surround_desc': 'Увеличивает разделение каналов для более объёмного звучания.',
  'settings.bass_desc': 'Синтезирует низкие частоты для более мощного звучания.',
  'settings.exciter_desc': 'Генерирует сверхвысокие частоты для большей ясности.',
  'settings.role_center_desc':
    'Это устройство выполняет роль центрального динамика.\nРазместите его по центру.',
  'settings.role_left_desc':
    'Это устройство выполняет роль левого динамика.\nРазместите его слева.',
  'settings.role_right_desc':
    'Это устройство выполняет роль правого динамика.\nРазместите его справа.',
  'settings.role_subwoofer_desc':
    'Это устройство выполняет роль сабвуфера.\nРазместите его там, где низкие частоты хорошо распространяются.',
  'settings.dark': 'Тёмная',
  'settings.light': 'Светлая',
  'player.visualizer_circular': 'Круглый',
  'player.visualizer_spectrum': 'Спектр',
  'settings.language': 'Язык · Language',
  'settings.language_select': 'Выбрать',
  'settings.language_system': 'Система',
  'settings.language_dialog_title': 'Выберите язык',
  'settings.help_translate': 'Помочь с переводом',
  'settings.language_select_aria': 'Открыть меню выбора языка',
  'settings.language_manual_aria': 'Выбрать язык вручную',
  'settings.language_system_aria': 'Использовать системный язык',
  'settings.advanced_audio': 'Расширенные настройки звука',
  'settings.spatial_audio': 'Пространственный звук',
  'settings.reverb_title': 'Реверберация',
  'settings.rvb_studio': 'Студия',
  'settings.rvb_arena': 'Арена',
  'settings.rvb_advanced': 'Вручную',
  'settings.rvb_off': 'Выкл.',
  'settings.reverb_mix': 'Микс реверберации',
  'settings.reverb_decay': 'Время реверберации',
  'settings.reverb_predelay': 'Предварительная задержка реверберации',
  'settings.reverb_lowcut': 'Фильтр высоких частот реверберации',
  'settings.reverb_highcut': 'Фильтр низких частот реверберации',
  'settings.decay_time': 'Время реверберации',
  'settings.predelay': 'Предварительная задержка',
  'settings.eq_title': 'Эквалайзер',
  'settings.eq_band_aria': 'Эквалайзер {{freq}}',
  'settings.eq_bright': 'Чёткость',
  'settings.eq_warm': 'Теплота',
  'settings.eq_advanced': 'Вручную',
  'settings.eq_off': 'Выкл.',
  'settings.lowpass': 'Фильтр низких частот',
  'settings.highpass': 'Фильтр высоких частот',
  'settings.surround_title': 'Виртуальный объёмный звук',
  'settings.bass_title': 'Виртуальный бас',
  'settings.exciter_title': 'Виртуальные высокие частоты',
  'settings.subwoofer_adjust': 'Срез сабвуфера',
  'settings.subwoofer_cutoff': 'Частота среза сабвуфера',
  'settings.default_0pct': 'По умолчанию: 0%',
  'settings.default_01s': 'По умолчанию: 0,1 с',
  'settings.default_20khz': 'По умолчанию: 20,0 kHz',
  'settings.default_20hz': 'По умолчанию: 20 Hz',
  'settings.default_120hz': 'По умолчанию: 120 Hz',
  'settings.default_5s': 'По умолчанию: 5,0 с',
  'settings.invite_code': 'Код приглашения',
  'settings.leave_session': 'Выйти из комнаты',
  'connect.rename_reserved': 'Этот псевдоним зарезервирован',
  'connect.rename_profanity': 'Обнаружена ненормативная лексика',
  'settings.invite_share': 'Приглашения и общий доступ',
  'settings.subtab.general': 'Общие',
  'settings.subtab.audio': 'Аудио',
  'settings.subtab.connect': 'Связь',
  'settings.subtab.help': 'Помощь',

  // ─── Connect ───────────────────────────────────────────────────
  'connect.qr_title': 'Пригласить по QR-коду или ссылке',
  'connect.invite_qr_aria': 'QR-код приглашения',
  'connect.device_list': 'Подключено устройств: {{count}}',
  'connect.administrator_list': 'Администраторы: {{count}}',
  'connect.room_owner_role': 'Владелец комнаты',
  'connect.administrator_role': 'Администратор',
  'connect.administrator_offline': 'Не в сети',
  'connect.administrator_settings_aria': 'Настроить права администратора для {{name}}',
  'connect.administrator_revoke_aria': 'Отозвать права администратора у {{name}}',
  'connect.administrator_grant_aria': 'Предоставить права администратора пользователю {{name}}',
  'connect.kick_member_aria': 'Исключить пользователя {{name}}',
  'connect.kick_device_aria': 'Исключить {{name}}',
  'connect.administrator_revoke_title': 'Отозвать права администратора у {{name}}?',
  'connect.administrator_revoke_message': 'Участник не будет удалён из комнаты.',
  'connect.permissions_title': 'Права пользователя {{name}}',
  'connect.permission_media_add': 'Управление медиа',
  'connect.permission_playback_control': 'Управление воспроизведением',
  'connect.permission_members_kick': 'Исключение участников',
  'connect.permission_chat_notice': 'Объявления в чате',
  'connect.permission_inherited': 'Базовое право',
  'connect.kick_member_message': 'Отключить все устройства пользователя {{name}}?',
  'connect.device_toggle': 'Подключённые устройства пользователя {{name}}',
  'connect.device_label': 'Устройство {{platform}} ({{code}})',
  'connect.device_label_other': 'Другое устройство ({{code}})',
  'connect.current_device': 'Это устройство',
  'connect.no_session': 'Сначала создайте комнату',
  'connect.generating_qr': 'Генерация QR-кода...',
  'connect.qr_load_failed': 'Не удалось загрузить QR-код',
  'connect.kick_title': 'Исключить устройство',
  'connect.kick_member_title': 'Исключить участника',
  'connect.kick_message': 'Исключить {{name}} из комнаты?',
  'connect.kick_yes': 'Исключить',
  'connect.kick_no': 'Нет',
  'connect.kicked_title': 'Вы исключены',
  'connect.kicked_message': 'Хост или администратор удалил вас из этой комнаты.',
  'connect.copy_invite_link': 'Скопировать ссылку',
  'connect.link_copied': 'Ссылка для приглашения скопирована',
  'connect.code_copied': 'Код приглашения скопирован',
  'connect.room_password_title': 'Пароль комнаты',
  'connect.room_password_on': 'Пароль установлен',
  'connect.room_password_show': 'Показать пароль',
  'connect.room_password_hide': 'Скрыть пароль',
  'connect.room_password_copied': 'Пароль комнаты скопирован',
  'connect.room_password_invalid': 'Введите 8-значный пароль',
  'connect.room_password_disabled': 'Для входа в эту комнату больше не требуется пароль',
  'connect.room_password_apply_pending':
    'Новый пароль начнёт действовать, когда соединение восстановится',
  'connect.change_not_saved': 'Настройки комнаты изменились, поэтому ничего не сохранено',
  'connect.pin_enabled_removed_message':
    'Хост задал пароль для комнаты. Введите его, чтобы войти снова.',
  'connect.pin_changed_removed_message':
    'Хост изменил пароль комнаты. Введите новый пароль, чтобы войти снова.',
  'connect.signaling_healthy': 'Сервер комнаты доступен',
  'connect.signaling_expired': 'Подключение к комнате завершено',
  'connect.signaling_expired_detail':
    'Время для повторного подключения к этой комнате истекло.\nТекущее воспроизведение продолжается. При повторном входе соединение с текущей комнатой будет разорвано, а воспроизведение остановится.',
  'connect.signaling_rejoin': 'Войти заново',
  'connect.signaling_recovering': 'Переподключение…',
  'connect.signaling_failed': 'Не удалось подключиться к серверу',
  'connect.signaling_recover_action': 'Переподключить',
  'connect.signaling_recovery_wait': 'Повторная проверка сервера комнаты.',
  'connect.signaling_reconnecting': 'Повторное подключение к серверу комнаты · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Подключение к серверу комнаты восстановлено.',
  'connect.signaling_exhausted':
    'Сервер комнаты не отвечает.\nНовые участники не могут подключиться.',
  'connect.signaling_exhausted_device':
    'Это устройство не может связаться с сервером комнаты.\nПроверьте подключение к интернету.',
  'connect.signaling_retry': 'Повторить',
  'connect.signaling_restart': 'Перезапустить комнату',
  'connect.signaling_new_room': 'Создать новую комнату',

  // ─── Setup ───────────────────────────────────────────────────────
  'setup.host_button': 'Создать комнату',
  'setup.guest_button': 'Войти в комнату',
  'setup.demo_button': 'Пройти тур',
  'demo.prompt_title': 'Познакомьтесь с MUSIXQUARE',
  'demo.prompt_message': 'Добро пожаловать! Хотите пройти быстрый тур по нашим функциям?',
  'demo.prompt_cta': 'Начать тур',
  'demo.prompt_later': 'Позже',
  'demo.try_later_toast': 'Вы можете начать тур в любое время на вкладке «Помощь»',
  'demo.track_info': 'О\u00a0материале',
  'demo.exit': 'Завершить тур',
  'demo.credit': 'Демо-материал',
  'demo.role_title': 'Установите роль этого устройства',
  'demo.effects_title': 'Попробовать звуковые эффекты',
  'demo.reverb': 'Реверберация',
  'demo.bass_boost': 'Усиление басов',
  'demo.treble_boost': 'Усиление ВЧ',
  'demo.surround': 'Объёмный звук',
  'demo.role_bass_short': 'Басы',
  'demo.role_center_short': 'Центр',
  'demo.step_nav_label': 'Шаги тура',
  'demo.step_connect': '1. Связь',
  'demo.step_role': '2. Роль',
  'demo.step_effects': '3. Эффекты',
  'demo.step_finish': '4. Завершить',
  'demo.session_title': 'Ваша комната: {{code}}',
  'demo.session_subtitle': 'Вы можете пригласить другие устройства в любое время.',
  'demo.session_body_connected':
    'Сейчас подключено устройств: {{count}}.\nНазначьте роль каждому устройству.',
  'demo.session_body_alone':
    'Сейчас подключено только это устройство.\nПригласите другое устройство.',
  'demo.effects_step_title': 'Настройте звук по своему вкусу.',
  'demo.effects_step_subtitle': 'Вы можете настроить все детали позже в Настройках.',
  'demo.finish_step_title': 'Всё готово!',
  'demo.finish_step_subtitle': 'Возвращайтесь в приложение и слушайте вместе!',
  'demo.track_list_label': 'Список демо-материалов',
  'demo.host_only_exit': 'Только хост комнаты может это сделать',
  'demo.host_only_tip': 'Только для хоста комнаты',
  'demo.host_ended': 'Хост завершил тур',
  'demo.external_playback_stopped':
    'Тур остановил текущее воспроизведение YouTube или системного звука',
  'setup.how_to_connect': 'Как подключиться',
  'setup.set_role': 'Установить роль этого устройства',
  'setup.what_sound': 'Что должно воспроизводить это устройство?',
  'setup.change_later': 'Вы сможете изменить это позже в Настройках.',
  'setup.welcome_title': 'Добро пожаловать',
  'setup.join_session_subtitle': 'Вы собираетесь войти в комнату {{code}}.',
  'setup.select_role': 'Пожалуйста, выберите роль',
  'setup.select_role_alt': 'Пожалуйста, выберите роль',
  'setup.greeting': 'Здравствуйте!',
  'setup.hello_select_role': 'Создайте комнату или войдите в существующую.',
  'setup.enter_code': 'Введите 6-значный код приглашения',
  'setup.enter_host_code': 'Введите код приглашения',
  'setup.enter_host_code_alt': 'Отсканируйте QR-код или введите код.',
  'setup.scan_qr': 'Сканировать QR-код',
  'setup.camera_permission_denied':
    'Нет разрешения на доступ к камере\nРазрешите его в настройках браузера или введите код',
  'setup.camera_not_found': 'Подходящая камера не найдена\nВведите код',
  'setup.camera_unavailable': 'Не удалось запустить камеру\nВведите код',
  'setup.camera_stream_stalled':
    'Предпросмотр камеры не запустился\nОткройте в браузере или введите код',
  'setup.connect_devices': 'Теперь подключите другие устройства.',
  'setup.enter_code_connect': 'Код приглашения',
  'setup.last_step': 'Начнём?',
  'setup.joining': 'Вход...',
  'setup.six_digit_enter': 'Введите 6-значное число',

  // ─── Help ────────────────────────────────────────────────────────
  'help.need_help': 'Нужна помощь?',
  'help.install_app': 'Установить веб-приложение',
  'help.local_recommended': 'Рекомендуется локальная сеть',
  'help.connect_all_wifi':
    'Соединение наиболее стабильно, когда все устройства находятся в одной локальной сети',
  'help.local_file': 'Выбрать локальный файл',
  'help.load_local': 'Открыть локальный файл',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects': 'В режиме YouTube настройки ролей и звуковые эффекты недоступны.',
  'help.media_synced_detail':
    'Выбранные медиафайлы одновременно воспроизводятся на всех подключённых устройствах.',
  'help.wifi_hotspot': 'Мобильная точка доступа также может объединить все устройства в одну сеть',

  // ─── Chat ────────────────────────────────────────────────────────
  'chat.title': 'Чат',
  'chat.open': 'Открыть чат',
  'chat.open_unread': 'Открыть чат, непрочитанные сообщения: {{count}}',
  'chat.placeholder': 'Сообщение или / для команд...',
  'chat.input_label': 'Сообщение в чат',
  'chat.send': 'Отправить',
  'chat.start': 'Напишите что-нибудь!',

  // ─── Chat Commands ──────────────────────────────────────────────
  'chat.muted_placeholder': 'Вы не можете отправлять сообщения',
  'chat.cmd_frozen': 'Чат заблокирован',
  'chat.cmd_unfrozen': 'Чат разблокирован',
  'chat.cmd_frozen_blocked': 'Чат сейчас заблокирован',
  'chat.cmd_muted': '{{name}} больше не может писать в чат',
  'chat.cmd_unmuted': 'Пользователь {{name}} снова может писать в чат',
  'chat.cmd_clear': 'История чата была очищена',
  'chat.cmd_filter_on': 'Фильтр ненормативной лексики включён',
  'chat.cmd_filter_off': 'Фильтр ненормативной лексики отключён',
  'chat.cmd_slowmode_on': 'Медленный режим включён: сообщения можно отправлять раз в {{sec}} сек.',
  'chat.cmd_slowmode_off': 'Медленный режим отключён',
  'chat.cmd_slowmode_wait': 'Подождите {{sec}} сек. перед отправкой следующего сообщения',
  'chat.cmd_notice_prefix': 'Объявление',
  'chat.cmd_notice_off': 'Объявление убрано для всех',
  'chat.notice_close_title': 'Закрыть объявление',
  'chat.notice_close_message':
    'Если убрать объявление для всех, оно исчезнет и с экранов других участников.',
  'chat.notice_close_here': 'Только на моём экране',
  'chat.notice_close_everyone': 'Убрать для всех',
  'chat.system_sender': 'СИСТЕМА',
  'chat.bot_unavailable': 'BOT доступен только в PRO-комнатах',
  'chat.bot_processing': 'BOT обрабатывает запрос...',
  'chat.bot_busy': 'Отправьте ещё раз, когда завершится текущий запрос',
  'chat.bot_completed': 'Запрос BOT выполнен',
  'chat.bot_failed': 'BOT не смог выполнить запрос',
  'chat.bot_no_results': 'Подходящий материал не найден. Укажите название вместе с исполнителем',
  'chat.bot_not_run':
    'Этот запрос не выполнен. Попробуйте, например, "добавь два джазовых трека" или "включи следующий трек"',
  'chat.bot_remove_by_number':
    'Чтобы удалить только часть материалов, укажите их номера, например "remove track 3"',
  'chat.bot_clear_hint': 'Чтобы удалить все, напишите "clear the playlist"',
  'chat.bot_track_missing': 'В плейлисте нет материала с таким номером',
  'chat.bot_playlist_missing': 'Этот плейлист недоступен',
  'chat.bot_cleared': 'Плейлист очищен. Удалено материалов: {{count}}',
  'chat.bot_list_empty': 'Плейлист уже пуст',
  'chat.bot_playing': 'Включаю воспроизведение',
  'chat.bot_playing_track': 'Включаю материал {{number}}',
  'chat.bot_paused': 'Воспроизведение на паузе',
  'chat.bot_next': 'Перехожу к следующему материалу',
  'chat.bot_added_tracks': 'Материалы, добавленные BOT: {{count}}',
  'chat.bot_added_and_playing': 'Материалы, добавленные BOT: {{count}}. Воспроизведение запущено',
  'chat.bot_rate_limited': 'Достигнут лимит запросов BOT. Повторите попытку через {{duration}}',
  'chat.decode_skip_system_message': 'Этот материал нельзя воспроизвести, переход к следующему.',
  'chat.large_track_playback_system_message':
    'Этот материал очень большой, поэтому при его использовании возможны задержки.',
  'chat.large_local_track_system_message':
    'Этот материал занимает очень много места и может не воспроизводиться на некоторых устройствах.',
  'chat.device_track_unavailable_system_message':
    'На этом устройстве нельзя воспроизвести текущий материал.',
  'chat.system_audio_started_system_message':
    'Трансляция системного звука запущена. На других устройствах он звучит с небольшой задержкой. Чтобы избежать эха, как можно сильнее убавьте громкость компьютера, с которого идёт трансляция.',
  'chat.system_audio_stopped_system_message':
    'Трансляция системного звука завершена. Снова прибавьте громкость компьютера, с которого шла трансляция, чтобы он опять работал как динамик.',
  'chat.remote_upload_limited_system_message':
    'Достигнут лимит загрузки файлов\nУчастники из других сетей смогут слушать, когда хост подождёт не больше часа и попробует ещё раз',
  'chat.remote_storage_quota_system_message':
    'Достигнут лимит удалённого обмена файлами.\nУчастники из других сетей смогут слушать, когда хост подождёт не больше часа и попробует ещё раз.',
  'chat.remote_upload_failed_system_message':
    'Не удалось загрузить файл для участников из других сетей\nОни смогут слушать, когда хост воспроизведёт его снова',
  'chat.remote_file_too_large_system_message':
    'Этот файл больше 200 МБ, поэтому его нельзя получить',
  'chat.host_background_system_message':
    'Хост в фоновом режиме. Комната может работать нестабильно',
  'chat.host_unresponsive_system_message':
    'Устройство хоста не отвечает. Комната может работать нестабильно',
  'chat.host_back_system_message': 'Хост снова на связи',
  'chat.network_lost_system_message': 'Это устройство не в сети. Проверьте подключение к интернету',
  'chat.network_back_system_message': 'Соединение с хостом восстановлено',
  'chat.missed_while_disconnected':
    'Сообщения, отправленные во время разрыва соединения, показать нельзя',
  'chat.pinned_close': 'Закрыть объявление',
  'chat.cmd_whisper_from': 'Личное сообщение от {{name}}',
  'chat.cmd_whisper_to': 'Личное сообщение для {{name}}',
  'chat.preview_whisper_from': 'Лично от {{name}}',
  'chat.preview_whisper_to': 'Лично для {{name}}',
  'chat.cmd_target_not_found': 'Участник не найден: {{target}}',
  'chat.cmd_no_permission': 'У вас нет прав для использования этой команды',
  'chat.not_applied':
    'То, что вы только что отправили, не дошло до комнаты\nПопробуйте ещё раз чуть позже',
  'chat.whisper_not_delivered': 'Собеседник отключён, поэтому личное сообщение не доставлено',
  'chat.cmd_self_refused': 'Эту команду нельзя применить к себе',
  'chat.cmd_kick_protected': 'Хоста и администраторов исключить нельзя',
  'chat.cmd_kick_protected_pro': 'Владельца комнаты и администраторов исключить нельзя',
  'chat.cmd_nick_changed': 'Псевдоним изменён на {{name}}',
  'chat.cmd_already_op': '{{name}} уже администратор',
  'chat.cmd_not_op': '{{name}} не является администратором',
  'chat.cmd_op_granted': '{{name}} теперь администратор',
  'chat.cmd_op_revoked': '{{name}} больше не администратор',
  'chat.cmd_op_pro': 'В PRO-комнатах администраторов назначает владелец комнаты на вкладке «Связь»',
  'chat.cmd_help_title': 'Доступные команды',
  'chat.cmd_help_target_hint': '* [участник]: номер или псевдоним из списка /users (например, #1)',
  'chat.cmd_unknown': 'Неизвестная команда: /{{cmd}}',
  'chat.cmd_usage': 'Использование: {{usage}}',
  'chat.cmd_users_title': 'Список участников',
  'chat.cmd_users_me': 'Вы',

  // ─── Command usage & description (i18n) ────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [запрос]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 секунд]',
  'chat.cmd_u_w': '/w [участник] [сообщение]',
  'chat.cmd_u_whisper': '/whisper [участник] [сообщение]',
  'chat.cmd_u_notice': '/notice [сообщение | off]',
  'chat.cmd_u_nick': '/nick [новый псевдоним]',
  'chat.cmd_u_kick': '/kick [участник]',
  'chat.cmd_u_op': '/op [участник]',
  'chat.cmd_u_deop': '/deop [участник]',
  'chat.cmd_u_mute': '/mute [участник]',
  'chat.cmd_u_unmute': '/unmute [участник]',
  'chat.cmd_d_help': 'Показывает список доступных команд',
  'chat.cmd_list_aria': 'Список команд',
  'chat.cmd_d_users': 'Показывает список подключённых участников',
  'chat.cmd_d_bot': 'Поручает ИИ управление плейлистом',
  'chat.cmd_d_clear': 'Очищает историю чата у всех',
  'chat.cmd_d_screensaver': 'Открывает заставку',
  'chat.cmd_d_filter': 'Включает/выключает фильтр ненормативной лексики',
  'chat.cmd_d_freeze': 'Блокирует или разблокирует чат',
  'chat.cmd_d_slowmode': 'Устанавливает интервал между сообщениями (0\u00a0=\u00a0выкл.)',
  'chat.cmd_d_w': 'Отправляет личное сообщение на указанное устройство',
  'chat.cmd_d_notice': 'Отправляет общее объявление для всех',
  'chat.cmd_d_nick': 'Меняет псевдоним (нужен вход)',
  'chat.cmd_d_kick': 'Исключает указанного участника из комнаты',
  'chat.cmd_d_op': 'Назначает администратором указанное устройство',
  'chat.cmd_d_deop': 'Снимает полномочия администратора с указанного устройства',
  'chat.cmd_d_mute': 'Запрещает указанному участнику писать в чат',
  'chat.cmd_d_unmute': 'Снова разрешает указанному участнику писать в чат',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Показывает системную информацию об отладке',
  'chat.debug_copied':
    'Отладочная информация скопирована\nЕсли нашли ошибку, отправьте её разработчику',
  'chat.seek_to': 'Перейти к {{time}}',
  'chat.seek_past_end': 'Этот материал короче {{time}}',
  'chat.copied': 'Сообщение скопировано',
  'chat.copy_hint': 'Нажмите Enter, чтобы скопировать это сообщение',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Введите ссылку на YouTube',
  'youtube.enter_source': 'Ссылка на YouTube или поисковый запрос',
  'youtube.enter_link_prompt': 'Введите ссылку на YouTube или поисковый запрос',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Совместный просмотр YouTube',
  'youtube.ready': 'YouTube готов!\nНажмите «Воспроизвести», чтобы начать',
  'youtube.thumbnail': 'Превью-картинка видео на YouTube',
  'youtube.load_fail': 'Не удалось загрузить YouTube\nПроверьте подключение к интернету',
  'youtube.video_unavailable': 'Видео недоступно, переход к следующему материалу...',
  'youtube.device_unavailable': 'На этом устройстве нельзя воспроизвести это видео',
  'youtube.device_unavailable_next':
    'На этом устройстве нельзя воспроизвести это видео\nПопробуйте следующий материал',
  'youtube.video_unplayable': 'Это видео нельзя воспроизвести',
  'youtube.load_timeout': 'Истекло время ожидания загрузки YouTube\nПопробуйте ещё раз',
  'youtube.invalid_link': 'Неверная ссылка на YouTube',
  'youtube.effects_disabled':
    'В режиме совместного просмотра YouTube\nрасширенные звуковые эффекты отключены',
  'youtube.enter_link_placeholder': 'Введите ссылку на видео или плейлист',
  'youtube.enter_source_toast': 'Введите поисковый запрос или ссылку на YouTube',
  'youtube.fetching_info': 'Получение информации о видео...',
  'youtube.fetch_failed': 'Не удалось загрузить информацию о видео',
  'youtube.link_refused':
    'Эту ссылку нельзя добавить\nВозможно, доступ закрыт, видео удалено или запрещено вне YouTube',
  'youtube.playlist_too_long': 'Плейлист слишком длинный\nМожно добавить не более 5 000 видео',
  'youtube.playlist_name_unknown': 'Название плейлиста неизвестно, но его можно добавить',
  'youtube.playlist_refused_video_added':
    'Не удалось загрузить плейлист, добавляется только это видео',
  'youtube.enter_link_toast': 'Вставьте ссылку на YouTube',
  'youtube.tap_to_play': 'НАЖМИТЕ, ЧТОБЫ ВОСПРОИЗВЕСТИ',
  'youtube.added_to_playlist': 'Добавлено в плейлист',
  'youtube.search_button': 'Поиск',
  'youtube.search_prompt': 'Нажмите Enter или «Поиск», чтобы найти видео',
  'youtube.search_prompt_long': 'Нажмите Enter или «Поиск», чтобы искать по первым 120 символам',
  'youtube.searching': 'Поиск на YouTube...',
  'youtube.search_no_results': 'Результаты поиска не найдены',
  'youtube.search_failed': 'Не удалось выполнить поиск на YouTube\nПопробуйте ещё раз через минуту',
  'youtube.search_limited':
    'Поиск сейчас недоступен\nВставьте ссылку на YouTube, чтобы добавить её',
  'youtube.search_selected': 'Выбранное видео готово к добавлению в плейлист',
  'youtube.search_results': 'Результаты поиска на YouTube',
  'youtube.live_sync_warning': 'Точная синхронизация прямых трансляций может быть нестабильной',

  // ─── Network ─────────────────────────────────────────────────────
  'network.disconnected': 'Соединение разорвано',
  'network.cant_join': 'Комната не найдена.\nПожалуйста, проверьте подключение к сети.',
  'network.session_full': 'Комната заполнена',
  'network.session_full_detail':
    'В этой комнате уже подключено максимальное число устройств: 100, включая хоста.',
  'network.op_granted': 'Вам предоставлены права администратора',
  'network.op_revoked': 'Права администратора были отозваны',
  'network.op_ended_by_login': 'После входа в аккаунт у {{name}} больше нет прав администратора',

  // ─── Toast (dynamic) ────────────────────────────────────────────
  'toast.screensaver_youtube': 'Заставка недоступна во время воспроизведения YouTube',
  'toast.device_disconnected': 'Отключено: {{name}}',
  'toast.devices_disconnected': 'Отключилось устройств: {{count}}',
  'toast.device_conn_error': 'Ошибка подключения: {{name}}',
  'toast.device_kicked': '{{name}} исключён из комнаты',
  'toast.physical_device_kicked': '{{name}} исключено из комнаты',
  'toast.already_left_room': '{{name}} уже не в комнате',
  'toast.administrator_already_revoked': 'Права администратора уже отозваны',
  'toast.remote_decode_device_wait':
    'Не удалось воспроизвести материал на одном из устройств\nВоспроизведение на остальных продолжается',
  'toast.added_tracks': 'Добавлено материалов: {{count}}',
  'toast.tracks_left_out_full': 'Не добавлено, так как плейлист заполнен: {{count}}',
  'toast.deleted_tracks': 'Удалено материалов: {{count}}',
  'toast.copied_tracks': 'Скопировано материалов: {{count}}',
  'toast.moved_tracks': 'Перемещено материалов: {{count}}',
  'toast.preparing': 'Готовится: {{name}}',
  'toast.file_save_error': 'Ошибка сохранения файла: {{name}}',
  'toast.preparing_next': 'Подготовка следующего материала... ({{name}})',
  'toast.file_read_error': 'Ошибка чтения файла: {{name}}',
  'toast.host_ended_connection': 'Хост разорвал соединение',
  'toast.host_background_blocked':
    'Устройство хоста в фоновом режиме\nУправление заработает, когда хост вернётся в приложение',
  'toast.host_demo_blocked': 'Хост сейчас проводит тур\nПовторите попытку, когда он закончится',
  'toast.host_unresponsive_chat': 'Не удалось отправить сообщение\nУстройство хоста не отвечает',
  'toast.host_unresponsive_blocked': 'Не удалось отправить запрос\nУстройство хоста не отвечает',
  'toast.host_audio_stopped':
    'Звук на устройстве хоста остановлен\nВоспроизведение начнётся, когда хост включит звук',
  'toast.offline_chat': 'Не удалось отправить сообщение\nПроверьте подключение к интернету',
  'toast.offline_blocked': 'Не удалось отправить запрос\nПроверьте подключение к интернету',
  'toast.announcement_available': 'Есть новое объявление\nПроверьте чат',

  // ─── Toast (static) ─────────────────────────────────────────────
  'toast.copy_failed': 'Копирование не удалось',
  'toast.email_copied': 'Адрес электронной почты скопирован в буфер обмена!',
  'toast.settings_sync_enabled': 'Синхронизация настроек включена',
  'toast.settings_sync_admin_required':
    'Синхронизация настроек включена\nДля этого устройства отключите её в Настройках',
  'toast.language_load_failed': 'Не удалось загрузить язык\nПроверьте подключение к интернету',
  'toast.virtual_bass_on': 'Виртуальный бас включён',
  'toast.virtual_bass_off': 'Виртуальный бас выключен',
  'toast.virtual_treble_on': 'Виртуальные высокие частоты включены',
  'toast.virtual_treble_off': 'Виртуальные высокие частоты выключены',
  'toast.virtual_surround_on': 'Виртуальный объёмный звук включён',
  'toast.virtual_surround_off': 'Виртуальный объёмный звук выключен',
  'toast.virtual_effects_off': 'Все виртуальные эффекты выключены',
  'toast.media_management_required': 'Требуется право на управление медиа',
  'toast.playback_control_required': 'Требуется право на управление воспроизведением',
  'toast.member_management_required': 'Требуется право на исключение участников',
  'toast.chat_notice_required': 'Требуется право на публикацию объявлений в чате',
  'toast.room_owner_required': 'Изменить это может только владелец комнаты',
  'toast.media_management_checking':
    'Проверяем право на управление медиа\nПопробуйте ещё раз чуть позже',
  'toast.playback_control_checking':
    'Проверяем право на управление воспроизведением\nПопробуйте ещё раз чуть позже',
  'toast.member_management_checking':
    'Проверяем право на исключение участников\nПопробуйте ещё раз чуть позже',
  'toast.chat_notice_checking':
    'Проверяем право на публикацию объявлений в чате\nПопробуйте ещё раз чуть позже',
  'toast.admin_permission_checking':
    'Проверяем права администратора\nПопробуйте ещё раз чуть позже',
  'toast.room_owner_checking': 'Проверяем права владельца комнаты\nПопробуйте ещё раз чуть позже',
  'toast.host_checking': 'Проверяем права хоста комнаты\nПопробуйте ещё раз чуть позже',
  'toast.system_audio_owner_required':
    'Транслировать системный звук может только хост\nИспользуйте вкладку, в которой была создана комната',
  'toast.host_setting_required': 'Изменять эту настройку может только хост комнаты',
  'toast.no_tracks': 'Нет материалов для воспроизведения',
  'toast.add_media_to_play': 'Добавьте медиа для воспроизведения',
  'toast.no_invite_code': 'Код приглашения ещё не создан',
  'toast.cant_select_file': 'Не удаётся выбрать файл',
  'toast.unsupported_files_excluded': 'Пропущено неподдерживаемых файлов: {{count}}',
  'toast.oversized_files_excluded': 'Пропущено файлов больше 200 МБ: {{count}}',
  'toast.no_supported_audio_files':
    'Нет поддерживаемых аудиофайлов для добавления\nВыберите файл, например mp3, m4a или wav',
  'toast.folders_not_added': 'Папки нельзя добавить\nВыберите файлы внутри папки',
  'dialog.large_room_file.title': 'Обмен файлами в большой комнате',
  'dialog.large_room_file.message':
    'В одной сети больше 8 устройств участников, поэтому файлы отправляются через интернет-сервер. Это может занять больше времени.\n\nПродолжить?',
  'dialog.continue': 'Продолжить',
  'toast.sync_reset': 'Ручная синхронизация сброшена до 0',
  'toast.stop_sent': 'Запрос на остановку воспроизведения отправлен',
  'toast.hprecision_sync': 'Подготовка аудио…',
  'toast.file_ready': 'Файл готов!\nНажмите кнопку «Воспроизвести»',
  'toast.file_ready_too_large_for_some':
    'Файл готов!\nНекоторые участники не смогут его получить: он больше 200 МБ',
  'toast.many_local_participants':
    'В одной сети больше 8 устройств участников\nНачиная со следующего файла, файлы могут приходить к ним позже',
  'toast.sync_not_in_system_audio':
    'Синхронизация не поддерживается в режиме трансляции системного звука',
  'toast.sync_not_ready': 'Ещё не готово\nПопробуйте ещё раз чуть позже',
  'toast.sync_no_media': 'Нет медиафайла для синхронизации\nСначала выберите, что воспроизвести',
  'toast.track_unplayable_here':
    'На этом устройстве нельзя воспроизвести текущий материал\nВойдите в комнату заново, чтобы попробовать ещё раз',
  'toast.host_ad': 'Хост комнаты, похоже, сейчас смотрит рекламу',
  'toast.yt_sync_start': 'Синхронизация...',
  'toast.yt_rendezvous_start': 'Синхронизация с хостом...',
  'toast.yt_rendezvous_done': 'Синхронизация завершена',
  'toast.yt_rendezvous_host_paused': 'Хост на паузе: синхронизирована только текущая позиция',
  'toast.yt_rendezvous_no_data':
    'Нет данных воспроизведения от хоста\nПопробуйте ещё раз чуть позже',
  'toast.yt_rendezvous_timeout': 'Синхронизация не удалась\nПопробуйте ещё раз чуть позже',
  'toast.yt_manual_sync_prompt':
    'Только что была выполнена автосинхронизация\nЕсли задержка сохраняется, настройте значение вручную',
  'toast.playlist_ended': 'Последний материал завершился',
  'toast.connection_closing': 'Соединение прервано, настройки не синхронизированы',
  'toast.host_changed_setting': 'Громкость или звуковые эффекты комнаты изменены',
  'toast.session_mismatch': 'Передача файла будет повторена',

  // ─── Transfer ────────────────────────────────────────────────────
  'transfer.demo_loading': 'Загрузка демо-материала с сервера...',
  'transfer.demo_loaded': 'Демо-материал готов',
  'transfer.demo_load_fail': 'Не удалось загрузить тур\nПопробуйте ещё раз через минуту',
  'transfer.demo_loading_short': 'Загрузка демо-материала...',
  'transfer.file_requesting': 'Запрос файла...',
  'transfer.file_sending': 'Отправка файла…',
  'transfer.file_wait': 'Ожидание файла...\nПожалуйста, подождите',
  // Remote file sharing (R2-backed transfer)
  'share.remote.uploading': 'Загрузка файла...',
  'share.remote.upload_ready': 'Удалённый обмен файлами готов',
  'share.remote.waiting': 'Ожидание файла...',
  'share.remote.downloading': 'Скачивание файла...',
  'share.remote.upload_failed': 'Не удалось поделиться файлом удалённо: {{msg}}',
  'share.remote.retry_message':
    'Участники из других сетей не слышат этот трек. Попробовать ещё раз?',
  'share.remote.timeout': 'Истекло время ожидания удалённого обмена файлами',
  'share.remote.too_large': 'Файл превышает лимит (макс. 200 МБ)',
  'share.remote.network_error': 'Ошибка сети при удалённом обмене файлами',
  'share.remote.download_network_error':
    'Ошибка сети при скачивании файла\nВойдите в комнату заново, чтобы попробовать ещё раз',
  'share.remote.rate_limited':
    'Слишком много запросов на удалённый обмен файлами\nПопробуйте ещё раз чуть позже',
  'share.remote.upload_limited':
    'Достигнут лимит загрузки файлов\nПодождите не больше часа и попробуйте ещё раз',
  'share.remote.quota_reached':
    'Достигнут лимит хранилища для удалённого обмена файлами\nПодождите не больше часа и попробуйте ещё раз',
  'share.remote.expired':
    'Срок действия ссылки на файл истёк\nВойдите в комнату заново, чтобы попробовать ещё раз',
  'share.remote.unavailable': 'Удалённый обмен файлами не удался\nПопробуйте ещё раз чуть позже',
  'transfer.preload_fail': 'Не удалось загрузить материал\nПередача файла будет повторена',
  'transfer.download_finishing': 'Завершение загрузки...',
  'transfer.preparing_next': 'Подготовка следующего материала...',
  'transfer.preparation_delayed': 'Медленная загрузка...\nФайл повторно запрашивается у хоста',
  'transfer.receiving': 'Получение...',
  'transfer.check_conn_type': 'Проверка подключения...',
  'transfer.preload_pending': 'Ожидание предзагрузки: {{name}}',
  'transfer.preparing_name': 'Готовится: {{name}}',
  'transfer.recovery_failed':
    'Не удалось скачать файл\nВойдите в комнату заново, чтобы попробовать ещё раз',
  'transfer.source_unreadable':
    'Не удаётся прочитать файл для отправки участникам\nДобавьте материал заново',

  // ─── Error ───────────────────────────────────────────────────────
  'error.https_required': 'Требуется HTTPS: для этой функции необходимо безопасное соединение',
  'error.browser_update': 'Обновите браузер до актуальной версии.',
  'error.load_failed': 'Загрузка не удалась: {{msg}}',
  'error.track_unplayable': 'Этот материал нельзя воспроизвести',
  'error.long_file_format':
    'На этом устройстве нельзя воспроизвести длинные файлы этого формата\nФайлы MP3, FLAC, WAV и AAC воспроизвести можно',
  'error.audio_decode_fail': 'Не удалось воспроизвести материал',
  'error.all_tracks_failed': 'В плейлисте нет воспроизводимых материалов',
  'error.audio_engine_prepare': 'Не удалось запустить звуковой движок',
  'error.session_create_fail': 'Не удалось создать комнату',
  'error.network_generic': 'Произошла ошибка сети',
  'error.session_handshake_failed':
    'Не удалось завершить подключение к комнате. Обновите страницу на обоих устройствах и повторите попытку.',
  'error.host_unreachable':
    'Не удалось подключиться к устройству хоста\nПопробуйте другую сеть или попросите хоста открыть приложение',
  'error.host_disconnected': 'Соединение с хостом комнаты прервано',
  'error.host_conn_error': 'Ошибка соединения с хостом комнаты',
  'error.connect_failed': 'Не удалось подключиться',
  'error.peer_not_ready': 'Соединение между устройствами ещё не готово',
  'error.network_init_failed': 'Инициализация сети не удалась',
  'error.no_host_id': 'Идентификатор хоста комнаты не найден',
  'error.peer_unavailable': 'Комната не найдена\nПроверьте введённый код',
  'error.host_left':
    'Похоже, хост вышел из комнаты\nЕсли хост откроет новую комнату, войдите по новому коду',
  'error.host_away': 'Хост сейчас не в сети\nПопробуйте ещё раз чуть позже',
  'error.network_issue': 'Проблема с сетью\nПроверьте подключение к интернету',
  'error.signal_server_fail':
    'Не удалось связаться с сервером комнаты\nПопробуйте ещё раз чуть позже',
  'error.service_maintenance': 'Сейчас идёт техобслуживание сервиса\nПопробуйте ещё раз чуть позже',
  'error.server_disconnected': 'Соединение с сервером разорвано',
  'error.session_id_unavailable': 'Идентификатор комнаты недоступен\nПопробуйте ещё раз',
  'error.webrtc_failed':
    'Не удалось соединить устройства\nПопробуйте другую сеть или другой браузер',
  'error.browser_unsupported':
    'Этот браузер не поддерживает соединения в реальном времени\nИспользуйте актуальную версию Chrome или Safari',
  'error.ssl_required': 'Требуется безопасное соединение (HTTPS)',
  'error.room_password_required': 'Для входа в эту комнату требуется пароль.',
  'error.room_password_invalid': 'Неверный пароль.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Добавить локальные файлы',
  'dialog.file_drop.message': 'Добавить выбранные файлы ({{count}})?',
  'dialog.file_drop.unsupported_notice': 'Неподдерживаемые файлы не будут добавлены: {{count}}.',
  'dialog.file_drop.folder_notice': 'Папки не будут добавлены.',
  'dialog.return_home_title': 'Выйти из комнаты',
  'dialog.return_home_msg': 'Вернуться на стартовый экран?',
  'dialog.return_home_detail': 'Соединение с текущей комнатой будет разорвано.',
  'dialog.return_home_host_detail': 'Если вы выйдете, комната закроется и все будут отключены.',
  'dialog.return_home_uploads': 'Загрузка материалов будет отменена: {{count}}.',
  'dialog.leaving_session': 'Выход из комнаты...',
  'dialog.refreshing_session': 'Обновление комнаты...',
  'dialog.background_resume_title': 'Приложение перешло в фоновый режим',
  'dialog.audio_recovery_title': 'Воспроизведение звука приостановилось',
  'dialog.audio_recovery_message':
    'На этом устройстве нет звука. Нажмите кнопку ниже, чтобы снова включить звук. Подключение к комнате сохранится.',
  'dialog.audio_recovery_action': 'Включить звук',
  'dialog.background_resume_message':
    'Если синхронизация сбилась или звук не воспроизводится, полностью закройте приложение и откройте его снова.',
  'dialog.background_resume_host_message':
    'Если синхронизация сбилась или звук не воспроизводится, поставьте воспроизведение на паузу и запустите его снова.\nЕсли закрыть приложение, комната закроется и все будут отключены.',
  'dialog.background_resume_sync_fallback_message':
    'Если синхронизация сбилась или звук не воспроизводится, полностью закройте приложение и откройте его снова.',
  'dialog.got_it': 'Понятно',
  'dialog.continue_using': 'Продолжить',
  'dialog.leave_session': 'Выйти',
  'dialog.host_unresponsive_title': 'Устройство хоста не отвечает',
  'dialog.host_unresponsive_message':
    'Проверьте, открыт ли MUSIXQUARE на устройстве хоста.\nМожно ждать дальше или выйти из комнаты.',
  'dialog.offline_message':
    'Проверьте подключение к интернету.\nМожно ждать дальше или выйти из комнаты.',
  'dialog.keep_waiting': 'Ждать дальше',
  'dialog.keep_open_title': 'Держите приложение открытым',
  'dialog.keep_open_message':
    'Если переключиться на другое приложение или выключить экран, воспроизведение материалов с YouTube может остановиться или сбиться синхронизация.\nЕсли устройство хоста перейдёт в фоновый режим, может перестать работать вся комната.',
  'dialog.keep_open_message_pro':
    'Если переключиться на другое приложение или выключить экран, воспроизведение материалов с YouTube может остановиться или сбиться синхронизация.',
  'dialog.sw_update_title': 'Новое обновление',
  'dialog.sw_update_msg': 'Доступна новая версия\nОбновите страницу для применения',
  'dialog.sw_update_apply': 'Применить',
  'dialog.sw_update_apply_msg': 'Доступна новая версия.\nПри применении страница перезагрузится.',
  'dialog.sw_update_room_host_msg':
    'Доступна новая версия.\nЧтобы применить её, нужно снова открыть комнату.',
  'dialog.sw_update_room_guest_msg':
    'Доступна новая версия.\nЧтобы применить её, нужно снова войти в комнату.',
  'dialog.feature_refresh_title': 'Нужно обновить страницу',
  'dialog.feature_refresh_msg':
    'Приложение MUSIXQUARE обновлено.\nЧтобы оно и дальше работало как обычно, обновите страницу.',
  'dialog.feature_refresh_offline_msg': 'Проблема с сетью.\nПроверьте подключение к интернету.',
  'dialog.feature_refresh_room_host_note': 'После обновления страницы нужно снова открыть комнату.',
  'dialog.feature_refresh_room_guest_note':
    'После обновления страницы нужно снова войти в комнату.',
  'dialog.reconnect_ask': 'Хотите подключиться заново?',
  'dialog.host_lost_msg': 'Хост вышел из комнаты или прервалось подключение к интернету.',
  'dialog.last_message_unconfirmed': 'Возможно, ваше последнее сообщение не доставлено',
  'dialog.reconnect': 'Переподключить',
  'dialog.go_back': 'Назад',
  'dialog.step_next': 'Далее',
  'dialog.step_back': 'Назад',
  'dialog.room_password_title': 'Введите пароль комнаты',
  'dialog.room_password_msg': 'Для входа в эту комнату требуется пароль.',
  'dialog.room_password_retry_msg': 'Неверный пароль',
  'dialog.room_password_timeout_msg': 'Истекло время ожидания соединения. Введите пароль снова.',
  'dialog.room_password_placeholder': '8-значный пароль',
  'dialog.room_password_rate_limited':
    'Вы слишком много раз ввели неверный пароль\nПовторите попытку через {{count}} мин',
  'dialog.room_password_rate_limited_later':
    'Вы слишком много раз ввели неверный пароль\nПовторите попытку чуть позже',
  'dialog.session_lost_msg':
    'Приложение перешло в спящий режим или потеряло соединение, поэтому это устройство отключилось от остальных. Перезапустите приложение, чтобы создать новую комнату.',
  'dialog.session_lost_guest_msg':
    'Приложение перешло в спящий режим или потеряло соединение, поэтому это устройство отключилось от остальных. Перезапустите приложение, чтобы снова войти в эту комнату.',
  'dialog.session_lost_btn': 'Перезапустить',

  // ─── PRO Rooms ──────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Выберите аккаунт для этой PRO-комнаты',
  'pro.activation_account_message': 'Зарегистрировать эту комнату на аккаунт «{{name}}»?',
  'pro.activation_account_login_message':
    'Войдите в аккаунт, на который хотите зарегистрировать эту комнату.',
  'pro.activation_account_continue': 'Зарегистрировать',
  'pro.activation_account_switch': 'Другой аккаунт',
  'pro.activation_account_unavailable':
    'Не удалось проверить аккаунт. Повторите попытку чуть позже.',
  'pro.claim_retry_title': 'Повторить попытку по PRO-ссылке?',
  'pro.claim_retry_message':
    'Соединение прервалось. Ссылка безопасно хранится только на этом экране, поэтому можно повторить попытку.',
  'pro.claim_unavailable_title': 'Эту ссылку больше нельзя использовать',
  'pro.claim_login_title': 'Сначала войдите',
  'pro.claim_login_button': 'Войти',
  'pro.claim_login_message':
    'Войдите в аккаунт, который станет владельцем этой PRO-комнаты, и завершите настройку псевдонима. Ссылка хранится только в памяти этой вкладки.',
  'pro.claim_popup_blocked_message':
    'Браузер заблокировал окно входа. Разрешите всплывающие окна для MUSIXQUARE и повторите попытку.',
  'pro.claim_existing_account_title': 'Войдите в связанный аккаунт',
  'pro.claim_existing_account_message':
    'Эта ссылка привязана к аккаунту MUSIXQUARE, в котором уже задан псевдоним. Выберите аккаунт Google, указанный для этой ссылки.',
  'pro.claim_choose_account_button': 'Другой аккаунт',
  'pro.claim_account_capacity_title': 'К этому аккаунту нельзя привязать ещё одну комнату',
  'pro.claim_account_capacity_message':
    'К одному аккаунту можно привязать только одну PRO-комнату. Откройте эту ссылку ещё раз с другим аккаунтом, у которого нет PRO-комнаты.',
  'pro.claim_account_capacity_contact_message':
    'К одному аккаунту можно привязать только одну PRO-комнату. Если нужна помощь, напишите на contact@musixquare.com.',
  'pro.claim_failed_title': 'Не удалось выполнить запрос',
  'pro.claim_failed_message':
    'В целях безопасности ссылка не была использована повторно. Если нужна новая ссылка, напишите на contact@musixquare.com.',
  'pro.new_link_message':
    'Ссылка истекла или уже была использована. Если нужна новая ссылка, напишите на contact@musixquare.com.',
  'pro.not_ready_title': 'Эта PRO-комната ещё не готова',
  'pro.not_ready_message': 'Владелец должен сначала активировать её.',
  'pro.suspended_title': 'Эта PRO-комната сейчас недоступна',
  'pro.suspended_message':
    'Обратитесь к владельцу комнаты. Если вы владелец комнаты, напишите на contact@musixquare.com.',
  'pro.suspended_link_message':
    'Эту ссылку больше нельзя использовать. Если нужна новая ссылка, напишите на contact@musixquare.com.',
  'pro.loading': 'Загрузка PRO-комнаты...',
  'pro.reconnecting': 'Повторное подключение...',
  'pro.connecting_server': 'Подключение к серверу...',
  'pro.pin_title': 'Пароль комнаты',
  'pro.pin_message': 'Введите 8-значный пароль этой PRO-комнаты.',
  'pro.pin_retry_message': 'Неверный пароль',
  'pro.pin_owner_login': 'Войти как владелец комнаты',
  'pro.pin_owner_login_other_account': 'С этим аккаунтом нельзя войти без пароля',
  'pro.pin_change_title': 'Изменить пароль комнаты',
  'pro.pin_change_message': 'Задайте новый 8-значный пароль.',
  'pro.pin_changed': 'Пароль комнаты изменён',
  'pro.pin_enable_title': 'Задать пароль комнаты',
  'pro.pin_enabled': 'Пароль комнаты задан',
  'pro.pin_members_title': 'Что сделать с текущими участниками?',
  'pro.pin_members_keep': 'Оставить всех',
  'pro.pin_members_keep_detail':
    'Пароль нужно будет ввести только устройствам, которые входят заново или впервые.',
  'pro.pin_members_reenter': 'Все входят заново',
  'pro.pin_members_reenter_detail':
    'Всем нужно будет войти снова, в том числе вашим другим устройствам. Рекомендуется, если нужно сразу удалить незнакомых людей.',
  'pro.pin_enabled_removed_title': 'Для комнаты задан пароль',
  'pro.pin_enabled_removed_message':
    'Владелец комнаты задал пароль для этой комнаты. Введите его, чтобы войти снова.',
  'pro.pin_changed_removed_title': 'Пароль комнаты изменён',
  'pro.pin_changed_removed_message':
    'Владелец комнаты изменил пароль. Введите новый пароль, чтобы войти снова.',
  'pro.pin_owner_removed_message':
    'На другом вашем устройстве задан новый пароль комнаты, поэтому это устройство тоже вышло из комнаты. Как владелец комнаты вы можете войти снова без пароля.',
  'pro.removed_title': 'Вы удалены из комнаты',
  'pro.removed_message': 'Владелец комнаты или администратор удалил вас из этой комнаты.',
  'pro.device_removed_message':
    'Другое устройство, вошедшее в ваш аккаунт, отключило это устройство от комнаты.',
  'pro.owner_only': 'Это может сделать только владелец комнаты',
  'pro.transfer_done_title': 'Теперь вы владелец этой комнаты',
  'pro.transfer_done_message':
    'Пароль комнаты отключён, поэтому войти может любой, у кого есть код приглашения. При необходимости задайте пароль комнаты на вкладке «Связь».',
  'pro.connect_failed': 'Не удалось подключиться к PRO-комнате',
  'pro.maintenance_notice': 'Идёт техобслуживание сервиса',
  'pro.track_load_failed': 'Не удалось загрузить материал',
  'pro.room_full': 'Эта PRO-комната заполнена',
  'pro.room_full_detail':
    'Может быть до 100 устройств, включая устройство владельца\nОдно место всегда остаётся за владельцем',
  'pro.join_rate_limited':
    'Слишком много попыток войти в комнату\nПовторите попытку через {{count}} мин',
  'pro.join_rate_limited_later':
    'Слишком много попыток войти в комнату\nПовторите попытку чуть позже',
  'pro.active_tab_title': 'Сохранилось предыдущее подключение',
  'pro.active_tab_message':
    'Если продолжить здесь, предыдущее подключение будет завершено. Загрузки и трансляция системного звука там тоже прекратятся.',
  'pro.active_tab_replaced': 'Эта PRO-комната уже открыта в другой вкладке',
  'pro.use_this_tab': 'Продолжить тут',
  'pro.upload.retry_unavailable': 'Загрузку больше нельзя завершить. Начните новую загрузку.',
  'pro.upload.failed_retryable': 'Не удалось завершить загрузку. Попробуйте ещё раз.',
  'pro.upload.maintenance': 'Сейчас идёт техобслуживание сервиса. Повторите попытку чуть позже.',
  'pro.upload.empty_file': 'Нельзя загрузить пустой файл.',
  'pro.upload.file_too_large': 'Превышен лимит 200 МБ на файл.',
  'pro.upload.quota_exceeded':
    'В PRO-комнате недостаточно места. Удалите несколько материалов и попробуйте ещё раз.',
  'pro.upload.playlist_full':
    'Плейлист заполнен. Удалите несколько материалов и попробуйте ещё раз.',
  'pro.upload.room_capacity':
    'В эту PRO-комнату больше нельзя добавить материалы. Удалите несколько материалов и попробуйте ещё раз.',
  'pro.upload.room_state_limit':
    'Эта PRO-комната сейчас не может принять больше изменений. Повторите попытку чуть позже.',
  'pro.upload.pending_limit':
    'В этой PRO-комнате слишком много незавершённых загрузок. Повторите попытку чуть позже.',
  'pro.upload.playlist_switched':
    'До завершения загрузки активным стал другой плейлист. Начните новую загрузку.',
  'pro.upload.permission_required': 'Требуется право на управление медиа.',
  'pro.upload.confirming': 'Завершение загрузки {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Загрузка материалов {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Некоторые материалы не удалось загрузить',
  'pro.upload.all_failed_title': 'Загрузка не удалась',
  'pro.upload.batch_failed_message':
    'Не удалось загрузить {{failed}} из {{total}} выбранных материалов.',
  'pro.upload.cancel_file': 'Отменить загрузку {{name}}',
  'pro.upload.confirming_file': 'Завершение загрузки {{name}}',
  'pro.downloading': 'Загрузка файла...',
  'pro.playlist_changing': 'Обновление плейлиста...',
  'pro.quota_exceeded': 'В PRO-комнате исчерпан лимит хранилища 1 ГБ',
  'pro.file_too_large': 'Этот файл превышает лимит 200 МБ на файл',
  'pro.room_state_limit':
    'Эта PRO-комната сейчас не может принять больше изменений\nПовторите попытку чуть позже',

  // ─── HTML Blocks (used with data-i18n-html) ────────────────────
  'help.install_app_html':
    'Нравится MUSIXQUARE? Вы можете установить его как приложение.<ul class="help-list"><li><strong>iOS:</strong> Поделиться → Добавить на экран «Домой»</li><li><strong>Android:</strong> Меню → Установить приложение</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Значок установки в адресной строке</li><li><strong>macOS (Safari):</strong> Поделиться → Добавить в Dock</li></ul>',
  'help.local_recommended_html':
    'Совместное использование аудио наиболее стабильно в одной сети.<ul class="help-list"><li>Удалённым участникам доступны те же функции, но размер одного файла ограничен 200 МБ, а трансляция системного звука автоматически завершается через 2 часа.</li><li>Удалённые участники подключаются через интернет, поэтому в зависимости от сети звук может запаздывать или не доходить.</li><li>VPN или сеть с ограничениями может сделать соединение нестабильным.</li></ul>',
  'setup.how_to_connect_html':
    'Введите <strong>6-значный код</strong> хоста для подключения.<ul class="help-list"><li><strong>Хост:</strong> «Создать комнату» → посмотреть код</li><li><strong>Участник:</strong> «Войти в комнату» → ввести код</li><li>Можно подключить до <strong>100 устройств, включая хоста</strong>.</li></ul>',
  'player.play_speakers_html':
    'Каждый участник выбирает <strong>роль</strong>.<ul class="help-list"><li><strong>Центр:</strong> левый и правый звук вместе (по умолчанию)</li><li><strong>Левый:</strong> только левый звук</li><li><strong>Правый:</strong> только правый звук</li><li><strong>Басы:</strong> только низкие звуки</li></ul>Роли можно изменить в любое время в <strong>Настройках</strong>.',
  'player.play_media_action_html':
    'Выбирать медиа могут хост или владелец комнаты и администраторы с правом «Управление медиа».<ul class="help-list"><li><strong>Открыть локальный файл:</strong> выберите музыкальные файлы на своём устройстве. Они точно синхронизируются.</li><li><strong>YouTube:</strong> выберите видео или плейлист. Разделение левого и правого звука и звуковые эффекты недоступны.</li><li><strong>Системный звук:</strong> только для хоста или владельца комнаты, на компьютере в браузере на базе Chromium. Можно подключить до 4 устройств, включая то, которое транслирует звук.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Код введён, но подключиться не удаётся:</strong> проверьте код и повторите попытку чуть позже. Корпоративные, школьные сети и VPN могут ограничивать подключение.</li><li><strong>Нестабильное соединение:</strong> локальным участникам стоит находиться ближе к роутеру, а удалённым следует использовать стабильное интернет-соединение.</li><li><strong>Нет звука:</strong> увеличьте громкость на устройстве и в приложении. На iPhone отключите также бесшумный режим.</li><li><strong>Устройства звучат вразнобой:</strong> нажмите «Синхр.». Если какое-то устройство всё ещё отстаёт или опережает другие, настройте его значение в открывшемся окне.</li><li><strong>Другие проблемы:</strong> проверьте состояние сети и перезапустите приложение на всех устройствах. Работает ли сервис, можно узнать на <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">странице статуса</a>. Ответы на другие вопросы ищите в разделе <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">часто задаваемых вопросов</a> или напишите нам по адресу внизу страницы.</li></ul>',
  'chat.peer_connected': '{{name}} присоединяется к комнате',
  'chat.peers_connected': 'Присоединилось участников: {{count}}',
  'chat.tracks_added': 'Добавлено материалов: {{count}} ({{name}})',
  'chat.track_added_named': 'Добавлен 1 материал: {{title}} ({{name}})',
  'chat.tracks_added_named': 'Добавлено материалов: {{count}}, включая {{title}} ({{name}})',
  'chat.peer_disconnected': '{{name}} покидает комнату',
  'chat.peer_renamed': '{{old}} теперь использует псевдоним {{name}}',
  'chat.peers_disconnected': 'Покинуло комнату участников: {{count}}',
  'chat.participant_connection_unstable_recovering':
    'Соединение участника {{name}} нестабильно. Пытаемся восстановить.',
  'chat.empty_html': 'Сообщений пока нет.<br>Напишите первое сообщение!',
  'chat.msg_truncated': 'Сообщение сокращено до {{max}} символов',
  'chat.limit_remaining': 'Осталось символов: {{count}}',
  'chat.limit_reached': 'Достигнута максимальная длина сообщения',
  'chat.scroll_to_bottom': 'Прокрутить вниз',
  'setup.invite_share_desc_html':
    'Подключите несколько устройств по беспроводной сети,<br>чтобы создать мощную аудиосистему.<br>Используйте 6-значный код приглашения для подключения.',
  'setup.play_together_desc_html':
    'Когда хост воспроизводит материал,<br>все подключённые устройства воспроизводят звук синхронно.<br>Нажмите кнопку синхронизации, чтобы звук совпал.',
  'setup.spatial_audio_desc_html':
    'Установите роль для каждого устройства.<br>Воспроизводите левый и правый каналы раздельно<br>и ощутите глубокий бас с сабвуфером.',
  'setup.advanced_audio_desc_html':
    'Примените настройки хоста ко всей системе:<br>реверберацию, эквалайзер, виртуальные эффекты<br>и многое другое.',
  'youtube.enter_link_desc_html': 'Закрытые видео и плейлисты воспроизвести нельзя.',

  // ─── System Audio Sharing ─────────────────────────────────────
  'system_audio.button': 'Системный звук',
  'system_audio.button_preparing': 'Подготовка трансляции...',
  'system_audio.host_tab_only_tip': 'Только из вкладки, в которой была создана комната',
  'system_audio.sharing': 'Трансляция системного звука',
  'system_audio.receiving': 'Приём системного звука',
  'system_audio.owner_active': '{{name}} транслирует системный звук',
  'system_audio.host_active': 'Хост транслирует системный звук',
  'system_audio.owner_preparing': '{{name}} готовится к трансляции системного звука',
  'system_audio.pro_preparing': 'Подготовка трансляции системного звука',
  'system_audio.pro_releasing':
    'Ваша прошлая трансляция ещё завершается\nПопробуйте ещё раз чуть позже',
  'system_audio.pro_publish_failed': 'Не удалось начать трансляцию системного звука',
  'system_audio.connection_unstable':
    'Соединение системного звука участника {{name}} нестабильно\nПытаемся восстановить его',
  'system_audio.capture_denied': 'Трансляция звука была отменена',
  'system_audio.no_audio_track':
    'В окне трансляции не был включён звук\nВключите его и попробуйте ещё раз',
  'system_audio.no_audio_window':
    'Не удалось получить звук из этого окна\nВыберите вкладку браузера или весь экран',
  'system_audio.stop': 'Остановить трансляцию',
  'system_audio.stop_compact': 'Стоп',
  'system_audio.started':
    'Системный звук может воспроизводиться с небольшой задержкой\nУбавьте громкость этого компьютера до минимума',
  'system_audio.stopped':
    'Трансляция системного звука завершена\nВоспроизведение плейлиста возобновлено',
  'system_audio.ended': 'Трансляция системного звука завершена',
  'system_audio.host_channel_locked':
    'Невозможно изменить роли динамиков во время трансляции системного звука',
  'system_audio.effects_guest_only':
    'Трансляция системного звука активна\nЗвуковые эффекты применяются только к устройствам участников',
  'system_audio.volume_guest_only':
    'Трансляция системного звука активна\nГромкость приложения применяется только к устройствам участников',
  'system_audio.desktop_only':
    'Доступно только на компьютере в браузере на базе Chromium (Chrome, Edge и др.)',
  'system_audio.desktop_only_tip': 'Доступно только на компьютере в браузере на базе Chromium',
  'system_audio.receive_failed':
    'Не удалось принять системный звук\nПопросите хоста перезапустить трансляцию',
  'system_audio.listener_unreached':
    'Некоторые устройства не получают системный звук\nОстановите трансляцию и запустите её снова',
  'system_audio.remote_receive_limit':
    'Приём системного звука остановлен через 2 часа\nВойдите в комнату заново, чтобы продолжить прослушивание',
  'system_audio.device_limit':
    'Системный звук доступен максимум для {{count}} устройств\nЭто устройство входит в это число',
  'system_audio.device_limit_stopped':
    'Трансляция системного звука остановлена\nПодключено больше {{count}} устройств',
  'system_audio.duration_limit_stopped': 'Трансляция автоматически завершилась\nчерез 2 часа',
  'system_audio.duration_limit_soon': 'Трансляция автоматически завершится\nчерез 5 минут',
  'system_audio.connection_lost_stopped':
    'Соединение потеряно, трансляция системного звука завершена\nЧтобы продолжить, запустите трансляцию снова',
  'system_audio.owner_only_stopped':
    'Трансляция системного звука завершена\nТранслировать его может только владелец комнаты',

  // ─── Legal ────────────────────────────────────────────────────────
  'legal.title': 'Информация о сервисе',
  'legal.content_html':
    '<strong>Политика конфиденциальности</strong><br><span data-legal-standard-storage>В одной сети содержимое сеанса обычно передаётся напрямую между устройствами. Сервер сигналинга недолго обрабатывает данные для работы комнаты, аутентификации и переподключения; часть данных передаётся через Cloudflare, если участники находятся в разных сетях или их много. Файлы для участников из других сетей до 24 часов хранятся в закрытом хранилище Cloudflare; только участники комнаты могут скачивать их в течение ограниченного времени. MUSIXQUARE получает доступ к данным, анализирует или хранит их только для предоставления, работы и защиты сервиса.</span><span data-legal-pro-storage>В PRO-комнатах Cloudflare хранит необходимое для работы состояние сеанса, участников, плейлиста, воспроизведения и загрузок. Оригиналы файлов плейлиста хранятся в закрытом хранилище Cloudflare; скачать их по URL с коротким сроком действия могут только участники комнаты. Файлы удаляются, когда администратор убирает их из плейлиста или оператор удаляет данные комнаты. MUSIXQUARE получает доступ к данным, анализирует или хранит их только для предоставления, работы и защиты сервиса.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Узнать больше</a><br><br><strong>Предупреждение об авторских правах</strong><br>Материалы, распространяемые через MUSIXQUARE, принадлежат их законным правообладателям. Функции совместного использования системного звука и файлов предназначены для личного использования. Пользователи несут ответственность за несанкционированное распространение или публичную передачу материалов, защищённых авторским правом. Совместный просмотр YouTube использует официальный способ воспроизведения; учёт просмотров и обработка прав осуществляются в соответствии с политикой сервиса и настройками правообладателей. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Узнать больше</a><br><br><strong>Ограничение ответственности</strong><br>MUSIXQUARE предоставляется бесплатно. Некоторые функции зависят от внешних сервисов, таких как YouTube или Cloudflare, поэтому при изменениях или сбоях в этих сервисах могут возникать временные ограничения. Синхронизация звука в реальном времени и качество удалённого общего доступа во многом зависят от стабильности сети, настроек браузера и производительности устройства. При отсутствии Wi-Fi-соединения может взиматься плата за мобильный интернет-трафик в соответствии с тарифами вашего оператора. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Узнать больше</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">О нас</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Статус</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">История</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Дизайн</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Перевод</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default ru;

export const pluralMessages = {
  'playlist.selected_count': {
    one: 'Выбрано: {{count}}',
    few: 'Выбрано: {{count}}',
    many: 'Выбрано: {{count}}',
  },
  'playlist.slot_tracks': {
    one: '{{count}} материал',
    few: '{{count}} материала',
    many: '{{count}} материалов',
  },
  'playlist.move_title': {
    one: 'Переместить {{count}} материал',
    few: 'Переместить {{count}} материала',
    many: 'Переместить {{count}} материалов',
  },
  'connect.administrator_list': {
    one: '{{count}} администратор',
    few: '{{count}} администратора',
    many: '{{count}} администраторов',
  },
  'connect.device_list': {
    one: 'Подключено {{count}} устройство',
    few: 'Подключено {{count}} устройства',
    many: 'Подключено {{count}} устройств',
  },
  'demo.session_body_connected': {
    one: 'Сейчас подключено {{count}} устройство.\nНазначьте роль этому устройству.',
    few: 'Сейчас подключено {{count}} устройства.\nНазначьте роль каждому устройству.',
    many: 'Сейчас подключено {{count}} устройств.\nНазначьте роль каждому устройству.',
  },
  'chat.cmd_slowmode_on': {
    one: 'Медленный режим: одно сообщение в {{sec}} секунду',
    few: 'Медленный режим: одно сообщение в {{sec}} секунды',
    many: 'Медленный режим: одно сообщение в {{sec}} секунд',
  },
  'chat.cmd_slowmode_wait': {
    one: 'Подождите {{sec}} секунду перед отправкой следующего сообщения',
    few: 'Подождите {{sec}} секунды перед отправкой следующего сообщения',
    many: 'Подождите {{sec}} секунд перед отправкой следующего сообщения',
  },
  'chat.tracks_added': {
    one: 'Добавлен {{count}} материал ({{name}})',
    few: 'Добавлено {{count}} материала ({{name}})',
    many: 'Добавлено {{count}} материалов ({{name}})',
  },
  'chat.tracks_added_named': {
    one: 'Добавлен {{count}} материал, включая {{title}} ({{name}})',
    few: 'Добавлено {{count}} материала, включая {{title}} ({{name}})',
    many: 'Добавлено {{count}} материалов, включая {{title}} ({{name}})',
  },
  'chat.peers_connected': {
    one: 'Присоединился {{count}} участник',
    few: 'Присоединились {{count}} участника',
    many: 'Присоединились {{count}} участников',
  },
  'chat.peers_disconnected': {
    one: 'Комнату покинул {{count}} участник',
    few: 'Комнату покинули {{count}} участника',
    many: 'Комнату покинули {{count}} участников',
  },
  'toast.devices_disconnected': {
    one: 'Отключилось {{count}} устройство',
    few: 'Отключились {{count}} устройства',
    many: 'Отключились {{count}} устройств',
  },
  'toast.added_tracks': {
    one: 'Добавлен {{count}} материал',
    few: 'Добавлено {{count}} материала',
    many: 'Добавлено {{count}} материалов',
  },
  'toast.deleted_tracks': {
    one: 'Удалён {{count}} материал',
    few: 'Удалено {{count}} материала',
    many: 'Удалено {{count}} материалов',
  },
  'toast.copied_tracks': {
    one: 'Скопирован {{count}} материал',
    few: 'Скопировано {{count}} материала',
    many: 'Скопировано {{count}} материалов',
  },
  'toast.moved_tracks': {
    one: 'Перемещён {{count}} материал',
    few: 'Перемещено {{count}} материала',
    many: 'Перемещено {{count}} материалов',
  },
  'toast.unsupported_files_excluded': {
    one: 'Пропущен {{count}} неподдерживаемый файл',
    few: 'Пропущено {{count}} неподдерживаемых файла',
    many: 'Пропущено {{count}} неподдерживаемых файлов',
  },
  'dialog.file_drop.message': {
    one: 'Добавить {{count}} файл?',
    few: 'Добавить {{count}} файла?',
    many: 'Добавить {{count}} файлов?',
  },
  'dialog.file_drop.unsupported_notice': {
    one: '{{count}} неподдерживаемый файл не будет добавлен.',
    few: '{{count}} неподдерживаемых файла не будут добавлены.',
    many: '{{count}} неподдерживаемых файлов не будут добавлены.',
  },
  'dialog.return_home_uploads': {
    one: 'Загрузка {{count}} материала будет отменена.',
    few: 'Загрузка {{count}} материалов будет отменена.',
    many: 'Загрузка {{count}} материалов будет отменена.',
  },
  'pro.join_rate_limited': {
    one: 'Слишком много попыток войти в комнату\nПовторите попытку через {{count}} минуту',
    few: 'Слишком много попыток войти в комнату\nПовторите попытку через {{count}} минуты',
    many: 'Слишком много попыток войти в комнату\nПовторите попытку через {{count}} минут',
  },
  'dialog.room_password_rate_limited': {
    one: 'Вы слишком много раз ввели неверный пароль\nПовторите попытку через {{count}} минуту',
    few: 'Вы слишком много раз ввели неверный пароль\nПовторите попытку через {{count}} минуты',
    many: 'Вы слишком много раз ввели неверный пароль\nПовторите попытку через {{count}} минут',
  },
} satisfies LocalePluralMessages;
