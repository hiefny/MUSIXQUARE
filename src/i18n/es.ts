/**
 * MUSIXQUARE - Spanish Translations
 *
 * Untranslated keys fall back to English.
 */

import en from './en.ts';
import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const es: Record<I18nKey, string> = {
  ...en,

  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Convierte teléfonos, tabletas y computadoras en un único sistema de audio inalámbrico y sincronizado. Disfruta junto a otros de música, YouTube y el audio del sistema en el navegador, sin instalar nada.',
  'app.start_failed': 'No se pudo iniciar la aplicación',
  'app.start_failed_hint': 'Revisa tu conexión a internet e inténtalo de nuevo.',
  'app.javascript_title': 'Activa JavaScript',
  'app.javascript_required':
    'MUSIXQUARE necesita JavaScript. Actívalo en la configuración del navegador e inténtalo de nuevo.',
  // Common
  'common.ok': 'Aceptar',
  'common.cancel': 'Cancelar',
  'common.delete': 'Borrar',
  'common.close': 'Cerrar',
  'common.skip_to_content': 'Saltar al contenido',
  'common.skip_to_chat': 'Saltar al chat',
  'common.skip_to_settings': 'Saltar a los ajustes',
  'common.reset': 'Restablecer',
  'common.clear_input': 'Borrar entrada',
  'common.refresh': 'Actualizar',
  'common.retry': 'Reintentar',
  'common.later': 'Más tarde',
  'common.next': 'Siguiente',
  'common.start': 'Comenzar',
  'common.info': 'Información',
  'common.stay': 'Quedarse',
  'common.leave': 'Salir',
  'common.stop': 'Detener',
  'common.pause': 'Pausar',
  'setup.carousel_pause': 'Pausar la rotación automática de diapositivas',
  'setup.carousel_dot_aria': 'Diapositiva {{current}} de {{total}}',
  'common.message': 'Mensaje',
  'common.mix': 'Mezcla',
  'common.wait': 'Un momento...',
  'common.guest': 'Participante',
  'common.help': 'Ayuda',
  'common.increase': 'Aumentar',
  'common.decrease': 'Disminuir',
  'common.done': 'Listo',
  'common.sync': 'Sincronizar',
  'common.on': 'Encendido',
  'common.off': 'Apagado',

  'screensaver.back': 'Volver a MUSIXQUARE',
  'screensaver.turn_on': 'Activar salvapantallas',
  'screensaver.name': 'Salvapantallas',
  'account.login_title': 'Iniciar sesión',
  'account.login_cancelled': 'Se canceló el inicio de sesión',
  'account.login_failed': 'No se pudo iniciar sesión\nInténtalo de nuevo',
  'account.login_popup_blocked':
    'El navegador bloqueó la ventana de inicio de sesión\nPermite las ventanas emergentes e inténtalo de nuevo',
  'account.session_ended': 'Tu sesión de cuenta ha terminado\nInicia sesión de nuevo',
  'account.welcome_back': 'Qué bueno verte de nuevo\n{{name}}',
  'account.login_message':
    'Inicia sesión con Google para conservar tu apodo entre salas. Puedes continuar sin iniciar sesión.',
  'account.login_message_nickname': 'Inicia sesión con Google para cambiar tu apodo.',
  'account.google_continue': 'Continuar con Google',
  'account.terms': 'Términos',
  'account.privacy': 'Privacidad',
  'account.unavailable':
    'El inicio de sesión no está disponible temporalmente. Puedes continuar sin él.',
  'account.still_unavailable': 'Todavía no se puede iniciar sesión\nInténtalo de nuevo más tarde',
  'account.account_title': 'Cuenta',
  'account.stats_sessions_label': 'Salas en las que participaste',
  'account.stats_listening_label': 'Tiempo de escucha',
  'account.stats_tracks_label': 'Contenido reproducido',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} s',
  'account.stats_minutes_value': '{{minutes}} min',
  'account.stats_hours_minutes_value': '{{hours}} h {{minutes}} min',
  'account.change_nickname': 'Cambiar apodo',
  'account.logout': 'Cerrar sesión',
  'account.delete_account': 'Eliminar cuenta',
  'account.nickname_title': 'Configurar apodo',
  'account.nickname_message': 'Elige el apodo que usarás en MUSIXQUARE.',
  'account.nickname_placeholder': 'Apodo',
  'account.nickname_hint': 'Usa hasta 12 caracteres',
  'account.nickname_required': 'Ingresa un apodo',
  'account.nickname_whitespace': 'El apodo no puede contener espacios ni caracteres invisibles',
  'account.nickname_taken': 'Ese apodo ya está en uso',
  'account.nickname_saved': 'Apodo cambiado a {{name}}',
  'account.action_failed': 'No se pudo actualizar la cuenta\nInténtalo de nuevo',
  'account.logout_failed': 'No se pudo cerrar sesión\nInténtalo de nuevo',
  'account.delete_confirm_title': '¿Eliminar tu cuenta?',
  'account.delete_confirm_message':
    'Se eliminarán tu apodo, tus sesiones de inicio de sesión, tus estadísticas de escucha y los permisos de sala vinculados a tu cuenta. Si eres propietario de una sala PRO, se cerrará de inmediato para todos y no podrás volver a abrirla por tu cuenta. El contenido compartido en una sala seguirá la política de conservación de esa sala.',
  'account.deleting': 'Tu cuenta se está eliminando',
  'account.delete_pending':
    'Tu cuenta se está eliminando\nLos permisos PRO se están retirando de forma segura y la eliminación finalizará automáticamente',
  'account.deleted': 'Tu cuenta se ha eliminado',
  'account.delete_failed':
    'No se pudo confirmar si tu cuenta se eliminó\nVuelve a abrir la ventana de la cuenta en un momento para comprobarlo',
  'common.previous': 'Diapositiva anterior',
  'common.next_desc': 'Diapositiva siguiente',
  'common.volume_percent': 'Volumen: {{val}}%',
  'common.youtube_device_volume':
    'Usa los botones de volumen del dispositivo para ajustar el volumen de YouTube',
  'common.muted': 'Silenciado',
  'common.original': 'Original',
  'common.left': 'Izquierda',
  'common.right': 'Derecha',
  'common.woofer': 'Woofer',
  'common.revoke': 'Revocar',
  'common.system': 'Sistema',
  'common.unknown': 'Desconocido',
  'common.youtube_video': 'Video de YouTube',
  'common.peer': 'Participante',

  // Navigation
  'nav.home': 'Inicio',
  'nav.home_new_chat': 'Inicio, mensajes nuevos en el chat',
  'nav.playlist': 'Lista',
  'nav.settings': 'Ajustes',
  'nav.help': 'Ayuda',
  'nav.connect': 'Conectar',
  'nav.main_menu': 'Menú principal',
  'nav.playlist_compact': 'Lista',
  'nav.connect_compact': 'Conectar',
  'nav.settings_compact': 'Ajustes',
  'nav.go_home': 'Ir al inicio',

  // Role
  'role.center_placement': 'Coloca el dispositivo en el centro',
  'role.left_placement': 'Coloca el dispositivo a la izquierda',
  'role.right_placement': 'Coloca el dispositivo a la derecha',
  'role.subwoofer_placement': 'Coloca el dispositivo donde los graves se distribuyan bien',

  // Settings
  'settings.theme': 'Tema',
  'settings.ui_sounds': 'Sonidos de interfaz',
  'settings.sync_settings': 'Sincronización de ajustes',
  'settings.sync_settings_desc':
    'Los dispositivos con este ajuste activado sincronizan el volumen y los efectos de audio.',
  'settings.audio_locked_desc':
    'Desactiva la sincronización de ajustes para cambiar solo este dispositivo.',
  'settings.audio_lock_checking_desc': 'Comprobando el permiso de administrador.',
  'settings.virtual_effects_title': 'Efectos virtuales',
  'settings.virtual_effects_desc':
    'Aplica efectos sintetizados al audio. Puede causar una distorsión intensa.',
  'settings.virtual_effect_bass': 'Graves',
  'settings.virtual_effect_treble': 'Agudos',
  'settings.virtual_effect_surround': 'Envolvente',
  'settings.language_desc': 'Elige un idioma o usa el idioma del sistema.',
  'settings.theme_desc': 'Elige entre el tema claro y el oscuro.',
  'player.visualizer_mode_hint': 'Elige cómo se visualiza el sonido.',
  'player.visualizer_help':
    'Pulsa el visualizador de audio en el inicio para cambiar entre círculo y espectro.',
  'settings.ui_sounds_desc': 'Activa o desactiva los sonidos de avisos, entrada, salida y toques.',
  'settings.reverb_desc': 'Ajusta la reverberación y la resonancia del sonido.',
  'settings.eq_desc': 'Ajusta el timbre del sonido. Úsalo junto con el control de volumen.',
  'settings.surround_desc': 'Aumenta la separación para dar más amplitud al sonido.',
  'settings.bass_desc': 'Sintetiza bajas frecuencias para dar más pegada.',
  'settings.exciter_desc': 'Genera frecuencias ultraaltas para dar más claridad.',
  'settings.role_center_desc':
    'Este dispositivo funciona como altavoz central.\nColócalo en el centro.',
  'settings.role_left_desc':
    'Este dispositivo funciona como altavoz izquierdo.\nColócalo a la izquierda.',
  'settings.role_right_desc':
    'Este dispositivo funciona como altavoz derecho.\nColócalo a la derecha.',
  'settings.role_subwoofer_desc':
    'Este dispositivo funciona como subwoofer.\nColócalo donde los graves se distribuyan bien.',
  'settings.dark': 'Oscuro',
  'settings.light': 'Claro',
  'player.visualizer_circular': 'Circular',
  'player.visualizer_spectrum': 'Espectro',
  'settings.language': 'Idioma · Language',
  'settings.language_select': 'Seleccionar',
  'settings.language_system': 'Sistema',
  'settings.language_dialog_title': 'Seleccionar idioma',
  'settings.help_translate': 'Ayuda a traducir',
  'settings.language_select_aria': 'Abrir lista de idiomas',
  'settings.language_manual_aria': 'Seleccionar idioma manualmente',
  'settings.language_system_aria': 'Usar idioma del sistema',
  'settings.advanced_audio': 'Audio avanzado',
  'settings.spatial_audio': 'Audio espacial',
  'settings.reverb_title': 'Reverberación',
  'settings.rvb_studio': 'Estudio',
  'settings.rvb_arena': 'Estadio',
  'settings.rvb_advanced': 'Avanzado',
  'settings.rvb_off': 'Apagado',
  'settings.reverb_mix': 'Mezcla de reverberación',
  'settings.reverb_decay': 'Decaimiento de reverberación',
  'settings.reverb_predelay': 'Pre-retardo de reverberación',
  'settings.reverb_lowcut': 'Paso alto de reverberación',
  'settings.reverb_highcut': 'Paso bajo de reverberación',
  'settings.decay_time': 'Tiempo de decaimiento',
  'settings.predelay': 'Pre-retardo',
  'settings.eq_title': 'Ecualizador',
  'settings.eq_band_aria': 'Ecualizador {{freq}}',
  'settings.eq_bright': 'Brillante',
  'settings.eq_warm': 'Cálido',
  'settings.eq_advanced': 'Avanzado',
  'settings.eq_off': 'Apagado',
  'settings.lowpass': 'Paso bajo',
  'settings.highpass': 'Paso alto',
  'settings.surround_title': 'Sonido envolvente virtual',
  'settings.bass_title': 'Graves virtuales',
  'settings.exciter_title': 'Agudos virtuales',
  'settings.subwoofer_adjust': 'Corte del subwoofer',
  'settings.subwoofer_cutoff': 'Frecuencia de corte del subwoofer',
  'settings.default_0pct': 'Predeterminado 0%',
  'settings.default_01s': 'Predeterminado 0,1 s',
  'settings.default_20khz': 'Predeterminado 20,0 kHz',
  'settings.default_20hz': 'Predeterminado 20 Hz',
  'settings.default_120hz': 'Predeterminado 120 Hz',
  'settings.default_5s': 'Predeterminado 5,0 s',
  'settings.invite_code': 'Código de invitación',
  'settings.leave_session': 'Salir de la sala',
  'connect.rename_reserved': 'Este apodo está reservado',
  'connect.rename_profanity': 'Apodo inapropiado detectado',
  'settings.invite_share': 'Invitar y compartir',
  'settings.subtab.general': 'General',
  'settings.subtab.audio': 'Audio',
  'settings.subtab.connect': 'Conectar',
  'settings.subtab.help': 'Ayuda',

  // Player
  'player.no_media': 'No hay contenido en reproducción',
  'player.select_file_hint': 'Selecciona un archivo o revisa la lista',
  'player.wait_for_media_hint': 'Lo que se reproduzca sonará sincronizado',
  'player.visualizer': 'Visualizador de audio',
  'player.seek': 'Posición de reproducción',
  'player.seek_unavailable_system_audio':
    'No puedes cambiar la posición mientras se comparte el audio del sistema',
  'player.live': 'En vivo',
  'player.go_live': 'Ir a la transmisión en vivo',
  'player.volume': 'Volumen',
  'player.toggle_mute': 'Silenciar',
  'player.fullscreen': 'Pantalla completa',
  'player.prev_track': 'Pista anterior',
  'player.next_track': 'Pista siguiente',
  'player.play_aria': 'Reproducir',
  'player.repeat_off_aria': 'Repetición desactivada',
  'player.repeat_all_aria': 'Repetición de todas las pistas',
  'player.repeat_one_aria': 'Repetición de la pista actual',
  'player.syncing_aria': 'Sincronizando',
  'player.playback_control_required_tip': 'Permiso necesario para controlar la reproducción',
  'player.media_management_required_tip': 'Permiso necesario para gestionar contenido',
  'player.not_ready_tip': 'Aún no está listo',
  'player.track_unplayable_tip': 'No se puede reproducir esta pista',
  'player.volume_locked_tip':
    'Desactiva la sincronización de ajustes para cambiar solo este dispositivo',
  'player.playback_control_checking_tip': 'Comprobando el permiso para controlar la reproducción',
  'player.media_management_checking_tip': 'Comprobando el permiso para gestionar contenido',
  'player.admin_permission_checking_tip': 'Comprobando el permiso de administrador',
  'player.shuffle_mode': 'Aleatorio',
  'player.sync_compact': 'Sinc.',
  'player.sync_aria': 'Sincronizar',
  'player.syncing_compact': 'Sinc.…',
  'player.play_media': 'Reproducir contenido',
  'player.play_media_compact': 'Medios',
  'player.play_media_action': 'Reproducir contenido',
  'player.add_media': 'Añadir contenido',
  'player.play_start': 'Añadir a la lista',
  'player.select_media': 'Selecciona el contenido que quieres reproducir',
  'player.play_together': 'Sincronizar reproducción',
  'player.play_speakers': 'Usar como altavoz',
  'player.auto_sync_label': 'Auto (ms)',
  'player.manual_sync_label': 'Sincronización manual (ms)',
  'player.manual_sync_hint': 'Pulsa + si este dispositivo suena atrasado o - si suena adelantado',

  // Playlist
  'playlist.jump_to_current': 'Ir a la pista en reproducción',
  'playlist.item_tracks_aria': 'Pistas de {{title}}',
  'playlist.reorder_handle': 'Reordenar {{title}}, posición {{position}}',
  'playlist.move_up': 'Mover hacia arriba',
  'playlist.move_down': 'Mover hacia abajo',
  'playlist.reorder_position': '{{title}}, posición {{position}} de {{total}}',
  'playlist.reorder_lifted':
    'Pista levantada. {{title}}, posición {{position}} de {{total}}. Muévela con las flechas o con los botones Mover hacia arriba y Mover hacia abajo, y pulsa el control otra vez para soltarla.',
  'playlist.reorder_dropped': 'Pista soltada. {{title}}, posición {{position}} de {{total}}',
  'playlist.reorder_cancelled':
    'Se canceló el cambio de orden. {{title}}, posición {{position}} de {{total}}',
  'playlist.reorder_failed': 'No se pudo mover la pista',
  'playlist.repeat_all': 'Repetición de todas las pistas activada',
  'playlist.repeat_one': 'Repetición de la pista actual activada',
  'playlist.repeat_off': 'Repetición desactivada',
  'playlist.shuffle_on': 'Aleatorio activado',
  'playlist.shuffle_off': 'Aleatorio desactivado',
  'playlist.empty_hint': 'Aún no hay contenido',
  'playlist.loading_info': 'Cargando información de la pista...',
  'playlist.sub_load_failed':
    'No se pudo cargar la información del video. Pulsa para intentarlo de nuevo',
  'playlist.select_track': 'Seleccionar {{title}}',
  'playlist.select_mode_hint': 'Seleccionar esta pista y entrar en el modo de selección',
  'playlist.deselect_all': 'Deseleccionar todo',
  'playlist.select_all': 'Seleccionar todo',
  'playlist.selected_count': '{{count}} seleccionados',
  'playlist.slots_title': 'Varias listas',
  'playlist.slots_subtitle':
    'Puedes usar varias listas de reproducción para cambiar rápido entre grupos de pistas.',
  'playlist.slot_tracks': '{{count}} pistas',
  'playlist.move_title': 'Mover {{count}} pistas',
  'playlist.copy_action': 'Copiar',
  'playlist.move_action': 'Mover',
  'playlist.video_fallback': 'Cargando...',
  'playlist.track_fallback': 'Pista {{idx}}',
  'playlist.video_number': 'Video {{idx}}',
  'playlist.deferred_load_hint': 'Reproduce para cargar la lista completa de pistas',
  'playlist.host_answer_pending':
    'Esperando respuesta del dispositivo del anfitrión\nTu solicitud puede aplicarse más tarde',
  'playlist.queue_full': 'La lista de reproducción está llena',
  'playlist.mutation_retry': 'La lista de reproducción cambió\nInténtalo de nuevo',
  'transfer.host_busy':
    'El anfitrión está procesando otro archivo\nInténtalo de nuevo en un momento',

  // Connect
  'connect.qr_title': 'Invitar por QR o enlace',
  'connect.invite_qr_aria': 'Código QR de invitación',
  'connect.device_list': '{{count}} dispositivos conectados',
  'connect.administrator_list': '{{count}} administradores',
  'connect.room_owner_role': 'Propietario de la sala',
  'connect.administrator_role': 'Administrador',
  'connect.administrator_offline': 'Sin conexión',
  'connect.administrator_settings_aria': 'Editar permisos de administrador de {{name}}',
  'connect.administrator_revoke_aria': 'Revocar permisos de administrador de {{name}}',
  'connect.administrator_grant_aria': 'Conceder permisos de administrador a {{name}}',
  'connect.kick_member_aria': 'Expulsar a {{name}}',
  'connect.kick_device_aria': 'Expulsar {{name}}',
  'connect.administrator_revoke_title': '¿Revocar los permisos de administrador de {{name}}?',
  'connect.administrator_revoke_message': 'No se expulsará a esta persona de la sala.',
  'connect.permissions_title': 'Permisos de {{name}}',
  'connect.permission_media_add': 'Gestionar contenido',
  'connect.permission_playback_control': 'Controlar reproducción',
  'connect.permission_members_kick': 'Expulsar miembros',
  'connect.permission_chat_notice': 'Publicar avisos en el chat',
  'connect.permission_inherited': 'Incluido',
  'connect.kick_member_message': '¿Expulsar todos los dispositivos conectados como {{name}}?',
  'connect.device_toggle': 'Dispositivos conectados de {{name}}',
  'connect.device_label': 'Dispositivo {{platform}} ({{code}})',
  'connect.device_label_other': 'Otro dispositivo ({{code}})',
  'connect.current_device': 'Este dispositivo',
  'connect.no_session': 'Crea una sala primero',
  'connect.generating_qr': 'Generando código QR...',
  'connect.qr_load_failed': 'No se pudo cargar el código QR',
  'connect.kick_title': 'Expulsar dispositivo',
  'connect.kick_member_title': 'Expulsar participante',
  'connect.kick_message': '¿Expulsar {{name}} de la sala?',
  'connect.kick_yes': 'Expulsar',
  'connect.kick_no': 'No',
  'connect.kicked_title': 'Te han expulsado',
  'connect.kicked_message': 'El anfitrión o un administrador te expulsó de esta sala.',
  'connect.copy_invite_link': 'Copiar enlace',
  'connect.link_copied': 'Enlace de invitación copiado',
  'connect.code_copied': 'Código de invitación copiado',
  'connect.room_password_title': 'Contraseña de la sala',
  'connect.room_password_on': 'Contraseña aplicada',
  'connect.room_password_show': 'Mostrar contraseña',
  'connect.room_password_hide': 'Ocultar contraseña',
  'connect.room_password_copied': 'Contraseña de la sala copiada',
  'connect.room_password_invalid': 'Ingresa 8 dígitos',
  'connect.room_password_disabled': 'Los participantes ya no necesitan la contraseña de la sala',
  'connect.room_password_apply_pending':
    'La nueva contraseña se aplicará cuando se recupere la conexión',
  'connect.change_not_saved': 'Los ajustes de la sala cambiaron, así que no se guardó nada',
  'connect.pin_enabled_removed_message':
    'El anfitrión definió una contraseña para la sala. Ingrésala para volver a unirte.',
  'connect.pin_changed_removed_message':
    'El anfitrión cambió la contraseña de la sala. Ingresa la nueva contraseña para volver a unirte.',
  'connect.signaling_healthy': 'Servidor de la sala disponible',
  'connect.signaling_expired': 'Conexión a la sala finalizada',
  'connect.signaling_expired_detail':
    'El plazo para reconectarse a esta sala ha vencido.\nLa reproducción actual continúa. Si vuelves a unirte, te desconectarás de la sala actual y la reproducción se detendrá.',
  'connect.signaling_rejoin': 'Volver a unirse',
  'connect.signaling_recovering': 'Reconectando…',
  'connect.signaling_failed': 'Falló la conexión con el servidor',
  'connect.signaling_recover_action': 'Reconectar',
  'connect.signaling_recovery_wait': 'Comprobando de nuevo el servidor de la sala.',
  'connect.signaling_reconnecting': 'Reconectando con el servidor de la sala · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Se restableció la conexión con el servidor de la sala.',
  'connect.signaling_exhausted':
    'El servidor de la sala no responde.\nNo se pueden conectar nuevos participantes.',
  'connect.signaling_exhausted_device':
    'Este dispositivo no puede acceder al servidor de la sala.\nRevisa tu conexión a internet.',
  'connect.signaling_retry': 'Reintentar',
  'connect.signaling_restart': 'Reiniciar la sala',
  'connect.signaling_new_room': 'Crear una sala nueva',

  // Setup and demo
  'setup.host_button': 'Crear sala',
  'setup.guest_button': 'Unirse a una sala',
  'setup.demo_button': 'Explorar la app',
  'demo.prompt_title': 'Descubre MUSIXQUARE',
  'demo.prompt_message':
    '¡Te damos la bienvenida! ¿Quieres hacer un recorrido rápido por nuestras funciones?',
  'demo.prompt_cta': 'Iniciar recorrido',
  'demo.prompt_later': 'Más tarde',
  'demo.try_later_toast': 'Haz el recorrido cuando quieras desde la pestaña Ayuda',
  'demo.track_info': 'Info de la pista',
  'demo.exit': 'Salir del recorrido',
  'demo.credit': 'Pista demo',
  'demo.role_title': 'Configura el rol de este dispositivo',
  'demo.effects_title': 'Probar efectos',
  'demo.reverb': 'Reverberación',
  'demo.bass_boost': 'Más graves',
  'demo.treble_boost': 'Agudos extra',
  'demo.surround': 'Envolvente',
  'demo.role_bass_short': 'Graves',
  'demo.role_center_short': 'Centro',
  'demo.step_nav_label': 'Pasos del recorrido',
  'demo.step_connect': '1. Conectar',
  'demo.step_role': '2. Elegir rol',
  'demo.step_effects': '3. Efectos',
  'demo.step_finish': '4. Salir',
  'demo.session_title': 'Tu sala: {{code}}',
  'demo.session_subtitle': 'Puedes invitar otro dispositivo cuando quieras.',
  'demo.session_body_connected':
    '{{count}} dispositivos están conectados ahora.\nConfigura un rol para cada dispositivo.',
  'demo.session_body_alone':
    'Solo este dispositivo está conectado ahora.\nInvita otro dispositivo.',
  'demo.effects_step_title': 'Crea tu propia experiencia de sonido premium.',
  'demo.effects_step_subtitle':
    'Puedes afinar estos efectos avanzados en cualquier momento en Ajustes.',
  'demo.finish_step_title': '¡Todo listo!',
  'demo.finish_step_subtitle': 'Ya puedes empezar a reproducir en sincronía.',
  'demo.track_list_label': 'Lista de pistas demo',
  'demo.host_only_exit': 'Solo el anfitrión puede tocar esto',
  'demo.host_only_tip': 'Solo para el anfitrión',
  'demo.host_ended': 'El anfitrión terminó el recorrido',
  'demo.external_playback_stopped':
    'El recorrido detuvo la reproducción actual de YouTube o audio del sistema',
  'setup.how_to_connect': 'Cómo conectar',
  'setup.set_role': 'Rol del dispositivo',
  'setup.what_sound': '¿Qué debe sonar aquí?',
  'setup.change_later': 'Puedes ajustar esto en cualquier momento en Ajustes.',
  'setup.welcome_title': 'Te damos la bienvenida',
  'setup.join_session_subtitle': 'Vas a entrar a la sala {{code}}.',
  'setup.select_role': 'Selecciona un rol',
  'setup.select_role_alt': 'Selecciona un rol',
  'setup.greeting': '¡Hola!',
  'setup.hello_select_role': 'Crea una sala o únete a una.',
  'setup.enter_code': 'Ingresa el código de invitación de 6 dígitos',
  'setup.enter_host_code': 'Ingresa el código de invitación',
  'setup.enter_host_code_alt': 'Escanea el código QR o ingresa el código.',
  'setup.scan_qr': 'Escanear código QR',
  'setup.camera_permission_denied':
    'Permiso de cámara denegado\nActívalo en los ajustes del navegador o ingresa el código',
  'setup.camera_not_found': 'No se encontró una cámara disponible\nIngresa el código',
  'setup.camera_unavailable': 'No se pudo iniciar la cámara\nIngresa el código',
  'setup.camera_stream_stalled':
    'La vista de la cámara no se inició\nAbre la app en el navegador o ingresa el código',
  'setup.connect_devices': 'Conecta tus otros dispositivos para comenzar.',
  'setup.enter_code_connect': 'Código de invitación',
  'setup.last_step': '¡Empecemos!',
  'setup.joining': 'Entrando...',
  'setup.six_digit_enter': 'Ingresa el número de 6 dígitos',

  // Help
  'help.need_help': '¿Necesitas ayuda?',
  'help.install_app': 'Instalar aplicación web',
  'help.local_recommended': 'Red local recomendada',
  'help.connect_all_wifi': 'Las conexiones en la misma red son las más fiables',
  'help.local_file': 'Elegir archivo local',
  'help.load_local': 'Cargar archivo local',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects': 'En modo YouTube, los roles y efectos de audio no están disponibles.',
  'help.media_synced_detail':
    'El contenido seleccionado se reproduce a la vez en todos los dispositivos conectados.',
  'help.wifi_hotspot': 'Un punto de acceso también puede ponerlos a todos en la misma red',

  // YouTube
  'youtube.enter_link': 'Ingresa un enlace de YouTube',
  'youtube.enter_source': 'Enlace de YouTube o búsqueda',
  'youtube.enter_link_prompt': 'Ingresa un enlace de YouTube o una búsqueda',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Ver YouTube juntos',
  'youtube.ready': '¡YouTube está listo!\nToca Reproducir',
  'youtube.thumbnail': 'Miniatura de vista previa de YouTube',
  'youtube.load_fail': 'No se pudo cargar YouTube\nRevisa tu conexión a internet',
  'youtube.video_unavailable': 'Video no disponible, saltando a la siguiente pista',
  'youtube.device_unavailable': 'Este dispositivo no puede reproducir este video',
  'youtube.device_unavailable_next':
    'Este dispositivo no puede reproducir este video\nPrueba con la siguiente pista',
  'youtube.video_unplayable': 'Este video no se puede reproducir',
  'youtube.load_timeout': 'Se agotó el tiempo de carga de YouTube\nInténtalo de nuevo',
  'youtube.invalid_link': 'Enlace de YouTube no válido',
  'youtube.effects_disabled':
    'Ver YouTube juntos\nLos efectos de audio avanzados están desactivados',
  'youtube.enter_link_placeholder': 'Ingresa un enlace de video o lista de reproducción',
  'youtube.enter_source_toast': 'Ingresa un enlace de YouTube o una búsqueda',
  'youtube.fetching_info': 'Cargando información del video...',
  'youtube.fetch_failed': 'No se pudo cargar la información del video',
  'youtube.link_refused':
    'No se puede añadir este enlace\nPuede ser privado, estar eliminado o no estar permitido fuera de YouTube',
  'youtube.playlist_too_long':
    'La lista de reproducción es demasiado larga\nSe pueden añadir hasta 5.000 videos',
  'youtube.playlist_name_unknown':
    'No se conoce el nombre de la lista de reproducción, pero se puede añadir',
  'youtube.playlist_refused_video_added':
    'No se pudo cargar la lista de reproducción, se añade solo este video',
  'youtube.enter_link_toast': 'Ingresa un enlace de YouTube',
  'youtube.tap_to_play': 'TOCA PARA REPRODUCIR',
  'youtube.added_to_playlist': 'Añadido a la lista de reproducción',
  'youtube.search_button': 'Buscar',
  'youtube.search_prompt': 'Presiona Enter o Buscar para encontrar videos',
  'youtube.search_prompt_long':
    'Presiona Enter o Buscar para buscar con los primeros 120 caracteres',
  'youtube.searching': 'Buscando en YouTube...',
  'youtube.search_no_results': 'No se encontraron videos',
  'youtube.search_failed': 'No se pudo buscar en YouTube\nInténtalo de nuevo en un momento',
  'youtube.search_limited':
    'La búsqueda no está disponible ahora\nPega un enlace de YouTube para añadirlo',
  'youtube.search_selected': 'El video seleccionado está listo para añadir',
  'youtube.search_results': 'Resultados de búsqueda de YouTube',
  'youtube.live_sync_warning':
    'Las transmisiones en vivo son difíciles de sincronizar con precisión',

  // Network
  'network.disconnected': 'Sin conexión',
  'network.cant_join': 'No se encontró la sala.\nRevisa tu red.',
  'network.session_full': 'La sala está llena',
  'network.session_full_detail':
    'Esta sala ya tiene el máximo de 100 dispositivos conectados, incluido el anfitrión.',
  'network.op_granted': 'Permiso de administrador concedido',
  'network.op_revoked': 'Permiso de administrador revocado',
  'network.op_ended_by_login': '{{name}} inició sesión y ya no tiene permiso de administrador',

  // Transfer
  'transfer.demo_loading': 'Cargando pista demo desde el servidor...',
  'transfer.demo_loaded': 'Pista demo lista',
  'transfer.demo_load_fail': 'Error al cargar el recorrido\nInténtalo de nuevo en un momento',
  'transfer.demo_loading_short': 'Cargando pista demo...',
  'transfer.file_requesting': 'Solicitando archivo...',
  'transfer.file_sending': 'Enviando archivo...',
  'transfer.file_wait': 'Esperando archivo...\nUn momento',
  'share.remote.uploading': 'Subiendo archivo...',
  'share.remote.upload_ready': 'Uso compartido remoto listo',
  'share.remote.waiting': 'Esperando archivo remoto...',
  'share.remote.downloading': 'Descargando archivo remoto...',
  'share.remote.upload_failed': 'Error al compartir archivo remoto: {{msg}}',
  'share.remote.retry_message':
    'Los participantes remotos no pueden escuchar esta pista. ¿Quieres intentarlo de nuevo?',
  'share.remote.timeout': 'Tiempo agotado al compartir el archivo',
  'share.remote.too_large': 'Archivo demasiado grande (máximo 200 MB)',
  'share.remote.network_error': 'Error de red al compartir de forma remota',
  'share.remote.download_network_error':
    'Error de red al descargar el archivo\nVuelve a entrar a la sala para intentarlo de nuevo',
  'share.remote.rate_limited': 'Demasiadas subidas remotas\nInténtalo de nuevo en un momento',
  'share.remote.upload_limited':
    'Se alcanzó el límite de subida de archivos\nEspera una hora como máximo y vuelve a intentarlo',
  'share.remote.quota_reached':
    'Se alcanzó el límite de almacenamiento remoto\nEspera una hora como máximo y vuelve a intentarlo',
  'share.remote.expired':
    'El enlace del archivo remoto expiró\nVuelve a entrar a la sala para intentarlo de nuevo',
  'share.remote.unavailable':
    'No se pudo compartir de forma remota\nInténtalo de nuevo en un momento',
  'transfer.preload_fail': 'No se pudo cargar la pista\nSe reintentará la transferencia de archivo',
  'transfer.download_finishing': 'Finalizando descarga...',
  'transfer.preparing_next': 'Preparando siguiente pista...',
  'transfer.preparation_delayed':
    'La preparación se está retrasando...\nSolicitando de nuevo el archivo al anfitrión',
  'transfer.receiving': 'Recibiendo...',
  'transfer.check_conn_type': 'Verificando la conexión...',
  'transfer.preload_pending': 'Esperando precarga: {{name}}',
  'transfer.preparing_name': 'Preparando: {{name}}',
  'transfer.recovery_failed':
    'No se pudo descargar el archivo\nVuelve a entrar a la sala para intentarlo de nuevo',
  'transfer.source_unreadable':
    'No se puede leer el archivo para enviarlo a los participantes\nAñade la pista de nuevo',

  // System Audio Sharing
  'system_audio.button': 'Audio del sistema',
  'system_audio.button_preparing': 'Preparando para compartir...',
  'system_audio.host_tab_only_tip': 'Solo desde la pestaña que abrió la sala',
  'system_audio.sharing': 'Compartiendo audio del sistema',
  'system_audio.receiving': 'Recibiendo audio del sistema',
  'system_audio.owner_active': '{{name}} está compartiendo el audio del sistema',
  'system_audio.host_active': 'El anfitrión está compartiendo el audio del sistema',
  'system_audio.owner_preparing': '{{name}} se está preparando para compartir el audio del sistema',
  'system_audio.pro_preparing': 'Preparando el audio del sistema para compartir',
  'system_audio.pro_releasing':
    'Tu uso compartido anterior aún se está cerrando\nInténtalo de nuevo en un momento',
  'system_audio.pro_publish_failed': 'No se pudo empezar a compartir el audio del sistema',
  'system_audio.connection_unstable':
    'La conexión de audio del sistema de {{name}} es inestable\nIntentando restablecerla',
  'system_audio.capture_denied': 'Se canceló el uso compartido de audio',
  'system_audio.no_audio_track':
    'El audio no estaba activado en la ventana para compartir\nActívalo e inténtalo de nuevo',
  'system_audio.no_audio_window':
    'No se pudo obtener audio de esa ventana\nElige una pestaña del navegador o toda la pantalla',
  'system_audio.stop': 'Dejar de compartir',
  'system_audio.stop_compact': 'Detener',
  'system_audio.started':
    'El audio del sistema puede tener algo de latencia\nBaja al mínimo el volumen de esta computadora',
  'system_audio.stopped':
    'Se dejó de compartir el audio del sistema\nReanudando la lista de reproducción',
  'system_audio.ended': 'Se dejó de compartir el audio del sistema',
  'system_audio.host_channel_locked':
    'No se pueden cambiar roles mientras se comparte el audio del sistema',
  'system_audio.effects_guest_only':
    'Audio del sistema activo\nLos efectos solo se aplican a los dispositivos de los participantes',
  'system_audio.volume_guest_only':
    'Audio del sistema activo\nEl volumen de la app solo se aplica a los dispositivos de los participantes',
  'system_audio.desktop_only':
    'Solo está disponible en computadoras con navegadores basados en Chromium (Chrome, Edge, etc.)',
  'system_audio.desktop_only_tip':
    'Solo disponible en computadoras con navegadores basados en Chromium',
  'system_audio.receive_failed':
    'No se pudo recibir el audio del sistema\nPide al anfitrión que vuelva a compartirlo',
  'system_audio.listener_unreached':
    'Algunos dispositivos no reciben el audio del sistema\nDeja de compartir y vuelve a empezar',
  'system_audio.remote_receive_limit':
    'La recepción del audio del sistema terminó después de 2 horas\nVuelve a entrar a la sala para seguir escuchando',
  'system_audio.device_limit':
    'El audio del sistema admite hasta {{count}} dispositivos\nSe incluye este dispositivo',
  'system_audio.device_limit_stopped':
    'Se dejó de compartir el audio del sistema\nHay más de {{count}} dispositivos conectados',
  'system_audio.duration_limit_stopped':
    'Se dejó de compartir el audio del sistema automáticamente\ndespués de 2 horas',
  'system_audio.duration_limit_soon':
    'El audio del sistema dejará de compartirse automáticamente\nen 5 minutos',
  'system_audio.connection_lost_stopped':
    'Se perdió la conexión y se dejó de compartir el audio del sistema\nVuelve a compartirlo para continuar',
  'system_audio.owner_only_stopped':
    'Se dejó de compartir el audio del sistema\nSolo el propietario de la sala puede compartirlo',

  // Toast
  'toast.screensaver_youtube':
    'El salvapantallas no está disponible durante la reproducción de YouTube',
  'toast.device_disconnected': '{{name}} se desconectó',
  'toast.devices_disconnected': 'Se desconectaron {{count}} dispositivos',
  'toast.device_conn_error': 'Error de conexión de {{name}}',
  'toast.device_kicked': 'Se expulsó a {{name}}',
  'toast.physical_device_kicked': 'Se expulsó: {{name}}',
  'toast.already_left_room': '{{name}} ya salió de la sala',
  'toast.administrator_already_revoked': 'El permiso de administrador ya estaba revocado',
  'toast.remote_decode_device_wait':
    'Un dispositivo no pudo reproducir esta pista\nLa reproducción continúa para los demás',
  'toast.added_tracks': '{{count}} pistas añadidas',
  'toast.tracks_left_out_full': 'No añadidas porque la lista de reproducción está llena: {{count}}',
  'toast.deleted_tracks': '{{count}} pistas eliminadas',
  'toast.copied_tracks': '{{count}} pistas copiadas',
  'toast.moved_tracks': '{{count}} pistas movidas',
  'toast.preparing': 'Preparando: {{name}}',
  'toast.file_save_error': 'Error al guardar archivo: {{name}}',
  'toast.preparing_next': 'Preparando siguiente pista... ({{name}})',
  'toast.file_read_error': 'Error al leer archivo: {{name}}',
  'toast.host_ended_connection': 'El anfitrión finalizó la conexión',
  'toast.host_background_blocked':
    'El dispositivo del anfitrión está en segundo plano\nInténtalo de nuevo cuando el anfitrión vuelva a la app',
  'toast.host_demo_blocked':
    'El anfitrión está mostrando el recorrido\nInténtalo de nuevo cuando termine',
  'toast.host_unresponsive_chat':
    'No se pudo enviar el mensaje\nEl dispositivo del anfitrión no responde',
  'toast.host_unresponsive_blocked':
    'No se pudo enviar la solicitud\nEl dispositivo del anfitrión no responde',
  'toast.host_audio_stopped':
    'El audio está detenido en el dispositivo del anfitrión\nSe reproducirá cuando el anfitrión active el audio',
  'toast.offline_chat': 'No se pudo enviar el mensaje\nRevisa tu conexión a internet',
  'toast.offline_blocked': 'No se pudo enviar la solicitud\nRevisa tu conexión a internet',
  'toast.announcement_available': 'Hay un nuevo aviso\nRevisa el chat',
  'toast.copy_failed': 'No se pudo copiar',
  'toast.email_copied': '¡Dirección de correo copiada!',
  'toast.settings_sync_enabled': 'La sincronización de ajustes está activada',
  'toast.settings_sync_admin_required':
    'La sincronización de ajustes está activada\nPara este dispositivo, apágala en Ajustes',
  'toast.language_load_failed': 'No se pudo cargar el idioma\nRevisa tu conexión a internet',
  'toast.virtual_bass_on': 'Los graves virtuales están activados',
  'toast.virtual_bass_off': 'Los graves virtuales están desactivados',
  'toast.virtual_treble_on': 'Los agudos virtuales están activados',
  'toast.virtual_treble_off': 'Los agudos virtuales están desactivados',
  'toast.virtual_surround_on': 'El sonido envolvente virtual está activado',
  'toast.virtual_surround_off': 'El sonido envolvente virtual está desactivado',
  'toast.virtual_effects_off': 'Todos los efectos virtuales están desactivados',
  'toast.media_management_required': 'Se necesita permiso para gestionar contenido',
  'toast.playback_control_required': 'Se necesita permiso para controlar la reproducción',
  'toast.member_management_required': 'Se necesita permiso para expulsar miembros',
  'toast.chat_notice_required': 'Se necesita permiso para publicar avisos en el chat',
  'toast.room_owner_required': 'Solo el propietario de la sala puede cambiar esto',
  'toast.media_management_checking':
    'Comprobando el permiso para gestionar contenido\nInténtalo de nuevo en un momento',
  'toast.playback_control_checking':
    'Comprobando el permiso para controlar la reproducción\nInténtalo de nuevo en un momento',
  'toast.member_management_checking':
    'Comprobando el permiso para expulsar miembros\nInténtalo de nuevo en un momento',
  'toast.chat_notice_checking':
    'Comprobando el permiso para publicar avisos en el chat\nInténtalo de nuevo en un momento',
  'toast.admin_permission_checking':
    'Comprobando el permiso de administrador\nInténtalo de nuevo en un momento',
  'toast.room_owner_checking':
    'Comprobando el permiso del propietario de la sala\nInténtalo de nuevo en un momento',
  'toast.host_checking': 'Comprobando el permiso del anfitrión\nInténtalo de nuevo en un momento',
  'toast.system_audio_owner_required':
    'Solo el anfitrión puede compartir el audio del sistema\nUsa la pestaña que abrió la sala',
  'toast.host_setting_required': 'Solo el anfitrión puede cambiar este ajuste',
  'toast.no_tracks': 'No hay pistas para reproducir',
  'toast.add_media_to_play': 'Añade contenido para reproducir',
  'toast.no_invite_code': 'Aún no hay código de invitación',
  'toast.cant_select_file': 'No se puede seleccionar un archivo',
  'toast.unsupported_files_excluded': 'Archivos no compatibles omitidos: {{count}}',
  'toast.oversized_files_excluded': 'Archivos de más de 200 MB omitidos: {{count}}',
  'toast.no_supported_audio_files':
    'No hay archivos de audio compatibles para añadir\nSelecciona un archivo como mp3, m4a o wav',
  'toast.folders_not_added': 'No se pueden añadir carpetas\nSelecciona los archivos de la carpeta',
  'toast.sync_reset': 'Sincronización manual restablecida a 0',
  'toast.stop_sent': 'Solicitud de detención enviada',
  'toast.hprecision_sync': 'Preparando el audio...',
  'toast.file_ready': '¡Tu archivo está listo!\nToca Reproducir',
  'toast.file_ready_too_large_for_some':
    '¡Tu archivo está listo!\nAlgunos participantes no pueden recibirlo porque supera los 200 MB',
  'toast.many_local_participants':
    'Hay más de 8 dispositivos de participantes en la misma red\nA partir del próximo archivo, pueden tardar más en recibirlos',
  'toast.sync_not_in_system_audio':
    'La sincronización no está disponible en modo de audio del sistema',
  'toast.sync_not_ready': 'Aún no está listo\nInténtalo de nuevo en un momento',
  'toast.sync_no_media':
    'No hay contenido multimedia para sincronizar\nPrimero selecciona algo para reproducir',
  'toast.track_unplayable_here':
    'Este dispositivo no puede reproducir la pista actual\nVuelve a entrar a la sala para intentarlo de nuevo',
  'toast.host_ad': 'Parece que el anfitrión está viendo un anuncio',
  'toast.yt_sync_start': 'Sincronizando...',
  'toast.yt_rendezvous_start': 'Alineando con el anfitrión...',
  'toast.yt_rendezvous_done': 'Sincronización completa',
  'toast.yt_rendezvous_host_paused': 'El anfitrión está en pausa; solo se igualó la posición',
  'toast.yt_rendezvous_no_data':
    'Aún no hay datos de reproducción del anfitrión\nInténtalo en un momento',
  'toast.yt_rendezvous_timeout': 'Falló la sincronización\nInténtalo en un momento',
  'toast.yt_manual_sync_prompt':
    'Se acaba de intentar la sincronización automática\nSi aún notas retraso, ajusta el valor ahora',
  'toast.playlist_ended': 'Terminó la reproducción del último contenido',
  'toast.connection_closing': 'Conexión perdida, ajuste no sincronizado',
  'toast.host_changed_setting': 'El volumen o los efectos de audio de la sala cambiaron',
  'toast.session_mismatch': 'Se reintentará la transferencia de archivo',

  // Error
  'error.https_required': 'HTTPS requerido: solo funciona con una conexión segura',
  'error.browser_update': 'Actualiza el navegador a una versión reciente.',
  'error.load_failed': 'Error de carga: {{msg}}',
  'error.track_unplayable': 'No se puede reproducir esta pista',
  'error.long_file_format':
    'Este dispositivo no puede reproducir archivos largos en este formato\nLos archivos MP3, FLAC, WAV y AAC sí se pueden reproducir',
  'error.audio_decode_fail': 'No se pudo reproducir la pista',
  'error.all_tracks_failed': 'No hay pistas reproducibles en la lista',
  'error.audio_engine_prepare': 'No se pudo preparar el motor de audio',
  'error.session_create_fail': 'No se pudo crear la sala',
  'error.network_generic': 'Ocurrió un error de red',
  'error.session_handshake_failed':
    'No se pudo completar la conexión a la sala. Recarga la página en ambos dispositivos e inténtalo de nuevo.',
  'error.host_unreachable':
    'No se pudo conectar con el dispositivo del anfitrión\nPrueba con otra red o pide al anfitrión que abra la app',
  'error.host_disconnected': 'Desconectado del anfitrión',
  'error.host_conn_error': 'Ocurrió un error al conectar con el anfitrión',
  'error.connect_failed': 'Conexión fallida',
  'error.peer_not_ready': 'La conexión entre dispositivos aún no está lista',
  'error.network_init_failed': 'Falló la inicialización de red',
  'error.no_host_id': 'No se encontró el ID del anfitrión',
  'error.peer_unavailable': 'No se encontró la sala\nRevisa el código de nuevo',
  'error.host_left':
    'Parece que el anfitrión salió de la sala\nSi el anfitrión abre una sala nueva, únete con el código nuevo',
  'error.host_away':
    'El anfitrión no está conectado en este momento\nInténtalo de nuevo dentro de poco',
  'error.network_issue': 'Hay un problema de red\nRevisa tu conexión a internet',
  'error.signal_server_fail':
    'No se puede acceder al servidor de la sala\nInténtalo de nuevo dentro de poco',
  'error.service_maintenance':
    'El servicio está en mantenimiento\nInténtalo de nuevo dentro de poco',
  'error.server_disconnected': 'Desconectado del servidor',
  'error.session_id_unavailable': 'El ID de sala no está disponible\nInténtalo de nuevo',
  'error.webrtc_failed':
    'No se pudieron conectar los dispositivos\nPrueba con otra red u otro navegador',
  'error.browser_unsupported':
    'Este navegador no admite conexiones en tiempo real\nPrueba la última versión de Chrome o Safari',
  'error.ssl_required': 'Se requiere una conexión segura (HTTPS)',
  'error.room_password_required': 'Esta sala requiere contraseña.',
  'error.room_password_invalid': 'La contraseña de la sala no coincide.',

  // Dialog
  'dialog.large_room_file.title': 'Compartir archivos en una sala grande',
  'dialog.large_room_file.message':
    'Hay más de 8 dispositivos de participantes en la misma red, por lo que los archivos se envían a través de un servidor de Internet. Puede tardar más.\n\n¿Continuar?',
  'dialog.continue': 'Continuar',
  'dialog.file_drop.title': 'Añadir archivos locales',
  'dialog.file_drop.message': '¿Añadir {{count}} archivos?',
  'dialog.file_drop.unsupported_notice': 'No se añadirán {{count}} archivos no compatibles.',
  'dialog.file_drop.folder_notice': 'No se añadirán carpetas.',
  'dialog.return_home_title': 'Salir de la sala',
  'dialog.return_home_msg': '¿Volver a la pantalla inicial?',
  'dialog.return_home_detail': 'Te desconectarás de la sala actual.',
  'dialog.return_home_host_detail': 'Si sales, la sala se cerrará y todos se desconectarán.',
  'dialog.return_home_uploads': 'Se cancelará la subida de {{count}} pistas.',
  'dialog.leaving_session': 'Saliendo de la sala...',
  'dialog.refreshing_session': 'Actualizando la sala...',
  'dialog.background_resume_title': 'La app pasó brevemente a segundo plano',
  'dialog.audio_recovery_title': 'El audio se pausó inesperadamente',
  'dialog.audio_recovery_message':
    'Este dispositivo no emite sonido. Toca el botón de abajo para volver a activar el audio. La sala seguirá conectada.',
  'dialog.audio_recovery_action': 'Activar audio',
  'dialog.background_resume_message':
    'Si la sincronización falla o no hay audio, cierra la app por completo y ábrela de nuevo.',
  'dialog.background_resume_host_message':
    'Si la sincronización falla o no hay audio, pausa y vuelve a reproducir.\nSi cierras la app, la sala se cerrará y todos se desconectarán.',
  'dialog.background_resume_sync_fallback_message':
    'Si la sincronización falla o no hay audio, cierra la app por completo y ábrela de nuevo.',
  'dialog.got_it': 'De acuerdo',
  'dialog.continue_using': 'Continuar',
  'dialog.leave_session': 'Salir',
  'dialog.host_unresponsive_title': 'El dispositivo del anfitrión no responde',
  'dialog.host_unresponsive_message':
    'Revisa que MUSIXQUARE esté abierto en el dispositivo del anfitrión.\nPuedes seguir esperando o salir de la sala.',
  'dialog.offline_message':
    'Revisa tu conexión a internet.\nPuedes seguir esperando o salir de la sala.',
  'dialog.keep_waiting': 'Seguir esperando',
  'dialog.keep_open_title': 'Mantén la app abierta',
  'dialog.keep_open_message':
    'Si cambias de app o se apaga la pantalla, las pistas de YouTube pueden cortarse o perder la sincronización.\nSi el dispositivo del anfitrión pasa a segundo plano, toda la sala puede detenerse.',
  'dialog.keep_open_message_pro':
    'Si cambias de app o se apaga la pantalla, las pistas de YouTube pueden cortarse o perder la sincronización.',
  'dialog.sw_update_title': 'Actualización',
  'dialog.sw_update_msg': 'Hay una nueva versión lista\nActualiza para aplicarla',
  'dialog.sw_update_apply': 'Aplicar',
  'dialog.sw_update_apply_msg':
    'Hay una nueva versión lista.\nAl aplicarla, la página se recargará.',
  'dialog.sw_update_room_host_msg':
    'Hay una nueva versión lista.\nPara aplicarla, tienes que volver a abrir la sala.',
  'dialog.sw_update_room_guest_msg':
    'Hay una nueva versión lista.\nPara aplicarla, tienes que volver a unirte a la sala.',
  'dialog.feature_refresh_title': 'Es necesario actualizar la página',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE se actualizó.\nActualiza la página para seguir usándolo con normalidad.',
  'dialog.feature_refresh_offline_msg': 'Hay un problema de red.\nRevisa tu conexión a internet.',
  'dialog.feature_refresh_room_host_note':
    'Si actualizas la página, tienes que volver a abrir la sala.',
  'dialog.feature_refresh_room_guest_note':
    'Si actualizas la página, tienes que volver a unirte a la sala.',
  'dialog.reconnect_ask': '¿Quieres reconectar?',
  'dialog.host_lost_msg': 'El anfitrión salió de la sala o se perdió la conexión a internet.',
  'dialog.last_message_unconfirmed': 'Es posible que tu último mensaje no se haya entregado',
  'dialog.reconnect': 'Reconectar',
  'dialog.go_back': 'Volver',
  'dialog.step_next': 'Siguiente',
  'dialog.step_back': 'Atrás',
  'dialog.room_password_title': 'Ingresar contraseña de la sala',
  'dialog.room_password_msg': 'Se requiere contraseña para unirse a esta sala.',
  'dialog.room_password_retry_msg': 'La contraseña no coincide',
  'dialog.room_password_timeout_msg':
    'Se agotó el tiempo de conexión. Vuelve a ingresar la contraseña.',
  'dialog.room_password_placeholder': 'Contraseña de 8 dígitos',
  'dialog.room_password_rate_limited':
    'Ingresaste una contraseña incorrecta demasiadas veces\nVuelve a intentarlo en {{count}} minutos',
  'dialog.room_password_rate_limited_later':
    'Ingresaste una contraseña incorrecta demasiadas veces\nVuelve a intentarlo en un rato',
  'dialog.session_lost_msg':
    'La app se suspendió o perdió conexión, así que este dispositivo se desconectó de los demás. Reinicia para crear una sala nueva.',
  'dialog.session_lost_guest_msg':
    'La app se suspendió o perdió conexión, así que este dispositivo se desconectó de los demás. Reinicia para volver a unirte a esta sala.',
  'dialog.session_lost_btn': 'Reiniciar',

  // ─── PRO Rooms ──────────────────────────────────────────────
  'pro.activation_account_title': 'Elige una cuenta para esta sala PRO',
  'pro.activation_account_message': '¿Registrar esta sala en la cuenta “{{name}}”?',
  'pro.activation_account_login_message':
    'Inicia sesión con la cuenta en la que quieres registrar esta sala.',
  'pro.activation_account_continue': 'Registrar',
  'pro.activation_account_switch': 'Otra cuenta',
  'pro.activation_account_unavailable':
    'No se pudo verificar tu cuenta. Inténtalo de nuevo en un momento.',
  'pro.claim_retry_title': '¿Reintentar el enlace PRO?',
  'pro.claim_retry_message':
    'La conexión se interrumpió. El enlace se conserva de forma segura solo en esta pantalla y puedes volver a intentarlo.',
  'pro.claim_unavailable_title': 'Este enlace ya no se puede usar',
  'pro.claim_login_title': 'Inicia sesión primero',
  'pro.claim_login_button': 'Iniciar sesión',
  'pro.claim_login_message':
    'Inicia sesión con la cuenta que será propietaria de esta sala PRO y termina de configurar el apodo. El enlace solo se conserva en la memoria de esta pestaña.',
  'pro.claim_popup_blocked_message':
    'El navegador bloqueó la ventana de inicio de sesión. Permite las ventanas emergentes de MUSIXQUARE y vuelve a intentarlo.',
  'pro.claim_existing_account_title': 'Inicia sesión con la cuenta vinculada',
  'pro.claim_existing_account_message':
    'Este enlace está vinculado a una cuenta de MUSIXQUARE que ya tiene apodo. Elige la cuenta de Google indicada para este enlace.',
  'pro.claim_choose_account_button': 'Otra cuenta',
  'pro.claim_account_capacity_title': 'Esta cuenta no puede vincular otra sala',
  'pro.claim_account_capacity_message':
    'Cada cuenta puede tener vinculada una sola sala PRO. Abre este enlace otra vez con otra cuenta que no tenga una sala PRO.',
  'pro.claim_account_capacity_contact_message':
    'Cada cuenta puede tener vinculada una sola sala PRO. Si necesitas ayuda, escribe a contact@musixquare.com.',
  'pro.claim_failed_title': 'No se pudo completar la solicitud',
  'pro.claim_failed_message':
    'Por seguridad, no se volvió a intentar este enlace. Si necesitas un enlace nuevo, escribe a contact@musixquare.com.',
  'pro.new_link_message':
    'El enlace caducó o ya se utilizó. Si necesitas un enlace nuevo, escribe a contact@musixquare.com.',
  'pro.not_ready_title': 'Esta sala PRO aún no está lista',
  'pro.not_ready_message': 'El propietario debe activarla primero.',
  'pro.suspended_title': 'Esta sala PRO no está disponible',
  'pro.suspended_message':
    'Pide ayuda al propietario. Si la sala es tuya, escribe a contact@musixquare.com.',
  'pro.suspended_link_message':
    'Este enlace ya no se puede usar. Si necesitas un enlace nuevo, escribe a contact@musixquare.com.',
  'pro.loading': 'Cargando sala PRO...',
  'pro.reconnecting': 'Reconectando...',
  'pro.connecting_server': 'Conectando con el servidor...',
  'pro.pin_title': 'Contraseña de la sala',
  'pro.pin_message': 'Ingresa la contraseña de 8 dígitos de esta sala PRO.',
  'pro.pin_retry_message': 'La contraseña no es correcta',
  'pro.pin_owner_login': 'Iniciar sesión como propietario',
  'pro.pin_owner_login_other_account': 'Esta cuenta no puede entrar sin la contraseña',
  'pro.pin_change_title': 'Cambiar contraseña',
  'pro.pin_change_message': 'Define una nueva contraseña de 8 dígitos.',
  'pro.pin_changed': 'Contraseña de la sala actualizada',
  'pro.pin_enable_title': 'Definir contraseña',
  'pro.pin_enabled': 'Contraseña de la sala definida',
  'pro.pin_members_title': '¿Qué quieres hacer con los participantes actuales?',
  'pro.pin_members_keep': 'Mantener a todos',
  'pro.pin_members_keep_detail':
    'Solo los dispositivos que vuelvan a entrar o entren por primera vez tendrán que ingresar la contraseña.',
  'pro.pin_members_reenter': 'Todos vuelven a entrar',
  'pro.pin_members_reenter_detail':
    'Todos tendrán que volver a entrar, incluidos tus otros dispositivos. Recomendado para sacar de una vez a las personas que no conoces.',
  'pro.pin_enabled_removed_title': 'Se definió una contraseña',
  'pro.pin_enabled_removed_message':
    'El propietario de la sala definió una contraseña para esta sala. Introdúcela para volver a entrar.',
  'pro.pin_changed_removed_title': 'Se cambió la contraseña',
  'pro.pin_changed_removed_message':
    'El propietario de la sala cambió la contraseña. Ingresa la nueva contraseña para volver a entrar.',
  'pro.pin_owner_removed_message':
    'Se definió una nueva contraseña de la sala desde otro de tus dispositivos, así que este dispositivo también salió de la sala. Como propietario de la sala, puedes volver a entrar sin la contraseña.',
  'pro.removed_title': 'Ya no estás en esta sala',
  'pro.removed_message': 'El propietario de la sala o un administrador te expulsó de esta sala.',
  'pro.device_removed_message':
    'Otro dispositivo con tu cuenta iniciada desconectó este dispositivo de la sala.',
  'pro.owner_only': 'Solo el propietario puede hacer eso',
  'pro.transfer_done_title': 'Ahora eres el propietario de esta sala',
  'pro.transfer_done_message':
    'La contraseña de la sala está desactivada, así que cualquiera que tenga el código de invitación puede entrar. Si la necesitas, configura una contraseña de la sala en la pestaña Conectar.',
  'pro.connect_failed': 'No se pudo conectar con la sala PRO',
  'pro.maintenance_notice': 'El servicio está en mantenimiento',
  'pro.track_load_failed': 'No se pudo cargar la pista',
  'pro.room_full': 'Esta sala PRO está llena',
  'pro.room_full_detail':
    'Admite hasta 100 dispositivos, incluido el del propietario\nSiempre se reserva un lugar para el propietario',
  'pro.join_rate_limited':
    'Demasiados intentos de entrar\nVuelve a intentarlo en {{count}} minutos',
  'pro.join_rate_limited_later': 'Demasiados intentos de entrar\nVuelve a intentarlo en un rato',
  'pro.active_tab_title': 'Queda una conexión anterior',
  'pro.active_tab_message':
    'Si continúas aquí, se cerrará la conexión anterior. También terminarán las subidas y el audio del sistema que se comparta allí.',
  'pro.active_tab_replaced': 'Esta sala PRO ya está abierta en otra pestaña',
  'pro.use_this_tab': 'Continuar aquí',
  'pro.upload.retry_unavailable': 'La subida ya no se puede completar. Inicia una nueva subida.',
  'pro.upload.failed_retryable': 'No se pudo completar la subida. Inténtalo de nuevo.',
  'pro.upload.maintenance': 'El servicio está en mantenimiento. Vuelve a intentarlo en un rato.',
  'pro.upload.empty_file': 'No se puede subir un archivo vacío.',
  'pro.upload.file_too_large': 'Se supera el límite de 200 MB por archivo.',
  'pro.upload.quota_exceeded':
    'Esta sala PRO no tiene espacio suficiente. Borra algunas pistas e inténtalo de nuevo.',
  'pro.upload.playlist_full':
    'La lista de reproducción está llena. Borra algunas pistas e inténtalo de nuevo.',
  'pro.upload.room_capacity':
    'Esta sala PRO no admite más pistas. Borra algunas pistas e inténtalo de nuevo.',
  'pro.upload.room_state_limit':
    'Esta sala PRO no admite más cambios en este momento. Vuelve a intentarlo en un rato.',
  'pro.upload.pending_limit':
    'Esta sala PRO tiene demasiadas subidas sin terminar. Vuelve a intentarlo en un rato.',
  'pro.upload.playlist_switched':
    'Otra lista de reproducción se activó antes de que terminara la subida. Inicia una nueva subida.',
  'pro.upload.permission_required': 'Se necesita permiso para gestionar contenido.',
  'pro.upload.confirming': 'Finalizando subida {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Subiendo pistas {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'No se pudieron subir algunas pistas',
  'pro.upload.all_failed_title': 'No se pudo completar la subida',
  'pro.upload.batch_failed_message':
    'No se pudieron subir {{failed}} de las {{total}} pistas solicitadas.',
  'pro.upload.cancel_file': 'Cancelar la subida de {{name}}',
  'pro.upload.confirming_file': 'Finalizando la subida de {{name}}',
  'pro.downloading': 'Cargando archivo...',
  'pro.playlist_changing': 'Actualizando la lista de reproducción...',
  'pro.quota_exceeded': 'Esta sala PRO alcanzó su límite de almacenamiento de 1 GB',
  'pro.file_too_large': 'Este archivo supera el límite de 200 MB por archivo',
  'pro.room_state_limit':
    'Esta sala PRO no admite más cambios en este momento\nVuelve a intentarlo en un rato',

  // Chat
  'chat.title': 'Chat',
  'chat.open': 'Abrir chat',
  'chat.open_unread': 'Abrir chat, mensajes sin leer: {{count}}',
  'chat.placeholder': 'Mensaje o / para comandos...',
  'chat.input_label': 'Mensaje de chat',
  'chat.send': 'Enviar mensaje',
  'chat.start': '¡Escribe algo para empezar!',
  'chat.muted_placeholder': 'No puedes enviar mensajes en este chat',
  'chat.cmd_frozen': 'El chat está bloqueado',
  'chat.cmd_unfrozen': 'El chat se desbloqueó',
  'chat.cmd_frozen_blocked': 'El chat está bloqueado actualmente',
  'chat.cmd_muted': '{{name}} ya no puede enviar mensajes',
  'chat.cmd_unmuted': '{{name}} puede volver a enviar mensajes',
  'chat.cmd_clear': 'El chat fue borrado',
  'chat.cmd_filter_on': 'Filtro de lenguaje ofensivo activado',
  'chat.cmd_filter_off': 'Filtro de lenguaje ofensivo desactivado',
  'chat.cmd_slowmode_on': 'Modo lento: {{sec}} segundos entre mensajes',
  'chat.cmd_slowmode_off': 'Modo lento desactivado',
  'chat.cmd_slowmode_wait': 'Espera {{sec}} segundos antes de enviar',
  'chat.cmd_notice_prefix': 'Aviso',
  'chat.cmd_notice_off': 'El aviso se quitó para todos',
  'chat.notice_close_title': 'Cerrar aviso',
  'chat.notice_close_message':
    'Si lo quitas para todos, el aviso también desaparecerá de las pantallas de los demás.',
  'chat.notice_close_here': 'Solo en mi pantalla',
  'chat.notice_close_everyone': 'Quitar para todos',
  'chat.system_sender': 'SISTEMA',
  'chat.bot_unavailable': 'El BOT solo está disponible en salas PRO',
  'chat.bot_processing': 'El BOT está procesando la solicitud...',
  'chat.bot_busy': 'Envíalo de nuevo cuando termine la solicitud actual',
  'chat.bot_completed': 'Solicitud de BOT completada',
  'chat.bot_failed': 'El BOT no pudo completar la solicitud',
  'chat.bot_no_results':
    'No se encontró ninguna pista que coincida. Escribe el título y el artista',
  'chat.bot_not_run':
    'No ejecuté esa acción. Prueba con algo como "añade dos pistas de jazz" o "pon la siguiente pista"',
  'chat.bot_remove_by_number':
    'Para eliminar solo algunas pistas, indica sus números, por ejemplo "remove track 3"',
  'chat.bot_clear_hint': 'Para eliminarlas todas, escribe "clear the playlist"',
  'chat.bot_track_missing': 'No hay ninguna pista con ese número en la lista de reproducción',
  'chat.bot_playlist_missing': 'Esa lista de reproducción no está disponible',
  'chat.bot_cleared': 'Lista de reproducción vaciada. Pistas eliminadas: {{count}}',
  'chat.bot_list_empty': 'La lista de reproducción ya está vacía',
  'chat.bot_playing': 'Iniciando la reproducción',
  'chat.bot_playing_track': 'Reproduciendo la pista {{number}}',
  'chat.bot_paused': 'Reproducción en pausa',
  'chat.bot_next': 'Pasando a la pista siguiente',
  'chat.bot_added_tracks': 'Pistas añadidas por el BOT: {{count}}',
  'chat.bot_added_and_playing': 'Pistas añadidas por el BOT: {{count}}. Reproducción iniciada',
  'chat.bot_rate_limited':
    'Se alcanzó el límite de solicitudes de BOT. Reinténtalo en {{duration}}',
  'chat.decode_skip_system_message': 'No se puede reproducir esta pista, saltando a la siguiente.',
  'chat.large_track_playback_system_message':
    'Esta pista es muy grande, por lo que puedes experimentar retrasos al usarla.',
  'chat.large_local_track_system_message':
    'El archivo de esta pista es muy grande y puede que no se reproduzca en algunos dispositivos.',
  'chat.device_track_unavailable_system_message':
    'Este dispositivo no puede reproducir la pista actual.',
  'chat.system_audio_started_system_message':
    'Se empezó a compartir el audio del sistema. Los demás dispositivos lo reproducen con una leve latencia. Para evitar ecos, baja al mínimo el volumen de la computadora que comparte.',
  'chat.system_audio_stopped_system_message':
    'Se dejó de compartir el audio del sistema. Vuelve a subir el volumen de la computadora que compartía para que funcione de nuevo como altavoz.',
  'chat.remote_upload_limited_system_message':
    'Se alcanzó el límite de subida de archivos\nLos participantes remotos podrán escuchar cuando el anfitrión espere una hora como máximo y vuelva a intentarlo',
  'chat.remote_storage_quota_system_message':
    'Se alcanzó el límite de uso compartido remoto.\nLos participantes remotos podrán escuchar cuando el anfitrión espere una hora como máximo y vuelva a intentarlo.',
  'chat.remote_upload_failed_system_message':
    'Falló la subida del archivo remoto\nLos participantes remotos podrán escuchar cuando el anfitrión lo reproduzca de nuevo',
  'chat.remote_file_too_large_system_message':
    'Este archivo supera los 200 MB, así que no se puede recibir',
  'chat.host_background_system_message':
    'El anfitrión está en segundo plano. La sala puede estar inestable',
  'chat.host_unresponsive_system_message':
    'El dispositivo del anfitrión no responde. La sala puede estar inestable',
  'chat.host_back_system_message': 'El anfitrión volvió',
  'chat.network_lost_system_message':
    'Este dispositivo no tiene conexión. Revisa tu conexión a internet',
  'chat.network_back_system_message': 'Se recuperó la conexión con el anfitrión',
  'chat.missed_while_disconnected':
    'No se pueden mostrar los mensajes enviados mientras no tenías conexión',
  'chat.pinned_close': 'Descartar aviso',
  'chat.cmd_whisper_from': 'Mensaje privado de {{name}}',
  'chat.cmd_whisper_to': 'Mensaje privado para {{name}}',
  'chat.preview_whisper_from': 'Privado de {{name}}',
  'chat.preview_whisper_to': 'Privado para {{name}}',
  'chat.cmd_target_not_found': 'No se encontró al participante: {{target}}',
  'chat.cmd_no_permission': 'No tienes permiso',
  'chat.not_applied':
    'Lo que acabas de enviar no ha llegado a la sala\nInténtalo de nuevo en un momento',
  'chat.whisper_not_delivered':
    'La otra persona está sin conexión, así que el mensaje privado no se entregó',
  'chat.cmd_self_refused': 'No puedes usar este comando contigo',
  'chat.cmd_kick_protected': 'No se puede expulsar al anfitrión ni a los administradores',
  'chat.cmd_kick_protected_pro':
    'No se puede expulsar al propietario de la sala ni a los administradores',
  'chat.cmd_nick_changed': 'Apodo cambiado a {{name}}',
  'chat.cmd_already_op': '{{name}} ya es administrador',
  'chat.cmd_not_op': '{{name}} no es administrador',
  'chat.cmd_op_granted': '{{name}} ahora es administrador',
  'chat.cmd_op_revoked': '{{name}} ya no es administrador',
  'chat.cmd_op_pro':
    'En las salas PRO, el propietario elige a los administradores en la pestaña Conectar',
  'chat.cmd_help_title': 'Comandos disponibles',
  'chat.cmd_help_target_hint':
    '* En [participante], escribe el número o el apodo que aparece en /users (ej. #1)',
  'chat.cmd_unknown': 'Comando desconocido: /{{cmd}}',
  'chat.cmd_usage': 'Uso: {{usage}}',
  'chat.cmd_users_title': 'Participantes conectados',
  'chat.cmd_users_me': 'yo',
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [solicitud]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 segundos]',
  'chat.cmd_u_w': '/w [participante] [mensaje]',
  'chat.cmd_u_whisper': '/whisper [participante] [mensaje]',
  'chat.cmd_u_notice': '/notice [mensaje | off]',
  'chat.cmd_u_nick': '/nick [nuevo nombre]',
  'chat.cmd_u_kick': '/kick [participante]',
  'chat.cmd_u_op': '/op [participante]',
  'chat.cmd_u_deop': '/deop [participante]',
  'chat.cmd_u_mute': '/mute [participante]',
  'chat.cmd_u_unmute': '/unmute [participante]',
  'chat.cmd_d_help': 'Lista de comandos',
  'chat.cmd_list_aria': 'Lista de comandos',
  'chat.cmd_d_users': 'Ver participantes conectados',
  'chat.cmd_d_bot': 'Pedir a la IA que gestione la lista de reproducción',
  'chat.cmd_d_clear': 'Borrar historial del chat para todos',
  'chat.cmd_d_screensaver': 'Abrir salvapantallas',
  'chat.cmd_d_filter': 'Filtro de lenguaje ofensivo',
  'chat.cmd_d_freeze': 'Bloquear el chat',
  'chat.cmd_d_slowmode': 'Modo lento (0\u00a0=\u00a0desactivado)',
  'chat.cmd_d_w': 'Mensaje privado',
  'chat.cmd_d_notice': 'Aviso',
  'chat.cmd_d_nick': 'Cambiar apodo (requiere iniciar sesión)',
  'chat.cmd_d_kick': 'Expulsar participante',
  'chat.cmd_d_op': 'Conceder permisos de administrador',
  'chat.cmd_d_deop': 'Revocar permisos de administrador',
  'chat.cmd_d_mute': 'Restringir el chat del participante',
  'chat.cmd_d_unmute': 'Restaurar el chat del participante',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Información de depuración del sistema',
  'chat.debug_copied':
    'Información de depuración copiada\nEnvíala al desarrollador si encontraste un error',
  'chat.seek_to': 'Ir a {{time}}',
  'chat.seek_past_end': 'Esta pista dura menos de {{time}}',
  'chat.copied': 'Mensaje de chat copiado',
  'chat.copy_hint': 'Presiona Enter para copiar este mensaje de chat',
  'chat.peer_connected': '{{name}} se unió',
  'chat.peers_connected': 'Se unieron {{count}} personas',
  'chat.tracks_added': '{{name}} añadió {{count}} pistas',
  'chat.track_added_named': '{{name}} añadió 1 pista: {{title}}',
  'chat.tracks_added_named': '{{name}} añadió {{count}} pistas, incluida {{title}}',
  'chat.peer_disconnected': '{{name}} salió',
  'chat.peer_renamed': '{{old}} cambió su apodo a {{name}}',
  'chat.peers_disconnected': 'Salieron {{count}} personas',
  'chat.participant_connection_unstable_recovering':
    'La conexión de {{name}} es inestable. Intentando recuperarla.',
  'chat.empty_html': 'Aún no hay mensajes.<br>¡Envía el primero!',
  'chat.msg_truncated': 'Mensaje recortado a {{max}} caracteres',
  'chat.limit_remaining': 'Caracteres restantes: {{count}}',
  'chat.limit_reached': 'Se alcanzó la longitud máxima del mensaje',
  'chat.scroll_to_bottom': 'Desplazar al final',

  // Final help and legal blocks
  'help.install_app_html':
    '¿Te gusta MUSIXQUARE? Puedes instalarlo como una app.<ul class="help-list"><li><strong>iOS:</strong> Compartir → Añadir a pantalla de inicio</li><li><strong>Android:</strong> Menú → Instalar app</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Icono de instalación en la barra de direcciones</li><li><strong>macOS (Safari):</strong> Compartir → Añadir al Dock</li></ul>',
  'help.local_recommended_html':
    'Compartir audio es más estable en la misma red.<ul class="help-list"><li>Los participantes remotos pueden usar las mismas funciones, pero cada archivo puede tener hasta 200 MB y el audio del sistema deja de compartirse automáticamente después de 2 horas.</li><li>Los participantes remotos se conectan por internet, por lo que el sonido puede llegar tarde o no llegar según la red.</li><li>Una VPN o red restringida puede volver inestable la conexión.</li></ul>',
  'setup.how_to_connect_html':
    'Ingresa el <strong>código de 6 dígitos</strong> del anfitrión para conectarte.<ul class="help-list"><li><strong>Anfitrión:</strong> “Crear sala” → revisar código</li><li><strong>Participante:</strong> “Unirse a una sala” → ingresar código</li><li>Se pueden conectar hasta <strong>100 dispositivos, incluido el anfitrión</strong>.</li></ul>',
  'player.play_speakers_html':
    'Cada participante selecciona un <strong>rol</strong>.<ul class="help-list"><li><strong>Centro:</strong> sonido izquierdo y derecho juntos (predeterminado)</li><li><strong>Izquierda:</strong> solo el sonido izquierdo</li><li><strong>Derecha:</strong> solo el sonido derecho</li><li><strong>Graves:</strong> solo los sonidos graves</li></ul>Puedes cambiar roles cuando quieras en <strong>Ajustes</strong>.',
  'player.play_media_action_html':
    'El anfitrión o el propietario de la sala, y los administradores con el permiso “Gestionar contenido”, pueden elegir el contenido.<ul class="help-list"><li><strong>Cargar archivo local:</strong> elige archivos de música del dispositivo. Se sincronizan con precisión.</li><li><strong>YouTube:</strong> elige un video o una lista de reproducción. No se puede separar el sonido izquierdo y derecho ni usar efectos de audio.</li><li><strong>Audio del sistema:</strong> solo para el anfitrión o el propietario de la sala, en una computadora con un navegador basado en Chromium (Chrome, Edge, etc.). Se pueden conectar hasta 4 dispositivos, incluido el que comparte.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Ingresaste el código, pero no se conecta:</strong> revisa el código e inténtalo de nuevo en un momento. Las redes de empresas, centros educativos o VPN pueden restringir la conexión.</li><li><strong>Conexión inestable:</strong> los participantes locales deberían acercarse al router y los remotos usar una conexión estable.</li><li><strong>No se oye nada:</strong> sube el volumen del dispositivo y de la aplicación. En un iPhone, desactiva también el modo silencio.</li><li><strong>Los dispositivos no están sincronizados:</strong> pulsa “Sinc.”. Si un dispositivo sigue atrasado o adelantado, ajusta su valor en la ventana que se abre.</li><li><strong>Otros problemas:</strong> revisa el estado de la red y reinicia la aplicación en todos los dispositivos. Consulta la <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">página de estado</a> para ver si el servicio funciona. Si tienes preguntas, consulta las <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> o contáctanos mediante el correo al final de la página.</li></ul>',
  'setup.invite_share_desc_html':
    'Conecta varios dispositivos de forma inalámbrica<br>para crear un gran sistema de audio.<br>Usa un código de invitación de 6 dígitos para conectarte.',
  'setup.play_together_desc_html':
    'Cuando el anfitrión reproduce contenido,<br>todos los dispositivos conectados suenan sincronizados.<br>Toca el botón de sincronización para alinearlos.',
  'setup.spatial_audio_desc_html':
    'Define el rol de cada dispositivo.<br>Reproduce audio izquierdo y derecho por separado<br>y siente graves profundos con el woofer.',
  'setup.advanced_audio_desc_html':
    'Replica los ajustes del anfitrión<br>con reverberación, EQ, efectos virtuales<br>y más en todo el sistema.',
  'youtube.enter_link_desc_html':
    'Los videos y las listas de reproducción privados no se pueden reproducir.',
  'legal.title': 'Información del servicio',
  'legal.content_html':
    '<strong>Política de privacidad</strong><br><span data-legal-standard-storage>En la misma red, la mayoría del contenido de sesión va directo entre dispositivos. El servidor de señalización solo procesa brevemente datos de operación de sala, autenticación y reconexión; algunos datos de sesiones remotas o grandes van por Cloudflare. Los archivos remotos se guardan hasta 24 h en almacenamiento privado de Cloudflare; solo participantes de la sala tienen permiso temporal de descarga. MUSIXQUARE accede a datos, los analiza o conserva solo para prestar, operar y proteger el servicio.</span><span data-legal-pro-storage>Las salas PRO guardan en Cloudflare el estado necesario para operar: sesión, miembros, lista de reproducción, reproducción y cargas. Los archivos originales de la lista se conservan en almacenamiento privado de Cloudflare; solo participantes de la sala pueden descargarlos mediante URL de corta duración. Se borran si un administrador los retira de la lista o el operador elimina los datos de la sala. MUSIXQUARE accede a datos, los analiza o conserva solo para prestar, operar y proteger el servicio.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Más información</a><br><br><strong>Aviso de copyright</strong><br>El contenido compartido mediante MUSIXQUARE pertenece a sus respectivos titulares. Compartir audio del sistema y archivos está pensado para uso personal. Los usuarios son responsables de cualquier distribución o transmisión pública no autorizada de contenido protegido. El contenido de YouTube se reproduce mediante el método oficial de reproducción, y las visualizaciones y la gestión de derechos se rigen por las políticas de ese servicio y la configuración de sus titulares. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Más información</a><br><br><strong>Descargo de responsabilidad</strong><br>MUSIXQUARE se ofrece gratis. Algunas funciones dependen de servicios externos como YouTube o Cloudflare, por lo que pueden ocurrir limitaciones temporales si esos servicios cambian o dejan de estar disponibles. La sincronización de audio en tiempo real y la calidad del uso compartido remoto pueden variar mucho según la red, las políticas del navegador y el rendimiento del dispositivo. Pueden aplicarse cargos de datos móviles si no usas Wi-Fi. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Más información</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Acerca de</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Estado</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Historia</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Diseño</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Traducir</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default es;

export const pluralMessages = {
  'playlist.selected_count': { one: '{{count}} seleccionado' },
  'playlist.slot_tracks': { one: '{{count}} pista' },
  'playlist.move_title': { one: 'Mover {{count}} pista' },
  'connect.administrator_list': { one: '{{count}} administrador' },
  'connect.device_list': { one: '{{count}} dispositivo conectado' },
  'demo.session_body_connected': {
    one: '{{count}} dispositivo está conectado ahora.\nConfigura un rol para este dispositivo.',
  },
  'chat.cmd_slowmode_on': { one: 'Modo lento: {{sec}} segundo entre mensajes' },
  'chat.cmd_slowmode_wait': { one: 'Espera {{sec}} segundo antes de enviar' },
  'chat.tracks_added': { one: '{{name}} añadió {{count}} pista' },
  'chat.tracks_added_named': {
    one: '{{name}} añadió {{count}} pista, incluida {{title}}',
  },
  'chat.peers_connected': { one: 'Se unió {{count}} persona' },
  'chat.peers_disconnected': { one: 'Salió {{count}} persona' },
  'toast.devices_disconnected': { one: 'Se desconectó {{count}} dispositivo' },
  'toast.added_tracks': { one: '{{count}} pista añadida' },
  'toast.deleted_tracks': { one: '{{count}} pista eliminada' },
  'toast.copied_tracks': { one: '{{count}} pista copiada' },
  'toast.moved_tracks': { one: '{{count}} pista movida' },
  'toast.unsupported_files_excluded': {
    one: 'Archivo no compatible omitido: {{count}}',
  },
  'dialog.file_drop.message': { one: '¿Añadir {{count}} archivo?' },
  'dialog.file_drop.unsupported_notice': {
    one: 'No se añadirá {{count}} archivo no compatible.',
  },
  'dialog.return_home_uploads': { one: 'Se cancelará la subida de {{count}} pista.' },
  'pro.join_rate_limited': {
    one: 'Demasiados intentos de entrar\nVuelve a intentarlo en {{count}} minuto',
  },
  'dialog.room_password_rate_limited': {
    one: 'Ingresaste una contraseña incorrecta demasiadas veces\nVuelve a intentarlo en {{count}} minuto',
  },
} satisfies LocalePluralMessages;
