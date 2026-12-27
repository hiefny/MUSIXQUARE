/**
 * MUSIXQUARE - Brazilian Portuguese Translations
 *
 * Untranslated keys fall back to English.
 */

import en from './en.ts';
import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const ptBr: Record<I18nKey, string> = {
  ...en,

  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Transforme celulares, tablets e computadores em um único sistema de áudio sem fio e sincronizado. Reproduza música, YouTube e o áudio do sistema em conjunto no navegador, sem precisar instalar nada.',
  'app.start_failed': 'Não foi possível iniciar o app',
  'app.start_failed_hint': 'Verifique sua conexão com a internet e tente novamente.',
  'app.javascript_title': 'Ative o JavaScript',
  'app.javascript_required':
    'O MUSIXQUARE precisa de JavaScript. Ative o JavaScript nas configurações do navegador e tente de novo.',
  // Common
  'common.ok': 'OK',
  'common.cancel': 'Cancelar',
  'common.delete': 'Excluir',
  'common.close': 'Fechar',
  'common.skip_to_content': 'Pular para o conteúdo',
  'common.skip_to_chat': 'Pular para o chat',
  'common.skip_to_settings': 'Pular para os Ajustes',
  'common.reset': 'Redefinir',
  'common.clear_input': 'Limpar campo',
  'common.refresh': 'Atualizar',
  'common.retry': 'Tentar de novo',
  'common.later': 'Mais tarde',
  'common.next': 'Avançar',
  'common.start': 'Começar',
  'common.info': 'Informações',
  'common.stay': 'Ficar',
  'common.leave': 'Sair',
  'common.stop': 'Parar',
  'common.pause': 'Pausar',
  'setup.carousel_pause': 'Pausar a rotação automática dos slides',
  'setup.carousel_dot_aria': 'Slide {{current}} de {{total}}',
  'common.message': 'Mensagem',
  'common.mix': 'Mixagem',
  'common.wait': 'Um momento...',
  'common.guest': 'Participante',
  'common.help': 'Ajuda',
  'common.increase': 'Aumentar',
  'common.decrease': 'Diminuir',
  'common.done': 'Concluir',
  'common.sync': 'Sincronizar',
  'common.on': 'Ligado',
  'common.off': 'Desligado',

  'screensaver.back': 'Voltar ao MUSIXQUARE',
  'screensaver.turn_on': 'Ativar protetor de tela',
  'screensaver.name': 'Protetor de tela',
  'account.login_title': 'Entrar',
  'account.login_cancelled': 'O login foi cancelado',
  'account.login_failed': 'Não foi possível entrar\nTente novamente',
  'account.login_popup_blocked':
    'O navegador bloqueou a janela de login\nPermita pop-ups e tente novamente',
  'account.session_ended': 'Seu login expirou\nEntre novamente',
  'account.welcome_back': 'Que bom ter você de volta\n{{name}}',
  'account.login_message':
    'Entre com o Google para manter seu apelido em todas as salas. Você pode continuar usando o MUSIXQUARE sem entrar.',
  'account.login_message_nickname': 'Entre com o Google para alterar seu apelido.',
  'account.google_continue': 'Continuar com o Google',
  'account.terms': 'Termos',
  'account.privacy': 'Privacidade',
  'account.unavailable':
    'O login está temporariamente indisponível. Você pode continuar sem fazer login.',
  'account.still_unavailable': 'Ainda não é possível entrar\nTente novamente mais tarde',
  'account.account_title': 'Conta',
  'account.stats_sessions_label': 'Salas acessadas',
  'account.stats_listening_label': 'Tempo de escuta',
  'account.stats_tracks_label': 'Mídias reproduzidas',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} s',
  'account.stats_minutes_value': '{{minutes}} min',
  'account.stats_hours_minutes_value': '{{hours}} h {{minutes}} min',
  'account.change_nickname': 'Alterar apelido',
  'account.logout': 'Sair da conta',
  'account.delete_account': 'Excluir conta',
  'account.nickname_title': 'Definir apelido',
  'account.nickname_message': 'Escolha o apelido que você usará no MUSIXQUARE.',
  'account.nickname_placeholder': 'Apelido',
  'account.nickname_hint': 'Use até 12 caracteres',
  'account.nickname_required': 'Digite um apelido',
  'account.nickname_whitespace': 'O apelido não pode conter espaços nem caracteres invisíveis',
  'account.nickname_taken': 'Esse apelido já está em uso',
  'account.nickname_saved': 'Apelido alterado para {{name}}',
  'account.action_failed': 'Não foi possível atualizar a conta\nTente novamente mais tarde',
  'account.logout_failed': 'Não foi possível sair da conta\nTente novamente mais tarde',
  'account.delete_confirm_title': 'Excluir sua conta?',
  'account.delete_confirm_message':
    'Seu apelido, suas sessões de login, suas estatísticas de escuta e as permissões de sala vinculadas à conta serão excluídos. Se você for proprietário de uma sala PRO, ela será fechada imediatamente para todos e você não poderá reabri-la por conta própria. O conteúdo compartilhado em uma sala segue a política de retenção dessa sala.',
  'account.deleting': 'Sua conta está sendo excluída',
  'account.delete_pending':
    'Sua conta está sendo excluída\nAs permissões PRO estão sendo removidas com segurança e a exclusão será concluída automaticamente',
  'account.deleted': 'Sua conta foi excluída',
  'account.delete_failed':
    'Não foi possível confirmar se sua conta foi excluída\nAbra a janela da conta de novo daqui a pouco para verificar',
  'common.previous': 'Slide anterior',
  'common.next_desc': 'Próximo slide',
  'common.volume_percent': 'Volume: {{val}}%',
  'common.youtube_device_volume':
    'Use os botões de volume do dispositivo para ajustar o volume do YouTube',
  'common.muted': 'Silenciado',
  'common.original': 'Original',
  'common.left': 'Esquerda',
  'common.right': 'Direita',
  'common.woofer': 'Woofer',
  'common.revoke': 'Revogar',
  'common.system': 'Sistema',
  'common.unknown': 'Desconhecido',
  'common.youtube_video': 'Vídeo do YouTube',
  'common.peer': 'Dispositivo',

  // Navigation
  'nav.home': 'Início',
  'nav.home_new_chat': 'Início, novas mensagens no chat',
  'nav.playlist': 'Playlist',
  'nav.settings': 'Ajustes',
  'nav.help': 'Ajuda',
  'nav.connect': 'Conectar',
  'nav.main_menu': 'Menu principal',
  'nav.playlist_compact': 'Playlist',
  'nav.connect_compact': 'Conectar',
  'nav.settings_compact': 'Ajustes',
  'nav.go_home': 'Ir para o início',

  // Role
  'role.center_placement': 'Coloque o dispositivo no centro',
  'role.left_placement': 'Coloque o dispositivo à esquerda',
  'role.right_placement': 'Coloque o dispositivo à direita',
  'role.subwoofer_placement': 'Coloque o dispositivo onde os graves se espalhem bem',

  // Settings
  'settings.theme': 'Tema',
  'settings.ui_sounds': 'Sons da interface',
  'settings.sync_settings': 'Sincronização de configurações',
  'settings.sync_settings_desc':
    'Os dispositivos com esta configuração ativada sincronizam o volume e os efeitos de áudio.',
  'settings.audio_locked_desc':
    'Desative a sincronização de configurações para alterar só este dispositivo.',
  'settings.audio_lock_checking_desc': 'Verificando a permissão de administrador.',
  'settings.virtual_effects_title': 'Efeitos virtuais',
  'settings.virtual_effects_desc':
    'Aplica efeitos sintetizados ao áudio. Isso pode causar forte distorção.',
  'settings.virtual_effect_bass': 'Graves',
  'settings.virtual_effect_treble': 'Agudos',
  'settings.virtual_effect_surround': 'Surround',
  'settings.language_desc': 'Escolha um idioma ou use o idioma do sistema.',
  'settings.theme_desc': 'Escolha entre o tema claro e o escuro.',
  'player.visualizer_mode_hint': 'Escolha como o áudio será visualizado.',
  'player.visualizer_help':
    'Pressione o visualizador de áudio no início para alternar entre círculo e espectro.',
  'settings.ui_sounds_desc': 'Ative ou desative sons de avisos, entrada, saída e toque.',
  'settings.reverb_desc': 'Ajuste a reverberação e a ressonância do som.',
  'settings.eq_desc': 'Ajuste o timbre do som. Use junto com o controle de volume.',
  'settings.surround_desc': 'Aumenta a separação para dar mais espacialidade ao som.',
  'settings.bass_desc': 'Sintetiza frequências graves para dar mais impacto.',
  'settings.exciter_desc': 'Gera frequências ultra-agudas para dar mais nitidez.',
  'settings.role_center_desc':
    'Este dispositivo funciona como alto-falante central.\nColoque-o no centro.',
  'settings.role_left_desc':
    'Este dispositivo funciona como alto-falante esquerdo.\nColoque-o à esquerda.',
  'settings.role_right_desc':
    'Este dispositivo funciona como alto-falante direito.\nColoque-o à direita.',
  'settings.role_subwoofer_desc':
    'Este dispositivo funciona como subwoofer.\nColoque-o onde os graves se espalhem bem.',
  'settings.dark': 'Escuro',
  'settings.light': 'Claro',
  'player.visualizer_circular': 'Circular',
  'player.visualizer_spectrum': 'Espectro',
  'settings.language': 'Idioma · Language',
  'settings.language_select': 'Selecionar',
  'settings.language_system': 'Sistema',
  'settings.language_dialog_title': 'Selecionar idioma',
  'settings.help_translate': 'Ajude a traduzir',
  'settings.language_select_aria': 'Abrir lista de idiomas',
  'settings.language_manual_aria': 'Selecionar idioma manualmente',
  'settings.language_system_aria': 'Usar idioma do sistema',
  'settings.advanced_audio': 'Áudio avançado',
  'settings.spatial_audio': 'Áudio espacial',
  'settings.reverb_title': 'Reverberação',
  'settings.rvb_studio': 'Estúdio',
  'settings.rvb_arena': 'Arena',
  'settings.rvb_advanced': 'Avançado',
  'settings.rvb_off': 'Desligado',
  'settings.reverb_mix': 'Nível da reverberação',
  'settings.reverb_decay': 'Decaimento da reverberação',
  'settings.reverb_predelay': 'Pré-atraso da reverberação',
  'settings.reverb_lowcut': 'Passa-alta da reverberação',
  'settings.reverb_highcut': 'Passa-baixa da reverberação',
  'settings.decay_time': 'Tempo de decaimento',
  'settings.predelay': 'Pré-atraso',
  'settings.eq_title': 'Equalizador',
  'settings.eq_band_aria': 'Equalizador {{freq}}',
  'settings.eq_bright': 'Brilhante',
  'settings.eq_warm': 'Quente',
  'settings.eq_advanced': 'Avançado',
  'settings.eq_off': 'Desligado',
  'settings.lowpass': 'Passa-baixa',
  'settings.highpass': 'Passa-alta',
  'settings.surround_title': 'Surround virtual',
  'settings.bass_title': 'Graves virtuais',
  'settings.exciter_title': 'Agudos virtuais',
  'settings.subwoofer_adjust': 'Corte do subwoofer',
  'settings.subwoofer_cutoff': 'Frequência de corte do subwoofer',
  'settings.default_0pct': 'Padrão 0%',
  'settings.default_01s': 'Padrão 0,1 s',
  'settings.default_20khz': 'Padrão 20,0 kHz',
  'settings.default_20hz': 'Padrão 20 Hz',
  'settings.default_120hz': 'Padrão 120 Hz',
  'settings.default_5s': 'Padrão 5,0 s',
  'settings.invite_code': 'Código de convite',
  'settings.leave_session': 'Sair da sala',
  'connect.rename_reserved': 'Este apelido é reservado',
  'connect.rename_profanity': 'O apelido contém termos impróprios',
  'settings.invite_share': 'Convidar e compartilhar',
  'settings.subtab.general': 'Geral',
  'settings.subtab.audio': 'Áudio',
  'settings.subtab.connect': 'Conectar',
  'settings.subtab.help': 'Ajuda',

  // Player
  'player.no_media': 'Nenhuma mídia sendo reproduzida',
  'player.select_file_hint': 'Selecione um arquivo ou confira a playlist',
  'player.wait_for_media_hint': 'A mídia iniciada tocará em sincronia',
  'player.visualizer': 'Visualizador de áudio',
  'player.seek': 'Posição da reprodução',
  'player.seek_unavailable_system_audio':
    'Não é possível mudar a posição enquanto o áudio do sistema é compartilhado',
  'player.live': 'Ao vivo',
  'player.go_live': 'Ir para a transmissão ao vivo',
  'player.volume': 'Volume',
  'player.toggle_mute': 'Silenciar',
  'player.fullscreen': 'Tela cheia',
  'player.prev_track': 'Faixa anterior',
  'player.next_track': 'Próxima faixa',
  'player.play_aria': 'Reproduzir',
  'player.repeat_off_aria': 'Repetição desativada',
  'player.repeat_all_aria': 'Repetição de todas as faixas',
  'player.repeat_one_aria': 'Repetição da faixa atual',
  'player.syncing_aria': 'Sincronizando',
  'player.playback_control_required_tip': 'Requer permissão para controlar a reprodução',
  'player.media_management_required_tip': 'Requer permissão para gerenciar mídia',
  'player.not_ready_tip': 'Ainda não está pronto',
  'player.track_unplayable_tip': 'Não é possível reproduzir esta faixa',
  'player.volume_locked_tip':
    'Desative a sincronização de configurações para alterar só este dispositivo',
  'player.playback_control_checking_tip': 'Verificando a permissão para controlar a reprodução',
  'player.media_management_checking_tip': 'Verificando a permissão para gerenciar mídia',
  'player.admin_permission_checking_tip': 'Verificando a permissão de administrador',
  'player.shuffle_mode': 'Ordem aleatória',
  'player.sync_compact': 'Sinc.',
  'player.sync_aria': 'Sincronizar',
  'player.syncing_compact': 'Sinc.…',
  'player.play_media': 'Reproduzir mídia',
  'player.play_media_compact': 'Mídia',
  'player.play_media_action': 'Reproduzir mídia',
  'player.add_media': 'Adicionar mídia',
  'player.play_start': 'Adicionar à playlist',
  'player.select_media': 'Selecione a mídia para reproduzir',
  'player.play_together': 'Reproduzir em sincronia',
  'player.play_speakers': 'Usar como alto-falante',
  'player.auto_sync_label': 'Auto (ms)',
  'player.manual_sync_label': 'Sincronização manual (ms)',
  'player.manual_sync_hint':
    'Toque em + se este dispositivo estiver atrasado ou em - se estiver adiantado',

  // Playlist
  'playlist.jump_to_current': 'Ir para a faixa em reprodução',
  'playlist.item_tracks_aria': 'Faixas de {{title}}',
  'playlist.reorder_handle': 'Reordenar {{title}}, posição {{position}}',
  'playlist.move_up': 'Mover para cima',
  'playlist.move_down': 'Mover para baixo',
  'playlist.reorder_position': '{{title}}, posição {{position}} de {{total}}',
  'playlist.reorder_lifted':
    'Faixa levantada. {{title}}, posição {{position}} de {{total}}. Mova com as setas ou com os botões Mover para cima e Mover para baixo e pressione a alça de novo para soltar.',
  'playlist.reorder_dropped': 'Faixa solta. {{title}}, posição {{position}} de {{total}}',
  'playlist.reorder_cancelled':
    'A reordenação foi cancelada. {{title}}, posição {{position}} de {{total}}',
  'playlist.reorder_failed': 'Não foi possível mover a faixa',
  'playlist.repeat_all': 'Repetição de todas as faixas ativada',
  'playlist.repeat_one': 'Repetição da faixa atual ativada',
  'playlist.repeat_off': 'Repetição desativada',
  'playlist.shuffle_on': 'Ordem aleatória ativada',
  'playlist.shuffle_off': 'Ordem aleatória desativada',
  'playlist.empty_hint': 'Ainda não há mídia',
  'playlist.loading_info': 'Carregando informações da faixa...',
  'playlist.sub_load_failed':
    'Não foi possível carregar as informações do vídeo. Toque para tentar novamente',
  'playlist.select_track': 'Selecionar {{title}}',
  'playlist.select_mode_hint': 'Selecionar esta faixa e entrar no modo de seleção',
  'playlist.deselect_all': 'Desmarcar tudo',
  'playlist.select_all': 'Selecionar tudo',
  'playlist.selected_count': '{{count}} selecionados',
  'playlist.slots_title': 'Várias playlists',
  'playlist.slots_subtitle':
    'Você pode usar várias playlists para alternar rapidamente entre conjuntos de faixas.',
  'playlist.slot_tracks': '{{count}} faixas',
  'playlist.move_title': 'Mover {{count}} faixas',
  'playlist.copy_action': 'Copiar',
  'playlist.move_action': 'Mover',
  'playlist.video_fallback': 'Carregando...',
  'playlist.track_fallback': 'Faixa {{idx}}',
  'playlist.video_number': 'Vídeo {{idx}}',
  'playlist.deferred_load_hint': 'Reproduza para carregar a lista completa de faixas',
  'playlist.host_answer_pending':
    'Aguardando resposta do dispositivo do anfitrião\nSua solicitação pode ser aplicada mais tarde',
  'playlist.queue_full': 'A playlist está cheia',
  'playlist.mutation_retry': 'A playlist mudou\nTente novamente',
  'transfer.host_busy': 'O anfitrião está processando outro arquivo\nTente novamente em instantes',

  // Connect
  'connect.qr_title': 'Convidar por QR ou link',
  'connect.invite_qr_aria': 'Código QR de convite',
  'connect.device_list': '{{count}} dispositivos conectados',
  'connect.administrator_list': '{{count}} administradores',
  'connect.room_owner_role': 'Proprietário da sala',
  'connect.administrator_role': 'Administrador',
  'connect.administrator_offline': 'Offline',
  'connect.administrator_settings_aria': 'Editar permissões de administrador de {{name}}',
  'connect.administrator_revoke_aria': 'Revogar permissões de administrador de {{name}}',
  'connect.administrator_grant_aria': 'Conceder permissões de administrador a {{name}}',
  'connect.kick_member_aria': 'Remover {{name}}',
  'connect.kick_device_aria': 'Remover {{name}}',
  'connect.administrator_revoke_title': 'Revogar as permissões de administrador de {{name}}?',
  'connect.administrator_revoke_message': 'Esta pessoa não será removida da sala.',
  'connect.permissions_title': 'Permissões de {{name}}',
  'connect.permission_media_add': 'Gerenciar mídia',
  'connect.permission_playback_control': 'Controlar reprodução',
  'connect.permission_members_kick': 'Remover membros',
  'connect.permission_chat_notice': 'Publicar avisos no chat',
  'connect.permission_inherited': 'Incluída',
  'connect.kick_member_message': 'Remover todos os dispositivos conectados como {{name}}?',
  'connect.device_toggle': 'Dispositivos conectados de {{name}}',
  'connect.device_label': 'Dispositivo {{platform}} ({{code}})',
  'connect.device_label_other': 'Outro dispositivo ({{code}})',
  'connect.current_device': 'Este dispositivo',
  'connect.no_session': 'Crie uma sala primeiro',
  'connect.generating_qr': 'Gerando código QR...',
  'connect.qr_load_failed': 'Não foi possível carregar o código QR',
  'connect.kick_title': 'Remover dispositivo',
  'connect.kick_member_title': 'Remover participante',
  'connect.kick_message': 'Remover {{name}} da sala?',
  'connect.kick_yes': 'Remover',
  'connect.kick_no': 'Não',
  'connect.kicked_title': 'Removido',
  'connect.kicked_message': 'O anfitrião ou um administrador removeu você desta sala.',
  'connect.copy_invite_link': 'Copiar link de convite',
  'connect.link_copied': 'Link de convite copiado',
  'connect.code_copied': 'Código de convite copiado',
  'connect.room_password_title': 'Senha da sala',
  'connect.room_password_on': 'Senha aplicada',
  'connect.room_password_show': 'Mostrar senha',
  'connect.room_password_hide': 'Ocultar senha',
  'connect.room_password_copied': 'Senha da sala copiada',
  'connect.room_password_invalid': 'Digite 8 dígitos',
  'connect.room_password_disabled': 'Os participantes não precisam mais da senha da sala',
  'connect.room_password_apply_pending': 'A nova senha será aplicada quando a conexão voltar',
  'connect.change_not_saved': 'As configurações da sala mudaram, então nada foi salvo',
  'connect.pin_enabled_removed_message':
    'O anfitrião definiu uma senha para a sala. Digite a senha para entrar de novo.',
  'connect.pin_changed_removed_message':
    'O anfitrião mudou a senha da sala. Digite a nova senha para entrar de novo.',
  'connect.signaling_healthy': 'Servidor da sala online',
  'connect.signaling_expired': 'Conexão da sala encerrada',
  'connect.signaling_expired_detail':
    'O prazo para reconectar a esta sala expirou.\nA reprodução atual continua. Se você entrar novamente, será desconectado da sala atual e a reprodução vai parar.',
  'connect.signaling_rejoin': 'Entrar novamente',
  'connect.signaling_recovering': 'Reconectando…',
  'connect.signaling_failed': 'Falha na conexão com o servidor',
  'connect.signaling_recover_action': 'Reconectar',
  'connect.signaling_recovery_wait': 'Verificando novamente o servidor da sala.',
  'connect.signaling_reconnecting': 'Reconectando ao servidor da sala · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Conexão com o servidor da sala restaurada.',
  'connect.signaling_exhausted':
    'O servidor da sala não está respondendo.\nNovos participantes não podem se conectar.',
  'connect.signaling_exhausted_device':
    'Este dispositivo não consegue acessar o servidor da sala.\nVerifique sua conexão com a internet.',
  'connect.signaling_retry': 'Tentar de novo',
  'connect.signaling_restart': 'Reiniciar sala',
  'connect.signaling_new_room': 'Iniciar uma nova sala',

  // Setup and demo
  'setup.host_button': 'Criar sala',
  'setup.guest_button': 'Entrar em uma sala',
  'setup.demo_button': 'Conheça o app',
  'demo.prompt_title': 'Conheça o MUSIXQUARE',
  'demo.prompt_message': 'Boas-vindas! Vamos fazer um tour rápido pelos recursos?',
  'demo.prompt_cta': 'Iniciar tour',
  'demo.prompt_later': 'Mais tarde',
  'demo.try_later_toast': 'Você pode iniciar o tour quando quiser pela aba Ajuda',
  'demo.track_info': 'Informações da faixa',
  'demo.exit': 'Encerrar tour',
  'demo.credit': 'Faixa demo',
  'demo.role_title': 'Função do dispositivo',
  'demo.effects_title': 'Experimentar efeitos',
  'demo.reverb': 'Reverberação',
  'demo.bass_boost': 'Mais graves',
  'demo.treble_boost': 'Mais agudos',
  'demo.surround': 'Surround',
  'demo.role_bass_short': 'Graves',
  'demo.role_center_short': 'Centro',
  'demo.step_nav_label': 'Etapas do tour',
  'demo.step_connect': '1. Conectar',
  'demo.step_role': '2. Função',
  'demo.step_effects': '3. Efeitos',
  'demo.step_finish': '4. Encerrar',
  'demo.session_title': 'Sua sala: {{code}}',
  'demo.session_subtitle': 'Você pode convidar outro dispositivo quando quiser.',
  'demo.session_body_connected':
    '{{count}} dispositivos estão conectados agora.\nDefina uma função para cada dispositivo.',
  'demo.session_body_alone':
    'Só este dispositivo está conectado agora.\nConvide outro dispositivo.',
  'demo.effects_step_title': 'Crie sua própria experiência de som premium.',
  'demo.effects_step_subtitle':
    'Você pode ajustar esses efeitos avançados quando quiser em Ajustes.',
  'demo.finish_step_title': 'Tudo pronto!',
  'demo.finish_step_subtitle': 'Comece agora a reproduzir em sincronia!',
  'demo.track_list_label': 'Lista de faixas demo',
  'demo.host_only_exit': 'Só o anfitrião pode usar este botão',
  'demo.host_only_tip': 'Só para o anfitrião',
  'demo.host_ended': 'O anfitrião encerrou o tour',
  'demo.external_playback_stopped':
    'O tour interrompeu a reprodução atual do YouTube ou do áudio do sistema',
  'setup.how_to_connect': 'Como conectar',
  'setup.set_role': 'Função do dispositivo',
  'setup.what_sound': 'O que este dispositivo deve reproduzir?',
  'setup.change_later': 'Você pode mudar isso depois nos Ajustes.',
  'setup.welcome_title': 'Boas-vindas',
  'setup.join_session_subtitle': 'Você vai entrar na sala {{code}}.',
  'setup.select_role': 'Selecione uma função',
  'setup.select_role_alt': 'Selecione uma função',
  'setup.greeting': 'Olá!',
  'setup.hello_select_role': 'Crie uma sala ou entre em uma existente.',
  'setup.enter_code': 'Digite o código de convite de 6 dígitos',
  'setup.enter_host_code': 'Digite o código de convite',
  'setup.enter_host_code_alt': 'Escaneie o código QR ou digite o código.',
  'setup.scan_qr': 'Escanear código QR',
  'setup.camera_permission_denied':
    'Sem permissão para usar a câmera\nPermita nas configurações do navegador ou digite o código',
  'setup.camera_not_found': 'Nenhuma câmera disponível encontrada\nDigite o código',
  'setup.camera_unavailable': 'Não foi possível iniciar a câmera\nDigite o código',
  'setup.camera_stream_stalled':
    'A prévia da câmera não iniciou\nAbra no navegador ou digite o código',
  'setup.connect_devices': 'Agora conecte outros dispositivos.',
  'setup.enter_code_connect': 'Código de convite',
  'setup.last_step': 'Vamos começar!',
  'setup.joining': 'Entrando...',
  'setup.six_digit_enter': 'Digite o número de 6 dígitos',

  // Help
  'help.need_help': 'Precisa de ajuda?',
  'help.install_app': 'Instalar como app',
  'help.local_recommended': 'Rede local recomendada',
  'help.connect_all_wifi': 'Conexões na mesma rede são as mais confiáveis',
  'help.local_file': 'Escolher arquivo local',
  'help.load_local': 'Carregar arquivo local',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'No modo YouTube, a configuração de função dos dispositivos e os efeitos de áudio ficam indisponíveis.',
  'help.media_synced_detail':
    'A mídia selecionada é reproduzida ao mesmo tempo em todos os dispositivos conectados.',
  'help.wifi_hotspot': 'Um hotspot também pode colocar todos na mesma rede',

  // YouTube
  'youtube.enter_link': 'Digite o link do YouTube',
  'youtube.enter_source': 'Link ou termo de busca do YouTube',
  'youtube.enter_link_prompt': 'Digite um link ou termo de busca do YouTube',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Assistir ao YouTube juntos',
  'youtube.ready': 'O YouTube está pronto!\nToque em Reproduzir',
  'youtube.thumbnail': 'Miniatura de prévia do YouTube',
  'youtube.load_fail': 'Falha ao carregar o YouTube\nVerifique sua conexão com a internet',
  'youtube.video_unavailable': 'Vídeo indisponível, pulando para a próxima faixa',
  'youtube.device_unavailable': 'Este dispositivo não consegue reproduzir este vídeo',
  'youtube.device_unavailable_next':
    'Este dispositivo não consegue reproduzir este vídeo\nTente a próxima faixa',
  'youtube.video_unplayable': 'Não é possível reproduzir este vídeo',
  'youtube.load_timeout': 'O carregamento do YouTube expirou\nTente novamente',
  'youtube.invalid_link': 'Link do YouTube inválido',
  'youtube.effects_disabled':
    'Assistindo ao YouTube juntos\nOs efeitos de áudio avançados estão desativados',
  'youtube.enter_link_placeholder': 'Digite um link de vídeo ou playlist',
  'youtube.enter_source_toast': 'Digite um link ou termo de busca do YouTube',
  'youtube.fetching_info': 'Carregando informações do vídeo...',
  'youtube.fetch_failed': 'Não foi possível carregar as informações do vídeo',
  'youtube.link_refused':
    'Não é possível adicionar este link\nEle pode ser privado, ter sido excluído ou não ser permitido fora do YouTube',
  'youtube.playlist_too_long': 'A playlist é longa demais\nÉ possível adicionar até 5.000 vídeos',
  'youtube.playlist_name_unknown': 'Nome da playlist indisponível, mas dá para adicionar',
  'youtube.playlist_refused_video_added':
    'Não foi possível carregar a playlist, adicionando só este vídeo',
  'youtube.enter_link_toast': 'Digite um link do YouTube',
  'youtube.tap_to_play': 'TOQUE PARA REPRODUZIR',
  'youtube.added_to_playlist': 'Adicionado à playlist',
  'youtube.search_button': 'Buscar',
  'youtube.search_prompt': 'Pressione Enter ou “Buscar” para encontrar vídeos',
  'youtube.search_prompt_long':
    'Pressione Enter ou “Buscar” para buscar com os primeiros 120 caracteres',
  'youtube.searching': 'Buscando no YouTube...',
  'youtube.search_no_results': 'Nenhum vídeo encontrado',
  'youtube.search_failed': 'Não foi possível buscar no YouTube\nTente novamente em instantes',
  'youtube.search_limited':
    'A busca não está disponível agora\nCole um link do YouTube para adicionar',
  'youtube.search_selected': 'Vídeo selecionado pronto para adicionar',
  'youtube.search_results': 'Resultados da busca do YouTube',
  'youtube.live_sync_warning': 'Transmissões ao vivo são difíceis de sincronizar com precisão',

  // Network
  'network.disconnected': 'Desconectado',
  'network.cant_join': 'Sala não encontrada.\nVerifique sua rede.',
  'network.session_full': 'A sala está cheia',
  'network.session_full_detail':
    'Esta sala já atingiu o máximo de 100 dispositivos conectados, incluindo o anfitrião.',
  'network.op_granted': 'Permissão de administrador concedida',
  'network.op_revoked': 'Permissão de administrador revogada',
  'network.op_ended_by_login': '{{name}} fez login e não tem mais permissão de administrador',

  // Transfer
  'transfer.demo_loading': 'Carregando faixa demo do servidor...',
  'transfer.demo_loaded': 'Faixa demo pronta',
  'transfer.demo_load_fail': 'Falha ao carregar o tour\nTente novamente em instantes',
  'transfer.demo_loading_short': 'Carregando faixa demo...',
  'transfer.file_requesting': 'Solicitando arquivo...',
  'transfer.file_sending': 'Enviando arquivo…',
  'transfer.file_wait': 'Aguardando arquivo...\nSó um momento',
  'share.remote.uploading': 'Enviando arquivo...',
  'share.remote.upload_ready': 'Compartilhamento remoto pronto',
  'share.remote.waiting': 'Aguardando arquivo remoto...',
  'share.remote.downloading': 'Baixando arquivo remoto...',
  'share.remote.upload_failed': 'Falha no compartilhamento remoto: {{msg}}',
  'share.remote.retry_message':
    'Os participantes remotos não conseguem ouvir esta faixa. Tentar novamente?',
  'share.remote.timeout': 'O compartilhamento remoto excedeu o tempo limite',
  'share.remote.too_large': 'Arquivo grande demais (máximo 200 MB)',
  'share.remote.network_error': 'Erro de rede durante o compartilhamento remoto',
  'share.remote.download_network_error':
    'Erro de rede ao baixar o arquivo\nEntre novamente na sala para tentar de novo',
  'share.remote.rate_limited':
    'Muitos envios para compartilhamento remoto\nTente novamente em instantes',
  'share.remote.upload_limited':
    'Limite de envio de arquivos atingido\nAguarde no máximo uma hora e tente novamente',
  'share.remote.quota_reached':
    'Limite de armazenamento remoto atingido\nAguarde no máximo uma hora e tente novamente',
  'share.remote.expired':
    'O link do arquivo remoto expirou\nEntre novamente na sala para tentar de novo',
  'share.remote.unavailable': 'Falha no compartilhamento remoto\nTente novamente em instantes',
  'transfer.preload_fail':
    'Não foi possível carregar a faixa\nA transferência do arquivo será repetida',
  'transfer.download_finishing': 'Concluindo o download...',
  'transfer.preparing_next': 'Preparando próxima faixa...',
  'transfer.preparation_delayed':
    'A preparação está demorando...\nSolicitando o arquivo novamente ao anfitrião',
  'transfer.receiving': 'Recebendo...',
  'transfer.check_conn_type': 'Verificando a conexão...',
  'transfer.preload_pending': 'Aguardando pré-carregamento: {{name}}',
  'transfer.preparing_name': 'Preparando: {{name}}',
  'transfer.recovery_failed':
    'Falha ao baixar o arquivo\nEntre novamente na sala para tentar de novo',
  'transfer.source_unreadable':
    'Não é possível ler o arquivo para enviar aos participantes\nAdicione a faixa novamente',

  // System Audio Sharing
  'system_audio.button': 'Áudio do sistema',
  'system_audio.button_preparing': 'Preparando o compartilhamento...',
  'system_audio.host_tab_only_tip': 'Só na aba que abriu a sala',
  'system_audio.sharing': 'Compartilhando áudio do sistema',
  'system_audio.receiving': 'Recebendo áudio do sistema',
  'system_audio.owner_active': '{{name}} está compartilhando o áudio do sistema',
  'system_audio.host_active': 'O anfitrião está compartilhando o áudio do sistema',
  'system_audio.owner_preparing':
    '{{name}} está se preparando para compartilhar o áudio do sistema',
  'system_audio.pro_preparing': 'Preparando o compartilhamento do áudio do sistema',
  'system_audio.pro_releasing':
    'Seu último compartilhamento ainda está sendo encerrado\nTente novamente em instantes',
  'system_audio.pro_publish_failed': 'Falha ao compartilhar o áudio do sistema',
  'system_audio.connection_unstable':
    'A conexão de áudio do sistema de {{name}} está instável\nTentando reconectar',
  'system_audio.capture_denied': 'Compartilhamento de áudio cancelado',
  'system_audio.no_audio_track':
    'O áudio não estava ativado na janela de compartilhamento\nAtive e tente novamente',
  'system_audio.no_audio_window':
    'Não foi possível obter áudio dessa janela\nEscolha uma aba do navegador ou a tela inteira',
  'system_audio.stop': 'Parar compartilhamento',
  'system_audio.stop_compact': 'Parar',
  'system_audio.started':
    'O áudio do sistema pode ter um pouco de latência\nReduza ao máximo o volume deste computador',
  'system_audio.stopped': 'Compartilhamento de áudio do sistema encerrado\nRetomando a playlist',
  'system_audio.ended': 'Compartilhamento de áudio do sistema encerrado',
  'system_audio.host_channel_locked':
    'Funções bloqueadas durante o compartilhamento do áudio do sistema',
  'system_audio.effects_guest_only':
    'Áudio do sistema ativo\nOs efeitos valem só para os participantes',
  'system_audio.volume_guest_only':
    'Áudio do sistema ativo\nO volume do app vale só para os dispositivos dos participantes',
  'system_audio.desktop_only':
    'Disponível apenas em computadores com navegador baseado no Chromium (Chrome, Edge etc.)',
  'system_audio.desktop_only_tip':
    'Disponível apenas em computadores com navegador baseado no Chromium',
  'system_audio.receive_failed':
    'Não foi possível receber o áudio do sistema\nPeça ao anfitrião para compartilhar novamente',
  'system_audio.listener_unreached':
    'Alguns dispositivos não estão recebendo o áudio do sistema\nPare o compartilhamento e comece de novo',
  'system_audio.remote_receive_limit':
    'A recepção do áudio do sistema terminou após 2 horas\nEntre novamente na sala para continuar ouvindo',
  'system_audio.device_limit':
    'O áudio do sistema funciona em até {{count}} dispositivos\nEste dispositivo está incluído',
  'system_audio.device_limit_stopped':
    'O compartilhamento de áudio do sistema foi encerrado\nHá mais de {{count}} dispositivos conectados',
  'system_audio.duration_limit_stopped':
    'O compartilhamento de áudio do sistema terminou automaticamente\napós 2 horas',
  'system_audio.duration_limit_soon':
    'O compartilhamento de áudio do sistema terminará automaticamente\nem 5 minutos',
  'system_audio.connection_lost_stopped':
    'A conexão caiu e o compartilhamento de áudio do sistema foi encerrado\nCompartilhe novamente para continuar',
  'system_audio.owner_only_stopped':
    'Compartilhamento de áudio do sistema encerrado\nSó o proprietário da sala pode compartilhá-lo',

  // Toast
  'toast.screensaver_youtube':
    'O protetor de tela não está disponível durante a reprodução do YouTube',
  'toast.device_disconnected': '{{name}} desconectado',
  'toast.devices_disconnected': '{{count}} dispositivos desconectados',
  'toast.device_conn_error': 'Erro de conexão de {{name}}',
  'toast.device_kicked': '{{name}} foi removido',
  'toast.physical_device_kicked': '{{name}} foi removido',
  'toast.already_left_room': '{{name}} já saiu da sala',
  'toast.administrator_already_revoked': 'A permissão de administrador já foi revogada',
  'toast.remote_decode_device_wait':
    'Um dispositivo não conseguiu reproduzir esta faixa\nA reprodução continua para os outros',
  'toast.added_tracks': '{{count}} faixas adicionadas',
  'toast.tracks_left_out_full': 'Não adicionadas porque a playlist está cheia: {{count}}',
  'toast.deleted_tracks': '{{count}} faixas excluídas',
  'toast.copied_tracks': '{{count}} faixas copiadas',
  'toast.moved_tracks': '{{count}} faixas movidas',
  'toast.preparing': 'Preparando: {{name}}',
  'toast.file_save_error': 'Erro ao salvar arquivo: {{name}}',
  'toast.preparing_next': 'Preparando próxima faixa... ({{name}})',
  'toast.file_read_error': 'Erro ao ler arquivo: {{name}}',
  'toast.host_ended_connection': 'O anfitrião encerrou a conexão',
  'toast.host_background_blocked':
    'O dispositivo do anfitrião está em segundo plano\nTente novamente quando o anfitrião voltar ao app',
  'toast.host_demo_blocked':
    'O anfitrião está apresentando o tour\nTente novamente quando ele terminar',
  'toast.host_unresponsive_chat':
    'Não foi possível enviar a mensagem\nO dispositivo do anfitrião não está respondendo',
  'toast.host_unresponsive_blocked':
    'Não foi possível enviar a solicitação\nO dispositivo do anfitrião não está respondendo',
  'toast.host_audio_stopped':
    'O áudio está parado no dispositivo do anfitrião\nA reprodução começa quando o anfitrião ativar o áudio',
  'toast.offline_chat': 'Não foi possível enviar a mensagem\nVerifique sua conexão com a internet',
  'toast.offline_blocked':
    'Não foi possível enviar a solicitação\nVerifique sua conexão com a internet',
  'toast.announcement_available': 'Há um novo aviso\nConfira o chat',
  'toast.copy_failed': 'Não foi possível copiar',
  'toast.email_copied': 'Endereço de e-mail copiado!',
  'toast.settings_sync_enabled': 'A sincronização de configurações está ativada',
  'toast.settings_sync_admin_required':
    'A sincronização de configurações está ativada\nSó neste dispositivo: desative em Ajustes',
  'toast.language_load_failed': 'Falha ao carregar o idioma\nVerifique sua conexão com a internet',
  'toast.virtual_bass_on': 'Os graves virtuais estão ativados',
  'toast.virtual_bass_off': 'Os graves virtuais estão desativados',
  'toast.virtual_treble_on': 'Os agudos virtuais estão ativados',
  'toast.virtual_treble_off': 'Os agudos virtuais estão desativados',
  'toast.virtual_surround_on': 'O surround virtual está ativado',
  'toast.virtual_surround_off': 'O surround virtual está desativado',
  'toast.virtual_effects_off': 'Todos os efeitos virtuais estão desativados',
  'toast.media_management_required': 'É necessária permissão para gerenciar mídia',
  'toast.playback_control_required': 'É necessária permissão para controlar a reprodução',
  'toast.member_management_required': 'É necessária permissão para remover membros',
  'toast.chat_notice_required': 'É necessária permissão para publicar avisos no chat',
  'toast.room_owner_required': 'Só o proprietário da sala pode alterar isso',
  'toast.media_management_checking':
    'Verificando a permissão para gerenciar mídia\nTente novamente em instantes',
  'toast.playback_control_checking':
    'Verificando a permissão para controlar a reprodução\nTente novamente em instantes',
  'toast.member_management_checking':
    'Verificando a permissão para remover membros\nTente novamente em instantes',
  'toast.chat_notice_checking':
    'Verificando a permissão para publicar avisos no chat\nTente novamente em instantes',
  'toast.admin_permission_checking':
    'Verificando a permissão de administrador\nTente novamente em instantes',
  'toast.room_owner_checking':
    'Verificando a permissão do proprietário da sala\nTente novamente em instantes',
  'toast.host_checking': 'Verificando a permissão do anfitrião\nTente novamente em instantes',
  'toast.system_audio_owner_required':
    'Só o anfitrião pode compartilhar o áudio do sistema\nUse a aba que abriu a sala',
  'toast.host_setting_required': 'Só o anfitrião pode alterar esta configuração',
  'toast.no_tracks': 'Não há faixas para reproduzir',
  'toast.add_media_to_play': 'Adicione mídia para reproduzir',
  'toast.no_invite_code': 'Ainda não há código de convite',
  'toast.cant_select_file': 'Não é possível selecionar um arquivo',
  'toast.unsupported_files_excluded': '{{count}} arquivos não compatíveis ignorados',
  'toast.oversized_files_excluded': 'Arquivos com mais de 200 MB ignorados: {{count}}',
  'toast.no_supported_audio_files':
    'Não há arquivos de áudio compatíveis para adicionar\nSelecione um arquivo como mp3, m4a ou wav',
  'toast.folders_not_added':
    'Não é possível adicionar pastas\nSelecione os arquivos dentro da pasta',
  'toast.sync_reset': 'Sincronização manual redefinida para 0',
  'toast.stop_sent': 'Solicitação para parar enviada',
  'toast.hprecision_sync': 'Preparando áudio…',
  'toast.file_ready': 'Seu arquivo está pronto!\nToque em Reproduzir',
  'toast.file_ready_too_large_for_some':
    'Seu arquivo está pronto!\nAlguns participantes não podem recebê-lo porque tem mais de 200 MB',
  'toast.many_local_participants':
    'Há mais de 8 dispositivos de participantes na mesma rede\nA partir do próximo arquivo, pode demorar mais para eles receberem',
  'toast.sync_not_in_system_audio':
    'Sincronização indisponível no modo de compartilhamento de áudio do sistema',
  'toast.sync_not_ready': 'Ainda não está pronto\nTente novamente em instantes',
  'toast.sync_no_media':
    'Não há mídia para sincronizar\nPrimeiro, selecione uma mídia para reproduzir',
  'toast.track_unplayable_here':
    'Este dispositivo não consegue reproduzir a faixa atual\nEntre novamente na sala para tentar de novo',
  'toast.host_ad': 'Parece que o anfitrião está assistindo a um anúncio',
  'toast.yt_sync_start': 'Sincronizando...',
  'toast.yt_rendezvous_start': 'Sincronizando com o anfitrião...',
  'toast.yt_rendezvous_done': 'Sincronização concluída',
  'toast.yt_rendezvous_host_paused':
    'O anfitrião está com a reprodução pausada; apenas a posição foi sincronizada',
  'toast.yt_rendezvous_no_data':
    'Ainda não há dados de reprodução do anfitrião\nTente novamente em instantes',
  'toast.yt_rendezvous_timeout': 'Falha na sincronização\nTente novamente em instantes',
  'toast.yt_manual_sync_prompt':
    'A sincronização automática acabou de ser tentada\nSe ainda houver atraso, ajuste o valor agora',
  'toast.playlist_ended': 'A reprodução da última mídia terminou',
  'toast.connection_closing': 'Conexão perdida; a configuração não foi sincronizada',
  'toast.host_changed_setting': 'O volume ou os efeitos de áudio da sala foram alterados',
  'toast.session_mismatch': 'A transferência do arquivo será repetida',

  // Error
  'error.https_required': 'HTTPS obrigatório: funciona apenas em conexão segura',
  'error.browser_update': 'Atualize seu navegador para uma versão recente.',
  'error.load_failed': 'Falha ao carregar: {{msg}}',
  'error.track_unplayable': 'Não é possível reproduzir esta faixa',
  'error.long_file_format':
    'Este dispositivo não consegue reproduzir arquivos longos neste formato\nArquivos MP3, FLAC, WAV e AAC podem ser reproduzidos',
  'error.audio_decode_fail': 'Não foi possível reproduzir a faixa',
  'error.all_tracks_failed': 'Não há faixas reproduzíveis na playlist',
  'error.audio_engine_prepare': 'Não foi possível preparar o mecanismo de áudio',
  'error.session_create_fail': 'Não foi possível criar a sala',
  'error.network_generic': 'Ocorreu um erro de rede',
  'error.session_handshake_failed':
    'Não foi possível concluir a conexão com a sala. Recarregue a página nos dois dispositivos e tente novamente.',
  'error.host_unreachable':
    'Não foi possível conectar ao dispositivo do anfitrião\nTente outra rede ou peça ao anfitrião para abrir o app',
  'error.host_disconnected': 'Desconectado do anfitrião',
  'error.host_conn_error': 'Ocorreu um erro ao conectar ao anfitrião',
  'error.connect_failed': 'Falha na conexão',
  'error.peer_not_ready': 'A conexão entre os dispositivos ainda não está pronta',
  'error.network_init_failed': 'Falha ao inicializar a rede',
  'error.no_host_id': 'ID do anfitrião não encontrado',
  'error.peer_unavailable': 'Sala não encontrada\nConfira o código novamente',
  'error.host_left':
    'Parece que o anfitrião saiu da sala\nSe o anfitrião abrir uma nova sala, entre com o novo código',
  'error.host_away': 'O anfitrião não está conectado no momento\nTente novamente em breve',
  'error.network_issue': 'Há um problema de rede\nVerifique sua conexão com a internet',
  'error.signal_server_fail':
    'Não foi possível acessar o servidor da sala\nTente novamente em breve',
  'error.service_maintenance': 'O serviço está em manutenção\nTente novamente em breve',
  'error.server_disconnected': 'Desconectado do servidor',
  'error.session_id_unavailable': 'ID da sala indisponível\nTente novamente',
  'error.webrtc_failed':
    'Não foi possível conectar os dispositivos\nTente outra rede ou outro navegador',
  'error.browser_unsupported':
    'Este navegador não suporta conexões em tempo real\nTente a versão mais recente do Chrome ou Safari',
  'error.ssl_required': 'Uma conexão segura (HTTPS) é necessária',
  'error.room_password_required': 'Esta sala exige senha.',
  'error.room_password_invalid': 'A senha da sala não confere.',

  // Dialog
  'dialog.large_room_file.title': 'Compartilhamento de arquivo em sala grande',
  'dialog.large_room_file.message':
    'Há mais de 8 dispositivos de participantes na mesma rede, por isso os arquivos são enviados por um servidor na internet. Isso pode demorar mais.\n\nContinuar?',
  'dialog.continue': 'Continuar',
  'dialog.file_drop.title': 'Adicionar arquivos locais',
  'dialog.file_drop.message': 'Adicionar {{count}} arquivos?',
  'dialog.file_drop.unsupported_notice':
    '{{count}} arquivos não compatíveis não serão adicionados.',
  'dialog.file_drop.folder_notice': 'As pastas não serão adicionadas.',
  'dialog.return_home_title': 'Sair da sala',
  'dialog.return_home_msg': 'Voltar para a tela inicial?',
  'dialog.return_home_detail': 'Você será desconectado da sala atual.',
  'dialog.return_home_host_detail':
    'Se você sair, a sala será encerrada e todos serão desconectados.',
  'dialog.return_home_uploads': 'O envio de {{count}} faixas será cancelado.',
  'dialog.leaving_session': 'Saindo da sala...',
  'dialog.refreshing_session': 'Atualizando a sala...',
  'dialog.background_resume_title': 'O app foi brevemente para segundo plano',
  'dialog.audio_recovery_title': 'O áudio foi pausado inesperadamente',
  'dialog.audio_recovery_message':
    'Este dispositivo está sem som. Toque no botão abaixo para reativar o áudio. A sala continuará conectada.',
  'dialog.audio_recovery_action': 'Ativar áudio',
  'dialog.background_resume_message':
    'Se a sincronização falhar ou o áudio não tocar, feche o app completamente e abra de novo.',
  'dialog.background_resume_host_message':
    'Se a sincronização falhar ou o áudio não tocar, pause e reproduza de novo.\nSe você fechar o app, a sala será encerrada e todos serão desconectados.',
  'dialog.background_resume_sync_fallback_message':
    'Se a sincronização falhar ou o áudio não tocar, feche o app completamente e abra de novo.',
  'dialog.got_it': 'Entendi',
  'dialog.continue_using': 'Continuar',
  'dialog.leave_session': 'Sair',
  'dialog.host_unresponsive_title': 'Sem resposta do dispositivo do anfitrião',
  'dialog.host_unresponsive_message':
    'Verifique se o MUSIXQUARE está aberto no dispositivo do anfitrião.\nVocê pode continuar esperando ou sair da sala.',
  'dialog.offline_message':
    'Verifique sua conexão com a internet.\nVocê pode continuar esperando ou sair da sala.',
  'dialog.keep_waiting': 'Continuar esperando',
  'dialog.keep_open_title': 'Mantenha o app aberto',
  'dialog.keep_open_message':
    'Se você trocar de app ou a tela apagar, as faixas do YouTube podem ser interrompidas ou perder a sincronização.\nSe o dispositivo do anfitrião for para segundo plano, a sala inteira pode parar.',
  'dialog.keep_open_message_pro':
    'Se você trocar de app ou a tela apagar, as faixas do YouTube podem ser interrompidas ou perder a sincronização.',
  'dialog.sw_update_title': 'Atualização',
  'dialog.sw_update_msg': 'Uma nova versão está pronta\nAtualize a página para aplicar',
  'dialog.sw_update_apply': 'Aplicar',
  'dialog.sw_update_apply_msg':
    'Uma nova versão está pronta.\nAo aplicar, a página será recarregada.',
  'dialog.sw_update_room_host_msg':
    'Uma nova versão está pronta.\nPara aplicar, você precisa abrir a sala de novo.',
  'dialog.sw_update_room_guest_msg':
    'Uma nova versão está pronta.\nPara aplicar, você precisa entrar na sala de novo.',
  'dialog.feature_refresh_title': 'É preciso atualizar a página',
  'dialog.feature_refresh_msg':
    'O MUSIXQUARE foi atualizado.\nAtualize a página para continuar usando normalmente.',
  'dialog.feature_refresh_offline_msg':
    'Há um problema de rede.\nVerifique sua conexão com a internet.',
  'dialog.feature_refresh_room_host_note':
    'Se atualizar a página, você precisa abrir a sala de novo.',
  'dialog.feature_refresh_room_guest_note':
    'Se atualizar a página, você precisa entrar na sala de novo.',
  'dialog.reconnect_ask': 'Deseja reconectar?',
  'dialog.host_lost_msg': 'O anfitrião saiu da sala ou a conexão com a internet caiu.',
  'dialog.last_message_unconfirmed': 'Sua última mensagem pode não ter sido entregue',
  'dialog.reconnect': 'Reconectar',
  'dialog.go_back': 'Voltar',
  'dialog.step_next': 'Avançar',
  'dialog.step_back': 'Voltar',
  'dialog.room_password_title': 'Digite a senha da sala',
  'dialog.room_password_msg': 'Uma senha é necessária para entrar nesta sala.',
  'dialog.room_password_retry_msg': 'A senha não confere',
  'dialog.room_password_timeout_msg': 'A conexão expirou. Digite a senha novamente.',
  'dialog.room_password_placeholder': 'Senha de 8 dígitos',
  'dialog.room_password_rate_limited':
    'Você digitou a senha errada muitas vezes\nTente novamente em {{count}} minutos',
  'dialog.room_password_rate_limited_later':
    'Você digitou a senha errada muitas vezes\nTente novamente daqui a pouco',
  'dialog.session_lost_msg':
    'O app entrou em repouso ou perdeu a conexão, então este dispositivo foi desconectado dos outros. Reinicie para criar uma nova sala.',
  'dialog.session_lost_guest_msg':
    'O app entrou em repouso ou perdeu a conexão, então este dispositivo foi desconectado dos outros. Reinicie para entrar nesta sala de novo.',
  'dialog.session_lost_btn': 'Reiniciar',

  // ─── PRO Rooms ──────────────────────────────────────────────
  'pro.activation_account_title': 'Escolha uma conta para esta sala PRO',
  'pro.activation_account_message': 'Registrar esta sala na conta “{{name}}”?',
  'pro.activation_account_login_message': 'Entre com a conta em que você quer registrar esta sala.',
  'pro.activation_account_continue': 'Registrar',
  'pro.activation_account_switch': 'Outra conta',
  'pro.activation_account_unavailable':
    'Não foi possível verificar sua conta. Tente novamente em instantes.',
  'pro.claim_retry_title': 'Tentar o link PRO novamente?',
  'pro.claim_retry_message':
    'A conexão foi interrompida. O link continua armazenado com segurança nesta tela, então você pode tentar novamente.',
  'pro.claim_unavailable_title': 'Este link não pode mais ser usado',
  'pro.claim_login_title': 'Faça login primeiro',
  'pro.claim_login_button': 'Entrar',
  'pro.claim_login_message':
    'Entre com a conta que será proprietária desta sala PRO e conclua a configuração do apelido. O link fica somente na memória desta aba.',
  'pro.claim_popup_blocked_message':
    'O navegador bloqueou a janela de login. Permita pop-ups para o MUSIXQUARE e tente novamente.',
  'pro.claim_existing_account_title': 'Entre com a conta vinculada',
  'pro.claim_existing_account_message':
    'Este link está vinculado a uma conta do MUSIXQUARE que já tem apelido. Escolha a conta do Google indicada para este link.',
  'pro.claim_choose_account_button': 'Outra conta',
  'pro.claim_account_capacity_title': 'Esta conta não pode vincular outra sala',
  'pro.claim_account_capacity_message':
    'Cada conta pode ter apenas uma sala PRO vinculada. Abra este link novamente com outra conta que não tenha uma sala PRO.',
  'pro.claim_account_capacity_contact_message':
    'Cada conta pode ter apenas uma sala PRO vinculada. Se precisar de ajuda, escreva para contact@musixquare.com.',
  'pro.claim_failed_title': 'Não foi possível concluir a solicitação',
  'pro.claim_failed_message':
    'Por segurança, este link não foi tentado novamente. Se precisar de um novo link, escreva para contact@musixquare.com.',
  'pro.new_link_message':
    'O link expirou ou já foi usado. Se precisar de um novo link, escreva para contact@musixquare.com.',
  'pro.not_ready_title': 'Esta sala PRO ainda não está pronta',
  'pro.not_ready_message': 'O proprietário precisa ativá-la primeiro.',
  'pro.suspended_title': 'Esta sala PRO está indisponível',
  'pro.suspended_message':
    'Peça ajuda ao proprietário. Se a sala for sua, escreva para contact@musixquare.com.',
  'pro.suspended_link_message':
    'Este link não pode mais ser usado. Se precisar de um novo link, escreva para contact@musixquare.com.',
  'pro.loading': 'Carregando sala PRO...',
  'pro.reconnecting': 'Reconectando...',
  'pro.connecting_server': 'Conectando ao servidor...',
  'pro.pin_title': 'Senha da sala',
  'pro.pin_message': 'Digite a senha de 8 dígitos desta sala PRO.',
  'pro.pin_retry_message': 'A senha está incorreta',
  'pro.pin_owner_login': 'Entrar como proprietário',
  'pro.pin_owner_login_other_account': 'Esta conta não pode entrar sem a senha',
  'pro.pin_change_title': 'Alterar senha',
  'pro.pin_change_message': 'Defina uma nova senha de 8 dígitos.',
  'pro.pin_changed': 'Senha da sala alterada',
  'pro.pin_enable_title': 'Definir senha',
  'pro.pin_enabled': 'Senha da sala definida',
  'pro.pin_members_title': 'O que fazer com os participantes atuais?',
  'pro.pin_members_keep': 'Manter todos',
  'pro.pin_members_keep_detail':
    'Só os dispositivos que entrarem novamente ou pela primeira vez vão precisar digitar a senha.',
  'pro.pin_members_reenter': 'Todos entram novamente',
  'pro.pin_members_reenter_detail':
    'Todos vão precisar entrar novamente, incluindo seus outros dispositivos. Recomendado para remover de uma vez as pessoas que você não conhece.',
  'pro.pin_enabled_removed_title': 'A sala agora tem senha',
  'pro.pin_enabled_removed_message':
    'O proprietário da sala definiu uma senha para esta sala. Digite a senha para entrar novamente.',
  'pro.pin_changed_removed_title': 'A senha da sala mudou',
  'pro.pin_changed_removed_message':
    'O proprietário da sala alterou a senha. Digite a nova senha para entrar novamente.',
  'pro.pin_owner_removed_message':
    'Uma nova senha da sala foi definida em outro dispositivo seu, então este dispositivo também saiu da sala. Como proprietário da sala, você pode entrar novamente sem a senha.',
  'pro.removed_title': 'Você foi removido desta sala',
  'pro.removed_message': 'O proprietário da sala ou um administrador removeu você desta sala.',
  'pro.device_removed_message':
    'Outro dispositivo conectado à sua conta desconectou este dispositivo da sala.',
  'pro.owner_only': 'Só o proprietário pode fazer isso',
  'pro.transfer_done_title': 'Agora você é o proprietário desta sala',
  'pro.transfer_done_message':
    'A senha da sala está desativada, então qualquer pessoa com o código de convite pode entrar. Se precisar, defina uma senha da sala na aba Conectar.',
  'pro.connect_failed': 'Não foi possível conectar à sala PRO',
  'pro.maintenance_notice': 'O serviço está em manutenção',
  'pro.track_load_failed': 'Não foi possível carregar a faixa',
  'pro.room_full': 'Esta sala PRO está cheia',
  'pro.room_full_detail':
    'Comporta até 100 dispositivos, incluindo o do proprietário\nSempre fica uma vaga reservada para o proprietário',
  'pro.join_rate_limited': 'Muitas tentativas de entrar\nTente novamente em {{count}} minutos',
  'pro.join_rate_limited_later': 'Muitas tentativas de entrar\nTente novamente daqui a pouco',
  'pro.active_tab_title': 'Ainda há uma conexão anterior',
  'pro.active_tab_message':
    'Continuar aqui encerrará a conexão anterior. Os envios e o compartilhamento de áudio do sistema em andamento lá também serão encerrados.',
  'pro.active_tab_replaced': 'Esta sala PRO já está aberta em outra aba',
  'pro.use_this_tab': 'Continuar aqui',
  'pro.upload.retry_unavailable': 'O envio não pode mais ser concluído. Inicie um novo envio.',
  'pro.upload.failed_retryable': 'Não foi possível concluir o envio. Tente novamente.',
  'pro.upload.maintenance': 'O serviço está em manutenção. Tente novamente daqui a pouco.',
  'pro.upload.empty_file': 'Não é possível enviar um arquivo vazio.',
  'pro.upload.file_too_large': 'O limite de 200 MB por arquivo foi excedido.',
  'pro.upload.quota_exceeded':
    'Esta sala PRO não tem espaço suficiente. Exclua algumas faixas e tente novamente.',
  'pro.upload.playlist_full': 'A playlist está cheia. Exclua algumas faixas e tente novamente.',
  'pro.upload.room_capacity':
    'Esta sala PRO não comporta mais faixas. Exclua algumas faixas e tente novamente.',
  'pro.upload.room_state_limit':
    'Esta sala PRO não aceita mais alterações no momento. Tente novamente daqui a pouco.',
  'pro.upload.pending_limit':
    'Há muitos envios não concluídos nesta sala PRO. Tente novamente daqui a pouco.',
  'pro.upload.playlist_switched':
    'Outra playlist ficou ativa antes de o envio terminar. Inicie um novo envio.',
  'pro.upload.permission_required': 'É necessária permissão para gerenciar mídia.',
  'pro.upload.confirming': 'Concluindo envio {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Enviando faixas {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Não foi possível enviar algumas faixas',
  'pro.upload.all_failed_title': 'Falha no envio',
  'pro.upload.batch_failed_message':
    'Não foi possível enviar {{failed}} das {{total}} faixas solicitadas.',
  'pro.upload.cancel_file': 'Cancelar o envio de {{name}}',
  'pro.upload.confirming_file': 'Concluindo o envio de {{name}}',
  'pro.downloading': 'Carregando arquivo...',
  'pro.playlist_changing': 'Atualizando a playlist...',
  'pro.quota_exceeded': 'Esta sala PRO atingiu o limite de armazenamento de 1 GB',
  'pro.file_too_large': 'Este arquivo excede o limite de 200 MB por arquivo',
  'pro.room_state_limit':
    'Esta sala PRO não aceita mais alterações no momento\nTente novamente daqui a pouco',

  // Chat
  'chat.title': 'Chat',
  'chat.open': 'Abrir chat',
  'chat.open_unread': 'Abrir chat, mensagens não lidas: {{count}}',
  'chat.placeholder': 'Mensagem ou / para comandos...',
  'chat.input_label': 'Mensagem do chat',
  'chat.send': 'Enviar mensagem',
  'chat.start': 'Escreva algo para começar!',
  'chat.muted_placeholder': 'Você não pode enviar mensagens neste chat',
  'chat.cmd_frozen': 'O chat foi bloqueado',
  'chat.cmd_unfrozen': 'O chat foi desbloqueado',
  'chat.cmd_frozen_blocked': 'O chat está bloqueado',
  'chat.cmd_muted': '{{name}} foi silenciado no chat',
  'chat.cmd_unmuted': '{{name}} pode enviar mensagens novamente',
  'chat.cmd_clear': 'O chat foi limpo',
  'chat.cmd_filter_on': 'Filtro de palavrões ativado',
  'chat.cmd_filter_off': 'Filtro de palavrões desativado',
  'chat.cmd_slowmode_on': 'Modo lento: {{sec}} segundos entre mensagens',
  'chat.cmd_slowmode_off': 'Modo lento desativado',
  'chat.cmd_slowmode_wait': 'Aguarde {{sec}} segundos antes de enviar',
  'chat.cmd_notice_prefix': 'Aviso',
  'chat.cmd_notice_off': 'O aviso foi removido para todos',
  'chat.notice_close_title': 'Fechar aviso',
  'chat.notice_close_message':
    'Se você remover para todos, o aviso também vai sumir da tela das outras pessoas.',
  'chat.notice_close_here': 'Só na minha tela',
  'chat.notice_close_everyone': 'Remover para todos',
  'chat.system_sender': 'SISTEMA',
  'chat.bot_unavailable': 'O BOT está disponível apenas em salas PRO',
  'chat.bot_processing': 'O BOT está processando a solicitação...',
  'chat.bot_busy': 'Envie de novo quando a solicitação atual terminar',
  'chat.bot_completed': 'Solicitação do BOT concluída',
  'chat.bot_failed': 'O BOT não conseguiu concluir a solicitação',
  'chat.bot_no_results':
    'Nenhuma faixa correspondente encontrada. Escreva o título junto com o artista',
  'chat.bot_not_run':
    'Não executei essa ação. Tente algo como "adicione duas faixas de jazz" ou "toque a próxima faixa"',
  'chat.bot_remove_by_number':
    'Para excluir só algumas faixas, informe os números delas, por exemplo "remove track 3"',
  'chat.bot_clear_hint': 'Para excluir todas, escreva "clear the playlist"',
  'chat.bot_track_missing': 'Não há faixa com esse número na playlist',
  'chat.bot_playlist_missing': 'Essa playlist não está disponível',
  'chat.bot_cleared': 'Playlist esvaziada. Faixas excluídas: {{count}}',
  'chat.bot_list_empty': 'A playlist já está vazia',
  'chat.bot_playing': 'Iniciando a reprodução',
  'chat.bot_playing_track': 'Reproduzindo a faixa {{number}}',
  'chat.bot_paused': 'Reprodução pausada',
  'chat.bot_next': 'Indo para a próxima faixa',
  'chat.bot_added_tracks': 'Faixas adicionadas pelo BOT: {{count}}',
  'chat.bot_added_and_playing': 'Faixas adicionadas pelo BOT: {{count}}. Reprodução iniciada',
  'chat.bot_rate_limited':
    'O limite de solicitações do BOT foi atingido. Tente novamente em {{duration}}',
  'chat.decode_skip_system_message':
    'Não é possível reproduzir esta faixa. Pulando para a próxima.',
  'chat.large_track_playback_system_message':
    'Esta faixa é muito grande, por isso pode haver atrasos durante o uso.',
  'chat.large_local_track_system_message':
    'O arquivo desta faixa é muito grande e pode não ser reproduzido em alguns dispositivos.',
  'chat.device_track_unavailable_system_message':
    'Este dispositivo não consegue reproduzir a faixa atual.',
  'chat.system_audio_started_system_message':
    'Compartilhamento de áudio do sistema iniciado. Os outros dispositivos o reproduzem com um pequeno atraso. Para evitar eco, diminua ao máximo o volume do computador que está compartilhando.',
  'chat.system_audio_stopped_system_message':
    'Compartilhamento de áudio do sistema encerrado. Aumente novamente o volume do computador que estava compartilhando para que ele volte a funcionar como alto-falante.',
  'chat.remote_upload_limited_system_message':
    'Limite de envio de arquivos atingido\nOs participantes remotos poderão ouvir após o anfitrião aguardar no máximo uma hora e tentar novamente',
  'chat.remote_storage_quota_system_message':
    'O limite de compartilhamento remoto foi atingido.\nOs participantes remotos poderão ouvir após o anfitrião aguardar no máximo uma hora e tentar novamente.',
  'chat.remote_upload_failed_system_message':
    'Falha no envio do arquivo remoto\nOs participantes remotos poderão ouvir quando o anfitrião o reproduzir novamente',
  'chat.remote_file_too_large_system_message':
    'Este arquivo tem mais de 200 MB e não pode ser recebido',
  'chat.host_background_system_message':
    'O anfitrião está em segundo plano. A sala pode ficar instável',
  'chat.host_unresponsive_system_message':
    'O dispositivo do anfitrião não está respondendo. A sala pode ficar instável',
  'chat.host_back_system_message': 'O anfitrião voltou',
  'chat.network_lost_system_message':
    'Este dispositivo está offline. Verifique sua conexão com a internet',
  'chat.network_back_system_message': 'Conexão com o anfitrião restabelecida',
  'chat.missed_while_disconnected':
    'Não é possível mostrar as mensagens enviadas enquanto você estava desconectado',
  'chat.pinned_close': 'Dispensar aviso',
  'chat.cmd_whisper_from': 'Mensagem privada de {{name}}',
  'chat.cmd_whisper_to': 'Mensagem privada para {{name}}',
  'chat.preview_whisper_from': 'Privado de {{name}}',
  'chat.preview_whisper_to': 'Privado para {{name}}',
  'chat.cmd_target_not_found': 'Participante não encontrado: {{target}}',
  'chat.cmd_no_permission': 'Você não tem permissão',
  'chat.not_applied': 'O que você acabou de enviar não chegou à sala\nTente novamente em instantes',
  'chat.whisper_not_delivered':
    'A outra pessoa está desconectada, por isso a mensagem privada não foi entregue',
  'chat.cmd_self_refused': 'Você não pode usar este comando em si mesmo',
  'chat.cmd_kick_protected': 'O anfitrião e os administradores não podem ser removidos',
  'chat.cmd_kick_protected_pro':
    'O proprietário da sala e os administradores não podem ser removidos',
  'chat.cmd_nick_changed': 'Apelido alterado para {{name}}',
  'chat.cmd_already_op': '{{name}} já é administrador',
  'chat.cmd_not_op': '{{name}} não é administrador',
  'chat.cmd_op_granted': '{{name}} agora é administrador',
  'chat.cmd_op_revoked': '{{name}} não é mais administrador',
  'chat.cmd_op_pro':
    'Nas salas PRO, o proprietário da sala define os administradores na aba Conectar',
  'chat.cmd_help_title': 'Comandos disponíveis',
  'chat.cmd_help_target_hint':
    '* Em [participante], digite o número ou o apelido que aparece em /users (ex.: #1)',
  'chat.cmd_unknown': 'Comando desconhecido: /{{cmd}}',
  'chat.cmd_usage': 'Uso: {{usage}}',
  'chat.cmd_users_title': 'Participantes conectados',
  'chat.cmd_users_me': 'eu',
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [solicitação]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 segundos]',
  'chat.cmd_u_w': '/w [participante] [mensagem]',
  'chat.cmd_u_whisper': '/whisper [participante] [mensagem]',
  'chat.cmd_u_notice': '/notice [mensagem | off]',
  'chat.cmd_u_nick': '/nick [novo apelido]',
  'chat.cmd_u_kick': '/kick [participante]',
  'chat.cmd_u_op': '/op [participante]',
  'chat.cmd_u_deop': '/deop [participante]',
  'chat.cmd_u_mute': '/mute [participante]',
  'chat.cmd_u_unmute': '/unmute [participante]',
  'chat.cmd_d_help': 'Lista de comandos',
  'chat.cmd_list_aria': 'Lista de comandos',
  'chat.cmd_d_users': 'Ver participantes conectados',
  'chat.cmd_d_bot': 'Pedir à IA para gerenciar a playlist',
  'chat.cmd_d_clear': 'Limpar histórico do chat para todos',
  'chat.cmd_d_screensaver': 'Abrir protetor de tela',
  'chat.cmd_d_filter': 'Filtro de palavrões',
  'chat.cmd_d_freeze': 'Bloquear chat',
  'chat.cmd_d_slowmode': 'Modo lento (0\u00a0=\u00a0desativado)',
  'chat.cmd_d_w': 'Mensagem privada',
  'chat.cmd_d_notice': 'Aviso',
  'chat.cmd_d_nick': 'Alterar apelido (é preciso entrar)',
  'chat.cmd_d_kick': 'Remover participante',
  'chat.cmd_d_op': 'Tornar administrador',
  'chat.cmd_d_deop': 'Remover permissão de administrador',
  'chat.cmd_d_mute': 'Silenciar participante no chat',
  'chat.cmd_d_unmute': 'Reativar chat do participante',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Informações de diagnóstico do sistema',
  'chat.debug_copied':
    'Informações de diagnóstico copiadas\nEnvie ao desenvolvedor se você encontrou um erro',
  'chat.seek_to': 'Ir para {{time}}',
  'chat.seek_past_end': 'Esta faixa dura menos de {{time}}',
  'chat.copied': 'Mensagem copiada',
  'chat.copy_hint': 'Pressione Enter para copiar esta mensagem',
  'chat.peer_connected': '{{name}} entrou',
  'chat.peers_connected': '{{count}} pessoas entraram',
  'chat.tracks_added': '{{name}} adicionou {{count}} faixas',
  'chat.track_added_named': '{{name}} adicionou 1 faixa: {{title}}',
  'chat.tracks_added_named': '{{name}} adicionou {{count}} faixas, incluindo {{title}}',
  'chat.peer_disconnected': '{{name}} saiu',
  'chat.peer_renamed': '{{old}} mudou o apelido para {{name}}',
  'chat.peers_disconnected': '{{count}} pessoas saíram',
  'chat.participant_connection_unstable_recovering':
    'A conexão de {{name}} está instável. Tentando restabelecer.',
  'chat.empty_html': 'Ainda não há mensagens.<br>Envie a primeira!',
  'chat.msg_truncated': 'Mensagem cortada para {{max}} caracteres',
  'chat.limit_remaining': 'Caracteres restantes: {{count}}',
  'chat.limit_reached': 'A mensagem atingiu o tamanho máximo',
  'chat.scroll_to_bottom': 'Rolar para o fim',

  // Final help and legal blocks
  'help.install_app_html':
    'Gostou do MUSIXQUARE? Você pode instalá-lo como app.<ul class="help-list"><li><strong>iOS:</strong> Compartilhar → Adicionar à Tela de Início</li><li><strong>Android:</strong> Menu → Instalar app</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Ícone de instalação na barra de endereços</li><li><strong>macOS (Safari):</strong> Compartilhar → Adicionar ao Dock</li></ul>',
  'help.local_recommended_html':
    'O compartilhamento de áudio é mais estável na mesma rede.<ul class="help-list"><li>Os participantes remotos podem usar os mesmos recursos, mas cada arquivo pode ter até 200 MB e o compartilhamento de áudio do sistema termina automaticamente após 2 horas.</li><li>Os participantes remotos se conectam pela internet, então o som pode chegar atrasado ou não chegar, dependendo da rede.</li><li>Uma VPN ou rede restrita pode deixar a conexão instável.</li></ul>',
  'setup.how_to_connect_html':
    'Digite o <strong>código de 6 dígitos</strong> do anfitrião para se conectar.<ul class="help-list"><li><strong>Anfitrião:</strong> “Criar sala” → conferir o código</li><li><strong>Participante:</strong> “Entrar em uma sala” → digitar o código</li><li>Até <strong>100 dispositivos, incluindo o anfitrião</strong>, podem se conectar.</li></ul>',
  'player.play_speakers_html':
    'Cada participante seleciona uma <strong>função</strong>.<ul class="help-list"><li><strong>Centro:</strong> som esquerdo e direito juntos (padrão)</li><li><strong>Esquerda:</strong> só o som esquerdo</li><li><strong>Direita:</strong> só o som direito</li><li><strong>Graves:</strong> só os sons graves</li></ul>Você pode mudar as funções quando quiser em <strong>Ajustes</strong>.',
  'player.play_media_action_html':
    'O anfitrião ou o proprietário da sala e os administradores com a permissão “Gerenciar mídia” podem escolher a mídia.<ul class="help-list"><li><strong>Carregar arquivo local:</strong> escolha arquivos de música do dispositivo. Eles são sincronizados com precisão.</li><li><strong>YouTube:</strong> escolha um vídeo ou uma playlist. Não é possível separar o som esquerdo e direito nem usar efeitos de áudio.</li><li><strong>Áudio do sistema:</strong> só para o anfitrião ou o proprietário da sala, em um computador com navegador baseado no Chromium (Chrome, Edge etc.). Até 4 dispositivos podem estar conectados, incluindo o que compartilha.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Digitou o código, mas não consegue se conectar:</strong> confira o código e tente novamente em instantes. Redes de empresas, escolas ou VPNs podem restringir a conexão.</li><li><strong>Conexão instável:</strong> os participantes locais devem ficar mais perto do roteador, e os remotos devem usar uma conexão estável.</li><li><strong>Sem som:</strong> aumente o volume do dispositivo e do app. No iPhone, desative também o modo silencioso.</li><li><strong>Dispositivos fora de sincronia:</strong> toque em “Sinc.”. Se um dispositivo ainda estiver atrasado ou adiantado, ajuste o valor dele na janela que se abre.</li><li><strong>Outros problemas:</strong> confira a rede e reinicie o app em todos os dispositivos. Veja na <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">página de status</a> se o serviço está funcionando. Se tiver dúvidas, consulte o <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> ou fale conosco pelo e-mail no final da página.</li></ul>',
  'setup.invite_share_desc_html':
    'Conecte vários dispositivos sem fio<br>para criar um grande sistema de áudio.<br>Use um código de convite de 6 dígitos para se conectar.',
  'setup.play_together_desc_html':
    'Quando o anfitrião reproduz mídia,<br>todos os dispositivos conectados reproduzem em sincronia.<br>Use o botão de sincronização para alinhar.',
  'setup.spatial_audio_desc_html':
    'Defina a função de cada dispositivo.<br>Reproduza os canais esquerdo e direito separadamente<br>e sinta graves profundos no woofer.',
  'setup.advanced_audio_desc_html':
    'Sincronize as configurações de todo o sistema<br>com as do anfitrião: reverberação, EQ, efeitos virtuais<br>e muito mais.',
  'youtube.enter_link_desc_html': 'Vídeos e playlists privados não podem ser reproduzidos.',
  'legal.title': 'Notas sobre o serviço',
  'legal.content_html':
    '<strong>Política de Privacidade</strong><br><span data-legal-standard-storage>Na mesma rede, a maior parte do conteúdo da sessão vai direto entre dispositivos. O servidor de sinalização processa brevemente só dados de operação da sala, autenticação e reconexão; alguns dados de sessões remotas ou grandes passam pela Cloudflare. Os arquivos remotos ficam temporariamente por até 24 h no armazenamento privado da Cloudflare; só participantes da sala podem baixá-los por tempo limitado. O MUSIXQUARE só acessa, analisa ou retém dados para fornecer, operar e proteger o serviço.</span><span data-legal-pro-storage>As salas PRO armazenam na Cloudflare o estado necessário à operação: sessão, membros, playlist, reprodução e uploads. Os arquivos originais da playlist ficam no armazenamento privado da Cloudflare; só participantes da sala podem baixá-los por URLs de curta duração. São apagados quando um administrador os remove da playlist ou o operador exclui os dados da sala. O MUSIXQUARE só acessa, analisa ou retém dados para fornecer, operar e proteger o serviço.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Saiba mais</a><br><br><strong>Aviso de direitos autorais</strong><br>O conteúdo compartilhado pelo MUSIXQUARE pertence aos respectivos titulares. O compartilhamento de áudio do sistema e o compartilhamento de arquivos são destinados ao uso pessoal. Usuários são responsáveis por distribuição não autorizada ou transmissão pública de conteúdo protegido. O compartilhamento do YouTube usa o método oficial de reprodução, e as visualizações e a gestão de direitos seguem as políticas desse serviço e as configurações dos titulares. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Saiba mais</a><br><br><strong>Isenção de responsabilidade</strong><br>O MUSIXQUARE é fornecido gratuitamente. Alguns recursos dependem de serviços externos como YouTube ou Cloudflare, então limitações temporárias podem ocorrer se esses serviços mudarem ou ficarem indisponíveis. A sincronização de áudio em tempo real e a qualidade do compartilhamento remoto podem variar muito conforme rede, política do navegador e desempenho do dispositivo. Tarifas de dados móveis podem ser aplicadas fora do Wi-Fi. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Saiba mais</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Sobre</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Status</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">História</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Design</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Traduzir</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default ptBr;

export const pluralMessages = {
  'playlist.selected_count': { one: '{{count}} selecionado' },
  'playlist.slot_tracks': { one: '{{count}} faixa' },
  'playlist.move_title': { one: 'Mover {{count}} faixa' },
  'connect.administrator_list': { one: '{{count}} administrador' },
  'connect.device_list': { one: '{{count}} dispositivo conectado' },
  'demo.session_body_connected': {
    one: '{{count}} dispositivo está conectado agora.\nDefina uma função para este dispositivo.',
  },
  'chat.cmd_slowmode_on': { one: 'Modo lento: {{sec}} segundo entre mensagens' },
  'chat.cmd_slowmode_wait': { one: 'Aguarde {{sec}} segundo antes de enviar' },
  'chat.tracks_added': { one: '{{name}} adicionou {{count}} faixa' },
  'chat.tracks_added_named': {
    one: '{{name}} adicionou {{count}} faixa, incluindo {{title}}',
  },
  'chat.peers_connected': { one: '{{count}} pessoa entrou' },
  'chat.peers_disconnected': { one: '{{count}} pessoa saiu' },
  'toast.devices_disconnected': { one: '{{count}} dispositivo desconectado' },
  'toast.added_tracks': { one: '{{count}} faixa adicionada' },
  'toast.deleted_tracks': { one: '{{count}} faixa excluída' },
  'toast.copied_tracks': { one: '{{count}} faixa copiada' },
  'toast.moved_tracks': { one: '{{count}} faixa movida' },
  'toast.unsupported_files_excluded': {
    one: '{{count}} arquivo não compatível ignorado',
  },
  'dialog.file_drop.message': { one: 'Adicionar {{count}} arquivo?' },
  'dialog.file_drop.unsupported_notice': {
    one: '{{count}} arquivo não compatível não será adicionado.',
  },
  'dialog.return_home_uploads': { one: 'O envio de {{count}} faixa será cancelado.' },
  'pro.join_rate_limited': {
    one: 'Muitas tentativas de entrar\nTente novamente em {{count}} minuto',
  },
  'dialog.room_password_rate_limited': {
    one: 'Você digitou a senha errada muitas vezes\nTente novamente em {{count}} minuto',
  },
} satisfies LocalePluralMessages;
