/**
 * MUSIXQUARE — Constants
 */

import { ROOM_PLAYLIST_COUNT } from '../../cloudflare/room-limits.ts';

export type PlaybackModeValue = 'file' | 'youtube' | 'system-audio' | null;
export type PlaybackActivityValue = 'idle' | 'paused' | 'playing' | 'pending';

// ─── Transfer State ────────────────────────────────────────────────
export const TRANSFER_STATE = {
  IDLE: 'IDLE',
  RECEIVING: 'RECEIVING',
  PROCESSING: 'PROCESSING',
  READY: 'READY',
} as const;

export type TransferStateValue = (typeof TRANSFER_STATE)[keyof typeof TRANSFER_STATE];

// ─── Playback Lifecycle State ──────────────────────────────────────
// Guest-side track lifecycle. Orthogonal to playback mode/activity; this describes
// WHAT PHASE within local-file mode we're in. For YouTube and
// system-audio modes this stays at IDLE (they have their own lifecycle paths).
//
// Current invariants are documented in
// docs/design/playback-concurrency-invariants.md. Every transition goes through
// src/player/lifecycle.ts::transition(); direct setState calls to
// playback.lifecycle outside that helper are forbidden.
export const PLAYBACK_STATE = {
  IDLE: 'IDLE', // nothing loaded, no operation pending
  DOWNLOADING: 'DOWNLOADING', // main transfer (FILE_PREPARE → FILE_START → chunks)
  AWAITING_PRELOAD: 'AWAITING_PRELOAD', // PLAY_PRELOADED received, preload blob not yet assembled
  DECODING: 'DECODING', // blob in hand, running decodeAudioData
  READY: 'READY', // decoded buffer loaded, waiting for PLAY
  PLAYING: 'PLAYING', // actively producing audio
  PAUSED: 'PAUSED', // decoded buffer present, not advancing
  FAILED: 'FAILED', // terminal allocation/decode failure for the current authority/device
} as const;

export type PlaybackStateValue = (typeof PLAYBACK_STATE)[keyof typeof PLAYBACK_STATE];

/** How a track entered the pipeline. Attribute of the active load, not a state. */
export const LOAD_SOURCE = {
  FRESH: 'fresh', // full main-transfer download (FILE_PREPARE → FILE_END)
  PRELOAD_PROMOTED: 'preload-promoted', // started as preload, promoted to current
  RECOVERY_RESUME: 'recovery-resume', // partial prior download, resumed via FILE_RESUME
} as const;

export type LoadSourceValue = (typeof LOAD_SOURCE)[keyof typeof LOAD_SOURCE];

// ─── File Transfer ─────────────────────────────────────────────────
export const CHUNK_SIZE = 64 * 1024; // 64 KiB per chunk
/** Inbound burst for host preload chunks of a session this guest has not admitted. */
export const MAX_EARLY_PRELOAD_CHUNKS = 64;

/**
 * Guest receive deadlines (RO-19): how long each wait for the host's bytes
 * runs before the guest recovers. A remote connection shares one 60 s
 * allowance; every other connection type uses the local value.
 */
const RECEIVE_DEADLINE_MS = {
  /** Main-file chunks; the chunk watchdog checks once a second. */
  chunk: { local: 12_000, remote: 60_000 },
  /** FILE_PREPARE until its first data. */
  prepare: { local: 15_000, remote: 60_000 },
} as const;

export function receiveDeadlineMs(
  kind: keyof typeof RECEIVE_DEADLINE_MS,
  connectionType: 'local' | 'remote' | 'unknown',
): number {
  return RECEIVE_DEADLINE_MS[kind][connectionType === 'remote' ? 'remote' : 'local'];
}

/**
 * Preload receive deadlines (RO-19), the same for every connection type. A
 * preload without progress of its own is abandoned `admission` after
 * PRELOAD_START, or `progress` after its last progress, unless the foreground
 * receive advanced meanwhile, which earns it another `progress` window. The
 * preload loader clears `loaderAfterStart` after PRELOAD_START and
 * `loaderAfterProgress` after each progress update.
 */
export const PRELOAD_RECEIVE_DEADLINE_MS = {
  admission: 30_000,
  progress: 15_000,
  loaderAfterStart: 30_000,
  loaderAfterProgress: 15_000,
} as const;

/**
 * How long a guest's play command waits for the route of its own link. The
 * shared ICE classifier polls for up to 10 seconds; the extra second keeps this
 * safety timeout from racing the final poll.
 */
export const GUEST_FILE_ROUTE_WAIT_TIMEOUT_MS = 11_000;

/** Maximum authenticated whole-object size for standard-room remote sharing. */
export { ROOM_FILE_MAX_BYTES as REMOTE_SHARE_MAX_BYTES } from '../../cloudflare/room-limits.ts';

/**
 * Standard-room fallback when reliable decode-memory metadata is unavailable.
 * Local files remain uncapped; this encoded-size threshold is advisory only.
 */
export const LOCAL_LARGE_TRACK_WARNING_BYTES = 200 * 1024 * 1024;

export const MAX_RECOVERY_RETRIES = 3;
export const RECOVERY_BACKOFF = [2000, 5000, 10000] as const;

// ─── Timing Constants (ms) ─────────────────────────────────────────
export const DELAY = {
  TICK: 10, // Micro-yield for main thread breathing
  BACKPRESSURE: 50, // Backpressure polling interval
  RETRY: 200, // Retry / reconnection pause
} as const;

/** Manual per-device sync offset clamp. The public editor is expressed in
 *  whole milliseconds, so keep one exact integer boundary and derive the
 *  transport-facing seconds value from it. */
export const MANUAL_SYNC_OFFSET_LIMIT_MS = 9999;
export const MANUAL_SYNC_OFFSET_LIMIT_SEC = MANUAL_SYNC_OFFSET_LIMIT_MS / 1000;

export function clampManualSyncOffset(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0;
  return Math.max(-MANUAL_SYNC_OFFSET_LIMIT_SEC, Math.min(MANUAL_SYNC_OFFSET_LIMIT_SEC, seconds));
}

export function clampManualSyncOffsetMs(ms: number): number {
  return Math.max(-MANUAL_SYNC_OFFSET_LIMIT_MS, Math.min(MANUAL_SYNC_OFFSET_LIMIT_MS, ms));
}

// ─── Network ───────────────────────────────────────────────────────
/** Absolute room capacity. The host occupies device 0; guests use slots 1–99. */
const MAX_CONNECTED_DEVICES = 100;
export const MAX_GUEST_SLOTS = MAX_CONNECTED_DEVICES - 1;
/** System-audio sharing is intentionally limited to a small room because
 * every listener adds a live audio-delivery cost. The host counts as one. */
export const MAX_SYSTEM_AUDIO_DEVICES = 4;
/** Hard ceiling for one host-side system-audio sharing session. */
export const SYSTEM_AUDIO_SHARE_LIMIT_MS = 2 * 60 * 60 * 1000;
/** How long before that ceiling the sharer is told that the share will end. */
export const SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_MS = 5 * 60 * 1000;
/** Show the local-file warning only once the ninth connected guest requires
 *  the R2 fanout path. The fixed room ceiling must never make the
 *  dialog appear in an otherwise direct-transfer room. */
export const WARN_WHEN_CONNECTED_LOCAL_GUESTS_AT_LEAST = 9;
export const PEER_NAME_PREFIX = 'Peer';
/** One RTC interruption's non-renewing grace: the original data PC's
 *  disconnected grace and the longest ICE recovery lease the host heartbeat
 *  monitor honours. A side control PC without ICE restart gets the same grace;
 *  the side-route request and offer windows, which the two ends enforce on
 *  each other, stay their own literals in control-isolation.ts. */
export const RTC_INTERRUPTION_GRACE_MS = 15_000;
/** How long an admitted peer's signaling reconnect may take to connect, and then to be admitted. */
export const SIGNALING_RECONNECT_ADMISSION_TIMEOUT_MS = 8_000;

// ─── Chat Wire Caps ────────────────────────────────────────────────
// Cross-client WIRE CONTRACT — keep bit-identical across releases (deployed
// clients truncate with these exact values; drift desyncs sender-side vs
// receiver-side truncation). Used by:
//   - chat/protocol.ts   inbound truncation + host fan-out write-back
//   - network/room-control.ts  OP /notice cap before broadcast, so an OP
//                        can't amplify a 10MB arg to N peers
//   - ui/chat.ts         input clamp / paste-merge clamp
// NOT to be unified with the 4000-char validator caps in network/protocol.ts:
// that gap is intentional defense-in-depth headroom (validator drops garbage
// frames; these cap rendered/relayed payloads).
export const MAX_MSG_LENGTH = 500;
export const MAX_SENDER_LABEL_LENGTH = 30;
/** Maximum BOT retry delay accepted from the Worker and in a room's chat. */
export const BOT_RATE_LIMIT_MAX_RETRY_SECONDS = 60 * 60;

// ─── Message Types (P2P Protocol) ──────────────────────────────────
export const MSG = {
  CHAT: 'chat',
  DEVICE_LIST_UPDATE: 'device-list-update',
  FILE_CHUNK: 'file-chunk',
  FILE_END: 'file-end',
  FILE_PREPARE: 'file-prepare',
  REMOTE_FILE_UNAVAILABLE: 'remote-file-unavailable',
  REMOTE_FILE_SHARE: 'remote-file-share',
  FILE_RESUME: 'file-resume',
  FILE_START: 'file-start',
  FILE_WAIT: 'file-wait',
  OPERATOR_FILE_UPLOAD_ABORT: 'operator-file-upload-abort',
  OPERATOR_FILE_UPLOAD_BATCH_START: 'operator-file-upload-batch-start',
  OPERATOR_FILE_UPLOAD_BATCH_COMPLETE: 'operator-file-upload-batch-complete',
  OPERATOR_FILE_UPLOAD_CHUNK: 'operator-file-upload-chunk',
  OPERATOR_FILE_UPLOAD_FINISH: 'operator-file-upload-finish',
  OPERATOR_FILE_UPLOAD_START: 'operator-file-upload-start',
  OPERATOR_FILE_UPLOAD_STATUS: 'operator-file-upload-status',
  FORCE_CLOSE_DUPLICATE: 'force-close-duplicate',
  JOIN_BOOTSTRAP_HELLO: 'join-bootstrap-hello',
  JOIN_BOOTSTRAP_APPLIED: 'join-bootstrap-applied',
  GUEST_DECODE_FAILED: 'guest-decode-failed',
  DEMO_ENTER: 'demo-enter',
  DEMO_EXIT: 'demo-exit',
  DEMO_PAUSE: 'demo-pause',
  DEMO_PLAY: 'demo-play',
  PAUSE: 'pause',
  PLAY: 'play',
  PLAYLIST_UPDATE: 'playlist-update',
  PLAYLIST_SLOTS: 'playlist-slots',
  PLAY_PRELOADED: 'play-preloaded',
  PRELOAD_ABORT: 'preload-abort',
  PRELOAD_ACK: 'preload-ack',
  PRELOAD_CHUNK: 'preload-chunk',
  PRELOAD_END: 'preload-end',
  PRELOAD_START: 'preload-start',
  REPEAT_MODE: 'repeat-mode',
  REQUEST_CURRENT_FILE: 'request-current-file',
  REQUEST_DATA_RECOVERY: 'request-data-recovery',
  REQUEST_DEMO_ENTER: 'request-demo-enter',
  REQUEST_DEMO_EXIT: 'request-demo-exit',
  REQUEST_KICK_DEVICE: 'request-kick-device',
  REQUEST_KICK_PHYSICAL_DEVICE: 'request-kick-physical-device',
  REQUEST_NEXT_TRACK: 'request-next-track',
  REQUEST_PAUSE: 'request-pause',
  REQUEST_PLAYLIST_ADD_YOUTUBE: 'request-playlist-add-youtube',
  REQUEST_PLAYLIST_REMOVE: 'request-playlist-remove',
  REQUEST_PLAYLIST_REORDER: 'request-playlist-reorder',
  REQUEST_PLAYLIST_SWITCH: 'request-playlist-switch',
  REQUEST_PLAYLIST_TRANSFER: 'request-playlist-transfer',
  OPERATOR_QUEUE_MUTATION_RESULT: 'operator-queue-mutation-result',
  REQUEST_PLAY: 'request-play',
  REQUEST_PREV_TRACK: 'request-prev-track',
  REQUEST_SEEK: 'request-seek',
  REQUEST_SETTING: 'request-setting',
  REQUEST_SETTINGS_SYNC_SNAPSHOT: 'request-settings-sync-snapshot',
  REQUEST_SKIP_TIME: 'request-skip-time',
  REQUEST_TRACK_CHANGE: 'request-track-change',
  REQUEST_YOUTUBE_PAUSE: 'request-youtube-pause',
  REQUEST_YOUTUBE_PLAY: 'request-youtube-play',
  REQUEST_YOUTUBE_TOGGLE: 'request-youtube-toggle',
  REQUEST_YOUTUBE_PLAYLIST_INFO: 'request-youtube-playlist-info',
  REQUEST_YOUTUBE_SUB_SEEK: 'request-youtube-sub-seek',
  SHUFFLE_MODE: 'shuffle-mode',
  SETTINGS_SYNC_SNAPSHOT: 'settings-sync-snapshot',
  PUBLISH_SETTINGS_SYNC_SNAPSHOT: 'publish-settings-sync-snapshot',
  OPERATOR_GRANT: 'operator-grant',
  OPERATOR_REVOKE: 'operator-revoke',
  WELCOME: 'welcome',
  SESSION_FULL: 'session-full',
  YOUTUBE_PLAY: 'youtube-play',
  YOUTUBE_PLAYLIST_INFO: 'youtube-playlist-info',
  YOUTUBE_STATE: 'youtube-state',
  YOUTUBE_SUB_TITLE_UPDATE: 'youtube-sub-title-update',
  YOUTUBE_STOP: 'youtube-stop',
  YOUTUBE_SYNC: 'youtube-sync',
  YOUTUBE_ZERO_START_ABORT: 'youtube-zero-start-abort',
  YOUTUBE_ZERO_START_ARMED: 'youtube-zero-start-armed',
  YOUTUBE_ZERO_START_CAPABILITY: 'youtube-zero-start-capability',
  YOUTUBE_ZERO_START_COMMIT: 'youtube-zero-start-commit',
  YOUTUBE_ZERO_START_PREPARE: 'youtube-zero-start-prepare',
  YOUTUBE_ZERO_START_TIMELINE: 'youtube-zero-start-timeline',
  // ── Shared Clock ───────────────────────────────────────────────
  SYNC_PING: 'sync-ping',
  SYNC_PONG: 'sync-pong',
  KICK_DEVICE: 'kick-device',
  OPERATOR_TOAST: 'operator-toast',
  // ── Host Presence (Standard rooms) ─────────────────────────────
  HOST_COMMAND_REJECTED: 'host-command-rejected',

  // ── System Audio Sharing ────────────────────────────────────────
  SYSTEM_AUDIO_START: 'system-audio-start',
  SYSTEM_AUDIO_SFU_READY: 'system-audio-sfu-ready',
  SYSTEM_AUDIO_STOP: 'system-audio-stop',

  // ── Chat Commands ──────────────────────────────────────────────
  CHAT_MUTE: 'chat-mute',
  CHAT_UNMUTE: 'chat-unmute',
  CHAT_FREEZE: 'chat-freeze',
  CHAT_UNFREEZE: 'chat-unfreeze',
  CHAT_CLEAR: 'chat-clear',
  CHAT_WHISPER: 'chat-whisper',
  CHAT_NOTICE: 'chat-notice',
  CHAT_NOTICE_CLEAR: 'chat-notice-clear',
  CHAT_SLOWMODE: 'chat-slowmode',
  CHAT_FILTER: 'chat-filter',
  CHAT_SYSTEM: 'chat-system',
  REQUEST_CHAT_COMMAND: 'request-chat-command',
} as const;

export type MsgType = (typeof MSG)[keyof typeof MSG];

// ─── Audio ──────────────────────────────────────────────────────────
export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;
export const REVERB_DEFAULT_DECAY = 5.0;
export const REVERB_DEFAULT_PREDELAY = 0.1;

// ─── Account Nickname Validation ───────────────────────────────────────
export const RESERVED_NAMES = [
  'host',
  '방장',
  '호스트',
  'guest',
  'admin',
  'operator',
  'op',
  'mod',
  'moderator',
  'system',
  'server',
  'bot',
  '관리자',
  '운영자',
] as const;

// PRO room default identities are allocated by the server. Reserve the whole
// visible namespace so account nicknames cannot impersonate a Peer N label.
export const PRO_GENERATED_PEER_NAME_RE = /^peer(?: \d+)?$/i;

// ─── Misc ──────────────────────────────────────────────────────────

/** A room has this many playlists: "Playlist", "Playlist 2", "Playlist 3". */
export { ROOM_PLAYLIST_COUNT as PLAYLIST_SLOT_COUNT } from '../../cloudflare/room-limits.ts';

export function isPlaylistSlot(value: unknown): value is number {
  return (
    Number.isInteger(value) && (value as number) >= 0 && (value as number) < ROOM_PLAYLIST_COUNT
  );
}
