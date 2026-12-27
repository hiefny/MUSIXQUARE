/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  currentRoomPageUrl,
  navigateHome,
  navigateToAppHome,
  readJoinedRoom,
  rememberJoinedRoom,
  returnToRoomStart,
} from '../navigation.ts';
import {
  JOINED_ROOM_KEY,
  NAVIGATION_COMMIT_TIMEOUT_MS,
  RECONNECT_TARGET_KEY,
} from '../navigation-contract.ts';
import { setVisitLanguage, takeCarriedLanguage } from '../../i18n/visit-language.ts';
import {
  isSessionResetPending,
  scheduleDocumentReload,
  scheduleSessionReset,
} from '../session-reset.ts';
import {
  IN_ROOM,
  MSG_LEAVING,
  MSG_REFRESHING,
  PAINT_MS,
  bootPageNavigationShell,
  type PageNavigationShell,
} from './__helpers__/page-navigation-harness.ts';

/** A synthetic six-digit room code. */
const ROOM_CODE = '123456';

describe('the address the Back guard carries', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('names an open PRO room again after Back left its address', () => {
    window.history.replaceState(null, '', '/');
    expect(currentRoomPageUrl({ kind: 'pro', roomId: '000001' }, true)).toBe('/000001');
  });

  it('drops the invite code again after Back left a Standard room its address', () => {
    window.history.replaceState(null, '', `/${ROOM_CODE}#queue`);
    expect(currentRoomPageUrl({ kind: 'standard', roomId: ROOM_CODE }, true)).toBe('/#queue');
  });

  it.each([
    ['/000001?panel=connect#queue', { kind: 'pro', roomId: '000001' }, true],
    ['/', { kind: 'pro', roomId: null }, true],
    ['/', { kind: 'standard', roomId: '123456' }, true],
    // The invite screen itself: a reload has to open the same invite.
    ['/123456', { kind: 'standard', roomId: null }, false],
  ])('keeps the current address %s for %o', (path, room, sessionStarted) => {
    window.history.replaceState(null, '', path);
    expect(currentRoomPageUrl(room, sessionStarted)).toBe(window.location.href);
  });
});

describe('app home navigation', () => {
  it('replaces the active room route with the app home path', () => {
    const replace = vi.fn();

    navigateToAppHome({ replace });

    expect(replace).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledWith('/');
  });

  // `/` and a room address own no language, so the page they open is told once.
  it('carries the language of a visit on a localized address', () => {
    setVisitLanguage('ja');
    navigateToAppHome({ replace: vi.fn() });
    expect(takeCarriedLanguage()).toBe('ja');

    setVisitLanguage(null);
    navigateToAppHome({ replace: vi.fn() });
    expect(takeCarriedLanguage()).toBeNull();
  });
});

describe('the Standard room a reload returns to', () => {
  beforeEach(() => sessionStorage.clear());

  it('keeps only a room code', () => {
    rememberJoinedRoom('../123456');
    expect(readJoinedRoom()).toBe('');
    sessionStorage.setItem(JOINED_ROOM_KEY, '../123456');
    expect(readJoinedRoom()).toBe('');
    rememberJoinedRoom(ROOM_CODE);
    expect(readJoinedRoom()).toBe(ROOM_CODE);
  });

  it('leaves a reload on the first screen when the browser refuses storage', () => {
    rememberJoinedRoom(ROOM_CODE);
    const refusals = (['getItem', 'setItem', 'removeItem'] as const).map((method) =>
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      }),
    );
    try {
      expect(() => rememberJoinedRoom(ROOM_CODE)).not.toThrow();
      expect(readJoinedRoom()).toBe('');
      expect(() => navigateToAppHome({ replace: vi.fn() })).not.toThrow();
    } finally {
      for (const refusal of refusals) refusal.mockRestore();
    }
  });

  it('is forgotten when the page goes to the app home (the logo, and Back without history)', () => {
    rememberJoinedRoom(ROOM_CODE);
    navigateToAppHome({ replace: vi.fn() });
    expect(readJoinedRoom()).toBe('');
  });
});

// C6-3: the home and return-to-room-start intents, at the owner boundary (the
// real reset with recorded location sinks; see the page navigation harness).
describe('navigation intents', () => {
  let shell: PageNavigationShell;

  beforeEach(() => {
    vi.useFakeTimers();
    shell = bootPageNavigationShell({ app: IN_ROOM });
  });

  afterEach(() => {
    shell.dispose();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it.each([
    ['replace', 'replace'],
    ['push', 'href'],
  ] as const)(
    'navigates home behind the reset screen, keeping history as %s',
    async (history, op) => {
      rememberJoinedRoom(ROOM_CODE);
      navigateHome(MSG_LEAVING, { history });

      expect(isSessionResetPending()).toBe(true);
      expect(shell.resetMessage()).toBe(MSG_LEAVING);
      expect(shell.sinks.calls).toEqual([]);
      await vi.advanceTimersByTimeAsync(PAINT_MS);
      // 'push' is the setup-guest Back buttons' location.href = '/', kept by the
      // owner's Phase 2 decision 6; every other home navigation replaces.
      expect(shell.sinks.calls).toEqual([expect.objectContaining({ op, url: '/' })]);
      // Leave and the Start screen's Back both end the return to the room.
      expect(readJoinedRoom()).toBe('');
      expect(shell.beforeunloadPrompts()).toBe(false);
    },
  );

  it('returns to the room Start screen as a pushed entry and marks the reconnect before the reset', async () => {
    const fallback = vi.fn();

    expect(
      returnToRoomStart(ROOM_CODE, { message: MSG_REFRESHING, reconnect: true, fallback }),
    ).toBe(true);

    // setup's join error reads the marker in the next document.
    expect(sessionStorage.getItem(RECONNECT_TARGET_KEY)).toBe(ROOM_CODE);
    expect(shell.resetMessage()).toBe(MSG_REFRESHING);
    await vi.advanceTimersByTimeAsync(PAINT_MS);
    expect(shell.sinks.calls).toEqual([
      expect.objectContaining({ op: 'href', url: `/${ROOM_CODE}` }),
    ]);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('carries the language of a visit on a localized address to the room Start screen', async () => {
    setVisitLanguage('ja');
    returnToRoomStart(ROOM_CODE, { message: MSG_REFRESHING, reconnect: false, fallback: vi.fn() });
    await vi.advanceTimersByTimeAsync(PAINT_MS);
    setVisitLanguage(null);
    expect(takeCarriedLanguage()).toBe('ja');
  });

  it.each([
    ['the return to a room', `/${ROOM_CODE}`],
    ['a reload', null],
  ])('carries it too when an update has to start before %s', async (_name, url) => {
    let started = (): void => undefined;
    const prepare = (): Promise<void> =>
      new Promise<void>((resolve) => {
        started = resolve;
      });
    setVisitLanguage('ja');
    if (url) {
      returnToRoomStart(ROOM_CODE, {
        message: MSG_REFRESHING,
        reconnect: true,
        fallback: vi.fn(),
        prepare,
      });
    } else {
      scheduleDocumentReload(MSG_REFRESHING, undefined, prepare);
    }
    await vi.advanceTimersByTimeAsync(PAINT_MS);
    expect(shell.sinks.calls).toEqual([]);
    // Nothing is left behind for another document while the page still waits.
    expect(takeCarriedLanguage()).toBeNull();

    started();
    await vi.advanceTimersByTimeAsync(0);
    expect(shell.sinks.calls).toEqual([
      expect.objectContaining(url ? { op: 'href', url } : { op: 'reload' }),
    ]);
    setVisitLanguage(null);
    expect(takeCarriedLanguage()).toBe('ja');
  });

  it('writes no reconnect marker for a plain return', async () => {
    returnToRoomStart(ROOM_CODE, { message: MSG_REFRESHING, reconnect: false, fallback: vi.fn() });

    expect(sessionStorage.getItem(RECONNECT_TARGET_KEY)).toBeNull();
    await vi.advanceTimersByTimeAsync(PAINT_MS);
    expect(shell.sinks.calls).toEqual([
      expect.objectContaining({ op: 'href', url: `/${ROOM_CODE}` }),
    ]);
  });

  it.each([['../123456'], ['12345'], ['1234567'], ['12345a'], [''], [null], [undefined], [123456]])(
    'runs the fallback instead of navigating for %j',
    async (code) => {
      const fallback = vi.fn();
      const onRecovered = vi.fn();

      expect(
        returnToRoomStart(code, {
          message: MSG_REFRESHING,
          reconnect: true,
          fallback,
          onRecovered,
        }),
      ).toBe(false);

      expect(fallback).toHaveBeenCalledOnce();
      expect(sessionStorage.getItem(RECONNECT_TARGET_KEY)).toBeNull();
      expect(isSessionResetPending()).toBe(false);
      await vi.advanceTimersByTimeAsync(PAINT_MS + NAVIGATION_COMMIT_TIMEOUT_MS);
      expect(shell.sinks.calls).toEqual([]);
      // The fallback owns what happens next; the return reports nothing.
      expect(onRecovered).not.toHaveBeenCalled();
    },
  );

  it('reports a return that never commits once, when the reset recovers', async () => {
    const onRecovered = vi.fn();
    returnToRoomStart(ROOM_CODE, {
      message: MSG_REFRESHING,
      reconnect: true,
      fallback: vi.fn(),
      onRecovered,
    });

    await vi.advanceTimersByTimeAsync(PAINT_MS + NAVIGATION_COMMIT_TIMEOUT_MS - 1);
    expect(onRecovered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onRecovered).toHaveBeenCalledOnce();
    expect(isSessionResetPending()).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onRecovered).toHaveBeenCalledOnce();
  });

  it('reports a return refused because another navigation holds the page at once, and still marks it', () => {
    scheduleSessionReset(MSG_LEAVING, vi.fn());
    const onRecovered = vi.fn();

    returnToRoomStart(ROOM_CODE, {
      message: MSG_REFRESHING,
      reconnect: true,
      fallback: vi.fn(),
      onRecovered,
    });

    expect(onRecovered).toHaveBeenCalledOnce();
    expect(shell.resetMessage()).toBe(MSG_LEAVING);
    expect(sessionStorage.getItem(RECONNECT_TARGET_KEY)).toBe(ROOM_CODE);
  });

  it('stays silent once the return commits', async () => {
    const onRecovered = vi.fn();
    returnToRoomStart(ROOM_CODE, {
      message: MSG_REFRESHING,
      reconnect: true,
      fallback: vi.fn(),
      onRecovered,
    });

    await vi.advanceTimersByTimeAsync(PAINT_MS);
    shell.leaveDocument(false);
    await vi.advanceTimersByTimeAsync(NAVIGATION_COMMIT_TIMEOUT_MS + 10_000);
    expect(onRecovered).not.toHaveBeenCalled();
    expect(isSessionResetPending()).toBe(true);
  });
});
