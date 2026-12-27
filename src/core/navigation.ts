/**
 * Navigation intents of the app, each run behind the navigation owner's reset
 * screen (core/session-reset.ts, RO-23). Requesters choose the intent and the
 * message; the URL, the history mode and the room-code check live here, at the
 * one sink each intent has.
 */

import { JOINED_ROOM_KEY, RECONNECT_TARGET_KEY } from './navigation-contract.ts';
import { scheduleSessionReset } from './session-reset.ts';
import { carryVisitLanguage } from '../i18n/visit-language.ts';

interface LocationReplacer {
  replace(url: string): void;
}

/** The only room-code shape a navigation may put into the path. */
const ROOM_CODE_PATTERN = /^\d{6}$/;

/** Keep the Standard room a guest joined, so a reload opens its Start screen. */
export function rememberJoinedRoom(code: string): void {
  if (!isRoomStartCode(code)) return;
  try {
    globalThis.sessionStorage?.setItem(JOINED_ROOM_KEY, code);
  } catch {
    // Refused storage: a reload shows the first screen.
  }
}

/** The guest left on purpose or was removed, or the room is gone. */
export function forgetJoinedRoom(): void {
  try {
    globalThis.sessionStorage?.removeItem(JOINED_ROOM_KEY);
  } catch {
    // Refused storage kept nothing to forget.
  }
}

/** The room a reload of this tab returns to, or ''. */
export function readJoinedRoom(): string {
  try {
    const code = globalThis.sessionStorage?.getItem(JOINED_ROOM_KEY);
    return isRoomStartCode(code) ? code : '';
  } catch {
    return '';
  }
}

/** Leave the current route without keeping an auto-join room URL in history. */
export function navigateToAppHome(location: LocationReplacer = window.location): void {
  forgetJoinedRoom();
  carryVisitLanguage();
  location.replace('/');
}

function pushAppHome(): void {
  forgetJoinedRoom();
  carryVisitLanguage();
  window.location.href = '/';
}

/**
 * Leave for the app home. `replace` drops the current route from history, as
 * leaving a room does. `push` keeps it as a Back entry: the setup-guest Back
 * buttons keep that by owner decision (Phase 2, decision 6, 2026-10-23).
 */
export function navigateHome(message: string, options: { history: 'replace' | 'push' }): void {
  scheduleSessionReset(message, options.history === 'replace' ? navigateToAppHome : pushAppHome);
}

/**
 * The address the Back guard's entries carry. A PRO room keeps its own address
 * while it is open, but Back can land on the entry from before that address was
 * written (a PIN dialog arms the guard first): staying names the room again. A
 * Standard room has no address of its own. Back can land on the entry of its
 * invite (a window opened there armed the guard), and staying takes the code
 * away again: a reload would otherwise ask to join a room that may have ended.
 */
export function currentRoomPageUrl(
  room: { kind: string; roomId: string | null },
  sessionStarted: boolean,
): string {
  const { pathname, hash, href } = window.location;
  if (room.kind !== 'pro') {
    return sessionStarted && /^\/\d{6}\/?$/.test(pathname) ? `/${hash}` : href;
  }
  return isRoomStartCode(room.roomId) && pathname.slice(1, 7) !== room.roomId
    ? `/${room.roomId}`
    : href;
}

interface RoomStartReturn {
  /** Shown on the reset screen. */
  readonly message: string;
  /** Mark the next document's join as a reconnect; setup's join error reads it. */
  readonly reconnect: boolean;
  /** Runs instead of any navigation when the code is not a six-digit room code. */
  readonly fallback: () => void;
  /** A bounded step before the navigation (core/session-reset.ts). */
  readonly prepare?: ((signal: AbortSignal) => Promise<void>) | undefined;
  /**
   * Runs once if this document stays: the return never committed, or another
   * navigation already held the page. Not called after the fallback runs.
   */
  readonly onRecovered?: () => void;
}

/**
 * Whether `code` can lead back to a room's Start screen: the one check
 * returnToRoomStart makes, for a caller whose copy says where its action goes.
 */
export function isRoomStartCode(code: unknown): code is string {
  return typeof code === 'string' && ROOM_CODE_PATTERN.test(code);
}

/**
 * Return to a room's Start screen (its /CODE invite page), as a pushed history
 * entry like every /CODE return. The code is checked here, at the navigation
 * sink, so nothing else can put "../path" into the URL; anything but a
 * six-digit room code runs `fallback` instead. Returns whether it was a code.
 */
export function returnToRoomStart(code: unknown, options: RoomStartReturn): boolean {
  if (!isRoomStartCode(code)) {
    options.fallback();
    return false;
  }
  if (options.reconnect) {
    try {
      globalThis.sessionStorage?.setItem(RECONNECT_TARGET_KEY, code);
    } catch {
      // Storage can be denied in private or embedded contexts; return anyway.
    }
  }
  const handle = scheduleSessionReset(options.message, {
    prepare: options.prepare,
    navigate: () => {
      carryVisitLanguage();
      window.location.href = `/${code}`;
    },
  });
  const { onRecovered } = options;
  if (onRecovered) {
    if (handle) handle.onRecovered(onRecovered);
    else onRecovered();
  }
  return true;
}
