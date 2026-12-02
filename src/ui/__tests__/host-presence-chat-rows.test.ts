/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataConnection } from '../../types/index.ts';

// The guest's host rows end to end: the real host-presence watchdog, the real
// keep-open notice and the real chat route for local system rows. Only the
// dialog is stubbed, for the leave offer.
vi.mock('../dialog.ts', () => ({ showDialog: vi.fn(() => new Promise(() => {})) }));

const NOTICE_TIMER = 'host-presence-notice-delay';

type FakeConnection = DataConnection & { send: ReturnType<typeof vi.fn> };

type Modules = {
  bus: typeof import('../../core/events.ts').bus;
  setState: typeof import('../../core/state.ts').setState;
  getManagedTimer: typeof import('../../core/timers.ts').getManagedTimer;
  t: typeof import('../../i18n/index.ts').t;
  presence: typeof import('../../network/host-presence.ts');
  MSG: typeof import('../../core/constants.ts').MSG;
};

let m: Modules;
let rows: string[];
let toasts: string[];
let visibility: DocumentVisibilityState = 'visible';

function setVisibility(next: DocumentVisibilityState): void {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
}

function connection(peer: string): FakeConnection {
  return { peer, open: true, send: vi.fn() } as unknown as FakeConnection;
}

function joinAsGuest(conn: DataConnection): void {
  m.setState('network.appRole', 'guest');
  m.setState('network.hostConn', conn);
  m.bus.emit('network:peer-connected', conn);
}

/** The host answers a ping, hidden or on screen. */
function pong(conn: DataConnection, hostHidden = false): void {
  m.presence.noteHostFrame(conn, { type: m.MSG.SYNC_PONG, ...(hostHidden ? { hostHidden } : {}) });
}

const BACKGROUND = (): string => m.t('chat.host_background_system_message');
const UNRESPONSIVE = (): string => m.t('chat.host_unresponsive_system_message');
const BACK = (): string => m.t('chat.host_back_system_message');

let visibilityListeners: EventListenerOrEventListenerObject[] = [];
const addListener = document.addEventListener.bind(document);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  visibility = 'visible';
  // Each test boots fresh modules; drop the previous page's visibility hook.
  for (const listener of visibilityListeners)
    document.removeEventListener('visibilitychange', listener);
  visibilityListeners = [];
  vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
    if (type === 'visibilitychange' && listener) visibilityListeners.push(listener);
    addListener(type, listener, options);
  });
  const [events, state, timers, i18n, presence, constants, keepOpen] = await Promise.all([
    import('../../core/events.ts'),
    import('../../core/state.ts'),
    import('../../core/timers.ts'),
    import('../../i18n/index.ts'),
    import('../../network/host-presence.ts'),
    import('../../core/constants.ts'),
    import('../keep-open-notice.ts'),
    import('../../chat/protocol.ts'),
  ]);
  state.resetState();
  m = {
    bus: events.bus,
    setState: state.setState,
    getManagedTimer: timers.getManagedTimer,
    t: i18n.t,
    presence,
    MSG: constants.MSG,
  };
  rows = [];
  toasts = [];
  m.bus.on('chat:system-message', (text) => rows.push(text));
  m.bus.on('ui:show-toast', (text) => toasts.push(text));
  presence.initHostPresence();
  keepOpen.initKeepOpenNotice();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('guest chat rows about the Standard host', () => {
  it('tells a guest who joins while the host is away once, after two seconds, and never sends it', () => {
    const host = connection('host');
    joinAsGuest(host);
    pong(host, true);

    vi.advanceTimersByTime(1_999);
    expect(rows).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(rows).toEqual([BACKGROUND()]);

    // The hidden host keeps answering pings: nothing more is posted.
    for (let second = 0; second < 10; second += 1) {
      vi.advanceTimersByTime(1_000);
      pong(host, true);
    }
    expect(rows).toEqual([BACKGROUND()]);

    pong(host);
    expect(rows).toEqual([BACKGROUND(), BACK()]);
    // Each row is this guest's own, never sent to the room.
    expect(host.send).not.toHaveBeenCalled();
  });

  it('escalates once when the host in the background goes silent, then tells its return', () => {
    const host = connection('host');
    joinAsGuest(host);
    pong(host, true);
    vi.advanceTimersByTime(2_000);

    vi.advanceTimersByTime(5_000);
    expect(m.presence.getHostPresence()).toBe('unresponsive');
    expect(rows).toEqual([BACKGROUND(), UNRESPONSIVE()]);

    // The held-command toast still explains a held command.
    expect(m.presence.refuseHostCommand(host, { type: m.MSG.CHAT })).toBe(true);
    expect(toasts).toEqual([m.t('toast.host_unresponsive_chat')]);

    pong(host);
    expect(rows).toEqual([BACKGROUND(), UNRESPONSIVE(), BACK()]);
    expect(host.send).not.toHaveBeenCalled();
  });

  it('posts no return when the host link closes, and leaves no notice timer', () => {
    const host = connection('host');
    joinAsGuest(host);
    pong(host, true);
    vi.advanceTimersByTime(5_000);
    expect(rows).toEqual([BACKGROUND(), UNRESPONSIVE()]);

    m.setState('network.hostConn', null);

    expect(m.presence.getHostPresence()).toBe('ok');
    expect(m.getManagedTimer(NOTICE_TIMER)).toBeNull();
    vi.advanceTimersByTime(10_000);
    expect(rows).toEqual([BACKGROUND(), UNRESPONSIVE()]);
  });

  it('posts no return when only this guest looked away while the host stays silent', () => {
    const host = connection('host');
    joinAsGuest(host);
    vi.advanceTimersByTime(5_000);
    expect(rows).toEqual([UNRESPONSIVE()]);

    setVisibility('hidden');
    vi.advanceTimersByTime(3_000);
    setVisibility('visible');
    vi.advanceTimersByTime(10_000);

    expect(rows).toEqual([UNRESPONSIVE()]);

    // The host's first answer is the return.
    pong(host);
    expect(rows).toEqual([UNRESPONSIVE(), BACK()]);
  });

  it('offers to leave after a long silence as before', () => {
    const host = connection('host');
    let longSilences = 0;
    m.bus.on('host-presence:long-unresponsive', () => {
      longSilences += 1;
    });
    joinAsGuest(host);

    vi.advanceTimersByTime(m.presence.hostPresenceTimingForTests.longSilenceMs);

    expect(longSilences).toBe(1);
    expect(rows).toEqual([UNRESPONSIVE()]);
  });
});
