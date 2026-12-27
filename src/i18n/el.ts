/**
 * MUSIXQUARE — Ελληνική μετάφραση
 *
 * Πρέπει να καλύπτει κάθε κλειδί που ορίζεται στο ko.ts.
 * Η πληρότητα ελέγχεται από το TypeScript μέσω του Record<I18nKey, string>.
 */

import type { I18nKey } from './ko.ts';

const el: Record<I18nKey, string> = {
  'app.search_title': 'MUSIXQUARE',
  'app.search_description':
    'Μετατρέψτε τηλέφωνα, tablet και υπολογιστές σε ένα ενιαίο συγχρονισμένο ασύρματο ηχοσύστημα. Αναπαράγετε μαζί μουσική, περιεχόμενο από το YouTube και ήχο συστήματος απευθείας στον φυλλομετρητή. Δεν απαιτείται εγκατάσταση.',
  'app.start_failed': 'Δεν ήταν δυνατή η εκκίνηση της εφαρμογής',
  'app.start_failed_hint': 'Ελέγξτε τη σύνδεσή σας στο διαδίκτυο και δοκιμάστε ξανά.',
  'app.javascript_title': 'Ενεργοποιήστε τη JavaScript',
  'app.javascript_required':
    'Το MUSIXQUARE απαιτεί JavaScript. Ενεργοποιήστε τη JavaScript στις ρυθμίσεις του φυλλομετρητή σας και δοκιμάστε ξανά.',

  // ─── General ─────────────────────────────────────────────────────
  'common.ok': 'OK',
  'common.cancel': 'Ακύρωση',
  'common.delete': 'Διαγραφή',
  'common.close': 'Κλείσιμο',
  'common.skip_to_content': 'Μετάβαση σε περιεχόμενο',
  'common.skip_to_chat': 'Μετάβαση στη συνομιλία',
  'common.skip_to_settings': 'Μετάβαση στις ρυθμίσεις',
  'common.reset': 'Επαναφορά',
  'common.clear_input': 'Εκκαθάριση κειμένου',
  'common.refresh': 'Ανανέωση',
  'common.retry': 'Επανάληψη',
  'common.later': 'Αργότερα',
  'common.next': 'Επόμενο',
  'common.start': 'Έναρξη',
  'common.info': 'Πληροφορίες',
  'common.stay': 'Παραμονή',
  'common.leave': 'Αποχώρηση',
  'common.stop': 'Διακοπή',
  'common.pause': 'Παύση',
  'setup.carousel_pause': 'Παύση αυτόματης εναλλαγής διαφανειών',
  'setup.carousel_dot_aria': 'Διαφάνεια {{current}} από {{total}}',
  'common.message': 'Μήνυμα',
  'common.mix': 'Μίξη',
  'common.wait': 'Περιμένετε...',
  'common.guest': 'Μέλος',
  'common.help': 'Βοήθεια',
  'common.increase': 'Αύξηση',
  'common.decrease': 'Μείωση',
  'common.done': 'Τέλος',
  'common.sync': 'Συγχρονισμός',
  'common.on': 'Ενεργό',
  'common.off': 'Ανενεργό',

  'screensaver.back': 'Επιστροφή στο MUSIXQUARE',
  'screensaver.turn_on': 'Έναρξη προφύλαξης οθόνης',
  'screensaver.name': 'Προφύλαξη οθόνης',

  // ─── Account ─────────────────────────────────────────────────────
  'account.login_title': 'Σύνδεση',
  'account.login_cancelled': 'Η σύνδεση ακυρώθηκε',
  'account.login_failed': 'Η σύνδεση απέτυχε\nΔοκιμάστε ξανά',
  'account.login_popup_blocked':
    'Ο φυλλομετρητής απέκλεισε το παράθυρο σύνδεσης\nΕπιτρέψτε τα αναδυόμενα παράθυρα και δοκιμάστε ξανά',
  'account.session_ended': 'Η σύνδεσή σας έληξε\nΣυνδεθείτε ξανά',
  'account.welcome_back': 'Καλώς ήρθατε ξανά,\n{{name}}',
  'account.login_message':
    'Συνδεθείτε με Google για να διατηρείτε το ψευδώνυμό σας σε όλα τα δωμάτια. Μπορείτε να συνεχίσετε και χωρίς σύνδεση.',
  'account.login_message_nickname': 'Συνδεθείτε με Google για να αλλάξετε το ψευδώνυμό σας.',
  'account.google_continue': 'Συνέχεια με Google',
  'account.terms': 'Όροι',
  'account.privacy': 'Απόρρητο',
  'account.unavailable':
    'Η σύνδεση είναι προσωρινά μη διαθέσιμη. Μπορείτε να συνεχίσετε χωρίς αυτήν.',
  'account.still_unavailable': 'Η σύνδεση δεν είναι ακόμη διαθέσιμη\nΔοκιμάστε ξανά αργότερα',
  'account.account_title': 'Λογαριασμός',
  'account.stats_sessions_label': 'Δωμάτια που επισκεφθήκατε',
  'account.stats_listening_label': 'Χρόνος ακρόασης',
  'account.stats_tracks_label': 'Πολυμέσα που αναπαράχθηκαν',
  'account.stats_count_value': '{{count}}',
  'account.stats_seconds_value': '{{seconds}} δευτ.',
  'account.stats_minutes_value': '{{minutes}} λεπ.',
  'account.stats_hours_minutes_value': '{{hours}} ω. {{minutes}} λεπ.',
  'account.change_nickname': 'Αλλαγή ψευδωνύμου',
  'account.logout': 'Αποσύνδεση',
  'account.delete_account': 'Διαγραφή λογαριασμού',
  'account.nickname_title': 'Επιλέξτε ψευδώνυμο',
  'account.nickname_message': 'Επιλέξτε το ψευδώνυμο που θα χρησιμοποιείτε στο MUSIXQUARE.',
  'account.nickname_placeholder': 'Ψευδώνυμο',
  'account.nickname_hint': 'Χρησιμοποιήστε έως 12 χαρακτήρες',
  'account.nickname_required': 'Εισαγάγετε ψευδώνυμο',
  'account.nickname_whitespace': 'Το ψευδώνυμο δεν μπορεί να περιέχει κενά ή αόρατους χαρακτήρες',
  'account.nickname_taken': 'Αυτό το ψευδώνυμο χρησιμοποιείται ήδη',
  'account.nickname_saved': 'Το ψευδώνυμο άλλαξε σε {{name}}',
  'account.action_failed': 'Δεν ήταν δυνατή η ενημέρωση του λογαριασμού\nΔοκιμάστε ξανά',
  'account.logout_failed': 'Η αποσύνδεση απέτυχε\nΔοκιμάστε ξανά',
  'account.delete_confirm_title': 'Διαγραφή λογαριασμού;',
  'account.delete_confirm_message':
    'Θα διαγραφούν το ψευδώνυμο, οι συνεδρίες σύνδεσης, τα στατιστικά ακρόασης και τα δικαιώματα δωματίων που συνδέονται με τον λογαριασμό. Αν είστε κάτοχος δωματίου PRO, θα κλείσει αμέσως για όλους και δεν θα μπορείτε να το ανοίξετε ξανά μόνοι σας. Το περιεχόμενο που κοινοποιήθηκε σε δωμάτιο ακολουθεί την πολιτική διατήρησης του αντίστοιχου δωματίου.',
  'account.deleting': 'Ο λογαριασμός διαγράφεται',
  'account.delete_pending':
    'Ο λογαριασμός διαγράφεται\nΤα δικαιώματα PRO αφαιρούνται με ασφάλεια και η διαγραφή θα ολοκληρωθεί αυτόματα',
  'account.deleted': 'Ο λογαριασμός σας διαγράφηκε',
  'account.delete_failed':
    'Δεν επιβεβαιώθηκε αν ο λογαριασμός διαγράφηκε\nΑνοίξτε ξανά το παράθυρο λογαριασμού σε λίγο για να το ελέγξετε',
  'common.previous': 'Προηγούμενη διαφάνεια',
  'common.next_desc': 'Επόμενη διαφάνεια',
  'common.volume_percent': 'Ένταση: {{val}}%',
  'common.youtube_device_volume':
    'Ρυθμίστε την ένταση του YouTube με τα κουμπιά έντασης της συσκευής',
  'common.muted': 'Σε σίγαση',
  'common.original': 'Αρχικό',
  'common.left': 'Αριστερό',
  'common.right': 'Δεξί',
  'common.woofer': 'Woofer',
  'common.revoke': 'Ανάκληση',
  'common.system': 'Σύστημα',
  'common.unknown': 'Άγνωστο',
  'common.youtube_video': 'Βίντεο YouTube',
  'common.peer': 'Μέλος',

  // ─── Navigation ──────────────────────────────────────────────────
  'nav.home': 'Αρχική',
  'nav.home_new_chat': 'Αρχική, νέα μηνύματα στη συνομιλία',
  'nav.playlist': 'Λίστα αναπαραγωγής',
  'nav.settings': 'Ρυθμίσεις',
  'nav.help': 'Βοήθεια',
  'nav.connect': 'Σύνδεση',
  'nav.main_menu': 'Κύριο μενού',
  'nav.playlist_compact': 'Λίστα',
  'nav.connect_compact': 'Σύνδεση',
  'nav.settings_compact': 'Ρυθμίσεις',
  'nav.go_home': 'Μετάβαση στην αρχική',

  // ─── Player ──────────────────────────────────────────────────────
  'player.no_media': 'Δεν αναπαράγονται πολυμέσα',
  'player.select_file_hint': 'Επιλέξτε αρχείο ή ελέγξτε τη λίστα',
  'player.wait_for_media_hint': 'Ό,τι ξεκινήσει θα παίζει συγχρονισμένα',
  'player.visualizer': 'Απεικόνιση ήχου',
  'player.seek': 'Θέση αναπαραγωγής',
  'player.seek_unavailable_system_audio':
    'Δεν μπορείτε να αλλάξετε θέση όσο κοινοποιείται ο ήχος συστήματος',
  'player.live': 'Ζωντανά',
  'player.go_live': 'Μετάβαση στη ζωντανή μετάδοση',
  'player.volume': 'Ένταση',
  'player.toggle_mute': 'Σίγαση',
  'player.fullscreen': 'Πλήρης οθόνη',
  'player.prev_track': 'Προηγούμενο κομμάτι',
  'player.next_track': 'Επόμενο κομμάτι',
  'player.play_aria': 'Αναπαραγωγή',
  'player.repeat_off_aria': 'Επανάληψη ανενεργή',
  'player.repeat_all_aria': 'Επανάληψη όλων των κομματιών',
  'player.repeat_one_aria': 'Επανάληψη τρέχοντος κομματιού',
  'player.syncing_aria': 'Συγχρονισμός',
  'player.playback_control_required_tip': 'Απαιτείται δικαίωμα ελέγχου αναπαραγωγής',
  'player.media_management_required_tip': 'Απαιτείται δικαίωμα διαχείρισης πολυμέσων',
  'player.not_ready_tip': 'Δεν είναι ακόμα έτοιμο',
  'player.track_unplayable_tip': 'Δεν είναι δυνατή η αναπαραγωγή αυτού του κομματιού',
  'player.volume_locked_tip':
    'Κλείστε τον συγχρονισμό ρυθμίσεων για να αλλάξετε μόνο αυτή τη συσκευή',
  'player.playback_control_checking_tip': 'Ελέγχεται το δικαίωμα ελέγχου αναπαραγωγής',
  'player.media_management_checking_tip': 'Ελέγχεται το δικαίωμα διαχείρισης πολυμέσων',
  'player.admin_permission_checking_tip': 'Ελέγχονται τα δικαιώματα διαχειριστή',
  'player.shuffle_mode': 'Τυχαία αναπαραγωγή',
  'player.sync_compact': 'Συγχρ.',
  'player.sync_aria': 'Συγχρονισμός',
  'player.syncing_compact': 'Συγχρ…',
  'player.play_media': 'Αναπαραγωγή πολυμέσων',
  'player.play_media_compact': 'Μέσα',
  'player.play_media_action': 'Αναπαραγωγή πολυμέσων',
  'player.add_media': 'Προσθήκη πολυμέσων',
  'player.play_start': 'Προσθήκη στη λίστα',
  'player.select_media': 'Επιλέξτε πολυμέσα για αναπαραγωγή',
  'player.play_together': 'Συγχρονισμένη αναπαραγωγή',
  'player.play_speakers': 'Χρήση ως ηχείο',
  'player.auto_sync_label': 'Αυτόματα (ms)',
  'player.manual_sync_label': 'Χειροκίνητος συγχρονισμός (ms)',
  'player.manual_sync_hint': 'Πατήστε + αν ο ήχος αυτής της συσκευής καθυστερεί ή - αν προηγείται',

  // ─── Playlist ────────────────────────────────────────────────────
  'playlist.jump_to_current': 'Μετάβαση στο κομμάτι που αναπαράγεται',
  'playlist.item_tracks_aria': 'Κομμάτια στο {{title}}',
  'playlist.reorder_handle': 'Αλλαγή σειράς για {{title}}, θέση {{position}}',
  'playlist.move_up': 'Μετακίνηση επάνω',
  'playlist.move_down': 'Μετακίνηση κάτω',
  'playlist.reorder_position': '{{title}}, θέση {{position}} από {{total}}',
  'playlist.reorder_lifted':
    'Επιλέχθηκε για μετακίνηση. {{title}}, θέση {{position}} από {{total}}. Μετακινήστε το με τα βέλη ή με τα κουμπιά «Μετακίνηση επάνω» και «Μετακίνηση κάτω» και πατήστε ξανά τη λαβή για να το αφήσετε.',
  'playlist.reorder_dropped': 'Αφέθηκε. {{title}}, θέση {{position}} από {{total}}',
  'playlist.reorder_cancelled':
    'Η αλλαγή σειράς ακυρώθηκε. {{title}}, θέση {{position}} από {{total}}',
  'playlist.reorder_failed': 'Η μετακίνηση του κομματιού απέτυχε',
  'playlist.repeat_all': 'Η επανάληψη όλων των κομματιών είναι ενεργή',
  'playlist.repeat_one': 'Η επανάληψη του τρέχοντος κομματιού είναι ενεργή',
  'playlist.repeat_off': 'Η επανάληψη είναι ανενεργή',
  'playlist.shuffle_on': 'Η τυχαία αναπαραγωγή είναι ενεργή',
  'playlist.shuffle_off': 'Η τυχαία αναπαραγωγή είναι ανενεργή',
  'playlist.empty_hint': 'Δεν υπάρχουν ακόμα πολυμέσα',
  'playlist.loading_info': 'Φόρτωση πληροφοριών κομματιού...',
  'playlist.sub_load_failed':
    'Δεν ήταν δυνατή η φόρτωση των πληροφοριών βίντεο. Πατήστε για να δοκιμάσετε ξανά',
  'playlist.select_track': 'Επιλογή του {{title}}',
  'playlist.select_mode_hint': 'Επιλογή αυτού του κομματιού και μετάβαση σε λειτουργία επιλογής',
  'playlist.deselect_all': 'Κατάργηση όλων των επιλογών',
  'playlist.select_all': 'Επιλογή όλων',
  'playlist.selected_count': 'Επιλεγμένα: {{count}}',
  'playlist.slots_title': 'Πολλές λίστες αναπαραγωγής',
  'playlist.slots_subtitle':
    'Μπορείτε να χρησιμοποιείτε πολλές λίστες αναπαραγωγής για να εναλλάσσετε γρήγορα ομάδες κομματιών.',
  'playlist.slot_tracks': 'Κομμάτια: {{count}}',
  'playlist.move_title': 'Μετακίνηση κομματιών: {{count}}',
  'playlist.copy_action': 'Αντιγραφή',
  'playlist.move_action': 'Μετακίνηση',
  'playlist.video_fallback': 'Φόρτωση...',
  'playlist.track_fallback': 'Κομμάτι {{idx}}',
  'playlist.video_number': 'Βίντεο {{idx}}',
  'playlist.deferred_load_hint': 'Ξεκινήστε την αναπαραγωγή για να φορτωθεί ολόκληρη η λίστα',
  'playlist.host_answer_pending':
    'Αναμονή για απόκριση από τη συσκευή του οικοδεσπότη\nΤο αίτημά σας μπορεί να εφαρμοστεί αργότερα',
  'playlist.queue_full': 'Η λίστα αναπαραγωγής είναι πλήρης',
  'playlist.mutation_retry': 'Η λίστα αναπαραγωγής άλλαξε\nΔοκιμάστε ξανά',
  'transfer.host_busy': 'Ο οικοδεσπότης επεξεργάζεται άλλο αρχείο\nΔοκιμάστε ξανά σε λίγο',

  // ─── Role ────────────────────────────────────────────────────────
  'role.center_placement': 'Τοποθετήστε τη συσκευή στο κέντρο',
  'role.left_placement': 'Τοποθετήστε τη συσκευή αριστερά',
  'role.right_placement': 'Τοποθετήστε τη συσκευή δεξιά',
  'role.subwoofer_placement': 'Τοποθετήστε τη συσκευή όπου διαδίδονται καλά οι χαμηλές συχνότητες',

  // ─── Settings ────────────────────────────────────────────────────
  'settings.theme': 'Θέμα',
  'settings.ui_sounds': 'Ήχοι περιβάλλοντος χρήστη',
  'settings.sync_settings': 'Συγχρονισμός ρυθμίσεων',
  'settings.sync_settings_desc':
    'Οι συσκευές με ενεργή αυτή την επιλογή συγχρονίζουν την ένταση και τα ηχητικά εφέ.',
  'settings.audio_locked_desc':
    'Κλείστε τον συγχρονισμό ρυθμίσεων για να αλλάξετε μόνο αυτή τη συσκευή.',
  'settings.audio_lock_checking_desc': 'Ελέγχονται τα δικαιώματα διαχειριστή.',
  'settings.virtual_effects_title': 'Εικονικά εφέ',
  'settings.virtual_effects_desc':
    'Εφαρμόζει συνθετικά εφέ στον ήχο. Ενδέχεται να προκαλέσουν έντονη παραμόρφωση.',
  'settings.virtual_effect_bass': 'Μπάσα',
  'settings.virtual_effect_treble': 'Πρίμα',
  'settings.virtual_effect_surround': 'Surround',
  'settings.language_desc': 'Επιλέξτε γλώσσα ή χρησιμοποιήστε τη γλώσσα συστήματος.',
  'settings.theme_desc': 'Επιλέξτε φωτεινό ή σκούρο θέμα.',
  'player.visualizer_mode_hint': 'Επιλέξτε τρόπο απεικόνισης του ήχου.',
  'player.visualizer_help':
    'Πατήστε την απεικόνιση ήχου στην αρχική για εναλλαγή μεταξύ κυκλικής μορφής και φάσματος.',
  'settings.ui_sounds_desc':
    'Ενεργοποιήστε ή απενεργοποιήστε τους ήχους ειδοποιήσεων, συνδέσεων, αποσυνδέσεων και αγγιγμάτων.',
  'settings.reverb_desc': 'Ρυθμίστε την αντήχηση και τον συντονισμό του ήχου.',
  'settings.eq_desc': 'Ρυθμίστε τη χροιά του ήχου μαζί με την ένταση.',
  'settings.surround_desc': 'Αυξάνει τον διαχωρισμό για πιο καθηλωτικό ήχο.',
  'settings.bass_desc': 'Συνθέτει χαμηλές συχνότητες για πιο δυναμικό ήχο.',
  'settings.exciter_desc': 'Δημιουργεί πολύ υψηλές συχνότητες για μεγαλύτερη καθαρότητα.',
  'settings.role_center_desc':
    'Αυτή η συσκευή λειτουργεί ως κεντρικό ηχείο.\nΤοποθετήστε τη στο κέντρο.',
  'settings.role_left_desc':
    'Αυτή η συσκευή λειτουργεί ως αριστερό ηχείο.\nΤοποθετήστε την αριστερά.',
  'settings.role_right_desc': 'Αυτή η συσκευή λειτουργεί ως δεξί ηχείο.\nΤοποθετήστε τη δεξιά.',
  'settings.role_subwoofer_desc':
    'Αυτή η συσκευή λειτουργεί ως subwoofer.\nΤοποθετήστε την όπου διαδίδονται καλά οι χαμηλές συχνότητες.',
  'settings.dark': 'Σκούρο',
  'settings.light': 'Φωτεινό',
  'player.visualizer_circular': 'Κυκλική',
  'player.visualizer_spectrum': 'Φάσμα',
  'settings.language': 'Γλώσσα · Language',
  'settings.language_select': 'Επιλογή',
  'settings.language_system': 'Σύστημα',
  'settings.language_dialog_title': 'Επιλέξτε γλώσσα',
  'settings.help_translate': 'Βοηθήστε στη μετάφραση',
  'settings.language_select_aria': 'Άνοιγμα λίστας γλωσσών',
  'settings.language_manual_aria': 'Χειροκίνητη επιλογή γλώσσας',
  'settings.language_system_aria': 'Χρήση γλώσσας συστήματος',
  'settings.advanced_audio': 'Προηγμένος ήχος',
  'settings.spatial_audio': 'Χωρικός ήχος',
  'settings.reverb_title': 'Αντήχηση',
  'settings.rvb_studio': 'Στούντιο',
  'settings.rvb_arena': 'Αρένα',
  'settings.rvb_advanced': 'Προηγμένο',
  'settings.rvb_off': 'Ανενεργή',
  'settings.reverb_mix': 'Μίξη αντήχησης',
  'settings.reverb_decay': 'Χρόνος εξασθένησης αντήχησης',
  'settings.reverb_predelay': 'Προκαθυστέρηση αντήχησης',
  'settings.reverb_lowcut': 'Υψιπερατό φίλτρο αντήχησης',
  'settings.reverb_highcut': 'Χαμηλοπερατό φίλτρο αντήχησης',
  'settings.decay_time': 'Χρόνος εξασθένησης',
  'settings.predelay': 'Προκαθυστέρηση',

  'settings.eq_title': 'Ισοσταθμιστής',
  'settings.eq_band_aria': 'Ισοσταθμιστής {{freq}}',
  'settings.eq_bright': 'Φωτεινό',
  'settings.eq_warm': 'Ζεστό',
  'settings.eq_advanced': 'Προηγμένο',
  'settings.eq_off': 'Ανενεργός',
  'settings.lowpass': 'Χαμηλοπερατό φίλτρο',
  'settings.highpass': 'Υψιπερατό φίλτρο',
  'settings.surround_title': 'Εικονικό surround',
  'settings.bass_title': 'Εικονικά μπάσα',
  'settings.exciter_title': 'Εικονικά πρίμα',
  'settings.subwoofer_adjust': 'Αποκοπή subwoofer',
  'settings.subwoofer_cutoff': 'Συχνότητα αποκοπής subwoofer',
  'settings.default_0pct': 'Προεπιλογή 0%',
  'settings.default_01s': 'Προεπιλογή 0,1 δευτ.',
  'settings.default_20khz': 'Προεπιλογή 20,0 kHz',
  'settings.default_20hz': 'Προεπιλογή 20 Hz',
  'settings.default_120hz': 'Προεπιλογή 120 Hz',
  'settings.default_5s': 'Προεπιλογή 5,0 δευτ.',
  'settings.invite_code': 'Κωδικός πρόσκλησης',
  'settings.leave_session': 'Έξοδος από δωμάτιο',
  'connect.rename_reserved': 'Αυτό το ψευδώνυμο είναι δεσμευμένο',
  'connect.rename_profanity': 'Εντοπίστηκαν ακατάλληλες λέξεις',
  'settings.invite_share': 'Πρόσκληση και κοινοποίηση',
  'settings.subtab.general': 'Γενικά',
  'settings.subtab.audio': 'Ήχος',
  'settings.subtab.connect': 'Σύνδεση',
  'settings.subtab.help': 'Βοήθεια',

  // ─── Connect ───────────────────────────────────────────────────
  'connect.qr_title': 'Πρόσκληση μέσω QR ή συνδέσμου',
  'connect.invite_qr_aria': 'Κωδικός QR πρόσκλησης',
  'connect.device_list': 'Συνδεδεμένες συσκευές: {{count}}',
  'connect.administrator_list': 'Διαχειριστές: {{count}}',
  'connect.room_owner_role': 'Κάτοχος δωματίου',
  'connect.administrator_role': 'Διαχειριστής',
  'connect.administrator_offline': 'Εκτός σύνδεσης',
  'connect.administrator_settings_aria': 'Επεξεργασία δικαιωμάτων διαχειριστή για {{name}}',
  'connect.administrator_revoke_aria': 'Ανάκληση δικαιωμάτων διαχειριστή για {{name}}',
  'connect.administrator_grant_aria': 'Παραχώρηση δικαιωμάτων διαχειριστή σε {{name}}',
  'connect.kick_member_aria': 'Αφαίρεση {{name}}',
  'connect.kick_device_aria': 'Αφαίρεση {{name}}',
  'connect.administrator_revoke_title': 'Να ανακληθούν τα δικαιώματα διαχειριστή για {{name}};',
  'connect.administrator_revoke_message': 'Δεν θα αφαιρεθεί από το δωμάτιο.',
  'connect.permissions_title': 'Δικαιώματα για {{name}}',
  'connect.permission_media_add': 'Διαχείριση πολυμέσων',
  'connect.permission_playback_control': 'Έλεγχος αναπαραγωγής',
  'connect.permission_members_kick': 'Αφαίρεση μελών',
  'connect.permission_chat_notice': 'Δημοσίευση ανακοινώσεων συνομιλίας',
  'connect.permission_inherited': 'Περιλαμβάνεται',
  'connect.kick_member_message': 'Να αφαιρεθούν όλες οι συσκευές που συνδέονται ως {{name}};',
  'connect.device_toggle': 'Συνδεδεμένες συσκευές για {{name}}',
  'connect.device_label': 'Συσκευή {{platform}} ({{code}})',
  'connect.device_label_other': 'Άλλη συσκευή ({{code}})',
  'connect.current_device': 'Τρέχουσα συσκευή',
  'connect.no_session': 'Δημιουργήστε πρώτα ένα δωμάτιο',
  'connect.generating_qr': 'Δημιουργία κωδικού QR...',
  'connect.qr_load_failed': 'Δεν ήταν δυνατή η φόρτωση του κωδικού QR',
  'connect.kick_title': 'Αφαίρεση συσκευής',
  'connect.kick_member_title': 'Αφαίρεση μέλους',
  'connect.kick_message': 'Να αφαιρεθεί από το δωμάτιο: {{name}};',
  'connect.kick_yes': 'Αφαίρεση',
  'connect.kick_no': 'Όχι',
  'connect.kicked_title': 'Η συσκευή αφαιρέθηκε',
  'connect.kicked_message': 'Ο οικοδεσπότης ή ένας διαχειριστής σάς αφαίρεσε από αυτό το δωμάτιο.',
  'connect.copy_invite_link': 'Αντιγραφή πρόσκλησης',
  'connect.link_copied': 'Ο σύνδεσμος πρόσκλησης αντιγράφηκε',
  'connect.code_copied': 'Ο κωδικός πρόσκλησης αντιγράφηκε',
  'connect.room_password_title': 'Κωδικός πρόσβασης δωματίου',
  'connect.room_password_on': 'Ο κωδικός εφαρμόστηκε',
  'connect.room_password_show': 'Εμφάνιση κωδικού πρόσβασης',
  'connect.room_password_hide': 'Απόκρυψη κωδικού πρόσβασης',
  'connect.room_password_copied': 'Ο κωδικός πρόσβασης δωματίου αντιγράφηκε',
  'connect.room_password_invalid': 'Εισαγάγετε 8 ψηφία',
  'connect.room_password_disabled': 'Τα μέλη δεν χρειάζονται πλέον τον κωδικό πρόσβασης δωματίου',
  'connect.room_password_apply_pending':
    'Ο νέος κωδικός πρόσβασης θα ισχύσει μόλις αποκατασταθεί η σύνδεση',
  'connect.change_not_saved': 'Οι ρυθμίσεις του δωματίου άλλαξαν, οπότε δεν αποθηκεύτηκε τίποτα',
  'connect.pin_enabled_removed_message':
    'Ο οικοδεσπότης όρισε κωδικό πρόσβασης για το δωμάτιο. Εισαγάγετέ τον για να συνδεθείτε ξανά.',
  'connect.pin_changed_removed_message':
    'Ο οικοδεσπότης άλλαξε τον κωδικό πρόσβασης του δωματίου. Εισαγάγετε τον νέο κωδικό για να συνδεθείτε ξανά.',
  'connect.signaling_healthy': 'Ο διακομιστής δωματίου λειτουργεί κανονικά',
  'connect.signaling_expired': 'Η σύνδεση δωματίου έληξε',
  'connect.signaling_expired_detail':
    'Ο χρόνος επανασύνδεσης σε αυτό το δωμάτιο έληξε.\nΗ τρέχουσα αναπαραγωγή συνεχίζεται. Αν συμμετάσχετε ξανά, θα αποσυνδεθείτε από το τρέχον δωμάτιο και η αναπαραγωγή θα σταματήσει.',
  'connect.signaling_rejoin': 'Συμμετοχή ξανά',
  'connect.signaling_recovering': 'Επανασύνδεση…',
  'connect.signaling_failed': 'Η σύνδεση με τον διακομιστή απέτυχε',
  'connect.signaling_recover_action': 'Επανασύνδεση',
  'connect.signaling_recovery_wait': 'Γίνεται νέος έλεγχος του διακομιστή δωματίου.',
  'connect.signaling_reconnecting': 'Επανασύνδεση με τον διακομιστή δωματίου · {{attempt}}/{{max}}',
  'connect.signaling_recovered': 'Η σύνδεση με τον διακομιστή δωματίου αποκαταστάθηκε.',
  'connect.signaling_exhausted':
    'Ο διακομιστής δωματίου δεν αποκρίνεται.\nΔεν είναι δυνατή η σύνδεση νέων μελών.',
  'connect.signaling_exhausted_device':
    'Αυτή η συσκευή δεν μπορεί να συνδεθεί με τον διακομιστή δωματίου.\nΕλέγξτε τη σύνδεσή σας στο διαδίκτυο.',
  'connect.signaling_retry': 'Επανάληψη',
  'connect.signaling_restart': 'Επανεκκίνηση δωματίου',
  'connect.signaling_new_room': 'Έναρξη νέου δωματίου',

  // ─── Setup ───────────────────────────────────────────────────────
  'setup.host_button': 'Δημιουργία δωματίου',
  'setup.guest_button': 'Συμμετοχή σε δωμάτιο',
  'setup.demo_button': 'Γρήγορη περιήγηση',
  'demo.prompt_title': 'Γνωρίστε το MUSIXQUARE',
  'demo.prompt_message': 'Καλώς ήρθατε! Θέλετε μια γρήγορη περιήγηση στις λειτουργίες;',
  'demo.prompt_cta': 'Έναρξη περιήγησης',
  'demo.prompt_later': 'Αργότερα',
  'demo.try_later_toast': 'Δοκιμάστε την όποτε θέλετε από την καρτέλα Βοήθεια',
  'demo.track_info': 'Πληροφορίες κομματιού',
  'demo.exit': 'Έξοδος από περιήγηση',
  'demo.credit': 'Δοκιμαστικό κομμάτι',
  'demo.role_title': 'Ορίστε τον ρόλο αυτής της συσκευής',
  'demo.effects_title': 'Δοκιμάστε τα εφέ',
  'demo.reverb': 'Αντήχηση',
  'demo.bass_boost': 'Έξτρα μπάσα',
  'demo.treble_boost': 'Έξτρα πρίμα',
  'demo.surround': 'Surround',
  'demo.role_bass_short': 'Μπάσα',
  'demo.role_center_short': 'Κέντρο',
  'demo.step_nav_label': 'Βήματα περιήγησης',
  'demo.step_connect': '1. Σύνδεση',
  'demo.step_role': '2. Ρόλος',
  'demo.step_effects': '3. Εφέ',
  'demo.step_finish': '4. Τέλος',
  'demo.session_title': 'Το δωμάτιό σας: {{code}}',
  'demo.session_subtitle': 'Μπορείτε να προσκαλέσετε άλλη συσκευή οποιαδήποτε στιγμή.',
  'demo.session_body_connected':
    'Συνδεδεμένες συσκευές αυτή τη στιγμή: {{count}}.\nΟρίστε έναν ρόλο για καθεμία.',
  'demo.session_body_alone':
    'Αυτή τη στιγμή είναι συνδεδεμένη μόνο αυτή η συσκευή.\nΠροσκαλέστε τώρα άλλη συσκευή.',
  'demo.effects_step_title': 'Διαμορφώστε τον ιδανικό σας ήχο.',
  'demo.effects_step_subtitle':
    'Μπορείτε να ρυθμίσετε λεπτομερώς αυτές τις προηγμένες ακουστικές επιλογές ανά πάσα στιγμή στις Ρυθμίσεις.',
  'demo.finish_step_title': 'Όλα είναι έτοιμα!',
  'demo.finish_step_subtitle': 'Ξεκινήστε αμέσως την κοινή αναπαραγωγή.',
  'demo.track_list_label': 'Λίστα δοκιμαστικών κομματιών',
  'demo.host_only_exit': 'Μόνο ο οικοδεσπότης μπορεί να το πατήσει',
  'demo.host_only_tip': 'Μόνο για τον οικοδεσπότη',
  'demo.host_ended': 'Ο οικοδεσπότης τερμάτισε την περιήγηση',
  'demo.external_playback_stopped':
    'Η περιήγηση διέκοψε την τρέχουσα αναπαραγωγή από YouTube ή ήχο συστήματος',
  'setup.how_to_connect': 'Τρόπος σύνδεσης',
  'setup.set_role': 'Ορίστε τον ρόλο αυτής της συσκευής',
  'setup.what_sound': 'Τι πρέπει να αναπαράγει αυτή η συσκευή;',
  'setup.change_later': 'Μπορείτε να το αλλάξετε οποιαδήποτε στιγμή στις Ρυθμίσεις.',
  'setup.welcome_title': 'Καλώς ήρθατε',
  'setup.join_session_subtitle': 'Πρόκειται να συνδεθείτε στο δωμάτιο {{code}}.',
  'setup.select_role': 'Επιλέξτε ρόλο',
  'setup.select_role_alt': 'Επιλέξτε ρόλο',
  'setup.greeting': 'Γεια σας!',
  'setup.hello_select_role': 'Δημιουργήστε ένα δωμάτιο ή συνδεθείτε σε κάποιο.',
  'setup.enter_code': 'Εισαγάγετε τον εξαψήφιο κωδικό πρόσκλησης',
  'setup.enter_host_code': 'Εισαγάγετε τον κωδικό πρόσκλησης',
  'setup.enter_host_code_alt': 'Σαρώστε τον κωδικό QR ή εισαγάγετε τον κωδικό.',
  'setup.scan_qr': 'Σάρωση κωδικού QR',
  'setup.camera_permission_denied':
    'Η άδεια κάμερας απορρίφθηκε\nΕπιτρέψτε την στις ρυθμίσεις του φυλλομετρητή ή εισαγάγετε τον κωδικό',
  'setup.camera_not_found': 'Δεν βρέθηκε διαθέσιμη κάμερα\nΕισαγάγετε τον κωδικό',
  'setup.camera_unavailable': 'Δεν ήταν δυνατή η εκκίνηση της κάμερας\nΕισαγάγετε τον κωδικό',
  'setup.camera_stream_stalled':
    'Η προεπισκόπηση κάμερας δεν ξεκίνησε\nΑνοίξτε στον φυλλομετρητή ή εισαγάγετε τον κωδικό',
  'setup.connect_devices': 'Συνδέστε τις άλλες συσκευές σας για να ξεκινήσετε.',
  'setup.enter_code_connect': 'Κωδικός πρόσκλησης',
  'setup.last_step': 'Ας ξεκινήσουμε!',
  'setup.joining': 'Σύνδεση...',
  'setup.six_digit_enter': 'Εισαγάγετε τον εξαψήφιο αριθμό',

  // ─── Help ────────────────────────────────────────────────────────
  'help.need_help': 'Χρειάζεστε βοήθεια;',
  'help.install_app': 'Εγκατάσταση εφαρμογής ιστού',
  'help.local_recommended': 'Συνιστάται τοπικό δίκτυο',
  'help.connect_all_wifi': 'Οι συνδέσεις στο ίδιο δίκτυο είναι οι πιο αξιόπιστες',
  'help.local_file': 'Επιλογή τοπικού αρχείου',
  'help.load_local': 'Τοπικό αρχείο',
  'help.youtube_compat': 'YouTube',
  'help.youtube_no_effects':
    'Στη λειτουργία YouTube, οι ρυθμίσεις ρόλων και τα ηχητικά εφέ δεν είναι διαθέσιμα.',
  'help.media_synced_detail':
    'Τα επιλεγμένα πολυμέσα αναπαράγονται ταυτόχρονα σε όλες τις συνδεδεμένες συσκευές.',
  'help.wifi_hotspot': 'Ένα hotspot μπορεί επίσης να συνδέσει όλες τις συσκευές στο ίδιο δίκτυο',

  // ─── Chat ────────────────────────────────────────────────────────
  'chat.title': 'Συνομιλία',
  'chat.open': 'Άνοιγμα συνομιλίας',
  'chat.open_unread': 'Άνοιγμα συνομιλίας, μη αναγνωσμένα μηνύματα: {{count}}',
  'chat.placeholder': "Μήνυμα ή '/' για εντολές...",
  'chat.input_label': 'Μήνυμα συνομιλίας',
  'chat.send': 'Αποστολή μηνύματος',
  'chat.start': 'Στείλτε το πρώτο μήνυμα!',

  // ─── Chat Commands ──────────────────────────────────────────────
  'chat.muted_placeholder': 'Η πρόσβασή σας στη συνομιλία είναι περιορισμένη',
  'chat.cmd_frozen': 'Η συνομιλία κλειδώθηκε',
  'chat.cmd_unfrozen': 'Η συνομιλία ξεκλειδώθηκε',
  'chat.cmd_frozen_blocked': 'Η συνομιλία είναι κλειδωμένη αυτή τη στιγμή',
  'chat.cmd_muted': 'Η αποστολή μηνυμάτων δεν επιτρέπεται πλέον για {{name}}',
  'chat.cmd_unmuted': 'Η αποστολή μηνυμάτων επιτρέπεται ξανά για {{name}}',
  'chat.cmd_clear': 'Η συνομιλία εκκαθαρίστηκε',
  'chat.cmd_filter_on': 'Το φίλτρο ακατάλληλων λέξεων ενεργοποιήθηκε',
  'chat.cmd_filter_off': 'Το φίλτρο ακατάλληλων λέξεων απενεργοποιήθηκε',
  'chat.cmd_slowmode_on': 'Αργή λειτουργία: {{sec}} δευτ. μεταξύ μηνυμάτων',
  'chat.cmd_slowmode_off': 'Η αργή λειτουργία απενεργοποιήθηκε',
  'chat.cmd_slowmode_wait': 'Περιμένετε {{sec}} δευτ. πριν από την αποστολή',
  'chat.cmd_notice_prefix': 'Ανακοίνωση',
  'chat.cmd_notice_off': 'Η ανακοίνωση αφαιρέθηκε για όλους',
  'chat.notice_close_title': 'Κλείσιμο ανακοίνωσης',
  'chat.notice_close_message':
    'Αν την αφαιρέσετε για όλους, η ανακοίνωση θα εξαφανιστεί και από τις οθόνες των άλλων.',
  'chat.notice_close_here': 'Μόνο στην οθόνη μου',
  'chat.notice_close_everyone': 'Αφαίρεση για όλους',
  'chat.system_sender': 'ΣΥΣΤΗΜΑ',
  'chat.bot_unavailable': 'Το BOT είναι διαθέσιμο μόνο σε δωμάτια PRO',
  'chat.bot_processing': 'Το BOT επεξεργάζεται το αίτημα...',
  'chat.bot_busy': 'Στείλτε το ξανά όταν ολοκληρωθεί το τρέχον αίτημα',
  'chat.bot_completed': 'Το αίτημα BOT ολοκληρώθηκε',
  'chat.bot_failed': 'Το BOT δεν μπόρεσε να ολοκληρώσει το αίτημα',
  'chat.bot_no_results':
    'Δεν βρέθηκε κομμάτι που να ταιριάζει. Γράψτε τον τίτλο μαζί με τον καλλιτέχνη',
  'chat.bot_not_run':
    'Δεν εκτέλεσα το αίτημα. Δοκιμάστε κάτι όπως "πρόσθεσε δύο κομμάτια τζαζ" ή "παίξε το επόμενο κομμάτι"',
  'chat.bot_remove_by_number':
    'Για να διαγράψετε μόνο μερικά κομμάτια, γράψτε τους αριθμούς τους, για παράδειγμα "remove track 3"',
  'chat.bot_clear_hint': 'Για να τα διαγράψετε όλα, γράψτε "clear the playlist"',
  'chat.bot_track_missing': 'Δεν υπάρχει κομμάτι με αυτόν τον αριθμό στη λίστα αναπαραγωγής',
  'chat.bot_playlist_missing': 'Αυτή η λίστα αναπαραγωγής δεν είναι διαθέσιμη',
  'chat.bot_cleared': 'Η λίστα αναπαραγωγής άδειασε. Κομμάτια που διαγράφηκαν: {{count}}',
  'chat.bot_list_empty': 'Η λίστα αναπαραγωγής είναι ήδη κενή',
  'chat.bot_playing': 'Ξεκινά η αναπαραγωγή',
  'chat.bot_playing_track': 'Παίζει το κομμάτι {{number}}',
  'chat.bot_paused': 'Η αναπαραγωγή είναι σε παύση',
  'chat.bot_next': 'Μετάβαση στο επόμενο κομμάτι',
  'chat.bot_added_tracks': 'Κομμάτια που προστέθηκαν από το BOT: {{count}}',
  'chat.bot_added_and_playing':
    'Κομμάτια που προστέθηκαν από το BOT: {{count}}. Η αναπαραγωγή ξεκίνησε',
  'chat.bot_rate_limited':
    'Έχετε φτάσει το όριο αιτημάτων BOT. Περιμένετε {{duration}} και δοκιμάστε ξανά',
  'chat.decode_skip_system_message':
    'Δεν είναι δυνατή η αναπαραγωγή αυτού του κομματιού, μετάβαση στο επόμενο κομμάτι.',
  'chat.large_track_playback_system_message':
    'Αυτό το κομμάτι είναι πολύ μεγάλο, οπότε μπορεί να υπάρξουν καθυστερήσεις κατά τη χρήση του.',
  'chat.large_local_track_system_message':
    'Το αρχείο αυτού του κομματιού είναι πολύ μεγάλο και ενδέχεται να μην αναπαράγεται σε ορισμένες συσκευές.',
  'chat.device_track_unavailable_system_message':
    'Αυτή η συσκευή δεν μπορεί να αναπαραγάγει το τρέχον κομμάτι.',
  'chat.system_audio_started_system_message':
    'Η κοινοποίηση ήχου συστήματος ξεκίνησε. Οι άλλες συσκευές τον αναπαράγουν με μικρή καθυστέρηση. Για να αποφύγετε την ηχώ, χαμηλώστε όσο γίνεται τον ήχο του υπολογιστή που κάνει την κοινοποίηση.',
  'chat.system_audio_stopped_system_message':
    'Η κοινοποίηση ήχου συστήματος ολοκληρώθηκε. Δυναμώστε ξανά τον ήχο του υπολογιστή που έκανε την κοινοποίηση, ώστε να λειτουργεί πάλι ως ηχείο.',
  'chat.remote_upload_limited_system_message':
    'Συμπληρώθηκε το όριο αποστολής αρχείων\nΤα απομακρυσμένα μέλη θα ακούσουν όταν ο οικοδεσπότης περιμένει έως μία ώρα και δοκιμάσει ξανά',
  'chat.remote_storage_quota_system_message':
    'Συμπληρώθηκε το όριο απομακρυσμένης κοινοποίησης.\nΤα απομακρυσμένα μέλη θα ακούσουν όταν ο οικοδεσπότης περιμένει έως μία ώρα και δοκιμάσει ξανά.',
  'chat.remote_upload_failed_system_message':
    'Η αποστολή απομακρυσμένου αρχείου απέτυχε\nΤα απομακρυσμένα μέλη θα μπορούν να ακούσουν όταν ο οικοδεσπότης το αναπαραγάγει ξανά',
  'chat.remote_file_too_large_system_message':
    'Αυτό το αρχείο ξεπερνά τα 200 MB και δεν μπορεί να ληφθεί',
  'chat.host_background_system_message':
    'Ο οικοδεσπότης είναι στο παρασκήνιο. Το δωμάτιο μπορεί να είναι ασταθές',
  'chat.host_unresponsive_system_message':
    'Η συσκευή του οικοδεσπότη δεν αποκρίνεται. Το δωμάτιο μπορεί να είναι ασταθές',
  'chat.host_back_system_message': 'Ο οικοδεσπότης επέστρεψε',
  'chat.network_lost_system_message':
    'Αυτή η συσκευή είναι εκτός σύνδεσης. Ελέγξτε τη σύνδεσή σας στο διαδίκτυο',
  'chat.network_back_system_message': 'Η σύνδεση με τον οικοδεσπότη αποκαταστάθηκε',
  'chat.missed_while_disconnected':
    'Τα μηνύματα που στάλθηκαν όσο ήσασταν εκτός σύνδεσης δεν μπορούν να εμφανιστούν',
  'chat.pinned_close': 'Κλείσιμο ανακοίνωσης',
  'chat.cmd_whisper_from': 'Ιδιωτικό μήνυμα από {{name}}',
  'chat.cmd_whisper_to': 'Ιδιωτικό μήνυμα προς {{name}}',
  'chat.preview_whisper_from': 'Ιδιωτικό · {{name}}',
  'chat.preview_whisper_to': 'Ιδιωτικό σε {{name}}',
  'chat.cmd_target_not_found': 'Δεν βρέθηκε το μέλος: {{target}}',
  'chat.cmd_no_permission': 'Δεν διαθέτετε το απαιτούμενο δικαίωμα',
  'chat.not_applied': 'Αυτό που μόλις στείλατε δεν έφτασε στο δωμάτιο\nΔοκιμάστε ξανά σε λίγο',
  'chat.whisper_not_delivered':
    'Ο άλλος συμμετέχων έχει αποσυνδεθεί, γι’ αυτό το ιδιωτικό μήνυμα δεν παραδόθηκε',
  'chat.cmd_self_refused': 'Δεν μπορείτε να χρησιμοποιήσετε αυτή την εντολή στον εαυτό σας',
  'chat.cmd_kick_protected': 'Δεν είναι δυνατή η αφαίρεση του οικοδεσπότη και των διαχειριστών',
  'chat.cmd_kick_protected_pro':
    'Δεν είναι δυνατή η αφαίρεση του κατόχου του δωματίου και των διαχειριστών',
  'chat.cmd_nick_changed': 'Το ψευδώνυμο άλλαξε σε {{name}}',
  'chat.cmd_already_op': 'Υπάρχουν ήδη δικαιώματα διαχειριστή για {{name}}',
  'chat.cmd_not_op': 'Δεν υπάρχουν δικαιώματα διαχειριστή για {{name}}',
  'chat.cmd_op_granted': 'Δόθηκαν δικαιώματα διαχειριστή για {{name}}',
  'chat.cmd_op_revoked': 'Αφαιρέθηκαν τα δικαιώματα διαχειριστή για {{name}}',
  'chat.cmd_op_pro':
    'Στα δωμάτια PRO, ο κάτοχος του δωματίου ορίζει τους διαχειριστές από την καρτέλα Σύνδεση',
  'chat.cmd_help_title': 'Διαθέσιμες εντολές',
  'chat.cmd_help_target_hint':
    '* Ως [μέλος] εισαγάγετε τον αριθμό ή το ψευδώνυμο από το /users (π.χ. #1)',
  'chat.cmd_unknown': 'Άγνωστη εντολή: /{{cmd}}',
  'chat.cmd_usage': 'Χρήση: {{usage}}',
  'chat.cmd_users_title': 'Συνδεδεμένα μέλη',

  'chat.cmd_users_me': 'εγώ',

  // ─── Command usage & description (i18n) ────────────────────────
  'chat.cmd_u_help': '/help',
  'chat.cmd_u_users': '/users',
  'chat.cmd_u_bot': '/bot [αίτημα]',
  'chat.cmd_u_clear': '/clear',
  'chat.cmd_u_screensaver': '/screensaver',
  'chat.cmd_u_filter': '/filter [on | off]',
  'chat.cmd_u_freeze': '/freeze [on | off]',
  'chat.cmd_u_slowmode': '/slowmode [0-60 δευτερόλεπτα]',
  'chat.cmd_u_w': '/w [μέλος] [μήνυμα]',
  'chat.cmd_u_whisper': '/whisper [μέλος] [μήνυμα]',
  'chat.cmd_u_notice': '/notice [μήνυμα | off]',
  'chat.cmd_u_nick': '/nick [νέο όνομα]',
  'chat.cmd_u_kick': '/kick [μέλος]',
  'chat.cmd_u_op': '/op [μέλος]',
  'chat.cmd_u_deop': '/deop [μέλος]',
  'chat.cmd_u_mute': '/mute [μέλος]',
  'chat.cmd_u_unmute': '/unmute [μέλος]',
  'chat.cmd_d_help': 'Λίστα εντολών',
  'chat.cmd_list_aria': 'Λίστα εντολών',
  'chat.cmd_d_users': 'Προβολή συνδεδεμένων μελών',
  'chat.cmd_d_bot': 'Αίτημα στην AI για διαχείριση της λίστας αναπαραγωγής',
  'chat.cmd_d_clear': 'Εκκαθάριση ιστορικού συνομιλίας για όλους',
  'chat.cmd_d_screensaver': 'Άνοιγμα προφύλαξης οθόνης',
  'chat.cmd_d_filter': 'Φίλτρο ακατάλληλων λέξεων',
  'chat.cmd_d_freeze': 'Κλείδωμα συνομιλίας',
  'chat.cmd_d_slowmode': 'Αργή λειτουργία (0\u00a0=\u00a0ανενεργή)',
  'chat.cmd_d_w': 'Ιδιωτικό μήνυμα',
  'chat.cmd_d_notice': 'Ανακοίνωση',
  'chat.cmd_d_nick': 'Αλλαγή ψευδωνύμου (απαιτείται σύνδεση)',
  'chat.cmd_d_kick': 'Αφαίρεση μέλους',
  'chat.cmd_d_op': 'Παραχώρηση δικαιωμάτων διαχειριστή',
  'chat.cmd_d_deop': 'Ανάκληση δικαιωμάτων διαχειριστή',
  'chat.cmd_d_mute': 'Περιορισμός συνομιλίας μέλους',
  'chat.cmd_d_unmute': 'Επαναφορά συνομιλίας μέλους',
  'chat.cmd_u_debug': '/debug',
  'chat.cmd_d_debug': 'Πληροφορίες αποσφαλμάτωσης συστήματος',
  'chat.debug_copied':
    'Οι πληροφορίες αποσφαλμάτωσης αντιγράφηκαν\nΑν εντοπίσατε σφάλμα, στείλτε τις στον προγραμματιστή',
  'chat.seek_to': 'Μετάβαση στο {{time}}',
  'chat.seek_past_end': 'Το κομμάτι διαρκεί λιγότερο από {{time}}',
  'chat.copied': 'Το μήνυμα αντιγράφηκε',
  'chat.copy_hint': 'Πατήστε Enter για να αντιγράψετε αυτό το μήνυμα',

  // ─── YouTube ─────────────────────────────────────────────────────
  'youtube.enter_link': 'Εισαγάγετε σύνδεσμο YouTube',
  'youtube.enter_source': 'Σύνδεσμος YouTube ή όρος αναζήτησης',
  'youtube.enter_link_prompt': 'Εισαγάγετε σύνδεσμο YouTube ή όρο αναζήτησης',
  'youtube.enter_source_placeholder': 'https://youtube.com/…',
  'youtube.watch_together': 'Παρακολούθηση YouTube μαζί',
  'youtube.ready': 'Το YouTube είναι έτοιμο!\nΠατήστε Αναπαραγωγή',
  'youtube.thumbnail': 'Μικρογραφία προεπισκόπησης YouTube',
  'youtube.load_fail':
    'Δεν ήταν δυνατή η φόρτωση του YouTube\nΕλέγξτε τη σύνδεσή σας στο διαδίκτυο',
  'youtube.video_unavailable': 'Το βίντεο δεν είναι διαθέσιμο, μετάβαση στο επόμενο κομμάτι',
  'youtube.device_unavailable': 'Αυτή η συσκευή δεν μπορεί να αναπαραγάγει αυτό το βίντεο',
  'youtube.device_unavailable_next':
    'Αυτή η συσκευή δεν μπορεί να αναπαραγάγει αυτό το βίντεο\nΔοκιμάστε το επόμενο κομμάτι',
  'youtube.video_unplayable': 'Δεν είναι δυνατή η αναπαραγωγή αυτού του βίντεο',
  'youtube.load_timeout': 'Λήξη χρονικού ορίου φόρτωσης του YouTube\nΔοκιμάστε ξανά',
  'youtube.invalid_link': 'Μη έγκυρος σύνδεσμος YouTube',
  'youtube.effects_disabled':
    'Παρακολουθήστε YouTube μαζί\nΤα προηγμένα ηχητικά εφέ είναι απενεργοποιημένα',
  'youtube.enter_link_placeholder': 'Εισαγάγετε σύνδεσμο βίντεο ή λίστας αναπαραγωγής',
  'youtube.enter_source_toast': 'Εισαγάγετε σύνδεσμο YouTube ή όρο αναζήτησης',
  'youtube.fetching_info': 'Φόρτωση πληροφοριών βίντεο...',
  'youtube.fetch_failed': 'Δεν ήταν δυνατή η φόρτωση των πληροφοριών βίντεο',
  'youtube.link_refused':
    'Δεν είναι δυνατή η προσθήκη αυτού του συνδέσμου\nΜπορεί να είναι ιδιωτικός, διαγραμμένος ή να μην επιτρέπεται εκτός YouTube',
  'youtube.playlist_too_long':
    'Η λίστα αναπαραγωγής είναι πολύ μεγάλη\nΜπορούν να προστεθούν έως 5.000 βίντεο',
  'youtube.playlist_name_unknown':
    'Το όνομα της λίστας αναπαραγωγής δεν είναι διαθέσιμο, αλλά μπορεί να προστεθεί',
  'youtube.playlist_refused_video_added':
    'Η λίστα αναπαραγωγής δεν φορτώθηκε, προστίθεται μόνο αυτό το βίντεο',
  'youtube.enter_link_toast': 'Εισαγάγετε σύνδεσμο YouTube',
  'youtube.tap_to_play': 'ΠΑΤΗΣΤΕ ΓΙΑ ΑΝΑΠΑΡΑΓΩΓΗ',
  'youtube.added_to_playlist': 'Προστέθηκε στη λίστα αναπαραγωγής',
  'youtube.search_button': 'Αναζήτηση',
  'youtube.search_prompt': 'Πατήστε Enter ή Αναζήτηση για να βρείτε βίντεο',
  'youtube.search_prompt_long':
    'Πατήστε Enter ή Αναζήτηση για αναζήτηση με τους πρώτους 120 χαρακτήρες',
  'youtube.searching': 'Αναζήτηση στο YouTube...',
  'youtube.search_no_results': 'Δεν βρέθηκαν βίντεο',
  'youtube.search_failed': 'Δεν ήταν δυνατή η αναζήτηση στο YouTube\nΔοκιμάστε ξανά σε λίγο',
  'youtube.search_limited':
    'Η αναζήτηση δεν είναι διαθέσιμη αυτή τη στιγμή\nΕπικολλήστε έναν σύνδεσμο YouTube για να τον προσθέσετε',
  'youtube.search_selected': 'Το επιλεγμένο βίντεο είναι έτοιμο για προσθήκη',
  'youtube.search_results': 'Αποτελέσματα αναζήτησης YouTube',
  'youtube.live_sync_warning': 'Οι ζωντανές μεταδόσεις συγχρονίζονται δύσκολα με ακρίβεια',

  // ─── Network ─────────────────────────────────────────────────────
  'network.disconnected': 'Αποσυνδέθηκε',
  'network.cant_join': 'Δεν βρέθηκε το δωμάτιο.\nΕλέγξτε το δίκτυό σας.',
  'network.session_full': 'Το δωμάτιο είναι γεμάτο',
  'network.session_full_detail':
    'Αυτό το δωμάτιο έχει ήδη το μέγιστο όριο των 100 συνδεδεμένων συσκευών, μαζί με τον οικοδεσπότη.',
  'network.op_granted': 'Τα δικαιώματα διαχειριστή παραχωρήθηκαν',
  'network.op_revoked': 'Τα δικαιώματα διαχειριστή ανακλήθηκαν',
  'network.op_ended_by_login':
    'Μετά τη σύνδεση, δεν υπάρχουν πλέον δικαιώματα διαχειριστή για {{name}}',

  // ─── Toast (dynamic) ────────────────────────────────────────────
  'toast.screensaver_youtube':
    'Η προφύλαξη οθόνης δεν είναι διαθέσιμη κατά την αναπαραγωγή YouTube',
  'toast.device_disconnected': 'Αποσυνδέθηκε: {{name}}',
  'toast.devices_disconnected': 'Συσκευές που αποσυνδέθηκαν: {{count}}',
  'toast.device_conn_error': 'Σφάλμα σύνδεσης για {{name}}',
  'toast.device_kicked': 'Αφαιρέθηκε: {{name}}',
  'toast.physical_device_kicked': 'Αφαιρέθηκε: {{name}}',
  'toast.already_left_room': 'Έχει ήδη αποχωρήσει από το δωμάτιο: {{name}}',
  'toast.administrator_already_revoked': 'Τα δικαιώματα διαχειριστή έχουν ήδη ανακληθεί',
  'toast.remote_decode_device_wait':
    'Μια συσκευή δεν μπόρεσε να αναπαραγάγει αυτό το κομμάτι\nΗ αναπαραγωγή συνεχίζεται στις υπόλοιπες',
  'toast.added_tracks': 'Κομμάτια που προστέθηκαν: {{count}}',
  'toast.tracks_left_out_full':
    'Δεν προστέθηκαν επειδή η λίστα αναπαραγωγής είναι πλήρης: {{count}}',
  'toast.deleted_tracks': 'Κομμάτια που διαγράφηκαν: {{count}}',
  'toast.copied_tracks': 'Κομμάτια που αντιγράφηκαν: {{count}}',
  'toast.moved_tracks': 'Κομμάτια που μετακινήθηκαν: {{count}}',
  'toast.preparing': 'Προετοιμασία: {{name}}',
  'toast.file_save_error': 'Σφάλμα αποθήκευσης αρχείου: {{name}}',
  'toast.preparing_next': 'Προετοιμασία επόμενου κομματιού... ({{name}})',
  'toast.file_read_error': 'Σφάλμα ανάγνωσης αρχείου: {{name}}',
  'toast.host_ended_connection': 'Ο οικοδεσπότης τερμάτισε τη σύνδεση',
  'toast.host_background_blocked':
    'Η συσκευή του οικοδεσπότη είναι στο παρασκήνιο\nΘα έχετε ξανά έλεγχο μόλις ο οικοδεσπότης ανοίξει την εφαρμογή',
  'toast.host_demo_blocked': 'Ο οικοδεσπότης εκτελεί την περιήγηση\nΔοκιμάστε ξανά όταν τελειώσει',
  'toast.host_unresponsive_chat':
    'Δεν ήταν δυνατή η αποστολή του μηνύματος\nΗ συσκευή του οικοδεσπότη δεν αποκρίνεται',
  'toast.host_unresponsive_blocked':
    'Δεν ήταν δυνατή η αποστολή του αιτήματος\nΗ συσκευή του οικοδεσπότη δεν αποκρίνεται',
  'toast.host_audio_stopped':
    'Ο ήχος έχει σταματήσει στη συσκευή του οικοδεσπότη\nΗ αναπαραγωγή θα ξεκινήσει μόλις ο οικοδεσπότης επαναφέρει τον ήχο',
  'toast.offline_chat':
    'Δεν ήταν δυνατή η αποστολή του μηνύματος\nΕλέγξτε τη σύνδεσή σας στο διαδίκτυο',
  'toast.offline_blocked':
    'Δεν ήταν δυνατή η αποστολή του αιτήματος\nΕλέγξτε τη σύνδεσή σας στο διαδίκτυο',
  'toast.announcement_available': 'Νέα ανακοίνωση\nΕλέγξτε το πλαίσιο συνομιλίας',

  // ─── Toast (static) ─────────────────────────────────────────────
  'toast.copy_failed': 'Η αντιγραφή απέτυχε',
  'toast.email_copied': 'Η διεύθυνση email αντιγράφηκε!',
  'toast.settings_sync_enabled': 'Ο συγχρονισμός ρυθμίσεων είναι ενεργός',
  'toast.settings_sync_admin_required':
    'Ο συγχρονισμός ρυθμίσεων είναι ενεργός\nΓια αυτή τη συσκευή, κλείστε τον στις Ρυθμίσεις',
  'toast.language_load_failed':
    'Δεν ήταν δυνατή η φόρτωση της γλώσσας\nΕλέγξτε τη σύνδεσή σας στο διαδίκτυο',
  'toast.virtual_bass_on': 'Τα εικονικά μπάσα είναι ενεργά',
  'toast.virtual_bass_off': 'Τα εικονικά μπάσα είναι ανενεργά',
  'toast.virtual_treble_on': 'Τα εικονικά πρίμα είναι ενεργά',
  'toast.virtual_treble_off': 'Τα εικονικά πρίμα είναι ανενεργά',
  'toast.virtual_surround_on': 'Το εικονικό surround είναι ενεργό',
  'toast.virtual_surround_off': 'Το εικονικό surround είναι ανενεργό',
  'toast.virtual_effects_off': 'Όλα τα εικονικά εφέ είναι ανενεργά',
  'toast.media_management_required': 'Απαιτείται δικαίωμα διαχείρισης πολυμέσων',
  'toast.playback_control_required': 'Απαιτείται δικαίωμα ελέγχου αναπαραγωγής',
  'toast.member_management_required': 'Απαιτείται δικαίωμα αφαίρεσης μελών',
  'toast.chat_notice_required': 'Απαιτείται δικαίωμα δημοσίευσης ανακοινώσεων συνομιλίας',
  'toast.room_owner_required': 'Μόνο ο κάτοχος του δωματίου μπορεί να το αλλάξει',
  'toast.media_management_checking':
    'Ελέγχεται το δικαίωμα διαχείρισης πολυμέσων\nΔοκιμάστε ξανά σε λίγο',
  'toast.playback_control_checking':
    'Ελέγχεται το δικαίωμα ελέγχου αναπαραγωγής\nΔοκιμάστε ξανά σε λίγο',
  'toast.member_management_checking':
    'Ελέγχεται το δικαίωμα αφαίρεσης μελών\nΔοκιμάστε ξανά σε λίγο',
  'toast.chat_notice_checking':
    'Ελέγχεται το δικαίωμα δημοσίευσης ανακοινώσεων συνομιλίας\nΔοκιμάστε ξανά σε λίγο',
  'toast.admin_permission_checking': 'Ελέγχονται τα δικαιώματα διαχειριστή\nΔοκιμάστε ξανά σε λίγο',
  'toast.room_owner_checking':
    'Ελέγχονται τα δικαιώματα του κατόχου του δωματίου\nΔοκιμάστε ξανά σε λίγο',
  'toast.host_checking': 'Ελέγχονται τα δικαιώματα του οικοδεσπότη\nΔοκιμάστε ξανά σε λίγο',
  'toast.system_audio_owner_required':
    'Μόνο ο οικοδεσπότης μπορεί να κοινοποιήσει ήχο συστήματος\nΧρησιμοποιήστε την καρτέλα που άνοιξε το δωμάτιο',
  'toast.host_setting_required': 'Μόνο ο οικοδεσπότης μπορεί να αλλάξει αυτή τη ρύθμιση',
  'toast.no_tracks': 'Δεν υπάρχουν κομμάτια για αναπαραγωγή',
  'toast.add_media_to_play': 'Προσθέστε πολυμέσα',
  'toast.no_invite_code': 'Δεν υπάρχει ακόμα κωδικός πρόσκλησης',
  'toast.cant_select_file': 'Δεν είναι δυνατή η επιλογή αρχείου',
  'toast.unsupported_files_excluded': 'Μη υποστηριζόμενα αρχεία που παραλείφθηκαν: {{count}}',
  'toast.oversized_files_excluded': 'Αρχεία άνω των 200 MB που παραλείφθηκαν: {{count}}',
  'toast.no_supported_audio_files':
    'Δεν υπάρχουν υποστηριζόμενα αρχεία ήχου για προσθήκη\nΕπιλέξτε ένα αρχείο όπως mp3, m4a ή wav',
  'toast.folders_not_added':
    'Δεν είναι δυνατή η προσθήκη φακέλων\nΕπιλέξτε τα αρχεία μέσα στον φάκελο',
  'dialog.large_room_file.title': 'Κοινοποίηση αρχείων σε μεγάλο δωμάτιο',
  'dialog.large_room_file.message':
    'Στο ίδιο δίκτυο υπάρχουν περισσότερες από 8 συσκευές μελών, γι’ αυτό τα αρχεία στέλνονται μέσω διακομιστή στο διαδίκτυο. Αυτό μπορεί να διαρκέσει περισσότερο.\n\nΣυνέχεια;',
  'dialog.continue': 'Συνέχεια',
  'toast.sync_reset': 'Ο χειροκίνητος συγχρονισμός επανήλθε στο 0',
  'toast.stop_sent': 'Το αίτημα διακοπής στάλθηκε',
  'toast.hprecision_sync': 'Προετοιμασία ήχου…',
  'toast.file_ready': 'Το αρχείο είναι έτοιμο!\nΠατήστε Αναπαραγωγή',
  'toast.file_ready_too_large_for_some':
    'Το αρχείο είναι έτοιμο!\nΚάποια μέλη δεν μπορούν να το λάβουν, επειδή ξεπερνά τα 200 MB',
  'toast.many_local_participants':
    'Στο ίδιο δίκτυο υπάρχουν πάνω από 8 συσκευές μελών\nΑπό το επόμενο αρχείο και μετά, τα αρχεία μπορεί να φτάνουν σε αυτά πιο αργά',
  'toast.sync_not_in_system_audio':
    'Ο συγχρονισμός δεν είναι διαθέσιμος κατά την κοινοποίηση ήχου συστήματος',
  'toast.sync_not_ready': 'Δεν είναι ακόμα έτοιμο\nΔοκιμάστε ξανά σε λίγο',
  'toast.sync_no_media':
    'Δεν υπάρχουν πολυμέσα για συγχρονισμό\nΕπιλέξτε πρώτα κάτι για αναπαραγωγή',
  'toast.track_unplayable_here':
    'Αυτή η συσκευή δεν μπορεί να αναπαραγάγει το τρέχον κομμάτι\nΣυνδεθείτε ξανά στο δωμάτιο για να δοκιμάσετε πάλι',
  'toast.host_ad': 'Ο οικοδεσπότης φαίνεται να παρακολουθεί διαφήμιση',
  'toast.yt_sync_start': 'Συγχρονισμός...',
  'toast.yt_rendezvous_start': 'Ευθυγράμμιση με τον οικοδεσπότη...',
  'toast.yt_rendezvous_done': 'Ο συγχρονισμός ολοκληρώθηκε',
  'toast.yt_rendezvous_host_paused':
    'Η αναπαραγωγή του οικοδεσπότη είναι σε παύση· προσαρμόστηκε μόνο η θέση',
  'toast.yt_rendezvous_no_data':
    'Δεν υπάρχουν ακόμα δεδομένα αναπαραγωγής οικοδεσπότη\nΔοκιμάστε ξανά σε λίγο',
  'toast.yt_rendezvous_timeout': 'Ο συγχρονισμός απέτυχε\nΔοκιμάστε ξανά σε λίγο',
  'toast.yt_manual_sync_prompt':
    'Μόλις έγινε προσπάθεια αυτόματου συγχρονισμού\nΑν εξακολουθεί να υπάρχει καθυστέρηση, ρυθμίστε τώρα την τιμή',
  'toast.playlist_ended': 'Το τελευταίο στοιχείο πολυμέσων ολοκληρώθηκε',
  'toast.connection_closing': 'Η σύνδεση χάθηκε και η ρύθμιση δεν συγχρονίστηκε',
  'toast.host_changed_setting': 'Η ένταση ή τα ηχητικά εφέ του δωματίου άλλαξαν',
  'toast.session_mismatch': 'Η μεταφορά αρχείου θα επαναληφθεί',

  // ─── Transfer ────────────────────────────────────────────────────
  'transfer.demo_loading': 'Φόρτωση δοκιμαστικού κομματιού από τον διακομιστή...',
  'transfer.demo_loaded': 'Το δοκιμαστικό κομμάτι είναι έτοιμο',
  'transfer.demo_load_fail': 'Η φόρτωση της περιήγησης απέτυχε\nΔοκιμάστε ξανά σε λίγο',
  'transfer.demo_loading_short': 'Φόρτωση δοκιμαστικού κομματιού...',
  'transfer.file_requesting': 'Αίτημα αρχείου...',
  'transfer.file_sending': 'Αποστολή αρχείου…',
  'transfer.file_wait': 'Αναμονή για το αρχείο...\nΠεριμένετε',
  // Remote file sharing (R2-backed transfer)
  'share.remote.uploading': 'Αποστολή αρχείου...',
  'share.remote.upload_ready': 'Η απομακρυσμένη κοινοποίηση είναι έτοιμη',
  'share.remote.waiting': 'Αναμονή για απομακρυσμένο αρχείο...',
  'share.remote.downloading': 'Λήψη απομακρυσμένου αρχείου...',
  'share.remote.upload_failed': 'Η απομακρυσμένη κοινοποίηση αρχείου απέτυχε: {{msg}}',
  'share.remote.retry_message':
    'Τα απομακρυσμένα μέλη δεν ακούν αυτό το κομμάτι. Να γίνει νέα προσπάθεια;',
  'share.remote.timeout': 'Έληξε ο χρόνος απομακρυσμένης κοινοποίησης αρχείου',
  'share.remote.too_large': 'Το αρχείο είναι πολύ μεγάλο (έως 200 MB)',
  'share.remote.network_error': 'Σφάλμα δικτύου κατά την απομακρυσμένη κοινοποίηση',
  'share.remote.download_network_error':
    'Σφάλμα δικτύου κατά τη λήψη του αρχείου\nΣυνδεθείτε ξανά στο δωμάτιο για να δοκιμάσετε πάλι',
  'share.remote.rate_limited':
    'Πάρα πολλές αποστολές απομακρυσμένης κοινοποίησης\nΔοκιμάστε ξανά σε λίγο',
  'share.remote.upload_limited':
    'Συμπληρώθηκε το όριο αποστολής αρχείων\nΠεριμένετε έως μία ώρα και δοκιμάστε ξανά',
  'share.remote.quota_reached':
    'Συμπληρώθηκε το όριο χώρου απομακρυσμένης κοινοποίησης\nΠεριμένετε έως μία ώρα και δοκιμάστε ξανά',
  'share.remote.expired':
    'Ο σύνδεσμος απομακρυσμένου αρχείου έληξε\nΣυνδεθείτε ξανά στο δωμάτιο για να δοκιμάσετε πάλι',
  'share.remote.unavailable': 'Η απομακρυσμένη κοινοποίηση απέτυχε\nΔοκιμάστε ξανά σε λίγο',
  'transfer.preload_fail':
    'Δεν ήταν δυνατή η φόρτωση του κομματιού\nΗ μεταφορά αρχείου θα επαναληφθεί',
  'transfer.download_finishing': 'Ολοκλήρωση λήψης...',
  'transfer.preparing_next': 'Προετοιμασία επόμενου κομματιού...',
  'transfer.preparation_delayed':
    'Η προετοιμασία καθυστερεί...\nΖητείται ξανά το αρχείο από τον οικοδεσπότη',
  'transfer.receiving': 'Λήψη...',
  'transfer.check_conn_type': 'Έλεγχος σύνδεσης...',
  'transfer.preload_pending': 'Αναμονή προφόρτωσης: {{name}}',
  'transfer.preparing_name': 'Προετοιμασία: {{name}}',
  'transfer.recovery_failed':
    'Η λήψη του αρχείου απέτυχε\nΣυνδεθείτε ξανά στο δωμάτιο για να δοκιμάσετε πάλι',
  'transfer.source_unreadable':
    'Δεν είναι δυνατή η ανάγνωση του αρχείου για τα μέλη\nΠροσθέστε ξανά το κομμάτι',

  // ─── Error ───────────────────────────────────────────────────────
  'error.https_required': 'Απαιτείται HTTPS: λειτουργεί μόνο με ασφαλή σύνδεση',
  'error.browser_update': 'Ενημερώστε τον φυλλομετρητή σας σε πρόσφατη έκδοση.',
  'error.load_failed': 'Η φόρτωση απέτυχε: {{msg}}',
  'error.track_unplayable': 'Δεν είναι δυνατή η αναπαραγωγή αυτού του κομματιού',
  'error.long_file_format':
    'Αυτή η συσκευή δεν μπορεί να αναπαραγάγει μεγάλα σε διάρκεια αρχεία αυτής της μορφής\nΤα αρχεία MP3, FLAC, WAV και AAC μπορούν να αναπαραχθούν',
  'error.audio_decode_fail': 'Δεν ήταν δυνατή η αναπαραγωγή του κομματιού',
  'error.all_tracks_failed': 'Δεν υπάρχουν αναπαραγώγιμα κομμάτια στη λίστα',
  'error.audio_engine_prepare': 'Δεν ήταν δυνατή η προετοιμασία της μηχανής ήχου',
  'error.session_create_fail': 'Δεν ήταν δυνατή η δημιουργία δωματίου',
  'error.network_generic': 'Παρουσιάστηκε σφάλμα δικτύου',

  'error.session_handshake_failed':
    'Δεν ήταν δυνατή η ολοκλήρωση της σύνδεσης στο δωμάτιο. Ανανεώστε και τις δύο συσκευές και δοκιμάστε ξανά.',
  'error.host_unreachable':
    'Δεν ήταν δυνατή η σύνδεση με τη συσκευή του οικοδεσπότη\nΔοκιμάστε άλλο δίκτυο ή ζητήστε από τον οικοδεσπότη να ανοίξει την εφαρμογή',
  'error.host_disconnected': 'Η σύνδεση με τον οικοδεσπότη διακόπηκε',
  'error.host_conn_error': 'Παρουσιάστηκε σφάλμα κατά τη σύνδεση με τον οικοδεσπότη',
  'error.connect_failed': 'Η σύνδεση απέτυχε',
  'error.peer_not_ready': 'Η σύνδεση των συσκευών δεν είναι ακόμα έτοιμη',
  'error.network_init_failed': 'Η αρχικοποίηση δικτύου απέτυχε',
  'error.no_host_id': 'Δεν βρέθηκε ID οικοδεσπότη',
  'error.peer_unavailable': 'Δεν βρέθηκε το δωμάτιο\nΕλέγξτε ξανά τον κωδικό',
  'error.host_left':
    'Ο οικοδεσπότης φαίνεται να αποχώρησε από το δωμάτιο\nΑν ο οικοδεσπότης ανοίξει νέο δωμάτιο, συμμετάσχετε με τον νέο κωδικό',
  'error.host_away': 'Ο οικοδεσπότης δεν είναι συνδεδεμένος αυτή τη στιγμή\nΔοκιμάστε ξανά σε λίγο',
  'error.network_issue': 'Υπάρχει πρόβλημα δικτύου\nΕλέγξτε τη σύνδεσή σας στο διαδίκτυο',
  'error.signal_server_fail':
    'Δεν υπάρχει σύνδεση με τον διακομιστή δωματίου\nΔοκιμάστε ξανά σε λίγο',
  'error.service_maintenance': 'Η υπηρεσία βρίσκεται σε συντήρηση\nΔοκιμάστε ξανά σε λίγο',
  'error.server_disconnected': 'Η σύνδεση με τον διακομιστή διακόπηκε',
  'error.session_id_unavailable': 'Το ID δωματίου δεν είναι διαθέσιμο\nΔοκιμάστε ξανά',
  'error.webrtc_failed':
    'Δεν ήταν δυνατή η σύνδεση των συσκευών\nΔοκιμάστε άλλο δίκτυο ή φυλλομετρητή',
  'error.browser_unsupported':
    'Αυτός ο φυλλομετρητής δεν υποστηρίζει συνδέσεις σε πραγματικό χρόνο\nΔοκιμάστε την τελευταία έκδοση Chrome ή Safari',
  'error.ssl_required': 'Απαιτείται ασφαλής σύνδεση (HTTPS)',
  'error.room_password_required': 'Αυτό το δωμάτιο απαιτεί κωδικό πρόσβασης.',
  'error.room_password_invalid': 'Ο κωδικός πρόσβασης δωματίου δεν ταιριάζει.',

  // ─── Dialog ──────────────────────────────────────────────────────
  'dialog.file_drop.title': 'Προσθήκη τοπικών αρχείων',
  'dialog.file_drop.message': 'Προσθήκη αρχείων: {{count}};',
  'dialog.file_drop.unsupported_notice':
    'Μη υποστηριζόμενα αρχεία που δεν θα προστεθούν: {{count}}.',
  'dialog.file_drop.folder_notice': 'Οι φάκελοι δεν θα προστεθούν.',
  'dialog.return_home_title': 'Αποχώρηση από το δωμάτιο',
  'dialog.return_home_msg': 'Επιστροφή στην οθόνη έναρξης;',
  'dialog.return_home_detail': 'Θα αποσυνδεθείτε από το τρέχον δωμάτιο.',
  'dialog.return_home_host_detail':
    'Αν αποχωρήσετε, το δωμάτιο θα κλείσει και όλοι θα αποσυνδεθούν.',
  'dialog.return_home_uploads': 'Αποστολές κομματιών που θα ακυρωθούν: {{count}}.',
  'dialog.leaving_session': 'Αποχώρηση από το δωμάτιο...',
  'dialog.refreshing_session': 'Ανανέωση συνεδρίας...',
  'dialog.background_resume_title': 'Η εφαρμογή πέρασε για λίγο στο παρασκήνιο',
  'dialog.audio_recovery_title': 'Ο ήχος σταμάτησε απροσδόκητα',
  'dialog.audio_recovery_message':
    'Δεν ακούγεται ήχος από αυτή τη συσκευή. Πατήστε το κουμπί παρακάτω για επαναφορά του ήχου. Το δωμάτιο θα παραμείνει συνδεδεμένο.',
  'dialog.audio_recovery_action': 'Επαναφορά ήχου',
  'dialog.background_resume_message':
    'Αν ο συγχρονισμός δεν είναι σωστός ή δεν αναπαράγεται ήχος, κλείστε εντελώς την εφαρμογή και ανοίξτε την ξανά.',
  'dialog.background_resume_host_message':
    'Αν ο συγχρονισμός δεν είναι σωστός ή δεν αναπαράγεται ήχος, κάντε παύση και ξεκινήστε ξανά την αναπαραγωγή.\nΑν κλείσετε την εφαρμογή, το δωμάτιο θα κλείσει και όλοι θα αποσυνδεθούν.',
  'dialog.background_resume_sync_fallback_message':
    'Αν ο συγχρονισμός δεν είναι σωστός ή δεν αναπαράγεται ήχος, κλείστε εντελώς την εφαρμογή και ανοίξτε την ξανά.',
  'dialog.got_it': 'Κατάλαβα',
  'dialog.continue_using': 'Συνέχεια',
  'dialog.leave_session': 'Αποχώρηση',
  'dialog.host_unresponsive_title': 'Καμία απόκριση από τη συσκευή του οικοδεσπότη',
  'dialog.host_unresponsive_message':
    'Ελέγξτε αν το MUSIXQUARE είναι ανοιχτό στη συσκευή του οικοδεσπότη.\nΜπορείτε να συνεχίσετε να περιμένετε ή να αποχωρήσετε από το δωμάτιο.',
  'dialog.offline_message':
    'Ελέγξτε τη σύνδεσή σας στο διαδίκτυο.\nΜπορείτε να συνεχίσετε να περιμένετε ή να αποχωρήσετε από το δωμάτιο.',
  'dialog.keep_waiting': 'Συνέχιση αναμονής',
  'dialog.keep_open_title': 'Κρατήστε την εφαρμογή ανοιχτή',
  'dialog.keep_open_message':
    'Τα κομμάτια YouTube μπορεί να σταματήσουν ή να χάσουν τον συγχρονισμό αν αλλάξετε εφαρμογή ή σβήσει η οθόνη.\nΑν η συσκευή του οικοδεσπότη περάσει στο παρασκήνιο, μπορεί να σταματήσει όλο το δωμάτιο.',
  'dialog.keep_open_message_pro':
    'Τα κομμάτια YouTube μπορεί να σταματήσουν ή να χάσουν τον συγχρονισμό αν αλλάξετε εφαρμογή ή σβήσει η οθόνη.',
  'dialog.sw_update_title': 'Ενημέρωση',
  'dialog.sw_update_msg': 'Μια νέα έκδοση είναι έτοιμη\nΑνανεώστε για ενημέρωση',
  'dialog.sw_update_apply': 'Εφαρμογή',
  'dialog.sw_update_apply_msg': 'Μια νέα έκδοση είναι έτοιμη.\nΗ εφαρμογή θα ανανεώσει τη σελίδα.',
  'dialog.sw_update_room_host_msg':
    'Μια νέα έκδοση είναι έτοιμη.\nΓια να την εφαρμόσετε, πρέπει να ανοίξετε ξανά το δωμάτιο.',
  'dialog.sw_update_room_guest_msg':
    'Μια νέα έκδοση είναι έτοιμη.\nΓια να την εφαρμόσετε, πρέπει να συνδεθείτε ξανά στο δωμάτιο.',
  'dialog.feature_refresh_title': 'Απαιτείται ανανέωση',
  'dialog.feature_refresh_msg':
    'Το MUSIXQUARE ενημερώθηκε.\nΑνανεώστε τη σελίδα για να συνεχίσετε να το χρησιμοποιείτε κανονικά.',
  'dialog.feature_refresh_offline_msg':
    'Υπάρχει πρόβλημα δικτύου.\nΕλέγξτε τη σύνδεσή σας στο διαδίκτυο.',
  'dialog.feature_refresh_room_host_note': 'Μετά την ανανέωση, πρέπει να ανοίξετε ξανά το δωμάτιο.',
  'dialog.feature_refresh_room_guest_note':
    'Μετά την ανανέωση, πρέπει να συνδεθείτε ξανά στο δωμάτιο.',
  'dialog.reconnect_ask': 'Θέλετε να συνδεθείτε ξανά;',
  'dialog.host_lost_msg':
    'Ο οικοδεσπότης αποχώρησε από το δωμάτιο ή διακόπηκε η σύνδεση στο διαδίκτυο.',
  'dialog.last_message_unconfirmed': 'Το τελευταίο σας μήνυμα ίσως δεν παραδόθηκε',
  'dialog.reconnect': 'Επανασύνδεση',
  'dialog.go_back': 'Επιστροφή',
  'dialog.step_next': 'Επόμενο',
  'dialog.step_back': 'Πίσω',
  'dialog.room_password_title': 'Εισαγάγετε κωδικό πρόσβασης δωματίου',
  'dialog.room_password_msg': 'Απαιτείται κωδικός πρόσβασης για συμμετοχή σε αυτό το δωμάτιο.',
  'dialog.room_password_retry_msg': 'Ο κωδικός πρόσβασης δεν ταιριάζει',
  'dialog.room_password_timeout_msg':
    'Έληξε το χρονικό όριο σύνδεσης. Εισαγάγετε ξανά τον κωδικό πρόσβασης.',
  'dialog.room_password_placeholder': 'Οκταψήφιος κωδικός πρόσβασης',
  'dialog.room_password_rate_limited':
    'Εισαγάγατε λάθος κωδικό πρόσβασης πάρα πολλές φορές\nΔοκιμάστε ξανά σε {{count}} λεπ',
  'dialog.room_password_rate_limited_later':
    'Εισαγάγατε λάθος κωδικό πρόσβασης πάρα πολλές φορές\nΔοκιμάστε ξανά σε λίγο',
  'dialog.session_lost_msg':
    'Η εφαρμογή τέθηκε σε αναστολή ή έχασε τη σύνδεση, επομένως αυτή η συσκευή αποσυνδέθηκε από τις υπόλοιπες. Κάντε επανεκκίνηση για να ανοίξετε νέο δωμάτιο.',
  'dialog.session_lost_guest_msg':
    'Η εφαρμογή τέθηκε σε αναστολή ή έχασε τη σύνδεση, επομένως αυτή η συσκευή αποσυνδέθηκε από τις υπόλοιπες. Κάντε επανεκκίνηση για να συμμετάσχετε ξανά σε αυτό το δωμάτιο.',
  'dialog.session_lost_btn': 'Επανεκκίνηση',

  // ─── PRO Rooms ──────────────────────────────────────────────
  // English fallback for the new PRO account confirmation copy.
  'pro.activation_account_title': 'Επιλέξτε λογαριασμό για αυτό το δωμάτιο PRO',
  'pro.activation_account_message': 'Να καταχωριστεί αυτό το δωμάτιο στον λογαριασμό «{{name}}»;',
  'pro.activation_account_login_message':
    'Συνδεθείτε στον λογαριασμό στον οποίο θέλετε να καταχωριστεί αυτό το δωμάτιο.',
  'pro.activation_account_continue': 'Καταχώριση',
  'pro.activation_account_switch': 'Άλλος λογαριασμός',
  'pro.activation_account_unavailable':
    'Δεν ήταν δυνατή η επαλήθευση του λογαριασμού σας. Δοκιμάστε ξανά σε λίγο.',
  'pro.claim_retry_title': 'Νέα δοκιμή του συνδέσμου PRO;',
  'pro.claim_retry_message':
    'Η σύνδεση διακόπηκε. Ο σύνδεσμος παραμένει ασφαλής σε αυτή την οθόνη, ώστε να δοκιμάσετε ξανά.',
  'pro.claim_unavailable_title': 'Αυτός ο σύνδεσμος δεν μπορεί πλέον να χρησιμοποιηθεί',
  'pro.claim_login_title': 'Συνδεθείτε πρώτα',
  'pro.claim_login_button': 'Σύνδεση',
  'pro.claim_login_message':
    'Συνδεθείτε με τον λογαριασμό που θα κατέχει αυτό το δωμάτιο PRO και ολοκληρώστε τη ρύθμιση ψευδωνύμου. Όσο συνεχίζετε, ο σύνδεσμος διατηρείται μόνο στη μνήμη αυτής της καρτέλας.',
  'pro.claim_popup_blocked_message':
    'Ο φυλλομετρητής απέκλεισε το παράθυρο σύνδεσης. Επιτρέψτε τα αναδυόμενα παράθυρα για το MUSIXQUARE και δοκιμάστε ξανά.',
  'pro.claim_existing_account_title': 'Συνδεθείτε με τον καθορισμένο λογαριασμό',
  'pro.claim_existing_account_message':
    'Αυτός ο σύνδεσμος αντιστοιχεί σε λογαριασμό MUSIXQUARE που έχει ήδη ψευδώνυμο. Επιλέξτε τον λογαριασμό Google που έχει οριστεί για αυτόν τον σύνδεσμο.',
  'pro.claim_choose_account_button': 'Άλλος λογαριασμός',
  'pro.claim_account_capacity_title': 'Αυτός ο λογαριασμός δεν μπορεί να συνδέσει άλλο δωμάτιο',
  'pro.claim_account_capacity_message':
    'Κάθε λογαριασμός μπορεί να συνδεθεί με ένα μόνο δωμάτιο PRO. Ανοίξτε ξανά αυτόν τον σύνδεσμο με άλλον λογαριασμό που δεν έχει δωμάτιο PRO.',
  'pro.claim_account_capacity_contact_message':
    'Κάθε λογαριασμός μπορεί να συνδεθεί με ένα μόνο δωμάτιο PRO. Αν χρειάζεστε βοήθεια, γράψτε στο contact@musixquare.com.',
  'pro.claim_failed_title': 'Δεν ήταν δυνατή η ολοκλήρωση του αιτήματος',
  'pro.claim_failed_message':
    'Για λόγους ασφαλείας, ο σύνδεσμος δεν χρησιμοποιήθηκε ξανά. Αν χρειάζεστε νέο σύνδεσμο, γράψτε στο contact@musixquare.com.',
  'pro.new_link_message':
    'Ο σύνδεσμος έληξε ή έχει ήδη χρησιμοποιηθεί. Αν χρειάζεστε νέο σύνδεσμο, γράψτε στο contact@musixquare.com.',
  'pro.not_ready_title': 'Αυτό το δωμάτιο PRO δεν είναι ακόμα έτοιμο',
  'pro.not_ready_message': 'Πρέπει πρώτα να το ενεργοποιήσει ο κάτοχος του δωματίου.',
  'pro.suspended_title': 'Αυτό το δωμάτιο PRO δεν είναι διαθέσιμο',
  'pro.suspended_message':
    'Ζητήστε βοήθεια από τον κάτοχο του δωματίου. Αν το δωμάτιο είναι δικό σας, γράψτε στο contact@musixquare.com.',
  'pro.suspended_link_message':
    'Αυτός ο σύνδεσμος δεν μπορεί πλέον να χρησιμοποιηθεί. Αν χρειάζεστε νέο σύνδεσμο, γράψτε στο contact@musixquare.com.',
  'pro.loading': 'Φόρτωση δωματίου PRO...',
  'pro.reconnecting': 'Επανασύνδεση...',
  'pro.connecting_server': 'Σύνδεση με τον διακομιστή...',
  'pro.pin_title': 'Εισαγάγετε κωδικό πρόσβασης δωματίου',
  'pro.pin_message': 'Εισαγάγετε τον οκταψήφιο κωδικό πρόσβασης αυτού του δωματίου PRO.',
  'pro.pin_retry_message': 'Ο κωδικός πρόσβασης δεν είναι σωστός',
  'pro.pin_owner_login': 'Σύνδεση ως κάτοχος του δωματίου',
  'pro.pin_owner_login_other_account':
    'Αυτός ο λογαριασμός δεν μπορεί να μπει χωρίς τον κωδικό πρόσβασης',
  'pro.pin_change_title': 'Αλλαγή κωδικού πρόσβασης δωματίου',
  'pro.pin_change_message': 'Ορίστε νέο οκταψήφιο κωδικό πρόσβασης.',
  'pro.pin_changed': 'Ο κωδικός πρόσβασης δωματίου άλλαξε',
  'pro.pin_enable_title': 'Ορισμός κωδικού πρόσβασης δωματίου',
  'pro.pin_enabled': 'Ο κωδικός πρόσβασης δωματίου ορίστηκε',
  'pro.pin_members_title': 'Τι να γίνει με τα τρέχοντα μέλη;',
  'pro.pin_members_keep': 'Να μείνουν όλοι',
  'pro.pin_members_keep_detail':
    'Μόνο οι συσκευές που συνδέονται ξανά ή για πρώτη φορά θα χρειαστεί να εισαγάγουν τον κωδικό πρόσβασης.',
  'pro.pin_members_reenter': 'Όλοι συνδέονται ξανά',
  'pro.pin_members_reenter_detail':
    'Όλοι θα πρέπει να συνδεθούν ξανά, μαζί με τις άλλες συσκευές σας. Συνιστάται για να αφαιρέσετε με μία κίνηση άτομα που δεν γνωρίζετε.',
  'pro.pin_enabled_removed_title': 'Ορίστηκε κωδικός πρόσβασης δωματίου',
  'pro.pin_enabled_removed_message':
    'Ο κάτοχος του δωματίου όρισε κωδικό πρόσβασης για αυτό το δωμάτιο. Εισαγάγετέ τον για να συνδεθείτε ξανά.',
  'pro.pin_changed_removed_title': 'Άλλαξε ο κωδικός πρόσβασης δωματίου',
  'pro.pin_changed_removed_message':
    'Ο κάτοχος του δωματίου άλλαξε τον κωδικό πρόσβασης. Εισαγάγετε τον νέο κωδικό για να συνδεθείτε ξανά.',
  'pro.pin_owner_removed_message':
    'Ορίστηκε νέος κωδικός πρόσβασης δωματίου από άλλη συσκευή σας, οπότε και αυτή η συσκευή βγήκε από το δωμάτιο. Ως κάτοχος του δωματίου μπορείτε να συνδεθείτε ξανά χωρίς κωδικό πρόσβασης.',
  'pro.removed_title': 'Αφαιρεθήκατε από το δωμάτιο',
  'pro.removed_message':
    'Ο κάτοχος του δωματίου ή ένας διαχειριστής σάς αφαίρεσε από αυτό το δωμάτιο.',
  'pro.device_removed_message':
    'Μια άλλη συσκευή συνδεδεμένη στον λογαριασμό σας αποσύνδεσε αυτή τη συσκευή από το δωμάτιο.',
  'pro.owner_only': 'Μόνο ο κάτοχος του δωματίου μπορεί να το κάνει',
  'pro.transfer_done_title': 'Είστε πλέον ο κάτοχος αυτού του δωματίου',
  'pro.transfer_done_message':
    'Ο κωδικός πρόσβασης του δωματίου είναι απενεργοποιημένος, οπότε μπορεί να συνδεθεί όποιος έχει τον κωδικό πρόσκλησης. Αν χρειάζεται, ορίστε κωδικό πρόσβασης δωματίου από την καρτέλα Σύνδεση.',
  'pro.connect_failed': 'Δεν ήταν δυνατή η σύνδεση στο δωμάτιο PRO',
  'pro.maintenance_notice': 'Η υπηρεσία βρίσκεται σε συντήρηση',
  'pro.track_load_failed': 'Δεν ήταν δυνατή η φόρτωση του κομματιού',
  'pro.room_full': 'Αυτό το δωμάτιο PRO είναι γεμάτο',
  'pro.room_full_detail':
    'Δέχεται έως 100 συσκευές, μαζί με τη συσκευή του κατόχου\nΜία θέση είναι πάντα δεσμευμένη για τον κάτοχο',
  'pro.join_rate_limited': 'Πάρα πολλές προσπάθειες σύνδεσης\nΔοκιμάστε ξανά σε {{count}} λεπ',
  'pro.join_rate_limited_later': 'Πάρα πολλές προσπάθειες σύνδεσης\nΔοκιμάστε ξανά σε λίγο',
  'pro.active_tab_title': 'Υπάρχει ακόμα προηγούμενη σύνδεση',
  'pro.active_tab_message':
    'Αν συνεχίσετε εδώ, η προηγούμενη σύνδεση θα τερματιστεί. Θα τερματιστούν επίσης οι αποστολές και η κοινοποίηση ήχου συστήματος που γίνονται εκεί.',
  'pro.active_tab_replaced': 'Αυτό το δωμάτιο PRO είναι ήδη ανοιχτό σε άλλη καρτέλα',
  'pro.use_this_tab': 'Συνέχεια εδώ',
  'pro.upload.retry_unavailable':
    'Η αποστολή δεν μπορεί πλέον να ολοκληρωθεί. Ξεκινήστε νέα αποστολή.',
  'pro.upload.failed_retryable': 'Δεν ήταν δυνατή η ολοκλήρωση της αποστολής. Δοκιμάστε ξανά.',
  'pro.upload.maintenance': 'Η υπηρεσία βρίσκεται σε συντήρηση. Δοκιμάστε ξανά σε λίγο.',
  'pro.upload.empty_file': 'Δεν είναι δυνατή η αποστολή κενού αρχείου.',
  'pro.upload.file_too_large': 'Έγινε υπέρβαση του ορίου των 200 MB ανά αρχείο.',
  'pro.upload.quota_exceeded':
    'Αυτό το δωμάτιο PRO δεν έχει αρκετό χώρο. Διαγράψτε μερικά κομμάτια και δοκιμάστε ξανά.',
  'pro.upload.playlist_full':
    'Η λίστα αναπαραγωγής είναι πλήρης. Διαγράψτε μερικά κομμάτια και δοκιμάστε ξανά.',
  'pro.upload.room_capacity':
    'Αυτό το δωμάτιο PRO δεν χωράει άλλα κομμάτια. Διαγράψτε μερικά κομμάτια και δοκιμάστε ξανά.',
  'pro.upload.room_state_limit':
    'Αυτό το δωμάτιο PRO δεν μπορεί να δεχτεί άλλες αλλαγές αυτή τη στιγμή. Δοκιμάστε ξανά σε λίγο.',
  'pro.upload.pending_limit':
    'Σε αυτό το δωμάτιο PRO υπάρχουν πάρα πολλές αποστολές που δεν έχουν ολοκληρωθεί. Δοκιμάστε ξανά σε λίγο.',
  'pro.upload.playlist_switched':
    'Άλλη λίστα αναπαραγωγής έγινε ενεργή πριν ολοκληρωθεί η αποστολή. Ξεκινήστε νέα αποστολή.',
  'pro.upload.permission_required': 'Απαιτείται δικαίωμα διαχείρισης πολυμέσων.',
  'pro.upload.confirming': 'Ολοκλήρωση αποστολής {{current}}/{{total}}',
  'pro.upload.batch_progress': 'Αποστολή κομματιών {{current}}/{{total}}',
  'pro.upload.batch_failed_title': 'Δεν ήταν δυνατή η αποστολή ορισμένων κομματιών',
  'pro.upload.all_failed_title': 'Η αποστολή απέτυχε',
  'pro.upload.batch_failed_message':
    'Δεν ήταν δυνατή η αποστολή {{failed}} από τα {{total}} κομμάτια που ζητήσατε.',
  'pro.upload.cancel_file': 'Ακύρωση αποστολής του {{name}}',
  'pro.upload.confirming_file': 'Ολοκλήρωση αποστολής του {{name}}',
  'pro.downloading': 'Φόρτωση αρχείου...',
  'pro.playlist_changing': 'Ενημέρωση λίστας αναπαραγωγής...',
  'pro.quota_exceeded': 'Αυτό το δωμάτιο PRO έφτασε το όριο αποθήκευσης 1 GB',
  'pro.file_too_large': 'Αυτό το αρχείο υπερβαίνει το όριο των 200 MB ανά αρχείο',
  'pro.room_state_limit':
    'Αυτό το δωμάτιο PRO δεν μπορεί να δεχτεί άλλες αλλαγές αυτή τη στιγμή\nΔοκιμάστε ξανά σε λίγο',

  // ─── HTML Blocks (used with data-i18n-html) ────────────────────
  'help.install_app_html':
    'Σας αρέσει το MUSIXQUARE; Μπορείτε να το εγκαταστήσετε ως εφαρμογή.<ul class="help-list"><li><strong>iOS:</strong> Κοινοποίηση → Προσθήκη στην οθόνη Αφετηρίας</li><li><strong>Android:</strong> Μενού → Εγκατάσταση εφαρμογής</li><li><strong>Windows / macOS (Chrome, Edge):</strong> Εικονίδιο εγκατάστασης στη γραμμή διευθύνσεων</li><li><strong>macOS (Safari):</strong> Κοινοποίηση → Προσθήκη στο Dock</li></ul>',
  'help.local_recommended_html':
    'Η κοινοποίηση ήχου είναι πιο σταθερή στο ίδιο δίκτυο.<ul class="help-list"><li>Τα απομακρυσμένα μέλη μπορούν να χρησιμοποιούν τις ίδιες λειτουργίες, αλλά κάθε αρχείο μπορεί να είναι έως 200 MB και η κοινοποίηση ήχου συστήματος ολοκληρώνεται αυτόματα μετά από 2 ώρες.</li><li>Τα απομακρυσμένα μέλη συνδέονται μέσω διαδικτύου, επομένως ο ήχος μπορεί να καθυστερεί ή να μη φτάνει, ανάλογα με τις συνθήκες δικτύου.</li><li>Ένα VPN ή περιορισμένο δίκτυο μπορεί να προκαλέσει αστάθεια στη σύνδεση.</li></ul>',
  'setup.how_to_connect_html':
    'Για σύνδεση, εισαγάγετε τον <strong>εξαψήφιο κωδικό</strong> του οικοδεσπότη.<ul class="help-list"><li><strong>Οικοδεσπότης:</strong> «Δημιουργία δωματίου» → προβολή κωδικού</li><li><strong>Μέλος:</strong> «Συμμετοχή σε δωμάτιο» → εισαγωγή κωδικού</li><li>Μπορούν να συνδεθούν έως <strong>100 συσκευές μαζί με τον οικοδεσπότη</strong>.</li></ul>',
  'player.play_speakers_html':
    'Κάθε μέλος επιλέγει έναν <strong>ρόλο</strong>.<ul class="help-list"><li><strong>Κέντρο:</strong> αριστερός και δεξιός ήχος μαζί (προεπιλογή)</li><li><strong>Αριστερό:</strong> μόνο ο αριστερός ήχος</li><li><strong>Δεξί:</strong> μόνο ο δεξιός ήχος</li><li><strong>Μπάσα:</strong> μόνο οι χαμηλοί ήχοι</li></ul>Μπορείτε να αλλάξετε ρόλους οποιαδήποτε στιγμή στις <strong>Ρυθμίσεις</strong>.',
  'player.play_media_action_html':
    'Ο οικοδεσπότης ή ο κάτοχος του δωματίου και οι διαχειριστές με το δικαίωμα «Διαχείριση πολυμέσων» μπορούν να επιλέξουν πολυμέσα.<ul class="help-list"><li><strong>Τοπικό αρχείο:</strong> επιλέξτε αρχεία μουσικής από τη συσκευή. Συγχρονίζονται με ακρίβεια.</li><li><strong>YouTube:</strong> επιλέξτε βίντεο ή λίστα αναπαραγωγής. Ο διαχωρισμός αριστερού και δεξιού ήχου και τα ηχητικά εφέ δεν είναι διαθέσιμα.</li><li><strong>Ήχος συστήματος:</strong> μόνο για τον οικοδεσπότη ή τον κάτοχο του δωματίου, σε φυλλομετρητή βασισμένο στο Chromium σε υπολογιστή. Μπορούν να συνδεθούν έως 4 συσκευές, μαζί με αυτήν που κοινοποιεί.</li></ul>',
  'help.need_help_html':
    '<ul class="help-list"><li><strong>Εισαγάγατε τον κωδικό αλλά δεν μπορείτε να συνδεθείτε:</strong> ελέγξτε τον κωδικό και δοκιμάστε ξανά σε λίγο. Εταιρικά, σχολικά δίκτυα ή VPN ενδέχεται να περιορίζουν τη σύνδεση.</li><li><strong>Ασταθής σύνδεση:</strong> τα τοπικά μέλη μπορούν να πλησιάσουν τον δρομολογητή, ενώ τα απομακρυσμένα μέλη πρέπει να χρησιμοποιούν σταθερή σύνδεση στο διαδίκτυο.</li><li><strong>Δεν ακούγεται ήχος:</strong> αυξήστε την ένταση στη συσκευή και στην εφαρμογή. Σε iPhone, απενεργοποιήστε και την αθόρυβη λειτουργία.</li><li><strong>Οι συσκευές δεν είναι συγχρονισμένες:</strong> πατήστε «Συγχρ.». Αν μια συσκευή εξακολουθεί να καθυστερεί ή να προηγείται, προσαρμόστε την τιμή της στο παράθυρο που ανοίγει.</li><li><strong>Άλλα προβλήματα:</strong> ελέγξτε την κατάσταση δικτύου και επανεκκινήστε την εφαρμογή σε όλες τις συσκευές. Δείτε στη <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">σελίδα κατάστασης</a> αν λειτουργεί η υπηρεσία. Για ερωτήσεις, ανατρέξτε στις <a href="/faq" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Συχνές ερωτήσεις</a> ή επικοινωνήστε μαζί μας μέσω του email στο κάτω μέρος.</li></ul>',
  'chat.peer_connected': 'Συνδέθηκε: {{name}}',
  'chat.peers_connected': 'Άτομα που συνδέθηκαν: {{count}}',
  'chat.tracks_added': 'Κομμάτια που προστέθηκαν από {{name}}: {{count}}',
  'chat.track_added_named': 'Κομμάτι που προστέθηκε από {{name}}: {{title}}',
  'chat.tracks_added_named':
    'Κομμάτια που προστέθηκαν από {{name}}: {{count}}, μεταξύ των οποίων το {{title}}',
  'chat.peer_disconnected': 'Αποσυνδέθηκε: {{name}}',
  'chat.peer_renamed': 'Το ψευδώνυμο {{old}} άλλαξε σε {{name}}',
  'chat.peers_disconnected': 'Άτομα που αποσυνδέθηκαν: {{count}}',
  'chat.participant_connection_unstable_recovering':
    'Η σύνδεση για {{name}} είναι ασταθής. Γίνεται προσπάθεια αποκατάστασης.',
  'chat.empty_html': 'Δεν υπάρχουν ακόμα μηνύματα.<br>Στείλτε το πρώτο μήνυμα!',
  'chat.msg_truncated': 'Το μήνυμα περιορίστηκε σε {{max}} χαρακτήρες',
  'chat.limit_remaining': 'Χαρακτήρες που απομένουν: {{count}}',
  'chat.limit_reached': 'Το μήνυμα έφτασε το μέγιστο μήκος',
  'chat.scroll_to_bottom': 'Κύλιση στο τέλος',
  'setup.invite_share_desc_html':
    'Συνδέστε ασύρματα πολλές συσκευές<br>και δημιουργήστε ένα ισχυρό ηχοσύστημα.<br>Χρησιμοποιήστε εξαψήφιο κωδικό πρόσκλησης.',
  'setup.play_together_desc_html':
    'Όταν ο οικοδεσπότης αναπαράγει πολυμέσα,<br>όλες οι συνδεδεμένες συσκευές αναπαράγουν συγχρονισμένα.<br>Πατήστε το κουμπί συγχρονισμού για ευθυγράμμιση.',
  'setup.spatial_audio_desc_html':
    'Ορίστε τον ρόλο κάθε συσκευής.<br>Αναπαράγετε ξεχωριστά τον αριστερό και τον δεξιό ήχο<br>και νιώστε τα βαθιά μπάσα από το woofer.',
  'setup.advanced_audio_desc_html':
    'Εφαρμόστε τις ρυθμίσεις του οικοδεσπότη<br>με αντήχηση, EQ, εικονικά εφέ<br>και άλλα σε όλο το σύστημα.',
  'youtube.enter_link_desc_html':
    'Τα ιδιωτικά βίντεο και οι ιδιωτικές λίστες αναπαραγωγής δεν αναπαράγονται.',

  // ─── System Audio Sharing ─────────────────────────────────────
  'system_audio.button': 'Ήχος συστήματος',
  'system_audio.button_preparing': 'Προετοιμασία κοινοποίησης...',
  'system_audio.host_tab_only_tip': 'Μόνο από την καρτέλα που άνοιξε το δωμάτιο',
  'system_audio.sharing': 'Κοινοποίηση ήχου συστήματος',
  'system_audio.receiving': 'Λήψη ήχου συστήματος',
  'system_audio.owner_active': 'Κοινοποίηση ήχου συστήματος από {{name}}',
  'system_audio.host_active': 'Ο οικοδεσπότης κοινοποιεί ήχο συστήματος',
  'system_audio.owner_preparing': 'Προετοιμασία κοινοποίησης ήχου συστήματος από {{name}}',
  'system_audio.pro_preparing': 'Προετοιμασία κοινοποίησης ήχου συστήματος',
  'system_audio.pro_releasing':
    'Η προηγούμενη κοινοποίησή σας ολοκληρώνεται ακόμη\nΔοκιμάστε ξανά σε λίγο',
  'system_audio.pro_publish_failed': 'Δεν ήταν δυνατή η έναρξη κοινοποίησης ήχου συστήματος',
  'system_audio.connection_unstable':
    'Η σύνδεση ήχου συστήματος για {{name}} είναι ασταθής\nΓίνεται επανασύνδεση',
  'system_audio.capture_denied': 'Η κοινοποίηση ήχου ακυρώθηκε',
  'system_audio.no_audio_track':
    'Ο ήχος δεν ήταν ενεργός στο παράθυρο κοινοποίησης\nΕνεργοποιήστε τον και δοκιμάστε ξανά',
  'system_audio.no_audio_window':
    'Δεν ήταν δυνατή η λήψη ήχου από αυτό το παράθυρο\nΕπιλέξτε καρτέλα του φυλλομετρητή ή ολόκληρη την οθόνη',
  'system_audio.stop': 'Διακοπή κοινοποίησης',
  'system_audio.stop_compact': 'Διακοπή',
  'system_audio.started':
    'Ο ήχος συστήματος ενδέχεται να έχει μικρή καθυστέρηση\nΧαμηλώστε τον ήχο αυτού του υπολογιστή όσο γίνεται',
  'system_audio.stopped':
    'Η κοινοποίηση ήχου συστήματος ολοκληρώθηκε\nΗ αναπαραγωγή της λίστας συνεχίζεται',
  'system_audio.ended': 'Η κοινοποίηση ήχου συστήματος ολοκληρώθηκε',
  'system_audio.host_channel_locked':
    'Δεν είναι δυνατή η αλλαγή ρόλων κατά την κοινοποίηση ήχου συστήματος',
  'system_audio.effects_guest_only':
    'Ο ήχος συστήματος είναι ενεργός\nΤα ηχητικά εφέ εφαρμόζονται μόνο στις συσκευές των μελών',
  'system_audio.volume_guest_only':
    'Ο ήχος συστήματος είναι ενεργός\nΗ ένταση της εφαρμογής ισχύει μόνο στις συσκευές των μελών',
  'system_audio.desktop_only':
    'Διατίθεται μόνο σε υπολογιστές με φυλλομετρητή βασισμένο στο Chromium (Chrome, Edge κ.λπ.)',
  'system_audio.desktop_only_tip':
    'Διατίθεται μόνο σε υπολογιστές με φυλλομετρητή βασισμένο στο Chromium',
  'system_audio.receive_failed':
    'Δεν ήταν δυνατή η λήψη ήχου συστήματος\nΖητήστε από τον οικοδεσπότη να ξεκινήσει ξανά την κοινοποίηση',
  'system_audio.listener_unreached':
    'Ορισμένες συσκευές δεν λαμβάνουν ήχο συστήματος\nΣταματήστε την κοινοποίηση και ξεκινήστε την ξανά',
  'system_audio.remote_receive_limit':
    'Η λήψη ήχου συστήματος ολοκληρώθηκε μετά από 2 ώρες\nΣυνδεθείτε ξανά στο δωμάτιο για να συνεχίσετε την ακρόαση',
  'system_audio.device_limit':
    'Μέγιστος αριθμός συσκευών για ήχο συστήματος: {{count}}\nΠεριλαμβάνεται αυτή η συσκευή',
  'system_audio.device_limit_stopped':
    'Η κοινοποίηση ήχου συστήματος διακόπηκε\nΈχουν συνδεθεί περισσότερες από {{count}} συσκευές',
  'system_audio.duration_limit_stopped':
    'Η κοινοποίηση ήχου συστήματος ολοκληρώθηκε αυτόματα\nμετά από 2 ώρες',
  'system_audio.duration_limit_soon':
    'Η κοινοποίηση ήχου συστήματος θα ολοκληρωθεί αυτόματα\nσε 5 λεπτά',
  'system_audio.connection_lost_stopped':
    'Η σύνδεση χάθηκε και η κοινοποίηση ήχου συστήματος ολοκληρώθηκε\nΞεκινήστε ξανά την κοινοποίηση για να συνεχίσετε',
  'system_audio.owner_only_stopped':
    'Η κοινοποίηση ήχου συστήματος ολοκληρώθηκε\nΜόνο ο κάτοχος του δωματίου μπορεί να τον κοινοποιήσει',

  // ─── Legal ────────────────────────────────────────────────────────
  'legal.title': 'Πληροφορίες υπηρεσίας',
  'legal.content_html':
    '<strong>Πολιτική απορρήτου</strong><br><span data-legal-standard-storage>Στο ίδιο δίκτυο, το μεγαλύτερο μέρος του περιεχομένου της συνεδρίας μεταδίδεται απευθείας μεταξύ των συσκευών. Ο διακομιστής σηματοδοσίας επεξεργάζεται προσωρινά μόνο δεδομένα λειτουργίας του δωματίου, ελέγχου ταυτότητας και επανασύνδεσης· ορισμένα δεδομένα απομακρυσμένων ή μεγάλων συνεδριών μεταδίδονται μέσω Cloudflare. Τα απομακρυσμένα αρχεία διατηρούνται έως 24 ώρες σε ιδιωτικό χώρο αποθήκευσης Cloudflare· μόνο τα μέλη του δωματίου αποκτούν προσωρινή πρόσβαση λήψης. Το MUSIXQUARE αποκτά πρόσβαση, αναλύει ή διατηρεί δεδομένα μόνο για την παροχή, λειτουργία και προστασία της υπηρεσίας.</span><span data-legal-pro-storage>Τα δωμάτια PRO αποθηκεύουν στο Cloudflare την κατάσταση συνεδρίας, μελών, λίστας αναπαραγωγής, αναπαραγωγής και αποστολών που απαιτείται για τη λειτουργία. Τα αρχικά αρχεία της λίστας παραμένουν σε ιδιωτικό χώρο αποθήκευσης Cloudflare· μόνο τα μέλη του δωματίου μπορούν να τα κατεβάσουν μέσω URL μικρής διάρκειας. Τα αρχεία διαγράφονται όταν ένας διαχειριστής τα αφαιρέσει από τη λίστα ή όταν ο υπεύθυνος λειτουργίας διαγράψει τα δεδομένα του δωματίου. Το MUSIXQUARE αποκτά πρόσβαση, αναλύει ή διατηρεί δεδομένα μόνο για την παροχή, λειτουργία και προστασία της υπηρεσίας.</span> <a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Μάθετε περισσότερα</a><br><br><strong>Ειδοποίηση πνευματικών δικαιωμάτων</strong><br>Το περιεχόμενο που κοινοποιείται μέσω MUSIXQUARE ανήκει στους αντίστοιχους κατόχους δικαιωμάτων. Η κοινοποίηση ήχου συστήματος και αρχείων προορίζεται για προσωπική χρήση. Οι χρήστες είναι υπεύθυνοι για μη εξουσιοδοτημένη διανομή ή δημόσια μετάδοση περιεχομένου που προστατεύεται από πνευματικά δικαιώματα. Η κοινοποίηση YouTube χρησιμοποιεί την επίσημη μέθοδο αναπαραγωγής, ενώ οι προβολές και η διαχείριση δικαιωμάτων ακολουθούν τις πολιτικές της υπηρεσίας και τις ρυθμίσεις των κατόχων δικαιωμάτων. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Μάθετε περισσότερα</a><br><br><strong>Αποποίηση ευθύνης</strong><br>Το MUSIXQUARE παρέχεται δωρεάν. Ορισμένες λειτουργίες βασίζονται σε εξωτερικές υπηρεσίες όπως το YouTube ή το Cloudflare, επομένως ενδέχεται να υπάρξουν προσωρινοί περιορισμοί αν αυτές αλλάξουν ή τεθούν εκτός λειτουργίας. Η ποιότητα συγχρονισμού ήχου σε πραγματικό χρόνο και απομακρυσμένης κοινοποίησης μπορεί να διαφέρει σημαντικά ανάλογα με το δίκτυο, την πολιτική του φυλλομετρητή και την απόδοση της συσκευής. Ενδέχεται να ισχύουν χρεώσεις δεδομένων κινητής όταν δεν χρησιμοποιείται Wi-Fi. <a href="/terms" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Μάθετε περισσότερα</a><br><br><strong>© 2026 MUSIXQUARE</strong><br><a href="/about" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Σχετικά</a>&nbsp;· <a href="/status" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Κατάσταση</a>&nbsp;· <a href="/history" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Ιστορικό</a>&nbsp;· <a href="/designsystem" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Σχεδίαση</a>&nbsp;· <a href="/translate" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Μετάφραση</a>&nbsp;· <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">GitHub</a>&nbsp;· <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Discord</a><br><a href="mailto:contact@musixquare.com" data-copy-email="contact@musixquare.com" style="color:inherit;text-decoration:none">contact@musixquare.com</a>',
};

export default el;
