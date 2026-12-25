/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { HostPresence } from '../../types/index.ts';

const mocks = vi.hoisted(() => ({
  showDialog: vi.fn(),
  showLoader: vi.fn(),
  updateLoader: vi.fn(),
  showToast: vi.fn(),
  announceSystemMessageLocally: vi.fn(),
  scheduleDocumentReload: vi.fn(),
  presence: { current: 'ok' as HostPresence },
}));

vi.mock('../dialog.ts', () => ({ showDialog: mocks.showDialog }));
vi.mock('../toast.ts', () => ({
  showLoader: mocks.showLoader,
  updateLoader: mocks.updateLoader,
  showToast: mocks.showToast,
}));
vi.mock('../../chat/protocol.ts', () => ({
  announceSystemMessageLocally: mocks.announceSystemMessageLocally,
}));
vi.mock('../../core/session-reset.ts', () => ({
  scheduleDocumentReload: mocks.scheduleDocumentReload,
}));
vi.mock('../../network/host-presence.ts', () => ({
  getHostPresence: () => mocks.presence.current,
}));

const APP_USED_KEY = 'musixquare-app-used-v1';
/** This device's record that the YouTube keep-open notice was shown. */
const KEEP_OPEN_SHOWN_KEY = 'musixquare-keep-open-seen-v1';

const FILE_ITEM = {
  queueItemId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  type: 'file',
  name: 'song.mp3',
  videoId: null,
  playlistId: null,
};
const YOUTUBE_ITEM = {
  queueItemId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  type: 'youtube',
  name: 'Video one',
  videoId: 'aaaaaaaaaaa',
  playlistId: null,
};
const SECOND_YOUTUBE_ITEM = {
  queueItemId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  type: 'youtube',
  name: 'Video two',
  videoId: 'bbbbbbbbbbb',
  playlistId: null,
};

type Modules = {
  bus: typeof import('../../core/events.ts').bus;
  setState: typeof import('../../core/state.ts').setState;
  t: typeof import('../../i18n/index.ts').t;
};

const storageBlocks: MockInstance[] = [];

/** Storage that throws on every read and write, as in a blocked private window. */
function blockStorage(): void {
  const refuse = (): never => {
    throw new DOMException('Storage is blocked', 'SecurityError');
  };
  storageBlocks.push(
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse),
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse),
  );
}

function unblockStorage(): void {
  for (const block of storageBlocks.splice(0)) block.mockRestore();
}

/** A new page on this device: fresh modules, the same local storage. */
async function boot(
  firstVisit: boolean,
  options: { blockStorage?: boolean } = {},
): Promise<Modules> {
  vi.resetModules();
  unblockStorage();
  if (firstVisit) localStorage.removeItem(APP_USED_KEY);
  else localStorage.setItem(APP_USED_KEY, '1');
  const [{ bus }, { setState, resetState }, { t }, { initKeepOpenNotice }] = await Promise.all([
    import('../../core/events.ts'),
    import('../../core/state.ts'),
    import('../../i18n/index.ts'),
    import('../keep-open-notice.ts'),
  ]);
  resetState();
  if (options.blockStorage) blockStorage();
  initKeepOpenNotice();
  // The Start gesture records app use after boot.
  if (!options.blockStorage) localStorage.setItem(APP_USED_KEY, '1');
  setState('setup.sessionStarted', true);
  return { bus, setState, t };
}

function setPlaylist(setState: Modules['setState'], ...items: readonly object[]): void {
  setState('playlist.items', items as never);
}

function presence(bus: Modules['bus'], next: HostPresence, cause: 'host' | 'reset' = 'host'): void {
  const previous = mocks.presence.current;
  mocks.presence.current = next;
  bus.emit('host-presence:changed', next, previous, cause);
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.showDialog.mockReset().mockResolvedValue({ action: 'ok' });
  mocks.showLoader.mockReset();
  mocks.updateLoader.mockReset();
  mocks.showToast.mockReset();
  mocks.announceSystemMessageLocally.mockReset();
  mocks.scheduleDocumentReload.mockReset();
  mocks.presence.current = 'ok';
});

afterEach(() => {
  vi.useRealTimers();
  onLine?.mockRestore();
  onLine = null;
  unblockStorage();
  localStorage.clear();
});

let onLine: MockInstance | null = null;
function goOffline(): void {
  onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
}

describe('YouTube keep-open notice', () => {
  // Background playback is supported since App 9.0.851, so only YouTube
  // still needs the app on screen. The notice opens once per device, the
  // first time its playlist holds a YouTube track (owner, 2026-12-02).

  it('stays quiet while the playlist holds only local files, even on a first visit', async () => {
    const { setState } = await boot(true);

    setPlaylist(setState, FILE_ITEM);

    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEEP_OPEN_SHOWN_KEY)).toBeNull();
  });

  it('tells someone who has used MUSIXQUARE before, once, when the first YouTube track appears', async () => {
    const { setState, t } = await boot(false);
    setPlaylist(setState, FILE_ITEM);
    expect(mocks.showDialog).not.toHaveBeenCalled();

    // This user or the host adds a YouTube track, then another.
    setPlaylist(setState, FILE_ITEM, YOUTUBE_ITEM);
    setPlaylist(setState, FILE_ITEM, YOUTUBE_ITEM, SECOND_YOUTUBE_ITEM);

    expect(mocks.showDialog).toHaveBeenCalledTimes(1);
    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: t('dialog.keep_open_title'),
      message: t('dialog.keep_open_message'),
      buttonText: t('dialog.got_it'),
    });
  });

  it('tells a guest who joins a room whose playlist already has a YouTube track', async () => {
    const { setState } = await boot(false);
    // The join bootstrap applies the playlist before the session counts as started.
    setState('setup.sessionStarted', false);
    setPlaylist(setState, YOUTUBE_ITEM);
    expect(mocks.showDialog).not.toHaveBeenCalled();

    setState('setup.sessionStarted', true);

    expect(mocks.showDialog).toHaveBeenCalledTimes(1);
  });

  it('waits for the demo to end before telling', async () => {
    const { setState } = await boot(false);
    setState('demo.active', true);

    setPlaylist(setState, YOUTUBE_ITEM);
    expect(mocks.showDialog).not.toHaveBeenCalled();

    setState('demo.active', false);
    expect(mocks.showDialog).toHaveBeenCalledTimes(1);
  });

  it('tells a PRO participant without the host sentence', async () => {
    const { setState, t } = await boot(false);
    setState('room.context', {
      kind: 'pro',
      roomId: 'room-1',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 0,
      capabilities: [],
    });

    setPlaylist(setState, YOUTUBE_ITEM);

    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: t('dialog.keep_open_title'),
      message: t('dialog.keep_open_message_pro'),
      buttonText: t('dialog.got_it'),
    });
  });

  it('records on this device that it told once the dialog was shown, and stays quiet on later pages', async () => {
    let settle!: (result: { action: string }) => void;
    mocks.showDialog.mockReturnValueOnce(new Promise((resolve) => (settle = resolve)));
    const first = await boot(false);
    setPlaylist(first.setState, YOUTUBE_ITEM);
    setPlaylist(first.setState, YOUTUBE_ITEM, SECOND_YOUTUBE_ITEM);
    expect(mocks.showDialog).toHaveBeenCalledTimes(1);
    // Requested is not shown: the dialog may still wait behind another one.
    expect(localStorage.getItem(KEEP_OPEN_SHOWN_KEY)).toBeNull();

    settle({ action: 'ok' });
    await vi.advanceTimersByTimeAsync(0);
    expect(localStorage.getItem(KEEP_OPEN_SHOWN_KEY)).toBe('1');

    const second = await boot(false);
    setPlaylist(second.setState, YOUTUBE_ITEM);

    expect(mocks.showDialog).toHaveBeenCalledTimes(1);
  });

  it('tells again on the next page when the notice was still waiting behind another dialog', async () => {
    // Another dialog is on screen, so the notice waits in the queue, and the
    // page is replaced before it opens.
    mocks.showDialog.mockReturnValueOnce(new Promise(() => {}));
    const first = await boot(false);
    setPlaylist(first.setState, YOUTUBE_ITEM);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.showDialog).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(KEEP_OPEN_SHOWN_KEY)).toBeNull();

    const second = await boot(false);
    setPlaylist(second.setState, YOUTUBE_ITEM);
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.showDialog).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(KEEP_OPEN_SHOWN_KEY)).toBe('1');
  });

  it('tells once per page when this device cannot keep the record', async () => {
    const first = await boot(true, { blockStorage: true });
    setPlaylist(first.setState, FILE_ITEM);
    expect(mocks.showDialog).not.toHaveBeenCalled();

    setPlaylist(first.setState, FILE_ITEM, YOUTUBE_ITEM);
    setPlaylist(first.setState, YOUTUBE_ITEM, SECOND_YOUTUBE_ITEM);
    expect(mocks.showDialog).toHaveBeenCalledTimes(1);

    // Nothing could be stored, so the next page tells again, once.
    const second = await boot(true, { blockStorage: true });
    setPlaylist(second.setState, YOUTUBE_ITEM);
    setPlaylist(second.setState, YOUTUBE_ITEM, SECOND_YOUTUBE_ITEM);
    expect(mocks.showDialog).toHaveBeenCalledTimes(2);
  });
});

describe('host presence chat notices', () => {
  // Each guest posts these rows in its own chat, never to the room, in place
  // of the header loader and the toast it showed before (owner, 2026-12-02).
  const BACKGROUND = 'chat.host_background_system_message';
  const UNRESPONSIVE = 'chat.host_unresponsive_system_message';
  const BACK = 'chat.host_back_system_message';

  const notices = (): unknown[] =>
    mocks.announceSystemMessageLocally.mock.calls.map((call: unknown[]) => call[0]);

  it('posts at once that the host is not answering, with no header loader', async () => {
    const { bus } = await boot(false);

    presence(bus, 'unresponsive');

    expect(mocks.announceSystemMessageLocally).toHaveBeenCalledExactlyOnceWith(UNRESPONSIVE);
    expect(mocks.showLoader).not.toHaveBeenCalled();
  });

  it('speaks of this device, not the host, while the browser reports it offline', async () => {
    const { bus } = await boot(false);
    goOffline();

    presence(bus, 'unresponsive');
    presence(bus, 'ok');

    expect(notices()).toEqual([
      'chat.network_lost_system_message',
      'chat.network_back_system_message',
    ]);
  });

  it('waits two seconds before posting that the host is in the background', async () => {
    const { bus } = await boot(false);

    presence(bus, 'background');
    vi.advanceTimersByTime(1_999);
    expect(notices()).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(mocks.announceSystemMessageLocally).toHaveBeenCalledExactlyOnceWith(BACKGROUND);
    expect(mocks.showLoader).not.toHaveBeenCalled();
  });

  it('posts nothing for a host that only glances away, and waits afresh the next time', async () => {
    const { bus } = await boot(false);

    presence(bus, 'background');
    vi.advanceTimersByTime(1_000);
    presence(bus, 'ok');
    // The return drops the pending row itself, not only by the timer's own check.
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5_000);
    expect(notices()).toEqual([]);
    expect(mocks.showToast).not.toHaveBeenCalled();

    presence(bus, 'background');
    vi.advanceTimersByTime(1_999);
    expect(notices()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(notices()).toEqual([BACKGROUND]);
  });

  it('escalates once when a host in the background stops answering, and posts its return once', async () => {
    const { bus } = await boot(false);
    presence(bus, 'background');
    vi.advanceTimersByTime(2_000);

    presence(bus, 'unresponsive');
    expect(notices()).toEqual([BACKGROUND, UNRESPONSIVE]);

    // Answering again from the background, then going silent again, adds nothing.
    presence(bus, 'background');
    vi.advanceTimersByTime(5_000);
    presence(bus, 'unresponsive');
    expect(notices()).toEqual([BACKGROUND, UNRESPONSIVE]);

    presence(bus, 'ok');
    expect(notices()).toEqual([BACKGROUND, UNRESPONSIVE, BACK]);
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('drops the pending background row when the host goes silent first', async () => {
    const { bus } = await boot(false);
    presence(bus, 'background');
    vi.advanceTimersByTime(1_000);

    presence(bus, 'unresponsive');
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5_000);

    expect(notices()).toEqual([UNRESPONSIVE]);
  });

  it('posts nothing new when a silent host turns out to be in the background', async () => {
    const { bus } = await boot(false);
    presence(bus, 'unresponsive');
    expect(vi.getTimerCount()).toBe(0);

    presence(bus, 'background');
    // Already told this episode: no background row is even scheduled.
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5_000);

    expect(notices()).toEqual([UNRESPONSIVE]);
  });

  it('posts the return once after each away notice, and starts a new episode after it', async () => {
    const { bus } = await boot(false);

    presence(bus, 'unresponsive');
    presence(bus, 'ok');
    expect(notices()).toEqual([UNRESPONSIVE, BACK]);

    presence(bus, 'background');
    vi.advanceTimersByTime(2_000);
    presence(bus, 'ok');
    expect(notices()).toEqual([UNRESPONSIVE, BACK, BACKGROUND, BACK]);
    expect(mocks.showToast).not.toHaveBeenCalled();
    expect(mocks.showLoader).not.toHaveBeenCalled();
  });

  it('posts no return when the connection resets', async () => {
    const { bus } = await boot(false);
    presence(bus, 'unresponsive');

    presence(bus, 'ok', 'reset');
    expect(notices()).toEqual([UNRESPONSIVE]);

    // The reset ends the episode: the next absence is told afresh.
    presence(bus, 'background');
    vi.advanceTimersByTime(2_000);
    expect(notices()).toEqual([UNRESPONSIVE, BACKGROUND]);
  });
});

describe('long host silence', () => {
  it('asks to check this connection while the browser reports it offline', async () => {
    const { bus, t } = await boot(false);
    mocks.showDialog.mockResolvedValue({ action: 'secondary' });
    goOffline();
    presence(bus, 'unresponsive');

    bus.emit('host-presence:long-unresponsive');

    expect(mocks.showDialog).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: t('network.disconnected'),
        message: t('dialog.offline_message'),
      }),
    );
  });

  it('offers to leave and reloads into the home screen on request', async () => {
    const { bus, t } = await boot(false);
    const { readJoinedRoom, rememberJoinedRoom } = await import('../../core/navigation.ts');
    rememberJoinedRoom('123456');
    // The room is forgotten before the reload starts: the next page reads it.
    mocks.scheduleDocumentReload.mockImplementation(() => expect(readJoinedRoom()).toBe(''));
    mocks.showDialog.mockResolvedValue({ action: 'ok' });
    presence(bus, 'unresponsive');

    bus.emit('host-presence:long-unresponsive');
    await vi.waitFor(() => expect(mocks.scheduleDocumentReload).toHaveBeenCalled());
    expect(readJoinedRoom()).toBe('');

    // Keep waiting is the exit, on the left; leaving is the action on the
    // right, in the danger tone of every leave confirmation (owner decision
    // 2026-10-29, item 9). Keep waiting keeps the first focus.
    expect(mocks.showDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        title: t('dialog.host_unresponsive_title'),
        buttonText: t('dialog.leave_session'),
        secondaryText: t('dialog.keep_waiting'),
        tone: 'danger',
      }),
    );
    expect(mocks.showDialog).not.toHaveBeenCalledWith(
      expect.objectContaining({ defaultFocus: 'primary' }),
    );
    expect(mocks.scheduleDocumentReload).toHaveBeenCalledWith(t('dialog.leaving_session'));
  });

  it.each(['secondary', 'back', 'superseded'])(
    'keeps waiting when the offer closes as %s',
    async (action) => {
      const { bus } = await boot(false);
      const { readJoinedRoom, rememberJoinedRoom } = await import('../../core/navigation.ts');
      rememberJoinedRoom('123456');
      mocks.showDialog.mockResolvedValue({ action });
      presence(bus, 'unresponsive');

      bus.emit('host-presence:long-unresponsive');
      await vi.waitFor(() => expect(mocks.showDialog).toHaveBeenCalledOnce());
      await vi.advanceTimersByTimeAsync(0);

      expect(mocks.scheduleDocumentReload).not.toHaveBeenCalled();
      expect(readJoinedRoom()).toBe('123456');
    },
  );

  it('withdraws the offer when the host answers again', async () => {
    const { bus } = await boot(false);
    mocks.showDialog.mockReturnValue(new Promise(() => {}));
    presence(bus, 'unresponsive');
    bus.emit('host-presence:long-unresponsive');
    const { signal } = mocks.showDialog.mock.calls[0]?.[0] as { signal: AbortSignal };

    presence(bus, 'ok');

    expect(signal.aborted).toBe(true);
  });
});
