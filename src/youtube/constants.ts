/**
 * MUSIXQUARE — YouTube Module Constants
 *
 * Centralizes all tunable parameters for the YouTube watch-together sync
 * protocol, iframe management, and playlist handling. Keeping these in one
 * place makes it obvious which numbers encode protocol contracts (e.g. the
 * 2-stage rendezvous delay the host and guest both depend on) versus which
 * are local heuristics (e.g. ad-detection threshold, buffer poll interval).
 *
 * Group the values by concern, not by file, so that a reviewer looking at
 * "rendezvous timing" sees the related host + guest numbers side by side.
 */

// ─── Sync Protocol Timing ─────────────────────────────────────────────
// Numbers shared across host (scheduleYtAutoSync) and guest
// (handleYouTubeState / guestRendezvousSync). Changing these without
// matching tweaks on the other side WILL break synchronization.

/** 1s lead the host uses when stamping hostPlayAt for late-join bootstrap. */
export const YT_AUTO_SYNC_MS = 1000;

/**
 * Stage-2 rendezvous broadcast delay in scheduleYtAutoSync.
 * Host fires YOUTUBE_STATE immediately, waits this long, then fires the
 * "precision" YOUTUBE_SYNC{isManual:true} so late-buffering guests re-align.
 */
export const STAGE2_RENDEZVOUS_BROADCAST_MS = 2000;

/** Rendezvous delay for sub-video / playlist-item track transitions — gives
 *  guests time to loadVideoById a different video before synced play fires. */
export const TRACK_TRANSITION_RENDEZVOUS_MS = 4000;

/** Host heartbeat interval (periodic YOUTUBE_SYNC drift broadcast). */
export const HEARTBEAT_INTERVAL_MS = 3000;

/** Minimum gap between `youtube:broadcast-sync` bus-event broadcasts.
 *  The heartbeat timer already throttles itself via HEARTBEAT_INTERVAL_MS,
 *  but this is a defense-in-depth floor in case other call sites
 *  (manual syncs, future additions) emit the event rapidly. */
export const BROADCAST_SYNC_MIN_INTERVAL_MS = 500;

/** UI poll interval (updateYouTubeUI — seekbar, title).
 *  A hidden, idle player drops to iframe.ts's UI_LOOP_IDLE_INTERVAL_MS. */
export const UI_LOOP_INTERVAL_MS = 500;

/**
 * Standard-room hosts own the legacy room end boundary through their iframe.
 * A local manual offset is neutralized this far before either the physical or
 * canonical end so native ENDED/playlist transitions cannot move the room by
 * that offset. Four UI-loop ticks leave enough room for the normal poll even
 * at the maximum allowed local delta. Media only advances outside the hidden
 * idle cadence, so these are always UI_LOOP_INTERVAL_MS ticks.
 */
export const STANDARD_HOST_MANUAL_OFFSET_END_GUARD_SEC = 2;

/** Duplicate-broadcast suppression window for onStateChange. Same state
 *  fired within this gap is treated as noise (PAUSED→BUFFERING→PLAYING). */
export const STATE_BROADCAST_DEDUP_MS = 300;

// ─── Drift Correction Cooldowns ──────────────────────────────────────
// Window during which handleYouTubeSync's periodic drift correction is
// suppressed so a scheduled action (seek+play) doesn't get fought by
// the very next heartbeat arriving a few hundred ms later.

/** Drift threshold (seconds) before handleYouTubeSync issues a corrective seek. */
export const DRIFT_SEEK_THRESHOLD_SEC = 3;

/** Extra cushion on top of waitMs after a scheduled play — keeps drift
 *  correction quiet until the player has settled post-playVideo. */
export const POST_SCHEDULED_ACTION_COOLDOWN_MS = 1500;

/** Fallback drift-suppress window used for short-wait / immediate /
 *  videoId-mismatch paths that don't have a precise wait computation. */
export const IMMEDIATE_ACTION_COOLDOWN_MS = 3000;

/** Drift suppression after loadVideoById/loadPlaylist in iframe.ts — long
 *  enough that the previous video's stale heartbeat can't wake the guest
 *  into playing from position 0 before YOUTUBE_STATE arrives. */
export const LOAD_DRIFT_SUPPRESS_MS = 5000;

/** Longest wait (ms) for which handleYouTubeState holds a non-playing
 *  state until hostPlayAt; a longer one executes immediately. */
export const SHORT_WAIT_THRESHOLD_MS = 300;

/** Upper cap for handleYouTubeState's scheduled play. Above this, the
 *  rendezvous has already expired and we fall through to executeImmediate. */
export const AUTO_SYNC_MAX_WAIT_MS = 3000;

/** Guest-side fallback after "pause-seek" in executeImmediate — play fires
 *  this long after pauseVideo+seekTo to let YouTube commit the seek. */
export const SEEK_PLAY_GAP_MS = 150;

// ─── Rendezvous Sync (Guest SMPTE-style) ─────────────────────────────

/** Seek-ahead margin — target = hostPosNow + MARGIN for buffer headroom. */
export const RENDEZVOUS_MARGIN_SEC = 1.5;

/** The longest margin, for a guest whose iframe loads slowly (guest-load-time.ts).
 *  A live has no more: its room plays YOUTUBE_LIVE_START_BEHIND_HEAD_SEC behind
 *  the head. */
export const SLOW_LOAD_MARGIN_MAX_SEC = 10;

/** For this long after a seek, the iframe can still answer for the place before. */
export const YOUTUBE_SEEK_SETTLE_MS = 300;

/** For this long after a pause, the iframe can still report that it had just begun
 *  to play: within 0.2 s on a computer, later on a slow phone. */
export const YOUTUBE_PAUSE_REPORT_MS = 1_000;

/** An iframe this close to where it was sent has landed there. */
export const SEEK_LANDING_TOLERANCE_SEC = 0.05;

/** Max age of a host snapshot (stale heartbeats are rejected as no-data). */
export const RENDEZVOUS_SNAPSHOT_MAX_AGE_MS = 10_000;

/** Cooldown between rendezvous calls — rapid-fire crashes the YT iframe. */
export const RENDEZVOUS_COOLDOWN_MS = 3000;

/** Retry cadence when a manual/late-join rendezvous arrives before iframe readiness. */
export const MANUAL_RENDEZVOUS_RETRY_MS = 250;

/** Maximum window to keep a deferred manual/late-join rendezvous alive. */
export const MANUAL_RENDEZVOUS_RETRY_MAX_MS = 6000;

/** Buffer-check poll interval (setManagedTimer) during the pause-and-wait phase. */
export const RENDEZVOUS_BUFFER_CHECK_INTERVAL_MS = 50;

/** Max buffer polls before we declare the rendezvous timed out. */
export const RENDEZVOUS_BUFFER_MAX_CHECKS = 100;

/** Offset subtracted from the buffer deadline so we still have time to fire
 *  playVideo() before the target host-clock instant passes. */
export const RENDEZVOUS_BUFFER_DEADLINE_OFFSET_MS = 150;

/** Delay after playVideo before measuring drift for EMA calibration. */
export const RENDEZVOUS_CALIBRATE_DELAY_MS = 800;

/** Drift suppression cushion on top of MARGIN for the rendezvous's own play. */
export const RENDEZVOUS_DRIFT_SUPPRESS_MS = 2000;

// ─── Standard Guest Automatic Re-alignment ───────────────────────────
// Silent precision rendezvous a Standard-room guest starts on its own. Each
// one briefly pauses the iframe, so every trigger below is deliberately rare.

/** Bounded retry spacing shared by the participant-local re-align chains: the
 *  local-output rejoin router (player/local-output-rejoin.ts, including its
 *  PRO reconciliation misses) and the background-return Sync chain
 *  (player/background-return-sync.ts). Each chain keeps its own timer and
 *  cancellation; only the spacing is shared (registry RO-05). */
export const LOCAL_OUTPUT_REALIGN_RETRY_MS = [250, 750, 1_500, 3_000, 5_000] as const;

/** On iPhone and iPad, and on Android for a participant with playback control,
 *  an unowned iframe PAUSE processed this soon after the page shows again,
 *  before the participant touched the iframe, is taken for the browser's stop of
 *  the hidden iframe. Like a stop processed while hidden, it ends no re-align
 *  chain, and the background-return chain, or a PRO room's own reconciliation,
 *  aligns after it (registry RO-05). A controller's native PLAY this soon after
 *  a return whose iframe Android had stopped is the browser's too. The value
 *  assumes the browser delivers that state within a second of the return; no
 *  device measurement backs it yet (2026-11-03). */
export const BACKGROUND_STOP_RETURN_GRACE_MS = 1_000;

/** Delay before the single follow-up rendezvous after a buffer-gate fallback.
 *  Lands just past the rendezvous cooldown, once the live position has buffered. */
export const STANDARD_RENDEZVOUS_FOLLOW_UP_DELAY_MS = RENDEZVOUS_COOLDOWN_MS + 250;

/** Smallest projected heartbeat drift that counts toward an automatic realign.
 *  Drift at or above DRIFT_SEEK_THRESHOLD_SEC stays with the corrective seek. */
export const STANDARD_AUTO_REALIGN_DRIFT_THRESHOLD_MS = 150;

/** Consecutive same-sign heartbeats above the threshold required to act. */
export const STANDARD_AUTO_REALIGN_CONFIRMATIONS = 2;

/** Minimum gap between two automatic realigns. */
export const STANDARD_AUTO_REALIGN_COOLDOWN_MS = 30_000;

/** Automatic realign budget per queue occurrence (queue item + video + sub-index). */
export const STANDARD_AUTO_REALIGN_MAX_PER_OCCURRENCE = 3;

/** Automatic re-alignment keeps its brief pause away from the media start... */
export const STANDARD_AUTO_REALIGN_MIN_POSITION_SEC = 1;

/** ...and leaves at least this much media after the projected position. */
export const STANDARD_AUTO_REALIGN_MIN_REMAINING_SEC = 5;

// ─── Start Timing (zero-start, PRO arm, recovery) ────────────────────
// Shared by the Standard zero-start controller (zero-start.ts), the PRO arm
// (authority-arm.ts), the PRO prepare seam (iframe.ts) and the Standard
// recoveries (zero-start-recovery.ts); a value one file uses stays in that
// file, except the recoveries' three, which kept this home when the host's
// recovery joined the guest's in one file (Phase 6 6D-2). The
// wire is frozen, so src/network/protocol.ts keeps its own receiver bounds;
// start-timing-parity.test.ts ties them to these senders. Each value is its
// own export, not a property of a shared object: the minifier keeps property
// names, which would cost the eager bundle.

// The arm both start controllers run on the iframe: wait for the hard mute,
// warm play, pause and seek, settle at the target, restore the audio, then
// release. The Standard recovery cleanups repeat the audio-restore cadence
// and the release acknowledgement; the PRO playback controller reuses the
// catch-up tolerance for a late COMMIT.

/** The arm polls for its hard mute this often... */
export const YOUTUBE_ARM_HARD_MUTE_POLL_MS = 30;
/** ...at most this many times. */
export const YOUTUBE_ARM_HARD_MUTE_MAX_ATTEMPTS = 12;
/** The warm play runs this long before the arm pauses and seeks. */
export const YOUTUBE_ARM_WARM_PLAY_MS = 260;
/** The seek follows the pause after this gap. */
export const YOUTUBE_ARM_PAUSE_SEEK_GAP_MS = 80;
/** The arm polls for a settled iframe this often. */
export const YOUTUBE_ARM_SETTLE_POLL_MS = 80;
/** Settled: paused within this many seconds of the target... */
export const YOUTUBE_ARM_SETTLE_EPSILON_SEC = 0.12;
/** ...on this many polls in a row. */
export const YOUTUBE_ARM_SETTLE_STABLE_SAMPLES = 2;
/** An unsettled poll pauses and seeks again on every this-many-th poll. */
export const YOUTUBE_ARM_SETTLE_RESEEK_EVERY = 6;
/** The audio restore tries this far apart... */
export const YOUTUBE_ARM_AUDIO_RESTORE_POLL_MS = 120;
/** ...at most this many times. */
export const YOUTUBE_ARM_AUDIO_RESTORE_MAX_ATTEMPTS = 8;
/** A release that the iframe has not acknowledged after this long fails. */
export const YOUTUBE_ARM_RELEASE_ACK_TIMEOUT_MS = 1_800;
/** A release at most this late still starts at its prepared target, without a catch-up seek. */
export const YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS = 40;

/** That tolerance for a lateness measured in seconds: exactly the double 0.04. */
export const YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_SEC = YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS / 1_000;

// The Standard zero-start barrier. A cohort-excluded guest whose load is
// already issued adopts what is left of the prepare budget after the guest
// decision (the budget minus the decision).

/** A PREPARE gives guests this long until its start deadline. */
export const STANDARD_ZERO_START_GUEST_TOTAL_WAIT_MS = 3_000;
/** The host decides this long after its PREPARE. */
export const STANDARD_ZERO_START_GUEST_DECISION_MS = 2_300;
/** The host starts the room at least this long after its COMMIT. */
export const STANDARD_ZERO_START_COMMIT_LEAD_MS = 700;
/** Each endpoint's local preparation is bounded by this budget. */
export const STANDARD_ZERO_START_PREPARE_BUDGET_MS = 10_000;
/** An armed guest left out of the cohort starts alone this long after it learns of the COMMIT. */
export const STANDARD_ZERO_START_LATE_FALLBACK_LEAD_MS = 800;

// The two Standard recoveries that take a start over from the zero-start run,
// both in zero-start-recovery.ts: the guest's local recovery and the host's
// legacy recovery. Named apart from the arm's values.

/**
 * A recovery polls the iframe this often. Its restore before a release is the
 * third audio cadence, beside the verified restore's two (each keeps its
 * rhythm): write the audio, check it at once, then poll again this often
 * (the guest's until a release audio deadline of its own, a value only
 * zero-start-recovery.ts uses).
 */
export const YOUTUBE_RECOVERY_POLL_MS = 50;
/** A paused or cued iframe within this many seconds of the local zero holds a recovery's target, settled. */
export const YOUTUBE_RECOVERY_SETTLE_EPSILON_SEC = 0.35;
/**
 * A recovery that cannot adopt the run's load gets this long: the guest's
 * window, and the host's bridge back to the legacy rendezvous.
 */
export const YOUTUBE_RECOVERY_BRIDGE_MS = 3_000;

/**
 * A server PREPARE must still report READY inside its three-second barrier.
 * The same 2.3 s as STANDARD_ZERO_START_GUEST_DECISION_MS, but a separate
 * value: the two are linked by this comment only.
 */
export const PRO_YOUTUBE_BARRIERED_PREPARE_TIMEOUT_MS = 2_300;

/**
 * Restores, catch-ups, and participant-local rejoins have no server barrier.
 * Their wait can include the first IFrame API/player load, which routinely
 * exceeds the barriered budget on a phone; let that load finish instead.
 */
export const PRO_YOUTUBE_UNBARRIERED_PREPARE_TIMEOUT_MS = 10_000;

/**
 * A PLAY at or before this position is a fresh start that may take the
 * zero-start barrier. The same number as the settle epsilon, a different
 * meaning.
 */
export const YOUTUBE_FRESH_START_MAX_SEC = 0.12;

/**
 * An iframe at most this far behind a broadcast's live head plays "now": the
 * usual delay of a live stream, and the difference between two devices' heads.
 */
export const YOUTUBE_LIVE_HEAD_TOLERANCE_SEC = 30;

/**
 * A live comes in parts of this length, and an iframe learns of a new one
 * about this often. Two devices' heads can differ by it for a moment.
 */
export const YOUTUBE_LIVE_SEGMENT_SEC = 5;

/**
 * A room that goes to a live's present plays this far behind the head: two
 * parts, so a device whose own head is one part earlier can still seek there.
 */
export const YOUTUBE_LIVE_START_BEHIND_HEAD_SEC = 2 * YOUTUBE_LIVE_SEGMENT_SEC;

/**
 * A room at most this far behind that place is at the present. It gets there up
 * to two parts late: the iframe hears of a part up to one part late, and a seek
 * near the head can land at the start of the part before.
 */
export const YOUTUBE_LIVE_PRESENT_TOLERANCE_SEC = 2 * YOUTUBE_LIVE_SEGMENT_SEC;

// ─── Latency EMA Calibration ─────────────────────────────────────────
// Self-calibration of the guest's playVideo → audible-start latency using
// drift measurements from successful rendezvous.

/** Learning rate for the EMA update (0.3 = 30% weight on each new sample). */
export const LATENCY_EMA_RATE = 0.3;

/** Owner-tested Android output-delay default; independent from startup learning. */
export const ANDROID_YOUTUBE_PLAY_LATENCY_FLOOR_MS = 250;

/** Clamp max — anything beyond this is unrealistic for playVideo() latency. */
export const LATENCY_CLAMP_MAX_MS = 600;

/** Outlier cutoff — drift samples larger than this are ignored (buffering /
 *  seek in progress / ad produces huge driftMs that would corrupt the EMA). */
export const LATENCY_OUTLIER_REJECT_MS = 2000;

// ─── Host-Ad Detection (Guest-side) ──────────────────────────────────

/** Number of consecutive stale heartbeat frames before declaring a host ad.
 *  N × HEARTBEAT_INTERVAL_MS = detection window (default: 3 × 3s = 9s). */
export const HOST_AD_STALE_THRESHOLD = 3;

/** Max drift between two consecutive host positions to still count as "stale".
 *  Frame-to-frame host movement smaller than this is interpreted as an ad
 *  freezing the host's playback at roughly the same timestamp. */
export const HOST_AD_STALE_DIFF_SEC = 1.0;

// ─── Iframe Health & iOS ─────────────────────────────────────────────

/** iOS watchdog — if the player stays UNSTARTED this long, show the tap-to-play
 *  overlay so the user can satisfy the iOS gesture requirement. */
export const IOS_WATCHDOG_MS = 3000;

/**
 * Optional owner-controlled silent video used to "audible-prime" the iOS
 * YouTube iframe. Leave empty to run creation-only prime mode until a stable
 * unlisted silent video ID is available.
 */
export const YOUTUBE_PRIME_VIDEO_ID = 'r7M_P0FAOtw';

/** C = create the persistent iframe only. B = unmuted silent-video bounce. */
export const YOUTUBE_PRIME_MODE: 'B' | 'C' = YOUTUBE_PRIME_VIDEO_ID ? 'B' : 'C';

/** Clears the prime-bounce pause guard if iOS never reports PLAYING. */
export const YOUTUBE_PRIME_BOUNCE_TIMEOUT_MS = 1500;

/** Unavailable-video heuristic — if the host's player sits in a non-playing
 *  state (UNSTARTED / CUED / BUFFERING) for this long without recovering AND
 *  none of the legitimate-stall exceptions apply (iOS gate, tab hidden,
 *  playlist scraping), treat the video as unplayable and auto-skip. Covers
 *  the region-lock / age-gate cases where YouTube renders an error UI inside
 *  the iframe but never fires onError through the API.
 *  Chosen conservatively (18s) so slow networks and preroll-ad buffering
 *  won't false-trigger. Ads are PLAYING-state so they never reach here. */
export const UNAVAILABLE_STUCK_THRESHOLD_MS = 18000;

// The hidden idle UI cadence is module-private in iframe.ts, beside the loop
// that uses it, and the title-crawl waits in search.ts: an export here costs
// the eager bundle even once it is inlined.

/** YouTube API script load timeout — guards against infinite "loading..." UI. */
export const SCRIPT_LOAD_TIMEOUT_MS = 15000;

/** Display-refresh workaround delay — forces a reflow after iframe creation to
 *  avoid the "black frame" bug on some browsers. */
export const REFRESH_DISPLAY_DELAY_MS = 500;

/** Guest ENDED-fallback — if the host doesn't send a next-track command
 *  within this window, the guest transitions to IDLE on its own. */
export const GUEST_ENDED_FALLBACK_MS = 5000;

// ─── Playlist / Sub-Item Data ────────────────────────────────────────

/** Hard cap on a YouTube playlist's sub-item (sub-video) count / index.
 *  Mirrors the YOUTUBE_PLAYLIST_INFO `ids` validator cap (protocol.ts) so a
 *  single YOUTUBE_SUB_TITLE_UPDATE can never pad the titles array past the
 *  real playlist size. Without it, an index of 1e9 would grow the array to a
 *  billion empty slots and OOM-crash the tab. */
export const MAX_PLAYLIST_SUB_ITEMS = 5000;

/** Delay after player-ready before snapshotting the iframe's internal
 *  queue. YouTube populates getPlaylist() lazily; too-early snapshots
 *  return [] or a single-element "current video" array. */
export const PLAYLIST_SNAPSHOT_DELAY_MS = 3500;

/** Aggressive first-track fisher interval — catches the first video_id
 *  from an RD (Mix) playlist the moment it's available. */
export const FIRST_TRACK_FISHER_INTERVAL_MS = 100;

/** Max fisher polls before giving up (2s ceiling at FIRST_TRACK_FISHER_INTERVAL_MS). */
export const FIRST_TRACK_FISHER_MAX_POLLS = 20;

/** getVideoData() cross-iframe poll frequency: every Nth UI tick.
 *  Calling it on every tick is a major memory-pressure contributor on
 *  weaker devices, so we batch it — N × UI_LOOP_INTERVAL_MS = ~5s
 *  (longer only while the hidden idle cadence applies). */
export const VIDEO_DATA_POLL_EVERY_NTH_TICK = 10;

/** Duration-cache commit threshold. getDuration() jitters by ±0.01s even
 *  on a stable video; ignore deltas smaller than this to reduce state churn. */
export const DURATION_CACHE_EPSILON = 0.05;

/** Threshold (seconds) for try-prev-internal: below it, restart current
 *  video instead of navigating to the previous sub-video (standard music-
 *  player UX: "back" means "restart" if > 3s into the track). */
export const PREV_TRACK_RESTART_THRESHOLD_SEC = 3;

// ─── Complete Playlist Acquisition ────────────────────────────────────

/** Includes capability acquisition and the complete paginated manifest body.
 *  Operator mutation feedback must outlive this host-side preparation. */
export const YOUTUBE_PLAYLIST_MANIFEST_TIMEOUT_MS = 60_000;

// ─── oEmbed Title Fetch ──────────────────────────────────────────────

export const OEMBED_CACHE_MAX = 100;
export const OEMBED_CACHE_TTL_MS = 30 * 60 * 1000;
export const OEMBED_FETCH_TIMEOUT_MS = 5000;

/** Initial-phase threshold in fetchPlaylistSubTitles: first N items are
 *  flushed one-by-one (fast UI feedback); after N we batch to amortize. */
export const OEMBED_INITIAL_BATCH_SIZE = 10;

/** Throttle between oEmbed calls during the low-priority background phase. */
export const OEMBED_BACKGROUND_THROTTLE_MS = 800;

/** Stop asking for titles after this many answers in a row said "too many requests". */
export const OEMBED_MAX_RATE_REFUSALS = 3;

/** Debounce before the URL-input oEmbed preview fires (user is still typing). */
export const OEMBED_PREVIEW_DEBOUNCE_MS = 500;
