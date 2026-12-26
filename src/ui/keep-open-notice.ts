/**
 * Keep-the-app-open guidance.
 *
 * Background playback of local files is supported since App 9.0.851, so only
 * YouTube still needs the app on screen, and in a Standard room a hidden or
 * frozen host can still stop the whole room. The first time this device's
 * playlist holds a YouTube track in a started session, it gets one dialog
 * saying so, whether this user added the track, the host did, or the room had
 * one on joining; in a PRO room, where the server keeps the room, the dialog
 * leaves out the host sentence. Once the dialog was shown, the device keeps a
 * record that it was told and is not told again (owner decision 2026-12-02).
 * A notice still waiting behind another dialog when the page goes is told on
 * the next page.
 *
 * Standard-room guests also get a chat row in their own chat when the host
 * goes to the background or stops answering, and another when it returns, and
 * an offer to leave after a long silence. These rows are local to each guest
 * and never sent to the room.
 */

import { isBrowserReportedOffline } from '../core/browser-offline.ts';
import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { forgetJoinedRoom } from '../core/navigation.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { scheduleDocumentReload } from '../core/session-reset.ts';
import { announceSystemMessageLocally } from '../chat/protocol.ts';
import { t } from '../i18n/index.ts';
import { getHostPresence } from '../network/host-presence.ts';
import { getRoomContext } from '../rooms/authority.ts';
import type { HostPresence } from '../types/index.ts';
import { showDialog } from './dialog.ts';

/** A host that only glances at another app should not post a chat row. */
const BACKGROUND_NOTICE_DELAY_MS = 2_000;
const BACKGROUND_NOTICE_TIMER = 'host-presence-notice-delay';

// ─── First YouTube ──────────────────────────────────────────────────

/** This device's record that it was told; '1' once the dialog was shown. */
const KEEP_OPEN_SHOWN_KEY = 'musixquare-keep-open-seen-v1';
/**
 * This page asked for the notice or found the record. It also covers this
 * page when local storage cannot be read or written.
 */
let keepOpenShown = false;

function hasShownKeepOpenNotice(): boolean {
  if (keepOpenShown) return true;
  try {
    keepOpenShown = localStorage.getItem(KEEP_OPEN_SHOWN_KEY) === '1';
  } catch {
    // Blocked storage: this page still tells only once.
  }
  return keepOpenShown;
}

/**
 * Written once the dialog settles, not when it is asked for: a dialog queued
 * behind another one is lost with its page, so this device would never see
 * it. A page that goes while the dialog is open tells once more.
 */
function recordKeepOpenNoticeShown(): void {
  try {
    localStorage.setItem(KEEP_OPEN_SHOWN_KEY, '1');
  } catch {
    // Blocked storage: a later page may tell again, once.
  }
}

function offerKeepOpenOnFirstYouTube(): void {
  if (keepOpenShown) return;
  if (!getState('setup.sessionStarted') || getState('demo.active')) return;
  if (!getState('playlist.items').some((item) => item.type === 'youtube')) return;
  if (hasShownKeepOpenNotice()) return;
  keepOpenShown = true;
  showDialog({
    title: t('dialog.keep_open_title'),
    message: t(
      getRoomContext().kind === 'pro' ? 'dialog.keep_open_message_pro' : 'dialog.keep_open_message',
    ),
    buttonText: t('dialog.got_it'),
  })
    .then((result) => {
      // A fallback still showed the copy, as a toast.
      if (result.action !== 'superseded') recordKeepOpenNoticeShown();
    })
    .catch((error: unknown) => log.warn('[KeepOpen] First-YouTube notice failed', error));
}

// ─── Host presence ──────────────────────────────────────────────────

/**
 * The away row this guest last posted while the host has been away, or null
 * when it posted none. One row per change: going silent after the background
 * row posts once more, and answering again from the background adds nothing.
 */
let awayNotice: Exclude<HostPresence, 'ok'> | null = null;
/** The last away row blamed this device's network, so the return row matches. */
let awayNoticeOffline = false;
let leaveOffer: AbortController | null = null;

function postHostBackground(): void {
  if (awayNotice !== null || getHostPresence() !== 'background') return;
  awayNotice = 'background';
  awayNoticeOffline = false;
  announceSystemMessageLocally('chat.host_background_system_message');
}

function postHostUnresponsive(): void {
  clearManagedTimer(BACKGROUND_NOTICE_TIMER);
  if (awayNotice === 'unresponsive') return;
  awayNotice = 'unresponsive';
  // With no network here, the silence says nothing about the host.
  awayNoticeOffline = isBrowserReportedOffline();
  announceSystemMessageLocally(
    awayNoticeOffline
      ? 'chat.network_lost_system_message'
      : 'chat.host_unresponsive_system_message',
  );
}

/** Ends the away episode; a reset of the connection posts no return. */
function endHostAway(cause: 'host' | 'reset'): void {
  clearManagedTimer(BACKGROUND_NOTICE_TIMER);
  const posted = awayNotice !== null;
  awayNotice = null;
  if (!posted || cause !== 'host') return;
  announceSystemMessageLocally(
    awayNoticeOffline ? 'chat.network_back_system_message' : 'chat.host_back_system_message',
  );
}

function withdrawLeaveOffer(): void {
  leaveOffer?.abort();
  leaveOffer = null;
}

function offerToLeave(): void {
  if (leaveOffer || getHostPresence() !== 'unresponsive') return;
  const offer = new AbortController();
  leaveOffer = offer;
  const offline = isBrowserReportedOffline();
  // Keep waiting is the exit, so it sits on the left and takes the initial
  // focus; Back keeps waiting too. Only the primary Leave session leaves, in
  // the danger tone of the leave confirmation (owner decision 2026-10-29).
  showDialog({
    title: t(offline ? 'network.disconnected' : 'dialog.host_unresponsive_title'),
    message: t(offline ? 'dialog.offline_message' : 'dialog.host_unresponsive_message'),
    buttonText: t('dialog.leave_session'),
    secondaryText: t('dialog.keep_waiting'),
    tone: 'danger',
    signal: offer.signal,
  })
    .then((result) => {
      if (leaveOffer === offer) leaveOffer = null;
      if (result.action !== 'ok') return;
      // Left by choice: the reload opens the home screen, not this room.
      forgetJoinedRoom();
      scheduleDocumentReload(t('dialog.leaving_session'));
    })
    .catch((error: unknown) => {
      if (leaveOffer === offer) leaveOffer = null;
      log.warn('[KeepOpen] Leave offer failed', error);
    });
}

function handlePresenceChanged(
  next: HostPresence,
  _previous: HostPresence,
  cause: 'host' | 'reset',
): void {
  if (next !== 'unresponsive') withdrawLeaveOffer();
  if (next === 'ok') {
    endHostAway(cause);
    return;
  }
  if (next === 'unresponsive') {
    postHostUnresponsive();
    return;
  }
  if (awayNotice === null) {
    setManagedTimer(BACKGROUND_NOTICE_TIMER, postHostBackground, BACKGROUND_NOTICE_DELAY_MS);
  }
}

// ─── Init ───────────────────────────────────────────────────────────

let initialized = false;

export function initKeepOpenNotice(): void {
  if (initialized) return;
  initialized = true;
  bus.on('state:playlist.items', offerKeepOpenOnFirstYouTube);
  bus.on('state:demo.active', offerKeepOpenOnFirstYouTube);
  // A guest joining a room with media gets the playlist before its session
  // counts as started, so check again once it does.
  bus.on('state:setup.sessionStarted', offerKeepOpenOnFirstYouTube);
  bus.on('host-presence:changed', handlePresenceChanged);
  bus.on('host-presence:long-unresponsive', offerToLeave);
}
