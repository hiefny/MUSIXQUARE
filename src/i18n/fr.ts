/**
 * MUSIXQUARE - French Translations
 *
 * Untranslated keys fall back to English.
 */

import en from './en.ts';
import type { I18nKey } from './ko.ts';
import type { LocalePluralMessages } from './plural-contract.ts';

const fr: Record<I18nKey, string> = {
  ...en,

  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Transformez téléphones, tablettes et ordinateurs en un seul système audio sans fil synchronisé. Profitez ensemble de la musique, de YouTube et de l’audio système dans votre navigateur, sans rien installer.',
  'app.start_failed': 'Impossible de démarrer l’application',
  'app.start_failed_hint': 'Vérifiez votre connexion Internet, puis réessayez.',
  'app.javascript_title': 'Activez JavaScript',
  'app.javascript_required':
    'MUSIXQUARE nécessite JavaScript. Activez JavaScript dans les réglages de votre navigateur, puis réessayez.',
  // Common
  'common.ok': 'OK',
  'common.cancel': 'Annuler',
  'common.delete': 'Supprimer',
  'common.close': 'Fermer',
  'common.skip_to_content': 'Aller au contenu',
  'common.skip_to_chat': 'Aller au chat',
  'common.skip_to_settings': 'Aller aux réglages',
  'common.reset': 'Réinitialiser',
  'common.clear_input': 'Effacer le champ',
  'common.refresh': 'Actualiser',
  'common.retry': 'Réessayer',
  'common.later': 'Plus tard',
  'common.next': 'Suivant',
  'common.start': 'Commencer',
  'common.info': 'Infos',
  'common.stay': 'Rester',
  'common.leave': 'Quitter',
  'common.stop': 'Arrêter',
  'common.pause': 'Pause',
  'setup.carousel_pause': 'Suspendre la rotation automatique des diapositives',
  'setup.carousel_dot_aria': 'Diapositive {{current}} sur {{total}}',
  'common.message': 'Message',
  'common.mix': 'Mixage',
  'common.wait': 'Un instant…',
  'common.guest': 'Participant',
  'common.help': 'Aide',
  'common.increase': 'Augmenter',
  'common.decrease': 'Diminuer',
  'common.done': 'Terminé',
  'common.sync': 'Synchroniser',
  'common.on': 'Activé',
  'common.off': 'Désactivé',

  'screensaver.back': 'Retour à MUSIXQUARE',
  'screensaver.turn_on': 'Activer l’économiseur d’écran',
  'screensaver.name': 'Économiseur d’écran',
  'account.login_title': 'Se connecter',
  'account.login_cancelled': 'La connexion a été annulée',
  'account.login_failed': 'Connexion impossible\nRéessayez',
  'account.login_popup_blocked':
    'Le navigateur a bloqué la fenêtre de connexion\nAutorisez les fenêtres contextuelles, puis réessayez',
  'account.session_ended': 'Votre connexion a expiré\nReconnectez-vous',
  'account.welcome_back': 'Ravi de vous revoir\n{{name}}',
  'account.login_message':
    'Connectez-vous avec Google pour conserver votre pseudo entre les salons. Vous pouvez continuer à utiliser MUSIXQUARE sans vous connecter.',
  'account.login_message_nickname': 'Connectez-vous avec Google pour modifier votre pseudo.',
  'account.google_continue': 'Continuer avec Google',
  'account.terms': 'Conditions',
  'account.privacy': 'Confidentialité',
  'account.unavailable':
    'La connexion est temporairement indisponible. Vous pouvez continuer sans compte.',
  'account.still_unavailable': 'La connexion est toujours indisponible\nRéessayez plus tard',
  'account.account_title': 'Compte',
  'account.stats_sessions_label': 'Salons rejoints',
  'account.stats_listening_label': 'Temps d’écoute',
  'account.stats_tracks_label': 'Médias lus',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} s',
  'account.stats_minutes_value': '{{minutes}} min',
  'account.stats_hours_minutes_value': '{{hours}} h {{minutes}} min',
  'account.change_nickname': 'Modifier le pseudo',
  'account.logout': 'Se déconnecter',
  'account.delete_account': 'Supprimer le compte',
  'account.nickname_title': 'Choisir un pseudo',
  'account.nickname_message': 'Choisissez le pseudo à utiliser sur MUSIXQUARE.',
  'account.nickname_placeholder': 'Pseudo',
  'account.nickname_hint': '12 caractères maximum',
  'account.nickname_required': 'Saisissez un pseudo',
  'account.nickname_whitespace':
    'Le pseudo ne peut pas contenir d’espaces ni de caractères invisibles',
  'account.nickname_taken': 'Ce pseudo est déjà utilisé',
  'account.nickname_saved': 'Pseudo remplacé par {{name}}',
  'account.action_failed': 'Impossible de mettre à jour le compte\nRéessayez',
  'account.logout_failed': 'Déconnexion impossible\nRéessayez',
  'account.delete_confirm_title': 'Supprimer votre compte ?',
  'account.delete_confirm_message':
    'Votre pseudo, vos sessions de connexion, vos statistiques d’écoute et les droits de salon liés à votre compte seront supprimés. Si vous êtes propriétaire d’un salon PRO, il fermera immédiatement pour tout le monde et vous ne pourrez pas le rouvrir vous-même. Le contenu partagé dans un salon suit la politique de conservation de ce salon.',
  'account.deleting': 'Votre compte est en cours de suppression',
  'account.delete_pending':
    'Votre compte est en cours de suppression\nLes droits PRO sont retirés en toute sécurité et la suppression se terminera automatiquement',
  'account.deleted': 'Votre compte a été supprimé',
  'account.delete_failed':
    'Impossible de confirmer la suppression de votre compte\nRouvrez la fenêtre du compte dans un instant pour vérifier',
  'common.previous': 'Diapositive précédente',
  'common.next_desc': 'Diapositive suivante',
  'common.volume_percent': 'Volume : {{val}} %',
  'common.youtube_device_volume':
    'Réglez le volume de YouTube avec les boutons de volume de l’appareil',
  'common.muted': 'Muet',
  'common.original': 'Original',
  'common.left': 'Gauche',
  'common.right': 'Droite',
  'common.woofer': 'Caisson de basses',
  'common.revoke': 'Retirer',
  'common.system': 'Système',
  'common.unknown': 'Inconnu',
  'common.youtube_video': 'Vidéo YouTube',
  'common.peer': 'Participant',

  // Navigation
  'nav.home': 'Accueil',
  'nav.home_new_chat': 'Accueil, nouveaux messages dans le chat',
  'nav.playlist': 'Playlist',
  'nav.settings': 'Réglages',
  'nav.help': 'Aide',
  'nav.connect': 'Connexion',
  'nav.main_menu': 'Menu principal',
  'nav.playlist_compact': 'Playlist',
  'nav.connect_compact': 'Connexion',
  'nav.settings_compact': 'Réglages',
  'nav.go_home': 'Aller à l’accueil',

  // Role
  'role.center_placement': 'Placez l’appareil au centre',
  'role.left_placement': 'Placez l’appareil à gauche',
  'role.right_placement': 'Placez l’appareil à droite',
  'role.subwoofer_placement': 'Placez l’appareil là où les graves sont bien diffusés',

  // Settings
  'settings.theme': 'Thème',
  'settings.ui_sounds': 'Sons de l’interface',
  'settings.sync_settings': 'Synchronisation des réglages',
  'settings.sync_settings_desc':
    'Les appareils avec ce réglage activé synchronisent leur volume et leurs effets audio.',
  'settings.audio_locked_desc':
    'Désactivez la synchronisation des réglages pour ne modifier que cet appareil.',
  'settings.audio_lock_checking_desc': 'Vérification des droits d’administrateur.',
  'settings.virtual_effects_title': 'Effets virtuels',
  'settings.virtual_effects_desc':
    'Appliquez des effets synthétisés au son. Cela peut provoquer une forte distorsion.',
  'settings.virtual_effect_bass': 'Graves',
  'settings.virtual_effect_treble': 'Aigus',
  'settings.virtual_effect_surround': 'Surround',
  'settings.language_desc': 'Choisissez une langue ou utilisez celle du système.',
  'settings.theme_desc': 'Choisissez un thème clair ou sombre.',
  'player.visualizer_mode_hint': 'Choisissez le mode de visualisation du son.',
  'player.visualizer_help':
    'Appuyez sur le visualiseur audio de l’accueil pour passer du cercle au spectre et inversement.',
  'settings.ui_sounds_desc':
    'Activez ou désactivez les sons des notifications, des arrivées, des départs et des interactions tactiles.',
  'settings.reverb_desc': 'Réglez la réverbération et la résonance du son.',
  'settings.eq_desc': 'Réglez le timbre du son. Utilisez-le avec le contrôle du volume.',
  'settings.surround_desc': 'Augmentez la séparation pour donner plus de relief au son.',
  'settings.bass_desc': 'Synthétisez les basses fréquences pour renforcer l’impact.',
  'settings.exciter_desc': 'Générez des fréquences ultra-aiguës pour apporter plus de clarté.',
  'settings.role_center_desc': 'Cet appareil sert d’enceinte centrale.\nPlacez-le au centre.',
  'settings.role_left_desc': 'Cet appareil sert d’enceinte gauche.\nPlacez-le à gauche.',
  'settings.role_right_desc': 'Cet appareil sert d’enceinte droite.\nPlacez-le à droite.',
  'settings.role_subwoofer_desc':
    'Cet appareil sert de caisson de basses.\nPlacez-le là où les graves sont bien diffusés.',
  'settings.dark': 'Sombre',
  'settings.light': 'Clair',
  'player.visualizer_circular': 'Circulaire',
  'player.visualizer_spectrum': 'Spectre',
  'settings.language': 'Langue · Language',
  'settings.language_select': 'Choisir',
  'settings.language_system': 'Système',
  'settings.language_dialog_title': 'Choisir la langue',
  'settings.help_translate': 'Aider à traduire',
  'settings.language_select_aria': 'Ouvrir la liste des langues',
  'settings.language_manual_aria': 'Choisir la langue manuellement',
  'settings.language_system_aria': 'Utiliser la langue du système',
  'settings.advanced_audio': 'Audio avancé',
  'settings.spatial_audio': 'Audio spatial',
  'settings.reverb_title': 'Réverbération',
  'settings.rvb_studio': 'Studio',
  'settings.rvb_arena': 'Arène',
  'settings.rvb_advanced': 'Avancé',
  'settings.rvb_off': 'Désactivé',
  'settings.reverb_mix': 'Dosage de la réverbération',
  'settings.reverb_decay': 'Décroissance de réverbération',
  'settings.reverb_predelay': 'Pré-délai de réverbération',
  'settings.reverb_lowcut': 'Filtre passe-haut de réverbération',
  'settings.reverb_highcut': 'Filtre passe-bas de réverbération',
  'settings.decay_time': 'Temps de décroissance',
  'settings.predelay': 'Pré-délai',
  'settings.eq_title': 'Égaliseur',
  'settings.eq_band_aria': 'Égaliseur {{freq}}',
  'settings.eq_bright': 'Brillant',
  'settings.eq_warm': 'Chaud',
  'settings.eq_advanced': 'Avancé',
  'settings.eq_off': 'Désactivé',
  'settings.lowpass': 'Filtre passe-bas',
  'settings.highpass': 'Filtre passe-haut',
  'settings.surround_title': 'Surround virtuel',
  'settings.bass_title': 'Graves virtuels',
  'settings.exciter_title': 'Aigus virtuels',
  'settings.subwoofer_adjust': 'Coupure du caisson de basses',
  'settings.subwoofer_cutoff': 'Fréquence de coupure du caisson de basses',
  'settings.default_0pct': 'Valeur par défaut : 0 %',
  'settings.default_01s': 'Valeur par défaut : 0,1 s',
  'settings.default_20khz': 'Valeur par défaut : 20,0 kHz',
  'settings.default_20hz': 'Valeur par défaut : 20 Hz',
  'settings.default_120hz': 'Valeur par défaut : 120 Hz',
  'settings.default_5s': 'Valeur par défaut : 5,0 s',
  'settings.invite_code': 'Code d’invitation',
  'settings.leave_session': 'Quitter le salon',
  'connect.rename_reserved': 'Ce pseudo est réservé',
  'connect.rename_profanity': 'Des termes inappropriés ont été détectés',
  'settings.invite_share': 'Inviter et partager',
  'settings.subtab.general': 'Général',
  'settings.subtab.audio': 'Audio',
  'settings.subtab.connect': 'Connexion',
  'settings.subtab.help': 'Aide',

  // Player
  'player.no_media': 'Aucun média en cours de lecture',
  'player.select_file_hint': 'Sélectionnez un fichier ou ouvrez la playlist',
  'player.wait_for_media_hint': 'Tout média lancé sera lu en synchro',
  'player.visualizer': 'Visualiseur audio',
  'player.seek': 'Position de lecture',
  'player.seek_unavailable_system_audio':
    'Impossible de changer la position pendant le partage de l’audio système',
  'player.live': 'En direct',
  'player.go_live': 'Aller au direct',
  'player.volume': 'Volume',
  'player.toggle_mute': 'Couper le son',
  'player.fullscreen': 'Plein écran',
  'player.prev_track': 'Piste précédente',
  'player.next_track': 'Piste suivante',
  'player.play_aria': 'Lecture',
  'player.repeat_off_aria': 'Répétition désactivée',
  'player.repeat_all_aria': 'Répétition de toutes les pistes',
  'player.repeat_one_aria': 'Répétition de la piste actuelle',
  'player.syncing_aria': 'Synchronisation',
  'player.playback_control_required_tip': 'Autorisation de contrôler la lecture requise',
  'player.media_management_required_tip': 'Autorisation de gérer les médias requise',
  'player.not_ready_tip': 'Pas encore prêt',
  'player.track_unplayable_tip': 'Impossible de lire cette piste',
  'player.volume_locked_tip':
    'Désactivez la synchronisation des réglages pour ne modifier que cet appareil',
  'player.playback_control_checking_tip': 'Vérification de l’autorisation de contrôler la lecture',
  'player.media_management_checking_tip': 'Vérification de l’autorisation de gérer les médias',
  'player.admin_permission_checking_tip': 'Vérification des droits d’administrateur',
  'player.shuffle_mode': 'Lecture aléatoire',
  'player.sync_compact': 'Synchro',
  'player.sync_aria': 'Synchroniser',
  'player.syncing_compact': 'Sync…',
  'player.play_media': 'Lire le média',
  'player.play_media_compact': 'Média',
  'player.play_media_action': 'Lire le média',
  'player.add_media': 'Ajouter un média',
  'player.play_start': 'Ajouter à la playlist',
  'player.select_media': 'Sélectionnez le média à lire',
  'player.play_together': 'Lecture synchronisée',
  'player.play_speakers': 'Utiliser comme enceinte',
  'player.auto_sync_label': 'Auto (ms)',
  'player.manual_sync_label': 'Synchronisation manuelle (ms)',
  'player.manual_sync_hint':
    'Appuyez sur + si le son de cet appareil est en retard, ou sur - s’il est en avance',

  // Playlist
  'playlist.jump_to_current': 'Aller à la piste en cours de lecture',
  'playlist.item_tracks_aria': 'Pistes de {{title}}',
  'playlist.reorder_handle': 'Réorganiser {{title}}, position {{position}}',
  'playlist.move_up': 'Déplacer vers le haut',
  'playlist.move_down': 'Déplacer vers le bas',
  'playlist.reorder_position': '{{title}}, position {{position}} sur {{total}}',
  'playlist.reorder_lifted':
    'Piste saisie. {{title}}, position {{position}} sur {{total}}. Déplacez-la avec les flèches ou les boutons Déplacer vers le haut et Déplacer vers le bas, puis appuyez de nouveau sur la poignée pour la déposer.',
  'playlist.reorder_dropped': 'Piste déposée. {{title}}, position {{position}} sur {{total}}',
  'playlist.reorder_cancelled':
    'La réorganisation a été annulée. {{title}}, position {{position}} sur {{total}}',
  'playlist.reorder_failed': 'Impossible de déplacer la piste',
  'playlist.repeat_all': 'Répétition de toutes les pistes activée',
  'playlist.repeat_one': 'Répétition de la piste actuelle activée',
  'playlist.repeat_off': 'Répétition désactivée',
  'playlist.shuffle_on': 'Lecture aléatoire activée',
  'playlist.shuffle_off': 'Lecture aléatoire désactivée',
  'playlist.empty_hint': 'Aucun média pour le moment',
  'playlist.loading_info': 'Chargement des informations de la piste…',
  'playlist.sub_load_failed':
    'Impossible de charger les informations de la vidéo. Appuyez pour réessayer',
  'playlist.select_track': 'Sélectionner {{title}}',
  'playlist.select_mode_hint': 'Sélectionner cette piste et passer en mode sélection',
  'playlist.deselect_all': 'Tout désélectionner',
  'playlist.select_all': 'Tout sélectionner',
  'playlist.selected_count': '{{count}} sélectionnés',
  'playlist.slots_title': 'Plusieurs playlists',
  'playlist.slots_subtitle':
    'Vous pouvez utiliser plusieurs playlists pour passer rapidement d’une sélection de pistes à l’autre.',
  'playlist.slot_tracks': '{{count}} pistes',
  'playlist.move_title': 'Déplacer {{count}} pistes',
  'playlist.copy_action': 'Copier',
  'playlist.move_action': 'Déplacer',
  'playlist.video_fallback': 'Chargement…',
  'playlist.track_fallback': 'Piste {{idx}}',
  'playlist.video_number': 'Vidéo {{idx}}',
  'playlist.deferred_load_hint': 'Lancez la lecture pour charger la liste complète',
  'playlist.host_answer_pending':
    'En attente de réponse de l’appareil de l’hôte\nVotre demande peut s’appliquer plus tard',
  'playlist.queue_full': 'La playlist est pleine',
  'playlist.mutation_retry': 'La playlist a changé\nRéessayez',
  'transfer.host_busy': 'L’hôte traite un autre fichier\nVeuillez réessayer dans un instant',

  // Connect
  'connect.qr_title': 'Inviter par QR ou lien',
  'connect.invite_qr_aria': 'Code QR d’invitation',
  'connect.device_list': '{{count}} appareils connectés',
  'connect.administrator_list': '{{count}} administrateurs',
  'connect.room_owner_role': 'Propriétaire du salon',
  'connect.administrator_role': 'Administrateur',
  'connect.administrator_offline': 'Hors ligne',
  'connect.administrator_settings_aria': 'Modifier les droits d’administrateur de {{name}}',
  'connect.administrator_revoke_aria': 'Retirer les droits d’administrateur de {{name}}',
  'connect.administrator_grant_aria': 'Accorder les droits d’administrateur à {{name}}',
  'connect.kick_member_aria': 'Expulser {{name}}',
  'connect.kick_device_aria': 'Expulser {{name}}',
  'connect.administrator_revoke_title': 'Retirer les droits d’administrateur de {{name}} ?',
  'connect.administrator_revoke_message': 'Cette personne ne sera pas expulsée du salon.',
  'connect.permissions_title': 'Droits de {{name}}',
  'connect.permission_media_add': 'Gérer les médias',
  'connect.permission_playback_control': 'Contrôler la lecture',
  'connect.permission_members_kick': 'Expulser des membres',
  'connect.permission_chat_notice': 'Publier des annonces',
  'connect.permission_inherited': 'Inclus',
  'connect.kick_member_message': 'Expulser tous les appareils utilisés par {{name}} ?',
  'connect.device_toggle': 'Appareils connectés de {{name}}',
  'connect.device_label': 'Appareil {{platform}} ({{code}})',
  'connect.device_label_other': 'Autre appareil ({{code}})',
  'connect.current_device': 'Cet appareil',
  'connect.no_session': 'Créez d’abord un salon',
  'connect.generating_qr': 'Génération du code QR…',
  'connect.qr_load_failed': 'Impossible de charger le code QR',
  'connect.kick_title': 'Expulser un appareil',
  'connect.kick_member_title': 'Expulser un participant',
  'connect.kick_message': 'Expulser {{name}} du salon ?',
  'connect.kick_yes': 'Expulser',
  'connect.kick_no': 'Non',
  'connect.kicked_title': 'Appareil expulsé',
  'connect.kicked_message': 'L’hôte ou un administrateur vous a expulsé de ce salon.',
  'connect.copy_invite_link': 'Copier l’invitation',
  'connect.link_copied': 'Lien d’invitation copié',
  'connect.code_copied': 'Code d’invitation copié',
  'connect.room_password_title': 'Mot de passe du salon',
  'connect.room_password_on': 'Mot de passe appliqué',
  'connect.room_password_show': 'Afficher le mot de passe',
  'connect.room_password_hide': 'Masquer le mot de passe',
  'connect.room_password_copied': 'Mot de passe du salon copié',
  'connect.room_password_invalid': 'Saisissez 8 chiffres',
  'connect.room_password_disabled': 'Les participants n’ont plus besoin du mot de passe du salon',
  'connect.room_password_apply_pending':
    'Le nouveau mot de passe s’appliquera dès que la connexion sera rétablie',
  'connect.change_not_saved': 'Les réglages du salon ont changé, rien n’a donc été enregistré',
  'connect.pin_enabled_removed_message':
    'L’hôte a défini un mot de passe pour le salon. Saisissez-le pour revenir dans le salon.',
  'connect.pin_changed_removed_message':
    'L’hôte a modifié le mot de passe du salon. Saisissez le nouveau mot de passe pour revenir dans le salon.',
  'connect.signaling_healthy': 'Serveur du salon en ligne',
  'connect.signaling_expired': 'Connexion au salon terminée',
  'connect.signaling_expired_detail':
    'Le délai de reconnexion à ce salon a expiré.\nLa lecture en cours continue. Si vous rejoignez à nouveau, vous serez déconnecté du salon actuel et la lecture s’arrêtera.',
  'connect.signaling_rejoin': 'Rejoindre à nouveau',
  'connect.signaling_recovering': 'Reconnexion…',
  'connect.signaling_failed': 'Échec de la connexion au serveur',
  'connect.signaling_recover_action': 'Se reconnecter',
  'connect.signaling_recovery_wait': 'Nouvelle vérification du serveur du salon.',
  'connect.signaling_reconnecting': 'Reconnexion au serveur du salon · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'La connexion au serveur du salon est rétablie.',
  'connect.signaling_exhausted':
    'Le serveur du salon ne répond pas.\nLes nouveaux participants ne peuvent pas se connecter.',
  'connect.signaling_exhausted_device':
    'Cet appareil ne parvient pas à joindre le serveur du salon.\nVérifiez votre connexion Internet.',
  'connect.signaling_retry': 'Réessayer',
  'connect.signaling_restart': 'Redémarrer le salon',
  'connect.signaling_new_room': 'Créer un nouveau salon',

  // Setup and demo
  'setup.host_button': 'Créer un salon',
  'setup.guest_button': 'Rejoindre un salon',
  'setup.demo_button': 'Découvrir l’app',
  'demo.prompt_title': 'Découvrir MUSIXQUARE',
  'demo.prompt_message': 'Bienvenue ! Envie d’un aperçu rapide de nos fonctionnalités ?',
  'demo.prompt_cta': 'Commencer la visite',
  'demo.prompt_later': 'Plus tard',
  'demo.try_later_toast': 'Lancez la visite à tout moment depuis l’onglet Aide',
  'demo.track_info': 'Infos sur la piste',
  'demo.exit': 'Terminer la visite',
  'demo.credit': 'Piste de démo',
  'demo.role_title': 'Définir le rôle de cet appareil',
  'demo.effects_title': 'Essayer les effets',
  'demo.reverb': 'Réverbération',
  'demo.bass_boost': 'Plus de graves',
  'demo.treble_boost': 'Plus d’aigus',
  'demo.surround': 'Surround',
  'demo.role_bass_short': 'Graves',
  'demo.role_center_short': 'Centre',
  'demo.step_nav_label': 'Étapes de la visite',
  'demo.step_connect': '1. Connexion',
  'demo.step_role': '2. Rôle',
  'demo.step_effects': '3. Effets',
  'demo.step_finish': '4. Terminer',
  'demo.session_title': 'Votre salon : {{code}}',
  'demo.session_subtitle': 'Vous pouvez inviter un autre appareil à tout moment.',
  'demo.session_body_connected':
    '{{count}} appareils sont actuellement connectés.\nDéfinissez un rôle pour chaque appareil.',
  'demo.session_body_alone':
    'Pour l’instant, seul cet appareil est connecté.\nInvitez-en un autre maintenant.',
  'demo.effects_step_title': 'Créez votre expérience sonore haut de gamme.',
  'demo.effects_step_subtitle':
    'Vous pouvez affiner ces effets avancés à tout moment dans les Réglages.',
  'demo.finish_step_title': 'Tout est prêt !',
  'demo.finish_step_subtitle': 'Lancez-vous et démarrez une lecture synchronisée.',
  'demo.track_list_label': 'Liste des pistes de démo',
  'demo.host_only_exit': 'Seul l’hôte peut appuyer ici',
  'demo.host_only_tip': 'Réservé à l’hôte',
  'demo.host_ended': 'L’hôte a terminé la visite',
  'demo.external_playback_stopped':
    'La visite a arrêté la lecture YouTube ou le partage de l’audio système en cours',
  'setup.how_to_connect': 'Comment se connecter',
  'setup.set_role': 'Définir le rôle de cet appareil',
  'setup.what_sound': 'Quel son cet appareil doit-il diffuser ?',
  'setup.change_later': 'Vous pouvez ajuster cela à tout moment dans les Réglages.',
  'setup.welcome_title': 'Bienvenue',
  'setup.join_session_subtitle': 'Vous allez rejoindre le salon {{code}}.',
  'setup.select_role': 'Veuillez sélectionner un rôle',
  'setup.select_role_alt': 'Veuillez sélectionner un rôle',
  'setup.greeting': 'Bonjour !',
  'setup.hello_select_role': 'Créez un salon ou rejoignez-en un.',
  'setup.enter_code': 'Saisir le code d’invitation à 6 chiffres',
  'setup.enter_host_code': 'Saisissez le code d’invitation',
  'setup.enter_host_code_alt': 'Scannez le code QR ou saisissez le code.',
  'setup.scan_qr': 'Scanner le code QR',
  'setup.camera_permission_denied':
    'L’accès à la caméra n’est pas autorisé\nAutorisez-le dans les réglages du navigateur ou saisissez le code',
  'setup.camera_not_found': 'Aucune caméra utilisable n’a été trouvée\nSaisissez le code',
  'setup.camera_unavailable': 'Impossible de démarrer la caméra\nSaisissez le code',
  'setup.camera_stream_stalled':
    'L’aperçu de la caméra ne s’est pas lancé\nOuvrez l’app dans le navigateur ou saisissez le code',
  'setup.connect_devices': 'Connectez vos autres appareils pour commencer.',
  'setup.enter_code_connect': 'Code d’invitation',
  'setup.last_step': 'C’est parti !',
  'setup.joining': 'Connexion…',
  'setup.six_digit_enter': 'Saisissez le code à 6 chiffres',

  // Help
  'help.need_help': 'Besoin d’aide ?',
  'help.install_app': 'Installer l’application web',
  'help.local_recommended': 'Réseau local recommandé',
  'help.connect_all_wifi': 'Les connexions sur le même réseau sont les plus fiables',
  'help.local_file': 'Choisir un fichier local',
  'help.load_local': 'Fichier local',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'En mode YouTube, les réglages de rôle et les effets audio ne sont pas disponibles.',
  'help.media_synced_detail':
    'Le média sélectionné est lu simultanément sur tous les appareils connectés.',
  'help.wifi_hotspot': 'Un partage de connexion peut aussi placer tout le monde sur le même réseau',

  // YouTube
  'youtube.enter_link': 'Saisir un lien YouTube',
  'youtube.enter_source': 'Lien YouTube ou recherche',
  'youtube.enter_link_prompt': 'Saisissez un lien YouTube ou une recherche',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Regarder YouTube ensemble',
  'youtube.ready': 'YouTube est prêt !\nAppuyez sur Lecture',
  'youtube.thumbnail': 'Miniature d’aperçu YouTube',
  'youtube.load_fail': 'Impossible de charger YouTube\nVérifiez votre connexion Internet',
  'youtube.video_unavailable': 'Vidéo indisponible, passage à la piste suivante',
  'youtube.device_unavailable': 'Cet appareil ne peut pas lire cette vidéo',
  'youtube.device_unavailable_next':
    'Cet appareil ne peut pas lire cette vidéo\nEssayez la piste suivante',
  'youtube.video_unplayable': 'Cette vidéo ne peut pas être lue',
  'youtube.load_timeout': 'Le chargement de YouTube a pris trop de temps\nVeuillez réessayer',
  'youtube.invalid_link': 'Lien YouTube invalide',
  'youtube.effects_disabled': 'Regarder YouTube ensemble\nLes effets audio avancés sont désactivés',
  'youtube.enter_link_placeholder': 'Saisir un lien de vidéo ou de playlist',
  'youtube.enter_source_toast': 'Saisissez un lien YouTube ou une recherche',
  'youtube.fetching_info': 'Chargement des informations de la vidéo…',
  'youtube.fetch_failed': 'Impossible de charger les informations de la vidéo',
  'youtube.link_refused':
    'Impossible d’ajouter ce lien\nIl est peut-être privé, supprimé ou non autorisé hors de YouTube',
  'youtube.playlist_too_long':
    'La playlist est trop longue\nVous pouvez ajouter jusqu’à 5 000 vidéos',
  'youtube.playlist_name_unknown': 'Nom de la playlist indisponible, mais vous pouvez l’ajouter',
  'youtube.playlist_refused_video_added':
    'Impossible de charger la playlist, seule cette vidéo est ajoutée',
  'youtube.enter_link_toast': 'Veuillez saisir un lien YouTube',
  'youtube.tap_to_play': 'APPUYER POUR LANCER LA LECTURE',
  'youtube.added_to_playlist': 'Ajouté à la playlist',
  'youtube.search_button': 'Rechercher',
  'youtube.search_prompt': 'Appuyez sur Entrée ou Rechercher pour trouver des vidéos',
  'youtube.search_prompt_long':
    'Appuyez sur Entrée ou Rechercher pour lancer la recherche avec les 120 premiers caractères',
  'youtube.searching': 'Recherche sur YouTube…',
  'youtube.search_no_results': 'Aucune vidéo trouvée',
  'youtube.search_failed': 'Impossible de rechercher sur YouTube\nRéessayez dans un instant',
  'youtube.search_limited':
    'La recherche est indisponible pour le moment\nCollez un lien YouTube pour l’ajouter',
  'youtube.search_selected': 'La vidéo sélectionnée est prête à être ajoutée',
  'youtube.search_results': 'Résultats de recherche YouTube',
  'youtube.live_sync_warning': 'Les directs sont difficiles à synchroniser précisément',

  // Network
  'network.disconnected': 'Déconnecté',
  'network.cant_join': 'Salon introuvable.\nVérifiez votre réseau.',
  'network.session_full': 'Le salon est complet',
  'network.session_full_detail':
    'Ce salon compte déjà le maximum de 100 appareils connectés, hôte compris.',
  'network.op_granted': 'Droits d’administrateur accordés',
  'network.op_revoked': 'Droits d’administrateur retirés',
  'network.op_ended_by_login': 'Après la connexion, {{name}} n’a plus les droits d’administrateur',

  // Transfer
  'transfer.demo_loading': 'Chargement de la piste de démo depuis le serveur…',
  'transfer.demo_loaded': 'Piste de démo prête',
  'transfer.demo_load_fail': 'Échec du chargement de la visite\nRéessayez dans un instant',
  'transfer.demo_loading_short': 'Chargement de la piste de démo…',
  'transfer.file_requesting': 'Demande du fichier…',
  'transfer.file_sending': 'Envoi du fichier…',
  'transfer.file_wait': 'En attente du fichier…\nVeuillez patienter',
  'share.remote.uploading': 'Envoi du fichier…',
  'share.remote.upload_ready': 'Partage à distance prêt',
  'share.remote.waiting': 'En attente du fichier partagé à distance…',
  'share.remote.downloading': 'Téléchargement du fichier partagé à distance…',
  'share.remote.upload_failed': 'Échec du partage du fichier à distance : {{msg}}',
  'share.remote.retry_message':
    'Les participants distants n’entendent pas cette piste. Réessayer ?',
  'share.remote.timeout': 'Délai du partage de fichier à distance dépassé',
  'share.remote.too_large': 'Fichier trop volumineux (200 Mo max)',
  'share.remote.network_error': 'Erreur réseau pendant le partage à distance',
  'share.remote.download_network_error':
    'Erreur réseau pendant le téléchargement du fichier\nRejoignez de nouveau le salon pour réessayer',
  'share.remote.rate_limited':
    'Trop d’envois pour le partage à distance\nVeuillez réessayer dans un instant',
  'share.remote.upload_limited':
    'Limite d’envoi de fichiers atteinte\nAttendez une heure au maximum, puis réessayez',
  'share.remote.quota_reached':
    'Limite de stockage du partage à distance atteinte\nAttendez une heure au maximum, puis réessayez',
  'share.remote.expired':
    'Le lien du fichier partagé à distance a expiré\nRejoignez de nouveau le salon pour réessayer',
  'share.remote.unavailable': 'Échec du partage à distance\nVeuillez réessayer dans un instant',
  'transfer.preload_fail':
    'Impossible de charger la piste\nLe transfert du fichier va être relancé',
  'transfer.download_finishing': 'Finalisation du téléchargement…',
  'transfer.preparing_next': 'Préparation de la piste suivante…',
  'transfer.preparation_delayed': 'Préparation retardée…\nLe fichier est redemandé à l’hôte',
  'transfer.receiving': 'Réception…',
  'transfer.check_conn_type': 'Vérification de la connexion…',
  'transfer.preload_pending': 'Préchargement en attente : {{name}}',
  'transfer.preparing_name': 'Préparation : {{name}}',
  'transfer.recovery_failed':
    'Échec du téléchargement du fichier\nRejoignez de nouveau le salon pour réessayer',
  'transfer.source_unreadable':
    'Impossible de lire le fichier à envoyer aux participants\nAjoutez de nouveau la piste',

  // System Audio Sharing
  'system_audio.button': 'Audio système',
  'system_audio.button_preparing': 'Préparation du partage…',
  'system_audio.host_tab_only_tip': 'Uniquement depuis l’onglet qui a ouvert le salon',
  'system_audio.sharing': 'Partage de l’audio système',
  'system_audio.receiving': 'Réception de l’audio système',
  'system_audio.owner_active': '{{name}} partage l’audio système',
  'system_audio.host_active': 'L’hôte partage l’audio système',
  'system_audio.owner_preparing': '{{name}} se prépare à partager l’audio système',
  'system_audio.pro_preparing': 'Préparation du partage de l’audio système',
  'system_audio.pro_releasing':
    'Votre dernier partage est encore en cours d’arrêt\nRéessayez dans un instant',
  'system_audio.pro_publish_failed': 'Impossible de démarrer le partage de l’audio système',
  'system_audio.connection_unstable':
    'La connexion audio système de {{name}} est instable\nTentative de rétablissement',
  'system_audio.capture_denied': 'Le partage audio a été annulé',
  'system_audio.no_audio_track':
    'L’audio n’était pas activé dans la fenêtre de partage\nActivez-le puis réessayez',
  'system_audio.no_audio_window':
    'Impossible de récupérer l’audio de cette fenêtre\nChoisissez un onglet du navigateur ou l’écran entier',
  'system_audio.stop': 'Arrêter le partage',
  'system_audio.stop_compact': 'Arrêter',
  'system_audio.started':
    'L’audio système peut présenter une légère latence\nBaissez au maximum le volume de cet ordinateur',
  'system_audio.stopped': 'Partage de l’audio système terminé\nReprise de la playlist',
  'system_audio.ended': 'Partage de l’audio système terminé',
  'system_audio.host_channel_locked':
    'Impossible de changer de rôle pendant le partage de l’audio système',
  'system_audio.effects_guest_only':
    'Audio système actif\nLes effets s’appliquent uniquement aux appareils des participants',
  'system_audio.volume_guest_only':
    'Audio système actif\nLe volume de l’application s’applique uniquement aux appareils des participants',
  'system_audio.desktop_only':
    'Disponible uniquement sur ordinateur avec un navigateur basé sur Chromium (Chrome, Edge, etc.)',
  'system_audio.desktop_only_tip':
    'Disponible uniquement sur ordinateur avec un navigateur basé sur Chromium',
  'system_audio.receive_failed':
    'Impossible de recevoir l’audio système\nDemandez à l’hôte de relancer le partage',
  'system_audio.listener_unreached':
    'Certains appareils ne reçoivent pas l’audio système\nArrêtez le partage, puis relancez-le',
  'system_audio.remote_receive_limit':
    'La réception de l’audio système s’est arrêtée après 2 heures\nRejoignez de nouveau le salon pour continuer',
  'system_audio.device_limit':
    'L’audio système accepte jusqu’à {{count}} appareils\nCet appareil est inclus',
  'system_audio.device_limit_stopped':
    'Partage de l’audio système arrêté\nPlus de {{count}} appareils sont connectés',
  'system_audio.duration_limit_stopped': 'Le partage a pris fin automatiquement\naprès 2 heures',
  'system_audio.duration_limit_soon': 'Le partage prendra fin automatiquement\ndans 5 minutes',
  'system_audio.connection_lost_stopped':
    'Connexion perdue, le partage de l’audio système est terminé\nRelancez le partage pour continuer',
  'system_audio.owner_only_stopped':
    'Partage de l’audio système terminé\nSeul le propriétaire du salon peut le partager',

  // Toast
  'toast.screensaver_youtube':
    'L’économiseur d’écran est indisponible pendant la lecture sur YouTube',
  'toast.device_disconnected': 'Déconnexion : {{name}}',
  'toast.devices_disconnected': '{{count}} appareils déconnectés',
  'toast.device_conn_error': 'Erreur de connexion : {{name}}',
  'toast.device_kicked': 'Expulsion : {{name}}',
  'toast.physical_device_kicked': '{{name}} a été expulsé',
  'toast.already_left_room': '{{name}} a déjà quitté le salon',
  'toast.administrator_already_revoked': 'Les droits d’administrateur ont déjà été retirés',
  'toast.remote_decode_device_wait':
    'Un appareil n’a pas pu lire cette piste\nLa lecture continue pour les autres',
  'toast.added_tracks': '{{count}} pistes ajoutées',
  'toast.tracks_left_out_full': 'Non ajoutées car la playlist est pleine : {{count}}',
  'toast.deleted_tracks': '{{count}} pistes supprimées',
  'toast.copied_tracks': '{{count}} pistes copiées',
  'toast.moved_tracks': '{{count}} pistes déplacées',
  'toast.preparing': 'Préparation : {{name}}',
  'toast.file_save_error': 'Erreur d’enregistrement du fichier : {{name}}',
  'toast.preparing_next': 'Préparation de la piste suivante… ({{name}})',
  'toast.file_read_error': 'Erreur de lecture du fichier : {{name}}',
  'toast.host_ended_connection': 'L’hôte a mis fin à la connexion',
  'toast.host_background_blocked':
    'L’appareil de l’hôte est en arrière-plan\nRéessayez quand l’hôte aura rouvert l’application',
  'toast.host_demo_blocked': 'L’hôte présente la visite\nRéessayez une fois qu’elle est terminée',
  'toast.host_unresponsive_chat':
    'Impossible d’envoyer le message\nL’appareil de l’hôte ne répond pas',
  'toast.host_unresponsive_blocked':
    'Impossible d’envoyer la demande\nL’appareil de l’hôte ne répond pas',
  'toast.host_audio_stopped':
    'Le son est interrompu sur l’appareil de l’hôte\nLa lecture démarrera quand l’hôte aura rétabli le son',
  'toast.offline_chat': 'Impossible d’envoyer le message\nVérifiez votre connexion Internet',
  'toast.offline_blocked': 'Impossible d’envoyer la demande\nVérifiez votre connexion Internet',
  'toast.announcement_available': 'Nouvelle annonce\nConsultez le chat',
  'toast.copy_failed': 'Impossible de copier',
  'toast.email_copied': 'Adresse e-mail copiée !',
  'toast.settings_sync_enabled': 'La synchronisation des réglages est activée',
  'toast.settings_sync_admin_required':
    'La synchronisation des réglages est activée\nSur cet appareil : désactivez-la dans Réglages',
  'toast.language_load_failed':
    'Impossible de charger la langue\nVérifiez votre connexion Internet',
  'toast.virtual_bass_on': 'Les graves virtuels sont activés',
  'toast.virtual_bass_off': 'Les graves virtuels sont désactivés',
  'toast.virtual_treble_on': 'Les aigus virtuels sont activés',
  'toast.virtual_treble_off': 'Les aigus virtuels sont désactivés',
  'toast.virtual_surround_on': 'Le surround virtuel est activé',
  'toast.virtual_surround_off': 'Le surround virtuel est désactivé',
  'toast.virtual_effects_off': 'Tous les effets virtuels sont désactivés',
  'toast.media_management_required': 'L’autorisation de gérer les médias est requise',
  'toast.playback_control_required': 'L’autorisation de contrôler la lecture est requise',
  'toast.member_management_required': 'L’autorisation d’expulser des membres est requise',
  'toast.chat_notice_required': 'L’autorisation de publier des annonces dans le chat est requise',
  'toast.room_owner_required': 'Seul le propriétaire du salon peut modifier ceci',
  'toast.media_management_checking':
    'Vérification de l’autorisation de gérer les médias\nRéessayez dans un instant',
  'toast.playback_control_checking':
    'Vérification de l’autorisation de contrôler la lecture\nRéessayez dans un instant',
  'toast.member_management_checking':
    'Vérification de l’autorisation d’expulser des membres\nRéessayez dans un instant',
  'toast.chat_notice_checking':
    'Vérification de l’autorisation de publier des annonces dans le chat\nRéessayez dans un instant',
  'toast.admin_permission_checking':
    'Vérification des droits d’administrateur\nRéessayez dans un instant',
  'toast.room_owner_checking':
    'Vérification des droits du propriétaire du salon\nRéessayez dans un instant',
  'toast.host_checking': 'Vérification des droits de l’hôte\nRéessayez dans un instant',
  'toast.system_audio_owner_required':
    'Seul l’hôte peut partager l’audio système\nUtilisez l’onglet qui a ouvert le salon',
  'toast.host_setting_required': 'Seul l’hôte peut modifier ce réglage',
  'toast.no_tracks': 'Aucune piste à lire',
  'toast.add_media_to_play': 'Veuillez ajouter des médias',
  'toast.no_invite_code': 'Aucun code d’invitation pour l’instant',
  'toast.cant_select_file': 'Impossible de sélectionner un fichier',
  'toast.unsupported_files_excluded': 'Fichiers non pris en charge ignorés : {{count}}',
  'toast.oversized_files_excluded': 'Fichiers de plus de 200 Mo ignorés : {{count}}',
  'toast.no_supported_audio_files':
    'Aucun fichier audio compatible à ajouter\nSélectionnez par exemple un fichier mp3, m4a ou wav',
  'toast.folders_not_added':
    'Impossible d’ajouter des dossiers\nSélectionnez les fichiers du dossier',
  'toast.sync_reset': 'Synchronisation manuelle réinitialisée à 0',
  'toast.stop_sent': 'Demande d’arrêt envoyée',
  'toast.hprecision_sync': 'Préparation de l’audio…',
  'toast.file_ready': 'Votre fichier est prêt !\nAppuyez sur Lecture',
  'toast.file_ready_too_large_for_some':
    'Votre fichier est prêt !\nCertains participants ne peuvent pas le recevoir, car il dépasse 200 Mo',
  'toast.many_local_participants':
    'Plus de 8 appareils de participants sont sur le même réseau\nÀ partir du prochain fichier, la réception peut prendre plus de temps',
  'toast.sync_not_in_system_audio':
    'Synchronisation indisponible pendant le partage de l’audio système',
  'toast.sync_not_ready': 'Pas encore prêt\nRéessayez dans un instant',
  'toast.sync_no_media': 'Aucun média à synchroniser\nSélectionnez d’abord un média à lire',
  'toast.track_unplayable_here':
    'Cet appareil ne peut pas lire la piste en cours\nRejoignez de nouveau le salon pour réessayer',
  'toast.host_ad': 'L’hôte semble regarder une publicité',
  'toast.yt_sync_start': 'Synchronisation…',
  'toast.yt_rendezvous_start': 'Alignement sur l’hôte…',
  'toast.yt_rendezvous_done': 'Synchronisation terminée',
  'toast.yt_rendezvous_host_paused': 'L’hôte est en pause ; seule la position a été alignée',
  'toast.yt_rendezvous_no_data':
    'Aucune donnée de lecture de l’hôte pour le moment\nRéessayez dans un instant',
  'toast.yt_rendezvous_timeout': 'Échec de la synchronisation\nRéessayez dans un instant',
  'toast.yt_manual_sync_prompt':
    'La synchronisation automatique vient d’être tentée\nSi le décalage persiste, ajustez la valeur maintenant',
  'toast.playlist_ended': 'La lecture du dernier média est terminée',
  'toast.connection_closing': 'Connexion perdue : le réglage n’a pas été synchronisé',
  'toast.host_changed_setting': 'Le volume ou les effets audio du salon ont changé',
  'toast.session_mismatch': 'Le transfert du fichier va être relancé',

  // Error
  'error.https_required': 'HTTPS requis : cette fonctionnalité nécessite une connexion sécurisée',
  'error.browser_update': 'Veuillez mettre à jour votre navigateur vers une version récente.',
  'error.load_failed': 'Échec du chargement : {{msg}}',
  'error.track_unplayable': 'Impossible de lire cette piste',
  'error.long_file_format':
    'Cet appareil ne peut pas lire les fichiers longs dans ce format\nLes fichiers MP3, FLAC, WAV et AAC peuvent être lus',
  'error.audio_decode_fail': 'La piste n’a pas pu être lue',
  'error.all_tracks_failed': 'Aucune piste lisible dans la playlist',
  'error.audio_engine_prepare': 'Impossible de préparer le moteur audio',
  'error.session_create_fail': 'Impossible de créer le salon',
  'error.network_generic': 'Une erreur réseau est survenue',
  'error.session_handshake_failed':
    'La connexion au salon n’a pas pu être établie. Actualisez les deux appareils et réessayez.',
  'error.host_unreachable':
    'Impossible de se connecter à l’appareil de l’hôte\nEssayez un autre réseau ou demandez à l’hôte d’ouvrir l’application',
  'error.host_disconnected': 'Déconnecté de l’hôte',
  'error.host_conn_error': 'Une erreur est survenue lors de la connexion à l’hôte',
  'error.connect_failed': 'Échec de la connexion',
  'error.peer_not_ready': 'La connexion entre les appareils n’est pas encore prête',
  'error.network_init_failed': 'Échec de l’initialisation réseau',
  'error.no_host_id': 'Aucun identifiant d’hôte trouvé',
  'error.peer_unavailable': 'Salon introuvable\nVérifiez de nouveau le code',
  'error.host_left':
    'L’hôte semble avoir quitté le salon\nSi l’hôte ouvre un nouveau salon, rejoignez-le avec le nouveau code',
  'error.host_away': 'L’hôte n’est pas connecté pour le moment\nRéessayez dans un instant',
  'error.network_issue': 'Il y a un problème réseau\nVérifiez votre connexion Internet',
  'error.signal_server_fail':
    'Impossible de joindre le serveur du salon\nRéessayez dans un instant',
  'error.service_maintenance': 'Le service est en maintenance\nRéessayez dans un instant',
  'error.server_disconnected': 'Déconnecté du serveur',
  'error.session_id_unavailable': 'L’identifiant du salon est indisponible\nVeuillez réessayer',
  'error.webrtc_failed':
    'Impossible de connecter les appareils\nEssayez un autre réseau ou navigateur',
  'error.browser_unsupported':
    'Ce navigateur ne prend pas en charge les connexions en temps réel\nEssayez la dernière version de Chrome ou Safari',
  'error.ssl_required': 'Une connexion sécurisée (HTTPS) est requise',
  'error.room_password_required': 'Ce salon nécessite un mot de passe.',
  'error.room_password_invalid': 'Le mot de passe du salon ne correspond pas.',

  // Dialog
  'dialog.large_room_file.title': 'Partage de fichiers dans un grand salon',
  'dialog.large_room_file.message':
    'Plus de 8 appareils de participants sont sur le même réseau, donc les fichiers passent par un serveur Internet. L’envoi peut prendre plus de temps.\n\nContinuer ?',
  'dialog.continue': 'Continuer',
  'dialog.file_drop.title': 'Ajouter des fichiers locaux',
  'dialog.file_drop.message': 'Ajouter {{count}} fichiers ?',
  'dialog.file_drop.unsupported_notice':
    '{{count}} fichiers non pris en charge ne seront pas ajoutés.',
  'dialog.file_drop.folder_notice': 'Les dossiers ne seront pas ajoutés.',
  'dialog.return_home_title': 'Quitter le salon',
  'dialog.return_home_msg': 'Revenir à l’écran de départ ?',
  'dialog.return_home_detail': 'Vous serez déconnecté du salon actuel.',
  'dialog.return_home_host_detail':
    'Si vous partez, le salon sera fermé et tout le monde sera déconnecté.',
  'dialog.return_home_uploads': 'L’envoi de {{count}} pistes sera annulé.',
  'dialog.leaving_session': 'Sortie du salon…',
  'dialog.refreshing_session': 'Actualisation du salon…',
  'dialog.background_resume_title': 'L’application est brièvement passée en arrière-plan',
  'dialog.audio_recovery_title': 'Le son s’est interrompu de façon inattendue',
  'dialog.audio_recovery_message':
    'Cet appareil n’émet aucun son. Appuyez sur le bouton ci-dessous pour rétablir le son. La connexion au salon restera active.',
  'dialog.audio_recovery_action': 'Activer le son',
  'dialog.background_resume_message':
    'Si la synchronisation est décalée ou si aucun son n’est diffusé, fermez complètement l’application puis rouvrez-la.',
  'dialog.background_resume_host_message':
    'Si la synchronisation est décalée ou si aucun son n’est diffusé, mettez en pause puis relancez la lecture.\nSi vous fermez l’application, le salon sera fermé et tout le monde sera déconnecté.',
  'dialog.background_resume_sync_fallback_message':
    'Si la synchronisation est décalée ou si aucun son n’est diffusé, fermez complètement l’application puis rouvrez-la.',
  'dialog.got_it': 'Compris',
  'dialog.continue_using': 'Continuer',
  'dialog.leave_session': 'Quitter',
  'dialog.host_unresponsive_title': 'Aucune réponse de l’appareil de l’hôte',
  'dialog.host_unresponsive_message':
    'Vérifiez que MUSIXQUARE est ouvert sur l’appareil de l’hôte.\nVous pouvez continuer à attendre ou quitter le salon.',
  'dialog.offline_message':
    'Vérifiez votre connexion Internet.\nVous pouvez continuer à attendre ou quitter le salon.',
  'dialog.keep_waiting': 'Continuer à attendre',
  'dialog.keep_open_title': 'Gardez l’application ouverte',
  'dialog.keep_open_message':
    'Si vous changez d’application ou si l’écran s’éteint, les pistes YouTube risquent de s’arrêter ou de se désynchroniser.\nSi l’appareil de l’hôte passe en arrière-plan, tout le salon peut s’arrêter.',
  'dialog.keep_open_message_pro':
    'Si vous changez d’application ou si l’écran s’éteint, les pistes YouTube risquent de s’arrêter ou de se désynchroniser.',
  'dialog.sw_update_title': 'Mise à jour',
  'dialog.sw_update_msg': 'Une nouvelle version est prête\nActualisez pour mettre à jour',
  'dialog.sw_update_apply': 'Appliquer',
  'dialog.sw_update_apply_msg': 'Une nouvelle version est prête.\nL’appliquer recharge la page.',
  'dialog.sw_update_room_host_msg':
    'Une nouvelle version est prête.\nPour l’appliquer, vous devez rouvrir le salon.',
  'dialog.sw_update_room_guest_msg':
    'Une nouvelle version est prête.\nPour l’appliquer, vous devez rejoindre à nouveau le salon.',
  'dialog.feature_refresh_title': 'Actualisation nécessaire',
  'dialog.feature_refresh_msg':
    'MUSIXQUARE a été mis à jour.\nActualisez la page pour continuer à l’utiliser normalement.',
  'dialog.feature_refresh_offline_msg':
    'Il y a un problème réseau.\nVérifiez votre connexion Internet.',
  'dialog.feature_refresh_room_host_note':
    'Si vous actualisez la page, vous devrez rouvrir le salon.',
  'dialog.feature_refresh_room_guest_note':
    'Si vous actualisez la page, vous devrez rejoindre à nouveau le salon.',
  'dialog.reconnect_ask': 'Voulez-vous vous reconnecter ?',
  'dialog.host_lost_msg': 'L’hôte a quitté le salon ou la connexion Internet a été coupée.',
  'dialog.last_message_unconfirmed': 'Votre dernier message n’a peut-être pas été remis',
  'dialog.reconnect': 'Se reconnecter',
  'dialog.go_back': 'Retour',
  'dialog.step_next': 'Suivant',
  'dialog.step_back': 'Précédent',
  'dialog.room_password_title': 'Saisir le mot de passe du salon',
  'dialog.room_password_msg': 'Un mot de passe est requis pour rejoindre ce salon.',
  'dialog.room_password_retry_msg': 'Ce mot de passe ne correspond pas',
  'dialog.room_password_timeout_msg':
    'La connexion a expiré. Saisissez de nouveau le mot de passe.',
  'dialog.room_password_placeholder': 'Mot de passe à 8 chiffres',
  'dialog.room_password_rate_limited':
    'Vous avez saisi un mot de passe incorrect trop de fois\nRéessayez dans {{count}} minutes',
  'dialog.room_password_rate_limited_later':
    'Vous avez saisi un mot de passe incorrect trop de fois\nRéessayez dans quelques instants',
  'dialog.session_lost_msg':
    'L’application est passée en veille ou a perdu la connexion. Cet appareil a donc été déconnecté des autres. Redémarrez pour créer un nouveau salon.',
  'dialog.session_lost_guest_msg':
    'L’application est passée en veille ou a perdu la connexion. Cet appareil a donc été déconnecté des autres. Redémarrez pour rejoindre à nouveau ce salon.',
  'dialog.session_lost_btn': 'Redémarrer',

  // ─── PRO Rooms ──────────────────────────────────────────────
  'pro.activation_account_title': 'Choisir un compte pour ce salon PRO',
  'pro.activation_account_message': 'Enregistrer ce salon sur le compte « {{name}} » ?',
  'pro.activation_account_login_message':
    'Connectez-vous au compte sur lequel vous souhaitez enregistrer ce salon.',
  'pro.activation_account_continue': 'Enregistrer',
  'pro.activation_account_switch': 'Autre compte',
  'pro.activation_account_unavailable':
    'Impossible de vérifier votre compte. Réessayez dans un instant.',
  'pro.claim_retry_title': 'Réessayer avec le lien PRO ?',
  'pro.claim_retry_message':
    'La connexion a été interrompue. Le lien reste stocké en toute sécurité sur cet écran, vous pouvez donc réessayer.',
  'pro.claim_unavailable_title': 'Ce lien ne peut plus être utilisé',
  'pro.claim_login_title': 'Connectez-vous d’abord',
  'pro.claim_login_button': 'Se connecter',
  'pro.claim_login_message':
    'Connectez-vous avec le compte qui deviendra propriétaire de ce salon PRO et terminez la configuration du pseudo. Le lien reste uniquement dans la mémoire de cet onglet.',
  'pro.claim_popup_blocked_message':
    'Le navigateur a bloqué la fenêtre de connexion. Autorisez les fenêtres contextuelles pour MUSIXQUARE, puis réessayez.',
  'pro.claim_existing_account_title': 'Connectez-vous avec le compte lié',
  'pro.claim_existing_account_message':
    'Ce lien est associé à un compte MUSIXQUARE qui possède déjà un pseudo. Choisissez le compte Google indiqué pour ce lien.',
  'pro.claim_choose_account_button': 'Autre compte',
  'pro.claim_account_capacity_title': 'Ce compte ne peut pas associer un autre salon',
  'pro.claim_account_capacity_message':
    'Un compte ne peut être associé qu’à un seul salon PRO. Ouvrez à nouveau ce lien avec un autre compte qui n’a pas de salon PRO.',
  'pro.claim_account_capacity_contact_message':
    'Un compte ne peut être associé qu’à un seul salon PRO. Si vous avez besoin d’aide, écrivez à contact@musixquare.com.',
  'pro.claim_failed_title': 'Impossible de terminer la demande',
  'pro.claim_failed_message':
    'Par sécurité, ce lien n’a pas été réutilisé. Si vous avez besoin d’un nouveau lien, écrivez à contact@musixquare.com.',
  'pro.new_link_message':
    'Le lien a expiré ou a déjà été utilisé. Si vous avez besoin d’un nouveau lien, écrivez à contact@musixquare.com.',
  'pro.not_ready_title': 'Ce salon PRO n’est pas encore prêt',
  'pro.not_ready_message': 'Le propriétaire du salon doit d’abord l’activer.',
  'pro.suspended_title': 'Ce salon PRO est indisponible',
  'pro.suspended_message':
    'Contactez le propriétaire du salon. Si le salon est à vous, écrivez à contact@musixquare.com.',
  'pro.suspended_link_message':
    'Ce lien ne peut plus être utilisé. Si vous avez besoin d’un nouveau lien, écrivez à contact@musixquare.com.',
  'pro.loading': 'Chargement du salon PRO…',
  'pro.reconnecting': 'Reconnexion…',
  'pro.connecting_server': 'Connexion au serveur…',
  'pro.pin_title': 'Mot de passe du salon',
  'pro.pin_message': 'Saisissez le mot de passe à 8 chiffres de ce salon PRO.',
  'pro.pin_retry_message': 'Mot de passe incorrect',
  'pro.pin_owner_login': 'Se connecter en tant que propriétaire',
  'pro.pin_owner_login_other_account': 'Ce compte ne peut pas entrer sans le mot de passe',
  'pro.pin_change_title': 'Modifier le mot de passe du salon',
  'pro.pin_change_message': 'Définissez un nouveau mot de passe à 8 chiffres.',
  'pro.pin_changed': 'Mot de passe du salon modifié',
  'pro.pin_enable_title': 'Définir le mot de passe du salon',
  'pro.pin_enabled': 'Mot de passe du salon défini',
  'pro.pin_members_title': 'Que faire des participants actuels ?',
  'pro.pin_members_keep': 'Garder tout le monde',
  'pro.pin_members_keep_detail':
    'Seuls les appareils qui reviennent dans le salon ou le rejoignent pour la première fois devront saisir le mot de passe.',
  'pro.pin_members_reenter': 'Tout le monde revient',
  'pro.pin_members_reenter_detail':
    'Tout le monde devra rejoindre de nouveau le salon, y compris vos autres appareils. Recommandé pour retirer d’un coup les personnes que vous ne connaissez pas.',
  'pro.pin_enabled_removed_title': 'Mot de passe du salon défini',
  'pro.pin_enabled_removed_message':
    'Le propriétaire du salon a défini un mot de passe. Saisissez-le pour rejoindre de nouveau le salon.',
  'pro.pin_changed_removed_title': 'Mot de passe du salon modifié',
  'pro.pin_changed_removed_message':
    'Le propriétaire du salon a modifié le mot de passe. Saisissez le nouveau mot de passe pour rejoindre de nouveau le salon.',
  'pro.pin_owner_removed_message':
    'Un nouveau mot de passe du salon a été défini depuis un autre de vos appareils. Cet appareil a donc aussi quitté le salon. En tant que propriétaire du salon, vous pouvez le rejoindre de nouveau sans mot de passe.',
  'pro.removed_title': 'Expulsé du salon',
  'pro.removed_message':
    'Le propriétaire du salon ou un administrateur vous a expulsé de ce salon.',
  'pro.device_removed_message':
    'Un autre appareil connecté à votre compte a déconnecté cet appareil du salon.',
  'pro.owner_only': 'Seul le propriétaire du salon peut le faire',
  'pro.transfer_done_title': 'Vous êtes maintenant propriétaire de ce salon',
  'pro.transfer_done_message':
    'Le mot de passe du salon est désactivé : toute personne ayant le code d’invitation peut entrer. Si besoin, définissez un mot de passe du salon dans l’onglet Connexion.',
  'pro.connect_failed': 'Connexion au salon PRO impossible',
  'pro.maintenance_notice': 'Le service est en maintenance',
  'pro.track_load_failed': 'Impossible de charger la piste',
  'pro.room_full': 'Ce salon PRO est complet',
  'pro.room_full_detail':
    'Il accueille jusqu’à 100 appareils, propriétaire compris\nUne place est toujours réservée au propriétaire',
  'pro.join_rate_limited':
    'Trop de tentatives pour rejoindre le salon\nRéessayez dans {{count}} minutes',
  'pro.join_rate_limited_later':
    'Trop de tentatives pour rejoindre le salon\nRéessayez dans quelques instants',
  'pro.active_tab_title': 'Une connexion précédente est toujours active',
  'pro.active_tab_message':
    'Continuer ici mettra fin à la connexion précédente. Les envois et le partage de l’audio système en cours là-bas prendront fin aussi.',
  'pro.active_tab_replaced': 'Ce salon PRO est déjà ouvert dans un autre onglet',
  'pro.use_this_tab': 'Continuer ici',
  'pro.upload.retry_unavailable': 'L’envoi ne peut plus être terminé. Lancez un nouvel envoi.',
  'pro.upload.failed_retryable': 'L’envoi n’a pas pu être terminé. Réessayez.',
  'pro.upload.maintenance': 'Le service est en maintenance. Réessayez dans quelques instants.',
  'pro.upload.empty_file': 'Impossible d’envoyer un fichier vide.',
  'pro.upload.file_too_large': 'La limite de 200 Mo par fichier est dépassée.',
  'pro.upload.quota_exceeded':
    'Ce salon PRO n’a pas assez d’espace. Supprimez quelques pistes, puis réessayez.',
  'pro.upload.playlist_full': 'La playlist est pleine. Supprimez quelques pistes, puis réessayez.',
  'pro.upload.room_capacity':
    'Ce salon PRO ne peut plus accueillir d’autres pistes. Supprimez quelques pistes, puis réessayez.',
  'pro.upload.room_state_limit':
    'Ce salon PRO ne peut pas accepter d’autres modifications pour le moment. Réessayez dans quelques instants.',
  'pro.upload.pending_limit':
    'Ce salon PRO compte trop d’envois inachevés. Réessayez dans quelques instants.',
  'pro.upload.playlist_switched':
    'Une autre playlist est devenue active avant la fin de l’envoi. Lancez un nouvel envoi.',
  'pro.upload.permission_required': 'L’autorisation de gérer les médias est requise.',
  'pro.upload.confirming': 'Finalisation de l’envoi {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Envoi des pistes {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Certaines pistes n’ont pas pu être envoyées',
  'pro.upload.all_failed_title': 'L’envoi a échoué',
  'pro.upload.batch_failed_message':
    'Nous n’avons pas pu envoyer {{failed}} des {{total}} pistes sélectionnées.',
  'pro.upload.cancel_file': 'Annuler l’envoi de {{name}}',
  'pro.upload.confirming_file': 'Finalisation de l’envoi de {{name}}',
  'pro.downloading': 'Chargement du fichier…',
  'pro.playlist_changing': 'Mise à jour de la playlist…',
  'pro.quota_exceeded': 'Ce salon PRO a atteint sa limite de stockage de 1 Go',
  'pro.file_too_large': 'Ce fichier dépasse la limite de 200 Mo par fichier',
  'pro.room_state_limit':
    'Ce salon PRO ne peut pas accepter d’autres modifications pour le moment\nRéessayez dans quelques instants',

  // Chat
  'chat.title': 'Chat',
  'chat.open': 'Ouvrir le chat',
  'chat.open_unread': 'Ouvrir le chat, messages non lus : {{count}}',
  'chat.placeholder': 'Message ou / pour les commandes…',
  'chat.input_label': 'Message du chat',
  'chat.send': 'Envoyer le message',
  'chat.start': 'Envoyez un message !',
  'chat.muted_placeholder': 'Vous ne pouvez pas écrire dans le chat',
  'chat.cmd_frozen': 'Le chat a été verrouillé',
  'chat.cmd_unfrozen': 'Le chat a été déverrouillé',
  'chat.cmd_frozen_blocked': 'Le chat est actuellement verrouillé',
  'chat.cmd_muted': '{{name}} ne peut plus écrire dans le chat',
  'chat.cmd_unmuted': '{{name}} peut de nouveau écrire dans le chat',
  'chat.cmd_clear': 'L’historique du chat a été effacé',
  'chat.cmd_filter_on': 'Filtre des propos grossiers activé',
  'chat.cmd_filter_off': 'Filtre des propos grossiers désactivé',
  'chat.cmd_slowmode_on': 'Mode lent : {{sec}} secondes entre les messages',
  'chat.cmd_slowmode_off': 'Mode lent désactivé',
  'chat.cmd_slowmode_wait': 'Attendez {{sec}} secondes avant d’envoyer',
  'chat.cmd_notice_prefix': 'Annonce',
  'chat.cmd_notice_off': 'L’annonce a été retirée pour tout le monde',
  'chat.notice_close_title': 'Fermer l’annonce',
  'chat.notice_close_message':
    'Si vous la retirez pour tout le monde, l’annonce disparaîtra aussi de l’écran des autres.',
  'chat.notice_close_here': 'Sur mon écran seulement',
  'chat.notice_close_everyone': 'Retirer pour tout le monde',
  'chat.system_sender': 'SYSTÈME',
  'chat.bot_unavailable': 'Le BOT est disponible uniquement dans les salons PRO',
  'chat.bot_processing': 'Le BOT traite la demande…',
  'chat.bot_busy': 'Renvoyez-la une fois la demande en cours terminée',
  'chat.bot_completed': 'Demande traitée par le BOT',
  'chat.bot_failed': 'Le BOT n’a pas pu traiter la demande',
  'chat.bot_no_results': 'Aucune piste correspondante. Indiquez le titre et l’artiste',
  'chat.bot_not_run':
    'Je n’ai pas exécuté cette action. Essayez par exemple "ajoute deux pistes de jazz" ou "joue la piste suivante"',
  'chat.bot_remove_by_number':
    'Pour supprimer seulement certaines pistes, indiquez leurs numéros, par exemple "remove track 3"',
  'chat.bot_clear_hint': 'Pour toutes les supprimer, écrivez "clear the playlist"',
  'chat.bot_track_missing': 'Aucune piste ne porte ce numéro dans la playlist',
  'chat.bot_playlist_missing': 'Cette playlist n’est pas disponible',
  'chat.bot_cleared': 'Playlist vidée. Pistes supprimées : {{count}}',
  'chat.bot_list_empty': 'La playlist est déjà vide',
  'chat.bot_playing': 'Je lance la lecture',
  'chat.bot_playing_track': 'Lecture de la piste {{number}}',
  'chat.bot_paused': 'Lecture en pause',
  'chat.bot_next': 'Passage à la piste suivante',
  'chat.bot_added_tracks': 'Pistes ajoutées par le BOT : {{count}}',
  'chat.bot_added_and_playing': 'Pistes ajoutées par le BOT : {{count}}. Lecture lancée',
  'chat.bot_rate_limited': 'Limite de demandes au BOT atteinte. Réessayez dans {{duration}}',
  'chat.decode_skip_system_message': 'Impossible de lire cette piste, passage à la piste suivante.',
  'chat.large_track_playback_system_message':
    'Cette piste est très volumineuse. Des ralentissements peuvent donc survenir pendant son utilisation.',
  'chat.large_local_track_system_message':
    'Cette piste est très volumineuse et risque de ne pas être lue sur certains appareils.',
  'chat.device_track_unavailable_system_message':
    'Cet appareil ne peut pas lire la piste en cours.',
  'chat.system_audio_started_system_message':
    'Le partage de l’audio système a démarré. Les autres appareils le diffusent avec une légère latence. Pour éviter les échos, baissez au maximum le volume de l’ordinateur qui partage.',
  'chat.system_audio_stopped_system_message':
    'Le partage de l’audio système est terminé. Remontez le volume de l’ordinateur qui partageait afin qu’il serve de nouveau d’enceinte.',
  'chat.remote_upload_limited_system_message':
    'Limite d’envoi de fichiers atteinte\nLes participants distants pourront écouter quand l’hôte aura attendu une heure au maximum et réessayé',
  'chat.remote_storage_quota_system_message':
    'La limite de partage distant est atteinte.\nLes participants distants pourront écouter quand l’hôte aura attendu une heure au maximum et réessayé.',
  'chat.remote_upload_failed_system_message':
    'Échec de l’envoi du fichier à distance\nLes participants distants pourront écouter si l’hôte relance la lecture',
  'chat.remote_file_too_large_system_message': 'Ce fichier dépasse 200 Mo et ne peut pas être reçu',
  'chat.host_background_system_message': 'L’hôte est en arrière-plan. Le salon peut être instable',
  'chat.host_unresponsive_system_message':
    'L’appareil de l’hôte ne répond pas. Le salon peut être instable',
  'chat.host_back_system_message': 'L’hôte est de retour',
  'chat.network_lost_system_message':
    'Cet appareil est hors ligne. Vérifiez votre connexion Internet',
  'chat.network_back_system_message': 'La connexion à l’hôte est rétablie',
  'chat.missed_while_disconnected':
    'Les messages envoyés pendant votre déconnexion ne peuvent pas être affichés',
  'chat.pinned_close': 'Masquer l’annonce',
  'chat.cmd_whisper_from': 'Message privé de {{name}}',
  'chat.cmd_whisper_to': 'Message privé envoyé à {{name}}',
  'chat.preview_whisper_from': 'Privé de {{name}}',
  'chat.preview_whisper_to': 'Privé à {{name}}',
  'chat.cmd_target_not_found': 'Participant introuvable : {{target}}',
  'chat.cmd_no_permission': 'Vous n’avez pas les droits nécessaires',
  'chat.not_applied':
    'Ce que vous venez d’envoyer n’est pas arrivé dans le salon\nRéessayez dans un instant',
  'chat.whisper_not_delivered':
    'L’autre personne est déconnectée, le message privé n’a donc pas été remis',
  'chat.cmd_self_refused': 'Vous ne pouvez pas utiliser cette commande sur vous-même',
  'chat.cmd_kick_protected': 'L’hôte et les administrateurs ne peuvent pas être expulsés',
  'chat.cmd_kick_protected_pro':
    'Le propriétaire du salon et les administrateurs ne peuvent pas être expulsés',
  'chat.cmd_nick_changed': 'Pseudo remplacé par {{name}}',
  'chat.cmd_already_op': '{{name}} dispose déjà des droits d’administrateur',
  'chat.cmd_not_op': '{{name}} ne dispose pas des droits d’administrateur',
  'chat.cmd_op_granted': '{{name}} dispose maintenant des droits d’administrateur',
  'chat.cmd_op_revoked': '{{name}} ne dispose plus des droits d’administrateur',
  'chat.cmd_op_pro':
    'Dans les salons PRO, le propriétaire du salon choisit les administrateurs dans l’onglet Connexion',
  'chat.cmd_help_title': 'Commandes disponibles',
  'chat.cmd_help_target_hint':
    '* Pour [participant], saisissez le numéro ou le pseudo affiché par /users (p. ex. #1)',
  'chat.cmd_unknown': 'Commande inconnue : /{{cmd}}',
  'chat.cmd_usage': 'Utilisation : {{usage}}',
  'chat.cmd_users_title': 'Participants connectés',
  'chat.cmd_users_me': 'moi',
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [demande]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 secondes]',
  'chat.cmd_u_w': '/w [participant] [message]',
  'chat.cmd_u_whisper': '/whisper [participant] [message]',
  'chat.cmd_u_notice': '/notice [message | off]',
  'chat.cmd_u_nick': '/nick [nouveau pseudo]',
  'chat.cmd_u_kick': '/kick [participant]',
  'chat.cmd_u_op': '/op [participant]',
  'chat.cmd_u_deop': '/deop [participant]',
  'chat.cmd_u_mute': '/mute [participant]',
  'chat.cmd_u_unmute': '/unmute [participant]',
  'chat.cmd_d_help': 'Liste des commandes',
  'chat.cmd_list_aria': 'Liste des commandes',
  'chat.cmd_d_users': 'Voir les participants connectés',
  'chat.cmd_d_bot': 'Demander à l’IA de gérer la playlist',
  'chat.cmd_d_clear': 'Effacer l’historique du chat pour tous',
  'chat.cmd_d_screensaver': 'Ouvrir l’économiseur d’écran',
  'chat.cmd_d_filter': 'Filtre des propos grossiers',
  'chat.cmd_d_freeze': 'Verrouiller le chat',
  'chat.cmd_d_slowmode': 'Mode lent (0\u00a0=\u00a0désactivé)',
  'chat.cmd_d_w': 'Message privé',
  'chat.cmd_d_notice': 'Annonce',
  'chat.cmd_d_nick': 'Modifier le pseudo (connexion requise)',
  'chat.cmd_d_kick': 'Expulser le participant',
  'chat.cmd_d_op': 'Accorder les droits d’administrateur',
  'chat.cmd_d_deop': 'Retirer les droits d’administrateur',
  'chat.cmd_d_mute': 'Restreindre le chat d’un participant',
  'chat.cmd_d_unmute': 'Rétablir le chat d’un participant',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Informations de débogage système',
  'chat.debug_copied':
    'Informations de débogage copiées\nEnvoyez-les au développeur si vous avez rencontré un problème',
  'chat.seek_to': 'Aller à {{time}}',
  'chat.seek_past_end': 'Cette piste dure moins de {{time}}',
  'chat.copied': 'Message copié',
  'chat.copy_hint': 'Appuyez sur Entrée pour copier ce message',
  'chat.peer_connected': '{{name}} a rejoint le salon',
  'chat.peers_connected': '{{count}} personnes ont rejoint le salon',
  'chat.tracks_added': '{{name}} a ajouté {{count}} pistes',
  'chat.track_added_named': '{{name}} a ajouté 1 piste : {{title}}',
  'chat.tracks_added_named': '{{name}} a ajouté {{count}} pistes, dont {{title}}',
  'chat.peer_disconnected': '{{name}} a quitté le salon',
  'chat.peer_renamed': '{{old}} a pris le pseudo {{name}}',
  'chat.peers_disconnected': '{{count}} personnes ont quitté le salon',
  'chat.participant_connection_unstable_recovering':
    'La connexion de {{name}} est instable. Tentative de rétablissement.',
  'chat.empty_html': 'Aucun message pour l’instant.<br>Envoyez le premier message !',
  'chat.msg_truncated': 'Message tronqué à {{max}} caractères',
  'chat.limit_remaining': 'Caractères restants : {{count}}',
  'chat.limit_reached': 'Longueur maximale du message atteinte',
  'chat.scroll_to_bottom': 'Aller au dernier message',
  'help.install_app_html':
    'Vous aimez MUSIXQUARE ? Vous pouvez l’installer comme une application.<ul class="help-list"><li><strong>iOS :</strong> Partager → Sur l’écran d’accueil</li><li><strong>Android :</strong> Menu → Installer l’application</li><li><strong>Windows / macOS (Chrome, Edge) :</strong> Icône d’installation dans la barre d’adresse</li><li><strong>macOS (Safari) :</strong> Partager → Ajouter au Dock</li></ul>',
  'help.local_recommended_html':
    'Le partage audio est plus stable sur le même réseau.<ul class="help-list"><li>Les participants distants peuvent utiliser les mêmes fonctionnalités, mais chaque fichier est limité à 200 Mo et le partage de l’audio système prend fin automatiquement après 2 heures.</li><li>Les participants distants se connectent par Internet ; le son peut donc arriver en retard ou ne pas arriver selon l’état du réseau.</li><li>Un VPN ou un réseau restreint peut rendre la connexion instable.</li></ul>',
  'setup.how_to_connect_html':
    'Saisissez le <strong>code à 6 chiffres</strong> de l’hôte pour vous connecter.<ul class="help-list"><li><strong>Hôte :</strong> « Créer un salon » → consulter le code</li><li><strong>Participant :</strong> « Rejoindre un salon » → saisir le code</li><li>Jusqu’à <strong>100 appareils, hôte compris</strong>, peuvent se connecter.</li></ul>',
  'player.play_speakers_html':
    'Chaque participant sélectionne un <strong>rôle</strong>.<ul class="help-list"><li><strong>Centre :</strong> son gauche et droit ensemble (par défaut)</li><li><strong>Gauche :</strong> son gauche uniquement</li><li><strong>Droite :</strong> son droit uniquement</li><li><strong>Graves :</strong> sons graves uniquement</li></ul>Vous pouvez changer de rôle à tout moment dans les <strong>Réglages</strong>.',
  'player.play_media_action_html':
    'L’hôte ou le propriétaire du salon, ainsi que les administrateurs ayant l’autorisation « Gérer les médias », peuvent choisir les médias.<ul class="help-list"><li><strong>Fichier local :</strong> choisissez des fichiers de musique sur votre appareil. Ils sont synchronisés avec précision.</li><li><strong>YouTube :</strong> choisissez une vidéo ou une playlist. Impossible de séparer le son gauche et droit ou d’utiliser les effets audio.</li><li><strong>Audio système :</strong> réservé à l’hôte ou au propriétaire du salon, dans un navigateur basé sur Chromium sur un ordinateur. Jusqu’à 4 appareils peuvent être connectés, y compris celui qui partage.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Code saisi mais connexion impossible :</strong> Vérifiez le code puis réessayez dans un instant. Les réseaux d’entreprise, d’école ou les VPN peuvent limiter la connexion.</li><li><strong>Connexion instable :</strong> Les participants locaux devraient rester plus près du routeur, et les participants distants utiliser une connexion Internet stable.</li><li><strong>Aucun son :</strong> Augmentez le volume de l’appareil et de l’application. Sur un iPhone, désactivez aussi le mode silencieux.</li><li><strong>Appareils désynchronisés :</strong> Appuyez sur « Synchro ». Si un appareil est encore en retard ou en avance, ajustez sa valeur dans la fenêtre qui s’ouvre.</li><li><strong>Autres problèmes :</strong> Vérifiez l’état du réseau et redémarrez l’application sur tous les appareils. Consultez la <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">page d’état</a> pour savoir si le service fonctionne. Pour toute question, consultez la <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">FAQ</a> ou contactez-nous via l’e-mail tout en bas.</li></ul>',
  'setup.invite_share_desc_html':
    'Connectez plusieurs appareils sans fil<br>pour créer un grand système audio.<br>Utilisez un code d’invitation à 6 chiffres pour vous connecter.',
  'setup.play_together_desc_html':
    'Quand l’hôte lit un média,<br>tous les appareils connectés le lisent de façon synchronisée.<br>Appuyez sur le bouton de synchronisation pour aligner la lecture.',
  'setup.spatial_audio_desc_html':
    'Définissez le rôle de chaque appareil.<br>Lisez les canaux gauche et droit séparément<br>et profitez de graves profonds avec le caisson de basses.',
  'setup.advanced_audio_desc_html':
    'Appliquez les réglages de l’hôte<br>(réverbération, égaliseur, effets virtuels, etc.)<br>à l’ensemble du système.',
  'youtube.enter_link_desc_html': 'Les vidéos et playlists privées ne peuvent pas être lues.',
  'legal.title': 'Informations sur le service',
  'legal.content_html':
    '<strong>Politique de confidentialité</strong><br><span data-legal-standard-storage>Sur le même réseau, la majeure partie du contenu du salon est échangée directement entre les appareils. Le serveur de signalisation ne traite que brièvement les données nécessaires à la gestion du salon, à l’authentification et à la reconnexion ; certaines données des salons distants ou comptant de nombreux participants transitent par Cloudflare. Les fichiers partagés à distance sont conservés pendant 24 h au maximum dans un espace privé Cloudflare ; seuls les participants du salon obtiennent un accès temporaire au téléchargement. MUSIXQUARE accède aux données, les analyse ou les conserve uniquement pour fournir, exploiter et sécuriser le service.</span><span data-legal-pro-storage>Les salons PRO stockent sur Cloudflare l’état nécessaire à leur fonctionnement : salon, participants, playlist, lecture et fichiers envoyés. Les fichiers originaux de la playlist restent dans un espace privé Cloudflare ; seuls les participants du salon peuvent les télécharger au moyen d’URL à durée de vie limitée. Ils sont effacés lorsqu’un administrateur les retire de la playlist ou lorsque l’opérateur supprime les données du salon. MUSIXQUARE accède aux données, les analyse ou les conserve uniquement pour fournir, exploiter et sécuriser le service.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">En savoir plus</a><br><br><strong>Avis de droit d’auteur</strong><br>Le contenu partagé via MUSIXQUARE appartient aux titulaires des droits concernés. Le partage de l’audio système et de fichiers est destiné à un usage personnel. Les utilisateurs sont responsables de toute distribution non autorisée ou transmission publique de contenu protégé par le droit d’auteur. Le partage YouTube utilise la méthode de lecture officielle ; le décompte des vues et la gestion des droits suivent les règles de ce service et les paramètres définis par les titulaires des droits. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">En savoir plus</a><br><br><strong>Clause de non-responsabilité</strong><br>MUSIXQUARE est fourni gratuitement. Certaines fonctionnalités dépendent de services externes tels que YouTube ou Cloudflare ; des limitations temporaires peuvent donc survenir si ces services changent ou deviennent indisponibles. La qualité de la synchronisation audio en temps réel et du partage à distance peut varier fortement selon le réseau, les règles du navigateur et les performances de l’appareil. Des frais de données mobiles peuvent s’appliquer hors Wi-Fi. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">En savoir plus</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">À propos</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">État</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Historique</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Design</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Traduire</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default fr;

export const pluralMessages = {
  'playlist.selected_count': { one: '{{count}} sélectionné' },
  'playlist.slot_tracks': { one: '{{count}} piste' },
  'playlist.move_title': { one: 'Déplacer {{count}} piste' },
  'connect.administrator_list': { one: '{{count}} administrateur' },
  'connect.device_list': { one: '{{count}} appareil connecté' },
  'demo.session_body_connected': {
    one: '{{count}} appareil est actuellement connecté.\nDéfinissez un rôle pour cet appareil.',
  },
  'chat.cmd_slowmode_on': { one: 'Mode lent : {{sec}} seconde entre les messages' },
  'chat.cmd_slowmode_wait': { one: 'Attendez {{sec}} seconde avant d’envoyer' },
  'chat.tracks_added': { one: '{{name}} a ajouté {{count}} piste' },
  'chat.tracks_added_named': {
    one: '{{name}} a ajouté {{count}} piste, dont {{title}}',
  },
  'chat.peers_connected': { one: '{{count}} personne a rejoint le salon' },
  'chat.peers_disconnected': { one: '{{count}} personne a quitté le salon' },
  'toast.devices_disconnected': { one: '{{count}} appareil déconnecté' },
  'toast.added_tracks': { one: '{{count}} piste ajoutée' },
  'toast.deleted_tracks': { one: '{{count}} piste supprimée' },
  'toast.copied_tracks': { one: '{{count}} piste copiée' },
  'toast.moved_tracks': { one: '{{count}} piste déplacée' },
  'toast.unsupported_files_excluded': {
    one: 'Fichier non pris en charge ignoré : {{count}}',
  },
  'dialog.file_drop.message': { one: 'Ajouter {{count}} fichier ?' },
  'dialog.file_drop.unsupported_notice': {
    one: '{{count}} fichier non pris en charge ne sera pas ajouté.',
  },
  'dialog.return_home_uploads': { one: 'L’envoi de {{count}} piste sera annulé.' },
  'pro.join_rate_limited': {
    one: 'Trop de tentatives pour rejoindre le salon\nRéessayez dans {{count}} minute',
  },
  'dialog.room_password_rate_limited': {
    one: 'Vous avez saisi un mot de passe incorrect trop de fois\nRéessayez dans {{count}} minute',
  },
} satisfies LocalePluralMessages;
