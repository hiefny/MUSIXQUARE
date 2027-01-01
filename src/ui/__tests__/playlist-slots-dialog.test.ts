/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss, { type Rule } from 'postcss';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { APP_DICTIONARIES } from '../../i18n/catalogs.ts';
import { getDisplayedLanguage, setLanguageMode, t } from '../../i18n/index.ts';
import { markStandardRoomAuthorityConfirmed } from '../../rooms/authority.ts';
import type { DataConnection } from '../../types/index.ts';
import { __resetModalStackForTests, whenBackSurfaceSettled } from '../dom.ts';

const { switchPlaylist, transferTracks, showToast } = vi.hoisted(() => ({
  switchPlaylist: vi.fn(() => true),
  transferTracks: vi.fn(() => true),
  showToast: vi.fn(),
}));

vi.mock('../../player/playlist.ts', () => ({
  switchPlaylist,
  transferTracks,
}));
vi.mock('../toast.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../toast.ts')>()),
  showToast,
}));

// The dialog module binds its buttons once, so the markup stays for the file.
beforeAll(() => {
  const parsed = new DOMParser().parseFromString(
    readFileSync(resolve('index.html'), 'utf8'),
    'text/html',
  );
  document.body.innerHTML = parsed.body.innerHTML;
});

beforeEach(() => {
  vi.useFakeTimers();
  resetState();
  switchPlaylist.mockClear();
  transferTracks.mockClear();
  showToast.mockClear();
  setState('network.appRole', 'host');
  setState('playlist.slots', {
    activeSlot: 0,
    slots: [
      { count: 4, bytes: 1024 },
      { count: 2, bytes: 512 },
      { count: 0, bytes: null },
    ],
  });
});

afterEach(() => {
  overlay().classList.remove('show');
  overlay().setAttribute('aria-hidden', 'true');
  vi.useRealTimers();
});

const overlay = () => document.getElementById('playlist-slots-overlay')!;
const rows = () =>
  Array.from(
    document.querySelectorAll<HTMLButtonElement>('#playlist-slots-list .playlist-slot-option'),
  );

describe('playlist switcher exit', () => {
  it('puts Cancel on the left of OK, as the [exit | primary] pair', () => {
    // Owner policy (2026-10-28): every leavable window shows a visible exit,
    // on the left of a two-button pair; RTL mirrors it with the document.
    const actions = Array.from(
      overlay().querySelectorAll<HTMLButtonElement>('.dialog-actions > button'),
    );
    expect(actions.map((button) => button.id)).toEqual([
      'btn-playlist-slots-cancel',
      'btn-playlist-slots-done',
    ]);
    const [cancel, ok] = actions;
    expect(cancel?.type).toBe('button');
    expect(cancel?.classList.contains('dialog-secondary')).toBe(true);
    expect(cancel?.dataset.i18n).toBe('common.cancel');
    expect(ok?.classList.contains('dialog-primary')).toBe(true);
    expect(ok?.dataset.i18n).toBe('common.ok');
  });

  it('closes on Cancel without switching, after another playlist was chosen', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistSlotsDialog();
    expect(overlay().classList.contains('show')).toBe(true);
    rows()[1]!.click();
    expect(rows()[1]!.getAttribute('aria-pressed')).toBe('true');

    document.getElementById('btn-playlist-slots-cancel')!.click();

    expect(overlay().classList.contains('show')).toBe(false);
    expect(overlay().getAttribute('aria-hidden')).toBe('true');
    expect(switchPlaylist).not.toHaveBeenCalled();

    // The next opening starts from the active playlist again.
    openPlaylistSlotsDialog();
    expect(rows().map((row) => row.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    document.getElementById('btn-playlist-slots-done')!.click();
    expect(switchPlaylist).not.toHaveBeenCalled();
  });

  it('writes the size in the digits of the track count beside it', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    const { setLanguageMode, t } = await import('../../i18n/index.ts');
    try {
      setLanguageMode('fa');
      await vi.waitFor(() => expect(t('common.cancel')).toBe('لغو'));
      openPlaylistSlotsDialog();
      expect(rows()[0]!.textContent).toContain('4 قطعه · \u20661 KB\u2069');
    } finally {
      setLanguageMode('en');
    }
  });

  it('reads the used and the whole storage left to right in every language', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    setState('playlist.storageUsage', { usedBytes: 0, limitBytes: 1024 ** 3 });
    openPlaylistSlotsDialog();
    expect(document.getElementById('playlist-storage-usage')!.textContent).toBe(
      '\u20660 B / 1 GB\u2069',
    );
  });

  it('still switches the room on OK after another playlist was chosen', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistSlotsDialog();
    rows()[2]!.click();

    document.getElementById('btn-playlist-slots-done')!.click();

    expect(overlay().classList.contains('show')).toBe(false);
    expect(switchPlaylist).toHaveBeenCalledExactlyOnceWith(2);
  });
});

describe('playlist storage line', () => {
  /** Without the marks that keep a size left to right. */
  const plain = (element: Element | null) => element!.textContent.replace(/[\u2066\u2069]/g, '');
  const usage = () => plain(document.getElementById('playlist-storage-usage'));
  const MIB = 1024 * 1024;

  it('writes sizes in the MB and GB of the limit messages', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    setState('playlist.slots', {
      activeSlot: 0,
      slots: [
        { count: 1, bytes: 3.7 * MIB },
        { count: 1, bytes: 512 },
        { count: 1, bytes: 2048 },
      ],
    });
    // The room's limit is 1024 MB and must read as the round number it is. From
    // 100 on a size has no decimals.
    setState('playlist.storageUsage', { usedBytes: 200.4 * MIB, limitBytes: 1024 * MIB });
    openPlaylistSlotsDialog();
    expect(usage()).toBe('200 MB / 1 GB');
    expect(rows().map((row) => plain(row.querySelector('.language-option-english')))).toEqual([
      expect.stringContaining('· 3.7 MB'),
      expect.stringContaining('· 512 B'),
      expect.stringContaining('· 2 KB'),
    ]);
  });

  it.each([
    ['en', '3.7 MB / 1 GB', '200 MB'],
    ['ko', '3.7MB / 1GB', '200MB'],
    ['ja', '3.7MB / 1GB', '200MB'],
    ['fr', '3,7 Mo / 1 Go', '200 Mo'],
    ['ru', '3,7 МБ / 1 ГБ', '200 МБ'],
    ['uk', '3,7 МБ / 1 ГБ', '200 МБ'],
  ] as const)(
    'spells the units in %s as the file limit line does',
    async (language, text, limit) => {
      const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
      setLanguageMode(language);
      try {
        await vi.waitFor(() => expect(getDisplayedLanguage()).toBe(language));
        setState('playlist.storageUsage', { usedBytes: 3.7 * MIB, limitBytes: 1024 * MIB });
        openPlaylistSlotsDialog();
        expect(usage()).toBe(text);
        expect(APP_DICTIONARIES[language]['dialog.files_not_added.too_large']).toContain(limit);
      } finally {
        setLanguageMode('en');
      }
    },
  );

  it('follows an upload from another device while the switcher is open', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    setState('playlist.storageUsage', { usedBytes: 100 * MIB, limitBytes: 1024 * MIB });
    openPlaylistSlotsDialog();
    vi.advanceTimersByTime(10);
    expect(usage()).toMatch(/^100 /);

    // The room publishes its playlists first and the storage use after them.
    setState('playlist.slots', {
      activeSlot: 0,
      slots: [
        { count: 2, bytes: 250 * MIB },
        { count: 0, bytes: 0 },
        { count: 0, bytes: 0 },
      ],
    });
    rows()[1]!.click();
    rows()[1]!.focus();
    const shown = rows();
    setState('playlist.storageUsage', { usedBytes: 250 * MIB, limitBytes: 1024 * MIB });

    expect(usage()).toMatch(/^250 /);
    // Only the line changes: the rows keep the keyboard and the choice.
    expect(rows()).toEqual(shown);
    expect(document.activeElement).toBe(shown[1]);
    expect(shown[1]!.getAttribute('aria-pressed')).toBe('true');

    document.getElementById('btn-playlist-slots-cancel')!.click();
    setState('playlist.storageUsage', { usedBytes: 300 * MIB, limitBytes: 1024 * MIB });
    // A closing window keeps what it showed.
    expect(usage()).toMatch(/^250 /);
  });
});

describe('playlist list on a short screen', () => {
  it.each(['playlist-slots-list', 'playlist-transfer-list'])(
    'gives %s the scrollbar and the edge fades of the language list',
    (id) => {
      const list = document.getElementById(id)!;
      expect(list.hasAttribute('data-custom-scroll')).toBe(true);
      expect(list.hasAttribute('data-custom-scroll-contained')).toBe(true);
      expect([...list.parentElement!.children].slice(1).map((edge) => edge.className)).toEqual([
        'language-list-edge language-list-edge-top',
        'language-list-edge language-list-edge-bottom',
      ]);
    },
  );

  it('shows every playlist whole until the window is at its smallest', () => {
    // The rows give up height with the rest of the window, not before it.
    const css = readFileSync(resolve('css/style.css'), 'utf8');
    expect(css).toMatch(
      /\n {2}\.playlist-slot-option \{\s*flex: none;\s*padding-top: calc\(9px - var\(--dialog-squeeze\) \* 0\.0167\);\s*padding-bottom: calc\(9px - var\(--dialog-squeeze\) \* 0\.0167\);\s*\}/,
    );
  });

  it('shows its explanation, the storage line and the translate link on every screen', () => {
    const lines = document.querySelectorAll(
      '.playlist-slots-dialog .dialog-message, #playlist-storage-usage, ' +
        '#language-dialog-overlay .language-translate-link',
    );
    expect(lines).toHaveLength(3);
    // Hidden by its own attribute only. A selector with a pseudo-element is
    // about something else.
    const hidden = (selector: string) =>
      !selector.includes('::') &&
      !selector.endsWith('[hidden]') &&
      [...lines].some((line) => line.matches(selector));
    const hiding: string[] = [];
    postcss
      .parse(readFileSync(resolve('css/style.css'), 'utf8'))
      .walkDecls('display', ({ value, parent }) => {
        if (value !== 'none' || parent?.type !== 'rule') return;
        hiding.push(...(parent as Rule).selectors.filter(hidden));
      });
    expect(hiding).toEqual([]);
  });

  it('opens at the top of the list and fades the ends that have more', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    const list = document.getElementById('playlist-slots-list')!;
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 180 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 100 });
    list.scrollTop = 80;

    openPlaylistSlotsDialog();
    const ends = () =>
      ['can-scroll-up', 'can-scroll-down'].map((name) => list.classList.contains(name));
    expect(list.scrollTop).toBe(0);
    expect(ends()).toEqual([false, true]);

    list.scrollTop = 80;
    list.dispatchEvent(new Event('scroll'));
    expect(ends()).toEqual([true, false]);
    Reflect.deleteProperty(list, 'scrollHeight');
    Reflect.deleteProperty(list, 'clientHeight');
  });
});

const pressed = () => rows().map((row) => row.getAttribute('aria-pressed') === 'true');
const setActive = (activeSlot: number, count = 4) =>
  setState('playlist.slots', {
    activeSlot,
    slots: [
      { count, bytes: 1024 },
      { count: 2, bytes: 512 },
      { count: 0, bytes: null },
    ],
  });

describe('an open playlist switcher', () => {
  it('never switches the room back when only the room changed', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistSlotsDialog();
    setActive(1);
    expect(pressed()).toEqual([false, true, false]);
    document.getElementById('btn-playlist-slots-done')!.click();
    expect(switchPlaylist).not.toHaveBeenCalled();
  });

  it('keeps a playlist the person picked while the room changes', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistSlotsDialog();
    rows()[2]!.click();
    setActive(1);
    expect(pressed()).toEqual([false, false, true]);
    document.getElementById('btn-playlist-slots-done')!.click();
    expect(switchPlaylist).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('updates its rows in place, so focus stays on them', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistSlotsDialog();
    const focused = rows()[1]!;
    focused.focus();
    const before = rows()[0]!.textContent;
    setActive(0, 5);
    expect(rows()[1]).toBe(focused);
    expect(document.activeElement).toBe(focused);
    expect(rows()[0]!.textContent).not.toBe(before);
  });

  it('is only to read for a guest who may not switch', async () => {
    setState('network.appRole', 'guest');
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistSlotsDialog();
    const cancel = document.getElementById('btn-playlist-slots-cancel')!;
    expect(cancel.hidden).toBe(true);
    expect(rows().map((row) => row.getAttribute('aria-disabled'))).toEqual([
      'false',
      'true',
      'true',
    ]);
    // The window itself says why, to a screen reader on each locked row too.
    const message = document.getElementById('playlist-slots-message')!;
    expect(message.textContent).toBe(t('toast.media_management_required'));
    expect(message.classList.contains('is-reason')).toBe(true);
    expect(rows().map((row) => row.getAttribute('aria-describedby'))).toEqual([
      null,
      message.id,
      message.id,
    ]);
    rows()[1]!.click();
    expect(pressed()).toEqual([true, false, false]);
    expect(showToast).not.toHaveBeenCalled();
    document.getElementById('btn-playlist-slots-done')!.click();
    expect(overlay().classList.contains('show')).toBe(false);
    expect(switchPlaylist).not.toHaveBeenCalled();

    setState('network.appRole', 'host');
    openPlaylistSlotsDialog();
    expect(cancel.hidden).toBe(false);
    expect(rows().some((row) => row.getAttribute('aria-disabled') === 'true')).toBe(false);
    expect(rows().some((row) => row.hasAttribute('aria-describedby'))).toBe(false);
    expect(message.textContent).toBe(t('playlist.slots_subtitle'));
    expect(message.classList.contains('is-reason')).toBe(false);
  });

  it('stops saying that the right is being checked once the answer is no', async () => {
    const link = { open: true, peer: 'host' } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', link);
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistSlotsDialog();
    const message = document.getElementById('playlist-slots-message')!;
    expect(message.textContent).toBe(t('toast.media_management_checking'));
    // The answer for a plain participant changes no value the room keeps.
    markStandardRoomAuthorityConfirmed(link);
    bus.emit('network:role-badge-update');
    expect(message.textContent).toBe(t('toast.media_management_required'));
  });
});

describe('an open move dialog', () => {
  const transfer = () => document.getElementById('playlist-transfer-overlay')!;
  const title = () => document.getElementById('playlist-transfer-title')!.textContent;
  const track = (queueItemId: string) => ({
    queueItemId,
    type: 'file' as const,
    name: `${queueItemId}.mp3`,
    videoId: null,
    playlistId: null,
  });

  beforeEach(() => {
    setState('playlist.items', [track('track-a'), track('track-b'), track('track-c')]);
  });
  afterEach(() => {
    transfer().classList.remove('show');
  });

  it('counts and sends only the tracks that are still there', async () => {
    const { openPlaylistTransferDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistTransferDialog(['track-a', 'track-b'], vi.fn());
    transfer().querySelector<HTMLButtonElement>('.playlist-slot-option')!.click();
    setState('playlist.items', getState('playlist.items').slice(1));
    expect(title()).toBe(t('playlist.move_title', { count: 1 }));
    document.getElementById('btn-playlist-transfer-move')!.click();
    expect(transferTracks).toHaveBeenCalledExactlyOnceWith(['track-b'], [1], 'move');
  });

  it('closes and says so once every picked track is gone', async () => {
    const { openPlaylistTransferDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistTransferDialog(['track-a'], vi.fn());
    setState('playlist.items', getState('playlist.items').slice(1));
    expect(transfer().classList.contains('show')).toBe(false);
    expect(showToast).toHaveBeenCalledExactlyOnceWith(t('playlist.mutation_retry'));
  });

  it('says so when the room switches away from the picked tracks', async () => {
    const { openPlaylistTransferDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistTransferDialog(['track-a'], vi.fn());
    setActive(1);
    expect(transfer().classList.contains('show')).toBe(false);
    expect(showToast).toHaveBeenCalledExactlyOnceWith(t('playlist.mutation_retry'));
  });

  it('does not mistake its own move for a deletion', async () => {
    transferTracks.mockImplementationOnce(() => {
      setState('playlist.items', getState('playlist.items').slice(1));
      return true;
    });
    const onTransferred = vi.fn();
    const { openPlaylistTransferDialog } = await import('../playlist-slots-dialog.ts');
    openPlaylistTransferDialog(['track-a'], onTransferred);
    transfer().querySelector<HTMLButtonElement>('.playlist-slot-option')!.click();
    document.getElementById('btn-playlist-transfer-move')!.click();
    expect(onTransferred).toHaveBeenCalledOnce();
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('playlist dialogs and the demo', () => {
  it('closes both dialogs without a choice when the demo starts', async () => {
    const { openPlaylistSlotsDialog, openPlaylistTransferDialog } =
      await import('../playlist-slots-dialog.ts');
    const transfer = document.getElementById('playlist-transfer-overlay')!;
    openPlaylistSlotsDialog();
    rows()[1]!.click();
    setState('demo.active', true);
    expect(overlay().classList.contains('show')).toBe(false);
    expect(overlay().getAttribute('aria-hidden')).toBe('true');
    expect(switchPlaylist).not.toHaveBeenCalled();

    setState('demo.active', false);
    const settled = vi.fn();
    openPlaylistTransferDialog(['track-a'], settled);
    expect(transfer.classList.contains('show')).toBe(true);
    setState('demo.active', true);
    expect(transfer.classList.contains('show')).toBe(false);
    expect(settled).not.toHaveBeenCalled();
  });
});

describe('playlist dialog exit', () => {
  // As in css/style.css, only the closing class starts the exit. jsdom
  // computes animation longhands from a stylesheet and runs no animation.
  let exitStyle: HTMLStyleElement;
  const transfer = () => document.getElementById('playlist-transfer-overlay')!;
  const endExit = (element: HTMLElement) => {
    const event = new Event('animationend');
    Object.defineProperty(event, 'animationName', { value: 'dialogBackdropOut' });
    element.dispatchEvent(event);
  };

  beforeEach(() => {
    __resetModalStackForTests();
    exitStyle = document.createElement('style');
    exitStyle.textContent =
      '.dialog-overlay.is-closing { animation-name: dialogBackdropOut; animation-duration: 0.22s; }';
    document.head.appendChild(exitStyle);
  });

  afterEach(() => {
    __resetModalStackForTests();
    exitStyle.remove();
    transfer().classList.remove('show');
  });

  it('plays the switcher exit after Cancel and ends it when the switcher opens again', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    const cancel = document.getElementById('btn-playlist-slots-cancel')!;
    openPlaylistSlotsDialog();
    cancel.click();
    expect(overlay().classList.contains('show')).toBe(false);
    expect(overlay().classList.contains('is-closing')).toBe(true);
    expect(overlay().getAttribute('aria-hidden')).toBe('true');

    openPlaylistSlotsDialog();
    expect(overlay().classList.contains('is-closing')).toBe(false);
    expect(overlay().classList.contains('show')).toBe(true);
    await whenBackSurfaceSettled();

    cancel.click();
    expect(overlay().classList.contains('is-closing')).toBe(true);
    endExit(overlay());
    expect(overlay().classList.contains('is-closing')).toBe(false);
  });

  it('plays the move dialog exit, and only for a shown dialog', async () => {
    const { openPlaylistTransferDialog } = await import('../playlist-slots-dialog.ts');
    const close = document.getElementById('btn-playlist-transfer-close')!;
    close.click();
    expect(transfer().classList.contains('is-closing')).toBe(false);

    openPlaylistTransferDialog(['track-a'], vi.fn());
    close.click();
    expect(transfer().classList.contains('show')).toBe(false);
    expect(transfer().classList.contains('is-closing')).toBe(true);
    endExit(transfer());
    expect(transfer().classList.contains('is-closing')).toBe(false);
  });

  it('leaves focus where the close put it when the dialog closes before its first focus', async () => {
    const { openPlaylistSlotsDialog } = await import('../playlist-slots-dialog.ts');
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    expect(document.activeElement).toBe(opener);
    openPlaylistSlotsDialog();
    document.getElementById('btn-playlist-slots-cancel')!.click();
    expect(document.activeElement).toBe(opener);

    vi.advanceTimersByTime(10);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
