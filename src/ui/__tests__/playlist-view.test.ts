/**
 * @vitest-environment jsdom
 */
import { readFile } from 'node:fs/promises';
import { parse as parseCss, type AtRule, type Node as CssNode, type Rule } from 'postcss';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { playUiTouchSoundForPress } from '../../audio/ui-sounds.ts';
import { isLazyFeatureLoadError } from '../../core/lazy-feature-failure.ts';
import { bus } from '../../core/events.ts';
import { DESKTOP_LAYOUT_QUERY } from '../../core/layout-breakpoints.ts';
import { MSG, PLAYBACK_STATE } from '../../core/constants.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { setPlaybackLifecycleState } from '../../player/ownership.ts';
import type { DataConnection, PlaylistItem, RoomCapability } from '../../types/index.ts';
import { setLanguageMode, t } from '../../i18n/index.ts';
import { syncOverlayState } from '../dom.ts';
import { initPlaylistView, updatePlaylistUI } from '../playlist-view.ts';
import { MATERIAL_ELASTIC_SPINNER_PARTS } from '../material-elastic-spinner.ts';
import { safeSend } from '../../network/peer.ts';
import { handleData } from '../../network/protocol.ts';
import {
  initStandardQueueMutationAuthority,
  sendStandardQueueMutationRequest,
  standardQueueMutationTimingForTests,
} from '../../network/queue-mutation-authority.ts';
import { markStandardRoomAuthorityConfirmed, setRoomContext } from '../../rooms/authority.ts';
import {
  noteServerAnsweredTitles,
  noteTitleRefused,
  resetYouTubeModuleState,
  takePressedRow,
  updateSubItemIds,
  updateSubItemTitlesBulk,
} from '../../youtube/_state.ts';
import { ProRoomUploadQueue } from '../../pro-room/upload-queue.ts';
import {
  publishOperatorUploadRows,
  setActiveProRoomUploadQueue,
} from '../../pro-room/active-upload-queue.ts';
import { STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES } from '../../network/standard-room-authority.ts';
import { ProRoomPlaylistProjection } from '../../pro-room/playlist-projection.ts';
import { hydrateProRoomYouTubeManifests } from '../../pro-room/youtube-manifest-policy.ts';
import { proYouTubeSubItemsKey } from '../../youtube/queue-manifest.ts';
import type { ProRoomSnapshot } from '../../pro-room/contracts.ts';

const playlistTitleMarqueeMocks = vi.hoisted(() => ({
  init: vi.fn(),
  schedule: vi.fn(),
}));

vi.mock('../../audio/ui-sounds.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/ui-sounds.ts')>()),
  playUiTouchSoundForPress: vi.fn(),
}));

vi.mock('../../network/peer.ts', () => ({
  safeSend: vi.fn(),
}));

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../playlist-title-marquee.ts', () => ({
  initPlaylistTitleMarquee: playlistTitleMarqueeMocks.init,
  schedulePlaylistTitleMarqueeMeasure: playlistTitleMarqueeMocks.schedule,
}));

let proRoomUploadQueue: ProRoomUploadQueue | null = null;

// Korean is a lazy dictionary; once loaded, switching to it is synchronous.
beforeAll(async () => {
  setLanguageMode('ko');
  await vi.dynamicImportSettled();
  setLanguageMode('en');
});

beforeEach(() => {
  proRoomUploadQueue?.reset();
  proRoomUploadQueue = null;
  setActiveProRoomUploadQueue(null);
  resetState();
  bus.clear();
  resetYouTubeModuleState();
  clearAllManagedTimers();
  vi.mocked(safeSend).mockReset();
  playlistTitleMarqueeMocks.init.mockReset();
  playlistTitleMarqueeMocks.schedule.mockReset();
  localStorage.clear();
  setState('network.appRole', 'host');
  document.body.innerHTML =
    '<nav class="bottom-nav"><button type="button" class="nav-item" data-tab="play">Play</button></nav>' +
    '<section id="tab-playlist" class="tab-content active" tabindex="-1">' +
    '<div class="tab-header"><span class="tab-title" data-i18n="nav.playlist_compact">Playlist</span>' +
    '<div class="playlist-title-area"><button type="button" class="tab-action-btn" id="btn-repeat"></button>' +
    '<button type="button" class="tab-action-btn" id="btn-shuffle"></button>' +
    '<button type="button" class="tab-action-btn" id="btn-add-media"></button></div></div>' +
    '<div class="tab-body"><ul id="playlist-ui"></ul></div></section>';
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
  setLanguageMode('ko');
});

afterEach(() => {
  proRoomUploadQueue?.reset();
  proRoomUploadQueue = null;
  setActiveProRoomUploadQueue(null);
  clearAllManagedTimers();
});

const FILE_A = '00000000-0000-4000-8000-000000000001';
const YT_B = '00000000-0000-4000-8000-000000000002';

function sampleItems(): PlaylistItem[] {
  return [
    {
      queueItemId: FILE_A,
      type: 'file',
      name: 'a.mp3',
      title: 'A',
      videoId: null,
      playlistId: null,
    },
    {
      queueItemId: YT_B,
      type: 'youtube',
      name: 'YouTube list',
      title: 'YouTube list',
      videoId: 'abcdefghijk',
      playlistId: 'PL_TEST',
      isExpanded: true,
    },
  ];
}

function selectionBarVisible(): boolean {
  const bar = document.querySelector<HTMLElement>('.playlist-selection-bar');
  return !!bar && !bar.hidden;
}

function selectionTitle(): string | null {
  const title = document.querySelector<HTMLElement>('.playlist-selection-title');
  return title && !title.hidden ? title.textContent : null;
}

function renderedQueueIds(): string[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('#playlist-ui > .playlist-entry[data-queue-item-id]'),
    (entry) => entry.dataset.queueItemId ?? '',
  );
}

function clickSelect(queueItemId: string): void {
  document
    .querySelector<HTMLButtonElement>(`.btn-playlist-select[data-queue-item-id="${queueItemId}"]`)!
    .click();
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** The shared loader's turning parts (src/ui/material-elastic-spinner.ts), as parsed. */
function sharedLoaderParts(): string {
  const holder = document.createElement('span');
  holder.innerHTML = MATERIAL_ELASTIC_SPINNER_PARTS;
  return holder.innerHTML;
}

/** The loader's markup without the whitespace index.html indents it with. */
function loaderParts(spinner: Element | null | undefined): string {
  const copy = spinner?.cloneNode(true) as Element | undefined;
  if (!copy) return '';
  const walker = copy.ownerDocument.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  const blank: Node[] = [];
  while (walker.nextNode())
    if (!walker.currentNode.textContent?.trim()) blank.push(walker.currentNode);
  for (const node of blank) node.parentNode?.removeChild(node);
  return copy.innerHTML;
}

/**
 * End a drop settle at once instead of waiting it out. The view module keeps
 * its controllers across tests, so a settle still running would defer the
 * next test's direct updatePlaylistUI() call. A window blur ends any drag or
 * drop settle (focus left the page); the render that the end schedules runs
 * on the next frame.
 */
async function endDropSettle(): Promise<void> {
  window.dispatchEvent(new Event('blur'));
  await nextAnimationFrame();
}

it('renders and patches titles for each saved PRO manifest independently, including later batches', async () => {
  const manifests = [
    { queueItemId: FILE_A, ids: Array.from({ length: 180 }, (_, index) => `old${index}`) },
    { queueItemId: YT_B, ids: Array.from({ length: 180 }, (_, index) => `new${index}`) },
  ];
  const playlist = manifests.map(({ queueItemId, ids }) => ({
    queueItemId,
    name: 'Saved playlist',
    source: { kind: 'youtube' as const, videoId: ids[0]!, playlistId: 'PL_SHARED', videoIds: ids },
  }));
  setState(
    'playlist.items',
    new ProRoomPlaylistProjection()
      .project(playlist)
      .map((item) => ({ ...item, isExpanded: true })),
  );
  hydrateProRoomYouTubeManifests({ playlist } as ProRoomSnapshot);
  initPlaylistView();
  await vi.dynamicImportSettled();
  updatePlaylistUI();
  for (let batch = 0; batch < 5; batch++) await nextAnimationFrame();
  for (const { queueItemId, ids } of manifests) {
    const selector = `.sub-playlist[data-queue-item-id="${queueItemId}"]`;
    const rows = document.querySelectorAll<HTMLElement>(`${selector} [data-video-id]`);
    expect(Array.from(rows, (element) => element.dataset.videoId)).toEqual(ids);
    updateSubItemTitlesBulk(proYouTubeSubItemsKey(queueItemId), [
      { index: 1, title: `${queueItemId} title` },
    ]);
    expect(document.querySelector(`${selector} [data-sub-index="1"] .sub-name`)?.textContent).toBe(
      `${queueItemId} title`,
    );
  }
});

function configurePlaylistFollowLayout(): ReturnType<typeof vi.fn> {
  const scroller = document.querySelector<HTMLElement>('.tab-body')!;
  Object.defineProperties(scroller, {
    clientHeight: { configurable: true, value: 100 },
    scrollHeight: { configurable: true, value: 300 },
  });
  scroller.getBoundingClientRect = () =>
    ({
      top: 0,
      bottom: 100,
      left: 0,
      right: 300,
      width: 300,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;

  const baseTops = new Map([
    [FILE_A, 0],
    [YT_B, 200],
  ]);
  for (const row of document.querySelectorAll<HTMLElement>('.track-item[data-queue-item-id]')) {
    const baseTop = baseTops.get(row.dataset.queueItemId || '') ?? 0;
    row.getBoundingClientRect = () => {
      const top = baseTop - scroller.scrollTop;
      return {
        top,
        bottom: top + 40,
        left: 0,
        right: 300,
        width: 300,
        height: 40,
        x: 0,
        y: top,
        toJSON: () => ({}),
      } as DOMRect;
    };
  }

  const scrollTo = vi.fn((options: ScrollToOptions) => {
    scroller.scrollTop = Number(options.top ?? 0);
  });
  Object.defineProperty(scroller, 'scrollTo', {
    configurable: true,
    value: scrollTo,
  });
  return scrollTo;
}

describe('playlist dialogs that cannot be loaded', () => {
  it('asks for a refresh on every press after the first one found the playlist switcher missing', async () => {
    vi.doMock('../playlist-slots-dialog.ts', () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    setState('playlist.slots', {
      activeSlot: 0,
      slots: [0, 1, 2].map(() => ({ count: 0, bytes: null })),
    });
    const button = document.createElement('button');
    button.id = 'btn-playlist-switch';
    const label = document.createElement('span');
    label.id = 'playlist-switch-label';
    document.body.append(button, label);
    const toasts: string[] = [];
    bus.on('ui:show-toast', (message) => toasts.push(message));
    const refreshNeeded = vi.fn();
    bus.on('app:lazy-feature-load-failed', refreshNeeded);
    try {
      initPlaylistView();
      button.click();
      await vi.waitFor(() => expect(toasts).toEqual([t('toast.sync_not_ready')]));
      expect(refreshNeeded).not.toHaveBeenCalled();

      for (const presses of [1, 2]) {
        button.click();
        await vi.waitFor(() => expect(refreshNeeded).toHaveBeenCalledTimes(presses));
      }
      expect(refreshNeeded.mock.lastCall?.[0]).toBe('playlist-dialog');
      expect(isLazyFeatureLoadError(refreshNeeded.mock.lastCall?.[1])).toBe(true);
      expect(toasts).toHaveLength(1);
    } finally {
      vi.doUnmock('../playlist-slots-dialog.ts');
    }
  });
});

describe('playlist empty state i18n', () => {
  it('keeps the empty-state row translatable after playlist rerenders', () => {
    updatePlaylistUI();

    const empty = document.querySelector<HTMLElement>('.list-empty-state');
    expect(empty?.getAttribute('data-i18n')).toBe('playlist.empty_hint');

    setLanguageMode('en');

    expect(empty?.textContent).toBe(t('playlist.empty_hint'));
  });

  it('refreshes playlist-rendered copy when the language changes', async () => {
    initPlaylistView();
    await vi.dynamicImportSettled();
    updatePlaylistUI();

    setLanguageMode('en');
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    const empty = document.querySelector<HTMLElement>('.list-empty-state');
    expect(empty?.textContent).toBe('No media yet');
  });
});

describe('playlist title marquee markup', () => {
  it('keeps one measurable title child for parent and sub-track labels', () => {
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', {
      PL_TEST: { ids: ['abcdefghijk'], titles: ['A long resolved sub-track title'] },
    });
    updatePlaylistUI();

    const parent = document.querySelector<HTMLElement>(
      `[data-queue-item-id="${FILE_A}"] .track-name-text`,
    );
    const sub = document.querySelector<HTMLElement>('.sub-track-item .sub-name');
    expect(parent?.children).toHaveLength(1);
    expect(parent?.dir).toBe('auto');
    expect(parent?.firstElementChild?.classList).toContain('playlist-title-marquee-content');
    expect(parent?.textContent).toBe('A');
    expect(sub?.children).toHaveLength(1);
    expect(sub?.dir).toBe('auto');
    expect(sub?.firstElementChild?.classList).toContain('playlist-title-marquee-content');
    expect(sub?.textContent).toBe('A long resolved sub-track title');
  });

  it('preserves the single marquee child when a lazy sub-track title is patched', () => {
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', {
      PL_TEST: { ids: ['abcdefghijk'], titles: ['Initial'] },
    });
    initPlaylistView();

    updateSubItemTitlesBulk('PL_TEST', [
      { index: 0, title: 'Resolved without rebuilding the row' },
    ]);

    const sub = document.querySelector<HTMLElement>('.sub-track-item .sub-name');
    expect(sub?.children).toHaveLength(1);
    expect(sub?.dir).toBe('auto');
    expect(sub?.firstElementChild?.classList).toContain('playlist-title-marquee-content');
    expect(sub?.textContent).toBe('Resolved without rebuilding the row');
  });

  describe('a video that nobody can name', () => {
    const subTitles = () =>
      Array.from(document.querySelectorAll('.sub-track-item .sub-name')).map(
        (name) => name.textContent,
      );
    const loading = () => t('playlist.video_fallback');

    it('is called by its place once YouTube refuses it, until a title comes', () => {
      setState('playlist.items', sampleItems());
      setState('youtube.subItemsMap', {
        PL_TEST: { ids: ['video-a', 'video-b'], titles: ['One', ''], manifestComplete: true },
      });
      initPlaylistView();
      expect(subTitles()).toEqual(['One', loading()]);

      noteTitleRefused('PL_TEST', 'video-b');
      expect(subTitles()).toEqual(['One', '영상 2']);
      // The list and its rows are drawn again.
      updateSubItemIds('PL_TEST', ['video-a', 'video-b']);
      updatePlaylistUI();
      expect(subTitles()).toEqual(['One', '영상 2']);

      updateSubItemTitlesBulk('PL_TEST', [{ index: 1, title: 'Two' }]);
      expect(subTitles()).toEqual(['One', 'Two']);
    });

    it('still loads in a saved PRO list until the server has been asked, too', () => {
      const items = sampleItems();
      const ids = ['video-a', 'video-b'];
      setState('playlist.items', [items[0]!, { ...items[1]!, youtubeVideoIds: ids }]);
      const key = proYouTubeSubItemsKey(YT_B);
      updateSubItemIds(key, ids, { manifestComplete: true });
      initPlaylistView();

      noteTitleRefused(key, 'video-b');
      expect(subTitles()).toEqual([loading(), loading()]);
      noteServerAnsweredTitles(key, 'PL_TEST');
      expect(subTitles()).toEqual([loading(), '영상 2']);
    });

    it('is called the same on a Standard guest, whose list came from its host', () => {
      setState('network.hostConn', { peer: 'host-a', open: true } as DataConnection);
      setState('playlist.items', sampleItems());
      setState('youtube.subItemsMap', {
        PL_TEST: { ids: ['video-a', 'video-b'], titles: ['One', ''] },
      });
      initPlaylistView();
      noteTitleRefused('PL_TEST', 'video-b');
      expect(subTitles()).toEqual(['One', '영상 2']);
    });
  });

  it('notes the pressed row for the tap prompt, a refused press not', () => {
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', {
      PL_TEST: { ids: ['video-a', 'video-b'], titles: ['One', 'Two'], manifestComplete: true },
    });
    initPlaylistView();
    const row = document.querySelector<HTMLElement>(`.track-name[data-queue-item-id="${YT_B}"]`)!;
    const video = document.querySelector<HTMLElement>('.sub-track-item[data-sub-index="1"]')!;

    row.click();
    expect(takePressedRow(FILE_A)).toBe(false);
    expect(takePressedRow(YT_B)).toBe(true);
    expect(takePressedRow(YT_B)).toBe(false);
    video.click();
    expect(takePressedRow(YT_B)).toBe(true);
    video.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(takePressedRow(YT_B)).toBe(true);

    // A guest without the permission starts nothing.
    setState('network.hostConn', { peer: 'host-a', open: true } as DataConnection);
    row.click();
    expect(takePressedRow(YT_B)).toBe(false);
  });

  it('remeasures only the mounted title changed by a background title update', async () => {
    const ids = Array.from(
      { length: 240 },
      (_, index) => `video-${String(index).padStart(4, '0')}`,
    );
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', {
      PL_TEST: { ids, titles: [] },
    });
    initPlaylistView();
    await vi.dynamicImportSettled();
    await vi.waitFor(() => expect(playlistTitleMarqueeMocks.schedule).toHaveBeenCalled());
    playlistTitleMarqueeMocks.schedule.mockClear();

    updateSubItemTitlesBulk('PL_TEST', [{ index: 137, title: 'Resolved title 137' }]);

    await vi.waitFor(() => {
      const batches = playlistTitleMarqueeMocks.schedule.mock.calls
        .map(([root]) => root)
        .filter((root): root is HTMLElement[] => Array.isArray(root));
      expect(batches).toHaveLength(1);
      expect(batches[0]).toHaveLength(1);
      expect(batches[0]?.[0]?.closest<HTMLElement>('.sub-track-item')?.dataset.subIndex).toBe(
        '137',
      );
    });
  });
});

describe('PRO upload rows', () => {
  it('shows a decomposed upload file name composed, as file track titles are', async () => {
    const decomposed = '각.flac';
    proRoomUploadQueue = new ProRoomUploadQueue({
      createId: vi.fn().mockReturnValueOnce(FILE_A),
      run: async (_input, context) => {
        await new Promise<void>((_resolve, reject) => {
          context.signal.addEventListener('abort', () => reject(context.signal.reason), {
            once: true,
          });
        });
      },
    });
    setActiveProRoomUploadQueue(proRoomUploadQueue);
    initPlaylistView();
    await vi.dynamicImportSettled();

    proRoomUploadQueue.enqueueFiles([new File(['a'], decomposed)]);
    await nextAnimationFrame();

    expect(document.querySelector('.pro-upload-name')?.textContent).toBe('각');
  });

  it("shows and cancels an administrator's uploads to a Standard room's host", async () => {
    const cancel = vi.fn(() => true);
    initPlaylistView();
    await vi.dynamicImportSettled();

    publishOperatorUploadRows(
      [
        {
          id: FILE_A,
          batchId: 'batch',
          name: 'one.flac',
          size: 1,
          phase: 'confirming',
          targetSlot: null,
        },
        {
          id: YT_B,
          batchId: 'batch',
          name: 'two.flac',
          size: 1,
          phase: 'waiting',
          targetSlot: null,
        },
      ],
      cancel,
    );
    await nextAnimationFrame();
    const buttons = document.querySelectorAll<HTMLButtonElement>('.pro-upload-cancel');
    expect(Array.from(buttons, (button) => button.disabled)).toEqual([true, false]);
    buttons[1]!.click();
    expect(cancel).toHaveBeenCalledExactlyOnceWith(YT_B);

    publishOperatorUploadRows([], cancel);
    await nextAnimationFrame();
    expect(document.querySelector('.pro-upload-entry')).toBeNull();
  });

  it("shows an administrator's file once when the playlist has it before the host's answer", async () => {
    initPlaylistView();
    await vi.dynamicImportSettled();
    publishOperatorUploadRows(
      [
        {
          id: FILE_A,
          batchId: 'batch',
          name: 'a.mp3',
          size: 1,
          phase: 'confirming',
          targetSlot: null,
        },
        { id: YT_B, batchId: 'batch', name: 'b.mp3', size: 1, phase: 'waiting', targetSlot: null },
      ],
      vi.fn(() => true),
    );
    await nextAnimationFrame();
    document.querySelector<HTMLElement>(`.pro-upload-row[data-pro-upload-id="${FILE_A}"]`)!.focus();

    setState('playlist.items', [sampleItems()[0]!]);
    await nextAnimationFrame();

    expect(renderedQueueIds()).toEqual([FILE_A]);
    const uploads = [...document.querySelectorAll<HTMLElement>('.pro-upload-entry')];
    expect(uploads.map((entry) => entry.dataset.proUploadId)).toEqual([YT_B]);
    expect(uploads[0]!.querySelector('.track-idx')?.textContent).toBe('2');
    expect(document.activeElement?.closest<HTMLElement>('.track-item')?.dataset.queueItemId).toBe(
      FILE_A,
    );

    // The next file's step is drawn beside the rows that stay.
    publishOperatorUploadRows(
      [
        {
          id: FILE_A,
          batchId: 'batch',
          name: 'a.mp3',
          size: 1,
          phase: 'confirming',
          targetSlot: null,
        },
        {
          id: YT_B,
          batchId: 'batch',
          name: 'b.mp3',
          size: 1,
          phase: 'uploading',
          targetSlot: null,
        },
      ],
      vi.fn(() => true),
    );
    await nextAnimationFrame();
    const later = [...document.querySelectorAll<HTMLElement>('.pro-upload-entry')];
    expect(later.map((entry) => entry.dataset.proUploadId)).toEqual([YT_B]);
    expect(later[0]!.classList).toContain('is-uploading');
    publishOperatorUploadRows([], () => false);
  });

  it('says so when the playlist switcher could not be loaded, and opens it on the next press', async () => {
    const open = vi.fn();
    // The load ahead of the first press fails, then the one of that press.
    let loads = 0;
    vi.doMock('../playlist-slots-dialog.ts', () => {
      if (++loads <= 2) throw new TypeError('Failed to fetch dynamically imported module');
      return { openPlaylistSlotsDialog: open };
    });
    try {
      setState('playlist.slots', {
        activeSlot: 0,
        slots: [0, 1, 2].map(() => ({ count: 0, bytes: null })),
      });
      const button = document.createElement('button');
      button.id = 'btn-playlist-switch';
      const label = document.createElement('span');
      label.id = 'playlist-switch-label';
      document.body.append(button, label);
      const toasts: string[] = [];
      bus.on('ui:show-toast', (message) => toasts.push(message));
      initPlaylistView();
      await vi.waitFor(() => expect(loads).toBe(1));
      await vi.dynamicImportSettled();
      expect(toasts).toEqual([]);

      button.click();
      await vi.waitFor(() => expect(toasts).toEqual([t('toast.sync_not_ready')]));
      expect(open).not.toHaveBeenCalled();

      button.click();
      await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
      expect(toasts).toHaveLength(1);
    } finally {
      vi.doUnmock('../playlist-slots-dialog.ts');
    }
  });

  it('renders active uploads as compact file rows with icon-only cancel controls', async () => {
    const progressReporter: { current?: (fraction: number) => void } = {};
    proRoomUploadQueue = new ProRoomUploadQueue({
      createId: vi.fn().mockReturnValueOnce(FILE_A).mockReturnValueOnce(YT_B),
      run: async (_input, context) => {
        progressReporter.current ??= context.onProgress;
        await new Promise<void>((_resolve, reject) => {
          context.signal.addEventListener('abort', () => reject(context.signal.reason), {
            once: true,
          });
        });
      },
    });
    setActiveProRoomUploadQueue(proRoomUploadQueue);
    initPlaylistView();
    await vi.dynamicImportSettled();

    proRoomUploadQueue.enqueueFiles([new File(['a'], 'one.flac'), new File(['bb'], 'two.flac')]);
    await nextAnimationFrame();

    const entries = document.querySelectorAll<HTMLElement>('.pro-upload-entry');
    expect(entries).toHaveLength(2);
    expect(document.querySelector('.list-empty-state')).toBeNull();
    expect(entries[0]?.dataset.queueItemId).toBeUndefined();
    expect(entries[0]?.dataset.proUploadId).toBe(FILE_A);
    expect(entries[0]?.querySelector('.pro-upload-name')?.textContent).toBe('one');
    expect(entries[0]?.classList).toContain('is-uploading');
    expect(entries[1]?.classList).toContain('is-waiting');
    // Owner decision 2026-10-31 (option B): the number column holds a
    // provisional number after the committed rows, and the ring takes the
    // source icon's cell, so the title starts where every other title does.
    expect(
      Array.from(entries, (entry) => entry.querySelector('.track-leading')?.textContent),
    ).toEqual(['1', '2']);
    for (const entry of entries) {
      const track = entry.querySelector<HTMLElement>('.pro-upload-track');
      const leading = entry.querySelector<HTMLElement>('.track-leading');
      const spinner = entry.querySelector<HTMLElement>(
        '.material-elastic-spinner.track-transfer-ring',
      );
      expect(track).not.toBeNull();
      expect(spinner).not.toBeNull();
      // Like a viewer's rows: a static number cell, hidden from assistive
      // technology, that no hover or hint turns into a reorder grip.
      expect(leading?.tagName).toBe('DIV');
      expect(leading?.className).toBe('track-leading track-leading-static');
      expect(leading?.getAttribute('aria-hidden')).toBe('true');
      expect(leading?.childElementCount).toBe(1);
      expect(leading?.firstElementChild?.className).toBe('track-idx');
      expect(entry.querySelector('.playlist-reorder-handle, .playlist-reorder-grip')).toBeNull();
      expect(spinner?.classList).toContain('playlist-row-spinner');
      expect(spinner?.parentElement?.className).toBe('track-type-slot');
      expect(track?.firstElementChild).toBe(spinner?.parentElement);
      expect(track?.lastElementChild).toBe(entry.querySelector('.pro-upload-name'));
      expect(track?.childElementCount).toBe(2);
      expect(spinner?.parentElement?.childElementCount).toBe(1);
      expect(spinner?.getAttribute('aria-hidden')).toBe('true');
      expect(loaderParts(spinner)).toBe(sharedLoaderParts());
      // The phase is `-(now % period)`; a zero remainder renders as `0ms`, not `-0ms`.
      expect(spinner?.style.getPropertyValue('--material-elastic-spin-delay')).toMatch(/^-?\d+ms$/);
      expect(spinner?.style.getPropertyValue('--material-elastic-dash-delay')).toMatch(/^-?\d+ms$/);
      expect(entry.querySelector('.type-icon')).toBeNull();
      const row = entry.querySelector('.pro-upload-row');
      expect(row?.lastElementChild).toBe(entry.querySelector('[data-pro-upload-action="cancel"]'));
    }
    expect(entries[0]?.querySelector('.pro-upload-leading')).toBeNull();
    expect(entries[0]?.querySelector('.pro-upload-status')).toBeNull();
    expect(entries[0]?.querySelector('.pro-upload-progress')).toBeNull();

    const cancel = entries[0]?.querySelector<HTMLButtonElement>(
      '[data-pro-upload-action="cancel"]',
    );
    expect(cancel?.classList).toContain('pro-upload-cancel');
    expect(cancel?.classList).not.toContain('btn-playlist-remove');
    expect(cancel?.textContent).toBe('');
    expect(cancel?.disabled).toBe(false);
    expect(cancel?.hasAttribute('aria-disabled')).toBe(false);
    expect(cancel?.getAttribute('aria-label')).toBe(t('pro.upload.cancel_file', { name: 'one' }));
    // The name is the tooltip-free state; only the confirming lock has a hint.
    expect(cancel?.hasAttribute('title')).toBe(false);
    cancel?.focus();
    progressReporter.current?.(0.37);
    await nextAnimationFrame();

    const replacementCancel = document.querySelector<HTMLButtonElement>(
      `[data-pro-upload-id="${FILE_A}"] [data-pro-upload-action="cancel"]`,
    );
    expect(document.activeElement).toBe(replacementCancel);
    expect(document.querySelector('.pro-upload-status')).toBeNull();
    expect(document.querySelector('.pro-upload-progress')).toBeNull();

    progressReporter.current?.(1);
    await nextAnimationFrame();
    const confirming = document.querySelector<HTMLElement>(
      `[data-pro-upload-id="${FILE_A}"].is-confirming`,
    );
    expect(confirming).not.toBeNull();
    expect(
      confirming?.querySelector('.track-type-slot > .material-elastic-spinner.track-transfer-ring'),
    ).not.toBeNull();
    expect(confirming?.querySelector('.track-leading')?.textContent).toBe('1');
    const confirmingCancel = confirming?.querySelector<HTMLButtonElement>(
      '[data-pro-upload-action="cancel"]',
    );
    expect(confirmingCancel).not.toBeNull();
    expect(confirmingCancel?.disabled).toBe(true);
    expect(confirmingCancel?.tabIndex).toBe(-1);
    expect(confirmingCancel?.getAttribute('aria-disabled')).toBe('true');
    // The control keeps its name; why it cannot be used is its hint.
    expect(confirmingCancel?.getAttribute('aria-label')).toBe(
      t('pro.upload.cancel_file', { name: 'one' }),
    );
    expect(confirmingCancel?.title).toBe(t('pro.upload.confirming_file', { name: 'one' }));
    const confirmingRow = confirming?.querySelector<HTMLElement>('.track-item');
    expect(confirmingRow).not.toBeNull();
    expect(confirmingRow?.lastElementChild).toBe(confirmingCancel);
    expect(confirmingRow?.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(confirmingRow);
    const cancelSpy = vi.spyOn(proRoomUploadQueue, 'cancel');
    confirmingCancel?.click();
    expect(cancelSpy).not.toHaveBeenCalled();

    const stylesheet = await readFile('css/style.css', 'utf8');
    expect(stylesheet).not.toContain('.pro-upload-progress');
    expect(stylesheet).not.toContain('.pro-upload-status');
    expect(stylesheet).not.toContain('.pro-upload-entry .track-idx');
    expect(stylesheet).toContain('.pro-upload-name');
    const rowRules = stylesheet.match(/\.track-item\s*\{([^}]*)\}/)?.[1] ?? '';
    const trackNameRules = stylesheet.match(/^\s*\.track-name\s*\{([^}]*)\}/m)?.[1] ?? '';
    const uploadNameRules = stylesheet.match(/\.pro-upload-name\s*\{([^}]*)\}/)?.[1] ?? '';
    const rowSpinnerRules = stylesheet.match(/\.playlist-row-spinner\s*\{([^}]*)\}/)?.[1] ?? '';
    const uploadSpinnerRules = stylesheet.match(/\.track-transfer-ring\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rowRules).toContain('--playlist-indicator-color: var(--text-muted)');
    expect(trackNameRules).toContain('color: var(--text-main)');
    expect(uploadNameRules).toContain('color: var(--text-muted)');
    expect(rowSpinnerRules).toContain('color: var(--playlist-indicator-color, currentColor)');
    expect(uploadSpinnerRules).not.toContain('color: var(--primary)');
    expect(stylesheet).not.toMatch(/\.pro-upload-name\s*\{[^}]*opacity:/s);
    expect(stylesheet).not.toContain('.btn-playlist-remove');
    expect(stylesheet).toContain('.pro-upload-cancel:disabled');
    // Neither focus nor hover brightens a disabled cancel: in the four app
    // sheets, the only opacity a rule naming the button sets is the base 1
    // and the strength of every unavailable control.
    const cancelOpacity: string[] = [];
    for (const path of APP_CSS_SHEETS) {
      parseCss(await readFile(path, 'utf8')).walkRules((rule) => {
        if (!/\.(?:btn-playlist-remove|pro-upload-cancel)(?![\w-])/u.test(rule.selector)) return;
        rule.walkDecls('opacity', (declaration) => {
          const important = declaration.important ? ' !important' : '';
          cancelOpacity.push(
            `${path} ${rule.selector} { opacity: ${declaration.value}${important} }`,
          );
        });
      });
    }
    expect(cancelOpacity).toEqual([
      'css/style.css .pro-upload-cancel { opacity: 1 }',
      'css/style.css .pro-upload-cancel:disabled { opacity: var(--unavailable-opacity) }',
    ]);
    expect(stylesheet).toContain('.pro-upload-cancel:not(:disabled):hover');
    expect(stylesheet).toContain('.pro-upload-cancel:not(:disabled):focus-visible');
    expect(stylesheet).not.toMatch(/\.pro-upload-cancel:hover\s*\{/);
    expect(stylesheet).not.toMatch(/\.pro-upload-cancel:focus-visible\s*\{/);
  });

  it('replaces only the upload rows a step changes, never the tracks above them', async () => {
    const UPLOAD_C = '00000000-0000-4000-8000-000000000003';
    const UPLOAD_D = '00000000-0000-4000-8000-000000000004';
    const progress: { report?: (fraction: number) => void } = {};
    proRoomUploadQueue = new ProRoomUploadQueue({
      createId: vi.fn().mockReturnValueOnce(UPLOAD_C).mockReturnValueOnce(UPLOAD_D),
      run: async (_input, context) => {
        progress.report ??= context.onProgress;
        await new Promise<void>((_resolve, reject) => {
          context.signal.addEventListener('abort', () => reject(context.signal.reason), {
            once: true,
          });
        });
      },
    });
    setState('playlist.items', [sampleItems()[0]!]);
    setActiveProRoomUploadQueue(proRoomUploadQueue);
    initPlaylistView();
    await vi.dynamicImportSettled();
    updatePlaylistUI();
    const list = document.getElementById('playlist-ui')!;
    const replaceChildren = vi.spyOn(list, 'replaceChildren');
    const track = list.firstElementChild;

    proRoomUploadQueue.enqueueFiles([new File(['a'], 'one.flac'), new File(['bb'], 'two.flac')]);
    await nextAnimationFrame();
    const waiting = list.children[2];
    progress.report?.(1);
    await nextAnimationFrame();
    expect(list.children[1]?.classList).toContain('is-confirming');
    expect(list.children[2]).toBe(waiting);

    proRoomUploadQueue.cancel(UPLOAD_D);
    await nextAnimationFrame();
    expect(list.children).toHaveLength(2);
    expect(list.firstElementChild).toBe(track);
    expect(replaceChildren).not.toHaveBeenCalled();
  });

  it('keeps the elastic head/tail phase continuous when an upload row is rebuilt', async () => {
    const performanceNow = vi.spyOn(performance, 'now');
    try {
      performanceNow.mockReturnValue(2000);
      proRoomUploadQueue = new ProRoomUploadQueue({
        createId: vi.fn().mockReturnValue(FILE_A),
        run: async (_input, context) => {
          await new Promise<void>((_resolve, reject) => {
            context.signal.addEventListener('abort', () => reject(context.signal.reason), {
              once: true,
            });
          });
        },
      });
      setActiveProRoomUploadQueue(proRoomUploadQueue);
      initPlaylistView();
      await vi.dynamicImportSettled();
      proRoomUploadQueue.enqueueFiles([new File(['a'], 'continuous.flac')]);
      await nextAnimationFrame();

      const first = document.querySelector<HTMLElement>('.track-transfer-ring');
      // At 2000 ms a 1568 ms turn is 432 ms in and the 5332 ms layer, which
      // its two 1333 ms rings follow, 2000 ms in.
      expect(first?.style.getPropertyValue('--material-elastic-spin-delay')).toBe('-432ms');
      expect(first?.style.getPropertyValue('--material-elastic-dash-delay')).toBe('-2000ms');

      performanceNow.mockReturnValue(2200);
      updatePlaylistUI();
      const replacement = document.querySelector<HTMLElement>('.track-transfer-ring');
      expect(replacement).not.toBe(first);
      expect(replacement?.style.getPropertyValue('--material-elastic-spin-delay')).toBe('-632ms');
      expect(replacement?.style.getPropertyValue('--material-elastic-dash-delay')).toBe('-2200ms');
    } finally {
      performanceNow.mockRestore();
    }
  });

  it('numbers upload rows after the playlist and shows the file going up first', async () => {
    const RETRIED = '00000000-0000-4000-8000-0000000000a1';
    const LANDING = '00000000-0000-4000-8000-0000000000a2';
    const LAST = '00000000-0000-4000-8000-0000000000a3';
    const attempts = new Map<string, number>();
    proRoomUploadQueue = new ProRoomUploadQueue({
      createId: vi
        .fn()
        .mockReturnValueOnce(RETRIED)
        .mockReturnValueOnce(LANDING)
        .mockReturnValueOnce(LAST),
      run: async (input, context) => {
        const attempt = (attempts.get(input.id) ?? 0) + 1;
        attempts.set(input.id, attempt);
        // The first file fails once; its retry puts it back ahead of a later
        // batch in the queue (the rare case where two numbers could swap).
        if (input.id === RETRIED && attempt === 1) throw new Error('network');
        await new Promise<void>((_resolve, reject) => {
          context.signal.addEventListener('abort', () => reject(context.signal.reason), {
            once: true,
          });
        });
      },
    });
    setActiveProRoomUploadQueue(proRoomUploadQueue);
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();

    const uploadRows = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>('#playlist-ui > .pro-upload-entry'),
        (entry) => [
          entry.querySelector('.pro-upload-name')?.textContent,
          entry.querySelector('.track-leading')?.textContent,
          entry.classList.contains('is-waiting') ? 'waiting' : 'going up',
        ],
      );

    proRoomUploadQueue.enqueueFiles([new File(['a'], 'retried.flac')]);
    await proRoomUploadQueue.whenIdle();
    const failedBatch = proRoomUploadQueue.rows[0]!.batchId;
    proRoomUploadQueue.enqueueFiles([
      new File(['b'], 'landing.flac'),
      new File(['c'], 'last.flac'),
    ]);
    await nextAnimationFrame();
    expect(proRoomUploadQueue.retryFailedBatch(failedBatch)).toBe(true);
    await nextAnimationFrame();

    // The queue keeps the retried file first; the list leads with the file
    // going up now and numbers on from the two committed rows.
    expect(proRoomUploadQueue.rows.map((row) => [row.name, row.phase])).toEqual([
      ['retried.flac', 'waiting'],
      ['landing.flac', 'uploading'],
      ['last.flac', 'waiting'],
    ]);
    expect(renderedQueueIds()).toEqual([FILE_A, YT_B]);
    expect(
      Array.from(document.querySelectorAll('#playlist-ui > .playlist-entry > .track-item'), (row) =>
        row.querySelector('.track-leading')?.textContent?.trim(),
      ),
    ).toEqual(['1', '2', '3', '4', '5']);
    expect(uploadRows()).toEqual([
      ['landing', '3', 'going up'],
      ['retried', '4', 'waiting'],
      ['last', '5', 'waiting'],
    ]);

    // The file lands as the 3 it showed, and no other number moves.
    setState('playlist.items', [
      ...sampleItems(),
      { queueItemId: LANDING, type: 'file', name: 'landing.flac', videoId: null, playlistId: null },
    ]);
    await vi.waitFor(() =>
      expect(uploadRows()).toEqual([
        ['retried', '4', 'going up'],
        ['last', '5', 'waiting'],
      ]),
    );
    expect(renderedQueueIds()).toEqual([FILE_A, YT_B, LANDING]);
    expect(
      document
        .querySelector(`[data-queue-item-id="${LANDING}"] .track-leading`)
        ?.textContent?.trim(),
    ).toBe('3');
  });

  it.each([
    { name: 'tracks', other: 'tracks' },
    { name: 'nothing', other: 'nothing' },
  ])(
    'gives no number to an upload for another playlist, when the open one holds $name',
    async ({ other }) => {
      const started: string[] = [];
      let sequence = 0;
      proRoomUploadQueue = new ProRoomUploadQueue({
        createId: () => `00000000-0000-4000-8000-0000000000b${++sequence}`,
        run: async (input, context) => {
          started.push(input.file.name);
          // The upload picks the active playlist as it starts.
          input.retryState.target = {
            owner: {},
            slot: getState('playlist.slots')!.activeSlot,
            queueItemId: input.id,
            file: input.file,
          };
          await new Promise<void>((_resolve, reject) => {
            context.signal.addEventListener('abort', () => reject(context.signal.reason), {
              once: true,
            });
          });
        },
      });
      const slots = Array.from({ length: 3 }, () => ({ count: 0, bytes: 0 }));
      const open = (activeSlot: number) => {
        setState('playlist.slots', { activeSlot, slots });
        // Two empty playlists look the same to the track list.
        if (other === 'tracks') setState('playlist.items', sampleItems());
      };
      setActiveProRoomUploadQueue(proRoomUploadQueue);
      open(0);
      initPlaylistView();
      await vi.dynamicImportSettled();
      proRoomUploadQueue.enqueueFiles([new File(['a'], 'big.flac'), new File(['b'], 'next.flac')]);
      await nextAnimationFrame();
      const rows = () =>
        Array.from(document.querySelectorAll('#playlist-ui > .pro-upload-entry'), (entry) => [
          entry.querySelector('.pro-upload-name')?.textContent,
          entry.querySelector('.track-leading .track-idx')?.textContent,
        ]);
      const last = other === 'tracks' ? sampleItems().length : 0;
      const numbered = [
        ['big', String(last + 1)],
        ['next', String(last + 2)],
      ];
      expect(rows()).toEqual(numbered);

      open(1);
      await nextAnimationFrame();
      // The waiting file will go into the playlist that is open now.
      expect(rows()).toEqual([
        ['big', ''],
        ['next', String(last + 1)],
      ]);
      expect(started).toEqual(['big.flac']);

      open(0);
      await nextAnimationFrame();
      expect(rows()).toEqual(numbered);
    },
  );

  it('hides failed uploads and restores the empty state for batch-level failure handling', async () => {
    let attempts = 0;
    proRoomUploadQueue = new ProRoomUploadQueue({
      createId: () => FILE_A,
      run: async () => {
        attempts += 1;
        throw new Error('network');
      },
    });
    setActiveProRoomUploadQueue(proRoomUploadQueue);
    initPlaylistView();
    await vi.dynamicImportSettled();
    proRoomUploadQueue.enqueueFiles([new File(['a'], 'one.flac')]);
    await proRoomUploadQueue.whenIdle();
    await nextAnimationFrame();

    expect(attempts).toBe(1);
    expect(document.querySelector('.pro-upload-entry')).toBeNull();
    expect(document.querySelector('[data-pro-upload-action="retry"]')).toBeNull();
    expect(document.querySelector('[data-pro-upload-action="remove"]')).toBeNull();
    expect(document.querySelector('.list-empty-state')?.textContent).toBe(t('playlist.empty_hint'));
    expect(proRoomUploadQueue.rows[0]?.phase).toBe('failed');
  });

  it('moves focus to the playlist panel when a focused upload fails beside existing tracks', async () => {
    let rejectUpload: ((reason?: unknown) => void) | undefined;
    proRoomUploadQueue = new ProRoomUploadQueue({
      createId: () => '00000000-0000-4000-8000-000000000003',
      run: () =>
        new Promise<void>((_resolve, reject) => {
          rejectUpload = reject;
        }),
    });
    setActiveProRoomUploadQueue(proRoomUploadQueue);
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    proRoomUploadQueue.enqueueFiles([new File(['a'], 'one.flac')]);
    await nextAnimationFrame();

    const cancel = document.querySelector<HTMLButtonElement>('[data-pro-upload-action="cancel"]')!;
    cancel.focus();
    expect(document.activeElement).toBe(cancel);

    rejectUpload?.(new Error('network'));
    await proRoomUploadQueue.whenIdle();
    await nextAnimationFrame();

    expect(document.querySelector('.pro-upload-entry')).toBeNull();
    expect(document.activeElement).toBe(document.getElementById('tab-playlist'));
  });

  it('never renders a completed temporary row beside its authoritative playlist row', async () => {
    proRoomUploadQueue = new ProRoomUploadQueue({
      createId: () => FILE_A,
      run: async (_input, context) => {
        context.onProgress(1);
        setState('playlist.items', [
          {
            queueItemId: FILE_A,
            type: 'file',
            name: 'one.flac',
            videoId: null,
            playlistId: null,
          },
        ]);
      },
    });
    setActiveProRoomUploadQueue(proRoomUploadQueue);
    initPlaylistView();
    await vi.dynamicImportSettled();
    proRoomUploadQueue.enqueueFiles([new File(['a'], 'one.flac')]);
    await proRoomUploadQueue.whenIdle();
    await nextAnimationFrame();

    expect(document.querySelectorAll('.playlist-entry')).toHaveLength(1);
    expect(document.querySelector('.pro-upload-entry')).toBeNull();
    expect(
      document.querySelector(`[data-queue-item-id="${FILE_A}"] .track-name-text`)?.textContent,
    ).toBe('one');
  });

  it('settles a failed temporary row when a later snapshot confirms the same queue item', async () => {
    proRoomUploadQueue = new ProRoomUploadQueue({
      createId: () => FILE_A,
      run: async () => {
        throw new Error('ambiguous append');
      },
    });
    setActiveProRoomUploadQueue(proRoomUploadQueue);
    initPlaylistView();
    await vi.dynamicImportSettled();
    proRoomUploadQueue.enqueueFiles([new File(['a'], 'one.flac')]);
    await proRoomUploadQueue.whenIdle();
    await nextAnimationFrame();
    expect(document.querySelector('.pro-upload-entry')).toBeNull();
    expect(document.querySelector('.list-empty-state')).not.toBeNull();
    expect(proRoomUploadQueue.rows[0]?.phase).toBe('failed');

    setState('playlist.items', [
      {
        queueItemId: FILE_A,
        type: 'file',
        name: 'one.flac',
        videoId: null,
        playlistId: null,
      },
    ]);
    await nextAnimationFrame();

    expect(document.querySelectorAll('.playlist-entry')).toHaveLength(1);
    expect(document.querySelector('.pro-upload-entry')).toBeNull();
    expect(proRoomUploadQueue.rows).toEqual([]);
  });
});

// jsdom's getComputedStyle skips rules inside @layer blocks, and the app
// stylesheet keeps every rule in a layer. This resolves the few properties
// below on the rendered markup instead: cascade layers, specificity and
// source order over css/app.css's four sheets, then var() and custom property
// inheritance. Rules under a media or support condition are reported instead
// of resolved, so a viewport rule cannot change these values unnoticed.
const APP_CSS_SHEETS = [
  'css/style.css',
  'css/desktop.css',
  'css/rtl.css',
  'css/playback-actions.css',
] as const;
const RESOLVED_ICON_PROPERTIES = [
  'width',
  'height',
  '--material-elastic-size',
  '--material-elastic-mask',
  '--material-elastic-ring-size',
  'grid-area',
  'opacity',
  'transition',
  'transition-delay',
] as const;
type CssSpecificity = [number, number, number];
interface AppCssDeclaration {
  selector: string;
  value: string;
  important: boolean;
  layer: number;
  specificity: CssSpecificity;
  order: number;
  condition: string | null;
}

function splitCssList(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < list.length; index += 1) {
    const character = list[index];
    if (character === '(' || character === '[') depth += 1;
    if (character === ')' || character === ']') depth -= 1;
    if (character === ',' && depth === 0) {
      parts.push(list.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(list.slice(start).trim());
  return parts.filter(Boolean);
}

const compareCssSpecificity = (first: CssSpecificity, second: CssSpecificity): number =>
  first[0] - second[0] || first[1] - second[1] || first[2] - second[2];

/** Selectors Level 4 specificity of one complex selector without pseudo-elements. */
function cssSpecificity(selector: string): CssSpecificity {
  const result: CssSpecificity = [0, 0, 0];
  const identEnd = (from: number): number => {
    let index = from;
    while (index < selector.length && /[\w\\-]/u.test(selector[index]!)) {
      index += selector[index] === '\\' ? 2 : 1;
    }
    return index;
  };
  const closing = (from: number, open: string, close: string): number => {
    let depth = 0;
    for (let index = from; index < selector.length; index += 1) {
      if (selector[index] === open) depth += 1;
      else if (selector[index] === close && --depth === 0) return index;
    }
    throw new Error(`unbalanced selector: ${selector}`);
  };
  let index = 0;
  while (index < selector.length) {
    const character = selector[index]!;
    if (character === '#' || character === '.') {
      result[character === '#' ? 0 : 1] += 1;
      index = identEnd(index + 1);
    } else if (character === '[') {
      result[1] += 1;
      index = closing(index, '[', ']') + 1;
    } else if (character === ':') {
      const nameEnd = identEnd(index + 1);
      const name = selector.slice(index + 1, nameEnd).toLowerCase();
      let args = '';
      index = nameEnd;
      if (selector[index] === '(') {
        const end = closing(index, '(', ')');
        args = selector.slice(index + 1, end);
        index = end + 1;
      }
      if (['is', 'not', 'has'].includes(name)) {
        const strongest = splitCssList(args)
          .map(cssSpecificity)
          .reduce((best, next) => (compareCssSpecificity(next, best) > 0 ? next : best), [0, 0, 0]);
        result[0] += strongest[0];
        result[1] += strongest[1];
        result[2] += strongest[2];
      } else if (name !== 'where') {
        result[1] += 1;
      }
    } else if (/[a-zA-Z_\\-]/u.test(character)) {
      result[2] += 1;
      index = identEnd(index);
    } else {
      index += 1;
    }
  }
  return result;
}

/** The classes the rightmost compound of a selector requires (a fast pre-check). */
function rightmostClasses(selector: string): string[] {
  let depth = 0;
  let bare = '';
  for (let index = selector.length - 1; index >= 0; index -= 1) {
    const character = selector[index]!;
    if (character === ')' || character === ']') depth += 1;
    if (depth === 0 && /[\s>+~]/u.test(character)) break;
    if (depth === 0) bare = character + bare;
    if (character === '(' || character === '[') depth -= 1;
  }
  return [...bare.matchAll(/\.([\w-]+)/gu)].map((match) => match[1]!);
}

async function appCssDeclarations(): Promise<Map<string, AppCssDeclaration[]>> {
  const roots = await Promise.all(
    APP_CSS_SHEETS.map(async (path) => parseCss(await readFile(path, 'utf8'))),
  );
  const layerOrder: string[] = [];
  roots[0]!.walkAtRules('layer', (atRule) => {
    if (!atRule.nodes && layerOrder.length === 0) {
      layerOrder.push(...atRule.params.split(',').map((name) => name.trim()));
    }
  });
  expect(layerOrder.length).toBeGreaterThan(0);
  const byProperty = new Map<string, AppCssDeclaration[]>();
  roots.forEach((root, sheetIndex) => {
    root.walkDecls((declaration) => {
      if (!(RESOLVED_ICON_PROPERTIES as readonly string[]).includes(declaration.prop)) return;
      const rule = declaration.parent;
      if (rule?.type !== 'rule') return;
      const layers: string[] = [];
      let condition: string | null = null;
      for (let parent = rule.parent as CssNode | undefined; parent; parent = parent.parent) {
        if (parent.type !== 'atrule') continue;
        const atRule = parent as AtRule;
        if (atRule.name === 'layer') layers.unshift(atRule.params);
        else if (atRule.name !== 'keyframes') condition = `@${atRule.name} ${atRule.params}`;
        else return;
      }
      const layerName = layers.join('.');
      const layer = layerName === '' ? layerOrder.length : layerOrder.indexOf(layerName);
      expect(layer, `layer ${layerName}`).toBeGreaterThanOrEqual(0);
      for (const selector of (rule as Rule).selectors) {
        if (selector.includes('::')) continue;
        const list = byProperty.get(declaration.prop) ?? [];
        list.push({
          selector,
          value: declaration.value,
          important: Boolean(declaration.important),
          layer,
          specificity: cssSpecificity(selector),
          order: sheetIndex * 10_000_000 + (declaration.source?.start?.offset ?? 0),
          condition,
        });
        byProperty.set(declaration.prop, list);
      }
    });
  });
  return byProperty;
}

function resolveAppCss(
  declarations: ReadonlyMap<string, readonly AppCssDeclaration[]>,
  element: Element,
  property: (typeof RESOLVED_ICON_PROPERTIES)[number],
): string {
  const matching = (declarations.get(property) ?? []).filter(
    (declaration) =>
      rightmostClasses(declaration.selector).every((name) => element.classList.contains(name)) &&
      element.matches(declaration.selector),
  );
  expect(
    matching
      .filter((declaration) => declaration.condition)
      .map((declaration) => `${declaration.condition} ${declaration.selector}`),
    `${property} under a condition`,
  ).toEqual([]);
  const winner = matching.sort((first, second) => {
    if (first.important !== second.important) return first.important ? 1 : -1;
    if (first.layer !== second.layer) {
      return first.important ? second.layer - first.layer : first.layer - second.layer;
    }
    return (
      compareCssSpecificity(first.specificity, second.specificity) || first.order - second.order
    );
  })[matching.length - 1];
  if (!winner) {
    return property.startsWith('--') && element.parentElement
      ? resolveAppCss(declarations, element.parentElement, property)
      : '';
  }
  return winner.value.replace(/var\((--[\w-]+)\)/gu, (_match, name: string) =>
    resolveAppCss(declarations, element, name as (typeof RESOLVED_ICON_PROPERTIES)[number]),
  );
}

describe('the row of the next track on its way', () => {
  const NEXT = '00000000-0000-4000-8000-000000000003';
  const LATER = '00000000-0000-4000-8000-000000000004';
  const file = (queueItemId: string, name: string): PlaylistItem => ({
    queueItemId,
    type: 'file',
    name,
    title: name,
    videoId: null,
    playlistId: null,
  });
  const row = (queueItemId: string): HTMLElement =>
    document.querySelector<HTMLElement>(`#playlist-ui [data-queue-item-id="${queueItemId}"]`)!;
  const slot = (queueItemId: string): HTMLElement =>
    row(queueItemId).querySelector<HTMLElement>('.track-type-slot')!;
  /** The rings in the list once the next frame is drawn. */
  const rings = async (): Promise<HTMLElement[]> => {
    await nextAnimationFrame();
    return [...document.querySelectorAll<HTMLElement>('#playlist-ui .track-transfer-ring')];
  };
  const ringedSlots = async (): Promise<Array<Element | null>> =>
    (await rings()).map((ring) => ring.parentElement);
  const target = (queueItemId: string): void =>
    setState('preload.activeTarget', {
      queueItemId,
      indexHint: 1,
      name: 'next',
      size: 3,
      mime: 'audio/mpeg',
      sessionId: 7,
      total: 3,
    });
  /** This device downloads the file of its next track. */
  const download = (queueItemId: string): void => {
    target(queueItemId);
    setState('preload.downloadingQueueItemId', queueItemId);
  };

  beforeEach(() => {
    initPlaylistView();
    setState('playlist.items', [file(FILE_A, 'a'), file(NEXT, 'b'), file(LATER, 'c')]);
    setState('playlist.currentQueueItemId', FILE_A);
    updatePlaylistUI();
  });

  it('shows the upload ring in place of the note and says no word about it', async () => {
    const note = slot(NEXT).querySelector('.type-icon');
    const spoken = row(NEXT).textContent;
    const name = row(NEXT).querySelector('button')?.getAttribute('aria-label');
    expect(note).not.toBeNull();

    download(NEXT);
    expect(await ringedSlots()).toEqual([slot(NEXT)]);
    const ring = slot(NEXT).querySelector<HTMLElement>('.track-transfer-ring')!;
    expect(slot(NEXT).classList).toContain('is-arriving');
    expect(ring.className).toBe(
      'material-elastic-spinner playlist-row-spinner track-transfer-ring',
    );
    expect(ring.getAttribute('aria-hidden')).toBe('true');
    expect(slot(NEXT).querySelector('.type-icon')).toBe(note);
    expect(row(NEXT).textContent).toBe(spoken);
    expect(row(NEXT).querySelector('button')?.getAttribute('aria-label')).toBe(name);

    setState('preload.downloadingQueueItemId', null);
    expect(await rings()).toHaveLength(0);
    expect(slot(NEXT).classList).not.toContain('is-arriving');
    expect(slot(NEXT).querySelector('.type-icon')).toBe(note);
  });

  it("puts the ring in the note's own cell, and only once the file takes 0.3 s", async () => {
    download(NEXT);
    const [ring] = await rings();
    const note = slot(NEXT).querySelector('.type-icon')!;
    const declarations = await appCssDeclarations();
    const look = (element: Element): string[] =>
      (['grid-area', 'opacity', 'transition', 'transition-delay'] as const).map((property) =>
        resolveAppCss(declarations, element, property),
      );
    expect(look(ring!)).toEqual(['1 / 1', '1', 'opacity 0.14s ease 0.3s', '']);
    expect(look(note)).toEqual(['1 / 1', '0', 'opacity 0.14s ease', '0.3s']);

    // Before, and after the file is here: the note comes back without the wait.
    slot(NEXT).classList.remove('is-arriving');
    expect(look(ring!)).toEqual(['1 / 1', '0', 'opacity 0.14s ease 0.3s', '']);
    expect(look(note)).toEqual(['1 / 1', '', 'opacity 0.14s ease', '']);
  });

  it('follows a file straight from the host from its first piece to its last', async () => {
    const receive = (progress: number, state: { skipped?: boolean; finalized?: boolean } = {}) =>
      setState(
        'preload.sessionState',
        new Map([
          [
            7,
            {
              skipped: false,
              progress,
              total: 3,
              name: 'b',
              queueItemId: NEXT,
              indexHint: 1,
              size: 3,
              mime: 'audio/mpeg',
              nextExpectedChunk: progress,
              finalized: false,
              ...state,
            },
          ],
        ]),
      );
    target(NEXT);
    expect(await rings()).toHaveLength(0);

    receive(0);
    const [ring] = await rings();
    expect(ring?.parentElement).toBe(slot(NEXT));
    const frame = vi.spyOn(window, 'requestAnimationFrame');
    receive(1);
    receive(2);
    // The same ring goes on turning, and a piece costs the page nothing.
    expect(frame).not.toHaveBeenCalled();
    frame.mockRestore();
    expect(await rings()).toEqual([ring]);

    // After a short interruption the host sends the file again: one message
    // gives up the old session and opens the new one.
    receive(2, { skipped: true });
    receive(0);
    expect(await rings()).toEqual([ring]);

    receive(3, { finalized: true });
    expect(await rings()).toHaveLength(0);
  });

  it('moves to the track that now comes next, and leaves the current row its own icon', async () => {
    download(NEXT);
    expect(await ringedSlots()).toEqual([slot(NEXT)]);
    // Another track takes the slot. The old download can run on, for nothing.
    target(LATER);
    expect(await rings()).toHaveLength(0);
    download(LATER);
    expect(await ringedSlots()).toEqual([slot(LATER)]);
    expect(slot(NEXT).classList).not.toContain('is-arriving');

    // The track is selected before its file is here.
    setState('playlist.currentQueueItemId', LATER);
    expect(await rings()).toHaveLength(0);
    expect(document.querySelector('.is-arriving')).toBeNull();
    expect(slot(LATER).classList).toContain('playlist-current-leading');
  });

  it('keeps its one ring while other rows change, and comes back to a track that was left', async () => {
    download(LATER);
    const [ring] = await rings();
    expect(ring?.parentElement).toBe(slot(LATER));
    setState('playlist.currentQueueItemId', NEXT);
    expect(await rings()).toEqual([ring]);

    // Selected and left again before its file was here.
    setState('playlist.currentQueueItemId', LATER);
    expect(await rings()).toHaveLength(0);
    setState('playlist.currentQueueItemId', NEXT);
    expect(await ringedSlots()).toEqual([slot(LATER)]);
  });

  it('keeps turning in a list that is drawn again, and comes with a track added later', async () => {
    download(NEXT);
    updatePlaylistUI();
    expect(
      [...document.querySelectorAll('.track-transfer-ring')].map((ring) => ring.parentElement),
    ).toEqual([slot(NEXT)]);
    expect(slot(NEXT).classList).toContain('is-arriving');

    const added = '00000000-0000-4000-8000-000000000005';
    download(added);
    expect(await rings()).toHaveLength(0);
    setState('playlist.items', [...getState('playlist.items'), file(added, 'd')]);
    expect(await ringedSlots()).toEqual([slot(added)]);
  });

  it('leaves the rows of a drag alone, and comes with the render after it', async () => {
    await vi.dynamicImportSettled();
    // The reorder controller loads after the list mounts.
    await vi.dynamicImportSettled();
    document.querySelectorAll<HTMLElement>('.track-item').forEach((item, index) => {
      item.getBoundingClientRect = () => new DOMRect(0, index * 56, 300, 48);
    });
    const handle = row(LATER).querySelector<HTMLElement>('.playlist-reorder-handle')!;
    for (const [type, clientY] of [
      ['pointerdown', 130],
      ['pointermove', 90],
    ] as const) {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 20, clientY });
      Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } });
      handle.dispatchEvent(event);
    }
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();

    // The music goes on to the next track, and the one it leaves comes after it.
    setState('playlist.currentQueueItemId', NEXT);
    download(FILE_A);
    expect(await rings()).toHaveLength(0);
    expect(slot(FILE_A).classList).toContain('playlist-current-leading');

    await endDropSettle();
    expect((await rings()).map((ring) => ring.previousElementSibling)).toEqual([
      slot(FILE_A).querySelector('.type-icon'),
    ]);
    expect(slot(FILE_A).classList).not.toContain('playlist-current-leading');
  });
});

describe('playlist state icon and upload ring geometry', () => {
  it('draws the current row icons beside the title larger and the upload ring in the icon cell', async () => {
    proRoomUploadQueue = new ProRoomUploadQueue({
      run: (_input, context) =>
        new Promise<void>((_resolve, reject) => {
          context.signal.addEventListener('abort', () => reject(context.signal.reason), {
            once: true,
          });
        }),
    });
    setActiveProRoomUploadQueue(proRoomUploadQueue);
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', {
      PL_TEST: { ids: ['video-a', 'video-b'], titles: ['First', 'Second'] },
    });
    setState('playlist.currentQueueItemId', YT_B);
    setState('youtube.currentSubIndex', 1);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initPlaylistView();
    await vi.dynamicImportSettled();
    proRoomUploadQueue.enqueueFiles([new File(['a'], 'one.flac'), new File(['b'], 'two.flac')]);
    await nextAnimationFrame();

    const declarations = await appCssDeclarations();
    const resolve = (element: Element | null | undefined, property: string): string => {
      expect(element).toBeTruthy();
      return resolveAppCss(
        declarations,
        element!,
        property as (typeof RESOLVED_ICON_PROPERTIES)[number],
      );
    };
    const box = (element: Element | null | undefined) => [
      resolve(element, 'width'),
      resolve(element, 'height'),
    ];
    // The visible ring: the 36 viewBox unit circle plus the stroke its ring
    // mask draws, scaled from the 44 unit viewBox to the size the ring is
    // drawn at, which is the element's own size unless a smaller ring sits in
    // its even whole-px box.
    const ring = (element: Element | null | undefined) => {
      const drawn = parseFloat(
        resolve(element, '--material-elastic-ring-size') ||
          resolve(element, '--material-elastic-size'),
      );
      const stroke = Number(
        resolve(element, '--material-elastic-mask').match(/stroke-width='([\d.]+)'/u)?.[1],
      );
      const round = (value: number) => Math.round(value * 100) / 100;
      return { outer: round(((36 + stroke) * drawn) / 44), line: round((stroke * drawn) / 44) };
    };

    // Owner decision 2026-10-31: beside the current row's title the pause
    // bars draw in an 18px box, the play triangle in a 20px box, and the
    // loading ring at 13px outside with a 2px line, the row text's selected
    // weight (700). The cell stays one fixed 16px square.
    const rowSlot = document.querySelector('.track-item.active .track-type-slot');
    expect(rowSlot?.classList).toContain('playlist-current-leading');
    expect(box(rowSlot)).toEqual(['16px', '16px']);
    expect(box(rowSlot?.querySelector('.track-playing-indicator'))).toEqual(['20px', '20px']);
    expect(box(rowSlot?.querySelector('.track-paused-indicator'))).toEqual(['18px', '18px']);
    const rowRing = rowSlot?.querySelector('.track-playback-loading-indicator');
    expect(ring(rowRing)).toEqual({ outer: 13, line: 2 });
    // Its box is the 16px cell, an even whole px, so the composited parts'
    // pivots land on whole device pixels (material-elastic-spinner.test.ts);
    // the ring is drawn at 13.444px inside it, its look before.
    expect(box(rowRing)).toEqual(['16px', '16px']);
    expect(resolve(rowRing, '--material-elastic-size')).toBe('16px');
    expect(resolve(rowRing, '--material-elastic-ring-size')).toBe('13.444px');

    // The playing sub-row of an expanded YouTube playlist keeps its icons.
    const subLeading = document.querySelector('.sub-track-item.active .sub-idx');
    expect(subLeading?.classList).toContain('playlist-current-leading');
    expect(box(subLeading?.querySelector('.track-playing-indicator'))).toEqual(['18px', '18px']);
    expect(box(subLeading?.querySelector('.track-paused-indicator'))).toEqual(['16px', '16px']);
    expect(ring(subLeading?.querySelector('.track-playback-loading-indicator'))).toEqual({
      outer: 14.82,
      line: 1.73,
    });

    // An upload row's ring sits in the same 16px cell at the current row
    // ring's 13px outside, with the thin line it had before (row text 500).
    const uploadSpinners = document.querySelectorAll('.pro-upload-entry .track-transfer-ring');
    expect(uploadSpinners).toHaveLength(2);
    for (const spinner of uploadSpinners) {
      expect(spinner.parentElement?.className).toBe('track-type-slot');
      expect(box(spinner.parentElement)).toEqual(['16px', '16px']);
      expect(ring(spinner)).toEqual({ outer: 13, line: 1.73 });
      expect(resolve(spinner, '--material-elastic-size')).toBe('16px');
      expect(resolve(spinner, '--material-elastic-ring-size')).toBe('13.778px');
    }

    // The shared spinner component keeps its own size everywhere else.
    const shared = document.createElement('span');
    shared.className = 'material-elastic-spinner';
    document.body.appendChild(shared);
    expect(ring(shared)).toEqual({ outer: 22.23, line: 2.59 });
  });
});

describe('playlist queue identity rendering and actions', () => {
  it('restores focus to the same queue action after a full rerender', () => {
    setState('playlist.items', sampleItems());
    updatePlaylistUI();

    const expand = document.querySelector<HTMLButtonElement>(
      `[data-queue-item-id="${YT_B}"][data-action="expand"]`,
    )!;
    expand.focus();
    expect(document.activeElement).toBe(expand);

    updatePlaylistUI();

    const replacement = document.querySelector<HTMLButtonElement>(
      `[data-queue-item-id="${YT_B}"][data-action="expand"]`,
    );
    expect(replacement).not.toBe(expand);
    expect(document.activeElement).toBe(replacement);
  });

  it('moves the keyboard to the neighbor of a track another device removed', () => {
    const YT_C = '00000000-0000-4000-8000-000000000003';
    const items = [...sampleItems(), { ...sampleItems()[0]!, queueItemId: YT_C, title: 'C' }];
    const control = (id: string, action: string) =>
      document.querySelector<HTMLElement>(`[data-queue-item-id="${id}"][data-action="${action}"]`)!;
    setState('playlist.items', items);
    updatePlaylistUI();

    // The next track takes the place, on its title where it has no such control.
    control(YT_B, 'expand').focus();
    setState('playlist.items', [items[0]!, items[2]!]);
    updatePlaylistUI();
    expect(document.activeElement).toBe(control(YT_C, 'play'));

    // The last track leaves: the one above it.
    control(YT_C, 'select').focus();
    setState('playlist.items', [items[0]!]);
    updatePlaylistUI();
    expect(document.activeElement).toBe(control(FILE_A, 'select'));

    // Another list altogether: its panel, not a row nobody chose.
    setState('playlist.items', [items[1]!]);
    updatePlaylistUI();
    expect(document.activeElement).toBe(document.getElementById('tab-playlist'));
  });

  it('leaves focus alone when a track without it goes or the list is hidden', () => {
    const items = sampleItems();
    setState('playlist.items', items);
    updatePlaylistUI();
    (document.activeElement as HTMLElement | null)?.blur();
    setState('playlist.items', [items[0]!]);
    updatePlaylistUI();
    expect(document.activeElement).toBe(document.body);

    document.querySelector<HTMLElement>('.track-name')!.focus();
    document.getElementById('tab-playlist')!.classList.remove('active');
    setState('playlist.items', [items[1]!]);
    updatePlaylistUI();
    expect(document.activeElement).toBe(document.body);
  });

  it('sizes the file and playlist icons inside their cells without inline transforms', () => {
    setState('playlist.items', sampleItems());
    updatePlaylistUI();

    const note = document.querySelector(`.track-name[data-queue-item-id="${FILE_A}"] .type-icon`);
    expect(note?.getAttribute('viewBox')).toBe('2 2 20 20');
    const icon = document.querySelector(`.track-name[data-queue-item-id="${YT_B}"] .type-icon`);
    expect(icon).not.toBeNull();
    // Inside the 16px cell the list and triangle draw at 15 × 14px.
    expect(note?.hasAttribute('style')).toBe(false);
    expect(icon?.hasAttribute('style')).toBe(false);
    expect(icon?.getAttribute('viewBox')).toBe('3 4 16 16');
  });

  it('uses the official mark only on single YouTube videos in a mixed queue', () => {
    const items = sampleItems();
    const video = {
      ...items[1]!,
      playlistId: null,
      queueItemId: '00000000-0000-4000-8000-000000000003',
      isExpanded: false,
    };
    setState('playlist.items', [...items, video]);
    setState('playlist.currentQueueItemId', YT_B);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    updatePlaylistUI();

    const icons = document.querySelectorAll<HTMLImageElement>(
      '#playlist-ui .track-name[data-action="play"] > .track-type-slot > .youtube-track-icon',
    );
    expect([...icons].map((icon) => icon.getAttribute('src'))).toEqual([
      '/icons/youtube/grey-12.svg',
      '/icons/youtube/white-12.svg',
    ]);
    for (const icon of icons) {
      expect(icon.closest('button')?.dataset.queueItemId).toBe(video.queueItemId);
      expect(icon.alt).toBe('YouTube');
      expect(icon.getAttribute('height')).toBe('12');
      expect(icon.draggable).toBe(false);
    }
  });

  it('does not rebuild every row for play/pause activity changes', async () => {
    setState('playlist.items', sampleItems());
    setState('playlist.currentQueueItemId', FILE_A);
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    initPlaylistView();
    await vi.dynamicImportSettled();
    const list = document.getElementById('playlist-ui')!;
    const replaceChildren = vi.spyOn(list, 'replaceChildren');
    const currentLeading = list.querySelector<HTMLElement>('.playlist-current-leading')!;

    expect(currentLeading.classList).toContain('is-current-paused');
    // The state stands in for the source icon; the row keeps its number.
    expect(currentLeading.classList).toContain('track-type-slot');
    expect(currentLeading.closest('.track-name')).not.toBeNull();
    expect(currentLeading.querySelector('.type-icon')).not.toBeNull();
    expect(currentLeading.closest('.track-item')?.querySelector('.track-idx')?.textContent).toBe(
      '1',
    );
    expect(list.querySelector('.track-leading .track-playback-state-icon')).toBeNull();
    expect(currentLeading.querySelector('.track-playing-indicator path')?.getAttribute('d')).toBe(
      'M8 5v14l11-7z',
    );
    expect(
      currentLeading.querySelector('.track-playing-indicator path')?.getAttribute('transform'),
    ).toBe('translate(-1.5 0)');
    // Owner decision 2026-10-31: the pause bars beside the title are drawn
    // wider (and their box larger, in css/style.css).
    expect(currentLeading.querySelector('.track-paused-indicator path')?.getAttribute('d')).toBe(
      'M5.5 19h4.5V5H5.5v14zm8.5-14v14h4.5V5H14z',
    );
    expect(list.querySelectorAll('.playlist-current-leading')).toHaveLength(1);

    setState('playback.activity', 'playing');
    await nextAnimationFrame();
    expect(replaceChildren).not.toHaveBeenCalled();
    expect(currentLeading.classList).toContain('is-current-playing');
    expect(currentLeading.classList).not.toContain('is-current-paused');

    setState('playback.mode', 'youtube');
    await nextAnimationFrame();
    expect(replaceChildren).not.toHaveBeenCalled();

    setState('playback.mode', 'system-audio');
    await nextAnimationFrame();
    expect(replaceChildren).toHaveBeenCalledOnce();
  });

  it('marks a new current track in place, as a full render would draw it', async () => {
    const FILE_C = '00000000-0000-4000-8000-000000000003';
    setState('playlist.items', [
      ...sampleItems(),
      { ...sampleItems()[0]!, queueItemId: FILE_C, name: 'c.mp3', title: 'C' },
    ]);
    setState('youtube.subItemsMap', {
      PL_TEST: { ids: ['video-a', 'video-b', 'video-c'], titles: ['One', 'Two', 'Three'] },
    });
    setState('playlist.currentQueueItemId', FILE_A);
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    initPlaylistView();
    await vi.dynamicImportSettled();
    await nextAnimationFrame();
    const list = document.getElementById('playlist-ui')!;
    // A mark set later stands behind the attributes the full render wrote last.
    const markup = () =>
      list.innerHTML
        .replace(/\s+/gu, ' ')
        .replace(/ (?=")/gu, '')
        .replace(/( aria-disabled="[^"]*")( aria-current="[^"]*")/gu, '$2$1');
    const select = (queueItemId: string, subIndex: number) => {
      setState('playlist.currentQueueItemId', queueItemId);
      setState('youtube.currentSubIndex', subIndex);
    };
    const steps: [string, number][] = [
      [YT_B, 1],
      [YT_B, 2],
      [FILE_C, -1],
    ];
    const replaceChildren = vi.spyOn(list, 'replaceChildren');
    const numbers = () =>
      Array.from(list.querySelectorAll('.track-idx'), (number) => number.firstChild);
    const renderedNumbers = numbers();
    const title = list.querySelector<HTMLElement>(`.track-name[data-queue-item-id="${FILE_C}"]`)!;
    title.focus();
    playlistTitleMarqueeMocks.schedule.mockClear();

    const inPlace: string[] = [];
    for (const [queueItemId, subIndex] of steps) {
      select(queueItemId, subIndex);
      await nextAnimationFrame();
      inPlace.push(markup());
    }
    expect(replaceChildren).not.toHaveBeenCalled();
    // A number written again makes the browser work out its row again.
    expect(renderedNumbers).toHaveLength(3);
    numbers().forEach((number, index) => expect(number).toBe(renderedNumbers[index]));
    expect(document.activeElement).toBe(title);
    expect(title.getAttribute('aria-current')).toBe('true');
    expect(title.querySelector('.playlist-current-leading.is-current-playing')).not.toBeNull();
    // Only the titles whose weight changed are measured again.
    await vi.waitFor(() => expect(playlistTitleMarqueeMocks.schedule).toHaveBeenCalled());
    for (const [titles] of playlistTitleMarqueeMocks.schedule.mock.calls) {
      expect(Array.isArray(titles)).toBe(true);
    }

    title.blur();
    for (const [index, [queueItemId, subIndex]] of steps.entries()) {
      select(queueItemId, subIndex);
      updatePlaylistUI();
      expect(inPlace[index]).toBe(markup());
    }
  });

  it('keeps the rows when only the file behind a track arrives, and renders a new title', async () => {
    const [file, youtube] = sampleItems() as [PlaylistItem, PlaylistItem];
    setState('playlist.items', [file, youtube]);
    setState('youtube.subItemsMap', { PL_TEST: { ids: ['video-a'], titles: ['One'] } });
    initPlaylistView();
    await vi.dynamicImportSettled();
    updatePlaylistUI();
    const list = document.getElementById('playlist-ui')!;
    const replaceChildren = vi.spyOn(list, 'replaceChildren');

    setState('playlist.items', [{ ...file, file: new File(['a'], 'a.mp3') }, youtube]);
    await nextAnimationFrame();
    expect(replaceChildren).not.toHaveBeenCalled();

    setState('playlist.items', [{ ...file, title: 'Renamed' }, youtube]);
    await nextAnimationFrame();
    expect(replaceChildren).toHaveBeenCalledOnce();
    expect(list.querySelector('.track-name-text')?.textContent).toBe('Renamed');

    // A change that needs a full render still gets one beside a track change.
    setState('playlist.currentQueueItemId', FILE_A);
    bus.emit('playlist:refresh-requested');
    await nextAnimationFrame();
    expect(replaceChildren).toHaveBeenCalledTimes(2);
  });

  it('marks the video in use in later batches when it changed while they were due', async () => {
    const ids = Array.from({ length: 600 }, (_, index) => `video-${index}`);
    setState('playlist.items', sampleItems());
    setState('playlist.currentQueueItemId', YT_B);
    setState('youtube.currentSubIndex', 500);
    setState('youtube.subItemsMap', { PL_TEST: { ids, titles: [] } });
    initPlaylistView();
    updatePlaylistUI();
    setState('youtube.currentSubIndex', 550);
    for (let frame = 0; frame < 5; frame += 1) await nextAnimationFrame();
    expect(document.querySelectorAll('.sub-track-item')).toHaveLength(600);
    expect(
      Array.from(
        document.querySelectorAll<HTMLElement>('.sub-track-item.active'),
        (row) => row.dataset.subIndex,
      ),
    ).toEqual(['550']);
  });

  it('mirrors the main play spinner and keeps loading above play/pause state', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<button id="play-btn" class="is-loading" aria-busy="true"></button>',
    );
    setState('playlist.items', sampleItems());
    setState('playlist.currentQueueItemId', FILE_A);
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    initPlaylistView();
    await vi.dynamicImportSettled();

    const list = document.getElementById('playlist-ui')!;
    const replaceChildren = vi.spyOn(list, 'replaceChildren');
    const currentLeading = list.querySelector<HTMLElement>('.playlist-current-leading')!;
    expect(currentLeading.classList).toContain('is-current-loading');
    expect(currentLeading.classList).not.toContain('is-current-paused');
    expect(currentLeading.querySelector('.track-playback-loading-indicator')).not.toBeNull();

    bus.emit('ui:play-loading-state', false);
    expect(currentLeading.classList).not.toContain('is-current-loading');
    expect(currentLeading.classList).toContain('is-current-paused');

    bus.emit('ui:play-loading-state', true);
    setState('playback.activity', 'playing');
    await nextAnimationFrame();
    expect(currentLeading.classList).toContain('is-current-loading');
    expect(currentLeading.classList).not.toContain('is-current-playing');

    bus.emit('ui:play-loading-state', false);
    expect(currentLeading.classList).not.toContain('is-current-loading');
    expect(currentLeading.classList).toContain('is-current-playing');
    expect(replaceChildren).not.toHaveBeenCalled();
  });

  it('uses the shared Material Elastic loader for playlist playback loading', async () => {
    setState('playlist.items', sampleItems());
    setState('playlist.currentQueueItemId', FILE_A);
    setState('playback.mode', 'file');
    initPlaylistView();
    await vi.dynamicImportSettled();

    const spinner = document.querySelector<HTMLElement>(
      '.track-playback-loading-indicator.material-elastic-spinner',
    );
    expect(spinner).not.toBeNull();
    expect(spinner?.classList).toContain('playlist-row-spinner');
    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
    expect(loaderParts(spinner)).toBe(sharedLoaderParts());
    const stylesheet = await readFile('css/style.css', 'utf8');
    const activeRowRules = stylesheet.match(/\.track-item\.active\s*\{([^}]*)\}/)?.[1] ?? '';
    const playbackIconRules =
      stylesheet.match(/\.track-playback-state-icon\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(activeRowRules).toContain('--playlist-indicator-color: var(--primary)');
    expect(playbackIconRules).toContain('color: var(--playlist-indicator-color, currentColor)');
    expect(playbackIconRules).not.toContain('color: var(--primary)');
  });

  it('uses Material Elastic for every remaining indeterminate spinner and keeps the header text-only', async () => {
    const [stylesheet, systemAudioStylesheet, markup] = await Promise.all([
      readFile('css/style.css', 'utf8'),
      readFile('css/playback-actions.css', 'utf8'),
      readFile('index.html', 'utf8'),
    ]);
    const parsed = new DOMParser().parseFromString(markup, 'text/html');

    for (const selector of [
      '#play-btn .play-loading-spinner.material-elastic-spinner',
      '#youtube-sync-loading-overlay .youtube-sync-loading-spinner.material-elastic-spinner',
      '.demo-play-button .demo-loading-spinner.material-elastic-spinner',
      '#btn-system-audio .system-audio-loading-spinner.material-elastic-spinner',
    ]) {
      const spinner = parsed.querySelector(selector);
      expect(spinner, selector).not.toBeNull();
      expect(spinner?.getAttribute('aria-hidden')).toBe('true');
      expect(loaderParts(spinner), selector).toBe(sharedLoaderParts());
    }

    // The arc and its turn are transforms only: material-elastic-spinner.test.ts
    // pins their keyframes to Google's Material circular progress.
    expect(stylesheet).toContain('animation: material-elastic-spin 1.568s linear infinite');
    for (const [part, clock] of [
      ['arc', '5.332s'],
      ['tail', '1.333s'],
      ['head', '1.333s'],
    ] as const) {
      expect(stylesheet).toContain(
        `animation: material-elastic-${part} ${clock} cubic-bezier(0.4, 0, 0.2, 1) infinite both`,
      );
      expect(stylesheet).toContain(`@keyframes material-elastic-${part}`);
    }
    expect(stylesheet).toContain('animation-delay: var(--material-elastic-spin-delay, 0ms)');
    expect(stylesheet).toContain('animation-delay: var(--material-elastic-dash-delay, 0ms)');
    expect(stylesheet).toContain('@keyframes material-elastic-spin');
    expect(stylesheet).not.toContain('@keyframes material-elastic-dash');
    expect(stylesheet).toContain('stroke-linecap: butt');
    expect(stylesheet).toMatch(
      /\.material-elastic-spinner \.material-elastic-turn\s*\{[^}]*animation:\s*material-elastic-spin/s,
    );
    expect(stylesheet).not.toMatch(
      /\.material-elastic-spinner\s*\{[^}]*animation:\s*material-elastic-spin/s,
    );
    expect(stylesheet).toMatch(/\.play-loading-spinner\s*\{[^}]*--material-elastic-size:\s*26px;/);
    // Sharing dims the transport, but its play button, and the loader in it,
    // stays at full strength: its own pale circle says it cannot be used.
    expect(systemAudioStylesheet).not.toMatch(/#play-btn[^{}]*\{[^}]*opacity:/);
    expect(stylesheet).toMatch(
      /\.track-playback-loading-indicator\s*\{[^}]*--material-elastic-size:\s*16px;/,
    );
    // The playlist rings' sizes are pinned by the resolved cascade in
    // 'playlist state icon and upload ring geometry' below.
    expect(stylesheet).toMatch(/\.track-transfer-ring\s*\{[^}]*--material-elastic-size:/);
    expect(parsed.querySelector('#main-header .material-elastic-spinner')).toBeNull();
    expect(
      parsed.querySelector('#header-loading-text .header-loading-text-content'),
    ).not.toBeNull();
    // The playlist ring's parts render only while its row loads.
    expect(stylesheet).toMatch(
      /\.track-playback-loading-indicator > \.material-elastic-turn\s*\{[^}]*display:\s*none;/,
    );
    expect(stylesheet).toMatch(
      /\.playlist-current-leading\.is-current-loading\s+\.track-playback-loading-indicator\s+>\s+\.material-elastic-turn\s*\{[^}]*display:\s*block;/,
    );
    expect(stylesheet).not.toContain('@keyframes yt-spin');
    expect(stylesheet).not.toContain('@keyframes track-playback-spin');
    expect(stylesheet).not.toContain('@keyframes pro-system-audio-spin');
    expect(parsed.querySelector('#header-progress-bg')).not.toBeNull();
    expect(parsed.querySelector('#seek-slider')).not.toBeNull();
  });

  it('shows a loaded file as paused before its first Play, but not while it loads', () => {
    setState('playlist.items', sampleItems());
    setState('playlist.currentQueueItemId', FILE_A);
    initPlaylistView();
    const leading = () => document.querySelector<HTMLElement>('.playlist-current-leading')!;

    setPlaybackLifecycleState(PLAYBACK_STATE.DECODING);
    expect(leading().classList).not.toContain('is-current-paused');

    setPlaybackLifecycleState(PLAYBACK_STATE.READY);
    expect(getState('playback.activity')).toBe('pending');
    expect(leading().classList).toContain('is-current-paused');

    setPlaybackLifecycleState(PLAYBACK_STATE.DOWNLOADING);
    expect(leading().classList).not.toContain('is-current-paused');
  });

  it('patches the current ordinal from YouTube play-state events without rebuilding rows', () => {
    setState('playlist.items', sampleItems());
    setState('playlist.currentQueueItemId', YT_B);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initPlaylistView();
    const list = document.getElementById('playlist-ui')!;
    const replaceChildren = vi.spyOn(list, 'replaceChildren');
    const currentLeading = list.querySelector<HTMLElement>('.playlist-current-leading')!;

    bus.emit('ui:update-play-state', false);
    expect(replaceChildren).not.toHaveBeenCalled();
    expect(currentLeading.classList).toContain('is-current-paused');
    expect(currentLeading.classList).not.toContain('is-current-playing');

    bus.emit('ui:update-play-state', true);
    expect(replaceChildren).not.toHaveBeenCalled();
    expect(currentLeading.classList).toContain('is-current-playing');
    expect(currentLeading.classList).not.toContain('is-current-paused');
  });

  it('replaces the active YouTube sub-index with the shared playback state icons', () => {
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', {
      PL_TEST: { ids: ['video-a', 'video-b'], titles: ['First', 'Loading title'] },
    });
    setState('playlist.currentQueueItemId', YT_B);
    setState('youtube.currentSubIndex', 1);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initPlaylistView();

    const inactive = document.querySelector<HTMLElement>('.sub-track-item[data-sub-index="0"]')!;
    const active = document.querySelector<HTMLElement>('.sub-track-item[data-sub-index="1"]')!;
    const leading = active.querySelector<HTMLElement>('.sub-idx.playlist-current-leading')!;

    expect(inactive.hasAttribute('aria-current')).toBe(false);
    expect(active.getAttribute('aria-current')).toBe('true');
    expect(active.hasAttribute('aria-label')).toBe(false);
    expect(leading.querySelector('.sub-idx-number')?.textContent).toBe('2');
    expect(leading.querySelector('.track-playing-indicator')).not.toBeNull();
    // The sub-row keeps its pause bars; only the row's icons beside the title
    // changed on 2026-10-31.
    expect(leading.querySelector('.track-paused-indicator path')?.getAttribute('d')).toBe(
      'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
    );
    expect(leading.classList).toContain('is-current-playing');

    bus.emit('ui:update-play-state', false);
    expect(leading.classList).toContain('is-current-paused');
    expect(leading.classList).not.toContain('is-current-playing');

    bus.emit('ui:play-loading-state', true);
    expect(leading.classList).toContain('is-current-loading');
    expect(leading.classList).not.toContain('is-current-paused');

    updateSubItemTitlesBulk('PL_TEST', [{ index: 1, title: 'Resolved title' }]);
    expect(active.textContent).toContain('Resolved title');
    expect(active.textContent).toContain('2');
  });

  it('renders each YouTube parent and sub-list inside one atomic queue entry', () => {
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', {
      PL_TEST: { ids: ['video-a', 'video-b'], titles: ['First', 'Second'] },
    });

    updatePlaylistUI();

    const entries = document.querySelectorAll(':scope #playlist-ui > .playlist-entry');
    expect(entries).toHaveLength(2);
    const youtubeEntry = document.querySelector(`[data-queue-item-id="${YT_B}"]`);
    expect(youtubeEntry?.matches('.playlist-entry')).toBe(true);
    // The track list sits alone in the shared downward reveal, open.
    const reveals = youtubeEntry?.querySelectorAll<HTMLElement>(':scope > .sub-playlist-reveal');
    expect(reveals).toHaveLength(1);
    expect(reveals?.[0]?.classList.contains('reveal-panel')).toBe(true);
    expect(reveals?.[0]?.classList.contains('collapsed')).toBe(false);
    expect(reveals?.[0]?.hasAttribute('inert')).toBe(false);
    expect(reveals?.[0]?.children).toHaveLength(1);
    expect(
      youtubeEntry?.querySelectorAll(':scope > .sub-playlist-reveal > ul.sub-playlist'),
    ).toHaveLength(1);
    expect(youtubeEntry?.querySelectorAll('.sub-track-item[data-sub-index]')).toHaveLength(2);
  });

  describe('opening and closing a track list with the settings Advanced motion', () => {
    function revealOf(queueItemId: string): HTMLElement | null {
      return document.querySelector<HTMLElement>(
        `#playlist-ui > .playlist-entry[data-queue-item-id="${queueItemId}"] > .sub-playlist-reveal`,
      );
    }

    function chevronOf(queueItemId: string): HTMLButtonElement {
      return document.querySelector<HTMLButtonElement>(
        `.expand-toggle[data-queue-item-id="${queueItemId}"]`,
      )!;
    }

    function watchClasses(): { records: () => MutationRecord[]; stop: () => void } {
      const seen: MutationRecord[] = [];
      const observer = new MutationObserver((records) => seen.push(...records));
      observer.observe(document.getElementById('playlist-ui')!, {
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
        attributeOldValue: true,
      });
      return {
        records: () => {
          seen.push(...observer.takeRecords());
          return seen;
        },
        stop: () => observer.disconnect(),
      };
    }

    function hasClass(value: string | null, name: string): boolean {
      return (value ?? '').split(/\s+/u).includes(name);
    }

    beforeEach(() => {
      setState('playlist.items', sampleItems());
      setState('youtube.subItemsMap', {
        PL_TEST: { ids: ['video-a', 'video-b', 'video-c'], titles: ['One', 'Two', 'Three'] },
      });
    });

    afterEach(() => {
      // Expansion is view-local and outlives a test; leaving the room clears
      // it, so later tests see each item's own isExpanded again.
      setState('network.appRole', 'idle');
    });

    it('closes an open list in place, so it slides shut instead of vanishing', async () => {
      initPlaylistView();
      await vi.dynamicImportSettled();
      const entry = document.querySelector(`[data-queue-item-id="${YT_B}"].playlist-entry`);
      const chevron = chevronOf(YT_B);
      const reveal = revealOf(YT_B)!;
      expect(chevron.classList.contains('active')).toBe(true);

      chevron.click();

      expect(document.querySelector(`[data-queue-item-id="${YT_B}"].playlist-entry`)).toBe(entry);
      expect(chevronOf(YT_B)).toBe(chevron);
      expect(revealOf(YT_B)).toBe(reveal);
      expect(chevron.getAttribute('aria-expanded')).toBe('false');
      expect(chevron.classList.contains('active')).toBe(false);
      expect(reveal.classList.contains('collapsed')).toBe(true);
      // Its rows leave the tab order and the accessibility tree at once.
      expect(reveal.hasAttribute('inert')).toBe(true);
      expect(reveal.querySelectorAll('.sub-track-item[data-sub-index]')).toHaveLength(3);
    });

    it('reverses a closing list in place when the chevron is pressed again', async () => {
      initPlaylistView();
      await vi.dynamicImportSettled();
      const chevron = chevronOf(YT_B);
      const reveal = revealOf(YT_B)!;
      const populate = vi.fn();
      bus.on('youtube:populate-sub-items', populate);

      chevron.click();
      chevron.click();

      expect(chevronOf(YT_B)).toBe(chevron);
      expect(revealOf(YT_B)).toBe(reveal);
      expect(chevron.getAttribute('aria-expanded')).toBe('true');
      expect(chevron.classList.contains('active')).toBe(true);
      expect(reveal.classList.contains('collapsed')).toBe(false);
      expect(reveal.hasAttribute('inert')).toBe(false);
      // Opening still asks for the playlist's tracks.
      expect(populate).toHaveBeenCalledWith('PL_TEST', YT_B, true);
    });

    it('builds a list that was not there closed, then opens it so it slides open', async () => {
      const items = sampleItems();
      items[1] = { ...items[1]!, isExpanded: false };
      setState('playlist.items', items);
      initPlaylistView();
      await vi.dynamicImportSettled();
      expect(revealOf(YT_B)).toBeNull();
      const watch = watchClasses();
      // Each read of the list's height, and whether the list was in the page
      // and still closed then: that read is what lets it grow from nothing.
      const reads: boolean[] = [];
      const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!;
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
        configurable: true,
        get(this: HTMLElement) {
          if (this.matches('.sub-playlist-reveal')) {
            reads.push(this.isConnected && this.classList.contains('collapsed'));
          }
          return 0;
        },
      });

      try {
        chevronOf(YT_B).click();
      } finally {
        Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
      }
      const records = watch.records();
      watch.stop();
      expect(reads).toEqual([true]);

      const reveal = revealOf(YT_B)!;
      const chevron = chevronOf(YT_B);
      expect(reveal.classList.contains('collapsed')).toBe(false);
      expect(reveal.hasAttribute('inert')).toBe(false);
      expect(chevron.getAttribute('aria-expanded')).toBe('true');
      expect(chevron.classList.contains('active')).toBe(true);
      expect(reveal.querySelectorAll('.sub-track-item[data-sub-index]')).toHaveLength(3);
      // The list went into the page closed and opened there, and the chevron
      // turned there too.
      expect(
        records.filter(
          (record) =>
            record.target === reveal &&
            hasClass(record.oldValue, 'collapsed') &&
            !reveal.classList.contains('collapsed'),
        ),
      ).toHaveLength(1);
      expect(
        records.filter(
          (record) => record.target === chevron && !hasClass(record.oldValue, 'active'),
        ),
      ).toHaveLength(1);
    });

    it('distinguishes waiting, timeout, retry and late tracks when the playlist has no IDs', async () => {
      const items = sampleItems();
      items[1] = { ...items[1]!, isExpanded: false };
      setState('playlist.items', items);
      setState('youtube.subItemsMap', {});
      initPlaylistView();
      await vi.dynamicImportSettled();

      const subList = () => revealOf(YT_B)?.querySelector<HTMLElement>('.sub-playlist');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        chevronOf(YT_B).click();
        expect(subList()?.dataset.renderState).toBe('loading');
        expect(subList()?.textContent).toBe(t('playlist.loading_info'));

        vi.runOnlyPendingTimers();
        await nextAnimationFrame();
        expect(getState('youtube.subItemsMap').PL_TEST).toMatchObject({ ids: [], loadError: true });
        expect(subList()?.dataset.renderState).toBe('error');
        expect(subList()?.textContent).toBe(t('playlist.sub_load_failed'));

        chevronOf(YT_B).click();
        chevronOf(YT_B).click();
        expect(subList()?.dataset.renderState).toBe('loading');
        expect(subList()?.textContent).toBe('불러오는 중...');

        vi.runOnlyPendingTimers();
        await nextAnimationFrame();
        expect(subList()?.dataset.renderState).toBe('error');
        setState('youtube.subItemsMap', {
          PL_TEST: { ids: ['video-a'], titles: ['First'], loadError: true, manifestComplete: true },
        });
        await nextAnimationFrame();
        expect(subList()?.dataset.renderState).toBe('items');
        expect(subList()?.querySelector('.sub-name')?.textContent).toBe('First');
        expect(subList()?.querySelector('.loading, .error')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('loads a failed list again from its message', async () => {
      const items = sampleItems();
      items[1] = { ...items[1]!, isExpanded: false };
      setState('playlist.items', items);
      setState('youtube.subItemsMap', {});
      initPlaylistView();
      await vi.dynamicImportSettled();
      const populate = vi.fn();
      const unsubscribe = bus.on('youtube:populate-sub-items', populate);
      const subList = () => revealOf(YT_B)!.querySelector<HTMLElement>('.sub-playlist')!;
      const retry = () => subList().querySelector<HTMLElement>('[role="button"]')!;
      const fail = async () => {
        setState('youtube.subItemsMap', { PL_TEST: { ids: [], titles: [], loadError: true } });
        await nextAnimationFrame();
      };
      try {
        chevronOf(YT_B).click();
        await fail();
        expect(retry().textContent).toBe(t('playlist.sub_load_failed'));
        expect(retry().tabIndex).toBe(0);

        retry().click();
        await nextAnimationFrame();
        expect(populate).toHaveBeenCalledTimes(2);
        expect(populate).toHaveBeenLastCalledWith('PL_TEST', YT_B, true);
        expect(subList().dataset.renderState).toBe('loading');

        await fail();
        retry().focus();
        retry().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await nextAnimationFrame();
        expect(populate).toHaveBeenCalledTimes(3);
        expect(subList().dataset.renderState).toBe('loading');
        // The keyboard stays in this playlist when the message goes.
        expect(
          document.activeElement?.closest<HTMLElement>('[data-queue-item-id]')?.dataset,
        ).toEqual(expect.objectContaining({ queueItemId: YT_B }));
      } finally {
        unsubscribe();
      }
    });

    it('keeps the play-to-load hint for a partial list with one known video', () => {
      setState('youtube.subItemsMap', { PL_TEST: { ids: ['video-a'], titles: ['First'] } });
      updatePlaylistUI();
      const list = revealOf(YT_B)?.querySelector('.sub-playlist');
      expect(list?.querySelectorAll('[data-sub-index]')).toHaveLength(1);
      expect(list?.querySelector('.loading')?.textContent).toBe(t('playlist.deferred_load_hint'));
    });

    it('shows the play-to-load hint in the new language after a language change', () => {
      setState('youtube.subItemsMap', { PL_TEST: { ids: ['video-a'], titles: ['First'] } });
      updatePlaylistUI();
      const hint = () => revealOf(YT_B)?.querySelector('.loading')?.textContent;
      const korean = t('playlist.deferred_load_hint');
      expect(hint()).toBe(korean);

      setLanguageMode('en');
      updatePlaylistUI();
      expect(t('playlist.deferred_load_hint')).not.toBe(korean);
      expect(hint()).toBe(t('playlist.deferred_load_hint'));
      expect(revealOf(YT_B)?.querySelectorAll('.loading')).toHaveLength(1);
    });

    it('removes the hint in place when the first video turns out to be the entire list', async () => {
      setState('youtube.subItemsMap', { PL_TEST: { ids: ['video-a'], titles: ['First'] } });
      initPlaylistView();
      await vi.dynamicImportSettled();
      const list = revealOf(YT_B)!.querySelector('.sub-playlist')!;
      const row = list.querySelector('[data-sub-index="0"]')!;
      expect(list.querySelector('.loading')?.textContent).toBe(t('playlist.deferred_load_hint'));

      updateSubItemTitlesBulk('PL_TEST', [{ index: 0, title: 'Resolved title' }]);
      expect(list.querySelectorAll('.loading')).toHaveLength(1);
      updateSubItemIds('PL_TEST', ['video-a'], { manifestComplete: true });
      await nextAnimationFrame();

      expect(revealOf(YT_B)?.querySelector('[data-sub-index="0"]')).toBe(row);
      expect(row.querySelector('.sub-name')?.textContent).toBe('Resolved title');
      expect(list.querySelector('.loading')).toBeNull();
    });

    it('opens a list whose tracks land while it opens without rebuilding it a frame later', async () => {
      const items = sampleItems();
      items[1] = { ...items[1]!, isExpanded: false };
      setState('playlist.items', items);
      setState('youtube.subItemsMap', {});
      // Like the YouTube module refilling a saved PRO list's pruned title
      // cache (src/youtube/player.ts): the tracks are written at once.
      bus.on('youtube:populate-sub-items', () => {
        setState('youtube.subItemsMap', {
          PL_TEST: { ids: ['video-a', 'video-b', 'video-c'], titles: ['One', 'Two', 'Three'] },
        });
      });
      initPlaylistView();
      await vi.dynamicImportSettled();

      chevronOf(YT_B).click();
      const reveal = revealOf(YT_B)!;
      expect(reveal.classList.contains('collapsed')).toBe(false);
      expect(reveal.querySelectorAll('.sub-track-item[data-sub-index]')).toHaveLength(3);

      await nextAnimationFrame();
      await nextAnimationFrame();
      // Still the list that is sliding open, not one rebuilt at full height.
      expect(revealOf(YT_B)).toBe(reveal);
      expect(reveal.classList.contains('collapsed')).toBe(false);
      expect(chevronOf(YT_B).classList.contains('active')).toBe(true);
    });

    it('reopens a folded loading list whose tracks land at once without a rebuild a frame later', async () => {
      setState('youtube.subItemsMap', {});
      initPlaylistView();
      await vi.dynamicImportSettled();
      chevronOf(YT_B).click();
      expect(revealOf(YT_B)?.classList.contains('collapsed')).toBe(true);
      bus.on('youtube:populate-sub-items', () => {
        setState('youtube.subItemsMap', {
          PL_TEST: { ids: ['video-a', 'video-b', 'video-c'], titles: ['One', 'Two', 'Three'] },
        });
      });

      chevronOf(YT_B).click();
      const reveal = revealOf(YT_B)!;
      expect(reveal.classList.contains('collapsed')).toBe(false);
      expect(reveal.querySelectorAll('.sub-track-item[data-sub-index]')).toHaveLength(3);

      await nextAnimationFrame();
      await nextAnimationFrame();
      expect(revealOf(YT_B)).toBe(reveal);
      expect(reveal.classList.contains('collapsed')).toBe(false);
    });

    it('hands the touch marquee back to the parent title when the playing list folds', async () => {
      const stylesheet = parseCss(await readFile('css/style.css', 'utf8'));
      const marqueeSelectors: string[] = [];
      stylesheet.walkRules((rule) => {
        const media = rule.parent?.type === 'atrule' ? (rule.parent as AtRule) : null;
        if (!media?.params.includes('max-width: 1279.98px')) return;
        let animates = false;
        rule.walkDecls('animation', (decl) => {
          if (decl.value.includes('marquee-pingpong')) animates = true;
        });
        if (animates) marqueeSelectors.push(...rule.selectors);
      });
      expect(marqueeSelectors).toHaveLength(2);
      const moving = (): Element[] =>
        marqueeSelectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)));

      setState('playlist.currentQueueItemId', YT_B);
      setState('youtube.currentSubIndex', 1);
      setState('playback.mode', 'youtube');
      setState('playback.activity', 'playing');
      initPlaylistView();
      await vi.dynamicImportSettled();
      const entry = document.querySelector<HTMLElement>(
        `#playlist-ui > .playlist-entry[data-queue-item-id="${YT_B}"]`,
      )!;
      expect(entry.querySelector('.playlist-current-leading.is-current-playing')).not.toBeNull();
      // Both titles overflow (src/ui/playlist-title-marquee.ts measures them).
      const parentTitle = entry.querySelector<HTMLElement>(
        ':scope > .track-item .track-name-text',
      )!;
      const subTitle = entry.querySelector<HTMLElement>('.sub-track-item.active .sub-name')!;
      parentTitle.classList.add('is-playlist-title-overflowing');
      subTitle.classList.add('is-playlist-title-overflowing');
      const parentContent = parentTitle.querySelector('.playlist-title-marquee-content')!;
      const subContent = subTitle.querySelector('.playlist-title-marquee-content')!;
      expect(moving()).toEqual([subContent]);

      chevronOf(YT_B).click();

      // The folded list stays in the page until the next render, but its
      // playing row no longer holds the marquee or keeps one running.
      expect(revealOf(YT_B)?.classList.contains('collapsed')).toBe(true);
      expect(entry.contains(subContent)).toBe(true);
      expect(moving()).toEqual([parentContent]);

      chevronOf(YT_B).click();
      expect(moving()).toEqual([subContent]);
    });

    it('drops a closed list on the next render and never replays an open one', async () => {
      initPlaylistView();
      await vi.dynamicImportSettled();
      chevronOf(YT_B).click();
      expect(revealOf(YT_B)?.classList.contains('collapsed')).toBe(true);

      updatePlaylistUI();
      expect(revealOf(YT_B)).toBeNull();
      expect(chevronOf(YT_B).getAttribute('aria-expanded')).toBe('false');

      chevronOf(YT_B).click();
      expect(revealOf(YT_B)?.classList.contains('collapsed')).toBe(false);
      const watch = watchClasses();
      updatePlaylistUI();
      const records = watch.records();
      watch.stop();
      const rebuilt = revealOf(YT_B)!;
      expect(rebuilt.classList.contains('collapsed')).toBe(false);
      expect(rebuilt.hasAttribute('inert')).toBe(false);
      expect(chevronOf(YT_B).classList.contains('active')).toBe(true);
      expect(
        records.filter(
          (record) =>
            record.target instanceof HTMLElement &&
            record.target.matches('.sub-playlist-reveal, .expand-toggle'),
        ),
      ).toEqual([]);
    });

    it('leaves a toggle during a drag to the render after it, as before', async () => {
      initPlaylistView();
      await vi.dynamicImportSettled();
      // The reorder controller loads after the list mounts.
      await vi.dynamicImportSettled();
      const rows = Array.from(document.querySelectorAll<HTMLElement>('.track-item'));
      rows.forEach((row, index) => {
        row.getBoundingClientRect = () =>
          ({
            top: index * 56,
            bottom: index * 56 + 48,
            left: 0,
            right: 300,
            width: 300,
            height: 48,
            x: 0,
            y: index * 56,
            toJSON: () => ({}),
          }) as DOMRect;
      });
      const handle = document.querySelector<HTMLElement>(
        `.playlist-reorder-handle[data-queue-item-id="${FILE_A}"]`,
      )!;
      const dispatch = (type: string, clientY: number): void => {
        const event = new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 20,
          clientY,
        });
        Object.defineProperties(event, {
          pointerId: { value: 1 },
          isPrimary: { value: true },
        });
        handle.dispatchEvent(event);
      };
      dispatch('pointerdown', 20);
      dispatch('pointermove', 100);
      expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();
      const reveal = revealOf(YT_B)!;
      const chevron = chevronOf(YT_B);

      chevron.click();

      // The drag owns the rows: nothing moves under it.
      expect(revealOf(YT_B)).toBe(reveal);
      expect(reveal.classList.contains('collapsed')).toBe(false);
      expect(chevron.getAttribute('aria-expanded')).toBe('true');

      await endDropSettle();
      await nextAnimationFrame();
      expect(revealOf(YT_B)).toBeNull();
      expect(chevronOf(YT_B).getAttribute('aria-expanded')).toBe('false');
    });
  });

  it('leaves a press on the YouTube mark to the title behind it', async () => {
    // On Android a long press on an image opens the browser's image menu,
    // sooner than the playlist's own hold.
    const stylesheet = await readFile('css/style.css', 'utf8');
    expect(stylesheet.match(/\n {2}\.youtube-track-icon \{([^}]*)\}/)?.[1]).toContain(
      'pointer-events: none;',
    );
  });

  it('uses a blue glyph-only hover for playlist disclosure while preserving its state', async () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();

    const expanded = document.querySelector<HTMLButtonElement>(
      `.expand-toggle[data-queue-item-id="${YT_B}"]`,
    )!;
    expect(expanded.getAttribute('aria-expanded')).toBe('true');

    const stylesheet = await readFile('css/style.css', 'utf8');
    const hoverRules =
      stylesheet.match(
        /:where\(html\[data-hover-pointer\]\) \.expand-toggle:hover,\s*:where\(html\[data-hover-pointer\]\) \.device-expand-toggle:hover\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const focusRules =
      stylesheet.match(
        /:where\(html:not\(\[data-keyboard-navigation='off'\]\)\) \.expand-toggle:focus-visible,\s*:where\(html:not\(\[data-keyboard-navigation='off'\]\)\) \.device-expand-toggle:focus-visible\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    expect(hoverRules).toContain('background: transparent');
    expect(hoverRules).toContain('color: var(--primary)');
    expect(focusRules).toContain('color: var(--primary)');
  });

  it('exposes each main track action as a native keyboard button', () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    const play = vi.fn();
    bus.on('playlist:play-track', play);

    const trackAction = document.querySelector<HTMLButtonElement>(
      `.track-name[data-queue-item-id="${FILE_A}"]`,
    );
    expect(trackAction).toBeInstanceOf(HTMLButtonElement);
    expect(trackAction?.type).toBe('button');
    expect(trackAction?.tabIndex).toBe(0);

    trackAction?.click();
    expect(play).toHaveBeenCalledWith(FILE_A, undefined, { explicitPlaybackIntent: true });
  });

  it('renders a huge sub-playlist progressively and patches title-only updates in place', async () => {
    const ids = Array.from(
      { length: 1_000 },
      (_, index) => `video-${String(index).padStart(4, '0')}`,
    );
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', {
      PL_TEST: { ids, titles: [] },
    });
    initPlaylistView();

    const list = document.getElementById('playlist-ui')!;
    const replaceChildren = vi.spyOn(list, 'replaceChildren');
    expect(document.querySelectorAll('.sub-track-item[data-sub-index]')).toHaveLength(240);

    updateSubItemTitlesBulk('PL_TEST', [{ index: 10, title: 'Resolved title' }]);
    updateSubItemTitlesBulk('PL_TEST', [{ index: 900, title: 'Late resolved title' }]);
    expect(
      document.querySelector<HTMLElement>('.sub-track-item[data-sub-index="10"] .sub-name')
        ?.textContent,
    ).toBe('Resolved title');
    expect(replaceChildren).not.toHaveBeenCalled();

    for (let frame = 0; frame < 5; frame += 1) await nextAnimationFrame();
    expect(document.querySelectorAll('.sub-track-item[data-sub-index]')).toHaveLength(1_000);
    expect(
      document.querySelector<HTMLElement>('.sub-track-item[data-sub-index="900"] .sub-name')
        ?.textContent,
    ).toBe('Late resolved title');
    expect(document.querySelector('.sub-playlist')?.hasAttribute('aria-busy')).toBe(false);
  });

  it('takes Tab at one video of an open playlist and moves between them with the arrow keys', () => {
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', {
      PL_TEST: { ids: ['video-a', 'video-b', 'video-c'], titles: ['A', 'B', 'C'] },
    });
    setState('playlist.currentQueueItemId', YT_B);
    setState('youtube.currentSubIndex', 1);
    setState('playback.mode', 'youtube');
    initPlaylistView();
    const rows = () => [...document.querySelectorAll<HTMLElement>('.sub-track-item')];
    const stops = () =>
      rows()
        .filter((row) => row.tabIndex === 0)
        .map((row) => row.dataset.subIndex);
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(stops()).toEqual(['1']);
    // Each video is a button inside its own item of the list.
    const list = document.querySelector('.sub-playlist')!;
    expect(list.getAttribute('role')).toBe('list');
    expect(rows().map((row) => row.getAttribute('role'))).toEqual(Array(3).fill('button'));
    expect(
      rows().every((row) => row.parentElement!.matches('.sub-playlist > li:not([role])')),
    ).toBe(true);

    rows()[1]!.focus();
    expect(press('ArrowDown')).toBe(true);
    expect(document.activeElement).toBe(rows()[2]);
    expect(stops()).toEqual(['2']);
    // Past the end the key is left to the page.
    expect(press('ArrowDown')).toBe(false);
    press('Home');
    expect(document.activeElement).toBe(rows()[0]);

    // The row in use stays the stop through a render; then the playing one is.
    updatePlaylistUI();
    expect(stops()).toEqual(['0']);
    rows()[0]!.blur();
    updatePlaylistUI();
    expect(stops()).toEqual(['1']);
  });

  it.each(['restore', 'focus', 'pointer', 'hidden', 'rerender', 'consecutive', 'reorder'])(
    'owns progressive sub-row focus through %s',
    async (intent) => {
      const ids = Array.from(
        { length: 1_000 },
        (_, index) => `video-${String(index).padStart(4, '0')}`,
      );
      setState('playlist.items', sampleItems());
      setState('youtube.subItemsMap', { PL_TEST: { ids, titles: [] } });
      initPlaylistView();
      for (let frame = 0; frame < 5; frame += 1) await nextAnimationFrame();
      if (intent === 'reorder') {
        const handle = document.querySelector<HTMLElement>('.playlist-reorder-handle')!;
        handle.focus();
        handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(document.querySelector('.playlist-ul, #playlist-ui')!.classList).toContain(
          'is-keyboard-reordering',
        );
        handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      document.querySelector<HTMLElement>('.sub-track-item[data-sub-index="900"]')!.focus();
      // Other videos in the list: its rows are built again, a batch a frame.
      const reloadedIds = ids.map((id) => `new-${id}`);
      setState('youtube.subItemsMap', { PL_TEST: { ids: reloadedIds, titles: [] } });
      updatePlaylistUI();
      expect(document.querySelectorAll('.sub-track-item[data-sub-index]')).toHaveLength(240);
      const otherControl = document.createElement('button');
      document.body.appendChild(otherControl);
      if (intent === 'focus') otherControl.focus();
      if (intent === 'pointer')
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      if (intent === 'hidden') document.getElementById('tab-playlist')!.classList.remove('active');
      if (intent === 'rerender') {
        document.querySelector<HTMLElement>('.sub-track-item[data-sub-index="10"]')!.focus();
        updatePlaylistUI();
      }
      if (intent === 'consecutive') {
        await nextAnimationFrame();
        expect(document.querySelector('.sub-track-item[data-sub-index="900"]')).toBeNull();
        expect(document.activeElement).toBe(document.body);
        updatePlaylistUI();
      }
      for (let frame = 0; frame < 5; frame += 1) await nextAnimationFrame();
      expect(document.querySelectorAll('.sub-track-item[data-sub-index]')).toHaveLength(1_000);
      if (['restore', 'rerender', 'consecutive', 'reorder'].includes(intent)) {
        expect((document.activeElement as HTMLElement).dataset.subIndex).toBe(
          intent === 'rerender' ? '10' : '900',
        );
      } else {
        expect(document.activeElement).toBe(intent === 'focus' ? otherControl : document.body);
      }
    },
  );

  it('keeps the rows of an open track list through a full render', async () => {
    const ids = Array.from(
      { length: 1_000 },
      (_, index) => `video-${String(index).padStart(4, '0')}`,
    );
    setState('playlist.items', sampleItems());
    setState('playlist.currentQueueItemId', YT_B);
    setState('youtube.currentSubIndex', 3);
    setState('youtube.subItemsMap', { PL_TEST: { ids, titles: [] } });
    updatePlaylistUI();
    const rows = () => [...document.querySelectorAll<HTMLElement>('.sub-track-item')];
    for (let frame = 0; frame < 5; frame += 1) await nextAnimationFrame();
    expect(rows()).toHaveLength(1_000);
    const before = rows();

    // At once, not a batch a frame: the list never shrinks under the reader.
    setState('youtube.currentSubIndex', 700);
    setState('youtube.subItemsMap', { PL_TEST: { ids, titles: ['Opening'] } });
    updatePlaylistUI();
    expect(rows()).toHaveLength(1_000);
    expect(rows()[900]).toBe(before[900]);
    expect(rows()[0]!.querySelector('.sub-name')?.textContent).toBe('Opening');
    expect(
      rows().flatMap((row, index) => (row.classList.contains('active') ? [index] : [])),
    ).toEqual([700]);
    expect(document.querySelectorAll('.sub-playlist')).toHaveLength(1);

    // Videos added at the end go on from the last row.
    const longer = [...ids, ...Array.from({ length: 300 }, (_, index) => `more-${index}`)];
    setState('youtube.subItemsMap', { PL_TEST: { ids: longer, titles: [] } });
    updatePlaylistUI();
    expect(rows()[900]).toBe(before[900]);
    for (let frame = 0; frame < 5; frame += 1) await nextAnimationFrame();
    expect(rows().map((row) => row.dataset.videoId)).toEqual(longer);
    expect(document.querySelector('.sub-playlist')?.hasAttribute('aria-busy')).toBe(false);
  });

  it('measures only the newly appended titles in each progressive batch', async () => {
    const frameCallbacks: FrameRequestCallback[] = [];
    let nextFrameId = 1;
    const requestFrame = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        frameCallbacks.push(callback);
        return nextFrameId++;
      });
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    try {
      const ids = Array.from(
        { length: 720 },
        (_, index) => `video-${String(index).padStart(4, '0')}`,
      );
      setState('playlist.items', sampleItems());
      setState('youtube.subItemsMap', {
        PL_TEST: { ids, titles: [] },
      });
      updatePlaylistUI();

      await vi.waitFor(() => expect(playlistTitleMarqueeMocks.schedule).toHaveBeenCalled());
      playlistTitleMarqueeMocks.schedule.mockClear();

      while (
        document.querySelectorAll('.sub-track-item[data-sub-index]').length < 480 &&
        frameCallbacks.length
      ) {
        frameCallbacks.shift()?.(16);
      }
      await vi.waitFor(() => {
        const batches = playlistTitleMarqueeMocks.schedule.mock.calls
          .map(([root]) => root)
          .filter((root): root is HTMLElement[] => Array.isArray(root));
        expect(batches).toHaveLength(1);
        expect(batches[0]).toHaveLength(240);
        expect(batches[0]?.[0]?.closest<HTMLElement>('.sub-track-item')?.dataset.subIndex).toBe(
          '240',
        );
        expect(batches[0]?.at(-1)?.closest<HTMLElement>('.sub-track-item')?.dataset.subIndex).toBe(
          '479',
        );
      });

      playlistTitleMarqueeMocks.schedule.mockClear();
      while (
        document.querySelectorAll('.sub-track-item[data-sub-index]').length < 720 &&
        frameCallbacks.length
      ) {
        frameCallbacks.shift()?.(32);
      }
      await vi.waitFor(() => {
        const batches = playlistTitleMarqueeMocks.schedule.mock.calls
          .map(([root]) => root)
          .filter((root): root is HTMLElement[] => Array.isArray(root));
        expect(batches).toHaveLength(1);
        expect(batches[0]).toHaveLength(240);
        expect(batches[0]?.[0]?.closest<HTMLElement>('.sub-track-item')?.dataset.subIndex).toBe(
          '480',
        );
        expect(batches[0]?.at(-1)?.closest<HTMLElement>('.sub-track-item')?.dataset.subIndex).toBe(
          '719',
        );
      });
    } finally {
      requestFrame.mockRestore();
      cancelFrame.mockRestore();
    }
  });

  it('marks multilingual parent and sub-track titles with detected script fonts', () => {
    const items = sampleItems();
    items[1]!.title = '這麼好的歌';
    setState('playlist.items', items);
    setState('youtube.subItemsMap', {
      PL_TEST: { ids: ['video-a'], titles: ['かなの曲'] },
    });

    updatePlaylistUI();

    expect(
      document.querySelector(`[data-queue-item-id="${YT_B}"] .track-name-text`)?.classList,
    ).toContain('user-text-font-zh-hant');
    expect(document.querySelector('.sub-name')?.classList).toContain('user-text-font-ja');
  });

  it('prefers resolved display titles for files and YouTube entries', () => {
    setState('playlist.items', [
      {
        queueItemId: FILE_A,
        type: 'file',
        name: 'original-file-name.flac',
        title: 'Embedded track title',
        videoId: null,
        playlistId: null,
      },
      {
        queueItemId: YT_B,
        type: 'youtube',
        name: 'abcdefghijk',
        title: 'Resolved YouTube title',
        videoId: 'abcdefghijk',
        playlistId: null,
      },
    ]);

    updatePlaylistUI();

    const labels = [...document.querySelectorAll<HTMLElement>('.track-name-text')].map(
      (element) => element.textContent,
    );
    expect(labels).toEqual(['Embedded track title', 'Resolved YouTube title']);
  });

  it('shows reorder handles only to the host and keeps the same number slot', () => {
    setState('playlist.items', sampleItems());
    updatePlaylistUI();
    expect(document.querySelectorAll('.playlist-reorder-handle')).toHaveLength(2);
    expect(document.querySelectorAll('.playlist-reorder-handle .track-idx')).toHaveLength(2);

    setState('network.hostConn', { open: true, peer: 'host' } as DataConnection);
    updatePlaylistUI();
    expect(document.querySelectorAll('.playlist-reorder-handle')).toHaveLength(0);
    expect(document.querySelectorAll('.track-leading-static .track-idx')).toHaveLength(2);
  });

  it('shows queue editing controls to a PRO media manager', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'coordinator' } as DataConnection);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['queue.mutate'],
    });
    setState('playlist.items', sampleItems());

    updatePlaylistUI();

    expect(document.querySelectorAll('.playlist-reorder-handle')).toHaveLength(2);
    expect(document.querySelectorAll('.btn-playlist-select')).toHaveLength(2);
  });

  it('preserves a PRO deletion task across revision-only context pulses', async () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'coordinator' } as DataConnection);
    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['queue.mutate' as const],
    };
    setState('room.context', context);
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    const list = document.getElementById('playlist-ui')!;
    const replaceChildren = vi.spyOn(list, 'replaceChildren');

    document
      .querySelector<HTMLButtonElement>(`.btn-playlist-select[data-queue-item-id="${FILE_A}"]`)!
      .click();
    setState('room.context', { ...context, snapshotRevision: 2 });
    await nextAnimationFrame();

    expect(replaceChildren).not.toHaveBeenCalled();
    expect(selectionBarVisible()).toBe(true);
    expect(
      document
        .querySelector(`.btn-playlist-select[data-queue-item-id="${FILE_A}"]`)
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('cancels a PRO deletion task on authority loss or room-incarnation replacement', async () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'coordinator' } as DataConnection);
    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['queue.mutate' as const],
    };
    setState('room.context', context);
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();

    document.querySelector<HTMLButtonElement>('.btn-playlist-select')!.click();
    setState('room.context', { ...context, snapshotRevision: 2, capabilities: [] });
    expect(selectionBarVisible()).toBe(false);

    setState('room.context', { ...context, snapshotRevision: 3 });
    await nextAnimationFrame();
    document.querySelector<HTMLButtonElement>('.btn-playlist-select')!.click();
    setState('room.context', { ...context, epoch: 2, snapshotRevision: 4 });
    expect(selectionBarVisible()).toBe(false);

    setState('room.context', { ...context, epoch: 2, snapshotRevision: 5 });
    await nextAnimationFrame();
    document.querySelector<HTMLButtonElement>('.btn-playlist-select')!.click();
    setState('room.context', { ...context, roomId: '000002', snapshotRevision: 1 });

    expect(selectionBarVisible()).toBe(false);
  });

  it('keeps an active PRO reorder mounted through revision-only context pulses', async () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'coordinator' } as DataConnection);
    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['queue.mutate' as const],
    };
    setState('room.context', context);
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    // The reorder controller loads after the list mounts.
    await vi.dynamicImportSettled();

    const rows = Array.from(document.querySelectorAll<HTMLElement>('.track-item'));
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () =>
        ({
          top: index * 56,
          bottom: index * 56 + 48,
          left: 0,
          right: 300,
          width: 300,
          height: 48,
          x: 0,
          y: index * 56,
          toJSON: () => ({}),
        }) as DOMRect;
    });
    const handle = document.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    const dispatch = (type: string, clientY: number): void => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: 20,
        clientY,
      });
      Object.defineProperties(event, {
        pointerId: { value: 1 },
        isPrimary: { value: true },
      });
      handle.dispatchEvent(event);
    };

    dispatch('pointerdown', 20);
    dispatch('pointermove', 100);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();

    setState('room.context', { ...context, snapshotRevision: 2 });
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();

    setState('room.context', { ...context, snapshotRevision: 3, capabilities: [] });
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    await endDropSettle();
  });

  it('restores queue grips when the host account sibling projection arrives', async () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'host' } as DataConnection);
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();

    expect(document.querySelectorAll('.playlist-reorder-handle')).toHaveLength(0);
    expect(document.querySelectorAll('.btn-playlist-select')).toHaveLength(0);

    // OPERATOR_GRANT applies the explicit projection before the compatibility
    // isOperator flag. The scheduled render must converge after both fields.
    setState('network.standardRoomCapabilities', [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES]);
    setState('network.isOperator', true);
    await nextAnimationFrame();
    expect(document.querySelectorAll('.playlist-reorder-handle')).not.toHaveLength(0);
    expect(document.querySelectorAll('.btn-playlist-select')).not.toHaveLength(0);

    setState('network.standardRoomCapabilities', null);
    setState('network.isOperator', false);
    await nextAnimationFrame();
    expect(document.querySelectorAll('.playlist-reorder-handle')).toHaveLength(0);
    expect(document.querySelectorAll('.btn-playlist-select')).toHaveLength(0);
    expect(selectionBarVisible()).toBe(false);
  });

  describe('tracks that this device may not play', () => {
    const titles = () => [
      ...document.querySelectorAll<HTMLElement>(
        '#playlist-ui .track-name[data-action="play"], #playlist-ui .sub-track-item[data-sub-index]',
      ),
    ];
    const states = () => [
      ...new Set(titles().map((title) => `${title.getAttribute('aria-disabled')}:${title.title}`)),
    ];
    const locked = () => [`true:${t('player.playback_control_required_tip')}`];
    const ready = ['false:'];
    const proContext = (capabilities: RoomCapability[], snapshotRevision = 1) => ({
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: null,
      epoch: 1,
      snapshotRevision,
      capabilities,
    });

    beforeEach(() => {
      const items = sampleItems().map((item) => ({ ...item, isExpanded: true }));
      setState('playlist.items', items);
      setState('playlist.currentQueueItemId', FILE_A);
      const ids = Array.from({ length: 180 }, (_, index) => `video-${index}`);
      setState('youtube.subItemsMap', { PL_TEST: { ids, titles: ids } });
    });

    afterEach(() => {
      setState('network.appRole', 'idle');
    });

    it('says so on every title of a Standard participant and keeps the press', async () => {
      const hostConn = { open: true, peer: 'host' } as DataConnection;
      setState('network.appRole', 'guest');
      setState('network.hostConn', hostConn);
      markStandardRoomAuthorityConfirmed(hostConn);
      initPlaylistView();
      await vi.dynamicImportSettled();
      updatePlaylistUI();
      // Later batches of a long YouTube playlist too.
      for (let batch = 0; batch < 5; batch++) await nextAnimationFrame();
      expect(titles()).toHaveLength(182);
      expect(states()).toEqual(locked());
      expect(titles()[0]!.getAttribute('aria-current')).toBe('true');

      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="toast"><span id="toast-msg"></span></div>',
      );
      titles()[0]!.click();
      expect(safeSend).not.toHaveBeenCalled();
      expect(document.getElementById('toast-msg')!.innerText).toBe(
        t('toast.playback_control_required'),
      );

      setState('network.standardRoomCapabilities', ['effects.control', 'playback.control']);
      setState('network.isOperator', true);
      await nextAnimationFrame();
      expect(states()).toEqual(ready);
    });

    it('is absent for the host', async () => {
      initPlaylistView();
      await vi.dynamicImportSettled();
      updatePlaylistUI();
      expect(states()).toEqual(ready);
      expect(document.querySelector('.is-play-unavailable')).toBeNull();
    });

    it('follows a PRO room that changes only the playback permission', async () => {
      setState('room.context', proContext(['queue.mutate', 'playback.control']));
      initPlaylistView();
      await vi.dynamicImportSettled();
      updatePlaylistUI();
      expect(states()).toEqual(ready);

      setState('room.context', proContext(['queue.mutate'], 2));
      expect(states()).toEqual(locked());
      expect(document.querySelector('.is-play-unavailable')).not.toBeNull();

      setState('room.context', proContext(['queue.mutate', 'playback.control'], 3));
      expect(states()).toEqual(ready);
      expect(document.querySelector('.is-play-unavailable')).toBeNull();
    });

    it('names the check while the account of a PRO room is being checked', async () => {
      initPlaylistView();
      await vi.dynamicImportSettled();
      updatePlaylistUI();
      setRoomContext(proContext([]), 'pending');
      expect(states()).toEqual([`true:${t('player.playback_control_checking_tip')}`]);
      setRoomContext(proContext([], 2));
      expect(states()).toEqual(locked());
    });

    it('steps back while tracks are picked, because a press then picks the row', async () => {
      setState('room.context', proContext(['queue.mutate']));
      initPlaylistView();
      await vi.dynamicImportSettled();
      updatePlaylistUI();
      expect(states()).toEqual(locked());

      document.querySelector<HTMLButtonElement>('.btn-playlist-select')!.click();
      expect(states()).toEqual(ready);

      setState('room.context', proContext([], 2));
      expect(states()).toEqual(locked());
    });

    it('keeps the titles readable in Windows forced colours', async () => {
      const root = parseCss(await readFile('css/style.css', 'utf8'));
      const selectors: string[] = [];
      root.walkRules((rule) => {
        const parent = rule.parent as AtRule | undefined;
        if (parent?.params !== '(forced-colors: active)') return;
        rule.walkDecls('color', (decl) => {
          if (decl.value === 'GrayText') selectors.push(rule.selector);
        });
      });
      document.body.innerHTML =
        '<button class="track-name" aria-disabled="true"></button>' +
        '<li class="sub-track-item" role="button" aria-disabled="true"></li>' +
        '<button class="other" aria-disabled="true"></button>';
      const greyed = [...document.body.children].filter((element) =>
        selectors.some((selector) => element.matches(selector)),
      );
      expect(greyed.map((element) => element.className)).toEqual(['other']);
    });
  });

  it('asks the host for the row that a Standard room administrator presses', () => {
    const hostConn = { open: true, peer: 'host' } as DataConnection;
    vi.mocked(safeSend).mockReturnValue(true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['playback.control']);
    setState('playlist.items', sampleItems());
    initPlaylistView();

    document
      .querySelector<HTMLElement>(`.track-item[data-queue-item-id="${FILE_A}"] .track-name`)!
      .click();

    expect(safeSend).toHaveBeenCalledWith(hostConn, {
      type: MSG.REQUEST_TRACK_CHANGE,
      queueItemId: FILE_A,
    });
  });

  it('delegates play, select, expansion, and sub-seek actions by queueItemId', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const items = sampleItems();
      items[1] = { ...items[1], isExpanded: false };
      setState('playlist.items', items);
      setState('youtube.subItemsMap', {
        PL_TEST: { ids: ['video-a'], titles: ['First'] },
      });
      initPlaylistView();
      await vi.dynamicImportSettled();

      const play = vi.fn();
      const remove = vi.fn();
      const populate = vi.fn();
      const subSeek = vi.fn();
      bus.on('playlist:play-track', play);
      bus.on('playlist:remove-tracks', remove);
      bus.on('youtube:populate-sub-items', populate);
      bus.on('youtube:sub-seek', subSeek);

      document
        .querySelector<HTMLElement>(`.track-item[data-queue-item-id="${FILE_A}"] .track-name`)!
        .click();
      expect(play).toHaveBeenCalledWith(FILE_A, undefined, { explicitPlaybackIntent: true });
      // A track row lets its click through to the touch sound's own listener;
      // the three below stop theirs and report the press.
      vi.mocked(playUiTouchSoundForPress).mockClear();

      document
        .querySelector<HTMLElement>(`[data-action="expand"][data-queue-item-id="${YT_B}"]`)!
        .click();
      expect(populate).toHaveBeenCalledWith('PL_TEST', YT_B, true);
      document.querySelector<HTMLElement>('.sub-track-item[data-sub-index="0"]')!.click();
      expect(subSeek).toHaveBeenCalledWith(YT_B, 0);

      const removeButton = document.querySelector<HTMLButtonElement>(
        `[data-action="select"][data-queue-item-id="${FILE_A}"]`,
      )!;
      removeButton.click();
      expect(removeButton.getAttribute('aria-pressed')).toBe('true');
      expect(selectionBarVisible()).toBe(true);
      expect(remove).not.toHaveBeenCalled();
      expect(playUiTouchSoundForPress).toHaveBeenCalledTimes(3);

      document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
      expect(remove).toHaveBeenCalledWith([FILE_A]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts a select minus after each title that enters edit mode for its own row', async () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();

    const row = document.querySelector<HTMLElement>(`.track-item[data-queue-item-id="${FILE_A}"]`)!;
    const check = row.querySelector<HTMLButtonElement>('.btn-playlist-select')!;
    expect(row.lastElementChild).toBe(check);
    expect(row.querySelector('.pro-upload-cancel')).toBeNull();
    expect(row.querySelector('.btn-playlist-remove')).toBeNull();
    expect(check.previousElementSibling?.classList.contains('track-name')).toBe(true);
    expect(
      check.querySelector('svg[aria-hidden="true"] path.playlist-select-minus')?.getAttribute('d'),
    ).toBe('M7 12h10');
    // The language list's angular check mark, shown once the row is selected.
    expect(check.querySelector('path.playlist-select-mark')?.getAttribute('d')).toBe(
      'M4.65 11.95l4.55 4.55L19.35 6.35',
    );
    expect(check.getAttribute('aria-pressed')).toBe('false');
    // One fixed name; outside the mode the hint says what a press starts.
    expect(check.getAttribute('aria-label')).toBe(t('playlist.select_track', { title: 'A' }));
    expect(check.title).toBe(t('playlist.select_mode_hint'));

    check.click();
    expect(check.getAttribute('aria-pressed')).toBe('true');
    expect(check.getAttribute('aria-label')).toBe(t('playlist.select_track', { title: 'A' }));
    expect(check.hasAttribute('title')).toBe(false);
    expect(document.getElementById('playlist-ui')!.classList).toContain('has-removal-selection');
    expect(check.closest('.playlist-entry')!.classList).toContain('is-removal-selected');
    expect(selectionBarVisible()).toBe(true);
  });

  it('marks selected entries so consecutive ones join into one block', async () => {
    const ids = [1, 2, 3, 4, 5].map((n) => `00000000-0000-4000-8000-00000000010${n}`);
    setState(
      'playlist.items',
      ids.map((queueItemId, index) => ({
        queueItemId,
        type: 'file' as const,
        name: `${index + 1}.mp3`,
        title: `Track ${index + 1}`,
        videoId: null,
        playlistId: null,
      })),
    );
    initPlaylistView();
    await vi.dynamicImportSettled();
    for (const index of [0, 1, 3]) clickSelect(ids[index]!);
    const selectedEntries = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>('#playlist-ui > .playlist-entry'),
        (entry) => entry.classList.contains('is-removal-selected'),
      );
    expect(selectedEntries()).toEqual([true, true, false, true, false]);
    // A re-render keeps the marks.
    updatePlaylistUI();
    expect(selectedEntries()).toEqual([true, true, false, true, false]);

    // Rows 1-2 form one block with the pill's top and bottom corners; row 4
    // is its own pill. The 8px gap between joined rows is filled square.
    const stylesheet = await readFile('css/style.css', 'utf8');
    const rule = (selector: string) =>
      stylesheet.match(
        new RegExp(`${selector.replace(/[.+()]/g, '\\$&')}\\s*\\{([^}]*)\\}`),
      )?.[1] ?? '';
    const sel = '.playlist-entry.is-removal-selected';
    expect(rule(`${sel}::before`)).toContain('background: var(--control-active)');
    expect(stylesheet).toContain('--playlist-fill-radius: calc(var(--list-row-height) / 2);');
    const base = rule('.playlist-entry::before');
    expect(base).toContain('--fill-top-radius: var(--playlist-fill-radius)');
    expect(base).toContain('--fill-bottom-radius: var(--playlist-fill-radius)');
    expect(base).toMatch(
      /border-radius: var\(--fill-top-radius\) var\(--fill-top-radius\) var\(--fill-bottom-radius\)\s+var\(--fill-bottom-radius\)/,
    );
    expect(rule(`${sel}:has(+ ${sel})::before`)).toContain('--fill-bottom-radius: 0px');
    expect(rule(`${sel} + ${sel}::before`)).toContain('--fill-top-radius: 0px');
    expect(rule(`${sel} + ${sel}::before`)).toContain('top: -8px');

    // Reshaping is drawn by the morph layer: the rows' own fills change shape
    // in place (only their color fades) and hide while it runs.
    expect(base).toContain('transition: background-color var(--color-change);');
    expect(rule('.playlist-ul.is-fill-morphing > .playlist-entry::before')).toContain('opacity: 0');
    expect(stylesheet).toMatch(
      /\.playlist-fill-morph > \* \{[^}]*border-radius: calc\(var\(--list-row-height\) \/ 2\);/,
    );
  });

  it('folds YouTube playlists in edit mode and keeps each expansion for afterwards', async () => {
    const items = [
      ...sampleItems(),
      {
        queueItemId: '00000000-0000-4000-8000-000000000003',
        type: 'youtube' as const,
        name: 'Closed list',
        title: 'Closed list',
        videoId: 'abcdefghijl',
        playlistId: 'PL_CLOSED',
        isExpanded: false,
      },
    ];
    setState('playlist.items', items);
    setState('youtube.subItemsMap', { PL_TEST: { ids: ['video-a'], titles: ['First'] } });
    initPlaylistView();
    await vi.dynamicImportSettled();
    const list = document.getElementById('playlist-ui')!;
    const expansion = () =>
      Array.from(list.querySelectorAll<HTMLElement>('.expand-toggle'), (toggle) =>
        toggle.getAttribute('aria-expanded'),
      );
    expect(expansion()).toEqual(['true', 'false']);
    expect(list.querySelectorAll('.sub-playlist')).toHaveLength(1);

    clickSelect(FILE_A);
    expect(list.classList).toContain('has-removal-selection');
    const stylesheet = await readFile('css/style.css', 'utf8');
    expect(stylesheet).toMatch(
      /\.playlist-ul\.has-removal-selection \.sub-playlist-reveal,\s*\.playlist-ul\.has-removal-selection \.expand-toggle\s*\{\s*display: none;/,
    );

    document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
    expect(list.classList).not.toContain('has-removal-selection');
    expect(expansion()).toEqual(['true', 'false']);
    expect(list.querySelectorAll('.sub-playlist')).toHaveLength(1);
  });

  it('lets the browser skip far rows without moving the list or clipping the selection', async () => {
    const root = parseCss(await readFile('css/style.css', 'utf8'));
    const declared = (selector: string, prop: string): string[] => {
      const values: string[] = [];
      root.walkRules((rule) => {
        if (rule.selector !== selector) return;
        rule.walkDecls(prop, (declaration) => void values.push(declaration.value));
      });
      return values;
    };
    const selecting =
      '.playlist-ul:is(.has-removal-selection, .has-removal-exit) .track-item:not(:focus-within)';
    expect(declared(selecting, 'content-visibility')).toEqual(['auto']);
    // Safari leaves a skippable row blank in full view once it loses the focus,
    // so no other row may be skipped (e2e/rows-stay-drawn.test.ts).
    const skippable = new Set<string>();
    root.walkDecls('content-visibility', ({ parent }) => {
      if (parent?.type === 'rule') skippable.add((parent as Rule).selector);
    });
    expect([...skippable]).toEqual([selecting]);
    // Outside the mode a far jump (End, Home) would land on rows not drawn yet.
    expect(declared('.track-item', 'content-visibility')).toEqual([]);
    // The row's 44px controls give 8px back above and below: 28px of content.
    expect(declared('.playlist-reorder-handle', 'height')).toEqual(['44px']);
    expect(declared('.playlist-reorder-handle', 'margin')).toEqual(['-8px -10px']);
    expect(declared(selecting, 'contain-intrinsic-block-size')).toEqual(['auto 28px']);
    // The entry paints the fill that joins selected rows across the gap.
    expect(declared('.playlist-entry', 'content-visibility')).toEqual([]);
  });

  it('uses the row check circles as stable multi-selection toggles', async () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();

    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.btn-playlist-select'),
    );
    expect(buttons).toHaveLength(2);
    expect(buttons[0]?.getAttribute('aria-label')).toBe(t('playlist.select_track', { title: 'A' }));

    buttons[0]!.click();
    // The name stays; only the pressed state reports the selection.
    expect(buttons[0]?.getAttribute('aria-label')).toBe(t('playlist.select_track', { title: 'A' }));
    buttons[1]!.click();
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'true']);
    expect(selectionTitle()).toBe(t('playlist.selected_count', { count: 2 }));

    buttons[0]!.click();
    expect(selectionTitle()).toBe(t('playlist.selected_count', { count: 1 }));
    expect(selectionBarVisible()).toBe(true);

    buttons[1]!.click();
    expect(selectionBarVisible()).toBe(false);
    expect(selectionTitle()).toBeNull();
  });

  it('keeps the selection state on rows the list renders again while selecting', async () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    const rowState = () =>
      Array.from(document.querySelectorAll<HTMLElement>('#playlist-ui .track-item'), (row) => {
        const select = row.querySelector<HTMLElement>('.btn-playlist-select')!;
        const title = row.querySelector<HTMLElement>('.track-name')!;
        return {
          name: select.getAttribute('aria-label'),
          hint: select.getAttribute('title'),
          pressed: select.getAttribute('aria-pressed'),
          titlePressed: title.getAttribute('aria-pressed'),
          titleTabIndex: title.getAttribute('tabindex'),
        };
      });
    const names = [
      t('playlist.select_track', { title: 'A' }),
      t('playlist.select_track', { title: 'YouTube list' }),
    ];

    clickSelect(FILE_A);
    // A fresh render while selecting draws the mode's state straight away.
    updatePlaylistUI();
    expect(rowState()).toEqual([
      { name: names[0], hint: null, pressed: 'true', titlePressed: 'true', titleTabIndex: '-1' },
      { name: names[1], hint: null, pressed: 'false', titlePressed: 'false', titleTabIndex: '-1' },
    ]);

    document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
    updatePlaylistUI();
    const hint = t('playlist.select_mode_hint');
    expect(rowState()).toEqual([
      { name: names[0], hint, pressed: 'false', titlePressed: null, titleTabIndex: null },
      { name: names[1], hint, pressed: 'false', titlePressed: null, titleTabIndex: null },
    ]);
  });

  it('keeps a picked title plain in forced colors, where the row block shows the selection', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    // The title's aria-pressed is for screen readers. Forced colors fill
    // pressed buttons with Highlight, which would paint a per-row box over the
    // joined selection block, so that rule leaves the title out without
    // changing its specificity.
    const pressedRules =
      stylesheet.match(
        /:is\(button, \[role='button'\], \[role='switch'\], \[role='tab'\]\)[^{]*\[aria-pressed='true'\][^{]*\{/g,
      ) ?? [];
    expect(pressedRules).toHaveLength(2);
    for (const rule of pressedRules) expect(rule).toContain(':where(:not(.track-name))');
  });

  it('names each minus and its mode hint before the selection controller loads', () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    const select = document.querySelector<HTMLElement>(
      `.btn-playlist-select[data-queue-item-id="${FILE_A}"]`,
    )!;
    expect(select.getAttribute('aria-label')).toBe(t('playlist.select_track', { title: 'A' }));
    expect(select.getAttribute('aria-pressed')).toBe('false');
    expect(select.title).toBe(t('playlist.select_mode_hint'));
  });

  it('announces a minus tapped before the selection controller loads from an empty status cell', async () => {
    // Hold animation frames so a slow import cannot let the replay run first.
    const frames: FrameRequestCallback[] = [];
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    try {
      setLanguageMode('en');
      setState('playlist.items', sampleItems());
      initPlaylistView();
      clickSelect(FILE_A);
      await vi.dynamicImportSettled();
      const status = document.querySelector<HTMLElement>(
        '#tab-playlist .tab-header .playlist-selection-status',
      )!;
      // The status cell reaches the accessibility tree empty; the replayed
      // pick fills it a frame later, so the first count is heard.
      expect(status.textContent).toBe('');
      for (const callback of frames.splice(0)) callback(performance.now());
      expect(status.textContent).toBe('1 selected');
    } finally {
      frame.mockRestore();
    }
  });

  it('keeps an early pick ahead of the next one when both land before the replay', async () => {
    setLanguageMode('en');
    setState('playlist.items', sampleItems());
    initPlaylistView();
    clickSelect(FILE_A);
    await vi.dynamicImportSettled();
    clickSelect(YT_B);
    const pressed = () =>
      [...document.querySelectorAll<HTMLElement>('.btn-playlist-select')].map((button) =>
        button.getAttribute('aria-pressed'),
      );
    expect(pressed()).toEqual(['true', 'true']);
    await nextAnimationFrame();
    expect(pressed()).toEqual(['true', 'true']);
    expect(
      document.querySelector('#tab-playlist .tab-header .playlist-selection-status')?.textContent,
    ).toBe('2 selected');
  });

  it('turns the header into the selected count with one select-all text toggle', async () => {
    setLanguageMode('en');
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    const header = document.querySelector<HTMLElement>('#tab-playlist .tab-header')!;
    const toggle = header.querySelector<HTMLButtonElement>('.playlist-selection-toggle')!;
    const live = header.querySelector<HTMLElement>('.playlist-selection-title')!;
    const status = header.querySelector<HTMLElement>('.playlist-selection-status')!;

    expect(header.classList.contains('is-removal-selecting')).toBe(false);
    expect(toggle.hidden).toBe(true);
    expect(live.hidden).toBe(true);
    // The count is announced by a screen-reader cell that is always there,
    // not by the title that appears with the mode.
    expect(live.hasAttribute('aria-live')).toBe(false);
    expect(status.getAttribute('role')).toBe('status');
    expect(status.hidden).toBe(false);
    expect(status.textContent).toBe('');

    clickSelect(FILE_A);
    expect(header.classList.contains('is-removal-selecting')).toBe(true);
    expect(live.textContent).toBe('1 selected');
    expect(status.textContent).toBe('1 selected');
    expect(toggle.hidden).toBe(false);
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle.textContent).toBe('Select all (2)');
    expect(header.querySelectorAll('.playlist-selection-toggle')).toHaveLength(1);
    // The tab's icon actions stay in the DOM; CSS hides them in this mode.
    expect(header.querySelector('#btn-add-media')).not.toBeNull();

    clickSelect(YT_B);
    expect(live.textContent).toBe('2 selected');
    expect(toggle.textContent).toBe('Deselect all');

    const bar = document.querySelector<HTMLElement>('.playlist-selection-bar')!;
    const deleteButton = bar.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!;
    const cancelButton = bar.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!;
    expect(bar.getAttribute('role')).toBe('group');
    // The group reads as the visible count: "2 selected: Move, Delete, Cancel".
    expect(bar.getAttribute('aria-labelledby')).toBe(live.id);
    expect(bar.hasAttribute('aria-label')).toBe(false);
    // Icon buttons: a trash can and a close mark, named by the shared Delete
    // and Cancel strings. A tooltip that only repeats the name is not shown.
    expect(deleteButton.textContent?.trim()).toBe('');
    expect(deleteButton.getAttribute('aria-label')).toBe('Delete');
    expect(deleteButton.hasAttribute('title')).toBe(false);
    expect(deleteButton.querySelector('svg[aria-hidden="true"] path')).not.toBeNull();
    expect(cancelButton.getAttribute('aria-label')).toBe('Cancel');
    expect(cancelButton.hasAttribute('title')).toBe(false);
    expect(cancelButton.querySelector('svg[aria-hidden="true"] path')).not.toBeNull();
    expect(cancelButton.hidden).toBe(false);
  });

  it('cancels selection with Escape and disables reorder controls only while active', async () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    const removeButton = document.querySelector<HTMLButtonElement>('.btn-playlist-select')!;
    const handles = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.playlist-reorder-handle'),
    );

    removeButton.click();
    expect(document.querySelector('.playlist-selection-bar')?.getAttribute('role')).toBe('group');
    expect(handles.every((handle) => handle.disabled)).toBe(true);
    expect(handles.every((handle) => !handle.hasAttribute('aria-keyshortcuts'))).toBe(true);

    removeButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(removeButton.getAttribute('aria-pressed')).toBe('false');
    expect(selectionBarVisible()).toBe(false);
    expect(handles.every((handle) => !handle.disabled)).toBe(true);
    expect(handles.every((handle) => handle.hasAttribute('aria-keyshortcuts'))).toBe(true);

    removeButton.click();
    document
      .querySelector<HTMLButtonElement>('.playlist-selection-toggle')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(selectionBarVisible()).toBe(false);
  });

  it('selects every live row, then ends deletion mode from Deselect all', async () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    const remove = vi.fn();
    bus.on('playlist:remove-tracks', remove);

    clickSelect(FILE_A);
    const toggle = document.querySelector<HTMLButtonElement>('.playlist-selection-toggle')!;
    expect(toggle.dataset.selectionAction).toBe('select-all');
    expect(toggle.textContent).toBe(`${t('playlist.select_all')} (2)`);
    toggle.click();

    expect(
      Array.from(document.querySelectorAll('.btn-playlist-select')).map((button) =>
        button.getAttribute('aria-pressed'),
      ),
    ).toEqual(['true', 'true']);
    expect(toggle.dataset.selectionAction).toBe('deselect-all');
    expect(toggle.textContent).toBe(t('playlist.deselect_all'));
    expect(selectionTitle()).toBe(t('playlist.selected_count', { count: 2 }));

    toggle.click();
    expect(remove).not.toHaveBeenCalled();
    expect(selectionBarVisible()).toBe(false);
    expect(toggle.hidden).toBe(true);
    expect(
      Array.from(document.querySelectorAll('.btn-playlist-select')).map((button) =>
        button.getAttribute('aria-pressed'),
      ),
    ).toEqual(['false', 'false']);
  });

  it('clears selection and closes the pills from the explicit cancel action', async () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    const remove = vi.fn();
    bus.on('playlist:remove-tracks', remove);

    clickSelect(FILE_A);
    const cancelButton = document.querySelector<HTMLButtonElement>(
      '[data-selection-action="cancel"]',
    )!;
    expect(cancelButton.getAttribute('aria-label')).toBe(t('common.cancel'));
    cancelButton.click();

    expect(remove).not.toHaveBeenCalled();
    expect(selectionBarVisible()).toBe(false);
    expect(
      Array.from(document.querySelectorAll('.btn-playlist-select')).map((button) =>
        button.getAttribute('aria-pressed'),
      ),
    ).toEqual(['false', 'false']);
  });

  it('ends deletion mode on a tap outside the track list but not on its own controls', async () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();

    clickSelect(FILE_A);
    document.querySelector<HTMLButtonElement>('.playlist-selection-toggle')!.click();
    expect(selectionTitle()).toBe(t('playlist.selected_count', { count: 2 }));
    // Rows and the list itself keep the mode.
    document.getElementById('playlist-ui')!.click();
    clickSelect(YT_B);
    expect(selectionTitle()).toBe(t('playlist.selected_count', { count: 1 }));

    document.querySelector<HTMLElement>('#tab-playlist .tab-title[data-i18n]')!.click();
    expect(selectionBarVisible()).toBe(false);

    clickSelect(FILE_A);
    document.querySelector<HTMLElement>('.tab-body')!.click();
    expect(selectionBarVisible()).toBe(false);

    clickSelect(FILE_A);
    document.querySelector<HTMLButtonElement>('.bottom-nav .nav-item')!.click();
    expect(selectionBarVisible()).toBe(false);
  });

  it('keeps one heading for the tab while the title is a playlist switch button', async () => {
    const appDocument = new DOMParser().parseFromString(
      await readFile('index.html', 'utf8'),
      'text/html',
    );
    const header = document.querySelector('#tab-playlist > .tab-header')!;
    header.replaceWith(
      document.importNode(appDocument.querySelector('#tab-playlist > .tab-header')!, true),
    );
    const headings = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>('#tab-playlist > .tab-header [role="heading"]'),
      )
        .filter((heading) => !heading.closest('[hidden], button'))
        .map((heading) => [heading.getAttribute('aria-level'), heading.dataset.i18n]);
    initPlaylistView();
    expect(document.getElementById('btn-playlist-switch')!.hidden).toBe(true);
    expect(headings()).toEqual([['2', 'nav.playlist_compact']]);

    setState('playlist.slots', { activeSlot: 0, slots: [{ count: 1, bytes: null }] });
    expect(document.getElementById('btn-playlist-switch')!.hidden).toBe(false);
    expect(headings()).toEqual([['2', 'nav.playlist_compact']]);

    setState('playlist.slots', null);
    expect(headings()).toEqual([['2', 'nav.playlist_compact']]);
  });

  it.each([false, true])('ends deletion mode on a tab change (desktop: %s)', async (desktop) => {
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((query: string) => ({ matches: desktop && query === '(min-width: 1280px)' })),
    });
    try {
      setState('playlist.items', sampleItems());
      initPlaylistView();
      await vi.dynamicImportSettled();
      clickSelect(FILE_A);
      expect(selectionBarVisible()).toBe(true);

      bus.emit('ui:tab-changed', 'playlist');
      expect(selectionBarVisible()).toBe(true);

      if (!desktop) document.getElementById('tab-playlist')!.classList.remove('active');
      bus.emit('ui:tab-changed', 'chat');
      expect(selectionBarVisible()).toBe(false);
      expect(selectionTitle()).toBeNull();
    } finally {
      if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
      else Reflect.deleteProperty(window, 'matchMedia');
    }
  });

  it('deletes non-contiguous selections at once in playlist order and tells only this device', async () => {
    const third: PlaylistItem = {
      queueItemId: '00000000-0000-4000-8000-000000000003',
      type: 'file',
      name: 'a.mp3',
      title: 'A duplicate',
      videoId: null,
      playlistId: null,
    };
    setState('playlist.items', [...sampleItems(), third]);
    initPlaylistView();
    await vi.dynamicImportSettled();
    const remove = vi.fn((ids: string[]) =>
      setState(
        'playlist.items',
        getState('playlist.items').filter((item) => !ids.includes(item.queueItemId)),
      ),
    );
    const toast = vi.fn();
    bus.on('playlist:remove-tracks', remove);
    bus.on('ui:show-toast', toast);

    clickSelect(FILE_A);
    clickSelect(third.queueItemId);
    document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();

    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith([FILE_A, third.queueItemId]);
    expect(renderedQueueIds()).toEqual([YT_B]);
    expect(selectionTitle()).toBeNull();
    expect(selectionBarVisible()).toBe(false);
    expect(document.querySelector('[data-selection-action="undo"]')).toBeNull();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(t('toast.deleted_tracks', { count: 2 }));
    expect(t('toast.deleted_tracks', { count: 2 })).toBe('트랙 2개를 삭제했어요');
  });

  it('does not report a deletion the host refused', async () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    const remove = vi.fn();
    const toast = vi.fn();
    bus.on('playlist:remove-tracks', remove);
    bus.on('ui:show-toast', toast);

    clickSelect(FILE_A);
    document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();

    expect(remove).toHaveBeenCalledWith([FILE_A]);
    // The host applies removals synchronously, so a refused one stays listed.
    expect(renderedQueueIds()).toEqual([FILE_A, YT_B]);
    updatePlaylistUI();
    expect(toast).not.toHaveBeenCalled();
  });

  function joinProRoomAsMediaManager(): void {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'coordinator' } as DataConnection);
    setState('room.context', {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['queue.mutate' as const],
    });
  }

  it('keeps a remote deletion hidden until the authoritative snapshot drops it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      joinProRoomAsMediaManager();
      const third: PlaylistItem = {
        queueItemId: '00000000-0000-4000-8000-000000000003',
        type: 'file',
        name: 'c.mp3',
        title: 'C',
        videoId: null,
        playlistId: null,
      };
      const items = [...sampleItems(), third];
      setState('playlist.items', items);
      initPlaylistView();
      await vi.dynamicImportSettled();
      const remove = vi.fn();
      const toast = vi.fn();
      bus.on('playlist:remove-tracks', remove);
      bus.on('ui:show-toast', toast);

      clickSelect(FILE_A);
      clickSelect(third.queueItemId);
      document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
      expect(remove).toHaveBeenCalledWith([FILE_A, third.queueItemId]);
      expect(renderedQueueIds()).toEqual([YT_B]);
      // One visible row cannot be reordered, even though three are canonical.
      expect(document.querySelectorAll('.playlist-reorder-handle')).toHaveLength(0);
      // Survivors are numbered as they appear.
      expect(document.querySelector('.track-idx')?.textContent).toBe('1');
      bus.emit('i18n:changed', 'ko');
      updatePlaylistUI();
      expect(renderedQueueIds()).toEqual([YT_B]);
      expect(toast).not.toHaveBeenCalled();

      setState('playlist.items', [items[1]!]);
      updatePlaylistUI();
      expect(renderedQueueIds()).toEqual([YT_B]);
      expect(toast).toHaveBeenCalledTimes(1);
      expect(toast).toHaveBeenCalledWith(t('toast.deleted_tracks', { count: 2 }));
      vi.advanceTimersByTime(10_000);
      expect(toast).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives a rejected or lost remote deletion its rows back without a toast', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      joinProRoomAsMediaManager();
      setState('playlist.items', sampleItems());
      initPlaylistView();
      await vi.dynamicImportSettled();
      const toast = vi.fn();
      bus.on('ui:show-toast', toast);

      clickSelect(FILE_A);
      document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
      expect(renderedQueueIds()).toEqual([YT_B]);
      vi.advanceTimersByTime(9_999);
      expect(renderedQueueIds()).toEqual([YT_B]);
      vi.advanceTimersByTime(1);
      expect(renderedQueueIds()).toEqual([FILE_A, YT_B]);
      expect(toast).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the rows again as soon as the room refuses their deletion', async () => {
    joinProRoomAsMediaManager();
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    clickSelect(FILE_A);
    document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
    expect(renderedQueueIds()).toEqual([YT_B]);
    bus.emit('playlist:removal-refused', [FILE_A]);
    updatePlaylistUI();
    expect(renderedQueueIds()).toEqual([FILE_A, YT_B]);
  });

  it('does not report a remote deletion settled after the room is gone', async () => {
    joinProRoomAsMediaManager();
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    const toast = vi.fn();
    bus.on('ui:show-toast', toast);

    clickSelect(FILE_A);
    document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
    setState('room.context', { ...getState('room.context'), capabilities: [] });
    setState('playlist.items', []);
    updatePlaylistUI();
    expect(toast).not.toHaveBeenCalled();
  });

  it('keeps selection attached to queueItemId across rerenders and prunes lost authority', async () => {
    const items = sampleItems();
    setState('playlist.items', items);
    initPlaylistView();
    await vi.dynamicImportSettled();
    document
      .querySelector<HTMLButtonElement>(`.btn-playlist-select[data-queue-item-id="${FILE_A}"]`)!
      .click();

    setState('playlist.items', [items[1]!, items[0]!]);
    updatePlaylistUI();
    expect(
      document
        .querySelector(`.btn-playlist-select[data-queue-item-id="${FILE_A}"]`)
        ?.getAttribute('aria-pressed'),
    ).toBe('true');

    setState('network.hostConn', { open: true, peer: 'host' } as DataConnection);
    updatePlaylistUI();
    expect(document.querySelectorAll('.btn-playlist-select')).toHaveLength(0);
    expect(selectionBarVisible()).toBe(false);
  });

  it('keeps desktop deletion selection across track advance and prunes only removed rows', async () => {
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({ matches: true })),
    });

    try {
      const items = sampleItems();
      setState('playlist.items', items);
      setState('playlist.currentQueueItemId', FILE_A);
      initPlaylistView();
      await vi.dynamicImportSettled();

      for (const queueItemId of [FILE_A, YT_B]) clickSelect(queueItemId);

      // Sequential playback advances without a tab switch.
      setState('playlist.currentQueueItemId', YT_B);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      expect(selectionTitle()).toBe(t('playlist.selected_count', { count: 2 }));
      expect(
        document
          .querySelector(`.btn-playlist-select[data-queue-item-id="${FILE_A}"]`)
          ?.getAttribute('aria-pressed'),
      ).toBe('true');

      setState('playlist.items', [items[1]!]);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(selectionTitle()).toBe(t('playlist.selected_count', { count: 1 }));
      expect(
        document
          .querySelector(`.btn-playlist-select[data-queue-item-id="${YT_B}"]`)
          ?.getAttribute('aria-pressed'),
      ).toBe('true');
      expect(selectionBarVisible()).toBe(true);

      setState('playlist.items', []);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(selectionBarVisible()).toBe(false);
    } finally {
      if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
      else Reflect.deleteProperty(window, 'matchMedia');
    }
  });

  it('does not recenter an unchanged current track when deletion selection is cancelled', async () => {
    setState('playlist.items', sampleItems());
    setState('playlist.currentQueueItemId', FILE_A);
    initPlaylistView();
    await vi.dynamicImportSettled();
    const scrollTo = configurePlaylistFollowLayout();
    await nextAnimationFrame();
    scrollTo.mockClear();

    document.querySelector<HTMLButtonElement>('.btn-playlist-select')!.click();
    document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
    await Promise.resolve();
    await nextAnimationFrame();

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('resumes one pending desktop follow only after the setup entrance', async () => {
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((query: string) => ({ matches: query === DESKTOP_LAYOUT_QUERY })),
    });

    try {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="setup-overlay" class="active"></div>',
      );
      setState('playlist.items', sampleItems());
      setState('playlist.currentQueueItemId', YT_B);
      initPlaylistView();
      await vi.dynamicImportSettled();
      const scrollTo = configurePlaylistFollowLayout();
      await nextAnimationFrame();
      expect(scrollTo).not.toHaveBeenCalled();

      const scroller = document.querySelector<HTMLElement>('.tab-body')!;
      setState('setup.sessionStarted', true);
      await nextAnimationFrame();
      expect(scrollTo).not.toHaveBeenCalled();

      document.getElementById('setup-overlay')!.classList.remove('active');
      bus.emit('setup:app-entrance');
      await nextAnimationFrame();

      expect(scrollTo).toHaveBeenCalledOnce();
      expect(scrollTo).toHaveBeenCalledWith({ top: 170, behavior: 'smooth' });

      scroller.dispatchEvent(new Event('scrollend'));
      scroller.scrollTop = 0;
      bus.emit('setup:app-entrance');
      setState('playlist.items', [...sampleItems()]);
      await nextAnimationFrame();
      await nextAnimationFrame();

      expect(scrollTo).toHaveBeenCalledOnce();
      expect(scroller.scrollTop).toBe(0);
    } finally {
      if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
      else Reflect.deleteProperty(window, 'matchMedia');
    }
  });

  it('preserves manual scroll while a setup-blocked follow is only pending', async () => {
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((query: string) => ({ matches: query === DESKTOP_LAYOUT_QUERY })),
    });

    try {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="setup-overlay" class="active"></div>',
      );
      setState('playlist.items', sampleItems());
      setState('playlist.currentQueueItemId', YT_B);
      initPlaylistView();
      await vi.dynamicImportSettled();
      const scrollTo = configurePlaylistFollowLayout();
      await nextAnimationFrame();

      const scroller = document.querySelector<HTMLElement>('.tab-body')!;
      scroller.scrollTop = 60;
      setState('playlist.items', [...sampleItems()]);
      await nextAnimationFrame();
      await nextAnimationFrame();

      expect(scrollTo).not.toHaveBeenCalled();
      expect(scroller.scrollTop).toBe(60);
    } finally {
      if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
      else Reflect.deleteProperty(window, 'matchMedia');
    }
  });

  it('resumes a pending active-track follow after deletion selection ends', async () => {
    setState('playlist.items', sampleItems());
    setState('playlist.currentQueueItemId', FILE_A);
    initPlaylistView();
    await vi.dynamicImportSettled();
    configurePlaylistFollowLayout();
    await nextAnimationFrame();

    document.querySelector<HTMLButtonElement>('.btn-playlist-select')!.click();
    setState('playlist.currentQueueItemId', YT_B);
    await nextAnimationFrame();
    const scrollTo = configurePlaylistFollowLayout();

    document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
    await Promise.resolve();
    await nextAnimationFrame();
    await nextAnimationFrame();

    const scroller = document.querySelector<HTMLElement>('.tab-body')!;
    expect(scrollTo).toHaveBeenCalledOnce();
    expect(scrollTo).toHaveBeenCalledWith({ top: 170, behavior: 'smooth' });
    expect(scroller.scrollTop).toBe(170);
  });

  it('keeps deletion survivor focus without starting an unrelated current-track follow', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const items = sampleItems();
      setState('playlist.items', items);
      setState('playlist.currentQueueItemId', FILE_A);
      initPlaylistView();
      await vi.dynamicImportSettled();
      const scrollTo = configurePlaylistFollowLayout();
      await nextAnimationFrame();
      scrollTo.mockClear();
      bus.on('playlist:remove-tracks', () => setState('playlist.items', [items[0]!]));

      clickSelect(YT_B);
      const pill = document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!;
      pill.focus();
      pill.click();
      await Promise.resolve();
      await nextAnimationFrame();
      await Promise.resolve();

      expect(scrollTo).not.toHaveBeenCalled();
      expect((document.activeElement as HTMLElement | null)?.dataset.queueItemId).toBe(FILE_A);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not expose removal or reorder controls while system audio owns playback', () => {
    setState('playlist.items', sampleItems());
    setState('playback.mode', 'system-audio');
    initPlaylistView();

    expect(document.querySelectorAll('.btn-playlist-select')).toHaveLength(0);
    expect(document.querySelectorAll('.playlist-reorder-handle')).toHaveLength(0);
  });

  it('does not restore deletion focus into a playlist that became hidden', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      setState('playlist.items', sampleItems());
      initPlaylistView();
      await vi.dynamicImportSettled();
      clickSelect(FILE_A);
      const deleteButton = document.querySelector<HTMLButtonElement>(
        '[data-selection-action="delete"]',
      )!;
      deleteButton.focus();
      bus.on('playlist:remove-tracks', () => {
        document.getElementById('tab-playlist')?.classList.remove('active');
      });

      deleteButton.click();
      updatePlaylistUI();
      await Promise.resolve();

      expect(document.activeElement?.closest('#tab-playlist')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reveals all host handles when an add batch completes', async () => {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    // The reorder controller loads after the list mounts.
    await vi.dynamicImportSettled();

    bus.emit('playlist:items-added', [YT_B]);

    expect(document.getElementById('playlist-ui')?.classList.contains('show-reorder-hints')).toBe(
      true,
    );
  });

  it('emits a reorder commit with stable IDs and the latest base revision', async () => {
    setState('playlist.items', sampleItems());
    setState('playlist.revision', 7);
    initPlaylistView();
    await vi.dynamicImportSettled();
    // The reorder controller loads after the list mounts.
    await vi.dynamicImportSettled();
    const reorder = vi.fn();
    bus.on('playlist:reorder-track', reorder);

    const rows = Array.from(document.querySelectorAll<HTMLElement>('.track-item'));
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () =>
        ({
          top: index * 56,
          bottom: index * 56 + 48,
          left: 0,
          right: 300,
          width: 300,
          height: 48,
          x: 0,
          y: index * 56,
          toJSON: () => ({}),
        }) as DOMRect;
    });
    const handle = document.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    const dispatch = (type: string, clientY: number) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: 20,
        clientY,
      });
      Object.defineProperties(event, {
        pointerId: { value: 1 },
        isPrimary: { value: true },
      });
      handle.dispatchEvent(event);
    };

    dispatch('pointerdown', 20);
    dispatch('pointermove', 160);
    dispatch('pointerup', 160);

    expect(reorder).toHaveBeenCalledWith(FILE_A, null, 7);
    await endDropSettle();
  });

  it('keeps the committed source handle mounted through its return fade before rendering', async () => {
    const FRAME_MS = 16;
    const DROP_SETTLE_MS = 302;
    const HANDLE_RETURN_WITH_SAFETY_MS = 172;
    vi.useFakeTimers();
    const raf = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) =>
        window.setTimeout(() => callback(performance.now()), FRAME_MS),
      );
    const caf = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation((id) => window.clearTimeout(id));
    let unsubscribe: (() => void) | undefined;

    try {
      const initial = sampleItems();
      const committed: PlaylistItem[] = [initial[1]!, { ...initial[0]!, name: 'committed-a.mp3' }];
      setState('playlist.items', initial);
      setState('playlist.revision', 7);
      initPlaylistView();
      await vi.dynamicImportSettled();
      // The reorder controller loads after the list mounts.
      await vi.dynamicImportSettled();

      const commit = vi.fn(() => setState('playlist.items', committed));
      unsubscribe = bus.on('playlist:reorder-track', commit);

      const list = document.getElementById('playlist-ui')!;
      const sourceSelector = `.playlist-entry[data-queue-item-id="${FILE_A}"]`;
      const sourceEntry = list.querySelector<HTMLElement>(sourceSelector)!;
      const sourceHandle = sourceEntry.querySelector<HTMLElement>('.playlist-reorder-handle')!;
      const sourceNumber = sourceHandle.querySelector<HTMLElement>('.track-idx')!;
      const sourceGrip = sourceHandle.querySelector<SVGElement>('.playlist-reorder-grip')!;
      const sourceName = sourceEntry.querySelector<HTMLElement>('.track-name-text')!;

      Array.from(list.querySelectorAll<HTMLElement>('.track-item')).forEach((row, index) => {
        row.getBoundingClientRect = () =>
          ({
            x: 0,
            y: index * 56,
            top: index * 56,
            bottom: index * 56 + 48,
            left: 0,
            right: 300,
            width: 300,
            height: 48,
            toJSON: () => ({}),
          }) as DOMRect;
      });

      const dispatch = (type: string, clientY: number): void => {
        const event = new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 20,
          clientY,
        });
        Object.defineProperties(event, {
          pointerId: { value: 1 },
          isPrimary: { value: true },
        });
        sourceHandle.dispatchEvent(event);
      };
      const expectOriginalIdentity = (): void => {
        const current = list.querySelector<HTMLElement>(sourceSelector)!;
        expect(sourceEntry.isConnected).toBe(true);
        expect(current).toBe(sourceEntry);
        expect(current.querySelector('.playlist-reorder-handle')).toBe(sourceHandle);
        expect(current.querySelector('.track-idx')).toBe(sourceNumber);
        expect(current.querySelector('.playlist-reorder-grip')).toBe(sourceGrip);
      };

      dispatch('pointerdown', 20);
      dispatch('pointermove', 160);
      dispatch('pointerup', 160);

      expect(commit).toHaveBeenCalledWith(FILE_A, null, 7);
      expect(document.querySelector('.playlist-reorder-settle')).not.toBeNull();
      expect(sourceEntry.classList.contains('is-reorder-source')).toBe(true);
      expectOriginalIdentity();
      expect(sourceName.textContent).toBe('A');

      vi.advanceTimersByTime(FRAME_MS);
      vi.advanceTimersByTime(FRAME_MS);
      expect(sourceEntry.classList.contains('is-reorder-handoff')).toBe(true);

      vi.advanceTimersByTime(DROP_SETTLE_MS);
      expect(document.querySelector('.playlist-reorder-settle')).toBeNull();
      expect(sourceEntry.classList.contains('is-reorder-source')).toBe(false);
      expectOriginalIdentity();

      vi.advanceTimersByTime(FRAME_MS);
      expectOriginalIdentity();

      vi.advanceTimersByTime(HANDLE_RETURN_WITH_SAFETY_MS - FRAME_MS - 1);
      expectOriginalIdentity();
      expect(sourceName.textContent).toBe('A');

      vi.advanceTimersByTime(1);
      expectOriginalIdentity();
      vi.advanceTimersByTime(FRAME_MS - 1);
      expectOriginalIdentity();
      vi.advanceTimersByTime(1);

      const renderedEntry = list.querySelector<HTMLElement>(sourceSelector)!;
      expect(sourceEntry.isConnected).toBe(false);
      expect(renderedEntry).not.toBe(sourceEntry);
      expect(renderedEntry.querySelector('.playlist-reorder-handle')).not.toBe(sourceHandle);
      expect(renderedEntry.querySelector('.track-name-text')?.textContent).toBe('A');
    } finally {
      unsubscribe?.();
      vi.clearAllTimers();
      raf.mockRestore();
      caf.mockRestore();
      vi.useRealTimers();
    }
  });

  it('preserves the actual tab-body scroll position across a non-selection rerender', () => {
    setState('playlist.items', sampleItems());
    updatePlaylistUI();
    const scroller = document.querySelector<HTMLElement>('.tab-body')!;
    scroller.scrollTop = 123;

    updatePlaylistUI();

    expect(scroller.scrollTop).toBe(123);
  });

  describe('the track in view across a render', () => {
    const ROW = 50;
    const id = (index: number) =>
      `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`;
    const file = (index: number): PlaylistItem => ({
      queueItemId: id(index),
      type: 'file',
      name: `${index}.mp3`,
      title: `Track ${index}`,
      videoId: null,
      playlistId: null,
    });
    const files = (...indexes: number[]) => indexes.map(file);
    const scroller = () => document.querySelector<HTMLElement>('.tab-body')!;
    const render = (items: PlaylistItem[]) => {
      setState('playlist.items', items);
      updatePlaylistUI();
    };

    beforeEach(() => {
      // Every track row and video row is 50px tall, one under the other.
      const rows = (root: Element) => [
        ...root.querySelectorAll<HTMLElement>('.track-item, .sub-track-item'),
      ];
      const isRow = (element: HTMLElement) =>
        element.matches('.track-item, .sub-track-item') && element.isConnected;
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return isRow(this) ? ROW : rows(this).length * ROW;
      });
      vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return isRow(this) ? this.closest('.playlist-entry') : this.closest('.tab-body');
      });
      vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        if (isRow(this)) return rows(this.closest('.playlist-entry')!).indexOf(this) * ROW;
        const entries = [...document.querySelectorAll('#playlist-ui > .playlist-entry')];
        return entries
          .slice(0, entries.indexOf(this))
          .reduce((height, entry) => height + rows(entry).length * ROW, 0);
      });
    });

    afterEach(() => vi.restoreAllMocks());

    it('stays where it is when tracks above it are removed or added', () => {
      render(files(1, 2, 3, 4, 5, 6, 7, 8));
      scroller().scrollTop = 4 * ROW + 20;
      render(files(1, 3, 5, 6, 7, 8));
      expect(scroller().scrollTop).toBe(2 * ROW + 20);
      render(files(9, 1, 3, 5, 6, 7, 8));
      expect(scroller().scrollTop).toBe(3 * ROW + 20);
      // Tracks removed below change nothing.
      render(files(9, 1, 3, 5, 6));
      expect(scroller().scrollTop).toBe(3 * ROW + 20);
    });

    it('closes up from below when the track itself is removed', () => {
      render(files(1, 2, 3, 4, 5, 6, 7, 8));
      scroller().scrollTop = 4 * ROW + 20;
      render(files(1, 3, 4, 6, 7, 8));
      expect(scroller().scrollTop).toBe(3 * ROW + 20);
    });

    it('does not follow a track that is moved, nor hold on at the top of the list', () => {
      render(files(1, 2, 3, 4, 5, 6, 7, 8));
      scroller().scrollTop = 4 * ROW + 20;
      render(files(5, 1, 2, 3, 4, 6, 7, 8));
      expect(scroller().scrollTop).toBe(4 * ROW + 20);
      scroller().scrollTop = 0;
      render(files(9, 5, 1, 2, 3, 4, 6, 7, 8));
      expect(scroller().scrollTop).toBe(0);
    });

    it('holds on to a video inside an open track list', () => {
      const ids = Array.from({ length: 12 }, (_, index) => `video-${index}`);
      setState('youtube.subItemsMap', { PL_TEST: { ids, titles: [] } });
      const list = sampleItems()[1]!;
      render([...files(1, 2), list]);
      scroller().scrollTop = 9 * ROW;
      render([...files(2), list]);
      expect(scroller().scrollTop).toBe(8 * ROW);
    });
  });

  it('acts once while Enter is held on a row or one of its videos', () => {
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', { PL_TEST: { ids: ['v0', 'v1'], titles: [] } });
    initPlaylistView();
    const seek = vi.fn();
    bus.on('youtube:sub-seek', seek);
    const keydown = (target: Element, key: string, repeat: boolean) => {
      const event = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    };
    const video = document.querySelector('.sub-track-item[data-sub-index="1"]')!;
    const title = document.querySelector('.track-name')!;
    expect(keydown(video, ' ', true).defaultPrevented).toBe(true);
    expect(keydown(video, 'Enter', true).defaultPrevented).toBe(true);
    // A button clicks again on every repeat unless the repeat is stopped.
    expect(keydown(title, 'Enter', true).defaultPrevented).toBe(true);
    expect(keydown(title, 'Enter', false).defaultPrevented).toBe(false);
    expect(seek).not.toHaveBeenCalled();
    keydown(video, ' ', false);
    expect(seek).toHaveBeenCalledOnce();
  });

  it('picks a row pressed with Shift, Ctrl or Command and plays nothing', async () => {
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', { PL_TEST: { ids: ['v0', 'v1'], titles: [] } });
    initPlaylistView();
    await vi.dynamicImportSettled();
    await vi.dynamicImportSettled();
    const play = vi.fn();
    bus.on('playlist:play-track', play);
    const press = (selector: string, init: MouseEventInit) =>
      document
        .querySelector(selector)!
        .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
    const pressed = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>('.btn-playlist-select[aria-pressed="true"]'),
        (button) => button.dataset.queueItemId,
      );
    const title = (queueItemId: string) =>
      `.track-item[data-queue-item-id="${queueItemId}"] .track-name`;

    press('.sub-track-item[data-sub-index="1"]', { ctrlKey: true });
    expect(pressed()).toEqual([]);
    press(title(FILE_A), { shiftKey: true });
    expect(pressed()).toEqual([FILE_A]);
    press(title(YT_B), { shiftKey: true });
    expect(pressed()).toEqual([FILE_A, YT_B]);
    press(title(YT_B), { ctrlKey: true });
    expect(pressed()).toEqual([FILE_A]);
    press(title(FILE_A), { metaKey: true });
    expect(pressed()).toEqual([]);
    expect(play).not.toHaveBeenCalled();
    press(title(FILE_A), {});
    expect(play).toHaveBeenCalledOnce();
  });
});

describe('playlist interaction gate (RO-27)', () => {
  const FILE_B = '00000000-0000-4000-8000-0000000000b2';
  const FILE_C = '00000000-0000-4000-8000-0000000000c3';
  const FRAME_MS = 16;
  // A drop settles for 302 ms and its grip fades back for 172 ms; the render
  // that follows waits one more frame.
  const DROP_SETTLE_MS = 302 + 172 + FRAME_MS * 4;
  const LONG_PRESS_MS = 700;
  let restoreFrames: () => void = () => {};

  function threeFiles(): PlaylistItem[] {
    return [FILE_A, FILE_B, FILE_C].map((queueItemId, index) => ({
      queueItemId,
      type: 'file' as const,
      name: `${'abc'[index]}.mp3`,
      title: 'ABC'[index]!,
      videoId: null,
      playlistId: null,
    }));
  }

  function rowRect(top: number): DOMRect {
    return {
      x: 0,
      y: top,
      top,
      bottom: top + 48,
      left: 0,
      right: 300,
      width: 300,
      height: 48,
      toJSON: () => ({}),
    } as DOMRect;
  }

  /** Rows sit 56px apart from the top of the viewport, in rendered order. */
  function layoutRows(): void {
    document.querySelectorAll<HTMLElement>('#playlist-ui .track-item').forEach((row, index) => {
      row.getBoundingClientRect = () => rowRect(index * 56);
    });
  }

  async function mount(items: PlaylistItem[] = threeFiles()): Promise<HTMLElement> {
    setState('playlist.items', items);
    initPlaylistView();
    await vi.dynamicImportSettled();
    // The reorder and removal controllers load after the list mounts.
    await vi.dynamicImportSettled();
    layoutRows();
    return document.getElementById('playlist-ui')!;
  }

  function pointer(target: Element, type: string, clientY: number): void {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: 20,
      clientY,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      isPrimary: { value: true },
      pointerType: { value: 'mouse' },
    });
    target.dispatchEvent(event);
  }

  /** Hold a row's title still for the long press; returns the held element. */
  function longPress(queueItemId: string, clientY: number): HTMLElement {
    const title = document.querySelector<HTMLElement>(
      `.track-item[data-queue-item-id="${queueItemId}"] .track-name`,
    )!;
    pointer(title, 'pointerdown', clientY);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    return title;
  }

  function pressedIds(): string[] {
    return Array.from(
      document.querySelectorAll<HTMLElement>('.btn-playlist-select[aria-pressed="true"]'),
      (button) => button.dataset.queueItemId ?? '',
    );
  }

  function liftedRow(): Element | null {
    return document.querySelector('.playlist-reorder-ghost');
  }

  function joinStandardRoomAsOperator(): void {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'host' } as DataConnection);
    setState('network.standardRoomCapabilities', [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES]);
    setState('network.isOperator', true);
  }

  function joinProRoomWithQueueEdit(): void {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'coordinator' } as DataConnection);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['queue.mutate'],
    });
  }

  /**
   * How each queue editor's own playlist answers a reorder and a deletion
   * before any reply: the Standard host commits both at once, a PRO member
   * shows its reorder through the optimistic overlay and waits for the
   * deletion, a Standard guest only sends requests.
   */
  const QUEUE_EDITORS = [
    {
      role: 'Standard host',
      join: () => {},
      reorderAppliesAtOnce: true,
      removalAppliesAtOnce: true,
    },
    {
      role: 'Standard guest with ADMIN',
      join: joinStandardRoomAsOperator,
      reorderAppliesAtOnce: false,
      removalAppliesAtOnce: false,
    },
    {
      role: 'PRO media manager',
      join: joinProRoomWithQueueEdit,
      reorderAppliesAtOnce: true,
      removalAppliesAtOnce: false,
    },
  ] as const;

  type QueueEditor = (typeof QUEUE_EDITORS)[number];

  /**
   * In edit mode with C selected, hold A, drop it before C and tap Delete
   * 100 ms into the drop settle.
   */
  async function deleteDuringDropSettle(editor: QueueEditor): Promise<void> {
    editor.join();
    const items = threeFiles();
    await mount(items);
    if (editor.reorderAppliesAtOnce) {
      bus.on('playlist:reorder-track', () =>
        setState('playlist.items', [items[1]!, items[0]!, items[2]!]),
      );
    }
    if (editor.removalAppliesAtOnce) {
      bus.on('playlist:remove-tracks', (ids: string[]) =>
        setState(
          'playlist.items',
          getState('playlist.items').filter((item) => !ids.includes(item.queueItemId)),
        ),
      );
    }
    clickSelect(FILE_C);
    const lifted = longPress(FILE_A, 20);
    pointer(lifted, 'pointermove', 80);
    pointer(lifted, 'pointerup', 80);
    vi.advanceTimersByTime(100);
    expect(document.querySelector('.playlist-reorder-settle')).not.toBeNull();
    expect(renderedQueueIds()).toEqual([FILE_B, FILE_A, FILE_C]);

    document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    const raf = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) =>
        window.setTimeout(() => callback(performance.now()), FRAME_MS),
      );
    const caf = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation((id) => window.clearTimeout(id));
    restoreFrames = () => {
      raf.mockRestore();
      caf.mockRestore();
    };
  });

  afterEach(() => {
    // Let every drop settle end: the view module keeps its controllers, and a
    // settle whose timer was cleared would defer renders in later tests.
    vi.advanceTimersByTime(DROP_SETTLE_MS);
    vi.clearAllTimers();
    restoreFrames();
    vi.useRealTimers();
  });

  it('starts selection from a hold outside edit mode and lifts the held row inside it', async () => {
    await mount();
    const reorder = vi.fn();
    bus.on('playlist:reorder-track', reorder);

    const held = longPress(FILE_A, 20);
    pointer(held, 'pointerup', 20);
    expect(pressedIds()).toEqual([FILE_A]);
    expect(selectionBarVisible()).toBe(true);
    expect(liftedRow()).toBeNull();

    const lifted = longPress(FILE_C, 132);
    expect(liftedRow()).not.toBeNull();
    pointer(lifted, 'pointermove', 10);
    pointer(lifted, 'pointerup', 10);
    expect(reorder).toHaveBeenCalledWith(FILE_C, FILE_A, 0);
    expect(pressedIds()).toEqual([FILE_A]);
  });

  it('goes on with a mouse hold when the list renders under it', async () => {
    await mount();
    const title = document.querySelector<HTMLElement>(
      `.track-item[data-queue-item-id="${FILE_B}"] .track-name`,
    )!;
    pointer(title, 'pointerdown', 76);
    vi.advanceTimersByTime(LONG_PRESS_MS / 2);
    updatePlaylistUI();
    layoutRows();
    expect(title.isConnected).toBe(false);
    vi.advanceTimersByTime(LONG_PRESS_MS / 2);
    expect(pressedIds()).toEqual([FILE_B]);
  });

  it('defers renders while an edit-mode drag runs instead of dropping it', async () => {
    const list = await mount();
    const reorder = vi.fn();
    bus.on('playlist:reorder-track', reorder);
    clickSelect(FILE_A);
    const replaceChildren = vi.spyOn(list, 'replaceChildren');

    const lifted = longPress(FILE_C, 132);
    setState('playlist.currentQueueItemId', FILE_B);
    bus.emit('playlist:refresh-requested');
    vi.advanceTimersByTime(FRAME_MS * 3);
    expect(replaceChildren).not.toHaveBeenCalled();
    expect(liftedRow()).not.toBeNull();

    pointer(lifted, 'pointermove', 10);
    pointer(lifted, 'pointerup', 10);
    expect(reorder).toHaveBeenCalledWith(FILE_C, FILE_A, 0);
    expect(replaceChildren).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DROP_SETTLE_MS);
    expect(replaceChildren).toHaveBeenCalledTimes(1);
    expect(pressedIds()).toEqual([FILE_A]);
  });

  it('renders a playlist change that arrives during a drop settle once, when it ends', async () => {
    const list = await mount();
    const items = threeFiles();
    bus.on('playlist:reorder-track', () =>
      setState('playlist.items', [items[1]!, items[0]!, items[2]!]),
    );
    const replaceChildren = vi.spyOn(list, 'replaceChildren');

    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    pointer(handle, 'pointerdown', 20);
    pointer(handle, 'pointermove', 80);
    pointer(handle, 'pointerup', 80);
    setState('playlist.items', [{ ...items[1]!, title: 'B renamed' }, items[0]!, items[2]!]);
    vi.advanceTimersByTime(FRAME_MS * 3);
    expect(replaceChildren).not.toHaveBeenCalled();

    vi.advanceTimersByTime(DROP_SETTLE_MS);
    expect(replaceChildren).toHaveBeenCalledTimes(1);
    expect(renderedQueueIds()).toEqual([FILE_B, FILE_A, FILE_C]);
    expect(list.querySelector('.track-name-text')?.textContent).toBe('B renamed');
  });

  it.each([
    ['operator revocation', () => setState('network.isOperator', false)],
    ['capability revocation', () => setState('network.standardRoomCapabilities', [])],
    [
      'host connection replacement',
      () => setState('network.hostConn', { open: true, peer: 'host-2' } as DataConnection),
    ],
    ['session end', () => setState('network.appRole', 'idle')],
    // Owner decision O5 (2026-10-23).
    ['a switch to system audio', () => setState('playback.mode', 'system-audio')],
  ])('cancels the drag and the selection together on %s', async (_trigger, trigger) => {
    joinStandardRoomAsOperator();
    await mount();
    const reorder = vi.fn();
    bus.on('playlist:reorder-track', reorder);
    clickSelect(FILE_A);
    const lifted = longPress(FILE_C, 132);
    pointer(lifted, 'pointermove', 10);
    expect(liftedRow()).not.toBeNull();

    trigger();

    expect(liftedRow()).toBeNull();
    expect(selectionBarVisible()).toBe(false);
    pointer(lifted, 'pointerup', 10);
    expect(reorder).not.toHaveBeenCalled();
  });

  describe('a move that an administrator asks the Standard host for', () => {
    const REQUESTS = [1, 2].map((n) => `70000000-0000-4000-8000-00000000000${n}`);
    const dropped = [FILE_B, FILE_C, FILE_A];
    let conn: DataConnection;
    let shown: string[][];

    /** Drop the first row at the end, and note every order the list shows. */
    async function dropFirstRowAtEnd(): Promise<void> {
      joinStandardRoomAsOperator();
      conn = { open: true, peer: 'host', send: vi.fn() } as unknown as DataConnection;
      setState('network.hostConn', conn);
      initStandardQueueMutationAuthority();
      const list = await mount();
      let sent = 0;
      bus.on('playlist:reorder-track', (queueItemId, beforeQueueItemId, baseRevision) => {
        sendStandardQueueMutationRequest({
          type: MSG.REQUEST_PLAYLIST_REORDER,
          requestId: REQUESTS[sent++]!,
          baseRevision,
          queueItemId,
          beforeQueueItemId,
        });
      });
      move(FILE_A, 20, 160);
      shown = [];
      const render = list.replaceChildren.bind(list);
      vi.spyOn(list, 'replaceChildren').mockImplementation((...nodes) => {
        render(...nodes);
        queueMicrotask(() => shown.push(renderedQueueIds()));
      });
      vi.advanceTimersByTime(DROP_SETTLE_MS);
      await Promise.resolve();
      expect(renderedQueueIds()).toEqual(dropped);
      expect(getState('playlist.items').map((item) => item.queueItemId)).not.toEqual(dropped);
    }

    function move(queueItemId: string, from: number, to: number): void {
      const handle = document.querySelector<HTMLElement>(
        `.track-item[data-queue-item-id="${queueItemId}"] .playlist-reorder-handle`,
      )!;
      pointer(handle, 'pointerdown', from);
      pointer(handle, 'pointermove', to);
      pointer(handle, 'pointerup', to);
    }

    const hostApplies = (order: string[], revision: number) => {
      const byId = new Map(getState('playlist.items').map((item) => [item.queueItemId, item]));
      setState(
        'playlist.items',
        order.map((queueItemId) => byId.get(queueItemId)!),
      );
      setState('playlist.revision', revision);
    };

    const answer = async (
      requestId: string,
      phase: 'accepted' | 'settled',
      outcome: 'applied' | 'rejected' | null,
    ) => {
      await handleData(
        {
          type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
          requestId,
          phase,
          outcome,
          revision: 1,
          code: outcome === 'rejected' ? 'invalid-target' : null,
        },
        conn,
      );
      vi.advanceTimersByTime(FRAME_MS * 4);
    };

    it('shows the dropped order until the host has it', async () => {
      await dropFirstRowAtEnd();
      await answer(REQUESTS[0]!, 'accepted', null);
      hostApplies(dropped, 1);
      await answer(REQUESTS[0]!, 'settled', 'applied');
      expect(renderedQueueIds()).toEqual(dropped);
      expect(shown.every((order) => order.join() === dropped.join())).toBe(true);
    });

    it('keeps a second move over the host order of the first one', async () => {
      await dropFirstRowAtEnd();
      layoutRows();
      move(FILE_B, 20, 160);
      vi.advanceTimersByTime(DROP_SETTLE_MS);
      const both = [FILE_C, FILE_A, FILE_B];
      expect(renderedQueueIds()).toEqual(both);
      hostApplies(dropped, 1);
      await answer(REQUESTS[0]!, 'settled', 'applied');
      expect(renderedQueueIds()).toEqual(both);
    });

    it('puts a change of the host under the move', async () => {
      await dropFirstRowAtEnd();
      hostApplies([FILE_A, FILE_C, FILE_B], 1);
      vi.advanceTimersByTime(FRAME_MS * 4);
      expect(renderedQueueIds()).toEqual([FILE_C, FILE_B, FILE_A]);
    });

    it.each([
      ['refuses it', () => answer(REQUESTS[0]!, 'settled', 'rejected')],
      [
        'does not answer in time',
        () =>
          void vi.advanceTimersByTime(
            standardQueueMutationTimingForTests.acceptTimeoutMs + FRAME_MS * 4,
          ),
      ],
      [
        'is reached over a new connection',
        () => {
          setState('network.hostConn', { open: true, peer: 'host-2' } as DataConnection);
          vi.advanceTimersByTime(FRAME_MS * 4);
        },
      ],
      [
        'takes the rights away',
        () => {
          setState('network.isOperator', false);
          vi.advanceTimersByTime(FRAME_MS * 4);
        },
      ],
    ])('returns to the order of the host when the host %s', async (_name, end) => {
      await dropFirstRowAtEnd();
      await end();
      expect(renderedQueueIds()).toEqual([FILE_A, FILE_B, FILE_C]);
    });
  });

  it('cancels a handle drag outside edit mode on a switch to system audio', async () => {
    const list = await mount();
    const reorder = vi.fn();
    bus.on('playlist:reorder-track', reorder);
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    pointer(handle, 'pointerdown', 20);
    pointer(handle, 'pointermove', 80);

    setState('playback.mode', 'system-audio');

    expect(liftedRow()).toBeNull();
    pointer(handle, 'pointerup', 80);
    expect(reorder).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DROP_SETTLE_MS);
    // System audio owns playback: the list renders without edit controls.
    expect(renderedQueueIds()).toEqual([FILE_A, FILE_B, FILE_C]);
    expect(list.querySelectorAll('.playlist-reorder-handle')).toHaveLength(0);
  });

  it.each([
    [
      'a handle drag outside edit mode',
      (list: HTMLElement): Element => {
        const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
        pointer(handle, 'pointerdown', 20);
        return handle;
      },
    ],
    [
      'an edit-mode long-press drag',
      (): Element => {
        clickSelect(FILE_B);
        return longPress(FILE_A, 20);
      },
    ],
  ])('cancels %s when the playlist changes under it', async (_drag, startDrag) => {
    const list = await mount();
    const reorder = vi.fn();
    bus.on('playlist:reorder-track', reorder);
    const held = startDrag(list);
    pointer(held, 'pointermove', 80);
    expect(liftedRow()).not.toBeNull();

    const items = threeFiles();
    setState('playlist.items', [items[0]!, { ...items[1]!, title: 'B renamed' }, items[2]!]);

    expect(liftedRow()).toBeNull();
    pointer(held, 'pointerup', 80);
    expect(reorder).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DROP_SETTLE_MS);
    expect(renderedQueueIds()).toEqual([FILE_A, FILE_B, FILE_C]);
    expect(list.querySelectorAll('.track-name-text')[1]?.textContent).toBe('B renamed');
  });

  it('keeps the number column for picking in edit mode: its handle starts no drag', async () => {
    const list = await mount();
    const reorder = vi.fn();
    bus.on('playlist:reorder-track', reorder);
    clickSelect(FILE_A);
    const handle = list.querySelector<HTMLElement>(
      `.playlist-entry[data-queue-item-id="${FILE_C}"] .playlist-reorder-handle`,
    )!;

    pointer(handle, 'pointerdown', 132);
    pointer(handle, 'pointermove', 10);
    expect(liftedRow()).toBeNull();
    pointer(handle, 'pointerup', 10);
    expect(reorder).not.toHaveBeenCalled();
    expect(pressedIds()).toEqual([FILE_A]);
  });

  it('picks a row from a title tap in edit mode instead of playing it', async () => {
    await mount();
    const play = vi.fn();
    bus.on('playlist:play-track', play);
    clickSelect(FILE_A);

    document
      .querySelector<HTMLElement>(`.track-item[data-queue-item-id="${FILE_B}"] .track-name`)!
      .click();

    expect(pressedIds()).toEqual([FILE_A, FILE_B]);
    expect(play).not.toHaveBeenCalled();
  });

  describe('active-track follow', () => {
    /** Row tops by queue item, so rows a render replaces keep their place. */
    const ROW_TOPS = new Map([
      [FILE_A, 0],
      [FILE_B, 56],
      [FILE_C, 112],
    ]);
    // FILE_C's centre (112 + 24) minus half the 100px pane.
    const FILE_C_FOLLOW_TOP = 86;
    let scrollTo: ReturnType<typeof vi.fn>;
    let restoreRects: () => void = () => {};

    function followScrolls(): unknown[][] {
      return scrollTo.mock.calls.filter(
        ([options]) => (options as ScrollToOptions).behavior === 'smooth',
      );
    }

    beforeEach(() => {
      const scroller = document.querySelector<HTMLElement>('.tab-body')!;
      Object.defineProperties(scroller, {
        clientHeight: { configurable: true, value: 100 },
        scrollHeight: { configurable: true, value: 300 },
      });
      const elementRect = Element.prototype.getBoundingClientRect;
      const rects = vi
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: Element) {
          if (this === scroller) return { ...rowRect(0), bottom: 100, height: 100 } as DOMRect;
          const row = this instanceof HTMLElement && this.classList.contains('track-item');
          const id = row ? (this as HTMLElement).dataset.queueItemId : undefined;
          const top = id === undefined ? undefined : ROW_TOPS.get(id);
          return top === undefined ? elementRect.call(this) : rowRect(top - scroller.scrollTop);
        });
      restoreRects = () => rects.mockRestore();
      scrollTo = vi.fn((options: ScrollToOptions) => {
        scroller.scrollTop = Number(options.top ?? 0);
      });
      Object.defineProperty(scroller, 'scrollTo', { configurable: true, value: scrollTo });
    });

    afterEach(() => restoreRects());

    it('stays blocked while the selection bar and its room leave and resumes once they are gone', async () => {
      /** Matches the removal's in-place exit of the pills. */
      const BAR_EXIT_MS = 220;
      // The pills fade out in place only where the browser animates; their
      // room under the last track goes with them.
      const animate = HTMLElement.prototype.animate;
      HTMLElement.prototype.animate = vi.fn(
        () => ({ cancel: vi.fn() }) as unknown as Animation,
      ) as unknown as typeof HTMLElement.prototype.animate;
      try {
        await mount();
        clickSelect(FILE_A);
        setState('playlist.currentQueueItemId', FILE_C);
        vi.advanceTimersByTime(FRAME_MS * 4);
        expect(followScrolls()).toEqual([]);

        document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
        await Promise.resolve();
        vi.advanceTimersByTime(FRAME_MS * 4);
        const bar = document.querySelector<HTMLElement>('.playlist-selection-bar')!;
        expect(bar.dataset.state).toBe('leaving');
        expect(followScrolls()).toEqual([]);
        // A render while the bar leaves asks follow again; the gate holds it.
        updatePlaylistUI();
        vi.advanceTimersByTime(FRAME_MS * 4);
        expect(bar.dataset.state).toBe('leaving');
        expect(followScrolls()).toEqual([]);

        vi.advanceTimersByTime(BAR_EXIT_MS);
        expect(bar.hidden).toBe(true);
        await Promise.resolve();
        vi.advanceTimersByTime(FRAME_MS * 4);
        expect(followScrolls()).toEqual([[{ top: FILE_C_FOLLOW_TOP, behavior: 'smooth' }]]);
      } finally {
        if (animate) HTMLElement.prototype.animate = animate;
        else delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
      }
    });

    it('stays blocked while tracks are picked and resumes its pending request once after', async () => {
      await mount();
      clickSelect(FILE_A);

      setState('playlist.currentQueueItemId', FILE_C);
      vi.advanceTimersByTime(FRAME_MS * 4);
      expect(renderedQueueIds()).toEqual([FILE_A, FILE_B, FILE_C]);
      expect(followScrolls()).toEqual([]);

      document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
      await Promise.resolve();
      vi.advanceTimersByTime(FRAME_MS * 4);
      expect(followScrolls()).toEqual([[{ top: FILE_C_FOLLOW_TOP, behavior: 'smooth' }]]);
    });

    it('stays blocked through a reorder and its drop settle and resumes once after', async () => {
      const list = await mount();
      const reorder = vi.fn();
      bus.on('playlist:reorder-track', reorder);
      setState('playlist.currentQueueItemId', FILE_C);
      // The render requests the follow for its next frame.
      vi.advanceTimersByTime(FRAME_MS);
      expect(followScrolls()).toEqual([]);

      // A keyboard grab is the one reorder that does not end the follow as a
      // user scroll would.
      const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
      const key = (name: string) =>
        handle.dispatchEvent(
          new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
        );
      key(' ');
      vi.advanceTimersByTime(FRAME_MS * 4);
      expect(followScrolls()).toEqual([]);

      key('ArrowDown');
      key(' ');
      expect(reorder).toHaveBeenCalledWith(FILE_A, FILE_C, 0);
      vi.advanceTimersByTime(FRAME_MS * 4);
      expect(followScrolls()).toEqual([]);

      vi.advanceTimersByTime(DROP_SETTLE_MS);
      expect(followScrolls()).toEqual([[{ top: FILE_C_FOLLOW_TOP, behavior: 'smooth' }]]);
    });
  });

  // A drag still held when Delete is tapped (a second finger, say) keeps its
  // gesture; only a drop settle is finished early (owner decision O4).
  it('leaves a running drag alone when Delete is tapped and renders the deletion after its drop', async () => {
    joinStandardRoomAsOperator();
    const list = await mount();
    const reorder = vi.fn();
    bus.on('playlist:reorder-track', reorder);
    const remove = vi.fn();
    bus.on('playlist:remove-tracks', remove);
    clickSelect(FILE_C);
    const lifted = longPress(FILE_A, 20);
    pointer(lifted, 'pointermove', 80);
    const replaceChildren = vi.spyOn(list, 'replaceChildren');

    document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();

    expect(remove).toHaveBeenCalledWith([FILE_C]);
    expect(liftedRow()).not.toBeNull();
    expect(replaceChildren).not.toHaveBeenCalled();
    pointer(lifted, 'pointerup', 80);
    expect(reorder).toHaveBeenCalledWith(FILE_A, FILE_C, 0);
    expect(replaceChildren).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DROP_SETTLE_MS);
    expect(replaceChildren).toHaveBeenCalledTimes(1);
    // Until the host answers, this guest's playlist keeps its own order.
    expect(renderedQueueIds()).toEqual([FILE_A, FILE_B]);
  });

  // Owner decision O4 (2026-10-23): Delete tapped during a drop settle
  // finishes the settle at once, then deletes, so the leaving rows go and the
  // survivors close up from where they are.
  it.each([
    { editor: QUEUE_EDITORS[0], rendered: [FILE_B, FILE_A] },
    // The host has not answered the reorder request yet, so this guest's
    // playlist still holds the order from before the drop.
    { editor: QUEUE_EDITORS[1], rendered: [FILE_A, FILE_B] },
    { editor: QUEUE_EDITORS[2], rendered: [FILE_B, FILE_A] },
  ])(
    'finishes a drop settle at once when Delete is tapped during it ($editor.role)',
    async ({ editor, rendered }) => {
      await deleteDuringDropSettle(editor);

      expect(document.querySelector('.playlist-reorder-settle')).toBeNull();
      expect(renderedQueueIds()).toEqual(rendered);
      expect(selectionBarVisible()).toBe(false);
      vi.advanceTimersByTime(DROP_SETTLE_MS);
      expect(renderedQueueIds()).toEqual(rendered);
    },
  );
});

describe('a playlist window whose file is still on its way', () => {
  const openSlots = vi.fn();
  const openTransfer = vi.fn();
  let arrive: () => void;
  let load: Mock<() => Promise<Record<string, unknown>>>;

  beforeEach(async () => {
    openSlots.mockReset();
    openTransfer.mockReset();
    const file = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    load = vi.fn(async () => {
      await file;
      return { openPlaylistSlotsDialog: openSlots, openPlaylistTransferDialog: openTransfer };
    });
    vi.doMock('../playlist-slots-dialog.ts', load);
    document.body.insertAdjacentHTML(
      'afterbegin',
      '<header id="main-header"><div id="header-loading-text"><span class="header-loading-text-content"></span></div></header>' +
        '<button id="btn-playlist-switch"></button><span id="playlist-switch-label"></span>' +
        '<div id="youtube-url-overlay"><input id="youtube-url"></div><div id="chat-input" contenteditable="true" tabindex="0"></div>',
    );
    setState('playlist.items', sampleItems());
    setState('playlist.slots', {
      activeSlot: 0,
      slots: [0, 1, 2].map(() => ({ count: 0, bytes: null })),
    });
    initPlaylistView();
    await vi.waitFor(() =>
      expect(document.querySelector('.playlist-selection-bar')).not.toBeNull(),
    );
  });

  afterEach(() => {
    arrive();
    vi.doUnmock('../playlist-slots-dialog.ts');
  });

  function pressSwitcher(): void {
    document.querySelector<HTMLButtonElement>('#btn-playlist-switch')!.click();
  }

  function pressMove(): void {
    document.querySelector<HTMLButtonElement>('.playlist-selection-move')!.click();
  }

  function headerNotice(): string | null {
    const header = document.getElementById('main-header')!;
    return header.classList.contains('loading') ? header.textContent!.trim() : null;
  }

  async function settleArrival(): Promise<void> {
    arrive();
    await vi.dynamicImportSettled();
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  it('fetches the file before the first press', async () => {
    await vi.waitFor(() => expect(load).toHaveBeenCalled());
    await settleArrival();
    expect(openSlots).not.toHaveBeenCalled();
  });

  it('says in the header that the window is coming, then opens it', async () => {
    pressSwitcher();
    expect(headerNotice()).toBeNull();
    await vi.waitFor(() => expect(headerNotice()).toBe(t('common.wait')));
    await settleArrival();
    expect(openSlots).toHaveBeenCalledOnce();
    expect(headerNotice()).toBeNull();
  });

  it.each<[string, () => void]>([
    ['another tab', () => bus.emit('ui:tab-changed', 'settings')],
    [
      'another window that was closed again',
      () => {
        const overlay = document.getElementById('youtube-url-overlay')!;
        overlay.classList.add('active');
        syncOverlayState();
        overlay.classList.remove('active');
        syncOverlayState();
      },
    ],
    ['a text field', () => document.getElementById('chat-input')!.focus()],
    ['a selection', () => clickSelect(FILE_A)],
    ['the start screen', () => setState('playlist.slots', null)],
  ])('keeps the switcher closed after %s', async (_name, goElsewhere) => {
    pressSwitcher();
    goElsewhere();
    await settleArrival();
    expect(openSlots).not.toHaveBeenCalled();
    expect(headerNotice()).toBeNull();
  });

  it('opens the switcher when the playlist tab is pressed again meanwhile', async () => {
    pressSwitcher();
    bus.emit('ui:tab-changed', 'playlist');
    await settleArrival();
    expect(openSlots).toHaveBeenCalledOnce();
  });

  it('keeps the move window closed after the selection was cancelled', async () => {
    clickSelect(FILE_A);
    pressMove();
    document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
    clickSelect(YT_B);
    await settleArrival();
    expect(openTransfer).not.toHaveBeenCalled();
  });

  it('moves the tracks that are selected when the window opens', async () => {
    clickSelect(YT_B);
    pressMove();
    clickSelect(FILE_A);
    await settleArrival();
    expect(openTransfer).toHaveBeenCalledOnce();
    expect(openTransfer.mock.calls[0]![0]).toEqual([FILE_A, YT_B]);
  });
});

// Last in the file: a file that was mocked once is evaluated again at each later
// import, which tests with a faked timer cannot wait for.
describe('after the edit controllers could not be loaded', () => {
  const files = { removal: '../playlist-removal.ts', reorder: '../playlist-reorder.ts' };
  let failures: unknown[][];

  /** Fails the first `count` loads of one controller file, then gives the real one. */
  function failLoads(file: keyof typeof files, count: number) {
    const load = vi.fn(() => {
      if (load.mock.calls.length <= count)
        throw new TypeError('Failed to fetch dynamically imported module');
      return vi.importActual(files[file]);
    });
    vi.doMock(files[file], load);
    return load;
  }

  async function mountWithFailedLoad(): Promise<HTMLElement> {
    setState('playlist.items', sampleItems());
    initPlaylistView();
    await vi.dynamicImportSettled();
    failures = [];
    bus.on('app:lazy-feature-load-failed', (...failure) => failures.push(failure));
    return document.getElementById('playlist-ui')!;
  }

  function handle(): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>('.playlist-reorder-handle')!;
  }

  function pressed(): boolean {
    return !!document.querySelector('.btn-playlist-select[aria-pressed="true"]');
  }

  afterEach(() => {
    for (const file of Object.values(files)) vi.doUnmock(file);
  });

  it('loads the selection again for a minus and selects the track', async () => {
    const load = failLoads('removal', 1);
    await mountWithFailedLoad();
    expect(load).toHaveBeenCalledTimes(1);
    clickSelect(FILE_A);
    await vi.waitFor(() => expect(pressed()).toBe(true));
    expect(load).toHaveBeenCalledTimes(2);
    expect(failures).toHaveLength(0);
    clickSelect(YT_B);
    expect(selectionTitle()).toBe(t('playlist.selected_count', { count: 2 }));
  });

  it('asks for a refresh when the selection still cannot be loaded, once for each minus', async () => {
    const load = failLoads('removal', Infinity);
    await mountWithFailedLoad();
    for (const press of [1, 2]) {
      clickSelect(FILE_A);
      await vi.waitFor(() => expect(failures).toHaveLength(press));
      expect(failures[press - 1]![0]).toBe('playlist-edit');
      expect(load).toHaveBeenCalledTimes(1 + press);
    }
  });

  it('tries once more for a minus tapped while the first load is failing', async () => {
    const load = failLoads('removal', 1);
    setState('playlist.items', sampleItems());
    initPlaylistView();
    clickSelect(FILE_A);
    await vi.waitFor(() => expect(pressed()).toBe(true));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('forgets a minus whose playlist was left before the load ended', async () => {
    failLoads('removal', 1);
    await mountWithFailedLoad();
    clickSelect(FILE_A);
    bus.emit('ui:tab-changed', 'settings');
    await vi.dynamicImportSettled();
    await nextAnimationFrame();
    expect(pressed()).toBe(false);
    expect(failures).toHaveLength(0);
  });

  it('brings both controllers back at any press on the list, without a word', async () => {
    const removal = failLoads('removal', 1);
    const reorder = failLoads('reorder', 1);
    const list = await mountWithFailedLoad();
    list.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    list.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await vi.dynamicImportSettled();
    list.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await vi.dynamicImportSettled();
    expect(removal).toHaveBeenCalledTimes(2);
    expect(reorder).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll('.playlist-selection-bar')).toHaveLength(1);
    expect(failures).toHaveLength(0);

    handle().dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }),
    );
    expect(list.classList).toContain('is-keyboard-reordering');
  });

  it.each([
    ['a click', () => handle().click()],
    [
      'a key',
      () =>
        handle().dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
        ),
    ],
  ])('asks for a refresh after %s on a handle that still cannot move', async (_name, press) => {
    const load = failLoads('reorder', Infinity);
    await mountWithFailedLoad();
    press();
    await vi.waitFor(() => expect(failures).toHaveLength(1));
    expect(failures[0]![0]).toBe('playlist-edit');
    expect(load).toHaveBeenCalledTimes(2);
  });
});
