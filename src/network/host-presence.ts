/**
 * Standard-room host presence.
 *
 * A Standard room lives in the host's browser tab. Since App 9.0.851 a hidden
 * host tab still starts and moves its own local-file audio on a clock that
 * kept running (RO-01), but it keeps refusing guest commands that would start
 * or move it, as the owner decided on 2026-10-16, and says why. A frozen host
 * tab answers nothing at all. Guests learn both:
 *
 * - every ping reply carries `hostHidden` while the host tab is hidden, so the
 *   guest's view heals with the next reply even after a burst of dropped frames;
 * - guests treat {@link HOST_SILENCE_MS} without any host frame as an
 *   unresponsive host (they ping every second, so a live host always answers).
 *
 * A visible host that cannot start playback yet tells the administrator who
 * asked ({@link notifyRequester}): its audio is stopped, or it is still
 * preparing the track.
 *
 * While the host is unresponsive, guests hold room commands with a toast
 * instead of sending them into silence. PRO rooms are server-authoritative and
 * unaffected.
 */

import { isBrowserReportedOffline } from '../core/browser-offline.ts';
import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { MSG } from '../core/constants.ts';
import type { MsgType } from '../core/constants.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { t } from '../i18n/index.ts';
import type { I18nKey } from '../i18n/index.ts';
import {
  isActiveStandardRoomCoordinator,
  isStandardRoomMember,
  subscribeRoomAuthorityLifecycle,
  verifyPeerCapability,
} from '../rooms/authority.ts';
import { getQueueItemById } from '../player/queue-model.ts';
import type { DataConnection, HostPresence, ProtocolMsg } from '../types/index.ts';

/** Guests ping every second, so five seconds of silence is several missed answers. */
export const HOST_SILENCE_MS = 5_000;
/** After a minute of silence the guest is offered to leave the room. */
const HOST_LONG_SILENCE_MS = 60_000;
const WATCHDOG_TIMER = 'host-presence-watchdog';
const WATCHDOG_INTERVAL_MS = 1_000;
/**
 * A ping reply this long after a chat message answers a ping sent after it, on
 * the same ordered link, so the host has the message.
 */
const CHAT_CONFIRM_MS = 2_000;

/**
 * Commands a guest sends for a user action. Pings, file chunks, recovery
 * requests and settings sync are not listed: they must keep flowing so the
 * guest notices when the host answers again.
 */
const GUEST_COMMAND_TYPES: ReadonlySet<string> = new Set<MsgType>([
  MSG.REQUEST_PLAY,
  MSG.REQUEST_PAUSE,
  MSG.REQUEST_SEEK,
  MSG.REQUEST_SKIP_TIME,
  MSG.REQUEST_TRACK_CHANGE,
  MSG.REQUEST_NEXT_TRACK,
  MSG.REQUEST_PREV_TRACK,
  MSG.REQUEST_YOUTUBE_PLAY,
  MSG.REQUEST_YOUTUBE_PAUSE,
  MSG.REQUEST_YOUTUBE_TOGGLE,
  MSG.REQUEST_YOUTUBE_SUB_SEEK,
  MSG.REQUEST_PLAYLIST_ADD_YOUTUBE,
  MSG.REQUEST_PLAYLIST_REMOVE,
  MSG.REQUEST_PLAYLIST_REORDER,
  MSG.REQUEST_PLAYLIST_SWITCH,
  MSG.REQUEST_PLAYLIST_TRANSFER,
  MSG.OPERATOR_FILE_UPLOAD_BATCH_START,
  MSG.REQUEST_SETTING,
  MSG.CHAT,
  MSG.CHAT_WHISPER,
  MSG.REQUEST_CHAT_COMMAND,
  MSG.REQUEST_KICK_DEVICE,
  MSG.REQUEST_KICK_PHYSICAL_DEVICE,
  MSG.REQUEST_DEMO_ENTER,
  MSG.REQUEST_DEMO_EXIT,
]);

/** Held chat says "message"; every other held command says "request". */
const CHAT_COMMAND_TYPES: ReadonlySet<string> = new Set<MsgType>([
  MSG.CHAT,
  MSG.CHAT_WHISPER,
  MSG.REQUEST_CHAT_COMMAND,
]);

function isPageHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

// ─── Guest ──────────────────────────────────────────────────────────

let presence: HostPresence = 'ok';
let hostHidden = false;
/** The join finished; from here on, host silence means something. */
let armed = false;
/** performance.now(), as below: the host is judged only while this page is on screen. */
let lastHostFrameAt = 0;
let longSilenceAnnounced = false;
let watchedConn: DataConnection | null = null;
/** When this guest last sent chat the host has not proved to have, else null. */
let unconfirmedChatAt: number | null = null;

export function getHostPresence(): HostPresence {
  return presence;
}

/**
 * A request that timed out while the host also stopped answering pings failed
 * because the host is asleep, not because of the network or its version.
 */
export const HOST_SILENT_FAILURE_MS = 2_000;

/** Whether the watched host has sent nothing for at least `ms`. */
export function isHostSilentFor(ms: number): boolean {
  return watchedConn !== null && armed && performance.now() - lastHostFrameAt >= ms;
}

function setPresence(next: HostPresence, cause: 'host' | 'reset'): void {
  if (next === presence) return;
  const previous = presence;
  presence = next;
  log.info(`[HostPresence] ${previous} -> ${next} (${cause})`);
  bus.emit('host-presence:changed', next, previous, cause);
}

function evaluate(): void {
  if (!watchedConn || !armed) return;
  const silentMs = performance.now() - lastHostFrameAt;
  if (silentMs >= HOST_SILENCE_MS) {
    setPresence('unresponsive', 'host');
    if (!longSilenceAnnounced && silentMs >= HOST_LONG_SILENCE_MS) {
      longSilenceAnnounced = true;
      bus.emit('host-presence:long-unresponsive');
    }
    return;
  }
  longSilenceAnnounced = false;
  setPresence(hostHidden ? 'background' : 'ok', 'host');
}

/**
 * Any frame from the watched host connection proves the host page is running,
 * and each ping reply says whether its tab is hidden.
 */
export function noteHostFrame(conn: DataConnection, msg: Readonly<Record<string, unknown>>): void {
  if (conn !== watchedConn) return;
  lastHostFrameAt = performance.now();
  if (msg.type === MSG.SYNC_PONG) {
    hostHidden = msg.hostHidden === true;
    if (unconfirmedChatAt !== null && lastHostFrameAt - unconfirmedChatAt >= CHAT_CONFIRM_MS) {
      unconfirmedChatAt = null;
    }
    evaluate();
  } else if (presence === 'unresponsive') {
    evaluate();
  }
}

/** Remembers chat handed to the watched host until a later ping reply confirms it. */
export function noteHostChatSent(conn: DataConnection, msg: { readonly type: string }): void {
  if (conn === watchedConn && CHAT_COMMAND_TYPES.has(msg.type))
    unconfirmedChatAt = performance.now();
}

/** Whether the last chat sent to the host, also a host just lost, may not have arrived. */
export function hasUnconfirmedHostChat(): boolean {
  return unconfirmedChatAt !== null;
}

function watchHostConnection(): void {
  const conn = getState('network.hostConn');
  const next = conn && isStandardRoomMember() ? conn : null;
  if (next === watchedConn) return;
  watchedConn = next;
  // The lost-connection dialog still asks about the connection that ended.
  if (next) unconfirmedChatAt = null;
  hostHidden = false;
  armed = false;
  longSilenceAnnounced = false;
  lastHostFrameAt = 0;
  // A new or closed connection resets quietly: the join and disconnect flows
  // own that UI.
  setPresence('ok', 'reset');
  syncWatchdog();
}

/**
 * The host is judged only while this page is on screen, so the watchdog runs
 * only then. Showing the page again restarts it with an immediate check.
 */
function syncWatchdog(): void {
  if (!watchedConn || isPageHidden()) {
    clearManagedTimer(WATCHDOG_TIMER);
    return;
  }
  setManagedTimer(WATCHDOG_TIMER, tick, WATCHDOG_INTERVAL_MS, { interval: true });
  // Back on screen, this page's own pings resume; restart the silence window.
  // Coming back proves nothing about the host, so a silent host stays silent
  // until one of its frames arrives, and guests are not told it returned.
  if (armed)
    lastHostFrameAt = performance.now() - (presence === 'unresponsive' ? HOST_SILENCE_MS : 0);
  tick();
}

function tick(): void {
  const conn = watchedConn;
  if (!conn || getState('network.hostConn') !== conn) {
    watchHostConnection();
    return;
  }
  // The host is judged only while this page is on screen with an open link.
  if (!armed || !conn.open || isPageHidden()) return;
  evaluate();
}

function armAfterJoin(conn: DataConnection): void {
  if (conn !== watchedConn) return;
  armed = true;
  lastHostFrameAt = performance.now();
}

export function handleHostCommandRejectedMessage(
  data: ProtocolMsg<typeof MSG.HOST_COMMAND_REJECTED>,
  conn: DataConnection,
): void {
  if (conn !== watchedConn) return;
  if (data.reason === 'demo-active') {
    bus.emit('ui:show-toast', t('toast.host_demo_blocked'));
  } else {
    hostHidden = true;
    evaluate();
    bus.emit('ui:show-toast', t('toast.host_background_blocked'));
  }
  bus.emit('host-presence:command-rejected', data.command);
}

/**
 * Hold a guest command bound for the watched host while that host answers
 * nothing, and tell the user why. Returns true when the command was held.
 */
export function refuseHostCommand(
  conn: DataConnection | null | undefined,
  msg: { readonly type: string },
): boolean {
  if (!conn || conn !== watchedConn || presence !== 'unresponsive') return false;
  if (!GUEST_COMMAND_TYPES.has(msg.type)) return false;
  log.info(`[HostPresence] Held ${msg.type}: the host is not responding`);
  // Only the words depend on this device's network: an offline report can be
  // stale, so it never decides whether the command is held.
  const offline = isBrowserReportedOffline();
  bus.emit(
    'ui:show-toast',
    t(
      CHAT_COMMAND_TYPES.has(msg.type)
        ? offline
          ? 'toast.offline_chat'
          : 'toast.host_unresponsive_chat'
        : offline
          ? 'toast.offline_blocked'
          : 'toast.host_unresponsive_blocked',
    ),
  );
  return true;
}

// ─── Host ───────────────────────────────────────────────────────────

/** Tell the administrator whose playback request the host is working on why nothing plays yet. */
export function notifyRequester(conn: DataConnection | undefined, i18nKey: I18nKey): void {
  if (!conn || !verifyPeerCapability(conn, 'playback.control')) return;
  sendAnswer(conn, { type: MSG.OPERATOR_TOAST, i18nKey });
}

function sendAnswer(conn: DataConnection, answer: Readonly<Record<string, unknown>>): void {
  try {
    if (conn.open) conn.send(answer);
  } catch (error) {
    log.debug('[HostPresence] Answer send failed', error);
  }
}

/** The ping-reply field that tells guests this Standard host tab is hidden. */
export function syncPongHostPresence(): { hostHidden?: true } {
  return isPageHidden() && isActiveStandardRoomCoordinator() ? { hostHidden: true } : {};
}

function isLocalFileItem(queueItemId: unknown): boolean {
  return typeof queueItemId === 'string' && getQueueItemById(queueItemId)?.type === 'file';
}

/**
 * Whether a guest command would start local-file audio or move it while it
 * plays. A hidden host refuses both (owner decision 2026-10-16), although
 * since App 9.0.851 its own starts go on a clock that kept running. Entering
 * the guided demo is a start: it stops the room's track on every device and
 * plays the demo's first one, whose start stops while the host is hidden (no
 * demo start goes on that clock). Pause, a paused seek and leaving the demo
 * (which stops its track and puts the room's track back paused) still work,
 * and YouTube commands are left to the iframe, which may keep working in a
 * hidden desktop tab.
 */
function startsOrMovesLocalFile(type: string, msg: Readonly<Record<string, unknown>>): boolean {
  switch (type) {
    case MSG.REQUEST_PLAY:
    case MSG.REQUEST_TRACK_CHANGE:
      return isLocalFileItem(msg.queueItemId);
    case MSG.REQUEST_NEXT_TRACK:
    case MSG.REQUEST_PREV_TRACK:
      // With nothing selected, shuffle starts a row the request cannot name.
      return msg.queueItemId === null && getState('playlist.isShuffle')
        ? getState('playlist.items').some((item) => item.type === 'file')
        : isLocalFileItem(msg.queueItemId);
    case MSG.REQUEST_SEEK:
    case MSG.REQUEST_SKIP_TIME:
      return getState('playback.mode') === 'file' && getState('playback.activity') === 'playing';
    case MSG.REQUEST_DEMO_ENTER:
      return true;
    default:
      return false;
  }
}

/**
 * On a hidden Standard host, refuse a permitted guest command that would start
 * or move local-file audio, instead of letting it fail without a word. Returns
 * true when the command was refused and must not run.
 */
export function refuseWhileHostHidden(
  type: string,
  msg: Readonly<Record<string, unknown>>,
  conn: DataConnection,
): boolean {
  if (!isPageHidden() || !isActiveStandardRoomCoordinator()) return false;
  if (!startsOrMovesLocalFile(type, msg)) return false;
  // A guest whose command its handler would drop anyway is left to that
  // handler: the demo asks for room configuration (src/demo/loader.ts), the
  // others for playback control.
  const capability = type === MSG.REQUEST_DEMO_ENTER ? 'room.configure' : 'playback.control';
  if (!verifyPeerCapability(conn, capability)) return false;
  sendAnswer(conn, { type: MSG.HOST_COMMAND_REJECTED, reason: 'host-hidden', command: type });
  log.info(`[HostPresence] Refused ${type} while the host tab is hidden`);
  return true;
}

/**
 * Commands for the room's own media. During the host's demo they would load a
 * room track under the demo, or stop, start or move the demo's track, on every
 * device.
 */
const ROOM_PLAYBACK_COMMAND_TYPES: ReadonlySet<string> = new Set<MsgType>([
  MSG.REQUEST_PLAY,
  MSG.REQUEST_PAUSE,
  MSG.REQUEST_SEEK,
  MSG.REQUEST_SKIP_TIME,
  MSG.REQUEST_TRACK_CHANGE,
  MSG.REQUEST_NEXT_TRACK,
  MSG.REQUEST_PREV_TRACK,
  MSG.REQUEST_YOUTUBE_PLAY,
  MSG.REQUEST_YOUTUBE_PAUSE,
  MSG.REQUEST_YOUTUBE_TOGGLE,
  MSG.REQUEST_YOUTUBE_SUB_SEEK,
]);

/**
 * While the Standard host is in the demo, refuse a permitted guest's command
 * for the room's media and tell that guest why (owner decision 2026-12-25).
 * Playlist requests carry a request ID and are refused in player/playlist.ts.
 */
export function refuseDuringHostDemo(type: string, conn: DataConnection): boolean {
  if (!getState('demo.active') || !isActiveStandardRoomCoordinator()) return false;
  if (!ROOM_PLAYBACK_COMMAND_TYPES.has(type)) return false;
  if (!verifyPeerCapability(conn, 'playback.control')) return false;
  sendAnswer(conn, { type: MSG.HOST_COMMAND_REJECTED, reason: 'demo-active', command: type });
  log.info(`[HostPresence] Refused ${type} during the demo`);
  return true;
}

// ─── Init ───────────────────────────────────────────────────────────

let initialized = false;

export function initHostPresence(): void {
  if (initialized) return;
  initialized = true;
  subscribeRoomAuthorityLifecycle(watchHostConnection);
  bus.on('network:peer-connected', armAfterJoin);
  document.addEventListener('visibilitychange', syncWatchdog);
}

export const hostPresenceTimingForTests = {
  silenceMs: HOST_SILENCE_MS,
  longSilenceMs: HOST_LONG_SILENCE_MS,
} as const;

/** Test seam: return the module to its initial state. */
export function resetHostPresenceForTests(): void {
  clearManagedTimer(WATCHDOG_TIMER);
  presence = 'ok';
  hostHidden = false;
  armed = false;
  lastHostFrameAt = 0;
  longSilenceAnnounced = false;
  watchedConn = null;
  unconfirmedChatAt = null;
}
