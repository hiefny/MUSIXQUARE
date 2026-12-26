/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import type { PlaylistItem } from '../../types/index.ts';
import { setLanguageMode } from '../../i18n/index.ts';
import { initPlaylistView } from '../playlist-view.ts';

// A track list that turns in place skips the full render, so the view itself
// must tell the follow and the current-track locator, as a render would.
const locators = vi.hoisted(() => ({
  followUpdateSelection: vi.fn(),
  followAfterRender: vi.fn(),
  jumpAfterRender: vi.fn(),
}));

vi.mock('../playlist-follow.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../playlist-follow.ts')>();
  return {
    ...actual,
    createPlaylistFollowController: () => ({
      isFollowing: false,
      isScrolling: false,
      updateSelection: locators.followUpdateSelection,
      revealSelection: vi.fn(),
      forceSelection: vi.fn(),
      afterRender: locators.followAfterRender,
      reset: vi.fn(),
      destroy: vi.fn(),
    }),
  };
});

vi.mock('../playlist-current-jump.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../playlist-current-jump.ts')>();
  return {
    ...actual,
    createPlaylistCurrentJumpController: () => ({
      afterRender: locators.jumpAfterRender,
      refresh: vi.fn(),
      destroy: vi.fn(),
    }),
  };
});

vi.mock('../../network/peer.ts', () => ({
  safeSend: vi.fn(),
}));

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../playlist-title-marquee.ts', () => ({
  initPlaylistTitleMarquee: vi.fn(),
  schedulePlaylistTitleMarqueeMeasure: vi.fn(),
}));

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

function clearLocatorSpies(): void {
  locators.followUpdateSelection.mockClear();
  locators.followAfterRender.mockClear();
  locators.jumpAfterRender.mockClear();
}

// Korean is a lazy dictionary; once loaded, switching to it is synchronous.
beforeAll(async () => {
  setLanguageMode('ko');
  await vi.dynamicImportSettled();
  setLanguageMode('en');
});

beforeEach(() => {
  resetState();
  bus.clear();
  clearAllManagedTimers();
  clearLocatorSpies();
  localStorage.clear();
  setState('network.appRole', 'host');
  document.body.innerHTML =
    '<nav class="bottom-nav"><button type="button" class="nav-item" data-tab="play">Play</button></nav>' +
    '<section id="tab-playlist" class="tab-content active" tabindex="-1">' +
    '<div class="tab-header"><span class="tab-title" data-i18n="nav.playlist">Playlist</span></div>' +
    '<div class="tab-body"><ul id="playlist-ui"></ul></div></section>';
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
  setLanguageMode('ko');
});

afterEach(() => {
  // Expansion is view-local; leaving the room clears it for later tests.
  setState('network.appRole', 'idle');
  clearAllManagedTimers();
});

describe('a track list turning in place', () => {
  it('updates the follow and the current-track locator on a fold and on its reversal', async () => {
    setState('playlist.items', sampleItems());
    setState('youtube.subItemsMap', {
      PL_TEST: { ids: ['video-a', 'video-b', 'video-c'], titles: ['One', 'Two', 'Three'] },
    });
    setState('playlist.currentQueueItemId', YT_B);
    setState('youtube.currentSubIndex', 1);
    initPlaylistView();
    await vi.dynamicImportSettled();
    const reveal = revealOf(YT_B)!;
    clearLocatorSpies();

    chevronOf(YT_B).click();

    expect(revealOf(YT_B)).toBe(reveal);
    expect(reveal.classList.contains('collapsed')).toBe(true);
    // Folded, the follow aims at the playlist's own row, not a hidden track.
    expect(locators.followUpdateSelection).toHaveBeenCalledWith(YT_B, -1);
    expect(locators.followAfterRender).toHaveBeenCalledTimes(1);
    expect(locators.jumpAfterRender).toHaveBeenCalledTimes(1);
    clearLocatorSpies();

    chevronOf(YT_B).click();

    expect(revealOf(YT_B)).toBe(reveal);
    expect(reveal.classList.contains('collapsed')).toBe(false);
    expect(locators.followUpdateSelection).toHaveBeenCalledWith(YT_B, 1);
    expect(locators.followAfterRender).toHaveBeenCalledTimes(1);
    expect(locators.jumpAfterRender).toHaveBeenCalledTimes(1);
  });
});
