/**
 * MUSIXQUARE — Terjemahan Bahasa Melayu (Malaysia)
 *
 * Meliputi setiap kekunci yang ditakrifkan dalam ko.ts.
 * TypeScript memastikan kelengkapannya melalui Record<I18nKey, string>.
 */

import type { I18nKey } from './ko.ts';

const ms: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Jadikan telefon, tablet dan komputer sebagai satu sistem audio tanpa wayar yang disegerakkan. Mainkan muzik, YouTube dan audio sistem bersama-sama dalam pelayar tanpa pemasangan.',
  'app.start_failed': 'Aplikasi tidak dapat dimulakan',
  'app.start_failed_hint': 'Sila periksa sambungan internet anda dan cuba lagi.',
  'app.javascript_title': 'Dayakan JavaScript',
  'app.javascript_required':
    'MUSIXQUARE memerlukan JavaScript. Dayakan JavaScript dalam tetapan pelayar anda dan cuba lagi.',

  // ─── Umum ────────────────────────────────────────────────────────
  'common.ok': 'OK',
  'common.cancel': 'Batal',
  'common.delete': 'Padam',
  'common.close': 'Tutup',
  'common.skip_to_content': 'Langkau ke kandungan',
  'common.skip_to_chat': 'Langkau ke sembang',
  'common.skip_to_settings': 'Langkau ke tetapan',
  'common.reset': 'Set semula',
  'common.clear_input': 'Kosongkan input',
  'common.refresh': 'Muat semula',
  'common.retry': 'Cuba lagi',
  'common.later': 'Nanti',
  'common.next': 'Seterusnya',
  'common.start': 'Mula',
  'common.info': 'Maklumat',
  'common.stay': 'Kekal',
  'common.leave': 'Keluar',
  'common.stop': 'Henti',
  'common.pause': 'Jeda',
  'setup.carousel_pause': 'Jeda pertukaran slaid automatik',
  'setup.carousel_dot_aria': 'Slaid {{current}} daripada {{total}}',
  'common.message': 'Mesej',
  'common.mix': 'Campuran',
  'common.wait': 'Sila tunggu...',
  'common.guest': 'Tetamu',
  'common.help': 'Bantuan',
  'common.increase': 'Tambah',
  'common.decrease': 'Kurangkan',
  'common.done': 'Selesai',
  'common.sync': 'Segerak',
  'common.on': 'Hidup',
  'common.off': 'Mati',

  'screensaver.back': 'Kembali ke MUSIXQUARE',
  'screensaver.turn_on': 'Hidupkan penyelamat skrin',
  'screensaver.name': 'Penyelamat skrin',

  // ─── Akaun ───────────────────────────────────────────────────────
  'account.login_title': 'Log masuk',
  'account.login_cancelled': 'Log masuk dibatalkan',
  'account.login_failed': 'Tidak dapat log masuk\nSila cuba lagi',
  'account.login_popup_blocked':
    'Pelayar anda menyekat tetingkap log masuk\nBenarkan tetingkap timbul, kemudian cuba lagi',
  'account.session_ended': 'Log masuk anda telah tamat\nSila log masuk semula',
  'account.welcome_back': 'Selamat kembali\n{{name}}',
  'account.login_message':
    'Log masuk dengan Google untuk mengekalkan nama panggilan anda di semua bilik. Anda boleh meneruskan tanpa log masuk.',
  'account.login_message_nickname': 'Log masuk dengan Google untuk menukar nama panggilan anda.',
  'account.google_continue': 'Teruskan dengan Google',
  'account.terms': 'Terma',
  'account.privacy': 'Privasi',
  'account.unavailable':
    'Log masuk tidak tersedia buat sementara waktu. Anda boleh meneruskan tanpanya.',
  'account.still_unavailable': 'Log masuk masih tidak tersedia\nSila cuba lagi nanti',
  'account.account_title': 'Akaun',
  'account.stats_sessions_label': 'Sesi disertai',
  'account.stats_listening_label': 'Masa mendengar',
  'account.stats_tracks_label': 'Media dimainkan',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} saat',
  'account.stats_minutes_value': '{{minutes}} min',
  'account.stats_hours_minutes_value': '{{hours}} jam {{minutes}} min',
  'account.change_nickname': 'Tukar nama panggilan',
  'account.logout': 'Log keluar',
  'account.delete_account': 'Padam akaun',
  'account.nickname_title': 'Tetapkan nama panggilan',
  'account.nickname_message': 'Pilih nama panggilan yang akan anda gunakan di MUSIXQUARE.',
  'account.nickname_placeholder': 'Nama panggilan',
  'account.nickname_hint': 'Gunakan sehingga 12 aksara',
  'account.nickname_required': 'Masukkan nama panggilan',
  'account.nickname_whitespace':
    'Nama panggilan tidak boleh mengandungi ruang atau aksara halimunan',
  'account.nickname_taken': 'Nama panggilan itu sudah digunakan',
  'account.nickname_saved': 'Nama panggilan ditukar kepada {{name}}',
  'account.action_failed': 'Tidak dapat mengemas kini akaun anda\nSila cuba lagi',
  'account.logout_failed': 'Tidak dapat log keluar\nSila cuba lagi',
  'account.delete_confirm_title': 'Padam akaun anda?',
  'account.delete_confirm_message':
    'Nama panggilan, sesi log masuk, statistik mendengar dan kebenaran bilik yang dipautkan dengan akaun anda akan dipadamkan. Jika anda memiliki bilik PRO, bilik itu akan ditutup serta-merta untuk semua orang dan anda tidak boleh membukanya semula sendiri. Kandungan yang dikongsi dalam bilik tertakluk pada dasar penyimpanan bilik tersebut.',
  'account.deleting': 'Akaun anda sedang dipadamkan',
  'account.delete_pending':
    'Akaun anda sedang dipadamkan\nKebenaran PRO sedang dibersihkan dengan selamat dan pemadaman akan selesai secara automatik',
  'account.deleted': 'Akaun anda telah dipadamkan',
  'account.delete_failed':
    'Tidak dapat mengesahkan sama ada akaun anda telah dipadamkan\nBuka semula tetingkap akaun sebentar lagi untuk menyemak',
  'common.previous': 'Slaid sebelumnya',
  'common.next_desc': 'Slaid seterusnya',
  'common.volume_percent': 'Kelantangan: {{val}}%',
  'common.youtube_device_volume':
    'Gunakan butang kelantangan peranti untuk melaraskan kelantangan YouTube',
  'common.muted': 'Dibisukan',
  'common.original': 'Asal',
  'common.left': 'Kiri',
  'common.right': 'Kanan',
  'common.woofer': 'Wufer',
  'common.revoke': 'Tarik balik',
  'common.system': 'Sistem',
  'common.unknown': 'Tidak diketahui',
  'common.youtube_video': 'Video YouTube',
  'common.peer': 'Peserta',

  // ─── Navigasi ────────────────────────────────────────────────────
  'nav.home': 'Utama',
  'nav.home_new_chat': 'Utama, mesej sembang baharu',
  'nav.playlist': 'Senarai Main',
  'nav.settings': 'Tetapan',
  'nav.help': 'Bantuan',
  'nav.connect': 'Sambung',
  'nav.main_menu': 'Menu utama',
  'nav.playlist_compact': 'Senarai',
  'nav.connect_compact': 'Sambung',
  'nav.settings_compact': 'Tetapan',
  'nav.go_home': 'Pergi ke Laman Utama',

  // ─── Pemain ──────────────────────────────────────────────────────
  'player.no_media': 'Tiada media sedang dimainkan',
  'player.select_file_hint': 'Pilih fail atau semak senarai main',
  'player.wait_for_media_hint': 'Media yang dimulakan akan segerak di sini',
  'player.visualizer': 'Pemapar audio',
  'player.seek': 'Kedudukan main balik',
  'player.seek_unavailable_system_audio':
    'Kedudukan main balik tidak boleh diubah semasa audio sistem dikongsi',
  'player.live': 'Langsung',
  'player.go_live': 'Pergi ke siaran langsung',
  'player.volume': 'Kelantangan',
  'player.toggle_mute': 'Bisukan',
  'player.fullscreen': 'Skrin penuh',
  'player.prev_track': 'Trek sebelumnya',
  'player.next_track': 'Trek seterusnya',
  'player.play_aria': 'Main',
  'player.repeat_off_aria': 'Ulang dimatikan',
  'player.repeat_all_aria': 'Ulang semua trek',
  'player.repeat_one_aria': 'Ulang trek semasa',
  'player.syncing_aria': 'Sedang disegerakkan',
  'player.playback_control_required_tip': 'Kebenaran mengawal main balik diperlukan',
  'player.media_management_required_tip': 'Kebenaran mengurus media diperlukan',
  'player.not_ready_tip': 'Belum sedia',
  'player.track_unplayable_tip': 'Trek ini tidak dapat dimainkan',
  'player.volume_locked_tip': 'Matikan penyegerakan tetapan untuk menukar peranti ini sahaja',
  'player.playback_control_checking_tip': 'Menyemak kebenaran mengawal main balik',
  'player.media_management_checking_tip': 'Menyemak kebenaran mengurus media',
  'player.admin_permission_checking_tip': 'Menyemak kebenaran pentadbir',
  'player.shuffle_mode': 'Rawak',
  'player.sync_compact': 'Segerak',
  'player.sync_aria': 'Segerak',
  'player.syncing_compact': 'Segerak…',
  'player.play_media': 'Mainkan media',
  'player.play_media_compact': 'Media',
  'player.play_media_action': 'Mainkan media',
  'player.add_media': 'Tambah media',
  'player.play_start': 'Tambah ke senarai main',
  'player.select_media': 'Pilih media untuk dimainkan',
  'player.play_together': 'Main Secara Segerak',
  'player.play_speakers': 'Gunakan sebagai Pembesar Suara',
  'player.auto_sync_label': 'Auto (ms)',
  'player.manual_sync_label': 'Penyegerakan manual (ms)',
  'player.manual_sync_hint': 'Tekan + jika bunyi peranti ini lewat, atau - jika terlalu awal',

  // ─── Senarai Main ────────────────────────────────────────────────
  'playlist.jump_to_current': 'Lompat ke trek yang sedang dimainkan',
  'playlist.item_tracks_aria': 'Trek dalam {{title}}',
  'playlist.reorder_handle': 'Susun semula {{title}}, kedudukan {{position}}',
  'playlist.move_up': 'Alih ke atas',
  'playlist.move_down': 'Alih ke bawah',
  'playlist.reorder_position': '{{title}}, kedudukan {{position}} daripada {{total}}',
  'playlist.reorder_lifted':
    'Diangkat. {{title}}, kedudukan {{position}} daripada {{total}}. Alihkan dengan kekunci anak panah atau butang Alih ke atas dan Alih ke bawah, kemudian tekan pemegang sekali lagi untuk meletakkannya.',
  'playlist.reorder_dropped': 'Diletakkan. {{title}}, kedudukan {{position}} daripada {{total}}',
  'playlist.reorder_cancelled':
    'Penyusunan semula dibatalkan. {{title}}, kedudukan {{position}} daripada {{total}}',
  'playlist.reorder_failed': 'Tidak dapat mengalihkan trek',
  'playlist.repeat_all': 'Ulang semua trek dihidupkan',
  'playlist.repeat_one': 'Ulang trek semasa dihidupkan',
  'playlist.repeat_off': 'Ulang dimatikan',
  'playlist.shuffle_on': 'Rawak dihidupkan',
  'playlist.shuffle_off': 'Rawak dimatikan',
  'playlist.empty_hint': 'Belum ada media',
  'playlist.loading_info': 'Memuatkan maklumat trek...',
  'playlist.sub_load_failed': 'Tidak dapat memuatkan maklumat video. Tekan untuk cuba lagi',
  'playlist.select_track': 'Pilih {{title}}',
  'playlist.select_mode_hint': 'Pilih trek ini dan masuk ke mod pemilihan',
  'playlist.deselect_all': 'Nyahpilih semua',
  'playlist.select_all': 'Pilih semua',
  'playlist.selected_count': '{{count}} dipilih',
  'playlist.slots_title': 'Berbilang senarai main',
  'playlist.slots_subtitle':
    'Anda boleh menggunakan beberapa senarai main untuk bertukar antara set trek dengan pantas.',
  'playlist.slot_tracks': '{{count}} trek',
  'playlist.move_title': 'Alihkan {{count}} trek',
  'playlist.copy_action': 'Salin',
  'playlist.move_action': 'Alihkan',
  'playlist.video_fallback': 'Memuatkan...',
  'playlist.track_fallback': 'Trek {{idx}}',
  'playlist.video_number': 'Video {{idx}}',
  'playlist.deferred_load_hint': 'Mainkan untuk memuatkan senarai penuh trek',
  'playlist.host_answer_pending':
    'Menunggu respons daripada peranti hos\nPermintaan anda mungkin dilaksanakan kemudian',
  'playlist.queue_full': 'Senarai main sudah penuh',
  'playlist.mutation_retry': 'Senarai main telah berubah\nSila cuba lagi',
  'transfer.host_busy': 'Hos sedang memproses fail lain\nCuba lagi sebentar nanti',

  // ─── Peranan ─────────────────────────────────────────────────────
  'role.center_placement': 'Letakkan peranti di tengah',
  'role.left_placement': 'Letakkan peranti di sebelah kiri',
  'role.right_placement': 'Letakkan peranti di sebelah kanan',
  'role.subwoofer_placement': 'Letakkan peranti di tempat bunyi bass tersebar dengan baik',

  // ─── Tetapan ─────────────────────────────────────────────────────
  'settings.theme': 'Tema',
  'settings.ui_sounds': 'Bunyi UI',
  'settings.sync_settings': 'Penyegerakan tetapan',
  'settings.sync_settings_desc':
    'Peranti yang menghidupkan tetapan ini akan menyegerakkan kelantangan dan kesan audio.',
  'settings.audio_locked_desc': 'Matikan penyegerakan tetapan untuk menukar peranti ini sahaja.',
  'settings.audio_lock_checking_desc': 'Menyemak kebenaran pentadbir.',
  'settings.virtual_effects_title': 'Kesan maya',
  'settings.virtual_effects_desc':
    'Gunakan kesan tersintesis pada audio. Ini mungkin menyebabkan herotan yang ketara.',
  'settings.virtual_effect_bass': 'Bass',
  'settings.virtual_effect_treble': 'Trebel',
  'settings.virtual_effect_surround': 'Keliling',
  'settings.language_desc': 'Pilih bahasa atau ikuti bahasa sistem anda.',
  'settings.theme_desc': 'Pilih tema cerah atau gelap.',
  'player.visualizer_mode_hint': 'Pilih cara bunyi dipaparkan.',
  'player.visualizer_help':
    'Tekan pemapar audio di Laman Utama untuk bertukar antara bulatan dengan spektrum.',
  'settings.ui_sounds_desc':
    'Hidupkan atau matikan bunyi pemberitahuan, masuk, keluar dan sentuhan.',
  'settings.reverb_desc': 'Laraskan gema dan resonans bunyi.',
  'settings.eq_desc': 'Laraskan ton bunyi. Gunakannya bersama kawalan kelantangan.',
  'settings.surround_desc': 'Tingkatkan pemisahan untuk bunyi yang lebih mengasyikkan.',
  'settings.bass_desc': 'Sintesis frekuensi rendah untuk hentaman yang lebih kuat.',
  'settings.exciter_desc': 'Hasilkan frekuensi ultratinggi untuk bunyi yang lebih jelas.',
  'settings.role_center_desc':
    'Peranti ini berfungsi sebagai pembesar suara tengah.\nLetakkannya di tengah.',
  'settings.role_left_desc':
    'Peranti ini berfungsi sebagai pembesar suara kiri.\nLetakkannya di sebelah kiri.',
  'settings.role_right_desc':
    'Peranti ini berfungsi sebagai pembesar suara kanan.\nLetakkannya di sebelah kanan.',
  'settings.role_subwoofer_desc':
    'Peranti ini berfungsi sebagai subwufer.\nLetakkannya di tempat bunyi bass tersebar dengan baik.',
  'settings.dark': 'Gelap',
  'settings.light': 'Cerah',
  'player.visualizer_circular': 'Bulatan',
  'player.visualizer_spectrum': 'Spektrum',
  'settings.language': 'Bahasa · Language',
  'settings.language_select': 'Pilih',
  'settings.language_system': 'Sistem',
  'settings.language_dialog_title': 'Pilih Bahasa',
  'settings.help_translate': 'Bantu menterjemah',
  'settings.language_select_aria': 'Buka senarai bahasa',
  'settings.language_manual_aria': 'Pilih bahasa secara manual',
  'settings.language_system_aria': 'Gunakan bahasa sistem',
  'settings.advanced_audio': 'Audio lanjutan',
  'settings.spatial_audio': 'Audio ruang',
  'settings.reverb_title': 'Gema',
  'settings.rvb_studio': 'Studio',
  'settings.rvb_arena': 'Arena',
  'settings.rvb_advanced': 'Lanjutan',
  'settings.rvb_off': 'Mati',
  'settings.reverb_mix': 'Campuran gema',
  'settings.reverb_decay': 'Susutan gema',
  'settings.reverb_predelay': 'Pratunda gema',
  'settings.reverb_lowcut': 'Laluan tinggi gema',
  'settings.reverb_highcut': 'Laluan rendah gema',
  'settings.decay_time': 'Masa susutan',
  'settings.predelay': 'Pratunda',

  'settings.eq_title': 'Penyama',
  'settings.eq_band_aria': 'Penyama {{freq}}',
  'settings.eq_bright': 'Terang',
  'settings.eq_warm': 'Hangat',
  'settings.eq_advanced': 'Lanjutan',
  'settings.eq_off': 'Mati',
  'settings.lowpass': 'Laluan rendah',
  'settings.highpass': 'Laluan tinggi',
  'settings.surround_title': 'Keliling Maya',
  'settings.bass_title': 'Bass Maya',
  'settings.exciter_title': 'Trebel Maya',
  'settings.subwoofer_adjust': 'Potongan Subwufer',
  'settings.subwoofer_cutoff': 'Frekuensi Potongan Subwufer',
  'settings.default_0pct': 'Lalai 0%',
  'settings.default_01s': 'Lalai 0.1s',
  'settings.default_20khz': 'Lalai 20.0kHz',
  'settings.default_20hz': 'Lalai 20Hz',
  'settings.default_120hz': 'Lalai 120Hz',
  'settings.default_5s': 'Lalai 5.0s',
  'settings.invite_code': 'Kod jemputan',
  'settings.leave_session': 'Tinggalkan Sesi',
  'connect.rename_reserved': 'Nama panggilan ini dikhaskan',
  'connect.rename_profanity': 'Perkataan tidak sesuai dikesan',
  'settings.invite_share': 'Jemput & Kongsi',
  'settings.subtab.general': 'Umum',
  'settings.subtab.audio': 'Audio',
  'settings.subtab.connect': 'Sambung',
  'settings.subtab.help': 'Bantuan',

  // ─── Sambungan ───────────────────────────────────────────────────
  'connect.qr_title': 'Jemput melalui QR atau Pautan',
  'connect.invite_qr_aria': 'Kod QR jemputan',
  'connect.device_list': '{{count}} Peranti Disambungkan',
  'connect.administrator_list': '{{count}} Pentadbir',
  'connect.room_owner_role': 'Pemilik bilik',
  'connect.administrator_role': 'Pentadbir',
  'connect.administrator_offline': 'Luar talian',
  'connect.administrator_settings_aria': 'Edit kebenaran pentadbir untuk {{name}}',
  'connect.administrator_revoke_aria': 'Tarik balik kebenaran pentadbir daripada {{name}}',
  'connect.administrator_grant_aria': 'Berikan kebenaran pentadbir kepada {{name}}',
  'connect.kick_member_aria': 'Keluarkan {{name}}',
  'connect.kick_device_aria': 'Keluarkan {{name}}',
  'connect.administrator_revoke_title': 'Tarik balik kebenaran pentadbir daripada {{name}}?',
  'connect.administrator_revoke_message': 'Tindakan ini tidak akan mengeluarkannya daripada bilik.',
  'connect.permissions_title': 'Kebenaran {{name}}',
  'connect.permission_media_add': 'Urus media',
  'connect.permission_playback_control': 'Kawalan main balik',
  'connect.permission_members_kick': 'Keluarkan ahli',
  'connect.permission_chat_notice': 'Siarkan notis sembang',
  'connect.permission_inherited': 'Disertakan',
  'connect.kick_member_message': 'Keluarkan semua peranti yang disambungkan sebagai {{name}}?',
  'connect.device_toggle': 'Peranti yang disambungkan untuk {{name}}',
  'connect.device_label': 'Peranti {{platform}} ({{code}})',
  'connect.device_label_other': 'Peranti lain ({{code}})',
  'connect.current_device': 'Peranti semasa',
  'connect.no_session': 'Mulakan sesi terlebih dahulu',
  'connect.generating_qr': 'Menjana kod QR...',
  'connect.qr_load_failed': 'Kod QR tidak dapat dimuatkan',
  'connect.kick_title': 'Keluarkan peranti',
  'connect.kick_member_title': 'Keluarkan peserta',
  'connect.kick_message': 'Keluarkan {{name}} daripada sesi?',
  'connect.kick_yes': 'Keluarkan',
  'connect.kick_no': 'Tidak',
  'connect.kicked_title': 'Dikeluarkan',
  'connect.kicked_message': 'Hos atau pentadbir telah mengeluarkan anda daripada bilik ini.',
  'connect.copy_invite_link': 'Salin pautan jemputan',
  'connect.link_copied': 'Pautan jemputan disalin',
  'connect.code_copied': 'Kod jemputan disalin',
  'connect.room_password_title': 'Kata laluan bilik',
  'connect.room_password_on': 'Kata laluan digunakan',
  'connect.room_password_show': 'Tunjukkan kata laluan',
  'connect.room_password_hide': 'Sembunyikan kata laluan',
  'connect.room_password_copied': 'Kata laluan bilik disalin',
  'connect.room_password_invalid': 'Masukkan 8 digit',
  'connect.room_password_disabled': 'Peserta tidak lagi memerlukan kata laluan bilik',
  'connect.room_password_apply_pending':
    'Kata laluan baharu akan berkuat kuasa sebaik sahaja sambungan pulih',
  'connect.change_not_saved': 'Tetapan bilik telah berubah, jadi tiada apa-apa disimpan',
  'connect.pin_enabled_removed_message':
    'Hos telah menetapkan kata laluan bilik. Masukkan kata laluan untuk menyertai semula.',
  'connect.pin_changed_removed_message':
    'Hos telah menukar kata laluan bilik. Masukkan kata laluan baharu untuk menyertai semula.',
  'connect.signaling_healthy': 'Pelayan bilik dalam talian',
  'connect.signaling_expired': 'Sambungan bilik tamat',
  'connect.signaling_expired_detail':
    'Tempoh untuk menyambung semula ke bilik ini telah tamat.\nMain balik semasa diteruskan. Jika anda menyertai semula, sambungan anda dengan sesi semasa akan diputuskan dan main balik akan berhenti.',
  'connect.signaling_rejoin': 'Sertai semula',
  'connect.signaling_recovering': 'Menyambung semula…',
  'connect.signaling_failed': 'Sambungan pelayan gagal',
  'connect.signaling_recover_action': 'Sambung semula',
  'connect.signaling_recovery_wait': 'Memeriksa pelayan bilik sekali lagi.',
  'connect.signaling_reconnecting': 'Menyambung semula ke pelayan bilik · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Sambungan pelayan bilik dipulihkan.',
  'connect.signaling_exhausted':
    'Pelayan bilik tidak memberikan respons.\nPeserta baharu tidak dapat menyambung.',
  'connect.signaling_exhausted_device':
    'Peranti ini tidak dapat mencapai pelayan bilik.\nSila periksa sambungan internet anda.',
  'connect.signaling_retry': 'Cuba lagi',
  'connect.signaling_restart': 'Mulakan semula sesi',
  'connect.signaling_new_room': 'Mulakan bilik baharu',

  // ─── Persediaan ──────────────────────────────────────────────────
  'setup.host_button': 'Cipta Bilik',
  'setup.guest_button': 'Sertai Bilik',
  'setup.demo_button': 'Ikuti Jelajah',
  'demo.prompt_title': 'Alami MUSIXQUARE',
  'demo.prompt_message': 'Selamat datang! Bersedia untuk jelajah ringkas ciri-ciri kami?',
  'demo.prompt_cta': 'Mulakan Jelajah',
  'demo.prompt_later': 'Nanti',
  'demo.try_later_toast': 'Anda boleh mencubanya pada bila-bila masa melalui tab Bantuan',
  'demo.track_info': 'Maklumat trek',
  'demo.exit': 'Tamatkan Jelajah',
  'demo.credit': 'Trek demo',
  'demo.role_title': 'Tetapkan peranan peranti ini',
  'demo.effects_title': 'Cuba kesan audio',
  'demo.reverb': 'Gema',
  'demo.bass_boost': 'Kuatkan Bass',
  'demo.treble_boost': 'Kuatkan Trebel',
  'demo.surround': 'Keliling',
  'demo.role_bass_short': 'Bass',
  'demo.role_center_short': 'Tengah',
  'demo.step_nav_label': 'Langkah jelajah',
  'demo.step_connect': '1. Sambung',
  'demo.step_role': '2. Peranan',
  'demo.step_effects': '3. Kesan',
  'demo.step_finish': '4. Selesai',
  'demo.session_title': 'Bilik anda: {{code}}',
  'demo.session_subtitle': 'Anda boleh menjemput peranti lain pada bila-bila masa.',
  'demo.session_body_connected':
    '{{count}} peranti kini disambungkan.\nTetapkan peranan bagi setiap peranti.',
  'demo.session_body_alone':
    'Hanya peranti ini disambungkan sekarang.\nJemput peranti lain sekarang.',
  'demo.effects_step_title': 'Hasilkan bunyi premium anda.',
  'demo.effects_step_subtitle':
    'Anda boleh memperhalus tetapan akustik lanjutan ini pada bila-bila masa dalam Tetapan.',
  'demo.finish_step_title': 'Semua sudah siap!',
  'demo.finish_step_subtitle': 'Teruskan dan mula memainkan audio bersama-sama.',
  'demo.track_list_label': 'Senarai trek demo',
  'demo.host_only_exit': 'Hanya hos boleh menekan butang ini',
  'demo.host_only_tip': 'Untuk hos sahaja',
  'demo.host_ended': 'Hos telah menamatkan jelajah',
  'demo.external_playback_stopped':
    'Jelajah menghentikan main balik YouTube atau audio sistem semasa',
  'setup.how_to_connect': 'Cara menyambung',
  'setup.set_role': 'Tetapkan peranan peranti ini',
  'setup.what_sound': 'Apakah yang patut dimainkan oleh peranti ini?',
  'setup.change_later': 'Anda boleh melaraskannya pada bila-bila masa dalam Tetapan.',
  'setup.welcome_title': 'Selamat Datang',
  'setup.join_session_subtitle': 'Anda akan menyertai bilik {{code}}.',
  'setup.select_role': 'Sila pilih peranan',
  'setup.select_role_alt': 'Sila pilih peranan',
  'setup.greeting': 'Helo!',
  'setup.hello_select_role': 'Cipta bilik atau sertai bilik sedia ada.',
  'setup.enter_code': 'Masukkan kod jemputan 6 digit',
  'setup.enter_host_code': 'Masukkan kod jemputan',
  'setup.enter_host_code_alt': 'Imbas kod QR atau masukkan kod.',
  'setup.scan_qr': 'Imbas kod QR',
  'setup.camera_permission_denied':
    'Kebenaran kamera ditolak\nBenarkan dalam tetapan pelayar atau masukkan kod',
  'setup.camera_not_found': 'Tiada kamera yang boleh digunakan ditemui\nMasukkan kod',
  'setup.camera_unavailable': 'Tidak dapat memulakan kamera\nMasukkan kod',
  'setup.camera_stream_stalled':
    'Pratonton kamera tidak bermula\nBuka dalam pelayar atau masukkan kod',
  'setup.connect_devices': 'Sambungkan peranti anda yang lain untuk bermula.',
  'setup.enter_code_connect': 'Kod jemputan',
  'setup.last_step': 'Mari kita mulakan!',
  'setup.joining': 'Menyertai...',
  'setup.six_digit_enter': 'Masukkan nombor 6 digit',

  // ─── Bantuan ─────────────────────────────────────────────────────
  'help.need_help': 'Perlukan bantuan?',
  'help.install_app': 'Pasang Aplikasi Web',
  'help.local_recommended': 'Rangkaian setempat disyorkan',
  'help.connect_all_wifi': 'Sambungan pada rangkaian yang sama adalah paling stabil',
  'help.local_file': 'Pilih fail setempat',
  'help.load_local': 'Muatkan fail setempat',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects': 'Dalam mod YouTube, tetapan peranan dan kesan audio tidak tersedia.',
  'help.media_synced_detail':
    'Media yang dipilih dimainkan serentak pada semua peranti yang disambungkan.',
  'help.wifi_hotspot': 'Hotspot juga boleh meletakkan semua peranti pada rangkaian yang sama',

  // ─── Sembang ─────────────────────────────────────────────────────
  'chat.title': 'Sembang',
  'chat.open': 'Buka sembang',
  'chat.open_unread': 'Buka sembang, mesej belum dibaca: {{count}}',
  'chat.placeholder': "Mesej atau '/' untuk perintah...",
  'chat.input_label': 'Mesej sembang',
  'chat.send': 'Hantar mesej',
  'chat.start': 'Hantar mesej pertama!',

  // ─── Perintah Sembang ────────────────────────────────────────────
  'chat.muted_placeholder': 'Sembang anda disekat',
  'chat.cmd_frozen': 'Sembang telah dibekukan',
  'chat.cmd_unfrozen': 'Sembang tidak lagi dibekukan',
  'chat.cmd_frozen_blocked': 'Sembang sedang dibekukan',
  'chat.cmd_muted': '{{name}} tidak lagi boleh menghantar mesej sembang',
  'chat.cmd_unmuted': '{{name}} boleh menghantar mesej sembang semula',
  'chat.cmd_clear': 'Sembang telah dikosongkan',
  'chat.cmd_filter_on': 'Penapis kata kesat dihidupkan',
  'chat.cmd_filter_off': 'Penapis kata kesat dimatikan',
  'chat.cmd_slowmode_on': 'Mod perlahan: {{sec}} saat antara mesej',
  'chat.cmd_slowmode_off': 'Mod perlahan dimatikan',
  'chat.cmd_slowmode_wait': 'Tunggu {{sec}} saat sebelum menghantar',
  'chat.cmd_notice_prefix': 'Notis',
  'chat.cmd_notice_off': 'Notis telah dialih keluar untuk semua orang',
  'chat.notice_close_title': 'Tutup notis',
  'chat.notice_close_message':
    'Jika dialih keluar untuk semua orang, notis juga akan hilang daripada skrin orang lain.',
  'chat.notice_close_here': 'Hanya pada skrin saya',
  'chat.notice_close_everyone': 'Alih keluar untuk semua orang',
  'chat.system_sender': 'SISTEM',
  'chat.bot_unavailable': 'BOT hanya tersedia dalam bilik PRO',
  'chat.bot_processing': 'BOT sedang memprosesnya...',
  'chat.bot_busy': 'Hantar semula selepas permintaan semasa selesai',
  'chat.bot_completed': 'Permintaan BOT selesai',
  'chat.bot_failed': 'BOT tidak dapat menyelesaikan permintaan',
  'chat.bot_no_results': 'Tiada trek yang sepadan. Tulis tajuk bersama artisnya',
  'chat.bot_not_run':
    'Permintaan itu tidak dijalankan. Cuba tulis seperti "tambah dua lagu jazz" atau "mainkan lagu seterusnya"',
  'chat.bot_remove_by_number':
    'Untuk memadam sebahagian trek sahaja, tulis nombornya, contohnya "remove track 3"',
  'chat.bot_clear_hint': 'Untuk memadam semuanya, tulis "clear the playlist"',
  'chat.bot_track_missing': 'Tiada trek dengan nombor itu dalam senarai main',
  'chat.bot_playlist_missing': 'Senarai main itu tidak tersedia',
  'chat.bot_cleared': 'Senarai main dikosongkan. Trek dipadam: {{count}}',
  'chat.bot_list_empty': 'Senarai main sudah kosong',
  'chat.bot_playing': 'Memulakan main balik',
  'chat.bot_playing_track': 'Memainkan trek {{number}}',
  'chat.bot_paused': 'Main balik dijeda',
  'chat.bot_next': 'Beralih ke trek seterusnya',
  'chat.bot_added_tracks': 'Trek ditambah oleh BOT: {{count}}',
  'chat.bot_added_and_playing': 'Trek ditambah oleh BOT: {{count}}. Main balik dimulakan',
  'chat.bot_rate_limited': 'Had permintaan BOT dicapai. Tunggu {{duration}} dan cuba lagi',
  'chat.decode_skip_system_message':
    'Trek ini tidak dapat dimainkan, melangkau ke trek seterusnya.',
  'chat.large_track_playback_system_message':
    'Trek ini sangat besar, jadi kelewatan mungkin berlaku semasa menggunakannya.',
  'chat.large_local_track_system_message':
    'Saiz fail trek ini sangat besar dan mungkin tidak dapat dimainkan pada sesetengah peranti.',
  'chat.device_track_unavailable_system_message': 'Peranti ini tidak dapat memainkan trek semasa.',
  'chat.system_audio_started_system_message':
    'Perkongsian audio sistem telah bermula. Peranti lain memainkannya dengan sedikit kependaman. Untuk mengelakkan gema, kecilkan kelantangan komputer yang berkongsi seboleh mungkin.',
  'chat.system_audio_stopped_system_message':
    'Perkongsian audio sistem telah tamat. Naikkan semula kelantangan komputer yang berkongsi tadi supaya berfungsi sebagai pembesar suara semula.',
  'chat.remote_upload_limited_system_message':
    'Had muat naik fail dicapai\nPeserta jarak jauh boleh mendengar selepas hos menunggu paling lama satu jam dan mencuba lagi',
  'chat.remote_storage_quota_system_message':
    'Had perkongsian jarak jauh dicapai.\nPeserta jarak jauh boleh mendengar selepas hos menunggu paling lama satu jam dan mencuba lagi.',
  'chat.remote_upload_failed_system_message':
    'Muat naik fail jarak jauh gagal\nPeserta jarak jauh boleh mendengar selepas hos memainkannya semula',
  'chat.remote_file_too_large_system_message':
    'Fail ini melebihi 200 MB, jadi tidak dapat diterima',
  'chat.host_background_system_message': 'Hos berada di latar belakang. Bilik mungkin tidak stabil',
  'chat.host_unresponsive_system_message':
    'Peranti hos tidak memberikan respons. Bilik mungkin tidak stabil',
  'chat.host_back_system_message': 'Hos telah kembali',
  'chat.network_lost_system_message':
    'Peranti ini di luar talian. Sila periksa sambungan internet anda',
  'chat.network_back_system_message': 'Disambungkan semula ke hos',
  'chat.missed_while_disconnected':
    'Mesej yang dihantar semasa sambungan anda terputus tidak dapat ditunjukkan',
  'chat.pinned_close': 'Tutup notis',
  'chat.cmd_whisper_from': 'Bisikan daripada {{name}}',
  'chat.cmd_whisper_to': 'Bisikan kepada {{name}}',
  'chat.preview_whisper_from': 'Bisikan · {{name}}',
  'chat.preview_whisper_to': 'Bisikan kpd {{name}}',
  'chat.cmd_target_not_found': 'Peserta tidak ditemui: {{target}}',
  'chat.cmd_no_permission': 'Anda tidak mempunyai kebenaran',
  'chat.not_applied':
    'Apa yang baru anda hantar tidak sampai ke bilik\nSila cuba lagi sebentar nanti',
  'chat.whisper_not_delivered': 'Penerima telah terputus, jadi bisikan anda tidak dihantar',
  'chat.cmd_self_refused': 'Anda tidak boleh menggunakan perintah ini pada diri sendiri',
  'chat.cmd_kick_protected': 'Hos dan pentadbir tidak boleh dikeluarkan',
  'chat.cmd_kick_protected_pro': 'Pemilik bilik dan pentadbir tidak boleh dikeluarkan',
  'chat.cmd_nick_changed': 'Nama panggilan ditukar kepada {{name}}',
  'chat.cmd_already_op': '{{name}} sudah menjadi pentadbir',
  'chat.cmd_not_op': '{{name}} bukan pentadbir',
  'chat.cmd_op_granted': '{{name}} kini pentadbir',
  'chat.cmd_op_revoked': '{{name}} bukan lagi pentadbir',
  'chat.cmd_op_pro': 'Dalam bilik PRO, pemilik bilik menetapkan pentadbir melalui tab Sambung',
  'chat.cmd_help_title': 'Perintah yang Tersedia',
  'chat.cmd_help_target_hint':
    '* Untuk [peserta], masukkan nombor atau nama panggilan daripada /users (cth. #1)',
  'chat.cmd_unknown': 'Perintah tidak diketahui: /{{cmd}}',
  'chat.cmd_usage': 'Cara guna: {{usage}}',
  'chat.cmd_users_title': 'Peserta Disambungkan',

  'chat.cmd_users_me': 'saya',

  // ─── Cara guna & penerangan perintah ─────────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [permintaan]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 saat]',
  'chat.cmd_u_w': '/w [peserta] [mesej]',
  'chat.cmd_u_whisper': '/whisper [peserta] [mesej]',
  'chat.cmd_u_notice': '/notice [mesej | off]',
  'chat.cmd_u_nick': '/nick [nama baharu]',
  'chat.cmd_u_kick': '/kick [peserta]',
  'chat.cmd_u_op': '/op [peserta]',
  'chat.cmd_u_deop': '/deop [peserta]',
  'chat.cmd_u_mute': '/mute [peserta]',
  'chat.cmd_u_unmute': '/unmute [peserta]',
  'chat.cmd_d_help': 'Senarai perintah',
  'chat.cmd_list_aria': 'Senarai perintah',
  'chat.cmd_d_users': 'Lihat peserta yang disambungkan',
  'chat.cmd_d_bot': 'Minta AI menguruskan senarai main',
  'chat.cmd_d_clear': 'Kosongkan sejarah sembang untuk semua orang',
  'chat.cmd_d_screensaver': 'Buka penyelamat skrin',
  'chat.cmd_d_filter': 'Penapis kata kesat',
  'chat.cmd_d_freeze': 'Bekukan sembang',
  'chat.cmd_d_slowmode': 'Mod perlahan (0\u00a0=\u00a0mati)',
  'chat.cmd_d_w': 'Bisikan',
  'chat.cmd_d_notice': 'Notis',
  'chat.cmd_d_nick': 'Tukar nama panggilan (perlu log masuk)',
  'chat.cmd_d_kick': 'Keluarkan peserta',
  'chat.cmd_d_op': 'Berikan status pentadbir',
  'chat.cmd_d_deop': 'Tarik balik status pentadbir',
  'chat.cmd_d_mute': 'Sekat sembang peserta',
  'chat.cmd_d_unmute': 'Pulihkan sembang peserta',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Maklumat nyahpepijat sistem',
  'chat.debug_copied':
    'Maklumat nyahpepijat disalin\nHantarkannya kepada pembangun jika anda menemui pepijat',
  'chat.seek_to': 'Lompat ke {{time}}',
  'chat.seek_past_end': 'Trek ini lebih pendek daripada {{time}}',
  'chat.copied': 'Sembang disalin',
  'chat.copy_hint': 'Tekan Enter untuk menyalin mesej sembang ini',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Masukkan pautan YouTube',
  'youtube.enter_source': 'Pautan YouTube atau istilah carian',
  'youtube.enter_link_prompt': 'Masukkan pautan YouTube atau istilah carian',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Tonton YouTube bersama',
  'youtube.ready': 'YouTube sudah sedia!\nTekan Main',
  'youtube.thumbnail': 'Imej kecil pratonton YouTube',
  'youtube.load_fail': 'Gagal memuatkan YouTube\nSila periksa sambungan internet anda',
  'youtube.video_unavailable': 'Video tidak tersedia, melangkau ke trek seterusnya',
  'youtube.device_unavailable': 'Peranti ini tidak dapat memainkan video ini',
  'youtube.device_unavailable_next':
    'Peranti ini tidak dapat memainkan video ini\nCuba trek seterusnya',
  'youtube.video_unplayable': 'Video ini tidak dapat dimainkan',
  'youtube.load_timeout': 'Masa memuatkan YouTube tamat\nSila cuba lagi',
  'youtube.invalid_link': 'Pautan YouTube tidak sah',
  'youtube.effects_disabled': 'Tonton YouTube bersama\nKesan audio lanjutan dimatikan',
  'youtube.enter_link_placeholder': 'Masukkan pautan video atau senarai main',
  'youtube.enter_source_toast': 'Masukkan pautan YouTube atau istilah carian',
  'youtube.fetching_info': 'Memuatkan maklumat video...',
  'youtube.fetch_failed': 'Tidak dapat memuatkan maklumat video',
  'youtube.link_refused':
    'Pautan ini tidak boleh ditambah\nIa mungkin peribadi, telah dipadam atau tidak dibenarkan di luar YouTube',
  'youtube.playlist_too_long': 'Senarai main terlalu panjang\nSehingga 5,000 video boleh ditambah',
  'youtube.playlist_name_unknown': 'Nama senarai main tidak tersedia, tetapi boleh ditambah',
  'youtube.playlist_refused_video_added':
    'Tidak dapat memuatkan senarai main, hanya video ini ditambah',
  'youtube.enter_link_toast': 'Sila masukkan pautan YouTube',
  'youtube.tap_to_play': 'KETIK UNTUK MAIN',
  'youtube.added_to_playlist': 'Ditambahkan pada senarai main',
  'youtube.search_button': 'Cari',
  'youtube.search_prompt': 'Tekan Enter atau Cari untuk mencari video',
  'youtube.search_prompt_long': 'Tekan Enter atau Cari untuk mencari dengan 120 aksara pertama',
  'youtube.searching': 'Mencari di YouTube...',
  'youtube.search_no_results': 'Tiada video ditemui',
  'youtube.search_failed': 'Tidak dapat mencari di YouTube\nCuba lagi sebentar nanti',
  'youtube.search_limited':
    'Carian tidak tersedia sekarang\nTampal pautan YouTube untuk menambahnya',
  'youtube.search_selected': 'Video yang dipilih sedia untuk ditambah',
  'youtube.search_results': 'Hasil carian YouTube',
  'youtube.live_sync_warning': 'Strim langsung sukar disegerakkan dengan tepat',

  // ─── Rangkaian ───────────────────────────────────────────────────
  'network.disconnected': 'Terputus',
  'network.cant_join': 'Tidak dapat menemui sesi.\nSila periksa rangkaian anda.',
  'network.session_full': 'Bilik sudah penuh',
  'network.session_full_detail':
    'Bilik ini sudah mencapai had maksimum 100 peranti yang disambungkan, termasuk hos.',
  'network.op_granted': 'Kebenaran pentadbir diberikan',
  'network.op_revoked': 'Kebenaran pentadbir ditarik balik',
  'network.op_ended_by_login':
    '{{name}} telah log masuk dan tidak lagi mempunyai kebenaran pentadbir',

  // ─── Pemberitahuan dinamik ───────────────────────────────────────
  'toast.screensaver_youtube': 'Penyelamat skrin tidak tersedia semasa YouTube dimainkan',
  'toast.device_disconnected': '{{name}} terputus',
  'toast.devices_disconnected': '{{count}} peranti terputus',
  'toast.device_conn_error': 'Ralat sambungan {{name}}',
  'toast.device_kicked': '{{name}} telah dikeluarkan',
  'toast.physical_device_kicked': '{{name}} telah dikeluarkan',
  'toast.already_left_room': '{{name}} sudah keluar dari bilik',
  'toast.administrator_already_revoked': 'Kebenaran pentadbir sudah ditarik balik',
  'toast.remote_decode_device_wait':
    'Sebuah peranti gagal memainkan trek ini\nMain balik diteruskan untuk peranti lain',
  'toast.added_tracks': '{{count}} trek ditambah',
  'toast.tracks_left_out_full': 'Tidak ditambah kerana senarai main sudah penuh: {{count}}',
  'toast.deleted_tracks': '{{count}} trek dipadam',
  'toast.copied_tracks': '{{count}} trek disalin',
  'toast.moved_tracks': '{{count}} trek dialihkan',
  'toast.preparing': 'Menyediakan: {{name}}',
  'toast.file_save_error': 'Ralat menyimpan fail: {{name}}',
  'toast.preparing_next': 'Menyediakan trek seterusnya... ({{name}})',
  'toast.file_read_error': 'Ralat membaca fail: {{name}}',
  'toast.host_ended_connection': 'Hos telah menamatkan sambungan',
  'toast.host_background_blocked':
    'Peranti hos berada di latar belakang\nKawalan berfungsi apabila hos membuka semula aplikasi',
  'toast.host_demo_blocked': 'Hos sedang menjalankan jelajah\nSila cuba lagi selepas jelajah tamat',
  'toast.host_unresponsive_chat':
    'Tidak dapat menghantar mesej\nPeranti hos tidak memberikan respons',
  'toast.host_unresponsive_blocked':
    'Tidak dapat menghantar permintaan\nPeranti hos tidak memberikan respons',
  'toast.host_audio_stopped':
    'Audio terhenti pada peranti hos\nMain balik bermula apabila hos memulihkan audio',
  'toast.offline_chat': 'Tidak dapat menghantar mesej\nSila periksa sambungan internet anda',
  'toast.offline_blocked':
    'Tidak dapat menghantar permintaan\nSila periksa sambungan internet anda',
  'toast.announcement_available': 'Notis baharu\nSemak panel sembang',

  // ─── Pemberitahuan statik ────────────────────────────────────────
  'toast.copy_failed': 'Tidak dapat menyalin',
  'toast.email_copied': 'Alamat e-mel disalin!',
  'toast.settings_sync_enabled': 'Penyegerakan tetapan dihidupkan',
  'toast.settings_sync_admin_required':
    'Penyegerakan tetapan dihidupkan\nUntuk peranti ini sahaja, matikan dalam Tetapan',
  'toast.language_load_failed': 'Gagal memuatkan bahasa\nSila periksa sambungan internet anda',
  'toast.virtual_bass_on': 'Bass maya dihidupkan',
  'toast.virtual_bass_off': 'Bass maya dimatikan',
  'toast.virtual_treble_on': 'Trebel maya dihidupkan',
  'toast.virtual_treble_off': 'Trebel maya dimatikan',
  'toast.virtual_surround_on': 'Keliling maya dihidupkan',
  'toast.virtual_surround_off': 'Keliling maya dimatikan',
  'toast.virtual_effects_off': 'Semua kesan maya dimatikan',
  'toast.media_management_required': 'Kebenaran mengurus media diperlukan',
  'toast.playback_control_required': 'Kebenaran mengawal main balik diperlukan',
  'toast.member_management_required': 'Kebenaran untuk mengeluarkan ahli diperlukan',
  'toast.chat_notice_required': 'Kebenaran untuk menyiarkan notis sembang diperlukan',
  'toast.room_owner_required': 'Hanya pemilik bilik boleh mengubah tetapan ini',
  'toast.media_management_checking':
    'Menyemak kebenaran mengurus media\nSila cuba lagi sebentar nanti',
  'toast.playback_control_checking':
    'Menyemak kebenaran mengawal main balik\nSila cuba lagi sebentar nanti',
  'toast.member_management_checking':
    'Menyemak kebenaran untuk mengeluarkan ahli\nSila cuba lagi sebentar nanti',
  'toast.chat_notice_checking':
    'Menyemak kebenaran untuk menyiarkan notis sembang\nSila cuba lagi sebentar nanti',
  'toast.admin_permission_checking': 'Menyemak kebenaran pentadbir\nSila cuba lagi sebentar nanti',
  'toast.room_owner_checking': 'Menyemak kebenaran pemilik bilik\nSila cuba lagi sebentar nanti',
  'toast.host_checking': 'Menyemak kebenaran hos\nSila cuba lagi sebentar nanti',
  'toast.system_audio_owner_required':
    'Hanya hos boleh berkongsi audio sistem\nGunakan tab yang membuka bilik',
  'toast.host_setting_required': 'Hanya hos boleh mengubah tetapan ini',
  'toast.no_tracks': 'Tiada trek untuk dimainkan',
  'toast.add_media_to_play': 'Sila tambah media',
  'toast.no_invite_code': 'Belum ada kod jemputan',
  'toast.cant_select_file': 'Tidak dapat memilih fail',
  'toast.unsupported_files_excluded': 'Fail yang tidak disokong dilangkau: {{count}}',
  'toast.oversized_files_excluded': 'Fail melebihi 200 MB dilangkau: {{count}}',
  'toast.no_supported_audio_files':
    'Tiada fail audio yang disokong untuk ditambah\nPilih fail seperti mp3, m4a atau wav',
  'toast.folders_not_added': 'Folder tidak boleh ditambah\nPilih fail di dalam folder',
  'dialog.large_room_file.title': 'Perkongsian fail dalam bilik besar',
  'dialog.large_room_file.message':
    'Terdapat lebih daripada 8 peranti peserta pada rangkaian yang sama, jadi fail dihantar melalui pelayan internet. Ini mungkin mengambil masa lebih lama.\n\nTeruskan?',
  'dialog.continue': 'Teruskan',
  'toast.sync_reset': 'Penyegerakan manual ditetapkan semula kepada 0',
  'toast.stop_sent': 'Permintaan berhenti dihantar',
  'toast.hprecision_sync': 'Menyediakan audio…',
  'toast.file_ready': 'Fail anda sudah sedia!\nTekan Main',
  'toast.file_ready_too_large_for_some':
    'Fail anda sudah sedia!\nSesetengah peserta tidak dapat menerimanya kerana melebihi 200 MB',
  'toast.many_local_participants':
    'Terdapat lebih daripada 8 peranti peserta pada rangkaian yang sama\nMulai fail seterusnya, fail mungkin lambat sampai kepada mereka',
  'toast.sync_not_in_system_audio':
    'Penyegerakan tidak tersedia dalam mod perkongsian audio sistem',
  'toast.sync_not_ready': 'Belum sedia\nCuba lagi sebentar nanti',
  'toast.sync_no_media':
    'Tiada media untuk disegerakkan\nPilih sesuatu untuk dimainkan terlebih dahulu',
  'toast.track_unplayable_here':
    'Peranti ini tidak dapat memainkan trek semasa\nSertai semula bilik untuk mencuba lagi',
  'toast.host_ad': 'Hos nampaknya sedang menonton iklan',
  'toast.yt_sync_start': 'Menyegerak...',
  'toast.yt_rendezvous_start': 'Menyelaraskan dengan hos...',
  'toast.yt_rendezvous_done': 'Penyegerakan selesai',
  'toast.yt_rendezvous_host_paused': 'Hos dijeda, hanya kedudukan diselaraskan',
  'toast.yt_rendezvous_no_data': 'Belum ada data main balik hos\nCuba lagi sebentar nanti',
  'toast.yt_rendezvous_timeout': 'Penyegerakan gagal\nSila cuba lagi sebentar nanti',
  'toast.yt_manual_sync_prompt':
    'Penyegerakan automatik baru sahaja dicuba\nJika masih terasa lewat, laraskan nilainya sekarang',
  'toast.playlist_ended': 'Item media terakhir telah tamat',
  'toast.connection_closing': 'Sambungan terputus, tetapan tidak disegerakkan',
  'toast.host_changed_setting': 'Kelantangan atau kesan audio bilik telah diubah',
  'toast.session_mismatch': 'Pemindahan fail akan dicuba semula',

  // ─── Pemindahan ──────────────────────────────────────────────────
  'transfer.demo_loading': 'Memuatkan trek demo daripada pelayan...',
  'transfer.demo_loaded': 'Trek demo sudah sedia',
  'transfer.demo_load_fail': 'Gagal memuatkan jelajah\nCuba lagi sebentar nanti',
  'transfer.demo_loading_short': 'Memuatkan trek demo...',
  'transfer.file_requesting': 'Meminta fail...',
  'transfer.file_sending': 'Menghantar fail…',
  'transfer.file_wait': 'Menunggu fail...\nSila tunggu',
  // Perkongsian fail jarak jauh (pemindahan melalui R2)
  'share.remote.uploading': 'Memuat naik fail...',
  'share.remote.upload_ready': 'Perkongsian jarak jauh sudah sedia',
  'share.remote.waiting': 'Menunggu fail jarak jauh...',
  'share.remote.downloading': 'Memuat turun fail jarak jauh...',
  'share.remote.upload_failed': 'Perkongsian fail jarak jauh gagal: {{msg}}',
  'share.remote.retry_message': 'Peserta jarak jauh tidak dapat mendengar trek ini. Cuba lagi?',
  'share.remote.timeout': 'Perkongsian fail jarak jauh tamat masa',
  'share.remote.too_large': 'Fail terlalu besar (maksimum 200 MB)',
  'share.remote.network_error': 'Ralat rangkaian semasa perkongsian jarak jauh',
  'share.remote.download_network_error':
    'Ralat rangkaian semasa memuat turun fail\nSertai semula bilik untuk mencuba lagi',
  'share.remote.rate_limited':
    'Terlalu banyak muat naik perkongsian jarak jauh\nSila cuba lagi sebentar nanti',
  'share.remote.upload_limited':
    'Had muat naik fail dicapai\nTunggu paling lama satu jam, kemudian cuba lagi',
  'share.remote.quota_reached':
    'Had storan perkongsian jarak jauh dicapai\nTunggu paling lama satu jam, kemudian cuba lagi',
  'share.remote.expired':
    'Pautan fail jarak jauh telah tamat tempoh\nSertai semula bilik untuk mencuba lagi',
  'share.remote.unavailable': 'Perkongsian jarak jauh gagal\nSila cuba lagi sebentar nanti',
  'transfer.preload_fail': 'Tidak dapat memuatkan trek\nPemindahan fail akan dicuba semula',
  'transfer.download_finishing': 'Menyelesaikan muat turun...',
  'transfer.preparing_next': 'Menyediakan trek seterusnya...',
  'transfer.preparation_delayed': 'Penyediaan tertangguh...\nMeminta fail sekali lagi daripada hos',
  'transfer.receiving': 'Menerima...',
  'transfer.check_conn_type': 'Memeriksa sambungan...',
  'transfer.preload_pending': 'Menunggu pramuat: {{name}}',
  'transfer.preparing_name': 'Menyediakan: {{name}}',
  'transfer.recovery_failed': 'Muat turun fail gagal\nSertai semula bilik untuk mencuba lagi',
  'transfer.source_unreadable':
    'Fail untuk dihantar kepada peserta tidak dapat dibaca\nSila tambah trek semula',

  // ─── Ralat ───────────────────────────────────────────────────────
  'error.https_required': 'HTTPS diperlukan: hanya berfungsi pada sambungan selamat',
  'error.browser_update': 'Sila kemas kini pelayar anda kepada versi terkini.',
  'error.load_failed': 'Gagal Dimuatkan: {{msg}}',
  'error.track_unplayable': 'Trek ini tidak dapat dimainkan',
  'error.long_file_format':
    'Peranti ini tidak dapat memainkan fail panjang dalam format ini\nFail MP3, FLAC, WAV dan AAC boleh dimainkan',
  'error.audio_decode_fail': 'Gagal memainkan trek',
  'error.all_tracks_failed': 'Tiada trek yang boleh dimainkan dalam senarai main',
  'error.audio_engine_prepare': 'Tidak dapat menyediakan enjin audio',
  'error.session_create_fail': 'Tidak dapat mencipta sesi',
  'error.network_generic': 'Ralat rangkaian berlaku',
  'error.session_handshake_failed':
    'Tidak dapat melengkapkan sambungan sesi. Muat semula kedua-dua peranti dan cuba lagi.',

  'error.host_unreachable':
    'Tidak dapat menyambung ke peranti hos\nCuba rangkaian lain atau minta hos membuka aplikasi',
  'error.host_disconnected': 'Terputus daripada hos',
  'error.host_conn_error': 'Ralat berlaku semasa menyambung kepada hos',
  'error.connect_failed': 'Sambungan gagal',
  'error.peer_not_ready': 'Sambungan peranti belum sedia',
  'error.network_init_failed': 'Rangkaian gagal dimulakan',
  'error.no_host_id': 'ID hos tidak ditemui',
  'error.peer_unavailable': 'Tidak dapat menemui sesi\nSila semak kod sekali lagi',
  'error.host_left':
    'Hos nampaknya telah meninggalkan sesi\nJika hos membuka bilik baharu, sertai dengan kod baharu',
  'error.host_away': 'Hos tidak bersambung sekarang\nSila cuba lagi sebentar nanti',
  'error.network_issue': 'Terdapat masalah rangkaian\nSila periksa sambungan internet anda',
  'error.signal_server_fail': 'Tidak dapat mencapai pelayan bilik\nSila cuba lagi sebentar nanti',
  'error.service_maintenance': 'Perkhidmatan sedang diselenggara\nSila cuba lagi sebentar nanti',
  'error.server_disconnected': 'Terputus daripada pelayan',
  'error.session_id_unavailable': 'ID sesi tidak tersedia\nSila cuba lagi',
  'error.webrtc_failed': 'Peranti tidak dapat disambungkan\nCuba rangkaian atau pelayar lain',
  'error.browser_unsupported':
    'Pelayar ini tidak boleh membuat sambungan masa nyata\nCuba versi terkini Chrome atau Safari',
  'error.ssl_required': 'Sambungan selamat (HTTPS) diperlukan',
  'error.room_password_required': 'Bilik ini memerlukan kata laluan.',
  'error.room_password_invalid': 'Kata laluan bilik tidak sepadan.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Tambah fail setempat',
  'dialog.file_drop.message': 'Tambah {{count}} fail?',
  'dialog.file_drop.unsupported_notice': '{{count}} fail yang tidak disokong tidak akan ditambah.',
  'dialog.file_drop.folder_notice': 'Folder tidak akan ditambah.',
  'dialog.return_home_title': 'Tinggalkan Sesi',
  'dialog.return_home_msg': 'Kembali ke skrin permulaan?',
  'dialog.return_home_detail': 'Sambungan anda dengan sesi semasa akan diputuskan.',
  'dialog.return_home_host_detail':
    'Jika anda keluar, bilik akan ditutup dan semua orang akan terputus.',
  'dialog.return_home_uploads': 'Muat naik {{count}} trek akan dibatalkan.',
  'dialog.leaving_session': 'Meninggalkan sesi...',
  'dialog.refreshing_session': 'Memuat semula sesi...',
  'dialog.background_resume_title': 'Aplikasi beralih ke latar belakang seketika',
  'dialog.audio_recovery_title': 'Audio terjeda secara tidak dijangka',
  'dialog.audio_recovery_message':
    'Tiada bunyi daripada peranti ini. Tekan butang di bawah untuk memulihkan audionya. Bilik anda akan kekal disambungkan.',
  'dialog.audio_recovery_action': 'Pulihkan audio',
  'dialog.background_resume_message':
    'Jika penyegerakan terganggu atau audio tidak dimainkan, tutup aplikasi sepenuhnya dan buka semula.',
  'dialog.background_resume_host_message':
    'Jika penyegerakan terganggu atau audio tidak dimainkan, jeda dan mainkan semula.\nJika anda menutup aplikasi, bilik akan ditutup dan semua orang akan terputus.',
  'dialog.background_resume_sync_fallback_message':
    'Jika penyegerakan terganggu atau audio tidak dimainkan, tutup aplikasi sepenuhnya dan buka semula.',
  'dialog.got_it': 'Faham',
  'dialog.continue_using': 'Teruskan',
  'dialog.leave_session': 'Keluar',
  'dialog.host_unresponsive_title': 'Tiada respons daripada peranti hos',
  'dialog.host_unresponsive_message':
    'Pastikan MUSIXQUARE terbuka pada peranti hos.\nAnda boleh terus menunggu atau keluar daripada sesi.',
  'dialog.offline_message':
    'Sila periksa sambungan internet anda.\nAnda boleh terus menunggu atau keluar daripada sesi.',
  'dialog.keep_waiting': 'Terus menunggu',
  'dialog.keep_open_title': 'Biarkan aplikasi kekal terbuka',
  'dialog.keep_open_message':
    'Trek YouTube boleh terhenti atau hilang penyegerakan apabila anda beralih ke aplikasi lain atau mematikan skrin.\nJika peranti hos beralih ke latar belakang, seluruh bilik boleh terhenti.',
  'dialog.keep_open_message_pro':
    'Trek YouTube boleh terhenti atau hilang penyegerakan apabila anda beralih ke aplikasi lain atau mematikan skrin.',
  'dialog.sw_update_title': 'Kemas Kini',
  'dialog.sw_update_msg': 'Versi baharu sudah sedia\nMuat semula untuk mengemas kini',
  'dialog.sw_update_apply': 'Gunakan',
  'dialog.sw_update_apply_msg':
    'Versi baharu sudah sedia.\nMenggunakannya akan memuat semula halaman.',
  'dialog.sw_update_room_host_msg':
    'Versi baharu sudah sedia.\nUntuk menggunakannya, anda perlu membuka bilik semula.',
  'dialog.sw_update_room_guest_msg':
    'Versi baharu sudah sedia.\nUntuk menggunakannya, anda perlu menyertai bilik semula.',
  'dialog.feature_refresh_title': 'Perlu dimuat semula',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE telah dikemas kini.\nMuat semula untuk terus menggunakannya seperti biasa.',
  'dialog.feature_refresh_offline_msg':
    'Terdapat masalah rangkaian.\nSila periksa sambungan internet anda.',
  'dialog.feature_refresh_room_host_note':
    'Jika anda memuat semula, anda perlu membuka bilik semula.',
  'dialog.feature_refresh_room_guest_note':
    'Jika anda memuat semula, anda perlu menyertai bilik semula.',
  'dialog.reconnect_ask': 'Adakah anda mahu menyambung semula?',
  'dialog.host_lost_msg': 'Hos telah meninggalkan bilik atau sambungan internet terputus.',
  'dialog.last_message_unconfirmed': 'Mesej terakhir anda mungkin tidak sampai',
  'dialog.reconnect': 'Sambung semula',
  'dialog.go_back': 'Kembali',
  'dialog.step_next': 'Seterusnya',
  'dialog.step_back': 'Kembali',
  'dialog.room_password_title': 'Masukkan Kata Laluan Bilik',
  'dialog.room_password_msg': 'Kata laluan diperlukan untuk menyertai bilik ini.',
  'dialog.room_password_retry_msg': 'Kata laluan itu tidak sepadan',
  'dialog.room_password_timeout_msg':
    'Masa sambungan tamat. Masukkan semula kata laluan untuk mencuba lagi.',
  'dialog.room_password_placeholder': 'Kata laluan 8 digit',
  'dialog.room_password_rate_limited':
    'Anda telah memasukkan kata laluan yang salah terlalu banyak kali\nCuba lagi dalam {{count}} minit',
  'dialog.room_password_rate_limited_later':
    'Anda telah memasukkan kata laluan yang salah terlalu banyak kali\nCuba lagi sebentar nanti',
  'dialog.session_lost_msg':
    'Aplikasi memasuki mod tidur atau kehilangan sambungan, jadi sambungan peranti ini dengan peranti lain telah terputus. Mulakan semula untuk membuka sesi baharu.',
  'dialog.session_lost_guest_msg':
    'Aplikasi memasuki mod tidur atau kehilangan sambungan, jadi sambungan peranti ini dengan peranti lain telah terputus. Mulakan semula untuk menyertai bilik ini sekali lagi.',
  'dialog.session_lost_btn': 'Mulakan semula',

  // ─── Bilik PRO ───────────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Pilih akaun untuk bilik PRO ini',
  'pro.activation_account_message': 'Daftarkan bilik ini di bawah akaun “{{name}}”?',
  'pro.activation_account_login_message':
    'Log masuk dengan akaun yang anda mahu gunakan untuk mendaftarkan bilik ini.',
  'pro.activation_account_continue': 'Daftarkan',
  'pro.activation_account_switch': 'Akaun lain',
  'pro.activation_account_unavailable':
    'Tidak dapat mengesahkan akaun anda. Sila cuba lagi sebentar nanti.',
  'pro.claim_retry_title': 'Cuba pautan PRO sekali lagi?',
  'pro.claim_retry_message':
    'Sambungan terganggu. Pautan disimpan dengan selamat pada skrin ini, jadi anda boleh mencuba lagi.',
  'pro.claim_unavailable_title': 'Pautan ini tidak boleh digunakan lagi',
  'pro.claim_login_title': 'Log masuk terlebih dahulu',
  'pro.claim_login_button': 'Log masuk',
  'pro.claim_login_message':
    'Log masuk dengan akaun yang akan memiliki bilik PRO ini dan selesaikan penetapan nama panggilannya. Pautan hanya disimpan dalam memori tab ini semasa anda meneruskan.',
  'pro.claim_popup_blocked_message':
    'Pelayar anda menyekat tetingkap log masuk. Benarkan tetingkap timbul untuk MUSIXQUARE, kemudian cuba lagi.',
  'pro.claim_existing_account_title': 'Log masuk dengan akaun yang dipautkan',
  'pro.claim_existing_account_message':
    'Pautan ini terikat pada akaun MUSIXQUARE yang sudah mempunyai nama panggilan. Pilih akaun Google yang ditetapkan untuk pautan ini.',
  'pro.claim_choose_account_button': 'Akaun lain',
  'pro.claim_account_capacity_title': 'Akaun ini tidak boleh memautkan bilik lain',
  'pro.claim_account_capacity_message':
    'Setiap akaun hanya boleh disambungkan kepada satu bilik PRO. Buka pautan ini sekali lagi dengan akaun lain yang tiada bilik PRO.',
  'pro.claim_account_capacity_contact_message':
    'Setiap akaun hanya boleh disambungkan kepada satu bilik PRO. Jika anda perlukan bantuan, hubungi contact@musixquare.com.',
  'pro.claim_failed_title': 'Permintaan ini tidak dapat diselesaikan',
  'pro.claim_failed_message':
    'Demi keselamatan, pautan ini tidak dicuba semula. Jika anda perlukan pautan baharu, hubungi contact@musixquare.com.',
  'pro.new_link_message':
    'Pautan telah tamat tempoh atau sudah digunakan. Jika anda perlukan pautan baharu, hubungi contact@musixquare.com.',
  'pro.not_ready_title': 'Bilik PRO ini belum sedia',
  'pro.not_ready_message': 'Pemilik bilik perlu mengaktifkannya terlebih dahulu.',
  'pro.suspended_title': 'Bilik PRO ini tidak tersedia',
  'pro.suspended_message':
    'Minta bantuan daripada pemilik bilik. Jika anda pemilik bilik, hubungi contact@musixquare.com.',
  'pro.suspended_link_message':
    'Pautan ini tidak boleh digunakan lagi. Jika anda perlukan pautan baharu, hubungi contact@musixquare.com.',
  'pro.loading': 'Memuatkan bilik PRO...',
  'pro.reconnecting': 'Menyambung semula...',
  'pro.connecting_server': 'Menyambung ke pelayan...',
  'pro.pin_title': 'Masukkan kata laluan bilik',
  'pro.pin_message': 'Masukkan kata laluan 8 digit untuk bilik PRO ini.',
  'pro.pin_retry_message': 'Kata laluan itu tidak betul',
  'pro.pin_owner_login': 'Log masuk sebagai pemilik bilik',
  'pro.pin_owner_login_other_account': 'Akaun ini tidak boleh menyertai tanpa kata laluan',
  'pro.pin_change_title': 'Tukar kata laluan bilik',
  'pro.pin_change_message': 'Tetapkan kata laluan 8 digit baharu.',
  'pro.pin_changed': 'Kata laluan bilik ditukar',
  'pro.pin_enable_title': 'Tetapkan kata laluan bilik',
  'pro.pin_enabled': 'Kata laluan bilik ditetapkan',
  'pro.pin_members_title': 'Apakah yang perlu dilakukan kepada peserta semasa?',
  'pro.pin_members_keep': 'Kekalkan semua',
  'pro.pin_members_keep_detail':
    'Hanya peranti yang menyertai semula atau menyertai buat kali pertama perlu memasukkan kata laluan.',
  'pro.pin_members_reenter': 'Semua menyertai semula',
  'pro.pin_members_reenter_detail':
    'Semua orang perlu menyertai semula, termasuk peranti anda yang lain. Disyorkan untuk mengeluarkan orang yang tidak anda kenali sekali gus.',
  'pro.pin_enabled_removed_title': 'Bilik kini mempunyai kata laluan',
  'pro.pin_enabled_removed_message':
    'Pemilik bilik telah menetapkan kata laluan untuk bilik ini. Masukkan kata laluan untuk menyertai semula.',
  'pro.pin_changed_removed_title': 'Kata laluan bilik telah berubah',
  'pro.pin_changed_removed_message':
    'Pemilik bilik telah menukar kata laluan bilik. Masukkan kata laluan baharu untuk menyertai semula.',
  'pro.pin_owner_removed_message':
    'Kata laluan baharu untuk bilik telah ditetapkan daripada peranti anda yang lain, jadi peranti ini juga keluar daripada bilik. Sebagai pemilik bilik, anda boleh menyertai semula tanpa kata laluan.',
  'pro.removed_title': 'Anda dikeluarkan daripada bilik ini',
  'pro.removed_message': 'Pemilik bilik atau pentadbir telah mengeluarkan anda daripada bilik ini.',
  'pro.device_removed_message':
    'Peranti lain yang log masuk ke akaun anda telah memutuskan sambungan peranti ini daripada bilik.',
  'pro.owner_only': 'Hanya pemilik bilik boleh melakukan tindakan itu',
  'pro.transfer_done_title': 'Anda kini pemilik bilik ini',
  'pro.transfer_done_message':
    'Kata laluan bilik dimatikan, jadi sesiapa yang mempunyai kod jemputan boleh menyertai. Jika perlu, tetapkan kata laluan bilik di tab Sambung.',
  'pro.connect_failed': 'Tidak dapat menyambung ke bilik PRO',
  'pro.maintenance_notice': 'Perkhidmatan sedang diselenggara',
  'pro.track_load_failed': 'Tidak dapat memuatkan trek',
  'pro.room_full': 'Bilik PRO ini sudah penuh',
  'pro.room_full_detail':
    'Boleh memuatkan sehingga 100 peranti, termasuk peranti pemilik\nSatu tempat sentiasa dikhaskan untuk pemilik bilik',
  'pro.join_rate_limited':
    'Terlalu banyak percubaan untuk menyertai\nCuba lagi dalam {{count}} minit',
  'pro.join_rate_limited_later':
    'Terlalu banyak percubaan untuk menyertai\nCuba lagi sebentar nanti',
  'pro.active_tab_title': 'Sambungan sebelumnya masih ada',
  'pro.active_tab_message':
    'Jika anda meneruskan di sini, sambungan sebelumnya akan diputuskan. Muat naik dan perkongsian audio sistem di sana juga akan tamat.',
  'pro.active_tab_replaced': 'Bilik PRO ini sudah dibuka dalam tab lain',
  'pro.use_this_tab': 'Terus di sini',
  'pro.upload.retry_unavailable':
    'Muat naik tidak lagi dapat diselesaikan. Mulakan muat naik baharu.',
  'pro.upload.failed_retryable': 'Muat naik tidak dapat diselesaikan. Sila cuba lagi.',
  'pro.upload.maintenance': 'Perkhidmatan sedang diselenggara. Cuba lagi sebentar nanti.',
  'pro.upload.empty_file': 'Fail kosong tidak boleh dimuat naik.',
  'pro.upload.file_too_large': 'Melebihi had 200 MB bagi setiap fail.',
  'pro.upload.quota_exceeded':
    'Bilik PRO ini tidak mempunyai ruang yang cukup. Padam beberapa trek, kemudian cuba lagi.',
  'pro.upload.playlist_full': 'Senarai main sudah penuh. Padam beberapa trek, kemudian cuba lagi.',
  'pro.upload.room_capacity':
    'Bilik PRO ini tidak dapat menampung trek lagi. Padam beberapa trek, kemudian cuba lagi.',
  'pro.upload.room_state_limit':
    'Bilik PRO ini tidak dapat menerima perubahan lagi buat masa ini. Cuba lagi sebentar nanti.',
  'pro.upload.pending_limit':
    'Terlalu banyak muat naik yang belum selesai dalam bilik PRO ini. Cuba lagi sebentar nanti.',
  'pro.upload.playlist_switched':
    'Senarai main lain menjadi aktif sebelum muat naik selesai. Mulakan muat naik baharu.',
  'pro.upload.permission_required': 'Kebenaran mengurus media diperlukan.',
  'pro.upload.confirming': 'Menyelesaikan muat naik {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Memuat naik trek {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Sesetengah trek tidak dapat dimuat naik',
  'pro.upload.all_failed_title': 'Muat naik gagal',
  'pro.upload.batch_failed_message':
    '{{failed}} daripada {{total}} trek yang anda minta tidak dapat dimuat naik.',
  'pro.upload.cancel_file': 'Batalkan muat naik {{name}}',
  'pro.upload.confirming_file': 'Menyelesaikan muat naik {{name}}',
  'pro.downloading': 'Memuatkan fail...',
  'pro.playlist_changing': 'Mengemas kini senarai main...',
  'pro.quota_exceeded': 'Bilik PRO ini telah mencapai had storan 1 GB',
  'pro.file_too_large': 'Fail ini melebihi had 200 MB bagi setiap fail',
  'pro.room_state_limit':
    'Bilik PRO ini tidak dapat menerima perubahan lagi buat masa ini\nCuba lagi sebentar nanti',

  // ─── Blok HTML (digunakan dengan data-i18n-html) ─────────────────
  'help.install_app_html':
    'Suka MUSIXQUARE? Anda boleh memasangnya sebagai aplikasi.<ul class="help-list"><li><strong>iOS:</strong> Kongsi → Tambah ke Skrin Utama</li><li><strong>Android:</strong> Menu → Pasang aplikasi</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Ikon pasang dalam bar alamat</li><li><strong>macOS (Safari):</strong> Kongsi → Tambah ke Dock</li></ul>',
  'help.local_recommended_html':
    'Perkongsian audio paling stabil pada rangkaian yang sama.<ul class="help-list"><li>Peserta jarak jauh boleh menggunakan ciri yang sama, tetapi setiap fail terhad kepada 200 MB dan perkongsian audio sistem tamat secara automatik selepas 2 jam.</li><li>Peserta jarak jauh disambungkan melalui internet, jadi bunyi mungkin lewat atau tidak sampai bergantung pada keadaan rangkaian.</li><li>VPN atau rangkaian terhad boleh menyebabkan sambungan tidak stabil.</li></ul>',
  'setup.how_to_connect_html':
    'Masukkan <strong>kod 6 digit</strong> daripada hos untuk menyambung.<ul class="help-list"><li><strong>Hos:</strong> “Cipta Bilik” → semak kod</li><li><strong>Peserta:</strong> “Sertai Bilik” → masukkan kod</li><li>Sehingga <strong>100 peranti, termasuk hos</strong>, boleh disambungkan.</li></ul>',
  'player.play_speakers_html':
    'Setiap peserta memilih <strong>peranan</strong>.<ul class="help-list"><li><strong>Tengah:</strong> Bunyi kiri dan kanan bersama (lalai)</li><li><strong>Kiri:</strong> Bunyi kiri sahaja</li><li><strong>Kanan:</strong> Bunyi kanan sahaja</li><li><strong>Bass:</strong> Bunyi rendah sahaja</li></ul>Anda boleh menukar peranan pada bila-bila masa dalam <strong>Tetapan</strong>.',
  'player.play_media_action_html':
    'Hos atau pemilik bilik, serta pentadbir dengan kebenaran “Urus media”, boleh memilih media.<ul class="help-list"><li><strong>Muatkan fail setempat:</strong> Pilih fail muzik daripada peranti anda. Penyegerakannya tepat.</li><li><strong>YouTube:</strong> Pilih video atau senarai main. Pemisahan bunyi kiri dan kanan serta kesan audio tidak tersedia.</li><li><strong>Audio Sistem:</strong> Hanya untuk hos atau pemilik bilik, dalam pelayar berasaskan Chromium pada komputer. Sehingga 4 peranti boleh disambungkan, termasuk yang berkongsi.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Sudah memasukkan kod tetapi tidak dapat menyambung:</strong> Semak kod dan cuba lagi sebentar nanti. Rangkaian syarikat, sekolah atau VPN mungkin menyekat sambungan.</li><li><strong>Sambungan tidak stabil:</strong> Peserta setempat perlu cuba berada lebih dekat dengan penghala, manakala peserta jarak jauh perlu menggunakan sambungan internet yang stabil.</li><li><strong>Tiada bunyi:</strong> Kuatkan kelantangan pada peranti dan dalam aplikasi. Pada iPhone, matikan juga mod senyap.</li><li><strong>Peranti tidak segerak:</strong> Tekan “Segerak”. Jika sesuatu peranti masih lewat atau terlalu awal, laraskan nilainya dalam tetingkap yang dibuka.</li><li><strong>Masalah lain:</strong> Semak status rangkaian dan mulakan semula aplikasi pada semua peranti. Lihat <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">halaman status</a> untuk mengetahui sama ada perkhidmatan berfungsi. Jika anda mempunyai pertanyaan, sila rujuk <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> atau hubungi kami melalui e-mel di bahagian paling bawah.</li></ul>',
  'chat.peer_connected': '{{name}} telah menyertai',
  'chat.peers_connected': '{{count}} orang telah menyertai',
  'chat.tracks_added': '{{name}} menambah {{count}} trek',
  'chat.track_added_named': '{{name}} menambah 1 trek: {{title}}',
  'chat.tracks_added_named': '{{name}} menambah {{count}} trek, termasuk {{title}}',
  'chat.peer_disconnected': '{{name}} telah keluar',
  'chat.peer_renamed': '{{old}} menukar nama panggilan kepada {{name}}',
  'chat.peers_disconnected': '{{count}} orang telah keluar',
  'chat.participant_connection_unstable_recovering':
    'Sambungan {{name}} tidak stabil. Sedang cuba memulihkannya.',
  'chat.empty_html': 'Belum ada mesej.<br>Hantar mesej pertama!',
  'chat.msg_truncated': 'Mesej dipendekkan kepada {{max}} aksara',
  'chat.limit_remaining': 'Baki aksara: {{count}}',
  'chat.limit_reached': 'Had panjang mesej dicapai',
  'chat.scroll_to_bottom': 'Tatal ke bawah',
  'setup.invite_share_desc_html':
    'Sambungkan berbilang peranti secara wayarles<br>untuk membina sistem audio yang hebat.<br>Gunakan kod jemputan 6 digit untuk menyambung.',
  'setup.play_together_desc_html':
    'Apabila hos memainkan media,<br>semua peranti yang disambungkan memainkan media secara segerak.<br>Tekan butang segerak untuk menyelaraskannya.',
  'setup.spatial_audio_desc_html':
    'Tetapkan peranan bagi setiap peranti.<br>Mainkan audio kiri dan kanan secara berasingan<br>dan rasai bass yang mendalam daripada subwufer.',
  'setup.advanced_audio_desc_html':
    'Mengikut tetapan hos,<br>gunakan gema, penyama, kesan maya<br>dan pelbagai lagi di seluruh sistem.',
  'youtube.enter_link_desc_html': 'Video dan senarai main peribadi tidak boleh dimainkan.',

  // ─── Perkongsian Audio Sistem ────────────────────────────────────
  'system_audio.button': 'Audio Sistem',
  'system_audio.button_preparing': 'Menyediakan perkongsian...',
  'system_audio.host_tab_only_tip': 'Hanya daripada tab yang membuka bilik',
  'system_audio.sharing': 'Berkongsi Audio Sistem',
  'system_audio.receiving': 'Menerima Audio Sistem',
  'system_audio.owner_active': '{{name}} sedang berkongsi audio sistem',
  'system_audio.host_active': 'Hos sedang berkongsi audio sistem',
  'system_audio.owner_preparing': '{{name}} sedang menyediakan perkongsian audio sistem',
  'system_audio.pro_preparing': 'Menyediakan perkongsian audio sistem',
  'system_audio.pro_releasing':
    'Perkongsian anda yang lalu masih ditamatkan\nSila cuba lagi sebentar nanti',
  'system_audio.pro_publish_failed': 'Tidak dapat memulakan perkongsian audio sistem',
  'system_audio.connection_unstable':
    'Sambungan audio sistem {{name}} tidak stabil\nSedang cuba menyambung semula',
  'system_audio.capture_denied': 'Perkongsian audio dibatalkan',
  'system_audio.no_audio_track':
    'Audio tidak dihidupkan dalam tetingkap perkongsian\nHidupkannya dan cuba lagi',
  'system_audio.no_audio_window':
    'Audio tidak dapat diambil daripada tetingkap itu\nPilih tab pelayar atau seluruh skrin',
  'system_audio.stop': 'Hentikan Perkongsian',
  'system_audio.stop_compact': 'Henti',
  'system_audio.started':
    'Audio sistem mungkin mengalami sedikit kependaman\nKecilkan kelantangan komputer ini seboleh mungkin',
  'system_audio.stopped': 'Perkongsian audio sistem telah tamat\nMenyambung semula senarai main',
  'system_audio.ended': 'Perkongsian audio sistem telah tamat',
  'system_audio.host_channel_locked': 'Peranan tidak boleh ditukar semasa audio sistem dikongsi',
  'system_audio.effects_guest_only':
    'Audio sistem aktif\nKesan audio hanya digunakan pada peranti peserta',
  'system_audio.volume_guest_only':
    'Audio sistem aktif\nKelantangan aplikasi hanya digunakan pada peranti peserta',
  'system_audio.desktop_only':
    'Hanya tersedia pada komputer yang menggunakan pelayar berasaskan Chromium (Chrome, Edge dan sebagainya)',
  'system_audio.desktop_only_tip':
    'Hanya tersedia pada komputer yang menggunakan pelayar berasaskan Chromium',
  'system_audio.receive_failed':
    'Tidak dapat menerima audio sistem\nMinta hos memulakan perkongsian semula',
  'system_audio.listener_unreached':
    'Sesetengah peranti tidak menerima audio sistem\nHentikan perkongsian dan mulakan semula',
  'system_audio.remote_receive_limit':
    'Penerimaan audio sistem tamat selepas 2 jam\nSertai semula bilik untuk terus mendengar',
  'system_audio.device_limit':
    'Audio sistem menyokong sehingga {{count}} peranti\nIni termasuk peranti ini',
  'system_audio.device_limit_stopped':
    'Perkongsian audio sistem dihentikan\nLebih daripada {{count}} peranti disambungkan',
  'system_audio.duration_limit_stopped':
    'Perkongsian audio sistem tamat secara automatik\nselepas 2 jam',
  'system_audio.duration_limit_soon':
    'Perkongsian audio sistem akan tamat secara automatik\ndalam 5 minit',
  'system_audio.connection_lost_stopped':
    'Sambungan terputus, jadi perkongsian audio sistem telah tamat\nMulakan perkongsian semula untuk meneruskan',
  'system_audio.owner_only_stopped':
    'Perkongsian audio sistem telah tamat\nHanya pemilik bilik boleh berkongsi audio ini',

  // ─── Perundangan ─────────────────────────────────────────────────
  'legal.title': 'Catatan perkhidmatan',
  'legal.content_html':
    '<strong>Dasar Privasi</strong><br><span data-legal-standard-storage>Pada rangkaian yang sama, kebanyakan kandungan sesi dihantar terus antara peranti. Pelayan isyarat hanya memproses data pengendalian bilik, pengesahan dan penyambungan semula untuk tempoh yang singkat; sesetengah data sesi jarak jauh atau berskala besar dihantar melalui Cloudflare. Fail jarak jauh disimpan sehingga 24 jam dalam storan Cloudflare peribadi; hanya peserta bilik diberikan akses muat turun sementara. MUSIXQUARE mengakses, menganalisis atau menyimpan data hanya untuk menyediakan, mengendalikan dan melindungi perkhidmatan.</span><span data-legal-pro-storage>Bilik PRO menyimpan di Cloudflare keadaan sesi, ahli, senarai main, main balik dan muat naik yang diperlukan untuk pengendalian. Fail asal senarai main kekal dalam storan Cloudflare peribadi; hanya peserta bilik boleh memuat turunnya melalui URL berjangka pendek. Fail dipadamkan apabila pentadbir bilik mengalih keluarnya daripada senarai main atau pengendali memadamkan data bilik. MUSIXQUARE mengakses, menganalisis atau menyimpan data hanya untuk menyediakan, mengendalikan dan melindungi perkhidmatan.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Ketahui lebih lanjut</a><br><br><strong>Notis Hak Cipta</strong><br>Kandungan yang dikongsi melalui MUSIXQUARE dimiliki oleh pemegang hak masing-masing. Perkongsian audio sistem dan perkongsian fail adalah untuk kegunaan peribadi. Pengguna bertanggungjawab terhadap pengedaran tanpa kebenaran atau penghantaran awam kandungan berhak cipta. Perkongsian YouTube menggunakan kaedah main balik rasmi, manakala pengiraan tontonan dan pengurusan hak tertakluk pada dasar perkhidmatan tersebut serta tetapan pemegang hak. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Ketahui lebih lanjut</a><br><br><strong>Penafian</strong><br>MUSIXQUARE disediakan secara percuma. Sesetengah ciri bergantung pada perkhidmatan luar seperti YouTube atau Cloudflare, maka batasan sementara mungkin berlaku jika perkhidmatan tersebut berubah atau tidak tersedia. Kualiti penyegerakan audio masa nyata dan perkongsian jarak jauh boleh berbeza dengan ketara bergantung pada rangkaian, dasar pelayar dan prestasi peranti. Caj data mudah alih mungkin dikenakan apabila Wi-Fi tidak digunakan. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Ketahui lebih lanjut</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Perihal</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Status</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Sejarah</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Reka Bentuk</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Terjemah</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default ms;
